// Task status changes: history wording and when Undo is safe. Pure; no emulator needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plainInstant, sameInstant, statusChangeText, statusUndoText, undoProblem } from '../src/lib/status.js';

const ts = (seconds, nanoseconds = 0) => ({ seconds, nanoseconds });

test('history names the old and the new status', () => {
  assert.equal(statusChangeText('todo', 'done'), 'Status: To do → Done');
  assert.equal(statusChangeText('doing', 'waiting'), 'Status: In progress → Waiting');
  assert.equal(statusUndoText('done', 'todo'), 'Undid status change: Done → To do');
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
