import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignableMembers, canAssignOthers, canClaim, canComment, canCreateProject, canCreateTask, canDeleteOrg, canDeleteProject,
  canDeleteTask, canEditIn, canEditOrg, canEditTask, canGiveBack, canInvite, canInviteAdmins, canManageProject,
  canRemoveOrgMember, canChangeOrgRole, canPromoteToAdmin,
} from '../src/lib/permissions.js';
import { ORG_ROLE, normalizeOrgRole, orgRoleLabel } from '../src/lib/model.js';

// Synthetic accounts in organization o1. Legacy project roles are passed too, to prove they grant nothing:
// "lmgr" is a legacy project manager whose org role is the legacy 'member' (= viewer).
const roles = {
  own: 'owner',
  adm: 'admin',
  vie: 'viewer',
  lmgr: 'member',
  lcon: 'member',
};
const ctx = (uid) => ({
  uid,
  orgRole: (orgId) => (orgId === 'o1' ? roles[uid] || null : null),
  projectRole: () => (uid === 'lmgr' ? 'manager' : uid === 'lcon' ? 'contributor' : null),
});
const t = (extra) => ({ id: 't', projectId: 'p1', orgId: 'o1', createdBy: 'lcon', assigneeId: null, ...extra });
const project = { id: 'p1', orgId: 'o1', status: 'active' };
const org = { id: 'o1', kind: 'org' };

test('three roles; the legacy Member role reads as Viewer', () => {
  assert.deepEqual(Object.values(ORG_ROLE), ['Owner', 'Administrator', 'Viewer']);
  assert.equal(normalizeOrgRole('member'), 'viewer');
  assert.equal(normalizeOrgRole('admin'), 'admin');
  assert.equal(normalizeOrgRole(null), null);
  assert.equal(orgRoleLabel('member'), 'Viewer');
  assert.equal(orgRoleLabel('owner'), 'Owner');
});

test('owners and administrators create and edit everything in the organization with no project membership', () => {
  for (const who of ['own', 'adm']) {
    assert.equal(canEditIn(ctx(who), 'o1'), true);
    assert.equal(canCreateProject(ctx(who), org), true);
    assert.equal(canCreateTask(ctx(who), project), true);
    assert.equal(canManageProject(ctx(who), project), true);
    assert.equal(canEditTask(ctx(who), t({ assigneeId: 'vie' })), true, 'not assigned to them');
    assert.equal(canAssignOthers(ctx(who), t()), true);
    assert.equal(canDeleteTask(ctx(who), t({ assigneeId: 'vie' })), true);
    assert.equal(canClaim(ctx(who), t()), true);
  }
  assert.equal(canCreateTask(ctx('adm'), { ...project, status: 'archived' }), false, 'archived projects take no new tasks');
});

test('viewers, including legacy members with project roles, only read and comment', () => {
  for (const who of ['vie', 'lmgr', 'lcon']) {
    const c = ctx(who);
    assert.equal(canComment(c, t()), true, `${who} comments`);
    assert.equal(canCreateProject(c, org), false);
    assert.equal(canCreateTask(c, project), false);
    assert.equal(canManageProject(c, project), false);
    assert.equal(canEditTask(c, t({ assigneeId: who, createdBy: who })), false, 'even their own task');
    assert.equal(canAssignOthers(c, t()), false);
    assert.equal(canDeleteTask(c, t({ createdBy: who })), false);
    assert.equal(canClaim(c, t()), false);
    assert.equal(canGiveBack(c, t({ assigneeId: who })), false);
    assert.equal(canEditOrg(c, org), false);
    assert.equal(canInvite(c, org), false);
  }
});

test('nothing outside the organization', () => {
  const other = { id: 'p9', orgId: 'o2', status: 'active' };
  assert.equal(canCreateTask(ctx('own'), other), false);
  assert.equal(canEditTask(ctx('adm'), { ...t(), orgId: 'o2' }), false);
  assert.equal(canComment(ctx('adm'), { ...t(), orgId: 'o2' }), false);
});

test('assignment: any member of the organization, chosen by owners and administrators', () => {
  const directory = [{ uid: 'own' }, { uid: 'vie' }];
  assert.equal(assignableMembers(ctx('adm'), 'o1', directory).length, 2);
  assert.deepEqual(assignableMembers(ctx('vie'), 'o1', directory), []);
});

test('owners and administrators promote viewers to administrator; viewers never promote; nobody promotes themselves', () => {
  assert.equal(canPromoteToAdmin(ctx('own'), 'o1', { uid: 'vie', role: 'viewer' }), true);
  assert.equal(canPromoteToAdmin(ctx('adm'), 'o1', { uid: 'vie', role: 'viewer' }), true);
  assert.equal(canPromoteToAdmin(ctx('adm'), 'o1', { uid: 'lmgr', role: 'member' }), true, 'legacy member = viewer');
  assert.equal(canPromoteToAdmin(ctx('adm'), 'o1', { uid: 'x', role: 'admin' }), false, 'already an administrator');
  assert.equal(canPromoteToAdmin(ctx('adm'), 'o1', { uid: 'own', role: 'owner' }), false, 'never the owner');
  assert.equal(canPromoteToAdmin(ctx('vie'), 'o1', { uid: 'vie', role: 'viewer' }), false, 'not themselves');
  assert.equal(canPromoteToAdmin(ctx('vie'), 'o1', { uid: 'lmgr', role: 'member' }), false, 'viewers promote nobody');
  assert.equal(canPromoteToAdmin(ctx('adm'), 'o2', { uid: 'vie', role: 'viewer' }), false, 'not in another organization');
});

test('owner-only powers stay with the owner', () => {
  assert.equal(canInviteAdmins(ctx('own'), org), true);
  assert.equal(canInviteAdmins(ctx('adm'), org), false);
  assert.equal(canChangeOrgRole(ctx('own'), 'o1', { uid: 'adm', role: 'admin' }), true);
  assert.equal(canChangeOrgRole(ctx('adm'), 'o1', { uid: 'vie', role: 'viewer' }), false);
  assert.equal(canChangeOrgRole(ctx('own'), 'o1', { uid: 'own', role: 'owner' }), false);
  assert.equal(canRemoveOrgMember(ctx('adm'), 'o1', { uid: 'vie', role: 'viewer' }), true);
  assert.equal(canRemoveOrgMember(ctx('adm'), 'o1', { uid: 'lmgr', role: 'member' }), true, 'legacy member = viewer');
  assert.equal(canRemoveOrgMember(ctx('adm'), 'o1', { uid: 'x', role: 'admin' }), false);
  assert.equal(canRemoveOrgMember(ctx('own'), 'o1', { uid: 'own', role: 'owner' }), false);
  assert.equal(canRemoveOrgMember(ctx('vie'), 'o1', { uid: 'vie', role: 'viewer' }), true, 'anyone may leave');
});

test('organization fields: owners and administrators of a shared organization', () => {
  assert.equal(canEditOrg(ctx('own'), org), true);
  assert.equal(canEditOrg(ctx('adm'), org), true);
  assert.equal(canEditOrg(ctx('own'), { id: 'o1', kind: 'personal' }), false, 'Personal has no editable name');
  assert.equal(canInvite(ctx('own'), { id: 'o1', kind: 'personal' }), false);
});

test('projects and organizations are never deleted, so no Delete control is offered for them', () => {
  assert.equal(canDeleteProject(ctx('own'), project), false);
  assert.equal(canDeleteOrg(ctx('own'), org), false);
});
