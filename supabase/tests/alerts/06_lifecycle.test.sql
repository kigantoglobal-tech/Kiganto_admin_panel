-- P1-T13: what people do with an alert (docs/03 §5 lifecycle; P1-T04 security L-5; N10), through the
-- RPC alert_act and plain updates, and how the engine carries on after them. Times are relative to
-- now() (the transaction's), because the guard checks snoozes against now(); the ladders used here are in
-- hours, so the day of the week does not matter.
-- A: task_overdue on KG-9301 (medium), B: task_blocked on KG-9302 (high); both owned by 10 Jai, whose
-- line is 09 Isha, 03 Chitra, 02 Business Head, 01 Founder. 11 HR and 07 Sales ops are outside it
-- (HR is above 12 Talent, who is handed A later).
begin;
select plan(52);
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
                          created_at, updated_at)
values
  ('d9000000-0000-4000-8000-000000000301', 'KG-9301', 'Late task', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', now() - interval '1 hour', 's', now() - interval '20 days', now() - interval '20 days'),
  ('d9000000-0000-4000-8000-000000000302', 'KG-9302', 'Stuck task', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'blocked', now() + interval '20 days', 's', now() - interval '20 days', now() - interval '4 days');
-- One escalation step an hour after first seen, to watch it pause and resume.
update public.alert_rules set escalation = '[{"level": 1, "to": ["manager"], "after_hours": 1}]' where code = 'task_overdue';
select pg_temp.run('task_overdue', now());
select pg_temp.run('task_blocked', now());
create temp table k (n text primary key, id uuid) on commit drop;
insert into k select 'A', id from public.alerts where dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000301';
insert into k select 'B', id from public.alerts where dedupe_key = 'task_blocked:d9000000-0000-4000-8000-000000000302';
grant select on k to authenticated;
create function pg_temp.a(n text) returns uuid language sql stable as $$ select id from k where k.n = $1 $$;
create function pg_temp.q(f text, n text) returns text language sql stable as $$
  select format(f, pg_temp.a(n));
$$;
create function pg_temp.st(n text) returns text language sql stable as $$
  select state::text || ' ' || right(owner_id::text, 2) || ' level ' || escalation_level from public.alerts where id = pg_temp.a(n);
$$;
-- The kinds of events and who did them, in name order (the engine's runs here are in the future of now()).
create function pg_temp.events(n text) returns text language sql stable as $$
  select string_agg(kind || ' ' || coalesce(right(actor_id::text, 2), 'engine'), ', ' order by kind)
  from public.alert_events where alert_id = pg_temp.a(n);
$$;

-- ---------------------------------------------------------------- L-5: the record is the engine's
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set record_id = ''d0000000-0000-4000-8000-000000000002'' where id = %L', 'A')),
          '42501', 'L-5: the owner cannot re-point the alert at another record (record_id)');
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set record_type = ''brand'' where id = %L', 'A')),
          '42501', 'L-5: nor change its record type');
select is(pg_temp.run_as(pg_temp.p(1), pg_temp.q('update public.alerts set record_id = ''d0000000-0000-4000-8000-000000000002'', record_type = ''task'' where id = %L', 'A')),
          '42501', 'L-5: nor can the Founder');
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set rule_code = ''task_blocked'' where id = %L', 'A')),
          '42501', 'L-5: nor the rule');
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set dedupe_key = ''x'' where id = %L', 'A')),
          '42501', 'L-5: nor the key');
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set title = ''x'', severity = ''low'', escalation_level = 0 where id = %L', 'A')),
          '42501', 'the text, the severity and the level are the engine''s');
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''auto_resolved'' where id = %L', 'A')),
          '42501', 'only the engine auto-resolves');

-- ---------------------------------------------------------------- who may act
select is(pg_temp.act(pg_temp.p(11), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Mine'')', 'A')),
          '42501: You cannot act on this alert', 'someone outside the owner''s line cannot act on it');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''dance'')', 'A')),
          '22023: alert_act: the action is acknowledge, snooze, wake, resolve, note or hand_over', 'an unknown action is refused');

-- ---------------------------------------------------------------- acknowledge, and escalation pauses
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'')', 'A')),
          '22023: Say what you are doing about it (a note is required)', 'acknowledging needs a note');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Finishing today'')', 'A')),
          'ok', 'the owner acknowledges with a note');
select is((select state::text || ' ' || right(acknowledged_by::text, 2) || ' ' || ack_note from public.alerts where id = pg_temp.a('A')),
          'acknowledged 10 Finishing today', 'acknowledged, by whom, the note');
