-- P1-T20 round 2 (QA P1-T20 D-1, L-1, L-2, L-4, Info I-3; coordinator decisions 2026-12-24). Overrides
-- objects of 20261224300000_06_triggers_people.sql (create or replace; nothing dropped but the one
-- per-row trigger replaced by its statement-level form, section E). setup.apply_role keeps its
-- signature: (uuid, text, app_role, uuid, uuid) returns jsonb.
--
--   A. Who is a joiner (L-1): employment_status onboarding, or joined_on after today (IST), at insert;
--      afterwards also anyone who was sent the welcome. It no longer depends on role_profiles.joiner_items
--      (an empty checklist in a profile no longer turns a joiner into existing staff).
--   B. A role change undoes itself (D-1). On a role change:
--        * the new role's own steps that an earlier change set aside ("Not part of your new role") come
--          back, with the profile's required flag;
--        * open role items of the old role that the new role does not have are closed: done, with
--          "Not needed after the role change: " before the text (the checklist has no "not applicable"
--          column); a closed item that the new role has again is reopened;
--        * a correction (HR fixing a joiner's role before their first sign-in and before their first
--          day) also brings the corrected role's whole checklist, and sends no role_changed message and
--          no handover prompt: nothing has started.
--   C. The post-holder message in plain words (Info I-3): "<Name> leads <department>. ..."
--   D. role_profiles.default_kpi_codes is the Founder's and the Business Head's (L-2, spec @founder/bh):
--      one 'roles' row in private.column_guard_rules (P1-T07's body, with the row added).
--   E. Bulk cost (L-4): the completion refresh runs once per statement on person_setup_steps, not once
--      per step row, and apply_role no longer refreshes a second time; the checklist owners are found
--      once per owner code and the due dates once per day count, not once per item.

-- =====================================================================================================
-- A. Who is a joiner
-- =====================================================================================================
-- A person being set up as a new joiner: onboarding, or joining after p_today, or (once the welcome
-- went out) welcomed. Existing staff (the seed, a people.csv of current staff) are none of these.
create or replace function setup.is_joiner(p_person uuid, p_today date default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p.employment_status = 'onboarding'
           or p.joined_on > coalesce(p_today, work.local_date(now()))
           or p.welcome_sent_at is not null
    from public.people p where p.id = p_person), false);
$$;

