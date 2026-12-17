// The main daily workflow, end to end, in a real browser against the emulators.
// Every account and name is synthetic and unique per run.
import { expect, test } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099';
const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

async function signUp(page, { name, email }) {
  await page.goto('./');
  await page.getByRole('tab', { name: 'Sign up' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('5555550123');
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Hi,/ })).toBeVisible();
}

async function startOrgAndProject(page, orgName, projectName) {
  await page.getByRole('button', { name: 'New organization' }).click();
  await page.getByLabel('Organization name').fill(orgName);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill(projectName);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible();
}

async function addTask(page, title) {
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('What needs doing?').fill(title);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: title })).toBeVisible();
}

// The Auth emulator records the verification email instead of sending it; open its link.
async function verifyEmail(request, email) {
  const res = await request.get(`${AUTH}/emulator/v1/projects/demo-many-hands/oobCodes`);
  const { oobCodes } = await res.json();
  const code = oobCodes.reverse().find((c) => c.email === email && c.requestType === 'VERIFY_EMAIL');
  expect(code, 'a verification email was sent at sign-up').toBeTruthy();
  await request.get(code.oobLink);
}

test('a new person sets up a project and works a task: add, take, ask for help, finish', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Olive Owner', email: `olive${id}@example.com` });
  await expect(page.getByText("You aren't in any projects yet")).toBeVisible();
  await startOrgAndProject(page, `Test Club ${id}`, 'Fundraiser');

  // Only a title is needed when the project is already known.
  await addTask(page, 'Call the caterer');
  const row = page.getByRole('listitem').filter({ hasText: 'Call the caterer' });
  await expect(row.getByText('Needs someone')).toBeVisible();
  await row.getByRole('button', { name: 'Take it' }).click();
  await expect(row.getByRole('button', { name: /Mark .Call the caterer. done/ })).toBeVisible();

  // Need help: visible update + Waiting, with no promise of a notification.
  await page.getByRole('link', { name: 'Call the caterer' }).click();
  const panel = page.getByRole('dialog', { name: 'Call the caterer' });
  await panel.getByRole('button', { name: 'Need help' }).click();
  await panel.getByLabel('What do you need help with?').fill('Need their phone number');
  await expect(panel.getByText('Nobody is notified automatically')).toBeVisible();
  await panel.getByRole('button', { name: 'Ask for help' }).click();
  await expect(panel.getByLabel('What do you need help with?')).toBeHidden();
  await expect(panel.getByText('Waiting', { exact: true }).first()).toBeVisible();
  await expect(panel.getByText(/asked for help: Need their phone number/)).toBeVisible();

  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(panel.getByText('Marked Done')).toBeVisible();
  await panel.getByRole('button', { name: '‹ Back' }).click();

  // Back on Today: nothing urgent, and the finished task is not in the lists.
  await page.goto('./#/');
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call the caterer' })).toHaveCount(0);

  // No horizontal scrolling on this screen size.
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
});

test('an invited person joins only after verifying their email, and sees only that project', async ({ browser, request }) => {
  const id = stamp();
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Olive Owner', email: `olive${id}@example.com` });
  await startOrgAndProject(owner, `Shared Club ${id}`, 'Secret plans');
  await addTask(owner, 'Private task');
  const secretUrl = owner.url();
  await owner.goto('./#/projects');
  await owner.getByRole('button', { name: '+ New project' }).click();
  await owner.getByLabel('Project name').fill('Open house');
  await owner.getByRole('button', { name: 'Create project' }).click();
  await addTask(owner, 'Bake cookies');

  // Invite the second person to "Open house" only.
  const guestEmail = `guest${id}@example.com`;
  await owner.goto('./#/org');
  await owner.getByLabel('Their email').fill(guestEmail);
  await owner.getByLabel('Add them to a project (optional)').selectOption({ label: 'Open house' });
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  await expect(owner.getByText(`Invitation ready for ${guestEmail}`)).toBeVisible();

  const guest = await (await browser.newContext()).newPage();
  await signUp(guest, { name: 'Gus Guest', email: guestEmail });
  // Signing up grants nothing by itself.
  await expect(guest.getByText("You aren't in any projects yet")).toBeVisible();

  await guest.goto('./#/invites');
  await expect(guest.getByText('Confirm your email first')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Accept and join' })).toHaveCount(0);
  await verifyEmail(request, guestEmail);
  await guest.getByRole('button', { name: "I've confirmed it" }).click();
  await guest.getByRole('button', { name: 'Accept and join' }).click();

  await expect(guest.getByRole('heading', { level: 1, name: 'Open house' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Bake cookies' })).toBeVisible();
  await guest.goto('./#/projects');
  await expect(guest.getByText('Secret plans')).toHaveCount(0);
  await guest.goto(secretUrl.replace(/^.*#/, './#'));
  await expect(guest.getByRole('heading', { name: 'Project not available.' })).toBeVisible();
  await guest.goto('./#/');
  await expect(guest.getByText('Private task')).toHaveCount(0);
  await expect(guest.getByRole('link', { name: 'Bake cookies' })).toBeVisible();

  // People who share an organization can message each other.
  await guest.goto('./#/people');
  await guest.getByRole('link', { name: /Olive Owner/ }).click();
  await guest.getByRole('button', { name: 'Message' }).click();
  await guest.getByLabel('Message', { exact: true }).fill('Hi Olive, cookies are on me.');
  await guest.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByText('Hi Olive, cookies are on me.')).toBeVisible();
  const conversationUrl = guest.url();

  // Once removed from the organization, the history stays but nothing new can be sent.
  await owner.goto('./#/org');
  const guestRow = owner.getByRole('listitem').filter({ hasText: 'Gus Guest' });
  await guestRow.getByRole('button', { name: 'Remove' }).click();
  await guestRow.getByRole('button', { name: 'Remove' }).click();
  await expect(owner.getByText('Gus Guest')).toHaveCount(0);
  await guest.goto('./#/');
  await guest.goto(conversationUrl.replace(/^.*#/, './#'));
  await expect(guest.getByText('Hi Olive, cookies are on me.')).toBeVisible();
  await expect(guest.getByText("no longer share an organization")).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Send' })).toHaveCount(0);
});

test('on a shared device, logging out wipes the offline copy before the next person signs in', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Pat Private', email: `pat${id}@example.com` });
  await page.getByRole('button', { name: 'Start my private list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My list' })).toBeVisible();
  await addTask(page, `Pat's dentist ${id}`);

  const firestoreDbs = () => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n.startsWith('firestore/')));
  expect((await firestoreDbs()).length).toBeGreaterThan(0);

  await page.goto('./#/me');
  const reloaded = page.waitForEvent('load'); // logging out reloads the app once the cache is cleared
  await page.getByRole('button', { name: 'Log out' }).click();
  await reloaded;
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  // Firestore's offline database for Pat is gone, and the per-person settings with it.
  expect((await firestoreDbs()).filter((n) => n.endsWith('/main'))).toEqual([]);
  const leftovers = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('mh-') && k !== 'mh-cache-owner'));
  expect(leftovers).toEqual([]);

  // The next person on this device sees none of it.
  await signUp(page, { name: 'Quinn Next', email: `quinn${id}@example.com` });
  await expect(page.getByText("You aren't in any projects yet")).toBeVisible();
  await expect(page.getByText(`Pat's dentist ${id}`)).toHaveCount(0);
});
