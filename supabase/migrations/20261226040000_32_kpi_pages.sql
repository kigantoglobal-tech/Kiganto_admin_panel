-- P4-T04 (1 of 2): the KPI pages /kpis and /kpis/<code> (docs/02 F19, docs/04 §3, docs/06, docs/09 §4).
--
--   A. Rules for kpi_targets and kpi_definitions when a signed-in person writes them, and two functions for the forms:
--      set_kpi_target and set_kpi_weights. Who may write is unchanged: can_edit_kpi_scope (Founder, Business Head, a
--      Team Lead for their people and departments) and is_top() for weights and for what counts.
--   B. Reads: kpi_scorecards (whose scorecards I may open), kpi_scorecard (one of them, with target, weight, past
--      periods), kpi_measurement_record_page (what a number was counted from, a page at a time), kpi_changes (who
--      set what, and when).
--
-- A FINISHED PERIOD KEEPS ITS TARGET, ITS WEIGHT AND WHETHER IT COUNTED
--   * A target holds from effective_from. It cannot start before the running period of the KPI, and one that already
--     started before it cannot be changed: a new one is added. kpi.target_for picks by the end of the period.
--   * Weight and active have no date of their own. They hold from the day they are saved, and the audit log says what
--     they were at the end of an older period (kpi.definition_at).
-- TODO(Q-18): weights and targets are empty and every KPI is "tracking only" until the Founder or the Business Head
-- sets them. Unlike metrics are never added up to one score (G-11): a weight is shown, not multiplied.

-- =====================================================================================================
-- A. Writing
-- =====================================================================================================
create function private.kpi_targets_flow() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.kpi_definitions;
  v_today date := work.local_date(now());
  v_start date;
  v_end date;
begin
  if public.current_person_id() is null then
    return new;  -- a migration, a seed or a job
  end if;
  select * into d from public.kpi_definitions x where x.code = new.kpi_code;
  if not found then
    return new;  -- the foreign key refuses it
  end if;
  if not public.can_edit_kpi_scope(new.scope_type, new.scope_id) then
    return new;  -- the policies refuse it, with one answer whether the person or department exists or not
  end if;
  if new.scope_type not in ('person', 'department', 'unit', 'role', 'company')
     or (new.scope_type in ('role', 'company')) <> (new.scope_id is null)
     or (new.scope_type = 'person' and not exists (select 1 from public.people p where p.id = new.scope_id))
     or (new.scope_type = 'department' and not exists (select 1 from public.departments x where x.id = new.scope_id))
     or (new.scope_type = 'unit' and not exists (select 1 from public.business_units u where u.id = new.scope_id)) then
    raise exception using errcode = '22023', message = 'kpi_targets.scope: a target is for a person, a department, a unit, a role or the company';
  end if;
  if new.period_type is distinct from d.cadence then
    raise exception using errcode = '22023', message = format('kpi_targets.period_type: %s is measured by the %s', d.code, d.cadence);
  end if;
  -- numeric takes 'NaN' and 'Infinity', which are greater than any number.
  if new.target_value < 0 or new.target_value > 1e15 or new.baseline_value < 0 or new.baseline_value > 1e15 then
    raise exception using errcode = '22023', message = 'kpi_targets.target_value: a target and a baseline are 0 or more';
  end if;
  if d.unit = 'inr' and (new.target_value <> trunc(new.target_value) or new.baseline_value <> trunc(new.baseline_value)) then
    raise exception using errcode = '22023', message = 'kpi_targets.target_value: money is stored in whole paise';
  end if;
  select p.period_start, p.period_end into v_start, v_end from kpi.period_of(d.cadence, v_today) p;
  if tg_op = 'UPDATE' then
    if old.effective_from < v_start
       and (new.kpi_code, new.scope_type, new.scope_id, new.period_type, new.target_value, new.baseline_value, new.effective_from)
           is distinct from (old.kpi_code, old.scope_type, old.scope_id, old.period_type, old.target_value, old.baseline_value, old.effective_from) then
      raise exception using errcode = '22023', message = 'kpi_targets: this target already held in a finished period; add a new one from a later day';
    end if;
    -- What let the KPI count (kpi_definitions_flow) stays while it counts.
    if old.effective_from <= v_end and old.baseline_value is not null
       and (new.effective_from > v_end or new.baseline_value is null or new.kpi_code <> old.kpi_code)
       and exists (select 1 from public.kpi_definitions x where x.code = old.kpi_code and x.active)
       and not exists (select 1 from public.kpi_targets t where t.kpi_code = old.kpi_code and t.id <> old.id and t.period_type = d.cadence
                       and t.effective_from <= v_end and t.baseline_value is not null) then
      raise exception using errcode = '22023', message = 'kpi_targets: this KPI counts, so it keeps a target and a baseline; stop counting it first';
    end if;
  end if;
  if new.effective_from < v_start and (tg_op = 'INSERT' or old.effective_from >= v_start) then
    raise exception using errcode = '22023', message = format('kpi_targets.effective_from: a finished period keeps its target; the earliest day is %s', v_start);
  end if;
  if new.effective_from > v_today + 731 then
    raise exception using errcode = '22023', message = 'kpi_targets.effective_from: at most two years ahead';
  end if;
  return new;
