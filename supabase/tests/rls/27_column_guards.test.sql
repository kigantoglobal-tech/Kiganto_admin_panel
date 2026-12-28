-- P1-T04b: column write guards (supabase/migrations/20261223120000_05c_column_guards.sql). For each guard,
-- an allowed column change passes and a change to another column by that role fails, as each of the 14
-- seeded users where the row is theirs to write (pg_temp.matrix), with the legitimate flow beside each
-- attack. Section 0 pins the guard list (one place: the migration header, private.column_guard_rules()
-- and the guard triggers).
--   1  tasks       (P1-T04m security round 2: L-5, L-6, N-1, N-2, N-3; assignee column list; R2-L6)
--   2  handoffs    (L-4 due_on, notes_complete)
--   3  performance reviews (completed_at, kpi_snapshot)
--   4  brands, opportunities, proposals, contracts (P1-T03 H1, Finance, approvals through RPCs)
--   5  departments, people (Team Lead fields, own avatar, manager, role RPCs)
--   6  requests (decided requests, setup approver), imports, settings.timezone (alerts: P1-T13, round 3)
--   7  audit_log (P1-T09 I-2 row awareness; P1-T05b L2 insert columns; L1 extension pin)
-- Fixtures are fictional, inserted as postgres in this rolled-back transaction.
begin;
select plan(99);

-- ---- sign-in (the harness of 24_security_r2 and 25_workflow_integrity) ---------------------------------
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.val_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- The message of the refusal (to show which layer refused).
create function pg_temp.msg_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'no error';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'no error';
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- kept(k, v): a kept write's answer, read by the next statement (a scalar subquery in the same
-- statement as the write may be evaluated before it).
create temp table kept (k text primary key, v text) on commit drop;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');

-- =====================================================================================================
-- 0. The guards, in one place (pinned)
-- =====================================================================================================
select is(
  array(select c.relname::text || '.' || tg.tgname::text || ' -> ' || pr.proname::text || ' ' || tg.tgtype
        from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc pr on pr.oid = tg.tgfoid
        where not tg.tgisinternal and tg.tgname like 'guard\_%' and c.relnamespace = 'public'::regnamespace
        order by 1),
  array['access_requests.guard_request_decisions -> guard_request_decisions 19',
        'ad_accounts.guard_columns -> guard_columns 23',
        'ad_campaigns.guard_columns -> guard_columns 23',
        'ad_creatives.guard_columns -> guard_columns 23',
        'alert_rules.guard_alert_rules -> guard_alert_rules 19',
        'brand_contacts.guard_whatsapp_consent -> guard_whatsapp_consent 23',
        'brands.guard_account_manager -> guard_account_manager 23',
        'brands.guard_columns -> guard_columns 23',
        'brands.guard_stamp_health -> guard_stamp_health 23',
        'budget_plans.guard_columns -> guard_columns 23',
        'business_units.guard_head_person_id -> guard_top_only_columns 23',
        'calls.guard_calls -> guard_calls 23',
        'campaign_creators.guard_columns -> guard_columns 23',
        'campaign_creators.guard_creator_stage -> guard_creator_stage 23',
        'candidates.guard_candidates -> guard_candidates 23',
        'candidates.guard_columns -> guard_columns 23',
        'candidates.guard_stamp_stage -> guard_stamp_stage 23',
        'client_reports.guard_client_reports -> guard_client_reports 23',
        'competitor_snapshots.guard_columns -> guard_columns 23',
        'content_items.guard_columns -> guard_columns 23',
        'content_items.guard_content_items -> guard_content_items 23',
        'contract_services.guard_contract_services -> guard_contract_services 21',
        'contracts.guard_columns -> guard_columns 23',
        'contracts.guard_contracts -> guard_contracts 23',
        'creator_outreach.guard_creator_outreach -> guard_creator_outreach 23',
        'creators.guard_creators -> guard_creators 23',
        'daily_updates.guard_daily_updates -> guard_daily_updates 23',
        'decisions.guard_columns -> guard_columns 23',
        'decisions.guard_decisions -> guard_decisions 23',
        'departments.guard_columns -> guard_columns 23',
        'departments.guard_lead_person_id -> guard_top_only_columns 23',
        'employee_onboarding_items.guard_onboarding_items -> guard_onboarding_items 19',
        'growth_plans.guard_growth_plans -> guard_growth_plans 23',
        'handoffs.guard_handoff_ad -> guard_handoff_ad 23',
        'handoffs.guard_handoff_studio_item -> guard_handoff_studio_item 23',
        'handoffs.guard_handoffs -> guard_handoffs 19',
        'hr_requests.guard_hr_requests -> guard_hr_requests 23',
        'hr_requests.guard_request_decisions -> guard_request_decisions 19',
        'imports.guard_columns -> guard_columns 23',
        'imports.guard_imports -> guard_imports 23',
        'influencer_campaigns.guard_influencer_campaigns -> guard_influencer_campaigns 23',
        'integration_connections.guard_columns -> guard_integration_connections 23',  -- P3-T01
        'invoices.guard_columns -> guard_columns 23',
        'invoices.guard_invoices -> guard_invoices 23',
        'leave_requests.guard_leave_requests -> guard_leave_requests 23',
    'leave_requests.guard_request_decisions -> guard_request_decisions 19',
        'meeting_participants.guard_columns -> guard_columns 23',
        'meeting_participants.guard_interview_guests -> guard_interview_guests 23',
        'meetings.guard_call_meetings -> guard_call_meetings 19',
        'meetings.guard_columns -> guard_columns 23',
        'meetings.guard_interview_meetings -> guard_interview_meetings 19',
        'monthly_deliverables.guard_columns -> guard_columns 23',
        'onboarding_items.guard_onboarding_items -> guard_deal_onboarding_items 23',
        'opportunities.guard_account_manager -> guard_account_manager 23',
        'opportunities.guard_leads -> guard_leads 23',
        'opportunities.guard_opportunities -> guard_opportunities 23',
        'payments.guard_columns -> guard_columns 23',
        'payments.guard_payments -> guard_payments 23',
        'people.guard_people -> guard_people 23',
        'people.guard_people_self -> guard_people_self 19',
        'people_private.guard_people_private -> guard_people_private 23',
        'performance_reviews.guard_performance_reviews -> guard_performance_reviews 19',
        'platform_access.guard_platform_access -> guard_platform_access 23',
        'policy_acknowledgements.guard_policy_acknowledgements -> guard_policy_acknowledgements 23',
        'proposal_follow_ups.guard_proposal_follow_ups -> guard_proposal_follow_ups 23',
        'proposals.guard_columns -> guard_columns 23',
        'proposals.guard_proposal_preparer -> guard_proposal_preparer 7',
        'proposals.guard_proposals -> guard_proposals 23',
        'qc_templates.guard_qc_templates -> guard_qc_templates 23',
        'requisitions.guard_requisitions -> guard_requisitions 23',
        'reviews.guard_studio_reviews -> guard_studio_reviews 23',
        'role_profiles.guard_columns -> guard_columns 23',
        'saved_views.guard_columns -> guard_columns 23',
        'seo_issues.guard_seo_issues -> guard_seo_issues 23',
        'seo_keywords.guard_columns -> guard_columns 23',
        'seo_keywords.guard_seo_keywords -> guard_seo_keywords 23',
        'seo_keywords.guard_seo_position -> guard_seo_position 23',
        'seo_sites.guard_seo_sites -> guard_seo_sites 23',
        'service_pitches.guard_service_pitches -> guard_service_pitches 23',
        'services.guard_service_reach -> guard_top_only_columns 19',
        'settings.guard_panel_opened_on -> guard_panel_opened_on 23',
        'settings.guard_settings -> guard_settings 23',
        'setup_requests.guard_columns -> guard_columns 23',
        'setup_requests.guard_request_decisions -> guard_request_decisions 19',
        'setup_requests.guard_setup_approver -> guard_setup_approver 7',
        'social_accounts.guard_columns -> guard_columns 23',
        'social_accounts.guard_social_accounts -> guard_social_accounts 23',
        'sow_items.guard_sow_items -> guard_sow_items 21',
        'sows.guard_sows -> guard_sows 23',
        'studio_items.guard_studio_items -> guard_studio_items 23',
        'task_templates.guard_task_templates -> guard_task_templates 23',
        'tasks.guard_tasks -> guard_tasks 23'],
  'the guard triggers (BEFORE ROW; 7 insert, 19 update, 23 insert or update): the list in the 05c header (round 3: alerts out; billing, deliverables, role profiles, synced tables and the stamping guards in; P2-T02: the sales guards, contract_services and sow_items after the row, 21)');
