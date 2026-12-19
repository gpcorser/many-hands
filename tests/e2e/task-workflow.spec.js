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

// Secondary Projects actions live in the "More actions" menu once there's a board; on the
// getting-started screen they're plain buttons.
async function boardAction(page, name) {
  const direct = page.getByRole('button', { name, exact: true });
  const more = page.getByRole('button', { name: 'More actions' });
  await expect(direct.or(more).first()).toBeVisible();
  if (!(await direct.first().isVisible())) await more.click();
  await direct.first().click();
}

// Open the Projects "View options" menu (include done, expand/collapse, phone sorting).
async function viewMenu(page) {
  const button = page.getByRole('button', { name: 'View options' });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
}

async function startOrgAndProject(page, orgName, projectName) {
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill(orgName);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await boardAction(page, 'New project');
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

  // Need help: a visible request that leaves the status alone unless Waiting is chosen.
  await page.getByRole('link', { name: 'Call the caterer' }).click();
  const panel = page.getByRole('dialog', { name: 'Call the caterer' });
  const statusButton = (name) => panel.getByRole('group', { name: 'Status' }).getByRole('button', { name, exact: true });
  await expect(statusButton('To do')).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Need help' }).click();
  await panel.getByLabel('What do you need help with?').fill('Need their phone number');
  await panel.getByRole('button', { name: 'Ask for help' }).click();
  await expect(panel.getByLabel('What do you need help with?')).toBeHidden();
  await expect(panel.getByText(/asked for help: Need their phone number/)).toBeVisible();
  await expect(statusButton('To do')).toHaveAttribute('aria-pressed', 'true');

  // Posting an update keeps the status too.
  await panel.getByRole('button', { name: 'Post update' }).click();
  await panel.getByLabel("What's the latest?").fill('Left a voicemail');
  await panel.getByRole('button', { name: 'Post update' }).click();
  await expect(panel.getByText(/posted an update: Left a voicemail/)).toBeVisible();
  await expect(statusButton('To do')).toHaveAttribute('aria-pressed', 'true');

  // An explicit status change, recorded with old and new status, and undone.
  await statusButton('In progress').click();
  await expect(statusButton('In progress')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByText('Status: To do → In progress')).toBeVisible();
  await panel.getByRole('button', { name: 'Undo' }).click();
  await expect(panel.getByText(/Undone/)).toBeVisible();
  await expect(statusButton('To do')).toHaveAttribute('aria-pressed', 'true');

  await statusButton('Done').click();
  await expect(statusButton('Done')).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: '‹ Back' }).click();

  // Back on Today: nothing urgent, and the finished task is not in the lists.
  await page.goto('./#/');
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call the caterer' })).toHaveCount(0);
  // Today is only what's due: no Add task, no "Next up", no "Needs someone".
  await expect(page.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Next up|Needs someone/ })).toHaveCount(0);

  // No horizontal scrolling on this screen size.
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
});

