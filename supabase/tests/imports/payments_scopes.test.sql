-- P5 loose ends C: payments.csv by invoice number and client (20261226243000), and what a client from before the panel has
-- signed: sows.csv and sow_items.csv (20261226244000). Fictional rows in a rolled-back transaction.
begin;
select plan(83);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.h(n int) returns uuid language sql immutable as $$ select ('c5200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
  c int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; get diagnostics c = row_count; res := c::text; end if;
  exception when others then res := sqlstate || ': ' || sqlerrm;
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
  j := pg_temp.act(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, false)::text', v_id, headers, v_rows))::jsonb;
  if p_apply and j ->> 'status' = 'ready' then
    j := pg_temp.act(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, true)::text', v_id, headers, v_rows))::jsonb;
  end if;
  return coalesce((j ->> 'status') || ' ' || (j ->> 'rows_ok')
           || coalesce(': ' || (select string_agg(coalesce(e ->> 'row', '-') || ' ' || coalesce(e ->> 'column', '-') || ' ' || (e ->> 'message'), ' | ' order by o)
                                from jsonb_array_elements(j -> 'errors') with ordinality x(e, o)), ''), j ->> 'reason');
end $$;

insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  (pg_temp.h(1), 'lc-one', 'LC One (fictional)', 'client', 'active', pg_temp.p(8)), (pg_temp.h(2), 'lc-two', 'LC Two (fictional)', 'client', 'active', pg_temp.p(8));

-- =====================================================================================================
-- Payments
-- =====================================================================================================
insert into public.invoices (id, brand_id, kind, number, period_month, issued_on, due_on, amount, gst, total, status, sent_on) values
  (pg_temp.h(11), pg_temp.h(1), 'tax_invoice', 'LC/INV/1', '2026-01-01', '2026-01-02', '2026-01-09', 1000000, 180000, 1180000, 'sent', '2026-01-02'),
  (pg_temp.h(12), pg_temp.h(2), 'tax_invoice', 'LC/INV/2', '2026-01-01', '2026-01-02', '2026-01-09', 1000000, 180000, 1180000, 'sent', '2026-01-02'),
  (pg_temp.h(13), pg_temp.h(1), 'tax_invoice', 'LC/INV/3', '2026-02-01', '2026-02-02', '2026-02-09', 1000000, 180000, 1180000, 'void', null);
create function pg_temp.pay(rows text[]) returns text language sql as $$
  select pg_temp.load(13, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,method,reference,tds_inr}', rows) $$;
select is(pg_temp.pay(array['lc-one,LC/INV/1,5000,2026-01-10,upi,LC-UTR-1,100']), 'applied 1', 'a payment names its invoice by number, with the client');
select is((select invoice_id::text || ' ' || amount || ' ' || tds from public.payments where reference = 'LC-UTR-1'), pg_temp.h(11) || ' 500000 10000', 'on the right invoice, in paise, with its TDS');
select is((select status::text from public.invoices where id = pg_temp.h(11)), 'partially_paid', 'and the invoice follows, as with a payment by hand');
select is(pg_temp.pay(array['lc-one,LC/INV/2,5000,2026-01-10,upi,LC-UTR-2,']), 'failed 0: 2 invoice_number this invoice belongs to another client; check the number and the client', 'a number of another client books nothing');
select is(pg_temp.pay(array['lc-one,LC/INV/9,5000,2026-01-10,upi,LC-UTR-2,']) ~ '2 invoice_number no invoice has this number', true, 'an unknown number is named');
select is(pg_temp.pay(array[',LC/INV/1,5000,2026-01-10,upi,LC-UTR-2,']), 'failed 0: 2 brand_slug is required: the client the invoice belongs to', 'the client is required');
select is(pg_temp.pay(array['lc-one,,5000,2026-01-10,upi,LC-UTR-2,']), 'failed 0: 2 invoice_number is required: the number of the invoice that was paid', 'and the number');
select is(pg_temp.load(13, 'payments', '{invoice_number,amount_inr,received_on}', array['LC/INV/1,1,2026-01-10']),
  'failed 0: 1 invoice_number needs the column brand_slug beside it: the client the invoice belongs to', 'a file without the client column says so');
select is(pg_temp.pay(array['lc-one,LC/INV/1,5000,2026-01-10,upi,LC-UTR-1,100']) ~ '^failed 0: - - This same file was loaded on [-0-9]+ already\. \| 2 - this payment is recorded already', true, 'the same file again loads nothing');
select is(pg_temp.pay(array['lc-one,LC/INV/1,5000,2026-01-10,upi,lc utr–1,100']) ~ '^failed 0: 2 - this payment is recorded already', true, 'nor with the reference written another way');
select is(pg_temp.load(13, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,reference}', array['lc-one,LC/INV/1,5000,2026-01-10,'], false),
  'ready 1: - - Invoice LC/INV/1: a payment of the same amount on 2026-01-10 is there twice, and one of them has no reference. If it is the same payment, leave it out of the file.', 'without a reference nobody can tell, so the check asks');
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,,', 'lc-one,LC/INV/1,700,2026-01-11,upi,,']) ~ '^applied 2: - - Invoice LC/INV/1: a payment of the same amount on 2026-01-11 is there twice', true, 'also within one file, and what was asked is not refused');
update public.payments set cancelled_at = now(), cancelled_by = pg_temp.p(13), cancel_reason = 'LC' where reference is null and invoice_id = pg_temp.h(11);
select is(pg_temp.load(13, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,reference,tds_inr}', array['lc-two,LC/INV/2,11800,2026-01-12,LC-FULL,', 'lc-two,LC/INV/2,1,0202-01-12,LC-YEAR,1'], false),
  'ready 2: - - Invoice LC/INV/2: with this file more was received than is due. Compare the amounts. | - - Invoice LC/INV/2: the TDS is more than 20 percent of the payment of 0202-01-12. Check it. | - - Invoice LC/INV/2: a payment is dated 0202-01-12, before 2010. Check the year.', 'more than is due, a high TDS and an odd year are asked about, without an amount');
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,LC-A,', 'lc-one,LC/INV/1,700,2026-01-11,upi,LC-B,']), 'applied 2', 'two payments of one day are told apart by their references');
update public.payments set cancel_reason = 'LC typed twice', cancelled_at = now(), cancelled_by = pg_temp.p(13) where reference = 'LC-A';
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,LC-A,']), 'applied 1', 'a cancelled one can be loaded again');
select is(pg_temp.pay(array['lc-one,LC/INV/1,0,2026-01-10,upi,LC-C,', 'lc-one,LC/INV/1,-5,2026-01-10,upi,LC-D,', 'lc-one,LC/INV/1,5,2099-01-10,upi,LC-E,', 'lc-one,LC/INV/3,5,2026-02-10,upi,LC-F,',
    'lc-one,LC/INV/1,5,2026-01-10,upi,4111 1111 1111 1111,', 'lc-one,LC/INV/1,5,2026-01-10,upi,LC-G,-1', 'lc-one,LC/INV/1,5,2026-01-10,cheese,LC-H,', 'lc-one,LC/INV/1,5,2026-01-10,upi,' || repeat('x', 61) || ','])
  ~ '^failed 0: 2 amount_inr .*more than zero \| 3 amount_inr must be rupees.* \| 4 received_on .*must not be in the future \| 5 invoice_number .*void invoice.* \| 6 reference .*card, account or PAN.* \| 7 tds_inr must be rupees.* \| 8 method must be one of.* \| 9 reference at most 60', true,
  'amounts, TDS, dates, references and void invoices are checked as the form checks them, each named by its row');
select is(pg_temp.load(14, 'payments', '{brand_slug,invoice_number,amount_inr,received_on}', array['lc-one,LC/INV/1,1,2026-01-10']) ~ 'no brand has this slug, or you may not see it', true, 'the Portal Admin learns nothing about clients or invoices');

-- =====================================================================================================
-- What a client has signed
-- =====================================================================================================
create function pg_temp.may(sheet text) returns text language sql as $$
  select string_agg(n::text, ' ' order by n) from generate_series(1, 14) n where pg_temp.act(n, format('select private.import_may_load(%L)::text', sheet)) = 'true' $$;
select is(array[pg_temp.may('sows'), pg_temp.may('sow_items'), pg_temp.may('contracts')], '{1 2 14,1 2 14,1 2 5 14}', 'the Head of Sales sends contracts, and not what was signed: that takes who approves a SOW');
select is(pg_temp.load(5, 'contracts', '{brand_slug,number,pricing_model,status,start_on,end_on,monthly_fee_inr}',
  array['lc-one,LC-C1,retainer,active,2024-04-01,,50000', 'lc-one,LC-C2,retainer,active,2024-04-01,,60000', 'lc-two,LC-C3,retainer,ended,2023-04-01,2024-03-31,50000', 'lc-two,LC-C4,retainer,active,2024-04-01,,1']), 'applied 4', 'the contracts of before the panel');
select is(pg_temp.load(5, 'contract_services', '{contract_number,service_code,monthly_fee_inr}', array['LC-C1,performance_marketing,50000', 'LC-C2,seo_ai_search,60000']), 'applied 2',  'with their services');
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on) values (pg_temp.h(21), pg_temp.h(2), 'LC-DEAL', 'retainer', 'active', '2024-04-01');
create function pg_temp.scope(n int, rows text[], p_apply boolean default true) returns text language sql as $$
  select pg_temp.load(n, 'sows', '{contract_number,start_on,end_on,signed_on,client_signatory}', rows, p_apply) $$;
