import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDb } from './helpers.mjs';
import * as mem from '../src/memory.mjs';

const DAY = 86_400_000;

test('remember upserts and recall finds by full text', () => {
  const db = tempDb();
  mem.remember(db, { key: 'api/auth', content: 'Auth uses short-lived JWT access tokens with refresh rotation', importance: 0.9 });
  mem.remember(db, { key: 'db/engine', content: 'Primary database is Postgres 16' });
  mem.remember(db, { key: 'api/auth', content: 'Auth uses opaque session tokens stored server side', importance: 0.9 });
  const hits = mem.recall(db, 'auth tokens');
  assert.equal(hits[0].key, 'api/auth');
  assert.match(hits[0].content, /opaque session/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM memories').get().n, 2);
});

test('recall touches what it returns', () => {
  const db = tempDb();
  mem.remember(db, { key: 'k', content: 'touch me' });
  mem.recall(db, 'touch');
  assert.equal(mem.get(db, 'k').access_count, 1);
});

test('effective score halves every half-life and pinned never decays', () => {
  const t0 = Date.now();
  const base = { importance: 0.8, half_life_days: 10, updated_at: t0, last_accessed_at: t0, access_count: 0, pinned: 0 };
  assert.ok(Math.abs(mem.effectiveScore(base, t0) - 0.8) < 1e-9);
  assert.ok(Math.abs(mem.effectiveScore(base, t0 + 10 * DAY) - 0.4) < 1e-9);
  assert.equal(mem.effectiveScore({ ...base, pinned: 1 }, t0 + 1000 * DAY), Infinity);
});

test('decay prunes stale unpinned memories only', () => {
  const db = tempDb();
  mem.remember(db, { key: 'old', content: 'stale fact', importance: 0.5 });
  mem.remember(db, { key: 'rule', content: 'pinned rule', importance: 0.5, pinned: true });
  mem.remember(db, { key: 'fresh', content: 'fresh fact', importance: 0.5 });
  const long = Date.now() - 200 * DAY;
  db.prepare("UPDATE memories SET updated_at = ?, last_accessed_at = ? WHERE key IN ('old', 'rule')").run(long, long);
  assert.deepEqual(mem.decay(db, { dryRun: true }).map((m) => m.key), ['old']);
  assert.equal(mem.get(db, 'old').key, 'old');
  mem.decay(db);
  assert.equal(mem.get(db, 'old'), null);
  assert.ok(mem.get(db, 'rule'));
  assert.ok(mem.get(db, 'fresh'));
});

test('namespaces keep the same key apart', () => {
  const db = tempDb();
  mem.remember(db, { key: 'stack', content: 'react', namespace: 'web' });
  mem.remember(db, { key: 'stack', content: 'go', namespace: 'api' });
  assert.equal(mem.recall(db, 'stack', { namespace: 'api' })[0].content, 'go');
});
