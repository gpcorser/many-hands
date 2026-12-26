// Migration tests: legacy single-community data -> one organization. Runs in the Firestore emulator
// (npm run test:rules). The data is synthetic.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Timestamp, collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import {
  applyPlan, fromJSONSafe, planMigration, planRollback, takeBackup, toJSONSafe, validateMigration,
} from '../scripts/migration/core.js';
import * as tasks from '../src/services/tasks.js';

let env;
const when = Timestamp.fromDate(new Date('2025-06-01'));
const OPTS = { orgId: 'alano-club', orgName: 'Alano Club', ownerUid: 'gina' };

// A store adapter over the emulator with rules disabled: the same role the Admin SDK plays in production.
function emulatorStore() {
  // withSecurityRulesDisabled doesn't pass the callback's result through, so capture it.
  const run = async (fn) => {
    let out;
    await env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); });
    return out;
  };
  return {
    list: (name) => run(async (db) => (await getDocs(collection(db, name))).docs.map((d) => ({ id: d.id, data: d.data() }))),
    get: (path) => run(async (db) => { const s = await getDoc(doc(db, path)); return s.exists() ? s.data() : null; }),
    commit: (writes) => run(async (db) => {
      const batch = writeBatch(db);
      for (const w of writes) {
        if (w.type === 'set') batch.set(doc(db, w.path), w.data);
        else if (w.type === 'update') batch.update(doc(db, w.path), w.data);
        else batch.delete(doc(db, w.path));
      }
      await batch.commit();
    }),
    serverTimestamp: () => serverTimestamp(),
    deleteField: () => deleteField(),
  };
}
// What the OLD app (or the console) does, bypassing rules: used to simulate people working mid-migration.
const legacyWrite = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

const asUser = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const person = (name, phone = '(555) 555-0100') => ({ name, email: `${name}@example.com`, phone, createdAt: when });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-many-hands', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = {
      'members/gina': person('gina'),
      'members/hal': person('hal'),
      'members/ivy': person('ivy', '555-0100'), // an old, oddly formatted phone
      'members/kicked': person('kicked'),
      'bans/kicked': { name: 'kicked', email: 'kicked@example.com', phone: '(555) 555-0100', memberCreatedAt: when, bannedBy: 'gina', createdAt: when },
      'admins/hal': {},
      'issues/issueA': { title: 'Coat drive', description: 'Winter', status: 'open', ownerId: 'hal', createdAt: when, dueDate: '2025-12-01' },
      'issues/issueB': { title: 'Old picnic', description: '', status: 'resolved', ownerId: 'kicked', createdAt: when },
      'tasks/t1': { issueId: 'issueA', title: 'Collect coats', description: '', status: 'doing', assigneeId: 'ivy', createdBy: 'hal', createdAt: when },
      'tasks/t2': { issueId: 'issueA', title: 'Sort coats', description: '', status: 'todo', assigneeId: null, createdBy: 'hal', createdAt: when, dueDate: '2025-11-20' },
      'tasks/t3': { issueId: 'issueB', title: 'Return grill', description: '', status: 'done', assigneeId: 'gina', createdBy: 'gina', createdAt: when },
      'tasks/orphan': { issueId: 'deleted', title: 'Lost', description: '', status: 'todo', assigneeId: null, createdBy: 'hal', createdAt: when },
      'comments/c1': { taskId: 't1', authorId: 'hal', text: 'Thank you!', createdAt: when },
      'comments/c2': { taskId: 'orphan', authorId: 'hal', text: 'Lost too', createdAt: when },
    };
    for (const [p, data] of Object.entries(docs)) await setDoc(doc(db, p), data);
  });
});

