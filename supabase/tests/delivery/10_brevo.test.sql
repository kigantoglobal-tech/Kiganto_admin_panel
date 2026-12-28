-- P5-BREVO: email through Brevo (20261229021000): the daily limit of its plan (who waits, who goes first, and that it is
-- said), emails that came back, and who is told. delivery.* driven with fixed IST times as the owner. Fictional fixtures,
-- rolled back; nothing is sent.
begin;
select plan(61);
create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$ select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$ select ('ba000000-0000-4000-8000-0000000000' || s)::uuid $$;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status, auth_user_id)
select pg_temp.p(s), 'brv' || s || '.fixture@kigantoglobal.test', 'Brevo Fixture ' || s, 'Brevo ' || s, 'employee',
       (select id from public.business_units where code = 'agency'), (select id from public.departments where code = 'social_media'), 'active', pg_temp.p(s)
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09']) s;
-- mk: n notifications whose email is due at once (decision_needed), or critical ones.
create function pg_temp.mk(who text, at text, n int default 1, pr text default 'high') returns void language sql as $$
  insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, created_at)
  select pg_temp.p(who), 'decision_needed', 'fixture', 'BRV ' || g, '/inbox', pr::public.notif_priority, pg_temp.ist(at) - make_interval(secs => g / 1000.0)
  from generate_series(1, n) g $$;
create temp table got (at text, notification_id uuid, attempt int, who text, priority text);
-- One claim of emails with that limit: "<person>:<count>" of what was handed out. It stays "sending" until told.
create function pg_temp.claim(at text, lim int) returns text language plpgsql as $$
begin
  insert into got select at, c.notification_id, c.attempt, right(c.recipient_id::text, 2), c.priority::text
  from delivery.claim(pg_temp.ist(at), 500, '{email}', lim) c where c.channel = 'email';
  return (select coalesce(string_agg(w || ':' || n, ' ' order by w), '-') from (select who as w, count(*) as n from got g where g.at = claim.at group by who) x);
end $$;
create function pg_temp.tell(p_at text, at text, ok boolean, retry boolean default false, detail text default null) returns int language sql as $$
  select delivery.report((select coalesce(jsonb_agg(jsonb_build_object('notification_id', g.notification_id, 'channel', 'email', 'attempt', g.attempt,
           'ok', ok, 'retry', retry, 'detail', detail, 'provider', 'brevo')), '[]') from got g where g.at = p_at), pg_temp.ist(tell.at), 'dispatch', true) $$;
create function pg_temp.mails(who text) returns text language sql as $$
  select coalesce(string_agg(d || ':' || n, ' ' order by d), '-') from (
    select coalesce(email_state::text, 'open') || '/' || coalesce(email_detail, '') || '/' || email_attempts as d, count(*) as n
    from public.notifications where recipient_id = pg_temp.p(who) and kind <> 'digest' group by 1) x $$;
create function pg_temp.limits(job text) returns text language sql as $$
  select coalesce(string_agg(s.provider || ' ' || s.status || ' ' || s.rows_in || ' ' || to_char(s.started_at at time zone 'Asia/Kolkata', 'HH24:MI')
                             || '-' || to_char(s.finished_at at time zone 'Asia/Kolkata', 'HH24:MI'), ', ' order by s.started_at), '-')
  from public.sync_runs s where s.job = limits.job and s.error like 'daily\_limit:%' $$;
create function pg_temp.alert(k text) returns text language sql as $$
  select coalesce((select concat_ws(' | ', right(a.owner_id::text, 2), a.title, a.detail, a.link_path) from public.alerts a
                   where a.dedupe_key = 'integration_stale:' || k and a.state in ('open', 'acknowledged', 'snoozed')), '-') $$;
create function pg_temp.rule(at text) returns void language sql as $$ select alerts.run('all', pg_temp.ist(at), 'integration_stale') $$;
-- Nothing of the seed is due or was sent.
update public.notifications set push_state = 'skipped', email_state = 'skipped', whatsapp_state = 'skipped', push_sent_at = null, email_sent_at = null;

-- ---- the numbers ------------------------------------------------------------------------------------------------
select is(array[delivery.email_share(300, 'critical'), delivery.email_share(300, 'report'), delivery.email_share(300, 'high'), delivery.email_share(300, 'digest'),
                delivery.email_share(1, 'low')], '{300,270,240,240,1}', 'of 300 a day: critical all, client reports 270, the rest 240; never nothing');
