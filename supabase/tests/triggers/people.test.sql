-- P4-T06: leave, HR requests, policies, the joiner checklist and private details (docs/02 F21, docs/04 §3,
-- §5 and §6; 20261226060000_28_people), for the 14 seeded users. Fictional rows in a rolled-back
-- transaction. Who reads which row is pinned in rls/21_people; this file pins what may be written, what
-- the new functions answer to each role, and what the bell says.
begin;
select plan(109);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media, reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('40600000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as that person, kept: the first column, 'ok', or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then
      execute q into res;
    else
      execute q;
    end if;
    res := coalesce(res, 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same statement as each of the 14, always undone: rows touched or the SQLSTATE, in order.
create function pg_temp.all14(q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
  out text[] := '{}';
begin
  for u in 1..14 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(u), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q;
      get diagnostics n = row_count;
      raise exception using errcode = 'XT003', message = n::text;
    exception
      when sqlstate 'XT003' then res := sqlerrm;
      when others then res := sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    out := out || res;
  end loop;
  return array_to_string(out, ' ');
end $$;
create function pg_temp.told(r uuid) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.title || ' / ' || coalesce(n.body, '-')
                             || ' ' || n.link_path || '?' || n.link_query || case when n.done_at is null then '' else ' done' end,
                             '; ' order by n.created_at, n.title, n.recipient_id), 'nobody')
  from public.notifications n where n.record_id = r;
$$;
create function pg_temp.leave(n int, person int, f date, t date, kind text default 'casual', reason text default null) returns text language sql as $$
  select format('insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values (%L, %L, %L, %L, %L, %L)',
                pg_temp.i(n), pg_temp.p(person), f, t, kind, reason);
$$;

-- ================================================================ C. leave: what may be asked
-- 2055 has the weekdays of 2027 and stays ahead of today. 2055-01-03 is a Sunday; working days are Mon to Sat; 2055-01-26 is made a holiday here.
insert into public.holidays (day, name) values ('2055-01-26', 'T406 holiday') on conflict do nothing;
select is(pg_temp.act(10, pg_temp.leave(1, 10, '2055-01-04', '2055-01-06', 'casual', '  T406 family function  ')), 'ok', 'leave: a person asks');
select is((select status || ' ' || coalesce(decided_by::text, '-') || ' [' || reason || ']' from public.leave_requests where id = pg_temp.i(1)),
  'pending - [T406 family function]', 'leave: it waits, undecided');
select is(pg_temp.act(10, format('insert into public.leave_requests (id, person_id, from_date, to_date, kind, decided_by, decided_at) values (%L, %L, ''2055-02-01'', ''2055-02-01'', ''sick'', %L, now())', pg_temp.i(2), pg_temp.p(10), pg_temp.p(9))), 'ok', 'leave: a typed decider is not an error');
select is((select coalesce(decided_by::text, '-') || coalesce(decided_at::text, '-') from public.leave_requests where id = pg_temp.i(2)), '--', 'leave: but is not kept');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-03-05', '2055-03-04')), '22023: leave_requests: the last day is before the first day', 'leave: days in order');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-03-07', '2055-03-07')), '22023: leave_requests: there is no working day in these dates', 'leave: a Sunday needs none');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-01-26', '2055-01-26')), '22023: leave_requests: there is no working day in these dates', 'leave: a holiday needs none');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-03-01', '2056-03-01')), '22023: leave_requests: at most a year at a time', 'leave: at most a year');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-03-01', '2055-03-01', 'holiday')), '22023: leave_requests: the kind is casual, sick, earned or unpaid', 'leave: a known kind');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-03-01', '2055-03-01', 'sick', 'PAN ABCDE1234F')), '22023: Reason: this looks like a card, account, PAN or Aadhaar number; leave it out', 'leave: no identity number in the reason, and it is not repeated');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-01-06', '2055-01-08')), '22023: leave_requests: these dates overlap another request', 'leave: one shared day is an overlap');
select is(pg_temp.act(10, pg_temp.leave(3, 10, '2055-01-07', '2055-01-08')), 'ok', 'leave: the day after is not');
select is(pg_temp.act(9, pg_temp.leave(4, 9, '2055-01-04', '2055-01-06')), 'ok', 'leave: another person may be away on the same days');
select is(pg_temp.act(9, pg_temp.leave(5, 10, '2055-04-01', '2055-04-01')) ~ '^42501', true, 'leave: a manager does not ask for someone else');
-- Personal working days: a person who works Mon to Fri only.
update public.people set working_days = '{1,2,3,4,5}' where id = pg_temp.p(13);
select is(pg_temp.act(13, pg_temp.leave(6, 13, '2055-01-09', '2055-01-09')), '22023: leave_requests: there is no working day in these dates', 'leave: a Saturday off for someone who works Monday to Friday');
select is(pg_temp.act(13, pg_temp.leave(6, 13, '2055-01-08', '2055-01-11')), 'ok', 'leave: Friday to Monday');

