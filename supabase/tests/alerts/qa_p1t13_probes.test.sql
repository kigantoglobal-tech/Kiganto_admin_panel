-- QA P1-T13 (independent cases, not the builder's): the 11 work rules at their exact thresholds, with
-- holidays and per-person working days through the work.* helpers; dedupe, refresh, auto-resolve, reopen
-- after an ended snooze and a stale "I'm on it"; ladder timing at every level and who is told ("told n of
-- m"); the Operations Head sees but cannot act; manual_resolve; alert_auto_resolved only for high and
-- critical; snooze caps (N10); the lifecycle guard and column grants; alert_rules values; hidden text;
-- alert_badges_for and alert_rules_overview per role.
--
-- Calendar: March 2027 (Mon 1 Mar). IST = UTC + 5:30; the working day is 09:30-18:30 IST = 04:00-13:00 UTC.
-- Holidays planted here: Fri 5 Mar and Tue 9 Mar. 09 Isha (Team Lead, social media) works Mon to Fri;
-- 12 Lokesh works Mon to Fri; everyone else the company default, Mon to Sat.
-- People (seed): 01 founder, 02 bh, 03 dmh (agency unit head), 04 oh, 05 hos, 07 sales ops, 09 tl, 10 emp
-- (manager 09), 11 hr, 12 talent (manager 11, leads talent), 13 finance, 14 portal admin.
begin;
select plan(199);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('daily_update_cutoff', '"19:00"'),
  ('daily_update_reminder', '"18:00"')) v(key, value) where s.key = v.key;

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
-- As that person, kept: 'ok' or "<sqlstate>: <message>".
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
-- As that person, always undone: the row count, or the sqlstate.
create function pg_temp.try(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'QA001', message = n::text;
  exception
    when sqlstate 'QA001' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One value read as that person.
create function pg_temp.see(p uuid, q text) returns text language plpgsql as $$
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
create function pg_temp.last(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = k order by first_seen_at desc, created_at desc limit 1;
$$;
create function pg_temp.lvl(k text) returns int language sql stable as $$
  select escalation_level from pg_temp.live(k);
$$;
create function pg_temp.n(k text) returns int language sql stable as $$
  select count(*)::int from public.alerts where dedupe_key = k;
$$;
-- Who was told about a key's alerts, for one kind: the recipients' numbers in order.
create function pg_temp.told(p_key text, p_kind text) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2), ',' order by right(n.recipient_id::text, 2)), '')
  from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = p_key and n.kind = p_kind;
$$;
create function pg_temp.esc(k text, lvl int) returns text language sql stable as $$
  select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
  where a.dedupe_key = k and e.kind = 'escalated' and e.note like 'Level ' || lvl || ',%' order by e.at desc limit 1;
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, r);
$$;
create function pg_temp.k(rule text, id text) returns text language sql immutable as $$
  select rule || ':' || id;
$$;

-- Quiet seed: seeded tasks closed (and finished long ago), only 09, 10 and 12 owe daily updates.
update public.tasks set status = 'closed' where key like 'KG-10__';
update public.people set daily_update_required = (id in (pg_temp.p(10), pg_temp.p(12)));
update public.people set working_days = '{1,2,3,4,5}' where id in (pg_temp.p(9), pg_temp.p(12));
insert into public.holidays (day, name) values ('2027-03-05', 'QA holiday Fri'), ('2027-03-09', 'QA holiday Tue')
on conflict (day) do nothing;

-- The helpers agree with the hand-worked calendar used below.
select is(work.add_working_hours('2027-03-04 12:00+00', 9, pg_temp.p(9)), '2027-03-08 12:00+00'::timestamptz,
          'calendar: Thu 17:30 IST + 1 working day for 09 (Mon-Fri, Fri holiday) = Mon 17:30 IST');
select is(work.add_working_hours('2027-03-04 12:00+00', 9, pg_temp.p(13)), '2027-03-06 12:00+00'::timestamptz,
          'calendar: the same for 13 (Mon-Sat) = Sat 17:30 IST');

-- Fixtures. Every free-text field carries the marker QAHIDDEN, which no alert may repeat (I-1).
insert into public.tasks (id, key, title, description, department_id, assigned_by, assignee_id, reviewer_id, status,
                          due_at, effort, submitted_at, created_at, updated_at)
values
  ('d9130000-0000-4000-8000-000000000001', 'KG-9131', 'QAHIDDEN overdue one', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', '2027-03-03 06:00+00', 's', null, '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9130000-0000-4000-8000-000000000002', 'KG-9132', 'QAHIDDEN overdue two', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', '2027-03-03 06:00+00', 's', null, '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9130000-0000-4000-8000-000000000003', 'KG-9133', 'QAHIDDEN blocked', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'blocked', '2027-06-01 06:00+00', 's', null, '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9130000-0000-4000-8000-000000000004', 'KG-9134', 'QAHIDDEN review 09', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'submitted', '2027-06-01 06:00+00', 's', '2027-03-04 12:00+00', '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9130000-0000-4000-8000-000000000005', 'KG-9135', 'QAHIDDEN review 13', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(13), 'submitted', '2027-06-01 06:00+00', 's', '2027-03-04 12:00+00', '2027-02-01 06:00+00', '2027-02-01 06:00+00'),
  ('d9130000-0000-4000-8000-000000000006', 'KG-9136', 'QAHIDDEN blocker host', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9),
   pg_temp.p(10), pg_temp.p(9), 'in_progress', '2027-06-01 06:00+00', 's', null, '2027-02-01 06:00+00', '2027-02-01 06:00+00');
insert into public.task_events (task_id, kind, from_value, to_value, at, note) values
  ('d9130000-0000-4000-8000-000000000003', 'status', 'in_progress', 'blocked', '2027-03-01 06:00+00', 'QAHIDDEN');

