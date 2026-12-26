-- P4-T01 (2 of 2): the KPIs of the Founder, the Business Head, the Digital Marketing Head and the Operations
-- Head (docs/06; formulas in kpi_definitions). The engine and its rules: 20261226010000_10_kpi_engine.
--
-- Who gets a row
--   Founder, Business Head   the company, and everyone who holds the role; FND-05 and BH-01 also per unit.
--   Digital Marketing Head   the Agency unit, and everyone who holds the role; DMH-05 also per department.
--   Operations Head          the company, and each Operations Head over the units and departments they oversee
--                            (docs/04 §1); OPS-04 also per department.
--
-- Due in the period (kpi.due_records): the due date that was in force when it came falls in the counted days.
-- Moving it, cancelling the record or undoing its result afterwards changes nothing; a record cancelled before
-- it was due is left out. A handoff that was declined was due and not accepted.
-- (select kpi.day_end(p_to)) is in brackets so that it is worked out once, not per row.
--
-- A breakdown holds fixed keys and numbers only. It is read by exactly the people who read the row.

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create function kpi.registry_management()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('FND-01', true,  '{project}'::text[], 'Green projects, out of active projects. Breakdown: by health.'),
    ('FND-02', false, '{milestone}', 'Milestones accepted by their due date, out of milestones due.'),
    ('FND-03', true,  '{brand}', 'Green client brands, out of active client brands reviewed in the last 8 days. Breakdown: by health with those not reviewed; open escalations on brands; client issues past due.'),
    ('FND-04', true,  '{opportunity}', 'Expected monthly value of open deals, in paise. Breakdown: deals and value by stage; proposals sent and waiting; wins and losses of the period; the stage deals were lost at.'),
    ('FND-05', false, '{task,milestone,content_item,studio_item,campaign_creator,ad_creative}', 'First reviews that approved, out of first reviews.'),
    ('FND-06', false, '{decision}', 'Decisions made by the date they were needed, out of decisions needed.'),
    ('FND-07', false, '{department_summary,department}', 'Departments whose weekly summary was on time, out of departments that owe one.'),
    ('BH-01',  false, '{milestone}', 'Milestones accepted by their due date, out of milestones due.'),
    ('BH-02',  false, '{department_summary,department}', 'Weekly summaries on time, out of departments that owe one.'),
    ('BH-03',  false, '{handoff}', 'Handoffs accepted by their due date, out of handoffs due.'),
    ('BH-04',  false, '{thread}', 'Escalations resolved in time, out of escalations due.'),
    ('BH-05',  true,  '{brand}', 'Green client brands, out of active client brands reviewed in the last 8 days. Breakdown: by health with those not reviewed; overdue tasks by the health of their brand.'),
    ('BH-06',  false, '{task}', 'Tasks from decisions closed by their due time, out of those due.'),
    ('DMH-01', true,  '{brand}', 'Green Agency client brands, out of those active and reviewed in the last 8 days. Breakdown: by health with those not reviewed; overdue tasks of Agency departments on them.'),
    ('DMH-02', false, '{milestone}', 'Agency milestones accepted by their due date, out of those due.'),
    ('DMH-03', false, '{handoff}', 'Handoffs between Agency departments accepted by their due date, out of those due.'),
    ('DMH-04', false, '{client_report}', 'Agency client reports sent by their due time, out of those due.'),
    ('DMH-05', false, '{task}', 'First reviews of Agency tasks that approved, out of first reviews.'),
    ('DMH-06', false, '{client_issue}', 'Agency client issues resolved by their due time, out of those due; an issue that was reopened counts once for each time it was due.'),
    ('DMH-07', true,  '{sow_item,client_report}', 'Agency SOW lines with a goal and a monthly report that has its write-up, out of active lines whose report is due.'),
    ('OPS-01', true,  '{project}', 'Active projects with an owner, a status, a next milestone and a target end, out of active projects.'),
    ('OPS-02', false, '{handoff}', 'Handoffs accepted by their due date, out of handoffs due.'),
    ('OPS-03', false, '{blocker}', 'Open blockers at the end of the day. Breakdown: by age and by severity.'),
    ('OPS-04', false, '{task}', 'Tasks past due at the end of the period; compare with the row of the period before. Breakdown: by status.'),
    ('OPS-05', false, '{department_summary,department}', 'Team Leads whose weekly summaries were on time, out of Team Leads who owe one.'),
    ('OPS-06', false, '{task}', 'Improvement tasks closed by their due time, out of those due.');
$$;

-- =====================================================================================================
-- Facts shared by several KPIs
-- =====================================================================================================
create function kpi.agency_unit() returns uuid[]
  language sql stable set search_path = public, pg_temp as $$
  select array(select u.id from public.business_units u where u.code = 'agency');
