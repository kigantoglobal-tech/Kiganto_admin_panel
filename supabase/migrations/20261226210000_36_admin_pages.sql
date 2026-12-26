-- P4-T11: what /admin/settings, /admin/alert-rules and /admin/audit need from the database.
--
--   A. settings values: what each key may hold (private.setting_rule), checked for signed-in callers by the
--      trigger values_check. Before, only the time zone was checked, and a wrong working_hours stops every
--      SLA in the company (work.day_window raises).
--   B. public.settings_overview(): the keys with their rule, who changed them last, and whether anything
--      in the database reads them yet.
--   C. alert rule thresholds get a limit that fits their unit (before: 10,000,000 of anything; that many
--      days is outside the calendar and would stop alerts.run for every rule).
--   D. public.alert_rules_state(): open alerts, who is told first, limits and the last change of each rule.
--   E. public.audit_coverage(): the tables in the log, and the columns it hides or does not record.
--   F. Indexes for the audit page: by record, by person, by action, newest first.
--   G. threads.default_due reads settings.remark_default_reply_by, as KPI BH-04 already does.
--   Round 2 (review P4-T11): the shortest working day, the reminder a quarter of an hour before the cut-off, the last
--      time a weekly summary may be due, real places as time zones, digits only, no renamed keys and rules (A, C);
--      public.audit_images() hides in old entries what is hidden today (E); public.config_changes() (B).
--
-- Nobody gets a new right to change or read a record. Who may change a key or a rule stays with
-- can_edit_setting, can_edit_alert_rule and guard_alert_rules; who reads the log stays with audit_log_select.

