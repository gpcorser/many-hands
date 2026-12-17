// Organization / project access rules. Run with: npm run test:rules (Firestore emulator, Java 21+).
// Every name and email here is synthetic. Nothing touches a real Firebase project.
//
// Cast (orgs: "alano" and "hoa"):
//   george  owner of alano, not in any alano project; also an app-level admin (admins/george)
//   ann     admin of alano
//   mia     member of alano, MANAGER of project "meet"
//   cal     member of alano, CONTRIBUTOR on "meet"
//   dee     member of alano, in no project
//   pat     member of alano, manager of the PRIVATE project "board"
//   xena    owner of hoa, manager of "pool"; not in alano
//   newbie  signed up, belongs to nothing
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import * as orgs from '../src/services/orgs.js';
import * as projects from '../src/services/projects.js';
import * as tasks from '../src/services/tasks.js';
import * as invites from '../src/services/invites.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const email = (uid) => `${uid}@example.com`;
const card = (uid) => ({ name: uid, email: email(uid), phone: '(555) 555-0100' });

const asUser = (uid, { verified = false, mail = email(uid) } = {}) =>
  env.authenticatedContext(uid, { email: mail, email_verified: verified }).firestore();

const seedOrgMember = (orgId, uid, role) => [`orgMembers/${orgMemberId(orgId, uid)}`, {
  orgId, uid, role, ...card(uid), addedBy: 'george', createdAt: when, viaInvite: null,
}];
const seedProjectMember = (orgId, projectId, uid, role) => [`projectMembers/${projectMemberId(projectId, uid)}`, {
  projectId, orgId, uid, role, addedBy: 'george', createdAt: when, viaInvite: null,
}];
const seedProject = (orgId, id, name) => [`projects/${id}`, {
  orgId, name, description: '', status: 'active', createdBy: 'george', createdAt: when, updatedAt: when, dueDate: null,
}];
const seedTask = (id, orgId, projectId, extra = {}) => [`tasks/${id}`, {
  orgId, projectId, title: `Task ${id}`, description: '', status: 'todo', priority: 'normal',
  assigneeId: null, assignedBy: null, createdBy: 'mia', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null, ...extra,
}];

const T = {
  open: { id: 'open', orgId: 'alano', projectId: 'meet' },
  cal: { id: 'calTask', orgId: 'alano', projectId: 'meet', status: 'todo' },
  mia: { id: 'miaTask', orgId: 'alano', projectId: 'meet' },
  board: { id: 'boardTask', orgId: 'alano', projectId: 'board' },
  pool: { id: 'poolTask', orgId: 'hoa', projectId: 'pool' },
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-many-hands',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = [
      ['orgs/alano', { name: 'Alano Club', kind: 'org', ownerId: 'george', createdAt: when }],
      ['orgs/hoa', { name: 'Meadow Lake', kind: 'org', ownerId: 'xena', createdAt: when }],
      ['admins/george', {}],
      seedOrgMember('alano', 'george', 'owner'),
      seedOrgMember('alano', 'ann', 'admin'),
      seedOrgMember('alano', 'mia', 'member'),
      seedOrgMember('alano', 'cal', 'member'),
      seedOrgMember('alano', 'dee', 'member'),
      seedOrgMember('alano', 'pat', 'member'),
      seedOrgMember('hoa', 'xena', 'owner'),
      seedProject('alano', 'meet', 'Monthly meeting'),
      seedProject('alano', 'board', 'Board private'),
      seedProject('hoa', 'pool', 'Pool opening'),
      seedProjectMember('alano', 'meet', 'mia', 'manager'),
      seedProjectMember('alano', 'meet', 'cal', 'contributor'),
      seedProjectMember('alano', 'board', 'pat', 'manager'),
      seedProjectMember('hoa', 'pool', 'xena', 'manager'),
      seedTask('open', 'alano', 'meet', { createdBy: 'cal' }),
      seedTask('calTask', 'alano', 'meet', { assigneeId: 'cal', assignedBy: 'mia' }),
      seedTask('miaTask', 'alano', 'meet', { assigneeId: 'mia', assignedBy: 'mia' }),
      seedTask('boardTask', 'alano', 'board', { createdBy: 'pat' }),
      seedTask('poolTask', 'hoa', 'pool', { createdBy: 'xena' }),
      ['comments/c1', { taskId: 'calTask', projectId: 'meet', orgId: 'alano', authorId: 'mia', text: 'Thanks', createdAt: when }],
      ['activity/a1', { taskId: 'calTask', projectId: 'meet', orgId: 'alano', actorId: 'mia', type: 'assigned', text: 'Assigned to cal', createdAt: when }],
    ];
    for (const uid of ['george', 'ann', 'mia', 'cal', 'dee', 'pat', 'xena', 'newbie']) {
      docs.push([`members/${uid}`, { ...card(uid), createdAt: when }]);
    }
    for (const [p, data] of docs) await setDoc(doc(db, p), data);
  });
});

