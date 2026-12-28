-- P2-T11, user decisions of 27 December 2026 (docs/04 §3 note 15; 20261227001100_35c_founder_decisions):
--   A  nobody but the Founder in person makes somebody HR: every way, for the Business Head and for who covers;
--   B  a request about the Business Head is read by the Founder and by who wrote it, whatever anybody else asks.
-- People by seed: 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl, 10 emp, 11 hr, 12 talent, 13 fin,
-- 14 admin. 15 covers for the Founder, 16 for the Business Head, 17 for HR, in everything; and the Business Head covers for
-- the Founder. Fictional rows only (G-13), rolled back.
begin;
select plan(126);

create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql immutable as $$ select ('75000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
-- act: q as person n, kept: "done <rows>" or the refusal. val: the first value it reads.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare c bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q; get diagnostics c = row_count; res := 'done ' || c;
  exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- as_f: the first value a person of this file reads.
create function pg_temp.as_f(n int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', ('75000000-0000-4000-8000-' || lpad(n::text, 12, '0')), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Who of the 17 gets another answer than x, as "n=answer".
create function pg_temp.but(q text, x text) returns text language sql as $$
  select string_agg(n || '=' || coalesce(a, 'null'), ' ' order by n)
  from (select n, pg_temp.val(n, q) as a from generate_series(1, 17) n) y where a is distinct from x;
$$;

update public.people set auth_user_id = id where id in (select pg_temp.p(n) from generate_series(1, 14) n);
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, employment_status)
select pg_temp.p(n), 't215.c' || n || '@kigantoglobal.test', 'T215 Cover ' || n, 'employee', pg_temp.unit('shared'), pg_temp.dept('finance'), pg_temp.p(2), pg_temp.today() - 90, 'active' from generate_series(15, 17) n;
update public.people set auth_user_id = id where id in (select pg_temp.p(n) from generate_series(15, 17) n);
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.p(a), pg_temp.p(b), pg_temp.today() - 1, pg_temp.today() + 5, '{approvals,alerts,remarks}' from (values (1, 15), (2, 16), (11, 17), (1, 2)) v(a, b);

-- =====================================================================================================
-- A. Every way to HR
-- =====================================================================================================
-- Twelve people to try it on, active employees of Finance; 30 to 34 were HR and have left.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, exit_on, employment_status)
select pg_temp.f(n), 't215.p' || n || '@kigantoglobal.test', 'T215 P' || n, case when n >= 30 then 'hr' else 'employee' end::public.app_role, pg_temp.unit('shared'), pg_temp.dept('finance'), pg_temp.p(2),
       pg_temp.today() - 400, case when n >= 30 then pg_temp.today() - 5 end, case when n >= 30 then 'exited' else 'active' end::public.employment_status
from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 30, 31, 32, 33, 34]) n;
update public.people set auth_user_id = id where id in (select pg_temp.f(n) from generate_series(1, 34) n) and id not in (pg_temp.f(12), pg_temp.f(34));
-- What a person is, and what waits for them.
create function pg_temp.is_now(p uuid) returns text language sql stable as $$
  select x.role || ' ' || x.employment_status || ' ' || coalesce((select string_agg(r.status || ' by ' || right(r.created_by::text, 2), ', ' order by r.created_at, r.status::text) from public.setup_requests r where r.person_id = x.id and r.kind = 'hr_role'), 'nothing waits')
  from public.people x where x.id = p;
$$;
create function pg_temp.place(p uuid, r text) returns text language sql stable as $$
  select format('select public.change_person_place(%L, %L, %L, %L, %L, ''{"role": "employee", "unit_id": "%s", "department_id": "%s", "manager_id": "%s"}'') ->> ''hr_waits''', p, r, x.unit_id, x.department_id, pg_temp.p(4), x.unit_id, x.department_id, x.manager_id)
  from public.people x where x.id = p;