$$;

-- Milestones due, in the unit their project had then. An accepted milestone with no accepted_at cannot be judged.
create function kpi.milestone_facts(p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int, 1, k.kept is null, array[(p.was ->> 'unit_id')::uuid], null, null, array[d.id], null)::kpi.fact)
  from kpi.due_records('milestones', 'due_on', p_from, p_to) d
  join public.projects pr on pr.id = (d.was ->> 'project_id')::uuid
  cross join lateral (select kpi.row_at('projects', pr.id, d.over_at, to_jsonb(pr)) as was) p
  cross join lateral (select kpi.kept(d.was, d.now, '{accepted}', 'accepted_at', d.over_at) as kept) k
  where d.was ->> 'status' <> 'cancelled' and p.was ->> 'status' <> 'cancelled';
$$;
create function kpi.milestones_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.milestones m where m.created_at < (select kpi.day_end(p_to)));
$$;

-- Handoffs due. p_within: both departments were in this unit (code).
create function kpi.handoff_facts(p_from date, p_to date, p_within text default null) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int, 1, k.kept is null, null, h.departments, null, array[d.id], null)::kpi.fact)
  from kpi.due_records('handoffs', 'due_on', p_from, p_to) d
  cross join lateral (select array[(d.was ->> 'from_department_id')::uuid, (d.was ->> 'to_department_id')::uuid] as departments) h
  cross join lateral (select kpi.kept(d.was, d.now, '{accepted,done}', 'accepted_at', d.over_at) as kept) k
  where p_within is null
     or h.departments <@ (select kpi.departments_in(u.id, p_to) from public.business_units u where u.code = p_within);
$$;
create function kpi.handoffs_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.handoffs h where h.created_at < (select kpi.day_end(p_to)));
$$;

-- Weekly summaries due in the days counted: every department that was active and led by a Team Lead when it was due
-- (as the alert weekly_summary_missing), and any other whose Team Lead did submit one.
-- lead_id: a summary that was sent counts for the Team Lead who sent it (submitted_by), not for whoever leads the
-- department today; a missing one for the lead at that moment.
create function kpi.summaries_due(p_from date, p_to date)
  returns table (department_id uuid, lead_id uuid, on_time boolean, missing boolean, source_id uuid)
  language sql stable set search_path = public, pg_temp as $$
  select d.id, case when b.by_lead then s.submitted_by else l.id end,
         coalesce(s.submitted_at is not null and not s.is_late, false),
         s.submitted_at is not null and s.is_late is null,
         case when s.submitted_at is not null then s.id else d.id end
  from (select g::date as week, work.weekly_summary_due(g::date) as due
        from generate_series(p_from, p_to, interval '1 day') g where extract(isodow from g) = 1) w
  cross join public.departments d
  cross join lateral (select kpi.row_at('departments', d.id, w.due, to_jsonb(d)) as was) x
  left join lateral (
    select p.id from public.people p
    where p.id = (x.was ->> 'lead_person_id')::uuid
      and kpi.was('people', p.id, 'role', w.due, p.role::text) = 'team_lead'
      and coalesce(p.joined_on <= w.week, true)
      and case when p.exit_on is not null then p.exit_on >= w.week
               else kpi.was('people', p.id, 'employment_status', w.due, p.employment_status::text) <> 'exited' end) l on true
  left join public.department_summaries s on s.department_id = d.id and s.week_start = w.week
  cross join lateral (
    select s.submitted_at is not null
           and exists (select 1 from public.people p where p.id = s.submitted_by
                       and kpi.was('people', p.id, 'role', s.submitted_at, p.role::text) = 'team_lead') as by_lead) b
  where w.due < (select kpi.day_end(p_to))
    and ((l.id is not null and coalesce((x.was ->> 'active')::boolean, true) and d.created_at < w.due) or b.by_lead);
$$;
create function kpi.summary_facts(p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(s.on_time::int, 1, s.missing, null, array[s.department_id], null, array[s.source_id], null)::kpi.fact)
  from kpi.summaries_due(p_from, p_to) s;
$$;
create function kpi.summaries_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.department_summaries s where s.created_at < (select kpi.day_end(p_to)));
$$;

