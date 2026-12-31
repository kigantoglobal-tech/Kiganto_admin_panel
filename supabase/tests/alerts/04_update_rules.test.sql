-- P1-T13: daily_update_missing and weekly_summary_missing: raise, dedupe, escalate, clear (docs/02 F10,
-- docs/03 §5; spec A). Wed 3 Mar 2027; working days Mon to Sat; no holidays those weeks. IST = UTC + 5:30.
-- People: 10 Jai (manager 09), 09 Isha (Team Lead of social media, manager 03), 03 Chitra (agency unit
-- head), 13 Meera (record made on 2 Mar for this test), 12 Lokesh (leaves), 01 Founder (no daily update).
begin;
select plan(36);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('daily_update_cutoff', '"19:00"'),
  ('daily_update_reminder', '"18:00"')) v(key, value) where s.key = v.key;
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

-- Quieter runs: only people 10, 12, 13 owe daily updates here.
update public.people set daily_update_required = false where id not in (pg_temp.p(10), pg_temp.p(12), pg_temp.p(13));

create function pg_temp.du(n int, d date) returns text language sql immutable as $$
  select 'daily_update_missing:' || pg_temp.p(n) || ':' || d;
$$;
create function pg_temp.wk(d date) returns text language sql stable as $$
  select 'weekly_summary_missing:' || pg_temp.dept('social_media') || ':' || d;
$$;

update public.people set created_at = '2027-03-02 05:00+00' where id = pg_temp.p(13);
insert into public.leave_requests (person_id, from_date, to_date, kind, status)
values (pg_temp.p(10), '2027-02-26', '2027-02-26', 'casual', 'approved');
insert into public.daily_updates (person_id, work_date, completed, no_blocker, submitted_at)
values (pg_temp.p(10), '2027-02-25', 'Work', true, '2027-02-25 12:00+00');

-- ---------------------------------------------------------------- daily_update_missing
select pg_temp.run('daily_update_missing', '2027-03-03 13:29+00');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-03'))).id is null, 'daily_update_missing: before the 19:00 cut-off, not today');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-02'))).id is not null, 'daily_update_missing: yesterday, missing, raised');
select pg_temp.run('daily_update_missing', '2027-03-03 13:31+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || right(record_id::text, 2)
                  || ' ' || link_path || ' ' || title from pg_temp.live(pg_temp.du(10, '2027-03-03'))),
          'open 10 person 10 /updates Daily update missing: Wed 03 Mar',
          'daily_update_missing: after the cut-off, an alert for the person');
select is((select detail from pg_temp.live(pg_temp.du(10, '2027-03-03'))),
          'Jai T. has not submitted the daily update for Wed 03 Mar (cut-off 19:00).', 'daily_update_missing: the text');
select is(pg_temp.told(pg_temp.du(10, '2027-03-03')), '10 alert_raised owner low', 'daily_update_missing: the person is told');
select ok((pg_temp.live(pg_temp.du(10, '2027-02-26'))).id is null, 'daily_update_missing: not on a day of approved leave');
select ok((pg_temp.live(pg_temp.du(10, '2027-02-25'))).id is null, 'daily_update_missing: not when the update was submitted');
select ok((pg_temp.live(pg_temp.du(10, '2027-02-28'))).id is null, 'daily_update_missing: not on a Sunday (not a working day)');
select ok((pg_temp.live(pg_temp.du(10, '2027-02-27'))).id is not null, 'daily_update_missing: Saturday is a working day');
select is((select count(*)::int from public.alerts where rule_code = 'daily_update_missing' and record_id = pg_temp.p(1)), 0,
          'daily_update_missing: nobody without daily_update_required');
select is((select string_agg(split_part(dedupe_key, ':', 3), ',' order by dedupe_key) from public.alerts
           where rule_code = 'daily_update_missing' and record_id = pg_temp.p(13)),
          '2027-03-03', 'daily_update_missing: from the day after the person was added, not on that day or before');
select pg_temp.run('daily_update_missing', '2027-03-03 13:46+00');
select is(pg_temp.episodes(pg_temp.du(10, '2027-03-03')), 1, 'daily_update_missing: dedupe');
-- Submitted late for 2 Mar: clears.
insert into public.daily_updates (person_id, work_date, completed, no_blocker, submitted_at, is_late)
values (pg_temp.p(10), '2027-03-02', 'Work', true, '2027-03-03 14:00+00', true);
select pg_temp.run('daily_update_missing', '2027-03-03 14:01+00');
select is((select state::text || ' ' || resolution_note from public.alerts where dedupe_key = pg_temp.du(10, '2027-03-02')),
          'auto_resolved Cleared: the daily update was submitted.', 'daily_update_missing: submitted, cleared');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-03'))).id is not null, 'daily_update_missing: the other day stays');
