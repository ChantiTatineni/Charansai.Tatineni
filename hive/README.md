# Hive mind: a Queen-Worker swarm for Claude Code

A hierarchical team of Claude Code agents that share one memory, coordinate on a task board, vote on risky changes, ask a human before anything irreversible, learn new commands from their own repeated work, and can be driven from your phone.

```mermaid
flowchart TB
  you([You: terminal, Telegram, Slack, Discord]) -->|/hive, @agent, /approve| queen
  cron([cron / GitHub Actions]) -->|/nightly-maintenance| queen
  subgraph swarm[Claude Code]
    queen[Queen Coordinator]
    queen --> spec[sparc-specifier]
    queen --> arch[system-architect]
    queen --> dba[database-architect]
    queen --> be[backend-developer]
    queen --> fe[frontend-developer]
    queen --> qa[qa-tester]
    queen --> sec[security-auditor]
    queen --> ops[devops-engineer]
    queen --> voters[consensus-reviewer x n]
    queen --> sc[skill-compiler]
  end
  swarm <-->|MCP tools| mem[(hive-memory: SQLite)]
  hooks[[SessionStart / PostToolUse hooks]] --> mem
  mem -->|repeated workflows| sc -->|new slash commands| swarm
  swarm <-->|MCP| gh[GitHub and other MCP servers]
```

## What is where

| Path | What it is |
|---|---|
| `CLAUDE.md` | The hive's constitution: memory protocol, roles, hard rules, requirements backlog |
| `.claude/agents/*.md` | Worker definitions (YAML frontmatter + instructions) |
| `.claude/commands/*.md` | `/hive`, `/sparc-tdd`, `/consensus-review`, `/review-pr`, `/standup`, `/remember`, `/recall`, `/compile-skills`, `/nightly-maintenance` |
| `.claude/commands/learned/` | Commands the hive wrote for itself (after review) |
| `.claude/settings.json` | Permissions, enabled MCP servers, memory and trace hooks |
| `.mcp.json` | MCP servers: `hive-memory` (local) and `github` |
| `hive/src/` | Runtime: memory, task board, consensus, approvals, traces, CLI, MCP server, chat bridge |
| `hive/scripts/` | Setup, cron jobs, Claude Flow interop |
| `hive/config/` | `hive.config.json` (tuning) and `mcp.optional.json` (more MCP servers) |
| `.github/workflows/hive-nightly.yml` | Optional nightly run in GitHub Actions |
| `hive/.memory/` | The database, backups and logs (git-ignored, created on first use) |

## 1. Setup

Prerequisites: Node 22.5 or newer (the hive uses the built-in `node:sqlite`) and Claude Code (`npm install -g @anthropic-ai/claude-code`).

```bash
git clone https://github.com/ChantiTatineni/Charansai.Tatineni.git
```

```bash
cd Charansai.Tatineni && ./hive/scripts/setup.sh
```

`setup.sh` installs the bridge dependencies, creates the memory database, copies `hive/.env.example` to `hive/.env`, and runs the self-tests.

Start Claude Code in the repository. On first start it asks whether to trust the project's MCP servers; approve `hive-memory` (and `github` once you have set `GITHUB_PERSONAL_ACCESS_TOKEN`).

```bash
claude --agent queen-coordinator
```

Running the main thread as the Queen lets it dispatch the workers. Inside any normal `claude` session, `/hive <objective>` does the same.

### Credentials

- Claude: `claude` uses your Claude login. The bridge and cron jobs use the same login on that machine, or `ANTHROPIC_API_KEY`.
- GitHub MCP: a fine-grained personal access token in `GITHUB_PERSONAL_ACCESS_TOKEN`, scoped to the repositories the hive works on.
- Chat: see section 5.

Put secrets in `hive/.env` (git-ignored) or your shell; never in a committed file.

## 2. Shared memory

One SQLite database holds everything the hive knows:

- **Memories** with full-text search. Each has an importance (0 to 1) and a half-life: its score halves every `half_life_days` (default 14) unless an agent uses it. **Pinned** memories never decay and load into every session.
- **Task board**: objectives, tasks, owners, dependencies, results.
- **Traces**: every tool call (redacted), recorded by the `PostToolUse` hook.
- **Consensus** proposals and votes, and **approvals**.

At session start the `SessionStart` hook injects pinned memories, the strongest recent memories, open tasks and pending approvals into Claude's context, so state survives across long-running work.

Agents use the `hive-memory` MCP tools (`memory_recall`, `memory_remember`, `task_add`, `task_update`, `consensus_vote`, `approval_request`, ...). You can use the CLI:

```bash
node --no-warnings hive/src/cli.mjs remember api/auth "Sessions are opaque tokens, 30-day sliding expiry" --pin
```

```bash
node --no-warnings hive/src/cli.mjs recall auth
```

```bash
node --no-warnings hive/src/cli.mjs help
```

Tuning lives in `hive/config/hive.config.json`.

## 3. The workers

| Agent | Role | Writes code? |
|---|---|---|
| `queen-coordinator` | Plans, assigns, integrates, resolves conflicts, calls votes | Rarely |
| `sparc-specifier` | Specification and acceptance criteria | No |
| `system-architect` | Contracts, module boundaries, infrastructure, ADRs | Design files only |
| `database-architect` | Schemas, migrations, indexes | Yes (migrations) |
| `backend-developer` | Server code, test-first | Yes |
| `frontend-developer` | UI, accessibility, the 3D site | Yes |
| `qa-tester` | Test plans, tests, evidence | Tests |
| `security-auditor` | Vulnerabilities, secrets, dependencies | No (files tasks) |
| `devops-engineer` | CI/CD, deploys (with approval), backups | Config |
| `consensus-reviewer` | One independent vote | No |
| `skill-compiler` | Turns repeated workflows into commands | Commands only |

All use `model: inherit`. To run a worker on a different model, set `model:` in its frontmatter (`opus`, `sonnet`, `haiku`, or a full model id).

## 4. Workflows

### `/hive <objective>`
The Queen recalls memory, writes acceptance criteria, builds a task graph, dispatches independent tasks **in parallel**, integrates the results, gets QA and security to pass, and reports.

### `/sparc-tdd <objective>`
Specification, then Pseudocode/Architecture, then failing tests (red), then implementation (green) and refactor, then Completion with full test run and security review. Each stage gates the next.

### `/consensus-review <PR | branch | staged>`
Byzantine-tolerant quorum voting. With `n` reviewers the hive tolerates `f = floor((n-1)/3)` reviewers that are wrong:

| n | tolerates f | approve needs | veto needs (critical rejections) |
|---|---|---|---|
| 4 | 1 | 3 | 2 |
| 7 | 2 | 5 | 3 |

Reviewers vote independently through different lenses. A single critical rejection that does not reach the veto threshold **escalates** to you instead of being outvoted. This is quorum voting over independent reviews, not a networked replication protocol; the "faults" it tolerates are reviewers that are mistaken.

### `/review-pr <PR>`
Quick parallel security and QA review for everyday PRs.

### `/compile-skills` (self-improving loop)
Every tool call is traced. `hive skills mine` finds tool sequences repeated across at least 3 separate sessions and writes drafts to `.claude/skill-drafts/`. The `skill-compiler` agent rewrites the worthwhile ones into real commands in `.claude/commands/learned/`, which you review like any other change.

### Human approvals
Agents call `approval_request` before production deploys, force pushes, data deletion, migrations on shared databases, or credential changes, then wait. You decide from the CLI or from chat:

```bash
node --no-warnings hive/src/cli.mjs approval list
```

```bash
node --no-warnings hive/src/cli.mjs approval approve <id>
```

## 5. War room: drive the hive from your phone

The bridge (`hive/src/bridge/`) runs Claude Code through the Claude Agent SDK and connects it to Telegram, Slack or Discord.