-- Client brands with a live contract line of an Agency service in the days counted.
-- TODO(Q-14): client brands only.
create function kpi.agency_brands(p_from date, p_to date, p_statuses public.contract_status[])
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
-- than 8 days is "not reviewed" (docs/02 F7): stale, so not counted. With their overdue tasks: all of them by the
-- health of the brand (BH-05), or those of Agency departments (DMH-01). TODO(Q-14): client brands only.
create function kpi.brand_health_facts(p_to date, p_overdue text default null) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(
    case when x.health = 'green' then 1 else 0 end, 1, x.health = 'not_reviewed',
    case when p_overdue = 'agency' then kpi.agency_unit() end, null, null, array[b.id],
    jsonb_build_object('health:' || x.health, 1)
      || case p_overdue when 'all' then jsonb_build_object('overdue_tasks:' || x.health, o.n)
                        when 'agency' then jsonb_build_object('overdue_commitments:tasks', o.n) else '{}' end)::kpi.fact)
  from public.brands b
  cross join lateral (select case when b.health is null or b.health_updated_at is null
      or b.health_updated_at < (select kpi.day_end(p_to)) - interval '8 days' then 'not_reviewed' else b.health::text end as health) x
  left join lateral (select count(*) as n from public.tasks t join public.departments d on d.id = t.department_id
                     where p_overdue is not null and t.brand_id = b.id and t.due_at < (select kpi.day_end(p_to))
                       and t.status not in ('approved', 'closed', 'cancelled')
                       and (p_overdue = 'all' or d.unit_id = any (kpi.agency_unit()))) o on true
  where b.kind = 'client' and b.status in ('active', 'notice')
    and (p_overdue is distinct from 'agency' or b.id in (select kpi.agency_brands(p_to, p_to, '{active}')));
$$;
create function kpi.brands_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.brands b where b.kind = 'client' and b.created_at < (select kpi.day_end(p_to)));
$$;

-- Tasks of one source due in the days counted, closed in time or not.
create function kpi.task_source_facts(p_source public.task_source, p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int, 1, k.kept is null, null, array[(d.was ->> 'department_id')::uuid], null, array[d.id], null)::kpi.fact)
  from kpi.due_records('tasks', 'due_at', p_from, p_to, format('t.source = %L', p_source)) d
  cross join lateral (select kpi.kept(d.was, d.now, '{closed}', 'closed_at', d.over_at + interval '1 microsecond') as kept) k
  where d.was ->> 'status' <> 'cancelled';
$$;
create function kpi.task_source_tracked(p_source public.task_source, p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.tasks t where t.source = p_source and t.created_at < (select kpi.day_end(p_to)));
$$;

-- =====================================================================================================
-- Founder
-- =====================================================================================================
create function kpi.founder_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.holders('founder', p_from, p_to);
$$;

-- FND-01. Active: in delivery, so not a proposal, on hold, done or cancelled.
create function kpi.fnd_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when pr.health = 'green' then 1 else 0 end, 1, pr.health is null, null, null, null, array[pr.id],
                          jsonb_build_object('health:' || coalesce(pr.health::text, 'not_set'), 1))::kpi.fact)
     from public.projects pr where pr.status in ('planning', 'build', 'uat', 'live', 'active')),
    'of', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to), '{health:green,health:amber,health:red,health:not_set}') r;
$$;

create function kpi.fnd_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.founder_rows(p_from, p_to)) r;
$$;

-- FND-03. Beside the brands: open escalations whose record is a client brand, and client issues past due and not
-- resolved. Each is shown only once its register is in use.
create function kpi.fnd_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    kpi.brand_health_facts(p_to)
      || (select array_agg(row(null, null, false, null, null, null, null, '{"escalations_open:brands": 1}')::kpi.fact)
          from public.threads t join public.brands b on b.id = t.record_id
          where t.record_type = 'brand' and b.kind = 'client' and t.type = 'escalation' and t.status not in ('resolved', 'cancelled'))
      || (select array_agg(row(null, null, false, null, null, null, null, '{"issues_past_due:client_issues": 1}')::kpi.fact)
          from public.client_issues i join public.brands b on b.id = i.brand_id
          where b.kind = 'client' and i.due_at < (select kpi.day_end(p_to)) and i.resolved_at is null
            and i.status not in ('resolved', 'cancelled')),
    'of', kpi.brands_tracked(p_to), kpi.founder_rows(p_from, p_to),
    '{health:green,health:amber,health:red,health:not_reviewed}'::text[]
      || case when exists (select 1 from public.threads) then '{escalations_open:brands}'::text[] else '{}' end
      || case when exists (select 1 from public.client_issues) then '{issues_past_due:client_issues}'::text[] else '{}' end) r;
$$;