const get = (db, p) => getDoc(doc(db, p));

// ------------------------------------------------------------------ sharing within a project
test('project members can read the project, its tasks, roster, comments and activity', async () => {
  const db = asUser('cal');
  for (const p of ['projects/meet', 'tasks/open', 'tasks/calTask', 'tasks/miaTask', 'comments/c1', 'activity/a1',
    `projectMembers/${projectMemberId('meet', 'mia')}`, 'orgs/alano', `orgMembers/${orgMemberId('alano', 'dee')}`]) {
    await assertSucceeds(get(db, p));
  }
  await assertSucceeds(getDocs(tasks.projectTasksQuery(db, 'alano', 'meet')));
  await assertSucceeds(getDocs(projects.projectRosterQuery(db, 'alano', 'meet')));
  await assertSucceeds(getDocs(tasks.taskCommentsQuery(db, T.cal)));
  await assertSucceeds(getDocs(tasks.taskActivityQuery(db, T.cal)));
  await assertSucceeds(getDocs(orgs.orgDirectoryQuery(db, 'alano')));
});

test('everyone can list their own memberships', async () => {
  const db = asUser('cal');
  const mine = await assertSucceeds(getDocs(orgs.myOrgMembershipsQuery(db, 'cal')));
  if (mine.size !== 1) throw new Error('expected one org membership');
  await assertSucceeds(getDocs(projects.myProjectMembershipsQuery(db, 'cal')));
  await assertFails(getDocs(orgs.myOrgMembershipsQuery(db, 'mia')));
});

// ------------------------------------------------------------------ cross-organization denial
test('a member of another organization can read nothing in it', async () => {
  const db = asUser('xena');
  for (const p of ['orgs/alano', 'projects/meet', 'tasks/open', 'comments/c1', 'activity/a1',
    `orgMembers/${orgMemberId('alano', 'cal')}`, `projectMembers/${projectMemberId('meet', 'cal')}`]) {
    await assertFails(get(db, p));
  }
  await assertFails(getDocs(tasks.projectTasksQuery(db, 'alano', 'meet')));
  await assertFails(getDocs(orgs.orgDirectoryQuery(db, 'alano')));
  await assertFails(getDocs(projects.orgProjectsQuery(db, 'alano')));
  await assertFails(get(asUser('cal'), 'tasks/poolTask'));
  await assertFails(get(asUser('george'), 'projects/pool'));
});

test('a brand-new account sees nothing at all', async () => {
  const db = asUser('newbie', { verified: true });
  for (const p of ['orgs/alano', 'projects/meet', 'tasks/open', 'comments/c1', `orgMembers/${orgMemberId('alano', 'cal')}`, 'members/cal']) {
    await assertFails(get(db, p));
  }
  await assertFails(getDocs(collection(db, 'tasks')));
});

// ------------------------------------------------------------------ private projects inside one org
test('org membership alone does not expose a project', async () => {
  const dee = asUser('dee');
  await assertFails(get(dee, 'projects/meet'));
  await assertFails(get(dee, 'tasks/open'));
  await assertFails(getDocs(tasks.projectTasksQuery(dee, 'alano', 'meet')));
  // Members of one project can't see another private project in the same org.
  await assertFails(get(asUser('cal'), 'tasks/boardTask'));
  await assertFails(get(asUser('cal'), 'projects/board'));
  await assertFails(get(asUser('pat'), 'tasks/calTask'));
});

