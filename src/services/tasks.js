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
import { delegatedToOf, patchForCategory } from '../lib/categories.js';
import { plainInstant, stateChangeText, stateUndoText, statusChangeText, undoProblem } from '../lib/status.js';
import { assertValidEdit, assertValidTask } from '../lib/taskInput.js';
import { taskSavePlan } from '../lib/taskForm.js';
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
 * Creates a task. Only the title is required. Owners and administrators of the project's organization
 * create tasks and may assign any member of the organization (ADR-018).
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

/**
 * Save on the Edit task form: every field the person changed (src/lib/taskForm.js taskSavePlan), with one
 * history line per kind of change, in one batch. Fields nobody touched in the form are not written, so a
 * change saved meanwhile by someone else to another field stays. Returns false when nothing changed.
 * Owners and administrators only (the rules agree).
 */
export async function saveTask(db, uid, task, initial, form, { nameOf } = {}) {
  const { patch, entries } = taskSavePlan(task, initial, form, { uid, nameOf });
  if (!Object.keys(patch).length) return false;
  assertValidEdit(task, patch);
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'tasks', task.id), { ...patch, updatedAt: serverTimestamp() });
  entries.forEach((e) => addActivity(db, batch, uid, task, e.type, e.text));
  await batch.commit();
  return true;
}

const activityRef = (db) => doc(collection(db, 'activity'));
const activityData = (uid, task, type, text) => ({
  taskId: task.id, projectId: task.projectId, orgId: task.orgId, actorId: uid, type, text: clip(text), createdAt: serverTimestamp(),
});

const stateOf = (task) => ({ status: task.status, delegatedTo: delegatedToOf(task) || null });

/**
 * Moves a task to a category of the menu (To Do | Waiting | Delegated | Done), deliberately and on its own:
 * only the status and the delegation name change (src/lib/categories.js patchForCategory). Delegated needs
 * delegatedTo, the outside person's name; the Many Hands assignee is untouched and stays responsible for
 * following up. Reads the task first, so the history records the real old state even if the screen was a
 * moment behind, and checks the result like the rules do.
 *
 * Returns the change for Undo: { taskId, from, to, fromState, toState, at }, where from/to are statuses,
 * the states are { status, delegatedTo }, and `at` is the updatedAt this write produced (read back from the
 * server). Returns null when the task was already in that state.
 */
export async function setCategory(db, uid, task, category, { delegatedTo = '' } = {}) {
  requireOnline();
  if (!['todo', 'waiting', 'delegated', 'done'].includes(category)) throw Object.assign(new Error('bad category'), { code: 'app/invalid-status' });
  if (category === 'delegated') assertValidEdit({ status: 'waiting' }, { delegatedTo: String(delegatedTo ?? '').trim() });
  const ref = doc(db, 'tasks', task.id);
  const states = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw Object.assign(new Error('gone'), { code: 'app/task-gone' });
    const current = { id: task.id, ...snap.data() };
    const patch = patchForCategory(current, category, { delegatedTo });
    if (!patch) return null;
    assertValidEdit(current, patch);
    const before = stateOf(current);
    const after = stateOf({ ...current, ...patch });
    tx.update(ref, { ...patch, updatedAt: serverTimestamp() });
    tx.set(activityRef(db), activityData(uid, current, 'status', stateChangeText(before, after)));
    return { before, after };
  });
  if (!states) return null;
  const saved = await getDocFromServer(ref);
  return {
    taskId: task.id, from: states.before.status, to: states.after.status, fromState: states.before, toState: states.after,
    at: plainInstant(saved.data()?.updatedAt),
  };
}

/**
 * Sets a task's status: To Do, Waiting or Done (the assistant and older callers). In progress is no longer
 * a choice. Choosing To Do or Waiting clears a delegation, as in the menu.
 */
export async function setStatus(db, uid, task, status) {
  if (!TASK_STATUS[status]) throw Object.assign(new Error('bad status'), { code: 'app/invalid-status' });
  return setCategory(db, uid, task, status);
}

/**
 * Reverses a change from setCategory/setStatus, but only if nobody has changed the task since (see
 * undoProblem). Fails with app/undo-stale instead of overwriting a newer change.
 */
export async function undoStatusChange(db, uid, change) {
  requireOnline();
  const ref = doc(db, 'tasks', change.taskId);
  const fromState = change.fromState || { status: change.from, delegatedTo: null };
  const toState = change.toState || { status: change.to, delegatedTo: null };
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    const problem = undoProblem(current, change);
    if (problem) throw Object.assign(new Error(problem), { code: 'app/undo-stale', friendly: problem });
    const delegation = fromState.delegatedTo || current.delegatedTo != null ? { delegatedTo: fromState.delegatedTo || null } : {};
    tx.update(ref, { status: fromState.status, ...delegation, updatedAt: serverTimestamp() });
    tx.set(activityRef(db), activityData(uid, current, 'status', stateUndoText(toState, fromState)));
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
  // Waiting has no outside person, so a name kept on a Done task is cleared when it goes back to Waiting.
  const toWaiting = waiting ? { status: 'waiting', ...(task.delegatedTo != null ? { delegatedTo: null } : {}) } : {};
  batch.update(doc(db, 'tasks', task.id), { ...toWaiting, updatedAt: serverTimestamp() });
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

/** Owners and administrators: assign or reassign to a member of the organization (or null for nobody). */
// Unassigning or giving a task back puts it back to To Do, so a delegation (kept only on Waiting or Done
// tasks) is cleared with it.
const backToTodo = (task) => (task.status === 'done' ? {} : { status: 'todo', ...(task.delegatedTo != null ? { delegatedTo: null } : {}) });

export function assignTask(db, uid, task, assigneeId, assigneeName = '') {
  const patch = assigneeId
    ? { assigneeId, assignedBy: uid }
    : { assigneeId: null, assignedBy: null, ...backToTodo(task) };
  const text = assigneeId ? `Assigned to ${assigneeName || 'someone'}` : 'Unassigned';
  return update(db, uid, task, patch, { type: 'assigned', text });
}

/** The assignee hands the task back so someone else can take it. */
export function giveBack(db, uid, task) {
  const was = delegatedToOf(task);
  return update(db, uid, task, { assigneeId: null, assignedBy: null, status: 'todo', ...(task.delegatedTo != null ? { delegatedTo: null } : {}) },
    { type: 'released', text: was && task.status !== 'done' ? `Gave this task back (no longer delegated to ${was})` : 'Gave this task back' });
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
