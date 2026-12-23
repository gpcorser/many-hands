// The task tree model (src/lib/board.js) behind Projects, Today and My tasks: Organization → Project → Task,
// and the organization short label.
// Synthetic, illustrative data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SORT, UNASSIGNED, allClosedDuringSearch, ariaSort, buildBoard, collapsedView, entryView, expandedView, groupSummary,
  loadView, nextSort, openChecker, projectSummary, readVisit, saveView, startVisit, toggled, visibleRows, writeVisit,
} from '../src/lib/board.js';
import { orgCompactName, orgFullName, shortLabelProblem } from '../src/lib/model.js';

const orgs = [
  { id: 'alano', name: 'Alano Club', kind: 'org', shortLabel: 'ALNO' },
  { id: 'hoa', name: 'Meadow Lake Estates Homeowners Association', kind: 'org', shortLabel: 'MLEHOA' },
  { id: 'cp', name: 'Corser Partners', kind: 'org' }, // no short label: an older record
  { id: 'personal-me', name: 'Personal', kind: 'personal', shortLabel: 'GCP' },
];
const projects = [
  { id: 'meet', orgId: 'alano', name: 'Monthly meeting', status: 'active' },
  { id: 'fund', orgId: 'alano', name: 'Fundraiser', status: 'active' },        // no tasks
  { id: 'old', orgId: 'alano', name: 'Old picnic', status: 'archived' },
  { id: 'pool', orgId: 'hoa', name: 'Pool opening', status: 'active' },
  { id: 'list', orgId: 'personal-me', name: 'My list', status: 'active' },
];
const names = { me: 'You', sam: 'Sam Helper', lee: 'Lee Park' };
const t = (id, projectId, title, status, assigneeId = null, dueDate = null) => ({ id, projectId, title, status, assigneeId, dueDate });
const tasks = [
  t('t1', 'meet', 'Book the hall', 'todo', 'me', '2026-12-28'),
  t('t2', 'meet', 'Order coffee', 'doing', null),
  t('t3', 'meet', 'Arrange chairs', 'waiting', 'sam', '2026-12-22'),
  t('t4', 'meet', 'Send minutes', 'done', 'lee'),
  t('t5', 'pool', 'Hire a lifeguard', 'todo', 'lee'),
  t('t6', 'list', 'Renew library card', 'todo', 'me'),
];
const board = (extra = {}) => buildBoard({ orgs, projects, tasks, personName: (id) => names[id], ...extra });
const group = (b, id) => b.groups.find((g) => g.org.id === id);
const proj = (g, id) => g.projects.find((p) => p.project.id === id);
const taskTitles = (p) => p.tasks.map((r) => r.title);
const shape = (rows) => rows.map((r) => `${'  '.repeat(r.level)}${r.kind}:${r.id}`);

// ---- structure and counts ----

test('three levels: every organization, its projects, their tasks, with real counts', () => {
  const b = board();
  assert.deepEqual(b.groups.map((g) => g.compact), ['ALNO', 'Corser Partners', 'GCP', 'MLEHOA']);
  const alano = group(b, 'alano');
  assert.equal(alano.full, 'Alano Club');
  assert.deepEqual(alano.projects.map((p) => p.name), ['Fundraiser', 'Monthly meeting'], 'archived project hidden by default');
  assert.equal(alano.projectCount, 2);
  assert.equal(alano.taskCount, 3, 'done task hidden by default');
  assert.equal(groupSummary(alano), '2 projects · 3 tasks');
  assert.equal(projectSummary(proj(alano, 'meet')), '3 tasks');
  assert.equal(projectSummary(proj(alano, 'fund')), 'No tasks', 'an empty project stays listed');
  assert.equal(b.taskCount, 5);
  assert.equal(b.projectCount, 4);
  assert.equal(group(b, 'cp').projects.length, 0, 'an organization with no projects still appears');
});

test('task rows carry their own data only: title, person, status, due date', () => {
  const meet = proj(group(board(), 'alano'), 'meet');
  const coffee = meet.tasks.find((r) => r.title === 'Order coffee');
  assert.equal(coffee.person, UNASSIGNED);
  assert.equal(coffee.statusLabel, 'In progress');
  assert.equal(coffee.due, '');
  const chairs = meet.tasks.find((r) => r.title === 'Arrange chairs');
  assert.equal(chairs.person, 'Sam Helper');
  assert.equal(chairs.due, '2026-12-22');
  assert.ok(!('projectName' in chairs) && !('org' in chairs), 'no repeated ancestor names on task rows');
});