-- ---------------------------------------------------------------- changing what was asked
select is(pg_temp.all14(format('update public.leave_requests set to_date = ''2055-01-05'' where id = %L', pg_temp.i(1))),
  '1 1 42501 0 0 0 0 0 42501 1 1 0 0 0', 'leave: only the person and HR change the days while it waits; the line does not (P2-T11)');
select is(pg_temp.act(10, format('update public.leave_requests set from_date = ''2055-01-05'', to_date = ''2055-01-07'' where id = %L', pg_temp.i(1))),
  '22023: leave_requests: these dates overlap another request', 'leave: a change is checked like a new one');
select is(pg_temp.act(10, format('update public.leave_requests set reason = ''T406 wedding'' where id = %L', pg_temp.i(1))), 'ok', 'leave: a change on its own days is no overlap');

-- ---------------------------------------------------------------- leave_facts and the decision
select is((select string_agg(u.n || ':' || pg_temp.act(u.n, format('select working_days || '' '' || can_decide from public.leave_facts(array[%L]::uuid[])', pg_temp.i(1))), ', ' order by u.n) from generate_series(1, 14) u(n)),
  '1:3 true, 2:3 true, 3:3 true, 4:ok, 5:ok, 6:ok, 7:ok, 8:ok, 9:3 true, 10:3 false, 11:3 true, 12:ok, 13:ok, 14:ok',
  'leave_facts: the readers get the working days; can_decide is what the policy allows (line below the Founder, HR), never the person (P2-T11)');
select is((select string_agg(u.n || ':' || (pg_temp.act(u.n, format('select can_decide::text from public.leave_facts(array[%L]::uuid[])', pg_temp.i(1))) = 'true')::text, ' ' order by u.n) from generate_series(1, 14) u(n)),
  (select string_agg(x.n || ':' || (x.v = '1')::text, ' ' order by x.n) from unnest(string_to_array(pg_temp.all14(format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(1))), ' ')) with ordinality x(v, n)),
  'leave_facts: can_decide is exactly who the update succeeds for, role by role');
select is(pg_temp.act(13, format('select working_days::text from public.leave_facts(array[%L]::uuid[])', pg_temp.i(6))), '2', 'leave_facts: the person''s own working days, Friday and Monday');
select is(pg_temp.act(10, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(1))) ~ '^42501', true, 'leave: nobody approves their own');
select is(pg_temp.act(9, format('update public.leave_requests set status = ''approved'', to_date = ''2055-01-20'' where id = %L', pg_temp.i(1))),
  '42501: leave_requests: only the person or HR changes a request, and only while it is waiting', 'leave: a manager does not stretch the days while approving');
select is(pg_temp.act(9, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(1))), 'ok', 'leave: the manager approves');
select is((select status || ' ' || right(decided_by::text, 2) from public.leave_requests where id = pg_temp.i(1)), 'approved 09', 'leave: who decided is recorded');
select is(pg_temp.act(10, format('update public.leave_requests set to_date = ''2055-01-05'' where id = %L', pg_temp.i(1))),
  '42501: leave_requests: only the person or HR changes a request, and only while it is waiting', 'leave: approved days do not move');