$$;
select is(pg_temp.val(2, pg_temp.place(pg_temp.f(1), 'hr')), 'true', 'People and roles, the Business Head: the page is told that HR waits');
select is(pg_temp.is_now(pg_temp.f(1)) || ' ' || (select right(manager_id::text, 2) from public.people where id = pg_temp.f(1)), 'employee active pending by 02 04', 'still an Employee; the new manager was saved');
select is(pg_temp.act(2, format('select public.set_person_role(%L, ''hr'')', pg_temp.f(2))) || ' | ' || pg_temp.is_now(pg_temp.f(2)), 'done 1 | employee active nothing waits', 'set_person_role');
select is(pg_temp.is_now(pg_temp.f(2)), 'employee active pending by 02', 'the same');
select is(pg_temp.act(2, format('update public.people set role = ''hr'' where id in (%L, %L)', pg_temp.f(3), pg_temp.f(4))), 'done 2', 'a direct write, two people at once');
select is(pg_temp.is_now(pg_temp.f(3)) || ' | ' || pg_temp.is_now(pg_temp.f(4)), 'employee active pending by 02 | employee active pending by 02', 'one request for each');
select is(pg_temp.act(2, format('insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id) values (%L, ''t215.new1@kigantoglobal.test'', ''T215 New'', ''hr'', %L, %L, %L)', pg_temp.f(40), pg_temp.unit('shared'), pg_temp.dept('hr'), pg_temp.p(1))), 'done 1', 'somebody new, by a direct write');
select is(pg_temp.is_now(pg_temp.f(40)), 'employee onboarding pending by 02', 'is an Employee meanwhile');
create function pg_temp.load(n int, r text) returns text language plpgsql as $$
declare v_id uuid; v_rows jsonb := jsonb_build_array(jsonb_build_object('row', 2, 'values', to_jsonb(string_to_array(r, ',')))); v text;
  h constant text[] := '{work_email,full_name,role,unit_code,department_code,manager_work_email,joined_on}';
begin
  insert into public.imports (sheet, file_name, created_by) values ('people', 'people.csv', pg_temp.p(n)) returning id into v_id;
  v := pg_temp.val(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, false) ->> ''status''', v_id, h, v_rows));
  return v || ' ' || coalesce(pg_temp.val(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, true) ->> ''status''', v_id, h, v_rows)), '-');
end $$;
select is(pg_temp.load(2, format('t215.file@kigantoglobal.com,T215 File,hr,shared,hr,%s,%s', (select work_email from public.people where id = pg_temp.p(1)), pg_temp.today() + 5)), 'ready applied', 'an import');
select is((select pg_temp.is_now(id) from public.people where work_email = 't215.file@kigantoglobal.com'), 'employee onboarding pending by 02', 'the same; its check left no second request');

-- A joiner sheet: created by the Business Head, or HR's sheet approved by who covers.
insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft, created_by, submitted_by, submitted_at, approver_id, status)
select pg_temp.f(50 + k), 't215.sheet' || k || '@kigantoglobal.test', 'T215 Sheet ' || k, 'hr', pg_temp.dept('hr'), pg_temp.p(4), pg_temp.today() + 10, '{"requests": []}', pg_temp.p(c), case when s then pg_temp.p(11) end, case when s then now() end,
       case when s then pg_temp.p(a) end, case when s then 'submitted' else 'draft' end::public.joiner_setup_status
from (values (1, 2, null::int, false), (2, 11, 2, true), (3, 11, 1, true), (4, 11, 2, true)) v(k, c, a, s);
create function pg_temp.of_sheet(k int) returns text language sql stable as $$ select pg_temp.is_now(j.person_id) from public.joiner_setups j where j.id = pg_temp.f(50 + k) $$;
select matches(pg_temp.val(2, format('select string_agg(i ->> ''text'', '' '') from jsonb_array_elements(public.joiner_setup_checks(%L) -> ''items'') i', pg_temp.f(51))), 'HR starts when the Founder approves; until then their role is Employee', 'the New joiner panel says it before Create');
select is(pg_temp.act(2, format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, ''{}'')', pg_temp.f(51))), 'done 1', 'a joiner sheet of the Business Head');
select is(pg_temp.of_sheet(1), 'employee onboarding pending by 02', 'an Employee meanwhile');
select is(pg_temp.act(16, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(52))), 'done 1', 'HR''s sheet, approved by who covers for the Business Head');
select is(pg_temp.of_sheet(2), 'employee onboarding pending by 16', 'the same');
update public.people set exit_on = pg_temp.today() - 1 where id = pg_temp.p(2);
select is(pg_temp.act(15, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(53))), 'done 1', 'without a Business Head it goes to the Founder: approved by who covers for the Founder');
update public.people set exit_on = null where id = pg_temp.p(2);
select is(pg_temp.of_sheet(3), 'employee onboarding pending by 15', 'even then the Founder in person decides');
select is(pg_temp.act(2, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(54))) , 'done 1', 'HR''s sheet, approved by the Business Head');
select is(pg_temp.of_sheet(4), 'employee onboarding pending by 02', 'the same');