create function pg_temp.line(n int, rows text[], p_apply boolean default true) returns text language sql as $$
  select pg_temp.load(n, 'sow_items', '{sow_contract_number,service_code,deliverable,quantity_per_month,unit}', rows, p_apply) $$;
create temp table before_load as select (select count(*) from public.notifications) as told, (select count(*) from public.opportunities) as deals;

select is(pg_temp.line(2, array['LC-C1,performance_marketing,Campaigns,4,campaigns']) ~ '2 sow_contract_number no scope was loaded for a contract with this number; load sows.csv first', true, 'lines come after the scope');
select is(pg_temp.scope(2, array['LC-NONE,2024-04-01,,2024-03-20,X', 'LC-DEAL,2024-04-01,,2024-03-20,X', 'LC-C3,2024-04-01,,2024-03-20,X', 'LC-C1,,,2024-03-20,X', 'LC-C1,2024-04-01,,,X', 'LC-C1,2024-04-01,2024-09-30,2024-03-20,X', 'LC-C1,1999-04-01,,2024-03-20,X',
    'LC-C1,2024-04-01,,' || (pg_temp.today() + 1) || ',X', ',2024-04-01,,2024-03-20,X'])
  ~ '^failed 0: 2 contract_number no contract has this number.* \| 3 contract_number this contract was not loaded from a file.* \| 4 contract_number this contract is not running any more.* \| 5 start_on is required.* \| 6 signed_on is required.* \| 7 end_on this scope was over on 2024-09-30.* \| 8 start_on must lie between.* \| 9 signed_on was signed after the contract was loaded.*goes through a deal, where it is approved \| 10 contract_number is required',
  true, 'refused, each by its row: no such contract, one of a deal, one that is over, days that are missing or cannot be, and a scope signed after the load');
