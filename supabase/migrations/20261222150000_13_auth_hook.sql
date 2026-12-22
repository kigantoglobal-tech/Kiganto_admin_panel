-- P1-T06 sign-in rules in the database (docs/02 F1, docs/04 §4, docs/07 §7).
--
-- What this migration adds
--   Schema auth_hooks (not exposed through the Data API; only supabase_auth_admin may use it):
--     auth_hooks.before_user_created(event)  The Supabase Auth "Before User Created" hook
--                                            (supabase/config.jsonc auth.hook.before_user_created).
--                                            Decides, before an account exists, whether it may be made.
--     auth_hooks.refusal()                   The one refusal the hook returns, whatever the reason.
--     auth_hooks.test_domain()               'kigantoglobal.test', the fictional domain of the seed.
--     auth_hooks.test_sign_in_enabled()      True only outside production where the fictional domain is
--                                            seeded (local and staging).
--     auth_hooks.link_person_from_identity() Trigger on auth.identities: links people.auth_user_id from
--                                            a verified Google identity, and from nothing else.
--     auth_hooks.record_sign_in()            Trigger on auth.sessions: audit_log 'sign_in' row and
--                                            people.first_sign_in_at (docs/02 F1 records).
--     auth_hooks.end_sessions(user)          Bans the auth user and deletes its sessions and refresh
--                                            tokens.
--     auth_hooks.end_sessions_on_exit()      Trigger on people: employment_status -> exited ends the
--                                            person's sessions in the same transaction.
--   Schema public (callable through the Data API, grants below):
--     public.me()                            The caller's own person, role, unit, department and active
--                                            grants, as jsonb; null when signed out, unlinked or exited.
--     public.revoke_exited_sessions()        The sweep behind the revoke-sessions edge function: ends the
--                                            sessions of every exited, linked person not yet ended.
--                                            service_role only.
--
-- The rules (BUILD_PLAN P1-T06, P0-T03 security M-3 L-1 L-7, P1-T01 security L2 L3)
--   * New accounts: Google only, for an address whose domain is exactly an allowed_email_domains row
--     (compared in lower case on both sides) and that belongs to a people row that is not exited.
--     The only exception is the test sign-in: the email provider, only for the fictional domain
--     kigantoglobal.test, only where auth_hooks.test_sign_in_enabled() is true (never production).
--   * Every refusal is the same 403 with the same message, so the hook never tells a caller whether
--     the domain or the person was the reason. Any error inside the hook is a refusal (fail closed).
--   * people.auth_user_id is linked only from a Google identity whose email_verified is true. An
--     email-and-password (test) account is never linked. Authorisation never reads the JWT email.
--   * An exited person loses access at once: current_person_id() is null (P1-T02), and the exit
--     itself bans the auth user and deletes its sessions and refresh tokens (trigger below). The
--     same work runs as an idempotent sweep: public.revoke_exited_sessions(), which P1-T12's cron calls
--     in SQL, and the revoke-sessions edge function for a person with the right role on demand.
--
-- Every function here has search_path = pg_catalog, pg_temp: built-ins first, pg_temp listed last so a
-- temporary type or table can never shadow a real one (the P1-T02/P1-T05 QA D-1 rule; unlisted,
-- pg_temp would be searched first), and no public. Every other name is schema-qualified. All but the
-- two constants are security definer, owned by the migration role. The ones on auth tables run inside
-- Supabase Auth's own transaction: an error there fails the sign-in (fail closed).

create schema if not exists auth_hooks;
comment on schema auth_hooks is
  'P1-T06 sign-in rules: the Before User Created hook and triggers on auth tables. Not exposed through the Data API.';
revoke all on schema auth_hooks from public;
grant usage on schema auth_hooks to supabase_auth_admin;
-- Functions added to this schema later are not executable by everyone by default.
alter default privileges in schema auth_hooks revoke execute on functions from public;

-- =====================================================================================================
-- 1. Constants and the test sign-in switch
-- =====================================================================================================

-- The one refusal. web/src/lib/supabase/routes.ts holds the same message text (AUTH_HOOK_REFUSAL) so
-- /auth/callback can map it to /login?error=not_allowed; web/src/lib/supabase/callback.test.ts reads
-- this file to keep the two equal, and supabase/tests/auth/auth_hook.test.sql pins it here.
create or replace function auth_hooks.refusal() returns jsonb
  language sql immutable set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This account is not allowed to sign in to Kiganto OS. Use your company Google account, or ask HR to check your access.'));
$$;

