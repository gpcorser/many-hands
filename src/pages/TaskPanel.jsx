// A task's screen, opened over the screen it came from (so filters, expansion and scroll stay as they were).
// - Owners and administrators get "Edit task": every field directly, Save and Cancel at the bottom. Nothing
//   is written until Save; Cancel discards the form. Both return to the screen it came from.
// - Viewers get the task read-only, with Comments (they may comment).
// Comments are their own section with their own Post button, and the technical history is a collapsed
// section below them, never part of the form.
import { useId, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useActivity, useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { DELEGATED_TO_MAX, PRIORITY, TEXT_MAX, TITLE_MAX, orgFullName } from '../lib/model.js';
import { TASK_CATEGORIES, categoryLabel, categoryOf, delegatedToOf } from '../lib/categories.js';
import { canEditTask } from '../lib/permissions.js';
import { taskFormProblems, taskFormValues } from '../lib/taskForm.js';
import { hasUnsavedChanges } from '../lib/forms.js';
import { confirmLeave } from '../lib/unsaved.js';
import { formatDue } from '../lib/dates.js';
import { saveTask } from '../services/tasks.js';
import Comments, { useAuthorName } from '../components/Comments.jsx';
import { DeleteTaskDialog } from '../components/RowActions.jsx';
import { canGoBack } from '../components/Layout.jsx';
import { DateField, ErrorNote, InfoTip, Modal, OrgName, ProjectName, Segmented, formatWhen, useUnsaved } from '../components/ui.jsx';

/** Back to the screen underneath: the previous history entry when there is one, else Today (opened directly). */
function useReturn() {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.state?.backgroundLocation && canGoBack()) navigate(-1);
    else navigate('/');
  };
}

/** "In Organization › Project": where the task is, once, as context. */
function Where({ task }) {
  const { projectById, orgById } = useData();
  const project = projectById.get(task.projectId);
  const org = orgById.get(task.orgId);
  if (!project) return null;
  return <p className="where-line">In <OrgName>{orgFullName(org)}</OrgName> › <ProjectName>{project.name}</ProjectName></p>;
}

