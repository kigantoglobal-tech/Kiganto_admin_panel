-- P5-L5: the Performance page and the one score per person (user decisions, 28 Dec 2026; docs/02 F19, docs/04 §3).
--   1. how the score is worked out, and when there is none
--   2. who reads one: the Founder, the Business Head and HR, by their own role; nobody else, whatever they cover for
--   3. that it is nowhere else: no column, function, KPI, target, remark, notification or audit entry
--   4. the people of the page, and the sums behind the score: only for who reads the score; leave, days off, the first days
--      and tasks that moved; open and overdue tasks only for who reads the person's work
-- Everything counted happens in March 2025. Fixtures are fictional and rolled back.
begin;
select plan(50);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);
grant select on users to authenticated;
create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p5l5:' || p)::uuid $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
-- One value as that person; the SQLSTATE when it is refused.
create function pg_temp.val(p uuid, q text, p_role text default 'authenticated') returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.id, q), '-'), ' ' order by u.n) from pg_temp.users u $$;

-- =====================================================================================================
-- 1. The score
-- =====================================================================================================
-- tasks due, closure, on time, updates, first reviews; and whether updates are owed.
create function pg_temp.score(t int, cn numeric, cd numeric, o numeric, un numeric, ud numeric, qn numeric, qd numeric, owes boolean default true) returns text language sql as $$
  select coalesce(s.score::text, '-') || ' ' || array_to_string(s.lacks, ',')
  from kpi.person_score(row(pg_temp.i('x'), 'now', '2025-03-01', '2025-03-30', t, cn, cd, o, un, ud, qn, qd, 0, now())::kpi.people_work, owes) s $$;
select is(pg_temp.score(10, 40, 50, 9, 18, 20, 3, 4), '84 ', 'closure 40 of 50 points, 9 of 10 in time, 18 of 20 updates, 3 of 4 first reviews: 24 + 27 + 18 + 15 = 84');
select is(array[pg_temp.score(10, 50, 50, 10, 20, 20, 4, 4), pg_temp.score(10, 0, 50, 0, 0, 20, 0, 4)], '{"100 ","0 "}'::text[], 'all of it is 100; a real nothing is a real 0');
select is(pg_temp.score(10, 40, 50, 9, 0, 0, 3, 4, false), '83 ', 'whoever owes no updates: 24 + 27 + 15 of 80, 82.5');
select is(array[pg_temp.score(4, 40, 50, 4, 18, 20, 3, 4), pg_temp.score(10, 40, 50, 9, 4, 4, 3, 4), pg_temp.score(10, 40, 50, 9, 18, 20, 2, 2), pg_temp.score(0, 0, 0, 0, 0, 0, 0, 0)],
  '{"- tasks","- updates","- reviews","- tasks,updates,reviews"}'::text[], 'too little to go by is no score and says of what: 4 tasks, 4 updates, 2 first reviews, nothing');
select is(pg_temp.score(5, 5, 5, 5, 5, 5, 3, 3), '100 ', 'from 5 tasks, 5 updates and 3 first reviews on there is one');
select is((select s.score from kpi.person_score(null, true) s), null, 'somebody no night has counted yet: none');

-- =====================================================================================================
-- 2. Who reads one
-- =====================================================================================================
-- Every seeded person has enough to be scored; a second Business Head and a second HR person too.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, employment_status, created_at) values
  (pg_temp.i('bh2'), pg_temp.i('bh2'), 'p5l5.bh2@kigantoglobal.test', 'Second Business Head', 'business_head', (select id from public.business_units where code = 'management'), 'active', now() - interval '99 days'),
  (pg_temp.i('hr2'), pg_temp.i('hr2'), 'p5l5.hr2@kigantoglobal.test', 'Second HR', 'hr', (select id from public.business_units where code = 'shared'), 'active', now() - interval '99 days');
