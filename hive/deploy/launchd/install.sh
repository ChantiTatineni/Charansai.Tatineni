#!/usr/bin/env bash
# Installs the hive as launchd agents (macOS): scheduler always, bridge when configured.
set -euo pipefail
. "$(dirname "$0")/../../scripts/lib.sh"
AGENTS="$HOME/Library/LaunchAgents"
mkdir -p "$AGENTS"
NODE_BIN="$(command -v node)"
plist() {
  local label="com.hive-mind.$1"
  cat >"$AGENTS/$label.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$NODE_BIN</string><string>--no-warnings</string><string>$HIVE_ROOT/$2</string></array>
  <key>WorkingDirectory</key><string>$HIVE_ROOT</string>
  <key>EnvironmentVariables</key><dict>
    <key>CLAUDE_PROJECT_DIR</key><string>$HIVE_ROOT</string>
    <key>PATH</key><string>$(dirname "$NODE_BIN"):/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HIVE_LOGS/$1.out.log</string>
  <key>StandardErrorPath</key><string>$HIVE_LOGS/$1.err.log</string>
</dict></plist>
PLIST
  launchctl unload "$AGENTS/$label.plist" 2>/dev/null || true
  launchctl load -w "$AGENTS/$label.plist"
  echo "loaded $label"
}
plist scheduler hive/src/scheduler.mjs
if [ -n "${HIVE_BRIDGE:-}" ] && [ -n "${HIVE_ALLOWED_USERS:-}" ]; then plist bridge hive/src/bridge/index.mjs
else echo "bridge not loaded: set HIVE_BRIDGE and HIVE_ALLOWED_USERS in hive/.env and re-run"; fi
