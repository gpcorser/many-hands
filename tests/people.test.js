// Person page: which other organizations are shown. Pure; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { otherSharedOrgs, peopleByOrg, personOrgContext } from '../src/lib/people.js';
import { filterMembers } from '../src/lib/filter.js';

const orgById = new Map([
  ['alno', { id: 'alno', kind: 'org', name: 'Alano Club', shortLabel: 'ALNO' }],
  ['mleh', { id: 'mleh', kind: 'org', name: 'Michigan League for Ed', shortLabel: 'MLEHOA' }],
  ['books', { id: 'books', kind: 'org', name: 'Book Group' }],
  ['personal-me', { id: 'personal-me', kind: 'personal', name: 'Personal' }],
]);

test('only organizations both people belong to, never a personal workspace', () => {
  // person.orgIds only ever holds MY organizations that list them (the only directories I can read).
  const person = { orgIds: ['alno', 'mleh', 'books', 'personal-me', 'not-mine'] };
  const others = otherSharedOrgs(person, orgById, 'alno');
  assert.deepEqual(others.map((o) => o.id), ['books', 'mleh'], 'sorted by label; context, personal and unknown left out');
  assert.deepEqual(others.find((o) => o.id === 'mleh'), { id: 'mleh', label: 'MLEHOA', name: 'Michigan League for Ed' });
  assert.equal(others.find((o) => o.id === 'books').label, 'Book Group', 'no short label: the full name');
});

test('no other shared organizations: nothing to show', () => {
  assert.deepEqual(otherSharedOrgs({ orgIds: ['alno'] }, orgById, 'alno'), []);
  assert.deepEqual(otherSharedOrgs(undefined, orgById, 'alno'), []);
});

test('the page context: the requested org, else the current one, else the first shared by name', () => {
  const person = { orgIds: ['mleh', 'alno'] };
  assert.equal(personOrgContext(person, orgById, { requestedOrgId: 'mleh', currentOrgId: 'alno' }).id, 'mleh');
  assert.equal(personOrgContext(person, orgById, { requestedOrgId: 'books', currentOrgId: 'alno' }).id, 'alno', 'not shared: ignored');
  assert.equal(personOrgContext(person, orgById, {}).id, 'alno');
  assert.equal(personOrgContext({ orgIds: ['personal-me'] }, orgById, { requestedOrgId: 'personal-me' }), null);
});

test('People groups members under every shared organization, never under Personal', () => {
  const orgsMine = [
    { id: 'alano', name: 'Alano Club', kind: 'org', shortLabel: 'ALNO' },
    { id: 'hoa', name: 'Meadow Lake HOA', kind: 'org', shortLabel: 'MLEHOA' },
    { id: 'personal-me', name: 'Personal', kind: 'personal' },
    { id: 'club', name: 'Personal Finance Club', kind: 'org' }, // an ordinary organization named "Personal…"
  ];
  const dirs = {
    alano: [{ uid: 'me', name: 'Me Myself', orgId: 'alano', role: 'owner' }, { uid: 'sam', name: 'Sam Helper', orgId: 'alano', role: 'member' }],
    hoa: [{ uid: 'me', name: 'Me Myself', orgId: 'hoa', role: 'member' }, { uid: 'sam', name: 'Sam Helper', orgId: 'hoa', role: 'admin' }, { uid: 'lee', name: 'Lee Park', orgId: 'hoa', role: 'member' }],
    'personal-me': [{ uid: 'me', name: 'Me Myself', orgId: 'personal-me', role: 'owner' }],
    club: [{ uid: 'me', name: 'Me Myself', orgId: 'club', role: 'member' }],
  };
  const groups = peopleByOrg(orgsMine, (id) => dirs[id]);
  assert.deepEqual(groups.map((g) => g.org.id), ['alano', 'hoa', 'club'], 'Personal is never listed; a "Personal…" organization is');
  const samIn = groups.filter((g) => g.members.some((m) => m.uid === 'sam')).map((g) => g.org.id);
  assert.deepEqual(samIn, ['alano', 'hoa'], 'a person appears under each shared organization');
  assert.equal(groups.find((g) => g.org.id === 'hoa').members.find((m) => m.uid === 'sam').role, 'admin', 'with that organization\'s role');
  // Search filters inside groups and drops groups left empty.
  const found = peopleByOrg(orgsMine, (id) => dirs[id], (list) => filterMembers(list, 'lee'), { searching: true });
  assert.deepEqual(found.map((g) => [g.org.id, g.members.map((m) => m.uid)]), [['hoa', ['lee']]]);
  assert.equal(found[0].total, 3);
  // Organizations the viewer isn't in never appear: only the viewer's own list is used.
  assert.equal(peopleByOrg([], (id) => dirs[id]).length, 0);
});
