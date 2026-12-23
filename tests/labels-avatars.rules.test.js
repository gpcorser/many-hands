// PR B rules: project short labels (Firestore) and profile photos (Firestore markers + Cloud Storage).
// Run with: npm run test:rules (Firestore and Storage emulators, Java 21+). Synthetic names only.
//
// Cast: org "alano": george owner, mia member and manager of "meet", cal member and contributor on "meet",
//       ann admin. org "hoa": xena owner. newbie: in nothing. banned: a banned account that was in alano.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, deleteDoc, deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import * as projects from '../src/services/projects.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';
import { photoPath } from '../src/lib/photo.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '(555) 555-0100' });
const fs = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
const st = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).storage();
const anon = () => env.unauthenticatedContext().storage();
const JPEG = { contentType: 'image/jpeg' };
const bytes = (n = 2048) => new Uint8Array(n).fill(7);

const om = (orgId, uid, role) => [`orgMembers/${orgMemberId(orgId, uid)}`, { orgId, uid, role, ...card(uid), addedBy: 'george', createdAt: when, viaInvite: null }];
const pm = (orgId, projectId, uid, role) => [`projectMembers/${projectMemberId(projectId, uid)}`, { projectId, orgId, uid, role, addedBy: 'george', createdAt: when, viaInvite: null }];

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-many-hands',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = [
      ['orgs/alano', { name: 'Alano Club', kind: 'org', ownerId: 'george', createdAt: when, shortLabel: 'ALNO' }],
      ['orgs/hoa', { name: 'Meadow Lake', kind: 'org', ownerId: 'xena', createdAt: when }],
      ['orgs/personal-george', { name: 'Personal', kind: 'personal', ownerId: 'george', createdAt: when }],
      om('alano', 'george', 'owner'), om('alano', 'ann', 'admin'), om('alano', 'mia', 'member'), om('alano', 'cal', 'member'),
      om('alano', 'banned', 'member'), om('hoa', 'xena', 'owner'), om('personal-george', 'george', 'owner'),
      ['bans/banned', { name: 'banned', email: 'banned@example.com', phone: '', memberCreatedAt: when }],
      ['projects/meet', { orgId: 'alano', name: 'Monthly meeting', description: '', status: 'active', createdBy: 'mia', createdAt: when, updatedAt: when, dueDate: null }],
      pm('alano', 'meet', 'mia', 'manager'), pm('alano', 'meet', 'cal', 'contributor'),
      ...['george', 'mia', 'cal', 'xena', 'newbie'].map((u) => [`members/${u}`, { ...card(u), createdAt: when }]),
    ];
    for (const [path, data] of docs) await setDoc(doc(db, path), data);
  });
});

// ------------------------------------------------------------------ project short label
test('project short label: optional at creation, same format as an organization label, not unique', async () => {
  const db = fs('mia');
  const id = await projects.createProject(db, 'mia', 'alano', { name: 'Spring fair', shortLabel: 'FAIR' });
  assert.equal((await getDoc(doc(db, `projects/${id}`))).data().shortLabel, 'FAIR');
  const again = await projects.createProject(db, 'mia', 'alano', { name: 'Autumn fair', shortLabel: 'FAIR' });
  assert.equal((await getDoc(doc(db, `projects/${again}`))).data().shortLabel, 'FAIR', 'two projects may share a label');
  const none = await projects.createProject(db, 'mia', 'alano', { name: 'No label' });
  assert.ok(!('shortLabel' in (await getDoc(doc(db, `projects/${none}`))).data()), 'empty means no field at all');
  for (const bad of ['two words', 'ELEVENCHARS', 'dash-ed', '', 'é']) {
    // Written directly so the service's own trimming/validation can't hide a rules gap.
    await assertFails(updateDoc(doc(db, 'projects/meet'), { shortLabel: bad }));
  }
});

test('project short label: managers and organization admins edit or remove it; contributors and others cannot', async () => {
  await assertSucceeds(projects.updateProject(fs('mia'), 'meet', { shortLabel: 'MEET' }));
  assert.equal((await getDoc(doc(fs('mia'), 'projects/meet'))).data().shortLabel, 'MEET');
  await assertSucceeds(projects.updateProject(fs('ann'), 'meet', { shortLabel: 'MTG' })); // org admin
  await assertFails(projects.updateProject(fs('cal'), 'meet', { shortLabel: 'CAL' })); // contributor
  await assertFails(projects.updateProject(fs('xena'), 'meet', { shortLabel: 'HOA' })); // another organization
  await assertSucceeds(projects.updateProject(fs('mia'), 'meet', { shortLabel: '' })); // removed
  assert.ok(!('shortLabel' in (await getDoc(doc(fs('mia'), 'projects/meet'))).data()));
  // A project without a label (every existing one) keeps working: name edits need no label.
  await assertSucceeds(projects.updateProject(fs('mia'), 'meet', { name: 'Monthly meeting (March)' }));
  await assertFails(updateDoc(doc(fs('mia'), 'projects/meet'), { shortLabel: 42 }));
});

