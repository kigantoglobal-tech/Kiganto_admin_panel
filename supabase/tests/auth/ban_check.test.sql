-- P1-T06s: a banned account ends at the database (P1-T06r security L-1).
-- public.current_person_id() (migration *_13c_ban_check.sql) returns null while the caller's auth user
-- has banned_until in the future, with or without a session_id in the token. A ban made through the
-- Auth admin API (PUT /auth/v1/admin/users/{id} {"ban_duration": "24h"}) sets banned_until and keeps
-- the session row; that is replayed here by setting banned_until directly. ban_duration "none" sets it
-- to null. Supabase Auth reads a ban as "now < banned_until".
--
-- Fictional rows only (G-13), inside a rolled-back transaction. Auth rows are made by hand, shaped like
-- the ones Supabase Auth writes (see session_check.test.sql). Seeded people used (supabase/seed.sql):
-- 01 Asha (founder), 08 Harish (account manager, owns brands), 10 Jai (employee).
begin;
select plan(30);

-- ---- helpers (as in session_check.test.sql) ---------------------------------------------------------
create function pg_temp.new_user() returns uuid language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'pgtap-' || v || '@ban-check.example', now(),
          '{"provider": "google", "providers": ["google"]}'::jsonb, '{}'::jsonb, now(), now());
  return v;
end $$;

create function pg_temp.new_session(p_user uuid) returns uuid language plpgsql as $$
declare
  s uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s, p_user, now(), now());
  insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at, updated_at)
  values (replace(gen_random_uuid()::text, '-', ''), p_user::text, false, s, now(), now());
  return s;
end $$;

-- The claims of an access token as Supabase Auth issues it; p_session null: no session_id key.
create function pg_temp.token(p_user uuid, p_session uuid default null) returns jsonb language sql as $$
  select jsonb_build_object(
           'iss', 'http://127.0.0.1:54321/auth/v1', 'aud', 'authenticated', 'sub', p_user,
           'exp', extract(epoch from now() + interval '1 hour')::bigint, 'iat', extract(epoch from now())::bigint,
           'email', '', 'phone', '', 'role', 'authenticated', 'aal', 'aal1',
           'app_metadata', '{"provider": "google", "providers": ["google"]}'::jsonb, 'user_metadata', '{}'::jsonb,
           'amr', jsonb_build_array(jsonb_build_object('method', 'oauth', 'timestamp', extract(epoch from now())::bigint)),
           'is_anonymous', false)
      || case when p_session is null then '{}'::jsonb else jsonb_build_object('session_id', p_session) end;
$$;

-- What a caller with these claims gets as the authenticated role, through RLS.
create function pg_temp.view(p_claims jsonb) returns text language plpgsql as $$
declare
  v text;
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
  execute 'set local role authenticated';
  select format('person=%s me=%s role=%s brands=%s',
                coalesce(public.current_person_id()::text, 'null'),
                coalesce(public.me() -> 'person' ->> 'id', 'null'),
                coalesce(public.my_role()::text, 'null'),
                (select count(*) from public.brands))
    into v;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.nothing() returns text language sql immutable as $$
  select 'person=null me=null role=null brands=0'::text;
$$;
create function pg_temp.me_as(p_claims jsonb) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
  execute 'set local role authenticated';
  v := public.me();
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.brands_as(p_claims jsonb) returns bigint language plpgsql as $$
declare
  v bigint;
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
  execute 'set local role authenticated';
  select count(*) into v from public.brands;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- A ban as the Auth admin API writes it (banned_until = now + ban_duration; "none" = null).
create function pg_temp.ban(p_user uuid, p_until timestamptz) returns void language sql as $$
  update auth.users set banned_until = p_until where id = p_user;
$$;

-- Scans made by one current_person_id() call, from this transaction's statistics:
-- {auth.sessions sequential, auth.sessions any index, auth.users sequential, auth.users primary key}.
-- P1-T07 (P1-T06s QA N-4): the sessions lookup counts a scan of any index of auth.sessions. With
-- statistics (ANALYZE, as in production) the planner may take sessions_user_id_idx instead of
-- sessions_pkey; both are one indexed probe, and the pin must not depend on which.
create function pg_temp.sessions_index_scans() returns bigint language sql as $$
  select coalesce(sum(pg_stat_get_xact_numscans(i.indexrelid)), 0)::bigint
  from pg_index i where i.indrelid = 'auth.sessions'::regclass;
