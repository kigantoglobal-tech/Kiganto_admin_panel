# P1-T04b QA report (column write guards, 05c; audit policy, 05d)

Branch `p1-t04b`, head **b192f70** (round 1 22b301e plus the round 2 merge of p1-foundation b4b0886).
Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t04b`. I committed nothing and did not edit production code.
No `.env` file was read and nothing remote was changed.

Read first: AGENT_RULES.md (with the per-agent database section), `.claude/agents/qa-tester.md`, CLAUDE.md,
docs/04 §3 and §7, the spec's filled-by tags, BUILD_PLAN row P1-T04b (all appended criteria), the build
report, `git diff 22b301e~1 22b301e`, the round 2 merge diff (`git diff 22b301e b192f70` restricted to 05c
and 05d: the imports cancel rule and a 05d header comment) and the six coordinator decisions in LOG.md
(2026-12-23 P1-T04b BUILT line).

## Where the results come from

| Source | What ran there |
|---|---|
| Private scratch container `qa-p1t04b-scratch` (postgres:17.12.0.009, `--rm`, no port, the P1-T09 6.1 stand-ins, all migrations of b192f70 and the seeds) | probes, the column matrices, the 14 mutants, the new probe file. Removed at the end. |
| **kdb** (`kdb-qa04b`, the coordinator's per-agent database, built from this worktree) | the affected pgTAP files on a fresh build (section 7). |
| GitHub CI on PR #11 | run 51349337216 on b192f70 (section 8). |

The shared stack and its lock were not used (the process change arrived mid-task; nothing needed it: no e2e,
edge or auth test was in scope, and types are CI's spec check plus the builder's regeneration).

## 1. Column guards: every rule, every column, every user

I wrote a column-matrix probe (`pg_temp.colmatrix`): for each guarded table it takes one fixture row and,
for each of the 14 seeded users, changes **each column alone** to a different value, in a statement that is
always undone. Codes: `+` changed, `0` no row (the policy's USING), `G` the guard (42501 with the guard's
message), `P` the policy's WITH CHECK, `C` a constraint after the guards (FK or check: the guard let it
through), `D` the probe could not read the column (a hidden column; artefact of the probe expression).
This covers all 27 rules of `private.column_guard_rules()` on all 14 tables, plus the self rows of people.

Result against docs/04 §3 and the spec tags (rows shown only for the roles that can write):

- **brands** (`only am`, `only finance`): the AM changes its 15 columns and is refused on kind,
  health_updated_at, account_manager_id, next_review_on, opportunity_id, crm_account_id. Finance changes only
  legal_name and gstin (19 other columns G). Founder, BH, Head of Sales unrestricted.
- **contracts** (`only finance`, `system approved_by`): Finance only number, gst_rate, payment_terms_days;
  approved_by G for BH and Head of Sales; the Founder has no write (0).
- **proposals** (`system approved_at, approver_id`, `frozen prepared_by`): all three G for every writer
  (BH, HoS, Sales exec, Sales Ops, AM). See **D-1** for `status`.
- **departments** (`only team_lead`): the TL changes only daily_update_fields of its own department (other
  five columns G; another department 0). lead_person_id G for HR and the Portal Admin (P1-T03 guard).
- **alerts** (`only *`): every reader-writer (Founder, BH, DMH, TL, Employee) changes only state,
  acknowledged_by, acknowledged_at, ack_note, snoozed_until, resolution_note; 19 other columns G. See **D-3**.
- **imports** (`system`, `frozen`): the uploader (Portal Admin) changes only status (to cancelled).
- **setup_requests** (`frozen`): HR refused on person_id, kind, scope_id, approver_id, decided_at.
- **candidates** (`only team_lead`): the hiring TL changes only stage; BH, HR, Talent unrestricted.
- **saved_views** (`roles/unset team_lead shared`): the Employee's own view: shared G; the TL's: passes.
- **meetings** (`frozen organizer_id`): the organiser (AM) refused on organizer_id; nobody else writes.
- **decisions** (`frozen owner_id`, `roles/unset founder,bh`): owner_id G for all writers; the raiser AM
  refused on status, decision, decided_at; Founder and BH pass.
- **budget_plans** (`roles/unset dmh,am approved_by`): AM passes, BH and TL G (coordinator decision 5).
- **content_items** (`roles tl`, `roles am`, `system reach, engagements`): DMH, AM, Employee refused on
  owner_id, designer_id, qc_passed_by, publish_correct; only the AM on client_approved_at; reach and
  engagements G for all.
- **campaign_creators** (`roles/unset tl`): fee, disclosure_ok, approved: TL only.

Insert side (`system`, `unset`): a contract filed with approved_by, a proposal with approved_at or approver_id
(all 14 users), a content item with qc_passed_by by the AM, with client_approved_at or reach by the TL, a
campaign creator approved by the Employee: all 42501; the same rows without those columns pass.

Mixed statements (an allowed column with a forbidden one, one statement): Finance on brands and contracts, the
AM on brands, the TL on departments and candidates, the alert owner, the uploader, HR on setup requests, and
the upsert route (`insert ... on conflict do update`) by Finance: all refused whole (42501); each allowed part
alone passes.

**People.** Self rows: for all 14 users, avatar_url `+`, every other column `G` (auth_user_id is not
granted). The TL on the Employee (its line): only capacity_points_per_week; on Talent (not its line): 0; on
its own row: capacity refused. Own avatar plus designation in one statement: 42501 for all 14. HR setting
manager_id null on an active employee: 42501.

**Fields the database sets.** Held: tasks approved_at, first_pass, closed_at, reviewed_at (insert and update,
typed values replaced or refused), performance_reviews completed_at and kpi_snapshot, daily_updates
submitted_at and is_late (backdated values replaced by now(), derived lateness), handoffs accepted_at and
accepted_by, leave decided_by and decided_at, access decider_id and decided_at, setup decided_at, hr
resolved_at, imports rows_*/errors/applied_at, contracts.approved_by, proposals approved_at/approver_id,
content reach/engagements. Not held: tasks acknowledged_at, started_at, submitted_at (**D-2**), alerts
acknowledged_at (**D-3**), and the @sys columns in O-1.

## 2. Tasks inserts (N-1) and the assignee side

- The Employee and the TL filing their own task, for each of the 11 statuses: only draft and assigned pass.
- The TL filing for the Employee: all 11 statuses pass (approved and closed get approved_at = now(),
  first_pass true). N-1 as written ("the assignee cannot file its own task straight into a later status")
  holds; the brief's wider "inserts allow only draft or assigned" does not (O-4).
- A task filed with assigned_by naming someone else: 42501 (L-2).
- Column matrix of K1: the assignee changes title, status, acknowledged_at, started_at,
  submitted_at, deliverable_url, blocked_reason, blocked_needed_from, meet_url; every other column G
  (effort, priority, description, cancelled_reason, due_at, assignee_id, assigned_by ...). Approvers are
  refused assigned_by, reviewed_at, approved_at, closed_at, first_pass.

## 3. The four RPCs (all 14 users)

| Call | Result |
|---|---|
| `approve_contract(C)` | Founder 1, BH 1, the other 12: 42501. Missing or null id: P0002. Already approved: P0002. approved_by = the caller; updated_by = the caller (stamp, not set by the RPC). Un-approving by hand: 42501 for every writer. |
| `approve_proposal(P)` | Founder, BH, Head of Sales 1; others 42501; missing id P0002; already approved 42501; status approved, approved_at now(), updated_by the caller. Bypass: see **D-1**. approver_id is never set (O-5). |
| `set_person_role` | Talent to sales_exec: Founder, BH, HR. Employee to team_lead: Founder, BH. To business_head: Founder only. On the BH row: Founder only. A TL down to employee: Founder, BH. Own row: 42501 for all 14. Missing person or null role: 42501. role_changed_at set; updated_by the caller. |
| `edit_top_person` | Founder on its own and the BH row: 1; the other 13: 42501. On an Employee row 42501; keys role, work_email, manager_id 42501; non-object 22023; full_name null 23502; `{}` a no-op. |

All four are security definer with `search_path = public, pg_temp`, not executable by anon, and none
assigns created_* or updated_* (checked in the function text; the stamp records the caller).

## 4. 05d: audit_log reads

Fixtures: P1-T09's four remarks (TL instruction on a task, Employee note on a brand, BH page remark, HR
feedback on the Employee's person record T4) with 5 messages and 2 reactions written through the API, a
review on an HR request and one on a task, attachments on a person and on a task, plus API activity. 586 audit
rows (26 on the six content tables).

- **Non-remark tables identical to before:** inside the transaction I captured, for each of the 14 users, the
  count and md5 of the audit ids it reads under 05d, then re-ran under 07c's policy and under 02c's policy.
  Other tables: identical for all 14 (Founder 560, Portal Admin 133, others 0).
- **Remark tables:** the Founder reads 20 rows under 05d, 22 under 07c, 26 under 02c. Hidden from it under
  05d: the HR person remark T4 (thread x2, its message, its participant), the HR request review and the person
  attachment. Every other remark, review and attachment row stays readable. Nobody else reads audit_log, so
  the HR-only rows are hidden from everyone.
- **Direct calls:** `can_read_audit_content(id)` equals `exists (select ... from audit_log where id = ...)`
  for every one of the 586 rows and all 14 users (0 mismatches). Made-up ids (-1, 999999999) and null: false.
  `can_see_thread_audit_row` is not executable by authenticated (42501 when called); `can_read_audit_content`
  is not executable by anon.
- **service_role inserts (P1-T05b L2):** column grant INSERT only on actor_id, actor_role, action, table_name,
  record_id, ip; inserting `at`, `before` or `after` gives 42501, `id` 428C9 (generated always); the six
  columns pass; UPDATE 42501; RETURNING id, at works (SELECT is granted).

## 5. 90_perf fixture (a second fictional Account Manager)

The fixture's purpose is 1,000 brands and tasks hidden from the seed AM (and from every non-top seeded user),
to check that read cost and search calls do not grow with hidden rows and leak nothing. Before, their AM was the
Founder; 05c now refuses a non-AM. The new AM `9a0a0000-...0001` (`t90.am2@kigantoglobal.test`, fictional,
reports to the Head of Sales, not linked to auth) is none of the 15 test users, the Head of Sales and the top
already read every brand, and no other seeded user gains reach through it (no services, no brand members). The
`am=4 -> 6` change is the seed change (b5, b6 to a08), not the fixture. The test still asserts the AM finds
none of the hidden rows and the call counts per user. **The intent is kept.** 90_perf passed in CI (it is too
slow for the scratch loop; see section 8).

## 6. Mutation testing (05c and 05d, one-line changes, scratch)

Each mutant is the function from the migration with one line changed (`mut.py` in my scratchpad), applied with
`create or replace` inside the test file's own transaction (rolled back). Baseline with the same harness: 27
103/103, 28 31/31, 25 159/159, 10_org 98/98, 23_platform 50/50, threads/02 26/26, threads/10 31/31,
threads/11 15/15. M01 to M08 ran against 27, 28, 25, 10_org, 23, threads/02, threads/10; M09 to M14 against the
files that could catch them (the machine was slow), plus my probe file.

| # | Change (file, function) | Killed by |
|---|---|---|
| M01 | 05c guard_columns: `only` rules apply to `'*'` only (role rules ignored) | 27 #45-47, 63, 64, 70; 28 #8, 9 |
| M02 | 05c guard_columns: `roles` checked on INSERT instead of UPDATE | 28 #11, 12, 18, 22, 23, 25-27, 30, 31; 23 #28 |
| M03 | 05c guard_columns: `system` on INSERT switched off | 27 #68 (my probe file does not catch it) |
| M04 | 05c guard_people_self: the TL treated like HR | 27 #75; 10_org #32, 81, 84 |
| M05 | 05c guard_tasks: N-1 also lets `submitted` through on insert | 27 #30 |
| M06 | 05c guard_tasks: L-6 assigned_by check off (policy check remains) | 27 #9 (the guard-message test) |
| M07 | 05c can_write_task_columns: assigned_by rule off (guard remains) | 27 #20 (the guard-disabled L-5 test) |
| M08 | 05c guard_handoffs: the receiving side may move due_on | 27 #34 |
| M09 | 05c guard_daily_updates: submitted_at no longer set to now() | 28 #3, 4, 6 |
| M10 | 05d can_read_audit_content: attachments skip the content check | 27 #96, 97; 23 #32-34; probe #31 |
| M11 | 05d can_read_audit_content: `threads` skips the remark check | threads/10_security_r2 #3, 4; probe #31 (not 27, not threads/02) |
| M12 | 05c set_person_role: HR may set any role | 27 #78, 79; probe #19, 20 |
| M13 | 05c edit_top_person: any row | 27 #83; probe #24 |
| M14 | 05d can_read_audit_content: role part dropped (direct-call oracle) | 27 #99; probe #30 |

**14 of 14 killed** by the existing suite; my probe file also kills M10 to M14. (Two probe runs, under M12
and M13, first hit a deadlock because a stopped earlier loop was still running in the same container; both
were re-run alone and the results above are from the re-runs.)

## 7. Affected pgTAP files on a fresh build (kdb)

**All results in this section come from kdb** (`kdb-qa04b`, built 15:04-15:07Z: "kdb kdb-qa04b ready: 33
migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t04b"). The command was `bash kdb.sh test qa04b <worktree>`
followed by the 41 files: rls/*, threads/*, search/*, triggers/audit*, imports/imports and
schema/00_spec_columns. I left out 90_perf because it is slow; it is covered by CI (section 8). The real output,
trimmed to the per-file lines:

```
ok imports/imports.test.sql plan=89 ok=89 not_ok=0 errors=0
ok rls/00_rls_guard 2/2, 01_grants 30/30, 02_policy_shape 16/16, 03_policy_shape_t04 42/42, 10_org 98/98,
   11_clients 31/31, 12_catalogue 54/54, 13_sales 60/60, 14_billing 15/15, 15_work 78/78, 16_agency 78/78,
   17_studio 13/13, 18_tech 22/22, 19_insight 22/22, 20_management 30/30, 21_people 83/83, 22_collab 52/52,
   23_platform 50/50, 24_security_r2 114/114, 25_workflow_integrity 159/159, 26_security_r3 38/38
