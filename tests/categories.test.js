// To Do | Waiting | Delegated | Done on Today, My tasks, Projects and the task details.
// Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_KEYS, INCLUDE_DONE_CATEGORIES, TASK_CATEGORIES, categoryOf, delegatedToOf, filterByCategory, inCategory, includeDoneState,
  categoryLabel, isExternallyDelegated, patchForCategory, statusForCategory,
} from '../src/lib/categories.js';
import { INCLUDE_DONE_TABS, myTaskLists, todayItems } from '../src/lib/today.js';
import { TASK_STATUS, TASK_STATUS_KEYS } from '../src/lib/model.js';

const me = 'me';
const tasks = [
  { id: 'todo-mine', status: 'todo', assigneeId: me, assignedBy: me },
  { id: 'doing-mine', status: 'doing', assigneeId: me, assignedBy: 'lee' },
  { id: 'waiting-mine', status: 'waiting', assigneeId: me },
  { id: 'done-mine', status: 'done', assigneeId: me },
  // Assigned by me to a member: an assignment, never a delegation.
  { id: 'gave-sam', status: 'doing', assigneeId: 'sam', assignedBy: me },
  { id: 'gave-sam-waiting', status: 'waiting', assigneeId: 'sam', assignedBy: me },
  // Delegated outside Many Hands (the optional delegatedTo name).
  { id: 'outside-mine', status: 'waiting', assigneeId: me, delegatedTo: 'Ace Plumbing' },
  { id: 'theirs', status: 'todo', assigneeId: 'sam', assignedBy: 'lee' },
  { id: 'theirs-done', status: 'done', assigneeId: 'lee', assignedBy: 'lee' },
  { id: 'unassigned', status: 'todo', assigneeId: null },
];
const ids = (list) => list.map((t) => t.id).sort();

test('the four categories, in order, with these labels', () => {
  assert.deepEqual(Object.values(TASK_CATEGORIES), ['To Do', 'Waiting', 'Delegated', 'Done']);
  assert.deepEqual(CATEGORY_KEYS, ['todo', 'waiting', 'delegated', 'done']);
  assert.ok(!TASK_STATUS_KEYS.includes('delegated'), 'no new stored status');
});

test('every task is in exactly one category; In progress counts as To Do and is never hidden', () => {
  for (const t of tasks) assert.equal(CATEGORY_KEYS.filter((c) => inCategory(t, c)).length, 1, t.id);
  assert.equal(categoryOf({ status: 'doing' }), 'todo');
  assert.equal(categoryOf({ status: 'todo' }), 'todo');
  assert.equal(categoryOf({ status: 'waiting' }), 'waiting');
  assert.equal(categoryOf({ status: 'done' }), 'done');
  assert.equal(categoryOf({ status: 'something-new' }), 'todo', 'an unknown status still shows somewhere');
});

test('Delegated means someone outside Many Hands, never an assignment to a member', () => {
  assert.equal(isExternallyDelegated({ status: 'waiting', delegatedTo: 'Ace Plumbing' }), true);
  // Assignment, by anyone, to anyone registered: not delegated.
  for (const t of tasks.filter((x) => !x.delegatedTo)) assert.equal(isExternallyDelegated(t), false, t.id);
  // A blank name is not a delegation; a finished delegated task is Done.
  assert.equal(isExternallyDelegated({ status: 'waiting', delegatedTo: '   ' }), false);
  assert.equal(categoryOf({ status: 'done', delegatedTo: 'Ace Plumbing' }), 'done');
  assert.equal(delegatedToOf({ delegatedTo: '  Ace Plumbing ' }), 'Ace Plumbing');
  assert.equal(delegatedToOf({ delegatedTo: 42 }), '');
  // Existing records (no delegatedTo field) are never reclassified.
  const existing = tasks.filter((x) => !('delegatedTo' in x));
  assert.deepEqual(filterByCategory(existing, 'delegated'), []);
});

