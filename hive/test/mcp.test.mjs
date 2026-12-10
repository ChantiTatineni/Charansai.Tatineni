import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDbPath } from './helpers.mjs';

const server = fileURLToPath(new URL('../src/mcp-server.mjs', import.meta.url));

function rpcSession(env) {
  const child = spawn(process.execPath, ['--no-warnings', server], { env: { ...process.env, ...env } });
  let buf = '';
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) > -1) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
    }
  });
  let id = 0;
  const call = (method, params) => new Promise((resolve) => {
    const n = ++id;
    waiting.set(n, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
  const notify = (method) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  return { call, notify, close: () => child.kill() };
}

test('MCP server speaks the protocol over stdio', async () => {
  const s = rpcSession({ HIVE_DB: tempDbPath() });
  try {
    const init = await s.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.equal(init.result.serverInfo.name, 'hive-memory');
    s.notify('notifications/initialized');

    const list = await s.call('tools/list', {});
    const names = list.result.tools.map((t) => t.name);
    assert.ok(names.includes('memory_recall') && names.includes('consensus_vote') && names.includes('approval_request'));

    await s.call('tools/call', { name: 'memory_remember', arguments: { key: 'deploy/target', content: 'Site deploys to Netlify from main', pinned: true } });
    const rec = await s.call('tools/call', { name: 'memory_recall', arguments: { query: 'netlify' } });
    const hits = JSON.parse(rec.result.content[0].text);
    assert.equal(hits[0].key, 'deploy/target');
    assert.equal(hits[0].score, 'pinned');

    const bad = await s.call('tools/call', { name: 'task_update', arguments: { id: 'nope' } });
    assert.equal(bad.result.isError, true);
    const unknown = await s.call('nope/method', {});
    assert.equal(unknown.error.code, -32601);
  } finally {
    s.close();
  }
});
