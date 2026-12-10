import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDbPath } from './helpers.mjs';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

test('CLI round trip and hook modes', () => {
  const env = { ...process.env, HIVE_DB: tempDbPath() };
  const run = (args, input) => execFileSync(process.execPath, ['--no-warnings', cli, ...args], { env, input, encoding: 'utf8' });

  assert.match(run(['remember', 'conv/style', 'Use', 'two-space', 'indent', '--pin']), /pinned/);
  assert.match(run(['recall', 'indent']), /two-space/);

  const hook = JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'x', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: {} });
  assert.equal(run(['trace', '--hook'], hook), '');
  assert.equal(run(['trace', '--hook'], 'not json'), ''); // hooks never fail the session

  const ctx = JSON.parse(run(['context', '--hook'], '{}'));
  assert.equal(ctx.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(ctx.hookSpecificOutput.additionalContext, /two-space/);

  const p = JSON.parse(run(['consensus', 'open', 'merge', '--voters', '4']));
  assert.equal(p.quorum, 3);
  for (const r of ['a', 'b', 'c']) run(['consensus', 'vote', p.id, '--voter', r, '--verdict', 'approve', '--rationale', 'ok']);
  assert.match(run(['consensus', 'tally', p.id]), /APPROVED/);
  assert.match(run(['standup', '--hours']), /Hive standup, last 24h/);
});
