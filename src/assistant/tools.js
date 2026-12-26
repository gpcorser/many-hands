// What the assistant can do, and only through the service layer in src/services/tasks.js.
// It acts as the signed-in member, so the Firestore rules still decide in the end. The checks (src/assistant/plan.js)
// mirror those rules so the assistant can refuse up front, say why, and offer something the member can do instead.
import { db } from '../firebase.js';
import { addComment, claimTask, deleteComment, giveBack, setStatus, undoStatusChange } from '../services/tasks.js';
import { TASK_STATUS } from '../lib/model.js';
import { planAction } from './plan.js';

export { READ_TOOLS, WRITE_TOOLS, TASK_STATUS, findTasks, parseArgs, planAction, taskPath } from './plan.js';

const findTask = (ctx, id) => (typeof id === 'string' ? ctx.tasks.find((t) => t.id === id) : undefined);
const ref = (action) => ({ id: action.taskId, projectId: action.projectId, orgId: action.orgId });

// Runs a confirmed action. Checks again first, because the task may have changed since the card appeared.
export async function runAction(action, ctx) {
  const fresh = planAction(action.name, action.args, ctx);
  if (fresh.status !== 'pending') {
    throw Object.assign(new Error('refused'), { friendly: fresh.reason });
  }
  const task = findTask(ctx, action.taskId);
  if (action.kind === 'take') {
    await claimTask(db, ctx.uid, task);
    return { undo: { prevStatus: task.status }, done: `You took “${task.title}”.` };
  }
  if (action.kind === 'status') {
    const change = await setStatus(db, ctx.uid, task, fresh.next);
    return { undo: { prevStatus: task.status, change }, done: `“${task.title}” is now ${TASK_STATUS[fresh.next]}.` };
  }
  if (action.kind === 'comment') {
    const commentId = await addComment(db, ctx.uid, task, fresh.text);
    return { undo: { commentId }, done: `Comment posted on “${task.title}”.` };
  }
  throw new Error('unknown action');
}

// Undo, also through the service layer: the same calls as "Give it back", the status control, and deleting a comment.
export async function undoAction(action, ctx) {
  const { kind, undo } = action;
  if (kind === 'take') await giveBack(db, ctx.uid, ref(action));
  // Only while nobody has changed the task since; otherwise Undo is refused rather than overwriting it.
  else if (kind === 'status') { if (undo.change) await undoStatusChange(db, ctx.uid, undo.change); }
  else if (kind === 'comment') await deleteComment(db, undo.commentId);
  else throw new Error('unknown action');
}
