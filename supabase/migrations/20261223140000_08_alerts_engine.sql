-- P1-T13 (1 of 2): the alert engine (docs/03 §5, docs/02 Scheduled jobs; G-16).
-- The work rules themselves are the second file, 20261223140100_09_alert_rules_work.
--
--   Section A  Audit: columns whose change alone writes no audit row (audit.ignored_columns), and
--              audit.log_row_change() taught to skip them. The engine's 15-minute refresh of an open
--              alert's last_seen_at is such a change (LOG P1-T05 decision; BUILD_PLAN P1-T13).
--   Section B  Schema alerts, the hit type every rule returns, the rule registry (alerts.rules(), the
--              union of every alerts.registry_*() function) and the copy of the spec's rule parameters.
--   Section C  Helpers: rule settings, parameters, names and times, escalation targets and ladders.
--   Section D  alerts.run(schedule, now): open, touch, re-own, clear, wake, escalate, notify().
--   Section E  People's writes on alerts (P1-T04 security L-5): column grants, the guard, the event
--              log, and the RPC alert_act.
--   Section F  alert_rules values (P1-T04 security R2-L4): params keep exactly the keys each rule
--              defines; escalation ladders have a fixed shape. The RPC alert_rules_overview.
--   Section G  Read RPC for the UI: alert_badges_for.
--   Section H  Grants.
--
-- How the engine runs (docs/03 §5 "How the engine runs"):
--   * A rule is alerts.rule_<code>(p_now timestamptz) returning setof alerts.hit: one row per record
--     where the condition is true at p_now. p_now defaults to now(); tests pass other times to play
--     several runs inside one transaction.
--   * alerts.run(schedule) is called by pg_cron. The cron entries are P1-T12's 14_cron (the hook, as
--     the owner, needs no Vault secret because nothing leaves the database):
--         select cron.schedule('alerts-15m',    '*/15 * * * *', $$select alerts.run('15m')$$);
--         select cron.schedule('alerts-hourly', '5 * * * *',    $$select alerts.run('hourly')$$);
--         select cron.schedule('alerts-daily',  '30 2,3,4 * * *', $$select alerts.run('daily')$$);  -- 08:00, 09:00, 10:00 IST
--     (pg_cron uses UTC: 02:30 UTC = 08:00 IST.)
--   * One run, per rule of that schedule (enabled, and seeded in alert_rules):
--       1. the rule's hits; a hit without an owner is skipped (nobody to tell);
--       2. a hit with no open, acknowledged or snoozed alert for its dedupe_key opens one (the partial
--          unique index on alerts.dedupe_key keeps it to one), logs 'raised' and notifies the owner
--          (alert_raised, priority from the severity) and the rule's other first responders;
--       3. a hit with an alert already open touches it: last_seen_at only, which writes no audit row
--          (Section A). If its severity, text, link or owner changed, the alert is updated with them
--          (an audited change); a new owner is told. An owner a person handed the alert to stays;
--       4. an alert of the rule whose key is not among the hits is auto_resolved, with the rule's
--          "Cleared: ..." note, unless the rule is manual_resolve (it then waits for a person);
--       5. a snoozed alert whose snooze ended, or an acknowledged one 24 hours after "I'm on it" (a
--          note does not reset that clock; 10, round 3), is open again and its owner is told;
--       6. an open alert climbs its escalation ladder: every step whose time has come since the alert
--          was first seen adds its people (alert_escalated) and keeps the owner (N9);
--     A switched-off rule clears its open alerts.
--   * Everything is told through threads.notify(), which drops the actor, anyone who cannot see the alert
--     (can_see_alert_for, as that person) and people without a login.
--
-- Changed outside this task's own objects (create or replace, nothing dropped):
--   audit.log_row_change() (P1-T05): one added step, Section A. Everything else is P1-T05's text.
--   public.alerts: UPDATE for authenticated becomes column-level (Section E).

-- =====================================================================================================
-- A. Audit: columns whose change alone is not recorded
-- =====================================================================================================
-- The one list (pinned by supabase/tests/alerts/03_audit_ignore.test.sql). An UPDATE that changes only
-- these columns of that table writes no audit row; an UPDATE that also changes anything else is
-- recorded in full, these columns included.
--   alerts.last_seen_at  the engine's "still true at" stamp, refreshed for every open alert every 15
--                        minutes (docs/03 §5 step 2). Its value is also kept in the alert's events
--                        and is re-derivable from the rule; a 7-year copy every 15 minutes would only
--                        fill the log (LOG P1-T05 decision).
create or replace function audit.ignored_columns() returns table (table_name name, column_name name)
  language sql immutable set search_path = public, pg_temp as $$
  values ('alerts'::name, 'last_seen_at'::name);
$$;
comment on function audit.ignored_columns() is
  'Columns whose change alone writes no audit row (P1-T13): alerts.last_seen_at, the alert engine''s refresh.';

-- P1-T05's trigger, with one added step after "nothing changed": an update that changed only ignored
-- columns is not recorded either.
create or replace function audit.log_row_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_key text := nullif(tg_argv[0], '');
  v_masked text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}');  -- pii + secret-like columns
  v_old jsonb;
  v_new jsonb;
  v_after jsonb;
  v_actor uuid;
  v_role public.app_role;
  v_ignored text[];
  c text;
begin
  if tg_op <> 'INSERT' then
    v_old := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    v_new := to_jsonb(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;  -- nothing changed, nothing to record
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(i.column_name::text), '{}') into v_ignored
    from audit.ignored_columns() i where i.table_name = tg_table_name;
    if v_ignored <> '{}' and (v_old - v_ignored) = (v_new - v_ignored) then
      return null;  -- only ignored columns changed (P1-T13)
    end if;
  end if;

  v_after := audit.mask(v_new, v_masked);
  if tg_op = 'UPDATE' then
    foreach c in array v_masked loop
      if jsonb_typeof(v_after -> c) = 'string' and (v_old -> c) is distinct from (v_new -> c) then
        v_after := jsonb_set(v_after, array[c], '"[masked, changed]"');
      end if;
    end loop;
  end if;

  select p.id, p.role into v_actor, v_role from public.people p where p.auth_user_id = auth.uid();

  insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, before, after, ip)
  values (v_actor, v_role, lower(tg_op), tg_table_name,
          case when v_key is null then null else (coalesce(v_new, v_old) ->> v_key)::uuid end,
          audit.mask(v_old, v_masked), v_after, audit.request_ip());
  return null;
