import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { isISODate, isMonthKey, isOverdue, monthDays, parseLocal, shiftMonth, todayISO } from '../lib/dates.js';
import { PageBar, canGoBack } from '../components/Layout.jsx';
import { taskPath } from '../components/cards.jsx';
import { Icons, InfoTip, StatusBadge } from '../components/ui.jsx';

// Jan 1 2023 was a Sunday, so these come out Sun to Sat in the viewer's language.
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i));

const FINISHED = new Set(['done', 'archived']);

function chipTone(entry) {
  if (isOverdue(entry.item)) return 'tone-risk';
  if (FINISHED.has(entry.item.status)) return 'tone-todo is-finished';
  if (entry.kind === 'followup') return 'tone-thin';
  return entry.kind === 'project' ? 'tone-open' : 'tone-todo';
}

const KIND_LABEL = { project: 'Project due', task: 'Task due', followup: 'Follow up' };

// Due dates and follow-up dates already stored on projects and tasks you can see. These are not
// appointments, and nothing here is synced with any other calendar.
function useDueEntries() {
  const { projects, tasks, projectById } = useData();
  const byDay = new Map();
  let undated = 0;
  const add = (day, entry) => {
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(entry);
  };
  for (const project of projects) {
    if (project.dueDate) add(project.dueDate, { kind: 'project', item: project, to: `/projects/${project.id}` });
  }
  for (const task of tasks) {
    const project = projectById.get(task.projectId);
    if (task.dueDate) add(task.dueDate, { kind: 'task', item: task, project, to: taskPath(task) });
    else undated += 1;
    if (task.followUpDate && task.status !== 'done') add(task.followUpDate, { kind: 'followup', item: task, project, to: taskPath(task) });
  }
  return { byDay, undated };
}

function DayCell({ day, entries, inMonth, isToday, isSelected, onSelect }) {
  const date = parseLocal(day);
  const label = date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
    + (entries.length ? `, ${entries.length} due` : '');
  return (
    <button
      type="button"
      className={`cal-day${inMonth ? '' : ' is-out'}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
      aria-pressed={isSelected}
      aria-label={label}
      onClick={() => onSelect(day)}
    >
      <span className="cal-num">{date.getDate()}</span>
      {entries.length > 0 && (
        <>
          <span className="cal-items" aria-hidden="true">
            {entries.slice(0, 3).map((e) => (
              <span key={`${e.kind}-${e.item.id}`} className={`cal-chip ${chipTone(e)}`}>{e.item.title}</span>
            ))}
            {entries.length > 3 && <span className="cal-more">+{entries.length - 3} more</span>}
          </span>
          <span className="cal-dots" aria-hidden="true">
            {entries.slice(0, 3).map((e) => <span key={`${e.kind}-${e.item.id}`} className={`cal-dot ${chipTone(e)}`} />)}
          </span>
        </>
      )}
    </button>
  );
}

function AgendaRow({ entry }) {
  const { nameOf } = useData();
  const location = useLocation();
  const { kind, item, project, to } = entry;
  const detail = kind === 'project'
    ? 'Project'
    : <><span className="ent-project">{project?.name || 'Project'}</span> · {item.assigneeId ? nameOf(item.assigneeId) : 'Nobody yet'}</>;
  return (
    <li>
      <Link to={to} state={kind === 'project' ? undefined : { backgroundLocation: location }} className="card agenda-row">
        <span className="row-badges">
          <span className={`badge ${chipTone(entry)}`}>{KIND_LABEL[kind]}</span>
          {kind === 'project' ? <StatusBadge status={item.status} /> : <StatusBadge task={item} />}
          {isOverdue(item) && <span className="badge tone-risk">Overdue</span>}
        </span>
        {kind === 'project' ? <h3 className="ent-project">{item.name}</h3> : <h3>{item.title}</h3>}
        <span className="muted">{detail}</span>
      </Link>
    </li>
  );
}

export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { byDay, undated } = useDueEntries();
  const today = todayISO();
  const selected = isISODate(params.get('d')) ? params.get('d') : today;
  const month = isMonthKey(params.get('m')) ? params.get('m') : selected.slice(0, 7);
  const days = monthDays(month);

  // Keeps the state the page was opened with, so Back still names where it goes.
  const select = (day) => setParams({ m: day.slice(0, 7), d: day }, { replace: true, state: location.state });
  // Moving to another month selects today if it's in view, otherwise the 1st.
  const showMonth = (key) => select(today.startsWith(key) ? today : `${key}-01`);

  const monthTitle = parseLocal(`${month}-01`).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const selectedDate = parseLocal(selected).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const dayEntries = byDay.get(selected) || [];

  return (
    <>
      {/* Back goes to the screen Calendar was opened from (Today, My tasks or Me); entered directly, to Today. */}
      <PageBar title="Calendar" back={{ to: '/', label: canGoBack() && location.state?.fromLabel ? location.state.fromLabel : 'Today' }}>
        <InfoTip label="About the calendar" text="Due dates and follow-up dates from your projects. Select a day to see what's on it. This is not linked to any other calendar." />
      </PageBar>

      <section className="band band-alt" aria-label="Calendar">
        <div className="band-inner">
          <div className="cal-head">
            <h2 className="cal-title" aria-live="polite">{monthTitle}</h2>
            <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => showMonth(shiftMonth(month, -1))}><Icons.chevronLeft /></button>
            <button type="button" className="pill pill-plain pill-sm" onClick={() => select(today)}>Today</button>
            <button type="button" className="cal-nav" aria-label="Next month" onClick={() => showMonth(shiftMonth(month, 1))}><Icons.chevron /></button>
          </div>

          <div className="cal-grid">
            {WEEKDAYS.map((d) => (
              <span key={d.getDay()} className="cal-wd" aria-hidden="true">
                {d.toLocaleDateString([], { weekday: 'short' })}
              </span>
            ))}
            {days.map((day) => (
              <DayCell
                key={day}
                day={day}
                entries={byDay.get(day) || []}
                inMonth={day.startsWith(month)}
                isToday={day === today}
                isSelected={day === selected}
                onSelect={select}
              />
            ))}
          </div>

          <div className="cal-agenda">
            <h2 className="headline-sm">{selected === today ? `Today, ${selectedDate}` : selectedDate}.</h2>
            {dayEntries.length ? (
              <ul className="agenda">
                {dayEntries.map((e) => <AgendaRow key={`${e.kind}-${e.item.id}`} entry={e} />)}
              </ul>
            ) : (
              <p className="empty">Nothing is due {selected === today ? 'today' : 'this day'}.</p>
            )}
            {undated > 0 && (
              <p className="muted-sm">
                {undated} {undated === 1 ? 'task has' : 'tasks have'} no due date, so {undated === 1 ? "it isn't" : "they aren't"} on the calendar.
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
