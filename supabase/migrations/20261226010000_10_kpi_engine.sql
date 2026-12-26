-- P4-T01 (1 of 2): the KPI engine (docs/02 F19, docs/07 §5; spec kpi_definitions, kpi_targets,
-- kpi_measurements). The functions of the Founder, Business Head, Digital Marketing Head and Operations
-- Head KPIs are in 20261226011000_10_kpi_management.
--
--   A. Schema kpi, its types and kpi.runs (one row per nightly run, with the KPIs that failed).
--   B. Days and periods.
--   C. Who a row is for (subjects) and kpi.rollup: facts in, one result per subject out.
--   D. kpi.registry(), kpi.target_for(), kpi.write_rows() (the one writer), kpi.compute(), kpi.compute_all().
--   E. source_record_ids is not readable through the API; public.kpi_measurement_records() gives the
--      records of a measurement that the caller may open.
--   F. The nightly job, 01:00 IST.
--
-- HOW TO ADD A KPI (P4-T02, P4-T03): in your own migration, touching nothing here:
--   1. create function kpi.<code in lower case, - as _>(p_from date, p_to date) returns setof kpi.result
--      language sql or plpgsql, stable, set search_path = public, pg_temp. AM-07 is kpi.am_07.
--      p_from and p_to are the days to count, both included, IST. p_to is never later than yesterday.
--   2. create function kpi.registry_<area>() with the columns of kpi.registry(), one row per KPI of yours.
--      kpi.registry() reads every kpi.registry_*() function, so nobody edits a shared list.
--   3. revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
--   Most KPIs are: select the facts, then return kpi.rollup(facts, how, tracked, subjects).
--   Put day bounds in brackets, (select kpi.day_end(p_to)), so they are worked out once and not per row.
--
-- RULES
--   * Ratios are the sum over the sum (G-11): a fact carries a numerator and a denominator, and only the sums
--     are divided. A KPI has one number per subject; unlike numbers are never added up.
--   * A record whose input is missing or stale is left out of both sums, and the row says data_complete =
--     false (G-10). When nothing could be counted the numbers are null, never 0.
--   * Nothing due in the period, on a register that is in use: 0 of 0, no value, data_complete = true.
--   * Money is paise (G-08). Days are days in work.time_zone() (G-09).
--   * TODO(Q-18): every KPI is measured whether kpi_definitions.active is set or not, and nothing is scored:
--     no weight is read here. target_value is filled only where somebody set a target.
--   * TODO(Q-14): internal brands (brands.kind) are left out of client counts, revenue, invoices and
--     renewals. Their work counts in the delivery KPIs.

-- =====================================================================================================
-- A. Schema, types, runs
-- =====================================================================================================
create schema if not exists kpi;
comment on schema kpi is 'KPI engine (P4-T01): kpi.compute_all() and one function per KPI. Not exposed through the Data API; owner only.';
revoke all on schema kpi from public;

-- One record a KPI looked at.
--   num, den        what it adds to the numerator and the denominator (den null for a plain count or sum)
--   missing         an input is missing or stale: not counted, and the row is not complete
--   *_ids           where it belongs; it counts for a subject that shares one of them
--   source_ids      the records to show for it (kpi_measurements.source_record_ids)
create type kpi.fact as (num numeric, den numeric, missing boolean, unit_ids uuid[], department_ids uuid[],
                         person_ids uuid[], source_ids uuid[]);
-- One row to write. everything: every fact counts. Otherwise the facts of these units, departments, people.
create type kpi.subject as (subject_type text, subject_id uuid, everything boolean, unit_ids uuid[],
                            department_ids uuid[], person_ids uuid[]);
create type kpi.result as (subject_type text, subject_id uuid, numerator numeric, denominator numeric,
                           actual_value numeric, source_record_ids uuid[], data_complete boolean);

-- The record of the nightly runs. Not a business table and not in the spec: nobody reads it through the API,
-- and an error message may quote a value. The audit log takes no such rows (audit.check_insert).
create table kpi.runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  day date not null,
  kpis int,
  rows_written int,
  failures jsonb not null default '[]'::jsonb
);
comment on table kpi.runs is
  'P4-T01: one row per kpi.compute_all(): the day, KPIs and rows written, and [{code, period_start, sqlstate, message}] for each KPI that failed. Owner only.';
alter table kpi.runs enable row level security;
create policy runs_select on kpi.runs for select to authenticated using (false);
create policy runs_insert on kpi.runs for insert to authenticated with check (false);
create policy runs_update on kpi.runs for update to authenticated using (false) with check (false);
revoke all on kpi.runs from public, anon, authenticated, service_role;

