
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  serverTimestamp,
  runTransaction,
  orderBy,
} from 'firebase/firestore';
import { newestIncomingAt, unreadConversations } from '../src/lib/chat-contract.js';
import { markConversationRead, markConversationUnread } from '../src/services/chatReads.js';

let env;

// These fictional member documents exist only in the local Firestore rules-test emulator.
// The suite does not read or write a configured/live Firebase project.
const conversationId = 'alice~bob';
const conversationPath = `conversations/${conversationId}`;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-many-hands',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  });
});

after(async () => {
  if (env) await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    for (const uid of ['alice', 'bob', 'charlie']) {
      await setDoc(doc(db, 'members', uid), {
        name: uid,
        email: `${uid}@example.com`,
        phone: '(555) 555-5555',
        createdAt: new Date(),
      });
    }
    // Alice and Bob share the organization "club"; Charlie is in a different one ("other").
    for (const [orgId, uid] of [['club', 'alice'], ['club', 'bob'], ['other', 'charlie'], ['other', 'alice']]) {
      await setDoc(doc(db, 'orgMembers', `${orgId}_${uid}`), {
        orgId, uid, role: 'member', name: uid, email: `${uid}@example.com`, phone: '', addedBy: uid, createdAt: new Date(), viaInvite: null,
      });
    }
  });
});

function userDb(uid) {
  return env.authenticatedContext(uid).firestore();
}

async function createConversation(db) {
  await setDoc(doc(db, conversationPath), {
    participantIds: ['alice', 'bob'],
    orgId: 'club',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastMessage: '',
    lastMessageId: null,
    lastSenderId: null,
  });
}

async function sendMessage(db, senderId, text, orgId = 'club') {
  const conversationRef = doc(db, conversationPath);
  const messageRef = doc(collection(db, conversationPath, 'messages'));
  await runTransaction(db, async (transaction) => {
    await transaction.get(conversationRef);
    transaction.set(messageRef, {
      senderId,
      text,
      createdAt: serverTimestamp(),
    });
    transaction.update(conversationRef, {
      orgId,
      updatedAt: serverTimestamp(),
      lastMessage: text,
      lastMessageId: messageRef.id,
      lastSenderId: senderId,
    });
  });
}

test('Alice can create a conversation with Bob', async () => {
  await assertSucceeds(createConversation(userDb('alice')));
});

test('a registered member can create a conversation after reading the missing document', async () => {
  const db = userDb('alice');
  await assertSucceeds(runTransaction(db, async (transaction) => {
    const ref = doc(db, conversationPath);
    const snapshot = await transaction.get(ref);
    if (snapshot.exists()) throw new Error('Expected a new conversation');
    transaction.set(ref, {
      participantIds: ['alice', 'bob'],
      orgId: 'club',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastMessage: '',
      lastMessageId: null,
      lastSenderId: null,
    });
  }));
});

test('Alice can read her conversation', async () => {
  await createConversation(userDb('alice'));

  await assertSucceeds(
    getDoc(doc(userDb('alice'), conversationPath))
  );
});

test('Bob can list his conversation and receive its messages', async () => {
  const alice = userDb('alice');
  await createConversation(alice);
  await sendMessage(alice, 'alice', 'Hello Bob!');

  const bob = userDb('bob');
  const conversations = await assertSucceeds(
    getDocs(query(collection(bob, 'conversations'), where('participantIds', 'array-contains', 'bob')))
  );
  const messages = await assertSucceeds(
    getDocs(collection(bob, conversationPath, 'messages'))
  );

  if (conversations.size !== 1 || messages.size !== 1 || messages.docs[0].data().text !== 'Hello Bob!') {
    throw new Error('Bob did not receive the conversation and message');
  }
});

test('Charlie cannot read Alice and Bob conversation', async () => {
  await createConversation(userDb('alice'));

  await assertFails(
    getDoc(doc(userDb('charlie'), conversationPath))
  );
});

test('Charlie cannot read Alice and Bob messages', async () => {
  const alice = userDb('alice');
  await createConversation(alice);
  await sendMessage(alice, 'alice', 'Private message');

  await assertFails(
    getDocs(collection(userDb('charlie'), conversationPath, 'messages'))
  );
});

test('Unauthenticated users cannot read conversations', async () => {
  await createConversation(userDb('alice'));

  await assertFails(
    getDoc(doc(env.unauthenticatedContext().firestore(), conversationPath))
  );
});

