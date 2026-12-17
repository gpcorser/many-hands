// Guards the Firestore rules deploy workflow: manual only, an explicit target, and a target check
// that runs before anything is deployed. (A commented-out config once made it pick the wrong project.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const PROJECT = 'many-hands-7ebea';
const source = readFileSync('.github/workflows/deploy-firestore-rules.yml', 'utf8');
const wf = parse(source);
const steps = wf.jobs.deploy.steps;
const indexOf = (pred) => steps.findIndex(pred);

test('rules deploy is manual only (no push or other automatic trigger)', () => {
  assert.deepEqual(Object.keys(wf.on), ['workflow_dispatch']);
});

test('the target project is explicit and never read from app source', () => {
  assert.equal(wf.env.FIREBASE_PROJECT, PROJECT);
  assert.doesNotMatch(source, /firebase\.config|grep/);
  const deploy = steps[indexOf((s) => /firebase deploy/.test(s.run || ''))];
  assert.match(deploy.run, /--only firestore:rules/);
  assert.match(deploy.run, /--project "\$FIREBASE_PROJECT"/);
});

test('a target check runs first, before tests, credentials or deploy', () => {
  const check = indexOf((s) => s.name === 'Check deploy target and credentials');
  assert.equal(check, 0);
  assert.equal(steps[check].env.EXPECTED_PROJECT, PROJECT);
  assert.match(steps[check].run, /"\$FIREBASE_PROJECT" != "\$EXPECTED_PROJECT"/);
  assert.match(steps[check].run, /"\$CONFIRMED_PROJECT" != "\$EXPECTED_PROJECT"/);
  assert.ok(check < indexOf((s) => (s.uses || '').startsWith('google-github-actions/auth')));
  assert.ok(check < indexOf((s) => /firebase deploy/.test(s.run || '')));
});

test('only one deploy command, and no other project id appears', () => {
  assert.equal(steps.filter((s) => /firebase deploy/.test(s.run || '')).length, 1);
  const ids = source.match(/\b[a-z][a-z0-9-]{4,28}-(?=[a-z0-9]*\d)[a-z0-9]{5}\b/g) || [];
  assert.deepEqual([...new Set(ids)], [PROJECT]);
});

// The check itself, run as the workflow would run it (bash), with the target tampered with.
test('the target check refuses a different project, a wrong confirmation and missing credentials', { skip: process.platform === 'win32' && 'bash semantics; runs in CI' }, async () => {
  const { spawnSync } = await import('node:child_process');
  const script = steps[0].run;
  const run = (env) => spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const ok = { FIREBASE_PROJECT: PROJECT, EXPECTED_PROJECT: PROJECT, CONFIRMED_PROJECT: PROJECT, HAS_CREDENTIALS: 'true' };
  assert.equal(run(ok).status, 0);
  assert.notEqual(run({ ...ok, FIREBASE_PROJECT: 'some-other-proj' }).status, 0);
  assert.notEqual(run({ ...ok, CONFIRMED_PROJECT: 'some-other-proj' }).status, 0);
  assert.notEqual(run({ ...ok, HAS_CREDENTIALS: 'false' }).status, 0);
});
