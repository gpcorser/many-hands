// Bulk task creation (src/services/tasks.js createTask + firestore.rules), against the Firestore emulator.
// Investigates an intermittent "You don't have permission to do that" while an agent account created
// 84 weekly tasks across six projects (cause unconfirmed; see docs/development-journal.md). Also checks that
// src/lib/taskInput.js agrees with the rules for creates and partial edits. Every name and email is synthetic.
// Run with: npm run test:rules
//
// Cast:
//   radar   admin of the organization "uni", MANAGER of six course projects (as in the report)
//   george  member of "uni", contributor on each project (the assignee)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collection, deleteDoc, disableNetwork, doc, enableNetwork, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import * as tasks from '../src/services/tasks.js';
import { describeError, friendlyError } from '../src/lib/errors.js';
import { taskProblems } from '../src/lib/taskInput.js';
import { orgMemberId, projectMemberId } from '../src/lib/model.js';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));
const email = (uid) => `${uid}@example.com`;
const card = (uid) => ({ name: uid, email: email(uid), phone: '(555) 555-0100' });
const asUser = (uid) => env.authenticatedContext(uid, { email: email(uid), email_verified: true }).firestore();
const PROJECTS = ['cs-233', 'cs-403', 'cs-451', 'cs-461', 'csis-503', 'csis-566'];
const WEEKS = 14;

async function seed() {
  const docs = [
    ['orgs/uni', { name: 'Synthetic University', kind: 'org', ownerId: 'owner', createdAt: when }],
    [`orgMembers/${orgMemberId('uni', 'radar')}`, { orgId: 'uni', uid: 'radar', role: 'admin', ...card('radar'), addedBy: 'owner', createdAt: when, viaInvite: null }],
    [`orgMembers/${orgMemberId('uni', 'george')}`, { orgId: 'uni', uid: 'george', role: 'member', ...card('george'), addedBy: 'owner', createdAt: when, viaInvite: null }],
  ];
  for (const p of PROJECTS) {
    docs.push([`projects/${p}`, { orgId: 'uni', name: p.toUpperCase(), description: '', status: 'active', createdBy: 'radar', createdAt: when, updatedAt: when, dueDate: null }]);
    docs.push([`projectMembers/${projectMemberId(p, 'radar')}`, { projectId: p, orgId: 'uni', uid: 'radar', role: 'manager', addedBy: 'radar', createdAt: when, viaInvite: null }]);
    docs.push([`projectMembers/${projectMemberId(p, 'george')}`, { projectId: p, orgId: 'uni', uid: 'george', role: 'contributor', addedBy: 'radar', createdAt: when, viaInvite: null }]);
  }
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, data] of docs) await setDoc(doc(ctx.firestore(), path), data);
  });
}
async function count(name, projectId) {
  let n = 0;
  await env.withSecurityRulesDisabled(async (ctx) => {
    n = (await getDocs(query(collection(ctx.firestore(), name), where('projectId', '==', projectId)))).size;
  });
  return n;
}
const day = (week) => new Date(Date.UTC(2027, 0, 11 + 7 * (week - 1))).toISOString().slice(0, 10);
const weekly = (projectId, week, extra = {}) => ({
  orgId: 'uni', projectId, title: `${projectId.toUpperCase()} week ${week} prep`, description: 'Prepare slides and the lab.',
  dueDate: day(week), assigneeId: 'george', ...extra,
});
// Creates one project's weeks in order and stops at the first failure, as a batch script would.
async function runProject(db, projectId, extra = {}) {
  for (let week = 1; week <= WEEKS; week += 1) {
    try { await tasks.createTask(db, 'radar', weekly(projectId, week, extra)); } catch (e) { return { projectId, failedAt: week, code: e.code }; }
  }
  return { projectId, failedAt: null };
}

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());
beforeEach(async () => { await env.clearFirestore(); await seed(); });

test('sequential: 6 projects × 14 weekly tasks assigned to another member all succeed, each with its history entry', async () => {
  const db = asUser('radar');
  for (const p of PROJECTS) assert.deepEqual(await runProject(db, p), { projectId: p, failedAt: null });
  for (const p of PROJECTS) {
    assert.equal(await count('tasks', p), WEEKS);
    assert.equal(await count('activity', p), WEEKS);
  }
});

