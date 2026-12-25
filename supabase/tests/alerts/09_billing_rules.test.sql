-- P2-T06: the billing alert rules (20261225061000_09_alert_rules_billing): invoice_not_sent, invoice_unpaid,
-- renewal_due. Each: when it opens (not a minute before), whom it is for, who hears, what clears it, the
-- ladder, internal brands left out, who can read the alert, and no client name or amount in its text.
-- Times are 2027 (p_now), working days with no holiday seeded in the days used. Rolled back.
begin;
select plan(39);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('26100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.live(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = k and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.priority,
                             ', ' order by n.kind, right(n.recipient_id::text, 2)), '')
  from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = k;
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('daily', t, r);
$$;
-- The live alerts of a rule, by key tail, in order.
create function pg_temp.keys(r text) returns text language sql stable as $$
  select coalesce(string_agg(right(split_part(a.dedupe_key, ':', 2), 3) || coalesce(':' || nullif(split_part(a.dedupe_key, ':', 3), ''), ''),
                             ' ' order by a.dedupe_key), 'none')
  from public.alerts a where a.rule_code = r and a.state in ('open', 'acknowledged', 'snoozed');
$$;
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
create function pg_temp.readers(r text) returns text language sql as $$
  select string_agg(lpad(u.n::text, 2, '0'), ' ' order by u.n) from generate_series(1, 14) u(n)
  where pg_temp.val(pg_temp.p(u.n), format('select count(*)::text from public.alerts where rule_code = %L', r)) <> '0';
$$;

