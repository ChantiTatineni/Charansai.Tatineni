---
allowed-tools: Bash(node --no-warnings hive/src/cli.mjs:*)
description: Self-improving loop - mine repeated workflows from hive traces and turn the good ones into slash commands.
---
!`node --no-warnings hive/src/cli.mjs skills mine --write`

Dispatch the `skill-compiler` agent to review the drafts listed above and promote the worthwhile ones to `.claude/commands/learned/`. Then list the new commands for the user to review.
