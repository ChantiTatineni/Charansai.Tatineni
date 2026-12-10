#!/usr/bin/env bash
# Optional interop with the Claude Flow orchestrator (github.com/ruvnet/claude-flow).
# The native hive (agents, /hive, /sparc-tdd, /consensus-review) works without it.
# CLAUDE_FLOW_BIN overrides the launcher, e.g. "npx claude-flow@alpha".
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cd "$HIVE_ROOT"
CF="${CLAUDE_FLOW_BIN:-npx claude-flow}"
cmd="${1:-help}"; shift || true
case "$cmd" in
  init)        $CF init ;;
  sparc-tdd)   $CF sparc tdd "$*" --hive-mind ;;
  spawn)       $CF hive-mind spawn "$*" --queen-type "${QUEEN_TYPE:-strategic}" ;;
  review-pr)   $CF hive-mind spawn "Review PR #$1" --queen-type tactical ;;
  status)      $CF hive-mind status ;;
  *) echo "usage: $0 init | sparc-tdd <objective> | spawn <objective> | review-pr <number> | status"; exit 1 ;;
esac
