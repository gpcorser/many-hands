// Today and My tasks list only rows with a matching task; Tight has no Mark done; Members has + Member beside
// each organization. Pure, plus source checks; synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { focusedBoard, initialView, openChecker, toggled } from '../src/lib/board.js';
import { myTasksFor, todayFor } from '../src/lib/today.js';
import { peopleByOrg } from '../src/lib/people.js';
import { canInvite } from '../src/lib/permissions.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = new Date(2027, 0, 10, 12); // 2027-01-10, local time
const TODAY = '2027-01-10';

const orgs = [
  { id: 'o1', name: 'Garden Club', kind: 'org' },
  { id: 'o2', name: 'Choir', kind: 'org' },
  { id: 'o3', name: 'Book Group', kind: 'org' },
  { id: 'personal-me', name: 'Personal', kind: 'personal' },
];
const projects = [
  { id: 'p1', orgId: 'o1', name: 'Spring', status: 'active' },
  { id: 'p2', orgId: 'o1', name: 'Fair', status: 'active' }, // no tasks at all
  { id: 'p3', orgId: 'o2', name: 'Concert', status: 'active' },
  { id: 'p4', orgId: 'o3', name: 'Reading', status: 'active' }, // only someone else's work
  { id: 'personal-me-tasks', orgId: 'personal-me', name: 'Personal tasks', status: 'active' },
];
const t = (id, extra) => ({
  id, projectId: 'p1', orgId: 'o1', title: id, status: 'todo', priority: 'normal', assigneeId: 'me', assignedBy: null,
  createdBy: 'me', dueDate: null, followUpDate: null, ...extra,
});
const base = () => [
  t('due-today', { dueDate: TODAY }),
  t('no-date'),
  t('waiting-today', { projectId: 'p3', orgId: 'o2', status: 'waiting', dueDate: TODAY }),
  t('theirs', { projectId: 'p4', orgId: 'o3', assigneeId: 'other', createdBy: 'other', dueDate: TODAY }),
  t('done-today', { status: 'done', dueDate: TODAY }),
];

const shape = (board) => board.groups.map((g) => [g.org.id, g.projects.map((p) => [p.project.id, p.tasks.map((r) => r.task.id)])]);
const today = (tasks, category = 'todo', includeDone = false) =>
  focusedBoard({ orgs, projects, tasks: todayFor(tasks, 'me', { now: NOW, category, includeDone }).map((i) => i.task), personName: () => '' });
const mine = (tasks, category = 'todo', includeDone = false) =>
  focusedBoard({ orgs, projects, tasks: myTasksFor(tasks, 'me', { category, includeDone }), personName: () => '' });

test('Today: only organizations and projects that hold a matching task, in their hierarchy', () => {
  assert.deepEqual(shape(today(base())), [['o1', [['p1', ['due-today']]]]],
    'no empty Fair project, no Choir (its task is Waiting), no Book Group (not my task), no Personal');
  assert.deepEqual(shape(today(base(), 'waiting')), [['o2', [['p3', ['waiting-today']]]]]);
  assert.deepEqual(shape(today(base(), 'delegated')), [], 'nothing matches: no rows at all');
});

test('Today recalculates on assignment, date, category and Include done changes', () => {
  const tasks = base();
  const reassigned = tasks.map((x) => (x.id === 'due-today' ? { ...x, assigneeId: 'other' } : x));
  assert.deepEqual(shape(today(reassigned)), [], 'reassigned away: Garden Club disappears');
  const moved = tasks.map((x) => (x.id === 'due-today' ? { ...x, dueDate: '2027-01-11' } : x));
  assert.deepEqual(shape(today(moved)), [], 'due tomorrow: not on Today');
  const recategorized = tasks.map((x) => (x.id === 'waiting-today' ? { ...x, status: 'todo' } : x));
  assert.deepEqual(shape(today(recategorized)).map(([o]) => o), ['o2', 'o1'], 'back to To Do: Choir appears (organizations by name)');
  assert.deepEqual(shape(today(tasks, 'todo', true)), [['o1', [['p1', ['due-today', 'done-today']]]]], 'Include done adds the finished task');
  const assignedToMe = tasks.map((x) => (x.id === 'theirs' ? { ...x, assigneeId: 'me' } : x));
  assert.deepEqual(shape(today(assignedToMe)).map(([o]) => o), ['o3', 'o1'], 'assigned to me: Book Group appears');
});

