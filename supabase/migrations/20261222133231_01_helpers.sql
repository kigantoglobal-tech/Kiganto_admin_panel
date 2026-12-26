-- P1-T02 helpers.
--   1. Who am I:     public.current_person_id() (body from 00_core_schema, grants narrowed here), public.my_role(),
--                    public.is_top(), public.in_line_of(person_id)  (docs/04 §4).
--   2. Working time: schema "work" (docs/07 §6: work.add_working_hours, work.working_days_between).
--                    Holidays, settings.working_hours, settings.timezone and people.working_days are
--                    read only here (G-09).
-- Every helper is security definer, stable, set search_path = public, pg_temp, so it works the same for
-- every caller whatever RLS later allows on people, holidays and settings. pg_temp is listed last on
-- purpose: unlisted, Postgres searches the caller's temp schema first for table and type names, so a
-- temp type could shadow one used here and run code as the owner (QA round 1, D-1). Every function
-- here, definer or not, has a fixed search_path (D-2).

-- =====================================================================================================
-- 1. Who am I
-- =====================================================================================================

-- public.current_person_id() already exists (00_core_schema) and matches docs/04: the signed-in
-- person's id, or null when there is no person row or employment_status = 'exited'. Its body is not
-- redefined. Only its grants are narrowed (P1-T01 security review L1): anon never needs it. It stays
-- executable by authenticated and service_role, which evaluate the created_by / updated_by defaults.
-- (supabase_auth_admin will need a grant in P1-T06 if the auth hook writes rows with those defaults.)
-- Its search_path gets pg_temp last too, like every definer helper below (the body stays as it is).
alter function public.current_person_id() set search_path = public, pg_temp;
revoke all on function public.current_person_id() from public, anon;
grant execute on function public.current_person_id() to authenticated, service_role;

create or replace function public.my_role() returns public.app_role
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.role from public.people p where p.id = public.current_person_id();
$$;
comment on function public.my_role() is
  'Role of the signed-in person (people.role, never user_metadata, G-04); null when signed out or exited.';

create or replace function public.is_top() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('founder', 'business_head'), false);
$$;
comment on function public.is_top() is
  'True for the Founder and the Business Head (docs/04 §1); false when signed out or exited.';

-- True when I am that person, or above them in the manager_id chain, walking at most 6 levels up
-- (docs/04 §4). The depth limit also stops a manager_id cycle from looping. The chain is walked
-- whatever the status of the people in it, so a manager keeps the line over an exited report
-- (handover, F24); an exited caller gets false because current_person_id() is null.
create or replace function public.in_line_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with recursive
  me as (select public.current_person_id() as id),
  chain (manager_id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person_id
    union all
    select p.manager_id, c.depth + 1
    from chain c
    join public.people p on p.id = c.manager_id
    where c.depth < 6
  )
  select coalesce(
    (select me.id = p_person_id or exists (select 1 from chain where chain.manager_id = me.id) from me),
    false);
$$;
comment on function public.in_line_of(uuid) is
  'True if the signed-in person is that person or above them in the manager_id chain (max 6 levels).';

revoke all on function public.my_role() from public, anon;
revoke all on function public.is_top() from public, anon;
revoke all on function public.in_line_of(uuid) from public, anon;
grant execute on function public.my_role() to authenticated, service_role;
grant execute on function public.is_top() to authenticated, service_role;
grant execute on function public.in_line_of(uuid) to authenticated, service_role;

-- =====================================================================================================
-- 2. Working days and working hours (schema work)
-- =====================================================================================================
-- Rules
--   * A working day for a person: its ISO weekday (Mon = 1) is in people.working_days, and it is not
--     in holidays (company-wide; the table has no unit or person scope). With no person, the company
--     default work.default_working_days() is used.
--   * Working hours: settings.working_hours {"start": "HH:MM", "end": "HH:MM"}, one window a day, in
--     the company time zone settings.timezone (Asia/Kolkata, G-09). No lunch break: the spec has none.
--   * "N working days" on a timestamp = N x work.day_hours() working hours
--     (settings.client_issue_sla_hours already counts 1 working day as 9 hours).

