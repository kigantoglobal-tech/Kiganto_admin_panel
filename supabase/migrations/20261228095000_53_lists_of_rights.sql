-- P5-FIX: one call for a list of rows, where a page asked the same question once for each (P5-DESIGN-review-web, speed).
--
--   can_edit_brands_work   /agency/content: the posts whose brand the person works on
--   tech_projects_rights   /tech and /ai: which buttons a row has
--   onboarding_progress    /sales: how far the checklist of each deal in onboarding is
--
-- Each runs as the caller and asks the function for one record, so it can say nothing else than that one does. At most
-- 200 records a call: more is an error, never a shorter answer.
create function private.at_most(p_ids uuid[], p_most int) returns setof uuid
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
begin
  if cardinality(p_ids) > p_most then
    raise exception using errcode = '22023', message = format('At most %s records in one call.', p_most);
  end if;
  return query select distinct x from unnest(p_ids) x where x is not null;
end $$;
comment on function private.at_most(uuid[], int) is 'P5-FIX: the ids of a list, each once; an error when there are more than p_most.';

create function public.can_edit_brands_work(p_brand_ids uuid[], p_department_code text) returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp as $$
  select x from private.at_most(p_brand_ids, 200) x where public.can_edit_brand_work(x, p_department_code);
$$;
comment on function public.can_edit_brands_work(uuid[], text) is
  'P5-FIX: of these brands (at most 200) the ones whose work of this department the caller writes: public.can_edit_brand_work for each.';

create function public.tech_projects_rights(p_project_ids uuid[])
  returns table (project_id uuid, can_edit boolean, can_work boolean, can_lead boolean, can_accept boolean, can_decide boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select x, r.can_edit, r.can_work, r.can_lead, r.can_accept, r.can_decide
  from private.at_most(p_project_ids, 200) x cross join lateral public.tech_project_rights(x) r;
$$;
comment on function public.tech_projects_rights(uuid[]) is
  'P5-FIX: public.tech_project_rights for each of these projects (at most 200); no row for one the caller cannot open.';

create function public.onboarding_progress(p_opportunity_ids uuid[]) returns table (opportunity_id uuid, done int, total int)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select x, (count(*) filter (where c.status <> 'pending'))::int, count(*)::int
  from private.at_most(p_opportunity_ids, 200) x cross join lateral public.onboarding_checklist(x) c
  group by x;
$$;
comment on function public.onboarding_progress(uuid[]) is
  'P5-FIX: of these deals (at most 200) how many items of the onboarding checklist are settled, and how many there are, as public.onboarding_checklist has them; no row for a deal without one, or whose brand the caller cannot open.';

revoke all on function private.at_most(uuid[], int), public.can_edit_brands_work(uuid[], text), public.tech_projects_rights(uuid[]),
  public.onboarding_progress(uuid[]) from public, anon, authenticated, service_role;
grant execute on function private.at_most(uuid[], int), public.can_edit_brands_work(uuid[], text), public.tech_projects_rights(uuid[]),
  public.onboarding_progress(uuid[]) to authenticated;
