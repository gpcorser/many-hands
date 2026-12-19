import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationIdFor } from '../src/lib/chat-contract.js';

test('conversation IDs are stable regardless of participant order', () => {
  assert.equal(conversationIdFor('alice', 'bob'), conversationIdFor('bob', 'alice'));
});

test('conversation IDs safely encode participant IDs', () => {
  assert.equal(conversationIdFor('a~b', 'c'), 'a%7Eb~c');
});

test('a member cannot start a conversation with themself or a missing uid', () => {
  assert.throws(() => conversationIdFor('alice', 'alice'), { code: 'app/invalid-conversation' });
  assert.throws(() => conversationIdFor('', 'bob'), { code: 'app/invalid-conversation' });
});

// ---- Messages: read / unread ----
import {
  badgeText, compareInstants, isConversationUnread, laterInstant, markReadNeeded, messagesLinkLabel, newestIncomingAt, unreadConversations,
} from '../src/lib/chat-contract.js';

const ts = (seconds, nanoseconds = 0) => ({ seconds, nanoseconds });
// A summary: the latest message's time is updatedAt (the rules require it).
const conv = (id, lastSenderId, at = ts(100), extra = {}) => ({
  id, participantIds: ['me', id].sort(), lastSenderId, lastMessageId: lastSenderId ? `m${at?.seconds ?? "new"}` : null,
  lastMessage: lastSenderId ? 'hi' : '', updatedAt: at, ...extra,
});

test('instants compare exactly, down to the nanosecond; null sorts first', () => {
  assert.equal(compareInstants(ts(1, 5), ts(1, 6)), -1);
  assert.equal(compareInstants(ts(2), ts(1, 999)), 1);
  assert.equal(compareInstants(ts(3, 3), ts(3, 3)), 0);
  assert.equal(compareInstants(null, ts(0)), -1);
  assert.deepEqual(laterInstant(ts(5), ts(4)), ts(5));
  assert.deepEqual(laterInstant(null, ts(4)), ts(4));
});

test('unread: an incoming latest message newer than my read point', () => {
  assert.equal(isConversationUnread(conv('ann', 'ann', ts(100)), 'me', { readUpTo: ts(99) }), true);
  assert.equal(isConversationUnread(conv('ann', 'ann', ts(100)), 'me', { readUpTo: ts(100) }), false);
  assert.equal(isConversationUnread(conv('ann', 'ann', ts(100, 1)), 'me', { readUpTo: ts(100) }), true, 'nanoseconds count');
});

test('unread: my own latest message never makes it unread for me; empty conversations are read', () => {
  assert.equal(isConversationUnread(conv('ann', 'me', ts(100)), 'me', null), false);
  assert.equal(isConversationUnread(conv('ann', null), 'me', null), false);
});

test('unread: no read record yet (conversations from before this feature) means unread if the latest is incoming', () => {
  assert.equal(isConversationUnread(conv('ann', 'ann'), 'me', undefined), true);
  assert.equal(isConversationUnread(conv('ann', 'ann'), 'me', { readUpTo: null, markedUnread: false }), true);
});

test('unread: Mark unread wins until cleared, even with nothing new', () => {
  assert.equal(isConversationUnread(conv('ann', 'me'), 'me', { readUpTo: ts(100), markedUnread: true }), true);
  assert.equal(isConversationUnread(conv('ann', null), 'me', { markedUnread: true }), true);
});

test('unread: malformed or foreign summaries are ignored', () => {
  assert.equal(isConversationUnread(null, 'me', null), false);
  assert.equal(isConversationUnread({ id: 'x~y', participantIds: ['x', 'y'], lastSenderId: 'x', lastMessageId: 'm', updatedAt: ts(1) }, 'me', null), false);
  assert.equal(isConversationUnread(conv('ann', 'stranger'), 'me', null), false);
  assert.equal(isConversationUnread(conv('ann', 'ann', null), 'me', { readUpTo: ts(5) }), true, 'a just-arrived message with no server time yet');
});

test('the badge counts conversations, from summaries plus my read states (Map or object)', () => {
  const list = [conv('ann', 'ann', ts(10)), conv('bob', 'me', ts(10)), conv('cy', 'cy', ts(10)), conv('dee', 'dee', ts(20))];
  const states = new Map([['cy', { readUpTo: ts(10) }], ['dee', { readUpTo: ts(10) }], ['bob', { markedUnread: true }]]);
  assert.deepEqual(unreadConversations(list, 'me', states).map((c) => c.id), ['ann', 'bob', 'dee']);
  assert.deepEqual(unreadConversations(list, 'me', { cy: { readUpTo: ts(10) } }).map((c) => c.id), ['ann', 'dee']);
  assert.deepEqual(unreadConversations(null, 'me', new Map()), []);
});

test('reading marks only what was loaded: the newest INCOMING message time, never mine or pending ones', () => {
  const messages = [
    { senderId: 'ann', createdAt: ts(10) }, { senderId: 'me', createdAt: ts(30) },
    { senderId: 'ann', createdAt: ts(20) }, { senderId: 'ann', createdAt: null },
  ];
  assert.deepEqual(newestIncomingAt(messages, 'me'), ts(20));
  assert.equal(newestIncomingAt([], 'me'), null);
  // A message that arrives after those were loaded is newer than the read point, so it stays unread.
  assert.equal(isConversationUnread(conv('ann', 'ann', ts(25)), 'me', { readUpTo: newestIncomingAt(messages, 'me') }), true);
});

test('a read write is only needed when it moves the read point forward or clears Mark unread', () => {
  assert.equal(markReadNeeded(null, ts(5)), true);
  assert.equal(markReadNeeded({ readUpTo: ts(5) }, ts(5)), false);
  assert.equal(markReadNeeded({ readUpTo: ts(6) }, ts(5)), false, 'never backwards (another device read further)');
  assert.equal(markReadNeeded({ readUpTo: ts(6), markedUnread: true }, null), true);
  assert.equal(markReadNeeded(null, null), false);
});

test('badge text is hidden at zero and capped at 99+; the link has an accessible name', () => {
  assert.equal(badgeText(0), null);
  assert.equal(badgeText(3), '3');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
  assert.equal(messagesLinkLabel(0), 'Messages');
  assert.equal(messagesLinkLabel(1), 'Messages, 1 unread conversation');
  assert.equal(messagesLinkLabel(120), 'Messages, 120 unread conversations');
});
