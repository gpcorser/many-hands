// The Projects board: every organization I belong to, its projects, and one row per task.
// Pure JavaScript (no React, no Firebase) so the grouping, search and sorting are unit-tested.
// It only ever receives records the signed-in person may read, so it cannot widen access.
import { TASK_STATUS, orgCompactName, orgFullName } from './model.js';

// label: desktop heading. short: phone heading. Org is a grouping column; the others sort within a group.
export const BOARD_COLUMNS = [
  { key: 'org', label: 'Org', short: 'Org' },
  { key: 'project', label: 'Project', short: 'Proj' },
  { key: 'task', label: 'Task', short: 'Task' },
  { key: 'person', label: 'Person', short: 'Who' },
  { key: 'status', label: 'Status', short: 'Status' },
];
export const DEFAULT_SORT = { key: 'project', dir: 'asc' };
export const UNASSIGNED = 'Unassigned';

const STATUS_ORDER = { todo: 0, doing: 1, waiting: 2, done: 3 };
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const cmp = (a, b) => collator.compare(a || '', b || '');

/** Next sort after clicking a column heading: the same column flips direction, a new one starts ascending. */
export function nextSort(current, key) {
  if (current?.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: 'asc' };
}

/** aria-sort value for a column heading. */
export const ariaSort = (sort, key) => (sort.key !== key ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending');

function rowCompare(key) {
  // Rows for a project with no tasks have no task, person or status: they always go after task rows
  // when sorting by those, in either direction, so the direction flip never mixes them in.
  const byProjectThenTask = (a, b) => cmp(a.projectName, b.projectName) || (a.task ? 0 : 1) - (b.task ? 0 : 1)
    || cmp(a.taskTitle, b.taskTitle) || cmp(a.project.id, b.project.id) || cmp(a.task?.id, b.task?.id);
  switch (key) {
    case 'task':
      return (a, b, dir) => (a.task ? 0 : 1) - (b.task ? 0 : 1) || dir * cmp(a.taskTitle, b.taskTitle) || byProjectThenTask(a, b);
    case 'person':
      return (a, b, dir) => (a.task ? 0 : 1) - (b.task ? 0 : 1) || dir * cmp(a.person, b.person) || byProjectThenTask(a, b);
    case 'status':
      return (a, b, dir) => (a.task ? 0 : 1) - (b.task ? 0 : 1)
        || dir * ((STATUS_ORDER[a.statusKey] ?? 9) - (STATUS_ORDER[b.statusKey] ?? 9)) || byProjectThenTask(a, b);
    case 'project':
      return (a, b, dir) => dir * cmp(a.projectName, b.projectName) || (a.task ? 0 : 1) - (b.task ? 0 : 1)
        || cmp(a.taskTitle, b.taskTitle) || cmp(a.task?.id, b.task?.id);
    default:
      return (a, b) => byProjectThenTask(a, b);
  }
}

/**
 * @param {object} p
 * @param {Array} p.orgs          organizations I belong to ({ id, name, kind, shortLabel? })
 * @param {Array} p.projects      projects I can read ({ id, orgId, name, status })
 * @param {Array} p.tasks         tasks I can read ({ id, projectId, title, status, assigneeId })
 * @param {Function} p.personName uid -> display name
 * @param {boolean} [p.includeDone]  also show done tasks and archived projects
 * @param {string} [p.query]      search text
 * @param {{key, dir}} [p.sort]
 * @returns {{ groups: Array<{ org, compact, full, projectCount, taskCount, rows }>, projectCount, taskCount }}
 */
export function buildBoard({ orgs, projects, tasks, personName, includeDone = false, query = '', sort = DEFAULT_SORT }) {
  const q = query.trim().toLowerCase();
  const has = (text) => Boolean(q) && String(text || '').toLowerCase().includes(q);
  const dir = sort.dir === 'desc' ? -1 : 1;
  const compare = rowCompare(sort.key);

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
    const rows = [];
    let projectCount = 0;
    for (const project of projects) {
      if (project.orgId !== org.id) continue;
      if (!includeDone && project.status === 'archived') continue;
      const projectMatch = orgMatch || has(project.name);
      const toRow = (task) => {
        const person = task ? (task.assigneeId ? personName(task.assigneeId) : UNASSIGNED) : '';
        return {
          key: task ? `t:${task.id}` : `p:${project.id}`,
          org,
          orgCompact: compact,
          project,
          projectName: project.name,
          task: task || null,
          taskTitle: task?.title || '',
          person,
          statusKey: task?.status || null,
          statusLabel: task ? TASK_STATUS[task.status] || task.status : '',
        };
      };
      const all = tasksByProject.get(project.id) || [];
      const shown = projectMatch ? all : all.filter((t) => has(t.title) || (has(t.assigneeId ? personName(t.assigneeId) : UNASSIGNED)));
      if (shown.length) rows.push(...shown.map(toRow));
      // A project with nothing to show still gets one row, so it stays discoverable.
      else if (projectMatch) rows.push(toRow(null));
      else continue;
      projectCount += 1;
    }
    if (q && !orgMatch && !rows.length) continue;
    rows.sort((a, b) => compare(a, b, dir));
    groups.push({ org, compact, full, projectCount, taskCount: rows.filter((r) => r.task).length, rows });
  }

  const orgDir = sort.key === 'org' ? dir : 1;
  groups.sort((a, b) => orgDir * (cmp(a.compact, b.compact) || cmp(a.full, b.full)) || cmp(a.org.id, b.org.id));

  return {
    groups,
    projectCount: groups.reduce((n, g) => n + g.projectCount, 0),
    taskCount: groups.reduce((n, g) => n + g.taskCount, 0),
  };
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 projects · 7 active tasks" */
export function groupSummary(group, includeDone) {
  return `${plural(group.projectCount, 'project')} · ${plural(group.taskCount, includeDone ? 'task' : 'active task')}`;
}

// ---- remembered expand/collapse, per signed-in person, on this device ----
const COLLAPSED_KEY = 'mh-board-collapsed';
export function loadCollapsed(uid, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(`${COLLAPSED_KEY}:${uid}`);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
export function saveCollapsed(uid, collapsed, storage = globalThis.localStorage) {
  try {
    storage?.setItem(`${COLLAPSED_KEY}:${uid}`, JSON.stringify([...collapsed].sort()));
  } catch {
    // Storage can be blocked; the choice still holds for this visit.
  }
}
