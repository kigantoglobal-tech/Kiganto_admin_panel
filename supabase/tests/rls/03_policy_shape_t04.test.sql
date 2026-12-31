-- P1-T04: shape of the RLS helpers (02b) and of the policies on the 82 tables P1-T03 does not cover
-- (spec modules Work, Performance ads, Social media, SEO, Influencers, Studio, AI and Tech, Insight,
-- Management, People, Collaboration, Platform), plus the whole-schema checks of the P1-T04 criteria.
-- Behaviour per user is in 15_work .. 23_platform.
begin;
select plan(42);

create temp table t04_helpers (fn text) on commit drop;
insert into t04_helpers values
  ('can_oversee_department'), ('can_lead_department'), ('can_see_department'), ('can_see_brand_work'), ('can_edit_brand_work'),
  ('can_see_project_row'), ('can_see_project'), ('can_edit_project'), ('can_write_project'), ('can_work_on_project'),
  ('can_link_release'), ('can_see_task_row'), ('can_see_task'), ('can_edit_task'), ('can_write_task'),
  ('can_see_blocker_for'), ('can_raise_blocker_for'), ('can_edit_blocker_for'), ('can_see_department_summary'), ('can_see_person_work'),
  ('can_see_daily_update'), ('can_edit_daily_update'), ('can_log_daily_item'), ('can_see_meeting_row'), ('can_see_meeting'),
  ('can_edit_meeting'), ('can_see_meeting_guests'), ('can_link_meeting'), ('can_see_handoff_for'), ('can_edit_handoff_for'),
  ('can_write_handoff'), ('can_review'), ('can_see_studio_item_row'), ('can_see_studio_item'), ('can_link_studio_item'),
  ('can_see_ad_account'), ('can_edit_ad_account'), ('can_link_ad_campaign'), ('can_link_ad_creative'), ('can_see_social_account'),
  ('can_see_content_item_row'), ('can_link_content'), ('can_see_seo_site'), ('can_edit_seo_site'), ('can_see_influencer_campaign'),
  ('can_edit_influencer_campaign'), ('can_approve_campaign_creator'), ('can_see_influencer_pool'), ('can_edit_influencer_pool'), ('can_see_creator'),
  ('can_see_creator_contacts'), ('can_link_outreach'), ('can_see_competitor'), ('can_edit_insight'), ('can_edit_competitor'),
  ('can_see_decision_row'), ('can_raise_decision'), ('can_see_kpi_scope'), ('can_edit_kpi_scope'), ('can_see_performance_review_row'),
  ('can_write_performance_review'), ('can_manage_person'), ('can_see_onboarding_item'), ('can_see_joiner_setup_row'), ('can_see_setup_request_row'),
  ('can_see_requisition'), ('can_edit_requisition'), ('can_see_candidates_of'), ('can_edit_candidates_of'), ('can_see_candidate_contacts'),
  ('can_see_work_sheet'), ('can_see_alert_for'), ('can_decide_access_request'), ('can_see_record'), ('can_see_audit_row'),
  ('can_edit_setting'), ('can_see_saved_view'), ('can_decide_request_of'), ('can_edit_alert_rule');

