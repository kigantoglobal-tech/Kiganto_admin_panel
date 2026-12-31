-- P1-T03: shape of the RLS helpers and of the policies on the 33 tables of the org, clients,
-- catalogue, sales and billing modules (spec modules Organisation, Clients, Catalogue, Sales,
-- Billing). Behaviour per user is in 10_org .. 14_billing.
begin;
select plan(16);

create temp table t03_helpers (fn text) on commit drop;
insert into t03_helpers values
  ('my_department_ids'), ('my_unit_ids'), ('delegated_to_me'), ('can_see_person'), ('manages_brand'),
  ('can_see_brand_row'), ('can_see_brand'), ('can_edit_brand'), ('can_see_brand_fees'), ('can_see_brand_contacts'),
  ('can_see_opportunity_row'), ('can_see_opportunity'), ('can_edit_opportunity'), ('can_see_opportunity_fees'),
  ('can_see_opportunity_contacts'), ('can_see_proposal'), ('can_edit_proposal'),
  ('can_see_contract_services'), ('can_see_sow_row'), ('can_see_sow'), ('can_edit_sow_for'), ('can_edit_sow'),
  ('can_edit_sow_line'), ('can_edit_sow_item'), ('can_edit_deliverable'), ('can_see_invoice'), ('can_edit_invoice'),
  ('can_edit_invoice_for');

create temp table t03_tables (t text) on commit drop;
insert into t03_tables values
  -- Organisation (11)
  ('business_units'), ('departments'), ('people'), ('people_private'), ('people_costs'), ('access_grants'),
  ('delegations'), ('allowed_email_domains'), ('holidays'), ('sectors'), ('studio_categories'),
  -- Clients (5)
  ('brands'), ('brand_contacts'), ('brand_members'), ('brand_links'), ('client_issues'),
  -- Catalogue (6)
  ('services'), ('contracts'), ('contract_services'), ('sows'), ('sow_items'), ('monthly_deliverables'),
  -- Sales (9; platform_access since P2-T05, service_pitches since P5 A1)
  ('opportunities'), ('opportunity_stage_history'), ('calls'), ('growth_plans'), ('proposals'),
  ('proposal_follow_ups'), ('onboarding_items'), ('platform_access'), ('service_pitches'),
  -- Billing (2)
  ('invoices'), ('payments');

-- ---- helpers -----------------------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_proc p join t03_helpers h on h.fn = p.proname
   where p.pronamespace = 'public'::regnamespace),
  28, 'the 28 P1-T03 helpers exist in public (one signature each; round 2 added three row forms and two write checks)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join t03_helpers h on h.fn = p.proname
     where p.pronamespace = 'public'::regnamespace
       and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=public, pg_temp']) $$,
  'helpers: security definer, stable, set search_path = public, pg_temp (pg_temp last, as P1-T02 round 2 requires)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and (p.proname in (select fn from t03_helpers)
            or p.proname in ('current_person_id', 'my_role', 'is_top', 'in_line_of'))
       and (has_function_privilege('anon', p.oid, 'EXECUTE')
            or not has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'helpers used by policies: anon cannot execute them, authenticated can');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname in ('today', 'me', 'department_ids', 'unit_ids')
       and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('anon', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE') <> (p.proname = 'today')) $$,
  'private building blocks: definer, stable, search_path = public, pg_temp, run only inside the public helpers (but today, a date, for the invoker functions that end an access: P5-T01)');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname in ('today', 'me', 'department_ids', 'unit_ids')),
  4, 'the four private building blocks exist');

-- Signed out, every helper answers no.
select is(
  public.can_see_brand('b0000000-0000-4000-8000-000000000001') or public.can_edit_brand('b0000000-0000-4000-8000-000000000001')
  or public.can_see_brand_fees('b0000000-0000-4000-8000-000000000001')
  or public.can_see_opportunity('c0000000-0000-4000-8000-000000000003')
  or cardinality(public.my_department_ids()) > 0 or cardinality(public.my_unit_ids()) > 0,
  false, 'signed out (no request.jwt.claims): the helpers grant nothing');

-- ---- policies ------------------------------------------------------------------------------------------
select is_empty(
  $$ select c.relname::text from pg_class c join t03_tables t on t.t = c.relname
     where c.relnamespace = 'public'::regnamespace and not c.relrowsecurity $$,
  'RLS is on for the 33 tables');
select results_eq(
  $$ select t.t, coalesce((select string_agg(p.cmd, ',' order by p.cmd) from pg_policies p
                          where p.schemaname = 'public' and p.tablename = t.t), '')
     from t03_tables t order by 1 $$,
  $$ select t, 'INSERT,SELECT,UPDATE' from t03_tables order by 1 $$,
  'each of the 33 tables has exactly one select, one insert and one update policy');
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t03_tables t on t.t = p.tablename
     where p.schemaname = 'public' and (p.roles <> '{authenticated}'::name[] or p.permissive <> 'PERMISSIVE') $$,
  'every policy on them is permissive and applies to authenticated only (anon never reaches a helper)');