-- ============================================================== task_overdue (due Wed 3 Mar 06:00 UTC)
select pg_temp.run('task_overdue', '2027-03-03 06:00:00+00');
select ok((pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000001')).id is null, 'task_overdue: not at the due time itself');
select pg_temp.run('task_overdue', '2027-03-03 06:00:01+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) || ' ' || escalation_level
           from pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000001')), 'open medium 10 0',
          'task_overdue: one second past due, open, medium, owner the assignee, level 0');
select is(pg_temp.told('task_overdue:d9130000-0000-4000-8000-000000000001', 'alert_raised'), '10', 'task_overdue: only the owner is told at open');
select is((select priority::text from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'task_overdue:d9130000-0000-4000-8000-000000000001'), 'normal', 'task_overdue: medium is told at normal priority');
-- The medium one clears quietly.
update public.tasks set status = 'cancelled' where id = 'd9130000-0000-4000-8000-000000000002';
select pg_temp.run('task_overdue', '2027-03-04 06:00+00');
select is((pg_temp.last('task_overdue:d9130000-0000-4000-8000-000000000002')).state::text, 'auto_resolved', 'task_overdue: cancelled, cleared');
select is(pg_temp.told('task_overdue:d9130000-0000-4000-8000-000000000002', 'alert_auto_resolved'), '', 'task_overdue: a medium clear tells nobody');
select pg_temp.run('task_overdue', '2027-03-06 05:59:59+00');
select is((pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000001')).severity::text, 'medium', 'task_overdue: medium until 3 days late');
select pg_temp.run('task_overdue', '2027-03-06 06:00:00+00');
select is((select severity || ' ' || escalation_level from pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000001')), 'high 0',
          'task_overdue: high at exactly 3 days late; the manager step (72 h after first seen) is one second away');
select pg_temp.run('task_overdue', '2027-03-06 06:00:01+00');
select is(pg_temp.lvl('task_overdue:d9130000-0000-4000-8000-000000000001'), 1, 'task_overdue: level 1 at 72 h after first seen');
select is(pg_temp.esc('task_overdue:d9130000-0000-4000-8000-000000000001', 1), 'Level 1, owner Jai T., for: Isha T.; told 1 of 1',
          'task_overdue: level 1 is for the manager, who is told');
select is(pg_temp.told('task_overdue:d9130000-0000-4000-8000-000000000001', 'alert_escalated'), '09', 'task_overdue: alert_escalated to 09 only');
select pg_temp.run('task_overdue', '2027-03-10 06:00:00+00');
select is(pg_temp.lvl('task_overdue:d9130000-0000-4000-8000-000000000001'), 1, 'task_overdue: still level 1 one second before 168 h');
select pg_temp.run('task_overdue', '2027-03-10 06:00:01+00');
select is((select escalation_level || ' ' || right(owner_id::text, 2) from pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000001')), '3 10',
          'task_overdue: level 3 at 168 h, the owner stays');
select is(pg_temp.esc('task_overdue:d9130000-0000-4000-8000-000000000001', 3), 'Level 3, owner Jai T., for: Asha T., Bharat T.; told 2 of 2',
          'task_overdue: level 3 is for the Business Head and the Founder, both told');
select is(pg_temp.told('task_overdue:d9130000-0000-4000-8000-000000000001', 'alert_escalated'), '01,02,09', 'task_overdue: the told list matches the events');
select is(pg_temp.n('task_overdue:d9130000-0000-4000-8000-000000000001'), 1, 'task_overdue: one episode across 7 runs (dedupe)');
update public.tasks set due_at = '2027-03-20 06:00+00' where id = 'd9130000-0000-4000-8000-000000000001';
select pg_temp.run('task_overdue', '2027-03-10 06:15+00');
select is((select state || ' | ' || resolution_note || ' | ' || coalesce(resolved_by::text, 'engine')
           from pg_temp.last('task_overdue:d9130000-0000-4000-8000-000000000001')),
          'auto_resolved | Cleared: the task was approved, closed or cancelled, or its due date moved. | engine',
          'task_overdue: due date moved, auto-resolved by the engine with the clear note');
select is(pg_temp.told('task_overdue:d9130000-0000-4000-8000-000000000001', 'alert_auto_resolved'), '10',
          'task_overdue: a high clear tells the owner, and only the owner');
select is((select n.title || ' | ' || n.body from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.dedupe_key = 'task_overdue:d9130000-0000-4000-8000-000000000001' and n.kind = 'alert_auto_resolved'),
          'Cleared: Task overdue: KG-9131 | Cleared: the task was approved, closed or cancelled, or its due date moved.',
          'task_overdue: the clear notification says what cleared');

-- ============================================================== task_blocked (blocked since Mon 1 Mar 06:00 UTC)
select pg_temp.run('task_blocked', '2027-03-04 05:59:59+00');
select ok((pg_temp.live('task_blocked:d9130000-0000-4000-8000-000000000003')).id is null, 'task_blocked: not one second before 3 days');
select pg_temp.run('task_blocked', '2027-03-04 06:00:00+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) from pg_temp.live('task_blocked:d9130000-0000-4000-8000-000000000003')),
          'open high 10', 'task_blocked: at 3 days, open, high, owner the assignee');
select is(pg_temp.told('task_blocked:d9130000-0000-4000-8000-000000000003', 'alert_raised'), '09,10', 'task_blocked: the assignee and the Team Lead are told at open');
select pg_temp.run('task_blocked', '2027-03-04 06:15+00');
select is((select (last_seen_at = '2027-03-04 06:15+00')::text || ' ' || (first_seen_at = '2027-03-04 06:00+00')::text
           from pg_temp.live('task_blocked:d9130000-0000-4000-8000-000000000003')), 'true true', 'task_blocked: a refresh moves last_seen_at only');
select pg_temp.run('task_blocked', '2027-03-07 05:59:59+00');
select is(pg_temp.lvl('task_blocked:d9130000-0000-4000-8000-000000000003'), 0, 'task_blocked: level 0 one second before 72 h');
select pg_temp.run('task_blocked', '2027-03-07 06:00:00+00');
select is(pg_temp.esc('task_blocked:d9130000-0000-4000-8000-000000000003', 3), 'Level 3, owner Jai T., for: Bharat T.; told 1 of 1',
          'task_blocked: level 3 at 72 h, for the Business Head, told');
update public.tasks set status = 'in_progress' where id = 'd9130000-0000-4000-8000-000000000003';
select pg_temp.run('task_blocked', '2027-03-07 06:15+00');
select is((pg_temp.last('task_blocked:d9130000-0000-4000-8000-000000000003')).state::text, 'auto_resolved', 'task_blocked: unblocked, cleared');
select is(pg_temp.told('task_blocked:d9130000-0000-4000-8000-000000000003', 'alert_auto_resolved'), '10',
          'task_blocked: high, so the owner (not the Team Lead or the Business Head) is told it cleared');

-- ============================================================== task_review_waiting (submitted Thu 4 Mar 17:30 IST)
select pg_temp.run('task_review_waiting', '2027-03-06 11:59:59+00');
select ok((pg_temp.live('task_review_waiting:d9130000-0000-4000-8000-000000000005')).id is null, 'task_review_waiting: 13 (Mon-Sat): not one second before Sat 17:30 IST');
select pg_temp.run('task_review_waiting', '2027-03-06 12:00:00+00');
select is((select state || ' ' || right(owner_id::text, 2) from pg_temp.live('task_review_waiting:d9130000-0000-4000-8000-000000000005')), 'open 13',
          'task_review_waiting: 13: at one working day (the Friday holiday skipped), open for the reviewer');
select ok((pg_temp.live('task_review_waiting:d9130000-0000-4000-8000-000000000004')).id is null,
          'task_review_waiting: 09 (Mon-Fri): Saturday is not 09''s working day, nothing yet');
select pg_temp.run('task_review_waiting', '2027-03-08 11:59:59+00');
select ok((pg_temp.live('task_review_waiting:d9130000-0000-4000-8000-000000000004')).id is null, 'task_review_waiting: 09: not one second before Mon 17:30 IST');
select pg_temp.run('task_review_waiting', '2027-03-08 12:00:00+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) from pg_temp.live('task_review_waiting:d9130000-0000-4000-8000-000000000004')),
          'open medium 09', 'task_review_waiting: 09: at Mon 17:30 IST, open, medium');
-- Level 1 after 2 working days of 09 from Mon 17:30 IST: Mon 1 h, Tue holiday, Wed 9 h, Thu 8 h = Thu 17:30 IST.
select pg_temp.run('task_review_waiting', '2027-03-11 11:59:59+00');
select is(pg_temp.lvl('task_review_waiting:d9130000-0000-4000-8000-000000000004'), 0, 'task_review_waiting: level 0 one second before 2 working days (holiday skipped)');
select pg_temp.run('task_review_waiting', '2027-03-11 12:00:00+00');
select is(pg_temp.esc('task_review_waiting:d9130000-0000-4000-8000-000000000004', 1), 'Level 1, owner Isha T., for: Chitra T.; told 1 of 1',
          'task_review_waiting: level 1, the Team Lead step goes to the owner''s manager when the owner is the lead');
update public.tasks set status = 'changes_requested', reviewed_at = '2027-03-11 12:30+00'
where id in ('d9130000-0000-4000-8000-000000000004', 'd9130000-0000-4000-8000-000000000005');
select pg_temp.run('task_review_waiting', '2027-03-11 12:45+00');
select is((select string_agg(state::text, ',' order by dedupe_key) from public.alerts
           where dedupe_key in ('task_review_waiting:d9130000-0000-4000-8000-000000000004', 'task_review_waiting:d9130000-0000-4000-8000-000000000005')),
          'auto_resolved,auto_resolved', 'task_review_waiting: a review decision clears both');
select is(pg_temp.told('task_review_waiting:d9130000-0000-4000-8000-000000000004', 'alert_auto_resolved'), '', 'task_review_waiting: medium, cleared quietly');

-- ============================================================== daily_update_missing (cut-off 19:00 IST = 13:30 UTC)
create function pg_temp.du(n int, d text) returns text language sql immutable as $$
  select 'daily_update_missing:' || pg_temp.p(n) || ':' || d;
$$;
insert into public.daily_updates (person_id, work_date, completed, no_blocker, submitted_at)
values (pg_temp.p(10), '2027-03-03', 'QAHIDDEN done', true, '2027-03-03 12:00+00');
select pg_temp.run('daily_update_missing', '2027-03-04 13:29:59+00');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-04'))).id is null, 'daily_update_missing: not one second before the cut-off');
select pg_temp.run('daily_update_missing', '2027-03-04 13:30:00+00');
select is((select state || ' ' || severity || ' ' || record_type || ' ' || right(owner_id::text, 2) from pg_temp.live(pg_temp.du(10, '2027-03-04'))),
          'open low person 10', 'daily_update_missing: at the cut-off, open, low, for the person');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-03'))).id is null, 'daily_update_missing: not for a day with a submitted update');
select pg_temp.run('daily_update_missing', '2027-03-05 13:30+00');
select is((select count(*)::int from public.alerts where dedupe_key in (pg_temp.du(10, '2027-03-05'), pg_temp.du(12, '2027-03-05'))), 0,
          'daily_update_missing: nothing for the Friday holiday');
-- Level 1: the manager at 09:30 IST on 10's next working day after Thu 4 Mar: Fri is a holiday, so Sat 6 Mar 04:00 UTC.
select pg_temp.run('daily_update_missing', '2027-03-06 03:59:59+00');
select is(pg_temp.lvl(pg_temp.du(10, '2027-03-04')), 0, 'daily_update_missing: level 0 one second before Sat 09:30 IST');
select pg_temp.run('daily_update_missing', '2027-03-06 04:00:00+00');
select is(pg_temp.esc(pg_temp.du(10, '2027-03-04'), 1), 'Level 1, owner Jai T., for: Isha T.; told 1 of 1',
          'daily_update_missing: level 1 at 09:30 on the next working day after the holiday, the manager told');
select pg_temp.run('daily_update_missing', '2027-03-06 13:30+00');
select is((select ((pg_temp.live(pg_temp.du(10, '2027-03-06'))).id is not null)::text || ' ' || ((pg_temp.live(pg_temp.du(12, '2027-03-06'))).id is not null)::text),
          'true false', 'daily_update_missing: Saturday owed by 10 (Mon-Sat), not by 12 (Mon-Fri)');
select is((select count(*)::int from public.alerts where dedupe_key = pg_temp.du(12, '2027-03-04')), 1, 'daily_update_missing: 12 owes Thursday');
insert into public.daily_updates (person_id, work_date, completed, no_blocker, submitted_at)
values (pg_temp.p(10), '2027-03-04', 'QAHIDDEN late', true, '2027-03-06 14:00+00');
insert into public.leave_requests (person_id, from_date, to_date, kind, reason, status)
values (pg_temp.p(10), '2027-03-06', '2027-03-06', 'casual', 'QAHIDDEN', 'approved');
select pg_temp.run('daily_update_missing', '2027-03-06 14:15+00');
select is((select (pg_temp.last(pg_temp.du(10, '2027-03-04'))).state::text || ' ' || (pg_temp.last(pg_temp.du(10, '2027-03-06'))).state::text),
          'auto_resolved auto_resolved', 'daily_update_missing: submitted late clears; approved leave clears');
select is(pg_temp.told(pg_temp.du(10, '2027-03-04'), 'alert_auto_resolved'), '', 'daily_update_missing: low, cleared quietly');

-- ============================================================== weekly_summary_missing (due Mon 8 Mar 11:00 IST = 05:30 UTC)
create function pg_temp.wk() returns text language sql stable as $$
  select 'weekly_summary_missing:' || pg_temp.dept('social_media') || ':2027-03-08';
$$;
select pg_temp.run('weekly_summary_missing', '2027-03-08 05:29:59+00');
select ok((pg_temp.live(pg_temp.wk())).id is null, 'weekly_summary_missing: not one second before Monday 11:00 IST');
select pg_temp.run('weekly_summary_missing', '2027-03-08 05:30:00+00');
select is((select state || ' ' || record_type || ' ' || right(owner_id::text, 2) from pg_temp.live(pg_temp.wk())), 'open department 09',
          'weekly_summary_missing: at 11:00, open, for the Team Lead');
select is((select count(*)::int from public.alerts where rule_code = 'weekly_summary_missing'), 1,
          'weekly_summary_missing: only the department led by a Team Lead');
-- Level 2 after 1 working day of 09 from Mon 11:00 IST: Mon 7.5 h, Tue holiday, Wed 1.5 h = Wed 11:00 IST.
select pg_temp.run('weekly_summary_missing', '2027-03-10 05:29:59+00');
select is(pg_temp.lvl(pg_temp.wk()), 0, 'weekly_summary_missing: level 0 one second before a working day (Tuesday holiday)');
select pg_temp.run('weekly_summary_missing', '2027-03-10 05:30:00+00');
select is(pg_temp.esc(pg_temp.wk(), 2), 'Level 2, owner Isha T., for: Chitra T.; told 1 of 1', 'weekly_summary_missing: level 2, the unit head told');
-- Level 3 after 2 working days: Mon 7.5, Wed 9, Thu 1.5 = Thu 11:00 IST.
select pg_temp.run('weekly_summary_missing', '2027-03-11 05:29:59+00');
select is(pg_temp.lvl(pg_temp.wk()), 2, 'weekly_summary_missing: level 2 one second before 2 working days');
select pg_temp.run('weekly_summary_missing', '2027-03-11 05:30:00+00');
select is(pg_temp.esc(pg_temp.wk(), 3), 'Level 3, owner Isha T., for: Bharat T.; told 1 of 1', 'weekly_summary_missing: level 3, the Business Head told');
insert into public.department_summaries (department_id, week_start, submitted_by, milestones, submitted_at)
values (pg_temp.dept('social_media'), '2027-03-08', pg_temp.p(9), 'QAHIDDEN', '2027-03-11 06:00+00');
select pg_temp.run('weekly_summary_missing', '2027-03-11 06:15+00');
select is((pg_temp.last(pg_temp.wk())).state::text, 'auto_resolved', 'weekly_summary_missing: submitted, cleared');

-- ============================================================== blocker_unowned (raised Tue 2 Mar 06:00 UTC)
insert into public.blockers (id, task_id, raised_by, owner_id, impact, next_action, review_on, status, created_at) values
  ('b9130000-0000-4000-8000-000000000001', 'd9130000-0000-4000-8000-000000000006', pg_temp.p(10), null, 'QAHIDDEN impact',
   'QAHIDDEN next', null, 'open', '2027-03-02 06:00+00');
select pg_temp.run('blocker_unowned', '2027-03-03 05:59:59+00');
select ok((pg_temp.live('blocker_unowned:b9130000-0000-4000-8000-000000000001')).id is null, 'blocker_unowned: not one second before 24 hours');
select pg_temp.run('blocker_unowned', '2027-03-03 06:00:00+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) from pg_temp.live('blocker_unowned:b9130000-0000-4000-8000-000000000001')),
          'open medium 09', 'blocker_unowned: at 24 hours, open, for the task department''s Team Lead');
create temp table qa_ids (n text primary key, id uuid) on commit drop;
grant select on qa_ids to authenticated;
insert into qa_ids select 'blk', id from pg_temp.live('blocker_unowned:b9130000-0000-4000-8000-000000000001');
create function pg_temp.q(f text, n text) returns text language sql stable as $$
  select format(f, (select id from qa_ids where qa_ids.n = $2));
$$;
select is(pg_temp.see(pg_temp.p(4), pg_temp.q('select count(*) from public.alerts where id = %L', 'blk')), '1',
          'blocker_unowned: the Operations Head, who oversees the department (Q-35), reads it at level 0');
-- Level 2 after 1 working day of 09 from Wed 11:30 IST: Wed 7 h, Thu 2 h = Thu 11:30 IST = 06:00 UTC.
select pg_temp.run('blocker_unowned', '2027-03-04 05:59:59+00');
select is(pg_temp.lvl('blocker_unowned:b9130000-0000-4000-8000-000000000001'), 0, 'blocker_unowned: level 0 one second before a working day');
select pg_temp.run('blocker_unowned', '2027-03-04 06:00:00+00');
select is(pg_temp.esc('blocker_unowned:b9130000-0000-4000-8000-000000000001', 2), 'Level 2, owner Isha T., for: Dev T.; told 1 of 1',
          'blocker_unowned: level 2 for the Operations Head, who is told');
select is(pg_temp.told('blocker_unowned:b9130000-0000-4000-8000-000000000001', 'alert_escalated'), '04', 'blocker_unowned: the notification went to 04');
select is(pg_temp.see(pg_temp.p(4), pg_temp.q('select count(*) from public.alerts where id = %L', 'blk')), '1',
          'blocker_unowned: once reached, the Operations Head sees the alert');
select ok(pg_temp.see(pg_temp.p(4), pg_temp.q('select count(*) from public.alert_events where alert_id = %L', 'blk'))::int >= 2,
          'blocker_unowned: and its history');
select is(pg_temp.see(pg_temp.p(4), pg_temp.q('select count(*) from public.alert_badges_for(jsonb_build_array(jsonb_build_object(''record_type'', ''blocker'', ''record_id'', ''b9130000-0000-4000-8000-000000000001'')))', 'blk')), '1',
          'blocker_unowned: and the badge');
select is(pg_temp.act(pg_temp.p(4), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''On it'')', 'blk')),
          '42501: You cannot act on this alert', 'blocker_unowned: the Operations Head cannot acknowledge');
select is(pg_temp.act(pg_temp.p(4), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''1 hour'')', 'blk')),
          '42501: You cannot act on this alert', 'blocker_unowned: nor snooze');
select is(pg_temp.act(pg_temp.p(4), pg_temp.q('select * from public.alert_act(%L, ''hand_over'', null, null, ''a0000000-0000-4000-8000-000000000004'')', 'blk')),
          '42501: You cannot act on this alert', 'blocker_unowned: nor take it over');
select is(pg_temp.try(pg_temp.p(4), pg_temp.q('update public.alerts set ack_note = ''x'' where id = %L', 'blk')), '0',
          'blocker_unowned: a plain update by the Operations Head changes no row');
select is(pg_temp.see(pg_temp.p(7), pg_temp.q('select count(*) from public.alerts where id = %L', 'blk')), '0',
          'blocker_unowned: someone the ladder did not name still sees nothing');
update public.blockers set owner_id = pg_temp.p(9), review_on = '2027-03-08' where id = 'b9130000-0000-4000-8000-000000000001';
select pg_temp.run('blocker_unowned', '2027-03-04 09:00+00');
select is((pg_temp.last('blocker_unowned:b9130000-0000-4000-8000-000000000001')).state::text, 'auto_resolved', 'blocker_unowned: complete, cleared');
select is(pg_temp.told('blocker_unowned:b9130000-0000-4000-8000-000000000001', 'alert_auto_resolved'), '', 'blocker_unowned: medium, cleared quietly');

-- ============================================================== handoff_not_accepted
-- H1 asked Thu 4 Mar 15:30 IST, due 31 Mar: one working day of 09 = Thu 3 h, Fri holiday, Mon 6 h = Mon 15:30 IST.
-- H2 asked the same time, due Thu 4 Mar: past due from Fri 00:00 IST = Thu 18:30 UTC.
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, created_at) values
  ('e9130000-0000-4000-8000-000000000001', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-31', 'requested', '2027-03-04 10:00+00'),
  ('e9130000-0000-4000-8000-000000000002', pg_temp.dept('sales'), pg_temp.dept('social_media'), pg_temp.p(5), '2027-03-04', 'requested', '2027-03-04 10:00+00');
select pg_temp.run('handoff_not_accepted', '2027-03-04 18:29:59+00');
select is((select count(*)::int from public.alerts where rule_code = 'handoff_not_accepted' and record_id::text like 'e9130000%'), 0,
          'handoff_not_accepted: nothing on its due day');
select pg_temp.run('handoff_not_accepted', '2027-03-04 18:30:00+00');
select is((select string_agg(right(dedupe_key, 1), ',') from public.alerts where rule_code = 'handoff_not_accepted' and record_id::text like 'e9130000%'), '2',
          'handoff_not_accepted: past due from midnight IST (H2 only)');
select pg_temp.run('handoff_not_accepted', '2027-03-08 09:59:59+00');
select ok((pg_temp.live('handoff_not_accepted:e9130000-0000-4000-8000-000000000001')).id is null, 'handoff_not_accepted: H1 not one second before one working day');
select pg_temp.run('handoff_not_accepted', '2027-03-08 10:00:00+00');
select is((select state || ' ' || right(owner_id::text, 2) from pg_temp.live('handoff_not_accepted:e9130000-0000-4000-8000-000000000001')), 'open 09',
          'handoff_not_accepted: H1 at one working day (holiday and weekend skipped), for the receiving Team Lead');
-- Level 2 after 1 working day of 09 from Mon 15:30 IST: Mon 3 h, Tue holiday, Wed 6 h = Wed 15:30 IST = 10:00 UTC.
select pg_temp.run('handoff_not_accepted', '2027-03-10 09:59:59+00');
select is(pg_temp.lvl('handoff_not_accepted:e9130000-0000-4000-8000-000000000001'), 0, 'handoff_not_accepted: level 0 one second before');
select pg_temp.run('handoff_not_accepted', '2027-03-10 10:00:00+00');
select is(pg_temp.esc('handoff_not_accepted:e9130000-0000-4000-8000-000000000001', 2), 'Level 2, owner Isha T., for: Dev T.; told 1 of 1',
          'handoff_not_accepted: level 2, the Operations Head told');
update public.handoffs set status = 'declined', decline_reason = 'Studio is booked this week' where id = 'e9130000-0000-4000-8000-000000000002';
update public.handoffs set status = 'accepted', accepted_by = pg_temp.p(9), accepted_at = '2027-03-10 10:30+00'
where id = 'e9130000-0000-4000-8000-000000000001';
select pg_temp.run('handoff_not_accepted', '2027-03-10 11:00+00');
select is((select string_agg(state::text, ',' order by dedupe_key) from public.alerts where rule_code = 'handoff_not_accepted' and record_id::text like 'e9130000%'),
          'auto_resolved,auto_resolved', 'handoff_not_accepted: accepted and declined both clear');

-- ============================================================== remark_overdue (due Wed 3 Mar 05:00 UTC)
insert into public.threads (id, record_type, record_id, page_key, type, assignee_id, due_at, status) values
  ('09913000-0000-4000-8000-000000000001', 'task', 'd9130000-0000-4000-8000-000000000006', 'tasks', 'question', pg_temp.p(10), '2027-03-03 05:00+00', 'open');
insert into public.thread_messages (thread_id, author_id, body) values ('09913000-0000-4000-8000-000000000001', pg_temp.p(9), 'QAHIDDEN body');
update public.threads set due_at = '2027-03-03 05:00+00', status = 'open' where id = '09913000-0000-4000-8000-000000000001';
select pg_temp.run('remark_overdue', '2027-03-03 05:00:00+00');
select ok((pg_temp.live('remark_overdue:09913000-0000-4000-8000-000000000001')).id is null, 'remark_overdue: not at due_at itself');
select pg_temp.run('remark_overdue', '2027-03-03 05:00:01+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) || ' ' || split_part(link_query, '&', 1)
           from pg_temp.live('remark_overdue:09913000-0000-4000-8000-000000000001')),
          'open medium 10 thread=09913000-0000-4000-8000-000000000001', 'remark_overdue: one second past due, open, opens the remark');
select pg_temp.run('remark_overdue', '2027-03-04 05:00:00+00');
select is(pg_temp.lvl('remark_overdue:09913000-0000-4000-8000-000000000001'), 0, 'remark_overdue: level 0 one second before 24 h');
select pg_temp.run('remark_overdue', '2027-03-04 05:00:01+00');
select is(pg_temp.esc('remark_overdue:09913000-0000-4000-8000-000000000001', 1), 'Level 1, owner Jai T., for: Isha T.; told 1 of 1',
          'remark_overdue: level 1 at 24 h, the manager told');
update public.threads set status = 'answered' where id = '09913000-0000-4000-8000-000000000001';
select pg_temp.run('remark_overdue', '2027-03-04 05:15+00');
select is((pg_temp.last('remark_overdue:09913000-0000-4000-8000-000000000001')).state::text, 'auto_resolved', 'remark_overdue: answered, cleared');

-- ============================================================== decision_overdue (required by Wed 3 Mar)
insert into public.decisions (id, title, context, decider_id, required_by, status) values
  ('de913000-0000-4000-8000-000000000001', 'QAHIDDEN decision', 'QAHIDDEN', pg_temp.p(2), '2027-03-03', 'open'),
  ('de913000-0000-4000-8000-000000000002', 'QAHIDDEN decision', 'QAHIDDEN', pg_temp.p(4), '2027-03-03', 'open');
select pg_temp.run('decision_overdue', '2027-03-03 18:29:59+00');
select is((select count(*)::int from public.alerts where rule_code = 'decision_overdue' and record_id::text like 'de913000%'), 0,
          'decision_overdue: not on the required day (23:59:59 IST)');
select pg_temp.run('decision_overdue', '2027-03-03 18:30:00+00');
select is((select string_agg(severity || ' ' || right(owner_id::text, 2), ',' order by dedupe_key) from public.alerts
           where rule_code = 'decision_overdue' and record_id::text like 'de913000%'), 'high 02,high 04', 'decision_overdue: from midnight IST, high, for the decider');
select pg_temp.run('decision_overdue', '2027-03-04 18:29:59+00');
select is(pg_temp.lvl('decision_overdue:de913000-0000-4000-8000-000000000001'), 0, 'decision_overdue: level 0 one second before 24 h');
select pg_temp.run('decision_overdue', '2027-03-04 18:30:00+00');
select is(pg_temp.esc('decision_overdue:de913000-0000-4000-8000-000000000001', 3), 'Level 3, owner Bharat T., for: Asha T.; told 1 of 1',
          'decision_overdue: the Business Head decides, the Founder at 24 h');
select pg_temp.run('decision_overdue', '2027-03-12 18:30:00+00');
select is(pg_temp.lvl('decision_overdue:de913000-0000-4000-8000-000000000002'), 0, 'decision_overdue: another decider never goes to the Founder');
update public.decisions set required_by = '2027-03-20' where id = 'de913000-0000-4000-8000-000000000001';
select pg_temp.run('decision_overdue', '2027-03-12 19:00+00');
select is((pg_temp.last('decision_overdue:de913000-0000-4000-8000-000000000001')).state::text || ' ' ||
          pg_temp.told('decision_overdue:de913000-0000-4000-8000-000000000001', 'alert_auto_resolved'),
          'auto_resolved 02', 'decision_overdue: deferred to a new date, cleared; high, so the decider is told');

-- ============================================================== access_request_pending (asked Tue 2 Mar 05:00 UTC)
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status, created_at) values
  ('ac913000-0000-4000-8000-000000000001', pg_temp.p(10), 'department', pg_temp.dept('seo'), 'QAHIDDEN reason', 'pending', '2027-03-02 05:00+00');
select pg_temp.run('access_request_pending', '2027-03-03 04:59:59+00');
select ok((pg_temp.live('access_request_pending:ac913000-0000-4000-8000-000000000001')).id is null, 'access_request_pending: not one second before 24 hours');
select pg_temp.run('access_request_pending', '2027-03-03 05:00:00+00');
select is((select state || ' ' || severity || ' ' || right(owner_id::text, 2) from pg_temp.live('access_request_pending:ac913000-0000-4000-8000-000000000001')),
          'open low 09', 'access_request_pending: at 24 hours, open, low, for the Team Lead');
select pg_temp.run('access_request_pending', '2027-03-04 04:59:59+00');
select is(pg_temp.lvl('access_request_pending:ac913000-0000-4000-8000-000000000001'), 0, 'access_request_pending: level 0 one second before 24 h more');
select pg_temp.run('access_request_pending', '2027-03-04 05:00:00+00');
select is(pg_temp.esc('access_request_pending:ac913000-0000-4000-8000-000000000001', 3), 'Level 3, owner Isha T., for: Bharat T.; told 1 of 1',
          'access_request_pending: level 3, the Business Head told');
update public.access_requests set status = 'approved', decider_id = pg_temp.p(9), decided_at = '2027-03-04 06:00+00'
where id = 'ac913000-0000-4000-8000-000000000001';
select pg_temp.run('access_request_pending', '2027-03-04 06:05+00');
select is((pg_temp.last('access_request_pending:ac913000-0000-4000-8000-000000000001')).state::text, 'auto_resolved', 'access_request_pending: decided, cleared');

-- ============================================================== capacity_overload (12 Lokesh, 10 points a week; t0 = Mon 15 Mar 06:00 UTC)
update public.people set capacity_points_per_week = 10 where id = pg_temp.p(12);
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at) values
  ('d9130000-0000-4000-8000-000000000021', 'KG-9151', 'QAHIDDEN', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'xl', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9130000-0000-4000-8000-000000000022', 'KG-9152', 'QAHIDDEN', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'm', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9130000-0000-4000-8000-000000000023', 'KG-9153', 'QAHIDDEN', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'xs', '2027-02-20 06:00+00', '2027-02-20 06:00+00'),
  ('d9130000-0000-4000-8000-000000000024', 'KG-9154', 'QAHIDDEN', pg_temp.dept('talent'), pg_temp.p(11), pg_temp.p(12), 'in_progress', '2027-06-01 06:00+00', 'xs', '2027-03-01 06:00:01+00', '2027-03-01 06:00:01+00');
select pg_temp.run('capacity_overload', '2027-03-15 06:00+00');
select ok((pg_temp.live('capacity_overload:' || pg_temp.p(12))).id is null,
          'capacity_overload: 13 points now and a week ago but 12 (exactly 120%) 14 days ago: not raised');
update public.tasks set created_at = '2027-03-01 06:00:00+00' where id = 'd9130000-0000-4000-8000-000000000024';
select pg_temp.run('capacity_overload', '2027-03-15 06:00+00');
select is((select state || ' ' || severity || ' ' || record_type || ' ' || right(owner_id::text, 2) from pg_temp.live('capacity_overload:' || pg_temp.p(12))),
          'open low person 11', 'capacity_overload: above 120% at all three times, open, for the manager (12 leads their own department)');
select pg_temp.run('capacity_overload', '2027-03-22 05:59:59+00');
select is(pg_temp.lvl('capacity_overload:' || pg_temp.p(12)), 0, 'capacity_overload: level 0 one second before 168 h');
select pg_temp.run('capacity_overload', '2027-03-22 06:00:00+00');
select is(pg_temp.esc('capacity_overload:' || pg_temp.p(12), 2), 'Level 2, owner Kavya T., for: Dev T.; told 1 of 1',
          'capacity_overload: level 2, the Operations Head told');
update public.tasks set status = 'cancelled' where id = 'd9130000-0000-4000-8000-000000000021';
select pg_temp.run('capacity_overload', '2027-03-22 07:00+00');
select is((pg_temp.last('capacity_overload:' || pg_temp.p(12))).state::text, 'auto_resolved', 'capacity_overload: back under, cleared');

-- ============================================================== the lifecycle guard (times from now(): the guard checks snoozes against now())
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort, created_at, updated_at) values
  ('d9130000-0000-4000-8000-000000000031', 'KG-9161', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9),
   'in_progress', now() - interval '1 hour', 's', now() - interval '30 days', now() - interval '30 days'),
  ('d9130000-0000-4000-8000-000000000032', 'KG-9162', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9),
   'blocked', now() + interval '30 days', 's', now() - interval '30 days', now() - interval '4 days');