test('Include done shows done tasks only; archived projects are a separate choice', () => {
  const done = group(board({ includeDone: true }), 'alano');
  assert.ok(taskTitles(proj(done, 'meet')).includes('Send minutes'));
  assert.equal(proj(done, 'old'), undefined, 'Include done does not show archived projects');
  assert.equal(groupSummary(done), '2 projects · 4 tasks');
  const archived = group(board({ includeArchived: true }), 'alano');
  assert.ok(proj(archived, 'old').archived);
  assert.ok(!taskTitles(proj(archived, 'meet')).includes('Send minutes'), 'showing archived does not show done tasks');
  // A project whose tasks are all done is still listed with Include done off.
  const allDone = buildBoard({ orgs, projects, tasks: [t('x', 'fund', 'Count cash', 'done', 'me')], personName: (id) => names[id] });
  assert.equal(projectSummary(proj(group(allDone, 'alano'), 'fund')), 'No tasks');
});

test('task screens list only organizations and projects that contain a task, keeping the given order', () => {
  const mine = tasks.filter((x) => x.assigneeId === 'me').reverse(); // t6 (personal), t1 (meet)
  const b = buildBoard({ orgs, projects, tasks: mine, personName: (id) => names[id], onlyWithTasks: true, sort: { key: 'none' } });
  assert.deepEqual(b.groups.map((g) => g.org.id), ['alano', 'personal-me']);
  assert.deepEqual(b.groups[0].projects.map((p) => p.project.id), ['meet'], 'the empty Fundraiser is hidden here');
  assert.equal(b.taskCount, 2);
  assert.equal(b.projectCount, 2);
  const two = buildBoard({ orgs, projects, tasks: [tasks[2], tasks[0]], personName: (id) => names[id], onlyWithTasks: true, sort: { key: 'none' } });
  assert.deepEqual(taskTitles(two.groups[0].projects[0]), ['Arrange chairs', 'Book the hall'], 'urgency order kept');
  assert.equal(buildBoard({ orgs, projects, tasks: [], personName: () => '', onlyWithTasks: true }).groups.length, 0);
});

// ---- expansion ----

test('the entry view shows organization and project rows, with tasks collapsed', () => {
  const b = board();
  assert.deepEqual(shape(visibleRows(b, openChecker({ view: entryView() }))), [
    'org:alano', '  project:fund', '  project:meet', 'org:cp', 'org:personal-me', '  project:list', 'org:hoa', '  project:pool',
  ]);
});

test('closing an organization hides its projects; opening it shows only projects, not tasks', () => {
  const b = board();
  const closed = toggled(entryView(), 'org', 'alano');
  assert.deepEqual(shape(visibleRows(b, openChecker({ view: closed }))).slice(0, 2), ['org:alano', 'org:cp']);
  const reopened = toggled(closed, 'org', 'alano');
  assert.deepEqual(shape(visibleRows(b, openChecker({ view: reopened }))).slice(0, 3), ['org:alano', '  project:fund', '  project:meet']);
});

test('opening a project shows its tasks; an empty project says so', () => {
  const b = board();
  let view = toggled(entryView(), 'project', 'meet');
  view = toggled(view, 'project', 'fund');
  assert.deepEqual(shape(visibleRows(b, openChecker({ view }))).slice(0, 7), [
    'org:alano', '  project:fund', '    empty:fund:empty', '  project:meet', '    task:t3', '    task:t1', '    task:t2',
  ]);
  // Closing the organization hides its projects but remembers which were open.
  const closed = toggled(view, 'org', 'alano');
  assert.deepEqual(shape(visibleRows(b, openChecker({ view: closed }))).slice(0, 2), ['org:alano', 'org:cp']);
  assert.ok(closed.openProjects.has('meet'));
});

test('Expand all reveals organizations, projects and tasks; Collapse all returns to organizations only', () => {
  const b = board();
  const rows = visibleRows(b, openChecker({ view: expandedView(b) }));
  assert.equal(rows.filter((r) => r.kind === 'org').length, 4);
  assert.equal(rows.filter((r) => r.kind === 'project').length, 4);
  assert.equal(rows.filter((r) => r.kind === 'task').length, 5);
  assert.deepEqual(shape(visibleRows(b, openChecker({ view: collapsedView(b) }))), ['org:alano', 'org:cp', 'org:personal-me', 'org:hoa']);
});

