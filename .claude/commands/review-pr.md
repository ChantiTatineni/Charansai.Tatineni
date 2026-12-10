---
description: Fast tactical PR review by the security auditor and QA tester in parallel (use /consensus-review for high-stakes merges).
argument-hint: <PR number | branch>
---
Review **$ARGUMENTS** quickly.

Dispatch in parallel, in one message:
- `security-auditor`: security review of the diff only.
- `qa-tester`: check tests cover the change, run the relevant suite, report gaps.

Then give one combined verdict: ship, ship with follow-ups, or block, with findings ranked by severity and file:line. Do not post comments on GitHub unless the user asked.
