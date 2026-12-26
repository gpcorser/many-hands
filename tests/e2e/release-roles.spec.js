// Roles, editing, comments and contextual actions (ADR-018), end to end against the local emulators only.
// Synthetic accounts, unique per run. Screenshots go to test-results/screens.
//   Olive Owner     creates the organization, has a profile photo
//   Adam Admin      administrator, on no project: creates and edits anyway
//   Vera Viewer     viewer: reads and comments, nothing else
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

async function drawnPng(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    const x = c.getContext('2d');
    x.fillStyle = '#2f855a'; x.fillRect(0, 0, 160, 240);
    x.fillStyle = '#dd6b20'; x.fillRect(160, 0, 160, 240);
    return c.toDataURL('image/png').split(',')[1];
  });
  return { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

/** From the getting-started screen: an organization, then a project from its row's "+ Project". */
async function orgWithProject(page, club, project) {
  await page.getByRole('button', { name: 'New organization', exact: true }).click();
  await page.getByLabel('Organization name').fill(club);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.goto('./#/projects');
  await page.getByRole('button', { name: `Add project to ${club}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Add project' });
  await expect(dialog.getByText(`In ${club}`)).toBeVisible(); // the parent, shown once as context
  await expect(dialog.getByLabel('Organization', { exact: true })).toHaveCount(0); // never chosen again
  await dialog.getByLabel('Project name').fill(project);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: project, exact: true }).first()).toBeVisible();
}

async function addTaskTo(page, project, title) {
  await page.getByRole('button', { name: `Add task to ${project}` }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await expect(dialog.getByText(`› ${project}`)).toBeVisible();
  await expect(dialog.getByLabel('Project', { exact: true })).toHaveCount(0);
  await dialog.getByLabel('What needs doing?').fill(title);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

async function inviteAs(owner, email, role) {
  await owner.goto('./#/org');
  await expect(owner.getByRole('heading', { level: 2, name: /^Members/ })).toBeVisible();
  const open = owner.getByRole('button', { name: 'Invite member' });
  if (!(await owner.getByLabel('Member email').isVisible())) await open.click();
  await owner.getByLabel('Member email').fill(email);
  await owner.getByLabel('Role', { exact: true }).selectOption({ label: role });
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  await expect(owner.getByRole('status').filter({ hasText: `Invitation created for ${email}` })).toContainText(`as ${role.toLowerCase()}`);
}

async function join(browser, request, { name, email }) {
  const page = await (await browser.newContext()).newPage();
  await signUp(page, { name, email });
  await verifyEmail(request, email);
  await page.goto('./#/messages');
  await page.getByRole('button', { name: "I've confirmed it" }).click();
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  return page;
}

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('roles end to end: an administrator edits without project membership, a viewer comments, deletes are confirmed', async ({ browser, request }, info) => {
  test.skip(info.project.name === 'phone', 'three accounts once is enough; phone layouts are covered below');
  test.setTimeout(300_000);
  const id = stamp();
  const club = `Roles Club ${id}`;
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Olive Owner', email: `olive${id}@example.com` });
  await orgWithProject(owner, club, 'Spring fair');
  await addTaskTo(owner, 'Spring fair', 'Fix the faucet');

  // The owner has a profile photo; comments must still look exactly like everyone else's.
  await owner.goto('./#/me/edit');
  await owner.setInputFiles('#photo-file', await drawnPng(owner));
  await owner.getByRole('region', { name: 'Profile photo' }).getByRole('button', { name: 'Save photo' }).click();
  await expect(owner.getByRole('region', { name: 'Profile photo' }).getByRole('button', { name: 'Choose another photo' })).toBeVisible();

  await inviteAs(owner, `adam${id}@example.com`, 'Administrator');
  await inviteAs(owner, `vera${id}@example.com`, 'Viewer');
  const adam = await join(browser, request, { name: 'Adam Admin', email: `adam${id}@example.com` });
  const vera = await join(browser, request, { name: 'Vera Viewer', email: `vera${id}@example.com` });

  // ---- the administrator: creation and Edit/Delete controls, with no project membership
  await expect(adam.getByRole('button', { name: `Add project to ${club}` })).toBeVisible();
  await addTaskTo(adam, 'Spring fair', 'Order mulch');
  await expect(adam.getByRole('link', { name: 'Edit task “Fix the faucet”' })).toBeVisible();
  await expect(adam.getByRole('button', { name: 'Delete task “Fix the faucet”' })).toBeVisible();
  await adam.getByRole('checkbox', { name: 'Include done' }).check(); // a filter that must survive the round trip
  await shot(adam, 'all-tasks-admin', info);

  // ---- Edit task: validation, delegation, responsible member, Save returns to the list as it was
  await adam.getByRole('link', { name: 'Fix the faucet', exact: true }).click();
  const form = adam.getByRole('dialog', { name: 'Edit task' });
  await expect(form.getByRole('heading', { level: 1, name: 'Edit task' })).toBeVisible();
  await expect(form.getByLabel('Title', { exact: true })).toHaveValue('Fix the faucet');
  await expect(form.getByText('Edit details')).toHaveCount(0);
  await expect(form.getByRole('button', { name: '‹ Back' })).toHaveCount(0);
  await expect(form.getByRole('heading', { name: 'Comments' })).toBeVisible();
  await expect(form.getByText('Updates and comments')).toHaveCount(0);
  // Optional help: closed until asked for, by click or keyboard; Escape closes it.
  const tip = form.getByRole('button', { name: 'About the responsible member' });
  await expect(form.getByText('A member of this organization who follows the task through.')).toBeHidden();
  await tip.click();
  await expect(form.getByText('A member of this organization who follows the task through.')).toBeVisible();
  await adam.keyboard.press('Escape');
  await expect(form.getByText('A member of this organization who follows the task through.')).toBeHidden();
  await expect(form).toBeVisible(); // Escape closed the tip, not the form
  await tip.focus();
  await adam.keyboard.press('Enter');
  await expect(form.getByText('A member of this organization who follows the task through.')).toBeVisible();
  await form.getByRole('button', { name: 'Close: About the responsible member' }).click();
  await expect(form.getByText('A member of this organization who follows the task through.')).toBeHidden();

  await form.getByLabel('Title', { exact: true }).fill('   ');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Enter a title.')).toBeVisible();
  await form.getByLabel('Title', { exact: true }).fill('Fix the kitchen faucet');
  await form.locator('label.seg-item', { hasText: 'Delegated' }).click();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Enter who is doing it.')).toBeVisible();
  await form.getByLabel('Who is doing it?').fill('Ace Plumbing');
  await form.getByLabel('Responsible', { exact: true }).selectOption({ label: 'Vera Viewer' });
  await shot(adam, 'edit-task', info);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(adam.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await expect(adam.getByRole('checkbox', { name: 'Include done' })).toBeChecked(); // filters kept
  await adam.getByRole('radio', { name: 'Delegated' }).check({ force: true });
  await expect(adam.getByRole('link', { name: 'Fix the kitchen faucet', exact: true })).toBeVisible();
  await adam.getByRole('radio', { name: 'To Do' }).check({ force: true });

  // Cancel discards.
  await adam.getByRole('link', { name: 'Order mulch', exact: true }).click();
  await form.getByLabel('Title', { exact: true }).fill('Discard me');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toBeHidden();
  await expect(adam.getByRole('link', { name: 'Order mulch', exact: true })).toBeVisible();
  await expect(adam.getByRole('link', { name: 'Discard me' })).toHaveCount(0);

  // ---- comments: separate from Save, the same for everyone
  await adam.getByRole('radio', { name: 'Delegated' }).check({ force: true });
  await adam.getByRole('link', { name: 'Fix the kitchen faucet', exact: true }).click();
  await form.getByRole('textbox', { name: 'Add a comment' }).fill('I have an extra faucet.');
  await form.getByRole('button', { name: 'Post comment' }).click();
  await expect(form.getByText('Adam Admin: I have an extra faucet.')).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();

  await owner.goto('./#/projects');
  await owner.getByRole('radio', { name: 'Delegated' }).check({ force: true });
  await owner.getByRole('link', { name: 'Fix the kitchen faucet', exact: true }).click();
  const ownerForm = owner.getByRole('dialog', { name: 'Edit task' });
  await ownerForm.getByRole('textbox', { name: 'Add a comment' }).fill('Thanks, Adam!');
  await ownerForm.getByRole('button', { name: 'Post comment' }).click();
  await expect(ownerForm.getByText('Olive Owner: Thanks, Adam!')).toBeVisible(); // the real name, never "You"

  // ---- the viewer: read-only task with Comments; no creation, edit or delete controls anywhere
  await vera.goto('./#/projects');
  await expect(vera.getByRole('link', { name: club }).first()).toBeVisible();
  await expect(vera.getByRole('button', { name: /^Add task to/ })).toHaveCount(0);
  await expect(vera.getByRole('button', { name: /^Add project to/ })).toHaveCount(0);
  await expect(vera.getByRole('link', { name: /^Edit (task|project|organization)/ })).toHaveCount(0);
  await expect(vera.getByRole('button', { name: /^Delete task/ })).toHaveCount(0);
  await expect(vera.getByRole('button', { name: 'Add organization' })).toBeVisible(); // anyone may start their own
  await vera.getByRole('radio', { name: 'Delegated' }).check({ force: true });
  await vera.getByRole('link', { name: 'Fix the kitchen faucet', exact: true }).click();
  const view = vera.getByRole('dialog', { name: 'Task' });
  await expect(view.getByRole('heading', { level: 1, name: 'Fix the kitchen faucet' })).toBeVisible();
  await expect(view.getByText('Delegated to Ace Plumbing')).toBeVisible();
  await expect(view.getByLabel('Title', { exact: true })).toHaveCount(0);
  await expect(view.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(view.getByRole('button', { name: 'Delete task' })).toHaveCount(0);
  await view.getByRole('textbox', { name: 'Add a comment' }).fill('I can bring a wrench.');
  await view.getByRole('button', { name: 'Post comment' }).click();
  await expect(view.getByText('Vera Viewer: I can bring a wrench.')).toBeVisible();
  await expect(view.locator('.comment-text')).toHaveText([
    'Adam Admin: I have an extra faucet.', 'Olive Owner: Thanks, Adam!', 'Vera Viewer: I can bring a wrench.',
  ]);
  // No photos or avatars in comments, and every author is styled the same (the owner has a photo).
  await expect(view.locator('.comments img, .comments .avatar')).toHaveCount(0);
  const styles = await view.locator('.comment').evaluateAll((els) => els.map((el) => {
    const a = getComputedStyle(el.querySelector('.comment-author'));
    const c = getComputedStyle(el);
    const w = getComputedStyle(el.querySelector('.comment-when'));
    return [a.fontSize, a.fontWeight, a.color, c.backgroundColor, c.paddingLeft, w.fontSize, w.color].join('|');
  }));
  expect(new Set(styles).size).toBe(1);
  await shot(vera, 'viewer-task', info);
  await view.getByRole('button', { name: '‹ Back' }).click();

  // ---- deleting: confirm, cancel, failure keeps the dialog, then success
  await adam.goto('./#/projects');
  await adam.getByRole('radio', { name: 'To Do' }).check({ force: true });
  await adam.getByRole('button', { name: 'Delete task “Order mulch”' }).click();
  const confirm = adam.getByRole('alertdialog', { name: 'Delete task?' });
  await expect(confirm).toContainText('Order mulch');
  await expect(confirm).toContainText(club);
  await expect(confirm).toContainText('comments and history');
  await shot(adam, 'delete-confirm', info);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await expect(adam.getByRole('link', { name: 'Order mulch', exact: true })).toBeVisible();
  await adam.getByRole('button', { name: 'Delete task “Order mulch”' }).click();
  await adam.context().setOffline(true);
  await confirm.getByRole('button', { name: 'Delete task' }).click();
  await expect(confirm.getByText(/offline/i)).toBeVisible();
  await expect(confirm).toBeVisible();
  await adam.context().setOffline(false);
  await confirm.getByRole('button', { name: 'Delete task' }).click();
  await expect(confirm).toBeHidden();
  await expect(adam.getByRole('link', { name: 'Order mulch', exact: true })).toHaveCount(0);

  // ---- Edit project and Edit organization: same pattern, back to where they were opened
  await adam.getByRole('link', { name: 'Edit project Spring fair' }).click();
  const editProject = adam.getByRole('dialog', { name: 'Edit project' });
  await expect(editProject.getByRole('heading', { level: 1, name: 'Edit project' })).toBeVisible();
  await expect(editProject.getByLabel('Name', { exact: true })).toHaveValue('Spring fair');
  await editProject.getByLabel('Name', { exact: true }).fill('Thrown away');
  await editProject.getByRole('button', { name: 'Cancel' }).click();
  await expect(editProject).toBeHidden();
  await expect(adam.getByRole('link', { name: 'Spring fair', exact: true }).first()).toBeVisible();
  await adam.getByRole('link', { name: 'Edit project Spring fair' }).click();
  await editProject.getByLabel('Name', { exact: true }).fill('Spring fair 2027');
  await editProject.getByRole('button', { name: 'Save' }).click();
  await expect(editProject).toBeHidden();
  await expect(adam.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await expect(adam.getByRole('link', { name: 'Spring fair 2027', exact: true }).first()).toBeVisible();

  await adam.getByRole('link', { name: `Edit organization ${club}` }).click();
  const editOrg = adam.getByRole('dialog', { name: 'Edit organization' });
  await expect(editOrg.getByLabel('Organization name')).toHaveValue(club);
  await editOrg.getByLabel('Organization name').fill(`${club} (renamed)`);
  await editOrg.getByRole('button', { name: 'Save' }).click();
  await expect(editOrg).toBeHidden();
  await expect(adam.getByRole('link', { name: `${club} (renamed)` }).first()).toBeVisible();

  // ---- role labels: Viewer, never "Member", on the Members list
  await owner.goto('./#/org');
  await expect(owner.getByRole('heading', { level: 2, name: /^Members/ })).toBeVisible();
  await expect(owner.getByLabel('Role for Vera Viewer')).toHaveValue('viewer');
  await expect(owner.getByLabel('Role for Adam Admin')).toHaveValue('admin');

  // ---- promotion: a viewer can't promote anyone (not even themselves); an administrator can promote a viewer
  await vera.goto('./#/org');
  await expect(vera.getByRole('heading', { level: 2, name: /^Members/ })).toBeVisible();
  await expect(vera.getByRole('button', { name: /^Make .* an administrator$/ })).toHaveCount(0);
  await expect(vera.getByRole('combobox', { name: /^Role for / })).toHaveCount(0);
  await adam.goto('./#/org');
  await expect(adam.getByRole('heading', { level: 2, name: /^Members/ })).toBeVisible();
  await expect(adam.getByRole('combobox', { name: /^Role for / })).toHaveCount(0); // the full role picker stays the owner's
  await expect(adam.getByRole('button', { name: 'Make Olive Owner an administrator' })).toHaveCount(0);
  const promote = adam.getByRole('button', { name: 'Make Vera Viewer an administrator' });
  await promote.click();
  const asking = adam.getByRole('alertdialog', { name: 'Make administrator?' });
  await expect(asking).toContainText('Only the owner can change an administrator back to viewer.');
  await asking.getByRole('button', { name: 'Cancel' }).click(); // Cancel changes nothing
  await expect(owner.getByLabel('Role for Vera Viewer')).toHaveValue('viewer');
  await promote.click();
  await shot(adam, 'promote-confirm', info);
  await asking.getByRole('button', { name: 'Make administrator' }).click();
  await expect(asking).toBeHidden();
  await expect(promote).toHaveCount(0);
  await expect(owner.getByLabel('Role for Vera Viewer')).toHaveValue('admin'); // live on the owner's screen
  // Vera can now create, without reloading.
  await vera.goto('./#/projects');
  await expect(vera.getByRole('button', { name: /^Add task to/ }).first()).toBeVisible();
});

test('contextual creation and layouts on Today, My Tasks and All Tasks, including 320px and Tight display', async ({ page }, info) => {
  test.setTimeout(180_000);
  const id = stamp();
  const club = `Layout Club ${id}`;
  await signUp(page, { name: 'Lou Layout', email: `lou${id}@example.com` });
  await orgWithProject(page, club, 'Bake sale');
  await page.getByRole('button', { name: `Add project to ${club}` }).click();
  await page.getByRole('dialog', { name: 'Add project' }).getByLabel('Project name').fill('Empty project');
  await page.getByRole('dialog', { name: 'Add project' }).getByRole('button', { name: 'Create project' }).click();
  await addTaskTo(page, 'Bake sale', 'Buy flour');

  // Today and My Tasks: nothing of mine matches, so no organization or project rows at all (no empty parents
  // just for their creation buttons; All Tasks lists those). + Organization stays.
  for (const [path, heading] of [['./#/', 'Today'], ['./#/tasks', 'My tasks']]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.locator('main .empty, main .all-clear').first()).toBeVisible();
    await expect(page.getByRole('link', { name: club, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Add project to ${club}` })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add task to Empty project' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add task', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add organization' })).toBeVisible();
  }
  // Using a row action neither opens nor toggles its row.
  await page.goto('./#/projects');
  const toggle = page.getByRole('button', { name: 'Collapse Empty project' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Add task to Empty project' }).click();
  await page.getByRole('dialog', { name: 'Add task' }).getByLabel('What needs doing?').fill('Rent tables');
  await page.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'Rent tables', exact: true })).toBeVisible(); // in the chosen project
  await shot(page, 'all-tasks-owner', info);

  // Optional help by touch on phones (no hover needed).
  if (info.project.name === 'phone') {
    await page.getByRole('link', { name: 'Buy flour', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Edit task' });
    await form.getByRole('button', { name: 'About the responsible member' }).tap();
    await expect(form.getByText('A member of this organization who follows the task through.')).toBeVisible();
    await form.getByRole('button', { name: 'Close: About the responsible member' }).tap();
    await expect(form.getByText('A member of this organization who follows the task through.')).toBeHidden();
    await shot(page, 'edit-task-phone', info);
    await form.getByRole('button', { name: 'Cancel' }).tap();
    await expect(form).toBeHidden();
  }

  // 320px: everything wraps; no sideways scrolling; Save and Cancel stay reachable.
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['./#/projects', './#/', './#/tasks']) {
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Add organization' })).toBeVisible();
    expect(await noSideScroll(page), `${path} fits 320px`).toBe(true);
  }
  await page.goto('./#/projects');
  await shot(page, 'all-tasks-320', info);
  await page.getByRole('link', { name: 'Buy flour', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Edit task' });
  await form.getByRole('button', { name: 'Save' }).scrollIntoViewIfNeeded();
  await expect(form.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Cancel' })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'edit-task-320', info);
  await form.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Delete task “Buy flour”' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete task?' })).toBeVisible();
  await shot(page, 'delete-confirm-320', info);
  await page.getByRole('alertdialog', { name: 'Delete task?' }).getByRole('button', { name: 'Cancel' }).click();

  // Tight display: the same Org > Proj > Tasks tree and interaction model, only more compact (ADR-018 update).
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  const widths = info.project.name === 'phone' ? [390, 320] : [1280, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    // Today and My Tasks have nothing of Lou's here, so they list no rows in Tight display either.
    for (const path of ['./#/tasks', './#/']) {
      await page.goto(path);
      await expect(page.getByRole('link', { name: club, exact: true })).toHaveCount(0);
      expect(await noSideScroll(page), `${path} at ${width}px`).toBe(true);
    }
    for (const path of ['./#/projects']) {
      await page.goto(path);
      await page.reload(); // a new visit starts fully expanded
      await expect(page.locator('.expand-btn')).toHaveText('Collapse All');
      await expect(page.getByText('Org > Proj > Tasks').first()).toBeVisible();
      await expect(page.getByRole('button', { name: `Add project to ${club}` })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add task to Empty project' })).toBeVisible();
      await expect(page.getByRole('link', { name: `Edit organization ${club}` })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Edit project Empty project' })).toBeVisible();
      expect(await noSideScroll(page), `${path} at ${width}px`).toBe(true);
    }
    await page.goto('./#/projects');
    await expect(page.getByRole('link', { name: 'Edit task “Rent tables”' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete task “Rent tables”' })).toBeVisible();
    // The same three-step cycle; a row's triangle keeps the label accurate; a row action never toggles its row.
    const expand = page.locator('.expand-btn');
    await expand.click();
    await expect(expand).toHaveText('Expand One Level');
    await expect(page.getByRole('link', { name: 'Rent tables', exact: true })).toBeHidden();
    await expand.click();
    await expect(expand).toHaveText('Expand All');
    await page.getByRole('button', { name: 'Expand Empty project' }).click();
    await expect(page.getByRole('link', { name: 'Rent tables', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Add task to Bake sale' }).click();
    await page.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Expand Bake sale' })).toHaveAttribute('aria-expanded', 'false');
    // Delete is confirmed here too; Cancel changes nothing.
    await page.getByRole('button', { name: 'Delete task “Rent tables”' }).click();
    await page.getByRole('alertdialog', { name: 'Delete task?' }).getByRole('button', { name: 'Cancel' }).click();
    // Opening a task and coming back keeps the expansion.
    await page.getByRole('link', { name: 'Edit task “Rent tables”' }).click();
    await page.getByRole('dialog', { name: 'Edit task' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('link', { name: 'Rent tables', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand Bake sale' })).toHaveAttribute('aria-expanded', 'false');
    await expand.click(); // Expand All
    await expect(expand).toHaveText('Collapse All');
    await shot(page, `tight-display-${width}`, info);
  }
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
});

test('Personal list from Me: created once, then opened; private to its owner', async ({ browser }, info) => {
  test.skip(info.project.name === 'phone', 'two accounts once is enough');
  const id = stamp();
  // Someone in no organization at all.
  const solo = await (await browser.newContext()).newPage();
  await signUp(solo, { name: 'Sol Solo', email: `sol${id}@example.com` });
  await solo.goto('./#/me');
  await expect(solo.getByRole('link', { name: 'Open Personal list' })).toHaveCount(0);
  const tip = solo.getByRole('button', { name: 'About the Personal list' });
  await tip.click();
  await expect(solo.getByText('A private list only you can see.', { exact: false })).toBeVisible();
  await solo.keyboard.press('Escape');
  await solo.getByRole('button', { name: 'Create Personal list' }).click();
  // Creating waits for the server to confirm both records; allow for a slow emulator late in a long run.
  await expect(solo.getByRole('heading', { level: 1, name: 'Personal tasks' })).toBeVisible({ timeout: 45_000 });
  const listUrl = solo.url();
  await addTaskTo(solo, 'Personal tasks', 'Call the dentist');
  // Back on Me: a link to the existing list, never a second "Create".
  await solo.goto('./#/me');
  await expect(solo.getByRole('button', { name: 'Create Personal list' })).toHaveCount(0);
  await solo.reload();
  await expect(solo.getByRole('button', { name: 'Create Personal list' })).toHaveCount(0);
  await solo.getByRole('link', { name: 'Open Personal list' }).click();
  await expect(solo).toHaveURL(listUrl);
  await expect(solo.getByRole('link', { name: 'Call the dentist', exact: true })).toBeVisible();
  await shot(solo, 'personal-list', info);

  // Another account opening the same address sees nothing of it.
  const other = await (await browser.newContext()).newPage();
  await signUp(other, { name: 'Ott Other', email: `ott${id}@example.com` });
  await other.goto(listUrl.replace(/^.*#/, './#'));
  await expect(other.getByText('Call the dentist')).toHaveCount(0);
  await expect(other.getByRole('heading', { level: 1, name: 'Personal tasks' })).toHaveCount(0);
});

