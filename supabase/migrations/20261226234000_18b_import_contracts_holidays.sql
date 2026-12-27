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
--   * refused: a client whose live contract came from a deal in the panel; a live contract of a client who has left; an
--     active or paused contract whose term is over (it would be reported as "renewal due" at once: the file must hold
--     the end it has now); a start before 2010 or more than a year ahead;
--   * the GST rate and the payment terms are taken as the file has them. In the panel they are Finance's;
--   * contracts.imported_on is the day. The monthly invoice is asked for from the next month on, by the alert
--     (invoices_to_send) and by KPI AM-09: this month's was dealt with outside the panel, and one alert per client on the
--     first morning helps nobody. Billing shows the contract at once;
--   * services that do not add up to the fee of their contract are taken, and named in the result of the check.
-- A mistake in a loaded contract is corrected on the brand's Billing tab, by whoever writes contracts.
-- A service line is refused when its contract came from a deal: its price there is agreed on the deal's page.
-- No message goes out: private.contract_deals_changed tells people about a deal's contract only.
--
-- Two rules are for every contract somebody signed in writes, from a deal too: no two numbers that differ only in
-- capitals, spaces or the kind of dash, and no end before the start.
-- And one is for every sheet (P1-T18): a column that holds money is named with _inr. Before, a header "monthly_fee" was
-- taken, and its rupees were stored as paise.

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
    -- creators.followers and avg_views are the only whole numbers of this size in a sheet that are not money.
    ('private.import_columns(regclass,text[])', '        elsif not pg_catalog.has_column_privilege(p_table, col, ''INSERT'') then',
     E'        elsif typ = ''bigint''::regtype and (kind = ''money'') = (p_table = ''public.creators''::regclass and col in (''followers'', ''avg_views'')) then\n'
       || E'          problem := case kind when ''money'' then ''is not a column of this sheet''\n'
       || E'                               else format(''holds money: name the column %s_inr and give rupees, e.g. 35000.50'', col) end;\n'
       || '        elsif not pg_catalog.has_column_privilege(p_table, col, ''INSERT'') then'),
    ('public.import_rows(uuid,text[],jsonb,boolean)', '    v_applied := p_apply and v_bad = 0;',
     E'    if v_bad = 0 then\n      v_errors := v_errors || private.sheet_notes(v_sheet);\n    end if;\n    v_applied := p_apply and v_bad = 0;'),
    ('private.guard_contracts()', '       and (new.gst_rate is distinct from 18 or', E'       and private.importing_sheet() is distinct from ''contracts''\n       and (new.gst_rate is distinct from 18 or'),
    ('kpi.am_09(date,date)', '(c.was ->> ''start_on'')::date <= p_from + 4 and w.was',
     E'(c.was ->> ''start_on'')::date <= p_from + 4\n             and coalesce(k.imported_on < p_from, true)  -- as public.invoices_to_send\n             and w.was'),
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
-- C. What a contract may hold
-- =====================================================================================================
-- "KG-1", "kg-1", "KG 1" with any dash: one number.
create function private.contract_number_key(p_number text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select nullif(lower(regexp_replace(regexp_replace(p_number, '[‐-―−⸺⸻﹘﹣－]', '-', 'g'),
                                     '[\s ­ -​ ⁠﻿]+', '', 'g')), '');
$$;
comment on function private.contract_number_key(text) is
  'P5 loose ends A: a contract number without capitals and spaces and with one kind of dash, to find the same number written another way.';
revoke all on function private.contract_number_key(text) from public, anon;
grant execute on function private.contract_number_key(text) to authenticated, service_role;
create unique index contracts_number_key_idx on public.contracts (private.contract_number_key(number));

-- The start of a contract from before the panel. Kiganto has none from before 2010, and one that starts more than a year
-- from now is a wrong year. TODO(user question, 2026-12-27): the builder's default.
create function private.contract_start_ok(p_start date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select p_start between '2010-01-01' and (work.local_date(now()) + interval '1 year')::date;
$$;
comment on function private.contract_start_ok(date) is
  'P5 loose ends A: a loaded contract, or a service in it, starts between 1 January 2010 and one year from today.';
revoke all on function private.contract_start_ok(date) from public, anon;
grant execute on function private.contract_start_ok(date) to authenticated, service_role;

-- "contracts_05": before the guards, which fill renewal_on and say who may change what. Only for signed-in people: an
-- import writes as its uploader; what the database works out itself is not asked again. On an update only what changed is
-- checked, so an older contract can still be corrected one field at a time.
create function private.check_contract() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_new boolean := tg_op = 'INSERT';
  v_load boolean := v_new and private.importing_sheet() is not distinct from 'contracts';
  v_loaded boolean;
  v_until date;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.imported_on is distinct from (case when not v_new then old.imported_on end) then
    raise exception using errcode = '42501', message = 'The day a contract was loaded from a file is filled in by the system.';
  end if;
  v_loaded := v_load or new.imported_on is not null;

  if v_new or new.number is distinct from old.number then
    new.number := nullif(btrim(new.number), '');
    if v_loaded and new.number is null then
      raise exception using errcode = 'P0001', column = 'number',
        message = case when v_load then 'is required: the sheet of services names the contract by it'
                       else 'A contract that was loaded from a file keeps a number.' end;
    end if;
    if exists (select 1 from public.contracts c
               where private.contract_number_key(c.number) = private.contract_number_key(new.number) and c.id <> new.id) then
      raise exception using errcode = 'P0001', column = 'number',
        message = 'Another contract has this number already. Capitals, spaces and the kind of dash make no difference.';
    end if;
  end if;
  if v_new or (new.start_on, new.end_on) is distinct from (old.start_on, old.end_on) then
    if new.end_on < new.start_on then
      raise exception using errcode = 'P0001', column = 'end_on', message = 'The end date is before the start date.';
    end if;
    if v_loaded and (v_new or new.start_on is distinct from old.start_on) and not private.contract_start_ok(new.start_on) then
      raise exception using errcode = 'P0001', column = 'start_on',
        message = 'The start date must lie between 1 January 2010 and one year from today. Check the year.';
    end if;
  end if;
  if v_loaded and (v_new or new.term_months is distinct from old.term_months) and new.term_months not between 1 and 120 then
    raise exception using errcode = 'P0001', column = 'term_months', message = 'Enter whole months, from 1 to 120.';
  end if;
  if (v_new or new.gst_rate is distinct from old.gst_rate) and new.gst_rate not between 0 and 40 then
    raise exception using errcode = 'P0001', column = 'gst_rate', message = 'The GST rate must be from 0 to 40 percent.';
  end if;
  if (v_new or new.payment_terms_days is distinct from old.payment_terms_days) and new.payment_terms_days not between 0 and 180 then
    raise exception using errcode = 'P0001', column = 'payment_terms_days', message = 'The payment terms must be from 0 to 180 days.';
  end if;
  if not v_load then
    return new;
  end if;

  if exists (select 1 from public.contracts c
             where c.brand_id = new.brand_id and c.opportunity_id is not null and c.status in ('draft', 'active', 'paused')) then
    raise exception using errcode = 'P0001', column = 'brand_id',
      message = 'this client''s contract came from a deal in the panel; change it on the deal''s page';
  end if;
  if new.status in ('active', 'paused') then
    if exists (select 1 from public.brands b where b.id = new.brand_id and b.status = 'churned') then
      raise exception using errcode = 'P0001', column = 'status',
        message = 'this client has left; set the status to ended, or put the client back to active first';
    end if;
    v_until := coalesce(new.end_on, (new.start_on + make_interval(months => new.term_months))::date);
    if v_until < work.local_date(now()) then
      raise exception using errcode = 'P0001', column = case when new.end_on is null then 'term_months' else 'end_on' end,
        message = format('the term was over on %s; give the end it has now, leave the end and the term empty for a rolling contract, or set the status to ended',
                         to_char(v_until, 'YYYY-MM-DD'));
    end if;
  end if;
  new.imported_on := work.local_date(now());
  return new;
end $$;
comment on function private.check_contract() is
  'P5 loose ends A: what a contract may hold (one number, no end before the start, limits), what a contracts sheet must hold, and contracts.imported_on, which nobody types.';
create trigger contracts_05_check before insert or update on public.contracts
  for each row execute function private.check_contract();

create function private.check_contract_service() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c record;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  select k.start_on, k.imported_on into c from public.contracts k where k.id = new.contract_id;
  if private.importing_sheet() is not distinct from 'contract_services' and tg_op = 'INSERT' and c.imported_on is null then
    raise exception using errcode = 'P0001', column = 'contract_id',
      message = 'this contract was not loaded from a file; change its services on the deal''s page';
  end if;
  if tg_op = 'INSERT' or (new.start_on, new.end_on) is distinct from (old.start_on, old.end_on) then
    if new.end_on < coalesce(new.start_on, c.start_on) then
      raise exception using errcode = 'P0001', column = 'end_on', message = 'The end date is before the start date.';
    end if;
    if c.imported_on is not null and not private.contract_start_ok(new.start_on) then
      raise exception using errcode = 'P0001', column = 'start_on',
        message = 'The start date must lie between 1 January 2010 and one year from today. Check the year.';
    end if;
  end if;
  return new;
end $$;
comment on function private.check_contract_service() is
  'P5 loose ends A: a service does not end before it starts, and a sheet of services adds lines only to contracts that were loaded from a file.';
create trigger contract_services_05_check before insert or update on public.contract_services
  for each row execute function private.check_contract_service();

revoke all on function private.check_contract(), private.check_contract_service() from public, anon, authenticated;

-- =====================================================================================================
-- D. What the check says about a file that passed: nothing is wrong, but somebody should look
-- =====================================================================================================
-- Kept with the import like its problems (imports.errors), without a row, so there is no amount in it: the Portal Admin
-- reads the imports too, and no fees (docs/04 §6). Read as the uploader, who sees the fees.
create function private.sheet_notes(p_sheet text) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with line as (
    select l.contract_id, sum(l.monthly_fee) as monthly, sum(l.one_time_fee) as once
    from public.contract_services_public l
    where p_sheet = 'contract_services' and coalesce(l.end_on >= work.local_date(now()), true)
      and l.contract_id in (select x.contract_id from public.contract_services x where x.created_at = now())
    group by l.contract_id
  ), off as (
    select c.number, coalesce(l.monthly <> c.monthly_fee, false) as monthly, coalesce(l.once <> c.one_time_fee, false) as once
    from line l join public.contracts_public c on c.id = l.contract_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('row', null, 'column', null, 'message',
           format('Contract %s: the %s of its services %s not add up to the %s on the contract. Compare them on the brand''s Billing tab.',
                  o.number, w.words, case when o.monthly and o.once then 'do' else 'does' end, w.words)) order by o.number), '[]')
  from off o
  cross join lateral (select case when o.monthly and o.once then 'monthly fee and the one-time fee'
                                  when o.monthly then 'monthly fee' else 'one-time fee' end as words) w
  where o.monthly or o.once;
$$;
comment on function private.sheet_notes(text) is
  'P5 loose ends A: what public.import_rows says about a sheet whose rows all passed: contracts whose services do not add up to their fee. No amounts.';
revoke all on function private.sheet_notes(text) from public, anon;
grant execute on function private.sheet_notes(text) to authenticated, service_role;
