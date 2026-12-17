#!/usr/bin/env node
// Moves the single-community data into one organization. Dry run unless --apply is given.
// Full instructions: docs/migration.md
//
//   Dry run (reads only):
//     node scripts/migrate-to-orgs.mjs --project <firebase-project-id> --org-id alano-club --org-name "Alano Club" --owner-uid <UID>
//   Apply (writes a backup first, then migrates, then validates):
//     ... same flags ... --apply --confirm <firebase-project-id>
//   Validate only:        ... --validate
//   Roll back:            node scripts/migrate-to-orgs.mjs --project <id> --rollback migration-backups/<folder> --confirm <id>
//
// Credentials: against the emulator set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080. Against a real project,
// set GOOGLE_APPLICATION_CREDENTIALS to a service-account key file kept OUTSIDE this repository.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
    apply: { type: 'boolean', default: false },
    validate: { type: 'boolean', default: false },
    rollback: { type: 'string' },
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
const writing = args.apply || args.rollback;
if (writing && args.confirm !== args.project) {
  fail(`Writing needs --confirm ${args.project} (the project id again), so a copy-pasted command can't hit the wrong database.`);
}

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
};

const isTs = (v) => v instanceof Timestamp;
const makeTs = (s, n) => new Timestamp(s, n);
const options = {
  orgId: args['org-id'],
  orgName: args['org-name'],
  ownerUid: args['owner-uid'],
  projectAccess: args['project-access'],
  adminsAsOrgAdmins: !args['no-admins'],
};

function printReport(report, writes) {
  console.log(`\nOrganization: ${report.orgName} (${report.orgId}), owner ${report.ownerUid}`);
  console.log('Legacy data found:', report.legacy);
  console.log('Planned changes:', report.counts);
  console.log(`Total writes: ${writes.length}`);
  if (report.warnings.length) console.log(`\nWarnings (${report.warnings.length}):\n  - ${report.warnings.join('\n  - ')}`);
  if (report.skipped.length) console.log(`\nSkipped (${report.skipped.length}):\n  - ${report.skipped.slice(0, 50).join('\n  - ')}${report.skipped.length > 50 ? '\n  - …' : ''}`);
}

if (args.rollback) {
  const backup = fromJSONSafe(JSON.parse(readFileSync(join(args.rollback, 'backup.json'), 'utf8')), makeTs);
  const report = JSON.parse(readFileSync(join(args.rollback, 'report.json'), 'utf8'));
  const writes = planRollback(backup, report);
  console.log(`Rolling back ${writes.length} writes from ${args.rollback} …`);
  await applyPlan(store, writes);
  console.log('Rollback complete. Tasks and comments are as they were; migration-created documents are deleted.');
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

const folder = join(args['backup-dir'], `${new Date().toISOString().replace(/[:.]/g, '-')}-${args.project}`);
mkdirSync(folder, { recursive: true });
const backup = await takeBackup(store);
writeFileSync(join(folder, 'backup.json'), JSON.stringify(toJSONSafe(backup, isTs), null, 1));
writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 1));
console.log(`\nBackup written to ${folder} (contains member contact details: keep it private, never commit it).`);

await applyPlan(store, writes);
console.log(`Applied ${writes.length} writes.`);
const after = await validateMigration(store, options);
console.log(after.length ? `\nValidation found ${after.length} problem(s):\n  - ${after.join('\n  - ')}` : '\nValidation passed.');
process.exit(after.length ? 1 : 0);
