// Today and My tasks list only organizations and projects that hold a matching task; Tight display has no Mark
// done; Members has "+ Member" beside each organization. Local emulators only; synthetic accounts, unique per run.
// Screenshots go to test-results/screens.
import { expect, test } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099';
const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const shot = (page, name, info) => page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: false });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const isoDay = (page, offset = 0) => page.evaluate((n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, offset);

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

async function addOrg(page, name) {
  await page.goto('./#/projects');
  // A new account starts on the getting-started screen (its own form); after that, "+ Organization".
  const start = page.getByRole('button', { name: 'New organization', exact: true });
  const add = page.getByRole('button', { name: 'Add organization' });
  await expect(start.or(add).first()).toBeVisible();
  if (await start.isVisible()) {
    await start.click();
    await page.getByLabel('Organization name').fill(name);
    await page.getByRole('button', { name: 'Create organization' }).click();
    await page.goto('./#/projects');
  } else {
    await add.click();
    const dialog = page.getByRole('dialog', { name: 'Add organization' });
    await dialog.getByLabel('Organization name').fill(name);
    await dialog.getByRole('button', { name: 'Create organization' }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole('button', { name: `Add project to ${name}` })).toBeVisible();
}

async function addProject(page, org, name) {
  await page.goto('./#/projects');
  await page.getByRole('button', { name: `Add project to ${org}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Add project' });
  await dialog.getByLabel('Project name').fill(name);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog).toBeHidden();
  await page.goto('./#/projects');
  await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible();
}

async function addTask(page, project, title, { due = '', mine = false } = {}) {
  await page.getByRole('button', { name: `Add task to ${project}` }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('What needs doing?').fill(title);
  if (due || mine) await dialog.getByText('More details (optional)').click();
  if (due) await dialog.getByRole('textbox', { name: 'Due date' }).fill(due);
  if (mine) await dialog.getByLabel('Who is responsible?').selectOption({ label: 'Me' });
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

/** Open a task's edit form from the list on screen, change it, Save. */
async function editTask(page, title, change) {
  await page.getByRole('link', { name: `Edit task “${title}”` }).click();
  const form = page.getByRole('dialog', { name: 'Edit task' });
  await expect(form.getByLabel('Title', { exact: true })).toHaveValue(title);
  await change(form);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
}

const link = (page, name) => page.locator('main').getByRole('link', { name, exact: true });

test('Today and My tasks list only rows with a matching task, in both displays; Tight has no Mark done', async ({ page }, info) => {
  test.setTimeout(240_000);
  const id = stamp();
  const club = `Focus Club ${id}`;
  const quiet = `Quiet Org ${id}`;
  const today = await isoDay(page);
  const tomorrow = await isoDay(page, 1);
  await signUp(page, { name: 'Fay Focus', email: `fay${id}@example.com` });
  await addOrg(page, club);
  await addProject(page, club, 'Due now');
  await addProject(page, club, 'Someday');
  await addProject(page, club, 'Empty shelf');
  await addOrg(page, quiet);
  await addProject(page, quiet, 'Quiet project');
  await page.goto('./#/projects');
  await addTask(page, 'Due now', 'Water plants', { due: today, mine: true });
  await addTask(page, 'Someday', 'Paint fence', { mine: true });
  await addTask(page, 'Quiet project', 'Unassigned chore');

  // All Tasks still lists every organization and project, empty or not.
  for (const name of [club, quiet, 'Due now', 'Someday', 'Empty shelf', 'Quiet project']) await expect(link(page, name).first()).toBeVisible();

  // Today: only Focus Club > Due now > Water plants. Creation buttons stay on the visible parents.
  await page.goto('./#/');
  await expect(link(page, club)).toBeVisible();
  await expect(link(page, 'Due now')).toBeVisible();
  await expect(link(page, 'Water plants')).toBeVisible();
  for (const name of ['Someday', 'Empty shelf', quiet, 'Quiet project', 'Paint fence']) await expect(link(page, name)).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Add project to ${club}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add task to Due now' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark “Water plants” done' })).toBeVisible();
  await shot(page, 'today-focused', info);

  // My tasks: my two tasks, under their own projects; no empty project, no organization without my work.
  await page.goto('./#/tasks');
  await expect(link(page, club)).toBeVisible();
  await expect(link(page, 'Due now')).toBeVisible();
  await expect(link(page, 'Someday')).toBeVisible();
  for (const name of ['Empty shelf', quiet, 'Quiet project', 'Unassigned chore']) await expect(link(page, name)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark “Paint fence” done' })).toBeVisible();

  // Include done, with an expansion choice kept for a row that stays visible.
  await page.getByRole('button', { name: 'Collapse Due now' }).click();
  await page.getByRole('button', { name: 'Mark “Paint fence” done' }).click();
  await expect(link(page, 'Someday')).toHaveCount(0); // its only task is done
  await expect(page.getByRole('button', { name: 'Expand Due now' })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('checkbox', { name: 'Include done' }).check();
  await expect(link(page, 'Someday')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Include done' }).uncheck();
  await expect(link(page, 'Someday')).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand Due now' }).click();

  // Assignment: taking on the Quiet Org chore brings its organization and project in.
  await page.goto('./#/projects');
  await editTask(page, 'Unassigned chore', (form) => form.getByLabel('Responsible', { exact: true }).selectOption({ label: 'Fay Focus' }));
  await page.goto('./#/tasks');
  await expect(link(page, quiet)).toBeVisible();
  await expect(link(page, 'Quiet project')).toBeVisible();
  await expect(link(page, 'Unassigned chore')).toBeVisible();

  // Category: Waiting moves Water plants out of To Do on both screens.
  await editTask(page, 'Water plants', (form) => form.locator('label.seg-item', { hasText: 'Waiting' }).click());
  await expect(link(page, 'Due now')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Waiting' }).check({ force: true });
  await expect(link(page, 'Due now')).toBeVisible();
  await expect(link(page, quiet)).toHaveCount(0);
  await page.goto('./#/');
  await expect(link(page, club)).toHaveCount(0);
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await page.getByRole('radio', { name: 'Waiting' }).check({ force: true });
  await expect(link(page, 'Water plants')).toBeVisible();
  await page.getByRole('radio', { name: 'To Do' }).check({ force: true });
  await page.goto('./#/tasks');
  await page.getByRole('radio', { name: 'Waiting' }).check({ force: true });
  await editTask(page, 'Water plants', (form) => form.locator('label.seg-item', { hasText: 'To Do' }).click());
  await page.getByRole('radio', { name: 'To Do' }).check({ force: true });

  // Tight display: the same rows on both screens; Edit and Delete stay, Mark done goes.
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  const widths = info.project.name === 'phone' ? [390, 320] : [1280, 320];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./#/');
    await expect(link(page, 'Water plants')).toBeVisible();
    await expect(link(page, club)).toBeVisible();
    for (const name of ['Someday', 'Empty shelf', quiet]) await expect(link(page, name)).toHaveCount(0);
    await expect(page.locator('.row-done')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Edit task “Water plants”' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete task “Water plants”' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add task to Due now' })).toBeVisible();
    expect(await noSideScroll(page), `Today at ${width}px`).toBe(true);
    await shot(page, `today-tight-${width}`, info);
    await page.goto('./#/tasks');
    await expect(link(page, 'Water plants')).toBeVisible();
    await expect(link(page, 'Unassigned chore')).toBeVisible();
    for (const name of ['Someday', 'Empty shelf']) await expect(link(page, name)).toHaveCount(0);
    await expect(page.locator('.row-done')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete task “Unassigned chore”' })).toBeVisible();
    // Delete is still confirmed; Cancel changes nothing.
    await page.getByRole('button', { name: 'Delete task “Unassigned chore”' }).click();
    await page.getByRole('alertdialog', { name: 'Delete task?' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(link(page, 'Unassigned chore')).toBeVisible();
    expect(await noSideScroll(page), `My tasks at ${width}px`).toBe(true);
    await shot(page, `mytasks-tight-${width}`, info);
  }
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();

  // Normal display again: Mark done is back. Date: due tomorrow takes Water plants (and Focus Club) off Today.
  await page.goto('./#/');
  await expect(page.getByRole('button', { name: 'Mark “Water plants” done' })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  if (info.project.name === 'phone') await shot(page, 'today-normal-320', info);
  await editTask(page, 'Water plants', (form) => form.getByRole('textbox', { name: 'Due date' }).fill(tomorrow));
  await expect(link(page, club)).toHaveCount(0);
  await expect(page.getByText('Nothing overdue or due today.')).toBeVisible();
  await page.goto('./#/tasks');
  await expect(link(page, 'Water plants')).toBeVisible(); // still mine, just not today

  // Members: + Member beside each organization I own, opening the form for that organization only.
  await page.goto('./#/people');
  await expect(page.getByRole('button', { name: 'Invite member' })).toHaveCount(0);
  for (const name of [club, quiet]) {
    const tri = page.getByRole('button', { name: `Collapse ${name}` });
    await expect(tri).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: `Add member to ${name}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Invite member' });
    await expect(dialog.getByText(`To ${name}`)).toBeVisible();
    await expect(dialog.getByLabel('Organization', { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('Member email')).toBeVisible();
    if (name === quiet) await shot(page, 'add-member-dialog', info);
    await dialog.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(dialog).toBeHidden();
    await expect(tri).toHaveAttribute('aria-expanded', 'true'); // the row didn't toggle
  }
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'members-add', info);
});

test('+ Member invites into the organization it sits beside; viewers get none', async ({ browser, request }, info) => {
  test.skip(info.project.name === 'phone', 'two accounts once is enough; phone layouts are covered above');
  test.setTimeout(240_000);
  const id = stamp();
  const clubA = `Alpha Club ${id}`;
  const clubB = `Beta Club ${id}`;
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Olga Owner', email: `olga${id}@example.com` });
  await addOrg(owner, clubA);
  await addOrg(owner, clubB);

  // The invitation from Beta's + Member names Beta; the one from Alpha's names Alpha.
  const valEmail = `val${id}@example.com`;
  await owner.goto('./#/people');
  for (const [name, email] of [[clubB, `nobody${id}@example.com`], [clubA, valEmail]]) {
    await owner.getByRole('button', { name: `Add member to ${name}`, exact: true }).click();
    const dialog = owner.getByRole('dialog', { name: 'Invite member' });
    await dialog.getByLabel('Member email').fill(email);
    await expect(dialog.getByLabel('Role', { exact: true })).toHaveValue('viewer');
    await dialog.getByRole('button', { name: 'Create invitation' }).click();
    await expect(dialog.getByRole('status')).toContainText(`Invitation created for ${email} to join ${name} as viewer.`);
    await dialog.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(dialog).toBeHidden();
  }

  const val = await (await browser.newContext()).newPage();
  await signUp(val, { name: 'Val Viewer', email: valEmail });
  await verifyEmail(request, valEmail);
  await val.goto('./#/messages');
  await val.getByRole('button', { name: "I've confirmed it" }).click();
  await val.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(val.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();

  // Val joined Alpha (not Beta). As a viewer, Val sees the members but no + Member anywhere.
  await val.goto('./#/people');
  await expect(link(val, clubA)).toBeVisible();
  await expect(link(val, clubB)).toHaveCount(0);
  await expect(val.getByRole('link', { name: /Olga Owner/ })).toBeVisible();
  await expect(val.getByRole('button', { name: /^Add member to / })).toHaveCount(0);
  await expect(val.getByRole('button', { name: 'Invite member' })).toHaveCount(0);

  // The owner now sees Val under Alpha only, and still has + Member beside both.
  await owner.goto('./#/people');
  await expect(owner.locator('li.tree-org-item', { has: owner.getByRole('link', { name: clubA, exact: true }) }).getByRole('link', { name: /Val Viewer/ })).toBeVisible();
  await expect(owner.locator('li.tree-org-item', { has: owner.getByRole('link', { name: clubB, exact: true }) }).getByText('0 members')).toBeVisible();
  await expect(owner.getByRole('button', { name: /^Add member to / })).toHaveCount(2);

  // My tasks is only what's assigned to me, in every category: a Waiting task Olga gives Val, and a Delegated
  // one Olga created and gave Val, are on Val's My tasks and on All Tasks, never on Olga's My tasks.
  await addProject(owner, clubA, 'Hall');
  await owner.goto('./#/projects');
  await addTask(owner, 'Hall', 'Ask about keys');
  await addTask(owner, 'Hall', 'Fix the lock');
  await editTask(owner, 'Ask about keys', async (form) => {
    await form.locator('label.seg-item', { hasText: 'Waiting' }).click();
    await form.getByLabel('Responsible', { exact: true }).selectOption({ label: 'Val Viewer' });
  });
  await editTask(owner, 'Fix the lock', async (form) => {
    await form.locator('label.seg-item', { hasText: 'Delegated' }).click();
    await form.getByLabel('Who is doing it?').fill('Ace Locksmith');
    await form.getByLabel('Responsible', { exact: true }).selectOption({ label: 'Val Viewer' });
  });
  await owner.getByRole('radio', { name: 'Waiting' }).check({ force: true });
  await expect(link(owner, 'Ask about keys')).toBeVisible(); // All Tasks still has it
  await owner.goto('./#/tasks');
  for (const category of ['To Do', 'Waiting', 'Delegated', 'Done']) {
    await owner.getByRole('radio', { name: category }).check({ force: true });
    await expect(link(owner, 'Ask about keys')).toHaveCount(0);
    await expect(link(owner, 'Fix the lock')).toHaveCount(0);
    await expect(link(owner, clubA)).toHaveCount(0);
  }
  await val.goto('./#/tasks');
  await val.getByRole('radio', { name: 'Waiting' }).check({ force: true });
  await expect(link(val, 'Ask about keys')).toBeVisible();
  await expect(link(val, 'Fix the lock')).toHaveCount(0);
  await val.getByRole('radio', { name: 'Delegated' }).check({ force: true });
  await expect(link(val, 'Fix the lock')).toBeVisible();
  await expect(link(val, 'Ask about keys')).toHaveCount(0);
});
