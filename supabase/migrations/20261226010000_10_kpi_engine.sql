-- P4-T01 (1 of 2): the KPI engine (docs/02 F19, docs/07 §5; spec kpi_definitions, kpi_targets,
-- kpi_measurements). The functions of the Founder, Business Head, Digital Marketing Head and Operations
-- Head KPIs are in 20261226011000_10_kpi_management; who accepts a milestone is in 20261226091000.
--
--   A. Column kpi_measurements.breakdown (spec first), schema kpi, its types and kpi.runs.
--   B. Days and periods.
--   C. How things stood then: the audit log as history.
--   D. Who a row is for (subjects) and kpi.rollup: facts in, one result per subject out.
--   E. kpi.registry(), kpi.target_for(), kpi.write_rows() (the one writer), kpi.compute(), kpi.compute_all().
--   F. Who reads a KPI: public.can_see_kpi(), and the records behind a number.
--   G. The nightly job, 01:00 IST.
--
-- HOW TO ADD A KPI (P4-T02, P4-T03): in your own migration, touching nothing here:
--   1. create function kpi.<code in lower case, - as _>(p_from date, p_to date) returns setof kpi.result
--      language sql or plpgsql, stable, set search_path = public, pg_temp. AM-07 is kpi.am_07.
--      p_from and p_to are the days to count, both included, IST. p_to is never later than yesterday.
--   2. create function kpi.registry_<area>() with the columns of kpi.registry(), one row per KPI of yours.
--      kpi.registry() reads every kpi.registry_*() function, so nobody edits a shared list.
--   3. revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
--   Two naming rules, because several people write into this schema:
--     * a helper of yours starts with its area: kpi.commercial_..., kpi.delivery_...;
--     * "create function", never "create or replace": two helpers with one name then fail instead of one
--       silently replacing the other.
--   A code belongs to one area: if two registries list it the engine does not refuse, only 01_engine.test.sql does.
--   For a due time (not a day) pass over_at + interval '1 microsecond' to kpi.kept, or "exactly on time" is late.
--   What you reach through a join is today's value too: the unit of a project, the department of a task or a person,
--   somebody's working days. Take it with kpi.was(...) at the moment you judge (OPS-03, BH-04 do).
--   Most KPIs are: select the facts, then return kpi.rollup(facts, how, tracked, subjects, split keys).
--   Put day bounds in brackets, (select kpi.day_end(p_to)), so they are worked out once and not per row.
--
-- RULES
--   * Ratios are the sum over the sum (G-11): a fact carries a numerator and a denominator, and only the sums
--     are divided. A KPI has one number per subject; unlike numbers are never added up.
--   * A record whose input is missing or stale is left out of both sums, and the row says data_complete =
--     false (G-10). When nothing could be counted the numbers are null, never 0.
--   * Nothing due in the period, on a register that is in use: 0 of 0, no value, data_complete = true.
--   * A past period is judged by how things stood then, not by today's rows (section C): the due date that was in
--     force when it came, the Team Lead of that Monday, the department of that day. A date moved, a record
--     cancelled or a person moved afterwards changes nothing. What was recorded late with an earlier time counts.
--   * Money is paise (G-08). Days are days in work.time_zone() (G-09).
--   * TODO(Q-18): every KPI is measured whether kpi_definitions.active is set or not, and nothing is scored:
--     no weight is read here. target_value is filled only where somebody set a target.
--   * TODO(Q-14): internal brands (brands.kind) are left out of client counts, revenue, invoices and
--     renewals. Their work counts in the delivery KPIs.

-- =====================================================================================================
-- A. Column, schema, types, runs
-- =====================================================================================================
alter table public.kpi_measurements add column breakdown jsonb;
comment on column public.kpi_measurements.breakdown is 'The number split up: [{"by", "key", "num", "den", "unit"}], fixed keys only, no names; {"by": "status", "key": "not_calculated"} when the last run failed [filled by: sys]';

create schema if not exists kpi;
comment on schema kpi is 'KPI engine (P4-T01): kpi.compute_all() and one function per KPI. Not exposed through the Data API; owner only.';
revoke all on schema kpi from public;

