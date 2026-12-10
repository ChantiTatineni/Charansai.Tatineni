#!/usr/bin/env bash
# Nightly: backup and decay memory, then wake the Queen for maintenance, then post the standup.
set -uo pipefail
. "$(dirname "$0")/../lib.sh"
cd "$HIVE_ROOT"
LOG="$HIVE_LOGS/nightly-$(date +%Y%m%d).log"
{
  echo "== $(date -u) nightly"
  hive backup
  hive decay
  claude -p "/nightly-maintenance" --permission-mode dontAsk --allowedTools $HIVE_UNATTENDED_TOOLS
  hive standup | notify
} >>"$LOG" 2>&1