$$;
create function pg_temp.scans(p_claims jsonb) returns int[] language plpgsql as $$
declare
  v_uk oid := (select i.indexrelid from pg_index i where i.indrelid = 'auth.users'::regclass and i.indisprimary);
  s0 bigint := pg_stat_get_xact_numscans('auth.sessions'::regclass);
  s1 bigint := pg_temp.sessions_index_scans();
  u0 bigint := pg_stat_get_xact_numscans('auth.users'::regclass);
  u1 bigint := pg_stat_get_xact_numscans(v_uk);
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
  perform public.current_person_id();
  perform set_config('request.jwt.claims', '', true);
  return array[(pg_stat_get_xact_numscans('auth.sessions'::regclass) - s0)::int, (pg_temp.sessions_index_scans() - s1)::int,
               (pg_stat_get_xact_numscans('auth.users'::regclass) - u0)::int, (pg_stat_get_xact_numscans(v_uk) - u1)::int];
end $$;

create temp table ids (k text primary key, v uuid not null) on commit drop;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from ids where k = p_k $$;
create temp table seen (k text primary key, v text not null) on commit drop;

-- =====================================================================================================
-- 0. Shape and grants: unchanged (create or replace keeps them; the migration restates them)
-- =====================================================================================================
select is(
  array(select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type
        from pg_proc p cross join aclexplode(p.proacl) a
        where p.oid = 'public.current_person_id()'::regprocedure order by 1),
  array['authenticated:EXECUTE', 'postgres:EXECUTE', 'service_role:EXECUTE'],
  'current_person_id() ACL is exactly owner, authenticated and service_role (no PUBLIC, no anon)');
select ok((select p.prosecdef and p.provolatile = 's' and l.lanname = 'plpgsql'
                  and p.proconfig = array['search_path=public, pg_temp'] and p.proowner = 'postgres'::regrole
           from pg_proc p join pg_language l on l.oid = p.prolang
           where p.oid = 'public.current_person_id()'::regprocedure),
          'current_person_id(): plpgsql, security definer, stable, owner postgres, search_path = public, pg_temp only');

-- =====================================================================================================
-- 1. The ban check is one primary-key lookup on auth.users
-- =====================================================================================================
-- 2,000 accounts and 2,000 sessions first, so neither table is near-empty when this connection first
-- plans the function's queries (on a few rows a sequential scan is cheaper than any index).
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select g, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pgtap-bulk-' || g || '@ban-check.example',
       '{"provider": "google", "providers": ["google"]}'::jsonb, '{}'::jsonb, now(), now()
from (select gen_random_uuid() as g from generate_series(1, 2000)) b;
insert into auth.sessions (id, user_id, created_at, updated_at)
select gen_random_uuid(), u.id, now(), now() from auth.users u where u.email like 'pgtap-bulk-%@ban-check.example';

insert into ids values ('am_user', pg_temp.new_user()), ('founder_user', pg_temp.new_user()), ('jai_user', pg_temp.new_user());
update public.people set auth_user_id = pg_temp.id('am_user') where id = 'a0000000-0000-4000-8000-000000000008';
update public.people set auth_user_id = pg_temp.id('founder_user') where id = 'a0000000-0000-4000-8000-000000000001';
update public.people set auth_user_id = pg_temp.id('jai_user') where id = 'a0000000-0000-4000-8000-000000000010';
insert into ids values ('s1', pg_temp.new_session(pg_temp.id('am_user'))),
                       ('f1', pg_temp.new_session(pg_temp.id('founder_user')));

select is(pg_temp.scans(pg_temp.token(pg_temp.id('am_user'))), array[0, 0, 0, 1],
  'a token without session_id: one auth.users primary-key scan, no sequential scan, auth.sessions not read');
select is(pg_temp.scans(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), array[0, 1, 0, 1],
  'a token with a session_id: one index scan of auth.sessions (any index, QA N-4) and one primary-key scan of auth.users, no sequential scan');

-- =====================================================================================================
-- 2. No ban: as before
-- =====================================================================================================
insert into seen values ('am', pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1')))),
                        ('founder', pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))));
select is((select banned_until from auth.users where id = pg_temp.id('am_user')), null::timestamptz,
  'the account manager''s account has no ban');
select matches((select v from seen where k = 'am'),
  '^person=a0000000-0000-4000-8000-000000000008 me=a0000000-0000-4000-8000-000000000008 role=account_manager brands=[1-9][0-9]*$',
  'no ban, live session: the account manager, with brands to read');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'))), (select v from seen where k = 'am'),
  'no ban, token without session_id: the same view');
select matches((select v from seen where k = 'founder'),
  '^person=a0000000-0000-4000-8000-000000000001 me=a0000000-0000-4000-8000-000000000001 role=founder brands=[1-9][0-9]*$',
  'no ban, live session: the founder, with brands to read');

-- =====================================================================================================
-- 3. Banned in the future: nothing, and me() is null
-- =====================================================================================================
select pg_temp.ban(pg_temp.id('am_user'), now() + interval '24 hours');  -- ban_duration "24h"
select is((select count(*)::int from auth.sessions where id = pg_temp.id('s1')), 1,
  'banned: the session row is still there (the admin API ban keeps it)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), pg_temp.nothing(),
  'banned for 24 hours, live session: the token reads nothing (no person, no me(), no role, no brands)');
