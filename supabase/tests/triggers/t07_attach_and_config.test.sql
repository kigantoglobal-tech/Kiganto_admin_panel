-- P1-T07: two pins the Phase 1 reviews asked for (BUILD_PLAN P1-T07).
--   1. audit.attach_all() also stamps (P1-T05b QA M27, "missed by the whole suite"): a table added later
--      with created_by / updated_by gets _stamp_actor from audit.attach_all() alone, and _stamp_actor fires
--      before the table's other BEFORE ROW triggers, so they see the stamped author, never the caller's.
--      Today a broken attach_all() would fail only at the next schema change; this fails at once.
--   2. No project function switches role, in its configuration (`set role = ...` on a function would run
--      its body as another role, past RLS and the grants) or in its body (SET ROLE, set_config('role', ...)).
--      Round 2 (security L-6): every schema but the system and extension ones (alerts, delivery and threads
--      included), so a schema added later is covered too.
-- Fixtures are fictional and live in this rolled-back transaction.
begin;
select plan(10);

update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000010';

-- ---- 1. audit.attach_all() and the stamp ------------------------------------------------------------
create table public.t07_attach_probe (
  id uuid default gen_random_uuid() primary key,
  note text,
  seen_by text,
  created_at timestamptz default now() not null,
  created_by uuid,
  updated_at timestamptz default now() not null,
  updated_by uuid
);
-- A BEFORE ROW trigger of the table's own, named so that it sorts after '_stamp_actor' (as the guard_*
-- triggers do): it records the author it sees.
create function public.t07_attach_peek() returns trigger language plpgsql as $$
begin
  new.seen_by := coalesce(new.created_by::text, 'null');
  return new;
end $$;
create trigger a_peek before insert on public.t07_attach_probe for each row execute function public.t07_attach_peek();

select is((select count(*)::int from pg_trigger where tgrelid = 'public.t07_attach_probe'::regclass and tgname = '_stamp_actor'),
  0, 'a new table has no _stamp_actor before audit.attach_all()');
select ok(audit.attach_all() > 0, 'audit.attach_all() runs (as a migration that adds a table ends)');
select is(
  array(select t.tgname::text || ' ' || pg_catalog.encode(t.tgargs, 'escape') from pg_trigger t
        where t.tgrelid = 'public.t07_attach_probe'::regclass and not t.tgisinternal
          and t.tgname in ('_stamp_actor', 'audit_row_change') order by 1),
  array['_stamp_actor created_at\000created_by\000updated_at\000updated_by\000', 'audit_row_change ' ||
        (select pg_catalog.encode(t.tgargs, 'escape') from pg_trigger t
         where t.tgrelid = 'public.t07_attach_probe'::regclass and t.tgname = 'audit_row_change')],
  'audit.attach_all() alone attaches both the audit trigger and _stamp_actor, with the four stamped columns (M27)');
select is(
  (select t.tgname::text from pg_trigger t
   where t.tgrelid = 'public.t07_attach_probe'::regclass and not t.tgisinternal
     and (t.tgtype::int & 2) = 2 and (t.tgtype::int & 1) = 1  -- BEFORE, FOR EACH ROW
   order by t.tgname limit 1),
  '_stamp_actor', '_stamp_actor is the first BEFORE ROW trigger of the new table (triggers fire in name order)');

-- As the Employee (signed in), forging another author: the peek trigger sees the stamped author.
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000010', 'role', 'authenticated')::text, true);
insert into public.t07_attach_probe (note, created_by, updated_by)
values ('forged', 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select seen_by || ' ' || created_by::text || ' ' || updated_by::text from public.t07_attach_probe where note = 'forged'),
  'a0000000-0000-4000-8000-000000000010 a0000000-0000-4000-8000-000000000010 a0000000-0000-4000-8000-000000000010',
  'a signed-in insert naming another author: the later BEFORE trigger and the row both hold the signed-in person (stamped first)');

