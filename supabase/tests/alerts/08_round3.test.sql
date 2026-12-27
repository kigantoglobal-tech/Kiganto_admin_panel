-- P1-T13 round 3 (coordinator decisions on QA D1 and the Lows, security M-1, M-2, L-1, L-2, L-4, Info):
--   D1   the snooze cap is for the whole episode: a renewal, a snooze after one ran out, the cap reached
--        exactly, and the unused part given back on waking early;
--   ack  "I'm on it" lapses 24 hours after the episode's first ack; neither a note nor a later ack resets it (3d);
--   M-1  ladder targets follow the owner the rule names, not a hand-picked owner (a hand-over to a report);
--   M-2  once escalated, only the top or someone the ladder reached snoozes; never the owner or the hander;
--   L-1  reached people see a restricted alert's row, not its remarks; they are told generically (3b);
--   L-2  a hand-over needs a new owner with access who can read the record;
--   Lows the escalation event says "has no login yet"; waking an open alert is a 22023; task_overdue level 1
--        is the department's Team Lead, falling back to the manager; remark_overdue links to /inbox;
--   Info a malformed uuid key is skipped by alert_badges_for; escalation_level is 0 to 3;
--   D-3  (P1-T04b QA) who acknowledged or resolved an alert, and when, is set by the database; a
--        hand-typed value is refused, even if a column grant allowed it;
--   3d   (security review D2) wake + "I'm on it" again restarts nothing, twice in a day included; once
--        escalated, "I'm on it" is the top's or the reached people's (M-2); a snooze is cut when the
--        severity rises to high.
-- Guard checks use now() (the transaction's); engine-only cases use fixed times in March 2027.
-- People (seed): 01 Asha founder, 02 Bharat bh, 03 Chitra dmh (agency unit head), 04 Dev oh, 09 Isha tl
-- (social media lead, manager 03), 10 Jai emp (manager 09), 11 Kavya hr, 12 Lokesh talent (leads talent,
-- manager 11), 13 Meera finance.
begin;
select plan(82);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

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
create function pg_temp.live(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = k and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, r);
$$;
create function pg_temp.esc(k text) returns text language sql stable as $$
  select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
  where a.dedupe_key = k and e.kind = 'escalated' order by e.at desc limit 1;
$$;
create temp table k (n text primary key, id uuid) on commit drop;
grant select on k to authenticated;
create function pg_temp.a(n text) returns uuid language sql stable as $$ select id from k where k.n = $1 $$;
create function pg_temp.q(f text, n text) returns text language sql stable as $$ select format(f, pg_temp.a(n)) $$;
create function pg_temp.snooze(n text, until text) returns text language sql stable as $$
  select format('select * from public.alert_act(%L, ''snooze'', null, %s)', pg_temp.a(n), until);
$$;
create function pg_temp.st(n text) returns text language sql stable as $$
  select state::text || ' ' || snooze_seconds from public.alerts where id = pg_temp.a(n);
$$;

update public.tasks set status = 'closed' where key like 'KG-10__';

insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                          submitted_at, created_at, updated_at)
values
  -- H: high (task_blocked), M: medium (task_overdue), N: medium (task_overdue), for the guard (now()).
  ('d9400000-0000-4000-8000-000000000001', 'KG-9401', 'Round 3 blocked', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'blocked', now() + interval '20 days', 's', null, now() - interval '20 days', now() - interval '4 days'),
  ('d9400000-0000-4000-8000-000000000002', 'KG-9402', 'Round 3 late', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', now() - interval '1 hour', 's', null, now() - interval '20 days', now() - interval '20 days'),
  ('d9400000-0000-4000-8000-000000000003', 'KG-9403', 'Round 3 late too', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', now() - interval '1 hour', 's', null, now() - interval '20 days', now() - interval '20 days');
select pg_temp.run('task_blocked', now());
select pg_temp.run('task_overdue', now());
insert into k select 'H', id from pg_temp.live('task_blocked:d9400000-0000-4000-8000-000000000001');
insert into k select 'M', id from pg_temp.live('task_overdue:d9400000-0000-4000-8000-000000000002');
insert into k select 'N', id from pg_temp.live('task_overdue:d9400000-0000-4000-8000-000000000003');

-- ================================================================ D1: the cap is for the episode
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('H', 'now() + interval ''24 hours''')), 'ok', 'D1: a high alert snoozed for 24 hours');
select is(pg_temp.st('H'), 'snoozed 86400', 'D1: 24 hours of the cap granted');
-- 20 hours later (the snooze has 4 hours to run): the end of the current snooze moved back as postgres.
update public.alerts set snoozed_until = now() + interval '4 hours' where id = pg_temp.a('H');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('H', 'now() + interval ''24 hours''')),
          '22023: High and critical alerts can be snoozed for up to 24 hours in all; this one has 4 h 0 min left',
          'D1: a renewal cannot restart the 24 hours');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('H', 'now() + interval ''4 hours 1 second''')),
          '22023: High and critical alerts can be snoozed for up to 24 hours in all; this one has 4 h 0 min left',
          'D1: nor go one second past what is left');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('H', 'now() + interval ''4 hours''')), 'ok',
          'D1: a renewal up to exactly the rest of the cap is fine');
