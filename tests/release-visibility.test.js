// Release safety for organization-wide visibility: the app and the rules are published separately
// (merging publishes only the app; rules are deployed by hand). These tests check both in-between states.
//   OLD rules = tests/fixtures/firestore.rules.2026-12-17, a copy of the rules live on many-hands-7ebea
//               since the 2026-12-17 release (git blob 4119e6c).
//   NEW rules = firestore.rules in this branch.
// Synthetic data only; Firestore emulator only (npm run test:rules).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Timestamp, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import * as orgs from '../src/services/orgs.js';
import * as projects from '../src/services/projects.js';
import * as tasks from '../src/services/tasks.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

const when = Timestamp.fromDate(new Date('2026-06-01'));
const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '' });
let oldEnv;
let newEnv;

async function seed(env) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = [
      ['orgs/club', { name: 'Alano Club', kind: 'org', ownerId: 'own', createdAt: when }],
      ['projects/p1', { orgId: 'club', name: 'Meeting', description: '', status: 'active', createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null }],
      ['projects/p2', { orgId: 'club', name: 'Fundraiser', description: '', status: 'active', createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null }],
      ['tasks/t1', { orgId: 'club', projectId: 'p1', title: 'Chairs', description: '', status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null }],
      ['tasks/t2', { orgId: 'club', projectId: 'p2', title: 'Raffle', description: '', status: 'todo', priority: 'normal', assigneeId: null, assignedBy: null, createdBy: 'own', createdAt: when, updatedAt: when, dueDate: null, followUpDate: null }],
    ];
    for (const [uid, role] of [['own', 'owner'], ['mem', 'member'], ['viewer', 'member']]) {
      docs.push([`members/${uid}`, { ...card(uid), createdAt: when }]);
      docs.push([`orgMembers/${orgMemberId('club', uid)}`, { orgId: 'club', uid, role, ...card(uid), addedBy: 'own', createdAt: when, viaInvite: null }]);
    }
    for (const [p, uid, role] of [['p1', 'own', 'manager'], ['p2', 'own', 'manager'], ['p1', 'mem', 'contributor']]) {
      docs.push([`projectMembers/${projectMemberId(p, uid)}`, { projectId: p, orgId: 'club', uid, role, addedBy: 'own', createdAt: when, viaInvite: null }]);
    }
    for (const [path, data] of docs) await setDoc(doc(db, path), data);
  });
}

before(async () => {
  oldEnv = await initializeTestEnvironment({ projectId: 'demo-many-hands-old', firestore: { rules: readFileSync('tests/fixtures/firestore.rules.2026-12-17', 'utf8') } });
  newEnv = await initializeTestEnvironment({ projectId: 'demo-many-hands-new', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => {
  await oldEnv.cleanup();
  await newEnv.cleanup();
});
beforeEach(async () => {
  await seed(oldEnv);
  await seed(newEnv);
});
const as = (env, uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();

test('new app on the OLD (live) rules: every per-organization task query is refused, so it shows "being updated"', async () => {
  for (const uid of ['own', 'mem', 'viewer']) {
    const db = as(oldEnv, uid);
    // The app still learns its memberships, so it knows which orgs to ask about...
    await assertSucceeds(getDocs(orgs.myOrgMembershipsQuery(db, uid)));
    // ...and every org's task query is refused: that's the "rules behind" signal (src/lib/data.jsx).
    await assertFails(getDocs(tasks.orgTasksQuery(db, 'club')));
  }
  // Ordinary members can't list the org's projects or rosters either; nothing is shown that shouldn't be.
  await assertFails(getDocs(projects.orgProjectsQuery(as(oldEnv, 'viewer'), 'club')));
  await assertFails(getDocs(projects.orgProjectMembersQuery(as(oldEnv, 'viewer'), 'club')));
  // Creating an organization with a short label is refused until the rules are deployed; without one it works.
  await assertFails(orgs.createOrganization(as(oldEnv, 'viewer'), 'viewer', card('viewer'), 'Corser Partners', { shortLabel: 'CORSER' }));
  await assertSucceeds(orgs.createOrganization(as(oldEnv, 'viewer'), 'viewer', card('viewer'), 'Corser Partners'));
});

test('old app (or a cached PWA) on the NEW rules: its reads and comments still work; task changes need an owner or administrator', async () => {
  const mem = as(newEnv, 'mem');
  // The old app's reads: own memberships, then each project it's on, by project.
  const mine = await assertSucceeds(getDocs(projects.myProjectMembershipsQuery(mem, 'mem')));
  assert.equal(mine.size, 1);
  await assertSucceeds(getDoc(doc(mem, 'projects/p1')));
  await assertSucceeds(getDocs(tasks.projectTasksQuery(mem, 'club', 'p1')));
  await assertSucceeds(getDocs(projects.projectRosterQuery(mem, 'club', 'p1')));
  await assertSucceeds(getDocs(tasks.taskCommentsQuery(mem, { id: 't1', orgId: 'club', projectId: 'p1' })));
  await assertSucceeds(getDocs(projects.orgProjectsQuery(as(newEnv, 'own'), 'club')));
  // Its writes, in the shapes it sends: comments by anyone in the organization, task changes by the owner.
  await assertSucceeds(tasks.addComment(mem, 'mem', { id: 't1', orgId: 'club', projectId: 'p1' }, 'On it'));
  const own = as(newEnv, 'own');
  await assertSucceeds(tasks.createTask(own, 'own', { orgId: 'club', projectId: 'p1', title: 'Coffee' }));
  await assertSucceeds(tasks.claimTask(own, 'own', { id: 't1', orgId: 'club', projectId: 'p1' }));
  await assertSucceeds(orgs.renameOrganization(own, 'club', 'The Alano Club'));
  await assertSucceeds(orgs.createOrganization(mem, 'mem', card('mem'), 'Corser Partners'));
  // A legacy member is a viewer now (ADR-018): a legacy contributor place on p1 no longer lets them add tasks.
  await assertFails(tasks.createTask(mem, 'mem', { orgId: 'club', projectId: 'p1', title: 'x' }));
  await assertFails(tasks.createTask(mem, 'mem', { orgId: 'club', projectId: 'p2', title: 'x' }));
});

test('the live rules really were project-private, and the new rules really are organization-wide', async () => {
  await assertFails(getDoc(doc(as(oldEnv, 'viewer'), 'tasks/t2')));
  await assertSucceeds(getDoc(doc(as(newEnv, 'viewer'), 'tasks/t2')));
});
