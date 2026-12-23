# P1-T15 QA review, round 1

Reviewer: qa-tester (the same agent also wrote `P1-T15-security.md`; the two reports are kept apart).
Head: `0988232` on p1-t15 (draft PR #14). The task diff is `git diff 0988232^1 0988232` minus the merged
foundation files.

Evidence comes from three places:
- my own kdb (`kdb-qs15`), fresh `up` of this worktree: 36 migrations and the seeds. Every probe ran as a
  seeded person in a rolled-back transaction. The cut-off times were moved relative to `now()` through
  `settings`, so both sides of each boundary are real database results. Probe file:
  `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qs15\probe_qa.sql` (plus `p3.sql`);
- reading the pages and components;
- CI on PR #14 for e2e. Per the new speed rules, no local e2e was run.

The probe ran at 2026-12-23 23:11 IST, a Wednesday. People: 03 DMH, 06 Sales exec (Mon–Sat), 07 Sales ops,
08 AM, 09 Team Lead, 10 Employee, 11 HR, 12 Talent.

Not reported, per the coordinator: future-day drafts (round 2), HR on `/updates`, and the single late-time
source (round 2).

## 1. Submit and late filing (database-set `submitted_at` and `is_late`)

| # | Case | Result |
|---|---|---|
| Q1a | Today, cut-off set to now + 2 min, nothing filed | board `due` |
| Q1b, Q1c | Submit today before the cut-off (client sent `2000-01-01`) | `is_late = false`, `submitted_at` is the database's now; board `submitted` |
| Q1d | Cut-off set to now − 2 min, nothing filed | `missing` |
| Q1e, Q1f | Submit today after the cut-off | `is_late = true`; board `late` |
| Q1g | Malformed `daily_update_cutoff` | falls back to 19:00 IST |
| Q2 | A past working day filed now | `late` |
| Q8a, Q8b | Weekly `week_start` on a Tuesday; next Monday | both `22023` |
| Q8c | This week, due set to now + 2 min | `due` |
| Q8d, Q8e | Submit before the due time (sent `2000-01-01`, `submitted_by = 10`) | `is_late = f`, database time, `submitted_by = 09` |
| Q8f, Q8g | Last week filed after its due time | `is_late = t` |
| Q8h | Weekly board, 3 weeks | `21 Dec submitted`, `14 Dec late`, `07 Dec missing`, `can_write = true` |
| Q8k, Q8l | Move a submitted week; unsubmit | `42501`; stays submitted |
| work_updates | Monday 11:00 IST and 19:00 IST as absolute times | pinned (`2027-03-01 05:30Z`, `2027-03-03 13:30Z`) |

## 2. Boards: holidays, leave, Mon–Sat, day off, not due (G-09, G-10)

| # | Case | Result |
|---|---|---|
| Q3a | A holiday, nothing filed (HR's board) | `off:QA holiday` (the holiday's name) |
| Q4a | Saturday: Mon–Fri person (10) / Mon–Sat person (06) | `off` / `missing` |
| Q4b | Sunday, both | `off` / `off` |
| Q5a | Approved leave, seen by DMH, HR and Founder | `leave` for all three |
| Q5b | Pending leave | `missing` (correct: not approved) |
| Q5f | `employment_status = on_leave` | `leave` |
| Q6a | Before `joined_on` / on the joining day | `not_due` / `missing` |
| Q6b | After `exit_on` | `not_due` |
| Q7a, Q7b | `to` in the future / the whole range in the future | clamped to today / 0 rows |
| Q7c | Exempt Founder and BH on HR's board | 0 rows |
| Q7d | Every status over 31 days (HR) | `late 4, leave 27, missing 252, not_due 31, off 57, submitted 1` |
| Q7e | Any null status | 0 |
| **Q3b** | **An update filed now for that holiday** | **`is_late = true`, board `late`** (QA-1) |
| **Q4c** | **The Mon–Fri person files for Sunday (a day off)** | **`is_late = true`, board `late`** (QA-1) |

**G-10.** A missing day reads "Update not submitted" (`MISSING_LABEL.update`). The summary counts it as
"n updates not submitted", and an unknown status from a newer database is read as missing, never as done
(`groupBoard`). A draft counts as not submitted (pinned in work_updates). The weekly board says
"Summary not submitted". No status is ever shown as zero or "no work".

## 3. Remarks (G-15)
- **Each update has its own remark.**
  - `ThreadBadge recordType="daily_update"` is on "mine", on every submitted cell of the team board
    (`data-remark-anchor` set) and in `UpdateView`.
  - `record_facts` gives "Jai T. · daily update 22 Dec", owned by the author (pinned).
  - `model.ts` gives the Go to link `/updates?update=<id>`.
- **Each weekly summary has its own remark.**
  - `ThreadBadge recordType="department_summary"` is on the form, on every summary cell and on the detail view.
  - `record_facts` gives "Social media · weekly summary 21 Dec", owner 09, `/updates/weekly` (Q8m).
- **Readers** (`threads.record_readers`):
  - Jai's update: `01,02,03,09,10`;
  - the summary: `01,02,03,09`;
  - HR is not a reader, except of its own report's update (security L-1).
- **HR's view** shows no badges.
- **The steering note** under the page remarks bar is shown to everyone except HR (P1-T09 R2-I1).

## 4. Optional reopen reason
- Reopen opens a small form labelled "Reopen this remark", with "Reason for reopening (optional)" (a visible
  label, max 500, autofocus), then Reopen and Cancel.
- An empty reason reopens as before. A reason is posted after `moveThread` succeeds, as "Reason for reopening:
  …". See QA-3.

## 5. Pages, keyboard and accessible names
- `/updates`: three views in a `nav aria-label="Update views"` with `aria-current`.
  - The form fields have visible `<label htmlFor>`, `aria-invalid` and `aria-describedby`, and errors use
    `role="alert"`, status `role="status"`. "No blocker" is a labelled checkbox.
  - Board cells are a real `<table>` with an sr-only caption, `th scope`, and per-cell sr-only text
    "Person, day: status" (the axe `label-content-name-mismatch` fix from build run 2).
  - Empty, error and NoAccess states are present.
- `/updates/weekly`: NoAccess for roles below Team Lead. The selects and the form are labelled, and the board
  cells carry the same pattern.
- All pages call `requireMe()`.
- The text is sentence case with lucide icons and no emoji.
- I did not drive the pages in a browser (no local e2e). Keyboard reach and axe on the mine, team and status
  views are covered by f10-updates, which passed in CI.

## 6. Mutants on 07 (4, the speed-rule maximum; the riskiest new rules)
Each mutant was applied as a one-line `create or replace` of the function on kdb. Then
`triggers/work_updates.test.sql` ran, and the original function (from `pg_get_functiondef`) was restored and
compared.

| # | Mutant (one line in 07) | Result | First failing tests |
|---|---|---|---|
| M1 | D1: `new.work_date > work.local_date(now())` becomes `false` (future days allowed) | KILLED, 5 not ok | #21 "L-4: no update for tomorrow (IST)", #22, #24 |
| M2 | first submission: `new.submitted_at := old.submitted_at;` becomes `null;` | KILLED, 10 not ok | #17 "a submitted update stays submitted and late", #19, #20 |
| M3 | board reach: `(v_hr or can_see_person_work(p.id))` becomes `(true)` | KILLED, 4 not ok | #33 "board as the Team Lead…", #44, #46 "board as Finance: only themselves" |
| M4 | D2: the submitted-day freeze condition becomes `false` | KILLED, 10 not ok | #19 "a submitted update cannot be moved onto a missed day", #20 |

4 of 4 killed. After each mutant the original was restored and checked to be identical to `pg_get_functiondef`.
Driver: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qs15\mutants.py`.
QA-1 is not caught by any test today, because there is no case that files on a non-working day.

## Findings

### QA-1 (Medium) An update for a non-working day is marked late
- **Symptom.** `is_late` is `submitted_at > daily_update_due(work_date)` for any day.
  - Someone who files for a holiday (Q3b) or their own day off (Q4c) after 19:00 that day gets
    `is_late = true`.
  - The board puts the "submitted" branch before "off", so the cell shows "Submitted late" (attention tone)
    instead of off.
- **Why it matters.** docs/02 F10 says "Holidays and the person's non-working days are skipped". The BUILD_PLAN
  criterion asks for statuses "per working day, with holidays and per-person working days from the helpers". A
  day that is not due cannot be late, and the late flag feeds the on-time KPIs (EMP-04, TL-04).
- The same applies to approved-leave days. I found this by reading the code and did not probe it.
- **Fix.** In `work_daily_updates_flow` (D3), set `is_late := false` when
  `not work.is_working_day(new.work_date, new.person_id)` or the person is on approved leave that day. In the
  board, show such a day as `submitted` (or as `off` with the update's link).
- **Tests to add.**
  - work_updates: a holiday and a non-working weekday, each filed the next day, give `is_late = false`.
  - The board shows that day as not late.

### QA-2 (Low) The weekly summary's week label reads as the wrong week
- `week_start` is the Monday the summary is due, which matches the alert rule. It covers the week before.
- The page says "Week of Mon 21 Dec … Due Mon 21 Dec, 11:00". A Team Lead will read that as a summary of
  21–27 Dec.
- **Fix.** Label it "Due Mon 21 Dec (week of 14 Dec)", or "Summary for 14–20 Dec". The text is web only, and
  the remark label in `record_facts` should match.

### QA-3 (Low) The reopen reason can be lost
- `ReopenAction` closes the form and clears the reason before the move finishes. If `moveThread` fails, the
  typed reason is gone (G-15: typed input is never lost).
- After Cancel or submit, focus is not returned to the Reopen button.
- If the move succeeds but `sendReply` fails, the remark reopens without the reason. A notice is shown, but the
  text is gone.
- **Fix.** Keep `asking` and `reason` until `onAction` resolves, and clear them only on success. Return focus to
  the Reopen button.

### QA-4 (Info) The weekly board covers only departments led by a Team Lead
- Departments led by someone with another role, or with no lead, never appear, so they are never shown as
  "Summary not submitted". In the seed only Social media appears (Q9 lists the others).
- This matches the `weekly_summary_missing` rule and docs/02 ("each Team Lead submits one"). It is listed so the
  coordinator knows.

### QA-5 (Info) Reach on the team board for the OH, DMH and Head of Sales
- The OH's team view is empty in the seed, because the board reach is the line (`can_see_person_work`), not the
  docs/04 §3 "S" scope. Security I-2 has the details.
- The page's empty state handles it.

### QA-6 (Info) Out-of-path files
- The migration, its test, the threads components and `nav.ts` are outside BUILD_PLAN's write paths. They are
  declared in the build report.

## Gates
| Gate | Where | Result |
|---|---|---|
| `kdb.sh all` (timeout 2700 s), fresh `up` of `0988232` | kdb-qs15 | `kdb summary: files=58 tests=5024 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10 ("sign-out: the session's refresh tokens went with it"). The other 57 files are ok |
| `pnpm typecheck` | web | `✓ Types generated successfully`, no tsc errors |
| `pnpm lint` | web | eslint, no output (clean) |
| `pnpm exec prettier --check .` | web | "All matched files use Prettier code style!" |
| `pnpm test` | web | `Test Files 52 passed (52)`, `Tests 789 passed (789)`, exit 0 |
| `python spec/spec.py` | repo | `ok: 113 tables, 1561 columns, … 2477 schema tests`. `git status` shows only my two reports |
| e2e f10-updates (and the full e2e) | GitHub CI, PR #14 (from the coordinator) | passed: 77 e2e and 5048 db tests. Not run locally (speed rule 1) |

I did not run `pnpm build`: the build report and CI ran it, and this review changed no code. The kdb container
was removed at the end (`kdb.sh down qs15`).

## Verdict
- One Medium defect (QA-1): a non-working day can show as "Submitted late". This goes against docs/02 F10 and the
  task's acceptance criterion on holidays and per-person working days.
- The fix is small: one trigger condition, one board branch and two tests. It fits in round 2, which is already
  planned.
- Everything else asked for passes: the boundaries, leave, Mon–Sat and days off, not due, G-10, the separate
  remarks, the reopen reason, and HR's status-only reach.

FAIL
