-- P5 cover (QUESTIONS.md Q-19, user decision of 27 December 2026; docs/02 F17 and F21): while a Team Lead is away and
-- nobody stands in, the Business Head or HR decides the team's leave and access requests, and nobody above the Team Lead.
-- For the 14 seeded users and three more: 15 a second HR person, 16 the Team Lead of SEO, 17 an Employee of a department
-- without a Team Lead, whose manager is the Operations Head. Fictional rows in a rolled-back transaction.
begin;
select plan(75);
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('44700000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
update public.people set auth_user_id = id where id between pg_temp.p(1) and pg_temp.p(14);
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, employment_type, joined_on, auth_user_id)
select pg_temp.p(x.n), 't447-' || x.n || '@kigantoglobal.test', x.name, x.name, x.role::public.app_role, d.unit_id, d.id, pg_temp.p(x.m), 'active', 'full_time', private.today() - 300, pg_temp.p(x.n)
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
  select pg_temp.act(person, format('insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values (%L, %L, ''brand'', ''b0000000-0000-4000-8000-000000000004'', ''T447'')', pg_temp.i(n), pg_temp.p(person)));
$$;
create function pg_temp.leave(n int, person int, away int default 40) returns text language sql as $$
  select pg_temp.act(person, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values (%L, %L, %L, %L, ''casual'', ''T447'')',
                                    pg_temp.i(n), pg_temp.p(person), private.today() + away, private.today() + away + 6));
$$;
create function pg_temp.view(n int, r int, col text) returns text language sql as $$
  select pg_temp.act(n, format('select %s::text from public.access_requests_overview() where id = %L', col, pg_temp.i(r)));
$$;

-- ================================================================ 1. The Team Lead is here: as before
select is(pg_temp.ask(1, 10), 'ok', 'here: the Employee asks for a brand');
select is(pg_temp.told(pg_temp.i(1), 'access_requested'), '9', 'here: the Team Lead is asked');
select is(pg_temp.reads(1), '1 2 3 9 10 14', 'here: who reads it; not HR');
select is(pg_temp.decides(1), '1 2 3 9', 'here: who decides it; not HR');
select is(pg_temp.leave(2, 10), 'ok', 'here: and for leave');
select is(pg_temp.told(pg_temp.i(2), 'decision_needed'), '9', 'here: the Team Lead is asked');
select is(pg_temp.approves(2), '1 2 3 9 11 15', 'here: who decides leave; HR too, as before');
select is(pg_temp.act(10, format('select decides from public.leave_facts(array[%L]::uuid[])', pg_temp.i(2))), 'Isha T.', 'here: the Employee reads who decides');
select is(pg_temp.view(10, 1, 'approver_name'), 'Isha T.', 'here: on the access request too');
select is(access.ask_waiting(), 0, 'here: nobody is left to be asked');

-- ================================================================ 2. On approved leave, nobody chosen
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status) values (pg_temp.i(90), pg_temp.p(9), private.today() + 1, private.today() + 3, 'casual', 'approved');
select is(pg_temp.decides(1), '1 2 3 9', 'leave from tomorrow does not count today');
update public.leave_requests set status = 'pending', from_date = private.today() where id = pg_temp.i(90);
select is(pg_temp.decides(1), '1 2 3 9', 'nor leave that is not approved');
update public.leave_requests set status = 'approved' where id = pg_temp.i(90);
select is(pg_temp.reads(1), '1 2 3 9 10 11 14 15', 'away: HR reads the request that waits; the Digital Marketing Head still does');
select is(pg_temp.decides(1), '1 2 9 11 15', 'away: the Business Head, HR and the Founder decide, the Team Lead''s manager does not');
select is(pg_temp.approves(2), '1 2 9 11 15', 'away: the same for leave');
select is(pg_temp.act(3, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(2))),
  '42501: leave_requests: only who decides a waiting request, or the person, takes it back', 'away: nor does the manager take it out of the way');
