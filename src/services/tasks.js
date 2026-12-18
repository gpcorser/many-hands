// Tasks, comments and the activity log. This is the one place task data is written, so screens,
// the in-app assistant, and future agents (Radar, Chief of Staff) all go through the same code and
// the same Firestore rules. Every change that matters writes an activity entry in the same batch.
import {
  collection,
  doc,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ACTIVITY_MAX, TASK_STATUS } from '../lib/model.js';
import { newId, requireOnline, watch } from './common.js';

const clip = (text = '', max = ACTIVITY_MAX) => String(text).trim().slice(0, max);

function addActivity(db, batch, uid, task, type, text = '') {
  batch.set(doc(collection(db, 'activity')), {
    taskId: task.id,
    projectId: task.projectId,
    orgId: task.orgId,
    actorId: uid,
    type,
    text: clip(text),
    createdAt: serverTimestamp(),
  });
}

/**
 * Creates a task. Only the title is required; the project decides who can see it.
 * Contributors may leave it unassigned or take it themselves; managers may assign any project member.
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
    title: title.trim(),
    description: description.trim(),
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
  const batch = writeBatch(db);
  batch.set(doc(db, 'tasks', id), task);
  addActivity(db, batch, uid, { id, orgId, projectId }, 'created', task.title);
  await batch.commit();
  return id;
}

// Every update stamps updatedAt (the rules require it) and may log one activity entry.
async function update(db, uid, task, patch, activity) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'tasks', task.id), { ...patch, updatedAt: serverTimestamp() });
  if (activity) addActivity(db, batch, uid, task, activity.type, activity.text);
  await batch.commit();
}

/** Edits title, description, priority and dates. */
export function editTask(db, uid, task, patch) {
  const allowed = ['title', 'description', 'priority', 'dueDate', 'followUpDate', 'status'];
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
  return update(db, uid, task, clean, { type: 'edited', text: 'Edited the details' });
}

export function setStatus(db, uid, task, status) {
  return update(db, uid, task, { status }, { type: 'status', text: `Marked ${TASK_STATUS[status]}` });
}

export const markDone = (db, uid, task) => setStatus(db, uid, task, 'done');

/** A progress note that everyone on the project can see in the task's history. */
export function postUpdate(db, uid, task, text, status) {
  const patch = status && status !== task.status ? { status } : {};
  return update(db, uid, task, patch, { type: 'update', text });
}

/**
 * Asks for help: the task becomes Waiting and the request is recorded in its history.
 * Nobody is notified automatically; people see it on the task, in Waiting lists, and on the person view.
 */
export function needHelp(db, uid, task, text) {
  return update(db, uid, task, { status: 'waiting' }, { type: 'help', text: text?.trim() || 'Needs help' });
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
