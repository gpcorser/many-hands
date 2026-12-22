import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { myTaskLists } from '../lib/today.js';
import { buildBoard, collapsedView, expandedView, openChecker, toggled } from '../lib/board.js';
import { canClaim } from '../lib/permissions.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton, TakeButton } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import { TaskRowContent, TreeList, TreeTools, taskCountSummary, useSavedView } from '../components/TaskTree.jsx';
import { Icons, Segmented } from '../components/ui.jsx';

// Delegated: open tasks I assigned to someone else. Waiting is a task status (see TASK_STATUS).
const VIEWS = { open: 'Open', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };
const EMPTY = {
  open: 'Nothing on your list. Add a task, or take one from a project.',
  waiting: 'Nothing is waiting on someone right now.',
  delegated: 'No open tasks delegated to other members.',
  done: 'Tasks you finish show up here.',
};

export default function MyTasks() {
  const { uid, tasks, orgs, projects, nameOf, can } = useData();
  const [tab, setTab] = useState('open');
  const [view, setView] = useSavedView('mytasks', uid);
  const list = myTaskLists(tasks, uid)[tab];
  const listKey = list.map((t) => `${t.id}:${t.status}:${t.assigneeId}`).join('|');
  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks: list, personName: nameOf, includeDone: tab === 'done', includeArchived: true, onlyWithTasks: true, sort: { key: 'none' } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgs, projects, listKey, nameOf, tab],
  );
  const n = list.length;
  const isOpen = openChecker({ view });

  const action = (task) => {
    if (task.status === 'done') return null;
    if (task.assigneeId === uid) return <DoneButton task={task} />;
    if (!task.assigneeId && canClaim(can, task)) return <TakeButton task={task} />;
    return null;
  };

  return (
    <>
      <PageBar title="My tasks" sub={<span aria-live="polite">{n} {VIEWS[tab].toLowerCase()}</span>}>
        <Link to="/calendar" className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
        <AddTaskButton forMe compact />
      </PageBar>
      <div className="page-body page-tight">
        <Segmented label="Which tasks" hideLabel name="my-view" options={VIEWS} value={tab} onChange={setTab} />
        {!n ? <p className="empty">{EMPTY[tab]}</p> : (
          <>
            <TreeTools onExpand={() => setView(expandedView(board))} onCollapse={() => setView(collapsedView(board))} />
            <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => setView(toggled(view, kind, id))} idPrefix="mine"
              label={`${VIEWS[tab]} tasks by organization and project`} summary={taskCountSummary}
              renderTask={(row) => <TaskRowContent row={row} action={action(row.task)} />} />
          </>
        )}
      </div>
    </>
  );
}
