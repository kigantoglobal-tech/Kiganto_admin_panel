-- The user's answers of 27 December 2026 (QUESTIONS.md Q-10, Q-11, Q-12, Q-13).
--
--   A. Office hours 09:30 to 19:30 (was 18:30), so a working day has 10 hours: what is counted in working hours and means
--      days moves with it (one day 9 -> 10, two days 18 -> 20, and so on).
--   B. One daily update a day: reminder at 12:30 (was 18:00), at the latest 18:30 (was 19:00).
--   C. The client's daily report at 10:30 in the morning, with yesterday's results (was 07:30).
--   D. A daily update is owed from the first working day after HR added the person, signed in or not; a Team Lead's weekly
--      summary from the first full week. Nothing is owed before the panel was opened to people.
--
-- The settings are the only copy of these values; what stands in the functions counts only while a setting is missing or
-- malformed. The seeds never overwrite a setting, so a database that has the old default is brought to the new one here,
-- and one where somebody chose another value keeps it. A due time that is set already does not move.
create function pg_temp.patch_answers(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) * p_times then
    raise exception 'user answers: "%" was not found % time(s) in %', p_old, p_times, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================================================
-- 1. The settings of a database that exists
-- =====================================================================================================
update public.settings set value = '{"start": "09:30", "end": "19:30"}' where key = 'working_hours' and value = '{"start": "09:30", "end": "18:30"}';
-- Only where a working day has 10 hours now: with other office hours these numbers mean what they meant.
update public.settings s set value = v.new
from (values ('client_issue_sla_hours', '{"critical": 2, "high": 4, "medium": 9, "low": 18}'::jsonb, '{"critical": 2, "high": 4, "medium": 10, "low": 20}'::jsonb),
             ('defect_sla_hours', '{"critical": 9, "high": 18, "medium": 45, "low": 90}', '{"critical": 10, "high": 20, "medium": 50, "low": 100}'),
             ('hr_request_sla_working_hours', '18', '20'), ('leave_request_sla_working_hours', '18', '20')) v(key, old, new)
where s.key = v.key and s.value = v.old
  and exists (select 1 from public.settings h where h.key = 'working_hours' and h.value = '{"start": "09:30", "end": "19:30"}');
