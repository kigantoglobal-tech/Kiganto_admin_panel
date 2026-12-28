-- P5-L5 (1 of 2): the KPI catalogue of the prototype (user decisions, 28 Dec 2026; docs/02 F19, docs/06).
--
--   A. kpi_definitions: evidence, cadence_text, sort and retired (spec first). The rows come from seed/reference.sql.
--   B. A retired KPI (SOP-05, ADS-04) is on no scorecard, list of weights, review or target form. Its old numbers stay.
--   C. kpi_scorecard gives the new columns and keeps the prototype's order.
--   D. CPL / CPR is one KPI (ADS-03); budget pacing (ADS-02) shows the last day against the daily caps as well.
--   E. A task that falls due on a day its person does not work is in neither sum of EMP-01 and EMP-02.
--   F. The 12 new KPIs: STU-07, STU-08, AI-07, TEC-07, ADM-01 to ADM-05, EMP-07 to EMP-09. ADM-04 has no function: nothing
--      records an access review, so there is no number (G-10).
-- The Performance page and the score of a person: 20261228041000.

-- pg_temp.patch_l5(function, old text, new text, ...): changes a function where it stands; a text that is not there once stops it.
create function pg_temp.patch_l5(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := pg_get_functiondef(p_fn);
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if (length(v) - length(replace(v, p_lines[i], ''))) <> length(p_lines[i]) then
      raise exception 'P5-L5: % does not contain once: %', p_fn, p_lines[i];
    end if;
    v := replace(v, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v;
end $fn$;

-- =====================================================================================================
-- A. Columns
-- =====================================================================================================
alter table public.kpi_definitions add column evidence text;
alter table public.kpi_definitions add column cadence_text text;
alter table public.kpi_definitions add column sort int;
alter table public.kpi_definitions add column retired boolean not null default false;
comment on column public.kpi_definitions.evidence is 'Where the evidence comes from, in plain words [filled by: sys]';
comment on column public.kpi_definitions.cadence_text is 'How often it is looked at, in words (Weekly / monthly, Per campaign); cadence is the period it is counted in [filled by: sys]';
comment on column public.kpi_definitions.sort is 'Place on the scorecard [filled by: sys]';
comment on column public.kpi_definitions.retired is 'On no scorecard any more; its old numbers stay [filled by: sys]';

-- Here too, not only in the reference data: between the two loads a role profile that somebody changed still names them.
update public.kpi_definitions set retired = true where code in ('SOP-05', 'ADS-04');

-- =====================================================================================================
-- B. Retired KPIs
-- =====================================================================================================
create or replace function setup.scorecard_codes(p_role public.app_role, p_department_id uuid)
  returns table (kpi_code text, source text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c, 'role'::text
  from public.role_profiles r, unnest(coalesce(r.default_kpi_codes, '{}'::text[])) c
  where r.role = p_role and not exists (select 1 from public.kpi_definitions k where k.code = c and k.retired)
  union
  select k.code, 'department'::text
  from public.kpi_definitions k join public.departments d on d.code = k.department_code
  where p_role = 'team_lead' and k.role = 'team_lead' and d.id = p_department_id and not k.retired;
$$;
create or replace function public.person_scorecard(p_person_id uuid)
  returns table (kpi_code text, name text, source text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.kpi_code, k.name, s.source
  from public.people p
  cross join lateral setup.scorecard_codes(p.role, p.department_id) s
  join public.kpi_definitions k on k.code = s.kpi_code
  where p.id = p_person_id and public.can_see_kpi_scope('person', p_person_id)
  order by s.source desc, k.sort, s.kpi_code;
$$;
do $$ begin
  perform pg_temp.patch_l5('kpi.scorecard_list(text,uuid)',
    '  where p_scope_type in (''department'', ''unit'', ''company'')',
    '  where p_scope_type in (''department'', ''unit'', ''company'')
    and not exists (select 1 from public.kpi_definitions r where r.code = x.code and r.retired)');
  perform pg_temp.patch_l5('public.set_kpi_weights(public.app_role,text,jsonb,jsonb)',
    'where d.role = p_role and d.department_code is not distinct from p_department_code;',
    'where d.role = p_role and d.department_code is not distinct from p_department_code and not d.retired;');
  perform pg_temp.patch_l5('private.kpi_weights_add_up()',
    '    where exists (select 1 from changed c',
    '    where not d.retired and exists (select 1 from changed c');
  perform pg_temp.patch_l5('private.kpi_targets_flow()',
    '  if new.period_type is distinct from d.cadence then',
    '  if d.retired then
    raise exception using errcode = ''22023'', message = format(''kpi_targets.kpi_code: %s is on no scorecard any more'', d.code);
  end if;
  if new.period_type is distinct from d.cadence then');
  perform pg_temp.patch_l5('kpi.review_snapshot(uuid,date,date)',
    '  join public.kpi_definitions d on d.code = c.code
', '  join public.kpi_definitions d on d.code = c.code and not d.retired
',
    'order by not c.listed, d.department_code nulls first, d.code)', 'order by not c.listed, d.department_code nulls first, d.sort, d.code)');
  -- What is counted for them stops; "not built" counts only what is on a scorecard.
  perform pg_temp.patch_l5('kpi.registry_commercial_people()',
    '    (''SOP-05'', false, ''{department_summary,department}'', ''Weekly summaries of Sales Operations in time, out of weeks.''),
', '');
  perform pg_temp.patch_l5('kpi.registry_delivery()',
    '    (''ADS-04'', false, ''{ad_account}'', ''Spend per purchase, or per result of the account''''s objective, in paise. Each platform and kind of result apart.''),
', '',
    'Spend per lead, in paise: qualified leads where the client''''s CRM gives them, else platform leads. Each platform and kind of lead apart.',
    'Spend per result, in paise: qualified leads where the client''''s CRM gives them, else platform leads; purchases for accounts that sell; else the results of the account''''s objective. Each platform and kind of result apart.',
    'accounts too slow, on pace and too fast (from the 5th on).',
    'accounts too slow, on pace and too fast (from the 5th on); the last whole day against the daily caps, of accounts that have one.');
  perform pg_temp.patch_l5('kpi.delivery_late_ads(date)',
    '(''ADS-02'', ''ADS-03'', ''ADS-04'', ''ADS-05'')', '(''ADS-02'', ''ADS-03'', ''ADS-05'')', 'kpis = 4', 'kpis = 3');
  perform pg_temp.patch_l5('kpi.compute_all(date)',
    'where not exists (select 1 from kpi.registry() x where x.code = d.code)', 'where not d.retired and not exists (select 1 from kpi.registry() x where x.code = d.code)');
end $$;
drop function kpi.sop_05(date, date);
drop function kpi.ads_04(date, date);

-- =====================================================================================================
-- C. The scorecard: the prototype's order, evidence and cadence
-- =====================================================================================================
-- As before (20261226040000), with three more columns, without the retired ones, and in the order of kpi_definitions.sort.
drop function public.kpi_scorecard(text, uuid, boolean, text);
create function public.kpi_scorecard(p_scope_type text, p_scope_id uuid, p_finished boolean default false, p_code text default null)
  returns table (code text, name text, formula text, unit public.kpi_unit, direction text, cadence public.period_type,
                 role public.app_role, department_code text, source text, counted text, hidden boolean, active boolean,
                 weight numeric, target numeric, baseline numeric, target_from date, target_scope text, measurement_id uuid,
                 period_start date, period_end date, running boolean, numerator numeric, denominator numeric, actual numeric,
                 data_complete boolean, breakdown jsonb, computed_at timestamptz, role_target numeric, past jsonb,
                 evidence text, cadence_text text, sort int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with today as materialized (select work.local_date(now()) as day),
  -- The running period of each cadence, and the day the one before it ended.
  now_ as materialized (select c as cadence, p.period_end as this_end, p.period_start - 1 as last_end
                        from today, unnest(enum_range(null::public.period_type)) c, kpi.period_of(c, today.day) p),
  codes as (
    -- min: the person's own list goes before 'zz_earlier'.
    select l.code, replace(min(l.source), 'zz_', '') as source from (
      select s.code, s.source from kpi.scorecard_list(p_scope_type, p_scope_id) s
      union all
      select m.kpi_code, case when p_scope_type = 'person' then 'zz_earlier' else 'measured' end
      from public.kpi_measurements m join public.kpi_definitions d on d.code = m.kpi_code join now_ n on n.cadence = d.cadence
      where m.subject_type = p_scope_type and m.subject_id is not distinct from p_scope_id
        and (m.kpi_code = p_code or (p_scope_type = 'person' and m.period_end >= n.last_end))) l
    where (p_code is null or l.code = p_code) and public.can_see_kpi_scope(p_scope_type, p_scope_id)
    group by l.code
  ),
  k as (
    select d.*, c.source, not public.can_see_kpi(d.code, p_scope_type, p_scope_id) as hidden,
           case when p_finished then n.last_end else n.this_end end as this_end, n.this_end as running_end
    from codes c join public.kpi_definitions d on d.code = c.code and not d.retired join now_ n on n.cadence = d.cadence
  )
  select k.code, k.name, k.formula, k.unit, k.direction, k.cadence, k.role, k.department_code, k.source, r.measures, k.hidden,
         case when not k.hidden then s.active end, case when not k.hidden then s.weight end,
         case when m.id is null or m.running then t.target_value else m.target_value end,
         t.baseline_value, t.effective_from, t.scope_type, m.id, m.period_start, m.period_end, m.running,
         m.numerator, m.denominator, m.actual_value, m.data_complete, m.breakdown, m.computed_at,
         case when p_scope_type = 'person' and not k.hidden then kpi.target_for(k.code, k.cadence, 'role', null, k.running_end) end, coalesce(h.past, '[]'),
         k.evidence, k.cadence_text, k.sort
  from k
  left join (select x.code, min(x.measures) as measures from kpi.registry() x group by x.code) r on r.code = k.code
  left join lateral (
    select x.*, x.period_end >= today.day as running from public.kpi_measurements x, today
    where not k.hidden and x.kpi_code = k.code and x.subject_type = p_scope_type and x.subject_id is not distinct from p_scope_id
      and (not coalesce(p_finished, false) or x.period_end < today.day)
    order by x.period_end desc limit 1) m on true
  left join lateral kpi.target_row(k.code, k.cadence, p_scope_type, p_scope_id, coalesce(m.period_end, k.this_end)) t on not k.hidden
  left join lateral kpi.definition_at(k.code, coalesce(m.period_end, k.this_end)) s on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('start', y.period_start, 'end', y.period_end, 'num', y.numerator, 'den', y.denominator,
             'value', y.actual_value, 'target', case when m.running and y.period_end = m.period_end then t.target_value else y.target_value end, 'complete', coalesce(y.data_complete, false),
             'failed', coalesce(y.breakdown @> '[{"by": "status", "key": "not_calculated"}]', false),
             'split', coalesce(y.breakdown @> '[{"by": "status", "key": "split_only"}]', false)) order by y.period_end) as past
    from (select x.* from public.kpi_measurements x
          where x.kpi_code = k.code and x.subject_type = p_scope_type and x.subject_id is not distinct from p_scope_id
            and x.period_end <= m.period_end
          order by x.period_end desc limit 12) y) h on m.id is not null
  order by k.source in ('measured', 'earlier'), k.department_code nulls first, k.sort, k.code;
$$;
comment on function public.kpi_scorecard(text, uuid, boolean, text) is
  'P4-T04, P5-L5: one KPI scorecard for a caller who may see it (can_see_kpi_scope), in the order of kpi_definitions.sort: value, period, target, weight, whether it counts, evidence, and past periods; a KPI not shown to them (can_see_kpi) has hidden = true and no figure; a retired KPI is left out.';
revoke all on function public.kpi_scorecard(text, uuid, boolean, text) from public, anon;
grant execute on function public.kpi_scorecard(text, uuid, boolean, text) to authenticated;

-- =====================================================================================================
-- D. Ads
-- =====================================================================================================
-- ADS-03, CPL / CPR as in the prototype. Accounts that want leads: spend per lead. Sales: per purchase. App installs,
-- traffic, engagement: per result the platform counts for that account. Awareness has no result. One that ran ads and has
-- no objective cannot be placed. Never added up: each platform and kind of result is its own number (G-11).
create or replace function kpi.ads_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_split(
    (select array_agg(row('cost', a.platform || '_' || case a.objective when 'sales' then 'purchases' when 'leads' then a.lead_kind else a.objective end, a.spend, n.n,
              coalesce(a.left_out, case when a.objective is null then 'no_objective' when a.objective = 'leads' and a.lead_kind = 'part_qualified' then 'part_qualified'
                                        when n.n is null then 'no_results' end), array[a.id])::kpi.delivery_group)
     from kpi.delivery_ad_accounts(p_from, p_to) a
     cross join lateral (select case a.objective when 'leads' then a.leads when 'sales' then a.purchases else a.results end as n) n
     where (a.objective in ('leads', 'sales', 'app_installs', 'traffic', 'engagement') or a.objective is null) and (a.left_out is not null or a.spend > 0 or n.n > 0)),
    kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to), '{cost_per_result,spend,results}', '{true,true,false}') r cross join lateral kpi.delivery_open(r, 'ADS-03', p_to) o;
$$;

-- ADS-02 also says what the last whole day spent against the daily caps, of the accounts that had a cap and were read.
do $$ begin
  perform pg_temp.patch_l5('kpi.ads_02(date,date)',
    '  ), a as (
    select x.id, x.platform, x.spend,', '  ), cap as (
    -- Rupee accounts with a daily cap at the end of the day, read since, with the day''s spend (0: no ads ran).
    select x.id, (w.was ->> ''daily_cap'')::bigint as cap, coalesce(m.spend, 0) as spend
    from kpi.delivery_ad_accounts(p_to, p_to) x join public.ad_accounts c on c.id = x.id
    cross join lateral (select kpi.row_at(''ad_accounts'', c.id, (select kpi.day_end(p_to)), to_jsonb(c)) as was) w
    left join public.ad_metrics_daily m on m.ad_account_id = x.id and m.date = p_to and m.campaign_id is null
    where x.left_out is null and w.was ->> ''daily_cap'' is not null
  ), a as (
    select x.id, x.platform, x.spend,',
    'case when a.pace is not null then jsonb_build_object(''accounts:'' || a.pace, 1) else ''{}'' end end)::kpi.fact) from a)',
    'case when a.pace is not null then jsonb_build_object(''accounts:'' || a.pace, 1) else ''{}'' end end)::kpi.fact) from a)
    || (select array_agg(row(null, null, false, null, (select kpi.delivery_dept(''performance_ads'')), null, null,
                             jsonb_build_object(''day_spend:total:inr'', cap.spend, ''day_caps:total:inr'', cap.cap))::kpi.fact) from cap)',
    '''{spend:meta:inr,', '''{day_spend:total:inr,day_caps:total:inr,spend:meta:inr,');
end $$;

-- =====================================================================================================
-- E. The days a person works, and their own tasks
-- =====================================================================================================
-- The days in the panel on which somebody worked: a working day of theirs (as it was then), no holiday, no approved leave, from
-- the joining day, the day after they were added and the opening day of the panel (work.in_panel_on) to the last day. The
-- conditions of kpi.delivery_update_facts, which 40_performance.test.sql compares it with; owes_update is the one that is
-- only about updates.
create function kpi.people_days(p_from date, p_to date) returns table (person_id uuid, day date, owes_update boolean)
  language sql stable set search_path = public, pg_temp as $$
  with day as (
    select g::date as day, work.daily_update_due(g::date) as due from generate_series(p_from, p_to, interval '1 day') g
    where not exists (select 1 from public.holidays h where h.removed_at is null and h.day = g::date)
  ), away as materialized (
    select (x.was ->> 'person_id')::uuid as person_id, (x.was ->> 'from_date')::date as from_date, (x.was ->> 'to_date')::date as to_date
    from public.leave_requests l
    cross join lateral (select kpi.row_at('leave_requests', l.id, (select kpi.day_end(p_to + 7)), to_jsonb(l)) as was) x
    where l.created_at < (select kpi.day_end(p_to + 7)) and x.was ->> 'status' = 'approved'
  )
  select x.id, d.day, coalesce((w.was ->> 'daily_update_required')::boolean, false)
  from day d
  join public.people x on d.day >= (select work.panel_opened_on()) and d.day > work.local_date(x.created_at) and (x.joined_on is null or d.day >= x.joined_on)
                      and coalesce(x.exit_on >= d.day, true)
  cross join lateral (select kpi.row_at('people', x.id, d.due, to_jsonb(x)) as was) w
  where w.was ->> 'employment_status' in ('active', 'onboarding', 'notice')
    and coalesce((w.was ->> 'joined_on')::date <= d.day, true)
    and coalesce(nullif(w.was -> 'working_days', 'null'), to_jsonb(work.default_working_days())) @> to_jsonb(extract(isodow from d.day)::int)
    and not exists (select 1 from away a where a.person_id = x.id and d.day between a.from_date and a.to_date);
$$;

-- Tasks due, as in 20261226140000, with one more choice:
--   p_worked   only tasks that fell due on a day their person worked. Leave, a day off, a holiday, the time before they
--              joined and before the panel opened is nobody's lateness: such a task is in neither sum.
-- The person is whoever had the task when it was due: a task moved away before then is the next person's, and one moved
-- away afterwards stays with the one who had it.
drop function kpi.delivery_task_facts(date, date, text, boolean, boolean, text);
create function kpi.delivery_task_facts(p_from date, p_to date, p_what text, p_weight boolean, p_by_end boolean default false, p_dept text default null,
                                        p_worked boolean default false) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int * w.w, w.w, k.kept is null, null, array[(d.was ->> 'department_id')::uuid], array[(d.was ->> 'assignee_id')::uuid], array[d.id],
                       case when p_by_end and k.kept is not null then jsonb_build_object('accepted:tasks', k.kept::int, 'due:tasks', 1) end)::kpi.fact)
  from kpi.due_records('tasks', 'due_at', p_from, p_to, case when p_dept is null then 'true' else kpi.delivery_tasks_of(p_dept, p_from) end) d
  cross join lateral (select case when p_weight then nullif(alerts.effort_points((d.was ->> 'effort')::public.effort), 0) else 1 end as w) w
  cross join lateral (select case when p_by_end then (select kpi.day_end(p_to)) else d.over_at + interval '1 microsecond' end as moment,
                             case when p_by_end then kpi.row_at('tasks', d.id, (select kpi.day_end(p_to)), d.now) else d.was end as was) b
  cross join lateral (select case when w.w is null then null
      when p_what = 'closed' then kpi.kept(b.was, d.now, '{closed}', 'closed_at', b.moment)
      -- Handed in by then, whatever became of it. A task finished without being handed in counts by its end.
      when p_what = 'handed_in' then coalesce(least((d.was ->> 'submitted_at')::timestamptz, (d.now ->> 'submitted_at')::timestamptz) < b.moment, false)
                                     or kpi.delivery_task_done(d.was, d.now, b.moment)
      else kpi.delivery_task_done(b.was, d.now, b.moment) end as kept) k
  where d.was ->> 'status' <> 'cancelled'
    and (not p_worked or ((d.was ->> 'assignee_id')::uuid, work.local_date(d.over_at)) in (select x.person_id, x.day from kpi.people_days(p_from, p_to) x));
$$;
do $$ begin
  perform pg_temp.patch_l5('kpi.emp_01(date,date)', 'kpi.delivery_task_facts(p_from, p_to, ''done'', true)', 'kpi.delivery_task_facts(p_from, p_to, ''done'', true, p_worked => true)');
  perform pg_temp.patch_l5('kpi.emp_02(date,date)', 'kpi.delivery_task_facts(p_from, p_to, ''handed_in'', false)', 'kpi.delivery_task_facts(p_from, p_to, ''handed_in'', false, p_worked => true)');
  perform pg_temp.patch_l5('kpi.registry_delivery()',
    'Own tasks approved or closed by their due time, out of those due, each with its effort points (1, 2, 3, 5, 8).',
    'Own tasks approved or closed by their due time, out of those due on a day the person worked, each with its effort points (1, 2, 3, 5, 8).',
    'Own tasks handed in by their due time, out of those due.', 'Own tasks handed in by their due time, out of those due on a day the person worked.');
end $$;

-- =====================================================================================================
-- F. The new KPIs
-- =====================================================================================================
-- Snapshots read how things are now: a past period keeps the last number it had.
create function kpi.registry_prototype()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('STU-07', true,  '{monthly_deliverable}'::text[], 'Studio deliverables delivered this month, each line up to what was agreed, out of those agreed. The Team Lead''s corrections count. A scope that was loaded from a file during the month is incomplete until the Team Lead has corrected its line: what was delivered before the load is not in the panel.'),
    ('STU-08', false, '{ad_creative}', 'Tired ads paused or replaced within the working days of the setting, out of tired ads whose days ran out in the week.'),
    ('AI-07',  false, '{project}', 'The longest wait of a proposal for its internal approval, in days, at the end of the period (denominator: how many wait).'),
    ('TEC-07', true,  '{brand}', 'Client brands with a running contract line for the SaaS product.'),
    ('EMP-07', false, '{task}', 'Own tasks past due and not finished at the end of the period. Breakdown: by status.'),
    ('EMP-08', false, '{blocker,defect,client_issue}', 'What is open at the end of the period: blockers on own tasks, raised by the person or theirs to resolve; their defects; their client issues. Breakdown: by kind.'),
    ('EMP-09', true,  '{project}', 'Green projects, out of the running projects the person owns, is a member of or has open tasks in. Breakdown: by health.'),
    ('ADM-01', true,  '{person}', 'People who signed in, so that their company account is linked to their one record and role, out of people who work here.'),
    ('ADM-02', false, '{access_request}', 'Requests for access that waited for a decision at the end of the day.'),
    ('ADM-03', true,  '{ad_account,social_account}', 'Ad and social accounts whose connection works, out of accounts of running brands that were ever connected. Breakdown: by state; accounts not connected yet.'),
    ('ADM-05', false, '{person}', 'People whose exit was on record by the end of their last day, so that the panel closed their access then, out of people who left in the month.');
$$;

-- STU-07. Lines of a Studio service, in the month of the last day counted. A line that is not counted from any work yet is
-- missing input. So is one whose scope was loaded in the course of the month (sows.imported_on), until the Team Lead has
-- corrected it: what was delivered before the load is not in the panel, and is not 0 (G-10). Each line counts up to what
-- was agreed, so more of one thing never hides less of another.
create function kpi.stu_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(least(greatest(coalesce(m.delivered_qty, 0) + coalesce(m.correction_qty, 0), 0), m.planned_qty), m.planned_qty,
                          m.correction_qty is null and (m.delivered_qty is null or coalesce(s.imported_on > m.month, false)), null,
                          (select kpi.delivery_dept('studio')), null, array[m.id], null)::kpi.fact)
     from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id and i.archived_at is null join public.sows s on s.id = i.sow_id
     join public.services sv on sv.id = i.service_id join public.business_units u on u.id = sv.unit_id
     where u.code = 'studio' and m.month = date_trunc('month', p_to::timestamp)::date and m.planned_qty > 0),
    'pct', exists (select 1 from public.monthly_deliverables x where x.created_at < (select kpi.day_end(p_to))),
    kpi.delivery_dept_rows('studio', p_from, p_to)) r;
$$;

-- STU-08. The sync finds a tired ad and the alert creative_fatigue is open until it is paused or replaced (docs/03). The days
-- run from the day the alert came; the setting is the one of that day.
create function kpi.stu_08(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with a as (
    select x.record_id, x.resolved_at, d.due from public.alerts x
    cross join lateral (select kpi.commercial_setting('creative_replacement_working_days', x.first_seen_at) as v) s
    cross join lateral (select work.add_working_days(work.local_date(x.first_seen_at),
                          case when jsonb_typeof(s.v) = 'number' and (s.v #>> '{}')::numeric between 1 and 60 then (s.v #>> '{}')::numeric::int else 5 end) as due) d
    where x.rule_code = 'creative_fatigue' and x.first_seen_at < (select kpi.day_end(p_to)) and x.first_seen_at >= (select kpi.day_start(p_from - 100))
  )
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(a.resolved_at < kpi.day_end(a.due), false)::int, 1, false, null, (select kpi.delivery_dept('studio')), null, array[a.record_id], null)::kpi.fact)
     from a where a.due between p_from and p_to),
    'pct', exists (select 1 from public.ad_creatives x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('studio', p_from, p_to)) r;
$$;

-- AI-07. The department's proposals that waited at the end of the last day, as they stood then. Nothing waits: 0 of them, no
-- number.
create function kpi.ai_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with w as (
    select x.id, x.was ->> 'waiting_since' as since
    from (select p.id, kpi.row_at('projects', p.id, (select kpi.day_end(p_to)), to_jsonb(p)) as was
          from public.projects p where p.created_at < (select kpi.day_end(p_to))) x
    where x.was ->> 'status' = 'awaiting_approval' and (x.was ->> 'department_id')::uuid = any (kpi.delivery_dept('ai'))
  ), a as (
    select count(*) filter (where w.since is not null) as n, count(*) filter (where w.since is null) as missing,
           max(p_to - work.local_date(w.since::timestamptz)) as longest, coalesce(array_agg(w.id order by w.id), '{}') as ids from w
  )
  select s.subject_type, s.subject_id, null::numeric, a.n::numeric, a.longest::numeric, a.ids,
         a.missing = 0 and (a.n > 0 or exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to)))), null::jsonb
  from a cross join unnest(kpi.delivery_dept_rows('ai', p_from, p_to)) s;
