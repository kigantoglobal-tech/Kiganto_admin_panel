-- P1-T26: the Account Manager sees the work on their brands (user decision 2026-12-24, "brand lines only"),
-- migration 20261224640000_26_brand_work_lines.sql, docs/04 §3 note 5.
--   shape    public.brand_work_lines(uuid, date, date): definer, stable, search_path = public, pg_temp;
--            authenticated executes it, anon does not; its output columns are exactly the brand-line ones
--            (no text column of daily_updates, no submitted_at, no is_late, no update id) and its body reads
--            none of the text columns;
--   lines    the brand's AM sees, per person and day, the lines logged to that brand (task, hours) from
--            submitted updates only: not a draft's lines, not other brands' lines, not lines with no brand;
--            a line on a task the AM cannot read shows task_hidden, without the task's id, key or title;
--   missing  a member's day with no submitted update is 'missing' (G-10), a draft does not count, approved
--            leave is 'not_due' (the reason is not shown), a submitted update without a line for the brand
--            is 'submitted' with no line, and a non-member's day without a line is 'not_on_brand';
--   who      the brand's AM, the Founder and the Business Head; another AM (even on the AM's brand),
--            the Head of Sales (a member of b5), Team Leads, employees and every other role: 42501; an
--            exited AM: 42501;
--   text     no path gives the AM the text: the function, daily_updates, daily_updates_public,
--            daily_update_status and daily_update_items read as the AM (per column);
--   already  the AM already reads the brand's members (current and past) and every task and task event on
--            the brand (matrix "S W"): confirmed, not changed;
--   args     31 days at most, from on or before to, a brand: 22023.
-- Fixtures are fictional (G-13), in this rolled-back transaction. Days are relative to today (IST), so the
-- file passes on any day: wd(n) is the Employee's n-th last working day before today.
begin;
select plan(47);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- Records exist from 40 days ago, so the past days of the range are due.
update public.people set created_at = now() - interval '40 days'
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.b(n int) returns uuid language sql as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql as $$ select work.local_date(now()) $$;
create function pg_temp.wd(n int) returns date language sql as $$
  select d::date from generate_series(pg_temp.today() - 40, pg_temp.today() - 1, interval '1 day') d
  where work.is_working_day(d::date, pg_temp.p(10)) order by d desc offset n - 1 limit 1 $$;
grant execute on function pg_temp.p(int), pg_temp.b(int), pg_temp.today(), pg_temp.wd(int) to authenticated;

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, w, pg_temp.p(n::int) from unnest(array['founder', 'bh', 'dmh', 'oh', 'hos', 'exec', 'ops',
  'am', 'tl', 'emp', 'hr', 'talent', 'fin', 'admin']) with ordinality x(w, n);

-- Runs q as person p (role authenticated); returns the row count or the SQLSTATE, always undone.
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
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One text value of a query run as p (or 'ERR <sqlstate>').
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
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

-- The b1 range as SQL text: wd(3) .. wd(1).
create function pg_temp.b1() returns text language sql as $$
  select format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1)) $$;

-- ---- fixtures ----------------------------------------------------------------------------------------
-- A second Account Manager (Mira, fictional) takes b3 (Sample Skincare). Harish (08) keeps b1, b2, b4..b6.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                           designation, employment_status, employment_type, joined_on, created_at)
select '26000000-0000-4000-8000-000000000001', 'mira.test@kigantoglobal.test', 'Mira Test', 'Mira T.',
       'account_manager', p.unit_id, p.department_id, p.manager_id, 'Account Manager', 'active', 'full_time',
       p.joined_on, now() - interval '40 days'
from public.people p where p.id = pg_temp.p(8);
update public.people set auth_user_id = id where id = '26000000-0000-4000-8000-000000000001';
update public.brands set account_manager_id = '26000000-0000-4000-8000-000000000001' where id = pg_temp.b(3);
-- A past member of b1 (the Sales executive, ended 60 days ago): history the AM reads.
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date) values
  ('26100000-0000-4000-8000-000000000001', pg_temp.b(1), pg_temp.p(6), 'observer',
   pg_temp.today() - 200, pg_temp.today() - 60);