// ------------------------------------------------------------------ photo markers in Firestore
test('photo marker: only the account itself sets it, on its profile and its own directory cards; a positive integer or nothing', async () => {
  await assertSucceeds(updateDoc(doc(fs('mia'), 'members/mia'), { photo: 1766400000000 }));
  await assertSucceeds(updateDoc(doc(fs('mia'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: 1766400000000 }));
  await assertSucceeds(updateDoc(doc(fs('mia'), 'members/mia'), { photo: deleteField() }));
  await assertSucceeds(updateDoc(doc(fs('mia'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: deleteField() }));
  for (const bad of ['https://example.com/x.jpg', -1, 0, 1.5, { url: 'x' }]) {
    await assertFails(updateDoc(doc(fs('mia'), 'members/mia'), { photo: bad }));
    await assertFails(updateDoc(doc(fs('mia'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: bad }));
  }
  // Nobody sets someone else's photo, not even the organization's owner.
  await assertFails(updateDoc(doc(fs('george'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: 1 }));
  await assertFails(updateDoc(doc(fs('cal'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: 1 }));
  await assertFails(updateDoc(doc(fs('george'), 'members/mia'), { photo: 1 }));
  // The owner still changes roles, but can't slip a photo in with it.
  await assertFails(updateDoc(doc(fs('george'), `orgMembers/${orgMemberId('alano', 'mia')}`), { role: 'admin', photo: 1 }));
  await assertSucceeds(updateDoc(doc(fs('george'), `orgMembers/${orgMemberId('alano', 'mia')}`), { role: 'admin' }));
});

test('photo marker: works on an older profile and card saved with an empty phone number', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'members/mia'), { ...card('mia'), phone: '', createdAt: when });
    await updateDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('alano', 'mia')}`), { phone: '' });
  });
  await assertSucceeds(updateDoc(doc(fs('mia'), 'members/mia'), { photo: 1766400000000 }));
  await assertSucceeds(updateDoc(doc(fs('mia'), `orgMembers/${orgMemberId('alano', 'mia')}`), { photo: 1766400000000 }));
  await assertSucceeds(updateDoc(doc(fs('mia'), 'members/mia'), { photo: deleteField() }));
  // Still only the photo: other fields on such a profile go through the full check.
  await assertFails(updateDoc(doc(fs('mia'), 'members/mia'), { photo: 5, name: '' }));
  await assertFails(updateDoc(doc(fs('mia'), 'members/mia'), { photo: 'x' }));
  await assertFails(updateDoc(doc(fs('cal'), 'members/mia'), { photo: 5 }));
  await assertFails(updateDoc(doc(fs('banned'), 'members/banned'), { photo: 5 }));
});

// ------------------------------------------------------------------ Storage
const put = (uid, path, data = bytes(), meta = JPEG) => uploadBytes(ref(st(uid), path), data, meta);

test('own copy: only the account itself writes, reads or deletes it; JPEG up to 300 KB only', async () => {
  await assertSucceeds(put('mia', photoPath('mia')));
  await assertSucceeds(getBytes(ref(st('mia'), photoPath('mia'))));
  await assertFails(getBytes(ref(st('cal'), photoPath('mia'))));
  await assertFails(getBytes(ref(anon(), photoPath('mia'))));
  await assertFails(put('cal', photoPath('mia')));
  await assertFails(put('mia', photoPath('mia'), bytes(), { contentType: 'image/png' }));
  await assertFails(put('mia', photoPath('mia'), bytes(), { contentType: 'text/html' }));
  await assertFails(put('mia', photoPath('mia'), bytes(301 * 1024)));
  await assertSucceeds(put('mia', photoPath('mia'), bytes(300 * 1024)));
  await assertFails(deleteObject(ref(st('george'), photoPath('mia'))));
  await assertSucceeds(deleteObject(ref(st('mia'), photoPath('mia'))));
});

test('organization copy: readable only by members of that organization while the owner is in it too', async () => {
  await assertSucceeds(put('mia', photoPath('mia', 'alano')));
  await assertSucceeds(getBytes(ref(st('cal'), photoPath('mia', 'alano')))); // fellow member
  await assertSucceeds(getBytes(ref(st('george'), photoPath('mia', 'alano'))));
  await assertFails(getBytes(ref(st('xena'), photoPath('mia', 'alano')))); // another organization
  await assertFails(getBytes(ref(st('newbie'), photoPath('mia', 'alano')))); // in nothing
  await assertFails(getBytes(ref(anon(), photoPath('mia', 'alano'))));
  // Only into organizations the owner belongs to, and only the owner.
  await assertFails(put('mia', photoPath('mia', 'hoa')));
  await assertFails(put('george', photoPath('mia', 'alano')));
  await assertFails(put('xena', photoPath('xena', 'alano')));
  // After mia leaves alano, alano members can no longer read her copy; she can still delete it.
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('alano', 'mia')}`)));
  await assertFails(getBytes(ref(st('cal'), photoPath('mia', 'alano'))));
  await assertFails(deleteObject(ref(st('cal'), photoPath('mia', 'alano'))));
  await assertSucceeds(deleteObject(ref(st('mia'), photoPath('mia', 'alano'))));
});

test('Personal workspace copy is only ever the owner’s; banned accounts can’t upload; nothing else is reachable', async () => {
  await assertSucceeds(put('george', photoPath('george', 'personal-george')));
  await assertSucceeds(getBytes(ref(st('george'), photoPath('george', 'personal-george'))));
  await assertFails(getBytes(ref(st('mia'), photoPath('george', 'personal-george'))));
  await assertFails(put('banned', photoPath('banned')));
  await assertFails(put('banned', photoPath('banned', 'alano')));
  await assertFails(put('mia', 'avatars/orgs/alano/mia/other.jpg'));
  await assertFails(put('mia', 'uploads/anything.jpg'));
  await assertFails(put('mia', `avatars/users/mia/photo.jpg/../../cal/photo.jpg`));
});