select is(pg_temp.st('H'), 'snoozed 86400', 'D1: the cap is reached exactly');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set snoozed_until = now() + interval ''5 hours'' where id = %L', 'H')),
          '22023: High and critical alerts can be snoozed for up to 24 hours in all; this one has 4 h 0 min left',
          'D1: nor with a plain update');
-- The snooze runs out (moved to the past as postgres) and the engine opens it again.
update public.alerts set snoozed_until = now() - interval '1 second' where id = pg_temp.a('H');
select pg_temp.run('task_blocked', now());
select is(pg_temp.st('H'), 'open 86400', 'D1: the snooze ran out; open again, the time used stays');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('H', 'now() + interval ''1 hour''')),
          '22023: This alert has used all its snooze time (24 hours for the whole alert)',
          'D1: a snooze after one ran out: nothing is left of the cap');
select is(pg_temp.act(pg_temp.p(1), pg_temp.snooze('H', 'now() + interval ''1 minute''')),
          '22023: This alert has used all its snooze time (24 hours for the whole alert)', 'D1: the Founder too');
-- Waking early gives back the unused part.
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('M', 'now() + interval ''2 days''')), 'ok', 'D1: a medium alert snoozed for 2 days');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''wake'')', 'M')), 'ok', 'D1: woken at once');
select is(pg_temp.st('M'), 'open 0', 'D1: the unused 2 days are given back');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('M', 'now() + interval ''7 days''')), 'ok', 'D1: so 7 days are still there');
update public.alerts set snoozed_until = now() + interval '1 day' where id = pg_temp.a('M');   -- 6 days used
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Picking it up'')', 'M')), 'ok',
          'D1: "I''m on it" ends the snooze a day early');
select is(pg_temp.st('M'), 'acknowledged 518400', 'D1: 6 days used, 1 day given back');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('M', 'now() + interval ''1 day 1 second''')),
          '22023: Alerts can be snoozed for up to 7 days in all; this one has 24 h 0 min left', 'D1: a medium alert, the rest of its 7 days');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('M', 'now() + interval ''1 day''')), 'ok', 'D1: exactly the rest');

-- ================================================================ "I'm on it": the clock runs from acknowledged_at
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'N')), 'ok', 'ack: acknowledged');
update public.alerts set acknowledged_at = now() - interval '23 hours' where id = pg_temp.a('N');   -- clicked 23 hours ago
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''note'', ''Half way'')', 'N')), 'ok', 'ack: a note now');
select pg_temp.run('task_overdue', now() + interval '1 hour' - interval '1 second');
select is((select state::text from public.alerts where id = pg_temp.a('N')), 'acknowledged', 'ack: still on it one second before 24 hours');
select pg_temp.run('task_overdue', now() + interval '1 hour');
select is((select state::text from public.alerts where id = pg_temp.a('N')), 'open', 'ack: open again 24 hours after "I''m on it", although a note came an hour ago');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Again'')', 'N')), 'ok', 'ack: a new "I''m on it"');
select pg_temp.run('task_overdue', now() + interval '1 hour 1 second');
select is((select state::text from public.alerts where id = pg_temp.a('N')), 'open',
          'ack / 3d: a later "I''m on it" in the same episode does not restart the clock (round 3 said it did; D2 (a))');

