# P1-T17 QA report (first QA review): access requests, time-limited grants and delegations

- Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t17`, branch `p1-t17`, PR #17.
- Reviewed head **5f9b768**: the coordinator's test-only commit on top of ac83a98. It re-pins `rls/27_column_guards` #87 to `22023 22023`. `git diff --name-only ac83a98 5f9b768` lists only that file.
- My kdb container (`kdb-t17q`) was built from the ac83a98 migrations. 5f9b768 changes no migration, and the test files were read from the 5f9b768 tree.
- I did not commit. I wrote only this report.
- Security re-checks H-1, M-1, M-2 and L-1 to L-5 separately; this review covers QA only.

## Verdict summary

The request, grant, revoke, delegation and alert flows behave as the BUILD_PLAN and the decided rule say. All gates are green: kdb `all`, web, spec, and CI on 5f9b768 (pgTAP PASS, e2e 77 passed, f17 #1 and #2 included). All 4 mutants were killed.

One defect fails the review: **D-1, the Portal Admin can ask for brand access, be approved, and then read the brand's business records.** docs/04 §1 says the Portal Admin has no business records beyond names.

Low findings L-a to L-f do not block.

## 1. Gates (my own runs)

| Gate | Result |
|---|---|
| `kdb.sh up t17q` | `kdb kdb-t17q ready: 41 migrations` |
| `kdb.sh all t17q` (timeout 2700 s) | `kdb summary: files=76 tests=6045 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10 ("sign-out: the session's refresh tokens went with it", have 1, want 0). Every other file is ok, including `access/01_requests` 82/82, `access/02_delegations` 63/63, `alerts/qa_r3_recheck` 66/66, `rls/10_org` 98/98, `rls/22_collab` 53/53 and `rls/27_column_guards` 103/103 (with the new #87 pin). |
| `pnpm typecheck` | `✓ Types generated successfully`, no tsc errors |
| `pnpm lint` | no output |
| `pnpm format:check` | `All matched files use Prettier code style!` |
| `pnpm test` | `Test Files 51 passed (51)`, `Tests 780 passed (780)` |
| `pnpm build` | exit 0, `✓ Compiled successfully in 14.8s`, routes `/access-requests`, `/no-access`, `/settings/delegation` |
| `python spec/spec.py` | `ok: 113 tables, 1580 columns, 74 enums, ... 2500 schema tests`. `git diff --exit-code` and `git status --porcelain` on the spec paths are clean. |
| CI on ac83a98 (run 51426013074) | **failed**: `rls/27_column_guards` #87 (have `22023 22023`, want `42501 1`). This is the P1-T04b and P1-T17 conflict the coordinator then decided (see §6). |
| CI on 5f9b768 (run 51427734015) | **success**. `supabase test db` `Result: PASS` (Files=76, Tests=6045). e2e `77 passed`, including `f17-access.spec.ts:305` (request, TL approves, expiry) and `:465` (cover set up, remark reaches the cover, ended). |

I ran no e2e locally (speed rules); the e2e verdict comes from CI.

## 2. Acceptance criteria (BUILD_PLAN P1-T17 with D-5)

| Criterion | Evidence (mine) | Result |
|---|---|---|
| F17 e2e | CI 5f9b768: both f17 tests pass | met |
| A delegate gets a remark assigned to the person away | `access/02_delegations` (kdb). CI e2e f17 #2. | met |
| HR may write delegations again, never naming itself as delegate | Probes 96 (HR writes the TL's remarks cover: ok) and 98 (TL to HR: 42501 RLS) | met |
| Under the decided rule HR writes remarks-only cover | Probe 97: HR writes alerts cover, 42501 "Only the person away, the Founder or the Business Head…". Probes 82, 83, 84, 86 and 92 (HR extends, re-points, narrows or re-extends an approvals cover written by the TL): all 42501. | met |
| Anyone who may write a cover may end it early | Probes 85 (HR shortens: ok), 90 (HR ends a running cover: ok; both days now in the past), 94 (HR cancels a future one: ok). Probes 87, 88 and 89 (the DMH line manager, the delegate, the Portal Admin end it): 42501. | met |
| Only the delegator, the Founder or the BH write approvals or alerts cover | Probes 80 (the TL for itself: ok), A0 (BH for the TL: ok), A1 (DMH, the TL's manager: 42501), A4 (the TL adds approvals to an HR-written remarks cover: ok) | met |
| The Portal Admin never, on either side | Probes 99 (HR names the admin: 42501 "The Portal Admin never gives or takes on cover"), A2 (admin's own cover: 42501 RLS), A3 (Jai names the admin: 42501) | met |
| Delegated reach still needs a delegator who holds it and covers including approvals | `access/02_delegations` (kdb). P1-T03's reach functions are unchanged. | met |
| D-5: delegations_select stops following manager_id | Probe 81, the readers of the TL's cover: founder, bh, am (delegate), tl (delegator) and hr = 1; dmh (the TL's manager), oh, hos, exec, ops, emp, talent, fin and admin = 0. Mutant M2 (adding `in_line_of`) is killed by `rls/10_org` #15. | met |

## 3. The request flow end to end (kdb probes, rolled back)

People: Jai (employee, 10), Isha (TL, 9), Harish (AM, 8), Talent (12), Portal Admin (14).

- **NoAccess never names the brand.**
  - Probes 02 and 03: `access_target('brand','mock-motors')` (real, unseen) gives `(brand,,mock-motors,f,,"Isha T.",0)`. `'mock-motorz'` (missing) gives `(brand,,mock-motorz,f,,"Isha T.",0)`. The two rows have the same shape and neither carries an id or a name.
  - The panel title is "You do not have access to this brand" (`RequestAccessPanel.tsx`). TODO(F17-name) is kept.
- **Missing target (L-3).**
  - Probes 04 and 05: `request_access_to` with an unknown slug returns ok, with requests +0, notifications +0 and audit +0.
  - Probe 06: an empty reason gets the same 22023 for a missing target as for a real one.
  - Probe 33: at the limit, a missing target gets the same "10 requests waiting" 22023 as a real one.
  - Mutant M3 (dropping the "missing, return" line) is killed by `01_requests` #5.
- **The routed queue.**
  - Probe 07: a real request stores one row and one notification.
  - Probe 09: Isha is told "Jai T. asked for access to a brand", linking to `/access-requests?request=<id>`.
  - Probe 10: a second request for the same brand gets 22023 "already asked".
  - Probe 17: Isha's queue row shows `("Jai T.","Mock Motors",/brands/mock-motors, routed_to_me t, can_decide t)`.
  - Probe 18: Jai's own row says "the brand mock-motors".
  - Probe 19: the Portal Admin sees "a brand", no link and no decide button.
- **The delegate decides.** Isha delegates approvals to Harish.
  - Probe 20: Harish's row has `routed_to_me t, can_decide t, on_behalf_of "Isha T."`.
  - Probe 21: Harish approves with an end 61 minutes away: ok.
  - Probe 22: the grant goes to Jai, is granted by Harish, ends between 60 and 62 minutes from now, and carries the requester's reason.
- **Self and outsider decisions.** Probe 15 (Jai approves his own request) and probe 16 (Talent decides it): both 42501.
- **Only the requester edits the waiting reason (L-2).**
  - Probe 11: Isha, the decider, gets 42501 "Only the person who asked can change the reason".
  - Mutant M4 is killed by `01_requests` #23, #24 and #44 and by `22_collab` #47.
  - The update policy only lets a requester who is also top (Founder or BH) edit their own row. Other requesters cannot change the reason at all (probe 12: 0 rows), and no UI offers it. That is consistent with "only the requester".
- **The grant shows in reach and expires at read time.**
  - Probe 23: Jai now sees the brand (`can_see_brand` true, 1 brand row).
  - Probe 25: after `expires_at` is set 1 s in the past, `can_see_brand` is false and 0 rows come back, with no job run.
  - Probe 26: the queue shows `expired`, and revoke is no longer offered.
- **Revoke.**
  - Probe 27: revoking an expired grant gets 22023 "already ended".
  - Probe 28: Talent revoking gets 42501.
  - Probes 29 and 30: Isha, a decider for Jai, revokes. The request becomes `revoked`, Jai can no longer see the brand, and Jai is told "Your access to Mock Motors was revoked".
- **Audit.** Probe 31: there are audit rows for `access_grants` insert and update and `access_requests` insert and update.
- **The 10-request limit.**
  - Probes 32 to 34: with 10 waiting, `request_access_to` for a real target, for a missing one and a direct insert all get 22023 "You have 10 requests waiting…".
  - Probe 35: nothing is stored.
  - Probe 36: `open_requests` is 10, so the form disables itself (`RequestAccessForm`: full).

## 4. Composition with P1-T13

- **`alerts_update` delegate branch plus `guard_alert_delegate` against round 3d "may decide".** Alert task_overdue on KG-1001, owner Jai; Harish covers Jai's alerts and can read the task.
  - Level 0:
    - Harish hands over: 42501 "You cover this alert for its owner; only they or their manager hand it over".
    - Harish adds a note, snoozes for 1 hour and wakes it: all ok.
  - Level 1 (the TL is reached):
    - Harish acknowledges through `alert_act`: 42501.
    - Harish snoozes: 42501.
    - Harish acknowledges through a plain UPDATE: 42501. All three are refused by P1-T13's `alerts_20_guard` (`v_may_decide`), which runs before `alerts_21_guard_delegate`.
    - Jai, the owner, acknowledging: 42501.
    - Isha, the reached person, acknowledging: ok.
  - So **the owner's delegate cannot acknowledge or snooze after escalation.** That is correct.
  - A delegate of the *reached* person also cannot act: Harish covering Isha gets 42501 "You cannot act on this alert", because the delegate branch follows `owner_id` only. That is stricter than "unless they cover a reached person". It is safe, and P1-T13's `qa_r3_recheck` A15 pins it too. See L-f if the owner wants the wider rule.
- **Routing.**
  - When the alert was raised, Jai got `alert_raised` and Harish got a full copy (`on_behalf_of` Jai, `alert_id` set).
  - At escalation, Isha got `alert_escalated`, and her alerts delegate Talent, who cannot see the record, got the generic "Something new for Isha T., whom you cover" with no alert id.
- **`alerts.rule_access_request_pending`.** With a 3-day-old waiting request from Jai, the hit has owner Isha (`access.approver_of`), severity low, path `/access-requests` and query `request=<id>`. The rest is P1-T13's text: the generic "asked for access to a brand on …", and the department as before.
- **`threads.notify`.** The body is P1-T13's round-3 text (`alert_row` check) plus step 6. The test files that pin it all pass in kdb and CI: `threads/04_notify`, `alerts/*` and `qa_r3_recheck`.

## 5. UI review (code, CI e2e screenshots, unit tests)

- **The `/access-requests` page.**
  - It has three sections ("Waiting for you", "Your requests", "Decided and other requests"), each with its own empty state, and an ErrorState when the RPC fails.
  - Approve has "Access for" (1 week to 90 days) and an optional note; Decline uses the same note. Withdraw, Revoke and "Give up access" are there.
  - Expired grants show as Expired, and the "For X, whom you cover" chip is shown.
- **`/settings/delegation`.**
  - The Portal Admin gets the no-access state.
  - The page has an error state and an empty state, plus Running, Upcoming and Ended chips and End now or Cancel.
  - HR's form for someone else's cover disables approvals and alerts and gives the reason. The Founder and the BH get the full form.
- **Accessible names.**
  - Every input has a label, and the forms and articles are labelled.
  - Withdraw, Revoke and End have explicit aria-labels.
  - The status lines use `role="status"` with aria-live.
  - Icons are lucide with `aria-hidden`, and axe runs in CI e2e.
- **G-14 and G-10.**
  - Text is in sentence case with no emoji.
  - Missing names show as "Someone" or "Someone who has left", never blank.
  - No zeros stand in for missing data.

## 6. Coordinator question: should a decider add a note after deciding?

I agree with freezing a decided request, note included.

- docs/02 F17 only says the approver "approves with an optional expiry". Nothing asks for a note added after the decision.
- The decision note goes into the requester's `access_decided` notification when it is written. A later edit would change the audited decision text after the requester was told.
- Revoke has its own note.
- P1-T04b's old pin `42501 1` assumed no P1-T17 guard. The new pin `22023 22023` is right.

## 7. Seed and fixture delegations under the new rule

- `supabase/seed.sql` and `seed/reference.sql` have **no delegations**, so nothing in the seed conflicts with the rule.
- The test fixtures that insert delegations as the owner do so outside the guard: `rls/12_catalogue`, `15_work`, `24_security_r2`, `25_workflow_integrity` and `alerts/qa_r3_recheck`. All of them pass.
- Each of those rows is one a permitted writer could still create today: the delegator for themself, or the top. None needs HR, and none involves the Portal Admin. So they still make sense under the new rule.
- The e2e creates its cover through the UI, as the person away.

## 8. Mutants (4, all killed; each in a rolled-back transaction on kdb-t17q)

| # | Mutation (one line) | Killed by |
|---|---|---|
| M1 | `guard_delegation_write`: `v_power := array['none']` (HR may hand over approvals and alerts) | `access/02_delegations` 12 not ok (#2, #3, #4, …), `rls/10_org` #46 and #47 |
| M2 | `delegations_select`: add `or in_line_of(from_person_id)` | `rls/10_org` #15 (02_delegations does not catch it) |
| M3 | `request_access_to`: drop `if v_id is null then return; end if;` | `access/01_requests` #5 |
| M4 | `guard_access_request_update`: L-2 condition `and false` | `access/01_requests` #23, #24, #44; `rls/22_collab` #47 |

## 9. Defects

**D-1 (Medium, blocks): the Portal Admin can obtain brand access through a request.**
- **Steps** (kdb probes 37 to 42, rolled back):
  1. As the Portal Admin (14), run `select public.request_access_to('brand','mock-motors','IT check (fictional)')`. Result: ok. A direct `insert into access_requests` for placeholder-fitness also gives ok(1), so the admin now has 2 waiting requests.
  2. The request is routed to the BH (`approver_of(admin)` = Bharat T.). The BH's queue shows `("Nikhil T.","Mock Motors", routed_to_me t, can_decide t)`.
  3. The BH approves: `decide_access_request(...)` gives ok.
  4. As the Portal Admin, `can_see_brand(mock-motors)` is true, 1 brand row comes back, and **3 tasks** of the brand come back.
- **Expected.** docs/04 §1 says `portal_admin` has "**no** business records beyond names". Round 2 already refuses the Portal Admin on either side of a delegation for this reason (M-1). The request path should refuse the Portal Admin the same way: in the insert guard or `request_access_to` (and `request_access`), and ideally in `after_request_update` or the grant path as a backstop.
- **UI.** `/no-access?brand=` and the brand page should not offer "Request access" to the Portal Admin. Today `RequestAccessPanel` shows the form to any signed-in person.
- **Actual.** The request is accepted, routed and approvable, and the approval writes a grant that opens business records.
- **Where.**
  - `supabase/migrations/20261223180000_15_access_requests.sql`: `private.guard_access_request_insert`, `public.request_access_to` and `public.request_access`. The insert policy is P1-T04's (`03_rls_collab.sql:165`).
  - `web/src/components/access/RequestAccessPanel.tsx`.

## 10. Low findings (do not block)

- **L-a: no nav item for `/access-requests` or `/settings/delegation`.**
  - `lib/nav.ts` has neither. The CI screenshot `f17-2-queue.png` shows none.
  - The requester's "Request sent" text says "You can follow it on Access requests" with no link (`RequestAccessForm.tsx`, sent state).
  - The pages are reachable only from notifications and the cross-links. `lib/nav.ts` is outside the task's write paths, so the coordinator should place this.
- **L-b: `?request=<id>` is ignored on `/access-requests`.** Notifications and the access_request_pending alert link there, but the page does not scroll to or outline that request.
- **L-c: the revoke notice names the brand to the person who just lost access.** It says "Your access to Mock Motors was revoked" (`revoke_access_grant` uses `scope_label`), while the decline notice uses the slug. The person knew the name while they held the grant, so the leak is small. Still, it is inconsistent with TODO(F17-name).
- **L-d: wording in the delegation form's Alerts hint.**
  - The hint says "Alerts they own; you can acknowledge and resolve them". The form is filled in by the person away, so "you" is the wrong person.
  - It also does not say that the cover cannot acknowledge or snooze once the alert has escalated.
  - Suggested: "Alerts they own. Your cover can acknowledge and resolve them until an alert escalates."
- **L-e: two small UI items.**
  - The Approve and Decline buttons have no per-row accessible name. Their form has an aria-label, but Withdraw and Revoke name the row and these two do not.
  - The brand page comment still says "only its name and who decides are sent", which is stale: the name is not sent.
- **L-f, for the owner: the delegate of a reached person cannot act on an escalated alert.** The delegate branch follows `owner_id` only. This is safe, and P1-T13 pins it (qa_r3_recheck A15). If the owner wants "cover for the person it escalated to" to work, it needs an explicit decision.

## 11. Commands and files

- kdb: `kdb.sh up t17q <worktree>`, then `kdb.sh all t17q <worktree>`. Probes and mutants were piped into `kdb.sh psql t17q` or `docker exec kdb-t17q psql`, each in one transaction that was rolled back. Then `kdb.sh down t17q` (`removed kdb-t17q`).
- Probe and mutant scripts (scratch, not in the repo), under `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\`:
  - probes: `t17q_probe1.sql` to `t17q_probe6.sql`;
  - mutant setup and run: `t17q_mut.py`, `t17q_runmut.sh`.
- `git status --short` at the end: clean apart from this report.

FAIL