-- FND-04. Open: before the win (won_at, set at payment), not lost, not in nurture, not a duplicate. A deal
-- with no expected value is missing input. Beside them: proposals sent in the period; proposals waiting for the
-- client's answer now; deals won in the period (won_at) and lost in it (the change to lost in the audit log, while
-- still lost), with the stage they were lost at. TODO(Q-14): not a deal of an internal brand.
create function kpi.fnd_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with deal as (
    select o.* from public.opportunities o left join public.brands b on b.id = o.brand_id
    where o.duplicate_of is null and coalesce(b.kind, 'client') = 'client'
  )
  select r.* from kpi.rollup(
    (select array_agg(row(o.expected_monthly_value, null, o.expected_monthly_value is null, null, null, null, array[o.id],
              jsonb_build_object('stage:' || o.stage, 1, 'stage_value:' || o.stage || ':inr', coalesce(o.expected_monthly_value, 0)))::kpi.fact)
     from deal o
     where o.stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment')
       and o.won_at is null)
    || (select array_agg(row(null, null, false, null, null, null, null, jsonb_build_object('proposals_sent:period', 1))::kpi.fact)
        from public.proposals p join deal o on o.id = p.opportunity_id
        where p.sent_at >= (select kpi.day_start(p_from)) and p.sent_at < (select kpi.day_end(p_to)))
    || (select array_agg(row(null, null, false, null, null, null, null, jsonb_build_object('proposals_waiting:now', 1))::kpi.fact)
        from public.proposals p join deal o on o.id = p.opportunity_id where p.status = 'sent')
    || (select array_agg(row(null, null, false, null, null, null, null, jsonb_build_object('outcome:won', 1))::kpi.fact)
        from deal o where o.won_at >= (select kpi.day_start(p_from)) and o.won_at < (select kpi.day_end(p_to)))
    || (select array_agg(row(null, null, false, null, null, null, null,
                  jsonb_build_object('outcome:lost', 1, 'lost_at:' || case when o.lost_at_stage in ('lead', 'contacted', 'c1', 'c2', 'growth_plan',
                    'proposal', 'negotiation', 'pro_forma', 'payment') then o.lost_at_stage::text else 'other' end, 1))::kpi.fact)
        from deal o
        where o.stage = 'lost'
          and exists (select 1 from public.audit_log a
                      where a.table_name = 'opportunities' and a.record_id = o.id and a.action = 'update'
                        and a.at >= (select kpi.day_start(p_from)) and a.at < (select kpi.day_end(p_to))
                        and a.after ->> 'stage' = 'lost' and a.before ->> 'stage' <> 'lost')),
    'sum', exists (select 1 from public.opportunities x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to),
    (select array_agg('stage:' || s order by n) || array_agg('stage_value:' || s || ':inr' order by n)
            || '{proposals_sent:period,proposals_waiting:now,outcome:won,outcome:lost}'::text[] || array_agg('lost_at:' || s order by n) || '{lost_at:other}'::text[]
     from unnest('{lead,contacted,c1,c2,growth_plan,proposal,negotiation,pro_forma,payment}'::text[]) with ordinality x(s, n))) r;
$$;

-- FND-05. The unit of the reviewed work on the day of the review: a task's department, a milestone's project, the
-- owner of a content or Studio item; creator posts and ad creatives are the Agency's. Our own reviews only: a
-- client's answer (reviews.kind, P3-T08) is not one.
create function kpi.fnd_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when v.decision = 'approved' then 1 else 0 end, 1, false,
              case v.record_type
                when 'task' then array(
                  select kpi.unit_at(kpi.was('tasks', t.id, 'department_id', v.decided_at, t.department_id::text)::uuid, v.decided_at)
                  from public.tasks t where t.id = v.record_id)
                when 'milestone' then array(
                  select kpi.was('projects', pr.id, 'unit_id', v.decided_at, pr.unit_id::text)::uuid
                  from public.milestones m join public.projects pr on pr.id = m.project_id where m.id = v.record_id)
                when 'content_item' then array(
                  select kpi.was('people', p.id, 'unit_id', v.decided_at, p.unit_id::text)::uuid from public.content_items c
                  join public.people p on p.id = kpi.was('content_items', c.id, 'owner_id', v.decided_at, c.owner_id::text)::uuid
                  where c.id = v.record_id)
                when 'studio_item' then array(
                  select kpi.was('people', p.id, 'unit_id', v.decided_at, p.unit_id::text)::uuid from public.studio_items s
                  join public.people p on p.id = kpi.was('studio_items', s.id, 'owner_id', v.decided_at, s.owner_id::text)::uuid
                  where s.id = v.record_id)
                else kpi.agency_unit() end,
              null, null, array[v.record_id], null)::kpi.fact)
     from public.reviews v
     where v.round = 1 and v.kind = 'internal'
       and v.decided_at >= (select kpi.day_start(p_from)) and v.decided_at < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.reviews x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to) || kpi.units(null, p_to)) r;
