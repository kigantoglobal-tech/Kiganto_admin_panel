-- P5 loose ends A: holidays.csv for HR, and the contracts of clients from before the panel with their services
-- (20261226234000_18b_import_contracts_holidays). Fictional rows in a rolled-back transaction.
begin;
select plan(48);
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

-- What a load for the client with a contract from a deal says when that contract is in this state; undone.
create function pg_temp.got_status(s text) returns text language plpgsql as $$
declare
  r text;
begin
  begin
    update public.contracts set status = s::public.contract_status where number = 'P5-DEAL';
    r := pg_temp.load(5, 'contracts', '{brand_slug,number,pricing_model,status,start_on}', array['p5-dealt,P5-D2,retainer,active,2024-04-01'], false);
    raise exception using errcode = 'XT009', message = case when r = 'ready 1' then 'taken' when r like '%came from a deal%' then 'refused' else r end;
  exception when sqlstate 'XT009' then r := sqlerrm;
  end;
  return r;
end $$;
select is(array[pg_temp.may('holidays'), pg_temp.may('contracts'), pg_temp.may('contract_services')], '{01 02 11 14,01 02 05 14,01 02 05 14}'::text[],
  'who may load them: HR; the Head of Sales; the Business Head and the Founder all of them (P2-T11; the Portal Admin may send any file, and its rows are refused)');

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
  || '6 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands', 'every problem of the file is named, with its row and column');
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
  (select 'failed 0: ' || string_agg(n || ' number Another contract has this number already. Capitals, spaces and the kind of dash make no difference.', ' | ' order by n) from generate_series(2, 4) n),
  'the same file twice: refused');

