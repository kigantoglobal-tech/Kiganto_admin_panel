-- P3-T09: client reports (docs/02 F15, 20261226200000 and 20261226201000): who writes and sends, what a report says, consent,
-- once-only sending, and what the WhatsApp webhook records. Fictional fixtures, rolled back; nothing is sent.
-- The report day is Wed 10 Mar 2027, 07:30 IST (02:00 UTC), about Tue 9 Mar.
begin;
select plan(156);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('client_daily_report_time', '"07:30"')) v(key, value) where s.key = v.key;
-- P3-T04's columns, when this branch does not have them yet.
alter table public.ad_accounts add column if not exists time_zone text default 'Asia/Kolkata', add column if not exists archived_at timestamptz;
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('58000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- One statement as that person, kept: the first column of its row, 'done <rows>' without one, or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; res := coalesce(res, 'null');
    else execute q; get diagnostics c = row_count; res := 'done ' || c; end if;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same as each of the 14 seeded people, undone: 'y' done, '0' no row, else the SQLSTATE. In the order founder bh dmh oh hos exec
-- ops am tl emp hr talent fin admin.
create function pg_temp.each(q text) returns text language plpgsql as $$
declare
  c bigint;
  res text[] := '{}';
  one text;
begin
  for n in 1..14 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q;
      get diagnostics c = row_count;
      raise exception using errcode = 'XT003', message = case when c > 0 then 'y' else '0' end;
    exception when sqlstate 'XT003' then one := sqlerrm; when others then one := sqlstate;
    end;
    execute 'reset role';
    res := res || one;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return array_to_string(res, ' ');
end $$;
create function pg_temp.report(brand int, k text default 'daily') returns public.client_reports language sql stable as $$
  select * from public.client_reports where brand_id = pg_temp.b(brand) and kind = k::public.report_kind order by period_start desc limit 1;
$$;
-- "<contact> <channel> <state>[ detail]" of a brand's daily report.
create function pg_temp.sends(brand int) returns text language sql stable as $$
  select coalesce(string_agg(right(d.contact_id::text, 2) || ' ' || d.channel || ' ' || d.state || coalesce(' ' || d.detail, ''), ', ' order by d.contact_id, d.channel), '')
  from public.client_report_deliveries d where d.report_id = (pg_temp.report(brand)).id;
$$;
-- The text of one line of a report, 'note: ...' for a section without lines.
create function pg_temp.line(d jsonb, k text, l text) returns text language sql immutable as $$
  select r ->> 'text' from jsonb_array_elements(d -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'key' = k and r ->> 'label' = l;
$$;
create function pg_temp.note(d jsonb, k text) returns text language sql immutable as $$
  select string_agg(s ->> 'note', ' | ') from jsonb_array_elements(d -> 'sections') s where s ->> 'key' = k;
$$;

-- ---- fixtures ---------------------------------------------------------------------------------------------
-- b1: Meta (main) and Google, contacts 01 email and WhatsApp, 02 the same email as 01, 03 a tick without a date of
-- consent, 04 not on the list. b2: an account in dollars. b4: a second Meta account that was never read. b5 is made
-- internal. b6 has nobody on the list.
update public.brands set status = 'active', kind = 'client' where id in (pg_temp.b(1), pg_temp.b(2), pg_temp.b(4), pg_temp.b(6));
insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  (pg_temp.x(90), 'fixture-internal', 'Fixture Internal', 'internal', 'active', pg_temp.p(8)),
  (pg_temp.x(91), 'fixture-left', 'Fixture Left', 'client', 'churned', pg_temp.p(8));
update public.brand_contacts set receives_daily_report = false;
insert into public.brand_contacts (id, brand_id, name, email, phone, is_primary, receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at) values
  (pg_temp.x(1), pg_temp.b(1), 'Asha Fixture', 'Asha@client.test', '+91 98765 43210', true, true, true, '2027-01-05 10:00+05:30'),
  (pg_temp.x(2), pg_temp.b(1), 'Office Fixture', 'asha@client.test', null, false, true, false, null),
  (pg_temp.x(3), pg_temp.b(1), 'Bala Fixture', 'bala@client.test', '9876500001', false, true, true, null),
  (pg_temp.x(4), pg_temp.b(1), 'Chitra Fixture', 'chitra@client.test', '9876500002', false, false, true, '2027-01-05 10:00+05:30'),
  (pg_temp.x(5), pg_temp.b(2), 'Dev Fixture', 'dev@client.test', null, true, true, false, null),
  (pg_temp.x(6), pg_temp.b(4), 'Esha Fixture', 'esha@client.test', null, true, true, false, null),
  (pg_temp.x(7), pg_temp.x(90), 'Own Fixture', 'own@client.test', null, true, true, false, null),
  (pg_temp.x(8), pg_temp.x(91), 'Left Fixture', 'left@client.test', null, true, true, false, null);
insert into public.ad_accounts (id, brand_id, platform, external_id, currency, connection_status, objective, last_synced_at, history_read_at) values
  (pg_temp.x(11), pg_temp.b(1), 'meta', '5800000011', 'INR', 'connected', 'leads', '2027-03-09 23:40+05:30', '2027-02-01'),
  (pg_temp.x(12), pg_temp.b(1), 'google', '5800000012', 'INR', 'connected', 'sales', '2027-03-09 20:00+05:30', '2027-02-01'),
  (pg_temp.x(13), pg_temp.b(2), 'meta', '5800000013', 'USD', 'connected', 'leads', '2027-03-10 01:00+05:30', '2027-02-01'),
  (pg_temp.x(14), pg_temp.b(4), 'meta', '5800000014', 'INR', 'connected', 'sales', '2027-03-10 01:00+05:30', '2027-02-01'),
  (pg_temp.x(15), pg_temp.b(4), 'meta', '5800000015', 'INR', 'request_sent', 'sales', null, null),
  (pg_temp.x(16), pg_temp.x(90), 'meta', '5800000016', 'INR', 'connected', 'sales', '2027-03-10 01:00+05:30', '2027-02-01'),
  (pg_temp.x(17), pg_temp.x(91), 'meta', '5800000017', 'INR', 'connected', 'sales', '2027-03-10 01:00+05:30', '2027-02-01');
insert into public.ad_campaigns (id, ad_account_id, external_id, name) values (pg_temp.x(21), pg_temp.x(11), '21', 'A campaign');
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue) values
  (pg_temp.x(11), null, '2027-03-09', 12500050, 250000, 3100, 40, 40, 0, 0),
  (pg_temp.x(11), pg_temp.x(21), '2027-03-09', 12500050, 250000, 3100, 40, 40, 0, 0),
  (pg_temp.x(12), null, '2027-03-08', 100000, 900, 50, 3, 0, 3, 250000),
  (pg_temp.x(13), null, '2027-03-09', null, 4000, 90, 7, 7, 0, null);
insert into public.ad_creatives (ad_account_id, external_ad_id, name, spend_28d, results_28d) values
  (pg_temp.x(11), '31', 'Summer reel <b>', 5000000, 30), (pg_temp.x(11), '32', E' ​ ', 4000000, 1),
  (pg_temp.x(11), '33', 'Third', 3000000, null), (pg_temp.x(11), '34', 'Fourth', 2000000, 5), (pg_temp.x(11), '35', 'Never ran', 0, 0);

-- ---- numbers and phone numbers ------------------------------------------------------------------------------
select is(array(select private.whatsapp_number(n) from unnest(array['+91 98765 43210', '098765-43210', '9876543210', '919876543210', '0044 7700 900123',
    '12345', '98765 43210 / 98765 43211', '+91 98765 43210 ext 2', '', null]) with ordinality u(n, o) order by o),
  array['919876543210', '919876543210', '919876543210', '919876543210', '447700900123', null, null, null, null, null],
  'a typed phone number is used only when it is plainly one number');
select is(private.report_rupees(12500050), '₹1,25,001', 'money: Indian grouping, whole rupees');
select is(private.report_number(1234567.4), '12,34,567', 'counts: Indian grouping');
select is(private.report_change(112, 100, 'February') || '; ' || private.report_change(50, 100, 'February') || '; ' || private.report_change(100, 100, 'February'),
  '12% more than in February; 50% less than in February; about the same as in February', 'the change on the month before');
select is(coalesce(private.report_change(5, 0, 'February'), private.report_change(5, null, 'February'), private.report_change(null, 5, 'February')), null, 'nothing to compare: no change is given');

-- ---- opening ------------------------------------------------------------------------------------------------
select is(private.client_reports_tick('2027-03-10 07:25+05:30'), 0, 'before the time in settings nothing is opened');
select is((select count(*)::int from public.client_reports where kind = 'daily'), 0, 'no report yet');
select is(private.client_reports_tick('2027-03-10 07:33+05:30'), 2, 'after it: two messages of the brands whose numbers are there');
select is(array(select b.slug from public.client_reports r join public.brands b on b.id = r.brand_id where r.kind = 'daily' order by 1),
  array(select slug from public.brands where id in (pg_temp.b(1), pg_temp.b(2), pg_temp.b(4)) order by 1),
  'one report for each client brand with a contact on the list and an account that was read: not the internal one, not the one that left, not one without a contact');
select is((pg_temp.report(1)).period_start || ' ' || (pg_temp.report(1)).service_code || ' ' || ((pg_temp.report(1)).due_at at time zone 'Asia/Kolkata'), '2027-03-09 ads 2027-03-10 07:30:00',
  'it holds the day before, and is due at the time in settings');
select is((pg_temp.report(1)).status || ' ' || (pg_temp.report(1)).status_note, 'waiting meta_late', 'Meta, the main source, was read before the day ended: the report waits, and says why');
select is((pg_temp.report(1)).data, null, 'no number of a day that is not finished');
select is(pg_temp.sends(1), '', 'and nothing is queued');

-- ---- what it says -------------------------------------------------------------------------------------------
select is(pg_temp.note((pg_temp.report(2)).data, 'meta'), 'Amounts are not shown, because the ad account is not in rupees.', 'an account in dollars has no amounts');
select is(pg_temp.line((pg_temp.report(2)).data, 'meta', 'Leads'), '7', 'but its counts');
select ok((pg_temp.report(2)).data::text !~ '₹|Spend|Cost', 'no rupee sign, spend or cost anywhere in it');
select is(pg_temp.note((pg_temp.report(4)).data, 'meta'), 'No ads ran on this day. Another ad account is not connected yet, so it is not counted here.',
  'an account that was read and has no row had no ads; one that was never read is named, not counted as 0');

update public.ad_accounts set last_synced_at = '2027-03-10 08:10+05:30' where id = pg_temp.x(11);
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend) values (pg_temp.x(12), null, '2027-03-07', 100);
select is(private.client_reports_tick('2027-03-10 08:13+05:30'), 5, 'the numbers came: its messages are queued');
select is((pg_temp.report(1)).status::text, 'sending', 'the report is on its way');
select is(pg_temp.line((pg_temp.report(1)).data, 'meta', 'Spend') || ' ' || pg_temp.line((pg_temp.report(1)).data, 'meta', 'Leads') || ' ' || pg_temp.line((pg_temp.report(1)).data, 'meta', 'Cost per lead'),
  '₹1,25,001 40 ₹3,125', 'spend, leads and cost per lead (sum over sum); the campaign rows are not counted twice');
