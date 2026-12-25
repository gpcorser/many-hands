// Invitations as Messages shows them. Pure JavaScript (no React, no Firebase), so it is unit-tested.
//
// The rows come only from the invitee's own query (invites where email == their VERIFIED email, which the
// rules require), so nobody ever receives someone else's invitation here. This only decides which of those
// are still worth acting on, and folds repeats together.
//
// Actionable: status 'pending', not expired, and it would still grant something (the person isn't already
// in that organization, or the invitation adds a project they aren't on yet). Accepted, declined, revoked
// and expired invitations are never actionable.
// Repeats: several actionable invitations for the same organization and project show once, the newest
// (its role is the one used). Accepting it leaves the older duplicates with nothing left to grant, so they
// disappear too.

const millis = (t) => t?.toMillis?.() ?? (typeof t?.seconds === 'number' ? t.seconds * 1000 : 0);

export const inviteExpired = (invite, now = Date.now()) => millis(invite?.expiresAt) <= now;

/**
 * @param {Array} invites  rows from the invitee's own invitation query
 * @param {{ inOrg(orgId): boolean, inProject(projectId): boolean, now?: number }} ctx
 * @returns {Array} actionable invitations, newest first, one per organization + project
 */
export function actionableInvites(invites, { inOrg = () => false, inProject = () => false, now = Date.now() } = {}) {
  const byTarget = new Map();
  for (const invite of invites || []) {
    if (!invite || invite.status !== 'pending' || inviteExpired(invite, now)) continue;
    const grantsOrg = !inOrg(invite.orgId);
    const grantsProject = Boolean(invite.projectId) && !inProject(invite.projectId);
    if (!grantsOrg && !grantsProject) continue;
    const key = `${invite.orgId}|${invite.projectId || ''}`;
    const seen = byTarget.get(key);
    if (!seen || millis(invite.createdAt) > millis(seen.createdAt)) byTarget.set(key, invite);
  }
  return [...byTarget.values()].sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
}

/** Accessible name for the Messages navigation link, counting unread conversations and open invitations. */
export function messagesBadgeLabel(conversations, invitations) {
  const parts = [];
  if (conversations) parts.push(`${conversations} unread ${conversations === 1 ? 'conversation' : 'conversations'}`);
  if (invitations) parts.push(`${invitations} ${invitations === 1 ? 'invitation' : 'invitations'}`);
  return parts.length ? `Messages, ${parts.join(', ')}` : 'Messages';
}
