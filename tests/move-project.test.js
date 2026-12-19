// Moving one project between organizations (scripts/move-project). Runs in the Firestore emulator
// (npm run test:rules) with the same store shape the Admin SDK script uses. Synthetic data only: the
// names mirror the real case so the report wording can be checked, but nothing touches a live project.
//
//   "George Corser Personal" (gcp)  an ORDINARY organization: george (owner), sam, lee
//   personal-george                  george's app PERSONAL WORKSPACE (private), also has a project
//   "Corser Partners" (cp)           george (owner), pat
//   project "2004 Arthur" (arthur) in gcp: roster george (manager), sam (contributor), lee (contributor)
//     tasks: a1 (sam), a2 (george), a3 (unassigned); comment on a1; activity on a1; a pending invite
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { applyMove, applyWrites, inventory, planMove, planUndo, validateMove } from '../scripts/move-project/core.js';
import * as tasks from '../src/services/tasks.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const later = Timestamp.fromDate(new Date('2026-12-31'));
const asUser = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();

// The emulator with rules disabled plays the Admin SDK's part.
function emulatorStore() {
  const run = async (fn) => {
    let out;
    await env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); });
    return out;
  };
  const rows = (snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  let n = 0;
  return {
    list: (name) => run(async (db) => rows(await getDocs(collection(db, name)))),
    where: (name, field, value) => run(async (db) => rows(await getDocs(query(collection(db, name), where(field, '==', value))))),
    get: (path) => run(async (db) => { const s = await getDoc(doc(db, path)); return s.exists() ? s.data() : null; }),
    newId: () => `move-${Date.now().toString(36)}-${(n += 1)}`,
    transaction: (fn) => run((db) => runTransaction(db, (t) => fn({
      get: async (path) => { const s = await t.get(doc(db, path)); return s.exists() ? s.data() : null; },
      set: (path, data) => t.set(doc(db, path), data),
      update: (path, data) => t.update(doc(db, path), data),
      delete: (path) => t.delete(doc(db, path)),
    }))),
    serverTimestamp: () => serverTimestamp(),
    isTimestamp: (v) => v instanceof Timestamp,
  };
}
const raw = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await raw(async (db) => {
    const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '' });
    const orgs = [
      ['gcp', { name: 'George Corser Personal', kind: 'org', ownerId: 'george', createdAt: when, shortLabel: 'GCP' }],
      ['cp', { name: 'Corser Partners', kind: 'org', ownerId: 'george', createdAt: when }],
      ['personal-george', { name: 'Personal', kind: 'personal', ownerId: 'george', createdAt: when }],
    ];
    for (const [id, data] of orgs) await setDoc(doc(db, `orgs/${id}`), data);
    const members = [['gcp', 'george', 'owner'], ['gcp', 'sam', 'member'], ['gcp', 'lee', 'member'], ['cp', 'george', 'owner'], ['cp', 'pat', 'member'], ['cp', 'sam', 'member'], ['personal-george', 'george', 'owner']];
    for (const [orgId, uid, role] of members) {
      await setDoc(doc(db, `orgMembers/${orgMemberId(orgId, uid)}`), { orgId, uid, role, ...card(uid), addedBy: 'george', createdAt: when, viaInvite: null });
    }
    const project = (orgId, name) => ({ orgId, name, description: '', status: 'active', createdBy: 'george', createdAt: when, updatedAt: when });
    await setDoc(doc(db, 'projects/arthur'), project('gcp', '2004 Arthur'));
    await setDoc(doc(db, 'projects/arthur-notes'), project('personal-george', '2004 Arthur notes'));
    await setDoc(doc(db, 'projects/other'), project('gcp', 'Garden'));
    for (const [uid, role] of [['george', 'manager'], ['sam', 'contributor'], ['lee', 'contributor']]) {
      await setDoc(doc(db, `projectMembers/${projectMemberId('arthur', uid)}`), { projectId: 'arthur', orgId: 'gcp', uid, role, addedBy: 'george', createdAt: when, viaInvite: null });
    }
    const task = (title, assigneeId) => ({
      orgId: 'gcp', projectId: 'arthur', title, description: '', status: 'todo', priority: 'normal',
      assigneeId, assignedBy: assigneeId ? 'george' : null, createdBy: 'george', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null,
    });
    await setDoc(doc(db, 'tasks/a1'), task('Call the roofer', 'sam'));
    await setDoc(doc(db, 'tasks/a2'), task('Pay the tax bill', 'george'));
    await setDoc(doc(db, 'tasks/a3'), task('Paint the porch', 'lee'));
    await setDoc(doc(db, 'tasks/g1'), { ...task('Weed', null), projectId: 'other' });
    await setDoc(doc(db, 'comments/c1'), { taskId: 'a1', projectId: 'arthur', orgId: 'gcp', authorId: 'sam', text: 'Booked for Monday', createdAt: when });
    await setDoc(doc(db, 'activity/h1'), { taskId: 'a1', projectId: 'arthur', orgId: 'gcp', actorId: 'george', type: 'assigned', text: 'Assigned to sam', createdAt: when });
    await setDoc(doc(db, 'invites/i1'), {
      orgId: 'gcp', orgName: 'George Corser Personal', projectId: 'arthur', projectName: '2004 Arthur', email: 'new@example.com', orgRole: 'member', projectRole: 'contributor',
      invitedBy: 'george', invitedByName: 'george', status: 'pending', createdAt: when, expiresAt: later, acceptedBy: null, acceptedAt: null,
    });
  });
});

