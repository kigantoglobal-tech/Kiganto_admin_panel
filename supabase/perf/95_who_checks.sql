-- Who checks whose tasks, at the size of a big company (orchestration/reports/P5-DESIGN-review-4.md; docs/02 F8).
--   bash scripts/perf.sh supabase/perf/95_who_checks.sql
-- Not part of `supabase test db`: wall-clock times depend on the machine.
--
-- 200 people, 60 client brands, the 50 lists of recurring work of templates/starter, 250 tasks that one person checks. Fictional, rolled
-- back. On top of the seed. Bounds:
--   the page Recurring work (public.recurring_people) as each kind of reader       1 s
--   the home's list of work to review, with 250 tasks whose checker is gone        1 s
--   somebody who checks 250 open tasks leaves (the first 200 get another checker)  2 s   (a signed-in request ends at 8 s)
--   158 people get another manager in one statement                                2 s
--   the nightly job: the first night, and again when there is nothing to make     10 s
-- And the same answers as the plain way, which asks about everybody: private.task_checker for each person, private.may_check_task and
-- private.tasks_without_checker for each task. Ends with an error (psql exit code 3) if one is over its bound or differs.
\set ON_ERROR_STOP 1
begin;
set local statement_timeout = 0;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(k text, n bigint) returns uuid language sql immutable as $$ select md5('perf95:' || k || n)::uuid $$;

-- ---- the company ----
create temp table many on commit drop as
  select n, pg_temp.i('person', n) as id,
         case when n <= 6 then 'team_lead' when n <= 18 then 'account_manager' when n <= 38 then 'sales_exec' when n <= 42 then 'sales_ops' when n <= 46 then 'talent'
              when n <= 50 then 'finance' when n <= 53 then 'hr' when n = 54 then 'sales_head' when n = 55 then 'business_head' else 'employee' end::public.app_role as role,
         case when n <= 6 then (array['performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech'])[n] when n <= 18 then 'account_management' when n <= 38 then 'sales' when n <= 42 then 'sales_ops'
              when n <= 46 then 'talent' when n <= 50 then 'finance' when n <= 53 then 'hr' when n = 54 then 'sales' when n = 55 then 'management'
              else (array['performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech', 'social_media'])[1 + n % 7] end as code
  from generate_series(1, 200) n;
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select m.id, m.id, 'perf95.' || m.n || '@kigantoglobal.test', 'Perf ' || m.n, m.role, d.unit_id, d.id,
       case when m.role = 'employee' then coalesce((select l.id from many l where l.role = 'team_lead' and l.code = m.code), pg_temp.p(9)) when m.n <= 3 then pg_temp.p(3) when m.n <= 6 then pg_temp.p(4)
            when m.role in ('account_manager', 'sales_exec', 'sales_ops') then pg_temp.p(5) when m.role = 'talent' then pg_temp.p(11) else pg_temp.p(2) end,
       'active', '2024-01-01', now() - interval '90 days' + m.n * interval '1 minute'