$$;

create function kpi.fnd_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, null, null, array[d.id], null)::kpi.fact)
     from kpi.due_records('decisions', 'required_by', p_from, p_to) d
     cross join lateral (select kpi.kept(d.was, d.now, '{decided}', 'decided_at', d.over_at) as kept) k
     where d.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.decisions x where x.created_at < (select kpi.day_end(p_to))),
    kpi.founder_rows(p_from, p_to)) r;
$$;

create function kpi.fnd_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.summary_facts(p_from, p_to), 'pct', kpi.summaries_tracked(p_to),
                             kpi.founder_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Business Head
-- =====================================================================================================
create function kpi.business_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.holders('business_head', p_from, p_to);
$$;

create function kpi.bh_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.business_rows(p_from, p_to) || kpi.units(null, p_to)) r;
$$;

-- BH-02. Complete: submitted (the form does not submit without its required parts).
create function kpi.bh_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.summary_facts(p_from, p_to), 'pct', kpi.summaries_tracked(p_to),
                             kpi.business_rows(p_from, p_to)) r;
$$;

create function kpi.bh_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.business_rows(p_from, p_to)) r;
$$;

-- Working hours an escalation has: settings.remark_default_reply_by.escalation ("4_working_hours"), else 4.
create function kpi.escalation_hours() returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select substring(s.value ->> 'escalation' from '^([1-9][0-9]?)_working_hours$')::numeric
                   from public.settings s where s.key = 'remark_default_reply_by' and jsonb_typeof(s.value) = 'object'), 4);
$$;

-- BH-04. Due: created_at plus those hours, on the working days the person first asked had then (as
-- threads.default_due).
-- Someone with no working days set has no calendar: that escalation is missing input, placed by the company's
-- calendar. An escalation cancelled after it was due was due.
create function kpi.bh_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null or a.no_days, null, null, null, array[t.id], null)::kpi.fact)
     from public.threads t
     cross join lateral (select kpi.was('threads', t.id, 'assignee_id', t.created_at, t.assignee_id::text)::uuid as id) f
     cross join lateral (select coalesce((select translate(kpi.was('people', p.id, 'working_days', t.created_at, to_jsonb(p.working_days)::text), '[] ', '{}')::int[]
                                          from public.people p where p.id = f.id), work.default_working_days()) as days) c
     cross join lateral (select not (c.days && '{1,2,3,4,5,6,7}'::int[]) as no_days) a
     cross join lateral (select work.add_working_hours_on(t.created_at, (select kpi.escalation_hours()),
                                                          case when a.no_days then work.default_working_days() else c.days end) as due) x
     cross join lateral (select to_jsonb(t) as now, kpi.row_at('threads', t.id, x.due, to_jsonb(t)) as was) j
     cross join lateral (select kpi.kept(j.was, j.now, '{resolved}', 'resolved_at', x.due + interval '1 microsecond') as kept) k
     where t.type = 'escalation' and j.was ->> 'status' <> 'cancelled'
       and t.created_at >= (select kpi.day_start(p_from - 60)) and t.created_at < (select kpi.day_end(p_to))
       and x.due >= (select kpi.day_start(p_from)) and x.due < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.threads x where x.created_at < (select kpi.day_end(p_to))),
    kpi.business_rows(p_from, p_to)) r;
$$;

create function kpi.bh_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.brand_health_facts(p_to, 'all'), 'of', kpi.brands_tracked(p_to), kpi.business_rows(p_from, p_to),
    '{health:green,health:amber,health:red,health:not_reviewed,overdue_tasks:green,overdue_tasks:amber,overdue_tasks:red,overdue_tasks:not_reviewed}') r;
$$;

create function kpi.bh_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.task_source_facts('decision', p_from, p_to), 'pct',
                             kpi.task_source_tracked('decision', p_to), kpi.business_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Digital Marketing Head: the Agency unit
-- =====================================================================================================
create function kpi.agency_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.units('agency', p_to) || kpi.holders('digital_marketing_head', p_from, p_to, 'agency');
$$;

create function kpi.dmh_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.brand_health_facts(p_to, 'agency'), 'of',
    exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))), kpi.agency_rows(p_from, p_to),
    '{health:green,health:amber,health:red,health:not_reviewed,overdue_commitments:tasks}') r;
$$;

create function kpi.dmh_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.milestone_facts(p_from, p_to), 'pct', kpi.milestones_tracked(p_to),
                             kpi.agency_rows(p_from, p_to)) r;
$$;

