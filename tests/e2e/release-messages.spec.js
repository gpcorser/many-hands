// December 2026 release, end to end against the local emulators only (synthetic accounts, unique per run):
// invitations delivered in Messages (new and existing users, repeats, decline, nobody else sees them), the
// New message composer, calendar ownership (Mine only | All), the creation buttons, All Tasks / Members
// naming, and the sidebar without a second personal link. Screenshots go to test-results/screens.
import { expect, test } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099';
const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const shot = (page, name, info) => page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: false });

async function signUp(page, { name, email }) {
  await page.goto('./');
  await page.getByRole('tab', { name: 'Sign up' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('5555550123');
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
}

async function verifyEmail(request, email) {
  const res = await request.get(`${AUTH}/emulator/v1/projects/demo-many-hands/oobCodes`);
  const { oobCodes } = await res.json();
  const code = oobCodes.reverse().find((c) => c.email === email && c.requestType === 'VERIFY_EMAIL');
  expect(code, 'a verification email was recorded by the Auth emulator').toBeTruthy();
  await request.get(code.oobLink);
}

// From the getting-started screen (no organization yet).
async function firstOrgAndProject(page, orgName, projectName) {
  await page.getByRole('button', { name: 'New organization', exact: true }).click();
  await page.getByLabel('Organization name').fill(orgName);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.goto('./#/projects');
  await page.getByRole('button', { name: `Add project to ${orgName}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Add project' });
  await dialog.getByLabel('Project name').fill(projectName);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', { name: projectName, exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible();
}

async function invite(page, orgName, email) {
  // + Member beside the organization: the form opens with it already chosen.
  await page.goto('./#/people');
  await page.getByRole('button', { name: `Add member to ${orgName}`, exact: true }).click();
  await expect(page.getByLabel('Organization', { exact: true })).toHaveCount(0);
  await page.getByLabel('Member email').fill(email);
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Invitation created for ${email}` })).toBeVisible();
}

async function addTaskHere(page, title, { due = '', mine = false } = {}) {
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('What needs doing?').fill(title);
  await dialog.getByText('More details (optional)').click();
  if (due) await dialog.getByLabel('Due date').fill(due);
  if (mine) await dialog.getByLabel('Who is responsible?').selectOption({ label: 'Me' });
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

const todayIso = (page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});

test('invitations arrive in Messages: repeats fold, nobody else sees them, accept and decline; then compose a message', async ({ browser, request }, info) => {
  test.skip(info.project.name === 'phone', 'three accounts once is enough; phone layouts are covered below');
  test.setTimeout(240_000);
  const id = stamp();
  const club = `Invite Club ${id}`;
  const second = `Second Club ${id}`;
  const guestEmail = `gwen${id}@example.com`;

  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Oona Owner', email: `oona${id}@example.com` });
  await firstOrgAndProject(owner, club, 'Spring fair');

  // Invite the same address twice (a repeat). The confirmation points to Messages; nothing is sent.
  await invite(owner, club, guestEmail);
  const made = owner.getByRole('status').filter({ hasText: `Invitation created for ${guestEmail}` });
  await expect(made).toContainText(`It will appear in their Messages when they sign in to Many Hands using ${guestEmail}`);
  await shot(owner, 'invite-confirmation', info);
  await owner.getByLabel('Member email').fill(guestEmail);
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  await expect(made).toBeVisible();

  // Someone else, verified with their own address, sees no invitation and cannot message anyone.
  const eve = await (await browser.newContext()).newPage();
  const eveEmail = `eve${id}@example.com`;
  await signUp(eve, { name: 'Eve Elsewhere', email: eveEmail });
  await verifyEmail(request, eveEmail);
  await eve.goto('./#/messages');
  await eve.getByRole('button', { name: "I've confirmed it" }).click();
  await expect(eve.getByText(/Invitations to join an organization appear here/)).toHaveCount(0);
  await expect(eve.getByRole('heading', { name: /^Invitations/ })).toHaveCount(0);
  await expect(eve.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
  await eve.getByRole('button', { name: 'New message' }).click();
  await expect(eve.getByRole('dialog', { name: 'New message' }).getByText("There's nobody to message yet.")).toBeVisible();
  await eve.getByRole('dialog', { name: 'New message' }).getByRole('button', { name: 'Cancel' }).click();

  // The invited person: a brand-new account with no organization. No link is needed: just Messages.
  const guest = await (await browser.newContext()).newPage();
  await signUp(guest, { name: 'Gwen Guest', email: guestEmail });
  await verifyEmail(request, guestEmail);
  await guest.goto('./#/messages');
  await guest.getByRole('button', { name: "I've confirmed it" }).click();
  await expect(guest.getByRole('link', { name: 'Messages, 1 invitation', exact: true })).toBeVisible();
  const cards = guest.getByRole('listitem', { name: `Invitation to join ${club}` });
  await expect(cards).toHaveCount(1); // two invitations to the same place show once
  await expect(cards.getByText('Invitation', { exact: true })).toBeVisible();
  await shot(guest, 'messages-invitation', info);
  await cards.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(guest.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await expect(guest.getByRole('link', { name: club, exact: true }).first()).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible(); // nothing left to act on
  await guest.goto('./#/messages');
  await expect(guest.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);

  // Both invitations were used up together, so the owner sees none still pending.
  await owner.goto('./#/org');
  await expect(owner.getByRole('heading', { name: /^Pending invitations/ })).toContainText('0');
  await expect(owner.getByText('2 accepted, declined, cancelled or expired.')).toBeVisible();

  // An existing member gets another invitation (to a second organization) and declines it.
  await owner.goto('./#/projects');
  await owner.getByRole('button', { name: 'Add organization', exact: true }).click();
  await owner.getByRole('dialog', { name: 'Add organization' }).getByLabel('Organization name').fill(second);
  await owner.getByRole('dialog', { name: 'Add organization' }).getByRole('button', { name: 'Create organization' }).click();
  await expect(owner.getByRole('dialog', { name: 'Add organization' })).toHaveCount(0);
  await invite(owner, second, guestEmail);
  await guest.goto('./#/');
  await expect(guest.getByRole('link', { name: 'Messages, 1 invitation', exact: true })).toBeVisible();
  await guest.goto('./#/messages');
  const next = guest.getByRole('listitem', { name: `Invitation to join ${second}` });
  await next.getByRole('button', { name: 'Decline' }).click();
  await expect(guest.getByRole('status').filter({ hasText: `Declined the invitation to ${second}.` })).toBeVisible();
  await expect(next).toHaveCount(0);
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();

  // Compose: the plus button opens a composer listing only members Gwen shares an organization with.
  await guest.getByRole('button', { name: 'New message' }).click();
  const composer = guest.getByRole('dialog', { name: 'New message' });
  const to = composer.locator('select');
  const options = await to.locator('option').allTextContents();
  expect(options.some((o) => o.startsWith('Oona Owner'))).toBe(true);
  expect(options.some((o) => o.includes('Eve'))).toBe(false); // an unrelated account is never offered
  expect(options.some((o) => o.includes('Gwen'))).toBe(false);
  await expect(composer.getByRole('button', { name: 'Send' })).toBeDisabled();
  await to.selectOption({ label: options.find((o) => o.startsWith('Oona Owner')) });
  await composer.locator('textarea').fill('Hello Oona, thanks for the invitation.');
  await shot(guest, 'compose', info);
  await composer.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByRole('status').filter({ hasText: 'Message sent to Oona Owner.' })).toBeVisible();
  await expect(guest.locator('.conversation-row')).toHaveCount(1);
  // Writing again to the same member continues the same conversation: no duplicate thread.
  await guest.getByRole('button', { name: 'New message' }).click();
  await composer.locator('select').selectOption({ label: options.find((o) => o.startsWith('Oona Owner')) });
  await composer.locator('textarea').fill('One more thing.');
  await composer.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByRole('status').filter({ hasText: 'Message sent to Oona Owner.' })).toBeVisible();
  await expect(guest.locator('.conversation-row')).toHaveCount(1);
  await guest.getByRole('link', { name: 'Open conversation', exact: true }).click();
  await expect(guest.getByText('Hello Oona, thanks for the invitation.')).toBeVisible();
  await expect(guest.getByText('One more thing.')).toBeVisible();
  // The owner sees one unread conversation, separate from any invitation.
  await owner.goto('./#/');
  await expect(owner.getByRole('link', { name: 'Messages, 1 unread conversation', exact: true })).toBeVisible();
});

test('calendar: mine highlighted, others gray, Mine only | All, and who is responsible', async ({ page }, info) => {
  const id = stamp();
  await signUp(page, { name: 'Cara Calendar', email: `cara${id}@example.com` });
  await firstOrgAndProject(page, `Calendar Club ${id}`, 'Garden');
  const today = await todayIso(page);
  await addTaskHere(page, 'Water the roses', { due: today, mine: true });
  await addTaskHere(page, 'Order mulch', { due: today });

  await page.goto('./#/calendar');
  const who = page.getByRole('radiogroup', { name: 'Show' });
  await expect(who.getByRole('radio', { name: 'All' })).toBeChecked();
  await expect(page.getByText('Showing everything you can see. Yours are highlighted; others are gray.')).toBeVisible();
  const agenda = page.locator('.agenda');
  const roses = agenda.locator('.agenda-row', { hasText: 'Water the roses' });
  const mulch = agenda.locator('.agenda-row', { hasText: 'Order mulch' });
  await expect(roses.getByText('Yours', { exact: true })).toBeVisible(); // a text marker, not color alone
  await expect(roses).toContainText('Responsible: You');
  await expect(mulch.getByText('Yours', { exact: true })).toHaveCount(0);
  await expect(mulch).toContainText('Responsible: Nobody yet');
  await expect(roses).toHaveClass(/is-mine/);
  await expect(mulch).toHaveClass(/is-other/);
  if (info.project.name === 'desktop') {
    await expect(page.locator('.cal-chip.is-mine', { hasText: 'Water the roses' })).toBeVisible();
    await expect(page.locator('.cal-chip.is-other', { hasText: 'Order mulch' })).toBeVisible();
  }
  await shot(page, 'calendar-all', info);

  await page.locator('label.seg-item', { hasText: 'Mine only' }).click();
  await expect(who.getByRole('radio', { name: 'Mine only' })).toBeChecked();
  await expect(page).toHaveURL(/who=mine/);
  await expect(page.getByText('Showing only items assigned to you.')).toBeVisible();
  await expect(roses).toBeVisible();
  await expect(mulch).toHaveCount(0);
  // Changing month keeps the filter, and today's date selection is unchanged.
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(who.getByRole('radio', { name: 'Mine only' })).toBeChecked();
  await expect(roses).toBeVisible();
  await shot(page, 'calendar-mine', info);
  await page.locator('label.seg-item', { hasText: /^All$/ }).click();
  await expect(mulch).toBeVisible();
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
});

test('creation buttons open dialogs and create nothing until submitted; navigation names and no duplicate personal link', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const id = stamp();
  await signUp(page, { name: 'Bob Builder', email: `bob${id}@example.com` });
  await firstOrgAndProject(page, `Builder Club ${id}`, 'Shed');
  await addTaskHere(page, 'Buy nails', { mine: true, due: await todayIso(page) });

  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'All Tasks', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Members', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Projects', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'People', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Me', exact: true })).toBeVisible();
  // The sidebar no longer repeats the account as a second link named after the user.
  await expect(page.locator('aside.sidebar').getByRole('link', { name: /Bob Builder/ })).toHaveCount(0);
  await expect(page.locator('.sidebar a', { hasText: 'Bob Builder' })).toHaveCount(0);

  for (const [path, title] of [['./#/', 'Today'], ['./#/tasks', 'My tasks'], ['./#/projects', 'All Tasks']]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    // Creation sits beside its parent (ADR-018): + Project on the organization row, + Task on the project row.
    const task = page.getByRole('button', { name: 'Add task to Shed' });
    const project = page.getByRole('button', { name: `Add project to Builder Club ${id}` });
    await expect(page.getByRole('button', { name: 'Add task', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add project', exact: true })).toHaveCount(0);
    const org = page.getByRole('button', { name: 'Add organization', exact: true });
    for (const b of [task, project, org]) await expect(b).toBeVisible();
    await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0);
    // Colors: task in the action color, project orange, organization blue.
    const colors = await page.evaluate(() => {
      const probe = (v) => { const s = document.createElement('span'); s.style.color = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
      const bg = (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor;
      const fg = (sel) => getComputedStyle(document.querySelector(sel)).color;
      return { task: bg('.create-task'), accent: probe('--accent'), project: fg('.create-project'), orange: probe('--project-fg'), org: fg('.create-org'), blue: probe('--org-fg') };
    });
    expect(colors.task).toBe(colors.accent);
    expect(colors.project).toBe(colors.orange);
    expect(colors.org).toBe(colors.blue);
    // The hierarchy column heading, the same expanded or collapsed (and in Tight display).
    await expect(page.getByText('Org > Proj > Tasks').first()).toBeVisible();
    await expect(page.locator('.expand-btn')).toHaveText('Collapse All');
    await page.locator('.expand-btn').click();
    await expect(page.getByText('Org > Proj > Tasks').first()).toBeVisible();
    await page.locator('.expand-btn').click();
    await page.locator('.expand-btn').click();
    await expect(page.locator('.expand-btn')).toHaveText('Collapse All');
    // + Project: a dialog that already knows the organization; cancelling creates nothing.
    await project.click();
    const dialog = page.getByRole('dialog', { name: 'Add project' });
    await expect(dialog.getByLabel('Project name')).toBeVisible();
    await expect(dialog.getByText(`In Builder Club ${id}`)).toBeVisible();
    await dialog.getByLabel('Project name').fill(`Never saved ${id}`);
    await dialog.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(dialog).toHaveCount(0);
    await org.click();
    await page.getByRole('dialog', { name: 'Add organization' }).getByRole('button', { name: 'Cancel' }).first().click();
    if (path === './#/tasks') await shot(page, 'mytasks-toolbar', info);
    if (path === './#/projects') await shot(page, 'alltasks-toolbar', info);
  }
  await page.goto('./#/projects');
  await expect(page.getByText(`Never saved ${id}`)).toHaveCount(0);

  // Add task from Today opens the same dialog; Add organization creates one only on submit.
  await page.goto('./#/');
  await page.getByRole('button', { name: 'Add organization', exact: true }).click();
  const orgDialog = page.getByRole('dialog', { name: 'Add organization' });
  await orgDialog.getByLabel('Organization name').fill(`Made Here ${id}`);
  await orgDialog.getByRole('button', { name: 'Create organization' }).click();
  await expect(orgDialog).toHaveCount(0);
  await page.goto('./#/projects');
  await expect(page.getByRole('link', { name: `Made Here ${id}`, exact: true })).toBeVisible();

  // Members page naming.
  await page.goto('./#/people');
  await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeVisible();
  if (phone) {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('./#/projects');
    await shot(page, 'alltasks-320', info);
    await page.goto('./#/messages');
    await expect(page.getByRole('button', { name: 'New message' })).toBeVisible();
    await shot(page, 'messages-320', info);
  } else {
    await page.goto('./#/messages');
    await expect(page.getByRole('button', { name: 'New message' })).toBeVisible();
    await shot(page, 'sidebar-messages', info);
  }
});
