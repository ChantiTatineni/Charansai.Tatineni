---
name: hive-mind-advanced
description: Queen-led multi-agent coordination with Byzantine consensus and persistent shared memory. Use when an objective needs several specialists, a high-stakes decision needs independent votes, or work must survive across sessions. Covers the native hive (hive-memory MCP, /hive, /consensus-review) and Claude Flow 3.85.6 hive-mind (claude-flow MCP, hive/scripts/claude-flow.sh).
---

# Hive Mind Advanced

Adapted for this repository from the Claude Flow "hive-mind-advanced" skill (MIT, ruvnet/claude-flow). The upstream text documents commands that Claude Flow 3.85.6 no longer has (`sparc tdd`, `hive-mind pause/resume/metrics/sessions`, `--queen-type`); this version lists only commands that were checked against 3.85.6.

## Two hives, one rule

| | Native hive (default) | Claude Flow hive-mind |
|---|---|---|
| Memory | `hive-memory` MCP: `memory_recall`, `memory_remember`, pinning, decay | `claude-flow` MCP: `hive-mind_memory`, `memory_*` |
| Tasks | `task_add`, `task_update`, `task_list` (`ready: true`) | `hive-mind task`, `hive-mind work` |
| Consensus | `consensus_open` / `consensus_vote` / `consensus_tally` (2f+1 quorum, veto at f+1, escalate to human) | `hive-mind_consensus`, `hive-mind task -c` |
| Workers | The agents in `.claude/agents/`, dispatched with the Agent tool | Claude Flow workers (`hive-mind spawn`) |

**Rule: the native hive is the system of record.** Use Claude Flow for its extra capabilities, then record outcomes, decisions and task state in the native `hive-memory` tools so every agent and the standup report see them.

## Queen-led coordination (native)

1. `memory_recall` for the objective; read the Requirements backlog in `CLAUDE.md`.
2. `objective_create`, then `task_add` per task with `agent` and `depends_on`.
3. Dispatch every task returned by `task_list` with `ready: true` through the Agent tool, in parallel when independent. Each brief is self-contained: task id, acceptance criteria, files owned, memory keys, what to return.
4. Integrate reports, `task_update`, `memory_remember` decisions (pin contracts).
5. QA and security before done; consensus before merges and deployments; `approval_request` before anything irreversible.

Queen styles, chosen per objective rather than by flag:
- **Strategic** (research, planning): more specifier and architect work, consensus on the recommendation.
- **Tactical** (implementation): short plan, maximum parallel developer dispatch, QA gate.
- **Adaptive** (optimisation): measure first, iterate in small dispatches, keep the best result.

## Byzantine consensus

With n independent reviewers, f = floor((n-1)/3) may be wrong. Approve needs 2f+1 approvals; f+1 critical rejections veto; fewer critical rejections escalate to a human.

| n | f | approve at | veto at |
|---|---|---|---|
| 4 | 1 | 3 | 2 |
| 7 | 2 | 5 | 3 |

Run it with `/consensus-review <PR | branch | staged>`. Reviewers (`consensus-reviewer`) vote blind, one lens each.

## Claude Flow 3.85.6 commands (verified)

Through the wrapper (pinned version):

```bash
hive/scripts/claude-flow.sh init                 # .claude-flow/ state: hierarchical-mesh, byzantine, 15 agents
hive/scripts/claude-flow.sh spawn "<objective>"  # Claude Code under the Claude Flow queen
hive/scripts/claude-flow.sh task "<description>" # queue; task-consensus queues a critical task needing consensus
hive/scripts/claude-flow.sh work                 # run the oldest pending task through Claude Code
hive/scripts/claude-flow.sh status               # detailed status
hive/scripts/claude-flow.sh review-pr 123        # non-interactive hive review of a PR
```

Raw CLI equivalents: `npx -y claude-flow@3.85.6 hive-mind <init|spawn|status|task|work|join|leave|consensus|broadcast|memory|optimize-memory|shutdown>`. `spawn` options: `-n` count, `-r worker|specialist|scout`, `-t` type, `--claude`, `-o` objective, `-m` model, `--non-interactive`, `--dry-run`. `init` options: `-t` topology, `-c` consensus (default byzantine), `-m` max agents, `--memory-backend agentdb|sqlite|hybrid`.

The same operations are MCP tools on the `claude-flow` server (`hive-mind_init`, `hive-mind_spawn`, `hive-mind_status`, `hive-mind_consensus`, `hive-mind_memory`, `hive-mind_broadcast`, ...).

Never use Claude Flow's `--dangerously-skip-permissions`; the hive's approval gate and settings permissions must stay in force.

## Memory practice

- Recall before research; remember decisions, not chatter; hierarchical keys (`api/`, `db/`, `deploy/`, `bug/`, `spec/`, `skills/`).
- Pin only what every agent must honour. Unpinned memories halve in score every 14 days unless used.
- No secrets or personal data in memory.

## Troubleshooting

- No consensus (`escalate`): stop and ask the human with the dissenting rationale; do not re-run voters until they agree.
- Claude Flow server slow to start: the first `npx` download takes a minute; `hive/scripts/claude-flow.sh version` pre-fetches it.
- Diagnose the whole setup with `node --no-warnings hive/src/cli.mjs doctor`.
