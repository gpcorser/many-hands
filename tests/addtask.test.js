// Where the global Add task may put a task (src/lib/addTask.js). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addTaskTargets, projectForOrg, targetProblem } from '../src/lib/addTask.js';

const orgs = [
  { id: 'alano', name: 'Alano Club', kind: 'org', ownerId: 'george' },
  { id: 'hoa', name: 'Meadow Lake', kind: 'org', ownerId: 'xena' },
  { id: 'fake', name: 'Personal', kind: 'org', ownerId: 'me' }, // an ordinary organization named "Personal"
  { id: 'personal-me', name: 'Personal', kind: 'personal', ownerId: 'me' },
];
const p = (id, orgId, name, status = 'active') => ({ id, orgId, name, status, role: 'manager' });
const myProjects = [
  p('meet', 'alano', 'Monthly meeting'), p('fund', 'alano', 'Fundraiser'), p('old', 'alano', 'Old picnic', 'archived'),
  p('pool', 'hoa', 'Pool opening'),
  p('personal-me-tasks', 'personal-me', 'Personal tasks'), p('errands', 'personal-me', 'Errands'),
];

test('the global Add task starts in the real Personal workspace and its default project', () => {
  const targets = addTaskTargets({ uid: 'me', orgs, myProjects });
  assert.equal(targets[0].org.id, 'personal-me');
  assert.equal(targets[0].personal, true);
  assert.equal(projectForOrg(targets[0]), 'personal-me-tasks');
  assert.deepEqual(targets[0].projects.map((x) => x.id), ['personal-me-tasks', 'errands']);
  // Not the first-listed, last-used or alphabetically first project; not the organization called "Personal".
  assert.ok(!targets.some((t) => t.org.id === 'fake'), 'an organization with no project of mine is not offered');
  assert.deepEqual(targets.map((t) => t.org.id), ['personal-me', 'alano', 'hoa']);
});

test('before Personal exists, it is still offered first, with its default project to be created', () => {
  const targets = addTaskTargets({ uid: 'new', orgs: orgs.filter((o) => o.kind === 'org'), myProjects: [p('meet', 'alano', 'Monthly meeting')] });
  assert.equal(targets[0].org.id, 'personal-new');
  assert.equal(targets[0].org.kind, 'personal');
  assert.deepEqual(targets[0].projects, [{ id: 'personal-new-tasks', orgId: 'personal-new', name: 'Personal tasks', missing: true }]);
  assert.equal(projectForOrg(targets[0]), 'personal-new-tasks');
  assert.equal(targetProblem(targets, 'personal-new', 'personal-new-tasks'), '');
});

test("another account's Personal workspace, or a fake one, is never used as mine", () => {
  const spoof = [{ id: 'personal-me', name: 'Personal', kind: 'personal', ownerId: 'someone-else' }, ...orgs.slice(0, 2)];
  const targets = addTaskTargets({ uid: 'me', orgs: spoof, myProjects: [p('x', 'personal-me', 'Planted')] });
  assert.deepEqual(targets[0].projects.map((x) => x.id), ['personal-me-tasks'], 'projects of a workspace I do not own are not offered');
});

test('choosing an organization: one project is preselected, several need an explicit choice', () => {
  const targets = addTaskTargets({ uid: 'me', orgs, myProjects });
  const hoa = targets.find((t) => t.org.id === 'hoa');
  const alano = targets.find((t) => t.org.id === 'alano');
  assert.equal(projectForOrg(hoa), 'pool');
  assert.equal(projectForOrg(alano), '', 'two active projects: nothing preselected');
  assert.deepEqual(alano.projects.map((x) => x.id), ['meet', 'fund'], 'archived projects are not offered');
  assert.match(targetProblem(targets, 'alano', ''), /Choose a project/);
});

test('a project left over from the previous organization can never be saved', () => {
  const targets = addTaskTargets({ uid: 'me', orgs, myProjects });
  assert.match(targetProblem(targets, 'alano', 'personal-me-tasks'), /Choose a project/);
  assert.match(targetProblem(targets, 'hoa', 'meet'), /Choose a project/);
  assert.match(targetProblem(targets, 'fake', 'meet'), /Choose an organization/);
  assert.equal(targetProblem(targets, 'alano', 'meet'), '');
});

test('only projects the account holds a place on are offered', () => {
  const seenOnly = [{ ...p('board', 'alano', 'Board'), role: null }];
  const targets = addTaskTargets({ uid: 'me', orgs, myProjects: seenOnly.filter((x) => x.role) });
  assert.deepEqual(targets.map((t) => t.org.id), ['personal-me']);
});
