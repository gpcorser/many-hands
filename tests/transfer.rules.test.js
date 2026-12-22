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
import { Timestamp, collection, serverTimestamp, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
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
beforeEach(async () => {
  await env.clearFirestore();
  const docs = [
    ['orgs/alano', { name: 'Alano Club', kind: 'org', ownerId: 'george', createdAt: when }],
    ['orgs/hoa', { name: 'Meadow Lake', kind: 'org', ownerId: 'xena', createdAt: when }],
    ['orgs/gala', { name: 'Gala Committee', kind: 'org', ownerId: 'mia', createdAt: when }],
    member('alano', 'george', 'owner'), member('alano', 'ann', 'admin'), member('alano', 'mia', 'member'),
    member('alano', 'cal', 'member'), member('alano', 'sam', 'member'), member('alano', 'dee', 'member'),
    member('hoa', 'xena', 'owner'), member('hoa', 'george', 'admin'), member('hoa', 'sam', 'member'),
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
});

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
  await assertFails(updateDoc(doc(asUser('sam'), 'tasks/openTask'), { orgId: 'hoa' })); // a member, not an admin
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
  // While it runs: a source member still on the project comments on a task that hasn't moved yet...
  await assertSucceeds(tasks.addComment(asUser('cal'), 'cal', { id: 'calTask', orgId: 'alano', projectId: 'meet' }, 'On my way'));
  // ...and new tasks can only be created where the project now is.
  await assertFails(tasks.createTask(asUser('mia'), 'mia', { orgId: 'alano', projectId: 'meet', title: 'Late' }));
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
