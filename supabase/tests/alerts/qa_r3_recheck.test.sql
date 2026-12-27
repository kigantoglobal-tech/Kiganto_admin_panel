-- P1-T13 combined QA + security re-check, round 3 (3b, 3c, 3d). Independent of 08_round3.
--   A  who may decide once escalated (D2 (b), M-2): owner, hander, delegate, plain UPDATEs, every alert_act action;
--   B  the "I'm on it" window per episode (D2 (a)), through snoozes as well as wakes;
--   C  snooze_seconds arithmetic at the boundaries (exact cap, +1 s, infinity, now, the past, nulls);
--   D  the severity rise during a snooze (3d Low): no cut at exactly 24 h, a 1 s cut, the cut boundary, acknowledged;
--   E  restricted records (L-1, 3b): what a reached person reads on the alert row and its history.
-- People (seed): 01 founder, 02 bh, 03 dmh (unit head, manager of 09), 04 oh, 06 emp, 09 tl social media,
-- 10 emp (manager 09), 11 hr, 12 talent. task_overdue ladder: L1 team_lead at 72 h, L3 bh + founder at 168 h.
begin;
select plan(66);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q; exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlstate; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.live(k text) returns uuid language sql stable as $$
  select id from public.alerts where dedupe_key = k and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, r);
$$;
create temp table k (n text primary key, id uuid) on commit drop;
grant select on k to authenticated;
create function pg_temp.a(n text) returns uuid language sql stable as $$ select id from k where k.n = $1 $$;
create function pg_temp.q(f text, n text) returns text language sql stable as $$ select format(f, pg_temp.a(n)) $$;
create function pg_temp.do_(n text, act text, note text default null, until text default 'null', owner_ uuid default null)
  returns text language sql stable as $$
  select format('select * from public.alert_act(%L, %L, %L, %s, %L)', pg_temp.a(n), act, note, until, owner_);
$$;
-- volatile, so that in "act || st" the state is read after the action
create function pg_temp.st(n text) returns text language sql volatile as $$
  select state::text || ' ' || snooze_seconds || ' L' || escalation_level from public.alerts where id = pg_temp.a(n);
$$;
create function pg_temp.tk(n int, due interval) returns uuid language sql as $$
  insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                            created_at, updated_at)
  values (('d9700000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'KG-97' || lpad(n::text, 2, '0'), 'r3 ' || n,
          pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9), 'in_progress', now() + due, 's',
          now() - interval '30 days', now() - interval '30 days')
  returning id;
$$;

update public.tasks set status = 'closed' where key like 'KG-10__';

-- ================================================================ A. who may decide at level 1
-- X: owner 10, nobody handed it. Y: 09 took it over at level 0 and handed it back to 10 (09 is a hander).
select pg_temp.tk(1, interval '-10 days'), pg_temp.tk(2, interval '-10 days');
select pg_temp.run('task_overdue', now() - interval '8 days');
insert into k select 'X', pg_temp.live('task_overdue:d9700000-0000-4000-8000-000000000001');
insert into k select 'Y', pg_temp.live('task_overdue:d9700000-0000-4000-8000-000000000002');
select is(pg_temp.act(pg_temp.p(9), pg_temp.do_('Y', 'hand_over', null, 'null', pg_temp.p(9))) || ' '
          || pg_temp.act(pg_temp.p(9), pg_temp.do_('Y', 'hand_over', null, 'null', pg_temp.p(10))), 'ok ok',
          'A0: at level 0 the TL takes Y over and hands it back');
select pg_temp.run('task_overdue', now() - interval '8 days' + interval '72 hours 1 second');
select is(pg_temp.st('X') || ' / ' || pg_temp.st('Y'), 'open 0 L1 / open 0 L1', 'A0: both at level 1');
-- the owner, every way
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'acknowledge', 'on it')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A1: owner alert_act acknowledge refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'snooze', null, 'now() + interval ''1 hour''')),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'A2: owner alert_act snooze refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''acknowledged'', ack_note = ''x'' where id = %L', 'X')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A3: owner plain UPDATE to acknowledged refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''snoozed'', snoozed_until = now() + interval ''1 hour'' where id = %L', 'X')),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'A4: owner plain UPDATE to snoozed refused');
select ok(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set acknowledged_at = now() where id = %L', 'X')) like '42501: permission denied%',
  'A5: owner cannot type acknowledged_at (no column grant)');
