// Runs hive work through the Claude Agent SDK (Claude Code as a library).
// Tools that the project's settings do not already allow are routed to a human
// through the approvals table, so a phone can approve a deploy.
import { query } from '@anthropic-ai/claude-agent-sdk';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, loadConfig } from '../config.mjs';
import { requestApproval, waitFor } from '../approvals.mjs';
import { redact } from '../redact.mjs';

export function knownAgents(root = REPO_ROOT) {
  const dir = join(root, '.claude', 'agents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const m = readFileSync(join(dir, f), 'utf8').match(/^name:\s*([a-z0-9-]+)/m);
    return m ? m[1] : f.replace(/\.md$/, '');
  });
}

function describeTool(name, input) {
  if (name === 'Bash') return `Bash: ${input.command}`;
  if (input.file_path) return `${name}: ${input.file_path}`;
  return `${name}: ${JSON.stringify(input).slice(0, 300)}`;
}

export function makeRunner({ db, notifyApproval }) {
  const cfg = loadConfig().bridge || {};
  const sessions = new Map(); // chat id -> Claude session id

  async function run({ chatId, prompt, agent }) {
    const fullPrompt = agent
      ? `Use the ${agent} subagent for this task, then report its result briefly for a phone screen:\n\n${prompt}`
      : prompt;

    const canUseTool = async (toolName, input, { signal }) => {
      const action = redact(describeTool(toolName, input));
      const a = requestApproval(db, { action, details: `requested from chat ${chatId}`, requestedBy: agent || 'queen-coordinator' });
      await notifyApproval(chatId, a);
      const decided = await waitFor(db, a.id, { timeoutMs: (cfg.approvalTimeoutMinutes ?? 30) * 60_000, signal });
      return decided.status === 'approved'
        ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: `A human ${decided.status === 'denied' ? 'denied' : 'did not approve'} this action (${a.id}).` };
    };

    const options = {
      cwd: REPO_ROOT,
      settingSources: ['project'],
      model: process.env.HIVE_MODEL || cfg.model,
      permissionMode: process.env.HIVE_PERMISSION_MODE || cfg.permissionMode || 'default',
      canUseTool,
      ...(sessions.has(chatId) ? { resume: sessions.get(chatId) } : {}),
    };

    let final = null;
    for await (const msg of query({ prompt: fullPrompt, options })) {
      if (msg.session_id) sessions.set(chatId, msg.session_id);
      if (msg.type === 'result') final = msg;
    }
    if (!final) return 'No result came back from the hive.';
    if (final.subtype !== 'success') return `The run stopped early (${final.subtype}).`;
    const cost = typeof final.total_cost_usd === 'number' ? `\n\n(${final.num_turns} turns, $${final.total_cost_usd.toFixed(2)})` : '';
    return `${final.result}${cost}`;
  }

  return { run, reset: (chatId) => sessions.delete(chatId) };
}
