-- P5 notify, fix round: days and times as the pages write them; work that is handed in reaches somebody who can approve it;
-- a reviewer taken off, a deferred decision handed on (F-7); a draft given out late (F-8); recurring work that stops a second
-- time (F-6). Fictional fixtures, rolled back.
begin;
select plan(47);

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('d4400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- act: a statement as somebody, kept; 'ok <rows>' or the refusal.
create function pg_temp.act(who int, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'ok ' || n;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- told: what was written since the last look: person kind reason title | body | link, in order.
create temp table seen (id uuid primary key);
-- A year after a day is left out here: it is there or not, by the year of the run (04_message_fixes has it).
create function pg_temp.told() returns text language plpgsql as $$
declare v text;
begin
  select coalesce(string_agg(concat_ws(' ', right(n.recipient_id::text, 2), n.kind, n.reason, n.title || ' | ' || coalesce(n.body, '-') || ' | '
           || n.link_path || coalesce('?' || n.link_query, '')), E'\n' order by n.recipient_id, n.kind), '-') into v
  from public.notifications n where n.id not in (select s.id from seen s);
  insert into seen select n.id from public.notifications n on conflict do nothing;
  return regexp_replace(v, '( [A-Z][a-z]{2}) 20\d\d(?=[,.])', '\1', 'g');
end $$;
create function pg_temp.new_task(n int, who int, to_ int, due text default '2027-03-05 18:30', reviewer int default null, st text default 'assigned')
  returns text language sql as $$
  select pg_temp.act(who, format('insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at)
      select %L, d.id, d.unit_id, %L, %L, %L, %L, %L from public.departments d where d.code = ''social_media''',
    'NT task ' || n, pg_temp.p(who), pg_temp.p(to_), pg_temp.p(reviewer), st, (due::timestamp at time zone 'Asia/Kolkata'))) $$;
create function pg_temp.id(n int) returns uuid language sql volatile as $$ select id from public.tasks where title = 'NT task ' || n $$;
create function pg_temp.key(n int) returns text language sql volatile as $$ select key from public.tasks where title = 'NT task ' || n $$;
create function pg_temp.move(n int, who int, st text, note text default null) returns text language sql as $$
  select pg_temp.act(who, format('select * from public.task_move(%L, %L, %L)', pg_temp.id(n), st, note)) $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- A second Employee in the team.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select pg_temp.p(41), 'nt41.fixture@kigantoglobal.test', 'Naina Fixture', 'Naina F.', 'employee', d.unit_id, d.id, pg_temp.p(9), 'active', pg_temp.p(41)
from public.departments d where d.code = 'social_media';
insert into seen select id from public.notifications;
create function pg_temp.hand_in(n int) returns text language sql as $$
  select pg_temp.move(n, 10, 'acknowledged') || pg_temp.move(n, 10, 'in_progress') || pg_temp.move(n, 10, 'submitted') $$;
create function pg_temp.kinds() returns text language sql as $$
  select coalesce((select string_agg(trim(split_part(l, ' ', 1) || ' ' || split_part(l, ' ', 2)), ', ') from regexp_split_to_table(pg_temp.told(), E'\n') l), '') $$;

-- ======== times ========
select is(work.page_time('2020-01-04 19:00+00'), 'Sun 5 Jan 2020, 12:30 am', 'another year is named; midnight is 12 am, in India');
select is(work.page_time('2020-01-05 07:05+00'), 'Sun 5 Jan 2020, 12:35 pm', 'noon is 12 pm');
select is(work.page_time(date_trunc('year', now()) + interval '40 days 9 hours 30 minutes'),
  to_char(date_trunc('year', now()) + interval '40 days', 'FMDy FMDD Mon') || ', 3:00 pm', 'this year is not');

-- ======== handed in: somebody hears of it ========
-- 9 leads the department, 3 heads the unit and is 9's manager, 2 is the Business Head; 5 (Head of Sales) approves no task.
select is(pg_temp.new_task(1, 3, 10) || pg_temp.hand_in(1), 'ok 1ok 1ok 1ok 1', 'the head of the unit gives a task, it is handed in');
select is(pg_temp.kinds(), '09 task_submitted, 10 task_assigned', 'the lead can be told: the lead');
update public.people set auth_user_id = null where id = pg_temp.p(9);
select is(pg_temp.new_task(2, 3, 10) || pg_temp.hand_in(2), 'ok 1ok 1ok 1ok 1', 'again, while the lead has no login');
select is(pg_temp.kinds(), '03 task_submitted, 10 task_assigned', 'who gave it can approve it, and is told');
select ok(private.could_approve_task(pg_temp.p(3), pg_temp.id(2)), 'which is so');
select is(pg_temp.act(3, format('select * from public.task_move(%L, ''approved'')', pg_temp.id(2))), 'ok 1', 'and works');
select pg_temp.told() as _ \g /dev/null
-- Filed by somebody who cannot approve it now: their role changed since.
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT task 3', d.id, d.unit_id, pg_temp.p(5), pg_temp.p(10), 'assigned', '2027-03-05 18:30+05:30' from public.departments d where d.code = 'social_media';
select is(pg_temp.hand_in(3), 'ok 1ok 1ok 1', 'given by somebody who approves no task');
select is(pg_temp.kinds(), '03 task_submitted', 'the next one up: the lead''s manager');
select ok(not private.could_approve_task(pg_temp.p(5), pg_temp.id(3)), 'the giver could not');
select ok(not private.could_approve_task(pg_temp.p(10), pg_temp.id(3)), 'nor who did the work');
select ok(not private.could_approve_task(pg_temp.p(9), pg_temp.id(3)), 'nor somebody without a login');
select is(coalesce(current_setting('request.jwt.claims', true), ''), '', 'asking for somebody else leaves nobody signed in');
update public.departments set lead_person_id = null where code = 'social_media';
select is(pg_temp.new_task(4, 2, 10) || pg_temp.hand_in(4), 'ok 1ok 1ok 1ok 1', 'no lead at all');
select is(pg_temp.kinds(), '02 task_submitted, 10 task_assigned', 'who gave it');
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT task 5', d.id, d.unit_id, pg_temp.p(5), pg_temp.p(10), 'assigned', '2027-03-05 18:30+05:30' from public.departments d where d.code = 'social_media';
update public.people set auth_user_id = null where id = pg_temp.p(3);
select is(pg_temp.hand_in(5) || pg_temp.kinds(), 'ok 1ok 1ok 102 task_submitted', 'nobody below can be told: the Business Head');
update public.people set auth_user_id = id where id in (pg_temp.p(3), pg_temp.p(9));
update public.departments set lead_person_id = pg_temp.p(9) where code = 'social_media';
select is(pg_temp.new_task(6, 9, 10) || pg_temp.move(6, 10, 'in_progress') || pg_temp.move(6, 9, 'submitted'), 'ok 1ok 1ok 1', 'the lead hands it in for somebody');
select is(pg_temp.kinds(), '03 task_submitted, 10 task_assigned', 'who cannot approve it then: the next one up');

-- ======== many at once: worked out once, not for each task (P5-round2-sales-review F-4) ========
-- No lead; 3 gave them all and can approve them, but worked on the last one: that one goes to the next one up.
update public.departments set lead_person_id = null where code = 'social_media';
update public.people set manager_id = pg_temp.p(2) where id = pg_temp.p(10);
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT many ' || g, d.id, d.unit_id, pg_temp.p(3), pg_temp.p(10), 'in_progress', '2027-03-05 18:30+05:30'::timestamptz + g * interval '1 second'
  from public.departments d, generate_series(1, 2000) g where d.code = 'social_media';
insert into public.task_events (task_id, kind, from_value, to_value, at)
  select t.id, x.kind, null, x.to_value, now() - x.ago from public.tasks t,
    (values ('assignee', pg_temp.p(3)::text, interval '2 days'), ('status', 'in_progress', interval '1 day')) x(kind, to_value, ago) where t.title = 'NT many 2000';
create temp table many (what text, ms numeric);
create function pg_temp.many(p_what text, p_quiet text, q text) returns void language plpgsql as $$
declare t timestamptz;
begin
  perform set_config('kiganto.handover', p_quiet, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(5), 'role', 'authenticated')::text, true);
  t := clock_timestamp();
  execute q;
  insert into many values (p_what, extract(epoch from clock_timestamp() - t) * 1000);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('kiganto.handover', '', true);
end $$;
do $$ begin
  perform pg_temp.many('quiet', 'x', 'update public.tasks set status = ''submitted'' where title like ''NT many %''');
  update public.tasks set status = 'in_progress' where title like 'NT many %';
  perform pg_temp.many('handed in', '', 'update public.tasks set status = ''submitted'' where title like ''NT many %''');
end $$;
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || split_part(n.title, ' ', 1), ', ' order by n.recipient_id) from public.notifications n where n.id not in (select id from seen)),
  '02 Ready, 03 1999', '2,000 tasks without a lead: whoever gave them hears of 1,999, and the next one up of the one the giver worked on');
