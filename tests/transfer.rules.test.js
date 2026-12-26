// Moving a project to another organization (src/services/transfer.js + firestore.rules), against the
// Firestore emulator. Every name and email is synthetic. Run with: npm run test:rules
//
// Cast:
//   george  owner of alano, ADMIN of hoa (may move between them)
//   ann     admin of alano only
//   mia     member of alano, MANAGER of "meet"; owner of gala
//   cal     member of alano only, contributor on "meet", holds calTask
//   sam     member of alano AND hoa, contributor on "meet", holds samTask
//   dee     member of alano only, on no project
//   xena    owner of hoa
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { Timestamp, collection, deleteDoc, deleteField, serverTimestamp, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import * as transfer from '../src/services/transfer.js';
import * as projects from '../src/services/projects.js';
import * as tasks from '../src/services/tasks.js';
import * as orgs from '../src/services/orgs.js';
import * as invites from '../src/services/invites.js';
import { movePlan } from '../src/lib/transfer.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const email = (uid) => `${uid}@example.com`;
const card = (uid) => ({ name: uid, email: email(uid), phone: '(555) 555-0100' });
const asUser = (uid, opts = {}) => env.authenticatedContext(uid, { email: email(uid), email_verified: true, ...opts }).firestore();
const member = (orgId, uid, role) => [`orgMembers/${orgMemberId(orgId, uid)}`, { orgId, uid, role, ...card(uid), addedBy: 'george', createdAt: when, viaInvite: null }];
const onProject = (orgId, projectId, uid, role) => [`projectMembers/${projectMemberId(projectId, uid)}`, { projectId, orgId, uid, role, addedBy: 'george', createdAt: when, viaInvite: null }];
const project = (orgId, id, name) => [`projects/${id}`, { orgId, name, description: '', status: 'active', createdBy: 'mia', createdAt: when, updatedAt: when, dueDate: '2026-02-01' }];
const task = (id, orgId, projectId, extra = {}) => [`tasks/${id}`, {
  orgId, projectId, title: `Task ${id}`, description: '', status: 'todo', priority: 'normal',
  assigneeId: null, assignedBy: null, createdBy: 'mia', createdAt: when, updatedAt: when, dueDate: '2026-01-15', followUpDate: null, ...extra,
}];
const invite = (id, extra = {}) => [`invites/${id}`, {
  orgId: 'alano', orgName: 'Alano Club', projectId: 'meet', projectName: 'Monthly meeting', email: 'newbie@example.com',
  orgRole: 'member', projectRole: 'contributor', invitedBy: 'george', invitedByName: 'george', status: 'pending',
  createdAt: when, expiresAt: Timestamp.fromDate(new Date('2099-01-01')), acceptedBy: null, acceptedAt: null, ...extra,
}];

async function seed(docs) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [p, data] of docs) await setDoc(doc(ctx.firestore(), p), data);
  });
}
async function raw(fn) {
  let out;
  await env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); });
  return out;
}
const rows = (db, name, field, value) => getDocs(query(collection(db, name), where(field, '==', value))).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());
async function reset() {
  await env.clearFirestore();
  const docs = [
    ['orgs/alano', { name: 'Alano Club', kind: 'org', ownerId: 'george', createdAt: when }],
    ['orgs/hoa', { name: 'Meadow Lake', kind: 'org', ownerId: 'xena', createdAt: when }],
    ['orgs/gala', { name: 'Gala Committee', kind: 'org', ownerId: 'mia', createdAt: when }],
    member('alano', 'george', 'owner'), member('alano', 'ann', 'admin'), member('alano', 'mia', 'member'),
    member('alano', 'cal', 'member'), member('alano', 'sam', 'member'), member('alano', 'dee', 'member'),
    member('hoa', 'xena', 'owner'), member('hoa', 'george', 'admin'), member('hoa', 'sam', 'admin'), // sam edits in the destination (ADR-018)
    member('gala', 'mia', 'owner'),
    project('alano', 'meet', 'Monthly meeting'),
    project('hoa', 'pool', 'Pool opening'),
    onProject('alano', 'meet', 'mia', 'manager'), onProject('alano', 'meet', 'cal', 'contributor'), onProject('alano', 'meet', 'sam', 'contributor'),
    onProject('hoa', 'pool', 'xena', 'manager'),
    task('calTask', 'alano', 'meet', { assigneeId: 'cal', assignedBy: 'mia', status: 'doing' }),
    task('samTask', 'alano', 'meet', { assigneeId: 'sam', assignedBy: 'mia', followUpDate: '2026-01-10' }),
    task('openTask', 'alano', 'meet'),
    task('poolTask', 'hoa', 'pool', { createdBy: 'xena' }),
    ['comments/c1', { taskId: 'calTask', projectId: 'meet', orgId: 'alano', authorId: 'mia', text: 'Thanks', createdAt: when }],
    ['activity/a1', { taskId: 'calTask', projectId: 'meet', orgId: 'alano', actorId: 'mia', type: 'assigned', text: 'Assigned to cal', createdAt: when }],
    ['activity/a2', { taskId: 'samTask', projectId: 'meet', orgId: 'alano', actorId: 'mia', type: 'created', text: 'Task samTask', createdAt: when }],
    invite('inv1'),
  ];
  for (const uid of ['george', 'ann', 'mia', 'cal', 'sam', 'dee', 'xena', 'newbie']) docs.push([`members/${uid}`, { ...card(uid), createdAt: when }]);
  await seed(docs);
}
beforeEach(reset);

