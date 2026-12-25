// Unit tests for the December 2026 release: invitations in Messages, the message composer's recipients,
// calendar ownership, the hierarchy heading and fully expanded task screens. No emulator, synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actionableInvites, inviteExpired, messagesBadgeLabel } from '../src/lib/invitations.js';
import { messageRecipients } from '../src/lib/compose.js';
import { CALENDAR_WHO, calendarWho, filterEntries, isMineEntry } from '../src/lib/calendar.js';
import { BOARD_COLUMNS, HIERARCHY_HEADING, buildBoard, initialView, openChecker, treeExpansion } from '../src/lib/board.js';

const NOW = Date.UTC(2026, 11, 25, 12);
const at = (ms) => ({ toMillis: () => ms });
const invite = (id, extra = {}) => ({
  id, orgId: 'club', orgName: 'Club', projectId: null, email: 'bea@example.test', orgRole: 'member', projectRole: null,
  invitedBy: 'ann', invitedByName: 'Ann', status: 'pending', createdAt: at(NOW - 1000), expiresAt: at(NOW + 86400000), ...extra,
});
const none = { inOrg: () => false, inProject: () => false, now: NOW };

test('pending, unexpired invitations are actionable; accepted, declined, revoked and expired ones are not', () => {
  const rows = [
    invite('ok'),
    invite('acc', { orgId: 'a', status: 'accepted' }),
    invite('dec', { orgId: 'b', status: 'declined' }),
    invite('rev', { orgId: 'c', status: 'revoked' }),
    invite('exp', { orgId: 'd', expiresAt: at(NOW - 1) }),
  ];
  assert.deepEqual(actionableInvites(rows, none).map((i) => i.id), ['ok']);
  assert.equal(inviteExpired(invite('x', { expiresAt: at(NOW) }), NOW), true, 'expiry is exclusive, like the rules');
});

test('repeated invitations to the same organization and project show once, the newest (its role is used)', () => {
  const rows = [
    invite('old', { createdAt: at(NOW - 5000), orgRole: 'member' }),
    invite('new', { createdAt: at(NOW - 10), orgRole: 'admin' }),
    invite('proj', { projectId: 'p1', projectName: 'Pool', projectRole: 'manager', createdAt: at(NOW - 20) }),
  ];
  const shown = actionableInvites(rows, none);
  assert.deepEqual(shown.map((i) => i.id), ['new', 'proj'], 'one per organization + project, newest first');
  assert.equal(shown[0].orgRole, 'admin');
});

test('an invitation that would grant nothing (already a member) is no longer actionable; a new project still is', () => {
  const rows = [invite('org'), invite('proj', { projectId: 'p1' })];
  const member = { inOrg: (id) => id === 'club', inProject: () => false, now: NOW };
  assert.deepEqual(actionableInvites(rows, member).map((i) => i.id), ['proj'], 'existing members can receive more invitations');
  const onProject = { ...member, inProject: (id) => id === 'p1' };
  assert.deepEqual(actionableInvites(rows, onProject), []);
  // Someone with no organization memberships at all sees both.
  assert.equal(actionableInvites(rows, none).length, 2);
  assert.deepEqual(actionableInvites(null, none), []);
});

test('the Messages badge label counts conversations and invitations separately', () => {
  assert.equal(messagesBadgeLabel(0, 0), 'Messages');
  assert.equal(messagesBadgeLabel(1, 0), 'Messages, 1 unread conversation');
  assert.equal(messagesBadgeLabel(0, 1), 'Messages, 1 invitation');
  assert.equal(messagesBadgeLabel(2, 3), 'Messages, 2 unread conversations, 3 invitations');
});

test('the composer offers only members who share an organization, never the signed-in account', () => {
  const personById = new Map([
    ['me', { uid: 'me', name: 'Me', orgIds: ['club'] }],
    ['zed', { uid: 'zed', name: 'Zed', orgIds: ['club'] }],
    ['amy', { uid: 'amy', name: 'Amy', orgIds: ['club', 'hoa'] }],
    ['ghost', { uid: 'ghost', name: 'Ghost', orgIds: [] }],
  ]);
  assert.deepEqual(messageRecipients(personById, 'me').map((p) => p.uid), ['amy', 'zed']);
  assert.deepEqual(messageRecipients(new Map(), 'me'), [], 'empty state when nobody is shared');
  assert.deepEqual(messageRecipients(undefined, 'me'), []);
});

test('calendar: Mine means assigned to me (as on My tasks); All is everything given; projects are never mine', () => {
  const entries = [
    { kind: 'task', item: { id: 't1', assigneeId: 'me' } },
    { kind: 'followup', item: { id: 't1', assigneeId: 'me' } },
    { kind: 'task', item: { id: 't2', assigneeId: 'bob' } },
    { kind: 'task', item: { id: 't3', assigneeId: null } },
    { kind: 'project', item: { id: 'p1', assigneeId: 'me' } },
  ];
  assert.deepEqual(filterEntries(entries, 'mine', 'me').map((e) => `${e.kind}:${e.item.id}`), ['task:t1', 'followup:t1']);
  assert.equal(filterEntries(entries, 'all', 'me').length, entries.length, 'All never adds anything');
  assert.equal(isMineEntry(entries[4], 'me'), false);
  assert.equal(isMineEntry(entries[0], ''), false);
  assert.deepEqual(Object.values(CALENDAR_WHO), ['Mine only', 'All']);
  assert.equal(calendarWho('mine'), 'mine');
  assert.equal(calendarWho('everything'), 'all');
  assert.equal(calendarWho(null), 'all');
});

test('the hierarchy column is headed "Org > Proj > Tasks" and the assignee column "Member"', () => {
  assert.equal(HIERARCHY_HEADING, 'Org > Proj > Tasks');
  assert.equal(BOARD_COLUMNS.find((c) => c.key === 'task').label, HIERARCHY_HEADING);
  assert.equal(BOARD_COLUMNS.find((c) => c.key === 'person').label, 'Member');
});

test('task screens start fully expanded, including organizations and projects that load later', () => {
  const orgs = [{ id: 'club', name: 'Club', kind: 'org' }];
  const projects = [{ id: 'p1', orgId: 'club', name: 'Pool', status: 'active' }];
  const tasks = [{ id: 't1', projectId: 'p1', title: 'Skim', status: 'todo' }];
  const view = initialView();
  const b = buildBoard({ orgs, projects, tasks, personName: () => '' });
  assert.equal(treeExpansion(b, openChecker({ view })), 'expanded');
  const later = buildBoard({
    orgs: [...orgs, { id: 'hoa', name: 'HOA', kind: 'org' }],
    projects: [...projects, { id: 'p2', orgId: 'hoa', name: 'Gate', status: 'active' }],
    tasks: [...tasks, { id: 't2', projectId: 'p2', title: 'Fix', status: 'todo' }],
    personName: () => '',
  });
  assert.equal(treeExpansion(later, openChecker({ view })), 'expanded', 'a data update never collapses anything');
});

test('the navigation says All Tasks and Members, and the sidebar has no second link named after the user', () => {
  const layout = readFileSync(new URL('../src/components/Layout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /label: 'All Tasks'/);
  assert.match(layout, /label: 'Members'/);
  assert.doesNotMatch(layout, /label: 'Projects'|label: 'People'/);
  assert.doesNotMatch(layout, /sidebar-me/);
  assert.match(layout, /label: 'Me'/);
});

test('the invite form no longer tells the inviter to send a link', () => {
  const form = readFileSync(new URL('../src/components/Invite.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(form, /Send this link yourself/);
  assert.match(form, /appear in their Messages when they sign in/);
});
