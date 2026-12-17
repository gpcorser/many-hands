import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignableMembers, canAssignOthers, canClaim, canDeleteTask, canEditTask, canGiveBack,
  canInvite, canManageProject, canRemoveOrgMember, canChangeOrgRole,
} from '../src/lib/permissions.js';

// Synthetic roles: "mgr" manages p1, "con" contributes to p1, "out" is in the org but not the project.
const roles = {
  mgr: { org: 'member', p1: 'manager' },
  con: { org: 'member', p1: 'contributor' },
  out: { org: 'member' },
  own: { org: 'owner' },
  adm: { org: 'admin' },
};
const ctx = (uid) => ({ uid, orgRole: () => roles[uid].org || null, projectRole: (p) => roles[uid][p] || null });
const t = (extra) => ({ id: 't', projectId: 'p1', orgId: 'o1', createdBy: 'con', assigneeId: null, ...extra });

test('contributors claim unassigned tasks; outsiders cannot', () => {
  assert.equal(canClaim(ctx('con'), t()), true);
  assert.equal(canClaim(ctx('out'), t()), false);
  assert.equal(canClaim(ctx('con'), t({ assigneeId: 'mgr' })), false);
});

test('assignee and manager may edit; another contributor may not', () => {
  assert.equal(canEditTask(ctx('con'), t({ assigneeId: 'con' })), true);
  assert.equal(canEditTask(ctx('mgr'), t({ assigneeId: 'con' })), true);
  assert.equal(canEditTask(ctx('con'), t({ assigneeId: 'mgr', createdBy: 'con' })), false);
  assert.equal(canEditTask(ctx('out'), t()), false);
});

test('creator can edit their unassigned task', () => {
  assert.equal(canEditTask(ctx('con'), t()), true);
});

test('only managers assign to others', () => {
  assert.equal(canAssignOthers(ctx('mgr'), t()), true);
  assert.equal(canAssignOthers(ctx('con'), t()), false);
  const members = [{ uid: 'mgr' }, { uid: 'con' }];
  assert.deepEqual(assignableMembers(ctx('con'), 'p1', members), [{ uid: 'con' }]);
  assert.equal(assignableMembers(ctx('mgr'), 'p1', members).length, 2);
});

test('give back and delete', () => {
  assert.equal(canGiveBack(ctx('con'), t({ assigneeId: 'con' })), true);
  assert.equal(canDeleteTask(ctx('con'), t()), true);
  assert.equal(canDeleteTask(ctx('con'), t({ assigneeId: 'mgr' })), false);
  assert.equal(canDeleteTask(ctx('mgr'), t({ assigneeId: 'con', createdBy: 'mgr' })), true);
});

test('project management, invites and org roles', () => {
  const project = { id: 'p1', orgId: 'o1' };
  assert.equal(canManageProject(ctx('mgr'), project), true);
  assert.equal(canManageProject(ctx('adm'), project), true);
  assert.equal(canManageProject(ctx('con'), project), false);
  assert.equal(canInvite(ctx('adm'), { id: 'o1', kind: 'org' }), true);
  assert.equal(canInvite(ctx('own'), { id: 'personal-own', kind: 'personal' }), false);
  assert.equal(canInvite(ctx('con'), { id: 'o1', kind: 'org' }), false);
  assert.equal(canRemoveOrgMember(ctx('adm'), 'o1', { uid: 'con', role: 'member' }), true);
  assert.equal(canRemoveOrgMember(ctx('adm'), 'o1', { uid: 'x', role: 'admin' }), false);
  assert.equal(canRemoveOrgMember(ctx('own'), 'o1', { uid: 'own', role: 'owner' }), false);
  assert.equal(canChangeOrgRole(ctx('own'), 'o1', { uid: 'adm', role: 'admin' }), true);
  assert.equal(canChangeOrgRole(ctx('adm'), 'o1', { uid: 'con', role: 'member' }), false);
});
