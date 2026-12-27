-- P5 cover, fix round (orchestration/reports/P5-round2-access-review.md, M-2, L-2, L-3): an HR person who made the place
-- of the Team Lead empty does not decide that person's access requests; the Team Lead and the Business Head are told what
-- HR decided; nobody covers for HR's part; and the sets of the select policy say what the single questions say.
-- People as in 07_lead_cover: 11 and 15 are HR, 9 the Team Lead of 10, 16 another Team Lead, 17 has no Team Lead.
begin;
select plan(50);
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('44800000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
update public.people set auth_user_id = id where id between pg_temp.p(1) and pg_temp.p(14);
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, employment_type, joined_on, auth_user_id)
select pg_temp.p(x.n), 't448-' || x.n || '@kigantoglobal.test', x.name, x.name, x.role::public.app_role, d.unit_id, d.id, pg_temp.p(x.m), 'active', 'full_time', private.today() - 300, pg_temp.p(x.n)
from (values (15, 'Hema C.', 'hr', 'hr', 2), (16, 'Tarun C.', 'team_lead', 'seo', 3), (17, 'Esha C.', 'employee', 'studio', 4)) x(n, name, role, dept, m)
join public.departments d on d.code = x.dept;
update public.departments set lead_person_id = pg_temp.p(16) where code = 'seo';

-- One statement as that person, kept: the first column, 'ok', or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
    res := coalesce(res, 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Whom the statement touches one row for, of the 17; always undone.
create function pg_temp.who(q text) returns text language plpgsql as $$
declare c bigint; out text[] := '{}';
begin
  for n in 1..17 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q; get diagnostics c = row_count;
      raise exception using errcode = 'XT003', message = c::text;
    exception when sqlstate 'XT003' then if sqlerrm = '1' then out := out || n::text; end if;
      when others then null;
    end;
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return array_to_string(out, ' ');
end $$;
create function pg_temp.reads(n int) returns text language sql as $$ select pg_temp.who(format('select 1 from public.access_requests where id = %L', pg_temp.i(n))) $$;
create function pg_temp.decides(n int) returns text language sql as $$ select pg_temp.who(format('select public.decide_access_request(%L, true)', pg_temp.i(n))) $$;
create function pg_temp.approves(n int) returns text language sql as $$ select pg_temp.who(format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(n))) $$;
create function pg_temp.told(r uuid, k text) returns text language sql stable as $$
  select coalesce(string_agg((right(n.recipient_id::text, 2)::int)::text || case when n.done_at is null then '' else ' done' end, ', ' order by n.recipient_id), 'nobody')
  from public.notifications n where n.record_id = r and n.kind = k;
$$;
create function pg_temp.ask(n int, person int) returns text language sql as $$
  select pg_temp.act(person, format('insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values (%L, %L, ''brand'', ''b0000000-0000-4000-8000-000000000004'', ''T448'')', pg_temp.i(n), pg_temp.p(person)));
$$;
create function pg_temp.leave(n int, person int, away int default 40) returns text language sql as $$
  select pg_temp.act(person, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values (%L, %L, %L, %L, ''casual'', ''T448'')',
                                    pg_temp.i(n), pg_temp.p(person), private.today() + away, private.today() + away + 6));
$$;
create function pg_temp.view(n int, r int, col text) returns text language sql as $$
  select pg_temp.act(n, format('select %s::text from public.access_requests_overview() where id = %L', col, pg_temp.i(r)));
$$;

-- HR's part of who decides request 1, and whether everybody else still can.
create function pg_temp.hr() returns text language sql as $$
  select coalesce(nullif(array_to_string(array(select x from unnest(string_to_array(pg_temp.decides(1), ' ')) x where x in ('11', '15')), ' '), ''), 'nobody in HR')
$$;
select is(pg_temp.ask(1, 10), 'ok', 'the Employee asks; the Team Lead is here');
select is(pg_temp.hr(), 'nobody in HR', 'HR does not decide');