select pg_temp.run('task_overdue', now());
select pg_temp.run('task_blocked', now());
insert into qa_ids select 'M', id from pg_temp.live('task_overdue:d9130000-0000-4000-8000-000000000031');
insert into qa_ids select 'H', id from pg_temp.live('task_blocked:d9130000-0000-4000-8000-000000000032');
select is((select string_agg(n || ' ' || a.severity, ',' order by n) from qa_ids join public.alerts a using (id) where n in ('M', 'H')),
          'H high,M medium', 'lifecycle: a medium (M) and a high (H) alert for 10');

select is((select array_agg(column_name::text order by column_name::text) from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'alerts' and grantee = 'authenticated' and privilege_type = 'UPDATE'),
          '{ack_note,owner_id,resolution_note,snoozed_until,state}'::text[], 'guard: authenticated may update exactly five columns');
select is((select string_agg(c.attname::text, ',' order by c.attname) from pg_catalog.pg_attribute c
           where c.attrelid = 'public.alerts'::regclass and c.attnum > 0 and not c.attisdropped
             and c.attname not in ('state', 'ack_note', 'snoozed_until', 'resolution_note', 'owner_id')
             and pg_temp.try(pg_temp.p(1), format('update public.alerts set %I = %I where id = %L', c.attname, c.attname,
                                                  (select id from qa_ids where n = 'M'))) <> '42501'), null,
          'guard: every other column (record, rule, key, text, times, level, stamps) is refused, even to the Founder');