test('search opens the ancestors of matches without changing the view; clearing restores it', () => {
  const view = collapsedView(board()); // everything closed before searching
  const found = board({ query: 'coffee' });
  const during = visibleRows(found, openChecker({ view, searching: true }));
  assert.deepEqual(shape(during), ['org:alano', '  project:meet', '    task:t2']);
  // Closing something during the search is temporary.
  const searchClosed = new Set(['project:meet']);
  assert.deepEqual(shape(visibleRows(found, openChecker({ view, searching: true, searchClosed }))), ['org:alano', '  project:meet']);
  assert.deepEqual([...allClosedDuringSearch(found)], ['org:alano', 'project:meet']);
  // After the search, the view is exactly what it was.
  assert.equal(view.closedOrgs.size, 4);
  assert.equal(view.openProjects.size, 0);
  assert.equal(visibleRows(board(), openChecker({ view })).length, 4);
});

test('Today and My tasks views are remembered per screen and per account', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveView('today', 'me', { closedOrgs: new Set(['hoa']), openProjects: new Set(['meet']) }, storage);
  saveView('mytasks', 'me', { closedOrgs: new Set(), openProjects: new Set(['pool']) }, storage);
  saveView('today', 'sam', { closedOrgs: new Set(['cp']), openProjects: new Set() }, storage);
  const today = loadView('today', 'me', storage);
  assert.deepEqual([...today.closedOrgs], ['hoa']);
  assert.deepEqual([...today.openProjects], ['meet']);
  assert.deepEqual([...loadView('mytasks', 'me', storage).openProjects], ['pool'], 'each screen keeps its own view');
  assert.deepEqual([...loadView('today', 'sam', storage).closedOrgs], ['cp'], 'another account keeps its own choices');
  assert.equal(loadView('today', 'sam', storage).openProjects.size, 0);
  const fresh = loadView('today', 'lee', storage);
  assert.equal(fresh.closedOrgs.size + fresh.openProjects.size, 0, 'a new account starts at the entry view');
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(loadView('today', 'me', blocked).closedOrgs.size, 0);
  assert.doesNotThrow(() => saveView('today', 'me', entryView(), blocked));
  store.set('mh-today-closed-orgs:me', 'not json');
  assert.equal(loadView('today', 'me', storage).closedOrgs.size, 0);
});

test('Projects and People remember a visit in memory per account; entering from the navigation starts fresh', () => {
  writeVisit('projects', 'me', { view: expandedView(board()), scrollY: 420 });
  writeVisit('projects', 'sam', { scrollY: 10 });
  writeVisit('people', 'me', { closed: ['alano'] });
  assert.equal(readVisit('projects', 'me').scrollY, 420, 'coming back from a detail page restores it');
  assert.equal(readVisit('projects', 'sam').scrollY, 10, 'accounts are kept apart');
  startVisit('projects');
  assert.equal(readVisit('projects', 'me'), null);
  assert.equal(readVisit('projects', 'sam'), null);
  assert.deepEqual(readVisit('people', 'me').closed, ['alano'], 'other screens are not reset');
  startVisit('people');
});

// ---- search ----

test('search covers organization names and labels, projects, tasks and assignee names', () => {
  assert.deepEqual(board({ query: 'mlehoa' }).groups.map((g) => g.org.id), ['hoa']);
  assert.deepEqual(board({ query: 'homeowners' }).groups.map((g) => g.org.id), ['hoa']);
  const byProject = board({ query: 'fundraiser' });
  assert.deepEqual(byProject.groups.map((g) => g.org.id), ['alano']);
  assert.deepEqual(byProject.groups[0].projects.map((p) => p.name), ['Fundraiser']);
  assert.deepEqual(taskTitles(board({ query: 'coffee' }).groups[0].projects[0]), ['Order coffee']);
  assert.deepEqual(taskTitles(board({ query: 'sam helper' }).groups[0].projects[0]), ['Arrange chairs']);
  assert.deepEqual(taskTitles(board({ query: 'unassigned' }).groups[0].projects[0]), ['Order coffee']);
  // Counts describe what's shown.
  const coffee = board({ query: 'coffee' });
  assert.equal(coffee.taskCount, 1);
  assert.equal(groupSummary(coffee.groups[0]), '1 project · 1 task');
  assert.equal(board({ query: 'nothing like this' }).groups.length, 0);
});

// ---- sorting, one level at a time ----

