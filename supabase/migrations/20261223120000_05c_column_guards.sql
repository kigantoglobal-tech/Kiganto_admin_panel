-- P1-T04b: column write guards. Where a role may update a row but only some of its columns (docs/04 §3
-- and the spec's filled-by), or where a column belongs to the database or to an approval, a BEFORE ROW
-- trigger refuses the change with 42501 and a readable, fixed message (no stored or hidden values).
-- It runs after P1-T04 (02b, 03_rls_*), P1-T05b (05b), P1-T06 (13*), P1-T04m (03c) and P1-T04p (02c,
-- 20261223022442) and changes none of them: functions are replaced with the same signature, owner and
-- grants, policies are altered in place (same name, same command), and new triggers are added.
--
-- =====================================================================================================
-- THE GUARDS, IN ONE PLACE (pinned in tests/rls/27_column_guards.test.sql, section 0, and in
-- 02_policy_shape's guard trigger list). Every guard acts only on statements run as `authenticated`
-- (the Data API) unless it says "every caller"; migrations, seeds, service_role jobs and the security
-- definer RPCs below run as their owner and are not bound (each RPC checks its own rule).
-- =====================================================================================================
--  trigger (table)                         rule
--  guard_tasks (tasks)                     P1-T04m round 2 rules, plus (P1-T04m security round 2):
--                                            L-6  assigned_by is set at insert and never changes;
--                                            N-3  the assignee side (stored or new assignee, or whoever
--                                                 holds their running approvals delegation) never
--                                                 changes assignee_id: it cannot hand its task to a
--                                                 colleague, act on it, and take it back (E16, the
--                                                 delegate variant included);
--                                            N-1  the assignee side files a task only as draft or
--                                                 assigned; reviewed_at is written only on an update
--                                                 move (the first review decision);
--                                            N-2  once approved or closed, due_at is frozen for everyone;
--                                                 approved_at and first_pass are written by the database
--                                                 on the move to approved (first_pass = no review
--                                                 decision before this one) and never by hand;
--                                            P1-T04 draft list: the assignee side changes only the
--                                                 status and progress fields (title, status,
--                                                 deliverable_url, blocked_reason, blocked_needed_from,
--                                                 meet_url): never effort, priority, description,
--                                                 cancelled_reason.
--                                          round 3 (QA D-2, O-4; security L-3; P1-T14 security H-1, M-1):
--                                            every signed-in insert is draft or assigned, and files
--                                                 acknowledged_at, started_at, submitted_at, reviewed_at,
--                                                 approved_at, closed_at and first_pass empty (nulled),
--                                                 source 'manual' and source_ref empty (refused otherwise);
--                                            acknowledged_at, started_at and submitted_at are never
--                                                 typed on update: the guard writes them on the move to
--                                                 acknowledged (first time), in_progress (first time)
--                                                 and submitted (every submission), the same rule as
--                                                 P1-T14's work_tasks_flow (F2), which fires after this
--                                                 guard (trigger name order) and so sees only the
--                                                 guard's own writes, never a hand-typed value;
--                                            key, source and source_ref never change on update.
--  (policy tasks_update)                   L-5  public.can_write_task_columns: the same assigned_by,
--                                                 assignee_id and due_at rules on the statement's
--                                                 snapshot, so each rule holds on both snapshots.
--  guard_handoffs (handoffs)               P1-T04m round 2 rules, plus:
--                                            L-4  due_on is frozen once the handoff is no longer
--                                                 requested; while requested only the requesting side
--                                                 (the requester, its approvals delegate, a writer over
--                                                 the from-department) moves it;
--                                            notes_complete is confirmed only by the receiving side
--                                                 (never the requester or its approvals delegate), and
--                                                 a handoff is filed with it false (handoffs_insert).
--  guard_performance_reviews               P1-T04m rules, plus: completed_at is written by the database
--    (performance_reviews)                   on the move to submitted and kpi_snapshot is never
--                                            written by hand (filed empty, performance_reviews_insert).
--  guard_columns (brands, contracts,       the column table private.column_guard_rules() below:
--    proposals, departments, imports,        'only'    this role changes only these columns;
--    setup_requests, candidates,             'frozen'  no signed-in caller changes these after insert;
--    saved_views, meetings, decisions,       'system'  no signed-in caller sets them on insert or
--    budget_plans, content_items,                      changes them (an RPC, a job or a stamping
--    campaign_creators, invoices, payments,            guard below writes them);
--    monthly_deliverables, role_profiles,    'roles'   only these roles change them;
--    ad_accounts, ad_campaigns,              'unset'   other roles file them null or false;
--    ad_creatives, social_accounts,          'writers' only these roles insert or update the row.
--    seo_keywords, competitor_snapshots,   (round 3: alerts are no longer here; P1-T13's own alert guard
--    meeting_participants)                  owns the alert columns, QA D-3.)
--                                          The stamping guards below fire after guard_columns (trigger
--                                          name order), so a 'system' column they write is never seen
--                                          as a hand edit, and a hand-typed one is refused first.
--  guard_proposals (proposals)             round 3 (QA D-1, security M-1): status approved is set only
--                                            by approve_proposal(); a proposal is filed before approval
--                                            (never approved, sent or accepted); sent and accepted need
--                                            approved_at; a change of value, monthly_value or
--                                            term_months after approval clears approved_at and
--                                            approver_id and moves the proposal to revised (the spec's
--                                            state for a re-worked proposal, which approve_proposal
--                                            accepts); moving an approved proposal back to drafting, in
--                                            review or revised clears the approval the same way.
--  guard_contracts (contracts)             round 3 (security L-1, QA O-3): a change of pricing_model,
--                                            monthly_fee, one_time_fee, term_months or
--                                            performance_terms clears approved_by; a contract is
--                                            active only with approved_by (filed as draft or
--                                            cancelled); gst_rate and payment_terms_days are Finance's
--                                            (spec @finance): other roles file the column defaults.
--  guard_decisions (decisions)             round 3 (security L-2, QA O-1, O-2): decider_id names a
--                                            Founder or Business Head; decided_at is the database's
--                                            time of the move to decided (cleared on a move away);
--                                            decisions_insert: only the Founder and the BH file a
--                                            decision in a status other than open.
--  guard_stamp_health (brands)             round 3 (O-1): health_updated_at is the database's time of
--                                            the last change of health or health_reason;
--                                            next_review_on is 'system' (computed, spec @sys).
--  guard_stamp_stage (candidates)          round 3 (O-1): stage_at is the time of the last stage move.
--  guard_content_items (content_items)     round 3 (O-1, security I-3): qc_passed_at is the time QC was
--                                            passed (qc_passed_by set), cleared with it; on insert a
--                                            caller who is not a Team Lead names only themselves as
--                                            owner, no designer, no QC reviewer, and publish_correct
--                                            not false.
--  guard_daily_updates (daily_updates)     submitted_at is the database's time of the first
--                                            submission and is_late is derived from it and the
--                                            settings cut-off (P1-T04 security round 1); round 3
--                                            (security L-4): work_date is fixed once submitted, and no
--                                            update is submitted for a day after today (IST).
--  guard_account_manager (brands,          every caller: account_manager_id names only a person whose
--    opportunities)                          role is account_manager (P1-T03 H1); signed-in callers:
--                                            only the Founder, Business Head or Head of Sales (brands)
--                                            and the Business Head or Head of Sales (opportunities)
--                                            set or change it (spec: sales_head/bh).
--  guard_proposal_preparer (proposals)     prepared_by names only a Team Lead (P1-T03 H1); frozen after
--                                            insert ('frozen' rule above).
--  guard_people (people)                   P1-T03's rules (taken over), plus: an active person below the
--                                            top always has a manager (P1-T04 QA round 2); the
--                                            work_email message ends with '(docs/04 §7)'; round 3
--                                            (security L-5, I-4, QA O-1): role_changed_at is stamped on a
--                                            role or department change and never typed;
--                                            first_sign_in_at, welcome_sent_at, setup_completed_at are
--                                            never typed; the trigger also fires on employment_status.
--  guard_people_self (people)              a person edits only their own avatar_url; a Team Lead edits
--                                            only capacity_points_per_week of their line (people_update
--                                            now lets them in for exactly that).
--  guard_lead_person_id (departments),     P1-T03's top-only columns, taken over unchanged
--  guard_head_person_id (business_units),    (private.guard_top_only_columns).
--  guard_service_reach (services)
--  guard_alert_rules (alert_rules)         P1-T04 round 2, unchanged.
--  guard_request_decisions (leave_requests, a decided request is never re-opened (P1-T04 security L-4);
--    hr_requests, access_requests,           the decider and decision time are written by the database
--    setup_requests)                         on the decision and never changed or cleared afterwards.
--  guard_setup_approver (setup_requests)   the approver HR names must be one docs/04 §7 gives that kind
--                                            of request (L-7); it never changes afterwards ('frozen').
--  guard_imports (imports)                 the uploader files an import as validating and may only
--                                            cancel it; the worker's columns are 'system' (R2-L3).
--  guard_settings (settings)               every caller: settings.timezone is a pg_timezone_names name
--                                            (P1-T06 security R2-I2: an invalid value makes
--                                            person_has_access() fail closed for everyone with exit_on).
-- Definer RPCs (each checks its own rule, and never sets created_*/updated_*; _stamp_actor records the
-- signed-in caller):
--   public.approve_contract(id)             Founder or Business Head: contracts.approved_by = me.
--   public.approve_proposal(id)             Founder, Business Head or Head of Sales who reads the
--                                           proposal: status approved, approved_at now(), approver_id me
--                                           (round 3, QA O-5).
--   public.set_person_role(person, role)    Founder: any role; Business Head: any role but the two top
--                                           roles; HR: employee, sales_exec, talent only (from one of
--                                           those three). Never one's own role. Round 3 (security I-4):
--                                           re-checks guard_people's manager rule, and refuses to change
--                                           the role of a Team Lead who leads a department or a unit head
--                                           who heads a unit until the post is handed on.
--   public.edit_top_person(person, fields)  Founder only: the descriptive fields of a Founder or
--                                           Business Head row (HR never writes those rows).
-- Audit reads (P1-T09 security I-2): in 20261223160000_05d_audit_policy.sql, which sorts after P1-T09's
-- 07c (the audit_log_select policy is composed there from 02c's, 07c's and this task's parts).
-- P1-T05b security L2: service_role INSERT on audit_log only on actor_id, actor_role, action,
-- table_name, record_id and ip.
--
-- Style (P1-T04 02b, P1-T04m 03c): helpers are security definer, stable, search_path = public, pg_temp;
-- guards are invoker and nobody may execute them; no delete policy; error messages carry fixed text.

-- =====================================================================================================
-- A. Tasks (P1-T04m security round 2: L-5, L-6, N-1, N-2, N-3)
-- =====================================================================================================

-- A.1 public.can_write_task, same signature as 03c. Unchanged rules; added (P1-T04 security R2-L6): a
-- stored task the caller cannot read gives false, so the helper reveals nothing about hidden ids.
create or replace function public.can_write_task(p_id uuid, p_department_id uuid, p_brand_id uuid,
                                                 p_project_id uuid, p_milestone_id uuid, p_unit_id uuid,
                                                 p_assignee_id uuid, p_reviewer_id uuid,
                                                 p_status public.task_status, p_first_pass boolean,
                                                 p_approved_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (p_id is null or (old.id is not null and public.can_see_task(old.id)))
       and ((me.id is distinct from p_assignee_id and me.id is distinct from old.assignee_id
             and not public.delegated_to_me(p_assignee_id, 'approvals')
             and not public.delegated_to_me(old.assignee_id, 'approvals'))
            or (not (p_status = 'approved' and old.status is distinct from 'approved')
                and not (p_status = 'closed' and old.status is distinct from 'closed'
                         and old.status is distinct from 'approved')
                and not (p_status is not distinct from 'cancelled' and old.status is distinct from 'cancelled')
                and not (old.status is not distinct from 'cancelled' and p_status is distinct from 'cancelled')
                and p_first_pass is not distinct from old.first_pass
                and p_approved_at is not distinct from old.approved_at))
       and (p_reviewer_id is null
            or (old.id is not null
                and (old.reviewer_id, old.assignee_id, old.department_id, old.brand_id)
                    is not distinct from (p_reviewer_id, p_assignee_id, p_department_id, p_brand_id))
            or private.can_be_task_reviewer(p_reviewer_id, p_assignee_id, p_department_id, p_brand_id))
       and (p_unit_id is null
            or exists (select 1 from public.departments d where d.id = p_department_id and d.unit_id = p_unit_id))
       and (p_project_id is null
            or (public.can_see_project(p_project_id)
                and exists (select 1 from public.projects pr
                            where pr.id = p_project_id
                              and (pr.brand_id is null or pr.brand_id is not distinct from p_brand_id))))
       and (p_milestone_id is null
            or exists (select 1 from public.milestones m
                       where m.id = p_milestone_id and m.project_id is not distinct from p_project_id))
       and (me.role = 'business_head'
            or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                and p_department_id = any (private.work_department_ids())
                and (p_brand_id is null or private.delivery_brand(p_brand_id) or p_brand_id = old.brand_id))
            or (p_brand_id is not null and public.manages_brand(p_brand_id))
            or (p_id is null and p_assignee_id = me.id
                and (p_department_id = any (private.department_ids(true))
                     or p_department_id = any (private.work_department_ids()))
                and (p_brand_id is null or private.delivery_brand(p_brand_id)))
            or (old.id is not null and me.id in (old.assignee_id, old.reviewer_id)
                and (old.department_id, old.brand_id, old.project_id, old.milestone_id, old.unit_id,
                     old.assignee_id, old.reviewer_id)
                    is not distinct from
                    (p_department_id, p_brand_id, p_project_id, p_milestone_id, p_unit_id,
                     p_assignee_id, p_reviewer_id)))
    from private.me() me
    left join public.tasks old on old.id = p_id), false);
$$;
comment on function public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz) is
  'New task row: parents agree; BH; DMH, OH, TL in scope; the brand''s AM; own task; assignee or reviewer with scope unchanged; the assignee side (the assignee or its approvals delegate, P1-T04m M-1) never approves, closes or cancels (R2-M1); a named reviewer may approve the assignee''s tasks (R2-L1); false for a stored task the caller cannot read (P1-T04b, R2-L6). Status moves and frozen columns on update: trigger guard_tasks; assigned_by, assignee_id and due_at also in can_write_task_columns.';

