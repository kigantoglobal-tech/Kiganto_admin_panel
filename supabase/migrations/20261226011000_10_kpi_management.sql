-- P4-T01 (2 of 2): the KPIs of the Founder, the Business Head, the Digital Marketing Head and the Operations
-- Head (docs/06; formulas in kpi_definitions). The engine and its rules: 20261226010000_10_kpi_engine.
--
-- Who gets a row
--   Founder, Business Head   the company, and everyone who holds the role; FND-05 and BH-01 also per unit.
--   Digital Marketing Head   the Agency unit, and everyone who holds the role; DMH-05 also per department.
--   Operations Head          the company, and each Operations Head over the units and departments they oversee
--                            (docs/04 §1); OPS-04 also per department.
--
-- Due in the period: the due date or time falls in the counted days, whatever happened since. Cancelled
-- records are left out. A handoff that was declined was due and not accepted.
-- (select kpi.day_end(p_to)) is in brackets so that it is worked out once, not per row.
-- Several formulas ask for a split (by health, by stage, by age band). kpi_measurements holds one number per
-- subject, so each row holds the one named in kpi.registry_management().measures; the split needs a column.

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create or replace function kpi.registry_management()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('FND-01', true,  '{project}'::text[], 'Green projects, out of active projects. Not held: amber and red apart.'),
    ('FND-02', false, '{milestone}', 'Milestones accepted by their due date, out of milestones due.'),
    ('FND-03', true,  '{brand}', 'Green client brands, out of active client brands reviewed in the last 8 days. Not held: amber and red apart, open escalations, client issues past due.'),
    ('FND-04', true,  '{opportunity}', 'Expected monthly value of open deals, in paise. Not held: the split by stage, proposals waiting, wins and losses.'),
    ('FND-05', false, '{task,milestone,content_item,studio_item,campaign_creator,ad_creative}', 'First reviews that approved, out of first reviews.'),
    ('FND-06', false, '{decision}', 'Decisions made by the date they were needed, out of decisions needed.'),
    ('FND-07', false, '{department_summary,department}', 'Departments whose weekly summary was on time, out of departments that owe one.'),
    ('BH-01',  false, '{milestone}', 'Milestones accepted by their due date, out of milestones due.'),
    ('BH-02',  false, '{department_summary,department}', 'Weekly summaries on time, out of departments that owe one.'),
    ('BH-03',  false, '{handoff}', 'Handoffs accepted by their due date, out of handoffs due.'),
    ('BH-04',  false, '{thread}', 'Escalations resolved in time, out of escalations due.'),
    ('BH-05',  true,  '{brand}', 'Green client brands, out of active client brands reviewed in the last 8 days. Not held: amber and red apart, overdue tasks per brand.'),
    ('BH-06',  false, '{task}', 'Tasks from decisions closed by their due time, out of those due.'),
    ('DMH-01', true,  '{brand}', 'Green Agency client brands, out of those active and reviewed in the last 8 days. Not held: amber and red apart, overdue commitments.'),
    ('DMH-02', false, '{milestone}', 'Agency milestones accepted by their due date, out of those due.'),
    ('DMH-03', false, '{handoff}', 'Handoffs between Agency departments accepted by their due date, out of those due.'),
    ('DMH-04', false, '{client_report}', 'Agency client reports sent by their due time, out of those due.'),
    ('DMH-05', false, '{task}', 'First reviews of Agency tasks that approved, out of first reviews.'),
    ('DMH-06', false, '{client_issue}', 'Agency client issues resolved by their due time, out of those due.'),
    ('DMH-07', true,  '{sow_item,client_report}', 'Agency SOW lines with a goal and a monthly report that has its write-up, out of active lines whose report is due.'),
    ('OPS-01', true,  '{project}', 'Active projects with an owner, a status, a next milestone and a target end, out of active projects.'),
    ('OPS-02', false, '{handoff}', 'Handoffs accepted by their due date, out of handoffs due.'),
    ('OPS-03', false, '{blocker}', 'Open blockers at the end of the day. Not held: the split by age band and severity.'),
    ('OPS-04', false, '{task}', 'Tasks past due at the end of the period; compare with the row of the period before. Not held: the split by reason.'),
    ('OPS-05', false, '{department_summary,department}', 'Team Leads whose weekly summaries were on time, out of Team Leads who owe one.'),
    ('OPS-06', false, '{task}', 'Improvement tasks closed by their due time, out of those due.');
