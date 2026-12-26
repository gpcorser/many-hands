// Release safety for read/unread and explicit status. Rules and app are published separately (merging
// publishes only the app), so both in-between states must be safe.
//   LIVE rules = tests/fixtures/firestore.rules.2026-12-18, a copy of the rules published to
//                many-hands-7ebea on 2026-12-18 (git blob c0b52fd, PR #3).
//   NEW rules  = firestore.rules in this branch (adds chatReads only).
// Synthetic data only; Firestore emulator only (npm run test:rules).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import * as tasks from '../src/services/tasks.js';
import { markConversationRead, markConversationUnread } from '../src/services/chatReads.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

const when = Timestamp.fromDate(new Date('2026-06-01'));
const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '' });
const T = { id: 't1', orgId: 'club', projectId: 'p1', title: 'Chairs' };
let liveEnv;
let newEnv;

async function seed(env) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = [
      ['orgs/club', { name: 'Club', kind: 'org', ownerId: 'own', createdAt: when }],
      ['projects/p1', { orgId: 'club', name: 'Meeting', description: '', status: 'active', createdBy: 'own', createdAt: when, updatedAt: when }],
      ['tasks/t1', { orgId: 'club', projectId: 'p1', title: 'Chairs', description: '', status: 'todo', priority: 'normal', assigneeId: 'mem', assignedBy: 'own', createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null }],
      ['conversations/mem~own', { participantIds: ['mem', 'own'], orgId: 'club', createdAt: when, updatedAt: when, lastMessage: '', lastMessageId: null, lastSenderId: null }],
    ];
    // mem is an administrator: since ADR-018 only owners and administrators change tasks.
    for (const [uid, role] of [['own', 'owner'], ['mem', 'admin']]) {
      docs.push([`members/${uid}`, { ...card(uid), createdAt: when }]);
      docs.push([`orgMembers/${orgMemberId('club', uid)}`, { orgId: 'club', uid, role, ...card(uid), addedBy: 'own', createdAt: when, viaInvite: null }]);
    }
    for (const [uid, role] of [['own', 'manager'], ['mem', 'contributor']]) {
      docs.push([`projectMembers/${projectMemberId('p1', uid)}`, { projectId: 'p1', orgId: 'club', uid, role, addedBy: 'own', createdAt: when, viaInvite: null }]);
    }
    for (const [path, data] of docs) await setDoc(doc(db, path), data);
  });
}

before(async () => {
  liveEnv = await initializeTestEnvironment({ projectId: 'demo-many-hands-live', firestore: { rules: readFileSync('tests/fixtures/firestore.rules.2026-12-18', 'utf8') } });
  newEnv = await initializeTestEnvironment({ projectId: 'demo-many-hands-next', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => {
  await liveEnv.cleanup();
  await newEnv.cleanup();
});
beforeEach(async () => {
  await seed(liveEnv);
  await seed(newEnv);
});
const as = (env, uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();

async function send(db, senderId, text) {
  const ref = doc(db, 'conversations/mem~own');
  const msg = doc(collection(db, 'conversations/mem~own/messages'));
  await runTransaction(db, async (tx) => {
    await tx.get(ref);
    tx.set(msg, { senderId, text, createdAt: serverTimestamp() });
    tx.update(ref, { orgId: 'club', updatedAt: serverTimestamp(), lastMessage: text, lastMessageId: msg.id, lastSenderId: senderId });
  });
}

test('new app on the LIVE rules: status changes, Undo, updates and help all work', async () => {
  const mem = as(liveEnv, 'mem');
  const change = await assertSucceeds(tasks.setStatus(mem, 'mem', T, 'done'));
  await assertSucceeds(tasks.undoStatusChange(mem, 'mem', change));
  await assertSucceeds(tasks.postUpdate(mem, 'mem', T, 'Called'));
  await assertSucceeds(tasks.needHelp(mem, 'mem', T, 'Need a hand', { markWaiting: true }));
  assert.equal((await getDoc(doc(mem, 'tasks/t1'))).data().status, 'waiting');
});

test('new app on the LIVE rules: read states are refused, so the app falls back to "unread if the latest is incoming"', async () => {
  const own = as(liveEnv, 'own');
  await send(as(liveEnv, 'mem'), 'mem', 'Hi');
  await assertFails(getDocs(collection(own, 'chatReads', 'own', 'conversations')));
  await assertFails(markConversationRead(own, 'own', 'mem~own', when));
  await assertFails(markConversationUnread(own, 'own', 'mem~own'));
  // Messaging itself is unaffected.
  await assertSucceeds(send(own, 'own', 'Hello back'));
});

test('old app on the NEW rules: its task writes (update with a status, Done, Need help = Waiting) are still accepted', async () => {
  const mem = as(newEnv, 'mem');
  // What the previous app wrote: one batch of task patch + activity entry.
  const oldUpdate = async (patch, type, text) => {
    const batch = writeBatch(mem);
    batch.update(doc(mem, 'tasks/t1'), { ...patch, updatedAt: serverTimestamp() });
    batch.set(doc(collection(mem, 'activity')), { taskId: 't1', projectId: 'p1', orgId: 'club', actorId: 'mem', type, text, createdAt: serverTimestamp() });
    await batch.commit();
  };
  await assertSucceeds(oldUpdate({ status: 'doing' }, 'update', 'Started'));
  await assertSucceeds(oldUpdate({ status: 'waiting' }, 'help', 'Needs help'));
  await assertSucceeds(oldUpdate({ status: 'done' }, 'status', 'Marked Done'));
  await assertSucceeds(updateDoc(doc(mem, 'tasks/t1'), { title: 'Chairs and tables', updatedAt: serverTimestamp() }));
});

test('old app on the NEW rules: messages still send and conversations still load; read states are simply unused', async () => {
  await assertSucceeds(send(as(newEnv, 'mem'), 'mem', 'Hi'));
  await assertSucceeds(getDoc(doc(as(newEnv, 'own'), 'conversations/mem~own')));
  await assertSucceeds(markConversationRead(as(newEnv, 'own'), 'own', 'mem~own', when));
});
