-- P1-T13: alert text never copies hidden content (P1-T04 security round 2 I-1). The Founder, the
-- Business Head and the owner's line read an alert through the owner path (can_see_alert_for) even when
-- they cannot read its record, so no alert (title, detail, link), alert event or alert notification may
-- carry free text from the record. Every free-text source the work rules touch gets a marker, every rule
-- runs, the ladders climb, and the marker must be nowhere.
begin;
select plan(9);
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
-- Quieter runs: only person 10 owes daily updates here.
update public.people set daily_update_required = false where id not in (pg_temp.p(10));

insert into public.tasks (id, key, title, description, acceptance_criteria, department_id, assigned_by, assignee_id, reviewer_id,
                          status, due_at, effort, blocked_reason, created_at, updated_at, submitted_at)
values
  ('d9000000-0000-4000-8000-000000000901', 'KG-9901', 'ZQXSECRET title', 'ZQXSECRET description', 'ZQXSECRET criteria',
   pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9), 'blocked', '2027-03-01 05:00+00', 'xl',
   'ZQXSECRET reason', '2027-02-01 06:00+00', '2027-02-20 06:00+00', null),
  ('d9000000-0000-4000-8000-000000000902', 'KG-9902', 'ZQXSECRET title', 'ZQXSECRET description', null,
   pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), pg_temp.p(9), 'submitted', '2027-04-01 05:00+00', 'xl',
   null, '2027-02-01 06:00+00', '2027-02-20 06:00+00', '2027-02-25 06:00+00');
insert into public.blockers (task_id, raised_by, impact, status, created_at)
values ('d9000000-0000-4000-8000-000000000901', pg_temp.p(10), 'ZQXSECRET impact', 'open', '2027-02-20 06:00+00');
insert into public.handoffs (from_department_id, to_department_id, task_id, requested_by, due_on, status, created_at)
values (pg_temp.dept('sales'), pg_temp.dept('social_media'), 'd9000000-0000-4000-8000-000000000901', pg_temp.p(5),
        '2027-03-01', 'requested', '2027-02-20 06:00+00');
insert into public.decisions (title, context, options, recommendation, impact_if_delayed, decider_id, required_by, status)
values ('ZQXSECRET title', 'ZQXSECRET context', 'ZQXSECRET options', 'ZQXSECRET recommendation', 'ZQXSECRET impact',
        pg_temp.p(2), '2027-03-01', 'open');
insert into public.access_requests (person_id, scope_type, scope_id, reason, status, created_at)
values (pg_temp.p(10), 'department', pg_temp.dept('seo'), 'ZQXSECRET reason', 'pending', '2027-02-20 06:00+00');
-- Remarks on a task (its label is the task's key and title) and on a person record (HR's content),
-- with marked messages.
insert into public.threads (id, record_type, record_id, page_key, type, assignee_id, due_at) values
  ('09900000-0000-4000-8000-000000000901', 'task', 'd9000000-0000-4000-8000-000000000901', 'tasks', 'instruction', pg_temp.p(10), '2027-03-01 05:00+00'),
  ('09900000-0000-4000-8000-000000000902', 'person', pg_temp.p(10), 'people', 'escalation', pg_temp.p(10), '2027-03-01 05:00+00');
select is((select record_label from public.threads where id = '09900000-0000-4000-8000-000000000901') ~ 'ZQXSECRET', true,
          'the task remark''s label carries the task title (filled from the record)');
insert into public.thread_messages (thread_id, author_id, body) values
  ('09900000-0000-4000-8000-000000000901', pg_temp.p(9), 'ZQXSECRET body'),
  ('09900000-0000-4000-8000-000000000902', pg_temp.p(11), 'ZQXSECRET body');
insert into public.daily_updates (person_id, work_date, completed, blocker, submitted_at)
values (pg_temp.p(10), '2027-03-01', 'ZQXSECRET completed', 'ZQXSECRET blocker', null);
insert into public.department_summaries (department_id, week_start, milestones, client_issues)
values (pg_temp.dept('social_media'), '2027-03-01', 'ZQXSECRET milestones', 'ZQXSECRET issues');

select alerts.run('all', '2027-03-03 06:00+00') is not null;
select alerts.run('all', '2027-03-05 06:00+00') is not null;
select alerts.run('all', '2027-03-12 06:00+00') is not null;

select is((select string_agg(distinct a.rule_code, ',' order by a.rule_code) from public.alerts a
           where a.record_id in ('d9000000-0000-4000-8000-000000000901', 'd9000000-0000-4000-8000-000000000902',
                                 '09900000-0000-4000-8000-000000000901', '09900000-0000-4000-8000-000000000902')
              or a.rule_code in ('blocker_unowned', 'handoff_not_accepted', 'decision_overdue', 'access_request_pending')),
          'access_request_pending,blocker_unowned,decision_overdue,handoff_not_accepted,remark_overdue,task_blocked,task_overdue,task_review_waiting',
          'the marked records raised alerts of every rule that reads them');
select is((select count(*)::int from public.alerts where rule_code in ('daily_update_missing', 'weekly_summary_missing', 'capacity_overload')
           and record_id in (pg_temp.p(10), pg_temp.dept('social_media'))) > 0, true,
          'and the person and department rules raised theirs');
select is((select max(escalation_level) from public.alerts where rule_code = 'task_overdue' and record_id = 'd9000000-0000-4000-8000-000000000901'), 3,
          'the ladders climbed');
select is((select count(*)::int from public.alerts
           where concat_ws(' ', title, detail, link_path, link_query, ack_note, resolution_note) ~* 'ZQXSECRET'), 0,
          'no alert title, detail or link carries record text');
select is((select count(*)::int from public.alert_events where note ~* 'ZQXSECRET'), 0, 'no alert event carries record text');
select is((select count(*)::int from public.notifications where alert_id is not null
           and concat_ws(' ', title, body, link_path, link_query) ~* 'ZQXSECRET'), 0, 'no alert notification carries record text');
-- The case I-1 is about: the Founder sees the alert on a person record through the owner path without
-- reading the record (HR content); what they see is generic.
select is(pg_temp.val(pg_temp.p(1), format('select count(*) filter (where record_type = ''person'')::text || '' '' || public.can_see_record(''person'', %L)::text from public.alerts where record_id = %L',
                                           pg_temp.p(10), pg_temp.p(10))) ~ '^[1-9][0-9]* false$', true,
          'the Founder reads alerts on a person record they cannot read');
select is(pg_temp.val(pg_temp.p(1), $q$select count(*)::text from public.alerts where concat_ws(' ', title, detail, link_query) ~* 'ZQXSECRET'$q$), '0',
          'and none of them carries the marker');

select * from finish();
rollback;
