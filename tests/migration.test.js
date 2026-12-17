// Migration tests: legacy single-community data -> one organization. Runs in the Firestore emulator
// (npm run test:rules). The data is synthetic.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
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
  };
}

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
  // The migrated task can be worked on with the new services.
  await assertSucceeds(tasks.markDone(ivy, 'ivy', { id: 't1', orgId: 'alano-club', projectId: 'issueA' }));
  await assertSucceeds(tasks.claimTask(asUser('hal'), 'hal', { id: 't2', orgId: 'alano-club', projectId: 'issueA' }));
  // Not for a newcomer, a removed member, or anyone, for the orphaned task.
  await assertFails(getDoc(doc(asUser('stranger'), 'tasks/t1')));
  await assertFails(getDoc(doc(asUser('kicked'), 'tasks/t1')));
  await assertFails(getDoc(doc(asUser('gina'), 'tasks/orphan')));
});

test('"owners" project access only adds issue owners and the org owner', async () => {
  const store = emulatorStore();
  await applyPlan(store, (await planMigration(store, { ...OPTS, projectAccess: 'owners' })).writes);
  assert.equal(await store.get('projectMembers/issueA_ivy'), null);
  await assertFails(getDoc(doc(asUser('ivy'), 'tasks/t1')));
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

test('rollback restores tasks and comments and removes what the migration created', async () => {
  const store = emulatorStore();
  const backup = await takeBackup(store);
  const { writes, report } = await planMigration(store, OPTS);
  await applyPlan(store, writes);
  // Round-trip the backup through JSON exactly as the CLI stores it.
  const isTs = (v) => v instanceof Timestamp;
  const restored = fromJSONSafe(JSON.parse(JSON.stringify(toJSONSafe(backup, isTs))), (s, n) => new Timestamp(s, n));
  await applyPlan(store, planRollback(restored, JSON.parse(JSON.stringify(report))));
  const t1 = await store.get('tasks/t1');
  assert.equal(t1.orgId, undefined);
  assert.equal(t1.projectId, undefined);
  assert.deepEqual(t1.createdAt, when);
  assert.equal(await store.get('orgs/alano-club'), null);
  assert.equal(await store.get('projects/issueA'), null);
  assert.equal(await store.get('orgMembers/alano-club_gina'), null);
  assert.ok(await store.get('issues/issueA'), 'legacy issues were never touched');
});