$$;

-- =====================================================================================================
-- Facts shared by several KPIs
-- =====================================================================================================
-- Milestones due. An accepted milestone with no accepted_at cannot be judged.
create or replace function kpi.milestone_facts(p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(
    case when m.status = 'accepted' and m.accepted_at < kpi.day_end(m.due_on) then 1 else 0 end, 1,
    m.status = 'accepted' and m.accepted_at is null,
    array[pr.unit_id], null, null, array[m.id])::kpi.fact)
  from public.milestones m join public.projects pr on pr.id = m.project_id
  where m.due_on between p_from and p_to and m.status <> 'cancelled' and pr.status <> 'cancelled';
$$;
create or replace function kpi.milestones_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.milestones m where m.created_at < (select kpi.day_end(p_to)));
$$;

-- Handoffs due. p_within: both departments must be in this unit (code).
create or replace function kpi.handoff_facts(p_from date, p_to date, p_within text default null) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(
    case when h.status in ('accepted', 'done') and h.accepted_at < kpi.day_end(h.due_on) then 1 else 0 end, 1,
    h.status in ('accepted', 'done') and h.accepted_at is null,
    null, array[h.from_department_id, h.to_department_id], null, array[h.id])::kpi.fact)
  from public.handoffs h
  where h.due_on between p_from and p_to
    and (p_within is null
         or not exists (select 1 from public.departments d join public.business_units u on u.id = d.unit_id
                        where d.id in (h.from_department_id, h.to_department_id) and u.code <> p_within));
$$;
create or replace function kpi.handoffs_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.handoffs h where h.created_at < (select kpi.day_end(p_to)));
$$;

-- Weekly summaries due in the days counted: every active department led by a Team Lead (as the alert
-- weekly_summary_missing), and any department whose Team Lead did submit one, for weeks before a change.
create or replace function kpi.summaries_due(p_from date, p_to date)
  returns table (department_id uuid, lead_id uuid, on_time boolean, missing boolean, source_id uuid)
  language sql stable set search_path = public, pg_temp as $$
  select d.id, coalesce(l.id, s.submitted_by), coalesce(s.submitted_at is not null and not s.is_late, false),
         s.submitted_at is not null and s.is_late is null,
         case when s.submitted_at is not null then s.id else d.id end
  from (select g::date as week, work.weekly_summary_due(g::date) as due
        from generate_series(p_from, p_to, interval '1 day') g where extract(isodow from g) = 1) w
  cross join public.departments d
  left join public.people l on l.id = d.lead_person_id and l.role = 'team_lead' and l.employment_status <> 'exited'
       and coalesce(l.joined_on <= w.week, true) and coalesce(l.exit_on >= w.week, true)
  left join public.department_summaries s on s.department_id = d.id and s.week_start = w.week
  where w.due < (select kpi.day_end(p_to))
    and ((l.id is not null and coalesce(d.active, true) and d.created_at < w.due)
         or (s.submitted_at is not null
             and exists (select 1 from public.people p where p.id = s.submitted_by and p.role = 'team_lead')));
$$;
create or replace function kpi.summary_facts(p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(s.on_time::int, 1, s.missing, null, array[s.department_id], null, array[s.source_id])::kpi.fact)
  from kpi.summaries_due(p_from, p_to) s;
$$;
create or replace function kpi.summaries_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.department_summaries s where s.created_at < (select kpi.day_end(p_to)));
$$;

-- Client brands with a live contract line of an Agency service in the days counted.
-- TODO(Q-14): client brands only.
create or replace function kpi.agency_brands(p_from date, p_to date, p_statuses public.contract_status[])
  returns setof uuid
  language sql stable set search_path = public, pg_temp as $$
  select distinct c.brand_id
  from public.contracts c join public.brands b on b.id = c.brand_id
  join public.contract_services cs on cs.contract_id = c.id
  join public.services sv on sv.id = cs.service_id join public.business_units u on u.id = sv.unit_id
  where b.kind = 'client' and u.code = 'agency' and c.status = any (p_statuses)
    and c.start_on <= p_to and coalesce(cs.start_on <= p_to, true)
    and coalesce(c.end_on >= p_from, true) and coalesce(cs.end_on >= p_from, true);
