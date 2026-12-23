-- P1-T06r: signed-out and revoked sessions end at the database.
-- public.current_person_id() (migration *_13b_session_check.sql) checks the JWT's session_id: when the
-- claims carry one, the caller is a person only while auth.sessions still has that session for the same
-- user and its not_after has not passed. Claims without a session_id behave as before (only the JWT
-- secret can mint them; every other test file signs in that way).
--
-- Fictional rows only (G-13), inside a rolled-back transaction. Auth rows are made by hand, shaped like
-- the ones Supabase Auth writes: auth.users (a Google account), auth.sessions and auth.refresh_tokens
-- (one per sign-in), and the claims of the access token it issues (sub, role, session_id, ...).
-- Sign-out is replayed as Supabase Auth does it: POST /auth/v1/logout deletes the session row (its
-- refresh tokens go with it by foreign key); scope=global deletes every session of the user.
-- Seeded people used (supabase/seed.sql): 01 Asha (founder), 08 Harish (account manager, owns brands).
-- Fixture people of this file only: 5e550000-0000-4000-8000-00000000000{1,2}.
begin;
select plan(41);

-- ---- helpers ----------------------------------------------------------------------------------------
-- An auth user as Supabase Auth makes it for a Google sign-in (no password, so the auth.users guards
-- let it in). Nothing here reads its email.
create function pg_temp.new_user() returns uuid language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'pgtap-' || v || '@session-check.example', now(),
          '{"provider": "google", "providers": ["google"]}'::jsonb, '{}'::jsonb, now(), now());
  return v;
end $$;

-- A sign-in: one session (optionally with not_after) and its refresh token.
create function pg_temp.new_session(p_user uuid, p_not_after timestamptz default null)
  returns uuid language plpgsql as $$
declare
  s uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at, not_after)
  values (s, p_user, now(), now(), p_not_after);
  insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at, updated_at)
  values (replace(gen_random_uuid()::text, '-', ''), p_user::text, false, s, now(), now());
  return s;
end $$;

-- The claims of an access token as Supabase Auth issues it. p_session null: no session_id key at all
-- (a token minted with the JWT secret, as every other test file does).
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

-- What a caller with these claims gets, as the authenticated role through RLS: current_person_id(),
-- me(), my_role() and how many brands it can read.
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
-- me() and the brand count alone, as the authenticated role.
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

-- Scans of auth.sessions made by one current_person_id() call, read from this transaction's statistics:
-- {sequential scans of the table, scans of any of its indexes}. P1-T07 (P1-T06s QA N-4): any index, not
-- only sessions_pkey: with statistics (ANALYZE) the planner may take sessions_user_id_idx, which is still
-- one indexed probe, and the pin must not depend on which.
create function pg_temp.sessions_index_scans() returns bigint language sql as $$
  select coalesce(sum(pg_stat_get_xact_numscans(i.indexrelid)), 0)::bigint
  from pg_index i where i.indrelid = 'auth.sessions'::regclass;
$$;
create function pg_temp.session_scans(p_claims jsonb) returns int[] language plpgsql as $$
declare
  s0 bigint := pg_stat_get_xact_numscans('auth.sessions'::regclass);
  i0 bigint := pg_temp.sessions_index_scans();
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
  perform public.current_person_id();
  perform set_config('request.jwt.claims', '', true);
  return array[(pg_stat_get_xact_numscans('auth.sessions'::regclass) - s0)::int,
               (pg_temp.sessions_index_scans() - i0)::int];
end $$;

-- Ids used across sections.
create temp table ids (k text primary key, v uuid not null) on commit drop;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from ids where k = p_k $$;

-- =====================================================================================================
-- 0. Shape and grants: unchanged from 13_auth_hook (create or replace keeps them; the migration restates)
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
-- 1. The check is a primary-key lookup
-- =====================================================================================================
-- 2,000 sessions of an unlinked account first, so auth.sessions is not a near-empty table when this
-- connection first plans the check (on a few rows a sequential scan is cheaper than any index).
insert into ids values ('bulk', pg_temp.new_user());
insert into auth.sessions (id, user_id, created_at, updated_at)
select gen_random_uuid(), pg_temp.id('bulk'), now(), now() from generate_series(1, 2000);

insert into ids values ('am_user', pg_temp.new_user()), ('founder_user', pg_temp.new_user());
update public.people set auth_user_id = pg_temp.id('am_user') where id = 'a0000000-0000-4000-8000-000000000008';
update public.people set auth_user_id = pg_temp.id('founder_user') where id = 'a0000000-0000-4000-8000-000000000001';
insert into ids values ('s1', pg_temp.new_session(pg_temp.id('am_user'))),
                       ('s2', pg_temp.new_session(pg_temp.id('am_user'))),
                       ('f1', pg_temp.new_session(pg_temp.id('founder_user')));

