// The assistant no longer offers In progress: its prompt, and the tool list the worker gives the model.
// Pure; synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSystemPrompt } from '../src/assistant/prompt.js';
import { TOOLS } from '../worker/src/tools.js';

test('the prompt lists To Do, Waiting, Delegated and Done, and labels tasks by category', () => {
  const prompt = buildSystemPrompt({
    communityName: 'Garden Club', uid: 'me', meName: 'Pat',
    members: [{ id: 'me', name: 'Pat' }],
    issues: [{ id: 'p', title: 'Spring cleanup', status: 'open', ownerId: 'me' }],
    tasks: [
      { id: 'a', issueId: 'p', title: 'Fix the tap', status: 'waiting', delegatedTo: 'Ace Plumbing', assigneeId: 'me' },
      { id: 'b', issueId: 'p', title: 'Rake leaves', status: 'doing', assigneeId: 'me' },
    ],
  });
  assert.match(prompt, /Task categories: To Do \(not started\), Waiting .*, Delegated .*, Done\./);
  assert.match(prompt, /You can set To Do, Waiting or Done/);
  assert.match(prompt, /"Fix the tap" \[Delegated to Ace Plumbing\]/);
  assert.match(prompt, /"Rake leaves" \[To Do\]/, 'legacy In progress reads as To Do');
});

test('the worker tool list never offers In progress', () => {
  const statuses = TOOLS.flatMap((t) => t.function.parameters?.properties?.status?.enum || []);
  assert.ok(statuses.length > 0);
  assert.ok(!statuses.includes('doing'));
  const set = TOOLS.find((t) => t.function.name === 'set_my_task_status').function.parameters.properties.status.enum;
  assert.deepEqual(set, ['todo', 'waiting', 'done']);
});