select ok(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set acknowledged_by = ''a0000000-0000-4000-8000-000000000009'', state = ''acknowledged'', ack_note = ''x'' where id = %L', 'X')) like '42501: permission denied%',
  'A6: owner cannot ack in the reached TL''s name');
select ok(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set snooze_seconds = 0, state = ''snoozed'', snoozed_until = now() + interval ''1 hour'' where id = %L', 'X')) like '42501: permission denied%',
  'A7: owner cannot reset snooze_seconds with a snooze');
select ok(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set escalation_level = 0 where id = %L', 'X')) like '42501: permission denied%',
  'A8: owner cannot lower the level');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'note', 'working on it')) || ' ' || pg_temp.st('X'), 'ok open 0 L1',
  'A9: a note is allowed and holds nothing (still open)');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'wake')), '22023: This alert is already open', 'A10: wake on open');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'resolve', 'done')),
  '42501: This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand', 'A11: resolve refused (not manual)');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'bogus')),
  '22023: alert_act: the action is acknowledge, snooze, wake, resolve, note or hand_over', 'A12: unknown action');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'hand_over', null, 'null', pg_temp.p(9))),
  '42501: new row violates row-level security policy for table "alerts"', 'A13: the owner cannot hand it up to the reached TL');
-- the owner holds the reached TL's delegation (alerts covered): still the owner
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on)
values (pg_temp.p(9), pg_temp.p(10), current_date - 1, current_date + 7);
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('X', 'acknowledge', 'as delegate')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A14: a delegation from the reached TL does not let the owner decide');
-- a delegate outside the line (06) of the reached TL cannot act at all
update public.delegations set ends_on = current_date - 1 where from_person_id = pg_temp.p(9) and to_person_id = pg_temp.p(10);
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on)
values (pg_temp.p(9), pg_temp.p(6), current_date - 1, current_date + 7);
select is(pg_temp.act(pg_temp.p(6), pg_temp.do_('X', 'snooze', null, 'now() + interval ''1 hour''')),
  '42501: You cannot act on this alert', 'A15: the reached TL''s delegate outside the line cannot act');
-- the hander (reached TL 09 on Y)
select is(pg_temp.act(pg_temp.p(9), pg_temp.do_('Y', 'acknowledge', 'hander')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A16: the hander (though reached) cannot ack');
select is(pg_temp.act(pg_temp.p(9), pg_temp.do_('Y', 'snooze', null, 'now() + interval ''1 hour''')),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'A17: nor snooze');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('update public.alerts set owner_id = ''a0000000-0000-4000-8000-000000000009'', state = ''snoozed'', snoozed_until = now() + interval ''1 hour'' where id = %L', 'Y')),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'A18: nor take it back and snooze in one statement');
-- the owner of X hands it over and snoozes in one statement
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set owner_id = ''a0000000-0000-4000-8000-000000000010'', state = ''acknowledged'', ack_note = ''x'' where id = %L', 'X')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A19: owner, owner_id rewritten to itself plus ack, refused');
-- the unit head above the reached TL (not reached at level 1): strict rule
select is(pg_temp.act(pg_temp.p(3), pg_temp.do_('X', 'acknowledge', 'unit head')),
  '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it', 'A20 (strict): the unit head above the reached TL, not reached, is refused');
-- the reached TL on X (not a hander) and the top
select is(pg_temp.act(pg_temp.p(9), pg_temp.do_('X', 'acknowledge', 'TL on it')) || ' ' || pg_temp.st('X'), 'ok acknowledged 0 L1',
  'A21: the reached TL may say "I''m on it"');
select is((select right(acknowledged_by::text, 2) || ' ' || (acknowledged_at = now())::text from public.alerts where id = pg_temp.a('X')), '09 true',
  'A21: stamped with the TL and now()');