-- The Employee (member of b1, b2, b6):
--   wd(1) submitted, with every text field set to a marker, and five lines: b1 on KG-1001 (2.5 h),
--         b1 on KG-1009 (an internal task the AM cannot read, 1 h), b2 (1 h), no brand (3 h), b3 (0.5 h);
--   wd(2) a draft with a b1 line (4 h): not shown, the day is missing;
--   wd(3) nothing: missing. And one approved leave day later checked as not_due.
insert into public.daily_updates (id, person_id, work_date, completed, in_progress, pending, blocker, no_blocker,
                                  next_step, dept_fields, submitted_at) values
  ('26200000-0000-4000-8000-000000000001', pg_temp.p(10), pg_temp.wd(1), 'T26SECRET completed', 'T26SECRET progress',
   'T26SECRET remains', 'T26SECRET blocker', false, 'T26SECRET next', '{"posts": "T26SECRET dept"}', now() - interval '1 day'),
  ('26200000-0000-4000-8000-000000000002', pg_temp.p(10), pg_temp.wd(2), 'T26SECRET draft', null, null, null, true,
   null, null, null),
-- The Team Lead (member of b1): wd(1) submitted with a b2 line only.
  ('26200000-0000-4000-8000-000000000003', pg_temp.p(9), pg_temp.wd(1), 'T26SECRET tl', null, null, null, true,
   null, null, now() - interval '1 day'),
-- The Sales executive (not a member of b1 now): wd(1) submitted with a b1 line (1.25 h).
  ('26200000-0000-4000-8000-000000000004', pg_temp.p(6), pg_temp.wd(1), 'T26SECRET exec', null, null, null, true,
   null, null, now() - interval '1 day');
insert into public.daily_update_items (id, daily_update_id, task_id, brand_id, hours) values
  ('26300000-0000-4000-8000-000000000001', '26200000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', pg_temp.b(1), 2.5),
  ('26300000-0000-4000-8000-000000000002', '26200000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000009', pg_temp.b(1), 1),
  ('26300000-0000-4000-8000-000000000003', '26200000-0000-4000-8000-000000000001', null, pg_temp.b(2), 1),
  ('26300000-0000-4000-8000-000000000004', '26200000-0000-4000-8000-000000000001', null, null, 3),
  ('26300000-0000-4000-8000-000000000005', '26200000-0000-4000-8000-000000000001', null, pg_temp.b(3), 0.5),
  ('26300000-0000-4000-8000-000000000006', '26200000-0000-4000-8000-000000000002', null, pg_temp.b(1), 4),
  ('26300000-0000-4000-8000-000000000007', '26200000-0000-4000-8000-000000000003', null, pg_temp.b(2), 2),
  ('26300000-0000-4000-8000-000000000008', '26200000-0000-4000-8000-000000000004', null, pg_temp.b(1), 1.25);
-- Round 2 (QA Q-2, security I-2): submissions that must not show.
--   the Sales executive (not a member of b1 in the range) also submitted wd(2), with only a no-brand line;
--   Finance (13), never on b1, submitted wd(1) with no line at all.
insert into public.daily_updates (id, person_id, work_date, completed, no_blocker, submitted_at) values
  ('26200000-0000-4000-8000-000000000005', pg_temp.p(6), pg_temp.wd(2), 'T26SECRET exec 2', true, now() - interval '1 day'),
  ('26200000-0000-4000-8000-000000000006', pg_temp.p(13), pg_temp.wd(1), 'T26SECRET fin', true, now() - interval '1 day');
insert into public.daily_update_items (id, daily_update_id, task_id, brand_id, hours) values
  ('26300000-0000-4000-8000-000000000009', '26200000-0000-4000-8000-000000000005', null, null, 2);
-- A membership that ends inside the range: the Operations Head (04) on b1 until wd(2).
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date) values
  ('26100000-0000-4000-8000-000000000002', pg_temp.b(1), pg_temp.p(4), 'reviewer',
   pg_temp.today() - 200, pg_temp.wd(2));
-- A task event on KG-1001 (b1), for the history check.
insert into public.task_events (id, task_id, actor_id, kind, from_value, to_value) values
  ('26400000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', pg_temp.p(9), 'priority', 'normal', 'high');

-- =====================================================================================================
-- shape
-- =====================================================================================================
select is(
  (select p.prosecdef::text || ' ' || p.provolatile::text || ' ' || array_to_string(p.proconfig, ',')
   from pg_proc p where p.oid = 'public.brand_work_lines(uuid, date, date)'::regprocedure),
  'true s search_path=public, pg_temp', 'brand_work_lines: security definer, stable, search_path = public, pg_temp');