const MEET = { projectId: 'meet', from: 'alano', to: 'hoa' };
const ALL = { unassign: true, removeMembers: true };

test('only an owner/admin of both organizations can move a project; a project manager alone cannot', async () => {
  await assertFails(transfer.startMove(asUser('ann'), 'ann', MEET)); // admin of the source only
  await assertFails(transfer.startMove(asUser('xena'), 'xena', MEET)); // owner of the destination only
  await assertFails(transfer.startMove(asUser('mia'), 'mia', { ...MEET, to: 'gala' })); // project manager + owner of the destination
  await assertFails(transfer.startMove(asUser('cal'), 'cal', MEET));
  // Not by editing the project directly, either.
  await assertFails(updateDoc(doc(asUser('george'), 'projects/meet'), { orgId: 'hoa' }));
  // Never into another account's Personal workspace.
  await seed([['orgs/personal-xena', { name: 'Personal', kind: 'personal', ownerId: 'xena', createdAt: when }], member('personal-xena', 'xena', 'owner')]);
  await assertFails(transfer.startMove(asUser('george'), 'george', { ...MEET, to: 'personal-xena' }));
  const p = await raw((db) => getDoc(doc(db, 'projects/meet')));
  assert.equal(p.data().orgId, 'alano', 'nothing moved');
  await assertSucceeds(transfer.startMove(asUser('george'), 'george', MEET));
});

