// Three organization roles (ADR-018), against the Firestore emulator, through the app's own services where
// they exist. Every name and email is synthetic.
// Run with: npm run test:rules
//
// Cast, organization "club":
//   own   owner
//   adm   administrator, on no project at all
//   vie   viewer
//   lmgr  legacy 'member' who is a legacy project MANAGER of p1   (must not gain editing)
//   lcon  legacy 'member' who is a legacy project contributor of p1
// Organization "far": out (owner), with project q1 and a task; nobody from club is in it.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import * as tasks from '../src/services/tasks.js';
import { createProject, updateProject, addProjectMember, setProjectRole } from '../src/services/projects.js';
import { promoteToAdmin, removeOrgMember, setOrgRole, updateOrganization } from '../src/services/orgs.js';
import { acceptInvite, createInvite } from '../src/services/invites.js';
import { taskFormValues } from '../src/lib/taskForm.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const email = (uid) => `${uid}@example.com`;
const card = (uid) => ({ name: `Synthetic ${uid}`, email: email(uid), phone: '' });
const asUser = (uid) => env.authenticatedContext(uid, { email: email(uid), email_verified: true }).firestore();
const member = (orgId, uid, role) => [`orgMembers/${orgMemberId(orgId, uid)}`, { orgId, uid, role, ...card(uid), addedBy: 'own', createdAt: when, viaInvite: null }];
const roster = (projectId, uid, role) => [`projectMembers/${projectMemberId(projectId, uid)}`, { projectId, orgId: 'club', uid, role, addedBy: 'own', createdAt: when, viaInvite: null }];
const baseTask = (id, extra = {}) => [`tasks/${id}`, {
  orgId: 'club', projectId: 'p1', title: `Task ${id}`, description: '', status: 'todo', priority: 'normal',
  assigneeId: null, assignedBy: null, createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null, ...extra,
}];

async function seed() {
  const docs = [
    ['orgs/club', { name: 'Synthetic Garden Club', kind: 'org', ownerId: 'own', createdAt: when }],
    member('club', 'own', 'owner'), member('club', 'adm', 'admin'), member('club', 'vie', 'viewer'),
    member('club', 'lmgr', 'member'), member('club', 'lcon', 'member'),
    ['projects/p1', { orgId: 'club', name: 'Spring', description: '', status: 'active', createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null }],
    roster('p1', 'own', 'manager'), roster('p1', 'lmgr', 'manager'), roster('p1', 'lcon', 'contributor'),
    baseTask('t1'),
    baseTask('t-lmgr', { assigneeId: 'lmgr', assignedBy: 'own', createdBy: 'lmgr' }),
    baseTask('t-vie', { assigneeId: 'vie', assignedBy: 'own' }),
    ['comments/c-vie', { taskId: 't1', projectId: 'p1', orgId: 'club', authorId: 'vie', text: 'I have an extra faucet.', createdAt: when }],
    ['comments/c-own', { taskId: 't1', projectId: 'p1', orgId: 'club', authorId: 'own', text: 'Thanks!', createdAt: when }],
    ['orgs/far', { name: 'Synthetic Far Away', kind: 'org', ownerId: 'out', createdAt: when }],
    [`orgMembers/${orgMemberId('far', 'out')}`, { orgId: 'far', uid: 'out', role: 'owner', ...card('out'), addedBy: 'out', createdAt: when, viaInvite: null }],
    ['projects/q1', { orgId: 'far', name: 'Far project', description: '', status: 'active', createdBy: 'out', createdAt: when, updatedAt: when, dueDate: null }],
    ['tasks/far-t', { orgId: 'far', projectId: 'q1', title: 'Far task', description: '', status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'out', createdAt: when, updatedAt: when }],
    ['members/new', { name: 'Synthetic new', email: email('new'), phone: '(555) 555-0100', createdAt: when }],
  ];
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, data] of docs) await setDoc(doc(ctx.firestore(), path), data);
  });
}
const raw = async (path) => {
  let data = null;
  await env.withSecurityRulesDisabled(async (ctx) => { const s = await getDoc(doc(ctx.firestore(), path)); data = s.exists() ? s.data() : null; });
  return data;
};
const taskOf = async (id) => ({ id, ...(await raw(`tasks/${id}`)) });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());
beforeEach(async () => { await env.clearFirestore(); await seed(); });

// ---------------------------------------------------------------- creating
test('owners and administrators create projects with no project membership; viewers and legacy managers cannot', async () => {
  for (const who of ['own', 'adm']) {
    const id = await createProject(asUser(who), who, 'club', { name: `By ${who}` });
    assert.equal((await raw(`projects/${id}`)).createdBy, who);
    assert.equal(await raw(`projectMembers/${projectMemberId(id, who)}`), null, 'no roster entry is written');
  }
  for (const who of ['vie', 'lmgr', 'lcon']) {
    await assertFails(createProject(asUser(who), who, 'club', { name: 'Nope' }));
  }
});