test('a conversation cannot include a UID without a registered member document', async () => {
  await assertFails(setDoc(doc(userDb('alice'), 'conversations/alice~unknown'), {
    participantIds: ['alice', 'unknown'],
    orgId: 'club',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastMessage: '',
    lastMessageId: null,
    lastSenderId: null,
  }));
});

test('Alice can send a message to Bob', async () => {
  const db = userDb('alice');
  await createConversation(db);

  const messageRef = doc(collection(db, conversationPath, 'messages'));

  await assertSucceeds(runTransaction(db, async (transaction) => {
    await transaction.get(doc(db, conversationPath));

    transaction.set(messageRef, {
      senderId: 'alice',
      text: 'Hello Bob!',
      createdAt: serverTimestamp(),
    });

    transaction.update(doc(db, conversationPath), {
      orgId: 'club',
      updatedAt: serverTimestamp(),
      lastMessage: 'Hello Bob!',
      lastMessageId: messageRef.id,
      lastSenderId: 'alice',
    });
  }));
});

// ---- conversations are only for people who currently share an organization ----
const blank = (ids, extra = {}) => ({
  participantIds: ids, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  lastMessage: '', lastMessageId: null, lastSenderId: null, ...extra,
});

test('people who share no organization cannot start a conversation', async () => {
  // Bob and Charlie share nothing; naming either one's org doesn't help.
  await assertFails(setDoc(doc(userDb('charlie'), 'conversations/bob~charlie'), blank(['bob', 'charlie'], { orgId: 'other' })));
  await assertFails(setDoc(doc(userDb('charlie'), 'conversations/bob~charlie'), blank(['bob', 'charlie'], { orgId: 'club' })));
  await assertFails(setDoc(doc(userDb('charlie'), 'conversations/bob~charlie'), blank(['bob', 'charlie'])));
  // Alice and Charlie do share "other".
  await assertSucceeds(setDoc(doc(userDb('charlie'), 'conversations/alice~charlie'), blank(['alice', 'charlie'], { orgId: 'other' })));
});

test('nobody can probe whether two other people have a conversation', async () => {
  await assertFails(getDoc(doc(userDb('charlie'), conversationPath)));          // missing, not charlie's id
  await assertSucceeds(getDoc(doc(userDb('alice'), 'conversations/alice~zed'))); // missing, alice's own id
});

test('after leaving the shared organization, history stays readable but new messages are refused', async () => {
  const alice = userDb('alice');
  await createConversation(alice);
  await sendMessage(alice, 'alice', 'Before');
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'orgMembers/club_bob')));
  await assertSucceeds(getDocs(collection(userDb('bob'), conversationPath, 'messages')));
  await assertFails(sendMessage(alice, 'alice', 'After'));
  await assertFails(sendMessage(userDb('bob'), 'bob', 'After'));
  // Relinking to an organization they don't both belong to doesn't work either.
  await assertFails(sendMessage(alice, 'alice', 'After', 'other'));
});

test('a conversation from before this change is kept, and is linked to a shared organization on the next message', async () => {
  // Legacy shape: no orgId.
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), conversationPath), {
    participantIds: ['alice', 'bob'], createdAt: new Date(), updatedAt: new Date(), lastMessage: 'old', lastMessageId: 'm0', lastSenderId: 'bob',
  }));
  await assertSucceeds(getDoc(doc(userDb('bob'), conversationPath)));
  // Sending without naming a shared org is refused; naming one links it.
  const bob = userDb('bob');
  const messageRef = doc(collection(bob, conversationPath, 'messages'));
  await assertFails(runTransaction(bob, async (tx) => {
    await tx.get(doc(bob, conversationPath));
    tx.set(messageRef, { senderId: 'bob', text: 'hi', createdAt: serverTimestamp() });
    tx.update(doc(bob, conversationPath), { updatedAt: serverTimestamp(), lastMessage: 'hi', lastMessageId: messageRef.id, lastSenderId: 'bob' });
  }));
  await assertSucceeds(sendMessage(bob, 'bob', 'hi again'));
});