-- The fictional sign-in domain of supabase/seed.sql (RFC 6761 reserved TLD: nobody can own a mailbox
-- there). The web test sign-in (web/src/app/(auth)/login/test/gate.ts) uses the same literal.
create or replace function auth_hooks.test_domain() returns text
  language sql immutable set search_path = pg_catalog, pg_temp as $$
  select 'kigantoglobal.test'::text;
$$;

-- True only where the test sign-in may exist: the database is not production, and the fictional
-- domain is an allowed sign-in domain (seed.sql adds it on local and staging; production loads only
-- seed/reference.sql, which never has it).
--   app.environment is a database setting (alter database postgres set app.environment = '...').
--   'production' always means false. 'local' and 'staging' allow it. Not set counts as local (LOG.md
--   P1-T06 decision 3), so the local stack works without setup; any other value is false.
--   P1-T23 sets 'staging' and P5-T06 sets 'production' (criteria of those tasks); production also
--   never has the fictional domain.
create or replace function auth_hooks.test_sign_in_enabled() returns boolean
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(nullif(current_setting('app.environment', true), ''), 'not set') in ('local', 'staging', 'not set')
     and exists (select 1 from public.allowed_email_domains d where lower(d.domain) = auth_hooks.test_domain());
$$;

-- =====================================================================================================
-- 2. The Before User Created hook
-- =====================================================================================================
-- Input (Supabase Auth): {"metadata": {...}, "user": {"email", "app_metadata": {"provider", ...},
-- "user_metadata": {...}, "is_anonymous", ...}}. For Google, user_metadata is the identity data from
-- Google, including email_verified. Output: {} to allow, or {"error": {"http_code", "message"}}.
-- It runs before any account is created (Google first sign-in, email sign-up, magic link), not on
-- later sign-ins and not for accounts made with the service role through the admin API.
create or replace function auth_hooks.before_user_created(event jsonb) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_user jsonb := event -> 'user';
  v_email text;
  v_domain text;
  v_provider text;
begin
  if jsonb_typeof(v_user) is distinct from 'object' then
    return auth_hooks.refusal();
  end if;
  -- Anonymous sign-ins are off in config; refuse them here too. A value that is not a boolean
  -- raises, and the handler at the end turns that into a refusal.
  if coalesce((v_user ->> 'is_anonymous')::boolean, false) then
    return auth_hooks.refusal();
  end if;

  -- Exactly one "@", no spaces. The domain is everything after it, compared exactly: no trimming,
  -- no trailing-dot or subdomain folding, so "kigantoglobal.test." or "sub.kigantoglobal.test" or
  -- "kigantoglobal.test.example.com" never match.
  v_email := lower(v_user ->> 'email');
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+$' then
    return auth_hooks.refusal();
  end if;
  v_domain := split_part(v_email, '@', 2);
  if not exists (select 1 from public.allowed_email_domains d where lower(d.domain) = v_domain) then
    return auth_hooks.refusal();
  end if;

  v_provider := lower(coalesce(v_user -> 'app_metadata' ->> 'provider', ''));
  if v_provider = 'google' then
    -- Google says whether it verified the address; anything but true is refused.
    if lower(coalesce(v_user -> 'user_metadata' ->> 'email_verified', '')) <> 'true' then
      return auth_hooks.refusal();
    end if;
  elsif v_provider = 'email' then
    -- The staging and local test sign-in only (never production, never a real domain).
    if v_domain <> auth_hooks.test_domain() or not auth_hooks.test_sign_in_enabled() then
      return auth_hooks.refusal();
    end if;
  else
    -- Phone, other OAuth providers, SSO, web3, anything new: refused.
    return auth_hooks.refusal();
  end if;

  -- The allowlist: exact address (case-insensitive), person not exited. Plus addressing is not
  -- folded: "name+tag@domain" is a different address and is refused.
  if not exists (
    select 1 from public.people p
    where lower(p.work_email::text) = v_email and p.employment_status <> 'exited'
  ) then
    return auth_hooks.refusal();
  end if;

  return '{}'::jsonb;
exception when others then
  return auth_hooks.refusal();
end $$;
comment on function auth_hooks.before_user_created(jsonb) is
  'Supabase Auth Before User Created hook: Google with a verified address on an allowed domain for a person who is not exited; the email provider only for the fictional test domain outside production. One generic 403 for every refusal.';