test('Projects and Today: each category over a set of tasks, distinct', () => {
  const pick = (category, includeDone = false) => ids(filterByCategory(tasks, category, { includeDone }));
  assert.deepEqual(pick('todo'), ['doing-mine', 'gave-sam', 'theirs', 'todo-mine', 'unassigned'], 'no Waiting or Delegated tasks');
  assert.deepEqual(pick('todo', true), ['doing-mine', 'done-mine', 'gave-sam', 'theirs', 'theirs-done', 'todo-mine', 'unassigned']);
  assert.deepEqual(pick('waiting'), ['gave-sam-waiting', 'waiting-mine']);
  assert.deepEqual(pick('delegated'), ['outside-mine']);
  assert.deepEqual(pick('done'), ['done-mine', 'theirs-done']);
  assert.equal(inCategory(tasks[0], 'nonsense'), false);
  assert.equal(inCategory(tasks[0], 'open'), false, 'the old Open key is gone');
});

test('My tasks uses the same categories over my own work', () => {
  const off = myTaskLists(tasks, me);
  assert.deepEqual(ids(off.todo), ['doing-mine', 'todo-mine'], 'To do and In progress, not Waiting');
  assert.deepEqual(ids(off.waiting), ['gave-sam-waiting', 'waiting-mine'], 'plain Waiting I hold or follow up on');
  assert.deepEqual(ids(off.delegated), ['outside-mine'], 'only outside delegation');
  assert.deepEqual(ids(off.done), ['done-mine']);
  const on = myTaskLists(tasks, me, { includeDone: true });
  assert.deepEqual(ids(on.todo), ['doing-mine', 'done-mine', 'todo-mine']);
  for (const key of CATEGORY_KEYS) {
    assert.ok(on[key].every((t) => inCategory(t, key, { includeDone: true })), key);
    assert.ok(off[key].every((t) => inCategory(t, key)), key);
  }
  assert.deepEqual(INCLUDE_DONE_TABS, INCLUDE_DONE_CATEGORIES);
  assert.deepEqual(INCLUDE_DONE_CATEGORIES, ['todo']);
});

test('Include done and the categories never contradict each other', () => {
  assert.deepEqual(includeDoneState('todo', true), { applies: true, effective: true, note: '' });
  for (const box of [false, true]) {
    const done = includeDoneState('done', box);
    assert.equal(done.applies, false);
    assert.equal(done.effective, true, 'Done shows the box ticked');
    assert.deepEqual(ids(filterByCategory(tasks, 'done', { includeDone: box })), ['done-mine', 'theirs-done']);
    for (const category of ['waiting', 'delegated']) {
      const s = includeDoneState(category, box);
      assert.equal(s.applies, false);
      assert.equal(s.effective, false, `${category} shows the box unticked`);
      assert.ok(s.note);
      assert.ok(filterByCategory(tasks, category, { includeDone: box }).every((t) => t.status === 'waiting'));
    }
  }
});

test('Today: Done lists the finished tasks that meet the date criteria even with Include done off', () => {
  const now = new Date(2026, 11, 24, 10);
  const stamp = (d) => ({ toDate: () => d, toMillis: () => d.getTime() });
  const day = [
    { id: 'due-open', status: 'todo', assigneeId: me, dueDate: '2026-12-24' },
    { id: 'due-doing', status: 'doing', assigneeId: me, dueDate: '2026-12-24' },
    { id: 'due-done', status: 'done', assigneeId: me, dueDate: '2026-12-24', updatedAt: stamp(now) },
    { id: 'old-done', status: 'done', assigneeId: me, dueDate: '2026-12-01', updatedAt: stamp(new Date(2026, 11, 2)) },
    { id: 'followup-waiting', status: 'waiting', assigneeId: 'sam', assignedBy: me, followUpDate: '2026-12-24' },
  ];
  const today = (category, includeDone) => {
    const withDone = includeDoneState(category, includeDone).effective;
    return todayItems(day, me, { now, includeDone: withDone }).filter((i) => inCategory(i.task, category, { includeDone })).map((i) => i.task.id);
  };
  assert.deepEqual(today('todo', false).sort(), ['due-doing', 'due-open']);
  assert.deepEqual(today('todo', true).sort(), ['due-doing', 'due-done', 'due-open']);
  assert.deepEqual(today('done', false), ['due-done'], 'not empty, and not the whole history');
  assert.deepEqual(today('waiting', true), ['followup-waiting']);
  assert.deepEqual(today('delegated', false), [], 'an assignment to Sam is not a delegation');
});