$$;

-- Active client brands (active or on notice, as billing counts them) and their health now. A health call older
-- than 8 days is "not reviewed" (docs/02 F7): stale, so not counted. TODO(Q-14): client brands only.
create or replace function kpi.brand_health_facts(p_to date, p_agency boolean) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(
    case when b.health = 'green' then 1 else 0 end, 1,
    b.health is null or b.health_updated_at is null or b.health_updated_at < (select kpi.day_end(p_to)) - interval '8 days',
    case when p_agency then array(select u.id from public.business_units u where u.code = 'agency') end,
    null, null, array[b.id])::kpi.fact)
  from public.brands b
  where b.kind = 'client' and b.status in ('active', 'notice')
    and (not p_agency or b.id in (select kpi.agency_brands(p_to, p_to, '{active}')));
$$;
create or replace function kpi.brands_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.brands b where b.kind = 'client' and b.created_at < (select kpi.day_end(p_to)));
$$;

-- Tasks of one source due in the days counted, closed in time or not.
create or replace function kpi.task_source_facts(p_source public.task_source, p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(
    case when t.status = 'closed' and t.closed_at <= t.due_at then 1 else 0 end, 1,
    t.status = 'closed' and t.closed_at is null,
    null, array[t.department_id], null, array[t.id])::kpi.fact)
  from public.tasks t
  where t.source = p_source and t.status <> 'cancelled'
    and t.due_at >= (select kpi.day_start(p_from)) and t.due_at < (select kpi.day_end(p_to));
$$;
create or replace function kpi.task_source_tracked(p_source public.task_source, p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.tasks t where t.source = p_source and t.created_at < (select kpi.day_end(p_to)));
$$;

create or replace function kpi.agency_unit() returns uuid[]
  language sql stable set search_path = public, pg_temp as $$
  select array(select u.id from public.business_units u where u.code = 'agency');
$$;

-- =====================================================================================================
-- Founder
-- =====================================================================================================
create or replace function kpi.founder_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.holders('founder', p_from, p_to);
$$;

-- FND-01. Active: in delivery, so not a proposal, on hold, done or cancelled.
create or replace function kpi.fnd_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when pr.health = 'green' then 1 else 0 end, 1, pr.health is null,
                          null, null, null, array[pr.id])::kpi.fact)
     from public.projects pr where pr.status in ('planning', 'build', 'uat', 'live', 'active')),
    'of', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to)) r;
$$;

create or replace function kpi.fnd_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.founder_rows(p_from, p_to)) r;
$$;

create or replace function kpi.fnd_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.brand_health_facts(p_to, false), 'of', kpi.brands_tracked(p_to),
                             kpi.founder_rows(p_from, p_to)) r;
$$;

-- FND-04. Open: before the win (won_at, set at payment), not lost, not in nurture, not a duplicate. A deal
-- with no expected value is missing input. TODO(Q-14): not a deal of an internal brand.
create or replace function kpi.fnd_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(o.expected_monthly_value, null, o.expected_monthly_value is null,
                          null, null, null, array[o.id])::kpi.fact)
     from public.opportunities o left join public.brands b on b.id = o.brand_id
     where o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment')
       and o.won_at is null and o.duplicate_of is null and coalesce(b.kind, 'client') = 'client'),
    'sum', exists (select 1 from public.opportunities x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to)) r;
$$;

-- FND-05. The unit of the reviewed work: a task's department, a milestone's project, the owner of a content or
-- Studio item; creator posts and ad creatives are the Agency's.
create or replace function kpi.fnd_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when v.decision = 'approved' then 1 else 0 end, 1, false,
              case v.record_type
                when 'task' then array(select d.unit_id from public.tasks t join public.departments d on d.id = t.department_id
                                       where t.id = v.record_id)
                when 'milestone' then array(select pr.unit_id from public.milestones m join public.projects pr on pr.id = m.project_id
                                            where m.id = v.record_id)
                when 'content_item' then array(select p.unit_id from public.content_items c join public.people p on p.id = c.owner_id
                                               where c.id = v.record_id)
                when 'studio_item' then array(select p.unit_id from public.studio_items s join public.people p on p.id = s.owner_id
                                              where s.id = v.record_id)
                else kpi.agency_unit() end,
              null, null, array[v.record_id])::kpi.fact)
     from public.reviews v
     where v.round = 1 and v.decided_at >= (select kpi.day_start(p_from)) and v.decided_at < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.reviews x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to) || kpi.units()) r;