$$;

-- TEC-07. A brand once, whatever number of lines it has. TODO(Q-14): client brands only.
create function kpi.tec_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, (select kpi.delivery_dept('tech')), null, array[x.brand_id], null)::kpi.fact)
     from (select distinct c.brand_id from public.contracts c join public.brands b on b.id = c.brand_id
           join public.contract_services l on l.contract_id = c.id join public.services sv on sv.id = l.service_id
           where sv.code = 'saas_software' and b.kind = 'client' and c.status = 'active' and coalesce(c.start_on <= p_to, true) and coalesce(l.start_on <= p_to, true)
             and coalesce(c.end_on >= p_to, true) and coalesce(l.end_on >= p_to, true)) x),
    'sum', exists (select 1 from public.contract_services), kpi.delivery_dept_rows('tech', p_from, p_to)) r;
$$;

-- EMP-07. As OPS-04, for whoever had the task at the end of the last day.
create function kpi.emp_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with t as (
    select x.id, least(x.approved_at, x.closed_at) as ended, kpi.row_at('tasks', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.tasks x
    where x.created_at < (select kpi.day_end(p_to))
      and not (x.status in ('approved', 'closed') and coalesce(least(x.approved_at, x.closed_at) < (select kpi.day_end(p_to)), false))
  )
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, null, array[(t.was ->> 'assignee_id')::uuid], array[t.id],
                          jsonb_build_object('status:' || case
                            when t.was ->> 'status' = 'blocked' then 'blocked' when t.was ->> 'status' in ('submitted', 'under_review') then 'waiting_for_review'
                            when t.was ->> 'status' = 'changes_requested' then 'changes_requested' when t.was ->> 'status' = 'in_progress' then 'in_progress'
                            else 'not_started' end, 1))::kpi.fact)
     from t where (t.was ->> 'due_at')::timestamptz < (select kpi.day_end(p_to)) and t.was ->> 'status' not in ('cancelled', 'approved', 'closed')
              and t.was ->> 'assignee_id' is not null and coalesce(t.ended >= (select kpi.day_end(p_to)), true)),
    'sum', kpi.delivery_tasks_tracked(p_to), kpi.each_person('employee', p_from, p_to),
    '{status:not_started,status:in_progress,status:blocked,status:waiting_for_review,status:changes_requested}') r;
