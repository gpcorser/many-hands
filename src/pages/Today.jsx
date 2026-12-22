import { useMemo } from 'react';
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

// Calendar isn't a phone tab, so Today keeps a one-tap way there (desktops have it in the sidebar).
const CalendarLink = () => (
  <Link to="/calendar" className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
);

// Why a task is on Today. One row per task; every reason that applies is a short badge.
function ReasonBadges({ task, reasons }) {
  return (
    <>
      {reasons.includes('overdue') && <span className="badge tone-risk">Overdue · {formatDue(task.dueDate)}</span>}
      {reasons.includes('due') && <span className="badge tone-thin">Due today</span>}
      {reasons.includes('followup') && <span className="badge tone-todo">Follow-up</span>}
    </>
  );
}

export default function Today() {
  const { uid, tasks, projects, orgs, nameOf } = useData();
  const [view, setView] = useSavedView('today', uid);
  const now = new Date();
  const day = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  // Only what needs me today: overdue, due today, follow-ups due. No backlog; adding tasks lives elsewhere.
  const items = todayItems(tasks, uid, { now });
  const reasonsById = new Map(items.map((i) => [i.task.id, i.reasons]));
  const itemKey = items.map((i) => `${i.task.id}:${i.reasons.join(',')}`).join('|');
  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks: items.map((i) => i.task), personName: nameOf, includeArchived: true, onlyWithTasks: true, sort: { key: 'none' } }),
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

  const isOpen = openChecker({ view });
  return (
    <>
      <PageBar title="Today" sub={day}><CalendarLink /></PageBar>
      <div className="page-body page-tight">
        {!items.length ? (
          <p className="all-clear" role="status"><Icons.check /> Nothing overdue or due today.</p>
        ) : (
          <>
            <TreeTools onExpand={() => setView(expandedView(board))} onCollapse={() => setView(collapsedView(board))} />
            <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => setView(toggled(view, kind, id))} idPrefix="today"
              label="Today's tasks by organization and project" summary={taskCountSummary}
              renderTask={(row) => (
                <TaskRowContent row={row} showDue={false}
                  badges={<ReasonBadges task={row.task} reasons={reasonsById.get(row.task.id) || []} />}
                  action={row.task.assigneeId === uid ? <DoneButton task={row.task} /> : null} />
              )} />
          </>
        )}
      </div>
    </>
  );
}
