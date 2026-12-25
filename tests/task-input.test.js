// Task input checks (src/lib/taskInput.js) and error reporting (src/lib/errors.js). Pure functions only.
// Agreement with firestore.rules is checked against the emulator in tests/task-create.rules.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertValidEdit, assertValidTask, taskProblems } from '../src/lib/taskInput.js';
import { describeError, errorKind, friendlyError } from '../src/lib/errors.js';
import { inspect } from 'node:util';

const ok = { title: 'Week 8 prep', description: '', status: 'todo', priority: 'normal', dueDate: '2027-03-01', followUpDate: null, assigneeId: 'george' };
const fields = (task) => taskProblems(task).map((p) => p.field);

test('a normal task, and the limits themselves, are fine', () => {
  assert.deepEqual(taskProblems(ok), []);
  assert.deepEqual(taskProblems({ ...ok, title: 'x'.repeat(120), description: 'd'.repeat(2000), assigneeId: null, dueDate: null }), []);
  // Same shape check as the rules: the calendar date itself isn't validated there, so not here either.
  assert.deepEqual(taskProblems({ ...ok, dueDate: '2027-02-31' }), []);
});

test('each problem is named with its numbers, and every problem is listed at once', () => {
  const [title] = taskProblems({ ...ok, title: 'x'.repeat(143) });
  assert.deepEqual(title, { field: 'title', message: 'Title is 143 characters; the limit is 120.' });
  assert.equal(taskProblems({ ...ok, description: 'd'.repeat(2050) })[0].message, 'Description is 2,050 characters; the limit is 2,000.');
  assert.equal(taskProblems({ ...ok, dueDate: '2027-3-1' })[0].message, 'Due date must be empty or a date written YYYY-MM-DD.');
  assert.equal(taskProblems({ ...ok, priority: 'medium' })[0].message, 'Priority must be low, normal or high.');
  assert.equal(taskProblems({ ...ok, status: 'blocked' })[0].message, 'Status must be one of todo, doing, waiting, done.');
  assert.equal(taskProblems({ ...ok, followUpDate: '' })[0].field, 'followUpDate');
  assert.equal(taskProblems({ ...ok, title: '' })[0].message, 'Title is required.');
  assert.deepEqual(fields({ ...ok, title: 'x'.repeat(121), priority: 'medium', status: 'blocked', dueDate: '1/3/27', assigneeId: 7 }),
    ['title', 'status', 'priority', 'dueDate', 'assigneeId']);
  assert.deepEqual(fields({ ...ok, status: 'toString' }), ['status'], 'only real statuses, not inherited names');
});

test('assertValidTask throws app/invalid-task with a readable message that is not the permission message', () => {
  assert.doesNotThrow(() => assertValidTask(ok));
  assert.throws(() => assertValidTask({ ...ok, title: 'x'.repeat(121) }), (e) => {
    assert.equal(e.code, 'app/invalid-task');
    assert.equal(friendlyError(e), 'Title is 121 characters; the limit is 120.');
    assert.deepEqual(e.problems.map((p) => p.field), ['title']);
    return true;
  });
});

test('edits are checked like the rules check them: the existing task with the patch applied', () => {
  assert.doesNotThrow(() => assertValidEdit(ok, { title: 'Renamed' }));
  assert.doesNotThrow(() => assertValidEdit(ok, { dueDate: null }));
  assert.throws(() => assertValidEdit(ok, { priority: 'urgent' }), { code: 'app/invalid-task' });
  // A bad value already saved blocks any edit (the rules check the whole task), and the message says so.
  const legacy = { ...ok, followUpDate: '3/1/2027' };
  assert.throws(() => assertValidEdit(legacy, { title: 'Renamed' }), (e) => /already saved that way/.test(e.friendly));
  assert.doesNotThrow(() => assertValidEdit(legacy, { title: 'Renamed', followUpDate: null }));
});