-- Somebody who was HR comes back.
select is(pg_temp.act(2, format('select public.set_person_exit(%L, null, false, false, jsonb_build_object(''exit_on'', %L::text, ''employment_status'', ''exited''))', pg_temp.f(30), pg_temp.today() - 5)), 'done 1', 'back, on the People and roles page');
select is(pg_temp.act(2, format('update public.people set employment_status = ''active'', exit_on = null where id = %L', pg_temp.f(31))), 'done 1', 'back, by a direct write');
update public.people set employment_status = 'notice' where id = pg_temp.f(32);
select is(pg_temp.act(2, format('update public.people set exit_on = %L where id = %L', pg_temp.today() + 30, pg_temp.f(32))), 'done 1', 'back, by the last day alone');
select is(pg_temp.act(2, format('update public.people set role = ''hr'', employment_status = ''active'', exit_on = null where id = %L', pg_temp.f(33))), 'done 1', 'back, naming HR as well');
select is((select string_agg(pg_temp.is_now(pg_temp.f(n)), ' | ' order by n) from generate_series(30, 33) n), 'employee active pending by 02 | employee active pending by 02 | employee notice pending by 02 | employee active pending by 02', 'each of them an Employee until the Founder approves');
select matches(pg_temp.act(2, format('update public.people set role = ''hr'' where id = %L', pg_temp.f(5))) || pg_temp.act(2, format('update public.people set role = ''employee'' where id = %L', pg_temp.f(34))) || pg_temp.act(2, format('update public.people set role = ''hr'' where id = %L', pg_temp.f(34))), '^done 1done 1' || '22023: This person has left. Bring them back first', 'nobody who has left waits for a role');

-- None of them has a right of HR, by whatever detour.
create function pg_temp.as_person(p uuid, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlstate; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(11), pg_temp.f(1), pg_temp.today() - 1, pg_temp.today() + 5, '{approvals,alerts,remarks}');
select is((select string_agg(distinct pg_temp.as_person(pg_temp.f(n), 'select concat_ws('' '', public.my_role(), private.holds(''hr''), (select count(*) from public.people_private), (select count(*) from public.people_private_public), (select count(*) from public.joiner_setups), public.can_start_performance_reviews())'), ' / ')
           from unnest(array[1, 2, 3, 4, 30, 31, 32, 33]) n), 'employee f 0 0 0 f', 'who waits has none of HR''s rights, also when they cover for an HR person');
select is((select concat_ws(' ', pg_temp.val(17, 'select count(*) from public.people_private'), pg_temp.val(17, 'select private.holds(''hr'')'))), '0 false', 'nor has anybody who covers for HR');
select matches(pg_temp.act(2, format('insert into public.setup_requests (person_id, kind, scope_id, approver_id) values (%L, ''hr_role'', %1$L, %L)', pg_temp.f(6), pg_temp.p(2))), '^42501', 'nobody writes such a request by hand');
select matches(pg_temp.act(n, format('update public.setup_requests set note = ''x'' where person_id = %L', pg_temp.f(1))), '^42501: The Founder decides who becomes HR', 'or changes one: ' || n) from unnest(array[2, 11]) n;
update public.people set role = 'hr' where id = pg_temp.f(12);
select matches(pg_temp.act(2, format('update public.people set work_email = ''other@kigantoglobal.test'' where id = %L', pg_temp.f(12))), '^42501: Only the Founder changes the sign-in email', 'the account of an HR person who has not signed in is not given to another email');
select matches(pg_temp.act(2, format('update public.people set work_email = ''other@kigantoglobal.test'' where id = %L', pg_temp.f(40))), '^42501: This person waits for the Founder', 'nor of somebody who waits');
select is(pg_temp.act(1, format('update public.people set work_email = ''t215.fixed@kigantoglobal.test'' where id = %L', pg_temp.f(12))), 'done 1', 'the Founder may');

-- Who is told, and who decides.
select is((select string_agg(distinct right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.priority || ' ' || n.title || ' | ' || n.body, ' || ') from public.notifications n join public.setup_requests r on r.id = n.record_id where r.person_id = pg_temp.f(1)),
  '01 decision_needed high Approve HR for T215 P1 | Bharat T. asked. Until you approve, their role is Employee, with none of HR''s rights.', 'the Founder is told at once, and nobody who covers');