create temp table t04_tables (t text, module text) on commit drop;
insert into t04_tables values
  ('projects', 'work'), ('project_members', 'work'), ('milestones', 'work'), ('tasks', 'work'), ('task_events', 'work'),
  ('task_templates', 'work'), ('blockers', 'work'), ('handoffs', 'work'), ('reviews', 'work'), ('daily_updates', 'work'),
  ('daily_update_items', 'work'), ('department_summaries', 'work'), ('meetings', 'work'), ('meeting_participants', 'work'),
  ('calendar_busy', 'work'),
  ('ad_accounts', 'agency'), ('ad_campaigns', 'agency'), ('ad_metrics_daily', 'agency'), ('ad_spend_intraday', 'agency'),
  ('ad_creatives', 'agency'), ('ad_change_log', 'agency'), ('tracking_checks', 'agency'), ('social_accounts', 'agency'),
  ('social_metrics_daily', 'agency'), ('content_items', 'agency'), ('qc_templates', 'agency'), ('seo_sites', 'agency'),
  ('seo_metrics_daily', 'agency'), ('seo_keywords', 'agency'), ('seo_issues', 'agency'), ('creators', 'agency'),
  ('creator_outreach', 'agency'), ('influencer_campaigns', 'agency'), ('campaign_creators', 'agency'),
  ('studio_items', 'studio'),
  ('defects', 'tech'), ('releases', 'tech'), ('incidents', 'tech'), ('evaluations', 'tech'),
  ('competitors', 'insight'), ('competitor_snapshots', 'insight'), ('recommendations', 'insight'), ('budget_plans', 'insight'),
  ('client_reports', 'insight'), ('client_report_deliveries', 'insight'), ('whatsapp_stops', 'insight'),
  ('decisions', 'management'), ('kpi_definitions', 'management'), ('kpi_targets', 'management'),
  ('kpi_measurements', 'management'), ('performance_reviews', 'management'),
  ('requisitions', 'people'), ('requisition_events', 'people'), ('candidates', 'people'), ('candidate_stages', 'people'), ('interviews', 'people'), ('interview_feedback', 'people'), ('leave_requests', 'people'), ('hr_requests', 'people'),
  ('employee_onboarding_items', 'people'), ('policy_acknowledgements', 'people'), ('role_profiles', 'people'),
  ('joiner_setups', 'people'), ('setup_requests', 'people'), ('sheet_templates', 'people'), ('sheet_template_columns', 'people'),
  ('work_sheets', 'people'), ('work_sheet_columns', 'people'), ('work_sheet_rows', 'people'), ('person_setup_steps', 'people'),
  ('handovers', 'people'),
  ('threads', 'collab'), ('thread_messages', 'collab'), ('thread_participants', 'collab'), ('message_reactions', 'collab'),
  ('chats', 'collab'), ('chat_members', 'collab'), ('chat_messages', 'collab'),  -- P5-CHAT
  ('notifications', 'collab'), ('notification_preferences', 'collab'), ('person_settings', 'collab'),
  ('push_subscriptions', 'collab'), ('alert_rules', 'collab'), ('alerts', 'collab'), ('alert_events', 'collab'),
  ('access_requests', 'collab'),
  ('attachments', 'platform'), ('integration_connections', 'platform'), ('sync_runs', 'platform'), ('imports', 'platform'),
  ('settings', 'platform'), ('sheet_files', 'platform'), ('sheet_tabs', 'platform'), ('sheet_rows', 'platform'), ('saved_views', 'platform'), ('audit_log', 'platform');

select is(
  array(select module || ' ' || count(*) from t04_tables group by module order by module),
  '{"agency 19","collab 15","insight 7","management 5","people 20","platform 10","studio 1","tech 4","work 15"}'::text[],
  'the 82 P1-T04 tables, calendar_busy (P2-T08) and 13 of later tasks by module (02_policy_shape has the other 33 of the 129)');

-- =====================================================================================================
-- Helpers
-- =====================================================================================================
select is(
  (select count(*)::int from pg_proc p join t04_helpers h on h.fn = p.proname where p.pronamespace = 'public'::regnamespace),
  79, 'the 79 P1-T04 helpers exist in public, one signature each (round 2: can_decide_request_of, M-1; can_edit_alert_rule, QA D-6)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join t04_helpers h on h.fn = p.proname
     where p.pronamespace = 'public'::regnamespace
       and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=public, pg_temp']) $$,
  'helpers (can_see_record included since round 2): security definer, stable, search_path = public, pg_temp');
-- Round 2 (security H-2, P1-T09 requirement): the record content check is a private definer function
-- that decides from current_person_id() and the record's own data, never from the caller's RLS.
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid = 'private.can_read_record_content(text, uuid)'::regprocedure
       and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'private.can_read_record_content: security definer, stable, search_path set; not executable by anon or authenticated (policies reach it through can_see_record)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join t04_helpers h on h.fn = p.proname
     where p.pronamespace = 'public'::regnamespace
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
            or not has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'helpers: EXECUTE revoked from PUBLIC and anon, granted to authenticated');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('delivery_brand', 'in_project_team', 'in_project', 'work_unit_ids', 'work_department_ids',
                       'in_department')
     and p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  6, 'the 6 private building blocks that read tables: definer, stable, search_path set, run only inside the public helpers');