test('org owners and admins see project names but not their tasks unless they join', async () => {
  for (const who of ['george', 'ann']) {
    const db = asUser(who);
    await assertSucceeds(getDocs(projects.orgProjectsQuery(db, 'alano')));
    await assertSucceeds(get(db, 'projects/board'));
    await assertFails(get(db, 'tasks/boardTask'));
    await assertFails(getDocs(tasks.projectTasksQuery(db, 'alano', 'board')));
  }
  // An admin can add themselves; that membership is visible on the project roster.
  await assertSucceeds(projects.addProjectMember(asUser('ann'), 'ann', { projectId: 'board', orgId: 'alano', uid: 'ann', role: 'contributor' }));
  await assertSucceeds(get(asUser('ann'), 'tasks/boardTask'));
});

// ------------------------------------------------------------------ unauthorized direct reads and queries
test('broad queries are refused even for members', async () => {
  const db = asUser('cal');
  await assertFails(getDocs(collection(db, 'tasks')));
  await assertFails(getDocs(query(collection(db, 'tasks'), where('orgId', '==', 'alano'))));
  await assertFails(getDocs(query(collection(db, 'tasks'), where('projectId', '==', 'meet'))));
  await assertFails(getDocs(collection(db, 'orgMembers')));
  await assertFails(getDocs(collection(db, 'projectMembers')));
  await assertFails(getDocs(collection(db, 'comments')));
  await assertFails(getDocs(collection(db, 'invites')));
  await assertFails(getDocs(collection(db, 'members')));
  await assertFails(getDocs(projects.orgProjectsQuery(db, 'alano')));
});

// ------------------------------------------------------------------ contributor versus manager
test('a contributor creates tasks for nobody or themselves, not for others', async () => {
  const db = asUser('cal');
  await assertSucceeds(tasks.createTask(db, 'cal', { orgId: 'alano', projectId: 'meet', title: 'Bring chairs' }));
  await assertSucceeds(tasks.createTask(db, 'cal', { orgId: 'alano', projectId: 'meet', title: 'Mine', assigneeId: 'cal' }));
  await assertFails(tasks.createTask(db, 'cal', { orgId: 'alano', projectId: 'meet', title: 'For mia', assigneeId: 'mia' }));
});

test('a contributor claims, updates and finishes their own task, but not others', async () => {
  const db = asUser('cal');
  await assertSucceeds(tasks.claimTask(db, 'cal', T.open));
  await assertSucceeds(tasks.postUpdate(db, 'cal', T.cal, 'Called the caterer', 'doing'));
  await assertSucceeds(tasks.needHelp(db, 'cal', T.cal, 'Need a second driver'));
  await assertSucceeds(tasks.markDone(db, 'cal', T.cal));
  await assertFails(tasks.setStatus(db, 'cal', T.mia, 'done'));
  await assertFails(tasks.editTask(db, 'cal', T.mia, { title: 'Hijacked' }));
  await assertFails(tasks.assignTask(db, 'cal', T.cal, 'mia', 'mia')); // can't hand it to someone else
  await assertFails(tasks.deleteTask(db, 'miaTask'));
  await assertFails(projects.updateProject(db, 'meet', { name: 'Renamed' }));
  await assertFails(projects.addProjectMember(db, 'cal', { projectId: 'meet', orgId: 'alano', uid: 'dee' }));
});

test('claiming fails once another contributor holds the task', async () => {
  await projects.addProjectMember(asUser('mia'), 'mia', { projectId: 'meet', orgId: 'alano', uid: 'dee' });
  await tasks.claimTask(asUser('cal'), 'cal', T.open);
  await assertFails(updateDoc(doc(asUser('dee'), 'tasks/open'), { assigneeId: 'dee', assignedBy: 'dee', updatedAt: serverTimestamp() }));
  // Through the service, the refusal becomes a friendly "someone else just took it".
  await tasks.claimTask(asUser('dee'), 'dee', T.open).then(
    () => { throw new Error('should have failed'); },
    (e) => { if (e.code !== 'app/already-taken') throw e; },
  );
});

test('the assignee can give a task back', async () => {
  await assertSucceeds(tasks.giveBack(asUser('cal'), 'cal', T.cal));
});