do $$ begin
  update public.tasks set reviewer_id = pg_temp.p(3) where title like 'NT many %' and title <> 'NT many 2000';
  perform pg_temp.many('reviewer off', '', 'update public.tasks set reviewer_id = null where title like ''NT many %''');
end $$;
select diag('2,000 tasks: ' || string_agg(what || ' ' || round(ms) || ' ms', ', ')) from many;
select is((select count(*)::int from public.notifications n where n.id not in (select id from seen)), 2, 'a reviewer who would review them anyway is taken off: no message');
select cmp_ok((select max(ms) from many where what <> 'quiet'), '<', (select ms * 2 + 1000 from many where what = 'quiet'), 'and hardly any more time than without messages');
select is((select count(*)::int from private.reviews_go_to((select array_agg(id) from public.tasks where title like 'NT many %'), null, null, pg_temp.p(10), null, pg_temp.p(2)) r where r.person_id = pg_temp.p(2)), 0, 'who hands them in is not asked');
insert into seen select id from public.notifications on conflict do nothing;
update public.tasks set status = 'cancelled', cancelled_reason = 'test' where title like 'NT many %';
update public.departments set lead_person_id = pg_temp.p(9) where code = 'social_media';
update public.people set manager_id = pg_temp.p(9) where id = pg_temp.p(10);