select is((select can_mute::text from threads.notification_kinds() where kind = 'decision_needed'), 'false', 'in a way that cannot be muted');
create function pg_temp.req(p uuid) returns uuid language sql stable as $$ select r.id from public.setup_requests r where r.person_id = p and r.kind = 'hr_role' order by r.status = 'pending' desc, r.created_at desc limit 1 $$;
select is((select string_agg(n::text, ' ' order by n) from generate_series(1, 17) n where pg_temp.val(n, format('select public.setup_request_card(%L) ->> ''can_decide''', pg_temp.req(pg_temp.f(1)))) = 'true'), '1', 'only the Founder in person is offered the decision');
select is((select string_agg(n::text, ' ' order by n) from generate_series(1, 17) n where pg_temp.val(n, format('select count(*) from jsonb_array_elements(public.home_records(''approvals'', ''setup_request'', 0, 50) -> ''rows'') x where x ->> ''id'' = %L', pg_temp.req(pg_temp.f(1)))) = '1'), '1', 'and has it under Waiting for my decision');
select is(pg_temp.val(1, format('select x ->> ''label'' from generate_series(0, 1) p, jsonb_array_elements(public.home_records(''approvals'', ''setup_request'', p * 50, 50) -> ''rows'') x where x ->> ''id'' = %L', pg_temp.req(pg_temp.f(1)))), 'HR role for T215 P1', 'in plain words');
select is((select string_agg(distinct pg_temp.act(n, format('select public.decide_setup_request(%L, %L, ''why'')', pg_temp.req(pg_temp.f(1)), a)), ' | ') from generate_series(2, 17) n, unnest(array[true, false]) a), '42501: You cannot decide this request',
  'everyone else is refused, the Business Head who covers for the Founder and every other stand-in included');
select is(pg_temp.act(2, format('select public.decide_setup_request(%L, true, null)', gen_random_uuid())), '42501: You cannot decide this request', 'as for a request that is not there');
select is(pg_temp.val(2, format('select concat_ws('' | '', c ->> ''scope_name'', c ->> ''current'', c ->> ''asked_by'', c ->> ''can_withdraw'') from public.setup_request_card(%L) c', pg_temp.req(pg_temp.f(1)))), 'HR | Their role is Employee until the Founder approves, and they sign in as t215.p1@kigantoglobal.test | Bharat T. | true', 'the card says what they are meanwhile');
select is(pg_temp.but(format('select public.hr_role_request(%L) ->> ''status''', pg_temp.f(1)), null), '1=pending 2=pending 11=pending', 'a person''s page: the Founder, the Business Head and HR see that it waits');

select matches(pg_temp.act(1, format('select public.decide_setup_request(%L, false, '' '')', pg_temp.req(pg_temp.f(1)))), '^22023: Add a note to decline', 'the Founder refuses with a reason');
select is(pg_temp.act(1, format('select public.decide_setup_request(%L, false, ''One HR person is enough'')', pg_temp.req(pg_temp.f(1)))), 'done 1', 'and then');
select is(pg_temp.is_now(pg_temp.f(1)), 'employee active declined by 02', 'nothing changes');
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || n.title || ' | ' || n.body, ' || ' order by n.recipient_id) from public.notifications n where n.kind = 'access_decided' and n.title ~ 'T215 P1$'), '02 Refused: HR for T215 P1 | Asha T.: One HR person is enough', 'the Business Head hears why');
select is(pg_temp.act(2, format('select public.set_person_role(%L, ''hr'')', pg_temp.f(1))), 'done 1', 'the Business Head asks again');
select is(pg_temp.is_now(pg_temp.f(1)), 'employee active declined by 02, pending by 02', 'one more request waits');
select is(pg_temp.act(2, format('select public.set_person_role(%L, ''hr'')', pg_temp.f(1))), 'done 1', 'and once more, while it waits');
select is(pg_temp.is_now(pg_temp.f(1)), 'employee active declined by 02, pending by 02', 'files no second one');
select is((select string_agg(distinct pg_temp.act(n, format('select public.withdraw_hr_request(%L)', pg_temp.req(pg_temp.f(1)))), ' | ') from unnest(array[1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) n), '42501: You cannot take this request back', 'nobody but the Business Head takes it back');
select is(pg_temp.act(2, format('select public.withdraw_hr_request(%L)', pg_temp.req(pg_temp.f(1)))), 'done 1', 'who does');
select is(pg_temp.is_now(pg_temp.f(1)) || ' ' || (select count(*) from public.notifications n join public.setup_requests r on r.id = n.record_id where r.person_id = pg_temp.f(1) and n.done_at is null), 'employee active declined by 02, withdrawn by 02 0', 'and nothing is left waiting');
select matches(pg_temp.act(1, format('select public.decide_setup_request(%L, true, null)', pg_temp.req(pg_temp.f(1)))), '^22023: This request was already decided', 'what was taken back is not approved');

select is(pg_temp.act(1, format('select public.decide_setup_request(%L, true, null)', pg_temp.req(pg_temp.f(2)))), 'done 1', 'the Founder approves');
select is(pg_temp.is_now(pg_temp.f(2)) || ' ' || pg_temp.as_person(pg_temp.f(2), 'select private.holds(''hr'') || '' '' || (select count(*) > 0 from public.people_private)'), 'hr active approved by 02 true true', 'now they are HR, with HR''s rights');
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.title, ' || ' order by n.recipient_id, n.kind) from public.notifications n where n.title ~ 'T215 P2 ' and n.kind in ('access_decided', 'role_changed') and n.recipient_id <> pg_temp.f(2) and n.title !~ 'hand over'), '02 access_decided T215 P2 is HR now', 'the Business Head hears the answer, once');
select is(pg_temp.act(1, format('select public.decide_setup_request(%L, true, null)', (select pg_temp.req(j.person_id) from public.joiner_setups j where j.id = pg_temp.f(52)))), 'done 1', 'and for what a stand-in asked');
select is((select string_agg(right(n.recipient_id::text, 2), ' ' order by n.recipient_id) from public.notifications n where n.title = 'T215 Sheet 2 is HR now'), '02 16', 'both hear it');
select is((select string_agg(table_name || ' ' || right(actor_id::text, 2), ', ' order by table_name) from public.audit_log where action = 'update' and (table_name = 'people' and record_id = pg_temp.f(2) and after ->> 'role' = 'hr' and before ->> 'role' = 'employee' or table_name = 'setup_requests' and after ->> 'person_id' = pg_temp.f(2)::text and after ->> 'status' = 'approved')), 'people 01, setup_requests 01', 'the audit log says that the Founder did it');

