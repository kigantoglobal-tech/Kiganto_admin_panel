-- P4-T11: what /admin/settings, /admin/alert-rules and /admin/audit gained in 36_admin_pages: the checks on settings
-- values and alert thresholds, the three page functions, the reply-by setting and the indexes of the log.
-- 01 Founder, 02 Business Head, 09 Team Lead, 14 Portal Admin (seed). Everything is rolled back.
begin;
select plan(60);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as that person. Kept when it works ('ok <rows>'); else the message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    res := 'ok ' || c;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.put(n int, k text, v text) returns text language sql as $$
  select pg_temp.act(n, format('update public.settings set value = %L::jsonb where key = %L', v, k));
$$;

-- ---------------------------------------------------------------- the seeded values fit their rules
-- Not every key needs a rule: one that a later task adds keeps the shape of its value.
select ok((select count(*) from public.settings s where private.setting_rule(s.key) is not null) >= 25, 'the keys of today have a rule');
select is_empty(
  $$ select s.key || ': ' || private.setting_problem(private.setting_rule(s.key), s.value, s.value) from public.settings s
     where private.setting_problem(private.setting_rule(s.key), s.value, s.value) is not null $$,
  'and every value of the seed fits');
select is(private.setting_rule('a_key_of_a_later_task'), null, 'an unknown key has no rule');

-- ---------------------------------------------------------------- wrong values, with the reason
select is(pg_temp.put(1, 'digest_time', '"08:30"'), 'ok 1', 'time: the Founder changes the digest time');
select is(pg_temp.put(1, 'digest_time', '"8:30"'), '22023 The value must be a time from 00:00 to 23:59, such as 19:00.', 'time: HH:MM');
select is(pg_temp.put(1, 'digest_time', '"24:00"'), '22023 The value must be a time from 00:00 to 23:59, such as 19:00.', 'time: 24:00 is none');
select is(pg_temp.put(1, 'digest_time', '830'), '22023 The value must be a time from 00:00 to 23:59, such as 19:00.', 'time: not a number');
select is(pg_temp.put(1, 'digest_time', 'null'), '22023 The value is missing.', 'time: not empty');
select is(pg_temp.put(2, 'working_hours', '{"start": "18:30", "end": "09:30"}'), '22023 Start must be before end.',
          'office hours: the end comes after the start, or every SLA would stop');
select is(pg_temp.put(2, 'working_hours', '{"start": "09:30"}'), '22023 The value must keep its parts.', 'office hours: both parts');
select is(pg_temp.put(2, 'working_hours', '{"start": "10:00", "end": "19:00"}'), 'ok 1', 'office hours: the Business Head changes them');
select is(pg_temp.put(1, 'daily_update_reminder', '"19:00"'),
          '22023 The reminder (19:00) must be before the cut-off (19:00). Change the other one first.', 'the reminder comes before the cut-off');
select is(pg_temp.put(1, 'daily_update_cutoff', '"17:00"'),
          '22023 The reminder (18:00) must be before the cut-off (17:00). Change the other one first.', 'and the cut-off after the reminder');
select is(pg_temp.put(1, 'weekly_summary_due', '{"weekday": 8, "time": "11:00"}'),
          '22023 Weekday must be a day of the week, 1 (Monday) to 7 (Sunday).', 'weekday: 1 to 7');
select is(pg_temp.put(1, 'review_sla_working_days', '0'), '22023 The value must be a whole number from 1 to 20 working days.', 'number: the limits');
select is(pg_temp.put(1, 'review_sla_working_days', '1.5'), '22023 The value must be a whole number from 1 to 20 working days.', 'number: whole');
select is(pg_temp.put(1, 'review_sla_working_days', '"2"'), '22023 The value must be a whole number from 1 to 20 working days.', 'number: not text');
select is(pg_temp.put(1, 'client_issue_sla_hours', '{"critical": 5, "high": 4, "medium": 9, "low": 18}'),
          '22023 High cannot be shorter than critical.', 'SLA: the more serious, the sooner');
select is(pg_temp.put(1, 'billing_rules', '{"min_monthly_per_category_paise": -1, "min_per_deed_paise": 10000000}'),
          '22023 Min monthly per category must be a whole number from 0 to 10000000 rupees.', 'money: the limits, in rupees');
select is(pg_temp.put(1, 'internal_brands_in_revenue', '"no"'), '22023 The value must be yes or no.', 'yes or no');
select is(pg_temp.put(1, 'meta_attribution', '{"click_days": 5, "view_days": 1}'), '22023 Click days must be one of the choices offered.', 'choice');
select is(pg_temp.put(1, 'remark_default_reply_by', '{"instruction": "next_working_day_end", "question": "next_working_day_end", "feedback": "2_working_days", "decision": "2_working_days", "escalation": "2_working_days"}'),
          '22023 Escalation must be one of the choices offered.', 'an escalation is counted in working hours (KPI BH-04)');