$$;

-- EMP-08. A blocker counts once for each person it concerns; a defect and a client issue for whoever has it.
create function kpi.emp_08(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with b as (
    select x.id, kpi.row_at('blockers', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.blockers x where x.created_at < (select kpi.day_end(p_to)) and coalesce(x.resolved_at >= (select kpi.day_end(p_to)), true)
  ), f as (
    select b.id, 'blockers' as kind, array_remove(array[(b.was ->> 'owner_id')::uuid, (b.was ->> 'raised_by')::uuid,
             kpi.was('tasks', t.id, 'assignee_id', (select kpi.day_end(p_to)), t.assignee_id::text)::uuid], null) as people
    from b left join public.tasks t on t.id = (b.was ->> 'task_id')::uuid where b.was ->> 'status' = 'open'
    union all
    select d.id, 'defects', array[(d.was ->> 'owner_id')::uuid]
    from (select x.id, kpi.row_at('defects', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was from public.defects x
          where x.created_at < (select kpi.day_end(p_to))) d
    where d.was ->> 'status' = 'open' and d.was ->> 'owner_id' is not null
    union all
    select i.id, 'client_issues', array[(i.was ->> 'owner_id')::uuid]
    from (select x.id, kpi.row_at('client_issues', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was from public.client_issues x
          where x.created_at < (select kpi.day_end(p_to))) i
    where i.was ->> 'status' <> 'resolved' and i.was ->> 'owner_id' is not null
  )
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, null, f.people, array[f.id], jsonb_build_object('kind:' || f.kind, 1))::kpi.fact) from f),
    'sum', kpi.delivery_tasks_tracked(p_to), kpi.each_person('employee', p_from, p_to), '{kind:blockers,kind:defects,kind:client_issues}') r;
