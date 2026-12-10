---
description: Full SPARC test-driven pipeline (Specification, Pseudocode/Architecture, Refinement via TDD, Completion with review) across the specialist agents.
argument-hint: <objective>
---
Run the SPARC TDD pipeline for: **$ARGUMENTS**

You are the coordinator. Create an objective and a task per stage on the hive board, and dispatch each stage to its agent with a self-contained brief. Stages run in order; stage 4 workers run in parallel when they own different files.

1. **Specification**: `sparc-specifier` writes the spec and numbered acceptance criteria.
2. **Pseudocode and Architecture**: `system-architect` (and `database-architect` if data changes) produces the design, contracts, and file ownership split, with pseudocode for the non-trivial logic.
3. **Tests first (red)**: `qa-tester` writes failing tests that encode every acceptance criterion. Run them and confirm they fail for the right reason.
4. **Refinement (green, then refactor)**: `backend-developer` and/or `frontend-developer` implement until the tests pass, then refactor with the tests green. They may not edit the tests' expectations; a test they think is wrong goes back to `qa-tester`.
5. **Completion and review**: `qa-tester` runs the full suite; `security-auditor` reviews the diff. If the change will be merged or deployed, run `/consensus-review` on it.

Gate between stages: do not start a stage until the previous one's task is `done` with evidence. Finish with a report: acceptance criteria and their test status, files changed, open risks.

Optional interop: if the user prefers the Claude Flow orchestrator, the equivalent is `hive/scripts/claude-flow.sh sparc-tdd "$ARGUMENTS"`.