-- =====================================================================================================
-- B. Days and periods
-- =====================================================================================================
create or replace function kpi.day_start(p_day date) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select p_day::timestamp at time zone work.time_zone();
$$;
-- The first moment after the day (use with <).
create or replace function kpi.day_end(p_day date) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select (p_day + 1)::timestamp at time zone work.time_zone();
$$;

-- The period of a cadence that holds a day: the day; Monday to Sunday; the calendar month; the calendar
-- quarter. A review cycle is a quarter (performance_reviews.cycle, "e.g. 2027-Q1").
create or replace function kpi.period_of(p_cadence public.period_type, p_day date,
                                         out period_start date, out period_end date)
  language sql immutable set search_path = public, pg_temp as $$
  select x.s, case p_cadence when 'day' then x.s when 'week' then x.s + 6
                             when 'month' then (x.s + interval '1 month')::date - 1
                             else (x.s + interval '3 months')::date - 1 end
  from (select case p_cadence when 'day' then p_day
                              when 'week' then p_day - (extract(isodow from p_day)::int - 1)
                              when 'month' then date_trunc('month', p_day::timestamp)::date
                              else date_trunc('quarter', p_day::timestamp)::date end as s) x;
$$;

-- =====================================================================================================
-- C. Subjects and the roll-up
-- =====================================================================================================
-- The whole company (read by the Founder, the Business Head and HR: can_see_kpi_scope).
create or replace function kpi.company() returns kpi.subject[]
  language sql immutable set search_path = public, pg_temp as $$
  select array[row('company', null, true, null, null, null)::kpi.subject];
$$;

-- People who held the role in the period: not left before it, joined and took the role by its last day.
create or replace function kpi.people_of(p_role public.app_role, p_from date, p_to date) returns setof uuid
  language sql stable set search_path = public, pg_temp as $$
  select p.id from public.people p
  where p.role = p_role and p.employment_status <> 'exited'
    and (p.exit_on is null or p.exit_on >= p_from)
    and (p.joined_on is null or p.joined_on <= p_to)
    and (p.role_changed_at is null or p.role_changed_at < kpi.day_end(p_to));
$$;

-- A row on the scorecard of everyone who holds the role: over the whole company, or over one unit.
create or replace function kpi.holders(p_role public.app_role, p_from date, p_to date, p_unit_code text default null)
  returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('person', p, p_unit_code is null,
           (select array_agg(u.id) from public.business_units u where u.code = p_unit_code),
           (select array_agg(d.id) from public.departments d join public.business_units u on u.id = d.unit_id
            where u.code = p_unit_code), null)::kpi.subject), '{}')
  from kpi.people_of(p_role, p_from, p_to) p;
$$;

-- A row for each person of the role over their own facts (fact.person_ids).
create or replace function kpi.each_person(p_role public.app_role, p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('person', p, false, null, null, array[p])::kpi.subject), '{}')
  from kpi.people_of(p_role, p_from, p_to) p;
$$;

-- A row for each Operations Head over the units and departments they oversee (docs/04 §1): grants live at the
-- end of the period, and units they head. The reach of private.unit_ids, without stand-in turns.
create or replace function kpi.overseers(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  with g as (
    select p.id as person, a.scope_type::text as kind, a.scope_id as id
    from kpi.people_of('operations_head', p_from, p_to) p(id)
    join public.access_grants a on a.person_id = p.id
    where a.scope_type in ('unit', 'department') and a.created_at < kpi.day_end(p_to)
      and (a.expires_at is null or a.expires_at >= kpi.day_end(p_to))
    union
    select p.id, 'unit', u.id
    from kpi.people_of('operations_head', p_from, p_to) p(id) join public.business_units u on u.head_person_id = p.id
  )
  select coalesce(array_agg(row('person', p.id, false,
           array(select g.id from g where g.person = p.id and g.kind = 'unit'),
           array(select g.id from g where g.person = p.id and g.kind = 'department'
                 union select d.id from g join public.departments d on d.unit_id = g.id
                 where g.person = p.id and g.kind = 'unit'), null)::kpi.subject), '{}')
  from kpi.people_of('operations_head', p_from, p_to) p(id);
$$;

-- A row per active unit (or one), over facts of the unit and of its departments.
create or replace function kpi.units(p_code text default null) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('unit', u.id, false, array[u.id],
           array(select d.id from public.departments d where d.unit_id = u.id), null)::kpi.subject), '{}')
  from public.business_units u where coalesce(u.active, true) and (p_code is null or u.code = p_code);
$$;