const DECIDED = { projectId: 'arthur', destOrgId: 'cp', rosterOutside: 'keep', assigneesOutside: 'unassign', pendingInvites: 'revoke' };

test('inventory: finds every match, names the organization kinds, and never guesses', async () => {
  const store = emulatorStore();
  const inv = await inventory(store, { projectText: '2004 arthur', orgNames: ['Corser Partners', 'George Corser Personal', 'Nowhere'] });
  assert.deepEqual(inv.projects.map((p) => p.id).sort(), ['arthur', 'arthur-notes'], 'both matches are listed');
  const notes = inv.projects.find((p) => p.id === 'arthur-notes');
  assert.match(notes.org.type, /APP PERSONAL WORKSPACE/);
  assert.equal(inv.projects.find((p) => p.id === 'arthur').org.type, 'ordinary organization', '"Personal" in a name is not a personal workspace');
  assert.equal(inv.orgs['Corser Partners'][0].id, 'cp');
  assert.equal(inv.orgs['George Corser Personal'][0].kind, 'org');
  assert.ok(inv.notes.some((n) => n.startsWith('2 projects match')));
  assert.ok(inv.notes.some((n) => n.startsWith('0 organizations are named "Nowhere"')));
});

test('dry run: lists every affected record and access change, and asks for each decision', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, { projectId: 'arthur', destOrgId: 'cp' });
  assert.equal(plan.ready, false);
  assert.equal(plan.report.decisions.length, 3, 'roster, assignees and invites each need a decision');
  assert.deepEqual(plan.report.counts, { tasks: 3, comments: 1, activity: 1, projectMembers: 3, pendingInvites: 1, newHistoryEntries: 3, totalWrites: 12 });
  assert.deepEqual(plan.report.roster.notInDestination.map((m) => m.uid), ['lee']);
  assert.deepEqual(plan.report.assigneesNotInDestination.map((t) => t.taskId), ['a3']);
  assert.deepEqual(plan.report.visibility.gain.map((m) => m.uid), ['pat']);
  assert.deepEqual(plan.report.visibility.lose.map((m) => m.uid), ['lee']);
  // A dry run writes nothing.
  assert.equal((await store.get('projects/arthur')).orgId, 'gcp');
});

