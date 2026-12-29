-- Everybody gets their regular work as tasks (20261229030000_06_recurring_for_everybody, docs/02 F8): who gets it, who checks
-- it, who gets none, nothing twice, who may not write it, and a score for somebody of Finance.
-- The dates are March 2027; the 1st is a Monday. Fictional rows, rolled back.
begin;
select plan(47);
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql as $$ select ('c9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint; res text; col text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    res := 'done ' || c;
  exception when others then
    get stacked diagnostics col = pg_exception_detail;
    res := sqlstate || case when sqlstate = '22023' then ' ' || col || ': ' || sqlerrm else '' end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- A template of the Business Head or the Founder unless said otherwise; more: columns and their values.
create function pg_temp.add(n int, dep text, gives text, person int default null, role_ text default null, brand int default null) returns text language sql as $$
  select format('insert into public.task_templates (id, name, department_id, items, recurrence, gives_to, person_id, for_role, brand_id) values (%L, %L, %L, %L, %L, %L, %L, %L, %L)',
    pg_temp.f(n), 'RE ' || n, pg_temp.dept(dep), '[{"title": "RE task"}]', 'FREQ=WEEKLY;BYDAY=WE', gives, pg_temp.p(person), role_, pg_temp.f(brand)) $$;
-- Who has the tasks of a template: the person, their client, who checks, the day.
create function pg_temp.made(n int) returns text language sql as $$
  select coalesce(string_agg(right(t.assignee_id::text, 2) || coalesce(' ' || b.slug, '') || ' by ' || coalesce(right(t.reviewer_id::text, 2), '-') || ' on ' || to_char(t.due_at at time zone 'Asia/Kolkata', 'DD'),
                             ', ' order by t.assignee_id, b.slug, t.due_at), 'none')
  from public.tasks t left join public.brands b on b.id = t.brand_id where t.template_id = pg_temp.f(n) $$;
create function pg_temp.run(d text default '2027-03-01') returns text language sql as $$ select case when tasks.create_recurring(d::date) >= 0 then '' end $$;

delete from public.holidays where day between '2027-03-01' and '2027-04-30';
update public.task_templates set active = false;
update public.brands set status = 'churned' where account_manager_id is not null;

-- ---- who may write which ----
select is(pg_temp.act(9, pg_temp.add(1, 'social_media', 'person', 10)), 'done 1', 'a Team Lead gives it to somebody of their department');
select is(pg_temp.act(9, pg_temp.add(2, 'social_media', 'person', 13)), '22023 person_id: Choose somebody of this department', 'not to somebody of another one');
select is(pg_temp.act(9, pg_temp.add(2, 'social_media', 'person', 99)), '22023 person_id: Choose somebody of this department', 'and the answer for nobody at all is the same');
select is(pg_temp.act(9, pg_temp.add(3, 'social_media', 'role', null, 'employee')), 'done 1', 'nor more than the department with a role');
select is(pg_temp.act(9, pg_temp.add(2, null, 'role', null, 'finance')), '42501', 'nothing for the whole company');
select is(pg_temp.act(9, pg_temp.add(2, 'finance', 'role', null, 'finance')), '42501', 'nor for another department');
select is(pg_temp.act(9, pg_temp.add(2, 'social_media', 'brand_managers')), '22023 gives_to: Only the Business Head and the Founder give work to every Account Manager', 'nor for the Account Managers');
select is((select string_agg(n || '=' || left(pg_temp.act(n, pg_temp.add(500 + n, null, 'role', null, 'finance')), 6), ' ' order by n) from generate_series(1, 14) n),
  '1=done 1 2=done 1 3=42501 4=42501 5=42501 6=42501 7=42501 8=42501 9=42501 10=42501 11=42501 12=42501 13=42501 14=42501', 'the whole company: the Founder and the Business Head only');
update public.task_templates set active = false where id in (pg_temp.f(501), pg_temp.f(502));
select is(pg_temp.act(9, format('update public.task_templates set gives_to = %L, person_id = null where id = %L', 'brand_managers', pg_temp.f(1))),
  '22023 gives_to: Only the Business Head and the Founder give work to every Account Manager', 'a change is asked as well');
select is(pg_temp.act(2, pg_temp.add(2, null, 'person')), '22023 person_id: Choose who gets the tasks', 'a person without a name');
select is(pg_temp.act(2, pg_temp.add(2, null, 'role')), '22023 for_role: Choose the role', 'a role without a role');
select is(pg_temp.act(2, pg_temp.add(2, 'finance', 'lead', 13)), '22023 gives_to: Name a person only with "person", and a role only with "role"', 'a person beside the lead');
select throws_ok(pg_temp.add(2, 'finance', 'lead', 13), '23514', null, 'the table refuses that from everybody');

-- ---- who gets it, and who checks ----
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select pg_temp.p(n), 're' || n || '@kigantoglobal.test', 'RE ' || n, r::public.app_role, d.unit_id, d.id, pg_temp.p(m), s::public.employment_status, j::date, now() - interval '60 days'
from (values (41, 'employee', 'social_media', 9, 'active', '2027-03-04'), (42, 'employee', 'social_media', 9, 'exited', '2024-01-01'), (43, 'employee', 'social_media', 9, 'on_leave', '2024-01-01'),
             (44, 'employee', 'social_media', 9, 'active', '2024-01-01'), (45, 'employee', 'seo', 9, 'active', '2024-01-01'), (46, 'account_manager', 'account_management', 5, 'active', '2024-01-01')) v(n, r, c, m, s, j)
join public.departments d on d.code = v.c;
insert into public.leave_requests (person_id, kind, from_date, to_date, status) values (pg_temp.p(44), 'casual', '2027-03-02', '2027-03-03', 'approved'), (pg_temp.p(10), 'casual', '2027-03-03', '2027-03-03', 'pending');
insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  (pg_temp.f(61), 're-one', 'RE one', 'client', 'active', pg_temp.p(8)), (pg_temp.f(62), 're-two', 'RE two', 'client', 'notice', pg_temp.p(8)), (pg_temp.f(63), 're-rest', 'RE rest', 'client', 'paused', pg_temp.p(8)),
  (pg_temp.f(64), 're-new', 'RE new', 'client', 'onboarding', pg_temp.p(8)), (pg_temp.f(65), 're-own', 'RE own', 'internal', 'active', pg_temp.p(8)), (pg_temp.f(66), 're-six', 'RE six', 'client', 'active', pg_temp.p(46)),
  (pg_temp.f(67), 're-over', 'RE over', 'client', 'active', pg_temp.p(46));
insert into public.contracts (brand_id, pricing_model, status, start_on, end_on) values (pg_temp.f(67), 'retainer', 'ended', '2025-01-01', '2026-01-01');
select is(pg_temp.act(2, pg_temp.add(n, d, g, p, r)), 'done 1', 'the Business Head writes ' || g || coalesce(' ' || r, '') || coalesce(' ' || d, ''))
from (values (10, null, 'role', null, 'finance'), (11, null, 'brand_managers', null, null), (12, null, 'person', 3, null), (13, 'social_media', 'lead', null, null), (14, 'finance', 'lead', null, null),
             (15, 'seo', 'role', null, 'sales_exec'), (16, null, 'person', 2, null), (17, null, 'person', 1, null)) v(n, d, g, p, r);
insert into public.task_templates (id, name, items, recurrence, gives_to, for_role)
select pg_temp.f(20 + row_number() over (order by r)::int), 'RE role ' || r, '[{"title": "RE task"}]', 'FREQ=WEEKLY;BYDAY=WE', 'role', r::public.app_role
from unnest('{hr,operations_head,sales_exec,sales_head,sales_ops,talent}'::text[]) r;
select pg_temp.run();
select is(pg_temp.made(1), '10 by 09 on 03', 'one person: they get it, their Team Lead checks it; leave that nobody approved yet changes nothing');
select is(pg_temp.made(3), '10 by 09 on 03', 'a role in a department: not who starts later, has left, is on leave, or works elsewhere');
select is(pg_temp.made(10), '13 by 02 on 03', 'a role in the company: Finance, checked by the Business Head');
select is(pg_temp.made(11), '08 re-one by 02 on 03, 08 re-two by 02 on 03, 46 re-six by 02 on 03',
  'the Account Manager of each client: one task a client with the client on it; none for a client who rests, is new or has no contract any more, nor for our own brand');
select is(pg_temp.made(12), '03 by 02 on 03', 'a head: checked by their manager');
select is(pg_temp.made(13), '09 by - on 03', 'the lead as before: no reviewer, whoever gets it from them has one');
select is(pg_temp.made(14), '13 by 02 on 03', 'a lead who hands nothing on has their manager');
select is(pg_temp.made(15), 'none', 'a role nobody has there: none');
select is(pg_temp.made(16), '02 by 01 on 03', 'the Business Head, when a template names them: checked by the Founder');
select is(pg_temp.made(17), '01 by - on 03', 'the Founder has nobody above: no reviewer');
select is((select string_agg(pg_temp.made(20 + n), ' | ' order by n) from generate_series(1, 6) n),
  '11 by 02 on 03 | 04 by 02 on 03 | 06 by 05 on 03 | 05 by 02 on 03 | 07 by 05 on 03 | 12 by 11 on 03',
  'Sales and Sales Operations by the Head of Sales, Talent by HR; HR, the Operations Head and the Head of Sales by the Business Head');
select is((select string_agg(distinct d.code, ' ' order by d.code) from public.tasks t join public.departments d on d.id = t.department_id
           where t.template_id in (pg_temp.f(10), pg_temp.f(11), pg_temp.f(12)) and t.unit_id = d.unit_id), 'account_management finance management', 'in their own department; a head without one under Management');
select is_empty($$ select t.id from public.tasks t where t.template_id::text like 'c9000000%' and t.reviewer_id is not null
  and not private.can_be_task_reviewer(t.reviewer_id, t.assignee_id, t.department_id, t.brand_id) $$, 'every reviewer is one the rules accept');

-- ---- nothing twice ----
create temp table first_run as select t.id from public.tasks t;
select is(tasks.create_recurring('2027-03-01'), 0, 'a second run the same night makes nothing');
update public.brands set account_manager_id = pg_temp.p(46) where id = pg_temp.f(61);
update public.task_templates set gives_to = 'person', person_id = pg_temp.p(10), for_role = null where id = pg_temp.f(3);
update public.task_templates set gives_to = 'role', for_role = 'employee', person_id = null where id = pg_temp.f(1);
select is(tasks.create_recurring('2027-03-01'), 0, 'nor another Account Manager, nor a template that names the same people in another way');
select pg_temp.run('2027-03-03');
select is(pg_temp.made(11), '08 re-one by 02 on 03, 08 re-two by 02 on 03, 08 re-two by 02 on 10, 46 re-one by 02 on 10, 46 re-six by 02 on 03, 46 re-six by 02 on 10', 'the next week goes to the new Account Manager');
select is(pg_temp.made(1), '10 by 09 on 03, 10 by 09 on 10, 41 by 09 on 10, 44 by 09 on 10', 'who has started or is back gets the next one; who is on long leave or gone does not');
-- Somebody leaves the department: the Team Lead's template gives them nothing more.
update public.people set department_id = pg_temp.dept('seo') where id = pg_temp.p(10);
select pg_temp.run('2027-03-10');
select is(pg_temp.made(3), '10 by 09 on 03, 10 by 09 on 10', 'somebody who left the department gets nothing more from its template');
update public.people set department_id = pg_temp.dept('social_media') where id = pg_temp.p(10);

-- ---- one person and one client ----
insert into public.task_templates (id, name, department_id, items, recurrence, gives_to, person_id, brand_id, updated_by)
values (pg_temp.f(30), 'RE client', pg_temp.dept('social_media'), '[{"title": "RE client"}]', 'FREQ=WEEKLY;BYDAY=WE', 'person', pg_temp.p(10), pg_temp.f(66), pg_temp.p(9));
select pg_temp.run('2027-03-15');
select is(pg_temp.made(30) || ' / ' || (select x.body from public.notifications x where x.recipient_id = pg_temp.p(9) and x.title = 'Recurring work stopped: RE client'),
  'none / Nothing is created from Wed 17 Mar 2027 on: Jai T. does not have this client. Choose another client or another person.', 'a client this person does not have: none, and the lead of the department is told');

-- ---- the page ----
create function pg_temp.page(n int, t int) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(r.person || ' by ' || coalesce(r.checker, '-') || coalesce(' ' || r.brands, ''), ', ' order by r.person) into res from public.recurring_people() r where r.template_id = pg_temp.f(t);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(res, 'none');
end $$;
select is(array[pg_temp.page(2, 11), pg_temp.page(8, 11), pg_temp.page(2, 13), pg_temp.page(2, 17), pg_temp.page(2, 15)],
  array['Harish T. by Bharat T. 1, RE 46 by Bharat T. 2', 'Harish T. by Bharat T. 1, RE 46 by Bharat T. 0', 'Isha T. by Chitra T.', 'Asha T. by -', 'none'],
  'who gets it and who checks it; an Account Manager reads no number of clients that are not theirs');
select is(array[pg_temp.page(13, 1), pg_temp.page(10, 14)], '{none,none}'::text[], 'nothing about the work of another department');

-- ---- the import ----
create function pg_temp.load(who int, n int, cells text[]) returns text language plpgsql as $$
declare
  j jsonb;
begin
  insert into public.imports (id, sheet, file_name, created_by) values (pg_temp.f(n), 'task_templates', 'task_templates.csv', pg_temp.p(who));
  foreach n in array array[n, n] loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    j := public.import_rows(pg_temp.f(n), '{name,department_code,items,recurrence,gives_to,person_work_email,for_role,brand_slug,instructions,due_time,starts_on}',
      jsonb_build_array(jsonb_build_object('row', 2, 'values', to_jsonb(cells))), j is not null);
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    exit when j ->> 'status' <> 'ready';
  end loop;
  return coalesce(j -> 'errors' -> 0 ->> 'message', j ->> 'status');
end $$;
select is(array[pg_temp.load(2, 81, array['RE file', 'social_media', '[{"title": "RE file"}]', 'FREQ=DAILY', 'person', 'jai.test@kigantoglobal.test', '', 're-one', 'Do it', '15:00', '2027-03-08']),
    pg_temp.load(2, 82, array['RE file 2', '', '[{"title": "RE file"}]', 'FREQ=DAILY', '', '', '', '', '', '', '']),
    pg_temp.load(2, 83, array['RE file 3', '', '[{"title": "RE file"}]', 'FREQ=DAILY', 'role', '', '', '', '', '', '']),
    pg_temp.load(2, 84, array['RE file 4', 'social_media', '[{"title": "RE file"}]', 'FREQ=DAILY', 'person', 'meera.test@kigantoglobal.test', '', '', '', '', ''])],
  '{applied,applied,"Choose the role","Choose somebody of this department"}'::text[], 'a file says who gets it by the same rules');
select is((select string_agg(concat_ws(' ', t.gives_to, right(t.person_id::text, 2), b.slug, t.instructions, t.due_time, t.starts_on), ' | ' order by t.name) from public.task_templates t left join public.brands b on b.id = t.brand_id where t.name like 'RE file%'),
  'person 10 re-one Do it 15:00:00 2027-03-08 | lead', 'every column arrives; without a word it is the lead');

-- ---- a month of such tasks is a score ----
-- March 2025, as if the job had run every night. Finance hands in what is due by noon, and the Business Head approves an hour later; one
-- comes a day late, one is sent back first.
set local session_replication_role = replica;
delete from public.audit_log;
delete from public.holidays;
update public.settings set value = '"2025-01-01"' where key = 'panel_opened_on';
update public.people set created_at = '2025-01-01', joined_on = '2024-01-01' where id = pg_temp.p(13);
set local session_replication_role = origin;
update public.task_templates set active = false;
insert into public.task_templates (id, name, items, recurrence, gives_to, for_role) values
  (pg_temp.f(40), 'RE weekly', '[{"title": "RE follow up"}]', 'FREQ=WEEKLY;BYDAY=TU', 'role', 'finance'), (pg_temp.f(41), 'RE monthly', '[{"title": "RE invoices"}]', 'FREQ=MONTHLY;BYMONTHDAY=3,20', 'role', 'finance');
do $$ begin for i in 0 .. 29 loop perform tasks.create_recurring('2025-03-01'::date + i); end loop; end $$;
set local session_replication_role = replica;
update public.tasks t set status = 'closed', created_at = t.due_at - interval '7 days', submitted_at = x.at, reviewed_at = x.at, approved_at = x.at + interval '1 hour', closed_at = x.at + interval '1 hour'
from (select id, due_at - interval '6 hours' + case row_number() over (order by due_at) when 1 then interval '1 day' else interval '0' end as at
      from public.tasks where template_id in (pg_temp.f(40), pg_temp.f(41))) x where x.id = t.id;
insert into public.reviews (record_type, record_id, round, reviewer_id, decision, note, decided_at, submitted_at, created_at)
select 'task', t.id, 1, t.reviewer_id, (case row_number() over (order by t.due_at) when 2 then 'changes_requested' else 'approved' end)::public.review_decision, 'RE', t.approved_at, t.submitted_at, t.approved_at
from public.tasks t where t.template_id in (pg_temp.f(40), pg_temp.f(41)) and t.due_at < '2025-03-31';
insert into public.daily_updates (person_id, work_date, completed, submitted_at, is_late, created_at)
select pg_temp.p(13), d.day, 'Fictional', (d.day + time '18:00') at time zone 'Asia/Kolkata', false, (d.day + time '18:00') at time zone 'Asia/Kolkata' from kpi.people_days('2025-03-01', '2025-03-30') d where d.person_id = pg_temp.p(13);
delete from kpi.people_work;
set local session_replication_role = origin;
do $$ begin perform kpi.compute_people('2025-03-30'); end $$;
-- Tuesdays 4, 11, 18, 25; the 3rd and the 20th. 5 of 6 in time, 5 of 6 at once: 25 + 25 + 20 + 16.7.
select is((select format('%s tasks, %s of %s, %s of %s', w.tasks_due, trim_scale(w.on_time_num), w.tasks_due, trim_scale(w.quality_num), trim_scale(w.quality_den)) from kpi.people_work w where w.person_id = pg_temp.p(13) and w.part = 'now'),
  '6 tasks, 5 of 6, 5 of 6', 'what Finance had due in the 30 days');
select is((select s.score || ' ' || cardinality(s.lacks) from kpi.people_work w cross join lateral kpi.person_score(w, true) s where w.person_id = pg_temp.p(13) and w.part = 'now'), '87 0', 'and that is a score');

select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r,
    unnest('{private.recurring_receivers(uuid),private.task_checker(uuid\,uuid\,uuid),private.at_work_on(uuid\,date\,date)}'::text[]) f where has_function_privilege(r, f, 'execute')
  union all select 'anon', 'recurring_people' where has_function_privilege('anon', 'public.recurring_people()', 'execute') $$, 'nobody asks the job''s own questions');
select * from finish();
rollback;
