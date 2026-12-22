-- P1-T05b: audit and grants hardening.
--
-- Findings closed here (BUILD_PLAN P1-T05b; tests in supabase/tests/triggers/audit_hardening.test.sql):
--   1. service_role loses TRIGGER, REFERENCES and TRUNCATE on every table and view in public, and in
--      postgres's default privileges for tables created later in public (P1-T05 QA round 2, O-R2-1 and
--      O-R2-3: a trigger planted by service_role runs as the owner when the owner writes the table, which
--      gets past the audit_log insert guard and forges history).
--   2. audit.check_insert(): an event row (sign_in, export, impersonate_view) never carries a before or
--      after image, whoever inserts it and from wherever (P1-T05 QA round 2, O-R2-4). The trigger path
--      now records only change history (insert, update, delete, truncate).
--   3. audit.stamp_actor(): created_by and updated_by are stamped from current_person_id(), and
--      created_at and updated_at from now(), for authenticated callers on every public table that has
--      them (P1-T03 security L1; round 1b adds the two times).
--   4. authenticated loses UPDATE (setval) on every sequence in public, and in the default privileges
--      for sequences created later (P1-T03 QA, forwarded finding 3). USAGE and SELECT stay.
--   5. Every auth_hooks function revokes EXECUTE from PUBLIC explicitly (P1-T03 security round 3 note).
--   6. supabase_admin's default privileges in public, which still give anon everything (P1-T03 security
--      L5), cannot be reversed by a migration: see section 6. supabase/tests/rls/01_grants.test.sql stays
--      the guard.
--
-- Nothing in the repository needs the privileges taken away here (checked for this task):
--   * supabase/functions/revoke-sessions calls rpc revoke_exited_sessions as service_role through
--     PostgREST: EXECUTE only. PostgREST runs no TRUNCATE, CREATE TRIGGER or REFERENCES.
--   * supabase/seed.sql, supabase/seed/reference.sql, the migrations and the e2e fixture
--     (web/e2e/f1-sign-in.spec.ts localSql) run as postgres, the owner.
--   * .github/workflows/ci.yml runs no SQL as service_role.
--   * supabase/tests: every TRUNCATE runs as postgres; the only service_role TRUNCATE is QA's audit_log
--     probe, which expects 42501. Nothing calls setval.

-- =====================================================================================================
-- 1. service_role: no TRIGGER, REFERENCES or TRUNCATE in public
-- =====================================================================================================
-- TRIGGER lets the role attach its own code to a table, and that code runs as whoever writes the table
-- next (the owner included). REFERENCES lets it hang a foreign key with a referential action on a table
-- (a cascade runs child-table triggers as the owner). TRUNCATE ignores RLS and the row audit trigger.
-- Edge functions reach the database through PostgREST, which uses none of the three. service_role keeps
-- SELECT, INSERT, UPDATE, DELETE and MAINTAIN. (A table-level revoke also clears the same privilege on
-- every column, so no column-level REFERENCES is left either.)
revoke truncate, references, trigger on all tables in schema public from service_role;
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from service_role;

-- =====================================================================================================
-- 4. authenticated: no UPDATE on sequences in public (setval)
-- =====================================================================================================
-- UPDATE on a sequence allows setval(): resetting ad_metrics_daily_id_seq would make the sync's inserts
-- fail on duplicate ids. Identity columns need no sequence privilege to insert; a serial default needs
-- USAGE (nextval), which stays, with SELECT (currval, last_value).
revoke update on all sequences in schema public from authenticated;
alter default privileges for role postgres in schema public
  revoke update on sequences from authenticated;

