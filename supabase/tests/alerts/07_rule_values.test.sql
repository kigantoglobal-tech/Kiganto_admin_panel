-- P1-T13: alert_rules values (P1-T04 security R2-L4): params keep exactly the keys each rule defines,
-- with values of the same kind; escalation ladders have the shape the engine reads; the values are used.
-- Who may change which column is P1-T04's guard_alert_rules (pinned in rls/22_collab and
-- rls/24_security_r2); it runs first, so a column the caller may not touch is still 42501.
-- And alert_rules_overview, what /admin/alert-rules reads.
-- 02 Business Head (every rule), 14 Portal Admin (enabled and params of the 3 integration rules), 10 an employee.
begin;
select plan(44);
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

create function pg_temp.rp(n int, code text, params text) returns text language sql as $$
  select pg_temp.run_as(pg_temp.p(n), format('update public.alert_rules set params = %L::jsonb where code = %L', params, code));
$$;
create function pg_temp.re(n int, code text, ladder text) returns text language sql as $$
  select pg_temp.run_as(pg_temp.p(n), format('update public.alert_rules set escalation = %L::jsonb where code = %L', ladder, code));
$$;

-- ---------------------------------------------------------------- params: exactly the rule's keys
select is(pg_temp.rp(2, 'task_blocked', '{"days": 2}'), '1', 'params: a changed threshold is fine');
select is(pg_temp.rp(2, 'task_blocked', '{"days": 2, "hours": 5}'), '22023', 'params: a key the rule does not define is refused');
select is(pg_temp.rp(2, 'task_blocked', '{}'), '22023', 'params: a missing key is refused');
select is(pg_temp.rp(2, 'task_blocked', '{"days": "2"}'), '22023', 'params: a number stays a number');
select is(pg_temp.rp(2, 'task_blocked', '{"days": 0}'), '22023', 'params: at least 1');
select is(pg_temp.rp(2, 'task_blocked', '{"days": 2.5}'), '22023', 'params: whole numbers');
select is(pg_temp.rp(2, 'task_blocked', '{"days": 10000001}'), '22023', 'params: at most 10,000,000');
select is(pg_temp.rp(2, 'task_blocked', '[2]'), '22023', 'params: an object');
select is(pg_temp.run_as(pg_temp.p(2), 'update public.alert_rules set params = null where code = ''task_blocked'''), '22023',
          'params: not null');
select is(pg_temp.act(pg_temp.p(2), 'update public.alert_rules set params = ''{"hours": 1}'' where code = ''task_blocked'''),
          '22023: params of task_blocked take exactly these keys: days', 'params: the message names the keys');
select is(pg_temp.rp(2, 'task_review_waiting', '{"working_days": 2}'), '1', 'params: another threshold is fine');
select is(pg_temp.rp(2, 'daily_update_missing', '{"remind": "17:30"}'), '22023',
          'params: the reminder time is settings.daily_update_reminder, not a param (P1-T15 round 2: one source)');
select is(pg_temp.rp(2, 'daily_update_missing', '{"remind": "17:30", "cutoff": "19:30"}'), '22023',
          'params: the cut-off is settings.daily_update_cutoff, not a param (P1-T15 round 2: one source)');
select is(pg_temp.rp(2, 'weekly_summary_missing', '{"due": "Tue 10:00"}'), '22023',
          'params: the due time is settings.weekly_summary_due, not a param (P1-T15 round 2: one source)');
select is(pg_temp.rp(2, 'decision_overdue', '{}'), '1', 'params: a rule without thresholds keeps {}');
select is(pg_temp.rp(2, 'decision_overdue', '{"days": 1}'), '22023', 'params: and takes none');
select is(pg_temp.rp(2, 'params_unknown_rule', '{}'), '0', 'params: no such rule, nothing changes');
-- The Portal Admin, on the integration rules (rls/24_security_r2 L-4).
select is(pg_temp.rp(14, 'integration_stale', '{}'), '1', 'Portal Admin: integration_stale keeps {}');
select is(pg_temp.rp(14, 'integration_stale', '{"hours": 6}'), '22023',
          'Portal Admin: integration_stale defines no thresholds, so {"hours": 6} is refused (R2-L4)');
select is(pg_temp.rp(14, 'work_sheet_sync_failed', '{"runs": 5}'), '1', 'Portal Admin: work_sheet_sync_failed runs');
select is(pg_temp.rp(14, 'work_sheet_sync_failed', '{"runs": 5, "x": 1}'), '22023', 'Portal Admin: no extra keys either');
select is(pg_temp.re(14, 'work_sheet_sync_failed', '[{"level": 1, "to": ["manager"], "after_hours": 1}]'), '42501',
          'Portal Admin: the escalation is not theirs (guard_alert_rules first)');
