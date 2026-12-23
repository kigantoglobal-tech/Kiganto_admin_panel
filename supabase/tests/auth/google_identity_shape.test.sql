-- P1-T06g: a Google sign-in, with every row shaped like the rows Supabase Auth writes for one.
-- P1-T06 (auth_hook.test.sql) tests the rules with small payloads. This file feeds the hook, the
-- auth.users insert guard, the linking trigger and the sign-in record with the full Google shape:
--   * hook user_metadata and identity_data hold Supabase Auth's Google claims: iss, sub, name, picture,
--     email, email_verified, phone_verified, provider_id, full_name, avatar_url, and the Workspace
--     domain as custom_claims.hd;
--   * Supabase Auth leaves email_verified out when it is false (omitempty), so "missing" is the
--     unverified case;
--   * the auth.users row of an OAuth account has encrypted_password '' (or null), no email provider.
-- The hd claim is never relied on (BUILD_PLAN P1-T06g): a forged or missing hd changes nothing, and an
-- email_verified nested under custom_claims does not count.
-- What only a live Google sign-in can show is listed in orchestration/reports/P1-T06g-build.md.
-- Fictional rows only (G-13), inside a rolled-back transaction. fixture-corp.test stands in for a real
-- company domain; blocked-corp.test is a domain that is not allowed.
begin;
select plan(24);

-- ---- helpers ----------------------------------------------------------------------------------------
-- Supabase Auth's Google claims for an address (sub is Google's subject). p_extra is merged last.
create function pg_temp.claims(p_email text, p_sub text, p_hd text default null, p_extra jsonb default '{}')
  returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'iss', 'https://accounts.google.com', 'sub', p_sub, 'name', 'Fixture Person',
           'picture', 'https://lh3.googleusercontent.test/a/fixture', 'email', p_email,
           'email_verified', true, 'phone_verified', false, 'provider_id', p_sub,
           'full_name', 'Fixture Person', 'avatar_url', 'https://lh3.googleusercontent.test/a/fixture',
           'custom_claims', case when p_hd is null then null else jsonb_build_object('hd', p_hd) end))
         || p_extra;
$$;
-- The same claims with email_verified left out (how Supabase Auth stores false).
create function pg_temp.unverified(p_claims jsonb) returns jsonb language sql as $$
  select p_claims - 'email_verified';
$$;

-- The Before User Created payload for a Google sign-up.
create function pg_temp.evt(p_email text, p_meta jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'metadata', jsonb_build_object('uuid', gen_random_uuid(), 'time', now(), 'name', 'before-user-created',
                                   'ip_address', '127.0.0.1'),
    'user', jsonb_build_object(
      'id', gen_random_uuid(), 'aud', 'authenticated', 'role', '', 'email', p_email, 'phone', '',
      'app_metadata', '{"provider": "google", "providers": ["google"]}'::jsonb,
      'user_metadata', p_meta, 'identities', '[]'::jsonb, 'is_anonymous', false));
$$;
create function pg_temp.accepted(p jsonb) returns boolean language sql as $$
  select auth_hooks.before_user_created(p) = '{}'::jsonb;
$$;
create function pg_temp.refused(p jsonb) returns boolean language sql as $$
  select auth_hooks.before_user_created(p) = auth_hooks.refusal();
$$;

-- The auth.users row a Google sign-up writes (encrypted_password '' unless given), then its identity.
create function pg_temp.google_user(p_email text, p_claims jsonb, p_password text default '')
  returns uuid language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', lower(p_email),
          p_password, case when p_claims ? 'email_verified' then now() end,
          '{"provider": "google", "providers": ["google"]}'::jsonb, p_claims, now(), now());
  return v;
end $$;
create function pg_temp.google_identity(p_user uuid, p_claims jsonb) returns void language sql as $$
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (p_claims ->> 'sub', p_user, p_claims, 'google', now(), now(), now());
$$;
create function pg_temp.linked(p_person uuid) returns uuid language sql as $$
  select auth_user_id from public.people where id = p_person;
$$;

