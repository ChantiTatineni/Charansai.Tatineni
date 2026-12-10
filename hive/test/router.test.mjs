import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, isAllowed, chunk } from '../src/bridge/router.mjs';

const agents = ['security-auditor', 'qa-tester'];

test('mentions route to known agents only', () => {
  assert.deepEqual(parseMessage('@security-auditor audit auth', agents), { kind: 'agent', agent: 'security-auditor', text: 'audit auth' });
  assert.equal(parseMessage('@nobody hi', agents).kind, 'error');
});

test('commands parse, including bot-suffixed ones', () => {
  assert.deepEqual(parseMessage('/approve apr-1'), { kind: 'command', name: 'approve', arg: 'apr-1' });
  assert.deepEqual(parseMessage('/standup@HiveBot'), { kind: 'command', name: 'standup', arg: '' });
  assert.equal(parseMessage('/approve').kind, 'error');
  assert.equal(parseMessage('/rm -rf').kind, 'unknown-command');
  assert.equal(parseMessage('/start').name, 'help');
});

test('plain text goes to the Queen', () => {
  assert.deepEqual(parseMessage('how is the deploy going?'), { kind: 'chat', text: 'how is the deploy going?' });
});

test('access is closed by default', () => {
  assert.equal(isAllowed('42', []), false);
  assert.equal(isAllowed(42, ['42']), true);
  assert.equal(isAllowed('7', ['42']), false);
});

test('long replies are chunked', () => {
  const parts = chunk('line\n'.repeat(2000), 3500);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 3500));
});