from many m join public.departments d on d.code = m.code;
update public.departments d set lead_person_id = m.id from many m where m.role = 'team_lead' and m.code = d.code and d.lead_person_id is null;
insert into public.brands (id, slug, name, kind, status, account_manager_id) select pg_temp.i('brand', n), 'perf95-' || n, 'Perf brand ' || n, 'client', 'active', pg_temp.i('person', 7 + n % 12) from generate_series(1, 60) n;
insert into public.contracts (brand_id, pricing_model, status, start_on) select pg_temp.i('brand', n), 'retainer', 'active', '2026-01-01' from generate_series(1, 60) n;
-- The lists of templates/starter/task_templates.csv: department, role, who gets it, how often.
insert into public.task_templates (id, name, items, department_id, for_role, gives_to, recurrence)
select pg_temp.i('list', o), 'Perf list ' || o, '[{"title": "Perf work", "effort": "s", "offset_days": 0}]', (select d.id from public.departments d where d.code = v.d), nullif(v.r, '')::public.app_role, v.g::public.recurring_receiver, 'FREQ=' || v.f
from (select x.*, row_number() over () as o from (values
  ('', 'finance', 'role', 'MONTHLY;BYMONTHDAY=3'), ('', 'finance', 'role', 'WEEKLY;BYDAY=TU'), ('', 'finance', 'role', 'MONTHLY;BYMONTHDAY=27'),
  ('', 'hr', 'role', 'WEEKLY;BYDAY=MO'), ('', 'hr', 'role', 'MONTHLY;BYMONTHDAY=10'), ('', 'hr', 'role', 'MONTHLY;BYMONTHDAY=20'),
  ('', 'talent', 'role', 'WEEKLY;BYDAY=WE'), ('', 'talent', 'role', 'MONTHLY;BYMONTHDAY=12'), ('', 'talent', 'role', 'MONTHLY;BYMONTHDAY=26'),
  ('', 'sales_exec', 'role', 'WEEKLY;BYDAY=FR'), ('', 'sales_exec', 'role', 'MONTHLY;BYMONTHDAY=8'),
  ('', 'sales_exec', 'role', 'MONTHLY;BYMONTHDAY=22'), ('', 'sales_ops', 'role', 'WEEKLY;BYDAY=MO'),
  ('', 'sales_ops', 'role', 'MONTHLY;BYMONTHDAY=6'), ('', 'sales_ops', 'role', 'MONTHLY;BYMONTHDAY=21'),
  ('', '', 'brand_managers', 'WEEKLY;BYDAY=TU'), ('', '', 'brand_managers', 'MONTHLY;BYMONTHDAY=2'),
  ('', 'account_manager', 'role', 'MONTHLY;BYMONTHDAY=4'), ('', 'account_manager', 'role', 'MONTHLY;BYMONTHDAY=18'),
  ('', 'sales_head', 'role', 'WEEKLY;BYDAY=MO'), ('', 'sales_head', 'role', 'MONTHLY;BYMONTHDAY=7'),
  ('', 'sales_head', 'role', 'MONTHLY;BYMONTHDAY=24'), ('', 'digital_marketing_head', 'role', 'WEEKLY;BYDAY=MO'),
  ('', 'digital_marketing_head', 'role', 'MONTHLY;BYMONTHDAY=6'), ('', 'digital_marketing_head', 'role', 'MONTHLY;BYMONTHDAY=23'),
  ('', 'operations_head', 'role', 'WEEKLY;BYDAY=MO'), ('', 'operations_head', 'role', 'WEEKLY;BYDAY=TH'),
  ('', 'team_lead', 'role', 'WEEKLY;BYDAY=MO'), ('', 'team_lead', 'role', 'MONTHLY;BYMONTHDAY=17'),
  ('', 'team_lead', 'role', 'MONTHLY;BYMONTHDAY=26'), ('social_media', 'employee', 'role', 'WEEKLY;BYDAY=TH'),
  ('social_media', 'employee', 'role', 'MONTHLY;BYMONTHDAY=5'), ('social_media', 'employee', 'role', 'MONTHLY;BYMONTHDAY=19'),
  ('performance_ads', 'employee', 'role', 'WEEKLY;BYDAY=MO'), ('performance_ads', 'employee', 'role', 'WEEKLY;BYDAY=TH'),
  ('seo', 'employee', 'role', 'WEEKLY;BYDAY=WE'), ('seo', 'employee', 'role', 'MONTHLY;BYMONTHDAY=5'),
  ('seo', 'employee', 'role', 'MONTHLY;BYMONTHDAY=25'), ('influencer', 'employee', 'role', 'WEEKLY;BYDAY=TU'),
  ('influencer', 'employee', 'role', 'MONTHLY;BYMONTHDAY=9'), ('influencer', 'employee', 'role', 'MONTHLY;BYMONTHDAY=23'),
  ('studio', 'employee', 'role', 'WEEKLY;BYDAY=MO'), ('studio', 'employee', 'role', 'MONTHLY;BYMONTHDAY=14'),
  ('studio', 'employee', 'role', 'MONTHLY;BYMONTHDAY=28'), ('ai', 'employee', 'role', 'WEEKLY;BYDAY=FR'),
  ('ai', 'employee', 'role', 'MONTHLY;BYMONTHDAY=11'), ('ai', 'employee', 'role', 'MONTHLY;BYMONTHDAY=24'),
  ('tech', 'employee', 'role', 'WEEKLY;BYDAY=FR'), ('tech', 'employee', 'role', 'MONTHLY;BYMONTHDAY=11'),
  ('tech', 'employee', 'role', 'MONTHLY;BYMONTHDAY=24')
) x(d, r, g, f)) v;
-- A second Business Head checks 250 open tasks of 25 people; every fifth waits.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at)
select pg_temp.i('task', n), 'P95-' || n, 'Perf task', p.department_id, p.unit_id, pg_temp.i('person', 55), p.id, pg_temp.i('person', 55), case when n % 5 = 0 then 'submitted' else 'in_progress' end::public.task_status, now() + interval '3 days', case when n % 5 = 0 then now() end
from generate_series(1, 250) n join public.people p on p.id = pg_temp.i('person', 7 + n % 25);
analyze public.people; analyze public.tasks; analyze public.task_templates; analyze public.brands;

