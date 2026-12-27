-- P1-T20 (1 of 2): person setup automation (docs/02 F27, docs/04 §7, docs/09 §8 "What Create does").
-- The two alert rules joiner_not_signed_in and setup_incomplete are the second file,
-- 20261224300100_09_alert_rules_people.
--
-- What happens when a people row is written (a trigger on people runs setup.apply_role):
--
--   On INSERT, every person          the role profile's defaults: daily_update_required and
--                                    capacity_points_per_week, when the writer left the column at its
--                                    default (true, 20). Notification preferences and quiet hours need
--                                    no row: no row means the company default (delivery.setting_time,
--                                    the notification kinds' channels), so nothing is copied.
--   On INSERT of a joiner            (employment_status onboarding, the column default): the get-started
--                                    steps (role_profiles.get_started_steps), the joiner checklist
--                                    (role_profiles.joiner_items, each with an owner and a due date), the
--                                    access check (a checklist item for HR per problem found), the
--                                    manager's "X joins on <date>, set their first tasks" (new_joiner),
--                                    and the welcome (welcome, in-app and email) once the joining date is
--                                    at most 1 working day away; setup.send_due_welcomes() (pg_cron,
--                                    09:00 IST) sends the later ones.
--   On INSERT of anyone else         (an existing employee: active, on leave or on notice, as the seed and
--                                    a people.csv of current staff): defaults only. No joiner checklist
--                                    (docs/09 §8 Bulk: "not applicable: existing employee") and no
--                                    welcome or manager message. Their get-started steps are made at
--                                    their first sign-in (below).
--   On the first sign-in             (people.first_sign_in_at set by auth_hooks.record_sign_in): the
--                                    steps, if the person has none yet; every step's due date, counted in
--                                    the person's working days from the sign-in (role_profiles: "in
--                                    working days from first sign-in").
--   On a change of role, unit or department (set_person_role, HR, an import):
--                                    the post-holder rule (QA O-11, below); the new role's defaults where
--                                    the old role's were still in place; the new role's steps (steps of
--                                    the old role that the new one does not have stop counting); the new
--                                    role's own checklist items ("Set as department lead"); role_changed
--                                    to the person; role_changed to their manager with the open work to
--                                    hand over (public.handover_items, docs/02 F24); role_changed_at.
--   KPI scorecard                    nothing is copied: a person's scorecard is their role's
--                                    default_kpi_codes plus, for a Team Lead, their department's
--                                    scorecard (kpi_definitions.department_code), read live through
--                                    public.person_scorecard(person). It shows "tracking only" until
--                                    targets exist (kpi_targets). KPI history stays with the old role up
--                                    to the change date, because kpi_measurements are kept per person and
--                                    period and nothing here rewrites them.
--   Access                           nothing is granted: every policy reads people.role, unit_id,
--                                    department_id and manager_id live (docs/04 §7), so access moves in
--                                    the same transaction as the change.
--
-- Get-started steps tick themselves (F27 row 8): first_update when a daily update is submitted,
-- notifications when a push subscription is saved, policies when every assigned policy is
-- acknowledged (and at least one is). setup_completed_at follows the required steps.
--
-- Also in this file:
--   * QA P1-T04b O-11: a role change, or a department move, of someone who still leads a department or
--     heads a unit is refused (42501) until the post is handed on, whoever writes it (set_person_role
--     covered only Team Leads and unit heads; HR, the Head of Sales and the other leads were left
--     behind with departments.lead_person_id on the wrong person).
--   * P1-T19 I-5 / R2-L3: person_setup_steps.link_path has the same app-path check as
--     role_profiles.get_started_steps (19_home_page_check).
--   * role_profiles values written through the API (Admin, Role profiles) have the shape the setup
--     reads: steps, joiner items and KPI codes.
--   * person_setup_steps: the person changes only done_at (stamped by the database) and, on an optional
--     step, skipped_reason.
--   * P1-T15 security SEC-I1: private.send_update_reminders skips people who have never signed in
--     (people.auth_user_id is null); joiner_not_signed_in is the reminder for them.
--   * pg_cron: kiganto-setup-welcome joins private.schedule_kiganto_jobs() (the ninth job).
--
-- Changed outside this task's own objects (create or replace; nothing dropped):
--   private.send_update_reminders(timestamptz) (P1-T15 07_updates): one added condition.
--   private.schedule_kiganto_jobs() (P1-T15 07b, which is P1-T13's 14c plus one job): one added job.

-- =====================================================================================================
-- A. Schema setup
-- =====================================================================================================
-- Owner only, like alerts: not in the Data API schemas, no USAGE for anyone else. The callers are the
-- people triggers (run as the owner) and pg_cron.
create schema if not exists setup;
comment on schema setup is 'Person setup (P1-T20, docs/02 F27): setup.apply_role() and its helpers. Not exposed through the Data API.';
revoke all on schema setup from public;

-- =====================================================================================================
-- B. Helpers
-- =====================================================================================================
-- Role names as people read them (web/src/lib/enums.ts roleLabel), for notification text.
create or replace function setup.role_label(p_role public.app_role) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_role
    when 'founder' then 'Founder' when 'business_head' then 'Business Head'
    when 'digital_marketing_head' then 'Digital Marketing Head' when 'operations_head' then 'Operations Head'
    when 'sales_head' then 'Head of Sales' when 'sales_exec' then 'Sales executive'
    when 'sales_ops' then 'Sales Operations' when 'account_manager' then 'Account Manager'
    when 'team_lead' then 'Team Lead' when 'employee' then 'Employee' when 'hr' then 'HR'
    when 'talent' then 'Talent' when 'finance' then 'Finance' when 'portal_admin' then 'Portal Admin'
  end;
$$;

-- The same app-path rule as role_profiles_get_started_steps_check (19_home_page_check): one leading "/",
-- no scheme, backslash, space or control character, never "//" or "javascript:". Used to skip a bad
-- step instead of failing the people write; the table check below is the same expression inline.
create or replace function setup.is_app_path(p text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p ~ '^/[A-Za-z0-9._~&+,;=:@%?#/-]*$' and p !~ '//' and p !~* 'javascript:', false);
$$;

-- A number of working days from a role profile value: a whole number 0 to 60, else 0.
create or replace function setup.days_of(p jsonb) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(p) = 'number' and (p #>> '{}')::numeric between 0 and 60
              then floor((p #>> '{}')::numeric)::int else 0 end;
$$;

-- The person who holds a role, for a checklist owner or an alert owner: someone with access; the one
-- who leads a department first, then active before onboarding, then the longest serving. Never p_not.
create or replace function setup.holder(p_role public.app_role, p_not uuid default null) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.people p
  where p.role = p_role and p.id is distinct from p_not and auth_hooks.person_has_access(p.id)
  order by exists (select 1 from public.departments d where d.lead_person_id = p.id) desc,
           (p.employment_status = 'active') desc, p.joined_on nulls last, p.id
  limit 1;
$$;

-- Who owns a joiner checklist item (role_profiles.joiner_items[].owner, settings.joiner_tools[].owner):
--   manager    the person's manager
--   team_lead  the Team Lead who leads the person's department, else the person's manager
--   <role>     the holder of that role (setup.holder), e.g. hr, portal_admin, business_head, sales_ops
-- Never the person themself (then their manager). Null when nobody holds it: HR sees the item.
create or replace function setup.owner_for(p_code text, p_person uuid) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v uuid;
begin
  select * into p from public.people x where x.id = p_person;
  if not found then
    return null;
  end if;
  if p_code = 'manager' then
    v := p.manager_id;
  elsif p_code = 'team_lead' then
    select d.lead_person_id into v
    from public.departments d join public.people l on l.id = d.lead_person_id
    where d.id = p.department_id and l.role = 'team_lead' and auth_hooks.person_has_access(l.id);
    v := coalesce(v, p.manager_id);
  elsif p_code = any (enum_range(null::public.app_role)::text[]) then
    v := setup.holder(p_code::public.app_role, p.id);
  end if;
  if v = p.id then
    v := p.manager_id;
  end if;
  return v;
end $$;

-- A person's KPI scorecard (F27 row 6): the role's default_kpi_codes, plus for a Team Lead the
-- scorecard of their department (kpi_definitions with that role and department_code).
create or replace function setup.scorecard_codes(p_role public.app_role, p_department_id uuid)
  returns table (kpi_code text, source text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c, 'role'::text
  from public.role_profiles r, unnest(coalesce(r.default_kpi_codes, '{}'::text[])) c
  where r.role = p_role
  union
  select k.code, 'department'::text
  from public.kpi_definitions k join public.departments d on d.code = k.department_code
  where p_role = 'team_lead' and k.role = 'team_lead' and d.id = p_department_id;
$$;

-- The scorecard as people read it: codes, names and where each comes from, for a person the caller
-- may see the scorecard of (can_see_kpi_scope, as kpi_targets and kpi_measurements); empty otherwise.
create or replace function public.person_scorecard(p_person_id uuid)
  returns table (kpi_code text, name text, source text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.kpi_code, k.name, s.source
  from public.people p
  cross join lateral setup.scorecard_codes(p.role, p.department_id) s
  join public.kpi_definitions k on k.code = s.kpi_code
  where p.id = p_person_id and public.can_see_kpi_scope('person', p_person_id)
  order by s.source desc, s.kpi_code;
$$;
comment on function public.person_scorecard(uuid) is
  'P1-T20 (F27 row 6): the person''s KPI scorecard (role default_kpi_codes, plus the department scorecard for a Team Lead), for a viewer who may see it.';

-- One notification written by the setup (owner only). threads.notify is not used: it keeps only
-- recipients who can read the record it is about, and a person record is HR's content (docs/03 §1), so
-- the manager would be dropped; and the joiner has no login yet. These are about the recipient's own
-- setup or report, so they hold only names, roles, dates and counts. Skipped for the actor (as
-- notify) and for anyone without access.
create or replace function setup.tell(p_recipient uuid, p_kind text, p_title text, p_body text,
                                      p_link_path text, p_link_query text default null)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_priority public.notif_priority;
begin
  if p_recipient is null or p_recipient is not distinct from public.current_person_id()
     or not auth_hooks.person_has_access(p_recipient) then
    return 0;
  end if;
  select k.priority into v_priority from threads.notification_kinds() k where k.kind = p_kind;
  if v_priority is null then
    raise exception 'setup.tell: unknown notification kind %', p_kind;
  end if;
  insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query, actor_id, priority)
  values (p_recipient, p_kind, 'owner', left(p_title, 200), left(p_body, 280), coalesce(p_link_path, '/'),
          p_link_query, public.current_person_id(), v_priority);
  return 1;
end $$;

-- =====================================================================================================
-- C. Get-started steps and the joiner checklist
-- =====================================================================================================
-- Adds the role profile's steps the person does not have yet (person_id, step_code is unique). Due
-- dates count p_due_days working days of the person from p_base; null base: no due date yet (the
-- first sign-in sets them). Steps whose link_path is not an app path are skipped. Returns how many.
create or replace function setup.add_steps(p_person uuid, p_base date) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  insert into public.person_setup_steps (person_id, step_code, label, link_path, required, due_on)
  select p.id, s ->> 'code', left(coalesce(nullif(btrim(s ->> 'label'), ''), s ->> 'code'), 200), s ->> 'link_path',
         coalesce((s ->> 'required')::boolean, true),
         case when p_base is not null then work.add_working_days(p_base, setup.days_of(s -> 'due_working_days'), p.id) end
  from public.people p
  join public.role_profiles r on r.role = p.role
  cross join lateral jsonb_array_elements(case when jsonb_typeof(r.get_started_steps) = 'array'
                                               then r.get_started_steps else '[]'::jsonb end) s
  where p.id = p_person
    and jsonb_typeof(s) = 'object' and coalesce(s ->> 'code', '') ~ '^[a-z][a-z0-9_]{0,39}$'
    and setup.is_app_path(s ->> 'link_path')
    and coalesce(s ->> 'required', 'true') in ('true', 'false')
  on conflict (person_id, step_code) do nothing;
  get diagnostics n = row_count;
  perform setup.auto_tick(p_person, null);
  return n;
end $$;

-- Ticks the steps that tick themselves when their fact is true (one code, or all with null).
--   first_update   a submitted daily update exists
--   notifications  a live push subscription exists
--   policies       at least one policy is assigned and every one is acknowledged
create or replace function setup.auto_tick(p_person uuid, p_code text) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  update public.person_setup_steps s set done_at = now()
  where s.person_id = p_person and s.done_at is null and (p_code is null or s.step_code = p_code)
    and ((s.step_code = 'first_update'
          and exists (select 1 from public.daily_updates d where d.person_id = p_person and d.submitted_at is not null))
      or (s.step_code = 'notifications'
          and exists (select 1 from public.push_subscriptions x where x.person_id = p_person and x.expired_at is null))
      or (s.step_code = 'policies'
          and exists (select 1 from public.policy_acknowledgements a where a.person_id = p_person)
          and not exists (select 1 from public.policy_acknowledgements a
                          where a.person_id = p_person and a.acknowledged_at is null)));
  get diagnostics n = row_count;
  return n;
end $$;

-- The steps that only the database ticks (a person cannot tick them by hand).
create or replace function setup.fact_steps() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{first_update,policies}'::text[];
$$;

-- setup_completed_at: set when the person has steps and none of the required ones is open (open: not
-- done and not skipped), cleared when one is open again (a role change adds new ones).
create or replace function setup.refresh_completion(p_person uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.people p
  set setup_completed_at = case when c.done then coalesce(p.setup_completed_at, now()) end
  from (select exists (select 1 from public.person_setup_steps s where s.person_id = p_person)
               and not exists (select 1 from public.person_setup_steps s
                               where s.person_id = p_person and coalesce(s.required, true)
                                 and s.done_at is null and s.skipped_reason is null) as done) c
  where p.id = p_person
    and p.setup_completed_at is distinct from case when c.done then coalesce(p.setup_completed_at, now()) end;
$$;

-- Adds checklist items from a role profile's joiner_items (all of them, or one category), each with
-- its owner (setup.owner_for) and due date (working days from the joining date, else today). An item
-- the person already has (same text) is not added again. Returns how many.
create or replace function setup.add_joiner_items(p_person uuid, p_category text default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_base date;
begin
  select coalesce(p.joined_on, work.local_date(now())) into v_base from public.people p where p.id = p_person;
  insert into public.employee_onboarding_items (person_id, item, category, owner_id, due_on)
  select p.id, left(btrim(i ->> 'item'), 200),
         case when i ->> 'category' in ('hr', 'it', 'manager', 'role') then i ->> 'category' else 'hr' end,
         setup.owner_for(i ->> 'owner', p.id),
         work.add_working_days(v_base, setup.days_of(i -> 'due_working_days'))
  from public.people p
  join public.role_profiles r on r.role = p.role
  cross join lateral jsonb_array_elements(case when jsonb_typeof(r.joiner_items) = 'array'
                                               then r.joiner_items else '[]'::jsonb end) i
  where p.id = p_person and jsonb_typeof(i) = 'object' and coalesce(btrim(i ->> 'item'), '') <> ''
    and (p_category is null or i ->> 'category' = p_category)
    and not exists (select 1 from public.employee_onboarding_items e
                    where e.person_id = p.id and e.item = left(btrim(i ->> 'item'), 200));
  get diagnostics n = row_count;
  return n;
end $$;

-- The access check (F27 row 1, docs/09 §8 live checks) for one person: what would stop sign-in or the
-- role's normal reach. Access itself is never granted here (docs/04 §7).
create or replace function setup.access_problems(p_person uuid) returns text[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_remove(array[
    case when not exists (select 1 from public.allowed_email_domains d
                          where lower(d.domain) = split_part(lower(p.work_email::text), '@', 2))
              and not auth_hooks.is_test_address(p.work_email::text)
         then 'The work email''s domain is not allowed for Google sign-in' end,
    case when p.manager_id is null and p.role not in ('founder', 'business_head')
         then 'No manager is set' end,
    case when p.department_id is null and p.role in ('team_lead', 'employee')
         then 'No department is set' end], null), '{}'::text[])
  from public.people p where p.id = p_person;
$$;

-- =====================================================================================================
-- D. The welcome (F27 row 9: "A welcome email with the sign-in link"; docs/09 §8: 1 working day before
--    joining)
-- =====================================================================================================
-- Sends it to one joiner when it is due: not sent yet, access, a joiner checklist exists (a joiner, not
-- an existing employee: items other than the 'role' items a role change adds), and the joining date is not set, has passed, or is at most 1 of their working
-- days away. In-app now; the email follows the kind (welcome: email now) through dispatch.
create or replace function setup.send_welcome(p_person uuid, p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_today date := work.local_date(p_now);
  n int;
begin
  select * into p from public.people x where x.id = p_person for update;
  if not found or p.welcome_sent_at is not null or p.employment_status not in ('onboarding', 'active')
     or not auth_hooks.person_has_access(p.id)
     or not exists (select 1 from public.employee_onboarding_items e where e.person_id = p.id and e.category <> 'role')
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

-- The daily run (pg_cron kiganto-setup-welcome, 09:00 IST): every joiner whose welcome is due now.
create or replace function setup.send_due_welcomes(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int := 0;
  r record;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('setup.send_due_welcomes'));
  for r in
    select p.id from public.people p
    where p.welcome_sent_at is null and p.employment_status in ('onboarding', 'active')
      and exists (select 1 from public.employee_onboarding_items e where e.person_id = p.id and e.category <> 'role')
    order by p.id
  loop
    v_n := v_n + setup.send_welcome(r.id, p_now);
  end loop;
  return v_n;
end $$;
comment on function setup.send_due_welcomes(timestamptz) is
  'P1-T20: sends the welcome to every joiner whose joining date is at most 1 working day away. pg_cron kiganto-setup-welcome, 09:00 IST. Owner only.';

-- =====================================================================================================
-- E. Handover list (docs/02 F24, F27 "Role or department change")
-- =====================================================================================================
-- The person's open work as the caller can see it: open tasks they are assigned, open remarks they
-- own, open alerts they own, and brands they are a member of. Security invoker: every row comes through
-- the caller's own RLS, so nobody learns of work they cannot read. Callers: the person, their line, HR,
-- the Founder and the Business Head (can_see_person); anyone else gets nothing. The Handover page
-- (P4-T09) reads it; until then the manager's role_changed notification carries the counts.
create or replace function public.handover_items(p_person_id uuid)
  returns table (kind text, record_id uuid, label text, link_path text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select * from (
    select 'task'::text, t.id, t.key, '/tasks/' || t.key
    from public.tasks t
    where t.assignee_id = p_person_id and t.status not in ('approved', 'closed', 'cancelled')
    union all
    select 'remark', th.id, th.record_label, '/inbox'
    from public.threads th
    where th.assignee_id = p_person_id and th.status in ('open', 'answered', 'done_check', 'reopened')
    union all
    select 'alert', a.id, a.title, coalesce(a.link_path, '/')
    from public.alerts a
    where a.owner_id = p_person_id and a.state in ('open', 'acknowledged', 'snoozed')
    union all
    select 'brand', b.id, b.name, '/brands/' || b.slug
    from public.brand_members m join public.brands b on b.id = m.brand_id
    where m.person_id = p_person_id and m.to_date is null
  ) x (kind, record_id, label, link_path)
  where public.can_see_person(p_person_id)
  order by 1, 3;
$$;
comment on function public.handover_items(uuid) is
  'P1-T20 (F24, F27): a person''s open work (tasks, remarks they own, alerts they own, brands) as the caller sees it under RLS; for the person, their line, HR and the top.';

-- Counts for the manager's message, as the owner (counts only, no labels).
create or replace function setup.handover_counts(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select concat_ws(', ',
    case when c.tasks > 0 then c.tasks || case when c.tasks = 1 then ' task' else ' tasks' end end,
    case when c.remarks > 0 then c.remarks || case when c.remarks = 1 then ' remark' else ' remarks' end end,
    case when c.alerts > 0 then c.alerts || case when c.alerts = 1 then ' alert' else ' alerts' end end,
    case when c.brands > 0 then c.brands || case when c.brands = 1 then ' brand' else ' brands' end end)
  from (select
    (select count(*) from public.tasks t where t.assignee_id = p_person and t.status not in ('approved', 'closed', 'cancelled')) as tasks,
    (select count(*) from public.threads t where t.assignee_id = p_person and t.status in ('open', 'answered', 'done_check', 'reopened')) as remarks,
    (select count(*) from public.alerts a where a.owner_id = p_person and a.state in ('open', 'acknowledged', 'snoozed')) as alerts,
    (select count(*) from public.brand_members m where m.person_id = p_person and m.to_date is null) as brands) c;
$$;

-- =====================================================================================================
-- F. setup.apply_role
-- =====================================================================================================
-- p_event: 'insert' (a new people row) or 'change' (role, unit or department changed; p_old_* are the
-- values before). Returns what it did. Runs as the owner from the people trigger; nobody calls it
-- through the API.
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
    v_joiner := p.employment_status = 'onboarding';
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
    -- Steps of the old role that the new role does not have stop counting (kept, never deleted).
    update public.person_setup_steps s
    set required = false, skipped_reason = 'Not part of your new role'
    where s.person_id = p.id and s.done_at is null and s.skipped_reason is null
      and not exists (select 1 from public.role_profiles r, jsonb_array_elements(r.get_started_steps) x
                      where r.role = p.role and x ->> 'code' = s.step_code);
    -- The new role's steps, due from today (the change) once the person has signed in.
    v_steps := setup.add_steps(p.id, case when p.first_sign_in_at is not null then v_today end);
    -- Reach the new role needs that only others can give (docs/04 §7: "the role profile's joiner
    -- checklist reminds the right person to add them").
    if p.role is distinct from p_old_role then
      v_items := setup.add_joiner_items(p.id, 'role');
    end if;
    update public.people set role_changed_at = now()
    where id = p.id and role_changed_at is distinct from now();

    v_what := case
      when p.role is distinct from p_old_role then 'Your role is now ' || setup.role_label(p.role)
      when p.department_id is distinct from p_old_department then
        'Your department is now ' || coalesce((select d.name from public.departments d where d.id = p.department_id), 'none')
      else 'Your unit is now ' || coalesce((select u.name from public.business_units u where u.id = p.unit_id), 'none') end;
    v_told := v_told + setup.tell(p.id, 'role_changed', v_what,
      case when v_steps > 0 then 'New get-started steps are waiting on your home page.'
           else 'What you can open has changed with it.' end, '/');
    v_open := setup.handover_counts(p.id);
    v_told := v_told + setup.tell(p.manager_id, 'role_changed',
      v_name || case when p.role is distinct from p_old_role then ' is now ' || setup.role_label(p.role)
                     else ' moved' end || ': hand over their open work',
      case when coalesce(v_open, '') = '' then 'No open work to hand over.' else 'Open work: ' || v_open || '.' end,
      '/handover', 'person=' || p.id::text);
  end if;

  perform setup.refresh_completion(p.id);
  return jsonb_build_object('event', p_event, 'joiner', coalesce(v_joiner, false), 'steps_added', v_steps,
                            'items_added', v_items, 'notified', v_told, 'problems', to_jsonb(v_problems));
end $$;
comment on function setup.apply_role(uuid, text, public.app_role, uuid, uuid) is
  'P1-T20 (docs/02 F27): sets a person up from their role profile on insert (joiners: steps, checklist, access check, manager message, welcome) and on a role, unit or department change (steps, role items, role_changed, handover message). Owner only; the people trigger calls it.';

-- On the first sign-in: steps for someone who has none yet (an existing employee), and every step's
-- due date from the sign-in.
create or replace function setup.on_first_sign_in(p_person uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date;
begin
  select work.local_date(p.first_sign_in_at) into v_day from public.people p where p.id = p_person;
  if v_day is null then
    return;
  end if;
  perform setup.add_steps(p_person, v_day);
  update public.person_setup_steps s
  set due_on = work.add_working_days(v_day,
                 coalesce((select setup.days_of(x -> 'due_working_days')
                           from public.people p join public.role_profiles r on r.role = p.role,
                                jsonb_array_elements(r.get_started_steps) x
                           where p.id = p_person and x ->> 'code' = s.step_code limit 1), 0), p_person)
  where s.person_id = p_person and s.due_on is null;
  perform setup.refresh_completion(p_person);
end $$;

-- =====================================================================================================
-- G. The people triggers
-- =====================================================================================================
-- BEFORE (named to fire after guard_people and guard_people_self, so they see the caller's values):
--   * the post-holder rule (QA O-11), for every writer: a person who leads a department keeps their
--     role, and stays in that department, until departments.lead_person_id is handed on; a unit head
--     keeps their role until business_units.head_person_id is;
--   * the role profile's defaults on insert (a column left at its default takes the profile's value)
--     and on a role change (a value still equal to the old role's default takes the new one's).
create or replace function setup.before_person_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_new public.role_profiles;
  v_old public.role_profiles;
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

  if (new.role is distinct from old.role
      and (exists (select 1 from public.departments d where d.lead_person_id = new.id)
           or exists (select 1 from public.business_units b where b.head_person_id = new.id)))
     or (new.department_id is distinct from old.department_id
         and exists (select 1 from public.departments d
                     where d.lead_person_id = new.id and d.id is distinct from new.department_id)) then
    raise exception using errcode = '42501',
      message = 'people: hand the department or unit this person leads to someone else first (docs/04 §7)';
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
  'P1-T20: people BEFORE trigger: the post-holder rule for every department lead and unit head (QA P1-T04b O-11) and the role profile''s defaults.';

create or replace function setup.after_person_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform setup.apply_role(new.id, 'insert');
    return null;
  end if;
  if (new.role, new.unit_id, new.department_id) is distinct from (old.role, old.unit_id, old.department_id) then
    perform setup.apply_role(new.id, 'change', old.role, old.unit_id, old.department_id);
  end if;
  if old.first_sign_in_at is null and new.first_sign_in_at is not null then
    perform setup.on_first_sign_in(new.id);
  end if;
  return null;
end $$;
comment on function setup.after_person_write() is
  'P1-T20: people AFTER trigger: setup.apply_role on insert and on a role, unit or department change; steps and due dates at the first sign-in.';

revoke all on function setup.before_person_write(), setup.after_person_write() from public;
create trigger people_65_setup_rules before insert or update of role, unit_id, department_id on public.people
  for each row execute function setup.before_person_write();
create trigger people_70_apply_role after insert or update of role, unit_id, department_id, first_sign_in_at
  on public.people for each row execute function setup.after_person_write();

-- =====================================================================================================
-- H. person_setup_steps: what the person may change, completion, self-ticking steps
-- =====================================================================================================
-- P1-T19 I-5 / R2-L3: the same app-path rule as role_profiles_get_started_steps_check, inline.
alter table public.person_setup_steps add constraint person_setup_steps_link_path_check
  check (link_path ~ '^/[A-Za-z0-9._~&+,;=:@%?#/-]*$' and link_path !~ '//' and link_path !~* 'javascript:') not valid;
alter table public.person_setup_steps validate constraint person_setup_steps_link_path_check;

-- For API callers (the policy already limits updates to the person's own steps and refuses inserts):
-- only done_at and skipped_reason change. done_at is the database's time (a value sent is replaced;
-- once set it is not moved, only cleared); the steps in setup.fact_steps() tick themselves only. A
-- skip reason only on an optional step, 1 to 300 characters.
create or replace function private.guard_person_setup_step() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if (to_jsonb(new) - '{done_at,skipped_reason,updated_at,updated_by}'::text[])
     is distinct from (to_jsonb(old) - '{done_at,skipped_reason,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501',
      message = 'person_setup_steps: only done and the reason for skipping change; the steps come from the role profile';
  end if;
  if new.done_at is distinct from old.done_at and old.step_code in ('first_update', 'policies') then  -- setup.fact_steps()
    raise exception using errcode = '42501', message = 'This step ticks itself when it is done';
  end if;
  if new.done_at is not null and old.done_at is null then
    new.done_at := now();
  elsif new.done_at is not null then
    new.done_at := old.done_at;
  end if;
  if new.skipped_reason is distinct from old.skipped_reason then
    if coalesce(old.required, true) then
      raise exception using errcode = '42501', message = 'A required step cannot be skipped';
    end if;
    new.skipped_reason := nullif(btrim(new.skipped_reason), '');
    if length(new.skipped_reason) > 300 then
      raise exception using errcode = '22023', message = 'The reason for skipping is 300 characters at most';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_person_setup_step() from public, anon, authenticated;
create trigger person_setup_steps_20_guard before update on public.person_setup_steps
  for each row execute function private.guard_person_setup_step();

create or replace function setup.after_step_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform setup.refresh_completion(new.person_id);
  return null;
end $$;
revoke all on function setup.after_step_write() from public;
create trigger person_setup_steps_70_completion after insert or update of done_at, skipped_reason, required
  on public.person_setup_steps for each row execute function setup.after_step_write();

-- Self-ticking steps.
create or replace function setup.tick_from_fact() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'daily_updates' then
    if new.submitted_at is not null then
      perform setup.auto_tick(new.person_id, 'first_update');
    end if;
  elsif tg_table_name = 'push_subscriptions' then
    if new.expired_at is null then
      perform setup.auto_tick(new.person_id, 'notifications');
    end if;
  elsif tg_table_name = 'policy_acknowledgements' then
    perform setup.auto_tick(new.person_id, 'policies');
  end if;
  return null;
end $$;
revoke all on function setup.tick_from_fact() from public;
create trigger daily_updates_70_setup_tick after insert or update of submitted_at on public.daily_updates
  for each row execute function setup.tick_from_fact();
create trigger push_subscriptions_70_setup_tick after insert on public.push_subscriptions
  for each row execute function setup.tick_from_fact();
create trigger policy_acknowledgements_70_setup_tick after insert or update of acknowledged_at
  on public.policy_acknowledgements for each row execute function setup.tick_from_fact();

-- =====================================================================================================
-- I. role_profiles values written through the API (Admin, Role profiles)
-- =====================================================================================================
-- Who may change which column is P1-T04b's guard_columns (spec: home_page @admin; daily_update_required,
-- capacity_points_per_week and get_started_steps @founder/bh/hr; default_kpi_codes @founder/bh;
-- joiner_items @hr), which fires first (BEFORE triggers in name order). This checks the values:
--   get_started_steps  an array of at most 20 objects {code, label, link_path, required,
--                      due_working_days}: code a-z, 0-9 and _ (starting with a letter, at most 40), each
--                      code once; label 1 to 200 characters; link_path an app path (also the table check
--                      of 19_home_page_check); required true or false; due_working_days a whole number
--                      0 to 60;
--   joiner_items       an array of at most 30 objects {item, category, owner, due_working_days}: item 1
--                      to 200 characters; category hr, it, manager or role; owner manager, team_lead or
--                      a role; due_working_days a whole number 0 to 60;
--   default_kpi_codes  KPI codes that exist, each once;
--   capacity_points_per_week 0 to 200.
create or replace function private.check_role_profile_values() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  s jsonb;
  v_codes text[] := '{}';
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if jsonb_typeof(new.get_started_steps) is distinct from 'array' or jsonb_array_length(new.get_started_steps) > 20 then
    raise exception using errcode = '22023', message = 'Get-started steps: a list of at most 20 steps';
  end if;
  for s in select x from jsonb_array_elements(new.get_started_steps) x loop
    if jsonb_typeof(s) <> 'object'
       or coalesce(s ->> 'code', '') !~ '^[a-z][a-z0-9_]{0,39}$'
       or jsonb_typeof(s -> 'label') is distinct from 'string' or length(btrim(s ->> 'label')) not between 1 and 200
       or jsonb_typeof(s -> 'link_path') is distinct from 'string'
       or not (s ->> 'link_path' ~ '^/[A-Za-z0-9._~&+,;=:@%?#/-]*$' and s ->> 'link_path' !~ '//'
               and s ->> 'link_path' !~* 'javascript:')
       or jsonb_typeof(s -> 'required') is distinct from 'boolean'
       or jsonb_typeof(s -> 'due_working_days') is distinct from 'number'
       or (s ->> 'due_working_days')::numeric not between 0 and 60
       or (s ->> 'due_working_days')::numeric <> floor((s ->> 'due_working_days')::numeric) then
      raise exception using errcode = '22023',
        message = 'Get-started steps: each step needs a code (a-z, 0-9, _), a label, a page path starting with /, required yes or no, and due days 0 to 60';
    end if;
    if s ->> 'code' = any (v_codes) then
      raise exception using errcode = '22023', message = format('Get-started steps: the code %s is used twice', s ->> 'code');
    end if;
    v_codes := v_codes || (s ->> 'code');
  end loop;

  if jsonb_typeof(new.joiner_items) is distinct from 'array' or jsonb_array_length(new.joiner_items) > 30 then
    raise exception using errcode = '22023', message = 'Joiner checklist: a list of at most 30 items';
  end if;
  for s in select x from jsonb_array_elements(new.joiner_items) x loop
    if jsonb_typeof(s) <> 'object'
       or jsonb_typeof(s -> 'item') is distinct from 'string' or length(btrim(s ->> 'item')) not between 1 and 200
       or coalesce(s ->> 'category', '') not in ('hr', 'it', 'manager', 'role')
       or not (coalesce(s ->> 'owner', '') in ('manager', 'team_lead')
               or coalesce(s ->> 'owner', '') = any (enum_range(null::public.app_role)::text[]))
       or jsonb_typeof(s -> 'due_working_days') is distinct from 'number'
       or (s ->> 'due_working_days')::numeric not between 0 and 60
       or (s ->> 'due_working_days')::numeric <> floor((s ->> 'due_working_days')::numeric) then
      raise exception using errcode = '22023',
        message = 'Joiner checklist: each item needs a text, a category (hr, it, manager or role), an owner (manager, team_lead or a role) and due days 0 to 60';
    end if;
  end loop;

  if exists (select 1 from unnest(coalesce(new.default_kpi_codes, '{}'::text[])) c
             where c is null or not exists (select 1 from public.kpi_definitions k where k.code = c))
     or cardinality(coalesce(new.default_kpi_codes, '{}'::text[]))
        <> (select count(distinct c) from unnest(coalesce(new.default_kpi_codes, '{}'::text[])) c) then
    raise exception using errcode = '22023', message = 'KPIs: every code must be a KPI that exists, each once';
  end if;
  if new.capacity_points_per_week is not null and new.capacity_points_per_week not between 0 and 200 then
    raise exception using errcode = '22023', message = 'Capacity: 0 to 200 points a week';
  end if;
  return new;
end $$;
revoke all on function private.check_role_profile_values() from public, anon, authenticated;
create trigger role_profiles_30_check_values before update on public.role_profiles
  for each row execute function private.check_role_profile_values();

-- =====================================================================================================
-- J. Daily update reminders only for people who have signed in (P1-T15 security SEC-I1)
-- =====================================================================================================
-- P1-T15's text (20261223175000_07_updates section H), with one added condition: p.auth_user_id is not
-- null. Someone who has never signed in cannot act on an in-app reminder; joiner_not_signed_in (09)
-- tells HR about them instead.
create or replace function private.send_update_reminders(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date := work.local_date(p_now);
  v_n int := 0;
  r record;
begin
  if p_now is null or p_now < work.daily_update_reminder_at(v_day) or p_now >= work.daily_update_due(v_day) then
    return 0;
  end if;
  -- One sender at a time, so two overlapping runs cannot both send.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('private.send_update_reminders'));
  for r in
    select p.id
    from public.people p
    where p.daily_update_required
      and p.employment_status in ('active', 'onboarding', 'notice')
      and p.auth_user_id is not null
      and (p.joined_on is null or p.joined_on <= v_day)
      and work.local_date(p.created_at) <= v_day
      and auth_hooks.person_has_access(p.id)
      and work.daily_update_owed(v_day, p.id)
      and not exists (select 1 from public.daily_updates du
                      where du.person_id = p.id and du.work_date = v_day and du.submitted_at is not null)
      and not exists (select 1 from public.notifications n
                      where n.recipient_id = p.id and n.kind = 'daily_update_reminder'
                        and n.link_query = 'view=mine&date=' || v_day::text)
    order by p.id
  loop
    -- Written directly, not through threads.notify: notify keeps only recipients who can read the
    -- record a notification is about, and a reminder is about a day that may have no record yet (a
    -- person record is HR's content; the updates page leaves HR out, and HR files updates too). The
    -- recipient is the person themself and the title holds only the date, so nothing can leak. Priority
    -- and channels: the kind's (spec notification_kinds: low, in-app, can be muted).
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query, priority)
    select r.id, 'daily_update_reminder', 'owner',
           'Your daily update for ' || to_char(v_day, 'Dy DD Mon') || ' is not submitted', null,
           '/updates', 'view=mine&date=' || v_day::text, k.priority
    from threads.notification_kinds() k where k.kind = 'daily_update_reminder';
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function private.send_update_reminders(timestamptz) is
  'P1-T15: the daily update reminder (docs/02 F10): once per person per day, between settings.daily_update_reminder and the cut-off, for people who owe today''s update, have not submitted it and have signed in (P1-T20, SEC-I1). Owner only; pg_cron kiganto-daily-update-reminder (07b).';
revoke all on function private.send_update_reminders(timestamptz) from public, anon, authenticated, service_role;

-- =====================================================================================================
-- K. pg_cron: the welcome job
-- =====================================================================================================
-- The body is P1-T15's 07b (20261224002000_07b_update_reminder_cron.sql: P1-T13's 14c plus the daily
-- update reminder), with kiganto-setup-welcome added before the count: 03:30 UTC = 09:00 IST, daily.
-- Same rules: scheduled only when app.environment is staging or production.
create or replace function private.schedule_kiganto_jobs()
  returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') then
    raise exception 'kiganto cron jobs run only on staging or production (app.environment is %)', v_env
      using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-dispatch', '* * * * *', $j$select private.call_edge_function('dispatch')$j$);
  -- Every 15 minutes: the digest goes out at each person's digest time (default 09:00 IST, Q-40).
  perform cron.schedule('kiganto-digest', '*/15 * * * *', $j$select private.call_edge_function('digest')$j$);
  -- Hourly (docs/02): done-check remarks with no answer for 3 working days resolve (P1-T09).
  perform cron.schedule('kiganto-threads-auto-resolve', '7 * * * *', $j$select threads.auto_resolve()$j$);
  -- Hourly at :02 IST: ends the sessions of people who exited or whose exit_on passed at IST midnight
  -- (P1-T06 decision 5; P1-T06 security: the sweep frequency is this cron's).
  perform cron.schedule('kiganto-revoke-exited-sessions', '32 * * * *',
                        $j$select count(*) from public.revoke_exited_sessions()$j$);
  -- The alert engine (P1-T13, docs/03 §5): alerts.run(schedule) as the owner; nothing leaves the
  -- database, so no Vault secret is needed. pg_cron is UTC: 02:30, 03:30, 04:30 UTC = 08:00 to 10:00 IST.
  perform cron.schedule('kiganto-alerts-15m', '*/15 * * * *', $j$select alerts.run('15m')$j$);
  perform cron.schedule('kiganto-alerts-hourly', '5 * * * *', $j$select alerts.run('hourly')$j$);
  perform cron.schedule('kiganto-alerts-daily', '30 2,3,4 * * *', $j$select alerts.run('daily')$j$);
  -- The daily update reminder (P1-T15, docs/02 F10): every 15 minutes, 10:00 to 13:45 UTC (15:30 to
  -- 19:15 IST); the function sends once per person per day between settings.daily_update_reminder
  -- (18:00 IST) and the cut-off (19:00 IST).
  perform cron.schedule('kiganto-daily-update-reminder', '*/15 10-13 * * *',
                        $j$select private.send_update_reminders()$j$);
  -- The welcome (P1-T20, docs/02 F27): 09:00 IST daily, to joiners whose joining date is at most 1
  -- working day away. In-app; the email goes through dispatch.
  perform cron.schedule('kiganto-setup-welcome', '30 3 * * *', $j$select setup.send_due_welcomes()$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not installed here: kiganto cron jobs not scheduled';
  elsif v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    raise notice 'kiganto cron jobs not scheduled: app.environment is % (only staging or production run them). On staging: select private.schedule_kiganto_jobs();', v_env;
  end if;
end $$;

-- =====================================================================================================
-- L. Grants
-- =====================================================================================================
revoke all on function public.person_scorecard(uuid), public.handover_items(uuid) from public, anon;
grant execute on function public.person_scorecard(uuid), public.handover_items(uuid) to authenticated, service_role;
-- Everything in schema setup is the owner's (pg_cron and the triggers run as the owner).
revoke all on all functions in schema setup from public, anon, authenticated, service_role;
