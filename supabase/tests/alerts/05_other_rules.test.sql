-- P1-T13: blocker_unowned, handoff_not_accepted, remark_overdue, decision_overdue,
-- access_request_pending, capacity_overload: raise, dedupe, escalate, clear (docs/03 §5; spec A).
-- T0 = Wed 3 Mar 2027 06:00 UTC (11:30 IST), a working day. People as in 02_task_rules; 04 is the
-- Operations Head, outside the social media line (09 -> 03 -> 02 -> 01).
begin;
select plan(47);
-- The 14 seeded people get a login (auth_user_id = id), so notify() can tell them and run_as can act.
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh (agency head), 04 oh, 05 hos, 06 exec, 07 ops, 08 am,
-- 09 tl (social media lead, reports to dmh), 10 emp (reports to tl), 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
-- One statement as that person, kept: 'ok', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One statement as that person, always undone: the row count, or the SQLSTATE.
create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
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
  return res;
end $$;
-- One value read as that person.
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The live (open, acknowledged or snoozed) alert of a key, and every alert of a key.
create function pg_temp.live(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = k and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.episodes(k text) returns int language sql stable as $$
  select count(*)::int from public.alerts where dedupe_key = k;
$$;
-- Who was told about the alerts of a key: "<person nn> <kind> <reason> <priority>" in order.
create function pg_temp.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.reason || ' ' || n.priority,
                             ', ' order by n.kind, right(n.recipient_id::text, 2)), '')
  from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = k;
$$;
-- The engine, for one rule, at a time.
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, r);
$$;

-- Quieter runs: the seeded tasks are closed, so only this file's records raise task alerts.
update public.tasks set status = 'closed' where key like 'KG-10__';

create function pg_temp.key(r text, id text) returns text language sql immutable as $$ select r || ':' || id $$;

insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                          created_at, updated_at)
values ('d9000000-0000-4000-8000-000000000101', 'KG-9101', 'A task', pg_temp.dept('social_media'), pg_temp.p(9),
        pg_temp.p(10), pg_temp.p(9), 'in_progress', '2027-04-01 05:00+00', 's', '2027-02-01 06:00+00', '2027-02-01 06:00+00');

-- ---------------------------------------------------------------- blocker_unowned
insert into public.blockers (id, task_id, raised_by, owner_id, impact, next_action, review_on, status, created_at) values
  ('b9000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000101', pg_temp.p(10), null, 'Late', null, null, 'open', '2027-03-02 05:00+00'),
  ('b9000000-0000-4000-8000-000000000002', 'd9000000-0000-4000-8000-000000000101', pg_temp.p(10), pg_temp.p(9), 'Late', 'Call', '2027-03-05', 'open', '2027-03-02 05:00+00'),
  ('b9000000-0000-4000-8000-000000000003', 'd9000000-0000-4000-8000-000000000101', pg_temp.p(10), null, 'Late', null, null, 'open', '2027-03-03 05:00+00');
select pg_temp.run('blocker_unowned', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || link_path || ' ' || title
           from pg_temp.live('blocker_unowned:b9000000-0000-4000-8000-000000000001')),
          'open 09 blocker /tasks/KG-9101 Blocker incomplete on KG-9101',
          'blocker_unowned: incomplete for 24 hours, an alert for the Team Lead of the task''s department');
select is((select detail from pg_temp.live('blocker_unowned:b9000000-0000-4000-8000-000000000001')),
          'Missing: owner, next action, review date. Raised by Jai T. on 02 Mar 10:30.', 'blocker_unowned: what is missing');
select is((select count(*)::int from public.alerts where dedupe_key in ('blocker_unowned:b9000000-0000-4000-8000-000000000002',
           'blocker_unowned:b9000000-0000-4000-8000-000000000003')), 0,
          'blocker_unowned: not for a complete blocker or one raised an hour ago');
