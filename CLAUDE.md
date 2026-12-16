# CLAUDE.md: hive mind constitution

This repository holds two things:

1. **The portfolio site**: a prebuilt, drivable 3D portfolio (`index.html`) and a plain résumé page (`resume.html`), served as-is by Netlify and GitHub Pages. There is no build step. Heavy assets are compressed `.glb` (Draco) and `.ktx` textures; never replace them with uncompressed files.
2. **The hive mind**: a Queen-Worker swarm of Claude Code agents with shared memory, under `.claude/` and `hive/`. Full guide: `hive/README.md`.

Every agent in this repository, main thread or subagent, follows the rules below.

## Shared memory protocol

The hive's collective memory is a SQLite database (`hive/.memory/hive.db`, never committed), reached through the `hive-memory` MCP tools or `node --no-warnings hive/src/cli.mjs`.

- **Recall before you research.** Call `memory_recall` before investigating something another agent may already have answered.
- **Remember decisions, not chatter.** Record contracts, conventions, environment facts, root causes and gotchas with `memory_remember`. Use hierarchical keys: `api/...`, `db/...`, `deploy/...`, `bug/...`, `spec/...`, `skills/...`.
- **Pin only what everyone must honour** (API contracts, schemas, hard rules). Pinned memories load into every session. Everything else decays: its score halves every `half_life_days` (default 14) unless it is used.
- **Keep the task board truthful.** Workers move their task to `in_progress`, then `review` or `blocked` with a result. Only the Queen marks `done`, after verification.
- Never store secrets, tokens or personal data in memory. Traces are redacted automatically, memories are not.

## Roles

The Queen (`queen-coordinator`) plans and delegates; workers do one task each and report back. See `.claude/agents/`. Subagents cannot see the Queen's conversation, so every dispatch is self-contained: task id, acceptance criteria, files owned, memory keys to read, and what to return.

## Commands

| Command | Purpose |
|---|---|
| `/hive <objective>` | Queen plans, dispatches workers in parallel, verifies, reports |
| `/sparc-tdd <objective>` | Specification, architecture, failing tests, implementation, review |
| `/consensus-review <PR or branch>` | Independent reviewers vote; 2f+1 quorum, critical veto at f+1 |
| `/review-pr <PR>` | Quick security and QA review in parallel |
| `/tailor-resume <job description>` | ATS-tailor the owner's one-page resume to a job: honest, JD-mirrored, DOCX + PDF + report |
| `/standup` | Done, in progress, blocked, votes, approvals |
| `/remember`, `/recall` | Shared memory by hand |
| `/compile-skills` | Turn repeated workflows into new commands |
| `/nightly-maintenance` | What the scheduled Queen runs overnight |

Skill `hive-mind-advanced` covers using Claude Flow 3.85.6 (`claude-flow` MCP server, `hive/scripts/claude-flow.sh`) alongside the native hive; the native `hive-memory` stays the system of record. Check the whole deployment with `node --no-warnings hive/src/cli.mjs doctor`.

## Hard rules

- **Human approval** (`approval_request`, then wait for `approved`) before: production deploys, DNS or hosting changes, force pushes, deleting data or branches, running migrations on shared databases, changing credentials, sending messages to people outside the hive.
- High-stakes merges go through `/consensus-review`. `escalate` means stop and ask a human.
- Never weaken, skip or delete a test to make a suite pass.
- Never commit secrets. Secrets live in environment variables or `hive/.env` (git-ignored).
- Anything committed at the repository root is publicly served by GitHub Pages. Do not put private notes, keys or internal hostnames in this repository.
- Report outcomes faithfully: failing tests are reported as failing, skipped steps as skipped.

## Development

- Hive runtime: Node 22.5+ (built-in `node:sqlite`), ES modules, no build step. Tests: `cd hive && npm test`.
- Site: edit `index.html` / `resume.html` directly; check visual changes in a browser.

## Requirements backlog

The owner will add requirements and skills here. The Queen reads this section at the start of every `/hive` run and turns new items into objectives.

### R1. ATS resume tailoring (built: `/tailor-resume`, agents `resume-tailor` and `ats-reviewer`, `hive resume ...`)

Taken from the owner's "ATS-optimized resume customization" sessions. These rules bind every resume task.

- **Input and output.** The owner pastes a job description, sometimes with clarifications such as "I used Windchill". Output goes in its own folder under `~/Downloads/NEW jobs/`: a one-page DOCX, a PDF, ATS plain text, and `Tailoring_Report.md` with:
  - Part A, mapping table;
  - Part B, tailored resume;
  - Part C, gap report;
  - Part D, change log.
- **100% factual.** Never invent or change companies, titles, dates, degrees, metrics, tools or credentials. Never sacrifice honesty for an ATS keyword match.
  - The owner's clarifications are true: record them as facts (`hive resume fact add`) and then use them.
  - `hive resume lint` blocks any number or tool that the profile and facts do not back.
- **Mirror the JD word for word.** Map JD requirements to resume lines 1:1, copying the JD's verb, object, tool, output, audience, constraint and scale. Use keyword tiers 1, 2 and 3.
- **Format.** One page, in the owner's chosen "Jake's Resume" LaTeX layout (Computer Modern, small-caps ruled headings, pdflatex).
  - Sections in order: Education with Relevant Coursework, Experience, Projects, Technical Skills.
  - 4–5 bullets per role (2–3 for an internship); 3 per project (problem, action, result).
  - Each bullet is one sentence of at most 32 words in STAR, XYZ or CAR form, with key terms and metrics in bold.
  - Each skills row fits on one line.
- **Each role stays true to its own industry.** When a role is clarified, rewrite all of its bullets. Never mix industries: for example, a body-in-white/interiors role must not describe trailers.
- **Confidential clients are never named.** Their names live only in the git-ignored profile, and the alias is used instead.
- **Apply fixes; do not list them.** Ask at most 3 questions, and only when blocking.
- **Rate honestly.** Gaps in experience years cannot be tailored away. Don't add terms the JD doesn't use.
- **Privacy.** The profile (`hive/private/profile.json`) holds personal contact details. It is git-ignored and must never be committed, pasted into memory or published.

<!-- Add requirements below this line, one per bullet. -->