test('a move carries every record along, keeps ids and dates, and switches who can see it', async () => {
  const result = await transfer.moveProject(asUser('george'), 'george', { ...MEET, ...ALL });
  assert.ok(result.moved >= 9);
  await raw(async (db) => {
    const p = (await getDoc(doc(db, 'projects/meet'))).data();
    assert.equal(p.orgId, 'hoa');
    assert.ok(!('moveFrom' in p) && !('moveBy' in p), 'marker cleared');
    assert.equal(p.name, 'Monthly meeting');
    assert.equal(p.dueDate, '2026-02-01');
    assert.equal(p.createdBy, 'mia');
    const t = await rows(db, 'tasks', 'projectId', 'meet');
    assert.deepEqual(t.map((x) => x.id).sort(), ['calTask', 'openTask', 'samTask'], 'same ids');
    assert.ok(t.every((x) => x.orgId === 'hoa'));
    assert.ok(t.every((x) => x.updatedAt.isEqual(when) && x.createdAt.isEqual(when)), 'dates untouched');
    const byId = Object.fromEntries(t.map((x) => [x.id, x]));
    assert.equal(byId.samTask.assigneeId, 'sam', 'an assignee in the destination keeps the task');
    assert.equal(byId.samTask.followUpDate, '2026-01-10');
    assert.equal(byId.calTask.assigneeId, null, 'an assignee outside the destination is unassigned (as chosen)');
    assert.equal(byId.calTask.status, 'doing', 'status kept');
    for (const name of ['comments', 'activity']) {
      const list = await rows(db, name, 'projectId', 'meet');
      assert.ok(list.length > 0 && list.every((x) => x.orgId === 'hoa'), `${name} followed`);
    }
    const roster = await rows(db, 'projectMembers', 'projectId', 'meet');
    assert.deepEqual(roster.map((m) => [m.uid, m.orgId]), [['sam', 'hoa']], 'only members of the destination stay on the project');
    assert.equal((await getDoc(doc(db, 'invites/inv1'))).data().status, 'revoked');
  });
  // Destination members now see it; source-only members don't.
  for (const who of ['xena', 'sam']) {
    await assertSucceeds(getDoc(doc(asUser(who), 'projects/meet')));
    await assertSucceeds(getDocs(tasks.projectTasksQuery(asUser(who), 'hoa', 'meet')));
  }
  for (const who of ['cal', 'dee', 'mia', 'ann']) {
    await assertFails(getDoc(doc(asUser(who), 'projects/meet')));
    await assertFails(getDoc(doc(asUser(who), 'tasks/calTask')));
    await assertFails(getDoc(doc(asUser(who), 'comments/c1')));
  }
  // Work continues in the destination only.
  await assertSucceeds(tasks.createTask(asUser('sam'), 'sam', { orgId: 'hoa', projectId: 'meet', title: 'Book a room' }));
  await assertFails(tasks.createTask(asUser('sam'), 'sam', { orgId: 'alano', projectId: 'meet', title: 'Wrong place' }));
});

test('without explicit choices for members and assignees outside the destination, nothing is written', async () => {
  const db = asUser('george');
  const nameOf = (u) => u;
  const plan = movePlan({
    project: { id: 'meet', name: 'Monthly meeting' }, from: { id: 'alano', name: 'Alano Club', kind: 'org' }, to: { id: 'hoa', name: 'Meadow Lake', kind: 'org' },
    fromMembers: ['george', 'ann', 'mia', 'cal', 'sam', 'dee'].map((uid) => ({ uid, name: uid })),
    toMembers: ['xena', 'george', 'sam'].map((uid) => ({ uid, name: uid })),
    roster: [{ uid: 'mia' }, { uid: 'cal' }, { uid: 'sam' }],
    tasks: [{ id: 'calTask', assigneeId: 'cal' }, { id: 'samTask', assigneeId: 'sam' }, { id: 'openTask', assigneeId: null }],
    counts: await transfer.readMoveCounts(db, { id: 'meet', orgId: 'alano' }),
    nameOf,
  });
  assert.deepEqual(plan.counts, { tasks: 3, comments: 1, history: 2, memberships: 3, invites: 1 });
  assert.deepEqual(plan.gain, ['xena']);
  assert.deepEqual(plan.lose, ['ann', 'cal', 'dee', 'mia']);
  assert.deepEqual(plan.membersOutside.map((m) => m.uid), ['mia', 'cal']);
  assert.deepEqual(plan.assigneesOutside, [{ uid: 'cal', name: 'cal', count: 1 }]);
  await assert.rejects(transfer.moveProject(db, 'george', { ...MEET, plan }), { code: 'app/move-needs-choice' });
  await assert.rejects(transfer.moveProject(db, 'george', { ...MEET, plan, removeMembers: true }), { code: 'app/move-needs-choice' });
  assert.equal((await raw((d) => getDoc(doc(d, 'projects/meet')))).data().orgId, 'alano', 'nothing moved');
  await assertSucceeds(transfer.moveProject(db, 'george', { ...MEET, plan, ...ALL }));
});

test('pending invitations to the project are cancelled and can never grant access in the destination', async () => {
  await transfer.moveProject(asUser('george'), 'george', { ...MEET, ...ALL });
  const newbie = asUser('newbie');
  await assertFails(invites.acceptInvite(newbie, 'newbie', card('newbie'), { id: 'inv1', ...invite('inv1')[1] }));
  // Even an invitation that somehow stayed pending (the rules check the project's current organization).
  await seed([invite('inv2')]);
  await assertFails(invites.acceptInvite(newbie, 'newbie', card('newbie'), { id: 'inv2', ...invite('inv2')[1] }));
  await assertFails(getDoc(doc(newbie, 'projects/meet')));
  // An invitation to the source organization alone still works, and grants only the source.
  await seed([invite('inv3', { projectId: null, projectName: null, projectRole: null })]);
  await assertSucceeds(invites.acceptInvite(newbie, 'newbie', card('newbie'), { id: 'inv3', ...invite('inv3', { projectId: null, projectName: null, projectRole: null })[1] }));
  await assertFails(getDoc(doc(newbie, 'projects/meet')));
});

