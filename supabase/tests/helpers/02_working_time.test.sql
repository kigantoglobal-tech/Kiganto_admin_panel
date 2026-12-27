-- P1-T02: working days and working hours (schema work). Settings as seeded by reference.sql:
-- working_hours 09:30 to 18:30, timezone Asia/Kolkata; people.working_days default Mon to Sat.
-- Calendar used (2027): Fri 01-01, Sat 01-02, Sun 01-03, Mon 01-04, Tue 01-05, Wed 01-06, Fri 01-08,
-- Mon 01-11. A fictional holiday is added on Thu 2027-01-07 for the holiday cases.
-- Times are written with their offset (+05:30 = IST), compared as timestamptz.
begin;
select plan(39);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

insert into public.holidays (day, name) values ('2027-01-07', 'Test holiday') on conflict (day) do nothing;
-- A Mon to Fri person (fictional), for per-person working days.
insert into public.people (id, work_email, full_name, role, unit_id, working_days)
select 'a0000000-0000-4000-8000-0000000000d1', 'monfri.test@kigantoglobal.test', 'Monfri Test', 'employee', u.id, '{1,2,3,4,5}'
from public.business_units u where u.code = 'agency';
-- A person inserted without working_days gets the column default.
insert into public.people (id, work_email, full_name, role, unit_id)
select 'a0000000-0000-4000-8000-0000000000d2', 'default.test@kigantoglobal.test', 'Default Test', 'employee', u.id
from public.business_units u where u.code = 'agency';

-- ---- shape --------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'work'::regnamespace
     and p.proname <> 'default_working_days'
     and not (p.prosecdef and p.provolatile = 's' and 'search_path=public, pg_temp' = any (p.proconfig))),
  0, 'every work.* function reading tables is security definer, stable, search_path = public, pg_temp');
select ok(has_function_privilege('authenticated', 'work.add_working_hours(timestamptz, numeric, uuid)', 'execute'),
  'authenticated may call work.add_working_hours');
select ok(not has_function_privilege('anon', 'work.add_working_hours(timestamptz, numeric, uuid)', 'execute'),
  'anon may not call work.add_working_hours');
select is(work.default_working_days(),
  (select p.working_days from public.people p where p.id = 'a0000000-0000-4000-8000-0000000000d2'),
  'company default working days equal the people.working_days column default');
select is(work.day_hours(), 9::numeric, 'a working day is 9 hours (09:30 to 18:30)');

-- ---- working days ----------------------------------------------------------------------------------------
select is(work.is_working_day('2027-01-03'), false, 'Sunday is not a working day');
select is(work.is_working_day('2027-01-04'), true, 'Monday is a working day');
select is(work.is_working_day('2027-01-02'), true, 'Saturday is a working day by default (Mon to Sat)');
select is(work.is_working_day('2027-01-02', 'a0000000-0000-4000-8000-0000000000d1'), false, 'Saturday is not a working day for a Mon to Fri person');
select is(work.is_working_day('2027-01-07'), false, 'a holiday is not a working day');
select is(work.is_working_day('2027-01-07', 'a0000000-0000-4000-8000-0000000000d1'), false, 'a holiday is not a working day for anyone');
select is(work.is_working_day(null), null, 'null day gives null');

select is(work.add_working_days('2027-01-02', 1), '2027-01-04'::date, 'Saturday + 1 working day = Monday (Sunday skipped)');
select is(work.add_working_days('2027-01-06', 1), '2027-01-08'::date, 'Wednesday + 1 = Friday (Thursday holiday skipped)');
select is(work.add_working_days('2027-01-08', 1, 'a0000000-0000-4000-8000-0000000000d1'), '2027-01-11'::date, 'Friday + 1 = Monday for a Mon to Fri person');
select is(work.add_working_days('2027-01-04', 0), '2027-01-04'::date, '+ 0 working days is the same day');
select throws_ok($$ select work.add_working_days('2027-01-04', -1) $$, 'P0001', null, 'negative working days raise');

