-- P2-T06: billing rules on invoices, payments and contracts.renewal_on (20261225060000_06_triggers_billing),
-- and public.invoices_to_send per role. Policies are P1-T03's (rls/14_billing); the column limits are
-- P1-T04b's (rls/27, rls/29). Fictional rows only, in a rolled-back transaction.
begin;
select plan(78);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('26000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;
-- One statement as that person, kept: 'ok <rows>', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'ok ' || n;
  exception when others then res := sqlstate || ' ' || split_part(sqlerrm, ':', 1);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- status, sent by, days since sent, days since paid
create function pg_temp.inv(n int) returns text language sql volatile as $$
  select concat_ws(' ', x.status, 'by=' || coalesce(right(x.sent_by::text, 2), '-'),
                   'sent=' || coalesce((pg_temp.today() - x.sent_on)::text, '-'),
                   'paid=' || coalesce((pg_temp.today() - x.paid_on)::text, '-'))
  from public.invoices x where x.id = pg_temp.i(n);
$$;

-- Contracts: C1 demo-foods (AM 08), 15 day terms; C3 the internal brand's.
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on, term_months, payment_terms_days, monthly_fee) values
  (pg_temp.i(901), 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2026-01-10', null, null, 15, 15000000),
  (pg_temp.i(902), 'b0000000-0000-4000-8000-000000000002', 'retainer', 'active', '2026-01-31', null, 13, 7, 15000000),
  (pg_temp.i(903), 'b0000000-0000-4000-8000-000000000006', 'retainer', 'active', '2026-01-10', '2026-12-31', 6, 7, 100);
insert into public.invoices (id, brand_id, contract_id, kind, period_month, issued_on, amount, gst, total) values
  (pg_temp.i(1), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-02-01', '2026-02-02', 10000000, 1800000, 11800000),
  (pg_temp.i(2), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-03-01', '2026-03-02', 10000000, 1800000, null),
  (pg_temp.i(3), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-04-01', '2026-04-02', 10000000, null, null),
  (pg_temp.i(4), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'credit_note', null, '2026-04-02', 100000, null, null),
  (pg_temp.i(5), 'b0000000-0000-4000-8000-000000000001', null, 'pro_forma', null, null, 100000, 18000, 118000);

-- ---------------------------------------------------------------- A. renewal_on
select is((select array_agg(coalesce(c.renewal_on::text, 'none') order by c.id) from public.contracts c where c.id in (pg_temp.i(901), pg_temp.i(902), pg_temp.i(903))),
  '{none,2027-02-28,2026-12-31}'::text[], 'renewal_on: none when rolling, start_on + term_months (month end), end_on first');
-- guard_contracts refuses a typed date; renewal_on_derive fires after it and changes the column in the same write.
select is(pg_temp.act(pg_temp.p(5), format('update public.contracts set end_on = ''2027-03-31'' where id = %L', pg_temp.i(902))), 'ok 1',
  'the Head of Sales renews a contract by its end date');
select is((select renewal_on::text from public.contracts where id = pg_temp.i(902)), '2027-03-31', 'renewal_on follows the new end date');
select is(pg_temp.act(pg_temp.p(5), format('update public.contracts set end_on = ''2028-03-31'', renewal_on = ''2030-01-01'' where id = %L', pg_temp.i(902)))
  || ' / ' || pg_temp.act(pg_temp.p(5), format('update public.contracts set renewal_on = ''2030-01-01'' where id = %L', pg_temp.i(902))),
  '42501 The billing check and the renewal date of a contract are filled in by the system. / 42501 The billing check and the renewal date of a contract are filled in by the system.',
  'renewal_on is worked out, never typed');
select is(pg_temp.act(pg_temp.p(5), format('update public.contracts set end_on = null, term_months = 24 where id = %L', pg_temp.i(902)))
  || ' ' || pg_temp.val(pg_temp.p(5), format('select renewal_on from public.contracts_public where id = %L', pg_temp.i(902))), 'ok 1 2028-01-31', 'a renewal by its months alone moves it too');
select is(pg_temp.act(pg_temp.p(5), format('update public.contracts set term_months = null where id = %L', pg_temp.i(902)))
  || ' ' || pg_temp.val(pg_temp.p(5), format('select coalesce(renewal_on::text, ''none'') from public.contracts_public where id = %L', pg_temp.i(902)))
  || ', ' || pg_temp.act(pg_temp.p(5), format('update public.contracts set monthly_fee = 15500000 where id in (%L, %L)', pg_temp.i(901), pg_temp.i(902)))
  || ' ' || pg_temp.val(pg_temp.p(5), format('select count(*) from public.contracts_public where renewal_on is null and id in (%L, %L)', pg_temp.i(901), pg_temp.i(902))),
  'ok 1 none, ok 2 2', 'a contract with no end and no months has no renewal date, also after another change');
update public.contracts set end_on = '2027-03-31', term_months = 13, monthly_fee = 15000000 where id = pg_temp.i(902);
update public.contracts set monthly_fee = 15000000 where id = pg_temp.i(901);
select is(pg_temp.act(pg_temp.p(13), format('update public.contracts set number = ''KG-C-1'' where id = %L', pg_temp.i(902))), 'ok 1',
  'Finance still edits the contract number');

-- ---------------------------------------------------------------- B. internal brands
select is(pg_temp.act(pg_temp.p(13), $q$insert into public.invoices (brand_id, kind, amount) values ('b0000000-0000-4000-8000-000000000006', 'tax_invoice', 100)$q$),
  '42501 invoices.brand_id', 'Finance cannot invoice an internal brand');
select is(pg_temp.act(pg_temp.p(8), $q$insert into public.invoices (brand_id, kind, amount) values ('b0000000-0000-4000-8000-000000000006', 'tax_invoice', 100)$q$),
  '42501 invoices.brand_id', 'nor can its Account Manager');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set brand_id = ''b0000000-0000-4000-8000-000000000006'' where id = %L', pg_temp.i(5))),
  '42501 invoices.brand_id', 'nor can an invoice be moved to one');

-- ---------------------------------------------------------------- B. source and sent_by
select is(pg_temp.act(pg_temp.p(13), $q$insert into public.invoices (brand_id, kind, amount, source) values ('b0000000-0000-4000-8000-000000000001', 'pro_forma', 100, 'finance_invoice')$q$),
  '42501 invoices.source, sent_by', 'source is the system''s, for Finance too (insert)');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set source = ''finance_invoice'' where id = %L', pg_temp.i(1))),
  '42501 invoices.source, sent_by', 'and on update');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''sent'', sent_by = %L where id = %L', pg_temp.p(8), pg_temp.i(1))),
  '42501 invoices.source, sent_by', 'sent_by is the system''s, for Finance too');
select is(pg_temp.act(pg_temp.p(13), format('insert into public.invoices (brand_id, kind, amount, status, sent_by) values (''b0000000-0000-4000-8000-000000000001'', ''pro_forma'', 100, ''sent'', %L)', pg_temp.p(13))),
  '42501 invoices.source, sent_by', 'also when it names themself on insert');

-- ---------------------------------------------------------------- B. sent
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set sent_on = current_date where id = %L', pg_temp.i(1))),
  '22023 invoices.sent_on', 'a sent date alone does not mark it sent');
