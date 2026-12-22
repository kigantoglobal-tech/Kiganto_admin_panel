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
--     auth_hooks.person_has_access(person)   THE access rule: not exited, and exit_on not passed in IST.
--     auth_hooks.link_person_from_identity() Trigger on auth.identities: links people.auth_user_id from
--                                            a verified Google identity on an account that Google sign-in
--                                            made, and from nothing else.
--     auth_hooks.guard_new_user()            Trigger on auth.users (insert): password accounts only for
--                                            the fictional test domain where the test sign-in is on.
--     auth_hooks.guard_user_update()         Trigger on auth.users (update): no email change for a
--                                            person's account or a password account.
--     auth_hooks.record_sign_in()            Trigger on auth.sessions: audit_log 'sign_in' row and
--                                            people.first_sign_in_at (docs/02 F1 records).
--     auth_hooks.end_sessions(user, ban)     Deletes the auth user's sessions and refresh tokens, and
--                                            bans it when asked (status exited).
--     auth_hooks.end_sessions_on_exit()      Trigger on people: a change of employment_status or exit_on
--                                            that ends access ends the person's sessions at once.
--   Schema public (callable through the Data API, grants below):
--     public.current_person_id()             Redefined (same signature, grants and search_path) so it
--                                            uses auth_hooks.person_has_access().
--     public.me()                            The caller's own person, role, unit, department and active
--                                            grants, as jsonb; null when signed out, unlinked or without
--                                            access (exited, or exit_on passed).
--     public.revoke_exited_sessions()        The sweep behind the revoke-sessions edge function and the
--                                            P1-T12 cron job: ends the sessions of every linked person
--                                            without access. service_role only.
--
-- The rules (BUILD_PLAN P1-T06, P0-T03 security M-3 L-1 L-7, P1-T01 security L2 L3, P1-T06 QA D-1 and
-- security review H-1 M-1 L-4)
--   * Access: a person has access only while employment_status is not 'exited' AND exit_on is not set
--     or not yet passed (exit_on is the last working day; access ends at the IST midnight after it).
--     One function decides it (auth_hooks.person_has_access) and every rule below uses it.
--   * New accounts: Google only, for an address whose domain is exactly an allowed_email_domains row
--     (compared in lower case on both sides) and that belongs to a people row with access.
--     The only exception is the test sign-in: the email provider, only for the fictional domain
--     kigantoglobal.test, only where auth_hooks.test_sign_in_enabled() is true (never production).
--     The same rule holds in the table itself (guard_new_user), so accounts made through the admin API,
--     which skips the hook, cannot be password accounts on a real domain either.
--   * Every refusal is the same 403 with the same message, so the hook never tells a caller whether
--     the domain or the person was the reason. Any error inside the hook is a refusal (fail closed).
--   * people.auth_user_id is linked only from a Google identity whose email_verified is true, on an
--     auth user that has no password, no other identity and no other Google subject. Supabase Auth
--     adds a Google identity to an existing account with the same email by itself, so an account that
--     was not made by that Google sign-in could belong to someone else (security review M-1). The only
--     exception is a fictional test account's own address (e2e). Authorisation never reads the JWT email.
--   * An auth user's email never changes when it belongs to a person or is a password account.
--   * A person without access loses it at once: current_person_id() is null. A change of
--     employment_status or exit_on that ends access deletes the sessions and refresh tokens in the same
--     transaction; status 'exited' also bans the auth user. When exit_on passes at midnight nothing is
--     written, so the idempotent sweep public.revoke_exited_sessions() ends those sessions (the P1-T12
--     cron job calls it in SQL; the revoke-sessions edge function calls it on demand). A passed exit_on
--     alone never bans: if HR moves exit_on into the future, access comes back by itself.
--
-- Every function here has search_path = pg_catalog, pg_temp: built-ins first, pg_temp listed last so a
-- temporary type or table can never shadow a real one (the P1-T02/P1-T05 QA D-1 rule; unlisted,
-- pg_temp would be searched first), and no public. Every other name is schema-qualified. The one
-- exception is public.current_person_id(), which keeps P1-T02's search_path = public, pg_temp. Functions
-- that read tables the caller may not read are security definer, owned by the migration role; the
-- constants and the pure helpers are not. The ones on auth tables run inside Supabase Auth's own
-- transaction: an error there fails the sign-in or the change (fail closed).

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

