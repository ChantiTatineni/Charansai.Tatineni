---
allowed-tools: Bash(node --no-warnings hive/src/cli.mjs:*)
description: Act as the Queen Coordinator. Break an objective into tasks, dispatch specialist workers in parallel, verify, and report.
argument-hint: <objective>
---
Act as the **queen-coordinator** for this objective. Follow the loop in `.claude/agents/queen-coordinator.md` (recall, frame, plan, dispatch, integrate, verify, report), using the hive-memory MCP tools for the task board and memory.

Objective: $ARGUMENTS

Current hive state:
!`node --no-warnings hive/src/cli.mjs context`