select is(delivery.email_providers(), '{brevo,gmail,resend}', 'the services whose "sent" counts');

-- ======== the limit: Tuesday 5 January 2027, a plan of 10 emails in 24 hours ========
select pg_temp.mk('01', '2027-01-05 11:00', 12);
select is(pg_temp.claim('2027-01-05 11:00', 10), '01:8', 'ordinary emails stop at 8 of 10');
select is(pg_temp.mails('01'), 'open/daily_limit/0:4 sending//1:8', 'four wait; that cost them no try');
select is((select string_agg(distinct (email_next_at at time zone 'Asia/Kolkata')::text, ' ') from public.notifications where email_detail = 'daily_limit'),
  '2027-01-05 11:15:00', 'and are looked at again in 15 minutes');
select is(pg_temp.limits('dispatch'), 'brevo failed 4 11:00-11:00', 'it is said on the Sync runs page');
select is(pg_temp.tell('2027-01-05 11:00', '2027-01-05 11:00', true), 8, 'the eight went out');
select is(pg_temp.mails('01'), 'open/daily_limit/0:4 sent/brevo/1:8', 'sent by Brevo');
select pg_temp.mk('02', '2027-01-05 11:05', 3, 'critical');
select is(pg_temp.claim('2027-01-05 11:05', 10), '02:2', 'critical ones use the rest, up to the whole 10');
select pg_temp.tell('2027-01-05 11:05', '2027-01-05 11:05', true);
select is(pg_temp.mails('02'), 'open/daily_limit/0:1 sent/brevo/1:2', 'then they wait too: Brevo would drop them');
select is(pg_temp.claim('2027-01-05 11:21', 10) || ' ' || pg_temp.limits('dispatch'), '- brevo failed 5 11:00-11:21', 'nothing at the next look; still one row, with the time and how many waited');
select is(delivery.email_used(pg_temp.ist('2027-01-05 11:21')), 10, 'ten went out in the last 24 hours');
select is(pg_temp.claim('2027-01-06 10:55', null), '01:4 02:1', 'no limit known (another service, or "none"): nothing is held');
select pg_temp.tell('2027-01-06 10:55', '2027-01-06 10:55', true);

-- Room comes back as emails become older than 24 hours; the oldest go first.
select pg_temp.mk('03', '2027-01-07 12:00', 9);
select is(pg_temp.claim('2027-01-07 12:00', 10), '03:8', 'two days later: eight again');
select pg_temp.tell('2027-01-07 12:00', '2027-01-07 12:00', true);
select pg_temp.mk('04', '2027-01-07 12:10');
select is(pg_temp.claim('2027-01-08 12:01', 10), '03:1 04:1', 'a day after that there is room for the one that waited, and for the next');
select pg_temp.tell('2027-01-08 12:01', '2027-01-08 12:01', true);
-- Too old: not sent any more, but in the next digest.
select pg_temp.mk('05', '2027-01-11 10:00', 9);
select is(pg_temp.claim('2027-01-11 10:00', 10), '05:8', 'a full day');
select pg_temp.tell('2027-01-11 10:00', '2027-01-11 10:00', true);
select pg_temp.claim('2027-01-11 10:15', 10);
select is(pg_temp.claim('2027-01-13 10:20', 10) || ' ' || pg_temp.mails('05'), '- sent/brevo/1:8 skipped/rate_limited/0:1', 'after 48 hours it is given up');
select is((select count(*)::int from delivery.held_back(pg_temp.p('05'), pg_temp.ist('2027-01-14 09:00'))), 1, 'and listed in the next digest');

-- The digest itself waits too, and goes out when there is room.
insert into public.notifications (recipient_id, kind, reason, title, link_path, created_at, push_state, email_state, email_detail, whatsapp_state)
values (pg_temp.p('07'), 'decision_needed', 'fixture', 'BRV held', '/inbox', pg_temp.ist('2027-01-13 10:00'), 'skipped', 'skipped', 'rate_limited', 'skipped');
select is((select count(*)::int from delivery.digest_claim(pg_temp.ist('2027-01-14 09:00'), 200, true, 1)), 1, 'one digest within a limit of one');
select is((select count(*)::int from delivery.digest_claim(pg_temp.ist('2027-01-14 09:15'), 200, true, 1)), 0, 'the next one is over it');
select is(pg_temp.limits('digest'), 'brevo failed 2 09:00-09:15', 'and that is said');
select ok((select count(*) > 0 from delivery.digest_claim(pg_temp.ist('2027-01-14 09:30'), 200, true, 300)), 'with room it goes out in the same morning');

