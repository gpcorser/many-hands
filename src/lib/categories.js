// Task categories shared by Today, My tasks, Projects and the task details: To Do | Waiting | Delegated | Done.
// Pure JavaScript (no React, no Firebase), so every screen filters the same way and the tests cover it.
//
// The four are distinct: every task is in exactly one of them.
//   To Do      not finished and not waiting: stored status To do, and also In progress (see below)
//   Waiting    started, but progress depends on something else (mail, an appointment): status Waiting
//   Delegated  a special case of waiting: someone OUTSIDE Many Hands is doing it. Status Waiting plus the
//              outside person's name in `delegatedTo`
//   Done       finished: status Done
//
// Assigning a task to a Many Hands member (or someone taking it) never makes it Delegated: that is only the
// assignee field. Delegated depends solely on `delegatedTo`, which no task has today. Storing it needs the
// small rules change proposed in docs/development-journal.md (2026-12-24, revised), so until that is approved
// the Delegated lists are empty and recording a delegation is unavailable. Nothing existing is reclassified.
//
// In progress ('doing') is an older stored status with no menu option. Those tasks are unfinished and not
// waiting, so they are listed under To Do, keep their "In progress" badge, and are never rewritten: only an
// explicit choice in the task details changes their status.
//
// Each screen applies these to its own set: Today to what needs me today, Projects to every task I can read,
// My tasks to my own work (src/lib/today.js myTaskLists). They only ever see tasks the person may read.

export const TASK_CATEGORIES = { todo: 'To Do', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };
export const CATEGORY_KEYS = Object.keys(TASK_CATEGORIES);
export const DEFAULT_CATEGORY = 'todo';

/** The name of the outside person a task is delegated to, or '' (no task has one until the schema change). */
export const delegatedToOf = (task) => (typeof task?.delegatedTo === 'string' ? task.delegatedTo.trim() : '');

/** Delegated to someone outside Many Hands: a waiting task with the outside person's name recorded. */
export const isExternallyDelegated = (task) => task?.status === 'waiting' && Boolean(delegatedToOf(task));

/** The one category a task is in. */
export function categoryOf(task) {
  if (task?.status === 'done') return 'done';
  if (task?.status === 'waiting') return isExternallyDelegated(task) ? 'delegated' : 'waiting';
  return 'todo'; // To do and In progress (and anything unrecognized, so nothing is ever hidden)
}

/**
 * How Include done works on each category, so the checkbox never contradicts the list:
 * - To Do: the person's choice. Ticked adds finished tasks after the unfinished ones (the earlier meaning).
 * - Waiting and Delegated: never include finished tasks (a finished task isn't waiting). Shown unticked, fixed.
 * - Done: always finished tasks only. Shown ticked and fixed, so Done is never empty because the box was off.
 * The person's own choice is kept and comes back on To Do.
 * @returns {{ applies: boolean, effective: boolean, note: string }}
 */
export function includeDoneState(category, includeDone) {
  if (category === 'done') return { applies: false, effective: true, note: 'Done always lists finished tasks' };
  if (category === 'waiting' || category === 'delegated') {
    return { applies: false, effective: false, note: `${TASK_CATEGORIES[category]} lists only unfinished tasks` };
  }
  return { applies: true, effective: Boolean(includeDone), note: '' };
}

/** Which categories Include done can be changed on. */
export const INCLUDE_DONE_CATEGORIES = CATEGORY_KEYS.filter((c) => includeDoneState(c, false).applies);

/** Is this task in the category? includeDone is the person's checkbox, applied through includeDoneState. */
export function inCategory(task, category, { includeDone = false } = {}) {
  if (!CATEGORY_KEYS.includes(category)) return false;
  const own = categoryOf(task);
  if (own === category) return true;
  return category === 'todo' && own === 'done' && includeDoneState(category, includeDone).effective;
}

/** The tasks in one category, in their given order. */
export const filterByCategory = (tasks, category, opts) => tasks.filter((t) => inCategory(t, category, opts));

/**
 * What tapping To Do, Waiting or Done in the task details writes: the status, or null for no change.
 * To Do on a To do or In progress task changes nothing (In progress is never silently rewritten).
 * Delegated is handled separately: it needs the outside person's name (see isExternallyDelegated).
 */
export function statusForCategory(task, category) {
  if (category === 'todo') return categoryOf(task) === 'todo' ? null : 'todo';
  // A delegated task is already status Waiting; turning it back into plain Waiting means clearing the outside
  // person's name, which belongs with the schema change.
  if (category === 'waiting') return task.status === 'waiting' ? null : 'waiting';
  if (category === 'done') return task.status === 'done' ? null : 'done';
  return null;
}