select is(pg_temp.act(3, format('select public.decide_access_request(%L, true)', pg_temp.i(1))), '42501: You cannot decide this request', 'away: the manager is refused in words');
select is(pg_temp.act(10, $q$ select approver_name from public.access_target('brand', 'mock-motors') $q$), 'The Business Head or HR', 'away: the no-access panel says who decides');
select is(pg_temp.view(10, 1, 'approver_name'), 'The Business Head or HR', 'away: the list too');
select is(pg_temp.act(10, format('select decides from public.leave_facts(array[%L]::uuid[])', pg_temp.i(2))), 'The Business Head or HR', 'away: and the leave request');

-- What waited is asked again, once.
select is(access.ask_waiting(), 6, 'job: the Business Head and both in HR are asked about both requests');
select is(pg_temp.told(pg_temp.i(1), 'access_requested') || ' | ' || pg_temp.told(pg_temp.i(2), 'decision_needed'), '2, 9, 11, 15 | 2, 9, 11, 15', 'job: each of them');
select is(access.ask_waiting(), 0, 'job: nobody is asked twice');
select is(pg_temp.act(10, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(2))), 'ok', 'the person still withdraws their own');
select is(pg_temp.leave(3, 10), 'ok', 'away: a new request');
select is(pg_temp.told(pg_temp.i(3), 'decision_needed'), '2, 11, 15', 'away: goes to the Business Head and HR at once, not to the Team Lead nor the manager');

-- What HR sees of it.
select is(pg_temp.view(11, 1, 'concat_ws('' | '', person_name, scope_label, reason, coalesce(scope_path, ''no link''), can_decide, routed_to_me)'),
  'Jai T. | Mock Motors | T447 | no link | t | t', 'HR reads who, which client and why, without a link');
select is(pg_temp.act(11, $q$ select count(*)::text from public.brands where id = 'b0000000-0000-4000-8000-000000000004' $q$), '0', 'HR does not see the client');
select is(pg_temp.view(14, 1, 'scope_label'), 'a brand', 'the name goes to nobody else who cannot see the client');
select is((select string_agg(n || ' ' || (pg_temp.act(n, $q$ select public.home_records('approvals', 'access_request')::text $q$) ~ 'Jai T. asks for a brand')::text, ', ' order by n) from unnest('{2,3,11,13}'::int[]) n),
  '2 true, 3 false, 11 true, 13 false', 'on Home, Waiting for my decision lists it for the Business Head and HR, not for the manager');
select is((select count(*)::int from public.notifications where kind = 'access_requested' and title ~* 'mock'), 0, 'no message names the client');

-- ================================================================ 3. The first decision counts
select is(pg_temp.act(11, format('select status from public.decide_access_request(%L, true, null, now() + interval ''91 days'')', pg_temp.i(1))), '22023: Access can be given for up to 90 days', 'HR has the same limit of 90 days');
select is(pg_temp.act(11, format('select status from public.decide_access_request(%L, true)', pg_temp.i(1))), 'approved', 'HR approves');
select is((select right(g.granted_by::text, 2) || ' ' || g.scope_type || ' ' || (g.expires_at::date - current_date) from public.access_grants g where g.request_id = pg_temp.i(1)), '11 brand 30', 'one grant, for 30 days, by HR');
select is(pg_temp.act(2, format('select public.decide_access_request(%L, false)', pg_temp.i(1))), '22023: This request was already decided', 'the Business Head is too late');
select is(pg_temp.act(15, format('select public.decide_access_request(%L, false)', pg_temp.i(1))), '22023: This request was already decided', 'and the other HR person reads the same, though the request is closed to them now');
select is(pg_temp.told(pg_temp.i(1), 'access_requested'), '2 done, 9, 11 done, 15 done', 'what the others were asked is done; the Team Lead''s own message stays open');
select is(pg_temp.act(11, $q$ select count(*)::text from public.brands where id = 'b0000000-0000-4000-8000-000000000004' $q$), '0', 'deciding opens the client to the Employee, not to HR');
select is(pg_temp.act(10, $q$ select count(*)::text from public.brands where id = 'b0000000-0000-4000-8000-000000000004' $q$), '1', 'the Employee sees it');
select is(pg_temp.act(15, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(3))), 'ok', 'HR approves the leave');
select is(pg_temp.act(2, format('update public.leave_requests set status = ''declined'' where id = %L', pg_temp.i(3))) ~ '^42501: leave_requests: a decided request', true, 'the Business Head cannot turn it round');
select is(pg_temp.told(pg_temp.i(3), 'decision_needed') || ' | ' || pg_temp.told(pg_temp.i(3), 'access_decided'), '2 done, 11 done, 15 done | 10', 'the others are done, the person is told once');

