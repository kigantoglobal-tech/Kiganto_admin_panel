-- P1-T04m: workflow integrity, from the P1-T04 security review round 2 (orchestration/reports/
-- P1-T04-security.md, "## Round 2": R2-M1, R2-M2, R2-L1, R2-L2). It runs after P1-T04's ten migrations
-- (20261222172907 .. 20261222172926) and P1-T05b's 05b_hardening, and changes none of them: the three
-- write helpers and the performance review guard are replaced here with the same signatures, owner and
-- grants, and the performance review insert policy is altered in place (same name, same command).
--
--   R2-M1  tasks. The assignee never cancels their own task, nor brings a cancelled task back
--          (public.can_write_task). docs/04 §3 says only who writes tasks, not who cancels them, so the
--          people who may approve the task may cancel it: its scope writers (Business Head; DMH, OH or
--          a Team Lead over its department; the brand's AM) and its reviewer, never its assignee
--          (docs/02 F8: cancelled is a decision with a reason; the spec has cancelled_reason filled by
--          the Team Lead). Its creator cancels it only when they are not the assignee, and only through
--          the writer rules they hold: assigned_by gives no write by itself (can_edit_task does not
--          name the assigner), so an employee's own task is cancelled by its department's writers. KPI and alert effect: task_overdue counts tasks whose
--          status is not approved, closed or cancelled, and EMP-01 and TL-02 count tasks due; an
--          assignee who cancels takes an overdue task out of both, so this closes that route.
--   R2-L1  tasks. A reviewer is named (on insert, or when the reviewer, assignee, department or brand
--          changes) only if docs/04 §3 lets that person approve the assignee's tasks
--          (private.can_be_task_reviewer): Tasks and projects W, that is the Business Head (RW), or the
--          DMH, OH or a Team Lead above the assignee in the manager chain (S W, "a lead above"), or the
--          Team Lead who leads the task's department (docs/04 §1 "own department's ... tasks"), or the
--          Account Manager of the task's brand ("the AM on their brands", docs/02 F8). Never the
--          assignee, never someone without access. The Founder (R), the Head of Sales (S) and the read
--          roles are never named; nobody names an arbitrary person.
--   R2-M2  performance reviews (docs/04 §6, docs/02 F19: HR prepares the review, the manager scores it
--          and submits it, the employee sees it after submission and acknowledges it):
--            * inserted only as a draft, with completed_at empty (performance_reviews_insert);
--            * the reviewer is named only if they may review that person
--              (private.can_be_performance_reviewer): someone above the person in the manager chain
--              (spec: reviewer_id is "Manager"; docs/02 F19 "the manager adds a score") in a role that
--              docs/04 §3 gives the Performance reviews row in scope: the DMH (S), the Head of Sales (S),
--              a Team Lead (S W) and HR (RW), the four reviewer roles P1-T04 lets score. HR names itself
--              only where HR is above the person (its own reports): there HR is that person's manager,
--              which is where docs/04 and the spec make HR the reviewer. Never the Founder or the
--              Business Head (R), never the Operations Head (no access to reviews, docs/04 §3 "—"),
--              never the person;
--            * the status moves draft -> submitted and submitted -> draft only by the stored reviewer,
--              and submitted -> acknowledged only by the person reviewed (guard_performance_reviews).
--              Nothing else reaches acknowledged: no insert, no draft -> acknowledged, no other writer;
--            * after submission person, reviewer, cycle, due_on, kpi_snapshot and completed_at are
--              frozen for every caller, and the score and comments stay the stored reviewer's (as in
--              P1-T04 round 2);
--            * an acknowledged review is final: no authenticated caller changes it any more (the
--              acknowledgement is of exactly what the person saw).
--          Before submission the stored reviewer, a Team Lead above the person and HR keep their edits
--          (P1-T04's can_write_performance_review), within the rules above.
--   R2-L2  handoffs (docs/02 F9: request; the receiving Team Lead accepts or declines; done is recorded):
--            * a request is filed as requested (not null, not accepted);
--            * every status change, and every change of accepted_by or accepted_at, is the receiving
--              side's: the Business Head, a Team Lead whose departments include the stored
--              to-department, or the DMH, OH or a Team Lead overseeing it. Never the requester, and never
--              anyone the requester has a running delegation to (any cover, as M-1 does for requests, but
--              without M-1's Founder and Business Head exemption: the narrower rule, so the requester
--              never acts on its own handoff through a delegate);
--            * the only moves are requested -> accepted or declined, and accepted -> done (the requester
--              can never record done, nor skip acceptance);
--            * the receiving side is the stored to-department, and the departments cannot change in the
--              same write as a receiving-side act; they change only while the handoff is still requested
--              (an accepted, declined or done handoff is not moved to a department that never took it).
--
-- Round 2 (orchestration/reports/P1-T04m-security.md: M-1, L-2, L-3, the due_at residual, R2-L5):
--   M-1    "The assignee side" of a task is its stored or new assignee, AND anyone holding a running
--          delegation from the stored or new assignee that covers approvals (the cover that passes
--          decision rights: private.department_ids and private.unit_ids pass reach only for it, from a
--          Team Lead, the DMH or the OH alike). The assignee side never cancels, un-cancels, approves,
--          closes unless approved, sets first_pass or approved_at, moves the due date
--          (public.can_write_task and private.guard_tasks), and never records a review of the task
--          (public.can_review). A delegation for remarks or alerts only does not count. There is no
--          Founder or Business Head exemption (the narrower rule): while the TL's approvals delegation
--          to its own manager runs, that manager does not decide the TL's tasks either; the other
--          approvers (the Business Head, the stored reviewer if not the delegate) still do.
--   due_at The assignee side never moves due_at (docs/04 §4: "an assignee may change status and
--          deliverable_url but not due_at"); the task's approvers (scope writers and reviewer) do.
--   L-3    private.guard_tasks, BEFORE INSERT OR UPDATE on tasks, judges every status move against OLD,
--          the locked stored row (a policy helper reads the row with the statement's snapshot, which an
--          overlapping write can have made stale). The moves (docs/02 F8 chain; docs/04 §4 "assignee:
--          status/progress fields only; TL/AM: all"):
--            assignee side   assigned -> acknowledged | in_progress, acknowledged -> in_progress,
--                            in_progress -> blocked | submitted, blocked -> in_progress,
--                            changes_requested -> in_progress, approved -> closed (P1-T04 round 2), and
--                            draft -> assigned only on a task the assignee filed for itself;
--            approvers       (the scope writers and the reviewer who are not the assignee side) any move
--                            from an open status (draft to changes_requested) to any status; approved ->
--                            closed; cancelled -> draft | assigned (re-opened as new work);
--            nobody          moves a closed task, nor an approved one anywhere but closed (so an approved
--                            task never goes back to submitted), nor a cancelled one straight back into
--                            the later steps or an outcome.
--          closed_at is written by the database when the status moves to closed, and reviewed_at at the
--          first review decision (the first move to approved or changes_requested while it is empty);
--          on insert they are derived from the status the same way. Any other change to either is
--          refused, for every signed-in caller.
--   L-2    private.guard_handoffs, BEFORE UPDATE on handoffs, on the stored row: the move to accepted
--          writes accepted_at = now() and accepted_by = the caller (naming anyone else is refused); at
--          any other write both are frozen. The status moves and the departments rule of R2-L2 are
--          judged there against OLD as well.
--   R2-L5  Only a running delegation from the requester that covers approvals keeps a receiver from
--          acting on a handoff; a remarks or alerts delegation does not (public.can_write_handoff).
--   L-1    Accepted as intended (Q-35: the OH re-points a requested handoff into its Studio units and
--          accepts it); no change. With L-2 the acceptance time is the database's.
-- Signed-in callers only (current_user = 'authenticated'): definer code, the service role and migrations
-- are not bound by the two guards, as with guard_performance_reviews (P1-T04b's transition RPCs are
-- definer and set their own times). A signed-in caller with no person record (reachable only through a
-- policy no migration grants) is held to the assignee side's rules on tasks and refused on handoffs.
--
-- Style kept from P1-T04 (02b, header R1 to R5): definer helpers, stable, search_path = public, pg_temp;
-- the new building blocks are private and nobody may execute them (they run inside the public helpers as
-- their owner); the guards are invoker and nobody may execute them; no delete policy; error messages carry
-- fixed text only (no stored or hidden values).

-- =====================================================================================================
-- A. Private building blocks
-- =====================================================================================================

-- p_manager is above p_person in the manager_id chain (not the person themself), walking at most 6
-- levels up, as public.in_line_of does for the signed-in person (docs/04 §4).
create or replace function private.is_above(p_manager uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with recursive chain (manager_id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, c.depth + 1
    from chain c
    join public.people p on p.id = c.manager_id
    where c.depth < 6
  )
  select coalesce(p_manager is not null and p_person is not null and p_manager <> p_person
                  and exists (select 1 from chain where chain.manager_id = p_manager), false);
$$;
comment on function private.is_above(uuid, uuid) is
  'P1-T04m: p_manager is above p_person in the manager chain (max 6 levels; never the person).';

-- R2-L1: may this person be named the reviewer of a task of that assignee, in that department and on
-- that brand? docs/04 §3 Tasks and projects W within scope (see the header).
create or replace function private.can_be_task_reviewer(p_reviewer_id uuid, p_assignee_id uuid,
                                                        p_department_id uuid, p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select r.id is distinct from p_assignee_id
       and auth_hooks.person_has_access(r.id)
       and (r.role = 'business_head'
            or (r.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                and private.is_above(r.id, p_assignee_id))
            or (r.role = 'team_lead'
                and exists (select 1 from public.departments d
                            where d.id = p_department_id and d.lead_person_id = r.id))
            or (r.role = 'account_manager' and p_brand_id is not null
                and exists (select 1 from public.brands b
                            where b.id = p_brand_id and b.account_manager_id = r.id)))
    from public.people r
    where r.id = p_reviewer_id), false);
$$;
comment on function private.can_be_task_reviewer(uuid, uuid, uuid, uuid) is
  'P1-T04m R2-L1: a task reviewer is the BH, a DMH, OH or TL above the assignee, the TL leading the department, or the brand''s AM; never the assignee.';

-- R2-M2: may this person be named the reviewer of that person's performance review? A manager above the
-- person, in a role docs/04 §3 gives the Performance reviews row in scope (see the header).
create or replace function private.can_be_performance_reviewer(p_reviewer_id uuid, p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(r.id)
       and r.role in ('digital_marketing_head', 'sales_head', 'team_lead', 'hr')
       and private.is_above(r.id, p_person_id)
    from public.people r
    where r.id = p_reviewer_id), false);
$$;
comment on function private.can_be_performance_reviewer(uuid, uuid) is
  'P1-T04m R2-M2: a performance reviewer is above the person, in a reviewer role (DMH, Head of Sales, TL, HR; docs/04 §3); HR only for its own reports.';

revoke all on function
  private.is_above(uuid, uuid), private.can_be_task_reviewer(uuid, uuid, uuid, uuid),
  private.can_be_performance_reviewer(uuid, uuid)
  from public, anon, authenticated;

-- =====================================================================================================
-- B. Tasks (R2-M1, R2-L1): public.can_write_task, same signature as 02b
-- =====================================================================================================
-- Unchanged from P1-T04 round 2: parents agree; Business Head; DMH, OH, Team Lead in scope; the brand's
-- AM; a task for oneself on insert; the assignee or reviewer with the scope unchanged; and the outcome is
-- never the assignee's (approved, closed unless approved, first_pass, approved_at).
-- Added (P1-T04m):
--   * R2-M1: the assignee (stored or new, whatever other branch they pass) neither moves the task to
--     cancelled nor moves it out of cancelled; on insert, nobody files their own task as cancelled;
--   * R2-L1: a reviewer that is set, on insert or when the reviewer, assignee, department or brand
--     changes, is one private.can_be_task_reviewer accepts.
-- Round 2 (M-1): the assignee side also includes whoever holds a running approvals delegation from the
-- stored or the new assignee. On update the status moves, due_at, first_pass and approved_at are judged
-- again by private.guard_tasks against the locked stored row (L-3); this check stays for inserts, and on
-- updates as a second, earlier layer.
create or replace function public.can_write_task(p_id uuid, p_department_id uuid, p_brand_id uuid,
                                                 p_project_id uuid, p_milestone_id uuid, p_unit_id uuid,
                                                 p_assignee_id uuid, p_reviewer_id uuid,
                                                 p_status public.task_status, p_first_pass boolean,
                                                 p_approved_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select ((me.id is distinct from p_assignee_id and me.id is distinct from old.assignee_id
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
  'New task row: parents agree; BH; DMH, OH, TL in scope; the brand''s AM; own task; assignee or reviewer with scope unchanged; the assignee side (the assignee or its approvals delegate, P1-T04m M-1) never approves, closes or cancels (R2-M1); a named reviewer may approve the assignee''s tasks (R2-L1). Status moves and frozen columns on update: trigger guard_tasks.';

-- =====================================================================================================
-- C. Handoffs (R2-L2): public.can_write_handoff, same signature as 02b
-- =====================================================================================================
-- Unchanged from P1-T04 round 2: the requester is the caller on insert and never changes; filed by a
-- Tasks-and-projects writer role (QA D-3); the task and brand parents; BH and OH write any departments,
-- a request comes from my department, other writers keep the scope unchanged.
-- Changed (P1-T04m): see the header. A receiving-side act is a status change or a change of accepted_by
-- or accepted_at; it is decided on the STORED row (old.to_department_id), with both departments unchanged
-- in the same write, by the receiving side, never the requester or the requester's delegate; the status
-- moves only requested -> accepted | declined and accepted -> done. The departments change only while the
-- stored handoff is requested.
-- Round 2: "the requester's delegate" is someone holding a running delegation from the requester that
-- covers approvals (R2-L5 narrowed; a remarks or alerts delegation no longer blocks a receiver). The
-- status moves, the departments rule and accepted_by / accepted_at are judged again by
-- private.guard_handoffs against the locked stored row, which also writes accepted_at and accepted_by.
create or replace function public.can_write_handoff(p_id uuid, p_from uuid, p_to uuid, p_brand_id uuid,
                                                    p_task_id uuid, p_requested_by uuid,
                                                    p_status public.handoff_status, p_accepted_by uuid,
                                                    p_accepted_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select ((old.id is null and p_requested_by = me.id)
            or (old.id is not null and p_requested_by is not distinct from old.requested_by))
       and (old.id is not null
            or (p_status is not distinct from 'requested' and p_accepted_by is null and p_accepted_at is null
                and me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'account_manager',
                                'team_lead', 'employee')))
       and (old.id is null
            or (p_status is not distinct from old.status
                and p_accepted_by is not distinct from old.accepted_by
                and p_accepted_at is not distinct from old.accepted_at)
            or ((p_status is not distinct from old.status
                 or (old.status is not distinct from 'requested' and p_status in ('accepted', 'declined'))
                 or (old.status is not distinct from 'accepted' and p_status is not distinct from 'done'))
                and (p_from, p_to) is not distinct from (old.from_department_id, old.to_department_id)
                and old.requested_by is distinct from me.id
                and not public.delegated_to_me(old.requested_by, 'approvals')
                and (p_accepted_by is not distinct from old.accepted_by or p_accepted_by = me.id)
                and (me.role = 'business_head'
                     or (me.role = 'team_lead' and old.to_department_id = any (private.department_ids(true)))
                     or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                         and old.to_department_id = any (private.work_department_ids())))))
       and (old.id is null
            or (p_from, p_to) is not distinct from (old.from_department_id, old.to_department_id)
            or old.status is not distinct from 'requested')
       and ((old.id is not null and (old.task_id, old.brand_id) is not distinct from (p_task_id, p_brand_id))
            or ((p_task_id is null or public.can_see_task(p_task_id))
                and (p_brand_id is null
                     or exists (select 1 from public.tasks t where t.id = p_task_id and t.brand_id = p_brand_id)
                     or public.can_see_brand_work(p_brand_id, null))))
       and (me.role in ('business_head', 'operations_head')
            or (p_id is null and p_requested_by = me.id
                and (p_from = any (private.department_ids(true)) or p_from = any (private.work_department_ids())))
            or (old.id is not null
                and (old.from_department_id, old.to_department_id, old.brand_id, old.task_id, old.requested_by)
                    is not distinct from (p_from, p_to, p_brand_id, p_task_id, p_requested_by)
                and public.can_edit_handoff_for(old.from_department_id, old.to_department_id, old.requested_by)))
    from private.me() me
    left join public.handoffs old on old.id = p_id), false);
$$;
comment on function public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz) is
  'New handoff row: filed requested by a Tasks-and-projects writer role in my own name, requester frozen; readable task, agreeing brand; BH, OH; a request from my department; others keep the scope; status, accepted_by and accepted_at only by the receiving side of the stored to-department (never the requester or its approvals delegate), requested -> accepted | declined, accepted -> done, departments unchanged in that write and changed only while requested (P1-T04m R2-L2). Stored-row checks and accepted_at / accepted_by: trigger guard_handoffs.';

-- =====================================================================================================
-- D. Performance reviews (R2-M2)
-- =====================================================================================================
-- public.can_write_performance_review, same signature as 02b. Unchanged: HR (never on its own review,
-- reviewer never the person); the stored reviewer (reviewer roles) or a Team Lead above the person,
-- with person and reviewer unchanged; the person reviewed on a submitted or acknowledged review. Added:
-- whenever the person or the reviewer is set (insert) or changed, the reviewer is one
-- private.can_be_performance_reviewer accepts. As USING (the stored values) the pair is unchanged, so
-- this only judges new values.
create or replace function public.can_write_performance_review(p_id uuid, p_person_id uuid, p_reviewer_id uuid,
                                                               p_status public.perf_review_status) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select ((me.role = 'hr'
             and p_person_id is distinct from me.id and old.person_id is distinct from me.id
             and p_reviewer_id is distinct from p_person_id)
            or (old.id is not null
                and old.person_id = p_person_id and old.reviewer_id is not distinct from p_reviewer_id
                and ((p_reviewer_id = me.id
                      and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'))
                     or (me.role = 'team_lead' and p_person_id <> me.id and public.in_line_of(p_person_id))
                     or (p_person_id = me.id
                         and old.status in ('submitted', 'acknowledged') and p_status in ('submitted', 'acknowledged')))))
       and ((old.id is not null
             and (old.person_id, old.reviewer_id) is not distinct from (p_person_id, p_reviewer_id))
            or private.can_be_performance_reviewer(p_reviewer_id, p_person_id))
    from private.me() me
    left join public.performance_reviews old on old.id = p_id), false);
