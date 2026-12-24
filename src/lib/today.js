// Pure selectors for the daily screens. They only ever see tasks the signed-in person is allowed to
// read (the data layer loads nothing else), so they can't leak anything the rules would hide.
// Reading is organization-wide, so the personal lists below filter by assignee.
import { todayISO } from './dates.js';
import { PRIORITY_RANK, priorityOf } from './model.js';
import { INCLUDE_DONE_CATEGORIES, isDelegatedBy } from './categories.js';

const notDone = (t) => t.status !== 'done';

const millis = (ts) => ts?.toMillis?.() ?? 0;
// The local calendar day of a Firestore timestamp ('' when there isn't one yet).
const localDay = (ts) => {
  const d = ts?.toDate?.();
  return d ? todayISO(d) : '';
};

// High priority first, then soonest due (undated last), then oldest.
export function byPriorityThenDue(a, b) {
  const p = PRIORITY_RANK[priorityOf(a)] - PRIORITY_RANK[priorityOf(b)];
  if (p) return p;
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.dueDate && !b.dueDate) return -1;
  if (!a.dueDate && b.dueDate) return 1;
  return millis(a.createdAt) - millis(b.createdAt);
}

// Someone is "following up" on a task they handed out or created for someone else.
export const isFollowUpFor = (uid) => (t) =>
  t.assigneeId === uid || t.assignedBy === uid || (t.createdBy === uid && t.assigneeId !== uid);

/**
 * The Today screen: only what needs me today. My overdue tasks, my tasks due today, and follow-ups I
 * asked for that are due (today or missed). No backlog, no unassigned project tasks.
 * @returns {{ overdue, dueToday, followUps }} Each task appears in at most one list.
 */
export function todayBuckets(tasks, uid, { now = new Date() } = {}) {
  const today = todayISO(now);
  const mine = tasks.filter((t) => t.assigneeId === uid && notDone(t));
  const overdue = mine.filter((t) => t.dueDate && t.dueDate < today).sort(byPriorityThenDue);
  const dueToday = mine.filter((t) => t.dueDate === today).sort(byPriorityThenDue);
  const used = new Set([...overdue, ...dueToday].map((t) => t.id));
  const followUps = tasks
    .filter((t) => notDone(t) && !used.has(t.id) && t.followUpDate && t.followUpDate <= today && isFollowUpFor(uid)(t))
    .sort((a, b) => (a.followUpDate < b.followUpDate ? -1 : a.followUpDate > b.followUpDate ? 1 : byPriorityThenDue(a, b)));
  return { overdue, dueToday, followUps };
}

/**
 * Today as one list: every task that needs me today, once, with all the reasons that apply
 * ('overdue', 'due' = due today, 'followup' = a follow-up of mine that has come up). Same eligibility as
 * todayBuckets: no backlog, nothing unassigned unless it's a follow-up of mine.
 * Ordered by urgency: overdue first, then due today, then follow-ups only; priority within each.
 *
 * includeDone also lists finished tasks that meet the same date criteria, but not the whole history:
 * a finished task counts when the matching date is today, or when the date had passed and the task was
 * last changed today (in practice: finished today). Finished tasks follow the unfinished ones.
 * @returns {Array<{ task, reasons: string[] }>}
 */
export function todayItems(tasks, uid, { now = new Date(), includeDone = false } = {}) {
  const today = todayISO(now);
  const rank = (r) => (r.includes('overdue') ? 0 : r.includes('due') ? 1 : 2);
  const out = [];
  for (const t of tasks) {
    const done = !notDone(t);
    if (done && !includeDone) continue;
    // A finished task with a date in the past is only "today's" if it was finished (last changed) today.
    const recent = !done || localDay(t.updatedAt) === today;
    const reasons = [];
    if (t.assigneeId === uid && t.dueDate && t.dueDate < today && recent) reasons.push('overdue');
    if (t.assigneeId === uid && t.dueDate === today) reasons.push('due');
    if (t.followUpDate && isFollowUpFor(uid)(t) && (t.followUpDate === today || (t.followUpDate < today && recent))) reasons.push('followup');
    if (reasons.length) out.push({ task: t, reasons });
  }
  return out.sort((a, b) => (a.task.status === 'done') - (b.task.status === 'done')
    || rank(a.reasons) - rank(b.reasons) || byPriorityThenDue(a.task, b.task));
}

// My Tasks: everything I'm responsible for, open first.
export function myTasks(tasks, uid, { includeDone = false } = {}) {
  const mine = tasks.filter((t) => t.assigneeId === uid && (includeDone || notDone(t)));
  return mine.sort((a, b) => (a.status === 'done') - (b.status === 'done') || byPriorityThenDue(a, b));
}

/**
 * The four My tasks tabs. Open: my unfinished tasks. Waiting: tasks with status Waiting that I hold or
 * follow up on. Delegated: unfinished tasks I assigned to someone else. Done: my finished tasks, newest first.
 * includeDone adds finished tasks to Open (mine) and Delegated (assigned by me to someone else), after
 * the unfinished ones. Waiting and Done never change.
 */
export function myTaskLists(tasks, uid, { includeDone = false } = {}) {
  const all = myTasks(tasks, uid, { includeDone: true });
  const delegatedAll = tasks.filter(isDelegatedBy(uid));
  const doneLast = (a, b) => (a.status === 'done') - (b.status === 'done') || byPriorityThenDue(a, b);
  return {
    open: all.filter((t) => includeDone || t.status !== 'done'),
    waiting: tasks.filter((t) => t.status === 'waiting' && isFollowUpFor(uid)(t)).sort(byPriorityThenDue),
    delegated: delegatedAll.filter((t) => includeDone || t.status !== 'done').sort(doneLast),
    done: all.filter((t) => t.status === 'done').reverse(),
  };
}

/** Which My tasks tabs Include done applies to (the same rule on every screen: src/lib/categories.js). */
export const INCLUDE_DONE_TABS = INCLUDE_DONE_CATEGORIES;

/**
 * The person view: how my work and theirs connect, using only tasks I can already read.
 */
export function personView(tasks, me, them, { recentLimit = 5 } = {}) {
  const open = tasks.filter(notDone);
  const assignedToThem = open.filter((t) => t.assigneeId === them).sort(byPriorityThenDue);
  const iAssignedThem = open.filter((t) => t.assigneeId === them && t.assignedBy === me && me !== them).sort(byPriorityThenDue);
  const theyAssignedMe = open.filter((t) => t.assigneeId === me && t.assignedBy === them && me !== them).sort(byPriorityThenDue);
  const waiting = open.filter((t) => t.status === 'waiting'
    && (t.assigneeId === them || (t.assigneeId === me && t.assignedBy === them))).sort(byPriorityThenDue);
  const recent = tasks
    .filter((t) => t.assigneeId === them || t.createdBy === them || t.assignedBy === them)
    .sort((a, b) => millis(b.updatedAt || b.createdAt) - millis(a.updatedAt || a.createdAt))
    .slice(0, recentLimit);
  return { assignedToThem, iAssignedThem, theyAssignedMe, waiting, recent };
}
