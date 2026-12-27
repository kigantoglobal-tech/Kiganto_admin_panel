-- P5 speed (H-1 of orchestration/reports/P5-T01-security-web.md): the pages stay quick as the data grows. Who may read what
-- does not change by one row; supabase/tests/rls/91_read_speed.test.sql holds every policy of this file to the function per
-- row it replaces, for all roles and the odd cases. Measured with supabase/perf/93_volume.sql and 94_page_statements.sql.
--
--   A  What the caller reaches, worked out once per statement (as 02c and 02d do for tasks, brands and projects)
--   B  Read policies that compare with it
--   C  Records that hang on another record: the parent is asked under its own read policy
--   D  Alerts and remarks, whose record is of many kinds
--   E  A view and functions that asked once per row: contract_services_public, daily_update_board, home_blockers, home_waiting,
--      can_write_task, my_alerts
--   F  Indexes
--
-- How to write one: a set that does not depend on the row stands as `x in (select private.f())`, which Postgres builds once.
-- A parent with many rows stands as `exists (select 1 from public.parent p where p.id = child.parent_id)`: one look by key, under
-- the parent's own policy, so the child cannot say something else than the parent. A function of the row comes last and only
-- where no set can say it. Write rights (insert, update) are untouched, and so are the functions per row: the write rules,
-- can_see_record and the tests use them.

-- Changes lines of a function where it stands; a line that is not found stops the migration. A name of its own: a real install runs
-- all migrations in one session, where the pg_temp.patch of earlier ones still exists.
create function pg_temp.patch_speed(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := replace(pg_get_functiondef(p_fn), chr(13), '');
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if strpos(v, replace(p_lines[i], chr(13), '')) = 0 then
      raise exception 'P5 speed: % does not contain: %', p_fn, p_lines[i];
    end if;
    v := replace(v, replace(p_lines[i], chr(13), ''), replace(p_lines[i + 1], chr(13), ''));
  end loop;
  execute v;
end $fn$;

-- =====================================================================================================
-- A. Sets, once per statement
-- =====================================================================================================
-- Each is a definer function without knowledge of the row, from the same building blocks as the function per row it stands
-- for. It returns only what the caller may read anyway, and nothing to somebody signed out. Inside such a function a set stands
-- as `= any (array(select ..))`: as a lone `in (select ..)` it becomes a join, which may work the set out again for each row. (`(x in (select ..)) is true` inside an exists is for the same.)

-- can_see_brand_work(brand, code), the part that holds for every brand; the rest is reach_delivery_brands.
create function private.sees_all_brand_work(p_department_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head')
        or exists (select 1 from public.departments d where d.code = p_department_code and d.id = any (private.work_department_ids()))
    from private.me() me), false);
$$;
comment on function private.sees_all_brand_work(text) is
  'P5 speed: whether the caller reads this kind of work of every brand. can_see_brand_work(brand, code) = this, or the brand is in reach_delivery_brands.';

-- manages_brand(brand).
create function private.reach_managed_brands() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 20 as $$
  select b.id from public.brands b join private.me() me on b.account_manager_id = me.id where me.role = 'account_manager';
$$;
comment on function private.reach_managed_brands() is 'P5 speed: the brands the caller manages as their Account Manager (manages_brand).';

-- department_ids(true): the home department, granted, led and covered ones.
create function private.reach_home_departments() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 5 as $$
  select unnest(private.department_ids(true));
$$;
comment on function private.reach_home_departments() is 'P5 speed: my_department_ids() as a set.';

-- can_see_contract_services(contract): its lines are read by more people than the contract itself.
create function private.reach_service_contracts() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 100 as $$
  select c.id from public.contracts c
  where (select public.my_role()) <> 'sales_ops' and c.brand_id = any (array(select private.home_brands()));
$$;
comment on function private.reach_service_contracts() is 'P5 speed: the contracts whose service lines the caller reads (can_see_contract_services).';

-- can_see_sow_row(sow, ..), the part that comes from its lines.
create function private.reach_sows_by_line() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  with me as materialized (
    select m.id, m.role, private.department_ids(m.role = 'team_lead') as departments,
           private.unit_ids(m.role in ('digital_marketing_head', 'operations_head')) as units
    from private.me() m where m.role not in ('sales_exec', 'sales_ops'))
  select distinct si.sow_id
  from me cross join public.sow_items si left join public.services sv on sv.id = si.service_id
  where si.archived_at is null
    and ((si.owner_person_id = me.id and me.role in ('team_lead', 'employee'))
         or si.owner_department_id = any (me.departments) or sv.department_id = any (me.departments) or sv.unit_id = any (me.units));
$$;
comment on function private.reach_sows_by_line() is 'P5 speed: the SOWs with a line that is the caller''s, or their department''s or unit''s (can_see_sow_row).';

-- can_see_meeting_row(meeting, ..), the part that comes from who takes part.
create function private.reach_line_meetings() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 200 as $$
  select distinct mp.meeting_id from public.meeting_participants mp
  where mp.removed_at is null and mp.person_id = any (array(select private.reach_line_people()));
