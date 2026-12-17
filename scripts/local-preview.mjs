#!/usr/bin/env node
// One command for a local preview, entirely on the Firebase emulators (never a real project):
//   npm run preview:local
// It checks Java, starts the Auth + Firestore emulators, loads sample data in the OLD format,
// migrates it with the real migration script, and starts the app at http://localhost:5173/many-hands/
// Press Ctrl+C to stop everything. Nothing is kept between runs.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROJECT = 'demo-many-hands'; // "demo-" ids can only ever reach the emulators
const isWindows = process.platform === 'win32';

// Never let a production key leak into the preview's child processes.
const env = { ...process.env };
delete env.GOOGLE_APPLICATION_CREDENTIALS;

function run(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    // On Windows, npx needs a shell; the arguments here are fixed strings, joined into one command line.
    const useShell = options.shell ?? isWindows;
    const child = useShell
      ? spawn([cmd, ...args].join(' '), { stdio: 'inherit', shell: true, env, ...options })
      : spawn(cmd, args, { stdio: 'inherit', env, ...options });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args[0] || ''} exited with ${code}`))));
  });
}

if (process.argv[2] !== '--inner') {
  // ---- outer: check Java, then hand over to the emulators ----
  // java -version prints to stderr.
  const probe = spawnSync(isWindows ? 'java -version' : 'java', isWindows ? [] : ['-version'], { encoding: 'utf8', shell: isWindows });
  const version = `${probe.stdout || ''}${probe.stderr || ''}`;
  const major = Number((version.match(/version "(\d+)/) || [])[1] || 0);
  if (major < 21) {
    console.error(`
The Firebase emulators need Java 21 or newer. ${major ? `Found Java ${major}.` : 'Java was not found.'}
Install it once (PowerShell), then open a NEW terminal and run this again:

    winget install EclipseAdoptium.Temurin.21.JDK

Check with:  java -version
`);
    process.exit(1);
  }
  console.log(`Java ${major} found. Starting the emulators (project ${PROJECT})…`);
  await run('npx', ['firebase', 'emulators:exec', '--only', 'auth,firestore', '--project', PROJECT, `"node scripts/local-preview.mjs --inner"`])
    .catch(() => process.exit(1));
} else {
  // ---- inner: runs inside emulators:exec, which sets FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST ----
  if (!env.FIRESTORE_EMULATOR_HOST) {
    console.error('Refusing to run: not inside the emulators.');
    process.exit(1);
  }
  const seeded = execFileSync(process.execPath, ['scripts/seed-emulator.mjs'], { encoding: 'utf8', env });
  const owner = (seeded.match(/Gina \(owner\) UID: (\S+)/) || [])[1];
  console.log(seeded);
  await run(process.execPath, [
    'scripts/migrate-to-orgs.mjs', '--project', PROJECT, '--org-id', 'alano-club', '--org-name', 'Alano Club',
    '--owner-uid', owner, '--apply', '--confirm', PROJECT, '--backup-dir', mkdtempSync(join(tmpdir(), 'mh-preview-')),
  ], { shell: false });
  console.log(`
  Ready: open http://localhost:5173/many-hands/
  Sign in as gina@example.com (organization owner) or sam@example.com (member).
  Password for both: password123. Sign up new accounts freely; they exist only until you stop.
  Ctrl+C stops the app and the emulators.
`);
  await run('npx', ['vite', '--mode', 'emulator', '--port', '5173', '--strictPort']).catch(() => {});
}