test('concurrent: the six projects at once (each in week order) all succeed', async () => {
  const db = asUser('radar');
  const results = await Promise.all(PROJECTS.map((p) => runProject(db, p)));
  assert.deepEqual(results.filter((r) => r.failedAt), []);
  for (const p of PROJECTS) assert.equal(await count('tasks', p), WEEKS);
});

test('fully concurrent: all 84 creates in flight together all succeed', async () => {
  const db = asUser('radar');
  const all = PROJECTS.flatMap((p) => Array.from({ length: WEEKS }, (_, i) => tasks.createTask(db, 'radar', weekly(p, i + 1))));
  const settled = await Promise.allSettled(all);
  assert.deepEqual(settled.filter((s) => s.status === 'rejected').map((s) => s.reason?.code), []);
  for (const p of PROJECTS) assert.equal(await count('tasks', p), WEEKS);
});

// What the rules refuse is decided by the task's own content. The rules report a refusal as permission-denied
// ("You don't have permission to do that."), which hid the real reason. createTask now names the problem
// (app/invalid-task) before writing; the rules still refuse the same content if a client skips that check.
for (const [what, extra, field] of [
  ['a title over 120 characters', { title: `CS-233 week 8 prep: ${'midterm review, '.repeat(7)}` }, 'title'],
  ['a description over 2000 characters', { description: 'x'.repeat(2001) }, 'description'],
  ['a due date not written YYYY-MM-DD', { dueDate: '2027-3-1' }, 'dueDate'],
  ['a priority outside low/normal/high', { priority: 'medium' }, 'priority'],
  ['a status outside the four statuses', { status: 'blocked' }, 'status'],
]) {
  test(`content: ${what} fails as app/invalid-task naming ${field}, and the rules refuse it as permission-denied`, async () => {
    const db = asUser('radar');
    const err = await tasks.createTask(db, 'radar', weekly('cs-233', 8, extra)).then(() => null, (e) => e);
    assert.equal(err?.code, 'app/invalid-task');
    assert.deepEqual(err.problems.map((p) => p.field), [field]);
    assert.notEqual(friendlyError(err), "You don't have permission to do that.");
    assert.equal(describeError(err).kind, 'invalid');
    assert.equal(await count('tasks', 'cs-233'), 0, 'nothing written');
    // A client that bypasses the service still can't store it.
    const raw = await rawCreate(db, stored(weekly('cs-233', 8, extra))).then(() => null, (e) => e);
    assert.equal(raw?.code, 'permission-denied');
    assert.equal(describeError(raw).kind, 'permission');
  });
}

