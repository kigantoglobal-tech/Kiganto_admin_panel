-- P5 loose ends C: who leads a department and heads a unit (20261226241000_32b_leads), by direct access as each of the 14
-- seeded users. Fictional rows in a rolled-back transaction.
begin;
select plan(40);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.h(n int) returns uuid language sql immutable as $$ select ('c5100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.u(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.act(who uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
    res := coalesce(res, '-');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Sets it as that person, over what is there now.
create function pg_temp.lead(who uuid, scope text, id uuid, person uuid) returns text language sql volatile as $$
  select pg_temp.act(who, format('select public.set_lead(%L, %L, %L, %L) ->> ''changed''', scope, $3, person,
    case scope when 'unit' then (select u.head_person_id from public.business_units u where u.id = $3)
               else (select d.lead_person_id from public.departments d where d.id = $3) end)) $$;
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id, joined_on)
select pg_temp.h(n), 'lc-' || n || '@kigantoglobal.test', name, role::public.app_role, pg_temp.u(unit), pg_temp.d(dept), pg_temp.p(2),
       status::public.employment_status, null, work.local_date(now()) - 400
from (values (1, 'LC First', 'team_lead', 'tech', 'tech', 'active'), (2, 'LC Second', 'team_lead', 'tech', 'tech', 'active'),
             (3, 'LC Employee', 'employee', 'tech', 'tech', 'active'), (4, 'LC Gone', 'team_lead', 'tech', 'tech', 'exited'),
             (5, 'LC Marketing head', 'digital_marketing_head', 'agency', null, 'active'),
             (6, 'LC Overseer', 'operations_head', 'management', 'management', 'active')) v(n, name, role, unit, dept, status);
insert into auth.users (id, email) select pg_temp.h(n), 'lc-' || n || '@kigantoglobal.test' from unnest(array[1, 2]) n;
update public.people set auth_user_id = id where id in (pg_temp.h(1), pg_temp.h(2));
update public.departments set lead_person_id = null where code = 'tech';
update public.business_units set head_person_id = null where code = 'tech';

-- ---- who may
create function pg_temp.each14(q text) returns text language plpgsql as $$
declare
  res text;
  o text := '';
begin
  for n in 1 .. 14 loop
    begin
      execute q into res using pg_temp.p(n);
      raise exception using errcode = 'XT002', message = split_part(res, ':', 1);
    exception when sqlstate 'XT002' then o := o || ' ' || sqlerrm;
    end;
  end loop;
  return btrim(o);
end $$;
select is(pg_temp.each14(format('select pg_temp.lead($1, ''department'', %L, %L)', pg_temp.d('tech'), pg_temp.h(1))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'a department: the Founder and the Business Head, as the guard of the table has it');
select is(pg_temp.each14(format('select pg_temp.lead($1, ''unit'', %L, %L)', pg_temp.u('tech'), pg_temp.h(6))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'a unit: the same two');
select is(pg_temp.each14('select pg_temp.act($1, ''select (count(*) > 10)::text from public.lead_posts()'')'),
  'true true false false false false false false false false true false false true', 'read by whoever opens People and roles');
select is(pg_temp.each14('select pg_temp.act($1, format(''select (count(*) > 0)::text from public.lead_choices(''''department'''', %L)'', pg_temp.d(''tech'')))'),
  'true true false false false false false false false false false false false false', 'the choices are for the two who choose');
select is(pg_temp.act(null, 'select public.set_lead(''department'', null, null, null)') ~ '^42501', true, 'nobody without a person in the panel');
select is(has_function_privilege('anon', 'public.set_lead(text,uuid,uuid,uuid)', 'execute') or has_function_privilege('anon', 'public.lead_posts()', 'execute'), false, 'nor signed out');

-- ---- who fits
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.p(9)), '22023: Isha T. works in another department. A lead comes from the department itself', 'a lead comes from the department');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(3)), '22023: LC Employee is Employee. Make them the Team Lead first, on People and roles', 'and is no employee');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(4)), '22023: LC Gone no longer works here', 'and works here');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(99)), '22023: Choose who leads it', 'and exists');
select is(pg_temp.lead(pg_temp.p(2), 'unit', pg_temp.u('tech'), pg_temp.h(1)) ~ '^22023: LC First is Team Lead. A unit is headed by', true, 'a unit is not headed by a Team Lead');
select is(pg_temp.lead(pg_temp.p(2), 'unit', pg_temp.u('tech'), pg_temp.h(5)), '22023: LC Marketing head works in another unit. A Digital Marketing Head heads their own', 'a Digital Marketing Head heads their own unit');
select is(pg_temp.lead(pg_temp.p(2), 'team', pg_temp.d('tech'), pg_temp.h(1)), '22023: Choose a department or a unit', 'nothing else has a lead');
update public.people set department_id = pg_temp.d('tech'), unit_id = pg_temp.u('tech') where id = pg_temp.p(14);
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.p(14)), '22023: Nikhil T. is Portal Admin. That role leads nobody', 'the Portal Admin leads nobody');
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(name, '','') from public.lead_choices(''department'', %L)', pg_temp.d('tech'))), 'LC First,LC Second', 'the choices are exactly those who fit');
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(name, '','' order by name) from public.lead_choices(''unit'', %L)', pg_temp.u('tech'))), 'Bharat T.,Dev T.,LC Overseer', 'for a unit too');

