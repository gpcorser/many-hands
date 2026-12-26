// The Organization → Project → Task tree used by All Tasks, Today and My tasks. Organizations are blue,
// projects orange; each triangle is its own button (aria-expanded), and each name opens its details.
// Task rows never repeat their organization or project.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { useDisplay } from '../lib/display.jsx';
import { EXPAND_ACTION, EXPAND_LABEL, HIERARCHY_HEADING, groupSummary, plural, projectSummary, readVisit, treeExpansion, writeVisit } from '../lib/board.js';
import { TASK_CATEGORIES, includeDoneState } from '../lib/categories.js';
import { formatDue, isOverdue } from '../lib/dates.js';
import { TaskLink } from './cards.jsx';
import { Icons, Segmented, StatusBadge } from './ui.jsx';
import { OrgRowActions, ProjectRowActions, TaskRowActions } from './RowActions.jsx';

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
/** Counts for All Tasks: projects and tasks, and "No tasks" for an empty project. */
export const boardSummary = { org: groupSummary, project: projectSummary };

/** Tight display shows the optional short label beside the name, as a compact tag (aria-hidden: the name says it). */
function ShortTag({ label }) {
  const { tight } = useDisplay();
  if (!tight || !label) return null;
  return <span className="short-tag" aria-hidden="true">{label}</span>;
}

export function OrgLine({ group, open, onToggle, controls, state = 'ready', summary = boardSummary }) {
  return (
    <>
      <TriButton open={open} name={group.full} onToggle={onToggle} controls={controls} />
      <span className="tree-text">
        <TreeOrgName org={group.org}>{group.full}</TreeOrgName>
        <ShortTag label={group.org.shortLabel} />
        <span className="tree-count">{state === 'ready' ? summary.org(group) : state === 'failed' ? 'Not available' : 'Loading…'}</span>
      </span>
      {state === 'ready' && <OrgRowActions org={group.org} />}
    </>
  );
}

export function ProjectLine({ item, open, onToggle, controls, summary = boardSummary }) {
  return (
    <>
      <TriButton open={open} name={item.name} onToggle={onToggle} controls={controls} />
      <span className="tree-text">
        <Link to={`/projects/${item.project.id}`} className="tree-name ent-project">{item.name}</Link>
        <ShortTag label={item.project.shortLabel} />
        <span className="tree-count">{summary.project(item)}{item.archived && ' · archived'}</span>
      </span>
      <ProjectRowActions project={item.project} />
    </>
  );
}

export function Due({ row }) {
  if (!row.due) return null;
  const late = isOverdue(row.task);
  return <span className={`tree-due${late ? ' is-late' : ''}`}>{late ? 'Overdue · ' : 'Due '}{formatDue(row.due)}</span>;
}

/** The default task row content: title (opens the task), then member · status · due. */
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
      <span className="tree-task-action">{action}<TaskRowActions task={row.task} /></span>
    </>
  );
}

/**
 * Nested lists, indented, two lines per task. renderTask(row) fills a task row (TaskRowContent by default).
 * notice(group, state) can replace an organization's projects (loading, error, empty).
 */
export function TreeList({
  board, isOpen, toggle, label, idPrefix = 'tree', stateOf = () => 'ready', notice = null, summary = boardSummary,
  emptyText = 'No tasks', renderTask = (row) => <TaskRowContent row={row} />, heading = true,
}) {
  return (
    <>
    {/* The same column heading as the desktop table, whether the tree is expanded or collapsed. */}
    {heading && <p className="tree-head" id={`${idPrefix}-head`}>{HIERARCHY_HEADING}</p>}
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
    </>
  );
}

/**
 * One three-step button that names its next action, from what's on screen (src/lib/board.js treeExpansion):
 * "Expand One Level" (organization rows only) opens the first level, organizations with their projects;
 * "Expand All" opens every level; "Collapse All" goes back to organization rows only. Opening or closing
 * single rows by their triangles keeps the label accurate. Hidden when nothing can open.
 * onAction('first' | 'all' | 'collapse').
 */