select is(
  array(select g.table_name || ' ' || g.kind || ' ' || coalesce(g.role, '-') || ' ' || array_to_string(g.columns, ',')
        from private.column_guard_rules() g order by 1),
  array['ad_accounts frozen - name,currency,connection_status',
        'ad_accounts roles team_lead,digital_marketing_head,founder,business_head objective,daily_cap,monthly_budget,roas_floor,cpl_target,cpa_target,owner_id',
        'ad_accounts system - last_synced_at,last_error,history_read_at',
        'ad_accounts unset team_lead,digital_marketing_head,founder,business_head objective,daily_cap,monthly_budget,roas_floor,cpl_target,cpa_target,owner_id',
        'ad_campaigns only * planned_launch_on,priority',
        'ad_campaigns roles team_lead,founder,business_head priority',
        'ad_creatives only * studio_item_id',
        'brands only account_manager slug,name,legal_name,status,health,health_reason,sector_id,industry,city,website,gstin,client_since,drive_folder_url,review_cadence_months,notes',
        'brands only finance legal_name,gstin',
        'brands system - health_updated_at,next_review_on',
        'budget_plans roles digital_marketing_head,account_manager,founder,business_head approved_by',
        'budget_plans unset digital_marketing_head,account_manager,founder,business_head approved_by',
        'campaign_creators roles team_lead,founder,business_head fee,disclosure_ok,approved',
        'campaign_creators unset team_lead,founder,business_head fee,disclosure_ok,approved',
        'candidates only team_lead stage',
        'candidates system - stage_at',
        'competitor_snapshots frozen - captured_on,active_ads_meta,active_ads_google',
        'content_items roles account_manager,founder,business_head client_approved_at',
        'content_items roles team_lead,founder,business_head owner_id,designer_id,qc_passed_by,publish_correct',
        'content_items system - reach,engagements,qc_passed_at',
        'content_items unset account_manager,founder,business_head client_approved_at',
        'content_items unset team_lead,founder,business_head designer_id,qc_passed_by',
        'contracts only finance number,gst_rate,payment_terms_days',
        'contracts roles finance,founder,business_head gst_rate,payment_terms_days',
        'contracts system - approved_by',
        'decisions frozen - owner_id',
        'decisions roles founder,business_head status,decision',
        'decisions system - decided_at',
        'decisions unset founder,business_head decision',
        'departments only team_lead daily_update_fields',
        'imports frozen - sheet,file_name',
        'imports system - rows_total,rows_ok,rows_error,errors,applied_at',
        'invoices only account_manager brand_id,contract_id,kind,period_month,status,sent_on',
        'invoices system - external_id',
        'meeting_participants frozen - response',
        'meetings frozen - organizer_id',
        'meetings system - gcal_event_id,meet_url',
        'monthly_deliverables roles team_lead,founder,business_head correction_qty,correction_note,note',
        'monthly_deliverables system - brand_id,sow_item_id,month,planned_qty,delivered_qty,corrected_by,corrected_at',
        'payments writers finance,founder,business_head *',
        'proposals frozen - prepared_by',
        'proposals system - approved_at,approver_id',
        'role_profiles frozen - role',
        'role_profiles only portal_admin home_page',
        'role_profiles roles founder,business_head default_kpi_codes',
        'role_profiles roles portal_admin,founder,business_head home_page',
        'saved_views roles team_lead,founder,business_head shared',
        'saved_views unset team_lead,founder,business_head shared',
        'seo_keywords system - last_checked_on',
        'setup_requests frozen - person_id,kind,scope_id,approver_id',
        'setup_requests system - joiner_setup_id',
        'social_accounts frozen - external_id,connection_status',
        'social_accounts system - last_synced_at'],
  'private.column_guard_rules(): the column table, pinned (P2-T11: the Founder and the Business Head beside every owner; P1-T07: ad_campaigns.priority the Team Lead''s; seo_keywords.current_position typed by hand too, spec @integ.gsc/emp; P1-T20: role_profiles.default_kpi_codes the Founder''s and the Business Head''s, spec @founder/bh; P2-T04: the count of monthly_deliverables the system''s, its correction the Team Lead''s; P3-T04: the limits, objective and owner of an ad account the Team Lead''s and the Digital Marketing Head''s)');
select is_empty(
  $$ select c.table_name || '.' || col from private.column_guard_rules() c, unnest(c.columns) col
     where col <> '*'
       and not exists (select 1 from information_schema.columns ic
                       where ic.table_schema = 'public' and ic.table_name = c.table_name and ic.column_name = col) $$,
  'every column the column table names exists on its table');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace
       and p.proname in ('guard_tasks', 'guard_handoffs', 'guard_performance_reviews', 'guard_columns', 'guard_account_manager',
                         'guard_proposal_preparer', 'guard_people', 'guard_people_self', 'guard_top_only_columns',
                         'guard_request_decisions', 'guard_setup_approver', 'guard_imports', 'guard_settings', 'guard_daily_updates',
                         'guard_proposals', 'guard_contracts', 'guard_decisions', 'guard_stamp_health', 'guard_stamp_stage',
                          'guard_content_items', 'guard_calls', 'guard_contract_services', 'guard_growth_plans',
                          'guard_opportunities', 'guard_leads', 'guard_proposal_follow_ups', 'guard_sows',
                          'guard_sow_items', 'guard_creators', 'guard_creator_outreach', 'guard_influencer_campaigns',
                          'guard_creator_stage', 'guard_qc_templates', 'guard_content_reviews', 'guard_social_accounts',
                          'column_guard_rules')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('public', p.oid, 'EXECUTE')
            or has_function_privilege('anon', p.oid, 'EXECUTE')
            or (has_function_privilege('authenticated', p.oid, 'EXECUTE') <> (p.proname = 'column_guard_rules'))) $$,
  'the guard functions: invoker, search_path = public, pg_temp, nobody may execute them; the column table is read by the signed-in caller the guard runs as');
