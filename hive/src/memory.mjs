// Shared memory with pinning and time decay.
//
// score = importance * 0.5^(age / half_life) + usage bonus, where age is measured
// from the later of the last update and the last access. Pinned memories never
// decay and are always loaded into a new session's context.
import { now } from './db.mjs';
import { loadConfig } from './config.mjs';

const DAY = 86_400_000;

export function effectiveScore(m, at = now()) {
  if (m.pinned) return Infinity;
  const ref = Math.max(m.updated_at, m.last_accessed_at);
  const ageDays = Math.max(0, (at - ref) / DAY);
  const decay = Math.pow(0.5, ageDays / (m.half_life_days || 14));
  const usage = Math.min(0.3, 0.05 * Math.log2(1 + (m.access_count || 0)));
  return m.importance * decay + usage;
}

export function remember(db, { key, content, namespace = 'global', tags = [], importance = 0.5, pinned = false, halfLifeDays, agent }) {
  if (!key || !content) throw new Error('remember needs a key and content');
  const t = now();
  const hl = halfLifeDays ?? loadConfig().memory?.defaultHalfLifeDays ?? 14;
  const tagStr = Array.isArray(tags) ? tags.join(',') : String(tags || '');
  db.prepare(`
    INSERT INTO memories (namespace, key, content, tags, importance, pinned, half_life_days, source_agent, created_at, updated_at, last_accessed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(namespace, key) DO UPDATE SET
      content = excluded.content, tags = excluded.tags, importance = excluded.importance,
      pinned = MAX(memories.pinned, excluded.pinned), half_life_days = excluded.half_life_days,
      source_agent = excluded.source_agent, updated_at = excluded.updated_at
  `).run(namespace, key, content, tagStr, clamp(importance), pinned ? 1 : 0, hl, agent ?? null, t, t, t);
  return get(db, key, namespace);
}

export function get(db, key, namespace = 'global') {
  return db.prepare('SELECT * FROM memories WHERE namespace = ? AND key = ?').get(namespace, key) ?? null;
}

export function setPinned(db, key, pinned, namespace = 'global') {
  const r = db.prepare('UPDATE memories SET pinned = ?, updated_at = ? WHERE namespace = ? AND key = ?')
    .run(pinned ? 1 : 0, now(), namespace, key);
  return r.changes > 0;
}

export function forget(db, key, namespace = 'global') {
  return db.prepare('DELETE FROM memories WHERE namespace = ? AND key = ?').run(namespace, key).changes > 0;
}

function ftsQuery(text) {
  const words = String(text).toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
  return words.map((w) => `"${w}"*`).join(' OR ');
}

// Full-text search ranked by relevance and decayed score. Touches what it returns.
export function recall(db, query, { namespace, limit = 8, touch = true } = {}) {
  const at = now();
  let rows;
  const q = ftsQuery(query || '');
  if (q) {
    rows = db.prepare(`
      SELECT m.*, bm25(memories_fts) AS rank FROM memories_fts
      JOIN memories m ON m.id = memories_fts.rowid
      WHERE memories_fts MATCH ? ${namespace ? 'AND m.namespace = ?' : ''}
      LIMIT 200
    `).all(...(namespace ? [q, namespace] : [q]));
  } else {
    rows = db.prepare(`SELECT *, 0 AS rank FROM memories ${namespace ? 'WHERE namespace = ?' : ''}`)
      .all(...(namespace ? [namespace] : []));
  }
  const scored = rows.map((r) => {
    const s = effectiveScore(r, at);
    const relevance = 1 / (1 + Math.max(0, r.rank + 10)); // bm25 is negative; lower is better
    return { ...r, score: s, relevance, total: (s === Infinity ? 2 : s) + relevance };
  });
  scored.sort((a, b) => b.total - a.total);
  const out = scored.slice(0, limit);
  if (touch && out.length) {
    const stmt = db.prepare('UPDATE memories SET last_accessed_at = ?, access_count = access_count + 1 WHERE id = ?');
    for (const m of out) stmt.run(at, m.id);
  }
  return out;
}

export function pinned(db, limit = 50) {
  return db.prepare('SELECT * FROM memories WHERE pinned = 1 ORDER BY importance DESC, updated_at DESC LIMIT ?').all(limit);
}

export function recent(db, limit = 10) {
  const at = now();
  return db.prepare('SELECT * FROM memories WHERE pinned = 0').all()
    .map((m) => ({ ...m, score: effectiveScore(m, at) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Remove unpinned memories whose decayed score fell below the threshold.
export function decay(db, { threshold, dryRun = false } = {}) {
  const th = threshold ?? loadConfig().memory?.pruneThreshold ?? 0.05;
  const at = now();
  const doomed = db.prepare('SELECT * FROM memories WHERE pinned = 0').all()
    .filter((m) => effectiveScore(m, at) < th);
  if (!dryRun) {
    const del = db.prepare('DELETE FROM memories WHERE id = ?');
    for (const m of doomed) del.run(m.id);
  }
  return doomed;
}

function clamp(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1, Math.max(0, n));
}
