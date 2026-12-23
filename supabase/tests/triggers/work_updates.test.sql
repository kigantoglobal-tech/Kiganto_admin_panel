-- P1-T15: daily updates and weekly summaries (database part), migration 20261223175000_07_updates.sql.
--   shape    the triggers fire last among the BEFORE ROW triggers (after 05c's guard when merged); who
--            may execute the helpers, the boards and the trigger functions;
--   D        daily_updates: submitted_at is the database's (first submission), is_late is derived from it
--            and work.daily_update_due (a past working day submitted now is late), a submitted update keeps
--            both, its day never moves, its author never changes, no future day (IST); owner code keeps
--            explicit values; service_role writes get is_late derived;
--   HR       status only: no content on the table, no row in daily_updates_public, rows in
--            daily_update_status and the board; never the remarks on an update;
--   board    daily_update_board: submitted, late, missing, leave, off (holiday name), not_due, per
--            person per working day (work.is_working_day), scoped to the line, HR everyone; at most 31 days;
--   remarks  a remark on an update is its own record ('daily_update'): label, owner the author; read by
--            the author, their line and top, not HR, Talent or Finance; the same for a weekly summary;
--   W        department_summaries: a Monday, not a future week, submitted_at and submitted_by written by
--            the database, is_late against work.weekly_summary_due, the week frozen once submitted;
--   wboard   weekly_summary_board: per department per week, scoped as can_see_department_summary.
-- Fixtures are fictional, inserted in this rolled-back transaction. Dates are relative to today (IST),
-- so the file passes on any day: "d1" is the last working day before today for the Employee.
begin;
select plan(68);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- Records exist from 20 days ago, so past days are due (the board's not_due before created_at).
update public.people set created_at = now() - interval '20 days'
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.today() returns date language sql as $$ select work.local_date(now()) $$;
-- The n-th last working day of the Employee before today (n = 1: the last one).
create function pg_temp.wd(n int) returns date language sql as $$
  select d::date from generate_series(pg_temp.today() - 40, pg_temp.today() - 1, interval '1 day') d
  where work.is_working_day(d::date, pg_temp.p(10)) order by d desc offset n - 1 limit 1 $$;
create function pg_temp.monday() returns date language sql as $$
  select pg_temp.today() - (extract(isodow from pg_temp.today())::int - 1) $$;

-- Runs q as person p (role authenticated); returns the row count or the SQLSTATE.
create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The message of a refused statement, or 'ok'.
create function pg_temp.msg_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then
    res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One text value of a query run as p (or the SQLSTATE).
create function pg_temp.val_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := 'ERR ' || sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
grant execute on function pg_temp.p(int), pg_temp.dept(text), pg_temp.today(), pg_temp.wd(int), pg_temp.monday()
  to authenticated, service_role;

-- =====================================================================================================
-- shape
-- =====================================================================================================
select is(
  (select string_agg(t.tgname, ',' order by t.tgname) from pg_trigger t
   where t.tgrelid = 'public.daily_updates'::regclass and not t.tgisinternal
     and (t.tgtype & 2) = 2),   -- BEFORE
  (select string_agg(x, ',' order by x) from unnest(array['_stamp_actor', 'work_daily_updates_flow']
     || case when exists (select 1 from pg_trigger where tgrelid = 'public.daily_updates'::regclass and tgname = 'guard_daily_updates')
             then array['guard_daily_updates'] else '{}'::text[] end) x),
  'daily_updates BEFORE triggers: _stamp_actor, (05c guard_daily_updates,) work_daily_updates_flow');
select is(
  (select max(t.tgname) from pg_trigger t
   where t.tgrelid = 'public.daily_updates'::regclass and not t.tgisinternal and (t.tgtype & 2) = 2),
  'work_daily_updates_flow', 'daily_updates: work_daily_updates_flow fires last (after 05c''s guard)');
select is(
  (select max(t.tgname) from pg_trigger t
   where t.tgrelid = 'public.department_summaries'::regclass and not t.tgisinternal and (t.tgtype & 2) = 2),
  'work_department_summaries_flow', 'department_summaries: work_department_summaries_flow fires last');
select is_empty(
  $$ select f from unnest(array['private.work_daily_updates_flow()', 'private.work_department_summaries_flow()']) f
     where has_function_privilege('anon', f::regprocedure, 'EXECUTE')
        or has_function_privilege('authenticated', f::regprocedure, 'EXECUTE') $$,
  'the trigger functions are executable by nobody signed in');
select is_empty(
  $$ select f from unnest(array['work.daily_update_due(date)', 'work.weekly_summary_due(date)',
                                'public.daily_update_board(date, date, uuid)', 'public.weekly_summary_board(int)']) f
     where has_function_privilege('anon', f::regprocedure, 'EXECUTE')
        or not has_function_privilege('authenticated', f::regprocedure, 'EXECUTE') $$,
  'helpers and boards: authenticated executes them, anon does not');
select is(
  (select string_agg(p.proname || ':' || p.prosecdef::text || ':' || p.provolatile::text, ',' order by p.proname) from pg_proc p
   where p.oid in ('work.daily_update_due(date)'::regprocedure, 'work.weekly_summary_due(date)'::regprocedure,
                   'public.daily_update_board(date, date, uuid)'::regprocedure, 'public.weekly_summary_board(int)'::regprocedure)),
  'daily_update_board:false:s,daily_update_due:true:s,weekly_summary_board:false:s,weekly_summary_due:true:s',
  'due helpers are definer and stable; the boards are security invoker (RLS decides) and stable');
select ok(threads.record_types() @> '{daily_update,department_summary}'::text[],
  'remarks can live on a daily update and on a weekly summary');
select is(work.daily_update_due('2027-03-03'), '2027-03-03 13:30+00'::timestamptz,
  'work.daily_update_due: 19:00 IST on the day (settings.daily_update_cutoff)');
select is(work.weekly_summary_due('2027-03-01'), '2027-03-01 05:30+00'::timestamptz,
  'work.weekly_summary_due: Monday 11:00 IST (settings.weekly_summary_due)');

-- =====================================================================================================
-- D. daily_updates as the Employee (Jai, p10)
-- =====================================================================================================
-- Today, submitted: the time is the database's, the client's is ignored; late only after the cut-off.
select is(pg_temp.run_as(pg_temp.p(10), format($q$ insert into public.daily_updates
    (person_id, work_date, completed, no_blocker, submitted_at, is_late)
    values (%L, %L, 'Posted two reels', true, '2000-01-01', false) $q$, pg_temp.p(10), pg_temp.today())), '1',
  'the Employee submits today''s update');
select is((select (submitted_at = now()) || ' ' || (is_late = (now() > work.daily_update_due(work_date)))
           from public.daily_updates where person_id = pg_temp.p(10) and work_date = pg_temp.today()),
  'true true', 'today: submitted_at is now() (not the 2000-01-01 sent), is_late as the cut-off says (not the false sent)');

-- A draft for d1, then submitted: late (d1's cut-off has passed).
select is(pg_temp.run_as(pg_temp.p(10), format($q$ insert into public.daily_updates (person_id, work_date, completed)
    values (%L, %L, 'Draft') $q$, pg_temp.p(10), pg_temp.wd(1))), '1', 'a draft for the last working day');
select is((select coalesce(submitted_at::text, 'null') || ' ' || coalesce(is_late::text, 'null') from public.daily_updates
           where person_id = pg_temp.p(10) and work_date = pg_temp.wd(1)), 'null null', 'a draft: not submitted, not late');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set completed = 'Calendar for March',
    submitted_at = now() - interval '5 days', is_late = false where person_id = %L and work_date = %L $q$,
    pg_temp.p(10), pg_temp.wd(1))), '1', 'the Employee submits the update for a past working day');