test('administrators create and assign tasks in projects they are not on; viewers and legacy roles cannot', async () => {
  const id = await tasks.createTask(asUser('adm'), 'adm', { orgId: 'club', projectId: 'p1', title: 'Order mulch', assigneeId: 'vie' });
  const t = await raw(`tasks/${id}`);
  assert.equal(t.assigneeId, 'vie', 'any organization member may be made responsible');
  assert.equal(t.assignedBy, 'adm');
  for (const who of ['vie', 'lmgr', 'lcon']) {
    await assertFails(tasks.createTask(asUser(who), who, { orgId: 'club', projectId: 'p1', title: 'Nope' }));
    await assertFails(tasks.createTask(asUser(who), who, { orgId: 'club', projectId: 'p1', title: 'Mine', assigneeId: who }));
  }
  await assertFails(tasks.createTask(asUser('adm'), 'adm', { orgId: 'club', projectId: 'p1', title: 'Outsider', assigneeId: 'out' }), 'never someone outside the organization');
});

// ---------------------------------------------------------------- editing
test('Edit task Save: an administrator changes every field of a task held by someone else, with history', async () => {
  const before0 = await taskOf('t-vie');
  const initial = taskFormValues(before0);
  const form = { ...initial, title: 'Fix the kitchen tap', category: 'delegated', delegatedTo: 'Ace Plumbing', assigneeId: 'lcon', dueDate: '2027-03-01' };
  assert.equal(await tasks.saveTask(asUser('adm'), 'adm', before0, initial, form, { nameOf: () => 'Synthetic lcon' }), true);
  const t = await raw('tasks/t-vie');
  assert.deepEqual([t.title, t.status, t.delegatedTo, t.assigneeId, t.assignedBy, t.dueDate], ['Fix the kitchen tap', 'waiting', 'Ace Plumbing', 'lcon', 'adm', '2027-03-01']);
  let types = [];
  await env.withSecurityRulesDisabled(async (ctx) => {
    types = (await getDocs(query(collection(ctx.firestore(), 'activity'), where('taskId', '==', 't-vie')))).docs.map((d) => d.data().type).sort();
  });
  assert.deepEqual(types, ['assigned', 'edited', 'status']);
});

test('viewers and legacy project roles cannot edit, change state, assign, take, give back or delete, even their own task', async () => {
  for (const [who, id] of [['vie', 't-vie'], ['lmgr', 't-lmgr'], ['lcon', 't1']]) {
    const db = asUser(who);
    const t = await taskOf(id);
    const initial = taskFormValues(t);
    await assertFails(tasks.saveTask(db, who, t, initial, { ...initial, title: 'Changed' }));
    await assertFails(tasks.setCategory(db, who, t, 'done'));
    await assertFails(tasks.assignTask(db, who, t, 'own', 'Owner'));
    await assertFails(tasks.editTask(db, who, t, { title: 'Changed' }));
    // claimTask reports any refusal as app/already-taken (to the UI, the usual reason).
    if (!t.assigneeId) await assert.rejects(tasks.claimTask(db, who, t), (e) => ['permission-denied', 'app/already-taken'].includes(e.code));
    if (t.assigneeId === who) await assertFails(tasks.giveBack(db, who, t));
    await assertFails(tasks.deleteTask(db, id));
    await assertFails(setDoc(doc(db, 'activity', `fake-${who}`), {
      taskId: id, projectId: 'p1', orgId: 'club', actorId: who, type: 'update', text: 'sneaky', createdAt: serverTimestamp(),
    }));
  }
  assert.equal((await raw('tasks/t-lmgr')).title, 'Task t-lmgr');
});

test('legacy project managers no longer manage the project or its roster', async () => {
  const db = asUser('lmgr');
  await assertFails(updateProject(db, 'p1', { name: 'Renamed' }));
  await assertFails(updateProject(db, 'p1', { status: 'archived' }));
  await assertFails(addProjectMember(db, 'lmgr', { projectId: 'p1', orgId: 'club', uid: 'vie', role: 'manager' }));
  await assertFails(setProjectRole(db, 'p1', 'lcon', 'manager'));
  await assertSucceeds(updateProject(asUser('adm'), 'p1', { name: 'Renamed', shortLabel: 'SPRING' }));
});