-- Another role meanwhile, or gone: the request ends.
select is(pg_temp.act(2, format('update public.people set role = ''finance'' where id = %L', pg_temp.f(3))), 'done 1', 'the Business Head gives another role instead');
select is(pg_temp.is_now(pg_temp.f(3)), 'finance active withdrawn by 02', 'nobody waits for HR any more');
select is(pg_temp.act(2, format('update public.people set department_id = %L where id = %L', pg_temp.dept('sales_ops'), pg_temp.f(4))), 'done 1', 'another department alone');
select is(pg_temp.is_now(pg_temp.f(4)), 'employee active pending by 02', 'does not end it');
update public.people set employment_status = 'exited', exit_on = pg_temp.today() - 1 where id = pg_temp.f(4);
select is(pg_temp.is_now(pg_temp.f(4)), 'employee exited withdrawn by 02', 'leaving does');

-- What stays as it was.
select is(pg_temp.act(1, format('update public.people set role = ''hr'' where id = %L', pg_temp.f(7))), 'done 1', 'the Founder makes somebody HR');
select is(pg_temp.is_now(pg_temp.f(7)) || ' ' || (select string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.title, ' ') from public.notifications n where n.title ~ 'made T215 P7'), 'hr active nothing waits 02 role_changed Asha T. made T215 P7 HR', 'at once, and the Business Head is told');
select is(pg_temp.act(2, format('update public.people set role = ''employee'', department_id = %L where id = %L', pg_temp.dept('finance'), pg_temp.f(7))), 'done 1', 'from HR to another role: no approval');
select is(pg_temp.is_now(pg_temp.f(7)), 'employee active nothing waits', 'and at once');
select is(pg_temp.act(2, format('update public.people set role = ''portal_admin'' where id = %L', pg_temp.f(8))), 'done 1', 'a Portal Admin by the Business Head');
select is(pg_temp.is_now(pg_temp.f(8)) || ' ' || (select count(*) from public.notifications n where n.recipient_id = pg_temp.p(1) and n.title = 'Bharat T. made T215 P8 Portal Admin'), 'portal_admin active nothing waits 1', 'at once, and the Founder is told, as before');
select is(pg_temp.act(2, format('update public.people set full_name = ''Kavya Test'', exit_on = %L, employment_status = ''notice'' where id = %L', pg_temp.today() + 60, pg_temp.p(11))) || ' ' || pg_temp.is_now(pg_temp.p(11)), 'done 1 hr active nothing waits', 'an HR person of today');
select is(pg_temp.is_now(pg_temp.p(11)), 'hr notice nothing waits', 'stays HR, also with a last day ahead');
select matches(pg_temp.act(11, format('update public.people set role = ''hr'' where id = %L', pg_temp.f(9))), '^42501', 'HR makes nobody HR, as before');
update public.people set exit_on = pg_temp.today() - 1 where id = pg_temp.p(1);
select matches(pg_temp.act(2, format('update public.people set role = ''hr'' where id = %L', pg_temp.f(9))), '^22023: The Founder approves whoever becomes HR, and no Founder can sign in now', 'without a Founder nobody becomes HR, and it is said');
update public.people set exit_on = null where id = pg_temp.p(1);