end $$;
comment on function private.kpi_targets_flow() is
  'P4-T04: kpi_targets written by a signed-in person: an existing scope, the cadence of the KPI, whole paise, and nothing that changes a finished period.';
create trigger kpi_targets_flow before insert or update on public.kpi_targets
  for each row execute function private.kpi_targets_flow();

-- Weight and active are the Founder's and the Business Head's (kpi_definitions_update); the rest comes from the spec.
create function private.kpi_definitions_flow() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_end date;
begin
  if public.current_person_id() is null then
    return new;
  end if;
  if (new.code, new.name, new.role, new.department_code, new.formula, new.unit, new.direction, new.cadence)
     is distinct from (old.code, old.name, old.role, old.department_code, old.formula, old.unit, old.direction, old.cadence) then
    raise exception using errcode = '42501', message = 'kpi_definitions: only the weight and whether it counts are changed in the panel';
  end if;
  new.active := coalesce(new.active, false);
  if new.weight <= 0 or new.weight > 100 then
    raise exception using errcode = '22023', message = 'kpi_definitions.weight: a weight is more than 0 and at most 100; leave it empty for a KPI that does not count';
  end if;
  if new.active and not coalesce(old.active, false) then
    v_end := (select p.period_end from kpi.period_of(new.cadence, work.local_date(now())) p);
    if new.weight is null then
      raise exception using errcode = '22023', message = 'kpi_definitions.active: give it a weight first';
    end if;
    if not exists (select 1 from public.kpi_targets t where t.kpi_code = new.code and t.period_type = new.cadence
                   and t.effective_from <= v_end and t.baseline_value is not null) then
      raise exception using errcode = '22023', message = 'kpi_definitions.active: set a target and a baseline first';
    end if;
  end if;
  return new;
end $$;
comment on function private.kpi_definitions_flow() is
  'P4-T04 (docs/02 F19 step 2): only weight and active change; a KPI counts only with a weight, a target and a baseline.';
create trigger kpi_definitions_flow before update on public.kpi_definitions
  for each row execute function private.kpi_definitions_flow();

