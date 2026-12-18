// What the signed-in person may do, as the UI sees it. Mirrors firestore.rules so screens can hide
// buttons that would fail. The rules are still the real enforcement; these never grant anything.
//
// ctx = { uid, orgRole(orgId) -> 'owner'|'admin'|'member'|null, projectRole(projectId) -> 'manager'|'contributor'|null,
//         isEligible(projectId, uid) -> boolean }

export const isOrgAdminRole = (role) => role === 'owner' || role === 'admin';

export function canManageProject(ctx, project) {
  if (!project) return false;
  return ctx.projectRole(project.id) === 'manager' || isOrgAdminRole(ctx.orgRole(project.orgId));
}

export function isManagerOf(ctx, task) {
  return ctx.projectRole(task.projectId) === 'manager';
}

export function isMemberOf(ctx, task) {
  return Boolean(ctx.projectRole(task.projectId));
}

export function canClaim(ctx, task) {
  return isMemberOf(ctx, task) && !task.assigneeId;
}

// Title, description, status, dates and priority.
export function canEditTask(ctx, task) {
  if (!isMemberOf(ctx, task)) return false;
  if (isManagerOf(ctx, task)) return true;
  if (task.assigneeId === ctx.uid) return true;
  return !task.assigneeId && task.createdBy === ctx.uid;
}

// Choosing who is responsible. Managers pick anyone eligible; others can only take it or give it back.
export function canAssignOthers(ctx, task) {
  return isManagerOf(ctx, task);
}

export function canGiveBack(ctx, task) {
  return task.assigneeId === ctx.uid;
}

export function canDeleteTask(ctx, task) {
  if (!isMemberOf(ctx, task)) return false;
  if (isManagerOf(ctx, task)) return true;
  return task.createdBy === ctx.uid && (!task.assigneeId || task.assigneeId === ctx.uid);
}

// Who a new task can be assigned to by this person, from the project's member list.
export function assignableMembers(ctx, projectId, projectMembers) {
  if (ctx.projectRole(projectId) === 'manager') return projectMembers;
  return projectMembers.filter((m) => m.uid === ctx.uid);
}

// Org owners/admins can put themselves on a project they can see but aren't on (the rules allow it).
export function canJoinProject(ctx, project) {
  return Boolean(project) && !ctx.projectRole(project.id) && isOrgAdminRole(ctx.orgRole(project.orgId));
}

// Name and short label: owners and administrators.
export function canEditOrg(ctx, org) {
  return Boolean(org) && isOrgAdminRole(ctx.orgRole(org.id));
}

export function canInvite(ctx, org) {
  return Boolean(org) && org.kind === 'org' && isOrgAdminRole(ctx.orgRole(org.id));
}

// Org membership changes, mirroring the orgMembers delete/update rules.
export function canRemoveOrgMember(ctx, orgId, membership) {
  if (!membership || membership.role === 'owner') return false;
  if (membership.uid === ctx.uid) return true;
  const mine = ctx.orgRole(orgId);
  if (mine === 'owner') return true;
  return mine === 'admin' && membership.role === 'member';
}

export function canChangeOrgRole(ctx, orgId, membership) {
  return ctx.orgRole(orgId) === 'owner' && membership.uid !== ctx.uid && membership.role !== 'owner';
}
