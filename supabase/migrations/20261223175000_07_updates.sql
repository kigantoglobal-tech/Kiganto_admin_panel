-- P1-T15: daily updates and weekly summaries, the database part (docs/02 F10; docs/04 §3 "Daily updates"
-- and "Weekly summaries", §6 "Daily update content"; spec tables daily_updates, department_summaries).
--
-- It runs after P1-T04 (02b, 03_rls_work), P1-T09 (07_threads), P1-T13 (08, 09, 10) and P1-T14 (06), and
-- sorts after P1-T04b's 05c (20261223120000), which is not merged yet. It changes none of them: two
-- P1-T09 functions are replaced with the same signature, attributes and grants (threads.record_types and
-- threads.record_facts gain the two record types below), and new functions and triggers are added.
--
-- What already holds, and is NOT repeated here:
--   * HR's status-only reach (docs/04 §6): 03_rls_work gives authenticated only the status columns of
--     daily_updates (id, person_id, work_date, submitted_at, is_late, stamps), the content goes through
--     daily_updates_public (author, their line, Founder, Business Head), and daily_update_status is HR's
--     view. daily_updates_select lets HR read the rows. Nothing to add.
--   * Remarks on an update read its content: private.can_read_record_content('daily_update' |
--     'department_summary') already exists (02b); HR is not a content reader, so HR never reads a remark
--     about someone's update.
--
-- =====================================================================================================
-- HOW THIS COMPOSES WITH P1-T04b's COLUMN GUARDS (05c private.guard_daily_updates)
-- =====================================================================================================
-- Trigger order on public.daily_updates (BEFORE ROW triggers fire in name order):
--   _stamp_actor (05b)  ->  guard_daily_updates (05c, when merged)  ->  work_daily_updates_flow (here)
-- 05c makes submitted_at the database's time of the first submission and derives is_late from it and
-- settings.daily_update_cutoff, for signed-in callers. work_daily_updates_flow writes the SAME two
-- values from the SAME inputs (work.daily_update_due below reads the same setting, with the same 19:00
-- fallback), so with 05c present both triggers agree and the second write changes nothing; without 05c
-- (this branch today) the rule still holds. It adds what 05c does not have (P1-T04b security L-4, closed
-- here for this table):
--   D1  signed-in callers: work_date is today or earlier in IST (work.local_date); a future day is
--       refused (22023). Pre-submitting future days is what let an update never show as late.
--   D2  signed-in callers: person_id never changes; once submitted, work_date never changes (42501).
--       A submitted update cannot be moved onto a missed day. Its content stays editable by the author.
--   D3  is_late is also derived for service_role writes (the sheet sync of P1-T22 writes as the
--       service role and sets submitted_at itself), so a sheet-filled update is marked late the same way.
-- Owner and definer code (migrations, seeds, tests run as postgres) keep the values they write, as 05c.
--
-- department_summaries has no guard in 05c. work_department_summaries_flow does the same for it:
--   W1  signed-in: week_start is a Monday (spec "week_start: Monday"), and not after this week's Monday
--       in IST (22023).
--   W2  signed-in: department_id never changes; once submitted, week_start never changes (42501).
--   W3  signed-in: submitted_at is the database's time of the first submission (a value sent asks for
--       submission; a submitted summary stays submitted), and submitted_by is the person who submitted
--       it, frozen after (the insert and update policies already allow only null or me).
--   W4  signed-in and service_role: is_late = submitted_at after work.weekly_summary_due(week_start)
--       (settings.weekly_summary_due, Monday 11:00 IST when unset), frozen once submitted.
--
-- Cut-off source. is_late follows settings.daily_update_cutoff and settings.weekly_summary_due (spec:
-- "After the cut-off (settings: 19:00)", "After Monday 11:00 (settings)"), as 05c does. The alert rules
-- daily_update_missing and weekly_summary_missing read alert_rules.params (cutoff, due) instead. Both
-- default to the same times; if someone changes one and not the other, "late" and "missing" disagree.
-- Reported to the coordinator (P1-T15 build report, open point).
--
-- =====================================================================================================
-- Contents
-- =====================================================================================================
--   A. work.daily_update_due(day), work.weekly_summary_due(week_start)
--   B. work_daily_updates_flow on daily_updates
--   C. work_department_summaries_flow on department_summaries
--   D. Remarks on an update or a summary (G-15): threads.record_types and threads.record_facts
--   E. public.daily_update_board(from, to, department): submitted, late or missing per person per day
--   F. public.weekly_summary_board(weeks): submitted, late or missing per department per week
-- Style (P1-T04 02b, P1-T14 06): helpers are definer, stable, search_path = public, pg_temp; trigger
-- functions are not executable by anyone; the boards are security invoker, so RLS decides every row
-- and column they read; no delete policy; error messages carry fixed text.

