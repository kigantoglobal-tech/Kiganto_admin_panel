-- P4-T09 (1 of 2): changing a person's role, place and manager, and setting or undoing a last working day
-- (docs/02 F1, F24, F27; docs/04 §1, §7; docs/09 /admin/people-roles). The Handover page is the second file,
-- 20261226090500_32_handover.
--
-- Until now the Founder and the Business Head could change a role (set_person_role, P1-T04b) but had no way to
-- write a person's unit, department, manager or last day: people_update lets in HR, the person and a Team Lead.
-- The functions here give them that, one check for everyone, and keep every older rule: guard_people's rules, the
-- post-holder rule and setup.apply_role (steps, checklist, messages) still hold for the same write.
--
--   public.change_person_place(...)    role, unit, department and manager together
--   public.set_person_exit(...)        the last working day, "has left", and taking either back
--   public.grant_remit(...)            a unit or department for an Operations Head to oversee (docs/04 §1, §7)
--   public.person_changes(person)      who changed what, and when
--   trigger people_50_last_holder      the last Founder and the last Portal Admin stay
--   trigger people_51_return           an exit in a post HR may not give is taken back by the Business Head or the Founder
--   trigger people_52_no_circle        nobody ends up below themselves
--   triggers people_61, 62_remit_ends  units and departments to oversee end with the Operations Head role, and with an exit
--
-- Who (docs/04 §1 and §7. TODO(user question, 2026-12-26): docs/09 lists the Portal Admin for this page, but docs/04
-- gives that role no right to change people, so it reads the page and changes nothing):
--   Founder         everyone but themselves
--   Business Head   everyone below the Founder and the Business Head, but themselves
--   HR              the same people as the Business Head, with P1-T03's limits: roles only between employee, sales
--                   executive and talent; the manager only of those three, and only someone with a managing post who
--                   is not the HR person or below them; never a Team Lead's department or a unit head's unit; an exit
--                   is taken back only for those three roles

-- =====================================================================================================
-- A. The last Founder and the last Portal Admin
-- =====================================================================================================
-- For everything a signed-in person starts, whichever function or form it comes through. The lock makes two
-- Founders who take the role from each other at the same moment wait for one another; the second then finds
-- nobody left and is refused.
create or replace function private.keep_last_holder() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated'
     or old.role not in ('founder', 'portal_admin')
     or not auth_hooks.person_has_access(old.id)
     or not (new.role is distinct from old.role
             or new.employment_status = 'exited'
             or (new.exit_on is not null and new.exit_on is distinct from old.exit_on)) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kiganto.last_holder.' || old.role));
  if not exists (select 1 from public.people p
                 where p.role = old.role and p.id <> old.id and p.auth_user_id is not null
                   and auth_hooks.person_has_access(p.id)
                   and not exists (select 1 from auth.users u where u.id = p.auth_user_id and u.banned_until > now())
                   and (p.exit_on is null
                        or (new.role is not distinct from old.role and new.employment_status <> 'exited'
                            and p.exit_on > new.exit_on))) then
    raise exception using errcode = '42501',
      message = format('%s is the only %s who can sign in. Give someone else that role first, and let them sign in once',
                       coalesce(old.display_name, old.full_name), setup.role_label(old.role));
  end if;
  return new;
end $$;
comment on function private.keep_last_holder() is
  'P4-T09: nobody signed in takes the role or the access of the last Founder or the last Portal Admin who can sign in.';
revoke all on function private.keep_last_holder() from public, anon, authenticated;
create trigger people_50_last_holder before update of role, employment_status, exit_on on public.people
  for each row execute function private.keep_last_holder();

