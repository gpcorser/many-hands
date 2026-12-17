#!/usr/bin/env node
// Moves the single-community data into one organization. Dry run unless --apply is given.
// Full instructions: docs/migration.md
//
//   Dry run (reads only):
//     node scripts/migrate-to-orgs.mjs --project <firebase-project-id> --org-id alano-club --org-name "Alano Club" --owner-uid <UID>
//   Apply (writes a backup first, then migrates, then validates):
//     ... same flags ... --apply --confirm <firebase-project-id>
//   Catch-up after the new rules are live (moves stragglers, never adds people):  ... --content-only --apply --confirm <id>
//   Validate only:        ... --validate
//   Find a UID (reads):   node scripts/migrate-to-orgs.mjs --project <id> --find-uid you@example.com
//   Snapshot (reads):     node scripts/migrate-to-orgs.mjs --project <id> --backup-only
//   Roll back one run:    node scripts/migrate-to-orgs.mjs --project <id> --rollback migration-backups/<folder> --confirm <id>
//                         (add --rollback-mode exact to restore tasks/comments byte-for-byte, losing later edits)
//
// Emulator vs production is decided ONLY by FIRESTORE_EMULATOR_HOST, and the two are kept apart:
//   - a "demo-" project id is refused unless FIRESTORE_EMULATOR_HOST is set;
//   - a real project id is refused while FIRESTORE_EMULATOR_HOST is set.
//
// Credentials: against the emulator set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080. Against a real project,
// set GOOGLE_APPLICATION_CREDENTIALS to a service-account key file kept OUTSIDE this repository.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import {
  applyPlan, checkOptions, fromJSONSafe, planMigration, planRollback, takeBackup, toJSONSafe, validateMigration,
} from './migration/core.js';

const { values: args } = parseArgs({
  options: {
    project: { type: 'string' },
    'org-id': { type: 'string' },
    'org-name': { type: 'string' },
    'owner-uid': { type: 'string' },
    'project-access': { type: 'string', default: 'all' },
    'no-admins': { type: 'boolean', default: false },
    'content-only': { type: 'boolean', default: false },
    'rollback-mode': { type: 'string', default: 'undo' },
    apply: { type: 'boolean', default: false },
    validate: { type: 'boolean', default: false },
    rollback: { type: 'string' },
    confirm: { type: 'string' },
    'backup-dir': { type: 'string', default: 'migration-backups' },
    'find-uid': { type: 'string' },
    'backup-only': { type: 'boolean', default: false },
  },
});

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

if (!args.project) fail('--project <firebase-project-id> is required.');
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const demo = args.project.startsWith('demo-');
if (demo && !emulator) fail(`"${args.project}" is an emulator-only project id, but FIRESTORE_EMULATOR_HOST isn't set. Start the emulators and set it (see docs/local-preview.md).`);
if (!demo && emulator) fail(`FIRESTORE_EMULATOR_HOST is set (${process.env.FIRESTORE_EMULATOR_HOST}) but "${args.project}" is a real project id. Use a separate terminal without FIRESTORE_EMULATOR_HOST for production.`);
if (emulator && process.env.GOOGLE_APPLICATION_CREDENTIALS) console.log('Note: GOOGLE_APPLICATION_CREDENTIALS is ignored while using the emulator.');
if (!emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) fail('Production needs GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key stored outside this repository.');
if (!['undo', 'exact'].includes(args['rollback-mode'])) fail('--rollback-mode must be "undo" or "exact".');
const writing = args.apply || args.rollback;
if (writing && args.confirm !== args.project) {
  fail(`Writing needs --confirm ${args.project} (the project id again), so a copy-pasted command can't hit the wrong database.`);
}

// On the emulator, no credentials are used at all.
initializeApp(emulator ? { projectId: args.project } : { projectId: args.project, credential: applicationDefault() });
const db = getFirestore();
console.log(`Firestore: ${emulator ? `EMULATOR at ${process.env.FIRESTORE_EMULATOR_HOST}` : `REAL project ${args.project}`}`);

const store = {
  async list(name) {
    const snap = await db.collection(name).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  },
  async get(path) {
    const snap = await db.doc(path).get();
    return snap.exists ? snap.data() : null;
  },
  async commit(writes) {
    const batch = db.batch();
    for (const w of writes) {
      const ref = db.doc(w.path);
      if (w.type === 'set') batch.set(ref, w.data);
      else if (w.type === 'update') batch.update(ref, w.data);
      else if (w.type === 'delete') batch.delete(ref);
    }
    await batch.commit();
  },
  serverTimestamp: () => FieldValue.serverTimestamp(),
  deleteField: () => FieldValue.delete(),
};

const isTs = (v) => v instanceof Timestamp;
const makeTs = (s, n) => new Timestamp(s, n);
const options = {
  orgId: args['org-id'],
  orgName: args['org-name'],
  ownerUid: args['owner-uid'],
  projectAccess: args['project-access'],
  adminsAsOrgAdmins: !args['no-admins'],
  contentOnly: args['content-only'],
};