select is(pg_temp.act(pg_temp.p(8), format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(1))), 'ok 1', 'the Account Manager marks it sent');
select is(pg_temp.inv(1), 'sent by=08 sent=0 paid=-', 'sent_on is today and sent_by the Account Manager');
select is((select due_on::text from public.invoices where id = pg_temp.i(1)), '2026-02-17', 'an empty due date becomes issue date + the contract''s 15 days');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set sent_on = %L where id = %L', pg_temp.today() - 3, pg_temp.i(1))), 'ok 1', 'Finance corrects the sent date');
select is(pg_temp.inv(1), 'sent by=08 sent=3 paid=-', 'who marked it sent stays');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set sent_on = %L where id = %L', pg_temp.today() + 1, pg_temp.i(1))),
  '22023 invoices.sent_on', 'a sent date is not in the future');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''not_sent'' where id = %L', pg_temp.i(1))) || ' / ' || pg_temp.inv(1),
  'ok 1 / not_sent by=- sent=- paid=-', 'undoing "sent" clears who and when');
select is(pg_temp.act(pg_temp.p(8), format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(1))), 'ok 1', 'sent again');

-- ---------------------------------------------------------------- B. paid
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''paid'' where id = %L', pg_temp.i(1))),
  '22023 invoices.paid_on', 'paid needs paid_on (QA O-9)');
