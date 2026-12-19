// Task status changes: the wording recorded in a task's history, and when an Undo is still safe.
// Pure JavaScript, shared by the services, the screens, the assistant and the tests.
import { TASK_STATUS } from './model.js';

export const statusLabel = (status) => TASK_STATUS[status] || 'Unknown';

/** History text for a status change, naming the old and the new status. */
export const statusChangeText = (from, to) => `Status: ${statusLabel(from)} → ${statusLabel(to)}`;
export const statusUndoText = (from, to) => `Undid status change: ${statusLabel(from)} → ${statusLabel(to)}`;

// A Firestore Timestamp, or the plain { seconds, nanoseconds } an Undo keeps, compared exactly.
const parts = (t) => (t && typeof t.seconds === 'number' ? [t.seconds, t.nanoseconds || 0] : null);
export function sameInstant(a, b) {
  const x = parts(a);
  const y = parts(b);
  return Boolean(x && y) && x[0] === y[0] && x[1] === y[1];
}
export const plainInstant = (t) => (parts(t) ? { seconds: parts(t)[0], nanoseconds: parts(t)[1] } : null);

/**
 * change = { from, to, at } from setStatus: the status before and after, and the task's updatedAt
 * that this change produced. Undo is safe only while the task is exactly as that change left it:
 * same status AND nobody has saved anything since (updatedAt unchanged). Otherwise someone else's
 * newer change would be overwritten, so Undo is refused.
 */
export function undoProblem(current, change) {
  if (!current) return 'This task no longer exists.';
  if (!change?.at) return "This change can't be undone.";
  if (current.status !== change.to || !sameInstant(current.updatedAt, change.at)) {
    return 'Not undone: the task changed after your update.';
  }
  return '';
}