-- ================================================================ 1. The three ways of the review
savepoint a;
select is(pg_temp.act(11, format('update public.people set employment_status = ''on_leave'' where id = %L', pg_temp.p(9))), 'ok', 'way 1: HR 11 sets the Team Lead on leave');
select is(pg_temp.hr(), '15', 'way 1: the other HR person decides, not 11');
select is(pg_temp.act(11, format('select public.decide_access_request(%L, true)', pg_temp.i(1))),
  '42501: You made the change that leaves Jai T. without a Team Lead today (leave, access, a cover, a department or a manager), so you do not decide this. The Business Head or somebody else in HR does.', 'way 1: refused, with the reason');
select is(pg_temp.view(11, 1, 'concat_ws('' | '', person_name, scope_label, reason, coalesce(scope_id::text, ''no id''), can_decide, routed_to_me, left(why_not, 19))'),
  'Jai T. | a brand |  | no id | f | f | You made the change', 'way 1: the page says why, without the client or the reason given');
select is(pg_temp.act(11, 'select count(*)::text from public.access_requests'), '0', 'way 1: and 11 does not read the request itself');
select is(pg_temp.view(15, 1, 'coalesce(why_not, ''-'') || can_decide'), '-true', 'way 1: 15 reads no such sentence');
select is(pg_temp.act(11, format('update public.people set employment_status = ''notice'' where id = %L', pg_temp.p(9))) || ' ' ||
          pg_temp.act(11, format('update public.people set employment_status = ''on_leave'' where id = %L', pg_temp.p(9))) || ' ' || pg_temp.hr(), 'ok ok 15', 'way 1: in two steps it is the same act');
update public.people set employment_status = 'exited' where id = pg_temp.p(15);
select is(pg_temp.decides(1), '1 2 9', 'way 1: with one HR person the Business Head decides');
select is(pg_temp.view(10, 1, 'approver_name'), 'The Business Head', 'way 1: and the Employee reads so');
select is(pg_temp.act(11, format('select public.decide_access_request(%L, true)', pg_temp.i(1))) ~ 'so you do not decide this\. The Business Head does\.$', true, 'way 1: so does 11');
rollback to a;

select is(pg_temp.act(11, format('update public.people set department_id = null, manager_id = %L where id = %L', pg_temp.p(4), pg_temp.p(10))), 'ok', 'way 2: HR 11 takes the department off the Employee and names a head');
select is(pg_temp.hr(), '15', 'way 2: 15 decides, not 11');
rollback to a;
select is(pg_temp.act(11, format('update public.people set department_id = (select id from public.departments where code = ''ai''), manager_id = %L where id = %L', pg_temp.p(4), pg_temp.p(10))), 'ok', 'way 2: or moves them to a department that nobody leads');
select is(pg_temp.act(11, format('update public.people set department_id = (select id from public.departments where code = ''tech'') where id = %L', pg_temp.p(10))) || ' ' || pg_temp.hr(), 'ok 15', 'way 2: and on to another one');
select is(pg_temp.act(2, format('update public.people set department_id = (select id from public.departments where code = ''ai''), manager_id = %L where id = %L', pg_temp.p(3), pg_temp.p(10))) || ' ' || pg_temp.hr(), 'ok 11 15', 'once the Business Head has chosen another department and manager it is not the act of 11 any more');
rollback to a;

insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by)
values (pg_temp.i(90), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(9), pg_temp.p(2));
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i(81), pg_temp.p(9), pg_temp.p(7), private.today() - 1, private.today() + 3, '{approvals}');
select is(pg_temp.hr(), 'nobody in HR', 'way 3: away with a stand-in, nobody in HR decides');
savepoint b;
select is(pg_temp.act(11, format('select public.end_delegation(%L)', pg_temp.i(81))), '', 'way 3: HR 11 ends the cover');
select is(pg_temp.hr(), '15', 'way 3: 15 decides, not 11');
rollback to b;
select is(pg_temp.act(11, format('update public.people set employment_status = ''exited'' where id = %L', pg_temp.p(7))) || ' ' || pg_temp.hr(), 'ok 15', 'or ends the access of the stand-in');
rollback to b;
select is(pg_temp.act(11, format('insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (%L, %L, private.today(), private.today(), ''{remarks}'')', pg_temp.p(10), pg_temp.p(7))) || ' ' || pg_temp.hr(), 'ok 15',
  'or writes a cover from the Employee to the stand-in, who then may not decide');