select pg_temp.run('blocker_unowned', '2027-03-03 07:05+00');
select is(pg_temp.episodes('blocker_unowned:b9000000-0000-4000-8000-000000000001'), 1, 'blocker_unowned: dedupe');
-- The Operations Head is outside the social media line: before the escalation reaches them they do not
-- see the alert.
select is(pg_temp.val(pg_temp.p(4), $q$select count(*)::text from public.alerts where dedupe_key = 'blocker_unowned:b9000000-0000-4000-8000-000000000001'$q$),
          '0', 'blocker_unowned: the Operations Head does not see the alert before it reaches them');
-- One working day: level 2, the Operations Head. The step reaches them (round 2, decision 3): they now
-- see the alert, notify() tells them, and the event says so.
select pg_temp.run('blocker_unowned', '2027-03-04 06:05+00');
select is((select escalation_level from pg_temp.live('blocker_unowned:b9000000-0000-4000-8000-000000000001')), 2,
          'blocker_unowned: level 2 after a working day');
select is((select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.dedupe_key = 'blocker_unowned:b9000000-0000-4000-8000-000000000001' and e.kind = 'escalated'),
          'Level 2, owner Isha T., for: Dev T.; told 1 of 1',
          'blocker_unowned: the escalation reaches the Operations Head, and the history says so');
select is(pg_temp.told('blocker_unowned:b9000000-0000-4000-8000-000000000001'),
          '04 alert_escalated escalated high, 09 alert_raised owner normal',
          'blocker_unowned: the Operations Head is told of the escalation');
select is(pg_temp.val(pg_temp.p(4), $q$select count(*)::text || ' ' || (select count(*) from public.alert_events e where e.alert_id = a.id)
                                       from public.alerts a where a.dedupe_key = 'blocker_unowned:b9000000-0000-4000-8000-000000000001' group by a.id$q$),
          '1 2', 'blocker_unowned: once reached, the Operations Head sees the alert and its history');
select is(pg_temp.act(pg_temp.p(4), format('select * from public.alert_act(%L, ''acknowledge'', ''Looking'')',
                                           (pg_temp.live('blocker_unowned:b9000000-0000-4000-8000-000000000001')).id)),
          '42501: You cannot act on this alert', 'blocker_unowned: seeing it is all: acting stays with the owner''s line');
update public.blockers set owner_id = pg_temp.p(9), next_action = 'Call the client', review_on = '2027-03-05'
where id = 'b9000000-0000-4000-8000-000000000001';
select pg_temp.run('blocker_unowned', '2027-03-04 07:05+00');
select is((select state::text from public.alerts where dedupe_key = 'blocker_unowned:b9000000-0000-4000-8000-000000000001'),
          'auto_resolved', 'blocker_unowned: complete now, cleared');
select is((select count(*)::int from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'blocker_unowned:b9000000-0000-4000-8000-000000000001' and n.kind = 'alert_auto_resolved'), 0,
          'blocker_unowned: a medium alert clears quietly (docs/03 §5: the owner is told only for high or critical)');

