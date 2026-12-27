-- P1-T06r: a signed-out or revoked session ends at the database (BUILD_PLAN P1-T06r, P1-T08 QA note).
--
-- The gap
--   RLS trusts any validly signed JWT until it expires (config.jsonc auth.jwt_expiry = 3600 s). Sign-out
--   (POST /auth/v1/logout), revoke-sessions and the exit trigger delete the auth.sessions row, but the
--   access token issued for that session kept reading data for up to an hour: a copied set of cookies
--   or the bare access token still passed PostgREST, Realtime and Storage after sign-out.
--
-- The fix
--   Supabase Auth puts the session's id in every access token it issues (claim session_id). This
--   migration redefines public.current_person_id(), which every RLS helper and policy, my_role(),
--   is_top(), in_line_of() and public.me() go through, so that:
--     * when the claims carry a session_id, the caller is a person only while auth.sessions still has
--       that id, for the same user (auth.uid()), and its not_after is null or still in the future;
--       anything else (session row deleted by sign-out, revoke-sessions or the exit trigger; not_after
--       passed; another user's session; a session_id that is not a uuid string) gives null;
--     * when the claims carry no session_id key, nothing changes. Only the holder of the JWT secret
--       can mint such a token (the service and anon keys, pgTAP's request.jwt.claims), and the
--       existing tests rely on it.
--   Then, as before: the person linked to auth.uid() through people.auth_user_id who has access
--   (auth_hooks.person_has_access: not exited, exit_on not passed in IST).
--
-- Shape (unchanged from 13_auth_hook, pinned by 00_search_path, 01_identity and auth_hook tests):
--   same signature, plpgsql, stable, security definer (it reads auth.sessions and people, which the
--   caller may not), owner, comment updated, search_path = public, pg_temp (P1-T02's pin; pg_catalog is
--   still searched first, implicitly, and pg_temp last). Every name is schema-qualified anyway.
--   The session check is one equality on auth.sessions' primary key (id); user_id and not_after are
--   checked on that one row. No exception block (no subtransaction per call): a session_id that is not
--   a valid uuid is refused before the cast with pg_input_is_valid.
--   Grants are restated exactly as 13_auth_hook left them (create or replace keeps them anyway):
--   EXECUTE for authenticated and service_role, none for PUBLIC or anon.
--
-- Not changed: 13_auth_hook.sql (merged). No new auth_hooks function, so P1-T05b's pinned list of
-- auth_hooks functions is unchanged.

create or replace function public.current_person_id() returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user pg_catalog.uuid := auth.uid();
  v_claims pg_catalog.jsonb;
  v_session pg_catalog.text;
begin
  if v_user is null then
    return null;
  end if;

  -- The JWT's claims as PostgREST, Realtime and Storage set them for the request (auth.uid() above
  -- reads the same setting). Empty or unset: no claims, so no session_id.
  v_claims := nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::pg_catalog.jsonb;

  if v_claims operator(pg_catalog.?) 'session_id' then
    -- A session-bound token: the session must still exist, belong to this user and not be past its
    -- not_after. A session_id that is not a uuid string is refused (fail closed).
    v_session := v_claims operator(pg_catalog.->>) 'session_id';
    if pg_catalog.jsonb_typeof(v_claims operator(pg_catalog.->) 'session_id') is distinct from 'string'
       or not pg_catalog.pg_input_is_valid(v_session, 'pg_catalog.uuid') then
      return null;
    end if;
    if not exists (
      select 1 from auth.sessions s
      where s.id = v_session::pg_catalog.uuid      -- primary key lookup
        and s.user_id = v_user
        and (s.not_after is null or s.not_after > pg_catalog.now())
    ) then
      return null;
    end if;
  end if;

  return (select p.id from public.people p
          where p.auth_user_id = v_user and auth_hooks.person_has_access(p.id));
end $$;

comment on function public.current_person_id() is
  'The signed-in person''s id, or null when signed out, not linked, or without access (exited, or exit_on passed in IST; auth_hooks.person_has_access). A token that carries a session_id counts only while auth.sessions still has that session for the same user and its not_after has not passed (P1-T06r: sign-out and revoked sessions end at the database).';

-- Grants exactly as 13_auth_hook left them.
revoke all on function public.current_person_id() from public, anon;
grant execute on function public.current_person_id() to authenticated, service_role;
