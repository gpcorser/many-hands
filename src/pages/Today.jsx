import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { todayBuckets } from '../lib/today.js';
import { PageHead, TopBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import { Icons, firstName } from '../components/ui.jsx';
import { GetStarted } from './Projects.jsx';

function Section({ id, title, count, tone, children }) {
  return (
    <section aria-labelledby={id} className="today-section">
      <h2 id={id} className="section-title">
        {title}
        {count > 0 && <span className={`count${tone ? ` ${tone}` : ''}`}>{count}</span>}
      </h2>
      {children}
    </section>
  );
}

export default function Today() {
  const { member } = useAuth();
  const { uid, tasks, projects, projectRole } = useData();
  const now = new Date();
  const day = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  // "Needs someone" offers only tasks I can take: ones in projects I'm on. Seeing a task in the
  // organization doesn't make it mine to take.
  const b = todayBuckets(tasks, uid, { now, canTake: (t) => Boolean(projectRole(t.projectId)) });
  const nothingUrgent = !b.overdue.length && !b.dueToday.length && !b.followUps.length;

  if (!projects.length) {
    return (
      <>
        <TopBar>Today</TopBar>
        <PageHead eyebrow={day} title={`Hi, ${firstName(member.name)}.`} />
        <GetStarted />
      </>
    );
  }

  return (
    <>
      <TopBar>Today</TopBar>
      <PageHead eyebrow={day} title={`Hi, ${firstName(member.name)}.`}>
        <AddTaskButton forMe />
      </PageHead>

      <div className="page-body">
        {nothingUrgent && (
          <p className="all-clear" role="status">
            <Icons.check /> Nothing overdue or due today.
          </p>
        )}

        {b.overdue.length > 0 && (
          <Section id="h-overdue" title="Overdue" count={b.overdue.length} tone="count-risk">
            <TaskList tasks={b.overdue} showAssignee={false} />
          </Section>
        )}

        {b.dueToday.length > 0 && (
          <Section id="h-due-today" title="Due today" count={b.dueToday.length}>
            <TaskList tasks={b.dueToday} showAssignee={false} />
          </Section>
        )}

        {b.followUps.length > 0 && (
          <Section id="h-followups" title="Follow-ups due" count={b.followUps.length}>
            <p className="muted-sm section-note">Tasks you asked to check on. Open one to see the latest.</p>
            <TaskList tasks={b.followUps} />
          </Section>
        )}

        <Section id="h-next" title="Next up" count={b.others.length + b.othersHidden}>
          <TaskList
            tasks={b.others}
            showAssignee={false}
            empty="No other open tasks on your list. Add one, or take one below."
          />
          {b.othersHidden > 0 && (
            <Link to="/tasks" className="textlink">See all {b.others.length + b.othersHidden} of your tasks<Icons.chevron /></Link>
          )}
        </Section>

        {b.unclaimed.length > 0 && (
          <Section id="h-unclaimed" title="Needs someone">
            <p className="muted-sm section-note">Unassigned tasks in your projects. Take one and it's yours.</p>
            <TaskList tasks={b.unclaimed} showAssignee={false} />
          </Section>
        )}

        <p className="quick-links">
          <Link to="/tasks" className="textlink">My tasks<Icons.chevron /></Link>
          <Link to="/calendar" className="textlink">Calendar<Icons.chevron /></Link>
        </p>
      </div>
    </>
  );
}