select is(pg_temp.note((pg_temp.report(1)).data, 'google') || ' ' || jsonb_array_length((select s -> 'rows' from jsonb_array_elements((pg_temp.report(1)).data -> 'sections') s where s ->> 'key' = 'google')),
  'Not available yet. 0', 'the other platform is late: it is named as not available, with no number');
select is((pg_temp.report(1)).data #>> '{sections,0,key}', 'meta', 'the main source comes first');
select is((select jsonb_agg(r ->> 'label' || ': ' || (r ->> 'text')) from jsonb_array_elements((pg_temp.report(1)).data -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'key' = 'top_ads'),
  '["Summer reel <b>: ₹50,000, 30 results", "Ad 32: ₹40,000, 1 result", "Third: ₹30,000"]'::jsonb, 'the top three ads by spend; an ad without a name has its number');
select is((pg_temp.report(1)).data -> 'manager', (select jsonb_build_object('name', coalesce(display_name, full_name), 'email', work_email) from public.people where id = pg_temp.p(8)),
  'the Account Manager is named');
select is(array(select jsonb_object_keys((pg_temp.report(1)).data) order by 1), '{brand,kind,manager,notes,period,sections,v}'::text[], 'nothing else is in it');
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend) values (pg_temp.x(14), null, '2027-03-05', null);
insert into public.ad_campaigns (id, ad_account_id, external_id) values (pg_temp.x(22), pg_temp.x(14), '22');
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend) values (pg_temp.x(14), pg_temp.x(22), '2027-03-06', 5);
select is(pg_temp.line(private.daily_report(pg_temp.b(4), '2027-03-05') -> 'data', 'meta', 'Spend'), 'Not available', 'a number the platform did not give is not 0');
select is(private.daily_report(pg_temp.b(4), '2027-03-06') ->> 'note', 'meta_late', 'a day with campaigns and no total was not written to its end');