insert into kpi.people_work (person_id, part, from_day, to_day, tasks_due, closure_num, closure_den, on_time_num, updates_num, updates_den, quality_num, quality_den, unknown)
select p.id, w.part, '2025-03-01', '2025-03-30', 10, 40, 50, w.o, 18, 20, 3, 4, 0
from public.people p cross join (values ('now', 9), ('before', 8)) w(part, o) where p.employment_status <> 'exited';

create function pg_temp.scored(p uuid) returns text[] language sql as $$
  select array(select x.role || ' ' || x.n from (
    select p.role::text as role, count(*) as n
    from jsonb_array_elements(pg_temp.val($1, 'select public.performance_scores() -> ''people''')::jsonb) e
    join public.people p on p.id = (e ->> 'id')::uuid where (e ->> 'score')::int > 0 group by p.role) x order by 1) $$;
create function pg_temp.all_but(p_roles text[]) returns text[] language sql as $$
  select array(select p.role || ' ' || count(*) from public.people p where p.employment_status <> 'exited' and p.role::text <> all (p_roles) group by p.role order by p.role::text) $$;

select is(pg_temp.values_of('select (public.performance_scores() is not null)::text'), 'true true false false false false false false false false true false false false',
  'the Founder, the Business Head and HR; not the heads, the Team Lead, the Account Manager, the person, Finance, Talent or the Portal Admin');
select is(pg_temp.scored(pg_temp.u('founder')), pg_temp.all_but('{founder,portal_admin}'), 'the Founder reads everybody''s, HR''s and the Business Head''s too; the Founder has none');
select is(pg_temp.scored(pg_temp.u('bh')), pg_temp.all_but('{founder,portal_admin,business_head}'), 'the Business Head reads HR''s, and no Business Head''s: not their own, not another one''s');
select is(pg_temp.scored(pg_temp.u('hr')), pg_temp.all_but('{founder,portal_admin,business_head,hr}'), 'HR reads no Business Head''s and no HR person''s');
select is((select count(*)::int from pg_temp.users u where pg_temp.val(u.id, 'select public.performance_scores()::text') like '%' || u.id || '%'), 0, 'nobody finds themself in it');
select is(pg_temp.val(pg_temp.u('founder'), format('select e.value - ''lacks'' from jsonb_array_elements(public.performance_scores() -> ''people'') e where e.value ->> ''id'' = %L', pg_temp.u('emp')))::jsonb,
  jsonb_build_object('id', pg_temp.u('emp'), 'score', 84, 'before', 81), 'the score, and the one of the 30 days before for the trend');
select is(pg_temp.val(pg_temp.u('hr'), 'select public.performance_scores() -> ''rule''')::jsonb, kpi.score_rule(), 'the shares and the least numbers come with it');

-- Whoever stands in, covers, is above the person or has a grant reads no score.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.u(f), pg_temp.u(t), current_date - 1, current_date + 5, '{approvals,remarks,alerts}'
from (values ('founder', 'dmh'), ('bh', 'oh'), ('hr', 'tl'), ('bh', 'fin'), ('hr', 'emp')) v(f, t);
insert into public.access_grants (person_id, scope_type, scope_id, granted_by)
select pg_temp.u('tl'), 'unit', u.id, pg_temp.u('founder') from public.business_units u;
update public.people set manager_id = pg_temp.u('tl') where id = pg_temp.u('emp');
select is(pg_temp.values_of('select (public.performance_scores() is not null)::text'), 'true true false false false false false false false false true false false false',
  'a cover for the Founder, the Business Head or HR, a grant for every unit and being the manager change nothing');
select is(pg_temp.val(pg_temp.i('nobody'), 'select public.performance_scores()::text'), null, 'an account without a person: nothing');
select is(array[pg_temp.val(null, 'select public.performance_scores()::text', 'anon'), pg_temp.val(null, 'select count(*)::text from public.performance_people()', 'anon')], '{42501,42501}'::text[], 'not signed in: refused');
-- A person who changes role loses it at once.
update public.people set role = 'talent' where id = pg_temp.i('hr2');
select is(pg_temp.val(pg_temp.i('hr2'), 'select public.performance_scores()::text'), null, 'HR of yesterday reads none today');
update public.people set role = 'hr' where id = pg_temp.i('hr2');