-- ================================================================ 4. HR for HR, oneself, and whoever one chose
select is(pg_temp.ask(4, 11) || ' ' || pg_temp.leave(5, 11), 'ok ok', 'HR asks');
select is(pg_temp.told(pg_temp.i(4), 'access_requested') || ' | ' || pg_temp.told(pg_temp.i(5), 'decision_needed'), '2 | 2', 'it goes up their line');
select is(pg_temp.decides(4) || ' | ' || pg_temp.approves(5), '1 2 | 1 2', 'nobody in HR decides it');
select is(pg_temp.act(15, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(5))) ~ '^42501', true, 'nor takes it out of the way');
update public.people set manager_id = pg_temp.p(9), department_id = (select id from public.departments where code = 'social_media') where id = pg_temp.p(15);
select is(pg_temp.ask(10, 15) || ' ' || pg_temp.leave(11, 15), 'ok ok', 'somebody in HR who sits in the team of the absent Team Lead asks');
select is(pg_temp.decides(10) || ' | ' || pg_temp.approves(11), '1 2 3 9 | 1 2 3 9', 'their line decides, no HR person');
update public.people set manager_id = pg_temp.p(2), department_id = (select id from public.departments where code = 'hr') where id = pg_temp.p(15);
select is(pg_temp.ask(6, 10), '22023: You already have access to this', 'no second grant for the same client');
update public.access_grants set expires_at = now() where request_id = pg_temp.i(1);
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i(80), pg_temp.p(10), pg_temp.p(15), private.today(), private.today(), '{remarks}');
select is(pg_temp.ask(6, 10), 'ok', 'the Employee, whom one HR person covers, asks again');
select is(pg_temp.told(pg_temp.i(6), 'access_requested') || ' | ' || pg_temp.decides(6), '2, 11 | 1 2 9 11', 'nobody picks who decides: that HR person neither hears of it nor decides');
update public.delegations set starts_on = private.today() - 1, ends_on = private.today() - 1 where id = pg_temp.i(80);

-- ================================================================ 5. The alert
update public.access_requests set created_at = now() - interval '30 hours' where id = pg_temp.i(6);
select lives_ok($$ select alerts.run('hourly', now(), 'access_request_pending') $$, 'the alert after a day');
select is((select right(owner_id::text, 2) || ' ' || count(*) from public.alerts where record_id = pg_temp.i(6) group by owner_id), '02 1', 'one alert, with the Business Head');
select is(pg_temp.told(pg_temp.i(6), 'alert_raised'), '2, 11, 15', 'HR hears of it too');

