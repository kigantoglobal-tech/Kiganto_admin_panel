-- P4-T06 (1 of 2): People (docs/02 F21, docs/04 §3 and §6; BUILD_PLAN P4-T06). The alert rule
-- joining_documents_due is the second file, 20261226061000_09_alert_rules_documents.
-- Nobody gains a row here: every policy stays as P1-T04 wrote it. The guards narrow what may be written,
-- and the functions answer only what docs/04 already gives the caller.
--
--   A. private.in_panel(what)       the Q-09 switch, settings.people_requests_in_panel. With "leave" or
--                                   "hr_requests" false nobody asks for one in the panel any more; what is
--                                   there stays readable and can still be decided. Missing = on (default).
--   B. private.refuse_id_number     no card, account, PAN or Aadhaar number in free text (G-07).
--   C. leave_requests               dates in order, at least one of the person's working days, no overlap
--                                   with another pending or approved request, none before joining or after
--                                   the last day; only the person (or HR) changes what was asked, only while
--                                   it is pending; leave that has started is cancelled by HR only. Who decides
--                                   stays with the policies and guard_request_decisions (P1-T04, P1-T04b).
--                                   No half days (the spec has no column) and no balances (Q-09).
--   D. hr_requests                  due_at is the database's: settings.hr_request_sla_working_hours after
--                                   the request; only the person changes the text.
--   E. policy_acknowledgements      only the person acknowledges, once, at the database's time;
--      public.assign_policy         HR assigns a policy to one person, a department or everyone.
--   F. employee_onboarding_items    whoever is not HR only ticks (P1-T04 left this open).
--   G. people_private               documents_due_on is the database's (joined_on + 2 days). HR reads and
--                                   saves the details through person_private and save_person_private, which
--                                   refuse a save made on an older copy. Nobody ticks their own documents.
--   H. leave_facts, team_away       working days and "may I decide this"; who in my team is away, without
--                                   the kind or the reason.
--   I. the bell                     the manager (a new one too) is told of a leave request, HR of an HR
--                                   request, the person of the outcome. Never the reason, the kind of leave
--                                   or the text.
--
-- Style (P1-T04b): guards are security invoker and act only on statements run as authenticated (the Data
-- API); seeds, migrations, service_role jobs and definer functions pass. Fixed messages, never a value.

-- =====================================================================================================
-- A. The switch (TODO(Q-09): on by default; HRMS takes over by setting it to false)
-- =====================================================================================================
create or replace function private.in_panel(p_what text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.value -> p_what from public.settings s where s.key = 'people_requests_in_panel')
                  is distinct from 'false'::jsonb, true);
$$;
comment on function private.in_panel(text) is
  'P4-T06 (Q-09): whether "leave" or "hr_requests" is asked for in the panel. True unless settings.people_requests_in_panel says false.';

-- =====================================================================================================
-- B. Identity and account numbers never go into free text (G-07)
-- =====================================================================================================
-- private.has_account_number (P2-T06) finds cards, accounts and PAN; this adds Aadhaar (12 digits, not
-- starting with 0 or 1, in one piece or 4-4-4 with one to three separators). A phone number written
-- 919876543210, +91 98765 43210 or 0091 98765 43210 is not one. Only 0091 before a mobile number counts as
-- +91: bank account numbers start with 00 too.
create or replace function private.refuse_id_number(p_text text, p_what text) returns void
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
declare
  v text := regexp_replace(p_text, '(^|[^0-9+])0091([ -]?[6-9][0-9]{4}[ -]?[0-9]{5})(?![0-9])', '\1+91\2', 'g');
begin
  if private.has_account_number(v)
     or v ~ '(^|[^0-9+])(?!91[6-9])[2-9][0-9]{11}($|[^0-9])'
     or v ~ '(^|[^0-9+])[2-9][0-9]{3}[^0-9A-Za-z]{1,3}[0-9]{4}[^0-9A-Za-z]{1,3}[0-9]{4}($|[^0-9])' then
    raise exception using errcode = '22023',
      message = p_what || ': this looks like a card, account, PAN or Aadhaar number; leave it out';
  end if;