-- ---- who gets it ----------------------------------------------------------------------------------------------
select is(pg_temp.sends(1), '01 email waiting, 01 whatsapp waiting, 03 email waiting',
  'one message per address (01 and 02 share one); WhatsApp only with a recorded date of consent; nobody who is not on the list');
select is(private.client_reports_tick('2027-03-10 08:18+05:30'), 5, 'the job again: the same five messages');
select is((select count(*)::int from public.client_reports where kind = 'daily'), 3, 'and the same reports');

-- ---- sending once ---------------------------------------------------------------------------------------------
-- Meanwhile 03 is archived.
update public.brand_contacts set archived_at = now() where id = pg_temp.x(3);
create temp table got as select * from private.claim_client_reports('{email,whatsapp}', 20, '2027-03-10 08:18+05:30');
select is((select string_agg(channel || ' ' || address || ' ' || attempt, ', ' order by channel, address) from got),
  'email asha@client.test 1, email dev@client.test 1, email esha@client.test 1, whatsapp 919876543210 1', 'the messages handed out: addresses in one spelling');
select is(pg_temp.sends(1), '01 email sending, 01 whatsapp sending, 03 email skipped no_longer_receives', 'the contact archived meanwhile gets nothing');
select is((select count(*)::int from private.claim_client_reports('{email,whatsapp}', 20, '2027-03-10 08:18+05:30')), 0, 'a second run at the same time gets nothing');
select is(private.record_client_reports((select jsonb_agg(jsonb_build_object('delivery_id', delivery_id, 'attempt', attempt, 'ok', true, 'retry', false,
    'provider', case channel when 'email' then 'gmail' else 'whatsapp_cloud' end, 'message_id', case channel when 'whatsapp' then 'wamid.fixture1' end))
  from got where address <> 'esha@client.test'), '2027-03-10 08:19+05:30'), 3, 'three went out');
select is((pg_temp.report(1)).status || ' ' || (pg_temp.report(1)).channel || ' ' || ((pg_temp.report(1)).sent_at at time zone 'Asia/Kolkata'), 'sent email, whatsapp 2027-03-10 08:19:00', 'the report is sent, with when and how');
select is((select message_key from public.client_report_deliveries where channel = 'whatsapp' and contact_id = pg_temp.x(1)), encode(sha256('wamid.fixture1'), 'hex'), 'of WhatsApp''s message id only a hash is kept');
select is(private.record_client_reports((select jsonb_agg(jsonb_build_object('delivery_id', delivery_id, 'attempt', 1, 'ok', false, 'detail', 'http_500')) from got where channel = 'whatsapp'), now()), 0,
  'a late second answer changes nothing');
select is(private.client_reports_tick('2027-03-10 08:22+05:30'), 0, 'the next job has nothing left to send');
select is((pg_temp.report(4)).status::text, 'sending', 'the message nobody answered for is still held');
select is((select count(*)::int from private.claim_client_reports('{email,whatsapp}', 20, '2027-03-10 08:24+05:30')), 0, 'after its lease it is not sent again by itself');
select is(pg_temp.sends(4) || ' ' || (pg_temp.report(4)).status || ' ' || (pg_temp.report(4)).status_note, '06 email failed no_answer not_sent no_answer', 'nobody knows whether it went out: failed, for a person to decide');

-- A refusal that is worth trying again waits like the other sends, four tries in all.
update public.client_reports set status = 'sending' where id = (pg_temp.report(4)).id;
select is(private.queue_client_report((pg_temp.report(4)).id, '2027-03-10 09:00+05:30'), 1, 'sent again: the one message that did not arrive');
create temp table one as select * from private.claim_client_reports('{email}', 20, '2027-03-10 09:00+05:30');
select is(private.record_client_reports((select jsonb_agg(jsonb_build_object('delivery_id', delivery_id, 'attempt', attempt, 'ok', false, 'retry', true, 'detail', 'http_429', 'provider', 'gmail')) from one), '2027-03-10 09:00+05:30'), 1, 'the service is busy');
select is((select state || ' ' || (next_at at time zone 'Asia/Kolkata') from public.client_report_deliveries where contact_id = pg_temp.x(6)), 'waiting 2027-03-10 09:01:00', 'it waits a minute');
select is((select count(*)::int from private.claim_client_reports('{}', 20, '2027-03-10 09:02+05:30')), 0, 'no live provider: nothing is handed out');
select is(pg_temp.sends(4) || ' ' || (pg_temp.report(4)).status_note, '06 email provider_off not_live sending_off', 'and the row says that sending is off; the report holds what would have been sent');
select ok((pg_temp.report(4)).data is not null and (pg_temp.report(4)).sent_at is null, 'it is not called sent');
update public.client_report_deliveries set state = 'sending', attempts = 1 where contact_id = pg_temp.x(6);
select is(private.record_client_reports(jsonb_build_array(jsonb_build_object('delivery_id', (select delivery_id from one), 'attempt', 1, 'ok', true, 'provider', 'mock')), now()), 1, 'a mock answers');
select is((select state::text from public.client_report_deliveries where contact_id = pg_temp.x(6)), 'provider_off', 'and never counts as sent');

-- One brand's fault does not hold up the others: a number too large to write.
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, status) values
  (pg_temp.x(62), pg_temp.b(4), 'daily', 'ads', '2027-03-04', '2027-03-04', '2027-03-10 07:29+05:30', 'waiting'),
  (pg_temp.x(63), pg_temp.b(2), 'daily', 'ads', '2027-03-04', '2027-03-04', '2027-03-10 07:30+05:30', 'waiting');
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, leads) values (pg_temp.x(14), null, '2027-03-04', 1, 1, 1e30);
select lives_ok($$ select private.client_reports_tick('2027-03-10 09:40+05:30') $$, 'a report that cannot be made');
select is((select string_agg(status || ' ' || coalesce(status_note, '-'), ', ' order by id) from public.client_reports where id in (pg_temp.x(62), pg_temp.x(63))), 'waiting build_failed, sending -',
  'waits and says so; the next brand''s goes out');
update public.client_reports set status = 'draft' where id in (pg_temp.x(62), pg_temp.x(63));
update public.client_report_deliveries set state = 'skipped', detail = 'too_late' where report_id = pg_temp.x(63);

-- The day is over.
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, status, status_note) values
  (pg_temp.x(60), pg_temp.b(6), 'daily', 'ads', '2027-03-08', '2027-03-08', '2027-03-09 07:30+05:30', 'waiting', 'meta_late'),
  (pg_temp.x(61), pg_temp.b(1), 'daily', 'ads', '2027-03-08', '2027-03-08', '2027-03-09 07:30+05:30', 'waiting', 'meta_late');