select is(
  array(select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('can_write_task_columns', 'handoff_side', 'is_setup_approver', 'can_read_audit_content',
                            'approve_sow', 'sow_approval_values', 'set_person_role', 'edit_top_person')
          and p.prosecdef and p.proconfig = array['search_path=public, pg_temp']
          and not has_function_privilege('anon', p.oid, 'EXECUTE')
          and not has_function_privilege('public', p.oid, 'EXECUTE')
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        order by 1),
  array['approve_sow(uuid,jsonb)', 'can_read_audit_content(bigint)',
        'can_write_task_columns(uuid,uuid,uuid,timestamp with time zone)', 'edit_top_person(uuid,jsonb)',
        'handoff_side(uuid,uuid,uuid)', 'is_setup_approver(uuid,setup_request_kind,uuid,uuid)',
        'set_person_role(uuid,app_role)', 'sow_approval_values(uuid)'],
  'the new public helpers and RPCs: security definer, search_path set, authenticated only (not anon, not PUBLIC)');

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
-- tl2: a second Team Lead, who leads performance ads and reports to the DMH. am2: a second Account
-- Manager (the legitimate reassignment of a brand), reporting to the Head of Sales. emp2: a second
-- social media Employee below the TL (the legitimate reassignment of a task).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select v.id::uuid, v.email, v.name, v.role::public.app_role, d.unit_id, d.id, v.mgr::uuid, 'active', v.id::uuid
from (values
  ('a0000000-0000-4000-8000-000000000015', 'second.lead@kigantoglobal.test', 'Second Lead', 'team_lead', 'performance_ads',
   'a0000000-0000-4000-8000-000000000003'),
  ('a0000000-0000-4000-8000-000000000016', 'second.am@kigantoglobal.test', 'Second Manager', 'account_manager', 'account_management',
   'a0000000-0000-4000-8000-000000000005'),
  ('a0000000-0000-4000-8000-000000000017', 'second.employee@kigantoglobal.test', 'Second Employee', 'employee', 'social_media',
   'a0000000-0000-4000-8000-000000000009')
) v(id, email, name, role, dept, mgr) join public.departments d on d.code = v.dept;
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000015' where code = 'performance_ads';

-- Tasks in social media, no brand:
--   K1 the Employee's, assigned and reviewed by the TL, in progress, due in 3 days;
--   K2 the TL's own, assigned and reviewed by the DMH, in progress;
--   K3 the Employee's, approved (first pass), approved 2 days ago;  K4 the Employee's, closed;
--   K5 the Employee's, submitted, never reviewed;  K6 the Employee's, submitted after a change request;
--   K7 Finance's (finance department), assigned by the BH: not readable by the TL.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status,
                          reviewed_at, approved_at, first_pass, closed_at)
select v.id::uuid, v.k, v.t, d.id, d.unit_id, v.ab::uuid, v.asg::uuid, v.rv::uuid, now() + interval '3 days',
       v.st::public.task_status, v.rev::timestamptz, v.apr::timestamptz, v.fp, v.cl::timestamptz
from (values
  ('27e10000-0000-4000-8000-000000000001', 'W27-K1', 'Employee task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'in_progress', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000002', 'W27-K2', 'TL own task', 'social_media', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'in_progress', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000003', 'W27-K3', 'Approved task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'approved',
   '2026-12-21 10:00+05:30', '2026-12-21 10:00+05:30', true, null),
  ('27e10000-0000-4000-8000-000000000004', 'W27-K4', 'Closed task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'closed',
   '2026-12-20 10:00+05:30', '2026-12-20 10:00+05:30', true, '2026-12-21 10:00+05:30'),
  ('27e10000-0000-4000-8000-000000000005', 'W27-K5', 'Submitted task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'submitted', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000006', 'W27-K6', 'Resubmitted task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'submitted',
   '2026-12-19 10:00+05:30', null, null, null),
  ('27e10000-0000-4000-8000-000000000007', 'W27-K7', 'Finance task', 'finance', 'a0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', 'in_progress', null, null, null, null)
) v(id, k, t, dept, ab, asg, rv, st, rev, apr, fp, cl) join public.departments d on d.code = v.dept;

-- =====================================================================================================
-- 1. Tasks
-- =====================================================================================================
-- K1's writers: the BH, the DMH (social media), the TL (lead, assigner, reviewer) and the assignee.
select is(pg_temp.matrix($q$ update public.tasks set title = title || ' (edited)' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 1 0 0 0 0'),
  'control: K1''s writers (BH, DMH, TL, the assignee) change the title (P2-T11: the Founder too) (Q-35: the Operations Head too)');
-- L-6: assigned_by is fixed at insert, for every writer.
select is(pg_temp.matrix($q$ update public.tasks set assigned_by = 'a0000000-0000-4000-8000-000000000002' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'L-6: nobody re-points assigned_by (X-6-01, X-6-03) (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.msg_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set assigned_by = public.current_person_id() where id = '27e10000-0000-4000-8000-000000000001' $q$),
  'tasks: assigned_by is set when the task is filed and never changes',
  'L-6: the assignee naming itself assigner (the two-write release of rule 4) is refused by the guard');
-- The assignee's column list (status and progress fields only).
select is(pg_temp.matrix($q$ update public.tasks set effort = 'xl' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 42501 0 0 0 0'),
  'assignee column list: effort is the approvers'', never the assignee''s (EMP-01 input) (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set priority = 'urgent' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set description = 'x' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set cancelled_reason = 'x' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set acceptance_criteria = 'x' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501 42501',
  'assignee column list: nor priority, description, cancelled_reason or acceptance criteria');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set deliverable_url = 'https://example.test/d' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'blocked', blocked_reason = 'waiting', blocked_needed_from = 'a0000000-0000-4000-8000-000000000009' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'submitted', meet_url = 'https://meet.example.test/x' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  '1 1 1', 'assignee column list, control: the deliverable, blocking, submitting and the Meet link pass (submitted_at is the database''s, round 3)');
-- N-3: the assignee side never reassigns (E16, and the delegate variant).
select is(pg_temp.matrix($q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000017' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 42501 0 0 0 0'),
  'N-3: K1 is handed to emp2 by its approvers, never by its assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000010' where id = '27e10000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 42501 0 0 0 0 0'),
  'N-3 (E16): the TL cannot hand its own task K2 to the Employee (to cancel or approve it, then take it back); its approvers can (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.msg_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set assignee_id = public.current_person_id() where id = '27e10000-0000-4000-8000-000000000001' $q$),
  'tasks: the assignee, or whoever holds their approvals delegation, does not reassign the task; its approvers do (docs/02 F8)',
  'N-3: nobody takes a task over by naming themselves assignee (the DMH on K1): they would be the assignee side');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('27e40000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000015',
   current_date - 1, current_date + 5, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000010' where id = '27e10000-0000-4000-8000-000000000002' $q$),
  '42501', 'N-3 (A1-20): tl2, holding the TL''s approvals delegation, cannot reassign the TL''s K2 to the Employee');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000015' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  '42501', 'N-3: nor take over a task by naming itself assignee (it is then the assignee side)');
-- L-5: the policy checks the assignee side's rules too (can_write_task_columns), on its own snapshot.
select ok((select p.with_check ~ 'can_write_task_columns' from pg_policies p
           where p.schemaname = 'public' and p.tablename = 'tasks' and p.policyname = 'tasks_update'),
  'L-5: tasks_update WITH CHECK calls can_write_task_columns as well as can_write_task');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000010', $q$ select public.can_write_task_columns('27e10000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', now() + interval '9 days')::text $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000015', $q$ select public.can_write_task_columns('27e10000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', now() + interval '9 days')::text $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.can_write_task_columns('27e10000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', now() + interval '9 days')::text $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.can_write_task_columns('27e10000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', now() + interval '9 days')::text $q$),
  'false false true false',
  'L-5: can_write_task_columns refuses a due date moved by the assignee or by tl2 (the TL''s delegate), lets the TL move K1''s, and freezes the approved K3''s');
