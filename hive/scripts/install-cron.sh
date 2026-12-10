#!/usr/bin/env bash
# Installs (or with --remove, removes) the hive's cron entries for the current user. Idempotent.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
MARK="# hive-mind:$HIVE_ROOT"
current="$(crontab -l 2>/dev/null | grep -vF "$MARK" || true)"
if [ "${1:-}" = "--remove" ]; then
  printf '%s\n' "$current" | crontab -
  echo "hive cron entries removed"; exit 0
fi
S="$HIVE_ROOT/hive/scripts/cron"
entries="17 2 * * * $S/nightly.sh $MARK
23 3 * * 1 $S/weekly-security.sh $MARK
41 8 * * 1-5 $S/morning-standup.sh $MARK"
printf '%s\n%s\n' "$current" "$entries" | sed '/^$/d' | crontab -
echo "installed:"; printf '%s\n' "$entries"
echo "times are in this machine's local time zone; edit with: crontab -e"
