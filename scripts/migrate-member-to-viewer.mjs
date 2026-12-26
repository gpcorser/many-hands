#!/usr/bin/env node
// Renames the stored role 'member' to 'viewer' (ADR-018). Dry run unless --apply is given. NOT run in production
// as part of the release: the app and the rules treat 'member' as Viewer, so this is optional tidying.
// Run it only AFTER the new rules are deployed and the new app is live (docs/deploying-rules.md).
//
//   Dry run (reads only):   node scripts/migrate-member-to-viewer.mjs --project <firebase-project-id>
//   Apply:                  ... --apply --confirm <firebase-project-id>   (writes a JSON list of changes first)
//   Roll back one run:      ... --rollback migration-backups/viewer-<time>.json --confirm <firebase-project-id>
//
// Emulator vs production is decided ONLY by FIRESTORE_EMULATOR_HOST, exactly as in migrate-to-orgs.mjs:
// a "demo-" id needs the emulator; a real id is refused while FIRESTORE_EMULATOR_HOST is set.
// Production needs GOOGLE_APPLICATION_CREDENTIALS pointing at a key kept OUTSIDE this repository.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { planViewerRename, reversePlan } from './migration/viewer.js';

const { values: args } = parseArgs({
  options: {
    project: { type: 'string' },
    apply: { type: 'boolean', default: false },
    rollback: { type: 'string' },
    confirm: { type: 'string' },
    'backup-dir': { type: 'string', default: 'migration-backups' },
  },
});
const fail = (m) => { console.error(`\n${m}\n`); process.exit(1); };

if (!args.project) fail('--project <firebase-project-id> is required.');
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const demo = args.project.startsWith('demo-');
if (demo && !emulator) fail(`"${args.project}" is an emulator-only id, but FIRESTORE_EMULATOR_HOST isn't set.`);
if (!demo && emulator) fail(`FIRESTORE_EMULATOR_HOST is set but "${args.project}" is a real project id. Use a separate terminal for production.`);
if (!emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) fail('Production needs GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key stored outside this repository.');
const writing = args.apply || args.rollback;
if (writing && args.confirm !== args.project) fail(`Writing needs --confirm ${args.project} (the project id again).`);

initializeApp(emulator ? { projectId: args.project } : { projectId: args.project, credential: applicationDefault() });
const db = getFirestore();
console.log(`Firestore: ${emulator ? `EMULATOR at ${process.env.FIRESTORE_EMULATOR_HOST}` : `REAL project ${args.project}`}`);

async function write(writes) {
  // Each write is checked against its expected "before" value inside a transaction, so a role someone changed
  // in the meantime (for example an owner promoting a member to administrator) is left alone.
  let done = 0, skipped = 0;
  for (const w of writes) {
    const ref = db.doc(w.path);
    const [field] = Object.keys(w.before);
    const changed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get(field) !== w.before[field]) return false;
      tx.update(ref, w.after);
      return true;
    });
    changed ? done++ : skipped++;
  }
  console.log(`Changed ${done}; left alone ${skipped} (no longer as expected).`);
}

if (args.rollback) {
  const saved = JSON.parse(readFileSync(args.rollback, 'utf8'));
  await write(reversePlan(saved.writes));
  process.exit(0);
}

const list = async (name) => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, data: d.data() }));
const plan = planViewerRename(await list('orgMembers'), await list('invites'));
console.log(`Memberships 'member' → 'viewer': ${plan.memberships.length}`);
console.log(`Pending invitations 'member' → 'viewer': ${plan.pendingInvites.length}`);
console.log("Owners and administrators: unchanged (nobody is promoted).");
if (!args.apply) { console.log('\nDry run: nothing written. Add --apply --confirm <project-id> to write.'); process.exit(0); }

mkdirSync(args['backup-dir'], { recursive: true });
const file = join(args['backup-dir'], `viewer-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ project: args.project, writes: plan.writes }, null, 2));
console.log(`Saved the list of changes to ${file} (use it with --rollback).`);
await write(plan.writes);
