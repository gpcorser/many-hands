// Interface revision (PR A): Include done on Today and My tasks, Tight display rows, the per-account display
// preference, and the unsaved-changes guard. Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INCLUDE_DONE_TABS, myTaskLists, todayItems } from '../src/lib/today.js';
import { FLAT_PAGE, buildBoard, flatRows, projectCompactName } from '../src/lib/board.js';
import { displayKey, loadTight, saveTight } from '../src/lib/displayStore.js';
import { DISCARD_QUESTION, confirmLeave, hasDirty, setDirty } from '../src/lib/unsaved.js';

// Today is 2026-03-10 (local time).
const now = new Date(2026, 2, 10, 9, 0);
const at = (y, m, d) => ({ toDate: () => new Date(y, m - 1, d, 8, 0), toMillis: () => new Date(y, m - 1, d, 8, 0).getTime() });
let n = 0;
const task = (extra) => ({
  id: `t${++n}`, status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'me', createdAt: at(2026, 1, 1), updatedAt: at(2026, 3, 1), ...extra,
});
const titles = (items) => items.map((i) => i.task?.title ?? i.title);

const tasks = [
  task({ title: 'late open', assigneeId: 'me', dueDate: '2026-03-01' }),
  task({ title: 'today open', assigneeId: 'me', dueDate: '2026-03-10' }),
  task({ title: 'done due today', assigneeId: 'me', dueDate: '2026-03-10', status: 'done' }),
  task({ title: 'late, finished today', assigneeId: 'me', dueDate: '2026-03-02', status: 'done', updatedAt: at(2026, 3, 10) }),
  task({ title: 'late, finished long ago', assigneeId: 'me', dueDate: '2026-01-02', status: 'done', updatedAt: at(2026, 1, 3) }),
  task({ title: 'done, no dates', assigneeId: 'me', status: 'done', updatedAt: at(2026, 3, 10) }),
  task({ title: 'done follow-up today', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-10', status: 'done' }),
  task({ title: 'done follow-up missed long ago', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-02-01', status: 'done', updatedAt: at(2026, 2, 2) }),
  task({ title: 'done, due today and follow-up today', assigneeId: 'me', assignedBy: 'me', dueDate: '2026-03-10', followUpDate: '2026-03-10', status: 'done' }),
  task({ title: 'someone else done today', assigneeId: 'lee', createdBy: 'lee', assignedBy: 'lee', dueDate: '2026-03-10', status: 'done' }),
];

test('Today: Include done is off by default and leaves eligibility unchanged', () => {
  assert.deepEqual(titles(todayItems(tasks, 'me', { now })), ['late open', 'today open']);
});

test('Today: Include done adds finished tasks on the same date criteria, not the whole history, each once', () => {
  const items = todayItems(tasks, 'me', { now, includeDone: true });
  assert.deepEqual(titles(items), [
    'late open', 'today open',
    'late, finished today', 'done due today', 'done, due today and follow-up today', 'done follow-up today',
  ]);
  const ids = items.map((i) => i.task.id);
  assert.equal(new Set(ids).size, ids.length, 'no task twice');
  const both = items.find((i) => i.task.title === 'done, due today and follow-up today');
  assert.deepEqual(both.reasons, ['due', 'followup'], 'several reasons on one row');
  for (const t of ['late, finished long ago', 'done, no dates', 'done follow-up missed long ago', 'someone else done today']) {
    assert.ok(!titles(items).includes(t), `${t} is not today's`);
  }
});

const listTasks = [
  task({ title: 'mine open', assigneeId: 'me', assignedBy: 'me' }),
  task({ title: 'mine done', assigneeId: 'me', assignedBy: 'me', status: 'done' }),
  task({ title: 'mine waiting', assigneeId: 'me', assignedBy: 'me', status: 'waiting' }),
  task({ title: 'delegated open', assigneeId: 'sam', assignedBy: 'me' }),
  task({ title: 'delegated done', assigneeId: 'sam', assignedBy: 'me', status: 'done' }),
  task({ title: 'not mine done', assigneeId: 'lee', assignedBy: 'lee', status: 'done' }),
];

test('My tasks: Include done adds finished tasks to Open and Delegated only, after the unfinished ones', () => {
  const off = myTaskLists(listTasks, 'me');
  const on = myTaskLists(listTasks, 'me', { includeDone: true });
  assert.deepEqual(INCLUDE_DONE_TABS, ['open', 'delegated']);
  assert.deepEqual(titles(off.open), ['mine open', 'mine waiting']);
  assert.deepEqual(titles(on.open), ['mine open', 'mine waiting', 'mine done']);
  assert.deepEqual(titles(off.delegated), ['delegated open']);
  assert.deepEqual(titles(on.delegated), ['delegated open', 'delegated done']);
  assert.deepEqual(titles(on.waiting), titles(off.waiting), 'Waiting is unchanged');
  assert.deepEqual(titles(on.done), titles(off.done), 'Done is unchanged');
  assert.deepEqual(titles(on.done), ['mine done']);
});

const orgs = [
  { id: 'alano', name: 'Alano Club', kind: 'org', shortLabel: 'ALNO' },
  { id: 'cp', name: 'Corser Partners', kind: 'org' },
];
const projects = [
  { id: 'p1', orgId: 'alano', name: 'Monthly meeting', status: 'active' },
  { id: 'p2', orgId: 'alano', name: 'Fundraiser', status: 'active' },
  { id: 'p3', orgId: 'cp', name: 'Quarterly review', status: 'active', shortLabel: 'QREV' },
];
const boardTasks = [
  { id: 'a', projectId: 'p1', title: 'Book the hall', status: 'todo', assigneeId: 'me' },
  { id: 'b', projectId: 'p1', title: 'Order coffee', status: 'doing', assigneeId: null },
  { id: 'c', projectId: 'p3', title: 'Draft agenda', status: 'todo', assigneeId: 'sam' },
];
const personName = (id) => ({ me: 'You', sam: 'Sam Helper' }[id] || id);

test('Tight display rows: one per task in the board order, the same count, short labels with fallbacks', () => {
  const board = buildBoard({ orgs, projects, tasks: boardTasks, personName });
  const rows = flatRows(board);
  assert.equal(rows.length, board.taskCount);
  assert.deepEqual(rows.map((r) => [r.org, r.proj, r.row.title]), [
    ['ALNO', 'Monthly meeting', 'Book the hall'],
    ['ALNO', 'Monthly meeting', 'Order coffee'],
    ['Corser Partners', 'QREV', 'Draft agenda'],
  ]);
  assert.equal(rows[0].group.full, 'Alano Club', 'the full name stays available');
  assert.equal(projectCompactName({ name: 'Fundraiser' }), 'Fundraiser', 'no short label: the name');
});

test('Tight display rows on Projects keep empty projects as one placeholder row each', () => {
  const board = buildBoard({ orgs, projects, tasks: boardTasks, personName });
  const rows = flatRows(board, { withEmpty: true });
  const empty = rows.filter((r) => r.kind === 'empty');
  assert.deepEqual(empty.map((r) => r.item.name), ['Fundraiser']);
  assert.equal(rows.length, board.taskCount + 1);
  assert.ok(FLAT_PAGE >= 100, 'long lists show a generous first page, then "Show more"');
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), keys: () => [...m.keys()] };
}

test('Tight display preference: off by default, per account, never another account’s, kept across log out', () => {
  const s = memoryStorage();
  assert.equal(loadTight('alice', s), false);
  saveTight('alice', true, s);
  assert.equal(loadTight('alice', s), true);
  assert.equal(loadTight('bob', s), false, 'another account on the same device is unaffected');
  assert.equal(loadTight(null, s), false);
  assert.ok(!displayKey('alice').startsWith('mh-'), 'not one of the per-person keys wiped at log out');
  saveTight('alice', false, s);
  assert.deepEqual(s.keys(), [], 'turning it off removes the key');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  assert.equal(loadTight('alice', broken), false);
  assert.doesNotThrow(() => saveTight('alice', true, broken));
});

test('unsaved changes: leaving asks only when something is unsaved; "Cancel" keeps it', () => {
  assert.equal(confirmLeave(() => assert.fail('should not ask')), true);
  setDirty('edit-task', true);
  assert.equal(hasDirty(), true);
  let asked = '';
  assert.equal(confirmLeave((q) => { asked = q; return false; }), false);
  assert.equal(asked, DISCARD_QUESTION);
  assert.equal(hasDirty(), true, 'still unsaved after Cancel');
  assert.equal(confirmLeave(() => true), true);
  assert.equal(hasDirty(), false, 'discarded');
  setDirty('a', true);
  setDirty('a', false);
  assert.equal(hasDirty(), false);
});
