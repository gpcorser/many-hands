// Task categories shared by Today, My tasks, Projects and the task details: Open | Waiting | Delegated | Done.
// Pure JavaScript (no React, no Firebase), so every screen filters the same way and the tests cover it.
//
// Three of the four are task statuses; Delegated is not. It describes who is responsible relative to the
// signed-in person: an unfinished task this person assigned to someone else. No status is stored for it and
// none is added; a delegated task keeps its own status (To do, In progress, Waiting or Done).
//
//   Open       unfinished tasks: To do and In progress, and Waiting too (as My tasks has always listed them)
//   Waiting    status Waiting
//   Delegated  unfinished tasks I assigned to someone else (assignedBy is me, assignee is someone else)
//   Done       status Done
//
// Each screen applies these to its own set: Today to what needs me today, Projects to every task I can read,
// My tasks to my own work (src/lib/today.js myTaskLists, which uses the same definitions).
// They only ever see tasks the person may read, so filtering can't widen access.

export const TASK_CATEGORIES = { open: 'Open', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };
export const CATEGORY_KEYS = Object.keys(TASK_CATEGORIES);
export const DEFAULT_CATEGORY = 'open';

/** Delegated: assigned by uid to someone other than uid. Any status; the category adds "unfinished". */
export const isDelegatedBy = (uid) => (task) =>
  Boolean(uid) && task.assignedBy === uid && Boolean(task.assigneeId) && task.assigneeId !== uid;

const isDone = (task) => task.status === 'done';

/**
 * How Include done works on each category, so the checkbox never contradicts the list:
 * - Open and Delegated: the person's choice. Ticked adds finished tasks after the unfinished ones.
 * - Waiting: never includes finished tasks (a finished task isn't waiting). Shown unticked and disabled.
 * - Done: always finished tasks only. Shown ticked and disabled, so Done is never empty because the box
 *   was left unticked on another category.
 * The person's own choice is kept and comes back on Open and Delegated.
 * @returns {{ applies: boolean, effective: boolean, note: string }}
 */
export function includeDoneState(category, includeDone) {
  if (category === 'waiting') return { applies: false, effective: false, note: 'Waiting lists only unfinished tasks with status Waiting' };
  if (category === 'done') return { applies: false, effective: true, note: 'Done always lists finished tasks' };
  return { applies: true, effective: Boolean(includeDone), note: '' };
}

/** Which categories Include done can be changed on. */
export const INCLUDE_DONE_CATEGORIES = CATEGORY_KEYS.filter((c) => includeDoneState(c, false).applies);

/**
 * Is this task in the category, for the person uid? includeDone is the person's checkbox; it is applied
 * through includeDoneState, so Done and Waiting ignore it.
 */
export function inCategory(task, category, uid, { includeDone = false } = {}) {
  const { effective } = includeDoneState(category, includeDone);
  switch (category) {
    case 'open': return !isDone(task) || effective;
    case 'waiting': return task.status === 'waiting';
    case 'delegated': return isDelegatedBy(uid)(task) && (!isDone(task) || effective);
    case 'done': return isDone(task);
    default: return false;
  }
}

/** The tasks in one category, in their given order. */
export const filterByCategory = (tasks, category, uid, opts) => tasks.filter((t) => inCategory(t, category, uid, opts));

/**
 * The task details control: which buttons show as pressed for this task. Open covers To do and In progress;
 * Waiting and Done follow the status; Delegated follows the assignment and can be pressed alongside one of the
 * others, because a delegated task still has a status.
 */
export function categoryPressed(task, uid) {
  return {
    open: task.status === 'todo' || task.status === 'doing',
    waiting: task.status === 'waiting',
    delegated: isDelegatedBy(uid)(task) && !isDone(task),
    done: isDone(task),
  };
}

/**
 * What tapping a status category in the task details does: the status to write, or null for no change.
 * Open keeps To do or In progress as they are and reopens Waiting or Done tasks as To do. Delegated never
 * writes a status (it isn't one): it goes through the existing assignment workflow instead.
 */
export function statusForCategory(task, category) {
  if (category === 'open') return task.status === 'todo' || task.status === 'doing' ? null : 'todo';
  if (category === 'waiting' || category === 'done') return task.status === category ? null : category;
  return null;
}