select pg_temp.run('task_overdue', now() + interval '2 hours');
select is(pg_temp.st('A'), 'acknowledged 10 level 0', 'escalation waits while someone is on it');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''note'', ''Half done'')', 'A')), 'ok',
          'the owner adds a note');
select pg_temp.run('task_overdue', now() + interval '25 hours');
select is(pg_temp.st('A'), 'open 10 level 1', '24 hours after "I''m on it" and still true: open again, and the ladder resumes');
select is(pg_temp.events('A'), 'acknowledged 10, escalated engine, note 10, raised engine, reopened engine',
          'the alert''s history: who did what');
select is((select count(*)::int from public.notifications where alert_id = pg_temp.a('A') and recipient_id = pg_temp.p(10)
           and title like 'Still open: %'), 1, 'the owner is told it is open again');

-- ---------------------------------------------------------------- snooze (N10)
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''25 hours'')', 'B')),
          '22023: High and critical alerts can be snoozed for up to 24 hours', 'N10: a high alert cannot be snoozed past 24 hours');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() - interval ''1 hour'')', 'B')),
          '22023: Pick when the snooze ends', 'a snooze ends in the future');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set snoozed_until = now() + interval ''1 hour'' where id = %L', 'B')),
          '22023: Snooze by setting the state to snoozed', 'snoozed_until goes with the snoozed state');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''23 hours'')', 'B')),
          'ok', 'N10: up to 24 hours is fine');
-- (Round 3: who may snooze an escalated alert is checked before the cap, so the cap is shown by the
-- manager, whom A's level 1 reached.)
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''8 days'')', 'A')),
          '22023: Alerts can be snoozed for up to 7 days', 'a medium alert: up to 7 days');
-- A is at level 1 now: its owner cannot snooze it; the person it went to can.
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''6 days'')', 'A')),
          '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze',
          'an escalated alert: the owner cannot snooze it');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''6 days'')', 'A')),
          'ok', 'an escalated alert: the manager can');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''wake'')', 'A')), 'ok', 'wake: ends the snooze');
select is((select state::text || ' ' || coalesce(snoozed_until::text, 'no snooze') from public.alerts where id = pg_temp.a('A')),
          'open no snooze', 'woken: open, no snooze');
-- B: the snooze runs out and it is still true.
select pg_temp.run('task_blocked', now() + interval '22 hours');
select is(pg_temp.st('B'), 'snoozed 10 level 0', 'still snoozed before the snooze ends');
select pg_temp.run('task_blocked', now() + interval '23 hours 1 minute');
select is(pg_temp.st('B'), 'open 10 level 0', 'the snooze ended and it is still true: open again');
select is((select note from public.alert_events where alert_id = pg_temp.a('B') and kind = 'reopened'),
          'Snooze ended and it is still true.', 'the reopen is in its history');

-- ---------------------------------------------------------------- hand over
create function pg_temp.hand(n text, to_ int) returns text language sql stable as $$
  select format('select * from public.alert_act(%L, ''hand_over'', null, null, %L)', pg_temp.a(n), pg_temp.p(to_));
$$;
select is(pg_temp.run_as(pg_temp.p(10), pg_temp.hand('A', 12)), '42501',
          'the owner cannot hand the alert to someone outside their reach (alerts_update check)');
update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = pg_temp.p(13);
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('A', 13)), '22023: Hand the alert to someone who still works here',
          'not to someone who left');
-- Round 3 (security L-2): the new owner must be able to read the alert's record; Talent cannot read this
-- social media task, the unit head can.
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('A', 12)), '22023: Lokesh T. cannot open this alert''s record, so it cannot be handed to them',
          'L-2: not to someone who cannot read the task (Talent)');
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('A', 3)), 'ok', 'the Founder hands it to the unit head');
select pg_temp.run('task_overdue', now() + interval '26 hours');
select is(pg_temp.st('A'), 'open 03 level 1', 'the engine keeps the owner a person handed it to');
select is((select note || ' ' || right(actor_id::text, 2) from public.alert_events where alert_id = pg_temp.a('A') and kind = 'handed_over'),
          'Handed to Chitra T. 01', 'the hand-over is in its history');