-- ================================================================ Lows: waking an open alert, a malformed badge key
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''wake'')', 'H')), '22023: This alert is already open',
          'QA note 4: waking an open alert says so');
select is(pg_temp.act(pg_temp.p(7), pg_temp.q('select * from public.alert_act(%L, ''wake'')', 'H')), '42501: You cannot act on this alert',
          'and someone who may not act still gets the plain refusal');
select is(pg_temp.val(pg_temp.p(10), $q$select count(*)::text from public.alert_badges_for('[{"record_type": "task", "record_id": "d9400000-0000-4000-8000-000000000001"}, {"record_type": "task", "record_id": "------------------------------------"}, {"record_type": "task", "record_id": "zzzzzzzz-0000-4000-8000-000000000001"}]')$q$),
          '1', 'Info: alert_badges_for skips malformed ids instead of failing the call');

-- ================================================================ L-2: who an alert may be handed to
create function pg_temp.hand(n text, to_ int) returns text language sql stable as $$
  select format('select * from public.alert_act(%L, ''hand_over'', null, null, %L)', pg_temp.a(n), pg_temp.p(to_));
$$;
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('N', 12)), '22023: Lokesh T. cannot open this alert''s record, so it cannot be handed to them',
          'L-2: not to someone who cannot read the task');
update public.people set auth_user_id = null where id = pg_temp.p(13);
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('N', 13)), '22023: Hand the alert to someone who can sign in',
          'L-2 / I-7: not to someone without access');
select is(pg_temp.act(pg_temp.p(10), pg_temp.hand('N', 12)), '42501: new row violates row-level security policy for table "alerts"',
          'L-2: outside the caller''s reach the policy refuses first, and nothing is said about the person');
select is(pg_temp.act(pg_temp.p(1), pg_temp.hand('N', 3)), 'ok', 'L-2: to the unit head, who reads the task');

-- ================================================================ M-1 and M-2: a hand-over to a report (security P11)
-- task_review_waiting, reviewer Team Lead 09: level 1 is the Team Lead, and the reviewer leads the team, so
-- their manager 03. KG-9405 is handed by 09 to their report 10 before level 1; KG-9404 is not.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort,
                          submitted_at, created_at, updated_at)
values
  ('d9400000-0000-4000-8000-000000000004', 'KG-9404', 'Review', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
   pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 's', '2027-03-02 05:00+00', '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9400000-0000-4000-8000-000000000005', 'KG-9405', 'Review too', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
   pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 's', '2027-03-02 05:00+00', '2027-02-01 06:00+00', '2027-02-01 06:00+00');
select pg_temp.run('task_review_waiting', '2027-03-03 06:00+00');
insert into k select 'R', id from pg_temp.live('task_review_waiting:d9400000-0000-4000-8000-000000000005');
select is(pg_temp.act(pg_temp.p(9), pg_temp.hand('R', 10)), 'ok', 'M-1: the reviewer hands the alert to their report');
select pg_temp.run('task_review_waiting', '2027-03-05 06:01+00');
select is(pg_temp.esc('task_review_waiting:d9400000-0000-4000-8000-000000000004'), 'Level 1, owner Isha T., for: Chitra T.; told 1 of 1',
          'M-1: not handed over: level 1 reaches the reviewer''s manager');
select is(pg_temp.esc('task_review_waiting:d9400000-0000-4000-8000-000000000005'), 'Level 1, owner Jai T., for: Chitra T.; told 1 of 1',
          'M-1: handed to a report: level 1 still reaches the reviewer''s manager, not the person who handed it over');
select is((select right(owner_id::text, 2) || ' ' || right(rule_owner_id::text, 2) from public.alerts where id = pg_temp.a('R')), '10 09',
          'M-1: the owner a person chose, and the owner the rule names');