end $$;
comment on function private.refuse_id_number(text, text) is
  'P4-T06 (G-07): refuses text that holds a card, account, PAN or Aadhaar number. The message never repeats the text.';

-- =====================================================================================================
-- C. Leave
-- =====================================================================================================
create or replace function private.guard_leave_requests() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  p record;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not private.in_panel('leave') then
      raise exception using errcode = '42501', message = 'leave_requests: leave is asked for in HRMS now';
    end if;
    new.decided_by := null;
    new.decided_at := null;
  else
    -- Leave already taken is part of the record: HR corrects it, and nobody their own.
    if old.status = 'approved' and new.status = 'cancelled' and old.from_date <= work.local_date(now())
       and (public.my_role() is distinct from 'hr' or old.person_id = public.current_person_id()) then
      raise exception using errcode = '42501', message = 'leave_requests: only HR cancels leave that has started';
    end if;
    if (new.from_date, new.to_date, new.kind, new.reason)
       is not distinct from (old.from_date, old.to_date, old.kind, old.reason) then
      return new;
    end if;
    if old.status is distinct from 'pending' or new.status is distinct from 'pending'
       or not (old.person_id = public.current_person_id() or public.my_role() = 'hr') then
      raise exception using errcode = '42501',
        message = 'leave_requests: only the person or HR changes a request, and only while it is waiting';
    end if;
  end if;

  if new.kind is null or new.kind not in ('casual', 'sick', 'earned', 'unpaid') then
    raise exception using errcode = '22023', message = 'leave_requests: the kind is casual, sick, earned or unpaid';
  end if;
  if new.to_date < new.from_date then
    raise exception using errcode = '22023', message = 'leave_requests: the last day is before the first day';
  end if;
  if new.to_date - new.from_date > 365 then
    raise exception using errcode = '22023', message = 'leave_requests: at most a year at a time';
  end if;
  select x.joined_on, x.exit_on, x.employment_status into p from public.people x where x.id = new.person_id;
  if p.employment_status = 'exited' or new.from_date < p.joined_on or new.to_date > p.exit_on then
    raise exception using errcode = '22023',
      message = 'leave_requests: these dates are before the joining date or after the last working day';
  end if;
  new.reason := nullif(btrim(new.reason), '');
  if length(new.reason) > 500 then
    raise exception using errcode = '22023', message = 'leave_requests: the reason is at most 500 characters';
  end if;
  perform private.refuse_id_number(new.reason, 'Reason');
  if work.working_days_between(new.from_date - 1, new.to_date, new.person_id) < 1 then
    raise exception using errcode = '22023', message = 'leave_requests: there is no working day in these dates';
  end if;
  -- One request at a time per person, so two saves cannot miss each other. The person and HR, the only
  -- ones who get here, read every request of the person.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('leave_requests:' || new.person_id));
  if exists (select 1 from public.leave_requests l
             where l.person_id = new.person_id and l.id <> new.id and l.status in ('pending', 'approved')
               and l.from_date <= new.to_date and l.to_date >= new.from_date) then
    raise exception using errcode = '22023', message = 'leave_requests: these dates overlap another request';
  end if;
  return new;
end $$;
comment on function private.guard_leave_requests() is
  'P4-T06: a leave request has dates in order with a working day in them, does not overlap another one, and is changed only by the person or HR while pending.';
create trigger guard_leave_requests before insert or update on public.leave_requests
  for each row execute function private.guard_leave_requests();