ok rls/27_column_guards.test.sql plan=103 ok=103 not_ok=0 errors=0
ok rls/28_column_guards.test.sql plan=31 ok=31 not_ok=0 errors=0
FAIL rls/qa_p1t04b_probes.test.sql plan=37 ok=33 not_ok=4 errors=0
not ok 34 - QA D-1: a proposal reaches status approved only through approve_proposal() # TODO D-1 open
#         have: founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
#         want: founder 0 | bh 42501 | dmh 0 | oh 0 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 0 | ...
not ok 35 - QA D-1: nobody files a proposal already approved # TODO D-1 open
#         have: ... bh 1 | hos 1 | exec 1 | ops 1 | am 1 | (all others 42501)
not ok 36 - QA D-2: the assignee never hand-writes acknowledged_at, started_at or submitted_at # TODO D-2 open
#         have: 1 1 1
#         want: 42501 42501 42501
ok rls/qa_p1t04p_probes.test.sql plan=14 ok=14 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
ok search/search_rpc.test.sql plan=103 ok=103 not_ok=0 errors=0
ok threads/01_shape 27/27, 02_visibility 26/26, 03_policies 32/32, 04_notify 32/32, 05_status 29/29,
   06_attachments_realtime 20/20, 07_badges 14/14, 08_claims 15/15, 09_sessions 9/9, 10_security_r2 31/31,
   11_qa_r2 15/15
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
kdb summary: files=41 tests=4336 failed_files=1
```

The kdb summary prints only the first three not-ok lines. A direct `kdb.sh psql qa04b < qa_p1t04b_probes.test.sql`
shows the fourth:
```
not ok 37 - QA D-3: nobody acknowledges an alert in another person's name or types acknowledged_at (@sys) # TODO D-3 open
#         have: 1 1
#         want: 42501 42501
```
The only failing file is my probe file, and its four failures are the open defects marked `todo`. Every
existing file passes: 4,299 of 4,299 assertions outside my file, and 33 of 37 inside it. I took the kdb
database down afterwards with "removed kdb-qa04b".

## 8. CI on PR #11

Run 51349337216 on b192f70 (headRefOid of PR #11), all four jobs success:
```
supabase test db: Files=50, Tests=4755 ... Result: PASS
End-to-end tests (production build): 47 passed (1.4m)
pnpm test: Test Files 42 passed (42), Tests 704 passed (704)
Edge functions (deno check and test): ok; Spec check and key guard: success
```
That run predates my probe file (not committed).

## 9. Write paths

`git diff --name-only b4b0886 b192f70` (the task's own changes on top of the foundation): the two migrations,
the 27 and 28 test files, existing test files, `supabase/seed.sql`, `web/src/types/database.ts`, the build
report. Outside the Writes column: seed.sql and database.ts, both declared in the build report. Nothing else.

## 10. Defects

**D-1 (Medium) Proposals reach status `approved` without the approval RPC.**
- Steps: as the AM, Sales exec, Sales Ops, Head of Sales or BH: `update proposals set status = 'approved'
  where id = P` (P in review, approved_at null); or `insert into proposals (opportunity_id, version, status)
  values (..., 'approved')`.
- Expected: 42501 (the criterion: "approvals (Founder on contracts and proposals) go through definer RPCs").
- Actual: 1 row for BH, HoS, exec, ops, AM (update and insert); approved_at stays null. Afterwards
  `approve_proposal(P)` is refused ("only a proposal in drafting, in review or revised is approved"), so the
  real approval can no longer be recorded. Writers can also move an approved proposal back to drafting with
  approved_at kept.
- Where: 05c `column_guard_rules` has `proposals system approved_at, approver_id` but nothing on status.
- Probe: `qa_p1t04b_probes` #34, #35 (todo).

**D-2 (Medium) The assignee hand-writes and backdates acknowledged_at, started_at and submitted_at.**
- Steps: as the Employee on its in-progress task K1: `update tasks set submitted_at = '2020-01-01'` (also
  started_at, acknowledged_at); or `update tasks set status = 'submitted', submitted_at = '2026-12-01 10:00+05:30'`.
- Expected: 42501, or the database's time (appended criterion from P1-T04m round 2: "the assignee cannot
  hand-write acknowledged_at, started_at, submitted_at, effort or cancelled_reason"; spec: all three @sys).
- Actual: 1 row each; the stored submitted_at is 2026-12-01 04:30 UTC. Effort and cancelled_reason are refused
  as required. Approvers type them too, and the TL can file a task with acknowledged_at and submitted_at in 2020.
  submitted_at against due_at is the input of the on-time KPIs.
- Where: `private.guard_tasks`, the assignee column list includes the three columns and nothing stamps them;
  27_column_guards pins `submitted_at = now()` by the assignee as an allowed control.
- Probe: #36 (todo).

**D-3 (Low) Alerts: acknowledging in another person's name, and acknowledged_at typed by hand.**
- Steps: as the alert's owner (Employee): `update alerts set state = 'acknowledged', acknowledged_by =
  '<the TL>', acknowledged_at = '2020-01-01'`.
- Expected: acknowledged_by is the caller and acknowledged_at the database's time (spec acknowledged_at @sys;
  BUILD_PLAN "owner columns ... cannot be pointed at another person", L-2).
- Actual: 1 row; stored acknowledged_by = TL, acknowledged_at = 2020-01-01.
- Where: 05c `alerts only *` lists acknowledged_by and acknowledged_at as freely writable. P1-T13 owns alerts
  next; it may take this over, but today the guard is 05c's.
- Probe: #37 (todo).

**D-4 (criteria) Row items not delivered.** The build report lists them honestly under "Left"; no LOG
decision defers them: synced rows' local fields; AM payment columns; SOW monthly_deliverables columns; the task
status transition RPC that refuses prior assignees in task_events; approval RPCs for setup and access requests,
requisitions, budgets and connecting accounts; R2-L4 (alert rule param keys); R2-L5 (delegating to approvers,
both the request and task sides); delegation reads not following manager_id; role_profiles.home_page; the other
write helpers' L-1 oracles (only can_write_task and can_review are fixed); content_items.qc_passed_at.

## 11. Observations and decisions needed (not counted as defects)

- **O-1 @sys columns other roles may type:** decisions.decided_at (Founder or BH sets 2020-01-01);
  content_items.qc_passed_at (the Employee, AM and DMH set it without a QC reviewer; spec: "required before
  scheduling"); candidates.stage_at (BH, HR, Talent); brands.health_updated_at and next_review_on (Founder,
  BH, HoS); people first_sign_in_at, welcome_sent_at, setup_completed_at, role_changed_at (HR; the first feeds
  joiner_not_signed_in); tasks.source and source_ref (approvers); setup_requests.joiner_setup_id (HR).
- **O-2** A raiser (AM) files a decision with status `decided` (no decision text): `unset` covers decision and
  decided_at, not status.
- **O-3** contracts.gst_rate and payment_terms_days (spec @finance) are written by BH and HoS too; 27 pins this
  as intended, which differs from decision 5 ("column rights follow the spec tags").
- **O-4** Approvers may file a task in any status (the TL files the Employee's task as approved with
  first_pass true). N-1 is met as written; decide whether inserts should be draft or assigned for everyone.
- **O-5** `approve_proposal` never sets proposals.approver_id, and `system` forbids everyone else, so
  approver_id stays null forever. `set_person_role` runs as definer, so guard_people's manager rule does not run
  on it (only reachable for a manager-less top person who is not the caller).
- **O-6** The probe file uses pgTAP `todo` for D-1 to D-3: pg_prove (CI) passes it while they are open;
  `kdb.sh test` counts the todo lines as failures. Remove the `todo` lines in the fix round.

## 12. Files written

- `supabase/tests/rls/qa_p1t04b_probes.test.sql` (new, 37 assertions: 14 column matrices, RPC matrices, mixed
  statements, N-1 inserts, 05d parity with 02c, R2-L1, service_role columns; 4 todo for D-1 to D-3).
- `orchestration/reports/P1-T04b-qa.md` (this report).

## Verdict

The guard engine, the four RPCs, the people self and TL rules, N-1, L-4/L-5/L-6, N-2, 05d and R2-L1 and
the service_role grant all work as tested. All 14 mutants are killed. The suite is green on kdb and in CI.

The task still fails on its own acceptance criteria:
- D-1: a proposal can be approved without the RPC.
- D-2: the assignee can hand-write the task's time columns, against the P1-T04m round 2 criterion.
- D-4: row items listed under "Left" were not delivered and no LOG decision defers them.

D-3 and O-1 to O-6 need decisions from the coordinator.

`git status --short` at the end:
```
?? orchestration/reports/P1-T04b-qa.md
?? supabase/tests/rls/qa_p1t04b_probes.test.sql
```
No scratch or kdb container is left running (`docker ps -a | grep -E "qa04b|qa-p1t04b"` gives nothing).

FAIL
