// Pure selectors for the daily screens. They only ever see tasks the signed-in person is allowed to
// read (the data layer loads nothing else), so they can't leak anything the rules would hide.
// Reading is organization-wide, so the personal lists below filter by assignee.
import { todayISO } from './dates.js';
import { PRIORITY_RANK, priorityOf } from './model.js';

const notDone = (t) => t.status !== 'done';

const millis = (ts) => ts?.toMillis?.() ?? 0;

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

// My Tasks: everything I'm responsible for, open first.
export function myTasks(tasks, uid, { includeDone = false } = {}) {
  const mine = tasks.filter((t) => t.assigneeId === uid && (includeDone || notDone(t)));
  return mine.sort((a, b) => (a.status === 'done') - (b.status === 'done') || byPriorityThenDue(a, b));
}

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