select is(pg_temp.act(pg_temp.p(9), pg_temp.snooze('R', 'now() + interval ''1 hour''')),
          '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze',
          'M-2: the person who handed it over cannot snooze it once escalated');
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('R', 'now() + interval ''1 hour''')),
          '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze',
          'M-2: nor the current owner');
select is(pg_temp.act(pg_temp.p(3), pg_temp.snooze('R', 'now() + interval ''1 hour''')), 'ok', 'M-2: the person the ladder reached can');
select is(pg_temp.act(pg_temp.p(2), pg_temp.snooze('R', 'now() + interval ''2 hours''')), 'ok', 'M-2: and the top can');
-- 3d, D2 (b): "I'm on it" once escalated follows the same rule (R is snoozed by the Business Head now).
insert into k select 'Q', id from pg_temp.live('task_review_waiting:d9400000-0000-4000-8000-000000000004');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'R')),
          '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it',
          '3d D2 (b): once escalated, the owner cannot say "I''m on it"');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'R')),
          '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it',
          '3d D2 (b): nor the person who handed it over');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'Q')),
          '42501: This alert was escalated, so the person it was escalated to (or above) says who is on it',
          '3d D2 (b): nor the owner of an alert nobody handed over');
select is(pg_temp.act(pg_temp.p(3), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Taking it'')', 'R')), 'ok',
          '3d D2 (b): the person the ladder reached can');
select is(pg_temp.act(pg_temp.p(1), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Taking it'')', 'Q')), 'ok',
          '3d D2 (b): and the top can');

-- ================================================================ QA notes 2 and 6: who level 1 of task_overdue is, and "no login yet"
-- KG-9406 belongs to the talent department (lead 12) but is assigned to 10 (manager 09): level 1 is the
-- department's Team Lead. The Business Head has no login, so level 3 tells 2 of 3 and says why.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at)
values
  ('d9400000-0000-4000-8000-000000000006', 'KG-9406', 'Talent task', pg_temp.dept('talent'), pg_temp.p(12), pg_temp.p(10),
   'in_progress', '2027-03-03 06:00+00', 's', '2027-02-01 06:00+00', '2027-02-01 06:00+00');
select pg_temp.run('task_overdue', '2027-03-03 06:00:01+00');
select pg_temp.run('task_overdue', '2027-03-06 06:00:01+00');
select is(pg_temp.esc('task_overdue:d9400000-0000-4000-8000-000000000006'), 'Level 1, owner Jai T., for: Lokesh T.; told 1 of 1',
          'QA note 6: task_overdue level 1 is the department''s Team Lead, not the assignee''s manager');
update public.people set auth_user_id = null where id = pg_temp.p(2);
update public.departments set lead_person_id = null where code = 'talent';
select pg_temp.run('task_overdue', '2027-03-10 06:00:01+00');
select is(pg_temp.esc('task_overdue:d9400000-0000-4000-8000-000000000006'),
          'Level 3, owner Jai T., for: Asha T., Bharat T.; told 1 of 2 (Bharat T. has no login yet)',
          'QA note 2: the event says who has no login yet, not that they cannot see it');
update public.people set auth_user_id = id where id = pg_temp.p(2);
-- With no lead in talent (set above), the team_lead target falls back to the owner's manager.
select is((select array_to_string(alerts.targets('{team_lead}', pg_temp.p(10), pg_temp.dept('talent')), ',')), pg_temp.p(9)::text,
          'QA note 6: with no Team Lead, the manager');

-- ================================================================ L-1: a restricted record (capacity_overload on person 12)
update public.departments set lead_person_id = pg_temp.p(12) where code = 'talent';
update public.people set capacity_points_per_week = 10 where id = pg_temp.p(12);
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at) values
  ('d9400000-0000-4000-8000-000000000021', 'KG-9421', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'xl', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9400000-0000-4000-8000-000000000022', 'KG-9422', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'm', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9400000-0000-4000-8000-000000000023', 'KG-9423', 'Load', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'm', '2027-02-20 06:00+00', '2027-02-20 06:00+00');
