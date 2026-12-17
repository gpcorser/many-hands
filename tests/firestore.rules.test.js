// Firestore security rules tests. Run with: npm run test:rules
// (starts the Firestore emulator; needs Java 21 or newer).
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';

let env;
const when = Timestamp.fromDate(new Date('2026-01-01'));

const asUser = (id) => env.authenticatedContext(id, { email: `${id}@example.com` }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();

const member = (id, extra = {}) => ({
  name: id,
  email: `${id}@example.com`,
  phone: '(555) 555-0100',
  createdAt: serverTimestamp(),
  ...extra,
});
const issue = (ownerId, extra = {}) => ({
  title: 'Food drive',
  description: 'Saturday',
  status: 'open',
  ownerId,
  createdAt: serverTimestamp(),
  ...extra,
});
const task = (createdBy, assigneeId, extra = {}) => ({
  issueId: 'issue1',
  title: 'Bring coffee',
  description: '',
  status: 'todo',
  assigneeId,
  createdBy,
  createdAt: serverTimestamp(),
  ...extra,
});
const comment = (authorId, extra = {}) => ({
  taskId: 'assigned',
  authorId,
  text: 'Thanks!',
  createdAt: serverTimestamp(),
  ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-many-hands',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env.cleanup();
});

// Seed: alice owns issue1 and comment1, alice holds task "assigned", task "open" is unclaimed.
// root and root2 are admins.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'members/alice'), member('alice', { createdAt: when }));
    await setDoc(doc(db, 'members/bob'), member('bob', { createdAt: when }));
    await setDoc(doc(db, 'issues/issue1'), issue('alice', { createdAt: when }));
    await setDoc(doc(db, 'tasks/assigned'), task('alice', 'alice', { createdAt: when }));
    await setDoc(doc(db, 'tasks/open'), task('alice', null, { createdAt: when }));
    await setDoc(doc(db, 'comments/comment1'), comment('alice', { createdAt: when }));
    await setDoc(doc(db, 'members/root'), member('root', { createdAt: when }));
    await setDoc(doc(db, 'members/root2'), member('root2', { createdAt: when }));
    await setDoc(doc(db, 'admins/root'), {});
    await setDoc(doc(db, 'admins/root2'), {});
  });
});


// ---- signed-out access, and the private profile ----
for (const path of ['members/alice', 'issues/issue1', 'tasks/open', 'comments/comment1']) {
  test(`signed-out user cannot read ${path}`, async () => {
    await assertFails(getDoc(doc(signedOut(), path)));
  });
}
test('a profile is readable by its owner only', async () => {
  await assertSucceeds(getDoc(doc(asUser('alice'), 'members/alice')));
  await assertFails(getDoc(doc(asUser('bob'), 'members/alice')));
  await assertFails(getDoc(doc(asUser('root'), 'members/alice')));
});

// ---- data from before organizations existed ----
// The seeded issue, tasks and comment have no orgId/projectId, like production data before migration.
// They must not be visible to anyone (least of all a brand-new account) until the migration places them.
test('legacy issues, tasks and comments are unreadable by every signed-in user, including admins', async () => {
  for (const who of ['alice', 'bob', 'root', 'newcomer']) {
    for (const path of ['issues/issue1', 'tasks/open', 'tasks/assigned', 'comments/comment1']) {
      await assertFails(getDoc(doc(asUser(who), path)));
    }
  }
});
test('legacy tasks cannot be claimed, edited or deleted in place', async () => {
  await assertFails(updateDoc(doc(asUser('bob'), 'tasks/open'), { assigneeId: 'bob' }));
  await assertFails(updateDoc(doc(asUser('alice'), 'tasks/assigned'), { title: 'Edited' }));
  await assertFails(deleteDoc(doc(asUser('alice'), 'tasks/assigned')));
  await assertFails(deleteDoc(doc(asUser('root'), 'tasks/assigned')));
});
test('the issues collection is closed to writes', async () => {
  await assertFails(setDoc(doc(asUser('bob'), 'issues/new'), issue('bob')));
  await assertFails(updateDoc(doc(asUser('alice'), 'issues/issue1'), { title: 'Renamed' }));
  await assertFails(deleteDoc(doc(asUser('alice'), 'issues/issue1')));
});

