#!/usr/bin/env node
// Moves one project (and its tasks, comments, history and roster) to another organization.
// Dry run unless --apply is given. Full instructions: docs/migration.md, "Moving a project".
//
//   Find (read only):
//     node scripts/move-project.mjs --project <firebase-project-id> --find "2004 Arthur" --org-name "Corser Partners" --org-name "George Corser Personal"
//   Dry run (read only), using ids from --find:
//     node scripts/move-project.mjs --project <id> --move <projectId> --to <destOrgId> [decisions]
//   Apply (backup, one atomic transaction, validation, catch-up of records created meanwhile):
//     ... same flags ... --apply --confirm <projectId>
//   Validate only:   ... --move <projectId> --to <destOrgId> --validate
//   Undo:            node scripts/move-project.mjs --project <id> --undo migration-backups/<folder> --confirm <projectId>
//
// Decisions (required only when the situation exists; the dry run says which):
//   --roster-outside keep|remove        project members who aren't in the destination organization
//   --assignees-outside keep|unassign   tasks assigned to people who aren't in the destination organization
//   --pending-invites revoke            pending invitations to this project
//   --actor-uid <uid>                   who the "Moved" history entries name (default: destination owner)
//
// Emulator vs production is decided ONLY by FIRESTORE_EMULATOR_HOST (same guards as migrate-to-orgs.mjs).
// Against a real project, GOOGLE_APPLICATION_CREDENTIALS must point at a service-account key kept
// OUTSIDE this repository. Nothing here prints credentials.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { fromJSONSafe, toJSONSafe } from './migration/core.js';
import { applyMove, applyWrites, inventory, planMove, planUndo, validateMove } from './move-project/core.js';

const { values: args } = parseArgs({
  options: {
    project: { type: 'string' },
    find: { type: 'string' },
    'org-name': { type: 'string', multiple: true, default: [] },
    move: { type: 'string' },
    to: { type: 'string' },
    'roster-outside': { type: 'string' },
    'assignees-outside': { type: 'string' },
    'pending-invites': { type: 'string' },
    'actor-uid': { type: 'string' },
    apply: { type: 'boolean', default: false },
    validate: { type: 'boolean', default: false },
    undo: { type: 'string' },
    confirm: { type: 'string' },
    'backup-dir': { type: 'string', default: 'migration-backups' },
  },
});

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

if (!args.project) fail('--project <firebase-project-id> is required.');
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const demo = args.project.startsWith('demo-');
if (demo && !emulator) fail(`"${args.project}" is an emulator-only project id, but FIRESTORE_EMULATOR_HOST isn't set.`);
if (!demo && emulator) fail(`FIRESTORE_EMULATOR_HOST is set but "${args.project}" is a real project id. Use a separate terminal without it for production.`);
if (!emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) fail('Production needs GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key stored outside this repository.');

initializeApp(emulator ? { projectId: args.project } : { projectId: args.project, credential: applicationDefault() });
const db = getFirestore();
console.log(`Firestore: ${emulator ? `EMULATOR at ${process.env.FIRESTORE_EMULATOR_HOST}` : `REAL project ${args.project}`}`);

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
const store = {
  list: async (name) => rows(await db.collection(name).get()),
  where: async (name, field, value) => rows(await db.collection(name).where(field, '==', value).get()),
  get: async (path) => { const s = await db.doc(path).get(); return s.exists ? s.data() : null; },
  newId: (name) => db.collection(name).doc().id,
  transaction: (fn) => db.runTransaction((t) => fn({
    get: async (path) => { const s = await t.get(db.doc(path)); return s.exists ? s.data() : null; },
    set: (path, data) => t.set(db.doc(path), data),
    update: (path, data) => t.update(db.doc(path), data),
    delete: (path) => t.delete(db.doc(path)),
  })),
  serverTimestamp: () => FieldValue.serverTimestamp(),
  isTimestamp: (v) => v instanceof Timestamp,
};
const isTs = (v) => v instanceof Timestamp;
const makeTs = (s, n) => new Timestamp(s, n);
const print = (label, value) => console.log(`\n${label}\n${JSON.stringify(value, null, 2)}`);