select pg_temp.run('capacity_overload', '2027-03-15 06:00+00');
select pg_temp.run('capacity_overload', '2027-03-22 06:00+00');
insert into k select 'C', id from pg_temp.live('capacity_overload:' || pg_temp.p(12));
select is(pg_temp.esc('capacity_overload:' || pg_temp.p(12)),
          'Level 2, owner Kavya T., for: Dev T.; told 1 of 1',
          'L-1 / 3b: a person record: the Operations Head is reached and told');
select is((select n.link_path || ' ' || n.link_query || ' ' || coalesce(n.record_type, '-') || ' ' || coalesce(n.record_id::text, '-')
                  || ' ' || n.title || ' / ' || n.body
           from public.notifications n where n.alert_id = pg_temp.a('C') and n.recipient_id = pg_temp.p(4)),
          '/inbox alert=' || pg_temp.a('C') || ' - - Escalated: ' || (select title from public.alerts where id = pg_temp.a('C'))
          || ' / ' || (select detail from public.alerts where id = pg_temp.a('C')),
          '3b: generically: the alert''s own text, no record, and a link that opens the alert in the inbox');
select is(pg_temp.val(pg_temp.p(4), pg_temp.q('select count(*)::text from public.alerts where id = %L', 'C')), '1',
          'L-1: the Operations Head still sees the alert row');
select is(pg_temp.val(pg_temp.p(4), pg_temp.q('select public.can_see_thread_record(''alert'', %L, null)::text', 'C')), 'false',
          'L-1: but not the remarks on it');
select is(pg_temp.val(pg_temp.p(11), pg_temp.q('select public.can_see_thread_record(''alert'', %L, null)::text', 'C')), 'true',
          'L-1: the owner reads them');
-- A notification about a remark on this alert (the remark check, unchanged) still leaves the OH out.
select is(threads.notify('remark_reply', 'reply', array[pg_temp.p(4)], null, 'Reply', 'x', '/inbox', null,
                         'alert', pg_temp.a('C')), 0,
          '3b: notifications about the alert''s remarks keep the remark check (the Operations Head is not told)');
-- An unrestricted record reached the same way: the remarks are readable (blocker_unowned, level 2 to 04).
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, rule_owner_id, severity,
                           title, detail, link_path, state, escalation_level, first_seen_at, last_seen_at)
values ('a1940000-0000-4000-8000-000000000001', 'blocker_unowned', 'round3:blocker', 'blocker', gen_random_uuid(),
        pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(9), 'medium', 't', 'd', '/', 'open', 2, now(), now());
select is(pg_temp.val(pg_temp.p(4), $q$select public.can_see_thread_record('alert', 'a1940000-0000-4000-8000-000000000001', null)::text$q$), 'true',
          'L-1: an unrestricted record: the person reached reads the remarks');

-- ================================================================ L-4 and I-5
select ok((select qual from pg_policies where schemaname = 'public' and tablename = 'alerts' and policyname = 'alerts_select')
          ~ 'escalation_level > 0\) AND', 'L-4: alerts_select asks for the reached branch only above level 0');
select is((select pg_get_constraintdef(oid) from pg_constraint
           where conrelid = 'public.alerts'::regclass and conname = 'alerts_escalation_level_check'),
          'CHECK (((escalation_level >= 0) AND (escalation_level <= 3)))', 'I-5: escalation_level has a check constraint');
select throws_ok($$ update public.alerts set escalation_level = 4 where dedupe_key = 'round3:blocker' $$, '23514', null,
                 'I-5: escalation_level is 0 to 3, for the engine too');

-- ================================================================ QA note 4: the remark_overdue link
select ok(not exists (select 1 from alerts.rule_remark_overdue('2030-01-01 00:00+00') x
                     where x.link_path <> '/inbox' or x.link_query <> 'thread=' || x.record_id),
          'QA note 4: remark_overdue alerts link to /inbox?thread=<id>, never to the record''s page (05 checks a planted case)');

-- ================================================================ D-3 (P1-T04b QA): who and when are the database's
-- An open level-0 alert owned by 10 (blocker_unowned, a blocker record).
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, rule_owner_id, severity,
                           title, detail, link_path, state, escalation_level, first_seen_at, last_seen_at)
