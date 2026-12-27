-- QA (independent) probes for P1-T02: working time and identity helpers.
-- Fictional data only (G-13), all inside this rolled-back transaction.
-- Calendar: Tue 2026-12-22, Thu 12-24, Fri 12-25 (holiday), Sat 12-26 (holiday), Sun 12-27, Mon 12-28 (holiday),
-- Tue 12-29, Thu 12-31, Fri 2027-01-01 (holiday), Sat 01-02, Sun 01-03, Mon 01-04, Sat 01-09, Mon 01-11.
begin;
select plan(46);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

insert into public.holidays (day, name) values
  ('2026-12-25', 'QA holiday 1'), ('2026-12-26', 'QA holiday 2'), ('2026-12-28', 'QA holiday 3'), ('2027-01-01', 'QA holiday 4')
on conflict (day) do nothing;
insert into public.people (id, work_email, full_name, role, unit_id, working_days)
select v.id::uuid, v.email, v.name, 'employee', u.id, v.wd::int[]
from (values
  ('b0000000-0000-4000-8000-0000000000a1', 'qa.mwf@kigantoglobal.test',  'QA MWF',  '{1,3,5}'),
  ('b0000000-0000-4000-8000-0000000000a2', 'qa.sun@kigantoglobal.test',  'QA Sun',  '{7}'),
  ('b0000000-0000-4000-8000-0000000000a3', 'qa.none@kigantoglobal.test', 'QA None', '{}'),
  ('b0000000-0000-4000-8000-0000000000a4', 'qa.null@kigantoglobal.test', 'QA Null', null)
) v(id, email, name, wd)
cross join (select id from public.business_units where code = 'agency') u;

-- ---- acceptance example, in IST and in UTC --------------------------------------------------------------
select is(work.add_working_hours('2026-12-22 17:00+05:30', 4), '2026-12-23 12:00+05:30'::timestamptz, 'Tue 17:00 + 4 working h = Wed 12:00');
select is(work.add_working_hours('2026-12-22 11:30:00+00', 4), '2026-12-23 06:30:00+00'::timestamptz, 'same instant given in UTC gives the same result');

-- ---- several holidays and a Sunday ----------------------------------------------------------------------
select is(work.add_working_hours('2026-12-24 17:00+05:30', 4), '2026-12-29 12:00+05:30'::timestamptz, 'Thu 12-24 17:00 + 4 h = Tue 12-29 12:00 (3 holidays and a Sunday skipped)');
select is(work.add_working_hours('2026-12-24 17:00+05:30', 20), '2026-12-31 10:00+05:30'::timestamptz, 'Thu 12-24 17:00 + 20 h = Thu 12-31 10:00');
select is(work.add_working_hours('2026-12-31 17:00+05:30', 4), '2027-01-02 12:00+05:30'::timestamptz, 'across the year end: 01-01 holiday skipped, Saturday works');
select is(work.add_working_days('2026-12-24', 5), '2027-01-04'::date, 'Thu 12-24 + 5 working days = Mon 2027-01-04');
select is(work.add_working_days('2026-12-24', 1), '2026-12-29'::date, 'Thu 12-24 + 1 working day = Tue 12-29');
select is(work.is_working_day('2027-01-02'), true, 'Saturday is a working day by default');
select is(work.is_working_day('2027-01-03'), false, 'Sunday is not a working day');

-- ---- custom working_days ------------------------------------------------------------------------------
select is(work.add_working_hours('2027-01-04 17:00+05:30', 4, 'b0000000-0000-4000-8000-0000000000a1'), '2027-01-06 12:00+05:30'::timestamptz, 'Mon/Wed/Fri person: Mon 17:00 + 4 h = Wed 12:00');
select is(work.working_days_between('2027-01-04', '2027-01-11', 'b0000000-0000-4000-8000-0000000000a1'), 3, 'Mon/Wed/Fri person: Mon to next Mon = 3');
select is(work.add_working_hours('2027-01-02 17:00+05:30', 4, 'b0000000-0000-4000-8000-0000000000a2'), '2027-01-03 13:30+05:30'::timestamptz, 'Sunday-only person: Sat 17:00 + 4 h = Sun 13:30');
select is(work.add_working_hours('2027-01-09 17:00+05:30', 4, 'b0000000-0000-4000-8000-0000000000a4'), '2027-01-11 12:00+05:30'::timestamptz, 'null working_days falls back to the company default');
select throws_ok($$ select work.add_working_hours('2027-01-04 17:00+05:30', 4, 'b0000000-0000-4000-8000-0000000000a3') $$, 'P0001', null, 'empty working_days raises instead of looping');
select throws_ok($$ select work.add_working_hours('2027-01-04 17:00+05:30', 4, 'b0000000-0000-4000-8000-0000000000ff') $$, 'P0001', null, 'unknown person raises');

