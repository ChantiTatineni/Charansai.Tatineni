#!/usr/bin/env -S node --no-warnings
// hive-memory MCP server (stdio, newline-delimited JSON-RPC 2.0).
// Gives every agent in the hive the same memory, task board, consensus and
// approval tools without shelling out to the CLI.
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { openDb } from './db.mjs';
import * as mem from './memory.mjs';
import * as tasks from './tasks.mjs';
import * as consensus from './consensus.mjs';
import * as approvals from './approvals.mjs';
import { standup } from './report.mjs';

const SERVER = { name: 'hive-memory', version: '0.1.0' };
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const bool = (description) => ({ type: 'boolean', description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = [
  {
    name: 'memory_remember',
    description: 'Store or update a durable fact in shared hive memory. Use for decisions, conventions, schemas, gotchas; not for scratch notes.',
    inputSchema: obj({
      key: str('Short unique key, e.g. "api/auth-scheme"'), content: str('The fact itself, self-contained'),
      namespace: str('Namespace, default "global" (e.g. project or domain name)'), tags: { type: 'array', items: { type: 'string' } },
      importance: num('0..1, how much this matters (default 0.5)'), pinned: bool('Pinned memories never decay and load in every session'),
      half_life_days: num('Days for the score to halve (default 14)'), agent: str('Name of the agent recording it'),
    }, ['key', 'content']),
    run: (db, a) => mem.remember(db, { ...a, halfLifeDays: a.half_life_days }),
  },
  {
    name: 'memory_recall',
    description: 'Search shared hive memory (full-text, ranked by relevance and decayed importance). Check this before redoing research.',
    inputSchema: obj({ query: str('What to look for'), namespace: str('Limit to a namespace'), limit: num('Max results (default 8)') }, ['query']),
    run: (db, a) => mem.recall(db, a.query, { namespace: a.namespace, limit: a.limit || 8 })
      .map(({ key, namespace, content, tags, pinned, importance, score }) => ({ key, namespace, content, tags, pinned: !!pinned, importance, score: score === Infinity ? 'pinned' : +score.toFixed(3) })),
  },
  {
    name: 'memory_pin',
    description: 'Pin or unpin a memory.',
    inputSchema: obj({ key: str('Memory key'), namespace: str('Namespace'), pinned: bool('true to pin, false to unpin') }, ['key', 'pinned']),
    run: (db, a) => ({ ok: mem.setPinned(db, a.key, a.pinned, a.namespace || 'global') }),
  },
  {
    name: 'objective_create',
    description: 'Queen only: open a new objective that tasks hang off.',
    inputSchema: obj({ title: str('Objective'), description: str('Details and acceptance criteria') }, ['title']),
    run: (db, a) => tasks.createObjective(db, a),
  },
  {
    name: 'task_add',
    description: 'Add a task to the board, optionally assigned to a worker agent and depending on other tasks.',
    inputSchema: obj({
      title: str('Task title'), description: str('What done looks like'), agent: str('Worker agent name, e.g. backend-developer'),
      objective_id: str('Objective id'), depends_on: { type: 'array', items: { type: 'string' }, description: 'Task ids that must finish first' },
    }, ['title']),
    run: (db, a) => tasks.addTask(db, { ...a, objectiveId: a.objective_id, dependsOn: a.depends_on || [] }),
  },
  {
    name: 'task_update',
    description: 'Update a task status (pending, in_progress, blocked, review, done, failed) and record its result.',
    inputSchema: obj({ id: str('Task id'), status: str('New status'), result: str('Outcome, links, or blocker'), agent: str('Reassign to agent') }, ['id']),
    run: (db, a) => tasks.updateTask(db, a.id, a),
  },
  {
    name: 'task_list',
    description: 'List tasks on the board. Set ready=true for pending tasks whose dependencies are done.',
    inputSchema: obj({ status: str('Filter by status'), objective_id: str('Filter by objective'), agent: str('Filter by agent'), ready: bool('Only dispatchable tasks') }),
    run: (db, a) => (a.ready ? tasks.readyTasks(db, a.objective_id) : tasks.listTasks(db, { status: a.status, objectiveId: a.objective_id, agent: a.agent })),
  },
  {
    name: 'consensus_open',
    description: 'Open a consensus vote on a high-stakes change. n voters tolerate floor((n-1)/3) wrong reviewers.',
    inputSchema: obj({ title: str('What is being decided'), ref: str('PR number, branch or commit'), voters: num('Number of independent reviewers (default 4)') }, ['title']),
    run: (db, a) => { const p = consensus.openProposal(db, { ...a, voters: a.voters || 4 }); return { ...p, ...consensus.thresholds(p.voters) }; },
  },
  {
    name: 'consensus_vote',
    description: 'Cast an independent review vote. Do not look at other votes before voting.',
    inputSchema: obj({
      proposal_id: str('Proposal id'), voter: str('Unique voter id, e.g. reviewer-security'), lens: str('Review lens'),
      verdict: { type: 'string', enum: ['approve', 'reject'] }, confidence: num('0..1'),
      critical: bool('true only for a blocking defect: security hole, data loss, broken build'), rationale: str('Evidence for the verdict'),
    }, ['proposal_id', 'voter', 'verdict', 'rationale']),
    run: (db, a) => { const r = consensus.castVote(db, a.proposal_id, a); return { decision: r.decision, reason: r.reason, received: r.received, quorum: r.quorum }; },
  },
  {
    name: 'consensus_tally',
    description: 'Tally a consensus proposal: approved, rejected, vetoed, escalate (human decides) or pending.',
    inputSchema: obj({ proposal_id: str('Proposal id'), close: bool('Close voting now') }, ['proposal_id']),
    run: (db, a) => consensus.tallyProposal(db, a.proposal_id, { close: !!a.close }),
  },
  {
    name: 'approval_request',
    description: 'Ask a human to approve an action (production deploy, destructive migration, force push). Returns an id to poll.',
    inputSchema: obj({ action: str('The exact action'), details: str('Why, risk, rollback plan'), requested_by: str('Agent name') }, ['action']),
    run: (db, a) => approvals.requestApproval(db, { action: a.action, details: a.details, requestedBy: a.requested_by }),
  },
  {
    name: 'approval_status',
    description: 'Check whether a human approved, denied, or has not yet answered an approval request.',
    inputSchema: obj({ id: str('Approval id') }, ['id']),
    run: (db, a) => approvals.getApproval(db, a.id) ?? { error: 'not found' },
  },
  {
    name: 'hive_standup',
    description: 'Status report: done, in progress, blocked, votes and approvals.',
    inputSchema: obj({ hours: num('Look-back window in hours (default 24)') }),
    run: (db, a) => standup(db, { sinceHours: a.hours || 24 }),
  },
];

export function handle(db, msg) {
  const { id, method, params = {} } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  switch (method) {
    case 'initialize': {
      const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
      return reply({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER,
        instructions: 'Shared memory and coordination for the hive. Recall before you research; remember decisions; update your task when you finish.' });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(-32602, `unknown tool ${params.name}`);
      try {
        const result = tool.run(db, params.arguments || {});
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        return reply({ content: [{ type: 'text', text }] });
      } catch (err) {
        return reply({ content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true });
      }
    }
    default:
      if (id === undefined) return null; // notification
      return fail(-32601, `method not found: ${method}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n');
      return;
    }
    const res = handle(db, msg);
    if (res) process.stdout.write(JSON.stringify(res) + '\n');
  });
}
