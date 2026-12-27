-- P5 loose ends C (3): what a client from before the panel has signed. A SOW belongs to a deal, and such a client has no
-- deal, so its page said "No signed SOW yet" for ever and no month was planned (docs/02 F4, F6). sows.opportunity_id
-- could be empty all along, and a SOW without a deal was foreseen (P2-T02, P2-T04); only the way in was missing.
--
--   sows.csv        one row for each contract that was loaded from a file (18b): from, until, the day it was signed
--   sow_items.csv   its lines: the contract's number, the service, what, how many a month
--
--   Who          only who approves a SOW (Q-15), because a loaded one counts without another approval: the Business Head
--                (private.import_may_load), and the Founder, whom 20261227000000_35_full_rights lets send the file. The Head of Sales loads the contracts and
--                reads the scopes. TODO(user question, 2026-12-27), the coordinator's decision.
--   What         only a scope that was signed by the day its contract was loaded. A later one is a decision of today, so
--                it goes through a deal and its approval. None while the client has a deal between SOW and active, or a
--                deal's SOW in force, or both would be planned; and one at a time for a contract.
--   How          the SOW comes in signed, without an approval and without a message; approved_by stays empty, created_by
--                and sows.imported_on say who loaded it and when.
--   From when    its deliverables count from the day of the load (deliverables.in_force): no month before is opened, and
--                in the month of the load only the days from then on are due, as for any SOW that starts within a month.
--   How long     to its last day, or that of its contract once somebody decided to end it; not while the contract is paused.
--   A mistake    lines can be added for 30 days, and the whole scope can be taken back for as long while nothing was
--                delivered on it; after that it ends.
--                TODO(user question, 2026-12-27): 30 days is the builder's default.

-- =====================================================================================================
-- A. The column, and who
-- =====================================================================================================
alter table public.sows add column imported_on date;
comment on column public.sows.imported_on is 'Loaded from a file on this day: the signed scope of a client from before the panel; its deliverables count from then [filled by: sys]';
grant select (imported_on) on public.sows to authenticated;
create index on public.sows (contract_id) where imported_on is not null;

create function private.loads_sows() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.is_top() and private.import_may_load('sows'), false);
$$;
comment on function private.loads_sows() is
  'P5 loose ends C: who loads what clients from before the panel have signed, adds lines to it, ends it or takes it back: who approves a SOW (approve_sow) and may send the file. The one place that says so.';
revoke all on function private.loads_sows() from public, anon;
grant execute on function private.loads_sows() to authenticated;

-- A scope that came from a file, still counts, and is young enough to be corrected.
create function private.sow_from_file(p_sow uuid, p_days int default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sows s where s.id = p_sow and s.imported_on is not null and s.status = 'signed'
                   and (p_days is null or s.imported_on > work.local_date(now()) - p_days));
$$;
revoke all on function private.sow_from_file(uuid, int) from public, anon;
grant execute on function private.sow_from_file(uuid, int) to authenticated;

-- Is something of a deal being agreed or planned for this client? A deal has no client before onboarding, unless it was
-- linked, so until then it is found by the company's name. As the owner: the answer is yes or no.
create function private.deal_plans(p_brand uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.opportunities o join public.brands b on b.id = p_brand
                 where o.stage in ('sow', 'onboarding')
                   and (o.brand_id = b.id
                        or (o.brand_id is null and private.lead_company_key(o.company_name)
                                                   in (private.lead_company_key(b.name), private.lead_company_key(b.legal_name)))))
      or exists (select 1 from public.sows s
                 where s.brand_id = p_brand and s.opportunity_id is not null and s.status = 'signed'
                   and deliverables.in_force(s.id) && daterange(private.today(), null));
$$;
revoke all on function private.deal_plans(uuid) from public, anon;
grant execute on function private.deal_plans(uuid) to authenticated;