rollback to a;

-- ================================================================ 2. Leave: who asked for it
-- A leave as it stands after it was filed by the third, approved by the fourth.
create function pg_temp.off(filed int, decided int) returns text language plpgsql as $$
declare r text;
begin
  insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by)
  values (pg_temp.i(91), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(filed), pg_temp.p(decided));
  r := pg_temp.hr();
  raise exception using errcode = 'XT004', message = r;
exception when sqlstate 'XT004' then return sqlerrm;
end $$;
select is(pg_temp.off(9, 11), '11 15', 'leave the Team Lead asked for: whoever in HR approved it still decides');
select is(pg_temp.off(11, 11), '15', 'filed and approved by 11: not 11');
select is(pg_temp.off(15, 11), 'nobody in HR', 'filed by one HR person, approved by the other: neither');
select is(pg_temp.off(11, 2), '11 15', 'filed by 11, approved by the Business Head: both');
select is(pg_temp.act(9, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind) values (%L, %L, private.today() + 5, private.today() + 12, ''casual'')', pg_temp.i(92), pg_temp.p(9))), 'ok', 'the Team Lead asks for leave next week');
select is(pg_temp.act(11, format('update public.leave_requests set from_date = private.today() where id = %L', pg_temp.i(92))) || ' ' ||
          pg_temp.act(11, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(92))) || ' ' || pg_temp.hr(), 'ok ok 15', '11 moves it to today and approves it: not 11');
rollback to a;

-- ================================================================ 3. Who is told
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
select is(pg_temp.hr(), '11 15', 'somebody else set the Team Lead on leave: both in HR');
select is(access.ask_waiting(), 3, 'the Business Head and HR are asked');
select is(pg_temp.act(11, format('select status from public.decide_access_request(%L, true, ''For the audit'')', pg_temp.i(1))), 'approved', '11 approves');
select is(pg_temp.told(pg_temp.i(1), 'access_requested'), '2 done, 9, 11 done, 15 done', 'what the Team Lead was asked stays open for them');
select is((select read_at from public.notifications where record_id = pg_temp.i(1) and kind = 'access_requested' and recipient_id = pg_temp.p(9)), null, 'and unread');
select is(pg_temp.told(pg_temp.i(1), 'access_decided'), '2, 9, 10', 'the Business Head, the Team Lead and the Employee are told');
select is((select string_agg(distinct title || ' / ' || body, '; ') from public.notifications where record_id = pg_temp.i(1) and kind = 'access_decided' and recipient_id in (pg_temp.p(2), pg_temp.p(9))),
  'Kavya T. in HR approved the request of Jai T. for a brand / Decided in place of the Team Lead. Access until ' || to_char((now() + interval '30 days') at time zone work.time_zone(), 'DD Mon YYYY') || '. Note: For the audit', 'who decided what, without the client''s name');
rollback to a;
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
select is(pg_temp.act(2, format('select status from public.decide_access_request(%L, false)', pg_temp.i(1))), 'declined', 'the Business Head decides');
select is(pg_temp.told(pg_temp.i(1), 'access_decided'), '10', 'as before, only the Employee is told');
rollback to a;

-- Without a login one is told nothing: asked in the hour after the first sign-in; and with nobody else, the Founder is asked.
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
update public.people set auth_user_id = null where id = pg_temp.p(2);
select is(access.ask_waiting(), 2, 'a Business Head without a login: only HR is told');
select is(access.ask_waiting(), 0, 'nothing more an hour later');
update public.people set auth_user_id = id where id = pg_temp.p(2);
select is(access.ask_waiting(), 1, 'signed in: asked within the hour');
select is(pg_temp.told(pg_temp.i(1), 'access_requested'), '2, 9, 11, 15', 'so the Business Head has the message');
update public.people set auth_user_id = null where id in (pg_temp.p(2), pg_temp.p(11), pg_temp.p(15));
select is(access.ask_waiting() || ' ' || access.deciders_text(pg_temp.p(10), 'access'), '1 The Business Head, HR or the Founder', 'nobody of them has a login: the Founder too');
rollback to a;