-- =====================================================================================================
-- B. A request about the Business Head
-- =====================================================================================================
create function pg_temp.kpi() returns text language sql as $$ select md5(string_agg(k::text, '|' order by k::text)) from kpi.hr_05(date_trunc('month', pg_temp.today())::date, pg_temp.today()) k $$;
insert into public.hr_requests (id, person_id, summary) values (pg_temp.f(60), pg_temp.p(10), 'T215 an ordinary one');
create temp table was on commit drop as select pg_temp.kpi() as k, pg_temp.val(11, 'select public.home_section(''{hr-requests}'') ->> ''tiles''') as hr_home, pg_temp.val(2, 'select count(*) from public.audit_log') as bh_log;
select is(pg_temp.act(n, format('insert into public.hr_requests (id, person_id, summary, founder_only) values (%L, %L, ''T215-SECRET %s'', true)', pg_temp.f(60 + n), pg_temp.p(n), n)), 'done 1', 'can write one: ' || n) from unnest(array[10, 11, 14, 16]) n;
select matches(pg_temp.act(n, format('insert into public.hr_requests (person_id, summary, founder_only) values (%L, ''x'', true)', pg_temp.p(n))), '^42501: hr_requests: the Founder and the Business Head ask HR', 'the choice is not for ' || n) from unnest(array[1, 2]) n;

-- 70 is the Employee's; everyone is asked in every way there is.
select is(pg_temp.but(format('select count(*) from public.hr_requests where id = %L', pg_temp.f(70)), '0'), '1=1 10=1', 'the row: the Founder and who wrote it');
select is(pg_temp.but(format('select summary from public.hr_requests_public where id = %L', pg_temp.f(70)), null), '1=T215-SECRET 10 10=T215-SECRET 10', 'the text: the same two');
select is(pg_temp.but('select count(*) from public.hr_requests where founder_only', '0'), '1=4 10=1 11=1 14=1 16=1', 'how many there are: the Founder all, the others their own');
select is(pg_temp.but(format('select public.can_see_record(''hr_request'', %L)', pg_temp.f(70)), 'false'), '1=true 10=true', 'as a record of any other page, a file or a search: the same two');
select is(pg_temp.but(format('select count(*) from public.audit_log where record_id = %L', pg_temp.f(70)), '0'), '1=1', 'in the audit log: the Founder');
select is(pg_temp.but(format('select public.can_read_audit_content(%s) || '' '' || (select count(*) from public.audit_images(array[%1$s]))', (select id from public.audit_log where record_id = pg_temp.f(70))), 'false 0'), '1=true 1', 'nor by its number');
select is(pg_temp.val(2, 'select count(*) from public.audit_log'), (select bh_log from was), 'the Business Head''s log has not grown by one line');
select is(pg_temp.val(11, 'select public.home_section(''{hr-requests}'') ->> ''tiles'''), (select hr_home from was), 'nor the number on HR''s home');
select is(pg_temp.kpi(), (select k from was), 'nor KPI HR-05, in value, count or records');
select is((select string_agg(distinct right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.title, ' | ') from public.notifications n where n.record_type = 'hr_request' and n.record_id = pg_temp.f(70)), '01 decision_needed A request only you can read', 'the notice, so also the email and the push: the Founder only, without a name');
select is((select string_agg(n::text, ' ' order by n) from generate_series(1, 17) n where pg_temp.val(n, format('select count(*) from jsonb_array_elements(public.home_records(''approvals'', ''hr_request'', 0, 50) -> ''rows'') x where x ->> ''id'' = %L', pg_temp.f(70))) = '1'), '1', 'Waiting for my decision: the Founder only');
select is((select string_agg(distinct pg_temp.act(n, format('update public.hr_requests set status = ''resolved'' where id = %L', pg_temp.f(70))), ' ') from unnest(array[2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17]) n), 'done 0', 'nobody else answers it, and is told no more than for one that is not there');
select is((select string_agg(distinct pg_temp.act(n, format('select public.give_request_to_hr(%L, now())', i)), ' | ') from generate_series(2, 17) n, unnest(array[pg_temp.f(70), pg_temp.f(60), gen_random_uuid()]) i), '42501: You cannot give this request to HR', 'nor gives it on: one answer, whether it is there or not');
select is((select string_agg(distinct pg_temp.act(n, format('insert into public.threads (record_type, record_id, type, created_by) values (''hr_request'', %L, ''note'', %L)', i, pg_temp.p(n))), ' | ') from unnest(array[1, 2, 10, 11, 14]) n, unnest(array[pg_temp.f(70), gen_random_uuid()]) i), '22023: A remark cannot be started on a hr_request (docs/03 §1)', 'no remark on it, with the answer of one that is not there');
select matches(pg_temp.act(n, format('update public.hr_requests set founder_only = %s where id = %L', case when o then 'false' else 'true' end, i)), '^(42501|done 0)', 'nobody turns one into the other: ' || n || ' ' || o)
from (values (10, true, pg_temp.f(70)), (10, false, pg_temp.f(60)), (11, false, pg_temp.f(60)), (2, false, pg_temp.f(60)), (1, true, pg_temp.f(70)), (1, false, pg_temp.f(60))) v(n, o, i);
select is(pg_temp.act(10, format('update public.hr_requests set summary = ''T215-SECRET 10 longer'' where id = %L', pg_temp.f(70))), 'done 1', 'who wrote it may still change the text while it is open');
select is(pg_temp.but(format('select count(*) from public.hr_requests where id = %L', pg_temp.f(60)), '0'), '1=1 2=1 10=1 11=1', 'an ordinary request keeps its readers');