select is_empty(
  $$ select tablename || '.' || policyname || ' (' || cmd || ')' from pg_policies
     where schemaname = 'public' and cmd in ('DELETE', 'ALL') $$,
  'G-02: no DELETE or FOR ALL policy anywhere in public');
-- Every call of a helper inside a policy is wrapped as (select fn(...)), which Postgres prints as
-- "( SELECT fn(...) AS fn)": the count of helper calls equals the count of wrapped calls.
select is_empty(
  $$ with p as (
       select p.tablename || '.' || p.policyname as name,
              coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as expr
       from pg_policies p join t03_tables t on t.t = p.tablename
       where p.schemaname = 'public'),
     re as (
       select '(current_person_id|my_role|is_top|in_line_of|my_department_ids|my_unit_ids|delegated_to_me|manages_brand|can_see_[a-z_]+|can_edit_[a-z_]+)\(' as fn)
     select p.name from p, re
     where regexp_count(p.expr, re.fn) <> regexp_count(p.expr, 'SELECT (public\.)?' || re.fn) $$,
  'every helper call in these policies is written as (select fn(...))');
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t03_tables t on t.t = p.tablename
     where p.schemaname = 'public'
       and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* '(user_metadata|auth\.jwt|auth\.uid)' $$,
  'G-04: no policy reads user_metadata or the JWT directly (roles come from people.role)');
-- Round 2, QA D1: a select policy decides from the row's own columns (and its parents), never by
-- looking the same row up again by id: a helper whose only argument is the table's own id would
-- refuse INSERT ... RETURNING, because the statement's snapshot cannot see the new row.
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t03_tables t on t.t = p.tablename
     where p.schemaname = 'public' and p.cmd = 'SELECT'
       and p.qual ~ ('\(\s*' || p.tablename || '\.id\s*\)') $$,
  'no select policy looks its own row up by id (INSERT ... RETURNING works)');

