// Rules tests for invitations delivered through Messages, and for the New message composer's reach.
// Run with: npm run test:rules (Firestore emulator only). Every account and email here is synthetic.
//
// Cast: org "club" (owner olive, admin adam, member mo), org "far" (owner fay). Project "pool" in club.
//   newt   signed up, belongs to nothing (a brand-new user)
//   mo     already a club member (an existing user receiving another invitation)
//   eve    someone else, verified, with her own email: must never see newt's invitations
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import * as invites from '../src/services/invites.js';
import { actionableInvites } from '../src/lib/invitations.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const email = (uid) => `${uid}@example.test`;
const card = (uid) => ({ name: uid, email: email(uid), phone: '' });
const asUser = (uid, { verified = true, mail = email(uid) } = {}) =>
  env.authenticatedContext(uid, { email: mail, email_verified: verified }).firestore();

const invite = (extra = {}) => ({
  orgId: 'club', orgName: 'Club', projectId: null, projectName: null, email: email('newt'),
  orgRole: 'member', projectRole: null, invitedBy: 'adam', invitedByName: 'adam', status: 'pending',
  createdAt: when, expiresAt: Timestamp.fromMillis(Date.now() + 3 * 86400000), acceptedBy: null, acceptedAt: null, ...extra,
});
async function seedInvite(id, extra) {
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), `invites/${id}`), invite(extra)));
  return { id, ...invite(extra) };
}
const myQuery = (db, uid) => getDocs(invites.myInvitesQuery(db, email(uid)));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = [
      ['orgs/club', { name: 'Club', kind: 'org', ownerId: 'olive', createdAt: when }],
      ['orgs/far', { name: 'Far', kind: 'org', ownerId: 'fay', createdAt: when }],
      ['projects/pool', { orgId: 'club', name: 'Pool', description: '', status: 'active', createdBy: 'olive', createdAt: when, updatedAt: when, dueDate: null }],
    ];
    for (const [orgId, uid, role] of [['club', 'olive', 'owner'], ['club', 'adam', 'admin'], ['club', 'mo', 'member'], ['far', 'fay', 'owner']]) {
      docs.push([`orgMembers/${orgMemberId(orgId, uid)}`, { orgId, uid, role, ...card(uid), addedBy: 'olive', createdAt: when, viaInvite: null }]);
    }
    for (const uid of ['olive', 'adam', 'mo', 'fay', 'newt', 'eve']) docs.push([`members/${uid}`, { ...card(uid), createdAt: when }]);
    for (const [p, data] of docs) await setDoc(doc(db, p), data);
  });
});

test('a new user discovers their invitation by verified email; nobody else can list or read it', async () => {
  await seedInvite('i1');
  const rows = await assertSucceeds(myQuery(asUser('newt'), 'newt'));
  assert.equal(rows.size, 1);
  // Unverified: the same address is refused until it is confirmed.
  await assertFails(myQuery(asUser('newt', { verified: false }), 'newt'));
  // Someone else, verified with their own address, cannot query for newt's address or read the document.
  await assertFails(getDocs(invites.myInvitesQuery(asUser('eve'), email('newt'))));
  await assertFails(getDoc(doc(asUser('eve'), 'invites/i1')));
  // Nor can anyone list every invitation.
  await assertFails(getDocs(collection(asUser('eve'), 'invites')));
  // A member of another organization cannot see this organization's invitations.
  await assertFails(getDocs(query(collection(asUser('fay'), 'invites'), where('orgId', '==', 'club'))));
});

test('a new user with no memberships accepts from Messages and gets exactly the invited role', async () => {
  const inv = await seedInvite('i1', { orgRole: 'admin', invitedBy: 'olive', invitedByName: 'olive' });
  const db = asUser('newt');
  await assertSucceeds(invites.acceptInvite(db, 'newt', card('newt'), inv));
  const membership = await getDoc(doc(db, `orgMembers/${orgMemberId('club', 'newt')}`));
  assert.equal(membership.data().role, 'admin');
});

