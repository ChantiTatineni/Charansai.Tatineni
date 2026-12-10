---
description: Byzantine-tolerant review of a PR, branch or diff. Several independent reviewers vote; the change passes only with a 2f+1 quorum and no critical veto.
argument-hint: <PR number | branch | "staged"> [voters=4]
---
Run a consensus review of: **$ARGUMENTS**

1. Identify the change. For a PR number, read it with `gh api repos/{owner}/{repo}/pulls/<n>` and `.../files`; for a branch, `git diff main...<branch>`; for "staged", `git diff --cached`. Summarize it in two lines.
2. Open a proposal: `consensus_open` with a title, `ref`, and `voters` (default 4, tolerating 1 wrong reviewer; 7 tolerates 2).
3. Dispatch that many `consensus-reviewer` agents **in parallel, in one message**. Give each: the proposal id, a unique voter id (`reviewer-1`...), one lens (cycle correctness, security, performance, maintainability), and how to read the change. Tell them not to look at other votes.
4. When all have voted, `consensus_tally` with `close: true` and report the decision, the quorum math, and every critical finding with file:line.
5. Decision handling:
   - **approved**: say so. Merging or deploying is still a human action unless they asked you to do it, and production needs `approval_request`.
   - **rejected / vetoed**: list the fixes needed as tasks.
   - **escalate**: stop and ask the human to decide, quoting the dissent.