// ---- read / unread ----
// The badge is computed from the conversation summaries plus my own read states (no message histories),
// exactly as the app does (src/lib/data.jsx). Read states are written with the app's own service code.
async function send(db, id, senderId, text, orgId) {
  const ref = doc(db, 'conversations', id);
  const messageRef = doc(collection(db, 'conversations', id, 'messages'));
  await runTransaction(db, async (tx) => {
    await tx.get(ref);
    tx.set(messageRef, { senderId, text, createdAt: serverTimestamp() });
    tx.update(ref, { orgId, updatedAt: serverTimestamp(), lastMessage: text, lastMessageId: messageRef.id, lastSenderId: senderId });
  });
  return messageRef.id;
}
const summaries = async (db, uid) => (await getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', uid))))
  .docs.map((d) => ({ id: d.id, ...d.data() }));
async function readStatesOf(db, uid) {
  const snap = await getDocs(collection(db, 'chatReads', uid, 'conversations'));
  return new Map(snap.docs.map((d) => [d.id, d.data()]));
}
// `device` lets a test use a second, independent client for the same person (another phone).
async function unreadFor(uid, device = userDb(uid)) {
  return unreadConversations(await summaries(device, uid), uid, await readStatesOf(device, uid)).map((c) => c.id).sort();
}
const loadMessages = async (db, id) => (await getDocs(query(collection(db, 'conversations', id, 'messages'), orderBy('createdAt', 'asc'))))
  .docs.map((d) => ({ id: d.id, ...d.data() }));
// What opening the conversation does: mark read up to the newest incoming message that was loaded.
async function openAndRead(db, uid, id) {
  const messages = await loadMessages(db, id);
  return markConversationRead(db, uid, id, newestIncomingAt(messages, uid));
}
const readDoc = (db, uid, id) => doc(db, 'chatReads', uid, 'conversations', id);

test('unread: an incoming message makes the conversation unread; my own messages never do', async () => {
  const alice = userDb('alice');
  const bob = userDb('bob');
  await createConversation(alice);
  assert.deepEqual(await unreadFor('alice'), [], 'an empty conversation is read');
  await send(bob, conversationId, 'bob', 'Can you bring chairs?', 'club');
  assert.deepEqual(await unreadFor('alice'), [conversationId]);
  assert.deepEqual(await unreadFor('bob'), [], 'my outgoing message is not unread for me');
});

test('unread: opening the conversation reads it without replying, and on every device', async () => {
  const alice = userDb('alice');
  const phone = env.authenticatedContext('alice').firestore();
  await createConversation(alice);
  await send(userDb('bob'), conversationId, 'bob', 'Hello', 'club');
  await send(userDb('bob'), conversationId, 'bob', 'Are you there?', 'club');
  assert.deepEqual(await unreadFor('alice'), [conversationId], 'several messages count as one conversation');
  assert.equal(await openAndRead(alice, 'alice', conversationId), true);
  assert.deepEqual(await unreadFor('alice'), []);
  assert.deepEqual(await unreadFor('alice', phone), [], 'synced: the other device sees it read too');
  assert.equal(await openAndRead(phone, 'alice', conversationId), false, 'nothing new: no write');
  // A new incoming message makes it unread again.
  await send(userDb('bob'), conversationId, 'bob', 'One more thing', 'club');
  assert.deepEqual(await unreadFor('alice', phone), [conversationId]);
});

test('unread: a message arriving while older ones are being marked read stays unread', async () => {
  const alice = userDb('alice');
  const bob = userDb('bob');
  await createConversation(alice);
  await send(bob, conversationId, 'bob', 'First', 'club');
  const loaded = await loadMessages(alice, conversationId); // what Alice's screen shows
  await send(bob, conversationId, 'bob', 'Second, sent meanwhile', 'club');
  await markConversationRead(alice, 'alice', conversationId, newestIncomingAt(loaded, 'alice'));
  assert.deepEqual(await unreadFor('alice'), [conversationId], 'the second message was never shown, so it is unread');
  // A slower device that loaded even less can't move the read point backwards.
  await openAndRead(alice, 'alice', conversationId);
  const after = (await getDoc(readDoc(alice, 'alice', conversationId))).data().readUpTo;
  await markConversationRead(alice, 'alice', conversationId, newestIncomingAt(loaded, 'alice'));
  assert.equal((await getDoc(readDoc(alice, 'alice', conversationId))).data().readUpTo.isEqual(after), true);
  assert.deepEqual(await unreadFor('alice'), []);
});

test('unread: Mark unread persists until opened again or marked read; Mark read from the list', async () => {
  const alice = userDb('alice');
  await createConversation(alice);
  await send(userDb('bob'), conversationId, 'bob', 'Hi', 'club');
  await openAndRead(alice, 'alice', conversationId);
  await markConversationUnread(alice, 'alice', conversationId);
  assert.deepEqual(await unreadFor('alice'), [conversationId]);
  await send(alice, conversationId, 'alice', 'Reply', 'club');
  assert.deepEqual(await unreadFor('alice'), [conversationId], 'still marked unread after my own reply');
  // Mark read from the list: up to the summary's latest message time.
  const [summary] = await summaries(alice, 'alice');
  await markConversationRead(alice, 'alice', conversationId, summary.updatedAt);
  assert.deepEqual(await unreadFor('alice'), []);
  // Opening also clears it, even with no new incoming message.
  await markConversationUnread(alice, 'alice', conversationId);
  await openAndRead(alice, 'alice', conversationId);
  assert.deepEqual(await unreadFor('alice'), []);
});

test('unread: conversations from before read states existed are unread only if the latest message is incoming', async () => {
  const alice = userDb('alice');
  const charlie = userDb('charlie');
  await createConversation(alice);
  await send(alice, conversationId, 'alice', 'I wrote last', 'club');
  await setDoc(doc(charlie, 'conversations/alice~charlie'), blank(['alice', 'charlie'], { orgId: 'other' }));
  await send(charlie, 'alice~charlie', 'charlie', 'Charlie wrote last', 'other');
  assert.deepEqual(await unreadFor('alice'), ['alice~charlie']);
});

test('read state: private to its owner, and only for conversations they are in', async () => {
  const alice = userDb('alice');
  const bob = userDb('bob');
  const charlie = userDb('charlie');
  await createConversation(alice);
  await send(bob, conversationId, 'bob', 'Hi', 'club');
  await openAndRead(alice, 'alice', conversationId);
  const good = { readUpTo: null, markedUnread: true, updatedAt: serverTimestamp() };
  // Nobody else can read, change, create or delete Alice's read state.
  await assertFails(getDoc(readDoc(bob, 'alice', conversationId)));
  await assertFails(getDocs(collection(bob, 'chatReads', 'alice', 'conversations')));
  await assertFails(setDoc(readDoc(bob, 'alice', conversationId), good));
  await assertFails(setDoc(readDoc(charlie, 'alice', 'alice~charlie'), good));
  await assertFails(deleteDoc(readDoc(alice, 'alice', conversationId)));
  await assertFails(getDoc(readDoc(env.unauthenticatedContext().firestore(), 'alice', conversationId)));
  // A conversation I'm not in, or that doesn't exist, can't get a read state.
  await assertFails(setDoc(readDoc(charlie, 'charlie', conversationId), good));
  await assertFails(setDoc(readDoc(charlie, 'charlie', 'charlie~nobody'), good));
  // Shape: exact fields, no future read point, the read point never moves back.
  await assertFails(setDoc(readDoc(bob, 'bob', conversationId), { ...good, extra: 1 }));
  await assertFails(setDoc(readDoc(bob, 'bob', conversationId), { ...good, markedUnread: 'yes' }));
  await assertFails(setDoc(readDoc(bob, 'bob', conversationId), { ...good, readUpTo: new Date(Date.now() + 3600e3) }));
  await assertSucceeds(setDoc(readDoc(bob, 'bob', conversationId), good));
  await assertFails(setDoc(readDoc(alice, 'alice', conversationId), { ...good, readUpTo: new Date(0) }));
  await assertFails(setDoc(readDoc(alice, 'alice', conversationId), { ...good, readUpTo: null }));
  // Bob's writes didn't touch Alice's state.
  assert.deepEqual(await unreadFor('alice'), []);
});

test('read state: a conversation I can no longer reply to can still be read and marked', async () => {
  const charlie = userDb('charlie');
  await setDoc(doc(charlie, 'conversations/alice~charlie'), blank(['alice', 'charlie'], { orgId: 'other' }));
  await send(charlie, 'alice~charlie', 'charlie', 'Hello', 'other');
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'orgMembers/other_charlie')));
  const alice = userDb('alice');
  await assertFails(send(alice, 'alice~charlie', 'alice', 'Still there?', 'other'));
  assert.deepEqual(await unreadFor('alice'), ['alice~charlie'], 'unread does not depend on being able to reply');
  await assertSucceeds(openAndRead(alice, 'alice', 'alice~charlie'));
  assert.deepEqual(await unreadFor('alice'), []);
  await assertSucceeds(markConversationUnread(alice, 'alice', 'alice~charlie'));
  assert.deepEqual(await unreadFor('alice'), ['alice~charlie']);
});
