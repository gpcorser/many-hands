// Task input checks that mirror validTask() in firestore.rules, so a bad title, description, date,
// priority or status is reported plainly before anything is written, instead of coming back from the
// rules as permission-denied ("You don't have permission to do that."). The rules stay the authority:
// these checks never allow anything the rules refuse, and they refuse nothing the rules allow.
// Access (who may create, edit or assign) is left entirely to the rules.
import { DELEGATED_TO_MAX, STORED_TASK_STATUSES, TEXT_MAX, TITLE_MAX } from './model.js';

const PRIORITIES = ['low', 'normal', 'high'];
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/; // the same shape the rules check (isDay); the calendar date itself isn't checked there
const DATE_LABEL = { dueDate: 'Due date', followUpDate: 'Follow-up date' };
const count = (n) => n.toLocaleString('en-US');

const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'followUpDate', 'assigneeId', 'delegatedTo'];

/**
 * Problems with the task content as it will be stored: [{ field, message }], empty when it's fine.
 * only: check just these fields (for edits where the rest of the saved task isn't known here).
 */
export function taskProblems(task, { only = FIELDS } = {}) {
  const problems = [];
  const add = (field, message) => { if (only.includes(field)) problems.push({ field, message }); };
  const { title, description, status, priority, assigneeId } = task;
  if (typeof title !== 'string' || title.length < 1) add('title', 'Title is required.');
  else if (title.length > TITLE_MAX) add('title', `Title is ${count(title.length)} characters; the limit is ${TITLE_MAX}.`);
  if (typeof description !== 'string') add('description', 'Description must be text.');
  else if (description.length > TEXT_MAX) add('description', `Description is ${count(description.length)} characters; the limit is ${count(TEXT_MAX)}.`);
  // Messages name the field and what it accepts, never the rejected value, so nothing a client typed
  // into the wrong field is repeated on screen or in logs.
  if (!STORED_TASK_STATUSES.includes(status)) add('status', `Status must be one of ${STORED_TASK_STATUSES.join(', ')}.`);
  if (!PRIORITIES.includes(priority)) add('priority', 'Priority must be low, normal or high.');
  for (const field of ['dueDate', 'followUpDate']) {
    const v = task[field];
    if (v != null && !(typeof v === 'string' && DAY.test(v))) add(field, `${DATE_LABEL[field]} must be empty or a date written YYYY-MM-DD.`);
  }
  if (assigneeId != null && typeof assigneeId !== 'string') add('assigneeId', 'Assignee must be an account id.');
  // The outside person's name (validDelegation() in the rules): absent or null, or 1-80 characters that aren't
  // all spaces, and only on a Waiting or Done task.
  const { delegatedTo } = task;
  if (delegatedTo != null) {
    if (typeof delegatedTo !== 'string' || !delegatedTo.trim() || delegatedTo.length > DELEGATED_TO_MAX) {
      add('delegatedTo', `Who is doing it must be a name of 1 to ${DELEGATED_TO_MAX} characters.`);
    } else if (status !== 'waiting' && status !== 'done') {
      add('delegatedTo', 'Only a Waiting or Done task can be delegated to someone outside Many Hands.');
    }
  }
  return problems;
}

/** The error services throw for bad task content: code app/invalid-task, every problem listed. */
export function invalidTaskError(problems, { untouched = [] } = {}) {
  const lines = problems.map((p) => (untouched.includes(p.field) ? `${p.message} (already saved that way; fix it to save this change)` : p.message));
  return Object.assign(new Error(`Invalid task: ${lines.join(' ')}`), { code: 'app/invalid-task', friendly: lines.join(' '), problems });
}

/** Checks a whole new task; throws app/invalid-task when it can't be saved. */
export function assertValidTask(task) {
  const problems = taskProblems(task);
  if (problems.length) throw invalidTaskError(problems);
}

/**
 * Checks an edit the way the rules do: the existing task with the patch applied. A problem in a field the
 * patch doesn't touch (older data) is still reported, because the rules would refuse the save for it.
 * Fields that neither the patch nor `existing` carries aren't known here, so they're left to the rules
 * (callers may pass just { id, orgId, projectId }); this check never refuses what the rules would allow.
 */
export function assertValidEdit(existing, patch) {
  const merged = { ...existing, ...patch };
  const problems = taskProblems(merged, { only: FIELDS.filter((f) => merged[f] !== undefined) });
  if (problems.length) throw invalidTaskError(problems, { untouched: problems.map((p) => p.field).filter((f) => !(f in patch)) });
}