select is(pg_temp.scope(8, array['LC-C1,2024-04-01,,2024-03-20,X']), 'sheet_not_allowed', 'the Account Manager loads none, as no contracts');
select is(pg_temp.scope(5, array['LC-C1,2024-04-01,,2024-03-20,X']) || ' ' || pg_temp.line(5, array['LC-C1,performance_marketing,Campaigns,4,']), 'sheet_not_allowed sheet_not_allowed', 'nor does the Head of Sales');
select is(pg_temp.scope(14, array['LC-C1,2024-04-01,,2024-03-20,X']) ~ '^failed 0', true, 'the Portal Admin''s rows are refused');
select is(pg_temp.act(5, format('insert into public.sows (contract_id, brand_id, start_on, signed_on, status) select id, brand_id, ''2024-04-01'', ''2024-03-20'', ''signed'' from public.contracts where number = ''LC-C1''')) ~ '^42501', true, 'nor is there a way past the file');
select is(pg_temp.scope(2, array['LC-C1,2024-04-01,,2024-03-20,Client one', 'LC-C2,2024-04-01,' || (pg_temp.today() + 400) || ',2024-03-20,Client two'], false), 'ready 2', 'a check writes nothing');
select is((select count(*)::int from public.sows where imported_on is not null), 0, 'nothing yet');
select is(pg_temp.scope(2, array['LC-C1,2024-04-01,,2024-03-20,Client one', 'LC-C2,2024-04-01,' || (pg_temp.today() + 400) || ',2024-03-20,Client two']), 'applied 2', 'the Business Head loads what they signed');
select is((select string_agg(concat_ws(' ', c.number, s.status, s.signed_on, s.imported_on = pg_temp.today(), s.brand_id = pg_temp.h(1), s.opportunity_id is null, s.approved_by is null, s.approved_at is null, s.created_by = pg_temp.p(2)), ' | ' order by c.number)
           from public.sows s join public.contracts c on c.id = s.contract_id where s.imported_on is not null),
  'LC-C1 signed 2024-03-20 t t t t t t | LC-C2 signed 2024-03-20 t t t t t t', 'signed on the day of the file, without a deal, and with no approval that nobody gave');
