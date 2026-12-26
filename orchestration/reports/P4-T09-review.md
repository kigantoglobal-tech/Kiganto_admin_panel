# P4-T09 review, round 1: security and QA together

Reviewed: commit a31c64c on branch p4-t09, run on the merged head (5da3a14, later b60113d). Reviewer did not build it and changed nothing but this file. Fictional data on a private database (`t409r`, removed). Main files: `20261226090000_32_people_changes.sql` (below "A"), `20261226090500_32_handover.sql` ("B").

**Result: FAIL.** No High. Four Medium; M-1 and M-2 give wrong access. Everything else held.

# Security

## Findings

**M-1 (Medium, wrong access). A brand membership with an end date becomes one without an end.** B:477-486.
- Steps: a person is observer on a brand until ten days from now. The Business Head hands the membership over. The receiver's row has `to_date` empty.
- Seen: `leaver observer -5..0`, `receiver observer 0..(none)`.
- The page does not show the end date either (B:123-126 shows only the role), so the mover cannot know.
- A membership that has not started yet: the leaver keeps one day (start day = end day), it stays on the list, and "moving" it again answers "1 moved" each time.
- Fix: read the row's `to_date` before it is ended and give it to the receiver; show it in the detail. For a membership that has not started, leave out of the list what ends on its first day, or end it so that the holder never gets it.

**M-2 (Medium, wrong access). HR alone gives back a post that HR may not give.** A:89, A:340.
- Steps: the Founder ends an Operations Head (unit Studio granted). HR presses "They work here again". The account opens, the role is Operations Head and `my_unit_ids()` holds Studio. The same HR person is refused when giving that role ("HR changes roles only between employee, sales executive and talent").
- docs/04 §7: HR "cannot by itself grant reach that belongs to others". Before this task the 100-year ban stayed, so HR could not do this alone.
- Fix: when someone who has already lost access comes back in a role other than employee, sales executive or talent, only the Business Head or the Founder takes it back. Also end unit and department grants on an exit. If the user wants HR to keep it, write that in docs/04 §7 as their decision; the page says it now only in F24.

**L-1. A banned Portal Admin counts as one who can sign in.** A:44-45 looks at `auth_user_id` and the person's status, not at `auth.users.banned_until`.
- Steps: HR exits the second admin, writes `employment_status = 'active'` straight to the table (the ban stays), then exits the first one: accepted. Nobody is left who can sign in as Portal Admin.
- Side effect: for a person in that state `set_person_exit` answers "Nothing to change" (A:330) and never lifts the ban.
- Fix: leave out banned accounts; lift the exit ban also when the status is already right. Founders cannot be reached this way.

**L-2. A circle of managers in two sessions.** A:162 checks before the write, without a lock. One person puts 7 under 3 while another puts 2 under 7, with 3 under 2: both answered "true", and 2, 7 and 3 reported to each other in a circle. Fix: one advisory lock for manager changes.

**L-3. A receiver who leaves at the same moment.** The access check (B:354) is not repeated after the wait on the person's row: the task went to a person already marked as left. A single change has the same gap. Fix: `for share` on the receivers at the start.

**L-4. `private.finish_handover` checks nothing** (B:521) and is executable by every signed-in role. It is not in the Data API, so there is no way in today. It would write any `handovers` line and message. Fix: ask `current_setting('kiganto.handover')` or the reach again.

**L-5. Two rules that no test holds.** Mutants 1 and 4 below. The first is the rule for who may change a manager through a hand-over.

## What held

- **Own rights:** the tests try the page, `set_person_role`, the row itself, a grant and a last day as each of the 14 roles. I also tried by hand: HR writes role, grant and department lead; the Operations Head writes a unit head; the Business Head makes a Founder. All refused or without effect.
- **People below:** the Digital Marketing Head and the Operations Head are refused for `report`; HR may not make HR the manager.
- **Last one, two sessions at once:** two Founders demote each other; HR exits one Portal Admin while the Business Head exits the other; one loses the role while the other is ended by a direct write. The second was refused each time.
- **Exit:** sessions deleted, account banned, an open session is nobody to the database, no old session returns, a shorter ban by someone else stays.
- **The check leaves nothing:** a check over 21 kinds that all could move, then a hash of 135 tables (public, private, audit, auth, storage, cron and others): no difference, no advisory lock left.
- **Names:** a record the reader cannot open answers only "You cannot open this record", also to a head. Messages hold counts only. Labels are read under RLS.
- **Rights of the bulk move:** the ordinary update of the signed-in person; the builder's comparison for 29 kinds passes on the merged head too.
- **Access to the new objects:** signed-out callers get 42501 on all 8 functions and the table. All functions have a fixed `search_path`; `lift_exit_ban` is the owner's only. No SQL is built from what a caller sends.

# QA

## Findings

**M-3 (Medium). More work than fits in 8 seconds cannot be checked or handed over, and the page says "Try again in a moment".** B:572, B:590; `handover/_lib/model.ts:68`; `actions.ts:43`.
- The page and the function allow 300 at a time. The Data API stops a statement after 8 seconds.
- Measured, tasks only:

