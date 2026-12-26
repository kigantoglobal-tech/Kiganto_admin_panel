-- P1-T21 round 3 (security R2-H1, coordinator decision): "never the HR sender" judged who STARTED the draft
-- (joiner_setups.created_by), not who SENT it. Any HR person may edit and send any draft, so an HR person
-- who is the Business Head's approvals delegate could send another HR person's draft and approve it, and
-- one HR person alone created a Portal Admin. Two fixes, both:
--   (a) no HR caller ever decides a joiner sheet or a setup request, in any capacity (own post, approvals
--       delegate), and no HR person is ever an approver (setup.approver_ok, setup.sheet_approver_ok); HR
--       delegates get no copies to decide (setup.tell_decider);
--   (b) the sender is recorded: joiner_setups.submitted_by (spec @sys), set by create_joiner, and excluded
--       with created_by everywhere the requester is (decide_joiner_setup, sheet_approver_ok,
--       joiner_sheet_review.can_decide, setup.requester_of / setup.senders_of, decide_setup_request,
--       setup_request_card.can_decide).
-- Every function below is 20261224400300_06_triggers_joiners_r2's latest body with only the lines marked
-- "P1-T21 r3" changed. Pinned in supabase/tests/triggers/joiner_setup.test.sql ("round 3").

alter table public.joiner_setups add column if not exists submitted_by uuid;
alter table public.joiner_setups add foreign key (submitted_by) references public.people(id);
create index if not exists joiner_setups_submitted_by_idx on public.joiner_setups (submitted_by);
comment on column public.joiner_setups.submitted_by is 'Which HR person sent it (never its decider, nor who started it) [filled by: sys]';
grant select (submitted_by) on public.joiner_setups to authenticated;

create or replace view public.joiner_setups_public with (security_invoker = true) as
select js.id, js.work_email, js.full_name, js.role, js.department_id, js.manager_id, js.joining_on, js.status,
       js.step, h.draft, js.checks, js.tools, js.policies, js.intro_meeting_at, js.buddy_id, js.welcome_note,
       js.sheet_setup_by, js.sheet_template_id, js.sheet_link, js.sheet_columns, js.person_id,
       js.created_person_at, js.cancelled_reason, js.created_at, js.created_by, js.updated_at, js.updated_by,
       js.approver_id, js.submitted_at, js.decided_at, js.decision_note, js.submitted_by
from public.joiner_setups js
left join lateral private.joiner_setups_hidden(js.id) h on true;
comment on view public.joiner_setups_public is 'joiner_setups with the private step (draft) for HR only (docs/09 §8).';

-- Everyone a request came from: the sheet's starter and sender, and whoever inserted it.
create or replace function setup.senders_of(p_request uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_remove(array[js.created_by, js.submitted_by, r.created_by], null), '{}'::uuid[])
  from public.setup_requests r left join public.joiner_setups js on js.id = r.joiner_setup_id
  where r.id = p_request;
$$;
comment on function setup.senders_of(uuid) is
  'P1-T21 r3 (R2-H1): the people a setup request came from (the sheet''s starter and sender, its inserter); none of them decides it.';

-- Who files the request: the HR person who sent the sheet it came from, else who started it, else its inserter.
create or replace function setup.requester_of(p_request uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(js.submitted_by, js.created_by, r.created_by)  -- P1-T21 r3: the sender first
  from public.setup_requests r left join public.joiner_setups js on js.id = r.joiner_setup_id
  where r.id = p_request;
$$;

-- May p_approver decide this request? Has access, is not the Portal Admin, not HR, not the person, not the
-- requester, and holds what the kind needs.
create or replace function setup.approver_ok(p_approver uuid, p_kind public.setup_request_kind,
                                             p_scope uuid, p_person uuid, p_requester uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id) and a.role <> 'portal_admin'
       and a.role <> 'hr'  -- P1-T21 r3: HR files setup requests and never decides one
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

-- May p_approver approve this submitted sheet? The Founder for a unit head post; else the Business Head,
-- or the Founder when there is no Business Head. Access; never HR, the Portal Admin, its starter or sender.
create or replace function setup.sheet_approver_ok(p_approver uuid, js public.joiner_setups) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(a.id) and a.id is distinct from js.created_by
       and a.id is distinct from js.submitted_by and a.role not in ('hr', 'portal_admin')  -- P1-T21 r3
       and case when setup.sheet_needs_founder(js) then a.role = 'founder'
                else a.role = 'business_head'
                     or (a.role = 'founder' and setup.holder('business_head', js.created_by) is null) end
    from public.people a where a.id = p_approver), false);
$$;