create schema if not exists work;
comment on schema work is
  'Working-day and working-hour maths (docs/07 §6, G-09). Not exposed through the Data API.';
revoke all on schema work from public;
grant usage on schema work to authenticated, service_role;

-- Company time zone. settings.timezone is seeded as "Asia/Kolkata"; G-09 fixes it when unset.
create or replace function work.time_zone() returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.value #>> '{}' from public.settings s where s.key = 'timezone'), 'Asia/Kolkata');
$$;

-- Office hours from settings.working_hours. Raises a readable error when missing or malformed rather
-- than guessing.
create or replace function work.day_window(out starts time, out ends time)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  select s.value into v from public.settings s where s.key = 'working_hours';
  begin
    starts := (v ->> 'start')::time;
    ends := (v ->> 'end')::time;
  exception when others then
    starts := null;
  end;
  if starts is null or ends is null or ends <= starts then
    raise exception 'settings.working_hours must be {"start": "HH:MM", "end": "HH:MM"} with start before end; found %',
      coalesce(v::text, 'no row');
  end if;
end $$;

-- Length of one working day in hours (9 for 09:30 to 18:30).
create or replace function work.day_hours() returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select extract(epoch from (w.ends - w.starts)) / 3600 from work.day_window() w;
$$;

-- Company default weekdays, used when no person is given.
-- TODO(Q-12): Mon to Sat until the Founder answers. Kept equal to the people.working_days column
-- default by a pgTAP test, so the two cannot drift.
create or replace function work.default_working_days() returns int[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{1,2,3,4,5,6}'::int[];
$$;

-- A person's ISO weekdays (Mon = 1). Null person: company default. Unknown person or no weekday at
-- all: readable error (otherwise the maths below would never find a working day).
create or replace function work.person_working_days(p_person uuid) returns int[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v int[];
begin
  if p_person is null then
    return work.default_working_days();
  end if;
  select p.working_days into v from public.people p where p.id = p_person;
  if not found then
    raise exception 'work: person % not found', p_person;
  end if;
  v := coalesce(v, work.default_working_days());
  if not (v && '{1,2,3,4,5,6,7}'::int[]) then
    raise exception 'work: person % has no working days (people.working_days = %)', p_person, v;
  end if;
  return v;
end $$;

-- Local calendar date of a timestamp in the company time zone.
create or replace function work.local_date(p_ts timestamptz) returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select (p_ts at time zone work.time_zone())::date;
$$;

create or replace function work.is_working_day(p_day date, p_person uuid default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_day is null then null else
    extract(isodow from p_day)::int = any (work.person_working_days(p_person))
    and not exists (select 1 from public.holidays h where h.day = p_day)
  end;
$$;

-- The working day p_days working days after p_day (p_days >= 0). 0 returns p_day itself.
-- Example: Saturday + 1 = Monday (Sunday skipped); the day before a holiday + 1 = the day after it.
create or replace function work.add_working_days(p_day date, p_days int, p_person uuid default null) returns date
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_days int[];
  v_day date := p_day;
  v_left int := p_days;
  i int := 0;
begin
  if p_day is null or p_days is null then
    return null;
  end if;
  if p_days < 0 then
    raise exception 'work.add_working_days: days must be zero or more, got %', p_days;
  end if;
  v_days := work.person_working_days(p_person);
  while v_left > 0 loop
    v_day := v_day + 1;
    i := i + 1;
    if i > 3660 then
      raise exception 'work.add_working_days: no working day found within 10 years';
    end if;
    if extract(isodow from v_day)::int = any (v_days)
       and not exists (select 1 from public.holidays h where h.day = v_day) then
      v_left := v_left - 1;
    end if;
  end loop;
  return v_day;
end $$;

-- Number of working days d with p_from < d <= p_to (so Friday to Monday is 2 for Mon to Sat: Saturday
-- and Monday). Negative when p_to is before p_from. Ranges over 10 years raise, like the other
-- functions (security review P1-T02 L2).
create or replace function work.working_days_between(p_from date, p_to date, p_person uuid default null) returns int
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_days int[];
  v_lo date;
  v_n int;
begin
  if p_from is null or p_to is null then
    return null;
  end if;
  if abs(p_to - p_from) > 3660 then
    raise exception 'work.working_days_between: range longer than 10 years (% to %)', p_from, p_to;
  end if;
  v_days := work.person_working_days(p_person);
  v_lo := least(p_from, p_to);
  select count(*)::int into v_n
  from generate_series(1, abs(p_to - p_from)) g(n)
  where extract(isodow from v_lo + g.n)::int = any (v_days)
    and not exists (select 1 from public.holidays h where h.day = v_lo + g.n);
  return sign(p_to - p_from)::int * v_n;
end $$;

-- End of working hours on a day, as timestamptz ("end of next working day" reply-by).
create or replace function work.working_day_end(p_day date) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select (p_day + w.ends) at time zone work.time_zone() from work.day_window() w;
$$;

-- p_from plus p_hours of working time (p_hours >= 0). Time outside working hours, non-working days
-- and holidays is skipped. A start outside hours counts from the next opening. An end exactly at
-- closing stays on that day (17:00 + 1.5 h = 18:30). 0 hours returns p_from unchanged.
create or replace function work.add_working_hours(p_from timestamptz, p_hours numeric, p_person uuid default null)
  returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text;
  v_days int[];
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
  v_tz := work.time_zone();
  v_days := work.person_working_days(p_person);
  select w.starts, w.ends into v_start, v_end from work.day_window() w;
  v_left := make_interval(secs => (p_hours * 3600)::double precision);
  v_local := p_from at time zone v_tz;
  v_day := v_local::date;
  v_t := v_local::time;
  loop
    if extract(isodow from v_day)::int = any (v_days)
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

-- Working hours between two timestamps (numeric hours). Negative when p_to is before p_from.
create or replace function work.working_hours_between(p_from timestamptz, p_to timestamptz, p_person uuid default null)
  returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text;
  v_days int[];
  v_start time;
  v_end time;
  v_a timestamptz;
  v_b timestamptz;
  v_day date;
  v_last date;
  v_ws timestamptz;
  v_we timestamptz;
  v_total interval := interval '0';
begin
  if p_from is null or p_to is null then
    return null;
  end if;
  if p_to < p_from then
    return -work.working_hours_between(p_to, p_from, p_person);
  end if;
  v_tz := work.time_zone();
  v_days := work.person_working_days(p_person);
  select w.starts, w.ends into v_start, v_end from work.day_window() w;
  v_a := p_from;
  v_b := p_to;
  v_day := (v_a at time zone v_tz)::date;
  v_last := (v_b at time zone v_tz)::date;
  if v_last - v_day > 3660 then
    raise exception 'work.working_hours_between: range longer than 10 years';
  end if;
  while v_day <= v_last loop
    if extract(isodow from v_day)::int = any (v_days)
       and not exists (select 1 from public.holidays h where h.day = v_day) then
      v_ws := (v_day + v_start) at time zone v_tz;
      v_we := (v_day + v_end) at time zone v_tz;
      if least(v_b, v_we) > greatest(v_a, v_ws) then
        v_total := v_total + (least(v_b, v_we) - greatest(v_a, v_ws));
      end if;
    end if;
    v_day := v_day + 1;
  end loop;
  return extract(epoch from v_total) / 3600;
end $$;

comment on function work.add_working_hours(timestamptz, numeric, uuid) is
  'ts plus N working hours for the person (or the company default): skips nights, non-working days and holidays.';
comment on function work.working_days_between(date, date, uuid) is
  'Working days d with from < d <= to for the person (negative when to < from).';

-- Functions in a new schema get EXECUTE for PUBLIC by default: narrow it to the API roles that need it
-- (triggers running as the signed-in user, edge functions, jobs).
revoke all on all functions in schema work from public, anon;
grant execute on all functions in schema work to authenticated, service_role;