$$;
comment on function public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status) is
  'HR (not on its own review); the reviewer or a TL above the person (person and reviewer unchanged); the employee acknowledging; a reviewer named or changed must be able to review the person (P1-T04m R2-M2). Statuses and columns: trigger guard_performance_reviews.';

-- Insert: HR (through can_write_performance_review with no stored row: never a review of itself, a
-- reviewer who may review the person), as a draft that has not been completed.
alter policy performance_reviews_insert on public.performance_reviews
  with check (status = 'draft' and completed_at is null
              and (select public.can_write_performance_review(null, person_id, reviewer_id, status)));

-- The before-update guard, replaced with the same name, trigger, language (invoker) and settings.
-- For authenticated callers only (definer code and the service role are not bound; P1-T04b's submit and
-- acknowledge RPCs are definer):
--   * the person reviewed changes only the status, from submitted to acknowledged, and nothing else
--     (as in P1-T04 round 2);
--   * nobody else moves a review to or from acknowledged, and an acknowledged review is final;
--   * draft -> submitted and submitted -> draft only by the stored reviewer; no other status value;
--   * once submitted: person, reviewer, cycle, due_on, kpi_snapshot and completed_at are frozen for
--     everyone; score, strengths and improvements stay the stored reviewer's.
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
  return new;
