-- P1-T12: dispatch decisions and idempotency in SQL (docs/03 §6; N11, N12). The edge function only sends
-- what delivery.claim returns and reports results to delivery.report; this file drives both directly with
-- fixed times (IST), as the owner, inside one transaction that is rolled back. Fixture people and rows
-- are fictional; no network: nothing here calls pg_net.
begin;
select plan(48);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

-- Tuesday 5 January 2027 (a working day: Mon-Sat, no holiday rows), office hours 09:30-18:30, quiet
-- hours 21:00-08:00 (Q-40 defaults: no person_settings row).
create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;

insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status, work_phone, auth_user_id)
select v.id::uuid, v.email, v.name, v.short, 'employee', (select id from public.business_units where code = 'agency'),
       v.status::public.employment_status, '+91 00000 00001', gen_random_uuid()
from (values ('b1000000-0000-4000-8000-000000000001', 'tara.fixture@kigantoglobal.test', 'Tara Fixture', 'Tara F.', 'active'),
             ('b1000000-0000-4000-8000-000000000002', 'uday.fixture@kigantoglobal.test', 'Uday Fixture', 'Uday F.', 'exited'))
     v(id, email, name, short, status);
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
values ('b1000000-0000-4000-8000-000000000001', 'https://fcm.googleapis.com/fcm/send/tara-laptop', 'fixture-p256dh', 'fixture-auth'),
       ('b1000000-0000-4000-8000-000000000002', 'https://fcm.googleapis.com/fcm/send/uday-phone', 'fixture-p256dh', 'fixture-auth');

-- n(id suffix, kind, priority, created at IST, group) inserts a notification for Tara.
create function pg_temp.n(suffix text, k text, p text, at text, grp text default null,
                          who uuid default 'b1000000-0000-4000-8000-000000000001') returns uuid language sql as $$
  insert into public.notifications (id, recipient_id, kind, reason, title, link_path, link_query, priority, group_key, created_at)
  values (('c1000000-0000-4000-8000-0000000000' || suffix)::uuid, who, k, 'assigned', 'Fixture ' || k, '/tasks/KG-1001',
          'thread=t1', p::public.notif_priority, grp, pg_temp.ist(at))
  returning id $$;
create function pg_temp.claim(at text) returns setof record language sql as $$
  select c.notification_id, c.channel, c.attempt from delivery.claim(pg_temp.ist(at), 500) c
  where c.recipient_id in ('b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002') $$;
-- claimed(at, only): runs a claim at that IST time and lists what it returned (suffix:channel:attempt),
-- only the suffixes matching the pattern; claim_ok also reports every claimed send as sent (a mock send).
create function pg_temp.claimed(at text, pat text default null) returns text language sql as $$
  select coalesce(string_agg(right(c.notification_id::text, 2) || ':' || c.channel || ':' || c.attempt, ' '
                             order by c.notification_id, c.channel)
                    filter (where pat is null or right(c.notification_id::text, 2) ~ pat), '-')
  from pg_temp.claim(at) c(notification_id uuid, channel text, attempt int) $$;
create function pg_temp.claim_ok(at text, pat text default null) returns text language plpgsql as $$
declare
  r record;
  v text[] := '{}';
begin
  for r in select * from pg_temp.claim(at) c(notification_id uuid, channel text, attempt int) order by 1, 2 loop
    if pat is null or right(r.notification_id::text, 2) ~ pat then
      v := v || (right(r.notification_id::text, 2) || ':' || r.channel || ':' || r.attempt);
    end if;
    perform delivery.report(jsonb_build_array(jsonb_build_object('notification_id', r.notification_id,
      'channel', r.channel, 'attempt', r.attempt, 'ok', true, 'detail', 'mock')), pg_temp.ist(at));
  end loop;
  return coalesce(nullif(array_to_string(v, ' '), ''), '-');
end $$;
create function pg_temp.st(suffix text) returns text language sql as $$
  select concat_ws(' | ', 'push ' || coalesce(push_state::text, '-') || coalesce('/' || push_detail, ''),
                   'email ' || coalesce(email_state::text, '-') || coalesce('/' || email_detail, ''),
                   'wa ' || coalesce(whatsapp_state::text, '-') || coalesce('/' || whatsapp_detail, ''))
  from public.notifications where id = ('c1000000-0000-4000-8000-0000000000' || suffix)::uuid $$;
