// Delegated: a task waiting on someone outside Many Hands, recorded by name in the optional delegatedTo field.
// Runs the app's own service code against the Firestore rules in the emulator (npm run test:rules). Synthetic data only.
//
// Cast (org "club", project "fair"): mia owner, cal administrator (assignee of "t1"), dee viewer (a legacy
// contributor), eve administrator and creator of the unassigned "t2", out (not a member of the organization).
// Since ADR-018 only owners and administrators change tasks; the legacy project roles are seeded but grant nothing.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Timestamp, collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import * as tasks from '../src/services/tasks.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';
import { categoryOf } from '../src/lib/categories.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const asUser = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const T1 = { id: 't1', orgId: 'club', projectId: 'fair', title: 'Fix the leaking tap' };
const T2 = { id: 't2', orgId: 'club', projectId: 'fair', title: 'Get the permit' };
const ACE = 'Ace Plumbing';

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

const base = { orgId: 'club', projectId: 'fair', description: '', priority: 'normal', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null };
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '' });
    await setDoc(doc(db, 'orgs/club'), { name: 'Club', kind: 'org', ownerId: 'mia', createdAt: when });
    for (const [uid, role] of [['mia', 'owner'], ['cal', 'admin'], ['dee', 'viewer'], ['eve', 'admin']]) {
      await setDoc(doc(db, `orgMembers/${orgMemberId('club', uid)}`), { orgId: 'club', uid, role, ...card(uid), addedBy: 'mia', createdAt: when, viaInvite: null });
    }
    await setDoc(doc(db, 'projects/fair'), { orgId: 'club', name: 'Fair', description: '', status: 'active', createdBy: 'mia', createdAt: when, updatedAt: when });
    for (const [uid, role] of [['mia', 'manager'], ['cal', 'contributor'], ['dee', 'contributor'], ['eve', 'contributor']]) {
      await setDoc(doc(db, `projectMembers/${projectMemberId('fair', uid)}`), { projectId: 'fair', orgId: 'club', uid, role, addedBy: 'mia', createdAt: when, viaInvite: null });
    }
    await setDoc(doc(db, 'tasks/t1'), { ...base, title: T1.title, status: 'todo', assigneeId: 'cal', assignedBy: 'mia', createdBy: 'mia' });
    await setDoc(doc(db, 'tasks/t2'), { ...base, title: T2.title, status: 'todo', assigneeId: null, assignedBy: null, createdBy: 'eve' });
  });
});

const read = async (id = 't1') => (await getDoc(doc(asUser('mia'), `tasks/${id}`))).data();
const history = async (id = 't1') => (await getDocs(query(collection(asUser('mia'), 'activity'), where('orgId', '==', 'club'), where('projectId', '==', 'fair'), where('taskId', '==', id))))
  .docs.map((d) => d.data()).sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis()).map((h) => `${h.type}: ${h.text}`);

test('the assignee delegates outside Many Hands: Waiting plus the name, assignee unchanged, recorded in history', async () => {
  const change = await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: `  ${ACE} ` });
  const t = await read();
  assert.equal(t.status, 'waiting');
  assert.equal(t.delegatedTo, ACE, 'trimmed');
  assert.equal(t.assigneeId, 'cal', 'the Many Hands assignee stays responsible for following up');
  assert.equal(categoryOf(t), 'delegated');
  assert.deepEqual(change.toState, { status: 'waiting', delegatedTo: ACE });
  assert.deepEqual(await history(), [`status: Status: To Do → Delegated to ${ACE} (outside Many Hands)`]);
});

test('Undo restores the previous state and records it; a name change and Done are recorded too', async () => {
  const cal = asUser('cal');
  const first = await tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.undoStatusChange(cal, 'cal', first);
  let t = await read();
  assert.equal(t.status, 'todo');
  assert.equal(t.delegatedTo, null, 'cleared');
  await tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: 'Bay Electric' });
  assert.equal(await tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: 'Bay Electric' }), null, 'same name: nothing written');
  const done = await tasks.setCategory(cal, 'cal', T1, 'done');
  t = await read();
  assert.equal(t.status, 'done');
  assert.equal(t.delegatedTo, 'Bay Electric', 'Done retains the name');
  await tasks.undoStatusChange(cal, 'cal', done);
  t = await read();
  assert.equal(categoryOf(t), 'delegated');
  assert.equal(t.delegatedTo, 'Bay Electric');
  assert.deepEqual(await history(), [
    `status: Status: To Do → Delegated to ${ACE} (outside Many Hands)`,
    `status: Undid status change: Delegated to ${ACE} (outside Many Hands) → To Do`,
    `status: Status: To Do → Delegated to ${ACE} (outside Many Hands)`,
    `status: Status: Delegated to ${ACE} (outside Many Hands) → Delegated to Bay Electric (outside Many Hands)`,
    'status: Status: Delegated to Bay Electric (outside Many Hands) → Done',
    'status: Undid status change: Done → Delegated to Bay Electric (outside Many Hands)',
  ]);
});

