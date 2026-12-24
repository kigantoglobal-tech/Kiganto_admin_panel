-- P1-T07 (P1-T12 security L-1): the cron secret no longer travels with the request.
--
-- Before: private.call_edge_function sent the Vault secret kiganto_cron_secret itself in the header
-- x-cron-secret. pg_net keeps a request's headers in net.http_request_queue until its worker sends it
-- (usually under a second), and Supabase grants that table to PUBLIC (supabase_admin's grant, which a
-- migration cannot revoke). So for that second the long-lived secret could be read there.
--
-- Now: the header is x-cron-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, '<t>.<function name>')>.
-- The edge functions (supabase/functions/_shared/auth.ts, isSignedCronCall) recompute the HMAC with the
-- function secret CRON_SECRET (the same value), compare in constant time, and accept it only for their own
-- name and only while t is at most 60 seconds old (30 seconds of clock skew ahead). A header copied from
-- the queue is therefore good for one function for about a minute, and the secret itself never leaves
-- the database. Same signature, owner, grants and Vault names as P1-T12's function (14_cron).
create or replace function private.call_edge_function(p_name text) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_t bigint;
begin
  if p_name is null or p_name not in ('dispatch', 'digest') then
    raise exception 'call_edge_function: % is not a scheduled edge function', coalesce(p_name, 'null')
      using errcode = '22023';
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  -- https only (security L-5).
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'call_edge_function(%): Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent', p_name;
    return null;
  end if;
  v_t := floor(extract(epoch from clock_timestamp()))::bigint;
  return net.http_post(
    url := rtrim(v_url, '/') || '/' || p_name,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-signature', private.cron_signature(v_secret, v_t, p_name)),
    timeout_milliseconds := 60000);
end $$;
comment on function private.call_edge_function(text) is
  'P1-T12, P1-T07: pg_net POST to a scheduled edge function (dispatch, digest), signed with x-cron-signature (t, HMAC-SHA256 of t and the function name with kiganto_cron_secret; the secret is never sent). URL and secret from Vault (kiganto_functions_url, kiganto_cron_secret). Owner only (pg_cron).';
revoke all on function private.call_edge_function(text) from public, anon, authenticated, service_role;

-- The header value, on its own so that the test vector shared with _shared/auth.test.ts can be checked.
create or replace function private.cron_signature(p_secret text, p_t bigint, p_name text) returns text
  language sql immutable set search_path = pg_catalog, pg_temp as $$
  select 't=' || p_t::text || ',v1='
         || encode(extensions.hmac(convert_to(p_t::text || '.' || p_name, 'UTF8'), convert_to(p_secret, 'UTF8'), 'sha256'), 'hex');
$$;
comment on function private.cron_signature(text, bigint, text) is
  'P1-T07: x-cron-signature value t=<t>,v1=<hex HMAC-SHA256(secret, "<t>.<name>")>, verified by supabase/functions/_shared/auth.ts. Owner only.';
revoke all on function private.cron_signature(text, bigint, text) from public, anon, authenticated, service_role;
