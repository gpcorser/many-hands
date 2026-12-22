import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { todayBuckets } from '../lib/today.js';
import { PageBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { Icons } from '../components/ui.jsx';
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

// Calendar isn't a phone tab, so Today keeps a one-tap way there (desktops have it in the sidebar).
const CalendarLink = () => (
  <Link to="/calendar" className="icon-btn phone-only" aria-label="Calendar"><Icons.calendar width="22" height="22" /></Link>
);

export default function Today() {
  const { uid, tasks, projects } = useData();
  const now = new Date();
  const day = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  // Only what needs me today: no backlog, no unassigned tasks. Adding tasks lives on My tasks and projects.
  const b = todayBuckets(tasks, uid, { now });
  const nothingUrgent = !b.overdue.length && !b.dueToday.length && !b.followUps.length;

  if (!projects.length) {
    return (
      <>
        <PageBar title="Today" sub={day} />
        <GetStarted />
      </>
    );
  }

  return (
    <>
      <PageBar title="Today" sub={day}><CalendarLink /></PageBar>
      <div className="page-body page-tight">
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

        {/* The heading already says "today", so rows don't repeat "Due Today". */}
        {b.dueToday.length > 0 && (
          <Section id="h-due-today" title="Due today" count={b.dueToday.length}>
            <TaskList tasks={b.dueToday} showAssignee={false} quiet={{ dueToday: true }} />
          </Section>
        )}

        {b.followUps.length > 0 && (
          <Section id="h-followups" title="Follow-ups due" count={b.followUps.length}>
            <TaskList tasks={b.followUps} quiet={{ followUpToday: true }} />
          </Section>
        )}
      </div>
    </>
  );
}