test('refuses personal workspaces as a destination and unknown ids', async () => {
  const store = emulatorStore();
  assert.match((await planMove(store, { projectId: 'arthur', destOrgId: 'personal-george' })).report.problems[0], /personal workspace/);
  assert.match((await planMove(store, { projectId: 'nope', destOrgId: 'cp' })).report.problems[0], /No project/);
  assert.match((await planMove(store, { projectId: 'arthur', destOrgId: 'nope' })).report.problems[0], /No organization/);
});

test('apply: one consistent move; ids and history kept; access follows the destination', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, DECIDED);
  assert.equal(plan.ready, true);
  await applyMove(store, plan);
  assert.deepEqual(await validateMove(store, { projectId: 'arthur', destOrgId: 'cp' }), []);

  const a1 = await store.get('tasks/a1');
  assert.equal(a1.orgId, 'cp');
  assert.equal(a1.title, 'Call the roofer');
  assert.equal(a1.createdAt.isEqual(when), true, 'history kept');
  assert.equal((await store.get('tasks/a3')).assigneeId, null, 'lee is not in Corser Partners: unassigned as chosen');
  assert.equal((await store.get(`projectMembers/${projectMemberId('arthur', 'lee')}`)).orgId, 'cp', 'kept (inert) as chosen');
  assert.equal((await store.get('invites/i1')).status, 'revoked');
  assert.equal((await store.get('comments/c1')).orgId, 'cp');
  assert.equal((await store.get('activity/h1')).orgId, 'cp');
  assert.equal((await store.get('tasks/g1')).orgId, 'gcp', 'other projects untouched');
  const moved = (await store.where('activity', 'taskId', 'a1')).map((r) => r.data.text);
  assert.ok(moved.includes('Moved from George Corser Personal to Corser Partners'));

  // Visibility: Pat (destination only) can now read it; Lee (source only) can't; Sam (both) still works on it.
  await assertSucceeds(getDoc(doc(asUser('pat'), 'projects/arthur')));
  await assertSucceeds(getDocs(query(collection(asUser('pat'), 'tasks'), where('orgId', '==', 'cp'))));
  await assertFails(getDoc(doc(asUser('lee'), 'projects/arthur')));
  await assertFails(getDoc(doc(asUser('lee'), 'tasks/a1')));
  await assertSucceeds(tasks.setStatus(asUser('sam'), 'sam', { id: 'a1' }, 'doing'));
  // Lee's kept roster place grants nothing while Lee isn't in the destination.
  await assertFails(tasks.addComment(asUser('lee'), 'lee', { id: 'a1', orgId: 'cp', projectId: 'arthur' }, 'hello'));
  // Nobody was added to the destination organization.
  assert.equal(await store.get(`orgMembers/${orgMemberId('cp', 'lee')}`), null);
});

test('the client rules still refuse moving records between organizations', async () => {
  const george = asUser('george'); // owner of both organizations
  await assertFails(updateDoc(doc(george, 'projects/arthur'), { orgId: 'cp', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(george, 'tasks/a2'), { orgId: 'cp', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(george, 'comments/c1'), { orgId: 'cp' }));
});

test('a change made after the dry run aborts the move with nothing written', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, DECIDED);
  await tasks.addComment(asUser('sam'), 'sam', { id: 'a1', orgId: 'gcp', projectId: 'arthur' }, 'new comment'); // not in the plan
  await tasks.setStatus(asUser('sam'), 'sam', { id: 'a1' }, 'doing'); // a planned task changed
  await assert.rejects(applyMove(store, plan), { code: 'app/move-conflict' });
  assert.equal((await store.get('projects/arthur')).orgId, 'gcp', 'all or nothing');
  assert.equal((await store.get('tasks/a2')).orgId, 'gcp');
  // A fresh dry run includes the new comment, and then the move goes through.
  const again = await planMove(store, DECIDED);
  assert.equal(again.report.counts.comments, 2);
  await applyMove(store, again);
  assert.deepEqual(await validateMove(store, { projectId: 'arthur', destOrgId: 'cp' }), []);
});

