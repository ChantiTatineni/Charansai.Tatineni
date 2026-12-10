---
allowed-tools: Bash(node --no-warnings hive/src/cli.mjs:*)
description: Hive standup report - done, in progress, blocked, consensus and approvals.
---
!`node --no-warnings hive/src/cli.mjs standup`

If the user asked for a different window ($ARGUMENTS), rerun `node --no-warnings hive/src/cli.mjs standup --hours <n>`. Summarize the report in at most eight lines: wins, blockers (with the agent that owns each), decisions waiting for a human, and the next three tasks the Queen should dispatch.
