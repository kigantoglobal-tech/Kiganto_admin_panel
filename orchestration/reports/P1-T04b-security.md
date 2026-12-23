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
