// Person page: which other organizations are shown. Pure; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { otherSharedOrgs, personOrgContext } from '../src/lib/people.js';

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
