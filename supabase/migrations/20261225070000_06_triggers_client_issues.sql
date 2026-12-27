-- P2-T07 (1 of 2): client issues (docs/02 F14, docs/04 §3 Brands, Q-13): due times by severity and the
-- moves log, assign, answer, resolve, reopen, cancel. The alert rule is the second file,
-- 20261225071000_09_alert_rules_client_issues.
--
-- Who: unchanged (client_issues_select: can_see_brand; insert and update: can_edit_brand, that is the
-- Founder, the Business Head, the Head of Sales and the brand's Account Manager). The spec also names the
-- Team Lead on responded_at, resolved_at and status, but docs/04 §3 gives Team Leads the brand read only,
-- so no policy is widened here (P1-T03 decision 5 stands).
--
-- due_at     raised_on plus the working hours settings.client_issue_sla_hours gives the severity
--            (work.add_working_hours, G-09). The company calendar, not the owner's: the client waits the
--            same whoever answers, and reassigning does not move the time. Worked out when the issue is
--            logged, when raised_on or the severity changes before the answer, and when it is reopened after an
--            answer (from that moment). A later change of the setting or of the holidays does not move issues already logged.
-- status     open       logged, or reopened
--            responded  the client got a first answer (responded_at)
--            resolved   closed (resolved_at); an issue answered and solved at once goes straight here
--            cancelled  logged by mistake; only while nobody has answered (G-02: never deleted)
--   moves    open -> responded, resolved, cancelled; responded -> resolved;
--            resolved, cancelled -> open (reopen)
-- Reopening starts a new round (round 2, coordinator's choice): reopened_at is now, due_at is worked out from
-- it, responded_at and resolved_at are empty, and the times of the round before go to earlier_rounds, which
-- only this trigger writes. So a reopened issue is due again and can alert again, and its first answer stays
-- on record. AM-07, which measures answers against due_at, must count the earlier rounds too.
-- Reopening a cancelled issue that nobody ever answered only undoes the cancelling (round 3, coordinator's
-- decision): no new round, the same due_at, and its alert goes on where it was (alerts.run). Otherwise
-- cancelling and reopening would give a late issue new time.
-- A new owner is told (issue_assigned), unless they assigned themself.
-- Once due_at has passed, no change of the severity or raised_on may move it later: that would turn a late
-- answer into one in time (AM-07) and clear its alert. Only a reopening starts the time again.
-- The guard binds signed-in callers only, like P1-T04b's; due_at is worked out for every caller that does
-- not give one.

alter table public.client_issues
  add column if not exists reopened_at timestamptz,
  add column if not exists earlier_rounds jsonb;
comment on column public.client_issues.due_at is 'raised_on (or reopened_at) + SLA for the severity (settings) [filled by: sys]';
comment on column public.client_issues.responded_at is 'First answer to the client since it was raised or last reopened [filled by: am, tl]';
comment on column public.client_issues.reopened_at is 'When it was last reopened; the response time starts again from here [filled by: sys]';
comment on column public.client_issues.earlier_rounds is 'One entry per reopening: opened_at, due_at, responded_at, resolved_at, status before it [filled by: sys]';

-- =====================================================================================================
-- A. Due time
-- =====================================================================================================
-- TODO(Q-13): the defaults of QUESTIONS.md until the Founder answers: critical 2, high 4 working hours,
-- medium 1 and low 2 working days of 9 hours. settings.client_issue_sla_hours holds them; the same numbers
-- here only stand in for a missing or malformed setting, so an issue never goes without a due time.
create or replace function private.client_issue_sla_hours(p_severity public.severity) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select case when jsonb_typeof(s.value -> sv.v::text) = 'number' and (s.value ->> sv.v::text)::numeric > 0
                 then (s.value ->> sv.v::text)::numeric end
     from public.settings s where s.key = 'client_issue_sla_hours'),
    case sv.v when 'critical' then 2 when 'high' then 4 when 'medium' then 9 else 18 end)
  from (select coalesce(p_severity, 'medium'::public.severity) as v) sv;
$$;
comment on function private.client_issue_sla_hours(public.severity) is
  'P2-T07 (Q-13): working hours to answer a client issue of this severity (settings.client_issue_sla_hours).';