select is(pg_temp.load(2, 'contract_services', (select s from h), array['P5-1,social_media,45000', 'P5-9,social_media,1', 'P5-DEAL,social_media,1']),
  'failed 1: 3 contract_number no contract has this number, or you may not see it; write it as in the sheet of contracts, and load that one first | 4 contract_number this contract was not loaded from a file; change its services on the deal''s page',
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

-- =====================================================================================================
-- Round 2: money without _inr, terms, odd rows, notes
-- =====================================================================================================
create temp table w as select '{brand_slug,number,pricing_model,status,start_on,end_on,term_months,monthly_fee_inr,gst_rate,payment_terms_days}'::text[] as c,
  '{contract_number,service_code,monthly_fee_inr,one_time_fee_inr,start_on,end_on}'::text[] as s;
select is(pg_temp.load(5, 'contracts', '{brand_slug,number,pricing_model,status,start_on,monthly_fee}', array['p5-old-one,P5-M,retainer,active,2024-04-01,45000']),
  'failed 0: 1 monthly_fee holds money: name the column monthly_fee_inr and give rupees, e.g. 35000.50', 'M-3: a fee without _inr is refused, and the right name is said');
-- Every sheet: a whole number of this size a role fills is money, but the two counts of a creator.
select is((select string_agg(t || '.' || c.header || ' ' || coalesce(c.problem, 'taken'), ' | ' order by t, c.ord)
           from unnest(public.import_sheets()) t cross join lateral private.import_columns(('public.' || t)::regclass,
             array(select a.attname::text from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and a.atttypid = 'bigint'::regtype order by a.attname)) c
           where coalesce(c.problem, '') !~ ('^(is set by the system|holds money: name the column ' || c.header || '_inr and give rupees, e.g. 35000.50)$')),
  'creators.avg_views taken | creators.followers taken', 'M-3: so it is in every one of the 41 sheets');
select is((select count(*)::int from unnest(public.import_sheets()) t cross join lateral private.import_columns(('public.' || t)::regclass,
             array(select a.attname::text from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and a.atttypid = 'bigint'::regtype)) c
           where c.problem like 'holds money%'), 19, 'the 19 money columns of the templates');
select is((select string_agg(c.header || ' ' || coalesce(c.problem, 'taken'), ' | ' order by c.ord) from private.import_columns('public.creators', '{followers,followers_inr}') c),
  'followers taken | followers_inr is not a column of this sheet', 'and followers are not rupees');

create function pg_temp.row_(p_number text, p_status text default 'active', p_start text default '2024-04-01', p_end text default '', p_term text default '', p_gst text default '', p_terms text default '', p_brand text default 'p5-old-one')
  returns text language sql as $$ select concat_ws(',', p_brand, p_number, 'retainer', p_status, p_start, p_end, p_term, '45000', p_gst, p_terms) $$;
insert into public.brands (id, slug, name, kind, status, account_manager_id) values ('b5000000-0000-4000-8000-000000000004', 'p5-gone', 'P5 Gone (fictional)', 'client', 'churned', pg_temp.p(8));
select is(pg_temp.load(5, 'contracts', (select c from w), array[
    pg_temp.row_('p5-1'), pg_temp.row_(E'P5\u20131'), pg_temp.row_('P5 - 1'),
    pg_temp.row_('P5-10', 'ended', '2024-04-01', '2024-03-01'), pg_temp.row_('P5-11', 'active', '1024-04-01'), pg_temp.row_('P5-12', 'active', '2099-01-01'),
    pg_temp.row_('P5-13', p_term => '0'), pg_temp.row_('P5-14', p_gst => '41'), pg_temp.row_('P5-15', p_terms => '181'), pg_temp.row_('P5-16', p_brand => 'p5-gone')]),
  (select 'failed 0: ' || string_agg((o + 1) || ' ' || m, ' | ' order by o) from unnest(array[
    'number Another contract has this number already. Capitals, spaces and the kind of dash make no difference.',
    'number Another contract has this number already. Capitals, spaces and the kind of dash make no difference.',
    'number Another contract has this number already. Capitals, spaces and the kind of dash make no difference.',
    'end_on The end date is before the start date.',
    'start_on The start date must lie between 1 January 2010 and one year from today. Check the year.',
    'start_on The start date must lie between 1 January 2010 and one year from today. Check the year.',
    'term_months Enter whole months, from 1 to 120.', 'gst_rate The GST rate must be from 0 to 40 percent.',
    'payment_terms_days The payment terms must be from 0 to 180 days.',
    'status this client has left; set the status to ended, or put the client back to active first']) with ordinality u(m, o)),
  'L-2, M-2: the same number written another way, dates the wrong way round, a wrong year, a term, GST and terms out of range, a live contract of a client who left');
select is(pg_temp.load(5, 'contracts', (select c from w), array[
    pg_temp.row_('P5-20', p_gst => '5', p_terms => '30'), pg_temp.row_('P5-21', 'ended', '2020-04-01', '2021-03-31', p_brand => 'p5-gone'), pg_temp.row_('P5-22', p_gst => '0')]),
  'applied 3', 'M-2: the Head of Sales loads other terms and another GST rate');
select is((select string_agg(concat_ws(' ', number, gst_rate, payment_terms_days), ', ' order by number) from public.contracts where number in ('P5-20', 'P5-21', 'P5-22')),
  'P5-20 5.00 30, P5-21 18.00 7, P5-22 0.00 7', 'as the file has them; what it leaves out is 18 and 7');
-- A live contract from a deal, whatever its state (L-4).
select is((select string_agg(pg_temp.got_status(s), ' ' order by s) from unnest('{active,draft,ended,paused}'::text[]) s), 'refused refused taken refused',
  'L-4: a client with a draft, active or paused contract from a deal is refused; one whose deal contract has ended is not');

select is(pg_temp.load(2, 'contract_services', (select s from w), array['P5-20,social_media,45000,,2024-05-01,2024-04-01', 'P5-20,seo_ai_search,1,,,2024-03-01', 'P5-20,creative_design,1,,1024-01-01,']),
  'failed 0: 2 end_on The end date is before the start date. | 3 end_on The end date is before the start date. | 4 start_on The start date must lie between 1 January 2010 and one year from today. Check the year.',
  'L-2: a service does not end before it starts, nor before its contract does');
create function pg_temp.notes(rows text[]) returns text language plpgsql as $$
declare
  v_id uuid;
begin
  -- Rows made earlier in this transaction have its time too: set them back, so that only this load is new.
  update public.contract_services set created_at = created_at - interval '1 day' where created_at = now();
  insert into public.imports (sheet, file_name, created_by) values ('contract_services', 'contract_services.csv', pg_temp.p(5)) returning id into v_id;
  perform pg_temp.call_as(5, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, false)', v_id, (select s from w),
    (select jsonb_agg(jsonb_build_object('row', o + 1, 'values', to_jsonb(string_to_array(r, ',')))) from unnest(rows) with ordinality u(r, o))));
  return (select i.status || ' ' || i.rows_error || coalesce(': ' || string_agg(coalesce(e ->> 'row', '-') || ' ' || (e ->> 'message'), ' | '), '')
          from public.imports i left join lateral jsonb_array_elements(i.errors) e on true where i.id = v_id group by i.status, i.rows_error);
