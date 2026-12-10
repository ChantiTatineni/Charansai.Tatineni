#!/usr/bin/env bash
# Installs the hive as systemd user services (Linux): hive-scheduler always, hive-bridge
# when HIVE_BRIDGE is configured. Survives logout if lingering is enabled.
set -euo pipefail
. "$(dirname "$0")/../../scripts/lib.sh"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$UNIT_DIR"
NODE_BIN="$(command -v node)"
unit() {
  cat >"$UNIT_DIR/$1.service" <<UNIT
[Unit]
Description=Hive mind $2
After=network-online.target

[Service]
WorkingDirectory=$HIVE_ROOT
Environment=CLAUDE_PROJECT_DIR=$HIVE_ROOT
Environment=PATH=$(dirname "$NODE_BIN"):/usr/local/bin:/usr/bin:/bin
EnvironmentFile=-$HIVE_ROOT/hive/.env
ExecStart=$NODE_BIN --no-warnings $HIVE_ROOT/$3
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
UNIT
}
unit hive-scheduler scheduler hive/src/scheduler.mjs
unit hive-bridge "chat bridge" hive/src/bridge/index.mjs
systemctl --user daemon-reload
systemctl --user enable --now hive-scheduler.service
if [ -n "${HIVE_BRIDGE:-}" ] && [ -n "${HIVE_ALLOWED_USERS:-}" ]; then
  systemctl --user enable --now hive-bridge.service
else
  echo "hive-bridge installed but not started: set HIVE_BRIDGE and HIVE_ALLOWED_USERS in hive/.env, then: systemctl --user enable --now hive-bridge"
fi
loginctl enable-linger "$USER" 2>/dev/null || echo "to keep services running after logout: sudo loginctl enable-linger $USER"
systemctl --user --no-pager status hive-scheduler.service | head -5