create function pg_temp.ok(suffix text, ch text, att int, at text) returns int language sql as $$
  select delivery.report(jsonb_build_array(jsonb_build_object(
    'notification_id', 'c1000000-0000-4000-8000-0000000000' || suffix, 'channel', ch, 'attempt', att, 'ok', true,
    'detail', 'mock')), pg_temp.ist(at)) $$;
create function pg_temp.fail(suffix text, ch text, att int, at text, retry boolean, detail text default 'http_503')
  returns int language sql as $$
  select delivery.report(jsonb_build_array(jsonb_build_object(
    'notification_id', 'c1000000-0000-4000-8000-0000000000' || suffix, 'channel', ch, 'attempt', att, 'ok', false,
    'retry', retry, 'detail', detail)), pg_temp.ist(at)) $$;

-- ---- N11: quiet hours hold a normal push; a critical push is sent immediately -------------------------
select pg_temp.n('01', 'task_assigned', 'normal', '2027-01-05 22:30');
select pg_temp.n('02', 'remark_escalation', 'critical', '2027-01-05 22:30');
select is(pg_temp.claim_ok('2027-01-05 22:31'), '02:email:1 02:push:1',
  'N11: at 22:31 IST the critical escalation goes out at once on push and email; the normal push is held');
select is((select push_next_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000001'),
  pg_temp.ist('2027-01-06 08:00'), 'N11: the normal push waits for the end of quiet hours (08:00 IST)');
select is(pg_temp.st('01'), 'push - | email - | wa skipped/off', 'N11: held, not skipped (WhatsApp is critical only)');
select is(pg_temp.st('02'), 'push sent/mock | email sent/mock | wa skipped/not_opted_in',
  'critical: WhatsApp only for people who opted in');
select is(pg_temp.claim_ok('2027-01-06 07:59'), '-', 'N11: nothing at 07:59');
select is(pg_temp.claim_ok('2027-01-06 08:00'), '01:push:1', 'N11: the normal push goes at 08:00');
select is(pg_temp.claim_ok('2027-01-06 08:01'), '-', 'a sent push is not claimed again by the next run');

-- ---- N12: email for a normal notification only if still unread after the delay -------------------------
select pg_temp.n('11', 'task_assigned', 'normal', '2027-01-05 10:00');
select pg_temp.n('12', 'task_assigned', 'normal', '2027-01-05 10:00');
select is(pg_temp.claim_ok('2027-01-05 10:00'), '11:push:1 12:push:1',
  'N12: at 10:00 the pushes go; neither email (30 minutes not passed)');
update public.notifications set read_at = pg_temp.ist('2027-01-05 10:15') where id = 'c1000000-0000-4000-8000-000000000012';
select is((select email_next_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000011'),
  pg_temp.ist('2027-01-05 10:30'), 'N12: the email is due at 10:30 (30 working minutes, work.add_working_hours)');
select is(pg_temp.claim_ok('2027-01-05 10:29'), '-', 'N12: not at 10:29');
select is(pg_temp.claimed('2027-01-05 10:30'), '11:email:1', 'N12: at 10:30 the unread one is emailed');
select is(pg_temp.st('12'), 'push sent/mock | email skipped/read | wa skipped/off',
  'N12: the one read at 10:15 is never emailed (skipped: read)');

-- ---- idempotency: a stamped notification is never sent twice ------------------------------------------
select is(pg_temp.ok('11', 'email', 1, '2027-01-05 10:30'), 1, 'the send is reported once');
select is((select email_sent_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000011'),
  pg_temp.ist('2027-01-05 10:30'), 'email_sent_at is stamped');
select is(pg_temp.ok('11', 'email', 1, '2027-01-05 10:45'), 0, 'the same report again changes nothing');
select is((select email_sent_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000011'),
  pg_temp.ist('2027-01-05 10:30'), 'the stamp keeps its first time');
select is(pg_temp.claimed('2027-01-05 10:31', '11') || ' / ' || pg_temp.claimed('2027-01-06 10:30', '11'), '- / -',
  'dispatch run again, then a day later: the stamped email is never claimed again');
select is(pg_temp.st('11'), 'push sent/mock | email sent/mock | wa skipped/off', 'state sent, detail mock');

select pg_temp.n('13', 'task_assigned', 'normal', '2027-01-05 18:20');
select pg_temp.n('14', 'remark_assigned', 'high', '2027-01-05 18:20');
select pg_temp.claim_ok('2027-01-05 18:20');
select is((select email_next_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000013'),
  pg_temp.ist('2027-01-06 09:50'), 'normal at 18:20: 10 working minutes today, 20 tomorrow from 09:30 = 09:50');
select is((select email_next_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000014'),
  pg_temp.ist('2027-01-05 18:50'), 'high: 30 clock minutes (docs/03 table)');

-- ---- retries with backoff and a cap --------------------------------------------------------------------
select pg_temp.n('21', 'meeting_conflict', 'high', '2027-01-05 11:00');   -- email now, push
select is(pg_temp.claimed('2027-01-05 11:00', '2'), '21:email:1 21:push:1', 'email now: claimed with the push');
select is(pg_temp.fail('21', 'email', 1, '2027-01-05 11:00', true), 1, 'a retryable failure is applied');
select pg_temp.ok('21', 'push', 1, '2027-01-05 11:00');
select is((select email_state::text || ' ' || email_next_at::text from public.notifications where id = 'c1000000-0000-4000-8000-000000000021'),
  'waiting ' || pg_temp.ist('2027-01-05 11:01')::text, 'waiting, next try in 1 minute');
select is(pg_temp.claimed('2027-01-05 11:00:30', '2'), '-', 'not before the backoff');
select is(pg_temp.claimed('2027-01-05 11:01', '2'), '21:email:2', 'the second try');
select is(pg_temp.fail('21', 'email', 1, '2027-01-05 11:01', true), 0, 'a late report of try 1 changes nothing');
select pg_temp.fail('21', 'email', 2, '2027-01-05 11:01', true);
select is((select email_next_at from public.notifications where id = 'c1000000-0000-4000-8000-000000000021'),
  pg_temp.ist('2027-01-05 11:05'), 'then 4 minutes');
select is(pg_temp.claimed('2027-01-05 11:05', '2'), '21:email:3', 'the third try');
select pg_temp.fail('21', 'email', 3, '2027-01-05 11:05', true);
select is(pg_temp.claimed('2027-01-05 11:21', '2'), '21:email:4', 'the fourth try after 16 minutes');
select pg_temp.fail('21', 'email', 4, '2027-01-05 11:21', true);
select is(pg_temp.st('21'), 'push sent/mock | email failed/http_503 | wa skipped/off', 'after 4 tries: failed for good');
select is((select count(*)::int from public.sync_runs
           where job = 'dispatch' and provider = 'brevo' and status = 'failed'
             and error = 'email notification c1000000-0000-4000-8000-000000000021: http_503'),
  1, 'the give-up writes one sync_runs row with the error (no address or title in it)');
select is(pg_temp.claimed('2027-01-05 13:00', '21'), '-', 'a failed channel is never claimed again');
-- the function says which email provider answered; a Gmail refresh token Google refuses fails at once
select pg_temp.n('23', 'meeting_conflict', 'high', '2027-01-05 13:10');
select pg_temp.claimed('2027-01-05 13:10', '23');
select delivery.report(jsonb_build_array(jsonb_build_object('notification_id', 'c1000000-0000-4000-8000-000000000023',
  'channel', 'email', 'attempt', 1, 'ok', false, 'retry', false, 'detail', 'token_invalid_grant', 'provider', 'gmail')),
  pg_temp.ist('2027-01-05 13:10'));
select is((select string_agg(provider::text || ' ' || error, ', ') from public.sync_runs
           where error like 'email notification c1000000-0000-4000-8000-000000000023:%'),
  'gmail email notification c1000000-0000-4000-8000-000000000023: token_invalid_grant',
  'a Gmail failure is logged under provider gmail (an unknown provider name counts as Brevo, Q-03)');

-- a run that never reports: the lease (5 min) runs out and the channel is claimed again; on the last try
-- it fails instead of risking a second send
select pg_temp.n('22', 'decision_needed', 'high', '2027-01-05 12:00');
select pg_temp.claimed('2027-01-05 12:00');
select is(pg_temp.claimed('2027-01-05 12:04', '22'), '-', 'lease: not claimed again within 5 minutes');
select is(pg_temp.claimed('2027-01-05 12:05', '22'), '22:email:2 22:push:2', 'lease ran out: claimed again (try 2)');
update public.notifications set email_attempts = 4 where id = 'c1000000-0000-4000-8000-000000000022';
select pg_temp.claimed('2027-01-05 12:10');
select is(pg_temp.st('22'), 'push sending | email failed/no_result | wa skipped/off',
  'the 4th claim without a report: failed (no_result), not sent again');

-- ---- preferences, devices, access, grouping, expiry, snooze, kinds -------------------------------------
insert into public.notification_preferences (person_id, kind, push, email, whatsapp)
values ('b1000000-0000-4000-8000-000000000001', 'task_returned', false, false, false),
       ('b1000000-0000-4000-8000-000000000001', 'remark_escalation', false, false, true);
select pg_temp.n('31', 'task_returned', 'high', '2027-01-05 14:00');
select pg_temp.n('32', 'remark_escalation', 'critical', '2027-01-05 14:00');
select pg_temp.n('33', 'remark_reply', 'normal', '2027-01-05 14:00');
select pg_temp.n('34', 'task_assigned', 'normal', '2027-01-05 14:00', 'g1', 'b1000000-0000-4000-8000-000000000002');
select pg_temp.n('35', 'task_assigned', 'normal', '2027-01-05 13:58', 'g2');
select pg_temp.n('36', 'task_assigned', 'normal', '2027-01-05 13:59', 'g2');
select pg_temp.n('37', 'task_assigned', 'normal', '2027-01-02 14:00');
select pg_temp.n('38', 'task_assigned', 'normal', '2027-01-05 14:00');
update public.notifications set snoozed_until = pg_temp.ist('2027-01-05 16:00') where id = 'c1000000-0000-4000-8000-000000000038';
select is(pg_temp.claimed('2027-01-05 14:00', '^3'), '32:email:1 32:push:1 32:whatsapp:1 33:push:1 36:push:1',
  'what goes at 14:00: the critical one on all three channels, the reply push, the newest of a group');
select is(pg_temp.st('31'), 'push skipped/muted | email skipped/muted | wa skipped/off', 'preferences off: skipped');
select is(pg_temp.st('32'), 'push sending | email sending | wa sending',
  'critical ignores push and email preferences; WhatsApp goes to the opted-in work phone');
select is(pg_temp.st('33'), 'push sending | email skipped/digest_only | wa skipped/off', 'remark_reply email: digest only');
select is(pg_temp.st('34'), 'push skipped/no_access | email skipped/no_access | wa skipped/no_access', 'exited: nothing sent');
select is(pg_temp.st('35'), 'push skipped/grouped | email skipped/grouped | wa skipped/off', 'an older one in the same group is replaced');
select is(pg_temp.st('37'), 'push skipped/expired | email skipped/expired | wa skipped/off', 'more than 24 hours past due: expired');
select is((select pg_temp.st('38') || ' @ ' || push_next_at::text from public.notifications where id = 'c1000000-0000-4000-8000-000000000038'),
  'push - | email - | wa skipped/off @ ' || pg_temp.ist('2027-01-05 16:00')::text, 'snoozed: held until the snooze ends');

-- push endpoints the push service says are gone are expired, never deleted; then no device
select delivery.report(jsonb_build_array(jsonb_build_object('notification_id', 'c1000000-0000-4000-8000-000000000033',
  'channel', 'push', 'attempt', 1, 'ok', false, 'retry', false, 'detail', 'no_device',
  'gone', jsonb_build_array('https://fcm.googleapis.com/fcm/send/tara-laptop'))), pg_temp.ist('2027-01-05 14:00'));
select is((select count(*)::int from public.push_subscriptions where person_id = 'b1000000-0000-4000-8000-000000000001'
           and expired_at = pg_temp.ist('2027-01-05 14:00')), 1, 'the gone endpoint gets expired_at (the row stays)');
select pg_temp.n('39', 'task_assigned', 'normal', '2027-01-05 14:05');
select pg_temp.claimed('2027-01-05 14:05');
select is(pg_temp.st('39'), 'push skipped/no_device | email - | wa skipped/off', 'no active subscription: push skipped');

-- the digest notification's email belongs to the digest function; dispatch leaves it alone
insert into public.notifications (id, recipient_id, kind, reason, title, link_path, priority, group_key, created_at)
values ('c1000000-0000-4000-8000-000000000041', 'b1000000-0000-4000-8000-000000000001', 'digest', 'digest',
        'Your morning digest: 1 alert', '/inbox', 'low', 'digest:2027-01-05', pg_temp.ist('2027-01-05 14:10'));
select pg_temp.claimed('2027-01-05 14:10');
select is(pg_temp.st('41'), 'push skipped/off | email - | wa skipped/off', 'dispatch never claims a digest email');

-- the recipient cannot touch the delivery columns (column grants of P1-T09 cover only read state)
select ok(not has_column_privilege('authenticated', 'public.notifications', 'email_sent_at', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.notifications', 'email_state', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.notifications', 'push_attempts', 'UPDATE')
          and has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE'),
  'authenticated may update read_at but none of the delivery columns');

select * from finish();
rollback;