select throws_ok(format('update public.invoices set status = ''paid'' where id = %L', pg_temp.i(1)), '23514', null,
  'the constraint binds the system and the later sync too');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''paid'', paid_on = %L where id = %L', pg_temp.today() + 1, pg_temp.i(1))),
  '22023 invoices.paid_on', 'a paid date is not in the future');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''paid'', paid_on = %L where id = %L', pg_temp.today() - 1, pg_temp.i(1))) || ' / ' || pg_temp.inv(1),
  'ok 1 / paid by=08 sent=0 paid=1', 'Finance marks it paid with its date');
select is(pg_temp.act(pg_temp.p(8), format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(1))),
  '42501 invoices.status', 'the Account Manager does not undo paid');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(1))) || ' / ' || pg_temp.inv(1),
  'ok 1 / sent by=08 sent=0 paid=-', 'Finance undoes it, and the paid date goes');
select is(pg_temp.act(pg_temp.p(8), format('update public.invoices set status = ''partially_paid'' where id = %L', pg_temp.i(1))),
  '42501 invoices.status', 'the Account Manager does not record part payment');

-- One tax invoice per contract and month, whatever day is typed.
select is(pg_temp.act(pg_temp.p(13), format('insert into public.invoices (brand_id, contract_id, kind, period_month, amount) values (''b0000000-0000-4000-8000-000000000001'', %L, ''tax_invoice'', ''2026-02-14'', 100)', pg_temp.i(901))),
  '23505 duplicate key value violates unique constraint "invoices_brand_id_contract_id_period_month_idx"', 'a second February invoice of the contract is refused, whatever day is typed');

-- ---------------------------------------------------------------- C. payments
select is(pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on) values (%L, 0, current_date)', pg_temp.i(1))),
  '22023 payments.amount', 'a payment is more than zero');
select is(array[pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on, reference) values (%L, 1, current_date, ''4000 0000 0000 0002'')', pg_temp.i(1))),
                pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on, reference) values (%L, 1, current_date, ''4000-0000-0000-0002'')', pg_temp.i(1)))],
  '{"22023 payments.reference","22023 payments.reference"}'::text[], 'a card number is not a reference (G-07)');
select is(pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, current_date)', pg_temp.i(4))),
  '22023 payments.invoice_id', 'a credit note takes no payment');
select is(pg_temp.act(pg_temp.p(8), format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, current_date)', pg_temp.i(1))),
  '42501 payments.*', 'the Account Manager records no payment (P1-T04b)');

-- ---------------------------------------------------------------- D. the payments decide the status
select is(pg_temp.act(pg_temp.p(13), format('insert into public.payments (id, invoice_id, amount, received_on, reference) values (%L, %L, 5000000, %L, ''UTIB0000012345678'')', pg_temp.i(801), pg_temp.i(1), pg_temp.today() - 5)) || ' / ' || pg_temp.inv(1),
  'ok 1 / partially_paid by=08 sent=0 paid=-', 'half the total: partially paid');
