// Invitations. There is no server: the Firestore rules alone make an invite
//   - addressed to one email, and only usable by an account that has VERIFIED that email,
//   - expire (at most 14 days after it was made),
//   - single-use (accepting flips it from pending to accepted in the same write that grants access).
// Many Hands does not send email. The person inviting shares the app link themselves.
import { Timestamp, collection, doc, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { INVITE_DAYS, normalizeEmail, orgMemberId, projectMemberId } from '../lib/model.js';
import { newId, requireOnline, watch } from './common.js';

export async function createInvite(db, inviter, { org, project = null, email, orgRole = 'member', projectRole = 'contributor', days = INVITE_DAYS }) {
  requireOnline();
  const id = newId(db, 'invites');
  const batch = writeBatch(db);
  batch.set(doc(db, 'invites', id), {
    orgId: org.id,
    orgName: org.name,
    projectId: project ? project.id : null,
    projectName: project ? project.name : null,
    email: normalizeEmail(email),
    orgRole,
    projectRole: project ? projectRole : null,
    invitedBy: inviter.uid,
    invitedByName: inviter.name,
    status: 'pending',
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + days * 86400000),
    acceptedBy: null,
    acceptedAt: null,
  });
  await batch.commit();
  return id;
}

export async function revokeInvite(db, inviteId) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'invites', inviteId), { status: 'revoked' });
  await batch.commit();
}

export const isExpired = (invite, now = Date.now()) => (invite.expiresAt?.toMillis?.() ?? 0) <= now;

/**
 * Accepts an invite as the signed-in, email-verified person. card = their { name, email, phone }.
 * `already` says which memberships they already have, so we only create what's missing.
 */
export async function acceptInvite(db, uid, card, invite, already = { org: false, project: false }) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'invites', invite.id), { status: 'accepted', acceptedBy: uid, acceptedAt: serverTimestamp() });
  if (!already.org) {
    batch.set(doc(db, 'orgMembers', orgMemberId(invite.orgId, uid)), {
      orgId: invite.orgId,
      uid,
      role: invite.orgRole,
      name: card.name,
      email: card.email,
      phone: card.phone || '',
      addedBy: invite.invitedBy,
      createdAt: serverTimestamp(),
      viaInvite: invite.id,
    });
  }
  if (invite.projectId && !already.project) {
    batch.set(doc(db, 'projectMembers', projectMemberId(invite.projectId, uid)), {
      projectId: invite.projectId,
      orgId: invite.orgId,
      uid,
      role: invite.projectRole,
      addedBy: invite.invitedBy,
      createdAt: serverTimestamp(),
      viaInvite: invite.id,
    });
  }
  await batch.commit();
}

export const myInvitesQuery = (db, email) => query(collection(db, 'invites'), where('email', '==', normalizeEmail(email)));
export const orgInvitesQuery = (db, orgId) => query(collection(db, 'invites'), where('orgId', '==', orgId));

export const watchMyInvites = (db, email, onRows, onError) => watch(myInvitesQuery(db, email), onRows, onError);
export const watchOrgInvites = (db, orgId, onRows, onError) => watch(orgInvitesQuery(db, orgId), onRows, onError);