test('a manager assigns, reassigns, edits and deletes anything in the project', async () => {
  const db = asUser('mia');
  await assertSucceeds(tasks.assignTask(db, 'mia', T.open, 'cal', 'cal'));
  await assertSucceeds(tasks.assignTask(db, 'mia', T.cal, 'mia', 'mia'));
  await assertSucceeds(tasks.editTask(db, 'mia', T.mia, { title: 'Renamed', priority: 'high', followUpDate: '2026-02-01' }));
  await assertSucceeds(projects.updateProject(db, 'meet', { name: 'Meeting' }));
  await assertSucceeds(tasks.deleteTask(db, 'open'));
});

test('a manager cannot do anything in a project they do not manage', async () => {
  await assertFails(tasks.editTask(asUser('mia'), 'mia', T.board, { title: 'x' }));
  await assertFails(tasks.editTask(asUser('pat'), 'pat', T.cal, { title: 'x' }));
});

test('assignment records who assigned it', async () => {
  const db = asUser('mia');
  await assertFails(updateDoc(doc(db, 'tasks/open'), { assigneeId: 'cal', assignedBy: 'cal', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'tasks/open'), { assigneeId: 'cal', updatedAt: serverTimestamp() }));
});

// ------------------------------------------------------------------ assignment eligibility
test('tasks can only be assigned to current members of that project', async () => {
  const db = asUser('mia');
  await assertFails(tasks.assignTask(db, 'mia', T.open, 'dee', 'dee'));      // in org, not in project
  await assertFails(tasks.assignTask(db, 'mia', T.open, 'xena', 'xena'));    // other org
  await assertFails(tasks.assignTask(db, 'mia', T.open, 'ghost', 'ghost'));  // nobody
  await assertFails(tasks.createTask(db, 'mia', { orgId: 'alano', projectId: 'meet', title: 'x', assigneeId: 'dee' }));
  await projects.addProjectMember(db, 'mia', { projectId: 'meet', orgId: 'alano', uid: 'dee' });
  await assertSucceeds(tasks.assignTask(db, 'mia', T.open, 'dee', 'dee'));
});

test('people outside the organization cannot be added to a project', async () => {
  await assertFails(projects.addProjectMember(asUser('mia'), 'mia', { projectId: 'meet', orgId: 'alano', uid: 'xena' }));
  await assertFails(projects.addProjectMember(asUser('mia'), 'mia', { projectId: 'meet', orgId: 'alano', uid: 'newbie' }));
});