$$;
comment on function private.reach_line_meetings() is 'P5 speed: the meetings the caller, or somebody below them, takes part in (can_see_meeting_row).';

-- can_see_creator(creator), for somebody who does not read the whole pool.
create function private.reach_campaign_creators() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  select distinct cc.creator_id
  from public.campaign_creators cc join public.influencer_campaigns ic on ic.id = cc.campaign_id
  where (select private.sees_all_brand_work('influencer')) or ic.brand_id in (select private.reach_delivery_brands());
$$;
comment on function private.reach_campaign_creators() is 'P5 speed: the creators in a campaign the caller reads (can_see_creator).';

-- can_see_page(page): sixteen pages, each asked once.
create function private.reach_pages() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 16 as $$
  select p.page_key from threads.pages() p where public.can_see_page(p.page_key);
$$;
comment on function private.reach_pages() is 'P5 speed: the page keys whose remarks the caller reads (can_see_page).';

-- can_see_kpi_scope(type, id) without its first line: the Founder, the Business Head and HR open every scorecard.
create function private.reach_scorecards() returns table (scope_type text, scope_id uuid)
  language sql stable security definer set search_path = public, pg_temp rows 100 as $$
  select 'person', l.id from private.reach_line_people() l (id)
  union
  select 'department', w.id from private.reach_work_departments() w (id)
  union
  select 'department', d.id from public.departments d join private.me() me on d.lead_person_id = me.id
  where me.role in ('digital_marketing_head', 'operations_head', 'sales_head')
  union
  select 'unit', u.id from private.reach_work_units() u (id);
$$;
comment on function private.reach_scorecards() is
  'P5 speed: the scorecards the caller opens because of who works for them (can_see_kpi_scope); the Founder, the Business Head and HR open all.';

-- The KPIs HR does not see: those made of money (can_see_kpi, docs/04 section 3 note 9).
create function private.reach_no_money_kpis() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 20 as $$
  select x.code from (select d.code from public.kpi_definitions d where d.unit = 'inr' union select unnest('{ADS-02,ADS-05}'::text[])) x
  where (select public.my_role()) = 'hr';
$$;
comment on function private.reach_no_money_kpis() is 'P5 speed: the KPIs hidden from the caller: for HR those made of money, for anybody else none (can_see_kpi).';

-- delegated_to_me(person, what).
create function private.covered_by_me(p_what text) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 5 as $$
  select d.from_person_id from public.delegations d
  where d.to_person_id = (select me.id from private.me() me) and private.today() between d.starts_on and d.ends_on
    and p_what = any (coalesce(d.covers, '{}'::text[]));
$$;
comment on function private.covered_by_me(text) is 'P5 speed: whom the caller covers today for this (delegated_to_me).';

-- ---- alerts ------------------------------------------------------------------------------------------
-- can_see_alert_for(owner, rule), the part for the Portal Admin.
create function private.reach_alert_rules() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 3 as $$
  select unnest(private.integration_alert_rules()) where (select public.my_role()) = 'portal_admin';
$$;
comment on function private.reach_alert_rules() is 'P5 speed: the alert rules every alert of which the Portal Admin reads (can_see_alert_for).';

-- alerts.ladder(code) of every rule, with one reading of the registries instead of one for each rule.
create function alerts.ladders() returns table (code text, ladder jsonb)
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  select r.code, coalesce(case when jsonb_typeof(r.escalation) = 'array' then r.escalation end, alerts.resolve_ladder(r.code, x.ladder), '[]'::jsonb)
  from public.alert_rules r left join alerts.rules() x on x.code = r.code;
$$;
comment on function alerts.ladders() is 'P5 speed: alerts.ladder(code) of every rule at once.';
revoke all on function alerts.ladders() from public, anon, authenticated, service_role;

-- can_see_alert_reached(rule, owner, department, level) in two sets. The first: '<rule>:<level>:<kind>', where a step up to that
-- level names the caller's role ('role': whoever owns the alert), names it for owners of one role only ('owner': the one case
-- left to the function), or names a place above the owner ('manager', 'team_lead', 'unit_head').
create function private.reach_alert_steps() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  select distinct r.code || ':' || l.level || ':' || k.kind
  from private.me() me
  cross join alerts.ladders() r
  cross join lateral jsonb_array_elements(r.ladder) s (step)
  cross join generate_series(1, 3) l (level)
  cross join lateral jsonb_array_elements_text(s.step -> 'to') t (target)
  cross join lateral (
    select case when s.step ? 'owner_role' then case when t.target in ('manager', 'team_lead', 'unit_head', me.role::text) then 'owner' end
                when t.target in ('manager', 'team_lead', 'unit_head') then t.target
                when t.target = me.role::text
                     and me.role in ('operations_head', 'digital_marketing_head', 'sales_head', 'hr', 'business_head', 'founder') then 'role' end as kind) k
  where (s.step ->> 'level')::int <= l.level and k.kind is not null;
