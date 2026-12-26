// Pure planning for the Member → Viewer rename (ADR-018). No Firestore access here, so it can be unit tested.
// Stored 'member' already means Viewer everywhere (rules and app), so this rename changes no one's powers:
// it only tidies the stored value. Nobody is promoted: 'owner' and 'admin' are never touched.

/** @param {{id:string,data:object}[]} orgMembers @param {{id:string,data:object}[]} invites */
export function planViewerRename(orgMembers, invites) {
  const memberships = orgMembers
    .filter((m) => m.data?.role === 'member')
    .map((m) => ({ path: `orgMembers/${m.id}`, before: { role: 'member' }, after: { role: 'viewer' } }));
  const pendingInvites = invites
    .filter((i) => i.data?.orgRole === 'member' && (i.data.status ?? 'pending') === 'pending')
    .map((i) => ({ path: `invites/${i.id}`, before: { orgRole: 'member' }, after: { orgRole: 'viewer' } }));
  return { memberships, pendingInvites, writes: [...memberships, ...pendingInvites] };
}

/** The reverse of a plan, for rolling back exactly what one run changed. */
export function reversePlan(writes) {
  return writes.map((w) => ({ path: w.path, before: w.after, after: w.before }));
}