select is((select (submitted_at = now()) || ' ' || is_late from public.daily_updates
           where person_id = pg_temp.p(10) and work_date = pg_temp.wd(1)),
  'true true', 'a past working day submitted now: marked late by the database (a backdated time and is_late false are ignored)');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set submitted_at = null, is_late = false
    where person_id = %L and work_date = %L $q$, pg_temp.p(10), pg_temp.wd(1))), '1', 'unsubmit attempt runs');
select is((select (submitted_at = now()) || ' ' || is_late from public.daily_updates
           where person_id = pg_temp.p(10) and work_date = pg_temp.wd(1)),
  'true true', 'a submitted update stays submitted and late');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set blocker = 'Waiting for the brand''s logo',
    no_blocker = false where person_id = %L and work_date = %L $q$, pg_temp.p(10), pg_temp.wd(1))), '1',
  'the author still edits the content of a submitted update');
select is(pg_temp.msg_as(pg_temp.p(10), format($q$ update public.daily_updates set work_date = %L
    where person_id = %L and work_date = %L $q$, pg_temp.wd(2), pg_temp.p(10), pg_temp.wd(1))),
  'The day of a submitted daily update does not change (docs/02 F10)',
  'L-4: a submitted update cannot be moved onto a missed day');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set work_date = %L
    where person_id = %L and work_date = %L $q$, pg_temp.wd(2), pg_temp.p(10), pg_temp.wd(1))), '42501',
  'L-4: the refusal is 42501');