-- A row per active department (of one unit).
create or replace function kpi.departments(p_unit_code text default null) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('department', d.id, false, null, array[d.id], null)::kpi.subject), '{}')
  from public.departments d join public.business_units u on u.id = d.unit_id
  where coalesce(d.active, true) and (p_unit_code is null or u.code = p_unit_code);
$$;

-- Facts to results. p_how:
--   pct     100 x sum(num) / sum(den), 2 decimals         ratio   sum(num) / sum(den), 4 decimals
--   of      sum(num), out of sum(den)                      sum     sum(num); no denominator
-- p_tracked: false when nothing of this kind had ever been recorded by the end of the period, so an empty
-- period means "not in use", not "none" (ignored when there are facts).
create or replace function kpi.rollup(p_facts kpi.fact[], p_how text, p_tracked boolean, p_subjects kpi.subject[])
  returns setof kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  s kpi.subject;
  r kpi.result;
  v_num numeric;
  v_den numeric;
  v_counted int;
  v_missing int;
  v_known boolean;
begin
  if p_how is null or p_how not in ('pct', 'ratio', 'of', 'sum') then
    raise exception using errcode = '22023', message = 'kpi.rollup: how is pct, ratio, of or sum';
  end if;
  foreach s in array coalesce(p_subjects, '{}') loop
    -- Someone who oversees nothing has nothing to measure: not a 0.
    v_known := s.everything or cardinality(coalesce(s.unit_ids, '{}') || coalesce(s.department_ids, '{}')
                                           || coalesce(s.person_ids, '{}')) > 0;
    select coalesce(sum(f.num) filter (where not f.missing), 0), coalesce(sum(f.den) filter (where not f.missing), 0),
           count(*) filter (where not f.missing), count(*) filter (where f.missing)
      into v_num, v_den, v_counted, v_missing
    from (select x.num, x.den, coalesce(x.missing, false) as missing, x.unit_ids, x.department_ids, x.person_ids
          from unnest(p_facts) x) f
    where s.everything or f.unit_ids && s.unit_ids or f.department_ids && s.department_ids or f.person_ids && s.person_ids;

    r := row(s.subject_type, s.subject_id, null, null, null, '{}'::uuid[], null)::kpi.result;
    r.data_complete := v_known and v_missing = 0
                       and (coalesce(p_tracked, false) or cardinality(coalesce(p_facts, '{}')) > 0);
    if v_counted > 0 or r.data_complete then
      r.numerator := v_num;
      r.denominator := case when p_how <> 'sum' then v_den end;
      r.actual_value := case p_how when 'sum' then v_num
                                   when 'of' then case when v_den > 0 then v_num end
                                   when 'pct' then round(100 * v_num / nullif(v_den, 0), 2)
                                   else round(v_num / nullif(v_den, 0), 4) end;
      r.source_record_ids := array(
        select distinct i from unnest(p_facts) f, unnest(f.source_ids) i
        where not coalesce(f.missing, false) and i is not null
          and (s.everything or f.unit_ids && s.unit_ids or f.department_ids && s.department_ids
               or f.person_ids && s.person_ids)
        order by i);
    end if;
    return next r;
  end loop;
end $$;

