-- P5 cover (user decision, 27 December 2026, QUESTIONS.md Q-19): "A Team Lead is away and chose no stand-in. Who approves their
-- team's leave and access requests?" "Business Head or HR." docs/02 F17 and F21, docs/04 §7.
--
--   A  When the place of the Team Lead is empty, who is asked then, and in which words the person who asks reads it.
--      Empty: every Team Lead of the person is away (approved leave that covers today, "on leave" on their record, or no
--      access any more) and nobody stands in; or an Employee's department has nobody who leads it.
--      A stand-in takes access requests only, as before this file: a cover never opened anybody's leave. So a leave request
--      goes to the Business Head and HR whenever the Team Lead is away.
--   B  Access requests: HR decides while the place is empty, and reads until then only what waits. Whoever is above the Team
--      Lead no longer decides in that time; a direct manager does, and reading and ending access stay as they were.
--   C  Leave: the same people. HR decided every leave before this file and still does, but no longer that of somebody in HR.
--   D  The bell and the alert ask all of them; the first decision closes it for the others. An hourly job asks whoever has
--      become the one to decide while a request was waiting.
--
-- Shared functions are changed where they stand; a line that is not found stops the migration.

create function pg_temp.patch_p5_cover(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := replace(pg_get_functiondef(p_fn), chr(13), '');
  l text[] := array(select replace(x.t, chr(13), '') from unnest(p_lines) with ordinality x(t, n) order by x.n);
  i int;
begin
  for i in 1 .. cardinality(l) by 2 loop
    if length(v) - length(replace(v, l[i], '')) <> length(l[i]) then
      raise exception 'P5 cover: "%" was not found once in %', l[i], p_fn;
    end if;
    v := replace(v, l[i], l[i + 1]);
  end loop;
  execute v;
end $fn$;

-- =====================================================================================================
-- A. The place of the Team Lead
-- =====================================================================================================
create function access.person_away(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select not auth_hooks.person_has_access(p_person)
      or exists (select 1 from public.people p where p.id = p_person and p.employment_status = 'on_leave')
      or exists (select 1 from public.leave_requests l
                 where l.person_id = p_person and l.status = 'approved' and private.today() between l.from_date and l.to_date);
$$;
comment on function access.person_away(uuid) is
  'P5 cover: approved leave that covers today, "on leave" on the person''s record (work.daily_update_owed counts both), or no access.';

-- Somebody the person who asks has themself chosen to cover for them decides nothing they ask for
-- (public.can_decide_request_of); the Founder and the Business Head are not bound by it.
create function access.chosen_by(p_asker uuid, p_decider uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.delegations d join public.people t on t.id = d.to_person_id
                 where d.from_person_id = p_asker and d.to_person_id = p_decider
                   and t.role not in ('founder', 'business_head') and private.today() between d.starts_on and d.ends_on);
$$;
comment on function access.chosen_by(uuid, uuid) is 'P5 cover: a running cover from the first to the second, who then decides none of their requests.';

create function access.lead_place(p_person uuid, p_what text, out lead uuid, out is_empty boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_leads uuid[];
  x uuid;
begin
  is_empty := false;
  if p_what is null or p_what not in ('access', 'leave') then
    raise exception 'access.lead_place: access or leave, not %', p_what;
  end if;
  select p.id, p.role, d.lead_person_id, l.role as lead_role, m.id as manager_id, m.role as manager_role into r
  from public.people p
  left join public.departments d on d.id = p.department_id
  left join public.people l on l.id = d.lead_person_id
  left join public.people m on m.id = p.manager_id
  where p.id = p_person;
  -- Heads, Team Leads and HR have no Team Lead over them: what they ask goes up their own line.
  if not found or r.role = any (access.managing_roles()) then
    return;
  end if;
  -- Leave goes to the manager; an access request to the Team Lead of the department, then to a manager who is one.
  v_leads := array_remove(array[case when p_what = 'access' and r.lead_role = 'team_lead' then r.lead_person_id end,
                                case when r.manager_role = 'team_lead' then r.manager_id end], null);
  foreach x in array array_remove(v_leads, r.id) loop
    if auth_hooks.person_has_access(x)
       and (not access.person_away(x)
            or (p_what = 'access' and exists (select 1 from unnest(access.delegates_of(x, 'approvals')) s
                                              where s <> r.id and not access.chosen_by(r.id, s)))) then
      lead := x;
      return;
    end if;
  end loop;
  is_empty := r.role <> 'hr'
              and (cardinality(v_leads) > 0
                   or (r.role = 'employee' and not coalesce(auth_hooks.person_has_access(r.lead_person_id), false)));
end $$;
comment on function access.lead_place(uuid, text) is
  'P5 cover (Q-19): the Team Lead who decides this person''s access requests or leave today (themself or through a stand-in), or is_empty when there should be one and nobody is there. Neither for heads, Team Leads, HR, and people whose manager is a head.';

create function access.role_holders(p_role public.app_role, p_not uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p.id order by p.id), '{}') from public.people p
  where p.role = p_role and p.id <> p_not and auth_hooks.person_has_access(p.id) and not access.chosen_by(p_not, p.id);
$$;
comment on function access.role_holders(public.app_role, uuid) is
  'P5 cover: who holds this role, has access, and may decide a request of the person named second.';

-- Next up the line of the person who asks. Nobody in HR decides for somebody in HR.
create function access.next_in_line(p_person uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    case when auth_hooks.person_has_access(m.id) and not (p.role = 'hr' and m.role = 'hr') then m.id end,
    case when auth_hooks.person_has_access(mm.id) and mm.id <> p.id and not (p.role = 'hr' and mm.role = 'hr') then mm.id end)
  from public.people p
  left join public.people m on m.id = p.manager_id and m.id <> p.id
  left join public.people mm on mm.id = m.manager_id
  where p.id = p_person;
$$;
comment on function access.next_in_line(uuid) is 'The person''s manager, or that manager''s manager when the first has no access (P1-T17); never HR for HR (P5 cover).';

-- The people who are asked. While the place is empty: a direct manager who is no Team Lead, every Business Head and HR.
create function access.asked_of(p_person uuid, p_what text) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_place record;
  v uuid[];
begin
  select p.id, p.role, p.manager_id, m.role as manager_role,
         coalesce(auth_hooks.person_has_access(m.id) and m.id <> p.id and not access.chosen_by(p.id, m.id)
                  and not (p.role = 'hr' and m.role = 'hr'), false) as manager_decides
    into r from public.people p left join public.people m on m.id = p.manager_id where p.id = p_person;
  if not found then
    return '{}';
  end if;
  select * into v_place from access.lead_place(p_person, p_what);
  if v_place.is_empty then
    v := access.role_holders('business_head', r.id) || access.role_holders('hr', r.id);
    if cardinality(v) = 0 then
      v := access.role_holders('founder', r.id);
    end if;
    if r.manager_decides and r.manager_role <> 'team_lead' then
      v := r.manager_id || v;
    end if;
  elsif p_what = 'access' then
    v := array[access.approver_of(p_person)];
  elsif r.manager_decides then
    v := array[r.manager_id];
  elsif r.role <> 'hr' then
    v := access.role_holders('hr', r.id);
  else
    v := coalesce(nullif(array_remove(array[access.next_in_line(r.id)], null), '{}'),
                  nullif(access.role_holders('business_head', r.id), '{}'), access.role_holders('founder', r.id));
  end if;
  return array(select distinct x from unnest(v) x where x is not null order by x);
end $$;
comment on function access.asked_of(uuid, text) is
  'P5 cover (Q-19): who is asked to decide this person''s access requests or leave today. Several people while the place of the Team Lead is empty; the first decision counts.';

-- One person, for the owner of an alert and for whoever covers for that person.
create or replace function access.approver_of(p_person uuid) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_place record;
  v_manager uuid;
begin
  select * into v_place from access.lead_place(p_person, 'access');
  if v_place.lead is not null then
    return v_place.lead;
  end if;
  if v_place.is_empty then
    select m.id into v_manager from public.people p join public.people m on m.id = p.manager_id and m.id <> p.id
    where p.id = p_person and m.role <> 'team_lead' and auth_hooks.person_has_access(m.id);
    return coalesce(v_manager, (access.role_holders('business_head', p_person))[1], (access.role_holders('hr', p_person))[1],
                    (access.role_holders('founder', p_person))[1]);
  end if;
  return coalesce(access.next_in_line(p_person),
                  (select bh from access.business_head() bh where bh is distinct from p_person));
end $$;
comment on function access.approver_of(uuid) is
  'The one person an access request is with: the Team Lead (or their stand-in, through them); while that place is empty a direct manager, else the Business Head, then HR (access.asked_of names all who are asked); otherwise the line, then the Business Head.';

create function access.deciders_text(p_person uuid, p_what text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_place record;
  v uuid[] := access.asked_of(p_person, p_what);
  v_manager uuid;
  v_names text[];
begin
  select * into v_place from access.lead_place(p_person, p_what);
  if cardinality(v) = 0 then
    return null;
  elsif not v_place.is_empty then
    return case when exists (select 1 from public.people p where p.id = v[1] and p.role = 'hr')
                     and v[1] is distinct from (select p.manager_id from public.people p where p.id = p_person)
                then 'HR' else access.name_of(v[1]) end;
  end if;
  select p.manager_id into v_manager from public.people p where p.id = p_person;
  v_names := array_remove(array[
    case when v_manager = any (v) and not exists (select 1 from public.people p where p.id = v_manager and p.role in ('founder', 'business_head', 'hr'))
         then access.name_of(v_manager) end,
    case when exists (select 1 from public.people p where p.id = any (v) and p.role = 'business_head') then 'the Business Head' end,
    case when exists (select 1 from public.people p where p.id = any (v) and p.role = 'hr') then 'HR' end,
    case when exists (select 1 from public.people p where p.id = any (v) and p.role = 'founder') then 'the Founder' end], null);
  return regexp_replace(array_to_string(v_names[1 : cardinality(v_names) - 1], ', ')
                        || case when cardinality(v_names) > 1 then ' or ' else '' end || v_names[cardinality(v_names)], '^the ', 'The ');
end $$;
comment on function access.deciders_text(uuid, text) is
  'P5 cover: who decides, for the person who asked: a name, or "The Business Head or HR" while the place of the Team Lead is empty.';

-- =====================================================================================================
-- B. Access requests
-- =====================================================================================================
-- By their post: the Team Lead of the person's department, and whoever covers for the one the request is with.
create function private.leads_access_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.role = 'team_lead'
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.id <> me.id
                          and p.role <> all (access.managing_roles())
                          and p.department_id = any (private.department_ids(true))))
        or (p_person_id is not null and p_person_id <> me.id
            and me.role <> 'portal_admin'
            and public.delegated_to_me(access.approver_of(p_person_id), 'approvals'))
    from private.me() me), false);
