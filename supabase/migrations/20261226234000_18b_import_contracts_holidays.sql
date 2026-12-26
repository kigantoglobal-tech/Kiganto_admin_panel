-- P5 loose ends A (1, 7): two more uses of the CSV imports (P1-T18), through the same framework.
--
--   holidays.csv                             HR: the list of a year. Rows go through holidays_10_check (37_holidays).
--   contracts.csv, contract_services.csv     the Business Head and the Head of Sales, who write both tables already:
--       the contracts of the clients Kiganto had before the panel, and the services in them. Load contracts first; a
--       service names its contract by the contract's number, the way other sheets name a brand by its slug.
--
-- Contracts otherwise come from a deal, start as a draft and are edited on the deal's page. A client from before the
-- panel has no deal, so its contract had no way in. What is different while a contracts sheet is loaded:
--   * a contract may come in with the status it has (active, paused, ended);
--   * it needs a number, or no service could name it, and a second upload of the file would load it twice;
--   * refused: a client whose live contract came from a deal in the panel; an active or paused contract whose term is
--     over (it would be reported as "renewal due" at once: the file must hold the end it has now);
--   * contracts.imported_on is the day. The monthly invoice is asked for from the next month on: this month's was
--     dealt with outside the panel, and one alert per client on the first morning helps nobody. Billing shows the
--     contract at once.
-- A service line is refused when its contract came from a deal: its price there is agreed on the deal's page.
-- No message goes out: private.contract_deals_changed tells people about a deal's contract only.

-- =====================================================================================================
-- A. The column
-- =====================================================================================================
alter table public.contracts add column imported_on date;
comment on column public.contracts.imported_on is 'Loaded from a file on this day: the contract of a client from before the panel [filled by: sys]';
-- Not a price (docs/04 §6): whoever reads the contract reads it, as invoices_to_send does with their rights.
grant select (imported_on) on public.contracts to authenticated;

-- =====================================================================================================
-- B. Which sheet an import is loading, for the triggers that treat it differently
-- =====================================================================================================
create function private.importing_sheet() returns text
  language sql stable security invoker set search_path = public, pg_temp as $$
  select nullif(pg_catalog.current_setting('kiganto.import_sheet', true), '');
$$;
comment on function private.importing_sheet() is
  'P5 loose ends A: the sheet public.import_rows is writing rows of in this transaction; null outside an import.';
revoke all on function private.importing_sheet() from public, anon;
grant execute on function private.importing_sheet() to authenticated, service_role;

do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('public.import_rows(uuid,text[],jsonb,boolean)', '  begin  -- everything in this block is undone',
     E'  perform pg_catalog.set_config(''kiganto.import_sheet'', v_sheet, true);\n  begin  -- everything in this block is undone'),
    ('public.import_rows(uuid,text[],jsonb,boolean)', '  v_result := case when v_applied',
     E'  perform pg_catalog.set_config(''kiganto.import_sheet'', '''', true);\n  v_result := case when v_applied'),
    ('private.import_may_load(text)', 'when ''hr'' then p_sheet in (''people'', ''people_private'', ''people_costs'')',
     'when ''hr'' then p_sheet in (''people'', ''people_private'', ''people_costs'') or p_sheet = ''holidays'''),
    ('private.import_may_load(text)', 'when ''business_head'' then p_sheet in (''brands'', ''brand_members'')',
     'when ''business_head'' then p_sheet in (''brands'', ''brand_members'') or p_sheet in (''contracts'', ''contract_services'')'),
    ('private.import_may_load(text)', 'when ''sales_head'' then p_sheet in (''brands'', ''brand_members'')',
     'when ''sales_head'' then p_sheet in (''brands'', ''brand_members'') or p_sheet in (''contracts'', ''contract_services'')'),
    ('private.import_nk(regclass)', 'when ''departments'' then ''code''', E'when ''departments'' then ''code''\n           when ''contracts'' then ''number'''),
    ('private.guard_contracts()', 'if new.status not in (''draft'', ''cancelled'') then',
     'if new.status not in (''draft'', ''cancelled'') and private.importing_sheet() is distinct from ''contracts'' then'),
    ('public.invoices_to_send(date)', 'case when c.start_on <= d.due_by then d.due_by end',
     'case when c.start_on <= d.due_by and (c.imported_on is null or c.imported_on < d.month) then d.due_by end')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends A: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;
comment on function private.import_may_load(text) is
  'P1-T18, P1-T24, P5: the import sheet rule (docs/04 §3): Portal Admin any sheet; Finance invoices, payments, people_costs; HR people, people_private, people_costs, holidays; Founder, Business Head, Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead brands and brand_members; the Business Head and the Head of Sales also contracts and contract_services. Rows are still written as the uploader.';

-- =====================================================================================================
-- C. What a contracts sheet must hold
-- =====================================================================================================
-- "contracts_05": before the guards, which fill renewal_on.
create function private.check_contract_import() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
  v_until date := coalesce(new.end_on, (new.start_on + make_interval(months => new.term_months))::date);
begin
  if tg_op = 'UPDATE' then
    if current_user = 'authenticated' and new.imported_on is distinct from old.imported_on then
      raise exception using errcode = '42501', message = 'The day a contract was loaded from a file is filled in by the system.';
    end if;
    return new;
  end if;
  if private.importing_sheet() is distinct from 'contracts' then
    if current_user = 'authenticated' and new.imported_on is not null then
      raise exception using errcode = '42501', message = 'The day a contract was loaded from a file is filled in by the system.';
    end if;
    return new;
  end if;
  if nullif(btrim(new.number), '') is null then
    raise exception using errcode = 'P0001', column = 'number',
      message = 'is required: the sheet of services names the contract by it';
  end if;
  if exists (select 1 from public.contracts c
             where c.brand_id = new.brand_id and c.opportunity_id is not null and c.status in ('draft', 'active', 'paused')) then
    raise exception using errcode = 'P0001', column = 'brand_id',
      message = 'this client''s contract came from a deal in the panel; change it on the deal''s page';
  end if;
  if new.status in ('active', 'paused') and v_until < v_today then
    raise exception using errcode = 'P0001', column = case when new.end_on is null then 'term_months' else 'end_on' end,
      message = format('the term was over on %s; give the end it has now, leave the end and the term empty for a rolling contract, or set the status to ended',
                       to_char(v_until, 'YYYY-MM-DD'));
  end if;
  new.imported_on := v_today;
  return new;
end $$;
comment on function private.check_contract_import() is
  'P5 loose ends A: what a contracts sheet must hold, and contracts.imported_on, which nobody types.';
create trigger contracts_05_import before insert or update on public.contracts
  for each row execute function private.check_contract_import();

create function private.check_contract_service_import() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if private.importing_sheet() = 'contract_services'
     and exists (select 1 from public.contracts c where c.id = new.contract_id and c.imported_on is null) then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this contract was not loaded from a file; change its services on the deal''s page';
  end if;
  return new;
end $$;
comment on function private.check_contract_service_import() is
  'P5 loose ends A: a sheet of services adds lines only to contracts that were loaded from a file.';
create trigger contract_services_05_import before insert on public.contract_services
  for each row execute function private.check_contract_service_import();

revoke all on function private.check_contract_import(), private.check_contract_service_import() from public, anon, authenticated;
