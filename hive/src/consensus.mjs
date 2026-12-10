// Byzantine-fault-tolerant quorum voting for high-stakes decisions.
//
// With n independent reviewers the hive tolerates f = floor((n - 1) / 3) faulty
// or mistaken voters. A decision needs a quorum of 2f + 1 matching votes, so any
// two quorums share at least one honest voter. A critical rejection (for example
// a security finding) from f + 1 voters vetoes outright, since at least one of
// them is honest; fewer critical rejections escalate the decision to a human.
//
// This is quorum voting among independent agent reviews, not a networked BFT
// replication protocol: the "faults" it tolerates are reviewers that are wrong.
import { now, newId } from './db.mjs';

export function thresholds(n) {
  if (!Number.isInteger(n) || n < 1) throw new Error('voter count must be a positive integer');
  const f = Math.floor((n - 1) / 3);
  return { n, f, quorum: 2 * f + 1, veto: f + 1 };
}

// Pure tally; votes: [{ verdict: 'approve'|'reject', critical, confidence }]
export function tally(votes, n = votes.length) {
  const { f, quorum, veto } = thresholds(n);
  const approvals = votes.filter((v) => v.verdict === 'approve').length;
  const rejections = votes.filter((v) => v.verdict === 'reject').length;
  const critical = votes.filter((v) => v.verdict === 'reject' && v.critical).length;
  const meanConfidence = votes.length ? votes.reduce((s, v) => s + (Number(v.confidence) || 0), 0) / votes.length : 0;
  const base = { n, f, quorum, received: votes.length, approvals, rejections, critical, meanConfidence: +meanConfidence.toFixed(3) };

  if (critical >= veto) return { ...base, decision: 'vetoed', reason: `${critical} critical rejection(s) reached the veto threshold of ${veto}` };
  if (votes.length < quorum) return { ...base, decision: 'pending', reason: `${votes.length}/${quorum} votes needed for quorum` };
  if (critical > 0 && approvals >= quorum) return { ...base, decision: 'escalate', reason: 'quorum approved but a critical rejection stands; a human must decide' };
  if (approvals >= quorum) return { ...base, decision: 'approved', reason: `${approvals} approvals reached quorum ${quorum}` };
  if (rejections >= quorum) return { ...base, decision: 'rejected', reason: `${rejections} rejections reached quorum ${quorum}` };
  if (votes.length >= n) return { ...base, decision: 'escalate', reason: 'all votes are in without a quorum; a human must decide' };
  return { ...base, decision: 'pending', reason: 'no quorum yet' };
}

export function openProposal(db, { title, ref = null, voters = 4 }) {
  thresholds(voters);
  const id = newId('prop');
  db.prepare('INSERT INTO proposals (id, title, ref, voters, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, title, ref, voters, now());
  return db.prepare('SELECT * FROM proposals WHERE id = ?').get(id);
}

export function castVote(db, proposalId, { voter, lens = null, verdict, confidence = 0.5, critical = false, rationale = '' }) {
  const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId);
  if (!p) throw new Error(`no proposal ${proposalId}`);
  if (p.status !== 'open') throw new Error(`proposal ${proposalId} is ${p.status}`);
  if (!['approve', 'reject'].includes(verdict)) throw new Error('verdict must be approve or reject');
  if (!voter) throw new Error('a vote needs a voter id');
  db.prepare(`INSERT INTO votes (proposal_id, voter, lens, verdict, confidence, critical, rationale, ts)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(proposal_id, voter) DO UPDATE SET lens = excluded.lens, verdict = excluded.verdict,
                confidence = excluded.confidence, critical = excluded.critical, rationale = excluded.rationale, ts = excluded.ts`)
    .run(proposalId, voter, lens, verdict, Number(confidence) || 0, critical ? 1 : 0, rationale, now());
  return tallyProposal(db, proposalId);
}

export function tallyProposal(db, proposalId, { close = false } = {}) {
  const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId);
  if (!p) throw new Error(`no proposal ${proposalId}`);
  const votes = db.prepare('SELECT * FROM votes WHERE proposal_id = ? ORDER BY ts').all(proposalId);
  const result = { proposal: p, ...tally(votes, p.voters), votes };
  if (close || ['approved', 'rejected', 'vetoed'].includes(result.decision)) {
    db.prepare('UPDATE proposals SET status = ?, outcome = ?, closed_at = ? WHERE id = ? AND status = ?')
      .run('closed', result.decision, now(), proposalId, 'open');
  }
  return result;
}