test('an existing member receives another invitation (to a project) and accepts it', async () => {
  const inv = await seedInvite('i2', { email: email('mo'), projectId: 'pool', projectName: 'Pool', projectRole: 'manager' });
  const db = asUser('mo');
  const shown = actionableInvites((await myQuery(db, 'mo')).docs.map((d) => ({ id: d.id, ...d.data() })), { inOrg: (id) => id === 'club' });
  assert.equal(shown.length, 1, 'already in the organization, but the project is new');
  await assertSucceeds(invites.acceptInvite(db, 'mo', card('mo'), inv, { org: true, project: false }));
  assert.equal((await getDoc(doc(db, `projectMembers/${projectMemberId('pool', 'mo')}`))).data().role, 'manager');
  // Claiming to be on the project already (only able to see it) is refused: the membership must be created.
  const again = await seedInvite('i3', { email: email('mo'), projectId: 'pool', projectName: 'Pool', projectRole: 'contributor' });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(ctx.firestore(), `projectMembers/${projectMemberId('pool', 'mo')}`));
  });
  await assertFails(invites.acceptInvite(db, 'mo', card('mo'), again, { org: true, project: true }));
});

test('repeated invitations: accepting the newest uses up the older ones in the same write', async () => {
  await seedInvite('old', { createdAt: Timestamp.fromDate(new Date('2025-12-30')) });
  const newest = await seedInvite('new');
  const db = asUser('newt');
  await assertSucceeds(invites.acceptInvite(db, 'newt', card('newt'), newest, { org: false, project: false }, ['old']));
  const rows = (await myQuery(db, 'newt')).docs.map((d) => d.data().status);
  assert.deepEqual(rows.sort(), ['accepted', 'accepted']);
  // Nothing remains actionable.
  const left = (await myQuery(db, 'newt')).docs.map((d) => ({ id: d.id, ...d.data() }));
  assert.deepEqual(actionableInvites(left, { inOrg: (id) => id === 'club' }), []);
});

test('declining: only the invitee, only while pending; a declined invitation can never be accepted', async () => {
  const inv = await seedInvite('i1');
  await assertFails(updateDoc(doc(asUser('eve'), 'invites/i1'), { status: 'declined' }));
  await assertFails(updateDoc(doc(asUser('newt', { verified: false }), 'invites/i1'), { status: 'declined' }));
  // An admin can revoke, but not record a decline on someone's behalf.
  await assertFails(updateDoc(doc(asUser('adam'), 'invites/i1'), { status: 'declined' }));
  // The invitee can't change anything else while declining.
  await assertFails(updateDoc(doc(asUser('newt'), 'invites/i1'), { status: 'declined', orgRole: 'admin' }));
  await assertSucceeds(invites.declineInvite(asUser('newt'), ['i1']));
  await assertFails(invites.acceptInvite(asUser('newt'), 'newt', card('newt'), inv));
  await assertFails(updateDoc(doc(asUser('newt'), 'invites/i1'), { status: 'pending' }));
  // Revoked and accepted invitations can't be declined either.
  await seedInvite('rev', { status: 'revoked' });
  await assertFails(invites.declineInvite(asUser('newt'), ['rev']));
});

test('composer reach: a member can start a conversation only with someone in a shared organization', async () => {
  const start = (db, a, b, orgId) => setDoc(doc(db, `conversations/${[a, b].sort().join('~')}`), {
    participantIds: [a, b].sort(), orgId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    lastMessage: '', lastMessageId: null, lastSenderId: null,
  });
  await assertSucceeds(start(asUser('mo'), 'mo', 'adam', 'club'));
  await assertFails(start(asUser('mo'), 'mo', 'fay', 'club'), 'fay is not in club');
  await assertFails(start(asUser('mo'), 'mo', 'fay', 'far'), 'mo is not in far');
  // The recipient list comes from directories: another organization's directory can't be read.
  await assertFails(getDocs(query(collection(asUser('mo'), 'orgMembers'), where('orgId', '==', 'far'))));
  await assertSucceeds(getDocs(query(collection(asUser('mo'), 'orgMembers'), where('orgId', '==', 'club'))));
});
