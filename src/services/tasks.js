// Tasks, comments and the activity log. This is the one place task data is written, so screens,
// the in-app assistant, and future agents (Radar, Chief of Staff) all go through the same code and
// the same Firestore rules. Every change that matters writes an activity entry in the same batch.
import {
  collection,
  doc,
  getDocFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ACTIVITY_MAX, TASK_STATUS } from '../lib/model.js';
import { plainInstant, statusChangeText, statusUndoText, undoProblem } from '../lib/status.js';
import { assertValidEdit, assertValidTask } from '../lib/taskInput.js';
import { newId, requireOnline, watch } from './common.js';

const clip = (text = '', max = ACTIVITY_MAX) => String(text).trim().slice(0, max);

function addActivity(db, batch, uid, task, type, text = '', ref = doc(collection(db, 'activity'))) {
  const entry = {
    taskId: task.id,
    projectId: task.projectId,
    orgId: task.orgId,
    actorId: uid,
    type,
    text: clip(text),
    createdAt: serverTimestamp(),
  };
  batch.set(ref, entry);
  return entry;
}

/**
 * Creates a task. Only the title is required; the project decides who can see it.
 * Contributors may leave it unassigned or take it themselves; managers may assign any project member.
 * Bad content (a title over 120 characters, a date not written YYYY-MM-DD, ...) fails with app/invalid-task
 * naming the problem, before anything is written; who may create or assign is still decided by the rules.
 */
export async function createTask(db, uid, {
  orgId, projectId, title, description = '', priority = 'normal',
  dueDate = null, followUpDate = null, assigneeId = null, status = 'todo',
}) {
  requireOnline();
  const id = newId(db, 'tasks');
  const task = {
    orgId,
    projectId,
    title: String(title ?? '').trim(),
    description: String(description ?? '').trim(),
    status,
    priority,
    assigneeId: assigneeId || null,
    assignedBy: assigneeId ? uid : null,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    dueDate: dueDate || null,
    followUpDate: followUpDate || null,
  };
  assertValidTask(task);
  const activityId = newId(db, 'activity');
  const batch = writeBatch(db);
  batch.set(doc(db, 'tasks', id), task);
  const entry = addActivity(db, batch, uid, { id, orgId, projectId }, 'created', task.title, doc(db, 'activity', activityId));
  try {
    await batch.commit();
  } catch (e) {
    if (e?.code !== 'permission-denied' || !(await createConfirmed(db, uid, { id, task, activityId, entry }))) throw e;
    // The write was applied, but its acknowledgement was lost and the SDK sent it again. The resend lands on
    // the task this attempt already created, so the rules (rightly) refuse it as an update that changes
    // createdAt. The batch is all-or-nothing, so the task and its history entry were saved exactly once.
  }
  return id;
}

// Fields compared after a refused create. createdAt/updatedAt are set by the server, so they can't be compared.
const TASK_FIELDS = ['orgId', 'projectId', 'title', 'description', 'status', 'priority', 'assigneeId', 'assignedBy', 'createdBy', 'dueDate', 'followUpDate'];
const ENTRY_FIELDS = ['taskId', 'projectId', 'orgId', 'actorId', 'type', 'text'];

/**
 * After a refused create: is exactly what this attempt sent already on the server? Reads both documents
 * from the server (never the local cache, which still holds the pending write) and requires
 *   - the task, at the fresh id chosen for this attempt, matching the attempted payload field for field,
 *     including createdBy = this account and the intended organization and project, and
 *   - the history entry, at its own fresh id, matching too (taskId, actor, type "created", text).
 * Both ids are random and were never sent anywhere before this commit, and the rules only let an account
 * create a task with createdBy = itself, so matching documents can only be this attempt's own write.
 * Anything else, including a failed read (offline, not readable), means "not confirmed": the error stands.
 * Exported for tests.
 */
export async function createConfirmed(db, uid, { id, task, activityId, entry }) {
  try {
    const [taskSnap, entrySnap] = await Promise.all([
      getDocFromServer(doc(db, 'tasks', id)),
      getDocFromServer(doc(db, 'activity', activityId)),
    ]);
    if (!taskSnap.exists() || !entrySnap.exists()) return false;
    const saved = taskSnap.data();
    const savedEntry = entrySnap.data();
    return task.createdBy === uid
      && TASK_FIELDS.every((f) => (saved[f] ?? null) === (task[f] ?? null))
      && ENTRY_FIELDS.every((f) => savedEntry[f] === entry[f])
      && savedEntry.taskId === id && savedEntry.actorId === uid && savedEntry.type === 'created';
  } catch {
    return false;
  }
}

// Every update stamps updatedAt (the rules require it) and may log one activity entry.
async function update(db, uid, task, patch, activity) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'tasks', task.id), { ...patch, updatedAt: serverTimestamp() });
  if (activity) addActivity(db, batch, uid, task, activity.type, activity.text);
  await batch.commit();
}

/**
 * Edits title, description, priority and dates (any subset). Status has its own control (setStatus).
 * Checked like the rules check it: the task with the patch applied, so bad content fails with
 * app/invalid-task before anything is written.
 */
export async function editTask(db, uid, task, patch) {
  const allowed = ['title', 'description', 'priority', 'dueDate', 'followUpDate'];
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
  assertValidEdit(task, clean);
  return update(db, uid, task, clean, { type: 'edited', text: 'Edited the details' });
}

const activityRef = (db) => doc(collection(db, 'activity'));
const activityData = (uid, task, type, text) => ({
  taskId: task.id, projectId: task.projectId, orgId: task.orgId, actorId: uid, type, text: clip(text), createdAt: serverTimestamp(),
});