test('dry run plans every write but changes nothing', async () => {
  const store = emulatorStore();
  const before = await takeBackup(store);
  const { writes, report } = await planMigration(store, OPTS);
  assert.ok(writes.length > 0);
  assert.equal(report.counts.projects, 2);
  assert.equal(report.counts.tasks, 3);
  assert.equal(report.counts.comments, 1);
  assert.equal(report.counts['orgMembers (owner)'], 1);
  assert.equal(report.counts['orgMembers (admin)'], 1);
  assert.ok(report.warnings.some((w) => w.includes('ivy')), 'flags the bad phone format');
  assert.ok(report.skipped.some((s) => s.includes('tasks/orphan')));
  assert.deepEqual(await takeBackup(store).then((b) => b.collections), before.collections);
});

test('migration preserves ids and relationships, and validates', async () => {
  const store = emulatorStore();
  const { writes } = await planMigration(store, OPTS);
  await applyPlan(store, writes);
  assert.deepEqual(await validateMigration(store, OPTS), []);

  const t1 = await store.get('tasks/t1');
  assert.equal(t1.projectId, 'issueA');            // issue id became the project id
  assert.equal(t1.issueId, 'issueA');              // and the old link is kept
  assert.equal(t1.orgId, 'alano-club');
  assert.equal(t1.status, 'doing');                // In progress, unchanged
  assert.equal(t1.assigneeId, 'ivy');
  assert.equal(t1.createdBy, 'hal');
  assert.equal(t1.priority, 'normal');
  assert.deepEqual(t1.createdAt, when);
  assert.equal((await store.get('tasks/t2')).dueDate, '2025-11-20');
  assert.equal((await store.get('comments/c1')).projectId, 'issueA');
  assert.equal((await store.get('projects/issueA')).name, 'Coat drive');
  assert.equal((await store.get('projects/issueB')).status, 'archived');
  assert.equal((await store.get('projects/issueB')).createdBy, 'gina'); // its owner was removed
  assert.equal((await store.get('projectMembers/issueA_hal')).role, 'manager');
  assert.equal((await store.get('projectMembers/issueA_ivy')).role, 'contributor');
  assert.equal((await store.get('orgMembers/alano-club_ivy')).phone, '');
  assert.equal(await store.get('orgMembers/alano-club_kicked'), null);
  assert.equal((await store.get('tasks/orphan')).orgId, undefined);
});

test('after migration, the new rules give members exactly the old shared view', async () => {
  const store = emulatorStore();
  await applyPlan(store, (await planMigration(store, OPTS)).writes);
  const ivy = asUser('ivy');
  await assertSucceeds(getDoc(doc(ivy, 'tasks/t1')));
  await assertSucceeds(getDocs(tasks.projectTasksQuery(ivy, 'alano-club', 'issueA')));
  await assertSucceeds(getDocs(tasks.taskCommentsQuery(ivy, { id: 't1', orgId: 'alano-club', projectId: 'issueA' })));
  // The migrated task can be worked on with the new services: by the owner, since migrated members are
  // 'member', the legacy name of viewer (ADR-018). They read and comment.
  await assertSucceeds(tasks.setStatus(asUser('gina'), 'gina', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }, 'done'));
  await assertSucceeds(tasks.claimTask(asUser('gina'), 'gina', { id: 't2', orgId: 'alano-club', projectId: 'issueA' }));
  await assertSucceeds(tasks.addComment(ivy, 'ivy', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }, 'Coats are in.'));
  await assertFails(tasks.setStatus(ivy, 'ivy', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }, 'todo'));
  // Not for a newcomer, a removed member, or anyone, for the orphaned task.
  await assertFails(getDoc(doc(asUser('stranger'), 'tasks/t1')));
  await assertFails(getDoc(doc(asUser('kicked'), 'tasks/t1')));
  await assertFails(getDoc(doc(asUser('gina'), 'tasks/orphan')));
});