test('Today keeps its date rules: overdue and follow-ups are unchanged by the cleanup', () => {
  const tasks = [
    t('overdue', { dueDate: '2027-01-02' }),
    t('follow', { projectId: 'p3', orgId: 'o2', assigneeId: 'other', assignedBy: 'me', followUpDate: TODAY }),
    t('later', { dueDate: '2027-02-01' }),
  ];
  const items = todayFor(tasks, 'me', { now: NOW, category: 'todo' });
  assert.deepEqual(items.map((i) => [i.task.id, i.reasons]), [['overdue', ['overdue']], ['follow', ['followup']]]);
  assert.deepEqual(shape(today(tasks)), [['o2', [['p3', ['follow']]]], ['o1', [['p1', ['overdue']]]]]);
});

test('My tasks: only my matching tasks, and only their projects and organizations', () => {
  assert.deepEqual(shape(mine(base())), [['o1', [['p1', ['due-today', 'no-date']]]]], 'no Fair, no Book Group (their task), no Choir (Waiting)');
  assert.deepEqual(shape(mine(base(), 'waiting')), [['o2', [['p3', ['waiting-today']]]]]);
  assert.deepEqual(shape(mine(base(), 'done')), [['o1', [['p1', ['done-today']]]]]);
  assert.deepEqual(shape(mine(base(), 'todo', true)), [['o1', [['p1', ['due-today', 'no-date', 'done-today']]]]]);
  const handedOff = base().map((x) => (x.projectId === 'p1' ? { ...x, assigneeId: 'other' } : x));
  assert.deepEqual(shape(mine(handedOff)), [], 'all handed off: nothing listed');
  for (const board of [mine(base()), today(base())]) {
    for (const g of board.groups) for (const p of g.projects) {
      assert.equal(p.project.orgId, g.org.id, 'each project sits under its own organization');
      for (const r of p.tasks) assert.equal(r.task.projectId, p.project.id, 'each task sits under its own project');
    }
  }
});

test('every My tasks tab lists only tasks assigned to me, never ones I created or gave someone else', () => {
  const tasks = [
    t('mine-todo'), t('mine-waiting', { status: 'waiting' }), t('mine-delegated', { status: 'waiting', delegatedTo: 'Ace Plumbing' }),
    t('mine-done', { status: 'done' }),
    t('gave-todo', { assigneeId: 'sam', assignedBy: 'me' }),
    t('gave-waiting', { projectId: 'p3', orgId: 'o2', assigneeId: 'sam', assignedBy: 'me', status: 'waiting' }),
    t('gave-delegated', { projectId: 'p3', orgId: 'o2', assigneeId: 'sam', assignedBy: 'me', status: 'waiting', delegatedTo: 'Ace' }),
    t('gave-done', { assigneeId: 'sam', assignedBy: 'me', status: 'done' }),
    t('created-unassigned-waiting', { projectId: 'p3', orgId: 'o2', assigneeId: null, status: 'waiting' }),
    t('created-for-lee-delegated', { projectId: 'p3', orgId: 'o2', assigneeId: 'lee', status: 'waiting', delegatedTo: 'Bee' }),
  ];
  const tab = (category, includeDone = false) => myTasksFor(tasks, 'me', { category, includeDone }).map((x) => x.id);
  assert.deepEqual(tab('todo'), ['mine-todo']);
  assert.deepEqual(tab('todo', true), ['mine-todo', 'mine-done']);
  assert.deepEqual(tab('waiting'), ['mine-waiting']);
  assert.deepEqual(tab('delegated'), ['mine-delegated']);
  assert.deepEqual(tab('done'), ['mine-done']);
  for (const category of ['todo', 'waiting', 'delegated', 'done']) {
    assert.ok(myTasksFor(tasks, 'me', { category, includeDone: true }).every((x) => x.assigneeId === 'me'), category);
  }
  // So the Choir rows (only follow-ups of mine there) never appear on My tasks.
  assert.deepEqual(shape(mine(tasks, 'waiting')), [['o1', [['p1', ['mine-waiting']]]]]);
  assert.deepEqual(shape(mine(tasks, 'delegated')), [['o1', [['p1', ['mine-delegated']]]]]);
});