-- ======== Brevo says itself that nothing is left ========
select pg_temp.mk('06', '2027-01-19 11:00');
select is(pg_temp.claim('2027-01-19 11:00', 300), '06:1', 'one email');
select is(pg_temp.tell('2027-01-19 11:00', '2027-01-19 11:00', false, true, 'daily_limit'), 1, 'no credits left');
select is(pg_temp.mails('06') || ' ' || (select (email_next_at at time zone 'Asia/Kolkata')::text from public.notifications where recipient_id = pg_temp.p('06')),
  'waiting/daily_limit/0:1 2027-01-19 12:00:00', 'it waits an hour, and the try does not count');
select matches((select error from public.sync_runs where job = 'dispatch' and error like 'daily\_limit:%' order by started_at desc limit 1), 'says that no email is left', 'and it is said');
select is(pg_temp.tell('2027-01-19 11:00', '2027-01-19 11:01', true), 0, 'a late second answer changes nothing');
select is(pg_temp.claim('2027-01-19 12:00', 300) || ' ' || pg_temp.tell('2027-01-19 12:00', '2027-01-19 12:00', true) || ' ' || pg_temp.mails('06'), '06:1 1 sent/brevo/1:1', 'an hour later it goes out');

-- ======== refused: final, and the Portal Admin is told ========
select pg_temp.mk('06', '2027-01-20 11:00');
select pg_temp.claim('2027-01-20 11:00', 300);
select pg_temp.tell('2027-01-20 11:00', '2027-01-20 11:00', false, false, 'ip_refused');
select is((select provider || ' ' || error from public.sync_runs where started_at = pg_temp.ist('2027-01-20 11:00')),
  (select 'brevo email notification ' || id || ': ip_refused' from public.notifications where recipient_id = pg_temp.p('06') and email_state = 'failed'), 'a sync_runs row under brevo, without an address');
select pg_temp.rule('2027-01-20 11:15');
select is(pg_temp.alert('email'), '14 | Email is not going out | Brevo blocks the address our server calls from. Switch off the blocking of unknown IP addresses there. No email went out since 20 Jan 11:00. | /admin/sync-runs',
  'the Portal Admin is told what to do');
select pg_temp.rule('2027-01-20 11:30');
select is((select count(*)::int from public.alerts where dedupe_key = 'integration_stale:email'), 1, 'once');
select pg_temp.mk('07', '2027-01-20 12:00');
select pg_temp.claim('2027-01-20 12:00', 300);
select pg_temp.tell('2027-01-20 12:00', '2027-01-20 12:00', true);
select pg_temp.rule('2027-01-20 12:15');
select is(pg_temp.alert('email'), '-', 'an email went out again: the alert is over');
select is(array(select c from unnest('{key_refused,ip_refused,sender_refused,account_refused,http_401,token_invalid_grant,http_400,http_503,timeout,bounced,daily_limit}'::text[]) c where delivery.email_refused(c)),
  '{key_refused,ip_refused,sender_refused,account_refused,http_401,token_invalid_grant}', 'the codes that mean us, and not one email');

-- The limit, too, while emails wait.
select pg_temp.mk('07', '2027-01-21 11:00', 9);
select pg_temp.claim('2027-01-21 11:00', 10);
select pg_temp.rule('2027-01-21 11:15');
select matches(pg_temp.alert('email_limit'), '^14 \| The daily email limit is used up \| At least [0-9]+ emails? waits?\. Critical ones go first', 'the limit is used up');
select pg_temp.rule('2027-01-21 13:00');
select is(pg_temp.alert('email_limit'), '-', 'nothing waited at the last looks: over');

-- ======== ten of ten came back: no room for ten more ========
select pg_temp.mk('09', '2027-01-28 11:00', 20);
select is(pg_temp.claim('2027-01-28 11:00', 10), '09:8', 'eight of a plan of ten go out');
select pg_temp.tell('2027-01-28 11:00', '2027-01-28 11:00', true);
do $$ begin
  perform private.record_email_failures((select jsonb_agg(jsonb_build_object('kind', 'notification', 'id', g.notification_id, 'outcome', 'bounced', 'email', p.work_email))
    from got g join public.notifications n on n.id = g.notification_id join public.people p on p.id = n.recipient_id where g.at = '2027-01-28 11:00'), pg_temp.ist('2027-01-28 11:05'));