select is(pg_temp.msg_as(pg_temp.p(10), format($q$ insert into public.daily_updates (person_id, work_date, completed, submitted_at)
    values (%L, %L, 'Ahead', now()) $q$, pg_temp.p(10), pg_temp.today() + 1)),
  'A daily update is for today or an earlier day (docs/02 F10)', 'L-4: no update for tomorrow (IST)');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ insert into public.daily_updates (person_id, work_date)
    values (%L, %L) $q$, pg_temp.p(10), pg_temp.today() + 5)), '22023', 'L-4: the refusal is 22023');
-- A draft cannot be moved to a future day either; a draft's day may still move to an earlier day.
select is(pg_temp.run_as(pg_temp.p(10), format($q$ insert into public.daily_updates (person_id, work_date) values (%L, %L) $q$,
    pg_temp.p(10), pg_temp.wd(3))), '1', 'a draft for an earlier day');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set work_date = %L
    where person_id = %L and work_date = %L $q$, pg_temp.today() + 2, pg_temp.p(10), pg_temp.wd(3))), '22023',
  'a draft does not move to a future day');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ update public.daily_updates set work_date = %L
    where person_id = %L and work_date = %L $q$, pg_temp.wd(4), pg_temp.p(10), pg_temp.wd(3))), '1',
  'a draft (not submitted) may still move to another past day');
-- Someone else's update: RLS (the author writes).
select is(pg_temp.run_as(pg_temp.p(9), format($q$ insert into public.daily_updates (person_id, work_date)
    values (%L, %L) $q$, pg_temp.p(10), pg_temp.wd(5))), '42501', 'the Team Lead cannot write the Employee''s update');

-- Owner code (seeds, jobs, tests) keeps explicit values; service_role writes get is_late derived.
insert into public.daily_updates (person_id, work_date, completed, submitted_at, is_late)
values (pg_temp.p(9), pg_temp.wd(1), 'Owner row', now(), false);
select is((select is_late from public.daily_updates where person_id = pg_temp.p(9) and work_date = pg_temp.wd(1)), false,
  'owner code: the explicit is_late is kept');
set local role service_role;
insert into public.daily_updates (person_id, work_date, completed, submitted_at, is_late)
values (pg_temp.p(9), pg_temp.wd(2), 'Sheet row', now(), false);
reset role;
select is((select is_late from public.daily_updates where person_id = pg_temp.p(9) and work_date = pg_temp.wd(2)), true,
  'service_role (sheet sync): is_late derived from submitted_at');

-- =====================================================================================================
-- HR: status only (docs/04 §6)
-- =====================================================================================================
select is(pg_temp.run_as(pg_temp.p(11), 'select completed from public.daily_updates'), '42501',
  'HR: the content columns are not selectable on the table');
select is(pg_temp.val_as(pg_temp.p(11), format($q$ select count(*)::text from public.daily_updates_public
    where person_id = %L and completed is not null $q$, pg_temp.p(10))), '0', 'HR: no content through daily_updates_public');
select is(pg_temp.val_as(pg_temp.p(11), format($q$ select count(*)::text || ' ' || bool_or(is_late)::text
    from public.daily_update_status where person_id = %L $q$, pg_temp.p(10))), '3 true',
  'HR: daily_update_status shows the Employee''s rows, submitted_at and is_late');
select is(pg_temp.val_as(pg_temp.p(9), format($q$ select completed from public.daily_updates_public
    where person_id = %L and work_date = %L $q$, pg_temp.p(10), pg_temp.wd(1))), 'Calendar for March',
  'the Team Lead (the Employee''s line) reads the content');

