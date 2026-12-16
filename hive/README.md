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
| `hive/scripts/` | Setup, cron jobs, Claude Flow wrapper |
| `hive/deploy/` | Dockerfile, docker-compose, systemd and launchd installers |
| `.claude/skills/hive-mind-advanced/` | Coordination skill for the native hive and Claude Flow |
| `hive/config/` | `hive.config.json` (tuning) and `mcp.optional.json` (more MCP servers) |
| `.github/workflows/hive-nightly.yml` | Optional nightly run in GitHub Actions |
| `.github/workflows/pages.yml` | Publishes only the site to GitHub Pages |
| `hive/.memory/` | The database, backups and logs (git-ignored, created on first use) |

## 1. Setup

Prerequisites: Node 22.5 or newer and git. `setup.sh` installs Claude Code if it is missing.

```bash
git clone -b claude/lucid-babbage-xfzyjt https://github.com/ChantiTatineni/Charansai.Tatineni.git
```

```bash
cd Charansai.Tatineni && ./hive/scripts/setup.sh
```

`setup.sh` does the whole install and is safe to re-run:

1. Installs Claude Code (if missing) and the hive's dependencies.
2. Creates the memory database and `hive/.env` (from `hive/.env.example`).
3. Marks the folder trusted in `~/.claude.json` (backup in `~/.claude.json.bak-hive`) so project settings, hooks and MCP servers also apply to headless and scheduled runs. Skip with `--no-trust`.
4. Downloads Claude Flow 3.85.6 and creates its hive-mind state (`.claude-flow/`, git-ignored). Skip with `--no-claude-flow`.
5. Installs the Activeloop Hivemind plugin. Skip with `--no-hivemind`.
6. Runs the self-tests and `hive doctor`.

Add one of `--docker`, `--service` (systemd on Linux, launchd on macOS) or `--cron` to also start the always-on deployment (section 6).

Check everything at any time:

```bash
node --no-warnings hive/src/cli.mjs doctor
```

Then start the Queen:

```bash
claude --agent queen-coordinator
```

### Credentials (`hive/.env`)

