// The Projects board model (src/lib/board.js): Organization → Project → Task, and the organization short label.
// Synthetic, illustrative data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SORT, UNASSIGNED, allClosedDuringSearch, allOpen, ariaSort, buildBoard, groupSummary, loadExpansion, nextSort,
  noneOpen, openChecker, projectSummary, saveExpansion, toggled, visibleRows,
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

test('including done shows done tasks and archived projects', () => {
  const alano = group(board({ includeDone: true }), 'alano');
  assert.ok(taskTitles(proj(alano, 'meet')).includes('Send minutes'));
  assert.ok(proj(alano, 'old').archived);
  assert.equal(groupSummary(alano), '3 projects · 4 tasks');
});

// ---- expansion ----

test('initially only organization rows are shown', () => {
  const b = board();
  assert.deepEqual(shape(visibleRows(b, openChecker({ expansion: noneOpen() }))), [
    'org:alano', 'org:cp', 'org:personal-me', 'org:hoa',
  ]);
});

test('opening an organization shows only its projects, not their tasks', () => {
  const b = board();
  const exp = toggled(noneOpen(), 'org', 'alano');
  assert.deepEqual(shape(visibleRows(b, openChecker({ expansion: exp }))), [
    'org:alano', '  project:fund', '  project:meet', 'org:cp', 'org:personal-me', 'org:hoa',
  ]);
});

test('opening a project shows its tasks; an empty project says so', () => {
  const b = board();
  let exp = toggled(noneOpen(), 'org', 'alano');
  exp = toggled(exp, 'project', 'meet');
  exp = toggled(exp, 'project', 'fund');
  assert.deepEqual(shape(visibleRows(b, openChecker({ expansion: exp }))).slice(0, 7), [
    'org:alano', '  project:fund', '    empty:fund:empty', '  project:meet', '    task:t3', '    task:t1', '    task:t2',
  ]);
  // Closing the organization hides its projects but remembers which were open.
  const closed = toggled(exp, 'org', 'alano');
  assert.equal(visibleRows(b, openChecker({ expansion: closed })).length, 4);
  assert.ok(closed.projects.has('meet'));
  // A project opened without its organization shows nothing until the organization opens.
  assert.equal(visibleRows(b, openChecker({ expansion: toggled(noneOpen(), 'project', 'pool') })).length, 4);
});

test('Expand all reveals organizations, projects and tasks; Collapse all returns to organizations only', () => {
  const b = board();
  const rows = visibleRows(b, openChecker({ expansion: allOpen(b) }));
  assert.equal(rows.filter((r) => r.kind === 'org').length, 4);
  assert.equal(rows.filter((r) => r.kind === 'project').length, 4);
  assert.equal(rows.filter((r) => r.kind === 'task').length, 5);
  assert.deepEqual(shape(visibleRows(b, openChecker({ expansion: noneOpen() }))).length, 4);
});

test('search opens the ancestors of matches without changing the saved state; clearing restores it', () => {
  const saved = toggled(noneOpen(), 'org', 'hoa'); // only MLEHOA open before searching
  const found = board({ query: 'coffee' });
  const during = visibleRows(found, openChecker({ expansion: saved, searching: true }));
  assert.deepEqual(shape(during), ['org:alano', '  project:meet', '    task:t2']);
  // Closing something during the search is temporary.
  const searchClosed = new Set(['project:meet']);
  assert.deepEqual(shape(visibleRows(found, openChecker({ expansion: saved, searching: true, searchClosed }))), ['org:alano', '  project:meet']);
  assert.deepEqual([...allClosedDuringSearch(found)], ['org:alano']);
  // After the search, the saved state is exactly what it was.
  assert.deepEqual([...saved.orgs], ['hoa']);
  assert.equal(saved.projects.size, 0);
  assert.deepEqual(shape(visibleRows(board(), openChecker({ expansion: saved }))), [
    'org:alano', 'org:cp', 'org:personal-me', 'org:hoa', '  project:pool',
  ]);
});

test('expansion is remembered per signed-in person, organizations and projects separately', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveExpansion('me', { orgs: new Set(['hoa', 'alano']), projects: new Set(['meet']) }, storage);
  saveExpansion('sam', { orgs: new Set(['cp']), projects: new Set() }, storage);
  const mine = loadExpansion('me', storage);
  assert.deepEqual([...mine.orgs].sort(), ['alano', 'hoa']);
  assert.deepEqual([...mine.projects], ['meet']);
  const sams = loadExpansion('sam', storage);
  assert.deepEqual([...sams.orgs], ['cp'], "another account on the same device keeps its own choices");
  assert.equal(sams.projects.size, 0);
  assert.equal(loadExpansion('lee', storage).orgs.size, 0, 'a new account starts closed');
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(loadExpansion('me', blocked).orgs.size, 0);
  assert.doesNotThrow(() => saveExpansion('me', noneOpen(), blocked));
  store.set('mh-tree-orgs:me', 'not json');
  assert.equal(loadExpansion('me', storage).orgs.size, 0);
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