-- =====================================================================================================
-- D. Registry, targets, writer, compute
-- =====================================================================================================
-- Every kpi.registry_<area>() unioned (as alerts.rules()). Columns:
--   code       kpi_definitions.code; the function is kpi.<code, lower case, - as _>
--   snapshot   true when the KPI reads how things are now (a health colour, a deal's stage) and the panel keeps
--              no history of it. A past period of such a KPI is never worked out again: its rows stay.
--   records    the record types of its source ids, as public.can_see_record names them ('department' too)
--   measures   what the number is, and what the formula names that one number cannot hold
create or replace function kpi.registry()
  returns table (code text, snapshot boolean, records text[], measures text)
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  f text;
begin
  for f in
    select p.proname::text from pg_catalog.pg_proc p
    where p.pronamespace = 'kpi'::regnamespace and p.proname like 'registry\_%' and p.pronargs = 0
    order by p.proname
  loop
    return query execute format('select r.code, r.snapshot, r.records, r.measures from kpi.%I() r', f);
  end loop;
end $$;

create or replace function kpi.function_of(p_code text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select replace(lower(p_code), '-', '_');
$$;

-- The target in force at the end of the period: the subject's own; for a person, else the role's target
-- (scope_type 'role' has no id: a KPI belongs to one role). Never one of another scope.
create or replace function kpi.target_for(p_code text, p_cadence public.period_type, p_subject_type text,
                                          p_subject_id uuid, p_period_end date) returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select t.target_value from public.kpi_targets t
  where t.kpi_code = p_code and t.period_type = p_cadence and t.effective_from <= p_period_end
    and ((t.scope_type = p_subject_type and t.scope_id is not distinct from p_subject_id)
         or (p_subject_type = 'person' and t.scope_type = 'role' and t.scope_id is null))
  order by (t.scope_type = p_subject_type) desc, t.effective_from desc
  limit 1;
$$;

-- The one writer of kpi_measurements. One row per KPI, subject and period: a second run updates it in place.
-- p_keep: a snapshot KPI of a past period. Rows already there stay; where there is none, the row says that
-- the number is not known (null, not complete).
create or replace function kpi.write_rows(p_code text, p_cadence public.period_type, p_start date, p_end date,
                                          p_results kpi.result[], p_keep boolean) returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  n int;
begin
  if exists (select 1 from unnest(p_results) r
             where r.subject_type is null or r.subject_type not in ('person', 'department', 'unit', 'company')
                or (r.subject_type = 'company') <> (r.subject_id is null) or r.data_complete is null) then
    raise exception using errcode = '22023',
      message = format('%s: a result needs a person, department, unit (with its id) or company, and data_complete', p_code);
  end if;
  if p_keep then
    insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, target_value,
                                         source_record_ids, data_complete, computed_at)
    select p_code, r.subject_type, r.subject_id, p_start, p_end,
           kpi.target_for(p_code, p_cadence, r.subject_type, r.subject_id, p_end), '{}', false, now()
    from unnest(p_results) r
    on conflict (kpi_code, subject_type, subject_id, period_start, period_end) do nothing;
  else
    insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator,
                                         denominator, actual_value, target_value, source_record_ids, data_complete, computed_at)
    select p_code, r.subject_type, r.subject_id, p_start, p_end, r.numerator, r.denominator, r.actual_value,
           kpi.target_for(p_code, p_cadence, r.subject_type, r.subject_id, p_end),
           coalesce(r.source_record_ids, '{}'), r.data_complete, now()
    from unnest(p_results) r
    on conflict (kpi_code, subject_type, subject_id, period_start, period_end) do update
      set numerator = excluded.numerator, denominator = excluded.denominator, actual_value = excluded.actual_value,
          target_value = excluded.target_value, source_record_ids = excluded.source_record_ids,
          data_complete = excluded.data_complete, computed_at = excluded.computed_at;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- One KPI for the period of its cadence that holds p_day (default yesterday). Counts finished days only, so