select is(pg_temp.act(pg_temp.p(13), format('insert into public.payments (id, invoice_id, amount, received_on) values (%L, %L, 6800000, %L)', pg_temp.i(802), pg_temp.i(1), pg_temp.today() - 2)) || ' / ' || pg_temp.inv(1),
  'ok 1 / paid by=08 sent=0 paid=2', 'the rest: paid on the last payment''s date');
select is(pg_temp.act(pg_temp.p(13), format('update public.payments set amount = 6799999 where id = %L', pg_temp.i(802))) || ' / ' || pg_temp.inv(1),
  'ok 1 / partially_paid by=08 sent=0 paid=-', 'one paisa short: not paid');
select is(pg_temp.act(pg_temp.p(13), format('update public.payments set invoice_id = %L where id = %L', pg_temp.i(2), pg_temp.i(801))) || ' / ' || pg_temp.inv(1) || ' / ' || pg_temp.inv(2),
  'ok 1 / partially_paid by=08 sent=0 paid=- / partially_paid by=- sent=- paid=-', 'moving a payment settles both invoices');
select is(pg_temp.act(pg_temp.p(13), format('update public.payments set invoice_id = %L, amount = 11800000 where id = %L', pg_temp.i(2), pg_temp.i(802))) || ' / ' || pg_temp.inv(1) || ' / ' || pg_temp.inv(2),
  'ok 1 / sent by=08 sent=0 paid=- / paid by=- sent=- paid=2', 'no payment left: sent again; without a total, amount + GST is what is due');
select is(pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on) values (%L, 99999999, current_date)', pg_temp.i(3))) || ' / ' || pg_temp.inv(3),
  'ok 1 / partially_paid by=- sent=- paid=-', 'neither GST nor total recorded: never guessed as paid (G-10)');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set status = ''void'' where id = %L', pg_temp.i(3))) || ' / '
       || pg_temp.act(pg_temp.p(13), format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, current_date)', pg_temp.i(3))),
  'ok 1 / 22023 payments.invoice_id', 'a void invoice takes no payment');

select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set amount = 18200000 where id = %L', pg_temp.i(2))) || ' / ' || pg_temp.inv(2),
  'ok 1 / partially_paid by=- sent=- paid=-', 'raising what is due on a paid invoice: no longer fully paid');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set amount = 10000000 where id = %L', pg_temp.i(2))) || ' / ' || pg_temp.inv(2),
  'ok 1 / paid by=- sent=- paid=2', 'and corrected back: paid again');

-- ---------------------------------------------------------------- invoices_to_send, per role
-- February: C1 has a sent invoice; C2 (test-threads) none; the internal brand's contract never counts.
select is((select string_agg(right(u.n::text, 2) || '=' || pg_temp.val(pg_temp.p(u.n), 'select count(*)::text from public.invoices_to_send(''2026-02-20'')'), ' ' order by u.n)
           from generate_series(1, 14) u(n)),
  '1=1 2=1 3=0 4=0 5=1 6=0 7=0 8=1 9=0 10=0 11=0 12=0 13=1 14=0',
  'invoices_to_send: the Founder, Business Head, Head of Sales, the Account Manager and Finance (docs/04 §3)');
select is((select array_agg(s.contract_id::text || ' ' || s.month || ' ' || s.due_by) from public.invoices_to_send('2026-02-20') s
           where s.contract_id in (pg_temp.i(901), pg_temp.i(902), pg_temp.i(903))),
  array[pg_temp.i(902)::text || ' 2026-02-01 2026-02-05'], 'the unsent one, due by the 5th; never the internal brand''s');
select is(has_function_privilege('anon', 'public.invoices_to_send(date)', 'execute')::text || ' '
       || (select prosecdef from pg_proc where oid = 'public.invoices_to_send(date)'::regprocedure)::text,
  'false false', 'invoices_to_send: never anon, and as the caller');

