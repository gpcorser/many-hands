// Moving a project between organizations: who may, where to, and the preview (src/lib/transfer.js).
// The Firestore side (rules, consistency, retries) is in transfer.rules.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canMoveProject, chunk, moveBlocked, moveDestinations, movePlan } from '../src/lib/transfer.js';

const orgs = [
  { id: 'alano', name: 'Alano Club', kind: 'org' },
  { id: 'hoa', name: 'Maple HOA', kind: 'org' },
  { id: 'gala', name: 'Spring Gala', kind: 'org' },
  { id: 'personal-u1', name: 'Personal', kind: 'personal', ownerId: 'u1' },
  { id: 'personal-u2', name: 'Personal', kind: 'personal', ownerId: 'u2' },
  { id: 'fake', name: 'Personal', kind: 'org' }, // an ordinary organization that happens to be called Personal
];
const roles = (map) => (orgId) => map[orgId] || null;
const meet = { id: 'meet', name: 'Monthly meeting', orgId: 'alano' };

test('destinations: owner/admin of both organizations, plus my own Personal workspace', () => {
  const orgRole = roles({ alano: 'owner', hoa: 'admin', gala: 'member', 'personal-u1': 'owner', 'personal-u2': 'owner', fake: 'admin' });
  const ids = moveDestinations({ uid: 'u1', orgs, project: meet, orgRole }).map((o) => o.id);
  assert.deepEqual(ids, ['hoa', 'personal-u1', 'fake']);
  assert.ok(!ids.includes('personal-u2'), 'never another account’s Personal workspace');
  assert.ok(!ids.includes('gala'), 'not where I am only a member');
  assert.ok(!ids.includes('alano'), 'not the current organization');
});

test('destinations: my Personal workspace is offered even before it exists', () => {
  const orgRole = roles({ alano: 'owner', hoa: 'owner' });
  const list = moveDestinations({ uid: 'u3', orgs: orgs.filter((o) => o.kind === 'org'), project: meet, orgRole });
  assert.deepEqual(list.map((o) => [o.id, Boolean(o.isNew)]), [['hoa', false], ['personal-u3', true]]);
  assert.equal(list[1].ownerId, 'u3');
});

test('destinations: a project manager alone, or a source member, can’t move anything', () => {
  const orgRole = roles({ alano: 'member', hoa: 'owner', 'personal-u1': 'owner' });
  assert.deepEqual(moveDestinations({ uid: 'u1', orgs, project: meet, orgRole }), []);
  assert.equal(canMoveProject({ uid: 'u1', orgs, project: meet, orgRole }), false);
});

test('destinations: the default Personal project stays put; other Personal projects can move out', () => {
  const orgRole = roles({ 'personal-u1': 'owner', alano: 'owner' });
  const tasksList = { id: 'personal-u1-tasks', name: 'Personal tasks', orgId: 'personal-u1' };
  assert.deepEqual(moveDestinations({ uid: 'u1', orgs, project: tasksList, orgRole }), []);
  const garden = { id: 'garden', name: 'Garden', orgId: 'personal-u1' };
  assert.deepEqual(moveDestinations({ uid: 'u1', orgs, project: garden, orgRole }).map((o) => o.id), ['alano']);
});

const card = (uid, name) => ({ uid, name });
const NAMES = { a: 'Ann', b: 'Ben', c: 'Cal', d: 'Dee', x: 'Xena' };
const basePlan = (overrides = {}) => movePlan({
  project: meet,
  from: orgs[0],
  to: orgs[1],
  fromMembers: [card('a', 'Ann'), card('b', 'Ben'), card('c', 'Cal')],
  toMembers: [card('b', 'Ben'), card('x', 'Xena')],
  roster: [{ uid: 'b', role: 'manager' }, { uid: 'c', role: 'member' }],
  tasks: [{ id: 't1', assigneeId: 'c' }, { id: 't2', assigneeId: 'c' }, { id: 't3', assigneeId: 'b' }, { id: 't4', assigneeId: null }],
  counts: { comments: 5, history: 9, invites: 1 },
  nameOf: (uid) => NAMES[uid] || uid,
  ...overrides,
});

test('preview: counts, who gains and loses access, and who is outside the destination', () => {
  const plan = basePlan();
  assert.equal(plan.projectName, 'Monthly meeting');
  assert.equal(plan.source, 'Alano Club');
  assert.equal(plan.destination, 'Maple HOA');
  assert.equal(plan.intoPersonal, false);
  assert.deepEqual(plan.counts, { tasks: 4, comments: 5, history: 9, memberships: 2, invites: 1 });
  assert.deepEqual(plan.gain, ['Xena']);
  assert.deepEqual(plan.lose, ['Ann', 'Cal']);
  assert.deepEqual(plan.membersOutside.map((m) => m.name), ['Cal']);
  assert.deepEqual(plan.assigneesOutside, [{ uid: 'c', name: 'Cal', count: 2 }]);
  assert.equal(plan.tasksToUnassign, 2);
  assert.deepEqual(plan.needs, { removeMembers: true, unassign: true });
});

test('preview: moving into my own Personal workspace leaves everyone else outside', () => {
  const plan = basePlan({ to: orgs[3], toMembers: [card('b', 'Ben')] });
  assert.equal(plan.intoPersonal, true);
  assert.deepEqual(plan.gain, []);
  assert.deepEqual(plan.membersOutside.map((m) => m.uid), ['c']);
});

test('explicit choices are required for every incompatible member and assignee', () => {
  const plan = basePlan();
  assert.match(moveBlocked(plan), /removing the project members/);
  assert.match(moveBlocked(plan, { removeMembers: true }), /unassigning/);
  assert.equal(moveBlocked(plan, { removeMembers: true, unassign: true }), '');
  const clean = basePlan({ roster: [{ uid: 'b', role: 'manager' }], tasks: [{ id: 't1', assigneeId: 'b' }] });
  assert.deepEqual(clean.needs, { removeMembers: false, unassign: false });
  assert.equal(moveBlocked(clean), '');
});

test('chunk splits writes into batches', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 200), []);
});
