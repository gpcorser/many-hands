export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export function conversationIdFor(uidA, uidB) {
  if (typeof uidA !== 'string' || !uidA.trim() || typeof uidB !== 'string' || !uidB.trim() || uidA === uidB) {
    throw Object.assign(new Error('A conversation needs two different members.'), { code: 'app/invalid-conversation' });
  }
  return [uidA, uidB]
    .sort()
    .map((uid) => encodeURIComponent(uid).replace(/~/g, '%7E'))
    .join('~');
}

// ---- read / unread ----
// Each person's read state for a conversation is their own document,
//   chatReads/{uid}/conversations/{conversationId} = { readUpTo, markedUnread, updatedAt }
// readable and writable only by them (firestore.rules), so it syncs across their devices and nobody
// else can see or change it.
//
//   readUpTo      the createdAt of the newest INCOMING message they have actually seen (a message
//                 timestamp, never "now"), or null. It only ever moves forward.
//   markedUnread  true after "Mark unread"; cleared by opening the conversation or "Mark read".
//
// A conversation is unread when it is marked unread, or when its latest message is from the other
// person and is newer than readUpTo. The conversation summary's updatedAt is the latest message's
// createdAt (the rules require it), so the badge needs only the summaries, never the message histories.
// Because readUpTo is a message time and not the time of marking, a message that arrives while an
// older one is being marked read is still newer than readUpTo, so it stays unread.
//
// No read document yet (every conversation from before this feature) means nothing has been read:
// it is unread if the latest message is from the other person. That is the set the old "awaiting
// your reply" badge showed (plus read-only conversations, which it left out), so the count barely
// changes at release, and opening a conversation once clears it.

const parts = (t) => (t && typeof t.seconds === 'number' ? [t.seconds, t.nanoseconds || 0] : null);
/** Compares Firestore Timestamps (or plain { seconds, nanoseconds }) exactly: -1, 0, 1. Null sorts first. */
export function compareInstants(a, b) {
  const x = parts(a);
  const y = parts(b);
  if (!x && !y) return 0;
  if (!x) return -1;
  if (!y) return 1;
  return Math.sign(x[0] - y[0] || x[1] - y[1]);
}
export const laterInstant = (a, b) => (compareInstants(a, b) >= 0 ? a : b);

export function isConversationUnread(conversation, uid, readState) {
  if (!conversation) return false;
  if (readState?.markedUnread === true) return true;
  const sender = conversation.lastSenderId;
  if (!conversation.lastMessageId || typeof sender !== 'string' || !sender || sender === uid) return false;
  const ids = Array.isArray(conversation.participantIds) ? conversation.participantIds : [];
  if (!ids.includes(uid) || !ids.includes(sender)) return false;
  if (!parts(readState?.readUpTo)) return true;
  // A summary still waiting for its server time can only be someone else's brand-new message.
  if (!parts(conversation.updatedAt)) return true;
  return compareInstants(conversation.updatedAt, readState.readUpTo) > 0;
}

/** readStates: Map or object of conversationId -> read state. */
export function unreadConversations(conversations, uid, readStates) {
  const get = (id) => (readStates instanceof Map ? readStates.get(id) : readStates?.[id]);
  return (conversations || []).filter((c) => c && isConversationUnread(c, uid, get(c.id)));
}

/**
 * The read point after seeing these messages: the newest createdAt among the OTHER person's loaded
 * messages. Messages still waiting for a server time are skipped (they can only be mine).
 */
export function newestIncomingAt(messages, uid) {
  let newest = null;
  for (const m of messages || []) {
    if (!m || m.senderId === uid || !parts(m.createdAt)) continue;
    if (!newest || compareInstants(m.createdAt, newest) > 0) newest = m.createdAt;
  }
  return newest;
}

/** Whether marking read up to `at` would change anything. */
export function markReadNeeded(readState, at) {
  if (readState?.markedUnread === true) return true;
  if (!parts(at)) return false;
  return compareInstants(at, readState?.readUpTo) > 0;
}

/** The visible badge text: hidden (null) at zero, capped at 99+. */
export const badgeText = (count) => (!count || count < 1 ? null : count > 99 ? '99+' : String(count));

/** Accessible name for the Messages navigation link. */
export function messagesLinkLabel(count) {
  if (!count) return 'Messages';
  return `Messages, ${count} unread ${count === 1 ? 'conversation' : 'conversations'}`;
}
