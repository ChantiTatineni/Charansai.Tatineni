#!/usr/bin/env bash
# One-time setup: checks prerequisites, installs the bridge dependencies, creates the memory database.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cd "$HIVE_ROOT"

node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22 || (a===22 && b<5)) { console.error("Node 22.5+ is required for node:sqlite (found "+process.versions.node+")"); process.exit(1) }'
command -v claude >/dev/null || echo "warning: Claude Code CLI not found. Install it: npm install -g @anthropic-ai/claude-code"

(cd hive && npm install --no-audit --no-fund)
hive init
hive remember hive/setup "Hive mind initialised on $(date -u +%Y-%m-%d). Shared memory lives in hive/.memory/hive.db." --importance 0.3
[ -f hive/.env ] || { cp hive/.env.example hive/.env; echo "created hive/.env from the example; fill in your tokens"; }
(cd hive && npm test)
echo
echo "Ready. Try: claude --agent queen-coordinator   or, inside claude:  /hive <objective>"
