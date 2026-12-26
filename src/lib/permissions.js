// What the signed-in person may do, as the UI sees it. Mirrors firestore.rules so screens show only the
// controls that would work. The rules are still the real enforcement; these never grant anything.
//
// Three organization roles (ADR-018):
//   Owner          everything an administrator can do, plus changing any role (including demoting
//                  administrators), inviting administrators and other ownership actions
//   Administrator  creates and edits organizations' projects and tasks anywhere in the organization, with
//                  no project membership or assignment needed; invites viewers; edits the organization's name;
//                  promotes a viewer to administrator
//   Viewer         reads what the organization shares and comments. Nothing else.
// 'member' is the legacy stored name of Viewer. Legacy project roles (manager, contributor) grant nothing.
//
// ctx = { uid, orgRole(orgId) -> stored role or null }
import { normalizeOrgRole } from './model.js';

export const isOrgAdminRole = (role) => role === 'owner' || role === 'admin';
export const isViewerRole = (role) => normalizeOrgRole(role) === 'viewer';

/** Owners and administrators create and edit projects and tasks in the organization. */
export const canEditIn = (ctx, orgId) => Boolean(orgId) && isOrgAdminRole(ctx.orgRole(orgId));

/** Anyone in the organization, viewers included, may comment on its tasks. */
export const canComment = (ctx, task) => Boolean(task) && Boolean(ctx.orgRole(task.orgId));

export const canCreateProject = (ctx, org) => Boolean(org) && canEditIn(ctx, org.id);
export const canCreateTask = (ctx, project) => Boolean(project) && project.status !== 'archived' && canEditIn(ctx, project.orgId);

/** Project fields, archiving and moving. */
export const canManageProject = (ctx, project) => Boolean(project) && canEditIn(ctx, project.orgId);

/** Every task field: title, details, dates, priority, category, delegation and who is responsible. */
export const canEditTask = (ctx, task) => Boolean(task) && canEditIn(ctx, task.orgId);
export const canAssignOthers = canEditTask;
export const canDeleteTask = canEditTask;
/** "Take it": an owner or administrator making themselves responsible for an unassigned task. */
export const canClaim = (ctx, task) => canEditTask(ctx, task) && !task.assigneeId;
export const canGiveBack = (ctx, task) => canEditTask(ctx, task) && task.assigneeId === ctx.uid;

/** Who a task in this organization can be assigned to: any member of it (the rules agree). */
export function assignableMembers(ctx, orgId, directory) {
  return canEditIn(ctx, orgId) ? directory : [];
}

/** Name and short label of a shared organization. Owners and administrators. */
export const canEditOrg = (ctx, org) => Boolean(org) && org.kind === 'org' && isOrgAdminRole(ctx.orgRole(org.id));

export const canInvite = (ctx, org) => Boolean(org) && org.kind === 'org' && isOrgAdminRole(ctx.orgRole(org.id));
/** Only the owner invites administrators. */
export const canInviteAdmins = (ctx, org) => canInvite(ctx, org) && ctx.orgRole(org.id) === 'owner';

// Organization membership changes, mirroring the orgMembers delete/update rules.
export function canRemoveOrgMember(ctx, orgId, membership) {
  if (!membership || membership.role === 'owner') return false;
  if (membership.uid === ctx.uid) return true;
  const mine = ctx.orgRole(orgId);
  if (mine === 'owner') return true;
  return mine === 'admin' && isViewerRole(membership.role);
}

/** Owner only, never their own role, never to or from Owner. */
export function canChangeOrgRole(ctx, orgId, membership) {
  return ctx.orgRole(orgId) === 'owner' && membership.uid !== ctx.uid && membership.role !== 'owner';
}

/** Owners and administrators may make a viewer of their organization an administrator (never themselves). */
export function canPromoteToAdmin(ctx, orgId, membership) {
  return Boolean(membership) && isOrgAdminRole(ctx.orgRole(orgId)) && membership.uid !== ctx.uid && isViewerRole(membership.role);
}

// Projects and organizations are never deleted (projects are archived; organizations have no delete). These
// say so in one place, so lists show no Delete control nobody could use.
export const canDeleteProject = () => false;
export const canDeleteOrg = () => false;
