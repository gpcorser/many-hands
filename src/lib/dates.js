// Due dates are calendar days stored as 'YYYY-MM-DD', so they never shift with time zones.

const pad = (n) => String(n).padStart(2, '0');

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const todayISO = (now = new Date()) => toISODate(now);

// new Date('2026-11-15') would be midnight UTC, which is the day before in the Americas.
export function parseLocal(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Works for tasks and projects: a done task or an archived project is never overdue.
const FINISHED = new Set(['done', 'resolved', 'archived']);

export function isOverdue(item, now = new Date()) {
  return Boolean(item.dueDate) && item.dueDate < todayISO(now) && !FINISHED.has(item.status);
}

export function formatDue(iso, now = new Date()) {
  const date = parseLocal(iso);
  const today = parseLocal(todayISO(now));
  const days = Math.round((date - today) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  const options = { weekday: 'short', month: 'short', day: 'numeric' };
  if (date.getFullYear() !== today.getFullYear()) options.year = 'numeric';
  return date.toLocaleDateString([], options);
}

// Dated tasks first, soonest first. Undated tasks keep their order, since Array.sort is stable.
export function bySoonestDue(a, b) {
  if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;
  return 0;
}

export const isISODate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
export const isMonthKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);

// Month keys are 'YYYY-MM'. Date handles month and year rollover.
export function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number);
  return toISODate(new Date(y, m - 1 + delta, 1)).slice(0, 7);
}

// Every day shown on a month calendar: whole weeks, Sunday to Saturday.
export function monthDays(key) {
  const [y, m] = key.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0);
  const start = new Date(y, m - 1, 1 - first.getDay());
  const end = new Date(y, m - 1, last.getDate() + (6 - last.getDay()));
  const days = [];
  for (let d = start; d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    days.push(toISODate(d));
  }
  return days;
}