-- A.2 public.can_write_task_columns (L-5): the column rules of the assignee side checked on the
-- statement's snapshot too (the guard checks them on the locked stored row), so a delegation that ends
-- while the write waits on the row lock never lets either layer pass for a different reason.
--   * assigned_by never changes (L-6);
--   * assignee_id changes only by someone who is not on the assignee side of the stored or the new
--     assignee (N-3);
--   * due_at changes only while the task is neither approved nor closed (N-2), and only by someone not on
--     the assignee side (P1-T04m: docs/04 §4).
-- False for a task the caller cannot read (L-1 class). Used by tasks_update WITH CHECK.
create or replace function public.can_write_task_columns(p_id uuid, p_assignee_id uuid, p_assigned_by uuid,
                                                         p_due_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with side as (
    select me.id as me_id, old.*,
           (me.id in (old.assignee_id, p_assignee_id)
            or public.delegated_to_me(old.assignee_id, 'approvals')
            or public.delegated_to_me(p_assignee_id, 'approvals')) as assignee_side
    from private.me() me
    join public.tasks old on old.id = p_id
  )
  select coalesce((
    select public.can_see_task(s.id)
       and p_assigned_by is not distinct from s.assigned_by
       and (p_assignee_id is not distinct from s.assignee_id or not s.assignee_side)
       and (p_due_at is not distinct from s.due_at
            or (s.status not in ('approved', 'closed') and not s.assignee_side))
    from side s), false);
$$;
comment on function public.can_write_task_columns(uuid, uuid, uuid, timestamptz) is
  'tasks_update WITH CHECK (P1-T04b, P1-T04m security L-5): assigned_by never changes; the assignee side (assignee or approvals delegate, stored or new) never changes assignee_id or due_at; due_at frozen once approved or closed; false for a task the caller cannot read.';

alter policy tasks_update on public.tasks
  using ((select public.can_edit_task(id)))
  with check ((select public.can_write_task(id, department_id, brand_id, project_id, milestone_id, unit_id,
                                            assignee_id, reviewer_id, status, first_pass, approved_at))
              and (select public.can_write_task_columns(id, assignee_id, assigned_by, due_at)));

-- A.3 private.guard_tasks, same name, trigger and settings as 03c (BEFORE INSERT OR UPDATE, invoker).
-- 03c's rules are kept word for word; the additions are marked P1-T04b.
create or replace function private.guard_tasks() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
  assignee_side boolean;
  mv text;
  bad text[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  me := public.current_person_id();
  if tg_op = 'INSERT' then
    -- P1-T04b (N-1; round 3: QA O-4, security L-3, P1-T14 security H-1 and M-1): every task filed by a
    -- signed-in caller starts at the beginning of the work steps; later statuses are status moves.
    if new.status is null or new.status not in ('draft', 'assigned') then
      raise exception using errcode = '42501',
        message = 'tasks: a task starts as draft or assigned; later statuses are reached by status moves (docs/02 F8)';
    end if;
    -- Round 3 (spec @sys): where the task came from is recorded by the system that files it (a job or a
    -- definer RPC), never by a signed-in caller.
    if new.source is distinct from 'manual' or new.source_ref is not null then
      raise exception using errcode = '42501',
        message = 'tasks: source and source_ref are set by the system that files the task (spec @sys)';
    end if;
    -- The work-step and review times and first_pass are the database's (spec @sys): a new task has none.
    new.acknowledged_at := null;
    new.started_at := null;
    new.submitted_at := null;
    new.reviewed_at := null;
    new.approved_at := null;
    new.closed_at := null;
    new.first_pass := null;
    return new;
  end if;
  assignee_side := me is null
                   or me in (old.assignee_id, new.assignee_id)
                   or public.delegated_to_me(old.assignee_id, 'approvals')
                   or public.delegated_to_me(new.assignee_id, 'approvals');
  -- P1-T04b (L-6): who filed the task never changes (spec @sys "Creator or delegator").
  if new.assigned_by is distinct from old.assigned_by then
    raise exception using errcode = '42501',
      message = 'tasks: assigned_by is set when the task is filed and never changes';
  end if;
  -- Round 3 (P1-T14 security M-3; spec @sys): the key links, alerts and threads use, and where the task
  -- came from, never change.
  if (new.key, new.source, new.source_ref) is distinct from (old.key, old.source, old.source_ref) then
    raise exception using errcode = '42501',
      message = 'tasks: key, source and source_ref are set when the task is filed and never change (spec @sys)';
  end if;
  -- Round 3 (QA D-2): the work-step times are the database's, written below on the status move; a
  -- hand-typed value is refused, with the move or without it.
  if (new.acknowledged_at, new.started_at, new.submitted_at)
     is distinct from (old.acknowledged_at, old.started_at, old.submitted_at) then
    raise exception using errcode = '42501',
      message = 'tasks: acknowledged_at, started_at and submitted_at are set by the database on the status move (spec @sys)';
  end if;
  -- P1-T04b (N-3): the assignee side never reassigns (nor takes a task over).
  if assignee_side and new.assignee_id is distinct from old.assignee_id then
    raise exception using errcode = '42501',
      message = 'tasks: the assignee, or whoever holds their approvals delegation, does not reassign the task; its approvers do (docs/02 F8)';
  end if;
  if new.status is distinct from old.status then
    mv := old.status::text || '>' || new.status::text;
    if old.status = 'closed' then
      raise exception using errcode = '42501', message = 'tasks: a closed task is final (docs/02 F8)';
    end if;
    if assignee_side then
      if not (mv = any (array['assigned>acknowledged', 'assigned>in_progress', 'acknowledged>in_progress',
                              'in_progress>blocked', 'in_progress>submitted', 'blocked>in_progress',
                              'changes_requested>in_progress', 'approved>closed'])
              or (mv = 'draft>assigned' and old.assigned_by = old.assignee_id)) then
        raise exception using errcode = '42501',
          message = 'tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the work steps; approving, closing before approval and cancelling are for its approvers (docs/02 F8, docs/04 §4)';
      end if;
    elsif not (old.status in ('draft', 'assigned', 'acknowledged', 'in_progress', 'blocked', 'submitted',
                              'under_review', 'changes_requested')
               or mv = 'approved>closed'
               or mv in ('cancelled>draft', 'cancelled>assigned')) then
      raise exception using errcode = '42501',
        message = 'tasks: an approved task only moves to closed, and a cancelled task is re-opened as draft or assigned (docs/02 F8)';
    end if;
  end if;
  if assignee_side and new.due_at is distinct from old.due_at then
    raise exception using errcode = '42501',
      message = 'tasks: the assignee, or whoever holds their approvals delegation, does not move the due date (docs/04 §4)';
  end if;
  if assignee_side and (new.first_pass, new.approved_at) is distinct from (old.first_pass, old.approved_at) then
    raise exception using errcode = '42501',
      message = 'tasks: the assignee, or whoever holds their approvals delegation, does not set first_pass or approved_at (docs/02 F8)';
  end if;
  -- P1-T04b (P1-T04 draft list): the assignee side changes only the status and progress fields.
  if assignee_side then
    select array_agg(k order by k) into bad
    from jsonb_object_keys(to_jsonb(new)) k
    where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k
      and k <> all (array['title', 'status', 'deliverable_url', 'blocked_reason', 'blocked_needed_from', 'meet_url',
                          'closed_at', 'reviewed_at', 'updated_at', 'updated_by']);
    if bad is not null then
      raise exception using errcode = '42501',
        message = format('tasks.%s: the assignee, or whoever holds their approvals delegation, changes only the status and progress fields (docs/04 §4)',
                         array_to_string(bad, ', '));
    end if;
  end if;
  -- P1-T04b (N-2): once approved or closed, the inputs of TL-02 and EMP-01 are frozen for everyone.
  if old.status in ('approved', 'closed') and new.due_at is distinct from old.due_at then
    raise exception using errcode = '42501',
      message = 'tasks: the due date is frozen once the task is approved or closed (TL-02, EMP-01)';
  end if;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_at := now();
    new.first_pass := old.reviewed_at is null;
  elsif (new.first_pass, new.approved_at) is distinct from (old.first_pass, old.approved_at) then
    raise exception using errcode = '42501',
      message = 'tasks: first_pass and approved_at are set by the database when the task is approved';
  end if;
  if new.status = 'closed' and old.status is distinct from 'closed' then
    new.closed_at := now();
  elsif new.closed_at is distinct from old.closed_at then
    raise exception using errcode = '42501',
      message = 'tasks: closed_at is set by the database when the task is closed';
  end if;
  if old.reviewed_at is null and new.status is distinct from old.status
     and new.status in ('approved', 'changes_requested') then
    new.reviewed_at := now();
  elsif new.reviewed_at is distinct from old.reviewed_at then
    raise exception using errcode = '42501',
      message = 'tasks: reviewed_at is set by the database at the first review decision';
  end if;
  -- Round 3 (QA D-2): the work-step times, written on the move (P1-T14 F2's rule: acknowledged and
  -- started the first time, submitted at every submission, for review turnaround).
  if new.status is distinct from old.status then
    if new.status = 'acknowledged' and old.acknowledged_at is null then
      new.acknowledged_at := now();
    elsif new.status = 'in_progress' and old.started_at is null then
      new.started_at := now();
    elsif new.status = 'submitted' then
      new.submitted_at := now();
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_tasks() is
  'tasks (P1-T04m round 2: L-3, M-1, due_at; P1-T04b: L-6, N-1, N-2, N-3; round 3: D-2, O-4, L-3): every signed-in insert is draft or assigned with no system times; status moves per actor judged on the locked stored row; assigned_by, key, source, source_ref frozen; the assignee side never reassigns, keeps due_at, first_pass, approved_at and changes only status and progress fields; due_at frozen once approved or closed; acknowledged_at, started_at, submitted_at, closed_at, reviewed_at, approved_at and first_pass written by the database.';
revoke all on function private.guard_tasks() from public, anon, authenticated;

-- =====================================================================================================
-- B. Handoffs (L-4, notes_complete)
-- =====================================================================================================

-- B.1 Which side of a handoff am I on? 'requesting', 'receiving', 'both' or 'none'.
--   requesting  the requester, anyone holding its running approvals delegation, or a writer over the
--               from-department (the Business Head; a Team Lead whose departments include it; the DMH,
--               OH or a Team Lead overseeing it);
--   receiving   never the requester or its approvals delegate; the Business Head, a Team Lead whose
--               departments include the to-department, or the DMH, OH or a Team Lead overseeing it (the
--               receiving side of 03c's can_write_handoff).
-- Takes the stored departments and requester (the guard passes OLD); reveals only org facts every
-- signed-in person reads (department leads, delegations' existence through the handoff policies).
create or replace function public.handoff_side(p_from uuid, p_to uuid, p_requested_by uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  with s as (
    select (me.id = p_requested_by or public.delegated_to_me(p_requested_by, 'approvals')) as req_block,
           me.role = 'business_head'
           or (me.role = 'team_lead' and p_from = any (private.department_ids(true)))
           or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
               and p_from = any (private.work_department_ids())) as over_from,
           me.role = 'business_head'
           or (me.role = 'team_lead' and p_to = any (private.department_ids(true)))
           or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
               and p_to = any (private.work_department_ids())) as over_to
    from private.me() me
  )
  select coalesce((
    select case
             when (s.req_block or s.over_from) and (not s.req_block and s.over_to) then 'both'
             when s.req_block or s.over_from then 'requesting'
             when s.over_to then 'receiving'
             else 'none'
           end
    from s), 'none');
$$;
comment on function public.handoff_side(uuid, uuid, uuid) is
  'P1-T04b: my side of a handoff (requesting: requester, its approvals delegate, a writer over the from-department; receiving: a writer over the to-department who is neither of the first two): requesting, receiving, both or none.';

-- B.2 private.guard_handoffs, same name, trigger (BEFORE UPDATE) and settings as 03c.
create or replace function private.guard_handoffs() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
  side text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  me := public.current_person_id();
  if me is null then
    raise exception using errcode = '42501', message = 'handoffs: only a signed-in person changes a handoff';
  end if;
  if new.status is distinct from old.status
     and not ((old.status = 'requested' and new.status in ('accepted', 'declined'))
              or (old.status = 'accepted' and new.status = 'done')) then
    raise exception using errcode = '42501',
      message = 'handoffs: the status moves only from requested to accepted or declined, and from accepted to done (docs/02 F9)';
  end if;
  if (new.from_department_id, new.to_department_id) is distinct from (old.from_department_id, old.to_department_id)
     and old.status is distinct from 'requested' then
    raise exception using errcode = '42501',
      message = 'handoffs: the departments change only while the handoff is requested';
  end if;
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    if new.accepted_by is not null and new.accepted_by is distinct from me then
      raise exception using errcode = '42501',
        message = 'handoffs: accepted_by is the person accepting (docs/02 F9)';
    end if;
    new.accepted_by := me;
    new.accepted_at := now();
  elsif (new.accepted_by, new.accepted_at) is distinct from (old.accepted_by, old.accepted_at) then
    raise exception using errcode = '42501',
      message = 'handoffs: accepted_by and accepted_at are set by the database when the handoff is accepted';
  end if;
  -- P1-T04b (P1-T04m security L-4): the agreed date BH-03, DMH-03 and OPS-02 measure acceptance against.
  if new.due_on is distinct from old.due_on then
    if old.status is distinct from 'requested' then
      raise exception using errcode = '42501',
        message = 'handoffs: the agreed date is frozen once the handoff is accepted, declined or done (BH-03, DMH-03, OPS-02)';
    end if;
    side := public.handoff_side(old.from_department_id, old.to_department_id, old.requested_by);
    if side not in ('requesting', 'both') then
      raise exception using errcode = '42501',
        message = 'handoffs: while it is requested, only the requesting side moves the agreed date; the receiving side declines or asks (docs/02 F9)';
    end if;
  end if;
  -- P1-T04b (P1-T04m: the notes_complete column rule; EMP-05): the receiving side confirms the notes.
  if new.notes_complete is distinct from old.notes_complete then
    side := coalesce(side, public.handoff_side(old.from_department_id, old.to_department_id, old.requested_by));
    if side not in ('receiving', 'both') then
      raise exception using errcode = '42501',
        message = 'handoffs: notes_complete is confirmed by the receiving side, never by the requester or its approvals delegate (EMP-05)';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_handoffs() is
  'handoffs (P1-T04m round 2: L-2; P1-T04b: L-4, notes_complete): status moves and the departments rule on the locked stored row; accepted_at and accepted_by written by the database on the move to accepted, frozen otherwise; due_on frozen once not requested and moved only by the requesting side; notes_complete confirmed only by the receiving side.';
revoke all on function private.guard_handoffs() from public, anon, authenticated;

alter policy handoffs_insert on public.handoffs
  with check ((select public.can_write_handoff(null, from_department_id, to_department_id, brand_id, task_id, requested_by,
                                               status, accepted_by, accepted_at))
              and notes_complete is not true);

-- =====================================================================================================
-- C. Task reviews: public.can_review, same signature as 03c (R2-L6: nothing about unreadable records)
-- =====================================================================================================
create or replace function public.can_review(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with subject (person_id) as (
    select unnest(case p_record_type
      when 'task' then (select array[t.assignee_id] from public.tasks t where t.id = p_record_id)
      when 'content_item' then (select array[c.owner_id, c.designer_id] from public.content_items c where c.id = p_record_id)
      when 'studio_item' then (select array[si.owner_id] from public.studio_items si where si.id = p_record_id)
      when 'milestone' then (select array[pr.owner_id] from public.milestones m
                             join public.projects pr on pr.id = m.project_id where m.id = p_record_id)
      when 'campaign_creator' then (select array[ic.owner_id] from public.campaign_creators cc
                                    join public.influencer_campaigns ic on ic.id = cc.campaign_id where cc.id = p_record_id)
      when 'ad_creative' then (select array[si.owner_id] from public.ad_creatives ac
                               join public.studio_items si on si.id = ac.studio_item_id where ac.id = p_record_id)
    end)
  )
  select coalesce((
    select p_record_type in ('task', 'content_item', 'studio_item', 'milestone', 'campaign_creator', 'ad_creative')
       and private.can_read_record_content(p_record_type, p_record_id)
       and not exists (select 1 from subject s where s.person_id = me.id)
       and not (p_record_type = 'task'
                and exists (select 1 from subject s
                            where s.person_id is not null and public.delegated_to_me(s.person_id, 'approvals')))
       and (me.role in ('account_manager', 'team_lead')
            or (me.role in ('business_head', 'digital_marketing_head', 'operations_head')
                and (not exists (select 1 from subject s where s.person_id is not null)
                     or exists (select 1 from subject s where s.person_id is not null and public.in_line_of(s.person_id))))
            or (p_record_type = 'task'
                and exists (select 1 from public.tasks t where t.id = p_record_id and t.reviewer_id = me.id)))
    from private.me() me), false);
$$;
comment on function public.can_review(text, uuid) is
  'Reviews: record types with a review flow, on a record whose content I read (P1-T04b, R2-L6); never the subject of the work, nor on a task the assignee''s approvals delegate (P1-T04m M-1); TL, AM, a unit head or BH above the subject, or the reviewer named on the task.';

-- =====================================================================================================
-- D. Performance reviews: completed_at and kpi_snapshot are the system's (P1-T04m residual)
-- =====================================================================================================
-- Same name, trigger (BEFORE UPDATE), language and settings as 03c; 03c's rules kept, additions marked.
create or replace function private.guard_performance_reviews() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  me := public.current_person_id();
  if me is not null and (old.person_id = me or new.person_id = me) then
    if not (old.status = 'submitted' and new.status = 'acknowledged'
            and (new.person_id, new.cycle, new.reviewer_id, new.due_on, new.kpi_snapshot, new.score,
                 new.strengths, new.improvements, new.completed_at)
                is not distinct from
                (old.person_id, old.cycle, old.reviewer_id, old.due_on, old.kpi_snapshot, old.score,
                 old.strengths, old.improvements, old.completed_at)) then
      raise exception using errcode = '42501',
        message = 'performance_reviews: the person reviewed only acknowledges a submitted review (docs/04 §6)';
    end if;
    return new;
  end if;
  if old.status is not distinct from 'acknowledged'
     and (new.person_id, new.cycle, new.reviewer_id, new.due_on, new.kpi_snapshot, new.score,
          new.strengths, new.improvements, new.status, new.completed_at)
         is distinct from
         (old.person_id, old.cycle, old.reviewer_id, old.due_on, old.kpi_snapshot, old.score,
          old.strengths, old.improvements, old.status, old.completed_at) then
    raise exception using errcode = '42501',
      message = 'performance_reviews: an acknowledged review is final (docs/04 §6)';
  end if;
  if new.status is distinct from old.status then
    if new.status is null or new.status = 'acknowledged' then
      raise exception using errcode = '42501',
        message = 'performance_reviews: only the person reviewed acknowledges, and only a submitted review (docs/04 §6)';
    end if;
    if old.reviewer_id is distinct from me then
      raise exception using errcode = '42501',
        message = 'performance_reviews: only the reviewer submits a review or takes it back to draft (docs/02 F19)';
    end if;
  end if;
  if old.status = 'submitted' then
    if (new.person_id, new.reviewer_id, new.cycle, new.due_on, new.kpi_snapshot, new.completed_at)
       is distinct from
       (old.person_id, old.reviewer_id, old.cycle, old.due_on, old.kpi_snapshot, old.completed_at) then
      raise exception using errcode = '42501',
        message = 'performance_reviews: after submission the person, reviewer, cycle, due date, KPI snapshot and completion time are frozen';
    end if;
    if old.reviewer_id is distinct from me
       and (new.score, new.strengths, new.improvements) is distinct from (old.score, old.strengths, old.improvements) then
      raise exception using errcode = '42501',
        message = 'performance_reviews: after submission the score, comments and status are the reviewer''s (docs/04 §3)';
    end if;
  end if;
  -- P1-T04b: the KPI snapshot is taken by the system (P1-T15's submit), never typed; the completion time
  -- is the database's at submission, and is cleared when the reviewer takes the review back to draft.
  if new.kpi_snapshot is distinct from old.kpi_snapshot then
    raise exception using errcode = '42501',
      message = 'performance_reviews: kpi_snapshot is written by the system, never by hand';
  end if;
  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    new.completed_at := now();
  elsif new.status = 'draft' and old.status = 'submitted' then
    new.completed_at := null;
  elsif new.completed_at is distinct from old.completed_at then
    raise exception using errcode = '42501',
      message = 'performance_reviews: completed_at is set by the database when the review is submitted';
  end if;
  return new;
end $$;
comment on function private.guard_performance_reviews() is
  'performance_reviews (P1-T04 round 2 M-3, P1-T04m R2-M2, P1-T04b): the subject only acknowledges a submitted review; only the reviewer submits or reopens; acknowledged is final; after submission person, reviewer, cycle, due_on, kpi_snapshot, completed_at frozen and score and comments the reviewer''s; kpi_snapshot never by hand; completed_at written by the database on submission.';
revoke all on function private.guard_performance_reviews() from public, anon, authenticated;

alter policy performance_reviews_insert on public.performance_reviews
  with check (status = 'draft' and completed_at is null and kpi_snapshot is null
              and (select public.can_write_performance_review(null, person_id, reviewer_id, status)));

-- =====================================================================================================
-- E. The column table and its generic guard
-- =====================================================================================================
-- kind 'only'    on UPDATE, a caller with this role (or every signed-in caller for '*') changes only these
--                columns (updated_at and updated_by, stamped by _stamp_actor, always pass);
-- kind 'frozen'  on UPDATE, no signed-in caller changes these columns;
-- kind 'system'  on INSERT no signed-in caller sets them (null), and on UPDATE none changes them;
-- kind 'roles'   on UPDATE only a caller whose role is in the comma-separated role list changes them;
-- kind 'unset'   on INSERT a caller whose role is not in the list leaves them null or false;
-- kind 'writers' on INSERT and UPDATE only a caller whose role is in the list writes the row at all
--                (columns '{*}': every column of the row is filled by those roles in the spec).
create or replace function private.column_guard_rules()
  returns table (table_name text, kind text, role text, columns text[], rule text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- brands (docs/04 §3 Brands: AM S W, Finance R; spec filled-by)
    ('brands', 'only', 'account_manager',
     array['slug', 'name', 'legal_name', 'status', 'health', 'health_reason', 'sector_id', 'industry', 'city',
           'website', 'gstin', 'client_since', 'drive_folder_url', 'review_cadence_months', 'notes'],
     'the Account Manager edits the brand''s own fields; kind and account_manager_id are the Head of Sales''s or the Business Head''s, the rest the system''s'),
    ('brands', 'only', 'finance', array['legal_name', 'gstin'],
     'Finance edits only the invoicing fields legal_name and gstin'),
    -- round 3 (QA O-1): the freshness of the health call is stamped (guard_stamp_health); the next review
    -- is computed from the last review meeting (spec @sys).
    ('brands', 'system', null, array['health_updated_at', 'next_review_on'],
     'health_updated_at is stamped when the health call changes and next_review_on is computed from the review meetings'),
    -- contracts (docs/04 §3 Contracts: Finance RW on its own columns; approval through approve_contract)
    ('contracts', 'only', 'finance', array['number', 'gst_rate', 'payment_terms_days'],
     'Finance edits only the contract number, GST rate and payment terms'),
    -- round 3 (QA O-3; decision 5, the spec tags decide): gst_rate and payment_terms_days are @finance.
    ('contracts', 'roles', 'finance', array['gst_rate', 'payment_terms_days'],
     'the GST rate and payment terms are Finance''s'),
    ('contracts', 'system', null, array['approved_by'],
     'the commercial approval is recorded by approve_contract() (Founder or Business Head)'),
    -- proposals (P1-T03 H1; approval through approve_proposal; status rules in guard_proposals)
    ('proposals', 'system', null, array['approved_at', 'approver_id'],
     'the pricing approval is recorded by approve_proposal() (Founder, Business Head or Head of Sales)'),
    ('proposals', 'frozen', null, array['prepared_by'],
     'the preparer is fixed when the proposal is filed (P1-T03 H1)'),
    -- departments (spec: daily_update_fields filled by the Team Lead)
    ('departments', 'only', 'team_lead', array['daily_update_fields'],
     'a Team Lead edits only their department''s daily update fields'),
    -- imports (P1-T04 security R2-L3: the worker's columns)
    ('imports', 'system', null, array['rows_total', 'rows_ok', 'rows_error', 'errors', 'applied_at'],
     'the import worker writes the counts, errors and applied time'),
    ('imports', 'frozen', null, array['sheet', 'file_name'],
     'an upload keeps its sheet and file; cancel it and upload again'),
    -- setup requests (P1-T04 security L-7; round 3 O-1: joiner_setup_id @sys)
    ('setup_requests', 'frozen', null, array['person_id', 'kind', 'scope_id', 'approver_id'],
     'a setup request keeps its person, kind, scope and approver; cancel it and ask again'),
    ('setup_requests', 'system', null, array['joiner_setup_id'],
     'the joiner setup a request came from is recorded by the setup panel''s Create (spec @sys)'),
    -- candidates (P1-T04 security L-6: the hiring Team Lead cannot overwrite the email it cannot read;
    -- round 3 O-1: stage_at stamped by guard_stamp_stage)
    ('candidates', 'only', 'team_lead', array['stage'],
     'a hiring Team Lead moves only the candidate''s stage; the details are Talent''s and HR''s'),
    ('candidates', 'system', null, array['stage_at'], 'stage_at is stamped when the stage moves'),
    -- saved_views (spec: shared @tl)
    ('saved_views', 'roles', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    ('saved_views', 'unset', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    -- meetings (spec: organizer_id @sys; the kind is set by the organiser, the only one meetings_update
    -- lets write once the organiser cannot be re-pointed; round 3: the calendar's columns)
    ('meetings', 'frozen', null, array['organizer_id'],
     'the organiser is fixed when the meeting is booked (only the organiser changes its kind and details)'),
    ('meetings', 'system', null, array['gcal_event_id', 'meet_url'],
     'the calendar event and its Meet link are written by the Google Calendar sync'),
    ('meeting_participants', 'frozen', null, array['response'], 'the response is synced from Google Calendar'),
    -- decisions (spec: owner_id and decided_at @sys; status and decision @founder/bh; decider_id and
    -- decided_at in guard_decisions, status on insert in decisions_insert)
    ('decisions', 'frozen', null, array['owner_id'], 'the person who raised the decision is fixed'),
    ('decisions', 'roles', 'founder,business_head', array['status', 'decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'unset', 'founder,business_head', array['decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'system', null, array['decided_at'], 'decided_at is stamped when the decision is made'),
    -- budget_plans (spec: approved_by @dmh/am)
    ('budget_plans', 'roles', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    ('budget_plans', 'unset', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    -- content_items (spec filled-by; round 3: qc_passed_at stamped, I-3 insert rules in guard_content_items)
    ('content_items', 'roles', 'team_lead', array['owner_id', 'designer_id', 'qc_passed_by', 'publish_correct'],
     'the Team Lead assigns the owner and designer, passes QC and marks a wrong post'),
    ('content_items', 'unset', 'team_lead', array['designer_id', 'qc_passed_by'],
     'the Team Lead names the designer and passes QC'),
    ('content_items', 'roles', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'unset', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'system', null, array['reach', 'engagements', 'qc_passed_at'],
     'reach and engagements are synced from Meta; qc_passed_at is stamped when QC is passed'),
    -- campaign_creators (spec filled-by)
    ('campaign_creators', 'roles', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    ('campaign_creators', 'unset', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    -- round 3 (D-4): the AM's billing columns (spec: invoices brand_id, contract_id, kind, period_month,
    -- status, sent_on @am; every payment column @finance or the CRM sync)
    ('invoices', 'only', 'account_manager', array['brand_id', 'contract_id', 'kind', 'period_month', 'status', 'sent_on'],
     'the Account Manager edits only the invoice''s brand, contract, kind, month, status and sent date; the amounts are Finance''s'),
    ('invoices', 'system', null, array['external_id'], 'the Finance Invoice id is written by the CRM sync'),
    ('payments', 'writers', 'finance', array['*'],
     'payments are recorded by Finance (or the CRM sync), never by the Account Manager'),
    -- round 3 (D-4): the SOW AM's monthly_deliverables columns (spec: the row @sys; delivered_qty
    -- @sys/tl and note @tl)
    ('monthly_deliverables', 'system', null, array['brand_id', 'sow_item_id', 'month', 'planned_qty'],
     'the monthly job files the line, its month and its planned quantity'),
    ('monthly_deliverables', 'roles', 'team_lead', array['delivered_qty', 'note'],
     'the Team Lead corrects the delivered quantity and explains a shortfall'),
    -- round 3 (D-4): role_profiles.home_page is the Portal Admin's (spec @admin); the role is the key.
    ('role_profiles', 'only', 'portal_admin', array['home_page'], 'the Portal Admin edits only the home page layout'),
    ('role_profiles', 'roles', 'portal_admin', array['home_page'], 'the home page layout is the Portal Admin''s'),
    ('role_profiles', 'frozen', null, array['role'], 'one row per role'),
    -- round 3 (D-4): synced rows keep their synced columns; people change only the local fields
    ('ad_accounts', 'system', null, array['last_synced_at', 'last_error'], 'written by the platform sync'),
    ('ad_accounts', 'frozen', null, array['name', 'currency', 'connection_status'],
     'synced from the platform (connecting an account is approved by its own RPC)'),
    ('ad_campaigns', 'only', '*', array['planned_launch_on', 'priority'],
     'a synced campaign: people set only the planned launch date and the priority'),
    ('ad_creatives', 'only', '*', array['studio_item_id'],
     'a synced creative: people only link the studio item it was made from'),
    ('social_accounts', 'system', null, array['last_synced_at'], 'written by the platform sync'),
    ('social_accounts', 'frozen', null, array['external_id', 'connection_status'], 'synced from the platform'),
    ('seo_keywords', 'system', null, array['current_position', 'last_checked_on'], 'written by the Search Console sync'),
    ('competitor_snapshots', 'frozen', null, array['captured_on', 'active_ads_meta', 'active_ads_google'],
     'a snapshot keeps its date and the ad library counts; take a new snapshot')
$$;
comment on function private.column_guard_rules() is
  'P1-T04b: the column limits by table and role (only / frozen / system / roles / unset / writers), read by private.guard_columns.';
revoke all on function private.column_guard_rules() from public, anon, authenticated;
-- The guard runs as the caller (invoker), so the caller reads the table: the rules are not secret, and
-- schema private is not exposed by the API.
grant execute on function private.column_guard_rules() to authenticated;

create or replace function private.guard_columns() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  r record;
  n jsonb := to_jsonb(new);
  o jsonb;
  my text;
  bad text[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  my := public.my_role()::text;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
  end if;
  for r in select g.* from private.column_guard_rules() g where g.table_name = tg_table_name loop
    bad := null;
    if r.kind = 'system' and tg_op = 'INSERT' then
      select array_agg(c order by c) into bad from unnest(r.columns) c
      where coalesce(n -> c, 'null'::jsonb) <> 'null'::jsonb;
    elsif r.kind in ('system', 'frozen') and tg_op = 'UPDATE' then
      select array_agg(c order by c) into bad from unnest(r.columns) c where n -> c is distinct from o -> c;
    elsif r.kind = 'only' and tg_op = 'UPDATE' and (r.role = '*' or r.role = my) then
      select array_agg(k order by k) into bad from jsonb_object_keys(n) k
      where n -> k is distinct from o -> k and k <> all (r.columns || array['updated_at', 'updated_by']);
    elsif r.kind = 'roles' and tg_op = 'UPDATE' and coalesce(my, '') <> all (string_to_array(r.role, ',')) then
      select array_agg(c order by c) into bad from unnest(r.columns) c where n -> c is distinct from o -> c;
    elsif r.kind = 'unset' and tg_op = 'INSERT' and coalesce(my, '') <> all (string_to_array(r.role, ',')) then
      select array_agg(c order by c) into bad from unnest(r.columns) c
      where coalesce(n -> c, 'null'::jsonb) not in ('null'::jsonb, 'false'::jsonb);
    elsif r.kind = 'writers' and coalesce(my, '') <> all (string_to_array(r.role, ',')) then
      bad := r.columns;
    end if;
    if bad is not null then
      raise exception using errcode = '42501',
        message = format('%s.%s: %s (docs/04 §3)', tg_table_name, array_to_string(bad, ', '), r.rule);
    end if;
  end loop;
  return new;
end $$;
comment on function private.guard_columns() is
  'P1-T04b: generic column guard (BEFORE INSERT OR UPDATE) driven by private.column_guard_rules(); signed-in callers only.';
revoke all on function private.guard_columns() from public, anon, authenticated;

create trigger guard_columns before insert or update on public.brands
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.contracts
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.proposals
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.departments
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.imports
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.setup_requests
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.candidates
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.saved_views
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.meetings
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.decisions
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.budget_plans
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.content_items
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.campaign_creators
  for each row execute function private.guard_columns();
-- Round 3 (D-4): billing, deliverables, role profiles and the synced tables.
create trigger guard_columns before insert or update on public.invoices
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.payments
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.monthly_deliverables
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.role_profiles
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.ad_accounts
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.ad_campaigns
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.ad_creatives
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.social_accounts
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.seo_keywords
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.competitor_snapshots
  for each row execute function private.guard_columns();
create trigger guard_columns before insert or update on public.meeting_participants
  for each row execute function private.guard_columns();

-- Finance writes the two invoicing columns of a brand (spec legal_name am/finance, gstin am/finance);
-- the column guard keeps it to those two. A Team Lead writes its own department's daily update fields.
alter policy brands_update on public.brands
  using ((select public.can_edit_brand(id)) or (select public.my_role()) = 'finance')
  with check (
    (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance')
    or ((select public.my_role()) = 'account_manager'
        and account_manager_id = (select public.current_person_id())));
alter policy departments_update on public.departments
  using ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin')
         or (select public.can_lead_department(id)))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin')
              or (select public.can_lead_department(id)));
-- Round 3 (D-4): the Portal Admin writes role_profiles.home_page (spec @admin); the column table keeps
-- it to that column, and keeps home_page to it.
alter policy role_profiles_update on public.role_profiles
  using ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin'));
-- Round 3 (security L-2, QA O-2): a raiser files a decision open; only the Founder or the Business Head
-- files one already decided, deferred or cancelled.
alter policy decisions_insert on public.decisions
  with check ((select public.can_raise_decision(owner_id, brand_id))
              and (status = 'open' or (select public.my_role()) in ('founder', 'business_head')));

-- =====================================================================================================
-- E.2 Status and stamping guards (round 3). Each fires after guard_columns (trigger name order), and only
-- for signed-in callers: approve_proposal, approve_contract, jobs and seeds run as the owner.
-- =====================================================================================================
-- Proposals (QA D-1, security M-1, QA O-5 in approve_proposal).
create or replace function private.guard_proposals() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_priced boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status in ('approved', 'sent', 'accepted') then
      raise exception using errcode = '42501',
        message = 'proposals.status: a proposal is filed before its approval (drafting, in review or revised); approve_proposal() approves it (docs/02 F4)';
    end if;
    return new;
  end if;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    raise exception using errcode = '42501',
      message = 'proposals.status: a proposal is approved only through approve_proposal() (Founder, Business Head or Head of Sales)';
  end if;
  v_priced := (new.value, new.monthly_value, new.term_months) is distinct from (old.value, old.monthly_value, old.term_months);
  -- A re-priced approved proposal needs a new approval: the approval is cleared and the proposal is
  -- revised. Moving an approved proposal back before approval clears it the same way.
  if old.approved_at is not null
     and (v_priced or (new.status in ('drafting', 'in_review', 'revised') and new.status is distinct from old.status)) then
    new.approved_at := null;
    new.approver_id := null;
    if new.status not in ('drafting', 'in_review', 'revised') then
      new.status := 'revised';
    end if;
  end if;
  if new.status in ('sent', 'accepted') and new.status is distinct from old.status and new.approved_at is null then
    raise exception using errcode = '42501',
      message = 'proposals.status: a proposal is sent (or accepted) only after its pricing approval (docs/02 F4: internal approval before sending)';
  end if;
  return new;
end $$;
comment on function private.guard_proposals() is
  'P1-T04b round 3 (QA D-1, security M-1): status approved only through approve_proposal(); filed before approval; sent and accepted need approved_at; re-pricing after approval, or moving back before approval, clears approved_at and approver_id (status revised).';

-- Contracts (security L-1, QA O-3). The defaults of gst_rate and payment_terms_days (18 and 7, the
-- spec's def:) are pinned in 27_column_guards, so this check follows a change of them.
create or replace function private.guard_contracts() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_priced boolean := false;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'cancelled') then
      raise exception using errcode = '42501',
        message = 'contracts.status: a contract is filed as draft and goes active only after approve_contract() (spec contracts.approved_by)';
    end if;
    if public.my_role() is distinct from 'finance'
       and (new.gst_rate is distinct from 18 or new.payment_terms_days is distinct from 7) then
      raise exception using errcode = '42501',
        message = 'contracts.gst_rate, payment_terms_days: the GST rate and payment terms are Finance''s; file the defaults (spec @finance)';
    end if;
    return new;
  end if;
  v_priced := (new.pricing_model, new.monthly_fee, new.one_time_fee, new.term_months, new.performance_terms)
              is distinct from
              (old.pricing_model, old.monthly_fee, old.one_time_fee, old.term_months, old.performance_terms);
  if v_priced then
    new.approved_by := null;
  end if;
  if new.status = 'active' and new.approved_by is null and (v_priced or new.status is distinct from old.status) then
    raise exception using errcode = '42501',
      message = 'contracts.status: a contract is active only with its commercial approval; a price change needs a new approval (approve_contract)';
  end if;
  return new;
end $$;
comment on function private.guard_contracts() is
  'P1-T04b round 3 (security L-1, QA O-3): a pricing change clears approved_by; active only with approved_by; filed as draft or cancelled; gst_rate and payment_terms_days filed at their defaults by everyone but Finance.';

-- Decisions (security L-2, QA O-1).
create or replace function private.guard_decisions() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.decider_id is distinct from old.decider_id)
     and not exists (select 1 from public.people p
                     where p.id = new.decider_id and p.role in ('founder', 'business_head')) then
    raise exception using errcode = '42501',
      message = 'decisions.decider_id: names the Founder or the Business Head (spec decisions.decider_id)';
  end if;
  if new.status = 'decided' and (tg_op = 'INSERT' or old.status is distinct from 'decided') then
    new.decided_at := now();
  elsif tg_op = 'UPDATE' and old.status = 'decided' and new.status is distinct from 'decided' then
    new.decided_at := null;
  end if;
  return new;
end $$;
comment on function private.guard_decisions() is
  'P1-T04b round 3 (security L-2, QA O-1): decider_id names a Founder or Business Head; decided_at is the database''s time of the move to decided.';

-- Brands: the freshness of the health call (QA O-1).
create or replace function private.guard_stamp_health() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' or (new.health, new.health_reason) is distinct from (old.health, old.health_reason) then
    new.health_updated_at := now();
  end if;
  return new;
end $$;
comment on function private.guard_stamp_health() is
  'P1-T04b round 3 (QA O-1): brands.health_updated_at is the time of the last change of health or health_reason.';

-- Candidates: the stage date (QA O-1).
create or replace function private.guard_stamp_stage() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    new.stage_at := now();
  end if;
  return new;
end $$;
comment on function private.guard_stamp_stage() is
  'P1-T04b round 3 (QA O-1): candidates.stage_at is the time of the last stage move.';

-- Content items: the QC time (QA O-1, D-4) and the Team Lead columns on insert (security I-3).
create or replace function private.guard_content_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if public.my_role() is distinct from 'team_lead'
       and (new.owner_id is distinct from public.current_person_id() or new.publish_correct is false) then
      raise exception using errcode = '42501',
        message = 'content_items.owner_id, publish_correct: the Team Lead assigns the owner and marks a wrong post; others file content as its owner (docs/04 §3)';
    end if;
    new.qc_passed_at := case when new.qc_passed_by is not null then now() end;
  elsif new.qc_passed_by is distinct from old.qc_passed_by then
    new.qc_passed_at := case when new.qc_passed_by is not null then now() end;
  end if;
  return new;
end $$;
comment on function private.guard_content_items() is
  'P1-T04b round 3 (QA O-1, security I-3): qc_passed_at is the time QC was passed (set and cleared with qc_passed_by); a caller who is not a Team Lead files content as its own owner, with publish_correct not false.';

revoke all on function private.guard_proposals(), private.guard_contracts(), private.guard_decisions(),
  private.guard_stamp_health(), private.guard_stamp_stage(), private.guard_content_items()
  from public, anon, authenticated;
create trigger guard_proposals before insert or update on public.proposals
  for each row execute function private.guard_proposals();
create trigger guard_contracts before insert or update on public.contracts
  for each row execute function private.guard_contracts();
create trigger guard_decisions before insert or update on public.decisions
  for each row execute function private.guard_decisions();
create trigger guard_stamp_health before insert or update on public.brands
  for each row execute function private.guard_stamp_health();
create trigger guard_stamp_stage before insert or update on public.candidates
  for each row execute function private.guard_stamp_stage();
create trigger guard_content_items before insert or update on public.content_items
  for each row execute function private.guard_content_items();

-- =====================================================================================================
-- F. Person columns the fee and contact helpers trust (P1-T03 security H1)
-- =====================================================================================================
-- account_manager_id: every caller names only an Account Manager (the seed included); signed-in callers
-- set or change it only in the roles given as trigger arguments.
create or replace function private.guard_account_manager() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.account_manager_id is not distinct from old.account_manager_id then
    return new;
  end if;
  if new.account_manager_id is not null
     and not exists (select 1 from public.people p
                     where p.id = new.account_manager_id and p.role = 'account_manager') then
    raise exception using errcode = '42501',
      message = format('%s.account_manager_id: names only an Account Manager (docs/04 §1)', tg_table_name);
  end if;
  -- An Account Manager may file an opportunity naming itself AM (opportunities_insert allows it; it
  -- gives the AM nothing it did not have).
  if current_user = 'authenticated'
     and (tg_op = 'UPDATE' or new.account_manager_id is not null)
     and coalesce(public.my_role()::text, '') <> all (tg_argv)
     and not (tg_op = 'INSERT' and tg_table_name = 'opportunities' and public.my_role() = 'account_manager'
              and new.account_manager_id = public.current_person_id()) then
    raise exception using errcode = '42501',
      message = format('%s.account_manager_id: set only by %s (docs/04 §3)', tg_table_name,
                       case tg_table_name when 'brands' then 'the Founder, the Business Head or the Head of Sales'
                                          else 'the Business Head or the Head of Sales' end);
  end if;
  return new;
end $$;
comment on function private.guard_account_manager() is
  'P1-T04b (P1-T03 H1): account_manager_id names only an Account Manager (every caller); signed-in callers set it only in the roles given as trigger arguments (an AM filing an opportunity in its own name excepted).';

-- prepared_by: a signed-in caller files a proposal naming only a Team Lead as preparer (the fee helper
-- shows the values to the preparer only when a Team Lead: P1-T03 H1); it never changes after insert
-- (column_guard_rules 'frozen').
create or replace function private.guard_proposal_preparer() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' and new.prepared_by is not null
     and not exists (select 1 from public.people p where p.id = new.prepared_by and p.role = 'team_lead') then
    raise exception using errcode = '42501',
      message = 'proposals.prepared_by: names only a Team Lead (P1-T03 H1)';
  end if;
  return new;
end $$;
comment on function private.guard_proposal_preparer() is
  'P1-T04b (P1-T03 H1): a proposal filed by a signed-in caller names only a Team Lead as prepared_by.';
revoke all on function private.guard_account_manager(), private.guard_proposal_preparer() from public, anon, authenticated;

create trigger guard_account_manager before insert or update of account_manager_id on public.brands
  for each row execute function private.guard_account_manager('founder', 'business_head', 'sales_head');
create trigger guard_account_manager before insert or update of account_manager_id on public.opportunities
  for each row execute function private.guard_account_manager('business_head', 'sales_head');
create trigger guard_proposal_preparer before insert on public.proposals
  for each row execute function private.guard_proposal_preparer();

-- =====================================================================================================
-- G. People (P1-T03's guard taken over; self-service and Team Lead columns)
-- =====================================================================================================
-- private.guard_people, same name as 03_rls_org. The body is P1-T04's (03_rls_people: P1-T03's rules
-- plus the round 2 H-1 manager rules), unchanged except the marked additions: the manager rule for every
-- signed-in caller, the work_email message's '(docs/04 §7)' and (round 3, security L-5 and I-4, QA O-1)
-- the system columns: role_changed_at is stamped on a role or department change and never typed;
-- first_sign_in_at (the auth hook), welcome_sent_at and setup_completed_at (the setup jobs) are never
-- typed. The trigger is re-created (same name, BEFORE INSERT OR UPDATE OF) with employment_status and the
-- four system columns added, so a change of employment_status alone re-checks the manager rule.
create or replace function private.guard_people() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  -- P1-T04b (P1-T04 QA round 2): an active person below the top always has a manager, whoever writes
  -- (the Founder and the Business Head included; a row already without one is left alone until its
  -- role or status changes).
  if new.manager_id is null and new.employment_status = 'active'
     and new.role not in ('founder', 'business_head')
     and (tg_op = 'INSERT' or old.manager_id is not null or new.role is distinct from old.role
          or new.employment_status is distinct from old.employment_status) then
    raise exception using errcode = '42501',
      message = 'people.manager_id: an active person below the Founder and the Business Head always has a manager (docs/04 §7)';
  end if;
  -- Round 3 (security L-5, QA O-1; spec @sys): the system's columns, for every signed-in caller.
  if (tg_op = 'INSERT'
      and (new.first_sign_in_at, new.welcome_sent_at, new.setup_completed_at, new.role_changed_at)
          is distinct from (null::timestamptz, null::timestamptz, null::timestamptz, null::timestamptz))
     or (tg_op = 'UPDATE'
         and (new.first_sign_in_at, new.welcome_sent_at, new.setup_completed_at)
             is distinct from (old.first_sign_in_at, old.welcome_sent_at, old.setup_completed_at)) then
    raise exception using errcode = '42501',
      message = 'people: first_sign_in_at, welcome_sent_at, setup_completed_at and role_changed_at are set by the system (spec @sys)';
  end if;
  if tg_op = 'UPDATE' then
    if (new.role, new.department_id) is distinct from (old.role, old.department_id) then
      new.role_changed_at := now();
    elsif new.role_changed_at is distinct from old.role_changed_at then
      raise exception using errcode = '42501',
        message = 'people.role_changed_at: stamped by the database on a role or department change (spec @sys)';
    end if;
  end if;
  if public.is_top() then
    return new;
  end if;
  me := public.current_person_id();
  if new.role not in ('employee', 'sales_exec', 'talent')
     and (tg_op = 'INSERT' or new.role is distinct from old.role) then
    raise exception using errcode = '42501',
      message = format('people.role %s: needs the Founder or the Business Head (docs/04 §7)', new.role);
  end if;
  if tg_op = 'UPDATE' and new.role is distinct from old.role
     and old.role not in ('employee', 'sales_exec', 'talent') then
    raise exception using errcode = '42501',
      message = format('people.role %s to %s: taking a post-holding role away needs the Founder or the Business Head (docs/04 §7)',
                       old.role, new.role);
  end if;
  if tg_op = 'UPDATE'
     and (('team_lead' in (new.role, old.role) and new.department_id is distinct from old.department_id)
          or ((new.role in ('digital_marketing_head', 'operations_head')
               or old.role in ('digital_marketing_head', 'operations_head'))
              and new.unit_id is distinct from old.unit_id)) then
    raise exception using errcode = '42501',
      message = 'people: moving a Team Lead or a unit head needs the Founder or the Business Head (docs/04 §7)';
  end if;
  if (tg_op = 'INSERT' and new.manager_id is not null)
     or (tg_op = 'UPDATE' and new.manager_id is distinct from old.manager_id) then
    if new.id = me
       or new.role not in ('employee', 'sales_exec', 'talent')
       or (tg_op = 'UPDATE' and old.role not in ('employee', 'sales_exec', 'talent')) then
      raise exception using errcode = '42501',
        message = 'people.manager_id: below the Founder and the Business Head, only the manager of an employee, sales executive or talent changes, and never one''s own (docs/04 §7)';
    end if;
    if new.manager_id is not null
       and (public.in_line_of(new.manager_id)
            or not exists (select 1 from public.people m
                           where m.id = new.manager_id
                             and m.role in ('founder', 'business_head', 'digital_marketing_head',
                                            'operations_head', 'sales_head', 'team_lead'))) then
      raise exception using errcode = '42501',
        message = 'people.manager_id: the new manager must hold a managing post and must not be the caller or below the caller (docs/04 §4, §7)';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.work_email is distinct from old.work_email
     and (old.auth_user_id is not null or old.role not in ('employee', 'sales_exec', 'talent')) then
    raise exception using errcode = '42501',
      message = 'people.work_email: only on a person not yet linked, with role employee, sales_exec or talent (sign-in links by work_email) (docs/04 §7)';
  end if;
  return new;
end $$;
comment on function private.guard_people() is
  'Column guard on people (P1-T03, taken over by P1-T04b): roles with reach, moves of post holders, own line, work_email; an active person below the top always has a manager.';
revoke all on function private.guard_people() from public, anon, authenticated;
-- Round 3 (security I-4, QA O-1): same name and function, more columns (create or replace trigger).
create or replace trigger guard_people
  before insert or update of role, department_id, unit_id, manager_id, work_email, employment_status,
                             first_sign_in_at, welcome_sent_at, setup_completed_at, role_changed_at
  on public.people
  for each row execute function private.guard_people();

-- private.guard_top_only_columns is P1-T03's (03_rls_org), taken over unchanged: departments.lead_person_id,
-- business_units.head_person_id and services.department_id, unit_id change only by the Founder or the
-- Business Head. Listed above and pinned in 27_column_guards.

-- Self-service and Team Lead columns. people_update lets in, besides HR (P1-T03), the person on their own
-- row and a Team Lead on a person in their line; this guard keeps the first to avatar_url (an employee's
-- own avatar) and the second to capacity_points_per_week (the Team Lead's capacity planning). HR keeps
-- P1-T03's rules (never its own row, never the top rows; guard_people).
create or replace function private.guard_people_self() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
  allowed text[];
  bad text[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  me := public.current_person_id();
  if old.id = me then
    allowed := array['avatar_url'];
  elsif public.my_role() = 'hr' then
    return new;
  else
    allowed := array['capacity_points_per_week'];
  end if;
  select array_agg(k order by k) into bad from jsonb_object_keys(to_jsonb(new)) k
  where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k
    and k <> all (allowed || array['updated_at', 'updated_by']);
  if bad is not null then
    raise exception using errcode = '42501',
      message = format('people.%s: %s (docs/04 §3)', array_to_string(bad, ', '),
                       case when old.id = me then 'on their own row a person changes only their avatar'
                            else 'a Team Lead changes only the weekly capacity of the people in their line' end);
  end if;
  return new;
end $$;
comment on function private.guard_people_self() is
  'P1-T04b: on people, a person edits only their own avatar_url and a Team Lead only capacity_points_per_week of their line; HR as P1-T03.';
revoke all on function private.guard_people_self() from public, anon, authenticated;
create trigger guard_people_self before update on public.people
  for each row execute function private.guard_people_self();

alter policy people_update on public.people
  using (((select public.my_role()) = 'hr' and role not in ('founder', 'business_head')
          and id <> (select public.current_person_id()))
         or id = (select public.current_person_id())
         or ((select public.my_role()) = 'team_lead' and (select public.can_manage_person(id))))
  with check (((select public.my_role()) = 'hr' and role not in ('founder', 'business_head')
               and id <> (select public.current_person_id()))
              or id = (select public.current_person_id())
              or ((select public.my_role()) = 'team_lead' and (select public.can_manage_person(id))));

-- =====================================================================================================
-- H. Decided requests (P1-T04 security L-4), setup request approvers (L-7), imports (R2-L3)
-- =====================================================================================================
-- A decided request is never re-opened; the decider and the decision time are the database's.
--   leave_requests   pending -> approved | declined (decider: decided_by, decided_at) | cancelled;
--                    approved -> cancelled; declined and cancelled are final.
--   hr_requests      resolved and cancelled are final (no move back to open or in_progress);
--                    resolved_at is written on the move to resolved.
--   access_requests  pending -> approved | declined | expired (decider_id, decided_at); approved -> revoked;
--   setup_requests   declined, expired and revoked are final.
-- Statuses that are not decisions (pending, open, in_progress) move freely as the policies allow.
create or replace function private.guard_request_decisions() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  o text := old.status::text;
  n text := new.status::text;
  ok boolean := true;
  decided boolean := false;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if n is distinct from o then
    case tg_table_name
      when 'leave_requests' then
        ok := o = 'pending' or (o = 'approved' and n = 'cancelled');
        decided := n in ('approved', 'declined');
      when 'hr_requests' then
        ok := o not in ('resolved', 'cancelled');
      else  -- access_requests, setup_requests
        ok := o = 'pending' or (o = 'approved' and n = 'revoked');
        decided := n in ('approved', 'declined', 'expired');
    end case;
    if not ok then
      raise exception using errcode = '42501',
        message = format('%s: a decided request is not re-opened or changed to %s (docs/02 F17, F21)', tg_table_name, n);
    end if;
  end if;
  case tg_table_name
    when 'leave_requests' then
      if decided then
        new.decided_by := me;
        new.decided_at := now();
      elsif (new.decided_by, new.decided_at) is distinct from (old.decided_by, old.decided_at) then
        raise exception using errcode = '42501',
          message = 'leave_requests: decided_by and decided_at are set by the database at the decision';
      end if;
    when 'access_requests' then
      if decided then
        new.decider_id := me;
        new.decided_at := now();
      elsif (new.decider_id, new.decided_at) is distinct from (old.decider_id, old.decided_at) then
        raise exception using errcode = '42501',
          message = 'access_requests: decider_id and decided_at are set by the database at the decision';
      end if;
    when 'setup_requests' then
      if decided then
        new.decided_at := now();
      elsif new.decided_at is distinct from old.decided_at then
        raise exception using errcode = '42501',
          message = 'setup_requests: decided_at is set by the database at the decision';
      end if;
    when 'hr_requests' then
      if n = 'resolved' and o is distinct from 'resolved' then
        new.resolved_at := now();
      elsif new.resolved_at is distinct from old.resolved_at then
        raise exception using errcode = '42501',
          message = 'hr_requests: resolved_at is set by the database when the request is resolved';
      end if;
  end case;
  return new;
end $$;
comment on function private.guard_request_decisions() is
  'P1-T04b (P1-T04 security L-4): a decided leave, HR, access or setup request is not re-opened; decider and decision time are written by the database at the decision.';

-- setup_requests.approver_id (L-7): the approver docs/04 §7 gives the kind of request, checked when HR
-- files it (and frozen afterwards by column_guard_rules):
--   department_lead, scope_grant     the Business Head (department lead; units to oversee)
--   unit_head                        the Founder
--   brand_account_manager            the Head of Sales (brands to a new Account Manager)
--   brand_member                     the brand's Account Manager, or the Team Lead of the joiner's department
--   project_member                   the project's owner, or the Team Lead of the project's department
-- The approver must have access (auth_hooks.person_has_access). The approval RPC (P1-T17) must still
-- decide from the kind and scope, not from approver_id alone.
create or replace function private.guard_setup_approver() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if not public.is_setup_approver(new.approver_id, new.kind, new.scope_id, new.person_id) then
    raise exception using errcode = '42501',
      message = 'setup_requests.approver_id: names the person docs/04 §7 gives this kind of request';
  end if;
  return new;
end $$;
comment on function private.guard_setup_approver() is
  'P1-T04b (P1-T04 security L-7): setup_requests.approver_id is the approver docs/04 §7 gives the kind of request.';

create or replace function public.is_setup_approver(p_approver uuid, p_kind public.setup_request_kind,
                                                    p_scope uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id)
       and case p_kind
             when 'department_lead' then a.role = 'business_head'
             when 'scope_grant' then a.role = 'business_head'
             when 'unit_head' then a.role = 'founder'
             when 'brand_account_manager' then a.role = 'sales_head'
             when 'brand_member' then
               (a.role = 'account_manager'
                and exists (select 1 from public.brands b where b.id = p_scope and b.account_manager_id = a.id))
               or (a.role = 'team_lead'
                   and exists (select 1 from public.people j join public.departments d on d.id = j.department_id
                               where j.id = p_person and d.lead_person_id = a.id))
             when 'project_member' then
               exists (select 1 from public.projects pr
                       left join public.departments d on d.id = pr.department_id
                       where pr.id = p_scope
                         and (pr.owner_id = a.id or (a.role = 'team_lead' and d.lead_person_id = a.id)))
             else false
           end
    from public.people a where a.id = p_approver), false)
  and (select public.my_role()) in ('hr', 'founder', 'business_head');
$$;
comment on function public.is_setup_approver(uuid, public.setup_request_kind, uuid, uuid) is
  'P1-T04b (L-7): is this person the approver docs/04 §7 gives this kind of setup request? Answers only HR, the Founder and the Business Head (who file or read every setup request).';

-- imports (R2-L3): filed as validating; afterwards the uploader only cancels it. The worker (service
-- role) moves it to ready, applied or failed.
create or replace function private.guard_imports() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.status is distinct from 'validating')
     or (tg_op = 'UPDATE' and new.status is distinct from old.status
         and (new.status is distinct from 'cancelled' or old.status in ('applied', 'cancelled'))) then
    -- (P1-T18's imports_bookkeeping, 18_imports, holds the same rule: cancel from validating, ready or failed.)
    raise exception using errcode = '42501',
      message = 'imports.status: the uploader files an import as validating and may only cancel it before it is applied; the import worker sets the rest';
  end if;
  return new;
end $$;
comment on function private.guard_imports() is
  'P1-T04b (P1-T04 security R2-L3): signed-in callers file an import as validating and may only cancel it.';

-- settings.timezone (P1-T06 security R2-I2): a name in pg_timezone_names, for every caller.
create or replace function private.guard_settings() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.key = 'timezone'
     and (jsonb_typeof(new.value) is distinct from 'string'
          or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.value #>> '{}')) then
    raise exception using errcode = '22023',
      message = 'settings.timezone: must be a time zone name such as "Asia/Kolkata" (pg_timezone_names)';
  end if;
  return new;
end $$;
comment on function private.guard_settings() is
  'P1-T04b (P1-T06 security R2-I2): settings.timezone is a pg_timezone_names name, for every caller.';

-- daily_updates (P1-T04 security round 1): submitted_at and is_late are the database's. The author
-- submits by sending any submitted_at; the database keeps the time of the first submission (a
-- submitted update stays submitted) and derives is_late against settings.daily_update_cutoff (IST
-- wall-clock time on work_date, in settings.timezone; 19:00 when unset).
create or replace function private.guard_daily_updates() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_cutoff time;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  -- Round 3 (security L-4): the day an update is for is fixed once it is submitted, and no update is
  -- submitted for a day after today (IST, work.time_zone(); checked below, after the submission time is
  -- set), so no day is pre-submitted or moved onto a missed one. A draft may be started ahead.
  if tg_op = 'UPDATE' and old.submitted_at is not null and new.work_date is distinct from old.work_date then
    raise exception using errcode = '42501',
      message = 'daily_updates.work_date: a submitted update keeps its day (docs/02 daily updates)';
  end if;
  if tg_op = 'UPDATE' and old.submitted_at is not null then
    new.submitted_at := old.submitted_at;
  elsif new.submitted_at is not null then
    new.submitted_at := pg_catalog.now();
  end if;
  if tg_op = 'UPDATE' and old.submitted_at is not null then
    new.is_late := old.is_late;
  elsif new.submitted_at is null then
    new.is_late := null;
  else
    begin
      v_cutoff := coalesce((select s.value #>> '{}' from public.settings s where s.key = 'daily_update_cutoff'), '19:00')::time;
    exception when others then
      v_cutoff := '19:00';
    end;
    new.is_late := new.submitted_at > ((new.work_date + v_cutoff) at time zone work.time_zone());
  end if;
  if new.submitted_at is not null and new.work_date > (pg_catalog.now() at time zone work.time_zone())::date then
    raise exception using errcode = '42501',
      message = 'daily_updates.work_date: an update is submitted for today or an earlier day (IST)';
  end if;
  return new;
end $$;
comment on function private.guard_daily_updates() is
  'P1-T04b (P1-T04 security round 1): daily_updates.submitted_at is the time of the first submission and is_late is derived from it; round 3 (security L-4): work_date frozen once submitted and never submitted for a day after today (IST) (signed-in callers).';

revoke all on function private.guard_request_decisions(), private.guard_setup_approver(), private.guard_imports(),
  private.guard_settings(), private.guard_daily_updates() from public, anon, authenticated;
create trigger guard_daily_updates before insert or update on public.daily_updates
  for each row execute function private.guard_daily_updates();

create trigger guard_request_decisions before update on public.leave_requests
  for each row execute function private.guard_request_decisions();
create trigger guard_request_decisions before update on public.hr_requests
  for each row execute function private.guard_request_decisions();
create trigger guard_request_decisions before update on public.access_requests
  for each row execute function private.guard_request_decisions();
create trigger guard_request_decisions before update on public.setup_requests
  for each row execute function private.guard_request_decisions();
create trigger guard_setup_approver before insert on public.setup_requests
  for each row execute function private.guard_setup_approver();
create trigger guard_imports before insert or update on public.imports
  for each row execute function private.guard_imports();
create trigger guard_settings before insert or update on public.settings
  for each row execute function private.guard_settings();

-- =====================================================================================================
-- I. Approval and role RPCs (security definer; each checks its own rule)
-- =====================================================================================================
-- None sets created_by, updated_by, created_at or updated_at: _stamp_actor records the signed-in caller.
create or replace function public.approve_contract(p_contract_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
begin
  if me is null or not public.is_top() then
    raise exception using errcode = '42501',
      message = 'approve_contract: only the Founder or the Business Head approves a contract (spec contracts.approved_by)';
  end if;
  update public.contracts set approved_by = me where id = p_contract_id and approved_by is null;
  if not found then
    raise exception using errcode = 'P0002', message = 'approve_contract: no such contract waiting for approval';
  end if;
end $$;
comment on function public.approve_contract(uuid) is
  'P1-T04b: the Founder or the Business Head records the commercial approval of a contract (approved_by = me).';

create or replace function public.approve_proposal(p_proposal_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_opp uuid;
begin
  if me is null or public.my_role() not in ('founder', 'business_head', 'sales_head') then
    raise exception using errcode = '42501',
      message = 'approve_proposal: only the Founder, the Business Head or the Head of Sales approves pricing (spec proposals.approved_at)';
  end if;
  select pr.opportunity_id into v_opp from public.proposals pr where pr.id = p_proposal_id;
  if v_opp is null or not public.can_see_opportunity(v_opp) then
    raise exception using errcode = 'P0002', message = 'approve_proposal: no such proposal';
  end if;
  -- Round 3 (QA O-5): the approver is recorded with the approval.
  update public.proposals set status = 'approved', approved_at = now(), approver_id = me
  where id = p_proposal_id and status in ('drafting', 'in_review', 'revised');
  if not found then
    raise exception using errcode = '42501', message = 'approve_proposal: only a proposal in drafting, in review or revised is approved';
  end if;
end $$;
comment on function public.approve_proposal(uuid) is
  'P1-T04b: the Founder, the Business Head or the Head of Sales approves a proposal they read (status approved, approved_at now(), approver_id me).';

-- Roles (docs/04 §7). Founder: any role. Business Head: any role but founder and business_head, and
-- never on a Founder or Business Head row. HR: employee, sales_exec and talent only, from one of those
-- three (as P1-T03's guard). Nobody changes their own role. role_changed_at is the system's record of it.
create or replace function public.set_person_role(p_person_id uuid, p_role public.app_role) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  my public.app_role := public.my_role();
  v_old public.app_role;
begin
  select p.role into v_old from public.people p where p.id = p_person_id;
  if me is null or v_old is null or p_role is null then
    raise exception using errcode = '42501', message = 'set_person_role: no such person';
  end if;
  if p_person_id = me then
    raise exception using errcode = '42501', message = 'set_person_role: nobody changes their own role (docs/04 §7)';
  end if;
  if not (my = 'founder'
          or (my = 'business_head' and p_role not in ('founder', 'business_head')
              and v_old not in ('founder', 'business_head'))
          or (my = 'hr' and p_role in ('employee', 'sales_exec', 'talent')
              and v_old in ('employee', 'sales_exec', 'talent'))) then
    raise exception using errcode = '42501',
      message = 'set_person_role: the Founder sets any role, the Business Head any role below the top, HR only employee, sales_exec and talent (docs/04 §7)';
  end if;
  -- Round 3 (security I-4): the RPC runs as its owner, so guard_people does not run on its update; the
  -- two rules it would apply are checked here. An active person below the top keeps a manager, and a
  -- Team Lead who leads a department, or a unit head who heads a unit, keeps that role until the post
  -- is handed to someone else (departments.lead_person_id, business_units.head_person_id).
  if p_role not in ('founder', 'business_head')
     and exists (select 1 from public.people p
                 where p.id = p_person_id and p.employment_status = 'active' and p.manager_id is null) then
    raise exception using errcode = '42501',
      message = 'set_person_role: an active person below the Founder and the Business Head needs a manager first (docs/04 §7)';
  end if;
  if p_role is distinct from v_old
     and ((v_old = 'team_lead' and exists (select 1 from public.departments d where d.lead_person_id = p_person_id))
          or (v_old in ('digital_marketing_head', 'operations_head')
              and exists (select 1 from public.business_units b where b.head_person_id = p_person_id))) then
    raise exception using errcode = '42501',
      message = 'set_person_role: hand the department or unit this person leads to someone else first (docs/04 §7)';
  end if;
  if p_role is distinct from v_old then
    update public.people set role = p_role, role_changed_at = now() where id = p_person_id;
  end if;
end $$;
comment on function public.set_person_role(uuid, public.app_role) is
  'P1-T04b (docs/04 §7): Founder any role; Business Head any role below the top; HR employee, sales_exec, talent; never one''s own; round 3 (I-4): the manager rule and the post-holder rule of guard_people re-checked.';

-- The Founder edits the descriptive fields of a Founder or Business Head row (HR never writes those
-- rows: people_update). Fields: full_name, display_name, designation, work_phone, location, avatar_url.
create or replace function public.edit_top_person(p_person_id uuid, p_fields jsonb) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  bad text[];
begin
  if public.current_person_id() is null or public.my_role() is distinct from 'founder' then
    raise exception using errcode = '42501', message = 'edit_top_person: only the Founder (docs/04 §7)';
  end if;
  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'edit_top_person: fields must be a JSON object';
  end if;
  select array_agg(k order by k) into bad from jsonb_object_keys(p_fields) k
  where k <> all (array['full_name', 'display_name', 'designation', 'work_phone', 'location', 'avatar_url']);
  if bad is not null then
    raise exception using errcode = '42501',
      message = format('edit_top_person: %s cannot be changed here', array_to_string(bad, ', '));
  end if;
  update public.people p set
    full_name    = case when p_fields ? 'full_name'    then p_fields ->> 'full_name'    else p.full_name end,
    display_name = case when p_fields ? 'display_name' then p_fields ->> 'display_name' else p.display_name end,
    designation  = case when p_fields ? 'designation'  then p_fields ->> 'designation'  else p.designation end,
    work_phone   = case when p_fields ? 'work_phone'   then p_fields ->> 'work_phone'   else p.work_phone end,
    location     = case when p_fields ? 'location'     then p_fields ->> 'location'     else p.location end,
    avatar_url   = case when p_fields ? 'avatar_url'   then p_fields ->> 'avatar_url'   else p.avatar_url end
  where p.id = p_person_id and p.role in ('founder', 'business_head');
  if not found then
    raise exception using errcode = '42501', message = 'edit_top_person: only a Founder or Business Head row';
  end if;
end $$;
comment on function public.edit_top_person(uuid, jsonb) is
  'P1-T04b: the Founder edits the descriptive fields of a Founder or Business Head row.';

revoke all on function public.approve_contract(uuid), public.approve_proposal(uuid),
  public.set_person_role(uuid, public.app_role), public.edit_top_person(uuid, jsonb)
  from public, anon;
grant execute on function public.approve_contract(uuid), public.approve_proposal(uuid),
  public.set_person_role(uuid, public.app_role), public.edit_top_person(uuid, jsonb)
  to authenticated;

-- =====================================================================================================
-- J. Audit inserts (P1-T05b security L2; the audit read rule is in 05d)
-- =====================================================================================================
-- P1-T05b security L2: service_role inserts only who, what and where; id and at come from their
-- defaults and the images from the trigger, so no backdated event or planted id can be supplied.
revoke insert on public.audit_log from service_role;
grant insert (actor_id, actor_role, action, table_name, record_id, ip) on public.audit_log to service_role;

-- =====================================================================================================
-- K. Grants of the replaced and new public helpers (create or replace keeps old grants; restated)
-- =====================================================================================================
revoke all on function
  public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_write_task_columns(uuid, uuid, uuid, timestamptz),
  public.handoff_side(uuid, uuid, uuid),
  public.can_review(text, uuid),
  public.is_setup_approver(uuid, public.setup_request_kind, uuid, uuid)
  from public, anon;
grant execute on function
  public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_write_task_columns(uuid, uuid, uuid, timestamptz),
  public.handoff_side(uuid, uuid, uuid),
  public.can_review(text, uuid),
  public.is_setup_approver(uuid, public.setup_request_kind, uuid, uuid)
  to authenticated, service_role;