-- True for an address on the fictional test domain, where the test sign-in is on. Exactly one "@", no
-- spaces, the domain compared exactly in lower case (as in the hook).
create or replace function auth_hooks.is_test_address(p_email text) returns boolean
  language sql stable set search_path = pg_catalog, pg_temp as $$
  select coalesce(lower(p_email) ~ '^[^@\s]+@[^@\s]+$'
                  and split_part(lower(p_email), '@', 2) = auth_hooks.test_domain()
                  and auth_hooks.test_sign_in_enabled(), false);
$$;

-- True for a password account: the email provider made it (app_metadata provider or providers, as
-- Supabase Auth writes them for sign-up, invites and admin-made accounts), or it has a password.
create or replace function auth_hooks.is_password_account(p_app_meta jsonb, p_password text) returns boolean
  language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(p_app_meta ->> 'provider', '') = 'email'
      or coalesce(p_app_meta -> 'providers' ? 'email', false)
      or coalesce(p_password, '') <> '';
$$;

-- =====================================================================================================
-- 1b. Who has access: the one rule (BUILD_PLAN P1-T06: "a passed exit_on date ends access")
-- =====================================================================================================
-- A person has access only while both hold:
--   * employment_status is not 'exited';
--   * exit_on is not set, or is today or later in the company time zone (Asia/Kolkata, G-09).
-- exit_on is the last working day, so access ends at the IST midnight after it, whether or not HR has
-- changed employment_status yet. "Today" is P1-T02's work.local_date(now()), which reads
-- settings.timezone. A passed exit_on alone never bans anyone (see the sweep), so if HR moves exit_on
-- into the future, access comes back by itself; only status 'exited' bans.
-- Every access decision goes through this function:
--   * public.current_person_id() below, and through it P1-T02's my_role(), is_top() and in_line_of(),
--     every P1-T03 helper and RLS policy, and public.me();
--   * the hook, the linking trigger, the sign-in record, the exit trigger and the sweep.
-- Unknown or null person: false.
create or replace function auth_hooks.person_has_access(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((
    select p.employment_status <> 'exited'
       and (p.exit_on is null or p.exit_on >= work.local_date(pg_catalog.now()))
    from public.people p
    where p.id = p_person_id), false);
$$;
comment on function auth_hooks.person_has_access(uuid) is
  'The access rule: employment_status is not exited and exit_on is not set or not yet passed in the company time zone (IST). Used by current_person_id(), the hook, linking, the sign-in record, the exit trigger and the sweep.';

-- public.current_person_id() comes from 00_core_schema (P1-T02 narrowed its grants and set its
-- search_path in 01_helpers). Redefined here with the same signature, language, volatility, owner,
-- grants and search_path = public, pg_temp (P1-T02's 00_search_path test pins it); the one change is
-- that it uses the access rule instead of checking employment_status alone.
create or replace function public.current_person_id() returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (select p.id from public.people p
          where p.auth_user_id = auth.uid() and auth_hooks.person_has_access(p.id));
end $$;
comment on function public.current_person_id() is
  'The signed-in person''s id, or null when signed out, not linked, or without access (exited, or exit_on passed in IST; auth_hooks.person_has_access).';
revoke all on function public.current_person_id() from public, anon;
grant execute on function public.current_person_id() to authenticated, service_role;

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

  -- The allowlist: exact address (case-insensitive), person with access (not exited, exit_on not
  -- passed). Plus addressing is not folded: "name+tag@domain" is a different address and is refused.
  if not exists (
    select 1 from public.people p
    where lower(p.work_email::text) = v_email and auth_hooks.person_has_access(p.id)
  ) then
    return auth_hooks.refusal();
  end if;

  return '{}'::jsonb;
exception when others then
  return auth_hooks.refusal();
end $$;
comment on function auth_hooks.before_user_created(jsonb) is
  'Supabase Auth Before User Created hook: Google with a verified address on an allowed domain for a person with access (not exited, exit_on not passed); the email provider only for the fictional test domain outside production. One generic 403 for every refusal.';

-- =====================================================================================================
-- 3. Linking people.auth_user_id at first Google sign-in
-- =====================================================================================================
-- Supabase Auth writes the auth.identities row in the same transaction as the new auth.users row,
-- and updates identity_data on every later sign-in, so linking also repairs a missing link.
-- A link is made only when all hold:
--   * provider = 'google' and identity_data.email_verified is true;
--   * the address is on an allowed domain (lower case on both sides);
--   * a people row has exactly that work_email (case-insensitive) and has access
--     (auth_hooks.person_has_access: not exited, exit_on not passed);
--   * that row is unlinked, or linked to an auth user that no longer exists (people.auth_user_id has
--     no foreign key, so a deleted auth user leaves a dangling id behind);
--   * this auth user is not already linked to a person (people.auth_user_id is unique);
--   * this auth user has no other Google identity (a different Google subject);
--   * this auth user was made by this Google sign-in: no password and no other identity.
-- Why the last two (security review M-1): Supabase Auth adds a new Google identity to an EXISTING
-- account with the same email by itself (automatic linking). That account could be a password
-- account whose owner set its email to a colleague's address, or the account of an earlier holder of
-- a recycled address. Linking it would give its owner the person's access. Such accounts stay unlinked.
-- The one exception, for the e2e exit test: a fictional test account (kigantoglobal.test, where the
-- test sign-in is on) gaining a Google identity for its OWN address. A test account cannot change its
-- address (guard_user_update below), so it can only ever be linked to the person it was made for.
-- A person linked to a different live auth user is never re-linked (no takeover).
-- Keep manual identity linking off (config.jsonc auth.enable_manual_linking = false), so the only way
-- a Google identity reaches an account is a Google sign-in, which the hook has checked.
create or replace function auth_hooks.link_person_from_identity() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_email text;
  v_domain text;
  v_account_email text;
  v_has_password boolean;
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
  if exists (select 1 from auth.identities i
             where i.user_id = new.user_id and i.provider = 'google'
               and i.provider_id is distinct from new.provider_id) then
    return null;  -- another Google subject is already on this account
  end if;

  select lower(u.email), coalesce(u.encrypted_password, '') <> ''
    into v_account_email, v_has_password
  from auth.users u where u.id = new.user_id;
  if not found then
    return null;
  end if;
  if v_has_password
     or exists (select 1 from auth.identities i
                where i.user_id = new.user_id
                  and (i.provider, i.provider_id) is distinct from (new.provider, new.provider_id)) then
    -- Not made by this Google sign-in. Only a test account's own address is let through.
    if not (auth_hooks.is_test_address(v_email) and v_account_email is not distinct from v_email) then
      return null;
    end if;
  end if;

  update public.people p
     set auth_user_id = new.user_id
   where lower(p.work_email::text) = v_email
     and auth_hooks.person_has_access(p.id)
     and (p.auth_user_id is null
          or not exists (select 1 from auth.users u where u.id = p.auth_user_id));
  return null;
end $$;
comment on function auth_hooks.link_person_from_identity() is
  'Trigger on auth.identities: links people.auth_user_id from a verified Google identity on an account made by that Google sign-in (no password, no other identity), for a person with access (P1-T06).';

create or replace trigger kiganto_link_person
  after insert or update of identity_data on auth.identities
  for each row execute function auth_hooks.link_person_from_identity();

-- =====================================================================================================
-- 3b. Guards on auth.users (security review M-1 and L-4)
-- =====================================================================================================
-- Supabase Auth writes auth.users as supabase_auth_admin; the exit trigger and the sweep write it as
-- the migration role. Both guards are security definer because the writer has no right to read
-- public.people or to run the auth_hooks helpers, and both are BEFORE triggers that raise, so the
-- write that breaks a rule fails with it (Supabase Auth answers with a database error).
--
-- On insert (L-4): a password account (email provider, or a password) only for a fictional test
-- address where the test sign-in is on. The hook already refuses the rest at sign-up; this also covers
-- accounts made with the secret key through the admin API, invites included, which skip the hook. So
-- "no password accounts on a real domain, none at all in production" holds in the database itself.
create or replace function auth_hooks.guard_new_user() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if auth_hooks.is_password_account(new.raw_app_meta_data, new.encrypted_password)
     and not auth_hooks.is_test_address(new.email) then
    raise exception using errcode = '42501',
      message = 'Kiganto OS: a password account is allowed only for a test address where the test sign-in is on.';
  end if;
  return new;
end $$;
comment on function auth_hooks.guard_new_user() is
  'Trigger on auth.users (before insert): password accounts only for the fictional test domain where the test sign-in is on (security review L-4).';

create or replace trigger kiganto_guard_new_user
  before insert on auth.users
  for each row execute function auth_hooks.guard_new_user();

-- On update (M-1). An email change counts when email changes, or when a new pending change
-- (email_change, written by PUT /auth/v1/user before the confirmation mail) is set. Refused:
--   1. any email change of an account linked to a person (its address is how the person was matched);
--   2. any email change of a password account: a test account keeps the address the hook accepted, so
--      it can never move to a colleague's address or off the test domain (this is stricter than "off
--      kigantoglobal.test": a move to another .test address is refused too, so the M-1 replay fails
--      on the test domain as well);
--   3. an account becoming a password account (a password set, or the email provider added) unless
--      its address is a test address where the test sign-in is on: the insert rule, kept after insert.
-- Normal sign-in, refresh, sign-out and bans write none of these columns (the trigger has a column
-- list), and a password rehash on a test account is not a change of kind.
create or replace function auth_hooks.guard_user_update() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.email is distinct from old.email
     or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change) then
    if exists (select 1 from public.people p where p.auth_user_id = new.id) then
      raise exception using errcode = '42501',
        message = 'Kiganto OS: the email address of a person''s account cannot be changed.';
    end if;
    if auth_hooks.is_password_account(old.raw_app_meta_data, old.encrypted_password)
       or auth_hooks.is_password_account(new.raw_app_meta_data, new.encrypted_password) then
      raise exception using errcode = '42501',
        message = 'Kiganto OS: the email address of a password account cannot be changed.';
    end if;
  end if;
  if not auth_hooks.is_password_account(old.raw_app_meta_data, old.encrypted_password)
     and auth_hooks.is_password_account(new.raw_app_meta_data, new.encrypted_password)
     and not auth_hooks.is_test_address(new.email) then
    raise exception using errcode = '42501',
      message = 'Kiganto OS: a password account is allowed only for a test address where the test sign-in is on.';
  end if;
  return new;
