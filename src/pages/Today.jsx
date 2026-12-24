import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { todayItems } from '../lib/today.js';
import { buildBoard, collapsedView, openChecker, toggled, viewFor } from '../lib/board.js';
import { DEFAULT_CATEGORY, TASK_CATEGORIES, inCategory, includeDoneState } from '../lib/categories.js';
import { formatDue } from '../lib/dates.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton } from '../components/cards.jsx';
import {
  CategoryBar, IncludeDone, ListToolbar, TaskRowContent, TreeList, TreeTools, taskCountSummary, useVisit,
} from '../components/TaskTree.jsx';
import { Icons } from '../components/ui.jsx';
import { GetStarted } from './Projects.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { useDisplay } from '../lib/display.jsx';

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

// Each visit starts fully collapsed, on Open, with Include done off.
const FRESH = () => ({ view: collapsedView(), category: DEFAULT_CATEGORY, includeDone: false });

// What Today says when a category has nothing today.
const EMPTY = {
  open: 'Nothing overdue or due today.',
  waiting: 'Nothing waiting is due today.',
  delegated: 'Nothing you delegated is due for follow-up today.',
  done: 'Nothing finished today.',
};
const EMPTY_WITH_DONE = { open: 'Nothing overdue, due today or finished today.', delegated: 'Nothing you delegated is due or finished today.' };

export default function Today() {
  const { uid, tasks, projects, orgs, nameOf } = useData();
  const { tight } = useDisplay();
  const [{ view, category, includeDone }, update] = useVisit('today', uid, FRESH);
  const now = new Date();
  const day = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  // Only what needs me today: overdue, due today, follow-ups due. No backlog; adding tasks lives elsewhere.
  // The category then narrows that set (src/lib/categories.js). Include done adds finished tasks that meet
  // the same date criteria (src/lib/today.js); Done lists only those, whatever the checkbox says.
  const withDone = includeDoneState(category, includeDone).effective;
  const items = todayItems(tasks, uid, { now, includeDone: withDone })
    .filter((i) => inCategory(i.task, category, uid, { includeDone }));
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
  const name = TASK_CATEGORIES[category].toLowerCase();
  const countText = category === 'done' ? `${doneCount} done`
    : category === 'open' ? `${items.length - doneCount} to do${withDone ? ` · ${doneCount} done` : ''}`
      : `${items.length - doneCount} ${name}${withDone ? ` · ${doneCount} done` : ''}`;
  return (
    <>
      <PageBar title="Today" sub={<>{day} · <span aria-live="polite" className="bar-count">{countText}</span></>}>
        <CalendarLink />
      </PageBar>
      <div className="page-body page-tight">
        <ListToolbar>
          <CategoryBar name="today-view" value={category} onChange={(next) => update({ category: next })} />
          <TreeTools expand={tight || !items.length ? null : { board, isOpen, onAction: (a) => update({ view: viewFor(a, board) }) }}>
            <IncludeDone category={category} checked={includeDone} onChange={(v) => update({ includeDone: v })} />
          </TreeTools>
        </ListToolbar>
        {!items.length ? (
          <p className={category === 'open' ? 'all-clear' : 'empty'} role="status">{category === 'open' && <Icons.check />} {(withDone && EMPTY_WITH_DONE[category]) || EMPTY[category]}</p>
        ) : tight ? (
          <FlatBoard board={board} label={`Today's ${name} tasks`} resetKey={`${category}:${withDone}`}
            extra={(row) => <span className="flat-badges"><ReasonBadges task={row.task} reasons={reasonsById.get(row.task.id) || []} short /></span>} />
        ) : (
          <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => update({ view: toggled(view, kind, id) })} idPrefix="today"
            label={`Today's ${name} tasks by organization and project`} summary={taskCountSummary}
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
