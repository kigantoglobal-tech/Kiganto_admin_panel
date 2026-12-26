-- P4-T10: the numbers of the home pages and the records behind each (docs/02 F1, docs/04 §2, docs/09 §2).
-- No table, column or policy changes, and nobody reads more than before:
--
--   * every count is made of rows the caller may read: private.home_facts is security invoker, so RLS and the closed
--     columns decide (G-04). The few helpers that need the owner's rights ask first what the caller may see;
--   * private.home_tiles() says which role has which tile (docs/04 §2 and §3). A tile that is not the caller's gives
--     nothing at all, not even a 0;
--   * a number and its list come from the same facts, so the list always shows exactly what was counted.
--
-- A "tile" is a number, or one per key (a severity, a stage, a unit). To add one: a row in home_tiles, a branch in
-- home_facts, its words in web/src/components/home/tiles.ts and its check in supabase/tests/kpis/06_home.test.sql.
--
-- Whatever names a function or column of a later migration is plpgsql, which looks names up when it runs: this file sorts
-- before 20261226110000 (deliverables) and 20261226190000 (ad accounts).

create type private.home_fact as (
  key         text,
  record_type text,
  record_id   uuid,
  at          timestamptz,  -- what the list is sorted by: the due time, or since when it waits
  amount      bigint,       -- paise; percent for capacity and ad spend; empty where there is none
  missing     boolean,      -- it should have an amount or a reading and has none: said, never added as 0 (G-10)
  person_id   uuid          -- who has it, or who asked for it
);