select is(work.working_days_between('2027-01-01', '2027-01-04'), 2, 'Fri to Mon = 2 (Sat, Mon; Sunday skipped)');
select is(work.working_days_between('2027-01-01', '2027-01-04', 'a0000000-0000-4000-8000-0000000000d1'), 1, 'Fri to Mon = 1 for a Mon to Fri person');
select is(work.working_days_between('2027-01-06', '2027-01-08'), 1, 'Wed to Fri = 1 (Thursday holiday skipped)');
select is(work.working_days_between('2027-01-04', '2027-01-01'), -2, 'reversed range is negative');
select is(work.working_days_between('2027-01-04', '2027-01-04'), 0, 'same day = 0');

select is(work.working_day_end('2027-01-04'), '2027-01-04 18:30+05:30'::timestamptz, 'end of the working day is 18:30 IST');

-- ---- working hours -------------------------------------------------------------------------------------
-- Acceptance example (BUILD_PLAN P1-T02): with the Q-12 default hours 09:30 to 18:30,
-- 17:00 + 4 working h = next day 12:00 (1.5 h on Monday, 2.5 h from 09:30 on Tuesday).
select is(work.add_working_hours('2027-01-04 17:00+05:30', 4), '2027-01-05 12:00+05:30'::timestamptz,
  'Mon 17:00 + 4 working h = Tue 12:00 (acceptance example)');
select is(work.add_working_hours('2027-01-02 17:00+05:30', 4), '2027-01-04 12:00+05:30'::timestamptz,
  'Sat 17:00 + 4 working h = Mon 12:00 (Sunday skipped)');
select is(work.add_working_hours('2027-01-06 17:00+05:30', 4), '2027-01-08 12:00+05:30'::timestamptz,
  'Wed 17:00 + 4 working h = Fri 12:00 (Thursday holiday skipped)');
select is(work.add_working_hours('2027-01-08 17:00+05:30', 4, 'a0000000-0000-4000-8000-0000000000d1'), '2027-01-11 12:00+05:30'::timestamptz,
  'Fri 17:00 + 4 working h = Mon 12:00 for a Mon to Fri person (Saturday skipped)');
select is(work.add_working_hours('2027-01-03 11:00+05:30', 2), '2027-01-04 11:30+05:30'::timestamptz,
  'a start on Sunday counts from Monday 09:30');
select is(work.add_working_hours('2027-01-04 08:00+05:30', 1), '2027-01-04 10:30+05:30'::timestamptz,
  'a start before opening counts from 09:30');
select is(work.add_working_hours('2027-01-04 20:00+05:30', 1), '2027-01-05 10:30+05:30'::timestamptz,
  'a start after closing counts from the next morning');
select is(work.add_working_hours('2027-01-04 17:00+05:30', 1.5), '2027-01-04 18:30+05:30'::timestamptz,
  'ending exactly at closing stays on the same day');
select is(work.add_working_hours('2027-01-04 11:00+05:30', 2 * work.day_hours()), '2027-01-06 11:00+05:30'::timestamptz,
  '2 working days from Mon 11:00 = Wed 11:00');
select is(work.add_working_hours('2027-01-04 17:00+05:30', 0), '2027-01-04 17:00+05:30'::timestamptz, '+ 0 h is unchanged');
select is(work.add_working_hours(null, 4), null, 'null start gives null');
select throws_ok($$ select work.add_working_hours(now(), -1) $$, 'P0001', null, 'negative hours raise');

select is(work.working_hours_between('2027-01-04 17:00+05:30', '2027-01-05 12:00+05:30'), 4::numeric, 'Mon 17:00 to Tue 12:00 = 4 working h');
select is(work.working_hours_between('2027-01-02 17:00+05:30', '2027-01-04 12:00+05:30'), 4::numeric, 'Sat 17:00 to Mon 12:00 = 4 working h (Sunday skipped)');
select is(work.working_hours_between('2027-01-05 12:00+05:30', '2027-01-04 17:00+05:30'), -4::numeric, 'reversed range is negative');

-- ---- the settings drive the result -----------------------------------------------------------------------
update public.settings set value = '{"start": "10:00", "end": "18:30"}' where key = 'working_hours';
select is(work.add_working_hours('2027-01-04 17:00+05:30', 4), '2027-01-05 12:30+05:30'::timestamptz,
  'with office hours 10:00 to 18:30, Mon 17:00 + 4 working h = Tue 12:30');

select * from finish();
rollback;