-- The weights of one list (the KPIs of a role, or of a department's scorecard) add up to 100, or none is set. Checked
-- after the whole statement, so set_kpi_weights can move weight from one KPI to another.
create function private.kpi_weights_add_up() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  if public.current_person_id() is null then
    return null;
  end if;
  for r in
    select d.role, d.department_code, sum(d.weight) as total,
           string_agg(d.code, ', ' order by d.code) filter (where d.active and d.weight is null) as bare
    from public.kpi_definitions d
    where exists (select 1 from changed c where c.role is not distinct from d.role and c.department_code is not distinct from d.department_code)
    group by d.role, d.department_code
  loop
    if r.bare is not null then
      raise exception using errcode = '22023', message = format('kpi_definitions.weight: %s counts, so it needs a weight', r.bare);
    end if;
    if r.total <> 100 then
      raise exception using errcode = '22023', message = format('kpi_definitions.weight: the weights add up to %s, not 100', trim_scale(r.total));
    end if;
  end loop;
  return null;
end $$;
comment on function private.kpi_weights_add_up() is 'P4-T04: the weights of a role''s or a department''s KPIs add up to 100, or none is set; a KPI that counts has one.';
create trigger kpi_weights_add_up after update on public.kpi_definitions
  referencing new table as changed for each statement execute function private.kpi_weights_add_up();

-- A target from a day on. p_seen: updated_at of the newest target the person was shown for this KPI and scope (null:
-- none). Whoever saved in between is not overwritten. A target already set for that very day is changed; any other day
-- adds one. Returns the new version. Invoker: the policies of kpi_targets decide who may.
create function public.set_kpi_target(p_kpi_code text, p_scope_type text, p_scope_id uuid, p_from date, p_target numeric,
                                      p_baseline numeric, p_seen timestamptz) returns timestamptz
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_newest timestamptz;
  v_cadence public.period_type;
  v_id uuid;
begin
  if not coalesce(public.can_edit_kpi_scope(p_scope_type, p_scope_id), false) then
    raise exception using errcode = '42501', message = 'kpi_targets: not yours to set';
  end if;
  if p_target is null or p_from is null then
    raise exception using errcode = '22023', message = 'kpi_targets.target_value: a target needs a number and a day';
  end if;
  select d.cadence into v_cadence from public.kpi_definitions d where d.code = p_kpi_code;
  if not found then
    raise exception using errcode = '22023', message = 'kpi_targets.kpi_code: not in the KPI catalogue';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(concat_ws('|', 'kpi_targets', p_kpi_code, p_scope_type, p_scope_id), 0));
  select max(t.updated_at) into v_newest from public.kpi_targets t
  where t.kpi_code = p_kpi_code and t.scope_type = p_scope_type and t.scope_id is not distinct from p_scope_id;
  if v_newest is distinct from p_seen then
    raise exception using errcode = '22023', message = 'kpi_targets: the target was changed after this page was opened';
  end if;
  select t.id into v_id from public.kpi_targets t
  where t.kpi_code = p_kpi_code and t.scope_type = p_scope_type and t.scope_id is not distinct from p_scope_id
    and t.period_type = v_cadence and t.effective_from = p_from;
  if found then
    update public.kpi_targets t set target_value = p_target, baseline_value = p_baseline where t.id = v_id;
  else
    insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, baseline_value, effective_from)
    values (p_kpi_code, p_scope_type, p_scope_id, v_cadence, p_target, p_baseline, p_from);
  end if;
  return (select max(t.updated_at) from public.kpi_targets t
          where t.kpi_code = p_kpi_code and t.scope_type = p_scope_type and t.scope_id is not distinct from p_scope_id);
end $$;
comment on function public.set_kpi_target(text, text, uuid, date, numeric, numeric, timestamptz) is
  'P4-T04: sets a KPI target from a day on, as the caller (kpi_targets policies); refused when somebody changed the targets after p_seen (the newest updated_at shown). Money in paise.';