$$;
comment on function private.leads_access_of(uuid) is
  'P5 cover: a Team Lead of this person''s department, or the stand-in of the one their access requests are with.';

-- Whoever decided these requests before this file: they still read them and may still end access that was given.
create function private.oversees_access_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_top() or public.can_manage_person(p_person_id) or private.leads_access_of(p_person_id);
$$;
comment on function private.oversees_access_of(uuid) is
  'P5 cover: Founder, BH, the person''s line, the Team Lead of their department and the approver''s stand-in: they read the person''s access requests and may end access given. Deciding is public.can_decide_access_request.';

create function private.hr_covers_access_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select me.role = 'hr' and public.can_decide_request_of(p_person_id)
                          and (access.lead_place(p_person_id, 'access')).is_empty from private.me() me), false);
$$;
comment on function private.hr_covers_access_of(uuid) is
  'P5 cover (Q-19): the caller is HR and the place of this person''s Team Lead is empty today. Never for somebody in HR, nor for whoever chose the caller to cover for them.';

create or replace function public.can_decide_access_request(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or private.hr_covers_access_of(p_person_id)
        or (not (me.role = 'hr' and p.role = 'hr')
            and (private.leads_access_of(p.id)
                 -- Above the Team Lead: not while that place is empty.
                 or (public.can_manage_person(p.id)
                     and (p.manager_id = me.id or not (access.lead_place(p.id, 'access')).is_empty))))
    from private.me() me left join public.people p on p.id = p_person_id), false);
