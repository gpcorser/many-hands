// The Organization → Project → Task tree shared by Projects, Today and My tasks.
// Pure JavaScript (no React, no Firebase) so the grouping, search, sorting and expansion are unit-tested.
// It only ever receives records the signed-in person may read, so it cannot widen access.
import { orgCompactName, orgFullName } from './model.js';
import { TASK_CATEGORIES, categoryOf } from './categories.js';

/** The heading of the column that holds the organization / project / task hierarchy (Today, My tasks, All Tasks). */
export const HIERARCHY_HEADING = 'Org > Proj > Tasks';

// label: desktop/full name. short: phone chip. Each key sorts one level of the tree and never moves a
// task out of its project or a project out of its organization.
export const BOARD_COLUMNS = [
  { key: 'org', label: 'Organization', short: 'Org', level: 'org' },
  { key: 'project', label: 'Project', short: 'Proj', level: 'project' },
  // The task column holds the whole Organization > Project > Task hierarchy, whatever is expanded.
  { key: 'task', label: HIERARCHY_HEADING, short: 'Task', level: 'task' },
  { key: 'person', label: 'Member', short: 'Who', level: 'task' },
  { key: 'status', label: 'Status', short: 'Status', level: 'task' },
  { key: 'due', label: 'Due', short: 'Due', level: 'task' },
];
export const DEFAULT_SORT = { key: 'project', dir: 'asc' };
export const UNASSIGNED = 'Unassigned';

// Sorting by status follows the menu: To Do, Waiting, Delegated, Done.
const STATUS_ORDER = { todo: 0, waiting: 1, delegated: 2, done: 3 };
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
        statusKey: categoryOf(task),
        statusLabel: TASK_CATEGORIES[categoryOf(task)],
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

/**
 * Today and My tasks: the given (already filtered) tasks under their projects and organizations, in the
 * given order. A project is listed only if it holds one of these tasks, and an organization only if it holds
 * such a project: no empty rows, in normal and Tight display alike. All Tasks lists empty ones.
 */
export const focusedBoard = ({ orgs, projects, tasks, personName }) => buildBoard({
  orgs, projects, tasks, personName, includeDone: true, includeArchived: true, onlyWithTasks: true, sort: { key: 'none' },
});

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 projects · 3 tasks" for an organization row. */
export function groupSummary(group) {
  return `${plural(group.projectCount, 'project')} · ${plural(group.taskCount, 'task')}`;
}
/** "3 tasks" / "No tasks" for a project row. */
export const projectSummary = (p) => (p.taskCount ? plural(p.taskCount, 'task') : 'No tasks');

// ---- expansion ----------------------------------------------------------------------------------
// One model for all three task screens, with three levels: organizations, projects, tasks.
//   Fully collapsed:  organization rows only.
//   First level:      organization and project rows, tasks hidden.
//   All expanded:     every organization and project open, so every task shows. Every screen starts here.
// A view keeps a default for each level plus the exceptions, so an organization or project whose data
// arrives later (tasks load per organization) follows the level the person chose instead of popping
// open or staying shut:
//   orgsClosed false: organizations are open unless listed in closedOrgs.
//   orgsClosed true:  organizations are closed unless listed in openOrgs.
//   projectsOpen false: projects are closed unless listed in openProjects.
//   projectsOpen true:  projects are open unless listed in closedProjects.
// Data updates never rewrite a view.

const view = (orgsClosed, projectsOpen = false) => ({
  orgsClosed, closedOrgs: new Set(), openOrgs: new Set(), projectsOpen, openProjects: new Set(), closedProjects: new Set(),
});

/** Fully collapsed: organization rows only. */
export const collapsedView = () => view(true);

/** First level: organization and project rows, tasks hidden. */
export const firstLevelView = () => view(false);

/** The view before this release called "entry view" (organizations open, projects closed): the first level. */
export const entryView = firstLevelView;

/**
 * Expand all: every organization and project open, so every task shows, including ones that load later.
 * (The board argument is accepted for older callers and not needed.)
 */
// eslint-disable-next-line no-unused-vars
export const expandedView = (board) => view(false, true);

/** What Today, My tasks and All Tasks show when a visit starts: everything expanded. */
export const initialView = () => expandedView();