/**
 * Sets a task's status, deliberately and on its own: nothing else about the task changes. Reads the
 * task first so the history records the real old status even if the screen was a moment behind.
 *
 * Returns the change for Undo: { taskId, from, to, at }, where `at` is the updatedAt this write
 * produced (read back from the server). Returns null when the task already had that status.
 */
export async function setStatus(db, uid, task, status) {
  requireOnline();
  if (!TASK_STATUS[status]) throw Object.assign(new Error('bad status'), { code: 'app/invalid-status' });
  const ref = doc(db, 'tasks', task.id);
  const from = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw Object.assign(new Error('gone'), { code: 'app/task-gone' });
    const current = { id: task.id, ...snap.data() };
    if (current.status === status) return null;
    tx.update(ref, { status, updatedAt: serverTimestamp() });
    tx.set(activityRef(db), activityData(uid, current, 'status', statusChangeText(current.status, status)));
    return current.status;
  });
  if (from === null) return null;
  const after = await getDocFromServer(ref);
  return { taskId: task.id, from, to: status, at: plainInstant(after.data()?.updatedAt) };
}

/**
 * Reverses a change from setStatus, but only if nobody has changed the task since (see undoProblem).
 * Fails with app/undo-stale instead of overwriting a newer change.
 */
export async function undoStatusChange(db, uid, change) {
  requireOnline();
  const ref = doc(db, 'tasks', change.taskId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    const problem = undoProblem(current, change);
    if (problem) throw Object.assign(new Error(problem), { code: 'app/undo-stale', friendly: problem });
    tx.update(ref, { status: change.from, updatedAt: serverTimestamp() });
    tx.set(activityRef(db), activityData(uid, current, 'status', statusUndoText(change.to, change.from)));
  });
}

/** A progress note that everyone on the project can see in the task's history. Status is untouched. */
export function postUpdate(db, uid, task, text) {
  return update(db, uid, task, {}, { type: 'update', text });
}

/**
 * Asks for help: the request is recorded in the task's history. Status is untouched unless the person
 * also chose Waiting (markWaiting). Nobody is notified automatically.
 */
export async function needHelp(db, uid, task, text, { markWaiting = false } = {}) {
  requireOnline();
  const waiting = markWaiting && task.status !== 'waiting';
  const batch = writeBatch(db);
  batch.update(doc(db, 'tasks', task.id), { ...(waiting ? { status: 'waiting' } : {}), updatedAt: serverTimestamp() });
  addActivity(db, batch, uid, task, 'help', text?.trim() || 'Needs help');
  if (waiting) addActivity(db, batch, uid, task, 'status', statusChangeText(task.status, 'waiting'));
  await batch.commit();
}

/** Takes an unassigned task. Fails with app/already-taken if someone got there first. */
export async function claimTask(db, uid, task) {
  try {
    await update(db, uid, task, { assigneeId: uid, assignedBy: uid }, { type: 'claimed', text: 'Took this task' });
  } catch (e) {
    if (e.code === 'permission-denied') throw Object.assign(new Error('taken'), { code: 'app/already-taken' });
    throw e;
  }
}

/** Managers only: assign or reassign to an eligible project member (or null for nobody). */
export function assignTask(db, uid, task, assigneeId, assigneeName = '') {
  const patch = assigneeId
    ? { assigneeId, assignedBy: uid }
    : { assigneeId: null, assignedBy: null, ...(task.status === 'done' ? {} : { status: 'todo' }) };
  const text = assigneeId ? `Assigned to ${assigneeName || 'someone'}` : 'Unassigned';
  return update(db, uid, task, patch, { type: 'assigned', text });
}

/** The assignee hands the task back so someone else can take it. */
export function giveBack(db, uid, task) {
  return update(db, uid, task, { assigneeId: null, assignedBy: null, status: 'todo' }, { type: 'released', text: 'Gave this task back' });
}

export async function deleteTask(db, taskId) {
  requireOnline();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'tasks', taskId));
  await batch.commit();
}

// ---- comments ----
export async function addComment(db, uid, task, text) {
  requireOnline();
  const ref = doc(collection(db, 'comments'));
  const batch = writeBatch(db);
  batch.set(ref, {
    taskId: task.id, projectId: task.projectId, orgId: task.orgId, authorId: uid, text: text.trim(), createdAt: serverTimestamp(),
  });
  await batch.commit();
  return ref.id;
}

export async function updateComment(db, commentId, text) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'comments', commentId), { text: text.trim() });
  await batch.commit();
}

export async function deleteComment(db, commentId) {
  requireOnline();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'comments', commentId));
  await batch.commit();
}

// ---- reads ----
// Every query names the org: that's what lets the rules prove access (reading follows org membership).
// Every task in an organization. The app loads tasks this way, one listener per organization.
export const orgTasksQuery = (db, orgId) => query(collection(db, 'tasks'), where('orgId', '==', orgId));
export const projectTasksQuery = (db, orgId, projectId) => query(
  collection(db, 'tasks'), where('orgId', '==', orgId), where('projectId', '==', projectId),
);
const perTask = (name) => (db, task) => query(
  collection(db, name), where('orgId', '==', task.orgId), where('projectId', '==', task.projectId), where('taskId', '==', task.id),
);
export const taskCommentsQuery = perTask('comments');
export const taskActivityQuery = perTask('activity');

export const watchOrgTasks = (db, orgId, onRows, onError) => watch(orgTasksQuery(db, orgId), onRows, onError);
export const watchProjectTasks = (db, orgId, projectId, onRows, onError) => watch(projectTasksQuery(db, orgId, projectId), onRows, onError);
export const watchTaskComments = (db, task, onRows, onError) => watch(taskCommentsQuery(db, task), onRows, onError);
export const watchTaskActivity = (db, task, onRows, onError) => watch(taskActivityQuery(db, task), onRows, onError);
