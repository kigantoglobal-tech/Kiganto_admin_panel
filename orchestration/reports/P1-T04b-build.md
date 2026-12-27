# P1-T04b build report, round 1 (with the round 2 merge, below)

Column write guards (BUILD_PLAN row P1-T04b), on branch `p1-t04b` from `p1-t04m` at db6d40c.

- The coordinator committed round 1 as 22b301e. I committed nothing and pushed nothing. The merge of
  p1-foundation b4b0886 and my round 2 edits are staged, not committed. No `.env` file was read. Nothing remote
  was used.
- No merged migration is edited. The database changes are in two new migrations:
  `20261223120000_05c_column_guards.sql` (after 02c 20261223022442 and 18_imports 20261223100000) and
  `20261223160000_05d_audit_policy.sql` (after P1-T09's 07c 20261223150000, so it is the final
  audit_log_select).
- `02c` is not touched. `25_workflow_integrity` carries only the coordinator-approved patch (#14, #42, #43).
- Drafts and the first suite runs were done in a private scratch container (postgres:17.12.0.009,
  `--rm`, no published port). The shared DB was used only for the final lock period (see "Gates").

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261223120000_05c_column_guards.sql` | New. The guards, the column table, the helpers, the RPCs, the policy changes and the audit changes. The header lists every guard in one place. |
| `supabase/migrations/20261223160000_05d_audit_policy.sql` | New (coordinator option b). `can_read_audit_content(audit id)`, the R2-L1 revoke, and the composed audit_log_select. |
| `supabase/tests/rls/27_column_guards.test.sql` | New. 103 assertions. Section 0 pins the guards; then tasks, handoffs, performance reviews, brands and the sales tables, departments and people, requests, imports, settings, alerts, and audit_log. |
| `supabase/tests/rls/28_column_guards.test.sql` | New. 31 assertions: daily_updates, candidates, saved_views, meetings, decisions, budget_plans, content_items, campaign_creators. |
| `supabase/seed.sql` | Seed fixes (see "Seed"). |
| `supabase/tests/rls/01_grants.test.sql` | The anon function check no longer skips extension members (P1-T05b L1). |
| `supabase/tests/rls/02_policy_shape.test.sql` | Guard trigger pin extended to the new triggers. |
| `supabase/tests/rls/10_org`, `11_clients`, `12_catalogue`, `13_sales`, `14_billing`, `15_work`, `16_agency`, `17_studio`, `19_insight`, `20_management`, `22_collab`, `23_platform` | Expectations changed by the new rules or the seed fix. Each one is listed under "Changed expectations". |
| `supabase/tests/triggers/audit`, `audit_hardening` | Adjusted to the service_role INSERT column grant and the manager rule (see below). |
| `supabase/tests/rls/25_workflow_integrity.test.sql` | Coordinator-approved patch (decision 1): #14 filed as assigned; #42, #43 expect 42501. |
| `supabase/tests/threads/10_security_r2`, `01_shape`, `02_visibility`, `supabase/tests/rls/03_policy_shape_t04` | After the merge: the new audit policy text, the R2-L1 revoke, the seed count, the documented id-lookup exception (see section 3). |
| `supabase/tests/rls/18_tech`, `21_people`, `24_security_r2` | Comment only: the shared "brands" reach block now says the AM reads b1-b6. |
| `orchestration/reports/P1-T04b-build.md` | This report. |

Outside the Writes column:
- `supabase/seed.sql`: the brief asked for the seed fix there.
- The existing test files above (tests are allowed).
- `web/src/types/database.ts`: regenerated, because new public RPCs were added (see "Gates").

`spec/spec.py` is not changed: no table, column or enum was added.

## What was done

The order followed the brief: the P1-T04m security round 2 items first, then the rest of the row, then
the audit_log row awareness item (P1-T09 I-2).

### 1. P1-T04m security round 2 (done first, all tested in 27 section 1-2)

| Item | Fix | Where |
|---|---|---|
| L-6 | `tasks.assigned_by` is set when the task is filed and never changes, for every signed-in caller. | `guard_tasks`; also `can_write_task_columns` (WITH CHECK) |
| L-5 | The column rules of the assignee side (assigned_by, assignee_id, due_at) are checked in the policy's WITH CHECK on the statement snapshot too, by the new `public.can_write_task_columns(id, assignee_id, assigned_by, due_at)`. 27 proves it with `guard_tasks` disabled inside the test transaction: the policy alone still refuses. | `tasks_update` WITH CHECK |
| N-3 | The assignee side (the stored or new assignee, or whoever holds their running approvals delegation) never changes `assignee_id`. So nobody, approvers included, names themselves assignee on an update, and an assignee cannot hand a task to a colleague and take it back. Approvers who are not on the assignee side still reassign (control: the TL hands the Employee's K1 to a17). | `guard_tasks`, `can_write_task_columns` |
| N-2 | Once a task is approved or closed, `due_at` is frozen for everyone. `approved_at` and `first_pass` are written by the database on the move to approved (first_pass = no review decision before) and never by hand. | `guard_tasks` |
| N-1 | The assignee side files a task only as draft or assigned; `reviewed_at` is written only on an update move (a task filed as changes_requested gets none). | `guard_tasks` |
| L-4 | `handoffs.due_on` is frozen once the handoff is no longer requested; while requested only the requesting side moves it. `notes_complete` is confirmed only by the receiving side and a handoff is filed with it false. New helper `public.handoff_side(from, to, requested_by)` returns requesting, receiving, both or none. | `guard_handoffs`, `handoffs_insert` |
| R2-L6 | `can_write_task` gives false for a stored task the caller cannot read (no oracle on hidden ids). | `can_write_task` (same signature) |

### 2. The rest of the row

The column table `private.column_guard_rules()` (immutable SQL) is read by one generic trigger,
`private.guard_columns()`, on 14 tables. Kinds: `only` (this role changes only these columns), `frozen`
(nobody signed in changes them after insert), `system` (nobody signed in sets or changes them), `roles`
(only these roles change them), `unset` (other roles file them null or false). The 27 rules are pinned
verbatim in 27 section 0:

```
alerts only * state,acknowledged_by,acknowledged_at,ack_note,snoozed_until,resolution_note
brands only account_manager slug,name,legal_name,status,health,health_reason,sector_id,industry,city,website,gstin,client_since,drive_folder_url,review_cadence_months,notes
brands only finance legal_name,gstin
budget_plans roles digital_marketing_head,account_manager approved_by
budget_plans unset digital_marketing_head,account_manager approved_by
campaign_creators roles team_lead fee,disclosure_ok,approved
campaign_creators unset team_lead fee,disclosure_ok,approved
candidates only team_lead stage
content_items roles account_manager client_approved_at
content_items roles team_lead owner_id,designer_id,qc_passed_by,publish_correct
content_items system - reach,engagements
content_items unset account_manager client_approved_at
content_items unset team_lead qc_passed_by
contracts only finance number,gst_rate,payment_terms_days
contracts system - approved_by
decisions frozen - owner_id
decisions roles founder,business_head status,decision,decided_at
decisions unset founder,business_head decision,decided_at
departments only team_lead daily_update_fields
imports frozen - sheet,file_name
imports system - rows_total,rows_ok,rows_error,errors,applied_at
meetings frozen - organizer_id
proposals frozen - prepared_by
proposals system - approved_at,approver_id
saved_views roles team_lead shared
saved_views unset team_lead shared
setup_requests frozen - person_id,kind,scope_id,approver_id
```

Other guards and changes (every one is in the migration header, in one list):

- **Performance reviews**: `completed_at` is the database's time of the move to submitted (null again
  on the way back to draft); `kpi_snapshot` is never written by hand and a review is filed without it.
- **daily_updates** (new `private.guard_daily_updates`, BEFORE INSERT OR UPDATE): `submitted_at` is
  the database's time of the first submission (a backdated value is replaced by now()); afterwards
  `submitted_at` and `is_late` are kept; `is_late` is derived from `work_date` + the `daily_update_cutoff`
  setting (default 19:00) in `work.time_zone()`; null while not submitted.
- **Account manager** (`guard_account_manager`, P1-T03 H1): every caller, seeds included, must name a
  person whose role is account_manager. Signed-in callers set or change it only as Founder, BH or Head
  of Sales (brands) or BH or Head of Sales (opportunities); an AM may file an opportunity naming itself.
- **Proposal preparer** (`guard_proposal_preparer`): `prepared_by` names a Team Lead; frozen after insert.
- **People**: `guard_people` is P1-T04's version (03_rls_people, round 2 H-1 manager rules) plus: an
  active person below the top always has a manager, the top included in the check; the work_email
  message ends "(docs/04 §7)". New `guard_people_self`: on one's own row only `avatar_url` changes; a
  Team Lead on a person in their line only `capacity_points_per_week`; HR keeps P1-T03's rules.
  `people_update` is widened to let those two in for exactly that.
- **Requests**: `guard_request_decisions` (leave, hr, access and setup requests): a decided request is
  never re-opened; decider and decision time are written by the database. `guard_setup_approver` with
  `public.is_setup_approver(...)`: the approver HR names must be one docs/04 §7 gives that kind.
- **Imports**: `guard_imports`: filed as validating, the uploader only cancels; the worker's columns are
  `system`.
- **Settings**: `guard_settings` (every caller): `settings.timezone` must be a `pg_timezone_names` name
  (errcode 22023).
- **Policies**: `brands_update` adds Finance (for legal_name and gstin only); `departments_update` adds
  `can_lead_department(id)` (for `daily_update_fields` only).
- **RPCs** (definer, each checks its own rule, none sets created_*/updated_*):
  `public.approve_contract(id)` (Founder, BH), `public.approve_proposal(id)` (Founder, BH, Head of
  Sales who reads it), `public.set_person_role(person, role)` (Founder any; BH below the top; HR only
  employee, sales_exec, talent; never one's own), `public.edit_top_person(person, fields)` (Founder only).
- **P1-T05b L2**: service_role INSERT on audit_log only on actor_id, actor_role, action, table_name,
  record_id, ip. **L1**: 01_grants no longer skips extension members; 27 pins that no extension object
  lives in schema public.

### 3. audit_log row awareness (P1-T09 security I-2, R2-L1, R2-I2): exactly what changed

Option chosen (coordinator's message on 07c): **(b)**. 05c stays at 20261223120000. The audit read rule is a
separate later migration, **`supabase/migrations/20261223160000_05d_audit_policy.sql`**, which sorts after 02c
(20261223022442), 05c and P1-T09's 07c (20261223150000), and composes all three parts.

New function **`public.can_read_audit_content(p_audit_id bigint) returns boolean`** (plpgsql, stable, security
definer, `search_path = public, pg_temp`; execute for authenticated and service_role only). It reads the audit
row itself, so no caller-chosen images reach either check (R2-L1):
- no such audit row: false;
- the policy's role part (02c): the Founder; the Portal Admin on `can_see_audit_row(table_name)`; anyone else false;
- `threads`, `thread_messages`, `thread_participants`, `message_reactions`, `attachments`: P1-T09's
  `public.can_see_thread_audit_row(table_name, record_id, before, after)`, called **directly** with the audit
  row's own values (no `to_regprocedure`, no dynamic EXECUTE; an attachment on any other record type passes it);
- `reviews`, `attachments`: every non-null image must name a record whose content the caller reads
  (`private.can_read_record_content(record_type, record_id)`); no image, or a record_id that is not a uuid: false;
  a remark attachment's image is left to the remark check;
- any other table: true.

R2-L1, the other half: **`revoke execute on function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb)
from authenticated`**. Its body and signature are P1-T09's, unchanged. It now runs only inside
`can_read_audit_content`, as its owner, on a real audit row. So neither check can be given a made-up image, and a
direct call of `can_read_audit_content(id)` answers exactly what a select on audit_log shows the caller (27
section 7 checks this for all 14 users, and that a missing id gives the same false as a hidden one).

Changed policy **`audit_log_select`** (alter policy, same name and command), as stored (line breaks added):

```
(((( SELECT my_role() AS my_role) = 'founder'::app_role) OR ((( SELECT my_role() AS my_role) = 'portal_admin'::app_role)
  AND ( SELECT can_see_audit_row(audit_log.table_name) AS can_see_audit_row)))
 AND ((COALESCE(table_name, ''::text) <> ALL (ARRAY['threads'::text, 'thread_messages'::text,
  'thread_participants'::text, 'message_reactions'::text, 'attachments'::text, 'reviews'::text]))
  OR ( SELECT can_read_audit_content(audit_log.id) AS can_read_audit_content)))