select is(pg_temp.act(pg_temp.p(2), pg_temp.do_('Y', 'snooze', null, 'now() + interval ''1 hour''')), 'ok', 'A22: the BH may snooze Y');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('Y', 'wake')) || ' ' || pg_temp.st('Y'), 'ok open 0 L1',
  'A23: the owner may wake it (shortens the hold only), the unused hour given back');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('Y', 'snooze', null, 'now() + interval ''1 hour''')),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'A24: but not snooze it again');

-- ================================================================ B. the "I'm on it" window per episode
select pg_temp.tk(3, interval '-1 hour');
select pg_temp.run('task_overdue', now());
insert into k select 'B', pg_temp.live('task_overdue:d9700000-0000-4000-8000-000000000003');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('B', 'acknowledge', 'on it')), 'ok', 'B1: owner acks at level 0');
update public.alerts set acknowledged_at = now() - interval '23 hours' where id = pg_temp.a('B');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('B', 'snooze', null, 'now() + interval ''30 minutes''')) || ' '
          || pg_temp.act(pg_temp.p(10), pg_temp.do_('B', 'acknowledge', 'back on it')), 'ok ok',
          'B2: acknowledged -> snoozed -> acknowledged');
select is((select (acknowledged_at = now() - interval '23 hours')::text from public.alerts where id = pg_temp.a('B')), 'true',
          'B2: the window still runs from the first ack (a snooze in between restarts nothing)');
select is(pg_temp.act(pg_temp.p(9), pg_temp.do_('B', 'wake')) || ' ' || pg_temp.act(pg_temp.p(9), pg_temp.do_('B', 'acknowledge', 'TL')), 'ok ok',
          'B3: the TL wakes and acks');
select is((select right(acknowledged_by::text, 2) || ' ' || (acknowledged_at = now() - interval '23 hours')::text from public.alerts where id = pg_temp.a('B')),
          '09 true', 'B3: acknowledged_by is the latest, acknowledged_at the first');
select pg_temp.run('task_overdue', now() + interval '1 hour' - interval '1 second');
select is((select state::text from public.alerts where id = pg_temp.a('B')), 'acknowledged', 'B4: held 1 s before 24 h');
select pg_temp.run('task_overdue', now() + interval '1 hour');
select is((select state::text from public.alerts where id = pg_temp.a('B')), 'open', 'B4: open at 24 h after the first ack');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('B', 'acknowledge', 'again')), 'ok', 'B5: a later ack is accepted');
select pg_temp.run('task_overdue', now() + interval '1 hour');
select is((select state::text from public.alerts where id = pg_temp.a('B')), 'open', 'B5: and holds nothing at the next run');
-- a new episode starts afresh
update public.tasks set due_at = now() + interval '5 days' where id = 'd9700000-0000-4000-8000-000000000003';
select pg_temp.run('task_overdue', now() + interval '1 hour');
update public.tasks set due_at = now() - interval '1 hour' where id = 'd9700000-0000-4000-8000-000000000003';
select pg_temp.run('task_overdue', now());
insert into k select 'B2', pg_temp.live('task_overdue:d9700000-0000-4000-8000-000000000003');
select is((select coalesce(acknowledged_at::text, 'null') || ' ' || snooze_seconds from public.alerts where id = pg_temp.a('B2')), 'null 0',
          'B6: a new episode has no ack and no snooze time');

-- ================================================================ C. snooze_seconds boundaries (high: task_blocked)
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort, created_at, updated_at)
values ('d9700000-0000-4000-8000-000000000010', 'KG-9710', 'r3 blocked', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
        pg_temp.p(9), 'blocked', now() + interval '20 days', 's', now() - interval '20 days', now() - interval '4 days');
