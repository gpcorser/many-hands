// Final UI cleanup: the single expansion button (state from what's on screen), People's simpler
// Expand/Collapse, and hiding the signed-in account on People. Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPAND_ACTION, EXPAND_LABEL, allClosedDuringSearch, buildBoard, collapsedView, entryView, expandedView, firstLevelView, initialView, openChecker,
  peopleExpansion, searchClosedFor, toggled, treeExpansion, viewFor,
} from '../src/lib/board.js';
import { filterMembers } from '../src/lib/filter.js';
import { peopleByOrg } from '../src/lib/people.js';

const orgs = [
  { id: 'alano', name: 'Alano Club', kind: 'org', shortLabel: 'ALNO' },
  { id: 'hoa', name: 'Meadow Lake', kind: 'org' },
  { id: 'cp', name: 'Corser Partners', kind: 'org' }, // no projects: a leaf
];
const projects = [
  { id: 'meet', orgId: 'alano', name: 'Monthly meeting', status: 'active' },
  { id: 'fund', orgId: 'alano', name: 'Fundraiser', status: 'active' }, // no tasks: a leaf
  { id: 'pool', orgId: 'hoa', name: 'Pool opening', status: 'active' },
];
const tasks = [
  { id: 't1', projectId: 'meet', title: 'Book the hall', status: 'todo', assigneeId: null },
  { id: 't2', projectId: 'pool', title: 'Hire a lifeguard', status: 'todo', assigneeId: null },
];
const board = (extra = {}) => buildBoard({ orgs, projects, tasks, personName: () => 'Someone', ...extra });
const label = (b, isOpen) => EXPAND_LABEL[treeExpansion(b, isOpen)] ?? null;

test('one button, three steps: Expand One Level, Expand All, Collapse All, then back', () => {
  const b = board();
  assert.equal(label(b, openChecker({ view: collapsedView() })), 'Expand One Level', 'organization rows only');
  assert.equal(label(b, openChecker({ view: firstLevelView() })), 'Expand All', 'organizations open, projects closed');
  assert.equal(label(b, openChecker({ view: expandedView(b) })), 'Collapse All');
  // Each step's action leads to the next state, and the cycle returns to the start.
  let view = collapsedView();
  const steps = [];
  for (let i = 0; i < 4; i += 1) {
    const state = treeExpansion(b, openChecker({ view }));
    steps.push(EXPAND_LABEL[state]);
    view = viewFor(EXPAND_ACTION[state], b);
  }
  assert.deepEqual(steps, ['Expand One Level', 'Expand All', 'Collapse All', 'Expand One Level']);
  assert.equal(entryView, firstLevelView, 'the old entry view is the first level');
});

test('the label follows each triangle, and leaves (task rows, empty projects, organizations without projects) never count', () => {
  const b = board();
  let view = expandedView(b);
  view = toggled(view, 'project', 'meet'); // close one project by hand
  assert.equal(label(b, openChecker({ view })), 'Expand All');
  view = toggled(view, 'project', 'meet'); // open it again
  assert.equal(label(b, openChecker({ view })), 'Collapse All');
  // Opening or closing the empty Fundraiser project changes nothing: it has nothing to show.
  assert.equal(label(b, openChecker({ view: toggled(view, 'project', 'fund') })), 'Collapse All');
  // From fully closed, opening one of two organizations by hand: still one level to go for the other.
  const oneOrg = toggled(collapsedView(), 'org', 'alano');
  assert.equal(label(b, openChecker({ view: oneOrg })), 'Expand One Level');
  // ...and opening the other one too completes the first level.
  assert.equal(label(b, openChecker({ view: toggled(oneOrg, 'org', 'hoa') })), 'Expand All');
  // Any project opened by hand means part of the next level is open: Expand All.
  assert.equal(label(b, openChecker({ view: toggled(oneOrg, 'project', 'meet') })), 'Expand All');
  // Closing every organization by hand from the first level is fully collapsed again.
  let closing = firstLevelView();
  for (const id of ['alano', 'hoa', 'cp']) closing = toggled(closing, 'org', id);
  assert.equal(label(b, openChecker({ view: closing })), 'Expand One Level');
  // A project that is "open" inside a closed organization isn't visible, so it counts as closed.
  const hidden = { closedOrgs: new Set(['alano', 'hoa', 'cp']), openProjects: new Set(['meet', 'pool']) };
  assert.equal(label(b, openChecker({ view: hidden })), 'Expand One Level');
});

test('fully collapsed stays collapsed when data arrives later; the first level keeps new organizations open', () => {
  const later = buildBoard({ orgs: [...orgs, { id: 'late', name: 'Late Org', kind: 'org' }], projects: [...projects, { id: 'lp', orgId: 'late', name: 'Late project', status: 'active' }],
    tasks: [...tasks, { id: 't3', projectId: 'lp', title: 'Late task', status: 'todo' }], personName: () => 'Someone' });
  assert.equal(label(later, openChecker({ view: collapsedView() })), 'Expand One Level', 'the new organization starts closed too');
  assert.equal(label(later, openChecker({ view: firstLevelView() })), 'Expand All', 'and open at the first level');
  // Expanded stays expanded: an organization or project that loads later opens too.
  assert.equal(label(later, openChecker({ view: expandedView(board()) })), 'Collapse All');
});