select is(pg_temp.act(11, format('update public.leave_requests set kind = ''sick'' where id = %L', pg_temp.i(1))) ~ '^42501', true, 'leave: nor by HR');

-- ---------------------------------------------------------------- the bell
select is(pg_temp.told(pg_temp.i(1)),
  '09 decision_needed Jai T. asked for leave / Mon 04 Jan to Wed 06 Jan. Approve or decline it. /people?tab=leave done; 10 access_decided Your leave was approved / Mon 04 Jan to Wed 06 Jan /people?tab=leave',
  'bell: the manager is asked and the person told, days only; the ask is done once decided');
select is(pg_temp.act(10, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(1))), 'ok', 'leave: the person cancels approved leave');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title, '; ') from public.notifications where record_id = pg_temp.i(1) and done_at is null),
  '09 Jai T. cancelled their leave', 'bell: the manager hears of it');
select is((select count(*)::int from public.notifications where record_type in ('leave_request', 'hr_request')
           and concat_ws(' ', title, body) ~* 'family|wedding|casual|sick|earned|unpaid'), 0, 'bell: never the reason or the kind of leave');
update public.people set employment_status = 'exited' where id = pg_temp.p(9);
select is(pg_temp.act(10, pg_temp.leave(7, 10, '2055-05-03', '2055-05-03')), 'ok', 'leave: asked while the manager has left');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || kind, ', ' order by recipient_id) from public.notifications where record_id = pg_temp.i(7)),
  '02 decision_needed, 11 decision_needed', 'bell: the Business Head and HR are asked instead (Q-19)');
update public.people set employment_status = 'active' where id = pg_temp.p(9);

-- ================================================================ H. who is away
update public.leave_requests set status = 'approved' where id in (pg_temp.i(3), pg_temp.i(4), pg_temp.i(6));   -- emp 7-8, tl 4-6, fin 8-11 Jan
insert into public.leave_requests (person_id, from_date, to_date, kind, reason, status) values
  (pg_temp.p(12), '2055-01-05', '2055-01-05', 'sick', 'T406 secret reason', 'approved'),
  (pg_temp.p(5), '2055-01-05', '2055-01-05', 'casual', null, 'pending');
select is((select string_agg(u.n || ':' || pg_temp.act(u.n, $q$ select coalesce(string_agg(right(person_id::text, 2), ' ' order by person_id), '-') from public.team_away('2055-01-04', '2055-01-10') $q$), ', ' order by u.n) from generate_series(1, 14) u(n)),
  '1:09 10 12 13, 2:09 10 12 13, 3:09 10 13, 4:13, 5:13, 6:-, 7:-, 8:-, 9:09 10, 10:09 10, 11:09 10 12 13, 12:12, 13:13, 14:13',
  'team_away: everyone for the Founder, the Business Head and HR; otherwise the department, the manager, the line and those under the same manager');
select is(pg_temp.act(10, $q$ select string_agg(a::text, ' ') from public.team_away('2055-01-04', '2055-01-10') a where right(person_id::text, 2) = '09' $q$),
  '(' || pg_temp.p(9) || ',"Isha T.",2055-01-04,2055-01-06)', 'team_away: the name and the days, nothing else');
select is(pg_temp.act(11, $q$ select count(*)::text from public.team_away('2055-01-01', '2055-12-31') $q$), '0', 'team_away: at most 63 days at a time');
select is(pg_temp.act(10, $q$ select count(*)::text from public.leave_requests where person_id = 'a0000000-0000-4000-8000-000000000009' $q$), '0', 'team_away opens no request: the manager''s own stays hidden');

