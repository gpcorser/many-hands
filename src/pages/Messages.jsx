import { Link } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { friendlyError, useAction } from '../lib/errors.js';
import { markConversationRead, markConversationUnread } from '../services/chatReads.js';
import { Avatar, ErrorNote, formatWhen } from '../components/ui.jsx';
import { TopBar } from '../components/Layout.jsx';

const latestFirst = (a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0);

function ConversationRow({ conversation, uid, unread }) {
  const { nameOf, canReplyTo } = useData();
  const { busy, error, run } = useAction();
  const otherId = Array.isArray(conversation.participantIds) ? conversation.participantIds.find((id) => id !== uid) : null;
  const name = nameOf(otherId);
  const readOnly = otherId && !canReplyTo(otherId);
  // Mark read up to the latest message this list has seen, never "now": a newer message stays unread.
  const toggle = () => run(() => (unread
    ? markConversationRead(db, uid, conversation.id, conversation.updatedAt || null)
    : markConversationUnread(db, uid, conversation.id)));
  return (
    <li className={`conversation-row${unread ? ' is-unread' : ''}`}>
      <Link to={`/messages/${conversation.id}`} className="conversation-link">
        <span className="unread-dot" aria-hidden="true" />
        <Avatar id={otherId} name={name} size={48} />
        <span className="conversation-copy">
          <strong>{unread && <span className="sr-only">Unread: </span>}{name}</strong>
          <span className="conversation-preview">{conversation.lastMessage || 'No messages yet'}</span>
          {readOnly && <span className="muted-sm">Read only: no shared organization</span>}
        </span>
        <span className="conversation-time">{formatWhen(conversation.updatedAt)}</span>
      </Link>
      <button type="button" className="textlink small conversation-mark" disabled={busy} onClick={toggle}
        aria-label={`${unread ? 'Mark read' : 'Mark unread'}: ${name}`}>
        {unread ? 'Mark read' : 'Mark unread'}
      </button>
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

export default function Messages() {
  const { user } = useAuth();
  const { conversations, conversationsError, unreadIds } = useData();
  const error = conversationsError ? friendlyError(conversationsError) : '';
  const count = unreadIds.size;

  return (
    <>
      <TopBar>Messages</TopBar>
      <section className="hero enter">
        <h1 className="display">Messages.</h1>
        <p className="lede">Private conversations with people in your organizations.</p>
      </section>
      <section className="band band-alt band-fill" aria-label="Your conversations">
        <div className="band-inner messages-list">
          <ErrorNote>{error}</ErrorNote>
          {count > 0 && <p className="muted-sm" role="status">{count} unread</p>}
          {conversations === null ? (
            !error && <p className="empty">Loading conversations…</p>
          ) : conversations.length ? (
            <ul className="conversation-list">
              {[...conversations].sort(latestFirst).map((conversation) => (
                <ConversationRow key={conversation.id} conversation={conversation} uid={user.uid} unread={unreadIds.has(conversation.id)} />
              ))}
            </ul>
          ) : (
            <p className="empty">No conversations yet. Open a member profile and choose Message to start one.</p>
          )}
        </div>
      </section>
    </>
  );
}