// ------------------------------------------------------------------ escalation and boundary moves
test('records cannot be moved to another project or organization', async () => {
  const db = asUser('mia');
  const move = (patch) => updateDoc(doc(db, 'tasks/miaTask'), { ...patch, updatedAt: serverTimestamp() });
  await assertFails(move({ projectId: 'board' }));
  await assertFails(move({ orgId: 'hoa' }));
  await assertFails(move({ createdBy: 'cal' }));
  await assertFails(updateDoc(doc(db, 'projects/meet'), { orgId: 'hoa', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'comments/c1'), { projectId: 'board' }));
  // A task can't claim a different org than its project's.
  await assertFails(setDoc(doc(db, 'tasks/forged'), {
    orgId: 'hoa', projectId: 'meet', title: 'x', description: '', status: 'todo', priority: 'normal', assigneeId: null,
    assignedBy: null, createdBy: 'mia', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  // Nor be written into a project the writer isn't in.
  await assertFails(tasks.createTask(db, 'mia', { orgId: 'hoa', projectId: 'pool', title: 'x' }));
  await assertFails(tasks.createTask(db, 'mia', { orgId: 'alano', projectId: 'board', title: 'x' }));
});

test('nobody can raise their own role', async () => {
  await assertFails(projects.setProjectRole(asUser('cal'), 'meet', 'cal', 'manager'));
  await assertFails(orgs.setOrgRole(asUser('dee'), 'alano', 'dee', 'admin'));
  await assertFails(orgs.setOrgRole(asUser('ann'), 'alano', 'ann', 'owner'));
  await assertFails(updateDoc(doc(asUser('dee'), `orgMembers/${orgMemberId('alano', 'dee')}`), { role: 'admin', name: 'dee' }));
  // Can't join an org, or a project, by writing a membership directly.
  await assertFails(setDoc(doc(asUser('xena'), `orgMembers/${orgMemberId('alano', 'xena')}`), {
    orgId: 'alano', uid: 'xena', role: 'member', ...card('xena'), addedBy: 'xena', createdAt: serverTimestamp(), viaInvite: null,
  }));
  await assertFails(setDoc(doc(asUser('xena'), `orgMembers/${orgMemberId('alano', 'xena')}`), {
    orgId: 'alano', uid: 'xena', role: 'owner', ...card('xena'), addedBy: 'xena', createdAt: serverTimestamp(), viaInvite: null,
  }));
  await assertFails(projects.addProjectMember(asUser('dee'), 'dee', { projectId: 'meet', orgId: 'alano', uid: 'dee', role: 'manager' }));
});

test('only the org owner changes roles; admins manage ordinary members only', async () => {
  await assertFails(orgs.setOrgRole(asUser('ann'), 'alano', 'dee', 'admin'));
  await assertSucceeds(orgs.setOrgRole(asUser('george'), 'alano', 'dee', 'admin'));
  await assertFails(orgs.removeOrgMember(asUser('ann'), 'alano', 'dee'));           // dee is now an admin
  await assertFails(orgs.removeOrgMember(asUser('ann'), 'alano', 'george'));        // never the owner
  await assertFails(orgs.removeOrgMember(asUser('george'), 'alano', 'george'));     // owner can't leave
  await assertSucceeds(orgs.removeOrgMember(asUser('ann'), 'alano', 'pat', ['board']));
});

test('members can edit their own directory card but not anyone else\'s', async () => {
  await assertSucceeds(orgs.updateDirectoryCards(asUser('cal'), 'cal', ['alano'], { ...card('cal'), name: 'Cal C.' }));
  await assertFails(orgs.updateDirectoryCards(asUser('cal'), 'cal', ['alano'], { ...card('cal'), email: 'other@example.com' }));
  await assertFails(updateDoc(doc(asUser('cal'), `orgMembers/${orgMemberId('alano', 'dee')}`), { name: 'Not dee' }));
});

// ------------------------------------------------------------------ invitations
const pendingInvite = (extra = {}) => ({
  orgId: 'alano', orgName: 'Alano Club', projectId: 'meet', projectName: 'Monthly meeting', email: 'newbie@example.com',
  orgRole: 'member', projectRole: 'contributor', invitedBy: 'ann', invitedByName: 'ann', status: 'pending',
  createdAt: when, expiresAt: Timestamp.fromMillis(Date.now() + 3 * 86400000), acceptedBy: null, acceptedAt: null, ...extra,
});
async function seedInvite(id, extra) {
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), `invites/${id}`), pendingInvite(extra)));
  return { id, ...pendingInvite(extra) };
}
const alano = { id: 'alano', name: 'Alano Club', kind: 'org' };
const meet = { id: 'meet', name: 'Monthly meeting' };

test('org admins create invites; contributors and outsiders cannot', async () => {
  const inviter = { uid: 'ann', name: 'ann' };
  await assertSucceeds(invites.createInvite(asUser('ann'), inviter, { org: alano, project: meet, email: 'New@Example.com' }));
  await assertFails(invites.createInvite(asUser('cal'), { uid: 'cal', name: 'cal' }, { org: alano, project: meet, email: 'x@example.com' }));
  await assertFails(invites.createInvite(asUser('xena'), { uid: 'xena', name: 'xena' }, { org: alano, email: 'x@example.com' }));
  // Only the owner may invite administrators.
  await assertFails(invites.createInvite(asUser('ann'), inviter, { org: alano, email: 'x@example.com', orgRole: 'admin' }));
  await assertSucceeds(invites.createInvite(asUser('george'), { uid: 'george', name: 'george' }, { org: alano, email: 'x@example.com', orgRole: 'admin' }));
  // Expiry is capped at 14 days, and personal workspaces can't be invited into.
  await assertFails(invites.createInvite(asUser('ann'), inviter, { org: alano, email: 'x@example.com', days: 30 }));
  await assertFails(invites.createInvite(asUser('ann'), inviter, { org: { id: 'hoa', name: 'Meadow Lake', kind: 'org' }, email: 'x@example.com' }));
});

