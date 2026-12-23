# P1-T04b security review

Reviewer: security-reviewer (read-only). Branch `p1-t04b`, head **b192f70**, worktree `admin_panel-p1-t04b`. I wrote only
this file. I changed no code and made no commit.

## Method

1. **Static review.**
   - Migrations `20261223120000_05c_column_guards.sql` (all of it) and `20261223160000_05d_audit_policy.sql`.
   - For context: 07c, 18_imports (`import_start`, `import_rows`), 05_audit and 05b, and the policies the guards sit
     behind (brands, contracts, proposals, decisions, departments, daily_updates, content_items, people).
   - Reports: the build report, the open items in P1-T04m-security (round 2 L-4 to L-6, N-1 to N-3), P1-T09-security
     (I-2, R2-L1, R2-I2) and P1-T05b-security L2.
2. **Writes that run as the owner.** I grepped every migration for `update` or `insert into` on the 14 guarded tables
   and on people, tasks, handoffs, daily_updates, the request tables, settings and opportunities. Only these run as
   the owner:
   - the four new RPCs;
   - `import_start` and `import_record` (imports bookkeeping);
   - the auth hook (it links `auth_user_id` and sets `first_sign_in_at`).

   `import_rows` is `security invoker`, so every imported row goes through RLS and the guards as the caller. No
   definer trigger writes a guarded table. No auto-updatable view is granted to authenticated without
   `security_invoker` (C8: none).
3. **Probes.** I used one private scratch container, `sec-t04b-scratch`:
   - image postgres:17.12.0.009, `--rm`, no published port, a random password that was never printed;
   - the P1-T09 stand-ins for the service schemas;
   - all 33 migrations of b192f70 plus the seeds (`migrations ok`, `seeds ok`).

   It is removed (`docker rm -f sec-t04b-scratch`; `docker ps` shows 0) and its password file is deleted. The shared
   DB was not used: its lock was held by another task.

   The scripts are `scratchpad/sec-t04b/probe.sql` and `probe2.sql`. Each runs in one transaction that is rolled
   back. Inside it, every probe is its own subtransaction, run as `authenticated` with that person's claims. The 14
   seed users are linked. The last line is `Z restored | postgres claims=`.
4. **Tests on the same container** (psql, TAP counted): `rls/27_column_guards` 1..103 ok 103;
   `rls/28_column_guards` 1..31 ok 31; `threads/10_security_r2` 1..31 ok 31.
5. **Secrets.** `git grep` for key and token patterns on the changed migrations, tests, seed and build report: no
   hits.

## Findings

| # | Rating | Summary |
|---|---|---|
| M-1 | Medium | Pricing approval goes around `approve_proposal` through `proposals.status`, and the approval is not tied to the price |
| L-1 | Low | Contract approval is not tied to the fee, and a contract goes active without it |
| L-2 | Low | Decisions: a raiser files a decision already `decided`, `cancelled` or `deferred`, and names itself decider |
| L-3 | Low | An approver files a task straight as `approved` or `closed`, and the database stamps it on time and first pass |
| L-4 | Low | Daily updates: `work_date` stays writable after submission, so a late update can carry `is_late = false` |
| L-5 | Low | `people.role_changed_at` (spec `@sys`) is written freely by HR and not stamped on HR's role changes |
| I-1 | Info | `can_read_audit_content` skips thread images of attachment rows and trusts the remark check, which reads only one image |
| I-2 | Info | `can_read_audit_content` reads the row before the role check |
| I-3 | Info | content_items: the Team Lead columns are free on insert |
| I-4 | Info | `set_person_role` runs as owner, so `guard_people`'s manager and post-holder checks do not apply to it |
| I-5 | Info | service_role still records events in any actor's name (by design) |

### M-1 Medium: pricing approval goes around `approve_proposal` through `proposals.status`

- **Accounts.** Whoever passes `can_edit_opportunity`: the AM, the Sales executive (owner), Sales Ops, the Head of
  Sales and the BH. The Sales executive and Sales Ops are not approvers. The AM is not either (the spec gives
  `approved_at` to `@founder/bh/sales_head`).