-- All weights of one list at once. p_weights and p_seen are {code: weight or null}: what to store, and what the form was
-- filled from. A code that is left out of either is refused, so nobody drops a KPI they did not see.
create function public.set_kpi_weights(p_role public.app_role, p_department_code text, p_weights jsonb, p_seen jsonb) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_codes text[];
begin
  if not coalesce(public.is_top(), false) then
    raise exception using errcode = '42501', message = 'kpi_definitions: only the Founder and the Business Head set weights';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(concat_ws('|', 'kpi_weights', p_role, p_department_code), 0));
  select coalesce(array_agg(d.code order by d.code collate "C"), '{}') into v_codes from public.kpi_definitions d
  where d.role = p_role and d.department_code is not distinct from p_department_code;
  if v_codes = '{}' or jsonb_typeof(p_weights) is distinct from 'object' or jsonb_typeof(p_seen) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'kpi_definitions.weight: send every KPI of the list';
  end if;
  if array(select k from jsonb_object_keys(p_weights) k order by k collate "C") <> v_codes
     or array(select k from jsonb_object_keys(p_seen) k order by k collate "C") <> v_codes then
    raise exception using errcode = '22023', message = 'kpi_definitions.weight: send every KPI of the list';
  end if;
  if exists (select 1 from public.kpi_definitions d where d.code = any (v_codes)
             and d.weight is distinct from (p_seen ->> d.code)::numeric) then
    raise exception using errcode = '22023', message = 'kpi_definitions.weight: the weights were changed after this page was opened';
  end if;
  update public.kpi_definitions d set weight = (p_weights ->> d.code)::numeric
  where d.code = any (v_codes) and d.weight is distinct from (p_weights ->> d.code)::numeric;
end $$;
comment on function public.set_kpi_weights(public.app_role, text, jsonb, jsonb) is
  'P4-T04: stores the weights of a role''s KPIs, or of a department''s scorecard, in one go, as the caller (Founder, Business Head); refused when they are not the ones shown any more (p_seen) or do not add up to 100.';

-- =====================================================================================================
-- B. Reading
-- =====================================================================================================
-- The target row in force at the end of a period: kpi.target_for, with its baseline and where it comes from.
create function kpi.target_row(p_code text, p_cadence public.period_type, p_subject_type text, p_subject_id uuid, p_period_end date)
  returns setof public.kpi_targets
  language sql stable set search_path = public, pg_temp as $$
  select t.* from public.kpi_targets t
  where t.kpi_code = p_code and t.period_type = p_cadence and t.effective_from <= p_period_end
    and ((t.scope_type = p_subject_type and t.scope_id is not distinct from p_subject_id)
         or (p_subject_type = 'person' and t.scope_type = 'role' and t.scope_id is null))
  order by (t.scope_type = p_subject_type) desc, t.effective_from desc
  limit 1;
$$;

-- Weight and active as they stood at the end of a day: the first change after it still shows them (audit_log.before).
create function kpi.definition_at(p_code text, p_day date) returns table (weight numeric, active boolean)
  language sql stable set search_path = public, pg_temp as $$
  select case when a.before is null then d.weight else (a.before ->> 'weight')::numeric end,
         coalesce(case when a.before is null then d.active else (a.before ->> 'active')::boolean end, false)
  from public.kpi_definitions d
  left join lateral (select x.before from public.audit_log x
                     where x.table_name = 'kpi_definitions' and x.action = 'update' and x.before ->> 'code' = d.code
                       and x.at >= kpi.day_end(p_day)
                     order by x.at, x.id limit 1) a on true
  where d.code = p_code;
$$;

-- The KPIs of a scorecard. A person: their role's, and for a Team Lead their department's (setup.scorecard_codes). A
-- department, a unit, the company: what is measured or has a target for it, and a department's own KPIs. A person's
-- list is their role's of today; kpi_scorecard adds what was measured for them in an earlier role.
create function kpi.scorecard_list(p_scope_type text, p_scope_id uuid) returns table (code text, source text)
  language sql stable set search_path = public, pg_temp as $$
  select s.kpi_code, s.source from public.people p cross join lateral setup.scorecard_codes(p.role, p.department_id) s
  where p_scope_type = 'person' and p.id = p_scope_id
  union all
  select x.code, case when x.own then 'department' else 'measured' end
  from (select d.code, p_scope_type = 'department' and d.department_code is not null
                       and d.department_code = (select dep.code from public.departments dep where dep.id = p_scope_id) as own
        from public.kpi_definitions d) x
  where p_scope_type in ('department', 'unit', 'company')
    and (x.own
         or exists (select 1 from public.kpi_measurements m where m.kpi_code = x.code and m.subject_type = p_scope_type
                    and m.subject_id is not distinct from p_scope_id)
         or exists (select 1 from public.kpi_targets t where t.kpi_code = x.code and t.scope_type = p_scope_type
                    and t.scope_id is not distinct from p_scope_id));
