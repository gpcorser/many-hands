// Organizations, personal workspaces, and organization membership.
import { collection, deleteField, doc, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { orgMemberId, personalOrgId, projectMemberId } from '../lib/model.js';
import { newId, requireOnline, watch, watchDoc } from './common.js';
import { orgPhotoId } from '../lib/photo.js';

// card = { name, email, phone }: the directory details other org members will see.
const memberDoc = (orgId, uid, role, card, { addedBy = uid, viaInvite = null } = {}) => ({
  orgId,
  uid,
  role,
  name: card.name,
  email: card.email,
  phone: card.phone || '',
  addedBy,
  createdAt: serverTimestamp(),
  viaInvite,
});

/**
 * Starts a new organization with the signed-in person as its owner. Returns the org id.
 * shortLabel is optional; leave it empty to store none.
 */
export async function createOrganization(db, uid, card, name, { shortLabel = '' } = {}) {
  requireOnline();
  const orgId = newId(db, 'orgs');
  const batch = writeBatch(db);
  const label = String(shortLabel || '').trim();
  batch.set(doc(db, 'orgs', orgId), {
    name: name.trim(), kind: 'org', ownerId: uid, createdAt: serverTimestamp(), ...(label ? { shortLabel: label } : {}),
  });
  batch.set(doc(db, 'orgMembers', orgMemberId(orgId, uid)), memberDoc(orgId, uid, 'owner', card));
  await batch.commit();
  return orgId;
}

/** Creates the person's private workspace. Nobody else can ever be added to it. */
export async function createPersonalWorkspace(db, uid, card) {
  requireOnline();
  const orgId = personalOrgId(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, 'orgs', orgId), { name: 'Personal', kind: 'personal', ownerId: uid, createdAt: serverTimestamp() });
  batch.set(doc(db, 'orgMembers', orgMemberId(orgId, uid)), memberDoc(orgId, uid, 'owner', card));
  await batch.commit();
  return orgId;
}

export async function renameOrganization(db, orgId, name) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'orgs', orgId), { name: name.trim() });
  await batch.commit();
}

/** Saves the name and short label together. An empty label removes it. */
export async function updateOrganization(db, orgId, { name, shortLabel }) {
  requireOnline();
  const label = String(shortLabel || '').trim();
  const batch = writeBatch(db);
  batch.update(doc(db, 'orgs', orgId), { name: name.trim(), shortLabel: label || deleteField() });
  await batch.commit();
}

export async function setOrgRole(db, orgId, uid, role) {
  requireOnline();
  if (!['viewer', 'admin'].includes(role)) throw new Error(`Unknown role: ${role}`);
  const batch = writeBatch(db);
  batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), { role });
  await batch.commit();
}

/**
 * An owner or administrator makes a viewer an administrator. Checked here as well as in the rules: only a
 * viewer (or legacy 'member') is promoted, and never the caller's own membership.
 */
export async function promoteToAdmin(db, callerUid, orgId, membership) {
  if (!membership || membership.uid === callerUid || !['viewer', 'member'].includes(membership.role)) {
    throw Object.assign(new Error('Only a viewer can be made an administrator.'), { friendly: 'Only a viewer can be made an administrator.' });
  }
  await setOrgRole(db, orgId, membership.uid, 'admin');
}

/**
 * Removes someone from an organization (or, with their own uid, leaves it). Their project
 * memberships in that org go too, for the projects the caller can see, and their photo for that org. Access to the rest is already
 * gone, because project access also requires org membership.
 */
export async function removeOrgMember(db, orgId, uid, projectIds = []) {
  requireOnline();
  const batch = writeBatch(db);
  projectIds.forEach((projectId) => batch.delete(doc(db, 'projectMembers', projectMemberId(projectId, uid))));
  batch.delete(doc(db, 'orgMembers', orgMemberId(orgId, uid)));
  // Their photo copy for this organization goes in the same step (absent is fine), so nobody there can
  // load it afterwards; the rules would refuse it anyway once the membership is gone.
  batch.delete(doc(db, 'orgPhotos', orgPhotoId(orgId, uid)));
  await batch.commit();
}

/** Keeps the directory card on every membership in step with the person's profile. */
export async function updateDirectoryCards(db, uid, orgIds, card) {
  if (!orgIds.length) return;
  const batch = writeBatch(db);
  orgIds.forEach((orgId) => batch.update(doc(db, 'orgMembers', orgMemberId(orgId, uid)), {
    name: card.name, email: card.email, phone: card.phone || '',
  }));
  await batch.commit();
}

export const myOrgMembershipsQuery = (db, uid) => query(collection(db, 'orgMembers'), where('uid', '==', uid));
export const orgDirectoryQuery = (db, orgId) => query(collection(db, 'orgMembers'), where('orgId', '==', orgId));

export const watchMyOrgMemberships = (db, uid, onRows, onError) => watch(myOrgMembershipsQuery(db, uid), onRows, onError, { confirmedOnly: true });
export const watchOrgDirectory = (db, orgId, onRows, onError) => watch(orgDirectoryQuery(db, orgId), onRows, onError);
export const watchOrg = (db, orgId, onRow, onError) => watchDoc(doc(db, 'orgs', orgId), onRow, onError);