-- ---------------------------------------------------------------- shape
select is((select string_agg(p.proname || ' ' || p.prosecdef, ', ' order by p.proname) from pg_proc p
           where p.pronamespace = 'private'::regnamespace
             and p.proname in ('derive_renewal_on', 'writes_billing', 'invoice_due_on', 'has_account_number', 'guard_invoices', 'guard_payments', 'settle_invoice', 'payments_settle', 'invoices_resettle', 'monthly_invoice_sent')),
  'derive_renewal_on false, guard_invoices false, guard_payments false, has_account_number false, invoice_due_on false, invoices_resettle true, monthly_invoice_sent false, payments_settle true, settle_invoice true, writes_billing false',
  'only settling runs as the owner');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
           where has_function_privilege(r, 'private.settle_invoice(uuid)', 'execute')), 0, 'and no API role can call it');
-- =====================================================================================================
-- Round 2 (security M-1 to M-4 and Lows, QA D2 to D4 and L4, TDS)
-- =====================================================================================================
create function pg_temp.fin(q text) returns text language sql volatile as $$ select pg_temp.act(pg_temp.p(13), q); $$;
create function pg_temp.am(q text) returns text language sql volatile as $$ select pg_temp.act(pg_temp.p(8), q); $$;
-- What the row holds now (volatile: it sees what the same statement changed).
create function pg_temp.due(n int) returns text language sql volatile as $$ select concat_ws(' ', status, due_on) from public.invoices where id = pg_temp.i(n); $$;
create function pg_temp.st(n int) returns text language sql volatile as $$ select status::text from public.invoices where id = pg_temp.i(n); $$;
create function pg_temp.pay(n int) returns text language sql volatile as $$
  select concat_ws(' ', coalesce(right(cancelled_by::text, 2), '-'), cancelled_at is not null, amount) from public.payments where id = pg_temp.i(n); $$;
-- 11: sent; 12: not sent; 13: void; 14: for part payment, never marked sent
insert into public.invoices (id, brand_id, contract_id, kind, period_month, issued_on, due_on, amount, gst, total, status, sent_on) values
  (pg_temp.i(11), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-05-01', '2026-05-02', '2026-05-17', 10000000, 1800000, 11800000, 'sent', '2026-05-02'),
  (pg_temp.i(12), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-06-01', '2026-06-02', pg_temp.today() + 5, 10000000, 1800000, 11800000, 'not_sent', null),
  (pg_temp.i(13), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-07-01', '2026-07-02', null, 10000000, 1800000, 11800000, 'void', null),
  (pg_temp.i(14), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(901), 'tax_invoice', '2026-08-01', '2026-08-02', null, 10000000, 1800000, 11800000, 'not_sent', null);

-- M-1: what the Account Manager may write on an own-brand invoice
select is((select string_agg(right(u.n::text, 2), ' ' order by u.n) from generate_series(1, 14) u(n)
           where pg_temp.val(pg_temp.p(u.n), 'select private.writes_billing()::text') = 'true'), '1 2 13', 'M-1: Finance is the only role that writes billing in full (P2-T11)');
select is(pg_temp.am($q$insert into public.invoices (brand_id, kind, amount) values ('b0000000-0000-4000-8000-000000000001', 'tax_invoice', 1)$q$),
  '42501 new row violates row-level security policy for table "invoices"', 'M-1: the Account Manager adds no invoice');
select is(array[pg_temp.am(format('update public.invoices set status = ''void'' where id = %L', pg_temp.i(11))),
                pg_temp.am(format('update public.invoices set status = ''void'' where id = %L', pg_temp.i(12))),
                pg_temp.am(format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(13)))],
  array_fill('42501 invoices.status'::text, array[3]), 'M-1: nor voids one, sent or not, nor brings a void one back');
select is(array[pg_temp.am(format('update public.invoices set kind = ''credit_note'' where id = %L', pg_temp.i(11))),
                pg_temp.am(format('update public.invoices set kind = ''credit_note'' where id = %L', pg_temp.i(12))),
                pg_temp.am(format('update public.invoices set kind = ''tax_invoice'' where id = %L', pg_temp.i(4)))],
  array_fill('42501 invoices.kind'::text, array[3]), 'M-1: nor makes or unmakes a credit note');
select is(array[pg_temp.am(format('update public.invoices set kind = ''pro_forma'' where id = %L', pg_temp.i(11))),
                pg_temp.am(format('update public.invoices set period_month = ''2026-09-01'' where id = %L', pg_temp.i(11))),
                pg_temp.am(format('update public.invoices set contract_id = null where id = %L', pg_temp.i(11)))],
  array_fill('42501 invoices.*'::text, array[3]), 'M-1: nor moves a sent invoice to another kind, month or contract');
select is(pg_temp.am(format('update public.invoices set period_month = ''2026-09-01'' where id = %L', pg_temp.i(12))) || ' / '
       || pg_temp.am(format('update public.invoices set period_month = ''2026-06-01'' where id = %L', pg_temp.i(12))) || ' / '
       || pg_temp.am(format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(12))) || ' / '
       || pg_temp.am(format('update public.invoices set status = ''not_sent'' where id = %L', pg_temp.i(12))),
  'ok 1 / ok 1 / ok 1 / ok 1', 'M-1 control: they correct the month of an unsent one, mark it sent and undo it');
select is(pg_temp.fin(format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(13))) || ' / '
       || pg_temp.fin(format('update public.invoices set status = ''void'' where id = %L', pg_temp.i(13))), 'ok 1 / ok 1', 'M-1 control: Finance brings one back and voids it');