-- With guard_tasks switched off (here only), the policy alone refuses the due-date moves the guard refuses:
-- each rule holds on both snapshots (the race of L-5 needs one layer to pass for another reason).
alter table public.tasks disable trigger guard_tasks;
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set due_at = due_at + interval '7 days' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000015', $q$ update public.tasks set due_at = due_at + interval '7 days' where id = '27e10000-0000-4000-8000-000000000002' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set assigned_by = public.current_person_id() where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.tasks set due_at = due_at + interval '7 days' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501 1',
  'L-5: without the guard the policy still refuses the assignee''s and the delegate''s due-date moves and assigned_by; the TL''s move passes');
alter table public.tasks enable trigger guard_tasks;
-- The TL's delegation to tl2 ends here (section 2 tests tl2 as the receiving lead).
update public.delegations set starts_on = current_date - 9, ends_on = current_date - 8
where id = '27e40000-0000-4000-8000-000000000001';
-- N-2: approved and closed tasks keep their due date, first_pass and approved_at.
select is(pg_temp.matrix($q$ update public.tasks set due_at = due_at + interval '30 days' where id = '27e10000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'N-2 (X-3-01): nobody moves the due date of the approved K3 (TL-02 measures the TL) (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set due_at = due_at - interval '30 days' where id = '27e10000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'N-2 (X-3-03): nor of the closed K4 (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set first_pass = false where id = '27e10000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'N-2 (X-3-04): nobody flips first_pass after the approval (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set approved_at = approved_at - interval '60 days' where id = '27e10000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'N-2 (REST 36): nobody backdates approved_at (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set title = title || ' (edited)' where id = '27e10000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 1 0 0 0 0'),
  'N-2 control: other fields of the approved K3 still change (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'closed' where id = '27e10000-0000-4000-8000-000000000003' $q$),
  '1', 'N-2 control: the assignee closes the approved K3');
-- approved_at and first_pass are written by the database at the approval.
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'approved', approved_at = now() - interval '60 days', first_pass = false
        where id = '27e10000-0000-4000-8000-000000000005' $q$),
  '1', 'N-2: the TL approves K5 (sending a backdated approved_at and first_pass false)');
select is((select (approved_at = now())::text || ' ' || first_pass::text || ' ' || (reviewed_at = now())::text
           from public.tasks where id = '27e10000-0000-4000-8000-000000000005'),
  'true true true', 'N-2: K5 keeps the database''s approval time, and first_pass true (no review decision before it)');
insert into kept select 'K6', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'approved', first_pass = true where id = '27e10000-0000-4000-8000-000000000006' $q$);
select is((select v from kept where k = 'K6')
  || ' ' || (select first_pass::text || ' ' || (reviewed_at < now())::text from public.tasks where id = '27e10000-0000-4000-8000-000000000006'),
  '1 false true', 'N-2: K6, approved after a change request, gets first_pass false whatever is sent');
-- N-1: the assignee files its own task only as draft or assigned; reviewed_at only on an update move.
select is(
  (select string_agg(s || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
             format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
                        select 'W27-N1-%s', 'Own task', d.id, d.unit_id, public.current_person_id(), public.current_person_id(),
                               now() + interval '2 days', %L from public.departments d where d.code = 'social_media' $q$, s, s)),
                    ', ' order by s)
   from unnest(array['acknowledged', 'assigned', 'blocked', 'changes_requested', 'draft', 'in_progress', 'submitted',
                     'under_review']) s),
  'acknowledged 42501, assigned 1, blocked 42501, changes_requested 42501, draft 1, in_progress 42501, submitted 42501, under_review 42501',
  'N-1 (X-4): the Employee files its own task as draft or assigned only');
insert into kept select 'N1TL', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status, reviewed_at)
        select 'W27-N1-TL', 'Filed with a review time', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010',
               public.current_person_id(), now() + interval '2 days', 'assigned', now() - interval '1 day'
        from public.departments d where d.code = 'social_media' $q$);
select is((select v from kept where k = 'N1TL')
  || ' ' || (select coalesce(reviewed_at::text, 'null') from public.tasks where title = 'Filed with a review time'),  -- by title: P1-T14 round 2 replaces a sent key
  '1 null', 'N-1 (C-08): a task filed with a review time gets none (nobody reviewed it; round 3: approvers too file only draft or assigned, 29_column_guards)');
-- R2-L6: the write and review helpers answer false for a task the caller cannot read.
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.can_review('task', '27e10000-0000-4000-8000-000000000007')::text $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.can_write_task('27e10000-0000-4000-8000-000000000007', d.id, null, null, null, null, 'a0000000-0000-4000-8000-000000000010', null, 'in_progress', null, null)::text from public.departments d where d.code = 'social_media' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.can_write_task_columns('27e10000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', now())::text $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select count(*)::text from public.tasks where id = '27e10000-0000-4000-8000-000000000007' $q$),
  'false false false 0',
  'R2-L6: for Finance''s K7, which the TL cannot read, can_review, can_write_task and can_write_task_columns answer false');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000002', $q$ select public.can_review('task', '27e10000-0000-4000-8000-000000000007')::text $q$),
  'true', 'R2-L6 control: the Business Head, who reads K7 and is above Finance, may review it');

-- =====================================================================================================
-- 2. Handoffs: L-4 (due_on) and notes_complete
-- =====================================================================================================
-- All requested by the TL from social media to performance ads (received by tl2; the DMH and the BH
-- write both sides): HA requested, due in 3 days; HB accepted by tl2.
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, accepted_by, accepted_at)
select v.id::uuid, f.id, t.id, 'a0000000-0000-4000-8000-000000000009', current_date + 3, v.st::public.handoff_status,
       v.ab::uuid, v.aat::timestamptz
from (values
  ('27e20000-0000-4000-8000-000000000001', 'requested', null, null),
  ('27e20000-0000-4000-8000-000000000002', 'accepted', 'a0000000-0000-4000-8000-000000000015', '2026-12-22 10:00+05:30')
) v(id, st, ab, aat)
join public.departments t on t.code = 'performance_ads'
join public.departments f on f.code = 'social_media';
select is(
  pg_temp.matrix($q$ update public.handoffs set due_on = due_on + 2 where id = '27e20000-0000-4000-8000-000000000001' $q$)
  || ' | tl2 ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000015', $q$ update public.handoffs set due_on = due_on + 2 where id = '27e20000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 0 0 0 0 0') || ' | tl2 42501',
  'L-4 (X-2-01): while HA is requested, the requesting side (the TL, the DMH, the BH, since P2-T11 the Founder and since Q-35 the OH) moves the agreed date; not the receiving tl2');
