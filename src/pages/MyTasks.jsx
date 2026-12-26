import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { myTaskLists } from '../lib/today.js';
import { useDisplay } from '../lib/display.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { AddOrgButton } from '../components/RowActions.jsx';
import { buildBoard, initialView, openChecker, toggled, viewFor } from '../lib/board.js';
import { DEFAULT_CATEGORY, TASK_CATEGORIES as VIEWS, includeDoneState } from '../lib/categories.js';
import { canClaim, canEditIn, canEditTask } from '../lib/permissions.js';
import { PageBar } from '../components/Layout.jsx';
import { DoneButton, TakeButton } from '../components/cards.jsx';
import {
  CategoryBar, IncludeDone, ListToolbar, TaskRowContent, TreeList, TreeTools, taskCountSummary, useVisit,
} from '../components/TaskTree.jsx';
import { Icons } from '../components/ui.jsx';

// The categories (src/lib/categories.js), applied to my own work by myTaskLists.
// Each visit starts fully expanded, on To Do, with Include done off.
const FRESH = () => ({ view: initialView(), category: DEFAULT_CATEGORY, includeDone: false });
const EMPTY = {
  todo: 'Nothing on your list.',
  waiting: 'Nothing is waiting on something right now.',
  delegated: 'Nothing delegated to someone outside Many Hands.',
  done: 'Tasks you finish show up here.',
};
const EMPTY_WITH_DONE = {
  todo: 'Nothing on your list, to do or done.',
};

export default function MyTasks() {
  const { uid, tasks, orgs, projects, nameOf, can } = useData();
  const { tight } = useDisplay();
  const [{ view, category: tab, includeDone }, update] = useVisit('mytasks', uid, FRESH);
  // Done always lists finished tasks, Waiting and Delegated never do; only To Do follows the checkbox.
  const withDone = includeDoneState(tab, includeDone).effective && tab !== 'done';
  const list = myTaskLists(tasks, uid, { includeDone: withDone })[tab];
  const listKey = list.map((t) => `${t.id}:${t.status}:${t.assigneeId}`).join('|');
  const board = useMemo(
    () => buildBoard({
      orgs, projects, tasks: list, personName: nameOf, includeDone: true, includeArchived: true, onlyWithTasks: true, sort: { key: 'none' },
      // Organizations where I can create stay listed with their projects, so + Project and + Task are always at hand.
      keepEmpty: (orgId) => canEditIn(can, orgId),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgs, projects, listKey, nameOf, can],
  );
  const n = list.length;
  const doneN = withDone ? list.filter((t) => t.status === 'done').length : 0;
  const isOpen = openChecker({ view });
  const countText = withDone ? `${n - doneN} ${VIEWS[tab].toLowerCase()} · ${doneN} done` : `${n} ${VIEWS[tab].toLowerCase()}`;

  const action = (task) => {
    if (task.status === 'done') return null;
    if (task.assigneeId === uid && canEditTask(can, task)) return <DoneButton task={task} />;
    if (!task.assigneeId && canClaim(can, task)) return <TakeButton task={task} />;
    return null;
  };

  return (
    <>
      <PageBar title="My tasks" sub={<span aria-live="polite">{countText}</span>}>
        <Link to="/calendar" state={{ fromLabel: 'My tasks' }} className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
      </PageBar>
      <div className="page-body page-tight">
        <ListToolbar>
          <CategoryBar name="my-view" value={tab} onChange={(next) => update({ category: next })} />
          <TreeTools expand={tight || !board.groups.length ? null : { board, isOpen, onAction: (a) => update({ view: viewFor(a, board) }) }}>
            <IncludeDone category={tab} checked={includeDone} onChange={(v) => update({ includeDone: v })} />
            <AddOrgButton />
          </TreeTools>
        </ListToolbar>
        {!n && <p className="empty">{(withDone && EMPTY_WITH_DONE[tab]) || EMPTY[tab]}</p>}
        {!board.groups.length ? null : tight ? (
          <FlatBoard board={board} label={`${VIEWS[tab]} tasks`} resetKey={`${tab}:${withDone}`} emptyText="None of your tasks" />
        ) : (
          <TreeList board={board} isOpen={isOpen} toggle={(kind, id) => update({ view: toggled(view, kind, id) })} idPrefix="mine"
            label={`${VIEWS[tab]} tasks by organization and project`} summary={taskCountSummary} emptyText="None of your tasks"
            renderTask={(row) => <TaskRowContent row={row} action={action(row.task)} />} />
        )}
      </div>
    </>
  );
}
