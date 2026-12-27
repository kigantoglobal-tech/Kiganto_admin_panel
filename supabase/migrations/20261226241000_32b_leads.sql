-- P5 loose ends C (2): who leads a department and who heads a unit, for people who already work here. Until now only the
-- New joiner panel asked for it, and Handover moved a post from somebody who had one. A department without a lead had no
-- page at all, and its handoffs, alerts, weekly summary and recurring work reached nobody.
--
-- Who: the Founder and the Business Head, as before (docs/04 §7; guard_lead_person_id, guard_head_person_id). HR and the
-- Portal Admin read it. No right is new.
--
--   private.lead_misfit(scope, id, person)      why this person cannot hold the post, or null; Handover asks it too
--   public.set_lead(scope, id, person, was)     sets it, over what the person saw
--   public.lead_posts()                         every department and unit, who holds it, what is wrong, the last change
--   public.lead_choices(scope, id)              who could hold it

-- =====================================================================================================
-- A. Who fits
-- =====================================================================================================
-- The same for every way there. The reach of a lead counts for a Team Lead only (my_department_ids) and that of a unit
-- head for the two heads (my_unit_ids); the other posts, such as HR leading HR, get the alerts and approvals.
create function private.lead_misfit(p_scope text, p_id uuid, p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when not auth_hooks.person_has_access(t.id) then n.name || ' no longer works here'
      when t.role = 'portal_admin' then n.name || ' is Portal Admin. That role leads nobody'
      when p_scope = 'department' and t.department_id is distinct from p_id
        then n.name || ' works in another department. A lead comes from the department itself'
      when p_scope = 'department' and t.role in ('employee', 'sales_exec')
        then n.name || ' is ' || setup.role_label(t.role) || '. Make them the Team Lead first, on People and roles'
      when p_scope = 'unit' and t.role not in ('business_head', 'digital_marketing_head', 'operations_head')
        then n.name || ' is ' || setup.role_label(t.role) || '. A unit is headed by the Business Head, a Digital Marketing Head or an Operations Head'
      when p_scope = 'unit' and t.role = 'digital_marketing_head' and t.unit_id is distinct from p_id
        then n.name || ' works in another unit. A Digital Marketing Head heads their own'
      else '' end
    from public.people t cross join lateral (select coalesce(t.display_name, t.full_name) as name) n
    where t.id = p_person), 'Choose who leads it');
$$;
comment on function private.lead_misfit(text, uuid, uuid) is
  'P5 loose ends C: why this person cannot lead this department or head this unit, in plain words; empty when they can.';
revoke all on function private.lead_misfit(text, uuid, uuid) from public, anon;
grant execute on function private.lead_misfit(text, uuid, uuid) to authenticated;

-- Handover asks the same question.
do $$
declare
  v_def text := pg_get_functiondef('private.handover_refusal(text,uuid,uuid)'::regprocedure);
  v_old text;
  v_new text;