-- The three constant lists read no table: immutable and invoker (nothing to read across RLS).
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('portal_admin_audit_tables', 'portal_admin_setting_keys', 'integration_alert_rules')
     and not p.prosecdef and p.provolatile = 'i' and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  3, 'the 3 private constant lists: immutable, invoker, search_path set, run only inside the public helpers');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('daily_updates_hidden', 'meeting_participants_hidden', 'creators_hidden', 'candidates_hidden',
                       'leave_requests_hidden', 'hr_requests_hidden', 'joiner_setups_hidden', 'work_sheets_hidden')
     and p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  8, 'the 8 hidden-column accessors: definer, stable, search_path set; authenticated only (they check row and column)');
select is(
  public.can_see_brand_work('b0000000-0000-4000-8000-000000000001', 'social_media')
  or public.can_see_task('d0000000-0000-4000-8000-000000000001')
  or public.can_see_record('task', 'd0000000-0000-4000-8000-000000000001')
  or public.can_see_audit_row('settings') or public.can_edit_setting('timezone')
  or public.can_see_influencer_pool() or public.can_see_kpi_scope('company', null),
  false, 'signed out (no request.jwt.claims): the helpers grant nothing');

-- =====================================================================================================
-- Policies
-- =====================================================================================================
select is_empty(
  $$ select t.t from t04_tables t join pg_class c on c.relname = t.t and c.relnamespace = 'public'::regnamespace
     where not c.relrowsecurity $$,
  'RLS is on for the 90 tables');
select results_eq(
  $$ select t.t, coalesce((select string_agg(p.cmd, ',' order by p.cmd) from pg_policies p
                          where p.schemaname = 'public' and p.tablename = t.t), '')
     from t04_tables t order by 1 $$,
  $$ select t, 'INSERT,SELECT,UPDATE' from t04_tables order by 1 $$,
  'each of the 96 tables has exactly one select, one insert and one update policy (288 policies)');
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t04_tables t on t.t = p.tablename
     where p.schemaname = 'public' and (p.roles <> '{authenticated}'::name[] or p.permissive <> 'PERMISSIVE') $$,
  'every policy on them is permissive and applies to authenticated only');
select is_empty(
  $$ select tablename || '.' || policyname || ' (' || cmd || ')' from pg_policies
     where schemaname = 'public' and cmd in ('DELETE', 'ALL') $$,
  'G-02: no DELETE or FOR ALL policy anywhere in public');
-- Every public table has RLS on and a SELECT policy; no table needs a documented exception.
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and (not c.relrowsecurity
            or not exists (select 1 from pg_policies p
                           where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'SELECT')) $$,
  'every public table has RLS on and a SELECT policy (no exceptions)');
select is(
  (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
  129, 'public has 129 tables (33 in 02_policy_shape, 96 here)');
select is(
  (select count(*)::int from pg_policies where schemaname = 'public'), 387,
  'public has 387 policies: 3 per table (99 in 02_policy_shape, 288 here)');
select is_empty(
  $$ with p as (
       select p.tablename || '.' || p.policyname as name,
              coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as expr
       from pg_policies p join t04_tables t on t.t = p.tablename
       where p.schemaname = 'public'),
     re as (
       select '(current_person_id|my_role|is_top|in_line_of|my_department_ids|my_unit_ids|delegated_to_me|manages_brand|can_[a-z_]+)\(' as fn)
     select p.name from p, re
     where regexp_count(p.expr, re.fn) <> regexp_count(p.expr, 'SELECT (public\.)?' || re.fn) $$,
  'every helper call in these policies is written as (select fn(...))');
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t04_tables t on t.t = p.tablename
     where p.schemaname = 'public'
       and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* '(user_metadata|auth\.jwt|auth\.uid)' $$,
  'G-04: no policy reads user_metadata or the JWT directly');