$$;

-- EMP-09. The owner's call, as FND-01 counts it, for the projects somebody works on.
create function kpi.emp_09(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when p.health = 'green' then 1 else 0 end, 1, p.health is null, null, null, w.people, array[p.id],
                          jsonb_build_object('health:' || coalesce(p.health::text, 'not_set'), 1))::kpi.fact)
     from public.projects p
     cross join lateral (select array(select p.owner_id union select m.person_id from public.project_members m where m.project_id = p.id
                                      union select t.assignee_id from public.tasks t where t.project_id = p.id and t.assignee_id is not null
                                                                                      and t.status not in ('approved', 'closed', 'cancelled')) as people) w
     where p.status in ('planning', 'build', 'uat', 'live', 'active')),
    'of', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))),
    kpi.each_person('employee', p_from, p_to), '{health:green,health:amber,health:red,health:not_set}') r;
$$;

-- ADM-01. The first sign-in links the company account to the one record with that work email (13_auth_hook); the role is the
-- record's.
create function kpi.adm_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((p.auth_user_id is not null)::int, 1, false, null, null, null, array[p.id], null)::kpi.fact)
     from public.people p where p.employment_status <> 'exited' and coalesce(p.exit_on >= p_to, true) and coalesce(p.joined_on <= p_to, true)),
    'pct', true, kpi.holders('portal_admin', p_from, p_to)) r;
