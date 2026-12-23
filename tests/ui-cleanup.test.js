// Final UI cleanup: the single expansion button (state from what's on screen), People's simpler
// Expand/Collapse, and hiding the signed-in account on People. Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPAND_LABEL, allClosedDuringSearch, buildBoard, collapsedView, entryView, expandedView, openChecker, peopleExpansion,
  toggled, treeExpansion,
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

test('one button: Expand when fully collapsed, Expand all when partly open, Collapse all when fully open', () => {
  const b = board();
  assert.equal(label(b, openChecker({ view: collapsedView(b) })), 'Expand');
  assert.equal(label(b, openChecker({ view: entryView() })), 'Expand all', 'organizations open, projects closed');
  assert.equal(label(b, openChecker({ view: expandedView(b) })), 'Collapse all');
  // Expand and Expand all lead to the fully open view; Collapse all to the fully closed one.
  assert.equal(treeExpansion(b, openChecker({ view: expandedView(b) })), 'expanded');
  assert.equal(treeExpansion(b, openChecker({ view: collapsedView(b) })), 'collapsed');
});

test('the label follows each triangle, and leaves (task rows, empty projects, organizations without projects) never count', () => {
  const b = board();
  let view = expandedView(b);
  view = toggled(view, 'project', 'meet'); // close one project by hand
  assert.equal(label(b, openChecker({ view })), 'Expand all');
  view = toggled(view, 'project', 'meet'); // open it again
  assert.equal(label(b, openChecker({ view })), 'Collapse all');
  // Opening or closing the empty Fundraiser project changes nothing: it has nothing to show.
  assert.equal(label(b, openChecker({ view: toggled(view, 'project', 'fund') })), 'Collapse all');
  // From fully closed, opening one organization makes it partial.
  assert.equal(label(b, openChecker({ view: toggled(collapsedView(b), 'org', 'alano') })), 'Expand all');
  // A project that is "open" inside a closed organization isn't visible, so it counts as closed.
  const hidden = { closedOrgs: new Set(['alano', 'hoa', 'cp']), openProjects: new Set(['meet', 'pool']) };
  assert.equal(label(b, openChecker({ view: hidden })), 'Expand');
});

test('nothing to expand hides the button; filters and search change what counts', () => {
  assert.equal(treeExpansion(board({ query: 'nothing matches this' }), () => true), 'none');
  assert.equal(treeExpansion(buildBoard({ orgs: [orgs[2]], projects: [], tasks: [], personName: () => '' }), () => true), 'none');
  // Search: everything with a match starts open; closing every level during the search is fully collapsed.
  const found = board({ query: 'lifeguard' });
  const view = collapsedView(board()); // the remembered view stays closed and untouched
  assert.equal(label(found, openChecker({ view, searching: true })), 'Collapse all');
  const searchClosed = allClosedDuringSearch(found);
  assert.deepEqual([...searchClosed], ['org:hoa', 'project:pool'], 'every level, so reopening the organization shows its project closed');
  assert.equal(label(found, openChecker({ view, searching: true, searchClosed })), 'Expand');
  assert.equal(label(found, openChecker({ view, searching: true, searchClosed: new Set(['project:pool']) })), 'Expand all');
  assert.equal(view.closedOrgs.size, 3, 'search never writes the remembered view');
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