-- ---------------------------------------------------------------- handoff_not_accepted
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, created_at) values
  ('e9000000-0000-4000-8000-000000000001', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-10', 'requested', '2027-03-01 06:00+00'),
  ('e9000000-0000-4000-8000-000000000002', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-10', 'requested', '2027-03-03 05:00+00'),
  ('e9000000-0000-4000-8000-000000000003', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-02', 'requested', '2027-03-03 05:00+00'),
  ('e9000000-0000-4000-8000-000000000004', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-02', 'accepted', '2027-03-01 06:00+00');
select pg_temp.run('handoff_not_accepted', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || title
           from pg_temp.live('handoff_not_accepted:e9000000-0000-4000-8000-000000000001')),
          'open 09 handoff Handoff not accepted: Sales to Social media',
          'handoff_not_accepted: a working day unaccepted, an alert for the receiving Team Lead');
select is((select string_agg(right(dedupe_key, 1), ',' order by dedupe_key) from public.alerts where rule_code = 'handoff_not_accepted'),
          '1,3', 'handoff_not_accepted: also past its due date; not one asked an hour ago, not an accepted one');
select pg_temp.run('handoff_not_accepted', '2027-03-03 07:05+00');
select is(pg_temp.episodes('handoff_not_accepted:e9000000-0000-4000-8000-000000000001'), 1, 'handoff_not_accepted: dedupe');
select pg_temp.run('handoff_not_accepted', '2027-03-04 06:05+00');
select is((select escalation_level from pg_temp.live('handoff_not_accepted:e9000000-0000-4000-8000-000000000001')), 2,
          'handoff_not_accepted: level 2 after a working day');
select is((select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.dedupe_key = 'handoff_not_accepted:e9000000-0000-4000-8000-000000000001' and e.kind = 'escalated'),
          'Level 2, owner Isha T., for: Dev T.; told 1 of 1',
          'handoff_not_accepted: the escalation reaches the Operations Head, and the history says so');
update public.handoffs set status = 'accepted', accepted_by = pg_temp.p(9), accepted_at = '2027-03-04 07:00+00'
where id = 'e9000000-0000-4000-8000-000000000001';
select pg_temp.run('handoff_not_accepted', '2027-03-04 07:05+00');
select is((select state::text from public.alerts where dedupe_key = 'handoff_not_accepted:e9000000-0000-4000-8000-000000000001'),
          'auto_resolved', 'handoff_not_accepted: accepted, cleared');

-- ---------------------------------------------------------------- remark_overdue
insert into public.threads (id, record_type, record_id, page_key, type, assignee_id, due_at, status) values
  ('09900000-0000-4000-8000-000000000001', 'task', 'd9000000-0000-4000-8000-000000000101', 'tasks', 'instruction', pg_temp.p(10), '2027-03-03 05:00+00', 'open'),
  ('09900000-0000-4000-8000-000000000002', 'task', 'd9000000-0000-4000-8000-000000000101', 'tasks', 'escalation', pg_temp.p(10), '2027-03-03 05:00+00', 'reopened'),
  ('09900000-0000-4000-8000-000000000003', 'task', 'd9000000-0000-4000-8000-000000000101', 'tasks', 'instruction', pg_temp.p(10), '2027-03-03 07:00+00', 'open'),
  ('09900000-0000-4000-8000-000000000004', 'task', 'd9000000-0000-4000-8000-000000000101', 'tasks', 'question', pg_temp.p(10), '2027-03-03 05:00+00', 'open');
-- A new remark starts open (threads fill trigger); thread 2 was reopened, thread 4 answered.
update public.threads set status = 'reopened' where id = '09900000-0000-4000-8000-000000000002';
update public.threads set status = 'answered' where id = '09900000-0000-4000-8000-000000000004';
select pg_temp.run('remark_overdue', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || severity::text || ' ' || record_type || ' ' || link_path || ' '
                  || split_part(link_query, '&', 1) from pg_temp.live('remark_overdue:09900000-0000-4000-8000-000000000001')),
          'open 10 medium thread /inbox thread=09900000-0000-4000-8000-000000000001',
          'remark_overdue: past due, an alert for the remark''s owner that opens the remark (round 3: the generic /inbox link, no record slug)');
select is((select severity::text from pg_temp.live('remark_overdue:09900000-0000-4000-8000-000000000002')), 'high',
          'remark_overdue: an escalation (reopened) is high');
select is((select count(*)::int from public.alerts where dedupe_key in ('remark_overdue:09900000-0000-4000-8000-000000000003',
           'remark_overdue:09900000-0000-4000-8000-000000000004')), 0, 'remark_overdue: not before due, not once answered');
select pg_temp.run('remark_overdue', '2027-03-03 06:15+00');
select is(pg_temp.episodes('remark_overdue:09900000-0000-4000-8000-000000000001'), 1, 'remark_overdue: dedupe');
select pg_temp.run('remark_overdue', '2027-03-04 06:01+00');
select is((select escalation_level || ' ' || right(owner_id::text, 2) from pg_temp.live('remark_overdue:09900000-0000-4000-8000-000000000001')),
          '1 10', 'remark_overdue: manager_after_hours on, level 1, the owner stays');
select ok(pg_temp.told('remark_overdue:09900000-0000-4000-8000-000000000001') like '09 alert_escalated escalated high%',
          'remark_overdue: the manager is told');
update public.threads set status = 'answered' where id = '09900000-0000-4000-8000-000000000001';
select pg_temp.run('remark_overdue', '2027-03-04 06:16+00');
select is((select state::text from public.alerts where dedupe_key = 'remark_overdue:09900000-0000-4000-8000-000000000001'),
          'auto_resolved', 'remark_overdue: answered, cleared');

-- ---------------------------------------------------------------- decision_overdue
insert into public.decisions (id, title, decider_id, required_by, status) values
  ('de900000-0000-4000-8000-000000000001', 'A decision', pg_temp.p(2), '2027-03-02', 'open'),
  ('de900000-0000-4000-8000-000000000002', 'A decision', pg_temp.p(4), '2027-03-02', 'open'),
  ('de900000-0000-4000-8000-000000000003', 'A decision', pg_temp.p(2), '2027-03-03', 'open');
select pg_temp.run('decision_overdue', '2027-03-03 03:30+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || severity::text || ' ' || link_path
           from pg_temp.live('decision_overdue:de900000-0000-4000-8000-000000000001')),
          'open 02 high /decisions/de900000-0000-4000-8000-000000000001', 'decision_overdue: past required_by, an alert for the decider');
select is((select string_agg(right(dedupe_key, 1), ',' order by dedupe_key) from public.alerts where rule_code = 'decision_overdue'),
          '1,2', 'decision_overdue: not for a decision due today');
select pg_temp.run('decision_overdue', '2027-03-03 04:30+00');
select is(pg_temp.episodes('decision_overdue:de900000-0000-4000-8000-000000000001'), 1, 'decision_overdue: dedupe');
select pg_temp.run('decision_overdue', '2027-03-04 03:31+00');
select is((select escalation_level from pg_temp.live('decision_overdue:de900000-0000-4000-8000-000000000001')), 3,
          'decision_overdue: the Business Head decides, a day on, the Founder (level 3)');
select is(pg_temp.told('decision_overdue:de900000-0000-4000-8000-000000000001'),
          '01 alert_escalated escalated high, 02 alert_raised owner high', 'decision_overdue: the Founder is told');
select is((select escalation_level from pg_temp.live('decision_overdue:de900000-0000-4000-8000-000000000002')), 0,
          'decision_overdue: another decider does not go to the Founder (owner_role)');
update public.decisions set status = 'decided', decision = 'Yes', decided_at = '2027-03-04 04:00+00'
where id = 'de900000-0000-4000-8000-000000000001';
select pg_temp.run('decision_overdue', '2027-03-04 04:30+00');
select is((select state::text from public.alerts where dedupe_key = 'decision_overdue:de900000-0000-4000-8000-000000000001'),
          'auto_resolved', 'decision_overdue: decided, cleared');

-- ---------------------------------------------------------------- access_request_pending
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status, created_at) values
  ('ac900000-0000-4000-8000-000000000001', pg_temp.p(10), 'department', pg_temp.dept('seo'), 'Need it', 'pending', '2027-03-02 05:00+00'),
  ('ac900000-0000-4000-8000-000000000002', pg_temp.p(9), 'department', pg_temp.dept('seo'), 'Need it', 'pending', '2027-03-02 05:00+00'),
  ('ac900000-0000-4000-8000-000000000003', pg_temp.p(10), 'department', pg_temp.dept('performance_ads'), 'Need it', 'pending', '2027-03-03 05:00+00');