/** Toggle one organization or project, returning a new state. */
export function toggled(current, kind, id) {
  const field = kind !== 'org'
    ? (current.projectsOpen ? 'closedProjects' : 'openProjects')
    : current.orgsClosed ? 'openOrgs' : 'closedOrgs';
  const next = new Set(current[field] || []);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return { ...current, [field]: next };
}

const orgOpenIn = (v, id) => (v.orgsClosed ? Boolean(v.openOrgs?.has(id)) : !v.closedOrgs?.has(id));
const projectOpenIn = (v, id) => (v.projectsOpen ? !v.closedProjects?.has(id) : Boolean(v.openProjects?.has(id)));

/**
 * Is this organization or project open? While searching, every match is shown with its organization and
 * project open, except the ones closed during this search (searchClosed). The view itself is untouched,
 * so clearing the search brings it back.
 */
export function openChecker({ view: v, searching = false, searchClosed = new Set() }) {
  if (searching) return (kind, id) => !searchClosed.has(`${kind}:${id}`);
  return (kind, id) => (kind === 'org' ? orgOpenIn(v, id) : projectOpenIn(v, id));
}

/**
 * How open the tree on screen is, for the single three-step button. Only rows that can open count: an
 * organization with projects, and a project with tasks (task rows, empty projects and organizations showing
 * a notice are leaves). A project inside a closed organization counts as closed, because it isn't visible.
 * Pass the same isOpen the tree uses, so manual triangle changes, filters and search are all reflected.
 *   'collapsed': no project open and not every organization open  -> Expand One Level
 *   'partial':   every organization open, or some project open     -> Expand All
 *   'expanded':  everything that can open is open                  -> Collapse All
 *   'none':      nothing can open (the button is hidden)
 */
export function treeExpansion(board, isOpen) {
  let total = 0;
  let open = 0;
  let orgs = 0;
  let orgsOpen = 0;
  let projectsOpen = 0;
  for (const group of board.groups) {
    if (!group.projects.length) continue;
    total += 1;
    orgs += 1;
    const orgOpen = isOpen('org', group.org.id);
    if (orgOpen) { open += 1; orgsOpen += 1; }
    for (const item of group.projects) {
      if (!item.tasks.length) continue;
      total += 1;
      if (orgOpen && isOpen('project', item.project.id)) { open += 1; projectsOpen += 1; }
    }
  }
  if (!total) return 'none';
  if (open === total) return 'expanded';
  if (projectsOpen || orgsOpen === orgs) return 'partial';
  return 'collapsed';
}

/** The button shows the next action: one level, then everything, then back to fully collapsed. */
export const EXPAND_LABEL = { collapsed: 'Expand One Level', partial: 'Expand All', expanded: 'Collapse All' };
/** What the button does from each state: 'first' (first level), 'all' (expand all) or 'collapse'. */
export const EXPAND_ACTION = { collapsed: 'first', partial: 'all', expanded: 'collapse' };

/** The view each action leads to (outside a search). */
export function viewFor(action, board) {
  if (action === 'first') return firstLevelView();
  if (action === 'all') return expandedView(board);
  return collapsedView();
}

/** People's simpler rule: Collapse only when every group is open, otherwise Expand (null = no groups). */
export const peopleExpansion = (groupIds, isOpen) => (!groupIds.length ? null : groupIds.every(isOpen) ? 'Collapse' : 'Expand');

/** Keys for searchClosed: closing every level during a search (organizations and projects). */
export const allClosedDuringSearch = (board) => new Set(board.groups.flatMap((g) => [`org:${g.org.id}`, ...g.projects.map((p) => `project:${p.project.id}`)]));
/** Keys for searchClosed at the first level during a search: organizations open, projects closed. */
export const firstLevelDuringSearch = (board) => new Set(board.groups.flatMap((g) => g.projects.map((p) => `project:${p.project.id}`)));

/** The searchClosed set each action leads to during a search. */
export function searchClosedFor(action, board) {
  if (action === 'first') return firstLevelDuringSearch(board);
  if (action === 'all') return new Set();
  return allClosedDuringSearch(board);
}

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

// ---- remembered views: one visit per screen and per signed-in account ---------------------------------
// Today, My tasks, Projects and People keep their view only for the current visit: entering from the
// navigation starts fresh (fully expanded), while coming back from a detail page restores it.
// In memory only, keyed by screen and uid, so one account never sees another's.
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