select is((select count(*)::int from pg_catalog.pg_policies where schemaname = 'public' and tablename in ('alerts', 'alert_events', 'alert_rules') and cmd = 'DELETE'), 0,
          'guard: no delete policy on the alert tables (G-02)');
select is(pg_temp.try(pg_temp.p(10), 'insert into public.alerts (rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path) values (''task_overdue'', ''x'', ''task'', ''a0000000-0000-4000-8000-000000000010'', ''low'', ''t'', ''d'', ''/'')'),
          '42501', 'guard: nobody inserts an alert');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''hand_over'', null, null, ''a0000000-0000-4000-8000-000000000007'')', 'M')),
          '42501: new row violates row-level security policy for table "alerts"', 'guard: the owner cannot hand it outside their reach');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''wake'')', 'M'))
          || ' ' || (select state || ' ' || count(e.*) filter (where e.actor_id is not null) from public.alerts a left join public.alert_events e on e.alert_id = a.id
                     where a.id = (select id from qa_ids where n = 'M') group by a.state),
          '22023: This alert is already open open 0', 'guard: waking an open alert is refused with a clear message (round 3) and logs nothing');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''  '')', 'M')),
          '22023: Say what you are doing about it (a note is required)', 'guard: "I''m on it" needs a note');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''acknowledge'', ''Fixing it'')', 'M')), 'ok', 'guard: acknowledged with a note');