test('"owners" project access only adds issue owners and the org owner', async () => {
  const store = emulatorStore();
  const { writes, report } = await planMigration(store, { ...OPTS, projectAccess: 'owners' });
  // The dry run must say that ivy could no longer work on the task assigned to her.
  assert.deepEqual(report.accessGaps, [{ uid: 'ivy', projectId: 'issueA', open: 1, done: 0 }]);
  assert.ok(report.warnings.some((w) => w.includes('ivy') && w.includes('Coat drive')));
  // "all" access has no such gaps.
  assert.deepEqual((await planMigration(store, OPTS)).report.accessGaps, []);
  await applyPlan(store, writes);
  assert.equal(await store.get('projectMembers/issueA_ivy'), null);
  // As an org member she still sees it (organization-wide visibility), but can't change it.
  await assertSucceeds(getDoc(doc(asUser('ivy'), 'tasks/t1')));
  await assertFails(tasks.setStatus(asUser('ivy'), 'ivy', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }, 'done'));
  await assertSucceeds(getDoc(doc(asUser('hal'), 'tasks/t1')));
});

test('re-running is safe: nothing left to write', async () => {
  const store = emulatorStore();
  await applyPlan(store, (await planMigration(store, OPTS)).writes);
  const again = await planMigration(store, OPTS);
  assert.equal(again.writes.length, 0);
});

test('bad options and a non-member owner are refused before anything is read or written', async () => {
  const store = emulatorStore();
  await assert.rejects(planMigration(store, { ...OPTS, orgId: 'has_underscore' }));
  await assert.rejects(planMigration(store, { ...OPTS, ownerUid: 'kicked' }));
  await assert.rejects(planMigration(store, { ...OPTS, ownerUid: 'nobody' }));
});

test('exact rollback restores tasks and comments and removes what the migration created', async () => {
  const store = emulatorStore();
  const backup = await takeBackup(store);
  const { writes, report } = await planMigration(store, OPTS);
  await applyPlan(store, writes);
  // Round-trip the backup through JSON exactly as the CLI stores it.
  const isTs = (v) => v instanceof Timestamp;
  const restored = fromJSONSafe(JSON.parse(JSON.stringify(toJSONSafe(backup, isTs))), (s, n) => new Timestamp(s, n));
  const { writes: undo } = await planRollback(store, restored, JSON.parse(JSON.stringify(report)), { mode: 'exact' });
  await applyPlan(store, undo);
  const t1 = await store.get('tasks/t1');
  assert.equal(t1.orgId, undefined);
  assert.equal(t1.projectId, undefined);
  assert.deepEqual(t1.createdAt, when);
  assert.equal(await store.get('orgs/alano-club'), null);
  assert.equal(await store.get('projects/issueA'), null);
  assert.equal(await store.get('orgMembers/alano-club_gina'), null);
  assert.ok(await store.get('issues/issueA'), 'legacy issues were never touched');
});

test('edits made in the old app between planning and writing are not overwritten', async () => {
  const store = emulatorStore();
  const { writes } = await planMigration(store, OPTS);
  // Someone changes a task in the old app while the migration is running.
  await legacyWrite((db) => updateDoc(doc(db, 'tasks/t2'), { title: 'Sort coats by size', dueDate: '2025-12-24', status: 'doing', assigneeId: 'ivy' }));
  await applyPlan(store, writes);
  const t2 = await store.get('tasks/t2');
  assert.equal(t2.title, 'Sort coats by size');
  assert.equal(t2.dueDate, '2025-12-24');
  assert.equal(t2.status, 'doing');
  assert.equal(t2.assigneeId, 'ivy');
  assert.equal(t2.projectId, 'issueA');
});

test('a task deleted in the old app mid-run is skipped and reported, and the rest still migrates', async () => {
  const store = emulatorStore();
  const { writes } = await planMigration(store, OPTS);
  await legacyWrite((db) => deleteDoc(doc(db, 'tasks/t2')));
  const { missing } = await applyPlan(store, writes);
  assert.deepEqual(missing, ['tasks/t2']);
  assert.equal(await store.get('tasks/t2'), null, 'not recreated');
  assert.equal((await store.get('tasks/t1')).projectId, 'issueA');
  assert.deepEqual(await validateMigration(store, OPTS), []);
});

