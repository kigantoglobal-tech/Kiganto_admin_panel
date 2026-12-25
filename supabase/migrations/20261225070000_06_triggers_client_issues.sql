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
--            logged and again when raised_on or the severity changes before the first answer. A later change
--            of the setting or of the holidays does not move issues already logged.
-- status     open       logged, or reopened
--            responded  the client got a first answer (responded_at)
--            resolved   closed (resolved_at); an issue answered and solved at once goes straight here
--            cancelled  logged by mistake; only while nobody has answered (G-02: never deleted)
--   moves    open -> responded, resolved, cancelled; responded -> resolved;
--            resolved, cancelled -> open (reopen)
-- Reopening clears resolved_at and keeps responded_at and due_at: they measure the first answer (AM-07),
-- which a later reopening does not undo. A new complaint is a new issue with its own response time.
-- The guard binds signed-in callers only, like P1-T04b's; due_at is worked out for every caller that does
-- not give one.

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
-- the leads of departments with a live contract line on it, and the Head of Sales. Naming someone gives
-- them no access, so nobody is named who could not read the issue. Rows only for the brand's writers.
create or replace function public.client_issue_owners(p_brand_id uuid)
  returns table (person_id uuid, person_name text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, coalesce(p.display_name, p.full_name)
  from public.people p
  where public.can_edit_brand(p_brand_id)
    and auth_hooks.person_has_access(p.id)
    and (p.role = 'sales_head'
         or (p.role = 'account_manager'
             and exists (select 1 from public.brands b where b.id = p_brand_id and b.account_manager_id = p.id))
         or exists (select 1 from public.brand_members m
                    where m.brand_id = p_brand_id and m.person_id = p.id and m.role_on_brand <> 'observer'
                      and m.from_date <= (select private.today())
                      and (m.to_date is null or m.to_date >= (select private.today())))
         or exists (select 1
                    from public.departments d
                    join public.services s on s.department_id = d.id
                    join public.contract_services cs on cs.service_id = s.id
                    join public.contracts c on c.id = cs.contract_id
                    where d.lead_person_id = p.id and c.brand_id = p_brand_id
                      and c.status in ('draft', 'active', 'paused')
                      and (cs.end_on is null or cs.end_on >= (select private.today()))))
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
    end if;
    new.due_at := coalesce(new.due_at, private.client_issue_due(new.raised_on, new.severity));
  else
    if v_api then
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
      if old.responded_at is not null
         and (new.raised_on, new.severity) is distinct from (old.raised_on, old.severity) then
        raise exception using errcode = '22023',
          message = 'The client was already answered, so the time it was raised and the severity stay as they were';
      end if;

      if new.status is not distinct from old.status then
        if (new.responded_at, new.resolved_at) is distinct from (old.responded_at, old.resolved_at) then
          raise exception using errcode = '42501', message = 'The answer and resolve times change only with the status';
        end if;
      elsif (old.status = 'open' and new.status in ('responded', 'resolved'))
            or (old.status = 'responded' and new.status = 'resolved') then
        -- The first answer is recorded once. The time may be given (the call was earlier today).
        if old.responded_at is not null then
          if new.responded_at is distinct from old.responded_at then
            raise exception using errcode = '42501', message = 'The first answer is already recorded and stays';
          end if;
        else
          new.responded_at := coalesce(new.responded_at, v_now);
          if new.responded_at < new.raised_on or new.responded_at > v_now then
            raise exception using errcode = '22023', message = 'The answer is after the client raised it and not in the future';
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
        if old.responded_at is not null then
          raise exception using errcode = '22023', message = 'The client was already answered, so resolve the issue instead of cancelling it';
        end if;
        new.responded_at := old.responded_at;
        new.resolved_at := old.resolved_at;
      elsif old.status in ('resolved', 'cancelled') and new.status = 'open' then
        new.responded_at := old.responded_at;
        new.resolved_at := null;
      else
        raise exception using errcode = '22023',
          message = format('An issue cannot go from %s to %s', old.status, new.status);
      end if;
    end if;
    if new.responded_at is null
       and (new.raised_on, new.severity) is distinct from (old.raised_on, old.severity)
       and new.due_at is not distinct from old.due_at then
      new.due_at := private.client_issue_due(new.raised_on, new.severity);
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
