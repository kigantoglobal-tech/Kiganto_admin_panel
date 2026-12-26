-- P1-T21 (1 of 2): the New joiner side panel (docs/09 §8, docs/02 F27, docs/04 §7). The two alert rules
-- setup_request_pending and joiner_setup_stale are the second file, 20261224400100_09_alert_rules_joiners.
--
-- joiner_setups (the joiner sheet HR fills in the panel):
--   * The private step is never kept (P1-T02/T05 security M1). personal_email, personal_phone,
--     date_of_birth, emergency_contact (and a "private" object) are removed from draft at any depth on
--     every write, by every writer, before the row is stored, so neither the table nor the audit log
--     (which masks draft as well) ever holds them. The panel keeps the private step in the browser and
--     sends it with Create, which writes it straight to people_private (pii, masked in the audit log).
--   * checks (spec @sys) is the database's: the live checks are worked out on every write of a draft
--     (setup.joiner_checks), whatever the writer sent. Blocking checks stop Create; warnings become
--     checklist items.
--   * For API callers: a sheet is filed as a draft; status moves only draft -> cancelled (with a reason)
--     here, and draft -> created only through public.create_joiner; person_id and created_person_at are
--     the database's; a created or cancelled sheet changes only its Google Sheet columns (P1-T22's "Add a
--     column" from the progress view).
--   * The draft is at most 64 kB.
--
-- public.joiner_email_check(email, setup)  the panel's live check of a typed work email: domain allowed,
--                                          not already a person, not another draft. HR only.
-- public.joiner_setup_checks(setup)        the checks of a saved draft, worked out now (Create's view).
-- public.create_joiner(setup, private)     Create, in one transaction (docs/09 §8 "What Create does"):
--     1. the people row (status onboarding), which runs setup.apply_role (P1-T20): defaults, get-started
--        steps, the joiner checklist, the access check, the manager's new_joiner and the welcome;
--     2. people_private, from the private step sent with the call (never from the draft);
--     3. the setup requests (step ④), each to the approver docs/04 §7 gives its kind, with a
--        setup_request notification that opens in the centred window;
--     4. one checklist item per tool (settings.joiner_tools, owner from the tool), and, while the Google
--        Workspace check is not connected (TODO(Q-41): no directory check), "Confirm the Google Workspace
--        account exists" for the Portal Admin, due 2 working days before joining, unless the checklist
--        already has a Google Workspace item (the seeded role profiles do);
--     5. the policies to acknowledge (policy_acknowledgements; the joiner's policies step ticks itself);
--     6. the intro meeting on day one with the joiner, the manager and the buddy (meet_url stays empty
--        until the Calendar sync, P2);
--     7. the sheet marked created.
--     The Google Sheet itself (step ⑤) is P1-T22's: sheet_setup_by is kept on the sheet for it.
-- public.decide_setup_request(request, approve, note)
--     The approver approves or declines in the centred window. Who may decide is worked out again from
--     the kind and the scope (setup.approver_ok), not from approver_id alone (P1-T04b L-7). Approval runs
--     setup.apply_request, which applies exactly that one change (docs/04 §7); every write is audited by
--     the row triggers.
--
-- Who may create which role. HR's direct people writes keep P1-T04b's rule (guard_people: only
-- employee, sales executive and talent). Create is the panel's own path and follows docs/09 §8 step ③
-- (HR picks the role) and the people_insert policy: any role except the Founder and the Business Head.
-- Reach beyond the role (a department lead, a unit head, units to oversee, brands, projects) is never
-- given by Create: it becomes setup requests for their approvers (docs/04 §7). The manager rule of
-- guard_people is kept here: a manager holds a managing post, has access, and is neither HR themself nor
-- below them.

-- =====================================================================================================
-- A. Helpers
-- =====================================================================================================
-- The keys of the private step. Never stored in joiner_setups.draft.
create or replace function setup.private_keys() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{personal_email,personal_phone,date_of_birth,emergency_contact,private}'::text[];
$$;

-- p without the private keys, at any depth.
create or replace function setup.strip_private(p jsonb) returns jsonb
  language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p is null then
    return null;
  end if;
  case jsonb_typeof(p)
    when 'object' then
      return coalesce((select jsonb_object_agg(e.key, setup.strip_private(e.value))
                       from jsonb_each(p) e where e.key <> all (setup.private_keys())), '{}'::jsonb);
    when 'array' then
      return coalesce((select jsonb_agg(setup.strip_private(a.value) order by a.n)
                       from jsonb_array_elements(p) with ordinality a(value, n)), '[]'::jsonb);
    else
      return p;
  end case;
end $$;

-- The latest day d on or before p_day that is at least p_days working days (company default) before
-- it: "2 working days before joining". p_days 0 is p_day.
create or replace function setup.working_days_before(p_day date, p_days int) returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(max(d)::date, p_day - greatest(p_days, 0))
  from generate_series(p_day - (greatest(p_days, 0) * 3 + 21), p_day, interval '1 day') d
  where work.add_working_days(d::date, greatest(p_days, 0)) <= p_day;
$$;

-- A uuid from a draft value, or null.
create or replace function setup.uuid_of(p jsonb) returns uuid
  language sql immutable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(p) = 'string'
                   and (p #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then (p #>> '{}')::uuid end;
$$;

-- What each planned role may ask for in step ④ (docs/09 §8 "Step ④ by role").
create or replace function setup.request_kinds_for(p_role public.app_role) returns public.setup_request_kind[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_role
    when 'employee' then '{brand_member,project_member}'
    when 'team_lead' then '{department_lead}'
    when 'account_manager' then '{brand_account_manager}'
    when 'operations_head' then '{scope_grant}'
    when 'digital_marketing_head' then '{unit_head}'
    else '{}' end::public.setup_request_kind[];
$$;

-- The approver docs/04 §7 gives a request (the same rule as public.is_setup_approver), for a joiner
-- whose planned department is p_department:
--   department_lead, scope_grant  the Business Head
--   unit_head                     the Founder
--   brand_account_manager         the Head of Sales
--   brand_member                  the brand's Account Manager, else the Team Lead of the department
--   project_member                the project's owner, else the Team Lead of the project's department
-- Null when nobody with access holds it.
create or replace function setup.approver_for(p_kind public.setup_request_kind, p_scope uuid, p_department uuid)
  returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_kind
    when 'department_lead' then setup.holder('business_head')
    when 'scope_grant' then setup.holder('business_head')
    when 'unit_head' then setup.holder('founder')
    when 'brand_account_manager' then setup.holder('sales_head')
    when 'brand_member' then coalesce(
      (select b.account_manager_id from public.brands b join public.people a on a.id = b.account_manager_id
       where b.id = p_scope and a.role = 'account_manager' and auth_hooks.person_has_access(a.id)),
      (select d.lead_person_id from public.departments d join public.people l on l.id = d.lead_person_id
       where d.id = p_department and l.role = 'team_lead' and auth_hooks.person_has_access(l.id)))
    when 'project_member' then coalesce(
      (select pr.owner_id from public.projects pr where pr.id = p_scope and auth_hooks.person_has_access(pr.owner_id)),
      (select d.lead_person_id from public.projects pr join public.departments d on d.id = pr.department_id
       join public.people l on l.id = d.lead_person_id
       where pr.id = p_scope and l.role = 'team_lead' and auth_hooks.person_has_access(l.id)))
  end;
$$;

-- May p_approver decide this request? Worked out from the kind and the scope (not from approver_id
-- alone), for the decision; the same rule as public.is_setup_approver, without its caller check.
create or replace function setup.approver_ok(p_approver uuid, p_kind public.setup_request_kind,
                                             p_scope uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id) and a.id is distinct from p_person
       and case p_kind
             when 'department_lead' then a.role = 'business_head'
             when 'scope_grant' then a.role = 'business_head'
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

-- What a request asks, as people read it: "Lead of Social media", "Join Demo Foods as executor".
create or replace function setup.request_label(p_kind public.setup_request_kind, p_scope uuid,
                                               p_role_on_brand public.member_role default null) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_kind
    when 'department_lead' then 'Lead of ' || coalesce((select d.name from public.departments d where d.id = p_scope), 'a department')
    when 'unit_head' then 'Head of ' || coalesce((select u.name from public.business_units u where u.id = p_scope), 'a unit')
    when 'scope_grant' then 'Oversee ' || coalesce((select d.name from public.departments d where d.id = p_scope),
                                                    (select u.name from public.business_units u where u.id = p_scope), 'a unit or department')
    when 'brand_account_manager' then 'Account Manager of ' || coalesce((select b.name from public.brands b where b.id = p_scope), 'a brand')
    when 'brand_member' then 'Join ' || coalesce((select b.name from public.brands b where b.id = p_scope), 'a brand')
                             || coalesce(' as ' || replace(p_role_on_brand::text, '_', ' '), '')
    when 'project_member' then 'Join ' || coalesce((select pr.name from public.projects pr where pr.id = p_scope), 'a project')
  end;
$$;

-- Is p_scope the kind of record the request kind names?
create or replace function setup.scope_fits(p_kind public.setup_request_kind, p_scope uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_kind
    when 'department_lead' then exists (select 1 from public.departments d where d.id = p_scope)
    when 'unit_head' then exists (select 1 from public.business_units u where u.id = p_scope)
    when 'scope_grant' then exists (select 1 from public.departments d where d.id = p_scope)
                            or exists (select 1 from public.business_units u where u.id = p_scope)
    when 'brand_account_manager' then exists (select 1 from public.brands b where b.id = p_scope)
    when 'brand_member' then exists (select 1 from public.brands b where b.id = p_scope)
    when 'project_member' then exists (select 1 from public.projects pr where pr.id = p_scope)
    else false end;
$$;

-- =====================================================================================================
-- B. The live checks (docs/09 §8 "Checks", spec joiner_setups.checks)
-- =====================================================================================================
-- One check: {code, ok, blocking, text}. Blocking checks that are not ok stop Create; the others are
-- warnings, shown and turned into checklist items.
create or replace function setup.check_item(p_code text, p_ok boolean, p_blocking boolean, p_text text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('code', p_code, 'ok', coalesce(p_ok, false), 'blocking', p_blocking, 'text', p_text);
$$;

-- The email checks alone (the panel's live check of a typed email, and part of the sheet's checks).
create or replace function setup.email_checks(p_email text, p_setup uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_domain text;
  v_format boolean;
  v_allowed boolean;
  v_person boolean;
  v_draft boolean;
begin
  v_format := v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(v_email) <= 254;
  v_domain := split_part(v_email, '@', 2);
  v_allowed := v_format and exists (select 1 from public.allowed_email_domains d where lower(d.domain) = v_domain);
  v_person := exists (select 1 from public.people p where lower(p.work_email::text) = v_email);
  v_draft := exists (select 1 from public.joiner_setups js
                     where lower(js.work_email::text) = v_email and js.status = 'draft' and js.id is distinct from p_setup);
  return jsonb_build_array(
    setup.check_item('domain', v_allowed, true,
      case when not v_format then 'Enter the work email, for example name@company domain'
           when v_allowed then 'Domain allowed'
           else 'The domain @' || v_domain || ' is not allowed for Google sign-in' end),
    setup.check_item('email_new', v_format and not v_person and not v_draft, true,
      case when not v_format then 'Email not checked yet'
           when v_person then 'This email already belongs to someone in Kiganto OS'
           when v_draft then 'Another joiner sheet already uses this email'
           else 'Email is new' end));
end $$;

-- Every check of a sheet, with the approvers its requests would go to. Shape:
--   {"items": [check, ...], "approvers": [{kind, scope_id, label, approver_id, approver_name}],
--    "blocking": <count of blocking checks not ok>}
create or replace function setup.joiner_checks(js public.joiner_setups) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d jsonb := coalesce(js.draft, '{}'::jsonb);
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
    setup.check_item('unit', exists (select 1 from public.business_units u where u.id = v_unit), true,
      case when exists (select 1 from public.business_units u where u.id = v_unit) then 'Unit set' else 'Pick a unit' end),
    setup.check_item('department', js.department_id is not null or js.role is null or js.role not in ('team_lead', 'employee'), true,
      case when js.department_id is not null then 'Department set'
           when js.role in ('team_lead', 'employee') then 'A department is needed for Team Leads and employees'
           else 'No department needed' end),
    setup.check_item('manager',
      js.role = 'founder'
      or (v_mgr.id is not null and auth_hooks.person_has_access(v_mgr.id)
          and v_mgr.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead')
          and not public.in_line_of(v_mgr.id)), true,
      case when js.manager_id is null then 'Pick a manager'
           when v_mgr.id is null or not auth_hooks.person_has_access(v_mgr.id) then 'The manager has no access'
           when v_mgr.role not in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead')
             then 'The manager must hold a managing post'
           when public.in_line_of(v_mgr.id) then 'You cannot be the manager, or pick someone who reports to you'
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

  -- Step ④: every request fits the role, names its kind of record, and has an approver.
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
    v_approver := setup.approver_for(v_kind, v_scope, js.department_id);
    if v_approver is null then
      v_bad_req := coalesce(v_bad_req, 'Nobody can approve: ' || setup.request_label(v_kind, v_scope));
    end if;
    v_approvers := v_approvers || jsonb_build_array(jsonb_build_object(
      'kind', v_kind, 'scope_id', v_scope,
      'label', setup.request_label(v_kind, v_scope,
                 case when v_req ->> 'role_on_brand' in ('account_manager', 'team_lead', 'executor', 'reviewer', 'observer')
                      then (v_req ->> 'role_on_brand')::public.member_role end),
      'approver_id', v_approver,
      'approver_name', case when v_approver is not null then alerts.name_of(v_approver) end));
  end loop;
  v_items := v_items || jsonb_build_array(
    setup.check_item('requests', v_bad_req is null, true, coalesce(v_bad_req, 'Approvers worked out')));

  return jsonb_build_object(
    'items', v_items,
    'approvers', v_approvers,
    'blocking', (select count(*) from jsonb_array_elements(v_items) i
                 where (i ->> 'blocking')::boolean and not (i ->> 'ok')::boolean));
end $$;

-- =====================================================================================================
-- C. joiner_setups triggers
-- =====================================================================================================
-- For API callers (invoker; owner code such as create_joiner passes): what the panel may write.
create or replace function private.guard_joiner_setups() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' or new.person_id is not null or new.created_person_at is not null then
      raise exception using errcode = '42501',
        message = 'joiner_setups: a joiner sheet starts as a draft; Create makes the person (docs/09 §8)';
    end if;
    return new;
  end if;
  if (new.person_id, new.created_person_at) is distinct from (old.person_id, old.created_person_at) then
    raise exception using errcode = '42501',
      message = 'joiner_setups: the person and the time of Create are set by Create (spec @sys)';
  end if;
  if old.status <> 'draft' then
    if (new.work_email, new.full_name, new.role, new.department_id, new.manager_id, new.joining_on, new.status,
        new.draft, new.tools, new.policies, new.intro_meeting_at, new.buddy_id, new.welcome_note, new.cancelled_reason)
       is distinct from
       (old.work_email, old.full_name, old.role, old.department_id, old.manager_id, old.joining_on, old.status,
        old.draft, old.tools, old.policies, old.intro_meeting_at, old.buddy_id, old.welcome_note, old.cancelled_reason) then
      raise exception using errcode = '42501',
        message = 'joiner_setups: a created or cancelled joiner sheet is not edited; change the person instead';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status <> 'cancelled' then
      raise exception using errcode = '42501',
        message = 'joiner_setups: Create makes the person; a draft can only be cancelled here';
    end if;
    if length(btrim(coalesce(new.cancelled_reason, ''))) not between 1 and 300 then
      raise exception using errcode = '22023', message = 'Say why the joiner sheet is cancelled (up to 300 characters)';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_joiner_setups() is
  'P1-T21: joiner_setups for API callers: filed as a draft, cancelled with a reason, created only by create_joiner; person_id and created_person_at are Create''s.';

-- Every writer: the private step is removed from draft, the draft is at most 64 kB, and the checks of a
-- draft are the database's.
create or replace function setup.before_joiner_setup_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.draft := setup.strip_private(new.draft);
  if new.draft is not null and (jsonb_typeof(new.draft) <> 'object' or pg_column_size(new.draft) > 65536) then
    raise exception using errcode = '22023', message = 'The joiner sheet draft is too large or not a form';
  end if;
  -- A draft's checks follow every write; the move out of draft keeps the last ones (after Create the
  -- email belongs to the new person, so a fresh check would read red); afterwards they do not change.
  if new.status = 'draft' then
    new.checks := setup.joiner_checks(new);
  elsif tg_op = 'UPDATE' then
    new.checks := old.checks;
  end if;
  return new;
end $$;
comment on function setup.before_joiner_setup_write() is
  'P1-T21 (security M1): joiner_setups.draft never keeps the private step; checks are worked out by the database.';

revoke all on function private.guard_joiner_setups(), setup.before_joiner_setup_write() from public, anon, authenticated;
create trigger joiner_setups_10_guard before insert or update on public.joiner_setups
  for each row execute function private.guard_joiner_setups();
create trigger joiner_setups_20_rules before insert or update on public.joiner_setups
  for each row execute function setup.before_joiner_setup_write();

-- =====================================================================================================
-- D. The panel's RPCs
-- =====================================================================================================
create or replace function public.joiner_email_check(p_email text, p_setup_id uuid default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds new joiners';
  end if;
  return setup.email_checks(p_email, p_setup_id);
end $$;
comment on function public.joiner_email_check(text, uuid) is
  'P1-T21: the New joiner panel''s live check of a typed work email (domain allowed, email new). HR only.';

create or replace function public.joiner_setup_checks(p_setup_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  js public.joiner_setups;
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds new joiners';
  end if;
  select * into js from public.joiner_setups x where x.id = p_setup_id;
  if not found then
    raise exception using errcode = '42501', message = 'This joiner sheet does not exist';
  end if;
  return setup.joiner_checks(js);
end $$;
comment on function public.joiner_setup_checks(uuid) is
  'P1-T21: the checks of a saved joiner sheet, worked out now (the panel''s review step). HR only.';

-- What step ④ can name, for HR, who does not read brands or projects (docs/04 §3): the brands and
-- projects that are live, with their name and who holds them (the Account Manager, the owner). Names
-- only; HR then asks, and the approver decides.
create or replace function public.joiner_scope_options()
  returns table (kind text, id uuid, name text, holder_id uuid, holder_name text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds new joiners';
  end if;
  return query
    select 'brand'::text, b.id, b.name, b.account_manager_id,
           case when b.account_manager_id is not null then alerts.name_of(b.account_manager_id) end
    from public.brands b
    where coalesce(b.status::text, '') not in ('churned', 'archived', 'lost')
    union all
    select 'project'::text, pr.id, pr.name, pr.owner_id,
           case when pr.owner_id is not null then alerts.name_of(pr.owner_id) end
    from public.projects pr
    where coalesce(pr.status::text, '') not in ('done', 'cancelled', 'archived')
    order by 1, 3;
end $$;
comment on function public.joiner_scope_options() is
  'P1-T21: the brands and projects the New joiner panel''s work setup step can name (names and holders only). HR only.';

-- One setup_request notification to its approver: names, the ask and the joining date only. It carries
-- the request as its record, so the bell opens it in the centred window (SetupRequestCard).
create or replace function setup.tell_request(p_request uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.setup_requests;
  v_join date;
begin
  select * into r from public.setup_requests x where x.id = p_request;
  if not found or r.approver_id is null or r.approver_id is not distinct from public.current_person_id()
     or not auth_hooks.person_has_access(r.approver_id) then
    return 0;
  end if;
  select p.joined_on into v_join from public.people p where p.id = r.person_id;
  insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                    record_type, record_id, actor_id, priority)
  values (r.approver_id, 'setup_request', 'access',
          left('Approve for ' || alerts.name_of(r.person_id) || ': '
               || setup.request_label(r.kind, r.scope_id, r.role_on_brand), 200),
          left('New joiner' || coalesce(', joining ' || to_char(v_join, 'Dy DD Mon'), '')
               || '. HR asked for this in the New joiner panel.', 280),
          '/people', 'setup_request=' || r.id::text, 'setup_request', r.id, public.current_person_id(),
          (select k.priority from threads.notification_kinds() k where k.kind = 'setup_request'));
  return 1;
end $$;

-- The private step, checked: only its four keys, each a short string (date_of_birth a real date
-- between 14 and 100 years ago). Nothing else is accepted, so nothing else reaches people_private.
create or replace function setup.private_row(p jsonb) returns jsonb
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v jsonb := coalesce(p, '{}'::jsonb);
  k text;
  v_dob date;
begin
  if jsonb_typeof(v) <> 'object' then
    raise exception using errcode = '22023', message = 'The private details are not a form';
  end if;
  for k in select jsonb_object_keys(v) loop
    if k not in ('personal_email', 'personal_phone', 'date_of_birth', 'emergency_contact') then
      raise exception using errcode = '22023', message = 'The private step takes only personal email, personal phone, date of birth and emergency contact';
    end if;
    if jsonb_typeof(v -> k) not in ('string', 'null') then
      raise exception using errcode = '22023', message = 'Check the private details';
    end if;
  end loop;
  if coalesce(v ->> 'personal_email', '') <> ''
     and ((v ->> 'personal_email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v ->> 'personal_email') > 254) then
    raise exception using errcode = '22023', message = 'Check the personal email';
  end if;
  if coalesce(v ->> 'personal_phone', '') <> '' and (v ->> 'personal_phone') !~ '^\+?[0-9][0-9 ()-]{5,24}$' then
    raise exception using errcode = '22023', message = 'Check the personal phone number';
  end if;
  if length(coalesce(v ->> 'emergency_contact', '')) > 200 then
    raise exception using errcode = '22023', message = 'Keep the emergency contact under 200 characters';
  end if;
  if coalesce(v ->> 'date_of_birth', '') <> '' then
    begin
      v_dob := (v ->> 'date_of_birth')::date;
    exception when others then
      raise exception using errcode = '22023', message = 'Check the date of birth';
    end;
    if v_dob > current_date - interval '14 years' or v_dob < current_date - interval '100 years' then
      raise exception using errcode = '22023', message = 'Check the date of birth';
    end if;
  end if;
  return v;
end $$;

-- Create (docs/09 §8 "What Create does"), in one transaction. HR only. Returns the new person's id.
create or replace function public.create_joiner(p_setup_id uuid, p_private jsonb default '{}'::jsonb) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  js public.joiner_setups;
  d jsonb;
  v_checks jsonb;
  v_first text;
  v_priv jsonb;
  v_person uuid := gen_random_uuid();
  v_unit uuid;
  v_days int[];
  v_type public.employment_type;
  v_req jsonb;
  v_kind public.setup_request_kind;
  v_scope uuid;
  v_approver uuid;
  v_request uuid;
  v_tool jsonb;
  v_owner uuid;
  v_meeting uuid;
  v_policy text;
begin
  if me is null or public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds new joiners';
  end if;
  select * into js from public.joiner_setups x where x.id = p_setup_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'This joiner sheet does not exist';
  end if;
  if js.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This joiner sheet was already created or cancelled';
  end if;
  d := coalesce(setup.strip_private(js.draft), '{}'::jsonb);
  v_checks := setup.joiner_checks(js);
  if (v_checks ->> 'blocking')::int > 0 then
    select i ->> 'text' into v_first from jsonb_array_elements(v_checks -> 'items') i
    where (i ->> 'blocking')::boolean and not (i ->> 'ok')::boolean limit 1;
    raise exception using errcode = '22023', message = 'Fix the checks before Create: ' || coalesce(v_first, 'a check is not green');
  end if;
  v_priv := setup.private_row(p_private);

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

  -- 1. The person (status onboarding): setup.apply_role runs from the people trigger.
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
          case when jsonb_typeof(d -> 'daily_update_required') = 'boolean' then (d ->> 'daily_update_required')::boolean else true end,
          case when jsonb_typeof(d -> 'capacity_points_per_week') = 'number'
                    and (d ->> 'capacity_points_per_week')::numeric between 0 and 200
               then (d ->> 'capacity_points_per_week')::numeric::int else 20 end,
          coalesce(v_days, work.default_working_days()));

  -- 2. people_private, from the private step sent with the call (never from the draft).
  insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact,
                                     documents_complete, documents_due_on)
  values (v_person, nullif(btrim(v_priv ->> 'personal_email'), ''), nullif(btrim(v_priv ->> 'personal_phone'), ''),
          nullif(v_priv ->> 'date_of_birth', '')::date, nullif(btrim(v_priv ->> 'emergency_contact'), ''),
          false, js.joining_on + 2);

  -- 3. The setup requests, each to its approver, who is told.
  for v_req in select r from jsonb_array_elements(case when jsonb_typeof(d -> 'requests') = 'array'
                                                       then d -> 'requests' else '[]' end) r loop
    v_kind := (v_req ->> 'kind')::public.setup_request_kind;
    v_scope := setup.uuid_of(v_req -> 'scope_id');
    v_approver := setup.approver_for(v_kind, v_scope, js.department_id);
    v_request := null;
    if not public.is_setup_approver(v_approver, v_kind, v_scope, v_person) then
      raise exception using errcode = '22023', message = 'Nobody can approve: ' || setup.request_label(v_kind, v_scope);
    end if;
    insert into public.setup_requests (joiner_setup_id, person_id, kind, scope_id, role_on_brand, handover_from_id,
                                       note, approver_id, status)
    values (js.id, v_person, v_kind, v_scope,
            case when v_kind = 'brand_member' then
              coalesce(case when v_req ->> 'role_on_brand' in ('team_lead', 'executor', 'reviewer', 'observer')
                            then (v_req ->> 'role_on_brand')::public.member_role end, 'executor') end,
            case when v_kind = 'brand_account_manager' then
              (select b.account_manager_id from public.brands b where b.id = v_scope) end,
            nullif(left(btrim(v_req ->> 'note'), 500), ''), v_approver, 'pending')
    on conflict do nothing
    returning id into v_request;
    if v_request is not null then
      perform setup.tell_request(v_request);
    end if;
  end loop;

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

  -- 5. Policies to acknowledge.
  foreach v_policy in array coalesce(js.policies, '{}') loop
    if btrim(v_policy) <> '' then
      insert into public.policy_acknowledgements (person_id, policy, assigned_on)
      select v_person, left(btrim(v_policy), 200), coalesce(js.joining_on, work.local_date(now()))
      where not exists (select 1 from public.policy_acknowledgements a
                        where a.person_id = v_person and a.policy = left(btrim(v_policy), 200));
    end if;
  end loop;

  -- 6. The intro meeting on day one: the joiner, the manager and the buddy.
  if js.intro_meeting_at is not null then
    insert into public.meetings (kind, title, starts_at, ends_at, organizer_id, agenda, status)
    values ('internal', left('Intro: ' || coalesce(nullif(btrim(d ->> 'display_name'), ''), btrim(js.full_name)), 200),
            js.intro_meeting_at, js.intro_meeting_at + interval '30 minutes', coalesce(js.manager_id, me),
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
     set status = 'created', person_id = v_person, created_person_at = now(), draft = d
   where id = js.id;
  return v_person;
end $$;
comment on function public.create_joiner(uuid, jsonb) is
  'P1-T21 (docs/09 §8 What Create does): the person, people_private from the private step, setup requests, tool and policy items, the intro meeting, in one transaction. HR only.';

-- =====================================================================================================
-- E. Setup requests: the decision and setup.apply_request
-- =====================================================================================================
-- Applies exactly the change one approved request asks for (docs/04 §7). Owner only.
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
  case r.kind
    when 'department_lead' then
      if p.role <> 'team_lead' then
        raise exception using errcode = '22023', message = 'Only a Team Lead can lead a department';
      end if;
      update public.departments set lead_person_id = p.id where id = r.scope_id;
    when 'unit_head' then
      update public.business_units set head_person_id = p.id where id = r.scope_id;
    when 'scope_grant' then
      insert into public.access_grants (person_id, scope_type, scope_id, reason, granted_by)
      values (p.id, case when exists (select 1 from public.departments dp where dp.id = r.scope_id)
                         then 'department' else 'unit' end::public.scope_type,
              r.scope_id, 'Setup request from the New joiner panel', r.approver_id);
    when 'brand_account_manager' then
      if p.role <> 'account_manager' then
        raise exception using errcode = '22023', message = 'Only an Account Manager can take over a brand';
      end if;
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
  'P1-T21 (docs/04 §7): applies exactly the change one approved setup request asks for (lead, unit head, oversight grant, brand, brand membership, project membership). Owner only; decide_setup_request calls it.';

-- The approver decides, in the centred window. A decline needs a note (spec). Returns the new status.
create or replace function public.decide_setup_request(p_request_id uuid, p_approve boolean, p_note text default null)
  returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.setup_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from public.setup_requests x where x.id = p_request_id for update;
  if me is null or not found or r.approver_id is distinct from me
     or not setup.approver_ok(me, r.kind, r.scope_id, r.person_id) then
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
         decision_note = v_note, decided_at = now()
   where id = r.id;
  -- The approver's own notification about it is done.
  update public.notifications set done_at = coalesce(done_at, now()), read_at = coalesce(read_at, now())
   where recipient_id = me and record_type = 'setup_request' and record_id = r.id and done_at is null;
  return case when p_approve then 'approved' else 'declined' end;
end $$;
comment on function public.decide_setup_request(uuid, boolean, text) is
  'P1-T21: the approver approves (setup.apply_request applies it at once) or declines (note required) a setup request. Who may decide is worked out from the kind and scope.';

revoke all on function setup.private_keys(), setup.strip_private(jsonb), setup.working_days_before(date, int),
  setup.uuid_of(jsonb), setup.request_kinds_for(public.app_role),
  setup.approver_for(public.setup_request_kind, uuid, uuid),
  setup.approver_ok(uuid, public.setup_request_kind, uuid, uuid),
  setup.request_label(public.setup_request_kind, uuid, public.member_role),
  setup.scope_fits(public.setup_request_kind, uuid), setup.check_item(text, boolean, boolean, text),
  setup.email_checks(text, uuid), setup.joiner_checks(public.joiner_setups), setup.tell_request(uuid),
  setup.private_row(jsonb), setup.apply_request(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.joiner_email_check(text, uuid), public.joiner_setup_checks(uuid),
  public.joiner_scope_options(), public.create_joiner(uuid, jsonb), public.decide_setup_request(uuid, boolean, text)
  from public, anon;
grant execute on function public.joiner_email_check(text, uuid), public.joiner_setup_checks(uuid),
  public.joiner_scope_options(), public.create_joiner(uuid, jsonb), public.decide_setup_request(uuid, boolean, text)
  to authenticated;