-- ---- fixtures ---------------------------------------------------------------------------------------
create temporary table u (name text primary key, id uuid);
insert into public.allowed_email_domains (domain) values ('fixture-corp.test');
insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select v.id, v.email, v.name, 'employee', b.id, 'active'
from (values ('c6070000-0000-4000-8000-000000000001'::uuid, 'g.ok@fixture-corp.test', 'Ok Fixture'),
             ('c6070000-0000-4000-8000-000000000002'::uuid, 'g.unverified@fixture-corp.test', 'Unverified Fixture'),
             ('c6070000-0000-4000-8000-000000000003'::uuid, 'g.nested@fixture-corp.test', 'Nested Fixture'),
             ('c6070000-0000-4000-8000-000000000004'::uuid, 'g.blocked@blocked-corp.test', 'Blocked Fixture'),
             ('c6070000-0000-4000-8000-000000000005'::uuid, 'g.nohd@fixture-corp.test', 'No hd Fixture'),
             ('c6070000-0000-4000-8000-000000000006'::uuid, 'g.null@fixture-corp.test', 'Null password Fixture'))
       as v(id, email, name)
cross join public.business_units b where b.code = 'management';

-- =====================================================================================================
-- 1. The hook, with the full Google payload
-- =====================================================================================================
select ok(pg_temp.accepted(pg_temp.evt('g.ok@fixture-corp.test',
            pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test'))),
          'hook: full Google claims, verified, allowed domain, known person: accepted');
select ok(pg_temp.accepted(pg_temp.evt('G.Ok@Fixture-Corp.TEST',
            pg_temp.claims('G.Ok@Fixture-Corp.TEST', 'g-sub-1', 'fixture-corp.test'))),
          'hook: the same address in mixed case: accepted');
select ok(pg_temp.accepted(pg_temp.evt('g.nohd@fixture-corp.test',
            pg_temp.claims('g.nohd@fixture-corp.test', 'g-sub-5'))),
          'hook: no hd claim at all: accepted (hd is not required)');
select ok(pg_temp.refused(pg_temp.evt('g.ok@fixture-corp.test',
            pg_temp.unverified(pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test')))),
          'hook: email_verified left out (Supabase Auth''s false), hd present: refused');
select ok(pg_temp.refused(pg_temp.evt('g.ok@fixture-corp.test',
            pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test', '{"email_verified": false}'))),
          'hook: email_verified false, hd present: refused');
select ok(pg_temp.refused(pg_temp.evt('g.ok@fixture-corp.test',
            pg_temp.unverified(pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', null,
              '{"custom_claims": {"hd": "fixture-corp.test", "email_verified": true}}')))),
          'hook: email_verified only under custom_claims: refused');
select ok(pg_temp.refused(pg_temp.evt('g.blocked@blocked-corp.test',
            pg_temp.claims('g.blocked@blocked-corp.test', 'g-sub-4', 'fixture-corp.test'))),
          'hook: known person on a domain that is not allowed, hd claims an allowed domain: refused');
select ok(pg_temp.refused(pg_temp.evt('g.blocked@blocked-corp.test',
            pg_temp.claims('g.blocked@blocked-corp.test', 'g-sub-4', 'kigantoglobal.com'))),
          'hook: hd claims the company domain, address on another domain: refused');
select ok(pg_temp.refused(pg_temp.evt('fixture.person@example.com',
            pg_temp.claims('fixture.person@example.com', 'g-sub-9'))),
          'hook: a verified personal Google account on another domain: refused');
select ok(pg_temp.refused(pg_temp.evt('nobody.g@fixture-corp.test',
            pg_temp.claims('nobody.g@fixture-corp.test', 'g-sub-8', 'fixture-corp.test'))),
          'hook: verified, allowed domain and hd, but not in people: refused');
select ok(pg_temp.refused(pg_temp.evt('nobody.g@fixture-corp.test',
            pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test'))),
          'hook: an allowlisted address in user_metadata.email does not help an unknown user email');

-- =====================================================================================================
-- 2. The auth.users insert guard, with the row a Google sign-up writes (P1-T06 QA R2-O3)
-- =====================================================================================================
select lives_ok($$ insert into u values ('ok', pg_temp.google_user('g.ok@fixture-corp.test',
                      pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test'))) $$,
                'insert guard: Google sign-up row (encrypted_password empty) on an allowed domain: allowed');
select lives_ok($$ insert into u values ('null', pg_temp.google_user('g.null@fixture-corp.test',
                      pg_temp.claims('g.null@fixture-corp.test', 'g-sub-6', 'fixture-corp.test'), null)) $$,
                'insert guard: Google sign-up row with encrypted_password null: allowed');
select throws_ok($$ select pg_temp.google_user('g.pw@fixture-corp.test',
                      pg_temp.claims('g.pw@fixture-corp.test', 'g-sub-7', 'fixture-corp.test'),
                      'pgtap-placeholder-not-a-hash') $$,
                 '42501', null, 'insert guard: the same row with a password on a real domain: refused');

-- =====================================================================================================
-- 3. Linking from the Google identity row, and the sign-in record
-- =====================================================================================================
select pg_temp.google_identity((select id from u where name = 'ok'),
                               pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test'));
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000001'), (select id from u where name = 'ok'),
          'link: full Google identity, verified, allowed domain: the person is linked to this account');

select pg_temp.google_identity((select id from u where name = 'null'),
                               pg_temp.claims('g.null@fixture-corp.test', 'g-sub-6', 'fixture-corp.test'));
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000006'), (select id from u where name = 'null'),
          'link: account with encrypted_password null: linked');

insert into u values ('unv', pg_temp.google_user('g.unverified@fixture-corp.test',
  pg_temp.unverified(pg_temp.claims('g.unverified@fixture-corp.test', 'g-sub-2', 'fixture-corp.test'))));
select pg_temp.google_identity((select id from u where name = 'unv'),
  pg_temp.unverified(pg_temp.claims('g.unverified@fixture-corp.test', 'g-sub-2', 'fixture-corp.test')));
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000002'), null,
          'link: email_verified left out, hd present: not linked');

insert into u values ('nest', pg_temp.google_user('g.nested@fixture-corp.test',
  pg_temp.unverified(pg_temp.claims('g.nested@fixture-corp.test', 'g-sub-3', null,
    '{"custom_claims": {"hd": "fixture-corp.test", "email_verified": true}}'))));
select pg_temp.google_identity((select id from u where name = 'nest'),
  pg_temp.unverified(pg_temp.claims('g.nested@fixture-corp.test', 'g-sub-3', null,
    '{"custom_claims": {"hd": "fixture-corp.test", "email_verified": true}}')));
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000003'), null,
          'link: email_verified only under custom_claims: not linked');

-- The hook would refuse this sign-up; the trigger must hold on its own (admin API rows skip the hook).
insert into u values ('blk', pg_temp.google_user('g.blocked@blocked-corp.test',
  pg_temp.claims('g.blocked@blocked-corp.test', 'g-sub-4', 'kigantoglobal.com')));
select pg_temp.google_identity((select id from u where name = 'blk'),
  pg_temp.claims('g.blocked@blocked-corp.test', 'g-sub-4', 'kigantoglobal.com'));
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000004'), null,
          'link: hd claims the company domain, address on a domain that is not allowed: not linked');

-- A later sign-in: Supabase Auth rewrites identity_data (and last_sign_in_at) on the same identity.
select lives_ok(
  $$ update auth.identities
        set identity_data = pg_temp.claims('g.ok@fixture-corp.test', 'g-sub-1', 'fixture-corp.test',
                                           '{"name": "Fixture Person Renamed"}'),
            last_sign_in_at = now(), updated_at = now()
      where user_id = (select id from u where name = 'ok') and provider = 'google' $$,
  'later sign-in: identity_data rewrite is not refused');
select is(pg_temp.linked('c6070000-0000-4000-8000-000000000001'), (select id from u where name = 'ok'),
          'later sign-in: the link stays on the same account');

-- The session row of the sign-in writes the audit row through the P1-T05 insert guard.
select lives_ok(
  $$ insert into auth.sessions (id, user_id, created_at, updated_at)
     values (gen_random_uuid(), (select id from u where name = 'ok'), now(), now()) $$,
  'sign-in: the session insert is not refused');
select is((select count(*) from public.audit_log
           where action = 'sign_in' and actor_id = 'c6070000-0000-4000-8000-000000000001'),
          1::bigint, 'sign-in: one sign_in audit row for the linked person');
select isnt((select first_sign_in_at from public.people where id = 'c6070000-0000-4000-8000-000000000001'),
            null, 'sign-in: first_sign_in_at is set');

select * from finish();
rollback;