select is(pg_temp.session_scans(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), array[0, 1],
  'a token with a session_id: one index scan of auth.sessions (any index, QA N-4) and no sequential scan');
select is(pg_temp.session_scans(pg_temp.token(pg_temp.id('am_user'))), array[0, 0],
  'a token without session_id: auth.sessions is not read');

-- =====================================================================================================
-- 2. A token whose session row exists reads as today
-- =====================================================================================================
-- Today's view of the account manager: a token without session_id.
insert into ids values ('am', 'a0000000-0000-4000-8000-000000000008'), ('founder', 'a0000000-0000-4000-8000-000000000001');
create temp table seen (k text primary key, v text not null) on commit drop;
insert into seen values ('am', pg_temp.view(pg_temp.token(pg_temp.id('am_user')))),
                        ('founder', pg_temp.view(pg_temp.token(pg_temp.id('founder_user'))));
select matches((select v from seen where k = 'am'),
  '^person=a0000000-0000-4000-8000-000000000008 me=a0000000-0000-4000-8000-000000000008 role=account_manager brands=[1-9][0-9]*$',
  'baseline (no session_id): the account manager, with brands to read');
select matches((select v from seen where k = 'founder'),
  '^person=a0000000-0000-4000-8000-000000000001 me=a0000000-0000-4000-8000-000000000001 role=founder brands=[1-9][0-9]*$',
  'baseline (no session_id): the founder, with brands to read');

select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), (select v from seen where k = 'am'),
  'live session: the account manager reads exactly as today');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s2'))), (select v from seen where k = 'am'),
  'a second live session (another device) reads exactly as today');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))), (select v from seen where k = 'founder'),
  'live session: the founder reads exactly as today');

-- =====================================================================================================
-- 3. Sign-out: the same token after its session row is deleted reads nothing
-- =====================================================================================================
delete from auth.sessions where id = pg_temp.id('s1');  -- what POST /auth/v1/logout does
select is((select count(*)::int from auth.refresh_tokens where session_id = pg_temp.id('s1')), 0,
  'sign-out: the session''s refresh tokens went with it');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), pg_temp.nothing(),
  'signed out: the old token reads nothing (no person, no me(), no role, no brands)');
select is(pg_temp.me_as(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), null::jsonb,
  'signed out: me() is null');
select is(pg_temp.brands_as(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s1'))), 0::bigint,
  'signed out: brand count is 0');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s2'))), (select v from seen where k = 'am'),
  'sign-out is this device only: the other session''s token still reads as today');
insert into ids values ('s3', pg_temp.new_session(pg_temp.id('am_user')));
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s3'))), (select v from seen where k = 'am'),
  'signing in again: the new session''s token reads as today');

-- Sign-out everywhere (scope=global, the admin API, revoke-sessions): every session of the user goes.
delete from auth.sessions where user_id = pg_temp.id('am_user');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s2'))), pg_temp.nothing(),
  'signed out everywhere: the second device''s token reads nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('s3'))), pg_temp.nothing(),
  'signed out everywhere: the newest token reads nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))), (select v from seen where k = 'founder'),
  'another user signing out everywhere leaves the founder''s session alone');

-- =====================================================================================================
-- 4. not_after
-- =====================================================================================================
insert into ids values ('past', pg_temp.new_session(pg_temp.id('am_user'), now() - interval '1 second')),
                       ('edge', pg_temp.new_session(pg_temp.id('am_user'), now())),
                       ('future', pg_temp.new_session(pg_temp.id('am_user'), now() + interval '1 hour'));
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('past'))), pg_temp.nothing(),
  'not_after in the past: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('edge'))), pg_temp.nothing(),
  'not_after exactly now: nothing (it must be in the future)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('future'))), (select v from seen where k = 'am'),
  'not_after in the future: reads as today');

-- =====================================================================================================
-- 5. A session_id that belongs to another user gives nothing
-- =====================================================================================================
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), pg_temp.id('f1'))), pg_temp.nothing(),
  'the account manager''s sub with the founder''s live session: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('future'))), pg_temp.nothing(),
  'the founder''s sub with the account manager''s live session: nothing (no step up to the founder)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'), gen_random_uuid())), pg_temp.nothing(),
  'a session_id that no session has: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))), (select v from seen where k = 'founder'),
  'control: the founder''s own sub and session still read');

-- =====================================================================================================
-- 6. No session_id behaves as today; a session_id that is not a uuid string is refused
-- =====================================================================================================
delete from auth.sessions where user_id = pg_temp.id('am_user');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user'))), (select v from seen where k = 'am'),
  'no session_id: reads as today, even with no session left (only the JWT secret mints such tokens)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user')) || '{"session_id": "not-a-uuid"}'), pg_temp.nothing(),
  'session_id not a uuid: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user')) || '{"session_id": ""}'), pg_temp.nothing(),
  'session_id empty: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user')) || '{"session_id": null}'), pg_temp.nothing(),
  'session_id JSON null: nothing (the key is there, so it must name a live session)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('am_user')) || jsonb_build_object('session_id', jsonb_build_array(pg_temp.id('f1')))),
  pg_temp.nothing(), 'session_id not a string: nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1')) - 'sub'), pg_temp.nothing(),
  'a live session_id without sub: nothing (as today: no sub, no person)');