values ('a1940000-0000-4000-8000-000000000002', 'blocker_unowned', 'round3:d3', 'blocker', gen_random_uuid(),
        pg_temp.dept('social_media'), pg_temp.p(10), pg_temp.p(10), 'medium', 't', 'd', '/', 'open', 0, now(), now());
insert into k values ('D', 'a1940000-0000-4000-8000-000000000002');
create function pg_temp.who(n text) returns text language sql stable as $$
  select a.state::text || ' ' || (a.acknowledged_by is not distinct from pg_temp.p(10))::text || ' '
         || (a.acknowledged_at is not distinct from now())::text || ' '
         || (a.resolved_by is not distinct from case when a.state = 'resolved' then pg_temp.p(10) end)::text || ' '
         || (a.resolved_at is not distinct from case when a.state = 'resolved' then now() end)::text
  from public.alerts a where a.id = pg_temp.a(n);
$$;
select is((select string_agg(c || ' ' || has_column_privilege('authenticated', 'public.alerts', c, 'UPDATE')::text, ', ' order by c)
           from unnest('{acknowledged_at,acknowledged_by,resolved_at,resolved_by}'::text[]) c),
          'acknowledged_at false, acknowledged_by false, resolved_at false, resolved_by false',
          'D-3: no column grant lets a person write who acknowledged or resolved an alert, or when');
select ok(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set acknowledged_by = ''a0000000-0000-4000-8000-000000000013'' where id = %L', 'D'))
          like '42501: permission denied%', 'D-3: a plain write of acknowledged_by is refused by the grants');
-- Should a later grant open these columns, the guard still refuses (the grant is rolled back with the test).
grant update (acknowledged_by, acknowledged_at, resolved_by, resolved_at) on public.alerts to authenticated;
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''acknowledged'', ack_note = ''On it'', acknowledged_by = ''a0000000-0000-4000-8000-000000000013'' where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: an ack naming someone else is refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''acknowledged'', ack_note = ''On it'', acknowledged_at = now() - interval ''1 day'' where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: an ack with a typed time is refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'D')), 'ok',
          'D-3: a plain ack');
select is(pg_temp.who('D'), 'acknowledged true true true true', 'D-3: the database records the caller and now()');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set acknowledged_by = ''a0000000-0000-4000-8000-000000000013'' where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: nor rewritten afterwards');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set acknowledged_at = null where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: nor its time cleared');
update public.alert_rules set manual_resolve = true where code = 'blocker_unowned';
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''resolved'', resolution_note = ''Fixed'', resolved_by = ''a0000000-0000-4000-8000-000000000013'' where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: a resolve naming someone else is refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('update public.alerts set state = ''resolved'', resolution_note = ''Fixed'', resolved_at = now() - interval ''1 day'' where id = %L', 'D')),
          '42501: Who acknowledged or resolved an alert, and when, is recorded by the database',
          'D-3: a resolve with a typed time is refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'', ''Fixed'')', 'D')), 'ok',
          'D-3: a plain resolve (a manual-resolve rule)');
select is(pg_temp.who('D'), 'resolved true true true true', 'D-3: the database records who resolved it and when');
revoke update (acknowledged_by, acknowledged_at, resolved_by, resolved_at) on public.alerts from authenticated;

-- ================================================================ 3d: wake + "I'm on it" twice in a day; a snooze cut by severity
-- KG-9409 (medium, task_overdue, owner 10) for the reviewer's scenario; KG-9407 and KG-9408 for the snooze
-- cut: both medium now, high once three days late (tl_after_days).
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at) values
  ('d9400000-0000-4000-8000-000000000009', 'KG-9409', 'Held off', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
   'in_progress', now() - interval '1 hour', 's', now() - interval '20 days', now() - interval '20 days'),
  ('d9400000-0000-4000-8000-000000000007', 'KG-9407', 'Late, long snooze', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
   'in_progress', now() - interval '1 hour', 's', now() - interval '20 days', now() - interval '20 days'),
  ('d9400000-0000-4000-8000-000000000008', 'KG-9408', 'Late, short snooze', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
   'in_progress', now() - interval '3 days' + interval '1 hour', 's', now() - interval '20 days', now() - interval '20 days');
