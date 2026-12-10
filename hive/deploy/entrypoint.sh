#!/usr/bin/env bash
# Container start: trust /workspace for Claude Code, create the memory database, then run the command.
set -euo pipefail
if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi
node - <<'JS'
const fs = require('fs'), path = require('path'), os = require('os');
const file = path.join(os.homedir(), '.claude.json');
const cfg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
cfg.projects ??= {};
const p = (cfg.projects['/workspace'] ??= {});
p.hasTrustDialogAccepted = true;
p.enabledMcpjsonServers = [...new Set([...(p.enabledMcpjsonServers || []), 'hive-memory', 'github', 'claude-flow'])];
fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
JS
git config --global --add safe.directory /workspace >/dev/null 2>&1 || true
node --no-warnings /workspace/hive/src/cli.mjs init >/dev/null
exec "$@"
