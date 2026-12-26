// PR B rules: project short labels and profile photos (thumbnails in Firestore, no files or links).
// Run with: npm run test:rules (Firestore emulator, Java 21+). Synthetic names only.
//
// Cast: org "alano": george owner, mia member and manager of "meet", cal member and contributor on "meet",
//       ann admin. org "hoa": xena owner. newbie: in nothing. banned: a banned account that was in alano.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, setDoc, updateDoc, where,
} from 'firebase/firestore';
import * as projects from '../src/services/projects.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';
import { orgPhotoId } from '../src/lib/photo.js';
import * as photos from '../src/services/photos.js';
import { removeOrgMember } from '../src/services/orgs.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const card = (uid) => ({ name: uid, email: `${uid}@example.com`, phone: '(555) 555-0100' });
const fs = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
const anon = () => env.unauthenticatedContext().firestore();
// A synthetic "JPEG" in base64 (starts like one: FF D8 FF); the rules check shape and size, not pixels.
const jpeg = (n = 800) => `/9j/${'A'.repeat(n - 4)}`;

const om = (orgId, uid, role) => [`orgMembers/${orgMemberId(orgId, uid)}`, { orgId, uid, role, ...card(uid), addedBy: 'george', createdAt: when, viaInvite: null }];
const pm = (orgId, projectId, uid, role) => [`projectMembers/${projectMemberId(projectId, uid)}`, { projectId, orgId, uid, role, addedBy: 'george', createdAt: when, viaInvite: null }];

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
      ['orgs/alano', { name: 'Alano Club', kind: 'org', ownerId: 'george', createdAt: when, shortLabel: 'ALNO' }],
      ['orgs/hoa', { name: 'Meadow Lake', kind: 'org', ownerId: 'xena', createdAt: when }],
      ['orgs/personal-george', { name: 'Personal', kind: 'personal', ownerId: 'george', createdAt: when }],
      om('alano', 'george', 'owner'), om('alano', 'ann', 'admin'), om('alano', 'mia', 'admin'), om('alano', 'cal', 'viewer'),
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

test('project short label: owners and administrators edit or remove it; viewers and others cannot', async () => {
  await assertSucceeds(projects.updateProject(fs('mia'), 'meet', { shortLabel: 'MEET' }));
  assert.equal((await getDoc(doc(fs('mia'), 'projects/meet'))).data().shortLabel, 'MEET');
  await assertSucceeds(projects.updateProject(fs('ann'), 'meet', { shortLabel: 'MTG' })); // org admin
  await assertFails(projects.updateProject(fs('cal'), 'meet', { shortLabel: 'CAL' })); // viewer (a legacy contributor)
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

// ------------------------------------------------------------------ photo images (Firestore)
const ownRef = (db, uid) => doc(db, 'profilePhotos', uid);
const orgRef = (db, orgId, uid) => doc(db, 'orgPhotos', orgPhotoId(orgId, uid));
const orgPhoto = (orgId, uid, extra = {}) => ({ uid, orgId, jpeg: jpeg(), v: 1766400000000, ...extra });

test('own copy: only the account itself reads, writes or deletes it; a JPEG thumbnail of 20,000 characters at most', async () => {
  await assertSucceeds(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: jpeg(), v: 1 }));
  await assertSucceeds(getDoc(ownRef(fs('mia'), 'mia')));
  await assertFails(getDoc(ownRef(fs('cal'), 'mia')));
  await assertFails(getDoc(ownRef(anon(), 'mia')));
  await assertFails(setDoc(ownRef(fs('cal'), 'mia'), { jpeg: jpeg(), v: 1 }));
  await assertSucceeds(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: jpeg(20000), v: 2 }));
  await assertFails(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: jpeg(20001), v: 3 }));
  await assertFails(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: 'iVBORw0KGgo=', v: 3 })); // a PNG
  await assertFails(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: '/9j/<script>', v: 3 })); // not base64
  await assertFails(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: jpeg(), v: 3, url: 'https://example.com/x.jpg' }));
  await assertFails(setDoc(ownRef(fs('mia'), 'mia'), { jpeg: jpeg(), v: 'later' }));
  await assertFails(deleteDoc(ownRef(fs('george'), 'mia')));
  await assertSucceeds(deleteDoc(ownRef(fs('mia'), 'mia')));
  await assertFails(setDoc(ownRef(fs('banned'), 'banned'), { jpeg: jpeg(), v: 1 }));
});

