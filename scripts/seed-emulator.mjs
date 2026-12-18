#!/usr/bin/env node
// Seeds the LOCAL emulators for a preview or manual acceptance test, following the clean-initialization
// release path (docs/migration.md): the starting organization is built through the app's own services,
// signed in as each person, so the real security rules check every write. Refuses to run anywhere else.
//
//   npm run emulators          (terminal 1)
//   npm run seed:emulator      (terminal 2)
//
// EMULATOR-ONLY accounts. password123 exists only in the local Auth emulator; never use it on the live app.
//   gcorser@gmail.com    OWNER of "George Corser" and of Alano Club (ALNO); has a private personal list (GCP)
//   gpcorser@svsu.edu    ADMIN of "George Corser"; OWNER of Meadow Lake Estates HOA (MLEHOA), which
//                        gcorser@gmail.com is not in
//   sam@example.com      synthetic ordinary member of "George Corser" (on "Spring cleanup" only, but sees
//                        both projects) and of Alano Club
//   olive@example.com    synthetic outsider: signed up, in no organization
import { initializeApp as initAdmin } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { Timestamp, getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, doc, getFirestore, runTransaction, serverTimestamp, setDoc,
} from 'firebase/firestore';
import { conversationIdFor } from '../src/lib/chat-contract.js';
import { buildSampleOrgs, buildStartingOrg } from './starting-org.js';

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
const starting = await buildStartingOrg((uid) => dbs[uid], { owner, admin, member });
await buildSampleOrgs((uid) => dbs[uid], { owner, admin, member });

// One conversation awaiting the owner's reply, so the Messages badge shows in the preview.
{
  const m = dbs[member.uid];
  const ids = [member.uid, owner.uid].sort();
  const id = conversationIdFor(member.uid, owner.uid);
  const ref = doc(m, 'conversations', id);
  await setDoc(ref, { participantIds: ids, orgId: starting.orgId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastMessage: '', lastMessageId: null, lastSenderId: null });
  const msg = doc(collection(m, 'conversations', id, 'messages'));
  const text = 'Hi George, the trash bags are bought. Should I also get gloves?';
  await runTransaction(m, async (tx) => {
    await tx.get(ref);
    tx.set(msg, { senderId: member.uid, text, createdAt: serverTimestamp() });
    tx.update(ref, { orgId: starting.orgId, updatedAt: serverTimestamp(), lastMessage: text, lastMessageId: msg.id, lastSenderId: member.uid });
  });
}
await Promise.all(apps.map(deleteApp));

console.log(`Seeded the emulators: "George Corser" (two test projects), sample orgs ALNO and MLEHOA, a personal list.
  ${owner.email.padEnd(20)} owner of George Corser and Alano Club, private list GCP; not in MLEHOA
  ${admin.email.padEnd(20)} administrator of George Corser, owner of MLEHOA
  ${member.email.padEnd(20)} member of George Corser (works on Spring cleanup) and Alano Club
  ${PEOPLE.outsider.email.padEnd(20)} outsider, in no organization
  Sam has sent ${owner.email} a message, so their Messages badge shows 1.
  Password for all (emulator only): ${PASSWORD}`);
process.exit(0);
