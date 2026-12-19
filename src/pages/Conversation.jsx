import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { sendChatMessage, subscribeToConversation, subscribeToMessages } from '../lib/chat.js';
import { friendlyError, useAction } from '../lib/errors.js';
import { Avatar, ErrorNote, formatWhen } from '../components/ui.jsx';
import { TopBar } from '../components/Layout.jsx';
import { MAX_CHAT_MESSAGE_LENGTH, markReadNeeded, newestIncomingAt } from '../lib/chat-contract.js';
import { markConversationRead, markConversationUnread } from '../services/chatReads.js';

// True while this page is actually on screen (not a background tab or a locked phone).
function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

export default function Conversation() {
  const { conversationId } = useParams();
  const { user } = useAuth();
  const { nameOf, personById, readStates } = useData();
  const navigate = useNavigate();
  const visible = usePageVisible();
  // Set by "Mark unread", so this page doesn't immediately mark it read again on the way out.
  const leaving = useRef(false);
  const marking = useRef(false);
  const unreadAction = useAction();
  const [conversation, setConversation] = useState(undefined);
  const [messages, setMessages] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState('');
  const endRef = useRef(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    setConversation(undefined);
    setMessages(null);
    setLoadError('');
    const onError = (reason) => {
      console.error(reason);
      setLoadError(friendlyError(reason));
    };
    const stopConversation = subscribeToConversation(conversationId, setConversation, onError);
    const stopMessages = subscribeToMessages(conversationId, setMessages, onError);
    return () => {
      stopConversation();
      stopMessages();
    };
  }, [conversationId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  // Opening the conversation marks what is loaded and on screen as read: up to the newest incoming
  // message in `messages`, not "now", so anything that arrives meanwhile stays unread until shown.
  const readState = readStates.get(conversationId);
  const seenUpTo = messages ? newestIncomingAt(messages, user.uid) : null;
  useEffect(() => {
    if (!messages || !conversation || !visible || leaving.current || marking.current) return;
    if (!markReadNeeded(readState, seenUpTo)) return;
    marking.current = true;
    markConversationRead(db, user.uid, conversationId, seenUpTo)
      .catch((e) => console.warn('Could not mark this conversation read:', e.code || e))
      .finally(() => { marking.current = false; });
  }, [messages, conversation, visible, readState, seenUpTo, conversationId, user.uid]);

  const markUnread = () => unreadAction.run(async () => {
    leaving.current = true;
    try {
      await markConversationUnread(db, user.uid, conversationId);
    } catch (e) {
      leaving.current = false;
      throw e;
    }
    navigate('/messages');
  });

  const otherId = conversation?.participantIds?.find((id) => id !== user.uid);
  const otherName = otherId ? nameOf(otherId) : 'Community member';
  // Messages can only be sent while you share an organization. Keep the conversation's own org if it
  // still applies; otherwise use another one you share (the rules re-check this).
  const shared = (otherId && personById.get(otherId)?.orgIds) || [];
  const sendOrgId = shared.includes(conversation?.orgId) ? conversation.orgId : shared[0];
  const post = (event) => {
    event.preventDefault();
    run(async () => {
      await sendChatMessage(conversationId, user.uid, draft, sendOrgId);
      setDraft('');
    });
  };

  if (loadError || conversation === null) {
    return (
      <>
        <TopBar><Link to="/messages" className="topbar-back">‹ Messages</Link>Conversation</TopBar>
        <section className="hero">
          <h1 className="display-sm">This conversation isn’t available.</h1>
          <p className="muted">{loadError || 'It may have been removed or you may not be a participant.'}</p>
          <Link to="/messages" className="textlink">Back to messages</Link>
        </section>
      </>
    );
  }

  return (
    <>
      <TopBar>
        <Link to="/messages" className="topbar-back">‹ Messages</Link>
        <span className="topbar-title">{conversation ? otherName : 'Conversation'}</span>
      </TopBar>
      <section className="band band-alt chat-band" aria-label={`Conversation with ${otherName}`}>
        <div className="band-inner chat-inner">
          {otherId && (
            <div className="chat-member">
              <Avatar id={otherId} name={otherName} size={40} />
              <strong>{otherName}</strong>
              <button type="button" className="textlink small chat-unread" disabled={unreadAction.busy} onClick={markUnread}>Mark unread</button>
            </div>
          )}
          <ErrorNote>{unreadAction.error}</ErrorNote>
          <div className="chat-log" role="log" aria-label="Chat history" aria-live="polite">
            {messages === null ? (
              <p className="empty">Loading messages…</p>
            ) : messages.length ? (
              <ol className="chat-message-list">
                {messages.map((message) => {
                  const mine = message.senderId === user.uid;
                  return (
                    <li key={message.id} className={`chat-message${mine ? ' mine' : ''}`}>
                      <div className="chat-bubble">
                        <p>{message.text}</p>
                        <span>{mine ? 'You' : otherName} · {formatWhen(message.createdAt)}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="empty">No messages yet. Send the first one.</p>
            )}
            <div ref={endRef} />
          </div>
          {conversation && !sendOrgId ? (
            <p className="note-box" role="status">
              You and {otherName} no longer share an organization, so you can't send new messages. Earlier messages are kept here.
            </p>
          ) : (
          <form className="chat-compose" aria-label="Send a message" onSubmit={post}>
            <label className="sr-only" htmlFor="chat-draft">Message</label>
            <textarea
              id="chat-draft"
              className="field"
              rows={2}
              required
              maxLength={MAX_CHAT_MESSAGE_LENGTH}
              placeholder={`Message ${otherName}`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" className="pill" disabled={busy || !conversation || !draft.trim()}>Send</button>
          </form>
          )}
          <ErrorNote>{error}</ErrorNote>
        </div>
      </section>
    </>
  );
}