$$;

-- Whose scorecards the caller may open (can_see_kpi_scope), and whether they set targets for them. Themself first.
create function public.kpi_scorecards()
  returns table (scope_type text, scope_id uuid, name text, detail text, can_set boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  with s (ord, scope_type, scope_id, name, detail) as (
    select case when p.id = public.current_person_id() then 0 else 1 end, 'person', p.id, coalesce(p.display_name, p.full_name), p.role::text
    from public.people p
    where p.id = public.current_person_id()
       or (p.employment_status <> 'exited' and exists (select 1 from setup.scorecard_codes(p.role, p.department_id)))
    union all
    select 2, 'department', d.id, d.name, u.name
    from public.departments d left join public.business_units u on u.id = d.unit_id where coalesce(d.active, true)
    union all
    select 3, 'unit', u.id, u.name, null from public.business_units u where coalesce(u.active, true)
    union all
    select 4, 'company', null, 'Company', null
  )
  select s.scope_type, s.scope_id, s.name, s.detail, public.can_edit_kpi_scope(s.scope_type, s.scope_id)
  from s where public.current_person_id() is not null and public.can_see_kpi_scope(s.scope_type, s.scope_id)
  order by s.ord, s.name, s.scope_id;
$$;
comment on function public.kpi_scorecards() is
  'P4-T04: the scorecards the caller may open (can_see_kpi_scope): their own, people, departments, units, the company; can_set: they set targets for it (can_edit_kpi_scope).';

-- One scorecard. p_finished: the last period that is over instead of the running one. p_code: only this KPI, also when
-- it is measured for the person but not on their role's list any more. Nothing when the caller may not see the scorecard.
-- After a change of role (or of department, for a Team Lead) what was measured for the person in the running or the last
-- finished period stays on their scorecard, as source 'earlier'; role and department_code say whose KPI it is.
-- A KPI that is not shown to the caller (can_see_kpi: HR and money) comes with hidden = true and no figure at all.
--   source      role, department (a department's own list), earlier (see above) or measured
--   counted     what the number is, in words (kpi.registry); null: no formula is built yet
--   target      in force at the end of the period: the row's, for a running period what is set now
--   role_target the role's target now, for a person: what holds for them without one of their own
--   past        up to 12 periods, oldest first, the shown one last, with the same target as above; split: several
--               numbers that are never one (breakdown status:split_only)
create function public.kpi_scorecard(p_scope_type text, p_scope_id uuid, p_finished boolean default false, p_code text default null)
  returns table (code text, name text, formula text, unit public.kpi_unit, direction text, cadence public.period_type,
                 role public.app_role, department_code text, source text, counted text, hidden boolean, active boolean,
                 weight numeric, target numeric, baseline numeric, target_from date, target_scope text, measurement_id uuid,
                 period_start date, period_end date, running boolean, numerator numeric, denominator numeric, actual numeric,
                 data_complete boolean, breakdown jsonb, computed_at timestamptz, role_target numeric, past jsonb)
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
    from codes c join public.kpi_definitions d on d.code = c.code join now_ n on n.cadence = d.cadence
  )
  select k.code, k.name, k.formula, k.unit, k.direction, k.cadence, k.role, k.department_code, k.source, r.measures, k.hidden,
         case when not k.hidden then s.active end, case when not k.hidden then s.weight end,
         case when m.id is null or m.running then t.target_value else m.target_value end,
         t.baseline_value, t.effective_from, t.scope_type, m.id, m.period_start, m.period_end, m.running,
         m.numerator, m.denominator, m.actual_value, m.data_complete, m.breakdown, m.computed_at,
         case when p_scope_type = 'person' and not k.hidden then kpi.target_for(k.code, k.cadence, 'role', null, k.running_end) end, coalesce(h.past, '[]')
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
  order by k.source in ('measured', 'earlier'), k.department_code nulls first, k.code;
$$;
comment on function public.kpi_scorecard(text, uuid, boolean, text) is
  'P4-T04: one KPI scorecard for a caller who may see it (can_see_kpi_scope): value, period, target, weight, whether it counts, and past periods; a KPI not shown to them (can_see_kpi) has hidden = true and no figure.';

-- A name and a page for a record that was counted. Only for records the caller may open; only titles, no notes, no
-- contact and no amount. path is null where the panel has no page for the record. A type that is not here (a later KPI)
-- is still listed, by its type alone.
create function kpi.record_card(p_type text, p_id uuid, out label text, out path text)
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_brand uuid;
  v_project uuid;
  v_deal uuid;
begin
  case p_type
    when 'project' then
      select p.code || ' · ' || p.name, '/projects/' || p.code into label, path from public.projects p where p.id = p_id;
    when 'milestone' then
      select m.name || ' · due ' || to_char(m.due_on, 'DD Mon YYYY'), m.project_id into label, v_project from public.milestones m where m.id = p_id;
    when 'defect' then
      select x.title, '/tech/defects/' || x.id into label, path from public.defects x where x.id = p_id;
    when 'release' then
      select 'Release ' || x.version, '/tech/releases/' || x.id into label, path from public.releases x where x.id = p_id;
    when 'incident' then
      select 'Incident of ' || to_char(x.started_at at time zone work.time_zone(), 'DD Mon YYYY'), '/tech/incidents/' || x.id
        into label, path from public.incidents x where x.id = p_id;
    when 'evaluation' then
      select x.metric, '/tech/evaluations/' || x.id into label, path from public.evaluations x where x.id = p_id;
    when 'task' then
      select t.key || ' · ' || t.title, '/tasks/' || t.key into label, path from public.tasks t where t.id = p_id;
    when 'brand' then
      select b.name, '/brands/' || b.slug into label, path from public.brands b where b.id = p_id;
    when 'opportunity' then
      select o.code || ' · ' || o.company_name, '/sales/' || o.code into label, path from public.opportunities o where o.id = p_id;
    when 'call' then
      select initcap(replace(c.kind::text, '_', ' ')) || ' call'
             || coalesce(' of ' || to_char(coalesce(c.held_at, c.scheduled_at) at time zone work.time_zone(), 'DD Mon YYYY'), ''),
             c.opportunity_id, c.brand_id into label, v_deal, v_brand from public.calls c where c.id = p_id;
    when 'proposal' then
      select 'Proposal version ' || x.version, x.opportunity_id into label, v_deal from public.proposals x where x.id = p_id;
    when 'sow' then
      select 'SOW version ' || x.version, x.opportunity_id, x.brand_id into label, v_deal, v_brand from public.sows x where x.id = p_id;
    when 'sow_item' then
      select x.deliverable, s.opportunity_id, s.brand_id into label, v_deal, v_brand
      from public.sow_items x join public.sows s on s.id = x.sow_id where x.id = p_id;
    when 'contract' then
      select 'Contract ' || coalesce(x.number, '(no number)'), x.opportunity_id, x.brand_id into label, v_deal, v_brand
      from public.contracts x where x.id = p_id;
    when 'onboarding_item' then
      select x.label, x.opportunity_id, x.brand_id into label, v_deal, v_brand from public.onboarding_items x where x.id = p_id;
    when 'invoice' then
      select 'Invoice ' || coalesce(x.number, '(no number)'), '/billing/' || x.id into label, path from public.invoices x where x.id = p_id;
    when 'client_report' then
      select 'Report ' || to_char(x.period_start, 'DD Mon') || ' to ' || to_char(x.period_end, 'DD Mon YYYY'), x.brand_id
        into label, v_brand from public.client_reports x where x.id = p_id;
    when 'client_issue' then
      select 'Client issue of ' || to_char(x.raised_on, 'DD Mon YYYY'), x.brand_id into label, v_brand from public.client_issues x where x.id = p_id;
    when 'content_item' then
      select x.title, x.brand_id into label, v_brand from public.content_items x where x.id = p_id;
    when 'studio_item' then
      select x.title, '/studio/' || x.id into label, path from public.studio_items x where x.id = p_id;
    when 'ad_account' then
      select x.name, '/agency/ads/' || x.id into label, path from public.ad_accounts x where x.id = p_id;
    when 'decision' then
      select x.title, '/decisions' into label, path from public.decisions x where x.id = p_id;
    when 'department' then
      select x.name into label from public.departments x where x.id = p_id;
    when 'department_summary' then
      select d.name || ' · week of ' || to_char(x.week_start - 7, 'DD Mon YYYY'), '/updates/weekly?summary=' || x.id
        into label, path from public.department_summaries x join public.departments d on d.id = x.department_id where x.id = p_id;
    when 'daily_update' then
      select coalesce(p.display_name, p.full_name) || ' · ' || to_char(x.work_date, 'DD Mon YYYY'), '/updates?update=' || x.id
        into label, path from public.daily_updates x join public.people p on p.id = x.person_id where x.id = p_id;
    when 'handoff' then
      select coalesce(a.name, 'A department') || ' to ' || coalesce(b.name, 'a department') || coalesce(' · due ' || to_char(x.due_on, 'DD Mon YYYY'), ''), '/handoffs'
        into label, path from public.handoffs x left join public.departments a on a.id = x.from_department_id
        left join public.departments b on b.id = x.to_department_id where x.id = p_id;
    when 'blocker' then
      select 'Blocker' || coalesce(' on ' || t.key, ''), '/blockers' into label, path
      from public.blockers x left join public.tasks t on t.id = x.task_id where x.id = p_id;
    when 'thread' then
      select t.record_label, coalesce((threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_link_path, '/inbox') || '?thread=' || t.id
        into label, path from public.threads t where t.id = p_id;
    when 'meeting' then
      select x.title, '/calendar' into label, path from public.meetings x where x.id = p_id;
    when 'person' then
      select coalesce(x.display_name, x.full_name), '/people/' || x.id into label, path from public.people x where x.id = p_id;
    else
      label := null;
  end case;
  if path is null and v_project is not null then
    select '/projects/' || p.code into path from public.projects p where p.id = v_project;
  end if;
  if path is null and v_brand is not null and public.can_see_brand(v_brand) then
    select '/brands/' || b.slug into path from public.brands b where b.id = v_brand;
  end if;
  if path is null and v_deal is not null and public.can_see_opportunity(v_deal) then
    select '/sales/' || o.code into path from public.opportunities o where o.id = v_deal;
  end if;
end $$;

-- The records behind a number, a page at a time (P4-T01 review L-8: asking for thousands at once takes seconds):
-- {total, from, closed, records: [{type, label, path}]}. closed: how many of this page the caller may not open; they
-- learn the count, never which. Null when the caller may not read the measurement. The rule is that of
-- kpi_measurement_records.
create function public.kpi_measurement_record_page(p_measurement_id uuid, p_from int default 0, p_limit int default 25) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  m public.kpi_measurements;
  v_types text[];
  v_type text;
  v_id uuid;
  v_label text;
  v_path text;
  v_open boolean;
  v_closed int := 0;
  v_records jsonb := '[]';
  v_from int := least(greatest(coalesce(p_from, 0), 0), 1000000);
begin
  select * into m from public.kpi_measurements x where x.id = p_measurement_id;
  if not found or not public.can_see_kpi(m.kpi_code, m.subject_type, m.subject_id) then
    return null;
  end if;
  v_types := coalesce((select r.records from kpi.registry() r where r.code = m.kpi_code limit 1), '{}');
  foreach v_id in array coalesce(m.source_record_ids[v_from + 1 : v_from + least(greatest(coalesce(p_limit, 25), 1), 50)], '{}') loop
    v_open := false;
    foreach v_type in array v_types loop
      if v_type = 'department' then
        v_open := exists (select 1 from public.departments d where d.id = v_id);
      else
        v_open := coalesce(public.can_see_record(v_type, v_id), false);
      end if;
      exit when v_open;
    end loop;
    if v_open then
      select c.label, c.path into v_label, v_path from kpi.record_card(v_type, v_id) c;
      v_records := v_records || jsonb_build_object('type', v_type, 'label', v_label, 'path', v_path);
    else
      v_closed := v_closed + 1;
    end if;
  end loop;
  return jsonb_build_object('total', coalesce(cardinality(m.source_record_ids), 0), 'from', v_from, 'closed', v_closed, 'records', v_records);
end $$;
comment on function public.kpi_measurement_record_page(uuid, int, int) is
  'P4-T04 (docs/02 F19 step 4): a page of the records counted in a KPI measurement: name and link of those the caller may open, and how many they may not; null when they may not read the measurement.';

-- Who set what, newest first: the weight and whether it counts, and the targets that hold for this scorecard (for a
-- person also the role's). From the audit log, which only the Founder reads as a whole; here for whoever may read this
-- KPI on this scorecard.
create function public.kpi_changes(p_kpi_code text, p_scope_type text, p_scope_id uuid)
  returns table (at timestamptz, who text, what text, was numeric, became numeric, baseline numeric, valid_from date, target_scope text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select x.* from (
    select a.at, threads.person_name(a.actor_id), c.what, c.was, c.became, null::numeric, null::date, null::text
    from public.audit_log a
    cross join lateral (values
      ('weight', (a.before ->> 'weight')::numeric, (a.after ->> 'weight')::numeric),
      (case when coalesce((a.after ->> 'active')::boolean, false) then 'counts' else 'tracking_only' end,
       coalesce((a.before ->> 'active')::boolean, false)::int::numeric, coalesce((a.after ->> 'active')::boolean, false)::int::numeric)) c(what, was, became)
    where a.table_name = 'kpi_definitions' and a.action = 'update' and a.after ->> 'code' = p_kpi_code and c.was is distinct from c.became
    union all
    select a.at, threads.person_name(a.actor_id), 'target',
           case when a.action = 'update' then (a.before ->> 'target_value')::numeric end, (a.after ->> 'target_value')::numeric,
           (a.after ->> 'baseline_value')::numeric, (a.after ->> 'effective_from')::date, a.after ->> 'scope_type'
    from public.audit_log a
    where a.table_name = 'kpi_targets' and a.action in ('insert', 'update') and a.after ->> 'kpi_code' = p_kpi_code
      and ((a.after ->> 'scope_type' = p_scope_type and (a.after ->> 'scope_id')::uuid is not distinct from p_scope_id)
           or (p_scope_type = 'person' and a.after ->> 'scope_type' = 'role'))
  ) x (at, who, what, was, became, baseline, valid_from, target_scope)
  where public.can_see_kpi(p_kpi_code, p_scope_type, p_scope_id)
  order by x.at desc, x.what limit 50;
$$;
comment on function public.kpi_changes(text, text, uuid) is
  'P4-T04: the last 50 changes of a KPI''s weight, of whether it counts and of its targets on a scorecard, with who and when, for a caller who may read that KPI there (can_see_kpi).';

-- =====================================================================================================
-- C. Grants
-- =====================================================================================================
revoke all on function private.kpi_targets_flow(), private.kpi_definitions_flow(), private.kpi_weights_add_up() from public, anon, authenticated;
revoke all on function public.set_kpi_target(text, text, uuid, date, numeric, numeric, timestamptz),
  public.set_kpi_weights(public.app_role, text, jsonb, jsonb), public.kpi_scorecards(), public.kpi_scorecard(text, uuid, boolean, text),
  public.kpi_measurement_record_page(uuid, int, int), public.kpi_changes(text, text, uuid) from public, anon;
grant execute on function public.set_kpi_target(text, text, uuid, date, numeric, numeric, timestamptz),
  public.set_kpi_weights(public.app_role, text, jsonb, jsonb), public.kpi_scorecards(), public.kpi_scorecard(text, uuid, boolean, text),
  public.kpi_measurement_record_page(uuid, int, int), public.kpi_changes(text, text, uuid) to authenticated;
revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