$$;
comment on function private.reach_alert_steps() is
  'P5 speed: the rules and levels of escalation that reach the caller by role (role), for owners of one role only (owner), or by a place above the owner (manager, team_lead, unit_head).';
-- The second: '<place>:<owner>:<department of the alert, or nothing>' where the caller holds that place, as alerts.targets finds
-- it: of the alert's department, or the owner's; the owner's own manager when the owner holds the place, or no Team Lead is named.
create function private.reach_alert_posts() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 200 as $$
  with me as materialized (select public.current_person_id() as id)
  select x.kind || ':' || o.id || ':' || coalesce(p.id::text, '')
  from me
  cross join public.people o
  cross join (select d.id, d.lead_person_id, d.unit_id from public.departments d union all select null, null, null) p
  left join public.departments od on od.id = o.department_id
  left join public.business_units u on u.id = coalesce(case when p.id is not null then p.unit_id else od.unit_id end, o.unit_id)
  cross join lateral (values
    ('manager', o.manager_id),
    ('team_lead', coalesce(nullif(coalesce(p.lead_person_id, od.lead_person_id), o.id), o.manager_id)),
    ('unit_head', case when u.head_person_id = o.id then o.manager_id else u.head_person_id end)) x (kind, person)
  where x.person = me.id and o.id <> me.id;
$$;
comment on function private.reach_alert_posts() is
  'P5 speed: for whose alerts the caller is the manager, the Team Lead or the unit head that a step of the ladder names (alerts.targets).';

-- can_see_thread_record('alert', id): the threads policy cannot ask the alerts policy, which asks the threads policy. All alerts,
-- not only those with a remark: the first remark on one must see itself (insert .. returning).
create function private.reach_alerts_for_remarks() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  select a.id
  from public.alerts a
  where (select public.my_role()) in ('founder', 'business_head')
     or a.owner_id in (select private.reach_line_people())
     or a.rule_code in (select private.reach_alert_rules())
     or (a.escalation_level > 0
         and ((coalesce(a.rule_owner_id, a.owner_id) <> (select public.current_person_id())
           and a.rule_code || ':' || a.escalation_level || ':role' in (select private.reach_alert_steps()))
          or exists (select 1 from unnest('{manager,team_lead,unit_head}'::text[]) k (kind)
                     where (a.rule_code || ':' || a.escalation_level || ':' || k.kind in (select private.reach_alert_steps())) is true
                       and (k.kind || ':' || coalesce(a.rule_owner_id, a.owner_id) || ':' || coalesce(a.department_id::text, '') in (select private.reach_alert_posts())) is true)
          or (a.rule_code || ':' || a.escalation_level || ':owner' in (select private.reach_alert_steps())
              and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id), a.department_id, a.escalation_level)))
         and not alerts.record_is_restricted(a.record_type, a.record_id));
$$;
comment on function private.reach_alerts_for_remarks() is 'P5 speed: the alerts whose remarks the caller reads (can_see_thread_record).';

revoke all on function private.covered_by_me(text), private.sees_all_brand_work(text), private.reach_managed_brands(), private.reach_home_departments(),
  private.reach_service_contracts(), private.reach_sows_by_line(), private.reach_line_meetings(), private.reach_campaign_creators(),
  private.reach_pages(), private.reach_scorecards(), private.reach_no_money_kpis(), private.reach_alert_rules(),
  private.reach_alert_steps(), private.reach_alert_posts(), private.reach_alerts_for_remarks() from public, anon, authenticated, service_role;
grant execute on function private.covered_by_me(text), private.sees_all_brand_work(text), private.reach_managed_brands(), private.reach_home_departments(),
  private.reach_service_contracts(), private.reach_sows_by_line(), private.reach_line_meetings(), private.reach_campaign_creators(),
  private.reach_pages(), private.reach_scorecards(), private.reach_no_money_kpis(), private.reach_alert_rules(),
  private.reach_alert_steps(), private.reach_alert_posts(), private.reach_alerts_for_remarks() to authenticated, service_role;

-- =====================================================================================================
-- B. Policies from the row's own columns
-- =====================================================================================================
-- Work of a brand: can_see_brand_work(brand_id, code).
alter policy ad_accounts_select on public.ad_accounts using (
  (select private.sees_all_brand_work('performance_ads')) or brand_id in (select private.reach_delivery_brands()));
alter policy social_accounts_select on public.social_accounts using (
  (select private.sees_all_brand_work('social_media')) or brand_id in (select private.reach_delivery_brands()));
alter policy seo_sites_select on public.seo_sites using (
  (select private.sees_all_brand_work('seo')) or brand_id in (select private.reach_delivery_brands()));
alter policy influencer_campaigns_select on public.influencer_campaigns using (
  (select private.sees_all_brand_work('influencer')) or brand_id in (select private.reach_delivery_brands()));