select is(
  pg_temp.matrix($q$ update public.handoffs set due_on = due_on - 10 where id = '27e20000-0000-4000-8000-000000000002' $q$)
  || ' | tl2 ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000015', $q$ update public.handoffs set due_on = current_date where id = '27e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 0 0 0 0 0') || ' | tl2 42501',
  'L-4 (E-11, E-27, REST 43): once HB is accepted nobody moves the agreed date');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted' where id = '27e20000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000015', $q$ update public.handoffs set due_on = current_date where id = '27e20000-0000-4000-8000-000000000001' $q$),
  '1 42501', 'L-4 (X-2-02/03): tl2 accepts HA, and then cannot set its due date to the acceptance day');
select is(
  pg_temp.matrix($q$ update public.handoffs set notes_complete = true where id = '27e20000-0000-4000-8000-000000000002' $q$)
  || ' | tl2 ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000015', $q$ update public.handoffs set notes_complete = true where id = '27e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 42501 0 0 0 0 0') || ' | tl2 1',
  'notes_complete (Q-14j, REST 130): confirmed by the receiving side (tl2; the DMH, the BH, since P2-T11 the Founder and since Q-35 the OH write both sides), never by the requesting TL');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, notes_complete)
        select f.id, t.id, public.current_person_id(), current_date + 5, true
        from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on)
        select f.id, t.id, public.current_person_id(), current_date + 5
        from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$),
  '42501 1', 'notes_complete: a handoff is filed with it false; the plain request passes');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000009', $q$ select public.handoff_side(f.id, t.id, public.current_person_id()) from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000015', $q$ select public.handoff_side(f.id, t.id, 'a0000000-0000-4000-8000-000000000009') from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000003', $q$ select public.handoff_side(f.id, t.id, 'a0000000-0000-4000-8000-000000000009') from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000010', $q$ select public.handoff_side(f.id, t.id, 'a0000000-0000-4000-8000-000000000009') from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads' $q$),
  'requesting receiving both none',
  'handoff_side: the requester, the receiving lead, the DMH over both, the Employee neither');

-- =====================================================================================================
-- 3. Performance reviews: completed_at and kpi_snapshot are the system's
-- =====================================================================================================
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths, status) values
  ('27e30000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-H1', 'a0000000-0000-4000-8000-000000000009',
   '2027-06-30', 4.0, 'x', 'draft');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.performance_reviews set kpi_snapshot = '{"EMP-01": 99}' where id = '27e30000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.performance_reviews set kpi_snapshot = '{"EMP-01": 99}' where id = '27e30000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.performance_reviews set completed_at = now() - interval '30 days' where id = '27e30000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.performance_reviews set score = 4.0, strengths = 'x' where id = '27e30000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501 1',
  'the reviewer and HR never type the KPI snapshot or the completion time before submission (P-43c); the score passes');
insert into kept select 'PR1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set status = 'submitted', completed_at = now() - interval '30 days' where id = '27e30000-0000-4000-8000-000000000001' $q$);
insert into kept select 'PR1b', (select (completed_at = now())::text from public.performance_reviews where id = '27e30000-0000-4000-8000-000000000001');
insert into kept select 'PR2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set status = 'draft' where id = '27e30000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'PR1') || ' ' || (select v from kept where k = 'PR1b') || ' ' || (select v from kept where k = 'PR2')
  || ' ' || (select (completed_at = now())::text from public.performance_reviews where id = '27e30000-0000-4000-8000-000000000001'),
  '1 true 42501 true', 'P-15: the submission writes the database''s completion time (not the backdated one); it is not taken back to draft (P4-T05)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, kpi_snapshot)
        values ('a0000000-0000-4000-8000-000000000010', '2027-H2', 'a0000000-0000-4000-8000-000000000009', '2027-12-31', '{"EMP-01": 1}') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on)
        values ('a0000000-0000-4000-8000-000000000010', '2027-H2', 'a0000000-0000-4000-8000-000000000009', '2027-12-31') $q$),
  '42501 1', 'HR files a review without a KPI snapshot (the system takes it)');

