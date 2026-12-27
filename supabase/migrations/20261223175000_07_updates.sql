-- P1-T15: daily updates and weekly summaries, the database part (docs/02 F10; docs/04 §3 "Daily updates"
-- and "Weekly summaries", §6 "Daily update content"; spec tables daily_updates, department_summaries).
--
-- It runs after P1-T04 (02b, 03_rls_work), P1-T04b (05c, 05d), P1-T09 (07_threads), P1-T13 (08, 09, 10)
-- and P1-T14 (06). No merged migration is edited. Functions of earlier migrations are replaced here with
-- the same signature, attributes and grants: threads.record_types and threads.record_facts (P1-T09: the
-- two record types below), private.guard_daily_updates (05c: one rule per check, section B), and
-- alerts.param_spec, alerts.rule_daily_update_missing and alerts.rule_weekly_summary_missing (P1-T13:
-- one source for the times, section G). New functions and triggers are added.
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
-- ONE RULE PER CHECK (round 2): HOW THIS COMPOSES WITH P1-T04b's COLUMN GUARDS (05c, merged)
-- =====================================================================================================
-- Trigger order on public.daily_updates (BEFORE ROW triggers fire in name order):
--   _stamp_actor (05b)  ->  guard_daily_updates (05c)  ->  work_daily_updates_flow (here)
-- Each rule lives in exactly one place, with one error code and one message:
--   guard_daily_updates (05c, its body replaced here with the same name, signature and grants), signed-in
--   callers only:
--     * a submitted update keeps its day (42501 'daily_updates.work_date: a submitted update keeps its day');
--     * submitted_at is the database's time of the first submission (a value sent asks for submission; a
--       submitted update stays submitted);
--     * no update is SUBMITTED for a day after today in IST (42501 'daily_updates.work_date: an update is
--       submitted for today or an earlier day (IST)'). A DRAFT for a later day is allowed (decided rule,
--       P1-T04b round 3 and the coordinator: future drafts yes, future submits no).
--     Its own copy of the cut-off (05c read settings.daily_update_cutoff itself) is gone: is_late is
--     derived only below.
--   work_daily_updates_flow (here):
--     D2  signed-in: person_id never changes (42501 'A daily update stays with its author').
--     D3  signed-in and service_role (the P1-T22 sheet sync): is_late = work.daily_update_is_late(person,
--         day, submitted_at), frozen once submitted. A day the person did not owe an update (a holiday,
--         their own day off, approved leave: work.daily_update_owed) is never late (QA-1).
-- Owner and definer code (migrations, seeds, tests run as postgres) keep the values they write, as 05c.
-- L-2 (security round 1): service_role writes keep the submitted_at they send; P1-T22 must stamp its own
-- read time, never a time taken from a sheet cell.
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
-- A summary's week_start is the Monday it is DUE on; it covers the week before (week_start - 7 to
-- week_start - 1). Labels say "week of <week_start - 7>" and show the due time separately (QA-2).
--
-- ONE SOURCE FOR THE TIMES (round 2). settings.daily_update_cutoff (19:00), settings.daily_update_reminder
-- (18:00, section H) and settings.weekly_summary_due (Monday 11:00) are the only copies, read through work.daily_update_due and work.weekly_summary_due by
-- is_late, both boards and the two alert rules (section G replaces alerts.rule_daily_update_missing and
-- alerts.rule_weekly_summary_missing, which read alert_rules.params cutoff and due; those two keys leave
-- spec/alert_rules.json and alerts.param_spec). The web shows the times the database returns (due_at).
--
-- =====================================================================================================
-- Contents
-- =====================================================================================================
--   A. work.daily_update_due(day), work.weekly_summary_due(week_start), work.daily_update_owed(day, person),
--      work.daily_update_is_late(person, day, submitted_at)
--   B. guard_daily_updates (05c's, replaced) and work_daily_updates_flow on daily_updates
--   C. work_department_summaries_flow on department_summaries
--   D. Remarks on an update or a summary (G-15): threads.record_types and threads.record_facts
--   E. public.daily_update_board(from, to, department): submitted, late or missing per person per day
--   F. public.weekly_summary_board(weeks): submitted, late or missing per department per week
--   G. The two alert rules read the same settings (one source for the times)
--   H. private.send_update_reminders(now): the 18:00 reminder (docs/02 F10), run by pg_cron (07b)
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

-- Whether p_person owes a daily update for p_day (docs/02 F10: "Holidays and the person's non-working days
-- are skipped"; approved leave is not due either): one of their working days (work.is_working_day:
-- holidays and people.working_days, G-09) and not covered by approved leave. Definer, stable, as every
-- work.* helper (helpers/02_working_time): it returns one boolean, and the work schema is not exposed
-- through the API (config.jsonc api.schemas), so it is reached only from triggers and SQL functions.
create or replace function work.daily_update_owed(p_day date, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_day is null or p_person is null then null else
    work.is_working_day(p_day, p_person)
    and not exists (select 1 from public.leave_requests l
                    where l.person_id = p_person and l.status = 'approved' and p_day between l.from_date and l.to_date)
  end;
$$;
comment on function work.daily_update_owed(date, uuid) is
  'P1-T15: true when the person owes a daily update for the day (a working day for them, not approved leave).';

-- is_late of a daily update (the only place it is computed): null while unsubmitted; false for a day the
-- person did not owe an update (QA-1: an update filed for a holiday, a day off or a leave day is never
-- late, so the on-time KPIs EMP-04 and TL-04 count it neither as late nor as due); otherwise submitted
-- after work.daily_update_due(day). KPI note: count on-time updates only on days daily_update_owed says
-- were due, so an update on a day off never adds to the numerator.
create or replace function work.daily_update_is_late(p_person uuid, p_day date, p_submitted_at timestamptz)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_submitted_at is null then null
    when not coalesce(work.daily_update_owed(p_day, p_person), true) then false
    else p_submitted_at > work.daily_update_due(p_day)
  end;
$$;
comment on function work.daily_update_is_late(uuid, date, timestamptz) is
  'P1-T15: is_late of a daily update: null unsubmitted, false on a day not owed (holiday, day off, approved leave), else submitted after work.daily_update_due.';

revoke all on function work.daily_update_owed(date, uuid), work.daily_update_is_late(uuid, date, timestamptz)
  from public, anon;
grant execute on function work.daily_update_owed(date, uuid), work.daily_update_is_late(uuid, date, timestamptz)
  to authenticated, service_role;

-- =====================================================================================================
-- B. daily_updates
-- =====================================================================================================
-- 05c's guard, replaced (same name, signature, attributes and grants; its trigger stays). The checks and
-- messages are 05c's; only its own is_late (and its copy of the cut-off) moved to work_daily_updates_flow.
create or replace function private.guard_daily_updates() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  -- A submitted update keeps its day, so no update is moved onto a missed day (P1-T04b security L-4).
  if tg_op = 'UPDATE' and old.submitted_at is not null and new.work_date is distinct from old.work_date then
    raise exception using errcode = '42501',
      message = 'daily_updates.work_date: a submitted update keeps its day (docs/02 daily updates)';
  end if;
  -- submitted_at: the database's time of the first submission; a submitted update stays submitted.
  if tg_op = 'UPDATE' and old.submitted_at is not null then
    new.submitted_at := old.submitted_at;
  elsif new.submitted_at is not null then
    new.submitted_at := pg_catalog.now();
  end if;
  -- No update is submitted for a day after today (IST). A draft for a later day is allowed.
  if new.submitted_at is not null and new.work_date > work.local_date(pg_catalog.now()) then
    raise exception using errcode = '42501',
      message = 'daily_updates.work_date: an update is submitted for today or an earlier day (IST)';
  end if;
  return new;
end $$;
comment on function private.guard_daily_updates() is
  'P1-T04b (P1-T04 security round 1, round 3 L-4), body from P1-T15 round 2: for signed-in callers, submitted_at is the time of the first submission, work_date is frozen once submitted, and nothing is submitted for a day after today (IST); drafts may be for a later day. is_late: work_daily_updates_flow.';

create or replace function private.work_daily_updates_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  -- D2
  if current_user = 'authenticated' and tg_op = 'UPDATE' and new.person_id is distinct from old.person_id then
    raise exception using errcode = '42501',
      message = 'A daily update stays with its author (docs/02 F10)';
  end if;
  -- D3: derived from submitted_at (already the database's for signed-in callers, guard_daily_updates),
  -- frozen once submitted.
  if current_user in ('authenticated', 'service_role') then
    if tg_op = 'UPDATE' and old.submitted_at is not null and new.submitted_at is not distinct from old.submitted_at then
      new.is_late := old.is_late;
    else
      new.is_late := work.daily_update_is_late(new.person_id, new.work_date, new.submitted_at);
    end if;
  end if;
  return new;
end $$;
comment on function private.work_daily_updates_flow() is
  'P1-T15: daily_updates: the author never changes (signed-in); is_late = work.daily_update_is_late for signed-in and service_role writes, frozen once submitted (never late on a day not owed).';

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
--   department_summary  "<department> · weekly summary, week of <DD Mon>" (the week it covers, the one
--                       before week_start, QA-2), owner the submitter, else the department's lead;
--                       link /updates/weekly.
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
    select true, d.name || ' · weekly summary, week of ' || to_char(s.week_start - 7, 'DD Mon'), d.id,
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

-- =====================================================================================================
-- G. One source for the times (round 2): the two alert rules read the settings
-- =====================================================================================================
-- "Late" (is_late, the boards) and "missing" (the alerts) use the same due times:
-- settings.daily_update_cutoff and settings.weekly_summary_due, through work.daily_update_due and
-- work.weekly_summary_due. alert_rules.params loses cutoff and remind (daily_update_missing) and due
-- (weekly_summary_missing): spec/alert_rules.json and alerts.param_spec (P1-T13's 08, replaced with the
-- same signature; every other rule's row is P1-T13's text unchanged). The reminder time is
-- settings.daily_update_reminder (section H). Existing rows lose those keys below; a fresh database is
-- seeded without them.
create or replace function alerts.param_spec() returns table (code text, params jsonb)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('task_overdue', '{"tl_after_days": 3, "top_after_days": 7}'::jsonb),
    ('task_blocked', '{"days": 3}'::jsonb),
    ('task_review_waiting', '{"working_days": 1}'::jsonb),
    ('daily_update_missing', '{}'::jsonb),
    ('weekly_summary_missing', '{}'::jsonb),
    ('blocker_unowned', '{"hours": 24}'::jsonb),
    ('handoff_not_accepted', '{"working_days": 1}'::jsonb),
    ('remark_overdue', '{"manager_after_hours": 24}'::jsonb),
    ('decision_overdue', '{}'::jsonb),
    ('call_unclaimed', '{"hours": 24}'::jsonb),
    ('call_notes_missing', '{}'::jsonb),
    ('deal_stuck', '{"days": 7}'::jsonb),
    ('growth_plan_missing', '{"days": 3}'::jsonb),
    ('proposal_followup_due', '{"head_after_days": 7}'::jsonb),
    ('proposal_approval_waiting', '{"days": 3}'::jsonb),
    ('below_billing_rule', '{}'::jsonb),
    ('sow_not_signed', '{"days": 3}'::jsonb),
    ('onboarding_incomplete', '{"days": 7}'::jsonb),
    ('invoice_not_sent', '{"day": 5}'::jsonb),
    ('invoice_unpaid', '{}'::jsonb),
    ('renewal_due', '{"days": 30}'::jsonb),
    ('client_issue_sla', '{}'::jsonb),
    ('brand_health_red', '{}'::jsonb),
    ('ad_spend_cap', '{"warn_pct": 85, "over_pct": 100}'::jsonb),
    ('roas_below_floor', '{"min_spend_rupees": 2000}'::jsonb),
    ('budget_pacing_off', '{"low_pct": 80, "high_pct": 110}'::jsonb),
    ('ad_account_disconnected', '{}'::jsonb),
    ('creative_fatigue', '{}'::jsonb),
    ('integration_stale', '{}'::jsonb),
    ('posts_behind_plan', '{"gap": 2}'::jsonb),
    ('qc_skipped', '{}'::jsonb),
    ('client_report_not_sent', '{}'::jsonb),
    ('studio_item_late', '{}'::jsonb),
    ('deliverables_behind', '{"pct": 20}'::jsonb),
    ('meeting_conflict', '{}'::jsonb),
    ('access_request_pending', '{"hours": 24}'::jsonb),
    ('joining_documents_due', '{}'::jsonb),
    ('joiner_not_signed_in', '{"working_days": 2}'::jsonb),
    ('setup_incomplete', '{"working_days": 3}'::jsonb),
    ('setup_request_pending', '{"working_days": 1}'::jsonb),
    ('joiner_setup_stale', '{"working_days": 2}'::jsonb),
    ('work_sheet_not_made', '{"working_days": 1}'::jsonb),
    ('work_sheet_sync_failed', '{"runs": 3}'::jsonb),
    ('work_sheet_rows_invalid', '{"working_days": 1}'::jsonb),
    ('capacity_overload', '{"pct": 120}'::jsonb);
$$;

update public.alert_rules set params = params - 'cutoff' - 'remind'
where code = 'daily_update_missing' and (params ? 'cutoff' or params ? 'remind');
update public.alert_rules set params = params - 'due' where code = 'weekly_summary_missing' and params ? 'due';

-- daily_update_missing (P1-T13's 09, replaced with the same signature and attributes): the same rule; the
-- cut-off is work.daily_update_due(day) instead of params.cutoff, and the text shows that time.
create or replace function alerts.rule_daily_update_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select work.local_date(p_now) as today
  ), win as (
    select p.id as person, g.day
    from c cross join lateral (select c.today - i as day from generate_series(0, 7) i) g
    join public.people p on p.daily_update_required
                        and p.employment_status in ('active', 'onboarding', 'notice')
                        and (p.joined_on is null or p.joined_on <= g.day)
                        and work.local_date(p.created_at) <= g.day
    where (g.day < c.today or p_now >= work.daily_update_due(c.today))
      and work.is_working_day(g.day, p.id)
  ), kept as (
    select a.record_id as person, split_part(a.dedupe_key, ':', 3)::date as day
    from public.alerts a
    where a.rule_code = 'daily_update_missing' and a.state in ('open', 'acknowledged', 'snoozed')
      and a.record_id is not null and split_part(a.dedupe_key, ':', 3) ~ '^\d{4}-\d{2}-\d{2}$'
  ), cand as (
    select person, day from win union select person, day from kept
  )
  select ('daily_update_missing:' || x.person || ':' || x.day)::text, 'person'::text, x.person, x.person,
         alerts.rule_severity('daily_update_missing'),
         'Daily update missing: ' || alerts.day_text(x.day),
         alerts.name_of(x.person) || ' has not submitted the daily update for ' || alerts.day_text(x.day)
           || ' (cut-off ' || to_char(work.daily_update_due(x.day) at time zone work.time_zone(), 'HH24:MI') || ').',
         '/updates'::text, null::text, null::uuid, p.department_id
  from cand x join public.people p on p.id = x.person
  where p.daily_update_required and p.employment_status in ('active', 'onboarding', 'notice')
    and auth_hooks.person_has_access(p.id)
    and not exists (select 1 from public.leave_requests l
                    where l.person_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date)
    and not exists (select 1 from public.daily_updates du
                    where du.person_id = x.person and du.work_date = x.day and du.submitted_at is not null);
$$;

-- weekly_summary_missing (P1-T13's 09, replaced the same way): due at work.weekly_summary_due(week) instead
-- of params.due. The text names the week the summary covers (the one before week_start, QA-2) and the due
-- time; the dedupe key keeps week_start.
create or replace function alerts.rule_weekly_summary_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select date_trunc('week', p_now at time zone work.time_zone())::date as monday
  ), win as (
    select d.id as department, c.monday as week
    from c cross join public.departments d
    join public.people l on l.id = d.lead_person_id and l.role = 'team_lead'
    where coalesce(d.active, true) and p_now >= work.weekly_summary_due(c.monday) and auth_hooks.person_has_access(l.id)
  ), kept as (
    select a.record_id as department, split_part(a.dedupe_key, ':', 3)::date as week
    from public.alerts a
    where a.rule_code = 'weekly_summary_missing' and a.state in ('open', 'acknowledged', 'snoozed')
      and a.record_id is not null and split_part(a.dedupe_key, ':', 3) ~ '^\d{4}-\d{2}-\d{2}$'
  ), cand as (
    select department, week from win union select department, week from kept
  )
  select ('weekly_summary_missing:' || x.department || ':' || x.week)::text, 'department'::text, x.department,
         d.lead_person_id, alerts.rule_severity('weekly_summary_missing'),
         'Weekly summary missing: week of ' || to_char(x.week - 7, 'DD Mon'),
         d.name || ': the weekly summary from ' || alerts.name_of(d.lead_person_id) || ' for the week of '
           || to_char(x.week - 7, 'DD Mon') || ' was due '
           || to_char(work.weekly_summary_due(x.week) at time zone work.time_zone(), 'Dy DD Mon, HH24:MI') || '.',
         '/updates/weekly'::text, null::text, null::uuid, d.id
  from cand x join public.departments d on d.id = x.department
  where d.lead_person_id is not null
    and not exists (select 1 from public.department_summaries s
                    where s.department_id = x.department and s.week_start = x.week and s.submitted_at is not null);
$$;

-- =====================================================================================================
-- H. The daily update reminder (docs/02 F10: "The cut-off is 19:00 IST (Q-11) with a reminder at 18:00")
-- =====================================================================================================
-- When the reminder for p_day goes out: settings.daily_update_reminder ("18:00") on that day, in
-- work.time_zone(); 18:00 when missing or malformed. TODO(Q-11): 18:00 until the Founder answers.
create or replace function work.daily_update_reminder_at(p_day date) returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_at time;
begin
  if p_day is null then
    return null;
  end if;
  begin
    v_at := coalesce((select s.value #>> '{}' from public.settings s where s.key = 'daily_update_reminder'), '18:00')::time;
  exception when others then
    v_at := '18:00';
  end;
  return (p_day + v_at) at time zone work.time_zone();
end $$;
comment on function work.daily_update_reminder_at(date) is
  'When the daily update reminder for a day goes out: settings.daily_update_reminder (18:00 when unset) on that day, in work.time_zone().';

-- private.send_update_reminders(p_now): sends the daily_update_reminder notification (low priority, in-app;
-- spec notification_kinds) to each person who owes today's update and has not submitted it, once
-- p_now is past the reminder time and before the cut-off of today (IST). Who: the same people as the
-- daily_update_missing rule (daily_update_required; active, onboarding or on notice; with access; joined
-- and in the system by today) on a day they owe (work.daily_update_owed: a working day for them, not
-- approved leave). A draft is not a submitted update. One reminder per person per day: a person who
-- already has one for that day (link_query names the day) is skipped, so the 15-minute cron (07b) and
-- repeated calls send nothing more. The text is only "Your daily update for <date> is not submitted";
-- no body. Returns the number sent. Owner only (pg_cron runs it as postgres). It writes, so it lives in
-- private, not work (every work.* helper is stable, helpers/02_working_time).
create or replace function private.send_update_reminders(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date := work.local_date(p_now);
  v_n int := 0;
  r record;
begin
  if p_now is null or p_now < work.daily_update_reminder_at(v_day) or p_now >= work.daily_update_due(v_day) then
    return 0;
  end if;
  -- One sender at a time, so two overlapping runs cannot both send.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('private.send_update_reminders'));
  for r in
    select p.id
    from public.people p
    where p.daily_update_required
      and p.employment_status in ('active', 'onboarding', 'notice')
      and (p.joined_on is null or p.joined_on <= v_day)
      and work.local_date(p.created_at) <= v_day
      and auth_hooks.person_has_access(p.id)
      and work.daily_update_owed(v_day, p.id)
      and not exists (select 1 from public.daily_updates du
                      where du.person_id = p.id and du.work_date = v_day and du.submitted_at is not null)
      and not exists (select 1 from public.notifications n
                      where n.recipient_id = p.id and n.kind = 'daily_update_reminder'
                        and n.link_query = 'view=mine&date=' || v_day::text)
    order by p.id
  loop
    -- Written directly, not through threads.notify: notify keeps only recipients who can read the
    -- record a notification is about, and a reminder is about a day that may have no record yet (a
    -- person record is HR's content; the updates page leaves HR out, and HR files updates too). The
    -- recipient is the person themself and the title holds only the date, so nothing can leak. Priority
    -- and channels: the kind's (spec notification_kinds: low, in-app, can be muted).
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query, priority)
    select r.id, 'daily_update_reminder', 'owner',
           'Your daily update for ' || to_char(v_day, 'Dy DD Mon') || ' is not submitted', null,
           '/updates', 'view=mine&date=' || v_day::text, k.priority
    from threads.notification_kinds() k where k.kind = 'daily_update_reminder';
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function private.send_update_reminders(timestamptz) is
  'P1-T15: the daily update reminder (docs/02 F10): once per person per day, between settings.daily_update_reminder and the cut-off, for people who owe today''s update and have not submitted it. Owner only; pg_cron kiganto-daily-update-reminder (07b).';

revoke all on function work.daily_update_reminder_at(date) from public, anon;
grant execute on function work.daily_update_reminder_at(date) to authenticated, service_role;
revoke all on function private.send_update_reminders(timestamptz) from public, anon, authenticated, service_role;