alter policy studio_items_select on public.studio_items using (
  (select private.sees_all_brand_work('studio')) or brand_id in (select private.reach_delivery_brands())
  or (owner_id = (select public.current_person_id())
      and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee')));

-- Money of a brand: can_see_brand_fees(brand_id). The brand has to exist (visible_brands: these roles read all of them), so a write
-- that names another is refused by the policy as before, not by the foreign key.
alter policy contracts_select on public.contracts using (
  ((select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance') and brand_id in (select private.visible_brands()))
  or brand_id in (select private.reach_managed_brands()));
alter policy invoices_select on public.invoices using (
  ((select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance') and brand_id in (select private.visible_brands()))
  or brand_id in (select private.reach_managed_brands()));
alter policy contract_services_select on public.contract_services using (contract_id in (select private.reach_service_contracts()));
alter policy sows_select on public.sows using (
  (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance')
  or ((select public.my_role()) <> 'sales_ops' and brand_id in (select private.visible_brands()))
  or ((select public.my_role()) = 'account_manager' and opportunity_id in (select private.visible_opportunities()))
  or id in (select private.reach_sows_by_line()));

-- Between departments: can_see_handoff_for(from, to, requested_by).
alter policy handoffs_select on public.handoffs using (
  (select public.my_role()) in ('founder', 'business_head', 'operations_head')
  or requested_by in (select private.reach_line_people())
  or from_department_id in (select private.reach_home_departments()) or to_department_id in (select private.reach_home_departments())
  or from_department_id in (select private.reach_work_departments()) or to_department_id in (select private.reach_work_departments()));
-- can_see_department(department_id), or a template for every department.
alter policy task_templates_select on public.task_templates using (
  (select public.my_role()) in ('founder', 'business_head')
  or department_id in (select private.reach_home_departments()) or department_id in (select private.reach_work_departments())
  or (department_id is null and (select public.current_person_id()) is not null));
-- can_see_department_summary(department_id).
alter policy department_summaries_select on public.department_summaries using (
  (select public.my_role()) in ('founder', 'business_head')
  or ((select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead')
      and department_id in (select private.reach_work_departments()))
  or ((select public.my_role()) = 'sales_head' and department_id in (select private.reach_home_departments())));
-- can_see_decision_row(owner_id).
alter policy decisions_select on public.decisions using (
  (select public.my_role()) in ('founder', 'business_head')
  or (owner_id = (select public.current_person_id())
      and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'sales_head', 'account_manager', 'team_lead')));
-- can_see_meeting_row(id, kind, organizer_id).
alter policy meetings_select on public.meetings using (
  (select public.my_role()) in ('founder', 'business_head')
  or ((select public.my_role()) = 'sales_head' and kind = 'client_call')
  or organizer_id in (select private.reach_line_people())
  or id in (select private.reach_line_meetings()));

-- About a person: can_see_person_work(person_id), can_see_person(person_id) and their relatives.
alter policy daily_updates_select on public.daily_updates using (
  (select public.my_role()) in ('founder', 'business_head', 'hr') or person_id in (select private.reach_line_people()));
alter policy leave_requests_select on public.leave_requests using (
  (select public.my_role()) in ('founder', 'business_head', 'hr') or person_id in (select private.reach_line_people()));
alter policy person_setup_steps_select on public.person_setup_steps using (
  (select public.my_role()) in ('founder', 'business_head', 'hr') or person_id in (select private.reach_line_people()));
alter policy employee_onboarding_items_select on public.employee_onboarding_items using (
  (select public.my_role()) in ('founder', 'business_head', 'hr')
  or owner_id = (select public.current_person_id()) or person_id in (select private.reach_line_people())
  or ((select public.my_role()) = 'portal_admin' and category = 'it'));
alter policy performance_reviews_select on public.performance_reviews using (
  case when person_id = (select public.current_person_id()) then status in ('submitted', 'acknowledged')
       else (select public.my_role()) in ('founder', 'business_head', 'hr')
            or (reviewer_id = (select public.current_person_id())
                and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'))
            or person_id in (select private.reach_line_people()) end);
alter policy setup_requests_select on public.setup_requests using (
  (select public.my_role()) in ('founder', 'business_head', 'hr')
  or (approver_id = (select public.current_person_id())
      and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'sales_head', 'account_manager', 'team_lead'))
  or (person_id <> (select public.current_person_id()) and person_id in (select private.reach_line_people())));
alter policy joiner_setups_select on public.joiner_setups using (
  (select public.my_role()) in ('founder', 'business_head', 'hr')
  or (status = 'created' and manager_id = (select public.current_person_id())
      and (select public.my_role()) not in ('sales_exec', 'sales_ops', 'employee', 'portal_admin')));
alter policy work_sheets_select on public.work_sheets using (
  (select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin') or person_id in (select private.reach_line_people()));
-- can_see_requisition(department_id).
alter policy requisitions_select on public.requisitions using (
  (select public.my_role()) in ('founder', 'business_head', 'hr', 'talent')
  or ((select public.my_role()) = 'team_lead' and department_id in (select private.reach_work_departments())));
-- can_see_creator(id).
alter policy creators_select on public.creators using (
  (select public.can_see_influencer_pool()) or id in (select private.reach_campaign_creators()));
-- can_see_kpi(kpi_code, scope_type, scope_id). A target of the whole company has no scope_id.
alter policy kpi_targets_select on public.kpi_targets using (
  ((select public.my_role()) in ('founder', 'business_head', 'hr') or (scope_type, scope_id) in (select s.scope_type, s.scope_id from private.reach_scorecards() s))
  and kpi_code not in (select private.reach_no_money_kpis()));
alter policy kpi_measurements_select on public.kpi_measurements using (
  ((select public.my_role()) in ('founder', 'business_head', 'hr') or (subject_type, subject_id) in (select s.scope_type, s.scope_id from private.reach_scorecards() s))
  and kpi_code not in (select private.reach_no_money_kpis()));

-- =====================================================================================================
-- C. Policies that ask the parent, under the parent's own policy
-- =====================================================================================================
-- Parents of a few hundred rows at most: their visible ids, once per statement (as private.visible_brands, 02d).
create function private.visible_ad_accounts() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$ select x.id from public.ad_accounts x; $$;
create function private.visible_social_accounts() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$ select x.id from public.social_accounts x; $$;
create function private.visible_influencer_campaigns() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$ select x.id from public.influencer_campaigns x; $$;
create function private.visible_competitors() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$ select x.id from public.competitors x; $$;
create function private.visible_requisitions() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$ select x.id from public.requisitions x; $$;
revoke all on function private.visible_ad_accounts(), private.visible_social_accounts(), private.visible_influencer_campaigns(),
  private.visible_competitors(), private.visible_requisitions() from public, anon, authenticated, service_role;
grant execute on function private.visible_ad_accounts(), private.visible_social_accounts(), private.visible_influencer_campaigns(),
  private.visible_competitors(), private.visible_requisitions() to authenticated, service_role;
comment on function private.visible_ad_accounts() is 'P5 speed: ad account ids the caller can select (invoker: ad_accounts_select applies). For child select policies only.';
comment on function private.visible_social_accounts() is 'P5 speed: social account ids the caller can select (invoker). For child select policies only.';
comment on function private.visible_influencer_campaigns() is 'P5 speed: influencer campaign ids the caller can select (invoker). For child select policies only.';
comment on function private.visible_competitors() is 'P5 speed: competitor ids the caller can select (invoker). For child select policies only.';
comment on function private.visible_requisitions() is 'P5 speed: requisition ids the caller can select (invoker). For child select policies only.';

alter policy ad_campaigns_select on public.ad_campaigns using (ad_account_id in (select private.visible_ad_accounts()));
alter policy ad_change_log_select on public.ad_change_log using (ad_account_id in (select private.visible_ad_accounts()));
alter policy ad_metrics_daily_select on public.ad_metrics_daily using (ad_account_id in (select private.visible_ad_accounts()));
alter policy ad_spend_intraday_select on public.ad_spend_intraday using (ad_account_id in (select private.visible_ad_accounts()));
alter policy tracking_checks_select on public.tracking_checks using (ad_account_id in (select private.visible_ad_accounts()));
alter policy ad_creatives_select on public.ad_creatives using (
  ad_account_id in (select private.visible_ad_accounts())
  or exists (select 1 from public.studio_items s where s.id = ad_creatives.studio_item_id));
alter policy social_metrics_daily_select on public.social_metrics_daily using (social_account_id in (select private.visible_social_accounts()));
alter policy campaign_creators_select on public.campaign_creators using (campaign_id in (select private.visible_influencer_campaigns()));
alter policy competitor_snapshots_select on public.competitor_snapshots using (competitor_id in (select private.visible_competitors()));
alter policy candidates_select on public.candidates using (requisition_id in (select private.visible_requisitions()));
alter policy requisition_events_select on public.requisition_events using (requisition_id in (select private.visible_requisitions()));

-- Parents that grow: one look by key.
alter policy candidate_stages_select on public.candidate_stages using (exists (select 1 from public.candidates c where c.id = candidate_stages.candidate_id));
alter policy interviews_select on public.interviews using (exists (select 1 from public.candidates c where c.id = interviews.candidate_id));
alter policy interview_feedback_select on public.interview_feedback using (exists (select 1 from public.interviews i where i.id = interview_feedback.interview_id));
alter policy payments_select on public.payments using (exists (select 1 from public.invoices i where i.id = payments.invoice_id));
alter policy sow_items_select on public.sow_items using (exists (select 1 from public.sows s where s.id = sow_items.sow_id));
alter policy proposal_follow_ups_select on public.proposal_follow_ups using (exists (select 1 from public.proposals p where p.id = proposal_follow_ups.proposal_id));
alter policy meeting_participants_select on public.meeting_participants using (exists (select 1 from public.meetings m where m.id = meeting_participants.meeting_id));
-- can_see_daily_update: the content, so not for HR (daily_updates_select also gives HR the row).
alter policy daily_update_items_select on public.daily_update_items using (
  exists (select 1 from public.daily_updates u where u.id = daily_update_items.daily_update_id
          and ((select public.my_role()) in ('founder', 'business_head') or u.person_id in (select private.reach_line_people()))));
-- can_see_work_sheet and can_see_person: not for the Portal Admin, who reads work_sheets only.
alter policy work_sheet_columns_select on public.work_sheet_columns using (
  exists (select 1 from public.work_sheets w where w.id = work_sheet_columns.work_sheet_id
          and ((select public.my_role()) in ('founder', 'business_head', 'hr') or w.person_id in (select private.reach_line_people()))));
alter policy work_sheet_rows_select on public.work_sheet_rows using (
  ((select public.my_role()) in ('founder', 'business_head', 'hr') or person_id in (select private.reach_line_people()))
  and exists (select 1 from public.work_sheets w where w.id = work_sheet_rows.work_sheet_id
              and ((select public.my_role()) in ('founder', 'business_head', 'hr') or w.person_id in (select private.reach_line_people()))));
-- can_see_content_item_row(brand_id, studio_item_id, owner_id, designer_id).
alter policy content_items_select on public.content_items using (
  (select private.sees_all_brand_work('social_media')) or brand_id in (select private.reach_delivery_brands())
  or ((owner_id = (select public.current_person_id()) or designer_id = (select public.current_person_id()))
      and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee'))
  or exists (select 1 from public.studio_items s where s.id = content_items.studio_item_id));
-- can_see_blocker_for(task_id, project_id, brand_id, raised_by, owner_id). The Founder is not in the list: a blocker of no
-- record that the Founder raised is read by its owner only, as before.
alter policy blockers_select on public.blockers using (
  ((raised_by = (select public.current_person_id()) or owner_id = (select public.current_person_id()))
   and (select public.my_role()) in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec', 'sales_ops',
                                     'account_manager', 'team_lead', 'employee'))
  or project_id in (select private.visible_projects())
  or (task_id is null and project_id is null and brand_id is not null
      and ((select private.sees_all_brand_work(null)) or brand_id in (select private.reach_delivery_brands())))
  or exists (select 1 from public.tasks t where t.id = blockers.task_id));

-- =====================================================================================================
-- D. Remarks and alerts: records of many kinds
-- =====================================================================================================
-- can_see_thread_record(record_type, record_id, spot). Each kind of threads.record_types() has a line here; any other
-- goes to the function, so a kind added later is right at once and quick when it gets a line.
alter policy threads_select on public.threads using (
  case record_type
    when 'task' then exists (select 1 from public.tasks x where x.id = threads.record_id)
    when 'brand' then record_id in (select private.visible_brands())
    when 'project' then record_id in (select private.visible_projects())
    when 'content_item' then exists (select 1 from public.content_items x where x.id = threads.record_id)
    when 'studio_item' then exists (select 1 from public.studio_items x where x.id = threads.record_id)
    when 'opportunity' then (select public.my_role()) <> 'finance' and record_id in (select private.visible_opportunities())
    when 'invoice' then exists (select 1 from public.invoices x where x.id = threads.record_id)
    when 'ad_account' then record_id in (select private.visible_ad_accounts())
    when 'meeting' then exists (select 1 from public.meetings x where x.id = threads.record_id)
    when 'page' then record_id is null and page_key in (select private.reach_pages())
    when 'alert' then record_id in (select private.reach_alerts_for_remarks())
    when 'person' then (select public.my_role()) = 'hr' and exists (select 1 from public.people x where x.id = threads.record_id)
    when 'daily_update' then exists (select 1 from public.daily_updates x where x.id = threads.record_id
                                     and ((select public.my_role()) in ('founder', 'business_head') or x.person_id in (select private.reach_line_people())))
    when 'department_summary' then exists (select 1 from public.department_summaries x where x.id = threads.record_id)
    when 'blocker' then exists (select 1 from public.blockers x where x.id = threads.record_id)
    when 'handoff' then exists (select 1 from public.handoffs x where x.id = threads.record_id)
    when 'decision' then exists (select 1 from public.decisions x where x.id = threads.record_id)
    -- The scorecard, and the KPI the anchor names.
    when 'kpi' then record_id is not null
      and ((select public.my_role()) in ('founder', 'business_head', 'hr') or record_id in (select s.scope_id from private.reach_scorecards() s))
      and not coalesce(anchor like 'kpi:%' and substr(anchor, 5) in (select private.reach_no_money_kpis()), false)
    else (select public.can_see_thread_record(record_type, record_id, page_key))
  end);
alter policy thread_messages_select on public.thread_messages using (exists (select 1 from public.threads t where t.id = thread_messages.thread_id));
alter policy thread_participants_select on public.thread_participants using (exists (select 1 from public.threads t where t.id = thread_participants.thread_id));
alter policy message_reactions_select on public.message_reactions using (exists (select 1 from public.thread_messages m where m.id = message_reactions.message_id));

-- can_see_alert_for(owner_id, rule_code), or the record, or a step of the ladder that reached the caller.
alter policy alerts_select on public.alerts using (
  (select public.my_role()) in ('founder', 'business_head')
  or owner_id in (select private.reach_line_people())
  or rule_code in (select private.reach_alert_rules())
  or (escalation_level > 0
      and ((coalesce(rule_owner_id, owner_id) <> (select public.current_person_id())
        and rule_code || ':' || escalation_level || ':role' in (select private.reach_alert_steps()))
       or exists (select 1 from unnest('{manager,team_lead,unit_head}'::text[]) k (kind)
                  where (rule_code || ':' || escalation_level || ':' || k.kind in (select private.reach_alert_steps())) is true
                    and (k.kind || ':' || coalesce(rule_owner_id, owner_id) || ':' || coalesce(department_id::text, '') in (select private.reach_alert_posts())) is true)
       or (rule_code || ':' || escalation_level || ':owner' in (select private.reach_alert_steps())
           and (select public.can_see_alert_reached(rule_code, coalesce(rule_owner_id, owner_id), department_id, escalation_level)))))
  or case record_type
       when 'task' then exists (select 1 from public.tasks x where x.id = alerts.record_id)
       when 'thread' then exists (select 1 from public.threads x where x.id = alerts.record_id)
       when 'brand' then record_id in (select private.visible_brands())
       when 'project' then record_id in (select private.visible_projects())
       when 'opportunity' then (select public.my_role()) <> 'finance' and record_id in (select private.visible_opportunities())
       when 'content_item' then exists (select 1 from public.content_items x where x.id = alerts.record_id)
       when 'studio_item' then exists (select 1 from public.studio_items x where x.id = alerts.record_id)
       when 'ad_account' then record_id in (select private.visible_ad_accounts())
       when 'ad_creative' then exists (select 1 from public.ad_creatives x where x.id = alerts.record_id)
       when 'social_account' then record_id in (select private.visible_social_accounts())
       when 'blocker' then exists (select 1 from public.blockers x where x.id = alerts.record_id)
       when 'handoff' then exists (select 1 from public.handoffs x where x.id = alerts.record_id)
       when 'decision' then exists (select 1 from public.decisions x where x.id = alerts.record_id)
       when 'meeting' then exists (select 1 from public.meetings x where x.id = alerts.record_id)
       when 'contract' then exists (select 1 from public.contracts x where x.id = alerts.record_id)
       when 'invoice' then exists (select 1 from public.invoices x where x.id = alerts.record_id)
       when 'sow' then exists (select 1 from public.sows x where x.id = alerts.record_id)
       when 'client_issue' then exists (select 1 from public.client_issues x where x.id = alerts.record_id)
       when 'client_report' then exists (select 1 from public.client_reports x where x.id = alerts.record_id)
       when 'person' then (select public.my_role()) = 'hr' and exists (select 1 from public.people x where x.id = alerts.record_id)
       when 'department' then false
       else (select public.can_see_record(record_type, record_id))
     end);

-- =====================================================================================================
-- E. A view and functions that asked once per row
-- =====================================================================================================
-- contract_services_public: brand and fees of every line the caller reads, worked out once. private.contract_services_hidden(id),
-- the same for one line, stays for the check of the two against each other.
create function private.contract_service_facts() returns table (id uuid, brand_id uuid, monthly_fee bigint, one_time_fee bigint)
  language sql stable security definer set search_path = public, pg_temp rows 200 as $$
  select cs.id, c.brand_id, case when f.sees then cs.monthly_fee end, case when f.sees then cs.one_time_fee end
  from public.contract_services cs
  join public.contracts c on c.id = cs.contract_id
  cross join lateral (select (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance')
                             or c.brand_id = any (array(select private.reach_managed_brands())) as sees) f
  where cs.contract_id = any (array(select private.reach_service_contracts()));   -- row: contract_services_select
$$;
comment on function private.contract_service_facts() is
  'P5 speed: brand and fees of the service lines the caller reads, for contract_services_public; the fees only for who reads the brand''s fees.';
revoke all on function private.contract_service_facts() from public, anon, authenticated, service_role;
grant execute on function private.contract_service_facts() to authenticated, service_role;
create or replace view public.contract_services_public with (security_invoker = true) as
  select cs.id, cs.contract_id, h.brand_id, cs.service_id, s.code as service_code, s.name as service_name, h.monthly_fee, h.one_time_fee,
         cs.start_on, cs.end_on, cs.created_at, cs.created_by, cs.updated_at, cs.updated_by
  from public.contract_services cs
  left join public.services s on s.id = cs.service_id
  left join private.contract_service_facts() h on h.id = cs.id;

-- The board: whose updates the caller may see is one set, and only the days asked for are read.
select pg_temp.patch_speed('public.daily_update_board(date,date,uuid)',
  $a$  v_hr boolean := public.my_role() = 'hr';$a$,
  $b$  v_all boolean := coalesce(public.my_role() in ('founder', 'business_head', 'hr'), false);$b$,
  $a$      and (v_hr or public.can_see_person_work(p.id))$a$,
  $b$      and (v_all or p.id in (select private.reach_line_people()))$b$,
  $a$    left join public.daily_updates du on du.person_id = t.id and du.work_date = dd.day$a$,
  $b$    left join (select u.id, u.person_id, u.work_date, u.submitted_at, u.is_late from public.daily_updates u
               where u.work_date between p_from and v_to) du on du.person_id = t.id and du.work_date = dd.day$b$);

-- Home, open blockers: can_see_blocker_for, by sets. A definer function (the Founder and the Business Head count all of them),
-- so not the policies.
select pg_temp.patch_speed('private.home_blockers()',
  $a$public.can_see_blocker_for(b.task_id, b.project_id, b.brand_id, b.raised_by, b.owner_id)$a$,
  $b$(
    ((b.raised_by = (select public.current_person_id()) or b.owner_id = (select public.current_person_id()))
     and (select public.my_role()) in ('digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec', 'sales_ops', 'account_manager',
                                       'team_lead', 'employee'))
    or b.task_id in (select private.readable_record_ids('task', array(select x.task_id from public.blockers x where x.status = 'open' and x.task_id is not null)))
    or b.project_id in (select private.readable_record_ids('project', array(select x.project_id from public.blockers x where x.status = 'open' and x.project_id is not null)))
    or (b.task_id is null and b.project_id is null and b.brand_id is not null
        and ((select private.sees_all_brand_work(null)) or b.brand_id in (select private.reach_delivery_brands()))))$b$);
-- Home, what waits for my decision: the handoffs I can accept. can_edit_handoff_for and can_write_handoff (to accepted, by me,
-- nothing else changed) come down to this: v_top, or a head or Team Lead of the receiving side who did not ask for it, nor
-- covers for whoever did (v_for).
select pg_temp.patch_speed('private.home_waiting()',
  $a$  where h.status = 'requested' and public.can_edit_handoff_for(h.from_department_id, h.to_department_id, h.requested_by)
    and public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by, 'accepted', me, now());$a$,
  $b$  where h.status = 'requested'
    and (v_top or ((select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead')
                   and coalesce(h.requested_by <> all (v_for), true) and h.to_department_id in (select private.reach_work_departments())));$b$);
-- And the tasks I can review: can_write_task asks whether I work on the brand before it sees that the brand did not change. The
-- same rule, the cheap half first.
select pg_temp.patch_speed('public.can_write_task(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,public.task_status,boolean,timestamptz)',
  $a$(p_brand_id is null or private.delivery_brand(p_brand_id) or p_brand_id = old.brand_id)$a$,
  $b$(p_brand_id is null or p_brand_id = old.brand_id or private.delivery_brand(p_brand_id))$b$);

-- Inbox, Alerts: what reached me as in alerts_select, and whose alerts I cover as a set.
select pg_temp.patch_speed('public.my_alerts()',
  $a$                      and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id),
                                                       a.department_id, a.escalation_level)) then 'escalated'$a$,
  $b$                      and ((coalesce(a.rule_owner_id, a.owner_id) <> me.id
                            and a.rule_code || ':' || a.escalation_level || ':role' in (select private.reach_alert_steps()))
                           or exists (select 1 from unnest('{manager,team_lead,unit_head}'::text[]) k (kind)
                                      where (a.rule_code || ':' || a.escalation_level || ':' || k.kind in (select private.reach_alert_steps())) is true
                                        and (k.kind || ':' || coalesce(a.rule_owner_id, a.owner_id) || ':' || coalesce(a.department_id::text, '') in (select private.reach_alert_posts())) is true)
                           or (a.rule_code || ':' || a.escalation_level || ':owner' in (select private.reach_alert_steps())
                               and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id),
                                     a.department_id, a.escalation_level)))) then 'escalated'$b$,
  $a$             when public.delegated_to_me(a.owner_id, 'alerts') then 'cover' end as why$a$,
  $b$             when a.owner_id in (select private.covered_by_me('alerts')) then 'cover' end as why$b$);

-- =====================================================================================================
-- F. Indexes
-- =====================================================================================================
-- Inbox and Remarks list: the newest first.
create index threads_last_message_idx on public.threads (last_message_at desc nulls last);

-- =====================================================================================================
-- G. The planner
-- =====================================================================================================
-- Postgres compiles a statement (JIT) when its estimated cost passes 100,000. A policy that asks many kinds of parent is costed
-- far above what it does, and compiling its many small expressions takes longer than the statement. PostgREST puts the
-- settings of this role on each request.
alter role authenticated set jit = off;

drop function pg_temp.patch_speed(regprocedure, text[]);
