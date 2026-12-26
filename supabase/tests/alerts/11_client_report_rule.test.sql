-- P3-T09: client_report_not_sent (20261226202000): raise, dedupe, clear, escalate, and no client in the text (docs/02 F15,
-- docs/03 §5). The daily report is due Wed 10 Mar 2027 07:30 IST, the monthly one Fri 5 Mar 18:30 IST.
begin;
select plan(23);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('58100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.run(t timestamptz) returns void language sql as $$ select null::void from alerts.run('15m', t, 'client_report_not_sent') $$;
create function pg_temp.live(n int) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = 'client_report_not_sent:' || pg_temp.x(n) and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.episodes(n int) returns int language sql stable as $$
  select count(*)::int from public.alerts where dedupe_key = 'client_report_not_sent:' || pg_temp.x(n);
$$;
create function pg_temp.told(n int) returns text language sql stable as $$
  select coalesce(string_agg(x.kind || ' ' || right(x.recipient_id::text, 2), ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = 'client_report_not_sent:' || pg_temp.x(n);
$$;

-- x1: a daily report that waits for Meta. x2: a monthly draft. x3 internal, x4 of a brand that left, x5 a daily one
-- nobody is marked for any more, x6 sent in time.
insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  (pg_temp.x(91), 'fixture-secret-client', 'Fixture Secret Client', 'client', 'active', pg_temp.p(8)),
  (pg_temp.x(92), 'fixture-own', 'Fixture Own', 'internal', 'active', pg_temp.p(8)),
  (pg_temp.x(93), 'fixture-gone', 'Fixture Gone', 'client', 'churned', pg_temp.p(8)),
  (pg_temp.x(94), 'fixture-off', 'Fixture Off', 'client', 'active', pg_temp.p(8));
insert into public.brand_contacts (brand_id, name, email, is_primary, receives_daily_report) values
  (pg_temp.x(91), 'Asha Fixture', 'asha@client.test', true, true), (pg_temp.x(92), 'Own Fixture', 'own@client.test', true, true),
  (pg_temp.x(93), 'Gone Fixture', 'gone@client.test', true, true), (pg_temp.x(94), 'Off Fixture', 'off@client.test', true, false);
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, sent_at, status, status_note) values
  (pg_temp.x(1), pg_temp.x(91), 'daily', 'ads', '2027-03-09', '2027-03-09', '2027-03-10 07:30+05:30', null, 'waiting', 'meta_late'),
  (pg_temp.x(2), pg_temp.x(91), 'monthly', 'all', '2027-02-01', '2027-02-28', '2027-03-05 18:30+05:30', null, 'draft', null),
  (pg_temp.x(3), pg_temp.x(92), 'monthly', 'all', '2027-02-01', '2027-02-28', '2027-03-05 18:30+05:30', null, 'draft', null),
  (pg_temp.x(4), pg_temp.x(93), 'monthly', 'all', '2027-02-01', '2027-02-28', '2027-03-05 18:30+05:30', null, 'draft', null),
  (pg_temp.x(5), pg_temp.x(94), 'daily', 'ads', '2027-03-09', '2027-03-09', '2027-03-10 07:30+05:30', null, 'not_sent', 'no_contact'),
  (pg_temp.x(6), pg_temp.x(94), 'monthly', 'all', '2027-02-01', '2027-02-28', '2027-03-05 18:30+05:30', '2027-03-05 12:00+05:30', 'sent', null);

-- ---- the monthly report ---------------------------------------------------------------------------------------
select pg_temp.run('2027-03-05 18:30+05:30');
select is(pg_temp.episodes(2), 0, 'not before its due time is past');
select pg_temp.run('2027-03-05 18:45+05:30');
select is((pg_temp.live(2)).owner_id, pg_temp.p(8), 'past it: the Account Manager');
select is((pg_temp.live(2)).title || ' | ' || (pg_temp.live(2)).detail, 'Monthly report not sent: February 2027 | Due 05 Mar 18:30. It is still a draft.', 'what it says');
select is((pg_temp.live(2)).link_path, '/reports/' || pg_temp.x(2), 'it opens the report');
select is(pg_temp.episodes(3) + pg_temp.episodes(4) + pg_temp.episodes(6), 0, 'not for an internal brand, a brand that left, or a report that was sent');

-- ---- the daily report -------------------------------------------------------------------------------------------
select pg_temp.run('2027-03-10 07:44+05:30');
select is(pg_temp.episodes(1), 0, 'daily: not in the first 15 minutes');
select pg_temp.run('2027-03-10 07:45+05:30');
select is((pg_temp.live(1)).severity::text || ' ' || right((pg_temp.live(1)).owner_id::text, 2), 'high 08', 'after 15 minutes the Account Manager is told');
select is((pg_temp.live(1)).detail, 'Due 10 Mar 07:30. It waits for the numbers from Meta.', 'that it waits, and for what');
select is(pg_temp.told(1), 'alert_raised 08', 'one notification');
select is(pg_temp.episodes(5), 0, 'switched off meanwhile: no alert');
select pg_temp.run('2027-03-10 08:00+05:30');
select is(pg_temp.episodes(1), 1, 'still so on the next run: the same alert');
select ok(position('Secret' in (pg_temp.live(1))::text) = 0 and position('Asha' in (pg_temp.live(1))::text) = 0, 'neither the client nor a contact is in it');
select pg_temp.run('2027-03-10 09:46+05:30');
select is(pg_temp.told(1), 'alert_escalated 03, alert_raised 08', 'after 2 hours the Digital Marketing Head as well');
update public.client_reports set sent_at = '2027-03-10 10:00+05:30', status = 'sent' where id = pg_temp.x(1);
select pg_temp.run('2027-03-10 10:15+05:30');
select is((pg_temp.live(1)).id, null, 'sent: it clears by itself');

update public.client_reports set sent_at = null, status = 'not_sent', status_note = 'sending_off' where id = pg_temp.x(1);
select pg_temp.run('2027-03-10 10:30+05:30');
select is((pg_temp.live(1)).detail, 'Due 10 Mar 07:30. Sending is switched off.', 'WhatsApp took it back and nobody has it: a new alert');
update public.client_reports set status_note = 'meta_late' where id = pg_temp.x(1);
select is((select h.detail from alerts.rule_client_report_not_sent('2027-03-10 21:30+05:30') h where h.record_id = pg_temp.x(1)),
  'Due 10 Mar 07:30. It was not sent, because the numbers from Meta did not come in time.', 'given up in the evening: it does not wait any more');
update public.client_reports set status_note = 'no_answer' where id = pg_temp.x(1);
select is((select h.detail from alerts.rule_client_report_not_sent('2027-03-10 10:31+05:30') h where h.record_id = pg_temp.x(1)),
  'Due 10 Mar 07:30. It is not known whether it arrived: the service did not answer. Open the report and decide.', 'no answer is not "could not be delivered"');
update public.client_reports set status_note = 'meta_lost', status = 'waiting' where id = pg_temp.x(1);
select is((select h.detail from alerts.rule_client_report_not_sent('2027-03-10 10:31+05:30') h where h.record_id = pg_temp.x(1)),
  'Due 10 Mar 07:30. We lost access to an ad account on Meta. Ask for access again, or archive the account.', 'a lost account says what to do');
select pg_temp.run('2027-03-11 07:30+05:30');
select is((pg_temp.live(1)).id, null, 'the next day its time is over; that day''s report has its own');

-- ---- the owner has left ------------------------------------------------------------------------------------------
update public.people set employment_status = 'exited' where id = pg_temp.p(8);
select ok((select h.owner_id is not null and h.owner_id <> pg_temp.p(8) from alerts.rule_client_report_not_sent('2027-03-10 08:00+05:30') h where h.record_id = pg_temp.x(2)),
  'an Account Manager who left is not the owner: someone who can open the brand is');
select is((select count(*)::int from alerts.registry_reports()), 1, 'one rule');
select is((select r.ladder::text from alerts.registry_reports() r), '[{"to": ["digital_marketing_head"], "level": 1, "after_hours": 2}]', 'its ladder');
select ok(not has_function_privilege('authenticated', 'alerts.rule_client_report_not_sent(timestamptz)', 'EXECUTE')
          and not has_function_privilege('service_role', 'alerts.rule_client_report_not_sent(timestamptz)', 'EXECUTE'), 'run by the engine only');
select * from finish();
rollback;