update public.settings set value = '"12:30"' where key = 'daily_update_reminder' and value = '"18:00"';
-- Not when somebody moved the reminder so late that it would no longer be before the cut-off.
update public.settings set value = '"18:30"' where key = 'daily_update_cutoff' and value = '"19:00"'
  and not exists (select 1 from public.settings r where r.key = 'daily_update_reminder' and r.value #>> '{}' > '18:15');
update public.settings set value = '"10:30"' where key = 'client_daily_report_time' and value = '"07:30"';
-- The choice "one day" for the reply-by of a remark.
update public.settings set value = replace(value::text, '"9_working_hours"', '"10_working_hours"')::jsonb
where key = 'remark_default_reply_by' and value::text like '%"9\_working\_hours"%';
-- What a setting is for, as spec/spec.py says it now.
update public.settings s set description = v.new
from (values ('daily_update_cutoff', 'Daily update cut-off (Q-11)', 'Latest time for the daily update (Q-11)'),
             ('daily_update_reminder', 'Reminder time', 'Reminder of the daily update (Q-11)'),
             ('client_daily_report_time', 'Client daily report time, AM or PM to confirm (Q-10)', 'Client daily report time, in the morning, about the day before (Q-10)'),
             ('defect_sla_hours', 'Time to fix a defect in working hours, by severity; a day is 9 (P4-T08 default, not confirmed)', 'Time to fix a defect in working hours, by severity; a day is 10 (P4-T08 default, not confirmed)'),
             ('hr_request_sla_working_hours', 'HR request response time in working hours, 18 = 2 working days (placeholder, Q-09)', 'HR request response time in working hours, 20 = 2 working days (placeholder, Q-09)'),
             ('leave_request_sla_working_hours', 'Time to decide a leave request in working hours, 18 = 2 working days (KPI HR-03; default, Q-09)', 'Time to decide a leave request in working hours, 20 = 2 working days (KPI HR-03; default, Q-09)')) v(key, old, new)
where s.key = v.key and s.description = v.old;
update public.alert_rules set schedule = '12:30 reminder, 18:30 mark' where code = 'daily_update_missing' and schedule = '18:00 reminder, 19:00 mark';

-- =====================================================================================================
-- 2. The same values where a setting is missing or malformed
-- =====================================================================================================
do $$
begin
  perform pg_temp.patch_answers('work.daily_update_due(date)', '''19:00''', '''18:30''', 2);
  perform pg_temp.patch_answers('work.daily_update_reminder_at(date)', '''18:00''', '''12:30''', 2);
  perform pg_temp.patch_answers('private.client_reports_tick(timestamptz)', '''07:30''', '''10:30''');
  perform pg_temp.patch_answers('private.monthly_reports_tick(timestamptz)', '''18:30''', '''19:30''');
  perform pg_temp.patch_answers('private.client_issue_sla_hours(public.severity)', 'when ''medium'' then 9 else 18 end', 'when ''medium'' then 10 else 20 end');
  perform pg_temp.patch_answers('private.defect_sla_hours(public.severity)', 'when ''critical'' then 9 when ''high'' then 18 when ''medium'' then 45 else 90 end',
    'when ''critical'' then 10 when ''high'' then 20 when ''medium'' then 50 else 100 end');
  perform pg_temp.patch_answers('private.hr_request_due_at(timestamptz)', '''hr_request_sla_working_hours''), 18)', '''hr_request_sla_working_hours''), 20)');
  perform pg_temp.patch_answers('kpi.hr_03(date,date)', 'l.created_at, 18)', 'l.created_at, 20)');
  perform pg_temp.patch_answers('kpi.registry_commercial_people()', 'the working hours of the setting (18)', 'the working hours of the setting (20)');
  perform pg_temp.patch_answers('private.setting_rule(text)', '"9_working_hours"', '"10_working_hours"');
  perform pg_temp.patch_answers('private.schedule_kiganto_jobs()', E'\n  -- (18:00 IST) and the cut-off (19:00 IST).', E'\n  -- and the cut-off.');
end $$;
comment on function work.daily_update_due(date) is
  'When the daily update for a day is due: settings.daily_update_cutoff (18:30 when unset) on that day, in work.time_zone().';
comment on function work.daily_update_reminder_at(date) is
  'When the daily update reminder for a day goes out: settings.daily_update_reminder (12:30 when unset) on that day, in work.time_zone().';
comment on function private.hr_request_due_at(timestamptz) is
  'P4-T06: when an HR request is due: settings.hr_request_sla_working_hours (20 when unset or not 1 to 900) later, in working hours.';
comment on column public.sows.reporting_cadence is 'e.g. daily 10:30 report, monthly review [filled by: am]';
comment on column public.brand_contacts.receives_daily_report is 'Gets the 10:30 report [filled by: am]';
comment on column public.client_reports.due_at is 'Due (daily: 10:30 IST) [filled by: sys]';
comment on column public.daily_updates.is_late is 'After the cut-off (settings: 18:30) [filled by: sys] [computed]';

-- =====================================================================================================
-- 3. From when a daily update is owed
-- =====================================================================================================
-- The day the panel was opened to people: the first day on which an Employee signed in. Whoever signs in before that loads
-- data (docs/12 parts 9 and 10: the Founder, the Business Head, HR, IT, Finance, Account Managers, Team Leads, Sales);
-- Employees have nothing to load and come on go-live day. That the background jobs were switched on is written nowhere,
-- and they also run between the first deploy and part 10. An account from before first sign-ins were kept counts from the
-- start. Null: not open yet.
create function work.panel_opened_on() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.local_date(min(coalesce(p.first_sign_in_at, '-infinity'))) from public.people p
  where p.role = 'employee' and (p.first_sign_in_at is not null or p.auth_user_id is not null);
$$;
comment on function work.panel_opened_on() is
  'The day the panel was opened to people: the first sign-in of an Employee. Null before that. No daily update or weekly summary is owed for an earlier day.';
