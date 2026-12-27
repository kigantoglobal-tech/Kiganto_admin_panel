-- P2-T11, user decisions of 27 December 2026 (docs/04 §3 note 15, QUESTIONS.md Q-44 and Q-45).
--
--   A  "Should the Founder's approval be needed when the Business Head makes someone HR?" "Yes."
--      Whoever writes HR into people and is not the Founder in person (the Business Head, or who covers for either of the
--      two) does not make anybody HR: the person keeps the role they had, somebody new or back is an Employee, and a
--      setup request of the kind hr_role waits for the Founder. One trigger on people, so every way is the same way: the
--      People and roles page, set_person_role, a joiner sheet, an import, a direct write, bringing somebody back. Only the
--      Founder in person approves it. Whoever is HR today stays HR.
--   B  "Who may read a complaint about the Business Head?" "Only the Founder."
--      hr_requests.founder_only: the person who wrote it and the Founder, nobody else, and nobody who covers for them.
--      The Founder may give it to HR; nobody else changes the mark after it was sent. It has no remarks, and no KPI counts
--      it. The audit log closes its entries to the Business Head.
--
-- Shared functions are changed where they stand; a line that is not found stops the migration.

create function pg_temp.patch_q44(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := replace(pg_get_functiondef(p_fn), chr(13), '');
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if strpos(v, replace(p_lines[i], chr(13), '')) = 0 then
      raise exception 'P2-T11: % does not contain: %', p_fn, p_lines[i];
    end if;
    v := replace(v, replace(p_lines[i], chr(13), ''), replace(p_lines[i + 1], chr(13), ''));
  end loop;
  execute v;
end $fn$;

-- The Founders who can sign in: they have access and are not banned.
create function private.founders() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.people p
  where p.role = 'founder' and auth_hooks.person_has_access(p.id)
    and not exists (select 1 from auth.users u where u.id = p.auth_user_id and u.banned_until > now());
$$;
comment on function private.founders() is 'P2-T11: the Founders who can sign in now.';
revoke all on function private.founders() from public, anon, authenticated;

-- =====================================================================================================
-- A. HR starts when the Founder approves
-- =====================================================================================================
create function private.hr_waits_for_the_founder() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_today date := private.today();
  v_here boolean := new.employment_status is distinct from 'exited' and coalesce(new.exit_on >= v_today, true);
  v_back boolean := false;
  v_post text;
begin
  if me is null or public.my_role() = 'founder' then
    return new;   -- a seed or a job; or the Founder, whose word it is
  end if;
  -- Sign-in links by the email, so another one gives HR's account to somebody else.
  if tg_op = 'UPDATE' and old.role = 'hr' and old.auth_user_id is null and new.work_email is distinct from old.work_email then
    raise exception using errcode = '42501',
      message = 'Only the Founder changes the sign-in email of an HR person who has not signed in yet';
  end if;
  -- The Founder approves the person with the email they saw.
  if tg_op = 'UPDATE' and new.work_email is distinct from old.work_email
     and exists (select 1 from public.setup_requests r where r.person_id = new.id and r.kind = 'hr_role' and r.status = 'pending') then
    raise exception using errcode = '42501',
      message = 'This person waits for the Founder to become HR. Take that back first, then change the email and ask again';
  end if;
  if new.role is distinct from 'hr' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_back := v_here and (old.employment_status = 'exited' or coalesce(old.exit_on < v_today, false));
    if old.role = 'hr' and not v_back then
      return new;   -- HR today, or HR who has left and stays away
    end if;
    if not v_here then
      raise exception using errcode = '22023',
        message = 'This person has left. Bring them back first, then ask for the HR role';
    end if;
    -- As setup.before_person_write says it, now and not when the Founder approves.
    select coalesce((select 'the ' || d.name || ' department' from public.departments d where d.lead_person_id = new.id order by d.name limit 1),
                    (select 'the ' || b.name || ' unit' from public.business_units b where b.head_person_id = new.id order by b.name limit 1)) into v_post;
    if v_post is not null and old.role <> 'hr' then
      raise exception using errcode = '42501',
        message = format('%s leads %s. Hand that over to someone else first (the Founder or the Business Head sets the lead), then change their role or department.',
                         coalesce(new.display_name, new.full_name), v_post);
    end if;
  elsif not v_here then
    -- Somebody added after they have left is an Employee, so that no later day makes them HR. Asked for when they are back.
    new.role := 'employee';
    return new;
  end if;
  if not exists (select 1 from private.founders() f where f <> new.id) then
    raise exception using errcode = '22023', message = 'The Founder approves whoever becomes HR, and no Founder can sign in now';
  end if;
  new.role := case when tg_op = 'INSERT' or old.role = 'hr' then 'employee' else old.role end;
  if tg_op = 'UPDATE' and (new.role, new.department_id) is not distinct from (old.role, old.department_id) then
    new.role_changed_at := old.role_changed_at;
  end if;
  -- people_79 files the request once the row is there.
  perform pg_catalog.set_config('kiganto.hr_wanted', concat_ws(',', nullif(pg_catalog.current_setting('kiganto.hr_wanted', true), ''), new.id), true);
  return new;
end $$;
comment on function private.hr_waits_for_the_founder() is
  'P2-T11 (user decision, 2026-12-27): nobody but the Founder makes somebody HR. Any other write keeps the role they had (Employee for somebody new or back), and a setup request hr_role waits for the Founder.';
-- After the guards that say who may write and before the rules of the new role (people_65).
create trigger people_55_hr_waits before insert or update of role, work_email, employment_status, exit_on on public.people
  for each row execute function private.hr_waits_for_the_founder();

create function private.ask_for_hr_role() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_wanted text[] := string_to_array(nullif(pg_catalog.current_setting('kiganto.hr_wanted', true), ''), ',');
  v_id uuid;
begin
  if new.id::text = any (v_wanted) then
    perform pg_catalog.set_config('kiganto.hr_wanted', coalesce(array_to_string(array_remove(v_wanted, new.id::text), ','), ''), true);
    insert into public.setup_requests (person_id, kind, scope_id, approver_id, created_by)
    values (new.id, 'hr_role', new.id, (select f from private.founders() f where f <> new.id order by f limit 1), me)
    on conflict do nothing returning id into v_id;
    if v_id is not null then
      insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query, record_type, record_id, actor_id, priority)
      select f, 'decision_needed', 'access', left('Approve HR for ' || alerts.name_of(new.id), 200),
             left(alerts.name_of(me) || ' asked. Until you approve, their role is ' || setup.role_label(new.role) || ', with none of HR''s rights.', 280),
             '/people', 'setup_request=' || v_id, 'setup_request', v_id, me, 'high'
      from private.founders() f where f not in (new.id, me);
    end if;
  elsif tg_op = 'UPDATE' and (new.role is distinct from old.role or new.employment_status = 'exited') then
    -- Another role, or gone: nobody waits for HR any more.
    for v_id in update public.setup_requests r
                set status = 'withdrawn', decided_at = now(),
                    decision_note = case when new.employment_status = 'exited' then 'Withdrawn: they left' else 'Withdrawn: they were given another role' end
                where r.person_id = new.id and r.kind = 'hr_role' and r.status = 'pending' and new.role <> 'hr' returning r.id loop
      perform setup.close_notifications('setup_request', v_id);
    end loop;
  end if;
  return null;
