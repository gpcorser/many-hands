import test from 'node:test';
import assert from 'node:assert/strict';
import { byPriorityThenDue, myTaskLists, myTasks, personView, todayBuckets, todayItems } from '../src/lib/today.js';

// Synthetic people: "me", "sam" and "lee". Today is 2026-03-10.
const now = new Date(2026, 2, 10, 9, 0);
const ts = (n) => ({ toMillis: () => n });
let n = 0;
const task = (extra) => ({ id: `t${++n}`, status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'me', createdAt: ts(n), ...extra });
const ids = (list) => list.map((t) => t.title);

test('today shows only my overdue, my due today, and follow-ups due; never overlapping', () => {
  const tasks = [
    task({ title: 'late', assigneeId: 'me', dueDate: '2026-03-01' }),
    task({ title: 'today', assigneeId: 'me', dueDate: '2026-03-10' }),
    task({ title: 'later', assigneeId: 'me', dueDate: '2026-03-20' }),
    task({ title: 'nodate', assigneeId: 'me' }),
    task({ title: 'check on sam', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-09' }),
    task({ title: 'check later', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-11' }),
    task({ title: 'late + followup', assigneeId: 'me', dueDate: '2026-03-02', followUpDate: '2026-03-05' }),
    task({ title: 'done late', assigneeId: 'me', dueDate: '2026-03-01', status: 'done' }),
    task({ title: 'free', assigneeId: null, dueDate: '2026-03-10' }),
    task({ title: 'sam due today', assigneeId: 'sam', assignedBy: 'sam', createdBy: 'sam', dueDate: '2026-03-10' }),
    task({ title: 'not mine', assigneeId: 'lee', createdBy: 'lee', assignedBy: 'lee', followUpDate: '2026-03-01' }),
  ];
  const b = todayBuckets(tasks, 'me', { now });
  assert.deepEqual(Object.keys(b).sort(), ['dueToday', 'followUps', 'overdue'], 'no backlog or unassigned lists');
  assert.deepEqual(ids(b.overdue), ['late', 'late + followup']);
  assert.deepEqual(ids(b.dueToday), ['today']);
  assert.deepEqual(ids(b.followUps), ['check on sam']);
});

test('today: empty input gives empty lists', () => {
  const b = todayBuckets([], 'me', { now });
  for (const key of ['overdue', 'dueToday', 'followUps']) assert.deepEqual(b[key], []);
});

test('priority sorts high first, then soonest due date', () => {
  const list = [
    task({ title: 'low soon', priority: 'low', dueDate: '2026-03-11' }),
    task({ title: 'normal later', dueDate: '2026-04-01' }),
    task({ title: 'high', priority: 'high' }),
    task({ title: 'normal soon', dueDate: '2026-03-12' }),
    task({ title: 'legacy no priority', priority: undefined }),
  ].sort(byPriorityThenDue);
  assert.deepEqual(ids(list), ['high', 'normal soon', 'normal later', 'legacy no priority', 'low soon']);
});

test('my tasks hides done unless asked, and lists done last', () => {
  const tasks = [task({ title: 'd', assigneeId: 'me', status: 'done' }), task({ title: 'a', assigneeId: 'me' })];
  assert.deepEqual(ids(myTasks(tasks, 'me')), ['a']);
  assert.deepEqual(ids(myTasks(tasks, 'me', { includeDone: true })), ['a', 'd']);
});

test('person view separates who assigned what to whom', () => {
  const tasks = [
    task({ title: 'I gave sam', assigneeId: 'sam', assignedBy: 'me' }),
    task({ title: 'sam took', assigneeId: 'sam', assignedBy: 'sam', createdBy: 'sam' }),
    task({ title: 'sam gave me', assigneeId: 'me', assignedBy: 'sam', createdBy: 'sam', status: 'waiting' }),
    task({ title: 'lee gave me', assigneeId: 'me', assignedBy: 'lee' }),
    task({ title: 'sam done', assigneeId: 'sam', assignedBy: 'me', status: 'done' }),
  ];
  const v = personView(tasks, 'me', 'sam');
  assert.deepEqual(ids(v.assignedToThem), ['I gave sam', 'sam took']);
  assert.deepEqual(ids(v.iAssignedThem), ['I gave sam']);
  assert.deepEqual(ids(v.theyAssignedMe), ['sam gave me']);
  assert.deepEqual(ids(v.waiting), ['sam gave me']);
  assert.ok(!ids(v.recent).includes('lee gave me'));
});

test('today list: each eligible task once, with every reason that applies, most urgent first', () => {
  const tasks = [
    task({ title: 'check on sam', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-09' }),
    task({ title: 'today', assigneeId: 'me', dueDate: '2026-03-10' }),
    task({ title: 'late + followup', assigneeId: 'me', dueDate: '2026-03-02', followUpDate: '2026-03-05' }),
    task({ title: 'today + followup today', assigneeId: 'me', dueDate: '2026-03-10', followUpDate: '2026-03-10' }),
    task({ title: 'later', assigneeId: 'me', dueDate: '2026-03-20' }),
    task({ title: 'nodate', assigneeId: 'me' }),
    task({ title: 'done late', assigneeId: 'me', dueDate: '2026-03-01', status: 'done' }),
    task({ title: 'free today', assigneeId: null, createdBy: 'sam', dueDate: '2026-03-10' }),
    task({ title: 'sam due today', assigneeId: 'sam', assignedBy: 'sam', createdBy: 'sam', dueDate: '2026-03-10' }),
    task({ title: 'future followup', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-11' }),
  ];
  const items = todayItems(tasks, 'me', { now });
  assert.deepEqual(items.map((i) => i.task.title), ['late + followup', 'today', 'today + followup today', 'check on sam']);
  assert.deepEqual(items.map((i) => i.reasons), [['overdue', 'followup'], ['due'], ['due', 'followup'], ['followup']]);
  assert.equal(new Set(items.map((i) => i.task.id)).size, items.length, 'no task twice');
  // Same eligibility as the bucketed version.
  const b = todayBuckets(tasks, 'me', { now });
  assert.deepEqual(new Set(items.map((i) => i.task.id)), new Set([...b.overdue, ...b.dueToday, ...b.followUps].map((t) => t.id)));
});

test('my tasks tabs keep their filters', () => {
  const tasks = [
    task({ title: 'mine', assigneeId: 'me' }),
    task({ title: 'mine waiting', assigneeId: 'me', status: 'waiting' }),
    task({ title: 'gave sam', assigneeId: 'sam', assignedBy: 'me' }),
    task({ title: 'gave sam waiting', assigneeId: 'sam', assignedBy: 'me', status: 'waiting' }),
    task({ title: 'gave sam done', assigneeId: 'sam', assignedBy: 'me', status: 'done' }),
    task({ title: 'mine done', assigneeId: 'me', status: 'done' }),
    task({ title: 'lee own', assigneeId: 'lee', assignedBy: 'lee', createdBy: 'lee', status: 'waiting' }),
  ];
  const l = myTaskLists(tasks, 'me');
  // Each task in one tab. Assigning to a member ('gave sam') is not delegating: it isn't in my lists at all.
  assert.deepEqual(ids(l.todo).sort(), ['mine']);
  assert.deepEqual(ids(l.waiting).sort(), ['gave sam waiting', 'mine waiting']);
  assert.deepEqual(ids(l.delegated), [], 'nothing is delegated outside Many Hands');
  assert.deepEqual(ids(l.done), ['mine done']);
});