test('an invited person joins after verifying their email, sees the whole organization, and works only on their project', async ({ browser, request }) => {
  const id = stamp();
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Olive Owner', email: `olive${id}@example.com` });
  await startOrgAndProject(owner, `Shared Club ${id}`, 'Board plans');
  await addTask(owner, 'Board task');
  await owner.goto('./#/projects');
  await boardAction(owner, 'New project');
  await owner.getByLabel('Project name').fill('Open house');
  await owner.getByRole('button', { name: 'Create project' }).click();
  await addTask(owner, 'Bake cookies');

  // Invite the second person to "Open house" only. Creating an invitation sends nothing by itself.
  const guestEmail = `guest${id}@example.com`;
  await owner.goto('./#/projects');
  await boardAction(owner, 'Invite people');
  await owner.getByRole('button', { name: 'Continue' }).click();
  await owner.getByLabel('Their email').fill(guestEmail);
  await owner.getByLabel('Add them to a project (optional)').selectOption({ label: 'Open house' });
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  // The summary names the organization (blue) and the project (orange).
  const made = owner.getByRole('status').filter({ hasText: `Invitation created for ${guestEmail}` });
  await expect(made).toContainText(`to join Shared Club ${id}, project Open house. Nothing has been sent.`);
  await expect(made.locator('.ent-org')).toHaveText(`Shared Club ${id}`);
  await expect(made.locator('.ent-project')).toHaveText('Open house');
  await expect(owner.getByRole('button', { name: 'Copy link' })).toBeVisible();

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
  // Every member sees every project in the organization...
  await guest.goto('./#/projects');
  await expect(guest.getByRole('link', { name: 'Board plans' }).first()).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Board task' })).toBeVisible();
  // ...but seeing is not editing: no Add task, no Take, no comments on a project they're not on.
  await guest.getByRole('link', { name: 'Board plans' }).first().click();
  await expect(guest.getByText('You: Can view')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(guest.getByText('Ask one of its project managers to add you.')).toBeVisible();
  await guest.getByRole('link', { name: 'Board task' }).click();
  const panel = guest.getByRole('dialog', { name: 'Board task' });
  await expect(panel.getByText(/Only people on Board plans can take, change or comment/)).toBeVisible();
  await expect(panel.getByRole('button', { name: "I'll do it" })).toHaveCount(0);
  await expect(panel.getByLabel('Add a comment')).toHaveCount(0);
  await panel.getByRole('button', { name: '‹ Back' }).click();
  // Today shows only their own due work, so another project's task isn't there.
  await guest.goto('./#/');
  await expect(guest.getByRole('link', { name: 'Board task' })).toHaveCount(0);

  // Messages: unread conversations. Reading clears them (no reply needed); Mark unread / Mark read.
  await guest.goto('./#/people');
  await guest.getByRole('link', { name: /Olive Owner/ }).click();
  await guest.getByRole('button', { name: 'Message' }).click();
  await guest.getByLabel('Message', { exact: true }).fill('Hi Olive, cookies are on me.');
  await guest.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByText('Hi Olive, cookies are on me.')).toBeVisible();
  const conversationUrl = guest.url();
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible(); // my own message isn't unread

  const unreadOne = owner.getByRole('link', { name: 'Messages, 1 unread conversation' });
  const noUnread = owner.getByRole('link', { name: 'Messages', exact: true });
  await owner.goto('./#/');
  await expect(unreadOne).toBeVisible();
  await owner.goto('./#/messages');
  await expect(owner.getByText('Awaiting your reply')).toHaveCount(0);
  await owner.getByRole('link', { name: /Gus Guest/ }).click();
  await expect(owner.getByText('Hi Olive, cookies are on me.')).toBeVisible();
  await expect(noUnread).toBeVisible(); // reading clears it
  await owner.getByRole('button', { name: 'Mark unread' }).click();
  await expect(owner).toHaveURL(/#\/messages$/);
  await expect(unreadOne).toBeVisible();
  await owner.reload();
  await expect(unreadOne).toBeVisible(); // it persists
  await owner.getByRole('button', { name: 'Mark read: Gus Guest' }).click();
  await expect(noUnread).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Mark unread: Gus Guest' })).toBeVisible();

  // A reply the guest sees on screen is read; one that arrives while they're elsewhere is unread.
  await owner.getByRole('link', { name: /Gus Guest/ }).click();
  await owner.getByLabel('Message', { exact: true }).fill('Thank you!');
  await owner.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByText('Thank you!')).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();
  await guest.goto('./#/');
  await owner.getByLabel('Message', { exact: true }).fill('See you Saturday');
  await owner.getByRole('button', { name: 'Send' }).click();
  await expect(guest.getByRole('link', { name: 'Messages, 1 unread conversation' })).toBeVisible();
  await expect(noUnread).toBeVisible(); // my own messages don't count for me

  // Once removed from the organization, the history stays, nothing new can be sent, the badge drops it,
  // and the organization's projects disappear.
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
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();
  await guest.goto('./#/projects');
  await expect(guest.getByText('Board task')).toHaveCount(0);
});