test('records can only follow their project: nothing can be pulled into another organization', async () => {
  // Before any move, even an owner/admin of both can't change a record's organization.
  for (const [p, patch] of [['tasks/openTask', { orgId: 'hoa' }], ['comments/c1', { orgId: 'hoa' }], ['activity/a1', { orgId: 'hoa' }], [`projectMembers/${projectMemberId('meet', 'sam')}`, { orgId: 'hoa' }]]) {
    await assertFails(updateDoc(doc(asUser('george'), p), patch));
  }
  await transfer.startMove(asUser('george'), 'george', MEET);
  // Only to where the project now is, and only by an owner/admin there.
  await assertFails(updateDoc(doc(asUser('george'), 'tasks/openTask'), { orgId: 'gala' }));
  await assertFails(updateDoc(doc(asUser('cal'), 'tasks/openTask'), { orgId: 'hoa' })); // not in the destination
  await assertFails(updateDoc(doc(asUser('mia'), 'activity/a1'), { orgId: 'hoa' }));
  await assertSucceeds(updateDoc(doc(asUser('xena'), 'activity/a1'), { orgId: 'hoa' }));
  // History text can never change on the way.
  await assertFails(updateDoc(doc(asUser('george'), 'activity/a2'), { orgId: 'hoa', text: 'rewritten' }));
  // A task can't change anything else while moving, nor drop an assignee who is in the destination.
  await assertFails(updateDoc(doc(asUser('george'), 'tasks/samTask'), { orgId: 'hoa', title: 'Changed' }));
  await assertFails(updateDoc(doc(asUser('george'), 'tasks/samTask'), { orgId: 'hoa', assigneeId: null, assignedBy: null }));
  // ...nor keep one who isn't.
  await assertFails(updateDoc(doc(asUser('george'), 'tasks/calTask'), { orgId: 'hoa' }));
  // A member outside the destination can't come along.
  await assertFails(updateDoc(doc(asUser('george'), `projectMembers/${projectMemberId('meet', 'cal')}`), { orgId: 'hoa' }));
  // Other projects are untouched by all of this.
  await assertFails(updateDoc(doc(asUser('xena'), 'tasks/poolTask'), { orgId: 'alano' }));
});