create function kpi.dmh_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to, 'agency'), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.agency_rows(p_from, p_to)) r;
$$;

-- DMH-04. client_reports.service_code is ads, social, seo or all (spec); an Agency service code counts too. A
-- report for all services counts when the brand had an Agency contract line in the days it reports on, whatever
-- became of the contract since. TODO(Q-14): client brands only.
create function kpi.dmh_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when (d.was ->> 'sent_at')::timestamptz <= d.over_at or (d.now ->> 'sent_at')::timestamptz <= d.over_at then 1 else 0 end, 1, false,
                          (select kpi.agency_unit()), null, null, array[d.id], null)::kpi.fact)
     from kpi.due_records('client_reports', 'due_at', p_from, p_to) d
     cross join lateral jsonb_populate_record(null::public.client_reports, d.was) c join public.brands b on b.id = c.brand_id
     where b.kind = 'client'
       and (c.service_code in ('ads', 'social', 'seo')
            or c.service_code in (select sv.code from public.services sv where sv.unit_id = any ((select kpi.agency_unit())::uuid[]))
            or (coalesce(c.service_code, 'all') = 'all'
                and exists (select 1 from public.contracts k join public.contract_services cs on cs.contract_id = k.id
                            join public.services sv on sv.id = cs.service_id
                            where k.brand_id = c.brand_id and k.status <> 'draft' and sv.unit_id = any ((select kpi.agency_unit())::uuid[])
                              and k.start_on <= c.period_end and coalesce(cs.start_on <= c.period_end, true)
                              and coalesce(k.end_on >= c.period_start, true) and coalesce(cs.end_on >= c.period_start, true))))),
    'pct', exists (select 1 from public.client_reports x where x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to)) r;
$$;

-- DMH-05. By the department the task was in on the day of the review.
create function kpi.dmh_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when v.decision = 'approved' then 1 else 0 end, 1, false, null,
                          array[kpi.was('tasks', t.id, 'department_id', v.decided_at, t.department_id::text)::uuid], null, array[t.id], null)::kpi.fact)
     from public.reviews v join public.tasks t on t.id = v.record_id
     where v.record_type = 'task' and v.round = 1
       and v.decided_at >= (select kpi.day_start(p_from)) and v.decided_at < (select kpi.day_end(p_to))),
    'pct', exists (select 1 from public.reviews x where x.record_type = 'task' and x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to) || kpi.departments('agency', p_to)) r;
$$;

-- DMH-06. Every round of an issue is due by its own time (P2-T07): the rounds before a reopening from earlier_rounds,
-- and the one that runs. An issue that was never reopened goes through kpi.due_records. One with no due time in the
-- period it was raised, or one on an Agency client that names no department, cannot be placed: missing input. One
-- whose due time was emptied after it had passed keeps it. due_at is the time to answer; the formula measures
-- resolving by it. TODO(Q-14): client brands only.
create function kpi.dmh_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with round as (
    select d.id, d.was, d.now, d.over_at from kpi.due_records('client_issues', 'due_at', p_from, p_to, 't.earlier_rounds is null') d
    union all
    select i.id, to_jsonb(i) || e.r, to_jsonb(i) || e.r, (e.r ->> 'due_at')::timestamptz
    from public.client_issues i
    cross join lateral jsonb_array_elements(i.earlier_rounds || jsonb_build_array(jsonb_build_object(
      'due_at', i.due_at, 'resolved_at', i.resolved_at, 'status', i.status))) e(r)
    where i.earlier_rounds is not null
      and (e.r ->> 'due_at')::timestamptz >= (select kpi.day_start(p_from)) and (e.r ->> 'due_at')::timestamptz < (select kpi.day_end(p_to))
    union all
    select i.id, to_jsonb(i), to_jsonb(i), null from public.client_issues i
    where kpi.due_that_counts('client_issues', i.id, 'due_at', to_jsonb(i)) is null and i.raised_on >= (select kpi.day_start(p_from)) and i.raised_on < (select kpi.day_end(p_to))
  ), issue as (
    -- The department it was with then.
    select r.id, r.now, r.over_at, r.was || jsonb_build_object('department_id',
             case when r.over_at is null then r.was ->> 'department_id'
                  else kpi.was('client_issues', r.id, 'department_id', r.over_at, r.now ->> 'department_id') end) as was
    from round r
  )
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, i.over_at is null or d.id is null or k.kept is null,
                          (select kpi.agency_unit()), null, null, array[i.id], null)::kpi.fact)
     from issue i join public.brands b on b.id = (i.was ->> 'brand_id')::uuid
     left join public.departments d on d.id = (i.was ->> 'department_id')::uuid
     cross join lateral (select case when (i.was ->> 'resolved_at')::timestamptz <= i.over_at or (i.now ->> 'resolved_at')::timestamptz <= i.over_at then true
                                     when i.now ->> 'status' = 'resolved' and i.now ->> 'resolved_at' is null then null
                                     else false end as kept) k
     where b.kind = 'client' and i.was ->> 'status' <> 'cancelled'
       and (kpi.unit_at(d.id, (select kpi.day_end(p_to))) = any ((select kpi.agency_unit())::uuid[])
            or (d.id is null and b.id in (select kpi.agency_brands(p_from, p_to, '{active,paused,ended,cancelled}'))))),
    'pct', exists (select 1 from public.client_issues x where x.created_at < (select kpi.day_end(p_to))),
    kpi.agency_rows(p_from, p_to)) r;