function printReport(report, writes) {
  console.log(`\nOrganization: ${report.orgName} (${report.orgId}), owner ${report.ownerUid}`);
  console.log('Legacy data found:', report.legacy);
  console.log('Planned changes:', report.counts);
  console.log(`Total writes: ${writes.length}`);
  if (report.warnings.length) console.log(`\nWarnings (${report.warnings.length}):\n  - ${report.warnings.join('\n  - ')}`);
  if (report.skipped.length) console.log(`\nSkipped (${report.skipped.length}):\n  - ${report.skipped.slice(0, 50).join('\n  - ')}${report.skipped.length > 50 ? '\n  - …' : ''}`);
}

// Backups hold members' contact details. Inside this repository they may only go in the git-ignored
// migration-backups/ folder; anywhere outside the repository is fine.
function backupFolder(suffix = '') {
  const backupRoot = resolve(args['backup-dir']);
  const repoRoot = resolve('.');
  const insideRepo = backupRoot === repoRoot || backupRoot.startsWith(repoRoot + sep);
  if (insideRepo && !(backupRoot + sep).startsWith(resolve('migration-backups') + sep)) {
    fail(`--backup-dir ${args['backup-dir']} is inside the repository but not in migration-backups/, so it could be committed. Use migration-backups/ or a folder outside the repository.`);
  }
  const folder = join(args['backup-dir'], `${new Date().toISOString().replace(/[:.]/g, '-')}-${args.project}${suffix}`);
  mkdirSync(folder, { recursive: true });
  return folder;
}

// Read-only: which UID belongs to this email? Prints only the matching profile(s).
if (args['find-uid']) {
  const wanted = args['find-uid'].trim().toLowerCase();
  const matches = (await store.list('members')).filter(({ data }) => String(data.email || '').trim().toLowerCase() === wanted);
  if (!matches.length) console.log(`\nNo profile in members/ has the email ${wanted}. Check Firebase console > Authentication > Users instead.`);
  for (const { id, data } of matches) console.log(`\nUID ${id}  name "${data.name || ''}"  admin: ${Boolean(await store.get(`admins/${id}`))}  removed: ${Boolean(await store.get(`bans/${id}`))}`);
  process.exit(matches.length === 1 ? 0 : 1);
}

// Read-only: a snapshot of every collection the migration reads or changes. Writes nothing to Firestore.
if (args['backup-only']) {
  const folder = backupFolder('-snapshot');
  const backup = await takeBackup(store);
  writeFileSync(join(folder, 'backup.json'), JSON.stringify(toJSONSafe(backup, isTs), null, 1));
  const sizes = Object.fromEntries(Object.entries(backup.collections).map(([k, v]) => [k, v.length]));
  console.log(`\nSnapshot written to ${folder} (contains member contact details: keep it private, never commit it).`);
  console.log('Documents per collection:', sizes);
  process.exit(0);
}

if (args.rollback) {
  const backup = fromJSONSafe(JSON.parse(readFileSync(join(args.rollback, 'backup.json'), 'utf8')), makeTs);
  const report = JSON.parse(readFileSync(join(args.rollback, 'report.json'), 'utf8'));
  const { writes, notes } = await planRollback(store, backup, report, { mode: args['rollback-mode'] });
  console.log(`Rolling back (${args['rollback-mode']}) ${writes.length} writes from ${args.rollback} …`);
  const { applied, missing } = await applyPlan(store, writes);
  console.log(`Rollback complete: ${applied} writes.${missing.length ? ` ${missing.length} documents no longer existed: ${missing.join(', ')}` : ''}`);
  notes.forEach((n) => console.log(`Note: ${n}`));
  console.log('Remember to redeploy the PREVIOUS firestore.rules and app build too (see docs/migration.md).');
  process.exit(0);
}

const problems = checkOptions(options);
if (problems.length) fail(problems.join('\n'));

if (args.validate) {
  const issues = await validateMigration(store, options);
  console.log(issues.length ? `\nValidation found ${issues.length} problem(s):\n  - ${issues.join('\n  - ')}` : '\nValidation passed.');
  process.exit(issues.length ? 1 : 0);
}

const { writes, report } = await planMigration(store, options);
printReport(report, writes);

if (!args.apply) {
  console.log('\nDRY RUN: nothing was written. Add --apply --confirm <project-id> to run it.');
  process.exit(0);
}

const folder = backupFolder();
const backup = await takeBackup(store);
writeFileSync(join(folder, 'backup.json'), JSON.stringify(toJSONSafe(backup, isTs), null, 1));
writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 1));
console.log(`\nBackup written to ${folder} (contains member contact details: keep it private, never commit it).`);

const { applied, missing } = await applyPlan(store, writes);
console.log(`Applied ${applied} writes.`);
if (missing.length) {
  console.log(`${missing.length} document(s) were deleted by someone during the run and were skipped: ${missing.join(', ')}`);
  report.deletedDuringRun = missing;
  writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 1));
}
const after = await validateMigration(store, options);
console.log(after.length ? `\nValidation found ${after.length} problem(s):\n  - ${after.join('\n  - ')}` : '\nValidation passed.');
process.exit(after.length ? 1 : 0);