-- ---- UTC inputs around IST midnight ---------------------------------------------------------------------
select is(work.add_working_hours('2026-12-22 18:29:00+00', 1), '2026-12-23 10:30+05:30'::timestamptz, '18:29Z = 23:59 IST Tue: + 1 h = Wed 10:30 IST');
select is(work.add_working_hours('2026-12-22 18:31:00+00', 1), '2026-12-23 10:30+05:30'::timestamptz, '18:31Z = 00:01 IST Wed: + 1 h = Wed 10:30 IST');
select is(work.add_working_hours('2027-01-09 18:31:00+00', 1), '2027-01-11 10:30+05:30'::timestamptz, 'Saturday 18:31Z is Sunday in IST: Mon 10:30');
select is(work.add_working_hours('2026-12-31 23:00:00+00', 1), '2027-01-02 10:30+05:30'::timestamptz, 'Thursday 23:00Z is the 01-01 holiday in IST: Sat 10:30');
select is(work.local_date('2026-12-22 18:31:00+00'), '2026-12-23'::date, 'local_date uses IST, not UTC');

-- ---- before opening and after closing -------------------------------------------------------------------
select is(work.add_working_hours('2027-01-04 00:00+05:30', 9), '2027-01-04 18:30+05:30'::timestamptz, 'midnight + 9 h = 18:30 the same day');
select is(work.add_working_hours('2027-01-04 09:29+05:30', 0.5), '2027-01-04 10:00+05:30'::timestamptz, '09:29 + 0.5 h = 10:00');
select is(work.add_working_hours('2027-01-04 18:30+05:30', 1), '2027-01-05 10:30+05:30'::timestamptz, '18:30 + 1 h = next day 10:30');
select is(work.add_working_hours('2027-01-04 18:00+05:30', 0.75), '2027-01-05 09:45+05:30'::timestamptz, '18:00 + 0.75 h = next day 09:45');

-- ---- negative, zero, odd and null input ---------------------------------------------------------------
select throws_ok($$ select work.add_working_hours('2027-01-04 17:00+05:30', -0.0001) $$, 'P0001', null, 'a tiny negative hours value raises');
select throws_ok($$ select work.add_working_hours('2027-01-04 17:00+05:30', 'NaN'::numeric) $$, null, null, 'NaN hours raises');
select is(work.add_working_hours('2027-01-04 17:00+05:30', 0), '2027-01-04 17:00+05:30'::timestamptz, '0 h returns the start');
select is(work.add_working_hours(null, 4), null, 'null start: null');
select is(work.add_working_hours('2027-01-04 17:00+05:30', null), null, 'null hours: null');
select is(work.add_working_days('2027-01-04', null), null, 'null days: null');
select is(work.working_days_between(null, '2027-01-04'), null, 'working_days_between with a null bound: null');
select is(work.working_hours_between('2027-01-04 17:00+05:30', null), null, 'working_hours_between with a null bound: null');

-- ---- working_days_between across a year boundary -------------------------------------------------------
select is(work.working_days_between('2026-12-24', '2027-01-04'), 5, 'Thu 12-24 to Mon 01-04 = 5 (29, 30, 31, 01-02, 01-04)');
select is(work.working_days_between('2027-01-04', '2026-12-24'), -5, 'reversed: -5');
select is(work.working_days_between('2026-12-01', '2027-01-31'),
  (select count(*)::int from generate_series('2026-12-02'::date, '2027-01-31'::date, '1 day') g(d)
    where extract(isodow from g.d) <> 7 and g.d::date not in (select day from public.holidays)),
  'two months across the year end equal a day-by-day count');

-- ---- identity: is_top only for the Founder and the Business Head; exited gives null and false ------------
update public.people set auth_user_id = id where id::text like 'a0000000-0000-4000-8000-0000000000%';
create temp table qa_who (role text, is_top boolean, my_role text, cpid uuid, self_line boolean);
do $$
declare c record;
begin
  for c in select id, role from public.people where id::text like 'a0000000-0000-4000-8000-0000000000%' loop
    perform set_config('request.jwt.claims', json_build_object('sub', c.id, 'role', 'authenticated')::text, true);
    insert into qa_who values (c.role::text, public.is_top(), public.my_role()::text, public.current_person_id(), public.in_line_of(c.id));
  end loop;