-- ================================================================ D. HR requests
select is(pg_temp.act(10, format('insert into public.hr_requests (id, person_id, summary, due_at) values (%L, %L, ''  T406 payslip letter  '', ''2099-01-01'')', pg_temp.i(20), pg_temp.p(10))), 'ok', 'hr request: raised');
select is((select status || ' [' || summary || '] ' || (due_at = work.add_working_hours(created_at, 20))::text from public.hr_requests where id = pg_temp.i(20)),
  'open [T406 payslip letter] true', 'hr request: due 20 working hours later, whatever was typed');
select is(pg_temp.all14(format('update public.hr_requests set due_at = now() + interval ''9 days'' where id = %L', pg_temp.i(20))),
  '42501 42501 0 0 0 0 0 0 0 42501 42501 0 0 0', 'hr request: nobody moves the due time (P2-T11)');
select is(pg_temp.act(11, format('update public.hr_requests set summary = ''x'' where id = %L', pg_temp.i(20))) ~ '^42501', true, 'hr request: HR does not rewrite it');
select is(pg_temp.act(10, format('update public.hr_requests set summary = '' '' where id = %L', pg_temp.i(20))), '22023: hr_requests: the request is 1 to 1,000 characters', 'hr request: not empty');
select is(pg_temp.act(10, format('update public.hr_requests set summary = ''my aadhaar 2345 6789 0123'' where id = %L', pg_temp.i(20))),
  '22023: Request: this looks like a card, account, PAN or Aadhaar number; leave it out', 'hr request: no Aadhaar number');
select is(pg_temp.told(pg_temp.i(20)) ~ '^11 decision_needed New HR request from Jai T\. / Answer by .* /people\?tab=hr-requests$', true, 'bell: HR is told, without the text');
select is(pg_temp.act(11, format('update public.hr_requests set status = ''in_progress'' where id = %L', pg_temp.i(20))), 'ok', 'hr request: HR starts');
select is(pg_temp.act(10, format('update public.hr_requests set summary = ''changed'' where id = %L', pg_temp.i(20))) ~ '^42501', true, 'hr request: the text is fixed once started');
select is(pg_temp.act(11, format('update public.hr_requests set status = ''resolved'' where id = %L', pg_temp.i(20))), 'ok', 'hr request: resolved');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title, '; ') from public.notifications where record_id = pg_temp.i(20) and done_at is null),
  '10 Your HR request was resolved', 'bell: the person is told');
update public.settings set value = '4' where key = 'hr_request_sla_working_hours';
select is(private.hr_request_due_at('2055-01-04 09:30+05:30'), '2055-01-04 13:30+05:30'::timestamptz, 'hr request: the setting decides');
update public.settings set value = '"soon"' where key = 'hr_request_sla_working_hours';
select is(private.hr_request_due_at('2055-01-04 09:30+05:30'), '2055-01-05 19:30+05:30'::timestamptz, 'hr request: a setting that is no number falls back to 2 working days');

-- ================================================================ A. the switch (Q-09)
update public.settings set value = '{"leave": false, "hr_requests": true}' where key = 'people_requests_in_panel';
select is(pg_temp.all14('insert into public.leave_requests (person_id, from_date, to_date, kind) values (public.current_person_id(), ''2055-06-01'', ''2055-06-01'', ''casual'')'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'switch: with leave off, nobody asks here, HR and the top included');
select is(pg_temp.act(9, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.i(2))), 'ok', 'switch: what was asked before is still decided');
select is(pg_temp.act(10, format('insert into public.hr_requests (person_id, summary) values (%L, ''T406'')', pg_temp.p(10))), 'ok', 'switch: HR requests are switched on their own');
update public.settings set value = '{"hr_requests": false}' where key = 'people_requests_in_panel';
select is(pg_temp.act(10, format('insert into public.hr_requests (person_id, summary) values (%L, ''T406'')', pg_temp.p(10))), '42501: hr_requests: HR requests are raised in HRMS now', 'switch: HR requests off');
select is(private.in_panel('leave'), true, 'switch: a missing answer means on');

