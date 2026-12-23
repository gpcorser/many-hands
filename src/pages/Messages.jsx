import { Link } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { friendlyError, useAction } from '../lib/errors.js';
import { markConversationRead, markConversationUnread } from '../services/chatReads.js';
import { Avatar, ErrorNote, InfoTip, formatWhen } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { PageBar } from '../components/Layout.jsx';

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
        <PersonAvatar uid={otherId} name={name} size={40} />
        {/* Name on the first line; time and preview share the second, so nothing squeezes the name. */}
        <span className="conversation-copy">
          <strong className="conversation-name">{unread && <span className="sr-only">Unread: </span>}{name}</strong>
          <span className="conversation-preview"><span className="conversation-time">{formatWhen(conversation.updatedAt)}</span> · {conversation.lastMessage || 'No messages yet'}</span>
          {readOnly && <span className="muted-sm">Read only: no shared organization</span>}
        </span>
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
      <PageBar title="Messages" sub={count > 0 ? <span role="status">{count} unread</span> : null}>
        <InfoTip label="About messages" text="Private conversations with members of your organizations. Opening a conversation marks it read; Mark unread brings the badge back." />
      </PageBar>
      <section className="page-body page-tight" aria-label="Your conversations">
        <div className="messages-list">
          <ErrorNote>{error}</ErrorNote>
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