- Claude: your `claude login` on this machine. For Docker or servers, `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (create one with `claude setup-token`).
- GitHub MCP: `GITHUB_PERSONAL_ACCESS_TOKEN`, a fine-grained token scoped to the repositories the hive works on.
- Chat and reports: section 5.

`hive/.env` is git-ignored and agents are denied reading it.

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
| `resume-tailor` | ATS-tailors your resume to a job, honestly | Resume files |
| `ats-reviewer` | Scores the tailored resume like a recruiter and an ATS | No |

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

### `/tailor-resume <job description>`
Turns your base resume into a one-page resume aimed at one job. Every bullet stays true; the wording follows the job description's own language.

1. Import your base resume once:
   - Paste it as plain text into a file.
   - Run `hive resume import resume.txt`, then check `hive/private/profile.json`. That file is git-ignored and is never published.
   - Name any client under NDA: `hive resume confidential add "Client Name" --alias "a trailer OEM client"`.
2. Each new job: `/tailor-resume` followed by the pasted job description. Add any clarifications in the same message, for example "I used Windchill at Prakasa". Clarifications are saved as confirmed facts (`hive resume fact list`) and reused for later jobs.
3. What happens: `resume-tailor` maps every requirement to a bullet, writes in the job description's own words and rebuilds until `hive resume check` passes. Then `ats-reviewer` scores it 0–10 and sends back fixes, for up to 2 rounds.
4. Output: a folder under `~/Downloads/NEW jobs/<Company_Role>/` containing:
   - `jd.txt`, `resume.json`, `.docx`, `.pdf`, `.txt`;
   - `Tailoring_Report.md` (mapping, resume, gaps, change log).

`hive resume check` blocks delivery when:
- the PDF runs past one page;
- a bullet is over 32 words, or has more than one sentence;
- a role has fewer than 4 or more than 5 bullets;
- an employer, title or date differs from your profile;
- a number is not in that role's record or your confirmed facts;
- a tool is not one you have stated;
- a confidential client is named.

Layout: by default (`"format": "latex"`) the PDF uses the "Jake's Resume" LaTeX layout. That is Computer Modern type, small-caps ruled headings, bold title with right-aligned dates, italic company line, and a skills table, compiled with `pdflatex` so the text stays machine-readable. Each job folder also gets the `.tex`. If you have no TeX installed (TeX Live, MiKTeX or MacTeX), upload that `.tex` to Overleaf. `--format docx` gives the older Times New Roman layout instead; its PDF needs LibreOffice (`soffice`). Settings (output folder, page and bullet limits, font) are under `resume` in `hive/config/hive.config.json`; `HIVE_RESUME_OUT` and `HIVE_RESUME_PROFILE` override them. The keyword score is a heuristic for ATS keyword matching, not a guarantee about any specific ATS.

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

To keep it running, use `setup.sh --docker` or `--service` (section 6). The bridge reads `hive/.env` itself.

## 6. Always-on deployment

The scheduler (`hive/src/scheduler.mjs`) runs the jobs in `hive/config/hive.config.json` at their cron times, in the `TZ` time zone (set `TZ` in `hive/.env`):

| Default schedule | Job |
|---|---|
| `17 2 * * *` | `nightly.sh`: backup, decay, Queen runs `/nightly-maintenance`, standup to chat |
| `23 3 * * 1` | `weekly-security.sh`: full security audit, summary to chat |
| `41 8 * * 1-5` | `morning-standup.sh`: standup to chat (no model call) |

Unattended runs use `--permission-mode dontAsk` with a narrow tool allowlist (`hive/scripts/lib.sh`): anything else is refused, never silently allowed. Run one job now with `node --no-warnings hive/src/scheduler.mjs --run morning-standup`. Logs go to `hive/.memory/logs/`.

Pick one way to keep it running:

**Docker** (any OS; the scheduler, plus the chat bridge when `HIVE_BRIDGE` and `HIVE_ALLOWED_USERS` are set):

```bash
./hive/scripts/setup.sh --docker
```

The image (`hive/deploy/Dockerfile`) contains Claude Code and the hive's Linux dependencies; your checkout is mounted at `/workspace`, so agents work on your real files. The container trusts `/workspace` itself. It needs `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` in `hive/.env`. It runs as uid 1000: on Linux hosts whose user is not uid 1000, `chown` the checkout or set `user:` in `hive/deploy/docker-compose.yml`.

**Background services** (systemd user units on Linux, launchd agents on macOS):

```bash
./hive/scripts/setup.sh --service
```

**Cron** (Linux/macOS crontab):

```bash
./hive/scripts/setup.sh --cron
```

Remove cron entries with `./hive/scripts/install-cron.sh --remove`.

**GitHub Actions**: `.github/workflows/hive-nightly.yml` stays off until you set the repository variable `HIVE_NIGHTLY_ENABLED=true` and the secret `ANTHROPIC_API_KEY`. It keeps the memory database between runs in the Actions cache.

## 7. Claude Flow and Hivemind

### Claude Flow 3.85.6 (installed by `setup.sh`)

- **MCP server** `claude-flow` in `.mcp.json` (`npx -y claude-flow@3.85.6 mcp start`, about 400 tools including `hive-mind_*` and consensus).
- **Skill** `.claude/skills/hive-mind-advanced`: when and how to use the native hive and Claude Flow together. Adapted from Claude Flow's MIT skill; only commands checked against 3.85.6 are listed (the upstream skill still documents `sparc tdd`, `pause/resume` and `--queen-type`, which 3.85.6 does not have).
- **Wrapper** `hive/scripts/claude-flow.sh`: `init`, `spawn`, `spawn-bg`, `review-pr`, `task`, `task-consensus`, `work`, `status`, `consensus`, `memory`, `version`.

The native hive stays the system of record: Claude Flow results are recorded back into `hive-memory`.

### Activeloop Hivemind (installed by `setup.sh`)

The plugin is registered in `.claude/settings.json` (marketplace `activeloopai/hivemind`, plugin `hivemind@hivemind`). It needs a deeplake.ai account: sign in once inside `claude` with `/hivemind:login`. It captures sessions and its "skillify" worker writes mined skills into `.claude/skills/`, alongside the hive's own `/compile-skills` loop.

**Data:** once you sign in, Hivemind uploads full session traces (prompts, tool inputs and outputs) to Deeplake's cloud, readable by everyone in your Deeplake workspace. Set `HIVEMIND_CAPTURE=false` to stop capture, or skip it with `setup.sh --no-hivemind`.

### More MCP servers

`hive/config/mcp.optional.json` has entries for Netlify, Playwright and Postgres. Copy what you need into `.mcp.json` and `enabledMcpjsonServers`.

## 8. Security notes

- GitHub Pages: `.github/workflows/pages.yml` publishes only the site, leaving out `.claude/`, `hive/`, `CLAUDE.md` and `.mcp.json` (the build fails if any of them leaks). It takes over once you set repository Settings > Pages > Source to **GitHub Actions**; until then Pages serves the whole branch. `netlify.toml` hides the same paths on Netlify. These files hold no secrets either way.
- Your resume profile (`hive/private/`) is git-ignored: it holds your contact details, confirmed facts and NDA client names.
- The memory database, backups, logs and `hive/.env` are git-ignored, and `.claude/settings.json` denies agents reading them directly.
- Trace summaries and chat messages pass through a redactor for common token formats; memories do not, so never ask the hive to remember a secret.
- The bridge is closed by default (`HIVE_ALLOWED_USERS`) and routes every non-allowlisted tool call to you for approval.

## 9. Development

```bash
cd hive && npm test
```

Modules: `db.mjs` (schema), `cron.mjs` and `scheduler.mjs`, `doctor.mjs`, `memory.mjs` (decay and recall), `tasks.mjs`, `consensus.mjs`, `approvals.mjs`, `traces.mjs` (hooks and mining), `report.mjs`, `cli.mjs`, `mcp-server.mjs` (stdio JSON-RPC), `bridge/` (router, Agent SDK runner, adapters), `notify.mjs`.