test('one move at a time, and work done while a move is under way is carried along', async () => {
  await orgs.createPersonalWorkspace(asUser('george'), 'george', card('george'));
  const results = await Promise.allSettled([
    transfer.startMove(asUser('george'), 'george', MEET),
    transfer.startMove(asUser('george'), 'george', { ...MEET, to: 'personal-george' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'exactly one move starts');
  const to = (await raw((db) => getDoc(doc(db, 'projects/meet')))).data().orgId;
  // While it runs, records not yet moved are read-only: nobody in the source can change what was previewed...
  await assertFails(tasks.addComment(asUser('cal'), 'cal', { id: 'calTask', orgId: 'alano', projectId: 'meet' }, 'On my way'));
  // ...and new tasks can only be created where the project now is.
  await assertFails(tasks.createTask(asUser('mia'), 'mia', { orgId: 'alano', projectId: 'meet', title: 'Late' }));
  // A record that still lands in the source somehow (an old client, a write that raced the start) is
  // picked up by the next pass.
  await seed([['comments/late', { taskId: 'calTask', projectId: 'meet', orgId: 'alano', authorId: 'cal', text: 'Late note', createdAt: when }]]);
  await assert.rejects(transfer.startMove(asUser('george'), 'george', { ...MEET, from: to, to: 'alano' }), { code: 'app/move-in-progress' });
  // ...and the rules refuse a second move until the first finishes, whatever the client does.
  await assertFails(updateDoc(doc(asUser('george'), 'projects/meet'), { orgId: 'alano', moveFrom: to, moveBy: 'george', updatedAt: serverTimestamp() }));
  await transfer.finishMove(asUser('george'), 'george', { ...MEET, to, ...ALL });
  await raw(async (db) => {
    const comments = await rows(db, 'comments', 'projectId', 'meet');
    assert.equal(comments.length, 2);
    assert.ok(comments.every((c) => c.orgId === to), 'the comment written mid-move followed too');
  });
});

test('an interrupted move exposes nothing new and can be finished later; a refused write is retried after a choice', async () => {
  await transfer.startMove(asUser('george'), 'george', MEET);
  const marked = (await raw((db) => getDoc(doc(db, 'projects/meet')))).data();
  assert.equal(marked.moveFrom, 'alano');
  assert.equal(marked.moveBy, 'george');
  // Not yet moved: still only readable by the source organization. The destination doesn't see it early.
  await assertFails(getDoc(doc(asUser('xena'), 'tasks/openTask')));
  await assertSucceeds(getDoc(doc(asUser('dee'), 'tasks/openTask')));
  // Meanwhile a task was handed to someone outside the destination: without the choice, finishing stops.
  await raw((db) => updateDoc(doc(db, 'tasks/samTask'), { assigneeId: 'cal' }));
  await assert.rejects(transfer.finishMove(asUser('george'), 'george', { ...MEET, removeMembers: true }), { code: 'app/move-needs-choice' });
  assert.equal((await raw((db) => getDoc(doc(db, 'projects/meet')))).data().moveFrom, 'alano', 'still marked as moving');
  await transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL });
  await raw(async (db) => {
    assert.ok(!('moveFrom' in (await getDoc(doc(db, 'projects/meet'))).data()));
    assert.equal((await rows(db, 'tasks', 'orgId', 'alano')).filter((t) => t.projectId === 'meet').length, 0, 'nothing left behind');
  });
  // Clearing the marker early isn't possible for someone who isn't an owner/admin there.
});

test('Personal: a private project moves out; the default project stays; moving in keeps Personal owner-only', async () => {
  const g = asUser('george');
  await orgs.createPersonalWorkspace(g, 'george', card('george'));
  const plans = await projects.createProject(g, 'george', 'personal-george', { name: 'Plans' });
  const t = await tasks.createTask(g, 'george', { orgId: 'personal-george', projectId: plans, title: 'Draft budget', assigneeId: 'george' });
  await assertFails(getDoc(doc(asUser('mia'), `tasks/${t}`)));
  await transfer.moveProject(g, 'george', { projectId: plans, from: 'personal-george', to: 'alano' });
  await assertSucceeds(getDoc(doc(asUser('mia'), `tasks/${t}`)), 'now shared with the organization');
  assert.equal((await raw((db) => getDoc(doc(db, `tasks/${t}`)))).data().assigneeId, 'george');
  // The default Personal project can't move.
  await projects.ensurePersonalTasks(g, 'george', card('george'), { org: true, project: false });
  await assertFails(transfer.startMove(g, 'george', { projectId: 'personal-george-tasks', from: 'personal-george', to: 'alano' }));
  // Into my own Personal workspace: everyone else comes off the project and their tasks are unassigned.
  await transfer.moveProject(g, 'george', { ...MEET, to: 'personal-george', ...ALL });
  await raw(async (db) => {
    const roster = await rows(db, 'projectMembers', 'projectId', 'meet');
    assert.deepEqual(roster, [], 'nobody else is left on it (george was never on it)');
    const list = await rows(db, 'tasks', 'projectId', 'meet');
    assert.ok(list.every((x) => x.orgId === 'personal-george' && (x.assigneeId === null)));
    const members = await rows(db, 'orgMembers', 'orgId', 'personal-george');
    assert.deepEqual(members.map((m) => m.uid), ['george'], 'Personal still has only its owner');
  });
  for (const who of ['mia', 'sam', 'cal']) await assertFails(getDoc(doc(asUser(who), 'projects/meet')));
});

test('a project larger than one batch moves completely', async () => {
  const many = [];
  for (let i = 0; i < 260; i += 1) {
    many.push(task(`bulk${i}`, 'alano', 'meet'));
    many.push([`comments/bulk${i}`, { taskId: `bulk${i}`, projectId: 'meet', orgId: 'alano', authorId: 'mia', text: `Note ${i}`, createdAt: when }]);
  }
  await seed(many);
  let last = null;
  await transfer.moveProject(asUser('george'), 'george', { ...MEET, ...ALL, onProgress: (p) => { last = p; } });
  assert.ok(last.done === last.total && last.total > 500);
  await raw(async (db) => {
    assert.equal((await rows(db, 'tasks', 'orgId', 'hoa')).filter((x) => x.projectId === 'meet').length, 263);
    assert.equal((await rows(db, 'comments', 'orgId', 'hoa')).length, 261);
    assert.equal((await rows(db, 'comments', 'orgId', 'alano')).length, 0);
  });
});

// ------------------------------------------------------------------ every intermediate state
// The move is stopped before each of its commits in turn (batches of 2, then clearing the marker), and
// at each stop the access matrix below is checked against where every record actually is.

const COLLECTIONS = ['projectMembers', 'tasks', 'comments', 'activity'];
async function where_() {
  return raw(async (db) => {
    const out = {};
    for (const name of COLLECTIONS) {
      for (const r of await rows(db, name, 'projectId', 'meet')) out[`${name}/${r.id}`] = r.orgId;
    }
    out['projects/meet'] = (await getDoc(doc(db, 'projects/meet'))).data().orgId;
    return out;
  });
}
const stopAt = (k) => (step) => { if (step === k) throw Object.assign(new Error(`stopped before step ${k}`), { code: 'test/stop' }); };
const touch = (patch = {}) => ({ status: 'doing', updatedAt: serverTimestamp(), ...patch });

async function checkInterruptedState(label) {
  const at = await where_();
  const marker = await raw(async (db) => (await getDoc(doc(db, 'projects/meet'))).data());
  assert.equal(marker.orgId, 'hoa', `${label}: the project is in the destination`);
  assert.equal(marker.moveFrom, 'alano', `${label}: still marked as moving`);
  for (const [p, orgId] of Object.entries(at)) assert.ok(orgId === 'alano' || orgId === 'hoa', `${label}: ${p} is in one of the two organizations`);

  // Reads: each record is readable exactly by the members of the organization it is in right now.
  for (const [p, orgId] of Object.entries(at)) {
    if (p.startsWith('projectMembers/')) continue; // a member may always read their own entry; checked below
    const check = (ok) => (ok ? assertSucceeds : assertFails);
    await check(orgId === 'hoa')(getDoc(doc(asUser('xena'), p)));   // destination only
    await check(orgId === 'alano')(getDoc(doc(asUser('dee'), p)));  // source only (not yet moved = as before)
    await assertSucceeds(getDoc(doc(asUser('sam'), p)));           // in both
    await assertFails(getDoc(doc(asUser('newbie'), p)));            // in neither
  }
  for (const who of ['dee', 'cal', 'mia', 'ann', 'newbie']) await assertFails(getDoc(doc(asUser(who), 'projects/meet')));
  await assertSucceeds(getDoc(doc(asUser('xena'), 'projects/meet')));
  // Queries only ever return what that organization may see.
  const moved = Object.entries(at).filter(([p, o]) => p.startsWith('tasks/') && o === 'hoa').map(([p]) => p.slice(6)).sort();
  const xenaSees = (await getDocs(tasks.projectTasksQuery(asUser('xena'), 'hoa', 'meet'))).docs.map((d) => d.id).sort();
  assert.deepEqual(xenaSees, moved, `${label}: the destination sees exactly the moved tasks`);
  await assertFails(getDocs(tasks.projectTasksQuery(asUser('xena'), 'alano', 'meet')));

  // Writes on records not yet moved: nobody can change them (only the move can).
  for (const [who, id] of [['cal', 'calTask'], ['mia', 'openTask'], ['george', 'openTask'], ['sam', 'samTask']]) {
    if (at[`tasks/${id}`] === 'alano') await assertFails(updateDoc(doc(asUser(who), `tasks/${id}`), touch()));
  }
  for (const id of ['openTask', 'calTask']) {
    if (at[`tasks/${id}`] === 'alano') await assertFails(deleteDoc(doc(asUser('mia'), `tasks/${id}`)));
  }
  const samEntry = `projectMembers/${projectMemberId('meet', 'sam')}`;
  if (at[samEntry] === 'alano') {
    await assertFails(updateDoc(doc(asUser('ann'), samEntry), { role: 'manager' })); // source admin can't promote on the way out
    await assertFails(updateDoc(doc(asUser('george'), samEntry), { role: 'manager' }));
  }
  // Moved records: only destination members on the project work on them.
  if (at['tasks/samTask'] === 'hoa') await assertSucceeds(updateDoc(doc(asUser('sam'), 'tasks/samTask'), touch()));
  if (at['tasks/calTask'] === 'hoa') await assertFails(updateDoc(doc(asUser('cal'), 'tasks/calTask'), touch()));
  // Comments must match where their task is now, and their author must be there too.
  for (const orgId of ['alano', 'hoa']) {
    await assertFails(tasks.addComment(asUser('cal'), 'cal', { id: 'calTask', orgId, projectId: 'meet' }, 'Hello'));
    const fits = at['tasks/samTask'] === orgId && orgId === 'hoa';
    await (fits ? assertSucceeds : assertFails)(tasks.addComment(asUser('sam'), 'sam', { id: 'samTask', orgId, projectId: 'meet' }, 'Hello'));
  }
  // New tasks: only in the destination, only by someone there and on the project.
  await assertSucceeds(tasks.createTask(asUser('sam'), 'sam', { orgId: 'hoa', projectId: 'meet', title: `During ${label}` }));
  await assertFails(tasks.createTask(asUser('sam'), 'sam', { orgId: 'alano', projectId: 'meet', title: 'Source' }));
  await assertFails(tasks.createTask(asUser('mia'), 'mia', { orgId: 'alano', projectId: 'meet', title: 'Source' }));
  await assertFails(tasks.createTask(asUser('mia'), 'mia', { orgId: 'gala', projectId: 'meet', title: 'Mismatched' }));
  // An owner of the destination creates there without a project place (ADR-018).
  await assertSucceeds(tasks.createTask(asUser('xena'), 'xena', { orgId: 'hoa', projectId: 'meet', title: `Owner, ${label}` }));
  // Nobody but an owner/admin of both can declare the move finished.
  for (const who of ['xena', 'ann', 'sam']) {
    await assertFails(updateDoc(doc(asUser(who), 'projects/meet'), { moveFrom: deleteField(), moveBy: deleteField(), updatedAt: serverTimestamp() }));
  }
}

test('every intermediate state of a move: who can read and write what, then the move finishes', async () => {
  // How many commits an uninterrupted move makes with batches of 2.
  let steps = 0;
  await transfer.startMove(asUser('george'), 'george', MEET);
  await transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL, batchSize: 2, beforeStep: () => { steps += 1; } });
  assert.ok(steps >= 6, `several batches, then the marker (${steps})`);

  for (let k = 0; k < steps; k += 1) {
    await reset();
    const before = await where_();
    await transfer.startMove(asUser('george'), 'george', MEET);
    await assert.rejects(
      transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL, batchSize: 2, beforeStep: stopAt(k) }),
      { code: 'test/stop' },
    );
    await checkInterruptedState(`stopped before step ${k}`);
    // Resume ("Finish moving"): everything that existed, plus what was added on the way, ends up in the destination.
    await transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL, batchSize: 2 });
    const after = await where_();
    const p = await raw(async (db) => (await getDoc(doc(db, 'projects/meet'))).data());
    assert.ok(!('moveFrom' in p), `step ${k}: marker cleared`);
    assert.ok(Object.values(after).every((o) => o === 'hoa'), `step ${k}: nothing left in the source`);
    for (const key of Object.keys(before)) {
      const removedByChoice = key === `projectMembers/${projectMemberId('meet', 'mia')}` || key === `projectMembers/${projectMemberId('meet', 'cal')}`;
      assert.ok(removedByChoice ? !(key in after) : key in after, `step ${k}: ${key} ${removedByChoice ? 'removed as chosen' : 'kept'}`);
    }
    assert.ok(Object.keys(after).some((key) => key.startsWith('tasks/') && !(key in before)), `step ${k}: the task added on the way is there`);
  }
});