test('catch-up (content-only) moves records the old app created after the run, but never adds people', async () => {
  const store = emulatorStore();
  await applyPlan(store, (await planMigration(store, OPTS)).writes);
  // In the gap before the new rules went live: a stranger signs up, and old-app users add records.
  await legacyWrite(async (db) => {
    await setDoc(doc(db, 'members/stranger'), person('stranger'));
    await setDoc(doc(db, 'issues/issueC'), { title: 'Bake sale', description: '', status: 'open', ownerId: 'hal', createdAt: when });
    await setDoc(doc(db, 'tasks/late1'), { issueId: 'issueA', title: 'Late task', description: '', status: 'todo', assigneeId: null, createdBy: 'ivy', createdAt: when });
    await setDoc(doc(db, 'tasks/late2'), { issueId: 'issueC', title: 'Buy flour', description: '', status: 'todo', assigneeId: null, createdBy: 'hal', createdAt: when });
    await setDoc(doc(db, 'comments/late3'), { taskId: 't1', authorId: 'ivy', text: 'Done with the library', createdAt: when });
  });
  const { writes, report } = await planMigration(store, { ...OPTS, contentOnly: true });
  await applyPlan(store, writes);
  assert.equal((await store.get('tasks/late1')).projectId, 'issueA');
  assert.equal((await store.get('tasks/late2')).projectId, 'issueC');
  assert.equal((await store.get('comments/late3')).projectId, 'issueA');
  assert.equal((await store.get('projectMembers/issueC_hal')).role, 'manager');
  assert.equal(await store.get('orgMembers/alano-club_stranger'), null, 'the stranger was not added');
  assert.equal(await store.get('projectMembers/issueC_stranger'), null);
  assert.ok(report.skipped.some((x) => x.includes('stranger')), 'the stranger is reported so the owner can decide');
  assert.deepEqual(await validateMigration(store, OPTS), []);
  await assertFails(getDoc(doc(asUser('stranger'), 'tasks/late1')));
  await assertSucceeds(getDoc(doc(asUser('ivy'), 'tasks/late2')));
});

test('undo rollback keeps later edits and makes tasks editable by the old app again', async () => {
  const store = emulatorStore();
  const backup = await takeBackup(store);
  const { writes, report } = await planMigration(store, OPTS);
  await applyPlan(store, writes);
  // After go-live, people work in the new app.
  await tasks.needHelp(asUser('gina'), 'gina', { id: 't1', orgId: 'alano-club', projectId: 'issueA', status: 'doing' }, 'Need tape');
  await tasks.editTask(asUser('gina'), 'gina', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }, { title: 'Collect coats (east side)', followUpDate: '2025-12-01' });
  const newTask = await tasks.createTask(asUser('gina'), 'gina', { orgId: 'alano-club', projectId: 'issueA', title: 'Made in new app' });

  const { writes: undo, notes } = await planRollback(store, backup, report);
  await applyPlan(store, undo);
  const t1 = await store.get('tasks/t1');
  assert.equal(t1.title, 'Collect coats (east side)', 'the later edit survives');
  assert.equal(t1.status, 'doing', 'Waiting became In progress, which the old app understands');
  for (const f of ['orgId', 'projectId', 'priority', 'assignedBy', 'followUpDate', 'updatedAt']) assert.equal(f in t1, false, `${f} removed`);
  assert.equal('orgId' in (await store.get('comments/c1')), false);
  assert.equal(await store.get('orgs/alano-club'), null);
  assert.ok(await store.get(`tasks/${newTask}`), 'new-app tasks are left alone');
  assert.ok(notes.some((n) => n.includes('1 task')));
});

// ---- the command-line tool itself, against the emulator (FIRESTORE_EMULATOR_HOST comes from emulators:exec)
function cli(args, env = process.env) {
  return new Promise((resolve) => {
    execFile(process.execPath, ['scripts/migrate-to-orgs.mjs', ...args], { env }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code ?? 1 : 0, out: `${stdout}${stderr}` });
    });
  });
}
const cliOpts = ['--project', 'demo-many-hands', '--org-id', 'alano-club', '--org-name', 'Alano Club', '--owner-uid', 'gina'];