end $$;
select is(pg_temp.notes(array['P5-20,social_media,45000,,,', 'P5-22,social_media,45000,,,']), 'ready 0', 'services that add up: nothing to say');
select is(pg_temp.notes(array['P5-20,social_media,40000,,,', 'P5-20,seo_ai_search,4999,,,', 'P5-22,social_media,45000,,,']),
  'ready 0: - Contract P5-20: the monthly fee of its services does not add up to the monthly fee on the contract. Compare them on the brand''s Billing tab.',
  'L-2: services that do not add up pass, and the check names the contract, without an amount');
select is(pg_temp.notes(array['P5-20,social_media,,,,']), 'ready 0', 'a service without a fee is not compared');
update public.contract_services set created_at = now() - interval '1 day' where created_at = now();

-- ---- M-1, L-4: the month of the load, whichever day it was
create function pg_temp.due(p_loaded date, p_month date) returns text language plpgsql as $$
declare
  r text;
begin
  update public.contracts set imported_on = p_loaded where number = 'P5-20';
  select coalesce(to_char(s.due_by, 'DD'), 'no day') into r from public.invoices_to_send(p_month) s join public.contracts c on c.id = s.contract_id where c.number = 'P5-20';
  return coalesce(r, 'not listed');
end $$;
select is(array[pg_temp.due((select this from months), (select this from months)), pg_temp.due((select this + 1 from months), (select this from months)), pg_temp.due((select this + 5 from months), (select this from months)),
                pg_temp.due((select this - 1 from months), (select this from months)), pg_temp.due((select this from months), (select next from months))],
  '{no day,no day,no day,05,05}'::text[], 'loaded on the 1st, the 2nd or the 6th: no invoice is asked for that month; loaded the day before, or a month later: by the 5th');