end $$;

revoke all on function audit.ignored_columns(), audit.log_row_change() from public;

-- =====================================================================================================
-- B. Schema alerts, the hit type, the registry, the spec's parameters
-- =====================================================================================================
-- The machinery runs as the owner only (pg_cron, tests as postgres). Not in api.schemas: not reachable
-- through the Data API; nobody but the owner has USAGE on it.
create schema if not exists alerts;
comment on schema alerts is 'Alert engine (P1-T13): rules alerts.rule_<code>(), alerts.run(). Not exposed through the Data API.';
revoke all on schema alerts from public;

-- The standard columns a rule returns for each record where its condition is true now (docs/03 §5).
create type alerts.hit as (
  dedupe_key text, record_type text, record_id uuid, owner_id uuid, severity public.severity,
  title text, detail text, link_path text, link_query text, brand_id uuid, department_id uuid);
comment on type alerts.hit is
  'One row of a rule: dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, link_query, brand_id, department_id (docs/03 §5).';

-- The rules the engine runs: the union of every alerts.registry_<area>() function, so each rule file
-- adds its own registry without replacing another's. Columns:
--   code        alert_rules.code; the rule function is alerts.rule_<code>(timestamptz)
--   bucket      the alerts.run schedule that evaluates it: 15m, hourly or daily (docs/02 Scheduled jobs)
--   first_also  escalation targets told together with the owner when the alert opens (spec first_to)
--   ladder      the default escalation ladder (used while alert_rules.escalation is null); a step value
--               may be {"param": "<key>", "times": n}: the rule's parameter times n (Section C)
--   cleared     the note an auto-resolved alert gets (docs/03 §5 "Cleared: ...")
create or replace function alerts.rules()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  f text;
begin
  for f in
    select p.proname::text from pg_catalog.pg_proc p
    where p.pronamespace = 'alerts'::regnamespace and p.proname like 'registry\_%' and p.pronargs = 0
    order by p.proname
  loop
    return query execute format('select r.code, r.bucket, r.first_also, r.ladder, r.cleared from alerts.%I() r', f);
  end loop;
end $$;
comment on function alerts.rules() is
  'The rules the engine runs: every alerts.registry_<area>() unioned (code, bucket, first_also, ladder, cleared).';

-- The parameters each rule defines, copied from spec/alert_rules.json (all 45 rules) with their default
-- values. alert_rules.params accepts exactly these keys, each with a value of the same kind (Section F,
-- P1-T04 R2-L4), and the engine reads only these keys. Pinned against the seeded alert_rules by
-- supabase/tests/alerts/01_engine_shape.test.sql. TODO(P1-T12): spec.py generates it (as the
-- notification kinds).
create or replace function alerts.param_spec() returns table (code text, params jsonb)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('task_overdue', '{"tl_after_days": 3, "top_after_days": 7}'::jsonb),
    ('task_blocked', '{"days": 3}'::jsonb),
    ('task_review_waiting', '{"working_days": 1}'::jsonb),
    ('daily_update_missing', '{"remind": "18:00", "cutoff": "19:00"}'::jsonb),
    ('weekly_summary_missing', '{"due": "Mon 11:00"}'::jsonb),
    ('blocker_unowned', '{"hours": 24}'::jsonb),
    ('handoff_not_accepted', '{"working_days": 1}'::jsonb),
    ('remark_overdue', '{"manager_after_hours": 24}'::jsonb),
    ('decision_overdue', '{}'::jsonb),
    ('call_unclaimed', '{"hours": 24}'::jsonb),
    ('call_notes_missing', '{}'::jsonb),
    ('deal_stuck', '{"days": 7}'::jsonb),
    ('growth_plan_missing', '{"days": 3}'::jsonb),
    ('proposal_followup_due', '{"head_after_days": 7}'::jsonb),
    ('proposal_approval_waiting', '{"days": 3}'::jsonb),
    ('below_billing_rule', '{}'::jsonb),
    ('sow_not_signed', '{"days": 3}'::jsonb),
    ('onboarding_incomplete', '{"days": 7}'::jsonb),
    ('invoice_not_sent', '{"day": 5}'::jsonb),
    ('invoice_unpaid', '{}'::jsonb),
    ('renewal_due', '{"days": 30}'::jsonb),
    ('client_issue_sla', '{}'::jsonb),
    ('brand_health_red', '{}'::jsonb),
    ('ad_spend_cap', '{"warn_pct": 85, "over_pct": 100}'::jsonb),
    ('roas_below_floor', '{"min_spend_rupees": 2000}'::jsonb),
    ('budget_pacing_off', '{"low_pct": 80, "high_pct": 110}'::jsonb),
    ('ad_account_disconnected', '{}'::jsonb),
    ('creative_fatigue', '{}'::jsonb),
    ('integration_stale', '{}'::jsonb),
    ('posts_behind_plan', '{"gap": 2}'::jsonb),
    ('qc_skipped', '{}'::jsonb),
    ('client_report_not_sent', '{}'::jsonb),
    ('studio_item_late', '{}'::jsonb),
    ('deliverables_behind', '{"pct": 20}'::jsonb),
    ('meeting_conflict', '{}'::jsonb),
    ('access_request_pending', '{"hours": 24}'::jsonb),
    ('joining_documents_due', '{}'::jsonb),
    ('joiner_not_signed_in', '{"working_days": 2}'::jsonb),
    ('setup_incomplete', '{"working_days": 3}'::jsonb),
    ('setup_request_pending', '{"working_days": 1}'::jsonb),
    ('joiner_setup_stale', '{"working_days": 2}'::jsonb),
    ('work_sheet_not_made', '{"working_days": 1}'::jsonb),
    ('work_sheet_sync_failed', '{"runs": 3}'::jsonb),
    ('work_sheet_rows_invalid', '{"working_days": 1}'::jsonb),
    ('capacity_overload', '{"pct": 120}'::jsonb);
$$;

