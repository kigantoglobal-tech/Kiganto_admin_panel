-- P5 loose ends A, round 3: ending, pausing, resuming and reopening a contract (docs/02 F20). No page could do it, so what
-- hangs on a contract of a client who left went on for good.
--
-- Who: whoever could change contracts.status before (contracts_update and the column guard: the Business Head and the Head
-- of Sales). public.move_contract runs as the caller; no policy and no guard is wider. What is new is that these steps
-- are taken through it only, with a day and a reason, so that each one can be read back.
--
--   end      the last day and a reason. A day ahead leaves the contract as it is until that day is over: end_decided_at says
--            it was decided, and private.end_due_contracts() ends it the night after. Today or earlier: ended at once.
--            An end date alone (a term that runs out) still ends nothing: such a contract waits to be renewed, and
--            renewal_due goes on asking.
--   keep     takes a planned end back. So does another end date, typed on a form: the plan was for the day it named.
--   pause    the day it is paused from, today or earlier; resume likewise.
--   reopen   an ended contract is active again, for 7 days after it was ended (TODO(user question, 2026-12-27)); later a
--            new contract is needed.
--
-- What reads a contract, and what changed there:
--   invoices_to_send (the list, invoice_not_sent, the home) and KPI AM-09   one rule, private.contract_billed: the month a
--            contract ends in is still asked for, and up to a decided end every month, whatever became of the brand;
--            not when it was paused when it ended.
--            Paused: not asked.
--   KPIs DMH-01 and DMH-07, the home's units and fees   private.contract_ran: they ask for the status of today for a day
--            that is over. A contract that has ended counts on the days it ran, its last day included.
--   renewal_due, the home's renewals (33b)          not for a contract whose end is decided.
--   Not changed, and right as they are: KPIs DMH-04, DMH-06 and the report KPIs of the departments (any status, by the
--            dates); SAL-06 (by the signing day); the home's contracts of the last 7 days (ended ones included);
--            deliverables.last_day (ended ones by their end); private.deal_contracts and the deal's gates (an ended contract
--            is no longer the deal's); who runs a client issue, and imports.
--   deliverables, client reports, brands.status     they go by the SOW and by the brand's own status, which is a decision
--            of its own.
--   access                                          a Team Lead or head who opens the brand only through a service of this
--            contract no longer does once it has ended (can_see_brand_row counts draft, active and paused), as before.

-- =====================================================================================================
-- A. The columns (spec contracts)
-- =====================================================================================================
alter table public.contracts
  add column status_on date,
  add column status_reason text,
  add column paused_on date,
  add column end_decided_at timestamptz,
  add column end_reason text,
  add column ended_at timestamptz;
comment on column public.contracts.status_on is 'The day the last end, pause, resuming or reopening counts from [filled by: sys]';
comment on column public.contracts.status_reason is 'Why it was last ended, paused, resumed or reopened, as typed on the Billing tab [filled by: sys]';
comment on column public.contracts.paused_on is 'Paused since; empty while it runs, and kept when it ends during the pause [filled by: sys]';
comment on column public.contracts.end_decided_at is 'When somebody decided to end it; after end_on the status becomes ended by itself [filled by: sys]';
comment on column public.contracts.end_reason is 'Why it is to end, kept through a pause until it has ended [filled by: sys]';
comment on column public.contracts.ended_at is 'When the status became ended; it can be reopened for 7 days from then [filled by: sys]';
-- No price among them (docs/04 §6): whoever reads the contract reads them.
grant select (status_on, status_reason, paused_on, end_decided_at, end_reason, ended_at) on public.contracts to authenticated;

-- The forms read the contract here (the fees are hidden in the table): whether an end is planned, and whether it ended.
create or replace view public.contracts_public with (security_invoker = true) as
select c.id, c.brand_id, c.opportunity_id, c.number, c.pricing_model, c.status, c.start_on, c.end_on,
       c.term_months, h.monthly_fee, h.one_time_fee, h.performance_terms, c.gst_rate, c.payment_terms_days,
       c.renewal_on, c.signed_on, c.signed_deed_url, c.approved_by, c.below_billing_rule,
       c.created_at, c.created_by, c.updated_at, c.updated_by, c.end_decided_at, c.ended_at
from public.contracts c
left join lateral private.contracts_hidden(c.id) h on true;