-- ---- the plain way ----
create function pg_temp.old_may_check(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(r.id)
       and (r.role in ('founder', 'business_head')
            or (r.id is distinct from t.assignee_id
                and (r.role in ('digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
                     or private.checks_tasks_of(r.id, t.assignee_id))
                and not private.worked_on_task(t.id, r.id)
                -- Without a sign-in nothing can be said about what they open.
                and (t.project_id is null or r.auth_user_id is null
                     or r.id = any (coalesce(private.readers_of('project', t.project_id, null), '{}')))))
    from public.tasks t join public.people r on r.id = p_person
    where t.id = p_task), false);
$$;
create function pg_temp.old_checkers(p_person uuid, p_department uuid, p_brand uuid) returns table (person_id uuid, place int)
  language sql stable security definer rows 5 set search_path = public, pg_temp as $$
  with recursive up (id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, u.depth + 1 from up u join public.people p on p.id = u.id where u.depth < 6
  ), could as materialized (
    select c.*, u.depth from public.people c
    left join (select u.id, min(u.depth) as depth from up u group by 1) u on u.id = c.id
    where (u.id is not null or c.role in ('business_head', 'founder') or c.role in (select r.role from private.task_check_rule() r)
           or c.id = (select d.lead_person_id from public.departments d where d.id = p_department))
      and not exists (select 1 from public.people p where p.id = p_person and (p.role = 'founder' or p.role = 'business_head' and c.role = 'business_head'))
  )
  select c.id, (row_number() over (
           order by case when c.role in ('business_head', 'founder') then 4 when private.checks_tasks_of(c.id, p_person) then 3 when c.depth is null then 2 else 1 end,
                    c.depth nulls last, c.role = 'founder',
                    exists (select 1 from public.departments d where d.lead_person_id = c.id) desc, c.created_at, c.id))::int
  from could c where private.can_be_task_reviewer(c.id, p_person, p_department, p_brand);
$$;
create temp table differs (what text, id uuid, plain text, fast text) on commit drop;
create function pg_temp.compare(p_when text) returns void language sql as $$
  insert into differs
  select p_when || ': who checks ' || p.full_name, p.id, a.x::text, b.x::text
  from public.people p
  cross join lateral (values (p.department_id, null::uuid), (p.department_id, (select b.id from public.brands b where b.account_manager_id = p.id order by b.id limit 1)),
                             ((select d.id from public.departments d where d.code = 'social_media'), pg_temp.i('brand', 1))) v(dep, brand)
  cross join lateral (select (select c.person_id from pg_temp.old_checkers(p.id, v.dep, v.brand) c where c.place = 1) as x) a
  cross join lateral (select private.task_checker(p.id, v.dep, v.brand) as x) b
  where a.x is distinct from b.x;
  insert into differs
  select p_when || ': may check ' || t.key, t.id, a.x::text, concat_ws(' ', b.x, c.x)
  from public.tasks t
  cross join lateral (select pg_temp.old_may_check(t.reviewer_id, t.id) as x) a cross join lateral (select private.may_check_task(t.reviewer_id, t.id) as x) b
  cross join lateral (select t.id not in (select private.tasks_without_checker(null, false)) as x) c
  where t.reviewer_id is not null and t.status not in ('approved', 'closed', 'cancelled') and (a.x <> b.x or a.x <> c.x)