select is((select state || ' ' || right(acknowledged_by::text, 2) from public.alerts where id = (select id from qa_ids where n = 'M')), 'acknowledged 10',
          'guard: acknowledged_by is the caller');
-- Stale "I'm on it": open again 24 hours after the last change, not before.
select pg_temp.run('task_overdue', now() + interval '24 hours' - interval '1 second');
select is((select state::text from public.alerts where id = (select id from qa_ids where n = 'M')), 'acknowledged', 'reopen: still acknowledged one second before 24 h');
select pg_temp.run('task_overdue', now() + interval '24 hours');
select is((select state::text from public.alerts where id = (select id from qa_ids where n = 'M')), 'open', 'reopen: open again at 24 h without change');
select is((select count(*)::int from public.notifications where alert_id = (select id from qa_ids where n = 'M') and title = 'Still open: Task overdue: KG-9161'
             and recipient_id = pg_temp.p(10)), 1, 'reopen: the owner is told it is still open');
-- Snooze caps (N10).
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''24 hours 1 second'')', 'H')),
          '22023: High and critical alerts can be snoozed for up to 24 hours', 'N10: a high alert, one second over 24 hours, refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() - interval ''1 minute'')', 'H')),
          '22023: Pick when the snooze ends', 'N10: a snooze in the past is refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'')', 'H')),
          '22023: Pick when the snooze ends', 'N10: a snooze needs an end');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''24 hours'')', 'H')), 'ok',
          'N10: a high alert snoozed for exactly 24 hours');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''7 days 1 second'')', 'M')),
          '22023: Alerts can be snoozed for up to 7 days', 'N10: a medium alert, one second over 7 days, refused');
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''7 days'')', 'M')), 'ok',
          'N10: a medium alert snoozed for exactly 7 days');
