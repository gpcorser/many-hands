// The Organization → Project → Task tree used by Projects, Today and My tasks. Organizations are blue,
// projects orange; each triangle is its own button (aria-expanded), and each name opens its details.
// Task rows never repeat their organization or project.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { groupSummary, loadView, plural, projectSummary, saveView } from '../lib/board.js';
import { formatDue, isOverdue } from '../lib/dates.js';
import { TaskLink } from './cards.jsx';
import { Icons, StatusBadge } from './ui.jsx';

const Triangle = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`tri${open ? ' is-open' : ''}`}>
    <path d="M4 2.5l6 4.5-6 4.5z" fill="currentColor" />
  </svg>
);

// The triangle is its own button; the name next to it is a link to the details. Neither does the other's job.
export function TriButton({ open, name, onToggle, controls }) {
  return (
    <button type="button" className="tri-btn" aria-expanded={open} aria-controls={controls} onClick={onToggle}
      aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`}>
      <Triangle open={open} />
    </button>
  );
}

/** An organization's name: a link to its details page (shared organizations), plain text for Personal. */
export function TreeOrgName({ org, children }) {
  const { setCurrentOrgId } = useData();
  if (org.kind !== 'org') return <span className="tree-name ent-org">{children}</span>;
  return <Link to="/org" className="tree-name ent-org" onClick={() => setCurrentOrgId(org.id)}>{children}</Link>;
}

/** Counts for the task screens: tasks only (every listed project has at least one). */
export const taskCountSummary = { org: (g) => plural(g.taskCount, 'task'), project: (p) => plural(p.taskCount, 'task') };
/** Counts for Projects: projects and tasks, and "No tasks" for an empty project. */
export const boardSummary = { org: groupSummary, project: projectSummary };

export function OrgLine({ group, open, onToggle, controls, state = 'ready', summary = boardSummary }) {
  return (
    <>
      <TriButton open={open} name={group.full} onToggle={onToggle} controls={controls} />
      <span className="tree-text">
        <TreeOrgName org={group.org}>{group.full}</TreeOrgName>
        <span className="tree-count">{state === 'ready' ? summary.org(group) : state === 'failed' ? 'Not available' : 'Loading…'}</span>
      </span>
    </>
  );
}

export function ProjectLine({ item, open, onToggle, controls, summary = boardSummary }) {
  return (
    <>
      <TriButton open={open} name={item.name} onToggle={onToggle} controls={controls} />
      <span className="tree-text">
        <Link to={`/projects/${item.project.id}`} className="tree-name ent-project">{item.name}</Link>
        <span className="tree-count">{summary.project(item)}{item.archived && ' · archived'}</span>
      </span>
    </>
  );
}

export function Due({ row }) {
  if (!row.due) return null;
  const late = isOverdue(row.task);
  return <span className={`tree-due${late ? ' is-late' : ''}`}>{late ? 'Overdue · ' : 'Due '}{formatDue(row.due)}</span>;
}

/** The default task row content: title (opens the task), then person · status · due. */
export function TaskRowContent({ row, badges = null, action = null, showDue = true }) {
  return (
    <>
      <span className="tree-task-body">
        <TaskLink task={row.task} className="stretched tree-task-title">{row.title}</TaskLink>
        <span className="tree-task-meta">
          {badges}
          <span className={row.task.assigneeId ? 'tree-who' : 'tree-who muted'}><span className="sr-only">Assigned to: </span>{row.person}</span>
          <StatusBadge status={row.statusKey} />
          {showDue && <Due row={row} />}
        </span>
      </span>
      {action && <span className="tree-task-action">{action}</span>}
    </>
  );
}

/**
 * Nested lists, indented, two lines per task. renderTask(row) fills a task row (TaskRowContent by default).
 * notice(group, state) can replace an organization's projects (loading, error, empty).
 */
export function TreeList({
  board, isOpen, toggle, label, idPrefix = 'tree', stateOf = () => 'ready', notice = null, summary = boardSummary,
  emptyText = 'No tasks', renderTask = (row) => <TaskRowContent row={row} />,
}) {
  return (
    <ul className="tree" aria-label={label}>
      {board.groups.map((g) => {
        const orgOpen = isOpen('org', g.org.id);
        const state = stateOf(g.org.id);
        const orgKids = `${idPrefix}-o-${g.org.id}`;
        const replaced = notice?.(g, state);
        return (
          <li key={g.org.id} className="tree-org-item">
            <div className="tree-row tree-org">
              <OrgLine group={g} open={orgOpen} onToggle={() => toggle('org', g.org.id)} controls={orgKids} state={state} summary={summary} />
            </div>
            <div id={orgKids} hidden={!orgOpen}>
              {replaced || (
                <ul className="tree-projects">
                  {g.projects.map((item) => {
                    const open = isOpen('project', item.project.id);
                    const kids = `${idPrefix}-p-${item.project.id}`;
                    return (
                      <li key={item.project.id} className="tree-project-item">
                        <div className="tree-row tree-project">
                          <ProjectLine item={item} open={open} onToggle={() => toggle('project', item.project.id)} controls={kids} summary={summary} />
                        </div>
                        <ul id={kids} className="tree-tasks" hidden={!open}>
                          {item.tasks.length ? item.tasks.map((r) => (
                            <li key={r.key} className={`tree-row tree-task${r.statusKey === 'done' ? ' is-done' : ''}`}>{renderTask(r)}</li>
                          )) : <li className="tree-empty">{emptyText}</li>}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The controls row above a task list: Expand all / Collapse all (hidden where there's nothing to expand,
 * such as Tight display) plus any filters (Include done, Include archived).
 */
export function TreeTools({ onExpand, onCollapse, hideExpand = false, children }) {
  return (
    <div className="tree-tools">
      {children}
      {!hideExpand && (
        <>
          <button type="button" className="tool-btn" onClick={onExpand}><Icons.expandAll />Expand all</button>
          <button type="button" className="tool-btn" onClick={onCollapse}><Icons.collapseAll />Collapse all</button>
        </>
      )}
    </div>
  );
}

/** A compact filter checkbox for a tools row. disabled + note explains why it doesn't apply here. */
export function ToolCheck({ label, checked, onChange, disabled = false, note = '' }) {
  return (
    <label className={`tool-check${disabled ? ' is-off' : ''}`} title={disabled ? note : undefined}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        aria-describedby={undefined} />
      {label}
      {disabled && note && <span className="sr-only"> ({note})</span>}
    </label>
  );
}
export const IncludeDone = (props) => <ToolCheck label="Include done" {...props} />;

/**
 * The open/closed state of a task screen's tree, remembered per screen and per account on this device
 * (Today and My tasks). Starts at the entry view: organization and project rows, tasks hidden.
 */
export function useSavedView(scope, uid) {
  const [view, setView] = useState(() => loadView(scope, uid));
  useEffect(() => setView(loadView(scope, uid)), [scope, uid]);
  const change = (next) => {
    setView(next);
    saveView(scope, uid, next);
  };
  return [view, change];
}