select pg_temp.run('access_request_pending', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || detail
           from pg_temp.live('access_request_pending:ac900000-0000-4000-8000-000000000001')),
          'open 09 access_request Jai T. asked for access to a department on 02 Mar 10:30.',
          'access_request_pending: 24 hours pending, an alert for the requester''s Team Lead');
select is((select right(owner_id::text, 2) from pg_temp.live('access_request_pending:ac900000-0000-4000-8000-000000000002')), '03',
          'access_request_pending: a Team Lead''s request goes to their manager');
select ok((pg_temp.live('access_request_pending:ac900000-0000-4000-8000-000000000003')).id is null,
          'access_request_pending: not before 24 hours');
select pg_temp.run('access_request_pending', '2027-03-03 07:05+00');
select is(pg_temp.episodes('access_request_pending:ac900000-0000-4000-8000-000000000001'), 1, 'access_request_pending: dedupe');
select pg_temp.run('access_request_pending', '2027-03-04 06:05+00');
select is((select escalation_level from pg_temp.live('access_request_pending:ac900000-0000-4000-8000-000000000001')), 3,
          'access_request_pending: 24 hours on, the Business Head (level 3)');
select ok(pg_temp.told('access_request_pending:ac900000-0000-4000-8000-000000000001') like '02 alert_escalated escalated high, %',
          'access_request_pending: the Business Head is told');