$$;

-- DMH-07. Lines (not taken off, sow_items.archived_at) of signed SOWs of the brands DMH-01 counts (active clients with a live Agency contract line), whose
-- own contract, when the SOW names one, is live too: active, begun and not past its end date. Each line needs the
-- monthly report due this month for its service: a line whose report is not due yet is left out until it is; a
-- brand with no such report on file is missing input. The write-up (client_reports.summary) shows the outcome.
-- TODO(Q-14): client brands only.
create function kpi.dmh_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with line as (
    select si.id, si.goal_metric, b.id as brand_id, sv.code,
           case d.code when 'performance_ads' then 'ads' when 'social_media' then 'social' when 'seo' then 'seo' end as short
    from public.sow_items si join public.sows s on s.id = si.sow_id
    left join public.contracts c on c.id = s.contract_id
    left join public.opportunities o on o.id = s.opportunity_id
    join public.brands b on b.id = coalesce(s.brand_id, c.brand_id, o.brand_id)
    join public.services sv on sv.id = si.service_id
    left join public.departments d on d.id = sv.department_id
    where s.status = 'signed' and si.archived_at is null and coalesce(s.signed_on <= p_to, true) and sv.unit_id = any ((select kpi.agency_unit())::uuid[])
      and b.status in ('active', 'notice') and b.id in (select kpi.agency_brands(p_to, p_to, '{active}'))
      and (c.id is null or (c.status = 'active' and c.start_on <= p_to and coalesce(c.end_on >= p_to, true)))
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
                          j.reports = 0, (select kpi.agency_unit()), null, null, array[j.id] || coalesce(j.shown, '{}'), null)::kpi.fact)
     from judged j where j.reports = 0 or j.due),
    'pct', exists (select 1 from public.sows x where x.created_at < (select kpi.day_end(p_to))), kpi.agency_rows(p_from, p_to)) r;
$$;

-- =====================================================================================================
-- Operations Head
-- =====================================================================================================
create function kpi.operations_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.overseers(p_from, p_to);
$$;

-- OPS-01. Nothing fills projects.next_milestone_id yet, so an open milestone of the project counts too (the
-- column is "earliest open milestone").
create function kpi.ops_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(
        case when pr.owner_id is not null and pr.target_end_on is not null
              and (pr.next_milestone_id is not null
                   or exists (select 1 from public.milestones m where m.project_id = pr.id
                              and m.status in ('planned', 'in_progress', 'submitted', 'changes_requested')))
             then 1 else 0 end, 1, false,
        array[pr.unit_id], array_remove(array[pr.department_id], null), null, array[pr.id], null)::kpi.fact)
     from public.projects pr where pr.status in ('planning', 'build', 'uat', 'live', 'active')),
    'pct', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to)) r;
$$;

-- OPS-02. The SLA of a handoff is its due date (the formula reads accepted_at and due_on).
create function kpi.ops_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.handoff_facts(p_from, p_to), 'pct', kpi.handoffs_tracked(p_to),
                             kpi.operations_rows(p_from, p_to)) r;
$$;