-- One record a KPI looked at.
--   num, den        what it adds to the numerator and the denominator (den null for a plain count or sum)
--   missing         an input is missing or stale: not counted, and the row is not complete
--   *_ids           where it belongs; it counts for a subject that shares one of them
--   source_ids      the records to show for it (kpi_measurements.source_record_ids)
--   split           what it adds to the breakdown: {"health:green": 1}, {"stage_value:lead:inr": 500000}. A
--                   missing record may have one too ("health:not_set").
-- A fact with neither num nor den adds only to the breakdown.
create type kpi.fact as (num numeric, den numeric, missing boolean, unit_ids uuid[], department_ids uuid[],
                         person_ids uuid[], source_ids uuid[], split jsonb);
-- One row to write. everything: every fact counts. Otherwise the facts of these units, departments, people.
create type kpi.subject as (subject_type text, subject_id uuid, everything boolean, unit_ids uuid[],
                            department_ids uuid[], person_ids uuid[]);
create type kpi.result as (subject_type text, subject_id uuid, numerator numeric, denominator numeric,
                           actual_value numeric, source_record_ids uuid[], data_complete boolean, breakdown jsonb);

-- The record of the nightly runs (docs/07 §5). Not a business table and not in the spec: nobody reads it through
-- the API, and an error message may quote a value. The audit log takes no such rows (audit.check_insert).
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
create function kpi.day_start(p_day date) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select p_day::timestamp at time zone work.time_zone();
$$;
-- The first moment after the day (use with <).
create function kpi.day_end(p_day date) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select (p_day + 1)::timestamp at time zone work.time_zone();
$$;

-- work.add_working_hours for weekdays that are given, not looked up: a person's working days of an earlier time
-- (BH-04). The loop is P1-T02's, moved here; the function by person now calls it, so there is one of it.
create function work.add_working_hours_on(p_from timestamptz, p_hours numeric, p_days int[]) returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text;
  v_start time;
  v_end time;
  v_local timestamp;
  v_day date;
  v_t time;
  v_open time;
  v_left interval;
  v_avail interval;
  i int := 0;
begin
  if p_from is null or p_hours is null then
    return null;
  end if;
  if p_hours < 0 then
    raise exception 'work.add_working_hours: hours must be zero or more, got %', p_hours;
  end if;
  if p_hours = 0 then
    return p_from;
  end if;
  if not coalesce(p_days && '{1,2,3,4,5,6,7}'::int[], false) then
    raise exception 'work.add_working_hours_on: no working days given (%)', p_days;
  end if;
  v_tz := work.time_zone();
  select w.starts, w.ends into v_start, v_end from work.day_window() w;
  v_left := make_interval(secs => (p_hours * 3600)::double precision);
  v_local := p_from at time zone v_tz;
  v_day := v_local::date;
  v_t := v_local::time;
  loop
    if extract(isodow from v_day)::int = any (p_days)
       and not exists (select 1 from public.holidays h where h.day = v_day) then
      v_open := greatest(v_t, v_start);
      if v_open < v_end then
        v_avail := v_end - v_open;
        if v_left <= v_avail then
          return (v_day + v_open + v_left) at time zone v_tz;
        end if;
        v_left := v_left - v_avail;
      end if;
    end if;
    v_day := v_day + 1;
    v_t := time '00:00';
    i := i + 1;
    if i > 3660 then
      raise exception 'work.add_working_hours: no working time found within 10 years';
    end if;
  end loop;
end $$;
comment on function work.add_working_hours_on(timestamptz, numeric, int[]) is
  'P4-T01: ts plus N working hours on the given ISO weekdays; nights, other days and holidays are skipped. work.add_working_hours looks the weekdays up and calls it.';
revoke all on function work.add_working_hours_on(timestamptz, numeric, int[]) from public, anon;
grant execute on function work.add_working_hours_on(timestamptz, numeric, int[]) to authenticated, service_role;

create or replace function work.add_working_hours(p_from timestamptz, p_hours numeric, p_person uuid default null)
  returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_from is null or p_hours is null then
    return null;
  end if;
  if p_hours = 0 then
    return p_from;
  end if;
  return work.add_working_hours_on(p_from, p_hours,
                                   case when p_hours < 0 then null else work.person_working_days(p_person) end);
end $$;