-- =====================================================================================================
-- A. What a setting may hold
-- =====================================================================================================
-- One rule per key, read by the check below and by the page, so both know the same limits. Types:
--   time (HH:MM), timezone, yes_no, text (max), code, number and money (whole, min to max; money in paise),
--   weekday (1 Monday to 7 Sunday), choice (options),
--   group (fields; before: a time that must come before another, by at least min_hours; rising: numbers that never
--   go down),
--   list (max entries, unique: a field no two entries share, item: the rule of an entry).
-- A key without a rule (added by a later task) keeps the shape of the value it has.
-- TODO(user question, 2026-12-26): the limits are the builder's defaults.
create or replace function private.setting_rule(p_key text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select case p_key
    when 'timezone' then '{"type": "timezone"}'
    when 'daily_update_cutoff' then '{"type": "time"}'
    when 'daily_update_reminder' then '{"type": "time"}'
    when 'client_daily_report_time' then '{"type": "time"}'
    when 'digest_time' then '{"type": "time"}'
    when 'weekly_summary_due' then '{"type": "group", "fields": [
      {"name": "weekday", "rule": {"type": "weekday"}}, {"name": "time", "rule": {"type": "time"}}]}'
    when 'working_hours' then '{"type": "group", "before": ["start", "end"], "min_hours": 4, "fields": [
      {"name": "start", "rule": {"type": "time"}}, {"name": "end", "rule": {"type": "time"}}]}'
    when 'quiet_hours' then '{"type": "group", "fields": [
      {"name": "start", "rule": {"type": "time"}}, {"name": "end", "rule": {"type": "time"}}]}'
    when 'billing_rules' then '{"type": "group", "fields": [
      {"name": "min_monthly_per_category_paise", "rule": {"type": "money", "min": 0, "max": 1000000000}},
      {"name": "min_per_deed_paise", "rule": {"type": "money", "min": 0, "max": 1000000000}}]}'
    when 'client_issue_sla_hours' then '{"type": "group", "rising": ["critical", "high", "medium", "low"], "fields": [
      {"name": "critical", "rule": {"type": "number", "min": 1, "max": 200, "unit": "working hours"}},
      {"name": "high", "rule": {"type": "number", "min": 1, "max": 200, "unit": "working hours"}},
      {"name": "medium", "rule": {"type": "number", "min": 1, "max": 200, "unit": "working hours"}},
      {"name": "low", "rule": {"type": "number", "min": 1, "max": 200, "unit": "working hours"}}]}'
    when 'defect_sla_hours' then '{"type": "group", "rising": ["critical", "high", "medium", "low"], "fields": [
      {"name": "critical", "rule": {"type": "number", "min": 1, "max": 500, "unit": "working hours"}},
      {"name": "high", "rule": {"type": "number", "min": 1, "max": 500, "unit": "working hours"}},
      {"name": "medium", "rule": {"type": "number", "min": 1, "max": 500, "unit": "working hours"}},
      {"name": "low", "rule": {"type": "number", "min": 1, "max": 500, "unit": "working hours"}}]}'
    when 'review_sla_working_days' then '{"type": "number", "min": 1, "max": 20, "unit": "working days"}'
    when 'lead_routing_sla_working_hours' then '{"type": "number", "min": 1, "max": 45, "unit": "working hours"}'
    when 'lead_first_response_sla_working_hours' then '{"type": "number", "min": 1, "max": 45, "unit": "working hours"}'
    when 'hr_request_sla_working_hours' then '{"type": "number", "min": 1, "max": 180, "unit": "working hours"}'
    when 'remark_auto_resolve_working_days' then '{"type": "number", "min": 1, "max": 30, "unit": "working days"}'
    when 'notification_email_delay_min' then '{"type": "number", "min": 0, "max": 1440, "unit": "minutes"}'
    when 'sheet_sync_minutes' then '{"type": "number", "min": 5, "max": 1440, "unit": "minutes"}'
    when 'people_sheets_folder' then '{"type": "text", "max": 200}'
    when 'internal_brands_in_revenue' then '{"type": "yes_no"}'
    when 'people_requests_in_panel' then '{"type": "group", "fields": [
      {"name": "leave", "rule": {"type": "yes_no"}}, {"name": "hr_requests", "rule": {"type": "yes_no"}}]}'
    when 'meta_attribution' then '{"type": "group", "fields": [
      {"name": "click_days", "rule": {"type": "choice", "options": [1, 7, 28]}},
      {"name": "view_days", "rule": {"type": "choice", "options": [0, 1]}}]}'
    when 'joiner_tools' then '{"type": "list", "max": 40, "unique": "code", "item": {"type": "group", "fields": [
      {"name": "code", "rule": {"type": "code"}},
      {"name": "label", "rule": {"type": "text", "max": 80}},
      {"name": "owner", "rule": {"type": "choice", "options": ["portal_admin", "manager", "team_lead", "hr"]}}]}}'
    when 'remark_default_reply_by' then jsonb_build_object('type', 'group', 'fields',
      (select jsonb_agg(jsonb_build_object('name', f.name, 'rule', jsonb_build_object('type', 'choice', 'options',
                '["1_working_hours", "2_working_hours", "4_working_hours", "9_working_hours"]'::jsonb
                -- KPI BH-04 counts an escalation in working hours.
                || case when f.name = 'escalation' then '[]'::jsonb
                        else '["next_working_day_end", "2_working_days", "3_working_days", "5_working_days"]' end)) order by f.n)
       from unnest('{instruction,question,feedback,decision,escalation}'::text[]) with ordinality f(name, n)))::text
    -- 'department_lead' names somebody only on a page that belongs to a department (threads.page_owner).
    when 'page_owners' then jsonb_build_object('type', 'group', 'fields',
      (select jsonb_agg(jsonb_build_object('name', f.name, 'rule', jsonb_build_object('type', 'choice', 'options',
                case when f.n <= 7 then '["department_lead"]'::jsonb else '[]' end
                || '["founder", "bh", "ops", "sales_head", "hr", "talent"]')) order by f.n)
       from unnest('{ads,content,seo,creators,studio,ai,tech,sales,brands,tasks,updates,calendar,people,performance,hiring,reviews}'::text[])
            with ordinality f(name, n)))::text
  end::jsonb;
$$;
comment on function private.setting_rule(text) is
  'P4-T11: what a settings key may hold (type, limits, options); null for a key without a rule, which keeps the shape of its value.';

