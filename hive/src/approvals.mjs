// Human approval gate: agents request, a person approves from the CLI or chat.
import { now, newId } from './db.mjs';

export function requestApproval(db, { action, details = '', requestedBy = null }) {
  if (!action) throw new Error('an approval needs an action');
  const id = newId('apr');
  db.prepare('INSERT INTO approvals (id, action, details, requested_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, action, details, requestedBy, now());
  return getApproval(db, id);
}

export function getApproval(db, id) {
  return db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) ?? null;
}

export function decide(db, id, decision, decidedBy) {
  if (!['approved', 'denied'].includes(decision)) throw new Error('decision must be approved or denied');
  const r = db.prepare("UPDATE approvals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
    .run(decision, decidedBy ?? 'unknown', now(), id);
  if (!r.changes) {
    const a = getApproval(db, id);
    throw new Error(a ? `approval ${id} is already ${a.status}` : `no approval ${id}`);
  }
  return getApproval(db, id);
}

export function listApprovals(db, { status = 'pending' } = {}) {
  return status === 'all'
    ? db.prepare('SELECT * FROM approvals ORDER BY created_at DESC LIMIT 100').all()
    : db.prepare('SELECT * FROM approvals WHERE status = ? ORDER BY created_at').all(status);
}

export function unnotified(db) {
  return db.prepare("SELECT * FROM approvals WHERE status = 'pending' AND notified = 0 ORDER BY created_at").all();
}

export function markNotified(db, id) {
  db.prepare('UPDATE approvals SET notified = 1 WHERE id = ?').run(id);
}

export function expire(db, id) {
  db.prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE id = ? AND status = 'pending'").run(now(), id);
}

// Polls until the approval is decided or the timeout passes (then it expires).
export async function waitFor(db, id, { timeoutMs = 30 * 60_000, pollMs = 2000, signal } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const a = getApproval(db, id);
    if (!a) throw new Error(`no approval ${id}`);
    if (a.status !== 'pending') return a;
    if (Date.now() >= deadline || signal?.aborted) {
      expire(db, id);
      return getApproval(db, id);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