-- The period of a cadence that holds a day: the day; Monday to Sunday; the calendar month; the calendar
-- quarter. A review cycle is a quarter (performance_reviews.cycle, "e.g. 2027-Q1").
create function kpi.period_of(p_cadence public.period_type, p_day date, out period_start date, out period_end date)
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
-- C. How things stood then
-- =====================================================================================================
-- audit_log keeps the row before every change (05_audit), so it is the history of every audited table. A change
-- made at or after a moment shows, in "before", how the row stood at that moment.
create index if not exists audit_log_table_record_at_idx on public.audit_log (table_name, record_id, at);

-- The row as it stood at p_at; p_now (the row today) when nothing changed since.
create function kpi.row_at(p_table text, p_id uuid, p_at timestamptz, p_now jsonb) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select a.before from public.audit_log a
                   where a.table_name = p_table and a.record_id = p_id and a.action = 'update' and a.at >= p_at
                   order by a.at, a.id limit 1), p_now);
$$;
-- One column of it. p_now: today's value.
create function kpi.was(p_table text, p_id uuid, p_column text, p_at timestamptz, p_now text) returns text
  language sql stable set search_path = public, pg_temp as $$
  select kpi.row_at(p_table, p_id, p_at, jsonb_build_object(p_column, p_now)) ->> p_column;
$$;

-- The unit a department belonged to at a moment, and the departments a unit had at the end of a day (today without
-- one): a department that moves to another unit leaves its past where it was.
create function kpi.unit_at(p_department uuid, p_at timestamptz) returns uuid
  language sql stable set search_path = public, pg_temp as $$
  select kpi.was('departments', d.id, 'unit_id', p_at, d.unit_id::text)::uuid from public.departments d where d.id = p_department;
$$;
create function kpi.departments_in(p_unit uuid, p_to date default null) returns uuid[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(d.id), '{}') from public.departments d
  where p_unit = case when p_to is null then d.unit_id else kpi.unit_at(d.id, (select kpi.day_end(p_to))) end;
$$;

-- A due value as text ("2025-03-04", or a time): the moment it has passed, and its day in India.
create function kpi.due_over(p_due text) returns timestamptz
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_due ~ '^\d{4}-\d{2}-\d{2}$' then
    return kpi.day_end(p_due::date);
  end if;
  return p_due::timestamptz;
end $$;
create function kpi.due_day(p_due text) returns date
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_due ~ '^\d{4}-\d{2}-\d{2}$' then
    return p_due::date;
  end if;
  return (p_due::timestamptz at time zone work.time_zone())::date;
end $$;

-- The due value that counts for a record: the first one that was still in force when it passed. Moved before it
-- passed, it does not count; moved afterwards, it still does. A record counts once, for that date. A date that had
-- already passed when the record was filed was never in force (a typing mistake or an old record loaded).
create function kpi.due_that_counts(p_table text, p_id uuid, p_column text, p_now jsonb) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select a.before ->> p_column from public.audit_log a
                   where a.table_name = p_table and a.record_id = p_id and a.action = 'update'
                     and a.before ->> p_column is distinct from a.after ->> p_column
                     and a.at >= kpi.due_over(a.before ->> p_column)
                     and (p_now ->> 'created_at')::timestamptz < kpi.due_over(a.before ->> p_column)
                   order by a.at, a.id limit 1), p_now ->> p_column);
$$;

-- The records of a table due in the days counted.
--   p_column   its due column (a date or a time); the table needs id, created_at and an audit trigger
--   p_only     a condition on the row t, written by the KPI ('t.source = ''decision''')
-- Returns when it was over, the row as it stood then (was) and today (now). Judge by "was"; take a time out of
-- "now" as well, for what was recorded late.
create function kpi.due_records(p_table text, p_column text, p_from date, p_to date, p_only text default 'true')
  returns table (id uuid, over_at timestamptz, was jsonb, now jsonb)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  return query execute format($q$
    with cand as (
      select t.id, to_jsonb(t) as now from public.%1$I t
      where (%3$s)
        and ((t.%2$I >= $3 and t.%2$I < $4)
             or t.id in (select a.record_id from public.audit_log a
                         where a.table_name = %1$L and a.action = 'update' and a.at >= $3
                           and a.before ->> %2$L is distinct from a.after ->> %2$L
                           and kpi.due_day(a.before ->> %2$L) between $1 and $2))
    ), d as (
      select c.id, c.now, kpi.due_that_counts(%1$L, c.id, %2$L, c.now) as due from cand c
    )
    select d.id, o.over_at, kpi.row_at(%1$L, d.id, o.over_at, d.now), d.now
    from d cross join lateral (select kpi.due_over(d.due) as over_at) o
    where kpi.due_day(d.due) between $1 and $2 $q$, p_table, p_column, p_only)
    using p_from, p_to, kpi.day_start(p_from), kpi.day_end(p_to);