select is(pg_temp.try(pg_temp.p(10), pg_temp.q('update public.alerts set snoozed_until = now() + interval ''30 hours'' where id = %L', 'H')), '22023',
          'N10: a plain update cannot stretch the high snooze past 24 hours');
-- Snooze ended: open again (still true), not one second before.
select pg_temp.run('task_blocked', now() + interval '24 hours' - interval '1 second');
select is((select state::text from public.alerts where id = (select id from qa_ids where n = 'H')), 'snoozed', 'reopen: still snoozed one second before the end');
select pg_temp.run('task_blocked', now() + interval '24 hours');
select is((select state::text from public.alerts where id = (select id from qa_ids where n = 'H')), 'open', 'reopen: open again when the snooze ends');
select is((select e.note from public.alert_events e where e.alert_id = (select id from qa_ids where n = 'H') and e.kind = 'reopened'),
          'Snooze ended and it is still true.', 'reopen: the history says why');
-- Escalated: the owner may not snooze. Round 3 (security M-2): only the top or someone the ladder reached
-- may; task_blocked's level 3 reaches the Business Head only, so the owner's manager may not. H has also
-- used its 24 hours of snooze in this episode (QA D1), so even the Founder gets the cap.
select pg_temp.run('task_blocked', now() + interval '72 hours');
select is((select escalation_level from public.alerts where id = (select id from qa_ids where n = 'H')), 3, 'H escalated to level 3');
select is(pg_temp.try(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''1 hour'')', 'H')), '42501',
          'N10: once escalated, the owner cannot snooze');
select is(pg_temp.try(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''1 hour'')', 'H')), '42501',
          'N10 / M-2: the owner''s manager, whom level 3 did not reach, cannot either');
select is(pg_temp.try(pg_temp.p(1), pg_temp.q('select * from public.alert_act(%L, ''snooze'', null, now() + interval ''25 hours'')', 'H')), '22023',
          'N10: the cap holds for the Founder too');
-- manual_resolve.
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'', ''Done'')', 'H')),
          '42501: This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand',
          'manual_resolve: the owner cannot resolve an alert of a self-clearing rule');