-- =====================================================================================================
-- board
-- =====================================================================================================
-- d2: missing (a working day, nothing submitted). d4 has a draft only: missing. A holiday on d6, approved
-- leave on d5 (as owner code).
-- The holiday's day is kept first: once it is a holiday, wd(6) names the working day before it.
create temp table fx_holiday as select pg_temp.wd(6) as day;
insert into public.holidays (day, name) values ((select day from fx_holiday), 'Fixture holiday')
on conflict (day) do update set name = excluded.name;
insert into public.leave_requests (person_id, from_date, to_date, kind, status)
values (pg_temp.p(10), pg_temp.wd(5), pg_temp.wd(5), 'casual', 'approved');

create temp table b_tl on commit drop as select * from public.daily_update_board(pg_temp.wd(7), pg_temp.today()) where false;
grant all on b_tl to authenticated;
select pg_temp.run_as(pg_temp.p(9), format('insert into b_tl select * from public.daily_update_board(%L, %L)',
                                         pg_temp.wd(7), pg_temp.today()));
select is((select string_agg(distinct right(person_id::text, 2), ',' order by right(person_id::text, 2)) from b_tl), '09,10',
  'board as the Team Lead: themselves and their report, nobody else');
select is((select status from b_tl where person_id = pg_temp.p(10) and day = pg_temp.wd(1)), 'late', 'board: d1 late');
select is((select status || ' ' || (update_id is not null) from b_tl where person_id = pg_temp.p(10) and day = pg_temp.today()),
  (select case when is_late then 'late' else 'submitted' end from public.daily_updates
   where person_id = pg_temp.p(10) and work_date = pg_temp.today()) || ' true',
  'board: today submitted (or late after the cut-off), with the update''s id');
select is((select status || ' ' || coalesce(update_id::text, 'no id') from b_tl where person_id = pg_temp.p(10) and day = pg_temp.wd(2)),
  'missing no id', 'board: a working day with no update is missing (G-10)');
select is((select status from b_tl where person_id = pg_temp.p(10) and day = pg_temp.wd(4)), 'missing',
  'board: a draft is not a submitted update');
select is((select status from b_tl where person_id = pg_temp.p(10) and day = pg_temp.wd(5)), 'leave', 'board: approved leave');
select is((select status || ' ' || note from b_tl where person_id = pg_temp.p(10) and day = (select day from fx_holiday)), 'off Fixture holiday',
  'board: a holiday is off, with its name (work.is_working_day)');
select ok((select bool_and(status in ('off', 'submitted', 'late')) from b_tl
           where person_id = pg_temp.p(10) and not work.is_working_day(day, pg_temp.p(10)) and day <> (select day from fx_holiday)),
  'board: every other non-working day in the range is off');
select is((select count(*)::int from b_tl where person_id = pg_temp.p(10)), pg_temp.today() - pg_temp.wd(7) + 1,
  'board: one row per day, never after today');
select is((select count(*)::text || ' ' || coalesce(max(day)::text, '-') from public.daily_update_board(pg_temp.today() - 3, pg_temp.today() + 9)),
  '0 -', 'board signed out: nothing');
select is(pg_temp.run_as(pg_temp.p(9), format('select * from public.daily_update_board(%L, %L)',
                                             pg_temp.today() - 40, pg_temp.today())), '22023',
  'board: at most 31 days at a time');
select is(pg_temp.val_as(pg_temp.p(10), format($q$ select string_agg(distinct right(person_id::text, 2), ',')
    from public.daily_update_board(%L, %L) $q$, pg_temp.wd(3), pg_temp.today())), '10',
  'board as the Employee: only themselves');
select is(pg_temp.val_as(pg_temp.p(11), format($q$ select (count(distinct person_id) filter (where person_id in (%L, %L)))::text
    || ' ' || (count(*) filter (where person_id in (%L, %L)))::text
    || ' ' || (select status from public.daily_update_board(%L, %L) where person_id = %L and day = %L)
    from public.daily_update_board(%L, %L) $q$,
    pg_temp.p(9), pg_temp.p(10), pg_temp.p(1), pg_temp.p(2), pg_temp.wd(2), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(1),
    pg_temp.wd(2), pg_temp.wd(1))), '2 0 late',
  'board as HR: everyone who must submit (the Team Lead and the Employee), not the exempt Founder and BH; status only');
select is(pg_temp.val_as(pg_temp.p(13), format($q$ select string_agg(distinct right(person_id::text, 2), ',')
    from public.daily_update_board(%L, %L) $q$, pg_temp.wd(3), pg_temp.today())), '13',
  'board as Finance: only themselves');
