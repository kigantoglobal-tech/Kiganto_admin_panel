-- How a database says whether it is staging or production (found on 27 December 2026 by rehearsing the first deploy).
--
-- Until now that was a setting of the database: alter database postgres set app.environment = 'staging'. On Supabase the
-- role postgres is no superuser, and since Postgres 15 only a superuser stores a setting of one's own: "permission denied
-- to set parameter". Then no background job is scheduled, and production would count as "not set", where the test sign-in
-- is allowed. So the mark is a row now, written once by hand in the SQL Editor before the first deploy
-- (docs/11 step 5, docs/12 part 2), because the deploy looks at it before it touches anything:
--
--   create schema if not exists kiganto_environment;
--   create table if not exists kiganto_environment.mark (
--     only_one boolean primary key default true check (only_one),
--     name text not null check (name in ('staging', 'production')));
--   insert into kiganto_environment.mark (name) values ('staging');
--
-- The row wins over the setting: a session can set app.environment for itself, nobody but the owner writes the row.
-- Without a row the setting still counts, so tests can say what they are, and a local database is neither.
create schema if not exists kiganto_environment;
create table if not exists kiganto_environment.mark (
  only_one boolean primary key default true check (only_one),
  name text not null check (name in ('staging', 'production')));
alter table kiganto_environment.mark enable row level security;
revoke all on schema kiganto_environment from public, anon, authenticated, service_role;
revoke all on kiganto_environment.mark from public, anon, authenticated, service_role;
comment on schema kiganto_environment is 'Whether this database is staging or production; not part of the API and not in a backup.';
comment on table kiganto_environment.mark is
  'One row: staging or production; none on a local database. Written by hand before the first deploy (docs/11 step 5, docs/12 part 2). Read through private.environment().';

create function private.environment() returns text
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select m.name from kiganto_environment.mark m), nullif(current_setting('app.environment', true), ''));
$$;
comment on function private.environment() is
  'staging, production, or null: the row of kiganto_environment.mark, else the setting app.environment of this session or database. Everything that depends on it asks here.';
revoke all on function private.environment() from public, anon, authenticated, service_role;

-- Every function that read the setting asks the one function, changed where it stands.
do $$
declare
  r record;
  v_def text;
  v_n int := 0;
begin
  for r in
    select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f' and p.oid <> 'private.environment()'::regprocedure
      and n.nspname in ('private', 'auth_hooks', 'public', 'delivery', 'alerts', 'tasks', 'access', 'setup', 'kpi', 'deliverables', 'threads', 'work', 'audit')
      and p.prosrc ~ 'current_setting\(''app\.environment'''
  loop
    v_def := regexp_replace(pg_get_functiondef(r.oid), '(pg_catalog\.)?current_setting\(''app\.environment'',\s*true\)', 'private.environment()', 'g');
    if v_def ~ 'current_setting\(''app\.environment''' then
      raise exception 'environment mark: % reads app.environment in another way', r.oid::regprocedure;
    end if;
    execute v_def;
    v_n := v_n + 1;
  end loop;
  if v_n < 14 then
    raise exception 'environment mark: only % functions were changed', v_n;
  end if;
end $$;

-- The migrations before this one asked the setting, so on a server with the row they scheduled nothing. Every schedule
-- function is called here once more; each replaces its own jobs. A later migration calls its own, as before.
do $$
declare
  r record;
begin
  if to_regclass('cron.job') is null or coalesce(private.environment(), '') not in ('staging', 'production') then
    raise notice 'background jobs not scheduled: this database is % (only staging or production run them)', coalesce(private.environment(), 'neither');
    return;
  end if;
  for r in
    select p.oid::regproc::text as fn, p.pronargs from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname like 'schedule\_%' order by p.proname
  loop
    execute format('select %s(%s)', r.fn, case when r.pronargs = 0 then '' else 'true' end);
  end loop;
end $$;
