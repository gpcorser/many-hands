// Read / unread state for private messages. Each person's state is their own document,
//   chatReads/{uid}/conversations/{conversationId} = { readUpTo, markedUnread, updatedAt }
// which only they can read or write (firestore.rules), so it syncs across their devices and the other
// participant can neither see nor change it. The rules are in chat-contract.js.
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { laterInstant, markReadNeeded } from '../lib/chat-contract.js';
import { requireOnline } from './common.js';

const readRef = (db, uid, conversationId) => doc(db, 'chatReads', uid, 'conversations', conversationId);

/** All of my read states as a Map(conversationId -> state): one small listener for the badge and list. */
export function watchReadStates(db, uid, onChange, onError) {
  return onSnapshot(
    collection(db, 'chatReads', uid, 'conversations'),
    (snapshot) => onChange(new Map(snapshot.docs.map((d) => [d.id, d.data()]))),
    onError,
  );
}

/**
 * Marks a conversation read up to `at`: the createdAt of the newest incoming message I have seen (or,
 * from the list, the summary's updatedAt, which is the latest message's time). Never "now", so a
 * message that arrives meanwhile is newer and stays unread. In a transaction, so two devices marking
 * at once can only move the read point forward. Also clears "Mark unread".
 * Returns false when there was nothing to change (no write).
 */
export async function markConversationRead(db, uid, conversationId, at) {
  requireOnline();
  const ref = readRef(db, uid, conversationId);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists() ? snapshot.data() : null;
    if (!markReadNeeded(current, at)) return false;
    transaction.set(ref, {
      readUpTo: laterInstant(at || null, current?.readUpTo || null) || null,
      markedUnread: false,
      updatedAt: serverTimestamp(),
    });
    return true;
  });
}

/** "Mark unread": stays unread until I open the conversation again or choose Mark read. */
export async function markConversationUnread(db, uid, conversationId) {
  requireOnline();
  const ref = readRef(db, uid, conversationId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    transaction.set(ref, {
      readUpTo: (snapshot.exists() && snapshot.data().readUpTo) || null,
      markedUnread: true,
      updatedAt: serverTimestamp(),
    });
  });
}
