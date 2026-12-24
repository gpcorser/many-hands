// Open | Waiting | Delegated | Done on Today, My tasks, Projects and the task details.
// Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_KEYS, INCLUDE_DONE_CATEGORIES, TASK_CATEGORIES, categoryPressed, filterByCategory, inCategory, includeDoneState,
  isDelegatedBy, statusForCategory,
} from '../src/lib/categories.js';
import { INCLUDE_DONE_TABS, myTaskLists, todayItems } from '../src/lib/today.js';
import { TASK_STATUS_KEYS } from '../src/lib/model.js';

const me = 'me';
const tasks = [
  { id: 'todo-mine', status: 'todo', assigneeId: me, assignedBy: me },
  { id: 'doing-mine', status: 'doing', assigneeId: me, assignedBy: 'lee' },
  { id: 'waiting-mine', status: 'waiting', assigneeId: me },
  { id: 'done-mine', status: 'done', assigneeId: me },
  { id: 'deleg-doing', status: 'doing', assigneeId: 'sam', assignedBy: me },
  { id: 'deleg-waiting', status: 'waiting', assigneeId: 'sam', assignedBy: me },
  { id: 'deleg-done', status: 'done', assigneeId: 'sam', assignedBy: me },
  { id: 'theirs', status: 'todo', assigneeId: 'sam', assignedBy: 'lee' },
  { id: 'theirs-waiting', status: 'waiting', assigneeId: 'sam', assignedBy: 'lee' },
  { id: 'theirs-done', status: 'done', assigneeId: 'lee', assignedBy: 'lee' },
  { id: 'unassigned', status: 'todo', assigneeId: null, assignedBy: me },
];
const ids = (list) => list.map((t) => t.id).sort();

test('the four categories, in order, with these labels', () => {
  assert.deepEqual(Object.values(TASK_CATEGORIES), ['Open', 'Waiting', 'Delegated', 'Done']);
  assert.deepEqual(CATEGORY_KEYS, ['open', 'waiting', 'delegated', 'done']);
});

test('Delegated is an assignment I made to someone else, never a stored status', () => {
  assert.ok(!TASK_STATUS_KEYS.includes('delegated'), 'no new status');
  const delegated = isDelegatedBy(me);
  assert.deepEqual(ids(tasks.filter(delegated)), ['deleg-doing', 'deleg-done', 'deleg-waiting']);
  assert.equal(delegated({ status: 'todo', assigneeId: me, assignedBy: me }), false, 'assigned to myself is not delegated');
  assert.equal(delegated({ status: 'todo', assigneeId: null, assignedBy: me }), false, 'nobody responsible is not delegated');
  assert.equal(isDelegatedBy(null)({ status: 'todo', assigneeId: 'sam', assignedBy: null }), false, 'no signed-in person, nothing delegated');
});

test('Projects and Today: each category over a set of tasks', () => {
  const pick = (category, includeDone = false) => ids(filterByCategory(tasks, category, me, { includeDone }));
  // Open: unfinished, To do and In progress included (and Waiting, as My tasks has always listed it).
  assert.deepEqual(pick('open'), ['deleg-doing', 'deleg-waiting', 'doing-mine', 'theirs', 'theirs-waiting', 'todo-mine', 'unassigned', 'waiting-mine']);
  assert.deepEqual(pick('open', true), ids(tasks), 'Include done adds every finished task');
  assert.deepEqual(pick('waiting'), ['deleg-waiting', 'theirs-waiting', 'waiting-mine']);
  assert.deepEqual(pick('delegated'), ['deleg-doing', 'deleg-waiting']);
  assert.deepEqual(pick('delegated', true), ['deleg-doing', 'deleg-done', 'deleg-waiting']);
  assert.deepEqual(pick('done'), ['deleg-done', 'done-mine', 'theirs-done']);
  assert.equal(inCategory(tasks[0], 'nonsense', me), false);
});

test('My tasks keeps its definitions, and they agree with the shared ones', () => {
  const off = myTaskLists(tasks, me);
  assert.deepEqual(ids(off.open), ['doing-mine', 'todo-mine', 'waiting-mine'], 'my unfinished tasks, To do and In progress included');
  assert.deepEqual(ids(off.waiting), ['deleg-waiting', 'waiting-mine'], 'Waiting I hold or follow up on');
  assert.deepEqual(ids(off.delegated), ['deleg-doing', 'deleg-waiting']);
  assert.deepEqual(ids(off.done), ['done-mine']);
  // Within My tasks' own scope, every list is exactly the shared category.
  const on = myTaskLists(tasks, me, { includeDone: true });
  for (const [list, includeDone] of [[off, false], [on, true]]) {
    for (const key of CATEGORY_KEYS) {
      assert.ok(list[key].every((t) => inCategory(t, key, me, { includeDone })), `${key} with includeDone ${includeDone}`);
    }
  }
  assert.deepEqual(ids(on.delegated), ['deleg-doing', 'deleg-done', 'deleg-waiting']);
  assert.deepEqual(INCLUDE_DONE_TABS, INCLUDE_DONE_CATEGORIES);
  assert.deepEqual(INCLUDE_DONE_CATEGORIES, ['open', 'delegated']);
});