export function ExpandButton({ board, isOpen, onAction }) {
  const state = treeExpansion(board, isOpen);
  if (state === 'none') return null;
  return (
    <button type="button" className="tool-btn expand-btn" onClick={() => onAction(EXPAND_ACTION[state])}>
      {state === 'expanded' ? <Icons.collapseAll /> : <Icons.expandAll />}{EXPAND_LABEL[state]}
    </button>
  );
}

/** Members' version: "Collapse" when every group is open, otherwise "Expand". */
export function GroupsButton({ label, onExpand, onCollapse }) {
  if (!label) return null;
  return (
    <button type="button" className="tool-btn expand-btn" onClick={label === 'Collapse' ? onCollapse : onExpand}>
      {label === 'Collapse' ? <Icons.collapseAll /> : <Icons.expandAll />}{label}
    </button>
  );
}

/**
 * The tools row above a list: the expansion button first (leftmost), then the filters (Include done, and on
 * All Tasks Include archived), then any creation buttons. It wraps onto more lines on narrow screens and at large text sizes instead of
 * clipping or scrolling sideways. expand: props for ExpandButton, or null (Tight display, empty lists).
 */
export function TreeTools({ expand = null, label = 'List tools', children }) {
  if (!children && !expand) return null;
  return (
    <div className="tree-tools" role="group" aria-label={label}>
      {expand && <ExpandButton {...expand} />}
      {children}
    </div>
  );
}

/**
 * A compact filter checkbox for a tools row. disabled + note explains why it doesn't apply here; while
 * disabled it shows disabledValue (what the list actually does), never a state that contradicts the list.
 */
export function ToolCheck({ label, checked, onChange, disabled = false, disabledValue = false, note = '' }) {
  return (
    <label className={`tool-check${disabled ? ' is-off' : ''}`} title={disabled ? note : undefined}>
      <input type="checkbox" checked={disabled ? disabledValue : checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
      {disabled && note && <span className="sr-only"> ({note})</span>}
    </label>
  );
}

/**
 * Include done, as it applies to the chosen category (src/lib/categories.js includeDoneState): the person's
 * choice on Open and Delegated; on Waiting shown unticked and on Done shown ticked, both disabled.
 */
export function IncludeDone({ category = 'todo', checked, onChange }) {
  const state = includeDoneState(category, checked);
  return <ToolCheck label="Include done" checked={checked} onChange={onChange} disabled={!state.applies} disabledValue={state.effective} note={state.note} />;
}

/** To Do | Waiting | Delegated | Done: the same bar on Today, My tasks, All Tasks and project details. */
export function CategoryBar({ value, onChange, name }) {
  return <Segmented label="Which tasks" hideLabel name={name} options={TASK_CATEGORIES} value={value} onChange={onChange} />;
}

/**
 * The sticky area above a task list: the category bar and the tools row. It sticks under the page bar
 * (phones) or at the top of the window (desktop, where the page bar scrolls away); the window is the
 * scrolling container on every screen. It is opaque, sits below the page bar and pop-up menus, and takes
 * its own space, so nothing in the list is ever under it until the person scrolls. Its height is published
 * as --list-tools-h, so sticky column headings and scrolled-to rows stop below it.
 */
export function ListToolbar({ children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return undefined;
    const publish = () => root.style.setProperty('--list-tools-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    publish();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(publish) : null;
    observer?.observe(el);
    return () => { observer?.disconnect(); root.style.removeProperty('--list-tools-h'); };
  }, []);
  return <div ref={ref} className="list-toolbar">{children}</div>;
}

/**
 * One visit's state for a task screen (category, filters, expansion), in memory per screen and per account.
 * Entering from the navigation starts fresh (src/lib/board.js startVisit); coming back from a task or
 * project restores it. Ordinary data updates never reset it.
 */
export function useVisit(scope, uid, fresh) {
  const [visit, setVisit] = useState(() => ({ ...fresh(), ...readVisit(scope, uid) }));
  useEffect(() => { writeVisit(scope, uid, visit); }, [scope, uid, visit]);
  useEffect(() => {
    const onVisit = (e) => { if (e.detail === scope) setVisit(fresh()); };
    window.addEventListener('mh-visit', onVisit);
    return () => window.removeEventListener('mh-visit', onVisit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);
  const update = useCallback((patch) => setVisit((v) => ({ ...v, ...patch })), []);
  return [visit, update];
}