-- Someone who has lost access comes back with everything their post gives. HR may give employee, sales executive and
-- talent only (docs/04 §7), so for any other role the Business Head or the Founder takes an exit back, whichever
-- way it is tried.
create or replace function private.guard_return() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if coalesce(pg_catalog.current_setting('role', true), '') = 'authenticated'
     and (old.employment_status = 'exited' or old.exit_on < v_today)
     and new.employment_status <> 'exited' and (new.exit_on is null or new.exit_on >= v_today)
     and not (new.role = any ('{employee,sales_exec,talent}'::public.app_role[])) and not public.is_top() then
    raise exception using errcode = '42501',
      message = format('Only the Business Head or the Founder brings back someone who is %s', setup.role_label(new.role));
  end if;
  return new;
end $$;
comment on function private.guard_return() is
  'P4-T09 (docs/04 §7): someone who lost access comes back as anything but employee, sales executive or talent only through the Business Head or the Founder.';
revoke all on function private.guard_return() from public, anon, authenticated;
create trigger people_51_return before update of role, employment_status, exit_on on public.people
  for each row execute function private.guard_return();

-- Nobody ends up below themselves, whichever way a manager is written. One change of managers at a time: two that are
-- harmless alone could close a circle together. Whoever locks people as well takes this lock first.
create or replace function private.lock_managers() returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kiganto.managers'));
$$;
create or replace function private.guard_circle() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' or new.manager_id is null then
    return new;
  end if;
  perform private.lock_managers();
  if exists (with recursive up (id) as (
               select new.manager_id
               union
               select p.manager_id from up join public.people p on p.id = up.id where p.manager_id is not null)
             select 1 from up where up.id = new.id) then
    raise exception using errcode = '42501',
      message = case when new.manager_id = new.id then 'Nobody reports to themselves'
                     else alerts.name_of(new.manager_id) || ' reports to ' || coalesce(new.display_name, new.full_name)
                          || ', so it cannot be the other way round' end;
  end if;
  return new;
end $$;
comment on function private.guard_circle() is
  'P4-T09: a signed-in person''s change of a manager never makes a circle; two at the same moment wait for each other.';
revoke all on function private.lock_managers(), private.guard_circle() from public, anon, authenticated;
create trigger people_52_no_circle before update of manager_id on public.people
  for each row when (new.manager_id is distinct from old.manager_id) execute function private.guard_circle();

-- What an Operations Head oversees is their remit, not the person's (docs/04 §1): it ends with the role, whoever
-- changes it, and with an exit, at the latest when the person comes back. Brand and project access came from the
-- person's own request and stays until it is ended.
create or replace function access.end_remit_with_role() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if new.role is not distinct from old.role
     and (new.employment_status = 'exited' or coalesce(new.exit_on < v_today, false))
         = (old.employment_status = 'exited' or coalesce(old.exit_on < v_today, false)) then
    return null;   -- neither the role nor the access changed
  end if;
  update public.access_grants set expires_at = now()
   where person_id = new.id and scope_type in ('unit', 'department') and (expires_at is null or expires_at > now());
  return null;
end $$;
comment on function access.end_remit_with_role() is
  'P4-T09: units and departments to oversee end when someone stops being Operations Head, leaves or comes back.';
revoke all on function access.end_remit_with_role() from public, anon, authenticated;
create trigger people_61_remit_ends after update of role on public.people
  for each row when (old.role = 'operations_head' and new.role is distinct from old.role)
  execute function access.end_remit_with_role();
create trigger people_62_remit_ends after update of employment_status, exit_on on public.people
  for each row execute function access.end_remit_with_role();