-- =====================================================================================================
-- 3. Nowhere else
-- =====================================================================================================
select is(pg_temp.values_of('select count(*)::text from kpi.people_work'), btrim(repeat('42501 ', 14)), 'the sums behind it: closed to all 14, the Founder too');
select is(array(select r.rolname::text from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
                and (has_table_privilege(r.rolname, 'kpi.people_work', 'select, insert, update, delete') or has_schema_privilege(r.rolname, 'kpi', 'usage')
                     or has_function_privilege(r.rolname, 'kpi.person_score(kpi.people_work, boolean)', 'execute') or has_function_privilege(r.rolname, 'kpi.compute_people(date)', 'execute')
                     or has_function_privilege(r.rolname, 'private.reads_score_of(uuid, public.app_role)', 'execute'))), '{}'::text[],
  'no role of the API has a right on the sums, the formula or the rule');
select is(array(select p.pronamespace::regnamespace || '.' || p.proname from pg_proc p
                where (p.prosrc ~ 'person_score|people_work' or p.prosrc ~ 'performance_scores') and p.pronamespace::regnamespace::text not in ('pg_catalog') and p.pronamespace <> pg_my_temp_schema() order by 1),
  '{kpi.compute_people,public.performance_people,public.performance_scores}'::text[],
  'no other function reads it: no export, alert, digest, notification, search, review or home tile');
select ok(pg_get_functiondef('public.performance_people()'::regprocedure) !~* 'person_score|order by [^\n]*(num|den)', 'the page of the people does not touch the score, nor comes in an order that tells one');
select is(array(select a.parameter_name::text from information_schema.parameters a where a.specific_schema = 'public' and a.specific_name like 'performance_people%' and a.parameter_name ~ 'score|rank|below|before|trend'),
  '{}'::text[], 'and have no column that says so');
select is(array(select c.table_schema || '.' || c.table_name || '.' || c.column_name from information_schema.columns c
                where c.table_schema in ('public', 'kpi', 'private', 'alerts', 'audit', 'delivery', 'threads') and c.column_name ~ 'score' order by 1),
  '{public.creators.internal_score,public.creators_public.internal_score,public.performance_reviews.score,public.reviews.score}'::text[], 'no table keeps it: the scores there are of creators, and what a reviewer gives a piece of work or writes in a review');
select is((select count(*)::int from public.kpi_definitions d where d.code ~* 'score|perf' or d.name ~* 'score'), 0, 'it is no KPI, so it has no measurement, target, weight or tile');
select is(pg_temp.val(pg_temp.u('founder'), format('select public.set_kpi_target(''SCORE'', ''person'', %L, current_date, 75, null, null)::text', pg_temp.u('emp'))) ~ '^[0-9A-Z]{5}$', true, 'nobody sets a target for it, the Founder neither');
select is(pg_temp.val(pg_temp.u('founder'), format($q$insert into public.threads (record_type, record_id, page_key, type, anchor) values ('kpi', %L, 'performance', 'question', 'kpi:SCORE') returning id::text$q$, pg_temp.u('emp'))) ~ '^[0-9A-Z]{5}$', true,
  'nor hangs a remark on it, which the person would read');

-- Whoever may not read a score gets the same answers whatever it is.
create function pg_temp.seen(p uuid) returns text language sql as $$
  select md5(concat_ws('|', pg_temp.val(p, 'select public.performance_scores()::text'), pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.kpi_measurements x'),
    pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.kpi_targets x'), pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.my_alerts() x'),
    pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.audit_log x'), pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.notifications x'),
    pg_temp.val(p, 'select string_agg(x::text, ''|'') from public.performance_people() x'))) $$;