-- ================================================================ 6. With a stand-in
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i(81), pg_temp.p(9), pg_temp.p(7), private.today(), private.today() + 3, '{approvals}');
select is(pg_temp.decides(6), '1 2 3 7 9', 'a stand-in: decides access, as before; HR does not');
select is(pg_temp.reads(6), '1 2 3 7 9 10 14', 'a stand-in: HR no longer reads what waits');
select is(pg_temp.reads(1), '1 2 3 7 9 10 11 14', 'but the HR person keeps what they decided themself');
select is(pg_temp.leave(7, 10, 60), 'ok', 'a stand-in: a request for leave');
select is(pg_temp.told(pg_temp.i(7), 'decision_needed') || ' | ' || pg_temp.approves(7), '2, 11, 15 | 1 2 9 11 15', 'a stand-in never had the leave, so the Business Head or HR decides it');
update public.delegations set to_person_id = pg_temp.p(10) where id = pg_temp.i(81);
select is(pg_temp.decides(6), '1 2 9 11 15', 'a stand-in does not decide their own request: the Business Head or HR');
update public.delegations set covers = '{remarks}', to_person_id = pg_temp.p(7) where id = pg_temp.i(81);
select is(pg_temp.decides(6), '1 2 9 11 15', 'cover for remarks is no stand-in for approvals');

-- ================================================================ 7. The other ways to be away
update public.leave_requests set status = 'cancelled' where id = pg_temp.i(90);
select is(pg_temp.decides(6) || ' | ' || pg_temp.reads(6), '1 2 3 9 | 1 2 3 9 10 14', 'back again: as before, and closed to HR');
savepoint back;
select lives_ok($$ select alerts.run('hourly', now(), 'access_request_pending') $$, 'the alert runs again');
select is((select right(owner_id::text, 2) from public.alerts where record_id = pg_temp.i(6) and state = 'open'), '09', 'the open alert is the Team Lead''s now');
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
select lives_ok($$ select alerts.run('hourly', now(), 'access_request_pending') $$, 'and when they are away again');
select is((select string_agg(distinct (right(n.recipient_id::text, 2)::int) || 'x' || c, ', ') from (select recipient_id, count(*) c from public.notifications where record_id = pg_temp.i(6) and kind = 'alert_raised' group by 1) n), '11x2, 15x2, 2x2, 9x1', 'it goes back to the Business Head, and HR hears of it again');
-- The department's Team Lead is away, and the person reports to another Team Lead, who is here.
update public.people set manager_id = pg_temp.p(16) where id = pg_temp.p(10);
select is(pg_temp.decides(6) || ' | ' || access.deciders_text(pg_temp.p(10), 'access'), '1 2 3 9 16 | Tarun C.', 'a direct manager who is a Team Lead and here: decides, and HR does not');
rollback to back;
update public.people set employment_status = 'on_leave' where id = pg_temp.p(9);
select is(pg_temp.decides(6), '1 2 9 11 15', '"on leave" on the record');
update public.people set employment_status = 'exited' where id = pg_temp.p(9);
select is(pg_temp.decides(6) || ' | ' || pg_temp.approves(7), '1 2 11 15 | 1 2 11 15', 'the Team Lead has left');
rollback to back;
select is(pg_temp.ask(8, 17) || ' ' || pg_temp.leave(9, 17), 'ok ok', 'an Employee of a department without a Team Lead asks');
select is(pg_temp.told(pg_temp.i(8), 'access_requested') || ' | ' || pg_temp.decides(8) || ' | ' || pg_temp.approves(9), '2, 4, 11, 15 | 1 2 4 11 15 | 1 2 4 11 15', 'their direct manager, the Business Head or HR');
select is(pg_temp.view(17, 8, 'approver_name'), 'Dev T., the Business Head or HR', 'and the Employee reads that');

-- ================================================================ 8. The job
select throws_ok($$ select private.schedule_ask_approvers_job() $$, '55000', null, 'the job is refused outside staging and production');
select is((select count(*)::int from cron.job where jobname = 'kiganto-ask-approvers'), 0, 'and is not there');
select is_empty($$ select r from unnest('{anon,authenticated,service_role}'::text[]) r
  where has_function_privilege(r, 'access.ask_waiting()', 'execute') or has_function_privilege(r, 'private.hr_covers_access_of(uuid)', 'execute') $$, 'no signed-in person calls it');
select * from finish();
rollback;
