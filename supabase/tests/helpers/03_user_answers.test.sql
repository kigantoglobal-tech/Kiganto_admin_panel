-- The user's answers of 27 December 2026 (QUESTIONS.md Q-10 to Q-13; 20261227070000_44_user_answers.sql): the values a new
-- database starts with, and that a setting nobody can read falls back to the same ones. Who owes a daily update from when:
-- imports/golive.test.sql.
begin;
select plan(13);

select is((select jsonb_object_agg(s.key, s.value) from public.settings s where s.key in ('working_hours', 'daily_update_reminder', 'daily_update_cutoff', 'client_daily_report_time')),
  '{"working_hours": {"start": "09:30", "end": "19:30"}, "daily_update_reminder": "12:30", "daily_update_cutoff": "18:30", "client_daily_report_time": "10:30"}'::jsonb,
  'office hours 09:30 to 19:30; one update a day, reminder 12:30, at the latest 18:30; the client''s report at 10:30');
select is(work.day_hours(), 10::numeric, 'a working day has 10 hours');
select is(work.default_working_days(), '{1,2,3,4,5,6}'::int[], 'Monday to Saturday');
select is((select string_agg(role::text, ' ' order by role) from public.role_profiles where not daily_update_required), 'founder business_head portal_admin', 'the Founder and the Business Head write no updates');

-- What is written in working hours and means days.
select is((select jsonb_object_agg(k, (s.value ->> k)::numeric / work.day_hours()) from public.settings s, unnest('{medium,low}'::text[]) k where s.key = 'client_issue_sla_hours'),
  '{"medium": 1, "low": 2}'::jsonb, 'a client issue: medium one day, low two');
select is((select jsonb_object_agg(k, (s.value ->> k)::numeric / work.day_hours()) from public.settings s, unnest('{critical,high,medium,low}'::text[]) k where s.key = 'defect_sla_hours'),
  '{"critical": 1, "high": 2, "medium": 5, "low": 10}'::jsonb, 'a defect: 1, 2, 5 and 10 days');
select is(array(select (s.value #>> '{}')::numeric / work.day_hours() from public.settings s where s.key in ('hr_request_sla_working_hours', 'leave_request_sla_working_hours')), '{2,2}'::numeric[], 'an HR request and a leave request: two days');
select is((select f -> 'rule' -> 'options' from jsonb_array_elements(private.setting_rule('remark_default_reply_by') -> 'fields') f where f ->> 'name' = 'escalation'),
  '["1_working_hours", "2_working_hours", "4_working_hours", "10_working_hours"]'::jsonb, 'the reply-by of a remark: the longest choice in hours is one day');

-- A setting that cannot be read: the same values. Friday 5 March 2027.
create temp table seeded on commit drop as
  select work.daily_update_due('2027-03-05') as due, work.daily_update_reminder_at('2027-03-05') as remind, private.hr_request_due_at('2027-03-05 11:00+05:30') as hr,
         array(select private.client_issue_sla_hours(v) from unnest(enum_range(null::public.severity)) v) as issue, array(select private.defect_sla_hours(v) from unnest(enum_range(null::public.severity)) v) as defect;
select is((select array[due, remind, hr] from seeded), array['2027-03-05 18:30+05:30', '2027-03-05 12:30+05:30', '2027-03-08 11:00+05:30']::timestamptz[], 'as seeded: 18:30, 12:30, and two working days for HR');
update public.settings set value = '"?"' where key in ('daily_update_cutoff', 'daily_update_reminder', 'client_issue_sla_hours', 'defect_sla_hours', 'hr_request_sla_working_hours', 'client_daily_report_time');
select is((select array[work.daily_update_due('2027-03-05'), work.daily_update_reminder_at('2027-03-05'), private.hr_request_due_at('2027-03-05 11:00+05:30')]), (select array[due, remind, hr] from seeded), 'unreadable: the same times');
select is(array(select private.client_issue_sla_hours(v) from unnest(enum_range(null::public.severity)) v) || array(select private.defect_sla_hours(v) from unnest(enum_range(null::public.severity)) v), (select issue || defect from seeded), 'and the same hours');

-- The monthly report is due on the 5th when the office closes.
update public.brands set client_since = '2020-01-01' where kind = 'client';
select isnt(private.monthly_reports_tick('2027-03-02 06:11+05:30'), null, 'the monthly drafts');
select is(array(select distinct r.due_at from public.client_reports r where r.kind = 'monthly' and r.period_start = '2027-02-01'), array['2027-03-05 19:30+05:30']::timestamptz[], 'are due on the 5th at 19:30');

select * from finish();
rollback;
