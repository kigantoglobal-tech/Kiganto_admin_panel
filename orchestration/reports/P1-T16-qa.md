# P1-T16 QA report, round 1

Handoffs, blockers and decisions pages, and turning a remark's message into a task or a decision.
This verdict is for **head 90593b1** (branch p1-t16, draft PR #16). Nothing is committed.

The worktree changed while I was reviewing. At 23:39 IST someone left uncommitted edits in
`web/e2e/f09-f22-registers.spec.ts`, `web/src/components/threads/Conversation.tsx` and
`PromotePanel.tsx`. They look like fixes for D1a to D1d below. I have not reviewed or run them, and
this verdict does not cover them. My local web lint, format, typecheck and unit runs started after
23:40, so they ran on head plus those edits. For head itself, the CI Web job on 90593b1 is the
evidence (see section 1).

## 1. Checks I ran

| Check | Where | Result |
|---|---|---|
| `kdb.sh all` (fresh `up` of the head SQL, 36 migrations) | own kdb `kdb-t16r` | `files=59 tests=5022 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10. `triggers/handoffs_blockers_decisions.test.sql` passed 42/42. |
| Composed tree: P1-T14 round 2 working tree (with P1-T04b's 05c and 05d from `p1-t04b`, the same bytes) plus T16's migration and test | own kdb, fresh `up`, 39 migrations | `files=12 tests=662 failed_files=1`. These passed: handoffs_blockers_decisions 42/42, work_tasks 118/118, qa_p1t14_probes 75/75, rls/27, 28 and 29 column guards, 01_grants, 02_policy_shape, 03_policy_shape_t04, 15_work, threads/10_security_r2. One failed: `rls/qa_p1t04b_probes` #27. It **still fails with T16's trigger and three functions dropped**, so it belongs to the P1-T14/T13 working tree, not to T16. |
| My probes (`scratchpad/t16qa/probes.sql`, `probes2.sql`), run as the signed-in person, rolled back | head kdb, and the composed kdb for P3, P4, P8, P9 and P11 | See section 2. |
| Concurrent race: two sessions promote the same message | head kdb | Session A promotes and holds its transaction 6 s. B waits for it, then returns the same key with `created=false`. Result: one task and one system line. |
| Mutants (4) | head kdb | All 4 killed (section 3). |
| CI on PR #16: `gh run list --branch p1-t16` | GitHub, run 51400805396 | **failure**. Web job (lint, format, typecheck, unit tests, build): success. Spec check: success. Edge functions: success. "Database tests and e2e": **failure, 4 e2e failed, 74 passed**. |
| Local web gates (head plus the WIP edits, see above) | `web/` | typecheck exit 0. eslint on the new files exit 0. prettier: all files formatted. vitest on registers.test.ts, PromotePanel.test.tsx and model.test.ts: 44/44 passed. |
| Secret grep | new files | clean |

## 2. Acceptance criteria

**promote_thread** (each result holds on head; "composed" means P1-T14 round 2 plus P1-T04b round 3):

| Criterion | Evidence | Head | Composed |
|---|---|---|---|
| Idempotent per message and kind | Builder tests 9 to 11 (three calls give one task and one line), and the decision repeat. My race test (concurrent: B waits, then gets `created=false`, one task). M3 is killed. A task and a decision from the same decision remark are separate kinds (P8). | holds | holds (42/42) |
| Links back to the source | The task gets `source='remark'` and `source_ref=<thread>` (builder test 5; my P7c `remark`). The system line's attachments hold `{url:/tasks/KG-x, record_id, message_id}`. A decision's context ends with the remark's `?thread=` link. | holds | holds. P1-T04b's guard_tasks refuses a non-manual source on a signed-in insert, so the definer `promote_close` UPDATE is what sets it. guard_tasks returns early when the caller is not `authenticated`, and the composed 42/42 confirms this. |
| Writes the system line | One `promoted_task` or `promoted_decision` line in the caller's name; message_count does not change. People cannot forge or edit it: P5c is refused by the policy ("Only plain messages…"), P5d to P5f get "permission denied". The system line itself cannot be promoted (P5b). | holds | holds |
| A decision only from a decision remark, with a Founder or BH decider | A question remark is refused with 42501 (builder; M2 killed). A TL decider is refused. The default decider is the active BH (P8b). A named Founder works (P8f). An employee is refused by `decisions_insert` (P8e). `decided_at` stays null and the status is open. | holds | holds (P1-T04b guard_decisions as well) |
| A task follows P1-T14's rules | The insert runs as the caller. An employee files only for themself (P4 ok, P4c RLS refusal). A TL cannot file into Sales (P11). The status is `assigned`, with no system times and a database key. The Founder: refused by RLS on head (P3), and by P1-T14 round 2's F6 when composed ("the Founder, HR, Talent and Finance do not file tasks"). | holds | holds (work_tasks 118/118, qa_p1t14_probes 75/75) |
| Refusals | Hidden and missing messages both give 42501 with the same text. Also refused: a removed message (P6b), a cancelled remark (P6c), a title over 200 characters (P7a, 22023). A blank typed title falls back to the first line (P7b). | holds | holds |
| `blockers.resolved_at` is set by the database | Insert as resolved with a typed 2020 date: stored as `now()` (P10a). Cancelled: null (P10b). Re-opened with a typed date: null (P10c). Typed on a resolved blocker: put back (builder test; M4 killed). The table owner's path (seed, import) keeps its explicit value (P10d). | holds | holds |

**Pages** (read on head, with CI as the browser run):
- **Lists:**
  - `/blockers` has status, state ("Missing owner or next step", "Overdue") and "Only mine" filters, and is sorted oldest first.
  - `/handoffs` defaults to "Waiting".
  - `/decisions` defaults to "Waiting", with "Everyone's", "Waiting on me" and "Raised by me".
- **blocker_unowned:** the page's "missing" test uses the same three fields as `alerts.rule_blocker_unowned` (owner, next action, review date) and shows them in words. "No owner" is shown in red, and the badge shows the engine's alert (G-16).
- **Overdue:** a blocker or handoff past its date (IST) is labelled "overdue".
- **Empty, error and no-access states:**
  - Every list has an EmptyState and an ErrorState.
  - The Portal Admin gets the no-access panel on blockers and handoffs.
  - Roles below TL get it on decisions.
  - A hidden or missing record shows a "not available" panel with no detail.
- **Keyboard use and accessible names:**
  - Controls are native links, buttons, selects and forms with labels.
  - Tables use `scope=col`, and the icon-only column has an sr-only name.
  - The promote buttons carry "from <author>'s message".
  - The promote form is labelled, focuses its title, and Escape closes it.
  - CI's axe checks on `/blockers/new`, `/blockers`, `/blockers/[id]`, `/decisions/new`, `/decisions` and `/decisions/[id]` did not fail. The decision test passed in CI, and the blocker test reached its later pages on its retries.
- **Server Functions:** they call `requireMe()` and the cookie client. The three `"use server"` files export only async functions and an interface; the round 1 fix holds.

## 3. Mutants (head kdb, each in one transaction with the builder's file, rolled back)

| Mutant | Killed by |
|---|---|
| M1 the leak check is never true (`if false`) | #23 leak refusal, #24 nothing written, #25 |
| M2 a decision from any remark type | #17 "a question remark does not become a decision" |
| M3 the earlier-promotion lookup never matches | #11 "a second promotion returns the same task" (plus 32 errors that follow) |
| M4 a typed `resolved_at` is kept | #40 "the typed resolved_at is put back" |

My mutant files showed one extra failure, #6, in every run, and an unmutated control showed it too. It is an artefact: Python on Windows rewrote the file with CRLF, so the message body held a `\r`. The real file passes #6. It does show D6 below.

## 4. The e2e spec `web/e2e/f09-f22-registers.spec.ts`, and the CI result

The spec has two tests: (1) blocker, then remark, then "Make a task" (with an idempotency check), then the owner and next step; (2) the AM raises a decision and the BH decides it, with axe on each page. In CI run 51400805396, **test 2 passed and test 1 failed**. Three n-threads tests (P1-T10's) also failed, and they had passed on p1-foundation a47288e (run 51374517500, success). The causes are in D1.

## 5. Defects

**D1. CI on PR #16 fails: 4 e2e failures, all traced to P1-T16 (blocking).** Run 51400805396, job "Database tests and e2e against local Supabase".
- **D1a. A spec bug, deterministic.**
  - Where: `f09-f22-registers.spec.ts:407`, `lead.getByLabel("Owner")`.
  - Result: a strict-mode violation. The label matches both the `<section aria-labelledby="blocker-manage">` ("Owner and next step") and the select.
  - This failed on retries 1 and 2.
- **D1b. The promoted system line does not show in the open chat.**
  - Steps: test 1, first attempt, line 371: `chat.getByText("made task KG-1042 from a message")` within 5 s.
  - Expected: the line shows after "Make task".
  - Actual: not found. The database row existed: the count check on line 360 passed.
  - Cause: on head, the chat does not reload after a promotion (`PromotePanel` has no callback into `Conversation.reload`), so the line waits for Realtime. The retries got past this point, so it is timing-dependent.
- **D1c. The fixture Business Head stays active and breaks P1-T10's N21, probably N20 too.**
  - What happens: `unlink()` deletes the person only when `audit_log` does not name them. The BH decides a decision, so the row stays with `employment_status='active'`.
  - Effect: `threads.page_owner('brands')` (rule `bh`) needs exactly one Business Head with access (`person_has_access` checks only employment and exit). It now finds two and returns null.
  - Result: n-threads N21 does not find `page-owner-line` (`n-threads.spec.ts:827`).
  - N20 (`:951`, a Placeholder Fitness row under "Waiting for me") failed in the same run. I believe it is the same cause or a knock-on, but I have not proved it.
- **D1d. The new buttons break P1-T10's axe check (WCAG 2.5.8 target size).**
  - Where: `n-threads.spec.ts:1033`, axe on the remark window at 1280 px.
  - What fails: the Reply button (38 × 16.5 px) now has "Make a task" directly under it. Its safe space is 20.6 px instead of 24 px.
  - Source: `Conversation.tsx` Bubble (head lines 748 to 767) and `PromotePanel.tsx` `PromoteButtons`.
  - The f09 spec never runs axe on the open chat, so it did not catch this.

**D2. The e2e does not cover F9 (handoffs), which BUILD_PLAN's acceptance asks for ("F9, F22 e2e").** The spec labels its blocker flow "F9/F8". docs/02 F9 is cross-department handoffs: request, then accept or decline, then done with notes. No test opens `/handoffs`, `/handoffs/new` or `/handoffs/[id]`, so axe never ran on those pages. The spec also does not cover these, in the browser:
- "Raise a decision" from a decision remark;
- a refused promotion;
- the no-access panels.

**D3 (Low). "Make a task" is offered to roles that are always refused.**
- What happens: `promoteKinds()` (`PromotePanel.tsx`) offers a task to every role except the Portal Admin.
- Who is refused: the Founder is refused by RLS on head (P3). HR, Talent and Finance have no task access (docs/04 §3), and P1-T14 round 2's F6 refuses all four outright.
- What they see: "You cannot make a task from this message. Ask your team lead to make it."
- Expected: the button is hidden for them, mirroring `tasksAccess`. The database still decides.

**D4 (Low, or a question).** A handoff can be declined without a reason. docs/02 F9 step 2 says "declines with a reason"; the page only suggests writing it in the remarks. The handoffs table may have no column for it. If so, this needs a Q-entry rather than a fix here.

**D5 (Low, accessibility).** Several field errors and hints are not tied to their control:
- Blocker: owner, next action, next review, severity, status, needed from, needed by.
- Handoff: every field.
- Decision: decider, needed by, and the optional texts.

`Field` renders `<p id="…-error">`, but only the task, impact, title and decision controls set `aria-describedby` and `aria-invalid`. The hint "Who resolves it." is not linked either.

**D6 (Low).** A message body with CRLF makes a task titled "…\r". `promote_thread` splits on `E'\n'` and `btrim` strips only spaces. Separately, `blockerState()` uses JS `trim()` while the alert rule uses `btrim`, so a next action made only of newlines shows "missing" on the page but not to the alert. Browsers send LF from a textarea, so this is unlikely in practice.

**D7 (Low).** The lists cap at 200 rows (`/blockers` oldest first, so the newest drop off) with no "more" hint. The state filter on `/blockers` is applied after the cap. `loadDecisionRemarkKeys` reads at most 500 promoted lines, unordered.

## 6. Notes

- The leak check fails open for people who have never signed in. My P9 probe proves it: a never-signed-in sales executive later reads the remark's text in the task description but cannot read the remark. It holds on head and when composed. It is graded in P1-T16-security.md (M-1).
- The builder reports that accepting a handoff does not create a task, that the nav has no entries, and that `decision_needed` is not sent. These are stated in the build report and are not counted here.
- The kdb container was removed (`removed kdb-t16r`). The probe and mutant files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t16qa\`.

FAIL

## Round 2 re-check (QA)

This verdict is for **head ecae7cb** (branch p1-t16, PR #16). I started on faac7c0, then moved to
9f200b2 (merges p1-t14 round 2), then to ecae7cb (test-only: `alerts/qa_p1t13_probes.test.sql` now gives
the handoff decline a reason). ecae7cb has the same migrations as 9f200b2, so my kdb was built once from
9f200b2's tree and the `all` run read ecae7cb's test files. Nothing is committed. One new QA test file is
added, uncommitted: `supabase/tests/triggers/qa_p1t16_r2_probes.test.sql` (10 tests, see below).

### Checks I ran

| Check | Where | Result |
|---|---|---|
| CI on ecae7cb, run 51423994410 | GitHub | **success**, all four jobs. Web: 54 files, 817 unit tests passed. `supabase test db`: Files=77, Tests=6146, Result: PASS. e2e: **81 passed**, no retries. f09-f22 "raise a blocker, then promote its remark" (5.7 s), "a decision opened by the AM, then decided by the BH" (4.4 s) and "F9: a handoff is requested, then declined with a reason by the receiving Team Lead" (4.0 s) all passed, and so did the n-threads tests that failed in round 1. |
| CI on faac7c0 (51420321298) and 9f200b2 (51421388334) | GitHub | Both failed in `supabase test db`, so e2e never ran on them. faac7c0 failed `triggers/work_tasks` #25, #26, #30 and #40 (P1-T14 round 1 tests against P1-T04b's guards; p1-t14 round 2 fixes them). Both failed `alerts/qa_p1t13_probes` stopped at 78/199 on `handoffs_decline_reason_given`, which ecae7cb fixes. Neither failure is in P1-T16's own code. |
| `kdb.sh all` (fresh `up`, 42 migrations, timeout 2700 s) | own kdb `kdb-t16rc` | `kdb summary: files=78 tests=6149 failed_files=2`. The failures were (1) the known stand-in gap `auth/session_check` #10, and (2) my own new QA file, whose first draft had a type error (`is(bigint, integer)`). After I fixed it, that file passed on its own: `ok triggers/qa_p1t16_r2_probes.test.sql plan=10 ok=10`. Every other file passed, including `handoffs_blockers_decisions` 53/53, `alerts/qa_p1t13_probes` 199/199, `rls/25_workflow_integrity`, `work_tasks` and `qa_p1t14_probes`. |
| Round 2 probes (`scratchpad/t16rc/run.sql`, `concA.sql`, `concB.sql`) | same kdb, each run rolled back | See below. |
| Mutants (4) | same kdb | 3 were killed by the builder's file, and 1 survived it. My new file kills the survivor (see below). |
| Web gates | CI Web job on ecae7cb | lint, format, typecheck, 817 unit tests and the build all passed. Web is unchanged since 9f200b2. |

### Round 1 findings

| Finding | State | Evidence |
|---|---|---|
| D1a "Owner" label matched twice | **closed** | Scoped to the "Manage the blocker" form with `exact: true` (spec line 441). CI test 5 passed. |
| D1b system line waited for Realtime | **closed** | `PromotePanel` `onDone` calls `Conversation.reload()`. CI test 5 passed on the first attempt. |
| D1c a second active Business Head broke N20/N21 | **closed** | Cleanup marks the fixture exited. All n-threads tests passed in CI. |
| D1d Reply target size (WCAG 2.5.8) | **closed** | `min-h-6` plus a wrapping gap. The n-threads axe check on the remark window passed in CI. |
| D2 no F9 e2e | **closed** | The new F9 test covers request, then a refused blank decline (field error and `aria-invalid`, and the row stays `requested`), then a decline with a reason. The reason shows on both sides. axe runs on /handoffs/new, /handoffs and /handoffs/[id]. It passed in CI. |
| D3 "Make a task" offered to roles that are always refused | **closed** | `NO_TASK_ROLES` covers founder, hr, talent, finance and portal_admin. The Founder still gets "Record a decision". There is a unit test. |
| D4 decline without a reason | **closed** | See "decline_reason end to end" below. |
| D5 hints and errors not linked to their control | **closed** | `Field` clones its control with `aria-describedby` (hint, then error) and `aria-invalid`. `BlockerForms.test.tsx` covers it. The F9 e2e checks `aria-invalid` on the reason field. |
| D6 CRLF titles, and trim mismatch | **closed** | SQL titles drop `\r`. The builder test has a CRLF case. `blockerState` trims spaces only, like the rule: my A6 and A7 show the rule flags a spaces-only next action but not a newline-only one, and the page does the same. |
| D7 the 200 cap | **closed** | The state filters run in the query before `.limit(200)`, and each list shows a notice when it hits the cap. `loadDecisionRemarkKeys` is ordered newest first. |
| Security M-1 (counted here as a note) | **closed** | R1a: the round 1 P9 case (BH files the TL remark for a never-signed-in sales executive) is now refused with 42501. See the security section. |

### M-1 stand-in logins: probes

- **R1:** the refusal is caught by the caller's handler. Afterwards no `people.auth_user_id` has changed (0), and no task was filed.
- **R2:** a successful promotion, run inside a client savepoint that is then released. Afterwards:
  - no login has changed (0);
  - there are 0 new `audit_log` rows on people and 0 new notifications;
  - the caller's claims are restored;
  - the system line's author is the caller.
- **R3:** a decision is raised while the Business Head has never signed in. It succeeds and changes no login.
- **R4:** what happens when something inside the block fails:
  - another error (22012) comes out unchanged;
  - a P0001 with other text is re-raised;
  - the block's own sentinel text raised from inside gives XX000 "the readers could not be worked out", not a silent pass;
  - no login is left changed in any of these.
- **R5:** an exited person without a login gets no stand-in; such a person cannot sign in. A person whose `exit_on` is in the future still counts.
- **Concurrency:**
  - Session A promotes, then sleeps 8 s with its transaction still open.
  - Session B, with `lock_timeout = 2s`, sees 0 committed logins.
  - B then updates a never-signed-in person's row without waiting.
  - So the row locks from the aborted block are released when the block ends, not when A commits.

### decline_reason end to end

- **No reason or a blank one:**
  - A decline with no reason gives 23514 (builder test and CI e2e).
  - Blank reasons (`' \r\n '`, or a tab alone, D4) also give 23514.
  - The form refuses a blank reason before it is sent.
- **Who can decline:** the requesting TL cannot decline its own request (D1, RLS 42501).
- **Frozen:**
  - Writing a reason while the handoff is still `requested` gives 42501 (D2).
  - Accepting with a reason gives 42501 (D3).
  - Clearing the reason after a decline gives 42501 (D7), and so does rewriting it (builder test).
  - Re-opening a declined handoff is refused by guard_handoffs (D8).
- **Refused on insert:** a signed-in insert with a reason gives 42501 (builder test). An owner-path insert of a `declined` row with no reason is refused by the CHECK, which holds for every writer.
- **Shown on the detail page:** "Declined because" shows on both sides in the CI e2e.
- **Not leaked:** the column is read only through `handoffs` row RLS.
  - The requester (TL 09) and employee 10 in the requesting department read it (D9, D13).
  - The sales executive, HR and the Portal Admin read nothing (D10 to D12).
  - No view reads `handoffs`, and `handoffs` is in no publication.
  - The `handoff_not_accepted` alert body is built from names and dates only.
  - anon has no SELECT on the column.
- **Note (Low, no fix needed):** a reason made only of a no-break space (U+00A0) passes the CHECK (D5). The web form trims Unicode spaces, so only a direct API call could store one.

### P1-T13 composition (blocker_unowned, AlertBadge)

- **A1 to A3:** an employee's blocker with no owner, no next action and no review date, 2 days old, is hit by `alerts.rule_blocker_unowned`. `alerts.run()` raised it.
- **A4:** the TL's `alert_badges_for` returns `blocker 1 medium`.
- **A5:** HR gets nothing.
- **The pages:**
  - `loadRecordAlerts('blocker' | 'handoff' | 'decision')` calls the same RPC, so the badge is the engine's (G-16).
  - The page's "missing" words use the rule's three fields and its spaces-only trim.
  - The page shows "missing" at once, while the alert waits the rule's 24 hours. That is expected: the page names a state, and the alert is the engine's.

### Mutants (4, on kdb-t16rc; control 53/53)

| Mutant | Builder's file | My QA file |
|---|---|---|
| X1: promote_close skips its forced rollback (`raise … 'undo the stand-in logins'` becomes `null`) | **survived, 53/53** | killed: #3, #4, #6 |
| X2: a declined handoff's reason can be rewritten | killed #52 | |
| X3: an insert may carry a reason | killed #53 | |
| X4: the CHECK trims spaces only | killed #50, #51 | |

**X1 shows a gap in the builder's tests.** With the mutant applied, a successful promotion commits a random
`auth_user_id` for every never-signed-in person: 6 people in my probe, with 6 audit rows. The builder's
M-1 tests check only after a refusal, and the refusal rolls everything back anyway, so they cannot see
this. QA may write tests, so I closed the gap myself instead of failing the round:
`supabase/tests/triggers/qa_p1t16_r2_probes.test.sql` (10 tests) checks that no login changes and no
people audit row appears after a task, after a decision, after a refusal, and after errors inside the
block. It also pins the XX000 case. **The coordinator should commit this file with the round.**

PASS
