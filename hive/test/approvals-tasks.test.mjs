import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDb } from './helpers.mjs';
import * as approvals from '../src/approvals.mjs';
import * as tasks from '../src/tasks.mjs';
import { standup, sessionContext } from '../src/report.mjs';

test('approval is decided once and waitFor sees it', async () => {
  const db = tempDb();
  const a = approvals.requestApproval(db, { action: 'netlify deploy --prod', requestedBy: 'devops-engineer' });
  setTimeout(() => approvals.decide(db, a.id, 'approved', 'phone'), 50);
  const done = await approvals.waitFor(db, a.id, { pollMs: 10, timeoutMs: 2000 });
  assert.equal(done.status, 'approved');
  assert.throws(() => approvals.decide(db, a.id, 'denied', 'x'), /already approved/);
});

test('unanswered approvals expire', async () => {
  const db = tempDb();
  const a = approvals.requestApproval(db, { action: 'drop table' });
  const done = await approvals.waitFor(db, a.id, { pollMs: 5, timeoutMs: 20 });
  assert.equal(done.status, 'expired');
});

test('ready tasks respect dependencies', () => {
  const db = tempDb();
  const o = tasks.createObjective(db, { title: 'login' });
  const spec = tasks.addTask(db, { title: 'spec', objectiveId: o.id, agent: 'sparc-specifier' });
  const api = tasks.addTask(db, { title: 'api', objectiveId: o.id, dependsOn: [spec.id] });
  const ui = tasks.addTask(db, { title: 'ui', objectiveId: o.id, dependsOn: [spec.id] });
  assert.deepEqual(tasks.readyTasks(db, o.id).map((t) => t.title), ['spec']);
  tasks.updateTask(db, spec.id, { status: 'done' });
  assert.deepEqual(tasks.readyTasks(db, o.id).map((t) => t.id).sort(), [api.id, ui.id].sort());
  assert.throws(() => tasks.updateTask(db, api.id, { status: 'finished' }), /unknown status/);
});

test('standup and session context render', () => {
  const db = tempDb();
  const t = tasks.addTask(db, { title: 'ship it', agent: 'devops-engineer' });
  tasks.updateTask(db, t.id, { status: 'blocked', result: 'waiting on DNS' });
  approvals.requestApproval(db, { action: 'deploy prod' });
  const s = standup(db);
  assert.match(s, /Blocked or failed[\s\S]*ship it/);
  assert.match(s, /Pending approvals[\s\S]*deploy prod/);
  assert.match(sessionContext(db), /Open tasks[\s\S]*ship it/);
});