-- Who an escalation step (or a first responder) may name (docs/03 §5 ladder):
--   manager                 the owner's manager (people.manager_id)
--   team_lead               the lead of the alert's department, else of the owner's; if that is the
--                           owner, or there is no lead, the owner's manager
--   unit_head               the head of the alert's department's unit, else of the owner's unit; if that
--                           is the owner, the owner's manager
--   operations_head, digital_marketing_head, sales_head, hr, business_head, founder
--                           everyone with access who holds that role
create or replace function alerts.targets_known() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{manager,team_lead,unit_head,operations_head,digital_marketing_head,sales_head,hr,business_head,founder}'::text[];
$$;

-- =====================================================================================================
-- C. Helpers
-- =====================================================================================================
create or replace function alerts.rule_params(p_code text) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select r.params from public.alert_rules r where r.code = p_code), '{}'::jsonb);
$$;

-- The rule's base severity (alert_rules.severity, editable by the Founder and the Business Head).
create or replace function alerts.rule_severity(p_code text) returns public.severity
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select r.severity from public.alert_rules r where r.code = p_code), 'medium'::public.severity);
$$;

-- A numeric threshold: the rule's value when it is a number, else the spec default, else p_default.
-- Only keys the rule defines are read (R2-L4).
create or replace function alerts.num(p_code text, p_key text, p_default numeric) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select (alerts.rule_params(p_code) ->> p_key)::numeric
     where jsonb_typeof(alerts.rule_params(p_code) -> p_key) = 'number'
       and exists (select 1 from alerts.param_spec() s where s.code = p_code and s.params ? p_key)),
    (select (s.params ->> p_key)::numeric from alerts.param_spec() s
     where s.code = p_code and jsonb_typeof(s.params -> p_key) = 'number'),
    p_default);
$$;

-- A text setting (times such as "19:00" or "Mon 11:00"), the same way.
create or replace function alerts.txt(p_code text, p_key text, p_default text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select alerts.rule_params(p_code) ->> p_key
     where jsonb_typeof(alerts.rule_params(p_code) -> p_key) = 'string'
       and exists (select 1 from alerts.param_spec() s where s.code = p_code and s.params ? p_key)),
    (select s.params ->> p_key from alerts.param_spec() s
     where s.code = p_code and jsonb_typeof(s.params -> p_key) = 'string'),
    p_default);
$$;

-- Higher of two severities (the enum is ordered critical, high, medium, low).
create or replace function alerts.max_severity(a public.severity, b public.severity) returns public.severity
  language sql immutable set search_path = public, pg_temp as $$
  select least(a, b);
$$;

-- notify() priority for an alert of this severity (spec notification kinds: alert_raised "by severity").
create or replace function alerts.priority_of(p_severity public.severity) returns public.notif_priority
  language sql immutable set search_path = public, pg_temp as $$
  select case p_severity when 'critical' then 'critical' when 'high' then 'high'
                         when 'medium' then 'normal' else 'low' end::public.notif_priority;
$$;

-- A person's name as the directory shows it (people is readable by everyone signed in), or "Someone".
create or replace function alerts.name_of(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select coalesce(p.display_name, p.full_name) from public.people p where p.id = p_person), 'Someone');
$$;

-- Times in alert text: IST (G-09), e.g. "21 Dec 18:30" and "Mon 21 Dec".
create or replace function alerts.at_text(p_ts timestamptz) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select to_char(p_ts at time zone work.time_zone(), 'DD Mon HH24:MI');
$$;
create or replace function alerts.day_text(p_day date) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select to_char(p_day, 'Dy DD Mon');
$$;

-- The people an escalation step or a first responder list names, for this alert's owner and
-- department (Section B, alerts.targets_known). Only people with access; never the owner.
create or replace function alerts.targets(p_targets text[], p_owner uuid, p_department uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with o as (
    select p.id, p.manager_id, p.department_id, p.unit_id from public.people p where p.id = p_owner
  ), d as (
    select d.id, d.lead_person_id, d.unit_id
    from public.departments d, o
    where d.id = coalesce(p_department, o.department_id)
  ), picked as (
    select o.manager_id as person from o where 'manager' = any (p_targets)
    union all
    select coalesce(case when coalesce(d.lead_person_id, od.lead_person_id) = o.id then o.manager_id
                         else coalesce(d.lead_person_id, od.lead_person_id) end,
                    o.manager_id)
    from o left join d on true left join public.departments od on od.id = o.department_id
    where 'team_lead' = any (p_targets)
    union all
    select case when u.head_person_id = o.id then o.manager_id else u.head_person_id end
    from o left join d on true
    left join public.business_units u on u.id = coalesce(d.unit_id, o.unit_id)
    where 'unit_head' = any (p_targets)
    union all
    select p.id from public.people p
    where p.role::text = any (p_targets)
      and p.role in ('operations_head', 'digital_marketing_head', 'sales_head', 'hr', 'business_head', 'founder')
  )
  select coalesce(array_agg(distinct x.person order by x.person), '{}')
  from picked x
  where x.person is not null and x.person is distinct from p_owner and auth_hooks.person_has_access(x.person);
$$;

-- A ladder (or a ladder template from the registry) with every {"param": k, "times": n} replaced by
-- the rule's parameter k times n.
create or replace function alerts.resolve_ladder(p_code text, p_ladder jsonb) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(
    (select jsonb_object_agg(kv.key,
              case when jsonb_typeof(kv.value) = 'object' and kv.value ? 'param'
                   then to_jsonb(alerts.num(p_code, kv.value ->> 'param', null)
                                 * coalesce((kv.value ->> 'times')::numeric, 1))
                   else kv.value end)
     from jsonb_each(s.step) kv)
    order by s.n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_ladder) = 'array' then p_ladder else '[]'::jsonb end)
       with ordinality s(step, n);
$$;

-- The ladder in force for a rule: alert_rules.escalation when set (the Founder or the Business Head),
-- else the registry's default with the rule's parameters applied.
create or replace function alerts.ladder(p_code text) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select r.escalation from public.alert_rules r where r.code = p_code and jsonb_typeof(r.escalation) = 'array'),
    alerts.resolve_ladder(p_code, (select x.ladder from alerts.rules() x where x.code = p_code)),
    '[]'::jsonb);