$$;

-- ADM-02. Only requests made in the panel. TODO(user question, 28 Dec 2026): a sign-in of an unknown company account is refused
-- and its address is not kept, so it is not counted.
create function kpi.adm_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, null, null, array[a.id], null)::kpi.fact)
     from public.access_requests a where a.created_at < (select kpi.day_end(p_to))
       and kpi.was('access_requests', a.id, 'status', (select kpi.day_end(p_to)), a.status::text) = 'pending'),
    'sum', true, kpi.holders('portal_admin', p_from, p_to)) r;
$$;

-- ADM-03. Counts only: the Portal Admin opens no client record.
create function kpi.adm_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when a.state <> 'request_sent' then (a.state = 'connected')::int end, case when a.state <> 'request_sent' then 1 end,
                          a.state is null, null, null, null, array[a.id], case when a.state is not null then jsonb_build_object('connection:' || a.state, 1) end)::kpi.fact)
     from (select x.id, x.brand_id, x.connection_status::text as state from public.ad_accounts x where x.archived_at is null
           union all select x.id, x.brand_id, x.connection_status::text from public.social_accounts x) a
     where kpi.delivery_brand_live(a.brand_id, p_to)),
    'pct', true, kpi.holders('portal_admin', p_from, p_to),
    '{connection:connected,connection:token_expired,connection:access_removed,connection:payment_issue,connection:disconnected,connection:request_sent}') r;
