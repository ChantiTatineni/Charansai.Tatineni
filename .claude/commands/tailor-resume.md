---
description: ATS-tailor the owner's one-page resume to a job description - honest, JD-mirrored, DOCX + PDF + report in ~/Downloads/NEW jobs.
argument-hint: <paste the job description, or a path to it> [plus any clarifications such as "I used Windchill"]
allowed-tools: Bash(node --no-warnings hive/src/cli.mjs:*)
---
Tailor the resume for this job:

$ARGUMENTS

Profile status: !`node --no-warnings hive/src/cli.mjs resume profile 2>&1 | head -8`

Steps:
1. If the profile is missing, ask the owner once to paste their base resume as plain text. Save it to a file and run `node --no-warnings hive/src/cli.mjs resume import <file>`. Show them the parsed roles and ask whether any client must stay confidential; record each one with `resume confidential add`. This is the only setup question.
2. Dispatch `resume-tailor` with:
   - the full JD text, verbatim;
   - every clarification the owner gave, word for word;
   - the instruction to record clarifications as facts before using them.
3. Dispatch `ats-reviewer` on the job folder it returns.
4. If the verdict is FIX, send the numbered fix list back to `resume-tailor` to apply, then review once more. Stop after 2 review rounds and report honestly whatever remains.
5. Reply in no more than 12 lines:
   - the folder and file paths (DOCX, PDF, report);
   - the reviewer score with its breakdown;
   - tier-1 keyword coverage;
   - the facts recorded this run;
   - the gap report in one or two lines, including any gap tailoring cannot close.
   Do not paste the whole resume unless asked.
