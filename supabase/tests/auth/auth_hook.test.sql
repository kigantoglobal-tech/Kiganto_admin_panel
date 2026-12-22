-- P1-T06: the Before User Created hook, linking people.auth_user_id from a verified Google identity,
-- the sign-in record, ending an exited person's sessions, and public.me().
-- Fictional rows only (G-13), inside a rolled-back transaction. Auth rows (auth.users, auth.identities,
-- auth.sessions, auth.refresh_tokens) are made by hand here, shaped like the rows Supabase Auth writes
-- for a Google sign-in (identity_data with iss, sub, email, email_verified, phone_verified).
-- Seeded people used (supabase/seed.sql): 01 Asha (founder), 02 Bharat (business head),
-- 04 Dev (operations head, unit grants), 09 Isha (team lead), 10 Jai (employee), 11 Kavya (hr),
-- 12 Lokesh (talent), 13 Meera (finance), 14 Nikhil (portal admin, no department).
begin;
select plan(111);

-- ---- helpers ----------------------------------------------------------------------------------------
-- A hook payload as Supabase Auth sends it (metadata + user; identities empty before creation).
create function pg_temp.evt(p_email text, p_provider text default 'google',
                            p_meta jsonb default '{"email_verified": true}', p_anon boolean default false)
  returns jsonb language sql as $$
  select jsonb_build_object(
    'metadata', jsonb_build_object('uuid', gen_random_uuid(), 'time', now(), 'name', 'before-user-created',
                                   'ip_address', '127.0.0.1'),
    'user', jsonb_build_object(
      'id', gen_random_uuid(), 'aud', 'authenticated', 'role', '', 'email', p_email, 'phone', '',
      'app_metadata', case when p_provider is null then '{}'::jsonb
                           else jsonb_build_object('provider', p_provider, 'providers', jsonb_build_array(p_provider)) end,
      'user_metadata', p_meta, 'identities', '[]'::jsonb, 'is_anonymous', p_anon));
$$;
create function pg_temp.hook(p jsonb) returns jsonb language sql as $$
  select auth_hooks.before_user_created(p);
$$;
create function pg_temp.accepted(p jsonb) returns boolean language sql as $$
  select auth_hooks.before_user_created(p) = '{}'::jsonb;
$$;
create function pg_temp.refused(p jsonb) returns boolean language sql as $$
  select auth_hooks.before_user_created(p) = auth_hooks.refusal();
$$;

-- An auth user, as Supabase Auth makes it. Its own email gets a unique "pgtap-<id>." prefix, so the
-- test also runs on a database where e2e has already made accounts for the seeded addresses
-- (auth.users.email is unique). Nothing here reads auth.users.email: linking reads the identity.
create function pg_temp.new_user(p_email text, p_provider text) returns uuid language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'pgtap-' || v || '.' || lower(p_email), now(),
          jsonb_build_object('provider', p_provider, 'providers', jsonb_build_array(p_provider)), '{}'::jsonb,
          now(), now());
  return v;
end $$;

-- A Google identity for that user (provider_id is Google's subject).
create function pg_temp.google_identity(p_user uuid, p_email text, p_verified boolean default true)
  returns void language plpgsql as $$
declare
  v_sub text := (floor(random() * 1e20))::numeric::text;
begin
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_sub, p_user,
          jsonb_build_object('iss', 'https://accounts.google.com', 'sub', v_sub, 'email', p_email,
                             'email_verified', p_verified, 'phone_verified', false, 'name', 'Fixture Person'),
          'google', now(), now(), now());
end $$;

-- An email-and-password identity (the test sign-in kind).
create function pg_temp.email_identity(p_user uuid, p_email text) returns void language sql as $$
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (p_user::text, p_user,
          jsonb_build_object('sub', p_user::text, 'email', p_email, 'email_verified', true, 'phone_verified', false),
          'email', now(), now(), now());
$$;

-- A sign-in: one session and its refresh token.
create function pg_temp.new_session(p_user uuid) returns uuid language plpgsql as $$
declare
  s uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s, p_user, now(), now());
  insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at, updated_at)
  values (replace(gen_random_uuid()::text, '-', ''), p_user::text, false, s, now(), now());
  return s;