-- ======== F-7: the reviewer is taken off ========
select is(pg_temp.new_task(7, 3, 10, reviewer => 3) || pg_temp.hand_in(7), 'ok 1ok 1ok 1ok 1', 'a task with a reviewer waits');
select is(pg_temp.kinds(), '03 task_submitted, 10 task_assigned', 'the reviewer is told');
select is(pg_temp.act(3, format('update public.tasks set reviewer_id = null where id = %L', pg_temp.id(7))), 'ok 1', 'the reviewer is taken off');
select is(pg_temp.kinds(), '09 task_submitted', 'the lead has to review it now, and is told');
select is(pg_temp.act(3, format('update public.tasks set reviewer_id = %L where id = %L', pg_temp.p(9), pg_temp.id(7))) || pg_temp.kinds(), 'ok 1-', 'named as the reviewer: the lead knows already');
select is(pg_temp.act(9, format('update public.tasks set priority = ''high'' where id = %L', pg_temp.id(7))) || pg_temp.kinds(), 'ok 1-', 'another change: nothing');

-- ======== F-7: decisions ========
insert into public.decisions (id, title, owner_id, decider_id, required_by, status) values (pg_temp.k(1), 'NT rent', pg_temp.p(4), pg_temp.p(2), '2027-03-05', 'deferred');
select is(pg_temp.act(2, format('update public.decisions set decider_id = %L where id = %L', pg_temp.p(1), pg_temp.k(1))), 'ok 1', 'a deferred decision is handed on');
select is(pg_temp.told(), '01 decision_needed review A decision for you: NT rent | Bharat T. gave it to you. It is deferred until Fri 5 Mar. | /decisions/' || pg_temp.k(1), 'the new decider is told');
select is(pg_temp.act(2, format('update public.decisions set status = ''open'' where id = %L', pg_temp.k(1))), 'ok 1', 'it is opened again');
select is(pg_temp.told(), '01 decision_needed review A decision for you: NT rent | Bharat T. opened it again and needs it by Fri 5 Mar. | /decisions/' || pg_temp.k(1), 'the decider is told');
select is(pg_temp.act(2, format('update public.decisions set status = ''deferred'' where id = %L', pg_temp.k(1))) || pg_temp.told(), 'ok 1-', 'put off: no message');

-- ======== F-8: a draft given out late ========
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at, created_at)
  select 'NT task ' || n, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'draft', now() + interval '20 hours', now() - interval '9 days'
  from public.departments d, generate_series(8, 9) n where d.code = 'social_media';
