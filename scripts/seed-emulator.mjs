#!/usr/bin/env node
// Seeds the LOCAL emulators for a preview or manual acceptance test, following the clean-initialization
// release path (docs/migration.md): the starting organization is built through the app's own services,
// signed in as each person, so the real security rules check every write. Refuses to run anywhere else.
//
//   npm run emulators          (terminal 1)
//   npm run seed:emulator      (terminal 2)
//
// EMULATOR-ONLY accounts. password123 exists only in the local Auth emulator; never use it on the live app.
//   gcorser@gmail.com    organization OWNER (and administrator), manages both test projects
//   gpcorser@svsu.edu    organization ADMIN, manages both test projects
//   sam@example.com      synthetic ordinary member: only the "Spring cleanup" project
//   olive@example.com    synthetic outsider: signed up, in no organization
import { initializeApp as initAdmin } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { Timestamp, getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { buildStartingOrg } from './starting-org.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!FS || !AUTH) {
  console.error('Set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST (this script only ever seeds the emulators).');
  process.exit(1);
}
const projectId = 'demo-many-hands';
const PASSWORD = 'password123'; // emulator only

const PEOPLE = {
  owner: { email: 'gcorser@gmail.com', name: 'George Corser' },
  admin: { email: 'gpcorser@svsu.edu', name: 'George Corser (SVSU)' },
  member: { email: 'sam@example.com', name: 'Sam Helper', phone: '(555) 555-0102' },
  outsider: { email: 'olive@example.com', name: 'Olive Outsider' },
};

initAdmin({ projectId });
const auth = adminAuth();
const db = adminFirestore();
const at = Timestamp.fromDate(new Date(Date.now() - 7 * 86400000));

// Accounts with verified emails (as if each person had clicked the verification link), plus their profiles.
for (const p of Object.values(PEOPLE)) {
  const user = await auth.getUserByEmail(p.email).catch(() => null)
    || await auth.createUser({ email: p.email, password: PASSWORD, displayName: p.name, emailVerified: true });
  p.uid = user.uid;
  p.card = { name: p.name, email: p.email, phone: p.phone || '' };
  await db.doc(`members/${p.uid}`).set({ ...p.card, createdAt: at });
}

// A few disposable records in the old format, like the ones in production. They stay unreadable.
await db.doc('issues/oldIssue01').set({ title: 'Old test issue', description: '', status: 'open', ownerId: PEOPLE.owner.uid, createdAt: at });
await db.doc('tasks/oldTask01').set({ issueId: 'oldIssue01', title: 'Old test task', description: '', status: 'todo', assigneeId: PEOPLE.member.uid, createdBy: PEOPLE.owner.uid, createdAt: at });

// One signed-in client per person, like separate phones.
const [fsHost, fsPort] = FS.split(':');
const apps = [];
const dbs = {};
for (const p of Object.values(PEOPLE)) {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, p.uid);
  apps.push(app);
  const a = getAuth(app);
  connectAuthEmulator(a, `http://${AUTH}`, { disableWarnings: true });
  await signInWithEmailAndPassword(a, p.email, PASSWORD);
  const f = getFirestore(app);
  connectFirestoreEmulator(f, fsHost, Number(fsPort));
  dbs[p.uid] = f;
}

const { owner, admin, member } = PEOPLE;
await buildStartingOrg((uid) => dbs[uid], { owner, admin, member });
await Promise.all(apps.map(deleteApp));

console.log(`Seeded the emulators: organization "George Corser" with two test projects.
  ${owner.email.padEnd(20)} owner + administrator, manages both projects
  ${admin.email.padEnd(20)} administrator, manages both projects
  ${member.email.padEnd(20)} ordinary member, "Spring cleanup" only
  ${PEOPLE.outsider.email.padEnd(20)} outsider, in no organization
  Password for all (emulator only): ${PASSWORD}`);
process.exit(0);