select pg_temp.run('task_blocked', now());
insert into k select 'C', pg_temp.live('task_blocked:d9700000-0000-4000-8000-000000000010');
select is((select severity::text || ' ' || escalation_level from public.alerts where id = pg_temp.a('C')), 'high 0', 'C0: a high alert at level 0');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now()')), '22023: Pick when the snooze ends', 'C1: until now() refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() - interval ''1 day''')), '22023: Pick when the snooze ends', 'C2: the past refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'null')), '22023: Pick when the snooze ends', 'C3: null refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, '''infinity''::timestamptz')),
          '22023: High and critical alerts can be snoozed for up to 24 hours', 'C4: infinity refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set snoozed_until = now() + interval ''1 hour'' where id = %L', 'C')),
          '22023: Snooze by setting the state to snoozed', 'C5: snoozed_until without the state refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''24 hours 1 second''')),
          '22023: High and critical alerts can be snoozed for up to 24 hours', 'C6: 24 h + 1 s refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''24 hours''')) || ' ' || pg_temp.st('C'),
          'ok snoozed 86400 L0', 'C7: exactly 24 h accepted');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''24 hours''')) || ' ' || pg_temp.st('C'),
          'ok snoozed 86400 L0', 'C8: the same renewal at the same instant keeps 86400');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''24 hours 1 second''')),
          '22023: High and critical alerts can be snoozed for up to 24 hours', 'C9: renewal +1 s at the same instant refused (nothing used yet)');
-- 23 h 59 min 30 s pass: 30 s left (under a minute)
update public.alerts set snoozed_until = now() + interval '30 seconds' where id = pg_temp.a('C');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''31 seconds''')),
          '22023: This alert has used all its snooze time (24 hours for the whole alert)', 'C10: under a minute left: "used all"');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'snooze', null, 'now() + interval ''30 seconds''')) || ' ' || pg_temp.st('C'),
          'ok snoozed 86400 L0', 'C11: exactly what is left is accepted');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('C', 'wake')) || ' ' || pg_temp.st('C'), 'ok open 86370 L0',
          'C12: waking gives back the whole 30 s (floor)');

-- ================================================================ D. severity rise during a snooze (task_overdue: high at 3 days late)
-- D1 25 h, D2 exactly 24 h, D3 24 h + 1 s, D4 acknowledged: all medium now, high in one hour.
select pg_temp.tk(g, interval '-3 days' + interval '1 hour') from generate_series(21, 24) g;
select pg_temp.run('task_overdue', now());
insert into k select 'D' || g, pg_temp.live('task_overdue:d9700000-0000-4000-8000-0000000000' || (20 + g)) from generate_series(1, 4) g;
select is((select string_agg(severity::text, ',' order by dedupe_key) from public.alerts where id in (select id from k where n like 'D_')),
          'medium,medium,medium,medium', 'D0: four medium alerts');
select is(pg_temp.act(pg_temp.p(10), pg_temp.do_('D1', 'snooze', null, 'now() + interval ''25 hours''')) || ' '
          || pg_temp.act(pg_temp.p(10), pg_temp.do_('D2', 'snooze', null, 'now() + interval ''24 hours''')) || ' '
          || pg_temp.act(pg_temp.p(10), pg_temp.do_('D3', 'snooze', null, 'now() + interval ''24 hours 1 second''')) || ' '
          || pg_temp.act(pg_temp.p(10), pg_temp.do_('D4', 'acknowledge', 'on it')), 'ok ok ok ok', 'D0: snoozed 25 h, 24 h, 24 h + 1 s; one acknowledged');
select pg_temp.run('task_overdue', now() + interval '1 hour');
select is((select severity::text || ' ' || state || ' ' || snooze_seconds || ' ' || (snoozed_until = now() + interval '24 hours')::text
           from public.alerts where id = pg_temp.a('D1')), 'high snoozed 86400 true', 'D1: 25 h cut by 1 h, to end 24 h after it began');
select is((select severity::text || ' ' || state || ' ' || snooze_seconds || ' ' || (snoozed_until = now() + interval '24 hours')::text
           from public.alerts where id = pg_temp.a('D2')), 'high snoozed 86400 true', 'D2: exactly 24 h: untouched');
select is((select count(*)::text from public.alert_events where alert_id = pg_temp.a('D2') and kind = 'snoozed' and actor_id is null), '0',
          'D2: and no cut note');
