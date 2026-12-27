-- P5 loose ends C (3): what a client from before the panel has signed. A SOW belongs to a deal, and such a client has no
-- deal, so its page said "No signed SOW yet" for ever and no month was planned (docs/02 F4, F6). sows.opportunity_id
-- could be empty all along, and a SOW without a deal was foreseen (P2-T02, P2-T04); only the way in was missing.
--
--   sows.csv        one row for each contract that was loaded from a file (18b): from, until, the day it was signed
--   sow_items.csv   its lines: the contract's number, the service, what, how many a month
--
--   Who          whoever loads contracts (private.import_may_load). No other write right changes.
--   What         only a scope that was signed by the day its contract was loaded. A later one is a decision of today, so
--                it goes through a deal and the approval of the Business Head or the Founder (Q-15). That also keeps a
--                file from being a way past that approval.
--   How          the SOW comes in signed, without an approval and without a message; approved_by stays empty, created_by
--                and sows.imported_on say who loaded it and when.
--   From when    its deliverables count from the day of the load (deliverables.in_force): no month before is opened, and
--                in the month of the load only the days from then on are due, as for any SOW that starts within a month.
--   A mistake    lines can be added for 30 days, and the whole scope can be taken back for as long; after that it ends.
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
  select coalesce(private.import_may_load('sows') and public.my_role() <> 'portal_admin', false);
$$;
comment on function private.loads_sows() is
  'P5 loose ends C: whoever loads contracts from a file also loads what those clients have signed, and ends or takes back such a scope. The Portal Admin may send any file and writes no business record.';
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
             where s.contract_id = n.contract_id and s.status <> 'superseded' and coalesce(s.end_on >= n.start_on, true)) then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this contract has a scope already; end it or take it back on the client''s page first';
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
-- D. The shared functions, each changed where it stands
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
    ('private.import_may_load(text)', 2, 'p_sheet in (''contracts'', ''contract_services'')',
     'p_sheet in (''contracts'', ''contract_services'', ''sows'', ''sow_items'')'),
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
    -- One that was taken back never counted.
    ('deliverables.in_force(uuid)', 1, 'select s.status, greatest(',
     'select s.status, s.status = ''superseded'' and s.imported_on is not null and s.signed_on is null as taken_back, greatest('),
    ('deliverables.in_force(uuid)', 1, 'when v.from_day is null or', 'when v.from_day is null or v.taken_back or')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> v_times * length(v_old) then
      raise exception 'P5 loose ends C: "%" was not found % time(s) in %', v_old, v_times, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;
comment on function private.import_may_load(text) is
  'P1-T18, P1-T24, P5: the import sheet rule (docs/04 §3): Portal Admin any sheet; Finance invoices, payments, people_costs; HR people, people_private, people_costs, holidays; Founder, Business Head, Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead brands and brand_members; the Business Head and the Head of Sales also contracts, contract_services, sows and sow_items. Rows are still written as the uploader.';
comment on function deliverables.in_force(uuid) is
  'P2-T04: the days a signed SOW version is in force: from the later of its start, its signing and (when it came from a file) the day of the load, to its end or the day before the next signed version of the deal, or of the contract when there is no deal, takes over. Empty for one that never was; null for one that is not signed.';

-- =====================================================================================================
-- E. Ending it, or taking it back
-- =====================================================================================================
-- Only for a scope from a file: any other is replaced by a new version of its deal. p_last_day: the last day it is
-- planned for; empty takes the scope back, as if it had never been loaded (months that are over keep what they show).
-- p_seen: the version the person was looking at.
create function public.end_loaded_sow(p_id uuid, p_last_day date, p_seen timestamptz) returns timestamptz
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
  if p_last_day is null then
    if not private.sow_from_file(p_id, 30) then
      raise exception using errcode = 'P0001', message = 'This scope was loaded more than 30 days ago. Give it a last day instead.';
    end if;
    update public.sows x set status = 'superseded', signed_on = null where x.id = p_id returning x.updated_at into v_now;
  else
    if p_last_day < greatest(s.start_on, s.imported_on) then
      raise exception using errcode = 'P0001', column = 'end_on',
        message = 'That is before the first day that counts. Was it loaded wrongly? Then take it back.';
    elsif p_last_day > (v_today + interval '5 years')::date then
      raise exception using errcode = 'P0001', column = 'end_on', message = 'The last day is more than five years ahead. Check the year.';
    end if;
    update public.sows x set end_on = p_last_day where x.id = p_id returning x.updated_at into v_now;
  end if;
  perform deliverables.open_brand(s.brand_id);
  return v_now;
end $$;
comment on function public.end_loaded_sow(uuid, date, timestamptz) is
  'P5 loose ends C (docs/02 F6): gives a scope that was loaded from a file a last day, or takes it back within 30 days of the load; for whoever loads them.';
revoke all on function public.end_loaded_sow(uuid, date, timestamptz) from public, anon;
grant execute on function public.end_loaded_sow(uuid, date, timestamptz) to authenticated;
