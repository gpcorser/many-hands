// Profile photos: small JPEG thumbnails (128 px, at most 15 KB) kept in Firestore under the rules.
//
//   profilePhotos/{uid}            the owner's private copy: the source for organizations joined later
//   orgPhotos/{orgId}_{uid}        the copy members of {orgId} may read, while the owner is a member too
//
// The profile (members/{uid}) and each directory card (orgMembers) carry only `photo`, a version number,
// so screens know a photo exists and when it changed without loading the image. Every write here is one
// batch: a save, removal or copy either happens completely or not at all. There are no files or download
// links, so every view of a photo is checked by the rules at that moment.
import { deleteDoc, deleteField, doc, getDoc, writeBatch } from 'firebase/firestore';
import { orgMemberId } from '../lib/model.js';
import { orgPhotoId } from '../lib/photo.js';
import { requireOnline } from './common.js';

/**
 * Saves a prepared photo (base64 JPEG from preparePhoto + blobToBase64) as this account's photo, for
 * itself and each of its organizations (Personal workspaces are skipped: nobody else is in them).
 * @returns {number} the new version
 */
export async function savePhoto(db, uid, jpeg, orgIds) {
  requireOnline();
  const v = Date.now();
  const batch = writeBatch(db);
  batch.set(doc(db, 'profilePhotos', uid), { jpeg, v });
  batch.update(doc(db, 'members', uid), { photo: v });
  orgIds.forEach((orgId) => {
    batch.set(doc(db, 'orgPhotos', orgPhotoId(orgId, uid)), { uid, orgId, jpeg, v });
    batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: v });
  });
  await batch.commit();
  return v;
}

/** Removes this account's photo everywhere: every copy and every marker, in one batch. */
export async function removePhoto(db, uid, orgIds) {
  requireOnline();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'profilePhotos', uid));
  batch.update(doc(db, 'members', uid), { photo: deleteField() });
  orgIds.forEach((orgId) => {
    batch.delete(doc(db, 'orgPhotos', orgPhotoId(orgId, uid)));
    batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: deleteField() });
  });
  await batch.commit();
}

/**
 * Copies this account's photo into organizations joined after it was saved (cards whose `photo` differs
 * from the profile's), so their members see it too. Returns the organizations brought up to date.
 */
export async function syncPhoto(db, uid, version, cards) {
  const missing = cards.filter((c) => c.photo !== version).map((c) => c.orgId);
  if (!version || !missing.length) return [];
  const own = await getDoc(doc(db, 'profilePhotos', uid));
  if (!own.exists() || own.data().v !== version) return [];
  const { jpeg } = own.data();
  const batch = writeBatch(db);
  missing.forEach((orgId) => {
    batch.set(doc(db, 'orgPhotos', orgPhotoId(orgId, uid)), { uid, orgId, jpeg, v: version });
    batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: version });
  });
  await batch.commit();
  return missing;
}

/** Deletes one organization's copy (leaving, or an owner/admin removing someone). Missing is fine. */
export const deleteOrgPhoto = (db, orgId, uid) => deleteDoc(doc(db, 'orgPhotos', orgPhotoId(orgId, uid)));

// ---- Reading, with a small in-memory cache ----
// Each photo is read once per version per visit, through the rules (a refused or missing photo gives
// null, so the avatar keeps its initials). The cache lives only in this tab's memory: it is pruned when
// an organization drops out of my list and emptied on sign-out.
const cache = new Map(); // `${orgId|''}/${uid}@${v}` -> Promise<string|null> (base64 JPEG)

const readPhoto = async (db, photo) => {
  const ref = photo.orgId ? doc(db, 'orgPhotos', orgPhotoId(photo.orgId, photo.uid)) : doc(db, 'profilePhotos', photo.uid);
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data().jpeg : null;
};

/**
 * @param {{ uid, orgId: string|null, v: number }} photo  orgId null = my own private copy
 * @param {Function} [read] for tests
 * @returns {Promise<string|null>} base64 JPEG, or null (refused, missing or offline: initials)
 */
export function loadPhoto(db, photo, read = readPhoto) {
  const key = `${photo.orgId || ''}/${photo.uid}@${photo.v}`;
  if (!cache.has(key)) {
    // A refusal isn't remembered, so a later visit asks the rules again.
    cache.set(key, read(db, photo).catch(() => { cache.delete(key); return null; }));
  }
  return cache.get(key);
}

/** Drops cached photos of organizations I'm no longer in. */
export function prunePhotos(orgIds) {
  const keep = new Set(orgIds);
  for (const key of [...cache.keys()]) {
    const scope = key.slice(0, key.indexOf('/'));
    if (scope && !keep.has(scope)) cache.delete(key);
  }
}

/** Empties the cache (sign-out). */
export const forgetPhotos = () => cache.clear();

/** For tests: what is cached. */
export const cachedPhotoKeys = () => [...cache.keys()];