end $$;

-- Was it done in time? True when the row, as it stood when it was over or as it is today, is in one of the states
-- and its time is before p_by; null (missing input) when it is done and has no time; else false. So undoing it later
-- does not take it back, and an entry made late with an earlier time counts.
create function kpi.kept(p_was jsonb, p_now jsonb, p_states text[], p_column text, p_by timestamptz) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select case
    when coalesce(p_was ->> 'status' = any (p_states) and (p_was ->> p_column)::timestamptz < p_by, false)
      or coalesce(p_now ->> 'status' = any (p_states) and (p_now ->> p_column)::timestamptz < p_by, false) then true
    when p_now ->> 'status' = any (p_states) and p_now ->> p_column is null then null
    else false end;
$$;

-- =====================================================================================================
-- D. Subjects and the roll-up
-- =====================================================================================================
-- The whole company (read by the Founder, the Business Head and HR: can_see_kpi_scope).
create function kpi.company() returns kpi.subject[]
  language sql immutable set search_path = public, pg_temp as $$
  select array[row('company', null, true, null, null, null)::kpi.subject];
$$;

-- People who held the role when the period began or when it ended, and were still here when it began. Someone who
-- left or changed role in between keeps their row, worked out to its end (exit_on, not today's status).
create function kpi.people_of(p_role public.app_role, p_from date, p_to date) returns setof uuid
  language sql stable set search_path = public, pg_temp as $$
  select p.id from public.people p
  where (p.joined_on is null or p.joined_on <= p_to)
    and case when p.exit_on is not null then p.exit_on >= p_from
             else p.employment_status <> 'exited'
                  or kpi.was('people', p.id, 'employment_status', (select kpi.day_start(p_from)), null) <> 'exited' end
    and ((p.role = p_role and (p.role_changed_at is null or p.role_changed_at < (select kpi.day_end(p_to))))
         or (p.role_changed_at >= (select kpi.day_start(p_from))
             and p_role::text in (kpi.was('people', p.id, 'role', (select kpi.day_start(p_from)), null),
                                  kpi.was('people', p.id, 'role', (select kpi.day_end(p_to)), null))));
$$;

-- A row on the scorecard of everyone who holds the role: over the whole company, or over one unit.
create function kpi.holders(p_role public.app_role, p_from date, p_to date, p_unit_code text default null)
  returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('person', p, p_unit_code is null,
           (select array_agg(u.id) from public.business_units u where u.code = p_unit_code),
           (select kpi.departments_in(u.id, p_to) from public.business_units u where u.code = p_unit_code), null)::kpi.subject), '{}')
  from kpi.people_of(p_role, p_from, p_to) p;
$$;

-- A row for each person of the role over their own facts (fact.person_ids).
create function kpi.each_person(p_role public.app_role, p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('person', p, false, null, null, array[p])::kpi.subject), '{}')
  from kpi.people_of(p_role, p_from, p_to) p;
$$;

-- A row for each Team Lead over the departments they led at the end of the period.
create function kpi.each_lead(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('person', p, false, null,
           array(select d.id from public.departments d
                 where kpi.was('departments', d.id, 'lead_person_id', (select kpi.day_end(p_to)), d.lead_person_id::text) = p::text),
           null)::kpi.subject), '{}')
  from kpi.people_of('team_lead', p_from, p_to) p;
$$;

