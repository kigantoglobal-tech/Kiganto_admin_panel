-- P1-T13: the three task rules: raise, dedupe, escalate, clear (docs/03 §5; spec A task_overdue,
-- task_blocked, task_review_waiting). Times are fixed: T0 = Wed 3 Mar 2027 06:00 UTC (11:30 IST), a
-- working day for everyone (working days Mon to Sat, no holiday that week).
-- People: 10 Jai (employee, social media, manager 09), 09 Isha (Team Lead of social media, manager 03),
-- 03 Chitra (Digital Marketing Head, agency unit head, manager 02), 02 Business Head, 01 Founder.
begin;
select plan(35);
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

insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                          submitted_at, created_at, updated_at)
values
  ('d9000000-0000-4000-8000-000000000001', 'KG-9001', 'Overdue task', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', '2027-03-03 05:00+00', 's', null, '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9000000-0000-4000-8000-000000000002', 'KG-9002', 'Blocked task', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'blocked', '2027-04-01 05:00+00', 's', null, '2027-02-20 06:00+00', '2027-03-02 06:00+00'),
  ('d9000000-0000-4000-8000-000000000003', 'KG-9003', 'Blocked two days', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'blocked', '2027-04-01 05:00+00', 's', null, '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9000000-0000-4000-8000-000000000004', 'KG-9004', 'Waiting for review', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 's', '2027-03-01 06:00+00', '2027-02-20 06:00+00', '2027-03-01 06:00+00'),
  ('d9000000-0000-4000-8000-000000000005', 'KG-9005', 'Just submitted', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 's', '2027-03-03 04:30+00', '2027-02-20 06:00+00', '2027-03-03 04:30+00');
-- KG-9002 moved to blocked 3 days and an hour before T0; KG-9003 two days before.
insert into public.task_events (task_id, kind, from_value, to_value, at) values
  ('d9000000-0000-4000-8000-000000000002', 'status', 'in_progress', 'blocked', '2027-02-28 05:00+00'),
  ('d9000000-0000-4000-8000-000000000003', 'status', 'in_progress', 'blocked', '2027-03-01 06:00+00');

-- ---------------------------------------------------------------- task_overdue
select pg_temp.run('task_overdue', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || severity::text || ' ' || record_type || ' '
                  || link_path from pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')),
          'open 10 medium task /tasks/KG-9001', 'task_overdue: an overdue task opens an alert for its assignee');
select is(pg_temp.told('task_overdue:d9000000-0000-4000-8000-000000000001'), '10 alert_raised owner normal',
          'task_overdue: the owner is told (alert_raised, priority from the severity)');
select pg_temp.run('task_overdue', '2027-03-03 06:15+00');
select pg_temp.run('task_overdue', '2027-03-03 06:30+00');
select pg_temp.run('task_overdue', '2027-03-03 06:45+00');
select is(pg_temp.episodes('task_overdue:d9000000-0000-4000-8000-000000000001'), 1,
          'task_overdue: four runs, one alert (dedupe, N8)');
select is((select first_seen_at || ' / ' || last_seen_at from pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')),
          '2027-03-03 06:00:00+00 / 2027-03-03 06:45:00+00', 'task_overdue: first seen stays, last seen moves');
select is(pg_temp.told('task_overdue:d9000000-0000-4000-8000-000000000001'), '10 alert_raised owner normal',
          'task_overdue: runs that only see it again tell nobody');
-- Three days on: high, and level 1 (the manager); the owner stays (N9).
select pg_temp.run('task_overdue', '2027-03-06 06:01+00');
select is((select severity::text || ' level ' || escalation_level || ' owner ' || right(owner_id::text, 2)
           from pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')),
          'high level 1 owner 10', 'task_overdue: tl_after_days late, high and escalated to level 1, owner unchanged');
select is(pg_temp.told('task_overdue:d9000000-0000-4000-8000-000000000001'),
          '09 alert_escalated escalated high, 10 alert_raised owner normal',
          'task_overdue: the manager is told (alert_escalated)');
select pg_temp.run('task_overdue', '2027-03-06 06:15+00');
select is((select count(*)::int from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000001' and e.kind = 'escalated'), 1,
          'task_overdue: a level is reached once');
-- Seven days on: level 3, the Business Head and the Founder.
select pg_temp.run('task_overdue', '2027-03-10 06:01+00');
select is((select escalation_level from pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')), 3,
          'task_overdue: top_after_days, level 3');
select is(pg_temp.told('task_overdue:d9000000-0000-4000-8000-000000000001'),
          '01 alert_escalated escalated high, 02 alert_escalated escalated high, 09 alert_escalated escalated high, 10 alert_raised owner normal',
          'task_overdue: the Business Head and the Founder are told');
-- Clear: approved.
update public.tasks set status = 'approved', approved_at = '2027-03-10 07:00+00' where key = 'KG-9001';
select pg_temp.run('task_overdue', '2027-03-10 07:15+00');
select is((select state::text || ' ' || resolved_at || ' ' || coalesce(resolved_by::text, 'engine') || ' ' || resolution_note
           from public.alerts where dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000001'),
          'auto_resolved 2027-03-10 07:15:00+00 engine Cleared: the task was approved, closed or cancelled, or its due date moved.',
          'task_overdue: approved, auto-resolved with the clear note');
select is((select string_agg(e.kind, ',' order by e.at, e.kind) from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000001'),
          'raised,escalated,escalated,auto_resolved', 'task_overdue: the alert''s events');
select is((select string_agg(a.severity::text || ' ' || right(n.recipient_id::text, 2) || ' ' || n.reason, ', ')
           from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000001' and n.kind = 'alert_auto_resolved'),
          'high 10 owner', 'task_overdue: it had risen to high, so its owner (only) is told it cleared (docs/03 §5)');
-- Comes back: a new episode.
update public.tasks set status = 'in_progress' where key = 'KG-9001';
select pg_temp.run('task_overdue', '2027-03-10 07:30+00');
select is(pg_temp.episodes('task_overdue:d9000000-0000-4000-8000-000000000001') || ' ' ||
          (select escalation_level from pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')),
          '2 0', 'task_overdue: true again, a new episode from level 0');
-- Due date moved: clears.
update public.tasks set due_at = '2027-03-20 05:00+00' where key = 'KG-9001';
select pg_temp.run('task_overdue', '2027-03-10 07:45+00');
select ok((pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000001')).id is null,
          'task_overdue: due date moved, cleared');
select ok((pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000002')).id is null,
          'task_overdue: a task not yet due raises nothing');

-- ---------------------------------------------------------------- task_blocked
select pg_temp.run('task_blocked', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || severity::text
           from pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000002')),
          'open 10 high', 'task_blocked: blocked over 3 days (since the blocked event), alert for the assignee');
select is(pg_temp.told('task_blocked:d9000000-0000-4000-8000-000000000002'),
          '09 alert_raised owner high, 10 alert_raised owner high',
          'task_blocked: the assignee and the Team Lead are told');
select ok((pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000003')).id is null,
          'task_blocked: blocked 2 days, nothing yet');
select pg_temp.run('task_blocked', '2027-03-03 06:15+00');
select is(pg_temp.episodes('task_blocked:d9000000-0000-4000-8000-000000000002'), 1, 'task_blocked: dedupe');
select pg_temp.run('task_blocked', '2027-03-06 05:59+00');
select is((select escalation_level from pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000002')), 0,
          'task_blocked: before another `days` days, not escalated');
select pg_temp.run('task_blocked', '2027-03-06 06:00+00');
select is((select escalation_level from pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000002')), 3,
          'task_blocked: escalated to the Business Head');
select ok(pg_temp.told('task_blocked:d9000000-0000-4000-8000-000000000002') like '02 alert_escalated escalated high, %',
          'task_blocked: the Business Head is told');
update public.tasks set status = 'in_progress' where key = 'KG-9002';
select pg_temp.run('task_blocked', '2027-03-06 06:15+00');
select is((select state::text from public.alerts where dedupe_key = 'task_blocked:d9000000-0000-4000-8000-000000000002'),
          'auto_resolved', 'task_blocked: unblocked, cleared');
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || n.reason || ' ' || n.priority || ' '
                             || (n.title = 'Cleared: ' || a.title)::text || ' ' || (n.body = a.resolution_note)::text, ', ')
           from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'task_blocked:d9000000-0000-4000-8000-000000000002' and n.kind = 'alert_auto_resolved'),
          '10 owner normal true true',
          'task_blocked: a high alert that clears itself tells its owner (alert_auto_resolved, "Cleared: ..." and the clear note)');

-- ---------------------------------------------------------------- task_review_waiting
select pg_temp.run('task_review_waiting', '2027-03-03 06:00+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || title
           from pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000004')),
          'open 09 Review waiting: KG-9004', 'task_review_waiting: a working day after submission, alert for the reviewer');
select ok((pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000005')).id is null,
          'task_review_waiting: submitted this morning, nothing yet (working hours)');
select pg_temp.run('task_review_waiting', '2027-03-03 06:15+00');
select is(pg_temp.episodes('task_review_waiting:d9000000-0000-4000-8000-000000000004'), 1, 'task_review_waiting: dedupe');
-- Two working days after first seen (Fri 5 Mar 11:30 IST): the Team Lead; the reviewer is the Team Lead
-- here, so their manager (03).
select pg_temp.run('task_review_waiting', '2027-03-05 05:59+00');
select is((select escalation_level from pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000004')), 0,
          'task_review_waiting: not before 2 working days');
select pg_temp.run('task_review_waiting', '2027-03-05 06:01+00');
select is((select escalation_level from pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000004')), 1,
          'task_review_waiting: 2 working days, level 1');
select is(pg_temp.told('task_review_waiting:d9000000-0000-4000-8000-000000000004'),
          '03 alert_escalated escalated high, 09 alert_raised owner normal',
          'task_review_waiting: the reviewer leads the team, so their manager is told');
-- A Sunday does not count: first seen Sat 6 Mar 11:30 IST, due Tue 9 Mar 11:30 IST.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                          submitted_at, created_at, updated_at)
values ('d9000000-0000-4000-8000-000000000006', 'KG-9006', 'Submitted Thursday', pg_temp.dept('social_media'),
        pg_temp.p(9), pg_temp.p(10), pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 's', '2027-03-04 06:00+00',
        '2027-02-20 06:00+00', '2027-03-04 06:00+00');
select pg_temp.run('task_review_waiting', '2027-03-06 06:00+00');
select pg_temp.run('task_review_waiting', '2027-03-09 05:59+00');
select is((select escalation_level from pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000006')), 0,
          'task_review_waiting: the Sunday is not a working day');
select pg_temp.run('task_review_waiting', '2027-03-09 06:01+00');
select is((select escalation_level from pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000006')), 1,
          'task_review_waiting: two working days on, level 1');
-- Clear: reviewed (changes requested).
update public.tasks set status = 'changes_requested', reviewed_at = '2027-03-09 07:00+00' where key = 'KG-9004';
select pg_temp.run('task_review_waiting', '2027-03-09 07:15+00');
select is((select state::text || ' ' || resolution_note from public.alerts
           where dedupe_key = 'task_review_waiting:d9000000-0000-4000-8000-000000000004'),
          'auto_resolved Cleared: a review decision was recorded.', 'task_review_waiting: reviewed, cleared');
-- Submitted again: counts from the new submission.
update public.tasks set status = 'submitted', submitted_at = '2027-03-09 08:00+00' where key = 'KG-9004';
select pg_temp.run('task_review_waiting', '2027-03-09 08:15+00');
select ok((pg_temp.live('task_review_waiting:d9000000-0000-4000-8000-000000000004')).id is null,
          'task_review_waiting: submitted again, counts from the new submission');

select * from finish();
rollback;