end $$;

create function pg_temp.sign_in(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.linked(p_person uuid) returns uuid language sql as $$
  select auth_user_id from public.people where id = p_person;
$$;
create function pg_temp.sessions(p_user uuid) returns bigint language sql as $$
  select count(*) from auth.sessions where user_id = p_user;
$$;
create function pg_temp.tokens(p_user uuid) returns bigint language sql as $$
  select count(*) from auth.refresh_tokens where user_id = p_user::text;
$$;
create function pg_temp.banned(p_user uuid) returns boolean language sql as $$
  select coalesce(banned_until > now() + interval '50 years', false) from auth.users where id = p_user;
$$;

-- A fictional allowed domain that is not the test domain, with one person on it, so the provider rule
-- can be tested apart from the domain and allowlist rules.
insert into public.allowed_email_domains (domain) values ('fixture-corp.test');
insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select 'a0000000-0000-4000-8000-0000000000f1', 'pat.fixture@fixture-corp.test', 'Pat Fixture', 'employee', u.id, 'active'
from public.business_units u where u.code = 'management';
-- A person on a domain that is not allowed.
insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select 'a0000000-0000-4000-8000-0000000000f2', 'sam.fixture@blocked-corp.test', 'Sam Fixture', 'employee', u.id, 'active'
from public.business_units u where u.code = 'management';

-- =====================================================================================================
-- 1. Shape and grants (P0-T03 L-1)
-- =====================================================================================================
select has_schema('auth_hooks', 'schema auth_hooks exists');
select ok((select p.prosecdef from pg_proc p where p.oid = 'auth_hooks.before_user_created(jsonb)'::regprocedure),
          'the hook is security definer');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where (p.pronamespace = 'auth_hooks'::regnamespace
            or p.oid in ('public.me()'::regprocedure, 'public.revoke_exited_sessions()'::regprocedure))
       and not coalesce('search_path=pg_catalog, pg_temp' = any (p.proconfig), false) $$,
  'every P1-T06 function sets search_path = pg_catalog, pg_temp (pg_temp last)');
select ok(has_function_privilege('supabase_auth_admin', 'auth_hooks.before_user_created(jsonb)', 'execute'),
          'supabase_auth_admin may execute the hook');
select ok(has_schema_privilege('supabase_auth_admin', 'auth_hooks', 'usage'), 'supabase_auth_admin may use auth_hooks');
select ok(not has_function_privilege('anon', 'auth_hooks.before_user_created(jsonb)', 'execute'), 'anon may not execute the hook');
select ok(not has_function_privilege('authenticated', 'auth_hooks.before_user_created(jsonb)', 'execute'),
          'authenticated may not execute the hook');
select ok(not has_function_privilege('service_role', 'auth_hooks.before_user_created(jsonb)', 'execute'),
          'service_role may not execute the hook');
select is_empty(
  $$ select p.proname::text from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.pronamespace = 'auth_hooks'::regnamespace and a.grantee = 0 and a.privilege_type = 'EXECUTE' $$,
  'no auth_hooks function is executable by PUBLIC');
select ok(not has_schema_privilege('anon', 'auth_hooks', 'usage'), 'anon may not use auth_hooks');
select ok(not has_schema_privilege('authenticated', 'auth_hooks', 'usage'), 'authenticated may not use auth_hooks');
select ok(has_function_privilege('authenticated', 'public.me()', 'execute'), 'authenticated may call me()');
select ok(not has_function_privilege('anon', 'public.me()', 'execute'), 'anon may not call me()');
select ok(has_function_privilege('service_role', 'public.revoke_exited_sessions()', 'execute'),
          'service_role may call revoke_exited_sessions()');
select ok(not has_function_privilege('authenticated', 'public.revoke_exited_sessions()', 'execute'),
          'authenticated may not call revoke_exited_sessions()');
select ok(not has_function_privilege('anon', 'public.revoke_exited_sessions()', 'execute'),
          'anon may not call revoke_exited_sessions()');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'auth.identities'::regclass and t.tgname = 'kiganto_link_person'),
          1, 'auth.identities has the linking trigger');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'auth.sessions'::regclass and t.tgname = 'kiganto_record_sign_in'),
          1, 'auth.sessions has the sign-in trigger');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.people'::regclass and t.tgname = 'kiganto_end_sessions_on_exit'),
          1, 'people has the exit trigger');