-- =====================================================================================================
-- 2. audit_log: events carry no images; the trigger path records only change history
-- =====================================================================================================
-- Replaces P1-T05's guard (same trigger, same owner check). The rules, in order:
--   * An event (sign_in, export, impersonate_view) may be inserted by anyone with the INSERT grant
--     (service_role for edge functions; P1-T06's sign-in trigger as the owner), but before and after
--     must both be null (SQL null; a jsonb 'null' is a value and is refused). Otherwise an event could
--     be made to look like a change in a viewer that shows images. This holds on the trigger path too.
--   * Change history (insert, update, delete, truncate) only on the trigger path: current_user is the
--     owner of audit.log_row_change() (the definer audit triggers run as that owner) and
--     pg_trigger_depth() > 1 (this guard runs inside another trigger). Unchanged from P1-T05.
--   * Anything else, including any other action on the trigger path: 42501, with P1-T05's message.
-- Still not security definer, and still reads only pg_catalog (see 05_audit).
create or replace function audit.check_insert() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if new.action in ('sign_in', 'export', 'impersonate_view') then
    if new.before is not null or new.after is not null then
      raise exception 'audit_log: an event (%) carries no before or after image', new.action
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.action in ('insert', 'update', 'delete', 'truncate')
     and pg_catalog.pg_trigger_depth() > 1
     and current_user = (select r.rolname
                         from pg_catalog.pg_proc p
                         join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                         join pg_catalog.pg_roles r on r.oid = p.proowner
                         where n.nspname = 'audit' and p.proname = 'log_row_change' and p.pronargs = 0) then
    return new;
  end if;
  raise exception 'audit_log: a direct insert may only record sign_in, export or impersonate_view, not %',
    coalesce(new.action, 'null')
    using errcode = 'insufficient_privilege';
end $$;
comment on function audit.check_insert() is
  'BEFORE INSERT guard on audit_log (P1-T05, P1-T05b): events (sign_in, export, impersonate_view) without images from anyone with the grant; change history only from the audit triggers.';

-- =====================================================================================================
-- 3. created_by, created_at, updated_by, updated_at: stamped for authenticated callers (P1-T03 security L1)
-- =====================================================================================================
-- Who is stamped
--   The caller is authenticated when current_user is authenticated (the Data API's role for a signed-in
--   person) or when the session's role setting is authenticated, which is still true inside a security
--   definer function that a signed-in person called (current_user is then the function's owner). So a
--   definer RPC (P1-T04b approvals) records the person who called it; definer RPCs do not set these
--   columns themselves (P1-T05b round 1 decision). Everyone else keeps the values they supply (or the
--   column defaults): postgres (migrations, seed, the e2e fixture, cron), service_role (edge functions)
--   and Supabase Auth's role (the P1-T06 triggers on auth tables, which run as postgres with no role set).
--   This matches P1-T03's guard triggers, which also act only on authenticated.
-- What is stamped (each column only where the table has it; the trigger arguments name them)
--   INSERT  created_by and updated_by := current_person_id() (null for a session that reaches no person;
--           RLS refuses such writes anyway); created_at and updated_at := now(); whatever the caller sent.
--   UPDATE  created_by and created_at := their old values: they never change for authenticated callers.
--           updated_by := current_person_id() and updated_at := now() when the update changes anything
--           else; when it changes nothing else, both keep their old values, so a no-op update stays a
--           no-op (the audit trigger writes no row for it, as before) and an update that only forges these
--           columns changes nothing. "Changes anything" uses the audit trigger's own test (to_jsonb of the
--           rows, compared with all four columns at their old values), so the two always agree.
--   now() is the transaction's start time, the same value the column defaults use.
-- Order (BEFORE ROW triggers fire in name order; AFTER triggers see the final row)
--   The trigger is named _stamp_actor so that it fires before every other BEFORE ROW trigger on the
--   table ('_' sorts before every lower-case letter): P1-T03's guard_* triggers (and P1-T04b's column
--   guards to come) then see the stamped, trustworthy values, never ones the caller chose. The guards
--   that exist today read none of the four columns, and UPDATE OF column triggers fire on the statement's
--   SET list, so the stamp neither triggers nor hides them. The audit triggers are AFTER ROW, so the audit
--   images always hold the stamped values. No other trigger may write these four columns;
--   audit_hardening.test.sql pins that _stamp_actor is the first BEFORE ROW trigger of every such table.
-- Security invoker on purpose: current_user must be the caller's. pg_temp is last in its search_path
-- (inside a definer call it runs as the owner, so a temp type must never shadow one used here).
create or replace function audit.stamp_actor() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
declare
  v_me uuid;
begin
  if current_user <> 'authenticated'
     and coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  v_me := public.current_person_id();
  if tg_op = 'INSERT' then
    if 'created_by' = any (tg_argv) then new.created_by := v_me; end if;
    if 'updated_by' = any (tg_argv) then new.updated_by := v_me; end if;
    if 'created_at' = any (tg_argv) then new.created_at := pg_catalog.now(); end if;
    if 'updated_at' = any (tg_argv) then new.updated_at := pg_catalog.now(); end if;
    return new;
  end if;
  if 'created_by' = any (tg_argv) then new.created_by := old.created_by; end if;
  if 'created_at' = any (tg_argv) then new.created_at := old.created_at; end if;
  if 'updated_by' = any (tg_argv) then new.updated_by := old.updated_by; end if;
  if 'updated_at' = any (tg_argv) then new.updated_at := old.updated_at; end if;
  if ('updated_by' = any (tg_argv) or 'updated_at' = any (tg_argv)) and to_jsonb(new) <> to_jsonb(old) then
    if 'updated_by' = any (tg_argv) then new.updated_by := v_me; end if;
    if 'updated_at' = any (tg_argv) then new.updated_at := pg_catalog.now(); end if;
  end if;
  return new;
end $$;
comment on function audit.stamp_actor() is
  'BEFORE INSERT OR UPDATE row trigger (P1-T05b): for authenticated callers, created_by/updated_by come from current_person_id() and created_at/updated_at from now(); created_* never change on update, updated_* only on a real change. Arguments: the stamped columns the table has.';

