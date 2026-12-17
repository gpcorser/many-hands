#!/usr/bin/env node
// Seeds the LOCAL emulators with synthetic data in the OLD single-community format, so the migration
// and the new app can be rehearsed end to end. Refuses to run against anything but the emulators.
//
//   npm run emulators                       (terminal 1)
//   npm run seed:emulator                   (terminal 2)  -> prints the owner UID
//   npm run migrate -- --project demo-many-hands --org-id alano-club --org-name "Alano Club" --owner-uid <UID>
//
// Accounts (password for both: password123):
//   gina@example.com  "Gina Owner"   becomes the organization owner in the rehearsal
//   sam@example.com   "Sam Helper"   an ordinary member
import { initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
if (!FS) {
  console.error('Set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 (this script only ever seeds the emulator).');
  process.exit(1);
}
const projectId = 'demo-many-hands';

async function signUp(email, password) {
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await res.json();
  if (body.localId) return body.localId;
  // Already there from an earlier run: sign in instead.
  const again = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const existing = await again.json();
  if (!existing.localId) throw new Error(`Could not create ${email}: ${JSON.stringify(body)}`);
  return existing.localId;
}

initializeApp({ projectId });
const db = getFirestore();
const gina = await signUp('gina@example.com', 'password123');
const sam = await signUp('sam@example.com', 'password123');
const days = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const at = Timestamp.fromDate(new Date(Date.now() - 7 * 86400000));

const docs = {
  [`members/${gina}`]: { name: 'Gina Owner', email: 'gina@example.com', phone: '(555) 555-0101', createdAt: at },
  [`members/${sam}`]: { name: 'Sam Helper', email: 'sam@example.com', phone: '(555) 555-0102', createdAt: at },
  'issues/coatDrive01': { title: 'Winter coat drive', description: 'Collect and sort donated coats.', status: 'open', ownerId: gina, createdAt: at, dueDate: days(20) },
  'issues/picnic00001': { title: 'Summer picnic', description: '', status: 'resolved', ownerId: sam, createdAt: at },
  'tasks/legacyTask01': { issueId: 'coatDrive01', title: 'Put up collection flyers', description: 'Library and grocery store.', status: 'doing', assigneeId: sam, createdBy: gina, createdAt: at, dueDate: days(-2) },
  'tasks/legacyTask02': { issueId: 'coatDrive01', title: 'Book the church hall', description: '', status: 'todo', assigneeId: gina, createdBy: gina, createdAt: at, dueDate: days(0) },
  'tasks/legacyTask03': { issueId: 'coatDrive01', title: 'Find two volunteers to sort', description: '', status: 'todo', assigneeId: null, createdBy: gina, createdAt: at },
  'tasks/legacyTask04': { issueId: 'picnic00001', title: 'Return the grill', description: '', status: 'done', assigneeId: sam, createdBy: sam, createdAt: at },
  'comments/legacyComment1': { taskId: 'legacyTask01', authorId: gina, text: 'Thanks for doing this!', createdAt: at },
};
const batch = db.batch();
for (const [path, data] of Object.entries(docs)) batch.set(db.doc(path), data);
await batch.commit();
console.log(`Seeded legacy community data in the emulator.\n  Gina (owner) UID: ${gina}\n  Sam UID:          ${sam}`);
console.log(`\nNext: npm run migrate -- --project ${projectId} --org-id alano-club --org-name "Alano Club" --owner-uid ${gina}`);