-- =====================================================================================================
-- A. Due times (G-09: the company time zone through work.time_zone())
-- =====================================================================================================
-- The cut-off of the daily update for p_day: settings.daily_update_cutoff ("19:00", Q-11) as wall-clock
-- time in work.time_zone() on that day. A missing or malformed setting falls back to 19:00, as 05c.
-- TODO(Q-11): 19:00 IST until the Founder answers (safe default in QUESTIONS.md).
create or replace function work.daily_update_due(p_day date) returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_cutoff time;
begin
  if p_day is null then
    return null;
  end if;
  begin
    v_cutoff := coalesce((select s.value #>> '{}' from public.settings s where s.key = 'daily_update_cutoff'), '19:00')::time;
  exception when others then
    v_cutoff := '19:00';
  end;
  return (p_day + v_cutoff) at time zone work.time_zone();
end $$;
comment on function work.daily_update_due(date) is
  'When the daily update for a day is due: settings.daily_update_cutoff (19:00 when unset) on that day, in work.time_zone().';

-- When the weekly summary of the week starting p_week_start (a Monday) is due: settings.weekly_summary_due
-- {"weekday": 1..7 (ISO, Monday = 1), "time": "HH:MM"} in that week, in work.time_zone(). Monday 11:00
-- when missing or malformed.
create or replace function work.weekly_summary_due(p_week_start date) returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
  v_day int;
  v_time time;
begin
  if p_week_start is null then
    return null;
  end if;
  select s.value into v from public.settings s where s.key = 'weekly_summary_due';
  begin
    v_day := (v ->> 'weekday')::int;
    v_time := (v ->> 'time')::time;
  exception when others then
    v_day := null;
  end;
  if v_day is null or v_day not between 1 and 7 or v_time is null then
    v_day := 1;
    v_time := '11:00';
  end if;
  return (p_week_start + (v_day - 1) + v_time) at time zone work.time_zone();
end $$;
comment on function work.weekly_summary_due(date) is
  'When the weekly summary of a week (its Monday) is due: settings.weekly_summary_due (Monday 11:00 when unset), in work.time_zone().';

revoke all on function work.daily_update_due(date), work.weekly_summary_due(date) from public, anon;
grant execute on function work.daily_update_due(date), work.weekly_summary_due(date) to authenticated, service_role;

-- =====================================================================================================
-- B. daily_updates
-- =====================================================================================================
create or replace function private.work_daily_updates_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_derive boolean := current_user in ('authenticated', 'service_role');
begin
  if v_signed_in then
    -- D1
    if new.work_date is null or new.work_date > work.local_date(pg_catalog.now()) then
      raise exception using errcode = '22023',
        message = 'A daily update is for today or an earlier day (docs/02 F10)';
    end if;
    -- D2
    if tg_op = 'UPDATE' then
      if new.person_id is distinct from old.person_id then
        raise exception using errcode = '42501',
          message = 'A daily update stays with its author (docs/02 F10)';
      end if;
      if old.submitted_at is not null and new.work_date is distinct from old.work_date then
        raise exception using errcode = '42501',
          message = 'The day of a submitted daily update does not change (docs/02 F10)';
      end if;
    end if;
    -- The same rule as 05c guard_daily_updates: the time of the first submission, kept once set.
    if tg_op = 'UPDATE' and old.submitted_at is not null then
      new.submitted_at := old.submitted_at;
    elsif new.submitted_at is not null then
      new.submitted_at := pg_catalog.now();
    end if;
  end if;
  -- D3 and 05c's is_late: derived from submitted_at, frozen once submitted.
  if v_derive then
    if tg_op = 'UPDATE' and old.submitted_at is not null and new.submitted_at is not distinct from old.submitted_at then
      new.is_late := old.is_late;
    elsif new.submitted_at is null then
      new.is_late := null;
    else
      new.is_late := new.submitted_at > work.daily_update_due(new.work_date);
    end if;
  end if;
  return new;
end $$;
comment on function private.work_daily_updates_flow() is
  'P1-T15: daily_updates for signed-in callers: today or earlier (IST), the day frozen once submitted, the author never changes, submitted_at the first submission (as 05c); is_late derived for signed-in and service_role writes.';

create trigger work_daily_updates_flow before insert or update on public.daily_updates
  for each row execute function private.work_daily_updates_flow();

-- =====================================================================================================
-- C. department_summaries
-- =====================================================================================================
create or replace function private.work_department_summaries_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_derive boolean := current_user in ('authenticated', 'service_role');
  v_monday date := work.local_date(pg_catalog.now()) - (extract(isodow from work.local_date(pg_catalog.now()))::int - 1);
begin
  if v_signed_in then
    -- W1
    if new.week_start is null or extract(isodow from new.week_start)::int <> 1 then
      raise exception using errcode = '22023',
        message = 'A weekly summary''s week starts on a Monday (docs/02 F10)';
    end if;
    if new.week_start > v_monday then
      raise exception using errcode = '22023',
        message = 'A weekly summary is for this week or an earlier one (docs/02 F10)';
    end if;
    -- W2
    if tg_op = 'UPDATE' then
      if new.department_id is distinct from old.department_id then
        raise exception using errcode = '42501',
          message = 'A weekly summary stays with its department (docs/02 F10)';
      end if;
      if old.submitted_at is not null and new.week_start is distinct from old.week_start then
        raise exception using errcode = '42501',
          message = 'The week of a submitted weekly summary does not change (docs/02 F10)';
      end if;
    end if;
    -- W3
    if tg_op = 'UPDATE' and old.submitted_at is not null then
      new.submitted_at := old.submitted_at;
      new.submitted_by := old.submitted_by;
    elsif new.submitted_at is not null then
      new.submitted_at := pg_catalog.now();
      new.submitted_by := public.current_person_id();
    end if;
  end if;
  -- W4
  if v_derive then
    if tg_op = 'UPDATE' and old.submitted_at is not null and new.submitted_at is not distinct from old.submitted_at then
      new.is_late := old.is_late;
    elsif new.submitted_at is null then
      new.is_late := null;
    else
      new.is_late := new.submitted_at > work.weekly_summary_due(new.week_start);
    end if;
  end if;
  return new;
end $$;
comment on function private.work_department_summaries_flow() is
  'P1-T15: department_summaries for signed-in callers: a Monday not after this week, the department and (once submitted) the week frozen, submitted_at and submitted_by written on the first submission; is_late derived for signed-in and service_role writes.';

create trigger work_department_summaries_flow before insert or update on public.department_summaries
  for each row execute function private.work_department_summaries_flow();

revoke all on function private.work_daily_updates_flow(), private.work_department_summaries_flow()
  from public, anon, authenticated;

-- =====================================================================================================
-- D. Remarks on a daily update or a weekly summary (G-15; P1-T09 security R2-I1)
-- =====================================================================================================
-- Talk about one person's update goes on that update's own remark (record_type 'daily_update'), not on
-- the /updates page remark, which Talent and Finance read. A weekly summary has its own remark too
-- ('department_summary'). Who reads them: private.can_read_record_content, unchanged (daily update: the
-- author, their line, Founder, Business Head, never HR; weekly summary: can_see_department_summary).
-- P1-T09's two functions are replaced with the same signature and attributes; every other branch is
-- P1-T09's text unchanged. A later migration that re-creates them must keep both new types.
create or replace function threads.record_types() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{brand,task,opportunity,invoice,ad_account,content_item,studio_item,project,meeting,person,kpi,alert,page,daily_update,department_summary}'::text[];
$$;

-- New branches (owner = the default owner of a typed remark, docs/03 §3):
--   daily_update        "<person> · daily update <DD Mon>", the author's department, owner the author,
--                       link /updates (the window opens there from ?thread=; Go to adds ?update=<id>).
--   department_summary  "<department> · weekly summary <DD Mon>", owner the submitter, else the
--                       department's lead; link /updates/weekly.
create or replace function threads.record_facts(p_record_type text, p_record_id uuid, p_page_key text,
  p_anchor text, out o_found boolean, out o_label text, out o_brand_id uuid, out o_department_id uuid,
  out o_owner_id uuid, out o_link_path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_kpi text := substring(p_anchor from '^kpi:(.+)$');
  v_scope text;
begin
  o_found := false;
  if p_record_type = 'page' then
    if p_record_id is null then
      select true, pg.label, d.id, threads.page_owner(pg.page_key), pg.link_path
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from threads.pages() pg left join public.departments d on d.code = pg.lead_department
      where pg.page_key = p_page_key;
    end if;
  elsif p_record_type = 'brand' then
    select true, b.name, b.id, b.account_manager_id, '/brands/' || b.slug
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.brands b where b.id = p_record_id;
  elsif p_record_type = 'task' then
    select true, t.key || ' · ' || t.title, t.brand_id, t.department_id, t.assignee_id, '/tasks/' || t.key
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.tasks t where t.id = p_record_id;
  elsif p_record_type = 'opportunity' then
    select true, o.company_name, o.brand_id, o.owner_id, '/sales/' || o.code
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.opportunities o where o.id = p_record_id;
  elsif p_record_type = 'invoice' then
    select true, coalesce(i.number, 'Invoice') || ' · ' || b.name, i.brand_id, '/billing'
      into o_found, o_label, o_brand_id, o_link_path
    from public.invoices i join public.brands b on b.id = i.brand_id where i.id = p_record_id;
  elsif p_record_type = 'ad_account' then
    select true, a.name, a.brand_id, d.id, a.owner_id, '/agency/ads'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.ad_accounts a left join public.departments d on d.code = 'performance_ads' where a.id = p_record_id;
  elsif p_record_type = 'content_item' then
    select true, c.title, c.brand_id, d.id, c.owner_id, '/agency/content'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.content_items c left join public.departments d on d.code = 'social_media' where c.id = p_record_id;
  elsif p_record_type = 'studio_item' then
    select true, s.title, s.brand_id, d.id, s.owner_id, '/studio'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.studio_items s left join public.departments d on d.code = 'studio' where s.id = p_record_id;
  elsif p_record_type = 'project' then
    select true, p.name, p.brand_id, p.department_id, p.owner_id, '/projects/' || p.code
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.projects p where p.id = p_record_id;
  elsif p_record_type = 'meeting' then
    select true, m.title, m.brand_id, m.organizer_id, '/calendar'
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.meetings m where m.id = p_record_id;
  elsif p_record_type = 'person' then
    -- No default owner for a remark about a person: the writer picks.
    select true, coalesce(p.display_name, p.full_name), p.department_id, '/people/' || p.id
      into o_found, o_label, o_department_id, o_link_path
    from public.people p where p.id = p_record_id;
  elsif p_record_type = 'kpi' then
    v_scope := threads.kpi_scope_type(p_record_id);
    -- The KPI page is /kpis/<code> (FILE_STRUCTURE); the scorecard is the remark's record_id, which the
    -- RemarkWindow reads from the remark itself (?thread=).
    if v_scope = 'person' then
      select true, coalesce(k.name, 'KPI') || ' · ' || coalesce(p.display_name, p.full_name), p.department_id, p.id,
             '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from public.people p left join public.kpi_definitions k on k.code = v_kpi where p.id = p_record_id;
    elsif v_scope = 'department' then
      select true, coalesce(k.name, 'KPI') || ' · ' || d.name, d.id, d.lead_person_id, '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from public.departments d left join public.kpi_definitions k on k.code = v_kpi where d.id = p_record_id;
    elsif v_scope = 'unit' then
      select true, coalesce(k.name, 'KPI') || ' · ' || u.name, u.head_person_id, '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_owner_id, o_link_path
      from public.business_units u left join public.kpi_definitions k on k.code = v_kpi where u.id = p_record_id;
    end if;
  elsif p_record_type = 'alert' then
    select true, a.title, a.brand_id, a.department_id, a.owner_id, a.link_path
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.alerts a where a.id = p_record_id;
  elsif p_record_type = 'daily_update' then
    select true, coalesce(p.display_name, p.full_name) || ' · daily update ' || to_char(du.work_date, 'DD Mon'),
           p.department_id, du.person_id, '/updates'
      into o_found, o_label, o_department_id, o_owner_id, o_link_path
    from public.daily_updates du join public.people p on p.id = du.person_id where du.id = p_record_id;
  elsif p_record_type = 'department_summary' then
    select true, d.name || ' · weekly summary ' || to_char(s.week_start, 'DD Mon'), d.id,
           coalesce(s.submitted_by, d.lead_person_id), '/updates/weekly'
      into o_found, o_label, o_department_id, o_owner_id, o_link_path
    from public.department_summaries s join public.departments d on d.id = s.department_id where s.id = p_record_id;
  end if;
  o_found := coalesce(o_found, false);
end $$;

-- =====================================================================================================
-- E. The team view: submitted, late or missing per person per day (G-09, G-10)
-- =====================================================================================================
-- public.daily_update_board(p_from, p_to, p_department_id): one row per person and day, p_from..p_to
-- (at most 31 days, never after today in IST), for every person whose updates the caller may follow and
-- who must submit (people.daily_update_required, docs/02 F10; Q-12 exemptions), active, onboarding, on
-- leave or on notice:
--   * whose work the caller may read (can_see_person_work: the person, their line, Founder, Business
--     Head), or everyone when the caller is HR, who gets status only (docs/04 §6);
--   * optionally one department.
-- Security invoker: RLS and the column grants decide what it reads. It reads only the status columns of
-- daily_updates (never the content), people's directory columns, holidays, and approved leave the
-- caller may already read (leave_requests_select: self, line, HR, top). Statuses:
--   submitted  submitted by the cut-off           late     submitted after the cut-off
--   missing    a working day, not submitted, and the cut-off has passed (G-10: "Update not submitted")
--   due        today, not submitted yet, before the cut-off
--   leave      approved leave that day (or employment status on_leave)
--   off        not one of the person's working days, or a holiday (note = the holiday's name)
--   not_due    before the person joined or before their record existed, or after their exit day
-- A draft (a row with no submitted_at) counts as not submitted. Working days come only from
-- work.is_working_day (holidays and people.working_days, G-09).
create or replace function public.daily_update_board(p_from date, p_to date, p_department_id uuid default null)
  returns table (person_id uuid, person_name text, department_id uuid, department_name text, day date,
                 status text, note text, update_id uuid, submitted_at timestamptz, is_late boolean)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := work.local_date(now());
  v_to date := least(p_to, work.local_date(now()));
  v_hr boolean := public.my_role() = 'hr';
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception using errcode = '22023', message = 'daily_update_board: from must be on or before to';
  end if;
  if p_to - p_from > 30 then
    raise exception using errcode = '22023', message = 'daily_update_board: at most 31 days at a time';
  end if;
  if public.current_person_id() is null or p_from > v_to then
    return;
  end if;
  return query
  with team as materialized (
    select p.id, coalesce(p.display_name, p.full_name) as name, p.department_id, d.name as dept_name,
           p.joined_on, work.local_date(p.created_at) as created_on, p.exit_on, p.employment_status
    from public.people p
    left join public.departments d on d.id = p.department_id
    where p.daily_update_required
      and p.employment_status in ('active', 'onboarding', 'on_leave', 'notice')
      and (p_department_id is null or p.department_id = p_department_id)
      and (v_hr or public.can_see_person_work(p.id))
  ), days as (
    select g::date as day from generate_series(p_from, v_to, interval '1 day') g
  ), cell as (
    select t.*, dd.day, du.id as du_id, du.submitted_at as du_at, du.is_late as du_late,
           work.is_working_day(dd.day, t.id) as working,
           (select h.name from public.holidays h where h.day = dd.day limit 1) as holiday,
           exists (select 1 from public.leave_requests l
                   where l.person_id = t.id and l.status = 'approved' and dd.day between l.from_date and l.to_date)
             as on_leave
    from team t cross join days dd
    left join public.daily_updates du on du.person_id = t.id and du.work_date = dd.day
  )
  select c.id, c.name, c.department_id, c.dept_name, c.day,
         case
           when c.du_at is not null then case when c.du_late then 'late' else 'submitted' end
           when (c.joined_on is not null and c.day < c.joined_on) or c.day < c.created_on
                or (c.exit_on is not null and c.day > c.exit_on) then 'not_due'
           when not c.working then 'off'
           when c.on_leave or c.employment_status = 'on_leave' then 'leave'
           when c.day = v_today and now() < work.daily_update_due(c.day) then 'due'
           else 'missing'
         end,
         case when c.du_at is null and not c.working then c.holiday end,
         case when c.du_at is not null then c.du_id end,
         c.du_at, c.du_late
  from cell c
  order by c.name, c.id, c.day;
end $$;
comment on function public.daily_update_board(date, date, uuid) is
  'Team view (docs/02 F10): submitted, late, missing, due, leave, off or not_due per person per day for the people whose updates the caller follows (HR: everyone, status only). Invoker: RLS decides.';

-- =====================================================================================================
-- F. Weekly summaries: submitted, late or missing per department per week
-- =====================================================================================================
-- public.weekly_summary_board(p_weeks): the last p_weeks weeks (1 to 26, this week included; a week is
-- its Monday, the week the summary is due in, as the alert rule reads it) for each active department led
-- by a Team Lead that the caller may read summaries of (can_see_department_summary: Founder, BH; DMH,
-- OH and Team Leads for their work departments; Head of Sales for their departments). Statuses:
-- submitted, late, missing (the due time has passed), due (not yet). can_write: the caller leads it
-- (can_lead_department). Invoker: RLS decides what it reads.
create or replace function public.weekly_summary_board(p_weeks int default 6)
  returns table (department_id uuid, department_name text, lead_id uuid, lead_name text, week_start date,
                 due_at timestamptz, status text, summary_id uuid, submitted_at timestamptz, is_late boolean,
                 can_write boolean)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := work.local_date(now());
  v_monday date := work.local_date(now()) - (extract(isodow from work.local_date(now()))::int - 1);
begin
  if p_weeks is null or p_weeks not between 1 and 26 then
    raise exception using errcode = '22023', message = 'weekly_summary_board: weeks is 1 to 26';
  end if;
  if public.current_person_id() is null then
    return;
  end if;
  return query
  with dept as materialized (
    select d.id, d.name, d.lead_person_id, coalesce(l.display_name, l.full_name) as lead_name,
           public.can_lead_department(d.id) as mine
    from public.departments d
    join public.people l on l.id = d.lead_person_id and l.role = 'team_lead'
    where coalesce(d.active, true) and public.can_see_department_summary(d.id)
  ), weeks as (
    select v_monday - 7 * g as week from generate_series(0, p_weeks - 1) g
  )
  select d.id, d.name, d.lead_person_id, d.lead_name, w.week, work.weekly_summary_due(w.week),
         case
           when s.submitted_at is not null then case when s.is_late then 'late' else 'submitted' end
           when now() < work.weekly_summary_due(w.week) then 'due'
           else 'missing'
         end,
         s.id, s.submitted_at, s.is_late, d.mine
  from dept d cross join weeks w
  left join public.department_summaries s on s.department_id = d.id and s.week_start = w.week
  order by d.name, d.id, w.week desc;
end $$;
comment on function public.weekly_summary_board(int) is
  'Weekly summaries (docs/02 F10): submitted, late, missing or due per department per week for the departments the caller may read summaries of. Invoker: RLS decides.';

revoke all on function public.daily_update_board(date, date, uuid), public.weekly_summary_board(int)
  from public, anon;
grant execute on function public.daily_update_board(date, date, uuid), public.weekly_summary_board(int)
  to authenticated;