end $$;
select is(pg_temp.claim('2027-01-28 11:16', 10) || ' ' || delivery.email_used(pg_temp.ist('2027-01-28 11:16')), '- 8', 'all eight came back, and the others still wait');

-- ======== an email that came back ========
select pg_temp.mk('08', '2027-02-02 11:00');
select is(pg_temp.claim('2027-02-02 11:00', 300), '08:1', 'an email');
create function pg_temp.back(who text, outcome text, at text, k text default 'notification', mail text default null) returns int language sql as $$
  select private.record_email_failures((select jsonb_agg(jsonb_build_object('kind', k, 'id', n.id, 'outcome', outcome, 'email', coalesce(mail, upper(p.work_email::text))))
    from public.notifications n join public.people p on p.id = n.recipient_id where n.recipient_id = pg_temp.p(who)), pg_temp.ist(at)) $$;
select is(pg_temp.back('08', 'bounced', '2027-02-02 11:00'), 1, 'it came back before our run reported it: to be told again');
select is(pg_temp.mails('08'), 'sending//1:1', 'nothing changed yet');
select pg_temp.tell('2027-02-02 11:00', '2027-02-02 11:00', true);
select is(pg_temp.back('08', 'bounced', '2027-02-02 11:05', 'notification', 'old.address@kigantoglobal.test') || ' ' || left(pg_temp.mails('08'), 4), '0 sent', 'word about an address that is not theirs any more is old news');
select is(pg_temp.back('08', 'bounced', '2027-02-02 11:10') || ' ' || pg_temp.mails('08'), '0 failed/bounced/1:1', 'told again: not delivered after all');
select is((select email_sent_at from public.notifications where recipient_id = pg_temp.p('08')), null, 'and no longer called sent');
select is(array[delivery.email_used(pg_temp.ist('2027-02-02 11:10')), delivery.email_used(pg_temp.ist('2027-02-03 10:59')), delivery.email_used(pg_temp.ist('2027-02-03 11:01'))], '{1,1,0}'::int[],
  'but it used the plan''s room, for 24 hours from when it went out');
select is(pg_temp.back('08', 'blocked', '2027-02-02 11:20') || ' ' || pg_temp.mails('08'), '0 failed/bounced/1:1', 'a second word about it changes nothing');
select is((select count(*)::int from public.sync_runs where error like 'email notification %: bounced' and started_at > '2027-02-01'), 1, 'one line on the Sync runs page');
select pg_temp.rule('2027-02-02 11:30');
select is(pg_temp.alert('email:' || pg_temp.p('08')), '14 | Emails do not reach Brevo 08 | The last email came back. Check the work address and the mailbox. | /people/' || pg_temp.p('08'), 'the Portal Admin is told whose address it is');
select is(pg_temp.alert('email'), '-', 'one bad address does not mean that email is down');
select pg_temp.mk('08', '2027-02-02 14:00');
select pg_temp.claim('2027-02-02 14:00', 300);
select pg_temp.tell('2027-02-02 14:00', '2027-02-02 14:00', true);
select pg_temp.rule('2027-02-02 14:15');
select isnt(pg_temp.alert('email:' || pg_temp.p('08')), '-', 'the next one was only just sent: it can still come back');
select pg_temp.rule('2027-02-02 15:15');
select is(pg_temp.alert('email:' || pg_temp.p('08')), '-', 'an hour later it did not: over');
select is(private.record_email_failures('[{"kind": "notification", "id": "ba000000-0000-4000-8000-00000000ffff", "outcome": "bounced"},
  {"kind": "notification", "id": "x", "outcome": "bounced"}, {"kind": "notification", "id": "ba000000-0000-4000-8000-00000000ffff", "outcome": "opened"}, 7]', now()), 0, 'what is not ours, or not one of the four words, does nothing');
select throws_ok($$ select public.email_not_delivered('{}') $$, '22023', null, 'only a list is taken');

-- ======== a client's report ========
insert into public.brand_contacts (id, brand_id, name, email, receives_daily_report) values
  ('ba000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-000000000001', 'Fixture One', 'one@client.test', true),
  ('ba000000-0000-4000-8000-0000000000c2', 'b0000000-0000-4000-8000-000000000001', 'Fixture Two', 'two@client.test', true);
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, status, sent_at) values
  ('ba000000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000001', 'daily', 'ads', '2027-03-08', '2027-03-08', pg_temp.ist('2027-03-09 10:30'), 'sent', pg_temp.ist('2027-03-09 10:31'));
