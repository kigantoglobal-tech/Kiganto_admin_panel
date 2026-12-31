-- P5 L3 (tools/briefs_this_pc/look-home-kpis.md §3a and §3b): the numbers the homes of the prototype show and the panel did
-- not count, each a tile of private.home_facts, so that it opens its list like every other number (docs/02 F19).
-- No table, column or policy changes, and nobody reads more than before: the counts are the caller's own reading (RLS).
--
--   my-blocked      blocked tasks of mine                          everybody
--   my-review       work I can review now                          whoever may decide a task
--   scope-open, scope-overdue, scope-blocked   tasks of my scope   the heads and the Team Lead (blocked: also the two)
--   scope-brands    brands I can open that have not left           whoever works with brands
--   scope-alerts    open alerts I can open, by severity            everybody (the Portal Admin: integration alerts)
--   decisions-open  open decisions I can open                      who raises or decides them
--   brands-active   active client brands, each once                Founder, Business Head
--   spend-today     what the ad accounts spent today, in paise     Founder, Business Head
--   unit-people     people by branch                               Founder, Business Head
--   people-mapped   people with and without a sign-in              Portal Admin
--
-- Beside them, without a change of meaning: a review is decided for all tasks at once instead of one by one, and the two
-- functions of the ad accounts ask what the caller reads once per call, by the sets the policies use (41_read_speed).

create function pg_temp.patch_l3(p_fn regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    v_old := replace(p_pairs[i], chr(13), '');
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 L3: "%" was not found once in %', v_old, p_fn;
    end if;
    v_def := replace(v_def, v_old, replace(p_pairs[i + 1], chr(13), ''));
  end loop;
  execute v_def;
end $$;

-- ---- Who has which ----------------------------------------------------------------------------------------------------
select pg_temp.patch_l3('private.home_tiles()',
$a$('talent', '{talent}'), ('finance', '{finance}'), ('admin', '{portal_admin}'))$a$,
$b$('talent', '{talent}'), ('finance', '{finance}'), ('admin', '{portal_admin}'),
    ('scoped', '{digital_marketing_head,operations_head,team_lead}'),
    ('reviews', '{founder,business_head,digital_marketing_head,operations_head,account_manager,team_lead,employee}'),
    ('on_brands', '{digital_marketing_head,operations_head,sales_head,sales_ops,account_manager,team_lead,employee}'),
    ('decides', '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead}'))$b$,
$a$    ('people-setup', 'admin', null, null)
$a$,
$b$    ('people-setup', 'admin', null, null),
    -- the figures at the top of a home (P5 L3)
    ('my-blocked', 'all', null, null), ('my-review', 'reviews', null, null), ('scope-open', 'scoped', null, null),
    ('scope-overdue', 'scoped', null, null), ('scope-blocked', 'team', null, null), ('scope-brands', 'on_brands', null, null),
    ('scope-alerts', 'all', null, null), ('decisions-open', 'decides', null, null), ('brands-active', 'top', null, null),
    ('spend-today', 'top', null, 'amount'), ('unit-people', 'top', null, null), ('people-mapped', 'admin', null, null)
$b$);