-- =====================================================================================================
-- 2. The hook: who may get an account
-- =====================================================================================================
select is(pg_temp.hook(pg_temp.evt('asha.test@kigantoglobal.test')), '{}'::jsonb,
          'Google, allowed domain, known person: accepted with {}');
select is(pg_temp.hook(pg_temp.evt('someone@example.com')),
          jsonb_build_object('error', jsonb_build_object('http_code', 403,
            'message', 'This account is not allowed to sign in to Kiganto OS. Use your company Google account, or ask HR to check your access.')),
          'wrong domain: the fixed 403 refusal (text pinned; web callback.ts holds the same text)');
select ok(pg_temp.accepted(pg_temp.evt('Asha.Test@KigantoGlobal.TEST')), 'mixed-case address: accepted (lower case on both sides)');
select ok(pg_temp.accepted(pg_temp.evt('pat.fixture@fixture-corp.test')), 'Google, second allowed domain: accepted');

-- domain edge cases (P0-T03 L-1 and L-7)
select ok(pg_temp.refused(pg_temp.evt('asha.test@sub.kigantoglobal.test')), 'subdomain: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test.example.com')), 'allowed domain with a suffix added: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@evilkigantoglobal.test')), 'lookalike prefix: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test.')), 'trailing dot: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test+e2e@kigantoglobal.test')), 'plus addressing: refused (not the allowlisted address)');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test@example.com')), 'two @ signs: refused');
select ok(pg_temp.refused(pg_temp.evt('"asha.test@kigantoglobal.test"@example.com')), 'quoted local part hiding an allowed address: refused');
select ok(pg_temp.refused(pg_temp.evt(' asha.test@kigantoglobal.test')), 'leading space: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.tеst')), 'Cyrillic lookalike letter in the domain: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@')), 'no domain: refused');
select ok(pg_temp.refused(pg_temp.evt('@kigantoglobal.test')), 'no local part: refused');
select ok(pg_temp.refused(pg_temp.evt('sam.fixture@blocked-corp.test')), 'known person on a domain that is not allowed: refused');

-- the allowlist
select ok(pg_temp.refused(pg_temp.evt('nobody.test@kigantoglobal.test')), 'unknown person on an allowed domain: refused');
select ok(pg_temp.refused(pg_temp.evt('no.such.person@kigantoglobal.com')), 'unknown person on the company domain: refused');
select is(pg_temp.hook(pg_temp.evt('someone@example.com')), pg_temp.hook(pg_temp.evt('nobody.test@kigantoglobal.test')),
          'a domain refusal and an allowlist refusal look the same');

-- L3: an allowed domain stored in mixed case still matches
update public.allowed_email_domains set domain = 'KigantoGlobal.TEST' where domain = 'kigantoglobal.test';
select ok(pg_temp.accepted(pg_temp.evt('asha.test@kigantoglobal.test')), 'allowed domain stored in mixed case: accepted');
update public.allowed_email_domains set domain = 'kigantoglobal.test' where domain = 'KigantoGlobal.TEST';

-- Google must have verified the address
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', 'google', '{"email_verified": false}')),
          'Google, address not verified: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', 'google', '{}')),
          'Google, no email_verified claim: refused');
select ok(pg_temp.accepted(pg_temp.evt('asha.test@kigantoglobal.test', 'google', '{"email_verified": "true"}')),
          'Google, email_verified as the string true: accepted');

-- other providers
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', 'github')), 'GitHub: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', 'sso:fixture')), 'SSO: refused');
select ok(pg_temp.refused(pg_temp.evt('', 'phone')), 'phone sign-up (no email): refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', null)), 'no provider: refused');
select ok(pg_temp.refused(pg_temp.evt('asha.test@kigantoglobal.test', 'google', '{"email_verified": true}', true)),
          'anonymous: refused');