test('errors are told apart: access refusal, bad input, quota, sign-in, network, conflict', () => {
  const e = (code, message = '') => Object.assign(new Error(message), { code });
  assert.equal(errorKind(e('permission-denied')), 'permission');
  assert.equal(errorKind(e('app/invalid-task')), 'invalid');
  assert.equal(errorKind(e('resource-exhausted')), 'quota');
  assert.equal(errorKind(e('unauthenticated')), 'auth');
  assert.equal(errorKind(e('deadline-exceeded')), 'network');
  assert.equal(errorKind(e('aborted')), 'conflict');
  assert.equal(errorKind(new Error('boom')), 'other');
  // Quota no longer looks like "Something went wrong", and never like a permission problem.
  assert.match(friendlyError(e('resource-exhausted')), /usage limit/);
  assert.equal(friendlyError(e('permission-denied')), "You don't have permission to do that.");
  assert.deepEqual(describeError(e('resource-exhausted', 'Quota exceeded.')), {
    kind: 'quota', code: 'resource-exhausted', message: friendlyError(e('resource-exhausted')), detail: 'Quota exceeded.',
  });
});

test('an edit given only the task ids checks just the patched fields; the rest is left to the rules', () => {
  const ids = { id: 't1', orgId: 'uni', projectId: 'cs-233' };
  assert.doesNotThrow(() => assertValidEdit(ids, { title: 'Renamed' }));
  assert.doesNotThrow(() => assertValidEdit(ids, { dueDate: null }));
  assert.throws(() => assertValidEdit(ids, { title: 'x'.repeat(121) }), (e) => e.problems.length === 1 && e.problems[0].field === 'title');
  assert.throws(() => assertValidEdit(ids, { dueDate: '2027-3-1' }), { code: 'app/invalid-task' });
});

test('rejected values are never repeated: not in the message, the problems, describeError, or the logged error object', () => {
  // Free text typed into the wrong fields (synthetic), as a script might send it.
  const secrets = { dueDate: 'after Pat’s appointment', followUpDate: 'call 555-0100 first', priority: 'ask Dana privately', status: 'blocked by HR case' };
  const leaks = (text) => Object.values(secrets).filter((v) => text.includes(v));
  for (const check of [() => assertValidTask({ ...ok, ...secrets }), () => assertValidEdit(ok, secrets)]) {
    let caught;
    try { check(); } catch (e) { caught = e; }
    assert.equal(caught?.code, 'app/invalid-task');
    assert.deepEqual(caught.problems.map((p) => p.field).sort(), ['dueDate', 'followUpDate', 'priority', 'status']);
    // Everything that could reach the screen or a console: what useAction logs is the error object itself.
    const surfaces = [caught.message, caught.friendly, caught.stack, JSON.stringify(caught.problems), JSON.stringify(describeError(caught)),
      friendlyError(caught), inspect(caught, { depth: 5 }), JSON.stringify(Object.getOwnPropertyNames(caught).map((k) => caught[k]))];
    for (const text of surfaces) assert.deepEqual(leaks(text), [], text);
    assert.match(caught.friendly, /Due date must be empty or a date written YYYY-MM-DD\./);
  }
});

test('delegatedTo: an optional outside name of 1 to 80 characters, only on a Waiting or Done task', () => {
  const waiting = { ...ok, status: 'waiting' };
  assert.doesNotThrow(() => assertValidTask({ ...waiting, delegatedTo: 'Ace Plumbing' }));
  assert.doesNotThrow(() => assertValidTask({ ...waiting, delegatedTo: 'x'.repeat(80) }));
  assert.doesNotThrow(() => assertValidTask({ ...ok, status: 'done', delegatedTo: 'Ace Plumbing' }), 'Done keeps the name');
  assert.doesNotThrow(() => assertValidTask({ ...ok, delegatedTo: null }), 'cleared is fine on any status');
  assert.deepEqual(fields({ ...waiting, delegatedTo: 'x'.repeat(81) }), ['delegatedTo']);
  assert.deepEqual(fields({ ...waiting, delegatedTo: '   ' }), ['delegatedTo']);
  assert.deepEqual(fields({ ...waiting, delegatedTo: 42 }), ['delegatedTo']);
  assert.deepEqual(fields({ ...ok, status: 'todo', delegatedTo: 'Ace Plumbing' }), ['delegatedTo'], 'To Do has no outside person');
  assert.throws(() => assertValidEdit(waiting, { status: 'todo', delegatedTo: 'Ace Plumbing' }), { code: 'app/invalid-task' });
  assert.doesNotThrow(() => assertValidEdit({ ...waiting, delegatedTo: 'Ace Plumbing' }, { status: 'todo', delegatedTo: null }));
});

test('a legacy In progress task can still be edited; nothing new is written as In progress by the app', () => {
  assert.doesNotThrow(() => assertValidEdit({ ...ok, status: 'doing' }, { title: 'Renamed' }));
});