test('every task screen starts fully expanded; the button first says Collapse All and the cycle is kept', () => {
  const b = board();
  assert.equal(label(b, openChecker({ view: initialView() })), 'Collapse All');
  let view = initialView();
  const steps = [];
  for (let i = 0; i < 4; i += 1) {
    const state = treeExpansion(b, openChecker({ view }));
    steps.push(EXPAND_LABEL[state]);
    view = viewFor(EXPAND_ACTION[state], b);
  }
  assert.deepEqual(steps, ['Collapse All', 'Expand One Level', 'Expand All', 'Collapse All']);
  // A project closed by hand from the initial view: the label says what is left, and reopening restores it.
  const closedOne = toggled(initialView(), 'project', 'meet');
  assert.equal(label(b, openChecker({ view: closedOne })), 'Expand All');
  assert.equal(openChecker({ view: closedOne })('project', 'pool'), true, 'other projects stay open');
  assert.equal(label(b, openChecker({ view: toggled(closedOne, 'project', 'meet') })), 'Collapse All');
});

test('nothing to expand hides the button; filters and search change what counts', () => {
  assert.equal(treeExpansion(board({ query: 'nothing matches this' }), () => true), 'none');
  assert.equal(treeExpansion(buildBoard({ orgs: [orgs[2]], projects: [], tasks: [], personName: () => '' }), () => true), 'none');
  // Search: everything with a match starts open; the same three steps work on the search's own state.
  const found = board({ query: 'lifeguard' });
  const view = collapsedView(); // the remembered view stays closed and untouched
  assert.equal(label(found, openChecker({ view, searching: true })), 'Collapse All');
  const searchClosed = searchClosedFor('collapse', found);
  assert.deepEqual([...searchClosed], ['org:hoa', 'project:pool'], 'every level, so reopening the organization shows its project closed');
  assert.deepEqual([...allClosedDuringSearch(found)], [...searchClosed]);
  assert.equal(label(found, openChecker({ view, searching: true, searchClosed })), 'Expand One Level');
  const first = searchClosedFor('first', found);
  assert.equal(label(found, openChecker({ view, searching: true, searchClosed: first })), 'Expand All');
  assert.equal(label(found, openChecker({ view, searching: true, searchClosed: searchClosedFor('all', found) })), 'Collapse All');
  assert.equal(view.openOrgs.size + view.openProjects.size, 0, 'search never writes the remembered view');
});

test('People: Collapse only when every group is open; any closed group (or all) means Expand', () => {
  const ids = ['alano', 'hoa'];
  assert.equal(peopleExpansion(ids, () => true), 'Collapse');
  assert.equal(peopleExpansion(ids, (id) => id === 'alano'), 'Expand');
  assert.equal(peopleExpansion(ids, () => false), 'Expand');
  assert.equal(peopleExpansion([], () => true), null, 'no groups, no button');
});

test('People hides the signed-in account by id: counts and search use the others; groups of only me disappear', () => {
  const mine = [
    { id: 'alano', name: 'Alano Club', kind: 'org' },
    { id: 'solo', name: 'Solo Society', kind: 'org' },
    { id: 'personal-me', name: 'Personal', kind: 'personal' },
  ];
  const dirs = {
    // Same name as me on purpose: only the account id decides.
    alano: [{ uid: 'me', name: 'Sam Helper', role: 'owner' }, { uid: 'sam', name: 'Sam Helper', role: 'member' }, { uid: 'lee', name: 'Lee Park', role: 'member' }],
    solo: [{ uid: 'me', name: 'Me Myself', role: 'owner' }],
    'personal-me': [{ uid: 'me', name: 'Me Myself', role: 'owner' }],
  };
  const groups = peopleByOrg(mine, (id) => dirs[id], undefined, { excludeUid: 'me' });
  assert.deepEqual(groups.map((g) => [g.org.id, g.total, g.members.map((m) => m.uid)]), [['alano', 2, ['sam', 'lee']]]);
  const found = peopleByOrg(mine, (id) => dirs[id], (list) => filterMembers(list, 'sam'), { searching: true, excludeUid: 'me' });
  assert.deepEqual(found.map((g) => [g.org.id, g.total, g.members.map((m) => m.uid)]), [['alano', 2, ['sam']]]);
  // Another account on the same device sees its own filter at once.
  const asSam = peopleByOrg(mine, (id) => dirs[id], undefined, { excludeUid: 'sam' });
  assert.deepEqual(asSam.map((g) => [g.org.id, g.members.map((m) => m.uid)]), [['alano', ['me', 'lee']], ['solo', ['me']]]);
  // Without excludeUid nothing changes (the default for every other caller).
  assert.equal(peopleByOrg(mine, (id) => dirs[id]).find((g) => g.org.id === 'alano').total, 3);
  // Nobody else anywhere: no groups at all ("No other members" on screen).
  assert.equal(peopleByOrg([mine[1]], (id) => dirs[id], undefined, { excludeUid: 'me' }).length, 0);
});