test('removed admins and other accounts cannot continue a move; another owner/admin of both can', async () => {
  await transfer.startMove(asUser('george'), 'george', MEET);
  await assert.rejects(transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL, batchSize: 2, beforeStep: stopAt(2) }), { code: 'test/stop' });
  const frozen = await where_();
  const unchanged = async (label) => assert.deepEqual(await where_(), frozen, `${label}: nothing changed`);

  // Neither side alone, nor a member of both, nor a project manager, can push records across.
  for (const who of ['ann', 'xena', 'sam', 'mia', 'cal', 'newbie']) {
    await assert.rejects(transfer.finishMove(asUser(who), who, { ...MEET, ...ALL }));
    await unchanged(who);
  }
  // George loses his admin role in the destination half way: he can't continue either.
  await raw((db) => updateDoc(doc(db, `orgMembers/${orgMemberId('hoa', 'george')}`), { role: 'member' }));
  await assert.rejects(transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL }));
  await unchanged('george, no longer an admin of the destination');
  await assertFails(updateDoc(doc(asUser('george'), 'projects/meet'), { moveFrom: deleteField(), moveBy: deleteField(), updatedAt: serverTimestamp() }));
  // ...or is removed from the source altogether.
  await raw((db) => updateDoc(doc(db, `orgMembers/${orgMemberId('hoa', 'george')}`), { role: 'admin' }));
  await raw((db) => deleteDoc(doc(db, `orgMembers/${orgMemberId('alano', 'george')}`)));
  await assert.rejects(transfer.finishMove(asUser('george'), 'george', { ...MEET, ...ALL }));
  await unchanged('george, no longer in the source');
  // Records stay where they were in the meantime (readable by the source as before; nothing new exposed).
  await checkInterruptedState('stuck with no admin of both');
  // Recovery: someone who is an owner/admin of both organizations finishes it.
  await raw((db) => setDoc(doc(db, `orgMembers/${orgMemberId('hoa', 'ann')}`), member('hoa', 'ann', 'admin')[1]));
  await transfer.finishMove(asUser('ann'), 'ann', { ...MEET, ...ALL });
  const after = await where_();
  assert.ok(Object.values(after).every((o) => o === 'hoa'));
  assert.ok(!('moveFrom' in (await raw(async (db) => (await getDoc(doc(db, 'projects/meet'))).data()))));
});