-- =====================================================================================================
-- 4. Brands, opportunities, proposals, contracts
-- =====================================================================================================
-- b1 demo-foods (AM: the AM). Writers: Founder, BH, Head of Sales, the AM; Finance for two columns.
select is(pg_temp.matrix($q$ update public.brands set legal_name = 'Demo Foods Pvt Ltd (fictional)' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 1 0 0 0 0 1 0'),
  'brands: legal_name is written by the brand''s writers and by Finance (spec am/finance)');
select is(pg_temp.matrix($q$ update public.brands set gstin = '27AAAAA0000A1Z5' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 1 0 0 0 0 1 0'),
  'brands: so is gstin (fictional value)');
select is(pg_temp.matrix($q$ update public.brands set notes = 'Background (fictional)' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 1 0 0 0 0 42501 0'),
  'brands: Finance writes nothing else (notes refused); the AM writes its brand''s own fields');
select is(pg_temp.matrix($q$ update public.brands set kind = 'internal' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 42501 0 0 0 0 42501 0'),
  'brands: kind is the Head of Sales''s and the top''s, never the AM''s (spec sales_head/bh)');
select is(pg_temp.matrix($q$ update public.brands set health_updated_at = now() - interval '9 days' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 0 0 42501 0 0 0 0 42501 0'),
  'brands: nobody backdates the system''s health_updated_at (round 3, QA O-1: the top and the Head of Sales too)');
select is(pg_temp.matrix($q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000016' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 42501 0 0 0 0 42501 0'),
  'H1: only the Founder, the BH and the Head of Sales hand b1 to another Account Manager');
select is(pg_temp.matrix($q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000006' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 0 0 42501 0 0 0 0 42501 0'),
  'H1: and only to an Account Manager (the Sales executive refused, for every writer)');
select throws_ok(
  $$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000003' where id = 'b0000000-0000-4000-8000-000000000001' $$,
  '42501', 'brands.account_manager_id: names only an Account Manager (docs/04 §1)',
  'H1: the value rule holds for every caller, migrations and seeds included');
select is(
  (select count(*)::int from public.brands b left join public.people p on p.id = b.account_manager_id
   where p.role is distinct from 'account_manager'),
  0, 'seed: every brand''s account_manager_id names an Account Manager (demo-internal-lab and placeholder-fitness reassigned)');
-- opportunities: OPP-0006 (AM: the AM; owner: the Sales executive).
select is(pg_temp.matrix($q$ update public.opportunities set account_manager_id = 'a0000000-0000-4000-8000-000000000016' where code = 'OPP-0006' $q$),
  pg_temp.want('1 1 0 0 1 42501 42501 42501 0 0 0 0 0 0'),
  'H1 (H1a, B7): Sales Ops, the owner and the AM never set the opportunity''s AM; the BH and the Head of Sales do (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.opportunities set account_manager_id = public.current_person_id() where code = 'OPP-0006' $q$),
  pg_temp.want('42501 42501 0 0 42501 42501 42501 1 0 0 0 0 0 0'),
  'H1: nobody names themselves AM unless they are the AM already (the AM''s no-op passes) (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.matrix($q$ update public.opportunities set next_action = 'Call back (fictional)' where code = 'OPP-0006' $q$),
  pg_temp.want('1 1 0 0 1 1 1 1 0 0 0 0 0 0'),
  'H1 control: the opportunity''s writers change its other fields (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.opportunities (code, company_name, source, account_manager_id)
                             values ('W27-OPP', 'Fixture Co (fictional)', 'website', 'a0000000-0000-4000-8000-000000000008') $q$),
  pg_temp.want('1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501'),
  'H1: a new opportunity names an AM only when filed by the BH or the Head of Sales (Sales Ops, an opportunity filer, refused), or by that AM in its own name (P2-T11: the Founder too)');
-- proposals: P1 on OPP-0006, prepared by the TL; filed as postgres.
insert into public.proposals (id, opportunity_id, version, status, prepared_by, value, monthly_value, term_months) values
  ('27e50000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 1, 'in_review',
   'a0000000-0000-4000-8000-000000000009', 18000000, 1500000, 12);
select is(pg_temp.matrix($q$ update public.proposals set prepared_by = 'a0000000-0000-4000-8000-000000000015' where id = '27e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 42501 42501 42501 0 0 0 0 0 0'),
  'H1: prepared_by is frozen after insert, for every writer of the proposal (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.matrix($q$ update public.proposals set file_url = 'https://example.test/p1' where id = '27e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 1 1 1 0 0 0 0 0 0'),
  'H1 control: the proposal''s other fields change (P2-T11: the Founder too)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.proposals (opportunity_id, version, prepared_by) values ('c0000000-0000-4000-8000-000000000006', 2, 'a0000000-0000-4000-8000-000000000006') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.proposals (opportunity_id, version, prepared_by) values ('c0000000-0000-4000-8000-000000000006', 2, 'a0000000-0000-4000-8000-000000000009') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.proposals (opportunity_id, version) values ('c0000000-0000-4000-8000-000000000006', 2) $q$),
  '42501 1 1', 'H1: a new proposal names only a Team Lead as preparer (or none)');
select is(pg_temp.matrix($q$ update public.proposals set status = 'approved', approved_at = now() where id = '27e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 42501 42501 42501 0 0 0 0 0 0'),
  'approvals: nobody writes approved_at by hand (P2-T11: the Founder reaches the row now, and the guard refuses)');
-- contracts: C1 on b1, written as postgres.
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee) values
  ('27e60000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'draft', current_date, 5000000);
select is(pg_temp.matrix($q$ update public.contracts set gst_rate = 12 where id = '27e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 42501 0 0 0 0 0 0 0 1 0'),
  'contracts: the GST rate is Finance''s only (spec @finance; round 3, QA O-3: pin changed, the BH and the Head of Sales are refused) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.contracts set monthly_fee = 6000000 where id = '27e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 0 0 0 0 0 42501 0'),
  'contracts: the fee is the Head of Sales''s and the BH''s, never Finance''s (spec sales_head) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.contracts set brand_id = 'b0000000-0000-4000-8000-000000000002' where id = '27e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 0 0 0 0 0 42501 0'),
  'contracts: nor the brand (the AM has no contract write at all, docs/04 §3 S) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.contracts set approved_by = public.current_person_id() where id = '27e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 0 0 0 0 0 0 0 42501 0'),
  'approvals: nobody writes contracts.approved_by by hand (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000005',
    $q$ insert into public.contracts (brand_id, pricing_model, start_on, approved_by) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date, 'a0000000-0000-4000-8000-000000000001') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005',
    $q$ insert into public.contracts (brand_id, pricing_model, start_on) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date) $q$),
  '42501 1', 'approvals: a contract is never filed as approved');

-- =====================================================================================================
-- 5. Departments and people
-- =====================================================================================================
select is(pg_temp.matrix($q$ update public.departments set daily_update_fields = '[{"code": "posts", "label": "Posts", "type": "number", "required": true}]'
                             where code = 'social_media' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 1 0 0 1'),
  'departments: the social media Team Lead writes its daily update fields (spec tl); the department writers too');
select is(pg_temp.matrix($q$ update public.departments set name = name || ' (x)' where code = 'social_media' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 1 0 0 1'),
  'departments: nothing else of its department (the name refused)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.departments set daily_update_fields = '[]' where code = 'studio' $q$),
  '0', 'departments: nor another department''s fields');
-- people: own avatar; the Team Lead's capacity; HR's directory; the managers.
select is(pg_temp.matrix($q$ update public.people set avatar_url = 'https://example.test/a.png' where id = public.current_person_id() $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 1'),
  'people: everyone changes their own avatar');
select is(pg_temp.matrix($q$ update public.people set display_name = display_name || '!' where id = public.current_person_id() $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'people: and nothing else of their own row (HR included: never its own row)');
select is(pg_temp.matrix($q$ update public.people set capacity_points_per_week = 30 where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 42501 1 0 0 0'),
  'people: the Employee''s capacity is set by its Team Lead and by HR, not by the Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set designation = 'Senior Executive' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 42501 1 0 0 0'),
  'people: the Team Lead (and the Employee itself) change nothing else of the Employee (HR does) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = null where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, employment_status, unit_id, department_id)
        select 'no.manager@kigantoglobal.test', 'No Manager', 'employee', 'active', d.unit_id, d.id from public.departments d where d.code = 'social_media' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, employment_status, manager_id, unit_id, department_id)
        select 'with.manager@kigantoglobal.test', 'With Manager', 'employee', 'active', 'a0000000-0000-4000-8000-000000000009', d.unit_id, d.id
        from public.departments d where d.code = 'social_media' $q$),
  '42501 42501 1', 'people (P1-T04 QA round 2): HR never leaves an active person below the top without a manager');
select ok(
  (select p.prosrc ~ 'sign-in links by work_email\) \(docs/04 §7\)' from pg_proc p where p.oid = 'private.guard_people()'::regprocedure),
  'people: the work_email guard message ends with (docs/04 §7) like the others (P1-T03 security round 3)');
-- set_person_role: Founder any role; BH below the top; HR the three base roles; never one's own.
select is(
  (select string_agg(u.who || ' ' || pg_temp.run_as(u.id, $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000010', 'business_head') $q$), ' | ' order by u.n)
   from pg_temp.users u),
  pg_temp.want('1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'set_person_role: only the Founder sets a top role (Business Head)');
select is(
  (select string_agg(u.who || ' ' || pg_temp.run_as(u.id, $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000010', 'team_lead') $q$), ' | ' order by u.n)
   from pg_temp.users u),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'set_person_role: the Founder and the BH set a post-holding role');
select is(
  (select string_agg(u.who || ' ' || pg_temp.run_as(u.id, $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000010', 'sales_exec') $q$), ' | ' order by u.n)
   from pg_temp.users u),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'),
  'set_person_role: HR sets employee, sales_exec and talent');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000002', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000002', 'founder') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000009', 'employee') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000002', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000001', 'employee') $q$),
  '42501 42501 42501', 'set_person_role: never one''s own; HR never demotes a post holder; the BH never touches the Founder');
-- P1-T20 (QA P1-T04b O-11): Talent leads the talent department, and a department lead keeps the role
-- until the post is handed on; hand it on first, so this checks the role rule alone.
update public.departments set lead_person_id = null where code = 'talent';
insert into kept select 'ROLE', pg_temp.keep_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000012', 'sales_exec') $q$);
select is((select v from kept where k = 'ROLE')
  || ' ' || (select role::text || ' ' || (role_changed_at = now())::text || ' ' || (updated_by = 'a0000000-0000-4000-8000-000000000001')::text
             from public.people where id = 'a0000000-0000-4000-8000-000000000012'),
  '1 sales_exec true true', 'set_person_role: the change is kept, role_changed_at set, the stamp records the Founder');
insert into kept select 'TOP', pg_temp.keep_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000001', '{"designation": "Founder and CEO"}') $q$);
select is((select v from kept where k = 'TOP')
  || ' ' || (select designation from public.people where id = 'a0000000-0000-4000-8000-000000000001')
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000002', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000002', '{"designation": "x"}') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000010', '{"designation": "x"}') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000002', '{"role": "employee"}') $q$),
  '1 Founder and CEO 42501 42501 42501',
  'edit_top_person: the Founder edits its own row''s descriptive fields; not the BH; not other rows; not the role');

-- =====================================================================================================
-- 6. Requests, imports, settings, alerts
-- =====================================================================================================
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, decided_by, decided_at) values
  ('27e70000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', current_date + 10, current_date + 11, 'casual', 'declined',
   'a0000000-0000-4000-8000-000000000009', now() - interval '1 day'),
  ('27e70000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', current_date + 20, current_date + 21, 'casual', 'pending', null, null);
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.leave_requests set status = 'pending' where id = '27e70000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.leave_requests set status = 'approved' where id = '27e70000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.leave_requests set decided_by = null where id = '27e70000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501', 'L-4: a declined leave is never re-opened or flipped, and its decider never cleared');
insert into kept select 'LEAVE', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.leave_requests set status = 'approved', decided_by = 'a0000000-0000-4000-8000-000000000002', decided_at = now() - interval '5 days'
        where id = '27e70000-0000-4000-8000-000000000002' $q$);
select is((select v from kept where k = 'LEAVE')
  || ' ' || (select decided_by::text || ' ' || (decided_at = now())::text from public.leave_requests where id = '27e70000-0000-4000-8000-000000000002')
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.leave_requests set status = 'cancelled' where id = '27e70000-0000-4000-8000-000000000002' $q$),
  '1 a0000000-0000-4000-8000-000000000009 true 1',
  'L-4: the TL approves; the database records the TL and the time (not the ones sent); the Employee may still cancel approved leave');
insert into public.hr_requests (id, person_id, summary, status) values
  ('27e70000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', 'Fictional query', 'resolved');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.hr_requests set status = 'open' where id = '27e70000-0000-4000-8000-000000000003' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.hr_requests set resolved_at = now() - interval '3 days' where id = '27e70000-0000-4000-8000-000000000003' $q$),
  '42501 42501', 'L-4: a resolved HR request is not re-opened, nor its resolution time rewritten');
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status, decider_id, decided_at) values
  ('27e70000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000004',
   'Fictional reason', 'declined', 'a0000000-0000-4000-8000-000000000009', now() - interval '1 day');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.access_requests set status = 'approved' where id = '27e70000-0000-4000-8000-000000000004' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.access_requests set decision_note = 'More context (fictional)' where id = '27e70000-0000-4000-8000-000000000004' $q$),
  '22023 22023', 'L-4: a declined access request is not flipped to approved (P1-T17: a decided request is frozen, its note included)');