test('an invite is only visible and usable with the intended, verified email', async () => {
  const invite = await seedInvite('inv1');
  // Not verified yet: can't see it, can't use it.
  await assertFails(get(asUser('newbie'), 'invites/inv1'));
  await assertFails(invites.acceptInvite(asUser('newbie'), 'newbie', card('newbie'), invite));
  // Verified, but a different address.
  await assertFails(get(asUser('dee', { verified: true }), 'invites/inv1'));
  await assertFails(invites.acceptInvite(asUser('dee', { verified: true }), 'dee', card('dee'), invite, { org: true }));
  // The right, verified person.
  const db = asUser('newbie', { verified: true });
  await assertSucceeds(getDocs(invites.myInvitesQuery(db, 'newbie@example.com')));
  await assertSucceeds(invites.acceptInvite(db, 'newbie', card('newbie'), invite));
  await assertSucceeds(get(db, 'tasks/open'));
  await assertFails(get(db, 'tasks/boardTask'));
});

test('an invite cannot be reused, even after leaving', async () => {
  const invite = await seedInvite('inv2');
  const db = asUser('newbie', { verified: true });
  await assertSucceeds(invites.acceptInvite(db, 'newbie', card('newbie'), invite));
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), invite, { org: true, project: true }));
  await orgs.removeOrgMember(db, 'alano', 'newbie', ['meet']);
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), invite));
});

test('expired and revoked invites cannot be accepted', async () => {
  const expired = await seedInvite('old', { expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  const db = asUser('newbie', { verified: true });
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), expired));
  const revoked = await seedInvite('rev');
  await assertSucceeds(invites.revokeInvite(asUser('ann'), 'rev'));
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), revoked));
  await assertFails(invites.revokeInvite(asUser('cal'), 'old'));
});

test('accepting an invite cannot grant more than the invite says', async () => {
  const invite = await seedInvite('inv3');
  const db = asUser('newbie', { verified: true });
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), { ...invite, orgRole: 'admin' }));
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), { ...invite, projectRole: 'manager' }));
  await assertFails(invites.acceptInvite(db, 'newbie', card('newbie'), { ...invite, projectId: 'board' }));
  // Marking the invite accepted without taking the membership (or vice versa) also fails.
  await assertFails(updateDoc(doc(db, 'invites/inv3'), { status: 'accepted', acceptedBy: 'newbie', acceptedAt: serverTimestamp() }));
});

test('an existing org member accepts a project-only invite', async () => {
  const invite = await seedInvite('inv4', { email: 'dee@example.com' });
  const db = asUser('dee', { verified: true });
  await assertSucceeds(invites.acceptInvite(db, 'dee', card('dee'), invite, { org: true }));
  await assertSucceeds(get(db, 'tasks/open'));
  const membership = await get(db, `orgMembers/${orgMemberId('alano', 'dee')}`);
  if (membership.data().role !== 'member') throw new Error('org role must not change');
});

// ------------------------------------------------------------------ revocation
test('removing someone from the org revokes every project in it at once', async () => {
  await assertSucceeds(get(asUser('cal'), 'tasks/calTask'));
  // Remove only the org membership; the stale project membership must not keep access alive.
  await assertSucceeds(deleteDoc(doc(asUser('ann'), `orgMembers/${orgMemberId('alano', 'cal')}`)));
  const db = asUser('cal');
  await assertFails(get(db, 'tasks/calTask'));
  await assertFails(getDocs(tasks.projectTasksQuery(db, 'alano', 'meet')));
  await assertFails(tasks.addComment(db, 'cal', T.cal, 'still here?'));
  await assertFails(get(db, `orgMembers/${orgMemberId('alano', 'dee')}`));
});

test('removing someone from a project revokes that project only', async () => {
  await assertSucceeds(projects.removeProjectMember(asUser('mia'), 'meet', 'cal'));
  await assertFails(get(asUser('cal'), 'tasks/calTask'));
  await assertSucceeds(get(asUser('cal'), 'orgs/alano'));
});

test('a manager can reassign a task held by someone who has left', async () => {
  await projects.removeProjectMember(asUser('mia'), 'meet', 'cal');
  await assertSucceeds(tasks.assignTask(asUser('mia'), 'mia', T.cal, 'mia', 'mia'));
});

