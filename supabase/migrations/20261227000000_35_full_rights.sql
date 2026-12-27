-- P2-T11: the Business Head and the Founder write everywhere (user decision, 2026-12-25: "business head has all the
-- approvals and all the accesses and all the rights"). docs/04 §3 and its note 15.
--
-- What does not change: people_private stays with HR; the audit log is read, never written; nothing is deleted
-- (G-02); people write their own daily updates; the system's own columns, a frozen, signed or paid record, version
-- checks and money rules bind these two like everyone else; nobody decides their own leave or performance review.
--
-- How: the rule is in two functions, private.holds(roles) for the caller and private.approves_own(person) for a
-- person. Every function below is changed in place, only on the lines named here, so whatever a migration before
-- this one gave it stays; a line that is not found stops the migration.

-- =====================================================================================================
-- A. The rule
-- =====================================================================================================

-- "This right belongs to these roles": they hold it, and so do the Business Head and the Founder. Policies and
-- guards of later modules ask this instead of listing the two roles again.
create or replace function private.holds(variadic p_roles public.app_role[]) returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.is_top() or public.my_role() = any (p_roles), false);
$$;
comment on function private.holds(public.app_role[]) is
  'The caller has one of these roles, or is the Business Head or the Founder, who hold every right (docs/04 §3 note 15).';
revoke all on function private.holds(public.app_role[]) from public, anon;
-- The service role too: some guards run as the caller. It has no person, so the answer there is false.
grant execute on function private.holds(public.app_role[]) to authenticated, service_role;

-- pg_temp.patch(function, old text, new text, old text, new text, ...): changes a function where it stands.
create function pg_temp.patch(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := pg_get_functiondef(p_fn);
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if strpos(v, p_lines[i]) = 0 then
      raise exception 'P2-T11: % does not contain: %', p_fn, p_lines[i];
    end if;
    v := replace(v, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v;
end $fn$;

-- Who approves work they did themselves (Studio, AI and Tech, tasks, handoffs, creators, content).
select pg_temp.patch('private.approves_own(uuid)', 'p.role = ''business_head''', 'p.role in (''founder'', ''business_head'')');

-- =====================================================================================================
-- B. Sales, contracts and the SOW
-- =====================================================================================================
select pg_temp.patch('public.can_edit_opportunity(uuid)', '(''business_head'', ''sales_head''', '(''founder'', ''business_head'', ''sales_head''');
alter policy opportunities_insert on public.opportunities with check (
  (select private.holds('sales_head', 'sales_ops'))
  or ((select public.my_role()) = 'sales_exec' and owner_id = (select public.current_person_id()))
  or ((select public.my_role()) = 'account_manager' and account_manager_id = (select public.current_person_id())));
alter policy opportunities_update on public.opportunities with check (
  (select private.holds('sales_head', 'sales_ops'))
  or ((select public.my_role()) = 'sales_exec' and owner_id = (select public.current_person_id()))
  or ((select public.my_role()) = 'account_manager' and account_manager_id = (select public.current_person_id())));
create or replace trigger guard_account_manager before insert or update of account_manager_id on public.opportunities
  for each row execute function private.guard_account_manager('founder', 'business_head', 'sales_head');
select pg_temp.patch('private.guard_account_manager()',
  'else ''the Business Head or the Head of Sales'' end', 'else ''the Founder, the Business Head or the Head of Sales'' end');
select pg_temp.patch('private.guard_leads()',
  'in (''sales_ops'', ''sales_head'', ''business_head'')', 'in (''sales_ops'', ''sales_head'', ''business_head'', ''founder'')');
select pg_temp.patch('private.keep_company_name()',
  'not in (''business_head'', ''sales_head'')', 'not in (''founder'', ''business_head'', ''sales_head'')',
  'so only the Business Head or the Head of Sales changes', 'so only the Founder, the Business Head or the Head of Sales changes');
select pg_temp.patch('public.close_meta_leads(integer, timestamptz)',
  'not in (''sales_ops'', ''sales_head'', ''business_head'')', 'not in (''sales_ops'', ''sales_head'', ''business_head'', ''founder'')');

alter policy contracts_insert on public.contracts with check ((select private.holds('sales_head', 'finance')));
alter policy contracts_update on public.contracts
  using ((select private.holds('sales_head', 'finance'))) with check ((select private.holds('sales_head', 'finance')));
alter policy contract_services_insert on public.contract_services with check ((select private.holds('sales_head', 'finance')));
alter policy contract_services_update on public.contract_services
  using ((select private.holds('sales_head', 'finance'))) with check ((select private.holds('sales_head', 'finance')));
select pg_temp.patch('private.guard_contracts()', 'public.my_role() is distinct from ''finance''', 'not private.holds(''finance'')');

-- The two write a SOW as its Account Manager does, for any brand or deal; brand, deal and contract still agree.
select pg_temp.patch('public.can_edit_sow_for(uuid, uuid, uuid)',
  'select me.role = ''account_manager''', 'select me.role in (''founder'', ''business_head'', ''account_manager'')',
  'public.manages_brand(p_brand_id)',
  '(public.manages_brand(p_brand_id)
                or (me.role <> ''account_manager'' and exists (select 1 from public.brands b where b.id = p_brand_id)))',
  'o.account_manager_id = me.id', '(o.account_manager_id = me.id or me.role <> ''account_manager'')');

-- =====================================================================================================
-- C. Invoices, payments and deliverables
-- =====================================================================================================
select pg_temp.patch('private.writes_billing()', 'public.my_role() in (''finance'')', 'private.holds(''finance'')');
select pg_temp.patch('public.can_edit_invoice(uuid)', 'me.role = ''finance''', 'me.role in (''founder'', ''business_head'', ''finance'')');
select pg_temp.patch('public.can_edit_invoice_for(uuid, uuid)', 'me.role = ''finance''', 'me.role in (''founder'', ''business_head'', ''finance'')');
alter policy invoices_update on public.invoices
  using ((select private.writes_billing()) or (select public.manages_brand(brand_id)));

select pg_temp.patch('public.can_correct_deliverable(uuid, uuid, date)',
  'select public.my_role() = ''team_lead''', 'select private.holds(''team_lead'')',
  'and coalesce(i.owner_department_id, sv.department_id) = any (public.my_department_ids())',
  'and (public.is_top() or coalesce(i.owner_department_id, sv.department_id) = any (public.my_department_ids()))');

-- =====================================================================================================
-- D. Content, ads, SEO, influencer, Studio, competitors and budgets
-- =====================================================================================================
select pg_temp.patch('public.can_edit_brand_work(uuid, text)',
  'and me.role in (''digital_marketing_head'',', 'and me.role in (''founder'', ''business_head'', ''digital_marketing_head'',');
select pg_temp.patch('public.can_edit_influencer_pool()',
  'select me.role in (''digital_marketing_head'', ''team_lead'', ''employee'') and',
  'select me.role in (''founder'', ''business_head'')
        or me.role in (''digital_marketing_head'', ''team_lead'', ''employee'') and');
select pg_temp.patch('public.can_edit_insight(uuid)', 'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('public.can_approve_budget_plan(uuid)',
  'public.my_role() in (''digital_marketing_head'', ''account_manager'')', 'private.holds(''digital_marketing_head'', ''account_manager'')');
-- Who files a post owns it until somebody else is chosen, so these two may own one, as they may a Studio item; and
-- they do its QC, so they are named among those who can.
select pg_temp.patch('private.guard_content_items()',
  'public.my_role() is distinct from ''team_lead''', 'not private.holds(''team_lead'')',
  'and p.role in (''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')',
  'and p.role in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')');
select pg_temp.patch('private.guard_social_accounts()',
  'and p.role in (''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')',
  'and p.role in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')');