-- =====================================================================================================
-- 3. Linking people.auth_user_id at first Google sign-in
-- =====================================================================================================
-- Supabase Auth writes the auth.identities row in the same transaction as the new auth.users row,
-- and updates identity_data on every later sign-in, so linking also repairs a missing link.
-- A link is made only when all hold:
--   * provider = 'google' and identity_data.email_verified is true;
--   * the address is on an allowed domain (lower case on both sides);
--   * a people row has exactly that work_email (case-insensitive) and is not exited;
--   * that row is unlinked, or linked to an auth user that no longer exists (people.auth_user_id has
--     no foreign key, so a deleted auth user leaves a dangling id behind);
--   * this auth user is not already linked to another person (people.auth_user_id is unique).
-- A person linked to a different live auth user is never re-linked (no takeover).
-- Keep manual identity linking off (config.jsonc auth.enable_manual_linking = false), so the only way
-- a Google identity reaches an account is a Google sign-in, which the hook has checked.
create or replace function auth_hooks.link_person_from_identity() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_email text;
  v_domain text;
begin
  if new.provider is distinct from 'google'
     or lower(coalesce(new.identity_data ->> 'email_verified', '')) <> 'true' then
    return null;
  end if;
  v_email := lower(new.identity_data ->> 'email');
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+$' then
    return null;
  end if;
  v_domain := split_part(v_email, '@', 2);
  if not exists (select 1 from public.allowed_email_domains d where lower(d.domain) = v_domain) then
    return null;
  end if;
  if exists (select 1 from public.people q where q.auth_user_id = new.user_id) then
    return null;  -- already linked (a later sign-in), or linked to someone else
  end if;

  update public.people p
     set auth_user_id = new.user_id
   where lower(p.work_email::text) = v_email
     and p.employment_status <> 'exited'
     and (p.auth_user_id is null
          or not exists (select 1 from auth.users u where u.id = p.auth_user_id));
  return null;
end $$;
comment on function auth_hooks.link_person_from_identity() is
  'Trigger on auth.identities: links people.auth_user_id from a verified Google identity only (P1-T06).';

create or replace trigger kiganto_link_person
  after insert or update of identity_data on auth.identities
  for each row execute function auth_hooks.link_person_from_identity();

-- =====================================================================================================
-- 4. The sign-in record (docs/02 F1: audit_log sign_in; people.first_sign_in_at for joiner alerts)
-- =====================================================================================================
-- Supabase Auth inserts one auth.sessions row per sign-in (token refreshes do not). Accounts not
-- linked to a person who is not exited (test accounts, refused people) write nothing.
create or replace function auth_hooks.record_sign_in() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_person uuid;
  v_role public.app_role;
  v_ip inet;
begin
  select p.id, p.role into v_person, v_role
  from public.people p
  where p.auth_user_id = new.user_id and p.employment_status <> 'exited';
  if v_person is null then
    return null;
  end if;

  begin
    v_ip := nullif(to_jsonb(new) ->> 'ip', '')::inet;  -- auth.sessions.ip, when this Auth version has it
  exception when others then
    v_ip := null;
  end;

  insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, ip)
  values (v_person, v_role, 'sign_in', 'people', v_person, v_ip);

  update public.people p set first_sign_in_at = now()
  where p.id = v_person and p.first_sign_in_at is null;
  return null;
end $$;
comment on function auth_hooks.record_sign_in() is
  'Trigger on auth.sessions: writes the audit_log sign_in row and the first sign-in time for linked people.';

create or replace trigger kiganto_record_sign_in
  after insert on auth.sessions
  for each row execute function auth_hooks.record_sign_in();

-- =====================================================================================================
-- 5. Ending sessions on exit
-- =====================================================================================================
-- Banning makes Supabase Auth refuse the account at once: GET /auth/v1/user answers 403 user_banned
-- and every refresh answers user_banned. Deleting the sessions (refresh tokens follow by foreign key,
-- legacy ones without a session are deleted by user) means a later unban can never revive an old
-- session. 100 years is what the admin API's ban_duration "876000h" writes; 'infinity' is not used
-- because Supabase Auth reads the column into a Go time value.
-- Note: this deletes rows from Supabase Auth's own session tables, not business tables (G-17).
create or replace function auth_hooks.end_sessions(p_user uuid) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_sessions int;
begin
  if p_user is null then
    return 0;
  end if;
  update auth.users u
     set banned_until = now() + interval '100 years'
   where u.id = p_user
     and (u.banned_until is null or u.banned_until < now() + interval '50 years');
  delete from auth.sessions s where s.user_id = p_user;
  get diagnostics v_sessions = row_count;
  delete from auth.refresh_tokens t where t.user_id = p_user::text;
  return v_sessions;