end $$;
select is((select array_agg(role order by role) from qa_who where is_top), array['business_head', 'founder'], 'is_top is true for the Founder and the Business Head only');
select is((select count(*)::int from qa_who where my_role = role and cpid is not null and self_line), 14, 'every active seeded person gets their own id, role and self line');
create temp table qa_who_exited (role text, is_top boolean, my_role text, cpid uuid, self_line boolean);
update public.people set employment_status = 'exited' where id::text like 'a0000000-0000-4000-8000-0000000000%';
do $$
declare c record;
begin
  for c in select id, role from public.people where id::text like 'a0000000-0000-4000-8000-0000000000%' loop
    perform set_config('request.jwt.claims', json_build_object('sub', c.id, 'role', 'authenticated')::text, true);
    insert into qa_who_exited values (c.role::text, public.is_top(), public.my_role()::text, public.current_person_id(), public.in_line_of(c.id));
  end loop;
end $$;
select is((select count(*)::int from qa_who_exited where cpid is null and my_role is null and is_top = false and self_line = false), 14,
  'every exited person: current_person_id and my_role null, is_top and in_line_of false');
update public.people set employment_status = 'active' where id::text like 'a0000000-0000-4000-8000-0000000000%';

-- ---- in_line_of: the seeded tree against an independent ancestor walk; a fresh 8-person chain ------------
create temp table qa_line (caller uuid, target uuid, expected boolean, actual boolean);
do $$
declare c record; x record;
begin
  for c in select id from public.people where id::text like 'a0000000-0000-4000-8000-0000000000%' loop
    perform set_config('request.jwt.claims', json_build_object('sub', c.id, 'role', 'authenticated')::text, true);
    for x in select id from public.people where id::text like 'a0000000-0000-4000-8000-0000000000%' loop
      insert into qa_line values (c.id, x.id,
        c.id = x.id or exists (
          with recursive up(id) as (select manager_id from public.people where id = x.id
                                    union select p.manager_id from public.people p join up on p.id = up.id)
          select 1 from up where up.id = c.id),
        public.in_line_of(x.id));
    end loop;
  end loop;
end $$;
select is((select count(*)::int from qa_line where expected is distinct from actual), 0, 'in_line_of matches the ancestor walk for all 196 seeded pairs');
select is((select count(*)::int from qa_line where actual), 46, 'the seeded tree has 46 in-line pairs (14 self + 32 above)');

insert into public.people (id, work_email, full_name, role, unit_id, manager_id, auth_user_id)
select ('b0000000-0000-4000-8000-0000000000c' || g)::uuid, 'qa.chain' || g || '@kigantoglobal.test', 'QA Chain ' || g, 'employee', u.id,
       case when g = 1 then null else ('b0000000-0000-4000-8000-0000000000c' || (g - 1))::uuid end,
       ('b0000000-0000-4000-8000-0000000000c' || g)::uuid
from generate_series(1, 8) g cross join (select id from public.business_units where code = 'agency') u order by g;
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select is(public.in_line_of('b0000000-0000-4000-8000-0000000000c7'), true, 'chain: top is in line 6 levels down');
select is(public.in_line_of('b0000000-0000-4000-8000-0000000000c8'), false, 'chain: top is not in line 7 levels down');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000c8", "role": "authenticated"}', true);
select is(public.in_line_of('b0000000-0000-4000-8000-0000000000c1'), false, 'chain: the bottom is not in line of the top');

-- ---- grants: anon executes none of the helpers; authenticated executes all of them -------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'work' or (n.nspname = 'public' and p.proname in ('current_person_id', 'my_role', 'is_top', 'in_line_of')))
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))), 0,
  'anon and PUBLIC execute no helper');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'work' or (n.nspname = 'public' and p.proname in ('current_person_id', 'my_role', 'is_top', 'in_line_of')))
             and not has_function_privilege('authenticated', p.oid, 'execute')), 0,
  'authenticated executes every helper');
select ok(not has_schema_privilege('anon', 'work', 'usage') and not has_schema_privilege('anon', 'work', 'create')
          and not has_schema_privilege('authenticated', 'work', 'create') and not has_schema_privilege('authenticated', 'public', 'create'),
  'no API role can create objects in work or public (no search_path hijack)');

select * from finish();
rollback;
