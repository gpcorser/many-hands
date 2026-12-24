import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { myTaskLists } from '../lib/today.js';
import { useDisplay } from '../lib/display.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { buildBoard, collapsedView, openChecker, toggled, viewFor } from '../lib/board.js';
import { DEFAULT_CATEGORY, TASK_CATEGORIES as VIEWS, includeDoneState } from '../lib/categories.js';
import { canClaim } from '../lib/permissions.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton, TakeButton } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import {
  CategoryBar, IncludeDone, ListToolbar, TaskRowContent, TreeList, TreeTools, taskCountSummary, useVisit,
} from '../components/TaskTree.jsx';
import { Icons } from '../components/ui.jsx';

// The categories (src/lib/categories.js), applied to my own work by myTaskLists. Delegated: unfinished
// tasks I assigned to someone else. Waiting is a task status (see TASK_STATUS).
// Each visit starts fully collapsed, on Open, with Include done off.
const FRESH = () => ({ view: collapsedView(), category: DEFAULT_CATEGORY, includeDone: false });
const EMPTY = {
  open: 'Nothing on your list. Add a task, or take one from a project.',
  waiting: 'Nothing is waiting on someone right now.',
  delegated: 'No open tasks delegated to other members.',
  done: 'Tasks you finish show up here.',
};
const EMPTY_WITH_DONE = {
  open: 'Nothing on your list, open or done. Add a task, or take one from a project.',
  delegated: 'No tasks delegated to other members, open or done.',
};

export default function MyTasks() {
  const { uid, tasks, orgs, projects, nameOf, can } = useData();
  const { tight } = useDisplay();
  const [{ view, category: tab, includeDone }, update] = useVisit('mytasks', uid, FRESH);
  // Done always lists finished tasks and Waiting never does; only Open and Delegated follow the checkbox.
  const withDone = includeDoneState(tab, includeDone).effective && tab !== 'done';
  const list = myTaskLists(tasks, uid, { includeDone: withDone })[tab];
  const listKey = list.map((t) => `${t.id}:${t.status}:${t.assigneeId}`).join('|');
  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks: list, personName: nameOf, includeDone: true, includeArchived: true, onlyWithTasks: true, sort: { key: 'none' } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgs, projects, listKey, nameOf],
  );
  const n = list.length;
  const doneN = withDone ? list.filter((t) => t.status === 'done').length : 0;
  const isOpen = openChecker({ view });
  const countText = withDone ? `${n - doneN} ${VIEWS[tab].toLowerCase()} · ${doneN} done` : `${n} ${VIEWS[tab].toLowerCase()}`;

  const action = (task) => {
    if (task.status === 'done') return null;
    if (task.assigneeId === uid) return <DoneButton task={task} />;
    if (!task.assigneeId && canClaim(can, task)) return <TakeButton task={task} />;
    return null;
  };

  return (
    <>
      <PageBar title="My tasks" sub={<span aria-live="polite">{countText}</span>}>
        <Link to="/calendar" state={{ fromLabel: 'My tasks' }} className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
        <AddTaskButton forMe compact />
      </PageBar>
      <div className="page-body page-tight">
        <ListToolbar>
          <CategoryBar name="my-view" value={tab} onChange={(next) => update({ category: next })} />
          <TreeTools expand={tight || !n ? null : { board, isOpen, onAction: (a) => update({ view: viewFor(a, board) }) }}>
            <IncludeDone category={tab} checked={includeDone} onChange={(v) => update({ includeDone: v })} />
          </TreeTools>
        </ListToolbar>
        {!n ? <p className="empty">{(withDone && EMPTY_WITH_DONE[tab]) || EMPTY[tab]}</p> : tight ? (
          <FlatBoard board={board} label={`${VIEWS[tab]} tasks`} resetKey={`${tab}:${withDone}`} />
        ) : (
          <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => update({ view: toggled(view, kind, id) })} idPrefix="mine"
            label={`${VIEWS[tab]} tasks by organization and project`} summary={taskCountSummary}
            renderTask={(row) => <TaskRowContent row={row} action={action(row.task)} />} />
        )}
      </div>
    </>
  );
}
