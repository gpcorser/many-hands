import { useState } from 'react';
import { categoryOf, delegatedToOf } from '../lib/categories.js';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useActivity, useComments, useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { DELEGATED_TO_MAX, PRIORITY, TEXT_MAX, TITLE_MAX } from '../lib/model.js';
import { canAssignOthers, canClaim, canDeleteTask, canEditTask, canGiveBack, isMemberOf } from '../lib/permissions.js';
import {
  addComment, assignTask, claimTask, deleteComment, deleteTask, editTask, giveBack, needHelp, postUpdate, updateComment,
} from '../services/tasks.js';
import {
  Avatar, ConfirmRow, DateField, DueBadge, ErrorNote, FollowUpBadge, LockNote, Modal, PriorityBadge, Segmented, StatusBadge, firstName, formatWhen,
  useUnsaved,
} from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { hasUnsavedChanges } from '../lib/forms.js';
import { confirmLeave } from '../lib/unsaved.js';
import { canGoBack } from '../components/Layout.jsx';
import { formatDue } from '../lib/dates.js';
import { StatusPicker, StatusUndoBar, useStatusChange } from '../components/StatusUndo.jsx';

const millis = (x) => x.createdAt?.toMillis?.() ?? Date.now();

function Comment({ comment }) {
  const { uid, nameOf } = useData();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [text, setText] = useState(comment.text);
  const { busy, error, run } = useAction();
  const mine = comment.authorId === uid;
  const name = nameOf(comment.authorId);
  return (
    <li className="comment">
      <div className="comment-head">
        <PersonAvatar uid={comment.authorId} name={name} orgId={comment.orgId} size={32} />
        <span className="comment-who">
          <strong>{name}</strong>
          <span>{formatWhen(comment.createdAt)}</span>
        </span>
        {mine && !editing && !confirming && (
          <span className="comment-actions">
            <button type="button" className="textlink small" onClick={() => { setText(comment.text); setEditing(true); }}>Edit</button>
            <button type="button" className="textlink small danger" onClick={() => setConfirming(true)}>Delete</button>
          </span>
        )}
      </div>
      {editing ? (
        <form className="comment-edit" aria-label="Edit comment" onSubmit={(e) => { e.preventDefault(); run(async () => { await updateComment(db, comment.id, text); setEditing(false); }); }}>
          <label className="sr-only" htmlFor={`edit-${comment.id}`}>Comment</label>
          <textarea id={`edit-${comment.id}`} className="field" rows={3} required maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row-gap">
            <button type="submit" className="pill pill-sm" disabled={busy}>Save</button>
            <button type="button" className="textlink small" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="comment-text">{comment.text}</p>
      )}
      {confirming && (
        <ConfirmRow question="Delete this comment?" busy={busy} onConfirm={() => run(() => deleteComment(db, comment.id))} onCancel={() => setConfirming(false)} />
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

const ACTIVITY_TONE = { help: 'tone-thin', update: 'tone-open', status: 'tone-todo' };

function ActivityItem({ entry }) {
  const { nameOf } = useData();
  return (
    <li className={`activity${entry.type === 'help' ? ' is-help' : ''}`}>
      <span className={`activity-dot ${ACTIVITY_TONE[entry.type] || 'tone-todo'}`} aria-hidden="true" />
      <span className="activity-text">
        <strong>{nameOf(entry.actorId)}</strong>
        {entry.type === 'help' ? ' asked for help: ' : entry.type === 'update' ? ' posted an update: ' : ' · '}
        <span className={entry.type === 'help' || entry.type === 'update' ? 'activity-quote' : ''}>{entry.text}</span>
        <span className="muted-sm activity-when">{formatWhen(entry.createdAt)}</span>
      </span>
    </li>
  );
}

function Timeline({ task }) {
  const { uid, can } = useData();
  // Everyone in the organization can read the history; commenting needs a place on the project.
  const canComment = isMemberOf(can, task);
  const comments = useComments(task);
  const activity = useActivity(task);
  const [draft, setDraft] = useState('');
  const { busy, error, run } = useAction();
  const items = [
    ...(comments || []).map((c) => ({ kind: 'comment', item: c })),
    ...(activity || []).map((a) => ({ kind: 'activity', item: a })),
  ].sort((a, b) => millis(a.item) - millis(b.item));

  return (
    <section aria-labelledby="h-history" className="comments">
      <h2 id="h-history">Updates and comments</h2>
      {comments === null || activity === null ? <p className="muted">Loading…</p> : items.length ? (
        <ul className="comment-list">
          {items.map(({ kind, item }) => (kind === 'comment'
            ? <Comment key={`c-${item.id}`} comment={item} />
            : <ActivityItem key={`a-${item.id}`} entry={item} />))}
        </ul>
      ) : <p className="muted">Nothing yet.</p>}
      {canComment ? (
        <form className="comment-form" aria-label="Add a comment" onSubmit={(e) => { e.preventDefault(); run(async () => { await addComment(db, uid, task, draft); setDraft(''); }); }}>
          <label className="sr-only" htmlFor="new-comment">Add a comment</label>
          <input id="new-comment" className="field" type="text" required maxLength={TEXT_MAX} placeholder="Add a comment" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="pill" disabled={busy || !draft.trim()}>Post</button>
        </form>
      ) : <p className="muted-sm">Only members of this task's project can comment.</p>}
      <ErrorNote>{error}</ErrorNote>
      <span className="muted-sm">Everyone in this organization can see these. Many Hands doesn't send notifications, so mention it to the person if it's urgent.</span>
    </section>
  );
}

// A progress note ("Post update") or a help request ("Need help"). Neither changes the status;
// a help request can also mark the task Waiting, but only when that box is ticked.
function NoteForm({ label, placeholder, submitLabel, offerWaiting, task, onSubmit, onCancel }) {
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <form className="note-form" onSubmit={(e) => { e.preventDefault(); run(async () => { await onSubmit(text.trim(), { markWaiting: waiting }); onCancel(); }); }}>
      <label className="lbl">{label}
        <textarea className="field" rows={3} autoFocus maxLength={500} required placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {offerWaiting && task.status !== 'waiting' && (
        <label className="check-row">
          <input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} />
          Also set status to Waiting
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !text.trim()}>{busy ? 'Saving…' : submitLabel}</button>
        <button type="button" className="textlink" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function EditDetails({ task, onDone }) {
  const { uid } = useData();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || '');
  const [dueDate, setDueDate] = useState(task.dueDate || '');
  const [followUpDate, setFollowUpDate] = useState(task.followUpDate || '');
  const [priority, setPriority] = useState(PRIORITY[task.priority] ? task.priority : 'normal');
  const { busy, error, run } = useAction();
  const initial = {
    title: task.title, description: task.description || '', dueDate: task.dueDate || '', followUpDate: task.followUpDate || '',
    priority: PRIORITY[task.priority] ? task.priority : 'normal',
  };
  const dirty = hasUnsavedChanges(initial, { title, description, dueDate, followUpDate, priority });
  useUnsaved(dirty && !busy);
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await editTask(db, uid, task, {
        title: title.trim(), description: description.trim(), dueDate: dueDate || null, followUpDate: followUpDate || null, priority,
      });
      onDone();
    });
  };
  return (
    <form className="note-form" aria-label="Edit task" onSubmit={save}>
      <label className="lbl">Title
        <input className="field" required maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="lbl">Description
        <textarea className="field" rows={3} maxLength={TEXT_MAX} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className="two-col">
        <DateField label="Due date" value={dueDate} onChange={setDueDate} />
        <DateField label="Follow up on" value={followUpDate} onChange={setFollowUpDate} />
      </div>
      <Segmented label="Priority" name="edit-priority" options={PRIORITY} value={priority} onChange={setPriority} />
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="textlink" onClick={() => { if (confirmLeave()) onDone(); }}>Cancel</button>
      </div>
    </form>
  );
}

function AssignPicker({ task }) {
  const { uid, roster } = useData();
  const members = roster(task.projectId);
  const { busy, error, run } = useAction();
  const known = members.some((m) => m.uid === task.assigneeId);
  return (
    <div className="stack-xs">
      <label className="lbl">Responsible
        <select
          className="field select"
          value={task.assigneeId || ''}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value || null;
            const name = members.find((m) => m.uid === next)?.name;
            run(() => assignTask(db, uid, task, next, name));
          }}
        >
          <option value="">Nobody yet</option>
          {!known && task.assigneeId && <option value={task.assigneeId}>Someone no longer in this project</option>}
          {members.map((m) => <option key={m.uid} value={m.uid}>{m.uid === uid ? `${m.name} (you)` : m.name}</option>)}
        </select>
        <span className="hint">Only members of this project can be chosen.</span>
      </label>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

/**
 * "Who is doing it?": delegates the task to someone outside Many Hands. Saves status Waiting with their name,
 * recorded in the history with Undo (services/tasks.js setCategory). The Many Hands assignee is unchanged
 * and stays responsible for following up. Opened again on a delegated task, it changes the name.
 */
function DelegateForm({ task, onDone }) {
  const { changeCategory } = useStatusChange();
  const [name, setName] = useState(delegatedToOf(task));
  const { busy, error, run } = useAction();
  const dirty = name.trim() !== delegatedToOf(task);
  useUnsaved(dirty && !busy);
  return (
    <form className="note-form delegate-form" aria-label="Delegate outside Many Hands" onSubmit={(e) => {
      e.preventDefault();
      run(async () => { await changeCategory(task, 'delegated', { delegatedTo: name.trim() }); onDone(); });
    }}>
      <label className="lbl">Who is doing it?
        <input className="field" autoFocus required maxLength={DELEGATED_TO_MAX} placeholder="e.g. Ace Plumbing, or the county office"
          value={name} onChange={(e) => setName(e.target.value)} />
        <span className="hint">Someone outside Many Hands. Everyone in this organization can see the name.</span>
      </label>
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="textlink" onClick={() => { if (confirmLeave()) onDone(); }}>Cancel</button>
      </div>
    </form>
  );
}

/** "Delegated to … (outside Many Hands)", and who in Many Hands follows up. */
function DelegationNote({ task, assigneeName, mine }) {
  const name = delegatedToOf(task);
  if (!name) return null;
  if (categoryOf(task) === 'done') return <p className="delegated-note">Was delegated to <strong>{name}</strong> (outside Many Hands).</p>;
  if (categoryOf(task) !== 'delegated') return null;
  const followUp = !assigneeName ? 'Nobody in Many Hands is following up yet.'
    : mine ? 'You are responsible for following up.' : `${assigneeName} is responsible for following up.`;
  return <p className="delegated-note">Delegated to <strong>{name}</strong> (outside Many Hands). {followUp}</p>;
}

export default function TaskPanel() {
  const { taskId } = useParams();
  const { uid, taskById, projectById, nameOf, can } = useData();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState(null); // 'update' | 'help' | 'edit' | 'delete' | 'delegate'
  const { busy, error, setError, run } = useAction();
  // Back to the page underneath: the previous history entry when there is one, else Today (opened directly).
  // Unsaved edits are confirmed first.
  const close = () => {
    if (!confirmLeave()) return;
    if (location.state?.backgroundLocation && canGoBack()) navigate(-1);
    else navigate('/');
  };
  const task = taskById.get(taskId);

  if (!task) {
    return (
      <Modal title="Task" variant="panel" closeLabel="‹ Back" onClose={close} page>
        <div className="panel-body gone">
          <h1>This task isn't available.</h1>
          <p className="muted">It may have been deleted, or you're not in its organization.</p>
        </div>
      </Modal>
    );
  }

  const project = projectById.get(task.projectId);
  const mine = task.assigneeId === uid;
  const assigneeName = task.assigneeId ? nameOf(task.assigneeId) : null;
  const editable = canEditTask(can, task);
  const done = task.status === 'done';

  return (
    <Modal title={task.title} variant="panel" closeLabel="‹ Back" onClose={close} page>
      <div className="panel-body">
        <section aria-label="Task" className="stack">
          <div className="row-badges">
            <StatusBadge task={task} />
            <DueBadge item={task} />
            <FollowUpBadge item={task} />
            <PriorityBadge priority={task.priority} />
          </div>
          <h1>{task.title}</h1>
          {project && <span className="muted-sm">In <Link to={`/projects/${project.id}`} className="ent-project">{project.name}</Link></span>}

          {task.assigneeId ? (
            <Link to={mine ? '/me' : `/people/${task.assigneeId}?org=${encodeURIComponent(task.orgId)}`} className="assignee-chip">
              <PersonAvatar uid={task.assigneeId} name={assigneeName} orgId={task.orgId} size={36} />
              {mine ? 'You are responsible' : `${assigneeName} is responsible`}
            </Link>
          ) : (
            <div className="take-box">
              <span className="muted">Nobody is responsible yet.</span>
              {canClaim(can, task) && (
                <button type="button" className="pill pill-sm" disabled={busy} onClick={() => run(() => claimTask(db, uid, task))}>
                  {busy ? 'Taking…' : "I'll do it"}
                </button>
              )}
            </div>
          )}

          <DelegationNote task={task} assigneeName={assigneeName} mine={mine} />
          {editable && <StatusPicker task={task} onError={setError} onDelegate={() => { setError(''); setMode('delegate'); }} />}
          {mode === 'delegate' && <DelegateForm task={task} onDone={() => setMode(null)} />}
          <StatusUndoBar inline taskId={task.id} />
          {editable && !mode && (
            <div className="action-bar" role="group" aria-label="Task actions">
              <button type="button" className="pill pill-plain" onClick={() => setMode('update')}>Post update</button>
              <button type="button" className="pill pill-plain" onClick={() => setMode('help')}>Need help</button>
            </div>
          )}
          {mode === 'update' && (
            <NoteForm task={task} label="What's the latest?" placeholder="e.g. Called the caterer, waiting to hear back" submitLabel="Post update"
              onSubmit={(text) => postUpdate(db, uid, task, text)} onCancel={() => setMode(null)} />
          )}
          {mode === 'help' && (
            <NoteForm task={task} offerWaiting label="What do you need help with?" placeholder="e.g. Need a second driver on Saturday" submitLabel="Ask for help"
              onSubmit={(text, opts) => needHelp(db, uid, task, text, opts)} onCancel={() => setMode(null)} />
          )}
          <ErrorNote>{error}</ErrorNote>

          <div className="desc-card">
            <span className="field-label">Description</span>
            <p className="preline">{task.description || 'No description.'}</p>
            <span className="muted-sm">
              Created by {nameOf(task.createdBy)} · {formatWhen(task.createdAt)}
              {task.assignedBy && task.assigneeId && task.assignedBy !== task.assigneeId && ` · assigned by ${nameOf(task.assignedBy)}`}
              {task.followUpDate && ` · follow up ${formatDue(task.followUpDate)}`}
            </span>
          </div>

          {canAssignOthers(can, task) && <AssignPicker task={task} />}

          {mode === 'edit' && <EditDetails task={task} onDone={() => setMode(null)} />}
          {mode === 'delete' && (
            <ConfirmRow question="Delete this task for everyone in the project?" busy={busy}
              onConfirm={() => run(async () => { await deleteTask(db, task.id); close(); })} onCancel={() => setMode(null)} />
          )}
          {!mode && (editable || canGiveBack(can, task) || canDeleteTask(can, task)) && (
            <div className="row-gap">
              {editable && <button type="button" className="textlink" onClick={() => setMode('edit')}>Edit details</button>}
              {canGiveBack(can, task) && !done && (
                <button type="button" className="textlink" disabled={busy} onClick={() => run(() => giveBack(db, uid, task))}>Give it back</button>
              )}
              {canDeleteTask(can, task) && <button type="button" className="textlink danger" onClick={() => setMode('delete')}>Delete</button>}
            </div>
          )}
          {!isMemberOf(can, task) && (
            <div className="lock-box"><LockNote>You can see this task because you're in its organization. Only members of {project?.name || 'its project'} can take, change or comment on it.</LockNote></div>
          )}
          {!editable && isMemberOf(can, task) && task.assigneeId && (
            <div className="lock-box"><LockNote>Only {firstName(assigneeName)} or a project manager can change this task. You can still comment.</LockNote></div>
          )}
        </section>
        <Timeline task={task} />
      </div>
    </Modal>
  );
}
