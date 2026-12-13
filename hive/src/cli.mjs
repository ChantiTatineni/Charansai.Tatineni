#!/usr/bin/env -S node --no-warnings
// hive: command line for the shared memory, task board, consensus, approvals
// and the learned-skill loop. Agents call it through Bash; hooks call it too.
import { readFileSync, readdirSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from './db.mjs';
import * as mem from './memory.mjs';
import * as tasks from './tasks.mjs';
import * as consensus from './consensus.mjs';
import * as approvals from './approvals.mjs';
import { recordHook, mineSequences, writeDrafts } from './traces.mjs';
import { sessionContext, standup } from './report.mjs';
import { parseArgs } from './args.mjs';
import { loadConfig, repoPath, dbPath } from './config.mjs';
import { doctor, formatDoctor } from './doctor.mjs';
import { resumeCommand, RESUME_HELP } from './resume/cli.mjs';

const HELP = () => `hive: shared brain for the Claude Code hive mind

Memory
  hive init                                    create the database
  hive remember <key> <content...> [--ns N] [--tags a,b] [--importance 0-1] [--pin] [--half-life DAYS] [--agent NAME]
  hive recall <query...> [--ns N] [--limit 8] [--json]
  hive pin <key> [--ns N] | hive unpin <key> [--ns N] | hive forget <key> [--ns N]
  hive decay [--threshold 0.05] [--dry-run]    prune memories that have decayed away
  hive context                                 print what a new session loads

Task board
  hive objective new <title...> [--description D]
  hive objective list | hive objective done <id>
  hive task add <title...> [--agent A] [--objective ID] [--depends id1,id2] [--description D]
  hive task update <id> [--status S] [--result R] [--agent A]
  hive task list [--status S] [--objective ID] [--agent A] [--json]
  hive task ready [--objective ID]             tasks whose dependencies are done

Consensus (Byzantine-tolerant quorum voting)
  hive consensus open <title...> [--ref PR#] [--voters 4]
  hive consensus vote <proposal> --voter V --verdict approve|reject [--lens L] [--confidence 0-1] [--critical] [--rationale R]
  hive consensus tally <proposal> [--close] [--json]

Approvals (human in the loop)
  hive approval request <action...> [--details D] [--by AGENT]
  hive approval wait <id> [--timeout-min 30]   exits 0 approved, 1 denied, 2 expired
  hive approval approve|deny <id> [--by NAME]
  hive approval list [--all]

${RESUME_HELP}

Operations
  hive standup [--hours 24]
  hive skills mine [--min-sessions 3] [--write] [--json]
  hive backup                                  snapshot the database
  hive stats
  hive doctor [--json]                         check the whole deployment
  hive trace --hook                            record a Claude Code hook event from stdin
  hive context --hook                          SessionStart hook output`;

const out = (x) => process.stdout.write((typeof x === 'string' ? x : JSON.stringify(x, null, 2)) + '\n');
const num = (v, d) => (v === undefined || v === true || !Number.isFinite(Number(v)) ? d : Number(v));
const csv = (s) => (s && s !== true ? String(s).split(',').map((x) => x.trim()).filter(Boolean) : []);

function readStdin() {
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const { pos, flags } = parseArgs(rest);
  const hookMode = flags.hook === true;

  if (!cmd || cmd === 'help' || (flags.help && cmd !== 'resume')) return out(HELP());

  // Hooks must never break a Claude Code session: swallow every error there.
  if (hookMode) {
    try {
      const db = openDb();
      if (cmd === 'trace') {
        const raw = readStdin();
        if (raw.trim()) recordHook(db, JSON.parse(raw));
      } else if (cmd === 'context') {
        readStdin();
        out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: sessionContext(db) } });
      }
    } catch (err) {
      process.stderr.write(`hive hook skipped: ${err.message}\n`);
    }
    return;
  }

  const db = openDb();
  const ns = flags.ns && flags.ns !== true ? flags.ns : 'global';

  switch (cmd) {
    case 'init':
      return out(`hive database ready at ${dbPath()}`);

    case 'remember': {
      const [key, ...content] = pos;
      const m = mem.remember(db, {
        key, content: content.join(' '), namespace: ns, tags: csv(flags.tags),
        importance: num(flags.importance, 0.5),
        pinned: flags.pin === true, halfLifeDays: num(flags['half-life'], undefined),
        agent: flags.agent && flags.agent !== true ? flags.agent : undefined,
      });
      return out(`remembered ${m.namespace}/${m.key}${m.pinned ? ' (pinned)' : ''}`);
    }
    case 'recall': {
      const rows = mem.recall(db, pos.join(' '), { namespace: flags.ns ? ns : undefined, limit: num(flags.limit, 8) });
      if (flags.json) return out(rows);
      if (!rows.length) return out('nothing recalled');
      return out(rows.map((m) => `- [${m.namespace}/${m.key}]${m.pinned ? ' 📌' : ''} ${m.content}`).join('\n'));
    }
    case 'pin':
    case 'unpin':
      return out(mem.setPinned(db, pos[0], cmd === 'pin', ns) ? `${cmd}ned ${ns}/${pos[0]}` : `no memory ${ns}/${pos[0]}`);
    case 'forget':
      return out(mem.forget(db, pos[0], ns) ? `forgot ${ns}/${pos[0]}` : `no memory ${ns}/${pos[0]}`);
    case 'decay': {
      const gone = mem.decay(db, { threshold: num(flags.threshold, undefined), dryRun: !!flags['dry-run'] });
      return out(`${flags['dry-run'] ? 'would prune' : 'pruned'} ${gone.length} memories${gone.length ? ':\n' + gone.map((m) => `- ${m.namespace}/${m.key}`).join('\n') : ''}`);
    }
    case 'context':
      return out(sessionContext(db));

    case 'objective': {
      const [sub, ...words] = pos;
      if (sub === 'new') return out(tasks.createObjective(db, { title: words.join(' '), description: flags.description || '' }));
      if (sub === 'list') return out(tasks.listObjectives(db));
      if (sub === 'done') return out(tasks.setObjectiveStatus(db, words[0], 'done') ? `objective ${words[0]} done` : `no objective ${words[0]}`);
      throw new Error('usage: hive objective new|list|done');
    }
    case 'task': {
      const [sub, ...words] = pos;
      if (sub === 'add') {
        return out(tasks.addTask(db, {
          title: words.join(' '), description: flags.description || '', agent: flags.agent || null,
          objectiveId: flags.objective || null, dependsOn: csv(flags.depends),
        }));
      }
      if (sub === 'update') return out(tasks.updateTask(db, words[0], { status: flags.status, result: flags.result, agent: flags.agent }));
      if (sub === 'list' || sub === 'ready') {
        const rows = sub === 'ready' ? tasks.readyTasks(db, flags.objective)
          : tasks.listTasks(db, { status: flags.status, objectiveId: flags.objective, agent: flags.agent });
        if (flags.json) return out(rows);
        return out(rows.length ? rows.map((t) => `${t.id}  [${t.status}]  ${t.title}${t.agent ? '  -> ' + t.agent : ''}${t.depends_on.length ? '  after ' + t.depends_on.join(',') : ''}`).join('\n') : 'no tasks');
      }
      throw new Error('usage: hive task add|update|list|ready');
    }

    case 'consensus': {
      const [sub, id, ...words] = pos;
      if (sub === 'open') {
        const p = consensus.openProposal(db, { title: [id, ...words].join(' '), ref: flags.ref || null, voters: num(flags.voters, loadConfig().consensus?.defaultVoters || 4) });
        const t = consensus.thresholds(p.voters);
        return out({ ...p, tolerates: t.f, quorum: t.quorum, vetoAt: t.veto });
      }
      if (sub === 'vote') {
        const r = consensus.castVote(db, id, {
          voter: flags.voter, lens: flags.lens || null, verdict: flags.verdict,
          confidence: num(flags.confidence, 0.5),
          critical: flags.critical === true, rationale: flags.rationale || '',
        });
        return out(`vote recorded; decision so far: ${r.decision} (${r.reason})`);
      }
      if (sub === 'tally') {
        const r = consensus.tallyProposal(db, id, { close: !!flags.close });
        if (flags.json) return out(r);
        const votes = r.votes.map((v) => `- ${v.voter}${v.lens ? ' (' + v.lens + ')' : ''}: ${v.verdict}${v.critical ? ' CRITICAL' : ''}, confidence ${v.confidence}: ${v.rationale}`).join('\n');
        return out(`${r.proposal.title}\nDecision: ${r.decision.toUpperCase()} — ${r.reason}\nn=${r.n} f=${r.f} quorum=${r.quorum} approvals=${r.approvals} rejections=${r.rejections} critical=${r.critical}\n${votes}`);
      }
      throw new Error('usage: hive consensus open|vote|tally');
    }

    case 'approval': {
      const [sub, id, ...words] = pos;
      if (sub === 'request') {
        const a = approvals.requestApproval(db, { action: [id, ...words].join(' '), details: flags.details || '', requestedBy: flags.by || null });
        return out(`approval requested: ${a.id}\nA person approves with: hive approval approve ${a.id}  (or /approve ${a.id} in chat)`);
      }
      if (sub === 'approve' || sub === 'deny') {
        const a = approvals.decide(db, id, sub === 'approve' ? 'approved' : 'denied', flags.by || process.env.USER || 'cli');
        return out(`${a.id} ${a.status} by ${a.decided_by}`);
      }
      if (sub === 'wait') {
        const a = await approvals.waitFor(db, id, { timeoutMs: num(flags['timeout-min'], 30) * 60_000 });
        out(`${a.id}: ${a.status}${a.decided_by ? ' by ' + a.decided_by : ''}`);
        process.exitCode = a.status === 'approved' ? 0 : a.status === 'denied' ? 1 : 2;
        return;
      }
      if (sub === 'list') {
        const rows = approvals.listApprovals(db, { status: flags.all ? 'all' : 'pending' });
        return out(rows.length ? rows.map((a) => `${a.id}  [${a.status}]  ${a.action}${a.requested_by ? '  (' + a.requested_by + ')' : ''}`).join('\n') : 'no approvals');
      }
      throw new Error('usage: hive approval request|wait|approve|deny|list');
    }

    case 'standup':
      return out(standup(db, { sinceHours: num(flags.hours, 24) }));

    case 'skills': {
      if (pos[0] !== 'mine') throw new Error('usage: hive skills mine [--write]');
      const found = mineSequences(db, { minSessions: num(flags['min-sessions'], undefined) });
      if (flags.json) return out(found.map(({ examples, ...rest }) => rest));
      if (!found.length) return out('no repeated workflows yet; traces build up as the hive works');
      const lines = found.slice(0, 10).map((p) => `- ${p.sessions} sessions, ${p.occurrences}x: ${p.signature}`);
      if (flags.write) lines.push('', 'drafts:', ...writeDrafts(db, found).map((f) => `- ${f}`));
      return out(lines.join('\n'));
    }

    case 'backup': {
      const cfg = loadConfig();
      const dir = repoPath(cfg.backupDir || 'hive/.memory/backups');
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = join(dir, `hive-${stamp}.db`);
      db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const keep = cfg.backupKeep ?? 14;
      const all = readdirSync(dir).filter((f) => /^hive-.*\.db$/.test(f)).sort();
      for (const f of all.slice(0, Math.max(0, all.length - keep))) unlinkSync(join(dir, f));
      return out(`backup written: ${file}`);
    }

    case 'stats': {
      const q = (sql) => db.prepare(sql).get().n;
      return out({
        database: dbPath(),
        memories: q('SELECT COUNT(*) n FROM memories'), pinned: q('SELECT COUNT(*) n FROM memories WHERE pinned = 1'),
        objectives: q("SELECT COUNT(*) n FROM objectives WHERE status = 'active'"),
        openTasks: q("SELECT COUNT(*) n FROM tasks WHERE status NOT IN ('done','failed')"),
        traces: q('SELECT COUNT(*) n FROM traces'), openProposals: q("SELECT COUNT(*) n FROM proposals WHERE status = 'open'"),
        pendingApprovals: q("SELECT COUNT(*) n FROM approvals WHERE status = 'pending'"),
      });
    }

    case 'doctor': {
      const checks = doctor();
      if (flags.json) return out(checks);
      out(formatDoctor(checks));
      if (checks.some((c) => c.status === 'fail')) process.exitCode = 1;
      return;
    }

    case 'resume':
      return resumeCommand(pos, flags, out);

    case 'trace':
      throw new Error('trace is for hooks: hive trace --hook < event.json');

    default:
      throw new Error(`unknown command ${cmd}; run hive help`);
  }
}

main(process.argv.slice(2)).catch((err) => {
  process.stderr.write(`hive: ${err.message}\n`);
  process.exitCode = 1;
});