-- Round 3, R-2: "sent" is taken back by the Account Manager until the due date, in India time, whatever the
-- session's time zone (between these two, current_date is always wrong in one).
create function pg_temp.undo(who int, tz text, due date, back text) returns text language plpgsql as $$
declare
  res text;
begin
  update public.invoices set status = 'sent', sent_on = pg_temp.today() - 9, due_on = due where id = pg_temp.i(12);
  perform set_config('TimeZone', tz, true);
  res := pg_temp.act(pg_temp.p(who), format('update public.invoices set status = %L where id = %L', back, pg_temp.i(12)));
  perform set_config('TimeZone', 'UTC', true);
  return res;
end $$;
select is(array[pg_temp.undo(8, 'Pacific/Kiritimati', pg_temp.today(), 'not_sent'), pg_temp.undo(8, 'Etc/GMT+12', pg_temp.today(), 'not_sent')],
  '{"ok 1","ok 1"}'::text[], 'R-2: on the due date itself the Account Manager still takes "sent" back');
select is(array[pg_temp.undo(8, 'Pacific/Kiritimati', pg_temp.today() - 1, 'not_sent'), pg_temp.undo(8, 'Etc/GMT+12', pg_temp.today() - 1, 'not_sent'),
                pg_temp.undo(8, 'UTC', pg_temp.today() - 1, 'draft')],
  array_fill('42501 invoices.status'::text, array[3]), 'R-2: the day after they do not, to draft neither');
select is(pg_temp.undo(13, 'UTC', pg_temp.today() - 30, 'not_sent'), 'ok 1', 'R-2 control: Finance does');

-- D2: part paid always has a due date
select is(pg_temp.fin(format('insert into public.payments (id, invoice_id, amount, received_on) values (%L, %L, 100, %L)', pg_temp.i(811), pg_temp.i(14), pg_temp.today())) || ' / '
       || pg_temp.due(14),
  'ok 1 / partially_paid 2026-08-17', 'D2: a payment on an invoice not marked sent fills its due date (issue date + 15 days)');
select is(pg_temp.fin(format('update public.invoices set due_on = null where id = %L', pg_temp.i(14))) || ' / '
       || pg_temp.due(14),
  'ok 1 / partially_paid 2026-08-17', 'D2: clearing it on a part paid invoice fills it again');

-- M-3, D3: correct or cancel a payment
select is(pg_temp.fin(format('update public.payments set amount = 11800000 where id = %L', pg_temp.i(811))) || ' / ' || pg_temp.inv(14),
  'ok 1 / paid by=- sent=- paid=0', 'D3: Finance corrects a payment and the status follows');