-- =====================================================================================================
-- B. The status moves through public.move_contract only
-- =====================================================================================================
-- "contracts_06": after what a contract may hold (contracts_05), before the guards that say who may write.
create function private.check_contract_move() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if num_nonnulls(new.status_on, new.status_reason, new.paused_on, new.end_decided_at, new.end_reason, new.ended_at) > 0 then
      raise exception using errcode = '42501', message = 'When and why a contract was ended or paused is filled in by the system.';
    end if;
    return new;
  end if;
  if pg_catalog.current_setting('kiganto.contract_move', true) is not distinct from new.id::text then
    return new;
  end if;
  if (new.status_on, new.status_reason, new.paused_on, new.end_decided_at, new.end_reason, new.ended_at)
     is distinct from (old.status_on, old.status_reason, old.paused_on, old.end_decided_at, old.end_reason, old.ended_at) then
    raise exception using errcode = '42501', message = 'When and why a contract was ended or paused is filled in by the system.';
  end if;
  -- Signing and cancelling stay as they were: draft to active, to cancelled and back. Back from cancelled a contract
  -- starts anew, with no end planned; one that was paused does not come back, or it would run again without a reason.
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    if old.paused_on is not null then
      raise exception using errcode = 'P0001', message = 'This contract was cancelled while it was paused. Make a new one.';
    end if;
    new.status_on := null;
    new.status_reason := null;
    new.end_decided_at := null;
    new.end_reason := null;
  end if;
  if new.status is distinct from old.status
     and (new.status in ('paused', 'ended') or old.status = 'ended' or (old.status = 'paused' and new.status <> 'cancelled')) then
    raise exception using errcode = '42501',
      message = 'A contract is ended, paused, resumed or reopened on the Billing tab of the brand, with the day and the reason.';
  end if;
  if new.end_on is distinct from old.end_on then
    if old.status = 'ended' then
      -- One that had ended before the panel is only corrected within the time before it was loaded: no invoice of this
      -- panel comes of it.
      if old.ended_at is not null or coalesce(new.end_on > coalesce(old.imported_on, old.end_on), true) then
        raise exception using errcode = 'P0001', column = 'end_on',
          message = 'This contract has ended, so its last day stays. Reopen it and end it again to change it.';
      end if;
    else
      -- Another end date, or none: the plan was for the day it named (docs/02 F20).
      new.end_decided_at := null;
      new.end_reason := null;
    end if;
  end if;
  return new;
end $$;
comment on function private.check_contract_move() is
  'P5 loose ends A: signed-in people end, pause, resume and reopen a contract through public.move_contract only, and never type when it was.';
revoke all on function private.check_contract_move() from public, anon, authenticated;
create trigger contracts_06_move before insert or update on public.contracts
  for each row execute function private.check_contract_move();

-- p_day: the last day (end), the day from which (pause, resume), or the last day it has from now on, empty for none (keep,
-- reopen). p_seen: the version the person was looking at. Returns the new version.
create function public.move_contract(p_id uuid, p_move text, p_day date, p_reason text, p_seen timestamptz) returns timestamptz
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  c record;
  v_today date := work.local_date(now());
  v_reason text := nullif(btrim(p_reason), '');
  v_now timestamptz;