-- A draft (not submitted) does not count.
insert into public.daily_updates (person_id, work_date, completed) values (pg_temp.p(10), '2027-03-03', 'Half done');
-- Escalation: the manager at 09:30 IST on the next working day (Thu 4 Mar 04:00 UTC).
select pg_temp.run('daily_update_missing', '2027-03-04 03:59+00');
select is((select escalation_level from pg_temp.live(pg_temp.du(10, '2027-03-03'))), 0,
          'daily_update_missing: a draft is not a submitted update; not escalated before 09:30');
select pg_temp.run('daily_update_missing', '2027-03-04 04:01+00');
select is((select escalation_level || ' ' || right(owner_id::text, 2) from pg_temp.live(pg_temp.du(10, '2027-03-03'))), '1 10',
          'daily_update_missing: 09:30 the next working day, level 1, the owner stays');
select is(pg_temp.told(pg_temp.du(10, '2027-03-03')), '09 alert_escalated escalated high, 10 alert_raised owner low',
          'daily_update_missing: the manager is told');
-- Out of the 7-day window and still missing: stays open.
select pg_temp.run('daily_update_missing', '2027-03-12 13:31+00');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-03'))).id is not null,
          'daily_update_missing: older than 7 days and still missing, stays open');
update public.daily_updates set submitted_at = '2027-03-12 14:00+00' where person_id = pg_temp.p(10) and work_date = '2027-03-03';
select pg_temp.run('daily_update_missing', '2027-03-12 14:01+00');
select is((select state::text from public.alerts where dedupe_key = pg_temp.du(10, '2027-03-03')), 'auto_resolved',
          'daily_update_missing: then submitted, cleared');
-- Someone who left: their alerts clear and no new ones open.
update public.people set employment_status = 'exited', exit_on = '2027-03-10' where id = pg_temp.p(12);
select pg_temp.run('daily_update_missing', '2027-03-12 14:16+00');
select is((select count(*)::int from public.alerts where rule_code = 'daily_update_missing' and record_id = pg_temp.p(12)
           and state in ('open', 'acknowledged', 'snoozed')), 0, 'daily_update_missing: nothing open for someone who left');

-- ---------------------------------------------------------------- weekly_summary_missing
select pg_temp.run('weekly_summary_missing', '2027-03-01 05:29+00');
select is((select count(*)::int from public.alerts where rule_code = 'weekly_summary_missing'), 0,
          'weekly_summary_missing: not before Monday 11:00 IST');
select pg_temp.run('weekly_summary_missing', '2027-03-01 05:31+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || record_type || ' ' || link_path || ' ' || title
           from pg_temp.live(pg_temp.wk('2027-03-01'))),
          'open 09 department /updates/weekly Weekly summary missing: week of 22 Feb',
          'weekly_summary_missing: after Monday 11:00, an alert for the Team Lead on the department');
select is((select count(*)::int from public.alerts where rule_code = 'weekly_summary_missing'), 1,
          'weekly_summary_missing: only departments led by a Team Lead');
select pg_temp.run('weekly_summary_missing', '2027-03-01 05:46+00');
select is(pg_temp.episodes(pg_temp.wk('2027-03-01')), 1, 'weekly_summary_missing: dedupe');
-- A working day later: the unit head (level 2); two: the Business Head (level 3).
select pg_temp.run('weekly_summary_missing', '2027-03-02 05:32+00');
select is((select escalation_level from pg_temp.live(pg_temp.wk('2027-03-01'))), 2, 'weekly_summary_missing: level 2 after 1 working day');
select pg_temp.run('weekly_summary_missing', '2027-03-03 05:32+00');
select is((select escalation_level from pg_temp.live(pg_temp.wk('2027-03-01'))), 3, 'weekly_summary_missing: level 3 after 2 working days');
select is(pg_temp.told(pg_temp.wk('2027-03-01')),
          '02 alert_escalated escalated high, 03 alert_escalated escalated high, 09 alert_raised owner normal',
          'weekly_summary_missing: the unit head, then the Business Head are told');