-- "min_per_deed_paise" -> "Min per deed", for a message.
create or replace function private.setting_label(p_name text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select upper(left(t, 1)) || substr(t, 2) from (select regexp_replace(replace(p_name, '_', ' '), ' paise$', '')) x(t);
$$;
comment on function private.setting_label(text) is 'P4-T11: the name of a part of a setting, as a message writes it.';

-- What is wrong with a value, in words a person understands, or null when it is fine. p_what names the part.
create or replace function private.setting_problem(p_rule jsonb, p_new jsonb, p_old jsonb, p_what text default 'The value')
  returns text
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_type text := p_rule ->> 'type';
  v_text text := p_new #>> '{}';
  v_min numeric := (p_rule ->> 'min')::numeric;
  v_max numeric := (p_rule ->> 'max')::numeric;
  v_unit numeric := case when v_type = 'money' then 100 else 1 end;
  v_problem text;
  v_part text;
  v_keys text[];
  v_last numeric;
  v_last_name text;
  f record;
begin
  if p_new is null or jsonb_typeof(p_new) = 'null' then
    return p_what || ' is missing.';
  end if;

  if p_rule is null then
    -- No rule: the same kind of value, with the same parts.
    if p_old is null or jsonb_typeof(p_old) = 'null' then
      return null;
    end if;
    if jsonb_typeof(p_new) <> jsonb_typeof(p_old) then
      return p_what || case jsonb_typeof(p_old)
        when 'number' then ' must be a number.' when 'string' then ' must be text.'
        when 'boolean' then ' must be yes or no.' when 'array' then ' must be a list.'
        else ' must keep its parts.' end;
    end if;
    case jsonb_typeof(p_new)
      when 'string' then
        return private.setting_problem(
          case when (p_old #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then '{"type": "time"}'
               else '{"type": "text", "max": 2000}' end::jsonb, p_new, p_old, p_what);
      when 'number' then
        if (p_old #>> '{}')::numeric >= 0 and v_text::numeric < 0 then
          return p_what || ' cannot be below 0.';
        end if;
        if (p_old #>> '{}') !~ '\.' and v_text !~ '^-?[0-9]+$' then
          return p_what || ' must be a whole number.';
        end if;
      when 'object' then
        if array(select k from jsonb_object_keys(p_new) k order by k) <> array(select k from jsonb_object_keys(p_old) k order by k) then
          return p_what || ' must keep its parts: '
                 || coalesce((select string_agg(private.setting_label(k), ', ' order by k) from jsonb_object_keys(p_old) k), 'none') || '.';
        end if;
        for f in select e.key, e.value from jsonb_each(p_new) e order by e.key loop
          v_problem := private.setting_problem(null, f.value, p_old -> f.key, private.setting_label(f.key));
          if v_problem is not null then return v_problem; end if;
        end loop;
      when 'array' then
        if jsonb_array_length(p_new) > 200 then
          return p_what || ' can have at most 200 entries.';
        end if;
        for f in select e.value, e.n from jsonb_array_elements(p_new) with ordinality e(value, n) loop
          v_problem := private.setting_problem(null, f.value, p_old -> 0, 'Entry ' || f.n);
          if v_problem is not null then return v_problem; end if;
        end loop;
      else null;
    end case;
    return null;
  end if;

  case v_type
    when 'time' then
      if jsonb_typeof(p_new) <> 'string' or v_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return p_what || ' must be a time from 00:00 to 23:59, such as 19:00.';
      end if;
    when 'timezone' then
      -- A place, not one of the other names Postgres knows (Factory, posix/..., EST, Etc/GMT+12).
      if jsonb_typeof(p_new) <> 'string'
         or v_text !~ '^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)/[A-Z][A-Za-z_/-]+$'
         or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_text) then
        return p_what || ' must be the time zone of a place, such as Asia/Kolkata.';
      end if;
    when 'yes_no' then
      if jsonb_typeof(p_new) <> 'boolean' then
        return p_what || ' must be yes or no.';
      end if;
    when 'text' then
      if jsonb_typeof(p_new) <> 'string' or btrim(v_text) = '' then
        return p_what || ' cannot be empty.';
      elsif length(v_text) > v_max then
        return format('%s can have at most %s characters.', p_what, v_max);
      end if;
    when 'code' then
      if jsonb_typeof(p_new) <> 'string' or v_text !~ '^[a-z][a-z0-9_]{1,39}$' then
        return p_what || ' has 2 to 40 small letters, digits and underscores, and starts with a letter.';
      end if;
    when 'weekday' then
      if jsonb_typeof(p_new) <> 'number' or v_text !~ '^[1-7]$' then
        return p_what || ' must be a day of the week, 1 (Monday) to 7 (Sunday).';
      end if;
    when 'number', 'money' then
      -- Digits only: 120.0 is a whole number too, but its readers cannot read it as one.
      if jsonb_typeof(p_new) <> 'number' or v_text !~ '^[0-9]+$' or v_text::numeric < v_min or v_text::numeric > v_max then
        return format('%s must be a whole number from %s to %s%s.', p_what, trunc(v_min / v_unit), trunc(v_max / v_unit),
                      case when v_type = 'money' then ' rupees' else coalesce(' ' || (p_rule ->> 'unit'), '') end);
      end if;
    when 'choice' then
      if jsonb_typeof(p_new) in ('object', 'array') or not (p_rule -> 'options') @> jsonb_build_array(p_new)
         or (jsonb_typeof(p_new) = 'number' and v_text !~ '^[0-9]+$') then
        return p_what || ' must be one of the choices offered.';
      end if;
    when 'group' then
      if jsonb_typeof(p_new) <> 'object' then
        return p_what || ' must keep its parts.';
      end if;
      -- The parts of the rule, or the ones it has now. A part the rule does not know keeps its shape.
      v_keys := array(select k from jsonb_object_keys(p_new) k order by k);
      if v_keys <> array(select x ->> 'name' as k from jsonb_array_elements(p_rule -> 'fields') x order by k)
         and (jsonb_typeof(p_old) is distinct from 'object'
              or v_keys <> array(select k from jsonb_object_keys(p_old) k order by k)) then
        return p_what || ' must keep its parts.';
      end if;
      for f in
        select k.key, k.value, x.rule
        from jsonb_each(p_new) k
        left join lateral (select e.n, e.v -> 'rule' as rule from jsonb_array_elements(p_rule -> 'fields') with ordinality e(v, n)
                           where e.v ->> 'name' = k.key) x on true
        order by x.n nulls last, k.key
      loop
        v_problem := private.setting_problem(f.rule, f.value, case when jsonb_typeof(p_old) = 'object' then p_old -> f.key end,
                                             private.setting_label(f.key));
        if v_problem is not null then return v_problem; end if;
      end loop;
      if p_rule ? 'before' and (p_new ->> (p_rule #>> '{before,0}')) >= (p_new ->> (p_rule #>> '{before,1}')) then
        return format('%s must be before %s.', private.setting_label(p_rule #>> '{before,0}'),
                      lower(private.setting_label(p_rule #>> '{before,1}')));
      end if;
      if p_rule ? 'min_hours' and (p_new ->> (p_rule #>> '{before,1}'))::time - (p_new ->> (p_rule #>> '{before,0}'))::time
                                  < make_interval(hours => (p_rule ->> 'min_hours')::int) then
        return format('There must be at least %s hours from %s to %s. All reply times are counted in these hours, so a shorter day would move them by weeks.',
                      p_rule ->> 'min_hours', p_new ->> (p_rule #>> '{before,0}'), p_new ->> (p_rule #>> '{before,1}'));
      end if;
      for v_part in select jsonb_array_elements_text(p_rule -> 'rising') loop
        if v_last > (p_new ->> v_part)::numeric then
          return format('%s cannot be shorter than %s.', private.setting_label(v_part), lower(private.setting_label(v_last_name)));
        end if;
        v_last := (p_new ->> v_part)::numeric;
        v_last_name := v_part;
      end loop;
    when 'list' then
      if jsonb_typeof(p_new) <> 'array' then
        return p_what || ' must be a list.';
      elsif jsonb_array_length(p_new) > v_max then
        return format('%s can have at most %s entries.', p_what, v_max);
      end if;
      for f in select e.value, e.n from jsonb_array_elements(p_new) with ordinality e(value, n) loop
        v_problem := private.setting_problem(p_rule -> 'item', f.value, null, 'The entry');
        if v_problem is not null then return format('Entry %s: %s', f.n, v_problem); end if;
      end loop;
      if (select count(*) > count(distinct e ->> (p_rule ->> 'unique')) from jsonb_array_elements(p_new) e) then
        return format('Two entries have the same %s.', lower(private.setting_label(p_rule ->> 'unique')));
      end if;
    else null;
  end case;
  return null;
end $$;
comment on function private.setting_problem(jsonb, jsonb, jsonb, text) is
  'P4-T11: what is wrong with a settings value under its rule, in plain words, or null. Without a rule the value keeps the shape of the old one.';

-- For signed-in callers, as alerts.check_rule_values: migrations and jobs are not bound. Named to run after
-- guard_settings (its time zone check binds everyone).
create or replace function private.check_setting_value() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_problem text;
  v_reminder text;
  v_cutoff text;
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  -- The functions find a setting by its key: a renamed one is gone for them.
  if new.key <> old.key then
    raise exception using errcode = '42501', message = 'settings.key: a key is never renamed; it belongs to the release';
  end if;
  if new.value = old.value and new.value::text = old.value::text then
    return new;
  end if;
  v_problem := private.setting_problem(private.setting_rule(new.key), new.value, old.value);
  -- The reminder job runs every quarter of an hour (14j_reminder_cron), so one run falls between the two times.
  if v_problem is null and new.key in ('daily_update_reminder', 'daily_update_cutoff') then
    v_reminder := case when new.key = 'daily_update_reminder' then new.value #>> '{}'
                       else (select s.value #>> '{}' from public.settings s where s.key = 'daily_update_reminder') end;
    v_cutoff := case when new.key = 'daily_update_cutoff' then new.value #>> '{}'
                     else (select s.value #>> '{}' from public.settings s where s.key = 'daily_update_cutoff') end;
    if v_reminder ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and v_cutoff ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       and v_cutoff::time - v_reminder::time < interval '15 minutes' then
      v_problem := format('The reminder (%s) must be at least 15 minutes before the cut-off (%s). Change the other one first.', v_reminder, v_cutoff);
    end if;
  end if;
  -- The rule weekly_summary_missing looks at the week that is running, every quarter of an hour.
  if v_problem is null and new.key = 'weekly_summary_due' and new.value ->> 'weekday' = '7' and new.value ->> 'time' > '23:30' then
    v_problem := 'On a Sunday the summary must be due by 23:30: the week ends at midnight, and a missing one would not be noticed.';
  end if;
  if v_problem is not null then
    raise exception using errcode = '22023', message = v_problem;
  end if;
  return new;
end $$;
comment on function private.check_setting_value() is
  'P4-T11: a signed-in caller''s settings value is checked against private.setting_rule; the message is written for the person.';
create trigger values_check before update on public.settings
  for each row execute function private.check_setting_value();

-- =====================================================================================================
-- B. The settings page
-- =====================================================================================================
-- For the page's readers (docs/09: Founder, Business Head, Portal Admin); nobody else gets a row. The last
-- change comes from the audit log, which the Business Head does not read: of a setting it tells only the time
-- and the name.
create or replace function private.reads_admin_config() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_top() or public.my_role() = 'portal_admin', false);
$$;
comment on function private.reads_admin_config() is
  'P4-T11: the readers of /admin/settings and /admin/alert-rules (docs/09): Founder, Business Head, Portal Admin.';

-- The last change of each row of a configuration table with a text key, from the audit log.
create or replace function private.last_changes(p_table text, p_key text)
  returns table (key text, changed_at timestamptz, changed_by text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (l.after ->> p_key) l.after ->> p_key, l.at, coalesce(p.display_name, p.full_name)
  from public.audit_log l left join public.people p on p.id = l.actor_id
  where l.table_name = p_table and l.action = 'update'
    and (p_table <> 'settings' or l.before -> 'value' is distinct from l.after -> 'value')
  order by l.after ->> p_key, l.at desc, l.id desc;
$$;
comment on function private.last_changes(text, text) is
  'P4-T11: when each row of a configuration table with a text key was last changed, and by whom (null: no person was signed in).';

create or replace function public.settings_overview()
  returns table (key text, value jsonb, description text, rule jsonb, can_edit boolean, in_use boolean,
                 changed_at timestamptz, changed_by text)
  language sql stable security definer set search_path = public, pg_temp as $$
  -- Every function of ours as one text: does any of them read the key? One that nothing reads yet says so on the page.
  with source as materialized (
    select string_agg(f.prosrc, ' ') as text
    from pg_catalog.pg_proc f
    where private.reads_admin_config() and f.prokind = 'f'
      and f.pronamespace in (select n.oid from pg_catalog.pg_namespace n
                             where n.nspname <> 'extensions' and n.nspname not like 'pg\_%' and n.nspname <> 'information_schema')
      and f.prolang in (select l.oid from pg_catalog.pg_language l where l.lanname in ('sql', 'plpgsql'))
      and f.oid <> all (array['private.setting_rule(text)'::regprocedure, 'private.check_setting_value()'::regprocedure]::oid[])
  )
  select s.key, s.value, s.description, private.setting_rule(s.key), public.can_edit_setting(s.key),
         strpos((select x.text from source x), '''' || s.key || '''') > 0,
         c.changed_at, c.changed_by
  from public.settings s left join private.last_changes('settings', 'key') c on c.key = s.key
  where private.reads_admin_config()
  order by s.key;
$$;
comment on function public.settings_overview() is
  'P4-T11, /admin/settings: every key with its value, what it may hold, whether the caller may change it, whether a database function reads it, and its last change. Founder, Business Head and Portal Admin only.';

-- The newest five changes of each setting or alert rule, for whoever reads them in the audit log: it runs as the
-- caller, so audit_log_select decides. Five of each, however often the others change.
create or replace function public.config_changes(p_table text)
  returns table (key text, id bigint, at timestamptz, changed_by text, before jsonb, after jsonb)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select c.key, c.id, c.at, coalesce(p.display_name, p.full_name), c.before, c.after
  from (select l.after ->> k.name as key, l.id, l.at, l.actor_id, l.before, l.after,
               row_number() over (partition by l.after ->> k.name order by l.at desc, l.id desc) as n
        from public.audit_log l
        cross join (select case p_table when 'settings' then 'key' when 'alert_rules' then 'code' end as name) k
        where l.table_name = p_table and p_table in ('settings', 'alert_rules') and l.action = 'update'
          and (p_table <> 'settings' or l.before -> 'value' is distinct from l.after -> 'value')) c
  left join public.people p on p.id = c.actor_id
  where c.n <= 5
  order by c.key, c.at desc, c.id desc;
$$;
comment on function public.config_changes(text) is
  'P4-T11: the newest five changes of each setting (its value) or alert rule, from the audit log as the caller reads it.';

-- =====================================================================================================
-- C. Limits of the alert thresholds
-- =====================================================================================================
-- TODO(user question, 2026-12-26): the limits are the builder's defaults.
create or replace function alerts.param_limit(p_key text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_key = 'day' then '{"min": 1, "max": 28, "unit": "day of the month"}'
    when p_key like '%working\_days' then '{"min": 1, "max": 60, "unit": "working days"}'
    when p_key like '%days' then '{"min": 1, "max": 365, "unit": "days"}'
    when p_key like '%hours' then '{"min": 1, "max": 720, "unit": "hours"}'
    when p_key like '%pct' then '{"min": 1, "max": 1000, "unit": "%"}'
    when p_key like '%rupees' then '{"min": 1, "max": 10000000, "unit": "rupees"}'
    when p_key = 'runs' then '{"min": 1, "max": 50, "unit": "times"}'
    else '{"min": 1, "max": 1000, "unit": ""}'
  end::jsonb;
$$;
comment on function alerts.param_limit(text) is 'P4-T11: smallest and largest value of a numeric threshold, by its unit.';

-- 08_alerts_engine's text, with the limits of the unit and the pairs that must stay in order.
create or replace function alerts.params_problem(p_code text, p_params jsonb) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_spec jsonb;
  v_limit jsonb;
  k text;
  v jsonb;
  v_upper text;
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
    if jsonb_typeof(v) = 'number' then
      v_limit := alerts.param_limit(k);
      if (v #>> '{}') !~ '^[0-9]+$' or (v #>> '{}')::numeric < (v_limit ->> 'min')::numeric
         or (v #>> '{}')::numeric > (v_limit ->> 'max')::numeric then
        return format('params.%s is a whole number from %s to %s', k, v_limit ->> 'min', v_limit ->> 'max');
      end if;
    end if;
    if jsonb_typeof(v) = 'string' then
      if k = 'due' and (v #>> '{}') !~ '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return 'params.due looks like "Mon 11:00"';
      elsif k <> 'due' and (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return format('params.%s is a time, HH:MM', k);
      end if;
    end if;
  end loop;
  for k, v_upper in values ('tl_after_days', 'top_after_days'), ('warn_pct', 'over_pct'), ('low_pct', 'high_pct') loop
    if (p_params ->> k)::numeric >= (p_params ->> v_upper)::numeric then
      return format('params.%s must be below params.%s', k, v_upper);
    end if;
  end loop;
  return null;
end $$;

-- 08_alerts_engine's text, and the code, the name and the schedule stay with the release: the engine finds a rule by its
-- code, so a renamed one would stop without a word. Above the Portal Admin this is the only check on them.
create or replace function alerts.check_rule_values() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_problem text;
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  if (new.code, new.name, new.schedule) is distinct from (old.code, old.name, old.schedule) then
    raise exception using errcode = '42501',
      message = 'alert_rules: the code, the name and the schedule of a rule belong to the release';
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

-- =====================================================================================================
-- D. The alert rules page
-- =====================================================================================================
-- Beside alert_rules_overview(). open_count is null where the caller does not read the alerts of the rule
-- (docs/04 §3 Alerts: the Portal Admin, integration rules only).
create or replace function public.alert_rules_state()
  returns table (code text, first_also text[], standard_ladder jsonb, limits jsonb, open_count int, changed_at timestamptz,
                 changed_by text)
  language sql stable security definer set search_path = public, pg_temp as $$
  -- The standard ladder keeps its {"param", "times"} steps, so the page can show it for thresholds being typed.
  select r.code, coalesce(x.first_also, '{}'), coalesce(x.ladder, '[]'::jsonb),
         coalesce((select jsonb_object_agg(e.key, alerts.param_limit(e.key)) from jsonb_each(s.params) e
                   where jsonb_typeof(e.value) = 'number'), '{}'::jsonb),
         case when public.is_top() or r.code = any (private.integration_alert_rules())
              then (select count(*)::int from public.alerts a
                    where a.rule_code = r.code and a.state in ('open', 'acknowledged', 'snoozed')) end,
         c.changed_at, c.changed_by
  from public.alert_rules r
  left join alerts.param_spec() s on s.code = r.code
  left join alerts.rules() x on x.code = r.code
  left join private.last_changes('alert_rules', 'code') c on c.key = r.code
  where private.reads_admin_config()
  order by r.code;
$$;
comment on function public.alert_rules_state() is
  'P4-T11, /admin/alert-rules: who is told together with the owner, the standard escalation, the limits of the thresholds, open alerts (null where the caller does not read them) and the last change of each rule. Founder, Business Head and Portal Admin only.';

-- =====================================================================================================
-- E. What the audit log holds
-- =====================================================================================================
--   table       a table whose rows the caller may read in the log
--   hidden      a column whose value the log never holds (personal data and secrets)
--   ignored     a column whose change alone is not recorded
--   not_logged  a table that is not in the log
create or replace function public.audit_coverage() returns table (kind text, table_name text, column_name text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as (
    select c.oid, c.relname::text as name
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and c.relname <> all (audit.excluded_tables()) and public.can_see_audit_row(c.relname::text)
  )
  select 'table', t.name, null::text from t
  union all
  select 'hidden', t.name, h.col from t cross join lateral unnest((audit.trigger_args(t.oid::regclass))[2:]) h(col)
  union all
  select 'ignored', i.table_name::text, i.column_name::text from audit.ignored_columns() i where public.can_see_audit_row(i.table_name::text)
  union all
  select 'not_logged', x::text, null::text from unnest(audit.excluded_tables()) x
  where x <> 'audit_log' and public.can_see_audit_row('settings')
  order by 1, 2, 3;
$$;
comment on function public.audit_coverage() is
  'P4-T11, /admin/audit: the tables the caller reads in the audit log, the columns it hides or does not record, and the tables that are not in it. Names only; nothing for someone who does not read the log.';

-- What the entries hold, with every column that is hidden today hidden, also in entries from before it was: the log is
-- never rewritten, so an old entry still has the value. For the entries the caller may read (can_read_audit_content is
-- the whole rule of audit_log_select). At most 200 at a time.
create or replace function private.mask_as_today(p_table text, p_before jsonb, p_after jsonb, out o_before jsonb, out o_after jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_table regclass := to_regclass(format('public.%I', p_table));
  c text;
  v_was jsonb;
  v_is jsonb;
begin
  o_before := p_before;
  o_after := p_after;
  if v_table is null then
    return;
  end if;
  foreach c in array coalesce((audit.trigger_args(v_table))[2:], '{}') loop
    v_was := p_before -> c;
    v_is := p_after -> c;
    if v_was is not null and jsonb_typeof(v_was) <> 'null' then
      o_before := jsonb_set(o_before, array[c], '"[masked]"');
    end if;
    -- "[masked, changed]" is what the trigger wrote; a value from before it hid the column is compared here.
    if v_is is not null and jsonb_typeof(v_is) <> 'null' and v_is <> '"[masked, changed]"' then
      o_after := jsonb_set(o_after, array[c],
        case when p_before is not null and v_was is distinct from v_is then '"[masked, changed]"' else '"[masked]"' end::jsonb);
    end if;
  end loop;
end $$;
comment on function private.mask_as_today(text, jsonb, jsonb) is
  'P4-T11: the images of an audit entry with the columns that are hidden today masked, as the audit trigger masks them.';

create or replace function public.audit_images(p_ids bigint[])
  returns table (id bigint, before jsonb, after jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if cardinality(p_ids) > 200 then
    raise exception using errcode = '22023', message = 'audit_images: at most 200 entries';
  end if;
  return query
  select l.id, m.o_before, m.o_after
  from public.audit_log l cross join lateral private.mask_as_today(l.table_name, l.before, l.after) m
  where l.id = any (p_ids) and public.can_read_audit_content(l.id);
end $$;
comment on function public.audit_images(bigint[]) is
  'P4-T11, /admin/audit: before and after of these entries, for whoever reads them, with everything that is hidden today hidden in old entries too.';

-- =====================================================================================================
-- F. Indexes
-- =====================================================================================================
-- P1-T04q's indexes serve "newest first" and "newest first in a table". Each other search of the page walks its
-- own index in the same order and stops after one page.
create index if not exists audit_log_record_at_id_idx on public.audit_log (record_id, at desc, id desc) where record_id is not null;
create index if not exists audit_log_actor_at_id_idx on public.audit_log (actor_id, at desc, id desc);
create index if not exists audit_log_action_at_id_idx on public.audit_log (action, at desc, id desc);

-- =====================================================================================================
-- G. The reply-by time of a remark comes from the setting
-- =====================================================================================================
-- 07_threads' rule, with the times of settings.remark_default_reply_by; the same standard times when a value
-- is missing or cannot be read (docs/03 §1).
create or replace function threads.default_due(p_type public.thread_type, p_owner uuid) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_type is null or p_type not in ('instruction', 'question', 'feedback', 'decision', 'escalation') then null
    when x.hours is not null then work.add_working_hours(now(), x.hours, p_owner)
    else work.working_day_end(work.add_working_days(work.local_date(now()), x.days, p_owner))
  end
  from (select coalesce(
          (select s.value ->> p_type::text from public.settings s
           where s.key = 'remark_default_reply_by' and jsonb_typeof(s.value) = 'object'
             and s.value ->> p_type::text ~ '^([1-9][0-9]?_working_(hours|days)|next_working_day_end)$'),
          case when p_type = 'escalation' then '4_working_hours' when p_type in ('feedback', 'decision') then '2_working_days'
               else 'next_working_day_end' end) as v) r
  cross join lateral (select substring(r.v from '^([0-9]+)_working_hours$')::int as hours,
                             coalesce(substring(r.v from '^([0-9]+)_working_days$')::int, 1) as days) x;
$$;

-- =====================================================================================================
-- H. Grants
-- =====================================================================================================
revoke all on function private.setting_rule(text), private.setting_label(text),
  private.setting_problem(jsonb, jsonb, jsonb, text), private.check_setting_value(), private.reads_admin_config(),
  private.last_changes(text, text), private.mask_as_today(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function alerts.param_limit(text), alerts.params_problem(text, jsonb), alerts.check_rule_values()
  from public, anon, authenticated, service_role;
revoke all on function threads.default_due(public.thread_type, uuid) from public, anon, authenticated;
revoke all on function public.settings_overview(), public.alert_rules_state(), public.audit_coverage(),
  public.audit_images(bigint[]), public.config_changes(text) from public, anon;
grant execute on function public.settings_overview(), public.alert_rules_state(), public.audit_coverage(),
  public.audit_images(bigint[]), public.config_changes(text) to authenticated;
