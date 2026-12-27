-- P5 answers, fix round (M-1 of orchestration/reports/P5-round2-access-review.md): the day the panel was opened is written
-- down once.
--
-- Until now it was worked out on every read: the first sign-in of the people who are Employees now. So it moved when a role
-- changed: somebody who had loaded data and became an Employee made updates "missing" for weeks before the opening, and when
-- the only Employee who had signed in was promoted, nobody owed one any more.
--
-- Now it is the setting panel_opened_on: a day, or empty while the panel is not open.
--   * The first sign-in of somebody who is an Employee at that moment writes that day, only while it is empty. Nothing moves it
--     by itself afterwards.
--   * The Founder and the Business Head can correct it under Admin, Settings (public.can_edit_setting), or enter go-live day
--     beforehand. HR, the Portal Admin and everybody else cannot. Each change is in the audit log, as for every setting.
create function pg_temp.patch_opening(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'opening day: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---- A database that is in use: the audit log says who signed in when, with the role they had then. Else the first sign-ins,
-- with the role of that moment. Neither: not open yet. ----
insert into public.settings (key, value, description)
select 'panel_opened_on', to_jsonb(coalesce(work.local_date(min(x.at))::text, '')),
       'The day the panel was opened to people; empty while it is not. No daily update or weekly summary is owed for an earlier day'
from (select l.at from public.audit_log l where l.action = 'sign_in' and l.table_name = 'people' and l.actor_role = 'employee'
      union all
      select p.first_sign_in_at from public.people p
      where p.first_sign_in_at is not null and kpi.was('people', p.id, 'role', p.first_sign_in_at, p.role::text) = 'employee') x
on conflict (key) do nothing;

create or replace function work.panel_opened_on() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when s.value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$' then (s.value #>> '{}')::date end
  from public.settings s where s.key = 'panel_opened_on';
$$;
comment on function work.panel_opened_on() is
  'The day the panel was opened to people: settings.panel_opened_on, written once by the first sign-in of an Employee (private.note_panel_opened). Null while it is empty. No daily update or weekly summary is owed for an earlier day.';

-- ---- Written once ----
create function private.note_panel_opened() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Two first sign-ins at the same time: the second waits for the row and finds it filled.
  update public.settings s set value = to_jsonb(work.local_date(new.first_sign_in_at)::text)
  where s.key = 'panel_opened_on' and s.value = '""';
  return null;
exception when others then
  -- Nobody is kept out because of this; the next Employee's first sign-in writes it.
  raise warning 'note_panel_opened: the opening day was not written (%)', sqlstate;
  return null;
end $$;
comment on function private.note_panel_opened() is
  'Trigger on people, when a first sign-in is recorded: writes settings.panel_opened_on if the person is an Employee at that moment and it is empty. A later change of a role does not touch it.';
revoke all on function private.note_panel_opened() from public, anon, authenticated, service_role;
create trigger people_75_panel_opened after update of first_sign_in_at on public.people
  for each row when (old.first_sign_in_at is null and new.first_sign_in_at is not null and new.role = 'employee')
  execute function private.note_panel_opened();

-- ---- What it may hold: a day, or empty ----
select pg_temp.patch_opening('private.setting_rule(text)', $o$    when 'digest_time' then '{"type": "time"}'$o$,
$n$    when 'digest_time' then '{"type": "time"}'
    when 'panel_opened_on' then '{"type": "date", "earliest": "2020-01-01", "days_ahead": 366, "empty": true}'$n$);
select pg_temp.patch_opening('private.setting_problem(jsonb,jsonb,jsonb,text)', $o$    when 'timezone' then
      -- A place,$o$,
$n$    when 'date' then
      if jsonb_typeof(p_new) <> 'string' or (v_text <> '' and v_text !~ '^\d{4}-\d{2}-\d{2}$')
         or (v_text <> '' and not pg_catalog.pg_input_is_valid(v_text, 'date')) then
        return p_what || ' must be a day, such as 2027-01-04.';
      elsif v_text = '' then
        return case when (p_rule ->> 'empty')::boolean then null else p_what || ' is missing.' end;
      elsif v_text::date < (p_rule ->> 'earliest')::date or v_text::date > work.local_date(now()) + (p_rule ->> 'days_ahead')::int then
        return format('%s must be a day from %s to %s.', p_what, to_char((p_rule ->> 'earliest')::date, 'FMDD Mon YYYY'),
                      to_char(work.local_date(now()) + (p_rule ->> 'days_ahead')::int, 'FMDD Mon YYYY'));
      end if;
    when 'timezone' then
      -- A place,$n$);

-- For every caller, as the time zone: work.panel_opened_on() reads it in every board, alert and KPI.
create function private.guard_panel_opened_on() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_problem text := private.setting_problem(private.setting_rule(new.key), new.value, null);
begin
  if v_problem is not null then
    raise exception using errcode = '22023', message = v_problem;
  end if;
  return new;
end $$;
comment on function private.guard_panel_opened_on() is 'settings.panel_opened_on is a day or empty, for every caller.';
revoke all on function private.guard_panel_opened_on() from public, anon, authenticated, service_role;
create trigger guard_panel_opened_on before insert or update on public.settings
  for each row when (new.key = 'panel_opened_on') execute function private.guard_panel_opened_on();

-- =====================================================================================================
-- The reminder by email to who never signed in: on their first 5 working days
-- =====================================================================================================
-- Their Google account may not exist, and then each one bounces. After that joiner_not_signed_in (HR) and daily_update_missing
-- (their Team Lead) speak. Counted from the first day they owe an update. Who owes nothing today is not counted for: somebody
-- without a working day would stop the job (work.add_working_days raises).
select pg_temp.patch_opening('private.send_update_reminders(timestamptz)', $o$      and work.in_panel_on(p.id, v_day, (select work.panel_opened_on()))
$o$, $n$      and work.in_panel_on(p.id, v_day, (select work.panel_opened_on()))
      and case when p.auth_user_id is not null then true
               when not coalesce(work.daily_update_owed(v_day, p.id), false) then false
               else v_day <= work.add_working_days(
                 greatest(work.local_date(p.created_at) + 1, p.joined_on, (select work.panel_opened_on())) - 1, 5, p.id) end
$n$);
comment on function private.send_update_reminders(timestamptz) is
  'P1-T15: the daily update reminder (docs/02 F10): once per person per day, between settings.daily_update_reminder and the cut-off, for people who owe today''s update (work.in_panel_on) and have not submitted it; by email to whoever never signed in, on their first 5 working days only. Owner only; pg_cron kiganto-daily-update-reminder.';
