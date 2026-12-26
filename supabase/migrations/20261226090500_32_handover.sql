-- P4-T09 (2 of 2): Handover (docs/02 F24; docs/04 §3, §7). Everything one person holds, in one list by kind, and
-- moving it to one or several people with a check beforehand.
--
--   private.handover_kinds()          the list of kinds: where each lives, when it is open, who may move it. One
--                                     definition for the list, the counts and the moves, so they cannot drift.
--   public.handover_people()          the people whose work the caller may hand over, with how much is open
--   public.handover_sections(person)  the kinds and how many of each, counted by the system
--   public.handover_records(person)   the records themselves, read as the caller (RLS)
--   public.hand_over(person, moves, check)   moves them, as the caller
--
-- The moves are ordinary writes by the signed-in person: SECURITY INVOKER, one UPDATE per record, so every policy
-- and every guard that holds for a single change holds here too (rights, who may review what, who may own what).
-- Nothing here gives a right the caller does not have. HR for example opens the page for anyone who leaves and
-- sees how much there is, but does not read or move tasks and brands (docs/04 §3): it sees the count, and who does.
--
-- Who may open it: someone above the person in the line, HR, the Founder and the Business Head; and, with the
-- records they can open and no counts, a Team Lead or a head while the person holds an open task in their
-- departments (someone who changed teams). Nobody hands over their own work here, and never the Portal Admin.

