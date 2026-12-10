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
  claude_run "/nightly-maintenance"
  hive standup | notify
} >>"$LOG" 2>&1