-- QA D1 (P1-T03 round 2): a select policy never looks its own row up by id. One documented exception:
-- creators_select calls can_see_creator(creators.id), which reads only the caller's role and
-- campaign_creators, never creators itself, so INSERT ... RETURNING works (16_agency checks it).
-- A second one since P1-T04b (05d, P1-T09 security R2-L1): audit_log_select calls
-- can_read_audit_content(audit_log.id) for six tables, so the check reads the real audit row and never takes
-- caller-chosen images. audit_log is never written through the API (authenticated has no INSERT on it, and
-- service_role bypasses RLS), so no INSERT ... RETURNING ever meets this policy.
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p join t04_tables t on t.t = p.tablename
     where p.schemaname = 'public' and p.cmd = 'SELECT'
       and p.qual ~ ('\(\s*' || p.tablename || '\.id\s*\)')
       and p.tablename || '.' || p.policyname not in ('creators.creators_select', 'audit_log.audit_log_select') $$,
  'no select policy looks its own row up by id (creators_select and audit_log_select documented)');
-- LOG P1-T04 decision 9: can_see_record refuses record_type 'alert', and its map names no table whose
-- select policy calls it (alerts, reviews, attachments), so no select policy can recurse through it.
-- (22_collab checks the behaviour.)
select is_empty(
  $$ select p.tablename::text from pg_policies p, pg_proc f
     where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'can_see_record'
       and f.oid = 'private.can_read_record_content(text, uuid)'::regprocedure
       and (f.prosrc ~ ('from public\.' || p.tablename || ' x\M') or f.prosrc ~ ('private\.' || p.tablename || '_hidden\(')) $$,
  'can_read_record_content maps no table whose select policy calls it (no circular rule; record_type alert refused)');
-- Round 2 (security H-2): the content check follows each mapped table's select policy by hand (it is a
-- definer function), and checks hidden columns through the table's accessor.
-- (a) A mapped table that hides columns from authenticated is checked through its accessor, never by
--     its row alone.
select is_empty(
  $$ select c.relname::text from pg_class c, pg_proc f
     where f.oid = 'private.can_read_record_content(text, uuid)'::regprocedure
       and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and f.prosrc ~ ('from public\.' || c.relname || ' x\M')
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT'))
       -- P1-T14 round 2: projects hides only value (money, docs/04 §6); the project check reads id, owner,
       -- brand, department and unit, the columns projects_select itself uses, so no hidden column decides it.
       -- P3-T01 round 2: sync_runs hides the runner's own saved place and Vault name, from everyone; the check
       -- is the reader's role, as in sync_runs_select.
       -- P4-T05: performance_reviews hides only kpi_snapshot. Whoever reads the row reads the numbers through
       -- performance_review_kpis, which holds back money from HR; no hidden column decides who reads the review.
       -- P5 go-live: imports hides only the hash of the file, from everyone; the check is the uploader and the reader's role.
       and c.relname not in ('projects', 'sync_runs', 'performance_reviews', 'imports') $$,
  'H-2: no record table that hides columns is checked by its row alone (projects: value only, not in its rule; sync_runs: by role only; performance_reviews: the KPI numbers only; imports: the hash only)');
select is(
  array(select c.relname::text from pg_class c, pg_proc f
        where f.oid = 'private.can_read_record_content(text, uuid)'::regprocedure
          and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and f.prosrc ~ ('private\.' || c.relname || '_hidden\(')
          and to_regprocedure('private.' || c.relname || '_hidden(uuid)') is not null
        order by 1),
  '{candidates,contracts,creators,daily_updates,hr_requests,joiner_setups,leave_requests,opportunities,proposals,work_sheets}'::text[],
  'H-2: the ten record types checked at content level, through their accessors');
-- (b) Every helper a row-checked table's select policy calls appears in the content check, so a policy
--     that starts using a new rule fails here until the content check follows it. (24_security_r2
--     compares the answers row by row for the 14 users.)
select is_empty(
  $$ select distinct p.tablename::text || ': ' || m[1]
     from pg_policies p, pg_proc f, regexp_matches(p.qual, 'public\.([a-z_]+)\(', 'g') m
     where f.oid = 'private.can_read_record_content(text, uuid)'::regprocedure
       and p.schemaname = 'public' and p.cmd = 'SELECT'
       and f.prosrc ~ ('from public\.' || p.tablename || ' x\M')
       and m[1] <> 'current_person_id'
       and position('public.' || m[1] || '(' in f.prosrc) = 0 $$,
  'H-2: every helper in the select policy of a row-checked record table is used by can_read_record_content');