-- =====================================================================================================
-- B. Role, unit, department and manager
-- =====================================================================================================
-- May the caller change this person at all? Null when they may, else why not.
create or replace function private.person_change_refusal(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when me.id is null or p.id is null then 'You cannot change this person'
    when p.id = me.id then 'Nobody changes their own role, department, manager or last day'
    when me.role = 'founder' then null
    when me.role in ('business_head', 'hr') and p.role in ('founder', 'business_head')
      then 'Only the Founder changes the Founder''s or the Business Head''s record'
    when me.role in ('business_head', 'hr') then null
    else 'Only the Founder, the Business Head or HR changes people' end
  from (select 1) one
  left join private.me() me on true
  left join public.people p on p.id = p_person;
$$;
comment on function private.person_change_refusal(uuid) is
  'P4-T09 (docs/04 §7): null when the caller may change this person, else the reason in plain words.';

-- The rules for the place someone would have after a change (docs/04 §7): null when it is allowed. The same
-- rules guard_people applies to HR's direct writes, for every caller, plus: a department belongs to its unit,
-- the manager works here, and nobody ends up reporting to someone below them.
create or replace function private.person_place_refusal(p_person uuid, p_role public.app_role, p_unit uuid,
                                                        p_department uuid, p_manager uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  my public.app_role := public.my_role();
  basic constant public.app_role[] := '{employee,sales_exec,talent}';
  p public.people;
  v_moved boolean;
  v_why text := private.person_change_refusal(p_person);
begin
  if v_why is not null then
    return v_why;
  end if;
  select * into p from public.people x where x.id = p_person;
  v_moved := (p_role, p_unit, p_department) is distinct from (p.role, p.unit_id, p.department_id);

  if p_role is distinct from p.role then
    if my = 'business_head' and p_role in ('founder', 'business_head') then
      return 'Only the Founder makes someone Founder or Business Head';
    end if;
    if my = 'hr' and not (p_role = any (basic) and p.role = any (basic)) then
      return 'HR changes roles only between employee, sales executive and talent. The Business Head or the Founder does the others';
    end if;
  end if;
  if my = 'hr' then
    if p_department is distinct from p.department_id and 'team_lead' in (p.role, p_role) then
      return 'The Business Head or the Founder moves a Team Lead to another department';
    end if;
    if p_unit is distinct from p.unit_id
       and (p.role in ('digital_marketing_head', 'operations_head') or p_role in ('digital_marketing_head', 'operations_head')) then
      return 'The Business Head or the Founder moves the head of a unit';
    end if;
  end if;
  if v_moved then
    if not exists (select 1 from public.business_units u where u.id = p_unit) then
      return 'Choose a unit';
    end if;
    if p_department is not null
       and not exists (select 1 from public.departments d where d.id = p_department and d.unit_id = p_unit) then
      return 'That department is not in that unit';
    end if;
    if p_department is null and p_role in ('team_lead', 'employee') then
      return 'A Team Lead and an employee need a department';
    end if;
  end if;

  if p_manager is null then
    if p_role not in ('founder', 'business_head') and p.employment_status <> 'onboarding'
       and (p.manager_id is not null or v_moved) then
      return 'Everyone below the Founder and the Business Head has a manager';
    end if;
  elsif p_manager is distinct from p.manager_id then
    if p_manager = p_person then
      return 'Nobody reports to themselves';
    end if;
    if not auth_hooks.person_has_access(p_manager) then
      return alerts.name_of(p_manager) || ' no longer works here, so nobody can report to them';
    end if;
    if exists (select 1 from public.people m where m.id = p_manager and m.role = 'portal_admin') then
      return 'The Portal Admin manages nobody';
    end if;
    if private.is_above(p_person, p_manager) then
      return alerts.name_of(p_manager) || ' reports to ' || alerts.name_of(p_person) || ', so it cannot be the other way round';
    end if;
    if my = 'hr' then
      if not (p_role = any (basic) and p.role = any (basic)) then
        return 'HR changes the manager of an employee, a sales executive or talent. The Business Head or the Founder does the others';
      end if;
      if public.in_line_of(p_manager)
         or not exists (select 1 from public.people m
                        where m.id = p_manager
                          and m.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head',
                                         'sales_head', 'team_lead')) then
        return 'HR chooses a Team Lead or someone above as the manager, never themselves or someone below them';
      end if;
    end if;
  end if;
  return null;
end $$;
comment on function private.person_place_refusal(uuid, public.app_role, uuid, uuid, uuid) is
  'P4-T09 (docs/04 §7): null when the caller may give this person this role, unit, department and manager, else the reason in plain words.';

-- p_was: the four values the form was filled with. A field the caller did not change is left as it is now; one
-- they changed must still hold what they saw, so an old form never undoes someone else's change.
create or replace function public.change_person_place(p_person_id uuid, p_role public.app_role, p_unit_id uuid,
                                                      p_department_id uuid, p_manager_id uuid, p_was jsonb)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_new jsonb := jsonb_build_object('role', p_role, 'unit_id', p_unit_id, 'department_id', p_department_id,
                                    'manager_id', p_manager_id);
  v_now jsonb;
  v_to jsonb;
  v_why text := private.person_change_refusal(p_person_id);
  v_open text;
begin
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  if p_role is null or jsonb_typeof(p_was) is distinct from 'object'
     or not (p_was ?& array['role', 'unit_id', 'department_id', 'manager_id']) then
    raise exception using errcode = '22023', message = 'Open the page again';
  end if;
  perform private.lock_managers();
  select * into p from public.people x where x.id = p_person_id for update;
  perform 1 from public.people x where x.id = p_manager_id for share;   -- not on their way out at this moment
  -- The caller may have lost the right while waiting for the row.
  v_why := private.person_change_refusal(p_person_id);
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  v_now := jsonb_build_object('role', p.role, 'unit_id', p.unit_id, 'department_id', p.department_id, 'manager_id', p.manager_id);
  if exists (select 1 from jsonb_object_keys(v_new) k
             where v_new ->> k is distinct from p_was ->> k and v_now ->> k is distinct from p_was ->> k) then
    raise exception using errcode = 'P0001', detail = 'stale',
      message = 'Someone changed this person since you opened the page. Load the new values and look again';
  end if;
  select jsonb_object_agg(k, case when v_new ->> k is distinct from p_was ->> k then v_new -> k else v_now -> k end)
    into v_to from jsonb_object_keys(v_new) k;
  if v_to = v_now then
    return v_now || '{"changed": false}';
  end if;

  v_why := private.person_place_refusal(p.id, (v_to ->> 'role')::public.app_role, (v_to ->> 'unit_id')::uuid,
                                        (v_to ->> 'department_id')::uuid, (v_to ->> 'manager_id')::uuid);
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  update public.people
     set role = (v_to ->> 'role')::public.app_role, unit_id = (v_to ->> 'unit_id')::uuid,
         department_id = (v_to ->> 'department_id')::uuid, manager_id = (v_to ->> 'manager_id')::uuid
   where id = p.id;

  -- setup.apply_role asks the manager they have now to hand over the open work. The one before may lead the
  -- department the work belongs to, so they are asked too.
  if (v_to - 'manager_id') <> (v_now - 'manager_id') and v_to -> 'manager_id' <> v_now -> 'manager_id'
     and p.employment_status <> 'exited' then
    v_open := setup.handover_counts(p.id);
    if v_open <> '' then
      perform setup.tell(p.manager_id, 'role_changed',
        coalesce(p.display_name, p.full_name) || ' moved: hand over their open work', 'Open work: ' || v_open || '.',
        '/handover', 'person=' || p.id::text);
    end if;
  end if;
  return v_to || '{"changed": true}';
end $$;
comment on function public.change_person_place(uuid, public.app_role, uuid, uuid, uuid, jsonb) is
  'P4-T09 (docs/04 §7): the Founder, the Business Head or HR changes a person''s role, unit, department and manager in one go; never their own. p_was holds the values the form was filled with.';

-- =====================================================================================================
-- C. The last working day
-- =====================================================================================================
-- A ban set by an exit (100 years, auth_hooks.end_sessions) is lifted when the exit is taken back. Whatever is
-- left of the old sessions ends first, so none of them comes back to life. A shorter ban is somebody else's
-- decision and stays.
create or replace function auth_hooks.lift_exit_ban(p_user uuid) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_user is null then
    return;
  end if;
  perform auth_hooks.end_sessions(p_user, false);
  update auth.users u set banned_until = null
   where u.id = p_user and u.banned_until > now() + interval '50 years';
end $$;
comment on function auth_hooks.lift_exit_ban(uuid) is
  'P4-T09: ends what is left of an auth user''s sessions and lifts the ban an exit set (never a shorter one). Owner only.';
revoke all on function auth_hooks.lift_exit_ban(uuid) from public, anon, authenticated, service_role;

-- p_exit_on  p_left
-- a day      false   the last working day, today or later: access ends at midnight after it (F1). "Active" becomes "notice".
-- a day      true    has left, that day or earlier: access ends now, and the account is closed (P1-T06's trigger).
-- null       true    has left today.
-- null       false   taken back: works here (again).
-- Open work never blocks an exit: access must be able to end at once. The caller is told what is still with the
-- person and confirms it (p_confirmed), and the manager is asked to hand it over.
create or replace function public.set_person_exit(p_person_id uuid, p_exit_on date, p_left boolean,
                                                  p_confirmed boolean, p_was jsonb)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_today date := work.local_date(now());
  v_exit date := case when p_left then coalesce(p_exit_on, work.local_date(now())) else p_exit_on end;
  v_status public.employment_status;
  v_name text;
  v_open text := '';
  v_banned boolean;
  v_why text := private.person_change_refusal(p_person_id);
begin
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  if p_left is null or jsonb_typeof(p_was) is distinct from 'object' or not (p_was ?& array['exit_on', 'employment_status']) then
    raise exception using errcode = '22023', message = 'Open the page again';
  end if;
  select * into p from public.people x where x.id = p_person_id for update;
  v_why := private.person_change_refusal(p_person_id);
  if v_why is not null then
    raise exception using errcode = '42501', message = v_why;
  end if;
  if p.exit_on::text is distinct from p_was ->> 'exit_on'
     or p.employment_status::text is distinct from p_was ->> 'employment_status' then
    raise exception using errcode = 'P0001', detail = 'stale',
      message = 'Someone changed this person since you opened the page. Load the new values and look again';
  end if;
  v_name := coalesce(p.display_name, p.full_name);

  if v_exit is not null then
    if v_exit < p.joined_on then
      raise exception using errcode = '22023', message = 'The last working day is not before the joining date';
    end if;
    if p_left and v_exit > v_today then
      raise exception using errcode = '22023',
        message = 'That day is still ahead. Set it as the last working day; access ends by itself after it';
    end if;
    if not p_left and v_exit < v_today then
      raise exception using errcode = '22023', message = 'That day has passed. Mark the person as left instead';
    end if;
    v_open := private.handover_text(p.id);
    if v_open <> '' and p_confirmed is not true then
      raise exception using errcode = 'P0001', detail = 'work_left',
        message = v_name || ' still has ' || v_open || '. Tick the box to go on; the work can be handed over afterwards too';
    end if;
    v_status := case when p_left then 'exited' when p.employment_status in ('active', 'exited') then 'notice'
                     else p.employment_status::text end::public.employment_status;
  else
    v_status := case when p.employment_status not in ('exited', 'notice') then p.employment_status::text
                     when p.first_sign_in_at is null and p.joined_on > v_today then 'onboarding'
                     else 'active' end::public.employment_status;
  end if;
  v_banned := v_status <> 'exited' and exists (select 1 from auth.users u where u.id = p.auth_user_id and u.banned_until > now() + interval '50 years');
  if v_banned and p.role not in ('employee', 'sales_exec', 'talent') and not public.is_top() then
    raise exception using errcode = '42501',
      message = 'Only the Business Head or the Founder brings back someone who is ' || setup.role_label(p.role);
  end if;
  if (v_exit, v_status) is not distinct from (p.exit_on, p.employment_status) and not v_banned then
    return jsonb_build_object('changed', false, 'exit_on', p.exit_on, 'employment_status', p.employment_status);
  end if;
  if p.employment_status = 'exited' and v_status <> 'exited' and p.manager_id is null
     and p.role not in ('founder', 'business_head') then
    raise exception using errcode = '22023', message = 'Choose a manager for ' || v_name || ' first';
  end if;

  update public.people set exit_on = v_exit, employment_status = v_status where id = p.id;
  -- Also a ban that stayed behind because the status alone was put back.
  if v_banned then
    perform auth_hooks.lift_exit_ban(p.auth_user_id);
  end if;
  -- The manager hears what to do and by when, not why: who is on notice is for HR and the top (docs/04 §6).
  if v_open <> '' and v_exit is distinct from p.exit_on then
    perform setup.tell(p.manager_id, 'role_changed', 'Hand over ' || v_name || '''s open work',
      'Still with them: ' || v_open || '. Please finish '
        || case when v_exit <= v_today then 'today' else 'by ' || to_char(v_exit, 'Dy DD Mon') end || '.',
      '/handover', 'person=' || p.id::text);
  end if;
  return jsonb_build_object('changed', true, 'exit_on', v_exit, 'employment_status', v_status);
end $$;
comment on function public.set_person_exit(uuid, date, boolean, boolean, jsonb) is
  'P4-T09 (docs/02 F1, F24): the Founder, the Business Head or HR sets someone''s last working day, marks them as left, or takes either back; never for themselves. Says what is still with them and asks the manager to hand it over.';

-- =====================================================================================================
-- D. Units and departments to oversee
-- =====================================================================================================
-- docs/04 §1: an Operations Head reaches the units and departments granted to them; §7: the Business Head
-- approves them (the Founder may too). Brand and project access keeps its own way: a request and its approval.
create or replace function public.grant_remit(p_person_id uuid, p_scope_type public.scope_type, p_scope_id uuid, p_reason text)
  returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  p public.people;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
begin
  if me is null or not public.is_top() then
    raise exception using errcode = '42501', message = 'Only the Founder or the Business Head gives units and departments to oversee';
  end if;
  select * into p from public.people x where x.id = p_person_id for update;
  if not found or p.id = me then
    raise exception using errcode = '42501', message = 'Nobody gives access to themselves';
  end if;
  if p.role <> 'operations_head' or not auth_hooks.person_has_access(p.id) then
    raise exception using errcode = '22023', message = 'Units and departments to oversee are for an Operations Head who works here';
  end if;
  if not coalesce(case p_scope_type
                    when 'unit' then exists (select 1 from public.business_units u where u.id = p_scope_id)
                    when 'department' then exists (select 1 from public.departments d where d.id = p_scope_id) end, false) then
    raise exception using errcode = '22023', message = 'Choose a unit or a department';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'Say why, in under 500 characters';
  end if;
  if exists (select 1 from public.access_grants g
             where g.person_id = p.id and g.scope_type = p_scope_type and g.scope_id = p_scope_id
               and (g.expires_at is null or g.expires_at > now())) then
    raise exception using errcode = '22023', message = 'They already oversee it';
  end if;
  insert into public.access_grants (person_id, scope_type, scope_id, reason, granted_by)
  values (p.id, p_scope_type, p_scope_id, v_reason, me) returning id into v_id;
  perform setup.tell(p.id, 'access_decided', 'You now oversee ' || access.scope_label(p_scope_type, p_scope_id), v_reason, '/');
  return v_id;
end $$;
comment on function public.grant_remit(uuid, public.scope_type, uuid, text) is
  'P4-T09 (docs/04 §1, §7): the Founder or the Business Head gives an Operations Head a unit or department to oversee. revoke_access_grant ends it.';

-- =====================================================================================================
-- E. Who changed what
-- =====================================================================================================
create or replace function private.person_field_text(p_field text, p_value text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_value is null then null
    when p_field = 'role' then setup.role_label(p_value::public.app_role)
    when p_field = 'unit_id' then (select u.name from public.business_units u where u.id = p_value::uuid)
    when p_field = 'department_id' then (select d.name from public.departments d where d.id = p_value::uuid)
    when p_field = 'manager_id' then alerts.name_of(p_value::uuid)
    when p_field = 'exit_on' then to_char(p_value::date, 'DD Mon YYYY')
    when p_field = 'employment_status' then
      case p_value when 'exited' then 'Left' when 'on_leave' then 'On leave' when 'notice' then 'On notice' else initcap(p_value) end
    else p_value end;
$$;

-- From the audit log, which already records every write to people and access_grants with who and when. The
-- Founder and the Business Head see all of it, HR everything but the access, the Portal Admin neither the access
-- nor the last day and the status (docs/04 §6: who is on notice is for HR and the top).
create or replace function public.person_changes(p_person_id uuid)
  returns table (changed_at timestamptz, by_name text, field text, from_text text, to_text text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  my public.app_role := public.my_role();
begin
  if my is null or my not in ('founder', 'business_head', 'hr', 'portal_admin') then
    return;
  end if;
  return query
  with changes as (
    select a.id, a.at, a.actor_id, f.label,
           private.person_field_text(f.name, a.before ->> f.name) as was,
           private.person_field_text(f.name, a.after ->> f.name) as now
    from public.audit_log a
    cross join (values ('role', 'Role'), ('unit_id', 'Unit'), ('department_id', 'Department'), ('manager_id', 'Manager'),
                       ('employment_status', 'Status'), ('exit_on', 'Last working day')) f(name, label)
    where a.table_name = 'people' and a.record_id = p_person_id and a.action in ('insert', 'update')
      and a.after ->> f.name is distinct from a.before ->> f.name
      and (f.name not in ('employment_status', 'exit_on') or my <> 'portal_admin')
    union all
    select a.id, a.at, a.actor_id,
           case when a.action = 'insert' then 'Access given'
                when (a.after ->> 'expires_at')::timestamptz <= a.at then 'Access ended' else 'Access changed' end,
           null,
           coalesce(access.scope_label((a.after ->> 'scope_type')::public.scope_type, (a.after ->> 'scope_id')::uuid),
                    'a ' || (a.after ->> 'scope_type'))
    from public.audit_log a
    where my in ('founder', 'business_head') and a.table_name = 'access_grants' and a.action in ('insert', 'update')
      and a.after ->> 'person_id' = p_person_id::text
      and (a.action = 'insert' or a.after ->> 'expires_at' is distinct from a.before ->> 'expires_at')
  )
  select c.at, case when c.actor_id is null then 'Kiganto OS' else alerts.name_of(c.actor_id) end, c.label, c.was, c.now
  from changes c
  order by c.at desc, c.id desc, c.label
  limit 100;
end $$;
comment on function public.person_changes(uuid) is
  'P4-T09: who changed a person''s role, place, manager, last day and access, and when (from the audit log). Founder and Business Head all of it, HR without the access, Portal Admin without the access, the status and the last day.';

revoke all on function private.person_change_refusal(uuid), private.person_field_text(text, text),
  private.person_place_refusal(uuid, public.app_role, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.change_person_place(uuid, public.app_role, uuid, uuid, uuid, jsonb),
  public.set_person_exit(uuid, date, boolean, boolean, jsonb), public.grant_remit(uuid, public.scope_type, uuid, text),
  public.person_changes(uuid) from public, anon;
grant execute on function public.change_person_place(uuid, public.app_role, uuid, uuid, uuid, jsonb),
  public.set_person_exit(uuid, date, boolean, boolean, jsonb), public.grant_remit(uuid, public.scope_type, uuid, text),
  public.person_changes(uuid) to authenticated;