// ---------------------------------------------------------------- comments
test('viewers comment, edit and delete their own; administrators may delete any comment', async () => {
  const vie = asUser('vie');
  const t = await taskOf('t1');
  const id = await tasks.addComment(vie, 'vie', t, 'I can bring a ladder.');
  assert.equal((await raw(`comments/${id}`)).authorId, 'vie');
  await assertSucceeds(tasks.updateComment(vie, id, 'I can bring two ladders.'));
  await assertFails(tasks.updateComment(vie, 'c-own', 'Edited by someone else'));
  await assertFails(tasks.deleteComment(vie, 'c-own'));
  await assertSucceeds(tasks.deleteComment(vie, id));
  await assertFails(tasks.deleteComment(asUser('lmgr'), 'c-vie'), 'a legacy manager is a viewer');
  await assertSucceeds(tasks.deleteComment(asUser('adm'), 'c-vie'));
  await assertSucceeds(tasks.addComment(asUser('lcon'), 'lcon', t, 'Legacy members comment too.'));
});

// ---------------------------------------------------------------- organization boundaries
test('nothing crosses organizations: no reading, creating, editing or commenting in another', async () => {
  const adm = asUser('adm');
  await assertFails(getDoc(doc(adm, 'tasks', 'far-t')));
  await assertFails(getDocs(query(collection(adm, 'tasks'), where('orgId', '==', 'far'))));
  await assertFails(tasks.createTask(adm, 'adm', { orgId: 'far', projectId: 'q1', title: 'Intruder' }));
  await assertFails(tasks.createTask(adm, 'adm', { orgId: 'club', projectId: 'q1', title: 'Mislabeled' }), 'a project of another org under my org id');
  await assertFails(tasks.addComment(adm, 'adm', { id: 'far-t', projectId: 'q1', orgId: 'far' }, 'Hello'));
  await assertFails(updateDoc(doc(adm, 'tasks', 'far-t'), { title: 'Hacked', updatedAt: serverTimestamp() }));
  await assertFails(createProject(adm, 'adm', 'far', { name: 'Intruder' }));
  await assertFails(updateOrganization(asUser('own'), 'far', { name: 'Taken', shortLabel: '' }));
});

// ---------------------------------------------------------------- deleting
test('tasks are deleted only by owners and administrators; projects and organizations never', async () => {
  await assertSucceeds(tasks.deleteTask(asUser('adm'), 't-vie'));
  assert.equal(await raw('tasks/t-vie'), null);
  assert.ok(await raw('comments/c-vie'), 'comments are not cascaded (they stay in the records)');
  await assertFails(deleteDoc(doc(asUser('own'), 'projects', 'p1')));
  await assertFails(deleteDoc(doc(asUser('own'), 'orgs', 'club')));
});

// ---------------------------------------------------------------- roles, invitations and membership
test('the owner changes roles either way; legacy member can become viewer or administrator', async () => {
  const own = asUser('own');
  await assertSucceeds(setOrgRole(own, 'club', 'lmgr', 'viewer'));
  await assertSucceeds(setOrgRole(own, 'club', 'vie', 'admin'));
  await assertSucceeds(setOrgRole(own, 'club', 'vie', 'viewer'));
  await assertFails(updateDoc(doc(own, 'orgMembers', orgMemberId('club', 'vie')), { role: 'owner' }));
  await assertFails(setOrgRole(own, 'club', 'own', 'admin'), 'never their own role');
  await assertFails(updateDoc(doc(own, 'orgMembers', orgMemberId('club', 'vie')), { role: 'superuser' }));
  await assert.rejects(setOrgRole(own, 'club', 'vie', 'superuser'), /Unknown role/, 'the service refuses unknown roles too');
});

test('administrators promote a viewer (or legacy member) of their organization to administrator, and nothing more', async () => {
  const adm = asUser('adm');
  await assertSucceeds(promoteToAdmin(adm, 'adm', 'club', { uid: 'vie', role: 'viewer' }));
  assert.equal((await raw(`orgMembers/${orgMemberId('club', 'vie')}`)).role, 'admin');
  await assertSucceeds(promoteToAdmin(adm, 'adm', 'club', { uid: 'lmgr', role: 'member' }));
  assert.equal((await raw(`orgMembers/${orgMemberId('club', 'lmgr')}`)).role, 'admin');
  // ...but never demotes an administrator, never touches the owner, never makes anyone owner.
  await assertFails(setOrgRole(adm, 'club', 'vie', 'viewer'), 'demoting an administrator stays owner-only');
  await assertFails(updateDoc(doc(adm, 'orgMembers', orgMemberId('club', 'own')), { role: 'admin' }));
  await assertFails(updateDoc(doc(adm, 'orgMembers', orgMemberId('club', 'lcon')), { role: 'owner' }));
  await assertFails(updateDoc(doc(adm, 'orgMembers', orgMemberId('club', 'adm')), { role: 'owner' }), 'not their own record either');
  await assertFails(updateDoc(doc(adm, 'orgMembers', orgMemberId('club', 'lcon')), { role: 'admin', name: 'Renamed' }), 'role only');
  await assertFails(updateDoc(doc(adm, 'orgs', 'club'), { ownerId: 'adm' }), 'no ownership transfer');
  // The service refuses anything but a viewer before writing.
  await assert.rejects(promoteToAdmin(adm, 'adm', 'club', { uid: 'own', role: 'owner' }), /Only a viewer/);
  await assert.rejects(promoteToAdmin(adm, 'adm', 'club', { uid: 'adm', role: 'viewer' }), /Only a viewer/);
});

