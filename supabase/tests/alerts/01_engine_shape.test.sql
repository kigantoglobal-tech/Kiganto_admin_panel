-- P1-T13: the alert engine's shape: the rule registry, the spec's parameters against the seeded rules,
-- the default ladders, the grants, the triggers. Behaviour is in 02 to 07 and 90.
begin;
select plan(27);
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

-- ---------------------------------------------------------------- registry
select is((select string_agg(code || ' ' || bucket, ', ' order by code) from alerts.rules()),
          'access_request_pending hourly, ad_account_disconnected 15m, ad_spend_cap hourly, blocker_unowned hourly, '
          'brand_health_red 15m, budget_pacing_off daily, call_notes_missing hourly, call_unclaimed hourly, '
          'capacity_overload daily, client_issue_raised 15m, client_issue_sla 15m, client_report_not_sent 15m, creative_fatigue daily, '
          'daily_update_missing 15m, deal_stuck daily, decision_overdue daily, deliverables_behind daily, '
          'growth_plan_missing daily, handoff_not_accepted hourly, integration_stale 15m, invoice_not_sent daily, '
          'invoice_unpaid daily, joiner_not_signed_in daily, joiner_setup_stale daily, joining_documents_due daily, '
          'meeting_conflict 15m, onboarding_incomplete daily, posts_behind_plan daily, proposal_approval_waiting daily, '
          'proposal_followup_due daily, qc_skipped 15m, remark_overdue 15m, renewal_due daily, roas_below_floor daily, '
          'setup_incomplete daily, setup_request_pending hourly, sow_approval_waiting daily, sow_not_signed daily, '
          'studio_item_late daily, task_blocked 15m, task_overdue 15m, task_review_waiting 15m, tracking_check_due daily, '
          'weekly_summary_missing 15m, work_sheet_rows_invalid 15m, work_sheet_sync_failed 15m',
          'the engine runs every built rule (one more per task that adds one), each in its schedule');
select is((select count(*)::int from alerts.rules() r
           where to_regprocedure('alerts.rule_' || r.code || '(timestamptz)') is not null
             and (select p.prorettype = 'alerts.hit'::regtype and p.proretset
                  from pg_proc p where p.oid = to_regprocedure('alerts.rule_' || r.code || '(timestamptz)'))), 46,
          'every registered rule is alerts.rule_<code>(timestamptz) returning setof alerts.hit');
select is((select count(*)::int from alerts.rules() r where not exists (select 1 from public.alert_rules a where a.code = r.code)), 0,
          'every registered rule is a seeded alert rule');
select is((select count(*)::int from alerts.rules() r where r.cleared !~ '^Cleared: .+\.$'), 0,
          'every rule has a "Cleared: ..." note');
select is((select count(*)::int from alerts.rules() r
           where exists (select 1 from unnest(r.first_also) t where t <> all (alerts.targets_known()))), 0,
          'first responders are known targets');

-- ---------------------------------------------------------------- the spec's parameters (R2-L4)
select is((select count(*)::int from alerts.param_spec()), (select count(*)::int from public.alert_rules),
          'alerts.param_spec covers every seeded rule (47)');
select is((select count(*)::int from public.alert_rules a full join alerts.param_spec() s on s.code = a.code
           where a.code is null or s.code is null
              or array(select k from jsonb_object_keys(a.params) k order by 1) is distinct from array(select k from jsonb_object_keys(s.params) k order by 1)
              or exists (select 1 from jsonb_each(a.params) e where jsonb_typeof(e.value) is distinct from jsonb_typeof(s.params -> e.key))), 0,
          'alerts.param_spec has the seeded rules'' keys and kinds (spec/alert_rules.json)');
select is((select count(*)::int from public.alert_rules a where alerts.params_problem(a.code, a.params) is not null), 0,
          'every seeded params value passes the check');

-- ---------------------------------------------------------------- default ladders
select is((select count(*)::int from alerts.rules() r where alerts.ladder_problem(alerts.ladder(r.code)) is not null
             or (jsonb_array_length(alerts.ladder(r.code)) = 0 and r.code not in ('client_issue_raised', 'meeting_conflict', 'integration_stale', 'ad_spend_cap', 'roas_below_floor'))), 0,
          'every rule has a valid default ladder, its parameters filled in (meeting_conflict raises its own alert for the Head of Sales, client calls only: P2-T08; integration_stale its own for the Digital Marketing Head, ads data only: P3-T01; ad_spend_cap and roas_below_floor tell the Digital Marketing Head at their second step: P3-T04; client_issue_raised gives way to client_issue_sla, which has one: P5 live)');
select is(alerts.ladder('task_overdue'),
          '[{"to": ["team_lead"], "level": 1, "after_hours": 72}, {"to": ["business_head", "founder"], "level": 3, "after_hours": 168}]'::jsonb,
          'task_overdue: the Team Lead (round 3, QA note 6) after tl_after_days, the Business Head and the Founder after top_after_days');
select is(alerts.ladder('decision_overdue'),
          '[{"to": ["founder"], "level": 3, "owner_role": "business_head", "after_hours": 24}]'::jsonb,
          'decision_overdue: the Founder when the Business Head decides');

-- ---------------------------------------------------------------- run
select throws_ok($$select alerts.run('weekly')$$, '22023', 'alerts.run: schedule is 15m, hourly, daily or all',
                 'alerts.run takes a known schedule');