select lives_ok($$ select private.client_reports_tick('2027-03-10 21:05+05:30') $$, 'the job in the evening');
select is((select string_agg(status || ' ' || status_note, ', ' order by id) from public.client_reports where id in (pg_temp.x(60), pg_temp.x(61))), 'not_sent no_contact, not_sent meta_late',
  'reports that still waited are closed, with the reason; one without a contact left says so');
select is((select count(*)::int from public.client_reports where kind = 'daily' and period_start = '2027-03-09' and brand_id = pg_temp.b(6)), 0, 'nobody on the list: no report');

-- ---- WhatsApp's answers ------------------------------------------------------------------------------------------
select is(public.whatsapp_delivery_updates('[{"id": "wamid.fixture1", "status": "read", "at": "1804646400"}, {"id": "wamid.other", "status": "delivered", "at": "1804646400"}, {"id": "wamid.fixture1", "status": "sent", "at": "1"}]'), 1, 'read; an id that is not ours does nothing');
select ok((select delivered_at is not null and read_at is not null and state = 'sent' from public.client_report_deliveries where channel = 'whatsapp' and contact_id = pg_temp.x(1)), 'read is also delivered');
select is(public.whatsapp_delivery_updates('[{"id": "wamid.fixture1", "status": "failed", "at": "1804646400", "code": "131026"}]'), 0, 'a late "failed" does not undo a message that arrived');
update public.client_report_deliveries set delivered_at = null, read_at = null, state = 'sent' where channel = 'whatsapp' and contact_id = pg_temp.x(1);
update public.client_report_deliveries set state = 'failed' where channel = 'email' and contact_id = pg_temp.x(1);
select is(public.whatsapp_delivery_updates('[{"id": "wamid.fixture1", "status": "failed", "at": "1804646400", "code": "131026"}]'), 1, 'WhatsApp could not deliver it');
select is(pg_temp.sends(1) || ' ' || (pg_temp.report(1)).status || ' ' || coalesce((pg_temp.report(1)).sent_at::text, 'no time'),
  '01 email failed, 01 whatsapp failed graph.131026, 03 email skipped no_longer_receives not_sent no time', 'nobody has it, so the report is not sent');
select is(public.whatsapp_stop('[{"number": "919876543210", "at": "1700000000"}, {"number": "919999999999", "at": "1700000000"}]'), 1, 'two STOPs, one from a stranger');
select is(private.report_address(pg_temp.x(1), pg_temp.b(1), 'daily', 'whatsapp'), '919876543210', 'one from before the consent does nothing');
update public.brand_contacts set whatsapp_opt_in_at = now() - interval '1 day' where id = pg_temp.x(1);
select is(public.whatsapp_stop(jsonb_build_array(jsonb_build_object('number', '919876543210', 'at', floor(extract(epoch from now()))::text))), 1, 'a STOP');
select ok((select not whatsapp_opt_in from public.brand_contacts where id = pg_temp.x(1)) and private.whatsapp_stopped_at('098765 43210') is not null, 'is recorded for the number, with its time');
select is(private.report_address(pg_temp.x(1), pg_temp.b(1), 'daily', 'whatsapp'), null, 'and WhatsApp is closed for them');
select is(private.report_address(pg_temp.x(1), pg_temp.b(1), 'daily', 'email'), 'asha@client.test', 'email is not');
select is(pg_temp.act(8, format('update public.brand_contacts set whatsapp_opt_in = true, whatsapp_opt_in_at = %L where id = %L', now() - interval '2 days', pg_temp.x(1))),
  '22023: This number said STOP on WhatsApp after that consent', 'an older consent does not undo it');
select is(pg_temp.each('update public.whatsapp_stops set stopped_at = null'), array_to_string(array_fill('42501'::text, array[14]), ' '), 'nor does a person take it away');
select is(pg_temp.act(8, format('update public.brand_contacts set whatsapp_opt_in = true, whatsapp_opt_in_at = now() + interval ''1 minute'' where id = %L', pg_temp.x(1))), 'done 1', 'new consent can be recorded');
select is(private.report_address(pg_temp.x(1), pg_temp.b(1), 'daily', 'whatsapp'), '919876543210', 'and counts');

-- ---- the monthly report --------------------------------------------------------------------------------------------
update public.brands set client_since = '2026-01-01' where id = pg_temp.b(1);
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue)
select pg_temp.x(11), null, d, 100000, 1000, 10, 1, 1, 0, 0 from generate_series('2027-01-01'::date, '2027-02-28', '1 day') d;
update public.ad_metrics_daily set spend = 200000 where ad_account_id = pg_temp.x(11) and date between '2027-02-01' and '2027-02-28';
insert into public.social_accounts (id, brand_id, platform, handle) values (pg_temp.x(41), pg_temp.b(1), 'instagram', '@fixture58'), (pg_temp.x(42), pg_temp.b(1), 'youtube', 'fixture58tube');
insert into public.social_metrics_daily (social_account_id, date, followers, reach)
select pg_temp.x(41), d, 1000 + (d::date - '2027-01-31'::date) * 10, 100 from generate_series('2027-01-31'::date, '2027-02-28', '1 day') d;
insert into public.seo_sites (id, brand_id, domain) values (pg_temp.x(51), pg_temp.b(1), 'fixture58.example');
insert into public.seo_metrics_daily (site_id, date, clicks, organic_sessions)
select pg_temp.x(51), d, 5, case when d < '2027-02-20' then 3 end from generate_series('2027-02-02'::date, '2027-03-01', '1 day') d;
select is(pg_temp.report(1, 'monthly'), null, 'no monthly report before the month is over');
select ok(private.monthly_reports_tick('2027-03-01 06:11+05:30') > 0, 'on the 1st the drafts are opened');
select is(private.monthly_reports_tick('2027-03-02 06:11+05:30'), 0, 'once');
select is((pg_temp.report(1, 'monthly')).period_start || ' ' || (pg_temp.report(1, 'monthly')).period_end || ' ' || (pg_temp.report(1, 'monthly')).status || ' ' || ((pg_temp.report(1, 'monthly')).due_at at time zone 'Asia/Kolkata'),
  '2027-02-01 2027-02-28 draft 2027-03-05 18:30:00', 'a draft for the month before, due on the 5th');