begin
  for v_old, v_new in values
    ('if p_kind not in (''department'', ''task'',', 'if p_kind not in (''department'', ''unit'', ''task'','),
    ('  if p_kind = ''department'' then
    if t.department_id is distinct from p_record then
      return v_name || '' works in another department. A lead comes from the department itself'';
    end if;
    if t.role in (''employee'', ''sales_exec'') then
      return v_name || '' is '' || setup.role_label(t.role) || ''. Make them the Team Lead first, on People and roles'';
    end if;
', '  if p_kind in (''department'', ''unit'') then
    return nullif(private.lead_misfit(p_kind, p_record, p_to), '''');
')
  loop
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends C: "%" was not found once in private.handover_refusal', v_old;
    end if;
    v_def := replace(v_def, v_old, v_new);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- B. Setting it
-- =====================================================================================================
-- p_person: null for nobody. p_was: who held it when the form was filled, so an old page never undoes someone else's
-- change. Both people are told; the audit log keeps who changed it (audit triggers of the two tables).
create function public.set_lead(p_scope text, p_id uuid, p_person uuid, p_was uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_now uuid;
  v_name text;
  v_why text;
begin
  if not public.is_top() then
    raise exception using errcode = '42501', message = 'Only the Founder or the Business Head sets who leads a department or a unit';
  end if;
  if p_scope = 'department' then
    select d.lead_person_id, d.name into v_now, v_name from public.departments d where d.id = p_id for update;
  elsif p_scope = 'unit' then
    select u.head_person_id, u.name into v_now, v_name from public.business_units u where u.id = p_id for update;
  end if;
  if v_name is null then
    raise exception using errcode = '22023', message = 'Choose a department or a unit';
  end if;
  if v_now is distinct from p_was then
    raise exception using errcode = 'P0001', detail = 'stale',
      message = 'Someone changed this since you opened the page. Load the new values and look again';
  end if;
  if p_person is not distinct from v_now then
    return jsonb_build_object('changed', false, 'person_id', v_now);
  end if;
  if p_person is not null then
    perform 1 from public.people p where p.id = p_person for share;   -- not moved or on their way out at this moment
    v_why := private.lead_misfit(p_scope, p_id, p_person);
    if v_why <> '' then
      raise exception using errcode = '22023', message = v_why;
    end if;
  end if;

  if p_scope = 'department' then
    update public.departments set lead_person_id = p_person where id = p_id;
    perform setup.tick_item(p_person, 'Set as department lead');
    perform setup.tell(p_person, 'role_changed', 'You now lead ' || v_name,
      'Its handoffs, approvals, alerts and recurring work come to you from now on. Work that is with somebody already stays with them.', '/');
  else
    update public.business_units set head_person_id = p_person where id = p_id;
    perform setup.tick_item(p_person, 'Set as head of %');
    perform setup.tell(p_person, 'role_changed', 'You now head ' || v_name,
      'Its escalated alerts come to you from now on. Work that is with somebody already stays with them.', '/');
  end if;
  perform setup.tell(v_now, 'role_changed',
    case when p_person is null then 'You no longer ' || case p_scope when 'unit' then 'head ' else 'lead ' end || v_name
         else alerts.name_of(p_person) || case p_scope when 'unit' then ' now heads ' else ' now leads ' end || v_name end,
    'Your open work stays with you until somebody hands it over.', '/');
  return jsonb_build_object('changed', true, 'person_id', p_person);
end $$;
comment on function public.set_lead(text, uuid, uuid, uuid) is
  'P5 loose ends C (docs/04 §7): the Founder or the Business Head sets who leads a department or heads a unit, or that nobody does; over what they saw (p_was). Both people are told.';

-- =====================================================================================================
-- C. What the page reads
-- =====================================================================================================
-- Somebody who fits and cannot answer yet: allowed, and said.
create function private.lead_hint(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p.joined_on > work.local_date(now()) then 'starts on ' || to_char(p.joined_on, 'FMDD Mon YYYY')
              when p.auth_user_id is null then 'has not signed in yet' end
  from public.people p where p.id = p_person;
$$;
revoke all on function private.lead_hint(uuid) from public, anon, authenticated;

-- For whoever opens People and roles. The last working day of a lead is not for the Portal Admin (docs/04 §6).
create function public.lead_posts()
  returns table (scope text, id uuid, name text, unit_name text, people integer, person_id uuid, person_name text,
                 person_role public.app_role, leaves_on date, hint text, problem text, changed_at timestamptz, changed_by text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if coalesce(public.my_role()::text, '') not in ('founder', 'business_head', 'hr', 'portal_admin') then
    return;
  end if;
  return query
  with post as (
    select 'unit'::text as scope, u.id, u.name, u.name as unit_name, u.sort, u.head_person_id as holder, 'business_units'::text as tbl,
           'head_person_id'::text as col,
           (select count(*)::int from public.people p where p.unit_id = u.id and auth_hooks.person_has_access(p.id)) as people
    from public.business_units u where u.active is not false
    union all
    select 'department', d.id, d.name, u.name, u.sort, d.lead_person_id, 'departments', 'lead_person_id',
           (select count(*)::int from public.people p where p.department_id = d.id and auth_hooks.person_has_access(p.id))
    from public.departments d join public.business_units u on u.id = d.unit_id where d.active is not false
  )
  select x.scope, x.id, x.name, x.unit_name, x.people, l.id, coalesce(l.display_name, l.full_name), l.role,
         case when public.my_role() <> 'portal_admin' then l.exit_on end,
         private.lead_hint(l.id),
         -- A unit has a head "where one exists" (spec): without one its alerts go on to the Business Head.
         case when l.id is not null then nullif(private.lead_misfit(x.scope, x.id, l.id), '')
              when x.scope = 'department' then 'Nobody leads it' end,
         c.at, case when c.at is null then null when c.actor_id is null then 'Kiganto OS' else alerts.name_of(c.actor_id) end
  from post x
  left join public.people l on l.id = x.holder
  left join lateral (
    select a.at, a.actor_id from public.audit_log a
    where a.table_name = x.tbl and a.record_id = x.id and a.action in ('insert', 'update')
      and a.after ->> x.col is distinct from a.before ->> x.col
    order by a.at desc, a.id desc limit 1) c on true
  order by x.sort, x.unit_name, x.scope desc, x.name;
end $$;
comment on function public.lead_posts() is
  'P5 loose ends C: every department and unit in use with who leads it, what is wrong with that in plain words, and the last change; for the Founder, the Business Head, HR and the Portal Admin.';

create function public.lead_choices(p_scope text, p_id uuid)
  returns table (person_id uuid, name text, role public.app_role, leaves_on date, hint text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, coalesce(p.display_name, p.full_name), p.role, p.exit_on, private.lead_hint(p.id)
  from public.people p
  where public.is_top() and private.lead_misfit(p_scope, p_id, p.id) = ''
  order by p.role <> 'team_lead', 2, 1;
$$;
comment on function public.lead_choices(text, uuid) is
  'P5 loose ends C: who can lead this department or head this unit, Team Leads first; for the Founder and the Business Head.';

revoke all on function public.set_lead(text, uuid, uuid, uuid), public.lead_posts(), public.lead_choices(text, uuid) from public, anon;
grant execute on function public.set_lead(text, uuid, uuid, uuid), public.lead_posts(), public.lead_choices(text, uuid) to authenticated;
