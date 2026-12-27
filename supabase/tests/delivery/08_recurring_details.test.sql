-- Recurring work with a client, instructions, a due time and a first day (20261227060000_06_recurring_details, docs/02 F8).
-- The dates are March 2027; the 1st is a Monday. Fictional rows, rolled back.
begin;
select plan(37);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql as $$ select ('c6000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
-- What a statement answers to this person: "done <rows>", or the code, the column and the words of a refusal.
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
create function pg_temp.stops(n int) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(right(s.template_id::text, 2) || ' ' || coalesce(s.reason, '-') || ' ' || coalesce(s.last_day::text, '-'), ', ' order by s.template_id)
    into res from public.recurring_stops() s;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(res, 'none');
end $$;
-- The tasks of a template: day and time in India.
create function pg_temp.made(n int) returns text language sql as $$
  select coalesce(string_agg(to_char(t.due_at at time zone 'Asia/Kolkata', 'DD HH24:MI'), ', ' order by t.due_at), 'none')
  from public.tasks t where t.template_id = pg_temp.f(n) $$;
create function pg_temp.told(n int) returns text language sql as $$
  select count(*)::text from public.notifications x where x.recipient_id = pg_temp.p(n) and x.title like 'Recurring work stopped: RD %' $$;

-- Clients: 1 the Team Lead (9) has, 2 nobody of the department has, 3 left, 4 on notice with a last day.
insert into public.brands (id, slug, name, status, account_manager_id) values
  (pg_temp.f(1), 'rd-own', 'RD own', 'active', pg_temp.p(8)), (pg_temp.f(2), 'rd-other', 'RD other', 'active', pg_temp.p(8)),
  (pg_temp.f(3), 'rd-left', 'RD left', 'churned', pg_temp.p(8)), (pg_temp.f(4), 'rd-notice', 'RD notice', 'notice', pg_temp.p(8));
insert into public.brand_members (brand_id, person_id, role_on_brand) select pg_temp.f(b), pg_temp.p(9), 'team_lead' from unnest('{1,3,4}'::int[]) b;
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on)
select pg_temp.f(40), pg_temp.f(4), (enum_range(null::public.pricing_model))[1], 'active', '2026-01-01', '2027-03-04';
delete from public.holidays where day between '2027-03-01' and '2027-03-31';
insert into public.holidays (day, name) values ('2027-03-03', 'RD holiday');
update public.task_templates set active = false;

-- ---- when it is saved ----
create function pg_temp.add(n int, brand int, more text default 'null') returns text language sql as $$
  select format('insert into public.task_templates (id, name, department_id, items, recurrence, brand_id, due_time) values (%L, %L, %L, %L, %L, %L, %s)',
    pg_temp.f(n), 'RD ' || n, pg_temp.dept('social_media'), '[{"title": "RD task"}]', 'FREQ=DAILY', pg_temp.f(brand), more) $$;
select is(pg_temp.act(9, pg_temp.add(10, 1)), 'done 1', 'the Team Lead names a client they have');
select is(pg_temp.act(9, pg_temp.add(11, 2)), '22023 brand_id: Choose a client you work for', 'not one they do not have');
select is(pg_temp.act(9, pg_temp.add(11, 99)), '22023 brand_id: Choose a client you work for', 'and the answer for one that does not exist is the same');
select is(pg_temp.act(9, pg_temp.add(11, 3)), '22023 brand_id: This client has left. Choose another one', 'nor one who left');
select is(pg_temp.act(2, pg_temp.add(12, 2)), 'done 1', 'the Business Head names any client');
select is(pg_temp.act(1, pg_temp.add(13, 3)), '22023 brand_id: This client has left. Choose another one', 'the Founder neither one who left');
select isnt(left(pg_temp.act(10, pg_temp.add(14, 1)), 4), 'done', 'an employee writes none');
select is(pg_temp.act(9, format('update public.task_templates set brand_id = %L where id = %L', pg_temp.f(2), pg_temp.f(10))),
  '22023 brand_id: Choose a client you work for', 'a change is checked as well');
select is(pg_temp.act(9, format('update public.task_templates set name = %L where id = %L', 'RD 12 b', pg_temp.f(12))), 'done 1',
  'a client the Team Lead does not have stays when they change something else');
