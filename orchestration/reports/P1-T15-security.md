# P1-T15 security review, round 1

Reviewer: security-reviewer (the same agent also wrote `P1-T15-qa.md`; the two reports are kept apart).
Head: `0988232` on p1-t15 (draft PR #14). Task diff: `git diff 0988232^1 0988232` minus the merged
foundation files, that is `supabase/migrations/20261223175000_07_updates.sql`,
`supabase/tests/triggers/work_updates.test.sql`, `web/src/app/(app)/updates/**`, `web/e2e/f10-updates.spec.ts`,
`web/src/components/threads/{Composer,Conversation,model}.tsx|ts`, `web/src/lib/nav.ts` and its test, and
`web/src/types/database.ts`.

Evidence: probes on my own kdb (`kdb-qs15`, 36 migrations and the seeds of this worktree). Every probe ran as a
seeded person (`set local role authenticated` plus JWT claims) inside one transaction that was rolled back.
Probe files: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qs15\probe_sec.sql` and
`C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qs15\p2.sql`. People: 01 Founder, 02 BH,
03 DMH, 04 OH, 05 Head of Sales, 06 Sales exec, 09 Team Lead, 10 Employee (reports to 09), 11 HR, 12 Talent
(reports to HR), 13 Finance, 14 Portal Admin. The fixture updates have content `SECRET-JAI` (10) and
`SECRET-LOKESH` (12).

Not reported, per the coordinator: future-day drafts (round 2), HR on `/updates` (accepted), and the single
late-time setting (round 2).

## Result: no High or Medium finding. 2 Low, 5 Info.

## 1. HR's status-only reach

| # | Path | Probe as HR (11) | Result |
|---|---|---|---|
| S1a | `select completed from daily_updates` | | `42501 permission denied` |
| S1b | WHERE oracle on a hidden column (`where completed like 'SECRET%'`) | | `42501` |
| S1c | ORDER BY oracle (`order by completed`) | | `42501` |
| S1d | UPDATE with a WHERE on a hidden column | | `42501` |
| S2a | `daily_updates_public` for Jai | | content `null` |
| S2b | WHERE oracle through `daily_updates_public` | | only Lokesh's update (12, HR's own report, see L-1). For Jai: `<none>` |
| S2c | `private.daily_updates_hidden(<Jai's id>)` called directly | | no row |
| S2d | `daily_update_items` | | 0 rows |
| S3 | `daily_update_board` | | `late, -, update_id present`: status only. The function returns no content column |
| S5c, S5d | `threads` and `thread_messages` on Jai's update, after the TL raised a remark | | 0 and 0 |
| S5e | `notifications` about the remark | | 0 |
| S5f | `thread_badges_for` on Jai's update | | `0,0` (the TL gets `1,0`) |
| S5h | the TL mentions HR in that remark | | `42501 Kavya T. can't see this record (docs/03 §1)` |
| S5j, S5k | `can_see_thread_record`, `can_see_record('daily_update')` | | `f`, `f` |
| S5l | page remarks of `updates` (`can_see_page`) | | `f`. `PageRemarksBar` renders nothing when this is false |
| S5m | `audit_log` | | 0 rows (Founder and Portal Admin only; the daily update content is on the Founder allowlist of 03_rls_platform) |
| S5n | `search_records('SECRET')` | | 0 (the search covers brands, tasks, people and opportunities only) |
| S5o | alerts on update records | | 0 |
| S5i | `threads.record_facts` executable by authenticated | | `f` (owner-only, as before) |
| S7h | HR updates Jai's row | | 0 rows (the update policy is the author's only) |

HR therefore reads `submitted_at` and `is_late` (and the row id) and nothing else, through the table, both
views, the board, remarks, notifications, badges, search, audit_log and the API. The web layer adds nothing:
`loadUpdate` reads only `daily_updates_public` and then checks `can_see_daily_update`. The HR board renders no
links and no badges (`statusOnly`), and `?update=` gives "This update is not available".

## 2. Reach of other people (docs/04 §3, §6)

| # | Probe | Result |
|---|---|---|
| S4a | Sales exec (06) reads someone else's content | `<none>` |
| S4b | Employee (10) reads the TL's (09) rows | `<none>` |
| S4c | Talent (12) on `daily_updates` | 1 row (their own) |
| S4d | Finance board | only themselves |
| S4e | DMH board | DMH, the TL and the Employee (their line) |
| S4f | Head of Sales board | HoS, 06, 07, 08 (their line) |
| S4g | OH board | only themselves (no line in the seed), see I-2 |
| S4h | Portal Admin board | 7 rows: their own row only (I-3) |
| S4i | `anon` executes the board | `f` |
| S7g | Employee inserts an update for the TL | `42501` (RLS) |

Remark readers, through `threads.record_readers` (QA probe Q8o, Q8n, p3):
- Jai's update: `01,02,03,09,10`;
- the Social media weekly summary: `01,02,03,09`;
- Lokesh's update: `01,02,11,12`.

No one outside docs/04 is included, and HR is not a reader of anything but its own report's update (L-1).

## 3. Leave and holiday data on the boards
- The board returns only `status` and `note`. `note` is the holiday's name, and only on a non-working day
  without an update. The leave reason, kind and dates are never returned.
- The leave lookup runs as the caller (security invoker) on the person/status/date columns. A DMH reading
  `leave_requests.reason` gets `42501 permission denied` (Q5c), so the board cannot be used to reach it.
- "On leave" is shown only for people already in the caller's board reach (line, top, HR).
- Holidays are company-wide (`holidays.day` unique, readable by everyone signed in), so the name adds nothing.

## 4. New record types `daily_update` and `department_summary`
- `threads.record_types()` gains both. `can_see_thread_record` sends both to the existing
  `private.can_read_record_content`: `daily_updates_hidden`, that is `can_see_person_work`, for an update, and
  `can_see_department_summary` for a summary. That function is unchanged.
- `record_facts`, owner-only:
  - update: label "Jai T. · daily update 22 Dec", owner the author, `/updates`;
  - summary: "Social media · weekly summary 21 Dec", owner the submitter (09), `/updates/weekly`.
  The labels carry the name and the date only, never content.
- Notifications (S5b): the TL's remark sent exactly one row, to the author (10), with title
  "Isha T. assigned you a question on Jai T. · daily update 22 Dec", the remark's own text as body, and link
  `/updates?thread=…&msg=…`. Recipients go through `person_sees`. Only readers are told, and HR gets nothing
  (S5e).
- The reopen reason is posted through the ordinary `sendReply` path as the signed-in person, so RLS and the
  mention guard apply. It is visible to the remark's readers only, which is the decision in the build report.

## 5. Trigger bypass

| # | Attempt as the Employee | Result |
|---|---|---|
| S7a | Upsert (`on conflict do update`) moving a submitted update to another day, with `submitted_at = 2000-01-01` and `is_late = false` | `42501 The day of a submitted daily update does not change` |
| S7b, S7c | Upsert rewriting `submitted_at` and `is_late` | runs; the row keeps the database's time and `is_late = true` |
| S7d | Upsert for tomorrow | `22023` (the BEFORE INSERT fires before the conflict check) |
| S7e, S7f | `is_late = false` on a draft | stored as `null` |
| Q8d, Q8e (QA probe) | TL inserts a summary with `submitted_at = 2000-01-01`, `submitted_by = 10` | the database time, `submitted_by = 09`, `is_late = f` |
| Q8k, Q8l | Move a submitted week; unsubmit | `42501`; stays submitted |

Other checks:
- S8: no security-definer function in the database writes `daily_updates` or `department_summaries`. So no
  definer path runs the triggers as `postgres` and skips the signed-in rules.
- The trigger functions are executable by nobody signed in (pinned in work_updates).
- S9: authenticated keeps INSERT and UPDATE on `is_late`, `submitted_at` and `person_id`. The triggers and
  RLS override these, as shown above.
- The service_role path: see L-2.

## 6. The `/updates` HR nav change
- HR gets `/updates` with `mine`, `status`, and `team` only when HR has reports (`hasReports`).
- `threads.pages()` still leaves HR out of the `updates` page remarks (S5l). `PageRemarksBar` returns null, and
  the steering note is hidden for HR.
- The menu is a convenience. Every read is enforced as shown above (G-04).
- The coordinator accepted the change, so there is no finding.

## Findings

### L-1 (Low, needs a decision) HR reads the content and remarks of its own reports' updates
- The seed has Talent (12) reporting to HR (11). `can_see_person_work` is "the person, their line, Founder,
  BH", so HR, as line manager, reads `SECRET-LOKESH` through `daily_updates_public` (S2e) and is a reader of the
  remark on that update (`01,02,11,12`).
- docs/02 F10 ("managers up the line") allows this. docs/04 §6 says "HR gets `submitted_at` and `is_late` only"
  without excepting HR's own reports.
- P1-T15 did not introduce this; the helper is P1-T04's. The new remark type makes it reachable from remarks too.
- Proposed reading: the line rule wins, and HR sees status only for people outside its line. Record that in
  QUESTIONS.md or docs/04 §6. If the opposite is wanted, `can_see_person_work` needs an HR exclusion, which also
  changes 24_security_r2.

### L-2 (Low) service_role writes can backdate `submitted_at`
- For service_role the trigger derives `is_late` but does not stamp `submitted_at`. S7i: service_role moved a
  submitted update's time 30 days back, and `is_late` became `f`.
- service_role is trusted (G-05). But the P1-T22 sheet sync is the intended writer, and the sheet is the
  person's own. If the sync copies a time from a sheet cell, a person can file late and appear on time.
- Ask: P1-T22 stamps `submitted_at` with its own read time (or the row's first-seen time) and never a value from
  the sheet. A comment on D3 in 07 says so. No change to 07 is needed now.

### I-1 (Info) HR's board carries update ids
- `daily_update_board` returns `update_id` to HR, and the status view puts it in `data-remark-anchor`.
- An id opens nothing for HR: `can_see_daily_update` is false, badges read 0, and starting a remark is refused.
  It can be blanked for HR in the board (`case when not v_hr …`) if a cleaner contract is wanted.

### I-2 (Info) OH, DMH and Head of Sales reach is the line, not a scope
- docs/04 §3 gives DMH, OH and Head of Sales "S" on daily updates. The board, like the content, uses
  `can_see_person_work` (line plus top). In the seed the OH has no reports, so the OH's team view is empty.
- This is narrower, not wider, and matches docs/02 F10 and docs/04 §6. It is listed for the coordinator.

### I-3 (Info) The Portal Admin may call the board
- The Portal Admin gets their own 7 rows; the UI gives them no view. Harmless.

### I-4 (Info) Files outside the task's write paths
- BUILD_PLAN lists `web/src/app/(app)/updates/**` and `web/e2e/f10-updates.spec.ts`. The build also wrote the
  07 migration, its pgTAP file, `threads/{Composer,Conversation,model}`, `nav.ts` and the types.
- All are declared in the build report (G-01). The security content is reviewed above.

### I-5 (Info) Composition with P1-T04b's 05c
- Both triggers write the same `submitted_at` and `is_late`. The build report already notes that
  `28_column_guards` #5 and #6 need a past day once both branches merge. I did not re-run the composition.

## Gates run by this reviewer
- `kdb.sh all` on a fresh `up` of `0988232`: `kdb summary: files=58 tests=5024 failed_files=1`. The only failure
  is the known stand-in gap `auth/session_check.test.sql` #10.
- Mutant M3 (the board's reach widened to everyone) is killed by work_updates (QA report §6).
- CI on PR #14, per the coordinator: 77 e2e and 5048 database tests passed, f10-updates included. No local e2e
  was run (speed rules).

PASS
