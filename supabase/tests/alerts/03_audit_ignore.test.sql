-- P1-T13: the engine's 15-minute refresh of an open alert writes no audit row (BUILD_PLAN P1-T13; LOG
-- P1-T05 decision). audit.ignored_columns() is the one list of columns whose change alone is not
-- recorded; this file pins it to alerts.last_seen_at and shows every other change is still recorded.
begin;
select plan(13);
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

select is((select array_agg(table_name || '.' || column_name order by table_name || '.' || column_name) from audit.ignored_columns()),
          '{alerts.last_seen_at,client_reports.data,client_reports.data_at,client_reports.summary,client_reports.updated_at,client_reports.updated_by,sheet_files.busy_until,sheet_files.channel_id,sheet_files.channel_until,sheet_files.error,sheet_files.fails,sheet_files.last_change_at,sheet_files.last_ok_at,sheet_files.next_look_at,sheet_files.prepare,sheet_files.run_id,sheet_files.share_note,sheet_files.share_warning,sheet_files.shared,sheet_files.title,sheet_files.touched_at,sheet_files.updated_at,sheet_tabs.content_hash,sheet_tabs.header,sheet_tabs.laid_out,sheet_tabs.lists_hash,sheet_tabs.notes,sheet_tabs.preview,sheet_tabs.rows_total,sheet_tabs.saved_at,sheet_tabs.title,sheet_tabs.tried_at,sheet_tabs.updated_at,thread_participants.last_read_at}'::text[],
          'pin: the only columns whose change alone is not audited are alerts.last_seen_at, thread_participants.last_read_at (P1-T04q) and the text and numbers of a draft client report (P3-T09), and what every look at a Google Sheet writes on it (P5 sheets)');
select is((select prosecdef from pg_proc where oid = 'audit.ignored_columns()'::regprocedure), false,
          'audit.ignored_columns is not security definer (audit schema rule, rls/05_audit)');
select is((select prosecdef from pg_proc where oid = 'audit.log_row_change()'::regprocedure), true,
          'audit.log_row_change is still the security definer trigger');

-- Audit rows of the KG-9501 alert.
create function pg_temp.n() returns int language sql stable as $$
  select count(*)::int from public.audit_log where table_name = 'alerts'
    and record_id in (select id from public.alerts where dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000501')
$$;
create temp table c (k text primary key, v int) on commit drop;

insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at)
values ('d9000000-0000-4000-8000-000000000501', 'KG-9501', 'Late', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
        'in_progress', now() - interval '1 hour', 's', now() - interval '9 days', now() - interval '9 days');
insert into c values ('start', pg_temp.n());
select pg_temp.run('task_overdue', now());
insert into c values ('raised', pg_temp.n());
select is((select v from c where k = 'raised'), 1, 'opening an alert is audited (insert)');
select pg_temp.run('task_overdue', now() + interval '15 minutes');
select pg_temp.run('task_overdue', now() + interval '30 minutes');
select pg_temp.run('task_overdue', now() + interval '45 minutes');
select is(pg_temp.n(), (select v from c where k = 'raised'), 'three refreshes of last_seen_at: no audit rows');
select is((pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000501')).last_seen_at, now() + interval '45 minutes',
          'and last_seen_at did move');
-- The same column changed together with another one: recorded, both in it.
update public.alerts set last_seen_at = now() + interval '1 hour', detail = 'Changed'
where dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000501' and state = 'open';
select is(pg_temp.n(), (select v from c where k = 'raised') + 1, 'last_seen_at with another column: audited');
select is((select after ->> 'last_seen_at' from public.audit_log where table_name = 'alerts' order by at desc, id desc limit 1)::timestamptz,
          now() + interval '1 hour', 'and the row has the new last_seen_at');
-- Engine changes other than the refresh are recorded: the severity rises three days on.
select pg_temp.run('task_overdue', now() + interval '3 days');
select is(pg_temp.n(), (select v from c where k = 'raised') + 3,
          'an engine change: audited (the severity and text, then the level)');
-- A person's change: recorded. (P1-T13 round 3d, D2: the alert is at level 1 now, so "I'm on it" is the
-- Team Lead's, whom the ladder reached, not the owner's.)
select is(pg_temp.act(pg_temp.p(9), format('select * from public.alert_act(%L, ''acknowledge'', ''On it'')',
                   (pg_temp.live('task_overdue:d9000000-0000-4000-8000-000000000501')).id)), 'ok', 'the Team Lead the ladder reached acknowledges it');
select is(pg_temp.n(), (select v from c where k = 'raised') + 4, 'a person''s change: audited');
-- Other tables are untouched by the list: a task's updated_at alone is recorded.
insert into c values ('tasks', (select count(*)::int from public.audit_log where table_name = 'tasks'));
update public.tasks set updated_at = now() + interval '1 minute' where key = 'KG-9501';
select is((select count(*)::int from public.audit_log where table_name = 'tasks'), (select v from c where k = 'tasks') + 1,
          'the list is per table: another table''s one-column change is audited');
-- A no-op update is still not recorded (P1-T05).
update public.alerts set last_seen_at = last_seen_at where dedupe_key = 'task_overdue:d9000000-0000-4000-8000-000000000501';
select is(pg_temp.n(), (select v from c where k = 'raised') + 4, 'nothing changed, nothing recorded');

select * from finish();
rollback;