$$;

create or replace function kpi.fnd_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when d.status = 'decided' and d.decided_at < kpi.day_end(d.required_by) then 1 else 0 end, 1,
                          d.status = 'decided' and d.decided_at is null, null, null, null, array[d.id])::kpi.fact)
     from public.decisions d where d.required_by between p_from and p_to and d.status <> 'cancelled'),
    'pct', exists (select 1 from public.decisions x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to)) r;
$$;

create or replace function kpi.fnd_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.summary_facts(p_from, p_to), 'pct', kpi.summaries_tracked(p_to),
                             kpi.founder_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Business Head
-- =====================================================================================================
create or replace function kpi.business_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.holders('business_head', p_from, p_to);
$$;

create or replace function kpi.bh_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.business_rows(p_from, p_to) || kpi.units()) r;
$$;

-- BH-02. Complete: submitted (the form does not submit without its required parts).
create or replace function kpi.bh_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.summary_facts(p_from, p_to), 'pct', kpi.summaries_tracked(p_to),
                             kpi.business_rows(p_from, p_to)) r;
$$;

create or replace function kpi.bh_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.business_rows(p_from, p_to)) r;
$$;

-- Working hours an escalation has: settings.remark_default_reply_by.escalation ("4_working_hours"), else 4.
create or replace function kpi.escalation_hours() returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select substring(s.value ->> 'escalation' from '^([1-9][0-9]?)_working_hours$')::numeric
                   from public.settings s where s.key = 'remark_default_reply_by' and jsonb_typeof(s.value) = 'object'), 4);
$$;

-- BH-04. Due: created_at plus those hours, on the calendar of the person asked (as threads.default_due).
create or replace function kpi.bh_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when t.status = 'resolved' and t.resolved_at <= x.due then 1 else 0 end, 1,
                          t.status = 'resolved' and t.resolved_at is null, null, null, null, array[t.id])::kpi.fact)
     from public.threads t
     cross join lateral (select work.add_working_hours(t.created_at, kpi.escalation_hours(), t.assignee_id) as due) x
     where t.type = 'escalation' and t.status <> 'cancelled'
       and t.created_at >= (select kpi.day_start(p_from - 60)) and t.created_at < (select kpi.day_end(p_to))
       and x.due >= (select kpi.day_start(p_from)) and x.due < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.threads x where x.created_at < (select kpi.day_end(p_to))),
    kpi.business_rows(p_from, p_to)) r;
$$;

create or replace function kpi.bh_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.brand_health_facts(p_to, false), 'of', kpi.brands_tracked(p_to),
                             kpi.business_rows(p_from, p_to)) r;
$$;

create or replace function kpi.bh_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.task_source_facts('decision', p_from, p_to), 'pct',
                             kpi.task_source_tracked('decision', p_to), kpi.business_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Digital Marketing Head: the Agency unit
-- =====================================================================================================
create or replace function kpi.agency_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.units('agency') || kpi.holders('digital_marketing_head', p_from, p_to, 'agency');
$$;

create or replace function kpi.dmh_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.brand_health_facts(p_to, true), 'of',
    exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))), kpi.agency_rows(p_from, p_to)) r;
$$;

create or replace function kpi.dmh_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.agency_rows(p_from, p_to)) r;
$$;

create or replace function kpi.dmh_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to, 'agency'), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.agency_rows(p_from, p_to)) r;
$$;

