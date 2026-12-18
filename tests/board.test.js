// The Projects board model (src/lib/board.js) and the organization short label (src/lib/model.js).
// Synthetic, illustrative data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SORT, UNASSIGNED, ariaSort, buildBoard, groupSummary, loadCollapsed, nextSort, saveCollapsed,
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
const t = (id, projectId, title, status, assigneeId = null) => ({ id, projectId, title, status, assigneeId });
const tasks = [
  t('t1', 'meet', 'Book the hall', 'todo', 'me'),
  t('t2', 'meet', 'Order coffee', 'doing', null),
  t('t3', 'meet', 'Arrange chairs', 'waiting', 'sam'),
  t('t4', 'meet', 'Send minutes', 'done', 'lee'),
  t('t5', 'pool', 'Hire a lifeguard', 'todo', 'lee'),
  t('t6', 'list', 'Renew library card', 'todo', 'me'),
];
const board = (extra = {}) => buildBoard({ orgs, projects, tasks, personName: (id) => names[id], ...extra });
const titles = (g) => g.rows.map((r) => r.taskTitle || `(${r.projectName})`);

test('groups every organization, one row per task, with real counts', () => {
  const b = board();
  assert.deepEqual(b.groups.map((g) => g.compact), ['ALNO', 'Corser Partners', 'GCP', 'MLEHOA']);
  const alano = b.groups.find((g) => g.org.id === 'alano');
  assert.equal(alano.full, 'Alano Club');
  assert.equal(alano.projectCount, 2, 'archived project hidden by default');
  assert.equal(alano.taskCount, 3, 'done task hidden by default');
  assert.equal(groupSummary(alano, false), '2 projects · 3 active tasks');
  assert.equal(b.taskCount, 5);
  const cp = b.groups.find((g) => g.org.id === 'cp');
  assert.equal(cp.rows.length, 0, 'an organization with no projects still appears');
});

test('projects with no tasks keep a row, so they stay discoverable', () => {
  const alano = board().groups.find((g) => g.org.id === 'alano');
  const empty = alano.rows.filter((r) => !r.task);
  assert.deepEqual(empty.map((r) => r.projectName), ['Fundraiser']);
  assert.equal(empty[0].person, '');
});

test('person is the assignee name or Unassigned; status uses readable labels', () => {
  const rows = board().groups.find((g) => g.org.id === 'alano').rows;
  const coffee = rows.find((r) => r.taskTitle === 'Order coffee');
  assert.equal(coffee.person, UNASSIGNED);
  assert.equal(coffee.statusLabel, 'In progress');
  assert.equal(rows.find((r) => r.taskTitle === 'Arrange chairs').person, 'Sam Helper');
});

test('including done shows done tasks and archived projects', () => {
  const alano = board({ includeDone: true }).groups.find((g) => g.org.id === 'alano');
  assert.ok(titles(alano).includes('Send minutes'));
  assert.ok(titles(alano).includes('(Old picnic)'));
  assert.equal(groupSummary(alano, true), '3 projects · 4 tasks');
});

test('search covers organization names and labels, projects, tasks and assignee names', () => {
  assert.deepEqual(board({ query: 'mlehoa' }).groups.map((g) => g.org.id), ['hoa']);
  assert.deepEqual(board({ query: 'homeowners' }).groups.map((g) => g.org.id), ['hoa']);
  const byProject = board({ query: 'fundraiser' });
  assert.deepEqual(byProject.groups.map((g) => g.org.id), ['alano']);
  assert.deepEqual(titles(byProject.groups[0]), ['(Fundraiser)']);
  assert.deepEqual(titles(board({ query: 'coffee' }).groups[0]), ['Order coffee']);
  const bySam = board({ query: 'sam helper' });
  assert.deepEqual(titles(bySam.groups[0]), ['Arrange chairs']);
  assert.deepEqual(titles(board({ query: 'unassigned' }).groups[0]), ['Order coffee']);
  assert.equal(board({ query: 'nothing like this' }).groups.length, 0);
});

test('org sort changes the order of organizations and keeps each group together', () => {
  const desc = board({ sort: { key: 'org', dir: 'desc' } });
  assert.deepEqual(desc.groups.map((g) => g.compact), ['MLEHOA', 'GCP', 'Corser Partners', 'ALNO']);
  for (const g of desc.groups) assert.ok(g.rows.every((r) => r.org.id === g.org.id));
});

test('other sorts work within each organization; organizations stay in label order', () => {
  const byTask = board({ sort: { key: 'task', dir: 'asc' } });
  assert.deepEqual(byTask.groups.map((g) => g.compact), ['ALNO', 'Corser Partners', 'GCP', 'MLEHOA']);
  const alano = byTask.groups.find((g) => g.org.id === 'alano');
  assert.deepEqual(titles(alano), ['Arrange chairs', 'Book the hall', 'Order coffee', '(Fundraiser)']);
  // Every row still names its own project: sorting never re-parents a task.
  assert.ok(alano.rows.every((r) => r.task === null || projects.find((p) => p.id === r.task.projectId).name === r.projectName));

  const byTaskDesc = board({ sort: { key: 'task', dir: 'desc' } }).groups.find((g) => g.org.id === 'alano');
  assert.deepEqual(titles(byTaskDesc), ['Order coffee', 'Book the hall', 'Arrange chairs', '(Fundraiser)'], 'empty rows stay last');

  const byStatus = board({ sort: { key: 'status', dir: 'asc' } }).groups.find((g) => g.org.id === 'alano');
  assert.deepEqual(byStatus.rows.filter((r) => r.task).map((r) => r.statusKey), ['todo', 'doing', 'waiting']);
  const byPerson = board({ sort: { key: 'person', dir: 'asc' } }).groups.find((g) => g.org.id === 'alano');
  assert.deepEqual(byPerson.rows.filter((r) => r.task).map((r) => r.person), ['Sam Helper', UNASSIGNED, 'You']);
  const byProject = board({ sort: { key: 'project', dir: 'desc' } }).groups.find((g) => g.org.id === 'alano');
  assert.deepEqual(byProject.rows.map((r) => r.projectName), ['Monthly meeting', 'Monthly meeting', 'Monthly meeting', 'Fundraiser']);
});

test('clicking a heading toggles direction; a new heading starts ascending; aria-sort follows', () => {
  assert.deepEqual(nextSort(DEFAULT_SORT, 'project'), { key: 'project', dir: 'desc' });
  assert.deepEqual(nextSort({ key: 'project', dir: 'desc' }, 'project'), { key: 'project', dir: 'asc' });
  assert.deepEqual(nextSort({ key: 'project', dir: 'desc' }, 'status'), { key: 'status', dir: 'asc' });
  assert.equal(ariaSort({ key: 'task', dir: 'desc' }, 'task'), 'descending');
  assert.equal(ariaSort({ key: 'task', dir: 'asc' }, 'task'), 'ascending');
  assert.equal(ariaSort({ key: 'task', dir: 'asc' }, 'org'), 'none');
});

test('expand/collapse choices are remembered per signed-in person, and survive blocked storage', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveCollapsed('me', new Set(['hoa', 'alano']), storage);
  assert.deepEqual([...loadCollapsed('me', storage)].sort(), ['alano', 'hoa']);
  assert.equal(loadCollapsed('sam', storage).size, 0, 'another account on the same device starts fresh');
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(loadCollapsed('me', blocked).size, 0);
  assert.doesNotThrow(() => saveCollapsed('me', new Set(['x']), blocked));
  store.set('mh-board-collapsed:me', 'not json');
  assert.equal(loadCollapsed('me', storage).size, 0);
});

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