select is(pg_temp.try(pg_temp.p(1), pg_temp.q('update public.alerts set state = ''resolved'', resolution_note = ''x'' where id = %L', 'H')), '42501',
          'manual_resolve: nor the Founder with a plain update');
select is(pg_temp.try(pg_temp.p(10), pg_temp.q('update public.alerts set resolution_note = ''x'' where id = %L', 'H')), '22023',
          'manual_resolve: a resolution note alone is refused');
update public.alert_rules set manual_resolve = true where code = 'task_blocked';
select is(pg_temp.act(pg_temp.p(10), pg_temp.q('select * from public.alert_act(%L, ''resolve'')', 'H')),
          '22023: Say how it was fixed (a note is required)', 'manual_resolve: resolving needs a note');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''resolve'', ''Sorted with the client'')', 'H')), 'ok',
          'manual_resolve: on a manual_resolve rule, the manager resolves it');
select is((select state || ' ' || right(resolved_by::text, 2) || ' ' || resolution_note from public.alerts where id = (select id from qa_ids where n = 'H')),
          'resolved 09 Sorted with the client', 'manual_resolve: resolved_by is the caller');
select is(pg_temp.act(pg_temp.p(9), pg_temp.q('select * from public.alert_act(%L, ''note'', ''more'')', 'H')),
          '42501: This alert is closed. If the cause comes back, the rule opens a new one.', 'guard: a closed alert is closed for good');
select pg_temp.run('task_blocked', now() + interval '73 hours');
select is(pg_temp.n('task_blocked:d9130000-0000-4000-8000-000000000032'), 2, 'manual_resolve: the cause is still there, the next run opens a new episode');
update public.tasks set status = 'in_progress' where id = 'd9130000-0000-4000-8000-000000000032';
select pg_temp.run('task_blocked', now() + interval '74 hours');
select is((pg_temp.last('task_blocked:d9130000-0000-4000-8000-000000000032')).state::text, 'open',
          'manual_resolve: a manual_resolve rule does not clear itself when the cause goes');
update public.alert_rules set manual_resolve = false where code = 'task_blocked';
-- Critical: the rule's severity raised to critical. KG-9161 blocked (clears, the owner is told); KG-9162 blocked
-- again, so its open episode carries on, then the rule is switched off (clears, the owner is told).
update public.alert_rules set severity = 'critical' where code = 'task_blocked';
update public.tasks set status = 'blocked', updated_at = now() - interval '5 days'
where id in ('d9130000-0000-4000-8000-000000000031', 'd9130000-0000-4000-8000-000000000032');
select pg_temp.run('task_blocked', now() + interval '75 hours');
select is((select string_agg(right(dedupe_key, 2) || ' ' || severity, ',' order by dedupe_key) from public.alerts
           where dedupe_key like 'task_blocked:d9130000-0000-4000-8000-00000000003_' and state = 'open'),
          '31 critical,32 critical', 'critical: the rule''s severity is used, for a new and a running episode');
update public.tasks set status = 'in_progress' where id = 'd9130000-0000-4000-8000-000000000031';
select pg_temp.run('task_blocked', now() + interval '76 hours');
select is(pg_temp.told('task_blocked:d9130000-0000-4000-8000-000000000031', 'alert_auto_resolved'), '10', 'critical: a critical clear tells the owner');
update public.alert_rules set enabled = false where code = 'task_blocked';
select pg_temp.run('task_blocked', now() + interval '77 hours');
select is((select string_agg(state || ' ' || resolution_note, ',') from public.alerts where dedupe_key = 'task_blocked:d9130000-0000-4000-8000-000000000032' and state = 'auto_resolved'),
          'auto_resolved Cleared: the rule was switched off.', 'switched off: the live episode clears');
select is(pg_temp.told('task_blocked:d9130000-0000-4000-8000-000000000032', 'alert_auto_resolved'), '10', 'switched off: a critical clear tells the owner');
update public.alert_rules set enabled = true, severity = 'high' where code = 'task_blocked';
update public.tasks set status = 'in_progress' where id = 'd9130000-0000-4000-8000-000000000032';

-- ============================================================== alert_badges_for, per role
-- KG-9171: overdue (medium) and blocked (high) at once.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, effort, created_at, updated_at) values
  ('d9130000-0000-4000-8000-000000000041', 'KG-9171', 'QAHIDDEN', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9),
   'blocked', now() - interval '2 hours', 's', now() - interval '30 days', now() - interval '5 days');
select pg_temp.run('task_overdue', now());
select pg_temp.run('task_blocked', now() + interval '1 minute');
insert into qa_ids select 'B2', id from pg_temp.live('task_blocked:d9130000-0000-4000-8000-000000000041');
create function pg_temp.badge(p int) returns text language sql as $$
  select pg_temp.see(pg_temp.p(p), $q$select coalesce(string_agg(open_count || ' ' || top_severity || ' ' || (newest_alert_id = (select id from qa_ids where n = 'B2')), ','), 'none')
    from public.alert_badges_for('[{"record_type": "task", "record_id": "d9130000-0000-4000-8000-000000000041"}, {"record_type": "task", "record_id": "d9130000-0000-4000-8000-000000000006"}]'::jsonb)$q$);
$$;
select is(pg_temp.badge(10), '2 high true', 'badges: the owner sees 2, high, the newest is the blocked one; nothing for a task without a live alert');
select is(pg_temp.badge(9), '2 high true', 'badges: the manager the same');
select is(pg_temp.badge(1), '2 high true', 'badges: the Founder the same');
select is(pg_temp.badge(7), 'none', 'badges: someone outside the line who cannot read the task sees no badge');
select is(pg_temp.badge(4), '2 high true', 'badges: the Operations Head, who oversees the department (Q-35), the same');
select is(pg_temp.see(pg_temp.p(10), 'select count(*) from public.alert_badges_for(''{"x": 1}''::jsonb)'), '0', 'badges: not a list, no rows');
select is(pg_temp.see(pg_temp.p(10), 'select count(*) from public.alert_badges_for((select jsonb_agg(jsonb_build_object(''record_type'', ''task'', ''record_id'', gen_random_uuid())) from generate_series(1, 501)))'),
          '22023', 'badges: more than 500 keys refused');
update public.tasks set status = 'in_progress' where id = 'd9130000-0000-4000-8000-000000000041';
select pg_temp.run('task_blocked', now() + interval '2 minutes');
select is(pg_temp.see(pg_temp.p(10), 'select open_count || '' '' || top_severity from public.alert_badges_for(''[{"record_type": "task", "record_id": "d9130000-0000-4000-8000-000000000041"}]''::jsonb)'),
          '1 medium', 'badges: a cleared alert no longer counts');

-- ============================================================== alert_rules_overview, per role
create function pg_temp.ov(p int, q text) returns text language sql as $$
  select pg_temp.see(pg_temp.p(p), 'select ' || q || ' from public.alert_rules_overview()');
$$;
select is(pg_temp.ov(1, 'count(*) || '' '' || count(*) filter (where can_edit) || '' '' || count(*) filter (where runs)'), '46 46 45',
          'overview: the Founder sees 46 rules, may edit all, 45 run today');
select is(pg_temp.ov(2, 'count(*) filter (where editable_columns = ''{enabled,severity,params,escalation,manual_resolve}'')'), '46',
          'overview: the Business Head may change every column of every rule');
select is(pg_temp.ov(14, 'string_agg(code || '' '' || editable_columns::text, '','' order by code) filter (where can_edit)'),
          'ad_account_disconnected {enabled,params},integration_stale {enabled,params},work_sheet_sync_failed {enabled,params}',
          'overview: the Portal Admin, enabled and params of the three integration rules');
select is(pg_temp.ov(10, 'count(*) || '' '' || count(*) filter (where can_edit) || '' '' || count(*) filter (where editable_columns <> ''{}'')'), '46 0 0',
          'overview: an employee reads the rules and may change none');
