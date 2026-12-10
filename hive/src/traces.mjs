// Records tool-use traces from Claude Code hooks and mines them for repeated
// workflows that are worth turning into reusable slash commands.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { now } from './db.mjs';
import { redact } from './redact.mjs';
import { loadConfig, repoPath } from './config.mjs';

function bashSignature(cmd = '') {
  const words = String(cmd).trim().split(/\s+/)
    .filter((w) => !/^[A-Z_][A-Z0-9_]*=/.test(w) && w !== 'sudo' && w !== 'env');
  const [a = '', b = ''] = words;
  const second = b && /^[a-z][\w:-]*$/i.test(b) ? ` ${b}` : '';
  return `Bash(${a.replace(/^.*\//, '')}${second})`;
}

export function signatureFor(toolName, input = {}) {
  if (!toolName) return null;
  if (toolName === 'Bash') return bashSignature(input.command);
  if (['Edit', 'Write', 'Read', 'MultiEdit', 'NotebookEdit'].includes(toolName)) {
    const ext = extname(input.file_path || input.notebook_path || '') || '';
    return `${toolName}(${ext || 'file'})`;
  }
  if (toolName === 'Task' || toolName === 'Agent') return `Agent(${input.subagent_type || 'general'})`;
  if (toolName === 'Skill') return `Skill(${input.skill || ''})`;
  return toolName;
}

export function summarize(toolName, input = {}) {
  let s;
  if (toolName === 'Bash') s = input.command;
  else if (input.file_path) s = input.file_path;
  else if (input.pattern) s = `${input.pattern}${input.path ? ' in ' + input.path : ''}`;
  else if (input.description) s = input.description;
  else s = JSON.stringify(input);
  return redact(String(s ?? '')).slice(0, 240);
}

// hook: the JSON Claude Code passes to hooks on stdin.
export function recordHook(db, hook) {
  const event = hook.hook_event_name || 'unknown';
  const agent = hook.agent_type || hook.subagent_type || null;
  let toolName = null; let signature = null; let summary = null; let success = null;
  if (event === 'PostToolUse' || event === 'PostToolUseFailure') {
    toolName = hook.tool_name;
    signature = signatureFor(toolName, hook.tool_input || {});
    summary = summarize(toolName, hook.tool_input || {});
    const resp = hook.tool_response;
    success = event === 'PostToolUseFailure' || (resp && typeof resp === 'object' && (resp.is_error || resp.error)) ? 0 : 1;
  } else if (event === 'UserPromptSubmit') {
    summary = redact(String(hook.prompt || '')).slice(0, 240);
  }
  db.prepare('INSERT INTO traces (session_id, agent, event, tool_name, signature, summary, success, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(hook.session_id ?? null, agent, event, toolName, signature, summary, success, now());
}

// Finds tool-call sequences (n-grams) repeated across distinct sessions.
export function mineSequences(db, { minSessions, minLength, maxLength, sinceDays = 60 } = {}) {
  const cfg = loadConfig().skills || {};
  minSessions ??= cfg.minSessions ?? 3;
  minLength ??= cfg.minLength ?? 3;
  maxLength ??= cfg.maxLength ?? 6;
  const since = now() - sinceDays * 86_400_000;
  const rows = db.prepare(`SELECT session_id, signature, summary FROM traces
     WHERE signature IS NOT NULL AND success = 1 AND ts >= ? ORDER BY session_id, id`).all(since);

  const bySession = new Map();
  for (const r of rows) {
    const key = r.session_id || 'unknown';
    const seq = bySession.get(key) || [];
    // Collapse immediate repeats (Read, Read, Read -> Read) so loops do not dominate.
    if (!seq.length || seq.at(-1).signature !== r.signature) seq.push(r);
    bySession.set(key, seq);
  }

  const grams = new Map();
  for (const [session, seq] of bySession) {
    const seen = new Set();
    for (let len = minLength; len <= maxLength; len++) {
      for (let i = 0; i + len <= seq.length; i++) {
        const slice = seq.slice(i, i + len);
        const sig = slice.map((s) => s.signature).join(' -> ');
        if (new Set(slice.map((s) => s.signature)).size < 2) continue;
        const g = grams.get(sig) || { signature: sig, steps: slice.map((s) => s.signature), sessions: new Set(), occurrences: 0, examples: [] };
        g.occurrences++;
        if (!seen.has(sig)) {
          g.sessions.add(session);
          seen.add(sig);
          if (g.examples.length < 3) g.examples.push(slice.map((s) => s.summary));
        }
        grams.set(sig, g);
      }
    }
  }

  let found = [...grams.values()].filter((g) => g.sessions.size >= minSessions)
    .map((g) => ({ ...g, sessions: g.sessions.size, weight: g.sessions.size * g.steps.length }));
  // Drop patterns fully contained in a longer pattern that is just as common.
  found = found.filter((g) => !found.some((o) => o !== g && o.steps.length > g.steps.length
    && o.sessions >= g.sessions && o.signature.includes(g.signature)));
  return found.sort((a, b) => b.weight - a.weight);
}

export function slugFor(steps) {
  return steps.map((s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase())
    .join('--').slice(0, 80);
}

export function draftCommand(pattern) {
  const lines = pattern.steps.map((s, i) => `${i + 1}. \`${s}\``).join('\n');
  const examples = pattern.examples.map((ex, i) =>
    `### Example ${i + 1}\n${ex.map((s) => `- \`${String(s).replace(/`/g, "'")}\``).join('\n')}`).join('\n\n');
  return `---
description: DRAFT learned workflow (${pattern.steps.length} steps, seen in ${pattern.sessions} sessions). Review before promoting.
argument-hint: <target>
---
<!-- Generated by hive skills mine. The skill-compiler agent rewrites this into a
real command and moves it to .claude/commands/learned/ once a human agrees. -->

# Learned workflow

The hive repeated this sequence of tool calls across ${pattern.sessions} separate sessions
(${pattern.occurrences} times in all):

${lines}

Target: $ARGUMENTS

## Observed examples (redacted)

${examples}
`;
}

export function writeDrafts(db, patterns, { dir, limit = 5 } = {}) {
  const outDir = repoPath(dir || loadConfig().skills?.draftDir || '.claude/skill-drafts');
  mkdirSync(outDir, { recursive: true });
  const written = [];
  const upsert = db.prepare(`INSERT INTO skill_candidates (signature, sessions, occurrences, draft_path, updated_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(signature) DO UPDATE SET sessions = excluded.sessions,
     occurrences = excluded.occurrences, draft_path = excluded.draft_path, updated_at = excluded.updated_at`);
  for (const p of patterns.slice(0, limit)) {
    const existing = db.prepare('SELECT status FROM skill_candidates WHERE signature = ?').get(p.signature);
    if (existing && existing.status !== 'draft') continue; // promoted or rejected already
    const file = join(outDir, `${slugFor(p.steps)}.md`);
    if (!existsSync(file) || existing) writeFileSync(file, draftCommand(p));
    upsert.run(p.signature, p.sessions, p.occurrences, file, now());
    written.push(file);
  }
  return written;
}
