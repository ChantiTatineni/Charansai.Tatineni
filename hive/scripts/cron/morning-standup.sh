#!/usr/bin/env bash
# Weekday mornings: post the standup to chat. No model call, so it costs nothing.
set -uo pipefail
. "$(dirname "$0")/../lib.sh"
hive standup | notify