revoke all on function work.panel_opened_on() from public, anon;
grant execute on function work.panel_opened_on() to authenticated, service_role;

-- The same name as in 43_first_days; there it counted from the person's own first sign-in. A caller that asks for many days
-- gives the opening day, so it is looked up once for a statement and not for every person and day.
drop function work.in_panel_on(uuid, date);
create function work.in_panel_on(p_person uuid, p_day date, p_opened date default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select p_day >= coalesce(p_opened, work.panel_opened_on())
                          and p_day > work.local_date(p.created_at) and (p.joined_on is null or p_day >= p.joined_on)
                   from public.people p where p.id = p_person), false);
$$;
comment on function work.in_panel_on(uuid, date, date) is
  'True when a person owes what is written in the panel on that day: from the day after HR added them, not before their joining date and not before the opening (p_opened, work.panel_opened_on() when it is not given). Whether they ever signed in does not matter (user, 27 Dec 2026).';
revoke all on function work.in_panel_on(uuid, date, date) from public, anon;
grant execute on function work.in_panel_on(uuid, date, date) to authenticated, service_role;

do $$
begin
  -- ---- Where it is asked: with the opening day ----
  perform pg_temp.patch_answers('alerts.rule_daily_update_missing(timestamptz)', 'work.in_panel_on(p.id, x.day)', 'work.in_panel_on(p.id, x.day, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('public.daily_update_board(date,date,uuid)', 'work.in_panel_on(c.id, c.day)', 'work.in_panel_on(c.id, c.day, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('kpi.delivery_update_facts(date,date)', 'work.in_panel_on(o.id, o.day)', 'work.in_panel_on(o.id, o.day, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('alerts.rule_weekly_summary_missing(timestamptz)', 'work.in_panel_on(d.lead_person_id, x.week - 7)', 'work.in_panel_on(d.lead_person_id, x.week - 7, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('public.weekly_summary_board(int)', 'work.weekly_summary_due(w.week)), w.week - 7)', 'work.weekly_summary_due(w.week)), w.week - 7, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('kpi.summaries_due(date,date)', 'work.in_panel_on(l.id, w.week - 7)', 'work.in_panel_on(l.id, w.week - 7, (select work.panel_opened_on()))');
  perform pg_temp.patch_answers('private.home_facts(text)', 'work.in_panel_on(d.lead_person_id, v_monday - 7)', 'work.in_panel_on(d.lead_person_id, v_monday - 7, (select work.panel_opened_on()))');

  -- The lines of a brand said "missing" for the days before.
  perform pg_temp.patch_answers('public.brand_work_lines(uuid,date,date)', 'or c.d < c.created_on
', 'or c.d < c.created_on
                or not work.in_panel_on(c.pid, c.d, (select work.panel_opened_on()))
');

  -- ---- The reminder goes to everybody who owes an update. Who never signed in has no bell to see it in: they get it by email ----
  perform pg_temp.patch_answers('private.send_update_reminders(timestamptz)', '      and p.auth_user_id is not null
', '      and work.in_panel_on(p.id, v_day, (select work.panel_opened_on()))
');
  perform pg_temp.patch_answers('delivery.plan(public.notifications,text,timestamptz)', 'select p.work_email, p.work_phone into v_person', 'select p.work_email, p.work_phone, p.auth_user_id into v_person');
  perform pg_temp.patch_answers('delivery.plan(public.notifications,text,timestamptz)', '    if v_mode = ''none'' then
      o_detail := ''off'';', '    -- Without an account there is no bell and no push: the reminder of the daily update goes by email.
    if v_mode = ''none'' and p_n.kind = ''daily_update_reminder'' and v_person.auth_user_id is null then
      v_mode := ''now'';
    end if;
    if v_mode = ''none'' then
      o_detail := ''off'';');
end $$;
comment on function private.send_update_reminders(timestamptz) is
  'P1-T15: the daily update reminder (docs/02 F10): once per person per day, between settings.daily_update_reminder and the cut-off, for people who owe today''s update (work.in_panel_on) and have not submitted it; by email to whoever never signed in. Owner only; pg_cron kiganto-daily-update-reminder.';