select is(pg_temp.act(9, format('update public.tasks set status = ''assigned'' where id = %L', pg_temp.id(8))) || pg_temp.kinds(), 'ok 110 task_assigned', 'given out 20 hours before it is due');
update public.tasks set status = 'assigned' where title = 'NT task 9';
update public.task_events set at = now() - interval '2 days' where task_id = pg_temp.id(9);
select private.tell_tasks_due_soon() as _ \g /dev/null
select is((select string_agg(n.record_id::text, ',') from public.notifications n where n.kind = 'task_due_soon' and n.record_id in (pg_temp.id(8), pg_temp.id(9))), pg_temp.id(9)::text,
  'no second message for it, but for one that was given out two days before');
select pg_temp.told() as _ \g /dev/null

-- ======== F-6: recurring work ========
update public.task_templates set active = false;
insert into public.brands (id, slug, name, status, account_manager_id) values (pg_temp.k(2), 'nt-client', 'NT client', 'paused', pg_temp.p(8));
insert into public.brand_members (brand_id, person_id, role_on_brand) values (pg_temp.k(2), pg_temp.p(9), 'team_lead');
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on)
  select pg_temp.k(3), pg_temp.k(2), (enum_range(null::public.pricing_model))[1], 'active', '2026-01-01', '2027-03-18';
insert into public.task_templates (id, name, department_id, items, recurrence, brand_id, updated_by)
  select pg_temp.k(4), 'NT stop', d.id, '[{"title": "NT stop"}]', 'FREQ=WEEKLY;BYDAY=TU,FR', pg_temp.k(2), pg_temp.p(9) from public.departments d where d.code = 'social_media';
create function pg_temp.night(day date) returns text language plpgsql as $$
declare v int;
begin
  perform tasks.create_recurring(day);
  select count(*) into v from public.notifications n where n.recipient_id = pg_temp.p(9) and n.title = 'Recurring work stopped: NT stop';
  return v::text;
end $$;
select is(pg_temp.night('2027-03-01'), '1', 'the client is paused: told');
update public.brands set status = 'notice' where id = pg_temp.k(2);
select is(pg_temp.night('2027-03-02') || pg_temp.night('2027-03-11'), '11', 'it goes on, with a last day two weeks away: nothing to tell');
select ok(exists (select 1 from public.tasks t where t.template_id = pg_temp.k(4)), 'and tasks are made');
select is(pg_temp.night('2027-03-12') || pg_temp.night('2027-03-13') || pg_temp.night('2027-03-17'), '222', 'the last day comes: told once');
update public.brands set status = 'churned' where id = pg_temp.k(2);
select is(pg_temp.night('2027-03-19'), '2', 'then the client has left: the same stop');
-- Once a month, on the 1st: the nights on which no task falls behind the last day do not begin it anew.
update public.brands set status = 'notice' where id = pg_temp.k(2);
update public.contracts set end_on = '2027-04-30' where id = pg_temp.k(3);
update public.task_templates set recurrence = 'FREQ=MONTHLY;BYMONTHDAY=1' where id = pg_temp.k(4);
select is(pg_temp.night('2027-03-28') || pg_temp.night('2027-04-25') || pg_temp.night('2027-05-02') || pg_temp.night('2027-05-26'), '2333', 'a new last day is a new stop, told once, not every month');
-- Paused, then back when the last day is only days away.
update public.contracts set end_on = '2028-03-16' where id = pg_temp.k(3);
update public.task_templates set recurrence = 'FREQ=WEEKLY;BYDAY=TU,FR' where id = pg_temp.k(4);
select is(pg_temp.night('2028-01-03'), '3', 'the contract is longer: it goes on');
update public.brands set status = 'paused' where id = pg_temp.k(2);
select is(pg_temp.night('2028-03-10'), '4', 'paused: told');
update public.brands set status = 'notice' where id = pg_temp.k(2);
select is(pg_temp.night('2028-03-13'), '5', 'back for the last days: told that it ends');

select is((select count(*)::int from unnest('{anon,authenticated,service_role}'::text[]) r, unnest(array['private.could_approve_task(uuid, uuid)', 'private.can_approve_task(uuid)', 'private.can_be_told(uuid)',
    'private.review_goes_to(uuid, uuid, uuid, uuid, uuid, uuid)', 'work.page_time(timestamptz)', 'work.page_day(date)']) f where has_function_privilege(r, f, 'execute')), 0, 'nobody but the database asks');

select * from finish();
rollback;