end $$;
comment on function private.ask_for_hr_role() is
  'P2-T11: files the setup request hr_role that private.hr_waits_for_the_founder found necessary and tells the Founder; and withdraws it when the person gets another role or leaves.';
create trigger people_79_hr_request after insert or update of role, employment_status, exit_on on public.people
  for each row execute function private.ask_for_hr_role();

-- Such a request is made by the trigger and decided by the functions below: no signed-in person writes one.
create function private.guard_hr_role_request() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' and (new.kind = 'hr_role' or tg_op = 'UPDATE' and old.kind = 'hr_role') then
    raise exception using errcode = '42501', message = 'The Founder decides who becomes HR; give the person that role to ask';
  end if;
  return new;
end $$;
create trigger setup_requests_10_hr_role before insert or update on public.setup_requests
  for each row execute function private.guard_hr_role_request();
revoke all on function private.hr_waits_for_the_founder(), private.ask_for_hr_role(), private.guard_hr_role_request()
  from public, anon, authenticated;

select pg_temp.patch_q44('setup.request_label(public.setup_request_kind, uuid, public.member_role)',
  'when ''project_member'' then ''Join ''', 'when ''hr_role'' then ''HR role''
    when ''project_member'' then ''Join ''');
-- It is told above, to the Founder and nobody who covers.
select pg_temp.patch_q44('setup.after_setup_request_insert()', 'if new.status = ''pending'' then', 'if new.status = ''pending'' and new.kind <> ''hr_role'' then');
select pg_temp.patch_q44('setup.withdraw_unfit_requests(uuid)', 'and r.status = ''pending''', 'and r.status = ''pending'' and r.kind <> ''hr_role''');
select pg_temp.patch_q44('setup.apply_request(uuid)',
  'if not (r.kind = any (setup.request_kinds_for(p.role))) then', 'if r.kind <> ''hr_role'' and not (r.kind = any (setup.request_kinds_for(p.role))) then',
  'case r.kind
    when ''department_lead'' then', 'case r.kind
    when ''hr_role'' then
      if p.role in (''founder'', ''business_head'') then
        raise exception using errcode = ''22023'', message = ''This person has another post now; the request cannot be applied'';
      end if;
      -- The Business Head hears the answer from decide_setup_request, not twice.
      perform pg_catalog.set_config(''kiganto.hr_approved'', p.id::text, true);
      update public.people set role = ''hr'', role_changed_at = now() where id = p.id and role <> ''hr'';
      perform pg_catalog.set_config(''kiganto.hr_approved'', '''', true);
    when ''department_lead'' then');
select pg_temp.patch_q44('private.tell_the_other_one()', 'if me is null then', 'if me is null or pg_catalog.current_setting(''kiganto.hr_approved'', true) = new.id::text then');

create function private.tell_hr_answer(p_request uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.setup_requests;
begin
  select * into r from public.setup_requests x where x.id = p_request;
  perform setup.tell(p.id, 'access_decided',
    case r.status when 'approved' then alerts.name_of(r.person_id) || ' is HR now'
                  else 'Refused: HR for ' || alerts.name_of(r.person_id) end,
    alerts.name_of(public.current_person_id()) || case r.status when 'approved' then ' approved it.' else coalesce(': ' || r.decision_note, ' refused it.') end,
    '/people/' || r.person_id)
  from public.people p where p.role = 'business_head' or p.id = r.created_by;
end $$;
revoke all on function private.tell_hr_answer(uuid) from public, anon, authenticated;
select pg_temp.patch_q44('public.decide_setup_request(uuid, boolean, text)',
  '  if me is null or not v_found or', '  -- The Founder in person (user decision, 2026-12-27): not the Business Head, and nobody who covers for either.
  if v_found and r.kind = ''hr_role'' and public.my_role() is distinct from ''founder'' then
    raise exception using errcode = ''42501'', message = ''You cannot decide this request'';
  end if;
  if me is null or not v_found or',
  '  perform setup.close_notifications(''setup_request'', r.id);', '  perform setup.close_notifications(''setup_request'', r.id);
  if r.kind = ''hr_role'' then
    perform private.tell_hr_answer(r.id);
  end if;');

create function public.withdraw_hr_request(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.setup_requests;
begin
  select * into r from public.setup_requests x where x.id = p_request_id for update;
  if public.my_role() is distinct from 'business_head' or r.id is null or r.kind <> 'hr_role' then
    raise exception using errcode = '42501', message = 'You cannot take this request back';
  end if;
  if r.status <> 'pending' then
    raise exception using errcode = '22023', message = 'This request was already decided';
  end if;
  update public.setup_requests set status = 'withdrawn', decided_at = now(),
         decision_note = left('Taken back by ' || alerts.name_of(public.current_person_id()), 500) where id = r.id;
  perform setup.close_notifications('setup_request', r.id);
end $$;
comment on function public.withdraw_hr_request(uuid) is
  'P2-T11: the Business Head takes back that somebody should become HR, while the Founder has not decided. The person keeps the role they have.';

-- The card and the window (/people?setup_request=) say what they are meanwhile. Who covers for the Founder is not shown it.
select pg_temp.patch_q44('public.setup_request_card(uuid)',
  'v_delegate := r.approver_id <> me and', 'v_delegate := r.kind <> ''hr_role'' and r.approver_id <> me and',
  'when r.kind in (''brand_account_manager'', ''brand_member'') then ''a brand you cannot open''',
  'when r.kind = ''hr_role'' then ''HR''
    when r.kind in (''brand_account_manager'', ''brand_member'') then ''a brand you cannot open''',
  'v_current := case r.kind', 'v_current := case r.kind
    when ''hr_role'' then
      case when r.status = ''pending'' then ''Their role is '' || setup.role_label(p.role)
        || '' until the Founder approves, and they sign in as '' || p.work_email end',
  '''can_decide'', r.status = ''pending'' and', '''asked_by'', case when r.kind = ''hr_role'' then alerts.name_of(r.created_by) end,
    ''can_withdraw'', r.kind = ''hr_role'' and r.status = ''pending'' and public.my_role() = ''business_head'',
    ''can_decide'', r.status = ''pending'' and (r.kind <> ''hr_role'' or public.my_role() = ''founder'') and');

-- For a person's pages: what waits, or the last answer. The Founder, the Business Head and HR; nothing for anyone else.
create function public.hr_role_request(p_person_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'asked_by', alerts.name_of(r.created_by), 'asked_at', r.created_at,
                            'decided_at', r.decided_at, 'decision_note', r.decision_note,
                            'can_decide', r.status = 'pending' and public.my_role() = 'founder' and r.person_id <> public.current_person_id(),
                            'can_withdraw', r.status = 'pending' and public.my_role() = 'business_head')
  from public.setup_requests r
  where r.person_id = p_person_id and r.kind = 'hr_role' and (select private.holds('hr'))
  order by r.status = 'pending' desc, r.created_at desc, r.id limit 1;
$$;
comment on function public.hr_role_request(uuid) is
  'P2-T11: whether this person waits for the Founder to become HR, or how the Founder last answered. For the Founder, the Business Head and HR.';

-- The page says what was saved: the role they have, and that HR waits.
select pg_temp.patch_q44('public.change_person_place(uuid, public.app_role, uuid, uuid, uuid, jsonb)',
  'return v_to || ''{"changed": true}'';',
  'return (select jsonb_build_object(''role'', x.role, ''unit_id'', x.unit_id, ''department_id'', x.department_id, ''manager_id'', x.manager_id,
                                    ''changed'', true, ''hr_waits'', v_to ->> ''role'' = ''hr'' and x.role <> ''hr'')
          from public.people x where x.id = p.id);');
-- The New joiner panel, before Create.
select pg_temp.patch_q44('setup.joiner_checks(public.joiner_setups)',
  'else ''Role set'' end', 'when js.role = ''hr'' and public.my_role() is distinct from ''founder''
             then ''Role set. HR starts when the Founder approves; until then their role is Employee''
           else ''Role set'' end');
select pg_temp.patch_q44('private.home_card(text, uuid, text)',
  'from public.setup_requests s left join public.people p on p.id = s.person_id where s.id = p_id;',
  'from public.setup_requests s left join public.people p on p.id = s.person_id where s.id = p_id;
      label := regexp_replace(label, ''^Hr role'', ''HR role'');');

-- =====================================================================================================
-- B. A request about the Business Head: the Founder and who wrote it
-- =====================================================================================================
-- One rule for the row, the text, files, remarks and can_see_record; the policies say it again on the row's own columns.
create or replace function private.hr_requests_hidden(p_id uuid) returns table (summary text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select hr.summary from public.hr_requests hr
  where hr.id = p_id
    and (hr.person_id = public.current_person_id()
         or case when hr.founder_only then public.my_role() = 'founder' else private.holds('hr') end);  -- row and column
$$;
alter policy hr_requests_select on public.hr_requests using (
  person_id = (select public.current_person_id())
  or case when founder_only then (select public.my_role()) = 'founder' else (select private.holds('hr')) end);
alter policy hr_requests_update on public.hr_requests
  using (person_id = (select public.current_person_id())
         or case when founder_only then (select public.my_role()) = 'founder' else (select private.holds('hr')) end)
  with check ((person_id = (select public.current_person_id()) and status in ('open', 'cancelled'))
    or (person_id <> (select public.current_person_id()) and (select public.can_decide_request_of(person_id))
        and case when founder_only then (select public.my_role()) = 'founder' else (select private.holds('hr')) end));

select pg_temp.patch_q44('private.guard_hr_requests()',
  '    new.due_at := private.hr_request_due_at(now());', '    if new.founder_only and public.is_top() then
      raise exception using errcode = ''42501'', message = ''hr_requests: the Founder and the Business Head ask HR'';
    elsif new.founder_only and not public.founder_can_answer() then
      raise exception using errcode = ''P0001'', message = ''hr_requests: no Founder can sign in now, so nobody would read it'';
    end if;
    new.given_to_hr_at := null;
    new.due_at := private.hr_request_due_at(now());',
  '    if new.due_at is distinct from old.due_at then', '    if (new.founder_only, new.given_to_hr_at) is distinct from (old.founder_only, old.given_to_hr_at) then
      raise exception using errcode = ''42501'', message = ''hr_requests: who reads a request does not change after it was sent; only the Founder gives one to HR'';
    end if;
    if new.due_at is distinct from old.due_at then');

create function public.founder_can_answer() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.current_person_id() is not null and exists (select 1 from private.founders() f where f <> public.current_person_id());
$$;
comment on function public.founder_can_answer() is
  'P2-T11: whether a Founder can sign in now, so that a request about the Business Head has a reader. The form asks it before it offers that choice.';

create function public.give_request_to_hr(p_id uuid, p_seen timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.hr_requests;
begin
  select * into r from public.hr_requests x where x.id = p_id for update;
  -- One answer for a request that is not there, is not such a one, or is not the caller's to give.
  if public.my_role() is distinct from 'founder' or r.id is null or not r.founder_only or r.person_id = me then
    raise exception using errcode = '42501', message = 'You cannot give this request to HR';
  end if;
  if r.status not in ('open', 'in_progress') then
    raise exception using errcode = '22023', message = 'This request is answered or withdrawn already';
  end if;
  if r.updated_at is distinct from p_seen then
    raise exception using errcode = 'P0001', message = 'This request was changed after you opened the page';
  end if;
  update public.hr_requests x set founder_only = false, given_to_hr_at = now(), due_at = private.hr_request_due_at(now()) where x.id = r.id;
  perform setup.close_notifications('hr_request', r.id);
  perform private.tell_people_request(private.hr_people(r.person_id), 'decision_needed',
    'New HR request from ' || alerts.name_of(r.person_id), 'The Founder gave it to you. Answer by '
      || alerts.at_text((select x.due_at from public.hr_requests x where x.id = r.id)) || '.', 'hr-requests', 'hr_request', r.id);
  perform private.tell_people_request(array[r.person_id], 'access_decided', 'The Founder gave your request to HR',
    'HR, the Business Head and the Founder can read it now.', 'hr-requests', 'hr_request', r.id);
end $$;
comment on function public.give_request_to_hr(uuid, timestamptz) is
  'P2-T11: the Founder in person gives a request that only the Founder reads to HR; HR and the Business Head read it from then on. There is no way back.';
revoke all on function public.withdraw_hr_request(uuid), public.hr_role_request(uuid), public.founder_can_answer(),
  public.give_request_to_hr(uuid, timestamptz) from public, anon;
grant execute on function public.withdraw_hr_request(uuid), public.hr_role_request(uuid), public.founder_can_answer(),
  public.give_request_to_hr(uuid, timestamptz) to authenticated;

-- Who is told: the Founder only, and nobody who covers.
select pg_temp.patch_q44('private.after_people_request()',
  '  elsif tg_op = ''INSERT'' then', '  elsif tg_op = ''INSERT'' and new.founder_only then
    perform private.tell_people_request(array(select private.founders()), ''decision_needed'',
      ''A request only you can read'', ''Open it to see who wrote it. Answer by '' || alerts.at_text(new.due_at) || ''.'',
      ''hr-requests'', ''hr_request'', new.id);
  elsif tg_op = ''INSERT'' then',
  '''Your HR request was '' || new.status', 'case when new.founder_only then ''Your request to the Founder was '' else ''Your HR request was '' end || new.status');

-- Remarks: none can be started on any HR request (docs/03 §1), so nothing to add.

-- The audit log: an entry with one image of such a request is the Founder's. What came after it was given to HR is not.
alter policy audit_log_select on public.audit_log using (
  ((select public.is_top()) or table_name in (select private.reach_audit_tables()))
  and (coalesce(table_name, '') not in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments', 'reviews',
                                        'performance_reviews', 'hr_requests')
       or (select public.can_read_audit_content(id))));
select pg_temp.patch_q44('public.can_read_audit_content(bigint)',
  '  if a.table_name in (''reviews'', ''attachments'') then', '  if a.table_name = ''hr_requests'' and my <> ''founder''
     and ''true'' in (coalesce(a.before ->> ''founder_only'', ''''), coalesce(a.after ->> ''founder_only'', '''')) then
    return false;
  end if;
  if a.table_name in (''reviews'', ''attachments'') then');

-- KPI HR-05 is how fast HR answers. What HR never had, or got late, is not in it, nor in how many records it counts.
select pg_temp.patch_q44('kpi.hr_05(date, date)',
  'where q.was ->> ''status'' <> ''cancelled''', 'where q.was ->> ''status'' <> ''cancelled''
       and not exists (select 1 from public.hr_requests x where x.id = q.id and (x.founder_only or x.given_to_hr_at is not null))',
  'exists (select 1 from public.hr_requests x where x.created_at < (select kpi.day_end(p_to)))',
  'exists (select 1 from public.hr_requests x where x.created_at < (select kpi.day_end(p_to)) and not x.founder_only)');

-- HR's number: an HR person who wrote one themselves does not find it among the requests HR answers.
select pg_temp.patch_q44('private.home_facts(text)',
  'from public.hr_requests q where q.status in (''open'', ''in_progress'');', 'from public.hr_requests q where q.status in (''open'', ''in_progress'') and not q.founder_only;');
-- "Waiting for my decision" on the Founder's home; not for who covers.
select pg_temp.patch_q44('private.home_waiting()',
  '  union all
  select ''budget_plan'', ''budget_plan'',', '  union all
  select ''hr_request'', ''hr_request'', q.id, q.created_at, null, false, q.person_id
  from public.hr_requests q
  where public.my_role() = ''founder'' and q.founder_only and q.status in (''open'', ''in_progress'') and q.person_id <> me
  union all
  select ''budget_plan'', ''budget_plan'',');

drop function pg_temp.patch_q44(regprocedure, text[]);