-- ================================================================ 4. L-2: no cover for HR's part
update public.people set employment_status = 'exited' where id in (pg_temp.p(2), pg_temp.p(9));
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(11), pg_temp.p(12), private.today(), private.today(), '{approvals}');
select is(access.approver_of(pg_temp.p(10)), pg_temp.p(11), 'no Business Head: the request is with HR');
select is(pg_temp.decides(1) || ' | ' || pg_temp.reads(1), '1 11 15 | 1 3 10 11 14 15', 'whoever covers for HR neither decides nor reads it');
select is(pg_temp.act(12, format('select concat(public.can_decide_access_request(%L), public.can_see_thread_record(''access_request'', %L, null))', pg_temp.p(10), pg_temp.i(1))), 'ff', 'also asked directly, and its remarks');
rollback to a;

-- ================================================================ 5. L-3: the sets say what the single questions say
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(5), pg_temp.p(12), private.today(), private.today(), '{approvals}');
insert into public.access_requests (person_id, scope_type, scope_id, reason, status) select p.id, 'brand', 'b0000000-0000-4000-8000-000000000003', 'T448', 'pending' from public.people p where p.role <> 'portal_admin';
insert into public.access_requests (person_id, scope_type, scope_id, reason, status, decider_id) select p.id, 'brand', 'b0000000-0000-4000-8000-000000000002', 'T448', 'approved', pg_temp.p(11) from public.people p where p.role = 'employee';
select is(pg_temp.act(11, format('update public.people set manager_id = %L where id = %L', pg_temp.p(2), pg_temp.p(17))), 'ok', 'an act of 11 that empties nothing');
create temp table asked (n int, id uuid, one boolean, page boolean) on commit drop;
grant all on asked to authenticated;
create temp table seen (n int, id uuid) on commit drop;
grant all on seen to authenticated;
do $$
begin
  for n in 1..17 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
    insert into asked select n, x.id, x.person_id = pg_temp.p(n) or public.my_role() = 'portal_admin' or private.reads_access_request(x.person_id, x.status, x.decider_id),
      x.status = 'pending' and x.person_id <> pg_temp.p(n) and public.can_decide_access_request(x.person_id) and public.can_decide_request_of(x.person_id) from public.access_requests x;
    execute 'set local role authenticated';
    insert into seen select n, x.id from public.access_requests x;
    execute 'reset role';
  end loop;
end $$;
select is_empty($$ select a.n, a.id from asked a where a.one <> exists (select 1 from seen s where s.n = a.n and s.id = a.id) $$, 'every row for all 17: the policy reads what private.reads_access_request answers');
create temp table page (n int, id uuid, can_decide boolean) on commit drop;
grant all on page to authenticated;
do $$
begin
  for n in 1..17 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
    insert into page select n, o.id, o.can_decide from public.access_requests_overview() o;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
select is_empty($$ select a.n, a.id, a.one, a.page, p.can_decide from asked a full join page p using (n, id) where a.one is distinct from (p.id is not null) or a.page is distinct from coalesce(p.can_decide, false) $$,
  'and the page: the same rows, and the button for exactly those who may');
select ok((select count(*) from seen where n = 11) between 3 and 30 and (select count(*) from asked where page) > 40, 'with something to compare');
select is_empty($$ select r from unnest('{anon,authenticated,service_role}'::text[]) r where has_table_privilege(r, 'private.place_acts', 'select') or has_table_privilege(r, 'private.place_acts', 'insert')
  or has_function_privilege(r, 'access.hr_people()', 'execute') $$, 'nobody signed in reads who did what');
select * from finish();
rollback;