select is(pg_temp.view('{}'::jsonb), pg_temp.nothing(), 'signed out (no claims): nothing, as today');
select is(pg_temp.view(pg_temp.token(pg_temp.id('founder_user'), pg_temp.id('f1'))),
  (select v from seen where k = 'founder'), 'control: the founder''s live session still reads after the refusals');

-- =====================================================================================================
-- 7. revoke_exited_sessions() ends access at once, and an ended session stays ended
-- =====================================================================================================
-- X: notice, exit_on yesterday in IST (access ended at midnight; nothing was written, so the session is
-- still there until the sweep). Y: exited without the exit trigger having seen it (made exited).
-- Both are linked to their own accounts and signed in.
insert into ids values ('x_user', pg_temp.new_user()), ('y_user', pg_temp.new_user()),
                       ('x', '5e550000-0000-4000-8000-000000000001'), ('y', '5e550000-0000-4000-8000-000000000002');
insert into public.people (id, work_email, full_name, role, unit_id, employment_status, exit_on, auth_user_id)
select pg_temp.id('x'), 'x.sessioncheck@kigantoglobal.test', 'Session Check X', 'employee', u.id, 'notice',
       work.local_date(now()) - 1, pg_temp.id('x_user')
from public.business_units u where u.code = 'management';
insert into public.people (id, work_email, full_name, role, unit_id, employment_status, exit_on, auth_user_id)
select pg_temp.id('y'), 'y.sessioncheck@kigantoglobal.test', 'Session Check Y', 'employee', u.id, 'exited',
       work.local_date(now()) - 1, pg_temp.id('y_user')
from public.business_units u where u.code = 'management';
insert into ids values ('x1', pg_temp.new_session(pg_temp.id('x_user'))), ('y1', pg_temp.new_session(pg_temp.id('y_user')));

select is(pg_temp.view(pg_temp.token(pg_temp.id('x_user'), pg_temp.id('x1'))), pg_temp.nothing(),
  'exit_on passed, session still there: the token reads nothing (the access rule)');
select is(pg_temp.view(pg_temp.token(pg_temp.id('y_user'), pg_temp.id('y1'))), pg_temp.nothing(),
  'exited, session still there: the token reads nothing (the access rule)');
select results_eq(
  $$ select person_id, sessions_ended from public.revoke_exited_sessions()
     where person_id in ('5e550000-0000-4000-8000-000000000001', '5e550000-0000-4000-8000-000000000002') order by 1 $$,
  $$ values ('5e550000-0000-4000-8000-000000000001'::uuid, 1), ('5e550000-0000-4000-8000-000000000002'::uuid, 1) $$,
  'the sweep ends the one session of each');
select is((select count(*)::int from auth.sessions where user_id in (pg_temp.id('x_user'), pg_temp.id('y_user'))), 0,
  'the sweep deleted both session rows');

-- Access comes back (HR moves exit_on forward; a re-hire): the swept tokens must stay dead.
update public.people set exit_on = work.local_date(now()) + 30 where id = pg_temp.id('x');
update public.people set employment_status = 'active', exit_on = null where id = pg_temp.id('y');
select is(pg_temp.view(pg_temp.token(pg_temp.id('x_user'), pg_temp.id('x1'))), pg_temp.nothing(),
  'exit_on moved forward: the token whose session the sweep ended still reads nothing');
select is(pg_temp.view(pg_temp.token(pg_temp.id('y_user'), pg_temp.id('y1'))), pg_temp.nothing(),
  're-hired: the token whose session the sweep ended still reads nothing');
insert into ids values ('x2', pg_temp.new_session(pg_temp.id('x_user')));
select matches(pg_temp.view(pg_temp.token(pg_temp.id('x_user'), pg_temp.id('x2'))),
  '^person=5e550000-0000-4000-8000-000000000001 me=5e550000-0000-4000-8000-000000000001 role=employee brands=[0-9]+$',
  'exit_on moved forward: a new sign-in reads again');

-- The exit trigger (13_auth_hook) also deletes the session rows; the old token of a person who is made
-- exited and then re-hired stays dead the same way.
insert into ids values ('x3', pg_temp.new_session(pg_temp.id('x_user')));
update public.people set employment_status = 'exited' where id = pg_temp.id('x');
update public.people set employment_status = 'active' where id = pg_temp.id('x');
select is(pg_temp.view(pg_temp.token(pg_temp.id('x_user'), pg_temp.id('x3'))), pg_temp.nothing(),
  'exit then re-hire: the token from before the exit reads nothing');

select * from finish();
rollback;
