-- P1-T05 audit trail.
--
-- What it does
--   * One generic row trigger, audit.log_row_change(), AFTER INSERT OR UPDATE OR DELETE on every table
--     in public except the ones in audit.excluded_tables() (audit_log itself, and the tables written
--     only by sync jobs or cron), plus a statement trigger that logs TRUNCATE (which fires no row
--     trigger). It writes public.audit_log:
--     who (actor_id, actor_role), what (action, table_name, record_id), before and after (row images
--     as jsonb), and ip (first x-forwarded-for value of the API request, best effort).
--   * Restricted personal data (spec flag pii) and the secret-like columns in audit.secret_columns()
--     are masked in before and after: "[masked]", or "[masked, changed]" in after when an update
--     changed it. Null stays null.
--   * public.audit_log is append-only for everyone: no update, delete or truncate grants for the API
--     roles, plus a statement trigger that refuses update, delete and truncate for any role.
--
-- Where the pii list comes from, and how it stays in sync with the spec
--   spec/spec.py writes "[restricted personal data]" into the comment of every pii column
--   (spec/schema.sql, copied into each migration). audit.attach(table) reads those comments and passes
--   the masked column names (pii from the comments, plus audit.secret_columns()) and the uuid key
--   column to the trigger as arguments, so the list is visible in the trigger definition and costs
--   nothing per row.
--   When the spec adds a table or a pii column, the new migration copies the generated table and
--   comment lines and ends with:   select audit.attach_all();
--   supabase/tests/triggers/audit.test.sql fails until it does (missing trigger, or trigger arguments
--   that differ from the comments), and it also pins the spec's current pii list.
--
-- Who did it
--   actor_id is the person whose auth_user_id = auth.uid(), even when that person has exited (an exited
--   person's write, if one ever got through, must not be hidden). For active people this equals
--   current_person_id(). Writes with no signed-in user (migrations, seeds, jobs, service_role) have
--   actor_id null. audit_log has no column for the raw auth.uid() or the database role (see report).

create schema if not exists audit;
comment on schema audit is 'Audit trail machinery (P1-T05). Not exposed through the Data API.';
revoke all on schema audit from public;

-- The one list of tables that are never audited (pinned by supabase/tests/triggers/audit.test.sql).
--   audit_log             the log itself; auditing it would recurse.
--   Written only by sync jobs or cron (every column filled by sys or integ.* in spec/spec.py, no CSV
--   import template); re-derivable from the source system or from audited tables, and high volume, so
--   a 7-year copy would only fill the log:
--   ad_metrics_daily      Meta / Google Ads sync, hourly with a 7-day backfill.
--   ad_spend_intraday     hourly spend snapshots for cap alerts (90-day retention).
--   social_metrics_daily  social sync, daily 02:00.
--   seo_metrics_daily     Search Console / GA4 sync, daily 02:00.
--   kpi_measurements      kpi.compute_all(), nightly; recomputed from audited source records.
--   work_sheet_rows       sync-sheets job, every 15 min; the daily updates it fills are audited.
--   sync_runs             one row per sync job run.
--   notifications         written by notify(); the events behind them are audited (and done_at /
--                         snoozed_until are a person's own inbox state).
--   alert_events          alert engine history (every column sys); the person-made changes it
--                         mirrors (acknowledge, snooze, notes) are audited on alerts.
create or replace function audit.excluded_tables() returns name[]
  language sql immutable as $$
  select '{audit_log,ad_metrics_daily,ad_spend_intraday,social_metrics_daily,seo_metrics_daily,kpi_measurements,work_sheet_rows,sync_runs,notifications,alert_events}'::name[];
$$;

-- Secret-like columns masked as well as the pii ones (architect decision, P1-T05). Explicit list,
-- pinned by the audit test: push keys of a person's browser, and the Vault secret name of an
-- integration.
create or replace function audit.secret_columns() returns table (table_name name, column_name name)
  language sql immutable as $$
  values ('push_subscriptions'::name, 'p256dh'::name),
         ('push_subscriptions', 'auth'),
         ('integration_connections', 'secret_ref');
$$;

-- pii columns of a table, from the "[restricted personal data]" marker spec.py puts in column comments.
create or replace function audit.pii_columns(p_table regclass) returns text[]
  language sql stable set search_path = public as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
  from pg_attribute a
  join pg_description d
    on d.objoid = a.attrelid and d.classoid = 'pg_class'::regclass and d.objsubid = a.attnum
  where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
    and d.description like '%[restricted personal data]%';
$$;

-- Trigger arguments for a table: [uuid key column or '', masked column, masked column, ...], where the
-- masked columns are the pii ones (comments) plus the table's audit.secret_columns().
-- The key is the single-column uuid primary key (id, or person_id on people_private and
-- person_settings). Tables with a composite or non-uuid key get '' and record_id stays null; their
-- key is in the before and after images.
create or replace function audit.trigger_args(p_table regclass) returns text[]
  language sql stable set search_path = public as $$
  select array[coalesce((
    select a.attname::text
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = p_table and i.indisprimary and i.indnatts = 1 and a.atttypid = 'uuid'::regtype
  ), '')]
  || audit.pii_columns(p_table)
  || coalesce((select array_agg(s.column_name::text order by s.column_name)
               from audit.secret_columns() s
               join pg_class c on c.relname = s.table_name and c.relnamespace = 'public'::regnamespace
               where c.oid = p_table), '{}');
$$;

-- Replace the given columns' values in a row image with "[masked]". Null values stay null.
create or replace function audit.mask(p_row jsonb, p_cols text[]) returns jsonb
  language sql immutable set search_path = public as $$
  select case when p_row is null then null else
    p_row || coalesce((
      select jsonb_object_agg(c, '"[masked]"'::jsonb)
      from unnest(p_cols) c
      where p_row ? c and jsonb_typeof(p_row -> c) <> 'null'
    ), '{}'::jsonb)
  end;
$$;

create or replace function audit.log_row_change() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  v_key text := nullif(tg_argv[0], '');
  v_masked text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}');  -- pii + secret-like columns
  v_old jsonb;
  v_new jsonb;
  v_after jsonb;
  v_actor uuid;
  v_role public.app_role;
  v_ip inet;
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

  v_after := audit.mask(v_new, v_masked);
  if tg_op = 'UPDATE' then
    foreach c in array v_masked loop
      if jsonb_typeof(v_after -> c) = 'string' and (v_old -> c) is distinct from (v_new -> c) then
        v_after := jsonb_set(v_after, array[c], '"[masked, changed]"');
      end if;
    end loop;
  end if;

  select p.id, p.role into v_actor, v_role from public.people p where p.auth_user_id = auth.uid();

  begin
    v_ip := nullif(trim(split_part(
              current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1)), '')::inet;
  exception when others then
    v_ip := null;  -- no API request, or a value that is not an address
  end;

  insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, before, after, ip)
  values (v_actor, v_role, lower(tg_op), tg_table_name,
          case when v_key is null then null else (coalesce(v_new, v_old) ->> v_key)::uuid end,
          audit.mask(v_old, v_masked), v_after, v_ip);
  return null;