-- what falls due later today or this week is not yet late. Safe to repeat. Errors go to the caller.
create or replace function kpi.compute(p_code text, p_day date default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_yesterday date := work.local_date(now()) - 1;
  v_cadence public.period_type;
  v_snapshot boolean;
  v_start date;
  v_end date;
  v_results kpi.result[];
begin
  select d.cadence into v_cadence from public.kpi_definitions d where d.code = p_code;
  if not found then
    raise exception using errcode = '22023', message = format('kpi.compute: %s is not in the KPI catalogue', coalesce(p_code, 'null'));
  end if;
  select r.snapshot into v_snapshot from kpi.registry() r where r.code = p_code;
  if not found then
    raise exception using errcode = '22023', message = format('kpi.compute: %s has no kpi.registry_<area>() row', p_code);
  end if;
  select p.period_start, p.period_end into v_start, v_end
  from kpi.period_of(v_cadence, coalesce(p_day, v_yesterday)) p;
  if v_start > v_yesterday then
    raise exception using errcode = '22023', message = format('kpi.compute: %s has no finished day in the period from %s', p_code, v_start);
  end if;
  execute format('select coalesce(array_agg(x), ''{}'') from kpi.%I($1, $2) x', kpi.function_of(p_code))
    into v_results using v_start, least(v_end, v_yesterday);
  return kpi.write_rows(p_code, v_cadence, v_start, v_end, v_results, coalesce(v_snapshot, false) and v_end < v_yesterday);
end $$;
comment on function kpi.compute(text, date) is
  'P4-T01 (docs/02 F19): works out one KPI for the period that holds the day (default yesterday, IST) and writes its kpi_measurements rows. Safe to repeat. Owner only.';

-- Every registered KPI: the period that holds p_day (default yesterday), and the one before it, for what was
-- recorded late. A snapshot KPI only the first. A KPI that fails changes nothing of the others: its rows of
-- that period are marked not complete, because they are stale, and kpi.runs keeps the error.
create or replace function kpi.compute_all(p_day date default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date := coalesce(p_day, work.local_date(now()) - 1);
  v_run bigint;
  r record;
  v_period_day date;
  v_start date;
  v_state text;
  v_message text;
  v_failures jsonb := '[]'::jsonb;
  v_kpis int := 0;
  v_rows int := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kpi.compute_all'));
  insert into kpi.runs (day) values (v_day) returning id into v_run;
  for r in select x.code, bool_or(x.snapshot) as snapshot, min(d.cadence) as cadence
           from kpi.registry() x left join public.kpi_definitions d on d.code = x.code
           group by x.code order by x.code
  loop
    v_kpis := v_kpis + 1;
    v_start := (select p.period_start from kpi.period_of(r.cadence, v_day) p);
    foreach v_period_day in array case when coalesce(r.snapshot, false) or r.cadence is null then array[v_day]
                                       else array[v_start - 1, v_day] end loop
      begin
        v_rows := v_rows + kpi.compute(r.code, v_period_day);
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
        v_start := (select p.period_start from kpi.period_of(r.cadence, v_period_day) p);
        update public.kpi_measurements m set data_complete = false
        where m.kpi_code = r.code and m.period_start = v_start and m.data_complete;
        v_failures := v_failures || jsonb_build_object('code', r.code, 'period_start', v_start,
                                                       'sqlstate', v_state, 'message', left(v_message, 500));
        raise warning 'kpi.compute_all: % failed for the period from % (%)', r.code, v_start, v_state;
      end;
    end loop;
  end loop;
  update kpi.runs set finished_at = clock_timestamp(), kpis = v_kpis, rows_written = v_rows, failures = v_failures
  where id = v_run;
  return jsonb_build_object('day', v_day, 'kpis', v_kpis, 'rows', v_rows, 'failures', v_failures,
    'not_built', (select count(*) from public.kpi_definitions d
                  where not exists (select 1 from kpi.registry() x where x.code = d.code)));
end $$;
comment on function kpi.compute_all(date) is
  'P4-T01 (docs/02 jobs, 01:00 IST): every registered KPI for the period that holds the day (default yesterday) and, unless it is a snapshot, the period before. One failing KPI does not stop the others (kpi.runs). Owner only.';

-- =====================================================================================================
-- E. The records behind a number
-- =====================================================================================================
-- Whoever may read a measurement may read the number (kpi_measurements_select, unchanged), but not every
-- record it was counted from: HR reads all measurements and no tasks. So the id list is not readable, and
-- the records come from a function that asks public.can_see_record for each. A column added to
-- kpi_measurements later is not readable until a migration grants it.
revoke select on public.kpi_measurements from authenticated, anon;
grant select (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator,
              actual_value, target_value, data_complete, computed_at, created_at, created_by, updated_at, updated_by)
  on public.kpi_measurements to authenticated;

create or replace function public.kpi_measurement_records(p_measurement_id uuid)
  returns table (record_type text, record_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.type, i.id
  from public.kpi_measurements m
  join kpi.registry() r on r.code = m.kpi_code
  cross join lateral unnest(r.records) t(type)
  cross join lateral unnest(m.source_record_ids) i(id)
  where m.id = p_measurement_id
    and public.can_see_kpi_scope(m.subject_type, m.subject_id)
    -- Departments are directory data: everyone signed in reads them, and whoever gets here is signed in.
    and case when t.type = 'department' then exists (select 1 from public.departments d where d.id = i.id)
             else public.can_see_record(t.type, i.id) end
  order by 1, 2;
$$;
comment on function public.kpi_measurement_records(uuid) is
  'P4-T01 (docs/02 F19 step 4): the records counted in a KPI measurement that the caller may open (can_see_record), for a caller who may read the measurement; empty otherwise.';
revoke all on function public.kpi_measurement_records(uuid) from public, anon;
grant execute on function public.kpi_measurement_records(uuid) to authenticated;

-- =====================================================================================================
-- F. The nightly job
-- =====================================================================================================
-- Its own function, so private.schedule_kiganto_jobs (20261225082000) is not redefined. pg_cron is UTC:
-- 19:30 UTC = 01:00 IST.
create or replace function private.schedule_kpi_job(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'KPI job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return 0;
    end if;
    raise exception 'the KPI job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-kpi-compute', '30 19 * * *', $j$select kpi.compute_all()$j$);
  return 1;
end $$;
comment on function private.schedule_kpi_job(boolean) is
  'P4-T01: schedules kiganto-kpi-compute, kpi.compute_all() at 01:00 IST (idempotent; staging and production only). postgres only.';
revoke all on function private.schedule_kpi_job(boolean) from public, anon, authenticated, service_role;
select private.schedule_kpi_job(true);

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
