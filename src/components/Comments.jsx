// Comments on a task, the same everywhere they appear. Every author gets the same layout: their display name,
// a colon and the comment, with the time in the same subdued style below. No photos, avatars or role styling,
// and the signed-in person is named like everyone else. Anyone in the task's organization can read and add
// comments (viewers included); authors edit and delete their own, and owners and administrators may delete any.
// Posting a comment is its own form and button, separate from the task's Save and Cancel.
import { useState } from 'react';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useComments, useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { TEXT_MAX } from '../lib/model.js';
import { canComment, canEditIn } from '../lib/permissions.js';
import { addComment, deleteComment, updateComment } from '../services/tasks.js';
import { ConfirmDialog, ErrorNote, formatWhen } from './ui.jsx';

/**
 * The author's display name: the real name for everyone, the signed-in person included (from their profile,
 * so it works in a Personal workspace too). Never "You".
 */
export function useAuthorName() {
  const { uid, personById, nameOf } = useData();
  const { member } = useAuth();
  return (authorId) => (authorId === uid ? member?.name || personById.get(uid)?.name || nameOf(authorId) : nameOf(authorId));
}

function Comment({ comment, authorName, mayDelete }) {
  const { uid } = useData();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [text, setText] = useState(comment.text);
  const { busy, error, run } = useAction();
  const mine = comment.authorId === uid;
  return (
    <li className="comment">
      {editing ? (
        <form className="comment-edit" aria-label="Edit comment" onSubmit={(e) => { e.preventDefault(); run(async () => { await updateComment(db, comment.id, text); setEditing(false); }); }}>
          <label className="lbl" htmlFor={`edit-${comment.id}`}>Your comment</label>
          <textarea id={`edit-${comment.id}`} className="field" rows={3} required maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row-gap">
            <button type="submit" className="pill pill-sm" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save comment'}</button>
            <button type="button" className="textlink small" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="comment-text"><strong className="comment-author">{authorName}</strong>: {comment.text}</p>
      )}
      <span className="comment-meta">
        <span className="comment-when">{formatWhen(comment.createdAt)}</span>
        {!editing && mine && (
          <button type="button" className="textlink small" onClick={() => { setText(comment.text); setEditing(true); }}
            aria-label={`Edit your comment from ${formatWhen(comment.createdAt)}`}>Edit</button>
        )}
        {!editing && (mine || mayDelete) && (
          <button type="button" className="textlink small danger" onClick={() => setDeleting(true)}
            aria-label={`Delete comment by ${authorName} from ${formatWhen(comment.createdAt)}`}>Delete</button>
        )}
      </span>
      <ErrorNote>{error}</ErrorNote>
      {deleting && (
        <ConfirmDialog title="Delete comment?" confirmLabel="Delete comment"
          onConfirm={() => deleteComment(db, comment.id)} onCancel={() => setDeleting(false)}>
          <p>The comment by <strong>{authorName}</strong> will be removed for everyone. This can’t be undone.</p>
          <blockquote className="confirm-quote">{comment.text}</blockquote>
        </ConfirmDialog>
      )}
    </li>
  );
}

export default function Comments({ task }) {
  const { uid, can } = useData();
  const authorName = useAuthorName();
  const comments = useComments(task);
  const [draft, setDraft] = useState('');
  const { busy, error, run } = useAction();
  const mayComment = canComment(can, task);
  const mayDeleteAny = canEditIn(can, task.orgId);
  return (
    <section aria-labelledby="h-comments" className="comments">
      <h2 id="h-comments">Comments</h2>
      {comments === null ? <p className="muted">Loading…</p> : comments.length ? (
        <ul className="comment-list">
          {comments.map((c) => <Comment key={c.id} comment={c} authorName={authorName(c.authorId)} mayDelete={mayDeleteAny} />)}
        </ul>
      ) : <p className="muted">No comments yet.</p>}
      {mayComment && (
        <form className="comment-form" aria-label="Add a comment" onSubmit={(e) => { e.preventDefault(); run(async () => { await addComment(db, uid, task, draft); setDraft(''); }); }}>
          <label className="sr-only" htmlFor="new-comment">Add a comment</label>
          <textarea id="new-comment" className="field" rows={2} required maxLength={TEXT_MAX} placeholder="Add a comment" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="pill" disabled={busy || !draft.trim()}>{busy ? 'Posting…' : 'Post comment'}</button>
        </form>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