test('tasks created and edited in the destination while batches run are kept, and nothing is left behind', async () => {
  await transfer.startMove(asUser('george'), 'george', MEET);
  const sam = asUser('sam');
  const creates = []; // run in parallel with the batches, not awaited between them
  const edits = [];   // samTask edited between every two batches
  await transfer.finishMove(asUser('george'), 'george', {
    ...MEET, ...ALL, batchSize: 1,
    beforeStep: async (step) => {
      creates.push(tasks.createTask(sam, 'sam', { orgId: 'hoa', projectId: 'meet', title: `Concurrent ${step}` }));
      const at = (await raw(async (db) => (await getDoc(doc(db, 'tasks/samTask'))).data())).orgId;
      edits.push([at, await updateDoc(doc(sam, 'tasks/samTask'), touch()).then(() => 'edited', () => 'refused')]);
    },
  });
  const created = await Promise.allSettled(creates);
  assert.ok(created.every((r) => r.status === 'fulfilled'), 'every create in the destination succeeded');
  assert.ok(edits.every(([at, outcome]) => (at === 'hoa' ? outcome === 'edited' : outcome === 'refused')),
    `samTask was read-only until it moved, then editable: ${JSON.stringify(edits)}`);
  assert.ok(edits.some(([at]) => at === 'alano') && edits.some(([at]) => at === 'hoa'));
  const after = await where_();
  assert.ok(Object.values(after).every((o) => o === 'hoa'), 'nothing left in the source');
  assert.equal(Object.keys(after).filter((k) => k.startsWith('tasks/')).length, 3 + created.length, 'every task kept');
});