select is(
  has_function_privilege('anon', 'public.brand_work_lines(uuid, date, date)', 'EXECUTE')::text || ' '
    || has_function_privilege('authenticated', 'public.brand_work_lines(uuid, date, date)', 'EXECUTE')::text,
  'false true', 'brand_work_lines: authenticated executes it, anon does not');
select is(
  (select array_to_string(p.proargnames[4:], ',') from pg_proc p
   where p.oid = 'public.brand_work_lines(uuid, date, date)'::regprocedure),
  'person_id,person_name,on_brand,day,status,line_id,task_id,task_key,task_title,task_hidden,hours',
  'brand_work_lines returns only the brand-line columns (no update text, no submitted_at or is_late, no update id)');
select is(
  (select array(select m[1] from regexp_matches(p.prosrc,
     '\m(completed|in_progress|pending|blocker|no_blocker|next_step|dept_fields|is_late)\M', 'g') m)
   from pg_proc p where p.oid = 'public.brand_work_lines(uuid, date, date)'::regprocedure),
  '{}'::text[], 'brand_work_lines'' body names none of the update''s text columns, nor is_late');

-- Preconditions (as the fixtures intend).
select is(pg_temp.val_as(pg_temp.p(8), $q$ select public.can_see_task('d0000000-0000-4000-8000-000000000009')::text $q$),
  'false', 'precondition: the AM cannot read KG-1009 (internal, social media, the Team Lead''s)');
select is(pg_temp.val_as(pg_temp.p(8), format('select public.manages_brand(%L)::text', pg_temp.b(3))),
  'false', 'precondition: b3 is now Mira''s, not Harish''s');

-- =====================================================================================================
-- lines: the brand's AM, b1, wd(3) .. wd(1)
-- =====================================================================================================
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(person_name || ' ' || coalesce(task_key, case when task_hidden then 'hidden' else '-' end) || ' ' || hours,
                      ', ' order by person_name, hours desc)
    from public.brand_work_lines(%L, %L, %L) where line_id is not null $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))),
  'Farhan T. - 1.25, Jai T. KG-1001 2.50, Jai T. hidden 1.00',
  'AM on b1: exactly the b1 lines of submitted updates (Employee two, Sales executive one); not the draft''s, not b2, b3 or no-brand lines');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select task_title || ' | ' || task_id from public.brand_work_lines(%L, %L, %L)
    where line_id = '26300000-0000-4000-8000-000000000001' $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))),
  'Draft the January content calendar for Demo Foods | d0000000-0000-4000-8000-000000000001',
  'a line on a task the AM reads carries the task id, key and title');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select coalesce(task_id::text, 'null') || ' ' || coalesce(task_key, 'null') || ' ' || coalesce(task_title, 'null') || ' ' || task_hidden
    from public.brand_work_lines(%L, %L, %L)
    where line_id = '26300000-0000-4000-8000-000000000002' $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))),
  'null null null true', 'a line on a task the AM cannot read: task_hidden, and no task id, key or title');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select count(*)::text from public.brand_work_lines(%L, %L, %L) x
    where x.line_id in ('26300000-0000-4000-8000-000000000003', '26300000-0000-4000-8000-000000000004',
                        '26300000-0000-4000-8000-000000000005', '26300000-0000-4000-8000-000000000006',
                        '26300000-0000-4000-8000-000000000007') $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))),
  '0', 'b1 never returns the lines of b2, b3, no brand, or a draft');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(line_id::text, ',' order by line_id) from public.brand_work_lines(%L, %L, %L) $q$,
    pg_temp.b(2), pg_temp.wd(3), pg_temp.wd(1))),
  '26300000-0000-4000-8000-000000000003,26300000-0000-4000-8000-000000000007',
  'AM on b2: the Employee''s and the Team Lead''s b2 lines, and nothing else');
select is(pg_temp.val_as(pg_temp.p(8), format($q$ select (array_agg(x))::text from public.brand_work_lines(%L, %L, %L) x $q$,
    pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))) ~ 'T26SECRET',
  false, 'no value the function returns to the AM holds any of the update text');

