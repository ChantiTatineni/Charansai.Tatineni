import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDb } from './helpers.mjs';
import { thresholds, tally, openProposal, castVote, tallyProposal } from '../src/consensus.mjs';

const v = (verdict, critical = false) => ({ verdict, critical, confidence: 0.8 });

test('thresholds follow n >= 3f + 1', () => {
  assert.deepEqual(thresholds(4), { n: 4, f: 1, quorum: 3, veto: 2 });
  assert.deepEqual(thresholds(7), { n: 7, f: 2, quorum: 5, veto: 3 });
  assert.deepEqual(thresholds(3), { n: 3, f: 0, quorum: 1, veto: 1 });
  assert.throws(() => thresholds(0));
});

test('quorum of approvals approves despite one faulty rejection', () => {
  assert.equal(tally([v('approve'), v('approve'), v('approve'), v('reject')], 4).decision, 'approved');
});

test('waits for quorum', () => {
  assert.equal(tally([v('approve'), v('approve')], 4).decision, 'pending');
});

test('a single critical rejection escalates, f+1 vetoes', () => {
  assert.equal(tally([v('approve'), v('approve'), v('approve'), v('reject', true)], 4).decision, 'escalate');
  assert.equal(tally([v('approve'), v('approve'), v('reject', true), v('reject', true)], 4).decision, 'vetoed');
});

test('split vote with all votes in escalates', () => {
  assert.equal(tally([v('approve'), v('approve'), v('reject'), v('reject')], 4).decision, 'escalate');
});

test('rejection quorum rejects', () => {
  assert.equal(tally([v('reject'), v('reject'), v('reject')], 4).decision, 'rejected');
});

test('proposal lifecycle closes on a decision and refuses late votes', () => {
  const db = tempDb();
  const p = openProposal(db, { title: 'merge PR 12', ref: '12', voters: 4 });
  castVote(db, p.id, { voter: 'r1', verdict: 'approve' });
  castVote(db, p.id, { voter: 'r1', verdict: 'approve' }); // revote replaces, does not double count
  castVote(db, p.id, { voter: 'r2', verdict: 'approve' });
  assert.equal(tallyProposal(db, p.id).decision, 'pending');
  const r = castVote(db, p.id, { voter: 'r3', verdict: 'approve' });
  assert.equal(r.decision, 'approved');
  assert.throws(() => castVote(db, p.id, { voter: 'r4', verdict: 'reject' }), /closed/);
});