test('org sort orders organizations; projects and tasks stay inside their parents', () => {
  const desc = board({ sort: { key: 'org', dir: 'desc' } });
  assert.deepEqual(desc.groups.map((g) => g.compact), ['MLEHOA', 'GCP', 'Corser Partners', 'ALNO']);
  for (const g of desc.groups) {
    for (const p of g.projects) {
      assert.equal(p.project.orgId, g.org.id);
      assert.ok(p.tasks.every((r) => r.task.projectId === p.project.id));
    }
  }
});

test('project sort orders projects within each organization', () => {
  assert.deepEqual(group(board(), 'alano').projects.map((p) => p.name), ['Fundraiser', 'Monthly meeting']);
  const desc = board({ sort: { key: 'project', dir: 'desc' } });
  assert.deepEqual(group(desc, 'alano').projects.map((p) => p.name), ['Monthly meeting', 'Fundraiser']);
  assert.deepEqual(desc.groups.map((g) => g.compact), ['ALNO', 'Corser Partners', 'GCP', 'MLEHOA'], 'organizations keep label order');
});

test('task, person, status and due sorts order tasks within their project', () => {
  const meet = (sort) => proj(group(board({ sort }), 'alano'), 'meet');
  assert.deepEqual(taskTitles(meet({ key: 'task', dir: 'asc' })), ['Arrange chairs', 'Book the hall', 'Order coffee']);
  assert.deepEqual(taskTitles(meet({ key: 'task', dir: 'desc' })), ['Order coffee', 'Book the hall', 'Arrange chairs']);
  assert.deepEqual(meet({ key: 'status', dir: 'asc' }).tasks.map((r) => r.statusKey), ['todo', 'doing', 'waiting']);
  assert.deepEqual(meet({ key: 'person', dir: 'asc' }).tasks.map((r) => r.person), ['Sam Helper', UNASSIGNED, 'You']);
  assert.deepEqual(taskTitles(meet({ key: 'due', dir: 'asc' })), ['Arrange chairs', 'Book the hall', 'Order coffee']);
  assert.deepEqual(taskTitles(meet({ key: 'due', dir: 'desc' })), ['Book the hall', 'Arrange chairs', 'Order coffee'], 'undated stays last');
  // Project order is unaffected by a task-level sort.
  assert.deepEqual(group(board({ sort: { key: 'task', dir: 'desc' } }), 'alano').projects.map((p) => p.name), ['Fundraiser', 'Monthly meeting']);
});

test('choosing a column toggles direction; a new column starts ascending; aria-sort follows', () => {
  assert.deepEqual(nextSort(DEFAULT_SORT, 'project'), { key: 'project', dir: 'desc' });
  assert.deepEqual(nextSort({ key: 'project', dir: 'desc' }, 'project'), { key: 'project', dir: 'asc' });
  assert.deepEqual(nextSort({ key: 'project', dir: 'desc' }, 'status'), { key: 'status', dir: 'asc' });
  assert.equal(ariaSort({ key: 'task', dir: 'desc' }, 'task'), 'descending');
  assert.equal(ariaSort({ key: 'task', dir: 'asc' }, 'task'), 'ascending');
  assert.equal(ariaSort({ key: 'task', dir: 'asc' }, 'org'), 'none');
});

// ---- short labels ----

test('short label: optional, one word of 1-10 letters or digits', () => {
  for (const ok of ['', 'ALNO', 'MLEHOA', 'CORSER', 'GCP', 'a1', 'ABCDEFGHIJ', '  ALNO  ']) assert.equal(shortLabelProblem(ok), '', ok);
  assert.match(shortLabelProblem('AL NO'), /one word/);
  assert.match(shortLabelProblem('ABCDEFGHIJK'), /at most 10/);
  assert.match(shortLabelProblem('AL-NO'), /letters/);
  assert.match(shortLabelProblem('ÅLNO'), /letters/);
});

test('compact name uses the short label, falling back to the full name; headings keep the full name', () => {
  assert.equal(orgCompactName(orgs[0]), 'ALNO');
  assert.equal(orgCompactName(orgs[2]), 'Corser Partners');
  assert.equal(orgFullName(orgs[1]), 'Meadow Lake Estates Homeowners Association');
  assert.equal(orgFullName(orgs[3]), 'Personal (only you)');
  assert.equal(orgCompactName({ id: 'personal-x', name: 'Personal', kind: 'personal' }), 'Personal');
});
