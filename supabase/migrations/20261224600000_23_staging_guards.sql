-- P1-T23: staging deploy guards.
--
-- 1. private.refuse_on_production(what): raises when the database setting app.environment is
--    'production'. supabase/seed.sql calls it as its first statement (P1-T01 security M1), so the
--    fictional seed stops before writing anything if it is ever run against production (the CLI
--    stops a seed file at its first error). Staging, local and not set (local, LOG.md P1-T06
--    decision 3) pass. Owner (postgres) only; the seed runs as postgres.
--
-- 2. auth_hooks.drop_email(event): the Send Email hook for staging (P1-T06 security L-5 and R2-I1).
--    With the hook on, Supabase Auth hands every auth email (confirmation, magic link, recovery,
--    email change, reauthentication) to this function instead of sending it; the function sends
--    nothing and answers {} (success), so no auth mail ever leaves staging. Nothing on staging needs
--    one: staff sign in with Google, and the fictional test accounts are on kigantoglobal.test, a
--    reserved TLD with no mailboxes (RFC 6761). So magic-link and recovery mail to staff, and the
--    dead "confirm your new email" mails GoTrue sends before the auth.users guard refuses an email
--    change, cannot be triggered by anyone. scripts/staging-settings.mjs turns the hook on and pins
--    it (hook_send_email_enabled, hook_send_email_uri = pg-functions://postgres/auth_hooks/drop_email).
--    On production it answers an error instead, so a hook turned on there by mistake fails loudly
--    rather than swallowing mail (production keeps the email provider off, P5-T06).
--    Only supabase_auth_admin may execute it, as for before_user_created (P0-T03 L-1).

create or replace function private.refuse_on_production(p_what text) returns void
  language plpgsql stable set search_path = pg_catalog, pg_temp as $$
begin
  if pg_catalog.current_setting('app.environment', true) = 'production' then
    raise exception using errcode = 'P0001',
      message = pg_catalog.format('Kiganto OS: %s must never run in production (app.environment is production). Nothing was written.',
                                  coalesce(p_what, 'this script'));
  end if;
end $$;
comment on function private.refuse_on_production(text) is
  'Raises when app.environment is production. First statement of supabase/seed.sql (P1-T23, P1-T01 security M1). Owner only.';
revoke all on function private.refuse_on_production(text) from public, anon, authenticated, service_role;

create or replace function auth_hooks.drop_email(event jsonb) returns jsonb
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case
    when pg_catalog.current_setting('app.environment', true) = 'production' then
      pg_catalog.jsonb_build_object('error', pg_catalog.jsonb_build_object(
        'http_code', 500,
        'message', 'Kiganto OS: the staging Send Email hook (auth_hooks.drop_email) must not be used in production.'))
    else '{}'::pg_catalog.jsonb
  end;
$$;
comment on function auth_hooks.drop_email(jsonb) is
  'Send Email hook for staging: sends nothing and answers {} so no auth mail leaves staging (P1-T23, P1-T06 security L-5, R2-I1). Errors on production. supabase_auth_admin only.';
revoke all on function auth_hooks.drop_email(jsonb) from public, anon, authenticated, service_role;
grant execute on function auth_hooks.drop_email(jsonb) to supabase_auth_admin;