-- The stamped columns a table has (created_at, created_by, updated_at, updated_by), in name order: the
-- trigger arguments.
create or replace function audit.stamp_columns(p_table regclass) returns text[]
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(a.attname::text order by a.attname), '{}')
  from pg_catalog.pg_attribute a
  where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
    and a.attname in ('created_at', 'created_by', 'updated_at', 'updated_by');
$$;

-- (Re)attach the stamp trigger to one table, with its current stamped columns as arguments.
create or replace function audit.attach_stamp(p_table regclass) returns void
  language plpgsql set search_path = public, pg_temp as $$
declare
  v_cols text[] := audit.stamp_columns(p_table);
begin
  if cardinality(v_cols) = 0 then
    raise exception 'audit: % has no created_at, created_by, updated_at or updated_by column', p_table;
  end if;
  execute format(
    'create or replace trigger _stamp_actor before insert or update on %s '
    'for each row execute function audit.stamp_actor(%s)',
    p_table,
    (select string_agg(quote_literal(x), ', ' order by o) from unnest(v_cols) with ordinality u(x, o)));
end $$;

-- (Re)attach to every table in public that has any of the four columns, audited or not (the excluded
-- tables are written by jobs, but a signed-in person's write there must not choose its author or times
-- either). Today that is 99 tables, each with all four. Returns the number of tables.
create or replace function audit.attach_stamp_all() returns int
  language plpgsql set search_path = public, pg_temp as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select c.oid::regclass as t
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and cardinality(audit.stamp_columns(c.oid::regclass)) > 0
    order by c.relname
  loop
    perform audit.attach_stamp(r.t);
    n := n + 1;
  end loop;
  return n;
end $$;

-- audit.attach_all() is what a migration that adds a table or a pii column ends with (05_audit). From
-- now on it also (re)attaches the stamp triggers, so one call keeps both up to date. Same return value
-- as before: the number of audited tables.
create or replace function audit.attach_all() returns int
  language plpgsql set search_path = public, pg_temp as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select c.oid::regclass as t
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and c.relname <> all (audit.excluded_tables())
    order by c.relname
  loop
    perform audit.attach(r.t);
    n := n + 1;
  end loop;
  perform audit.attach_stamp_all();
  return n;
end $$;

-- Only the migration owner runs these; trigger functions need no EXECUTE grant to fire. New functions
-- get EXECUTE for PUBLIC from the global default, so it is revoked here explicitly.
revoke all on function audit.check_insert(), audit.stamp_actor(), audit.stamp_columns(regclass),
  audit.attach_stamp(regclass), audit.attach_stamp_all(), audit.attach_all()
  from public, anon, authenticated, service_role;

select audit.attach_stamp_all() as tables_stamped;

-- =====================================================================================================
-- 5. auth_hooks: EXECUTE revoked from PUBLIC on every function, explicitly
-- =====================================================================================================
-- 13_auth_hook ran "alter default privileges in schema auth_hooks revoke execute on functions from
-- public". A per-schema default can only add to the global defaults, never take away from them, and the
-- global default gives PUBLIC EXECUTE on every new function, so that statement did nothing (pg_default_acl
-- has no row for auth_hooks). Every auth_hooks function today already has an explicit ACL (13_auth_hook
-- section 7); this names each one, so the revoke does not depend on a statement's position in that
-- file. A function added to auth_hooks later must carry its own revoke: audit_hardening.test.sql pins
-- this list and fails on any auth_hooks function that PUBLIC can execute.
revoke all on function
  auth_hooks.refusal(),
  auth_hooks.test_domain(),
  auth_hooks.test_sign_in_enabled(),
  auth_hooks.is_test_address(text),
  auth_hooks.is_password_account(jsonb, text),
  auth_hooks.person_has_access(uuid),
  auth_hooks.before_user_created(jsonb),
  auth_hooks.link_person_from_identity(),
  auth_hooks.guard_new_user(),
  auth_hooks.guard_user_update(),
  auth_hooks.record_sign_in(),
  auth_hooks.end_sessions(uuid, boolean),
  auth_hooks.end_sessions_on_exit()
  from public, anon, authenticated, service_role;
-- The hook itself stays callable by Supabase Auth (13_auth_hook section 7); restated so this file alone
-- shows the whole ACL of the schema.
grant execute on function auth_hooks.before_user_created(jsonb) to supabase_auth_admin;

-- =====================================================================================================
-- 6. supabase_admin's default privileges in public (P1-T03 security L5): not reversible here
-- =====================================================================================================
-- supabase_admin's defaults give anon, authenticated and service_role every privilege on tables,
-- sequences and functions that supabase_admin creates in public. Migrations run as postgres, which is
-- not a superuser and not a member of supabase_admin, so
--   alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
-- fails with  ERROR: 42501: permission denied to change default privileges  (same for sequences and
-- functions; "set role supabase_admin" fails with 42501 permission denied to set role). Nothing is
-- changed here. The guard stays supabase/tests/rls/01_grants.test.sql, which fails on any table, view,
-- sequence or function in public that anon can use, whoever created it; and no extension may be
-- installed into public.