-- roles   who has the tile
-- later   the table of a module without a page yet: until it holds a row the caller may see, the tile is left out
-- sort    'newest': the list starts with the newest; 'amount': with the highest; else with what waits longest
create function private.home_tiles() returns table (tile text, roles text[], later text, sort text)
  language sql immutable set search_path = public, pg_temp as $$
  with g (who, roles) as (values
    ('all', '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[]),
    ('not_admin', '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance}'),
    ('work', '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}'),
    ('top', '{founder,business_head}'),
    ('heads', '{digital_marketing_head,operations_head}'),
    ('quality', '{operations_head,team_lead}'),
    ('team', '{founder,business_head,digital_marketing_head,operations_head,team_lead}'),
    ('board', '{founder,business_head,digital_marketing_head,operations_head,sales_head,team_lead,hr}'),
    ('raises', '{digital_marketing_head,operations_head,sales_head,account_manager,team_lead}'),
    ('brands', '{digital_marketing_head,operations_head,account_manager,team_lead}'),
    ('clients', '{digital_marketing_head,account_manager}'),
    ('contracts', '{sales_head,account_manager}'),
    ('to_send', '{sales_head,account_manager,finance}'),
    ('proposals', '{sales_head,account_manager,sales_exec}'),
    ('calls', '{sales_exec,sales_ops,account_manager}'),
    ('follow', '{sales_exec,sales_ops}'),
    ('routing', '{sales_head,sales_ops}'),
    ('dmh', '{digital_marketing_head}'), ('team_lead', '{team_lead}'), ('sales_head', '{sales_head}'), ('sales_exec', '{sales_exec}'),
    ('hr', '{hr}'), ('talent', '{talent}'), ('finance', '{finance}'), ('admin', '{portal_admin}'))
  select t.tile, g.roles, t.later, t.sort
  from (values
    -- one's own
    ('my-open', 'all', null::text, null::text), ('my-overdue', 'all', null, null), ('my-due-today', 'all', null, null),
    ('my-due-week', 'all', null, null), ('my-waiting-approval', 'all', null, null), ('my-alerts', 'all', null, null),
    ('my-remarks', 'all', null, null), ('my-meetings', 'all', null, null), ('approvals', 'not_admin', null, null),
    -- the team
    ('team-overdue', 'team', null, null), ('team-review', 'team', null, null), ('blockers-age', 'work', null, null),
    ('handoffs-requested', 'work', null, null), ('handoffs-overdue', 'work', null, null),
    ('decisions-decider-overdue', 'top', null, null), ('decisions-others-overdue', 'top', null, null),
    ('decisions-owner-overdue', 'raises', null, null), ('board', 'board', null, null), ('board-missing-7d', 'board', null, null),
    ('weekly-summaries', 'team', null, null), ('capacity', 'team_lead', null, 'amount'), ('qc-waiting', 'quality', null, null),
    -- units, departments, the last 7 days
    ('unit-overdue', 'top', null, null), ('unit-alerts', 'top', null, null), ('unit-brands', 'top', null, null),
    ('unit-pipeline', 'top', null, null), ('unit-revenue', 'top', null, null), ('changes', 'top', null, 'newest'),
    ('dept-overdue', 'heads', null, null), ('dept-review', 'heads', null, null),
    ('dept-handoffs', 'heads', null, null), ('dept-alerts', 'heads', null, null),
    -- brands
    ('brands-health', 'clients', null, null), ('deliverables', 'brands', null, null), ('client-issues', 'brands', null, null),
    ('ad-spend', 'dmh', null, 'amount'), ('reports-due', 'clients', 'client_reports', null), ('renewals', 'contracts', null, null),
    -- sales and money
    ('pipeline', 'sales_head', null, null), ('calls-unowned', 'routing', null, null), ('my-calls', 'calls', null, null),
    ('proposals-waiting', 'proposals', null, null), ('sows-unsigned', 'contracts', null, null), ('my-leads', 'sales_exec', null, null),
    ('follow-ups', 'follow', null, null), ('leads-unrouted', 'routing', null, null), ('invoices-to-send', 'to_send', null, null),
    ('invoices-unpaid', 'finance', null, null), ('payments-month', 'finance', null, 'newest'),
    -- people
    ('joiners', 'hr', null, null), ('joiner-items', 'hr', null, null), ('people-changes', 'hr', null, null),
    ('leave-waiting', 'hr', null, null), ('hr-requests', 'hr', null, null), ('appraisals', 'hr', 'performance_reviews', null),
    ('requisitions', 'talent', null, null), ('candidates', 'talent', null, null), ('interviews', 'talent', null, null),
    ('people-setup', 'admin', null, null)
  ) t(tile, who, later, sort) join g on g.who = t.who;
$$;
comment on function private.home_tiles() is
  'P4-T10 (docs/04 §2 and §3): the numbers of the home pages: which roles have each, the table a tile of a module without a page waits for, and how its list is sorted.';

-- ---- Readings with the owner's rights ---------------------------------------------------------------------------
-- Each asks first what the caller may see. Three of them exist for speed: a policy that asks a function for every row
-- costs a second on a busy day, and the Founder and the Business Head read all of these (docs/04 §3).
-- The brands the caller may open, the rule of brands_select.
create function private.home_brands() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.id from public.brands b
  where (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
     or ((select public.my_role()) = 'account_manager' and b.account_manager_id = (select public.current_person_id()))
     or b.id in (select private.reach_brands());
$$;
comment on function private.home_brands() is 'P4-T10: the brands the caller can open, all at once, by the rule of the policy brands_select.';

-- This month's SOW lines of every brand the caller may open, as public.brand_deliverables gives them for one. The rule
-- for "behind" is that of deliverables.standing, worked out once per SOW instead of once per line (06_home compares them).
create function private.home_deliverables() returns table (id uuid, brand_id uuid, key text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := private.today();
  v_month date := date_trunc('month', private.today()::timestamp)::date;
  v_share numeric := 1 - alerts.num('deliverables_behind', 'pct', 20) / 100;
begin
  if not coalesce(public.my_role() <> 'sales_ops', false) then
    return;
  end if;
  return query
  with line as materialized (
    select m.id, m.brand_id, i.sow_id, m.planned_qty, m.delivered_qty, m.correction_qty, b.status,
           greatest(0, coalesce(m.delivered_qty, 0) + coalesce(m.correction_qty, 0)) as total
    from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id and i.archived_at is null
    join public.brands b on b.id = m.brand_id
    where m.month = v_month and m.brand_id in (select private.home_brands())
      and (m.planned_qty is distinct from 0 or coalesce(m.delivered_qty, 0) <> 0 or m.correction_qty is not null)
  ), sow as materialized (
    select s.id, s.brand_id, deliverables.running(s.id) as running from public.sows s where s.id in (select l.sow_id from line l)
  ), due as materialized (
    -- The share of the month that is due, the same for every line of a SOW.
    select s.*, deliverables.expected(1, s.running, v_month, v_today) as share from sow s
  )
  select l.id, l.brand_id,
         case when extract(day from v_today) > 15 and v_today <@ d.running and l.status in ('active', 'onboarding', 'notice')
                   and l.total < l.planned_qty * d.share * v_share then 'behind'
              when l.delivered_qty is null then 'not_counted'
              when l.planned_qty > 0 and l.total >= l.planned_qty then 'done' else 'open' end
  from line l join due d on d.id = l.sow_id and d.brand_id = l.brand_id;
end $$;
comment on function private.home_deliverables() is
  'P4-T10: this month''s deliverable lines of every brand the caller can open, by the rules of public.brand_deliverables: behind, open, done or not_counted. Not for Sales Ops (docs/04 §3 SOW). No prices.';

-- The units that work for a client brand the caller may open: a line that runs today of an active contract, as the KPI
-- DMH-01 counts. A Digital Marketing Head cannot read the contract itself, only that the service exists.
create function private.home_brand_units() returns table (brand_id uuid, unit_code text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as materialized (select work.local_date(now()) as day)
  select distinct c.brand_id, u.code
  from t cross join public.contracts c join public.brands b on b.id = c.brand_id and b.kind = 'client'
  join public.contract_services l on l.contract_id = c.id
  join public.services s on s.id = l.service_id join public.business_units u on u.id = s.unit_id
  where c.status = 'active' and c.start_on <= t.day and coalesce(c.end_on >= t.day, true)
    and coalesce(l.start_on <= t.day, true) and coalesce(l.end_on >= t.day, true) and c.brand_id in (select private.home_brands());
$$;
comment on function private.home_brand_units() is
  'P4-T10: which units work for which client brand today, for the brands the caller can open: an active contract''s line that runs today. No fees.';

-- The open blockers the caller may read, the rule of blockers_select.
create function private.home_blockers() returns table (id uuid, owner_id uuid, raised_by uuid, created_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.id, b.owner_id, b.raised_by, b.created_at from public.blockers b
  where b.status = 'open' and ((select public.is_top()) or public.can_see_blocker_for(b.task_id, b.project_id, b.brand_id, b.raised_by, b.owner_id));
$$;
comment on function private.home_blockers() is 'P4-T10: the open blockers the caller can read, by the rule of the policy blockers_select.';

-- Every open alert, and the fees of every running contract line: for the Founder and the Business Head, who read both.
create function private.home_top_alerts() returns table (id uuid, severity public.severity, department_id uuid, owner_id uuid, first_seen_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.severity, a.department_id, a.owner_id, a.first_seen_at from public.alerts a
  where (select public.is_top()) and a.state in ('open', 'acknowledged', 'snoozed');
$$;
comment on function private.home_top_alerts() is 'P4-T10: every open alert, for the Founder and the Business Head only (docs/04 §3 Alerts: R all).';
-- What a client pays a month for a contract is its own fee, or its lines when they add up to more (docs/02 F4). So a
-- running contract gives its running lines, and the part of its fee that is above their sum as a row of its own: with the
-- unit when every line is of that unit, else without one ("not split by service"). Added up, a contract is the higher of
-- the two and no rupee counts twice. missing: neither the contract nor the line has any fee.
create function private.home_top_fees()
  returns table (record_type text, id uuid, unit_id uuid, start_on date, monthly_fee bigint, missing boolean, account_manager_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as materialized (select work.local_date(now()) as day),
  c as materialized (
    select k.*, b.account_manager_id as manager from t cross join public.contracts k join public.brands b on b.id = k.brand_id and b.kind = 'client'
    where (select public.is_top()) and k.status = 'active' and k.start_on <= t.day and coalesce(k.end_on >= t.day, true)
  ), l as materialized (
    select x.contract_id, x.id, s.unit_id, x.start_on, x.monthly_fee, x.one_time_fee
    from t cross join public.contract_services x join c on c.id = x.contract_id join public.services s on s.id = x.service_id
    where coalesce(x.start_on <= t.day, true) and coalesce(x.end_on >= t.day, true)
  )
  select 'contract_service', l.id, l.unit_id, coalesce(l.start_on, c.start_on), l.monthly_fee,
         num_nonnulls(l.monthly_fee, l.one_time_fee, c.monthly_fee, c.one_time_fee) = 0, c.manager
  from l join c on c.id = l.contract_id
  union all
  select 'contract', c.id, a.unit_id, c.start_on, case when c.monthly_fee > a.sum then c.monthly_fee - a.sum end,
         num_nonnulls(c.monthly_fee, c.one_time_fee) = 0, c.manager
  from c cross join lateral (select count(*) as lines, coalesce(sum(l.monthly_fee), 0)::bigint as sum,
                                    case when count(distinct l.unit_id) = 1 then min(l.unit_id::text)::uuid end as unit_id
                             from l where l.contract_id = c.id) a
  where c.monthly_fee > a.sum or a.lines = 0;
$$;
comment on function private.home_top_fees() is
  'P4-T10 (docs/02 F4): the monthly fees of running client contracts, by line, and the part of a contract''s fee that no line has; each contract adds up to the higher of its fee and its lines. For the Founder and the Business Head only (docs/04 §6).';

-- Everything the caller can decide, by the function or policy that decides each kind. As the owner, because someone who
-- covers for a colleague may decide joiners they cannot otherwise read. Where no function answers and the condition stands
-- inside a trigger or the deciding function (decisions, SOWs, requisitions, who is barred from a milestone, which roles
-- decide no task) it is named here; 06_home tries every decision as every role, so a rule that changes there fails here.
--   Asked of nobody else: a task names its reviewer and is that person's, or whoever covers for them; a head could decide
--   nearly every task of their people, and those are "Reviews waiting". A task without a reviewer is everybody's who may.
--   A decision asked of the other of the two is a kind of its own, decision_other.
create function private.home_waiting() returns setof private.home_fact
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  me uuid := public.current_person_id();
  v_top boolean := coalesce(public.is_top(), false);
  v_reviews boolean := public.my_role() in ('business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee');
  v_for uuid[];
begin
  if me is null or public.my_role() = 'portal_admin' then
    return;
  end if;
  -- Me, and those whose approvals I cover today: known first, so that a policy is asked only about their records.
  v_for := me || array(select distinct d.from_person_id from public.delegations d where d.to_person_id = me and public.delegated_to_me(d.from_person_id, 'approvals'));
  return query
  -- guard_columns and decisions_update: only the Founder or the Business Head decides.
  select case when d.decider_id = any (v_for) then 'decision' else 'decision_other' end,
         'decision'::text, d.id, d.created_at, null::bigint, false, d.owner_id
  from public.decisions d where v_top and d.status = 'open' and public.can_raise_decision(d.owner_id, d.brand_id)
  union all
  select 'access_request', 'access_request', a.id, a.created_at, null, false, a.person_id
  from public.access_requests_overview() a where a.can_decide
  union all
  select 'setup_request', 'setup_request', s.id, s.created_at, null, false, s.person_id
  from public.setup_requests s where s.status = 'pending' and (public.setup_request_card(s.id) ->> 'can_decide')::boolean
  union all
  select 'joiner_setup', 'joiner_setup', j.id, coalesce(j.submitted_at, j.created_at), null, false, coalesce(j.submitted_by, j.created_by)
  from public.joiner_setups j where j.status = 'submitted' and (public.joiner_sheet_review(j.id) ->> 'can_decide')::boolean
  union all
  -- approve_sow and decide_requisition: the Business Head and the Founder, nobody else.
  select 'sow', 'sow', s.id, coalesce(s.review_requested_at, s.updated_at), null, false, s.written_by
  from public.sows s where v_top and s.status = 'in_review'
  union all
  select 'requisition', 'requisition', r.id, r.created_at, null, false, r.requested_by
  from public.requisitions r where v_top and r.status = 'draft'
  union all
  select 'project', 'project', p.id, coalesce(p.waiting_since, p.updated_at), null, false, p.owner_id
  from public.projects p where p.status = 'awaiting_approval' and private.can_decide_proposal(p.id)
  union all
  select 'leave_request', 'leave_request', l.id, l.created_at, null, false, l.person_id
  from public.leave_requests l join public.leave_facts(array(select x.id from public.leave_requests x where x.status = 'pending' order by x.created_at)) f on f.id = l.id
  where f.can_decide
  union all
  select 'budget_plan', 'budget_plan', b.id, b.updated_at, null, false, b.created_by
  from public.budget_plans b
  where b.status = 'draft' and public.can_approve_budget_plan(b.brand_id)
  union all
  -- tech_milestones_flow and milestones_update.
  select 'milestone', 'milestone', m.id, m.updated_at, null, false, p.owner_id
  from public.milestones m join public.projects p on p.id = m.project_id
  where m.status = 'submitted' and private.accepts_milestones(p.id) and public.can_work_on_project(p.id)
    and (private.approves_own(me) or me <> all (coalesce(m.accept_barred_ids, '{}')))
  union all
  -- tasks_update; and work_tasks_flow: the Founder, sales, HR, Talent and Finance decide no task, also when one names them (D9, D13).
  select 'task_review', 'task', t.id, coalesce(t.submitted_at, t.updated_at), null, false, t.assignee_id
  from (select x.* from public.tasks x
        where v_reviews and x.status in ('submitted', 'under_review') and (x.reviewer_id is null or x.reviewer_id = any (v_for))
        offset 0) t
  where not private.worked_on_task(t.id, me)
    and public.can_write_task(t.id, t.department_id, t.brand_id, t.project_id, t.milestone_id, t.unit_id, t.assignee_id, t.reviewer_id, 'approved', t.first_pass, t.approved_at)
  union all
  select 'handoff', 'handoff', h.id, h.created_at, null, false, h.requested_by
  from public.handoffs h
  where h.status = 'requested' and public.can_edit_handoff_for(h.from_department_id, h.to_department_id, h.requested_by)
    and public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by, 'accepted', me, now());
end $$;
comment on function private.home_waiting() is
  'P4-T10: what the caller can decide now, for themself or someone they cover for, by the function or policy that decides each kind. 06_home compares it with what the database lets every role do.';

-- The name and page of a record as the KPI pages show them, for a record the caller may open.
create function private.home_record_card(p_type text, p_id uuid, out label text, out path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.can_see_record(p_type, p_id) then
    select c.label, c.path into label, path from kpi.record_card(p_type, p_id) c;
  end if;
end $$;
comment on function private.home_record_card(text, uuid) is
  'P4-T10: kpi.record_card for a record the caller can open (can_see_record); empty otherwise.';

-- ---- The facts --------------------------------------------------------------------------------------------------
create function private.home_facts(p_tile text) returns setof private.home_fact
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  me uuid := public.current_person_id();
  v_role text := public.my_role()::text;
  v_zone text := work.time_zone();
  v_today date := work.local_date(now());
  v_midnight timestamptz := (work.local_date(now()) + 1)::timestamp at time zone work.time_zone();
  v_monday date := private.this_monday();
  v_departments uuid[];
begin
  if me is null or not exists (select 1 from private.home_tiles() t where t.tile = p_tile and v_role = any (t.roles)) then
    return;
  end if;
  if p_tile like 'dept-%' then
    v_departments := array(select private.reach_work_departments());
  end if;
  case p_tile

    -- ---- one's own ----
    when 'my-open', 'my-overdue', 'my-due-today', 'my-due-week', 'my-waiting-approval' then
      return query
      select null::text, 'task'::text, t.id, t.due_at, null::bigint, false, t.assigned_by
      from public.tasks t
      where t.assignee_id = me and t.status not in ('approved', 'closed', 'cancelled')
        and case p_tile when 'my-overdue' then t.due_at < now()
                        when 'my-due-today' then t.due_at >= now() and t.due_at < v_midnight
                        when 'my-due-week' then t.due_at >= v_midnight and t.due_at < (v_monday + 7)::timestamp at time zone v_zone
                        when 'my-waiting-approval' then t.status in ('submitted', 'under_review')
                        else true end;
    when 'my-alerts' then
      return query
      select a.severity::text, 'alert'::text, a.id, a.first_seen_at, null::bigint, false, null::uuid
      from public.alerts a where a.owner_id = me and a.state in ('open', 'acknowledged', 'snoozed');
    when 'my-remarks' then
      return query
      select case when t.due_at < now() then 'late' else 'waiting' end, 'thread'::text, t.id, coalesce(t.due_at, t.created_at),
             null::bigint, false, t.created_by
      from public.threads t where t.assignee_id = me and t.status in ('open', 'reopened');
    when 'my-meetings' then
      return query
      select case when m.starts_at < v_midnight then 'today' else 'later' end, 'meeting'::text, m.id, m.starts_at, null::bigint, false, m.organizer_id
      from public.meetings m
      where m.ends_at > now() and m.starts_at < v_midnight + interval '6 days' and m.status is distinct from 'cancelled'
        and (m.organizer_id = me or exists (select 1 from public.meeting_participants p
                                            where p.meeting_id = m.id and p.person_id = me and p.removed_at is null
                                              and p.response is distinct from 'declined'));

    -- ---- what waits for my decision ----
    when 'approvals' then
      return query select w.* from private.home_waiting() w;

    -- ---- the team ----
    when 'team-overdue', 'team-review' then
      return query
      select null::text, 'task'::text, t.id, case when p_tile = 'team-review' then coalesce(t.submitted_at, t.due_at) else t.due_at end,
             null::bigint, false, t.assignee_id
      from public.tasks t
      where t.assignee_id <> me
        and case p_tile when 'team-overdue' then t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled')
                        else t.status in ('submitted', 'under_review') end;
    when 'blockers-age' then
      return query
      select case when x.age <= 2 then 'days_0_2' when x.age <= 7 then 'days_3_7' else 'days_8_more' end, 'blocker'::text, b.id, b.created_at,
             null::bigint, false, coalesce(b.owner_id, b.raised_by)
      from private.home_blockers() b cross join lateral (select v_today - work.local_date(b.created_at) as age) x;
    when 'handoffs-requested', 'handoffs-overdue' then
      return query
      select null::text, 'handoff'::text, h.id, h.due_on::timestamp at time zone v_zone, null::bigint, false, h.requested_by
      from public.handoffs h
      where case p_tile when 'handoffs-requested' then h.status = 'requested'
                        else h.status in ('requested', 'accepted') and h.due_on < v_today end;
    when 'decisions-decider-overdue', 'decisions-others-overdue', 'decisions-owner-overdue' then
      return query
      select null::text, 'decision'::text, d.id, d.required_by::timestamp at time zone v_zone, null::bigint, false,
             case when p_tile = 'decisions-decider-overdue' then d.owner_id else d.decider_id end
      from public.decisions d
      where d.status = 'open' and d.required_by < v_today
        and case p_tile when 'decisions-decider-overdue' then d.decider_id = me
                        when 'decisions-owner-overdue' then d.owner_id = me
                        else d.decider_id is distinct from me end;
    when 'board' then
      return query
      select b.status, 'person'::text, b.person_id, coalesce(b.submitted_at, b.day::timestamp at time zone v_zone), null::bigint, false, null::uuid
      from public.daily_update_board(v_today, v_today) b
      where b.person_id <> me and b.status in ('submitted', 'late', 'due', 'missing');
    when 'board-missing-7d' then
      return query
      select null::text, 'person'::text, b.person_id, b.day::timestamp at time zone v_zone, null::bigint, false, null::uuid
      from public.daily_update_board(v_today - 6, v_today) b where b.person_id <> me and b.status = 'missing';
    -- As the alert weekly_summary_missing: active departments led by a Team Lead, for the summary due this week.
    when 'weekly-summaries' then
      return query
      select case when s.submitted_at is not null then case when s.is_late then 'late' else 'submitted' end
                  when now() <= x.due then 'due' else 'missing' end,
             'department'::text, d.id, coalesce(s.submitted_at, x.due), null::bigint, false, d.lead_person_id
      from public.departments d cross join (select work.weekly_summary_due(v_monday) as due) x
      join public.people p on p.id = d.lead_person_id and p.role = 'team_lead' and p.employment_status <> 'exited'
      left join public.department_summaries s on s.department_id = d.id and s.week_start = v_monday
      where coalesce(d.active, true) and public.can_see_department_summary(d.id)
        and (s.submitted_at is not null or d.created_at < x.due);
    -- Open effort points against the week's capacity, by the points and the limit of the alert capacity_overload.
    when 'capacity' then
      return query
      select case when x.pct is null then 'not_set'
                  when x.pct > coalesce((select (r.params ->> 'pct')::numeric from public.alert_rules r where r.code = 'capacity_overload'), 120) then 'over'
                  when x.pct > 100 then 'near' else 'room' end,
             'person'::text, p.id, null::timestamptz, x.pct, x.pct is null, null::uuid
      from public.people p
      cross join lateral (
        select round(100 * coalesce(sum(case t.effort when 'xs' then 1 when 's' then 2 when 'm' then 3 when 'l' then 5 when 'xl' then 8 else 0 end), 0)::numeric
                     / nullif(p.capacity_points_per_week, 0))::bigint as pct
        from public.tasks t where t.assignee_id = p.id and t.status not in ('draft', 'approved', 'closed', 'cancelled')) x
      where p.id in (select private.reach_line_people()) and p.id <> me and p.employment_status <> 'exited' and p.role in ('team_lead', 'employee');
    when 'qc-waiting' then
      return query
      select 'studio'::text, 'studio_item'::text, s.id, s.due_on::timestamp at time zone v_zone, null::bigint, false, s.owner_id
      from public.studio_items s where s.stage = 'internal_review'
      union all
      select 'content', 'content_item', c.id, c.planned_publish_at, null, false, c.owner_id
      from public.content_items c where c.status = 'internal_review' and c.qc_passed_at is null;

    -- ---- units; 'other' is what belongs to none of the four ----
    when 'unit-overdue' then
      return query
      select case when u.code in ('agency', 'studio', 'ai_studio', 'tech') then u.code else 'other' end, 'task'::text, t.id, t.due_at,
             null::bigint, false, t.assignee_id
      from public.tasks t left join public.business_units u on u.id = t.unit_id
      where t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled');
    when 'unit-alerts' then
      return query
      select case when u.code in ('agency', 'studio', 'ai_studio', 'tech') then u.code else 'other' end || ':' || a.severity, 'alert'::text, a.id,
             a.first_seen_at, null::bigint, false, a.owner_id
      from private.home_top_alerts() a left join public.departments d on d.id = a.department_id left join public.business_units u on u.id = d.unit_id;
    -- As the KPIs FND-03 and DMH-01: active client brands. A health call older than 8 days is not reviewed. A brand two
    -- units work for is in both cards; one no unit has a running contract line for is 'other'.
    when 'unit-brands' then
      return query
      select case when n.unit_code in ('agency', 'studio', 'ai_studio', 'tech') then n.unit_code else 'other' end || ':'
               || case when b.health is null or b.health_updated_at is null or b.health_updated_at < now() - interval '8 days'
                       then 'not_reviewed' else b.health::text end,
             'brand'::text, b.id, coalesce(b.health_since, b.health_updated_at), null::bigint, false, b.account_manager_id
      from public.brands b left join private.home_brand_units() n on n.brand_id = b.id
      where b.kind = 'client' and b.status in ('active', 'notice');
    -- The deals of FND-04. A deal that needs two units is in both, with its whole expected value: nobody split it.
    -- TODO(user question, 2026-12-26): or should the owner of the deal split it?
    when 'unit-pipeline' then
      return query
      select k.code, 'opportunity'::text, o.id, o.stage_entered_at, o.expected_monthly_value, o.expected_monthly_value is null, o.owner_id
      from public.opportunities o left join public.brands b on b.id = o.brand_id
      cross join lateral (
        select coalesce(array_agg(distinct u.code), '{other}') as codes
        from public.services s join public.business_units u on u.id = s.unit_id and u.code in ('agency', 'studio', 'ai_studio', 'tech')
        where s.code = any (o.services_interested)) c
      cross join lateral unnest(c.codes) k(code)
      where o.duplicate_of is null and coalesce(b.kind, 'client') = 'client' and o.won_at is null
        and o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment');
    -- The monthly fees of running client contracts (home_top_fees): by line, and what no line has.
    -- TODO(user question, 2026-12-26): is "revenue booked" the monthly fees, or also one-time fees?
    when 'unit-revenue' then
      return query
      select case when u.code in ('agency', 'studio', 'ai_studio', 'tech') then u.code else 'other' end, l.record_type, l.id,
             l.start_on::timestamp at time zone v_zone, l.monthly_fee, l.missing, l.account_manager_id
      from private.home_top_fees() l left join public.business_units u on u.id = l.unit_id;

    -- ---- the departments the caller oversees, side by side (docs/04 §2) ----
    when 'dept-overdue', 'dept-review' then
      return query
      select d.code, 'task'::text, t.id, case when p_tile = 'dept-review' then coalesce(t.submitted_at, t.due_at) else t.due_at end,
             null::bigint, false, t.assignee_id
      from public.tasks t join public.departments d on d.id = t.department_id
      where t.department_id = any (v_departments)
        and case p_tile when 'dept-overdue' then t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled')
                        else t.status in ('submitted', 'under_review') end;
    when 'dept-handoffs' then
      return query
      select d.code, 'handoff'::text, h.id, h.due_on::timestamp at time zone v_zone, null::bigint, false, h.requested_by
      from public.handoffs h join public.departments d on d.id = h.to_department_id
      where h.to_department_id = any (v_departments) and h.status = 'requested';
    when 'dept-alerts' then
      return query
      select d.code, 'alert'::text, a.id, a.first_seen_at, null::bigint, false, a.owner_id
      from public.alerts a join public.departments d on d.id = a.department_id
      where a.department_id = any (v_departments) and a.state in ('open', 'acknowledged', 'snoozed');

    -- ---- the last 7 days, today included ----
    when 'changes' then
      return query
      select 'brand_health'::text, 'brand'::text, b.id, b.health_since, null::bigint, false, b.account_manager_id
      from public.brands b
      where b.kind = 'client' and b.status <> 'churned' and b.health in ('amber', 'red') and b.health_since >= v_midnight - interval '7 days'
      union all
      select 'deal_won', 'opportunity', o.id, o.won_at, o.expected_monthly_value, o.expected_monthly_value is null, o.owner_id
      from public.opportunities o left join public.brands b on b.id = o.brand_id
      where o.won_at >= v_midnight - interval '7 days' and o.duplicate_of is null and coalesce(b.kind, 'client') = 'client'
      union all
      select 'deal_lost', 'opportunity', o.id, h.at, o.expected_monthly_value, o.expected_monthly_value is null, o.owner_id
      from public.opportunities o
      join lateral (select max(x.changed_at) as at from public.opportunity_stage_history x
                    where x.opportunity_id = o.id and x.to_stage = 'lost') h on h.at >= v_midnight - interval '7 days'
      left join public.brands b on b.id = o.brand_id
      where o.stage = 'lost' and o.duplicate_of is null and coalesce(b.kind, 'client') = 'client'
      union all
      select 'contract_signed', 'contract', c.id, c.signed_on::timestamp at time zone v_zone, greatest(c.monthly_fee, l.monthly),
             num_nonnulls(c.monthly_fee, c.one_time_fee, l.monthly, l.once) = 0, b.account_manager_id
      from public.contracts_public c join public.brands b on b.id = c.brand_id and b.kind = 'client'
      cross join lateral (select sum(x.monthly_fee)::bigint as monthly, sum(x.one_time_fee) as once
                          from public.contract_services_public x where x.contract_id = c.id and coalesce(x.end_on >= v_today, true)) l
      where c.signed_on between v_today - 6 and v_today and c.status <> 'cancelled'
      union all
      select 'contract_ended', 'contract', c.id, c.end_on::timestamp at time zone v_zone, greatest(c.monthly_fee, l.monthly),
             num_nonnulls(c.monthly_fee, c.one_time_fee, l.monthly, l.once) = 0, b.account_manager_id
      from public.contracts_public c join public.brands b on b.id = c.brand_id and b.kind = 'client'
      cross join lateral (select sum(x.monthly_fee)::bigint as monthly, sum(x.one_time_fee) as once
                          from public.contract_services_public x where x.contract_id = c.id and coalesce(x.end_on >= c.end_on, true)) l
      where c.end_on between v_today - 7 and v_today - 1 and c.status in ('active', 'paused', 'ended')
      union all
      select 'milestone_missed', 'milestone', m.id, m.due_on::timestamp at time zone v_zone, null, false, p.owner_id
      from public.milestones m join public.projects p on p.id = m.project_id
      where m.due_on between v_today - 7 and v_today - 1 and m.status not in ('accepted', 'cancelled') and p.status not in ('done', 'cancelled', 'on_hold')
      union all
      select 'incident', 'incident', i.id, i.started_at, null, false, p.owner_id
      from public.incidents i join public.projects p on p.id = i.project_id
      where i.started_at >= v_midnight - interval '7 days' and i.severity in ('critical', 'high')
      union all
      select 'decision_made', 'decision', d.id, d.decided_at, null, false, d.decider_id
      from public.decisions d where d.status = 'decided' and d.decided_at >= v_midnight - interval '7 days'
      union all
      select 'person_joined', 'person', p.id, p.joined_on::timestamp at time zone v_zone, null, false, p.manager_id
      from public.people p where p.joined_on between v_today - 6 and v_today and p.employment_status <> 'exited'
      union all
      select 'person_left', 'person', p.id, p.exit_on::timestamp at time zone v_zone, null, false, p.manager_id
      from public.people p where p.exit_on between v_today - 6 and v_today;

    -- ---- brands. The Account Manager: the brands they manage. The Digital Marketing Head: those with an Agency line ----
    when 'brands-health' then
      return query
      select case when b.health is null or b.health_updated_at is null or b.health_updated_at < now() - interval '8 days'
                  then 'not_reviewed' else b.health::text end,
             'brand'::text, b.id, coalesce(b.health_since, b.health_updated_at), null::bigint, false, b.account_manager_id
      from public.brands b
      where b.kind = 'client' and b.status in ('onboarding', 'active', 'notice')
        and (v_role <> 'account_manager' or b.account_manager_id = me)
        and (v_role <> 'digital_marketing_head'
             or b.id in (select n.brand_id from private.home_brand_units() n where n.unit_code = 'agency'));
    when 'deliverables' then
      return query
      select d.key, 'monthly_deliverable'::text, d.id, null::timestamptz, null::bigint, d.key = 'not_counted', b.account_manager_id
      from private.home_deliverables() d join public.brands b on b.id = d.brand_id
      where v_role <> 'account_manager' or b.account_manager_id = me;
    when 'client-issues' then
      return query
      select case when i.status = 'responded' then 'answered' when i.due_at < now() then 'late' else 'open' end, 'client_issue'::text, i.id,
             coalesce(i.due_at, i.raised_on), null::bigint, false, i.owner_id
      from public.client_issues i join public.brands b on b.id = i.brand_id
      where i.status in ('open', 'responded') and (v_role <> 'account_manager' or b.account_manager_id = me);
    -- Active contracts that renew within the days of the alert renewal_due, and those whose day went by.
    when 'renewals' then
      return query
      select case when c.renewal_on < v_today then 'past' else 'soon' end, 'contract'::text, c.id, c.renewal_on::timestamp at time zone v_zone,
             null::bigint, false, b.account_manager_id
      from public.contracts c join public.brands b on b.id = c.brand_id
      where b.kind = 'client' and b.status <> 'churned' and c.status = 'active'
        and c.renewal_on <= v_today + coalesce((select (r.params ->> 'days')::int from public.alert_rules r where r.code = 'renewal_due'), 30);
    when 'reports-due' then
      return query
      select case when r.due_at < now() then 'late' else 'soon' end, 'client_report'::text, r.id, r.due_at, null::bigint, false, b.account_manager_id
      from public.client_reports r join public.brands b on b.id = r.brand_id
      where r.sent_at is null and b.kind = 'client' and b.status <> 'churned' and r.due_at < v_midnight + interval '6 days';
    -- Today's spend against the daily cap, by the one definition of the Ads pages and alerts (public.ads_accounts). An
    -- account not read for 3 hours is said, never judged on an old number. The amount is percent of the cap.
    when 'ad-spend' then
      return query
      select case when a.connection_status <> 'connected' then 'not_connected' when a.daily_cap is null then 'no_cap'
                  when s.spend_today is null or not s.fresh then 'not_read' else coalesce(s.cap_state, 'within') end,
             'ad_account'::text, a.id, s.spend_at, floor(s.cap_pct)::bigint,
             a.connection_status = 'connected' and a.daily_cap is not null and (s.spend_today is null or not s.fresh), a.owner_id
      from public.ads_accounts() s join public.ad_accounts a on a.id = s.ad_account_id join public.brands b on b.id = a.brand_id
      where a.archived_at is null and b.status <> 'churned';

    -- ---- sales and money ----
    -- The open deals of /sales, by stage.
    when 'pipeline' then
      return query
      select o.stage::text, 'opportunity'::text, o.id, o.stage_entered_at, o.expected_monthly_value, o.expected_monthly_value is null, o.owner_id
      from public.opportunities o
      where o.duplicate_of is null
        and o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment', 'sow', 'onboarding');
    -- The next 7 days, and earlier calls nobody recorded, as /sales shows them.
    when 'calls-unowned' then
      return query
      select null::text, 'call'::text, c.id, c.scheduled_at, null::bigint, false, null::uuid
      from public.calls c
      where c.owner_id is null and c.opportunity_id is not null and c.status in ('scheduled', 'rescheduled')
        and c.scheduled_at < v_midnight + interval '6 days';
    when 'my-calls' then
      return query
      select case when c.scheduled_at < v_midnight then 'today' else 'later' end, 'call'::text, c.id, c.scheduled_at, null::bigint, false, null::uuid
      from public.calls c
      where c.owner_id = me and c.status in ('scheduled', 'rescheduled') and c.scheduled_at < v_midnight + interval '6 days';
    when 'proposals-waiting' then
      return query
      select case when p.follow_up_due_on < v_today then 'follow_up_late' else 'waiting' end, 'proposal'::text, p.id,
             coalesce(p.sent_at, p.updated_at), null::bigint, false, p.prepared_by
      from public.proposals p join public.opportunities o on o.id = p.opportunity_id
      where p.status = 'sent' and o.duplicate_of is null and o.stage not in ('lost', 'nurture');
    when 'sows-unsigned' then
      return query
      select s.status::text, 'sow'::text, s.id, s.updated_at, null::bigint, false, s.written_by
      from public.sows s where s.status in ('draft', 'in_review', 'approved', 'sent')
      union all
      select 'not_written', 'opportunity', o.id, o.won_at, null, false, o.account_manager_id
      from public.opportunities o
      where o.won_at is not null and o.stage in ('payment', 'sow') and o.duplicate_of is null
        and not exists (select 1 from public.sows s where s.opportunity_id = o.id);
    when 'my-leads' then
      return query
      select case when o.first_contacted_at is null and o.stage = 'lead' then 'not_contacted' else 'in_work' end, 'opportunity'::text, o.id,
             coalesce(o.owner_assigned_at, o.created_at), null::bigint, false, null::uuid
      from public.opportunities o
      where o.owner_id = me and o.duplicate_of is null
        and o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment', 'sow', 'onboarding');
    -- The Sales executive's own; Sales Ops keep the whole queue (SOP-04).
    when 'follow-ups' then
      return query
      select case when x.due < v_today then 'late' else 'today' end, 'opportunity'::text, o.id, x.due::timestamp at time zone v_zone,
             null::bigint, false, o.owner_id
      from public.opportunities o cross join lateral (select least(o.follow_up_on, o.next_action_due_on) as due) x
      where x.due <= v_today and o.duplicate_of is null and (v_role = 'sales_ops' or o.owner_id = me)
        and o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment', 'sow', 'onboarding');
    -- The routing queue of /sales.
    when 'leads-unrouted' then
      return query
      select null::text, 'opportunity'::text, o.id, o.created_at, null::bigint, false, null::uuid
      from public.opportunities o
      where o.stage in ('lead', 'contacted') and o.owner_id is null and o.duplicate_of is null and o.qualification is distinct from 'disqualified';
    when 'invoices-to-send' then
      return query
      select case when i.due_by < v_today then 'late' else 'due' end, 'contract'::text, i.contract_id, i.due_by::timestamp at time zone v_zone,
             null::bigint, false, b.account_manager_id
      from public.invoices_to_send() i join public.brands b on b.id = i.brand_id;
    -- What is still to be paid, as /billing: the total less what was received and the TDS withheld.
    when 'invoices-unpaid' then
      return query
      select case when i.due_on < v_today then 'overdue' else 'not_due' end, 'invoice'::text, i.id, i.due_on::timestamp at time zone v_zone,
             coalesce(i.total, i.amount + i.gst) - coalesce(p.got, 0), coalesce(i.total, i.amount + i.gst) is null, b.account_manager_id
      from public.invoices i join public.brands b on b.id = i.brand_id and b.kind = 'client'
      left join lateral (select sum(y.amount + coalesce(y.tds, 0))::bigint as got from public.payments y
                         where y.invoice_id = i.id and y.cancelled_at is null) p on true
      where i.status in ('sent', 'partially_paid') and i.kind <> 'credit_note';
    when 'payments-month' then
      return query
      select null::text, 'payment'::text, p.id, p.received_on::timestamp at time zone v_zone, p.amount, p.amount is null, null::uuid
      from public.payments p join public.invoices i on i.id = p.invoice_id join public.brands b on b.id = i.brand_id and b.kind = 'client'
      where p.cancelled_at is null and p.received_on >= date_trunc('month', v_today)::date
        and p.received_on < (date_trunc('month', v_today) + interval '1 month')::date;

    -- ---- people ----
    when 'joiners' then
      return query
      select j.status::text, 'joiner_setup'::text, j.id, j.joining_on::timestamp at time zone v_zone, null::bigint, false, j.manager_id
      from public.joiner_setups j where j.status in ('draft', 'submitted')
      union all
      select 'onboarding', 'person', p.id, p.joined_on::timestamp at time zone v_zone, null, false, p.manager_id
      from public.people p where p.employment_status = 'onboarding';
    when 'joiner-items' then
      return query
      select case when e.due_on < v_today then 'late' else 'open' end, 'joiner_item'::text, e.id, e.due_on::timestamp at time zone v_zone,
             null::bigint, false, e.owner_id
      from public.employee_onboarding_items e join public.people p on p.id = e.person_id and p.employment_status <> 'exited'
      where e.done_at is null;
    when 'people-changes' then
      return query
      select k.key, 'person'::text, p.id, k.on_day::timestamp at time zone v_zone, null::bigint, false, p.manager_id
      from public.people p
      cross join lateral (values
        ('on_notice', p.employment_status = 'notice', p.exit_on),
        ('leaving', p.employment_status <> 'notice' and p.exit_on between v_today and v_today + 30, p.exit_on),
        ('probation', p.probation_ends_on between v_today and v_today + 30, p.probation_ends_on),
        ('on_leave', p.employment_status = 'on_leave', null::date)) k(key, holds, on_day)
      where p.employment_status <> 'exited' and k.holds;
    when 'leave-waiting' then
      return query
      select case when l.from_date <= v_today then 'started' else 'waiting' end, 'leave_request'::text, l.id, l.created_at, null::bigint, false, l.person_id
      from public.leave_requests l where l.status = 'pending';
    when 'hr-requests' then
      return query
      select case when q.due_at < now() then 'late' else 'open' end, 'hr_request'::text, q.id, coalesce(q.due_at, q.created_at), null::bigint, false, q.person_id
      from public.hr_requests q where q.status in ('open', 'in_progress');
    -- The cycle whose reviews are due last.
    when 'appraisals' then
      return query
      select case when r.status = 'draft' and r.due_on < v_today then 'late' else r.status::text end, 'performance_review'::text, r.id,
             r.due_on::timestamp at time zone v_zone, null::bigint, false, r.reviewer_id
      from public.performance_reviews r
      where r.cycle = (select y.cycle from public.performance_reviews y order by y.due_on desc nulls last, y.created_at desc limit 1);
    when 'requisitions' then
      return query
      select r.status::text, 'requisition'::text, r.id, r.created_at, null::bigint, false, r.requested_by
      from public.requisitions r where r.status in ('draft', 'approved', 'open', 'on_hold');
    when 'candidates' then
      return query
      select c.stage::text, 'candidate'::text, c.id, coalesce(c.stage_at, c.created_at), null::bigint, false, c.owner_id
      from public.candidates c join public.requisitions r on r.id = c.requisition_id and r.status in ('approved', 'open', 'on_hold')
      where c.stage in ('sourced', 'screened', 'shortlisted', 'submitted', 'interview', 'offer', 'accepted');
    when 'interviews' then
      return query
      select case when i.status = 'waiting' then 'to_book' else 'booked' end, 'candidate'::text, i.candidate_id,
             coalesce(i.starts_at, i.wanted_by::timestamp at time zone v_zone, i.asked_at), null::bigint, false, i.organizer_id
      from public.hiring_interviews() i
      where i.status = 'waiting' or (i.status <> 'cancelled' and i.ends_at > now() and i.starts_at < v_midnight + interval '6 days');
    when 'people-setup' then
      return query
      select k.key, 'person'::text, p.id, p.joined_on::timestamp at time zone v_zone, null::bigint, false, null::uuid
      from public.people p
      cross join lateral (values
        ('not_signed_in', p.first_sign_in_at is null and coalesce(p.joined_on <= v_today, true)),
        ('no_department', p.department_id is null and p.role in ('team_lead', 'employee'))) k(key, holds)
      where p.employment_status <> 'exited' and k.holds;
  end case;
end $$;
comment on function private.home_facts(text) is
  'P4-T10: the records one home tile counts, as the caller may read them (security invoker, RLS). Nothing for a tile that is not of the caller''s role.';

-- ---- A record's name and page ---------------------------------------------------------------------------------------
-- As the caller. Only titles, no notes, no contact and no reason. An empty path: the record has no page of its own.
create function private.home_card(p_type text, p_id uuid, p_tile text, out label text, out path text)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  case p_type
    when 'alert' then
      select a.title, a.link_path || coalesce(case when a.link_path like '%?%' then '&' else '?' end || nullif(ltrim(a.link_query, '?'), ''), '')
        into label, path from public.alerts a where a.id = p_id;
    when 'department' then
      select d.name, case when p_tile = 'weekly-summaries' then '/updates/weekly' end into label, path from public.departments d where d.id = p_id;
    when 'person' then
      select coalesce(p.display_name, p.full_name), '/people/' || p.id into label, path from public.people p where p.id = p_id;
    when 'decision' then
      select d.title, '/decisions/' || d.id into label, path from public.decisions d where d.id = p_id;
    when 'monthly_deliverable' then
      select b.name || ' · ' || i.deliverable, '/brands/' || b.slug || '?line=' || i.id into label, path
      from public.monthly_deliverables m join public.brands b on b.id = m.brand_id join public.sow_items i on i.id = m.sow_item_id where m.id = p_id;
    when 'client_issue' then
      select b.name || ' · ' || left(i.summary, 100), '/brands/' || b.slug || '?issue=' || i.id into label, path
      from public.client_issues i join public.brands b on b.id = i.brand_id where i.id = p_id;
    when 'budget_plan' then
      select b.name || ' · ' || to_char(x.month, 'FMMonth YYYY'), '/brands/' || b.slug || '?tab=budget' into label, path
      from public.budget_plans x join public.brands b on b.id = x.brand_id where x.id = p_id;
    when 'contract' then
      select b.name || ' · contract ' || coalesce(c.number, '(no number)') || case when p_tile = 'unit-revenue' then ', not split by service' else '' end, '/brands/' || b.slug || '?tab=billing' into label, path
      from public.contracts c join public.brands b on b.id = c.brand_id where c.id = p_id;
    when 'contract_service' then
      select b.name || ' · ' || s.name, '/brands/' || b.slug || '?tab=billing' into label, path
      from public.contract_services l join public.contracts c on c.id = l.contract_id join public.brands b on b.id = c.brand_id
      join public.services s on s.id = l.service_id where l.id = p_id;
    when 'invoice' then
      select b.name || ' · invoice ' || coalesce(i.number, '(no number)'), '/billing/' || i.id into label, path
      from public.invoices i join public.brands b on b.id = i.brand_id where i.id = p_id;
    when 'payment' then
      select b.name || ' · payment for invoice ' || coalesce(i.number, '(no number)'), '/billing/' || i.id into label, path
      from public.payments p join public.invoices i on i.id = p.invoice_id join public.brands b on b.id = i.brand_id where p.id = p_id;
    -- With the deal or brand they belong to, which their own pages show around them.
    when 'proposal' then
      select o.company_name || ' · proposal version ' || x.version, '/sales/' || o.code into label, path
      from public.proposals x join public.opportunities o on o.id = x.opportunity_id where x.id = p_id;
    when 'call' then
      select coalesce(o.company_name || ' · ', b.name || ' · ', '') || case when c.kind in ('c1', 'c2') then upper(c.kind::text) || ' call' else replace(c.kind::text, '_', ' ') end,
             coalesce('/sales/' || o.code, '/brands/' || b.slug) into label, path
      from public.calls c left join public.opportunities o on o.id = c.opportunity_id left join public.brands b on b.id = c.brand_id where c.id = p_id;
    when 'sow' then
      -- One without a deal (an import) has no page that shows it.
      select coalesce(o.company_name || ' · ', b.name || ' · ', '') || 'SOW version ' || x.version, '/sales/' || o.code into label, path
      from public.sows x left join public.opportunities o on o.id = x.opportunity_id left join public.brands b on b.id = x.brand_id where x.id = p_id;
    when 'leave_request' then
      select coalesce(p.display_name, p.full_name) || ' · ' || to_char(l.from_date, 'FMDD Mon')
             || case when l.to_date <> l.from_date then ' to ' || to_char(l.to_date, 'FMDD Mon') else '' end, '/people?tab=leave' into label, path
      from public.leave_requests l join public.people p on p.id = l.person_id where l.id = p_id;
    when 'hr_request' then
      select 'Request of ' || coalesce(p.display_name, p.full_name), '/people?tab=hr-requests' into label, path
      from public.hr_requests q join public.people p on p.id = q.person_id where q.id = p_id;
    when 'joiner_item' then
      select coalesce(p.display_name, p.full_name) || ' · ' || e.item, '/people/' || p.id into label, path
      from public.employee_onboarding_items e join public.people p on p.id = e.person_id where e.id = p_id;
    when 'joiner_setup' then
      select coalesce(j.full_name, 'A new joiner'), '/people?tab=joiners&' || case when p_tile = 'approvals' then 'joiner_approval=' else 'joiner=' end || j.id
        into label, path from public.joiner_setups j where j.id = p_id;
      if label is null and p_tile = 'approvals' then
        -- Someone who covers for the approver reads the sheet only through its window.
        select r.v ->> 'full_name', '/people?tab=joiners&joiner_approval=' || p_id into label, path
        from (select public.joiner_sheet_review(p_id) as v) r where r.v is not null;
      end if;
    when 'setup_request' then
      select initcap(left(replace(s.kind::text, '_', ' '), 1)) || substr(replace(s.kind::text, '_', ' '), 2) || ' for ' || coalesce(p.display_name, p.full_name, 'a new joiner'),
             '/people?setup_request=' || s.id into label, path
      from public.setup_requests s left join public.people p on p.id = s.person_id where s.id = p_id;
      if label is null and p_tile = 'approvals' then
        select initcap(left(replace(r.v ->> 'kind', '_', ' '), 1)) || substr(replace(r.v ->> 'kind', '_', ' '), 2) || ' for ' || (r.v ->> 'joiner_name'),
               '/people?setup_request=' || p_id into label, path
        from (select public.setup_request_card(p_id) as v) r where r.v is not null;
      end if;
    when 'access_request' then
      select coalesce(p.display_name, p.full_name) || ' asks for a ' || a.scope_type, '/access-requests?request=' || a.id into label, path
      from public.access_requests a join public.people p on p.id = a.person_id where a.id = p_id;
    when 'requisition' then
      select r.role_title || coalesce(' · ' || d.name, ''), '/hiring/' || r.id into label, path
      from public.requisitions r left join public.departments d on d.id = r.department_id where r.id = p_id;
    when 'candidate' then
      select c.name || ' · ' || r.role_title, '/hiring/candidates/' || c.id into label, path
      from public.candidates c join public.requisitions r on r.id = c.requisition_id where c.id = p_id;
    when 'performance_review' then
      select coalesce(p.display_name, p.full_name) || ' · ' || r.cycle, '/people/' || p.id into label, path
      from public.performance_reviews r join public.people p on p.id = r.person_id where r.id = p_id;
    else
      select c.label, c.path into label, path from private.home_record_card(p_type, p_id) c;
      if p_type in ('blocker', 'handoff', 'meeting') and path is not null then
        path := path || '/' || p_id;
      elsif p_type = 'client_report' and path is not null then
        path := '/reports/' || p_id;
      elsif p_type = 'content_item' and path is not null then
        path := '/agency/content/' || p_id;
      end if;
  end case;
end $$;

create function private.home_rows(p_facts private.home_fact[], p_tile text, p_sort text, p_from int, p_limit int) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with page as materialized (
    select f.*, row_number() over (order by case when p_sort = 'amount' then f.amount end desc nulls last, case when p_sort = 'newest' then f.at end desc nulls last,
                                         f.at asc nulls last, f.record_id, f.key) as pos
    from unnest(p_facts) f
    order by pos offset p_from limit p_limit)
  select coalesce(jsonb_agg(jsonb_build_object('type', x.record_type, 'id', x.record_id, 'key', x.key, 'at', x.at, 'amount', x.amount,
                    'missing', x.missing, 'who', coalesce(p.display_name, p.full_name), 'label', c.label, 'path', c.path) order by x.pos), '[]')
  from page x cross join lateral private.home_card(x.record_type, x.record_id, p_tile) c left join public.people p on p.id = x.person_id;
$$;

-- ---- What the pages call --------------------------------------------------------------------------------------------
-- One call per section of a home: its numbers, and the first rows of one of its lists.
--   tiles        {<tile>: {n, amount, missing, oldest, keys: {<key>: {n, amount, missing, oldest}}}}. A tile that is not
--                the caller's, or waits for its module, is left out. missing: how many have no amount or no reading.
--   rows         of p_list (only the keys p_key names, or starts with, when given)
--   units        the four units, when a tile is by unit; departments: those the caller oversees, when one is by department
create function public.home_section(p_tiles text[], p_list text default null, p_key text default null, p_rows int default 5) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  t record;
  v_facts private.home_fact[];
  v_tiles jsonb := '{}';
  v_rows jsonb := '[]';
  v_has boolean;
begin
  for t in
    select x.* from private.home_tiles() x
    where x.tile = any (p_tiles[1:20]) and public.my_role()::text = any (x.roles)
  loop
    if t.later is not null then
      execute format('select exists (select 1 from public.%I)', t.later) into v_has;
      continue when not v_has;
    end if;
    select coalesce(array_agg(f), '{}') into v_facts from private.home_facts(t.tile) f;
    v_tiles := v_tiles || (
      select jsonb_build_object(t.tile, jsonb_build_object('n', count(*), 'amount', sum(f.amount), 'missing', count(*) filter (where f.missing),
               'oldest', min(f.at), 'keys', coalesce((
                 select jsonb_object_agg(k.key, jsonb_build_object('n', k.n, 'amount', k.amount, 'missing', k.missing, 'oldest', k.oldest))
                 from (select g.key, count(*) as n, sum(g.amount) as amount, count(*) filter (where g.missing) as missing, min(g.at) as oldest
                       from unnest(v_facts) g where g.key is not null group by g.key) k), '{}')))
      from unnest(v_facts) f);
    if t.tile = p_list then
      if p_key is not null then
        select coalesce(array_agg(f), '{}') into v_facts from unnest(v_facts) f where f.key = p_key or starts_with(f.key, p_key || ':');
      end if;
      v_rows := private.home_rows(v_facts, t.tile, t.sort, 0, least(greatest(coalesce(p_rows, 5), 0), 25));
    end if;
  end loop;
  return jsonb_build_object('tiles', v_tiles, 'rows', v_rows, 'units',
    case when exists (select 1 from unnest(p_tiles) x where x like 'unit-%') and public.is_top() then
      (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name, 'tagline', u.tagline) order by u.sort), '[]')
       from public.business_units u where u.code in ('agency', 'studio', 'ai_studio', 'tech')) end, 'departments',
    case when exists (select 1 from unnest(p_tiles) x where x like 'dept-%') and public.my_role() in ('digital_marketing_head', 'operations_head') then
      (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name) order by u.sort, d.name), '[]')
       from public.departments d join public.business_units u on u.id = d.unit_id
       where d.id in (select private.reach_work_departments()) and coalesce(d.active, true) and u.code <> 'management') end);
end $$;
comment on function public.home_section(text[], text, text, int) is
  'P4-T10 (docs/04 §2): one section of a home page as the caller: the numbers of the named tiles, by key, and the first rows of one list. A tile of another role, or of a module without data yet, is left out.';

-- The records behind a number, a page at a time: {total, amount, missing, from, rows}. Null when the tile is not the caller's.
create function public.home_records(p_tile text, p_key text default null, p_from int default 0, p_limit int default 25) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  t record;
  v_facts private.home_fact[];
  v_from int := least(greatest(coalesce(p_from, 0), 0), 1000000);
begin
  select x.* into t from private.home_tiles() x where x.tile = p_tile and public.my_role()::text = any (x.roles);
  if not found then
    return null;
  end if;
  select coalesce(array_agg(f), '{}') into v_facts from private.home_facts(p_tile) f
  where p_key is null or f.key = p_key or starts_with(f.key, p_key || ':');
  return (select jsonb_build_object('total', count(*), 'amount', sum(f.amount), 'missing', count(*) filter (where f.missing), 'from', v_from,
                   'rows', private.home_rows(v_facts, p_tile, t.sort, v_from, least(greatest(coalesce(p_limit, 25), 1), 50)))
          from unnest(v_facts) f);
end $$;
comment on function public.home_records(text, text, int, int) is
  'P4-T10 (docs/02 F19 rule "every number can be traced"): the records one home number counts, as the caller, with name, page, day and who has it. Null when the tile is not of the caller''s role.';

-- KPIs of several scorecards in one call: p_wanted [{"scope": "unit"|"department"|"company", "of": <code>, "code": <KPI>}].
-- "kpi" is a row of kpi_scorecard, which decides what the caller may see; empty when nothing was measured or allowed.
create function public.home_kpis(p_wanted jsonb) returns table (scope text, scope_code text, scope_id uuid, code text, name text, kpi jsonb)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  return query
  with wanted as materialized (
    select e.value ->> 'scope' as scope, e.value ->> 'of' as of, e.value ->> 'code' as code, e.ordinality as pos
    from jsonb_array_elements(p_wanted) with ordinality e where e.ordinality <= 40
  ), card as materialized (
    -- One reading per scorecard: of the one KPI when only one is wanted, else of the whole.
    select w.scope, w.of, s.id, case when count(*) = 1 then min(w.code) end as only_code
    from wanted w
    cross join lateral (select case w.scope when 'unit' then (select u.id from public.business_units u where u.code = w.of)
                                            when 'department' then (select x.id from public.departments x where x.code = w.of) end as id) s
    where (w.scope = 'company' or (w.scope in ('unit', 'department') and s.id is not null)) and public.can_see_kpi_scope(w.scope, s.id)
    group by 1, 2, 3
  ), result as materialized (
    select c.scope, c.of, k.code, to_jsonb(k) as kpi from card c cross join lateral public.kpi_scorecard(c.scope, c.id, false, c.only_code) k
  )
  select w.scope, w.of, c.id, d.code, d.name, r.kpi
  from wanted w join card c on c.scope = w.scope and c.of is not distinct from w.of join public.kpi_definitions d on d.code = w.code
  left join result r on r.scope = w.scope and r.of is not distinct from w.of and r.code = w.code
  order by w.pos;
end $$;
comment on function public.home_kpis(jsonb) is
  'P4-T10: some KPIs of several units, departments or the company in one call, each a row of kpi_scorecard; only scorecards the caller may open.';

-- The column "this month" of /brands: how the month's SOW lines of each brand stand. A brand without a row has none.
create function public.brands_delivery() returns table (brand_id uuid, behind int, open int, done int, not_counted int)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select d.brand_id, count(*) filter (where d.key = 'behind')::int, count(*) filter (where d.key = 'open')::int,
         count(*) filter (where d.key = 'done')::int, count(*) filter (where d.key = 'not_counted')::int
  from private.home_deliverables() d group by d.brand_id;
$$;
comment on function public.brands_delivery() is
  'P4-T10 (docs/09 §4 /brands): this month''s deliverable lines per brand the caller can open: behind, open, done, not counted yet. Nothing for Sales Ops.';

revoke all on function private.home_tiles(), private.home_brands(), private.home_deliverables(), private.home_brand_units(), private.home_blockers(),
  private.home_top_alerts(), private.home_top_fees(), private.home_waiting(), private.home_record_card(text, uuid),
  private.home_facts(text), private.home_card(text, uuid, text), private.home_rows(private.home_fact[], text, text, int, int),
  public.home_section(text[], text, text, int), public.home_records(text, text, int, int), public.home_kpis(jsonb), public.brands_delivery()
  from public, anon, service_role;
grant execute on function private.home_tiles(), private.home_brands(), private.home_deliverables(), private.home_brand_units(), private.home_blockers(),
  private.home_top_alerts(), private.home_top_fees(), private.home_waiting(), private.home_record_card(text, uuid),
  private.home_facts(text), private.home_card(text, uuid, text), private.home_rows(private.home_fact[], text, text, int, int),
  public.home_section(text[], text, text, int), public.home_records(text, text, int, int), public.home_kpis(jsonb), public.brands_delivery()
  to authenticated;