end $$;

-- TRUNCATE fires no row trigger, so it gets its own statement trigger: one audit row, no images.
-- (G-17 forbids truncate on business tables; until P1-T03 revokes the platform default grant, this
-- at least leaves a trace.)
create or replace function audit.log_truncate() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_role public.app_role;
begin
  select p.id, p.role into v_actor, v_role from public.people p where p.auth_user_id = auth.uid();
  insert into public.audit_log (actor_id, actor_role, action, table_name)
  values (v_actor, v_role, 'truncate', tg_table_name);
  return null;
end $$;

-- (Re)attach the audit triggers to one table, with its current key and masked-column arguments.
create or replace function audit.attach(p_table regclass) returns void
  language plpgsql set search_path = public as $$
begin
  if (select c.relname from pg_class c where c.oid = p_table) = any (audit.excluded_tables()) then
    raise exception 'audit: % is excluded from auditing', p_table;
  end if;
  execute format(
    'create or replace trigger audit_row_change after insert or update or delete on %s '
    'for each row execute function audit.log_row_change(%s)',
    p_table,
    (select string_agg(quote_literal(x), ', ' order by o)
     from unnest(audit.trigger_args(p_table)) with ordinality u(x, o)));
  execute format(
    'create or replace trigger audit_truncate after truncate on %s '
    'for each statement execute function audit.log_truncate()', p_table);
end $$;

-- (Re)attach to every table in public except the excluded ones. Returns the number of tables.
create or replace function audit.attach_all() returns int
  language plpgsql set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select c.oid::regclass as t
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and c.relname <> all (audit.excluded_tables())
    order by c.relname
  loop
    perform audit.attach(r.t);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Only the migration owner runs these. Trigger functions need no EXECUTE grant to fire.
revoke all on all functions in schema audit from public;

select audit.attach_all();

-- ---------------------------------------------------------------------------------------------------
-- audit_log is append-only
-- ---------------------------------------------------------------------------------------------------
create or replace function audit.refuse_change() returns trigger
  language plpgsql set search_path = public as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', lower(tg_op)
    using errcode = 'insufficient_privilege';
end $$;
revoke all on function audit.refuse_change() from public;

-- Statement level, so it fires even when no row matches, and for truncate.
create or replace trigger audit_log_append_only
  before update or delete or truncate on public.audit_log
  for each statement execute function audit.refuse_change();

-- API roles: read (rows only through the RLS select policy written in P1-T04: Founder, and Portal Admin
-- for platform tables only) and, for service_role (edge functions logging sign_in or export), insert.
-- Nobody updates or deletes.
-- authenticated cannot insert directly: rows come from the trigger (security definer), so nobody can
-- forge an entry under another person's name.
revoke all on table public.audit_log from public, anon, authenticated, service_role;
grant select on table public.audit_log to authenticated, service_role;
grant insert on table public.audit_log to service_role;

-- The identity sequence: resetting it (setval) would make every audited write fail on a duplicate id.
do $$
begin
  execute format('revoke all on sequence %s from public, anon, authenticated, service_role',
                 pg_get_serial_sequence('public.audit_log', 'id'));
end $$;
