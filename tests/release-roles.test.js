// Roles, editing, comments and contextual actions release (ADR-018). Pure; synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { taskFormProblems, taskFormValues, taskSavePlan } from '../src/lib/taskForm.js';
import { buildBoard, flatRows } from '../src/lib/board.js';
import { planAction } from '../src/assistant/plan.js';
import { planViewerRename, reversePlan } from '../scripts/migration/viewer.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const task = (extra = {}) => ({
  id: 't1', orgId: 'o1', projectId: 'p1', title: 'Fix the tap', description: '', status: 'todo', priority: 'normal',
  assigneeId: null, assignedBy: null, dueDate: null, followUpDate: null, ...extra,
});

// ---------------------------------------------------------------- the Edit task form
test('the form starts from the task; legacy In progress starts as To Do', () => {
  const v = taskFormValues(task({ status: 'doing', dueDate: '2027-01-05' }));
  assert.equal(v.category, 'todo');
  assert.equal(v.dueDate, '2027-01-05');
  assert.equal(v.assigneeId, '');
  assert.equal(taskFormValues(task({ status: 'waiting', delegatedTo: 'Ace Plumbing' })).category, 'delegated');
});

test('Save with nothing changed writes nothing', () => {
  const t = task();
  const v = taskFormValues(t);
  assert.deepEqual(taskSavePlan(t, v, { ...v }, { uid: 'adm' }), { patch: {}, entries: [] });
});

test('Save writes only changed fields, with one history line per kind of change', () => {
  const t = task();
  const initial = taskFormValues(t);
  const form = { ...initial, title: '  Fix the kitchen tap ', dueDate: '2027-02-01', category: 'done', assigneeId: 'vie' };
  const { patch, entries } = taskSavePlan(t, initial, form, { uid: 'adm', nameOf: () => 'Val Viewer' });
  assert.deepEqual(patch, { title: 'Fix the kitchen tap', dueDate: '2027-02-01', status: 'done', assigneeId: 'vie', assignedBy: 'adm' });
  assert.deepEqual(entries.map((e) => e.type), ['edited', 'status', 'assigned']);
  assert.equal(entries[2].text, 'Assigned to Val Viewer');
  assert.ok(!('description' in patch) && !('priority' in patch), 'untouched fields are not written');
});

test('Delegated needs the outside name and keeps the responsible member; assigning a member is not delegation', () => {
  const t = task({ assigneeId: 'adm', assignedBy: 'adm' });
  const initial = taskFormValues(t);
  const blank = { ...initial, category: 'delegated', delegatedTo: '  ' };
  assert.deepEqual(taskFormProblems(blank), { delegatedTo: 'Enter who is doing it.' });
  const { patch } = taskSavePlan(t, initial, { ...initial, category: 'delegated', delegatedTo: 'Ace Plumbing' }, { uid: 'adm' });
  assert.deepEqual(patch, { status: 'waiting', delegatedTo: 'Ace Plumbing' });
  const assigned = taskSavePlan(t, initial, { ...initial, assigneeId: 'vie' }, { uid: 'adm' }).patch;
  assert.equal(assigned.status, undefined, 'choosing a member never changes the category');
  assert.equal(assigned.delegatedTo, undefined);
});

test('leaving Delegated for To Do clears the outside name; renaming keeps Waiting', () => {
  const t = task({ status: 'waiting', delegatedTo: 'Ace Plumbing' });
  const initial = taskFormValues(t);
  assert.deepEqual(taskSavePlan(t, initial, { ...initial, category: 'todo' }, { uid: 'a' }).patch, { status: 'todo', delegatedTo: null });
  assert.deepEqual(taskSavePlan(t, initial, { ...initial, delegatedTo: 'Bay Plumbing' }, { uid: 'a' }).patch, { status: 'waiting', delegatedTo: 'Bay Plumbing' });
});

test('a title is required; the problem is named for the field', () => {
  assert.deepEqual(taskFormProblems({ ...taskFormValues(task()), title: '   ' }), { title: 'Enter a title.' });
  assert.deepEqual(taskFormProblems(taskFormValues(task())), {});
});

// ---------------------------------------------------------------- parents stay, so creation stays at hand
test('Today and My Tasks keep empty parents only where the person can create', () => {
  const orgs = [{ id: 'o1', name: 'Garden Club', kind: 'org' }, { id: 'o2', name: 'Choir', kind: 'org' }];
  const projects = [
    { id: 'p1', orgId: 'o1', name: 'Spring', status: 'active' },
    { id: 'p2', orgId: 'o1', name: 'Old', status: 'archived' },
    { id: 'p3', orgId: 'o2', name: 'Concert', status: 'active' },
  ];
  const board = buildBoard({ orgs, projects, tasks: [], personName: () => '', includeArchived: true, onlyWithTasks: true, sort: { key: 'none' }, keepEmpty: (id) => id === 'o1' });
  assert.deepEqual(board.groups.map((g) => g.org.id), ['o1'], 'viewer-only organizations stay hidden when empty');
  assert.deepEqual(board.groups[0].projects.map((p) => p.project.id), ['p1'], 'archived projects are not kept');
  assert.deepEqual(flatRows(board), [], 'no fake task rows');
  const none = buildBoard({ orgs, projects, tasks: [], personName: () => '', onlyWithTasks: true, sort: { key: 'none' } });
  assert.equal(none.groups.length, 0, 'unchanged without keepEmpty');
});

