// Interface revision (PR A): Include done, clearing dates, Back with the navigation kept, Projects › Search,
// People and Me actions, and Tight display. Against the local emulators only; every name is synthetic.
import { expect, test } from '@playwright/test';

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

// Creating is a visible button (Add project, Add organization) on Today, My tasks and All Tasks; the
// getting-started screen has New organization / New project.
const ADD_NAME = { 'New organization': 'Add organization', 'New project': 'Add project' };
async function boardAction(page, name) {
  const direct = page.getByRole('button', { name, exact: true });
  // + Project sits on each organization row (ADR-018); the first one is the newest organization's.
  const add = name === 'New project'
    ? page.getByRole('button', { name: /^Add project to / })
    : page.getByRole('button', { name: ADD_NAME[name] || name, exact: true });
  await expect(direct.or(add).first()).toBeVisible();
  if (await direct.first().isVisible()) await direct.first().click();
  else await add.first().click();
}

// Creating a project from a row keeps the list on screen; open the new project by its link.
// The getting-started form opens the new project by itself once the save resolves, which on a slow
// machine can come after the list has already appeared; so retry until the project page is showing.
async function openProject(page, name) {
  const heading = page.getByRole('heading', { level: 1, name });
  const link = page.getByRole('link', { name, exact: true }).first();
  await expect(async () => {
    if (!(await heading.isVisible())) await link.click({ timeout: 2000 });
    await expect(heading).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
}

async function startOrgAndProject(page, orgName, projectName) {
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill(orgName);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await boardAction(page, 'New project');
  await page.getByRole('textbox', { name: 'Project name' }).fill(projectName);
  await page.getByRole('button', { name: 'Create project' }).click();
  await openProject(page, projectName);
}

// Adds a task from the project page, assigned to me, optionally due on `due` (YYYY-MM-DD).
async function addMyTask(page, title, due = '') {
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('What needs doing?').fill(title);
  await dialog.getByText('More details (optional)').click();
  if (due) await dialog.getByLabel('Due date').fill(due);
  await dialog.getByLabel('Who is responsible?').selectOption({ label: 'Me' });
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

// The one three-step expansion button: "Expand One Level" (organization rows only), "Expand All" (partly
// open), "Collapse All" (all open). Clicking until it says Collapse All opens everything.
const expandButton = (page) => page.locator('.expand-btn');
async function openAll(page) {
  const button = expandButton(page);
  await expect(button).toBeVisible();
  for (let i = 0; i < 2 && (await button.textContent()).trim() !== 'Collapse All'; i += 1) await button.click();
  await expect(button).toHaveText('Collapse All');
}

// The toolbar keeps Include done and the expansion button on one line (when there's room for both).
async function oneLine(page) {
  const tools = page.getByRole('group', { name: 'List tools' });
  const a = await tools.locator('.tool-check').first().boundingBox();
  const b = await tools.locator('.expand-btn').boundingBox();
  expect(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2))).toBeLessThan(4);
}

// Tight display: every visible heading starts at the same left edge as its column's cells, in every row,
// and the heading's text starts at that edge too (a sort arrow goes after the text, never before it).
async function tightAligned(table) {
  await expect(table.locator('.flat-head .flat-th').first()).toBeVisible();
  const worst = await table.evaluate((t) => {
    const shown = (e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
    const textLeft = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects()[0]?.left ?? e.getBoundingClientRect().left; };
    let max = 0;
    for (const th of t.querySelectorAll('.flat-head .flat-th')) {
      if (!shown(th)) continue;
      const left = th.getBoundingClientRect().left;
      max = Math.max(max, Math.abs(textLeft(th.querySelector('button') ?? th) - left));
      const col = [...th.classList].find((c) => c.startsWith('c-'));
      for (const td of t.querySelectorAll(`.flat-row:not(.flat-head) .flat-td.${col}`)) {
        if (!shown(td)) continue;
        max = Math.max(max, Math.abs(td.getBoundingClientRect().left - left));
        const first = [...td.children].find((c) => shown(c) && getComputedStyle(c).position !== 'absolute');
        if (first) max = Math.max(max, Math.abs(first.getBoundingClientRect().left - left));
      }
    }
    return max;
  });
  expect(worst).toBeLessThan(1.5);
}

const noSideScroll = async (page) => {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
};

test('Include done, clearing dates, and Back keep the navigation; unsaved edits are confirmed', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const id = stamp();
  await signUp(page, { name: 'Dana Dates', email: `dana${id}@example.com` });
  await startOrgAndProject(page, `Dates Club ${id}`, 'Garden');
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await addMyTask(page, 'Water the beds', today);
  await addMyTask(page, 'Plant bulbs', today);

  // Today: both due today. Finish one; it leaves Today unless Include done is ticked, and appears once.
  await page.goto('./#/');
  await openAll(page);
  await oneLine(page);
  await expect(page.getByRole('link', { name: 'Water the beds', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Mark .Water the beds. done/ }).click();
  await expect(page.getByRole('link', { name: 'Water the beds', exact: true })).toHaveCount(0);
  const includeDone = page.getByRole('checkbox', { name: 'Include done' });
  await expect(includeDone).not.toBeChecked();
  await includeDone.check();
  await openAll(page);
  await expect(page.getByRole('link', { name: 'Water the beds', exact: true })).toHaveCount(1);
  await expect(page.getByText('1 to do · 1 done')).toBeVisible();

  // My tasks: Include done on To Do; on Waiting shown off and on Done shown on, both fixed and explained.
  await page.goto('./#/tasks');
  const mine = page.getByRole('checkbox', { name: /Include done/ });
  await expect(page.getByText('1 to do', { exact: true })).toBeVisible();
  await page.locator('label.seg-item', { hasText: 'Done' }).click();
  await expect(mine).toBeDisabled();
  await expect(mine).toBeChecked(); // Done lists finished tasks even though the box was off on To Do
  await expect(page.getByText('1 done', { exact: true })).toBeVisible();
  await page.locator('label.seg-item', { hasText: 'To Do' }).click();
  await expect(mine).not.toBeChecked(); // the person's own choice comes back
  await mine.check();
  await expect(page.getByText('1 to do · 1 done')).toBeVisible();
  await page.locator('label.seg-item', { hasText: 'Waiting' }).click();
  await expect(mine).toBeDisabled();
  await expect(mine).not.toBeChecked();
  await page.locator('label.seg-item', { hasText: 'Done' }).click();
  await expect(mine).toBeDisabled();
  await expect(mine).toBeChecked();
  await page.locator('label.seg-item', { hasText: 'To Do' }).click();
  await expect(mine).toBeEnabled();
  await expect(mine).toBeChecked();

  // Clear a due date: saved as empty, still empty after a reload, and the task leaves Today. Status unchanged.
  await page.goto('./#/');
  await openAll(page);
  await page.getByRole('link', { name: 'Plant bulbs', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Edit task' });
  // The navigation stays visible and usable over task details.
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'All Tasks', exact: true })).toBeVisible();
  await panel.getByLabel('Follow up on').fill(today);
  await panel.getByRole('button', { name: 'Clear follow up on' }).click();
  await expect(panel.getByLabel('Follow up on')).toHaveValue('');
  await panel.getByRole('button', { name: 'Clear due date' }).click();
  await expect(panel.getByLabel('Due date')).toHaveValue('');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(panel).toBeHidden(); // Save returns to Today
  await page.reload();
  await expect(page.getByRole('link', { name: 'Plant bulbs', exact: true })).toHaveCount(0);
  await page.goto('./#/tasks');
  await openAll(page);
  await oneLine(page);
  await page.getByRole('link', { name: 'Plant bulbs', exact: true }).click();
  const reopened = page.getByRole('dialog', { name: 'Edit task' });
  await expect(reopened.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'To Do', exact: true })).toBeChecked();
  await expect(reopened.getByLabel('Due date')).toHaveValue('');

  // Unsaved edits: leaving through the navigation asks first; "Cancel" keeps the draft.
  await reopened.getByLabel('Title', { exact: true }).fill('Plant tulip bulbs');
  // On a phone the navigation steps aside while the keyboard is up; dismiss it first.
  const blur = () => page.evaluate(() => document.activeElement?.blur());
  await blur();
  page.once('dialog', (d) => { expect(d.message()).toBe('Discard your unsaved changes?'); d.dismiss(); });
  await nav.getByRole('link', { name: 'All Tasks', exact: true }).click();
  await expect(reopened.getByLabel('Title', { exact: true })).toHaveValue('Plant tulip bulbs');
  await blur();
  page.once('dialog', (d) => d.accept());
  await nav.getByRole('link', { name: 'All Tasks', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();

  // Calendar has a Back button and keeps the navigation. With history Back returns; entered directly it goes to Today.
  await page.goto('./#/tasks');
  if (phone) await page.getByRole('link', { name: 'Calendar', exact: true }).first().click();
  else await nav.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(nav).toBeVisible();
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('link', { name: /^Back to / }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My tasks' })).toBeVisible();
  await page.goto('./#/calendar');
  await page.reload();
  await page.getByRole('link', { name: 'Back to Today', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(nav).toBeVisible();
  await noSideScroll(page);
});

test('Me and People open the real forms; Tight display flattens lists and is remembered', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const id = stamp();
  await signUp(page, { name: 'Tess Tight', email: `tess${id}@example.com` });
  await startOrgAndProject(page, `Tight Club ${id}`, 'Spring fair with a very long project name');
  await addMyTask(page, 'Book a bouncy castle for the afternoon session and confirm insurance');

  // Me: three direct actions, each opening its form right there.
  await page.goto('./#/me');
  await expect(page.getByRole('link', { name: 'New organization or project', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toBeVisible();
  await expect(page.getByLabel('Organization')).toBeVisible(); // a picker: Tight Club and Personal? (only when more than one)
  await page.getByRole('button', { name: 'Invite members' }).click();
  await expect(page.getByLabel('Member email')).toBeVisible();
  await expect(page.getByText(`To Tight Club ${id}`)).toBeVisible();
  await page.getByRole('button', { name: 'New organization' }).click();
  await expect(page.getByLabel('Organization name')).toBeVisible();

  // People: never lists the signed-in account. Tess is alone in Tight Club, so there's nobody to show,
  // no group and no Expand button, but Invite member is still right there.
  await page.goto('./#/people');
  await expect(page.getByText('No other members.')).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: /Tess Tight/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: `Tight Club ${id}`, exact: true })).toHaveCount(0);
  await expect(expandButton(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Invite member' }).click();
  await expect(page.getByLabel('Member email')).toBeVisible();

  // Tight display: a switch next to Dark mode, independent of it.
  await page.goto('./#/me');
  const appearance = page.getByRole('group', { name: 'Appearance' });
  const tight = appearance.getByRole('switch', { name: 'Tight display' });
  const dark = appearance.getByRole('switch', { name: 'Dark mode' });
  const darkBefore = await dark.getAttribute('aria-checked');
  await tight.click();
  await expect(tight).toHaveAttribute('aria-checked', 'true');
  await expect(dark).toHaveAttribute('aria-checked', darkBefore);

  // My tasks: one row per task, Org | Proj | Task (| Person | Status on wider screens), no triangles.
  await page.goto('./#/tasks');
  const table = page.getByRole('table', { name: 'To Do tasks' });
  await expect(table).toBeVisible();
  for (const name of ['Org', 'Proj', 'Task']) await expect(table.getByRole('columnheader', { name })).toBeVisible();
  if (!phone) for (const name of ['Member', 'Status']) await expect(table.getByRole('columnheader', { name })).toBeVisible();
  await expect(expandButton(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Expand / })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Include done/ })).toBeVisible(); // kept, without the button
  await tightAligned(table);
  // The full organization name is there for screen readers; the task opens on tap.
  await expect(table.getByRole('cell', { name: `Tight Club ${id}` }).first()).toBeAttached();
  await table.getByRole('link', { name: /^Book a bouncy castle/ }).click();
  const edit = page.getByRole('dialog', { name: 'Edit task' });
  await expect(edit.getByLabel('Title', { exact: true })).toHaveValue(/Book a bouncy castle/);
  await edit.getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toBeHidden();

  // Projects: empty projects stay as a placeholder row; the tab, filters and search survive switching modes.
  await page.goto('./#/projects');
  await boardAction(page, 'New project');
  await page.getByRole('textbox', { name: 'Project name' }).fill('Empty corner');
  await page.getByRole('button', { name: 'Create project' }).click();
  await openProject(page, 'Empty corner');
  await page.goto('./#/projects');
  const board = page.getByRole('table', { name: 'All tasks by organization and project' });
  await expect(board.getByRole('row').filter({ hasText: 'Empty corner' })).toContainText('No tasks to do');
  await expect(expandButton(page)).toHaveCount(0);
  await tightAligned(board); // long names, an empty row and empty Person/Status cells
  // A sort arrow appears after the heading's text; the text itself doesn't move.
  const taskText = () => board.getByRole('columnheader', { name: /^Task/ }).getByRole('button').evaluate((b) => {
    const r = document.createRange(); r.selectNodeContents(b); return r.getClientRects()[0].left;
  });
  const before = await taskText();
  await board.getByRole('button', { name: /^Task\./ }).click();
  await expect(board.getByRole('columnheader', { name: /^Task/ })).toHaveAttribute('aria-sort', /ascending|descending/);
  expect(Math.abs((await taskText()) - before)).toBeLessThan(1);
  await tightAligned(board);
  await page.getByRole('checkbox', { name: 'Include done' }).check();
  await page.getByRole('button', { name: 'Search projects and tasks' }).click();
  await page.getByRole('searchbox', { name: /Search/ }).fill('bouncy');
  // heading row, the organization and project lines (with their + Project / + Task), and the one match
  await expect(board.getByRole('row')).toHaveCount(4);
  await expect(board.getByRole('button', { name: 'Add task to Spring fair with a very long project name' })).toBeVisible();

  // People: with nobody else to show, still the plain message (and Invite member), no table.
  await page.goto('./#/people');
  await expect(page.getByText('No other members.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite member' })).toBeVisible();
  await expect(expandButton(page)).toHaveCount(0);

  // Remembered for this account on this device.
  await page.goto('./#/tasks');
  await page.reload();
  await expect(page.getByRole('table', { name: 'To Do tasks' })).toBeVisible();

  // Narrow phones (320px): no sideways scrolling in either display.
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['./#/', './#/tasks', './#/projects', './#/people', './#/me', './#/calendar']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await noSideScroll(page);
  }
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  for (const path of ['./#/tasks', './#/projects', './#/people']) {
    await page.goto(path);
    await noSideScroll(page);
  }
  // Back to Tight display at 320px and at large text: headings still line up with their cells.
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  for (const [path, name] of [['./#/tasks', 'To Do tasks'], ['./#/projects', 'All tasks by organization and project']]) {
    await page.goto(path);
    const t = page.getByRole('table', { name });
    await tightAligned(t);
    await page.evaluate(() => { document.body.style.zoom = '1.5'; });
    await tightAligned(t);
    await noSideScroll(page);
    await page.evaluate(() => { document.body.style.zoom = ''; });
  }
});