test('organization copy: read only by single get, by members of that organization while the owner is a member too', async () => {
  await assertSucceeds(setDoc(orgRef(fs('mia'), 'alano', 'mia'), orgPhoto('alano', 'mia')));
  await assertSucceeds(getDoc(orgRef(fs('cal'), 'alano', 'mia'))); // fellow member
  await assertSucceeds(getDoc(orgRef(fs('george'), 'alano', 'mia')));
  await assertFails(getDoc(orgRef(fs('xena'), 'alano', 'mia'))); // another organization
  await assertFails(getDoc(orgRef(fs('newbie'), 'alano', 'mia'))); // in nothing
  await assertFails(getDoc(orgRef(fs('banned'), 'alano', 'mia'))); // banned, though still on the roster
  await assertFails(getDoc(orgRef(anon(), 'alano', 'mia')));
  // No queries at all, not even by a member: photos can only be fetched one by one.
  await assertFails(getDocs(query(collection(fs('cal'), 'orgPhotos'), where('orgId', '==', 'alano'))));
  // Only the owner writes it, only into an organization they're in, never Personal, ids must match.
  await assertFails(setDoc(orgRef(fs('george'), 'alano', 'mia'), orgPhoto('alano', 'mia')));
  await assertFails(setDoc(orgRef(fs('mia'), 'hoa', 'mia'), orgPhoto('hoa', 'mia')));
  await assertFails(setDoc(orgRef(fs('george'), 'personal-george', 'george'), orgPhoto('personal-george', 'george')));
  await assertFails(setDoc(orgRef(fs('mia'), 'alano', 'mia'), orgPhoto('hoa', 'mia')));
  await assertFails(setDoc(doc(fs('mia'), 'orgPhotos', 'alano_mia_x'), orgPhoto('alano', 'mia')));
  await assertFails(setDoc(orgRef(fs('mia'), 'alano', 'mia'), orgPhoto('alano', 'mia', { jpeg: jpeg(20001) })));
  await assertFails(setDoc(orgRef(fs('banned'), 'alano', 'banned'), orgPhoto('alano', 'banned')));
});

test('removing someone from an organization revokes their photo there at once, and the removal deletes the copy', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(orgRef(ctx.firestore(), 'alano', 'mia'), orgPhoto('alano', 'mia'));
    await setDoc(orgRef(ctx.firestore(), 'alano', 'cal'), orgPhoto('alano', 'cal'));
  });
  // Even if a copy were left behind, nobody could read it once its owner is no longer a member.
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('alano', 'mia')}`)));
  await assertFails(getDoc(orgRef(fs('cal'), 'alano', 'mia')));
  await assertFails(getDoc(orgRef(fs('mia'), 'alano', 'cal'))); // and she no longer sees theirs
  // She can still delete her leftover copy; a fellow ordinary member can't.
  await assertFails(deleteDoc(orgRef(fs('cal'), 'alano', 'mia')));
  await assertSucceeds(deleteDoc(orgRef(fs('mia'), 'alano', 'mia')));
  // The app's removal deletes the membership and the copy together (owner removing cal; admin removing too).
  await assertSucceeds(removeOrgMember(fs('george'), 'alano', 'cal', ['meet']));
  let left = true;
  await env.withSecurityRulesDisabled(async (ctx) => { left = (await getDoc(orgRef(ctx.firestore(), 'alano', 'cal'))).exists(); });
  assert.equal(left, false);
});

test('the app\'s photo writes pass the rules as one batch each: save, copy into a new organization, remove, leave', async () => {
  const db = fs('george');
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('hoa', 'george')}`),
    { orgId: 'hoa', uid: 'george', role: 'member', ...card('george'), addedBy: 'xena', createdAt: when, viaInvite: null }));
  const v = await photos.savePhoto(db, 'george', jpeg(), ['alano']);
  assert.equal((await getDoc(doc(db, 'members/george'))).data().photo, v);
  assert.equal((await getDoc(orgRef(fs('mia'), 'alano', 'george'))).data().v, v);
  // Joined hoa afterwards: the copy follows, and xena can see it.
  const cards = [{ orgId: 'alano', photo: v }, { orgId: 'hoa' }];
  assert.deepEqual(await photos.syncPhoto(db, 'george', v, cards), ['hoa']);
  assert.equal((await getDoc(orgRef(fs('xena'), 'hoa', 'george'))).data().v, v);
  assert.equal((await getDoc(doc(fs('xena'), `orgMembers/${orgMemberId('hoa', 'george')}`))).data().photo, v);
  // Leaving hoa takes the copy with it.
  await assertSucceeds(removeOrgMember(db, 'hoa', 'george', []));
  // Remove everywhere: every copy and marker gone in one step.
  await photos.removePhoto(db, 'george', ['alano']);
  assert.ok(!(await getDoc(orgRef(fs('mia'), 'alano', 'george'))).exists());
  assert.ok(!('photo' in (await getDoc(doc(db, 'members/george'))).data()));
  assert.ok(!(await getDoc(ownRef(db, 'george'))).exists());
});

test('a save that includes an organization I\'m not in fails as a whole: nothing half-saved', async () => {
  await assertFails(photos.savePhoto(fs('mia'), 'mia', jpeg(), ['alano', 'hoa']));
  assert.ok(!(await getDoc(ownRef(fs('mia'), 'mia'))).exists());
  assert.ok(!('photo' in (await getDoc(doc(fs('mia'), 'members/mia'))).data()));
});
