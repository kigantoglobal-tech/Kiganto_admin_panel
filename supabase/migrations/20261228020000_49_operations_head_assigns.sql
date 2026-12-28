-- P5 assign (user decision, 28 Dec 2026, on top of Q-35; docs/04 §3 notes 4 and 23): the Operations Head chooses which people work
-- on which client in every unit that works for clients (Agency, Studio, AI Studio, Tech), by role. A Team Lead does it for their
-- own department, as before.
--
--   * One line in private.brand_member_scope(), which both policies of brand_members, their plain-words trigger, the upload of
--     brand_members.csv and a hand-over ask: the units of private.operations_unit_ids() (active, not Management or Shared
--     functions). The units they head stay in it.
--   * Every limit stays (public.can_edit_brand_members): the person and a live contract line of the brand in the same unit, never
--     themselves, never the Founder or the Business Head, never as account_manager. No brand is added or changed.
--   * The scope asks for the caller's own role. Whoever covers for an Operations Head gets nothing from it, as before; nor does a
--     grant give anybody a scope.
--   * public.brand_team_choices(brand) answers the brand page with that same rule: whom the caller may put on the brand, and whose
--     time on it they may end. It gives no right.
create function pg_temp.patch_p5_assign(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'P5 assign: "%" was not found once in %', v_old, p_fn;
  end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end $$;

do $$
begin
  perform pg_temp.patch_p5_assign('private.brand_member_scope()'::regprocedure, '                  select u.id from public.business_units u where u.head_person_id = me.id
                  union
', '                  select u.id from public.business_units u where u.head_person_id = me.id
                  union
                  select unnest(private.operations_unit_ids()) where me.role = ''operations_head''  -- by role (28 Dec 2026)
                  union
');
end $$;
comment on function private.brand_member_scope() is
  'P1-T24 round 2, P5 assign: the units (DMH, Operations Head: headed, plus home unless management; the Operations Head also every unit that works for clients) or departments (Team Lead: home plus led) in which the caller may assign people to brands. Never grants or delegations.';
comment on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) is
  'P1-T24 (user decision 2026-12-24; round 2), P5 assign (user decision 2026-12-28): who writes this brand_members row: can_edit_brand (Founder, Business Head, Head of Sales, the brand''s AM); the Operations Head for a person of any unit that works for clients, the DMH for a person of a unit they head (or their home unit, never management), on a brand with a live contract line of that same unit; the Team Lead for a person of its home or led department, for that department, on a brand with a live line of it. Never themselves, never the Founder or Business Head, never as account_manager; never through grants or delegations.';

-- What the brand page offers. Invoker: people and memberships are read through their own policies.
create function public.brand_team_choices(p_brand_id uuid) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(p.id) from public.people p
                        where p.employment_status <> 'exited'
                          and public.can_edit_brand_members(p_brand_id, p.id, p.department_id, 'executor')
                          and not exists (select 1 from public.brand_members m   -- once at a time for their department
                                          where m.brand_id = p_brand_id and m.person_id = p.id and m.to_date is null
                                            and m.department_id is not distinct from p.department_id)), '[]'),
    'members', coalesce((select jsonb_agg(m.id) from public.brand_members m
                         where m.brand_id = p_brand_id
                           and public.can_edit_brand_members(m.brand_id, m.person_id, m.department_id, m.role_on_brand)), '[]'));
$$;
comment on function public.brand_team_choices(uuid) is
  'P5 assign: for the brand page: people the caller may put on the brand, for their own department, and the memberships they may end. The same rule as the policies of brand_members; no right of its own.';
revoke all on function public.brand_team_choices(uuid) from public, anon;
grant execute on function public.brand_team_choices(uuid) to authenticated;