end $$;
comment on function private.guard_performance_reviews() is
  'performance_reviews (P1-T04 round 2 M-3, P1-T04m R2-M2): the subject only acknowledges a submitted review; only the reviewer submits or reopens; acknowledged is final; after submission person, reviewer, cycle, due_on, kpi_snapshot, completed_at frozen and score and comments the reviewer''s.';
revoke all on function private.guard_performance_reviews() from public, anon, authenticated;

-- =====================================================================================================
-- E. Task reviews (round 2, M-1): public.can_review, same signature as 02b
-- =====================================================================================================
-- Unchanged from P1-T04 round 2: the record types with a review flow; never the subject of the work; the
-- reviewer roles, a unit head or the BH above the subject, or the reviewer named on the task. Added: on a
-- task, never someone holding a running approvals delegation from its assignee (the assignee side of
-- M-1). Only tasks, as the brief scopes it; the other record types keep P1-T04's rule (the same class for
-- content and studio owners is listed for P1-T04b).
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
  'Reviews: record types with a review flow; never the subject of the work, nor on a task the assignee''s approvals delegate (P1-T04m M-1); TL, AM, a unit head or BH above the subject, or the reviewer named on the task.';

-- =====================================================================================================
-- F. The task guard (round 2: L-3, M-1, due_at): private.guard_tasks, BEFORE INSERT OR UPDATE
-- =====================================================================================================
-- Invoker, for signed-in callers only (see the header); a signed-in caller with no person record is held
-- to the assignee side's rules. It fires after _stamp_actor (trigger names sort
-- '_' first) and only on rows the caller may update (tasks_update USING); tasks_update WITH CHECK
-- (can_write_task) runs after it, on the row it returns. OLD is the row as locked by this write, so an
-- overlapping write cannot make it judge a stale row (L-3).
--   insert: closed_at and reviewed_at are derived from the filed status (now() for closed, resp.
--           approved or changes_requested; otherwise empty), whatever was sent;
--   update: the status moves of the header, per actor; the assignee side keeps due_at, first_pass and
--           approved_at; closed_at is written on the move to closed and reviewed_at at the first review
--           decision, and neither changes otherwise.
create or replace function private.guard_tasks() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
  assignee_side boolean;
  mv text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.closed_at := case when new.status = 'closed' then now() end;
    new.reviewed_at := case when new.status in ('approved', 'changes_requested') then now() end;
    return new;
  end if;
  me := public.current_person_id();
  -- A signed-in caller with no person record reaches a task only through a policy no migration grants
  -- (P1-T05's audit probe adds one); it is held to the assignee's rules, the narrowest, rather than refused
  -- outright, so such a probe's plain edit still reaches the audit trigger.
  assignee_side := me is null
                   or me in (old.assignee_id, new.assignee_id)
                   or public.delegated_to_me(old.assignee_id, 'approvals')
                   or public.delegated_to_me(new.assignee_id, 'approvals');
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
  return new;
end $$;
comment on function private.guard_tasks() is
  'tasks (P1-T04m round 2: L-3, M-1, due_at): status moves per actor judged on the locked stored row; the assignee side (assignee or approvals delegate) keeps due_at, first_pass, approved_at; closed_at and reviewed_at written by the database on their move only.';
revoke all on function private.guard_tasks() from public, anon, authenticated;
create trigger guard_tasks before insert or update on public.tasks
  for each row execute function private.guard_tasks();

-- =====================================================================================================
-- G. The handoff guard (round 2: L-2, and R2-L2 on the stored row): private.guard_handoffs, BEFORE UPDATE
-- =====================================================================================================
-- Invoker, signed-in callers only, as guard_tasks; a caller with no person record is refused, since an
-- acceptance names a person. Who may act stays in can_write_handoff; here, against
-- OLD as locked by this write:
--   * the status moves only requested -> accepted | declined and accepted -> done;
--   * the departments change only while the handoff is requested;
--   * the move to accepted writes accepted_at = now() and accepted_by = the caller (a different
--     accepted_by sent with it is refused; any accepted_at sent is replaced);
--   * at any other write accepted_by and accepted_at keep their stored values.
-- Inserts are left to handoffs_insert, which files a handoff only as requested with both empty.
create or replace function private.guard_handoffs() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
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
  return new;
end $$;
comment on function private.guard_handoffs() is
  'handoffs (P1-T04m round 2: L-2): status moves and the departments rule on the locked stored row; accepted_at and accepted_by written by the database on the move to accepted, frozen otherwise.';
revoke all on function private.guard_handoffs() from public, anon, authenticated;
create trigger guard_handoffs before update on public.handoffs
  for each row execute function private.guard_handoffs();

-- =====================================================================================================
-- H. Grants of the replaced public helpers (create or replace keeps them; restated as in 02b)
-- =====================================================================================================
revoke all on function
  public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz),
  public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status),
  public.can_review(text, uuid)
  from public, anon;
grant execute on function
  public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz),
  public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status),
  public.can_review(text, uuid)
  to authenticated, service_role;