// ---------------------------------------------------------------- the assistant follows the same roles
const ctxFor = (role) => ({
  uid: 'me',
  tasks: [task(), task({ id: 't2', assigneeId: 'other', status: 'todo' })],
  projects: [{ id: 'p1', orgId: 'o1', name: 'Spring' }],
  nameOf: () => 'Olive Other',
  can: { uid: 'me', orgRole: () => role, projectRole: () => 'manager' },
});

test('assistant: viewers (even legacy project managers) may only comment', () => {
  for (const role of ['viewer', 'member']) {
    const ctx = ctxFor(role);
    assert.equal(planAction('take_task', JSON.stringify({ task_id: 't1' }), ctx).status, 'refused');
    assert.equal(planAction('set_my_task_status', JSON.stringify({ task_id: 't2', status: 'done' }), ctx).status, 'refused');
    assert.equal(planAction('add_comment', JSON.stringify({ task_id: 't2', text: 'I have an extra faucet.' }), ctx).status, 'pending');
  }
});

test('assistant: administrators change any task in their organization, assigned or not', () => {
  const ctx = ctxFor('admin');
  assert.equal(planAction('take_task', JSON.stringify({ task_id: 't1' }), ctx).status, 'pending');
  assert.equal(planAction('set_my_task_status', JSON.stringify({ task_id: 't2', status: 'done' }), ctx).status, 'pending');
  assert.equal(planAction('set_my_task_status', JSON.stringify({ task_id: 't1', status: 'waiting' }), ctx).status, 'pending');
});

// ---------------------------------------------------------------- screens (source checks for wording and structure)
test('comments: one heading, no avatars, "Name: text" for everyone', () => {
  const src = read('src/components/Comments.jsx');
  assert.match(src, />Comments</);
  assert.doesNotMatch(src, /Updates and comments/);
  assert.doesNotMatch(src, /Avatar/);
  assert.match(src, /<strong className="comment-author">\{authorName\}<\/strong>: \{comment\.text\}/);
  assert.doesNotMatch(read('src/pages/TaskPanel.jsx'), /Updates and comments|Edit details|PersonAvatar/);
});

test('edit screens: heading, Save and Cancel, no Back button, no Edit details', () => {
  const panel = read('src/pages/TaskPanel.jsx');
  assert.match(panel, /title="Edit task" variant="panel" page bar=\{false\}/);
  assert.match(panel, /'Saving…' : 'Save'/);
  assert.match(panel, />Cancel<\/button>/);
  const entity = read('src/pages/EditEntity.jsx');
  assert.match(entity, /title="Edit project"/);
  assert.match(entity, /title="Edit organization"/);
  assert.match(entity, /bar=\{false\}/);
  for (const f of ['src/pages/ProjectDetail.jsx', 'src/pages/Org.jsx']) assert.doesNotMatch(read(f), /Project settings|Organization name and short label|Join as project manager/);
});

test('generic Add task / Add project buttons are gone; creation is contextual', () => {
  for (const f of ['src/pages/Today.jsx', 'src/pages/MyTasks.jsx', 'src/pages/Projects.jsx']) {
    const src = read(f);
    assert.doesNotMatch(src, /CreateButtons/);
    assert.match(src, /AddOrgButton/);
  }
  const tree = read('src/components/TaskTree.jsx');
  assert.match(tree, /<OrgRowActions org=\{group\.org\} \/>/);
  assert.match(tree, /<ProjectRowActions project=\{item\.project\} \/>/);
});

test('rules: three roles, editing by owners and administrators, comments by every member', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /incoming\(\)\.role in \['owner', 'admin', 'viewer', 'member'\]/);
  assert.match(rules, /allow create: if canEditIn\(incoming\(\)\.orgId\)\s+&& projectDoc/);
  assert.doesNotMatch(rules, /isProjectMember|isProjectManager/, 'project roles grant nothing');
  assert.match(rules, /match \/projects\/\{projectId\}[\s\S]*?allow delete: if false;/, 'projects are still never deleted');
  assert.match(rules, /match \/orgs\/\{orgId\}[\s\S]*?allow delete: if false;/, 'organizations are still never deleted');
});

// ---------------------------------------------------------------- the optional Member → Viewer migration
test('the migration renames only member to viewer, and only pending invitations; nobody is promoted', () => {
  const plan = planViewerRename(
    [
      { id: 'o1_a', data: { role: 'owner' } }, { id: 'o1_b', data: { role: 'admin' } },
      { id: 'o1_c', data: { role: 'member' } }, { id: 'o1_d', data: { role: 'viewer' } },
    ],
    [
      { id: 'i1', data: { orgRole: 'member', status: 'pending' } }, { id: 'i2', data: { orgRole: 'member', status: 'accepted' } },
      { id: 'i3', data: { orgRole: 'admin', status: 'pending' } },
    ],
  );
  assert.deepEqual(plan.memberships.map((w) => w.path), ['orgMembers/o1_c']);
  assert.deepEqual(plan.pendingInvites.map((w) => w.path), ['invites/i1']);
  assert.ok(plan.writes.every((w) => Object.values(w.after)[0] === 'viewer'));
  assert.deepEqual(reversePlan(plan.writes)[0], { path: 'orgMembers/o1_c', before: { role: 'viewer' }, after: { role: 'member' } });
});