end $$;
comment on function auth_hooks.guard_user_update() is
  'Trigger on auth.users (before update of email, email_change, encrypted_password, raw_app_meta_data): no email change for a person''s account or a password account; no new password account outside the test domain (security review M-1, L-4).';

create or replace trigger kiganto_guard_user_update
  before update of email, email_change, encrypted_password, raw_app_meta_data on auth.users
  for each row execute function auth_hooks.guard_user_update();

-- =====================================================================================================
-- 4. The sign-in record (docs/02 F1: audit_log sign_in; people.first_sign_in_at for joiner alerts)
-- =====================================================================================================
-- Supabase Auth inserts one auth.sessions row per sign-in (token refreshes do not). Accounts not
-- linked to a person with access (test accounts, refused people, exited people, people whose exit_on
-- has passed) write nothing.
create or replace function auth_hooks.record_sign_in() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_person uuid;
  v_role public.app_role;
  v_ip inet;
begin
  select p.id, p.role into v_person, v_role
  from public.people p
  where p.auth_user_id = new.user_id and auth_hooks.person_has_access(p.id);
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
-- 5. Ending sessions when access ends
-- =====================================================================================================
-- Deleting the sessions (refresh tokens follow by foreign key, legacy ones without a session are
-- deleted by user) ends every way back in: GET /auth/v1/user answers session_not_found and every
-- refresh answers refresh_token_not_found. A new sign-in then gets a session whose token reaches
-- nothing, because current_person_id() is null.
-- With p_ban (status exited only) the auth user is also banned, so Supabase Auth refuses every new
-- sign-in (user_banned), and a later unban can never revive an old session. 100 years is what the
-- admin API's ban_duration "876000h" writes; 'infinity' is not used because Supabase Auth reads the
-- column into a Go time value. A passed exit_on alone is never banned (LOG.md P1-T06 round 2): moving
-- exit_on into the future must give access back without anyone lifting a ban.
-- Note: this deletes rows from Supabase Auth's own session tables, not business tables (G-17).
create or replace function auth_hooks.end_sessions(p_user uuid, p_ban boolean) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_sessions int;
begin
  if p_user is null then
    return 0;
  end if;
  if p_ban then
    update auth.users u
       set banned_until = now() + interval '100 years'
     where u.id = p_user
       and (u.banned_until is null or u.banned_until < now() + interval '50 years');
  end if;
  delete from auth.sessions s where s.user_id = p_user;
  get diagnostics v_sessions = row_count;
  delete from auth.refresh_tokens t where t.user_id = p_user::text;
  return v_sessions;
