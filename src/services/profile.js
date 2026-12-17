// The signed-in person's own account profile (members/{uid}). Only they can read it.
// Other people see the copy on each organization membership (see orgs.js updateDirectoryCards).
import { collection, doc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import { orgMemberId } from '../lib/model.js';
import { requireOnline } from './common.js';

export async function saveNewMember(db, uid, { name, email, phone }) {
  await setDoc(doc(db, 'members', uid), { name, email, phone, createdAt: serverTimestamp() });
}

/** Updates the profile and every directory card in one batch, so they never disagree. */
export async function updateProfile(db, uid, { name, email, phone }, orgIds = []) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', uid), { name, email, phone });
  orgIds.forEach((orgId) => batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { name, email, phone }));
  await batch.commit();
}

/**
 * After a verified email change, the login email is newer than the profile and directory cards.
 * Brings them all up to date.
 */
export async function syncLoginEmail(db, uid, email) {
  const mine = await getDocs(query(collection(db, 'orgMembers'), where('uid', '==', uid)));
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', uid), { email });
  mine.docs.forEach((d) => batch.update(d.ref, { email }));
  await batch.commit();
}

