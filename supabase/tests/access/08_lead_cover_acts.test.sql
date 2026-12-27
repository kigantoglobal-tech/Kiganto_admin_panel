-- P5 cover, fix round (orchestration/reports/P5-round2-access-review.md, M-2, L-2, L-3): an HR person who made the place
-- of the Team Lead empty does not decide that person's access requests; the Team Lead and the Business Head are told what
-- HR decided; nobody covers for HR's part; and the sets of the select policy say what the single questions say.
-- People as in 07_lead_cover: 11 and 15 are HR, 9 the Team Lead of 10, 16 another Team Lead, 17 has no Team Lead.
begin;
select plan(101);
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
create function pg_temp.moved(who int, dept text, boss int) returns text language sql as $$
  select pg_temp.act(who, format('update public.people set department_id = (select id from public.departments where code = %L), manager_id = %L where id = %L', dept, pg_temp.p(boss), pg_temp.p(10)));
$$;
create function pg_temp.status(who int, whose int, st text) returns text language sql as $$
  select pg_temp.act(who, format('update public.people set employment_status = %L where id = %L', st, pg_temp.p(whose)));
$$;
-- Who in HR would be held back for 10 on that day from today.
create function pg_temp.held(d int) returns text language sql as $$
  select coalesce(string_agg(distinct right(e.by_person::text, 2), ' '), 'nobody') from private.place_emptied e where e.person_id = pg_temp.p(10) and e.days @> private.today() + d;
$$;
-- 9 asked for this leave and the Business Head approved it.
create function pg_temp.own_leave() returns void language sql as $$
  insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by)
  values (pg_temp.i(90), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(9), pg_temp.p(2));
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
select is(pg_temp.act(2, format('update public.people set department_id = (select id from public.departments where code = ''social_media''), manager_id = %L where id = %L', pg_temp.p(9), pg_temp.p(10))) || ' ' ||
          pg_temp.act(2, format('update public.people set department_id = (select id from public.departments where code = ''ai''), manager_id = %L where id = %L', pg_temp.p(3), pg_temp.p(10))) || ' ' || pg_temp.hr(), 'ok ok 11 15',
  'the Business Head gives them a team again and takes it away: that is not the act of 11');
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

-- ================================================================ 1b. The four histories of the second look (N-1)
update public.people set department_id = (select id from public.departments where code = 'seo'), manager_id = pg_temp.p(16) where id = pg_temp.p(10);
select is(pg_temp.moved(11, 'social_media', 9), 'ok', 'history 1: long ago 11 moved the Employee from one Team Lead to another');
do $$ begin perform pg_temp.own_leave(); end $$;
select is(pg_temp.hr(), '11 15', 'history 1: today the new one is on leave they asked for: 11 decides');
rollback to a;
update public.people set manager_id = pg_temp.p(16) where id = pg_temp.p(10);
select is(pg_temp.moved(11, 'social_media', 9), 'ok', 'history 2: long ago 11 changed only the manager');
do $$ begin perform pg_temp.own_leave(); end $$;
select is(pg_temp.hr(), '11 15', 'history 2: 11 decides');
rollback to a;
select is(pg_temp.status(15, 9, 'on_leave') || ' ' || pg_temp.status(11, 9, 'active') || ' ' || pg_temp.hr(), 'ok ok nobody in HR', 'history 3: 15 had set the Team Lead on leave, 11 took it back');
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.hr(), 'ok 15', 'history 3: then 11 sets them on leave again: not 11');
rollback to a;
update public.people set department_id = null, manager_id = pg_temp.p(4) where id = pg_temp.p(10);
select is(pg_temp.moved(11, 'social_media', 9) || ' ' || pg_temp.hr(), 'ok nobody in HR', 'history 4: 11 placed a new person');
select is(access.ask_waiting(), 0, 'history 4: the Team Lead was asked already');
select is(pg_temp.act(11, format('update public.people set department_id = null, manager_id = %L where id = %L', pg_temp.p(4), pg_temp.p(10))) || ' ' || pg_temp.hr(), 'ok 15', 'history 4: then 11 takes the department off again: not 11');
select is(pg_temp.act(15, format('select status from public.decide_access_request(%L, true)', pg_temp.i(1))), 'approved', 'history 4: 15 approves');
select is(pg_temp.told(pg_temp.i(1), 'access_requested'), '9 done', 'history 4: the Team Lead cannot open it any more, so what they were asked is closed');
select is((select title || ' / ' || (body ~ '^You were asked on .*\. The person is not in your team any more, so you cannot open it\.$') || ' ' || (record_id is null) || ' ' || link_path from public.notifications where recipient_id = pg_temp.p(9) and kind = 'access_decided'),
  'Hema C. in HR decided an access request you were asked about / true true /access-requests', 'history 4: and they are told, without the person or the client');