-- Round 2 (security M-3): the performance review column guard, as P1-T03's guards (02_policy_shape).
select is(
  array(select tg.tgname::text || ' -> ' || pr.proname::text || ' ' || tg.tgtype
        from pg_trigger tg join pg_proc pr on pr.oid = tg.tgfoid
        where tg.tgrelid = 'public.performance_reviews'::regclass and tg.tgname like 'guard\_%'),
  array['guard_performance_reviews -> guard_performance_reviews 19'],
  'performance_reviews: the before-update row guard exists');
-- Round 2 (QA D-6): the alert_rules column guard (the Portal Admin changes enabled and params only).
select is(
  array(select tg.tgname::text || ' -> ' || pr.proname::text || ' ' || tg.tgtype
        from pg_trigger tg join pg_proc pr on pr.oid = tg.tgfoid
        where tg.tgrelid = 'public.alert_rules'::regclass and tg.tgname like 'guard\_%'),
  array['guard_alert_rules -> guard_alert_rules 19'],
  'alert_rules: the before-update row guard exists');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname in ('guard_performance_reviews', 'guard_people', 'guard_alert_rules')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('anon', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'guard_performance_reviews, guard_alert_rules and the replaced guard_people (H-1): invoker, search_path set, not executable by anon or authenticated');
-- The four thread tables: P1-T09's 12 policies (07_threads), which replaced P1-T04's deny-all placeholders
-- (updated at P1-T09 apply, coordinator-approved). Reading goes through can_see_thread_record /
-- can_see_thread / can_see_message (the record's content, P1-T04's private.can_read_record_content);
-- writing is in one's own name only. No delete policy.
-- (pg_policies gives tablename as name and qual as text in collation "C"; both sides are compared in the
-- default collation.)
-- P5 speed: the select policies ask the parent (a message its remark, under the remark's own policy), and that of threads
-- says can_see_thread_record with sets. rls/91_read_speed holds each to its function, row by row; the long text of threads is
-- pinned by its md5: change that test with it.
select results_eq(
  $$ select p.tablename::text collate "default", p.cmd::text,
            case when p.cmd = 'SELECT' then regexp_replace(case when p.tablename = 'threads' then 'md5 ' || md5(regexp_replace(p.qual, '\s+', ' ', 'g')) else p.qual end, '\s+', ' ', 'g')
                 else coalesce(p.qual, '-') end collate "default",
            coalesce(p.with_check, '-') collate "default"
     from pg_policies p
     where p.schemaname = 'public' and p.tablename in ('threads', 'thread_messages', 'thread_participants', 'message_reactions')
     order by 1, 2 $$,
  $$ values ('message_reactions', 'INSERT',
             '-',
             '((person_id = ( SELECT current_person_id() AS current_person_id)) AND (emoji = ANY (ARRAY[''ack''::text, ''thumbs_up''::text, ''eyes''::text])) AND ( SELECT can_react_to(message_reactions.message_id) AS can_react_to))'),
            ('message_reactions', 'SELECT',
             '(EXISTS ( SELECT 1 FROM thread_messages m WHERE (m.id = message_reactions.message_id)))',
             '-'),
            ('message_reactions', 'UPDATE',
             '(person_id = ( SELECT current_person_id() AS current_person_id))',
             '((person_id = ( SELECT current_person_id() AS current_person_id)) AND (emoji = ANY (ARRAY[''ack''::text, ''thumbs_up''::text, ''eyes''::text, ''none''::text])) AND ( SELECT can_react_to(message_reactions.message_id) AS can_react_to))'),
            ('thread_messages', 'INSERT',
             '-',
             '((author_id = ( SELECT current_person_id() AS current_person_id)) AND (kind = ''message''::message_kind) AND (system_event IS NULL) AND ( SELECT can_see_thread(thread_messages.thread_id) AS can_see_thread))'),
            ('thread_messages', 'SELECT',
             '(EXISTS ( SELECT 1 FROM threads t WHERE (t.id = thread_messages.thread_id)))',
             '-'),
            ('thread_messages', 'UPDATE',
             '((author_id = ( SELECT current_person_id() AS current_person_id)) AND (kind = ''message''::message_kind) AND ( SELECT can_see_thread(thread_messages.thread_id) AS can_see_thread))',
             '((author_id = ( SELECT current_person_id() AS current_person_id)) AND (kind = ''message''::message_kind) AND ( SELECT can_see_thread(thread_messages.thread_id) AS can_see_thread))'),
            ('thread_participants', 'INSERT',
             '-',
             '((person_id = ( SELECT current_person_id() AS current_person_id)) AND (role = ''watcher''::participant_role) AND ( SELECT can_see_thread(thread_participants.thread_id) AS can_see_thread))'),
            ('thread_participants', 'SELECT',
             '(EXISTS ( SELECT 1 FROM threads t WHERE (t.id = thread_participants.thread_id)))',
             '-'),
            ('thread_participants', 'UPDATE',
             '((person_id = ( SELECT current_person_id() AS current_person_id)) AND ( SELECT can_see_thread(thread_participants.thread_id) AS can_see_thread))',
             '((person_id = ( SELECT current_person_id() AS current_person_id)) AND ( SELECT can_see_thread(thread_participants.thread_id) AS can_see_thread))'),
            ('threads', 'INSERT',
             '-',
             '(( SELECT can_see_thread_record(threads.record_type, threads.record_id,
        CASE
            WHEN (threads.record_type = ''kpi''::text) THEN threads.anchor
            ELSE threads.page_key
        END) AS can_see_thread_record) AND ( SELECT can_start_remark(threads.type) AS can_start_remark))'),
            ('threads', 'SELECT',
             'md5 1f7d60e96189d5d71167e7c0edd659d4',
             '-'),
            ('threads', 'UPDATE',
             '( SELECT can_see_thread_record(threads.record_type, threads.record_id,
        CASE
            WHEN (threads.record_type = ''kpi''::text) THEN threads.anchor
            ELSE threads.page_key
        END) AS can_see_thread_record)',
             '( SELECT can_see_thread_record(threads.record_type, threads.record_id,
        CASE
            WHEN (threads.record_type = ''kpi''::text) THEN threads.anchor
            ELSE threads.page_key
        END) AS can_see_thread_record)') $$,
  'threads: P1-T09''s select, insert and update policies on the four thread tables (no delete policy); a remark on a scorecard is asked for with its KPI (P4-T04)');

