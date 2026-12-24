# P1-T07 QA review (first review)

Reviewer: qa-tester. Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t07`, branch p1-t07, PR #21.

The review started on 88b9223. The head then moved twice, so the verdict is on **680dadf**:
- a6682cf: merge of P1-T14;
- b2fab06: round 2b;
- 3260dbe: merge of P1-T15, P1-T16 and P1-T19;
- 680dadf: 00_spec_columns regenerated.

I changed no code and committed nothing; this file is my only write. Database evidence comes from my own kdb (`kdb-t07q`), which is now removed. No local e2e was run (speed rules).

## Verdict

CI run 51463523689 on 680dadf is green: DB tests and e2e, web, spec and key guard, and edge functions with real deno. My `kdb.sh all` on a fresh up of 680dadf shows only the known stand-in gap.

The 14 role files cover docs/04 §8 items 1 to 7 for every role, and the module matrices (10 to 23) cover the per-table read and write rules.

One defect in an access rule needs a decision: Q-1 (Medium). It is a regression introduced by the round 2 Portal Admin change, and it needs rows that the panel refuses to write. Everything else is Low or informational.

## Defects

### Q-1 (Medium, regression from round 2): `delegated_to_me` false for the Portal Admin also lifts a protection

Round 2 made `public.delegated_to_me` return false for the Portal Admin. That function is not only a source of reach. It is also used **negated**, as a protection:
- `public.can_decide_request_of`: "never the requests of whoever has a running delegation to me ... so nobody picks who approves their own request". It is used by the leave_requests and hr_requests update policies.
- `public.can_write_task` (03c and 05c): the approvals delegate counts as the assignee side.

Excluding the Portal Admin inside the helper turns the protection off for them.

Probe on kdb (680dadf, rolled back). The Employee's manager_id is set to the Portal Admin, and the Employee files a leave request:
- With no delegation, the Portal Admin approves it: `1`.
- With an owner-written approvals delegation from the Employee to the Portal Admin, under the T07 body: `1`, approved.
- With p1-foundation's `delegated_to_me` body: `42501` (new row violates row-level security policy).

So a requester who has delegated to their approver can be approved by them, which is exactly what can_decide_request_of exists to stop. Both preconditions are abnormal:
- the Portal Admin is someone's line manager;
- a delegation to the Portal Admin was written past P1-T17's guards.

Those owner-written rows are the residual class this change was meant to close.

The `can_write_task` use is not exploitable today, because the Portal Admin can see only their own task (KG-1040).

**Fix (suggested):** keep `delegated_to_me` p1-foundation's raw predicate, and put the Portal Admin exclusion only where it gives reach. Alternatively, give the negated callers an unfiltered helper. Then pin the leave case in `43_role_portal_admin` §7b. None of the 4 mutants below can catch this, because §7b #317 asserts `delegated_to_me = false` directly, and that assertion is the inverted behaviour.

### Q-2 (Low): §8.1 "tasks this role may update" is one statement, so one refused row hides the count

The pin runs `update public.tasks set title = title` over every task in one statement. Since P1-T14, `private.work_tasks_flow` refuses HR on Talent's KG-1033 and KG-1034 with 42501 "tasks: this role changes only the tasks assigned to it" (probe below). One refused row fails the whole statement.

Round 2b re-pinned HR #6 to `42501`. As a result, HR's two own tasks (KG-1031 and KG-1032 update: 1 and 1 in my probe) are no longer pinned anywhere in the role file. Suggest counting per row: one subtransaction per task, giving "n: keys" plus "refused: keys". That shows the real set for every role.

### Q-3 (Low, coverage): four UPDATE policies have no test anywhere

These tables have real UPDATE policies, but no test file in `supabase/tests` contains an `update public.<table>` for them:
- `brand_members` (can_edit_brand; `to_date` and `person_id` decide reach);
- `brand_links`;
- `sectors` (Portal Admin only);
- `proposal_follow_ups`.

INSERT and SELECT on them are covered (11_clients, 10_org, 13_sales). This predates T07, but the role files say the module matrices cover the rest. `brand_members` matters most.

### Q-4 (Low, vacuous by fixture)

§8.1 `seen()` gives 0 rows for every non-reference table except brands, brand_members, opportunities, tasks, access_grants and audit_log. The seed has no rows in the agency, studio, tech, insight, people, updates, handoffs and collab tables. So per role, §8.1 only shows that nothing leaks from empty tables.

The real per-role read and write evidence for those groups is in the module matrices. Each runs all 14 users over fictional fixtures:
- 15_work: tasks, projects, daily updates, department summaries, handoffs and blockers, which are P1-T15 and P1-T16's tables;
- 16_agency to 23_platform for the other groups;
- the new P1-T15 and P1-T16 trigger files.

The role-file header says this; it is acceptable, but worth knowing.

Two cases have also lost their point:
- **QA C05 "approvals, ended yesterday".** P1-T17 refuses an already-ended cover (22023), so the "1 1" reads that follow no longer test an ended delegation. Ended-delegation reach is still pinned in `access/02_delegations` ("ended: the reach is gone at once") and in `10_org` D2.
- **The Founder's §8.3 own-task check.** Since P1-T14 D13 no task is assigned to the Founder, so it is now "0 rows" (round 2b), with no assignee case.

### Q-5 (Low, cosmetic): header lists

In the Founder, BH and TL files, the "Tables this role may insert into" header shows `[r3` where `delegations` should be. The generator parsed the label prefix `[r3 want ...]` as the table name. In the Employee file the header says "none", yet C20 (its own delegation) inserts 1 row; the header counts A cases only.

### Q-6 (informational): smoke script

The logic is sound:
- it requires `public` 200 first;
- it requires both 406 and PGRST106 for read and for rpc on each of 12 schemas;
- redirects are errors, and each call times out after 15 s;
- the key and URL are never printed;
- exit codes are 0, 1 and 2.

One deployment risk is that hosted Supabase may restrict the `/rest/v1/` OpenAPI root to secret keys. In that case the `public` check would fail closed (a false FAIL, never a false PASS). Confirm this on the first staging run in P1-T23.

## Questions asked by the coordinator

- **HR's 42501 on tasks: a real rule, not M-1.** Probe on kdb (a6682cf), HR updating title per task:
  - KG-1031 and KG-1032 (own): 1 and 1;
  - KG-1033 and KG-1034 (Talent's, filed and reviewed by HR): `42501: tasks: this role changes only the tasks assigned to it (docs/04 §3)`.

  That message comes from P1-T14's guard in `private.work_tasks_flow`. M-1 revoked nothing on tasks: tasks INSERT and UPDATE are pinned as real in 01_grants' sanity check. RLS (`can_edit_task`) still lets HR reach those rows, and that is a P1-T14 follow-up.
- **What the role-switch scan matched:** a comment in `private.work_tasks_flow` (20261223170000_06_triggers_work.sql, lines 232 to 234): `... the session's role setting is read instead (SET ROLE / -- by PostgREST or a test ...)`. The function only reads `current_setting('role')`. Round 2b strips comments before matching (`pg_temp.code_only`), and the self-test still finds a real `SET LOCAL ROLE`.
- **M-1 against P1-T14's tables and triggers:**
  - P1-T14 writes `task_events` and `reviews` only from security definer triggers (`work_tasks_log`).
  - `task_move` is invoker but only updates `tasks`.
  - `task_events_insert` is a real policy, and the INSERT grant is kept.
  - The one interaction was `qa_p1t14_probes` #40 (update of task_events: 0 rows, now 42501). That is the same, correct effect as the 12 pins changed in round 2.
- **M-1 against P1-T15 and P1-T16:** no new tables, and no grant or policy change on the M-1 lists. Their invoker functions write decisions, tasks and thread_messages, none of them revoked. The notifications insert is in the owner-only `private.send_update_reminders`.
- **Web code that depends on silent 0-row updates:** none. On the revoked tables the panel only reads:
  - imports: cancel updates `imports`, but imports lost only INSERT;
  - kpi_definitions and kpi_measurements;
  - task_events;
  - attachments: an insert with no `checked_mime`, and no RETURNING.

  The edge writes use the service role.
- **Role files after P1-T14 D13:** at 680dadf the Founder file pins 0 updatable tasks, and KG-1039 due_at gives 0. This matches docs/04 §3 (Founder: Tasks R). Labels were corrected in round 2b. The other 13 files are unchanged and pass.
- **Role files after P1-T15, P1-T16 and P1-T19:** the seed is unchanged (only `seed/reference.sql` settings), so the §8.1 pins hold. The new rules on daily_updates, department_summaries, handoffs, blockers and decisions are covered by 15_work, work_updates, handoffs_blockers_decisions and qa_p1t16_r2_probes. The role files touch them through §8.1 (0 rows, as before) and §8.4 (no delete on any table).

## Checks with no finding

- **Matrix coverage (§8 items 1 to 7).**
  - Item 1: per role, brands, opportunities and tasks are pinned by key, plus every relation's row count. §8.3 is not vacuous: the same KG-1040 update gives BH 1, and KG-1009 gives BH, DMH and TL 1.
  - Item 2: `people_private` gives 2 rows for HR and the Founder, with the Founder's columns limited to documents_complete; 0 for everyone else.
  - Item 3: the out-of-scope update, plus the assignee due_at guard (G42501).
  - Item 4: delete on every public table, 42501 everywhere.
  - Item 5: Realtime rows and the topic for the 4 publication tables.
  - Item 6: mentions, with exact refused names.
  - Item 7: an exit_on that has passed, and exited: empty reads and 0 updates.

  Reads per role agree with docs/04 §1 and §3. Examples: Sales exec, HR, Talent and Portal Admin read 0 brands; Finance and Sales Ops read all brands; DMH and OH read only what their reach gives without contracts in the seed, and the QA fixtures add contracts for R02 to R06.
- **Cause labels.** The T labels (C05, C14, A18, C20 to C23) each match a rule pinned in `access/02_delegations`:
  - HR delegates its own work (C20 = 1);
  - HR never names HR (C21 = 42501);
  - HR may extend a remarks-only cover (D1 covers `{remarks}`, so C23 = 1);
  - only the person away or a top role hands over approvals (A18 HR = G42501);
  - the Portal Admin never writes a delegation (C20 = 42501);
  - an ended cover is refused (C05 = 22023).

  The S, G, P, H, X, I and D labels I sampled match their decisions. None hides a widening: every T difference is a narrowing or a decided HR right.
- **Composition with P1-T17.** These still pass:
  - the Sales exec's live brand grant (R04 = 1) and HR's expired grant (R02 = 0);
  - approvals covers pass department reach (`access/02_delegations`: "with approvals, the Team Lead's department passes to Talent");
  - T07-R7a and R7c pass Studio reach to Talent, and R7b (exit_on yesterday) does not;
  - access/01_requests (91) and 02_delegations (63) pass.
- **M-1 generic pin.** `all_false` takes `bool_and` over the INSERT, UPDATE and ALL policies, and treats no policy as refusing. The sanity check proves the scan sees both refusing and real policies. One edge it does not flag: a table whose only policies are restrictive and non-false would still refuse but is not caught. That is acceptable.
- **The 12 pins that went from 0 rows to 42501.** This is the correct behaviour with no UPDATE privilege, and it is consistent with access/01_requests #52 and qa_p1t14 #40.
- **L-1.** `checked_mime` has no INSERT or UPDATE; the other 11 columns are insertable. The panel's upload sends record_type, record_id, storage_path, name and size_bytes. threads/12 pins the panel insert as ok.
- **Helper bodies.** I diffed each of the six against its latest definition before 20261224203000:
  - department_ids, unit_ids, can_see_brand_row and reach_brands against 02c;
  - delegated_to_me against 02;
  - delegates_of against 15.

  Only the Portal Admin lines differ, and no later migration (P1-T14, T15, T16 or T19) redefines them. Other roles are unaffected, except through the negated use in Q-1.
- **Import caps (L1 to L6) and other round 1 hardening:** pinned in `imports` (95) and checked by security. They pass.

## Mutants (4, on kdb-t07q, a6682cf DB; each applied with `pg_get_functiondef` and replace, then restored by re-applying 20261224203000)

| Mutant | Result |
|---|---|
| MA `can_see_brand_row` without `when me.role = 'portal_admin' then false` | caught: 43 #316, #317 |
| MB `reach_brands` without the Portal Admin filter | caught: 43 #315, #316, #317 |
| MC `delegated_to_me` back to `select exists (` | caught: 43 #317 (only by the direct helper assertion; see Q-1) |
| MD `delegates_of` without the Portal Admin exclusion | caught: 43 #318 |

Control after restoring: `43_role_portal_admin` 321/321, `access/02_delegations` 63/63.

## Gate output (real)

- **`kdb.sh all`, fresh up of 680dadf** (timeout 2700 s):
  ```
  kdb kdb-t07q ready: 54 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t07
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=100 tests=11054 failed_files=1
  ```
  The one failure is the known stand-in gap (AGENT_RULES).
- **Earlier `kdb.sh all` on a6682cf** (for the record): failed_files=4. These were session_check #10, 30_role_founder #6 and #301, 40_role_hr #6, and qa_p1t14_probes #40. They are the same as CI run 51459533381, which also failed t07_attach_and_config #8 and the revoke-sessions deno check (TS2345 at handler.test.ts:89). Round 2b fixed all of them.
- **`python spec/spec.py`:** `ok: 113 tables, 1582 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2502 schema tests`, and no git diff afterwards.
- **web on 680dadf:**
  - typecheck "✓ Types generated successfully", exit 0;
  - eslint, no findings;
  - "All matched files use Prettier code style!";
  - `Test Files 74 passed (74)`, `Tests 1075 passed (1075)`.
- **CI run 51463523689 on 680dadf:** completed success.
  - Database tests and e2e: success;
  - Edge functions (deno check and test): success;
  - Web: success;
  - Spec check and key guard: success.

Probes are in the scratchpad: `t07q_probe1.sql` (HR and Founder per task) and `t07q_probe2.sql` (Q-1). The mutants are in `t07q_mut/`.

## Decisions needed

1. Q-1: fix it now (round 3: move the Portal Admin exclusion out of `delegated_to_me`'s negated uses, and pin the leave case), or accept and route it as a follow-up. I recommend fixing it before merge: it is one function and one test.
2. Q-2 and Q-3 can be a follow-up (per-row update counts; update matrices for brand_members, brand_links, sectors and proposal_follow_ups).

PASS

## Round 3 re-check

This is one combined QA and security re-check, on head **7c4a72a** (round 3, the input `## Round 3` in P1-T07-build.md). I changed no code and committed nothing. The evidence comes from a fresh kdb (`kdb-t07q`, 55 migrations), which is now removed.

### QA

**Q-1 is fixed.**
- `public.delegated_to_me` is byte-identical to p1-foundation's body in 02_rls_helpers (I diffed it), and the live definition contains no `portal_admin`.
- I re-ran my probe from the first review (`t07q_probe2.sql`): the Employee reports to the Portal Admin, and the Portal Admin holds an owner-written approvals cover from the Employee. Approving the Employee's leave now gives `42501` (it was `1` on 680dadf). Without the cover it still gives `1`.
- `43` #319 (control, 1) and #320 (refused under the cover, 42501) pin this. The old #317 asserted `delegated_to_me = false`, which was the inverted value. The new #317 asserts the raw value (true) plus `can_decide_access_request` false.

**Q-2 is fixed.**
- §8.1 now runs one update per task and reports `n: keys refused: key=SQLSTATE`.
- HR pins `2: 1031 1032 refused: 1033=G42501 1034=G42501`.
- The other 13 files pass with their earlier sets: in `kdb.sh all` every role file passes, and the plans are unchanged except 43, which went from 321 to 323.

**Q-5 is fixed.**
- The Founder, BH and TL headers say `delegations`.
- The header explains that C cases are not counted.

**Q-3, Q-4 and Q-6** stay follow-ups, as decided.

### Security

**The caller classification is complete.** I grepped every migration and also swept the live database: `pg_proc.prosrc`, `pg_policies` qual and with_check, and `pg_views.definition`, matching `delegated_to_me|delegates_of|public.delegations`.

The live sweep found 16 functions, 1 policy and 0 views. Each is classified as follows:
- **Protective, raw (correct):**
  - can_decide_request_of: `not delegated_to_me`;
  - can_write_task and can_write_task_columns: `not` / the assignee side;
  - private.guard_tasks: the assignee side;
  - can_write_handoff: `not`;
  - handoff_side: `req_block`;
  - can_review: `not (... delegated_to_me(subject))`.

  None of them is filtered.
- **Widening, the Portal Admin excluded:**
  - can_decide_access_request (round 3 line);
  - policy alerts_update (round 3 line, in USING and in WITH CHECK);
  - access.delegates_of (round 2);
  - private.department_ids and private.unit_ids (their delegation branches sit inside `me`, which is filtered since round 2);
  - threads.notify (routes through delegates_of).
- **Display:** access_requests_overview.
  - `routed_to_me` and `on_behalf_of_name` are labels. A person's name is allowed for the Portal Admin (docs/04 §1).
  - `can_decide` comes from can_decide_access_request.
  - Its row filter already admits the Portal Admin by role, which is the select policy's rule. A cover adds no rows.
- **Writes and lifecycle, not reach:** end_delegation; access.end_grants_of_portal_admin (P1-T17, ends the Portal Admin's covers); delegated_to_me itself.

No widening caller was missed, and nothing else reads `public.delegations`: the grep for unqualified `from` or `join delegations` found nothing. No web or edge code calls `delegated_to_me`; it appears only in `database.ts` types.

**alerts_update keeps every earlier condition.**
- Against 15_access_requests section H, the new text adds only `and (select public.my_role()) is distinct from 'portal_admin'` inside the delegate branch, in both USING and WITH CHECK.
- `can_see_alert_for` (the owner's line and top) and `can_see_record` are unchanged.
- For an exited caller, `delegated_to_me` is already false (`private.me()` is empty, so coalesce gives false), so `IS DISTINCT FROM` with a null role cannot open the branch.

**The #21 re-pin hides nothing.**
- The old and new expected strings in `alerts/01_engine_shape` differ only by the conjunct `(( SELECT my_role() AS my_role) IS DISTINCT FROM 'portal_admin'::app_role)`, in qual and in with_check.
- Mutant: alerts_update re-created without that line is caught by #21 (`FAIL plan=27 ok=26 not_ok=1`). 43 and access/02_delegations stayed green under it, so this exclusion is pinned by policy text, not by behaviour. That is acceptable (Low): a Portal Admin acting as an alerts delegate already needs an owner-written cover and a record they can see.
- Restored by re-applying 20261224204000; control: 3 files, 413 tests, failed_files=0.

**can_decide_access_request:** against 15's body, the only change is the one line inside the cover branch. The top, line manager and Team Lead branches are untouched. The builder's mutant without the line is caught by 43 #317, which I read and confirmed: at #317 the Portal Admin is not yet the Employee's manager, so only the new line makes the result false.

### Gate output (real)

- **`kdb.sh all`, fresh up of 7c4a72a** (timeout 2700 s):
  ```
  kdb kdb-t07q ready: 55 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t07
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=100 tests=11056 failed_files=1
  ```
  The one failure is the known stand-in gap. Within the run: `ok rls/43_role_portal_admin.test.sql plan=323 ok=323`, and `ok rls/40_role_hr` and `alerts/01_engine_shape` passed.
- **Mutants (1, within the limit of 4):** the alerts_update Portal Admin line removed is caught by 01_engine_shape #21 (above).
- **`python spec/spec.py`:** `ok: 113 tables, 1582 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2502 schema tests`, and no diff.
- **CI run 51469933414 on 7c4a72a:** completed success.
  - Database tests and e2e: success;
  - Edge functions (deno): success;
  - Web: success;
  - Spec check and key guard: success.

Probes: `t07q_probe2.sql` (Q-1) and `t07q_probe3.sql` (the live caller sweep), both in the scratchpad.

No High or Medium finding remains. Open: Q-3, Q-4 and Q-6 (follow-ups). The alerts_update exclusion has no behavioural pin (Low).

PASS