- **Evidence.**
  - **A7:** only the Founder, the BH and the Head of Sales may call `approve_proposal`. Everyone else gets 42501.
  - **A9:** `approved_at` written by hand gets 42501 for every writer (the `system` rule).
  - **A8:** `update proposals set status='approved'` gives
    `am=1 | bh=1 | hos=1 | sales=1 | sops=1`, each with `approved_at=NULL`.
  - **A10:** the AM files a new version straight as `approved` (`1 approved approved_at=NULL`) or as `sent`
    (`1 sent`).
  - **A11:** after the Head of Sales approves, the AM changes `value` and `monthly_value`:
    `1 approved approved_at kept=true`.
- **Why it matters.**
  - The task's own control is "only the Founder, the BH or the Head of Sales approves pricing". The pipeline, the
    `proposal_approval_waiting` alert (which reads `proposals.status proposals.approved_at`) and the UI read
    `status`.
  - So a seller can show a proposal as approved, or send it, without approval. They can also re-price a proposal
    after it was approved, and it still shows as approved.
  - Nothing leaks, so this is not High.
- **Fix.** In a proposals guard for signed-in callers:
  - refuse `status = 'approved'` on insert and on update (only `approve_proposal`, as owner, sets it);
  - refuse a move to `sent` while `approved_at` is null;
  - when `value`, `monthly_value` or `term_months` change after approval, clear `approved_at` and move the status
    back to `revised`.

### L-1 Low: contract approval is not tied to the fee, and a contract goes active without it

- **A1 to A4 hold.** Only the Founder and the BH approve. A direct write or an insert of `approved_by` gets 42501 for
  everyone, Finance included.
- **A5:** after approval, the Head of Sales changes `monthly_fee` (`1 approved_by kept=true`) and moves the contract
  to `active` (`1`).
- **A6:** the Head of Sales files a contract straight as `active` with `approved_by=NULL` (`1`).
- **Fix.** Clear `approved_by` when `pricing_model`, `monthly_fee`, `one_time_fee`, `term_months` or
  `performance_terms` change. If the product wants approval before signing, refuse `status` `active` or a
  `signed_on` while `approved_by` is null (decision for the architect).

### L-2 Low: decisions are filed already decided

- **D1:** a raiser files `status='decided'`: `am=1 decided | dmh=1 decided | hos=1 decided | oh=1 decided |
  tl=1 decided`.
- **D3:** a raiser files `cancelled`: `1`.
- **D4:** the DMH names itself `decider_id`: `1`.
- Only `decision` and `decided_at` are in the `unset` rule (D2 gives 42501). `status` is in `roles` only, which
  checks updates. So the raiser goes around "only the Founder or the BH decides" on insert. That bends "decisions
  waiting" on the top home pages.
- **Fix.**
  - In `decisions_insert`, a caller other than the Founder or the BH files only `status = 'open'`, for example
    `status = 'open' or my_role() in ('founder', 'business_head')`.
  - `decider_id` must name a Founder or BH row (or the person docs/04 gives the decision).

### L-3 Low: an approver files a task straight as `approved` or `closed`

- **G8b:** the TL files a task for the Employee as `closed`. The result is
  `closed approved_at=true closed_at=true first_pass=true`: the guard's INSERT branch stamps `approved_at` and
  `closed_at` at now() and sets `first_pass` true.
