// PR B: project short labels and profile photo helpers. Pure functions only; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBoard, flatRows, projectCompactName } from '../src/lib/board.js';
import { SHORT_LABEL_PATTERN } from '../src/lib/model.js';
import { PHOTO_INPUT_MAX, PHOTO_OUTPUT_MAX, photoPath, photoProblem, squareCrop } from '../src/lib/photo.js';

const orgs = [{ id: 'alano', name: 'Alano Club', kind: 'org', shortLabel: 'ALNO' }];
const projects = [
  { id: 'fair', orgId: 'alano', name: 'Spring fair and bake sale', status: 'active', shortLabel: 'FAIR' },
  { id: 'meet', orgId: 'alano', name: 'Monthly meeting', status: 'active' },
];
const tasks = [
  { id: 't1', projectId: 'fair', title: 'Book tables', status: 'todo', assigneeId: null },
  { id: 't2', projectId: 'meet', title: 'Order coffee', status: 'todo', assigneeId: null },
];
const personName = () => 'Someone';

test('Tight display uses the project short label when there is one, the name otherwise', () => {
  assert.equal(projectCompactName(projects[0]), 'FAIR');
  assert.equal(projectCompactName(projects[1]), 'Monthly meeting');
  assert.equal(projectCompactName({ name: 'x', shortLabel: '' }), 'x');
  const rows = flatRows(buildBoard({ orgs, projects, tasks, personName }));
  assert.deepEqual(rows.map((r) => [r.org, r.proj, r.row.title]).sort(), [
    ['ALNO', 'FAIR', 'Book tables'],
    ['ALNO', 'Monthly meeting', 'Order coffee'],
  ]);
  assert.ok(rows.some((r) => r.proj === 'FAIR' && r.item.name === 'Spring fair and bake sale'), 'the full name stays with the row');
});

test('search finds a project by its short label, without matching unrelated projects', () => {
  const board = buildBoard({ orgs, projects, tasks, personName, query: 'fair' });
  assert.deepEqual(board.groups[0].projects.map((p) => p.project.id), ['fair']);
  const byLabelOnly = buildBoard({ orgs, projects: [{ ...projects[0], name: 'Spring event' }], tasks, personName, query: 'FAIR' });
  assert.deepEqual(byLabelOnly.groups[0].projects.map((p) => p.project.id), ['fair']);
});

test('project labels use the organization label format', () => {
  for (const ok of ['FAIR', 'q3', '0123456789']) assert.ok(SHORT_LABEL_PATTERN.test(ok), ok);
  for (const bad of ['', 'two words', '01234567890', 'dash-ed', 'é']) assert.ok(!SHORT_LABEL_PATTERN.test(bad), bad);
});

test('photo paths: one own copy and one per organization', () => {
  assert.equal(photoPath('u1'), 'avatars/users/u1/photo.jpg');
  assert.equal(photoPath('u1', 'alano'), 'avatars/orgs/alano/u1/photo.jpg');
});

test('photo choices are checked before resizing, with plain messages', () => {
  assert.equal(photoProblem(null), 'Choose a photo.');
  assert.equal(photoProblem({ type: 'image/png', size: 1000 }), '');
  assert.equal(photoProblem({ type: 'image/heic', size: 1000 }), '');
  assert.match(photoProblem({ type: 'application/pdf', size: 1000 }), /JPEG, PNG/);
  assert.match(photoProblem({ type: 'image/svg+xml', size: 1000 }), /JPEG, PNG/, 'SVG can carry scripts; not accepted');
  assert.match(photoProblem({ type: 'image/jpeg', size: PHOTO_INPUT_MAX + 1 }), /over 15 MB/);
  assert.match(photoProblem({ type: 'image/jpeg', size: 0 }), /empty/);
  assert.equal(PHOTO_OUTPUT_MAX, 300 * 1024, 'matches storage.rules');
});

test('photos are cropped to a centered square', () => {
  assert.deepEqual(squareCrop(400, 300), { sx: 50, sy: 0, side: 300 });
  assert.deepEqual(squareCrop(300, 500), { sx: 0, sy: 100, side: 300 });
  assert.deepEqual(squareCrop(256, 256), { sx: 0, sy: 0, side: 256 });
});