-- Setup requests (L-7): the approver docs/04 §7 gives the kind. (P1-T21 r2, security L-2: each request is
-- for someone whose role asks for that kind, so the department lead is the Team Lead (09) of their own
-- department, the unit head the DMH (03), the brand's AM an Account Manager (08); was the employee 10.)
select is(
  (select string_agg(k || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
             format($q$ insert into public.setup_requests (person_id, kind, scope_id, approver_id)
                        values (%L, %L, %L, %L) $q$, p, k, s, a)), ', ' order by k, a)
   from (values ('a0000000-0000-4000-8000-000000000009', 'department_lead', (select id from public.departments where code = 'social_media')::text, 'a0000000-0000-4000-8000-000000000002'),
                ('a0000000-0000-4000-8000-000000000009', 'department_lead', (select id from public.departments where code = 'social_media')::text, 'a0000000-0000-4000-8000-000000000011'),
                ('a0000000-0000-4000-8000-000000000003', 'unit_head', (select id from public.business_units where code = 'studio')::text, 'a0000000-0000-4000-8000-000000000001'),
                ('a0000000-0000-4000-8000-000000000003', 'unit_head', (select id from public.business_units where code = 'studio')::text, 'a0000000-0000-4000-8000-000000000002'),
                ('a0000000-0000-4000-8000-000000000008', 'brand_account_manager', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005'),
                ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008'),
                ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009'),
                ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000014')) v(p, k, s, a)),
  'brand_account_manager 1, brand_member 1, brand_member 1, brand_member 42501, department_lead 1, department_lead 42501, unit_head 1, unit_head 42501',
  'L-7: HR names only the approver of the kind (BH, Founder, Head of Sales, the brand''s AM or the joiner''s TL)');
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id) values
  ('27e70000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000008');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.setup_requests set approver_id = 'a0000000-0000-4000-8000-000000000011' where id = '27e70000-0000-4000-8000-000000000005' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.setup_requests set note = 'Context (fictional)' where id = '27e70000-0000-4000-8000-000000000005' $q$),
  '42501 1', 'L-7: HR never re-points the approver afterwards; the note passes');
-- Imports (R2-L3). Since P1-T18 (18_imports) an import is created only by import_start (imports_insert is
-- false), which files it as validating without counts; P1-T18's imports_bookkeeping guards the same columns.
-- The fixture is the Portal Admin's upload, inserted as postgres.
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ insert into public.imports (sheet, file_name, status) values ('brands', 'b.csv', 'applied') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ insert into public.imports (sheet, file_name, rows_ok) values ('brands', 'b.csv', 10) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ insert into public.imports (sheet, file_name) values ('brands', 'b.csv') $q$),
  '42501 42501 42501', 'R2-L3: no upload is filed directly, with or without counts (import_start only, P1-T18)');
insert into public.imports (id, sheet, file_name, created_by)
  values ('27e80000-0000-4000-8000-000000000001', 'brands', 'b.csv', 'a0000000-0000-4000-8000-000000000014');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ update public.imports set status = 'applied', applied_at = now() where id = '27e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ update public.imports set rows_ok = 10, rows_error = 0 where id = '27e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ update public.imports set errors = '[]' where id = '27e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ update public.imports set status = 'cancelled' where id = '27e80000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501 1', 'R2-L3: the uploader never applies it nor writes the counts or errors; it cancels it');