select is(pg_temp.scope(2, array['LC-C1,2024-04-01,,2024-03-20,X']) ~ '2 contract_number this contract has a scope that is not over', true, 'not twice');

select is(pg_temp.line(2, array['LC-C1,seo_ai_search,Pages,4,pages', 'LC-C1,performance_marketing,Campaigns,,', 'LC-C1,performance_marketing,Campaigns,0,', 'LC-C1,performance_marketing,,4,', 'LC-C1,,Campaigns,4,', 'LC-DEAL,seo_ai_search,Pages,4,'])
  ~ '^failed 0: 2 service_code is not a service of this contract.* \| 3 quantity_per_month is required: how many a month \| 4 quantity_per_month must be more than 0.* \| 5 deliverable is required \| 6 service_code is required \| 7 sow_contract_number no scope was loaded', true,
  'refused: a service the contract does not have, no quantity, no words, and a SOW of the panel');
select is(pg_temp.line(2, array['LC-C1,performance_marketing,Static creatives,12,creatives', 'LC-C1,performance_marketing,static  CREATIVES,12,creatives']) ~ '^failed 1: 3 deliverable this contract has this line already', true, 'nor the same line twice');
select is(pg_temp.line(2, array['LC-C1,performance_marketing,Static creatives,12,creatives', 'LC-C2,seo_ai_search,Pages,4,pages']), 'applied 2', 'the lines');
select is(pg_temp.line(2, array['LC-C1,performance_marketing,Reels,6,reels']), 'applied 1', 'one that was forgotten can follow');
select is(pg_temp.line(2, array['LC-C1,performance_marketing,Reels,6,reels']) ~ 'has this line already', true, 'the same file again loads nothing');
select is((select count(*) from public.notifications) - (select told from before_load) + (select count(*) from public.opportunities) - (select deals from before_load), 0::bigint, 'nobody got a message, and no deal was made up');

-- ---- the months
create temp table v as select private.today() as today, date_trunc('month', private.today()::timestamp)::date as month;
select is((select string_agg(i.deliverable || ' ' || m.planned_qty || ' ' || m.month, ', ' order by i.deliverable) from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id where m.brand_id = pg_temp.h(1)),
  (select 'Pages 4 ' || month || ', Reels 6 ' || month || ', Static creatives 12 ' || month from v), 'this month is planned at once, for both contracts side by side, and no month before');
select is((select string_agg(distinct (from_day = (select today from v))::text || in_force, ' ') from (select * from public.sows limit 0) z
           right join lateral (select d.from_day, d.in_force from (select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(8), 'role', 'authenticated')::text, true)) c, public.brand_deliverables(pg_temp.h(1), 6) d) x on true),
  'truetrue', 'its days count from the day of the load');
select set_config('request.jwt.claims', '', true);
select is((select bool_and(coalesce(s.expected_qty, 0) = 0 and not s.behind) from deliverables.standing((select today from v), (select month from v), pg_temp.h(1)) s), true, 'so nothing is behind on the first day');
select is((select round(sum(s.expected_qty), 4) from deliverables.standing((select (month + interval '1 month')::date from v), (select month from v), pg_temp.h(1)) s where s.planned_qty = 12),
  (select round(12 * work.working_days_between(today - 1, (month + interval '1 month')::date - 1)::numeric / nullif(work.working_days_between(month - 1, (month + interval '1 month')::date - 1), 0), 4) from v), 'and by the end of the month only the days since the load were due');