select pg_temp.patch('public.content_item_reviewers(uuid)',
  'where p.role = ''team_lead'' and', 'where p.role in (''founder'', ''business_head'', ''team_lead'') and',
  'and p.id <> all (private.content_workers(', 'and (private.approves_own(p.id) or p.id <> all (private.content_workers(',
  'c.studio_item_id))', 'c.studio_item_id)))');

-- A review of any record, their own work included.
select pg_temp.patch('public.can_review(text, uuid)',
  'and not exists (select 1 from subject s where s.person_id = me.id)',
  'and (me.role in (''founder'', ''business_head'') or not exists (select 1 from subject s where s.person_id = me.id))',
  'and not (p_record_type = ''task''', 'and not (p_record_type = ''task'' and me.role not in (''founder'', ''business_head'')',
  'and (me.role in (''account_manager'', ''team_lead'')', 'and (me.role in (''founder'', ''business_head'', ''account_manager'', ''team_lead'')');
select pg_temp.patch('private.guard_studio_items()',
  'and p.role in (''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')',
  'and p.role in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'', ''team_lead'', ''employee'')');
select pg_temp.patch('public.studio_item_reviewers(uuid)',
  'and p.id <> s.owner_id', 'and (p.id <> s.owner_id or private.approves_own(p.id))',
  'and (p.role = ''team_lead''', 'and (p.role in (''founder'', ''business_head'', ''team_lead'')',
  'and (p.role = ''business_head'' or', 'and (private.approves_own(p.id) or');

-- Ads (P3-T04): who sets caps, budgets, targets and the owner of an ad account, archives one or corrects its time
-- zone. The columns themselves are in part H.
select pg_temp.patch('public.can_set_ad_limits(uuid)',
  'public.my_role() in (''team_lead'', ''digital_marketing_head'')', 'private.holds(''team_lead'', ''digital_marketing_head'')');
select pg_temp.patch('private.ad_account_rules()',
  'coalesce(public.my_role() not in (''team_lead'', ''digital_marketing_head''), true)', 'not private.holds(''team_lead'', ''digital_marketing_head'')');

-- QC checklists: the same checks on what they write (the guard let whoever is no Team Lead pass to the policy), and
-- the same button to take one into use.
select pg_temp.patch('private.guard_qc_templates()',
  'public.my_role() is distinct from ''team_lead''', 'not private.holds(''team_lead'')');
select pg_temp.patch('public.use_qc_template(uuid)',
  'public.my_role() is distinct from ''team_lead''', 'not private.holds(''team_lead'')');
alter policy qc_templates_insert on public.qc_templates with check ((select private.holds('team_lead')));
alter policy qc_templates_update on public.qc_templates
  using ((select private.holds('team_lead'))) with check ((select private.holds('team_lead')));