| Message | Effect |
|---|---|
| `@security-auditor audit the auth module` | Runs that specialist |
| `/hive add dark mode to the résumé page` | The Queen plans and dispatches |
| `/standup` | Status report |
| `/approvals`, `/approve <id>`, `/deny <id>` | Decide gated actions |
| `/recall <query>`, `/status`, `/new`, `/help` | Memory, counters, fresh session, help |
| anything else | Continues your conversation with the Queen |

When a bridged run wants a tool that `.claude/settings.json` does not already allow (a deploy, a push, a file edit), the bridge posts an approval request to the chat and waits for `/approve` or `/deny`.

Configure `hive/.env`:

- `HIVE_BRIDGE`: `telegram`, `slack` or `discord`.
- `HIVE_ALLOWED_USERS`: your chat user id(s). **Required**; the bridge ignores everyone else.
- Telegram: `TELEGRAM_BOT_TOKEN` from @BotFather. Your user id is in the `from.id` field of any message to the bot.
- Slack: a Socket Mode app with `SLACK_BOT_TOKEN` (xoxb-) and `SLACK_APP_TOKEN` (xapp-), subscribed to message events.
- Discord: `DISCORD_BOT_TOKEN` with the Message Content intent enabled.

```bash
cd hive && npm run bridge
```

Keep it running with a service manager (systemd, launchd, pm2) on a machine that has the repository checked out.

## 6. Scheduled work

Local cron (uses this machine's Claude login; unattended runs use `--permission-mode dontAsk` with a narrow tool allowlist from `hive/scripts/lib.sh`):

```bash
./hive/scripts/install-cron.sh
```

| When (local time) | Job |
|---|---|
| 02:17 daily | `nightly.sh`: backup, decay, Queen runs `/nightly-maintenance`, standup to chat |
| 03:23 Mondays | `weekly-security.sh`: full security audit, summary to chat |
| 08:41 weekdays | `morning-standup.sh`: standup to chat (no model call) |

Remove them with `./hive/scripts/install-cron.sh --remove`. Reports go to `HIVE_NOTIFY_TELEGRAM_CHAT`, `SLACK_WEBHOOK_URL` or `DISCORD_WEBHOOK_URL`.

GitHub Actions alternative: `.github/workflows/hive-nightly.yml` stays off until you set the repository variable `HIVE_NIGHTLY_ENABLED=true` and the secret `ANTHROPIC_API_KEY`. It keeps the memory database between runs in the Actions cache.

## 7. Optional: Claude Flow interop

The native hive needs nothing else. If you also want the [Claude Flow](https://github.com/ruvnet/claude-flow) orchestrator, `hive/scripts/claude-flow.sh` wraps its commands (`init`, `sparc-tdd`, `spawn`, `review-pr`, `status`) and `hive/config/mcp.optional.json` has its MCP server entry. Set `CLAUDE_FLOW_BIN` if you use a specific version, for example `npx claude-flow@alpha`. Claude Flow's flags change between releases; check its docs if a command is rejected.

`mcp.optional.json` also has entries for Netlify, Playwright and Postgres MCP servers. Copy what you need into `.mcp.json` and `enabledMcpjsonServers`.

## 8. Security notes

- Everything committed to this repository is publicly served by GitHub Pages, including `.claude/` and `hive/`. They contain no secrets by design; keep it that way. `netlify.toml` hides these paths on Netlify.
- The memory database, backups, logs and `hive/.env` are git-ignored, and `.claude/settings.json` denies agents reading them directly.
- Trace summaries and chat messages pass through a redactor for common token formats; memories do not, so never ask the hive to remember a secret.
- The bridge is closed by default (`HIVE_ALLOWED_USERS`) and routes every non-allowlisted tool call to you for approval.

## 9. Development

```bash
cd hive && npm test
```

Modules: `db.mjs` (schema), `memory.mjs` (decay and recall), `tasks.mjs`, `consensus.mjs`, `approvals.mjs`, `traces.mjs` (hooks and mining), `report.mjs`, `cli.mjs`, `mcp-server.mjs` (stdio JSON-RPC), `bridge/` (router, Agent SDK runner, adapters), `notify.mjs`.