// ---- members ----
test('member can create their own doc', async () => {
  await assertSucceeds(setDoc(doc(asUser('carol'), 'members/carol'), member('carol')));
});
test('member cannot create a doc under another uid', async () => {
  await assertFails(setDoc(doc(asUser('bob'), 'members/carol'), member('carol', { email: 'bob@example.com' })));
});
test('member doc must use the login email on create', async () => {
  await assertFails(setDoc(doc(asUser('carol'), 'members/carol'), member('carol', { email: 'alice@example.com' })));
});
test('owner can update their profile', async () => {
  await assertSucceeds(updateDoc(doc(asUser('alice'), 'members/alice'), { phone: '(555) 555-0199' }));
});
test('non-owner cannot update a profile', async () => {
  await assertFails(updateDoc(doc(asUser('bob'), 'members/alice'), { phone: '(555) 555-0199' }));
});
test('profile email cannot be set to something other than the login email', async () => {
  await assertFails(updateDoc(doc(asUser('alice'), 'members/alice'), { email: 'bob@example.com' }));
});
test('owner can delete their profile, non-owner cannot', async () => {
  await assertFails(deleteDoc(doc(asUser('bob'), 'members/alice')));
  await assertSucceeds(deleteDoc(doc(asUser('alice'), 'members/alice')));
});
test('member validation: missing field, extra field, and too-long name fail', async () => {
  const db = asUser('carol');
  const { phone, ...noPhone } = member('carol');
  await assertFails(setDoc(doc(db, 'members/carol'), noPhone));
  await assertFails(setDoc(doc(db, 'members/carol'), member('carol', { admin: true })));
  await assertFails(setDoc(doc(db, 'members/carol'), member('carol', { name: 'x'.repeat(81) })));
});
test('member phone must be a 10-digit number in (555) 123-4567 format', async () => {
  const db = asUser('carol');
  await assertFails(setDoc(doc(db, 'members/carol'), member('carol', { phone: '555-0100' })));
  await assertFails(setDoc(doc(db, 'members/carol'), member('carol', { phone: '5551234567' })));
  await assertFails(setDoc(doc(db, 'members/carol'), member('carol', { phone: '(555) 123-45678' })));
  await assertSucceeds(setDoc(doc(db, 'members/carol'), member('carol', { phone: '(555) 123-4567' })));
});


// ---- admins ----
// A ban must hold an exact copy of the member's profile (alice's seeded profile here).
const ban = (by, extra = {}) => ({ name: 'alice', email: 'alice@example.com', phone: '(555) 555-0100', memberCreatedAt: when, bannedBy: by, createdAt: serverTimestamp(), ...extra });
const savedBan = { name: 'alice', email: 'alice@example.com', phone: '(555) 555-0100', memberCreatedAt: when, bannedBy: 'root', createdAt: when };

test('nobody can make themselves an admin from the app', async () => {
  await assertFails(setDoc(doc(asUser('bob'), 'admins/bob'), {}));
  await assertFails(setDoc(doc(asUser('root'), 'admins/bob'), {}));
  await assertFails(deleteDoc(doc(asUser('root'), 'admins/root2')));
});
test('admin can kick a member: ban and delete their profile in one batch', async () => {
  const db = asUser('root');
  const batch = writeBatch(db);
  batch.set(doc(db, 'bans/alice'), ban('root'));
  batch.delete(doc(db, 'members/alice'));
  await assertSucceeds(batch.commit());
});
test('non-admin cannot ban or delete another member', async () => {
  await assertFails(setDoc(doc(asUser('bob'), 'bans/alice'), ban('bob')));
  await assertFails(deleteDoc(doc(asUser('bob'), 'members/alice')));
});
test('admin cannot ban themselves or another admin, or ban in someone else\'s name', async () => {
  const db = asUser('root');
  await assertFails(setDoc(doc(db, 'bans/root'), ban('root')));
  await assertFails(setDoc(doc(db, 'bans/root2'), ban('root')));
  await assertFails(deleteDoc(doc(db, 'members/root2')));
  await assertFails(setDoc(doc(db, 'bans/alice'), ban('root2')));
});
test('ban list is readable by admins and by the banned person only', async () => {
  await assertSucceeds(setDoc(doc(asUser('root'), 'bans/alice'), ban('root')));
  await assertSucceeds(getDoc(doc(asUser('root2'), 'bans/alice')));
  await assertSucceeds(getDoc(doc(asUser('alice'), 'bans/alice')));
  await assertFails(getDoc(doc(asUser('bob'), 'bans/alice')));
});

