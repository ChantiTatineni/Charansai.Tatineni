#!/usr/bin/env bash
# Weekly: full security audit by the security auditor, summary to chat.
set -uo pipefail
. "$(dirname "$0")/../lib.sh"
cd "$HIVE_ROOT"
LOG="$HIVE_LOGS/security-$(date +%Y%m%d).log"
{
  echo "== $(date -u) weekly security"
  claude -p "Use the security-auditor subagent to audit this repository: secrets, dependencies, configuration and anything publicly served. File tasks for findings with task_add and record recurring issues in memory. End with a summary under 15 lines." \
    --permission-mode dontAsk --allowedTools $HIVE_UNATTENDED_TOOLS | tee /dev/stderr | notify
} >>"$LOG" 2>&1