end $$;
comment on function auth_hooks.end_sessions(uuid) is
  'Bans an auth user for 100 years and deletes its sessions and refresh tokens. Returns the number of sessions ended.';

create or replace function auth_hooks.end_sessions_on_exit() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform auth_hooks.end_sessions(new.auth_user_id);
  return null;
end $$;
comment on function auth_hooks.end_sessions_on_exit() is
  'Trigger on people: ends every session of a person the moment employment_status becomes exited.';

create or replace trigger kiganto_end_sessions_on_exit
  after update of employment_status on public.people
  for each row
  when (new.employment_status = 'exited'
        and old.employment_status is distinct from 'exited'
        and new.auth_user_id is not null)
  execute function auth_hooks.end_sessions_on_exit();

-- The sweep: every exited, linked person whose auth user is not banned or still has a session or a
-- live refresh token. Idempotent: a second run right after finds nobody. Called by P1-T12's cron in SQL
-- (as the owner) and by the revoke-sessions edge function with the service role.
create or replace function public.revoke_exited_sessions()
  returns table (person_id uuid, sessions_ended int)
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_column
declare
  r record;
begin
  for r in
    select p.id as pid, p.auth_user_id as uid
    from public.people p
    join auth.users u on u.id = p.auth_user_id
    where p.employment_status = 'exited'
      and (u.banned_until is null
           or u.banned_until < now() + interval '50 years'
           or exists (select 1 from auth.sessions s where s.user_id = u.id)
           or exists (select 1 from auth.refresh_tokens t where t.user_id = u.id::text))
    order by p.id
  loop
    person_id := r.pid;
    sessions_ended := auth_hooks.end_sessions(r.uid);
    return next;
  end loop;
end $$;
comment on function public.revoke_exited_sessions() is
  'Ends the sessions of every exited, linked person not yet ended (ban plus session delete). For the P1-T12 cron job (SQL) and the revoke-sessions edge function; executable by service_role only.';

-- =====================================================================================================
-- 6. public.me(): the signed-in person, for web/src/lib/auth/me.ts
-- =====================================================================================================
-- Returns only the caller's own row (current_person_id(): linked through auth_user_id, not exited),
-- so it needs no RLS on people. Null when signed out, not linked, or exited. No people_private or
-- cost columns. Grants are the person's active access_grants (not expired).
create or replace function public.me() returns jsonb
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'person', jsonb_build_object(
      'id', p.id,
      'work_email', p.work_email::text,
      'full_name', p.full_name,
      'display_name', p.display_name,
      'designation', p.designation,
      'employment_status', p.employment_status,
      'manager_id', p.manager_id,
      'avatar_url', p.avatar_url,
      'first_sign_in_at', p.first_sign_in_at),
    'role', p.role,
    'unit', jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name),
    'department', case when d.id is null then null
                       else jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name) end,
    'grants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'scope_type', g.scope_type, 'scope_id', g.scope_id, 'expires_at', g.expires_at)
             order by g.scope_type, g.scope_id, g.id)
      from public.access_grants g
      where g.person_id = p.id and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb))
  from public.people p
  join public.business_units u on u.id = p.unit_id
  left join public.departments d on d.id = p.department_id
  where p.id = public.current_person_id();
$$;
comment on function public.me() is
  'The signed-in person (own row only): person, role, unit, department and active grants. Null when signed out, unlinked or exited.';

-- =====================================================================================================
-- 7. Grants
-- =====================================================================================================
-- auth_hooks: nobody but the hook role, and only the hook itself (the other functions are called from
-- inside it, or fire as triggers, which needs no EXECUTE grant).
revoke all on all functions in schema auth_hooks from public, anon, authenticated, service_role;
grant execute on function auth_hooks.before_user_created(jsonb) to supabase_auth_admin;

-- public.me(): signed-in people only.
revoke all on function public.me() from public, anon, authenticated, service_role;
grant execute on function public.me() to authenticated;

-- public.revoke_exited_sessions(): the edge function's service role only.
revoke all on function public.revoke_exited_sessions() from public, anon, authenticated, service_role;
grant execute on function public.revoke_exited_sessions() to service_role;

-- =====================================================================================================
-- 8. Backfill
-- =====================================================================================================
-- People already exited and linked before this migration: end their sessions now. A no-op on a fresh
-- database (no auth users yet).
select count(*) as exited_people_with_sessions_ended from public.revoke_exited_sessions();