// ---- banned members ----
test('a banned member is locked out of reading and writing everything', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'bans/alice'), savedBan);
  });
  const db = asUser('alice');
  for (const path of ['members/alice', 'members/bob', 'tasks/open', 'comments/comment1']) {
    await assertFails(getDoc(doc(db, path)));
  }
  await assertFails(setDoc(doc(db, 'orgs/alice-org'), { name: 'X', kind: 'org', ownerId: 'alice', createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db, 'members/alice')));
  await assertFails(setDoc(doc(db, 'bans/alice'), ban('alice')));
  await assertFails(deleteDoc(doc(db, 'bans/alice')));
});
test('a banned member cannot sign up again with a fresh profile', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'members/alice'));
    await setDoc(doc(ctx.firestore(), 'bans/alice'), savedBan);
  });
  await assertFails(setDoc(doc(asUser('alice'), 'members/alice'), member('alice')));
});
test('after an admin lifts the ban, the member can set up a profile again', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'members/alice'));
    await setDoc(doc(ctx.firestore(), 'bans/alice'), savedBan);
  });
  await assertSucceeds(deleteDoc(doc(asUser('root'), 'bans/alice')));
  await assertSucceeds(setDoc(doc(asUser('alice'), 'members/alice'), member('alice')));
});

// ---- letting someone back in ----
const restored = { name: 'alice', email: 'alice@example.com', phone: '(555) 555-0100', createdAt: when };
async function seedKickedAlice() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'members/alice'));
    await setDoc(doc(ctx.firestore(), 'bans/alice'), savedBan);
  });
}

test('kicking must save an exact copy of the profile in the ban', async () => {
  const db = asUser('root');
  await assertFails(setDoc(doc(db, 'bans/alice'), ban('root', { phone: '(555) 555-9999' })));
  await assertFails(setDoc(doc(db, 'bans/alice'), ban('root', { name: 'Someone else' })));
  await assertFails(setDoc(doc(db, 'bans/carol'), ban('root', { name: 'carol', email: 'carol@example.com' })));
});
test('admin lets a member back in: ban lifted and profile restored in one batch', async () => {
  await seedKickedAlice();
  const db = asUser('root');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'bans/alice'));
  batch.set(doc(db, 'members/alice'), restored);
  await assertSucceeds(batch.commit());
  const snap = await getDoc(doc(asUser('alice'), 'members/alice'));
  if (snap.data().phone !== '(555) 555-0100') throw new Error('profile not restored');
});
test('admin cannot restore a profile without lifting the ban, or with changed details', async () => {
  await seedKickedAlice();
  const db = asUser('root');
  await assertFails(setDoc(doc(db, 'members/alice'), restored));
  const batch = writeBatch(db);
  batch.delete(doc(db, 'bans/alice'));
  batch.set(doc(db, 'members/alice'), { ...restored, phone: '(555) 555-9999' });
  await assertFails(batch.commit());
});
test('non-admin cannot let someone back in', async () => {
  await seedKickedAlice();
  const db = asUser('bob');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'bans/alice'));
  batch.set(doc(db, 'members/alice'), restored);
  await assertFails(batch.commit());
});
test('admin cannot create a profile for someone who was never banned', async () => {
  await assertFails(setDoc(doc(asUser('root'), 'members/carol'), { name: 'carol', email: 'carol@example.com', phone: '(555) 555-0100', createdAt: when }));
});
