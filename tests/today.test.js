import test from 'node:test';
import assert from 'node:assert/strict';
import { byPriorityThenDue, myTasks, personView, todayBuckets } from '../src/lib/today.js';

// Synthetic people: "me", "sam" and "lee". Today is 2026-03-10.
const now = new Date(2026, 2, 10, 9, 0);
const ts = (n) => ({ toMillis: () => n });
let n = 0;
const task = (extra) => ({ id: `t${++n}`, status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'me', createdAt: ts(n), ...extra });
const ids = (list) => list.map((t) => t.title);

test('today buckets: overdue, due today, follow-ups and others never overlap', () => {
  const tasks = [
    task({ title: 'late', assigneeId: 'me', dueDate: '2026-03-01' }),
    task({ title: 'today', assigneeId: 'me', dueDate: '2026-03-10' }),
    task({ title: 'later', assigneeId: 'me', dueDate: '2026-03-20' }),
    task({ title: 'nodate', assigneeId: 'me' }),
    task({ title: 'check on sam', assigneeId: 'sam', assignedBy: 'me', followUpDate: '2026-03-09' }),
    task({ title: 'late + followup', assigneeId: 'me', dueDate: '2026-03-02', followUpDate: '2026-03-05' }),
    task({ title: 'done late', assigneeId: 'me', dueDate: '2026-03-01', status: 'done' }),
    task({ title: 'free', assigneeId: null }),
    task({ title: 'not mine', assigneeId: 'lee', createdBy: 'lee', assignedBy: 'lee', followUpDate: '2026-03-01' }),
  ];
  const b = todayBuckets(tasks, 'me', { now });
  assert.deepEqual(ids(b.overdue), ['late', 'late + followup']);
  assert.deepEqual(ids(b.dueToday), ['today']);
  assert.deepEqual(ids(b.followUps), ['check on sam']);
  assert.deepEqual(ids(b.others), ['later', 'nodate']);
  assert.deepEqual(ids(b.unclaimed), ['free']);
});

test('today: other active tasks are capped and the rest are counted', () => {
  const tasks = Array.from({ length: 8 }, (_, i) => task({ title: `x${i}`, assigneeId: 'me' }));
  const b = todayBuckets(tasks, 'me', { now, otherLimit: 5 });
  assert.equal(b.others.length, 5);
  assert.equal(b.othersHidden, 3);
});

test('today: empty input gives empty buckets', () => {
  const b = todayBuckets([], 'me', { now });
  for (const key of ['overdue', 'dueToday', 'followUps', 'others', 'unclaimed']) assert.deepEqual(b[key], []);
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

test('"needs someone" only offers tasks the caller says I can take (projects I am on)', () => {
  const tasks = [task({ title: 'mine to take', projectId: 'on' }), task({ title: 'only visible', projectId: 'off' })];
  const b = todayBuckets(tasks, 'me', { now, canTake: (x) => x.projectId === 'on' });
  assert.deepEqual(ids(b.unclaimed), ['mine to take']);
});