-- =====================================================================================================
-- missing shows as missing (G-10)
-- =====================================================================================================
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(distinct status, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(1))),
  'submitted', 'Employee wd(1): submitted');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || coalesce(line_id::text, 'no line'), ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(2))),
  'missing no line', 'Employee wd(2): a draft is not submitted, so the day is missing and its line is not shown');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || coalesce(hours::text, 'no hours'), ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(3))),
  'missing no hours', 'Employee wd(3): no update, missing (never zero hours)');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || coalesce(line_id::text, 'no line'), ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(9), pg_temp.wd(1))),
  'submitted no line', 'Team Lead wd(1): submitted, with no line for b1');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || on_brand, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(9), pg_temp.wd(2))),
  'missing true', 'Team Lead wd(2): a member with no update is missing');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || on_brand, ',' order by day) from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day in (%L, %L) $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(6), pg_temp.wd(2), pg_temp.wd(1))),
  'not_on_brand false,submitted false',
  'Sales executive (past member): a day with a b1 line shows it; a day without is not_on_brand, never missing');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select count(*)::text from public.brand_work_lines(%L, %L, %L) where person_id = %L $q$,
    pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(13))),
  '0', 'someone neither on the brand nor logging to it is not listed');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || on_brand || ' ' || coalesce(line_id::text, 'no line'), ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(6), pg_temp.wd(2))),
  'not_on_brand false no line',
  'a non-member who submitted that day with no line for the brand reads not_on_brand (the submission is not shown)');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select count(*)::text from public.brand_work_lines(%L, %L, %L) where person_id = %L $q$,
    pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(13))),
  '0', 'someone never on the brand who submitted an update with no line for it is not listed at all');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status || ' ' || on_brand, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(4), pg_temp.wd(1))),
  'not_on_brand false', 'a membership that ended inside the range: the day after its end reads not_on_brand');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(on_brand::text, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(4), pg_temp.wd(2))),
  'true', 'the same membership: its last day is still on the brand');
-- Approved leave on wd(3): not_due, the same word as a day off, so the reason is not shown.
insert into public.leave_requests (person_id, from_date, to_date, kind, reason, status)
values (pg_temp.p(10), pg_temp.wd(3), pg_temp.wd(3), 'casual', 'T26SECRET leave', 'approved');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(3))),
  'not_due', 'approved leave: not_due (no leave word for the AM)');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(distinct status, ',' order by status) from public.brand_work_lines(%L, %L, %L) $q$,
    pg_temp.b(1), pg_temp.today() - 30, pg_temp.today())) ~ '^(due|missing|not_due|not_on_brand|submitted)(,(due|missing|not_due|not_on_brand|submitted))*$',
  true, 'every status is one of submitted, missing, due, not_due, not_on_brand (no late, no leave)');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select coalesce(max(day)::text, 'none') from public.brand_work_lines(%L, %L, %L) $q$,
    pg_temp.b(1), pg_temp.today(), pg_temp.today() + 10)),
  pg_temp.today()::text, 'days after today are left out');

-- =====================================================================================================
-- who: the brand's AM, the Founder, the Business Head; nobody else
-- =====================================================================================================
select is(pg_temp.matrix(pg_temp.b1()),
  pg_temp.want(format('%1$s %1$s 42501 42501 42501 42501 42501 %1$s 42501 42501 42501 42501 42501 42501',
                      pg_temp.run_as(pg_temp.p(8), pg_temp.b1()))),
  'b1: the Founder, the Business Head and the AM get the same rows; every other role 42501');
select is(pg_temp.run_as(pg_temp.p(5), format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(5), pg_temp.wd(3), pg_temp.wd(1))),
  '42501', 'the Head of Sales, a member of b5, gets nothing (default NO)');
select is(pg_temp.run_as(pg_temp.p(9), format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1))),
  '42501', 'the Team Lead, a member of b1, gets nothing');
select is(pg_temp.run_as('26000000-0000-4000-8000-000000000001', pg_temp.b1()),
  '42501', 'another AM gets nothing for Harish''s brand');
select is(pg_temp.run_as(pg_temp.p(8), format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(3), pg_temp.wd(3), pg_temp.wd(1))),
  '42501', 'Harish gets nothing for Mira''s brand (b3), though he is still its brand member row''s AM');
select is(pg_temp.val_as('26000000-0000-4000-8000-000000000001', format($q$
    select string_agg(person_name || ' ' || hours, ',') from public.brand_work_lines(%L, %L, %L) where line_id is not null $q$,
    pg_temp.b(3), pg_temp.wd(3), pg_temp.wd(1))),
  'Jai T. 0.50', 'Mira on b3: the one b3 line, nothing of Harish''s brands');
select is(pg_temp.run_as(null, pg_temp.b1()), '42501', 'nobody signed in: 42501');

