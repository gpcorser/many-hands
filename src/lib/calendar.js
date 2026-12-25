// Calendar ownership, pure JavaScript so it is unit-tested. "Mine" uses the same rule as My tasks: a task
// assigned to the signed-in account. Projects are never assigned to a member, so they are never "mine".
// Filtering only narrows what the app has already loaded for this account; it never widens access.

/** The calendar's filter choices, in display order. */
export const CALENDAR_WHO = { mine: 'Mine only', all: 'All' };

/** The filter from the address (?who=mine); anything else means All. */
export const calendarWho = (value) => (value === 'mine' ? 'mine' : 'all');

/** Is this calendar entry the signed-in member's own? */
export const isMineEntry = (entry, uid) => entry?.kind !== 'project' && Boolean(uid) && entry?.item?.assigneeId === uid;

/** Entries for one filter: 'mine' keeps only the member's own, 'all' keeps everything given. */
export const filterEntries = (entries, who, uid) => (who === 'mine' ? entries.filter((e) => isMineEntry(e, uid)) : entries);