$$;

-- When a ladder step falls due for an alert first seen at p_first (G-09: working time only through the
-- work.* helpers, on the owner's calendar):
--   after_hours          p_first plus that many hours
--   after_working_days   p_first plus that many working days (n x the working day's hours)
--   next_working_day_at  "HH:MM" on the owner's next working day after the day p_first falls on (IST)
create or replace function alerts.step_due(p_step jsonb, p_first timestamptz, p_owner uuid) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_step ? 'after_hours' then p_first + make_interval(secs => (p_step ->> 'after_hours')::numeric * 3600)
    when p_step ? 'after_working_days' then
      work.add_working_hours(p_first, (p_step ->> 'after_working_days')::numeric * work.day_hours(), p_owner)
    when p_step ? 'next_working_day_at' then
      (work.add_working_days(work.local_date(p_first), 1, p_owner) + (p_step ->> 'next_working_day_at')::time)
        at time zone work.time_zone()
  end;
$$;

-- What is wrong with an escalation ladder, or null when it is fine. A ladder is an array of steps in
-- increasing level; each step is {"level": 1..3, "to": [targets], one timing, "owner_role"?}, with
-- exactly one timing: "after_hours" (number > 0), "after_working_days" (number > 0) or
-- "next_working_day_at" ("HH:MM"). "owner_role" limits the step to owners holding that role (the
-- decision_overdue rule escalates to the Founder only when the decider is the Business Head).
create or replace function alerts.ladder_problem(p_ladder jsonb) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s jsonb;
  v_last int := 0;
  v_level int;
  v_timings int;
  k text;
begin
  if p_ladder is null then
    return null;
  end if;
  if jsonb_typeof(p_ladder) <> 'array' then
    return 'escalation must be a list of steps';
  end if;
  if jsonb_array_length(p_ladder) > 3 then
    return 'escalation has at most 3 steps';
  end if;
  for s in select e from jsonb_array_elements(p_ladder) e loop
    if jsonb_typeof(s) <> 'object' then
      return 'each escalation step is an object';
    end if;
    for k in select jsonb_object_keys(s) loop
      if k not in ('level', 'to', 'after_hours', 'after_working_days', 'next_working_day_at', 'owner_role') then
        return format('escalation step: unknown key %s', k);
      end if;
    end loop;
    if jsonb_typeof(s -> 'level') <> 'number' or (s ->> 'level') !~ '^[1-3]$' then
      return 'escalation step: level is 1, 2 or 3';
    end if;
    v_level := (s ->> 'level')::int;
    if v_level <= v_last then
      return 'escalation steps go up one level at a time (increasing level)';
    end if;
    v_last := v_level;
    if jsonb_typeof(s -> 'to') <> 'array' or jsonb_array_length(s -> 'to') = 0
       or exists (select 1 from jsonb_array_elements(s -> 'to') t
                  where jsonb_typeof(t) <> 'string' or (t #>> '{}') <> all (alerts.targets_known())) then
      return format('escalation step: "to" lists one or more of %s', array_to_string(alerts.targets_known(), ', '));
    end if;
    v_timings := (s ? 'after_hours')::int + (s ? 'after_working_days')::int + (s ? 'next_working_day_at')::int;
    if v_timings <> 1 then
      return 'escalation step: exactly one of after_hours, after_working_days, next_working_day_at';
    end if;
    if (s ? 'after_hours' and (jsonb_typeof(s -> 'after_hours') <> 'number' or (s ->> 'after_hours')::numeric <= 0
                               or (s ->> 'after_hours')::numeric > 8760))
       or (s ? 'after_working_days' and (jsonb_typeof(s -> 'after_working_days') <> 'number'
                                         or (s ->> 'after_working_days')::numeric <= 0
                                         or (s ->> 'after_working_days')::numeric > 365))
       or (s ? 'next_working_day_at' and (jsonb_typeof(s -> 'next_working_day_at') <> 'string'
                                          or (s ->> 'next_working_day_at') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')) then
      return 'escalation step: after_hours (up to 8760) and after_working_days (up to 365) are positive numbers; next_working_day_at is HH:MM';
    end if;
    if s ? 'owner_role' and (jsonb_typeof(s -> 'owner_role') <> 'string'
                             or not exists (select 1 from pg_catalog.pg_enum e
                                            where e.enumtypid = 'public.app_role'::regtype
                                              and e.enumlabel = s ->> 'owner_role')) then
      return 'escalation step: owner_role is a role';
    end if;
  end loop;
  return null;
end $$;

-- What is wrong with a rule's params, or null when they are fine (P1-T04 R2-L4): exactly the keys the
-- rule defines (alerts.param_spec), each of the same kind as its default. Numbers are whole, from 1 to
-- 10,000,000. Times: "HH:MM" for remind and cutoff, "Mon 11:00" style for due.
create or replace function alerts.params_problem(p_code text, p_params jsonb) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_spec jsonb;
  k text;
  v jsonb;
begin
  select s.params into v_spec from alerts.param_spec() s where s.code = p_code;
  if v_spec is null then
    return format('alert rule %s defines no thresholds', p_code);
  end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' then
    return 'params must be an object';
  end if;
  if array(select x from jsonb_object_keys(p_params) x order by 1)
     is distinct from array(select x from jsonb_object_keys(v_spec) x order by 1) then
    return format('params of %s take exactly these keys: %s', p_code,
                  coalesce(nullif(array_to_string(array(select x from jsonb_object_keys(v_spec) x order by 1), ', '), ''), 'none'));
  end if;
  for k, v in select e.key, e.value from jsonb_each(p_params) e loop
    if jsonb_typeof(v) is distinct from jsonb_typeof(v_spec -> k) then
      return format('params.%s must be a %s', k, jsonb_typeof(v_spec -> k));
    end if;
    if jsonb_typeof(v) = 'number' and ((v #>> '{}') !~ '^[0-9]+$' or (v #>> '{}')::numeric < 1
                                       or (v #>> '{}')::numeric > 10000000) then
      return format('params.%s is a whole number from 1 to 10000000', k);
    end if;
    if jsonb_typeof(v) = 'string' then
      if k = 'due' and (v #>> '{}') !~ '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return 'params.due looks like "Mon 11:00"';
      elsif k <> 'due' and (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return format('params.%s is a time, HH:MM', k);
      end if;
    end if;
  end loop;
  return null;
end $$;

-- =====================================================================================================
-- D. The engine
-- =====================================================================================================
-- An alert's link_query: the rule's own query (e.g. thread=<id>) and alert=<id>, which opens the alert
-- window in place (docs/03 §2 Deep links).
create or replace function alerts.link_query(p_query text, p_alert uuid) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select concat_ws('&', nullif(p_query, ''), 'alert=' || p_alert);
$$;

create or replace function alerts.log(p_alert uuid, p_kind text, p_note text, p_at timestamptz,
                                      p_actor uuid default null) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.alert_events (alert_id, kind, actor_id, at, note) values (p_alert, p_kind, p_actor, p_at, p_note);
$$;

-- Tell people about an alert (threads.notify drops whoever cannot see it).
create or replace function alerts.tell(p_alert public.alerts, p_kind text, p_reason text, p_people uuid[],
                                       p_title text) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select threads.notify(
    p_kind, p_reason, p_people, null, p_title, p_alert.detail, p_alert.link_path, p_alert.link_query,
    p_alert.record_type, p_alert.record_id, null, null, p_alert.id,
    case when p_kind = 'alert_raised' then alerts.priority_of(p_alert.severity) end,
    'alert:' || p_alert.id);
$$;

-- One run (docs/03 §5 "What run does"; the steps are in the header). p_rule limits it to one rule of the
-- schedule (tests, and running one rule by hand). Returns counts.
create or replace function alerts.run(p_schedule text default 'all', p_now timestamptz default now(),
                                      p_rule text default null)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_rule public.alert_rules;
  v_hits alerts.hit[];
  h alerts.hit;
  a public.alerts;
  v_keys text[];
  v_id uuid;
  v_owner uuid;
  v_ladder jsonb;
  v_step jsonb;
  v_level int;
  v_people uuid[];
  v_names text;
  v_told int;
  v_raised int := 0;
  v_touched int := 0;
  v_changed int := 0;
  v_cleared int := 0;
  v_reopened int := 0;
  v_escalated int := 0;
  v_rules int := 0;
begin
  if p_schedule is null or p_schedule not in ('15m', 'hourly', 'daily', 'all') then
    raise exception using errcode = '22023', message = 'alerts.run: schedule is 15m, hourly, daily or all';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('alerts.run'));

  for r in
    select x.code, x.first_also, x.cleared from alerts.rules() x
    where (p_schedule = 'all' or x.bucket = p_schedule) and (p_rule is null or x.code = p_rule)
    order by x.code
  loop
    select * into v_rule from public.alert_rules ar where ar.code = r.code;
    continue when not found;   -- not seeded: nothing to run
    v_rules := v_rules + 1;

    -- A switched-off rule clears what it raised.
    if not coalesce(v_rule.enabled, true) then
      for a in select * from public.alerts x
               where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed') for update loop
        update public.alerts set state = 'auto_resolved', resolved_at = p_now, resolved_by = null,
                                 snoozed_until = null, resolution_note = 'Cleared: the rule was switched off.'
        where id = a.id;
        perform alerts.log(a.id, 'auto_resolved', 'Cleared: the rule was switched off.', p_now);
        v_cleared := v_cleared + 1;
      end loop;
      continue;
    end if;

    execute format('select coalesce(array_agg(h), ''{}'') from alerts.%I($1) h', 'rule_' || r.code)
      into v_hits using p_now;

    -- 1 to 3: open, touch, update.
    v_keys := '{}';
    foreach h in array v_hits loop
      continue when h.dedupe_key is null or h.owner_id is null or h.dedupe_key = any (v_keys);
      v_keys := v_keys || h.dedupe_key;
      select * into a from public.alerts x
      where x.dedupe_key = h.dedupe_key and x.state in ('open', 'acknowledged', 'snoozed') for update;
      if not found then
        v_id := gen_random_uuid();
        insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, brand_id, department_id,
                                   owner_id, severity, title, detail, link_path, link_query, state,
                                   first_seen_at, last_seen_at, escalation_level)
        values (v_id, r.code, h.dedupe_key, h.record_type, h.record_id, h.brand_id, h.department_id,
                h.owner_id, h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
                alerts.link_query(h.link_query, v_id), 'open', p_now, p_now, 0)
        on conflict (dedupe_key) where state in ('open', 'acknowledged', 'snoozed') do nothing;
        continue when not found;
        select * into a from public.alerts x where x.id = v_id;
        perform alerts.log(a.id, 'raised', null, p_now);
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id] || alerts.targets(r.first_also, a.owner_id, a.department_id), a.title);
        v_raised := v_raised + 1;
      else
        -- The owner the rule names, unless a person handed this alert to someone (that stays).
        v_owner := case when exists (select 1 from public.alert_events e where e.alert_id = a.id and e.kind = 'handed_over')
                        then a.owner_id else h.owner_id end;
        if (a.severity, a.title, a.detail, a.link_path, a.link_query, a.brand_id, a.department_id, a.owner_id)
           is distinct from (h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
                             alerts.link_query(h.link_query, a.id), h.brand_id, h.department_id, v_owner) then
          update public.alerts
          set severity = h.severity, title = left(h.title, 200), detail = left(h.detail, 500),
              link_path = coalesce(h.link_path, '/'), link_query = alerts.link_query(h.link_query, a.id),
              brand_id = h.brand_id, department_id = h.department_id, owner_id = v_owner, last_seen_at = p_now
          where id = a.id;
          if v_owner is distinct from a.owner_id then
            perform alerts.log(a.id, 'owner_changed', 'Now with ' || alerts.name_of(v_owner), p_now);
            select * into a from public.alerts x where x.id = a.id;
            perform alerts.tell(a, 'alert_raised', 'owner', array[v_owner], a.title);
          end if;
          v_changed := v_changed + 1;
        else
          -- Still true, nothing else changed: last_seen_at only, which writes no audit row (Section A).
          update public.alerts set last_seen_at = p_now where id = a.id;
          v_touched := v_touched + 1;
        end if;
      end if;
    end loop;

    -- 4: clear what is no longer true (not for rules a person must resolve).
    if not coalesce(v_rule.manual_resolve, false) then
      for a in select * from public.alerts x
               where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed')
                 and x.dedupe_key <> all (v_keys) for update loop
        update public.alerts set state = 'auto_resolved', resolved_at = p_now, resolved_by = null,
                                 snoozed_until = null, resolution_note = r.cleared
        where id = a.id;
        perform alerts.log(a.id, 'auto_resolved', r.cleared, p_now);
        v_cleared := v_cleared + 1;
      end loop;
    end if;

    -- 5 and 6: wake snoozed and acknowledged alerts that are still true; escalate open ones.
    v_ladder := alerts.ladder(r.code);
    for a in select * from public.alerts x
             where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed') for update loop
      if (a.state = 'snoozed' and coalesce(a.snoozed_until, p_now) <= p_now)
         or (a.state = 'acknowledged'
             and greatest(coalesce(a.acknowledged_at, a.first_seen_at), a.updated_at) <= p_now - interval '24 hours') then
        update public.alerts set state = 'open', snoozed_until = null where id = a.id;
        perform alerts.log(a.id, 'reopened',
          case when a.state = 'snoozed' then 'Snooze ended and it is still true.'
               else 'Still true 24 hours after "I''m on it".' end, p_now);
        select * into a from public.alerts x where x.id = a.id;
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id], 'Still open: ' || a.title);
        v_reopened := v_reopened + 1;
      end if;
      continue when a.state <> 'open';
      v_level := coalesce(a.escalation_level, 0);
      v_people := '{}';
      for v_step in select e from jsonb_array_elements(v_ladder) e order by (e ->> 'level')::int loop
        continue when (v_step ->> 'level')::int <= coalesce(a.escalation_level, 0);
        continue when v_step ? 'owner_role'
                      and not exists (select 1 from public.people p where p.id = a.owner_id
                                      and p.role::text = v_step ->> 'owner_role');
        -- A step whose time cannot be worked out (a missing parameter) never fires.
        continue when coalesce(alerts.step_due(v_step, a.first_seen_at, a.owner_id) > p_now, true);
        v_level := greatest(v_level, (v_step ->> 'level')::int);
        v_people := v_people || alerts.targets(array(select jsonb_array_elements_text(v_step -> 'to')),
                                                a.owner_id, a.department_id);
      end loop;
      if v_level > coalesce(a.escalation_level, 0) then
        -- notify() tells only those who can see the alert (can_see_alert_for, as that person); the event
        -- names the people the step is for and how many of them were told.
        v_people := array(select distinct x from unnest(v_people) x order by 1);
        update public.alerts set escalation_level = v_level, escalated_at = p_now where id = a.id;
        select * into a from public.alerts x where x.id = a.id;
        v_told := alerts.tell(a, 'alert_escalated', 'escalated', v_people, 'Escalated: ' || a.title);
        select string_agg(alerts.name_of(x), ', ' order by alerts.name_of(x)) into v_names from unnest(v_people) x;
        perform alerts.log(a.id, 'escalated',
          'Level ' || v_level || ', owner ' || alerts.name_of(a.owner_id) || ', for: ' || coalesce(v_names, 'nobody')
          || '; told ' || coalesce(v_told, 0) || ' of ' || coalesce(cardinality(v_people), 0)
          || case when coalesce(v_told, 0) < coalesce(cardinality(v_people), 0) then ' (the others cannot see this alert)' else '' end,
          p_now);
        v_escalated := v_escalated + 1;
      end if;
    end loop;
  end loop;

  return jsonb_build_object('rules', v_rules, 'raised', v_raised, 'touched', v_touched, 'changed', v_changed,
                            'cleared', v_cleared, 'reopened', v_reopened, 'escalated', v_escalated);
end $$;
comment on function alerts.run(text, timestamptz, text) is
  'The alert engine (docs/03 §5): run the rules of a schedule (15m, hourly, daily, all) at p_now, or only p_rule; open, touch, clear, wake, escalate, notify. Owner only (pg_cron).';

-- =====================================================================================================
-- E. People's writes on alerts (P1-T04 security L-5; docs/03 §5 lifecycle)
-- =====================================================================================================
-- Who: alerts_update (P1-T04): the owner, people up the owner's line, the Founder, the Business Head and
-- the Portal Admin for integration rules. What: only these columns (column grants):
--   state          acknowledged (I'm on it, note required), snoozed (snoozed_until required, capped),
--                  open (end a snooze or an "I'm on it"), resolved (resolution_note required)
--   ack_note       what they are doing
--   snoozed_until  with state snoozed
--   resolution_note with state resolved
--   owner_id       hand the alert to someone (the policy's check: only within one's line, or top)
-- Never the rule, the record (record_type, record_id), the key, the text, the severity, the level or
-- the times: an owner cannot re-point an alert at another record (L-5). An alert that is resolved or
-- auto_resolved is closed for good.
-- Resolving is open to every rule (BUILD_PLAN P1-T13 "alert owners may resolve their alerts"): it closes
-- this episode; if the cause is still there at the next run, a new alert opens. A manual_resolve rule
-- never clears itself, so it waits for this.
revoke update on public.alerts from authenticated;
grant update (state, ack_note, snoozed_until, resolution_note, owner_id) on public.alerts to authenticated;

-- The guard (invoker, like P1-T09's: active only for authenticated callers, so the engine is not
-- bound). Messages are shown by the UI as they are.
create or replace function private.guard_alert_write() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_cap interval;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.state in ('resolved', 'auto_resolved') then
    raise exception using errcode = '42501', message = 'This alert is closed. If the cause comes back, the rule opens a new one.';
  end if;
  if (to_jsonb(new) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[])
     is distinct from (to_jsonb(old) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501',
      message = 'Only the state, the notes, the snooze and the owner of an alert change; its rule, record and text belong to the alert engine (docs/03 §5)';
  end if;
  if new.owner_id is distinct from old.owner_id
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'Hand the alert to someone who still works here';
  end if;

  if new.state is distinct from old.state then
    if new.state = 'acknowledged' then
      if old.state not in ('open', 'snoozed') then
        raise exception using errcode = '22023', message = 'Only an open or snoozed alert can be acknowledged';
      end if;
      if nullif(btrim(coalesce(new.ack_note, '')), '') is null then
        raise exception using errcode = '22023', message = 'Say what you are doing about it (a note is required)';
      end if;
      new.acknowledged_by := v_me;
      new.acknowledged_at := now();
      new.snoozed_until := null;
    elsif new.state = 'snoozed' then
      if old.state not in ('open', 'acknowledged') then
        raise exception using errcode = '22023', message = 'Only an open or acknowledged alert can be snoozed';
      end if;
    elsif new.state = 'open' then
      if old.state not in ('snoozed', 'acknowledged') then
        raise exception using errcode = '22023', message = 'This alert is already open';
      end if;
      new.snoozed_until := null;
    elsif new.state = 'resolved' then
      if nullif(btrim(coalesce(new.resolution_note, '')), '') is null then
        raise exception using errcode = '22023', message = 'Say how it was fixed (a note is required)';
      end if;
      new.resolved_by := v_me;
      new.resolved_at := now();
      new.snoozed_until := null;
    else
      raise exception using errcode = '42501', message = 'Only the alert engine clears an alert by itself';
    end if;
  else
    if new.resolution_note is distinct from old.resolution_note then
      raise exception using errcode = '22023', message = 'A resolution note goes with resolving the alert';
    end if;
  end if;

  -- Snoozing (N10; docs/03 §5 snooze limits): low and medium up to 7 days, high and critical up to 24
  -- hours. Once escalated (level 1 or more) the owner cannot snooze it; the person it was escalated to,
  -- or someone above, can.
  if new.state = 'snoozed' and (new.state is distinct from old.state or new.snoozed_until is distinct from old.snoozed_until) then
    v_cap := case when old.severity in ('high', 'critical') then interval '24 hours' else interval '7 days' end;
    if new.snoozed_until is null or new.snoozed_until <= now() then
      raise exception using errcode = '22023', message = 'Pick when the snooze ends';
    end if;
    if new.snoozed_until > now() + v_cap then
      raise exception using errcode = '22023',
        message = case when old.severity in ('high', 'critical')
                       then 'High and critical alerts can be snoozed for up to 24 hours'
                       else 'Alerts can be snoozed for up to 7 days' end;
    end if;
    if coalesce(old.escalation_level, 0) >= 1 and v_me = old.owner_id and not public.is_top() then
      raise exception using errcode = '42501',
        message = 'This alert was escalated, so the person it was escalated to (or above) decides on a snooze';
    end if;
  elsif new.snoozed_until is distinct from old.snoozed_until and new.state <> 'snoozed'
        and not (new.snoozed_until is null and new.state is distinct from old.state) then
    raise exception using errcode = '22023', message = 'Snooze by setting the state to snoozed';
  end if;
  return new;
end $$;
comment on function private.guard_alert_write() is
  'alerts: what people may change (P1-T04 L-5, docs/03 §5): state moves with their notes, the snooze cap, hand-over; never the rule, record or text.';
revoke all on function private.guard_alert_write() from public, anon, authenticated;
create trigger alerts_20_guard before update on public.alerts
  for each row execute function private.guard_alert_write();

-- The alert's history of what people did (alert_events is written only here and by the engine). Runs as
-- the owner (alert_events has no insert policy); it acts only when the change came from an API user
-- (the role setting, as audit.stamp_actor reads it), so the engine's own changes are not logged twice.
create or replace function alerts.after_person_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid;
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return null;
  end if;
  v_me := public.current_person_id();
  if new.state is distinct from old.state then
    perform alerts.log(new.id,
      case new.state when 'acknowledged' then 'acknowledged' when 'snoozed' then 'snoozed'
                     when 'resolved' then 'resolved' else 'reopened' end,
      case new.state when 'acknowledged' then new.ack_note
                     when 'snoozed' then 'Until ' || alerts.at_text(new.snoozed_until)
                     when 'resolved' then new.resolution_note else 'Opened again by hand' end,
      now(), v_me);
  elsif new.snoozed_until is distinct from old.snoozed_until then
    perform alerts.log(new.id, 'snoozed', 'Until ' || alerts.at_text(new.snoozed_until), now(), v_me);
  elsif new.ack_note is distinct from old.ack_note then
    perform alerts.log(new.id, 'note', new.ack_note, now(), v_me);
  end if;
  if new.owner_id is distinct from old.owner_id then
    perform alerts.log(new.id, 'handed_over', 'Handed to ' || alerts.name_of(new.owner_id), now(), v_me);
  end if;
  return null;
end $$;
revoke all on function alerts.after_person_write() from public, anon, authenticated, service_role;
create trigger alerts_30_after_update after update on public.alerts
  for each row execute function alerts.after_person_write();

-- The UI's one write (docs/03 §5): runs as the caller, so the policy, the column grants and the guard
-- above decide. Actions: acknowledge (note), snooze (until), wake, resolve (note), note (note),
-- hand_over (owner). Returns the alert as the caller now sees it; 42501 when the caller may not act on it.
create or replace function public.alert_act(p_alert_id uuid, p_action text, p_note text default null,
                                            p_until timestamptz default null, p_owner uuid default null)
  returns setof public.alerts
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  n int;
  v_state public.alert_state;
begin
  if p_action = 'acknowledge' then
    update public.alerts set state = 'acknowledged', ack_note = p_note where id = p_alert_id;
  elsif p_action = 'snooze' then
    update public.alerts set state = 'snoozed', snoozed_until = p_until where id = p_alert_id;
  elsif p_action = 'wake' then
    select x.state into v_state from public.alerts x where x.id = p_alert_id;
    update public.alerts set state = 'open' where id = p_alert_id;
  elsif p_action = 'resolve' then
    update public.alerts set state = 'resolved', resolution_note = p_note where id = p_alert_id;
  elsif p_action = 'note' then
    update public.alerts set ack_note = p_note where id = p_alert_id;
  elsif p_action = 'hand_over' then
    update public.alerts set owner_id = p_owner where id = p_alert_id;
  else
    raise exception using errcode = '22023',
      message = 'alert_act: the action is acknowledge, snooze, wake, resolve, note or hand_over';
  end if;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception using errcode = '42501', message = 'You cannot act on this alert';
  end if;
  -- Waking an alert that is already open changes nothing; say so (checked after the update, so only
  -- someone who may act on the alert learns its state this way, and the no-op is rolled back).
  if p_action = 'wake' and v_state = 'open' then
    raise exception using errcode = '22023', message = 'This alert is already open';
  end if;
  return query select * from public.alerts where id = p_alert_id;
end $$;
comment on function public.alert_act(uuid, text, text, timestamptz, uuid) is
  'Act on an alert as the caller (RLS, column grants and the guard decide): acknowledge, snooze, wake, resolve, note, hand_over.';

-- =====================================================================================================
-- F. alert_rules values (P1-T04 security R2-L4)
-- =====================================================================================================
-- For API callers (the Founder, the Business Head, the Portal Admin; who may change which columns is
-- P1-T04's guard_alert_rules, which runs first): params keep exactly the rule's keys with values of the
-- same kind, and an escalation ladder has the shape alerts.run reads. Named so it sorts after
-- guard_alert_rules (BEFORE triggers fire in name order): a column the caller may not change is refused
-- by that guard first (42501).
create or replace function alerts.check_rule_values() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_problem text;
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  if new.params is distinct from old.params then
    v_problem := alerts.params_problem(new.code, new.params);
  end if;
  if v_problem is null and new.escalation is distinct from old.escalation then
    v_problem := alerts.ladder_problem(new.escalation);
  end if;
  if v_problem is not null then
    raise exception using errcode = '22023', message = v_problem;
  end if;
  return new;
end $$;
revoke all on function alerts.check_rule_values() from public, anon, authenticated, service_role;
-- UPDATE only: nobody inserts rules through the API (alert_rules_insert is false; the seed comes from
-- spec/alert_rules.json), and a BEFORE INSERT check would answer before that policy does.
create trigger values_check before update on public.alert_rules
  for each row execute function alerts.check_rule_values();

-- What /admin/alert-rules shows: each rule, its stored values, the keys its params take, the ladder in
-- force, whether the engine runs it yet, and what the caller may change (docs/04 §3 "Settings, alert
-- thresholds": Founder and Business Head every rule and column; the Portal Admin enabled and params of
-- the three integration rules). Signed-in callers only.
create or replace function public.alert_rules_overview()
  returns table (code text, name text, enabled boolean, severity public.severity, params jsonb,
                 param_defaults jsonb, escalation jsonb, escalation_in_force jsonb, manual_resolve boolean,
                 schedule text, runs boolean, run_bucket text, can_edit boolean, editable_columns text[])
  language sql stable security definer set search_path = public, pg_temp as $$
  select r.code, r.name, coalesce(r.enabled, true), r.severity, coalesce(r.params, '{}'::jsonb),
         coalesce(s.params, '{}'::jsonb), r.escalation, alerts.ladder(r.code), coalesce(r.manual_resolve, false),
         r.schedule, x.code is not null, x.bucket, public.can_edit_alert_rule(r.code),
         case when not public.can_edit_alert_rule(r.code) then '{}'::text[]
              when public.is_top() then '{enabled,severity,params,escalation,manual_resolve}'::text[]
              else '{enabled,params}'::text[] end
  from public.alert_rules r
  left join alerts.param_spec() s on s.code = r.code
  left join alerts.rules() x on x.code = r.code
  where public.current_person_id() is not null
  order by r.code;
$$;
comment on function public.alert_rules_overview() is
  '/admin/alert-rules: every rule with its values, the keys its params take, the ladder in force, whether it runs, and what the caller may change.';

-- =====================================================================================================
-- G. Read RPC for the UI
-- =====================================================================================================
-- AlertBadge on record rows (docs/03 §5 "Record rows and cards"): one call for a page's records. Runs as
-- the caller, so alerts_select decides; records the caller sees no alert on return no row.
--   keys: [{"record_type": "task", "record_id": "<uuid>"}, ...], at most 500. A key whose record_id is not
--   a well-formed uuid is skipped (it matches no alert), so one bad key never fails the call.
create or replace function public.alert_badges_for(p_keys jsonb)
  returns table (record_type text, record_id uuid, open_count int, top_severity public.severity,
                 newest_alert_id uuid)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if jsonb_typeof(p_keys) is distinct from 'array' then
    return;
  end if;
  if jsonb_array_length(p_keys) > 500 then
    raise exception using errcode = '22023', message = 'alert_badges_for: at most 500 keys';
  end if;
  return query
  with k as (
    select distinct e ->> 'record_type' as rt, (e ->> 'record_id')::uuid as rid
    from jsonb_array_elements(p_keys) e
    where jsonb_typeof(e) = 'object'
      and e ->> 'record_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  )
  select k.rt, k.rid, count(*)::int, min(a.severity),
         (array_agg(a.id order by a.first_seen_at desc))[1]
  from k join public.alerts a on a.record_type = k.rt and a.record_id = k.rid
  where a.state in ('open', 'acknowledged', 'snoozed')
  group by k.rt, k.rid;
end $$;
comment on function public.alert_badges_for(jsonb) is
  'AlertBadge: open alerts per record the caller can see (count, highest severity, newest alert), for up to 500 records.';

create index if not exists alerts_record_open_idx on public.alerts (record_type, record_id)
  where state in ('open', 'acknowledged', 'snoozed');
create index if not exists alerts_rule_open_idx on public.alerts (rule_code)
  where state in ('open', 'acknowledged', 'snoozed');

-- =====================================================================================================
-- H. Grants
-- =====================================================================================================
-- The machinery: the owner only.
revoke all on all functions in schema alerts from public, anon, authenticated, service_role;
-- The UI's RPCs: signed-in users, never anon.
revoke all on function public.alert_act(uuid, text, text, timestamptz, uuid), public.alert_rules_overview(),
  public.alert_badges_for(jsonb) from public, anon;
grant execute on function public.alert_act(uuid, text, text, timestamptz, uuid), public.alert_rules_overview(),
  public.alert_badges_for(jsonb) to authenticated;
