#!/usr/bin/env -S node --no-warnings
// War room: connects a chat app to the hive.
//   HIVE_BRIDGE=telegram|slack|discord   which adapter
//   HIVE_ALLOWED_USERS=id1,id2           chat user ids allowed to command the hive (required)
import { openDb } from '../db.mjs';
import { decide, listApprovals } from '../approvals.mjs';
import { recall } from '../memory.mjs';
import { standup } from '../report.mjs';
import { loadConfig, loadEnvFile } from '../config.mjs';

loadEnvFile();
import { redact } from '../redact.mjs';
import { parseMessage, isAllowed, chunk, HELP_TEXT } from './router.mjs';
import { makeRunner, knownAgents } from './runner.mjs';

async function loadAdapter(kind) {
  if (kind === 'telegram') return (await import('./adapters/telegram.mjs')).telegramAdapter();
  if (kind === 'slack') return (await import('./adapters/slack.mjs')).slackAdapter();
  if (kind === 'discord') return (await import('./adapters/discord.mjs')).discordAdapter();
  throw new Error('set HIVE_BRIDGE to telegram, slack or discord');
}

async function main() {
  const allow = (process.env.HIVE_ALLOWED_USERS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allow.length) throw new Error('set HIVE_ALLOWED_USERS: the bridge refuses everyone until you list who may command the hive');

  const db = openDb();
  const adapter = await loadAdapter(process.env.HIVE_BRIDGE);
  const max = loadConfig().bridge?.maxReplyChars ?? 3500;
  const say = async (chatId, text) => { for (const part of chunk(redact(text), max)) await adapter.send(chatId, part); };
  const agents = knownAgents();

  const runner = makeRunner({
    db,
    notifyApproval: (chatId, a) => say(chatId, `Approval needed (${a.id}) from ${a.requested_by}:\n${a.action}\n\nReply /approve ${a.id} or /deny ${a.id}`),
  });
  const busy = new Set();

  const handle = async ({ chatId, userId, text }) => {
    if (!isAllowed(userId, allow)) return; // ignore strangers silently
    const p = parseMessage(text, agents);
    try {
      switch (p.kind) {
        case 'empty': return;
        case 'error': return say(chatId, p.message);
        case 'unknown-command': return say(chatId, `Unknown command /${p.name}. Try /help`);
        case 'command':
          if (p.name === 'help') return say(chatId, HELP_TEXT);
          if (p.name === 'standup') return say(chatId, standup(db));
          if (p.name === 'approvals') {
            const rows = listApprovals(db);
            return say(chatId, rows.length ? rows.map((a) => `${a.id}: ${a.action}`).join('\n') : 'No pending approvals.');
          }
          if (p.name === 'approve' || p.name === 'deny') {
            const a = decide(db, p.arg, p.name === 'approve' ? 'approved' : 'denied', `${adapter.name}:${userId}`);
            return say(chatId, `${a.id} ${a.status}.`);
          }
          if (p.name === 'recall') {
            const rows = recall(db, p.arg, { limit: 5 });
            return say(chatId, rows.length ? rows.map((m) => `- ${m.key}: ${m.content}`).join('\n') : 'Nothing in memory about that.');
          }
          if (p.name === 'status') {
            const n = (sql) => db.prepare(sql).get().n;
            return say(chatId, `Open tasks: ${n("SELECT COUNT(*) n FROM tasks WHERE status NOT IN ('done','failed')")}\nPending approvals: ${n("SELECT COUNT(*) n FROM approvals WHERE status='pending'")}\nMemories: ${n('SELECT COUNT(*) n FROM memories')}\nAgents: ${agents.join(', ')}`);
          }
          if (p.name === 'new') { runner.reset(chatId); return say(chatId, 'Started a fresh conversation.'); }
          if (p.name === 'hive') return work(chatId, `/hive ${p.arg}`);
          return;
        case 'agent': return work(chatId, p.text, p.agent);
        case 'chat': return work(chatId, p.text);
      }
    } catch (err) {
      return say(chatId, `Error: ${err.message}`);
    }
  };

  async function work(chatId, prompt, agent) {
    if (busy.has(chatId)) return say(chatId, 'Still working on your last request. Approvals and /standup work meanwhile.');
    busy.add(chatId);
    await say(chatId, agent ? `${agent} is on it.` : 'The Queen is on it.');
    try {
      await say(chatId, await runner.run({ chatId, prompt, agent }));
    } catch (err) {
      await say(chatId, `The run failed: ${err.message}`);
    } finally {
      busy.delete(chatId);
    }
  }

  console.log(`hive bridge on ${adapter.name}; ${agents.length} agents; ${allow.length} allowed user(s)`);
  await adapter.start((m) => { handle(m); });
}

main().catch((err) => {
  console.error(`bridge: ${err.message}`);
  process.exit(1);
});