select is(pg_temp.val_as(pg_temp.p(9), format($q$ select count(distinct person_id)::text
    from public.daily_update_board(%L, %L, %L) $q$, pg_temp.wd(3), pg_temp.today(), pg_temp.dept('hr'))), '0',
  'board: the department filter narrows within the caller''s reach');

-- =====================================================================================================
-- remarks on an update (G-15, P1-T09 security R2-I1)
-- =====================================================================================================
create temp table du1 on commit drop as
  select id from public.daily_updates where person_id = pg_temp.p(10) and work_date = pg_temp.wd(1);
grant select on du1 to authenticated;
select is(pg_temp.val_as(pg_temp.p(9), $q$ select public.start_thread('daily_update', (select id from du1), 'updates', null,
    'question', 'Which brand was the March calendar for?')::text $q$) ~ '^[0-9a-f-]{36}$', true,
  'the Team Lead starts a remark on the Employee''s update');
select is((select record_label || ' | ' || right(assignee_id::text, 2) || ' | ' || right(department_id::text, 0)
           from public.threads where record_type = 'daily_update' and record_id = (select id from du1)),
  'Jai T. · daily update ' || to_char(pg_temp.wd(1), 'DD Mon') || ' | 10 | ',
  'the remark is the update''s own: labelled with the person and day, owned by the author');
select is((select count(*)::int from public.notifications n join public.threads t on t.id = n.thread_id
           where t.record_type = 'daily_update' and t.record_id = (select id from du1) and n.recipient_id = pg_temp.p(10)), 1,
  'the author is told');
select is(
  (select string_agg(right(x::text, 2) || ':' || pg_temp.val_as(x, format($q$ select count(*)::text from public.threads
      where record_type = 'daily_update' and record_id = %L $q$, (select id from du1))), ' ' order by x)
   from unnest(array[pg_temp.p(1), pg_temp.p(2), pg_temp.p(3), pg_temp.p(9), pg_temp.p(10), pg_temp.p(11), pg_temp.p(12),
                     pg_temp.p(13)]) x),
  '01:1 02:1 03:1 09:1 10:1 11:0 12:0 13:0',
  'the update''s remark: the author, their line (TL, DMH) and top read it; HR, Talent and Finance do not');
select is(pg_temp.run_as(pg_temp.p(11), $q$ select public.start_thread('daily_update', (select id from du1), 'updates', null,
    'note', 'x') $q$), '42501', 'HR cannot start a remark on an update (status only)');

-- =====================================================================================================
-- W. department_summaries as the Team Lead of Social media (Isha, p9)
-- =====================================================================================================
select is(pg_temp.run_as(pg_temp.p(9), format($q$ insert into public.department_summaries
    (department_id, week_start, milestones, submitted_at, submitted_by, is_late)
    values (%L, %L, 'March calendars out', '2000-01-01', null, false) $q$, pg_temp.dept('social_media'), pg_temp.monday())), '1',
  'the Team Lead submits this week''s summary');
select is((select (submitted_at = now()) || ' ' || right(submitted_by::text, 2) || ' '
                  || (is_late = (now() > work.weekly_summary_due(week_start)))
           from public.department_summaries where department_id = pg_temp.dept('social_media') and week_start = pg_temp.monday()),
  'true 09 true', 'weekly: submitted_at now(), submitted_by the Team Lead, is_late against Monday 11:00 (values sent ignored)');
select is(pg_temp.run_as(pg_temp.p(9), format($q$ insert into public.department_summaries (department_id, week_start, milestones)
    values (%L, %L, 'Draft') $q$, pg_temp.dept('social_media'), pg_temp.monday() - 14)), '1', 'a draft for an earlier week');
select is(pg_temp.run_as(pg_temp.p(9), format($q$ update public.department_summaries set submitted_at = now()
    where department_id = %L and week_start = %L $q$, pg_temp.dept('social_media'), pg_temp.monday() - 14)), '1',
  'submitted two weeks later');
select is((select is_late::text || ' ' || right(submitted_by::text, 2) from public.department_summaries
           where department_id = pg_temp.dept('social_media') and week_start = pg_temp.monday() - 14), 'true 09',
  'weekly: an earlier week submitted now is late');