rollback to a;

-- What takes effect on a later day.
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by) values (pg_temp.i(93), pg_temp.p(9), private.today() + 1, private.today() + 3, 'casual', 'pending', pg_temp.p(11));
select is(pg_temp.act(15, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(93))), 'ok', '11 filed leave for the Team Lead from tomorrow, 15 approves it');
select is(pg_temp.held(0) || ', ' || pg_temp.held(1) || ', ' || pg_temp.held(3) || ', ' || pg_temp.held(4), 'nobody, 11 15, 11 15, nobody', 'both count, on the days of that leave');
rollback to a;
select is(pg_temp.act(11, format('update public.people set exit_on = private.today() + 2 where id = %L', pg_temp.p(9))), 'ok', '11 writes a last day');
select is(pg_temp.held(2) || ', ' || pg_temp.held(3) || ', ' || pg_temp.held(300), 'nobody, 11, 11', 'it counts from the day after');
select is(pg_temp.act(2, format('update public.people set exit_on = null where id = %L', pg_temp.p(9))) || ' ' || pg_temp.held(3), 'ok nobody', 'and no more when the Business Head takes it back');
rollback to a;
select is(pg_temp.act(9, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind) values (%L, %L, private.today() + 5, private.today() + 12, ''casual'')', pg_temp.i(92), pg_temp.p(9))) || ' ' ||
          pg_temp.act(11, format('update public.leave_requests set from_date = private.today() + 1 where id = %L', pg_temp.i(92))) || ' ' ||
          pg_temp.act(15, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(92))), 'ok ok ok', 'the Team Lead asks for next week, 11 lets it begin tomorrow, 15 approves');
select is(pg_temp.held(2) || ', ' || pg_temp.held(5), '11 15, nobody', 'the days they had asked for are nobody''s act in HR');
rollback to a;
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i(81), pg_temp.p(9), pg_temp.p(7), private.today(), private.today() + 3, '{approvals}');
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by) values (pg_temp.i(93), pg_temp.p(9), private.today(), private.today() + 3, 'casual', 'pending', pg_temp.p(9));
select is(pg_temp.act(11, format('select public.end_delegation(%L)', pg_temp.i(81))) || pg_temp.act(11, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(93))) || ' ' || pg_temp.hr(), 'ok 15',
  '11 ends the cover first and then approves the leave the Team Lead asked for: not 11');
rollback to a;

-- One after the other.
select is(pg_temp.status(2, 9, 'on_leave') || ' ' || pg_temp.moved(11, 'ai', 4) || ' ' || pg_temp.status(2, 9, 'active') || ' ' || pg_temp.hr(), 'ok ok ok 15', 'the Team Lead is away, 11 takes the team off meanwhile: not 11 when the Team Lead is back');
rollback to a;
select is(pg_temp.status(15, 9, 'on_leave') || ' ' || pg_temp.moved(11, 'ai', 4) || ' ' || pg_temp.hr(), 'ok ok nobody in HR', 'two in HR, each a part of it: neither');
rollback to a;
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.status(2, 9, 'active') || ' ' || pg_temp.status(2, 9, 'on_leave') || ' ' || pg_temp.hr(), 'ok ok ok 11 15', 'filled in between, then emptied by the Business Head: both');
rollback to a;
-- One statement for many people.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select md5('t448' || g)::uuid, 't448m' || g || '@kigantoglobal.test', 'Many ' || g, 'employee', p.unit_id, p.department_id, pg_temp.p(9), 'active', current_date - 10 from generate_series(1, 40) g, public.people p where p.id = pg_temp.p(9);
select is(pg_temp.act(11, format('update public.people set department_id = null, manager_id = %L where full_name like ''Many %%''', pg_temp.p(4))), 'ok', '11 moves 40 people away from their Team Lead at once');
select is((select count(distinct person_id)::int from private.place_emptied where by_person = pg_temp.p(11) and days @> private.today()), 40, 'each of them is kept');
rollback to a;

