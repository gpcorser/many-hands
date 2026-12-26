// Task status: deliberate changes, history, and an Undo that never overwrites someone else's change.
// Runs the app's own service code in the Firestore emulator (npm run test:rules). Synthetic data only.
//
// Cast (org "club", project "fair"): mia owner, cal administrator (assignee of "t1"), dee viewer (a legacy
// contributor on the project). Only owners and administrators change tasks (ADR-018).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { Timestamp, collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import * as tasks from '../src/services/tasks.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const asUser = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const T1 = { id: 't1', orgId: 'club', projectId: 'fair', title: 'Book the hall' };

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '' });
    await setDoc(doc(db, 'orgs/club'), { name: 'Club', kind: 'org', ownerId: 'mia', createdAt: when });
    for (const [uid, role] of [['mia', 'owner'], ['cal', 'admin'], ['dee', 'viewer']]) {
      await setDoc(doc(db, `orgMembers/${orgMemberId('club', uid)}`), { orgId: 'club', uid, role, ...card(uid), addedBy: 'mia', createdAt: when, viaInvite: null });
    }
    await setDoc(doc(db, 'projects/fair'), { orgId: 'club', name: 'Fair', description: '', status: 'active', createdBy: 'mia', createdAt: when, updatedAt: when });
    for (const [uid, role] of [['mia', 'manager'], ['cal', 'contributor'], ['dee', 'contributor']]) {
      await setDoc(doc(db, `projectMembers/${projectMemberId('fair', uid)}`), { projectId: 'fair', orgId: 'club', uid, role, addedBy: 'mia', createdAt: when, viaInvite: null });
    }
    await setDoc(doc(db, 'tasks/t1'), {
      orgId: 'club', projectId: 'fair', title: 'Book the hall', description: '', status: 'todo', priority: 'normal',
      assigneeId: 'cal', assignedBy: 'mia', createdBy: 'mia', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null,
    });
  });
});

const statusOf = async () => (await getDoc(doc(asUser('mia'), 'tasks/t1'))).data().status;
const history = async () => (await getDocs(query(collection(asUser('mia'), 'activity'), where('orgId', '==', 'club'), where('projectId', '==', 'fair'), where('taskId', '==', 't1'))))
  .docs.map((d) => d.data()).sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis());

test('a status change is explicit, records old and new status, and can be undone', async () => {
  const cal = asUser('cal');
  const change = await tasks.setStatus(cal, 'cal', T1, 'done');
  assert.equal(change.from, 'todo');
  assert.equal(change.to, 'done');
  assert.ok(change.at && typeof change.at.seconds === 'number', 'keeps the write time for a safe undo');
  assert.equal(await statusOf(), 'done');
  await tasks.undoStatusChange(cal, 'cal', change);
  assert.equal(await statusOf(), 'todo');
  const texts = (await history()).map((h) => `${h.type}: ${h.text}`);
  assert.deepEqual(texts, ['status: Status: To Do → Done', 'status: Undid status change: Done → To Do']);
});

test('setting the status it already has changes nothing and records nothing', async () => {
  assert.equal(await tasks.setStatus(asUser('cal'), 'cal', T1, 'todo'), null);
  assert.deepEqual(await history(), []);
});

test('the history records the real old status even when the screen was behind', async () => {
  await tasks.setStatus(asUser('mia'), 'mia', T1, 'waiting');
  // Cal's screen still thinks it's To Do.
  const change = await tasks.setStatus(asUser('cal'), 'cal', { ...T1, status: 'todo' }, 'done');
  assert.equal(change.from, 'waiting');
});

test('Undo is refused after another person changes the status, and nothing is overwritten', async () => {
  const change = await tasks.setStatus(asUser('cal'), 'cal', T1, 'done');
  await tasks.setStatus(asUser('mia'), 'mia', T1, 'waiting');
  await assert.rejects(tasks.undoStatusChange(asUser('cal'), 'cal', change), { code: 'app/undo-stale' });
  assert.equal(await statusOf(), 'waiting', "Mia's newer change stands");
});

test('Undo is refused even if the status was changed back to the same value meanwhile', async () => {
  const change = await tasks.setStatus(asUser('cal'), 'cal', T1, 'done');
  await tasks.setStatus(asUser('mia'), 'mia', T1, 'waiting');
  await tasks.setStatus(asUser('mia'), 'mia', T1, 'done');
  await assert.rejects(tasks.undoStatusChange(asUser('cal'), 'cal', change), { code: 'app/undo-stale' });
  assert.equal(await statusOf(), 'done');
});

test('Undo is refused after any other saved change to the task (for example the title)', async () => {
  const change = await tasks.setStatus(asUser('cal'), 'cal', T1, 'waiting');
  await tasks.editTask(asUser('mia'), 'mia', T1, { title: 'Book the big hall' });
  await assert.rejects(tasks.undoStatusChange(asUser('cal'), 'cal', change), { code: 'app/undo-stale' });
  assert.equal(await statusOf(), 'waiting');
});

test('posting an update or a comment never changes the status', async () => {
  const cal = asUser('cal');
  await tasks.postUpdate(cal, 'cal', { ...T1, status: 'todo' }, 'Called the venue');
  await tasks.addComment(cal, 'cal', T1, 'They open at nine');
  assert.equal(await statusOf(), 'todo', 'To Do stays To Do (no automatic status change)');
  await tasks.setStatus(cal, 'cal', T1, 'waiting');
  await tasks.postUpdate(cal, 'cal', { ...T1, status: 'waiting' }, 'Still waiting');
  assert.equal(await statusOf(), 'waiting');
});

test('Need help posts a request without changing status, unless Waiting is chosen too', async () => {
  const cal = asUser('cal');
  await tasks.needHelp(cal, 'cal', { ...T1, status: 'todo' }, 'Need a second driver');
  assert.equal(await statusOf(), 'todo');
  await tasks.needHelp(cal, 'cal', { ...T1, status: 'todo' }, 'Still need a driver', { markWaiting: true });
  assert.equal(await statusOf(), 'waiting');
  const texts = (await history()).map((h) => `${h.type}: ${h.text}`);
  assert.ok(texts.includes('help: Need a second driver'));
  assert.ok(texts.includes('status: Status: To Do → Waiting'), 'choosing Waiting is recorded as a status change');
});

test('editing details no longer changes the status', async () => {
  await tasks.editTask(asUser('mia'), 'mia', T1, { title: 'Hall', status: 'done' });
  assert.equal(await statusOf(), 'todo');
});

test('people who may not change the task can neither change nor undo its status', async () => {
  const change = await tasks.setStatus(asUser('cal'), 'cal', T1, 'done');
  // Dee is a viewer: a legacy place on the project grants nothing.
  await assertFails(tasks.setStatus(asUser('dee'), 'dee', T1, 'todo'));
  await assertFails(tasks.undoStatusChange(asUser('dee'), 'dee', change));
  assert.equal(await statusOf(), 'done');
});

test('In progress is no longer a choice: the app refuses to write it', async () => {
  await assert.rejects(tasks.setStatus(asUser('cal'), 'cal', T1, 'doing'), { code: 'app/invalid-status' });
  assert.equal(await statusOf(), 'todo');
  assert.deepEqual(await history(), []);
});