select is(pg_temp.put(1, 'page_owners', (select (value || '{"sales": "department_lead"}')::text from public.settings where key = 'page_owners')),
          '22023 Sales must be one of the choices offered.', 'page owners: Sales has no department whose lead could answer');
select is(pg_temp.put(14, 'people_sheets_folder', '"  "'), '22023 The value cannot be empty.', 'text: not empty; the Portal Admin is checked too');
select is(pg_temp.put(14, 'joiner_tools', '[{"code": "a_b", "label": "A", "owner": "hr"}, {"code": "a_b", "label": "B", "owner": "hr"}]'),
          '22023 Two entries have the same code.', 'list: no code twice');
select is(pg_temp.put(14, 'joiner_tools', '[{"code": "a_b", "label": "A", "owner": "hr"}, {"code": "x y", "label": "B", "owner": "hr"}]'),
          '22023 Entry 2: Code has 2 to 40 small letters, digits and underscores, and starts with a letter.', 'list: which entry is wrong');
select is(pg_temp.put(14, 'joiner_tools', '[{"code": "a_b", "label": "A", "owner": "ceo"}]'),
          '22023 Entry 1: Owner must be one of the choices offered.', 'list: a known owner');
select ok(pg_temp.put(1, 'timezone', '"Nowhere"') like '22023 %', 'time zone: a real one');

-- ---------------------------------------------------------------- who, and a key of a later task
select is(pg_temp.put(9, 'digest_time', '"10:00"'), 'ok 0', 'a Team Lead changes nothing');
select is(pg_temp.put(14, 'digest_time', '"10:00"'), 'ok 0', 'nor the Portal Admin a key that is not theirs');
insert into public.settings (key, value, description) values
  ('t411_later', '{"at": "10:00", "times": 3, "on": true, "names": ["a"]}', 'A key of a later task');
select is(pg_temp.put(1, 't411_later', '{"at": "11:00", "times": 4, "on": false, "names": ["b", "c"]}'), 'ok 1', 'a key without a rule keeps its shape');
select is(pg_temp.put(1, 't411_later', '{"at": "11 am", "times": 4, "on": false, "names": []}'),
          '22023 At must be a time from 00:00 to 23:59, such as 19:00.', 'a time stays a time');
select is(pg_temp.put(1, 't411_later', '{"at": "11:00", "times": -4, "on": false, "names": []}'), '22023 Times cannot be below 0.', 'a count stays a count');
select is(pg_temp.put(1, 't411_later', '{"at": "11:00", "times": 4, "on": false}'),
          '22023 The value must keep its parts: At, Names, On, Times.', 'no part gets lost');
select is(pg_temp.put(1, 't411_later', '"x"'), '22023 The value must keep its parts.', 'and it stays a group');
select lives_ok($$ update public.settings set value = '"x"' where key = 't411_later' $$, 'a migration or a job is not bound');

-- ---------------------------------------------------------------- settings_overview
select is(pg_temp.val(1, 'select count(*) || '' '' || count(*) filter (where can_edit) from public.settings_overview()'),
          (select count(*) || ' ' || count(*) from public.settings), 'overview: the Founder changes every key');
select is(pg_temp.val(2, 'select count(*) filter (where can_edit)::text from public.settings_overview()'),
          (select count(*)::text from public.settings), 'overview: so does the Business Head');
select is(pg_temp.val(14, 'select string_agg(key, '','' order by key) from public.settings_overview() where can_edit'),
          'joiner_tools,notification_email_delay_min,people_sheets_folder,sheet_sync_minutes', 'overview: the Portal Admin, the platform keys');
select is(pg_temp.val(9, 'select count(*)::text from public.settings_overview()'), '0', 'overview: nothing for a Team Lead');
select is(pg_temp.val(2, 'select changed_by || '' '' || (changed_at = now()) from public.settings_overview() where key = ''digest_time'''),
          (select coalesce(display_name, full_name) || ' true' from public.people where id = pg_temp.p(1)), 'overview: who changed it last, and when');
select is(pg_temp.val(2, 'select (changed_at is null)::text from public.settings_overview() where key = ''quiet_hours'''), 'true', 'overview: never changed');
select is(pg_temp.val(1, 'select string_agg(in_use::text, '' '' order by key) from public.settings_overview() where key in (''digest_time'', ''t411_later'')'),
          'true false', 'overview: whether anything reads the key');

-- ---------------------------------------------------------------- thresholds
create function pg_temp.par(n int, c text, v text) returns text language sql as $$
  select pg_temp.act(n, format('update public.alert_rules set params = %L::jsonb where code = %L', v, c));
$$;
select is(pg_temp.par(1, 'deal_stuck', '{"days": 366}'), '22023 params.days is a whole number from 1 to 365',
          'threshold: at most a year; ten million days are outside the calendar and stopped the whole run');