select is(pg_temp.run_as(pg_temp.p(9), format($q$ update public.department_summaries set submitted_at = null, is_late = false
    where department_id = %L and week_start = %L $q$, pg_temp.dept('social_media'), pg_temp.monday() - 14)) || ' '
  || (select is_late::text || ' ' || (submitted_at is not null) from public.department_summaries
      where department_id = pg_temp.dept('social_media') and week_start = pg_temp.monday() - 14),
  '1 true true', 'weekly: a submitted summary stays submitted and late');
select is(pg_temp.msg_as(pg_temp.p(9), format($q$ update public.department_summaries set week_start = %L
    where department_id = %L and week_start = %L $q$, pg_temp.monday() - 21, pg_temp.dept('social_media'), pg_temp.monday() - 14)),
  'The week of a submitted weekly summary does not change (docs/02 F10)', 'weekly: the week of a submitted summary is frozen');
select is(pg_temp.msg_as(pg_temp.p(9), format($q$ insert into public.department_summaries (department_id, week_start)
    values (%L, %L) $q$, pg_temp.dept('social_media'), pg_temp.monday() - 5)),
  'A weekly summary''s week starts on a Monday (docs/02 F10)', 'weekly: the week starts on a Monday');
select is(pg_temp.msg_as(pg_temp.p(9), format($q$ insert into public.department_summaries (department_id, week_start)
    values (%L, %L) $q$, pg_temp.dept('social_media'), pg_temp.monday() + 7)),
  'A weekly summary is for this week or an earlier one (docs/02 F10)', 'weekly: no summary for next week');
select is(pg_temp.run_as(pg_temp.p(10), format($q$ insert into public.department_summaries (department_id, week_start)
    values (%L, %L) $q$, pg_temp.dept('social_media'), pg_temp.monday() - 7)), '42501',
  'weekly: the Employee cannot write the summary (RLS)');

-- wboard
select is(pg_temp.val_as(pg_temp.p(9), format($q$ select string_agg(status || ':' || can_write, ',' order by week_start desc)
    from public.weekly_summary_board(3) where department_id = %L $q$, pg_temp.dept('social_media'))),
  (select case when s.is_late then 'late' else 'submitted' end from public.department_summaries s
   where s.department_id = pg_temp.dept('social_media') and s.week_start = pg_temp.monday()) || ':true,missing:true,late:true',
  'weekly board as the Team Lead: this week submitted, last week missing, the week before late; they may write');
select is(pg_temp.val_as(pg_temp.p(10), 'select count(*)::text from public.weekly_summary_board(4)'), '0',
  'weekly board as the Employee: nothing');
select is(pg_temp.val_as(pg_temp.p(11), 'select count(*)::text from public.weekly_summary_board(4)'), '0',
  'weekly board as HR: nothing (docs/04 §3 gives HR no weekly summaries)');
select is(pg_temp.val_as(pg_temp.p(1), format($q$ select count(*)::text || ' ' || bool_or(can_write)::text
    from public.weekly_summary_board(2) where department_id = %L $q$, pg_temp.dept('social_media'))), '2 false',
  'weekly board as the Founder: reads, does not write');

-- A summary's remark: its own record, read as the summary.
create temp table ws1 on commit drop as
  select id from public.department_summaries where department_id = pg_temp.dept('social_media') and week_start = pg_temp.monday();
grant select on ws1 to authenticated;
select is(pg_temp.val_as(pg_temp.p(2), $q$ select public.start_thread('department_summary', (select id from ws1), 'updates', null,
    'question', 'Is the calendar slip a client issue?')::text $q$) ~ '^[0-9a-f-]{36}$', true,
  'the Business Head starts a remark on the weekly summary');
select is(
  (select string_agg(right(x::text, 2) || ':' || pg_temp.val_as(x, format($q$ select count(*)::text from public.threads
      where record_type = 'department_summary' and record_id = %L $q$, (select id from ws1))), ' ' order by x)
   from unnest(array[pg_temp.p(2), pg_temp.p(9), pg_temp.p(10), pg_temp.p(11)]) x)
  || ' | ' || (select right(assignee_id::text, 2) from public.threads where record_type = 'department_summary'),
  '02:1 09:1 10:0 11:0 | 09',
  'the summary''s remark: BH and the Team Lead (its owner) read it; the Employee and HR do not');

select * from finish();
rollback;