alter policy sows_insert on public.sows with check (
  (select public.can_edit_sow_for(brand_id, opportunity_id, contract_id))
  or (private.importing_sheet() is not distinct from 'sows' and opportunity_id is null and (select private.loads_sows())));
alter policy sow_items_insert on public.sow_items with check (
  (select public.can_edit_sow_line(sow_id, service_id, owner_department_id))
  or (private.importing_sheet() is not distinct from 'sow_items' and (select private.loads_sows())
      and (select private.sow_from_file(sow_id, 30))));

-- =====================================================================================================
-- B. The scope: one row of sows.csv
-- =====================================================================================================
create function private.load_sow(n public.sows) returns public.sows
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  c record;
  v_today date := work.local_date(now());
begin
  if n.opportunity_id is not null then
    raise exception using errcode = 'P0001', column = 'opportunity_id', message = 'the SOW of a deal is written on the deal''s page';
  end if;
  if n.contract_id is null then
    raise exception using errcode = 'P0001', column = 'contract_id', message = 'is required: the number of the contract this scope belongs to';
  end if;
  select k.brand_id, k.status, k.imported_on into c from public.contracts k where k.id = n.contract_id;
  if c.imported_on is null then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this contract was not loaded from a file; its SOW is written on the deal''s page';
  elsif c.status not in ('active', 'paused') then
    raise exception using errcode = 'P0001', column = 'contract_id', message = 'this contract is not running any more, so nothing is planned for it';
  elsif private.deal_plans(c.brand_id) then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this client has a deal with a SOW of its own, so its scope is written and approved there';
  end if;
  if n.start_on is null then
    raise exception using errcode = 'P0001', column = 'start_on', message = 'is required: the day this scope began';
  elsif not private.contract_start_ok(n.start_on) then
    raise exception using errcode = 'P0001', column = 'start_on',
      message = 'must lie between 1 January 2010 and one year from today; check the year';
  elsif n.end_on < v_today then
    raise exception using errcode = 'P0001', column = 'end_on',
      message = format('this scope was over on %s; give the end it has now, or leave it empty when it has none', to_char(n.end_on, 'YYYY-MM-DD'));
  end if;
  if n.signed_on is null then
    raise exception using errcode = 'P0001', column = 'signed_on', message = 'is required: the day the client signed it';
  elsif n.signed_on < '2010-01-01' then
    raise exception using errcode = 'P0001', column = 'signed_on', message = 'is before 2010; check the year';
  elsif n.signed_on > c.imported_on then
    raise exception using errcode = 'P0001', column = 'signed_on',
      message = format('was signed after the contract was loaded on %s; a new scope goes through a deal, where it is approved', to_char(c.imported_on, 'YYYY-MM-DD'));
  end if;
  -- One at a time for a contract, or two files could each find none.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sow.load:' || n.contract_id::text, 0));
  if exists (select 1 from public.sows s
             where s.contract_id = n.contract_id and s.status <> 'superseded' and coalesce(s.end_on >= v_today, true)) then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this contract has a scope that is not over; add the lines to that one, or give it a last day on the client''s page and load the next one when it is over';
  end if;
  n.brand_id := c.brand_id;
  n.version := private.next_sales_version('sows', null);
  n.status := 'signed';
  n.sent_on := null;
  n.file_url := null;
  n.imported_on := v_today;
  return n;
end $$;
comment on function private.load_sow(public.sows) is
  'P5 loose ends C: checks and completes one row of sows.csv: a scope signed by the day its contract was loaded, for a contract that still runs and has none.';
revoke all on function private.load_sow(public.sows) from public, anon;
grant execute on function private.load_sow(public.sows) to authenticated;