create temp table before_ as select u.who, pg_temp.seen(u.id) as seen from pg_temp.users u;
create temp table log_ as select count(*) as n from public.audit_log;
update kpi.people_work set closure_num = 1;
select is(array(select b.who from before_ b join pg_temp.users u using (who) where pg_temp.seen(u.id) is distinct from b.seen order by u.n), '{founder,bh,hr}'::text[],
  'everybody''s score falls from 84 to 61: only the three see any difference, in whatever they read');
select is((select count(*) from public.audit_log), (select n from log_), 'and the audit log says nothing of it');

-- =====================================================================================================
-- 4. The people of the page
-- =====================================================================================================
-- What each of the 16 gets of each person: the sums, and the formula put on them, as an outsider could do it.
update kpi.people_work w set closure_num = 10 + x.n, on_time_num = x.n % 11, updates_num = x.n % 21, quality_num = x.n % 5
from (select person_id, (row_number() over (order by person_id))::int as n from kpi.people_work where part = 'now') x where w.person_id = x.person_id and w.part = 'now';
create temp table callers as select who, id from pg_temp.users union all select v, pg_temp.i(v) from unnest('{bh2,hr2}'::text[]) v;
create temp table got_ as
  select c.who, p.id as person, p.role, (r ->> 'open_now') is not null as tasks,
         num_nonnulls(r ->> 'tasks_due', r ->> 'closure_num', r ->> 'closure_den', r ->> 'on_time_num', r ->> 'updates_num', r ->> 'updates_den', r ->> 'quality_num', r ->> 'quality_den', r ->> 'unknown') as sums,
         (select s.score from kpi.person_score(row(p.id, 'now', null, null, r ->> 'tasks_due', r ->> 'closure_num', r ->> 'closure_den', r ->> 'on_time_num', r ->> 'updates_num', r ->> 'updates_den',
            r ->> 'quality_num', r ->> 'quality_den', 0, now())::kpi.people_work, (r ->> 'owes_updates')::boolean) s) as worked_out,
         (select s.score from kpi.people_work w cross join lateral kpi.person_score(w, p.daily_update_required) s where w.person_id = p.id and w.part = 'now') as score,
         case c.who when 'founder' then p.role not in ('founder', 'portal_admin') when 'bh' then p.role not in ('founder', 'portal_admin', 'business_head')
                    when 'bh2' then p.role not in ('founder', 'portal_admin', 'business_head') when 'hr' then p.role not in ('founder', 'portal_admin', 'business_head', 'hr')
                    when 'hr2' then p.role not in ('founder', 'portal_admin', 'business_head', 'hr') else false end as may
  from callers c cross join lateral jsonb_array_elements(coalesce(pg_temp.val(c.id, 'select jsonb_agg(x) from public.performance_people() x')::jsonb, '[]')) r
  join public.people p on p.id = (r ->> 'person_id')::uuid;
select is_empty('select who, person, role, worked_out from got_ where not may and (sums > 0 or worked_out is not null)',
  'for every role and every person: whoever may not read a score gets none of the sums it is made of');
select is_empty('select who, person from got_ where may and (sums <> 9 or worked_out is distinct from score or score is null)', 'whoever may gets all of them, and they make the score');
select cmp_ok((select count(*) from got_ where not may), '>=', 8::bigint, 'and there are such rows: people of the heads, the Head of Sales, the Team Lead; the Business Heads and HR among themselves');
select is_empty('select who, person from got_ where tasks is distinct from (who not in (''hr'', ''hr2'') or pg_temp.val((select id from callers c where c.who = got_.who), format(''select public.can_see_person_work(%L)::text'', person)) = ''true'')',
  'open and overdue tasks: for everybody of whom the caller reads the work; for HR of nobody else');