select is(pg_temp.ov(1, 'escalation_in_force::text || '' '' || run_bucket from (select * from public.alert_rules_overview()) o where code = ''task_overdue'' --'),
          '[{"to": ["team_lead"], "level": 1, "after_hours": 72}, {"to": ["business_head", "founder"], "level": 3, "after_hours": 168}] 15m',
          'overview: the default ladder in force, with the parameters applied');
select is(pg_temp.see('c0ffee00-0000-4000-8000-000000000000'::uuid, 'select count(*) from public.alert_rules_overview()'), '0',
          'overview: a signed-in caller who is no person gets nothing');
select ok(not has_function_privilege('anon', 'public.alert_rules_overview()', 'execute')
          and not has_function_privilege('anon', 'public.alert_badges_for(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.alert_act(uuid,text,text,timestamptz,uuid)', 'execute'),
          'overview: anon may run none of the alert RPCs');

-- ============================================================== alert_rules values (R2-L4), as the Founder unless named
create function pg_temp.setp(p int, code text, v text) returns text language sql as $$
  select pg_temp.try(pg_temp.p(p), format('update public.alert_rules set params = %L::jsonb where code = %L', v, code));
$$;
create function pg_temp.setl(p int, code text, v text) returns text language sql as $$
  select pg_temp.try(pg_temp.p(p), format('update public.alert_rules set escalation = %s where code = %L', coalesce(quote_literal(v) || '::jsonb', 'null'), code));
$$;
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 4, "top_after_days": 8}'), '1', 'params: the right keys and kinds');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 4}'), '22023', 'params: a missing key');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 4, "top_after_days": 8, "x": 1}'), '22023', 'params: an extra key');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": "4", "top_after_days": 8}'), '22023', 'params: a number as text');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 0, "top_after_days": 8}'), '22023', 'params: zero');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 1, "top_after_days": 365}'), '1', 'params: 1 and 365 days are the bounds (P4-T11)');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 1, "top_after_days": 366}'), '22023', 'params: above 365 days');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": 1.5, "top_after_days": 8}'), '22023', 'params: not whole');
select is(pg_temp.setp(1, 'task_overdue', '{"tl_after_days": -1, "top_after_days": 8}'), '22023', 'params: negative');
select is(pg_temp.try(pg_temp.p(1), 'update public.alert_rules set params = null where code = ''task_overdue'''), '22023', 'params: null');
select is(pg_temp.setp(1, 'task_overdue', '[]'), '22023', 'params: not an object');
select is(pg_temp.setp(1, 'daily_update_missing', '{"remind": "18:00", "cutoff": "23:59"}'), '22023', 'params: the update rules take no times (P1-T15 round 2: the cut-off lives in settings only)');
select is(pg_temp.setp(1, 'daily_update_missing', '{"remind": "18:00", "cutoff": "24:00"}'), '22023', 'params: 24:00 is not');
select is(pg_temp.setp(1, 'daily_update_missing', '{"remind": "18:00", "cutoff": "7:00"}'), '22023', 'params: HH:MM only');
select is(pg_temp.setp(1, 'weekly_summary_missing', '{"due": "Tue 10:30"}'), '22023', 'params: no due time either (P1-T15 round 2: settings only)');
select is(pg_temp.setp(1, 'weekly_summary_missing', '{"due": "Monday 11:00"}'), '22023', 'params: due needs the short day name');
select is(pg_temp.setp(1, 'weekly_summary_missing', '{"due": "mon 11:00"}'), '22023', 'params: due day capitalised');
select is(pg_temp.setp(1, 'decision_overdue', '{"days": 1}'), '22023', 'params: a rule with no thresholds takes none');
select is(pg_temp.setp(14, 'work_sheet_sync_failed', '{"runs": 5}'), '1', 'params: the Portal Admin on an integration rule');
select is(pg_temp.setp(14, 'work_sheet_sync_failed', '{"runs": 0}'), '22023', 'params: the Portal Admin is checked too');
select is(pg_temp.setp(14, 'task_overdue', '{"tl_after_days": 4, "top_after_days": 8}'), '0', 'params: the Portal Admin cannot reach a work rule');
select is(pg_temp.setp(10, 'task_overdue', '{"tl_after_days": 4, "top_after_days": 8}'), '0', 'params: an employee reaches none');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 5}, {"level": 3, "to": ["founder"], "after_working_days": 2}]'), '1', 'ladder: valid');
select is(pg_temp.setl(1, 'task_overdue', null), '1', 'ladder: null (back to the default)');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 4, "to": ["manager"], "after_hours": 5}]'), '22023', 'ladder: level 4');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 2, "to": ["manager"], "after_hours": 5}, {"level": 1, "to": ["founder"], "after_hours": 9}]'), '22023', 'ladder: levels going down');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["ceo"], "after_hours": 5}]'), '22023', 'ladder: an unknown target');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": [], "after_hours": 5}]'), '22023', 'ladder: nobody to tell');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 5, "after_working_days": 1}]'), '22023', 'ladder: two timings');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"]}]'), '22023', 'ladder: no timing');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 0}]'), '22023', 'ladder: zero hours');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 8760}]'), '1', 'ladder: a year of hours');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 8761}]'), '22023', 'ladder: more');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "next_working_day_at": "9:30"}]'), '22023', 'ladder: HH:MM');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 1, "owner_role": "king"}]'), '22023', 'ladder: owner_role must be a role');
select is(pg_temp.setl(1, 'task_overdue', '[{"level": 1, "to": ["manager"], "after_hours": 1, "note": "x"}]'), '22023', 'ladder: unknown key');
select is(pg_temp.setl(14, 'work_sheet_sync_failed', '[{"level": 1, "to": ["hr"], "after_hours": 1}]'), '42501', 'ladder: the Portal Admin may not set a ladder');
select is(pg_temp.setl(2, 'task_overdue', '[{"level": 2, "to": ["unit_head"], "after_hours": 6}]'), '1', 'ladder: the Business Head may');
update public.alert_rules set escalation = '[{"level": 2, "to": ["unit_head"], "after_hours": 6}]' where code = 'task_overdue';
select is(pg_temp.ov(10, 'escalation_in_force::text from (select * from public.alert_rules_overview()) o where code = ''task_overdue'' --'),
          '[{"to": ["unit_head"], "level": 2, "after_hours": 6}]', 'ladder: the stored ladder is the one in force');

-- ============================================================== audit: a refresh writes nothing; hidden text never copied
create temp table qa_audit as select count(*) as n from public.audit_log where table_name = 'alerts';
select pg_temp.run('task_overdue', now() + interval '5 minutes');
select pg_temp.run('task_overdue', now() + interval '20 minutes');
select is((select count(*) from public.audit_log where table_name = 'alerts') - (select n from qa_audit), 0::bigint,
          'audit: two refreshes write no audit row');
select is((select count(*)::int from public.alerts where title || ' ' || detail || ' ' || link_path || ' ' || coalesce(link_query, '') like '%QAHIDDEN%'), 0,
          'I-1: no alert repeats hidden text');
select is((select count(*)::int from public.alert_events where coalesce(note, '') like '%QAHIDDEN%'), 0, 'I-1: no alert event repeats it');
select is((select count(*)::int from public.notifications where alert_id is not null and title || ' ' || coalesce(body, '') like '%QAHIDDEN%'), 0,
          'I-1: no alert notification repeats it');
select ok((select count(*) from public.alerts where record_id::text like 'd9130000%' or record_id::text like 'b9130000%' or record_id::text like 'e9130000%'
           or record_id::text like 'de913000%' or record_id::text like 'ac913000%' or record_id::text like '09913000%' or record_id = pg_temp.p(12)) >= 20,
          'I-1: the check covers alerts from every source planted here');

select * from finish();
rollback;