-- =====================================================================================================
-- Hidden and personal-data columns (BUILD_PLAN P1-T04 criteria)
-- =====================================================================================================
-- The complete list of public columns authenticated cannot SELECT: P1-T03's 19, P1-T04's 15 and those added since.
select is(
  array(select c.relname || '.' || a.attname
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
        order by 1),
  array['audit_log.after', 'audit_log.before', 'brand_contacts.email', 'brand_contacts.phone', 'candidate_stages.note', 'candidates.email', 'chat_members.last_read_at', 'chat_members.muted', 'chat_messages.removed_content', 'contract_services.monthly_fee',
        'contract_services.one_time_fee', 'contracts.monthly_fee', 'contracts.one_time_fee', 'contracts.performance_terms',
        'creators.contact_email', 'creators.contact_phone', 'daily_updates.blocker', 'daily_updates.completed',
        'daily_updates.dept_fields', 'daily_updates.in_progress', 'daily_updates.next_step', 'daily_updates.no_blocker',
        'daily_updates.pending', 'hr_requests.summary', 'imports.file_sha256', 'interview_feedback.notes',
        'interview_feedback.recommendation', 'joiner_setups.draft', 'kpi_measurements.source_record_ids',
        'leave_requests.reason', 'meeting_participants.external_email', 'opportunities.contact_email',
        'opportunities.contact_phone',
        'people.auth_user_id', 'people_costs.monthly_cost', 'people_private.date_of_birth',
        'people_private.documents_due_on', 'people_private.emergency_contact', 'people_private.personal_email',
        'people_private.personal_phone', 'performance_reviews.kpi_snapshot', 'projects.value', 'proposals.below_billing_rule', 'proposals.monthly_value',
        'proposals.value', 'sheet_files.channel_id', 'sheet_files.shared', 'sheet_rows.cells', 'sheet_rows.choices', 'sheet_rows.held_text', 'sheet_rows.owed', 'sheet_rows.panel', 'sheet_rows.row_key', 'sheet_rows.seen',
        'sheet_rows.seen_hash', 'sheet_tabs.content_hash', 'sync_runs.resume', 'sync_runs.secret_ref', 'work_sheets.google_file_id', 'work_sheets.url'],
  'hidden columns: exactly these 60 are not selectable by authenticated (what an audit entry held by P5-T01, projects.value added by P1-T14 round 2, kpi_measurements.source_record_ids by P4-T01, sync_runs by P3-T01 round 2, the hiring texts by P4-T07, performance_reviews.kpi_snapshot by P4-T05, the hash of an imported file by P5 go-live, the cells and ids of connected sheets by P5 sheets, removed messages and who read or muted a chat by P5-CHAT)');