select is_empty($q$ select g.who, g.person from got_ g where g.tasks and pg_temp.val((select id from callers c where c.who = g.who),
    format('select x.open_now || '' '' || x.overdue_now from public.performance_people() x where x.person_id = %L', g.person)) is distinct from pg_temp.val((select id from callers c where c.who = g.who),
    format('select count(*) || '' '' || count(*) filter (where t.due_at < now()) from public.tasks t where t.assignee_id = %L and t.status not in (''draft'', ''approved'', ''closed'', ''cancelled'')', g.person)) $q$,
  'the numbers are those of the tasks the caller can open');
-- The people of the scorecards, without oneself, the Founder and the Portal Admin.
select is((select string_agg(coalesce(pg_temp.val(u.id, $q$
    select ((select coalesce(array_agg(x.person_id order by x.person_id), '{}') from public.performance_people() x)
            = (select coalesce(array_agg(p.id order by p.id), '{}') from public.people p where p.employment_status <> 'exited' and p.role not in ('founder', 'portal_admin')
                 and p.id <> public.current_person_id() and public.can_see_kpi_scope('person', p.id)))::text$q$), '-'), ' ' order by u.n) from pg_temp.users u where u.who in ('founder', 'bh', 'hr')),
  'true true true', 'the three: everybody whose scorecard they may open');
create temp table reach as
  select u.who, u.n, (select count(*) from public.people p where p.employment_status <> 'exited' and p.role not in ('founder', 'portal_admin') and p.id <> u.id
                        and pg_temp.val(u.id, format('select public.can_see_kpi_scope(''person'', %L)::text', p.id)) = 'true') as n_may
  from pg_temp.users u;
select is(pg_temp.values_of('select count(*)::text from public.performance_people()'), (select string_agg(n_may::text, ' ' order by n) from reach), 'and all 14 roles: neither more nor fewer people than their scorecards');
select is(pg_temp.val(pg_temp.u('emp'), 'select count(*)::text from public.performance_people()'), '0', 'an employee sees nobody there');
select is((select array_agg(x.n order by x.o) = array_agg(x.n order by x.n, x.id) from (
    select e.value ->> 'name' as n, (e.value ->> 'person_id')::uuid as id, e.ordinality as o
    from jsonb_array_elements(pg_temp.val(pg_temp.u('tl'), 'select jsonb_agg(x) from public.performance_people() x')::jsonb) with ordinality e) x), true, 'they come by name');

-- March 2025. The 4th to the 6th: ann is on leave the 4th; the 5th is a holiday; bob works Monday to Friday; cat joined the
-- 12th; everybody was added on 1 January but dan, added on 20 March. The panel opened on 3 March.
set local session_replication_role = replica;
delete from public.audit_log;
delete from public.holidays;
delete from kpi.people_work;
insert into public.holidays (day, name) values ('2025-03-05', 'Fictional holiday');
update public.settings set value = '"2025-03-03"' where key = 'panel_opened_on';
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status, joined_on, working_days, daily_update_required, created_at)
select pg_temp.i(c), 'p5l5.' || c || '@kigantoglobal.test', 'Perf ' || c, r::public.app_role, d.unit_id, d.id, 'active', j::date, w::int[], true, pg_temp.at(a)
from (values ('ann', 'employee', '2024-01-01', '{1,2,3,4,5,6}', '01-01 09:00'), ('bob', 'team_lead', '2024-01-01', '{1,2,3,4,5}', '01-01 09:00'),
             ('cat', 'account_manager', '2025-03-12', '{1,2,3,4,5,6}', '01-01 09:00'), ('dan', 'hr', '2024-01-01', '{1,2,3,4,5,6}', '03-20 09:00')) v(c, r, j, w, a)