function History({ task }) {
  const personName = useAuthorName(); // names, never "You", as in Comments
  const activity = useActivity(task);
  return (
    <details className="more-details history">
      <summary className="textlink">History</summary>
      <div className="more-details-body">
        {activity === null ? <p className="muted-sm">Loading…</p> : activity.length ? (
          <ul className="history-list">
            {activity.map((a) => (
              <li key={a.id}>
                <span>{personName(a.actorId)}: {a.text || a.type}</span>
                <span className="comment-when">{formatWhen(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="muted-sm">Nothing recorded yet.</p>}
      </div>
    </details>
  );
}

function EditTask({ task, onReturn }) {
  const { uid, directory, nameOf } = useData();
  const ids = useId();
  const [initial] = useState(() => taskFormValues(task));
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { busy, error, run } = useAction();
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const dirty = hasUnsavedChanges(initial, form);
  useUnsaved(dirty && !busy);
  const problems = taskFormProblems(form);
  const shown = tried ? problems : {};
  const members = directory(task.orgId);
  const knownAssignee = !form.assigneeId || members.some((m) => m.uid === form.assigneeId);

  const save = (e) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(problems).length) return;
    run(async () => {
      await saveTask(db, uid, task, initial, form, { nameOf: (id) => members.find((m) => m.uid === id)?.name || nameOf(id) });
      onReturn();
    });
  };
  // Cancel throws the form away: no question, nothing saved.
  const cancel = () => onReturn();
  // Escape or the navigation: ask first when something was changed.
  const leave = () => { if (confirmLeave()) onReturn(); };

  return (
    <Modal title="Edit task" variant="panel" page bar={false} onClose={leave}>
      <div className="panel-body">
        <form className="edit-form" aria-labelledby={`${ids}-h`} onSubmit={save} noValidate>
          <h1 id={`${ids}-h`} tabIndex={-1}>Edit task</h1>
          <Where task={task} />
          <div className="lbl">
            <label htmlFor={`${ids}-title`}>Title</label>
            <input id={`${ids}-title`} className="field" required maxLength={TITLE_MAX} value={form.title} onChange={(e) => set('title')(e.target.value)}
              aria-invalid={shown.title ? 'true' : undefined} aria-describedby={shown.title ? `${ids}-title-err` : undefined} />
            {shown.title && <span id={`${ids}-title-err`} className="field-error" role="alert">{shown.title}</span>}
          </div>

          <Segmented label="Category" hideLabel name={`${ids}-cat`} options={TASK_CATEGORIES} value={form.category} onChange={set('category')} />
          {form.category === 'delegated' && (
            <div className="lbl">
              <span className="lbl-row">
                <label htmlFor={`${ids}-who`}>Who is doing it?</label>
                <InfoTip label="About delegating" text="Someone outside Many Hands, such as a company or office. The responsible member still follows up." />
              </span>
              <input id={`${ids}-who`} className="field" maxLength={DELEGATED_TO_MAX} placeholder="e.g. Ace Plumbing" value={form.delegatedTo}
                onChange={(e) => set('delegatedTo')(e.target.value)}
                aria-invalid={shown.delegatedTo ? 'true' : undefined} aria-describedby={shown.delegatedTo ? `${ids}-who-err` : undefined} />
              {shown.delegatedTo && <span id={`${ids}-who-err`} className="field-error" role="alert">{shown.delegatedTo}</span>}
            </div>
          )}

          <div className="lbl">
            <span className="lbl-row">
              <label htmlFor={`${ids}-resp`}>Responsible</label>
              <InfoTip label="About the responsible member" text="A member of this organization who follows the task through. This is not delegation." />
            </span>
            <select id={`${ids}-resp`} className="field select" value={form.assigneeId} onChange={(e) => set('assigneeId')(e.target.value)}>
              <option value="">Nobody yet</option>
              {!knownAssignee && <option value={form.assigneeId}>{nameOf(form.assigneeId)} (no longer a member)</option>}
              {members.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          </div>

          <label className="lbl">Description
            <textarea className="field" rows={3} maxLength={TEXT_MAX} value={form.description} onChange={(e) => set('description')(e.target.value)} />
          </label>
          <div className="two-col">
            <DateField label="Due date" value={form.dueDate} onChange={set('dueDate')} />
            <DateField label="Follow up on" value={form.followUpDate} onChange={set('followUpDate')} />
          </div>
          <Segmented label="Priority" name={`${ids}-priority`} options={PRIORITY} value={form.priority} onChange={set('priority')} />

          <ErrorNote>{error}</ErrorNote>
          <div className="form-actions">
            <button type="submit" className="pill" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="pill pill-plain" disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        </form>

        <Comments task={task} />
        <History task={task} />

        {/* Owners and administrators edit and delete alike (canDeleteTask = canEditTask). */}
        <div className="manage-area">
          <button type="button" className="textlink danger" onClick={() => setDeleting(true)}>Delete task</button>
        </div>
        {deleting && <DeleteTaskDialog task={task} onCancel={() => setDeleting(false)} onDeleted={onReturn} />}
      </div>
    </Modal>
  );
}

function ViewTask({ task, onReturn }) {
  const personName = useAuthorName();
  const category = categoryOf(task);
  const rows = [
    ['Category', categoryLabel(category, delegatedToOf(task))],
    ['Responsible', task.assigneeId ? personName(task.assigneeId) : 'Nobody yet'],
    ['Due date', task.dueDate ? formatDue(task.dueDate) : 'None'],
    ['Follow up on', task.followUpDate ? formatDue(task.followUpDate) : 'None'],
    ['Priority', PRIORITY[task.priority] || PRIORITY.normal],
  ];
  return (
    <Modal title="Task" variant="panel" closeLabel="‹ Back" onClose={onReturn} page>
      <div className="panel-body">
        <section aria-label="Task" className="stack">
          <h1>{task.title}</h1>
          <Where task={task} />
          <dl className="task-facts">
            {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
          </dl>
          {task.description && <p className="preline task-desc">{task.description}</p>}
        </section>
        <Comments task={task} />
        <History task={task} />
      </div>
    </Modal>
  );
}

export default function TaskPanel() {
  const { taskId } = useParams();
  const { taskById, can } = useData();
  const back = useReturn();
  const task = taskById.get(taskId);

  if (!task) {
    return (
      <Modal title="Task" variant="panel" closeLabel="‹ Back" onClose={back} page>
        <div className="panel-body gone">
          <h1>This task isn't available.</h1>
          <p className="muted">It may have been deleted, or you're not in its organization.</p>
        </div>
      </Modal>
    );
  }
  // Keyed by task, so opening another task starts a fresh form.
  return canEditTask(can, task) ? <EditTask key={task.id} task={task} onReturn={back} /> : <ViewTask key={task.id} task={task} onReturn={back} />;
}