-- ---------------------------------------------------------------- badges on record rows
select is(pg_temp.val(pg_temp.p(10), format($q$select string_agg(right(record_id::text, 3) || ' ' || open_count || ' ' || top_severity, ', ' order by record_id)
                                              from public.alert_badges_for('[{"record_type": "task", "record_id": "%s"}, {"record_type": "task", "record_id": "%s"}, {"record_type": "task", "record_id": "nonsense"}]')$q$,
                                              'd9000000-0000-4000-8000-000000000301', 'd9000000-0000-4000-8000-000000000302')),
          '301 1 medium, 302 1 high', 'alert_badges_for: the assignee sees the badges of their tasks (through the record)');
select is(pg_temp.val(pg_temp.p(7), $q$select count(*)::text from public.alert_badges_for('[{"record_type": "task", "record_id": "d9000000-0000-4000-8000-000000000301"}]')$q$),
          '0', 'alert_badges_for: nothing for someone who sees neither the record nor the alert');
select is(pg_temp.val(pg_temp.p(10), $q$select count(*)::text from public.alert_badges_for((select jsonb_agg(jsonb_build_object('record_type', 'task', 'record_id', gen_random_uuid())) from generate_series(1, 501)))$q$),
          '22023', 'alert_badges_for: at most 500 records');

-- ---------------------------------------------------------------- resolve
-- docs/03 §5 (round 2, decision 1): only alerts of manual_resolve rules are resolved by a person. The
-- work rules all clear themselves, so B (task_blocked) cannot be resolved by hand, by its owner or by
-- the Founder; with the rule marked manual_resolve, it can.
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'', ''Unblocked by the client'')', 'B')),
          '42501: This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand',
          'docs/03: a rule that clears itself: its owner cannot resolve the alert');
select is(pg_temp.act(pg_temp.p(1), pg_temp.q('update public.alerts set state = ''resolved'', resolution_note = ''Done'' where id = %L', 'B')),
          '42501: This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand',
          'docs/03: nor can the Founder, by a plain update');
select is(pg_temp.st('B'), 'open 10 level 0', 'B is still open');
update public.alert_rules set manual_resolve = true where code = 'task_blocked';
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'')', 'B')),
          '22023: Say how it was fixed (a note is required)', 'resolving needs a note');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set resolution_note = ''x'' where id = %L', 'B')),
          '22023: A resolution note goes with resolving the alert', 'a resolution note goes with resolving');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'', ''Unblocked by the client'')', 'B')),
          'ok', 'the owner resolves the alert');
select is((select state::text || ' ' || right(resolved_by::text, 2) || ' ' || resolution_note from public.alerts where id = pg_temp.a('B')),
          'resolved 10 Unblocked by the client', 'resolved, by whom, how');
select is(pg_temp.act(pg_temp.p(1), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Again'')', 'B')),
          '42501: This alert is closed. If the cause comes back, the rule opens a new one.', 'a closed alert stays closed');
select pg_temp.run('task_blocked', now() + interval '24 hours');
select is(pg_temp.episodes('task_blocked:d9000000-0000-4000-8000-000000000302') || ' ' ||
          (pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000302')).state, '2 open',
          'the cause is still there: the next run opens a new alert');
select is(pg_temp.events('B'), 'raised engine, reopened engine, resolved 10, snoozed 10', 'the first alert''s history');

-- ---------------------------------------------------------------- a rule switched off
update public.alert_rules set enabled = false where code = 'task_blocked';
select pg_temp.run('task_blocked', now() + interval '25 hours');
select is((select state::text || ' ' || resolution_note from public.alerts
           where dedupe_key = 'task_blocked:d9000000-0000-4000-8000-000000000302' and state <> 'resolved'),
          'auto_resolved Cleared: the rule was switched off.', 'a switched-off rule clears its alerts');
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || n.title, ', ')
           from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'task_blocked:d9000000-0000-4000-8000-000000000302' and n.kind = 'alert_auto_resolved'),
          '10 Cleared: ' || (select title from public.alerts where id = pg_temp.a('B')),
          'the owner is told the high alert cleared (the switched-off rule); the one a person resolved is not announced');
select pg_temp.run('task_blocked', now() + interval '26 hours');
select is(pg_temp.episodes('task_blocked:d9000000-0000-4000-8000-000000000302'), 2, 'and raises nothing while off');

-- ---------------------------------------------------------------- the engine's own writes are not person events
select is((select count(*)::int from public.alert_events e join k on k.id = e.alert_id
           where e.kind in ('acknowledged', 'snoozed', 'resolved', 'note', 'handed_over') and e.actor_id is null), 0,
          'every person event names the person');

select * from finish();
rollback;