-- A row for each Operations Head over the units and departments they oversee (docs/04 §1): grants live at the
-- end of the period, and units they headed then. The reach of private.unit_ids, without stand-in turns.
create function kpi.overseers(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  with g as (
    select p.id as person, a.scope_type::text as kind, a.scope_id as id
    from kpi.people_of('operations_head', p_from, p_to) p(id)
    join public.access_grants a on a.person_id = p.id
    where a.scope_type in ('unit', 'department') and a.created_at < kpi.day_end(p_to)
      and (a.expires_at is null or a.expires_at >= kpi.day_end(p_to))
    union
    select p.id, 'unit', u.id
    from kpi.people_of('operations_head', p_from, p_to) p(id) join public.business_units u
      on kpi.was('business_units', u.id, 'head_person_id', kpi.day_end(p_to), u.head_person_id::text) = p.id::text
  )
  select coalesce(array_agg(row('person', p.id, false,
           array(select g.id from g where g.person = p.id and g.kind = 'unit'),
           array(select g.id from g where g.person = p.id and g.kind = 'department'
                 union select unnest(kpi.departments_in(g.id, p_to)) from g
                 where g.person = p.id and g.kind = 'unit'), null)::kpi.subject), '{}')
  from kpi.people_of('operations_head', p_from, p_to) p(id);
$$;

-- A row per active unit (or one), over facts of the unit and of the departments it had at the end of p_to. Give p_to.
create function kpi.units(p_code text default null, p_to date default null) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('unit', u.id, false, array[u.id],
           kpi.departments_in(u.id, p_to), null)::kpi.subject), '{}')
  from public.business_units u where coalesce(u.active, true) and (p_code is null or u.code = p_code);
$$;

-- A row per active department (of one unit, as it was at the end of p_to); one department by its code.
create function kpi.departments(p_unit_code text default null, p_to date default null) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('department', d.id, false, null, array[d.id], null)::kpi.subject), '{}')
  from public.departments d
  where coalesce(d.active, true)
    and (p_unit_code is null
         or d.id = any ((select kpi.departments_in(u.id, p_to) from public.business_units u where u.code = p_unit_code)::uuid[]));
$$;
create function kpi.department(p_code text) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(row('department', d.id, false, null, array[d.id], null)::kpi.subject), '{}')
  from public.departments d where d.code = p_code;
$$;

-- Facts to results. p_how:
--   pct     100 x sum(num) / sum(den), 2 decimals         ratio   sum(num) / sum(den), 4 decimals
--   of      sum(num), out of sum(den)                      sum     sum(num); no denominator
-- p_tracked: false when nothing of this kind had ever been recorded by the end of the period, so an empty
-- period means "not in use", not "none" (ignored when there are facts).
-- p_keys: every key the breakdown may have, "by:key" or "by:key:unit", in the order to show; each is written, 0
-- included, and a split with another key is an error. den is the total of a "by" that has more than one key.
create function kpi.rollup(p_facts kpi.fact[], p_how text, p_tracked boolean, p_subjects kpi.subject[],
                           p_keys text[] default null)
  returns setof kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  s kpi.subject;
  r kpi.result;
  v_mine kpi.fact[];
  v_num numeric;
  v_den numeric;
  v_counted int;
  v_missing int;
  v_known boolean;
  v_tracked boolean;