-- 101 demo-foods retainer; 102 demo-foods project (no monthly invoice); 103 the internal brand's;
-- 104 placeholder-fitness (paused brand); 105 test-threads, starts 20 Mar 2027; 106 mock-motors draft.
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on, monthly_fee) values
  (pg_temp.i(101), 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2026-06-01', null, 15000000),
  (pg_temp.i(102), 'b0000000-0000-4000-8000-000000000001', 'project', 'active', '2026-06-01', null, null),
  (pg_temp.i(103), 'b0000000-0000-4000-8000-000000000006', 'retainer', 'active', '2026-06-01', '2027-03-20', 100),
  (pg_temp.i(104), 'b0000000-0000-4000-8000-000000000005', 'retainer', 'active', '2026-06-01', null, 100),
  (pg_temp.i(105), 'b0000000-0000-4000-8000-000000000002', 'hybrid', 'active', '2027-03-20', null, 100),
  (pg_temp.i(106), 'b0000000-0000-4000-8000-000000000004', 'retainer', 'draft', '2026-06-01', null, 100);

-- ---------------------------------------------------------------- invoice_not_sent
select pg_temp.run('invoice_not_sent', '2027-03-05 09:59+05:30');
select is(pg_temp.keys('invoice_not_sent'), 'none', 'not_sent: nothing before 10:00 on the 5th');
select pg_temp.run('invoice_not_sent', '2027-03-05 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-03',
  'not_sent: from 10:00 on the 5th, one per active contract; not a project, an internal or paused brand, a contract that starts later, or a draft');
select is((select right(a.owner_id::text, 2) || ' ' || a.severity || ' ' || a.record_type || ' ' || a.title from pg_temp.live('invoice_not_sent:' || pg_temp.i(101) || ':2027-03') a),
  '08 high contract Invoice not sent: March 2027', 'not_sent: the Account Manager''s, high, on the contract');
select is(pg_temp.told('invoice_not_sent:' || pg_temp.i(101) || ':2027-03'), '08 alert_raised high', 'not_sent: the owner is told');
select is(pg_temp.readers('invoice_not_sent'), '01 02 05 08 13', 'not_sent: read by the fee readers only, never the delivery team');
select is(alerts.ladder('invoice_not_sent'),
  '[{"to": ["sales_head"], "level": 1, "after_working_days": 1}, {"to": ["business_head"], "level": 2, "after_working_days": 2}]'::jsonb,
  'not_sent: the Head of Sales, then the Business Head');
insert into public.invoices (id, brand_id, contract_id, kind, period_month, amount, status) values
  (pg_temp.i(1), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(101), 'tax_invoice', '2027-03-01', 100, 'not_sent'),
  (pg_temp.i(2), 'b0000000-0000-4000-8000-000000000001', pg_temp.i(101), 'pro_forma', '2027-03-01', 100, 'sent');
select pg_temp.run('invoice_not_sent', '2027-03-06 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-03', 'not_sent: a filed invoice that is not sent, or a sent pro forma, does not clear it');
select pg_temp.run('invoice_not_sent', '2027-03-15 10:00+05:30');
select is((select escalation_level from pg_temp.live('invoice_not_sent:' || pg_temp.i(101) || ':2027-03')), 2, 'not_sent: it climbs');
select is(pg_temp.told('invoice_not_sent:' || pg_temp.i(101) || ':2027-03'), '02 alert_escalated high, 05 alert_escalated high, 08 alert_raised high',
  'not_sent: the Head of Sales and the Business Head are told');
select pg_temp.run('invoice_not_sent', '2027-04-02 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-03', 'not_sent: a new month does not clear last month''s unsent invoice');
select pg_temp.run('invoice_not_sent', '2027-04-05 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-03 101:2027-04 105:2027-04', 'not_sent: April is its own episode; the March starter joins');
update public.contracts set status = 'ended' where id = pg_temp.i(101);
select pg_temp.run('invoice_not_sent', '2027-04-06 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-03 105:2027-04', 'not_sent: an ended contract still owes March''s invoice');
update public.contracts set status = 'active' where id = pg_temp.i(101);
update public.invoices set status = 'sent', sent_on = '2027-04-06' where id = pg_temp.i(1);
select pg_temp.run('invoice_not_sent', '2027-04-07 10:00+05:30');
select is((select state || ': ' || resolution_note from public.alerts where dedupe_key = 'invoice_not_sent:' || pg_temp.i(101) || ':2027-03'),
  'auto_resolved: Cleared: the invoice was sent, or the contract is no longer billed.', 'not_sent: sending March''s clears March''s');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-04 105:2027-04', 'not_sent: and only March''s');
-- An invoice filed without its contract counts while the brand has one monthly contract.
insert into public.invoices (id, brand_id, kind, period_month, amount, status) values
  (pg_temp.i(3), 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2027-04-01', 100, 'sent');
select pg_temp.run('invoice_not_sent', '2027-04-08 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '105:2027-04', 'not_sent: a sent invoice with no contract named covers the brand''s only monthly contract');
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values
  (pg_temp.i(107), 'b0000000-0000-4000-8000-000000000001', 'performance', 'active', '2027-01-01');
select pg_temp.run('invoice_not_sent', '2027-04-09 10:00+05:30');
select is(pg_temp.keys('invoice_not_sent'), '101:2027-04 105:2027-04 107:2027-04', 'not_sent: with two monthly contracts it covers neither');
update public.invoices set status = 'void' where id = pg_temp.i(1);
select is(private.monthly_invoice_sent(pg_temp.i(101), 'b0000000-0000-4000-8000-000000000001', '2027-03-01'), false, 'not_sent: a void invoice is not a sent one');
update public.alert_rules set params = '{"day": 10}' where code = 'invoice_not_sent';
select pg_temp.run('invoice_not_sent', '2027-05-09 12:00+05:30');
select is(pg_temp.keys('invoice_not_sent') ~ '2027-05', false, 'not_sent: the "day" threshold moves it');
update public.alert_rules set params = '{"day": 5}' where code = 'invoice_not_sent';
-- No Account Manager with access: the Head of Sales.
update public.people set employment_status = 'exited' where id = pg_temp.p(8);
select is(alerts.billing_owner(pg_temp.p(8)), pg_temp.p(5), 'the Head of Sales owns billing alerts of a brand whose Account Manager left');
update public.people set employment_status = 'active' where id = pg_temp.p(8);
select is(array[alerts.billing_owner(pg_temp.p(8)), alerts.billing_owner(null)], array[pg_temp.p(8), pg_temp.p(5)], 'the Account Manager while there; the Head of Sales when none is named');

-- ---------------------------------------------------------------- invoice_unpaid
insert into public.invoices (id, brand_id, kind, number, issued_on, due_on, amount, total, status, sent_on) values
  (pg_temp.i(11), 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', 'ZQX-11', '2027-03-01', '2027-03-08', 7654321, 7654321, 'sent', '2027-03-01'),
  (pg_temp.i(12), 'b0000000-0000-4000-8000-000000000001', 'credit_note', 'ZQX-12', '2027-03-01', '2027-03-08', 100, 100, 'sent', '2027-03-01'),
  (pg_temp.i(13), 'b0000000-0000-4000-8000-000000000006', 'tax_invoice', 'ZQX-13', '2027-03-01', '2027-03-08', 100, 100, 'sent', '2027-03-01'),
  (pg_temp.i(14), 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', 'ZQX-14', '2027-03-01', '2027-03-08', 100, 100, 'not_sent', null),
  (pg_temp.i(15), 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', 'ZQX-15', '2027-03-01', null, 100, 100, 'sent', '2027-03-01');
select pg_temp.run('invoice_unpaid', '2027-03-09 09:59+05:30');
select is(pg_temp.keys('invoice_unpaid'), 'none', 'unpaid: nothing until 10:00 the day after the due date');
select pg_temp.run('invoice_unpaid', '2027-03-09 10:00+05:30');
select is(pg_temp.keys('invoice_unpaid'), '011', 'unpaid: the overdue invoice; not a credit note, an internal brand''s, an unsent one or one with no due date');
select is((select right(a.owner_id::text, 2) || ' ' || a.severity || ' ' || a.record_type || ' ' || a.link_path || ' ' || a.detail from pg_temp.live('invoice_unpaid:' || pg_temp.i(11)) a),
  '08 high invoice /billing/' || pg_temp.i(11) || ' It was due Mon 08 Mar. Follow up with the client.', 'unpaid: the Account Manager''s, high');
select is(pg_temp.readers('invoice_unpaid'), '01 02 05 08 13', 'unpaid: read by the invoice''s readers');
select pg_temp.run('invoice_unpaid', '2027-03-16 09:00+05:30');
select is((select escalation_level from pg_temp.live('invoice_unpaid:' || pg_temp.i(11))), 0, 'unpaid: not escalated before 7 days');
select pg_temp.run('invoice_unpaid', '2027-03-16 10:00+05:30');
select is(pg_temp.told('invoice_unpaid:' || pg_temp.i(11)), '02 alert_escalated high, 08 alert_raised high', 'unpaid: the Business Head at 7 days');
insert into public.payments (invoice_id, amount, received_on) values (pg_temp.i(11), 54321, current_date);
select pg_temp.run('invoice_unpaid', '2027-04-08 10:00+05:30');
select is((select a.detail from pg_temp.live('invoice_unpaid:' || pg_temp.i(11)) a), 'Part of it is still unpaid. It was due Mon 08 Mar. Follow up with the client.',
  'unpaid: a part payment does not clear it');
select is(pg_temp.told('invoice_unpaid:' || pg_temp.i(11)), '01 alert_escalated high, 02 alert_escalated high, 08 alert_raised high', 'unpaid: the Founder at 30 days');
insert into public.payments (invoice_id, amount, received_on) values (pg_temp.i(11), 7600000, current_date);
select pg_temp.run('invoice_unpaid', '2027-04-09 10:00+05:30');
select is((select state || ': ' || resolution_note from public.alerts where dedupe_key = 'invoice_unpaid:' || pg_temp.i(11)),
  'auto_resolved: Cleared: the invoice was paid or voided, or its due date moved.', 'unpaid: the last payment clears it');

-- ---------------------------------------------------------------- renewal_due
update public.contracts set end_on = '2027-06-30' where id = pg_temp.i(101);
insert into public.calls (id, brand_id, kind, scheduled_at, held_at, status) values
  (pg_temp.i(201), 'b0000000-0000-4000-8000-000000000001', 'account_review', '2027-04-01 03:00+00', '2027-04-01 03:00+00', 'completed'),
  (pg_temp.i(202), 'b0000000-0000-4000-8000-000000000001', 'sales_call', '2027-05-30 06:00+00', '2027-05-30 06:00+00', 'completed'),
  (pg_temp.i(203), 'b0000000-0000-4000-8000-000000000001', 'account_review', '2027-06-20 06:00+00', null, 'scheduled');
select pg_temp.run('renewal_due', '2027-03-10 09:00+05:30');
select is(pg_temp.keys('renewal_due'), 'none', 'renewal: an internal brand''s contract is left out');
select pg_temp.run('renewal_due', '2027-05-31 08:59+05:30');
select is(pg_temp.keys('renewal_due'), 'none', 'renewal: nothing before 09:00, 30 days ahead');
select pg_temp.run('renewal_due', '2027-05-31 09:00+05:30');
select is(pg_temp.keys('renewal_due'), '101:2027-06-30',
  'renewal: 30 days ahead; a review 60 days ago, a sales call and a review not yet held do not count');
select is((select right(a.owner_id::text, 2) || ' ' || a.severity || ' ' || a.detail from pg_temp.live('renewal_due:' || pg_temp.i(101) || ':2027-06-30') a),
  '08 medium A contract renews on 30 Jun 2027 and no account review was held in the last 60 days. Book the review.', 'renewal: the Account Manager''s, medium');
select is(pg_temp.readers('renewal_due'), '01 02 05 08 13', 'renewal: read by the contract''s readers');
select pg_temp.run('renewal_due', '2027-06-04 09:00+05:30');
select is(pg_temp.told('renewal_due:' || pg_temp.i(101) || ':2027-06-30'), '05 alert_escalated high, 08 alert_raised normal', 'renewal: then the Head of Sales');
update public.calls set held_at = '2027-06-20 06:00+00', status = 'completed' where id = pg_temp.i(203);
select pg_temp.run('renewal_due', '2027-06-21 09:00+05:30');
select is(pg_temp.keys('renewal_due'), 'none', 'renewal: a review held clears it');
update public.calls set held_at = null, status = 'cancelled' where id = pg_temp.i(203);
select pg_temp.run('renewal_due', '2027-07-05 09:00+05:30');
select is(pg_temp.keys('renewal_due'), '101:2027-06-30', 'renewal: a date that passed on a still active contract is still due');
update public.contracts set end_on = '2028-06-30' where id = pg_temp.i(101);
select pg_temp.run('renewal_due', '2027-07-06 09:00+05:30');
select is(pg_temp.keys('renewal_due'), 'none', 'renewal: renewing the contract clears it');

-- ---------------------------------------------------------------- text
select is((select count(*)::int from public.alerts a where a.rule_code in ('invoice_not_sent', 'invoice_unpaid', 'renewal_due')
           and concat_ws(' ', a.title, a.detail, a.link_query, a.resolution_note) ~* 'demo foods|test threads|ZQX|76543|₹'), 0,
  'no billing alert names the client, the invoice number or an amount');
select * from finish();
rollback;