-- The Founder answers one, and gives another to HR.
select is(pg_temp.act(1, format('update public.hr_requests set status = ''resolved'' where id = %L', pg_temp.f(76))), 'done 1', 'the Founder answers');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title, ' | ') from public.notifications where record_id = pg_temp.f(76) and kind = 'access_decided'), '16 Your request to the Founder was resolved', 'who wrote it hears of it, nobody else');
select is(pg_temp.act(1, format('select public.give_request_to_hr(%L, (select updated_at from public.hr_requests where id = %1$L))', pg_temp.f(70))), 'done 1', 'the Founder gives one to HR');
select is(pg_temp.but(format('select summary from public.hr_requests_public where id = %L', pg_temp.f(70)), null), '1=T215-SECRET 10 longer 2=T215-SECRET 10 longer 10=T215-SECRET 10 longer 11=T215-SECRET 10 longer', 'then HR and the Business Head read it');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title, ' | ' order by recipient_id) from public.notifications where record_id = pg_temp.f(70) and done_at is null and recipient_id in (pg_temp.p(1), pg_temp.p(2), pg_temp.p(10), pg_temp.p(11))), '10 The Founder gave your request to HR | 11 New HR request from Jai T.', 'HR is asked, and who wrote it knows');
select is(pg_temp.val(2, format('select count(*) from public.audit_log where record_id = %L', pg_temp.f(70))) || pg_temp.val(1, format('select count(*) from public.audit_log where record_id = %L', pg_temp.f(70))), '03', 'the entries from before stay closed to the Business Head');
select is(pg_temp.kpi(), (select k from was), 'and KPI HR-05 does not count what HR got late');
select matches(pg_temp.act(1, format('select public.give_request_to_hr(%L, now())', pg_temp.f(70))), '^42501', 'there is no second time, and no way back');

-- =====================================================================================================
-- C. The day does not move (P5-T01, M-1): the Business Head may change the time zone, and nobody comes back by it
-- =====================================================================================================
-- 240 is written as HR after their last day; 241 is HR and their last day was yesterday; 242 is an employee of the same kind;
-- 243 leaves today. 244 had a cover from the Founder, a place in a brand's team and a grant, all until yesterday.
select is(pg_temp.act(2, format('insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, exit_on, employment_status) values (%L, ''t215.p240@kigantoglobal.test'', ''T215 P240'', ''hr'', %L, %L, %L, %L, %L, ''active'')',
  pg_temp.f(240), pg_temp.unit('shared'), pg_temp.dept('finance'), pg_temp.p(2), pg_temp.today() - 90, pg_temp.today() - 1)), 'done 1', 'the Business Head adds somebody as HR after their last day');