test('CLI: dry run writes nothing; apply needs --confirm; apply, validate and rollback round-trip', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const store = emulatorStore();
  const before = await takeBackup(store);
  const dir = mkdtempSync(join(tmpdir(), 'mh-migration-'));
  try {
    const dry = await cli(cliOpts);
    assert.equal(dry.code, 0, dry.out);
    assert.match(dry.out, /DRY RUN/);
    assert.deepEqual((await takeBackup(store)).collections, before.collections);

    assert.notEqual((await cli([...cliOpts, '--apply'])).code, 0, 'refused without --confirm');

    const applied = await cli([...cliOpts, '--apply', '--confirm', 'demo-many-hands', '--backup-dir', dir]);
    assert.equal(applied.code, 0, applied.out);
    assert.match(applied.out, /Validation passed/);
    assert.equal((await store.get('tasks/t1')).projectId, 'issueA');

    const [folder] = readdirSync(dir);
    const back = await cli(['--project', 'demo-many-hands', '--rollback', join(dir, folder), '--confirm', 'demo-many-hands']);
    assert.equal(back.code, 0, back.out);
    assert.equal((await store.get('tasks/t1')).orgId, undefined);
    assert.equal(await store.get('orgs/alano-club'), null);
    assert.deepEqual((await store.get('tasks/t1')), before.collections.tasks.find((t) => t.id === 't1').data);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: --find-uid and --backup-only only read', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const store = emulatorStore();
  const before = await takeBackup(store);
  const found = await cli(['--project', 'demo-many-hands', '--find-uid', ' GINA@Example.com ']);
  assert.equal(found.code, 0, found.out);
  assert.match(found.out, /UID gina {2}name "gina" {2}admin: false {2}removed: false/);
  assert.doesNotMatch(found.out, /hal|ivy/, 'prints only the match');
  assert.notEqual((await cli(['--project', 'demo-many-hands', '--find-uid', 'nobody@example.com'])).code, 0);

  const dir = mkdtempSync(join(tmpdir(), 'mh-snapshot-'));
  try {
    const snap = await cli(['--project', 'demo-many-hands', '--backup-only', '--backup-dir', dir]);
    assert.equal(snap.code, 0, snap.out);
    const [folder] = readdirSync(dir);
    assert.match(folder, /-demo-many-hands-snapshot$/);
    const saved = JSON.parse(readFileSync(join(dir, folder, 'backup.json'), 'utf8'));
    assert.equal(saved.collections.tasks.length, before.collections.tasks.length);
    assert.equal((await cli(['--project', 'demo-many-hands', '--backup-only', '--backup-dir', 'docs'])).code, 1, 'same in-repo guard');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual((await takeBackup(store)).collections, before.collections, 'nothing in Firestore changed');
});

test('CLI keeps emulator and production apart', async () => {
  const { FIRESTORE_EMULATOR_HOST, ...noEmulator } = process.env;
  const demoWithoutEmulator = await cli(cliOpts, noEmulator);
  assert.notEqual(demoWithoutEmulator.code, 0);
  assert.match(demoWithoutEmulator.out, /emulator-only project id/);
  const realWithEmulator = await cli(['--project', 'many-hands-real', '--org-id', 'x-org', '--org-name', 'X', '--owner-uid', 'gina'], { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' });
  assert.notEqual(realWithEmulator.code, 0);
  assert.match(realWithEmulator.out, /real project id/);
  const realWithoutKey = await cli(['--project', 'many-hands-real', '--org-id', 'x-org', '--org-name', 'X', '--owner-uid', 'gina'], { ...noEmulator, GOOGLE_APPLICATION_CREDENTIALS: '' });
  assert.notEqual(realWithoutKey.code, 0);
  assert.match(realWithoutKey.out, /GOOGLE_APPLICATION_CREDENTIALS/);
});

test('CLI refuses to write a backup inside the repository outside migration-backups/', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const r = await cli([...cliOpts, '--apply', '--confirm', 'demo-many-hands', '--backup-dir', 'docs']);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /could be committed/);
  assert.equal(await emulatorStore().get('orgs/alano-club'), null, 'nothing was written');
});
