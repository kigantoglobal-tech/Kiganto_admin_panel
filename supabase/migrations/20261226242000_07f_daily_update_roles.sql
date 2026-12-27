-- P5 loose ends C (5): who writes daily updates. docs/04 §3 gives the Portal Admin none, and /updates refuses that role;
-- but its role profile asked for one, so "Daily update missing" was raised for somebody who has nowhere to write it. The
-- page was right. Everything that asks who owes an update (the board, the reminder, the alert, the home, KPI TL-04) reads
-- people.daily_update_required, so that column is never true for such a role, and nobody in it writes an update past
-- the page.
create function private.writes_daily_updates(p_role public.app_role) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select p_role is distinct from 'portal_admin';
$$;
comment on function private.writes_daily_updates(public.app_role) is
  'P5 loose ends C (docs/04 §3 "Daily updates"): the roles that may write one. The Founder and the Business Head may and need not (Q-12); the Portal Admin does not.';
revoke all on function private.writes_daily_updates(public.app_role) from public, anon;
grant execute on function private.writes_daily_updates(public.app_role) to authenticated, service_role;

-- After the guards and the role profile's defaults (people_20...), for every writer: a file, HR's form, a role change.
create function private.no_update_from_this_role() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not private.writes_daily_updates(new.role) then
    new.daily_update_required := false;
  end if;
  return new;
end $$;
comment on function private.no_update_from_this_role() is
  'P5 loose ends C: a role that writes no daily updates never owes one, on a person and in a role profile.';
revoke all on function private.no_update_from_this_role() from public, anon, authenticated, service_role;
create trigger people_90_update_owed before insert or update of role, daily_update_required on public.people
  for each row when (new.daily_update_required) execute function private.no_update_from_this_role();
create trigger role_profiles_90_update_owed before insert or update of role, daily_update_required on public.role_profiles
  for each row when (new.daily_update_required) execute function private.no_update_from_this_role();

update public.role_profiles set daily_update_required = false,
  get_started_steps = coalesce((select jsonb_agg(s order by n) from jsonb_array_elements(get_started_steps) with ordinality x(s, n)
                                where s ->> 'code' <> 'first_update'), '[]')
where not private.writes_daily_updates(role);
update public.people set daily_update_required = false where not private.writes_daily_updates(role) and daily_update_required;
update public.person_setup_steps s set required = false, skipped_reason = 'This role writes no daily updates.'
from public.people p where p.id = s.person_id and not private.writes_daily_updates(p.role)
  and s.step_code = 'first_update' and s.done_at is null and s.skipped_reason is null;

-- What somebody wrote before they got such a role stays theirs to read.
alter policy daily_updates_insert on public.daily_updates
  with check (person_id = (select public.current_person_id()) and private.writes_daily_updates((select public.my_role())));
alter policy daily_updates_update on public.daily_updates
  using (person_id = (select public.current_person_id()) and private.writes_daily_updates((select public.my_role())))
  with check (person_id = (select public.current_person_id()) and private.writes_daily_updates((select public.my_role())));
