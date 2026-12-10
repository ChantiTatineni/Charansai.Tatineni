---
description: Overnight maintenance run for the Queen - memory decay, backup, health checks, skill mining, and a standup report.
---
Run the hive's nightly maintenance. Do not deploy, push, or change production; anything that needs a human goes through `approval_request`.

1. `node --no-warnings hive/src/cli.mjs backup` and `node --no-warnings hive/src/cli.mjs decay`.
2. `cd hive && npm test` to check the hive itself.
3. Dispatch `security-auditor` for a quick dependency and secrets sweep of changes since yesterday (`git log --since=yesterday`).
4. `node --no-warnings hive/src/cli.mjs skills mine --write`; if drafts exist, dispatch `skill-compiler`.
5. Record notable findings with `memory_remember` and create tasks for anything that needs fixing.
6. End with the output of `node --no-warnings hive/src/cli.mjs standup`.