$$;

-- ADM-05. Access ends by itself after the last day (person_has_access), so what can go wrong is an exit that nobody recorded in
-- time. Judged at the end of the last day, as the record stood then.
create function kpi.adm_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((w.was ->> 'employment_status' = 'exited' or coalesce((w.was ->> 'exit_on')::date <= p.exit_on, false))::int, 1, false, null, null, null, array[p.id], null)::kpi.fact)
     from public.people p cross join lateral (select kpi.row_at('people', p.id, kpi.day_end(p.exit_on), to_jsonb(p)) as was) w
     where p.exit_on between p_from and p_to),
    'pct', true, kpi.holders('portal_admin', p_from, p_to)) r;
$$;

-- The setting of STU-08, and names for the records of STU-07 and STU-08.
do $$ begin
  perform pg_temp.patch_l5('kpi.record_card(text,uuid)', '    when ''decision'' then',
    '    when ''monthly_deliverable'' then
      select i.deliverable || '' · '' || to_char(x.month, ''Mon YYYY''), x.brand_id into label, v_brand
      from public.monthly_deliverables x join public.sow_items i on i.id = x.sow_item_id where x.id = p_id;
    when ''ad_creative'' then
      select coalesce(x.name, ''Ad '' || x.external_ad_id), ''/agency/ads/'' || x.ad_account_id into label, path from public.ad_creatives x where x.id = p_id;
    when ''decision'' then');
  perform pg_temp.patch_l5('private.setting_rule(text)', '    when ''lead_routing_sla_working_hours'' then',
    '    when ''creative_replacement_working_days'' then ''{"type": "number", "min": 1, "max": 60, "unit": "working days"}''
    when ''lead_routing_sla_working_hours'' then');
end $$;

drop function pg_temp.patch_l5(regprocedure, text[]);
revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
