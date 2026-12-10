#!/usr/bin/env bash
# Claude Flow (published as "ruflo") interop, pinned to a version whose commands
# were checked. The native hive (/hive, /sparc-tdd, /consensus-review) does not need it.
#   CLAUDE_FLOW_VERSION  override the pinned version
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cd "$HIVE_ROOT"
CF_VERSION="${CLAUDE_FLOW_VERSION:-3.85.6}"
cf() { npx -y "claude-flow@$CF_VERSION" "$@"; }
cmd="${1:-help}"; shift || true
case "$cmd" in
  init)       cf hive-mind init -t hierarchical-mesh -c byzantine -m 15 ;;
  spawn)      cf hive-mind spawn --claude -o "$*" ;;            # interactive Claude Code with hive-mind prompt
  spawn-bg)   cf hive-mind spawn --claude --non-interactive -o "$*" ;;
  review-pr)  cf hive-mind spawn --claude --non-interactive -o "Review PR #$1 for correctness, security, performance and maintainability; reach byzantine consensus before recommending merge" ;;
  task)       cf hive-mind task -d "$*" ;;
  task-consensus) cf hive-mind task -d "$*" -p critical -c ;;
  work)       cf hive-mind work "$@" ;;
  status)     cf hive-mind status --detailed ;;
  consensus)  cf hive-mind consensus "$@" ;;
  memory)     cf hive-mind memory "$@" ;;
  version)    cf --version ;;
  *) cat <<USAGE
usage: $0 <command>
  init                      create .claude-flow/ hive state (byzantine consensus, hierarchical mesh)
  spawn <objective>         open Claude Code under the Claude Flow hive-mind queen
  spawn-bg <objective>      same, non-interactive
  review-pr <number>        non-interactive hive review of a PR
  task <description>        queue a task; task-consensus queues a critical one requiring consensus
  work [--task id]          run the next queued task through Claude Code
  status | consensus [...] | memory [...] | version
USAGE
     exit 1 ;;
esac