-- ================================================================ E. policies
select is(pg_temp.all14('select public.assign_policy(''T406 none'', ''a0000000-0000-4000-8000-000000000010'')'),
  '1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'policy: only HR assigns (P2-T11)');
select is(pg_temp.act(11, 'select public.assign_policy('' T406 conduct '', null, (select id from public.departments where code = ''social_media''))::text'), '{"already": 0, "assigned": 2}', 'policy: to a department');
select is(pg_temp.act(11, 'select public.assign_policy(''t406 CONDUCT'')::text'),
  (select format('{"already": 2, "assigned": %s}', count(*) - 2) from public.people where employment_status <> 'exited'), 'policy: then to everyone, skipping who has it');
select is(pg_temp.act(11, 'select public.assign_policy(''T406 x'', ''40600000-0000-4000-8000-000000000099'')::text'), '22023: assign_policy: nobody to assign it to', 'policy: to somebody');
select is(pg_temp.all14('update public.policy_acknowledgements set acknowledged_at = ''2020-01-01'' where policy = ''T406 conduct'' and person_id = ''a0000000-0000-4000-8000-000000000010'''),
  '42501 42501 0 0 0 0 0 0 0 1 42501 0 0 0', 'policy: only the person acknowledges (P2-T11)');
select is(pg_temp.act(10, 'update public.policy_acknowledgements set acknowledged_at = ''2020-01-01'' where policy = ''T406 conduct'''), 'ok', 'policy: acknowledged');
select is((select (acknowledged_at = now())::text from public.policy_acknowledgements where policy = 'T406 conduct' and person_id = pg_temp.p(10)), 'true', 'policy: at the database''s time');
select is(pg_temp.act(10, 'update public.policy_acknowledgements set acknowledged_at = null where policy = ''T406 conduct''') ~ '^42501', true, 'policy: and it stays');
select is(pg_temp.act(9, 'update public.policy_acknowledgements set policy = ''T406 other'' where policy = ''T406 conduct''') ~ '^42501', true, 'policy: the person does not change what they were given');

-- ================================================================ F. the joiner checklist
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id, due_on) values
  (pg_temp.i(30), pg_temp.p(10), 'T406 laptop', 'it', pg_temp.p(13), '2055-01-04'),
  (pg_temp.i(31), pg_temp.p(10), 'Joining documents received', 'hr', pg_temp.p(11), '2055-01-06');
select is(pg_temp.all14(format('update public.employee_onboarding_items set due_on = ''2055-02-01'' where id = %L', pg_temp.i(30))),
  '1 1 0 0 0 0 0 0 0 0 1 0 42501 42501', 'checklist: only HR changes an item, not its owner or the Portal Admin (P2-T11)');
select is(pg_temp.act(13, format('update public.employee_onboarding_items set done_at = ''2020-01-01'' where id = %L', pg_temp.i(30))), 'ok', 'checklist: its owner ticks it');
select is((select (done_at = now())::text from public.employee_onboarding_items where id = pg_temp.i(30)), 'true', 'checklist: at the database''s time');

-- ================================================================ G. private details
update public.people set joined_on = '2055-01-04' where id = pg_temp.p(10);
select is(pg_temp.all14('select * from public.person_private(''a0000000-0000-4000-8000-000000000010'')'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'private: only HR reads, not the Founder, the Business Head or the person');
create temp table v (n int, version text);
insert into v select 1, private.people_private_version(pg_temp.p(10));
select is((select string_agg(left(pg_temp.act(u.n, format('select public.save_person_private(%L, %L, ''{}'', true)', pg_temp.p(10), v.version)), 5), ' ' order by u.n)
           from generate_series(1, 14) u(n), v where v.n = 1 and u.n <> 11),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'private: nobody but HR saves, with the right version too');
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 98765 43210", "emergency_contact": "T406 contact 919876543210"}'', true)', pg_temp.p(10), (select version from v where n = 1))) ~ '^[0-9a-f]{32}$', true,
  'private: HR saves, phone numbers with +91 or 91 are no Aadhaar numbers');
