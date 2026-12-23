// Profile photos. The image lives in Cloud Storage (storage.rules); Firestore only records a version number
// (`photo`) on the private profile and on each directory card, so screens know a photo exists and caches
// know when it changed. Nothing here ever reads or writes another account's photo.
//
// Storage paths (one copy per organization, because Storage rules can only check one organization):
//   avatars/users/{uid}/photo.jpg            the owner's own copy
//   avatars/orgs/{orgId}/{uid}/photo.jpg     readable by members of that organization
import { deleteField, doc, writeBatch } from 'firebase/firestore';
import { deleteObject, getBytes, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { orgMemberId } from '../lib/model.js';
import { requireOnline } from './common.js';
import { photoPath } from '../lib/photo.js';

const METADATA = { contentType: 'image/jpeg', cacheControl: 'private, max-age=86400' };
const fail = (code, message) => Object.assign(new Error(message), { code, friendly: message });

// A missing bucket (Storage not set up on this Firebase project yet) or a network failure: say so plainly.
function friendlyStorageError(e) {
  if (e?.friendly) return e;
  const code = e?.code || '';
  if (code === 'storage/unauthorized') return fail('app/photo-refused', 'The photo couldn’t be saved: permission was refused. Try again after reloading.');
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') return fail('app/photo-network', 'The photo couldn’t be uploaded. Check the connection and try again.');
  if (code === 'storage/unknown' || code === 'storage/bucket-not-found' || code === 'storage/project-not-found' || code === 'storage/invalid-default-bucket') {
    return fail('app/photo-unavailable', 'Photos aren’t available on this Many Hands yet. Your initials are shown instead.');
  }
  return fail('app/photo-failed', 'The photo couldn’t be saved. Your previous picture (or your initials) is unchanged.');
}

/**
 * Saves a prepared JPEG (see preparePhoto in src/lib/photo.js) as this account's photo: uploads the own copy
 * and one per organization, then records the new version on the profile and every directory card in one
 * batch. If an upload fails nothing in Firestore changes, so people keep seeing the previous photo.
 * @returns {number} the new version
 */
export async function savePhoto(db, storage, uid, blob, orgIds) {
  requireOnline();
  const version = Date.now();
  try {
    await uploadBytes(ref(storage, photoPath(uid)), blob, METADATA);
    await Promise.all(orgIds.map((orgId) => uploadBytes(ref(storage, photoPath(uid, orgId)), blob, METADATA)));
  } catch (e) {
    throw friendlyStorageError(e);
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', uid), { photo: version });
  orgIds.forEach((orgId) => batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: version }));
  await batch.commit();
  return version;
}

/**
 * Removes this account's photo: the markers first (so initials show everywhere at once), then the files.
 * Files already gone are fine. `staleOrgIds` are organizations left since; their copies are deleted too.
 */
export async function removePhoto(db, storage, uid, orgIds, staleOrgIds = []) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', uid), { photo: deleteField() });
  orgIds.forEach((orgId) => batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: deleteField() }));
  await batch.commit();
  const gone = (e) => { if (e?.code !== 'storage/object-not-found') console.warn('Photo file not deleted:', e?.code || e); };
  const paths = [photoPath(uid), ...[...orgIds, ...staleOrgIds].map((orgId) => photoPath(uid, orgId))];
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path)).catch(gone)));
}

/**
 * Copies this account's photo into organizations joined after it was saved, so their members see it too.
 * Reads the own copy (getBytes; on a real bucket this needs the CORS setting in docs/avatar-storage.md) and
 * writes the organization's copy and card marker. Returns the organizations brought up to date.
 */
export async function syncPhoto(db, storage, uid, version, cards) {
  const missing = cards.filter((c) => c.photo !== version).map((c) => c.orgId);
  if (!version || !missing.length) return [];
  const bytes = await getBytes(ref(storage, photoPath(uid)));
  await Promise.all(missing.map((orgId) => uploadBytes(ref(storage, photoPath(uid, orgId)), bytes, METADATA)));
  const batch = writeBatch(db);
  missing.forEach((orgId) => batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { photo: version }));
  await batch.commit();
  return missing;
}

// Download links, fetched through the rules once per photo version per visit. A refused or missing photo
// resolves to null, so the avatar keeps its initials.
const urls = new Map();
export function photoUrl(storage, path, version) {
  const key = `${path}@${version}`;
  if (!urls.has(key)) {
    urls.set(key, getDownloadURL(ref(storage, path))
      .then((url) => `${url}${url.includes('?') ? '&' : '?'}v=${version}`)
      .catch(() => null));
  }
  return urls.get(key);
}
export const forgetPhotoUrls = () => urls.clear();