-- =====================================================================================================
-- text: no other path gives the AM the update (unchanged policies, per column)
-- =====================================================================================================
select is(pg_temp.run_as(pg_temp.p(8), $q$ select completed from public.daily_updates $q$), '42501',
  'AM: the text columns of daily_updates are not selectable (column grants unchanged)');
select is(pg_temp.val_as(pg_temp.p(8), $q$ select count(*)::text from public.daily_updates where id::text like '262%' $q$), '0',
  'AM: no daily_updates row of the brand''s people (not even the status columns)');
select is(pg_temp.val_as(pg_temp.p(8), $q$
    select count(*)::text from public.daily_updates_public
    where id::text like '262%' or completed is not null or in_progress is not null or pending is not null
       or blocker is not null or next_step is not null or dept_fields is not null $q$), '0',
  'AM: daily_updates_public returns none of their rows or text');
select is(pg_temp.val_as(pg_temp.p(8), $q$ select count(*)::text from public.daily_update_status where id::text like '262%' $q$), '0',
  'AM: daily_update_status returns none of their rows (no submitted_at, no is_late)');
select is(pg_temp.val_as(pg_temp.p(8), $q$ select count(*)::text from public.daily_update_items where id::text like '263%' $q$), '0',
  'AM: daily_update_items returns no line directly (the select policy is not widened)');
select is(pg_temp.val_as(pg_temp.p(8), $q$
    select count(*)::text from pg_policies where tablename in ('daily_updates', 'daily_update_items')
      and (qual ~ 'manages_brand|brand_work_lines' or with_check ~ 'manages_brand|brand_work_lines') $q$), '0',
  'no daily_updates or daily_update_items policy reads manages_brand or brand_work_lines');

-- =====================================================================================================
-- already: members (current and past), tasks and their history on the brand
-- =====================================================================================================
select is(pg_temp.val_as(pg_temp.p(8), format($q$ select count(*)::text from public.brand_members where brand_id = %L $q$, pg_temp.b(1))),
  (select count(*)::text from public.brand_members where brand_id = pg_temp.b(1)),
  'AM reads every member of b1, the ended one included');
select is(pg_temp.val_as(pg_temp.p(8), format($q$ select count(*)::text from public.tasks where brand_id = %L $q$, pg_temp.b(1))),
  (select count(*)::text from public.tasks where brand_id = pg_temp.b(1)),
  'AM reads every task on b1 (matrix S W, unchanged)');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select count(*)::text from public.task_events e join public.tasks t on t.id = e.task_id where t.brand_id = %L $q$, pg_temp.b(1))),
  (select count(*)::text from public.task_events e join public.tasks t on t.id = e.task_id where t.brand_id = pg_temp.b(1)),
  'AM reads every task event on b1 (history, unchanged)');

-- =====================================================================================================
-- args
-- =====================================================================================================
select is(pg_temp.run_as(pg_temp.p(8), format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(1), pg_temp.today() - 31, pg_temp.today())),
  '22023', 'more than 31 days: 22023');
select is(pg_temp.run_as(pg_temp.p(8), format('select * from public.brand_work_lines(%L, %L, %L)', pg_temp.b(1), pg_temp.today(), pg_temp.today() - 1)),
  '22023', 'from after to: 22023');

-- Round 2 (QA Q-3, security L-3): the current status 'on_leave' never turns an earlier missed day into
-- not_due (G-10); approved leave (leave_requests by date) still does. It counts for today only.
update public.people set employment_status = 'on_leave' where id = pg_temp.p(10);
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.wd(3), pg_temp.wd(1), pg_temp.p(10), pg_temp.wd(2))),
  'missing', 'on leave now: an earlier working day with no submitted update is still missing');
select is(pg_temp.val_as(pg_temp.p(8), format($q$
    select string_agg(status, ',') from public.brand_work_lines(%L, %L, %L)
    where person_id = %L and day = %L $q$, pg_temp.b(1), pg_temp.today() - 3, pg_temp.today(), pg_temp.p(10), pg_temp.today())),
  'not_due', 'on leave now: today is not due');
update public.people set employment_status = 'active' where id = pg_temp.p(10);

-- exited: nothing at all
update public.people set employment_status = 'exited', exit_on = pg_temp.today() - 1 where id = pg_temp.p(8);
select is(pg_temp.run_as(pg_temp.p(8), pg_temp.b1()), '42501', 'an exited AM gets nothing');

select * from finish();
rollback;