select is(pg_temp.is_now(pg_temp.f(240)), 'employee active nothing waits', 'they are an Employee');
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, exit_on, employment_status)
select pg_temp.f(n), 't215.p' || n || '@kigantoglobal.test', 'T215 P' || n, r::public.app_role, pg_temp.unit('shared'), pg_temp.dept('finance'), pg_temp.p(2), pg_temp.today() - 400, pg_temp.today() + d, 'notice'
from (values (241, 'hr', -1), (242, 'employee', -1), (243, 'employee', 0), (244, 'employee', null)) v(n, r, d);
update public.people set auth_user_id = id where id in (select pg_temp.f(n) from generate_series(240, 244) n);
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.f(245), 't215-brand', 'T215 Brand', 'client', 'active', pg_temp.p(8)), (pg_temp.f(246), 't215-brand-2', 'T215 Brand 2', 'client', 'active', pg_temp.p(8));
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date, to_date) values (pg_temp.f(245), pg_temp.f(244), 'executor', pg_temp.today() - 9, pg_temp.today() - 1);
insert into public.access_grants (person_id, scope_type, scope_id, reason, granted_by, expires_at) values (pg_temp.f(244), 'brand', pg_temp.f(246), 'T215', pg_temp.p(1), (pg_temp.today())::timestamp at time zone 'Asia/Kolkata');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(1), pg_temp.f(244), pg_temp.today() - 9, pg_temp.today() - 1, '{approvals,alerts,remarks}');
-- What each of them can do, in the zone as it is.
create function pg_temp.reach() returns text language sql as $$
  select string_agg(coalesce(pg_temp.as_f(n, 'select public.my_role()'), 'nobody') || ' ' || pg_temp.as_f(n, 'select count(*) from public.people_private_public'), ', ' order by n)
         || ' | brands ' || pg_temp.as_f(244, format('select count(*) from public.brands where id in (%L, %L)', pg_temp.f(245), pg_temp.f(246)))
         || ' cover ' || pg_temp.as_f(244, format('select public.delegated_to_me(%L, ''approvals'')', pg_temp.p(1)))
         || ' told ' || (pg_temp.f(244) = any (access.delegates_of(pg_temp.p(1), 'approvals')))
  from generate_series(240, 243) n;
$$;
select is(pg_temp.reach(), 'nobody 0, nobody 0, nobody 0, employee 0 | brands 0 cover false told false', 'yesterday is over for all of them, and who leaves today still works');
select is(pg_temp.act(2, format('update public.settings set value = %L where key = ''timezone''', to_json(z)::text)) || ' ' || pg_temp.reach(), 'done 1 nobody 0, nobody 0, nobody 0, employee 0 | brands 0 cover false told false', 'the same after the Business Head sets the time zone to ' || z)
from unnest(array['Pacific/Honolulu', 'Pacific/Pago_Pago', 'Pacific/Kiritimati']) z;
select is(pg_temp.act(2, format('update public.people set exit_on = null, employment_status = ''active'' where id = %L', pg_temp.f(n))), 'done 1', 'brought back in another zone: ' || n) from unnest(array[240, 241]) n;
select is(pg_temp.is_now(pg_temp.f(240)) || ', ' || pg_temp.is_now(pg_temp.f(241)), 'employee active nothing waits, employee active pending by 02', 'neither is HR: who was HR waits for the Founder');
update public.settings set value = '"Asia/Kolkata"' where key = 'timezone';

-- Nobody to read it.
update public.people set exit_on = pg_temp.today() - 1 where id = pg_temp.p(1);
select is(pg_temp.but('select public.founder_can_answer()', 'false'), null, 'without a Founder who can sign in the form does not offer it');
select matches(pg_temp.act(10, format('insert into public.hr_requests (person_id, summary, founder_only) values (%L, ''x'', true)', pg_temp.p(10))), '^P0001: hr_requests: no Founder can sign in now', 'and it is not sent to nobody');

-- A Founder whose sign-in is blocked cannot answer either: for a request, and for who becomes HR (P5-T01, L-8).
update public.people set exit_on = null where id = pg_temp.p(1);
insert into auth.users (id, email) values (pg_temp.p(1), 't215.founder@kigantoglobal.test') on conflict (id) do nothing;
select is(pg_temp.but('select public.founder_can_answer()', 'true'), '1=false', 'back again: the form offers it to the others');
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.p(1);
select is(pg_temp.but('select public.founder_can_answer()', 'false'), null, 'a Founder who is banned cannot sign in: the form does not offer it');
select matches(pg_temp.act(10, format('insert into public.hr_requests (person_id, summary, founder_only) values (%L, ''x'', true)', pg_temp.p(10))), '^P0001: hr_requests: no Founder can sign in now', 'nor is it sent');
select matches(pg_temp.act(2, format('select public.set_person_role(%L, ''hr'')', pg_temp.f(240))), '^22023: The Founder approves whoever becomes HR, and no Founder can sign in now', 'and nobody is made HR');

select * from finish();
rollback;