begin
  if p_how is null or p_how not in ('pct', 'ratio', 'of', 'sum') then
    raise exception using errcode = '22023', message = 'kpi.rollup: how is pct, ratio, of or sum';
  end if;
  if exists (select 1 from unnest(p_facts) f, jsonb_object_keys(f.split) k where k <> all (coalesce(p_keys, '{}'))) then
    raise exception using errcode = '22023', message = 'kpi.rollup: a split has a key that is not in the list';
  end if;
  v_tracked := coalesce(p_tracked, false)
               or exists (select 1 from unnest(p_facts) f where f.num is not null or f.den is not null or f.missing);
  foreach s in array coalesce(p_subjects, '{}') loop
    -- Someone who oversees nothing has nothing to measure: not a 0.
    v_known := s.everything or cardinality(coalesce(s.unit_ids, '{}') || coalesce(s.department_ids, '{}')
                                           || coalesce(s.person_ids, '{}')) > 0;
    v_mine := array(select f from unnest(p_facts) f
                    where s.everything or f.unit_ids && s.unit_ids or f.department_ids && s.department_ids
                       or f.person_ids && s.person_ids);
    select coalesce(sum(f.num) filter (where not f.missing), 0), coalesce(sum(f.den) filter (where not f.missing), 0),
           count(*) filter (where not f.missing and (f.num is not null or f.den is not null)), count(*) filter (where f.missing)
      into v_num, v_den, v_counted, v_missing
    from (select x.num, x.den, coalesce(x.missing, false) as missing from unnest(v_mine) x) f;

    r := row(s.subject_type, s.subject_id, null, null, null, '{}'::uuid[], null, null)::kpi.result;
    r.data_complete := v_known and v_missing = 0 and v_tracked;
    if v_counted > 0 or r.data_complete then
      r.numerator := v_num;
      r.denominator := case when p_how <> 'sum' then v_den end;
      r.actual_value := case p_how when 'sum' then v_num
                                   when 'of' then case when v_den > 0 then v_num end
                                   when 'pct' then round(100 * v_num / nullif(v_den, 0), 2)
                                   else round(v_num / nullif(v_den, 0), 4) end;
      r.source_record_ids := array(
        select distinct i from unnest(v_mine) f, unnest(f.source_ids) i
        where not coalesce(f.missing, false) and (f.num is not null or f.den is not null) and i is not null order by i);
    end if;
    if p_keys is not null and v_known and v_tracked then
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('by', x.by, 'key', x.key, 'num', x.num,
               'den', case when x.keys > 1 then x.total end, 'unit', x.unit)) order by x.n)
        into r.breakdown
      from (select k.n, split_part(k.k, ':', 1) as by, split_part(k.k, ':', 2) as key, nullif(split_part(k.k, ':', 3), '') as unit,
                   coalesce(v.num, 0) as num, count(*) over w as keys, sum(coalesce(v.num, 0)) over w as total
            from unnest(p_keys) with ordinality k(k, n)
            left join (select e.key, sum(e.value::numeric) as num from unnest(v_mine) f, jsonb_each_text(f.split) e
                       group by e.key) v on v.key = k.k
            window w as (partition by split_part(k.k, ':', 1))) x;
    end if;
    return next r;
  end loop;
end $$;

-- =====================================================================================================
-- E. Registry, targets, writer, compute
-- =====================================================================================================
-- Every kpi.registry_<area>() unioned (as alerts.rules()). Columns:
--   code       kpi_definitions.code; the function is kpi.<code, lower case, - as _>
--   snapshot   true when the KPI reads how things are now (a health colour, a deal's stage). A past period of such a
--              KPI is never worked out again: its rows stay.
--   records    the record types of its source ids, as public.can_see_record names them ('department' too)
--   measures   what the number is, and what its breakdown holds
create function kpi.registry()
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

create function kpi.function_of(p_code text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select replace(lower(p_code), '-', '_');
$$;

-- The target in force at the end of the period: the subject's own; for a person, else the role's target
-- (scope_type 'role' has no id: a KPI belongs to one role). Never one of another scope.
create function kpi.target_for(p_code text, p_cadence public.period_type, p_subject_type text,
                               p_subject_id uuid, p_period_end date) returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select t.target_value from public.kpi_targets t
  where t.kpi_code = p_code and t.period_type = p_cadence and t.effective_from <= p_period_end
    and ((t.scope_type = p_subject_type and t.scope_id is not distinct from p_subject_id)
         or (p_subject_type = 'person' and t.scope_type = 'role' and t.scope_id is null))
  order by (t.scope_type = p_subject_type) desc, t.effective_from desc
  limit 1;
$$;

-- A breakdown is null or a flat list of {by, key, num, den?, unit?}: fixed words and numbers, so that it can hold
-- no name and no free text.
create function kpi.breakdown_ok(p jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select p is null or (jsonb_typeof(p) = 'array' and not exists (
    select 1 from jsonb_array_elements(p) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'by', '') !~ '^[a-z][a-z0-9_]{0,40}$' or coalesce(e ->> 'key', '') !~ '^[a-z0-9][a-z0-9_]{0,40}$'
       or jsonb_typeof(e -> 'num') is distinct from 'number' or coalesce(jsonb_typeof(e -> 'den'), 'number') <> 'number'
       or coalesce(e ->> 'unit', 'inr') <> 'inr' or e - '{by,key,num,den,unit}'::text[] <> '{}'::jsonb));
$$;

-- The one writer of kpi_measurements. One row per KPI, subject and period: a second run updates it in place.
-- p_keep: a snapshot KPI of a past period. Rows already there stay; where there is none, the row says that
-- the number is not known (null, not complete).
create function kpi.write_rows(p_code text, p_cadence public.period_type, p_start date, p_end date,
                               p_results kpi.result[], p_keep boolean) returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  n int;
begin
  if exists (select 1 from unnest(p_results) r
             where r.subject_type is null or r.subject_type not in ('person', 'department', 'unit', 'company')
                or (r.subject_type = 'company') <> (r.subject_id is null) or r.data_complete is null
                or not kpi.breakdown_ok(r.breakdown)) then
    raise exception using errcode = '22023',
      message = format('%s: a result needs a person, department, unit (with its id) or company, data_complete, and a breakdown of by, key, num, den, unit', p_code);
  end if;
  if p_keep then
    insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, target_value,
                                         source_record_ids, data_complete, computed_at)
    select p_code, r.subject_type, r.subject_id, p_start, p_end,
           kpi.target_for(p_code, p_cadence, r.subject_type, r.subject_id, p_end), '{}', false, now()
    from unnest(p_results) r
    on conflict (kpi_code, subject_type, subject_id, period_start, period_end) do nothing;
  else
    insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator,
                                         actual_value, target_value, source_record_ids, data_complete, breakdown, computed_at)
    select p_code, r.subject_type, r.subject_id, p_start, p_end, r.numerator, r.denominator, r.actual_value,
           kpi.target_for(p_code, p_cadence, r.subject_type, r.subject_id, p_end),
           coalesce(r.source_record_ids, '{}'), r.data_complete, r.breakdown, now()
    from unnest(p_results) r
    on conflict (kpi_code, subject_type, subject_id, period_start, period_end) do update
      set numerator = excluded.numerator, denominator = excluded.denominator, actual_value = excluded.actual_value,
          target_value = excluded.target_value, source_record_ids = excluded.source_record_ids,
          data_complete = excluded.data_complete, breakdown = excluded.breakdown, computed_at = excluded.computed_at;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- One KPI for the period of its cadence that holds p_day (default yesterday). Counts finished days only, so