end $$;
comment on function auth_hooks.end_sessions(uuid, boolean) is
  'Deletes an auth user''s sessions and refresh tokens, and with p_ban bans it for 100 years (status exited only). Returns the number of sessions ended.';

-- A change of employment_status or exit_on that leaves the person without access ends their sessions
-- in the same transaction: an exit (status exited, banned too), or an exit_on set to a day already
-- passed (sessions only). A change that keeps access does nothing. exit_on passing at midnight writes
-- nothing, so the sweep below covers that case.
create or replace function auth_hooks.end_sessions_on_exit() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not auth_hooks.person_has_access(new.id) then
    perform auth_hooks.end_sessions(new.auth_user_id, new.employment_status = 'exited');
  end if;
  return null;
end $$;
comment on function auth_hooks.end_sessions_on_exit() is
  'Trigger on people: when a change of employment_status or exit_on ends access, ends the person''s sessions at once (and bans the account when the status is exited).';

create or replace trigger kiganto_end_sessions_on_exit
  after update of employment_status, exit_on on public.people
  for each row
  when (new.auth_user_id is not null
        and (new.employment_status is distinct from old.employment_status
             or new.exit_on is distinct from old.exit_on))
  execute function auth_hooks.end_sessions_on_exit();

-- The sweep: every linked person without access (auth_hooks.person_has_access) whose auth user still
-- has a session or a refresh token, or who is exited and not yet banned. Exited people are banned;
-- people whose exit_on has passed but who are not marked exited only lose their sessions. Idempotent:
-- a second run right after finds nobody. Called by the P1-T12 cron job in SQL (as the owner), which is
-- what ends sessions when exit_on passes at midnight, and by the revoke-sessions edge function with the
-- service role.
create or replace function public.revoke_exited_sessions()
  returns table (person_id uuid, sessions_ended int)
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_column
declare
  r record;