$$;
comment on function public.can_decide_access_request(uuid) is
  'Who decides this person''s access requests: Founder, BH, the line, the Team Lead of the department, the approver''s stand-in; while the place of the Team Lead is empty the line above it does not, and HR does (Q-19). Nobody in HR for somebody in HR. public.can_decide_request_of adds: never one''s own.';

create function private.reads_access_request(p_person_id uuid, p_status public.access_status, p_decider_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.oversees_access_of(p_person_id)
      or (p_status = 'pending' and private.hr_covers_access_of(p_person_id))
      or coalesce(p_decider_id = public.current_person_id() and public.my_role() = 'hr', false);
$$;
comment on function private.reads_access_request(uuid, public.access_status, uuid) is
  'P5 cover: who reads an access request besides the person who asked and the Portal Admin. HR: one that waits while the place of the Team Lead is empty, and those HR decided themself.';

create function private.hr_reads_scope_name(p_person_id uuid, p_status public.access_status, p_decider_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select (p_status = 'pending' and private.hr_covers_access_of(p_person_id))
      or coalesce(p_decider_id = public.current_person_id() and public.my_role() = 'hr' and not public.can_manage_person(p_person_id), false);
$$;
comment on function private.hr_reads_scope_name(uuid, public.access_status, uuid) is
  'P5 cover: HR reads the name of the brand or project on a request it decides in place of a Team Lead. The name only: no page of it opens.';

create function private.was_asked_and_decided(p_request_id uuid) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.access_requests x join public.notifications n on n.record_type = 'access_request' and n.record_id = x.id
                 where x.id = p_request_id and x.status <> 'pending' and n.kind = 'access_requested' and n.recipient_id = public.current_person_id());
$$;
comment on function private.was_asked_and_decided(uuid) is
  'P5 cover: the caller was asked to decide this access request and somebody else was first. Volatile: it is asked after waiting for the other one.';

revoke all on function private.leads_access_of(uuid), private.oversees_access_of(uuid), private.hr_covers_access_of(uuid), private.reads_access_request(uuid, public.access_status, uuid),
  private.hr_reads_scope_name(uuid, public.access_status, uuid), private.was_asked_and_decided(uuid) from public, anon, authenticated, service_role;
grant execute on function private.reads_access_request(uuid, public.access_status, uuid), private.was_asked_and_decided(uuid) to authenticated, service_role;

alter policy access_requests_select on public.access_requests using (
  person_id = (select public.current_person_id())
  or (select private.reads_access_request(person_id, status, decider_id))
  or (select public.my_role()) = 'portal_admin');
select pg_temp.patch_p5_cover('private.can_read_record_content(text, uuid)',
  'public.can_decide_access_request(x.person_id)', 'private.reads_access_request(x.person_id, x.status, x.decider_id)');

select pg_temp.patch_p5_cover('public.revoke_access_grant(uuid, text)',
  '(public.can_decide_access_request(g.person_id)', '(private.oversees_access_of(g.person_id)');

select pg_temp.patch_p5_cover('public.decide_access_request(uuid, boolean, text, timestamptz)',
  '  if not found then
    raise exception', '  if not found then
    if private.was_asked_and_decided(p_request_id) then
      raise exception using errcode = ''22023'', message = ''This request was already decided'';
    end if;
    raise exception',
  '  if n = 0 then
    raise exception', '  if n = 0 then
    if private.was_asked_and_decided(p_request_id) then
      raise exception using errcode = ''22023'', message = ''This request was already decided'';
    end if;
    raise exception');

select pg_temp.patch_p5_cover('public.access_target(public.scope_type, text)',
  'access.name_of(access.approver_of(v_me))', 'access.deciders_text(v_me, ''access'')');

select pg_temp.patch_p5_cover('public.access_requests_overview()',
  '''project'' then public.can_see_project(x.scope_id) end, false) as sees',
  '''project'' then public.can_see_project(x.scope_id) end, false) as sees,
           private.hr_reads_scope_name(x.person_id, x.status, x.decider_id) as named',
  'x.person_id = me.id or public.can_decide_access_request(x.person_id) or', 'x.person_id = me.id or private.reads_access_request(x.person_id, x.status, x.decider_id) or',
  'case when r.sees then access.scope_label', 'case when r.sees or r.named then access.scope_label',
  'g.expires_at, access.name_of(r.approver),',
  'g.expires_at, case when r.status = ''pending'' then access.deciders_text(r.person_id, ''access'') else access.name_of(r.approver) end,',
  '(r.approver = me.id or public.delegated_to_me(r.approver, ''approvals''))',
  '(r.approver = me.id or public.delegated_to_me(r.approver, ''approvals'')
                                              or (r.status = ''pending'' and me.id = any (access.asked_of(r.person_id, ''access''))))',
  'r.approver is distinct from me.id and public.delegated_to_me(r.approver, ''approvals'')
', 'r.approver is distinct from me.id and public.delegated_to_me(r.approver, ''approvals'')
                   and me.id <> all (access.asked_of(r.person_id, ''access''))
',
  'or (public.can_decide_access_request(g.person_id)', 'or (private.oversees_access_of(g.person_id)');