-- DMH-04. client_reports.service_code is ads, social, seo or all (spec); an Agency service code counts too. A
-- report for all services counts when the brand has an Agency contract line. TODO(Q-14): client brands only.
create or replace function kpi.dmh_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when c.sent_at <= c.due_at then 1 else 0 end, 1, false,
                          kpi.agency_unit(), null, null, array[c.id])::kpi.fact)
     from public.client_reports c join public.brands b on b.id = c.brand_id
     where b.kind = 'client' and c.due_at >= (select kpi.day_start(p_from)) and c.due_at < (select kpi.day_end(p_to))
       and (c.service_code in ('ads', 'social', 'seo')
            or c.service_code in (select sv.code from public.services sv join public.business_units u on u.id = sv.unit_id
                                  where u.code = 'agency')
            or (coalesce(c.service_code, 'all') = 'all'
                and c.brand_id in (select kpi.agency_brands(c.period_start, c.period_end, '{active,paused,ended}'))))),
    'pct', exists (select 1 from public.client_reports x where x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to)) r;
$$;

create or replace function kpi.dmh_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when v.decision = 'approved' then 1 else 0 end, 1, false,
                          null, array[t.department_id], null, array[t.id])::kpi.fact)
     from public.reviews v join public.tasks t on t.id = v.record_id
     where v.record_type = 'task' and v.round = 1
       and v.decided_at >= (select kpi.day_start(p_from)) and v.decided_at < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.reviews x where x.record_type = 'task' and x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to) || kpi.departments('agency')) r;
$$;

-- DMH-06. An issue raised in the period with no due time, or one on an Agency client that names no department,
-- cannot be placed: missing input. TODO(Q-14): client brands only.
create or replace function kpi.dmh_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when i.resolved_at <= i.due_at then 1 else 0 end, 1,
              i.due_at is null or i.department_id is null or (i.status = 'resolved' and i.resolved_at is null),
              kpi.agency_unit(), null, null, array[i.id])::kpi.fact)
     from public.client_issues i join public.brands b on b.id = i.brand_id
     left join public.departments d on d.id = i.department_id
     left join public.business_units du on du.id = d.unit_id
     where b.kind = 'client' and i.status <> 'cancelled'
       and coalesce(i.due_at, i.raised_on) >= (select kpi.day_start(p_from)) and coalesce(i.due_at, i.raised_on) < (select kpi.day_end(p_to))
       and (du.code = 'agency'
            or (i.department_id is null and i.brand_id in (select kpi.agency_brands(p_from, p_to, '{active,paused,ended}'))))),
    'pct', exists (select 1 from public.client_issues x where x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to)) r;
$$;

-- DMH-07. Lines of signed SOWs of active client brands. Each line needs the monthly report due this month for
-- its service: a line whose report is not due yet is left out until it is; a brand with no such report on
-- file is missing input. The write-up (client_reports.summary) is what shows the outcome.
-- TODO(Q-14): client brands only.
create or replace function kpi.dmh_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with line as (
    select si.id, si.goal_metric, b.id as brand_id, sv.code,
           case d.code when 'performance_ads' then 'ads' when 'social_media' then 'social' when 'seo' then 'seo' end as short
    from public.sow_items si join public.sows s on s.id = si.sow_id
    left join public.contracts c on c.id = s.contract_id
    left join public.opportunities o on o.id = s.opportunity_id
    join public.brands b on b.id = coalesce(s.brand_id, c.brand_id, o.brand_id)
    join public.services sv on sv.id = si.service_id join public.business_units u on u.id = sv.unit_id
    left join public.departments d on d.id = sv.department_id
    where s.status = 'signed' and coalesce(s.signed_on <= p_to, true) and u.code = 'agency'
      and b.kind = 'client' and b.status in ('active', 'notice')
      and coalesce(c.status not in ('ended', 'cancelled'), true)
  ), judged as (
    select l.id, l.goal_metric, r.*
    from line l cross join lateral (
      select count(*) as reports, coalesce(bool_or(cr.due_at < (select kpi.day_end(p_to))), false) as due,
             array_agg(cr.id) filter (where cr.due_at < (select kpi.day_end(p_to)) and btrim(coalesce(cr.summary, '')) <> '') as shown
      from public.client_reports cr
      where cr.brand_id = l.brand_id and cr.kind = 'monthly'
        and cr.due_at >= (select kpi.day_start(p_from)) and cr.due_at < (select kpi.day_start((p_from + interval '1 month')::date))
        and (coalesce(cr.service_code, 'all') = 'all' or cr.service_code in (l.code, l.short))) r
  )
  select r.* from kpi.rollup(
    (select array_agg(row(case when btrim(coalesce(j.goal_metric, '')) <> '' and j.shown is not null then 1 else 0 end, 1,
                          j.reports = 0, kpi.agency_unit(), null, null, array[j.id] || coalesce(j.shown, '{}'))::kpi.fact)
     from judged j where j.reports = 0 or j.due),
    'pct', exists (select 1 from public.sows x where x.created_at < (select kpi.day_end(p_to))), kpi.agency_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Operations Head
-- =====================================================================================================
create or replace function kpi.operations_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.overseers(p_from, p_to);
$$;

-- OPS-01. Nothing fills projects.next_milestone_id yet, so an open milestone of the project counts too (the
-- column is "earliest open milestone").
create or replace function kpi.ops_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(
        case when pr.owner_id is not null and pr.target_end_on is not null
              and (pr.next_milestone_id is not null
                   or exists (select 1 from public.milestones m where m.project_id = pr.id
                              and m.status in ('planned', 'in_progress', 'submitted', 'changes_requested')))
             then 1 else 0 end, 1, false,
        array[pr.unit_id], array_remove(array[pr.department_id], null), null, array[pr.id])::kpi.fact)
     from public.projects pr where pr.status in ('planning', 'build', 'uat', 'live', 'active')),
    'pct', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to)) r;