begin
  for r in
    select p.id as pid, p.auth_user_id as uid, (p.employment_status = 'exited') as ban
    from public.people p
    join auth.users u on u.id = p.auth_user_id
    where not auth_hooks.person_has_access(p.id)
      and (exists (select 1 from auth.sessions s where s.user_id = u.id)
           or exists (select 1 from auth.refresh_tokens t where t.user_id = u.id::text)
           or (p.employment_status = 'exited'
               and (u.banned_until is null or u.banned_until < now() + interval '50 years')))
    order by p.id
  loop
    person_id := r.pid;
    sessions_ended := auth_hooks.end_sessions(r.uid, r.ban);
    return next;
  end loop;
end $$;
comment on function public.revoke_exited_sessions() is
  'Ends the sessions of every linked person without access: exited (also banned) or exit_on passed in IST (sessions only, no ban). Idempotent. For the P1-T12 cron job (SQL) and the revoke-sessions edge function; executable by service_role only.';

-- =====================================================================================================
-- 6. public.me(): the signed-in person, for web/src/lib/auth/me.ts
-- =====================================================================================================
-- Returns only the caller's own row (current_person_id(): linked through auth_user_id, with access),
-- so it needs no RLS on people. Null when signed out, not linked, exited, or exit_on passed. No
-- people_private or cost columns. Grants are the person's active access_grants (not expired).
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
  'The signed-in person (own row only): person, role, unit, department and active grants. Null when signed out, unlinked or without access (exited, or exit_on passed).';

-- =====================================================================================================
-- 7. Grants
-- =====================================================================================================
-- auth_hooks: nobody but the hook role, and only the hook itself (the other functions are called from
-- inside it or from other definer functions, or fire as triggers, which needs no EXECUTE grant). This
-- covers the triggers on auth.users too: Supabase Auth's role cannot call them directly.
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
-- People already without access and linked before this migration: end their sessions now. A no-op on
-- a fresh database (no auth users yet).
select count(*) as people_without_access_sessions_ended from public.revoke_exited_sessions();
