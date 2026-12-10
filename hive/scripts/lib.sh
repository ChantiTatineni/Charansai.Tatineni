# Shared setup for hive scripts: repo root, env file, log dir.
HIVE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export CLAUDE_PROJECT_DIR="$HIVE_ROOT"
if [ -f "$HIVE_ROOT/hive/.env" ]; then set -a; . "$HIVE_ROOT/hive/.env"; set +a; fi
HIVE_LOGS="$HIVE_ROOT/hive/.memory/logs"
mkdir -p "$HIVE_LOGS"
hive() { node --no-warnings "$HIVE_ROOT/hive/src/cli.mjs" "$@"; }
notify() { node --no-warnings "$HIVE_ROOT/hive/src/notify.mjs" "$@"; }
# Tools an unattended Claude run may use, as ONE comma-separated value (Claude Code's
# --allowedTools format). Always pass it quoted: "$HIVE_UNATTENDED_TOOLS".
# Everything else is refused because unattended runs use --permission-mode dontAsk.
HIVE_UNATTENDED_TOOLS="Read,Grep,Glob,Agent,mcp__hive-memory,Bash(node --no-warnings hive/src/cli.mjs:*),Bash(npm test:*),Bash(npm audit:*),Bash(git log:*),Bash(git diff:*),Bash(git status:*),Write(.claude/commands/learned/**),Write(.claude/skill-drafts/**),Edit(.claude/commands/learned/**)"
# Runs Claude Code headless: claude_run "<prompt>"
claude_run() { claude -p --permission-mode dontAsk --allowedTools "$HIVE_UNATTENDED_TOOLS" -- "$1"; }
