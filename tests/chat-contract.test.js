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

// ---- Messages badge: conversations awaiting my reply ----
import { badgeText, conversationsAwaitingReply, messagesLinkLabel } from '../src/lib/chat-contract.js';

const conv = (id, lastSenderId, extra = {}) => ({
  id, participantIds: ['me', id].sort(), lastSenderId, lastMessageId: lastSenderId ? 'm1' : null, lastMessage: lastSenderId ? 'hi' : '', ...extra,
});

test('badge counts conversations whose latest message is from the other person', () => {
  const list = [conv('ann', 'ann'), conv('bob', 'me'), conv('cy', null), conv('dee', 'dee')];
  assert.deepEqual(conversationsAwaitingReply(list, 'me').map((c) => c.id), ['ann', 'dee']);
});

test('badge leaves out conversations I can no longer reply to, and ones I am not in', () => {
  const list = [conv('ann', 'ann'), conv('dee', 'dee'), { id: 'x~y', participantIds: ['x', 'y'], lastSenderId: 'x', lastMessageId: 'm' }];
  assert.deepEqual(conversationsAwaitingReply(list, 'me', (other) => other !== 'dee').map((c) => c.id), ['ann']);
});

test('badge ignores malformed summaries', () => {
  assert.deepEqual(conversationsAwaitingReply([{ id: 'a' }, null, conv('ann', 'stranger')], 'me'), []);
  assert.deepEqual(conversationsAwaitingReply(null, 'me'), []);
});

test('badge text is hidden at zero and capped at 99+; the link has an accessible name', () => {
  assert.equal(badgeText(0), null);
  assert.equal(badgeText(3), '3');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
  assert.equal(messagesLinkLabel(0), 'Messages');
  assert.equal(messagesLinkLabel(1), 'Messages, 1 conversation awaiting your reply');
  assert.equal(messagesLinkLabel(3), 'Messages, 3 conversations awaiting your reply');
});