join public.departments d on d.code = 'social_media';
insert into public.leave_requests (id, person_id, kind, from_date, to_date, status, created_at)
values (pg_temp.i('L'), pg_temp.i('ann'), 'casual', '2025-03-04', '2025-03-04', 'approved', pg_temp.at('02-20 10:00'));
create function pg_temp.task(p_key text, p_who text, p_due text, p_done text) returns void language sql as $$
  insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, effort, status, due_at, submitted_at, approved_at, created_at)
  values (pg_temp.i(p_key), 'P5L5-' || p_key, 'Perf ' || p_key, (select id from public.departments where code = 'social_media'), pg_temp.u('bh'), pg_temp.i(p_who), 's', case when p_done is null then 'in_progress' else 'approved' end::public.task_status,
          pg_temp.at(p_due), pg_temp.at(p_done), pg_temp.at(p_done), pg_temp.at('01-02 10:00')) $$;
select pg_temp.task(k, w, d, x) from (values
  ('A1', 'ann', '03-06 18:30', '03-06 10:00'),   -- in time
  ('A2', 'ann', '03-07 18:30', null),            -- open
  ('A3', 'ann', '03-04 18:30', null),            -- due on her leave
  ('A4', 'ann', '03-05 18:30', null),            -- due on the holiday
  ('A5', 'ann', '03-09 18:30', null),            -- a Sunday
  ('A6', 'ann', '02-28 18:30', null),            -- before the panel opened
  ('B1', 'bob', '03-08 18:30', null),            -- his Saturday
  ('B2', 'bob', '03-10 18:30', '03-10 18:30'),   -- to the minute
  ('C1', 'cat', '03-11 18:30', null),            -- the day before she joined
  ('C2', 'cat', '03-13 18:30', '03-14 10:00'),   -- a day late
  ('D1', 'dan', '03-20 18:30', null),            -- the day he was added
  ('D2', 'dan', '03-21 18:30', null),
  ('M1', 'bob', '03-11 18:30', '03-12 10:00'),   -- ann's until the 10th, then his: his, late
  ('M2', 'bob', '03-12 18:30', '03-14 10:00')    -- ann's when it was due, his since the 13th: hers, late
) v(k, w, d, x);
insert into public.audit_log (at, actor_id, action, table_name, record_id, before, after)
select pg_temp.at(a), pg_temp.u('bh'), 'update', 'tasks', t.id, to_jsonb(t) || jsonb_build_object('assignee_id', pg_temp.i('ann'), 'status', 'in_progress', 'submitted_at', null, 'approved_at', null), to_jsonb(t)
from public.tasks t join (values ('M1', '03-10 12:00'), ('M2', '03-13 12:00')) v(k, a) on t.id = pg_temp.i(v.k);
insert into public.daily_updates (person_id, work_date, completed, submitted_at, is_late, created_at)
select pg_temp.i('ann'), d::date, 'Fictional', pg_temp.at(to_char(d, 'MM-DD') || ' 18:00'), false, pg_temp.at(to_char(d, 'MM-DD') || ' 18:00')
from generate_series('2025-03-03'::date, '2025-03-29'::date, interval '1 day') d where d::date in ('2025-03-03', '2025-03-06', '2025-03-07');
set local session_replication_role = origin;

create function pg_temp.sums(p text, p_part text default 'now') returns text language sql stable as $$
  select format('tasks %s closure %s/%s on time %s updates %s/%s', w.tasks_due, trim_scale(w.closure_num), trim_scale(w.closure_den), trim_scale(w.on_time_num), trim_scale(w.updates_num), trim_scale(w.updates_den))
  from kpi.people_work w where w.person_id = pg_temp.i(p) and w.part = p_part $$;
do $$ begin perform kpi.compute_people('2025-03-30'); end $$;
select is((select bool_and(w.from_day = '2025-03-01' and w.to_day = '2025-03-30') from kpi.people_work w where w.part = 'now')
          and (select bool_and(w.from_day = '2025-01-30' and w.to_day = '2025-02-28') from kpi.people_work w where w.part = 'before'), true, 'the 30 days that end on the day, and the 30 before');