```

The three parts: 02c's role predicate (verbatim, cached by `(select ...)`); 07/07c's remark clause (inside
`can_read_audit_content`, because the policy cannot call a function authenticated may not execute); this task's
reviews/attachments content check. The rows of every other table never call the function (R2-L2).

P1-T09 tests changed for this (allowed: tests):
- `threads/10_security_r2` #9: the new policy text. #8 (the mapping of `can_see_thread_audit_row`) runs as its
  owner with the Founder's claims (`pg_temp.val_owner`), since authenticated can no longer call it; its 16
  expected values are unchanged. #10: authenticated EXECUTE false. #3, #4, #6, #7 unchanged and passing.
- `threads/01_shape` #8: authenticated EXECUTE expected on every P1-T09 function except `can_see_thread_audit_row`.
- `rls/03_policy_shape_t04` #19: `audit_log.audit_log_select` is a second documented exception to "no select
  policy looks its own row up by id" (audit_log is never written through the API, so no INSERT ... RETURNING
  meets it).
- `threads/02_visibility` #3: the AM reads 21 task remarks, not 18 (seed: b5 and b6 are now its brands).

## Seed

`guard_account_manager` binds every caller, so the seed had to name only Account Managers:
- b5 (placeholder-fitness) and b6 (demo-internal-lab): `account_manager_id` moved from the Head of Sales
  and the DMH to the AM (a08).
- Brand members e05 (Head of Sales on b5) and e06 (DMH on b6): role `account_manager` -> `reviewer`, so
  both still read those brands.
- 8 seed tasks reviewed by the Head of Sales now name the Business Head as reviewer (docs/04 §3 gives
  the Head of Sales no task write, so it is never a task reviewer).

Effect on counts: the AM now reads b1-b6 (was b1-b4), and everything reached through those brands.

## Changed expectations in existing tests

Each was checked against the rule that changed it; the descriptions or comments now say so.

- **Seed (AM reads b5 and b6)**: 11_clients counts; 12_catalogue 3, 4, 7-9; 15_work 4; 16_agency 28, 31,
  54; 17_studio 3; 19_insight 3, 5, 7, 9, 16, 18 (AM now also a writer on b6's competitors, snapshots,
  client reports); 20_management 9 (the AM may raise a decision on b5); 22_collab 28 (alerts readable
  through b5/b6 records). 12_catalogue and 14_billing instead add an extra AM (a16) as b5's AM inside the
  file, so their original intent (an AM who does not manage b5) still holds.
- **guard_people_self**: 10_org 32-37, 55, 74, 75, 79, 81-85, 89-92, 94, 96: self rows and Team Lead rows
  that changed other columns are now 42501 (they were 0 rows: the policy did not let them in).
- **Brand columns, account manager, preparer, approvals**: 11_clients (Finance refused on notes; handing
  b1 to the Head of Sales refused for all; steer tests 26-28 "42501 then 0"); 13_sales 12, 18, 28 (now
  changes file_url), 31, 34-38, 41-43, 46, 47, 50 (steer writer now the Head of Sales).
- **Handoffs (L-4: the OH is on neither side)**: 15_work 10, 24, 34, 41.
- **decisions.owner_id frozen**: 20_management 12 (the Founder and the BH are refused too).
- **alerts.owner_id is the engine's**: 22_collab 32 (the top is refused too).
- **audit I-2**: 23_platform 31-33: the Founder no longer reads the audit rows of AT2 (an attachment on a
  person: HR's content) and AT3 (unknown record type: nobody's).
- **Pins**: 02_policy_shape guard trigger list (34 triggers); 01_grants extension skip removed.
- **P1-T05b L2 (service_role INSERT columns)**: `triggers/audit` #72 and `triggers/audit_hardening` #18 now
  send the forged change-history row without before/after (the column grant refuses those first), so they
  still reach the trigger's own message; `audit_hardening` #11 (an export with a before image) now expects
  `permission denied for table audit_log`. `audit_hardening`'s HR person insert names a manager (BH), since an
  active person below the top always has one.
- 18_tech, 21_people, 24_security_r2: comment only.

### 25_workflow_integrity: 3 assertions need the coordinator (I may not edit 25)

25 (P1-T04m, on p1-foundation) fails 3 assertions on this branch, each because P1-T04b tightens a rule that 25
uses as a vehicle or as a control:
- **#14** files the Employee's own task as `submitted` to test reviewer naming. N-1 (P1-T04m security round 2)
  now keeps the assignee side to draft or assigned on insert, so every row is 42501. Fix: file it as `assigned`
  (the test is about the reviewer, not the status).
- **#42, #43** (round 3 controls, QA D-1): HR and the stored reviewer type `completed_at` on the draft P1, and
  25 wants 1. P1-T04b makes completed_at the database's (set at submission, cleared on the way back to draft,
  never typed), so they are 42501. Fix: want 42501.

The exact 3-line patch is `C:/Users/ADMIN/AppData/Local/Temp/claude/s/665062145251/scratchpad/p1t04b/25_after_p1t04b.patch`;
with it 25 gives 159/159 on the merged tree (scratch). If the coordinator prefers to keep #42/#43 as they are,
the alternative is to let completed_at be typed while the review stays a draft (the submission overwrites it).

## Decisions for the coordinator

1. **N-3, conservative**: nobody names themselves assignee on an update, approvers included (an
   approver who wants the task assigns it to someone else, or files a new one).
2. **The OH and handoffs**: the OH writes handoffs under 03c but is on neither side of social_media ->
   performance_ads, so it may no longer move due_on or confirm notes_complete. If the OH should act as
   either side, `handoff_side` needs a rule for it.
3. **content_items**: the DMH is refused the Team Lead columns (owner_id, designer_id, qc_passed_by,
   publish_correct), per the spec's filled-by. **budget_plans.approved_by**: the BH is refused, per the
   spec (@dmh/am).
4. **Contracts**: the AM has no contract write; Finance only number, gst_rate, payment_terms_days;
   approval only through `approve_contract`.
5. **Seed**: b5/b6 now belong to the AM (see "Seed"). If the product wants the Head of Sales or the DMH
   as a brand's AM, the role check in `guard_account_manager` is the thing to change.
6. **H1 steer tests** (11_clients, 13_sales) are now refused at the write, so their read-side defence is
   no longer exercised by those tests.
7. **audit_log_select** is composed in 05d (option b), after 02c and 07c; a later change must restate all
   three parts.
8. **R2-L1 by revocation**: `can_see_thread_audit_row` keeps P1-T09's signature and body but is no longer
   executable by authenticated; only `can_read_audit_content(audit id)` calls it. If P1-T09 or the app needs a
   direct "may I see this audit row" call, `can_read_audit_content(id)` is that call.
9. **25 #14, #42, #43** (above): apply the patch, or choose the draft alternative.

## Left (not done in this task)

- Synced rows' local fields (ad_campaigns and the other synced tables): no guard yet.
- AM payment columns, and SOW `monthly_deliverables` by the AM.
- A task status transition RPC (with the task_events check); the guard still checks moves column-wise.
- Approval RPCs for setup, access, requisitions, budgets and connecting accounts.
- R2-L4 alert rule param keys; R2-L5 delegation to approvers; delegation reads no longer following
  manager_id.
- The general write-helper L-1 oracles beyond can_write_task (R2-L6 fixed there only).
- `role_profiles.home_page` (spec @admin, but the policy excludes the Portal Admin): needs a decision.
- `content_items.qc_passed_at` is not stamped by the database.
- Residual: `guard_people` fires on UPDATE OF role, department_id, unit_id, manager_id, work_email, so a
  change of `employment_status` alone does not re-check the manager rule.
- Mutants: only five were run (below); no full mutant sweep of every rule in the column table.

## Round 2 (after the coordinator's commit 22b301e)

- **Merge (staged, not committed).** `git merge --no-commit --no-ff p1-foundation` at **b4b0886** (0a5843c,
  P1-T09 merged with p1-t09r2 843abff and P1-T18, plus one LOG.md line "P1-T04q started"). Automatic merge, no
  conflicts. I first merged 98e274d + p1-t09r2 350500c (octopus). When the coordinator said P1-T09 was merged,
  I aborted that and merged p1-foundation alone. 0a5843c's tree differs from that octopus result only in
  BUILD_PLAN.md, LOG.md and P1-T09-qa.md, so the code tested below is byte-identical. My post-merge edits
  were moved over by `git diff <clean merge index> <saved index> -- supabase web | git apply --index`. The
  final index equals the saved one except for those three foundation doc files. database.ts was regenerated
  after the reset, not hand-merged.
- **05d against 07c.** 07c (20261223150000) sets 02c's predicate AND the remark clause calling
  `can_see_thread_audit_row` on five tables. 05d (20261223160000) sorts after it and keeps both parts: 02c's
  predicate verbatim, and the remark check inside `can_read_audit_content(id)`, for the same five tables plus
  reviews. 07c does not change `can_see_thread_audit_row`, so 05d's revoke and call stand. 05d's header now
  says later policies must go through `can_read_audit_content` (decision 2).
- **10_security_r2 #9** now pins 05d's stored policy text.
- **P1-T18 imports.** 18_imports (20261223100000) creates imports only through `import_start` and adds its own
  `imports_bookkeeping` guard. My `guard_imports` refused cancelling a *failed* import, which 18 allows; it is
  aligned (cancel from validating, ready or failed). 27's imports test now expects every direct insert refused
  and inserts its fixture as postgres. My column rules do not touch people_costs.
- **L-5 (alert owners re-pointing an alert's record):** owned by P1-T13. I planned no guard for it. My alerts
  rule (`only *` state, acknowledged_by, acknowledged_at, ack_note, snoozed_until, resolution_note) already
  leaves record_type and record_id to the engine. P1-T13 may keep or replace that rule.

- **90_perf (P1-T04p's test, edited here; tests are in my write scope).** Two changes:
  1. Its fixture filed 1,000 hidden brands with the Founder as `account_manager_id` (NOT NULL). 05c's identity
     rule (every caller: account_manager_id names only an Account Manager, P1-T03 H1) refuses that. The fixture
     now first files one fictional second Account Manager (`9a0a0000-...0001`, `t90.am2@kigantoglobal.test`,
     manager a05, as a08) and names it AM of the hidden brands. They stay hidden from the seed AM a08, which is
     the point of the fixture.
  2. #14 (T90 tasks per user): am 4 -> 6. Since round 1's seed change, a08 is AM of all six seed brands (b5
     and b6 moved to a08), so it sees the six T90 tasks on seed brands (T90-1, 2, 4, 5, 6, 7). Every other
     count is unchanged.

## Gates and evidence (real output)

**State at hand-back: the merge of p1-foundation b4b0886 (contains 0a5843c) is staged, NOT committed**
(`MERGE_HEAD` = b4b0886ca6e1; HEAD is still 22b301e). Every post-merge edit is staged too: the P1-T09 test
edits, the 25 patch, the 05c/27 P1-T18 alignment, 90_perf and the regenerated database.ts. Only this report is
unstaged. Lock periods A and B ran on the octopus merge (98e274d + 350500c), whose code tree is identical to
this one (see Round 2).

### Shared DB, post-merge (process change: affected and pinning files only, never the full suite)

Lock period A, 12:51:47Z-12:53:18Z: `supabase db reset` from this worktree (exit 0, 05c and 05d applied), then
19 files: `rls/01_grants, 02_policy_shape, 03_policy_shape_t04, 10_org .. 19 (all rls/1*), 20 .. 23,
schema/00_spec_columns, seed/seed_shape`.
```
reset exit 0 05c lines 1 end 12:52:33Z
All tests successful.
Files=19, Tests=3275, 38 wallclock secs
Result: PASS
```
Lock period B, 12:56:49Z-12:59:13Z: reset again (exit 0), then 23 files: `rls/24 .. 28, rls/90_perf,
rls/qa_p1t04p_probes, threads/01 .. 11, search/search_rpc, triggers/* (audit, audit_hardening,
qa_p1t05_probes), imports/imports`.
```
psql:.../supabase/tests/rls/90_perf.test.sql:215: ERROR:  brands.account_manager_id: names only an Account Manager (docs/04 §1)
.../rls/90_perf.test.sql (Wstat: 768 (exited 3) Tests: 4 Failed: 0)
  Parse errors: Bad plan.  You planned 19 tests but ran 4.
Files=23, Tests=1082, 80 wallclock secs
Result: FAIL
```
Only 90_perf failed (its fixture, see Round 2). The other 22 files passed, including 25 (patched), 26, 27
(with the P1-T18 imports edit), 28, all of threads/*, search_rpc, imports and the three trigger files.

90_perf re-runs, after the merge was redone at b4b0886 (each one a lock period with `supabase db reset` from this
worktree first, then 90_perf alone):
```
13:22:08Z-13:25:01Z  fixture with no AM: ERROR null value in column "account_manager_id" (NOT NULL); Tests: 4, FAIL
13:27:50Z-13:33:46Z  fixture with the second AM: Tests: 19, Failed test 14
                     have: ... am=6 ...   want: ... am=4 ...   (the seed change, see Round 2)
13:48:59Z-13:54:27Z  reset exit 0; All tests successful. Files=1, Tests=19, 201 wallclock secs; Result: PASS
                     gen types exit 0; IDENTICAL to web/src/types/database.ts
```
So all 42 affected and pinning files pass on the shared DB: 19 in A, 22 in B, and 90_perf in the last run.

### Types

`supabase gen types typescript --local` after the post-merge reset (exit 0) is written to
`web/src/types/database.ts` unchanged (5463 lines; regenerated, not hand-merged). Compared with the
auto-merged file, the only change is the new functions: approve_contract, approve_proposal,
can_read_audit_content, can_write_task_columns, edit_top_person, handoff_side, is_setup_approver,
set_person_role (and the rest of 05c's RPCs).

### Web (scratch copy of the merged index, `pnpm install --offline --frozen-lockfile` exit 0)
```
pnpm typecheck     exit 0   (next typegen && tsc --noEmit)
pnpm lint          exit 0   (eslint)
pnpm format:check  exit 0   All matched files use Prettier code style!
pnpm test          Test Files 1 failed | 41 passed (42), Tests 698 passed (698)
```
The one failed file is a scratch artefact: `theme-contrast.test.ts` reads `docs/09-ui-ux-spec.md`, which the
copy lacked (ENOENT). After copying docs/ from the index: `Test Files 1 passed (1), Tests 6 passed (6)`. Total
42 files, 704 tests pass.

### Spec

`python spec/spec.py` after the merge: `ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 28
notification kinds, 41 import templates, 2477 schema tests`. It leaves no diff; the spec files show only the
staged merge changes.

### Scratch (before the final merge; merged tree in a private container, now removed)
```
27_column_guards: 103/103   28_column_guards: 31/31   threads/10_security_r2: 31/31   threads/01_shape: 27/27
threads/02_visibility: 26/26   rls/01_grants: 30/30   02_policy_shape: 16/16   03_policy_shape_t04: 42/42
10_org: 98/98   11_clients: 31/31   13_sales: 60/60   15_work: 78/78   25 (patched): 159/159
```
Mutants (scratch, merged tree), all killed:
```
A grant can_see_thread_audit_row to authenticated   -> 27 #98 fails
B drop the role part from can_read_audit_content    -> 27 #99 fails
C disable guard_people_self                         -> 27 #73, #74, #75 fail
D disable guard_columns on brands                   -> 27 #45, #46, #47 fail
E disable guard_daily_updates                       -> 28 #3, #4, #5, #6 fail
```
No scratch container is running (`docker rm -f p1t04b-new` done). Not run locally, by the process change:
the full `supabase test db` and e2e (CI at merge).

### `git status --short` (non-staged lines; everything else is the staged merge)
```
 M orchestration/reports/P1-T04b-build.md
```
Staged edits by this task on top of the clean merge (10 files): 05c (P1-T18 alignment, 3 lines), 05d (the
header line, decision 2), 27 (imports), rls/03_policy_shape_t04 (#19 exception), 25 (approved patch), 90_perf
(fixture), threads/01_shape, 02_visibility, 10_security_r2, and web/src/types/database.ts (regenerated).

## Round 3 (column write guards: QA D-1..D-4, O-1..O-6; security L-1..L-5, I-1..I-4; P1-T14 H-1, M-1, M-3)

**State at hand-back: nothing committed.** HEAD 8051701. `git merge --no-commit p1-foundation` was run at
the start, when p1-foundation was **efd1e2f** (it contains a13272a, P1-T10). The merge was automatic, with no
supabase changes, and only docs/web/P1-T10 files are staged. My round 3 edits are unstaged. p1-foundation has
since moved to a47288e (P1-T06g Google sign-in: config.jsonc, an auth test, the login button, reports; no
migrations). I did not re-merge, because a merge is already in progress. CI on the PR will see it.

### What changed (05c and 05d edited in place, PR #11 not merged; versions kept)

`supabase/migrations/20261223120000_05c_column_guards.sql`
- **Tasks (QA D-2, O-4; security L-3; P1-T14 H-1, M-1, M-3).** `guard_tasks` INSERT: every signed-in insert
  is `draft` or `assigned` (42501 otherwise). `source` must be `manual` and `source_ref` null (jobs and
  definer RPCs file the others). `acknowledged_at`, `started_at`, `submitted_at`, `reviewed_at`,
  `approved_at`, `closed_at` and `first_pass` are nulled. UPDATE: `key`, `source` and `source_ref` are frozen.
  A hand change of `acknowledged_at`, `started_at` or `submitted_at` is refused, with or without the move,
  and the three are out of the assignee's column list. The guard stamps them on the move, using F2's rules:
  acknowledged on the first move to acknowledged, in_progress on the first start, submitted on every
  submission.
- **Proposals (QA D-1, security M-1, QA O-5).** New `guard_proposals`:
  - Insert never `approved`, `sent` or `accepted`.
  - No update moves a proposal to `approved`. Only `approve_proposal()` does, and it now also sets `approver_id = me`.
  - `sent` and `accepted` are refused while `approved_at` is null.
  - A change of `value`, `monthly_value` or `term_months` after approval clears `approved_at` and `approver_id`
    and moves the status to **`revised`**. That is the spec's state for a reworked proposal, and
    `approve_proposal` accepts it. Moving an approved proposal back to drafting, in_review or revised clears
    the approval the same way.
- **Contracts (security L-1, QA O-3).** New `guard_contracts`:
  - A pricing change (pricing_model, monthly_fee, one_time_fee, term_months, performance_terms) clears
    `approved_by`.
  - `active` is refused while `approved_by` is null.
  - Insert is only `draft` or `cancelled`.
  - Callers other than Finance file `gst_rate` 18 and `payment_terms_days` 7. These are the spec defaults,
    and 29 pins the column defaults.
  - Column table: `roles finance gst_rate,payment_terms_days`, so the BH and Head of Sales are now refused
    (O-3).
- **Decisions (security L-2, QA O-1, O-2).** `decisions_insert` now also requires `status = 'open'` unless
  the caller is the Founder or BH. New `guard_decisions`: `decider_id` must name a Founder or BH person, on
  insert and on change. `decided_at` is stamped on the move to decided and cleared on a move away. Column
  table: `system decided_at`.
- **Daily updates (security L-4).** `work_date` is frozen once submitted. An update is not *submitted* for
  a day after today (IST, `work.time_zone()`), whether by insert or update. A draft may still be started
  ahead, which keeps 28 DU3.
- **People (security L-5, I-4, QA O-1).**
  - `guard_people` stamps `role_changed_at` on a role or department change and refuses any other write to it.
  - `first_sign_in_at`, `welcome_sent_at` and `setup_completed_at` are refused on signed-in insert and update
    (definer RPCs and auth hooks write them).
  - The trigger is re-created (`create or replace trigger`) to fire also on `employment_status` and the four
    system columns.
  - `set_person_role` re-checks the manager rule (an active person below the top needs a manager). It also
    refuses to change the role of a department's Team Lead (`lead_person_id`) or a unit head
    (`head_person_id`) until the post is handed on.
- **Other system columns (QA O-1).**
  - `brands.health_updated_at` is stamped by the new `guard_stamp_health` on a health or reason change.
    `brands.next_review_on` is @sys, so it is refused for everyone, the AM included.
  - `candidates.stage_at` is stamped by `guard_stamp_stage`.
  - `content_items.qc_passed_at` is stamped by `guard_content_items` when `qc_passed_by` is set, and cleared
    when it is cleared.
  - `setup_requests.joiner_setup_id` is a system column.
  - Tasks `source` and `source_ref`: see above.
  - Every stamping guard is named to sort after `guard_columns` (I renamed guard_brand_health and
    guard_candidates, which sorted before it).
- **Content inserts (security I-3).** Anyone but a TL files content with themselves as `owner_id`, no
  `designer_id` or `qc_passed_by` (`unset team_lead designer_id,qc_passed_by`), and `publish_correct` not
  false.
- **"Left" list delivered (QA D-4).**
  - invoices: the AM writes only brand_id, contract_id, kind, period_month, status and sent_on;
    `external_id` is system.
  - payments: a new `writers` kind (`writers finance *`) means only Finance inserts or updates.
  - monthly_deliverables: brand_id, sow_item_id, month and planned_qty are system; the TL writes
    delivered_qty and note.
  - role_profiles: the Portal Admin writes `home_page` only, `role_profiles_update` now admits portal_admin,
    and `role` is frozen.
  - Synced tables: ad_accounts (last_synced_at and last_error system; name, currency and connection_status
    frozen), ad_campaigns (only planned_launch_on and priority), ad_creatives (only studio_item_id),
    social_accounts, seo_keywords, competitor_snapshots, `meeting_participants.response`, and meetings
    `gcal_event_id` and `meet_url`.
  - The residual guard_people gap (employment_status) is fixed above.
- **QA D-3:** the alerts row and its `guard_columns` trigger are dropped. P1-T13 owns the alert columns.
  On p1-foundation, alert `owner_id` and the ack columns stay unguarded until P1-T13 merges, so the
  coordinator should keep that order in mind.

`supabase/migrations/20261223160000_05d_audit_policy.sql`
- **I-2:** `can_read_audit_content` checks the role (Founder or Portal Admin) before it reads the audit row.
- **I-1:** for attachments, an image with `record_type = 'thread'` is now checked with
  `can_see_thread(uuid)` (regex-validated). Before, it was skipped. A mixed row (hidden remark in one image,
  readable brand in the other) is therefore unreadable.

### Tests

- **New `supabase/tests/rls/29_column_guards.test.sql` (59):** the rules above, each beside its legitimate
  flow, as the 14 seeded users. This covers the 05d I-1 planted mixed attachment row (planted with
  `session_replication_role = replica`, because audit_log refuses direct inserts) and the I-2 order.
- **27:** the section-0 pins were regenerated from kdb (trigger list and column table, now 50 and 50 rows).
  The column-existence check skips `*`. The definer/search_path check lists the six new guards.
  - submit control: no longer sends submitted_at.
  - N1TL: now files `assigned` and expects reviewed_at null.
  - brands health_updated_at matrix: now refused for the writers.
  - **gst_rate pin changed (O-3): BH and HoS now 42501, Finance 1.**
  - alerts L-5 assertion: replaced by "no alerts guard_columns trigger and no alerts rule".
- **28:** DU3 is now filed for IST tomorrow, which avoids a UTC-date flake. DU4 "submitting tomorrow's
  update today" now expects `42501 null null`.
- **Files that pinned changed behaviour, updated this round:**
  - 02_policy_shape #14: the guard trigger list.
  - 12_catalogue #21: contracts payment_terms_days, BH and HoS now 42501.
  - 12_catalogue #30 and #31: monthly_deliverables, AM 42501.
  - 14_billing #6: AM marking an invoice paid, now 42501.
  - 14_billing #9: AM editing a payment, now 42501.
  - 16_agency #18: ad_creatives update now on studio_item_id, since status is synced.
  - 21_people #48: role_profiles, the Portal Admin now 1.
  - 22_collab #32: reverted to `1 1 42501 ...` (the top only), because the alerts rule is gone.
- **QA probe file (O-6):** the `todo` markers for D-1 and D-2 are removed and both now pass. I **dropped the
  D-3 assertion**, because it moves to P1-T13 (plan 37 -> 36). Section 3's comment says so. I re-pinned the
  matrices that round 3 changes on purpose from kdb output:
  - brands: health_updated_at and next_review_on G for Founder, BH and HoS.
  - contracts: gst_rate and payment_terms_days G for BH and HoS.
  - setup_requests: HR's joiner_setup_id G.
  - candidates: stage_at G.
  - meetings: AM meet_url and gcal_event_id G.
  - decisions: decider_id and decided_at G.
  - content_items: qc_passed_at G.
  - Mixed statements: the alert owner's 8th statement now passes here (the alert column guard is P1-T13's).
- I did **not** take p1-t14's edits to `rls/15_work.test.sql` #44/#45.

### Deferred (owners)

- Task transition RPC: **P1-T14 round 2** (`task_move` exists there). guard_tasks still checks moves
  column-wise.
- Approval RPCs for setup, access, requisitions, budgets and connecting accounts: **P1-T17, P1-T20** and the
  phase tasks that own those tables.
- R2-L4 alert rule param keys: **P1-T13** (done there).
- R2-L5 delegation to approvers: **P1-T17**.
- The general write-helper L-1 oracles beyond can_write_task: **P1-T07**.

### For P1-T14 (seen in the composed run below)

- `work_tasks.test.sql` #25 sends `submitted_at` with the submit move and expects success. Round 3 refuses
  a hand-typed `submitted_at` even with the move (QA D-2: never typeable). The test should not send it.
  #26, #30 and #40 fail as a consequence.
- `qa_p1t14_probes` #15/#16 (a task filed blocked or cancelled needs its reason) now get 42501, because no
  task is filed blocked or cancelled at all (O-4/H-1). #24 is the same: its fixture files a task submitted.
  #35 (an AM hands on a task it files for itself and started) is refused by the round-1 rule N-3, which
  says the assignee side never reassigns. The file's 27 errors are `schema "alerts" does not exist`,
  because P1-T13's engine is not on this branch.
- P1-T14's own `rls/15_work` #4/#10/#24 differ by the AM's reach (b5 and b6 moved to a08 in P1-T04b
  round 1's seed). Whichever branch merges second reconciles that file.
- P1-T14's reviews policy change makes my 15_work #44/#45 and 25 #93 fail on the composed DB. The new F1
  note rule makes 25 #122/#123 fail. Those are P1-T14's changes, and p1-t14 updates 15 and 25 itself.

### Gates and evidence (real output; all database results from **kdb**, container kdb-t04b)

`kdb up` (first build this round; rebuilt fresh for `all` below):
```
kdb kdb-t04b ready: 33 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t04b
```

Brief's gate list (rls/* except 90_perf, threads/*, search, triggers/audit*, imports, schema/00_spec_columns,
qa_p1t04b_probes), first pass:
```
ok imports/imports.test.sql plan=89 ok=89 not_ok=0 errors=0
ok rls/00_rls_guard.test.sql plan=2 ok=2 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
FAIL rls/02_policy_shape.test.sql plan=16 ok=15 not_ok=1 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/10_org.test.sql plan=98 ok=98 not_ok=0 errors=0
ok rls/11_clients.test.sql plan=31 ok=31 not_ok=0 errors=0
FAIL rls/12_catalogue.test.sql plan=54 ok=51 not_ok=3 errors=0
ok rls/13_sales.test.sql plan=60 ok=60 not_ok=0 errors=0
FAIL rls/14_billing.test.sql plan=15 ok=13 not_ok=2 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
FAIL rls/16_agency.test.sql plan=78 ok=77 not_ok=1 errors=0
ok rls/17_studio.test.sql plan=13 ok=13 not_ok=0 errors=0
ok rls/18_tech.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/19_insight.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/20_management.test.sql plan=30 ok=30 not_ok=0 errors=0
FAIL rls/21_people.test.sql plan=83 ok=82 not_ok=1 errors=0
FAIL rls/22_collab.test.sql plan=52 ok=51 not_ok=1 errors=0
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=114 ok=114 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
ok rls/26_security_r3.test.sql plan=38 ok=38 not_ok=0 errors=0
ok rls/27_column_guards.test.sql plan=103 ok=103 not_ok=0 errors=0
ok rls/28_column_guards.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/29_column_guards.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
ok rls/qa_p1t04p_probes.test.sql plan=14 ok=14 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
ok search/search_rpc.test.sql plan=103 ok=103 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/03_policies.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/05_status.test.sql plan=29 ok=29 not_ok=0 errors=0
ok threads/06_attachments_realtime.test.sql plan=20 ok=20 not_ok=0 errors=0
ok threads/07_badges.test.sql plan=14 ok=14 not_ok=0 errors=0
ok threads/08_claims.test.sql plan=15 ok=15 not_ok=0 errors=0
ok threads/09_sessions.test.sql plan=9 ok=9 not_ok=0 errors=0
ok threads/10_security_r2.test.sql plan=31 ok=31 not_ok=0 errors=0
ok threads/11_qa_r2.test.sql plan=15 ok=15 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
kdb summary: files=42 tests=4394 failed_files=6
```
The six failing files were pins of behaviour changed on purpose (listed under Tests). After updating them:
```
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/12_catalogue.test.sql plan=54 ok=54 not_ok=0 errors=0
ok rls/14_billing.test.sql plan=15 ok=15 not_ok=0 errors=0
ok rls/16_agency.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/21_people.test.sql plan=83 ok=83 not_ok=0 errors=0
ok rls/22_collab.test.sql plan=52 ok=52 not_ok=0 errors=0
kdb summary: files=6 tests=298 failed_files=0
```

Mutants (each applied with `create or replace` on kdb, run against 29 and the QA probes, then restored. 29
passes 59/59 after the last restore):
```
== M1_proposal_approved_by_hand
FAIL rls/29_column_guards.test.sql plan=59 ok=58 not_ok=1 errors=0
not ok 10 - D-1, M-1: no writer sets status approved by hand (only approve_proposal)
FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=35 not_ok=1 errors=0
not ok 34 - QA D-1: a proposal reaches status approved only through approve_proposal()
== M2_proposal_reprice_keeps_approval
FAIL rls/29_column_guards.test.sql plan=59 ok=56 not_ok=3 errors=0
not ok 15 - M-1: the AM re-prices the approved proposal: the approval is cleared and the proposal is revised
not ok 16 - M-1: so the re-priced proposal is not sent until approved again
not ok 17 - D-1: moving an approved proposal back to drafting clears its approval
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
== M3_task_times_typeable
FAIL rls/29_column_guards.test.sql plan=59 ok=57 not_ok=2 errors=0
not ok 5 - D-2: nobody types submitted_at (K1's writers: BH, DMH, TL, the assignee)
not ok 6 - D-2: not with the move either, and not acknowledged_at or started_at (the assignee and the TL)
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
== M4_task_insert_any_status
FAIL rls/29_column_guards.test.sql plan=59 ok=57 not_ok=2 errors=0
not ok 1 - O-4, L-3: the TL files the Employee's task only as draft or assigned (no task is filed approved, closed or submitted)
not ok 2 - O-4: nor does the Business Head (P1-T14 H-1: no task starts submitted, so none is handed on and self-approved)
FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=34 not_ok=2 errors=0
not ok 28 - QA N-1: the Employee files its own task only as draft or assigned
not ok 29 - QA N-1: the TL files its own task only as draft or assigned
== M5_contract_reprice_keeps_approval
FAIL rls/29_column_guards.test.sql plan=59 ok=57 not_ok=2 errors=0
not ok 23 - L-1: the draft contract re-priced: approved_by is cleared
not ok 24 - L-1: an active contract is not re-priced without a new approval; its other fields change
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
== M6_writers_kind_off
FAIL rls/29_column_guards.test.sql plan=59 ok=58 not_ok=1 errors=0
not ok 51 - D-4: payments are Finance's (spec @finance): the AM neither records nor edits one
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
== M7_daily_update_day_movable
FAIL rls/29_column_guards.test.sql plan=59 ok=58 not_ok=1 errors=0
not ok 32 - L-4: a submitted update keeps its day (no move onto a missed day); its text still changes
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
== M8_decider_any_person
FAIL rls/29_column_guards.test.sql plan=59 ok=57 not_ok=2 errors=0
not ok 28 - L-2: the decider is the Founder or the Business Head (the DMH named: refused for everyone, the DMH itself included)
not ok 29 - L-2: nor re-pointed at someone else afterwards
FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=35 not_ok=1 errors=0
not ok 11 - QA column matrix decisions: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D co
(M6: the first apply printed a non-zero exit, so I re-applied it by hand (CREATE FUNCTION) and re-ran:
 FAIL rls/29_column_guards.test.sql plan=59 ok=58 not_ok=1; not ok 51 - D-4: payments are Finance's. Restored: ok rls/29_column_guards.test.sql plan=59 ok=59.)
M3 is not caught by the QA probes but is by 29 #5/#6. M2, M5, M6 and M7 are caught by 29 only.
```

Composed run with P1-T14 (`20261223170000_06_triggers_work.sql`, byte-identical to the p1-t14 worktree's,
applied on top on kdb; throwaway, the container was rebuilt afterwards). The throwaway probe (scratch
`composed.test.sql`, 9 tests):
1. work_tasks_flow is present and sorts after guard_tasks.
2. A task filed submitted is refused, and one filed assigned passes (key from next_task_key).
3. task_move runs acknowledged, in_progress, submitted, and the three times are stamped.
4. Hand edits of the times and the key are refused.
5. The reviewer approves through task_move, and approved_at, first_pass and reviewed_at are stamped.
6. task_events records four status moves.
```
ok composed.test.sql plan=9 ok=9 not_ok=0 errors=0
kdb summary: files=1 tests=9 failed_files=0
-- p1-t04b tests on the composed DB
FAIL rls/15_work.test.sql plan=78 ok=76 not_ok=2 errors=0
not ok 44 - reviews insert (task 1): reviewer roles who read the task (the OH reviews but cannot read task 1)
not ok 45 - reviews update: the reviewer only
FAIL rls/25_workflow_integrity.test.sql plan=159 ok=155 not_ok=4 errors=0
not ok 93 - M-1 control: and records its review of T4
not ok 122 - L-3 flow: the reviewer (TL) requests changes on T11
not ok 123 - L-3: the first review decision writes reviewed_at (the database's time, not the one sent)
ok rls/27_column_guards.test.sql plan=103 ok=103 not_ok=0 errors=0
ok rls/28_column_guards.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/29_column_guards.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
kdb summary: files=6 tests=466 failed_files=2
-- p1-t14 tests (read from its worktree) on the composed DB
FAIL triggers/work_tasks.test.sql plan=77 ok=73 not_ok=4 errors=0
not ok 25 - F8: the Employee submits with the evidence link (a direct update works too, a submitted_at sent with it included)
not ok 26 - F2: submitted_at is the database's time, not the one sent
not ok 30 - reviews: round 1, changes requested, by the Team Lead, with the note and the submission time
not ok 40 - history: every status move, in order
FAIL triggers/qa_p1t14_probes.test.sql plan=74 ok=48 not_ok=9 errors=27
not ok 10 - reasons: the reason cannot be cleared while the task stays blocked # TODO D6: the reasons are checked only on the move
not ok 15 - reasons: a task filed straight into blocked needs its reason
not ok 16 - reasons: a task filed straight into cancelled needs its reason
FAIL rls/15_work.test.sql plan=78 ok=73 not_ok=5 errors=0
not ok 4 - tasks: reads of the 40 seeded tasks (counted in the comment above)
not ok 10 - R2: moving P1 to a brand the writer does not reach (b5): only the Business Head
not ok 24 - round 2: no AM powers on b6 for the DMH (account_manager_id, but not an AM): only the Business Head
kdb summary: files=3 tests=212 failed_files=3
```

Full suite on a fresh `up` of the final tree (the coordinator's new rule, 90_perf included):
`bash $K up t04b <worktree>` then `bash $K all t04b <worktree>`. My wrapper's `timeout 1500` cut `all` off after 35 of
the 52 files, so it printed no summary line. I ran the 17 files it had not reached with `bash $K test` on the same fresh DB.
Every file passes except the known stand-in gap **auth/session_check #10** ("sign-out: the session's refresh tokens went with it", have 1).

```
kdb kdb-t04b ready: 33 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t04b
ok auth/auth_hook.test.sql plan=172 ok=172 not_ok=0 errors=0
ok auth/ban_check.test.sql plan=29 ok=29 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
ok helpers/00_search_path.test.sql plan=9 ok=9 not_ok=0 errors=0
ok helpers/01_identity.test.sql plan=45 ok=45 not_ok=0 errors=0
ok helpers/02_working_time.test.sql plan=39 ok=39 not_ok=0 errors=0
ok helpers/qa_p1t02_probes.test.sql plan=46 ok=46 not_ok=0 errors=0
ok imports/imports.test.sql plan=89 ok=89 not_ok=0 errors=0
ok rls/00_rls_guard.test.sql plan=2 ok=2 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/10_org.test.sql plan=98 ok=98 not_ok=0 errors=0
ok rls/11_clients.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/12_catalogue.test.sql plan=54 ok=54 not_ok=0 errors=0
ok rls/13_sales.test.sql plan=60 ok=60 not_ok=0 errors=0
ok rls/14_billing.test.sql plan=15 ok=15 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/16_agency.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/17_studio.test.sql plan=13 ok=13 not_ok=0 errors=0
ok rls/18_tech.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/19_insight.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/20_management.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/21_people.test.sql plan=83 ok=83 not_ok=0 errors=0
ok rls/22_collab.test.sql plan=52 ok=52 not_ok=0 errors=0
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=114 ok=114 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
ok rls/26_security_r3.test.sql plan=38 ok=38 not_ok=0 errors=0
ok rls/27_column_guards.test.sql plan=103 ok=103 not_ok=0 errors=0
ok rls/28_column_guards.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/29_column_guards.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/90_perf.test.sql plan=19 ok=19 not_ok=0 errors=0
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
ok rls/qa_p1t04p_probes.test.sql plan=14 ok=14 not_ok=0 errors=0
(part 1 total, counted from the lines above: files=35 tests=1819 failed_files=1, auth/session_check #10 only)

ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
ok search/search_rpc.test.sql plan=103 ok=103 not_ok=0 errors=0
ok seed/seed_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/03_policies.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/05_status.test.sql plan=29 ok=29 not_ok=0 errors=0
ok threads/06_attachments_realtime.test.sql plan=20 ok=20 not_ok=0 errors=0
ok threads/07_badges.test.sql plan=14 ok=14 not_ok=0 errors=0
ok threads/08_claims.test.sql plan=15 ok=15 not_ok=0 errors=0
ok threads/09_sessions.test.sql plan=9 ok=9 not_ok=0 errors=0
ok threads/10_security_r2.test.sql plan=31 ok=31 not_ok=0 errors=0
ok threads/11_qa_r2.test.sql plan=15 ok=15 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
kdb summary: files=17 tests=3031 failed_files=0

Combined: 52 files, 4850 tests, the only failure auth/session_check #10.
```

Types (shared lock, `supabase db reset` from this worktree, then `supabase gen types typescript --local`):
```
took lock 16:27:43Z
reset exit 0
Applying migration 20261223160000_05d_audit_policy.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-t04b.
gen exit 0
released 16:34:57Z
$ git status --short -- web/src/types/database.ts   (empty: regenerated file identical; round 3 changes no table, column or RPC signature)
```

Web typecheck (`pnpm -C web typecheck`):
```
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
[exited with code 0]
```

Spec (`python spec/spec.py`, then `git status`: no change outside my edits):
```
ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2477 schema tests
```

`git status --short` (unstaged lines; the rest is the staged foundation merge):
```
 M supabase/migrations/20261223120000_05c_column_guards.sql
 M supabase/migrations/20261223160000_05d_audit_policy.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/12_catalogue.test.sql
 M supabase/tests/rls/14_billing.test.sql
 M supabase/tests/rls/16_agency.test.sql
 M supabase/tests/rls/21_people.test.sql
 M supabase/tests/rls/22_collab.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/28_column_guards.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
?? supabase/tests/rls/29_column_guards.test.sql
 M orchestration/reports/P1-T04b-build.md  (this section)
```

## Coordinator decision after QA round 2

- **D-5** (delegation reads no longer following manager_id): deferred to **P1-T17** (access requests, grants and delegations), recorded in its BUILD_PLAN row and LOG.md. No code change in P1-T04b.
- **O-10** (active needs approved_by for every contract, docs/02 F4 needs it only below the billing rule): the stricter rule stays for now; P2-T03 aligns it with F4.
- O-7 to O-13 routed: file_url and proposal_approval_waiting routing to P2-T03; invoice paid without paid_on and Finance typing sent_by/source to P2-T06; ad_campaigns.priority and seo_keywords.current_position spec mismatches to P1-T07; O-11 department lead demotion to P1-T20.
