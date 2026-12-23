// The Organization → Project → Task tree shared by Projects, Today and My tasks.
// Pure JavaScript (no React, no Firebase) so the grouping, search, sorting and expansion are unit-tested.
// It only ever receives records the signed-in person may read, so it cannot widen access.
import { TASK_STATUS, orgCompactName, orgFullName } from './model.js';

// label: desktop/full name. short: phone chip. Each key sorts one level of the tree and never moves a
// task out of its project or a project out of its organization.
export const BOARD_COLUMNS = [
  { key: 'org', label: 'Organization', short: 'Org', level: 'org' },
  { key: 'project', label: 'Project', short: 'Proj', level: 'project' },
  { key: 'task', label: 'Task', short: 'Task', level: 'task' },
  { key: 'person', label: 'Person', short: 'Who', level: 'task' },
  { key: 'status', label: 'Status', short: 'Status', level: 'task' },
  { key: 'due', label: 'Due', short: 'Due', level: 'task' },
];
export const DEFAULT_SORT = { key: 'project', dir: 'asc' };
export const UNASSIGNED = 'Unassigned';

const STATUS_ORDER = { todo: 0, doing: 1, waiting: 2, done: 3 };
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const cmp = (a, b) => collator.compare(a || '', b || '');

/** Next sort after choosing a column: the same column flips direction, a new one starts ascending. */
export function nextSort(current, key) {
  if (current?.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: 'asc' };
}