- N-1 closed this only for the assignee side (G9 shows the Employee gets 42501).
- Any task writer can therefore make tasks that count as closed on time and first pass. These are the inputs of
  TL-02 (the TL's own KPI) and EMP-01. It is the same KPI-integrity class as P1-T04m N-1 and N-2.
- **Fix.** In `guard_tasks` INSERT, every signed-in caller files only `draft` or `assigned`. Approved and closed are
  reached only by an update move, which already stamps them.

### L-4 Low: daily updates, `work_date` is not frozen

- **U1:** the Employee submits an update for `current_date+5`. The result is
  `submitted_at_is_now=true is_late=false`.
- **U2:** a submitted update (`is_late=false`):
  - its content is edited afterwards (`1`);
  - its `work_date` is then moved three days back:
    `2026-12-20 is_late=false submitted_at>work_date_cutoff=true`.
- The guard keeps `submitted_at` and `is_late` after submission, but not `work_date`. So an author can pre-submit
  future days, then fill them in, or move a submitted row onto a missed day, and never show as late. That bends the
  submitted-or-missing and late figures that HR and the line managers read.
- **Fix.** In `guard_daily_updates`, for signed-in callers:
  - freeze `work_date` after insert (or at least once submitted);
  - refuse a submission whose `work_date` is after today in `work.time_zone()`.

### L-5 Low: `people.role_changed_at` is free for HR

- **R15:** HR changes the Employee's role to talent directly. The result is `rca null`: the stamp is not set, while
  `set_person_role` does set it (R14 `rca=true`).
- HR also writes `role_changed_at='2020-01-01'`: `1`.
- The spec marks it `@sys` ("re-runs setup"), and the `setup_incomplete` alert reads it. So HR can start or silence
  that alert for a person.
- **Fix.** In `guard_people`, for every signed-in caller:
  - stamp `role_changed_at := now()` when role or department changes;
  - refuse other changes to it (add `role_changed_at` to `UPDATE OF`, or treat it as a `system` column in a people
    rule).

### Informational

- **I-1. Mixed attachment images.**
  - A planted attachments audit row has a `before` image on a thread and an `after` image on brand b1 (L4 odd_3).
    The Founder reads it (`true`).
  - P1-T09's check looks at `coalesce(after, before)` only, and 05d's loop skips every `record_type = 'thread'`
    image.
  - This cannot be reached today. `attachments_update` is `false`, and audit rows come only from the trigger. But if
    a job ever moves an attachment off a remark, the hidden remark's file name would show.
  - Fix: in `can_read_audit_content`, run the remark check on each thread image instead of skipping it.
- **I-2. Timing.** The function selects the audit row before the role check. The difference is about 1.5 µs a call
  for a non-reader (R17: 0 vs 3 ms over 2,000 calls). It reveals only whether an audit id exists, and ids come from
  an identity sequence. Fix (optional): check the role first.
- **I-3. content_items.** The Team Lead columns `owner_id`, `designer_id` and `publish_correct` are `roles` on update
  but free on insert. G7: the Employee files content naming itself owner and designer, with `publish_correct=false`
  (`1`). Fix: add `unset` rules if the spec's `@tl` must also hold on insert.
- **I-4. set_person_role skips guard_people.**
  - The update runs as the owner, so the manager rule (an active person below the top has a manager) and the
    post-holder rules do not apply.
  - Demoting a Team Lead leaves `departments.lead_person_id` pointing at a non-Team Lead.
  - Seed rows are unaffected (R13: the BH's manager is the Founder).
  - Fix: re-check those rules inside the RPC.
- **I-5. service_role events.** After L2, service_role still inserts `sign_in`, `export` and `impersonate_view` rows
  naming any actor, record or ip (S1 `1`). That is the edge functions' purpose. Keep the key only there (G-05).

## The focus points

**The generic guard and the column table.** All 14 tables carry `guard_columns` (C6). The guard and the guard
functions are invoker, have a fixed search_path, and nobody may execute them (C1). How each route was tried:

- **Insert, then update.**
  - `system` and `unset` hold on insert: A4, D2, G11, `saved_views.shared` (42501).
  - Where only a `roles` rule exists, the insert gets around it: L-2, I-3.
  - Where no column rule covers a status, the insert gets around it: M-1, L-3.
- **Upsert** (`on conflict do update`). The BEFORE INSERT guards fire on the proposed row, and the BEFORE UPDATE
  guards on the update path:
  - G5: the AM's upsert gets 42501;
  - G10: the Employee's upsert inserts with `shared=false`, and the update path then gets 42501;
  - R12 and G9: the people and tasks upserts get 42501;
  - G1: the Team Lead's upsert is refused by RLS.
- **Definer RPCs and triggers.** No other definer path writes these tables (Method 2). The four RPCs write only:
  - `approved_by`;
  - `status` and `approved_at`;
  - `role` and `role_changed_at`;
  - six descriptive fields of the top rows.
- **Changing one's own role or manager first.**
  - R10: changing one's own role gets 42501 for all 13 non-Founder users. The Founder's no-op gives 1, because it
    changes nothing.
  - R10b: one's own manager gets 42501 for the Employee, the TL and HR.
  - R12: the Employee's upsert of its own role gets 42501.
  - R11: on a person in their line, a Team Lead changes only `capacity_points_per_week`. Role, manager and
    display_name get 42501.
  - `my_role()` reads `people.role` only, so a delegation does not change which rule applies.

**set_person_role and edit_top_person.** Granted to authenticated and service_role only. No anon, no PUBLIC. Definer,
`search_path=public, pg_temp`, owned by postgres.

- **Nobody changes their own role.** R1b: all 14 users get 42501.
- **Who makes someone else Founder or Business Head.** R4: only the Founder. The BH and HR get 42501.
- **Rows of the top.** R5 and R6: the BH and the Founder rows are changed only by the Founder.
- **HR.** R3: only employee, sales_exec and talent. R2: making someone HR gets 42501. R7: HR on a Team Lead gets
  42501.
- **The Founder and the BH change roles only through the RPC.** R9: a direct role update by them, or by anyone else,
  changes 0 rows or gets 42501.
- **edit_top_person.**
  - T1: Founder only.
  - T2: a non-top row, `role`, `work_email`, a non-object argument and a null `full_name` are all refused.
  - T3: a direct edit of the BH row changes 0 rows, or gets 42501 for the BH itself.
- **Audit.**
  - R14: `<founder id> founder update business_head->employee rca=true`.
  - T4b: `<founder id> founder BH probe`.

  Both RPC calls are recorded under the caller.
- **R8.** "No such person" against the permission message tells whether a person id exists. The people directory is
  readable by everyone, so this tells no one anything new.

**approve_contract and approve_proposal.**
- **approve_contract.** A1: the Founder and the BH only. A2: once approved, the contract is final (P0002).
- **approve_proposal.** A7: the Founder, the BH and the Head of Sales only, and only on a proposal they read.
- See M-1 and L-1 for what the approval does not yet bind.

**05d `can_read_audit_content(p_audit_id)`.**
- **It reads the real row.** It takes only the audit id. A missing id gives `false`, the same as a hidden row, for
  all 14 users (L2).
  - The Founder gets `true` for a brand row and the visible task remark.
  - The Founder gets `false` for the HR person remark message and for the person-record attachment.
  - Everyone else gets `false` everywhere.
- **It agrees with the policy.** L3: what `select` on audit_log shows equals the function, for every user: Founder 2
  of 4, everyone else 0.
- **Planted odd images.** Array or string images, a non-uuid `record_id`, a quote in `thread_id`: no error, and
  `false` (L4), except I-1.
- **Reviews (I-2 of P1-T09, closed).** X1: the review on an HR request is 0 for the Founder, BH, HR and Portal Admin.
  A task review is 1 for the Founder.
- **No secret text.** L7: 0 rows for all 14 users.
- **The execute revoke.**
  - L6: authenticated gets `permission denied for function can_see_thread_audit_row`.
  - C2: no policy, view or other function calls it. Only `can_read_audit_content` (definer) does. So nothing fails
    open, and nothing breaks.
  - L5: the Founder's full scan (572 rows), the Portal Admin's (133) and the Employee's (0) run without a permission
    error.
- **The policy text composes 02c's predicate.**
  - C3: 02c's role part, verbatim and cached by `(select …)`, AND (not one of the six tables OR the content check).
  - The content check repeats the role part and holds 07c's remark clause. The rows of other tables never call it.
  - audit_log still has only insert, select and update policies (C4), and authenticated has SELECT only (C5b).

**R2-L1 and P1-T05b L2.**
- **R2-L1 is closed** (L2, L6, C1: `can_see_thread_audit_row auth=false`).
- **L2 is closed.**
  - C5: service_role's INSERT on audit_log is column-level only, on
    `action, actor_id, actor_role, ip, record_id, table_name`. No table-level INSERT is left (C5b).
  - S2 (`at`), S3 (`id` with `overriding system value`) and S4 (a `before` image) give
    `permission denied for table audit_log`.
  - S5: change history gets the `check_insert` refusal.
  - S6: update and delete are denied.
  - S1: a plain event inserts (I-5).

**Seed: b5 and b6 move to the AM.**
- b5 and b6 now name a08, the Account Manager, so every `account_manager_id` names an Account Manager, which
  `guard_account_manager` requires of every caller, seeds included.
- The Head of Sales (b5) and the DMH (b6) become `reviewer` members. `manages_brand` keys on
  `brands.account_manager_id` with the AM role, so a reviewer member gets read access (and contacts, which docs/04 §6
  allows) but no AM rights.
- The eight task reviewers move from the Head of Sales to the BH.
- All the data stays fictional (`@kigantoglobal.test`, "(fictional)"). The tests that changed with the seed pass
  (27, 28 and 10_security_r2 above; the builder's lock runs for the rest).

**P1-T04m items this task closes, spot-checked.**
- L-6 (G9 `assigned_by` gets 42501);
- N-3 (G9: reassigning gets 42501);
- N-1 (G9: the assignee's upsert gets the "starts as draft or assigned" refusal).

L-4, L-5 and N-2 are covered by 27 (103/103). I did not re-probe them.

## Verdict

No High findings. There is one Medium (M-1: the proposal status goes around the approval RPC), five Lows (L-1 to
L-5, each a KPI or approval-integrity gap of the insert-then-update class) and five Info notes.

- The escalation paths are closed: nobody makes themselves, or anyone else, Founder or Business Head unless they are
  the Founder, and only the Founder edits a top person.
- The audit read rule reads the real row, agrees with the policy for all 14 users, and fails closed.
- R2-L1, P1-T09 I-2 and P1-T05b L2 are closed.

PASS

## Round 2 (re-check of build round 3)

Reviewer: security-reviewer (read-only). Branch `p1-t04b`, head **41ff0d2** (round 3 is `8051701..933f24d`;
41ff0d2 only merges p1-foundation a47288e, with no migration change). I wrote only this section. I changed no code
and made no commit.

### Method

- **Static review** of the round 3 diff (`git diff 8051701 933f24d -- supabase`): the whole of 05c as it now stands,
  and 05d. I read P1-T14's `20261223170000_06_triggers_work.sql` (`git show p1-t14:`, p1-t14 at 6cfbb85) for the
  composed check.
- **My own kdb** (`kdb.sh up t04bsec3` from this worktree: 33 migrations and the seeds).
  - The probes ran as the 14 seed users: the 29_column_guards harness, with `set local role authenticated` and the
    person's claims.
  - Each script is one transaction that is rolled back. Inside it, each probe is a subtransaction (`run_as`), or
    is kept for the next step (`keep_as`).
  - Scripts: `scratchpad/sec-t04b-r3/probe_a.sql`, `probe_a2.sql` (04b alone) and `probe_b.sql` (composed). Output:
    `out_a.txt`, `out_a2.txt`, `out_b.txt`.
  - A few lines in probe_a read a row in the same statement that changed it, so they saw the old snapshot. Those
    lines were re-run as separate statements in probe_a2 (`q2.sql` for role_changed_at). Only the re-run results
    are quoted below.
- **Composed run with P1-T14.** In one rolled-back transaction I applied P1-T14's migration on top as postgres, then
  ran `probe_b.sql`. The BEFORE trigger order on tasks is `_stamp_actor < guard_tasks < work_tasks_flow`.
- **Full suite** on a fresh `up` of 41ff0d2 (`kdb.sh all`): see Gates below. The kdb was removed afterwards.
- **Secrets.** I ran `git grep -nE "sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJhbGciOi"` on 41ff0d2, and grepped the
  `+` lines of the supabase diff for `service_role` and key patterns: no hits.

### Round 1 findings

| # | Status | Evidence (kdb) |
|---|---|---|
| M-1 | **Closed** | See the proposals list below the table. |
| L-1 | **Closed** for the contract's own columns; see R2-L2 for what is left | See the contracts list below the table. |
| L-2 | **Closed** | See the decisions list below the table. |
| L-3 | **Closed** as specified; see Info R2-I4 for the residual | See the tasks list below the table. |
| L-4 | **Closed** | See the daily updates list below the table. |
| L-5 | **Closed** | E02: HR typing `role_changed_at` gets 42501. An HR department change, with a typed `2020-01-01`, stores `role_changed_at = now()` (q2: B, D). `first_sign_in_at`, `welcome_sent_at` and `setup_completed_at` typed get 42501 (E02b). |
| I-1 | **Closed** | 05d checks every `record_type = 'thread'` image of an attachment row with `can_see_thread`. 29's planted mixed row gives `false` for the Founder. |
| I-2 | **Closed** | The role check now runs before the audit row is read. A01: over the last 50 audit ids, the Employee reads 0, the Portal Admin 1 and the Founder 50. A02: `can_see_thread_audit_row` still gets 42501 for authenticated. |
| I-3 | **Closed** | `guard_content_items`: on insert, anyone but a TL names only themselves as owner and leaves `publish_correct` not false. `unset team_lead designer_id,qc_passed_by` covers the rest (29). |
| I-4 | **Closed** | E05: `set_person_role` on the TL who leads social_media gets 42501 from the BH and from the Founder. Once the BH sets `lead_person_id` to null, the demotion gives 1 (E05b). The DMH, who heads agency, gets 42501 (E05c). The manager rule gets 42501 too (29). |
| I-5 | Unchanged, by design | service_role events (edge functions only). |

**M-1 (proposals).**
- P01: an AM upsert with `do update set status='approved'` gets 42501, and with `approved_at` also 42501.
- P05: `approve_proposal` gives 1 only for the Founder, the BH and the HoS. The other 11 users get 42501.
- P02: re-pricing and `status='sent'` in one statement after approval stores `revised approved_at=null
  approver=null`.
- P02b: revised to sent gets 42501.
- P02c: revised to accepted gets 42501. Rejected to accepted, unapproved, also gets 42501.
- P04: sent, then expired, then re-priced stores `sent/f`, so the approval is cleared. Expired to sent then gets
  42501.
- P05b: an insert with `approver_id` gets 42501.

**L-1 (contracts).**
- C03: re-pricing while active gets 42501. Moving to paused, then re-pricing, then back to active gives
  `1 1 42501`.
- C06: an insert as `active` gets 42501 for all 14 users.
- C05: an upsert to `active` gets 42501.
- C07: `approve_contract` works for the Founder and the BH only.

**L-2 (decisions).**
- 29: a raiser files only `open`.
- D01: `decider_id` null, or HR as decider, gets 42501.
- D02: an AM upsert of an existing decision with `do update set status='decided'` gets 42501, and with
  `decided_at` also 42501.

**L-3 (tasks).**
- T01 and 29: no signed-in insert is past `assigned`.
- X03: approved and closed inserts get 42501 for the TL and the BH.
- X03b: times and `first_pass` sent on insert are stored null.

**L-4 (daily updates).**
- U01: a past day submitted with `is_late=false` is stored `is_late=true`.
- U02: a draft for a missed day, moved and then submitted, is stored late.
- U02b: un-submitting is ignored, and the update stays submitted and late.
- U03: an upsert that moves a submitted day gets 42501.
- 29: a future day is never submitted.

### New bypass attempts (all refused unless listed under findings)

**Tasks.**
- *Move with a time.* T03, T03b and T03c (an approver moving to submitted with a typed `submitted_at`) get
  42501.
- *Composed.* X05 gets 42501 from guard_tasks before work_tasks_flow can replace the value, and X05c (re-typing
  after submission) gets 42501.
- *Upserts.*
  - T05 (`do update set submitted_at`) gets 42501.
  - T05a (the assignee's `do update set status='submitted'` from assigned) gets 42501.
  - T05b (the TL's `do update set status='approved', approved_at='2020-01-01', first_pass=false`) stores
    `approved_at=now()` and `first_pass=true`. The typed values are replaced, not kept.
  - T05c (a new row as submitted through the upsert's insert path) gets 42501.
- *Two moves in one statement.* T04 uses a writable CTE that moves assigned to acknowledged and then to
  in_progress. Postgres applies only one update to the row: the result is `in_progress ack=null start=now`, a
  move the assignee may make directly anyway.
- *Two moves in one transaction.* T04b: each step stamps `now()`, so nothing is backdated.
- *Frozen columns.* T06: `key`, `source` and `source_ref` by the TL or the BH get 42501, and an insert with
  `source='recurring'` gets 42501. X06: the KG-1002 rename gets 42501 on the composed database too.
- *first_pass reset.* T08: changes requested, then cancelled, re-opened and approved stores `first_pass=false`.
  T08b: clearing `reviewed_at` gets 42501.

**Delegation and RPCs.** `my_role()` reads `people.role`, so neither approval RPC honours a delegation, and a
delegation does not widen a role.

The post-holder rule in `set_person_role` only adds refusals. It cannot lock a person in a post for ever:
- HR cannot change `departments.lead_person_id`. E04: HR, the Portal Admin and the TL get 42501.
- HR's role range (employee, sales_exec, talent) never includes a Team Lead or a unit head.
- `lead_person_id` and `head_person_id` are nullable. The Founder or the BH can always hand the post on or clear
  it (E05b). The Founder outranks the BH.

**People.**
- E06: a TL changing `employment_status` on their line gets 42501.
- E03: clearing the manager of an active person gets 42501.
- The re-created trigger fires on `employment_status` (pg_trigger checked).

**Finance (writers rule).**
- F01: a payment insert gives 1 for Finance only. The other 13 get 42501, the Founder and the BH included, which
  matches the spec (`@finance/integ.crm`).
- F02: a payment update gives 1 for Finance and 42501 for the AM. The rest are 0 under RLS.
- F03: an AM upsert gets 42501.
- F04: the AM's invoice `external_id` gets 42501. The AM's own columns give 1.

**Contract defaults.**
- C04: an explicit 18.00 gives 1. A null GST rate or null payment terms gets 42501. 18.004 rounds to 18.00
  (numeric(5,2)) and gives 1.
- C05: upserts with `do update set gst_rate/payment_terms_days` get 42501 for the HoS and the BH.
- C06: Finance files GST 5 (1), which is its own column.

**P1-T14 composed check (H-1 and M-1 of P1-T14-security).**
- **H-1 is refused.**
  - X01: the TL filing its own task as submitted gets 42501. under_review, changes_requested and blocked get
    `42501 42501 42501` (X01b).
  - X02 to X02c: even with the work steps done legitimately (filed assigned with key KG-1041, then `task_move` to
    in_progress and submitted), the TL handing the task to Jai gets 42501. Approving it gets 42501, both through
    `task_move` and by update.
  - X02d: if another approver (the DMH) hands it on, the TL's approval still gets 42501, from F4.
- **M-1 is refused.**
  - X03: filing approved with `first_pass`, a backdated `approved_at` and `submitted_at`, or filing closed, gets
    `42501 42501 42501` (TL, TL, BH).
  - X03b: Jai filing its own task with times and `first_pass` stores `ack=null start=null sub=null fp=null`.

### Findings (round 2)

| # | Rating | Summary |
|---|---|---|
| R2-L1 | Low | The proposal approval is not bound to the document or to the price the approver saw |
| R2-L2 | Low | The contract approval survives changes to the per-service fees and the contract dates |
| R2-L3 | Low | `role_profiles.home_page` takes any text (`javascript:`, `//evil`, 1 MB) |
| R2-I1 | Info | HR exits, and can re-activate, any non-top post holder (spec `employment_status @hr`) |
| R2-I2 | Info | The post-holder rule covers Team Leads and unit heads only. Seeded department leads hold other roles |
| R2-I3 | Info | `role_profiles.get_started_steps[].link_path` takes `javascript:` (HR, Founder, BH) |
| R2-I4 | Info | P1-T14 cross-items that are still open on the composed database: M-3 insert half, L-3 |

**R2-L1 Low: the proposal approval is not bound to what was approved.**
- **P03.** The HoS approves p2. The AM then swaps `file_url` to another document (1) and sends it (1). The stored
  result is `sent https://drive.example/other.pdf approved=true`.
  - The spec's approver approves "pricing and scope", and the scope lives in the file the client receives.
  - `guard_proposals` clears the approval only on `value`, `monthly_value` or `term_months`.
- **Static (TOCTOU).** `approve_proposal(p_proposal_id)` takes only the id. Suppose the AM re-prices while the
  approver is looking at the old figures, and the AM's update commits first. In READ COMMITTED, the approver's
  `update ... where status in (...)` then re-reads the row and approves the new price. The reverse order is safe,
  because the re-price clears the approval. `approve_contract` has the same shape.
- **Fix.**
  - Add `file_url` (and `valid_until`, if the commercial offer depends on it) to the "clears the approval"
    columns.
  - Give both RPCs the values the approver saw (`p_value`, `p_monthly_value`, `p_term_months`, or the row's
    `updated_at`), and refuse with 40001/42501 when they differ.

**R2-L2 Low: the contract approval survives changes to the per-service fees and the dates.**
- **C01.** On an approved, active contract, the HoS sets `contract_services.monthly_fee = 1` (1). C01b: the HoS
  adds a service with a fee (1).
- **C02.** The HoS moves `end_on` ten years out (1).
- **C0x.** After all three, `approved_by` is still set and the status is `active`.
- `contract_services` writers are the BH, the HoS and Finance, and the HoS is not an approver. So the per-service
  fees the BH or the Founder approved can change without a new approval. The same holds for `start_on` and
  `end_on`, which set `renewal_on`.
- **Fix.**
  - Clear `contracts.approved_by` from a `contract_services` trigger when `monthly_fee` or `one_time_fee` change,
    or a row is added.
  - Add `start_on` and `end_on` to the "priced" tuple in `guard_contracts`. The architect decides whether the
    dates count.

**R2-L3 Low: `role_profiles.home_page` is unvalidated text.**
- R01: the Portal Admin writes `javascript:alert(document.cookie)`, `https://evil.example/login`,
  `//evil.example` and a 1,000,000-character string, all 1.
- R02: only the Portal Admin may write it (the Founder, the BH and HR now get 42501, by spec `@admin`).
- R05: every seeded value has the form `home/<role>`.
- Nothing in `web/` reads the column yet (grep: only `types/database.ts`), so nothing is exploitable today.
  Once the home page or the post-sign-in redirect uses it, a hostile or mistaken value becomes an open redirect
  or a `javascript:` navigation for everyone in that role.
- **Fix.** A check constraint, `home_page ~ '^home/[a-z_]{1,40}$'`, or a lookup against the known layouts.

**R2-I1.** E01: HR sets `employment_status='exited'` on the TL, the HoS, Finance, the Portal Admin and the DMH (1
each; the BH 0 under RLS).
- The spec gives the column to HR ("Exited removes access the same day"), so this is by design.
- The same power re-activates an exited post holder with their old role. That gives back their reach without the
  Founder or the BH.
- If that is not intended: have a re-activation of a non-employee role go through the Founder or the BH.

**R2-I2.** The seed has departments led by the HoS, HR, Talent, Finance and the Founder.
- E05: HR demotes the Talent lead to employee (1), and the BH demotes the Finance lead (1).
- No reach follows from this, because `can_lead_department`, `is_setup_approver` and `handoff_side` all require
  the `team_lead` role. The result is only an inconsistency, `lead_person_id` naming a non-lead.
- Optional: apply the rule to any `lead_person_id` holder.

**R2-I3.** R04: HR writes `get_started_steps` with `"link_path":"javascript:alert(1)"` (1).
- It is not rendered yet.
- Fix: whichever page renders it should accept only internal paths (`^/[a-z0-9/_-]*$`), or add a check.

**R2-I4 (owned by P1-T14, not graded against this task).**
- **M-3 is only half closed.** The update half is closed: key, source and source_ref are frozen (T06, X06). The
  insert half is open on the composed database:
  - X06b: Jai files `KG-999999999999999` (1).
  - X06c: the next keyless insert gets `KG-1000000000000000` (1). Every later keyless insert, by the TL and by
    the BH, gets **23505**.
  - The fix belongs in `work_tasks_flow` or `next_task_key`: always generate the key for signed-in callers.
    guard_tasks cannot generate a key on this head alone, because the generator does not exist here.
- **P1-T14 L-3 is still open.**
  - T02 (04b alone): the TL moves an assigned task straight to approved and gets `first_pass=true`,
    `submitted_at=null`.
  - X04 (composed): the same move now writes one review and a `status:approved` event, so it is auditable. It
    still counts as an on-time, first-pass approval without a submission.
  - This is the move-time rule that the round 1 L-3 fix left to the update path.

### Gates (kdb, container kdb-t04bsec3, fresh `up` of 41ff0d2)

`kdb.sh up t04bsec3`, then `kdb.sh all t04bsec3` (timeout 3000 s), on head 41ff0d2 with a clean tree:
```
kdb kdb-t04bsec3 ready: 33 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t04b
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=53 tests=4874 failed_files=1
```
The only failure is the known stand-in gap, `auth/session_check` #10. Every other file passes, 29_column_guards
(59), 27, 28 and qa_p1t04b_probes among them.

All database results above are from kdb. I ran no e2e and no mutants (speed rules of 17:40Z). The container was
removed afterwards (`kdb.sh down t04bsec3`).

### Verdict

No High. Round 1's M-1, L-1 to L-5 and I-1 to I-4 are closed. P1-T14's H-1 and M-1 are refused on the composed
database.

Round 2 adds three Lows and four Info notes:
- R2-L1: the proposal approval does not cover the file, and it is open to a race at approval time.
- R2-L2: the contract approval does not cover the per-service fees or the dates.
- R2-L3: `home_page` is not validated.
- R2-I4 records that P1-T14's M-3 insert half and L-3 are still open. Both belong to P1-T14.

PASS