select is(pg_temp.rp(10, 'task_blocked', '{"days": 2}'), '0', 'an employee changes no rule');

-- ---------------------------------------------------------------- escalation: the ladder's shape
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "after_hours": 2}, {"level": 3, "to": ["business_head", "founder"], "after_working_days": 2}]'),
          '1', 'escalation: a ladder of steps');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["team_lead"], "next_working_day_at": "09:30", "owner_role": "employee"}]'),
          '1', 'escalation: next_working_day_at and owner_role');
select is(pg_temp.re(2, 'task_blocked', null), '1', 'escalation: null, back to the default');
select is(pg_temp.re(2, 'task_blocked', '{"level": 1}'), '22023', 'escalation: a list');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 2, "to": ["manager"], "after_hours": 1}, {"level": 1, "to": ["manager"], "after_hours": 2}]'),
          '22023', 'escalation: levels go up');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 4, "to": ["manager"], "after_hours": 1}]'), '22023', 'escalation: levels 1 to 3');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["ceo"], "after_hours": 1}]'), '22023', 'escalation: known targets only');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": [], "after_hours": 1}]'), '22023', 'escalation: someone to tell');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"]}]'), '22023', 'escalation: a timing');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "after_hours": 1, "after_working_days": 1}]'), '22023',
          'escalation: one timing');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "after_hours": -1}]'), '22023', 'escalation: a positive time');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "next_working_day_at": "9:30"}]'), '22023', 'escalation: HH:MM');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "after_hours": 1, "email": "x@kigantoglobal.test"}]'), '22023',
          'escalation: no other keys');
select is(pg_temp.re(2, 'task_blocked', '[{"level": 1, "to": ["manager"], "after_hours": 1, "owner_role": "king"}]'), '22023',
          'escalation: owner_role is a role');

-- ---------------------------------------------------------------- the values are used
select is(pg_temp.act(pg_temp.p(2), 'update public.alert_rules set params = ''{"days": 2}'', escalation = ''[{"level": 1, "to": ["manager"], "after_hours": 1}]'' where code = ''task_blocked'''),
          'ok', 'the Business Head lowers task_blocked to 2 days and sets a one-hour ladder');
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, created_at, updated_at)
values ('d9000000-0000-4000-8000-000000000701', 'KG-9701', 'Stuck', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10),
        'blocked', '2027-04-01 05:00+00', 's', '2027-02-01 06:00+00', '2027-03-01 00:00+00');
select pg_temp.run('task_blocked', '2027-03-03 06:00+00');
select ok((pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000701')).id is not null,
          'a lowered threshold is used: blocked 2 days is enough now');
select pg_temp.run('task_blocked', '2027-03-03 07:01+00');
select is((pg_temp.live('task_blocked:d9000000-0000-4000-8000-000000000701')).escalation_level, 1, 'a changed ladder is used');

-- ---------------------------------------------------------------- alert_rules_overview
select is(pg_temp.val(pg_temp.p(10), 'select count(*) || '' '' || count(*) filter (where can_edit) || '' '' || count(*) filter (where runs) from public.alert_rules_overview()'),
          '45 0 17', 'overview: every rule; an employee edits none; 17 run so far (P1-T20 and P1-T21 added 2 each, P2-T01 and P2-T07 1 each)');
select is(pg_temp.val(pg_temp.p(2), 'select count(*) filter (where can_edit) || '' '' || min(array_to_string(editable_columns, '','')) from public.alert_rules_overview()'),
          '45 enabled,severity,params,escalation,manual_resolve', 'overview: the Business Head edits every rule and column');
select is(pg_temp.val(pg_temp.p(14), 'select string_agg(code || '' '' || array_to_string(editable_columns, '',''), ''; '' order by code) from public.alert_rules_overview() where can_edit'),
          'ad_account_disconnected enabled,params; integration_stale enabled,params; work_sheet_sync_failed enabled,params',
          'overview: the Portal Admin, enabled and params of the integration rules');
select is(pg_temp.val(pg_temp.p(10), 'select param_defaults::text || '' '' || run_bucket || '' '' || (escalation_in_force -> 0 ->> ''after_hours'') from public.alert_rules_overview() where code = ''task_overdue'''),
          '{"tl_after_days": 3, "top_after_days": 7} 15m 72', 'overview: the keys params take, the run, the ladder in force');

select * from finish();
rollback;
