import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { INCLUDE_DONE_TABS, myTaskLists } from '../lib/today.js';
import { useDisplay } from '../lib/display.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { buildBoard, collapsedView, expandedView, openChecker, toggled } from '../lib/board.js';
import { canClaim } from '../lib/permissions.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton, TakeButton } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import { IncludeDone, TaskRowContent, TreeList, TreeTools, taskCountSummary, useSavedView } from '../components/TaskTree.jsx';
import { Icons, Segmented } from '../components/ui.jsx';

// Delegated: open tasks I assigned to someone else. Waiting is a task status (see TASK_STATUS).
const VIEWS = { open: 'Open', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };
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
// Why Include done is switched off on a tab.
const DONE_NOTE = { waiting: 'Waiting lists only tasks with status Waiting', done: 'Done already lists finished tasks' };

export default function MyTasks() {
  const { uid, tasks, orgs, projects, nameOf, can } = useData();
  const { tight } = useDisplay();
  const [tab, setTab] = useState('open');
  const [includeDone, setIncludeDone] = useState(false);
  const [view, setView] = useSavedView('mytasks', uid);
  const applies = INCLUDE_DONE_TABS.includes(tab);
  const withDone = includeDone && applies;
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
        <Segmented label="Which tasks" hideLabel name="my-view" options={VIEWS} value={tab} onChange={setTab} />
        <TreeTools expand={tight || !n ? null : { board, isOpen, onExpand: () => setView(expandedView(board)), onCollapse: () => setView(collapsedView(board)) }}>
          <IncludeDone checked={includeDone} onChange={setIncludeDone} disabled={!applies} note={DONE_NOTE[tab]} />
        </TreeTools>
        {!n ? <p className="empty">{(withDone && EMPTY_WITH_DONE[tab]) || EMPTY[tab]}</p> : tight ? (
          <FlatBoard board={board} label={`${VIEWS[tab]} tasks`} resetKey={`${tab}:${withDone}`} />
        ) : (
          <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => setView(toggled(view, kind, id))} idPrefix="mine"
            label={`${VIEWS[tab]} tasks by organization and project`} summary={taskCountSummary}
            renderTask={(row) => <TaskRowContent row={row} action={action(row.task)} />} />
        )}
      </div>
    </>
  );
}