select is((select array_agg(k order by k) from jsonb_object_keys(alerts.run('hourly', now())) k),
          '{changed,cleared,escalated,raised,reopened,rules,touched}'::text[], 'alerts.run returns its counts');

-- ---------------------------------------------------------------- grants
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
           where has_schema_privilege(r, 'alerts', 'usage')), 0, 'nobody but the owner uses schema alerts');
select is((select count(*)::int from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r
           where p.pronamespace = 'alerts'::regnamespace and has_function_privilege(r, p.oid, 'execute')), 0,
          'no API role executes an alerts function (pg_cron runs them as the owner)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'alerts'::regnamespace
           and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0,
          'every alerts function pins its search_path');
select is((select string_agg(p.proname || ' ' || has_function_privilege('authenticated', p.oid, 'execute') || ' '
                             || has_function_privilege('anon', p.oid, 'execute'), ', ' order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('alert_act', 'alert_badges_for', 'alert_rules_overview')),
          'alert_act true false, alert_badges_for true false, alert_rules_overview true false',
          'the UI''s RPCs: signed-in users, never anon');
select is((select prosecdef::text || ' ' || (select prosecdef from pg_proc where oid = 'public.alert_badges_for(jsonb)'::regprocedure)
           from pg_proc where oid = 'public.alert_act(uuid,text,text,timestamptz,uuid)'::regprocedure),
          'false false', 'alert_act and alert_badges_for run as the caller (RLS decides)');
-- Round 2 (decision 3): the people an escalation reached see the alert.
select is((select array[p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ','),
                        has_function_privilege('authenticated', p.oid, 'execute')::text,
                        has_function_privilege('anon', p.oid, 'execute')::text]
           from pg_proc p where p.oid = 'public.can_see_alert_reached(text,uuid,uuid,int)'::regprocedure),
          array['true', 's', 'search_path=public, pg_temp', 'true', 'false'],
          'can_see_alert_reached: definer, stable, search_path set; signed-in users, never anon');
-- P5 speed: the policy says the same with sets; rls/91_read_speed holds it to can_see_alert_for, can_see_record and
-- can_see_alert_reached, row by row. A change of its text is pinned here: change that test with it.
select is((select md5(regexp_replace(qual, '\s+', ' ', 'g')) from pg_policies where schemaname = 'public' and tablename = 'alerts' and policyname = 'alerts_select'),
          '515e1ab9c0bebb5b3143a1db82c65793',
          'alerts_select: the owner''s line and top, the record''s readers, and (above level 0, round 3 L-4) the people its escalation reached for the rule''s owner (M-1)');
select is((select qual || ' / ' || with_check from pg_policies where schemaname = 'public' and tablename = 'alerts' and policyname = 'alerts_update'),
          '(( SELECT can_see_alert_for(alerts.owner_id, alerts.rule_code) AS can_see_alert_for) OR (( SELECT delegated_to_me(alerts.owner_id, ''alerts''::text) AS delegated_to_me) AND (( SELECT my_role() AS my_role) IS DISTINCT FROM ''portal_admin''::app_role) AND ( SELECT can_see_record(alerts.record_type, alerts.record_id) AS can_see_record))) / (( SELECT can_see_alert_for(alerts.owner_id, alerts.rule_code) AS can_see_alert_for) OR (( SELECT delegated_to_me(alerts.owner_id, ''alerts''::text) AS delegated_to_me) AND (( SELECT my_role() AS my_role) IS DISTINCT FROM ''portal_admin''::app_role) AND ( SELECT can_see_record(alerts.record_type, alerts.record_id) AS can_see_record)))',
          'alerts_update: the owner''s line and top, and (P1-T17) the owner''s alerts delegate while they can see the record, never the Portal Admin (P1-T07 round 3)');
select is(has_table_privilege('authenticated', 'public.alerts', 'update'), false, 'alerts: no table-wide UPDATE for API users');
select is((select array_agg(column_name::text order by column_name) from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'alerts' and grantee = 'authenticated' and privilege_type = 'UPDATE'),
          '{ack_note,owner_id,resolution_note,snoozed_until,state}'::text[],
          'alerts: API users update only the state, notes, snooze and owner (P1-T04 L-5)');

-- ---------------------------------------------------------------- triggers
select is((select string_agg(tgname, ', ' order by tgname) from pg_trigger
           where tgrelid = 'public.alerts'::regclass and not tgisinternal),
          '_stamp_actor, alerts_20_guard, alerts_21_guard_delegate, alerts_25_handover, alerts_30_after_update, alerts_40_tell_ads_head, audit_row_change, audit_truncate, zz_live_mark',
          'alerts: the triggers (P1-T17 adds alerts_21_guard_delegate, P3-T04 alerts_40_tell_ads_head, P5 live zz_live_mark)');
select is((select string_agg(tgname, ', ' order by tgname) from pg_trigger
           where tgrelid = 'public.alert_rules'::regclass and not tgisinternal and tgtype & 2 = 2),
          'guard_alert_rules, values_check', 'alert_rules: P1-T04''s guard, then the values check (BEFORE triggers fire in name order)');
select is((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid
           where t.tgname = 'alerts_20_guard' and p.prosecdef), 0, 'the alerts guard runs as the caller');

-- ---------------------------------------------------------------- realtime
select is((select count(*)::int from pg_publication_tables where tablename in ('alerts', 'alert_events', 'alert_rules')), 0,
          'alerts are not published to Realtime (the UI follows the notifications stream, which carries alert_id)');

select * from finish();
rollback;