-- ================================================================ 1c. An act that changes nothing on its own day (L-5)
-- Who in HR would be held back for that person, so many days from today.
create function pg_temp.kept(n int, variadic d int[]) returns text language sql as $$
  select string_agg((select coalesce(string_agg(distinct right(e.by_person::text, 2), ' '), 'nobody') from private.place_emptied e where e.person_id = pg_temp.p(n) and e.days @> private.today() + x), ', ' order by o)
  from unnest(d) with ordinality u(x, o);
$$;
-- A new Employee 18 in the team of 9, added by that person.
create function pg_temp.joins(who int) returns text language sql as $$
  select pg_temp.act(who, format('insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, employment_type, joined_on)
    select %L, ''t448-18@kigantoglobal.test'', ''Neha C.'', ''employee'', d.unit_id, d.id, %L, ''active'', ''full_time'', private.today() from public.departments d where d.code = ''social_media''', pg_temp.p(18), pg_temp.p(9)));
$$;
savepoint a;  -- with the two functions above
do $$ begin perform pg_temp.own_leave(); end $$;
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.hr() || ' | ' || pg_temp.kept(10, 0, 2, 3), 'ok 11 15 | nobody, nobody, 11', 'L-5 case 1: the Team Lead is on leave of their own, 11 sets them on leave as well: that counts only after the leave');
savepoint c;
select is(pg_temp.act(11, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(90))) || ' ' || pg_temp.hr(), 'ok 15', 'case 1: 11 cancels the leave: only the act of 11 is left, so not 11');
select is(pg_temp.status(2, 9, 'active') || ' ' || pg_temp.kept(10, 0, 3), 'ok nobody, nobody', 'case 1: the Team Lead is back: nothing is kept');
rollback to c;
update public.leave_requests set to_date = from_date where id = pg_temp.i(90);
select is(pg_temp.kept(10, 0, 1), 'nobody, 11', 'case 1: a shorter leave: from the day after it');
rollback to c;
select is(pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0, 2, 3), 'ok nobody, nobody, 11', 'somebody new in that team: as the others');
rollback to a;

select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0, 100), 'ok ok 11, 11', 'L-5 case 2: 11 sets the Team Lead on leave, then adds a new Employee to the team');
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values (pg_temp.i(5), pg_temp.p(18), 'brand', 'b0000000-0000-4000-8000-000000000004', 'T448');
select is(pg_temp.decides(5) || ' ' || (pg_temp.view(11, 5, 'why_not') ~ '^You made the change that leaves Neha C\. without a Team Lead today'), '1 2 9 15 true', 'case 2: 15 decides for them, not 11, who reads why');
select is(pg_temp.status(11, 9, 'active') || ' ' || pg_temp.kept(18, 0), 'ok nobody', 'case 2: nothing is left when the Team Lead is back');
rollback to a;

update public.people set department_id = (select id from public.departments where code = 'seo'), manager_id = pg_temp.p(16) where id = pg_temp.p(10);
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.moved(2, 'social_media', 9) || ' ' || pg_temp.hr(), 'ok ok 15', 'L-5 case 3: 11 sets a Team Lead on leave, the Business Head moves somebody into that team: not 11');
rollback to a;
update public.people set department_id = (select id from public.departments where code = 'seo'), manager_id = pg_temp.p(16) where id = pg_temp.p(10);
select is(pg_temp.status(2, 9, 'on_leave') || ' ' || pg_temp.moved(2, 'social_media', 9) || ' ' || pg_temp.hr(), 'ok ok 11 15', 'the same when the Business Head had set them on leave: both');
rollback to a;
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.act(2, format('update public.departments set lead_person_id = %L where code = ''seo''', pg_temp.p(9))) || ' ' ||
          pg_temp.act(2, format('update public.people set department_id = (select id from public.departments where code = ''seo''), manager_id = %L where id = %L', pg_temp.p(4), pg_temp.p(17))) || ' ' || pg_temp.kept(17, 0), 'ok ok ok 11',
  'case 3: also in another department that the Team Lead leads by now');
rollback to a;