begin
  -- Only a row the caller may update comes back.
  select k.id, k.status, k.start_on, k.end_on, k.status_on, k.paused_on, k.end_decided_at, k.ended_at, k.updated_at
    into c from public.contracts k where k.id = p_id for update;
  if not found or public.my_role() = 'finance' then
    raise exception using errcode = '42501', message = 'You cannot end, pause or reopen this contract.';
  end if;
  if c.updated_at is distinct from p_seen then
    raise exception using errcode = 'P0001', detail = 'changed', message = 'Someone changed this contract after you opened it.';
  end if;
  if v_reason is null or length(v_reason) not between 3 and 500 then
    raise exception using errcode = 'P0001', column = 'status_reason', message = 'Give a reason, in 3 to 500 characters.';
  end if;
  if private.has_account_number(v_reason) then
    raise exception using errcode = 'P0001', column = 'status_reason',
      message = 'This looks like a card, account or PAN number. Leave it out.';
  end if;
  perform pg_catalog.set_config('kiganto.contract_move', p_id::text, true);

  case p_move
    when 'end' then
      if c.status not in ('active', 'paused') then
        raise exception using errcode = 'P0001', message = 'Only a contract that is active or paused can be ended.';
      elsif p_day is null then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'Add the last day.';
      elsif p_day < c.start_on then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'The last day is before the contract started.';
      elsif p_day > (v_today + interval '5 years')::date then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'The last day is more than five years ahead. Check the year.';
      end if;
      update public.contracts k
      set end_on = p_day, status_on = p_day, status_reason = v_reason, end_decided_at = now(), end_reason = v_reason,
          -- Paused since nobody knows when (loaded so): paused when it ended all the same.
          paused_on = case when k.status = 'paused' and p_day <= v_today then coalesce(k.paused_on, p_day) else k.paused_on end,
          status = case when p_day > v_today then k.status else 'ended' end,
          ended_at = case when p_day > v_today then null else now() end
      where k.id = p_id returning k.updated_at into v_now;
    when 'keep' then
      if c.status not in ('active', 'paused') or c.end_decided_at is null then
        raise exception using errcode = 'P0001', message = 'No end is planned for this contract.';
      elsif p_day < v_today then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'The end date has passed already. Choose a later one, or leave it empty.';
      end if;
      update public.contracts k set end_on = p_day, status_on = v_today, status_reason = v_reason, end_decided_at = null, end_reason = null
      where k.id = p_id returning k.updated_at into v_now;
    when 'pause' then
      if c.status <> 'active' then
        raise exception using errcode = 'P0001', message = 'Only an active contract can be paused.';
      elsif p_day is null or p_day > v_today then
        raise exception using errcode = 'P0001', column = 'status_on', message = 'Choose today or an earlier day.';
      elsif p_day < c.start_on then
        raise exception using errcode = 'P0001', column = 'status_on', message = 'This day is before the contract started.';
      end if;
      update public.contracts k set status = 'paused', paused_on = p_day, status_on = p_day, status_reason = v_reason
      where k.id = p_id returning k.updated_at into v_now;
    when 'resume' then
      if c.status <> 'paused' then
        raise exception using errcode = 'P0001', message = 'Only a paused contract can be resumed.';
      elsif p_day is null or p_day > v_today then
        raise exception using errcode = 'P0001', column = 'status_on', message = 'Choose today or an earlier day.';
      elsif p_day < coalesce(c.paused_on, c.start_on) then
        raise exception using errcode = 'P0001', column = 'status_on', message = 'This day is before the pause began.';
      end if;
      update public.contracts k set status = 'active', paused_on = null, status_on = p_day, status_reason = v_reason
      where k.id = p_id returning k.updated_at into v_now;
    when 'reopen' then
      if c.status <> 'ended' then
        raise exception using errcode = 'P0001', message = 'Only a contract that has ended can be reopened.';
      -- TODO(user question, 2026-12-27): 7 days is the coordinator's default.
      elsif c.ended_at is null or c.ended_at < now() - interval '7 days' then
        raise exception using errcode = 'P0001', message = 'This contract ended more than 7 days ago, or before the panel. Make a new contract.';
      elsif p_day < v_today then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'The end date has passed already. Choose a later one, or leave it empty.';
      end if;
      update public.contracts k
      set status = 'active', end_on = p_day, paused_on = null, status_on = v_today, status_reason = v_reason, end_decided_at = null, end_reason = null, ended_at = null
      where k.id = p_id returning k.updated_at into v_now;
    else
      raise exception using errcode = '22023', message = 'move_contract: end, keep, pause, resume or reopen';
  end case;
  perform pg_catalog.set_config('kiganto.contract_move', '', true);
  if v_now is null then
    raise exception using errcode = '42501', message = 'You cannot end, pause or reopen this contract.';
  end if;
  return v_now;
end $$;
comment on function public.move_contract(uuid, text, date, text, timestamptz) is
  'P5 loose ends A (docs/02 F20): ends (now or after a day ahead), pauses, resumes or reopens a contract, or takes a planned end back, with the day and the reason; as the caller, so for whoever may change its status.';
revoke all on function public.move_contract(uuid, text, date, text, timestamptz) from public, anon;
grant execute on function public.move_contract(uuid, text, date, text, timestamptz) to authenticated;

