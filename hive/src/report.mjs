// Status reports: the session context block and the /standup report.
import { pinned, recent } from './memory.mjs';
import { listTasks, listObjectives } from './tasks.mjs';
import { listApprovals } from './approvals.mjs';
import { loadConfig } from './config.mjs';

const fmtTime = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + 'Z';

export function sessionContext(db) {
  const cfg = loadConfig().memory || {};
  const pins = pinned(db, cfg.contextPinnedLimit ?? 20);
  const rec = recent(db, cfg.contextRecentLimit ?? 10);
  const open = listTasks(db).filter((t) => !['done', 'failed'].includes(t.status));
  const approvals = listApprovals(db);
  const out = ['# Hive memory (loaded at session start)'];
  if (pins.length) out.push('', '## Pinned', ...pins.map((m) => `- [${m.namespace}/${m.key}] ${m.content}`));
  if (rec.length) out.push('', '## Recent context (decaying)', ...rec.map((m) => `- [${m.namespace}/${m.key}] ${m.content} (score ${m.score.toFixed(2)})`));
  if (open.length) out.push('', '## Open tasks', ...open.slice(0, 20).map((t) => `- ${t.id} [${t.status}] ${t.title}${t.agent ? ' -> ' + t.agent : ''}`));
  if (approvals.length) out.push('', '## Pending approvals', ...approvals.map((a) => `- ${a.id}: ${a.action}`));
  if (out.length === 1) out.push('', 'Memory is empty. Record durable facts with `hive remember` or the hive-memory MCP tools.');
  return out.join('\n');
}

export function standup(db, { sinceHours = 24 } = {}) {
  const since = Date.now() - sinceHours * 3_600_000;
  const tasks = listTasks(db);
  const doneRecently = tasks.filter((t) => t.status === 'done' && t.updated_at >= since);
  const inProgress = tasks.filter((t) => t.status === 'in_progress');
  const blocked = tasks.filter((t) => ['blocked', 'failed'].includes(t.status));
  const review = tasks.filter((t) => t.status === 'review');
  const objectives = listObjectives(db, { status: 'active' });
  const approvals = listApprovals(db);
  const proposals = db.prepare("SELECT * FROM proposals WHERE created_at >= ? OR status = 'open' ORDER BY created_at DESC").all(since);
  const toolCalls = db.prepare("SELECT COUNT(*) AS n, SUM(success = 0) AS failed FROM traces WHERE event LIKE 'PostToolUse%' AND ts >= ?").get(since);

  const line = (t) => `- ${t.title} (${t.id}${t.agent ? ', ' + t.agent : ''})`;
  const sec = (title, items, fmt = line) => [`## ${title}`, items.length ? items.map(fmt).join('\n') : '- none', ''].join('\n');
  return [
    `# Hive standup, last ${sinceHours}h (${fmtTime(Date.now())})`, '',
    sec('Active objectives', objectives, (o) => `- ${o.title} (${o.id})`),
    sec('Done', doneRecently),
    sec('In progress', inProgress),
    sec('Waiting for review', review),
    sec('Blocked or failed', blocked, (t) => `${line(t)}${t.result ? ': ' + t.result.slice(0, 160) : ''}`),
    sec('Consensus', proposals, (p) => `- ${p.title}: ${p.status === 'open' ? 'voting open' : p.outcome} (${p.id})`),
    sec('Pending approvals', approvals, (a) => `- ${a.id}: ${a.action}`),
    `Tool calls: ${toolCalls.n || 0} (${toolCalls.failed || 0} failed)`,
  ].join('\n');
}