$$;

-- OPS-02. The SLA of a handoff is its due date (the formula reads accepted_at and due_on).
create or replace function kpi.ops_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.operations_rows(p_from, p_to)) r;
$$;

-- OPS-03. Open at the end of the last day counted. The department: the task's, the project's, else the raiser's.
create or replace function kpi.ops_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, b.status = 'resolved' and b.resolved_at is null, array_remove(array[pr.unit_id], null),
                          array_remove(array[coalesce(t.department_id, pr.department_id,
                                                      case when pr.id is null then p.department_id end)], null),
                          null, array[b.id])::kpi.fact)
     from public.blockers b left join public.tasks t on t.id = b.task_id
     left join public.projects pr on pr.id = b.project_id left join public.people p on p.id = b.raised_by
     where b.created_at < (select kpi.day_end(p_to)) and b.status <> 'cancelled'
       and (b.status = 'open' or b.resolved_at is null or b.resolved_at >= (select kpi.day_end(p_to)))),
    'sum', exists (select 1 from public.blockers x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to)) r;
$$;

-- OPS-04. Past due as the alert task_overdue says it (due, and not approved, closed or cancelled), at the end
-- of the last day counted. A cancelled task ended when its status event says; without one it is left out.
create or replace function kpi.ops_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with t as (
    select x.id, x.department_id, x.status,
           case when x.status in ('approved', 'closed') then least(x.approved_at, x.closed_at)
                when x.status = 'cancelled' then (select max(e.at) from public.task_events e
                                                  where e.task_id = x.id and e.kind = 'status' and e.to_value = 'cancelled')
           end as ended
    from public.tasks x where x.due_at < (select kpi.day_end(p_to)) and x.created_at < (select kpi.day_end(p_to))
  )
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, t.status in ('approved', 'closed') and t.ended is null, null, array[t.department_id],
                          null, array[t.id])::kpi.fact)
     from t
     where t.status not in ('approved', 'closed', 'cancelled')
        or (t.status in ('approved', 'closed') and t.ended is null)
        or t.ended >= (select kpi.day_end(p_to))),
    'sum', exists (select 1 from public.tasks x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to) || kpi.departments()) r;
$$;

-- OPS-05. Per Team Lead: on time when every department they lead was.
create or replace function kpi.ops_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(x.f) from (
       select row(bool_and(s.on_time)::int, 1, bool_or(s.missing), null, array_agg(s.department_id), null,
                  array_agg(s.source_id))::kpi.fact as f
       from kpi.summaries_due(p_from, p_to) s group by s.lead_id) x),
    'pct', kpi.summaries_tracked(p_to), kpi.operations_rows(p_from, p_to)) r;
$$;

create or replace function kpi.ops_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.task_source_facts('improvement', p_from, p_to), 'pct',
                             kpi.task_source_tracked('improvement', p_to), kpi.operations_rows(p_from, p_to)) r;
$$;

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