// ------------------------------------------------------------------ personal workspaces
test('a personal workspace is private to its owner, including from app admins and org owners', async () => {
  const cal = asUser('cal');
  const orgId = await orgs.createPersonalWorkspace(cal, 'cal', card('cal'));
  const projectId = await projects.createProject(cal, 'cal', orgId, { name: 'Errands' });
  const taskId = await tasks.createTask(cal, 'cal', { orgId, projectId, title: 'Dentist', assigneeId: 'cal' });
  for (const who of ['george', 'ann', 'mia']) {
    const db = asUser(who);
    await assertFails(get(db, `orgs/${orgId}`));
    await assertFails(get(db, `projects/${projectId}`));
    await assertFails(get(db, `tasks/${taskId}`));
    await assertFails(getDocs(tasks.projectTasksQuery(db, orgId, projectId)));
  }
  // Nobody else can be invited or added.
  await assertFails(invites.createInvite(cal, { uid: 'cal', name: 'cal' }, { org: { id: orgId, name: 'Personal', kind: 'personal' }, email: 'mia@example.com' }));
  await assertFails(projects.addProjectMember(cal, 'cal', { projectId, orgId, uid: 'mia' }));
  // And nobody can create a personal workspace in someone else's name.
  await assertFails(orgs.createPersonalWorkspace(asUser('mia'), 'cal', card('cal')));
});

test('anyone can start an organization, but not take over an existing one', async () => {
  const db = asUser('newbie');
  const orgId = await assertSucceeds(orgs.createOrganization(db, 'newbie', card('newbie'), 'Corser Partners'));
  await assertSucceeds(get(db, `orgs/${orgId}`));
  const batch = writeBatch(db);
  batch.set(doc(db, 'orgs/alano'), { name: 'Mine now', kind: 'org', ownerId: 'newbie', createdAt: serverTimestamp() });
  batch.set(doc(db, `orgMembers/${orgMemberId('alano', 'newbie')}`), {
    orgId: 'alano', uid: 'newbie', role: 'owner', ...card('newbie'), addedBy: 'newbie', createdAt: serverTimestamp(), viaInvite: null,
  });
  await assertFails(batch.commit());
});

// ------------------------------------------------------------------ comments and activity
test('comments and activity follow project access and cannot be forged', async () => {
  await assertSucceeds(tasks.addComment(asUser('cal'), 'cal', T.cal, 'On it'));
  await assertFails(tasks.addComment(asUser('dee'), 'dee', T.cal, 'Hi'));
  await assertFails(tasks.addComment(asUser('xena'), 'xena', T.cal, 'Hi'));
  // Claiming a different project than the task's.
  await assertFails(tasks.addComment(asUser('cal'), 'cal', { ...T.cal, projectId: 'board' }, 'sneaky'));
  // Activity is append-only and written as yourself.
  await assertFails(updateDoc(doc(asUser('mia'), 'activity/a1'), { text: 'changed' }));
  await assertFails(deleteDoc(doc(asUser('mia'), 'activity/a1')));
  await assertFails(setDoc(doc(asUser('cal'), 'activity/fake'), {
    taskId: 'calTask', projectId: 'meet', orgId: 'alano', actorId: 'mia', type: 'status', text: 'x', createdAt: serverTimestamp(),
  }));
  // Authors edit their own comments; managers may remove any in their project.
  await assertFails(updateDoc(doc(asUser('cal'), 'comments/c1'), { text: 'edited' }));
  await assertSucceeds(updateDoc(doc(asUser('mia'), 'comments/c1'), { text: 'edited' }));
  await assertSucceeds(tasks.deleteComment(asUser('mia'), 'c1'));
});

// ------------------------------------------------------------------ old app after the new rules go live
test('the old app (cached PWA) can read nothing under the new rules, so it shows no stale or private data', async () => {
  const db = asUser('cal');
  // The old app's three listeners read whole collections; all are refused, so it can only show "Loading…".
  for (const name of ['members', 'issues', 'tasks']) await assertFails(getDocs(collection(db, name)));
  // And its writes in the old shape are refused.
  await assertFails(setDoc(doc(db, 'tasks/oldShape'), {
    issueId: 'meet', title: 'x', description: '', status: 'todo', assigneeId: null, createdBy: 'cal', createdAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(db, 'tasks/open'), { assigneeId: 'cal' }));
});
