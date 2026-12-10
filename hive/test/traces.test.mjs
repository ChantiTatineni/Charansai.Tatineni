import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tempDb } from './helpers.mjs';
import { recordHook, signatureFor, mineSequences, writeDrafts } from '../src/traces.mjs';
import { redact } from '../src/redact.mjs';

test('signatures generalise tool calls', () => {
  assert.equal(signatureFor('Bash', { command: 'NODE_ENV=test npm test -- --watch' }), 'Bash(npm test)');
  assert.equal(signatureFor('Bash', { command: '/usr/bin/git commit -m "x"' }), 'Bash(git commit)');
  assert.equal(signatureFor('Edit', { file_path: 'src/a.ts' }), 'Edit(.ts)');
  assert.equal(signatureFor('Agent', { subagent_type: 'qa-tester' }), 'Agent(qa-tester)');
});

test('redaction removes common secret shapes', () => {
  const s = redact('curl -H "Authorization: Bearer abcdefghijklmnop" https://x?api_key=SECRET123 ghp_abcdefghijklmnopqrstuvwxyz0123 password=hunter2');
  assert.doesNotMatch(s, /abcdefghijklmnop|SECRET123|ghp_|hunter2/);
});

test('hook events are recorded with redacted summaries', () => {
  const db = tempDb();
  recordHook(db, { hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Bash', tool_input: { command: 'export TOKEN=abc123456 && npm test' }, tool_response: {} });
  const row = db.prepare('SELECT * FROM traces').get();
  assert.equal(row.signature, 'Bash(export)');
  assert.doesNotMatch(row.summary, /abc123456/);
  assert.equal(row.success, 1);
});

test('mining finds a workflow repeated across sessions and writes a draft', () => {
  const db = tempDb();
  const flow = [
    ['Bash', { command: 'npm test' }], ['Edit', { file_path: 'a.js' }], ['Bash', { command: 'npm run lint' }], ['Bash', { command: 'git commit -m x' }],
  ];
  for (const s of ['a', 'b', 'c']) {
    recordHook(db, { hook_event_name: 'PostToolUse', session_id: s, tool_name: 'Read', tool_input: { file_path: `${s}.md` } });
    for (const [tool, input] of flow) recordHook(db, { hook_event_name: 'PostToolUse', session_id: s, tool_name: tool, tool_input: input });
  }
  recordHook(db, { hook_event_name: 'PostToolUse', session_id: 'd', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  const found = mineSequences(db, { minSessions: 3, minLength: 3, maxLength: 6 });
  assert.ok(found.length >= 1);
  assert.equal(found[0].signature, 'Read(.md) -> Bash(npm test) -> Edit(.js) -> Bash(npm run) -> Bash(git commit)');
  assert.equal(found[0].sessions, 3);
  const dir = mkdtempSync(join(tmpdir(), 'drafts-'));
  const files = writeDrafts(db, found, { dir });
  assert.ok(existsSync(files[0]));
  assert.match(readFileSync(files[0], 'utf8'), /seen in 3 sessions/);
});