select is(pg_temp.me_as(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), null::jsonb,
  'banned: me() is null');
select is(pg_temp.brands_as(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), 0::bigint,
  'banned: brand count is 0');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'))), pg_temp.nothing(),
  'banned, token without session_id: nothing');
select is(pg_temp.me_as(pg_temp.token(pg_temp.id('am_user'))), null::jsonb,
  'banned, token without session_id: me() is null');
select pg_temp.ban(pg_temp.id('am_user'), now() + interval '1 second');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), pg_temp.nothing(),
  'banned for one more second: nothing');
select pg_temp.ban(pg_temp.id('am_user'), now() + interval '876000 hours');  -- ban_duration "876000h"
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), pg_temp.nothing(),
  'banned for 100 years (876000h): nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))), (select v from seen where k = 'founder'),
  'another user''s ban does not touch the founder');

-- =====================================================================================================
-- 4. Ban expired or lifted: as before
-- =====================================================================================================
select pg_temp.ban(pg_temp.id('am_user'), now() - interval '1 second');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'ban expired a second ago, live session: as before');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'))), (select v from seen where k = 'am'),
  'ban expired, token without session_id: as before');
select pg_temp.ban(pg_temp.id('am_user'), now());
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'banned_until exactly now: as before (Supabase Auth bans only while now < banned_until)');
select pg_temp.ban(pg_temp.id('am_user'), now() + interval '24 hours');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), pg_temp.nothing(), 'banned again: nothing');
select pg_temp.ban(pg_temp.id('am_user'), null);  -- ban_duration "none"
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'ban lifted (ban_duration none): as before');
-- P1-T07 (P1-T06s QA N-1): an account made 30 days ago whose ban ran out an hour ago. The bans above are
-- all relative to now(), equal to the account's created_at and updated_at in this transaction, so they
-- cannot tell "banned_until > now()" from "> created_at" or "> updated_at" (QA mutants M03c, M03f).
update auth.users set created_at = now() - interval '30 days', updated_at = now() - interval '30 days'
where id = pg_temp.id('am_user');
select pg_temp.ban(pg_temp.id('am_user'), now() - interval '1 hour');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'account created 30 days ago, banned until an hour ago: as before (the ban is read against now, not the account''s times)');
select pg_temp.ban(pg_temp.id('am_user'), null);

-- =====================================================================================================
-- 5. Another user's ban; a sub without an auth.users row
-- =====================================================================================================
select pg_temp.ban(pg_temp.id('founder_user'), now() + interval '24 hours');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))), pg_temp.nothing(),
  'the founder banned: the founder''s token reads nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'the founder banned: the account manager is unaffected');
-- Every other test file links people to fictional auth ids with no auth.users row and signs in without
-- a session_id; such a sub is not banned and reads as before.
update public.people set auth_user_id = '00000000-0000-4000-8000-0000000000aa' where id = 'a0000000-0000-4000-8000-000000000008';
select is(pg_temp.view(pg_temp.token('00000000-0000-4000-8000-0000000000aa')),
  (select v from seen where k = 'am'),
  'a sub with no auth.users row and no session_id: as before (not banned)');
update public.people set auth_user_id = pg_temp.id('am_user') where id = 'a0000000-0000-4000-8000-000000000008';

-- =====================================================================================================
-- 6. The exit ban and a re-hire: access needs the ban lifted (P5-T03 lifts it by hand)
-- =====================================================================================================
-- Jai is made exited: the exit trigger (13_auth_hook) deletes his sessions and bans his account for
-- 100 years. When HR re-hires him, the ban stays until it is lifted.
insert into seen values ('jai', pg_temp.view(pg_temp.token(pg_temp.id('jai_user'))));
select matches((select v from seen where k = 'jai'),
  '^person=a0000000-0000-4000-8000-000000000010 me=a0000000-0000-4000-8000-000000000010 role=employee brands=[0-9]+$',
  'before the exit: Jai reads as himself');
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select ok((select banned_until > now() + interval '50 years' from auth.users where id = pg_temp.id('jai_user')),
  'exit: the trigger banned Jai''s account');
update public.people set employment_status = 'active' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.view(pg_temp.token(pg_temp.id('jai_user'))), pg_temp.nothing(),
  're-hired with the exit ban still on the account: nothing, even with a token without session_id');
select pg_temp.ban(pg_temp.id('jai_user'), null);
select is(pg_temp.view(pg_temp.token(pg_temp.id('jai_user'))), (select v from seen where k = 'jai'),
  're-hired and the ban lifted: Jai reads as himself again');

select * from finish();
rollback;
