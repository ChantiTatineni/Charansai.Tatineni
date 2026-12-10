#!/usr/bin/env bash
# Full hive install on this machine. Safe to re-run.
#
#   ./hive/scripts/setup.sh [options]
#     --no-trust         do not mark this folder trusted for Claude Code
#     --no-claude-flow   skip Claude Flow (download, MCP server, hive-mind state)
#     --no-hivemind      skip the Activeloop Hivemind plugin
#     --cron             install the schedule into this user's crontab
#     --service          install background services (systemd on Linux, launchd on macOS)
#     --docker           build and start the Docker deployment (scheduler + bridge)
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cd "$HIVE_ROOT"

TRUST=1 CLAUDE_FLOW=1 HIVEMIND=1 CRON=0 SERVICE=0 DOCKER=0
for a in "$@"; do
  case "$a" in
    --no-trust) TRUST=0 ;; --no-claude-flow) CLAUDE_FLOW=0 ;; --no-hivemind) HIVEMIND=0 ;;
    --cron) CRON=1 ;; --service) SERVICE=1 ;; --docker) DOCKER=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "unknown option $a"; exit 1 ;;
  esac
done
step() { printf '\n== %s\n' "$*"; }

step "Prerequisites"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22 || (a===22 && b<5)) { console.error("Node 22.5+ is required for node:sqlite (found "+process.versions.node+")"); process.exit(1) }'
command -v git >/dev/null || { echo "git is required"; exit 1; }
if ! command -v claude >/dev/null; then
  echo "installing Claude Code"
  npm install -g @anthropic-ai/claude-code
fi
claude --version

step "Hive runtime"
(cd hive && npm install --no-audit --no-fund)
hive init
hive remember hive/setup "Hive mind installed on $(date -u +%Y-%m-%d) at $HIVE_ROOT. Run 'node --no-warnings hive/src/cli.mjs doctor' to check it." --importance 0.3 >/dev/null
[ -f hive/.env ] || { cp hive/.env.example hive/.env; echo "created hive/.env from the example: add your tokens there"; }

if [ "$TRUST" = 1 ]; then
  step "Trust this folder in Claude Code (project settings, hooks and MCP servers apply, including headless runs)"
  node - "$HIVE_ROOT" <<'JS'
const fs = require('fs'), path = require('path'), os = require('os');
const file = path.join(os.homedir(), '.claude.json');
const cfg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
cfg.projects ??= {};
const p = (cfg.projects[process.argv[2]] ??= {});
p.hasTrustDialogAccepted = true;
p.enabledMcpjsonServers = [...new Set([...(p.enabledMcpjsonServers || []), 'hive-memory', 'github', 'claude-flow'])];
if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak-hive');
fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
console.log(`trusted ${process.argv[2]} in ${file} (backup: ${file}.bak-hive)`);
JS
fi

if [ "$CLAUDE_FLOW" = 1 ]; then
  step "Claude Flow 3.85.6 (MCP server + hive-mind state)"
  hive/scripts/claude-flow.sh version
  [ -d .claude-flow/hive-mind ] || hive/scripts/claude-flow.sh init
fi

if [ "$HIVEMIND" = 1 ]; then
  step "Activeloop Hivemind plugin"
  claude plugin marketplace add activeloopai/hivemind || echo "marketplace add failed (already added, or no access to github.com)"
  claude plugin install hivemind@hivemind || echo "plugin install failed; inside claude run: /plugin install hivemind"
  echo "Sign in once inside claude with /hivemind:login (needs a deeplake.ai account)."
  echo "Note: once signed in, Hivemind uploads session traces to Deeplake. Set HIVEMIND_CAPTURE=false to stop capture."
fi

step "Self-test"
(cd hive && npm test --silent) | grep -E '^# (pass|fail)'

if [ "$CRON" = 1 ]; then step "Cron"; hive/scripts/install-cron.sh; fi
if [ "$SERVICE" = 1 ]; then
  step "Background services"
  if [ "$(uname)" = Darwin ]; then hive/deploy/launchd/install.sh; else hive/deploy/systemd/install.sh; fi
fi
if [ "$DOCKER" = 1 ]; then
  step "Docker"
  export HIVE_UID="$(id -u)" HIVE_GID="$(id -g)"
  PROFILE=(); [ -n "${HIVE_BRIDGE:-}" ] && [ -n "${HIVE_ALLOWED_USERS:-}" ] && PROFILE=(--profile bridge)
  docker compose -f hive/deploy/docker-compose.yml ${PROFILE[@]+"${PROFILE[@]}"} up -d --build
fi

step "Health check"
hive doctor || true

cat <<'NEXT'

Next:
  1. Put your tokens in hive/.env (see the warnings above), then re-run: node --no-warnings hive/src/cli.mjs doctor
  2. Start the Queen:                 claude --agent queen-coordinator
  3. Keep it running 24/7 (pick one): ./hive/scripts/setup.sh --docker | --service | --cron
NEXT