-- ---- setting it
select is(pg_temp.act(pg_temp.p(2), format('select problem from public.lead_posts() where id = %L', pg_temp.d('tech'))), 'Nobody leads it', 'a department without a lead is a problem');
select is(pg_temp.act(pg_temp.p(2), format('select coalesce(problem, ''none'') from public.lead_posts() where id = %L', pg_temp.u('tech'))), 'none', 'a unit without a head is not: a unit has one where one exists');
insert into public.employee_onboarding_items (person_id, item, category, owner_id) values (pg_temp.h(1), 'Set as department lead', 'role', pg_temp.p(2));
delete from public.notifications where recipient_id::text ~ '^c51';
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(1)), 'true', 'set');
select is((select lead_person_id from public.departments where code = 'tech'), pg_temp.h(1), 'and kept');
select is((select string_agg(title, ',') from public.notifications where recipient_id = pg_temp.h(1) and kind = 'role_changed'), (select 'You now lead ' || name from public.departments where code = 'tech'), 'the new lead is told');
select is((select done_at is not null from public.employee_onboarding_items where person_id = pg_temp.h(1) and item = 'Set as department lead'), true, 'the joiner item that waited for it is done');
select is(pg_temp.act(pg_temp.p(1), format('select changed_by || coalesce('' '' || problem, '''') from public.lead_posts() where id = %L', pg_temp.d('tech'))), 'Bharat T.', 'who changed it last is shown, and the problem is gone');
select is(pg_temp.act(pg_temp.h(1), format('select (%L = any (public.my_department_ids()))::text', pg_temp.d('tech'))), 'true', 'the lead reaches the department');
select is(pg_temp.act(pg_temp.p(2), format('select public.set_lead(''department'', %L, %L, null)', pg_temp.d('tech'), pg_temp.h(2))),
  'P0001: Someone changed this since you opened the page. Load the new values and look again', 'an old page does not undo it');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(1)), 'false', 'the same again changes nothing');

-- ---- what follows, and what stays
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at, status) values
  (pg_temp.h(20), 'LC-T1', 'LC task', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), now() + interval '2 days', 'in_progress');
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, status, due_on, created_at)
values (pg_temp.h(21), pg_temp.d('social_media'), pg_temp.d('tech'), pg_temp.p(9), 'requested', work.local_date(now()) - 3, now() - interval '9 days');
insert into public.task_templates (id, name, department_id, items, recurrence) values (pg_temp.h(22), 'LC daily', pg_temp.d('tech'), '[{"title": "LC check"}]', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU');
delete from public.notifications where recipient_id::text ~ '^c51';
select is(pg_temp.lead(pg_temp.p(1), 'department', pg_temp.d('tech'), pg_temp.h(2)), 'true', 'the lead changes');
select is((select string_agg(title, ' | ' order by title) from public.notifications where recipient_id::text ~ '^c51' and kind = 'role_changed'),
  (select 'LC Second now leads ' || name || ' | You now lead ' || name from public.departments where code = 'tech'), 'both are told');
select is((select assignee_id from public.tasks where id = pg_temp.h(20)), pg_temp.h(1), 'open work stays with the former lead');
select is((select owner_id from alerts.rule_handoff_not_accepted(now()) where record_id = pg_temp.h(21)), pg_temp.h(2), 'the alert of the department goes to the new one');
select ok(tasks.create_recurring() >= 8 and not exists (select 1 from public.tasks where template_id = pg_temp.h(22) and assignee_id is distinct from pg_temp.h(2)), 'recurring work too');
select is(pg_temp.act(pg_temp.h(1), format('select (%L = any (public.my_department_ids()))::text', pg_temp.d('tech'))), 'true', 'a former lead is still Team Lead, so the department stays open to them');
update public.people set exit_on = work.local_date(now()) + 5 where id = pg_temp.h(2);
select is(pg_temp.act(pg_temp.p(11), format('select (leaves_on is not null)::text from public.lead_posts() where id = %L', pg_temp.d('tech')))
          || pg_temp.act(pg_temp.p(14), format('select (leaves_on is not null)::text from public.lead_posts() where id = %L', pg_temp.d('tech'))), 'truefalse', 'that a lead is leaving is for HR and the top, not for the Portal Admin');
update public.people set exit_on = work.local_date(now()) - 1 where id = pg_temp.h(2);
select is(pg_temp.act(pg_temp.p(2), format('select problem from public.lead_posts() where id = %L', pg_temp.d('tech'))), 'LC Second no longer works here', 'a lead who has left is a problem');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), null), 'true', 'nobody can lead it, until somebody does');

update public.people set auth_user_id = null, joined_on = work.local_date(now()) + 40 where id = pg_temp.h(2);
update public.people set exit_on = null where id = pg_temp.h(2);
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(name || coalesce('' '' || hint, ''''), '','' order by name) from public.lead_choices(''department'', %L)', pg_temp.d('tech'))),
  'LC First,LC Second starts on ' || to_char(work.local_date(now()) + 40, 'FMDD Mon YYYY'), 'who starts later can be chosen, and it says so');