select pg_temp.run('task_overdue', now());
insert into k select 'W', id from pg_temp.live('task_overdue:d9400000-0000-4000-8000-000000000009');
insert into k select 'S7', id from pg_temp.live('task_overdue:d9400000-0000-4000-8000-000000000007');
insert into k select 'S8', id from pg_temp.live('task_overdue:d9400000-0000-4000-8000-000000000008');
-- The snooze cut (checked below, after the runs W needs): S7 snoozed for 5 days, S8 for 2 days, both while medium.
select is(pg_temp.act(pg_temp.p(10), pg_temp.snooze('S7', 'now() + interval ''5 days''')) || ' '
          || pg_temp.act(pg_temp.p(10), pg_temp.snooze('S8', 'now() + interval ''2 days''')), 'ok ok', '3d: two medium alerts snoozed');
create function pg_temp.ack(p int, n text, note text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('select * from public.alert_act(%L, ''acknowledge'', %L)', pg_temp.a(n), note));
$$;
create function pg_temp.wake(p int, n text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('select * from public.alert_act(%L, ''wake'')', pg_temp.a(n)));
$$;
select is(pg_temp.ack(10, 'W', 'On it'), 'ok', '3d D2 (a): the owner says "I''m on it"');
update public.alerts set acknowledged_at = now() - interval '23 hours' where id = pg_temp.a('W');   -- clicked 23 hours ago
select is(pg_temp.wake(10, 'W') || ' ' || pg_temp.ack(10, 'W', 'Still on it') || ' ' || pg_temp.wake(10, 'W') || ' '
          || pg_temp.ack(10, 'W', 'Still on it, really'), 'ok ok ok ok',
          '3d D2 (a): wake and "I''m on it" again, twice in a day');
select is((select (acknowledged_at = now() - interval '23 hours')::text || ' ' || state from public.alerts where id = pg_temp.a('W')),
          'true acknowledged', '3d D2 (a): the window still runs from the first "I''m on it"');
select pg_temp.run('task_overdue', now() + interval '1 hour' - interval '1 second');
select is((select state::text from public.alerts where id = pg_temp.a('W')), 'acknowledged', '3d D2 (a): on hold one second before 24 hours');
select pg_temp.run('task_overdue', now() + interval '1 hour');
select is((select state::text from public.alerts where id = pg_temp.a('W')), 'open',
          '3d D2 (a): open again 24 hours after the first "I''m on it", whatever came after');
select is(pg_temp.ack(10, 'W', 'Once more'), 'ok', '3d D2 (a): "I''m on it" is still allowed');
select pg_temp.run('task_overdue', now() + interval '1 hour 1 second');
select is((select state::text from public.alerts where id = pg_temp.a('W')), 'open', '3d D2 (a): but it holds nothing: the episode''s 24 hours are used');

-- An hour on (W's runs above), S8 is three days late (high): its 2 days were cut to the 24 hours a high alert allows.
select is((select severity || ' ' || state || ' ' || snooze_seconds || ' ' || (snoozed_until = now() + interval '1 day')::text
           from public.alerts where id = pg_temp.a('S8')), 'high snoozed 86400 true',
          '3d: severity up during a snooze: the snooze ends when the 24 hours in all run out');
select is((select e.note from public.alert_events e where e.alert_id = pg_temp.a('S8') and e.kind = 'snoozed' and e.actor_id is null),
          'Now high: the snooze is cut to the 24 hours in all that high alerts allow', '3d: and the history says so');
select is((select severity || ' ' || state || ' ' || snooze_seconds from public.alerts where id = pg_temp.a('S7')), 'medium snoozed 432000',
          '3d: still medium: the snooze stands');
-- Three days on, S7 is high too: 5 days granted, 4 days over the 24 hours, so it ended a day ago.
select pg_temp.run('task_overdue', now() + interval '3 days');
select is((select severity || ' ' || state || ' ' || snooze_seconds from public.alerts where id = pg_temp.a('S7')), 'high open 86400',
          '3d: nothing left of the 24 hours: open at once');

select * from finish();
rollback;