-- =====================================================================================================
-- D. HR requests and their response time
-- =====================================================================================================
create or replace function private.hr_request_due_at(p_from timestamptz) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.add_working_hours(p_from, coalesce(
    (select case when jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric between 1 and 900
                 then (s.value #>> '{}')::numeric end
     from public.settings s where s.key = 'hr_request_sla_working_hours'), 18));
$$;
comment on function private.hr_request_due_at(timestamptz) is
  'P4-T06: when an HR request is due: settings.hr_request_sla_working_hours (18 when unset or not 1 to 900) later, in working hours.';

create or replace function private.guard_hr_requests() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not private.in_panel('hr_requests') then
      raise exception using errcode = '42501', message = 'hr_requests: HR requests are raised in HRMS now';
    end if;
    new.due_at := private.hr_request_due_at(now());
    new.resolved_at := null;
  else
    if new.due_at is distinct from old.due_at then
      raise exception using errcode = '42501', message = 'hr_requests: due_at is set by the database (spec @sys)';
    end if;
    -- Back to open would let the text change after HR started.
    if old.status = 'in_progress' and new.status = 'open' then
      raise exception using errcode = '42501', message = 'hr_requests: a request HR has started does not go back to open';
    end if;
    if new.summary is not distinct from old.summary then
      return new;
    end if;
    if old.status is distinct from 'open' or new.status is distinct from 'open'
       or old.person_id is distinct from public.current_person_id() then
      raise exception using errcode = '42501',
        message = 'hr_requests: only the person changes the text, and only while HR has not started';
    end if;
  end if;
  new.summary := btrim(new.summary);
  if new.summary = '' or length(new.summary) > 1000 then
    raise exception using errcode = '22023', message = 'hr_requests: the request is 1 to 1,000 characters';
  end if;
  perform private.refuse_id_number(new.summary, 'Request');
  return new;
end $$;
comment on function private.guard_hr_requests() is
  'P4-T06: hr_requests.due_at is the database''s; the text is the person''s and fixed once HR has started.';
create trigger guard_hr_requests before insert or update on public.hr_requests
  for each row execute function private.guard_hr_requests();

-- =====================================================================================================
-- E. Policies: HR assigns, the person acknowledges
-- =====================================================================================================
create or replace function private.guard_policy_acknowledgements() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.acknowledged_at := null;
  else
    if new.person_id is distinct from old.person_id then
      raise exception using errcode = '42501', message = 'policy_acknowledgements: the person does not change';
    end if;
    if new.acknowledged_at is distinct from old.acknowledged_at then
      if old.acknowledged_at is not null or old.person_id is distinct from public.current_person_id() then
        raise exception using errcode = '42501',
          message = 'policy_acknowledgements: only the person acknowledges a policy, once';
      end if;
      new.acknowledged_at := now();
    end if;
    if (new.policy, new.assigned_on) is not distinct from (old.policy, old.assigned_on) then
      return new;
    end if;
    if new.acknowledged_at is not null or public.my_role() is distinct from 'hr' then
      raise exception using errcode = '42501',
        message = 'policy_acknowledgements: only HR corrects an assignment, and only before it is acknowledged';
    end if;
  end if;
  new.policy := btrim(new.policy);
  if new.policy = '' or length(new.policy) > 200 then
    raise exception using errcode = '22023', message = 'policy_acknowledgements: the policy name is 1 to 200 characters';
  end if;
  return new;
end $$;
comment on function private.guard_policy_acknowledgements() is
  'P4-T06: only the person acknowledges, once, at the database''s time; HR corrects an assignment before that.';
create trigger guard_policy_acknowledgements before insert or update on public.policy_acknowledgements
  for each row execute function private.guard_policy_acknowledgements();

-- To one person, a department, or everyone with access. Whoever already has the policy is left alone (a
-- new version is a new name), as in the New joiner panel. Invoker: policy_acknowledgements_insert (HR)
-- decides who may.
create or replace function public.assign_policy(p_policy text, p_person_id uuid default null,
                                                p_department_id uuid default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_policy text := btrim(p_policy);
  v_total int;
  v_new int;
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'assign_policy: only HR assigns a policy';
  end if;
  if coalesce(v_policy, '') = '' or length(v_policy) > 200 then
    raise exception using errcode = '22023', message = 'policy_acknowledgements: the policy name is 1 to 200 characters';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('assign_policy'));
  with chosen as (
    select p.id from public.people p
    where p.employment_status <> 'exited' and (p.exit_on is null or p.exit_on >= work.local_date(now()))
      and (p_person_id is null or p.id = p_person_id)
      and (p_department_id is null or p.department_id = p_department_id)
  ), added as (
    insert into public.policy_acknowledgements (person_id, policy, assigned_on)
    select c.id, v_policy, work.local_date(now()) from chosen c
    where not exists (select 1 from public.policy_acknowledgements a
                      where a.person_id = c.id and lower(a.policy) = lower(v_policy))
    returning 1
  )
  select (select count(*) from chosen), (select count(*) from added) into v_total, v_new;
  if v_total = 0 then
    raise exception using errcode = '22023', message = 'assign_policy: nobody to assign it to';
  end if;
  return jsonb_build_object('assigned', v_new, 'already', v_total - v_new);
end $$;
comment on function public.assign_policy(text, uuid, uuid) is
  'P4-T06: HR assigns a policy to a person, a department or everyone (docs/02 F21). Whoever already has it is skipped. Returns {assigned, already}.';

-- =====================================================================================================
-- F. The joiner checklist: whoever is not HR only ticks
-- =====================================================================================================
create or replace function private.guard_onboarding_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.person_id is distinct from old.person_id
     or (public.my_role() is distinct from 'hr'
         and (new.item, new.category, new.owner_id, new.due_on)
             is distinct from (old.item, old.category, old.owner_id, old.due_on)) then
    raise exception using errcode = '42501',
      message = 'employee_onboarding_items: only HR changes an item; its owner ticks it';
  end if;
  if old.done_at is null and new.done_at is not null and old.item like 'Joining documents%'
     and old.person_id = public.current_person_id() then
    raise exception using errcode = '42501', message = 'employee_onboarding_items: another HR person ticks your documents';
  end if;
  if new.done_at is not null then
    new.done_at := coalesce(old.done_at, now());
  end if;
  return new;
end $$;
comment on function private.guard_onboarding_items() is
  'P4-T06 (left open by P1-T04): an item''s owner and the Portal Admin only tick it; done_at is the database''s time.';
create trigger guard_onboarding_items before update on public.employee_onboarding_items
  for each row execute function private.guard_onboarding_items();

-- =====================================================================================================
-- G. Private details: HR only (docs/04 §5)
-- =====================================================================================================
-- TODO(user question, 2026-12-26): the Founder still reads documents_complete, one yes/no, through
-- people_private_select (P1-T03, 20261222143629_03_rls_org; docs/04 §5). If the answer is "HR only":
--   alter policy people_private_select on public.people_private using ((select public.my_role()) = 'hr');
-- plus documents_complete in audit.secret_columns(), docs/04, the spec and the pins in rls/10_org.
-- Every signed-in save, the definer functions included (auth.uid() is set then too).
create or replace function private.guard_people_private() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then
    new.documents_due_on := (select p.joined_on + 2 from public.people p where p.id = new.person_id);
    perform private.refuse_id_number(new.personal_phone, 'Personal phone');
    perform private.refuse_id_number(new.emergency_contact, 'Emergency contact');
    if new.person_id = public.current_person_id()
       and coalesce(new.documents_complete, false)
           is distinct from (case when tg_op = 'UPDATE' then coalesce(old.documents_complete, false) else false end) then
      raise exception using errcode = '42501', message = 'people_private: another HR person ticks your documents';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_people_private() is
  'P4-T06: people_private.documents_due_on is joined_on + 2 days (spec @sys); no account or identity number in the two text fields; nobody ticks their own documents.';
create trigger guard_people_private before insert or update on public.people_private
  for each row execute function private.guard_people_private();

-- Moving the joining date moves the day the documents are due.
create or replace function private.move_documents_due_on() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.people_private set documents_due_on = new.joined_on + 2 where person_id = new.id;
  return null;
end $$;
create trigger people_75_documents_due_on after update of joined_on on public.people
  for each row when (new.joined_on is distinct from old.joined_on)
  execute function private.move_documents_due_on();

-- "Joining documents received" on the checklist follows the flag both ways, so HR says it once.
create or replace function private.tick_joining_documents() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.documents_complete then
    perform setup.tick_item(new.person_id, 'Joining documents%');
  elsif tg_op = 'UPDATE' and old.documents_complete then
    update public.employee_onboarding_items set done_at = null
     where person_id = new.person_id and item like 'Joining documents%' and done_at is not null;
  end if;
  return null;
end $$;
create trigger people_private_70_tick_documents after insert or update of documents_complete on public.people_private
  for each row execute function private.tick_joining_documents();

-- The version is a fingerprint of the five fields the form edits (the table has no updated_at), so a moved
-- joining date does not refuse an open form.
create or replace function private.people_private_version(p_person_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select md5(jsonb_build_array(pp.personal_email, pp.personal_phone, pp.date_of_birth, pp.emergency_contact,
                               coalesce(pp.documents_complete, false))::text)
  from (select p_person_id as id) x left join public.people_private pp on pp.person_id = x.id;
$$;

create or replace function public.person_private(p_person_id uuid)
  returns table (personal_email text, personal_phone text, date_of_birth date, emergency_contact text,
                 documents_complete boolean, documents_due_on date, version text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'person_private: only HR reads the private details';
  end if;
  return query
  select pp.personal_email::text, pp.personal_phone, pp.date_of_birth, pp.emergency_contact,
         coalesce(pp.documents_complete, false), coalesce(pp.documents_due_on, p.joined_on + 2),
         private.people_private_version(p.id)
  from public.people p left join public.people_private pp on pp.person_id = p.id
  where p.id = p_person_id;
end $$;
comment on function public.person_private(uuid) is
  'P4-T06 (docs/04 §5): one person''s private details, for HR only, with the version a save must name. Nulls when nothing is recorded.';

create or replace function public.save_person_private(p_person_id uuid, p_version text, p_details jsonb,
                                                      p_documents_complete boolean) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  if public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'save_person_private: only HR saves the private details';
  end if;
  -- The person's row is the lock: two saves for the same person follow each other.
  perform 1 from public.people p where p.id = p_person_id for no key update;
  if not found then
    raise exception using errcode = '22023', message = 'save_person_private: no such person';
  end if;
  if p_version is distinct from private.people_private_version(p_person_id) then
    raise exception using errcode = '55000', message = 'save_person_private: these details changed since you opened them';
  end if;
  v := setup.private_row(p_details);
  insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth,
                                     emergency_contact, documents_complete)
  values (p_person_id, nullif(btrim(v ->> 'personal_email'), ''), nullif(btrim(v ->> 'personal_phone'), ''),
          nullif(v ->> 'date_of_birth', '')::date, nullif(btrim(v ->> 'emergency_contact'), ''),
          coalesce(p_documents_complete, false))
  on conflict (person_id) do update
     set personal_email = excluded.personal_email, personal_phone = excluded.personal_phone,
         date_of_birth = excluded.date_of_birth, emergency_contact = excluded.emergency_contact,
         documents_complete = excluded.documents_complete;
  return private.people_private_version(p_person_id);
end $$;
comment on function public.save_person_private(uuid, text, jsonb, boolean) is
  'P4-T06 (docs/04 §5): HR saves a person''s private details (an empty field is cleared). Refused with 55000 when they changed since p_version was read. Returns the new version.';

-- =====================================================================================================
-- H. Leave: working days, may I decide, and who is away
-- =====================================================================================================
create or replace function public.leave_facts(p_ids uuid[])
  returns table (id uuid, working_days int, can_decide boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select l.id, work.working_days_between(l.from_date - 1, l.to_date, l.person_id),
         l.status = 'pending' and l.person_id <> public.current_person_id()
           and public.can_decide_request_of(l.person_id)
           and (public.my_role() = 'hr' or public.can_manage_person(l.person_id))
  from public.leave_requests l
  where l.id = any (p_ids[1:500]);
$$;
comment on function public.leave_facts(uuid[]) is
  'P4-T06: for the leave requests the caller reads (RLS): the person''s working days in it, and whether leave_requests_update lets the caller decide it now.';

-- docs/02 F21, spec leave_requests ("Others see only who is away"): the approved leave of the caller's
-- team: their department, the people under the same manager, their manager and their line; everyone for
-- HR, the Founder and the Business Head. Never the kind or the reason, nor a request not approved. Not
-- further back than the Monday of the week a month ago, so nobody collects a history of absences.
create or replace function public.team_away(p_from date, p_to date)
  returns table (person_id uuid, person_name text, from_date date, to_date date)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, coalesce(p.display_name, p.full_name), l.from_date, l.to_date
  from private.me() me
  join public.people mine on mine.id = me.id
  join public.leave_requests l on l.status = 'approved' and l.from_date <= p_to and l.to_date >= p_from
  join public.people p on p.id = l.person_id
  where p_to - p_from between 0 and 62
    and l.to_date >= date_trunc('week', work.local_date(now()) - 31)::date
    and auth_hooks.person_has_access(p.id)
    and (me.role in ('hr', 'founder', 'business_head')
         or p.department_id = mine.department_id
         or p.manager_id = mine.manager_id
         or p.id = mine.manager_id
         or public.in_line_of(p.id))
  order by l.from_date, 2, p.id;
$$;
comment on function public.team_away(date, date) is
  'P4-T06 (docs/02 F21): who in the caller''s team is on approved leave between two days (at most 63, and about a month back): the name and the days, never the kind or the reason.';

-- =====================================================================================================
-- I. The bell (kinds decision_needed and access_decided, as the joiner approvals use them)
-- =====================================================================================================
create or replace function private.tell_people_request(p_people uuid[], p_kind text, p_title text, p_body text,
                                                       p_tab text, p_record_type text, p_record_id uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                    record_type, record_id, actor_id, priority)
  select distinct x, p_kind, 'access', left(p_title, 200), left(p_body, 280), '/people', 'tab=' || p_tab,
         p_record_type, p_record_id, public.current_person_id(), 'normal'::public.notif_priority
  from unnest(p_people) x
  where x is distinct from public.current_person_id() and auth_hooks.person_has_access(x);
$$;

create or replace function private.hr_people(p_not uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p.id), '{}') from public.people p
  where p.role = 'hr' and p.id is distinct from p_not and auth_hooks.person_has_access(p.id);
$$;

-- "24 Dec to 26 Dec", or one day.
create or replace function private.leave_days_text(p_from date, p_to date) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select alerts.day_text(p_from) || case when p_to > p_from then ' to ' || alerts.day_text(p_to) else '' end;
$$;

-- Asks whoever decides: the person's manager; HR when there is none with access, or while the manager covers
-- for the person (they cannot decide then, can_decide_request_of).
create or replace function private.ask_for_leave_decision(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  l public.leave_requests;
  v_manager uuid;
begin
  select * into l from public.leave_requests x where x.id = p_id;
  select p.manager_id into v_manager from public.people p where p.id = l.person_id;
  if not coalesce(auth_hooks.person_has_access(v_manager), false)
     or exists (select 1 from public.delegations d join public.people m on m.id = d.to_person_id
                where d.from_person_id = l.person_id and d.to_person_id = v_manager
                  and m.role not in ('founder', 'business_head')
                  and work.local_date(now()) between d.starts_on and d.ends_on) then
    v_manager := null;
  end if;
  perform private.tell_people_request(
    case when v_manager is null then private.hr_people(l.person_id) else array[v_manager] end,
    'decision_needed', alerts.name_of(l.person_id) || ' asked for leave',
    private.leave_days_text(l.from_date, l.to_date) || '. Approve or decline it.', 'leave', 'leave_request', l.id);
end $$;

-- A new manager takes over the requests that wait: the old message is done, the new manager is asked.
create or replace function private.after_manager_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  for v_id in select l.id from public.leave_requests l where l.person_id = new.id and l.status = 'pending' order by l.from_date loop
    perform setup.close_notifications('leave_request', v_id);
    perform private.ask_for_leave_decision(v_id);
  end loop;
  return null;
end $$;
create trigger people_75_leave_decider after update of manager_id on public.people
  for each row when (new.manager_id is distinct from old.manager_id)
  execute function private.after_manager_change();

create or replace function private.after_people_request() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_manager uuid;
  v_days text;
begin
  if me is null then
    return null;   -- a seed, a migration or a job
  end if;
  if tg_table_name = 'leave_requests' then
    v_days := private.leave_days_text(new.from_date, new.to_date);
    if tg_op = 'INSERT' then
      perform private.ask_for_leave_decision(new.id);
    elsif new.status is distinct from old.status then
      perform setup.close_notifications('leave_request', new.id);
      perform private.tell_people_request(array[new.person_id], 'access_decided',
        'Your leave was ' || new.status, v_days, 'leave', 'leave_request', new.id);
      select p.manager_id into v_manager from public.people p where p.id = new.person_id;
      if old.status = 'approved' and new.person_id = me and v_manager is not null then
        perform private.tell_people_request(array[v_manager], 'access_decided',
          alerts.name_of(me) || ' cancelled their leave', v_days, 'leave', 'leave_request', new.id);
      end if;
    end if;
  elsif tg_op = 'INSERT' then
    perform private.tell_people_request(private.hr_people(new.person_id), 'decision_needed',
      'New HR request from ' || alerts.name_of(new.person_id), 'Answer by ' || alerts.at_text(new.due_at) || '.',
      'hr-requests', 'hr_request', new.id);
  elsif new.status is distinct from old.status and new.status in ('resolved', 'cancelled') then
    perform setup.close_notifications('hr_request', new.id);
    perform private.tell_people_request(array[new.person_id], 'access_decided',
      'Your HR request was ' || new.status, null, 'hr-requests', 'hr_request', new.id);
  end if;
  return null;
end $$;
comment on function private.after_people_request() is
  'P4-T06: tells the manager of a leave request and HR of an HR request, and the person of the outcome. Never the reason, the kind of leave or the request''s text.';
create trigger leave_requests_70_tell after insert or update of status on public.leave_requests
  for each row execute function private.after_people_request();
create trigger hr_requests_70_tell after insert or update of status on public.hr_requests
  for each row execute function private.after_people_request();

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.in_panel(text), private.refuse_id_number(text, text), private.guard_leave_requests(),
  private.hr_request_due_at(timestamptz), private.guard_hr_requests(), private.guard_policy_acknowledgements(),
  private.guard_onboarding_items(), private.guard_people_private(), private.move_documents_due_on(),
  private.tick_joining_documents(), private.people_private_version(uuid),
  private.tell_people_request(uuid[], text, text, text, text, text, uuid), private.hr_people(uuid),
  private.after_people_request(), private.leave_days_text(date, date), private.ask_for_leave_decision(uuid),
  private.after_manager_change(),
  public.assign_policy(text, uuid, uuid), public.person_private(uuid),
  public.save_person_private(uuid, text, jsonb, boolean), public.leave_facts(uuid[]), public.team_away(date, date)
  from public, anon, authenticated;
-- The invoker guards call these three as the signed-in person.
grant execute on function private.in_panel(text), private.refuse_id_number(text, text),
  private.hr_request_due_at(timestamptz) to authenticated;
grant execute on function public.assign_policy(text, uuid, uuid), public.person_private(uuid),
  public.save_person_private(uuid, text, jsonb, boolean), public.leave_facts(uuid[]), public.team_away(date, date)
  to authenticated;