-- =====================================================================================================
-- C. The night after the last day
-- =====================================================================================================
-- Only an end that somebody decided. One contract that cannot be saved does not hold back the others: everything that
-- reads contracts also looks at end_on, so nothing is asked for meanwhile, and the job tries again the next night.
create function private.end_due_contracts(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_n int := 0;
begin
  for v_id in
    select c.id from public.contracts c
    where c.status in ('active', 'paused') and c.end_decided_at is not null and c.end_on < work.local_date(p_now)
    order by c.id for update skip locked
  loop
    begin
      -- For the reason it was planned with, also when it was paused or resumed since.
      update public.contracts c
      set status = 'ended', ended_at = p_now, status_on = c.end_on, status_reason = coalesce(c.end_reason, c.status_reason),
          paused_on = case when c.status = 'paused' then coalesce(c.paused_on, c.end_on) end
      where c.id = v_id;
      v_n := v_n + 1;
    exception when others then
      raise warning 'end_due_contracts: contract % was not ended (%)', v_id, sqlstate;
    end;
  end loop;
  return v_n;
end $$;
comment on function private.end_due_contracts(timestamptz) is
  'P5 loose ends A: contracts whose decided last day is over become ended. Nightly on staging and production; owner only (pg_cron).';

create function private.schedule_contract_jobs(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'contract job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'the contract job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- 18:35 UTC = 00:05 IST, before the month's deliverables (00:30) and the KPIs (01:00).
  perform cron.schedule('kiganto-contracts-end', '35 18 * * *', $j$select private.end_due_contracts()$j$);
end $$;
comment on function private.schedule_contract_jobs(boolean) is
  'P5 loose ends A: schedules the nightly end of contracts (idempotent; staging and production only). postgres only.';
revoke all on function private.end_due_contracts(timestamptz), private.schedule_contract_jobs(boolean)
  from public, anon, authenticated, service_role;
select private.schedule_contract_jobs(true);

-- =====================================================================================================
-- D. The readers, each changed where it stands
-- =====================================================================================================
-- Is the monthly invoice of a contract asked for in p_month (its first day)? The one answer for the list, the alert, the
-- home and KPI AM-09. Every caller adds what is its own: the day it is due by, and not in the month it was loaded.
create function private.contract_billed(p_status public.contract_status, p_pricing public.pricing_model, p_start date, p_end date,
                                        p_paused date, p_end_decided boolean, p_brand public.brand_status, p_month date) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_pricing <> 'project' and p_start < m.next and coalesce(p_end >= p_month, true)
                  and case p_status
                        -- A brand that is paused or gone is not billed on, unless it is agreed until when: then up to
                        -- that day, as it would be had the brand's status not changed.
                        when 'active' then p_brand in ('active', 'notice') or p_end_decided
                        -- Its last month, unless it was paused on its last day.
                        when 'ended' then p_end < m.next and coalesce(p_paused > p_end, true)
                        else false end, false)
  from (select (p_month + interval '1 month')::date as next) m;
$$;
comment on function private.contract_billed(public.contract_status, public.pricing_model, date, date, date, boolean, public.brand_status, date) is
  'P5 loose ends A (docs/02 F20): the monthly invoice of a contract is asked for in this month. Used by public.invoices_to_send and KPI AM-09.';
revoke all on function private.contract_billed(public.contract_status, public.pricing_model, date, date, date, boolean, public.brand_status, date)
  from public, anon;
grant execute on function private.contract_billed(public.contract_status, public.pricing_model, date, date, date, boolean, public.brand_status, date)
  to authenticated, service_role;

-- Did a contract run on that day? Active and within its dates; or ended since, with that day before its end and not paused.
create function private.contract_ran(p_status public.contract_status, p_start date, p_end date, p_paused date, p_day date) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_start <= p_day and coalesce(p_end >= p_day, true)
                  and (p_status = 'active' or (p_status = 'ended' and p_end is not null and coalesce(p_paused > p_day, true))), false);
$$;
comment on function private.contract_ran(public.contract_status, date, date, date, date) is
  'P5 loose ends A: a contract ran on this day, also when it has ended since. For KPIs that are worked out the night after, and the home.';
revoke all on function private.contract_ran(public.contract_status, date, date, date, date) from public, anon, authenticated, service_role;

