-- P1-T21 round 2 (2 of 3): approval first, and the review findings (security H-1, M-1, L-1..L-4; QA D-1,
-- L-1, L-2, L-6, L-7; P1-T20 re-check R2-S1). Overrides objects of 20261224400000_06_triggers_joiners.sql
-- and 20261224400100_09_alert_rules_joiners.sql (create or replace, same signatures), and setup.apply_role
-- of 20261224300200_06_triggers_people_r2.sql (two lines, section I). Dropped: setup.tell_request (its
-- callers are gone; section D replaces it).
--
--   A. The draft is an allowlist (M-1): only the panel's 13 keys at the top, each a plain value, and
--      requests as a list of {kind, scope_id, role_on_brand, note}; every other key is dropped at any
--      depth, whatever its case or spelling (Personal_Email, personalEmail, dob, "date_of_birth ").
--      The work email is stored only once its domain is allowed (security L-1): 22023 before that.
--   B. Approval first (H-1; user decision 2026-12-24). Create makes the person at once only for the roles
--      HR adds alone (guard_people, set_person_role): employee, sales executive, talent. For any other
--      role (never the Founder or the Business Head) Create sends the sheet to its approver:
--        * the Founder for a unit head post (Digital Marketing Head, Operations Head, or a unit_head
--          request in the sheet), else the Business Head, or the Founder when there is no Business Head;
--        * the approver (or their approvals delegate, P1-T17) reads the whole sheet in the centred
--          window (public.joiner_sheet_review; the private step is never in it) and approves or declines
--          (public.decide_joiner_setup). Approval creates the person in one transaction with the
--          people_private row, checklist, steps, tool and policy items, the intro meeting and the setup
--          requests; the requests the approver decides themself (the department lead, the unit head)
--          are approved with the sheet and applied at once, so a Team Lead or a Digital Marketing Head
--          never exists with their post still pending; a decline sends the sheet back to HR as a draft
--          with the note;
--        * HR is then told to add the private step, which public.save_joiner_private writes straight to
--          people_private (never to the sheet).
--      The manager rule of the checks is judged for the HR person who filled the sheet, not for whoever
--      runs the check (the approver would be "above" every manager).
--   C. Setup requests (L-2, L-3, L-4, L-6, QA L-2, L-7):
--        * every request, filed by Create or directly by HR, fits the person's role for its kind
--          (setup.request_kinds_for), a department-lead request names their own department, the
--          requester is never the person, and the approver is one setup.approver_ok accepts;
--        * the approver is never the Portal Admin, the requester or the person (project owners
--          included); public.is_setup_approver follows the same rule;
--        * setup.apply_request checks the role for every kind and the own department again, and ticks
--          "Set as department lead" or "Set as head of ..." when it applies them;
--        * a role or department change withdraws the pending requests that no longer fit (section I).
--   D. Delegation (QA D-1): each request and each submitted sheet goes to its approver and, as a copy
--      with on_behalf_of, to every active delegate whose cover is approvals (access.delegates_of, which
--      never names the Portal Admin). A delegate (public.delegated_to_me(approver, 'approvals')) may
--      decide; never the Portal Admin, the requester or the person the request is about.
--   E. Capacity and the daily-update flag default to the role profile's values (QA L-1).
--   I. setup.apply_role (P1-T20 r2's body): a correction (no role_changed, no handover) also needs
--      nothing to hand over (R2-S1: an existing employee whose joined_on is moved into the future still
--      gets both), and the change withdraws the requests that no longer fit (L-6).
--   J. joiner_setup_stale also covers a sheet waiting for its approver.

-- =====================================================================================================
-- A. The draft allowlist and the work email
-- =====================================================================================================
-- The panel's draft keys (web JoinerSetupPanel.schema.ts DRAFT_KEYS). Nothing else is kept.
create or replace function setup.draft_keys() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{display_name,employee_code,location,work_phone,unit_id,designation,employment_type,probation_ends_on,working_days,joining_override_reason,requests,daily_update_required,capacity_points_per_week}'::text[];
$$;

-- A plain value (string, number, boolean or null), else null.
create or replace function setup.plain(p jsonb) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(p) in ('string', 'number', 'boolean', 'null') then p end;
$$;

-- The draft with only what the panel writes (M-1): an allowlist, not a denylist. The name is kept from
-- round 1 (every caller already uses it).
create or replace function setup.strip_private(p jsonb) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select case when p is null then null
              when jsonb_typeof(p) <> 'object' then p   -- refused by the trigger (not a form)
              else coalesce((
    select jsonb_object_agg(e.key, case
             when e.key = 'requests' then
               coalesce((select jsonb_agg(r.clean order by r.n)
                         from (select (select coalesce(jsonb_object_agg(f.key, setup.plain(f.value)), '{}'::jsonb)
                                       from jsonb_each(x.value) f
                                       where f.key in ('kind', 'scope_id', 'role_on_brand', 'note')
                                         and setup.plain(f.value) is not null) as clean, x.n
                               from jsonb_array_elements(case when jsonb_typeof(e.value) = 'array' then e.value else '[]' end)
                                    with ordinality x(value, n)
                               where jsonb_typeof(x.value) = 'object') r), '[]'::jsonb)
             when e.key = 'working_days' then
               coalesce((select jsonb_agg(w.value order by w.n)
                         from jsonb_array_elements(case when jsonb_typeof(e.value) = 'array' then e.value else '[]' end)
                              with ordinality w(value, n)
                         where jsonb_typeof(w.value) in ('number', 'string')), '[]'::jsonb)
             else setup.plain(e.value) end)
    from jsonb_each(p) e
    where e.key = any (setup.draft_keys())
      and (e.key in ('requests', 'working_days') or setup.plain(e.value) is not null)), '{}'::jsonb) end;
$$;

-- Is the email's domain one Google sign-in allows (public.allowed_email_domains)?
create or replace function setup.domain_allowed(p_email text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(lower(btrim(p_email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(btrim(p_email)) <= 254
                  and exists (select 1 from public.allowed_email_domains d
                              where lower(d.domain) = split_part(lower(btrim(p_email)), '@', 2)), false);
$$;

-- =====================================================================================================
-- B and C helpers: who approves what
-- =====================================================================================================
-- The roles HR adds alone (P1-T04b guard_people, set_person_role).
create or replace function setup.direct_roles() returns public.app_role[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{employee,sales_exec,talent}'::public.app_role[];
$$;

-- Is p_viewer that person or above them in the manager chain (public.in_line_of, for any viewer)?
create or replace function setup.in_line(p_person uuid, p_viewer uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with recursive chain (manager_id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, c.depth + 1 from chain c join public.people p on p.id = c.manager_id where c.depth < 6
  )
  select p_viewer is not null and (p_viewer = p_person or exists (select 1 from chain where chain.manager_id = p_viewer));
$$;

-- Who files the request: the HR person of the sheet it came from, else whoever inserted it.
create or replace function setup.requester_of(p_request uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(js.created_by, r.created_by)
  from public.setup_requests r left join public.joiner_setups js on js.id = r.joiner_setup_id
  where r.id = p_request;
$$;

-- The approver docs/04 §7 gives a request (L-3: never the Portal Admin, never the requester):
--   department_lead, scope_grant  the Business Head (the Founder when there is none)
--   unit_head                     the Founder
--   brand_account_manager         the Head of Sales
--   brand_member                  the brand's Account Manager, else the Team Lead of the department
--   project_member                the project's owner, else the Team Lead of the project's department
-- Null when nobody with access holds it.
create or replace function setup.approver_of(p_kind public.setup_request_kind, p_scope uuid, p_department uuid,
                                             p_requester uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_kind
    when 'department_lead' then coalesce(setup.holder('business_head', p_requester), setup.holder('founder', p_requester))
    when 'scope_grant' then coalesce(setup.holder('business_head', p_requester), setup.holder('founder', p_requester))
    when 'unit_head' then setup.holder('founder', p_requester)
    when 'brand_account_manager' then setup.holder('sales_head', p_requester)
    when 'brand_member' then coalesce(
      (select b.account_manager_id from public.brands b join public.people a on a.id = b.account_manager_id
       where b.id = p_scope and a.role = 'account_manager' and a.id is distinct from p_requester
         and auth_hooks.person_has_access(a.id)),
      (select d.lead_person_id from public.departments d join public.people l on l.id = d.lead_person_id
       where d.id = p_department and l.role = 'team_lead' and l.id is distinct from p_requester
         and auth_hooks.person_has_access(l.id)))
    when 'project_member' then coalesce(
      (select pr.owner_id from public.projects pr join public.people o on o.id = pr.owner_id
       where pr.id = p_scope and o.role <> 'portal_admin' and o.id is distinct from p_requester
         and auth_hooks.person_has_access(o.id)),
      (select d.lead_person_id from public.projects pr join public.departments d on d.id = pr.department_id
       join public.people l on l.id = d.lead_person_id
       where pr.id = p_scope and l.role = 'team_lead' and l.id is distinct from p_requester
         and auth_hooks.person_has_access(l.id)))
  end;
$$;

-- Round 1's three-argument form, for the signed-in requester.
create or replace function setup.approver_for(p_kind public.setup_request_kind, p_scope uuid, p_department uuid)
  returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select setup.approver_of(p_kind, p_scope, p_department, public.current_person_id());
$$;

-- May p_approver decide this request? From the kind and the scope (not approver_id alone): has access,
-- is not the Portal Admin, not the person, not the requester, and holds what the kind needs.
create or replace function setup.approver_ok(p_approver uuid, p_kind public.setup_request_kind,
                                             p_scope uuid, p_person uuid, p_requester uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id) and a.role <> 'portal_admin'
       and a.id is distinct from p_person and a.id is distinct from p_requester
       and case p_kind
             when 'department_lead' then a.role = 'business_head'
                                         or (a.role = 'founder' and setup.holder('business_head', p_requester) is null)
             when 'scope_grant' then a.role = 'business_head'
                                     or (a.role = 'founder' and setup.holder('business_head', p_requester) is null)
             when 'unit_head' then a.role = 'founder'
             when 'brand_account_manager' then a.role = 'sales_head'
             when 'brand_member' then
               (a.role = 'account_manager'
                and exists (select 1 from public.brands b where b.id = p_scope and b.account_manager_id = a.id))
               or (a.role = 'team_lead'
                   and exists (select 1 from public.people j join public.departments d on d.id = j.department_id
                               where j.id = p_person and d.lead_person_id = a.id))
             when 'project_member' then
               exists (select 1 from public.projects pr
                       left join public.departments d on d.id = pr.department_id
                       where pr.id = p_scope
                         and (pr.owner_id = a.id or (a.role = 'team_lead' and d.lead_person_id = a.id)))
             else false
           end
    from public.people a where a.id = p_approver), false);
$$;

-- Round 1's four-argument form, for the signed-in requester.
create or replace function setup.approver_ok(p_approver uuid, p_kind public.setup_request_kind,
                                             p_scope uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select setup.approver_ok(p_approver, p_kind, p_scope, p_person, public.current_person_id());
$$;

-- P1-T04b's check for HR's own inserts (guard_setup_approver), with the round-2 rule (L-3): never the
-- Portal Admin, the person, or the requester. Still answers only HR, the Founder and the Business Head.
create or replace function public.is_setup_approver(p_approver uuid, p_kind public.setup_request_kind,
                                                    p_scope uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select setup.approver_ok(p_approver, p_kind, p_scope, p_person, public.current_person_id())
     and (select public.my_role()) in ('hr', 'founder', 'business_head');
$$;
comment on function public.is_setup_approver(uuid, public.setup_request_kind, uuid, uuid) is
  'P1-T04b (L-7), P1-T21 r2 (L-3): is this person the approver docs/04 §7 gives this kind of setup request (never the Portal Admin, the person or the requester)? Answers only HR, the Founder and the Business Head (who file or read every setup request).';

-- Does the sheet's approval belong to the Founder (a unit head post)?
create or replace function setup.sheet_needs_founder(js public.joiner_setups) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select js.role in ('digital_marketing_head', 'operations_head')
      or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(js.draft -> 'requests') = 'array'
                                                         then js.draft -> 'requests' else '[]' end) r
                 where r ->> 'kind' = 'unit_head');
$$;

-- Who approves a sheet HR does not create alone. Null: nobody with access (or the role is HR's own).
create or replace function setup.sheet_approver(js public.joiner_setups) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when js.role is null or js.role = any (setup.direct_roles()) or js.role in ('founder', 'business_head') then null
    when setup.sheet_needs_founder(js) then setup.holder('founder', js.created_by)
    else coalesce(setup.holder('business_head', js.created_by), setup.holder('founder', js.created_by)) end;
$$;

-- May p_approver approve this submitted sheet? The Founder for a unit head post; else the Business Head,
-- or the Founder when there is no Business Head. Access, never the Portal Admin, never the requester.
create or replace function setup.sheet_approver_ok(p_approver uuid, js public.joiner_setups) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id) and a.id is distinct from js.created_by
       and case when setup.sheet_needs_founder(js) then a.role = 'founder'
                else a.role = 'business_head'
                     or (a.role = 'founder' and setup.holder('business_head', js.created_by) is null) end
    from public.people a where a.id = p_approver), false);
$$;

-- =====================================================================================================
-- The live checks (round 1's, with the round-2 rules)
-- =====================================================================================================
create or replace function setup.email_checks(p_email text, p_setup uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_format boolean := v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(v_email) <= 254;
  v_allowed boolean := setup.domain_allowed(v_email);
  v_person boolean;
  v_draft boolean;
begin
  v_person := exists (select 1 from public.people p where lower(p.work_email::text) = v_email);
  v_draft := exists (select 1 from public.joiner_setups js
                     where lower(js.work_email::text) = v_email and js.status in ('draft', 'submitted')
                       and js.id is distinct from p_setup);
  return jsonb_build_array(
    setup.check_item('domain', v_allowed, true,
      case when not v_format then 'Enter the work email, for example name@company domain'
           when v_allowed then 'Domain allowed'
           else 'The domain @' || split_part(v_email, '@', 2) || ' is not allowed for Google sign-in' end),
    setup.check_item('email_new', v_format and not v_person and not v_draft, true,
      case when not v_format then 'Email not checked yet'
           when v_person then 'This email already belongs to someone in Kiganto OS'
           when v_draft then 'Another joiner sheet already uses this email'
           else 'Email is new' end));
end $$;

-- Every check of a sheet. Shape (round 1's, plus the approval):
--   {"items": [check, ...], "approvers": [{kind, scope_id, label, approver_id, approver_name, with_sheet}],
--    "blocking": n, "direct": bool, "sheet_approver_id": uuid, "sheet_approver_name": text}
-- direct: Create makes the person (a role HR adds alone); else Create sends the sheet to
-- sheet_approver. with_sheet: the request is approved together with the sheet (same approver).
-- Rules are judged for the HR person who filled the sheet (created_by), whoever runs the check.
create or replace function setup.joiner_checks(js public.joiner_setups) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d jsonb := coalesce(js.draft, '{}'::jsonb);
  v_hr uuid := coalesce(js.created_by, public.current_person_id());
  v_items jsonb;
  v_approvers jsonb := '[]'::jsonb;
  v_unit uuid := setup.uuid_of(d -> 'unit_id');
  v_today date := work.local_date(now());
  v_code text := nullif(btrim(coalesce(d ->> 'employee_code', '')), '');
  v_tools text[] := coalesce(js.tools, '{}');
  v_known text[];
  v_req jsonb;
  v_kind public.setup_request_kind;
  v_scope uuid;
  v_approver uuid;
  v_bad_req text;
  v_mgr public.people;
  v_direct boolean := js.role = any (setup.direct_roles());
  v_sheet uuid := setup.sheet_approver(js);
begin
  if v_unit is null and js.department_id is not null then
    select dp.unit_id into v_unit from public.departments dp where dp.id = js.department_id;
  end if;
  select * into v_mgr from public.people m where m.id = js.manager_id;
  select coalesce(array_agg(t ->> 'code'), '{}') into v_known
  from public.settings s, jsonb_array_elements(case when jsonb_typeof(s.value) = 'array' then s.value else '[]' end) t
  where s.key = 'joiner_tools';

  v_items := setup.email_checks(js.work_email::text, js.id);
  v_items := v_items || jsonb_build_array(
    -- TODO(Q-41): no Google directory check (the safe default); IT confirms the account by hand.
    setup.check_item('google_account', false, false, 'Google account not checked: IT is asked to confirm it'),
    setup.check_item('name', coalesce(btrim(js.full_name), '') <> '', true,
      case when coalesce(btrim(js.full_name), '') <> '' then 'Name set' else 'Add the full name' end),
    setup.check_item('role', js.role is not null and js.role not in ('founder', 'business_head'), true,
      case when js.role is null then 'Pick a role'
           when js.role in ('founder', 'business_head') then 'HR cannot add a Founder or a Business Head'
           else 'Role set' end),
    setup.check_item('approval', js.role is null or js.role in ('founder', 'business_head') or v_direct or v_sheet is not null, true,
      case when js.role is null or js.role in ('founder', 'business_head') then 'Approval follows the role'
           when v_direct then 'You create this role yourself'
           when v_sheet is null then 'Nobody can approve this role: no Business Head or Founder has access'
           else 'Create sends this sheet to ' || alerts.name_of(v_sheet) || ' to approve' end),
    setup.check_item('unit', exists (select 1 from public.business_units u where u.id = v_unit), true,
      case when exists (select 1 from public.business_units u where u.id = v_unit) then 'Unit set' else 'Pick a unit' end),
    setup.check_item('department', js.department_id is not null or js.role is null or js.role not in ('team_lead', 'employee'), true,
      case when js.department_id is not null then 'Department set'
           when js.role in ('team_lead', 'employee') then 'A department is needed for Team Leads and employees'
           else 'No department needed' end),
    setup.check_item('manager',
      v_mgr.id is not null and auth_hooks.person_has_access(v_mgr.id)
      and v_mgr.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead')
      and not setup.in_line(v_mgr.id, v_hr), true,
      case when js.manager_id is null then 'Pick a manager'
           when v_mgr.id is null or not auth_hooks.person_has_access(v_mgr.id) then 'The manager has no access'
           when v_mgr.role not in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead')
             then 'The manager must hold a managing post'
           when setup.in_line(v_mgr.id, v_hr) then 'You cannot be the manager, or pick someone who reports to you'
           else 'Manager set' end),
    setup.check_item('joining',
      js.joining_on is not null
      and (js.joining_on >= v_today or coalesce(btrim(d ->> 'joining_override_reason'), '') <> ''), true,
      case when js.joining_on is null then 'Pick the joining date'
           when js.joining_on < v_today and coalesce(btrim(d ->> 'joining_override_reason'), '') = ''
             then 'The joining date is in the past: give a reason to keep it'
           else 'Joining date set' end),
    setup.check_item('employee_code',
      v_code is null or not exists (select 1 from public.people p where p.employee_code = v_code), true,
      case when v_code is null then 'No employee code yet'
           when exists (select 1 from public.people p where p.employee_code = v_code) then 'Employee code ' || v_code || ' is already used'
           else 'Employee code is new' end),
    -- TODO(Q-41): employee code format KG-#### (the safe default); a warning only.
    setup.check_item('employee_code_format', v_code is null or v_code ~ '^KG-[0-9]{4}$', false,
      case when v_code is null or v_code ~ '^KG-[0-9]{4}$' then 'Employee code format fits'
           else 'Employee codes look like KG-0001' end),
    setup.check_item('tools', v_tools <@ v_known, true,
      case when v_tools <@ v_known then 'Tools are from the list' else 'A tool is not in the list in Settings' end),
    setup.check_item('buddy', js.buddy_id is null or auth_hooks.person_has_access(js.buddy_id), true,
      case when js.buddy_id is null or auth_hooks.person_has_access(js.buddy_id) then 'Buddy fine' else 'The buddy has no access' end),
    setup.check_item('intro_meeting', js.intro_meeting_at is null or js.intro_meeting_at > now(), false,
      case when js.intro_meeting_at is null then 'No intro meeting'
           when js.intro_meeting_at > now() then 'Intro meeting set'
           else 'The intro meeting time has passed' end));

  -- Step ④: every request fits the role, names its kind of record (a department lead: their own
  -- department, QA L-2), and has an approver.
  for v_req in select r from jsonb_array_elements(case when jsonb_typeof(d -> 'requests') = 'array'
                                                       then d -> 'requests' else '[]' end) r loop
    v_kind := null;
    begin
      v_kind := (v_req ->> 'kind')::public.setup_request_kind;
    exception when others then
      v_kind := null;
    end;
    v_scope := setup.uuid_of(v_req -> 'scope_id');
    if v_kind is null or v_scope is null or not setup.scope_fits(v_kind, v_scope) then
      v_bad_req := coalesce(v_bad_req, 'A work setup request is not complete');
      continue;
    end if;
    if js.role is null or not (v_kind = any (setup.request_kinds_for(js.role))) then
      v_bad_req := coalesce(v_bad_req, 'A work setup request does not fit the role');
      continue;
    end if;
    if v_kind = 'department_lead' and v_scope is distinct from js.department_id then
      v_bad_req := coalesce(v_bad_req, 'A department-lead request is for their own department');
      continue;
    end if;
    v_approver := setup.approver_of(v_kind, v_scope, js.department_id, v_hr);
    if v_approver is null then
      v_bad_req := coalesce(v_bad_req, 'Nobody can approve: ' || setup.request_label(v_kind, v_scope));
    end if;
    v_approvers := v_approvers || jsonb_build_array(jsonb_build_object(
      'kind', v_kind, 'scope_id', v_scope,
      'label', setup.request_label(v_kind, v_scope,
                 case when v_req ->> 'role_on_brand' in ('account_manager', 'team_lead', 'executor', 'reviewer', 'observer')
                      then (v_req ->> 'role_on_brand')::public.member_role end),
      'approver_id', v_approver,
      'approver_name', case when v_approver is not null then alerts.name_of(v_approver) end,
      'with_sheet', v_approver is not null and v_approver = v_sheet));
  end loop;
  v_items := v_items || jsonb_build_array(
    setup.check_item('requests', v_bad_req is null, true, coalesce(v_bad_req, 'Approvers worked out')));

  return jsonb_build_object(
    'items', v_items,
    'approvers', v_approvers,
    'blocking', (select count(*) from jsonb_array_elements(v_items) i
                 where (i ->> 'blocking')::boolean and not (i ->> 'ok')::boolean),
    'direct', coalesce(v_direct, false),
    'sheet_approver_id', v_sheet,
    'sheet_approver_name', case when v_sheet is not null then alerts.name_of(v_sheet) end);
end $$;

-- =====================================================================================================
-- joiner_setups triggers (round 1's, with submitted)
-- =====================================================================================================
create or replace function private.guard_joiner_setups() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' or new.person_id is not null or new.created_person_at is not null
       or new.approver_id is not null or new.submitted_at is not null or new.decided_at is not null
       or new.decision_note is not null then
      raise exception using errcode = '42501',
        message = 'joiner_setups: a joiner sheet starts as a draft; Create makes the person or sends it for approval (docs/09 §8)';
    end if;
    return new;
  end if;
  if (new.person_id, new.created_person_at, new.approver_id, new.submitted_at, new.decided_at, new.decision_note)
     is distinct from
     (old.person_id, old.created_person_at, old.approver_id, old.submitted_at, old.decided_at, old.decision_note) then
    raise exception using errcode = '42501',
      message = 'joiner_setups: the person, the approver and the decision are set by Create and the approval (spec @sys)';
  end if;
  if old.status <> 'draft' then
    -- A sheet waiting for approval can be cancelled (with a reason); nothing else changes while it waits.
    if old.status = 'submitted' and new.status = 'cancelled' then
      if (new.work_email, new.full_name, new.role, new.department_id, new.manager_id, new.joining_on,
          new.draft, new.tools, new.policies, new.intro_meeting_at, new.buddy_id, new.welcome_note)
         is distinct from
         (old.work_email, old.full_name, old.role, old.department_id, old.manager_id, old.joining_on,
          old.draft, old.tools, old.policies, old.intro_meeting_at, old.buddy_id, old.welcome_note) then
        raise exception using errcode = '42501',
          message = 'joiner_setups: a sheet waiting for approval is not edited; cancel it, or wait for the decision';
      end if;
      if length(btrim(coalesce(new.cancelled_reason, ''))) not between 1 and 300 then
        raise exception using errcode = '22023', message = 'Say why the joiner sheet is cancelled (up to 300 characters)';
      end if;
      return new;
    end if;
    if (new.work_email, new.full_name, new.role, new.department_id, new.manager_id, new.joining_on, new.status,
        new.draft, new.tools, new.policies, new.intro_meeting_at, new.buddy_id, new.welcome_note, new.cancelled_reason)
       is distinct from
       (old.work_email, old.full_name, old.role, old.department_id, old.manager_id, old.joining_on, old.status,
        old.draft, old.tools, old.policies, old.intro_meeting_at, old.buddy_id, old.welcome_note, old.cancelled_reason) then
      raise exception using errcode = '42501',
        message = case when old.status = 'submitted'
                       then 'joiner_setups: a sheet waiting for approval is not edited; cancel it, or wait for the decision'
                       else 'joiner_setups: a created or cancelled joiner sheet is not edited; change the person instead' end;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status <> 'cancelled' then
      raise exception using errcode = '42501',
        message = 'joiner_setups: Create makes the person or sends the sheet for approval; a draft can only be cancelled here';
    end if;
    if length(btrim(coalesce(new.cancelled_reason, ''))) not between 1 and 300 then
      raise exception using errcode = '22023', message = 'Say why the joiner sheet is cancelled (up to 300 characters)';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_joiner_setups() is
  'P1-T21: joiner_setups for API callers: filed as a draft, cancelled with a reason (also while waiting for approval), created or submitted only by create_joiner and decide_joiner_setup; the person, approver and decision columns are theirs.';

create or replace function setup.before_joiner_setup_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.draft := setup.strip_private(new.draft);
  if new.draft is not null and (jsonb_typeof(new.draft) <> 'object' or pg_column_size(new.draft) > 65536) then
    raise exception using errcode = '22023', message = 'The joiner sheet draft is too large or not a form';
  end if;
  -- Security L-1: a work email is stored only once its domain is allowed (so a personal address typed
  -- there is never saved, audited or shown to the Founder and the Business Head).
  if new.status = 'draft' and (tg_op = 'INSERT' or new.work_email is distinct from old.work_email)
     and not setup.domain_allowed(new.work_email::text) then
    raise exception using errcode = '22023',
      message = 'Use the work email on an allowed domain: the sheet is saved once the domain check is green';
  end if;
  if new.status = 'draft' then
    new.checks := setup.joiner_checks(new);
  elsif tg_op = 'UPDATE' then
    new.checks := old.checks;
  end if;
  -- A sheet cancelled while it waited: the approver's notifications about it are done.
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.status = 'cancelled' then
    update public.notifications set done_at = coalesce(done_at, now()), read_at = coalesce(read_at, now())
     where record_type = 'joiner_setup' and record_id = new.id and done_at is null;
  end if;
  return new;
end $$;
comment on function setup.before_joiner_setup_write() is
  'P1-T21 (security M1, M-1, L-1): joiner_setups.draft keeps only the panel''s keys (never the private step); the work email is stored once its domain is allowed; checks are worked out by the database.';

-- =====================================================================================================
-- D. Telling an approver and their approvals delegates
-- =====================================================================================================
-- One notification to the approver, and a copy (on_behalf_of the approver) to each active delegate
-- whose cover is the kind's (access.cover_of: setup_request is approvals; access.delegates_of never names
-- the Portal Admin). Nobody in p_not, nor the caller, is told. Returns how many were told.
create or replace function setup.tell_decider(p_approver uuid, p_kind text, p_title text, p_body text,
                                              p_link_query text, p_record_type text, p_record_id uuid,
                                              p_not uuid[] default '{}')
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_priority public.notif_priority;
  v_not uuid[] := coalesce(p_not, '{}') || me;
  n int := 0;
  d uuid;
begin
  if p_approver is null then
    return 0;
  end if;
  select k.priority into v_priority from threads.notification_kinds() k where k.kind = p_kind;
  if v_priority is null then
    raise exception 'setup.tell_decider: unknown notification kind %', p_kind;
  end if;
  if not (p_approver = any (v_not)) and auth_hooks.person_has_access(p_approver) then
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                      record_type, record_id, actor_id, priority)
    values (p_approver, p_kind, 'access', left(p_title, 200), left(p_body, 280), '/people', p_link_query,
            p_record_type, p_record_id, me, v_priority);
    n := n + 1;
  end if;
  foreach d in array access.delegates_of(p_approver, access.cover_of(p_kind)) loop
    continue when d = any (v_not) or d = p_approver;
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                      record_type, record_id, actor_id, priority, on_behalf_of)
    values (d, p_kind, 'access', left(p_title, 200),
            left('For ' || alerts.name_of(p_approver) || ', whom you cover. ' || coalesce(p_body, ''), 280),
            '/people', p_link_query, p_record_type, p_record_id, me, v_priority, p_approver);
    n := n + 1;
  end loop;
  return n;
end $$;

-- The notifications about a record are done (for every recipient: the approver and their delegates).
create or replace function setup.close_notifications(p_record_type text, p_record_id uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  update public.notifications set done_at = coalesce(done_at, now()), read_at = coalesce(read_at, now())
   where record_type = p_record_type and record_id = p_record_id and done_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

drop function if exists setup.tell_request(uuid);

-- =====================================================================================================
-- C. Setup requests: who may file what, and the approver is told
-- =====================================================================================================
-- An API insert (HR's direct request): the request fits the person's role, a department lead is for
-- their own department, the requester is not the person, and the approver is one approver_ok accepts
-- (security L-2, L-3, QA L-2). Like the other guards it skips the owner's writes: Create's inserts are
-- checked by setup.joiner_checks first, and setup.apply_request checks the role fit again for every
-- writer before any request takes effect.
-- The checks are a definer function (they read setup.*, which only the owner may call); the trigger is an
-- invoker one, so it knows who writes. The check runs for HR only: anyone else's insert is refused by
-- setup_requests' insert policy right after (RLS checks come after BEFORE triggers), and they learn nothing
-- here about a person's role or department.
create or replace function private.check_setup_request(p_person uuid, p_kind public.setup_request_kind, p_scope uuid,
                                                       p_approver uuid, p_setup uuid, p_created_by uuid) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_requester uuid;
begin
  if public.my_role() is distinct from 'hr' then
    return;
  end if;
  select * into p from public.people x where x.id = p_person;
  v_requester := coalesce((select js.created_by from public.joiner_setups js where js.id = p_setup),
                          p_created_by, public.current_person_id());
  if p.id is null or p.employment_status = 'exited' then
    raise exception using errcode = '22023', message = 'A setup request is for someone who is here';
  end if;
  if p.id = v_requester or p.id = public.current_person_id() then
    raise exception using errcode = '42501', message = 'Nobody files a setup request for themself';
  end if;
  if not (p_kind = any (setup.request_kinds_for(p.role))) then
    raise exception using errcode = '22023',
      message = 'This request does not fit ' || coalesce(p.display_name, p.full_name) || '''s role (' || setup.role_label(p.role) || ')';
  end if;
  if not setup.scope_fits(p_kind, p_scope)
     or (p_kind = 'department_lead' and p_scope is distinct from p.department_id) then
    raise exception using errcode = '22023', message = 'A department-lead request is for their own department; check what the request names';
  end if;
  if not setup.approver_ok(p_approver, p_kind, p_scope, p_person, v_requester) then
    raise exception using errcode = '42501',
      message = 'setup_requests.approver_id: names the person docs/04 §7 gives this kind of request';
  end if;
end $$;
comment on function private.check_setup_request(uuid, public.setup_request_kind, uuid, uuid, uuid, uuid) is
  'P1-T21 r2 (security L-2, L-3, QA L-2): the rules of a setup request HR files directly. Raises or returns; nothing for anyone but HR.';

create or replace function private.guard_setup_request_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  perform private.check_setup_request(new.person_id, new.kind, new.scope_id, new.approver_id, new.joiner_setup_id,
                                      new.created_by);
  return new;
end $$;

-- A new pending request: its approver and their approvals delegates are told (QA D-1).
create or replace function setup.after_setup_request_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_join date;
begin
  if new.status = 'pending' then
    select p.joined_on into v_join from public.people p where p.id = new.person_id;
    perform setup.tell_decider(new.approver_id, 'setup_request',
      'Approve for ' || alerts.name_of(new.person_id) || ': ' || setup.request_label(new.kind, new.scope_id, new.role_on_brand),
      'New joiner' || coalesce(', joining ' || to_char(v_join, 'Dy DD Mon'), '') || '. HR asked for this in the New joiner panel.',
      'setup_request=' || new.id::text, 'setup_request', new.id,
      array[new.person_id, setup.requester_of(new.id)]);
  end if;
  return null;
end $$;

revoke all on function setup.after_setup_request_insert() from public, anon, authenticated, service_role;
revoke all on function private.check_setup_request(uuid, public.setup_request_kind, uuid, uuid, uuid, uuid)
  from public, anon;
grant execute on function private.check_setup_request(uuid, public.setup_request_kind, uuid, uuid, uuid, uuid)
  to authenticated;
revoke all on function private.guard_setup_request_rules() from public, anon;
create trigger setup_requests_30_rules before insert on public.setup_requests
  for each row execute function private.guard_setup_request_rules();
create trigger setup_requests_40_tell after insert on public.setup_requests
  for each row execute function setup.after_setup_request_insert();

-- A checklist item done (L-7).
create or replace function setup.tick_item(p_person uuid, p_like text) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  update public.employee_onboarding_items set done_at = now()
   where person_id = p_person and item like p_like and done_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Applies exactly the change one approved request asks for (docs/04 §7), after checking again that it
-- fits the person's role (every kind, L-2/L-6) and, for a lead, their own department. Owner only.
create or replace function setup.apply_request(p_request uuid) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.setup_requests;
  p public.people;
begin
  select * into r from public.setup_requests x where x.id = p_request;
  if not found then
    return 'missing';
  end if;
  select * into p from public.people x where x.id = r.person_id;
  if p.id is null or p.employment_status = 'exited' then
    raise exception using errcode = '22023', message = 'This person has left; the request cannot be applied';
  end if;
  if not (r.kind = any (setup.request_kinds_for(p.role))) then
    raise exception using errcode = '22023',
      message = 'This request no longer fits ' || coalesce(p.display_name, p.full_name) || '''s role (' || setup.role_label(p.role) || ')';
  end if;
  case r.kind
    when 'department_lead' then
      if r.scope_id is distinct from p.department_id then
        raise exception using errcode = '22023', message = 'A Team Lead leads their own department';
      end if;
      update public.departments set lead_person_id = p.id where id = r.scope_id;
      perform setup.tick_item(p.id, 'Set as department lead');
    when 'unit_head' then
      update public.business_units set head_person_id = p.id where id = r.scope_id;
      perform setup.tick_item(p.id, 'Set as head of %');
    when 'scope_grant' then
      insert into public.access_grants (person_id, scope_type, scope_id, reason, granted_by)
      values (p.id, case when exists (select 1 from public.departments dp where dp.id = r.scope_id)
                         then 'department' else 'unit' end::public.scope_type,
              r.scope_id, 'Setup request from the New joiner panel', r.approver_id);
    when 'brand_account_manager' then
      update public.brands set account_manager_id = p.id where id = r.scope_id;
    when 'brand_member' then
      insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
      select r.scope_id, p.id, coalesce(r.role_on_brand, 'executor'), p.department_id,
             greatest(coalesce(p.joined_on, work.local_date(now())), work.local_date(now()))
      where not exists (select 1 from public.brand_members m
                        where m.brand_id = r.scope_id and m.person_id = p.id
                          and (m.to_date is null or m.to_date >= work.local_date(now())));
    when 'project_member' then
      insert into public.project_members (project_id, person_id, role)
      select r.scope_id, p.id, 'member'
      where not exists (select 1 from public.project_members m where m.project_id = r.scope_id and m.person_id = p.id);
  end case;
  return r.kind::text;
end $$;
comment on function setup.apply_request(uuid) is
  'P1-T21 (docs/04 §7): applies exactly the change one approved setup request asks for, after checking it fits the person''s role (and their own department for a lead). Owner only; decide_setup_request and the sheet approval call it.';

-- The approver, or their approvals delegate, decides in the centred window. Never the Portal Admin, the
-- requester or the person it is about. A decline needs a note. Returns the new status.
create or replace function public.decide_setup_request(p_request_id uuid, p_approve boolean, p_note text default null)
  returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.setup_requests;
  v_found boolean;
  v_requester uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from public.setup_requests x where x.id = p_request_id for update;
  v_found := found;
  v_requester := setup.requester_of(p_request_id);
  if me is null or not v_found or public.my_role() = 'portal_admin'
     or me = r.person_id or me is not distinct from v_requester
     or not (r.approver_id = me or public.delegated_to_me(r.approver_id, 'approvals'))
     or not setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester) then
    raise exception using errcode = '42501', message = 'You cannot decide this request';
  end if;
  if r.status <> 'pending' then
    raise exception using errcode = '22023', message = 'This request was already decided';
  end if;
  if p_approve is null then
    raise exception using errcode = '22023', message = 'Approve or decline the request';
  end if;
  if not p_approve and v_note is null then
    raise exception using errcode = '22023', message = 'Add a note to decline';
  end if;
  if length(v_note) > 500 then
    raise exception using errcode = '22023', message = 'Keep the note under 500 characters';
  end if;
  if p_approve then
    perform setup.apply_request(r.id);
  end if;
  update public.setup_requests
     set status = case when p_approve then 'approved' else 'declined' end::public.access_status,
         decision_note = case when me <> r.approver_id
                              then left(coalesce(v_note || ' ', '') || '(Decided by ' || alerts.name_of(me)
                                        || ' for ' || alerts.name_of(r.approver_id) || ')', 500)
                              else v_note end,
         decided_at = now()
   where id = r.id;
  perform setup.close_notifications('setup_request', r.id);
  return case when p_approve then 'approved' else 'declined' end;
end $$;
comment on function public.decide_setup_request(uuid, boolean, text) is
  'P1-T21: the approver or their approvals delegate (never the Portal Admin, the requester or the person) approves (applied at once) or declines (note required) a setup request. Who may decide is worked out from the kind and scope.';

-- The centred window's view of one request, for whoever may read it (setup_requests_select) or decide
-- it as a delegate. Names of brands and projects only for a reader who can see them.
create or replace function public.setup_request_card(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.setup_requests;
  p public.people;
  v_requester uuid;
  v_delegate boolean;
  v_scope text;
  v_current text;
begin
  select * into r from public.setup_requests x where x.id = p_request_id;
  if me is null or not found then
    return null;
  end if;
  -- A cover widens what the caller may open, so never for the Portal Admin (P1-T07 r3: delegated_to_me
  -- itself is the raw predicate).
  v_delegate := r.approver_id <> me and public.my_role() <> 'portal_admin'
                and public.delegated_to_me(r.approver_id, 'approvals');
  if not (public.can_see_setup_request_row(r.person_id, r.approver_id) or v_delegate) then
    return null;
  end if;
  select * into p from public.people x where x.id = r.person_id;
  v_requester := setup.requester_of(r.id);
  v_scope := case
    when r.kind in ('department_lead', 'scope_grant') and exists (select 1 from public.departments d where d.id = r.scope_id)
      then (select d.name from public.departments d where d.id = r.scope_id)
    when r.kind in ('unit_head', 'scope_grant')
      then (select u.name from public.business_units u where u.id = r.scope_id)
    when r.kind in ('brand_account_manager', 'brand_member') and public.can_see_brand(r.scope_id)
      then (select b.name from public.brands b where b.id = r.scope_id)
    when r.kind = 'project_member' and public.can_see_project(r.scope_id)
      then (select pr.name from public.projects pr where pr.id = r.scope_id)
    when r.kind in ('brand_account_manager', 'brand_member') then 'a brand you cannot open'
    when r.kind = 'project_member' then 'a project you cannot open'
    end;
  v_current := case r.kind
    when 'department_lead' then
      (select case when d.lead_person_id is not null then alerts.name_of(d.lead_person_id) || ' is the ' || d.name || ' lead today'
                   else d.name || ' has no lead today' end
       from public.departments d where d.id = r.scope_id)
    when 'unit_head' then
      (select case when u.head_person_id is not null then alerts.name_of(u.head_person_id) || ' heads ' || u.name || ' today'
                   else u.name || ' has no head today' end
       from public.business_units u where u.id = r.scope_id)
    when 'brand_account_manager' then
      case when r.handover_from_id is not null then 'Handed over from ' || alerts.name_of(r.handover_from_id) end
    end;
  return jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'joiner_name', alerts.name_of(r.person_id), 'joining_on', p.joined_on, 'role', p.role,
    'scope_name', coalesce(v_scope, 'a record you cannot open'), 'current', v_current, 'note', r.note,
    'approver_name', alerts.name_of(r.approver_id),
    'on_behalf_of_name', case when v_delegate then alerts.name_of(r.approver_id) end,
    'status', r.status, 'decided_at', r.decided_at, 'decision_note', r.decision_note,
    'can_decide', r.status = 'pending' and public.my_role() <> 'portal_admin'
                  and me <> r.person_id and me is distinct from v_requester
                  and (r.approver_id = me or v_delegate)
                  and setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester));
end $$;
comment on function public.setup_request_card(uuid) is
  'P1-T21 r2: one setup request as the centred window shows it (SetupRequestCard), for its readers and the approver''s approvals delegate; can_decide as decide_setup_request decides it.';

-- A role or department change withdraws the pending requests that no longer fit (L-6). Owner only;
-- setup.apply_role calls it.
create or replace function setup.withdraw_unfit_requests(p_person uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int := 0;
  v_id uuid;
begin
  for v_id in
    update public.setup_requests r
       set status = 'withdrawn', decided_at = now(),
           decision_note = 'Withdrawn: their role or department changed, so this no longer fits'
      from public.people p
     where p.id = r.person_id and r.person_id = p_person and r.status = 'pending'
       and (not (r.kind = any (setup.request_kinds_for(p.role)))
            or (r.kind = 'department_lead' and r.scope_id is distinct from p.department_id))
    returning r.id
  loop
    perform setup.close_notifications('setup_request', v_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- =====================================================================================================
-- B. Create, the approval, and the private step afterwards
-- =====================================================================================================
-- Makes the person from a sheet (docs/09 §8 "What Create does"), in the caller's transaction. p_private:
-- the checked private step (setup.private_row), '{}' when it comes later. p_approver: the sheet's
-- approver when the sheet was approved; the requests that approver decides are approved with it.
-- Owner only.
create or replace function setup.make_person(p_setup uuid, p_private jsonb, p_approver uuid) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  d jsonb;
  v_priv jsonb := coalesce(p_private, '{}'::jsonb);
  v_person uuid := gen_random_uuid();
  v_unit uuid;
  v_days int[];
  v_type public.employment_type;
  v_profile public.role_profiles;
  v_req jsonb;
  v_kind public.setup_request_kind;
  v_scope uuid;
  v_approver uuid;
  v_now boolean;
  v_request uuid;
  v_tool jsonb;
  v_owner uuid;
  v_meeting uuid;
  v_policy text;
  v_policies int := 0;
begin
  select * into js from public.joiner_setups x where x.id = p_setup;
  d := coalesce(setup.strip_private(js.draft), '{}'::jsonb);
  select * into v_profile from public.role_profiles rp where rp.role = js.role;
  v_unit := coalesce(setup.uuid_of(d -> 'unit_id'), (select dp.unit_id from public.departments dp where dp.id = js.department_id));
  if jsonb_typeof(d -> 'working_days') = 'array' then
    select array_agg(distinct x::int order by x::int) into v_days
    from jsonb_array_elements_text(d -> 'working_days') x where x ~ '^[1-7]$';
  end if;
  begin
    v_type := nullif(d ->> 'employment_type', '')::public.employment_type;
  exception when others then
    v_type := null;
  end;

  -- 1. The person (status onboarding): setup.apply_role runs from the people trigger. Capacity and the
  --    daily-update flag: the sheet's, else the role profile's (QA L-1).
  insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                             designation, employee_code, probation_ends_on, employment_status, employment_type,
                             joined_on, work_phone, location, daily_update_required, capacity_points_per_week,
                             working_days)
  values (v_person, lower(btrim(js.work_email::text)), btrim(js.full_name),
          coalesce(nullif(left(btrim(d ->> 'display_name'), 80), ''), btrim(js.full_name)),
          js.role, v_unit, js.department_id, js.manager_id,
          nullif(left(btrim(d ->> 'designation'), 120), ''), nullif(btrim(d ->> 'employee_code'), ''),
          case when (d ->> 'probation_ends_on') ~ '^\d{4}-\d{2}-\d{2}$' then (d ->> 'probation_ends_on')::date end,
          'onboarding', coalesce(v_type, 'full_time'), js.joining_on,
          nullif(left(btrim(d ->> 'work_phone'), 30), ''), nullif(left(btrim(d ->> 'location'), 120), ''),
          case when jsonb_typeof(d -> 'daily_update_required') = 'boolean' then (d ->> 'daily_update_required')::boolean
               else coalesce(v_profile.daily_update_required, true) end,
          case when jsonb_typeof(d -> 'capacity_points_per_week') = 'number'
                    and (d ->> 'capacity_points_per_week')::numeric between 0 and 200
               then (d ->> 'capacity_points_per_week')::numeric::int
               else coalesce(v_profile.capacity_points_per_week, 20) end,
          coalesce(v_days, work.default_working_days()));

  -- 2. people_private: the private step when it came with Create, else an empty row HR fills later.
  insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact,
                                     documents_complete, documents_due_on)
  values (v_person, nullif(btrim(v_priv ->> 'personal_email'), ''), nullif(btrim(v_priv ->> 'personal_phone'), ''),
          nullif(v_priv ->> 'date_of_birth', '')::date, nullif(btrim(v_priv ->> 'emergency_contact'), ''),
          false, js.joining_on + 2);

  -- 3. The setup requests. Each goes to its approver (the after-insert trigger tells them and their
  --    delegates); the ones the sheet's approver decides are approved with the sheet and applied now.
  for v_req in select r from jsonb_array_elements(case when jsonb_typeof(d -> 'requests') = 'array'
                                                       then d -> 'requests' else '[]' end) r loop
    v_kind := (v_req ->> 'kind')::public.setup_request_kind;
    v_scope := setup.uuid_of(v_req -> 'scope_id');
    v_approver := setup.approver_of(v_kind, v_scope, js.department_id, js.created_by);
    if v_approver is null then
      raise exception using errcode = '22023', message = 'Nobody can approve: ' || setup.request_label(v_kind, v_scope);
    end if;
    v_now := p_approver is not null and v_approver = p_approver;
    v_request := null;
    insert into public.setup_requests (joiner_setup_id, person_id, kind, scope_id, role_on_brand, handover_from_id,
                                       note, approver_id, status, decision_note, decided_at)
    values (js.id, v_person, v_kind, v_scope,
            case when v_kind = 'brand_member' then
              coalesce(case when v_req ->> 'role_on_brand' in ('team_lead', 'executor', 'reviewer', 'observer')
                            then (v_req ->> 'role_on_brand')::public.member_role end, 'executor') end,
            case when v_kind = 'brand_account_manager' then
              (select b.account_manager_id from public.brands b where b.id = v_scope) end,
            nullif(left(btrim(v_req ->> 'note'), 500), ''), v_approver,
            case when v_now then 'approved' else 'pending' end::public.access_status,
            case when v_now then 'Approved with the joiner sheet' end,
            case when v_now then now() end)
    on conflict do nothing
    returning id into v_request;
    if v_now and v_request is not null then
      perform setup.apply_request(v_request);
    end if;
  end loop;
  -- H-1: a lead or a unit head post is never left pending on a new person (the post is decided with the
  -- sheet, by the same approver).
  if exists (select 1 from public.setup_requests x
             where x.person_id = v_person and x.status = 'pending' and x.kind in ('department_lead', 'unit_head')) then
    raise exception using errcode = '22023',
      message = 'A department lead or unit head post is approved with the sheet; send the sheet for approval';
  end if;

  -- 4. One checklist item per tool, owned as the tool says; and the Google account item.
  for v_tool in select t from public.settings s,
                  jsonb_array_elements(case when jsonb_typeof(s.value) = 'array' then s.value else '[]' end) t
                where s.key = 'joiner_tools' and t ->> 'code' = any (coalesce(js.tools, '{}')) loop
    v_owner := setup.owner_for(v_tool ->> 'owner', v_person);
    insert into public.employee_onboarding_items (person_id, item, category, owner_id, due_on)
    select v_person, left('Access: ' || coalesce(nullif(btrim(v_tool ->> 'label'), ''), v_tool ->> 'code'), 200),
           case when v_tool ->> 'owner' = 'portal_admin' then 'it' else 'manager' end,
           v_owner, setup.working_days_before(coalesce(js.joining_on, work.local_date(now())), 1)
    where not exists (select 1 from public.employee_onboarding_items e
                      where e.person_id = v_person
                        and e.item = left('Access: ' || coalesce(nullif(btrim(v_tool ->> 'label'), ''), v_tool ->> 'code'), 200));
  end loop;
  -- TODO(Q-41): no Google directory check yet, so the warning becomes an IT item, unless the role
  -- profile's checklist or a tool already has one about the Google Workspace account.
  if not exists (select 1 from public.employee_onboarding_items e
                 where e.person_id = v_person and e.item ilike '%google workspace%') then
    insert into public.employee_onboarding_items (person_id, item, category, owner_id, due_on)
    values (v_person, 'Confirm the Google Workspace account exists (IT asked)', 'it',
            setup.holder('portal_admin', v_person),
            setup.working_days_before(coalesce(js.joining_on, work.local_date(now())), 2));
  end if;

  -- 5. Policies to acknowledge; "Policies assigned" is then done (L-7).
  foreach v_policy in array coalesce(js.policies, '{}') loop
    if btrim(v_policy) <> '' then
      insert into public.policy_acknowledgements (person_id, policy, assigned_on)
      select v_person, left(btrim(v_policy), 200), coalesce(js.joining_on, work.local_date(now()))
      where not exists (select 1 from public.policy_acknowledgements a
                        where a.person_id = v_person and a.policy = left(btrim(v_policy), 200));
      v_policies := v_policies + 1;
    end if;
  end loop;
  if v_policies > 0 then
    perform setup.tick_item(v_person, 'Policies assigned');
  end if;

  -- 6. The intro meeting on day one: the joiner, the manager and the buddy.
  if js.intro_meeting_at is not null then
    insert into public.meetings (kind, title, starts_at, ends_at, organizer_id, agenda, status)
    values ('internal', left('Intro: ' || coalesce(nullif(btrim(d ->> 'display_name'), ''), btrim(js.full_name)), 200),
            js.intro_meeting_at, js.intro_meeting_at + interval '30 minutes', coalesce(js.manager_id, js.created_by, me),
            'Welcome and first week plan', 'scheduled')
    returning id into v_meeting;
    insert into public.meeting_participants (meeting_id, person_id, required)
    select v_meeting, x.id, true
    from (select distinct unnest(array[v_person, js.manager_id, js.buddy_id]) as id) x
    where x.id is not null
    on conflict do nothing;
  end if;

  -- 7. The sheet is created.
  update public.joiner_setups
     set status = 'created', person_id = v_person, created_person_at = now(), draft = d,
         decided_at = case when p_approver is not null then now() else decided_at end
   where id = js.id;
  return v_person;
end $$;

-- Create (HR). A role HR adds alone: the person now, with the private step, returning their id. Any
-- other role: the sheet goes to its approver, returning null (the private step comes after approval).
create or replace function public.create_joiner(p_setup_id uuid, p_private jsonb default '{}'::jsonb) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  v_checks jsonb;
  v_first text;
  v_priv jsonb;
  v_approver uuid;
begin
  if me is null or public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds new joiners';
  end if;
  select * into js from public.joiner_setups x where x.id = p_setup_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'This joiner sheet does not exist';
  end if;
  if js.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This joiner sheet was already created, sent for approval or cancelled';
  end if;
  v_checks := setup.joiner_checks(js);
  if (v_checks ->> 'blocking')::int > 0 then
    select i ->> 'text' into v_first from jsonb_array_elements(v_checks -> 'items') i
    where (i ->> 'blocking')::boolean and not (i ->> 'ok')::boolean limit 1;
    raise exception using errcode = '22023', message = 'Fix the checks before Create: ' || coalesce(v_first, 'a check is not green');
  end if;
  v_priv := setup.private_row(p_private);

  if js.role = any (setup.direct_roles()) then
    return setup.make_person(js.id, v_priv, null);
  end if;

  -- Approval first (H-1): nothing is created; the private step is added after approval.
  if exists (select 1 from jsonb_each_text(v_priv) e where btrim(coalesce(e.value, '')) <> '') then
    raise exception using errcode = '22023',
      message = 'This role is approved first: add the private details after approval (they are never kept in the sheet)';
  end if;
  v_approver := setup.sheet_approver(js);
  if v_approver is null then
    raise exception using errcode = '22023', message = 'Nobody can approve this role: no Business Head or Founder has access';
  end if;
  update public.joiner_setups
     set status = 'submitted', approver_id = v_approver, submitted_at = now(), decided_at = null, decision_note = null
   where id = js.id;
  perform setup.tell_decider(v_approver, 'setup_request',
    'Approve a new joiner: ' || btrim(js.full_name) || ', ' || setup.role_label(js.role),
    coalesce('Joins ' || to_char(js.joining_on, 'Dy DD Mon') || '. ', '') || alerts.name_of(me)
      || ' sent the joiner sheet. Approving it creates them.',
    'joiner_approval=' || js.id::text, 'joiner_setup', js.id, array[me]);
  return null;
end $$;
comment on function public.create_joiner(uuid, jsonb) is
  'P1-T21 (docs/09 §8 What Create does; r2 approval first): HR only. Employee, sales executive, talent: the person, people_private from the private step, setup requests, tool and policy items, the intro meeting, in one transaction (returns the person). Any other role: the sheet goes to the Business Head or the Founder (returns null).';

-- The approver (or their approvals delegate; never the Portal Admin or the HR person who sent it)
-- approves (the person is created; returns 'created') or declines with a note (the sheet goes back to HR
-- as a draft; returns 'declined').
create or replace function public.decide_joiner_setup(p_setup_id uuid, p_approve boolean, p_note text default null)
  returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_checks jsonb;
  v_first text;
  v_by text;
begin
  select * into js from public.joiner_setups x where x.id = p_setup_id for update;
  if me is null or not found or public.my_role() = 'portal_admin' or me is not distinct from js.created_by
     or not (me = js.approver_id or public.delegated_to_me(js.approver_id, 'approvals')) then
    raise exception using errcode = '42501', message = 'You cannot decide this joiner sheet';
  end if;
  if js.status <> 'submitted' then
    raise exception using errcode = '22023', message = 'This joiner sheet is not waiting for approval';
  end if;
  if not setup.sheet_approver_ok(js.approver_id, js) then
    raise exception using errcode = '42501', message = 'You cannot decide this joiner sheet';
  end if;
  if p_approve is null then
    raise exception using errcode = '22023', message = 'Approve or decline the joiner sheet';
  end if;
  if not p_approve and v_note is null then
    raise exception using errcode = '22023', message = 'Add a note to decline';
  end if;
  if length(v_note) > 500 then
    raise exception using errcode = '22023', message = 'Keep the note under 500 characters';
  end if;
  v_by := case when me <> js.approver_id then ' (decided by ' || alerts.name_of(me) || ' for ' || alerts.name_of(js.approver_id) || ')' else '' end;

  if not p_approve then
    update public.joiner_setups
       set status = 'draft', decided_at = now(), decision_note = left(v_note || v_by, 500)
     where id = js.id;
    perform setup.close_notifications('joiner_setup', js.id);
    perform setup.tell(js.created_by, 'access_decided',
      'Declined: the joiner sheet for ' || btrim(js.full_name),
      left(alerts.name_of(me) || ': ' || v_note || '. Change the sheet and send it again, or cancel it.', 280),
      '/people', 'joiner=' || js.id::text);
    return 'declined';
  end if;

  v_checks := setup.joiner_checks(js);
  if (v_checks ->> 'blocking')::int > 0 then
    select i ->> 'text' into v_first from jsonb_array_elements(v_checks -> 'items') i
    where (i ->> 'blocking')::boolean and not (i ->> 'ok')::boolean limit 1;
    raise exception using errcode = '22023',
      message = 'A check is no longer green, so decline it for HR to fix: ' || coalesce(v_first, 'a check');
  end if;
  perform setup.make_person(js.id, '{}'::jsonb, js.approver_id);
  update public.joiner_setups set decision_note = nullif(left(coalesce(v_note, '') || v_by, 500), '') where id = js.id;
  perform setup.close_notifications('joiner_setup', js.id);
  perform setup.tell(js.created_by, 'access_decided',
    'Approved: ' || btrim(js.full_name) || ' is in Kiganto OS. Add their private details',
    'Open the sheet to add the personal email, phone, date of birth and emergency contact. They go straight to the private record.',
    '/people', 'joiner=' || js.id::text);
  return 'created';
end $$;
comment on function public.decide_joiner_setup(uuid, boolean, text) is
  'P1-T21 r2 (security H-1): the Business Head or the Founder (or their approvals delegate; never the Portal Admin or the HR person who sent it) approves a submitted joiner sheet, which creates the person and approves the posts they decide, or declines it with a note (back to HR as a draft).';

-- The whole sheet as the approver reads it in the centred window (the private step is never in it).
create or replace function public.joiner_sheet_review(p_setup_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  d jsonb;
  v_delegate boolean;
  v_checks jsonb;
begin
  select * into js from public.joiner_setups x where x.id = p_setup_id;
  if me is null or not found or public.my_role() = 'portal_admin' then
    return null;
  end if;
  v_delegate := js.approver_id is not null and js.approver_id <> me and public.my_role() <> 'portal_admin'
                and public.delegated_to_me(js.approver_id, 'approvals');
  if not (public.my_role() in ('hr', 'founder', 'business_head') or me = js.approver_id or v_delegate) then
    return null;
  end if;
  d := coalesce(js.draft, '{}'::jsonb);
  v_checks := case when js.status in ('draft', 'submitted') then setup.joiner_checks(js) else js.checks end;
  return jsonb_build_object(
    'id', js.id, 'status', js.status, 'full_name', js.full_name, 'display_name', d ->> 'display_name',
    'work_email', js.work_email, 'role', js.role,
    'department', (select dp.name from public.departments dp where dp.id = js.department_id),
    'unit', (select u.name from public.business_units u
             where u.id = coalesce(setup.uuid_of(d -> 'unit_id'),
                                   (select dp.unit_id from public.departments dp where dp.id = js.department_id))),
    'manager', case when js.manager_id is not null then alerts.name_of(js.manager_id) end,
    'joining_on', js.joining_on, 'designation', d ->> 'designation', 'employee_code', d ->> 'employee_code',
    'employment_type', d ->> 'employment_type', 'location', d ->> 'location', 'work_phone', d ->> 'work_phone',
    'probation_ends_on', d ->> 'probation_ends_on', 'working_days', d -> 'working_days',
    'daily_update_required', coalesce(case when jsonb_typeof(d -> 'daily_update_required') = 'boolean' then d -> 'daily_update_required' end,
                                      (select to_jsonb(rp.daily_update_required) from public.role_profiles rp where rp.role = js.role)),
    'capacity_points_per_week', coalesce(case when jsonb_typeof(d -> 'capacity_points_per_week') = 'number' then d -> 'capacity_points_per_week' end,
                                         (select to_jsonb(rp.capacity_points_per_week) from public.role_profiles rp where rp.role = js.role)),
    'tools', coalesce((select jsonb_agg(coalesce(t ->> 'label', t ->> 'code') order by t ->> 'label')
                       from public.settings s, jsonb_array_elements(case when jsonb_typeof(s.value) = 'array' then s.value else '[]' end) t
                       where s.key = 'joiner_tools' and t ->> 'code' = any (coalesce(js.tools, '{}'))), '[]'::jsonb),
    'policies', to_jsonb(coalesce(js.policies, '{}')), 'intro_meeting_at', js.intro_meeting_at,
    'buddy', case when js.buddy_id is not null then alerts.name_of(js.buddy_id) end,
    'welcome_note', js.welcome_note, 'sheet_setup_by', js.sheet_setup_by,
    'requests', coalesce(v_checks -> 'approvers', '[]'::jsonb),
    'blocking', coalesce((v_checks ->> 'blocking')::int, 0),
    'problems', coalesce((select jsonb_agg(i ->> 'text') from jsonb_array_elements(v_checks -> 'items') i
                          where not (i ->> 'ok')::boolean and (i ->> 'blocking')::boolean), '[]'::jsonb),
    'warnings', coalesce((select jsonb_agg(i ->> 'text') from jsonb_array_elements(v_checks -> 'items') i
                          where not (i ->> 'ok')::boolean and not (i ->> 'blocking')::boolean), '[]'::jsonb),
    'submitted_at', js.submitted_at,
    'submitted_by', case when js.created_by is not null then alerts.name_of(js.created_by) end,
    'approver_name', case when js.approver_id is not null then alerts.name_of(js.approver_id) end,
    'on_behalf_of_name', case when v_delegate then alerts.name_of(js.approver_id) end,
    'decided_at', js.decided_at, 'decision_note', js.decision_note, 'person_id', js.person_id,
    'can_decide', js.status = 'submitted' and me is distinct from js.created_by
                  and (me = js.approver_id or v_delegate) and setup.sheet_approver_ok(js.approver_id, js));
end $$;
comment on function public.joiner_sheet_review(uuid) is
  'P1-T21 r2: a joiner sheet as its approver reads it in the centred window (no private step: it is never stored), for HR, the Founder, the Business Head and the approver''s approvals delegate; can_decide as decide_joiner_setup decides it.';

-- HR adds the private step after approval (or later): straight to people_private, never to the sheet.
-- Empty fields keep what is there. Returns 'saved'.
create or replace function public.save_joiner_private(p_setup_id uuid, p_private jsonb) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  v jsonb;
begin
  if me is null or public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds the private details';
  end if;
  select * into js from public.joiner_setups x where x.id = p_setup_id;
  if not found or js.status <> 'created' or js.person_id is null then
    raise exception using errcode = '22023', message = 'The private details are added once the person is created';
  end if;
  if js.person_id = me then
    raise exception using errcode = '42501', message = 'Only HR adds the private details';
  end if;
  v := setup.private_row(p_private);
  insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact,
                                     documents_complete, documents_due_on)
  values (js.person_id, nullif(btrim(v ->> 'personal_email'), ''), nullif(btrim(v ->> 'personal_phone'), ''),
          nullif(v ->> 'date_of_birth', '')::date, nullif(btrim(v ->> 'emergency_contact'), ''),
          false, js.joining_on + 2)
  on conflict (person_id) do update
     set personal_email = coalesce(excluded.personal_email, people_private.personal_email),
         personal_phone = coalesce(excluded.personal_phone, people_private.personal_phone),
         date_of_birth = coalesce(excluded.date_of_birth, people_private.date_of_birth),
         emergency_contact = coalesce(excluded.emergency_contact, people_private.emergency_contact);
  update public.notifications set done_at = coalesce(done_at, now()), read_at = coalesce(read_at, now())
   where recipient_id = me and kind = 'access_decided' and link_query = 'joiner=' || js.id::text and done_at is null;
  return 'saved';
end $$;
comment on function public.save_joiner_private(uuid, jsonb) is
  'P1-T21 r2: HR writes the private step of a created joiner straight to people_private (checked by setup.private_row; never stored in the sheet). HR only.';

-- Which private fields a created joiner has (true/false only, never the values). HR only.
create or replace function public.joiner_private_status(p_setup_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  js public.joiner_setups;
  pp public.people_private;
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds the private details';
  end if;
  select * into js from public.joiner_setups x where x.id = p_setup_id;
  if not found or js.person_id is null then
    return null;
  end if;
  select * into pp from public.people_private x where x.person_id = js.person_id;
  return jsonb_build_object('personal_email', pp.personal_email is not null, 'personal_phone', pp.personal_phone is not null,
                            'date_of_birth', pp.date_of_birth is not null, 'emergency_contact', pp.emergency_contact is not null);
end $$;
comment on function public.joiner_private_status(uuid) is
  'P1-T21 r2: which private fields a created joiner has (booleans only). HR only.';

-- =====================================================================================================
-- I. setup.apply_role (P1-T20 r2's body, two changes marked "P1-T21 r2")
-- =====================================================================================================
-- Nothing to hand over: no open work (setup.handover_counts), no post (department lead, unit head,
-- Account Manager of a brand, project owner) and nobody reporting to them.
create or replace function setup.nothing_to_hand_over(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(setup.handover_counts(p_person), '') = ''
     and not exists (select 1 from public.departments d where d.lead_person_id = p_person)
     and not exists (select 1 from public.business_units u where u.head_person_id = p_person)
     and not exists (select 1 from public.brands b where b.account_manager_id = p_person)
     and not exists (select 1 from public.projects pr where pr.owner_id = p_person)
     and not exists (select 1 from public.people r where r.manager_id = p_person and r.id <> p_person);
$$;

create or replace function setup.apply_role(p_person uuid, p_event text,
                                            p_old_role public.app_role default null,
                                            p_old_unit uuid default null,
                                            p_old_department uuid default null)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_today date := work.local_date(now());
  v_joiner boolean;
  v_correction boolean := false;
  v_role_changed boolean;
  v_steps int := 0;
  v_items int := 0;
  v_told int := 0;
  v_problems text[] := '{}';
  v_problem text;
  v_name text;
  v_what text;
  v_open text;
begin
  select * into p from public.people x where x.id = p_person;
  if not found or p.employment_status = 'exited' or p_event not in ('insert', 'change') then
    return jsonb_build_object('skipped', true);
  end if;
  v_name := coalesce(p.display_name, p.full_name);

  if p_event = 'insert' then
    v_joiner := p.employment_status = 'onboarding' or p.joined_on > v_today;
    if v_joiner then
      v_steps := setup.add_steps(p.id, work.local_date(p.first_sign_in_at));
      v_items := setup.add_joiner_items(p.id);
      v_problems := setup.access_problems(p.id);
      foreach v_problem in array v_problems loop
        insert into public.employee_onboarding_items (person_id, item, category, owner_id, due_on)
        values (p.id, left('Fix before joining: ' || v_problem, 200), 'hr', setup.holder('hr', p.id), v_today);
        v_items := v_items + 1;
      end loop;
      v_told := v_told + setup.tell(p.manager_id, 'new_joiner',
        v_name || case when p.joined_on is not null then ' joins on ' || to_char(p.joined_on, 'Dy DD Mon')
                       else ' is joining' end || ': set their first tasks',
        setup.role_label(p.role) || '. Their joiner checklist and get-started steps are ready.',
        '/tasks');
      v_told := v_told + setup.send_welcome(p.id);
    end if;
  else
    v_role_changed := p.role is distinct from p_old_role;
    v_joiner := setup.is_joiner(p.id, v_today);
    -- A correction: a joiner whose setup has not started (no sign-in yet, first day still ahead).
    -- P1-T21 r2 (P1-T20 re-check R2-S1): and nothing to hand over, so moving an existing employee's
    -- joined_on into the future does not skip role_changed and the handover message.
    v_correction := v_joiner and p.first_sign_in_at is null and (p.joined_on is null or p.joined_on > v_today)
                    and setup.nothing_to_hand_over(p.id);
    -- P1-T21 r2 (QA L-6): pending setup requests that no longer fit the role or department are withdrawn.
    perform setup.withdraw_unfit_requests(p.id);

    -- The new role's own steps that an earlier change set aside come back (D-1).
    update public.person_setup_steps s
    set required = case when x ->> 'required' in ('true', 'false') then (x ->> 'required')::boolean else true end,
        skipped_reason = null
    from public.role_profiles r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.get_started_steps) = 'array'
                                                 then r.get_started_steps else '[]'::jsonb end) x
    where r.role = p.role and jsonb_typeof(x) = 'object' and x ->> 'code' = s.step_code
      and s.person_id = p.id and s.done_at is null and s.skipped_reason = 'Not part of your new role';
    -- Steps of the old role that the new role does not have stop counting (kept, never deleted).
    update public.person_setup_steps s
    set required = false, skipped_reason = 'Not part of your new role'
    where s.person_id = p.id and s.done_at is null and s.skipped_reason is null
      and not exists (select 1 from public.role_profiles r,
                             jsonb_array_elements(case when jsonb_typeof(r.get_started_steps) = 'array'
                                                       then r.get_started_steps else '[]'::jsonb end) x
                      where r.role = p.role and jsonb_typeof(x) = 'object' and x ->> 'code' = s.step_code);
    -- The new role's steps, due from today (the change) once the person has signed in.
    v_steps := setup.add_steps(p.id, case when p.first_sign_in_at is not null then v_today end);
    -- The checklist follows the role (D-1): role items, or for a correction the whole checklist.
    if v_role_changed then
      v_items := setup.sync_role_items(p.id, v_correction)
               + setup.add_joiner_items(p.id, case when v_correction then null else 'role' end);
    end if;
    update public.people set role_changed_at = now()
    where id = p.id and role_changed_at is distinct from now();

    if not v_correction then
      v_what := case
        when v_role_changed then 'Your role is now ' || setup.role_label(p.role)
        when p.department_id is distinct from p_old_department then
          'Your department is now ' || coalesce((select d.name from public.departments d where d.id = p.department_id), 'none')
        else 'Your unit is now ' || coalesce((select u.name from public.business_units u where u.id = p.unit_id), 'none') end;
      v_told := v_told + setup.tell(p.id, 'role_changed', v_what,
        case when v_steps > 0 then 'New get-started steps are waiting on your home page.'
             else 'What you can open has changed with it.' end, '/');
      v_open := setup.handover_counts(p.id);
      v_told := v_told + setup.tell(p.manager_id, 'role_changed',
        v_name || case when v_role_changed then ' is now ' || setup.role_label(p.role)
                       else ' moved' end || ': hand over their open work',
        case when coalesce(v_open, '') = '' then 'No open work to hand over.' else 'Open work: ' || v_open || '.' end,
        '/handover', 'person=' || p.id::text);
    end if;
  end if;

  -- setup_completed_at follows the step rows: the statement triggers on person_setup_steps (section E)
  -- refresh it after every insert or update above, so no second refresh here (L-4).
  return jsonb_build_object('event', p_event, 'joiner', coalesce(v_joiner, false), 'correction', v_correction,
                            'steps_added', v_steps, 'items_added', v_items, 'notified', v_told,
                            'problems', to_jsonb(v_problems));
end $$;
comment on function setup.apply_role(uuid, text, public.app_role, uuid, uuid) is
  'P1-T20 (docs/02 F27): sets a person up from their role profile on insert (joiners: onboarding or joining later; steps, checklist, access check, manager message, welcome) and on a role, unit or department change (the new role''s steps back or added, the old role''s set aside, role items closed or reopened, role_changed and the handover message unless it is a correction before day one). Owner only; the people trigger calls it.';

-- =====================================================================================================
-- J. joiner_setup_stale: a sheet waiting for its approver too
-- =====================================================================================================
create or replace function alerts.rule_joiner_setup_stale(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('joiner_setup_stale:' || js.id)::text, 'joiner_setup'::text, js.id, o.owner,
         alerts.rule_severity('joiner_setup_stale'),
         case when js.status = 'submitted' then 'Joiner sheet waiting for approval: ' else 'Joiner sheet still a draft: ' end
           || js.full_name,
         'Joins ' || alerts.day_text(js.joining_on) || '. '
           || case when js.status = 'submitted' then 'Approve or decline the sheet.' else 'Create the joiner or cancel the sheet.' end,
         '/people'::text,
         (case when js.status = 'submitted' then 'joiner_approval=' else 'joiner=' end || js.id)::text,
         null::uuid, js.department_id
  from public.joiner_setups js
  cross join lateral (
    select case
      when js.status = 'submitted' then
        coalesce(case when auth_hooks.person_has_access(js.approver_id) then js.approver_id end,
                 setup.holder('business_head'), setup.holder('founder'))
      else coalesce(case when (select p.role from public.people p where p.id = js.created_by) = 'hr'
                              and auth_hooks.person_has_access(js.created_by) then js.created_by end,
                    setup.holder('hr')) end as owner) o
  where js.status in ('draft', 'submitted')
    and js.joining_on is not null
    and o.owner is not null
    and p_now >= (setup.working_days_before(js.joining_on, alerts.num('joiner_setup_stale', 'working_days', 2)::int)
                  + time '10:00') at time zone work.time_zone();
$$;

-- =====================================================================================================
-- Privileges
-- =====================================================================================================
revoke all on function setup.draft_keys(), setup.plain(jsonb), setup.strip_private(jsonb), setup.domain_allowed(text),
  setup.direct_roles(), setup.in_line(uuid, uuid), setup.requester_of(uuid),
  setup.approver_of(public.setup_request_kind, uuid, uuid, uuid),
  setup.approver_for(public.setup_request_kind, uuid, uuid),
  setup.approver_ok(uuid, public.setup_request_kind, uuid, uuid, uuid),
  setup.approver_ok(uuid, public.setup_request_kind, uuid, uuid),
  setup.sheet_needs_founder(public.joiner_setups), setup.sheet_approver(public.joiner_setups),
  setup.sheet_approver_ok(uuid, public.joiner_setups), setup.email_checks(text, uuid),
  setup.joiner_checks(public.joiner_setups),
  setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[]), setup.close_notifications(text, uuid),
  setup.tick_item(uuid, text), setup.apply_request(uuid), setup.withdraw_unfit_requests(uuid),
  setup.make_person(uuid, jsonb, uuid), setup.nothing_to_hand_over(uuid),
  setup.apply_role(uuid, text, public.app_role, uuid, uuid),
  private.guard_joiner_setups(), setup.before_joiner_setup_write()
  from public, anon, authenticated, service_role;
revoke all on function alerts.rule_joiner_setup_stale(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.create_joiner(uuid, jsonb), public.decide_setup_request(uuid, boolean, text),
  public.setup_request_card(uuid), public.decide_joiner_setup(uuid, boolean, text), public.joiner_sheet_review(uuid),
  public.save_joiner_private(uuid, jsonb), public.joiner_private_status(uuid)
  from public, anon;
grant execute on function public.create_joiner(uuid, jsonb), public.decide_setup_request(uuid, boolean, text),
  public.setup_request_card(uuid), public.decide_joiner_setup(uuid, boolean, text), public.joiner_sheet_review(uuid),
  public.save_joiner_private(uuid, jsonb), public.joiner_private_status(uuid)
  to authenticated;