-- what falls due later today or this week is not yet late. Safe to repeat. Errors go to the caller. Takes the
-- lock of compute_all, so a hand run and the nightly one wait for each other.
create function kpi.compute(p_code text, p_day date default null) returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  v_yesterday date := work.local_date(now()) - 1;
  v_cadence public.period_type;
  v_snapshot boolean;
  v_start date;
  v_end date;
  v_results kpi.result[];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kpi.compute'));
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

-- What the page shows for a KPI that failed: every row of the period gets data_complete = false (its number, if
-- any, is from an earlier run) and {"by": "status", "key": "not_calculated"} in its breakdown. The people of the
-- role, and the company or the department, get such a row if they have none. The next good run writes over it.
create function kpi.mark_failed(p_code text, p_start date, p_end date) returns void
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  k public.kpi_definitions;
  v_mark constant jsonb := '[{"by": "status", "key": "not_calculated", "num": 1}]';
begin
  select * into k from public.kpi_definitions d where d.code = p_code;
  if not found then
    return;
  end if;
  insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, target_value,
                                       source_record_ids, data_complete, computed_at)
  select p_code, s.subject_type, s.subject_id, p_start, p_end,
         kpi.target_for(p_code, k.cadence, s.subject_type, s.subject_id, p_end), '{}', false, now()
  from (select 'person' as subject_type, p.id as subject_id
        from kpi.people_of(k.role, p_start, least(p_end, work.local_date(now()) - 1)) h join public.people p on p.id = h
        where k.department_code is null or p.department_id = (select d.id from public.departments d where d.code = k.department_code)
        union all select 'company', null where k.department_code is null
        union all select 'department', d.id from public.departments d where d.code = k.department_code) s
  on conflict (kpi_code, subject_type, subject_id, period_start, period_end) do nothing;
  update public.kpi_measurements m
  set data_complete = false,
      breakdown = case when m.breakdown @> v_mark then m.breakdown else coalesce(m.breakdown, '[]') || v_mark end
  where m.kpi_code = p_code and m.period_start = p_start and m.period_end = p_end;
end $$;