select is(array[pg_temp.am(format('update public.payments set cancel_reason = ''Typed twice'' where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('update public.payments set cancel_reason = ''  '' where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('update public.payments set cancelled_at = now(), cancel_reason = ''x'' where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('update public.payments set cancel_reason = ''Account 12345678901'' where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('insert into public.payments (invoice_id, amount, received_on, cancel_reason) values (%L, 1, current_date, ''x'')', pg_temp.i(14)))],
  '{"42501 payments.*","22023 payments.cancel_reason","42501 payments.cancelled_at, cancelled_by","22023 payments.cancel_reason","22023 payments.cancel_reason"}'::text[],
  'M-3: cancelling is Finance''s, needs a reason, and who and when are the system''s');
select is(pg_temp.fin(format('update public.payments set cancel_reason = ''Typed twice'' where id = %L', pg_temp.i(811))) || ' / ' || pg_temp.inv(14) || ' / '
       || pg_temp.pay(811),
  'ok 1 / not_sent by=- sent=- paid=- / 13 t 11800000', 'M-3: a cancelled payment stays, says who, and counts nowhere');
select is(array[pg_temp.fin(format('update public.payments set cancel_reason = null, cancelled_at = null, cancelled_by = null where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('update public.payments set amount = 5 where id = %L', pg_temp.i(811))),
                pg_temp.fin(format('delete from public.payments where id = %L', pg_temp.i(811)))],
  '{"22023 payments.cancelled_at","22023 payments.cancelled_at","42501 permission denied for table payments"}'::text[], 'M-3: and is closed, never deleted (G-02)');

-- M-4: no future payment, by the IST day
select is(pg_temp.fin(format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, %L)', pg_temp.i(11), pg_temp.today() + 1)) || ' / '
       || pg_temp.fin(format('insert into public.payments (id, invoice_id, amount, received_on) values (%L, %L, 1, %L)', pg_temp.i(812), pg_temp.i(11), pg_temp.today())) || ' / '
       || pg_temp.fin(format('update public.payments set received_on = %L where id = %L', pg_temp.today() + 1, pg_temp.i(812))),
  '22023 payments.received_on / ok 1 / 22023 payments.received_on', 'M-4: tomorrow (IST) is refused, today is not');
select throws_ok(format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, ''2099-01-01'')', pg_temp.i(11)), '22023', null, 'M-4: for the system too');

-- Round 3, R-4: the check after the invoice's row is locked (the system skips the one before it).
select throws_ok(format('insert into public.payments (invoice_id, amount, received_on) values (%L, 1, %L)', pg_temp.i(13), pg_temp.today()),
  '22023', 'payments.invoice_id: a void invoice or a credit note takes no payment', 'R-4: a void invoice takes no payment, from the system neither');

-- L-2: a typed status does not override the payments
select is(pg_temp.fin(format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(11))) || ' / ' || (pg_temp.inv(11) ~ 'partially_paid')
       || ' / ' || pg_temp.fin(format('update public.invoices set status = ''void'' where id = %L', pg_temp.i(11)))
       || ' / ' || pg_temp.fin(format('update public.invoices set status = ''sent'' where id = %L', pg_temp.i(11)))
       || ' / ' || pg_temp.st(11),
  'ok 1 / true / ok 1 / ok 1 / partially_paid', 'L-2: a part paid invoice set to sent, or brought back from void, is part paid');

-- TDS: settles the invoice, on its own column
select is(pg_temp.fin(format('update public.payments set amount = 10800000, tds = 999999 where id = %L', pg_temp.i(812))) || ' / '
       || pg_temp.st(11) || ' / '
       || pg_temp.fin(format('update public.payments set tds = 1000000 where id = %L', pg_temp.i(812))) || ' / '
       || pg_temp.st(11) || ' / ' || pg_temp.pay(812),
  'ok 1 / partially_paid / ok 1 / paid / - f 10800000', 'TDS: received plus withheld reaches the total to the paisa; the amount received stays');
select is(pg_temp.fin(format('update public.payments set tds = -1 where id = %L', pg_temp.i(812))), '23514 new row for relation "payments" violates check constraint "payments_tds_not_negative"', 'TDS is not negative');

-- L-1: amounts
select is(array[pg_temp.fin(format('update public.invoices set total = 1 where id = %L', pg_temp.i(12))),
                pg_temp.fin(format('update public.invoices set amount = -100, gst = 0, total = -100 where id = %L', pg_temp.i(12))),
                pg_temp.fin(format('update public.invoices set gst = -1, total = null where id = %L', pg_temp.i(12))),
                pg_temp.fin(format('update public.invoices set gst = null, total = null where id = %L', pg_temp.i(12)))],
  '{"23514 new row for relation \"invoices\" violates check constraint \"invoices_total_adds_up\"","23514 new row for relation \"invoices\" violates check constraint \"invoices_amounts_not_negative\"","23514 new row for relation \"invoices\" violates check constraint \"invoices_amounts_not_negative\"","ok 1"}'::text[],
  'L-1: the total is amount + GST, nothing is negative, and missing stays missing');

-- L-3: G-07 in the reference (made-up numbers)
select is((select array_agg(x) from unnest(array['4000.0000.0000.0002', '4000/0000/0000/0002', 'card 4000000000000002', 'paid by 4000 0000 0000 0002 today', '3000 000000 00009',
                                                 'A/c 12345678901', 'AAAAA0000A', 'PAN: aaaaa 0000 a', 'panAAAAA0000A', '27AAAAA0000A1Z5']) x
           where not private.has_account_number(x)), null, 'L-3: card, account and PAN numbers, whatever is around them');
select is((select array_agg(x) from unnest(array['UTIB0000012345678', 'UTIBR52026122500012345', '412345678901', 'UPI 412345678901', 'UTR 12345', 'Cheque 0123 HDFC', 'KG/26-27/001', 'Receipt 25-12-2026', null, '']) x
           where private.has_account_number(x)), null, 'L-3 control: UTR, UPI, cheque and receipt references are allowed');

-- D4, L4: what /billing lists
update public.contracts set status = 'ended' where id = pg_temp.i(902);
select is((select count(*)::int from public.invoices_to_send('2026-06-01') s where s.contract_id = pg_temp.i(902)), 0, 'D4 control: an ended contract is not listed');
insert into public.alerts (rule_code, record_type, record_id, dedupe_key, title, detail, link_path, severity, owner_id, brand_id)
  values ('invoice_not_sent', 'contract', pg_temp.i(902), 'invoice_not_sent:' || pg_temp.i(902) || ':2026-06', 'Invoice not sent: June 2026', 'Not sent.', '/billing?month=2026-06', 'high', pg_temp.p(8), 'b0000000-0000-4000-8000-000000000002');
select is((select string_agg(pg_temp.val(pg_temp.p(n), format('select count(*)::text from public.invoices_to_send(''2026-06-01'') where contract_id = %L', pg_temp.i(902))), ' ' order by n) from unnest(array[1, 2, 5, 8, 9, 13]) n),
  '1 1 1 1 0 1', 'D4: while its June alert is open, June lists it, for the people who read billing');
select is((select count(*)::int from public.invoices_to_send('2026-07-01') s where s.contract_id = pg_temp.i(902)), 0, 'D4: and only June');
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values (pg_temp.i(904), 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2026-10-20');
select is((select string_agg(coalesce(s.due_by::text, 'none'), ' ' order by m) from unnest(array['2026-09-01', '2026-10-01', '2026-11-01']::date[]) m
           cross join lateral public.invoices_to_send(m) s where s.contract_id = pg_temp.i(904)),
  'none 2026-11-05', 'L4: a contract that starts after the 5th is listed for its first month, with no due day (so no alert)');

select * from finish();
rollback;