-- the test sign-in exception (email provider)
select ok(auth_hooks.test_sign_in_enabled(), 'test sign-in on: app.environment not set and the fictional domain seeded');
select ok(pg_temp.accepted(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')),
          'email provider, fictional test domain, known person: accepted');
select ok(pg_temp.refused(pg_temp.evt('pat.fixture@fixture-corp.test', 'email', '{}')),
          'email provider, another allowed domain: refused (test domain only)');
select ok(pg_temp.refused(pg_temp.evt('nobody.test@kigantoglobal.test', 'email', '{}')),
          'email provider, unknown person on the test domain: refused');
select ok(pg_temp.refused(pg_temp.evt('jai.test+x@kigantoglobal.test', 'email', '{}')),
          'email provider, plus addressing: refused');
select set_config('app.environment', 'staging', true);
select ok(pg_temp.accepted(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')), 'app.environment = staging: accepted');
select set_config('app.environment', 'local', true);
select ok(pg_temp.accepted(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')), 'app.environment = local: accepted');
select set_config('app.environment', 'production', true);
select ok(not auth_hooks.test_sign_in_enabled(), 'app.environment = production: test sign-in off');
select ok(pg_temp.refused(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')), 'app.environment = production: refused');
select ok(pg_temp.accepted(pg_temp.evt('asha.test@kigantoglobal.test')), 'app.environment = production: Google still accepted');
select set_config('app.environment', 'prod', true);
select ok(pg_temp.refused(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')), 'unknown app.environment value: refused');
select set_config('app.environment', '', true);
update public.allowed_email_domains set domain = 'kigantoglobal.invalid' where domain = 'kigantoglobal.test';
select ok(not auth_hooks.test_sign_in_enabled(), 'fictional domain not seeded (production data): test sign-in off');
select ok(pg_temp.refused(pg_temp.evt('jai.test@kigantoglobal.test', 'email', '{}')), 'fictional domain not seeded: refused');
update public.allowed_email_domains set domain = 'kigantoglobal.test' where domain = 'kigantoglobal.invalid';

-- exited people
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000013';
select ok(pg_temp.refused(pg_temp.evt('meera.test@kigantoglobal.test')), 'exited person, Google: refused');
select ok(pg_temp.refused(pg_temp.evt('meera.test@kigantoglobal.test', 'email', '{}')), 'exited person, email provider: refused');

-- fail closed
select ok(pg_temp.refused('{}'::jsonb), 'empty payload: refused');
select ok(pg_temp.refused(null::jsonb), 'null payload: refused');
select ok(pg_temp.refused('{"user": "asha.test@kigantoglobal.test"}'::jsonb), 'user that is not an object: refused');
select ok(pg_temp.refused(jsonb_set(pg_temp.evt('asha.test@kigantoglobal.test'), '{user,is_anonymous}', '"maybe"')),
          'malformed is_anonymous (an error inside the hook): refused');

-- =====================================================================================================
-- 3. Linking at first Google sign-in
-- =====================================================================================================
-- Jai (employee): Google identity, verified, address in mixed case.
create temp table u (name text primary key, id uuid) on commit drop;
insert into u values ('jai', pg_temp.new_user('jai.test@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'jai'), 'Jai.Test@KigantoGlobal.TEST');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000010'), (select id from u where name = 'jai'),
          'verified Google identity: people.auth_user_id linked');

-- Later sign-in: Supabase Auth rewrites identity_data. Still linked to the same user, no error.
update auth.identities set identity_data = identity_data || '{"name": "Jai T."}'::jsonb
where user_id = (select id from u where name = 'jai');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000010'), (select id from u where name = 'jai'),
          'a later sign-in keeps the same link');

-- Kavya (hr): an email-and-password identity (the test sign-in kind) is never linked.
insert into u values ('kavya', pg_temp.new_user('kavya.test@kigantoglobal.test', 'email'));
select pg_temp.email_identity((select id from u where name = 'kavya'), 'kavya.test@kigantoglobal.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000011'), null, 'email-and-password identity: never linked');

-- Lokesh (talent): Google identity with an address Google did not verify.
insert into u values ('lokesh', pg_temp.new_user('lokesh.test@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'lokesh'), 'lokesh.test@kigantoglobal.test', false);
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000012'), null, 'unverified Google address: not linked');

-- Meera (finance, exited above): not linked.
insert into u values ('meera', pg_temp.new_user('meera.test@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'meera'), 'meera.test@kigantoglobal.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000013'), null, 'exited person: not linked');

-- Sam: a person on a domain that is not allowed.
insert into u values ('sam', pg_temp.new_user('sam.fixture@blocked-corp.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'sam'), 'sam.fixture@blocked-corp.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-0000000000f2'), null, 'domain not allowed: not linked');

-- Asha (founder): linked; then a second auth user with a Google identity for the same address does
-- not take the person over.
insert into u values ('asha', pg_temp.new_user('asha.test@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'asha'), 'asha.test@kigantoglobal.test');
insert into u values ('asha2', pg_temp.new_user('asha.other@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'asha2'), 'asha.test@kigantoglobal.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000001'), (select id from u where name = 'asha'),
          'a person linked to a live auth user is never re-linked to another');

-- Bharat (business head): a dangling link (auth user deleted, no foreign key) is repaired.
update public.people set auth_user_id = gen_random_uuid() where id = 'a0000000-0000-4000-8000-000000000002';
insert into u values ('bharat', pg_temp.new_user('bharat.test@kigantoglobal.test', 'google'));
select pg_temp.google_identity((select id from u where name = 'bharat'), 'bharat.test@kigantoglobal.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000002'), (select id from u where name = 'bharat'),
          'a link to an auth user that no longer exists is replaced');

-- An auth user already linked to one person is not linked to a second one.
select pg_temp.google_identity((select id from u where name = 'jai'), 'isha.test@kigantoglobal.test');
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000009'), null, 'one auth user links to one person only');

-- =====================================================================================================
-- 4. The sign-in record
-- =====================================================================================================
select is(pg_temp.linked('a0000000-0000-4000-8000-000000000010') is not null, true, 'Jai is linked before signing in');
select is((select first_sign_in_at from public.people where id = 'a0000000-0000-4000-8000-000000000010'), null,
          'no first sign-in time before the first session');
select pg_temp.new_session((select id from u where name = 'jai'));
select is((select count(*)::int from public.audit_log
           where action = 'sign_in' and record_id = 'a0000000-0000-4000-8000-000000000010'
             and actor_id = 'a0000000-0000-4000-8000-000000000010' and actor_role = 'employee'),
          1, 'a session writes one audit_log sign_in row for the person');
select isnt((select first_sign_in_at from public.people where id = 'a0000000-0000-4000-8000-000000000010'), null,
            'the first session sets first_sign_in_at');
create temp table first_seen on commit drop as
  select first_sign_in_at as at from public.people where id = 'a0000000-0000-4000-8000-000000000010';
select pg_temp.new_session((select id from u where name = 'jai'));
select is((select first_sign_in_at from public.people where id = 'a0000000-0000-4000-8000-000000000010'),
          (select at from first_seen), 'a second session keeps the first sign-in time');
select is((select count(*)::int from public.audit_log where action = 'sign_in'
           and record_id = 'a0000000-0000-4000-8000-000000000010'), 2, 'each session writes a sign_in row');
create temp table sign_ins_before on commit drop as
  select count(*) as n from public.audit_log where action = 'sign_in';
select pg_temp.new_session((select id from u where name = 'kavya'));
select is((select count(*) from public.audit_log where action = 'sign_in'), (select n from sign_ins_before),
          'a session of an unlinked (test) account writes nothing');

-- =====================================================================================================
-- 5. public.me()
-- =====================================================================================================
select set_config('request.jwt.claims', '', true);
select is(public.me(), null, 'signed out: me() is null');
select pg_temp.sign_in((select id from u where name = 'kavya'));
select is(public.me(), null, 'signed in but not linked (test account): me() is null');

-- Dev (operations head, unit grants in the seed), simulated sign-in as in the P1-T02 tests.
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000004';
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000004');
select is(public.me() -> 'person' ->> 'id', 'a0000000-0000-4000-8000-000000000004', 'me(): own person id');
select is(public.me() ->> 'role', 'operations_head', 'me(): role from people.role');
select is(public.me() -> 'unit' ->> 'code', 'management', 'me(): unit');
select is(public.me() -> 'department' ->> 'code', 'management', 'me(): department');
select is(jsonb_array_length(public.me() -> 'grants'),
          (select count(*)::int from public.access_grants
           where person_id = 'a0000000-0000-4000-8000-000000000004' and (expires_at is null or expires_at > now())),
          'me(): every active grant');
select ok(jsonb_array_length(public.me() -> 'grants') > 0, 'me(): the seeded grants are there');
insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at)
select 'a0000000-0000-4000-8000-000000000004', 'brand', b.id, 'expired fixture grant', now() - interval '1 day'
from public.brands b order by b.id limit 1;
select is(jsonb_array_length(public.me() -> 'grants'),
          (select count(*)::int from public.access_grants
           where person_id = 'a0000000-0000-4000-8000-000000000004' and (expires_at is null or expires_at > now())),
          'me(): an expired grant is left out');
select ok(not (public.me() -> 'person' ? 'personal_email') and not (public.me() -> 'person' ? 'work_phone'),
          'me(): no private fields');

-- Nikhil (portal admin) has no department.
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000014';
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000014');
select is(public.me() -> 'department', 'null'::jsonb, 'me(): department is null when the person has none');

-- As the authenticated role, through the grant
set local role authenticated;
select is(public.me() -> 'person' ->> 'id', 'a0000000-0000-4000-8000-000000000014', 'me() works for the authenticated role');
reset role;

-- =====================================================================================================
-- 6. Exit: access ends at once
-- =====================================================================================================
select pg_temp.sign_in((select id from u where name = 'jai'));
select is(public.current_person_id(), 'a0000000-0000-4000-8000-000000000010'::uuid, 'before exit: Jai resolves to his person');
select is(pg_temp.sessions((select id from u where name = 'jai')), 2::bigint, 'before exit: two sessions');
select is(pg_temp.tokens((select id from u where name = 'jai')), 2::bigint, 'before exit: two refresh tokens');

update public.people set employment_status = 'exited', exit_on = current_date
where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.sessions((select id from u where name = 'jai')), 0::bigint, 'exit: sessions deleted in the same transaction');
select is(pg_temp.tokens((select id from u where name = 'jai')), 0::bigint, 'exit: refresh tokens deleted');
select ok(pg_temp.banned((select id from u where name = 'jai')), 'exit: auth user banned (refresh and /user refused)');
select is(public.current_person_id(), null, 'exit: current_person_id is null at once');
select is(public.me(), null, 'exit: me() is null at once');
select is((select count(*)::int from public.revoke_exited_sessions()), 0, 'sweep after the trigger: nothing left to do');

-- A status change that is not an exit leaves sessions alone.
select pg_temp.new_session((select id from u where name = 'bharat'));
update public.people set employment_status = 'notice' where id = 'a0000000-0000-4000-8000-000000000002';
select is(pg_temp.sessions((select id from u where name = 'bharat')), 1::bigint, 'notice is not an exit: session kept');
select ok(not pg_temp.banned((select id from u where name = 'bharat')), 'notice is not an exit: not banned');

-- The sweep (revoke-sessions edge function) catches an exit the trigger did not see.
select pg_temp.new_session((select id from u where name = 'asha'));
alter table public.people disable trigger kiganto_end_sessions_on_exit;
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000001';
alter table public.people enable trigger kiganto_end_sessions_on_exit;
select is(pg_temp.sessions((select id from u where name = 'asha')), 1::bigint, 'trigger off: session still there');
select results_eq(
  $$ select person_id, sessions_ended from public.revoke_exited_sessions() $$,
  $$ values ('a0000000-0000-4000-8000-000000000001'::uuid, 1) $$,
  'sweep: ends the one exited person with a session');
select is(pg_temp.sessions((select id from u where name = 'asha')), 0::bigint, 'sweep: session deleted');
select ok(pg_temp.banned((select id from u where name = 'asha')), 'sweep: auth user banned');
select is((select count(*)::int from public.revoke_exited_sessions()), 0, 'sweep twice: idempotent');

-- An exited person who is not linked has nothing to end; the sweep does not touch unlinked accounts.
select ok(not pg_temp.banned((select id from u where name = 'kavya')), 'unlinked test account: untouched by the sweep');

select * from finish();
rollback;