select deliverables.open_month((select (month - interval '1 month')::date from v));
select is((select count(*)::int from public.monthly_deliverables where brand_id = pg_temp.h(1) and month < (select month from v)), 0, 'the job opens no month before the load, whenever it runs');
select deliverables.open_month((select (month + interval '1 month')::date from v));
select is((select count(*)::int from public.monthly_deliverables where brand_id = pg_temp.h(1) and month > (select month from v)), 3, 'and opens the next one like any other');
delete from public.monthly_deliverables where brand_id = pg_temp.h(1) and month > (select month from v);

-- ---- who sees it, links work to it and corrects it: as any signed SOW
select is(pg_temp.act(8, 'select count(*)::text from public.sow_lines_to_link(''' || pg_temp.h(1) || ''')'), '3', 'its Account Manager links work to the lines');
select is(pg_temp.act(10, 'select count(*)::text from public.sow_lines_to_link(''' || pg_temp.h(1) || ''')'), '0', 'somebody who does not see the client does not');
select is(pg_temp.act(5, 'update public.sows set imported_on = null where brand_id = ''' || pg_temp.h(1) || ''''), '0', 'loading a scope gives no right to change it by hand');
select is(pg_temp.act(8, 'update public.sows set end_on = ''2030-01-01'' where brand_id = ''' || pg_temp.h(1) || '''') ~ '^P0001: This SOW is signed', true, 'signed is signed, for its Account Manager too');
select is(pg_temp.act(8, format('insert into public.sow_items (sow_id, service_id, deliverable) select s.id, i.service_id, ''X'' from public.sows s join public.sow_items i on i.sow_id = s.id where s.brand_id = %L limit 1', pg_temp.h(1))) ~ '^P0001: This SOW is signed', true, 'also for its lines');

-- ---- ending it and taking it back
create function pg_temp.done(n int, num text, move text, day date default null, seen timestamptz default null) returns text language sql volatile as $$
  select pg_temp.act(n, format('select (public.end_loaded_sow(%L, %L, %L, %L) is not null)::text', s.id, move, day, coalesce(seen, s.updated_at)))
  from public.sows s join public.contracts c on c.id = s.contract_id where c.number = num and s.status = 'signed' $$;
create function pg_temp.runs(num text) returns text language sql volatile as $$
  select deliverables.running(s.id)::text from public.sows s join public.contracts c on c.id = s.contract_id where c.number = num and s.status = 'signed' $$;
create function pg_temp.span(a int, b int) returns text language sql stable as $$ select datemultirange(daterange((select today from v) + a, (select today from v) + b))::text $$;
create function pg_temp.plan(line text) returns text language sql volatile as $$
  select string_agg(m.planned_qty::text, ' ' order by m.planned_qty) from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id
  where m.brand_id = pg_temp.h(1) and m.month = (select month from v) and i.deliverable = line $$;
select is((select string_agg(left(pg_temp.done(n, 'LC-C1', 'end', (select today from v)), 5), ' ' order by n) from generate_series(1, 14) n where n > 2),
  (select string_agg('42501', ' ') from generate_series(1, 12)), 'only who approves a SOW ends a loaded scope, the Business Head and the Founder: not the Head of Sales');
select is(pg_temp.done(2, 'LC-C1', 'end', (select today + 40 from v), now() - interval '1 day') ~ '^P0001: Someone changed this scope', true, 'an old page changes nothing');
select is(pg_temp.done(2, 'LC-C1', 'end', (select today - 1 from v)) ~ '^P0001: That is before the first day that counts', true, 'a last day before the load is a mistake to take back');
select is(pg_temp.done(2, 'LC-C1', 'keep') || ' ' || pg_temp.done(2, 'LC-C1', 'end') || ' ' || pg_temp.done(2, 'LC-C1', 'stop'),
  'P0001: This scope has no last day. P0001: Choose the last day. 22023: end_loaded_sow: end, keep or back', 'no last day to take off, none given, and nothing else to do');
select is(pg_temp.done(2, 'LC-C1', 'end', (select today + 40 from v)), 'true', 'a last day is given');
select is((select string_agg(coalesce((s.end_on - (select today from v))::text, '-'), ' ' order by c.number) from public.sows s join public.contracts c on c.id = s.contract_id where s.imported_on is not null), '40 400', 'to this one only');
select is(pg_temp.scope(2, array['LC-C1,' || (select today + 41 from v) || ',,2024-03-20,X']) ~ '2 contract_number this contract has a scope that is not over; add the lines to that one, or give it a last day', true,
  'a second scope waits until the first is over, also when their days do not meet');
select is(pg_temp.done(2, 'LC-C1', 'keep') || ' ' || pg_temp.runs('LC-C1'), 'true ' || pg_temp.span(0, null), 'a last day that is still ahead is taken off again');

-- Work that was delivered stays on its line, so the scope is not taken back any more.
insert into public.tasks (id, key, title, brand_id, department_id, assigned_by, assignee_id, due_at, status, closed_at, sow_item_id)
select pg_temp.h(40), 'LC-T40', 'LC reel', pg_temp.h(1), d.id, pg_temp.p(9), pg_temp.p(10), now(), 'closed', now(), i.id
from public.departments d, public.sow_items i join public.sows s on s.id = i.sow_id where d.code = 'social_media' and s.brand_id = pg_temp.h(1) and i.deliverable = 'Reels';
select is(pg_temp.done(2, 'LC-C1', 'back') ~ '^P0001: Work was delivered on this scope already', true, 'not taken back once something was delivered on it');
select is(pg_temp.done(2, 'LC-C2', 'back'), 'true', 'the other one was loaded wrongly: taken back');
select is(pg_temp.plan('Pages') || ', ' || pg_temp.plan('Reels'), '0, 6', 'its plan is gone, the other contract''s stays');
select is(pg_temp.scope(2, array['LC-C2,2024-04-01,,2024-03-20,Again']) || ' ' || pg_temp.line(2, array['LC-C2,seo_ai_search,Pages,5,pages']), 'applied 1 applied 1', 'and it can be loaded again');
select is(pg_temp.plan('Pages'), '0 5', 'planned once');

-- ---- behind: never in the month of the load, on the alert, the page and the home alike
create function pg_temp.behind(at date) returns text language sql stable as $$
  select count(*) filter (where s.behind) || '/' || count(*) from deliverables.standing(at, date_trunc('month', at::timestamp)::date, pg_temp.h(1)) s where s.planned_qty > 0 $$;
select is(pg_temp.behind((select (month + interval '1 month')::date - 1 from v)), '0/3', 'on the last day of the month of the load nobody is behind');
select deliverables.open_month((select (month + interval '1 month')::date from v));
select is(pg_temp.behind((select (month + interval '1 month')::date + 25 from v)), '3/3', 'from the next month on it is like any other');
delete from public.monthly_deliverables where brand_id = pg_temp.h(1) and month > (select month from v);

-- ---- what becomes of the contract
create function pg_temp.move(num text, move text, day date) returns text language sql volatile as $$
  select pg_temp.act(5, format('select (public.move_contract(%L, %L, %L, ''LC reason'', %L) is not null)::text', c.id, move, day, c.updated_at)) from public.contracts c where c.number = num $$;
select is(pg_temp.load(5, 'contracts', '{brand_slug,number,pricing_model,status,start_on}', array['lc-one,LC-C6,retainer,paused,2024-04-01'])
          || ' ' || pg_temp.scope(2, array['LC-C6,2024-04-01,,2024-03-20,X']) || pg_temp.runs('LC-C6'), 'applied 1 applied 1{}', 'a contract that was paused when it was loaded plans nothing');
select is(pg_temp.move('LC-C6', 'resume', (select today from v)) || pg_temp.runs('LC-C6'), 'true' || pg_temp.span(0, null), 'until it is resumed');
select is(pg_temp.move('LC-C1', 'pause', (select today from v)) || pg_temp.runs('LC-C1'), 'true{}', 'paused on the Billing tab: nothing is due from that day on');
select is((select count(*)::int from deliverables.lines_of((select (month + interval '1 month')::date from v), pg_temp.h(1))), 1, 'and no month is opened for it, only for the other contract');
select is(pg_temp.move('LC-C1', 'resume', (select today from v)) || pg_temp.runs('LC-C1'), 'true' || pg_temp.span(0, null), 'resumed: due again');
select is(pg_temp.move('LC-C1', 'end', (select today + 10 from v)) || pg_temp.runs('LC-C1'), 'true' || pg_temp.span(0, 11), 'an end that somebody decided is the last day of its scope');
select is(pg_temp.move('LC-C1', 'keep', null) || pg_temp.runs('LC-C1'), 'true' || pg_temp.span(0, null), 'taken back, the scope goes on');
select is(pg_temp.move('LC-C1', 'end', (select today - 1 from v)) || pg_temp.runs('LC-C1') || coalesce(pg_temp.plan('Static creatives'), '-'), 'true{}0', 'ended before the load: nothing is planned any more');
select is(pg_temp.move('LC-C1', 'reopen', null) || pg_temp.runs('LC-C1') || pg_temp.plan('Static creatives'), 'true' || pg_temp.span(0, null) || '12', 'reopened: planned again');
update public.contracts set end_on = (select today + 3 from v) where number = 'LC-C1';
select is(pg_temp.runs('LC-C1'), pg_temp.span(0, null), 'an end date alone ends no contract, so no scope either');
update public.contracts set end_on = null where number = 'LC-C1';

-- ---- a deal of the same client
insert into public.contracts (brand_id, number, pricing_model, status, start_on, imported_on) values (pg_temp.h(2), 'LC-C5', 'retainer', 'active', '2024-04-01', (select today from v));
insert into public.opportunities (id, company_name, stage, source) values (pg_temp.h(50), 'LC Two (fictional) Pvt Ltd', 'sow', 'referral');
select is(pg_temp.scope(2, array['LC-C5,2024-04-01,,2024-03-20,X'], false) ~ 'this client has a deal with a SOW of its own', true, 'refused while a SOW is being agreed, found by the name before the deal has a client');
update public.opportunities set company_name = 'Somebody else', brand_id = pg_temp.h(2) where id = pg_temp.h(50);
select is(pg_temp.scope(2, array['LC-C5,2024-04-01,,2024-03-20,X'], false) ~ 'this client has a deal with a SOW of its own', true, 'or by its client');
update public.opportunities set stage = 'proposal' where id = pg_temp.h(50);
select is(pg_temp.scope(2, array['LC-C5,2024-04-01,,2024-03-20,X'], false), 'ready 1', 'an earlier stage is no hindrance');
insert into public.sows (opportunity_id, brand_id, version, status, start_on, signed_on) values (pg_temp.h(50), pg_temp.h(2), 1, 'signed', '2024-04-01', '2024-03-20');
select is(pg_temp.scope(2, array['LC-C5,2024-04-01,,2024-03-20,X'], false) ~ 'this client has a deal with a SOW of its own', true, 'a deal''s SOW in force is');

-- 40 days later: no more lines, and no taking back.
update public.sows set imported_on = imported_on - 40 where brand_id = pg_temp.h(1) and status = 'signed';
select is(pg_temp.done(2, 'LC-C2', 'back') ~ '^P0001: This scope was loaded more than 30 days ago', true, 'after 30 days it only ends');
select is(pg_temp.line(2, array['LC-C2,seo_ai_search,Links,5,links']) ~ '2 sow_contract_number this scope was loaded on .*; lines are added to it for 30 days', true, 'and takes no more lines');
-- Over: nobody ends it twice, and the next one can be loaded.
update public.sows set end_on = (select today - 1 from v) from public.contracts c where c.id = contract_id and c.number = 'LC-C1' and sows.status = 'signed';
select is(pg_temp.done(2, 'LC-C1', 'end', (select today + 9 from v)), 'P0001: This scope is over already.', 'what is over stays over');
select is(pg_temp.scope(2, array['LC-C1,' || (select today from v) || ',,2024-03-20,Renewed']), 'applied 1', 'and the next scope of the contract is loaded then');
-- One of a deal is not touched by this.
insert into public.sows (id, contract_id, brand_id, version, status, start_on, signed_on) values (pg_temp.h(31), pg_temp.h(21), pg_temp.h(2), 9001, 'signed', '2024-04-01', '2024-03-20');
select is(pg_temp.act(2, format('select public.end_loaded_sow(%L, ''back'', null, (select updated_at from public.sows where id = %L))::text', pg_temp.h(31), pg_temp.h(31))), '42501: You cannot end this scope.', 'a SOW that was not loaded is not ended here');
select is((select deliverables.in_force(pg_temp.h(31))), '[2024-04-01,)'::daterange, 'and is in force from its start as before');
select * from finish();
rollback;