test('viewers cannot promote themselves or anyone else; nobody promotes across organizations', async () => {
  for (const who of ['vie', 'lcon']) {
    await assertFails(setOrgRole(asUser(who), 'club', who, 'admin'), `${who} cannot promote themselves`);
    await assertFails(updateDoc(doc(asUser(who), 'orgMembers', orgMemberId('club', who)), { role: 'admin' }));
    await assertFails(setOrgRole(asUser(who), 'club', 'lmgr', 'admin'), `${who} cannot promote others`);
  }
  // An administrator (or owner) of club has no say in far, and far's owner none in club.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'orgMembers', orgMemberId('far', 'fv')), { orgId: 'far', uid: 'fv', role: 'viewer', ...card('fv'), addedBy: 'out', createdAt: when, viaInvite: null });
  });
  await assertFails(setOrgRole(asUser('adm'), 'far', 'fv', 'admin'));
  await assertFails(setOrgRole(asUser('own'), 'far', 'fv', 'admin'));
  await assertFails(setOrgRole(asUser('out'), 'club', 'vie', 'admin'));
  assert.equal((await raw(`orgMembers/${orgMemberId('far', 'fv')}`)).role, 'viewer');
  assert.equal((await raw(`orgMembers/${orgMemberId('club', 'vie')}`)).role, 'viewer');
});

test('administrators invite viewers, only the owner invites administrators; a viewer invitation is accepted as viewer', async () => {
  const club = { id: 'club', name: 'Synthetic Garden Club' };
  await assertFails(createInvite(asUser('adm'), { uid: 'adm', name: 'Synthetic adm' }, { org: club, email: 'x@example.com', orgRole: 'admin' }));
  await assertFails(createInvite(asUser('vie'), { uid: 'vie', name: 'Synthetic vie' }, { org: club, email: 'x@example.com', orgRole: 'viewer' }));
  await assertSucceeds(createInvite(asUser('own'), { uid: 'own', name: 'Synthetic own' }, { org: club, email: 'y@example.com', orgRole: 'admin' }));
  const id = await createInvite(asUser('adm'), { uid: 'adm', name: 'Synthetic adm' }, { org: club, email: email('new'), orgRole: 'viewer' });
  const invite = { id, ...(await raw(`invites/${id}`)) };
  await acceptInvite(asUser('new'), 'new', card('new'), invite);
  assert.equal((await raw(`orgMembers/${orgMemberId('club', 'new')}`)).role, 'viewer');
  // Older clients still send 'member' (= viewer); still accepted.
  await assertSucceeds(createInvite(asUser('adm'), { uid: 'adm', name: 'Synthetic adm' }, { org: club, email: 'z@example.com', orgRole: 'member' }));
});

test('administrators remove viewers (and legacy members), never administrators or the owner', async () => {
  const adm = asUser('adm');
  await assertSucceeds(removeOrgMember(adm, 'club', 'vie'));
  await assertSucceeds(removeOrgMember(adm, 'club', 'lcon', ['p1']));
  await assertFails(removeOrgMember(asUser('lmgr'), 'club', 'lcon'));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const [p, d] = member('club', 'adm2', 'admin');
    await setDoc(doc(ctx.firestore(), p), d);
  });
  await assertFails(removeOrgMember(adm, 'club', 'adm2'));
  await assertFails(removeOrgMember(adm, 'club', 'own'));
});

test('a viewer can still leave, keep their card current and message as before', async () => {
  const vie = asUser('vie');
  await assertSucceeds(updateDoc(doc(vie, 'orgMembers', orgMemberId('club', 'vie')), { name: 'Synthetic Viewer Renamed' }));
  await assertSucceeds(removeOrgMember(vie, 'club', 'vie'));
});

test('batch writes are all or nothing: a viewer cannot slip a task edit into an allowed comment batch', async () => {
  const vie = asUser('vie');
  const batch = writeBatch(vie);
  batch.set(doc(collection(vie, 'comments')), { taskId: 't1', projectId: 'p1', orgId: 'club', authorId: 'vie', text: 'ok', createdAt: serverTimestamp() });
  batch.update(doc(vie, 'tasks', 't1'), { status: 'done', updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});
