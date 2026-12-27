-- P1-T06s: a banned account ends at the database too (BUILD_PLAN P1-T06s, P1-T06r security L-1).
--
-- The gap
--   A ban made through the Auth admin API or dashboard (PUT /auth/v1/admin/users/{id} with
--   ban_duration), outside the exit flow, sets auth.users.banned_until but keeps the session row. 13b's
--   check looks only at the session, so the banned user's unexpired access tokens kept reading data for
--   up to jwt_expiry (1 hour), although Supabase Auth itself already answers user_banned.
--
-- The fix
--   public.current_person_id() keeps everything from 13b (the session_id check) and also returns null
--   while the caller's auth user (auth.uid()) has banned_until in the future, with or without a
--   session_id in the token. This is how Supabase Auth reads a ban (banned while now < banned_until):
--   a ban that has expired, or that was lifted (ban_duration "none" sets banned_until null), reads as
--   before. The exit flow's 100-year ban (13_auth_hook end_sessions) is covered too, though exited
--   people already fail auth_hooks.person_has_access.
--   The check is one equality on auth.users' primary key (id), folded into the function's last query
--   as NOT EXISTS: it depends only on auth.uid(), so the planner evaluates it once, before people is
--   read. 13b does not read auth.users, so there was no query of its own to fold it into.
--   NOT EXISTS, not "an unbanned auth user exists": a sub with no auth.users row is not banned and
--   reads as before. Supabase Auth only issues tokens for users that exist, and deleting a user deletes
--   its sessions (so its session-bound tokens already fail 13b's check); the other pgTAP files link
--   people to fictional auth user ids that have no auth.users row and rely on it.
--
-- Shape unchanged from 13b and 13_auth_hook (pinned by 00_search_path, 01_identity, auth_hook,
-- session_check): same signature, plpgsql, stable, security definer, owner, search_path = public,
-- pg_temp; every name schema-qualified. Grants restated exactly: EXECUTE for authenticated and
-- service_role, none for PUBLIC or anon. No auth_hooks function is added (P1-T05b's pinned list stays).
-- Not changed: 13_auth_hook.sql and 13b_session_check.sql (merged).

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
    -- 13b: a session-bound token counts only while its session exists, belongs to this user and is not
    -- past its not_after. A session_id that is not a uuid string is refused (fail closed).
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

  -- The linked person with access, unless the auth user is banned now (13c).
  return (select p.id from public.people p
          where p.auth_user_id = v_user
            and auth_hooks.person_has_access(p.id)
            and not exists (
              select 1 from auth.users u
              where u.id = v_user                    -- primary key lookup
                and u.banned_until > pg_catalog.now()));
end $$;

comment on function public.current_person_id() is
  'The signed-in person''s id, or null when signed out, not linked, or without access (exited, or exit_on passed in IST; auth_hooks.person_has_access). A token that carries a session_id counts only while auth.sessions still has that session for the same user and its not_after has not passed (P1-T06r). A banned auth user (banned_until in the future) gets null, with or without a session_id (P1-T06s).';

-- Grants exactly as 13_auth_hook and 13b left them.
revoke all on function public.current_person_id() from public, anon;
grant execute on function public.current_person_id() to authenticated, service_role;
