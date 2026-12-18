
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
} from 'firebase/firestore';
import { conversationsAwaitingReply } from '../src/lib/chat-contract.js';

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

// ---- the Messages badge: conversations awaiting my reply ----
// The app computes the badge from the same conversation summaries the Messages list already loads (no
// message histories), with the same "do we still share an organization" check the rules use for sending.
async function send(db, id, senderId, text, orgId) {
  const ref = doc(db, 'conversations', id);
  const messageRef = doc(collection(db, 'conversations', id, 'messages'));
  await runTransaction(db, async (tx) => {
    await tx.get(ref);
    tx.set(messageRef, { senderId, text, createdAt: serverTimestamp() });
    tx.update(ref, { orgId, updatedAt: serverTimestamp(), lastMessage: text, lastMessageId: messageRef.id, lastSenderId: senderId });
  });
}
async function badgeFor(uid) {
  const db = userDb(uid);
  const conversations = (await getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', uid))))
    .docs.map((d) => ({ id: d.id, ...d.data() }));
  // Everyone in my organizations (what the app's people directory holds).
  const mine = await getDocs(query(collection(db, 'orgMembers'), where('uid', '==', uid)));
  const shared = new Set();
  for (const m of mine.docs) {
    const dir = await getDocs(query(collection(db, 'orgMembers'), where('orgId', '==', m.data().orgId)));
    dir.docs.forEach((d) => shared.add(d.data().uid));
  }
  return conversationsAwaitingReply(conversations, uid, (other) => shared.has(other)).map((c) => c.id).sort();
}

test('badge: counts conversations whose latest message is from the other person, until I reply', async () => {
  const alice = userDb('alice');
  const charlie = userDb('charlie');
  await createConversation(alice);
  await setDoc(doc(charlie, 'conversations/alice~charlie'), blank(['alice', 'charlie'], { orgId: 'other' }));
  assert.deepEqual(await badgeFor('alice'), [], 'empty conversations need no reply');

  // An incoming message counts.
  await send(userDb('bob'), conversationId, 'bob', 'Can you bring chairs?', 'club');
  assert.deepEqual(await badgeFor('alice'), [conversationId]);
  assert.deepEqual(await badgeFor('bob'), [], 'the sender is not awaiting their own reply');

  // Reading the conversation (summary and every message) does not clear it.
  await getDoc(doc(alice, conversationPath));
  await getDocs(collection(alice, conversationPath, 'messages'));
  assert.deepEqual(await badgeFor('alice'), [conversationId]);

  // Several messages in one conversation still count once; a second conversation adds one.
  await send(userDb('bob'), conversationId, 'bob', 'And tables?', 'club');
  await send(charlie, 'alice~charlie', 'charlie', 'Hello', 'other');
  assert.deepEqual(await badgeFor('alice'), [conversationId, 'alice~charlie'].sort());

  // A successful reply clears that conversation only. Now Bob has Alice's reply to answer.
  await send(alice, conversationId, 'alice', 'Yes to both', 'club');
  assert.deepEqual(await badgeFor('alice'), ['alice~charlie']);
  assert.deepEqual(await badgeFor('bob'), [conversationId]);
});

test('badge: a conversation I can no longer reply to (no shared organization) is not counted', async () => {
  const charlie = userDb('charlie');
  await setDoc(doc(charlie, 'conversations/alice~charlie'), blank(['alice', 'charlie'], { orgId: 'other' }));
  await send(charlie, 'alice~charlie', 'charlie', 'Hello', 'other');
  assert.deepEqual(await badgeFor('alice'), ['alice~charlie']);
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'orgMembers/other_charlie')));
  // History stays readable, but replying is refused by the rules, so it no longer counts.
  await assertSucceeds(getDocs(collection(userDb('alice'), 'conversations/alice~charlie/messages')));
  await assertFails(send(userDb('alice'), 'alice~charlie', 'alice', 'Still there?', 'other'));
  assert.deepEqual(await badgeFor('alice'), []);
});
