-- P2-T06: billing rules on invoices, payments and contracts.renewal_on (20261225060000_06_triggers_billing),
-- and public.invoices_to_send per role. Policies are P1-T03's (rls/14_billing); the column limits are
-- P1-T04b's (rls/27, rls/29). Fictional rows only, in a rolled-back transaction.
begin;
select plan(46);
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
select is(pg_temp.act(pg_temp.p(5), format('update public.contracts set end_on = ''2027-03-31'', renewal_on = ''2030-01-01'' where id = %L', pg_temp.i(902))), 'ok 1',
  'the Head of Sales renews a contract');
select is((select renewal_on::text from public.contracts where id = pg_temp.i(902)), '2027-03-31', 'renewal_on is worked out, never typed');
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
select is(pg_temp.act(pg_temp.p(8), format('update public.invoices set status = ''not_sent'' where id = %L', pg_temp.i(1))) || ' / ' || pg_temp.inv(1),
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

select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set total = 20000000 where id = %L', pg_temp.i(2))) || ' / ' || pg_temp.inv(2),
  'ok 1 / partially_paid by=- sent=- paid=-', 'raising what is due on a paid invoice: no longer fully paid');
select is(pg_temp.act(pg_temp.p(13), format('update public.invoices set total = 11800000 where id = %L', pg_temp.i(2))) || ' / ' || pg_temp.inv(2),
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
             and p.proname in ('derive_renewal_on', 'guard_invoices', 'guard_payments', 'settle_invoice', 'payments_settle', 'invoices_resettle', 'monthly_invoice_sent')),
  'derive_renewal_on false, guard_invoices false, guard_payments false, invoices_resettle true, monthly_invoice_sent false, payments_settle true, settle_invoice true',
  'only settling runs as the owner');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
           where has_function_privilege(r, 'private.settle_invoice(uuid)', 'execute')), 0, 'and no API role can call it');
select * from finish();
rollback;
