---
description: Run the next Kiganto OS build task through builder → QA → (security) with at most 3 rounds
argument-hint: "[task id, e.g. P1-T03 — optional; default = next unblocked task]"
---

Run one task of `BUILD_PLAN.md` end to end. Task requested: `$ARGUMENTS` (if empty, pick the next one).

1. **Pick.** Use the **architect** agent. It returns the first `[ ]` task whose dependencies are `[x]` and whose `Needs` questions are answered in `QUESTIONS.md` or have a safe default. If none qualifies, report what blocks each candidate and stop. Mark the chosen task `[~]`.
2. **Build (round n).** Launch the owner agent named in the task row (two owners = run them in the order given). Give it:
   - the task row verbatim;
   - the doc sections it references;
   - the exact write paths;
   - on rounds 2 and 3, the previous QA report.

   It must write `orchestration/reports/<ID>-build.md` in this format:

   ```
   # <ID> build report, round <n>
   ## Changed files
   ## What was done (short)
   ## Commands run and real output (lint, typecheck, unit, supabase test db, spec check, e2e)
   ## Acceptance criteria: each one with evidence
   ## TODO(Q-xx) defaults used
   ## Anything outside the write paths that is needed
   ```
3. **QA.** Launch the **qa-tester** agent with the task row and the build report. It writes `orchestration/reports/<ID>-qa.md` ending in `PASS`, `FAIL` or `BLOCKED`.
4. **Security.** If the task touches RLS, auth, edge functions, secrets, storage, fixtures or integrations, launch the **security-reviewer**. A High finding counts as FAIL.
5. **Loop.** On FAIL, go back to step 2 with the reports, up to round 3. After a third FAIL, mark the task `[!]`, log it, and stop with a short summary for the human.
6. **Close.** On PASS:
   - mark the task `[x]` in BUILD_PLAN.md;
   - append to LOG.md: `YYYY-MM-DD | <ID> | rounds: n | PASS | files: k | TODO: Q-..`;
   - tell the human in 3 to 5 lines what now works and how to see it.

Never skip QA. Never mark `[x]` on the builder's word alone.