-- The welcome: not sent yet, access, a joiner, and the joining date not set, passed, or at most 1 of
-- their working days away. The joiner test is A's (onboarding or joining after today), no longer "has a
-- checklist".
create or replace function setup.send_welcome(p_person uuid, p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_today date := work.local_date(p_now);
  n int;
begin
  select * into p from public.people x where x.id = p_person for update;
  if not found or p.welcome_sent_at is not null or p.employment_status not in ('onboarding', 'active')
     or not (p.employment_status = 'onboarding' or p.joined_on > v_today)
     or not auth_hooks.person_has_access(p.id)
     or (p.joined_on is not null and p.joined_on > v_today
         and work.working_days_between(v_today, p.joined_on, p.id) > 1) then
    return 0;
  end if;
  n := setup.tell(p.id, 'welcome', 'Welcome to Kiganto OS',
    'Sign in with your company Google account, ' || p.work_email::text
      || case when p.joined_on is not null and p.joined_on > v_today then ', from ' || to_char(p.joined_on, 'Dy DD Mon') else '' end
      || '. Your first steps are on your home page.',
    '/');
  if n > 0 then
    update public.people set welcome_sent_at = now() where id = p.id;
  end if;
  return n;
end $$;

create or replace function setup.send_due_welcomes(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int := 0;
  v_today date := work.local_date(p_now);
  r record;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('setup.send_due_welcomes'));
  for r in
    select p.id from public.people p
    where p.welcome_sent_at is null
      and (p.employment_status = 'onboarding' or (p.employment_status = 'active' and p.joined_on > v_today))
    order by p.id
  loop
    v_n := v_n + setup.send_welcome(r.id, p_now);
  end loop;
  return v_n;
end $$;
comment on function setup.send_due_welcomes(timestamptz) is
  'P1-T20: sends the welcome to every joiner (onboarding, or active and joining after today) whose joining date is at most 1 working day away. pg_cron kiganto-setup-welcome, 09:00 IST. Owner only.';

-- joiner_not_signed_in (L-1): a joiner is onboarding, or was welcomed (an active person inserted with a
-- later joining date gets the welcome before day one); no longer "has a checklist".
-- TODO(P5-T02): QA P1-T20 L-3. The ladder's team_lead is the lead of the joiner's department; for a joiner
-- who already leads it (a Team Lead or head joiner set as lead before day one) that is the joiner. The
-- engine has no per-alert target ("the record person's manager", or the unit head, else the Business
-- Head); the escalation targets are P5-T02's.
create or replace function alerts.rule_joiner_not_signed_in(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('joiner_not_signed_in:' || p.id)::text, 'person'::text, p.id, setup.holder('hr', p.id),
         alerts.rule_severity('joiner_not_signed_in'),
         'New joiner not signed in: ' || alerts.name_of(p.id),
         'Joined ' || alerts.day_text(p.joined_on) || ' and has not signed in yet. Check that their Google account exists and that they have the sign-in link.',
         '/people'::text, null::text, null::uuid, p.department_id
  from public.people p
  where (p.employment_status = 'onboarding' or (p.employment_status = 'active' and p.welcome_sent_at is not null))
    and p.first_sign_in_at is null
    and p.joined_on is not null
    and auth_hooks.person_has_access(p.id)
    and p_now >= alerts.people_due(p.joined_on, alerts.num('joiner_not_signed_in', 'working_days', 2)::int, p.id);
$$;

-- =====================================================================================================
-- B. The checklist on a role change
-- =====================================================================================================
create or replace function setup.closed_prefix() returns text
  language sql immutable set search_path = public, pg_temp as $$
  select 'Not needed after the role change: '::text;
$$;

-- Owners once per owner code (L-4): the same answers as setup.owner_for, one lookup per code.
create or replace function setup.add_joiner_items(p_person uuid, p_category text default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_base date;
begin
  select coalesce(p.joined_on, work.local_date(now())) into v_base from public.people p where p.id = p_person;
  with wanted as (
    select left(btrim(i ->> 'item'), 200) as item,
           case when i ->> 'category' in ('hr', 'it', 'manager', 'role') then i ->> 'category' else 'hr' end as category,
           coalesce(i ->> 'owner', '') as owner_code,
           setup.days_of(i -> 'due_working_days') as days
    from public.people p
    join public.role_profiles r on r.role = p.role
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.joiner_items) = 'array'
                                                 then r.joiner_items else '[]'::jsonb end) i
    where p.id = p_person and jsonb_typeof(i) = 'object' and coalesce(btrim(i ->> 'item'), '') <> ''
      and (p_category is null or i ->> 'category' = p_category)
  ), owners as materialized (
    select c.owner_code, setup.owner_for(c.owner_code, p_person) as owner_id
    from (select distinct owner_code from wanted) c
  ), days as materialized (
    select d.days, work.add_working_days(v_base, d.days) as due_on
    from (select distinct days from wanted) d
  )
  insert into public.employee_onboarding_items (person_id, item, category, owner_id, due_on)
  select p_person, w.item, w.category, o.owner_id, d.due_on
  from wanted w join owners o using (owner_code) join days d using (days)
  where not exists (select 1 from public.employee_onboarding_items e
                    where e.person_id = p_person and e.item = w.item);
  get diagnostics n = row_count;
  return n;
end $$;

-- Closes the open checklist items the person's (new) role does not have, and reopens closed ones it has
-- again. p_all: every category (a correction before day one), else role items only. "Fix before
-- joining" items (the access check) are never touched. Returns items closed + reopened.
create or replace function setup.sync_role_items(p_person uuid, p_all boolean) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_prefix text := setup.closed_prefix();
  n int;
  m int;
begin
  -- Reopen: a closed item whose text the new role's profile has again (and no open copy exists).
  update public.employee_onboarding_items e
  set item = substr(e.item, length(v_prefix) + 1), done_at = null
  where e.person_id = p_person and e.done_at is not null and left(e.item, length(v_prefix)) = v_prefix
    and (p_all or e.category = 'role')
    and substr(e.item, length(v_prefix) + 1) in (select left(btrim(i ->> 'item'), 200)
                                                 from public.people p join public.role_profiles r on r.role = p.role,
                                                      jsonb_array_elements(case when jsonb_typeof(r.joiner_items) = 'array'
                                                                                then r.joiner_items else '[]'::jsonb end) i
                                                 where p.id = p_person and jsonb_typeof(i) = 'object')
    and not exists (select 1 from public.employee_onboarding_items o
                    where o.person_id = p_person and o.item = substr(e.item, length(v_prefix) + 1));
  get diagnostics n = row_count;
  -- Close: an open item the new role's profile does not have.
  update public.employee_onboarding_items e
  set item = left(v_prefix || e.item, 200), done_at = now()
  where e.person_id = p_person and e.done_at is null
    and (p_all or e.category = 'role')
    and e.item not like 'Fix before joining: %'
    and left(e.item, length(v_prefix)) <> v_prefix
    and not exists (select 1
                    from public.people p join public.role_profiles r on r.role = p.role,
                         jsonb_array_elements(case when jsonb_typeof(r.joiner_items) = 'array'
                                                   then r.joiner_items else '[]'::jsonb end) i
                    where p.id = p_person and jsonb_typeof(i) = 'object'
                      and left(btrim(i ->> 'item'), 200) = e.item);
  get diagnostics m = row_count;
  return n + m;
end $$;

-- =====================================================================================================
-- setup.apply_role (same signature; the change branch rewritten, the insert branch with A's joiner test)
-- =====================================================================================================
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
    v_correction := v_joiner and p.first_sign_in_at is null and (p.joined_on is null or p.joined_on > v_today);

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
-- C. The post-holder rule, in plain words (Info I-3)
-- =====================================================================================================
create or replace function setup.before_person_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_new public.role_profiles;
  v_old public.role_profiles;
  v_post text;
begin
  select * into v_new from public.role_profiles r where r.role = new.role;
  if tg_op = 'INSERT' then
    if v_new.role is not null then
      if new.daily_update_required is not distinct from true then
        new.daily_update_required := coalesce(v_new.daily_update_required, true);
      end if;
      if new.capacity_points_per_week is not distinct from 20 then
        new.capacity_points_per_week := coalesce(v_new.capacity_points_per_week, 20);
      end if;
    end if;
    return new;
  end if;

  if new.role is distinct from old.role then
    select coalesce(
             (select 'the ' || d.name || ' department' from public.departments d
              where d.lead_person_id = new.id order by d.name limit 1),
             (select 'the ' || b.name || ' unit' from public.business_units b
              where b.head_person_id = new.id order by b.name limit 1))
      into v_post;
  end if;
  if v_post is null and new.department_id is distinct from old.department_id then
    select 'the ' || d.name || ' department' into v_post from public.departments d
    where d.lead_person_id = new.id and d.id is distinct from new.department_id order by d.name limit 1;
  end if;
  if v_post is not null then
    raise exception using errcode = '42501',
      message = format('%s leads %s. Hand that over to someone else first (the Founder or the Business Head sets the lead), then change their role or department.',
                       coalesce(new.display_name, new.full_name), v_post);
  end if;

  if new.role is distinct from old.role and v_new.role is not null then
    select * into v_old from public.role_profiles r where r.role = old.role;
    if new.daily_update_required is not distinct from old.daily_update_required
       and old.daily_update_required is not distinct from v_old.daily_update_required then
      new.daily_update_required := coalesce(v_new.daily_update_required, new.daily_update_required);
    end if;
    if new.capacity_points_per_week is not distinct from old.capacity_points_per_week
       and old.capacity_points_per_week is not distinct from v_old.capacity_points_per_week then
      new.capacity_points_per_week := coalesce(v_new.capacity_points_per_week, new.capacity_points_per_week);
    end if;
  end if;
  return new;
end $$;
comment on function setup.before_person_write() is
  'P1-T20: people BEFORE trigger: the post-holder rule for every department lead and unit head (QA P1-T04b O-11), in plain words, and the role profile''s defaults.';

-- =====================================================================================================
-- E. The completion refresh once per statement (L-4)
-- =====================================================================================================
-- Transition tables cannot be combined with a column list, so the update trigger fires on any update
-- and compares the three columns itself.
create or replace function setup.after_steps_statement() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  if tg_op = 'INSERT' then
    for r in select distinct n.person_id from new_steps n loop
      perform setup.refresh_completion(r.person_id);
    end loop;
  else
    for r in select distinct n.person_id
             from new_steps n join old_steps o on o.id = n.id
             where (n.done_at, n.skipped_reason, n.required) is distinct from (o.done_at, o.skipped_reason, o.required) loop
      perform setup.refresh_completion(r.person_id);
    end loop;
  end if;
  return null;
end $$;
revoke all on function setup.after_steps_statement() from public;
drop trigger person_setup_steps_70_completion on public.person_setup_steps;
create trigger person_setup_steps_70_completion_insert after insert on public.person_setup_steps
  referencing new table as new_steps for each statement execute function setup.after_steps_statement();
create trigger person_setup_steps_71_completion_update after update on public.person_setup_steps
  referencing old table as old_steps new table as new_steps for each statement execute function setup.after_steps_statement();

-- =====================================================================================================
-- D. role_profiles.default_kpi_codes is the Founder's and the Business Head's (L-2)
-- =====================================================================================================
-- P1-T07's body (20261224200000_07_hardening) with one row added after role_profiles' rows.
create or replace function private.column_guard_rules()
  returns table (table_name text, kind text, role text, columns text[], rule text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- brands (docs/04 §3 Brands: AM S W, Finance R; spec filled-by)
    ('brands', 'only', 'account_manager',
     array['slug', 'name', 'legal_name', 'status', 'health', 'health_reason', 'sector_id', 'industry', 'city',
           'website', 'gstin', 'client_since', 'drive_folder_url', 'review_cadence_months', 'notes'],
     'the Account Manager edits the brand''s own fields; kind and account_manager_id are the Head of Sales''s or the Business Head''s, the rest the system''s'),
    ('brands', 'only', 'finance', array['legal_name', 'gstin'],
     'Finance edits only the invoicing fields legal_name and gstin'),
    -- round 3 (QA O-1): the freshness of the health call is stamped (guard_stamp_health); the next review
    -- is computed from the last review meeting (spec @sys).
    ('brands', 'system', null, array['health_updated_at', 'next_review_on'],
     'health_updated_at is stamped when the health call changes and next_review_on is computed from the review meetings'),
    -- contracts (docs/04 §3 Contracts: Finance RW on its own columns; approval through approve_contract)
    ('contracts', 'only', 'finance', array['number', 'gst_rate', 'payment_terms_days'],
     'Finance edits only the contract number, GST rate and payment terms'),
    -- round 3 (QA O-3; decision 5, the spec tags decide): gst_rate and payment_terms_days are @finance.
    ('contracts', 'roles', 'finance', array['gst_rate', 'payment_terms_days'],
     'the GST rate and payment terms are Finance''s'),
    ('contracts', 'system', null, array['approved_by'],
     'the commercial approval is recorded by approve_contract() (Founder or Business Head)'),
    -- proposals (P1-T03 H1; approval through approve_proposal; status rules in guard_proposals)
    ('proposals', 'system', null, array['approved_at', 'approver_id'],
     'the pricing approval is recorded by approve_proposal() (Founder, Business Head or Head of Sales)'),
    ('proposals', 'frozen', null, array['prepared_by'],
     'the preparer is fixed when the proposal is filed (P1-T03 H1)'),
    -- departments (spec: daily_update_fields filled by the Team Lead)
    ('departments', 'only', 'team_lead', array['daily_update_fields'],
     'a Team Lead edits only their department''s daily update fields'),
    -- imports (P1-T04 security R2-L3: the worker's columns)
    ('imports', 'system', null, array['rows_total', 'rows_ok', 'rows_error', 'errors', 'applied_at'],
     'the import worker writes the counts, errors and applied time'),
    ('imports', 'frozen', null, array['sheet', 'file_name'],
     'an upload keeps its sheet and file; cancel it and upload again'),
    -- setup requests (P1-T04 security L-7; round 3 O-1: joiner_setup_id @sys)
    ('setup_requests', 'frozen', null, array['person_id', 'kind', 'scope_id', 'approver_id'],
     'a setup request keeps its person, kind, scope and approver; cancel it and ask again'),
    ('setup_requests', 'system', null, array['joiner_setup_id'],
     'the joiner setup a request came from is recorded by the setup panel''s Create (spec @sys)'),
    -- candidates (P1-T04 security L-6: the hiring Team Lead cannot overwrite the email it cannot read;
    -- round 3 O-1: stage_at stamped by guard_stamp_stage)
    ('candidates', 'only', 'team_lead', array['stage'],
     'a hiring Team Lead moves only the candidate''s stage; the details are Talent''s and HR''s'),
    ('candidates', 'system', null, array['stage_at'], 'stage_at is stamped when the stage moves'),
    -- saved_views (spec: shared @tl)
    ('saved_views', 'roles', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    ('saved_views', 'unset', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    -- meetings (spec: organizer_id @sys; the kind is set by the organiser, the only one meetings_update
    -- lets write once the organiser cannot be re-pointed; round 3: the calendar's columns)
    ('meetings', 'frozen', null, array['organizer_id'],
     'the organiser is fixed when the meeting is booked (only the organiser changes its kind and details)'),
    ('meetings', 'system', null, array['gcal_event_id', 'meet_url'],
     'the calendar event and its Meet link are written by the Google Calendar sync'),
    ('meeting_participants', 'frozen', null, array['response'], 'the response is synced from Google Calendar'),
    -- decisions (spec: owner_id and decided_at @sys; status and decision @founder/bh; decider_id and
    -- decided_at in guard_decisions, status on insert in decisions_insert)
    ('decisions', 'frozen', null, array['owner_id'], 'the person who raised the decision is fixed'),
    ('decisions', 'roles', 'founder,business_head', array['status', 'decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'unset', 'founder,business_head', array['decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'system', null, array['decided_at'], 'decided_at is stamped when the decision is made'),
    -- budget_plans (spec: approved_by @dmh/am)
    ('budget_plans', 'roles', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    ('budget_plans', 'unset', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    -- content_items (spec filled-by; round 3: qc_passed_at stamped, I-3 insert rules in guard_content_items)
    ('content_items', 'roles', 'team_lead', array['owner_id', 'designer_id', 'qc_passed_by', 'publish_correct'],
     'the Team Lead assigns the owner and designer, passes QC and marks a wrong post'),
    ('content_items', 'unset', 'team_lead', array['designer_id', 'qc_passed_by'],
     'the Team Lead names the designer and passes QC'),
    ('content_items', 'roles', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'unset', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'system', null, array['reach', 'engagements', 'qc_passed_at'],
     'reach and engagements are synced from Meta; qc_passed_at is stamped when QC is passed'),
    -- campaign_creators (spec filled-by)
    ('campaign_creators', 'roles', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    ('campaign_creators', 'unset', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    -- round 3 (D-4): the AM's billing columns (spec: invoices brand_id, contract_id, kind, period_month,
    -- status, sent_on @am; every payment column @finance or the CRM sync)
    ('invoices', 'only', 'account_manager', array['brand_id', 'contract_id', 'kind', 'period_month', 'status', 'sent_on'],
     'the Account Manager edits only the invoice''s brand, contract, kind, month, status and sent date; the amounts are Finance''s'),
    ('invoices', 'system', null, array['external_id'], 'the Finance Invoice id is written by the CRM sync'),
    ('payments', 'writers', 'finance', array['*'],
     'payments are recorded by Finance (or the CRM sync), never by the Account Manager'),
    -- round 3 (D-4): the SOW AM's monthly_deliverables columns (spec: the row @sys; delivered_qty
    -- @sys/tl and note @tl)
    ('monthly_deliverables', 'system', null, array['brand_id', 'sow_item_id', 'month', 'planned_qty'],
     'the monthly job files the line, its month and its planned quantity'),
    ('monthly_deliverables', 'roles', 'team_lead', array['delivered_qty', 'note'],
     'the Team Lead corrects the delivered quantity and explains a shortfall'),
    -- round 3 (D-4): role_profiles.home_page is the Portal Admin's (spec @admin); the role is the key.
    ('role_profiles', 'only', 'portal_admin', array['home_page'], 'the Portal Admin edits only the home page layout'),
    ('role_profiles', 'roles', 'portal_admin', array['home_page'], 'the home page layout is the Portal Admin''s'),
    ('role_profiles', 'frozen', null, array['role'], 'one row per role'),
    -- P1-T20 round 2 (QA P1-T20 L-2; spec @founder/bh): the KPIs a role is measured on are the Founder's
    -- and the Business Head's; HR edits the steps and checklists (docs/02 F27).
    ('role_profiles', 'roles', 'founder,business_head', array['default_kpi_codes'],
     'the KPIs on a role''s scorecard are chosen by the Founder or the Business Head'),
    -- round 3 (D-4): synced rows keep their synced columns; people change only the local fields
    ('ad_accounts', 'system', null, array['last_synced_at', 'last_error'], 'written by the platform sync'),
    ('ad_accounts', 'frozen', null, array['name', 'currency', 'connection_status'],
     'synced from the platform (connecting an account is approved by its own RPC)'),
    ('ad_campaigns', 'only', '*', array['planned_launch_on', 'priority'],
     'a synced campaign: people set only the planned launch date and the priority'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): priority is @tl.
    ('ad_campaigns', 'roles', 'team_lead', array['priority'],
     'only the Team Lead marks a priority campaign (for the tracking checks)'),
    ('ad_creatives', 'only', '*', array['studio_item_id'],
     'a synced creative: people only link the studio item it was made from'),
    ('social_accounts', 'system', null, array['last_synced_at'], 'written by the platform sync'),
    ('social_accounts', 'frozen', null, array['external_id', 'connection_status'], 'synced from the platform'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): current_position is @integ.gsc/emp, so a person
    -- who edits the keyword may type a position by hand (a site without Search Console); the freshness
    -- date stays the sync's.
    ('seo_keywords', 'system', null, array['last_checked_on'], 'written by the Search Console sync'),
    ('competitor_snapshots', 'frozen', null, array['captured_on', 'active_ads_meta', 'active_ads_google'],
     'a snapshot keeps its date and the ad library counts; take a new snapshot')
$$;
comment on function private.column_guard_rules() is
  'P1-T04b, P1-T07, P1-T20: the column limits by table and role (only / frozen / system / roles / unset / writers), read by private.guard_columns.';
revoke all on function private.column_guard_rules() from public, anon, authenticated;
grant execute on function private.column_guard_rules() to authenticated;

-- The spec tag of joiner_items follows docs/02 F27 (the Founder, the Business Head or HR edit the checklists).
comment on column public.role_profiles.joiner_items is '[{item, category, owner, due_working_days}] for HR, IT and the manager [filled by: founder, bh, hr]';

-- Everything in schema setup is the owner's.
revoke all on all functions in schema setup from public, anon, authenticated, service_role;