-- Every registered KPI: the period that holds p_day (default yesterday), and the one before it, for what was
-- recorded late. A snapshot KPI only the first. A KPI that fails changes nothing of the others: its rows of
-- that period say so (kpi.mark_failed), and kpi.runs keeps the error.
create function kpi.compute_all(p_day date default null) returns jsonb
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  v_day date := coalesce(p_day, work.local_date(now()) - 1);
  v_run bigint;
  r record;
  v_period_day date;
  v_start date;
  v_end date;
  v_state text;
  v_message text;
  v_failures jsonb := '[]'::jsonb;
  v_kpis int := 0;
  v_rows int := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kpi.compute'));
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
        select p.period_start, p.period_end into v_start, v_end from kpi.period_of(r.cadence, v_period_day) p;
        perform kpi.mark_failed(r.code, v_start, v_end);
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
-- F. Who reads a KPI
-- =====================================================================================================
-- docs/04 §3 KPIs and targets: whoever sees the scorecard (can_see_kpi_scope), except that HR, who reads no deals,
-- contracts or ad accounts, sees no KPI made of money: the unit is rupees, or both of its parts are (ADS-02 is
-- spend over budget, ADS-05 revenue over spend). Rates and counts stay: HR needs them for appraisals.
create function public.can_see_kpi(p_kpi_code text, p_scope_type text, p_scope_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_see_kpi_scope(p_scope_type, p_scope_id)
     and not (coalesce(public.my_role() = 'hr', false)
              and (p_kpi_code in ('ADS-02', 'ADS-05')
                   or exists (select 1 from public.kpi_definitions d where d.code = p_kpi_code and d.unit = 'inr')));
$$;
comment on function public.can_see_kpi(text, text, uuid) is
  'P4-T01 (docs/04 §3): may I read this KPI of this scorecard, its number, breakdown and target? can_see_kpi_scope, and HR no KPI made of money (unit inr, ADS-02, ADS-05).';
revoke all on function public.can_see_kpi(text, text, uuid) from public, anon;
grant execute on function public.can_see_kpi(text, text, uuid) to authenticated;

alter policy kpi_measurements_select on public.kpi_measurements
  using ((select public.can_see_kpi(kpi_code, subject_type, subject_id)));
alter policy kpi_targets_select on public.kpi_targets
  using ((select public.can_see_kpi(kpi_code, scope_type, scope_id)));

-- Whoever may read a measurement may read the number and its breakdown, but not every record it was counted from:
-- HR reads most measurements and few tasks. So the id list is not readable, and the records come from a
-- function that asks public.can_see_record for each. A column added to kpi_measurements later is not readable
-- until a migration grants it.
revoke select on public.kpi_measurements from authenticated, anon;
grant select (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator,
              actual_value, target_value, data_complete, breakdown, computed_at, created_at, created_by, updated_at, updated_by)
  on public.kpi_measurements to authenticated;

create function public.kpi_measurement_records(p_measurement_id uuid)
  returns table (record_type text, record_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.type, i.id
  from public.kpi_measurements m
  join kpi.registry() r on r.code = m.kpi_code
  cross join lateral unnest(r.records) t(type)
  cross join lateral unnest(m.source_record_ids) i(id)
  where m.id = p_measurement_id
    and public.can_see_kpi(m.kpi_code, m.subject_type, m.subject_id)
    -- Departments are directory data: everyone signed in reads them, and whoever gets here is signed in.
    and case when t.type = 'department' then exists (select 1 from public.departments d where d.id = i.id)
             else public.can_see_record(t.type, i.id) end
  order by 1, 2;
$$;
comment on function public.kpi_measurement_records(uuid) is
  'P4-T01 (docs/02 F19 step 4): the records counted in a KPI measurement that the caller may open (can_see_record), for a caller who may read the measurement (can_see_kpi); empty otherwise.';
revoke all on function public.kpi_measurement_records(uuid) from public, anon;
grant execute on function public.kpi_measurement_records(uuid) to authenticated;

-- =====================================================================================================
-- G. The nightly job
-- =====================================================================================================
-- Its own function, so private.schedule_kiganto_jobs (20261225082000) is not redefined. pg_cron is UTC:
-- 19:30 UTC = 01:00 IST.
create function private.schedule_kpi_job(p_quiet boolean default false) returns int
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
