-- P5 loose ends C: payments.csv by invoice number and client (20261226243000), and what a client from before the panel has
-- signed: sows.csv and sow_items.csv (20261226244000). Fictional rows in a rolled-back transaction.
begin;
select plan(58);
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
           || coalesce(': ' || (select string_agg((e ->> 'row') || ' ' || coalesce(e ->> 'column', '-') || ' ' || (e ->> 'message'), ' | ' order by o)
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
select is(pg_temp.pay(array['lc-one,LC/INV/9,5000,2026-01-10,upi,LC-UTR-2,']) ~ '2 invoice_number no invoices row with this number', true, 'an unknown number is named');
select is(pg_temp.pay(array[',LC/INV/1,5000,2026-01-10,upi,LC-UTR-2,']), 'failed 0: 2 brand_slug is required: the client the invoice belongs to', 'the client is required');
select is(pg_temp.pay(array['lc-one,,5000,2026-01-10,upi,LC-UTR-2,']), 'failed 0: 2 invoice_number is required: the number of the invoice that was paid', 'and the number');
select is(pg_temp.load(13, 'payments', '{invoice_number,amount_inr,received_on}', array['LC/INV/1,1,2026-01-10']),
  'failed 0: 1 invoice_number needs the column brand_slug beside it: the client the invoice belongs to', 'a file without the client column says so');
select is(pg_temp.pay(array['lc-one,LC/INV/1,5000,2026-01-10,upi,LC-UTR-1,100']) ~ '^failed 0: 2 - this payment is recorded already', true, 'the same file again loads nothing');
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,,', 'lc-one,LC/INV/1,700,2026-01-11,upi,,']) ~ '^failed 1: 3 - this payment is recorded already', true, 'nor the same row twice in one file');
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,LC-A,', 'lc-one,LC/INV/1,700,2026-01-11,upi,LC-B,']), 'applied 2', 'two payments of one day are told apart by their references');
update public.payments set cancel_reason = 'LC typed twice', cancelled_at = now(), cancelled_by = pg_temp.p(13) where reference = 'LC-A';
select is(pg_temp.pay(array['lc-one,LC/INV/1,700,2026-01-11,upi,LC-A,']), 'applied 1', 'a cancelled one can be loaded again');
select is(pg_temp.pay(array['lc-one,LC/INV/1,0,2026-01-10,upi,LC-C,', 'lc-one,LC/INV/1,-5,2026-01-10,upi,LC-D,', 'lc-one,LC/INV/1,5,2099-01-10,upi,LC-E,', 'lc-one,LC/INV/3,5,2026-02-10,upi,LC-F,',
    'lc-one,LC/INV/1,5,2026-01-10,upi,4111 1111 1111 1111,', 'lc-one,LC/INV/1,5,2026-01-10,upi,LC-G,-1', 'lc-one,LC/INV/1,5,2026-01-10,cheese,LC-H,', 'lc-one,LC/INV/1,5,2026-01-10,upi,' || repeat('x', 61) || ','])
  ~ '^failed 0: 2 amount_inr .*more than zero \| 3 amount_inr must be rupees.* \| 4 received_on .*not in the future \| 5 invoice_number .*void invoice.* \| 6 reference .*card, account or PAN.* \| 7 tds_inr must be rupees.* \| 8 method must be one of.* \| 9 reference at most 60', true,
  'amounts, TDS, dates, references and void invoices are checked as the form checks them, each named by its row');
select is(pg_temp.load(14, 'payments', '{brand_slug,invoice_number,amount_inr,received_on}', array['lc-one,LC/INV/1,1,2026-01-10']) ~ 'no brands row with this slug that you can see', true, 'the Portal Admin learns nothing about clients or invoices');

-- =====================================================================================================
-- What a client has signed
-- =====================================================================================================
create function pg_temp.may(sheet text) returns text language sql as $$
  select string_agg(n::text, ' ' order by n) from generate_series(1, 14) n where pg_temp.act(n, format('select private.import_may_load(%L)::text', sheet)) = 'true' $$;
select is(array[pg_temp.may('sows'), pg_temp.may('sow_items'), pg_temp.may('contracts')], '{2 5 14,2 5 14,2 5 14}', 'who sends them is who sends contracts');
select is(pg_temp.load(5, 'contracts', '{brand_slug,number,pricing_model,status,start_on,end_on,monthly_fee_inr}',
  array['lc-one,LC-C1,retainer,active,2024-04-01,,50000', 'lc-one,LC-C2,retainer,paused,2024-04-01,,60000', 'lc-two,LC-C3,retainer,ended,2023-04-01,2024-03-31,50000', 'lc-two,LC-C4,retainer,active,2024-04-01,,1']), 'applied 4', 'the contracts of before the panel');
select is(pg_temp.load(5, 'contract_services', '{contract_number,service_code,monthly_fee_inr}', array['LC-C1,performance_marketing,50000', 'LC-C2,seo_ai_search,60000']), 'applied 2',  'with their services');
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on) values (pg_temp.h(21), pg_temp.h(2), 'LC-DEAL', 'retainer', 'active', '2024-04-01');
create function pg_temp.scope(n int, rows text[], p_apply boolean default true) returns text language sql as $$
  select pg_temp.load(n, 'sows', '{contract_number,start_on,end_on,signed_on,client_signatory}', rows, p_apply) $$;
create function pg_temp.line(n int, rows text[], p_apply boolean default true) returns text language sql as $$
  select pg_temp.load(n, 'sow_items', '{sow_contract_number,service_code,deliverable,quantity_per_month,unit}', rows, p_apply) $$;
create temp table before_load as select (select count(*) from public.notifications) as told, (select count(*) from public.opportunities) as deals;

select is(pg_temp.line(5, array['LC-C1,performance_marketing,Campaigns,4,campaigns']) ~ '2 sow_contract_number no scope was loaded for a contract with this number; load sows.csv first', true, 'lines come after the scope');
select is(pg_temp.scope(5, array['LC-NONE,2024-04-01,,2024-03-20,X', 'LC-DEAL,2024-04-01,,2024-03-20,X', 'LC-C3,2024-04-01,,2024-03-20,X', 'LC-C1,,,2024-03-20,X', 'LC-C1,2024-04-01,,,X', 'LC-C1,2024-04-01,2024-09-30,2024-03-20,X', 'LC-C1,1999-04-01,,2024-03-20,X',
    'LC-C1,2024-04-01,,' || (pg_temp.today() + 1) || ',X', ',2024-04-01,,2024-03-20,X'])
  ~ '^failed 0: 2 contract_number no contracts row.* \| 3 contract_number this contract was not loaded from a file.* \| 4 contract_number this contract is not running any more.* \| 5 start_on is required.* \| 6 signed_on is required.* \| 7 end_on this scope was over on 2024-09-30.* \| 8 start_on must lie between.* \| 9 signed_on was signed after the contract was loaded.*goes through a deal, where it is approved \| 10 contract_number is required',
  true, 'refused, each by its row: no such contract, one of a deal, one that is over, days that are missing or cannot be, and a scope signed after the load');
select is(pg_temp.scope(8, array['LC-C1,2024-04-01,,2024-03-20,X']), 'sheet_not_allowed', 'the Account Manager loads none, as no contracts');
select is(pg_temp.scope(14, array['LC-C1,2024-04-01,,2024-03-20,X']) ~ '^failed 0', true, 'the Portal Admin''s rows are refused');
select is(pg_temp.act(5, format('insert into public.sows (contract_id, brand_id, start_on, signed_on, status) select id, brand_id, ''2024-04-01'', ''2024-03-20'', ''signed'' from public.contracts where number = ''LC-C1''')) ~ '^42501', true, 'nor is there a way past the file');
select is(pg_temp.scope(5, array['LC-C1,2024-04-01,,2024-03-20,Client one', 'LC-C2,2024-04-01,' || (pg_temp.today() + 400) || ',2024-03-20,Client two'], false), 'ready 2', 'a check writes nothing');
select is((select count(*)::int from public.sows where imported_on is not null), 0, 'nothing yet');
select is(pg_temp.scope(5, array['LC-C1,2024-04-01,,2024-03-20,Client one', 'LC-C2,2024-04-01,' || (pg_temp.today() + 400) || ',2024-03-20,Client two']), 'applied 2', 'the Head of Sales loads what they signed');
select is((select string_agg(concat_ws(' ', c.number, s.status, s.signed_on, s.imported_on = pg_temp.today(), s.brand_id = pg_temp.h(1), s.opportunity_id is null, s.approved_by is null, s.approved_at is null, s.created_by = pg_temp.p(5)), ' | ' order by c.number)
           from public.sows s join public.contracts c on c.id = s.contract_id where s.imported_on is not null),
  'LC-C1 signed 2024-03-20 t t t t t t | LC-C2 signed 2024-03-20 t t t t t t', 'signed on the day of the file, without a deal, and with no approval that nobody gave');
select is(pg_temp.scope(2, array['LC-C1,2024-04-01,,2024-03-20,X']) ~ '2 contract_number this contract has a scope already', true, 'not twice');

select is(pg_temp.line(5, array['LC-C1,seo_ai_search,Pages,4,pages', 'LC-C1,performance_marketing,Campaigns,,', 'LC-C1,performance_marketing,Campaigns,0,', 'LC-C1,performance_marketing,,4,', 'LC-C1,,Campaigns,4,', 'LC-DEAL,seo_ai_search,Pages,4,'])
  ~ '^failed 0: 2 service_code is not a service of this contract.* \| 3 quantity_per_month is required: how many a month \| 4 quantity_per_month must be more than 0.* \| 5 deliverable is required \| 6 service_code is required \| 7 sow_contract_number no scope was loaded', true,
  'refused: a service the contract does not have, no quantity, no words, and a SOW of the panel');
select is(pg_temp.line(5, array['LC-C1,performance_marketing,Static creatives,12,creatives', 'LC-C1,performance_marketing,static  CREATIVES,12,creatives']) ~ '^failed 1: 3 deliverable this contract has this line already', true, 'nor the same line twice');
select is(pg_temp.line(5, array['LC-C1,performance_marketing,Static creatives,12,creatives', 'LC-C2,seo_ai_search,Pages,4,pages']), 'applied 2', 'the lines');
select is(pg_temp.line(2, array['LC-C1,performance_marketing,Reels,6,reels']), 'applied 1', 'one that was forgotten can follow');
select is(pg_temp.line(5, array['LC-C1,performance_marketing,Reels,6,reels']) ~ 'has this line already', true, 'the same file again loads nothing');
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
create function pg_temp.done(n int, num text, day date, seen timestamptz default null) returns text language sql volatile as $$
  select pg_temp.act(n, format('select (public.end_loaded_sow(%L, %L, %L) is not null)::text', s.id, day, coalesce(seen, s.updated_at)))
  from public.sows s join public.contracts c on c.id = s.contract_id where c.number = num and s.status = 'signed' $$;
select is((select string_agg(left(pg_temp.done(n, 'LC-C1', (select today from v)), 5), ' ' order by n) from generate_series(1, 14) n where n not in (2, 5)),
  (select string_agg('42501', ' ') from generate_series(1, 12)), 'only who loads a scope ends one');
select is(pg_temp.done(5, 'LC-C1', (select today + 40 from v), now() - interval '1 day') ~ '^P0001: Someone changed this scope', true, 'an old page changes nothing');
select is(pg_temp.done(5, 'LC-C1', (select today - 1 from v)) ~ '^P0001: That is before the first day that counts', true, 'a last day before the load is a mistake to take back');
select is(pg_temp.done(5, 'LC-C1', (select today + 40 from v)), 'true', 'a last day is given');
select is((select string_agg(coalesce((s.end_on - (select today from v))::text, '-'), ' ' order by c.number) from public.sows s join public.contracts c on c.id = s.contract_id where s.imported_on is not null), '40 400', 'to this one only');
select is(pg_temp.done(2, 'LC-C2', null), 'true', 'the other one was loaded wrongly: taken back');
select is((select string_agg(i.deliverable || ' ' || m.planned_qty, ', ' order by i.deliverable) from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id where m.brand_id = pg_temp.h(1)),
  'Pages 0, Reels 6, Static creatives 12', 'its plan is gone, the other contract''s stays');
select is(pg_temp.scope(5, array['LC-C2,2024-04-01,,2024-03-20,Again']) || ' ' || pg_temp.line(5, array['LC-C2,seo_ai_search,Pages,5,pages']), 'applied 1 applied 1', 'and it can be loaded again');
select is((select string_agg(m.planned_qty::text, ' ' order by m.planned_qty) from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id where m.brand_id = pg_temp.h(1) and i.deliverable = 'Pages'), '0 5', 'planned once');
-- 40 days later: no more lines, and no taking back.
update public.sows set imported_on = imported_on - 40 where brand_id = pg_temp.h(1) and status = 'signed';
select is(pg_temp.done(5, 'LC-C2', null) ~ '^P0001: This scope was loaded more than 30 days ago', true, 'after 30 days it only ends');
select is(pg_temp.line(5, array['LC-C2,seo_ai_search,Links,5,links']) ~ '2 sow_contract_number this scope was loaded on .*; lines are added to it for 30 days', true, 'and takes no more lines');
-- A scope that is over: the page says so, and nobody ends it twice.
update public.sows set end_on = (select today - 1 from v) where brand_id = pg_temp.h(1) and end_on = (select today + 40 from v);
select is(pg_temp.done(5, 'LC-C1', (select today + 9 from v)), 'P0001: This scope is over already.', 'what is over stays over');
-- One of a deal is not touched by this.
insert into public.sows (id, contract_id, brand_id, version, status, start_on, signed_on) values (pg_temp.h(31), pg_temp.h(21), pg_temp.h(2), 9001, 'signed', '2024-04-01', '2024-03-20');
select is(pg_temp.act(5, format('select public.end_loaded_sow(%L, null, (select updated_at from public.sows where id = %L))::text', pg_temp.h(31), pg_temp.h(31))), '42501: You cannot end this scope.', 'a SOW that was not loaded is not ended here');
select is((select deliverables.in_force(pg_temp.h(31))), '[2024-04-01,)'::daterange, 'and is in force from its start as before');
select * from finish();
rollback;