test('large text: Mark done stays on screen and tappable on Today and My tasks; nothing scrolls sideways', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Lara Large', email: `lara${id}@example.com` });
  await startOrgAndProject(page, `Large Text Club ${id}`, 'Spring cleanup and neighborhood picnic');
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await addMyTask(page, 'Call every volunteer about the parking change', today);
  for (const path of ['./#/', './#/tasks']) {
    await page.goto(path);
    await openAll(page);
    const done = page.getByRole('button', { name: /^Mark “Call every volunteer/ });
    await expect(done).toBeVisible();
    for (const zoom of [1.5, 2]) {
      // Text at 150% and 200% (Android's largest font sizes scale the page much like this).
      await page.evaluate((z) => { document.body.style.zoom = String(z); }, zoom);
      const box = await done.boundingBox();
      const vw = await page.evaluate(() => document.documentElement.clientWidth);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vw + 0.5);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await noSideScroll(page);
    }
    await page.evaluate(() => { document.body.style.zoom = ''; });
  }
});

// Today, My tasks and Projects share one sticky toolbar: To Do | Waiting | Delegated | Done, then the three-step
// expansion button, Include done (and Include archived on Projects). It stays visible while the list scrolls,
// under the page bar on phones, opaque and above the list, and it wraps instead of scrolling sideways.
test('the category bar and tools stay visible while scrolling on Today, My tasks and Projects, and wrap on narrow phones', async ({ page }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === 'phone';
  const id = stamp();
  await signUp(page, { name: 'Stella Sticky', email: `stella${id}@example.com` });
  await startOrgAndProject(page, `Sticky Club ${id}`, 'Harvest supper');
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  for (let i = 1; i <= 12; i += 1) await addMyTask(page, `Supper job ${String(i).padStart(2, '0')}`, today);
  await page.setViewportSize({ width: phone ? 390 : 1280, height: 600 });

  for (const path of ['./#/', './#/tasks', './#/projects']) {
    await page.goto(path);
    await page.reload(); // a new visit: fully expanded
    const bar = page.locator('.list-toolbar');
    const expand = expandButton(page);
    const includeDone = page.getByRole('checkbox', { name: /Include done/ });
    await expect(bar.getByRole('radiogroup', { name: 'Which tasks' })).toBeVisible();
    expect(await bar.getByRole('radio').evaluateAll((els) => els.map((e) => e.closest('label').textContent.trim())))
      .toEqual(['To Do', 'Waiting', 'Delegated', 'Done']);
    await expect(expand).toHaveText('Collapse All');
    await expect(page.getByRole('link', { name: 'Supper job 12', exact: true })).toBeVisible();
    // Three steps and back.
    await expand.click();
    await expect(expand).toHaveText('Expand One Level');
    await expand.click();
    await expect(expand).toHaveText('Expand All');
    await expand.click();
    await expect(expand).toHaveText('Collapse All');
    await expect(page.getByRole('link', { name: 'Supper job 12', exact: true })).toBeVisible();

    // Scroll to the end of the list: the toolbar is still on screen, right under the page bar (phones) or
    // at the top (desktop), opaque, and on top of the list rather than under it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const pageBar = await page.locator('.page-bar').boundingBox();
    const box = await bar.boundingBox();
    expect(Math.abs(box.y - (phone ? pageBar.y + pageBar.height : 0))).toBeLessThan(2);
    // Only + Organization sits in the toolbar; + Project and + Task are on their parent rows (ADR-018).
    const creators = [bar.getByRole('button', { name: 'Add organization', exact: true })];
    await expect(bar.getByRole('button', { name: /^Add (task|project)/ })).toHaveCount(0);
    for (const control of [expand, includeDone, ...creators]) {
      const b = await control.boundingBox();
      expect(b.y).toBeGreaterThanOrEqual(box.y - 1);
      expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 1);
    }
    const topmost = await page.evaluate(() => {
      const t = document.querySelector('.list-toolbar');
      const r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width - 4, r.top + r.height / 2);
      return { inside: t.contains(hit), bg: getComputedStyle(t).backgroundColor };
    });
    expect(topmost.inside).toBe(true);
    expect(topmost.bg).toMatch(/^rgb\(/); // opaque: no alpha channel
    // Still usable while scrolled: collapse from down here.
    await expand.click();
    await expect(expand).toHaveText('Expand One Level');
    await noSideScroll(page);
  }

  // All Tasks on a narrow phone: the toolbar wraps (Include archived and the creation buttons may take later
  // lines); nothing is cut off or scrolls sideways, and the order stays button, Include done, Include archived,
  // then + Organization. Same on Today and My tasks (without Include archived).
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [path, group, count] of [['./#/projects', 'Filters', 3], ['./#/', 'List tools', 2], ['./#/tasks', 'List tools', 2]]) {
    await page.goto(path);
    const tools = page.getByRole('group', { name: group });
    const parts = await tools.locator(':scope > *, .create-btn').evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect();
      return { cls: e.className.split(' ')[0], text: e.textContent.trim(), left: r.left, right: r.right, top: r.top };
    })).then((all) => all.filter((p) => p.cls !== 'sr-live')); // the invisible "Organization added." announcer
    const top = parts.filter((p) => p.cls !== 'create-btn');
    expect(top.length).toBe(count);
    expect(top[0].text).toMatch(/^(Expand One Level|Expand All|Collapse All)$/);
    expect(top[1].text).toBe('Include done');
    if (count === 3) expect(top[2].text).toBe('Include archived');
    const creators = parts.filter((p) => p.cls === 'create-btn');
    expect(creators.map((p) => p.text)).toEqual(['Organization']);
    expect(parts.at(-1).cls).toBe('create-btn'); // last in the toolbar
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    for (const p of parts) {
      expect(p.left, `${p.text} on ${path}`).toBeGreaterThanOrEqual(0);
      expect(p.right, `${p.text} on ${path}`).toBeLessThanOrEqual(vw + 0.5);
    }
    expect(creators[0].top).toBeGreaterThanOrEqual(top[0].top); // never above the button: same line or later
    await noSideScroll(page);
    await page.screenshot({ path: `test-results/toolbar-320-${path === './#/' ? 'today' : path.slice(4)}-${info.project.name}.png` });
  }
});