-- OPS-03. Open at the end of the last day counted, as it stood then: resolved, cancelled or reopened later changes
-- nothing. The department: the task's, the project's, else the raiser's, each of that day; the project's unit too.
-- Age: days since the day it was raised.
create function kpi.ops_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with b as (
    select x.id, x.created_at, x.resolved_at, x.raised_by,
           kpi.row_at('blockers', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.blockers x where x.created_at < (select kpi.day_end(p_to))
  ), open as (
    select b.*, b.was ->> 'status' = 'resolved' and b.was ->> 'resolved_at' is null as unknown,
           p_to - (b.created_at at time zone (select work.time_zone()))::date as age
    from b
    where b.was ->> 'status' <> 'cancelled'
      and (b.was ->> 'status' = 'open' or b.was ->> 'resolved_at' is null or (b.was ->> 'resolved_at')::timestamptz >= (select kpi.day_end(p_to)))
      and coalesce(b.resolved_at >= (select kpi.day_end(p_to)), true)
  )
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, b.unknown, array_remove(array[(pr.was ->> 'unit_id')::uuid], null),
                          array_remove(array[coalesce(
                            kpi.was('tasks', t.id, 'department_id', (select kpi.day_end(p_to)), t.department_id::text), pr.was ->> 'department_id',
                            case when pr.id is null then kpi.was('people', p.id, 'department_id', (select kpi.day_end(p_to)), p.department_id::text) end)::uuid], null),
                          null, array[b.id],
                          case when not b.unknown then jsonb_build_object(
                            'age:' || case when b.age <= 2 then 'days_0_2' when b.age <= 7 then 'days_3_7' else 'days_8_more' end, 1,
                            'severity:' || coalesce(b.was ->> 'severity', 'not_set'), 1) end)::kpi.fact)
     from open b left join public.tasks t on t.id = (b.was ->> 'task_id')::uuid
     left join lateral (select y.id, kpi.row_at('projects', y.id, (select kpi.day_end(p_to)), to_jsonb(y)) as was
                        from public.projects y where y.id = (b.was ->> 'project_id')::uuid) pr on true
     left join public.people p on p.id = b.raised_by),
    'sum', exists (select 1 from public.blockers x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to),
    '{age:days_0_2,age:days_3_7,age:days_8_more,severity:critical,severity:high,severity:medium,severity:low,severity:not_set}') r;
$$;

-- OPS-04. Past due as the alert task_overdue says it (due, and not approved, closed or cancelled), as things
-- stood at the end of the last day counted: the due time, the status and the department of that moment, so moving
-- the date afterwards does not empty the week. A task that says it ended before then is out, even if that was
-- recorded later. The reason is free text, so the breakdown is by status; one that is only known to have ended later
-- is "not_known".
create function kpi.ops_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with t as (
    select x.id, least(x.approved_at, x.closed_at) as ended,
           kpi.row_at('tasks', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.tasks x
    where x.created_at < (select kpi.day_end(p_to))
      and not (x.status in ('approved', 'closed') and coalesce(least(x.approved_at, x.closed_at) < (select kpi.day_end(p_to)), false))
  ), late as (
    select t.id, (t.was ->> 'department_id')::uuid as department_id, t.was ->> 'status' as status,
           least((t.was ->> 'approved_at')::timestamptz, (t.was ->> 'closed_at')::timestamptz) as was_ended
    from t
    where (t.was ->> 'due_at')::timestamptz < (select kpi.day_end(p_to)) and t.was ->> 'status' <> 'cancelled'
      and coalesce(t.ended >= (select kpi.day_end(p_to)), true)
  )
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, l.status in ('approved', 'closed') and l.was_ended is null, null, array[l.department_id], null, array[l.id],
                          case when l.status in ('approved', 'closed') and l.was_ended is null then null
                               else jsonb_build_object('status:' || case
                                 when l.status = 'blocked' then 'blocked' when l.status in ('submitted', 'under_review') then 'waiting_for_review'
                                 when l.status = 'changes_requested' then 'changes_requested' when l.status = 'in_progress' then 'in_progress'
                                 when l.status in ('draft', 'assigned', 'acknowledged') then 'not_started' else 'not_known' end, 1) end)::kpi.fact)
     from late l
     where l.status not in ('approved', 'closed') or l.was_ended is null or l.was_ended >= (select kpi.day_end(p_to))),
    'sum', exists (select 1 from public.tasks x where x.created_at < (select kpi.day_end(p_to))),
    kpi.operations_rows(p_from, p_to) || kpi.departments(),
    '{status:blocked,status:waiting_for_review,status:changes_requested,status:not_started,status:in_progress,status:not_known}') r;
$$;

-- OPS-05. Per Team Lead: on time when every summary that was theirs was (kpi.summaries_due).
create function kpi.ops_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(x.f) from (
       select row(bool_and(s.on_time)::int, 1, bool_or(s.missing), null, array_agg(s.department_id), null,
                  array_agg(s.source_id), null)::kpi.fact as f
       from kpi.summaries_due(p_from, p_to) s group by s.lead_id) x),
    'pct', kpi.summaries_tracked(p_to), kpi.operations_rows(p_from, p_to)) r;
$$;

create function kpi.ops_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.task_source_facts('improvement', p_from, p_to), 'pct',
                             kpi.task_source_tracked('improvement', p_to), kpi.operations_rows(p_from, p_to)) r;
$$;

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