select is(pg_temp.act(9, pg_temp.add(15, 1, '''18:31''')), '22023 due_time: Choose a time in the working day, 9:30 am to 6:30 pm', 'a due time after the working day');
select is(pg_temp.act(9, pg_temp.add(15, 1, '''09:29''')), '22023 due_time: Choose a time in the working day, 9:30 am to 6:30 pm', 'and one before it');
select is(pg_temp.act(9, pg_temp.add(15, 1, '''18:30''')), 'done 1', 'its last minute is fine');
update public.task_templates set active = false where id in (pg_temp.f(10), pg_temp.f(12), pg_temp.f(15));

-- ---- what the job makes ----
insert into public.task_templates (id, name, department_id, items, recurrence, brand_id, instructions, due_time, starts_on) values
  (pg_temp.f(20), 'RD plain', pg_temp.dept('social_media'), '[{"title": "RD plain"}]', 'FREQ=WEEKLY;BYDAY=MO,WE', null, null, null, null),
  (pg_temp.f(21), 'RD whole', pg_temp.dept('social_media'), '[{"title": "RD one"}, {"title": "RD two", "offset_days": 1}]', 'FREQ=WEEKLY;BYDAY=WE',
   pg_temp.f(1), E' Open the sheet.\nCheck it. ', '15:00', null),
  (pg_temp.f(22), 'RD later', pg_temp.dept('social_media'), '[{"title": "RD later"}]', 'FREQ=DAILY', null, '  ', null, '2027-03-05'),
  (pg_temp.f(23), 'RD past', pg_temp.dept('social_media'), '[{"title": "RD past"}]', 'FREQ=WEEKLY;BYDAY=MO', null, null, null, '2020-01-01');
select ok(tasks.create_recurring('2027-03-01') > 0, 'the job runs');
select is(pg_temp.made(20), '01 18:30, 04 18:30, 08 18:30', 'without the new values: due at the end of the day, a holiday moved to the next working day');
select ok((select bool_and(t.brand_id is null and t.description is null) from public.tasks t where t.template_id = pg_temp.f(20)), 'and no client or instructions');
select is(pg_temp.made(21), '04 15:00, 04 15:00', 'the time counts on the day it is due, never on the holiday');
select ok((select bool_and(t.brand_id = pg_temp.f(1) and t.description = E'Open the sheet.\nCheck it.') from public.tasks t where t.template_id = pg_temp.f(21)),
  'every task has the client and the instructions');
select is(pg_temp.act(9, format('select 1 from public.tasks where template_id = %L', pg_temp.f(21))), 'done 2', 'the lead opens them');
select is(pg_temp.made(22), '05 18:30, 06 18:30, 08 18:30', 'nothing before the first day');
select is(pg_temp.made(23), '01 18:30, 08 18:30', 'a first day in the past makes nothing for the days that are over');
update public.task_templates set starts_on = '2027-03-02' where id = pg_temp.f(22);
update public.task_templates set starts_on = '2027-03-08' where id = pg_temp.f(20);
select is(tasks.create_recurring('2027-03-01') || ' ' || pg_temp.made(22), '2 02 18:30, 04 18:30, 05 18:30, 06 18:30, 08 18:30', 'an earlier first day adds only the days between');
select is(pg_temp.made(20), '01 18:30, 04 18:30, 08 18:30', 'a later one leaves what was made, and makes nothing twice');
update public.settings set value = '{"start": "09:30", "end": "14:00"}' where key = 'working_hours';
update public.task_templates set recurrence = 'FREQ=WEEKLY;BYDAY=TU' where id = pg_temp.f(21);
select is((select tasks.create_recurring('2027-03-01')) || ' ' || pg_temp.made(21), '2 02 14:00, 04 14:00, 04 15:00, 04 15:00',
  'office hours that end earlier now: due when they end');
update public.settings set value = '{"start": "09:30", "end": "18:30"}' where key = 'working_hours';
update public.task_templates set active = false;

-- ---- a client who cannot be used ----
insert into public.task_templates (id, name, department_id, items, recurrence, brand_id, updated_by)
select pg_temp.f(n), 'RD ' || n, pg_temp.dept('social_media'), '[{"title": "RD stop"}]', 'FREQ=WEEKLY;BYDAY=TU,FR', pg_temp.f(b), pg_temp.p(w)
from (values (30, 1, 9), (31, 2, 2), (32, 4, 9)) x (n, b, w);
update public.brands set status = 'paused' where id = pg_temp.f(1);
select tasks.create_recurring('2027-03-01') as n into temp table first_night;
select is(pg_temp.made(30) || ' / ' || pg_temp.made(31) || ' / ' || pg_temp.made(32), 'none / none / 02 18:30',
  'no task for a client who is paused, or whom the lead does not have, or after the last day');
