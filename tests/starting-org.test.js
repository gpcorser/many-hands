// The clean-initialization release path: the starting organization is built in the app (here: through
// the same services) under the real rules, with two administrators, an ordinary member and an outsider.
// Runs in the Firestore emulator (npm run test:rules). All accounts are synthetic.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Timestamp, collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { buildSampleOrgs, buildStartingOrg } from '../scripts/starting-org.js';
import { setOrgRole } from '../src/services/orgs.js';
import { addProjectMember, removeProjectMember } from '../src/services/projects.js';
import { addComment, assignTask, createTask, orgTasksQuery, projectTasksQuery } from '../src/services/tasks.js';
import { createInvite } from '../src/services/invites.js';

let env;
let built;
const card = (name) => ({ name, email: `${name}@example.com`, phone: '' });
const people = {
  owner: { uid: 'owner', card: card('owner') },
  admin: { uid: 'admin', card: card('admin') },
  member: { uid: 'member', card: card('member') },
};
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  // Disposable records left over from the old app stay in the database, untouched.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const at = Timestamp.now();
    for (const uid of ['owner', 'admin', 'member', 'outsider']) await setDoc(doc(db, 'members', uid), { ...card(uid), createdAt: at });
    await setDoc(doc(db, 'issues/oldIssue'), { title: 'Old', description: '', status: 'open', ownerId: 'outsider', createdAt: at });
    await setDoc(doc(db, 'tasks/oldTask'), { issueId: 'oldIssue', title: 'Old task', description: '', status: 'todo', assigneeId: 'owner', createdBy: 'outsider', createdAt: at });
  });
  built = await buildStartingOrg(as, people);
});

const tasksIn = (uid, projectId) => getDocs(projectTasksQuery(as(uid), built.orgId, projectId));

test('the owner and the admin both manage both test projects', async () => {
  const { cleanup, newsletter } = built.projects;
  for (const uid of ['owner', 'admin']) {
    assert.equal((await tasksIn(uid, cleanup)).size, 3);
    assert.equal((await tasksIn(uid, newsletter)).size, 2);
  }
  const m = await getDoc(doc(as('owner'), `orgMembers/${built.orgId}_admin`));
  assert.equal(m.data().role, 'admin');
  // The admin assigns work and manages project membership in both projects.
  await assertSucceeds(createTask(as('admin'), 'admin', { orgId: built.orgId, projectId: cleanup, title: 'Admin-assigned', assigneeId: 'member' }));
  await assertSucceeds(addProjectMember(as('admin'), 'admin', { projectId: newsletter, orgId: built.orgId, uid: 'member' }));
  await assertSucceeds(removeProjectMember(as('admin'), newsletter, 'member'));
});

test('a viewer sees both projects (organization-wide) and comments, but changes nothing, even with a legacy project place', async () => {
  const { cleanup, newsletter } = built.projects;
  assert.equal((await tasksIn('member', cleanup)).size, 3);
  assert.equal((await tasksIn('member', newsletter)).size, 2, 'every org member sees every project');
  await assertSucceeds(getDoc(doc(as('member'), `tasks/${built.tasks.draft}`)));
  await assertSucceeds(getDoc(doc(as('member'), `projects/${newsletter}`)));
  const m = await getDoc(doc(as('owner'), `orgMembers/${built.orgId}_member`));
  assert.equal(m.data().role, 'viewer', 'invited as a viewer');
  const draft = { id: built.tasks.draft, orgId: built.orgId, projectId: newsletter };
  const bags = { id: built.tasks.bags, orgId: built.orgId, projectId: cleanup };
  await assertFails(createTask(as('member'), 'member', { orgId: built.orgId, projectId: newsletter, title: 'Not allowed' }));
  await assertFails(createTask(as('member'), 'member', { orgId: built.orgId, projectId: cleanup, title: 'Not on my old project either' }));
  await assertFails(assignTask(as('member'), 'member', draft, 'member'));
  await assertFails(assignTask(as('member'), 'member', bags, 'admin'));
  await assertFails(addProjectMember(as('member'), 'member', { projectId: newsletter, orgId: built.orgId, uid: 'member' }));
  await assertFails(setOrgRole(as('member'), built.orgId, 'member', 'admin'));
  await assertFails(createInvite(as('member'), { uid: 'member', name: 'member' }, { org: { id: built.orgId, name: 'x' }, email: 'friend@example.com' }));
  await assertSucceeds(addComment(as('member'), 'member', bags, 'I have spare gloves.'));
});

test('an admin may promote a viewer; only the owner demotes an administrator', async () => {
  await assertSucceeds(setOrgRole(as('admin'), built.orgId, 'member', 'admin'));
  await assertFails(setOrgRole(as('admin'), built.orgId, 'member', 'viewer'));
  await assertSucceeds(setOrgRole(as('owner'), built.orgId, 'member', 'viewer'));
  await assertSucceeds(setOrgRole(as('owner'), built.orgId, 'member', 'admin'));
});

test('an outsider sees nothing of the organization, through direct reads or org-wide queries', async () => {
  const o = as('outsider');
  const { cleanup, newsletter } = built.projects;
  await assertFails(getDoc(doc(o, `orgs/${built.orgId}`)));
  await assertFails(getDocs(query(collection(o, 'orgMembers'), where('orgId', '==', built.orgId))));
  await assertFails(getDoc(doc(o, `projects/${cleanup}`)));
  await assertFails(tasksIn('outsider', cleanup));
  await assertFails(tasksIn('outsider', newsletter));
  await assertFails(getDoc(doc(o, `tasks/${built.tasks.bags}`)));
  await assertFails(getDocs(orgTasksQuery(o, built.orgId)));
  await assertFails(getDocs(query(collection(o, 'projects'), where('orgId', '==', built.orgId))));
});

test('the preview sample organizations stay separate, and the personal list stays private', async () => {
  const people2 = { owner: people.owner, admin: people.admin, member: people.member };
  const sample = await buildSampleOrgs(as, people2);
  // The owner is not in the admin's MLEHOA organization, and nobody else sees the owner's personal list.
  await assertFails(getDocs(orgTasksQuery(as('owner'), sample.hoa)));
  await assertSucceeds(getDocs(orgTasksQuery(as('admin'), sample.hoa)));
  for (const uid of ['admin', 'member', 'outsider']) await assertFails(getDocs(orgTasksQuery(as(uid), sample.personal)));
  assert.equal((await getDoc(doc(as('owner'), `orgs/${sample.personal}`))).data().shortLabel, 'GCP');
  // Sam is in Alano Club and sees its projects, including the one with no tasks.
  const alanoProjects = await getDocs(query(collection(as('member'), 'projects'), where('orgId', '==', sample.alano)));
  assert.equal(alanoProjects.size, 2);
});

test('records left over from the old app are unreadable and stay untouched', async () => {
  await assertFails(getDoc(doc(as('owner'), 'tasks/oldTask')));
  await assertFails(getDoc(doc(as('owner'), 'issues/oldIssue')));
  await env.withSecurityRulesDisabled(async (ctx) => {
    assert.equal((await getDoc(doc(ctx.firestore(), 'tasks/oldTask'))).data().title, 'Old task');
  });
});