test('Projects board: short labels, grouping, sorting, search, collapse and phone layout', async ({ page }, info) => {
  const id = stamp();
  const phone = info.project.name === 'phone';
  await signUp(page, { name: 'Bea Board', email: `bea${id}@example.com` });
  // "New organization" with an invalid, then a valid, short label.
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill('Meadow Lake Estates Homeowners Association');
  await page.getByLabel(/Short label/).fill('MLE HOA');
  await expect(page.getByText('Use one word, with no spaces.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create organization' })).toBeDisabled();
  await expect(page.getByText('Used in compact lists, for example ALNO or MLEHOA.')).toBeVisible();
  await page.getByLabel(/Short label/).fill('MLEHOA');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await boardAction(page, 'New project');
  await page.getByLabel('Project name').fill('Pool opening');
  await page.getByRole('button', { name: 'Create project' }).click();
  await addTask(page, 'Hire a lifeguard');
  await addTask(page, 'Clean the deck');

  // A second organization without a label, still easy to create while already in one.
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill('Corser Partners');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByText('Corser Partners', { exact: true }).first()).toBeVisible();
  await boardAction(page, 'New project');
  await page.getByLabel('Organization', { exact: true }).selectOption({ label: 'Corser Partners' });
  await page.getByLabel('Project name').fill('Quarterly review');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quarterly review' })).toBeVisible();

  // Project settings name the organization, read-only and in the organization color.
  await page.getByText('Project settings').click();
  const orgField = page.locator('.field-readonly');
  await expect(orgField).toHaveText('Corser Partners');
  expect(await orgField.evaluate((el) => el.tagName)).toBe('P');
  const entity = (sel, token) => page.locator(sel).first().evaluate((el, t) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${t})`;
    document.body.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { got: getComputedStyle(el).color, want };
  }, token);
  let c = await entity('.field-readonly', '--org-fg');
  expect(c.got).toBe(c.want);
  c = await entity('h1.page-title', '--project-fg');
  expect(c.got).toBe(c.want);

  await page.goto('./#/projects');
  // One "Projects" heading; organizations blue, projects orange, the nav item left alone.
  await expect(page.getByRole('heading', { name: /^Projects\.?$/ })).toHaveCount(1);
  c = await entity('.board-org-name', '--org-fg');
  expect(c.got).toBe(c.want);
  c = await entity(phone ? '.board-row-project' : '.board-link', '--project-fg');
  expect(c.got).toBe(c.want);
  c = await entity('.nav-link.active', '--project-fg');
  expect(c.got).not.toBe(c.want);

  // The menus work from the keyboard: Enter opens and focuses the first item, Escape closes and returns focus.
  const more = page.getByRole('button', { name: 'More actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toBeFocused();
  // Group headings carry the full name and real counts; empty projects stay visible.
  await expect(page.getByText('Meadow Lake Estates Homeowners Association')).toBeVisible();
  await expect(page.getByText('1 project · 2 active tasks')).toBeVisible();
  await expect(page.getByText('1 project · 0 active tasks')).toBeVisible();
  await expect(page.getByText('No active tasks').first()).toBeVisible();

  if (phone) {
    // Two-line rows: task first, then project, person and status. Org isn't repeated per row.
    await expect(page.getByRole('table')).toHaveCount(0);
    // Sorting is in the View menu; a non-default sort shows as a chip that resets it.
    await viewMenu(page);
    await expect(page.getByRole('button', { name: /^Proj\b|^Project\./ })).toBeVisible();
    const sortTask = page.getByRole('button', { name: /^Task\. / });
    await sortTask.click();
    await expect(sortTask).toHaveAttribute('aria-pressed', 'true');
    await expect(sortTask).toHaveAccessibleName(/Sorted by task, ascending/);
    await sortTask.click();
    await expect(sortTask).toHaveAccessibleName(/Sorted by task, descending/);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Sorted by task. Reset sorting' })).toBeVisible();
    const titles = await page.locator('.board-row-title').allTextContents();
    expect(titles.indexOf('Hire a lifeguard')).toBeLessThan(titles.indexOf('Clean the deck'));
  } else {
    // Five sortable columns; the short label (or the full name) in the Org cell.
    for (const name of ['Org', 'Project', 'Task', 'Person', 'Status']) {
      await expect(page.getByRole('columnheader', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    await expect(page.getByRole('cell', { name: 'MLEHOA' }).first()).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Corser Partners' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Unassigned' }).first()).toBeVisible();
    const taskHead = page.getByRole('columnheader', { name: /^Task/ });
    await expect(taskHead).toHaveAttribute('aria-sort', 'none');
    // Keyboard: the sort control is a real button.
    await taskHead.getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(taskHead).toHaveAttribute('aria-sort', 'ascending');
    await page.keyboard.press('Enter');
    await expect(taskHead).toHaveAttribute('aria-sort', 'descending');
    const tasks = await page.locator('.board-task').allTextContents();
    expect(tasks).toEqual(['Hire a lifeguard', 'Clean the deck']);
    // Org sorting reorders organizations.
    const orgHead = page.getByRole('columnheader', { name: /^Org/ });
    await orgHead.getByRole('button').click();
    await orgHead.getByRole('button').click();
    await expect(orgHead).toHaveAttribute('aria-sort', 'descending');
    const groups = await page.locator('.board-org-name').allTextContents();
    expect(groups).toEqual(['Meadow Lake Estates Homeowners Association', 'Corser Partners']);
  }

  // Search (behind the search icon) across tasks; then clear.
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search projects and tasks' }).click();
  const search = page.getByRole('searchbox', { name: /Search/ });
  await expect(search).toBeFocused();
  await search.fill('lifeguard');
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  await search.fill('zzz nothing');
  await expect(page.getByText('Nothing matches “zzz nothing”.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();

  // Collapse one organization; the choice survives a reload for this person.
  const collapse = page.getByRole('button', { name: 'Collapse Meadow Lake Estates Homeowners Association' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand Meadow Lake Estates Homeowners Association' })).toHaveAttribute('aria-expanded', 'false');
  await viewMenu(page);
  await page.getByRole('button', { name: 'Expand all' }).click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();

  // Done tasks only when asked.
  await page.getByRole('link', { name: 'Clean the deck' }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: "I'll do it" }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: '‹ Back' }).click();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  await viewMenu(page);
  await page.getByLabel('Include done tasks and archived projects').check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toBeVisible();
  // While done work is shown, a chip says so and turns it off.
  await expect(page.getByRole('button', { name: 'Showing done and archived. Hide them' })).toBeVisible();

  // Tapping a row opens the task.
  await page.getByRole('link', { name: 'Hire a lifeguard' }).click();
  await expect(page.getByRole('dialog', { name: 'Hire a lifeguard' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Hire a lifeguard' }).getByRole('button', { name: '‹ Back' }).click();

  // The short label can be edited on the organization page; the full name stays in headings.
  await page.getByRole('link', { name: 'Details and members of Corser Partners' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Corser Partners' })).toBeVisible();
  await page.getByText('Organization name and short label').click();
  await page.getByLabel(/Short label/).fill('CORSER');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.goto('./#/projects');
  if (!phone) await expect(page.getByRole('cell', { name: 'CORSER' })).toBeVisible();

  // My tasks tabs.
  await page.goto('./#/tasks');
  for (const name of ['Open', 'Waiting', 'Delegated', 'Done']) await expect(page.getByRole('radio', { name })).toBeAttached();

  // No horizontal scrolling, and nothing hides under the bottom bar or assistant button.
  await page.goto('./#/projects');
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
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