test('Waiting and To Do clear the name: Waiting means no outside person is recorded', async () => {
  await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.setCategory(asUser('mia'), 'mia', T1, 'waiting');
  let t = await read();
  assert.equal(t.status, 'waiting');
  assert.equal(t.delegatedTo, null);
  assert.equal(categoryOf(t), 'waiting');
  await tasks.setCategory(asUser('mia'), 'mia', T1, 'delegated', { delegatedTo: ACE });
  await tasks.setStatus(asUser('mia'), 'mia', T1, 'todo');
  t = await read();
  assert.equal(categoryOf(t), 'todo');
  assert.equal(t.delegatedTo, null);
});

test('who may delegate: owners and administrators; viewers and outsiders cannot', async () => {
  assert.ok(await tasks.setCategory(asUser('mia'), 'mia', T1, 'delegated', { delegatedTo: ACE }));
  assert.ok(await tasks.setCategory(asUser('eve'), 'eve', T2, 'delegated', { delegatedTo: 'County office' }));
  assert.equal((await read('t2')).assigneeId, null, 'delegating does not assign anyone');
  // Dee is a viewer (and a legacy contributor on the project): read and comment only.
  await assertFails(tasks.setCategory(asUser('dee'), 'dee', T1, 'delegated', { delegatedTo: 'Dee’s cousin' }));
  await assertFails(tasks.setCategory(asUser('dee'), 'dee', T1, 'waiting'));
  await assertFails(tasks.setCategory(asUser('out'), 'out', T1, 'delegated', { delegatedTo: 'Someone' }));
  assert.equal((await read()).delegatedTo, ACE, 'unchanged');
});

test('the rules refuse a bad delegation even when the app is bypassed', async () => {
  const cal = asUser('cal');
  const write = (patch) => updateDoc(doc(cal, 'tasks/t1'), { ...patch, updatedAt: serverTimestamp() });
  await assertFails(write({ status: 'waiting', delegatedTo: 'x'.repeat(81) }));
  await assertFails(write({ status: 'waiting', delegatedTo: '   ' }));
  await assertFails(write({ status: 'waiting', delegatedTo: '' }));
  await assertFails(write({ status: 'waiting', delegatedTo: 42 }));
  await assertFails(write({ status: 'todo', delegatedTo: ACE }), 'To Do has no outside person');
  await assertFails(write({ status: 'doing', delegatedTo: ACE }));
  await assertSucceeds(write({ status: 'waiting', delegatedTo: 'x'.repeat(80) }));
  await assertSucceeds(write({ status: 'waiting', delegatedTo: null }));
  // The app's own checks name the problem before anything is sent.
  await assert.rejects(tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: 'x'.repeat(81) }), { code: 'app/invalid-task' });
  await assert.rejects(tasks.setCategory(cal, 'cal', T1, 'delegated', { delegatedTo: ' ' }), { code: 'app/invalid-task' });
});

test('assignment and pick-up never delegate; giving back or unassigning clears a delegation', async () => {
  await tasks.claimTask(asUser('eve'), 'eve', T2);
  let t2 = await read('t2');
  assert.equal(categoryOf(t2), 'todo', 'picking up a task is not delegating it');
  await tasks.assignTask(asUser('mia'), 'mia', { ...T2, ...t2 }, 'cal', 'cal');
  t2 = await read('t2');
  assert.equal(categoryOf(t2), 'todo', 'assigning to a member is not delegating');
  assert.equal(t2.delegatedTo, undefined, 'no delegatedTo field is added');

  await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.giveBack(asUser('cal'), 'cal', { ...T1, ...(await read()) });
  let t1 = await read();
  assert.equal(t1.assigneeId, null);
  assert.equal(t1.delegatedTo, null);
  assert.equal(categoryOf(t1), 'todo');
  assert.ok((await history()).includes(`released: Gave this task back (no longer delegated to ${ACE})`));

  await tasks.assignTask(asUser('mia'), 'mia', { ...T1, ...t1 }, 'cal', 'cal');
  await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.assignTask(asUser('mia'), 'mia', { ...T1, ...(await read()) }, null);
  t1 = await read();
  assert.equal(categoryOf(t1), 'todo');
  assert.equal(t1.delegatedTo, null);
});

test('reassigning a delegated task keeps the delegation; the new assignee follows up', async () => {
  await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  await tasks.assignTask(asUser('mia'), 'mia', { ...T1, ...(await read()) }, 'dee', 'dee');
  const t = await read();
  assert.equal(t.assigneeId, 'dee');
  assert.equal(categoryOf(t), 'delegated');
});

test('a legacy In progress task reads as To Do, can still be edited, and can be delegated', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => updateDoc(doc(ctx.firestore(), 'tasks/t1'), { status: 'doing' }));
  assert.equal(categoryOf(await read()), 'todo');
  await tasks.editTask(asUser('cal'), 'cal', { ...T1, ...(await read()) }, { title: 'Fix the tap' });
  const change = await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  assert.equal(change.from, 'doing');
  assert.deepEqual((await history()).at(-1), `status: Status: To Do → Delegated to ${ACE} (outside Many Hands)`);
});

test('members of the organization can read the name; outsiders cannot read the task', async () => {
  await tasks.setCategory(asUser('cal'), 'cal', T1, 'delegated', { delegatedTo: ACE });
  assert.equal((await getDoc(doc(asUser('dee'), 'tasks/t1'))).data().delegatedTo, ACE);
  await assertFails(getDoc(doc(asUser('out'), 'tasks/t1')));
});