select is_empty(
  $$ select c.relname || '.' || a.attname
     from pg_attribute a join pg_class c on c.oid = a.attrelid
     join pg_description d on d.objoid = c.oid and d.classoid = 'pg_class'::regclass and d.objsubid = a.attnum
     where c.relnamespace = 'public'::regnamespace and d.description like '%[restricted personal data]%'
       and has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT') $$,
  'no personal-data column (spec pii) is selectable by authenticated');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_table_privilege('authenticated', c.oid, 'SELECT')
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')) $$,
  'no table with a hidden or personal-data column keeps table-level SELECT for authenticated (17 tables)');
-- LOG P1-T04 decision 10: the requester of a leave, HR or access request is never updated by
-- authenticated (no table-level UPDATE; column grants without person_id, id, created_at, created_by).
select is(
  array(select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.oid in ('public.leave_requests'::regclass, 'public.hr_requests'::regclass, 'public.access_requests'::regclass)
          and a.attnum > 0 and not a.attisdropped
          and not has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE')
        order by (c.relname || '.' || a.attname) collate "C"),
  '{access_requests.created_at,access_requests.created_by,access_requests.id,access_requests.person_id,hr_requests.created_at,hr_requests.created_by,hr_requests.founder_only,hr_requests.given_to_hr_at,hr_requests.id,hr_requests.person_id,leave_requests.created_at,leave_requests.created_by,leave_requests.id,leave_requests.person_id}'::text[],
  'requests: authenticated never updates the requester (person_id), who reads an HR request (founder_only, P2-T11), the id or the creation stamps');
select ok(
  not has_column_privilege('authenticated', 'public.people', 'auth_user_id', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.people', 'auth_user_id', 'INSERT')
  and not has_column_privilege('authenticated', 'public.people', 'auth_user_id', 'SELECT')
  and not has_table_privilege('authenticated', 'public.people', 'UPDATE'),
  'authenticated never gets UPDATE (or INSERT, SELECT) on people.auth_user_id');
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
          and c.relname in ('daily_updates_public', 'daily_update_status', 'meeting_participants_public', 'creators_public',
                            'candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public',
                            'work_sheets_public')
          and 'security_invoker=true' = any (c.reloptions)
          and has_table_privilege('authenticated', c.oid, 'SELECT')
          and not has_table_privilege('anon', c.oid, 'SELECT')
        order by 1),
  '{candidates_public,creators_public,daily_update_status,daily_updates_public,hr_requests_public,joiner_setups_public,leave_requests_public,meeting_participants_public,work_sheets_public}'::text[],
  'the 9 P1-T04 views: security_invoker, readable by authenticated only');
select is(
  (select count(*)::int from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and c.relname like '%\_public'),
  16, 'public has 16 *_public views (7 from P1-T03, 8 here, projects_public from P1-T14 round 2)');

-- =====================================================================================================
-- Audit (BUILD_PLAN P1-T04): row filtering for the Portal Admin, masking for the Founder
-- =====================================================================================================
select is(private.portal_admin_audit_tables(),
  '{alert_rules,allowed_email_domains,business_units,departments,imports,integration_connections,role_profiles,sectors,services,settings}'::name[],
  'the Portal Admin''s audit tables: configuration only');
