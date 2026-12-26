-- P5 loose ends A: holidays.csv for HR, and the contracts of clients from before the panel with their services
-- (20261226234000_18b_import_contracts_holidays). Fictional rows in a rolled-back transaction.
begin;
select plan(30);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;
create function pg_temp.call_as(n int, q text) returns jsonb language plpgsql as $$
declare
  res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := jsonb_build_object('message', sqlstate || ': ' || sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Checks a file as that person and, when it passes and p_apply, loads it: 'applied 2' or 'failed 0: 3 end_on message | ...'.
create function pg_temp.load(n int, sheet text, headers text[], rows text[], p_apply boolean default true) returns text language plpgsql as $$
declare
  v_id uuid;
  v_rows jsonb;
  j jsonb;
begin
  insert into public.imports (sheet, file_name, created_by) values (sheet, sheet || '.csv', pg_temp.p(n)) returning id into v_id;
  select jsonb_agg(jsonb_build_object('row', o + 1, 'values', to_jsonb(string_to_array(r, ',')))) into v_rows from unnest(rows) with ordinality u(r, o);
  j := pg_temp.call_as(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, false)', v_id, headers, v_rows));
  if p_apply and j ->> 'status' = 'ready' then
    j := pg_temp.call_as(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, true)', v_id, headers, v_rows));
  end if;
  return coalesce((j ->> 'status') || ' ' || (j ->> 'rows_ok')
           || coalesce(': ' || (select string_agg((e ->> 'row') || ' ' || coalesce(e ->> 'column', '-') || ' ' || (e ->> 'message'), ' | ' order by o)
                                from jsonb_array_elements(j -> 'errors') with ordinality x(e, o)), ''), j ->> 'reason', j ->> 'message');
end $$;
create function pg_temp.may(sheet text) returns text language sql as $$
  select string_agg(case when pg_temp.call_as(n, format('select to_jsonb(private.import_may_load(%L))', sheet)) = 'true' then right(pg_temp.p(n)::text, 2) end, ' ' order by n)
  from generate_series(1, 14) n $$;

select is(array[pg_temp.may('holidays'), pg_temp.may('contracts'), pg_temp.may('contract_services')], '{11 14,02 05 14,02 05 14}'::text[],
  'who may load them: HR; the Business Head and the Head of Sales (the Portal Admin may send any file, and its rows are refused)');

-- =====================================================================================================
-- Holidays
-- =====================================================================================================
create temp table hol as select (date_trunc('year', pg_temp.today()::timestamp) + interval '1 year 40 days')::date as d;
delete from public.holidays where day between (select d from hol) and (select d + 3 from hol);
insert into public.holidays (day, name, removed_at) select d + 1, 'Removed before', now() from hol;
select is(pg_temp.load(11, 'holidays', '{day,name}', array[(select d from hol) || ',Test one', (select d + 1 from hol) || ',Test two']), 'applied 2', 'HR loads a list');
select is((select string_agg(h.name || ' ' || (h.removed_at is null), ', ' order by h.day) from public.holidays h, hol where h.day between d and d + 3), 'Test one true, Test two true',
  'both count, also the day that was once removed');
select is(pg_temp.load(11, 'holidays', '{day,name}', array[(select d from hol) || ',Again', (select d + 2 from hol) || ',New', '2019-01-26,Old']),
  'failed 1: 2 day already exists: another row has the same day | 4 day This day is in an earlier year. Check the year.', 'a day twice and an old year are named, and nothing is written');
select matches(pg_temp.load(14, 'holidays', '{day,name}', array[(select d + 2 from hol) || ',X']), 'outside what your role may write', 'the Portal Admin''s rows are refused');

-- =====================================================================================================
-- Contracts and their services
-- =====================================================================================================
insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  ('b5000000-0000-4000-8000-000000000001', 'p5-old-one', 'P5 Old one (fictional)', 'client', 'active', pg_temp.p(8)),
  ('b5000000-0000-4000-8000-000000000002', 'p5-old-two', 'P5 Old two (fictional)', 'client', 'active', pg_temp.p(8)),
  ('b5000000-0000-4000-8000-000000000003', 'p5-dealt', 'P5 Dealt (fictional)', 'client', 'active', pg_temp.p(8));
insert into public.contracts (id, brand_id, opportunity_id, number, pricing_model, status, start_on)
select 'c5000000-0000-4000-8000-000000000003', 'b5000000-0000-4000-8000-000000000003', o.id, 'P5-DEAL', 'retainer', 'active', pg_temp.today() - 30
from public.opportunities o order by o.code limit 1;
create temp table told as select count(*) as n from public.notifications;
create temp table h as select '{brand_slug,number,pricing_model,status,start_on,end_on,term_months,monthly_fee_inr}'::text[] as c, '{contract_number,service_code,monthly_fee_inr}'::text[] as s;

select is(pg_temp.load(5, 'contracts', (select c from h), array[
    'p5-old-one,,retainer,active,2024-04-01,,,45000',
    'p5-old-one,P5-1,retainer,active,2024-04-01,,12,45000',
    format('p5-old-two,P5-2,retainer,paused,2024-04-01,%s,,45000', pg_temp.today() - 1),
    'p5-dealt,P5-3,retainer,active,2024-04-01,,,45000',
    'p5-nobody,P5-4,retainer,active,2024-04-01,,,45000']),
  'failed 0: 2 number is required: the sheet of services names the contract by it | '
  || '3 term_months the term was over on 2025-04-01; give the end it has now, leave the end and the term empty for a rolling contract, or set the status to ended | '
  || '4 end_on the term was over on ' || (pg_temp.today() - 1) || '; give the end it has now, leave the end and the term empty for a rolling contract, or set the status to ended | '
  || '5 brand_slug this client''s contract came from a deal in the panel; change it on the deal''s page | '
  || '6 brand_slug no brands row with this slug that you can see', 'every problem of the file is named, with its row and column');
select is((select count(*)::int from public.contracts where number like 'P5-_'), 0, 'and nothing was written');
select matches(pg_temp.load(13, 'contracts', (select c from h), array['p5-old-one,P5-1,retainer,active,2024-04-01,,,45000']), 'sheet_not_allowed', 'Finance does not load contracts');

create temp table file as select array[
    'p5-old-one,P5-1,retainer,active,2024-04-01,,,45000',
    format('p5-old-two,P5-2,retainer,active,2025-01-01,%s,,50000.50', pg_temp.today() + 20),
    'p5-old-two,P5-3,project,ended,2024-01-01,2024-06-30,,'] as rows;
select is(pg_temp.load(5, 'contracts', (select c from h), (select rows from file), false), 'ready 3', 'the check alone');
select is((select count(*)::int from public.contracts where number like 'P5-_'), 0, 'writes nothing');
select is(pg_temp.load(5, 'contracts', (select c from h), (select rows from file)), 'applied 3', 'the Head of Sales loads the contracts of old clients');
select is((select string_agg(concat_ws(' ', number, status, monthly_fee, renewal_on - pg_temp.today(), (imported_on = pg_temp.today())::text, right(created_by::text, 2)), ', ' order by number)
           from public.contracts where number in ('P5-1', 'P5-2')), 'P5-1 active 4500000 true 05, P5-2 active 5000050 20 true 05',
  'each with the status it has, the fee in paise, its renewal, the day it was loaded and who did it');
select is(pg_temp.load(5, 'contracts', (select c from h), (select rows from file)),
  'failed 0: 2 number already exists: another row has the same number | 3 number already exists: another row has the same number | 4 number already exists: another row has the same number',
  'the same file twice: refused');

select is(pg_temp.load(2, 'contract_services', (select s from h), array['P5-1,social_media,45000', 'P5-9,social_media,1', 'P5-DEAL,social_media,1']),
  'failed 1: 3 contract_number no contracts row with this number that you can see | 4 contract_number this contract was not loaded from a file; change its services on the deal''s page',
  'a service names its contract by number; a deal''s contract is not touched');
select is(pg_temp.load(2, 'contract_services', (select s from h), array['P5-1,social_media,45000', 'P5-2,seo_ai_search,50000.50', 'P5-2,social_media,']), 'applied 3',
  'the Business Head loads the services');
select is((select string_agg(k.number || ' ' || s.code || ' ' || coalesce(cs.monthly_fee::text, '-'), ', ' order by k.number, s.code)
           from public.contract_services cs join public.contracts k on k.id = cs.contract_id join public.services s on s.id = cs.service_id where k.number like 'P5-_'),
  'P5-1 social_media 4500000, P5-2 seo_ai_search 5000050, P5-2 social_media -', 'each on its contract; a fee that is not in the file stays missing');
select is((select count(*) from public.notifications) - (select n from told), 0::bigint, 'nobody was sent anything');

-- ---- the alerts: no wave on the first morning
create function pg_temp.at(d date) returns timestamptz language sql stable as $$ select (d + time '11:00') at time zone work.time_zone() $$;
create function pg_temp.hits(rule text, d date) returns text language plpgsql as $$
declare
  r text;
begin
  execute format('select string_agg(k.number, '' '' order by k.number) from alerts.rule_%s(%L) x join public.contracts k on k.id = x.record_id where k.number like ''P5-%%''', rule, pg_temp.at(d)) into r;
  return coalesce(r, '');
end $$;
create temp table months as select date_trunc('month', pg_temp.today()::timestamp)::date as this, (date_trunc('month', pg_temp.today()::timestamp) + interval '1 month')::date as next;
select is(pg_temp.hits('invoice_not_sent', (select next - 1 from months)), 'P5-DEAL', 'this month''s invoice: asked for the contract from the panel only');
select matches(pg_temp.hits('invoice_not_sent', (select next + 5 from months)), 'P5-1.*P5-DEAL', 'from the next month on for the loaded ones too');
select is((select count(*)::int from public.invoices_to_send(pg_temp.today()) s join public.contracts k on k.id = s.contract_id where k.number in ('P5-1', 'P5-2') and s.due_by is null), 2,
  'Billing shows them this month, with no day they were due');
select is(pg_temp.hits('renewal_due', pg_temp.today()), 'P5-2', 'only the one that really renews within 30 days is due for renewal');

-- ---- outside an import everything is as it was
select is(pg_temp.call_as(5, format('with x as (insert into public.contracts (brand_id, number, pricing_model, status, start_on) values (%L, ''P5-H'', ''retainer'', ''active'', %L) returning id) select to_jsonb(count(*)) from x',
    'b5000000-0000-4000-8000-000000000001', pg_temp.today())) ->> 'message', '42501: A new contract starts as a draft.', 'by hand a contract still starts as a draft, also after an import in the same session');
select is(pg_temp.call_as(5, format('with x as (insert into public.contracts (brand_id, pricing_model, start_on, imported_on) values (%L, ''retainer'', %L, %L) returning id) select to_jsonb(count(*)) from x',
    'b5000000-0000-4000-8000-000000000001', pg_temp.today(), pg_temp.today())) ->> 'message', '42501: The day a contract was loaded from a file is filled in by the system.', 'nobody types the day it was loaded');
select is(pg_temp.call_as(2, $$ with x as (update public.contracts set imported_on = null where number = 'P5-1' returning id) select to_jsonb(count(*)) from x $$) ->> 'message',
  '42501: The day a contract was loaded from a file is filled in by the system.', 'nor takes it away');
select is(pg_temp.call_as(2, $$ with x as (update public.contracts set status = 'paused' where number = 'P5-1' returning id) select to_jsonb(count(*)) from x $$), '1', 'the rest is edited as before');
select is(pg_temp.call_as(10, $$ select to_jsonb(count(*)) from public.contracts where number like 'P5-_' $$), '0', 'an employee reads none of them');
select is(array(select p.proname || ' ' || p.prosecdef from pg_proc p where p.oid = any (array['private.importing_sheet()', 'private.check_contract_import()', 'private.check_contract_service_import()']::regprocedure[]) order by 1),
  '{check_contract_import false,check_contract_service_import false,importing_sheet false}'::text[], 'no new function runs with more rights than the uploader');

-- ---- Finance's sheet names a contract by number too
select is(pg_temp.load(13, 'invoices', '{brand_slug,contract_number,kind,period_month,amount_inr}', array[format('p5-old-one,P5-1,tax_invoice,%s,45000', (select this from months))]), 'applied 1',
  'invoices.csv: contract_number instead of an id nobody knows');
select is((select k.number from public.invoices i join public.contracts k on k.id = i.contract_id where i.brand_id = 'b5000000-0000-4000-8000-000000000001'), 'P5-1', 'on the right contract');
select is(pg_temp.load(13, 'invoices', '{brand_slug,contract_id,kind,period_month,amount_inr}', array[format('p5-dealt,c5000000-0000-4000-8000-000000000003,tax_invoice,%s,45000', (select this from months))]), 'applied 1',
  'the id still works for a direct call');
select * from finish();
rollback;