-- settings.timezone (P1-T06 R2-I2).
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ update public.settings set value = '"Mars/Olympus"' where key = 'timezone' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ update public.settings set value = '5.5' where key = 'timezone' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ update public.settings set value = '"Asia/Kolkata"' where key = 'timezone' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ update public.settings set value = '"Europe/London"' where key = 'timezone' $q$),
  '22023 22023 1 1', 'settings.timezone: only a pg_timezone_names name is kept');
select throws_ok($$ update public.settings set value = '"Not/AZone"' where key = 'timezone' $$, '22023',
  'settings.timezone: must be a time zone name such as "Asia/Kolkata" (pg_timezone_names)',
  'settings.timezone: the rule holds for every caller');
-- Alerts: round 3, the alert columns moved to P1-T13's guard (QA D-3).
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path)
select '27e90000-0000-4000-8000-000000000001', r.code, 'w27:task:K1', 'task', '27e10000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000010', 'medium', 'Fixture', 'Fixture alert (fictional)', '/tasks'
from public.alert_rules r where r.code = 'task_overdue';
select is(
  (select count(*)::int from pg_trigger where tgrelid = 'public.alerts'::regclass and tgname = 'guard_columns')
  + (select count(*)::int from private.column_guard_rules() g where g.table_name = 'alerts'),
  0, 'round 3 (QA D-3): 05c has no alerts rule; the alert columns are P1-T13''s own guard''s (L-5 routed there)');

-- =====================================================================================================
-- 7. audit_log
-- =====================================================================================================
-- P1-T09 security I-2: reviews and attachments on records whose content the Founder cannot read (an HR
-- request, a person) are not readable through the audit log either; on a task they are.
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values
  ('27ea0000-0000-4000-8000-000000000001', 'hr_request', '27e70000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', 'approved', 'SECRET-HR-NOTE'),
  ('27ea0000-0000-4000-8000-000000000002', 'task', '27e10000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'approved', 'Task note');
insert into public.attachments (id, record_type, record_id, storage_path, name) values
  ('27ea0000-0000-4000-8000-000000000003', 'person', 'a0000000-0000-4000-8000-000000000010', 'person/x.pdf', 'SECRET-offer-letter.pdf'),
  ('27ea0000-0000-4000-8000-000000000004', 'task', '27e10000-0000-4000-8000-000000000001', 'task/y.pdf', 'brief.pdf');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000001', $q$ select count(*)::text from public.reviews where id = '27ea0000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000001', $q$ select count(*)::text from public.attachments where id = '27ea0000-0000-4000-8000-000000000003' $q$),
  '1 0', 'I-2 premise: the Founder reads the HR request''s review (P2-T11: he answers HR requests) but not the person''s file on their tables');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000001',
    $q$ select string_agg(table_name || ':' || count, ',' order by table_name) from (
          select table_name, count(*)::text as count from public.audit_log
          where record_id in ('27ea0000-0000-4000-8000-000000000001', '27ea0000-0000-4000-8000-000000000002',
                              '27ea0000-0000-4000-8000-000000000003', '27ea0000-0000-4000-8000-000000000004')
          group by table_name) x $q$),
  'attachments:1,reviews:2',
  'I-2: through audit_log the Founder reads the two reviews and the task''s file, not the person''s file (P2-T11: the HR request''s review too)');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000001',
    $q$ select count(*)::text from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where (after::text || coalesce(before::text, '')) ~ 'SECRET-offer' $q$),
  '0', 'I-2: no audit row the Founder reads holds the hidden file name');
-- R2-L1 (P1-T09 security round 2): neither check takes caller-chosen images. can_read_audit_content takes
-- the audit row id only and answers what a select on audit_log would show the caller; the remark check with
-- images (can_see_thread_audit_row) is not executable by signed-in users.
select is(
  (select string_agg(p.oid::regprocedure::text || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, ', '
                     order by p.proname)
   from pg_proc p where p.pronamespace = 'public'::regnamespace
                    and p.proname in ('can_read_audit_content', 'can_see_thread_audit_row')),
  'can_read_audit_content(bigint) true, can_see_thread_audit_row(text,uuid,jsonb,jsonb) false',
  'R2-L1: the audit content check takes only an audit row id; the image-taking remark check is not callable by authenticated');
-- For each user: the HR request's review row, the task's review row, a remark-free table row (the person's
-- attachment), an id with no audit row. The answer is exactly the row's visibility in audit_log: the Founder
-- the task's review only; nobody else anything; a missing id is the same false as a hidden one.
select is(pg_temp.matrix(format($q$ select 1 where
                                     (select string_agg(public.can_read_audit_content(x.id)::text, '/' order by x.n)
                                      from (values (1, %1$s::bigint), (2, %2$s::bigint), (3, %3$s::bigint), (4, -1::bigint)) x(n, id))
                                   = (select string_agg((exists (select 1 from public.audit_log l where l.id = x.id))::text, '/' order by x.n)
                                      from (values (1, %1$s::bigint), (2, %2$s::bigint), (3, %3$s::bigint), (4, -1::bigint)) x(n, id)) $q$,
    (select max(id) from public.audit_log where table_name = 'reviews' and record_id = '27ea0000-0000-4000-8000-000000000001'),
    (select max(id) from public.audit_log where table_name = 'reviews' and record_id = '27ea0000-0000-4000-8000-000000000002'),
    (select max(id) from public.audit_log where table_name = 'attachments' and record_id = '27ea0000-0000-4000-8000-000000000003'))),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 1'),
  'R2-L1: can_read_audit_content(id) equals the row''s visibility in audit_log, for every user (a missing id: false, like a hidden one)');
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000001', format($q$ select array_to_string(array[
      public.can_read_audit_content(%s), public.can_read_audit_content(%s), public.can_read_audit_content(-1)]::text[], ' ') $q$,
    (select max(id) from public.audit_log where table_name = 'reviews' and record_id = '27ea0000-0000-4000-8000-000000000001'),
    (select max(id) from public.audit_log where table_name = 'reviews' and record_id = '27ea0000-0000-4000-8000-000000000002'))),
  'true true false',
  'can_read_audit_content as the Founder: the HR request''s review (P2-T11) and the task''s review yes, no audit row no');
-- P1-T05b security L2: service_role inserts only who, what and where.
select is(
  array(select column_name::text from information_schema.column_privileges
        where table_schema = 'public' and table_name = 'audit_log' and grantee = 'service_role' and privilege_type = 'INSERT'
        order by 1),
  array['action', 'actor_id', 'actor_role', 'ip', 'record_id', 'table_name'],
  'L2: service_role INSERT on audit_log only on actor_id, actor_role, action, table_name, record_id and ip');
select is(
  (select has_table_privilege('service_role', 'public.audit_log', 'INSERT')::text
          || ' ' || has_column_privilege('service_role', 'public.audit_log', 'at', 'INSERT')::text
          || ' ' || has_column_privilege('service_role', 'public.audit_log', 'after', 'INSERT')::text),
  'false false false', 'L2: no table INSERT, nor on at or after (no backdated events, no planted images)');
-- P1-T05b security L1: no extension lives in schema public.
select is((select count(*)::int from pg_extension e where e.extnamespace = 'public'::regnamespace), 0,
  'L1: pg_extension has no row in schema public');

select * from finish();
rollback;