| Who | PC busy | PC quieter |
|---|---|---|
| Business Head, 300 | 7.6 to 10.9 s | 3.9 s |
| Team Lead, 100 | 8.6 s | 3.6 s |
| Operations Head, 100 / 50 | 19.0 s (100) | 2.7 s (50) |
| Operations Head, 300 | 34.7 s | not measured |

- With the 8 s limit on, 150 tasks as Operations Head (PC busy) ended in "canceling statement due to statement timeout". Even at the quieter speed, about 220 tasks for a Team Lead and 150 for an Operations Head is the end. Nothing is lost, but trying again never helps.
- Part of the cost is in the task rules (100 single updates by the Operations Head took 10.2 s of the 19.0 s).
- Fix: a much lower limit per call that holds for a head, sent in parts by the page, or one update per kind and receiver with a look at single records only when it is refused. In any case answer a timeout with "Choose fewer".

**M-4 (Medium, came with the merge of P2-T05). A brand in onboarding stops its own onboarding items.** B:120, B:158, B:449.
- Steps: an Account Manager leaves. Tick the brand, its deals and its onboarding items for the next Account Manager. Moving the brand takes the open items along (`private.onboarding_records_changed`). Then the kind "client onboarding items" finds them gone.
- Seen: `brand 1; deal_am 2; onboarding 0 (It is not with them any more: someone moved it since you opened the page)`. Nobody moved it. The check says the same, and one item of another deal stays behind because the kind moves as a whole.
- Way round: take back those items and check again.
- Fix: note at the start what the person holds; what an earlier kind of the same hand-over has brought to the chosen receiver counts as moved. Add a test with a deal in onboarding.

**L-6. "1,701 more that you cannot open" is not true.** `HandoverBoard.tsx:339, 367-373`: whatever is above the 300 read per kind (B:324) is called closed to the reader. With 2,001 tasks the Business Head reads 300 and is told this about the rest. Fix: say "the first 300 are shown; hand these over and the next ones appear".

**L-7. Things that wait for a person and are not listed.** Every column that refers to `people` was compared with the 37 kinds:
- `blockers.needed_from_id` and `tasks.blocked_needed_from` ("who can unblock"): an open blocker keeps waiting for someone who has left. Probe: 0 listed.
- `decisions.owner_id` (who raised an open one), `requisitions.requested_by` (open ones), `joiner_setups.manager_id` and `buddy_id` (drafts).
- Future meetings are named in the build report as by design. The other columns are history or the person's own records.
- Fix: list the first two; name the others in F24 or list them as "follow".

**L-8. No word about a receiver who is on leave.** Status "on leave" with approved leave for 30 days: `task 1`, nothing said. F24 rules out only people who have left. Fix: mark them in the list of people, for those who may see it.

**L-9. Two full stops.** `HandoverBoard.tsx:442` and both `actions.ts` (`handover:42`, `people-roles:43`) add one to sentences that have one already: every "The Studio Team Lead moves a Studio item.", the lead rule of P2-T09, the rule for who leads a department.

## What held

- **Kinds and moves:** all or nothing per kind, several receivers, one message per receiver, the record in `handovers`, each record's own history. The remaining kinds were read against the schema: open states match the enums. Watchers of a remark: the new person is added, the old one stays.
- **Speed of reading** with 2,000 tasks: people 26 ms, counts 49 ms, records 91 to 316 ms.
- **Pages:** `requireMe()` first in the pages, loaders and actions; refused saves keep what was typed; old forms are refused per changed field; buttons are off while saving; empty, error and no-access states are there; one name per button; native tick boxes; tables scroll inside a `relative` frame; no dead link among the record links.
- **The browser spec** was read line by line against pages, names, texts and fixtures: no mismatch found. It was not run.
- **Changed pins** are counts for one table, its three policies, its audit and stamp triggers and one auth function: intended.

## Merge

On 5da3a14 three test files failed: `handover/02` (an ad account's number must be digits now), `triggers/audit`, `triggers/audit_hardening`. b60113d repairs all three; run again: all pass.

# Numbers

```
kdb, 19 files on 5da3a14 (access, auth, handover, rls/00-03, schema, triggers/audit*): tests=3452 failed_files=4
  handover/02, triggers/audit, triggers/audit_hardening   repaired in b60113d
  auth/session_check #10                                  known gap of the stand-in
kdb, handover/01, handover/02, triggers/audit, triggers/audit_hardening on b60113d: tests=270 failed_files=0
web: vitest, 11 files (handover, people-roles, people pages, nav, client checks): 170 passed
clientconst.py found 0 | clientserver.py found 0 | linkscan.py 1, a false alarm (the class constant underlines)
spec/spec.py ok, no difference
```

| Mutant (4) | Caught by |
|---|---|
| A report moves without the rules of People and roles | nothing |
| The records are read as the owner | 02: 8 |
| A kind may move in part | 02: 39, 41, 42, 46, 50, 52, 54, 57 |
| An old exit form ignores a changed status | nothing |

# Not checked

- The browser test, `kdb.sh all`, `pnpm build`, typecheck and lint (GitHub).
- Real Supabase Auth and Realtime: sessions and bans on the stand-in tables only.
- 375 px and the keyboard by reading only.
- Times on the production server.

FAIL