select is((select personal_phone || ' ' || documents_complete || ' ' || documents_due_on from public.people_private where person_id = pg_temp.p(10)), '+91 98765 43210 true 2055-01-06', 'private: stored, with the due day from the joining date');
select is((select done_at is not null from public.employee_onboarding_items where id = pg_temp.i(31)), true, 'private: "documents received" ticks the checklist item too');
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 11111 11111"}'', false)', pg_temp.p(10), (select version from v where n = 1))),
  '55000: save_person_private: these details changed since you opened them', 'private: an old copy never overwrites a newer one');
select is((select personal_phone from public.people_private where person_id = pg_temp.p(10)), '+91 98765 43210', 'private: and the newer one is still there');

-- ================================================================ round 2 (review of 2026-12-26)
-- S-2: HR has started, so the request does not go back to open and its text stays.
insert into public.hr_requests (id, person_id, summary, status) values (pg_temp.i(50), pg_temp.p(10), 'T406 first text', 'in_progress');
select is(pg_temp.act(10, format('update public.hr_requests set status = ''open'' where id = %L', pg_temp.i(50))),
  '42501: hr_requests: a request HR has started does not go back to open', 'S-2: not back to open by the person');
select is(pg_temp.act(11, format('update public.hr_requests set status = ''open'' where id = %L', pg_temp.i(50))) ~ '^42501', true, 'S-2: nor by HR');
select is(pg_temp.act(10, format('update public.hr_requests set status = ''cancelled'' where id = %L', pg_temp.i(50))), 'ok', 'S-2: the person still withdraws it');

-- S-3: identity numbers with other separators; phone numbers are none.
create function pg_temp.id_check(t text) returns text language plpgsql as $$
begin
  perform private.refuse_id_number(t, 'X');
  return 'taken';
exception when sqlstate '22023' then return 'refused';
end $$;
select is((select string_agg(pg_temp.id_check(t), ' ' order by n) from unnest(array[
    '2345.6789.0123', '2345  6789  0123', 'no 2345 - 6789 - 0123 end', '234567890123', '2345 6789 0123']) with ordinality x(t, n)),
  'refused refused refused refused refused', 'S-3: an Aadhaar number with any one to three separators is refused');
select is((select string_agg(pg_temp.id_check(t), ' ' order by n) from unnest(array[
    '0091 98765 43210', '00919876543210', 'call 0091-98765-43210 now', '+91 98765 43210', '919876543210', '98765 43210 / 98765 43211', '24 Dec 2026 to 5 Jan 2027']) with ordinality x(t, n)),
  'taken taken taken taken taken taken taken', 'S-3: phone numbers and dates are not');
select is((select string_agg(pg_temp.id_check(t), ' ' order by n) from unnest(array[
    '00121234567890', '0091 1234 5678 90', '4111 1111 1111 1111']) with ordinality x(t, n)),
  'refused refused refused', 'S-3: a bank account that starts with 00 is still refused');

-- S-5: about a month back. Rows by the owner, relative to today.
insert into public.leave_requests (person_id, from_date, to_date, kind, status) values
  (pg_temp.p(9), current_date - 200, current_date - 199, 'casual', 'approved'),
  (pg_temp.p(9), current_date - 3, current_date - 2, 'casual', 'approved');
select is(pg_temp.act(10, 'select count(*)::text from public.team_away(current_date - 220, current_date - 180)'), '0', 'S-5: not half a year back');
select is(pg_temp.act(1, 'select count(*)::text from public.team_away(current_date - 220, current_date - 180)'), '0', 'S-5: for nobody');
select is(pg_temp.act(10, 'select count(*)::text from public.team_away(current_date - 7, current_date)'), '1', 'S-5: last week is there');
-- Q-9: someone who left is not named.
update public.people set employment_status = 'exited' where id = pg_temp.p(9);
select is(pg_temp.act(11, 'select count(*)::text from public.team_away(current_date - 7, current_date)'), '0', 'Q-9: someone who has left is not named, to HR either');
update public.people set employment_status = 'active' where id = pg_temp.p(9);

