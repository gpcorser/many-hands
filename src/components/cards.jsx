import { Link, useLocation } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { issueHealth } from '../lib/health.js';
import { canClaim, canEditTask } from '../lib/permissions.js';
import { orgCompactName } from '../lib/model.js';
import { todayISO } from '../lib/dates.js';
import { claimTask } from '../services/tasks.js';
import { categoryOf } from '../lib/categories.js';
import { DueBadge, ErrorNote, FollowUpBadge, OrgName, PriorityBadge, ProjectName, StatusBadge, firstName } from './ui.jsx';
import { useStatusChange } from './StatusUndo.jsx';
import { TaskRowActions } from './RowActions.jsx';

export const taskPath = (task) => `/task/${task.id}`;

// Opening a task keeps the page you came from, so closing it goes straight back.
export function TaskLink({ task, className, children }) {
  const location = useLocation();
  return (
    <Link to={taskPath(task)} state={{ backgroundLocation: location.state?.backgroundLocation || location }} className={className}>
      {children}
    </Link>
  );
}

export function TakeButton({ task, label = 'Take it' }) {
  const { uid } = useData();
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className="pill pill-sm take" disabled={busy} onClick={() => run(() => claimTask(db, uid, task))}>
        {busy ? 'Taking…' : label}
      </button>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}

// A labeled "Mark done" button. The change can be undone from the bar that appears.
export function DoneButton({ task }) {
  const { changeCategory } = useStatusChange();
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className="pill pill-sm pill-plain row-done" aria-label={`Mark “${task.title}” done`}
        disabled={busy} onClick={() => run(() => changeCategory(task, 'done'))}>
        Mark done
      </button>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}

/**
 * One task in a list. The whole row opens the task. For owners and administrators, my open tasks get a
 * labeled Mark done button, unassigned tasks get Take it, and every task gets Edit and Delete. quiet.dueToday / quiet.followUpToday drop a badge the section
 * heading already says ("Due today", "Follow-ups due").
 */
export function TaskRow({ task, showProject = true, showAssignee = true, quiet = {} }) {
  const { uid, projectById, orgById, nameOf, can } = useData();
  const project = projectById.get(task.projectId);
  const org = project && orgById.get(project.orgId);
  const mine = task.assigneeId === uid;
  const open = task.status !== 'done';
  // The organization as its short label: enough context without repeating the full name on every row.
  const orgShown = org && org.kind === 'org' && orgById.size > 1 ? orgCompactName(org) : null;
  const today = todayISO();
  const showDue = !(quiet.dueToday && task.dueDate === today);
  const showFollowUp = !(quiet.followUpToday && task.followUpDate === today);
  const who = !task.assigneeId ? 'Needs someone' : mine ? 'You' : firstName(nameOf(task.assigneeId));

  return (
    <li className={`task-row${mine && open ? ' is-mine' : ''}${task.status === 'done' ? ' is-done' : ''}`}>
      <div className="task-row-main">
        <TaskLink task={task} className="stretched task-row-title">{task.title}</TaskLink>
        {showProject && project && (
          <span className="muted-sm task-row-where">
            <ProjectName>{project.name}</ProjectName>
            {orgShown && <> · <OrgName title={org.name}>{orgShown}</OrgName></>}
          </span>
        )}
        <span className="row-badges">
          {categoryOf(task) !== 'todo' && <StatusBadge task={task} />}
          {showDue && <DueBadge item={task} />}
          {showFollowUp && <FollowUpBadge item={task} />}
          <PriorityBadge priority={task.priority} />
          {showAssignee && <span className={`badge ${task.assigneeId ? 'tone-todo' : 'tone-open'}`}>{who}</span>}
        </span>
      </div>
      <span className="task-row-actions">
        {mine && open && canEditTask(can, task) && <DoneButton task={task} />}
        {!task.assigneeId && open && canClaim(can, task) && <TakeButton task={task} />}
        <TaskRowActions task={task} />
      </span>
    </li>
  );
}

export function TaskList({ tasks, empty, ...rowProps }) {
  if (!tasks.length) return empty ? <p className="empty">{empty}</p> : null;
  return (
    <ul className="task-list">
      {tasks.map((t) => <TaskRow key={t.id} task={t} {...rowProps} />)}
    </ul>
  );
}

const BAR_COLOR = { Covered: 'var(--covered-fg)', Thin: 'var(--bar-thin)', 'At risk': 'var(--risk-fg)', Orphaned: 'var(--orphan-fg)' };

export function ProjectCard({ project }) {
  const { tasksIn } = useData();
  const tasks = tasksIn(project.id);
  const open = tasks.filter((t) => t.status !== 'done');
  const health = issueHealth(open);
  const percent = health.total ? (health.assigned / health.total) * 100 : 0;
  return (
    <Link to={`/projects/${project.id}`} className="card project-card">
      <div className="row-between">
        <h3 className="ent-project">{project.name}</h3>
        {project.status === 'archived' && <StatusBadge status="archived" />}
      </div>
      <DueBadge item={project} />
      <div className="bar" aria-hidden="true">
        <div style={{ width: `${percent}%`, background: BAR_COLOR[health.label] }} />
      </div>
      <span className="muted">
        {open.length
          ? `${open.length} open ${open.length === 1 ? 'task' : 'tasks'} · ${health.unassigned} ${health.unassigned === 1 ? 'needs' : 'need'} someone`
          : 'No open tasks'}
      </span>
    </Link>
  );
}