select is((select count(*)::int from public.client_reports r where r.kind = 'monthly' and r.brand_id in (pg_temp.x(90), pg_temp.x(91))), 0, 'not for an internal brand or one that left');
select is((select r ->> 'text' || ', ' || (r ->> 'change') from jsonb_array_elements((pg_temp.report(1, 'monthly')).data -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'key' = 'meta' and r ->> 'label' = 'Spend'),
  '₹56,000, 81% more than in January', 'the month''s sum, against the month before');
select is((select jsonb_agg(coalesce(r ->> 'text', '') || coalesce(', ' || (r ->> 'change'), '')) from jsonb_array_elements((pg_temp.report(1, 'monthly')).data -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'title' = 'Instagram, @fixture58'),
  '["1,280, 280 more than at the end of January", "2,800", "Not available"]'::jsonb, 'followers at the end of the month, reach of whole months only, and a number nobody gave');
select is(pg_temp.note((pg_temp.report(1, 'monthly')).data, 'social'), 'Not available yet.', 'an account without numbers says so');
select is((select jsonb_agg(r ->> 'text') from jsonb_array_elements((pg_temp.report(1, 'monthly')).data -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'key' = 'seo'),
  '["135 (numbers for 27 of 28 days)", "Not available", "Not available"]'::jsonb, 'a day without a number is named; a source that stopped on the 19th is not available');

create temp table m as select (pg_temp.report(1, 'monthly')).id as id;
grant select on m to authenticated;
-- Direct writes: the row is for the summary only.
select is(pg_temp.each('update public.client_reports set summary = ''Text'' where id = (select id from m)'), 'y y 0 0 0 0 0 y y 0 0 0 0 0', 'the summary, by hand: the Business Head, the Account Manager, the Team Lead of the brand (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.each('update public.client_reports set sent_at = now() where id = (select id from m)'), '42501 42501 0 0 0 0 0 42501 42501 0 0 0 0 0', 'nobody writes "sent" by hand (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.each('update public.client_reports set data = ''{}'' where id = (select id from m)'), '42501 42501 0 0 0 0 0 42501 42501 0 0 0 0 0', 'or a number (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.each('insert into public.client_report_deliveries (report_id, brand_id, contact_id, channel) select id, pg_temp.b(1), pg_temp.x(1), ''email'' from m'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'nobody queues a message by hand');
select is(pg_temp.each('select 1 from public.client_report_deliveries where brand_id = pg_temp.b(1)'), 'y y 0 0 y 0 y y y y 0 0 y 0', 'who got it is read by whoever can open the brand');
-- The functions.
select is(pg_temp.each('select public.save_client_report_summary((select id from m), ''Text'', '''')'), 'y y 42501 42501 42501 42501 42501 y y 42501 42501 42501 42501 42501', 'the summary through its function: also the Founder');
select is(pg_temp.each('select public.reopen_client_report((select id from m))'), '22023 22023 42501 42501 42501 42501 42501 22023 42501 42501 42501 42501 42501 42501', 'approve, send, correct: the Founder, the Business Head, the Account Manager; not the Team Lead');
select is(pg_temp.act(8, 'select public.save_client_report_summary((select id from m), ''Leads grew.'', '''')'), '{"saved": true}', 'the Account Manager writes');
select is(pg_temp.act(9, 'select public.save_client_report_summary((select id from m), ''Old page'', '''')'), '{"saved": false, "summary": "Leads grew."}', 'an old page does not write over it, and is told what is there');
select is((select count(*)::int from public.audit_log where table_name = 'client_reports' and record_id = (select id from m) and action = 'update'), 0, 'the text of a draft is not copied into the audit log with every save');
select is(pg_temp.act(8, 'select public.send_client_report((select id from m))'), '22023: Approve the report first', 'a draft is not sent');
select is(pg_temp.act(8, format('select public.approve_client_report((select id from m), %L, ''Another text'')', (pg_temp.report(1, 'monthly')).data_at)), '22023: The report was changed after this page was opened', 'approved is what was shown');
select is(pg_temp.act(8, format('select public.approve_client_report((select id from m), %L, ''Leads grew.'')', (pg_temp.report(1, 'monthly')).data_at)), '', 'approved');
update public.ad_metrics_daily set spend = 1 where ad_account_id = pg_temp.x(11);
select is(private.monthly_reports_tick('2027-03-03 06:11+05:30'), 0, 'the job the next morning');
select is(pg_temp.line((pg_temp.report(1, 'monthly')).data, 'meta', 'Spend'), '₹56,000', 'the approved numbers are fixed');
select throws_ok($$ update public.client_reports set summary = 'Changed' where id = (select id from m) $$, '22023', null, 'and so is the text, for every writer');
select is(pg_temp.act(8, 'select public.send_client_report((select id from m))'), '1', 'sent: by email only, to one address');
select is((select state || ' ' || channel from public.client_report_deliveries where report_id = (select id from m)), 'waiting email', 'one message waits');
update public.client_report_deliveries set state = 'sent', sent_at = now(), provider = 'gmail' where report_id = (select id from m);
select private.settle_client_report((select id from m));
select is(pg_temp.act(8, 'select public.reopen_client_report((select id from m))'), '', 'corrected after it was sent');
select is((select status || ' ' || revision || ' ' || (sent_at is not null) || ' ' || (approved_at is null) from public.client_reports where id = (select id from m)), 'draft 2 true true',
  'a draft again, as revision 2; that it was sent on time stays');

-- ---- round 2 ----------------------------------------------------------------------------------------------------
-- S-8: nobody knows whether revision 2 arrived; corrected again it is a new revision.
update public.client_reports set status = 'not_sent', approved_at = now() where id = (select id from m);
insert into public.client_report_deliveries (report_id, brand_id, contact_id, channel, revision, state, detail)
select id, pg_temp.b(1), pg_temp.x(1), 'email', 2, 'failed', 'no_answer' from m;
update public.client_report_deliveries set sent_at = null, state = 'failed' where report_id = (select id from m) and revision = 1;
select private.settle_client_report((select id from m));
select is((select status || ' ' || status_note || ' ' || (sent_at is null) from public.client_reports where id = (select id from m)), 'not_sent no_answer true', 'the report says that nobody knows');
select is(pg_temp.act(8, 'select public.reopen_client_report((select id from m))'), '', 'corrected');
select is((select revision from public.client_reports where id = (select id from m)), 3, 'S-8: the client may have the last one, so this one goes out as corrected');

-- S-4: Asha (01) has it by email; Office (02) shares her address and becomes the day-to-day contact.
update public.client_reports set status = 'sending' where id = (select id from m);
update public.brand_contacts set archived_at = null where id = pg_temp.x(3);
select is(private.queue_client_report((select id from m), now()), 2, 'S-4: two addresses wait');
update public.client_report_deliveries set state = 'sent', sent_at = now() where report_id = (select id from m) and revision = 3 and contact_id = pg_temp.x(1);
update public.client_report_deliveries set state = 'failed' where report_id = (select id from m) and revision = 3 and contact_id = pg_temp.x(3);
update public.brand_contacts set is_primary = id = pg_temp.x(2) where id in (pg_temp.x(1), pg_temp.x(2));
select is(private.queue_client_report((select id from m), now()), 1, 'sent again: only to the one who does not have it, not to the same address through another contact');
select is((select string_agg(right(contact_id::text, 2) || ' ' || state, ', ' order by contact_id) from public.client_report_deliveries where report_id = (select id from m) and revision = 3), '01 sent, 03 waiting', 'one message per address');
-- Its address is corrected meanwhile, to one that has the report.
update public.brand_contacts set email = 'ASHA@client.test' where id = pg_temp.x(3);
create temp table none as select * from private.claim_client_reports('{email}', 50, now() + interval '1 day');
select is((select count(*)::int from none where contact_name = 'Bala Fixture'), 0, 'an address that has it does not get it again');
select is((select detail from public.client_report_deliveries where report_id = (select id from m) and revision = 3 and contact_id = pg_temp.x(3)), 'same_address', 'and the row says why');
update public.brand_contacts set email = 'bala@client.test' where id = pg_temp.x(3);

-- S-1: queued for a contact who is then moved to another brand.
update public.client_reports set status = 'sending' where id = (select id from m);
update public.client_report_deliveries set state = 'waiting', next_at = now(), detail = null where report_id = (select id from m) and revision = 3 and contact_id = pg_temp.x(3);
update public.brand_contacts set brand_id = pg_temp.b(2) where id = pg_temp.x(3);
select is(private.report_address(pg_temp.x(3), pg_temp.b(2), 'daily', 'email'), 'bala@client.test', 'S-1: a contact of brand 2 now');
create temp table moved as select * from private.claim_client_reports('{email}', 50, now() + interval '1 day');
select is((select count(*)::int from moved where contact_name = 'Bala Fixture'), 0, 'does not get the report of brand 1');
select is((select state || ' ' || detail from public.client_report_deliveries where report_id = (select id from m) and revision = 3 and contact_id = pg_temp.x(3)), 'skipped no_longer_receives', 'and the row says so');
update public.brand_contacts set brand_id = pg_temp.b(1) where id = pg_temp.x(3);

-- S-2: nobody writes on a daily report, and it never carries a text.
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, status) values
  (pg_temp.x(64), pg_temp.b(1), 'daily', 'ads', '2027-03-02', '2027-03-02', now(), 'waiting'),
  (pg_temp.x(65), pg_temp.b(1), 'monthly', 'all', '2026-11-01', '2026-11-30', now(), 'approved');
select is(pg_temp.act(9, format('update public.client_reports set summary = ''Free text'' where id = %L', pg_temp.x(64))), '42501: client_reports: a summary is written only on a draft, and never on a daily report', 'S-2: a Team Lead writes nothing on a daily report that waits');
select is(pg_temp.act(8, format('update public.client_reports set summary = ''Free text'' where id = %L', pg_temp.x(65))), '42501: client_reports: a summary is written only on a draft, and never on a daily report', 'nor anyone on one that was approved');
update public.client_reports set summary = 'Free text', status = 'sending', data = '{}' where id = pg_temp.x(64);
update public.client_reports set due_at = now() - interval '1 minute' where id = pg_temp.x(64);
insert into public.client_report_deliveries (report_id, brand_id, contact_id, channel, state, next_at) values (pg_temp.x(64), pg_temp.b(1), pg_temp.x(1), 'email', 'waiting', now());
create temp table daily as select * from private.claim_client_reports('{email}', 50, now());
select is((select count(*) || ' ' || count(summary) from daily where kind = 'daily'), '1 0', 'and a daily one is handed out without a text, whatever is in the row');
update public.client_reports set status = 'draft' where id in (pg_temp.x(64), pg_temp.x(65));
update public.client_reports set status = 'draft' where id = (select id from m);

-- S-3 and S-7: a STOP belongs to the number. 71 on brand 1 agreed, 72 on brand 2 never ticked, 73 typed in later.
insert into public.brand_contacts (id, brand_id, name, phone, receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at) values
  (pg_temp.x(71), pg_temp.b(1), 'Ela Fixture', '+91 90000 00071', true, true, now() - interval '60 days'),
  (pg_temp.x(72), pg_temp.b(2), 'Ela Fixture', '90000 00071', true, false, null);
create function pg_temp.word(w text, number text, back interval) returns int language plpgsql as $$
declare n int;
begin
  execute format('select public.whatsapp_%s(%L)', w, jsonb_build_array(jsonb_build_object('number', number, 'at', floor(extract(epoch from now() - back))::text))) into n;
  return n;
end $$;
create function pg_temp.said(p int, c int) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute format('select case when whatsapp_stopped_at is null then ''no'' else ''stop'' end from public.brand_contacts_public where id = %L', pg_temp.x(c)) into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
select is(pg_temp.word('stop', '919000000071', '10 days'), 1, 'S-3: a STOP, once for the number');
select is(pg_temp.said(8, 71) || ' ' || pg_temp.said(8, 72), 'stop stop', 'every contact with the number says so, also the one on another brand that was never ticked');
select is(coalesce(pg_temp.said(3, 71), 'nothing') || ' ' || pg_temp.said(10, 71), 'nothing stop', 'to whoever reads the contact, and to nobody else');
select is(pg_temp.act(8, format('update public.brand_contacts set whatsapp_opt_in = true, whatsapp_opt_in_at = now() - interval ''30 days'' where id = %L', pg_temp.x(72))),
  '22023: This number said STOP on WhatsApp after that consent', 'a consent from before the STOP is refused on the other brand');
select is(pg_temp.act(8, format('insert into public.brand_contacts (id, brand_id, name, phone, whatsapp_opt_in, whatsapp_opt_in_at) values (%L, %L, ''Again'', ''090000-00071'', true, now() - interval ''30 days'')', pg_temp.x(73), pg_temp.b(1))),
  '22023: This number said STOP on WhatsApp after that consent', 'and on a contact that is typed in again');
insert into public.brand_contacts (id, brand_id, name, phone, receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at) values
  (pg_temp.x(73), pg_temp.b(1), 'Again', '090000-00071', true, true, now() - interval '30 days');
select is(private.report_address(pg_temp.x(73), pg_temp.b(1), 'daily', 'whatsapp'), null, 'even an import that brings one gets nothing sent');
select is(pg_temp.act(8, format('update public.brand_contacts set whatsapp_opt_in = true, whatsapp_opt_in_at = now() where id = %L', pg_temp.x(72))), 'done 1', 'a consent dated after it counts, for that contact');
select is(private.report_address(pg_temp.x(72), pg_temp.b(2), 'daily', 'whatsapp') || ' ' || pg_temp.said(8, 72) || ' ' || pg_temp.said(8, 71), '919000000071 no stop', 'the others stay closed');
-- The number is typed over: the STOP is not lost with it.
update public.brand_contacts set phone = '90000 00099' where id in (pg_temp.x(71), pg_temp.x(72), pg_temp.x(73));
select ok(private.whatsapp_stopped_at('9000000071') is not null, 'the STOP outlives the contacts that had the number');
update public.brand_contacts set phone = '90000 00071', whatsapp_opt_in = id = pg_temp.x(72) where id in (pg_temp.x(71), pg_temp.x(72), pg_temp.x(73));
update public.brand_contacts set whatsapp_opt_in = false, whatsapp_opt_in_at = null where id = pg_temp.x(73);
select is(pg_temp.word('start', '919000000071', '11 days'), 1, 'a START from before the STOP, that comes late');
select ok(private.whatsapp_stopped_at('9000000071') is not null, 'changes nothing');
select is(pg_temp.word('start', '919000000071', '5 days'), 1, 'START');
select ok((select whatsapp_opt_in and whatsapp_opt_in_at < now() - interval '4 days' from public.brand_contacts where id = pg_temp.x(71)), 'switches on what the STOP had switched off, with this as the consent');
select ok((select not whatsapp_opt_in from public.brand_contacts where id = pg_temp.x(73)), 'not a contact that a person switched off');
select is(pg_temp.said(8, 71) || ' ' || private.report_address(pg_temp.x(71), pg_temp.b(1), 'daily', 'whatsapp'), 'no 919000000071', 'and the number is open again');
select is(pg_temp.word('stop', '919111111111', '1 day') || ' ' || (select count(*) from public.whatsapp_stops where number_key = private.address_key('919111111111')), '0 0', 'a stranger''s STOP is not kept');
select is(pg_temp.each('select 1 from public.whatsapp_stops'), '0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'nobody reads the list of numbers');
select is(pg_temp.act(8, format('update public.brand_contacts set phone = ''90000 00072'' where id = %L', pg_temp.x(71))), '22023: The agreement to WhatsApp messages was for the old number', 'S-7: a new number was never asked');
select is(pg_temp.act(8, format('update public.brand_contacts set phone = ''+91-90000-00071'' where id = %L', pg_temp.x(71))), 'done 1', 'the same number written another way is the same');
select is(pg_temp.act(8, format('update public.brand_contacts set phone = ''90000 00072'', whatsapp_opt_in_at = now() where id = %L', pg_temp.x(71))), 'done 1', 'with a new date of consent it is taken');

-- Q-2: an account's day ends in its own time zone. Tue 9 Mar 2027 in Los Angeles ends Wed 10 Mar 13:30 in India.
select is(private.ad_day_ends('2027-03-09', 'America/Los_Angeles') at time zone 'Asia/Kolkata', '2027-03-10 13:30'::timestamp, 'Q-2: the end of a day in Los Angeles');
select is(private.ad_day_ends('2027-03-09', null) at time zone 'Asia/Kolkata', '2027-03-11 00:00'::timestamp, 'a time zone we do not know: 24 hours after the day was over in India');
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.x(95), 'fixture-west', 'Fixture West', 'client', 'active', pg_temp.p(8));
insert into public.ad_accounts (id, brand_id, platform, external_id, currency, connection_status, objective, last_synced_at, history_read_at, time_zone) values
  (pg_temp.x(18), pg_temp.x(95), 'meta', '5800000018', 'INR', 'connected', 'leads', '2027-03-10 07:10+05:30', '2027-02-01', 'America/Los_Angeles');
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, clicks, results, leads) values (pg_temp.x(18), '2027-03-09', 500000, 100, 10, 5, 5);
select is(private.daily_report(pg_temp.x(95), '2027-03-09') ->> 'note', 'meta_late', 'read at 07:10 in India, its day is not over: the report waits');
update public.ad_accounts set last_synced_at = '2027-03-10 13:31+05:30' where id = pg_temp.x(18);
select is(pg_temp.line(private.daily_report(pg_temp.x(95), '2027-03-09') -> 'data', 'meta', 'Spend'), '₹5,000', 'read after 13:30 it is ready');
create function pg_temp.lost(c text) returns text language plpgsql as $$
begin
  update public.ad_accounts set last_synced_at = '2027-03-01', connection_status = c::public.connection_status where id = pg_temp.x(18);
  return private.daily_report(pg_temp.x(95), '2027-03-09') ->> 'note';
end $$;
select is(pg_temp.lost('token_expired') || ' ' || pg_temp.lost('access_removed'), 'meta_late meta_lost', 'Q-6: an account we lost is named as lost');
insert into public.ad_accounts (id, brand_id, platform, external_id, currency, connection_status, last_synced_at, history_read_at, time_zone) values
  (pg_temp.x(19), pg_temp.x(95), 'meta', '5800000019', 'INR', 'connected', '2027-03-10 13:31+05:30', '2027-02-01', 'Asia/Kolkata');
update public.ad_accounts set archived_at = now() where id = pg_temp.x(18);
select is(pg_temp.note(private.daily_report(pg_temp.x(95), '2027-03-09') -> 'data', 'meta'), 'No ads ran on this day.', 'archived, it holds up nothing and counts nowhere');
update public.ad_accounts set history_read_at = null where id = pg_temp.x(19);
select is(private.daily_report(pg_temp.x(95), '2027-03-09') ->> 'note', 'ads_late', 'an account whose first nightly read is not finished has no "no ads" yet');

-- Q-1, Q-3 and Q-4: the monthly report of February 2026 for brand 6. Version 1 was in force until the 20th.
insert into public.sows (id, brand_id, version, status, start_on, signed_on) values
  (pg_temp.x(80), pg_temp.b(6), 91, 'superseded', '2026-01-01', '2026-01-01'), (pg_temp.x(81), pg_temp.b(6), 92, 'signed', '2026-03-10', '2026-03-05');
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit, goal_metric)
select x.id, x.sow, (select id from public.services order by code limit 1), x.d, x.q, 'reels', x.g
from (values (pg_temp.x(82), pg_temp.x(80), 'Reels', 12, 'ROAS 2.5x'), (pg_temp.x(83), pg_temp.x(80), 'Taken back', 5, null),
             (pg_temp.x(84), pg_temp.x(80), 'Not counted', 5, null), (pg_temp.x(85), pg_temp.x(81), 'New reels', 9, 'ROAS 9x')) as x(id, sow, d, q, g);
delete from public.monthly_deliverables where brand_id = pg_temp.b(6) and month = '2026-02-01';
insert into public.monthly_deliverables (brand_id, sow_item_id, month, planned_qty) values
  (pg_temp.b(6), pg_temp.x(82), '2026-02-01', 12), (pg_temp.b(6), pg_temp.x(83), '2026-02-01', 0), (pg_temp.b(6), pg_temp.x(84), '2026-02-01', 5);
update public.monthly_deliverables set delivered_qty = 8, correction_qty = 4, correction_note = 'Internal words' where sow_item_id = pg_temp.x(82);
update public.monthly_deliverables set delivered_qty = 0 where sow_item_id = pg_temp.x(83);
update public.monthly_deliverables set delivered_qty = null where sow_item_id = pg_temp.x(84);
insert into public.ad_accounts (id, brand_id, platform, external_id, currency, last_synced_at, history_read_at, time_zone) values
  (pg_temp.x(24), pg_temp.b(6), 'google', '5800000024', 'INR', '2026-04-01', '2026-02-01', 'Asia/Kolkata'), (pg_temp.x(25), pg_temp.b(6), 'google', '5800000025', 'INR', '2026-04-01', '2026-02-01', 'Asia/Kolkata');
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, clicks) values (pg_temp.x(24), '2026-02-01', 100, 1, 1), (pg_temp.x(25), '2026-02-05', 100, 1, 1);
create temp table feb as select private.monthly_report(pg_temp.b(6), '2026-02-01') as d;
select is(pg_temp.line((select d from feb), 'deliverables', 'Reels'), '12 of 12 reels', 'Q-1: the count with the Team Lead''s correction, as on the brand page');
select is((select string_agg(r ->> 'label' || ': ' || (r ->> 'text'), ', ' order by r ->> 'label') from feb, jsonb_array_elements(d -> 'sections') s, jsonb_array_elements(s -> 'rows') r
           where s ->> 'key' = 'deliverables' and r ->> 'label' in ('Taken back', 'Not counted')), 'Not counted: Not available', 'a line whose plan was taken back is left out, and what was not counted is not 0');
select ok((select d::text from feb) !~ 'Internal words', 'and the reason for the correction stays inside');
select is((select string_agg(r ->> 'text', ', ') from feb, jsonb_array_elements(d -> 'sections') s, jsonb_array_elements(s -> 'rows') r where s ->> 'key' = 'goals'), 'ROAS 2.5x', 'Q-3: the goals of the version that was in force that month');
select is(pg_temp.note((select d from feb), 'google'), 'One of the ad accounts has numbers only from 5 February.', 'Q-4: the sum has numbers from the 1st; only one account starts later');

-- ---- the job and the service functions ------------------------------------------------------------------------------
delete from vault.secrets where name in ('kiganto_functions_url', 'kiganto_cron_secret');
update public.client_report_deliveries set state = 'skipped' where state in ('waiting', 'sending');
update public.client_reports set status = 'draft' where status = 'waiting';
update public.brands set status = 'paused' where status in ('onboarding', 'active', 'notice');  -- nothing new opens, whatever the hour
select is(private.run_client_reports(), null, 'nothing waits: the edge function is not called');
update public.client_report_deliveries set state = 'waiting', next_at = now() where report_id = (select id from m);
select is(private.run_client_reports(), null, 'a message waits, but the Vault secrets are not set: nothing leaves');
select vault.create_secret('https://fixture.functions.test/functions/v1/', 'kiganto_functions_url');
select vault.create_secret('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx', 'kiganto_cron_secret');
create temp table req as select private.run_client_reports() as id;
select is((select q.url from net.http_request_queue q where q.id = (select id from req)), 'https://fixture.functions.test/functions/v1/daily-client-report', 'with them: one signed call of daily-client-report');
select ok((select q.headers ->> 'x-cron-signature' = private.cron_signature('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx',
             split_part(substr(q.headers ->> 'x-cron-signature', 3), ',', 1)::bigint, 'daily-client-report')
             and position('fixture-cron-secret' in q.headers::text) = 0 from net.http_request_queue q where q.id = (select id from req)),
  'signed for this function, without the secret');
select is(array(select f || ' ' || r from unnest(array['public.client_report_claim(text[], int, int)', 'public.client_report_result(jsonb)',
                  'public.whatsapp_delivery_updates(jsonb)', 'public.whatsapp_stop(jsonb)', 'public.whatsapp_start(jsonb)']) f cross join unnest(array['anon', 'authenticated', 'service_role']) r
                where has_function_privilege(r, f, 'EXECUTE') and r <> 'service_role'), '{}'::text[], 'sending and the webhook''s functions: the service role only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname ~ '(client_report|monthly_report|daily_report|report_address|report_recipients|report_ad_accounts|whatsapp_stopped_at|whatsapp_word|ads_period|ads_sections)'
           and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE'))), 0,
  'the building blocks: the owner only');

-- ---------------------------------------------------------------- the time it goes out (Q-10: 10:30, about yesterday)
create function pg_temp.opened(p_day date) returns text language sql stable as $$
  select string_agg(distinct (r.due_at at time zone 'Asia/Kolkata')::text, ' ') from public.client_reports r where r.kind = 'daily' and r.period_start = p_day $$;
update public.settings set value = '"10:30"' where key = 'client_daily_report_time';
update public.brands set status = 'active' where id = pg_temp.b(1);
update public.brand_contacts set receives_daily_report = true, archived_at = null where id = pg_temp.x(1);
select lives_ok($$ select private.client_reports_tick('2027-03-15 10:28+05:30') $$, 'the job two minutes before the time');
select is(pg_temp.opened('2027-03-14'), null, 'opens nothing yet');
select lives_ok($$ select private.client_reports_tick('2027-03-15 10:33+05:30') $$, 'the job at its next run');
select is(pg_temp.opened('2027-03-14'), '2027-03-15 10:30:00', 'opens the reports about yesterday, due at 10:30');
update public.settings set value = '"?"' where key = 'client_daily_report_time';
select lives_ok($$ select private.client_reports_tick('2027-03-16 10:33+05:30') $$, 'with a setting nobody can read');
select is(pg_temp.opened('2027-03-15'), '2027-03-16 10:30:00', 'the same time holds');

select * from finish();
rollback;