select is(pg_temp.status(2, 9, 'on_leave') || ' ' || pg_temp.status(11, 16, 'on_leave') || ' ' || pg_temp.moved(11, 'seo', 16) || ' ' || pg_temp.hr(), 'ok ok ok 15', 'L-5 case 4: two Team Leads are away, one of them by 11, who moves the Employee to that one');
select is(pg_temp.status(2, 9, 'active') || ' ' || pg_temp.hr(), 'ok 15', 'case 4: the first is back: still not 11');
rollback to a;
select is(pg_temp.status(2, 9, 'on_leave') || ' ' || pg_temp.status(2, 16, 'on_leave') || ' ' || pg_temp.moved(11, 'seo', 16) || ' ' || pg_temp.status(2, 9, 'active') || ' ' || pg_temp.hr(), 'ok ok ok ok 11 15',
  'when somebody else had set both on leave, the move took nothing away: 11 decides');
rollback to a;

-- Leave that is the idea of somebody in HR is the same act as the status.
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by) values (pg_temp.i(91), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(11), pg_temp.p(11));
select is(pg_temp.joins(2) || ' ' || pg_temp.kept(18, 0, 2, 3), 'ok 11, 11, nobody', '11 filed and approved the leave: also for somebody new');
rollback to a;
select is(pg_temp.act(9, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind) values (%L, %L, private.today() + 1, private.today() + 3, ''casual'')', pg_temp.i(92), pg_temp.p(9))) || ' ' ||
          pg_temp.act(11, format('update public.leave_requests set from_date = private.today(), to_date = private.today() + 5 where id = %L', pg_temp.i(92))) || ' ' ||
          pg_temp.act(11, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(92))) || ' ' || pg_temp.joins(2) || ' ' || pg_temp.kept(18, 0, 1, 3, 4, 6), 'ok ok ok ok 11, nobody, nobody, 11, nobody',
  'the Team Lead asked for three days and 11 made them six: only the added days');
rollback to a;
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by) values (pg_temp.i(91), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(11), pg_temp.p(11));
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.joins(2) || ' ' || pg_temp.kept(18, 0, 3), 'ok ok 11, 11', 'the status and the leave, both by 11: 11');
rollback to a;
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_by, decided_by) values (pg_temp.i(91), pg_temp.p(9), private.today(), private.today() + 2, 'casual', 'approved', pg_temp.p(11), pg_temp.p(11));
select is(pg_temp.status(15, 9, 'on_leave') || ' ' || pg_temp.joins(2) || ' ' || pg_temp.kept(18, 0, 3), 'ok ok nobody, 15', 'the leave by 11, the status by 15: for somebody new neither alone keeps them away');
select is(pg_temp.status(15, 9, 'active') || ' ' || pg_temp.kept(18, 0, 3), 'ok 11, nobody', '15 takes theirs back: 11');
rollback to a;

-- HR is not held back more often than that.
select is(pg_temp.status(11, 9, 'on_leave') || ' ' || pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0), 'ok ok 11', '11 sets the Team Lead on leave and adds an Employee');
do $$ begin perform pg_temp.own_leave(); end $$;
select is(pg_temp.kept(18, 0, 2, 3), 'nobody, nobody, 11', 'then the Team Lead asks for leave and the Business Head approves it: on those days there is another reason');
rollback to a;
do $$ begin perform pg_temp.own_leave(); end $$;
select is(pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0, 2), 'ok nobody, nobody', 'the Team Lead is on leave they asked for, 11 adds an Employee: 11 decides');
rollback to a;
select is(pg_temp.act(11, format('update public.people set employment_status = ''exited'', exit_on = private.today() - 1 where id = %L', pg_temp.p(9))) || ' ' || pg_temp.kept(10, 0), 'ok 11', 'the Team Lead has left, 11 wrote it down: kept for the team, as before');
select is(pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0), 'ok nobody', 'and not for somebody who comes after that: nobody leads the department');
rollback to a;
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
select is(pg_temp.joins(11) || ' ' || pg_temp.kept(18, 0), 'ok nobody', 'a status nobody signed in has set holds nobody back');
rollback to a;
select is(pg_temp.joins(11) || ' ' || (select count(*) from private.place_emptied), 'ok 0', 'nor does a new Employee under a Team Lead who is here');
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
select is_empty($$ select r from unnest('{anon,authenticated,service_role}'::text[]) r where has_table_privilege(r, 'private.place_emptied', 'select') or has_table_privilege(r, 'private.place_emptied', 'insert')
  or has_function_privilege(r, 'access.hr_people()', 'execute') $$, 'nobody signed in reads who did what');
select * from finish();
rollback;