test('records created between the plan and the commit are found by validation and moved by a re-run', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, DECIDED);
  // Created in the source, untouched by the plan's documents, so the transaction can't see it.
  await raw((db) => setDoc(doc(db, 'comments/late'), { taskId: 'a2', projectId: 'arthur', orgId: 'gcp', authorId: 'george', text: 'late', createdAt: when }));
  await applyMove(store, plan);
  const problems = await validateMove(store, { projectId: 'arthur', destOrgId: 'cp' });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /comments\/late/);
  const catchUp = await planMove(store, DECIDED);
  assert.equal(catchUp.ready, true);
  assert.equal(catchUp.report.counts.comments, 1);
  await applyMove(store, catchUp);
  assert.deepEqual(await validateMove(store, { projectId: 'arthur', destOrgId: 'cp' }), []);
  // Once moved, a re-run has nothing to do.
  assert.equal((await planMove(store, DECIDED)).alreadyDone, true);
});

test('after the move, the old organization can no longer add records to the project', async () => {
  const store = emulatorStore();
  await applyMove(store, await planMove(store, DECIDED));
  await assertFails(tasks.createTask(asUser('george'), 'george', { orgId: 'gcp', projectId: 'arthur', title: 'Wrong org' }));
  await assertSucceeds(tasks.createTask(asUser('george'), 'george', { orgId: 'cp', projectId: 'arthur', title: 'Right org' }));
});

test('undo: moves everything back, restores choices, keeps later edits', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, { ...DECIDED, rosterOutside: 'remove' });
  await applyMove(store, plan);
  assert.equal(await store.get(`projectMembers/${projectMemberId('arthur', 'lee')}`), null, 'removed as chosen');
  // Work continues in the destination before the undo.
  await tasks.editTask(asUser('george'), 'george', { id: 'a2', orgId: 'cp', projectId: 'arthur' }, { title: 'Pay the tax bill (paid)' });
  const newId = await tasks.createTask(asUser('george'), 'george', { orgId: 'cp', projectId: 'arthur', title: 'Created after the move' });

  const { writes } = await planUndo(store, plan.moveRecord);
  await applyWrites(store, writes);
  assert.deepEqual(await validateMove(store, { projectId: 'arthur', destOrgId: 'gcp' }), []);
  assert.equal((await store.get('tasks/a2')).title, 'Pay the tax bill (paid)', 'later edits kept');
  assert.equal((await store.get(`tasks/${newId}`)).orgId, 'gcp', 'records created after the move come back too');
  assert.equal((await store.get('tasks/a3')).assigneeId, 'lee', 'assignee restored');
  assert.equal((await store.get(`projectMembers/${projectMemberId('arthur', 'lee')}`)).orgId, 'gcp', 'roster place restored');
  assert.equal((await store.get('invites/i1')).status, 'pending', 'invitation restored');
  const moved = (await store.where('activity', 'projectId', 'arthur')).filter((r) => r.data.text.startsWith('Moved from'));
  assert.equal(moved.length, 0, 'the "Moved" history entries are removed');
  await assertSucceeds(getDoc(doc(asUser('lee'), 'tasks/a1')));
  await assertFails(getDoc(doc(asUser('pat'), 'tasks/a1')));
});

test('a project whose records are spread over a third organization is refused', async () => {
  await raw((db) => updateDoc(doc(db, 'comments/c1'), { orgId: 'elsewhere' }));
  const plan = await planMove(emulatorStore(), DECIDED);
  assert.equal(plan.ready, false);
  assert.match(plan.report.problems[0], /elsewhere/);
});

test('deleting a planned record after the dry run also aborts', async () => {
  const store = emulatorStore();
  const plan = await planMove(store, DECIDED);
  await raw((db) => deleteDoc(doc(db, 'comments/c1')));
  await assert.rejects(applyMove(store, plan), { code: 'app/move-conflict' });
});