insert into public.department_summaries (department_id, week_start, submitted_by, milestones, submitted_at, is_late)
values (pg_temp.dept('social_media'), '2027-03-01', pg_temp.p(9), 'Done', '2027-03-03 06:00+00', true);
select pg_temp.run('weekly_summary_missing', '2027-03-03 06:01+00');
select is((select state::text || ' ' || resolution_note from public.alerts where dedupe_key = pg_temp.wk('2027-03-01')),
          'auto_resolved Cleared: the weekly summary was submitted.', 'weekly_summary_missing: submitted, cleared');
-- Submitted on time: no alert. A changed due time is used.
insert into public.department_summaries (department_id, week_start, submitted_by, milestones, submitted_at)
values (pg_temp.dept('social_media'), '2027-03-08', pg_temp.p(9), 'Done', '2027-03-08 04:00+00');
select pg_temp.run('weekly_summary_missing', '2027-03-08 05:31+00');
select is(pg_temp.episodes(pg_temp.wk('2027-03-08')), 0, 'weekly_summary_missing: submitted on time, nothing');
-- The due time is settings.weekly_summary_due, the one source is_late reads too (P1-T15 round 2).
update public.settings set value = '{"weekday": 2, "time": "10:00"}' where key = 'weekly_summary_due';
select pg_temp.run('weekly_summary_missing', '2027-03-15 05:31+00');
select is(pg_temp.episodes(pg_temp.wk('2027-03-15')), 0, 'weekly_summary_missing: due moved to Tuesday 10:00, not on Monday');
select pg_temp.run('weekly_summary_missing', '2027-03-16 04:31+00');
select is(pg_temp.episodes(pg_temp.wk('2027-03-15')), 1, 'weekly_summary_missing: raised after Tuesday 10:00');

-- The daily cut-off is settings.daily_update_cutoff, the same value is_late reads (P1-T15 round 2: one source).
update public.settings set value = '"20:00"' where key = 'daily_update_cutoff';
select pg_temp.run('daily_update_missing', '2027-03-15 14:00+00');
select ok((pg_temp.live(pg_temp.du(10, '2027-03-15'))).id is null,
          'daily_update_missing: the cut-off moved to 20:00 in settings, nothing at 19:30');
select pg_temp.run('daily_update_missing', '2027-03-15 14:31+00');
select is((select detail from pg_temp.live(pg_temp.du(10, '2027-03-15'))),
          'Jai T. has not submitted the daily update for Mon 15 Mar (cut-off 20:00).',
          'daily_update_missing: raised after 20:00, and the text shows the settings time');

-- Who owed it is who led the department when it was due (Tuesday 10:00 since above), as the page asks it. SEO got its Team Lead
-- on Wednesday 7 April: before that nobody led it, or (the second time) Chitra did.
set local session_replication_role = replica;
update public.departments set lead_person_id = pg_temp.p(9), active = true where code = 'seo';
insert into public.audit_log (at, actor_id, action, table_name, record_id, before, after)
select '2027-04-07 09:00+05:30', pg_temp.p(2), 'update', 'departments', d.id, to_jsonb(d) || '{"lead_person_id": null}', to_jsonb(d) from public.departments d where d.code = 'seo';
set local session_replication_role = origin;
create function pg_temp.seo(d date) returns text language sql stable as $$
  select 'weekly_summary_missing:' || pg_temp.dept('seo') || ':' || d $$;
select pg_temp.run('weekly_summary_missing', '2027-04-07 05:00+00');
select is(pg_temp.episodes(pg_temp.seo('2027-04-05')), 0, 'weekly_summary_missing: a Team Lead appointed after the due time owes nothing');
select pg_temp.run('weekly_summary_missing', '2027-04-13 05:00+00');
select matches((select right(owner_id::text, 2) || ' ' || detail from pg_temp.live(pg_temp.seo('2027-04-12'))), '^09 .*: the weekly summary from Isha', 'weekly_summary_missing: the next one is theirs');
set local session_replication_role = replica;
update public.audit_log a set before = a.before || jsonb_build_object('lead_person_id', pg_temp.p(3)) where a.table_name = 'departments' and a.at = '2027-04-07 09:00+05:30';
set local session_replication_role = origin;
select pg_temp.run('weekly_summary_missing', '2027-04-07 05:00+00');
select matches((select right(owner_id::text, 2) || ' ' || detail from pg_temp.live(pg_temp.seo('2027-04-05'))), '^09 .*: the weekly summary from Chitra', 'weekly_summary_missing: one the Team Lead before them missed is still missing, and says whose it was');

select * from finish();
rollback;