-- ann: A1 kept, A2 and M2 not. Days owed: 3 to 29 March, Monday to Saturday (24), less the holiday and her leave.
select is(pg_temp.sums('ann'), 'tasks 3 closure 2/6 on time 1 updates 3/22', 'leave, a holiday, a Sunday and the time before the panel opened are in neither sum; the task she had when it was due is hers');
-- bob: B2 kept, M1 late. Monday to Friday: 3 to 28 March (20), less the holiday.
select is(pg_temp.sums('bob'), 'tasks 2 closure 2/4 on time 1 updates 0/19', 'a day off counts for nothing; a task that came to him before it was due is his, to the minute is in time');
select is(pg_temp.sums('cat'), 'tasks 1 closure 0/2 on time 0 updates 0/16', 'nothing before the joining day');
select is(pg_temp.sums('dan'), 'tasks 1 closure 0/2 on time 0 updates 0/8', 'nor on the day somebody was added');
select is(pg_temp.sums('ann', 'before'), 'tasks 0 closure 0/0 on time 0 updates 0/0', 'nor before the panel opened: nothing to compare with, so no trend');
select is(array[(select r.numerator || '/' || r.denominator from kpi.emp_01('2025-03-01', '2025-03-30') r where r.subject_id = pg_temp.i('ann')),
                (select r.numerator || '/' || r.denominator from kpi.emp_02('2025-03-01', '2025-03-30') r where r.subject_id = pg_temp.i('ann')),
                (select r.numerator || '/' || r.denominator from kpi.emp_04('2025-03-01', '2025-03-30') r where r.subject_id = pg_temp.i('ann'))], '{2/6,1/3,3/22}'::text[],
  'the KPIs EMP-01, EMP-02 and EMP-04 of an employee count the same');
select is_empty($$ (select f.person_ids[1], count(*) from unnest(kpi.delivery_update_facts('2025-03-01', '2025-03-30')) f group by 1)
                   except (select d.person_id, count(*) from kpi.people_days('2025-03-01', '2025-03-30') d where d.owes_update group by 1) $$,
  'the days a person works are the days that owe an update, by one rule');
select is((select s.score from kpi.people_work w cross join lateral kpi.person_score(w, true) s where w.person_id = pg_temp.i('ann') and w.part = 'now'), null, 'three tasks: no score yet, not a low one');
select is(kpi.compute_people('2025-03-30'), (select count(*)::int from kpi.people_work), 'a second run writes the same rows');
select is((kpi.compute_all('2025-03-30') -> 'failures')::text, '[]', 'the nightly run works them out as well');

-- Now: overdue and open, today's update and the review, as numbers and states.
update public.tasks set status = 'cancelled' where assignee_id = pg_temp.u('emp');
insert into public.tasks (key, title, department_id, assigned_by, assignee_id, status, due_at)
select 'P5L5-N' || n, 'Secret title ' || n, (select id from public.departments where code = 'social_media'), pg_temp.u('bh'), pg_temp.u('emp'), s::public.task_status, now() + make_interval(days => d)
from (values (1, 'in_progress', -2), (2, 'blocked', -1), (3, 'assigned', 3), (4, 'closed', -3), (5, 'draft', -3)) v(n, s, d);
select is(pg_temp.val(pg_temp.u('bh'), format('select x.overdue_now || '' of '' || x.open_now || '' '' || (x::text like ''%%Secret%%'')::text from public.performance_people() x where x.person_id = %L', pg_temp.u('emp')))
  || pg_temp.val(pg_temp.u('hr'), format('select coalesce(x.overdue_now, x.open_now) is null from public.performance_people() x where x.person_id = %L', pg_temp.u('emp'))),
  '2 of 3 falsetrue', 'overdue and open now, counted, without a title; HR, who reads no tasks, gets no number instead of a 0');
select is(pg_temp.val(pg_temp.u('hr'), format('select x.update_today in (''sent'', ''missing'', ''not_due'') and x.name is not null from public.performance_people() x where x.person_id = %L', pg_temp.u('emp'))),
  'true', 'and whether today''s update is in');

select * from finish();
rollback;
