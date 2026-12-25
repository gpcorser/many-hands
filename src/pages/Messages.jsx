import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { friendlyError, useAction } from '../lib/errors.js';
import { markConversationRead, markConversationUnread } from '../services/chatReads.js';
import { ErrorNote, Icons, InfoTip, formatWhen } from '../components/ui.jsx';
import InvitationCard from '../components/Invitation.jsx';
import ComposeMessage from '../components/Compose.jsx';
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

// Invitations are found by the signed-in person's VERIFIED email. Until then, say so and offer the check.
function VerifyNote() {
  const { refreshVerification } = useAuth();
  const { busy, error, run } = useAction();
  const [note, setNote] = useState('');
  return (
    <div className="muted-sm invite-verify">
      <p>
        Invitations to join an organization appear here once your email is confirmed.{' '}
        <Link to="/invites" className="textlink">Confirm your email</Link>
      </p>
      <button type="button" className="textlink small" disabled={busy}
        onClick={() => run(async () => { setNote(await refreshVerification() ? '' : 'Not confirmed yet. Open the link in the email, then try again.'); })}>
        I've confirmed it
      </button>
      {note && <p role="status">{note}</p>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

export default function Messages() {
  const { user } = useAuth();
  const { conversations, conversationsError, unreadIds, invitations, emailVerified } = useData();
  const [composing, setComposing] = useState(false);
  const [note, setNote] = useState(null); // { text, conversationId? }
  const error = conversationsError ? friendlyError(conversationsError) : '';
  const count = unreadIds.size + invitations.length;

  return (
    <>
      <PageBar title="Messages" sub={count > 0 ? <span role="status">{count} unread</span> : null}>
        <InfoTip label="About messages" text="Private conversations with members of your organizations, and invitations to join one. Opening a conversation marks it read; Mark unread brings the badge back. An invitation stays here until you accept or decline it." />
        <button type="button" className="icon-btn compose-btn" aria-label="New message" aria-haspopup="dialog" onClick={() => { setNote(null); setComposing(true); }}>
          <Icons.plus />
        </button>
      </PageBar>
      <section className="page-body page-tight" aria-label="Your messages">
        <div className="messages-list">
          {note && (
            <p role="status" className="note-box">
              {note.text}{note.conversationId && <> <Link to={`/messages/${note.conversationId}`} className="textlink">Open conversation</Link></>}
            </p>
          )}
          {/* Invitations first, marked as invitations so they never look like a conversation. */}
          {invitations.length > 0 && (
            <section aria-labelledby="h-invitations" className="invite-section">
              <h2 id="h-invitations" className="section-title">Invitations<span className="count">{invitations.length}</span></h2>
              <ul className="conversation-list">
                {invitations.map((invite) => (
                  <InvitationCard key={invite.id} invite={invite} className="choice choice-tight invite-row"
                    onDeclined={(inv) => setNote({ text: `Declined the invitation to ${inv.orgName}.` })} />
                ))}
              </ul>
            </section>
          )}
          {!emailVerified && <VerifyNote />}
          {invitations.length > 0 && <h2 className="section-title">Conversations</h2>}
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
            <p className="empty">No conversations yet. Choose + to message a member.</p>
          )}
        </div>
      </section>
      {composing && (
        <ComposeMessage onClose={() => setComposing(false)}
          onSent={({ conversationId, name }) => setNote({ text: `Message sent to ${name}.`, conversationId })} />
      )}
    </>
  );
}