-- S-6: nobody ticks their own documents, through the function, the table or the checklist.
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id) values
  (pg_temp.i(60), pg_temp.p(11), 'Joining documents received', 'hr', pg_temp.p(11)), (pg_temp.i(61), pg_temp.p(11), 'T406 other', 'hr', pg_temp.p(11));
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 00000 40611"}'', true)', pg_temp.p(11), private.people_private_version(pg_temp.p(11)))),
  '42501: people_private: another HR person ticks your documents', 'S-6: HR does not tick their own documents');
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 00000 40611"}'', false)', pg_temp.p(11), private.people_private_version(pg_temp.p(11)))) ~ '^[0-9a-f]{32}$', true,
  'S-6: their other details they do save');
select is(pg_temp.act(11, format('update public.people_private set documents_complete = true where person_id = %L', pg_temp.p(11))),
  '42501: people_private: another HR person ticks your documents', 'S-6: nor through the table');
select is(pg_temp.act(11, format('update public.employee_onboarding_items set done_at = now() where id = %L', pg_temp.i(60))),
  '42501: employee_onboarding_items: another HR person ticks your documents', 'S-6: nor on the checklist');
select is(pg_temp.act(11, format('update public.employee_onboarding_items set done_at = now() where id = %L', pg_temp.i(61))), 'ok', 'S-6: any other item of their own they tick');
update public.people set role = 'hr' where id = pg_temp.p(6);
select is(pg_temp.act(6, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 00000 40611"}'', true)', pg_temp.p(11), private.people_private_version(pg_temp.p(11)))) ~ '^[0-9a-f]{32}$', true,
  'S-6: another HR person ticks them');
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{}'', false)', pg_temp.p(11), private.people_private_version(pg_temp.p(11)))) ~ '^42501', true, 'S-6: and they do not untick them either');
update public.people set role = 'sales_exec' where id = pg_temp.p(6);

-- Q-6: unticking opens the checklist item again.
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"personal_phone": "+91 98765 43210"}'', false)', pg_temp.p(10), private.people_private_version(pg_temp.p(10)))) ~ '^[0-9a-f]{32}$', true, 'Q-6: HR unticks the documents');
select is((select done_at from public.employee_onboarding_items where id = pg_temp.i(31)), null, 'Q-6: the checklist item is open again');

-- Q-9: the emergency contact is checked too; Q-7: in plain words.
select is(pg_temp.act(11, format('select public.save_person_private(%L, %L, ''{"emergency_contact": "T406 2345 6789 0123"}'', false)', pg_temp.p(10), private.people_private_version(pg_temp.p(10)))),
  '22023: Emergency contact: this looks like a card, account, PAN or Aadhaar number; leave it out', 'Q-9, Q-7: an identity number in the emergency contact, named in plain words');
select is(pg_temp.act(11, format('update public.people_private set personal_phone = ''4111 1111 1111 1111'' where person_id = %L', pg_temp.p(10))),
  '22023: Personal phone: this looks like a card, account, PAN or Aadhaar number; leave it out', 'Q-7: the phone as well');

-- Q-9: HR corrects an assignment before it is acknowledged, not after.
insert into public.policy_acknowledgements (id, person_id, policy, assigned_on, acknowledged_at) values
  (pg_temp.i(70), pg_temp.p(10), 'T406 signed', '2055-01-01', now()), (pg_temp.i(71), pg_temp.p(10), 'T406 unsigned', '2055-01-01', null);
select is(pg_temp.act(11, format('update public.policy_acknowledgements set policy = ''T406 swapped'' where id = %L', pg_temp.i(70))),
  '42501: policy_acknowledgements: only HR corrects an assignment, and only before it is acknowledged', 'Q-9: an acknowledged policy is not renamed');