create or replace function private.client_issue_due(p_raised_on timestamptz, p_severity public.severity)
  returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.add_working_hours(p_raised_on, private.client_issue_sla_hours(p_severity));
$$;
comment on function private.client_issue_due(timestamptz, public.severity) is
  'P2-T07 (docs/02 F14): when a client issue must be answered: raised_on plus the severity''s working hours, on the company calendar.';

revoke all on function private.client_issue_sla_hours(public.severity),
  private.client_issue_due(timestamptz, public.severity) from public, anon;
grant execute on function private.client_issue_sla_hours(public.severity),
  private.client_issue_due(timestamptz, public.severity) to authenticated, service_role;

-- =====================================================================================================
-- B. Who may be named as the person who answers
-- =====================================================================================================
-- People who can open the brand anyway: its Account Manager, its current members (observers only watch),
-- the leads of departments with a live contract line on it, and the Head of Sales; never a Portal Admin, nor
-- a department lead whose role does not open brands (as can_see_brand_row). Naming someone gives them no
-- access, so nobody is named who could not read the issue. has_login is false until their first sign-in:
-- until then they can neither read the issue nor be told. Rows only for the brand's writers.
create or replace function public.client_issue_owners(p_brand_id uuid)
  returns table (person_id uuid, person_name text, has_login boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, coalesce(p.display_name, p.full_name), p.auth_user_id is not null
  from public.people p
  where public.can_edit_brand(p_brand_id)
    and auth_hooks.person_has_access(p.id)
    and p.role <> 'portal_admin'
    and (p.role = 'sales_head'
         or (p.role = 'account_manager'
             and exists (select 1 from public.brands b where b.id = p_brand_id and b.account_manager_id = p.id))
         or exists (select 1 from public.brand_members m
                    where m.brand_id = p_brand_id and m.person_id = p.id and m.role_on_brand <> 'observer'
                      and m.from_date <= (select private.today())
                      and (m.to_date is null or m.to_date >= (select private.today())))
         or (p.role in ('team_lead', 'digital_marketing_head', 'operations_head')
             and exists (select 1
                    from public.departments d
                    join public.services s on s.department_id = d.id
                    join public.contract_services cs on cs.service_id = s.id
                    join public.contracts c on c.id = cs.contract_id
                    where d.lead_person_id = p.id and c.brand_id = p_brand_id
                      and c.status in ('draft', 'active', 'paused')
                      and (cs.end_on is null or cs.end_on >= (select private.today())))))
  order by 2, 1;
$$;
comment on function public.client_issue_owners(uuid) is
  'P2-T07 (docs/02 F14): the people who may be named to answer a client issue of this brand; rows only for the brand''s writers (can_edit_brand).';
revoke all on function public.client_issue_owners(uuid) from public, anon;
grant execute on function public.client_issue_owners(uuid) to authenticated;

-- =====================================================================================================
-- C. The issue's flow
-- =====================================================================================================
create or replace function private.work_client_issues_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_api boolean := current_user = 'authenticated';
  v_now timestamptz := pg_catalog.now();
  v_moves constant text[] := '{status,responded_at,resolved_at,updated_at,updated_by}';
  v_opened timestamptz;    -- when this round started
  v_answered boolean;      -- the client was answered in this round or an earlier one
begin
  new.severity := coalesce(new.severity, 'medium');
  new.status := coalesce(new.status, 'open');

  if v_api then
    if btrim(new.summary) = '' then
      raise exception using errcode = '22023', message = 'Say what the client asked or complained about';
    end if;
    if new.raised_on > v_now and (tg_op = 'INSERT' or new.raised_on is distinct from old.raised_on) then
      raise exception using errcode = '22023', message = 'The client cannot have raised it in the future';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if v_api then
      if new.due_at is not null then
        raise exception using errcode = '42501',
          message = 'client_issues.due_at: worked out from the severity, never typed (docs/02 F14)';
      end if;
      if new.status <> 'open' or new.responded_at is not null or new.resolved_at is not null then
        raise exception using errcode = '22023', message = 'A new issue starts open; record the answer after logging it';
      end if;
      if new.reopened_at is not null or new.earlier_rounds is not null then
        raise exception using errcode = '42501', message = 'The earlier rounds of an issue are recorded, never typed';
      end if;
    end if;
    new.due_at := coalesce(new.due_at, private.client_issue_due(new.raised_on, new.severity));
  else
    v_opened := coalesce(old.reopened_at, old.raised_on);
    v_answered := old.responded_at is not null
                  or jsonb_path_exists(coalesce(old.earlier_rounds, '[]'), '$[*] ? (@.responded_at != null)');
    if v_api then
      if (new.reopened_at, new.earlier_rounds) is distinct from (old.reopened_at, old.earlier_rounds) then
        raise exception using errcode = '42501', message = 'The earlier rounds of an issue are recorded, never typed';
      end if;
      -- Its alert is keyed by the id: a new one would clear the alert and start its escalation again.
      if new.id is distinct from old.id then
        raise exception using errcode = '42501', message = 'client_issues.id: an issue keeps its id';
      end if;
      if new.brand_id is distinct from old.brand_id then
        raise exception using errcode = '42501', message = 'An issue stays with its brand; cancel it and log it on the other brand';
      end if;
      if new.due_at is distinct from old.due_at then
        raise exception using errcode = '42501',
          message = 'client_issues.due_at: worked out from the severity, never typed (docs/02 F14)';
      end if;
      if old.status in ('resolved', 'cancelled')
         and (to_jsonb(new) - v_moves) is distinct from (to_jsonb(old) - v_moves) then
        raise exception using errcode = '22023', message = 'This issue is closed; reopen it before changing it';
      end if;
      if (old.responded_at is not null and new.severity is distinct from old.severity)
         or (v_answered and new.raised_on is distinct from old.raised_on) then
        raise exception using errcode = '22023',
          message = 'The client was already answered, so the time it was raised and the severity stay as they were';
      end if;
      -- Logged means already raised; else raised_on could be moved to now before each due time, for ever.
      if new.raised_on is distinct from old.raised_on and new.raised_on > old.created_at then
        raise exception using errcode = '22023',
          message = 'The client raised it before it was logged';
      end if;
      if old.reopened_at is not null and new.raised_on is distinct from old.raised_on then
        raise exception using errcode = '22023',
          message = 'The issue was reopened, so the time it was raised stays as it was';
      end if;
      -- Two steps, so that due_at always belongs to the severity the issue is answered with.
      if new.status is distinct from old.status
         and (new.raised_on, new.severity) is distinct from (old.raised_on, old.severity) then
        raise exception using errcode = '22023',
          message = 'Change the severity or the time it was raised first, then the status';
      end if;

      if new.status is not distinct from old.status then
        if (new.responded_at, new.resolved_at) is distinct from (old.responded_at, old.resolved_at) then
          raise exception using errcode = '42501', message = 'The answer and resolve times change only with the status';
        end if;
      elsif (old.status = 'open' and new.status in ('responded', 'resolved'))
            or (old.status = 'responded' and new.status = 'resolved') then
        -- The first answer of a round is recorded once. The time may be given (the call was earlier today).
        if old.responded_at is not null then
          if new.responded_at is distinct from old.responded_at then
            raise exception using errcode = '42501', message = 'The first answer is already recorded and stays';
          end if;
        else
          new.responded_at := coalesce(new.responded_at, v_now);
          -- The page sends whole minutes: the minute the issue was raised or reopened in means from then on.
          if new.responded_at = date_trunc('minute', v_opened) then
            new.responded_at := v_opened;
          end if;
          if new.responded_at < v_opened or new.responded_at > v_now then
            raise exception using errcode = '22023',
              message = case when old.reopened_at is null then 'The answer is after the client raised it and not in the future'
                             else 'The answer is after the issue was reopened and not in the future' end;
          end if;
        end if;
        if new.status = 'resolved' then
          new.resolved_at := coalesce(new.resolved_at, v_now);
          if new.resolved_at < new.responded_at or new.resolved_at > v_now then
            raise exception using errcode = '22023', message = 'The resolve time is after the answer and not in the future';
          end if;
        elsif new.resolved_at is not null then
          raise exception using errcode = '22023', message = 'A resolve time goes with resolving the issue';
        end if;
      elsif old.status = 'open' and new.status = 'cancelled' then
        if v_answered then
          raise exception using errcode = '22023', message = 'The client was already answered, so resolve the issue instead of cancelling it';
        end if;
        new.responded_at := old.responded_at;
        new.resolved_at := old.resolved_at;
      elsif old.status in ('resolved', 'cancelled') and new.status = 'open' then
        null;  -- below
      else
        raise exception using errcode = '22023',
          message = format('An issue cannot go from %s to %s', old.status, new.status);
      end if;
    end if;
    if old.status = 'cancelled' and new.status = 'open' and not v_answered then
      new.responded_at := null;   -- the cancelling is undone: the due time stays
      new.resolved_at := null;
    elsif old.status in ('resolved', 'cancelled') and new.status = 'open' then
      new.earlier_rounds := coalesce(old.earlier_rounds, '[]') || jsonb_build_array(jsonb_build_object(
        'opened_at', v_opened, 'due_at', old.due_at, 'responded_at', old.responded_at,
        'resolved_at', old.resolved_at, 'status', old.status));
      new.reopened_at := v_now;
      new.responded_at := null;
      new.resolved_at := null;
      new.due_at := private.client_issue_due(v_now, new.severity);
    elsif new.responded_at is null
       and (new.raised_on, new.severity) is distinct from (old.raised_on, old.severity)
       and new.due_at is not distinct from old.due_at then
      new.due_at := private.client_issue_due(coalesce(new.reopened_at, new.raised_on), new.severity);
      if v_api and old.due_at <= v_now and new.due_at > old.due_at then
        raise exception using errcode = '22023',
          message = 'The time to answer has passed, so this change cannot give the issue more time';
      end if;
    end if;
  end if;

  -- A caller who may not write the brand is refused by the policy, not told who works on it.
  if v_api and new.owner_id is not null
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and public.can_edit_brand(new.brand_id)
     and not exists (select 1 from public.client_issue_owners(new.brand_id) o where o.person_id = new.owner_id) then
    raise exception using errcode = '22023',
      message = 'Pick someone who works on this brand, or add them to the brand first';
  end if;
  return new;
end $$;
comment on function private.work_client_issues_flow() is
  'P2-T07 (docs/02 F14): client_issues: due_at from the severity in working hours; for signed-in callers the moves open, responded, resolved, cancelled and reopen with their times, a closed issue frozen, and an owner who works on the brand.';
revoke all on function private.work_client_issues_flow() from public, anon, authenticated;

-- Issues logged before this migration get their due time.
update public.client_issues set due_at = private.client_issue_due(raised_on, severity) where due_at is null;

create trigger work_client_issues_flow before insert or update on public.client_issues
  for each row execute function private.work_client_issues_flow();

-- =====================================================================================================
-- D. The new owner is told
-- =====================================================================================================
-- Told by a signed-in person's assignment only (an import or a migration tells nobody), and never when they
-- assign themself (notify drops the actor). notify asks whether the owner can open the brand: an issue is not
-- a remark record type of its own, its remarks sit on the brand. The words name neither the client nor the
-- summary, which would go into an email or a push; the link names the brand by id for the same reason.
create or replace function private.work_client_issue_assigned() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := public.current_person_id();
begin
  if v_actor is null or new.owner_id is null or new.status in ('resolved', 'cancelled')
     or (tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id) then
    return null;
  end if;
  perform threads.notify(
    'issue_assigned', 'assigned', array[new.owner_id], v_actor,
    'A client issue was assigned to you',
    coalesce((select coalesce(p.display_name, p.full_name) from public.people p where p.id = v_actor), 'Someone')
      || case when new.responded_at is null
              then ' asks you to answer it by ' || to_char(new.due_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '.'
              else ' asks you to solve it. The client already has a first answer.' end,
    '/brands/' || new.brand_id, 'issue=' || new.id, 'brand', new.brand_id,
    p_group_base => 'client_issue:' || new.id);
  return null;
end $$;
comment on function private.work_client_issue_assigned() is
  'P2-T07 (docs/02 F14): tells the person a client issue is assigned to (issue_assigned), unless they assigned it to themself.';
revoke all on function private.work_client_issue_assigned() from public, anon, authenticated, service_role;

create trigger work_client_issue_assigned after insert or update of owner_id on public.client_issues
  for each row execute function private.work_client_issue_assigned();

-- =====================================================================================================
-- E. The notification kinds with issue_assigned
-- =====================================================================================================
-- BEGIN spec/notification_kinds.sql
-- Generated by spec/spec.py from NOTIFS. Do not edit by hand. A migration copies this file verbatim;
-- supabase/tests/schema/01_notification_kinds.test.sql pins the database to the same list.
-- Needs schemas threads (P1-T09) and delivery (P1-T12).

-- Kind, default priority (null = the caller passes it: alert_raised goes by severity) and whether a
-- person may mute it. 30 kinds.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', 'normal'::public.notif_priority, true),
    ('access_requested', 'normal'::public.notif_priority, true),
    ('alert_auto_resolved', 'normal'::public.notif_priority, true),
    ('alert_escalated', 'high'::public.notif_priority, false),
    ('alert_raised', null::public.notif_priority, false),
    ('call_claim_needed', 'high'::public.notif_priority, false),
    ('daily_update_reminder', 'low'::public.notif_priority, true),
    ('deal_amount', 'normal'::public.notif_priority, false),
    ('decision_needed', 'high'::public.notif_priority, false),
    ('digest', 'low'::public.notif_priority, true),
    ('issue_assigned', 'high'::public.notif_priority, false),
    ('meeting_conflict', 'high'::public.notif_priority, false),
    ('meeting_invite', 'normal'::public.notif_priority, true),
    ('new_joiner', 'normal'::public.notif_priority, true),
    ('remark_assigned', 'high'::public.notif_priority, false),
    ('remark_done_check', 'high'::public.notif_priority, false),
    ('remark_escalation', 'critical'::public.notif_priority, false),
    ('remark_mention', 'high'::public.notif_priority, false),
    ('remark_overdue', 'high'::public.notif_priority, false),
    ('remark_reopened', 'high'::public.notif_priority, false),
    ('remark_reply', 'normal'::public.notif_priority, true),
    ('remark_resolved', 'low'::public.notif_priority, true),
    ('role_changed', 'high'::public.notif_priority, false),
    ('setup_request', 'high'::public.notif_priority, false),
    ('task_approved', 'low'::public.notif_priority, true),
    ('task_assigned', 'normal'::public.notif_priority, true),
    ('task_due_soon', 'normal'::public.notif_priority, true),
    ('task_returned', 'high'::public.notif_priority, false),
    ('task_submitted', 'normal'::public.notif_priority, true),
    ('welcome', 'normal'::public.notif_priority, false);
$$;

-- Default channels per kind (in-app is always on): push, email (now, if_unread, digest, none or
-- by_severity) and WhatsApp (critical items only, for people who opted in).
create or replace function delivery.kind_channels()
  returns table (kind text, push boolean, email text, whatsapp boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', true, 'if_unread', false),
    ('access_requested', true, 'if_unread', false),
    ('alert_auto_resolved', true, 'if_unread', false),
    ('alert_escalated', true, 'now', true),
    ('alert_raised', true, 'by_severity', true),
    ('call_claim_needed', true, 'now', false),
    ('daily_update_reminder', true, 'none', false),
    ('deal_amount', true, 'if_unread', false),
    ('decision_needed', true, 'now', false),
    ('digest', false, 'now', false),
    ('issue_assigned', true, 'if_unread', false),
    ('meeting_conflict', true, 'now', false),
    ('meeting_invite', true, 'none', false),
    ('new_joiner', true, 'if_unread', false),
    ('remark_assigned', true, 'if_unread', false),
    ('remark_done_check', true, 'if_unread', false),
    ('remark_escalation', true, 'now', true),
    ('remark_mention', true, 'if_unread', false),
    ('remark_overdue', true, 'now', false),
    ('remark_reopened', true, 'if_unread', false),
    ('remark_reply', true, 'digest', false),
    ('remark_resolved', false, 'none', false),
    ('role_changed', true, 'now', false),
    ('setup_request', true, 'if_unread', false),
    ('task_approved', false, 'none', false),
    ('task_assigned', true, 'if_unread', false),
    ('task_due_soon', true, 'none', false),
    ('task_returned', true, 'if_unread', false),
    ('task_submitted', true, 'if_unread', false),
    ('welcome', false, 'now', false);
$$;
-- END spec/notification_kinds.sql