-- =====================================================================================================
-- Round 2: correcting a loaded contract (the brand's Billing tab), with the rights there were
-- =====================================================================================================
create function pg_temp.fix(n int, p_set text, p_table text default 'contracts', p_where text default 'number = ''P5-20''') returns text language sql as $$
  select coalesce(r ->> 'message', r #>> '{}') from pg_temp.call_as(n, format('with x as (update public.%I set %s where %s returning id) select to_jsonb(count(*)) from x', p_table, p_set, p_where)) r $$;
select is((select string_agg(n || ' ' || left(pg_temp.fix(n, format('monthly_fee = %s, end_on = ''2031-03-31'', term_months = null', 4600000 + n)), 5), ', ' order by n) from generate_series(1, 14) n),
  '1 1, 2 1, 3 0, 4 0, 5 1, 6 0, 7 0, 8 0, 9 0, 10 0, 11 0, 12 0, 13 42501, 14 0', 'fees and dates: the Head of Sales, the Business Head and the Founder (P2-T11)');
-- Another rate for each, because what one saved stays: the same one again changes nothing and is refused to nobody.
select is((select string_agg(n || ' ' || left(pg_temp.fix(n, format('gst_rate = %s, payment_terms_days = 45', 10 + n)), 5), ', ' order by n) from generate_series(1, 14) n),
  '1 1, 2 1, 3 0, 4 0, 5 42501, 6 0, 7 0, 8 0, 9 0, 10 0, 11 0, 12 0, 13 1, 14 0', 'the GST rate and the payment terms: Finance, the Business Head and the Founder (P2-T11)');
select is(array[pg_temp.fix(5, 'end_on = ''2020-01-01'''), pg_temp.fix(5, 'start_on = ''1999-01-01'''), pg_temp.fix(5, 'number = ''p5 - 22'''), pg_temp.fix(5, 'number = null'),
                pg_temp.fix(13, 'gst_rate = 99'), pg_temp.fix(5, 'end_on = ''2020-01-01''', 'contract_services', 'contract_id = (select id from public.contracts where number = ''P5-1'')')],
  array['P0001: The end date is before the start date.', 'P0001: The start date must lie between 1 January 2010 and one year from today. Check the year.',
        'P0001: Another contract has this number already. Capitals, spaces and the kind of dash make no difference.', 'P0001: A contract that was loaded from a file keeps a number.',
        'P0001: The GST rate must be from 0 to 40 percent.', 'P0001: The end date is before the start date.'], 'the same limits, in the same words');
select is((select count(*)::int from public.audit_log a where a.table_name = 'contracts' and a.record_id = (select id from public.contracts where number = 'P5-20') and a.action = 'update' and a.actor_id = pg_temp.p(5)), 1,
  'the audit log has who corrected it');
select is(pg_temp.call_as(5, format('with x as (insert into public.contracts (brand_id, number, pricing_model, start_on, gst_rate) values (%L, ''P5-H2'', ''retainer'', %L, 5) returning id) select to_jsonb(count(*)) from x',
    'b5000000-0000-4000-8000-000000000001', pg_temp.today())) ->> 'message', '42501: Finance sets the GST rate and the payment terms. Leave them as they are.', 'by hand a new contract still has 18 percent and 7 days, unless Finance writes it');

-- ---- outside an import everything is as it was
select is(pg_temp.call_as(5, format('with x as (insert into public.contracts (brand_id, number, pricing_model, status, start_on) values (%L, ''P5-H'', ''retainer'', ''active'', %L) returning id) select to_jsonb(count(*)) from x',
    'b5000000-0000-4000-8000-000000000001', pg_temp.today())) ->> 'message', '42501: A new contract starts as a draft.', 'by hand a contract still starts as a draft, also after an import in the same session');
select is(pg_temp.call_as(5, format('with x as (insert into public.contracts (brand_id, pricing_model, start_on, imported_on) values (%L, ''retainer'', %L, %L) returning id) select to_jsonb(count(*)) from x',
    'b5000000-0000-4000-8000-000000000001', pg_temp.today(), pg_temp.today())) ->> 'message', '42501: The day a contract was loaded from a file is filled in by the system.', 'nobody types the day it was loaded');
select is(pg_temp.call_as(2, $$ with x as (update public.contracts set imported_on = null where number = 'P5-1' returning id) select to_jsonb(count(*)) from x $$) ->> 'message',
  '42501: The day a contract was loaded from a file is filled in by the system.', 'nor takes it away');
select is(pg_temp.call_as(2, $$ with x as (update public.contracts set status = 'cancelled' where number = 'P5-1' returning id) select to_jsonb(count(*)) from x $$), '1', 'the rest is edited as before');
select is(pg_temp.call_as(10, $$ select to_jsonb(count(*)) from public.contracts where number like 'P5-_' $$), '0', 'an employee reads none of them');
select is(array(select p.proname || ' ' || p.prosecdef from pg_proc p where p.oid = any (array['private.importing_sheet()', 'private.check_contract()', 'private.check_contract_service()', 'private.contract_number_key(text)', 'private.contract_start_ok(date)', 'private.sheet_notes(text)']::regprocedure[]) order by 1),
  '{check_contract false,check_contract_service false,contract_number_key false,contract_start_ok false,importing_sheet false,sheet_notes false}'::text[], 'no new function runs with more rights than the uploader');

-- ---- Finance's sheet names a contract by number too
select is(pg_temp.load(13, 'invoices', '{brand_slug,contract_number,kind,period_month,amount_inr}', array[format('p5-old-one,P5-1,tax_invoice,%s,45000', (select this from months))]), 'applied 1',
  'invoices.csv: contract_number instead of an id nobody knows');
select is((select k.number from public.invoices i join public.contracts k on k.id = i.contract_id where i.brand_id = 'b5000000-0000-4000-8000-000000000001'), 'P5-1', 'on the right contract');
select is(pg_temp.load(13, 'invoices', '{brand_slug,contract_id,kind,period_month,amount_inr}', array[format('p5-dealt,c5000000-0000-4000-8000-000000000003,tax_invoice,%s,45000', (select this from months))]), 'applied 1',
  'the id still works for a direct call');
select * from finish();
rollback;