test('Include done and the categories never contradict each other', () => {
  // Open and Delegated follow the checkbox.
  assert.deepEqual(includeDoneState('open', true), { applies: true, effective: true, note: '' });
  assert.deepEqual(includeDoneState('delegated', false), { applies: true, effective: false, note: '' });
  // Done is shown ticked and can't be unticked: Done is never empty because the box was off elsewhere.
  for (const box of [false, true]) {
    const done = includeDoneState('done', box);
    assert.equal(done.applies, false);
    assert.equal(done.effective, true);
    assert.ok(done.note);
    assert.deepEqual(ids(filterByCategory(tasks, 'done', me, { includeDone: box })), ['deleg-done', 'done-mine', 'theirs-done']);
    // Waiting is shown unticked: a finished task is never waiting.
    const waiting = includeDoneState('waiting', box);
    assert.equal(waiting.applies, false);
    assert.equal(waiting.effective, false);
    assert.ok(filterByCategory(tasks, 'waiting', me, { includeDone: box }).every((t) => t.status === 'waiting'));
  }
});

test('Today: Done lists the finished tasks that meet the date criteria even with Include done off', () => {
  const now = new Date(2026, 11, 24, 10);
  const stamp = (d) => ({ toDate: () => d, toMillis: () => d.getTime() });
  const day = [
    { id: 'due-open', status: 'todo', assigneeId: me, dueDate: '2026-12-24' },
    { id: 'due-done', status: 'done', assigneeId: me, dueDate: '2026-12-24', updatedAt: stamp(now) },
    { id: 'old-done', status: 'done', assigneeId: me, dueDate: '2026-12-01', updatedAt: stamp(new Date(2026, 11, 2)) },
    { id: 'followup-deleg', status: 'waiting', assigneeId: 'sam', assignedBy: me, followUpDate: '2026-12-24' },
  ];
  // The same steps as the Today screen: the effective Include done, then the category.
  const today = (category, includeDone) => {
    const withDone = includeDoneState(category, includeDone).effective;
    return todayItems(day, me, { now, includeDone: withDone }).filter((i) => inCategory(i.task, category, me, { includeDone })).map((i) => i.task.id);
  };
  assert.deepEqual(today('open', false), ['due-open', 'followup-deleg']);
  assert.deepEqual(today('open', true), ['due-open', 'followup-deleg', 'due-done']);
  assert.deepEqual(today('done', false), ['due-done'], 'not empty, and not the whole history');
  assert.deepEqual(today('waiting', true), ['followup-deleg']);
  assert.deepEqual(today('delegated', false), ['followup-deleg']);
});

test('task details: which buttons are pressed, and what each tap writes', () => {
  const pressed = (task) => Object.entries(categoryPressed(task, me)).filter(([, on]) => on).map(([k]) => k);
  assert.deepEqual(pressed({ status: 'todo', assigneeId: me }), ['open']);
  assert.deepEqual(pressed({ status: 'doing', assigneeId: me }), ['open'], 'In progress shows as Open');
  assert.deepEqual(pressed({ status: 'waiting', assigneeId: me }), ['waiting']);
  assert.deepEqual(pressed({ status: 'done', assigneeId: me }), ['done']);
  assert.deepEqual(pressed({ status: 'doing', assigneeId: 'sam', assignedBy: me }), ['open', 'delegated'], 'Delegated alongside the status');
  assert.deepEqual(pressed({ status: 'waiting', assigneeId: 'sam', assignedBy: me }), ['waiting', 'delegated']);
  assert.deepEqual(pressed({ status: 'done', assigneeId: 'sam', assignedBy: me }), ['done'], 'finished is no longer delegated work');
  assert.deepEqual(pressed({ status: 'todo', assigneeId: 'sam', assignedBy: 'lee' }), ['open'], 'delegated by someone else is not mine');

  // Open never downgrades In progress; it reopens Waiting and Done as To do.
  assert.equal(statusForCategory({ status: 'todo' }, 'open'), null);
  assert.equal(statusForCategory({ status: 'doing' }, 'open'), null);
  assert.equal(statusForCategory({ status: 'waiting' }, 'open'), 'todo');
  assert.equal(statusForCategory({ status: 'done' }, 'open'), 'todo');
  assert.equal(statusForCategory({ status: 'doing' }, 'waiting'), 'waiting');
  assert.equal(statusForCategory({ status: 'waiting' }, 'waiting'), null);
  assert.equal(statusForCategory({ status: 'todo' }, 'done'), 'done');
  // Delegated never writes a status, whatever the task's state.
  for (const status of TASK_STATUS_KEYS) assert.equal(statusForCategory({ status }, 'delegated'), null);
  // Every status a tap can write is a valid stored status.
  for (const status of TASK_STATUS_KEYS) {
    for (const key of CATEGORY_KEYS) {
      const to = statusForCategory({ status }, key);
      assert.ok(to === null || TASK_STATUS_KEYS.includes(to));
    }
  }
});