-- =====================================================================================================
-- A. The table of what was handed over
-- =====================================================================================================
create table public.handovers (
  id uuid default gen_random_uuid() primary key,
  person_id uuid not null,
  to_person_id uuid,
  kind text not null,
  record_ids uuid[] not null,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.handovers enable row level security;
comment on table public.handovers is 'Who took over what from whom (docs/02 F24): one row per kind of record and receiver in one hand-over. Each record keeps its own history as well.';
comment on column public.handovers.id is 'Primary key [filled by: sys]';
comment on column public.handovers.person_id is 'Whose work it was [filled by: sys]';
comment on column public.handovers.to_person_id is 'Who took it over; empty when a cover was only ended [filled by: sys]';
comment on column public.handovers.kind is 'The kind of record: task, brand, report, deal and so on [filled by: sys]';
comment on column public.handovers.record_ids is 'The records that moved [filled by: sys]';
comment on column public.handovers.created_at is 'Created [filled by: sys]';
comment on column public.handovers.created_by is 'Creator [filled by: sys]';
comment on column public.handovers.updated_at is 'Last change [filled by: sys]';
comment on column public.handovers.updated_by is 'Last changed by [filled by: sys]';
alter table public.handovers add foreign key (person_id) references public.people(id);
alter table public.handovers add foreign key (to_person_id) references public.people(id);
alter table public.handovers add foreign key (created_by) references public.people(id);
alter table public.handovers add foreign key (updated_by) references public.people(id);
create index on public.handovers (person_id);
create index on public.handovers (to_person_id);
select audit.attach_all();

-- =====================================================================================================
-- B. Who may hand over whose work
-- =====================================================================================================
-- 'full': above them in the line, HR, the Founder, the Business Head. 'work': a Team Lead or a head while the
-- person holds an open task in their departments. Null: nobody else.
create or replace function private.handover_reach(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when me.id is null or p_person is null or p_person = me.id or me.role = 'portal_admin'
         or not exists (select 1 from public.people p where p.id = p_person) then null
    when me.role in ('founder', 'business_head', 'hr') or public.in_line_of(p_person) then 'full'
    when me.role in ('team_lead', 'digital_marketing_head', 'operations_head')
         and exists (select 1 from public.tasks t
                     where t.assignee_id = p_person and t.status not in ('approved', 'closed', 'cancelled')
                       and t.department_id = any (private.work_department_ids())) then 'work' end
  from (select 1) one left join private.me() me on true;
$$;
create or replace function private.may_hand_over(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(private.handover_reach(p_person) = 'full', false);
$$;
comment on function private.handover_reach(uuid) is
  'P4-T09 (docs/02 F24): full for the line above, HR and the top; work for a Team Lead or head the person has an open task with; null for everyone else, the person themself and the Portal Admin.';
revoke all on function private.handover_reach(uuid), private.may_hand_over(uuid) from public, anon;
grant execute on function private.handover_reach(uuid), private.may_hand_over(uuid) to authenticated;

create policy handovers_select on public.handovers for select to authenticated
  using ((select private.may_hand_over(person_id)));
create policy handovers_insert on public.handovers for insert to authenticated with check (false);
create policy handovers_update on public.handovers for update to authenticated using (false) with check (false);
revoke insert, update on public.handovers from authenticated, anon;

-- =====================================================================================================
-- C. The kinds
-- =====================================================================================================
-- Constants only; nothing a caller sends ever becomes part of the SQL. r is the row. Moves run in this order, so a
-- new lead, manager, Account Manager or project member is in place before the work that asks for one.
--   how   set      the column names the receiver
--         member   a brand membership ends today and the receiver gets their own from today (never deleted)
--         report   the person reports to the receiver
--         end      a cover ends; nobody receives it
--         follow   moves by itself with something else, listed so that nobody looks for it
--   roles          who may receive it (empty: anyone who works here), where the panel's own forms offer only these
create or replace function private.handover_kinds()
  returns table (pos int, kind text, one text, many text, how text, tbl text, col text, holder text, open text,
                 label text, detail text, link text, page text, roles public.app_role[], who text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    (10, 'department', 'department to lead', 'departments to lead', 'set', 'departments', 'lead_person_id', null, 'true',
     'r.name', null, null, '/people', null::public.app_role[],
     'The Founder or the Business Head sets who leads a department.'),
    (20, 'unit', 'unit to head', 'units to head', 'set', 'business_units', 'head_person_id', null, 'true',
     'r.name', null, null, '/people', '{business_head,digital_marketing_head,operations_head}',
     'The Founder or the Business Head sets who heads a unit.'),
    (30, 'report', 'person reporting to them', 'people reporting to them', 'report', 'people', 'manager_id', null,
     'r.employment_status <> ''exited''', 'coalesce(r.display_name, r.full_name)', 'r.designation',
     '''/people/'' || r.id', '/people', '{founder,business_head,digital_marketing_head,operations_head,sales_head,team_lead,hr}',
     'HR, the Business Head or the Founder changes who someone reports to. Their leave and access requests go to the new manager with them.'),
    (31, 'leave', 'leave request waiting', 'leave requests waiting', 'follow', 'leave_requests', null,
     '(select p.manager_id from public.people p where p.id = r.person_id)', 'r.status = ''pending''',
     '(select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.person_id)',
     'to_char(r.from_date, ''DD Mon'') || '' to '' || to_char(r.to_date, ''DD Mon'')', '''/people?tab=leave''', '/people', null,
     'A leave request goes to the new manager with the person who asked. HR can decide it too.'),
    (32, 'template', 'task template of their department', 'task templates of their department', 'follow', 'task_templates', null,
     '(select d.lead_person_id from public.departments d where d.id = r.department_id)', 'r.active is not false',
     'r.name', 'case when r.recurrence is not null then ''recurring'' end', null, '/tasks', null,
     'Task templates belong to the department and go to its new Team Lead.'),
    (40, 'brand', 'brand as Account Manager', 'brands as Account Manager', 'set', 'brands', 'account_manager_id', null,
     'r.status <> ''churned''', 'r.name', null, '''/brands/'' || r.slug', '/brands', '{account_manager}',
     'The Head of Sales, the Business Head or the Founder names a brand''s Account Manager.'),
    (50, 'brand_member', 'brand team membership', 'brand team memberships', 'member', 'brand_members', 'person_id', null,
     '(r.to_date is null or r.to_date > work.local_date(now()))',
     '(select b.name from public.brands b where b.id = r.brand_id)', 'replace(r.role_on_brand::text, ''_'', '' '')',
     '(select ''/brands/'' || b.slug from public.brands b where b.id = r.brand_id)', '/brands',
     '{business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}',
     'The brand''s Account Manager, the Head of Sales, the Business Head, or a Team Lead or head for their own people changes a brand''s team.'),
    (60, 'project', 'project', 'projects', 'set', 'projects', 'owner_id', null, 'r.status not in (''done'', ''cancelled'')',
     'r.code || '' '' || r.name', 'case when r.target_end_on is not null then ''due '' || to_char(r.target_end_on, ''DD Mon'') end',
     'case when private.is_tech_unit(r.unit_id) then ''/tech'' else '''' end || ''/projects/'' || r.code', '/projects',
     '{business_head,digital_marketing_head,operations_head,account_manager,team_lead,employee}',
     'The Team Lead or head of the project''s department, the brand''s Account Manager or the Business Head moves a project.'),
    (70, 'project_approval', 'project proposal to approve', 'project proposals to approve', 'set', 'projects', 'approver_id', null,
     '(r.status in (''proposal_drafting'', ''awaiting_approval'') and r.approved_at is null)',
     'r.code || '' '' || r.name', null, '''/tech/projects/'' || r.code', '/tech', '{business_head,digital_marketing_head,operations_head,team_lead}',
     'The Team Lead or head of the project''s department or the Business Head chooses who approves the proposal.'),
    (80, 'project_member', 'project team membership', 'project team memberships', 'set', 'project_members', 'person_id', null,
     'exists (select 1 from public.projects x where x.id = r.project_id and x.status not in (''done'', ''cancelled''))',
     '(select x.code || '' '' || x.name from public.projects x where x.id = r.project_id)', 'r.role',
     '(select case when private.is_tech_unit(x.unit_id) then ''/tech'' else '''' end || ''/projects/'' || x.code from public.projects x where x.id = r.project_id)',
     '/projects', null, 'The Team Lead or head of the project''s department, the brand''s Account Manager or the Business Head changes a project''s team.'),
    (90, 'deal', 'deal or lead', 'deals and leads', 'set', 'opportunities', 'owner_id', null, 'r.stage not in (''active'', ''lost'')',
     'r.code || '' '' || r.company_name', 'replace(r.stage::text, ''_'', '' '')', '''/sales/'' || r.code', '/sales',
     '{sales_head,sales_exec,account_manager}', 'The Head of Sales, Sales Ops or the Business Head moves a deal.'),
    (100, 'deal_am', 'deal as Account Manager', 'deals as Account Manager', 'set', 'opportunities', 'account_manager_id', null,
     'r.stage not in (''active'', ''lost'')', 'r.code || '' '' || r.company_name', 'replace(r.stage::text, ''_'', '' '')',
     '''/sales/'' || r.code', '/sales', '{account_manager}', 'The Head of Sales or the Business Head names a deal''s Account Manager.'),
    (110, 'call', 'call to hold', 'calls to hold', 'set', 'calls', 'owner_id', null, '(r.status = ''scheduled'' and r.held_at is null)',
     'upper(left(r.kind::text, 1)) || replace(substr(r.kind::text, 2), ''_'', '' '') || coalesce('' with '' || (select o.company_name from public.opportunities o where o.id = r.opportunity_id), '' for '' || (select b.name from public.brands b where b.id = r.brand_id), '''')',
     'to_char(r.scheduled_at at time zone ''Asia/Kolkata'', ''DD Mon HH24:MI'')',
     '(select ''/sales/'' || o.code from public.opportunities o where o.id = r.opportunity_id)', '/sales',
     '{sales_head,sales_exec,account_manager}', 'The deal''s own people, the Head of Sales or the Business Head move a call.'),
    (120, 'issue', 'client issue', 'client issues', 'set', 'client_issues', 'owner_id', null, 'r.status in (''open'', ''responded'')',
     'r.summary', '(select b.name from public.brands b where b.id = r.brand_id)',
     '(select ''/brands/'' || b.slug || ''?issue='' || r.id from public.brands b where b.id = r.brand_id)', '/brands', null,
     'The brand''s Account Manager, the Head of Sales or the Business Head moves a client issue.'),
    (130, 'onboarding', 'client onboarding item', 'client onboarding items', 'set', 'onboarding_items', 'owner_id', null, 'r.status = ''pending''',
     'r.label', '(select b.name from public.brands b where b.id = r.brand_id)',
     '(select ''/brands/'' || b.slug from public.brands b where b.id = r.brand_id)', '/brands', null,
     'The brand''s Account Manager, the Head of Sales or the Business Head moves an onboarding item.'),
    (140, 'sow_item', 'SOW line', 'SOW lines', 'set', 'sow_items', 'owner_person_id', null,
     '(r.archived_at is null and exists (select 1 from public.sows s where s.id = r.sow_id and s.status <> ''superseded''))',
     'r.deliverable', '(select b.name from public.sows s join public.brands b on b.id = s.brand_id where s.id = r.sow_id)', null, '/brands', null,
     'The Team Lead of the line''s department or the brand''s Account Manager names who owns a SOW line.'),
    (150, 'studio', 'Studio item', 'Studio items', 'set', 'studio_items', 'owner_id', null, 'r.stage not in (''delivered'', ''cancelled'')',
     'r.title', 'replace(r.stage::text, ''_'', '' '') || '', due '' || to_char(r.due_on, ''DD Mon'')', '''/studio/'' || r.id', '/studio',
     '{digital_marketing_head,operations_head,team_lead,employee}', 'The Studio Team Lead moves a Studio item.'),
    (160, 'campaign', 'creator campaign', 'creator campaigns', 'set', 'influencer_campaigns', 'owner_id', null,
     'coalesce(r.status, ''planning'') in (''planning'', ''live'')', 'r.name', '(select b.name from public.brands b where b.id = r.brand_id)',
     '''/agency/influencers/campaigns/'' || r.id', '/agency/influencers', '{digital_marketing_head,team_lead,employee}',
     'The Influencer Team Lead or the Digital Marketing Head moves a campaign.'),
    (170, 'content', 'content item', 'content items', 'set', 'content_items', 'owner_id', null, 'r.status not in (''published'', ''cancelled'')',
     'r.title', 'to_char(r.planned_publish_at at time zone ''Asia/Kolkata'', ''DD Mon'')', null, '/agency/content', '{team_lead,employee}',
     'The Social media Team Lead names who owns a content item.'),
    (180, 'content_design', 'content item to design', 'content items to design', 'set', 'content_items', 'designer_id', null,
     'r.status not in (''published'', ''cancelled'')', 'r.title', 'to_char(r.planned_publish_at at time zone ''Asia/Kolkata'', ''DD Mon'')', null,
     '/agency/content', '{team_lead,employee}', 'The Social media Team Lead names who designs a content item.'),
    (190, 'ad_account', 'ad account', 'ad accounts', 'set', 'ad_accounts', 'owner_id', null, 'true',
     'coalesce(r.name, r.platform::text)', '(select b.name from public.brands b where b.id = r.brand_id)', null, '/agency/ads', '{team_lead,employee}',
     'The Performance ads Team Lead or the Digital Marketing Head names who runs an ad account.'),
    (200, 'social_account', 'social account', 'social accounts', 'set', 'social_accounts', 'owner_id', null, 'true',
     'coalesce(r.handle, r.platform::text)', '(select b.name from public.brands b where b.id = r.brand_id)', null, '/agency/content', '{team_lead,employee}',
     'The Social media Team Lead or the Digital Marketing Head names who runs a social account.'),
    (210, 'seo_site', 'SEO site', 'SEO sites', 'set', 'seo_sites', 'owner_id', null, 'true',
     'r.domain', '(select b.name from public.brands b where b.id = r.brand_id)', null, '/agency/seo', '{team_lead,employee}',
     'The SEO Team Lead or the Digital Marketing Head names who looks after a site.'),
    (220, 'seo_issue', 'SEO issue', 'SEO issues', 'set', 'seo_issues', 'owner_id', null, 'r.status in (''open'', ''in_progress'')',
     'r.title', '(select s.domain from public.seo_sites s where s.id = r.site_id)', null, '/agency/seo', '{team_lead,employee}',
     'The SEO Team Lead or the Digital Marketing Head names who fixes an issue.'),
    (230, 'defect', 'defect', 'defects', 'set', 'defects', 'owner_id', null, 'r.status in (''open'', ''fixed'')',
     'r.title', 'r.severity::text', '''/tech/defects/'' || r.id', '/tech', null, 'The Team Lead of the project gives a defect to someone else.'),
    (240, 'task', 'task', 'tasks', 'set', 'tasks', 'assignee_id', null, 'r.status not in (''approved'', ''closed'', ''cancelled'')',
     'r.key || '' '' || r.title', '''due '' || to_char(r.due_at at time zone ''Asia/Kolkata'', ''DD Mon'')', '''/tasks/'' || r.key', '/tasks', null,
     'The Team Lead or head of the task''s department, the brand''s Account Manager or the Business Head reassigns a task.'),
    (250, 'task_review', 'task review', 'task reviews', 'set', 'tasks', 'reviewer_id', null, 'r.status not in (''approved'', ''closed'', ''cancelled'')',
     'r.key || '' '' || r.title', 'replace(r.status::text, ''_'', '' '')', '''/tasks/'' || r.key', '/tasks', '{business_head,digital_marketing_head,operations_head,account_manager,team_lead}',
     'The Team Lead or head of the task''s department, the brand''s Account Manager or the Business Head chooses the reviewer.'),
    (260, 'blocker', 'blocker', 'blockers', 'set', 'blockers', 'owner_id', null, 'r.status = ''open''',
     'coalesce(left(r.impact, 120), ''Blocker'')', null, '''/blockers/'' || r.id', '/blockers', null,
     'The Team Lead or head of the work that is blocked moves a blocker.'),
    (270, 'decision', 'decision to take', 'decisions to take', 'set', 'decisions', 'decider_id', null, 'r.status = ''open''',
     'r.title', null, '''/decisions/'' || r.id', '/decisions', '{founder,business_head}', 'The Founder or the Business Head chooses who decides.'),
    (280, 'performance_review', 'performance review to write', 'performance reviews to write', 'set', 'performance_reviews', 'reviewer_id', null,
     'r.status = ''draft''', '(select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.person_id)', 'r.cycle', null, '/people',
     '{digital_marketing_head,sales_head,team_lead,hr}', 'HR chooses who writes a performance review.'),
    (290, 'joiner_item', 'joiner checklist item', 'joiner checklist items', 'set', 'employee_onboarding_items', 'owner_id', null, 'r.done_at is null',
     'r.item', '(select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.person_id)', '''/people/'' || r.person_id || ''?tab=joining''',
     '/people', null, 'HR moves a joiner checklist item.'),
    (300, 'candidate', 'candidate', 'candidates', 'set', 'candidates', 'owner_id', null, 'r.stage not in (''joined'', ''rejected'', ''withdrawn'')',
     'r.name', 'r.stage::text', null, '/hiring', '{talent,hr}', 'HR or Talent moves a candidate.'),
    (305, 'setup_request', 'joiner approval waiting', 'joiner approvals waiting', 'follow', 'setup_requests', null, 'r.approver_id', 'r.status = ''pending''',
     '(select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.person_id)', 'replace(r.kind::text, ''_'', '' '')', null, '/people', null,
     'A joiner approval stays with the person it was sent to: HR cancels it and asks again.'),
    (310, 'remark', 'open remark', 'open remarks', 'set', 'threads', 'assignee_id', null,
     '(r.type <> ''note'' and r.status in (''open'', ''answered'', ''done_check'', ''reopened''))',
     'r.record_label', 'r.type::text', '''/inbox?thread='' || r.id', '/inbox', null,
     'Whoever raised the remark, a manager of its owner, the Founder or the Business Head gives it to someone else.'),
    (320, 'alert', 'open alert', 'open alerts', 'set', 'alerts', 'owner_id', null, 'r.state in (''open'', ''acknowledged'', ''snoozed'')',
     'r.title', 'r.severity::text', 'coalesce(r.link_path, ''/'')', '/inbox', null,
     'A manager of the owner, the Founder or the Business Head hands an alert over, to someone in their line. An alert about a record above follows it at the next check.'),
    (330, 'cover_given', 'cover they set up', 'covers they set up', 'end', 'delegations', null, 'r.from_person_id', 'r.ends_on >= work.local_date(now())',
     '''Covered by '' || (select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.to_person_id)',
     'to_char(r.starts_on, ''DD Mon'') || '' to '' || to_char(r.ends_on, ''DD Mon'')', '''/settings/delegation''', '/settings/delegation', null,
     'HR, the Founder or the Business Head ends a cover.'),
    (340, 'cover_taken', 'cover for someone else', 'covers for someone else', 'end', 'delegations', null, 'r.to_person_id', 'r.ends_on >= work.local_date(now())',
     '''Covers for '' || (select coalesce(p.display_name, p.full_name) from public.people p where p.id = r.from_person_id)',
     'to_char(r.starts_on, ''DD Mon'') || '' to '' || to_char(r.ends_on, ''DD Mon'')', '''/settings/delegation''', '/settings/delegation', null,
     'HR, the Founder or the Business Head ends a cover. The person away can choose someone else.');
$$;
comment on function private.handover_kinds() is
  'P4-T09 (docs/02 F24): every kind of record a person can hold, where it lives, when it is open, who may move and who may receive it. The list, the counts and the moves all read it.';
-- The person a row of a kind is with.
create or replace function private.handover_holder(p_holder text, p_col text) returns text
  language sql immutable set search_path = public, pg_temp as $$ select coalesce(p_holder, 'r.' || quote_ident(p_col)); $$;
revoke all on function private.handover_kinds(), private.handover_holder(text, text) from public, anon;
grant execute on function private.handover_kinds(), private.handover_holder(text, text) to authenticated;

-- =====================================================================================================
-- D. How much there is
-- =====================================================================================================
-- Counted as the owner, for everyone or for one person: numbers only, never a name.
create or replace function private.handover_counts_of(p_person uuid default null)
  returns table (person_id uuid, kind text, total int)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  k record;
begin
  for k in select * from private.handover_kinds() x order by x.pos loop
    return query execute format(
      'select h.p, %L::text, count(*)::int from (select %s as p from public.%I r where (%s)) h
       where h.p is not null and ($1 is null or h.p = $1) group by h.p',
      k.kind, private.handover_holder(k.holder, k.col), k.tbl, k.open) using p_person;
  end loop;
end $$;

-- "3 tasks, 1 brand as Account Manager": what somebody has to move, for a message.
create or replace function private.handover_text(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(string_agg(x.total || ' ' || case when x.total = 1 then x.one else x.many end, ', ' order by x.pos)
                    filter (where x.n <= 5), '') || case when count(*) > 5 then ' and more' else '' end
  from (select k.pos, k.one, k.many, c.total, row_number() over (order by k.pos) as n
        from private.handover_counts_of(p_person) c join private.handover_kinds() k on k.kind = c.kind
        where k.how not in ('follow', 'end')) x;
$$;
revoke all on function private.handover_counts_of(uuid), private.handover_text(uuid) from public, anon, authenticated;

create or replace function public.handover_people()
  returns table (person_id uuid, name text, role public.app_role, department text, cannot_sign_in boolean,
                 last_day date, open_items int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select m.id, m.role from private.me() m where m.role <> 'portal_admin'),
  mine as (
    select p.* from public.people p, me
    where p.id <> me.id
      and (me.role in ('founder', 'business_head', 'hr') or p.id in (select private.reach_line_people()))
  ),
  counts as (
    select c.person_id, sum(c.total)::int as n
    from private.handover_counts_of() c join private.handover_kinds() k on k.kind = c.kind
    where k.how not in ('follow', 'end') and exists (select 1 from me)
    group by 1
  )
  select p.id, coalesce(p.display_name, p.full_name), p.role, d.name, not auth_hooks.person_has_access(p.id),
         -- Who is on notice is for HR and the top (docs/04 §6).
         case when me.role in ('founder', 'business_head', 'hr') then p.exit_on end,
         coalesce(c.n, 0)
  from mine p cross join me
  left join public.departments d on d.id = p.department_id
  left join counts c on c.person_id = p.id
  where auth_hooks.person_has_access(p.id) or c.n > 0
  order by (not auth_hooks.person_has_access(p.id)) desc,
           case when me.role in ('founder', 'business_head', 'hr') then p.exit_on end nulls last, 2;
$$;
comment on function public.handover_people() is
  'P4-T09 (F24): the people whose work the caller may hand over, those who can no longer sign in first, with how many open things each still holds. The last day only for HR, the Founder and the Business Head.';

-- total is null for a Team Lead or head outside the person's line: they see the records they can open, no counts.
create or replace function public.handover_sections(p_person_id uuid)
  returns table (kind text, one text, many text, how text, total int, roles public.app_role[], who text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with reach as (select private.handover_reach(p_person_id) as r)
  select k.kind, k.one, k.many, k.how, case when reach.r = 'full' then coalesce(c.total, 0) end, k.roles, k.who
  from reach
  cross join private.handover_kinds() k
  left join lateral (select x.total from private.handover_counts_of(p_person_id) x where x.kind = k.kind) c on reach.r = 'full'
  where reach.r is not null
  order by k.pos;
$$;
comment on function public.handover_sections(uuid) is
  'P4-T09 (F24): the kinds of things a person can hold, how many are open, who may receive and who may move each. Empty for anyone who may not hand over their work.';

create or replace function public.handover_records(p_person_id uuid)
  returns table (kind text, record_id uuid, label text, detail text, link_path text)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  k record;
begin
  if private.handover_reach(p_person_id) is null then
    return;
  end if;
  for k in select * from private.handover_kinds() x order by x.pos loop
    return query execute format(
      'select %L::text, r.id, (%s)::text, (%s)::text, (%s)::text from public.%I r where %s = $1 and (%s) order by 3, 2 limit 300',
      k.kind, k.label, coalesce(k.detail, 'null'), coalesce(k.link, 'null'), k.tbl,
      private.handover_holder(k.holder, k.col), k.open) using p_person_id;
  end loop;
end $$;
comment on function public.handover_records(uuid) is
  'P4-T09 (F24): what a person holds, read as the caller, so a record they cannot open is not named. At most 300 of a kind.';

-- =====================================================================================================
-- E. Moving
-- =====================================================================================================
-- What the bulk page checks before a move, on top of the write's own rules: the same people the single forms
-- offer, and the reason in plain words where the write would only say "not allowed". Null when nothing is wrong.
-- The caller has already read the record (private.hand_over_one).
create or replace function private.handover_refusal(p_person uuid, p_kind text, p_record uuid, p_to uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  k record;
  t public.people;
  v_name text;
begin
  select * into k from private.handover_kinds() x where x.kind = p_kind;
  select * into t from public.people x where x.id = p_to;
  if t.id is null then
    return 'Choose who takes it';
  end if;
  v_name := coalesce(t.display_name, t.full_name);
  if t.id = p_person then
    return 'It is already with ' || v_name;
  end if;
  if not auth_hooks.person_has_access(t.id) then
    return v_name || ' no longer works here';
  end if;
  if k.roles is not null and not (t.role = any (k.roles)) then
    return format('%s is %s. This goes to: %s', v_name, setup.role_label(t.role),
                  (select string_agg(setup.role_label(x), ', ' order by o) from unnest(k.roles) with ordinality u(x, o)));
  end if;
  if p_kind = 'department' then
    if t.department_id is distinct from p_record then
      return v_name || ' works in another department. A lead comes from the department itself';
    end if;
    if t.role in ('employee', 'sales_exec') then
      return v_name || ' is ' || setup.role_label(t.role) || '. Make them the Team Lead first, on People and roles';
    end if;
  elsif p_kind = 'task' and exists (select 1 from public.tasks x where x.id = p_record and x.reviewer_id = t.id) then
    return v_name || ' reviews this task. Nobody reviews their own work: give the review to someone else first';
  elsif p_kind = 'task' and exists (select 1 from public.tasks x where x.id = p_record and x.reviewer_id is not null
                 and not private.can_be_task_reviewer(x.reviewer_id, t.id, x.department_id, x.brand_id)) then
    return (select alerts.name_of(x.reviewer_id) from public.tasks x where x.id = p_record) || ' reviews this task and cannot review '
           || v_name || '''s work. Choose another reviewer on the task first';
  elsif p_kind = 'task_review' and not exists (select 1 from public.tasks x where x.id = p_record
                 and private.can_be_task_reviewer(t.id, x.assignee_id, x.department_id, x.brand_id)) then
    return v_name || ' cannot review it. A reviewer does not do the task, and is the Business Head, a manager above the person who does, the department''s Team Lead or the brand''s Account Manager';
  elsif p_kind = 'project_member' and exists (select 1 from public.project_members m join public.project_members o on o.project_id = m.project_id
                 where o.id = p_record and m.person_id = t.id) then
    return v_name || ' is already on this project';
  elsif p_kind = 'brand_member' and t.role <> 'account_manager'
        and exists (select 1 from public.brand_members m where m.id = p_record and m.role_on_brand = 'account_manager') then
    return v_name || ' is not an Account Manager';
  elsif p_kind = 'performance_review' and not exists (select 1 from public.performance_reviews x where x.id = p_record
                 and private.can_be_performance_reviewer(t.id, x.person_id)) then
    return v_name || ' cannot write it. The reviewer is a manager above the person';
  end if;
  return null;
end $$;

-- A refused write in plain words: the text of our own rules without the table name in front and the document
-- behind it, and for the database's own words who may do it.
create or replace function private.handover_reason(p_state text, p_message text, p_who text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_state in ('42501', '22023', 'P0001', '23514') and p_message !~* 'row-level security|permission denied|violates'
      then upper(left(m.t, 1)) || substr(m.t, 2)
    when p_state = '42501' then 'You cannot move this one to them. ' || p_who
    when p_state = '23505' then 'They already have it'
    else 'It could not be moved' end
  from (select btrim(regexp_replace(regexp_replace(p_message, '^[a-z_]+(\.[a-z_, ]+)?: ', ''), ' \((docs|spec|P[0-9])[^)]*\)', '', 'g')) as t) m;
$$;

-- A report's manager: the rules of /admin/people-roles (20261226090000), as the owner because people_update lets
-- the Founder and the Business Head write nobody's row.
create or replace function private.hand_over_report(p_report uuid, p_from uuid, p_to uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_why text;
  n int;
begin
  select * into p from public.people x where x.id = p_report and x.manager_id = p_from for update;
  if not found then
    return 0;
  end if;
  v_why := private.person_place_refusal(p.id, p.role, p.unit_id, p.department_id, p_to);
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  update public.people set manager_id = p_to where id = p.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- One record, as the caller. Null when it moved, else why not. Whatever it wrote before failing is undone.
create or replace function private.hand_over_one(p_person uuid, p_kind text, p_record uuid, p_to uuid) returns text
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  k record;
  v_look text;
  v_held boolean;
  v_open boolean;
  v_why text;
  v_today date := work.local_date(now());
  m public.brand_members;
  n int := 0;
begin
  select * into k from private.handover_kinds() x where x.kind = p_kind;
  if not found then
    return 'Open the page again';
  end if;
  v_look := format('select %s is not distinct from $2, coalesce((%s), false) from public.%I r where r.id = $1',
                   private.handover_holder(k.holder, k.col), k.open, k.tbl);
  execute v_look into v_held, v_open using p_record, p_person;
  if v_held is null then
    return 'You cannot open this record';
  end if;
  if not v_held then
    return 'It is not with them any more: someone moved it since you opened the page';
  end if;
  if not v_open then
    return 'It was closed since you opened the page';
  end if;
  if k.how = 'follow' then
    return k.who;
  end if;
  if k.how <> 'end' then
    v_why := private.handover_refusal(p_person, p_kind, p_record, p_to);
    if v_why is not null then
      return v_why;
    end if;
  end if;

  begin
    if k.how = 'set' then
      -- The person in the condition again: of two people moving the same record, the second waits for the first
      -- and then finds nothing to move.
      execute format('update public.%I r set %I = $3 where r.id = $1 and r.%I = $2 and (%s)', k.tbl, k.col, k.col, k.open)
        using p_record, p_person, p_to;
      get diagnostics n = row_count;
    elsif k.how = 'report' then
      n := private.hand_over_report(p_record, p_person, p_to);
    elsif k.how = 'end' then
      perform public.end_delegation(p_record);
      n := 1;
    elsif k.how = 'member' then
      update public.brand_members r set to_date = greatest(r.from_date, v_today)
       where r.id = p_record and r.person_id = p_person and (r.to_date is null or r.to_date > v_today)
      returning * into m;
      get diagnostics n = row_count;
      if n > 0 and not exists (select 1 from public.brand_members x
                               where x.brand_id = m.brand_id and x.person_id = p_to
                                 and x.department_id is not distinct from m.department_id
                                 and (x.to_date is null or x.to_date > v_today)) then
        insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
        values (m.brand_id, p_to, m.role_on_brand, m.department_id, greatest(m.from_date, v_today));
      end if;
    end if;
  exception
    when serialization_failure or deadlock_detected or query_canceled then
      raise;
    when others then
      return private.handover_reason(sqlstate, sqlerrm, k.who);
  end;
  if n > 0 then
    return null;
  end if;
  execute v_look into v_held, v_open using p_record, p_person;
  return case when not coalesce(v_held, false) then 'It is not with them any more: someone moved it since you opened the page'
              when not v_open then 'It was closed since you opened the page'
              else 'You cannot move this one. ' || k.who end;
end $$;

-- While a hand-over runs, the message each single change would send to a receiver (or to who covers for them) is
-- held back: they get one for all of it. Messages to anyone else are sent as always.
create or replace function private.hold_handover_notices() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(new.on_behalf_of, new.recipient_id)::text
     = any (string_to_array(pg_catalog.current_setting('kiganto.handover', true), ',')) then
    return null;
  end if;
  return new;
end $$;
create trigger notifications_05_handover before insert on public.notifications
  for each row when (coalesce(pg_catalog.current_setting('kiganto.handover', true), '') <> '')
  execute function private.hold_handover_notices();

-- After the moves: the record of the hand-over, and one message for each receiver. Who may is checked before the
-- moves: a Team Lead who has just moved the last task has no reach left.
create or replace function private.finish_handover(p_person uuid, p_done jsonb) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  insert into public.handovers (person_id, to_person_id, kind, record_ids)
  select p_person, d.person, d.kind, array_agg(d.id order by d.id)
  from jsonb_to_recordset(p_done) d(kind text, id uuid, person uuid)
  group by d.kind, d.person;

  for r in
    select x.person, string_agg(x.n || ' ' || case when x.n = 1 then x.one else x.many end, ', ' order by x.pos) as what,
           (array_agg(x.page order by x.pos))[1] as page,
           bool_or(x.kind = 'issue') as issue, bool_or(x.kind = 'remark') as remark
    from (select d.person, k.kind, k.pos, k.one, k.many, k.page, count(*) as n
          from jsonb_to_recordset(p_done) d(kind text, id uuid, person uuid)
          join private.handover_kinds() k on k.kind = d.kind
          where d.person is not null
          group by 1, 2, 3, 4, 5, 6) x
    group by x.person
  loop
    perform setup.tell(r.person, case when r.issue then 'issue_assigned' when r.remark then 'remark_assigned' else 'task_assigned' end,
      alerts.name_of(public.current_person_id()) || ' handed you work from ' || alerts.name_of(p_person),
      -- "person reporting to them" reads wrongly to the new manager.
      replace(r.what, ' reporting to them', ' to manage') || '.', r.page);
  end loop;
end $$;

-- p_moves  [{"kind": "task", "id": "...", "to": "..."}, ...], at most 300. "to" is empty for a cover that ends.
-- p_check  true: do everything, say what would happen, and undo it. The answer comes from the very same rules.
-- Each kind moves as a whole or not at all: one record that cannot move keeps its kind where it is, and every
-- record that stood in the way is named with the reason. The other kinds still move.
-- Returns {"kinds": [{"kind": "task", "moved": 3, "problems": [{"id": "...", "why": "..."}]}]}.
create or replace function public.hand_over(p_person_id uuid, p_moves jsonb, p_check boolean)
  returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  k record;
  m record;
  v_why text;
  v_moved int;
  v_problems jsonb;
  v_answer jsonb := '[]';
  v_done jsonb := '[]';
begin
  if private.handover_reach(p_person_id) is null then
    raise exception using errcode = '42501', message = 'You cannot hand over this person''s work';
  end if;
  if p_check is null or jsonb_typeof(p_moves) is distinct from 'array' or jsonb_array_length(p_moves) = 0 then
    raise exception using errcode = '22023', message = 'Choose what to hand over, and to whom';
  end if;
  if jsonb_array_length(p_moves) > 300 then
    raise exception using errcode = '22023', message = 'Hand over at most 300 things at a time';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_moves) x(kind text, id uuid, "to" uuid)
             where x.id is null or x.kind is null or not exists (select 1 from private.handover_kinds() c where c.kind = x.kind))
     or exists (select 1 from jsonb_to_recordset(p_moves) x(kind text, id uuid, "to" uuid) group by x.kind, x.id having count(*) > 1) then
    raise exception using errcode = '22023', message = 'Open the page again';
  end if;

  perform set_config('kiganto.handover', coalesce((select string_agg(distinct x."to"::text, ',')
    from jsonb_to_recordset(p_moves) x(kind text, id uuid, "to" uuid)), ''), true);
  begin
    for k in select c.kind, c.how from private.handover_kinds() c
             where c.kind in (select x.kind from jsonb_to_recordset(p_moves) x(kind text)) order by c.pos loop
      v_moved := 0;
      v_problems := '[]';
      begin
        -- One order for everyone, so two hand-overs at once wait for each other instead of blocking each other.
        for m in select x.id, x."to" as person from jsonb_to_recordset(p_moves) x(kind text, id uuid, "to" uuid)
                 where x.kind = k.kind order by x.id loop
          v_why := private.hand_over_one(p_person_id, k.kind, m.id, m.person);
          if v_why is null then
            v_moved := v_moved + 1;
          else
            v_problems := v_problems || jsonb_build_object('id', m.id, 'why', v_why);
          end if;
        end loop;
        if v_problems <> '[]' then
          raise exception using errcode = 'KH001', message = 'undo this kind';
        end if;
      exception when sqlstate 'KH001' then
        v_moved := 0;
      end;
      v_answer := v_answer || jsonb_build_object('kind', k.kind, 'moved', v_moved, 'problems', v_problems);
      if v_moved > 0 then
        v_done := v_done || (select jsonb_agg(jsonb_build_object('kind', k.kind, 'id', x.id,
                                                                 'person', case when k.how <> 'end' then x."to" end))
                             from jsonb_to_recordset(p_moves) x(kind text, id uuid, "to" uuid) where x.kind = k.kind);
      end if;
    end loop;
    if p_check then
      raise exception using errcode = 'KH002', message = 'only checking';
    end if;
  exception when sqlstate 'KH002' then
    null;
  end;
  perform set_config('kiganto.handover', '', true);
  if not p_check and v_done <> '[]' then
    perform private.finish_handover(p_person_id, v_done);
  end if;
  return jsonb_build_object('kinds', v_answer);
end $$;
comment on function public.hand_over(uuid, jsonb, boolean) is
  'P4-T09 (docs/02 F24): moves what a person holds to others, as the caller, each record through its own policies and guards; each kind all or nothing, with the reason per record; p_check runs it and undoes it. One message per receiver.';

revoke all on function private.handover_refusal(uuid, text, uuid, uuid), private.handover_reason(text, text, text),
  private.hand_over_report(uuid, uuid, uuid), private.hand_over_one(uuid, text, uuid, uuid),
  private.hold_handover_notices(), private.finish_handover(uuid, jsonb) from public, anon, authenticated;
-- Called from the invoker functions; schema private is not in the Data API.
grant execute on function private.handover_refusal(uuid, text, uuid, uuid), private.handover_reason(text, text, text),
  private.hand_over_report(uuid, uuid, uuid), private.hand_over_one(uuid, text, uuid, uuid),
  private.finish_handover(uuid, jsonb) to authenticated;
revoke all on function public.handover_people(), public.handover_sections(uuid), public.handover_records(uuid),
  public.hand_over(uuid, jsonb, boolean) from public, anon;
grant execute on function public.handover_people(), public.handover_sections(uuid), public.handover_records(uuid),
  public.hand_over(uuid, jsonb, boolean) to authenticated;
