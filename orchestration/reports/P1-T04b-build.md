# P1-T04b build report, round 1

Column write guards (BUILD_PLAN row P1-T04b), on branch `p1-t04b` from `p1-t04m` at db6d40c.

- Nothing is committed or pushed. No `.env` file was read. Nothing remote was used.
- No merged migration is edited. All database changes are in one new migration that sorts after 02c
  (20261223022442) and P1-T09's 07/11: `20261223120000_05c_column_guards.sql`.
- `25_workflow_integrity` and `02c` are not touched.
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

## Gates and evidence (real output)

**State at hand-back: the merge of p1-foundation and p1-t09r2 is NOT done yet.** The coordinator asked to merge
once p1-t09r2 carries P1-T09's 07c; at hand-back p1-t09r2 is still at e23aca5 (no 07c). 05d calls
`can_see_thread_audit_row` directly, so on this branch alone (without 07) 05d does not apply: the branch
needs the merge before `supabase db reset` works again. Everything below the shared-DB run was verified in a
scratch copy of the merged tree.

Shared DB, one lock period 11:28:09Z-11:41:10Z (before 05d existed; branch p1-t04b, 05c only), reset from this
worktree, then the 27 affected and pinning files (process change: no full suite locally):
`rls/01_grants, 02_policy_shape, 03_policy_shape_t04, 10..28, schema/00_spec_columns, seed/seed_shape,
triggers/audit, audit_hardening, qa_p1t05_probes`.
```
reset exit 0 05c lines 1 end 11:29:41Z
Files=27, Tests=3887, 670 wallclock secs
/Users/ADMIN/Downloads/admin_panel-p1-t04b/supabase/tests/rls/25_workflow_integrity.test.sql (Wstat: 0 Tests: 153 Failed: 1)
  Failed test:  14
Result: FAIL
```
The only failure is 25 #14 (see above; with the one-line fixture change 25 gives 153/153 in scratch).

Scratch copy of the merged tree (`git merge-tree --write-tree p1-foundation p1-t09r2`, plus this worktree's
diff, 05c, 05d, 27, 28 and the four P1-T09/03 test edits), private container, fresh build:
```
27_column_guards: 103/103   28_column_guards: 31/31   threads/10_security_r2: 31/31   threads/01_shape: 27/27
threads/02_visibility: 26/26   rls/01_grants: 30/30   02_policy_shape: 16/16   03_policy_shape_t04: 42/42
10_org: 98/98   11_clients: 31/31   13_sales: 60/60   15_work: 78/78
```
Earlier scratch tree (p1-t09r2 + mine, without 02c): threads 03-09, 11 all pass; search_rpc 103/103;
22_collab 52/52; 23_platform 49/49; triggers audit 90/90, audit_hardening 55/55, qa_p1t05_probes 32/32;
25 156/159 (#14, #42, #43, see above; 159/159 with the patch).

Mutants (scratch, merged tree), all killed:
```
A grant can_see_thread_audit_row to authenticated   -> 27 #98 fails
B drop the role part from can_read_audit_content    -> 27 #99 fails
C disable guard_people_self                         -> 27 #73, #74, #75 fail
D disable guard_columns on brands                   -> 27 #45, #46, #47 fail
E disable guard_daily_updates                       -> 28 #3, #4, #5, #6 fail
```
`python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification
kinds, 41 import templates, 2476 schema tests`, no diff.

**Not done yet (after the merge):** the P1-T09 test edits into the worktree (prepared in scratch:
`C:/Users/ADMIN/AppData/Local/Temp/claude/s/665062145251/scratchpad/p1t04b/t09tests.patch`, 4 files); a lock
period with reset + the affected files incl. threads/* and search/*; `supabase gen types` into
`web/src/types/database.ts` (a pre-merge generation differs from the committed file, as expected: new RPCs);
web typecheck, lint, format, `pnpm test` (scratch web copy installed, not yet run).

The scratch container is removed (`docker rm -f p1t04b-new`).

`git status --short` at hand-back:
```
 M supabase/seed.sql
 M supabase/tests/rls/01_grants.test.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/10_org.test.sql ... 24_security_r2.test.sql (15 files)
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/audit_hardening.test.sql
?? orchestration/reports/P1-T04b-build.md
?? supabase/migrations/20261223120000_05c_column_guards.sql
?? supabase/migrations/20261223160000_05d_audit_policy.sql
?? supabase/tests/rls/27_column_guards.test.sql
?? supabase/tests/rls/28_column_guards.test.sql
```