-- ---- round 2: early column guards (security H2 and M2; P1-T04b takes them over) --------------------
select is(
  array(select c.relname::text || '.' || tg.tgname::text || ' -> ' || pr.proname::text
        from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc pr on pr.oid = tg.tgfoid
        where not tg.tgisinternal and tg.tgname like 'guard\_%' and c.relnamespace = 'public'::regnamespace
        order by 1),
  array['access_requests.guard_request_decisions -> guard_request_decisions',
        'ad_accounts.guard_columns -> guard_columns',
        'ad_campaigns.guard_columns -> guard_columns',
        'ad_creatives.guard_columns -> guard_columns',
        'alert_rules.guard_alert_rules -> guard_alert_rules',
        'brand_contacts.guard_whatsapp_consent -> guard_whatsapp_consent',
        'brands.guard_account_manager -> guard_account_manager',
        'brands.guard_columns -> guard_columns',
        'brands.guard_stamp_health -> guard_stamp_health',
        'budget_plans.guard_columns -> guard_columns',
        'business_units.guard_head_person_id -> guard_top_only_columns',
        'calls.guard_calls -> guard_calls',
        'campaign_creators.guard_columns -> guard_columns',
        'campaign_creators.guard_creator_stage -> guard_creator_stage',
        'candidates.guard_candidates -> guard_candidates',
        'candidates.guard_columns -> guard_columns',
        'candidates.guard_stamp_stage -> guard_stamp_stage',
        'client_reports.guard_client_reports -> guard_client_reports',
        'competitor_snapshots.guard_columns -> guard_columns',
        'content_items.guard_columns -> guard_columns',
        'content_items.guard_content_items -> guard_content_items',
        'contract_services.guard_contract_services -> guard_contract_services',
        'contracts.guard_columns -> guard_columns',
        'contracts.guard_contracts -> guard_contracts',
        'creator_outreach.guard_creator_outreach -> guard_creator_outreach',
        'creators.guard_creators -> guard_creators',
        'daily_updates.guard_daily_updates -> guard_daily_updates',
        'decisions.guard_columns -> guard_columns',
        'decisions.guard_decisions -> guard_decisions',
        'departments.guard_columns -> guard_columns',
        'departments.guard_lead_person_id -> guard_top_only_columns',
        'employee_onboarding_items.guard_onboarding_items -> guard_onboarding_items',
        'growth_plans.guard_growth_plans -> guard_growth_plans',
        'handoffs.guard_handoff_ad -> guard_handoff_ad',
        'handoffs.guard_handoff_studio_item -> guard_handoff_studio_item',
        'handoffs.guard_handoffs -> guard_handoffs',
        'hr_requests.guard_hr_requests -> guard_hr_requests',
        'hr_requests.guard_request_decisions -> guard_request_decisions',
        'imports.guard_columns -> guard_columns',
        'imports.guard_imports -> guard_imports',
        'influencer_campaigns.guard_influencer_campaigns -> guard_influencer_campaigns',
        'integration_connections.guard_columns -> guard_integration_connections',  -- P3-T01
        'invoices.guard_columns -> guard_columns',
        'invoices.guard_invoices -> guard_invoices',
        'leave_requests.guard_leave_requests -> guard_leave_requests',
    'leave_requests.guard_request_decisions -> guard_request_decisions',
        'meeting_participants.guard_columns -> guard_columns',
        'meeting_participants.guard_interview_guests -> guard_interview_guests',
        'meetings.guard_call_meetings -> guard_call_meetings',
        'meetings.guard_columns -> guard_columns',
        'meetings.guard_interview_meetings -> guard_interview_meetings',
        'monthly_deliverables.guard_columns -> guard_columns',
        'onboarding_items.guard_onboarding_items -> guard_deal_onboarding_items',
        'opportunities.guard_account_manager -> guard_account_manager',
        'opportunities.guard_leads -> guard_leads',
        'opportunities.guard_opportunities -> guard_opportunities',
        'payments.guard_columns -> guard_columns',
        'payments.guard_payments -> guard_payments',
        'people.guard_people -> guard_people',
        'people.guard_people_self -> guard_people_self',
        'people_private.guard_people_private -> guard_people_private',
        'performance_reviews.guard_performance_reviews -> guard_performance_reviews',
        'platform_access.guard_platform_access -> guard_platform_access',
        'policy_acknowledgements.guard_policy_acknowledgements -> guard_policy_acknowledgements',
        'proposal_follow_ups.guard_proposal_follow_ups -> guard_proposal_follow_ups',
        'proposals.guard_columns -> guard_columns',
        'proposals.guard_proposal_preparer -> guard_proposal_preparer',
        'proposals.guard_proposals -> guard_proposals',
        'qc_templates.guard_qc_templates -> guard_qc_templates',
        'requisitions.guard_requisitions -> guard_requisitions',
        'reviews.guard_studio_reviews -> guard_studio_reviews',
        'role_profiles.guard_columns -> guard_columns',
        'saved_views.guard_columns -> guard_columns',
        'seo_issues.guard_seo_issues -> guard_seo_issues',
        'seo_keywords.guard_columns -> guard_columns',
        'seo_keywords.guard_seo_keywords -> guard_seo_keywords',
        'seo_keywords.guard_seo_position -> guard_seo_position',
        'seo_sites.guard_seo_sites -> guard_seo_sites',
        'service_pitches.guard_service_pitches -> guard_service_pitches',
        'services.guard_service_reach -> guard_top_only_columns',
        'settings.guard_panel_opened_on -> guard_panel_opened_on',
        'settings.guard_settings -> guard_settings',
        'setup_requests.guard_columns -> guard_columns',
        'setup_requests.guard_request_decisions -> guard_request_decisions',
        'setup_requests.guard_setup_approver -> guard_setup_approver',
        'social_accounts.guard_columns -> guard_columns',
        'social_accounts.guard_social_accounts -> guard_social_accounts',
        'sow_items.guard_sow_items -> guard_sow_items',
        'sows.guard_sows -> guard_sows',
        'studio_items.guard_studio_items -> guard_studio_items',
        'task_templates.guard_task_templates -> guard_task_templates',
        'tasks.guard_tasks -> guard_tasks'],
  'the guard triggers exist: unit head, department lead, people, service department and unit; alert rules and performance reviews (P1-T04 round 2, QA D-6 and M-3; checked in 03_policy_shape_t04); tasks and handoffs (P1-T04m round 2, L-3 and L-2; checked in 25_workflow_integrity); the P1-T04b column guards (pinned with their trigger types and the column table in 27_column_guards); P2-T06 invoices and payments (checked in triggers/billing); P4-T06 leave, HR requests, policies, joiner items and private details (checked in triggers/people); P4-T07 requisitions, candidates and interview meetings (checked in triggers/hiring); the P2-T02 sales guards (triggers/sales); recurring work (delivery/08_recurring_details)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname in ('guard_top_only_columns', 'guard_people')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('anon', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'guard functions: security invoker, search_path = public, pg_temp, not executable by anon or authenticated');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname in ('guard_top_only_columns', 'guard_people')),
  2, 'the two guard functions exist');

select * from finish();
rollback;