-- ---- Work I can review ------------------------------------------------------------------------------------------------
-- The task part of private.home_waiting, on its own because the figures need it without the rest. It is what
-- public.can_write_task answers to an approval that changes nothing else, and work_tasks_flow; written for all tasks at once,
-- because that function works out the caller's departments anew for every task (4 ms each). 06_home tries every task as every
-- role, so a rule that changes there fails here.
create function private.home_task_reviews() returns table (id uuid, waits_since timestamptz, assignee_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  me uuid := public.current_person_id();
  v_top boolean := coalesce(public.is_top(), false);
  v_role public.app_role := public.my_role();
  v_for uuid[];
  v_departments uuid[] := '{}';
begin
  -- work_tasks_flow: sales, HR, Talent and Finance decide no task, also when one names them (D9, D13).
  if me is null or v_role not in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee') then
    return;
  end if;
  v_for := me || array(select distinct d.from_person_id from public.delegations d where d.to_person_id = me and public.delegated_to_me(d.from_person_id, 'approvals'));
  if v_role in ('digital_marketing_head', 'operations_head', 'team_lead') then
    v_departments := private.work_department_ids();
  end if;
  return query
  select t.id, coalesce(t.submitted_at, t.updated_at), t.assignee_id
  from (select x.* from public.tasks x
        where x.status in ('submitted', 'under_review') and (x.reviewer_id is null or x.reviewer_id = any (v_for))
        offset 0) t
  where (v_top or t.reviewer_id = me or t.department_id = any (v_departments) or (t.brand_id is not null and public.manages_brand(t.brand_id)))
    and (v_top or (t.assignee_id is distinct from me and not public.delegated_to_me(t.assignee_id, 'approvals') and not private.worked_on_task(t.id, me)))
    and (t.unit_id is null or exists (select 1 from public.departments d where d.id = t.department_id and d.unit_id = t.unit_id))
    and (t.project_id is null
         or (public.can_see_project(t.project_id)
             and exists (select 1 from public.projects p where p.id = t.project_id and (p.brand_id is null or p.brand_id is not distinct from t.brand_id))))
    and (t.milestone_id is null or exists (select 1 from public.milestones m where m.id = t.milestone_id and m.project_id is not distinct from t.project_id))
    and public.can_see_task(t.id);
end $$;
comment on function private.home_task_reviews() is
  'P5 L3: the tasks the caller can approve now, for themself or someone they cover for, or that name no reviewer; the rule of public.can_write_task for all tasks at once (06_home compares them).';

select pg_temp.patch_l3('private.home_waiting()',
$a$  v_reviews boolean := public.my_role() in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee');
$a$, '',
$a$  -- tasks_update; and work_tasks_flow: sales, HR, Talent and Finance decide no task, also when one names them (D9, D13).
  select 'task_review', 'task', t.id, coalesce(t.submitted_at, t.updated_at), null, false, t.assignee_id
  from (select x.* from public.tasks x
        where v_reviews and x.status in ('submitted', 'under_review') and (x.reviewer_id is null or x.reviewer_id = any (v_for))
        offset 0) t
  where (private.approves_own(me) or not private.worked_on_task(t.id, me))
    and public.can_write_task(t.id, t.department_id, t.brand_id, t.project_id, t.milestone_id, t.unit_id, t.assignee_id, t.reviewer_id, 'approved', t.first_pass, t.approved_at)
$a$,
$b$  select 'task_review', 'task', t.id, t.waits_since, null, false, t.assignee_id from private.home_task_reviews() t
$b$);

-- ---- The ad accounts: what the caller reads, asked once -----------------------------------------------------------------
select pg_temp.patch_l3('public.ads_accounts(uuid)',
  $a$and public.can_see_brand_work(a.brand_id, 'performance_ads')$a$,
  $b$and ((select private.sees_all_brand_work('performance_ads')) or a.brand_id in (select private.reach_delivery_brands()))$b$);
select pg_temp.patch_l3('public.ads_totals(uuid, uuid, boolean)',
  $a$and public.can_see_brand_work(x.brand_id, 'performance_ads')$a$,
  $b$and ((select private.sees_all_brand_work('performance_ads')) or x.brand_id in (select private.reach_delivery_brands()))$b$);

-- ---- Who has a sign-in ------------------------------------------------------------------------------------------------
-- people.auth_user_id is closed to everybody signed in; this says only whether there is one.
create function private.home_people_mapped() returns table (person_id uuid, mapped boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.auth_user_id is not null from public.people p
  where (select public.my_role()) = 'portal_admin' and p.employment_status <> 'exited';
$$;
comment on function private.home_people_mapped() is
  'P5 L3: who of the people of today has an account that signs in, for the Portal Admin''s home. Only yes or no.';

-- ---- The tasks of my scope --------------------------------------------------------------------------------------------
-- The scope of the prototype: the Founder and the Business Head all; the heads and the Team Lead the tasks of their
-- departments, and those they have, gave or review. Not every task they can open: a Team Lead also reads what other
-- departments do for a brand of theirs. As the caller, so RLS decides as well.
create function private.home_scope_tasks() returns table (id uuid, key text, status public.task_status, due_at timestamptz, assignee_id uuid)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select t.id, t.key, t.status, t.due_at, t.assignee_id from public.tasks t
  where t.status not in ('approved', 'closed', 'cancelled')
    and ((select public.is_top())
         or ((select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead')
             and (t.department_id in (select private.reach_work_departments())
                  or (select public.current_person_id()) in (t.assignee_id, t.reviewer_id, t.assigned_by))));
$$;
comment on function private.home_scope_tasks() is
  'P5 L3: the open tasks a head or Team Lead answers for: of their departments, or theirs to do, given or reviewed by them; all for the Founder and the Business Head; none for anybody else.';

-- ---- The open alerts, by id ---------------------------------------------------------------------------------------------
-- As private.home_department_alerts (20261228002000), for every department: the policy of alerts is then asked about these
-- few one by one, and does not first work out every task, remark and blocker the caller can read. It decides as before.
create function private.home_open_alerts() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 100 as $$
  select a.id from public.alerts a where a.state in ('open', 'acknowledged', 'snoozed') and (select public.current_person_id()) is not null;
$$;
comment on function private.home_open_alerts() is
  'P5 L3: the ids of all open alerts, also of those the caller may not read: ids only, for a statement that then asks the policy of alerts about each (home tile scope-alerts).';

-- ---- What each counts -------------------------------------------------------------------------------------------------
select pg_temp.patch_l3('private.home_facts(text)',
$a$  end case;
$a$,
$b$
    -- ---- the figures at the top of a home (P5 L3) ----
    when 'my-blocked' then
      return query
      select null::text, 'task'::text, t.id, t.due_at, null::bigint, false, t.blocked_needed_from
      from public.tasks t where t.assignee_id = me and t.status = 'blocked';
    when 'my-review' then
      return query
      select null::text, 'task'::text, w.id, w.waits_since, null::bigint, false, w.assignee_id from private.home_task_reviews() w;
    when 'scope-open', 'scope-overdue', 'scope-blocked' then
      return query
      select null::text, 'task'::text, t.id, t.due_at, null::bigint, false, t.assignee_id
      from private.home_scope_tasks() t
      where case p_tile when 'scope-blocked' then t.status = 'blocked' when 'scope-overdue' then t.due_at < now() else true end;
    -- Every brand on /brands that has not left, our own too: the cards open its accounts.
    when 'scope-brands' then
      return query
      select null::text, 'brand'::text, b.id, null::timestamptz, null::bigint, false, b.account_manager_id
      from public.brands b where b.status <> 'churned';
    when 'scope-alerts' then
      return query
      select a.severity::text, 'alert'::text, a.id, a.first_seen_at, null::bigint, false, a.owner_id
      from public.alerts a where a.id = any (array(select private.home_open_alerts())) and a.state in ('open', 'acknowledged', 'snoozed');
    when 'decisions-open' then
      return query
      select case when d.required_by < v_today then 'late' else 'open' end, 'decision'::text, d.id, d.required_by::timestamp at time zone v_zone,
             null::bigint, false, d.owner_id
      from public.decisions d where d.status = 'open';
    -- The brands of the unit cards (unit-brands), each once.
    when 'brands-active' then
      return query
      select null::text, 'brand'::text, b.id, null::timestamptz, null::bigint, false, b.account_manager_id
      from public.brands b where b.kind = 'client' and b.status in ('active', 'notice');
    -- By the one definition of the Ads pages (public.ads_accounts). Only a reading of the last 3 hours is added up; every
    -- other account is missing and says why, so the sum is never smaller without a word (G-10).
    when 'spend-today' then
      return query
      select x.key, 'ad_account'::text, x.id, x.spend_at, case when x.key = 'read' then x.spend_today end, x.key <> 'read', x.owner_id
      from (select a.id, a.owner_id, s.spend_at, s.spend_today,
                   case when a.connection_status <> 'connected' then 'not_connected' when a.currency is distinct from 'INR' then 'other_currency'
                        when s.spend_today is null or not s.fresh then 'not_read' else 'read' end as key
            from public.ads_accounts() s join public.ad_accounts a on a.id = s.ad_account_id join public.brands b on b.id = a.brand_id
            where a.archived_at is null and b.status <> 'churned') x;
    -- By the branch of their department; 'other' is Management, Shared functions and whoever has no department yet.
    when 'unit-people' then
      return query
      select case when u.code in ('agency', 'studio', 'ai_studio', 'tech') then u.code else 'other' end, 'person'::text, p.id, null::timestamptz,
             null::bigint, false, p.manager_id
      from public.people p left join public.departments d on d.id = p.department_id left join public.business_units u on u.id = d.unit_id
      where p.employment_status <> 'exited';
    when 'people-mapped' then
      return query
      select case when m.mapped then 'mapped' else 'not_mapped' end, 'person'::text, p.id, p.joined_on::timestamp at time zone v_zone,
             null::bigint, false, null::uuid
      from private.home_people_mapped() m join public.people p on p.id = m.person_id;
  end case;
$b$);

-- ---- A list of the home opened a page that does not exist -------------------------------------------------------------
-- kpi.record_card gives the page of a blocker, a handoff and a meeting itself since 20261227091000; the home still
-- added the id once more ("/calendar/<id>/<id>").
select pg_temp.patch_l3('private.home_card(text, uuid, text)',
$a$      if p_type in ('blocker', 'handoff', 'meeting') and path is not null then
        path := path || '/' || p_id;
      elsif p_type = 'client_report'$a$,
$b$      if p_type = 'client_report'$b$);

-- ---- The rows of a list -----------------------------------------------------------------------------------------------
-- As before, but the alerts of a page are read together: private.home_card reads one at a time, and the policy of alerts
-- works out what the caller may open anew for each statement.
create or replace function private.home_rows(p_facts private.home_fact[], p_tile text, p_sort text, p_from int, p_limit int) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with page as materialized (
    select f.*, row_number() over (order by case when p_sort = 'amount' then f.amount end desc nulls last, case when p_sort = 'newest' then f.at end desc nulls last,
                                         f.at asc nulls last, f.record_id, f.key) as pos
    from unnest(p_facts) f
    order by pos offset p_from limit p_limit),
  alert as materialized (
    select a.id, a.title as label, a.link_path || coalesce(case when a.link_path like '%?%' then '&' else '?' end || nullif(ltrim(a.link_query, '?'), ''), '') as path
    from public.alerts a where a.id = any (array(select page.record_id from page where page.record_type = 'alert')))
  select coalesce(jsonb_agg(jsonb_build_object('type', x.record_type, 'id', x.record_id, 'key', x.key, 'at', x.at, 'amount', x.amount,
                    'missing', x.missing, 'who', coalesce(p.display_name, p.full_name), 'label', c.label, 'path', c.path) order by x.pos), '[]')
  from page x
  left join lateral (select a.label, a.path from alert a where x.record_type = 'alert' and a.id = x.record_id
                     union all select h.label, h.path from private.home_card(x.record_type, x.record_id, p_tile) h where x.record_type <> 'alert') c on true
  left join public.people p on p.id = x.person_id;
$$;

revoke all on function private.home_task_reviews(), private.home_people_mapped(), private.home_open_alerts(), private.home_scope_tasks() from public, anon, service_role;
grant execute on function private.home_task_reviews(), private.home_people_mapped(), private.home_open_alerts(), private.home_scope_tasks() to authenticated;