select is_empty(
  $$ select t::text from unnest(private.portal_admin_audit_tables()) t
     where t in ('attachments', 'saved_views')
        or not exists (select 1 from pg_class c where c.relname = t and c.relnamespace = 'public'::regnamespace and c.relkind = 'r') $$,
  'the list never holds attachments or saved_views, and every entry is a public table');
select is_empty(
  $$ select c.relname || '.' || a.attname
     from unnest(private.portal_admin_audit_tables()) t
     join pg_class c on c.relname = t and c.relnamespace = 'public'::regnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     left join pg_description d on d.objoid = c.oid and d.classoid = 'pg_class'::regclass and d.objsubid = a.attnum
     where (not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
            -- P5 go-live: the hash of an imported file, masked in the trail for every reader (audit.secret_columns).
            and (c.relname, a.attname) <> ('imports', 'file_sha256'))
        or coalesce(d.description, '') like '%[restricted personal data]%' $$,
  'none of the Portal Admin''s audit tables has a hidden or personal-data column');
select is(
  array(select s.table_name || '.' || s.column_name from audit.secret_columns() s order by 1),
  '{candidates.name,candidates.source,imports.file_sha256,integration_connections.secret_ref,joiner_setups.draft,people.auth_user_id,people_private.documents_complete,people_private.documents_due_on,performance_reviews.correction_reason,performance_reviews.goals,performance_reviews.improvements,performance_reviews.kpi_snapshot,performance_reviews.person_comment,performance_reviews.score,performance_reviews.strengths,push_subscriptions.auth,push_subscriptions.p256dh,sheet_files.channel_id,sheet_files.shared,sheet_tabs.content_hash}'::text[],
  'audit.secret_columns: the P1-T05 four plus imports.file_sha256 (P5 go-live), people.auth_user_id, people_private.documents_complete (P5-T01) and documents_due_on, candidates.name and candidates.source (P4-T07, Q-30), what a performance review says (P4-T05), and who a connected sheet is shared with (P5 sheets)');
-- Every hidden column of an audited table is masked in the trail (pii comment or secret_columns), or is
-- on this allowlist of hidden columns the Founder (the one reader of every audit row) may read on the
-- table. A new hidden column fails this test until it is masked or allowlisted after review.
select is(
  array(select c.relname || '.' || a.attname
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        left join pg_description d on d.objoid = c.oid and d.classoid = 'pg_class'::regclass and d.objsubid = a.attnum
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
          and c.relname <> all (audit.excluded_tables())
          and coalesce(d.description, '') not like '%[restricted personal data]%'
          and (c.relname, a.attname) not in (select s.table_name, s.column_name from audit.secret_columns() s)
        order by 1),
  array['contract_services.monthly_fee', 'contract_services.one_time_fee', 'contracts.monthly_fee', 'contracts.one_time_fee',
        'contracts.performance_terms', 'daily_updates.blocker', 'daily_updates.completed', 'daily_updates.dept_fields',
        'daily_updates.in_progress', 'daily_updates.next_step', 'daily_updates.no_blocker', 'daily_updates.pending',
        'projects.value', 'proposals.below_billing_rule', 'proposals.monthly_value', 'proposals.value', 'work_sheets.google_file_id', 'work_sheets.url'],
  -- projects.value (P1-T14 round 2): money the Founder reads on the table too; the Portal Admin's audit
  -- tables do not include projects.
  'audit: hidden columns left readable in the trail are exactly the Founder allowlist (fees, values, daily update content, sheet links)');

-- =====================================================================================================
-- Settings and alert rules the helpers name
-- =====================================================================================================
select is(private.portal_admin_setting_keys(),
  '{joiner_tools,notification_email_delay_min,people_sheets_folder,sheet_sync_minutes}'::text[],
  'the Portal Admin''s settings keys: platform keys only (never working_hours or timezone)');
select is(
  (select count(*)::int from public.settings where key = any (private.portal_admin_setting_keys())), 4,
  'each Portal Admin key exists in settings');
select is(
  (select count(*)::int from public.alert_rules where code = any (private.integration_alert_rules())), 3,
  'the 3 integration alert rules the Portal Admin sees exist in alert_rules');

select * from finish();
rollback;