alter policy studio_categories_insert on public.studio_categories with check (
  (select public.is_top())
  or ((select public.my_role()) = 'team_lead'
      and exists (select 1 from public.departments d
                  where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[]))));
alter policy studio_categories_update on public.studio_categories
  using ((select public.is_top())
    or ((select public.my_role()) = 'team_lead'
        and exists (select 1 from public.departments d
                    where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[]))))
  with check ((select public.is_top())
    or ((select public.my_role()) = 'team_lead'
        and exists (select 1 from public.departments d
                    where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[]))));

-- =====================================================================================================
-- E. Projects, milestones, tasks, blockers, handoffs and weekly summaries
-- =====================================================================================================
select pg_temp.patch('public.can_edit_project(uuid)', 'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('public.can_write_project(uuid, uuid, uuid, uuid)', 'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('private.leads_tech_project(uuid)', 'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('private.is_project_worker(uuid)', '(''business_head'',', '(''founder'', ''business_head'',');
select pg_temp.patch('private.tech_projects_track()', 'choose the Business Head, a head or', 'choose the Business Head, the Founder, a head or');
select pg_temp.patch('public.can_edit_task(uuid)', 'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('private.can_be_task_reviewer(uuid, uuid, uuid, uuid)', 'r.role = ''business_head''', 'r.role in (''founder'', ''business_head'')');
select pg_temp.patch('public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid)', 'me.role in (''business_head'',', 'me.role in (''founder'', ''business_head'',');
select pg_temp.patch('public.can_lead_department(uuid)', 'select me.role = ''team_lead'' and',
  'select me.role in (''founder'', ''business_head'') and p_department_id is not null or me.role = ''team_lead'' and');

-- Tasks: these two are never "the assignee's side", so they approve, close, reassign and re-date a task of their own.
select pg_temp.patch('public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz)',
  'and ((me.id is distinct from p_assignee_id', 'and (me.role in (''founder'', ''business_head'') or (me.id is distinct from p_assignee_id',
  'and (me.role = ''business_head''', 'and (me.role in (''founder'', ''business_head'')');
select pg_temp.patch('public.can_write_task_columns(uuid, uuid, uuid, timestamptz)',
  '(me.id in (old.assignee_id, p_assignee_id)', 'me.role not in (''founder'', ''business_head'') and (me.id in (old.assignee_id, p_assignee_id)');
select pg_temp.patch('private.guard_tasks()',
  'or me in (old.assignee_id, new.assignee_id)', 'or not public.is_top() and (me in (old.assignee_id, new.assignee_id)',
  'or public.delegated_to_me(new.assignee_id, ''approvals'');', 'or public.delegated_to_me(new.assignee_id, ''approvals''));');
-- The Founder works on tasks now, so the five refusals of the Founder (P1-T14 round 2c, D13) go.
select pg_temp.patch('private.work_tasks_flow()',
  'public.my_role() in (''founder'', ''sales_head'',', 'public.my_role() in (''sales_head'',',
  'does not file tasks; the Business Head,', 'does not file tasks; the Founder, Business Head,',
  '    -- D13 (round 2c): the Founder reads tasks only, so no task is filed for the Founder.
    if v_signed_in and exists (select 1 from public.people p
                               where p.id = new.assignee_id and p.role = ''founder'') then
      raise exception using errcode = ''22023'',
        message = ''tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)'';
    end if;
    if v_signed_in and exists (select 1 from public.people p
                               where p.id = new.reviewer_id and p.role = ''founder'') then
      raise exception using errcode = ''22023'',
        message = ''tasks: the Founder reads tasks only, so no task is reviewed by the Founder (docs/04 §3)'';
    end if;
', '',
  '  -- D13 (round 2c): the Founder changes no task, including one assigned to or filed by the Founder.
  if v_signed_in and public.my_role() = ''founder'' then
    raise exception using errcode = ''42501'',
      message = ''tasks: the Founder reads tasks only (docs/04 §3)'';
  end if;
  -- D13: nor is a task reassigned to the Founder.
  if v_signed_in and new.assignee_id is distinct from old.assignee_id
     and exists (select 1 from public.people p where p.id = new.assignee_id and p.role = ''founder'') then
    raise exception using errcode = ''22023'',
      message = ''tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)'';
  end if;
  if v_signed_in and new.reviewer_id is distinct from old.reviewer_id
     and exists (select 1 from public.people p where p.id = new.reviewer_id and p.role = ''founder'') then
    raise exception using errcode = ''22023'',
      message = ''tasks: the Founder reads tasks only, so no task is reviewed by the Founder (docs/04 §3)'';
  end if;
', '',
  'and private.worked_on_task(old.id, v_me) then', 'and not private.approves_own(v_me) and private.worked_on_task(old.id, v_me) then',
  'if v_signed_in and v_moved and new.status = ''approved''
     and exists', 'if v_signed_in and v_moved and new.status = ''approved'' and not private.approves_own(v_me)
     and exists');
-- The Founder too makes a task from an alert, and may be given one (P4-T12).
select pg_temp.patch('private.alert_facts(uuid)',
  'public.my_role() not in (''founder'', ''sales_head'',', 'public.my_role() not in (''sales_head'',',
  ' and p.role <> ''founder'' and', ' and');
-- "Waiting for my decision" on the home (P4-T10): a submitted task that names nobody else, for the Founder as for the
-- Business Head, and for both also one they worked on. One that names another reviewer stays under "Reviews waiting".
select pg_temp.patch('private.home_waiting()',
  'public.my_role() in (''business_head'', ''digital_marketing_head'',', 'public.my_role() in (''founder'', ''business_head'', ''digital_marketing_head'',',
  'where not private.worked_on_task(t.id, me)', 'where (private.approves_own(me) or not private.worked_on_task(t.id, me))',
  'the Founder, sales, HR,', 'sales, HR,');
-- A template without a department is the whole company's.
alter policy task_templates_insert on public.task_templates
  with check ((select public.can_lead_department(department_id)) or (select public.is_top()));
alter policy task_templates_update on public.task_templates
  using ((select public.can_lead_department(department_id)) or (select public.is_top()))
  with check ((select public.can_lead_department(department_id)) or (select public.is_top()));
alter policy task_events_insert on public.task_events with check (
  actor_id = (select public.current_person_id())
  and kind in ('note', 'comment_link') and from_value is null and to_value is null
  and at >= now() - interval '5 minutes' and at <= now() + interval '5 minutes'
  and (select public.can_edit_task(task_id))
  and ((select public.my_role()) not in ('sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent', 'finance', 'portal_admin')
       or exists (select 1 from public.tasks t
                  where t.id = task_events.task_id and t.assignee_id = (select public.current_person_id()))));

-- Handoffs: they act for both sides, also on one they asked for.
select pg_temp.patch('public.can_edit_handoff_for(uuid, uuid, uuid)', 'me.role in (''business_head'',', 'me.role in (''founder'', ''business_head'',');
select pg_temp.patch('public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz)',
  'me.role in (''business_head'',', 'me.role in (''founder'', ''business_head'',',
  'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')',
  'and old.requested_by is distinct from me.id
                and not public.delegated_to_me(old.requested_by, ''approvals'')',
  'and (me.role in (''founder'', ''business_head'')
                     or (old.requested_by is distinct from me.id
                         and not public.delegated_to_me(old.requested_by, ''approvals'')))');
select pg_temp.patch('public.handoff_side(uuid, uuid, uuid)',
  'select (me.id = p_requested_by or', 'select me.role not in (''founder'', ''business_head'') and (me.id = p_requested_by or',
  'me.role = ''business_head''', 'me.role in (''founder'', ''business_head'')');

-- =====================================================================================================
-- F. People: the directory, joiners, leave, HR requests, reviews, costs and hiring
-- =====================================================================================================
-- The rows HR writes: never a Founder's or a Business Head's (edit_top_person and set_person_role stay the way
-- there), and never their own.
alter policy people_insert on public.people
  with check ((select private.holds('hr')) and role not in ('founder', 'business_head'));
alter policy people_update on public.people
  using (((select private.holds('hr')) and role not in ('founder', 'business_head') and id <> (select public.current_person_id()))
         or id = (select public.current_person_id())
         or ((select public.my_role()) = 'team_lead' and (select public.can_manage_person(id))))
  with check (((select private.holds('hr')) and role not in ('founder', 'business_head') and id <> (select public.current_person_id()))
         or id = (select public.current_person_id())
         or ((select public.my_role()) = 'team_lead' and (select public.can_manage_person(id))));
select pg_temp.patch('private.guard_people_self()', 'elsif public.my_role() = ''hr'' then', 'elsif private.holds(''hr'') then');

-- Until now nobody could give a head or a Team Lead another manager by hand, so nothing refused a circle of managers.
create or replace function private.manager_fits(p_person uuid, p_manager uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_manager is distinct from p_person and not private.is_above(p_person, p_manager)
     and exists (select 1 from public.people m
                 where m.id = p_manager and auth_hooks.person_has_access(m.id)
                   and m.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'));
$$;
comment on function private.manager_fits(uuid, uuid) is
  'The manager works here, holds a managing post, is not the person and does not report to them (docs/04 §7).';
revoke all on function private.manager_fits(uuid, uuid) from public, anon;
grant execute on function private.manager_fits(uuid, uuid) to authenticated;
select pg_temp.patch('private.guard_people()',
  '  if public.is_top() then
    return new;
  end if;',
  '  if public.is_top() then
    if new.manager_id is not null and (tg_op = ''INSERT'' or new.manager_id is distinct from old.manager_id)
       and not private.manager_fits(new.id, new.manager_id) then
      raise exception using errcode = ''42501'',
        message = ''people.manager_id: the new manager must work here, hold a managing post and must not be the person or report to them (docs/04 §7)'';
    end if;
    -- Sign-in links by work_email, so nobody changes it on a person who signs in already.
    if tg_op = ''UPDATE'' and new.work_email is distinct from old.work_email and old.auth_user_id is not null then
      raise exception using errcode = ''42501'',
        message = ''people.work_email: only on a person not yet linked (sign-in links by work_email) (docs/04 §7)'';
    end if;
    return new;
  end if;');

alter policy people_costs_insert on public.people_costs with check ((select private.holds('finance', 'hr')));
alter policy people_costs_update on public.people_costs
  using ((select private.holds('finance', 'hr'))) with check ((select private.holds('finance', 'hr')));
alter policy holidays_insert on public.holidays with check ((select private.holds('hr')));
alter policy holidays_update on public.holidays using ((select private.holds('hr'))) with check ((select private.holds('hr')));
-- The holidays page asks one function (P5 loose ends A).
select pg_temp.patch('private.writes_holidays()', 'public.my_role() = ''hr''', 'private.holds(''hr'')');
select pg_temp.patch('public.remove_holiday(uuid, timestamptz)',
  'Only HR changes the holidays.', 'Only HR, the Business Head or the Founder changes the holidays.');

-- The Founder decides for everyone, as the Business Head does; nobody for themselves (first line, unchanged).
select pg_temp.patch('public.can_decide_request_of(uuid)',
  '
       and (me.role <> ''founder''
            or exists (select 1 from public.people p
                       left join public.people m on m.id = p.manager_id
                       where p.id = p_person_id
                         and (p.manager_id = me.id or (m.role = ''team_lead'' and m.manager_id = me.id))))', '');
alter policy leave_requests_insert on public.leave_requests with check (
  status = 'pending' and (person_id = (select public.current_person_id()) or (select private.holds('hr'))));
alter policy leave_requests_update on public.leave_requests
  using (person_id = (select public.current_person_id()) or (select private.holds('hr')) or (select public.can_manage_person(person_id)))
  with check ((person_id = (select public.current_person_id()) and status in ('pending', 'cancelled'))
    or (person_id <> (select public.current_person_id()) and (select public.can_decide_request_of(person_id))
        and ((select private.holds('hr')) or (select public.can_manage_person(person_id)))));
select pg_temp.patch('private.guard_leave_requests()',
  'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')',
  'or public.my_role() = ''hr'')', 'or private.holds(''hr''))',
  'leave_requests: only HR cancels leave that has started',
  'leave_requests: only HR, the Business Head or the Founder cancels leave that has started, never their own');
select pg_temp.patch('public.leave_facts(uuid[])', 'public.my_role() = ''hr''', 'private.holds(''hr'')');

-- To answer a request they read it. TODO(user question, 2026-12-26): its text was between the person and HR until now.
alter policy hr_requests_update on public.hr_requests
  using (person_id = (select public.current_person_id()) or (select private.holds('hr')))
  with check ((person_id = (select public.current_person_id()) and status in ('open', 'cancelled'))
    or (person_id <> (select public.current_person_id()) and (select public.can_decide_request_of(person_id))
        and (select private.holds('hr'))));
-- Without an HR person besides the one who asks, these two hear of it, so that it does not wait unseen.
select pg_temp.patch('private.after_people_request()',
  'private.tell_people_request(private.hr_people(new.person_id), ''decision_needed'',',
  'private.tell_people_request(coalesce(nullif(private.hr_people(new.person_id), ''{}''),
        array(select p.id from public.people p where p.role in (''founder'', ''business_head'') and p.id <> new.person_id)), ''decision_needed'',');
select pg_temp.patch('private.hr_requests_hidden(uuid)', 'public.my_role() = ''hr''', 'private.holds(''hr'')');

alter policy employee_onboarding_items_insert on public.employee_onboarding_items with check ((select private.holds('hr')));
alter policy employee_onboarding_items_update on public.employee_onboarding_items
  using ((select private.holds('hr')) or owner_id = (select public.current_person_id())
         or ((select public.my_role()) = 'portal_admin' and category = 'it'))
  with check ((select private.holds('hr')) or owner_id = (select public.current_person_id())
         or ((select public.my_role()) = 'portal_admin' and category = 'it'));
select pg_temp.patch('public.can_see_onboarding_item(uuid, uuid, text)', 'me.role = ''hr''', 'me.role in (''founder'', ''business_head'', ''hr'')');
select pg_temp.patch('private.guard_onboarding_items()', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');

alter policy policy_acknowledgements_select on public.policy_acknowledgements
  using (person_id = (select public.current_person_id()) or (select private.holds('hr')));
alter policy policy_acknowledgements_insert on public.policy_acknowledgements with check ((select private.holds('hr')));
alter policy policy_acknowledgements_update on public.policy_acknowledgements
  using (person_id = (select public.current_person_id()) or (select private.holds('hr')))
  with check (person_id = (select public.current_person_id()) or (select private.holds('hr')));
select pg_temp.patch('private.guard_policy_acknowledgements()', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');
select pg_temp.patch('public.assign_policy(text, uuid, uuid)', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');

-- Reviews: they start one as HR does (private.runs_reviews asks for them already), and are, or act as, the reviewer of
-- anyone but themselves. Whoever of the two shares it is its reviewer from then on (private.performance_reviews_flow).
-- A shared review stays as it is for them too; they correct it with a new version.
select pg_temp.patch('public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status)',
  'select ((me.role = ''hr''', 'select ((me.role in (''founder'', ''business_head'', ''hr'')');
select pg_temp.patch('private.can_be_performance_reviewer(uuid, uuid)',
  'and r.role in (', 'and r.id is distinct from p_person_id
       and (private.approves_own(r.id) or r.role in (',
  'and private.is_above(r.id, p_person_id)', 'and private.is_above(r.id, p_person_id))');
select pg_temp.patch('private.guard_performance_reviews()',
  'if old.reviewer_id is distinct from me then',
  'if old.reviewer_id is distinct from me and not public.is_top() then');

select pg_temp.patch('public.can_edit_requisition(uuid)', 'me.role in (''business_head'',', 'me.role in (''founder'', ''business_head'',');

-- Who runs hiring (P4-T07) is one function.
select pg_temp.patch('private.runs_hiring(public.app_role)', '(''talent'', ''business_head'')', '(''talent'', ''business_head'', ''founder'')');

-- Handing over work (P4-T09) moves each record as a single change by the same person would, so that is theirs already.
-- What the Founder may hold since this file, the Founder may also be handed: a project, its approval, a task's review
-- and a candidate; a Studio item both of them.
select pg_temp.patch('private.handover_kinds()',
  '''/projects'',
     ''{business_head,digital_marketing_head,operations_head,account_manager,team_lead,employee}''',
  '''/projects'',
     ''{founder,business_head,digital_marketing_head,operations_head,account_manager,team_lead,employee}''',
  '''/tech'', ''{business_head,digital_marketing_head,operations_head,team_lead}''',
  '''/tech'', ''{founder,business_head,digital_marketing_head,operations_head,team_lead}''',
  '''/tasks'', ''{business_head,digital_marketing_head,operations_head,account_manager,team_lead}''',
  '''/tasks'', ''{founder,business_head,digital_marketing_head,operations_head,account_manager,team_lead}''',
  '''{talent,business_head}''', '''{talent,founder,business_head}''',
  '''/studio'',
     ''{digital_marketing_head,operations_head,team_lead,employee}''',
  '''/studio'',
     ''{founder,business_head,digital_marketing_head,operations_head,team_lead,employee}''');

-- Joiners. The private details stay with HR: a person these two add has none, and HR adds them afterwards.
alter policy joiner_setups_insert on public.joiner_setups with check ((select private.holds('hr')));
alter policy joiner_setups_update on public.joiner_setups using ((select private.holds('hr'))) with check ((select private.holds('hr')));
select pg_temp.patch('private.joiner_setups_hidden(uuid)', 'public.my_role() = ''hr''', 'private.holds(''hr'')');
-- What is attached to a sheet may be a private document (a passport scan): its files and remarks stay with HR.
select pg_temp.patch('private.can_read_record_content(text, uuid)',
  'v := exists (select 1 from private.joiner_setups_hidden(p_record_id));',
  'v := public.my_role() = ''hr'' and exists (select 1 from private.joiner_setups_hidden(p_record_id));');
select pg_temp.patch('public.joiner_email_check(text, uuid)', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');
select pg_temp.patch('public.joiner_scope_options()', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');
select pg_temp.patch('public.joiner_setup_checks(uuid)', 'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');
-- Create is their approval too, so nothing waits for the other one of the two. Only when they do it themselves: who
-- covers for one of them (p_approver is then the person covered) gives no more than before.
select pg_temp.patch('public.create_joiner(uuid, jsonb)',
  'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')',
  '  if js.role = any (setup.direct_roles()) then',
  '  if public.is_top() then
    if exists (select 1 from jsonb_each_text(v_priv) e where btrim(coalesce(e.value, '''')) <> '''') then
      raise exception using errcode = ''42501'', message = ''HR adds the private details. Create the person without them'';
    end if;
    -- Who creates it approved it: not the one it was sent to before, nor their note.
    update public.joiner_setups set approver_id = me, decision_note = null, decided_at = null where id = js.id;
    return setup.make_person(js.id, ''{}'', me);
  end if;
  if js.role = any (setup.direct_roles()) then');
select pg_temp.patch('setup.make_person(uuid, jsonb, uuid)',
  'v_approver := setup.approver_of(v_kind, v_scope, js.department_id, js.created_by);',
  'v_approver := case when public.is_top() and private.approves_own(p_approver) and v_kind in (''department_lead'', ''unit_head'', ''scope_grant'') then p_approver
                       else setup.approver_of(v_kind, v_scope, js.department_id, js.created_by) end;');
select pg_temp.patch('setup.joiner_checks(public.joiner_setups)',
  'or v_direct or v_sheet is not null, true,', 'or v_direct or v_sheet is not null or public.is_top(), true,',
  'when v_direct then ''You create this role yourself''', 'when v_direct or public.is_top() then ''You create this role yourself''',
  'setup.in_line(v_mgr.id, v_hr)', '(not private.approves_own(v_hr) and setup.in_line(v_mgr.id, v_hr))',
  'v_approver := setup.approver_of(v_kind, v_scope, js.department_id, v_hr);',
  'v_approver := case when public.is_top() and v_kind in (''department_lead'', ''unit_head'', ''scope_grant'') then public.current_person_id()
                       else setup.approver_of(v_kind, v_scope, js.department_id, v_hr) end;',
  'v_approver = v_sheet)', '(v_approver = v_sheet or public.is_top() and v_approver = public.current_person_id()))',
  '''direct'', coalesce(v_direct, false)', '''direct'', coalesce(v_direct, false) or public.is_top()');

alter policy setup_requests_insert on public.setup_requests with check ((select private.holds('hr')) and status = 'pending');
alter policy setup_requests_update on public.setup_requests
  using ((select private.holds('hr'))) with check ((select private.holds('hr')) and status = 'pending');
select pg_temp.patch('private.check_setup_request(uuid, public.setup_request_kind, uuid, uuid, uuid, uuid)',
  'public.my_role() is distinct from ''hr''', 'not private.holds(''hr'')');
-- They decide any waiting joiner sheet or setup request, one they sent themselves included; never one about themselves.
select pg_temp.patch('public.decide_joiner_setup(uuid, boolean, text)',
  'or me is not distinct from js.created_by or me is not distinct from js.submitted_by',
  'or not public.is_top() and (me is not distinct from js.created_by or me is not distinct from js.submitted_by)',
  'or not (me = js.approver_id or public.delegated_to_me(js.approver_id, ''approvals'')) then',
  'or not (public.is_top() or me = js.approver_id or public.delegated_to_me(js.approver_id, ''approvals'')) then',
  'if not setup.sheet_approver_ok(js.approver_id, js) then', 'if not public.is_top() and not setup.sheet_approver_ok(js.approver_id, js) then',
  'perform setup.make_person(js.id, ''{}''::jsonb, js.approver_id);',
  'perform setup.make_person(js.id, ''{}''::jsonb, case when public.is_top() then me else js.approver_id end);');
-- (And a sheet without an approver is nobody's to read by its number: "me = null" was no refusal.)
select pg_temp.patch('public.joiner_sheet_review(uuid)',
  'me = js.approver_id or v_delegate) then', 'coalesce(me = js.approver_id, false) or v_delegate) then',
  'and me is distinct from js.created_by', 'and (public.is_top() or me is distinct from js.created_by',
  'and (me = js.approver_id or v_delegate) and setup.sheet_approver_ok(js.approver_id, js)',
  'and (me = js.approver_id or v_delegate) and setup.sheet_approver_ok(js.approver_id, js))');
select pg_temp.patch('public.decide_setup_request(uuid, boolean, text)',
  'or me = r.person_id or me is not distinct from v_requester', 'or me = r.person_id
     or not public.is_top() and (me is not distinct from v_requester',
  'or not setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester) then',
  'or not setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester)) then');
select pg_temp.patch('public.setup_request_card(uuid)',
  'and me <> r.person_id and me is distinct from v_requester', 'and me <> r.person_id
                  and (public.is_top() or me is distinct from v_requester',
  'and setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester)',
  'and setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester))');

alter policy work_sheets_insert on public.work_sheets with check ((select private.holds('hr')));
alter policy work_sheets_update on public.work_sheets using ((select private.holds('hr'))) with check ((select private.holds('hr')));
alter policy work_sheet_columns_insert on public.work_sheet_columns with check ((select private.holds('hr')));
alter policy work_sheet_columns_update on public.work_sheet_columns
  using ((select private.holds('hr'))) with check ((select private.holds('hr')));

-- =====================================================================================================
-- G. Settings, integrations, imports and the audit log
-- =====================================================================================================
alter policy sectors_insert on public.sectors with check ((select private.holds('portal_admin')));
alter policy sectors_update on public.sectors using ((select private.holds('portal_admin'))) with check ((select private.holds('portal_admin')));
alter policy services_insert on public.services with check ((select private.holds('portal_admin')));
alter policy services_update on public.services using ((select private.holds('portal_admin'))) with check ((select private.holds('portal_admin')));
alter policy allowed_email_domains_select on public.allowed_email_domains using ((select private.holds('portal_admin')));
alter policy allowed_email_domains_insert on public.allowed_email_domains with check ((select private.holds('portal_admin')));
alter policy allowed_email_domains_update on public.allowed_email_domains
  using ((select private.holds('portal_admin'))) with check ((select private.holds('portal_admin')));

-- Either of the two can open the panel to new people alone, so the other one hears of it; and both hear of it when
-- somebody does it who covers for one of them. The entry is in the audit log (both tables are in it).
-- TODO(user question, 2026-12-26): should some of this wait for the other one's approval?
create or replace function private.tell_the_other_one() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_today date := work.local_date(now());
  v_who text := alerts.name_of(me);
  v_covers text;
  v_what text;
begin
  if me is null then
    return null;   -- a seed or a job
  end if;
  if not public.is_top() then
    select string_agg(alerts.name_of(p.id), ' and ' order by p.id) into v_covers
    from public.people p where p.role in ('founder', 'business_head') and public.delegated_to_me(p.id, 'approvals');
    if v_covers is null then
      return null;   -- in their own right, as before
    end if;
    v_who := v_who || ', who covers for ' || v_covers || ',';
  end if;
  if tg_table_name = 'allowed_email_domains' then
    perform setup.tell(p.id, 'role_changed', v_who || ' lets a new email domain sign in: ' || new.domain,
                       'People added with an address there can sign in from now on.', '/admin/audit', 'table=allowed_email_domains')
    from public.people p where p.role in ('founder', 'business_head') and p.id <> me;
    return null;
  end if;
  v_what := case
    when tg_op = 'INSERT' or new.role is distinct from old.role then ' made ' || alerts.name_of(new.id) || ' ' || setup.role_label(new.role)
    when (old.employment_status = 'exited' or old.exit_on < v_today)
         and new.employment_status is distinct from 'exited' and coalesce(new.exit_on >= v_today, true)
      then ' brought back ' || alerts.name_of(new.id) || ', ' || setup.role_label(new.role)
    when new.work_email is distinct from old.work_email
      then ' changed the sign-in email of ' || alerts.name_of(new.id) || ', ' || setup.role_label(new.role) end;
  if v_what is not null then
    perform setup.tell(p.id, 'role_changed', v_who || v_what,
                       'Open their page to look. If you did not expect this, talk to ' || alerts.name_of(me) || '.', '/people/' || new.id)
    from public.people p where p.role in ('founder', 'business_head') and p.id not in (me, new.id);
  end if;
  return null;
end $$;
comment on function private.tell_the_other_one() is
  'P2-T11 (docs/04 §3 note 15): when the Founder or the Business Head adds a sign-in domain, makes someone HR, Portal Admin, Business Head or Founder, brings such a person back, or gives one who never signed in another email, the other one is told; both when somebody does it who covers for one of them.';
revoke all on function private.tell_the_other_one() from public, anon, authenticated;
create trigger allowed_email_domains_80_tell after insert or update of domain on public.allowed_email_domains
  for each row execute function private.tell_the_other_one();
create trigger people_80_tell_insert after insert on public.people
  for each row when (new.role in ('hr', 'portal_admin', 'business_head', 'founder')) execute function private.tell_the_other_one();
create trigger people_80_tell_update after update of role, work_email, employment_status, exit_on on public.people
  for each row when (new.role in ('hr', 'portal_admin', 'business_head', 'founder')) execute function private.tell_the_other_one();

-- The token itself is in Vault and nobody reads it (docs/04 §3 note 2); these two add and change connections.
alter policy integration_connections_insert on public.integration_connections with check ((select private.holds('portal_admin')));
alter policy integration_connections_update on public.integration_connections
  using ((select private.holds('portal_admin'))) with check ((select private.holds('portal_admin')));

-- Every sheet but people_private; each row is still written as the uploader, through the same rules as the panel.
select pg_temp.patch('private.import_may_load(text)',
  'when ''founder'' then p_sheet in (''brands'', ''brand_members'')', 'when ''founder'' then p_sheet <> ''people_private''',
  'when ''business_head'' then p_sheet in (''brands'', ''brand_members'')', 'when ''business_head'' then p_sheet <> ''people_private''');

alter policy audit_log_select on public.audit_log using (
  ((select public.is_top()) or table_name in (select private.reach_audit_tables()))
  and (coalesce(table_name, '') not in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments', 'reviews',
                                        'performance_reviews')
       or (select public.can_read_audit_content(id))));
select pg_temp.patch('public.can_see_audit_row(text)', 'me.role = ''founder''', 'me.role in (''founder'', ''business_head'')');
select pg_temp.patch('public.can_read_audit_content(bigint)', 'not in (''founder'', ''portal_admin'')', 'not in (''founder'', ''business_head'', ''portal_admin'')',
  -- An entry is read as a whole, so one image of a review about the reader that is not shared closes it. "Not shared" is
  -- everything but these two statuses, so also a cancelled one (P4-T05), as can_see_performance_review_row has it.
  '  if a.table_name in (''reviews'', ''attachments'') then',
  '  if a.table_name = ''performance_reviews''
     and exists (select 1 from unnest(array[a.before, a.after]) i(img)
                 where i.img ->> ''person_id'' = public.current_person_id()::text
                   and coalesce(i.img ->> ''status'', '''') not in (''submitted'', ''acknowledged'')) then
    return false;
  end if;
  if a.table_name in (''reviews'', ''attachments'') then');

-- =====================================================================================================
-- H. The columns one role owns (private.column_guard_rules): the two are added to the rows that name an owner
-- =====================================================================================================
do $$
declare
  v text := pg_get_functiondef('private.column_guard_rules()'::regprocedure);
  r record;
begin
  for r in select * from (values
    ('contracts',            'roles',   'finance'),
    ('saved_views',          'roles',   'team_lead'),
    ('saved_views',          'unset',   'team_lead'),
    ('budget_plans',         'roles',   'digital_marketing_head,account_manager'),
    ('budget_plans',         'unset',   'digital_marketing_head,account_manager'),
    ('content_items',        'roles',   'team_lead'),
    ('content_items',        'unset',   'team_lead'),
    ('content_items',        'roles',   'account_manager'),
    ('content_items',        'unset',   'account_manager'),
    ('campaign_creators',    'roles',   'team_lead'),
    ('campaign_creators',    'unset',   'team_lead'),
    ('payments',             'writers', 'finance'),
    ('monthly_deliverables', 'roles',   'team_lead'),
    ('role_profiles',        'roles',   'portal_admin'),
    ('ad_accounts',          'roles',   'team_lead,digital_marketing_head'),
    ('ad_accounts',          'unset',   'team_lead,digital_marketing_head'),
    ('ad_campaigns',         'roles',   'team_lead')) x (tbl, kind, owner)
  loop
    if strpos(v, format('(%L, %L, %L,', r.tbl, r.kind, r.owner)) = 0 then
      raise exception 'P2-T11: private.column_guard_rules has no line %, %, %', r.tbl, r.kind, r.owner;
    end if;
    v := replace(v, format('(%L, %L, %L,', r.tbl, r.kind, r.owner), format('(%L, %L, %L,', r.tbl, r.kind, r.owner || ',founder,business_head'));
  end loop;
  execute v;
end $$;

drop function pg_temp.patch(regprocedure, text[]);