-- =====================================================================================================
-- C. The lines: one row of sow_items.csv
-- =====================================================================================================
create function private.load_sow_item() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  s record;
begin
  if current_user <> 'authenticated' or private.importing_sheet() is distinct from 'sow_items' then
    return new;
  end if;
  if new.sow_id is null then
    raise exception using errcode = 'P0001', column = 'sow_id', message = 'is required: the number of the contract this line belongs to';
  end if;
  select x.contract_id, x.imported_on into s from public.sows x where x.id = new.sow_id;
  if not private.sow_from_file(new.sow_id, 30) then
    raise exception using errcode = 'P0001', column = 'sow_id',
      message = case when s.imported_on is null then 'this SOW was not loaded from a file; its lines are written on the deal''s page'
                     else format('this scope was loaded on %s; lines are added to it for 30 days', to_char(s.imported_on, 'YYYY-MM-DD')) end;
  end if;
  if new.service_id is not null and not exists (
       select 1 from public.contract_services_public l
       where l.contract_id = s.contract_id and l.service_id = new.service_id and coalesce(l.end_on >= work.local_date(now()), true)) then
    raise exception using errcode = 'P0001', column = 'service_id',
      message = 'is not a service of this contract; load it with contract_services.csv first';
  end if;
  new.deliverable := nullif(btrim(new.deliverable), '');
  if new.quantity_per_month is null then
    raise exception using errcode = 'P0001', column = 'quantity_per_month', message = 'is required: how many a month';
  elsif not (new.quantity_per_month > 0 and new.quantity_per_month <= 10000) then
    raise exception using errcode = 'P0001', column = 'quantity_per_month', message = 'must be more than 0 and at most 10,000 a month';
  end if;
  new.archived_at := null;
  if exists (select 1 from public.sow_items i
             where i.sow_id = new.sow_id and i.service_id = new.service_id and i.archived_at is null
               and lower(regexp_replace(i.deliverable, '\s+', ' ', 'g')) = lower(regexp_replace(new.deliverable, '\s+', ' ', 'g'))) then
    raise exception using errcode = 'P0001', column = 'deliverable', message = 'this contract has this line already';
  end if;
  return new;
end $$;
comment on function private.load_sow_item() is
  'P5 loose ends C: checks one row of sow_items.csv: a line of a scope that was loaded in the last 30 days, for a service of its contract, with a quantity, once.';
revoke all on function private.load_sow_item() from public, anon, authenticated;
create trigger sow_items_05_load before insert on public.sow_items for each row execute function private.load_sow_item();

-- The month of the load is planned at once, as when a SOW is signed.
create function deliverables.after_loaded_line() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform deliverables.open_brand(s.brand_id) from public.sows s
  where s.id = new.sow_id and s.imported_on is not null and s.status = 'signed' and s.brand_id is not null;
  return null;
end $$;
revoke all on function deliverables.after_loaded_line() from public, anon, authenticated, service_role;
create trigger deliverables_open after insert on public.sow_items for each row execute function deliverables.after_loaded_line();

-- =====================================================================================================
-- D. The contract it belongs to
-- =====================================================================================================
-- An ended contract plans nothing (deliverables.in_force reads its decided last day, below). A paused one plans nothing
-- while it is paused; contracts keep only the pause that runs, so the days are kept here, as brand_stops does for a brand.
create table deliverables.contract_stops (
  contract_id uuid not null references public.contracts (id) on delete cascade,
  days daterange not null,
  id bigint generated always as identity primary key
);
create index on deliverables.contract_stops (contract_id);
alter table deliverables.contract_stops enable row level security;
revoke all on deliverables.contract_stops from public, anon, authenticated, service_role;
comment on table deliverables.contract_stops is
  'P5 loose ends C: days a contract that was loaded from a file was paused; nothing is due on its loaded scope then. Written by deliverables.after_contract_change.';
insert into deliverables.contract_stops (contract_id, days)
select c.id, daterange(coalesce(c.paused_on, c.imported_on), null) from public.contracts c where c.status = 'paused' and c.imported_on is not null;

-- =====================================================================================================
-- E. The shared functions, each changed where it stands
-- =====================================================================================================
do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_times int;
  v_def text;