update public.access_requests set status = 'approved', decider_id = pg_temp.p(9), decided_at = '2027-03-04 07:00+00'
where id = 'ac900000-0000-4000-8000-000000000001';
select pg_temp.run('access_request_pending', '2027-03-04 07:05+00');
select is((select state::text from public.alerts where dedupe_key = 'access_request_pending:ac900000-0000-4000-8000-000000000001'),
          'auto_resolved', 'access_request_pending: decided, cleared');

-- ---------------------------------------------------------------- capacity_overload
-- Jai: capacity 20, 32 points for two weeks (over 24); Lokesh: 32 points only since 3 days ago.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at)
select ('d9000000-0000-4000-8000-0000000002' || lpad(g::text, 2, '0'))::uuid, 'KG-92' || lpad(g::text, 2, '0'), 'Big task',
       pg_temp.dept(case when g <= 4 then 'social_media' else 'talent' end), pg_temp.p(9),
       pg_temp.p(case when g <= 4 then 10 else 12 end), 'in_progress', '2027-04-01 05:00+00', 'xl',
       case when g <= 4 then '2027-02-10 06:00+00' else '2027-02-28 06:00+00' end::timestamptz,
       case when g <= 4 then '2027-02-10 06:00+00' else '2027-02-28 06:00+00' end::timestamptz
from generate_series(1, 8) g;
select pg_temp.run('capacity_overload', '2027-03-03 03:30+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || right(record_id::text, 2) || ' ' || link_path
           from pg_temp.live('capacity_overload:' || pg_temp.p(10))),
          'open 09 person 10 /people/a0000000-0000-4000-8000-000000000010',
          'capacity_overload: over 120% for two weeks, an alert for the Team Lead');
select is((select detail from pg_temp.live('capacity_overload:' || pg_temp.p(10))),
          'Open work has been above 120% of the weekly capacity for 2 weeks.', 'capacity_overload: the text has no numbers of the person');
select ok((pg_temp.live('capacity_overload:' || pg_temp.p(12))).id is null, 'capacity_overload: over only this week, nothing');
select pg_temp.run('capacity_overload', '2027-03-04 03:30+00');
select is(pg_temp.episodes('capacity_overload:' || pg_temp.p(10)), 1, 'capacity_overload: dedupe');
select pg_temp.run('capacity_overload', '2027-03-10 03:31+00');
select is((select escalation_level || ' ' || right(owner_id::text, 2) from pg_temp.live('capacity_overload:' || pg_temp.p(10))), '2 09',
          'capacity_overload: a week on, level 2 (the Operations Head), the owner stays');
select is((select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.dedupe_key = 'capacity_overload:' || pg_temp.p(10) and e.kind = 'escalated'),
          'Level 2, owner Isha T., for: Dev T.; told 1 of 1',
          'capacity_overload: the escalation reaches the Operations Head (told generically on a person record, round 3b), and the history says so');
update public.tasks set status = 'cancelled', cancelled_reason = 'Too much' where key in ('KG-9201', 'KG-9202');
select pg_temp.run('capacity_overload', '2027-03-11 03:30+00');
select is((select state::text from public.alerts where dedupe_key = 'capacity_overload:' || pg_temp.p(10)),
          'auto_resolved', 'capacity_overload: back under the limit, cleared');
select is(pg_temp.told('capacity_overload:' || pg_temp.p(10)), '04 alert_escalated escalated high, 09 alert_raised owner low',
          'capacity_overload: the Team Lead was told of the alert, the Operations Head of the escalation; a low alert clears quietly');

select * from finish();
rollback;