$$;
select pg_temp.compare('as it is');

-- ---- times ----
create temp table times (what text, ms numeric, bound numeric) on commit drop;
create function pg_temp.time_of(p_what text, p_bound numeric, p_who uuid, q text) returns void language plpgsql as $$
declare
  t0 timestamptz;
begin
  perform set_config('request.jwt.claims', case when p_who is null then '' else json_build_object('sub', p_who, 'role', 'authenticated')::text end, true);
  if p_who is not null then execute 'set local role authenticated'; end if;
  t0 := clock_timestamp();
  execute q;
  insert into pg_temp.times values (p_what, round((extract(epoch from clock_timestamp() - t0) * 1000)::numeric, 1), p_bound);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
grant insert on times to authenticated;
select pg_temp.time_of('page, the Business Head', 1000, pg_temp.p(2), 'select count(*) from (select * from public.recurring_people()) x');
select pg_temp.time_of('page, a Team Lead', 1000, pg_temp.p(9), 'select count(*) from (select * from public.recurring_people()) x');
select pg_temp.time_of('page, an employee', 1000, pg_temp.i('person', 70), 'select count(*) from (select * from public.recurring_people()) x');
select pg_temp.time_of('the night, first time', 10000, null, 'select tasks.create_recurring()');
select pg_temp.time_of('the night, nothing to make', 10000, null, 'select tasks.create_recurring()');
select pg_temp.time_of('158 people get another manager', 2000, null, format('update public.people set manager_id = %L where id in (select id from pg_temp.many order by n desc limit 158) and id <> %L', pg_temp.p(4), pg_temp.p(4)));
select pg_temp.compare('another manager');
select pg_temp.time_of('who checks 250 tasks leaves', 2000, null, format('update public.people set employment_status = ''exited'', exit_on = private.today() - 1 where id = %L', pg_temp.i('person', 55)));
select pg_temp.time_of('home, 50 left without a checker', 1000, pg_temp.p(2), 'select count(*) from public.home_records(''approvals'', null, 0, 50)');
select pg_temp.compare('one has left');
create temp table after_ on commit drop as select count(*) filter (where t.reviewer_id = pg_temp.i('person', 55)) as still, count(*) filter (where t.reviewer_id = pg_temp.i('person', 55) and t.status = 'submitted') as waiting from public.tasks t where t.key like 'P95-%';
-- Odd people: without a manager or a department, with a manager who left, and a checker who gets another role.
update public.people set manager_id = null where id in (select id from many where n % 9 = 0);
update public.people set department_id = null where id in (select id from many where n in (20, 60, 100));
update public.people set role = 'finance' where id = pg_temp.i('person', 54);
update public.tasks t set reviewer_id = pg_temp.i('person', 1 + (('x' || substr(md5(t.key), 1, 6))::bit(24)::int % 200)) where t.key like 'P95-%' and t.assignee_id <> pg_temp.i('person', 1 + (('x' || substr(md5(t.key), 1, 6))::bit(24)::int % 200));
select pg_temp.compare('odd people');
select what, ms, bound, case when ms > bound then 'OVER' else 'ok' end as verdict from times;
select count(*) as differences from differs;
select * from differs order by 1 limit 20;
select still as left_for_the_night, waiting as of_these_waiting from after_;
do $$
begin
  if exists (select 1 from pg_temp.times where ms > bound) then raise exception '95_who_checks: over a bound'; end if;
  if exists (select 1 from pg_temp.differs) then raise exception '95_who_checks: another answer than the plain way'; end if;
  if (select still <> 50 or waiting <> 0 from pg_temp.after_) then raise exception '95_who_checks: 200 of the 250 tasks should have another checker, those that wait first'; end if;
end $$;
rollback;
