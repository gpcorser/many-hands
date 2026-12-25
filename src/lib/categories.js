// Task categories shared by Today, My tasks, Projects and the task details: To Do | Waiting | Delegated | Done.
// Pure JavaScript (no React, no Firebase), so every screen filters the same way and the tests cover it.
//
// The four are distinct: every task is in exactly one of them.
//   To Do      not started: status To do (and legacy In progress, which no screen or tool offers any more)
//   Waiting    started but delayed by a dependency (mail, an appointment), with no outside person recorded
//   Delegated  waiting on someone OUTSIDE Many Hands whose name is recorded: status Waiting + `delegatedTo`
//   Done       complete, even if the delegation name is kept as a record
//
// Assigning a task to a Many Hands member, or someone taking it, never makes it Delegated: that is only the
// assignee field, and the assignee stays responsible for following up on a delegated task.
//
// Each screen applies these to its own set: Today to what needs me today, Projects and a project's page to
// the tasks I can read there, My tasks to my own work (src/lib/today.js myTaskLists).
// They only ever see tasks the person may read.

export const TASK_CATEGORIES = { todo: 'To Do', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };
export const CATEGORY_KEYS = Object.keys(TASK_CATEGORIES);
export const DEFAULT_CATEGORY = 'todo';

/** The name of the outside person a task is (or, once done, was) delegated to, or ''. */
export const delegatedToOf = (task) => (typeof task?.delegatedTo === 'string' ? task.delegatedTo.trim() : '');

/** Delegated to someone outside Many Hands: a waiting task with the outside person's name recorded. */
export const isExternallyDelegated = (task) => task?.status === 'waiting' && Boolean(delegatedToOf(task));

/** The one category a task is in. */
export function categoryOf(task) {
  if (task?.status === 'done') return 'done';
  if (task?.status === 'waiting') return isExternallyDelegated(task) ? 'delegated' : 'waiting';
  return 'todo'; // To do, legacy In progress, and anything unrecognized, so nothing is ever hidden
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

/** A category for display, with the outside person's name for Delegated: "Delegated to Ace Plumbing". */
export function categoryLabel(category, delegatedTo = '') {
  if (category === 'delegated' && delegatedTo) return `Delegated to ${delegatedTo}`;
  return TASK_CATEGORIES[category] || TASK_CATEGORIES.todo;
}

/**
 * The fields to write for choosing a category in the task details (or through the assistant), or null when
 * the task is already there. Delegated needs the outside person's name.
 * - To Do / Waiting: that status, and the delegation name cleared (it is only kept on Waiting or Done).
 * - Delegated: status Waiting and the name. The Many Hands assignee is untouched.
 * - Done: status Done; a delegation name is kept as a record.
 * Legacy In progress tasks are already To Do, so choosing To Do writes nothing.
 * @returns {{ status: string, delegatedTo?: string|null } | null}
 */
export function patchForCategory(task, category, { delegatedTo = '' } = {}) {
  const had = delegatedToOf(task);
  const clear = 'delegatedTo' in (task || {}) && task.delegatedTo != null ? { delegatedTo: null } : {};
  switch (category) {
    case 'todo': return categoryOf(task) === 'todo' ? null : { status: 'todo', ...clear };
    case 'waiting': return categoryOf(task) === 'waiting' ? null : { status: 'waiting', ...clear };
    case 'done': return task.status === 'done' ? null : { status: 'done' };
    case 'delegated': {
      const name = String(delegatedTo ?? '').trim();
      if (!name) return null;
      return categoryOf(task) === 'delegated' && had === name ? null : { status: 'waiting', delegatedTo: name };
    }
    default: return null;
  }
}

/** What tapping To Do, Waiting or Done writes as a status (null for no change). Delegated isn't a status. */
export const statusForCategory = (task, category) => (category === 'delegated' ? null : patchForCategory(task, category)?.status ?? null);
