import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { todayItems } from '../lib/today.js';
import { buildBoard, collapsedView, expandedView, openChecker, toggled } from '../lib/board.js';
import { formatDue } from '../lib/dates.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton } from '../components/cards.jsx';
import { TaskRowContent, TreeList, TreeTools, taskCountSummary, useSavedView } from '../components/TaskTree.jsx';
import { Icons } from '../components/ui.jsx';
import { GetStarted } from './Projects.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { useDisplay } from '../lib/display.jsx';
import { IncludeDone } from '../components/TaskTree.jsx';

// Calendar isn't a phone tab, so Today keeps a one-tap way there (desktops have it in the sidebar).
const CalendarLink = () => (
  <Link to="/calendar" state={{ fromLabel: 'Today' }} className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
);

// Why a task is on Today. One row per task; every reason that applies is a short badge.
// A finished task (Include done) shows its date plainly: it isn't overdue any more.
function ReasonBadges({ task, reasons, short = false }) {
  const done = task.status === 'done';
  return (
    <>
      {reasons.includes('overdue') && (done
        ? <span className="badge tone-todo">{short ? formatDue(task.dueDate) : `Was due ${formatDue(task.dueDate)}`}</span>
        : <span className="badge tone-risk">{short ? 'Overdue' : `Overdue · ${formatDue(task.dueDate)}`}</span>)}
      {reasons.includes('due') && <span className="badge tone-thin">Due today</span>}
      {reasons.includes('followup') && <span className="badge tone-todo">Follow-up</span>}
    </>
  );
}

export default function Today() {
  const { uid, tasks, projects, orgs, nameOf } = useData();
  const { tight } = useDisplay();
  const [view, setView] = useSavedView('today', uid);
  const [includeDone, setIncludeDone] = useState(false);
  const now = new Date();
  const day = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  // Only what needs me today: overdue, due today, follow-ups due. No backlog; adding tasks lives elsewhere.
  // Include done adds finished tasks that meet the same date criteria (src/lib/today.js), each once.
  const items = todayItems(tasks, uid, { now, includeDone });
  const reasonsById = new Map(items.map((i) => [i.task.id, i.reasons]));
  const itemKey = items.map((i) => `${i.task.id}:${i.task.status}:${i.reasons.join(',')}`).join('|');
  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks: items.map((i) => i.task), personName: nameOf, includeDone: true, includeArchived: true, onlyWithTasks: true, sort: { key: 'none' } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgs, projects, itemKey, nameOf],
  );

  if (!projects.length) {
    return (
      <>
        <PageBar title="Today" sub={day} />
        <GetStarted />
      </>
    );
  }

  const doneCount = items.filter((i) => i.task.status === 'done').length;
  const isOpen = openChecker({ view });
  return (
    <>
      <PageBar title="Today" sub={<>{day} · <span aria-live="polite" className="bar-count">{items.length - doneCount} to do{includeDone ? ` · ${doneCount} done` : ''}</span></>}>
        <CalendarLink />
      </PageBar>
      <div className="page-body page-tight">
        <TreeTools expand={tight || !items.length ? null : { board, isOpen, onExpand: () => setView(expandedView(board)), onCollapse: () => setView(collapsedView(board)) }}>
          <IncludeDone checked={includeDone} onChange={setIncludeDone} />
        </TreeTools>
        {!items.length ? (
          <p className="all-clear" role="status"><Icons.check /> {includeDone ? 'Nothing overdue, due today or finished today.' : 'Nothing overdue or due today.'}</p>
        ) : tight ? (
          <FlatBoard board={board} label="Today's tasks" resetKey={String(includeDone)}
            extra={(row) => <span className="flat-badges"><ReasonBadges task={row.task} reasons={reasonsById.get(row.task.id) || []} short /></span>} />
        ) : (
          <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => setView(toggled(view, kind, id))} idPrefix="today"
            label="Today's tasks by organization and project" summary={taskCountSummary}
            renderTask={(row) => (
              <TaskRowContent row={row} showDue={false}
                badges={<ReasonBadges task={row.task} reasons={reasonsById.get(row.task.id) || []} />}
                action={row.task.assigneeId === uid && row.task.status !== 'done' ? <DoneButton task={row.task} /> : null} />
            )} />
        )}
      </div>
    </>
  );
}