test('task details: what each tap writes; In progress is never rewritten without an explicit choice', () => {
  assert.equal(statusForCategory({ status: 'todo' }, 'todo'), null);
  assert.equal(statusForCategory({ status: 'doing' }, 'todo'), null, 'To Do is already pressed for In progress');
  assert.equal(statusForCategory({ status: 'waiting' }, 'todo'), 'todo');
  assert.equal(statusForCategory({ status: 'done' }, 'todo'), 'todo');
  assert.equal(statusForCategory({ status: 'doing' }, 'waiting'), 'waiting');
  assert.equal(statusForCategory({ status: 'waiting' }, 'waiting'), null);
  assert.equal(statusForCategory({ status: 'doing' }, 'done'), 'done');
  assert.equal(statusForCategory({ status: 'done' }, 'done'), null);
  for (const status of TASK_STATUS_KEYS) {
    assert.equal(statusForCategory({ status }, 'delegated'), null, 'Delegated without a name writes nothing');
    for (const key of CATEGORY_KEYS) {
      const to = statusForCategory({ status }, key);
      assert.ok(to === null || ['todo', 'waiting', 'done'].includes(to), 'never writes In progress or a new status');
    }
  }
});

test('In progress is not a choice: only To Do, Waiting and Done are stored statuses to pick', () => {
  assert.deepEqual(TASK_STATUS_KEYS, ['todo', 'waiting', 'done']);
  assert.deepEqual(Object.values(TASK_STATUS), ['To Do', 'Waiting', 'Done']);
});

test('Delegated writes Waiting plus the outside name; leaving it clears the name; Done keeps it', () => {
  assert.deepEqual(patchForCategory({ status: 'todo' }, 'delegated', { delegatedTo: '  Ace Plumbing ' }), { status: 'waiting', delegatedTo: 'Ace Plumbing' });
  assert.deepEqual(patchForCategory({ status: 'doing' }, 'delegated', { delegatedTo: 'County office' }), { status: 'waiting', delegatedTo: 'County office' });
  assert.equal(patchForCategory({ status: 'todo' }, 'delegated', { delegatedTo: '   ' }), null, 'a blank name is not a delegation');
  const outside = { status: 'waiting', delegatedTo: 'Ace Plumbing' };
  assert.equal(patchForCategory(outside, 'delegated', { delegatedTo: 'Ace Plumbing' }), null, 'same name: nothing to write');
  assert.deepEqual(patchForCategory(outside, 'delegated', { delegatedTo: 'Bay Electric' }), { status: 'waiting', delegatedTo: 'Bay Electric' });
  assert.deepEqual(patchForCategory(outside, 'waiting'), { status: 'waiting', delegatedTo: null }, 'Waiting has no outside person');
  assert.deepEqual(patchForCategory(outside, 'todo'), { status: 'todo', delegatedTo: null });
  assert.deepEqual(patchForCategory(outside, 'done'), { status: 'done' }, 'Done retains the name');
  assert.deepEqual(patchForCategory({ status: 'done', delegatedTo: 'Ace Plumbing' }, 'todo'), { status: 'todo', delegatedTo: null });
  assert.deepEqual(patchForCategory({ status: 'waiting' }, 'todo'), { status: 'todo' }, 'no delegatedTo field is added when there was none');
  assert.equal(categoryLabel('delegated', 'Ace Plumbing'), 'Delegated to Ace Plumbing');
  assert.equal(categoryLabel('waiting'), 'Waiting');
});
