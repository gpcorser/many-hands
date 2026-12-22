import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { myTasks } from '../lib/today.js';
import { isFollowUpFor } from '../lib/today.js';
import { PageBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import { Icons, Segmented } from '../components/ui.jsx';

// Delegated: open tasks I assigned to someone else. Waiting is a task status (see TASK_STATUS).
const VIEWS = { open: 'Open', waiting: 'Waiting', delegated: 'Delegated', done: 'Done' };

export default function MyTasks() {
  const { uid, tasks } = useData();
  const [view, setView] = useState('open');

  const all = myTasks(tasks, uid, { includeDone: true });
  const lists = {
    open: all.filter((t) => t.status !== 'done'),
    waiting: tasks.filter((t) => t.status === 'waiting' && isFollowUpFor(uid)(t)),
    // Tasks I handed to someone else and haven't been finished yet.
    delegated: tasks.filter((t) => t.assignedBy === uid && t.assigneeId && t.assigneeId !== uid && t.status !== 'done'),
    done: all.filter((t) => t.status === 'done').reverse(),
  };
  const empty = {
    open: 'Nothing on your list. Add a task, or take one from a project.',
    waiting: 'Nothing is waiting on someone right now.',
    delegated: 'No open tasks delegated to other members.',
    done: 'Tasks you finish show up here.',
  };
  const n = lists[view].length;

  return (
    <>
      <PageBar title="My tasks" sub={<span aria-live="polite">{n} {VIEWS[view].toLowerCase()}</span>}>
        <Link to="/calendar" className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
        <AddTaskButton forMe compact />
      </PageBar>
      <div className="page-body page-tight">
        <Segmented label="Which tasks" hideLabel name="my-view" options={VIEWS} value={view} onChange={setView} />
        <TaskList tasks={lists[view]} showAssignee={view !== 'open' && view !== 'done'} empty={empty[view]} />
      </div>
    </>
  );
}