select is(pg_temp.act(11, format('update public.policy_acknowledgements set assigned_on = ''2055-02-01'' where id = %L', pg_temp.i(70))) ~ '^42501', true, 'Q-9: nor re-dated');
select is(pg_temp.act(11, format('update public.policy_acknowledgements set policy = ''T406 corrected'' where id = %L', pg_temp.i(71))), 'ok', 'Q-9: before that HR corrects it');

-- Q-3: a new manager is asked, the old one's message is done.
update public.settings set value = '{"leave": true, "hr_requests": true}' where key = 'people_requests_in_panel';
select is(pg_temp.act(10, pg_temp.leave(80, 10, '2055-09-01', '2055-09-02')), 'ok', 'Q-3: asked');
update public.people set manager_id = pg_temp.p(5) where id = pg_temp.p(10);
select is(pg_temp.told(pg_temp.i(80)) ~ '^05 decision_needed .*tab=leave; 09 decision_needed .* done$|^09 decision_needed .* done; 05 decision_needed .*tab=leave$', true, 'Q-3: the new manager is asked and the old message is done');
update public.people set manager_id = null, employment_status = 'onboarding' where id = pg_temp.p(10);
select is((select string_agg(right(recipient_id::text, 2), ' ') from public.notifications where record_id = pg_temp.i(80) and done_at is null), '11', 'Q-3: with no manager HR is asked');
update public.people set manager_id = pg_temp.p(9), employment_status = 'active' where id = pg_temp.p(10);
-- Q-8: a manager who covers for the person cannot decide, so HR is asked.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on) values (pg_temp.p(10), pg_temp.p(9), current_date - 1, current_date + 1);
select is(pg_temp.act(10, pg_temp.leave(81, 10, '2055-10-04', '2055-10-05')), 'ok', 'Q-8: asked while the manager covers for them');
select is(pg_temp.told(pg_temp.i(81)) ~ '^11 decision_needed [^;]*$', true, 'Q-8: HR is asked, not the covering manager');

-- Q-5: between joining and leaving; leave that has started is HR's.
update public.people set joined_on = '2055-01-04', exit_on = '2055-07-07' where id = pg_temp.p(13);
select is((select string_agg(left(pg_temp.act(13, pg_temp.leave(90, 13, d.f::date, d.t::date)), 5), ' ' order by d.n)
           from (values (1, '1990-01-01', '1990-01-02'), (2, '2055-01-01', '2055-01-04'), (3, '2055-07-05', '2055-07-20'), (4, '2055-08-02', '2055-08-03'), (5, '2055-07-07', '2055-07-07')) d(n, f, t)),
  '22023 22023 22023 22023 ok', 'Q-5: not before joining, not after the last working day; the last day itself is fine');
update public.people set employment_status = 'exited' where id = pg_temp.p(13);
select is(pg_temp.act(11, pg_temp.leave(91, 13, '2055-03-01', '2055-03-01')),
  '22023: leave_requests: these dates are before the joining date or after the last working day', 'Q-5: HR files none for someone who has left');
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status) values
  (pg_temp.i(92), pg_temp.p(12), work.local_date(now()), work.local_date(now()) + 1, 'casual', 'approved'),
  (pg_temp.i(93), pg_temp.p(12), work.local_date(now()) + 20, work.local_date(now()) + 21, 'casual', 'approved'),
  (pg_temp.i(94), pg_temp.p(11), work.local_date(now()) - 5, work.local_date(now()) - 4, 'casual', 'approved');
select is(pg_temp.all14(format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(92))) , '1 1 0 0 0 0 0 0 0 0 1 42501 0 0', 'Q-5: leave that has started is cancelled by HR only (P2-T11)');
select is(pg_temp.act(12, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(93))), 'ok', 'Q-5: leave still ahead by the person');
select is(pg_temp.act(11, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.i(94))), '42501: leave_requests: only HR, the Business Head or the Founder cancels leave that has started, never their own', 'Q-5: HR not their own (P2-T11)');
select * from finish();
rollback;
