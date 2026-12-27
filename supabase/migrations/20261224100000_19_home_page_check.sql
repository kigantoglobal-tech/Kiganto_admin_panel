-- P1-T19: role home pages. From P1-T04b security round 2, R2-L3: the two role_profiles columns that
-- become places in the app are checked by the database before any page reads them.
--
-- home_page    the home layout of the role: "home/<layout>", lower-case letters and underscores only
--              (the seeded values are home/<app_role>, spec.py role_profile_rows). The web app maps it
--              to a home component; it is never used as a URL.
-- get_started_steps
--              an array of step objects (spec: [{code, label, link_path, required, due_working_days}]);
--              every step's link_path is a path inside the app: it starts with one "/", never "//",
--              has no scheme (javascript:, data:, https: and the like cannot appear in front of the
--              first "/"), no backslash (browsers read "/\x" as "//x"), no white space or control
--              character (browsers drop tabs and new lines, so "/<tab>/x" becomes "//x"), and only
--              URL path, query and fragment characters. "javascript:" is refused anywhere in it.
--
-- No column type, default or nullability changes, so spec/spec.py is unchanged (G-03): these are
-- checks on values the spec already describes. Inline expressions only (no helper function), so the
-- checks need no grant and run the same for every writer (Founder, Business Head, HR, Portal Admin).
-- Both are added NOT VALID and then validated, so a bad stored value fails this migration loudly.

alter table public.role_profiles
  add constraint role_profiles_home_page_check
  check (home_page ~ '^home/[a-z_]+$') not valid;
alter table public.role_profiles validate constraint role_profiles_home_page_check;

alter table public.role_profiles
  add constraint role_profiles_get_started_steps_check
  check (
    jsonb_typeof(get_started_steps) = 'array'
    -- every step is an object whose link_path is a string (lax mode: a missing key gives an empty
    -- sequence, which is not "string"; .type() never unwraps an array)
    and not jsonb_path_exists(get_started_steps,
      '$[*] ? (@.type() != "object" || !(@.link_path.type() == "string"))')
    -- one "/" first, then only path, query and fragment characters (no backslash, space or control)
    and not jsonb_path_exists(get_started_steps,
      '$[*] ? (!(@.link_path like_regex "^/[A-Za-z0-9._~&+,;=:@%?#/-]*$"))')
    -- never "//" (another host), never javascript:
    and not jsonb_path_exists(get_started_steps,
      '$[*] ? (@.link_path like_regex "//" || @.link_path like_regex "javascript:" flag "i")')
  ) not valid;
alter table public.role_profiles validate constraint role_profiles_get_started_steps_check;

comment on constraint role_profiles_home_page_check on public.role_profiles is
  'P1-T19 (P1-T04b security R2-L3): home_page is home/<layout>, lower-case letters and underscores.';
comment on constraint role_profiles_get_started_steps_check on public.role_profiles is
  'P1-T19 (P1-T04b security R2-L3): get_started_steps is an array of objects whose link_path is an app path (one leading "/", no "//", no scheme, no backslash or white space, no javascript:).';