select is(pg_temp.par(1, 'deal_stuck', '{"days": 365}'), 'ok 1', 'threshold: a year is fine');
select lives_ok($$ select alerts.run('all', now(), 'deal_stuck') $$, 'and the rule runs with it');
select is(pg_temp.par(1, 'ad_spend_cap', '{"warn_pct": 100, "over_pct": 100}'), '22023 params.warn_pct must be below params.over_pct', 'threshold: the warning comes first');
select is(pg_temp.par(1, 'invoice_not_sent', '{"day": 31}'), '22023 params.day is a whole number from 1 to 28', 'threshold: a day every month has');

-- ---------------------------------------------------------------- alert_rules_state
insert into public.alerts (rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path, state) values
  ('deal_stuck', 't411:1', 'opportunity', pg_temp.p(5), 'medium', 'T', 'D', '/', 'open'),
  ('deal_stuck', 't411:2', 'opportunity', pg_temp.p(5), 'medium', 'T', 'D', '/', 'snoozed'),
  ('deal_stuck', 't411:3', 'opportunity', pg_temp.p(5), 'medium', 'T', 'D', '/', 'resolved');
select is(pg_temp.val(2, 'select open_count || '' '' || (limits -> ''days'' ->> ''max'') || '' '' || (standard_ladder -> 0 ->> ''after_working_days'') from public.alert_rules_state() where code = ''deal_stuck'''),
          '2 365 1', 'rules: open alerts, limits and the standard escalation');
select is(pg_temp.val(14, 'select string_agg(code, '','' order by code) from public.alert_rules_state() where open_count is not null'),
          'ad_account_disconnected,integration_stale,work_sheet_sync_failed', 'rules: the Portal Admin learns the open alerts of the integration rules only');
select is(pg_temp.val(9, 'select count(*)::text from public.alert_rules_state()'), '0', 'rules: nothing for a Team Lead');

-- ---------------------------------------------------------------- audit_coverage
select is(pg_temp.val(1, 'select string_agg(table_name || ''.'' || column_name, '','' order by table_name, column_name) from public.audit_coverage() where kind = ''hidden'' and table_name in (''people'', ''people_costs'', ''brand_contacts'')'),
          'brand_contacts.email,brand_contacts.phone,people.auth_user_id,people_costs.monthly_cost', 'coverage: the hidden columns by name');
select is(pg_temp.val(1, 'select string_agg(table_name || ''.'' || column_name, '','' order by table_name) from public.audit_coverage() where kind = ''ignored'''),
          'alerts.last_seen_at,thread_participants.last_read_at', 'coverage: the columns that are not recorded');
select is(pg_temp.val(14, 'select string_agg(table_name, '','' order by table_name) from public.audit_coverage() where kind = ''table'''),
          array_to_string(private.portal_admin_audit_tables(), ','), 'coverage: the Portal Admin, its configuration tables');
select is(pg_temp.val(9, 'select count(*)::text from public.audit_coverage()'), '0', 'coverage: nothing for a Team Lead');
select is(pg_temp.val(1, 'select (count(*) = (select count(*) from pg_trigger where tgname = ''audit_row_change''))::text from public.audit_coverage() where kind = ''table'''),
          'true', 'coverage: the Founder, every table that has the trigger');

-- ---------------------------------------------------------------- reply-by
update public.settings set value = '{"start": "09:30", "end": "18:30"}' where key = 'working_hours';
select is(threads.default_due('feedback', pg_temp.p(10)),
          work.working_day_end(work.add_working_days(work.local_date(now()), 2, pg_temp.p(10))), 'reply-by: the standard, 2 working days for feedback');
update public.settings set value = value || '{"feedback": "9_working_hours", "question": "3_working_days", "escalation": "soon"}' where key = 'remark_default_reply_by';
select is(array[threads.default_due('feedback', pg_temp.p(10)), threads.default_due('question', pg_temp.p(10)), threads.default_due('escalation', pg_temp.p(10))],
          array[work.add_working_hours(now(), 9, pg_temp.p(10)), work.working_day_end(work.add_working_days(work.local_date(now()), 3, pg_temp.p(10))),
                work.add_working_hours(now(), 4, pg_temp.p(10))], 'reply-by: the setting decides; an unreadable value means the standard time');
select is(threads.default_due('note', pg_temp.p(10)), null, 'reply-by: a note has none');

-- ---------------------------------------------------------------- the log's indexes
select is((select array_agg(regexp_replace(indexdef, '^.* USING ', '') order by indexname) from pg_indexes
           where tablename = 'audit_log' and indexname in ('audit_log_record_at_id_idx', 'audit_log_actor_at_id_idx', 'audit_log_action_at_id_idx')),
          array['btree (action, at DESC, id DESC)', 'btree (actor_id, at DESC, id DESC)', 'btree (record_id, at DESC, id DESC) WHERE (record_id IS NOT NULL)'],
          'audit_log: by action, person and record, newest first');

select * from finish();
rollback;