/** aria-sort value for a column heading. */
export const ariaSort = (sort, key) => (sort.key !== key ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending');

// Tasks inside one project. Missing values (no due date) always go last, in either direction.
function taskCompare(key, dir) {
  const byTitle = (a, b) => cmp(a.title, b.title) || cmp(a.task.id, b.task.id);
  const last = (a, b) => (a ? 0 : 1) - (b ? 0 : 1);
  switch (key) {
    case 'task': return (a, b) => dir * cmp(a.title, b.title) || cmp(a.task.id, b.task.id);
    case 'person': return (a, b) => dir * cmp(a.person, b.person) || byTitle(a, b);
    case 'status': return (a, b) => dir * ((STATUS_ORDER[a.statusKey] ?? 9) - (STATUS_ORDER[b.statusKey] ?? 9)) || byTitle(a, b);
    case 'due': return (a, b) => last(a.due, b.due) || dir * cmp(a.due, b.due) || byTitle(a, b);
    // 'none': keep the order the tasks were given in (Today and My tasks sort by urgency first).
    case 'none': return () => 0;
    default: return byTitle;
  }
}

/**
 * @param {object} p
 * @param {Array} p.orgs          organizations I belong to ({ id, name, kind, shortLabel? })
 * @param {Array} p.projects      projects I can read ({ id, orgId, name, status })
 * @param {Array} p.tasks         tasks to place ({ id, projectId, title, status, assigneeId, dueDate? })
 * @param {Function} p.personName uid -> display name
 * @param {boolean} [p.includeDone]      also show done tasks (their projects are listed either way)
 * @param {boolean} [p.includeArchived]  also show archived projects (independent of includeDone)
 * @param {boolean} [p.onlyWithTasks]    list only projects and organizations that contain a task
 *                                       (Today and My tasks); Projects lists empty ones too
 * @param {string} [p.query]      search text
 * @param {{key, dir}} [p.sort]   key 'none' keeps the given task order
 * @returns {{ groups: Array<{ org, compact, full, projectCount, taskCount,
 *   projects: Array<{ project, name, archived, taskCount, tasks: Array<{ key, task, title, person, statusKey, statusLabel, due }> }> }>,
 *   projectCount, taskCount }}
 */
export function buildBoard({
  orgs, projects, tasks, personName, includeDone = false, includeArchived = false, onlyWithTasks = false, query = '', sort = DEFAULT_SORT,
}) {
  const q = query.trim().toLowerCase();
  const has = (text) => Boolean(q) && String(text || '').toLowerCase().includes(q);
  const dir = sort.dir === 'desc' ? -1 : 1;
  const compareTasks = taskCompare(sort.key, dir);
  const projectDir = sort.key === 'project' ? dir : 1;
  const orgDir = sort.key === 'org' ? dir : 1;

  const tasksByProject = new Map();
  for (const t of tasks) {
    if (!includeDone && t.status === 'done') continue;
    if (!tasksByProject.has(t.projectId)) tasksByProject.set(t.projectId, []);
    tasksByProject.get(t.projectId).push(t);
  }

  const groups = [];
  for (const org of orgs) {
    const compact = orgCompactName(org);
    const full = orgFullName(org);
    const orgMatch = !q || has(org.name) || has(org.shortLabel) || has(compact);
    const children = [];
    for (const project of projects) {
      if (project.orgId !== org.id) continue;
      if (!includeArchived && project.status === 'archived') continue;
      const projectMatch = orgMatch || has(project.name) || has(project.shortLabel);
      const all = tasksByProject.get(project.id) || [];
      const rows = all.map((task) => ({
        key: `t:${task.id}`,
        task,
        title: task.title || '',
        person: task.assigneeId ? personName(task.assigneeId) : UNASSIGNED,
        statusKey: task.status || null,
        statusLabel: TASK_STATUS[task.status] || task.status || '',
        due: task.dueDate || '',
      }));
      // A matching organization or project shows everything in it; otherwise only matching tasks.
      const shown = projectMatch ? rows : rows.filter((r) => has(r.title) || has(r.person));
      // A project with nothing to show is kept when it matches, so it stays discoverable.
      if (!shown.length && (!projectMatch || onlyWithTasks)) continue;
      shown.sort(compareTasks);
      children.push({ project, name: project.name, archived: project.status === 'archived', taskCount: shown.length, tasks: shown });
    }
    if (!children.length && ((q && !orgMatch) || onlyWithTasks)) continue;
    children.sort((a, b) => projectDir * cmp(a.name, b.name) || cmp(a.project.id, b.project.id));
    groups.push({
      org, compact, full, projects: children,
      projectCount: children.length,
      taskCount: children.reduce((n, p) => n + p.taskCount, 0),
    });
  }
  groups.sort((a, b) => orgDir * (cmp(a.compact, b.compact) || cmp(a.full, b.full)) || cmp(a.org.id, b.org.id));

  return {
    groups,
    projectCount: groups.reduce((n, g) => n + g.projectCount, 0),
    taskCount: groups.reduce((n, g) => n + g.taskCount, 0),
  };
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 projects · 3 tasks" for an organization row. */
export function groupSummary(group) {
  return `${plural(group.projectCount, 'project')} · ${plural(group.taskCount, 'task')}`;
}
/** "3 tasks" / "No tasks" for a project row. */
export const projectSummary = (p) => (p.taskCount ? plural(p.taskCount, 'task') : 'No tasks');

// ---- expansion ----------------------------------------------------------------------------------
// One model for all three task screens: organizations are open unless closed, projects are closed
// unless opened. So the starting view ("entry view") shows organization and project rows with tasks
// hidden, and an organization that appears later starts open like the rest.

/** @returns {{ closedOrgs: Set<string>, openProjects: Set<string> }} organizations and projects rows, tasks hidden */
export const entryView = () => ({ closedOrgs: new Set(), openProjects: new Set() });

/** Expand all: every organization and project in this board open, so every task shows. */
export function expandedView(board) {
  return { closedOrgs: new Set(), openProjects: new Set(board.groups.flatMap((g) => g.projects.map((p) => p.project.id))) };
}

/** Collapse all: only organization rows. */
export function collapsedView(board) {
  return { closedOrgs: new Set(board.groups.map((g) => g.org.id)), openProjects: new Set() };
}

/** Toggle one organization or project, returning a new state. */
export function toggled(view, kind, id) {
  const field = kind === 'org' ? 'closedOrgs' : 'openProjects';
  const next = new Set(view[field]);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return { ...view, [field]: next };
}

/**
 * Is this organization or project open? While searching, every match is shown with its organization and
 * project open, except the ones closed during this search (searchClosed). The view itself is untouched,
 * so clearing the search brings it back.
 */
export function openChecker({ view, searching = false, searchClosed = new Set() }) {
  if (searching) return (kind, id) => !searchClosed.has(`${kind}:${id}`);
  return (kind, id) => (kind === 'org' ? !view.closedOrgs.has(id) : view.openProjects.has(id));
}

/**
 * How open the tree on screen is, for the single Expand / Expand all / Collapse all button.
 * Only rows that can open count: an organization with projects, and a project with tasks (task rows,
 * empty projects and organizations showing a notice are leaves). A project inside a closed organization
 * counts as closed, because it isn't visible. Pass the same isOpen the tree uses, so manual triangle
 * changes, filters and search are all reflected.
 * @returns {'none'|'collapsed'|'partial'|'expanded'} 'none' = nothing can open (hide the button)
 */
export function treeExpansion(board, isOpen) {
  let total = 0;
  let open = 0;
  for (const group of board.groups) {
    if (!group.projects.length) continue;
    total += 1;
    const orgOpen = isOpen('org', group.org.id);
    if (orgOpen) open += 1;
    for (const item of group.projects) {
      if (!item.tasks.length) continue;
      total += 1;
      if (orgOpen && isOpen('project', item.project.id)) open += 1;
    }
  }
  if (!total) return 'none';
  if (!open) return 'collapsed';
  return open === total ? 'expanded' : 'partial';
}

/** The button's label for each state; Expand and Expand all open everything, Collapse all closes everything. */
export const EXPAND_LABEL = { collapsed: 'Expand', partial: 'Expand all', expanded: 'Collapse all' };

/** People's simpler rule: Collapse only when every group is open, otherwise Expand (null = no groups). */
export const peopleExpansion = (groupIds, isOpen) => (!groupIds.length ? null : groupIds.every(isOpen) ? 'Collapse' : 'Expand');

/** Keys for searchClosed: closing every level during a search (organizations and projects). */
export const allClosedDuringSearch = (board) => new Set(board.groups.flatMap((g) => [`org:${g.org.id}`, ...g.projects.map((p) => `project:${p.project.id}`)]));

/**
 * The rows on screen, in order, with their depth: what the person sees for a given open state.
 * @returns {Array<{ level: 0|1|2, kind: 'org'|'project'|'task'|'empty', id: string, open?: boolean, group?, item?, row? }>}
 */
export function visibleRows(board, isOpen) {
  const out = [];
  for (const group of board.groups) {
    const orgOpen = isOpen('org', group.org.id);
    out.push({ level: 0, kind: 'org', id: group.org.id, open: orgOpen, group });
    if (!orgOpen) continue;
    for (const item of group.projects) {
      const projectOpen = isOpen('project', item.project.id);
      out.push({ level: 1, kind: 'project', id: item.project.id, open: projectOpen, group, item });
      if (!projectOpen) continue;
      if (!item.tasks.length) out.push({ level: 2, kind: 'empty', id: `${item.project.id}:empty`, group, item });
      for (const row of item.tasks) out.push({ level: 2, kind: 'task', id: row.task.id, group, item, row });
    }
  }
  return out;
}

// ---- remembered views, per screen and per signed-in account, on this device ----------------------
// Today and My tasks keep their view between visits (localStorage). Each screen has its own keys, and
// every key ends in the account's uid, so one account never reads another's.
export const VIEW_SCOPES = ['today', 'mytasks'];
const keysFor = (scope, uid) => [`mh-${scope}-closed-orgs:${uid}`, `mh-${scope}-open-projects:${uid}`];
const readSet = (storage, key) => {
  try {
    const list = JSON.parse(storage?.getItem(key) || '[]');
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
};
export function loadView(scope, uid, storage = globalThis.localStorage) {
  if (!uid) return entryView();
  const [orgsKey, projectsKey] = keysFor(scope, uid);
  return { closedOrgs: readSet(storage, orgsKey), openProjects: readSet(storage, projectsKey) };
}
export function saveView(scope, uid, view, storage = globalThis.localStorage) {
  if (!uid) return;
  const [orgsKey, projectsKey] = keysFor(scope, uid);
  try {
    storage?.setItem(orgsKey, JSON.stringify([...view.closedOrgs].sort()));
    storage?.setItem(projectsKey, JSON.stringify([...view.openProjects].sort()));
  } catch {
    // Storage can be blocked; the choice still holds for this visit.
  }
}

// Projects and People keep their view only for the current visit: entering from the navigation starts
// fresh, while coming back from a detail page (which unmounts the screen) restores it, scroll included.
// In memory only, keyed by screen and uid.
const visits = new Map();
const visitKey = (scope, uid) => `${scope}:${uid}`;
export const readVisit = (scope, uid) => visits.get(visitKey(scope, uid)) || null;
export function writeVisit(scope, uid, patch) {
  const key = visitKey(scope, uid);
  visits.set(key, { ...(visits.get(key) || {}), ...patch });
}
/** Called by the navigation: the next time this screen mounts (or right now, if it's showing) it starts fresh. */
export function startVisit(scope) {
  for (const key of [...visits.keys()]) if (key.startsWith(`${scope}:`)) visits.delete(key);
  globalThis.dispatchEvent?.(new CustomEvent('mh-visit', { detail: scope }));
}

// ---- Tight display: the same board, flattened ----------------------------------------------------
/** The compact project name for Tight display: the project's short label when it has one, else its name. */
export const projectCompactName = (project) => project?.shortLabel || project?.name || '';

/**
 * One row per task, in the board's order (organizations, then projects, then tasks), so sorting and
 * counts match the tree exactly. withEmpty adds one placeholder row per project without tasks
 * (Projects), so empty projects stay visible. Nothing is dropped.
 * @returns {Array<{ kind: 'task'|'empty', key, group, item, row? , org, proj }>}
 */
export function flatRows(board, { withEmpty = false } = {}) {
  const out = [];
  for (const group of board.groups) {
    for (const item of group.projects) {
      const base = { group, item, org: group.compact, proj: projectCompactName(item.project) };
      if (!item.tasks.length) {
        if (withEmpty) out.push({ ...base, kind: 'empty', key: `e:${item.project.id}` });
        continue;
      }
      for (const row of item.tasks) out.push({ ...base, kind: 'task', key: row.key, row });
    }
  }
  return out;
}

/** How many rows a flat list shows at first, and how many more each "Show more" adds. */
export const FLAT_PAGE = 150;