select is(pg_temp.told(9) || ' ' || pg_temp.told(2) || ' ' || pg_temp.told(10), '3 1 0', 'the lead is told of each, the Business Head of the one they wrote');
select is((select string_agg(x.body, ' | ' order by x.title) from public.notifications x where x.recipient_id = pg_temp.p(9) and x.title like 'Recurring work stopped: RD %'),
  'Nothing is created from Tue 2 Mar 2027 on: the client is paused. It goes on by itself when the client does. | '
  'Nothing is created from Tue 2 Mar 2027 on: the lead of Social media does not have this client. Choose another client, or see that the department works for it. | '
  'Nothing is created from Fri 5 Mar 2027 on: the client''s contract is over by then. It goes on by itself with a new one; if there is none, switch it off.',
  'in plain words, with the first day left out');
select tasks.create_recurring('2027-03-02') as n into temp table second_night;
select is(pg_temp.told(9) || ' ' || pg_temp.told(2), '3 1', 'the next night nobody is told again');
select is(pg_temp.stops(9), '10 paused -, 12 reach -, 15 paused -, 21 paused -, 30 paused -, 31 reach -, 32 - 2027-03-04', 'the lead reads why on the page');
select is(pg_temp.stops(10), '10 hidden -, 12 reach -, 15 hidden -, 21 hidden -, 30 hidden -, 31 reach -', 'who may not open the client reads that it stopped, not what became of the client');
select is(pg_temp.stops(11), 'none', 'another department reads nothing');
select is(pg_temp.stops(1), '10 paused -, 12 reach -, 15 paused -, 21 paused -, 30 paused -, 31 reach -, 32 - 2027-03-04', 'the Founder reads all');
update public.brands set status = 'active' where id = pg_temp.f(1);
select tasks.create_recurring('2027-03-04') as n into temp table third_night;
select is(pg_temp.made(30), '05 18:30, 09 18:30', 'it goes on by itself, without the days that are over');
update public.brands set status = 'paused' where id = pg_temp.f(1);
select tasks.create_recurring('2027-03-06') as n into temp table fourth_night;
select is(pg_temp.told(9), '4', 'a second stop is told again');
-- The contracts of a client: all ended is a stop, one being drawn up is not.
update public.brands set status = 'active' where id = pg_temp.f(1);
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on)
select pg_temp.f(41), pg_temp.f(1), (enum_range(null::public.pricing_model))[1], 'ended', '2025-01-01', '2026-01-01';
select is((select c.reason from private.recurring_client(pg_temp.f(1), pg_temp.p(9)) c), 'ended', 'its contracts are over');
insert into public.contracts (id, brand_id, pricing_model, status, start_on)
select pg_temp.f(42), pg_temp.f(1), (enum_range(null::public.pricing_model))[1], 'draft', '2027-01-01';
select ok((select c.reason is null and c.last_day is null from private.recurring_client(pg_temp.f(1), pg_temp.p(9)) c), 'a new one is being drawn up: it goes on');
-- The writer left, the lead has the client: the work goes on.
update public.task_templates set updated_by = pg_temp.p(4), created_by = pg_temp.p(4) where id = pg_temp.f(30);
update public.people set employment_status = 'exited' where id = pg_temp.p(4);
select is(tasks.create_recurring('2027-03-09') > 0 and pg_temp.made(30) like '%12 18:30, 16 18:30', true, 'its writer has left: the department''s work goes on');

select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r,
    unnest('{private.recurring_client(uuid\,uuid),private.guard_task_templates()}'::text[]) f where has_function_privilege(r, f, 'execute')
  union all select 'anon', 'recurring_stops' where has_function_privilege('anon', 'public.recurring_stops()', 'execute')
  union all select r, 'the table' from unnest('{anon,authenticated,service_role}'::text[]) r where has_table_privilege(r, 'private.recurring_stops', 'select') $$,
  'only the page''s function is open, to people who are signed in');
select * from finish();
rollback;
