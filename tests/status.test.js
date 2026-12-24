// Task status changes: history wording and when Undo is safe. Pure; no emulator needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plainInstant, sameInstant, stateChangeText, stateLabel, stateUndoText, statusChangeText, statusUndoText, undoProblem } from '../src/lib/status.js';

const ts = (seconds, nanoseconds = 0) => ({ seconds, nanoseconds });

test('history names the old and the new status', () => {
  assert.equal(statusChangeText('todo', 'done'), 'Status: To Do → Done');
  assert.equal(statusChangeText('doing', 'waiting'), 'Status: To Do → Waiting', 'legacy In progress reads as To Do');
  assert.equal(statusUndoText('done', 'todo'), 'Undid status change: Done → To Do');
});

test('history records delegation outside Many Hands with the name', () => {
  const outside = { status: 'waiting', delegatedTo: 'Ace Plumbing' };
  assert.equal(stateLabel(outside), 'Delegated to Ace Plumbing (outside Many Hands)');
  assert.equal(stateLabel(outside, { outside: false }), 'Delegated to Ace Plumbing');
  assert.equal(stateChangeText({ status: 'todo' }, outside), 'Status: To Do → Delegated to Ace Plumbing (outside Many Hands)');
  assert.equal(stateChangeText(outside, { status: 'done', delegatedTo: 'Ace Plumbing' }), 'Status: Delegated to Ace Plumbing (outside Many Hands) → Done');
  assert.equal(stateUndoText(outside, { status: 'waiting' }), 'Undid status change: Delegated to Ace Plumbing (outside Many Hands) → Waiting');
});

test('instants compare exactly and copy to plain objects', () => {
  assert.equal(sameInstant(ts(1, 2), ts(1, 2)), true);
  assert.equal(sameInstant(ts(1, 2), ts(1, 3)), false);
  assert.equal(sameInstant(null, ts(1)), false);
  assert.deepEqual(plainInstant({ seconds: 4, nanoseconds: 5, toMillis() {} }), ts(4, 5));
});

test('Undo is allowed only while the task is exactly as the change left it', () => {
  const change = { taskId: 't', from: 'todo', to: 'done', at: ts(10, 1) };
  assert.equal(undoProblem({ status: 'done', updatedAt: ts(10, 1) }, change), '');
  // Someone changed the status since.
  assert.match(undoProblem({ status: 'doing', updatedAt: ts(11) }, change), /changed after/);
  // Someone saved anything else since (even the same status again): refuse rather than overwrite.
  assert.match(undoProblem({ status: 'done', updatedAt: ts(12) }, change), /changed after/);
  assert.match(undoProblem(null, change), /no longer exists/);
  assert.match(undoProblem({ status: 'done', updatedAt: ts(10, 1) }, { ...change, at: null }), /can't be undone/);
});
