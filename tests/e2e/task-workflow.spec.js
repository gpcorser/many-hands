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
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
}

// Creating is a visible button on Today, My tasks and All Tasks (Add project, Add organization; no "More
// actions" menu). The getting-started screen has its own New organization / New project buttons.
const ADD_NAME = { 'New organization': 'Add organization', 'New project': 'Add project' };
async function boardAction(page, name) {
  const direct = page.getByRole('button', { name, exact: true });
  const add = page.getByRole('button', { name: ADD_NAME[name] || name, exact: true });
  await expect(direct.or(add).first()).toBeVisible();
  if (await direct.first().isVisible()) await direct.first().click();
  else await add.first().click();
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
// The one three-step expansion button above a tree: "Expand One Level" (organization rows only), then
// "Expand All" (partly open), then "Collapse All" (every level open), then back to the start.
const expandButton = (page) => page.locator('.expand-btn');
async function openAll(page) {
  const button = expandButton(page);
  await expect(button).toBeVisible();
  for (let i = 0; i < 2 && (await button.textContent()).trim() !== 'Collapse All'; i += 1) await button.click();
  await expect(button).toHaveText('Collapse All');
}
async function closeAll(page) {
  const button = expandButton(page);
  if ((await button.textContent()).trim() !== 'Collapse All') await openAll(page);
  await button.click();
  await expect(button).toHaveText('Expand One Level');
}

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
  const projectPage = page.url();

  // Only a title is needed when the project is already known.
  await addTask(page, 'Call the caterer');
  const row = page.getByRole('listitem').filter({ hasText: 'Call the caterer' });
  await expect(row.getByText('Needs someone')).toBeVisible();
  await row.getByRole('button', { name: 'Take it' }).click();
  await expect(row.getByRole('button', { name: /Mark .Call the caterer. done/ })).toBeVisible();

  // Need help: a visible request that leaves the status alone unless Waiting is chosen.
  await page.getByRole('link', { name: 'Call the caterer' }).click();
  const panel = page.getByRole('dialog', { name: 'Call the caterer' });
  const menu = panel.getByRole('group', { name: 'Category' });
  const statusButton = (name) => menu.getByRole('button', { name, exact: true });
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Need help' }).click();
  await panel.getByLabel('What do you need help with?').fill('Need their phone number');
  await panel.getByRole('button', { name: 'Ask for help' }).click();
  await expect(panel.getByLabel('What do you need help with?')).toBeHidden();
  await expect(panel.getByText(/asked for help: Need their phone number/)).toBeVisible();
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'true');

  // Posting an update keeps the status too.
  await panel.getByRole('button', { name: 'Post update' }).click();
  await panel.getByLabel("What's the latest?").fill('Left a voicemail');
  await panel.getByRole('button', { name: 'Post update' }).click();
  await expect(panel.getByText(/posted an update: Left a voicemail/)).toBeVisible();
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'true');

  // To Do | Waiting | Delegated | Done, no heading and no In progress. A change is recorded and can be undone.
  expect(await menu.getByRole('button').allTextContents()).toEqual(['To Do', 'Waiting', 'Delegated', 'Done']);
  await expect(menu.getByText('Status', { exact: true })).toHaveCount(0);
  await statusButton('To Do').click(); // already To Do: nothing changes
  await expect(panel.getByText(/Status: To Do →/)).toHaveCount(0);
  await statusButton('Waiting').click();
  await expect(statusButton('Waiting')).toHaveAttribute('aria-pressed', 'true');
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'false'); // distinct: one pressed at a time
  await expect(panel.getByText('Status: To Do → Waiting')).toBeVisible();
  await panel.getByRole('button', { name: 'Undo' }).click();
  await expect(panel.getByText(/Undone/)).toBeVisible();
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'true');
  // Delegated: waiting on someone outside Many Hands, named. Taking the task (above) did not make it Delegated.
  await expect(statusButton('Delegated')).toHaveAttribute('aria-pressed', 'false');
  await statusButton('Delegated').click();
  const who = panel.getByLabel('Who is doing it?');
  await expect(who).toBeVisible();
  await expect(statusButton('To Do')).toHaveAttribute('aria-pressed', 'true'); // nothing written yet
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(who).toBeHidden();
  await statusButton('Delegated').click();
  await who.fill('Ace Catering Co');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(who).toBeHidden();
  await expect(statusButton('Delegated')).toHaveAttribute('aria-pressed', 'true');
  await expect(statusButton('Waiting')).toHaveAttribute('aria-pressed', 'false'); // distinct from Waiting
  await expect(panel.locator('.delegated-note')).toHaveText('Delegated to Ace Catering Co (outside Many Hands). You are responsible for following up.');
  await expect(panel.getByText('Status: To Do → Delegated to Ace Catering Co (outside Many Hands)')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Delegated to Ace Catering Co' })).toBeVisible();

  // It's listed under Delegated in My tasks (not under To Do or Waiting), with its name.
  await page.goto('./#/tasks');
  const view = (name) => page.getByRole('radio', { name, exact: true });
  await view('To Do').check({ force: true });
  await expect(page.getByText('Nothing on your list. Add a task, or take one from a project.')).toBeVisible();
  await view('Waiting').check({ force: true });
  await expect(page.getByText('Nothing is waiting on something right now.')).toBeVisible();
  await view('Delegated').check({ force: true });
  await openAll(page);
  const listed = page.locator('.tree-task').filter({ hasText: 'Call the caterer' });
  await expect(listed).toHaveCount(1);
  await expect(listed.getByText('Delegated', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Call the caterer' }).click();
  await expect(statusButton('Delegated')).toHaveAttribute('aria-pressed', 'true');

  // Pressing Delegated again edits the name; Waiting clears it (Waiting has no outside person).
  await statusButton('Delegated').click();
  await expect(who).toHaveValue('Ace Catering Co');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await statusButton('Waiting').click();
  await expect(statusButton('Waiting')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('.delegated-note')).toHaveCount(0);
  await expect(panel.getByText('Status: Delegated to Ace Catering Co (outside Many Hands) → Waiting')).toBeVisible();
  await statusButton('Delegated').click();
  await expect(who).toHaveValue('');
  await who.fill('Ace Catering Co');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(statusButton('Delegated')).toHaveAttribute('aria-pressed', 'true');

  // Done keeps the name as a record.
  await statusButton('Done').click();
  await expect(statusButton('Done')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('.delegated-note')).toHaveText('Was delegated to Ace Catering Co (outside Many Hands).');
  await panel.getByRole('button', { name: '‹ Back' }).click();

  // The project page uses the same menu, with no heading and no In progress group. Done stays labelled Done
  // when Include done shows it alongside To Do.
  await page.goto(projectPage);
  const projectView = page.getByRole('radiogroup', { name: 'Which tasks' });
  expect(await projectView.getByRole('radio').evaluateAll((els) => els.map((e) => e.closest('label').textContent.trim())))
    .toEqual(['To Do', 'Waiting', 'Delegated', 'Done']);
  await expect(page.getByText('In progress')).toHaveCount(0);
  await expect(page.getByText('Nothing to do in this project.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Include done' }).check();
  const finished = page.getByRole('listitem').filter({ hasText: 'Call the caterer' });
  await expect(finished.getByText('Done', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Include done' }).uncheck();
  await projectView.getByRole('radio', { name: 'Delegated', exact: true }).check({ force: true });
  await expect(page.getByText('Nothing in this project is delegated outside Many Hands.')).toBeVisible();
  await projectView.getByRole('radio', { name: 'Done', exact: true }).check({ force: true });
  await expect(finished).toHaveCount(1);

  // Back on Today: nothing urgent, and the finished task is not in the lists.
  await page.goto('./#/');
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call the caterer' })).toHaveCount(0);
  // Today is only what's due: no "Next up", no "Needs someone". Add task is the one creation button.
  await expect(page.getByRole('button', { name: 'Add task', exact: true })).toHaveCount(1);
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
  // The real form opens right here (no detour to another page); this account can invite into one organization.
  await boardAction(owner, 'Invite member');
  await expect(owner.getByText(`To Shared Club ${id}`)).toBeVisible();
  await owner.getByLabel('Member email').fill(guestEmail);
  await owner.getByLabel('Project (optional)').selectOption({ label: 'Open house' });
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  // The summary names the organization (blue) and the project (orange).
  const made = owner.getByRole('status').filter({ hasText: `Invitation created for ${guestEmail}` });
  await expect(made).toContainText(`to join Shared Club ${id}, project Open house.`);
  await expect(made).toContainText(`It will appear in their Messages when they sign in to Many Hands using ${guestEmail}`);
  await expect(made).not.toContainText('Send this link');
  await expect(made.locator('.ent-org')).toHaveText(`Shared Club ${id}`);
  await expect(made.locator('.ent-project')).toHaveText('Open house');
  // A link is optional, tucked away, never required.
  await expect(owner.getByRole('button', { name: 'Copy link' })).toBeHidden();

  const guest = await (await browser.newContext()).newPage();
  await signUp(guest, { name: 'Gus Guest', email: guestEmail });
  // Signing up grants nothing by itself.
  await expect(guest.getByText("You aren't in any projects yet")).toBeVisible();

  // The invitation is delivered in Messages (no email, no link), once the address is confirmed.
  await guest.goto('./#/messages');
  await expect(guest.getByText(/Invitations to join an organization appear here once your email is confirmed/)).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
  await verifyEmail(request, guestEmail);
  await guest.getByRole('button', { name: "I've confirmed it" }).click();
  await expect(guest.getByRole('link', { name: 'Messages, 1 invitation' })).toBeVisible(); // the unread badge
  const card = guest.getByRole('listitem', { name: `Invitation to join Shared Club ${id}` });
  await expect(card.getByText('Invitation', { exact: true })).toBeVisible(); // marked as an invitation, not a chat
  await expect(card).toContainText('Olive Owner invited you as member and to the project Open house as contributor');
  await card.getByRole('button', { name: 'Accept invitation' }).click();

  await expect(guest.getByRole('heading', { level: 1, name: 'Open house' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Bake cookies' })).toBeVisible();
  // Every member sees every project in the organization...
  // The invitation is used up: Messages has nothing left to act on.
  await expect(guest.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();
  await guest.goto('./#/projects');
  await expect(expandButton(guest)).toHaveText('Collapse All'); // All Tasks starts fully expanded
  await expect(guest.getByRole('link', { name: 'Board plans' }).first()).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Board task' })).toBeVisible();
  // ...but seeing is not editing: no Add task, no Take, no comments on a project they're not on.
  await guest.getByRole('link', { name: 'Board plans' }).first().click();
  await expect(guest.getByText('You: Can view')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(guest.getByText('Ask one of its project managers to add you.')).toBeVisible();
  await guest.getByRole('link', { name: 'Board task' }).click();
  const panel = guest.getByRole('dialog', { name: 'Board task' });
  await expect(panel.getByText(/Only members of Board plans can take, change or comment/)).toBeVisible();
  await expect(panel.getByRole('button', { name: "I'll do it" })).toHaveCount(0);
  await expect(panel.getByLabel('Add a comment')).toHaveCount(0);
  await panel.getByRole('button', { name: '‹ Back' }).click();
  // Today shows only their own due work, so another project's task isn't there.
  await guest.goto('./#/');
  await expect(guest.getByRole('link', { name: 'Board task' })).toHaveCount(0);

  // Messages: unread conversations. Reading clears them (no reply needed); Mark unread / Mark read.
  // People: grouped under each shared organization (blue heading); never a Personal workspace.
  await guest.goto('./#/people');
  await expect(guest.getByRole('link', { name: `Shared Club ${id}` })).toBeVisible();
  await expect(guest.getByRole('button', { name: `Collapse Shared Club ${id}` })).toHaveAttribute('aria-expanded', 'true');
  await expect(guest.getByText(/Personal/)).toHaveCount(0);
  await expect(guest.getByRole('link', { name: /Olive Owner · Owner/ })).toBeVisible();
  // People never lists the signed-in account itself; the count is of the others.
  await expect(guest.locator('main').getByRole('link', { name: /Gus Guest/ })).toHaveCount(0);
  // One button: "Collapse" only while every group is open, otherwise "Expand".
  const groups = expandButton(guest);
  await expect(groups).toHaveText('Collapse');
  await groups.click();
  await expect(groups).toHaveText('Expand');
  await expect(guest.getByRole('link', { name: /Olive Owner/ })).toBeHidden();
  await groups.click();
  await expect(groups).toHaveText('Collapse');
  await guest.getByRole('button', { name: `Collapse Shared Club ${id}` }).click(); // by its own triangle
  await expect(groups).toHaveText('Expand');
  await groups.click();
  // The owner sees the guest, not themself.
  await owner.goto('./#/people');
  await expect(owner.getByRole('link', { name: /Gus Guest/ })).toBeVisible();
  await expect(owner.locator('main').getByRole('link', { name: /Olive Owner/ })).toHaveCount(0);
  await guest.getByRole('link', { name: /Olive Owner/ }).click();
  await expect(guest).toHaveURL(/org=/); // the organization travels with the link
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

test('Projects tree: organization → project → task, expand/collapse, search, sorting, labels and colors', async ({ page }, info) => {
  const id = stamp();
  const phone = info.project.name === 'phone';
  await signUp(page, { name: 'Bea Board', email: `bea${id}@example.com` });
  // "New organization" with an invalid, then a valid, short label. The format help is behind an "i" button.
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill('Meadow Lake Estates Homeowners Association');
  const help = page.getByRole('button', { name: 'Short label format', exact: true });
  await expect(page.getByText('Used in compact lists, for example ALNO or MLEHOA.')).toBeHidden();
  await expect(help).toHaveAccessibleDescription(/Used in compact lists/); // read out even while closed
  if (phone) await help.tap(); else await help.click();
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Used in compact lists, for example ALNO or MLEHOA.')).toBeVisible();
  await page.getByRole('button', { name: 'Close: Short label format' }).click();
  await expect(page.getByText('Used in compact lists, for example ALNO or MLEHOA.')).toBeHidden();
  await expect(help).toBeFocused();
  await page.keyboard.press('Enter'); // keyboard opens it too
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(help).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('textbox', { name: /Short label/ }).fill('MLE HOA');
  await expect(page.getByText('Use one word, with no spaces.')).toBeVisible(); // errors are never hidden
  await expect(page.getByRole('button', { name: 'Create organization' })).toBeDisabled();
  await page.getByRole('textbox', { name: /Short label/ }).fill('MLEHOA');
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
  c = await entity('h1.bar-title', '--project-fg');
  expect(c.got).toBe(c.want);

  await page.goto('./#/projects');
  // One "All Tasks" heading. Entering All Tasks is fully expanded: every organization, project and task.
  await expect(page.getByRole('heading', { name: /^All Tasks\.?$/ })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const hoa = 'Meadow Lake Estates Homeowners Association';
  const expand = expandButton(page);
  await expect(page.getByRole('link', { name: hoa })).toBeVisible();
  await expect(page.getByText('1 project · 2 tasks')).toBeVisible();
  await expect(page.getByText('1 project · 0 tasks')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(expand).toHaveText('Collapse All');
  // The button is the leftmost item of the toolbar, then Include done and Include archived, then the creation buttons.
  expect(await page.getByRole('group', { name: 'Filters' }).locator(':scope > *').evaluateAll((els) => els.map((e) => e.className.split(' ')[0])))
    .toEqual(['tool-btn', 'tool-check', 'tool-check', 'create-tools']);
  expect(await page.getByRole('group', { name: 'Filters' }).locator(':scope > *').evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent.trim())))
    .toEqual(['Collapse All', 'Include done', 'Include archived']);
  await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0);
  await expand.click(); // Collapse All: organization rows only
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeHidden();
  await expect(expand).toHaveText('Expand One Level');
  await expand.click();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await expect(expand).toHaveText('Expand All');

  // An organization's triangle hides and shows its projects only; a project's triangle shows its tasks.
  await page.getByRole('button', { name: `Collapse ${hoa}` }).click();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeHidden();
  await expect(expand).toHaveText('Expand One Level'); // one organization closed again: the first level isn't complete
  const orgTri = page.getByRole('button', { name: `Expand ${hoa}` });
  await expect(orgTri).toHaveAttribute('aria-expanded', 'false');
  await orgTri.click();
  await expect(page.getByRole('button', { name: `Collapse ${hoa}` })).toHaveAttribute('aria-expanded', 'true');
  await expect(expand).toHaveText('Expand All');
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByText('2 tasks', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await page.getByRole('button', { name: 'Expand Pool opening' }).click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(expand).toHaveText('Collapse All'); // every level that can open is open (Quarterly review is empty)
  // Task rows don't repeat their organization or project.
  const taskRow = phone ? page.locator('.tree-task').filter({ hasText: 'Hire a lifeguard' }) : page.locator('tr.tr-task').filter({ hasText: 'Hire a lifeguard' });
  await expect(taskRow).not.toContainText('Pool opening');
  await expect(taskRow).not.toContainText('MLEHOA');
  // An empty project is still listed.
  await page.getByRole('button', { name: 'Expand Quarterly review' }).click();
  await expect(page.getByText('No tasks to do')).toBeVisible();

  // Colors: organizations blue, projects orange; the Projects tab is left alone.
  c = await entity('.tree-org .tree-name', '--org-fg');
  expect(c.got).toBe(c.want);
  c = await entity('.tree-project .tree-name', '--project-fg');
  expect(c.got).toBe(c.want);
  c = await entity('.nav-link.active', '--project-fg');
  expect(c.got).not.toBe(c.want);

  // Coming back from a task or a project restores this visit's tree.
  await page.getByRole('link', { name: 'Hire a lifeguard' }).click();
  await page.getByRole('dialog', { name: 'Hire a lifeguard' }).getByRole('button', { name: '‹ Back' }).click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await page.getByRole('link', { name: 'Pool opening' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pool opening' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to All Tasks' }).click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(page.getByText('No tasks to do')).toBeVisible();

  // Entering from the navigation starts fresh, fully expanded, even after Collapse All.
  const nav = page.getByRole('navigation', { name: 'Main' });
  await closeAll(page);
  await nav.getByRole('link', { name: 'Today' }).click();
  await nav.getByRole('link', { name: 'All Tasks' }).click();
  await expect(page.getByRole('link', { name: hoa })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(expand).toHaveText('Collapse All');
  await expand.click();
  await expect(expand).toHaveText('Expand One Level');
  await nav.getByRole('link', { name: 'All Tasks' }).click(); // tapping it again while here too
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(expand).toHaveText('Collapse All');
  await expand.click(); // back to organization rows for the cycle below
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeHidden();

  // One button, three steps, then back to the start.
  await expect(expand).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^(Collapse All|Expand All)$/ })).toHaveCount(0);
  await expand.click();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await expect(expand).toHaveText('Expand All');
  await expand.click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toBeVisible();
  await expect(expand).toHaveText('Collapse All');
  // Closing one project by its triangle makes it partly open; opening it again, fully open.
  await page.getByRole('button', { name: 'Collapse Pool opening' }).click();
  await expect(expand).toHaveText('Expand All');
  await page.getByRole('button', { name: 'Expand Pool opening' }).click();
  await expect(expand).toHaveText('Collapse All');
  await expand.click();
  await expect(expand).toHaveText('Expand One Level');
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toBeHidden();
  await page.getByRole('button', { name: `Expand ${hoa}` }).click(); // MLEHOA open by hand, Corser Partners still closed
  await expect(expand).toHaveText('Expand One Level');

  // Search reveals the matches with their organization and project; clearing it restores this visit's tree.
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search projects and tasks' }).click();
  const search = page.getByRole('searchbox', { name: /Search/ });
  await expect(search).toBeFocused();
  await search.fill('lifeguard');
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Corser Partners' })).toHaveCount(0);
  // During a search the same three steps act on what the search shows, never on the remembered tree.
  await expect(expand).toHaveText('Collapse All');
  await expand.click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await expect(expand).toHaveText('Expand One Level');
  await expand.click();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await expand.click();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();
  // The toolbar (categories, then the button and the filters) stays above the field; the result message right under it.
  const filters = page.getByRole('group', { name: 'Filters' });
  const fBox = await filters.boundingBox();
  const sBox = await search.boundingBox();
  expect(fBox.y + fBox.height).toBeLessThanOrEqual(sBox.y + 1);
  await expect(filters.getByRole('checkbox', { name: 'Include done' })).toBeVisible();
  await expect(filters.getByRole('checkbox', { name: 'Include archived' })).toBeVisible();
  await search.fill('zzz nothing');
  // The status sits right under the field: "No results", saying which filters are off.
  await expect(page.getByRole('heading', { level: 1, name: 'All Tasks › Search' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'No results for “zzz nothing” in To Do (done tasks and archived projects not included).' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand Corser Partners' })).toHaveAttribute('aria-expanded', 'false');
  await expect(expand).toHaveText('Expand One Level'); // the remembered tree is back, untouched by the search

  // No Sort by menu or View menu any more. Desktop keeps sortable column headings.
  await expect(page.getByRole('group', { name: 'Sort by' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View options' })).toHaveCount(0);
  await openAll(page);
  if (!phone) {
    for (const name of ['Org > Proj > Tasks', 'Member', 'Status', 'Due']) {
      await expect(page.getByRole('columnheader', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    const taskHead = page.getByRole('columnheader', { name: /^Org > Proj > Tasks/ });
    await expect(taskHead).toHaveAttribute('aria-sort', 'none');
    await taskHead.getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(taskHead).toHaveAttribute('aria-sort', 'ascending');
    expect(await page.locator('.board-task').allTextContents()).toEqual(['Clean the deck', 'Hire a lifeguard']);
    await page.keyboard.press('Enter');
    await expect(taskHead).toHaveAttribute('aria-sort', 'descending');
    expect(await page.locator('.board-task').allTextContents()).toEqual(['Hire a lifeguard', 'Clean the deck']);
  }

  // Include done: a visible checkbox. Done tasks come and go; their project stays; the status is unchanged.
  await page.getByRole('link', { name: 'Clean the deck' }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: "I'll do it" }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('dialog', { name: 'Clean the deck' }).getByRole('button', { name: '‹ Back' }).click();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Pool opening' })).toBeVisible();
  const includeDone = page.getByRole('checkbox', { name: 'Include done' });
  await includeDone.check();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toBeVisible();
  await includeDone.uncheck();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  // The Done category lists finished tasks whatever the box said, and shows it ticked and fixed meanwhile.
  await page.locator('label.seg-item', { hasText: 'Done' }).click();
  await expect(includeDone).toBeChecked();
  await expect(includeDone).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toHaveCount(0);
  await page.locator('label.seg-item', { hasText: 'Waiting' }).click();
  await expect(includeDone).not.toBeChecked();
  await expect(page.getByRole('link', { name: 'Clean the deck' })).toHaveCount(0);
  await page.locator('label.seg-item', { hasText: 'To Do' }).click();
  await expect(includeDone).toBeEnabled();
  await expect(includeDone).not.toBeChecked(); // the person's own choice is back
  await expect(page.getByRole('link', { name: 'Hire a lifeguard' })).toBeVisible();

  // Include archived is its own visible checkbox, independent of Include done in both directions.
  await page.getByRole('link', { name: 'Quarterly review' }).click();
  await page.getByText('Project settings').click();
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.locator('.row-badges').getByText('Archived', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to All Tasks' }).click();
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toHaveCount(0);
  const includeArchived = page.getByRole('checkbox', { name: 'Include archived' });
  await includeDone.check();
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toHaveCount(0); // done doesn't bring archived
  await includeDone.uncheck();
  await includeArchived.check();
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toBeVisible(); // archived without done
  // Searching finds the archived (empty) project too, while it's included.
  await page.getByRole('button', { name: 'Search projects and tasks' }).click();
  await page.getByRole('searchbox', { name: /Search/ }).fill('quarterly');
  await expect(page.getByRole('link', { name: 'Quarterly review' })).toBeVisible();
  await includeArchived.uncheck();
  await expect(page.getByRole('status').filter({ hasText: 'No results for “quarterly”' })).toBeVisible();
  await page.getByRole('button', { name: 'Close search' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await includeDone.check();
  await expect(includeArchived).not.toBeChecked();

  // The organization name opens its details (the triangle is a separate control). The short label is edited there.
  await page.getByRole('link', { name: 'Corser Partners' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Corser Partners' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await page.getByText('Organization name and short label').click();
  await page.getByRole('textbox', { name: /Short label/ }).fill('CORSER');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  // The compact switcher shows the short label in blue; the name isn't repeated as another title.
  await expect(page.getByRole('button', { name: 'CORSER: switch organization' })).toBeVisible();

  // My tasks: the four views, no separate title, a compact Add task.
  await page.goto('./#/tasks');
  for (const name of ['To Do', 'Waiting', 'Delegated', 'Done']) await expect(page.getByRole('radio', { name })).toBeAttached();
  await expect(page.getByRole('heading', { level: 1, name: 'My tasks' })).toHaveCount(1);
  await expect(page.getByText('Show', { exact: true })).toHaveCount(0);

  // No horizontal scrolling.
  await page.goto('./#/projects');
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
});

test('every main screen has one title and no repeated heading', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Hedda Heading', email: `hedda${id}@example.com` });
  await startOrgAndProject(page, `Heading Club ${id}`, 'Spring fair');
  await addTask(page, 'Book tables');
  for (const path of ['./#/', './#/tasks', './#/projects', './#/people', './#/messages', './#/me', './#/org', './#/invites', './#/calendar']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const headings = await page.locator('main h1, main h2').allTextContents();
    const seen = new Set();
    for (const h of headings.map((t) => t.replace(/\d+$/, '').trim())) {
      expect(seen.has(h), `"${h}" repeated on ${path}`).toBe(false);
      seen.add(h);
    }
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(sw, `no sideways scrolling on ${path}`).toBeLessThanOrEqual(cw);
  }
  // Today: compact date line, no greeting; the three creation buttons, each its own visible button.
  await page.goto('./#/');
  await expect(page.getByRole('heading', { name: /^Hi,/ })).toHaveCount(0);
  for (const name of ['Add task', 'Add project', 'Add organization']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  // The organization page: name once, Invite member opens the form, help opens and closes.
  await page.goto('./#/org');
  await expect(page.getByText(`Heading Club ${id}`, { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Member email')).toHaveCount(0);
  await page.getByRole('button', { name: 'Invite member' }).click();
  await expect(page.getByLabel('Member email')).toBeVisible();
  const about = page.getByRole('button', { name: 'Who sees what in this organization', exact: true });
  await about.click();
  await expect(page.getByText(/Members see each other's names/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Members see each other's names/)).toBeHidden();
});

test('Today and My tasks group by organization and project; the global Add task starts in Personal', async ({ page }) => {
  const id = stamp();
  const club = `Grouping Club ${id}`;
  await signUp(page, { name: 'Gail Group', email: `gail${id}@example.com` });
  await startOrgAndProject(page, club, 'Spring fair');
  // Inside a project, Add task keeps that project and shows where the task goes.
  await page.getByRole('button', { name: 'Add task' }).first().click();
  let dialog = page.getByRole('dialog', { name: 'Add task' });
  await expect(dialog.getByLabel('Organization', { exact: true })).toHaveText(club);
  await expect(dialog.getByLabel('Project', { exact: true })).toHaveText('Spring fair');
  await expect(dialog.getByRole('combobox', { name: 'Organization' })).toHaveCount(0); // shown, not changeable
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.goto('./#/projects');
  await boardAction(page, 'New project');
  await page.getByLabel('Project name').fill('Bake sale');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bake sale' })).toBeVisible();

  // My tasks → Add task: Personal and its default project, every time, before anything is saved.
  await page.goto('./#/tasks');
  const openAdd = async () => {
    await page.getByRole('button', { name: 'Add task' }).click();
    dialog = page.getByRole('dialog', { name: 'Add task' });
    await expect(dialog.getByRole('combobox', { name: 'Organization' })).toBeVisible();
  };
  await openAdd();
  const orgSelect = dialog.getByRole('combobox', { name: 'Organization' });
  const projectSelect = dialog.getByRole('combobox', { name: 'Project' });
  await expect(orgSelect.locator('option:checked')).toHaveText('Personal (only you)');
  await expect(projectSelect.locator('option:checked')).toHaveText('Personal tasks (new)');
  await dialog.getByLabel('What needs doing?').fill('Renew passport');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
  // The tree starts fully expanded, so the new task shows at once, under the same column heading.
  await expect(page.getByText('Personal (only you)')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Renew passport' })).toBeVisible();
  await expect(expandButton(page)).toHaveText('Collapse All');
  await expect(page.getByText('Org > Proj > Tasks')).toBeVisible();
  await expandButton(page).click();
  await expect(expandButton(page)).toHaveText('Expand One Level');
  await expect(page.getByText('Org > Proj > Tasks')).toBeVisible(); // the same heading collapsed
  await expandButton(page).click();
  await expect(expandButton(page)).toHaveText('Expand All');
  await expect(page.getByRole('link', { name: 'Personal tasks' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Renew passport' })).toBeHidden();
  await page.getByRole('button', { name: 'Expand Personal tasks' }).click();
  await expect(page.getByRole('link', { name: 'Renew passport' })).toBeVisible();

  // Reopened: Personal again. Switching organization needs an explicit project when there are several.
  await openAdd();
  await expect(orgSelect.locator('option:checked')).toHaveText('Personal (only you)');
  await expect(projectSelect.locator('option:checked')).toHaveText('Personal tasks');
  await dialog.getByLabel('What needs doing?').fill('Buy flour');
  await orgSelect.selectOption({ label: club });
  await expect(projectSelect.locator('option:checked')).toHaveText('Choose a project');
  await expect(dialog.getByText('Choose a project in this organization.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add task' })).toBeDisabled();
  await projectSelect.selectOption({ label: 'Bake sale' });
  await dialog.getByText('More details (optional)').click();
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await dialog.getByLabel('Due date').fill(today);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: club })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bake sale' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Spring fair' })).toHaveCount(0); // groups without my tasks are hidden

  // Today: the same tree, only what's due, fully expanded at first; one row with a short "Due today" badge.
  await page.goto('./#/');
  await expect(page.getByRole('link', { name: club })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bake sale' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Personal tasks' })).toHaveCount(0); // nothing due there
  await expect(page.getByRole('link', { name: 'Buy flour' })).toBeVisible();
  await expect(expandButton(page)).toHaveText('Collapse All');
  const flour = page.locator('.tree-task').filter({ hasText: 'Buy flour' });
  await expect(flour).toHaveCount(1);
  await expect(flour.getByText('Due today')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Add task', exact: true })).toHaveCount(1);
  // Mark done with Undo, from the tree.
  await flour.getByRole('button', { name: 'Mark “Buy flour” done' }).click();
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Buy flour' })).toBeVisible();
  // Collapse All leaves organization rows. Each screen keeps its own view during the visit.
  await expect(expandButton(page)).toHaveText('Collapse All');
  await expandButton(page).click();
  await expect(expandButton(page)).toHaveText('Expand One Level');
  await expect(page.getByRole('link', { name: 'Bake sale' })).toBeHidden();
  await page.goto('./#/tasks');
  await expect(page.getByRole('link', { name: 'Bake sale' })).toBeVisible(); // My tasks keeps its own view
  await expect(expandButton(page)).toHaveText('Expand All'); // its own view: organizations open, Bake sale closed
  await expect(page.getByRole('button', { name: /^(Collapse All|Expand One Level)$/ })).toHaveCount(0); // one button, never a set
  // A new visit (here, a reload) starts fully expanded again.
  await page.reload();
  await expect(page.getByRole('link', { name: club })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Buy flour' })).toBeVisible();
  await expect(expandButton(page)).toHaveText('Collapse All');
  // The button comes first and shares one line with Include done.
  const tools = page.getByRole('group', { name: 'List tools' });
  const check = await tools.locator('.tool-check').boundingBox();
  const button = await tools.locator('.expand-btn').boundingBox();
  expect(Math.abs((check.y + check.height / 2) - (button.y + button.height / 2))).toBeLessThan(4);
  expect(button.x).toBeLessThan(check.x);
});

test('on a shared device, logging out wipes the offline copy before the next person signs in', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Pat Private', email: `pat${id}@example.com` });
  await page.getByRole('button', { name: 'Start my private list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Personal tasks' })).toBeVisible();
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

test('an owner of both organizations moves a whole project in the app, with a preview first', async ({ page }, info) => {
  const id = stamp();
  const from = `Moving Club ${id}`;
  const to = `Second Club ${id}`;
  await signUp(page, { name: 'Moe Mover', email: `moe${id}@example.com` });
  await startOrgAndProject(page, from, 'Food drive');
  await addTask(page, 'Collect cans');
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill(to);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.goto('./#/projects');
  await expect(expandButton(page)).toHaveText('Collapse All'); // All Tasks starts fully expanded
  await page.getByRole('link', { name: 'Food drive' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Food drive' })).toBeVisible();

  await expect(page.getByRole('link', { name: 'Collect cans' })).toBeVisible();
  const select = page.getByLabel('Move the whole project to');
  const openMove = () => expect(async () => {
    if (!(await select.isVisible())) await page.getByText('Move to organization', { exact: true }).click();
    await expect(select).toBeVisible({ timeout: 1000 });
  }).toPass();
  await openMove();
  await expect(select.locator('option')).toHaveText(['Choose an organization…', to, 'Personal (only you) (new)']);
  await select.selectOption({ label: to });
  const preview = page.getByLabel('What this move will do');
  await expect(preview).toContainText(`Food drive moves from ${from} to ${to}`);
  await expect(preview).toContainText('1 task · 0 comments');
  await expect(preview).toContainText('No one is invited or added automatically.');
  await expect(preview.getByRole('checkbox')).toHaveCount(0); // everyone on it is also in the destination
  if (info.project.name === 'phone') await page.screenshot({ path: 'test-results/move-preview-phone.png', fullPage: true });
  await page.getByRole('button', { name: `Move to ${to}` }).click();
  await expect(page.getByRole('status').filter({ hasText: `Moved to ${to}` })).toBeVisible();

  // Same project page (ids kept), now in the destination, with its task.
  await expect(page.locator('.page-bar')).toContainText(to);
  await expect(page.getByRole('link', { name: 'Collect cans' })).toBeVisible();
  await expect(page.getByRole('note', { name: 'Project move not finished' })).toHaveCount(0);
  await page.getByText('Project settings', { exact: true }).click();
  await expect(page.getByLabel('Organization', { exact: true })).toHaveText(to);

  // Into my own Personal workspace: private.
  await page.reload();
  await expect(page.getByRole('link', { name: 'Collect cans' })).toBeVisible();
  await openMove();
  await select.selectOption({ label: 'Personal (only you) (new)' });
  await expect(page.getByLabel('What this move will do')).toContainText('only you will see this project');
  await page.getByRole('button', { name: /^Move to Personal/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Moved to Personal' })).toBeVisible();
  await expect(page.locator('.page-bar')).toContainText('Personal · only you');
  await expect(page.getByRole('link', { name: 'Collect cans' })).toBeVisible();

  // A move interrupted after its first step (say, the phone went offline) is finished from the project page.
  const projectId = page.url().split('/projects/')[1];
  await page.evaluate(async ({ projectId: pid, to: dest }) => {
    const { db, auth } = await import('/many-hands/src/firebase.js');
    const { startMove } = await import('/many-hands/src/services/transfer.js');
    // The very module instance the app loaded (same URL, including Vite's version query).
    const firestoreUrl = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/deps/firebase_firestore.js'));
    const { getDocs, query, collection, where } = await import(firestoreUrl);
    const orgs = await getDocs(query(collection(db, 'orgMembers'), where('uid', '==', auth.currentUser.uid)));
    const destId = orgs.docs.map((d) => d.data().orgId).find((id) => !id.startsWith('personal-'));
    await startMove(db, auth.currentUser.uid, { projectId: pid, from: `personal-${auth.currentUser.uid}`, to: destId });
    return dest;
  }, { projectId, to });
  const banner = page.getByRole('note', { name: 'Project move not finished' });
  await expect(banner).toContainText('This project is still moving from Personal (only you) (started by you)');
  await expect(page.locator('.page-bar')).not.toContainText('Personal'); // already in the destination
  if (info.project.name === 'phone') await page.screenshot({ path: 'test-results/move-finish-phone.png', fullPage: true });
  await banner.getByRole('button', { name: 'Finish moving' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Collect cans' })).toBeVisible();
});
