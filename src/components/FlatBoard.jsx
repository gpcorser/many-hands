// Tight display: the Organization → Project → Task board as one flat, airport-board-style list.
// One compact row per task (Org | Proj | Task | Person | Status), no triangles. Tapping a row opens the
// task. The order and counts are the board's own (src/lib/board.js flatRows), so nothing is re-sorted or
// dropped; long lists render in pages of FLAT_PAGE rows with a "Show more" button that says how many remain.
// Full organization and project names stay available: screen readers get the full organization name, the
// truncated project name is only clipped visually, and the task's details show both.
// Under 600px the Person column, and under 380px the Status column, step aside (into the row's text for screen readers, and into
// the task's details on screen), so Org, Proj and Task stay readable without horizontal scrolling.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FLAT_PAGE, ariaSort, flatRows, nextSort, plural } from '../lib/board.js';
import { useData } from '../lib/data.jsx';
import { canEditIn } from '../lib/permissions.js';
import { TaskLink } from './cards.jsx';
import { StatusBadge } from './ui.jsx';
import { OrgRowActions, ProjectRowActions } from './RowActions.jsx';

/**
 * Tight display keeps creation with its parent: in organizations where this person can create, a slim
 * organization line (with + Project) and a line per project (with + Task, even when it has no task to show)
 * come before that project's rows. Organizations where they only view stay a plain flat list.
 */
function withParents(board, rows, mayCreate) {
  const out = [];
  let lastOrg = null;
  let lastProject = null;
  const byProject = new Map();
  rows.forEach((r) => {
    const id = r.item.project.id;
    if (!byProject.has(id)) byProject.set(id, []);
    byProject.get(id).push(r);
  });
  for (const group of board.groups) {
    const create = mayCreate(group.org.id);
    for (const item of group.projects) {
      const own = byProject.get(item.project.id) || [];
      if (!create && !own.length) continue;
      if (create && lastOrg !== group.org.id) { out.push({ kind: 'org', key: `go:${group.org.id}`, group }); lastOrg = group.org.id; }
      if (create && lastProject !== item.project.id) { out.push({ kind: 'project', key: `gp:${item.project.id}`, group, item }); lastProject = item.project.id; }
      out.push(...own.filter((r) => !(create && r.kind === 'empty')));
    }
    if (create && !group.projects.length) out.push({ kind: 'org', key: `go:${group.org.id}`, group });
  }
  return out;
}

const COLUMNS = [
  { key: 'org', label: 'Org', name: 'organization', cls: 'c-org' },
  { key: 'project', label: 'Proj', name: 'project', cls: 'c-proj' },
  { key: 'task', label: 'Task', name: 'task', cls: 'c-task' },
  { key: 'person', label: 'Member', name: 'member', cls: 'c-who' },
  { key: 'status', label: 'Status', name: 'status', cls: 'c-status' },
];

