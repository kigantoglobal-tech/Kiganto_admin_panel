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