insert into public.client_report_deliveries (id, report_id, brand_id, contact_id, channel, revision, state, attempts, address_key, sent_at, provider)
select ('ba000000-0000-4000-8000-0000000000e' || n)::uuid, 'ba000000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000001', ('ba000000-0000-4000-8000-0000000000c' || n)::uuid,
       'email', 1, 'sent', 1, private.address_key(a), pg_temp.ist('2027-03-09 10:31'), 'brevo' from (values (1, 'one@client.test'), (2, 'two@client.test')) v(n, a);
create function pg_temp.came_back(n int, mail text) returns text language sql as $$
  select private.record_email_failures(jsonb_build_array(jsonb_build_object('kind', 'client-report', 'id', 'ba000000-0000-4000-8000-0000000000e' || n, 'outcome', 'bounced', 'email', mail)), pg_temp.ist('2027-03-09 10:40'))::text $$;
create function pg_temp.told(k text) returns text language sql as $$
  select coalesce((select right(h.owner_id::text, 2) || ' ' || h.title || ' ' || h.detail from alerts.rule_client_report_not_sent(pg_temp.ist('2027-03-09 10:50')) h where h.dedupe_key = 'client_report_not_sent:ba000000-0000-4000-8000-0000000000d1' || k), '-') $$;
create function pg_temp.report() returns text language sql as $$
  select r.status || ' ' || coalesce(r.status_note, '-') || ' ' || (select string_agg(d.state || coalesce('/' || d.detail, ''), ' ' order by d.id) from public.client_report_deliveries d where d.report_id = r.id)
  from public.client_reports r where r.id = 'ba000000-0000-4000-8000-0000000000d1' $$;
select is(pg_temp.came_back(1, 'old@client.test') || ' ' || pg_temp.report(), '0 sent - sent sent', 'word about an address it does not go to any more: nothing');
select is(pg_temp.came_back(1, 'One@client.test') || ' ' || pg_temp.report(), '0 sent - failed/bounced sent', 'one contact did not get it');
select matches(pg_temp.told(':address'), '^08 A contact did not get the daily report: .* The address of a contact does not take email\.', 'the Account Manager is told');
select is(pg_temp.came_back(2, 'two@client.test') || ' ' || pg_temp.report(), '0 not_sent failed failed/bounced failed/bounced', 'nobody got it: the report is not sent');
select matches(pg_temp.told(''), '^08 Daily report not sent: .* It could not be delivered to anyone\.', 'and that is the alert there is already');
-- Reports wait for room as well, and the refusal of one is on the Sync runs page.
update public.client_reports set status = 'sending', due_at = pg_temp.ist('2027-03-09 10:30') where id = 'ba000000-0000-4000-8000-0000000000d1';
update public.client_report_deliveries set state = 'waiting', detail = null, attempts = 0, sent_at = null, next_at = pg_temp.ist('2027-03-09 11:00') where report_id = 'ba000000-0000-4000-8000-0000000000d1';
create temp table rep as select * from private.claim_client_reports('{email}', 20, pg_temp.ist('2027-03-09 11:00'), 1);
select is((select count(*) from rep) || ' ' || pg_temp.report() || ' ' || pg_temp.limits('daily-client-report'), '1 sending - sending waiting/daily_limit brevo failed 1 11:00-11:00', 'one is handed out, the other waits for room');
select is(private.record_client_reports((select jsonb_agg(jsonb_build_object('delivery_id', delivery_id, 'attempt', attempt, 'ok', false, 'retry', false, 'detail', 'sender_refused', 'provider', 'brevo')) from rep), pg_temp.ist('2027-03-09 11:00')), 1, 'the sender is refused');
select is((select string_agg(provider || ' ' || substring(error from '[a-z_]+$'), ',') from public.sync_runs where job = 'daily-client-report' and error like 'email notification%'), 'brevo sender_refused', 'and that is written down');

-- ---- who may call it --------------------------------------------------------------------------------------------
select is(array(select r from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.email_not_delivered(jsonb)', 'execute')
             or has_function_privilege(r, 'private.record_email_failures(jsonb, timestamptz)', 'execute') or has_function_privilege(r, 'alerts.email_trouble(timestamptz)', 'execute')),
  '{service_role}', 'the webhook''s function: the service role only');
select * from finish();
rollback;