function HeadCell({ col, sort, setSort }) {
  if (!setSort) return <span role="columnheader" className={`flat-th ${col.cls}`}>{col.label}</span>;
  const on = sort.key === col.key;
  return (
    <span role="columnheader" className={`flat-th ${col.cls}`} aria-sort={ariaSort(sort, col.key)}>
      <button type="button" className={`sort-btn${on ? ' is-on' : ''}`} onClick={() => setSort(nextSort(sort, col.key))}
        aria-label={`${col.label === 'Proj' ? 'Project' : col.label === 'Org' ? 'Organization' : col.label}. ${on ? `Sorted ${sort.dir === 'asc' ? 'ascending' : 'descending'}. Activate to reverse.` : `Sort by ${col.name}.`}`}>
        {col.label}{on && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
      </button>
    </span>
  );
}

function OrgCell({ r }) {
  return (
    <span role="cell" className="flat-td c-org ent-org">
      <span aria-hidden="true" className="flat-clip">{r.org}</span>
      <span className="sr-only">{r.group.full}</span>
    </span>
  );
}

/**
 * @param {{ board, label, withEmpty?, sort?, setSort?, extra?(row), emptyText?, resetKey? }} props
 * setSort makes the column headings sort buttons (Projects); Today and My tasks keep their urgency order.
 * resetKey: when it changes (a new search or filter), the list starts again at the first page.
 */
export default function FlatBoard({ board, label, withEmpty = false, sort, setSort, extra, emptyText = 'No tasks', resetKey = '' }) {
  const { can } = useData();
  const rows = withParents(board, flatRows(board, { withEmpty }), (orgId) => canEditIn(can, orgId));
  const [limit, setLimit] = useState(FLAT_PAGE);
  useEffect(() => setLimit(FLAT_PAGE), [resetKey]);
  const shown = rows.slice(0, limit);
  const rest = rows.length - shown.length;
  return (
    <>
      <div role="table" className="flat" aria-label={label} aria-rowcount={rows.length + 1}>
        <div role="rowgroup">
          <div role="row" className="flat-row flat-head">
            {COLUMNS.map((c) => <HeadCell key={c.key} col={c} sort={sort} setSort={setSort} />)}
          </div>
        </div>
        <div role="rowgroup">
          {shown.map((r) => (r.kind === 'org' ? (
            <div role="row" key={r.key} className="flat-row flat-group flat-group-org">
              <span role="cell" aria-colspan={5} className="flat-td flat-group-cell">
                <span className="ent-org flat-group-name">{r.group.full}</span>
                <OrgRowActions org={r.group.org} />
              </span>
            </div>
          ) : r.kind === 'project' ? (
            <div role="row" key={r.key} className="flat-row flat-group flat-group-project">
              <span role="cell" aria-colspan={5} className="flat-td flat-group-cell">
                <Link to={`/projects/${r.item.project.id}`} className="ent-project flat-group-name">{r.item.name}</Link>
                {!r.item.tasks.length && <span className="muted-sm">{emptyText}</span>}
                <ProjectRowActions project={r.item.project} />
              </span>
            </div>
          ) : r.kind === 'empty' ? (
            <div role="row" key={r.key} className="flat-row is-empty">
              <OrgCell r={r} />
              <span role="cell" className="flat-td c-proj">
                <Link to={`/projects/${r.item.project.id}`} className="stretched ent-project flat-clip">{r.proj}</Link>
              </span>
              <span role="cell" className="flat-td c-task muted-sm">{emptyText}{r.item.archived && ' · archived'}</span>
              <span role="cell" className="flat-td c-who" />
              <span role="cell" className="flat-td c-status" />
            </div>
          ) : (
            <div role="row" key={r.key} className={`flat-row${r.row.statusKey === 'done' ? ' is-done' : ''}`}>
              <OrgCell r={r} />
              <span role="cell" className="flat-td c-proj ent-project"><span className="flat-clip">{r.proj}</span></span>
              <span role="cell" className="flat-td c-task">
                <TaskLink task={r.row.task} className="stretched flat-title">{r.row.title}</TaskLink>
                {extra?.(r.row)}
                <span className="flat-sr-who">, {r.row.person}</span><span className="flat-sr-status">, {r.row.statusLabel}</span>
              </span>
              <span role="cell" className={`flat-td c-who${r.row.task.assigneeId ? '' : ' muted'}`}><span className="flat-clip">{r.row.person}</span></span>
              <span role="cell" className="flat-td c-status"><StatusBadge status={r.row.statusKey} /></span>
            </div>
          )))}
        </div>
      </div>
      {rest > 0 && (
        <button type="button" className="tool-btn flat-more" onClick={() => setLimit((n) => n + FLAT_PAGE)}>
          Show {Math.min(rest, FLAT_PAGE)} more ({plural(rest, 'row')} not shown yet)
        </button>
      )}
    </>
  );
}