test('expansion choices survive a recalculation for rows that stay visible', () => {
  let view = toggled(initialView(), 'project', 'p1');
  view = toggled(view, 'org', 'o2');
  const before = today(base().map((x) => (x.id === 'waiting-today' ? { ...x, status: 'todo' } : x)));
  const after = today(base().map((x) => (x.id === 'waiting-today' ? { ...x, status: 'todo' } : x)).concat(t('new', { dueDate: TODAY })));
  const isOpen = openChecker({ view });
  assert.deepEqual(shape(before).map(([o]) => o), shape(after).map(([o]) => o));
  assert.equal(isOpen('project', 'p1'), false, 'still collapsed');
  assert.equal(isOpen('org', 'o2'), false, 'still collapsed');
  assert.equal(isOpen('org', 'o1'), true, 'still open');
});

test('both displays build the same tree; Tight only drops Mark done', () => {
  for (const page of ['src/pages/Today.jsx', 'src/pages/MyTasks.jsx']) {
    const src = read(page);
    assert.match(src, /focusedBoard\(/, `${page} uses the shared focused board`);
    assert.doesNotMatch(src, /keepEmpty|FlatBoard/, `${page} keeps no empty rows and has no separate Tight board`);
    assert.doesNotMatch(src, /tight \?\s*<Tree|tight && <Tree/, `${page} renders the same tree in both displays`);
  }
  assert.match(read('src/pages/Today.jsx'), /action=\{!tight && row\.task\.assigneeId === uid/);
  assert.match(read('src/pages/MyTasks.jsx'), /return tight \? null : <DoneButton task=\{task\} \/>/);
  assert.doesNotMatch(read('src/lib/board.js'), /keepEmpty/);
});

// ---------------------------------------------------------------- Members: + Member per organization
const can = { uid: 'me', orgRole: (id) => ({ o1: 'owner', o2: 'admin', o3: 'viewer' }[id] || null), projectRole: () => null };
const directory = (id) => ({
  o1: [{ uid: 'me', name: 'Me', role: 'owner' }],
  o2: [{ uid: 'me', name: 'Me', role: 'admin' }, { uid: 'ann', name: 'Ann Alto', role: 'viewer' }],
  o3: [{ uid: 'me', name: 'Me', role: 'viewer' }],
}[id] || []);

test('Members keeps organizations where I may invite, even empty or with no search match', () => {
  const keep = (org) => canInvite(can, org);
  const groups = peopleByOrg(orgs, directory, undefined, { excludeUid: 'me', keep });
  assert.deepEqual(groups.map((g) => g.org.id), ['o2', 'o1'], 'Garden Club (only me, owner) kept; Book Group (viewer) and Personal not');
  const search = (list) => list.filter((m) => m.name.includes('Zed'));
  assert.deepEqual(peopleByOrg(orgs, directory, search, { excludeUid: 'me', searching: true, keep }).map((g) => g.org.id), ['o2', 'o1'],
    'no search match: the organizations where I may invite stay, so + Member is still there');
  assert.deepEqual(peopleByOrg(orgs, directory, search, { excludeUid: 'me', searching: true }).map((g) => g.org.id), [], 'without keep: unchanged');
  assert.equal(canInvite(can, orgs[2]), false, 'a viewer gets no + Member');
  assert.equal(canInvite(can, orgs[3]), false, 'never into a Personal workspace');
});

test('Members: no global add button; + Member opens the form for that organization only', () => {
  const people = read('src/pages/People.jsx');
  assert.doesNotMatch(people, /InvitePanel|aria-label="Invite member"/, 'the top plus button is gone');
  assert.match(people, /<AddMemberHere org=\{org\} \/>/);
  assert.doesNotMatch(people, /flat-people|role="table"/, 'Tight uses the same tree');
  const invite = read('src/components/Invite.jsx');
  const here = invite.slice(invite.indexOf('export function AddMemberHere'));
  assert.match(here, /if \(!canInvite\(can, org\)\) return null;/);
  assert.match(here, /<InviteForm org=\{org\}/, 'the same form, that organization fixed');
  assert.doesNotMatch(here, /<select/, 'no organization picker');
});
