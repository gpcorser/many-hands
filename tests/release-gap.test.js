// Release-safety tests: the window AFTER the migration has run but BEFORE the new rules are deployed.
// Production is still on the OLD rules (tests/fixtures/firestore.rules.v1, a copy of the rules on main
// before this upgrade), and people may still be using the OLD app. Synthetic data only.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { applyPlan, planMigration } from '../scripts/migration/core.js';

let env;
const when = Timestamp.fromDate(new Date('2025-06-01'));
const OPTS = { orgId: 'alano-club', orgName: 'Alano Club', ownerUid: 'gina' };
const asUser = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();

function adminStore() {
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

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-many-hands',
    firestore: { rules: readFileSync('tests/fixtures/firestore.rules.v1', 'utf8') },
  });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const docs = {
      'members/gina': { name: 'gina', email: 'gina@example.com', phone: '(555) 555-0100', createdAt: when },
      'members/hal': { name: 'hal', email: 'hal@example.com', phone: '(555) 555-0101', createdAt: when },
      'issues/issueA': { title: 'Coat drive', description: '', status: 'open', ownerId: 'hal', createdAt: when },
      'tasks/held': { issueId: 'issueA', title: 'Collect coats', description: '', status: 'todo', assigneeId: 'hal', createdBy: 'gina', createdAt: when },
      'tasks/free': { issueId: 'issueA', title: 'Sort coats', description: '', status: 'todo', assigneeId: null, createdBy: 'gina', createdAt: when },
      'comments/c1': { taskId: 'held', authorId: 'hal', text: 'On it', createdAt: when },
    };
    for (const [p, data] of Object.entries(docs)) await setDoc(doc(db, p), data);
  });
  const store = adminStore();
  await applyPlan(store, (await planMigration(store, OPTS)).writes);
});

test('the old app can still read everything it reads today', async () => {
  const db = asUser('hal');
  // Exactly the old app's listeners: whole collections.
  for (const name of ['members', 'issues', 'tasks']) await assertSucceeds(getDocs(collection(db, name)));
  await assertSucceeds(getDocs(query(collection(db, 'comments'), where('taskId', '==', 'held'))));
});

test('in the old app, claiming still works; editing a migrated task or comment is refused', async () => {
  await assertSucceeds(updateDoc(doc(asUser('gina'), 'tasks/free'), { assigneeId: 'gina' }));
  // The old rules only accept the old task shape, and the migration added fields.
  await assertFails(updateDoc(doc(asUser('hal'), 'tasks/held'), { status: 'doing' }));
  await assertFails(updateDoc(doc(asUser('hal'), 'comments/c1'), { text: 'Edited' }));
});

test('in the old app, new tasks, issues and comments can still be created (a catch-up run moves them later)', async () => {
  const db = asUser('hal');
  await assertSucceeds(setDoc(doc(db, 'tasks/gap1'), {
    issueId: 'issueA', title: 'New in gap', description: '', status: 'todo', assigneeId: null, createdBy: 'hal', createdAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(db, 'comments/gap2'), { taskId: 'held', authorId: 'hal', text: 'Hi', createdAt: serverTimestamp() }));
});

test('the new collections are not readable through the old rules', async () => {
  const db = asUser('hal');
  for (const p of ['orgs/alano-club', 'orgMembers/alano-club_gina', 'projects/issueA', 'projectMembers/issueA_hal']) {
    await assertFails(getDoc(doc(db, p)));
  }
  // So a new app that loads early (before the rules) gets refused, and shows its "being updated" notice.
  await assertFails(getDocs(query(collection(db, 'orgMembers'), where('uid', '==', 'hal'))));
});

test('the migration did not change anything the old app relies on', async () => {
  const snap = await env.withSecurityRulesDisabled(async (ctx) => {
    const t = (await getDoc(doc(ctx.firestore(), 'tasks/held'))).data();
    assert.equal(t.issueId, 'issueA');
    assert.equal(t.title, 'Collect coats');
    assert.equal(t.status, 'todo');
    assert.equal(t.assigneeId, 'hal');
    assert.ok((await getDoc(doc(ctx.firestore(), 'issues/issueA'))).exists());
    assert.ok((await getDoc(doc(ctx.firestore(), 'members/hal'))).exists());
  });
  void snap;
});