// State that changes during a run also stops a project at one particular week, and only that project.
test('state: the assignee leaving the ORGANIZATION mid-run fails the next week as permission-denied; other projects carry on', async () => {
  // Since ADR-018 any member of the organization may be assigned, so leaving a project roster no longer matters;
  // leaving the organization does.
  const db = asUser('radar');
  for (let week = 1; week <= 6; week += 1) await tasks.createTask(db, 'radar', weekly('csis-566', week));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), `projectMembers/${projectMemberId('csis-566', 'george')}`));
  });
  assert.ok(await tasks.createTask(db, 'radar', weekly('csis-566', 7)), 'a roster change alone changes nothing');
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('uni', 'george')}`));
  });
  const err = await tasks.createTask(db, 'radar', weekly('csis-566', 8)).then(() => null, (e) => e);
  assert.equal(err?.code, 'permission-denied');
  assert.deepEqual(await runProject(db, 'cs-403', { assigneeId: null }), { projectId: 'cs-403', failedAt: null });
});

test('state: a project moved to another organization mid-run refuses new tasks under the old organization', async () => {
  const db = asUser('radar');
  for (let week = 1; week <= 8; week += 1) await tasks.createTask(db, 'radar', weekly('cs-451', week));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'projects/cs-451'), { orgId: 'other', moveFrom: 'uni', moveBy: 'owner' }, { merge: true });
  });
  const err = await tasks.createTask(db, 'radar', weekly('cs-451', 9)).then(() => null, (e) => e);
  assert.equal(err?.code, 'permission-denied');
});

test('a refused week fails the same way on retry (content), while a valid week retried after a refusal succeeds', async () => {
  const db = asUser('radar');
  const long = weekly('cs-233', 8, { title: 'x'.repeat(121) });
  for (let i = 0; i < 2; i += 1) assert.equal(await tasks.createTask(db, 'radar', long).then(() => null, (e) => e.code), 'app/invalid-task');
  assert.ok(await tasks.createTask(db, 'radar', weekly('cs-233', 8)));
});

// ---- The validator agrees with the rules, case by case ----
// The task as createTask stores it (trimmed, empty dates as null), and the same batch without the check.
const stored = (input) => ({
  orgId: input.orgId, projectId: input.projectId, title: String(input.title ?? '').trim(), description: String(input.description ?? '').trim(),
  status: input.status ?? 'todo', priority: input.priority ?? 'normal', assigneeId: input.assigneeId ?? null,
  dueDate: input.dueDate === undefined ? null : input.dueDate, followUpDate: input.followUpDate === undefined ? null : input.followUpDate,
});
function rawCreate(db, task) {
  const ref = doc(collection(db, 'tasks'));
  const batch = writeBatch(db);
  batch.set(ref, { ...task, assignedBy: task.assigneeId ? 'radar' : null, createdBy: 'radar', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(collection(db, 'activity')), { taskId: ref.id, projectId: task.projectId, orgId: task.orgId, actorId: 'radar', type: 'created', text: 'x', createdAt: serverTimestamp() });
  return batch.commit();
}
function rawEdit(db, existing, patch) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'tasks', existing.id), { ...patch, updatedAt: serverTimestamp() });
  batch.set(doc(collection(db, 'activity')), { taskId: existing.id, projectId: existing.projectId, orgId: existing.orgId, actorId: 'radar', type: 'edited', text: 'Edited the details', createdAt: serverTimestamp() });
  return batch.commit();
}
const accepted = (p) => p.then(() => true, (e) => { assert.equal(e.code, 'permission-denied', e.message); return false; });

const CREATE_CASES = [
  ['title of exactly 120', { title: 'x'.repeat(120) }],
  ['title of 121', { title: 'x'.repeat(121) }],
  ['empty title', { title: '' }],
  ['description of exactly 2000', { description: 'd'.repeat(2000) }],
  ['description of 2001', { description: 'd'.repeat(2001) }],
  ['due date of the right shape (calendar not checked by the rules)', { dueDate: '2027-02-31' }],
  ['due date 2027-3-1', { dueDate: '2027-3-1' }],
  ['due date 03/01/2027', { dueDate: '03/01/2027' }],
  ['empty-string follow-up date', { followUpDate: '' }],
  ['follow-up date 2027-03-01', { followUpDate: '2027-03-01' }],
  ['priority high', { priority: 'high' }],
  ['priority urgent', { priority: 'urgent' }],
  ['status done', { status: 'done' }],
  ['status blocked', { status: 'blocked' }],
  ['numeric assignee id', { assigneeId: 5 }],
];
for (const [what, extra] of CREATE_CASES) {
  test(`create, validator = rules: ${what}`, async () => {
    const db = asUser('radar');
    const task = stored(weekly('cs-461', 1, extra));
    const valid = taskProblems(task).length === 0;
    assert.equal(await accepted(rawCreate(db, task)), valid);
  });
}

const EDIT_CASES = [
  ['title only, 120', { title: 't'.repeat(120) }],
  ['title only, 121', { title: 't'.repeat(121) }],
  ['title only, empty', { title: '' }],
  ['description only, 2001', { description: 'd'.repeat(2001) }],
  ['due date cleared', { dueDate: null }],
  ['due date 2027-3-1', { dueDate: '2027-3-1' }],
  ['priority only, low', { priority: 'low' }],
  ['priority only, urgent', { priority: 'urgent' }],
];
for (const [what, patch] of EDIT_CASES) {
  test(`partial edit, validator = rules, and editTask agrees: ${what}`, async () => {
    const db = asUser('radar');
    const id = await tasks.createTask(db, 'radar', weekly('cs-461', 2));
    const existing = { id, ...stored(weekly('cs-461', 2)) };
    const valid = taskProblems({ ...existing, ...patch }).length === 0;
    assert.equal(await accepted(rawEdit(db, existing, patch)), valid);
    const viaService = await tasks.editTask(db, 'radar', existing, patch).then(() => 'ok', (e) => e.code);
    assert.equal(viaService, valid ? 'ok' : 'app/invalid-task');
  });
}

test('edit of an older task with a bad field the patch does not touch: the rules refuse it, and editTask says why', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'tasks/legacy'), {
      ...stored(weekly('cs-461', 3)), followUpDate: '3/1/2027', assignedBy: 'radar', createdBy: 'radar', createdAt: when, updatedAt: when,
    });
  });
  const db = asUser('radar');
  const existing = { id: 'legacy', ...stored(weekly('cs-461', 3)), followUpDate: '3/1/2027' };
  assert.equal(await accepted(rawEdit(db, existing, { title: 'Renamed' })), false);
  const err = await tasks.editTask(db, 'radar', existing, { title: 'Renamed' }).then(() => null, (e) => e);
  assert.equal(err?.code, 'app/invalid-task');
  assert.match(err.friendly, /Follow-up date must be empty or a date written YYYY-MM-DD\. \(already saved that way/);
  assert.ok(!err.friendly.includes('3/1/2027'), 'the saved value is not repeated');
  // Fixing that field in the same edit is accepted by both.
  assert.ok(taskProblems({ ...existing, title: 'Renamed', followUpDate: null }).length === 0);
  await tasks.editTask(db, 'radar', existing, { title: 'Renamed', followUpDate: null });
});

test('access is still the rules\' job: valid content from someone not on the project is refused as permission-denied', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `orgMembers/${orgMemberId('uni', 'outsider')}`), { orgId: 'uni', uid: 'outsider', role: 'member', ...card('outsider'), addedBy: 'owner', createdAt: when, viaInvite: null });
  });
  const err = await tasks.createTask(asUser('outsider'), 'outsider', { ...weekly('cs-233', 1), assigneeId: null }).then(() => null, (e) => e);
  assert.equal(err?.code, 'permission-denied');
  assert.equal(describeError(err).kind, 'permission');
  // A contributor still can't assign someone else.
  const err2 = await tasks.createTask(asUser('george'), 'george', { ...weekly('cs-233', 1), assigneeId: 'radar' }).then(() => null, (e) => e);
  assert.equal(err2?.code, 'permission-denied');
});

// ---- A saved task reported as a failure (Radar's audit found all four "failed" tasks saved) ----
// When the connection drops after the server has applied a write but before the device hears back, the
// Firestore SDK sends the same write again. The task and history ids were chosen on the device, so the
// resend lands on the documents the first attempt created; the rules see an update that changes
// createdAt and refuse it, and the SDK rejects the commit with permission-denied although the task is saved.
test('a resent create (lost acknowledgement) is refused by the rules although the task was saved', async () => {
  const db = asUser('radar');
  const send = () => rawCreateWithIds(db, 'resent', stored(weekly('cs-233', 8)));
  await send();
  assert.equal(await send().then(() => 'ok', (e) => e.code), 'permission-denied');
  assert.equal(await count('tasks', 'cs-233'), 1, 'saved once, never duplicated');
  assert.equal(await count('activity', 'cs-233'), 1);
});

// How this works: the real Firestore SDK talks to the emulator. Nothing is stubbed. disableNetwork() closes
// the SDK's connection at a random moment while the commit is in flight; enableNetwork() reconnects, and the
// SDK itself resends every write it hasn't heard back about (its normal behaviour after a dropped stream).
// When the drop happened after the emulator had applied the write, the resend is refused by the rules. The
// test counts the SDK's own reports of those refusals, so it fails if the scenario never occurred.
test('createTask never reports a saved task as failed when the connection drops mid-commit', async () => {
  const db = asUser('radar');
  const outcomes = [];
  let refusedResends = 0;
  const original = { warn: console.warn, error: console.error, log: console.log };
  const spy = (fn) => (...args) => { if (args.some((a) => String(a).includes('PERMISSION_DENIED'))) refusedResends += 1; else fn(...args); };
  console.warn = spy(original.warn); console.error = spy(original.error); console.log = spy(original.log);
  try {
  for (let i = 0; i < 60; i += 1) {
    const title = `CS-233 week ${i} prep`;
    const pending = tasks.createTask(db, 'radar', { ...weekly('cs-233', 1), title }).then((id) => ({ id }), (e) => ({ code: e.code }));
    await new Promise((r) => setTimeout(r, Math.random() * 25));
    await disableNetwork(db);
    await new Promise((r) => setTimeout(r, 30));
    await enableNetwork(db);
    outcomes.push({ title, ...(await pending) });
  }
  } finally { Object.assign(console, original); }
  assert.ok(refusedResends > 0, 'the dropped connections caused resends that the rules refused');
  let saved = [];
  await env.withSecurityRulesDisabled(async (ctx) => {
    saved = (await getDocs(query(collection(ctx.firestore(), 'tasks'), where('projectId', '==', 'cs-233')))).docs.map((d) => ({ id: d.id, title: d.data().title }));
  });
  const savedTitles = new Set(saved.map((t) => t.title));
  const reportedFailedButSaved = outcomes.filter((o) => !o.id && savedTitles.has(o.title));
  assert.deepEqual(reportedFailedButSaved, [], 'a failure was reported for a task that exists');
  for (const o of outcomes.filter((x) => x.id)) assert.ok(saved.some((t) => t.id === o.id && t.title === o.title), 'every returned id is the saved task');
  assert.equal(saved.length, new Set(saved.map((t) => t.title)).size, 'no duplicates');
  assert.equal(await count('activity', 'cs-233'), saved.length, 'one history entry per task');
});

test('after a refused create, createTask still reports permission-denied when nothing was saved', async () => {
  // A contributor assigning someone else is refused outright; the follow-up check finds no task.
  const err = await tasks.createTask(asUser('george'), 'george', { ...weekly('cs-233', 1), assigneeId: 'radar' }).then(() => null, (e) => e);
  assert.equal(err?.code, 'permission-denied');
  assert.equal(await count('tasks', 'cs-233'), 0);
});

function rawCreateWithIds(db, id, task) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'tasks', id), { ...task, assignedBy: task.assigneeId ? 'radar' : null, createdBy: 'radar', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'activity', `${id}-created`), { taskId: id, projectId: task.projectId, orgId: task.orgId, actorId: 'radar', type: 'created', text: 'x', createdAt: serverTimestamp() });
  return batch.commit();
}

// ---- The recovery check itself: success is reported only for this attempt's own, matching write ----
const attempted = () => {
  const task = { ...stored(weekly('cs-233', 8)), assignedBy: 'radar', createdBy: 'radar' };
  return { id: 'conf-task', activityId: 'conf-entry', task,
    entry: { taskId: 'conf-task', projectId: 'cs-233', orgId: 'uni', actorId: 'radar', type: 'created', text: task.title } };
};
async function seedSaved(a, { taskPatch = {}, entryPatch = {}, entry = true } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'tasks', a.id), { ...a.task, createdAt: when, updatedAt: when, ...taskPatch });
    if (entry) await setDoc(doc(d, 'activity', a.activityId), { ...a.entry, createdAt: when, ...entryPatch });
  });
}

test('recovery confirms a create only when the task and its history entry match the attempt exactly', async () => {
  const a = attempted();
  assert.equal(await tasks.createConfirmed(asUser('radar'), 'radar', a), false, 'nothing saved: not confirmed');
  await seedSaved(a);
  assert.equal(await tasks.createConfirmed(asUser('radar'), 'radar', a), true);
});

for (const [what, opts] of [
  ['a different title', { taskPatch: { title: 'Something else' } }],
  ['a different due date', { taskPatch: { dueDate: '2027-04-01' } }],
  ['a different assignee', { taskPatch: { assigneeId: null, assignedBy: null } }],
  ['another creator', { taskPatch: { createdBy: 'george' } }],
  ['another project', { taskPatch: { projectId: 'cs-403' } }],
  ['no history entry', { entry: false }],
  ['a history entry for another task', { entryPatch: { taskId: 'other' } }],
  ['a history entry by someone else', { entryPatch: { actorId: 'george' } }],
  ['a history entry of another type', { entryPatch: { type: 'edited' } }],
]) {
  test(`recovery does not confirm when the saved data has ${what}`, async () => {
    const a = attempted();
    await seedSaved(a, opts);
    assert.equal(await tasks.createConfirmed(asUser('radar'), 'radar', a), false);
  });
}

test('recovery does not confirm when the documents cannot be read by this account (the error stands)', async () => {
  const a = attempted();
  await seedSaved(a);
  assert.equal(await tasks.createConfirmed(asUser('stranger'), 'radar', a), false);
});