-- ---- 2. no function switches role --------------------------------------------------------------------
-- Project schemas: every schema with functions except the system ones, the Supabase service schemas and
-- extension members (their bodies are not ours).
-- SET [LOCAL | SESSION] ROLE / SESSION AUTHORIZATION, but not "set role = ..." (an UPDATE of a column named role).
create function pg_temp.set_role_re() returns text language sql immutable as
  $$ select '\mset\s+(local\s+|session\s+)?(role|session\s+authorization)\M(?!\s*=)' $$;
-- The body without its comments (a comment that mentions SET ROLE switches nothing: P1-T14's
-- private.work_tasks_flow explains in a comment that PostgREST sets the role).
create function pg_temp.code_only(p text) returns text language sql immutable as
  $$ select regexp_replace(regexp_replace(p, '/\*.*?\*/', '', 'g'), E'--[^\n]*', '', 'g') $$;
create temp view project_fns as
  select p.oid, p.oid::regprocedure::text as fn, n.nspname, p.proconfig, p.prosrc
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'auth', 'storage', 'realtime',
                          'extensions', 'graphql', 'graphql_public', 'net', 'cron', 'vault', 'pgsodium',
                          'pgsodium_masks', 'supabase_functions', 'supabase_migrations', 'pgbouncer', 'pgtle')
    and n.nspname not like 'pg\_temp%' and n.nspname not like 'pg\_toast\_temp%'
    and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');
select ok(
  (select array_agg(distinct nspname) from project_fns)
    @> array['public', 'private', 'audit', 'work', 'auth_hooks', 'alerts', 'delivery', 'threads']::name[],
  'the scan covers every project schema, alerts, delivery and threads included (security L-6)');
select is_empty(
  $$ select f.fn || ' ' || c from project_fns f cross join unnest(f.proconfig) c
     where c ~* '^role=' or c ~* '^session_authorization=' $$,
  'no project function sets role (or session_authorization) in its configuration');
select is_empty(
  $$ select f.fn from project_fns f
     where pg_temp.code_only(f.prosrc) ~* pg_temp.set_role_re()
        or (pg_temp.code_only(f.prosrc) ~* 'set_config\s*\(\s*''(role|session_authorization)'''
            and f.fn not in ('sheet_rows_take(uuid,text[],jsonb,boolean,uuid)', 'sheet_outbox(uuid,text[],integer,uuid)')) $$,
  'no project function switches role in its body (SET ROLE, SET SESSION AUTHORIZATION, set_config(''role'', ...)), but the two of P5 sheets');
-- P5 sheets (20261229000000): the two that write and read a connected Google Sheet give up the service role for that of a
-- signed-in person, so that row security and the guards hold. Only down, and back to what the caller was: never to another
-- role named in the text, never as a definer, never for a caller who is signed in.
select is((select string_agg(p.proname || ' ' || p.prosecdef || ' ' || has_function_privilege('authenticated', p.oid, 'execute') || ' ' || has_function_privilege('anon', p.oid, 'execute') || ' '
             || (select string_agg(distinct m[1], ' ' order by m[1]) from regexp_matches(pg_temp.code_only(p.prosrc), 'set_config\s*\(\s*''role''\s*,\s*([^,]+),', 'gi') m), '; ' order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('sheet_rows_take', 'sheet_outbox')),
  'sheet_outbox false false false ''authenticated'' v_role_was; sheet_rows_take false false false ''authenticated'' v_role_was',
  'the two switch to authenticated and back, run as their caller, and nobody signed in calls them');
select is(
  array['begin; set local role service_role; end' ~* pg_temp.set_role_re(),
        'execute ''SET ROLE postgres''' ~* pg_temp.set_role_re(),
        'set session authorization postgres' ~* pg_temp.set_role_re(),
        'update public.people set role = p_role' ~* pg_temp.set_role_re(),
        pg_temp.code_only(E'x := 1; -- (SET ROLE by PostgREST)\nperform 1; /* set local role postgres */') ~* pg_temp.set_role_re(),
        pg_temp.code_only(E'-- a note\nset local role postgres;') ~* pg_temp.set_role_re()],
  array[true, true, true, false, false, true],
  'the body pattern finds SET [LOCAL] ROLE and SET SESSION AUTHORIZATION, not an UPDATE of a column named role nor a comment; code after a comment is still scanned');

select * from finish();
rollback;