begin
  for v_fn, v_times, v_old, v_new in values
    ('private.import_may_load(text)', 1, 'when ''business_head'' then p_sheet in (''brands'', ''brand_members'') or p_sheet in (''contracts'', ''contract_services'')',
     'when ''business_head'' then p_sheet in (''brands'', ''brand_members'') or p_sheet in (''contracts'', ''contract_services'', ''sows'', ''sow_items'')'),
    -- A line names its SOW by the number of the contract: sow_contract_number.
    ('private.import_nk(regclass)', 1, 'when ''invoices'' then ''number''',
     E'when ''invoices'' then ''number''\n           when ''sows'' then ''contract_number'''),
    ('private.import_ref(regclass,text,text,boolean,text)', 1, '  select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_type',
     '  if p_target = ''public.sows''::regclass and v_key = ''contract_number'' then
    select array(select to_jsonb(s.id) from public.sows s join public.contracts c on c.id = s.contract_id
                 where c.number = p_value and s.imported_on is not null and s.status = ''signed''
                   and coalesce(s.end_on >= work.local_date(now()), true) limit 2) into v_found;
    if cardinality(v_found) = 0 then
      raise exception using errcode = ''22023'', message = ''no scope was loaded for a contract with this number; load sows.csv first'';
    elsif cardinality(v_found) > 1 then
      raise exception using errcode = ''22023'', message = ''more than one scope of this contract is not over; give one of them a last day first'';
    end if;
    return v_found[1];
  end if;
  select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_type'),
    ('private.guard_sows()', 1, '    if num_nonnulls(new.approved_by, new.approved_at, new.review_requested_at, new.proposal_id) > 0 then',
     '    if new.imported_on is not null then
      raise exception using errcode = ''42501'', message = ''The day a SOW was loaded from a file is filled in by the system.'';
    end if;
    if private.importing_sheet() is not distinct from ''sows'' then
      return private.load_sow(new);
    end if;
    if num_nonnulls(new.approved_by, new.approved_at, new.review_requested_at, new.proposal_id) > 0 then'),
    ('private.guard_sows()', 1, '  if (new.version, new.written_by, new.proposal_id, new.approved_by, new.approved_at, new.review_requested_at)
     is distinct from (old.version, old.written_by, old.proposal_id, old.approved_by, old.approved_at, old.review_requested_at) then',
     '  if (new.version, new.written_by, new.proposal_id, new.approved_by, new.approved_at, new.review_requested_at, new.imported_on)
     is distinct from (old.version, old.written_by, old.proposal_id, old.approved_by, old.approved_at, old.review_requested_at, old.imported_on) then'),
    -- load_sow_item has checked it, and a signed scope from a file is not frozen for the lines of the same load.
    ('private.guard_sow_items()', 1, '  if tg_op = ''UPDATE'' then',
     '  if tg_op = ''INSERT'' and private.importing_sheet() is not distinct from ''sow_items'' and private.sow_from_file(new.sow_id, 30) then
    return null;
  end if;
  if tg_op = ''UPDATE'' then'),
    -- Versions without a deal follow each other within one contract: two loaded contracts of a client run side by side.
    ('private.after_sows()', 1, 'and s.opportunity_id is null and s.brand_id = new.brand_id',
     'and s.opportunity_id is null and s.brand_id = new.brand_id
               and s.contract_id is not distinct from new.contract_id'),
    ('deliverables.in_force(uuid)', 1, 'and s.opportunity_id is null and x.brand_id = s.brand_id',
     'and s.opportunity_id is null and x.brand_id = s.brand_id
                     and x.contract_id is not distinct from s.contract_id'),
    -- What came from a file counts from the day of the load.
    ('deliverables.in_force(uuid)', 1, 'greatest(s.start_on, s.signed_on)', 'greatest(s.start_on, s.signed_on, s.imported_on)'),
    ('deliverables.in_force(uuid)', 1, 'greatest(x.start_on, x.signed_on)', 'greatest(x.start_on, x.signed_on, x.imported_on)'),
    -- And ends with its contract, once somebody decided that end (an end date alone ends no contract).
    ('deliverables.in_force(uuid)', 1, 'least(s.end_on, n.next_day - 1)',
     'least(s.end_on, n.next_day - 1,
                     (select c.end_on from public.contracts c where c.id = s.contract_id and s.imported_on is not null
                        and (c.status = ''ended'' or c.end_decided_at is not null)))'),
    -- One that was taken back never counted.
    ('deliverables.in_force(uuid)', 1, 'select s.status, greatest(',
     'select s.status, s.status = ''superseded'' and s.imported_on is not null and s.signed_on is null as taken_back, greatest('),
    ('deliverables.in_force(uuid)', 1, 'when v.from_day is null or', 'when v.from_day is null or v.taken_back or'),
    -- Days its contract was paused are not due, and a month that was paused as a whole is not opened.
    ('deliverables.running(uuid)', 1, 'where x.brand_id = s.brand_id), ''{}'')',
     'where x.brand_id = s.brand_id), ''{}'')
         - coalesce((select range_agg(x.days) from deliverables.contract_stops x
                     where x.contract_id = s.contract_id and s.imported_on is not null), ''{}'')'),
    ('deliverables.lines_of(date,uuid)', 1, 'and deliverables.period(s.id) && daterange(p_month, (p_month + interval ''1 month'')::date)',
     'and deliverables.period(s.id) && daterange(p_month, (p_month + interval ''1 month'')::date)
    and (s.imported_on is null or deliverables.running(s.id) && daterange(p_month, (p_month + interval ''1 month'')::date))'),
    -- Nobody is behind in the month a scope was loaded: what was done before is not in the panel, and after one day a
    -- fraction of a piece is due. The home works out the same by itself.
    ('deliverables.standing(date,date,uuid)', 1, 'and p_today <@ f.running and',
     'and p_today <@ f.running and coalesce(deliverables.month_of(s.imported_on) < m.month, true) and'),
    ('private.home_deliverables()', 1, 'select s.id, s.brand_id, deliverables.running(s.id) as running from public.sows s',
     'select s.id, s.brand_id, deliverables.running(s.id) as running, coalesce(deliverables.month_of(s.imported_on) < v_month, true) as counts from public.sows s'),
    ('private.home_deliverables()', 1, 'and v_today <@ d.running and', 'and v_today <@ d.running and d.counts and')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> v_times * length(v_old) then
      raise exception 'P5 loose ends C: "%" was not found % time(s) in %', v_old, v_times, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;
comment on function private.import_may_load(text) is
  'P1-T18, P1-T24, P5: the import sheet rule (docs/04 §3): Portal Admin any sheet; Finance invoices, payments, people_costs; HR people, people_private, people_costs, holidays; Founder, Business Head, Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead brands and brand_members; the Business Head and the Head of Sales also contracts and contract_services, the Business Head also sows and sow_items. Rows are still written as the uploader.';
comment on function deliverables.in_force(uuid) is
  'P2-T04: the days a signed SOW version is in force: from the later of its start, its signing and (when it came from a file) the day of the load, to its end, the decided end of its contract (from a file) or the day before the next signed version of the deal, or of the contract when there is no deal, takes over. Empty for one that never was; null for one that is not signed.';

-- The contract is ended, paused, resumed or reopened: its months follow at once.
create function deliverables.after_contract_change() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'active' then   -- resumed, or reopened after it ended while it was paused
    update deliverables.contract_stops x
    set days = daterange(lower(x.days), greatest(lower(x.days), coalesce(new.status_on, private.today())))
    where x.contract_id = new.id and upper_inf(x.days) and not isempty(x.days);
  elsif new.status = 'paused' and not exists (
          select 1 from deliverables.contract_stops x where x.contract_id = new.id and upper_inf(x.days) and not isempty(x.days)) then
    insert into deliverables.contract_stops (contract_id, days) values (new.id, daterange(coalesce(new.paused_on, new.imported_on), null));
  end if;
  perform deliverables.open_brand(new.brand_id);
  return null;
end $$;
revoke all on function deliverables.after_contract_change() from public, anon, authenticated, service_role;
create trigger deliverables_open after insert or update of status, end_on, end_decided_at, paused_on on public.contracts
  for each row when (new.imported_on is not null) execute function deliverables.after_contract_change();

-- =====================================================================================================
-- F. Ending it, or taking it back
-- =====================================================================================================
-- Only for a scope from a file: any other is replaced by a new version of its deal.
--   end    p_last_day is the last day it is planned for
--   keep   a last day that is still ahead is taken off again
--   back   as if it had never been loaded: for 30 days, and only while no work was delivered on it, or that work would
--          stay behind on lines that count nowhere
-- p_seen: the version the person was looking at.
create function public.end_loaded_sow(p_id uuid, p_move text, p_last_day date, p_seen timestamptz) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s record;
  v_today date := work.local_date(now());
  v_now timestamptz;
begin
  select x.id, x.brand_id, x.start_on, x.end_on, x.status, x.imported_on, x.updated_at into s
  from public.sows x where x.id = p_id for update;
  if not found or s.imported_on is null or not private.loads_sows() then
    raise exception using errcode = '42501', message = 'You cannot end this scope.';
  end if;
  if s.updated_at is distinct from p_seen then
    raise exception using errcode = 'P0001', detail = 'stale', message = 'Someone changed this scope after you opened it. Load the new values and look again.';
  end if;
  if s.status <> 'signed' or s.end_on < v_today then
    raise exception using errcode = 'P0001', message = 'This scope is over already.';
  end if;
  case p_move
    when 'back' then
      if not private.sow_from_file(p_id, 30) then
        raise exception using errcode = 'P0001', message = 'This scope was loaded more than 30 days ago. Give it a last day instead.';
      elsif exists (select 1 from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id
                    where i.sow_id = p_id and (m.delivered_qty > 0 or m.correction_qty is not null)) then
        raise exception using errcode = 'P0001', message = 'Work was delivered on this scope already, so it cannot be taken back. Give it a last day instead.';
      end if;
      update public.sows x set status = 'superseded', signed_on = null where x.id = p_id returning x.updated_at into v_now;
    when 'end' then
      if p_last_day is null then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'Choose the last day.';
      elsif p_last_day < greatest(s.start_on, s.imported_on) then
        raise exception using errcode = 'P0001', column = 'end_on',
          message = 'That is before the first day that counts. Was it loaded wrongly? Then take it back.';
      elsif p_last_day > (v_today + interval '5 years')::date then
        raise exception using errcode = 'P0001', column = 'end_on', message = 'The last day is more than five years ahead. Check the year.';
      end if;
      update public.sows x set end_on = p_last_day where x.id = p_id returning x.updated_at into v_now;
    when 'keep' then
      if s.end_on is null then
        raise exception using errcode = 'P0001', message = 'This scope has no last day.';
      end if;
      update public.sows x set end_on = null where x.id = p_id returning x.updated_at into v_now;
    else
      raise exception using errcode = '22023', message = 'end_loaded_sow: end, keep or back';
  end case;
  perform deliverables.open_brand(s.brand_id);
  return v_now;
end $$;
comment on function public.end_loaded_sow(uuid, text, date, timestamptz) is
  'P5 loose ends C (docs/02 F6): gives a scope that was loaded from a file a last day, takes that day off again, or takes the scope back within 30 days of the load while nothing was delivered on it; for whoever loads them.';
revoke all on function public.end_loaded_sow(uuid, text, date, timestamptz) from public, anon;
grant execute on function public.end_loaded_sow(uuid, text, date, timestamptz) to authenticated;