select is((select severity::text || ' ' || state || ' ' || snooze_seconds || ' ' || (snoozed_until = now() + interval '24 hours')::text
           from public.alerts where id = pg_temp.a('D3')), 'high snoozed 86400 true', 'D3: 24 h + 1 s cut by 1 s');
select is((select severity::text || ' ' || state || ' ' || snooze_seconds from public.alerts where id = pg_temp.a('D4')), 'high acknowledged 0',
          'D4: acknowledged: nothing to cut');
select pg_temp.run('task_overdue', now() + interval '24 hours' - interval '1 second');
select is((select state::text from public.alerts where id = pg_temp.a('D1')), 'snoozed', 'D5: 1 s before the cut end: still snoozed');
select pg_temp.run('task_overdue', now() + interval '24 hours');
select is((select state::text from public.alerts where id = pg_temp.a('D1')), 'open', 'D5: at the cut end: open');

-- ================================================================ E. restricted record: what the reached OH reads (capacity_overload on 12)
update public.people set capacity_points_per_week = 10 where id = pg_temp.p(12);
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at) values
  ('d9700000-0000-4000-8000-000000000031', 'KG-9731', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'xl', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9700000-0000-4000-8000-000000000032', 'KG-9732', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'm', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9700000-0000-4000-8000-000000000033', 'KG-9733', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'm', '2027-02-20 06:00+00', '2027-02-20 06:00+00');
select pg_temp.run('capacity_overload', '2027-03-15 06:00+00');
insert into k select 'E', pg_temp.live('capacity_overload:' || pg_temp.p(12));
select is(pg_temp.act(pg_temp.p(11), pg_temp.do_('E', 'acknowledge', 'PRIVATE-ACK-NOTE')), 'ok', 'E0: the owner acks with a note');
update public.alerts set state = 'open' where id = pg_temp.a('E');
select pg_temp.run('capacity_overload', '2027-03-22 06:00+00');
select is((select escalation_level::text from public.alerts where id = pg_temp.a('E')), '2', 'E1: level 2 (OH reached)');
select is(pg_temp.val(pg_temp.p(4), pg_temp.q('select title || '' | '' || detail from public.alerts where id = %L', 'E')),
          'Person overloaded: Lokesh T. | Open work has been above 120% of the weekly capacity for 2 weeks.', 'E2: the OH reads only the generic text');
select is((select string_agg(coalesce(record_type, '-') || ' ' || link_path || '?' || coalesce(link_query, ''), ',')
           from public.notifications where alert_id = pg_temp.a('E') and recipient_id = pg_temp.p(4)),
          '- /inbox?alert=' || pg_temp.a('E'), 'E3: told once, no record, /inbox?alert=');
select is(pg_temp.val(pg_temp.p(4), pg_temp.q('select public.can_see_thread_record(''alert'', %L, null)::text', 'E')), 'false', 'E4: no remark access');
select is(pg_temp.val(pg_temp.p(6), pg_temp.q('select count(*)::text from public.alerts where id = %L', 'E')) || ' '
          || pg_temp.val(pg_temp.p(6), pg_temp.q('select count(*)::text from public.alert_events where alert_id = %L', 'E')) || ' '
          || pg_temp.val(pg_temp.p(6), pg_temp.q('select public.can_see_thread_record(''alert_row'', %L, null)::text', 'E')),
          '0 0 false', 'E5: someone not reached sees nothing, alert_row false');
-- observed (Low, see the report): the owner's free-text ack note is on the row and in the history the OH reads
select is(pg_temp.val(pg_temp.p(4), pg_temp.q('select ack_note from public.alerts where id = %L', 'E')) || ' '
          || pg_temp.val(pg_temp.p(4), pg_temp.q('select count(*)::text from public.alert_events where alert_id = %L and note = ''PRIVATE-ACK-NOTE''', 'E')),
          'PRIVATE-ACK-NOTE 1', 'E6 (Low, pinned as built): the reached OH reads the owner''s ack note on a restricted alert');

select * from finish();
rollback;
