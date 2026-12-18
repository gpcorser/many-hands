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

/**
 * "Needs my reply": conversations whose latest message came from the other participant, with no reply
 * from me since. Deterministic on the conversation summary (lastSenderId), so opening or reading a
 * conversation never changes it, and a successful reply (which makes me the last sender) clears it.
 * It does not try to judge whether a message actually asks for an answer.
 *
 * canReplyTo(otherUid): true while I can still send in that conversation (we share an organization).
 * Read-only historical conversations are left out.
 */
export function conversationsAwaitingReply(conversations, uid, canReplyTo = () => true) {
  return (conversations || []).filter((c) => {
    const ids = Array.isArray(c?.participantIds) ? c.participantIds : [];
    if (!ids.includes(uid)) return false;
    if (typeof c.lastSenderId !== 'string' || !c.lastSenderId || c.lastSenderId === uid) return false;
    if (!c.lastMessageId) return false;
    const other = ids.find((id) => id !== uid);
    return Boolean(other) && other === c.lastSenderId && canReplyTo(other);
  });
}

/** The visible badge text: hidden (null) at zero, capped at 99+. */
export const badgeText = (count) => (!count || count < 1 ? null : count > 99 ? '99+' : String(count));

/** Accessible name for the Messages navigation link. */
export function messagesLinkLabel(count) {
  if (!count) return 'Messages';
  return `Messages, ${count} ${count === 1 ? 'conversation' : 'conversations'} awaiting your reply`;
}