select is(pg_temp.lead(pg_temp.p(2), 'department', pg_temp.d('tech'), pg_temp.h(2)) || pg_temp.act(pg_temp.p(11), format('select hint ~ ''^starts on'' and problem is null from public.lead_posts() where id = %L', pg_temp.d('tech'))), 'truetrue', 'and so does the list');

-- ---- Handover asks the same question
update public.departments set lead_person_id = pg_temp.h(1) where code = 'tech';
update public.business_units set head_person_id = pg_temp.h(6) where code = 'tech';
select is(pg_temp.act(pg_temp.p(2), format('select public.hand_over(%L, %L, true) #>> ''{kinds,0,problems,0,why}''', pg_temp.h(1),
    jsonb_build_array(jsonb_build_object('kind', 'department', 'id', pg_temp.d('tech'), 'to', pg_temp.h(3))))), 'LC Employee is Employee. Make them the Team Lead first, on People and roles', 'Handover: the same words for a department');
select is(pg_temp.act(pg_temp.p(2), format('select public.hand_over(%L, %L, true) #>> ''{kinds,0,problems,0,why}''', pg_temp.h(6),
    jsonb_build_array(jsonb_build_object('kind', 'unit', 'id', pg_temp.u('tech'), 'to', pg_temp.h(5))))), 'LC Marketing head works in another unit. A Digital Marketing Head heads their own', 'and for a unit');
select is(pg_temp.act(pg_temp.p(2), format('select public.hand_over(%L, %L, false) #>> ''{kinds,0,moved}''', pg_temp.h(6),
    jsonb_build_array(jsonb_build_object('kind', 'unit', 'id', pg_temp.u('tech'), 'to', pg_temp.p(4))))), '1', 'one that fits moves');
select * from finish();
rollback;