-- =====================================================================================================
-- C. Leave
-- =====================================================================================================
create function private.decides_leave_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_decide_request_of(p.id)
       and (me.role in ('founder', 'business_head')
            or (p.role <> 'hr' and me.role = 'hr')
            or (not (p.role = 'hr' and me.role = 'hr') and public.can_manage_person(p.id)
                and (p.manager_id = me.id or not (access.lead_place(p.id, 'leave')).is_empty)))
    from private.me() me join public.people p on p.id = p_person_id), false);
$$;
comment on function private.decides_leave_of(uuid) is
  'P5 cover (Q-19): who decides this person''s leave: Founder, BH, HR (not for somebody in HR), the direct manager, and the line above them unless the place of the person''s Team Lead is empty. Never one''s own.';

create function private.leave_deciders(p_person_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.can_see_person(p_person_id) then access.deciders_text(p_person_id, 'leave') end;
$$;
comment on function private.leave_deciders(uuid) is 'P5 cover: who is asked to decide this person''s leave, in words, for whoever may read it.';
revoke all on function private.decides_leave_of(uuid), private.leave_deciders(uuid) from public, anon;
grant execute on function private.decides_leave_of(uuid), private.leave_deciders(uuid) to authenticated, service_role;

-- Approved leave is still cancelled by the people who could before; what waits moves only by the hand of who decides it.
alter policy leave_requests_update on public.leave_requests
  with check ((person_id = (select public.current_person_id()) and status in ('pending', 'cancelled'))
    or (person_id <> (select public.current_person_id())
        and ((select private.decides_leave_of(person_id))
             or (status = 'cancelled' and (select public.can_decide_request_of(person_id))
                 and ((select private.holds('hr')) or (select public.can_manage_person(person_id)))))));
select pg_temp.patch_p5_cover('private.guard_leave_requests()',
  '    -- Leave already taken is part of the record', '    if old.status = ''pending'' and new.status = ''cancelled'' and old.person_id is distinct from public.current_person_id()
       and not private.decides_leave_of(old.person_id) then
      raise exception using errcode = ''42501'', message = ''leave_requests: only who decides a waiting request, or the person, takes it back'';
    end if;
    -- Leave already taken is part of the record');

-- One more column, so it is made again.
drop function public.leave_facts(uuid[]);
create function public.leave_facts(p_ids uuid[])
  returns table (id uuid, working_days int, can_decide boolean, decides text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select l.id, work.working_days_between(l.from_date - 1, l.to_date, l.person_id),
         l.status = 'pending' and private.decides_leave_of(l.person_id),
         case when l.status = 'pending' then private.leave_deciders(l.person_id) end
  from public.leave_requests l
  where l.id = any (p_ids[1:500]);
$$;
comment on function public.leave_facts(uuid[]) is
  'P4-T06: for the leave requests the caller reads (RLS): the person''s working days in it, whether leave_requests_update lets the caller decide it now, and while it waits who is asked to.';
revoke all on function public.leave_facts(uuid[]) from public, anon;
grant execute on function public.leave_facts(uuid[]) to authenticated, service_role;

-- =====================================================================================================
-- D. Who is told
-- =====================================================================================================
create or replace function private.ask_for_leave_decision(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  l public.leave_requests;
begin
  select * into l from public.leave_requests x where x.id = p_id;
  perform private.tell_people_request(access.asked_of(l.person_id, 'leave'),
    'decision_needed', alerts.name_of(l.person_id) || ' asked for leave',
    private.leave_days_text(l.from_date, l.to_date) || '. Approve or decline it.', 'leave', 'leave_request', l.id);
end $$;

select pg_temp.patch_p5_cover('access.after_request_insert()',
  'array[access.approver_of(new.person_id)]', 'access.asked_of(new.person_id, ''access'')');
-- The first decision closes what the others were asked, a request taken back too.
select pg_temp.patch_p5_cover('access.after_request_update()',
  '  if old.status = ''pending'' and new.status = ''approved'' then',
  '  if old.status = ''pending'' and new.status <> ''pending'' then
    update public.notifications set done_at = now(), read_at = coalesce(read_at, now())
     where record_type = ''access_request'' and record_id = new.id and kind = ''access_requested'' and done_at is null;
  end if;
  if old.status = ''pending'' and new.status = ''approved'' then');

-- The alert "Access request waiting" has one owner; while the place of the Team Lead is empty the others hear of it too.
create function access.alert_also_for(p_record_type text, p_record_id uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_record_type = 'access_request' then
    coalesce((select access.asked_of(x.person_id, 'access') from public.access_requests x
              where x.id = p_record_id and (access.lead_place(x.person_id, 'access')).is_empty), '{}')
    else '{}'::uuid[] end;
$$;
comment on function access.alert_also_for(text, uuid) is
  'P5 cover: who hears of an access request alert besides its owner, when it is raised or changes hands: everybody who is asked while the place of the Team Lead is empty.';
select pg_temp.patch_p5_cover('alerts.run(text, timestamptz, text)',
  'array[a.owner_id] || alerts.targets_on_brand(r.first_also, a.owner_id, a.department_id, a.brand_id), a.title);',
  'array[a.owner_id] || alerts.targets_on_brand(r.first_also, a.owner_id, a.department_id, a.brand_id)
                             || access.alert_also_for(a.record_type, a.record_id), a.title);',
  'array[v_owner], a.title);', 'array[v_owner] || access.alert_also_for(a.record_type, a.record_id), a.title);');

-- A Team Lead's leave begins or ends, somebody leaves, a department gets a lead: a request that waits is then somebody
-- else's. Each of them is asked once per request.
create function access.ask_waiting() returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  v uuid[];
  n int := 0;
begin
  for r in
    select 'access_request' as kind, x.id, x.person_id, x.scope_type::text as what, x.reason, null::date as from_date, null::date as to_date, x.created_at
    from public.access_requests x where x.status = 'pending' and auth_hooks.person_has_access(x.person_id)
    union all
    select 'leave_request', l.id, l.person_id, null, null, l.from_date, l.to_date, l.created_at
    from public.leave_requests l where l.status = 'pending' and l.to_date >= private.today() and auth_hooks.person_has_access(l.person_id)
    order by created_at
  loop
    v := array(select x from unnest(access.asked_of(r.person_id, case r.kind when 'access_request' then 'access' else 'leave' end)) x
               where not exists (select 1 from public.notifications t
                                 where t.recipient_id = x and t.record_type = r.kind and t.record_id = r.id
                                   and t.kind in ('access_requested', 'decision_needed')));
    continue when cardinality(v) = 0;
    if r.kind = 'access_request' then
      perform threads.notify('access_requested', 'access', v, r.person_id, access.name_of(r.person_id) || ' asked for access to a ' || r.what,
        r.reason, '/access-requests', 'request=' || r.id, 'access_request', r.id);
    else
      perform private.tell_people_request(v, 'decision_needed', alerts.name_of(r.person_id) || ' asked for leave',
        private.leave_days_text(r.from_date, r.to_date) || '. Approve or decline it.', 'leave', 'leave_request', r.id);
    end if;
    n := n + cardinality(v);
  end loop;
  return n;
end $$;
comment on function access.ask_waiting() is
  'P5 cover: the hourly job kiganto-ask-approvers. Asks whoever decides a waiting leave or access request now and has not been asked. Returns how many it asked.';
revoke all on all functions in schema access from public, anon, authenticated, service_role;

create function private.schedule_ask_approvers_job(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(private.environment(), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'asking whoever decides now is not scheduled: this database is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'this job runs only on staging or production (this database is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-ask-approvers', '12 * * * *', $j$select access.ask_waiting()$j$);
end $$;
comment on function private.schedule_ask_approvers_job(boolean) is
  'P5 cover: schedules access.ask_waiting() every hour (idempotent; staging and production only). postgres only.';
revoke all on function private.schedule_ask_approvers_job(boolean) from public, anon, authenticated, service_role;
select private.schedule_ask_approvers_job(true);

comment on function public.can_manage_person(uuid) is
  'I am above the person in the manager chain (not the person). Who decides leave: private.decides_leave_of (Q-19).';
comment on function public.can_decide_request_of(uuid) is
  'Request decisions: never one''s own, never the requests of whoever has a running delegation to me (except the Founder and the Business Head). Who decides which request is asked besides.';