// Backups hold names and contact details. Inside the repository only the git-ignored folder is allowed.
function backupFolder(suffix) {
  const root = resolve(args['backup-dir']);
  const repo = resolve('.');
  if ((root === repo || root.startsWith(repo + sep)) && !(root + sep).startsWith(resolve('migration-backups') + sep)) {
    fail(`--backup-dir ${args['backup-dir']} is inside the repository but not in migration-backups/, so it could be committed.`);
  }
  const folder = join(args['backup-dir'], `${new Date().toISOString().replace(/[:.]/g, '-')}-${args.project}-${suffix}`);
  mkdirSync(folder, { recursive: true });
  return folder;
}

if (args.find !== undefined) {
  print('Inventory (read only):', await inventory(store, { projectText: args.find, orgNames: args['org-name'] }));
  process.exit(0);
}

if (args.undo) {
  const record = fromJSONSafe(JSON.parse(readFileSync(join(args.undo, 'move-record.json'), 'utf8')), makeTs);
  if (args.confirm !== record.projectId) fail(`Undo needs --confirm ${record.projectId} (the project id).`);
  const { writes, notes } = await planUndo(store, record);
  console.log(`Undoing the move of ${record.projectId} back to ${record.sourceOrgId}: ${writes.length} writes.`);
  await applyWrites(store, writes);
  notes.forEach((n) => console.log(`Note: ${n}`));
  const problems = await validateMove(store, { projectId: record.projectId, destOrgId: record.sourceOrgId });
  console.log(problems.length ? `\nAfter undo, ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}` : '\nUndo complete and consistent.');
  process.exit(problems.length ? 1 : 0);
}

if (!args.move || !args.to) fail('Use --find to look things up, or --move <projectId> --to <destOrgId>.');
const target = { projectId: args.move, destOrgId: args.to };

if (args.validate) {
  const problems = await validateMove(store, target);
  console.log(problems.length ? `\n${problems.length} problem(s):\n  - ${problems.join('\n  - ')}` : '\nConsistent: every record is in the destination.');
  process.exit(problems.length ? 1 : 0);
}

const options = {
  ...target,
  rosterOutside: args['roster-outside'] || null,
  assigneesOutside: args['assignees-outside'] || null,
  pendingInvites: args['pending-invites'] || null,
  actorUid: args['actor-uid'] || null,
};
let plan = await planMove(store, options);
print('Dry run (nothing written):', plan.report);
if (plan.alreadyDone) { console.log('\nAlready moved: nothing to do.'); process.exit(0); }
if (!plan.ready) fail('Not ready: resolve the problems/decisions above, then run the dry run again.');
if (!args.apply) { console.log(`\nDRY RUN: ${plan.writes.length} writes planned, nothing written. Add --apply --confirm ${args.move} to run it.`); process.exit(0); }
if (args.confirm !== args.move) fail(`Applying needs --confirm ${args.move} (the project id again).`);

const folder = backupFolder(`move-${args.move}`);
writeFileSync(join(folder, 'backup.json'), JSON.stringify(toJSONSafe(plan.snapshot, isTs), null, 1));
writeFileSync(join(folder, 'report.json'), JSON.stringify(plan.report, null, 1));
writeFileSync(join(folder, 'move-record.json'), JSON.stringify(toJSONSafe(plan.moveRecord, isTs), null, 1));
console.log(`\nBackup written to ${folder} (names and emails: keep it private, never commit it).`);

const { applied } = await applyMove(store, plan);
const record = plan.moveRecord;
console.log(`Moved: ${applied} writes in one transaction.`);

// Records created in the source between the plan and the commit: bring them across (at most 3 rounds).
for (let round = 1; round <= 3; round += 1) {
  const problems = await validateMove(store, target);
  if (!problems.length) { console.log('\nValidation passed: every record is in the destination.'); process.exit(0); }
  console.log(`\nCatch-up ${round}: ${problems.length} record(s) still in the source.`);
  plan = await planMove(store, options);
  if (!plan.ready) fail('Catch-up needs a decision (see the report). Run the dry run again.');
  await applyMove(store, plan);
  // One record for undo, covering the first run and every catch-up.
  for (const key of ['unassigned', 'removedMembers', 'revokedInvites', 'addedActivity']) record[key].push(...plan.moveRecord[key]);
  writeFileSync(join(folder, 'move-record.json'), JSON.stringify(toJSONSafe(record, isTs), null, 1));
}
const left = await validateMove(store, target);
console.log(left.length ? `\nStill inconsistent:\n  - ${left.join('\n  - ')}` : '\nValidation passed.');
process.exit(left.length ? 1 : 0);