create or replace function private.guard_joiner_setups() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' or new.person_id is not null or new.created_person_at is not null
       or new.approver_id is not null or new.submitted_at is not null or new.decided_at is not null
       or new.decision_note is not null or new.submitted_by is not null then  -- P1-T21 r3: submitted_by
      raise exception using errcode = '42501',
        message = 'joiner_setups: a joiner sheet starts as a draft; Create makes the person or sends it for approval (docs/09 §8)';
    end if;
    return new;
  end if;
  if (new.person_id, new.created_person_at, new.approver_id, new.submitted_at, new.decided_at, new.decision_note,
      new.submitted_by)  -- P1-T21 r3
     is distinct from
     (old.person_id, old.created_person_at, old.approver_id, old.submitted_at, old.decided_at, old.decision_note,
      old.submitted_by) then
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
    -- P1-T21 r3: an HR delegate never decides a joiner sheet or a setup request, so gets no copy to decide.
    continue when exists (select 1 from public.people x where x.id = d and x.role = 'hr');
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                      record_type, record_id, actor_id, priority, on_behalf_of)
    values (d, p_kind, 'access', left(p_title, 200),
            left('For ' || alerts.name_of(p_approver) || ', whom you cover. ' || coalesce(p_body, ''), 280),
            '/people', p_link_query, p_record_type, p_record_id, me, v_priority, p_approver);
    n := n + 1;
  end loop;
  return n;
end $$;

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
  if me is null or not v_found or public.my_role() in ('portal_admin', 'hr')  -- P1-T21 r3: never HR
     or me = r.person_id or me is not distinct from v_requester
     or me = any (setup.senders_of(r.id))  -- P1-T21 r3: nobody it came from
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
    'can_decide', r.status = 'pending' and public.my_role() not in ('portal_admin', 'hr')  -- P1-T21 r3
                  and me <> r.person_id and me is distinct from v_requester
                  and not (me = any (setup.senders_of(r.id)))  -- P1-T21 r3
                  and (r.approver_id = me or v_delegate)
                  and setup.approver_ok(r.approver_id, r.kind, r.scope_id, r.person_id, v_requester));
end $$;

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
     set status = 'submitted', approver_id = v_approver, submitted_at = now(), decided_at = null, decision_note = null,
         submitted_by = me  -- P1-T21 r3: who sent it
   where id = js.id;
  perform setup.tell_decider(v_approver, 'setup_request',
    'Approve a new joiner: ' || btrim(js.full_name) || ', ' || setup.role_label(js.role),
    coalesce('Joins ' || to_char(js.joining_on, 'Dy DD Mon') || '. ', '') || alerts.name_of(me)
      || ' sent the joiner sheet. Approving it creates them.',
    'joiner_approval=' || js.id::text, 'joiner_setup', js.id, array[me]);
  return null;
end $$;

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
  if me is null or not found or public.my_role() in ('portal_admin', 'hr')  -- P1-T21 r3: never HR, in any capacity
     or me is not distinct from js.created_by or me is not distinct from js.submitted_by  -- P1-T21 r3: nor the sender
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
    perform setup.tell(coalesce(js.submitted_by, js.created_by), 'access_decided',  -- P1-T21 r3: the sender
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
  perform setup.tell(coalesce(js.submitted_by, js.created_by), 'access_decided',  -- P1-T21 r3: the sender
    'Approved: ' || btrim(js.full_name) || ' is in Kiganto OS. Add their private details',
    'Open the sheet to add the personal email, phone, date of birth and emergency contact. They go straight to the private record.',
    '/people', 'joiner=' || js.id::text);
  return 'created';
end $$;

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
    'submitted_by', alerts.name_of(coalesce(js.submitted_by, js.created_by)),  -- P1-T21 r3: the sender
    'approver_name', case when js.approver_id is not null then alerts.name_of(js.approver_id) end,
    'on_behalf_of_name', case when v_delegate then alerts.name_of(js.approver_id) end,
    'decided_at', js.decided_at, 'decision_note', js.decision_note, 'person_id', js.person_id,
    'submitted_by_id', js.submitted_by,
    'can_decide', js.status = 'submitted' and me is distinct from js.created_by
                  and me is distinct from js.submitted_by and public.my_role() <> 'hr'  -- P1-T21 r3
                  and (me = js.approver_id or v_delegate) and setup.sheet_approver_ok(js.approver_id, js));
end $$;

revoke all on function setup.senders_of(uuid), setup.requester_of(uuid),
  setup.approver_ok(uuid, public.setup_request_kind, uuid, uuid, uuid),
  setup.sheet_approver_ok(uuid, public.joiner_setups),
  setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[]), private.guard_joiner_setups()
  from public, anon, authenticated, service_role;
revoke all on function public.decide_setup_request(uuid, boolean, text), public.setup_request_card(uuid),
  public.create_joiner(uuid, jsonb), public.decide_joiner_setup(uuid, boolean, text), public.joiner_sheet_review(uuid)
  from public, anon;
grant execute on function public.decide_setup_request(uuid, boolean, text), public.setup_request_card(uuid),
  public.create_joiner(uuid, jsonb), public.decide_joiner_setup(uuid, boolean, text), public.joiner_sheet_review(uuid)
  to authenticated;