do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('public.invoices_to_send(date)',
     '((b.status in (''active'', ''notice'') and c.status = ''active'' and c.pricing_model <> ''project''
          and c.start_on < (d.month + interval ''1 month'')::date and (c.end_on is null or c.end_on >= d.month))',
     '(private.contract_billed(c.status, c.pricing_model, c.start_on, c.end_on, c.paused_on, c.end_decided_at is not null, b.status, d.month)'),
    ('kpi.am_09(date,date)', 'c.was ->> ''status'' = ''active'' and (c.was ->> ''start_on'')::date <= p_from + 4',
     'private.contract_billed((c.was ->> ''status'')::public.contract_status, (c.was ->> ''pricing_model'')::public.pricing_model,
             (c.was ->> ''start_on'')::date, (c.was ->> ''end_on'')::date, (c.was ->> ''paused_on'')::date, c.was ->> ''end_decided_at'' is not null,
             (w.was ->> ''status'')::public.brand_status, p_from)
             and (c.was ->> ''start_on'')::date <= p_from + 4'),
    ('kpi.am_09(date,date)', E'\n             and w.was ->> ''status'' in (''active'', ''notice'') as owed', E'\n             as owed'),
    ('alerts.rule_renewal_due(timestamptz)', 'b.status <> ''churned'' and c.status = ''active''', 'b.status <> ''churned'' and c.status = ''active'' and c.end_decided_at is null'),
    ('kpi.agency_brands(date,date,public.contract_status[])', 'c.status = any (p_statuses)',
     '(c.status = any (p_statuses) or (''active'' = any (p_statuses) and private.contract_ran(c.status, c.start_on, c.end_on, c.paused_on, p_to)))'),
    ('kpi.dmh_07(date,date)', '(c.status = ''active'' and c.start_on <= p_to and coalesce(c.end_on >= p_to, true))',
     'private.contract_ran(c.status, c.start_on, c.end_on, c.paused_on, p_to)'),
    ('private.home_brand_units()', 'c.status = ''active'' and c.start_on <= t.day and coalesce(c.end_on >= t.day, true)',
     'private.contract_ran(c.status, c.start_on, c.end_on, c.paused_on, t.day)'),
    ('private.home_top_fees()', 'k.status = ''active'' and k.start_on <= t.day and coalesce(k.end_on >= t.day, true)',
     'private.contract_ran(k.status, k.start_on, k.end_on, k.paused_on, t.day)')
  loop
    v_def := replace(pg_get_functiondef(v_fn::regprocedure), chr(13), '');
    v_old := replace(v_old, chr(13), '');
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends A: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, replace(v_new, chr(13), ''));
  end loop;
end $$;

-- =====================================================================================================
-- E. What happened to a brand's contracts
-- =====================================================================================================
-- From the audit log, which only the Founder and the Portal Admin read themselves. For whoever reads the contracts.
-- what: started, end_planned, end_withdrawn, ended, paused, resumed, reopened, cancelled.
create function public.contract_history(p_brand_id uuid)
  returns table (contract_id uuid, at timestamptz, what text, day date, reason text, who text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select e.record_id, e.at, e.what,
         case e.what when 'end_planned' then (e.after ->> 'end_on')::date when 'ended' then (e.after ->> 'end_on')::date
                     when 'paused' then (e.after ->> 'status_on')::date when 'resumed' then (e.after ->> 'status_on')::date
                     when 'end_withdrawn' then (e.after ->> 'end_on')::date when 'reopened' then (e.after ->> 'end_on')::date end,
         -- The night job ends a contract for the reason it was planned with; a plan that went with its date has none.
         case when e.after ->> 'status_reason' is distinct from e.before ->> 'status_reason' or e.what = 'ended'
              then e.after ->> 'status_reason' end,
         case when e.actor_id is null then 'Kiganto OS' else alerts.name_of(e.actor_id) end
  from (
    select a.id, a.record_id, a.at, a.actor_id, a.before, a.after,
           case when a.before ->> 'status' <> a.after ->> 'status' then
                  case when a.before ->> 'status' = 'ended' then 'reopened'
                       when a.before ->> 'status' = 'paused' and a.after ->> 'status' = 'active' then 'resumed'
                       when a.after ->> 'status' = 'active' then 'started'
                       when a.after ->> 'status' in ('ended', 'paused', 'cancelled') then a.after ->> 'status' end
                when a.after ->> 'end_decided_at' is not null and a.after ->> 'end_decided_at' is distinct from a.before ->> 'end_decided_at' then 'end_planned'
                when a.after ->> 'end_decided_at' is null and a.before ->> 'end_decided_at' is not null then 'end_withdrawn' end as what
    from public.audit_log a join public.contracts c on c.id = a.record_id
    where a.table_name = 'contracts' and a.action = 'update' and c.brand_id = p_brand_id
      and (select public.can_see_brand_fees(p_brand_id))) e
  where e.what is not null
  order by e.at desc, e.id desc
  limit 200;
$$;
comment on function public.contract_history(uuid) is
  'P5 loose ends A: when the contracts of a brand were started, ended, paused, resumed, reopened or cancelled, by whom and why (from the audit log), for whoever reads its contracts. No amounts.';
revoke all on function public.contract_history(uuid) from public, anon;
grant execute on function public.contract_history(uuid) to authenticated;
