-- P5 (R3-2): a message that failed for good on every channel is in the person's next digest, once (delivery.failed_messages,
-- listed by delivery.held_back). Not when a channel sent it or still can, when it was read, or when the person muted it.
-- delivery.* driven with fixed IST times as the owner (February 2027: the 2nd is a Tuesday). Fictional fixtures, rolled back.
begin;
select plan(48);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$
  select ('b9000000-0000-4000-8000-0000000000' || s)::uuid $$;
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status, auth_user_id, work_phone)
select pg_temp.p(s), 'df' || s || '.fixture@kigantoglobal.test', 'DF Fixture ' || s, 'DF ' || s, 'employee',
       (select id from public.business_units where code = 'agency'), (select id from public.departments where code = 'social_media'),
       'active', pg_temp.p(s), '+910000000000'
from (select lpad(g::text, 2, '0') as s from generate_series(1, 20) g) x;
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(s), 'https://fcm.googleapis.com/fcm/send/df-' || s, 'fixture-p256dh', 'fixture-auth'
from (select lpad(g::text, 2, '0') as s from generate_series(1, 20) g) x where s <> '06';   -- 06 has no device

-- mk: one notification. send: one dispatch run; ok lists the channels that send, the others fail (retry: for now only).
-- Returns person:channel of what was tried.
create function pg_temp.mk(who text, k text, pr text, at text, title text default 'DF message') returns uuid language sql as $$
  insert into public.notifications (recipient_id, kind, reason, title, link_path, link_query, priority, created_at)
  values (pg_temp.p(who), k, 'fixture', title, '/inbox', 'x=1', pr::public.notif_priority, pg_temp.ist(at)) returning id $$;
create function pg_temp.send(at text, ok text[] default '{}', retry boolean default false) returns text language plpgsql as $$
declare v text;
begin
  create temp table h on commit drop as
    select c.* from delivery.claim(pg_temp.ist(at), 500) c where c.recipient_id::text like 'b9000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel, 'attempt', attempt,
            'ok', channel = any (ok), 'retry', retry, 'detail', 'http_400')), '[]'), pg_temp.ist(at)) from h;
  select coalesce(string_agg(right(recipient_id::text, 2) || ':' || channel, ' ' order by recipient_id, channel), '-') into v from h;
  drop table h;
  return v;
end $$;
-- held: "count/listed" of the held_back section at that time. digest: the same of the digest claimed then, whose email is
-- sent, fails for good, or fails for now.
create function pg_temp.held(who text, at text) returns text language sql as $$
  select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                   from jsonb_array_elements(delivery.digest_items(pg_temp.p(who), pg_temp.ist(at))) s
                   where s ->> 'key' = 'held_back'), 'none') $$;
create function pg_temp.digest(who text, at text, outcome text default 'sent') returns text language plpgsql as $$
declare
  d record;
  v text := 'no digest';
begin
  for d in select * from delivery.digest_claim(pg_temp.ist(at), 200) c where c.recipient_id = pg_temp.p(who) loop
    select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                     from jsonb_array_elements(d.sections) s where s ->> 'key' = 'held_back'), 'none') into v;
    perform delivery.report(jsonb_build_array(jsonb_build_object('notification_id', d.notification_id, 'channel', 'email',
              'attempt', d.attempt, 'ok', outcome = 'sent', 'retry', outcome = 'retry', 'detail', 'http_400', 'provider', 'resend')),
              pg_temp.ist(at), 'digest', true);
  end loop;
  return v;
end $$;
-- row: a notification with its three states as given (null = still open).
create function pg_temp.row(who text, at text, push text, email text, wa text default 'skipped', k text default 'decision_needed', n int default 1)
  returns void language sql as $$
  insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, created_at, push_state, email_state, whatsapp_state,
                                    push_sent_at, email_sent_at, whatsapp_sent_at)
  select pg_temp.p(who), k, 'fixture', 'DF ' || g, '/inbox', 'high', c, push::public.delivery_state, email::public.delivery_state,
         wa::public.delivery_state, case when push = 'sent' then c end, case when email = 'sent' then c end, case when wa = 'sent' then c end
  from (select g, pg_temp.ist(at) + g * interval '1 second' as c from generate_series(1, n) g) x $$;

-- ======== failed on push and email: in the next digest, once ========
select pg_temp.mk('01', 'decision_needed', 'high', '2027-02-02 10:00', 'DF both failed');
select is(pg_temp.send('2027-02-02 10:00', '{}', true), '01:email 01:push', 'both are tried and fail for now');
select is(pg_temp.held('01', '2027-02-02 10:00:30'), 'none', 'a retry is due: not listed');
select is(pg_temp.send('2027-02-02 10:01', '{}', true) || ' ' || pg_temp.send('2027-02-02 10:05', '{}', true) || ' ' || pg_temp.send('2027-02-02 10:21', '{}', true),
  '01:email 01:push 01:email 01:push 01:email 01:push', 'three retries fail too');
select is(pg_temp.send('2027-02-02 12:00'), '-', 'given up');
select is((select s -> 'items' from jsonb_array_elements(delivery.digest_items(pg_temp.p('01'), pg_temp.ist('2027-02-03 09:00'))) s where s ->> 'key' = 'held_back'),
  '[{"label": "DF both failed", "link": "/inbox?x=1", "overdue": false}]'::jsonb, 'the digest has its title and link');
select is(pg_temp.digest('01', '2027-02-03 09:00'), '1/1', 'Wednesday: listed');
select is(pg_temp.held('01', '2027-02-04 09:00') || ' ' || pg_temp.digest('01', '2027-02-04 09:00'), 'none no digest', 'Thursday: not again, and no empty digest');
select is(pg_temp.send('2027-02-03 10:00', '{push,email}'), '-', 'nor does it go out later');

-- ======== a channel sent it, or still can ========
select pg_temp.mk(w, 'decision_needed', 'high', '2027-02-02 13:00') from unnest(array['02', '03']) w;
select is(pg_temp.send('2027-02-02 13:00', '{push}'), '02:email 02:push 03:email 03:push', 'push goes, email fails');
select is(pg_temp.held('02', '2027-02-03 09:00'), 'none', 'sent by push: not listed');
select pg_temp.row('02', '2027-02-02 14:00', 'failed', 'sent'), pg_temp.row('02', '2027-02-02 14:10', 'failed', 'failed', 'sent');
select is(pg_temp.held('02', '2027-02-03 09:00') || ' ' || pg_temp.held('02', '2027-02-11 09:00'), 'none none', 'sent by email or by WhatsApp only: not listed, nor a week later');
select pg_temp.mk(w, 'issue_assigned', 'high', '2027-02-03 08:45') from unnest(array['04', '05']) w;
select is(pg_temp.send('2027-02-03 08:45'), '04:push 05:push', 'push fails; the email waits 30 minutes for the person to read it');
select is(pg_temp.held('04', '2027-02-03 09:00'), 'none', 'the email can still go: not listed at 9:00');
update public.notifications set read_at = pg_temp.ist('2027-02-03 09:10') where recipient_id = pg_temp.p('05');
select is(pg_temp.send('2027-02-03 09:15', '{email}') || ' ' || pg_temp.held('04', '2027-02-04 09:00'), '04:email none', 'it went: never listed');
select pg_temp.row('04', '2027-02-03 10:00', 'failed', 'waiting'), pg_temp.row('04', '2027-02-03 10:10', 'failed', 'sending'),
       pg_temp.row('04', '2027-02-03 10:20', 'failed', null), pg_temp.row('04', '2027-02-03 10:30', 'failed', 'failed', 'waiting');
select is(pg_temp.held('04', '2027-02-04 09:00'), 'none', 'waiting, sending or not looked at yet: not listed');
select is(pg_temp.held('04', '2027-02-11 09:00'), '4/4', 'after 7 days dispatch looks at none of them: listed');
update public.notifications set read_at = pg_temp.ist('2027-02-03 10:40') where recipient_id = pg_temp.p('04');

-- ======== one channel failed, the other never had it ========
select pg_temp.mk('06', 'decision_needed', 'high', '2027-02-02 15:00');   -- no device
select pg_temp.mk('07', 'meeting_invite', 'normal', '2027-02-02 15:00');  -- a kind without email
select is(pg_temp.send('2027-02-02 15:00') || ' ' || pg_temp.held('06', '2027-02-03 09:00') || ' ' || pg_temp.held('07', '2027-02-03 09:00'),
  '06:email 07:push 1/1 1/1', 'no device and the email fails, no email and the push fails: listed');
select pg_temp.row('08', '2027-02-02 15:00', 'failed', 'provider_off'), pg_temp.row('08', '2027-02-02 15:10', 'provider_off', 'provider_off'),
       pg_temp.row('08', '2027-02-02 15:20', 'skipped', 'skipped');
select is(pg_temp.held('08', '2027-02-03 09:00'), '1/1', 'one failed and one had no provider: listed; nothing failed: not listed');
-- The run of the last try never reported.
select pg_temp.row('09', '2027-02-02 15:00', 'sending', 'failed');
update public.notifications set push_attempts = 4, push_next_at = pg_temp.ist('2027-02-02 15:26') where recipient_id = pg_temp.p('09');
select is(pg_temp.send('2027-02-02 15:30') || ' ' || pg_temp.held('09', '2027-02-03 09:00'), '- 1/1', 'the last try never reported: listed');

-- ======== read, done, snoozed ========
select pg_temp.row('10', '2027-02-02 16:00', 'failed', 'failed', 'skipped', 'decision_needed', 3);
select is(pg_temp.held('10', '2027-02-03 09:00'), '3/3', 'three failed');
update public.notifications set read_at = pg_temp.ist('2027-02-02 17:00') where recipient_id = pg_temp.p('10') and title = 'DF 1';
select is(pg_temp.held('10', '2027-02-03 09:00'), '2/2', 'one was read');
update public.notifications set done_at = pg_temp.ist('2027-02-02 17:00') where recipient_id = pg_temp.p('10') and title = 'DF 2';
select is(pg_temp.held('10', '2027-02-03 09:00'), '1/1', 'one is done');
update public.notifications set snoozed_until = pg_temp.ist('2027-02-04 08:00') where recipient_id = pg_temp.p('10') and title = 'DF 3';
select is(pg_temp.held('10', '2027-02-03 09:00') || ' ' || pg_temp.held('10', '2027-02-04 09:00'), 'none 1/1', 'one is snoozed until Thursday: listed then');

-- ======== muted ========
insert into public.notification_preferences (person_id, kind, push, email) values
  (pg_temp.p('11'), 'task_assigned', false, false), (pg_temp.p('12'), 'task_assigned', true, false);
select pg_temp.mk(w, 'task_assigned', 'high', '2027-02-02 17:00') from unnest(array['11', '12', '13']) w;
select is(pg_temp.send('2027-02-02 17:00') || ' ' || pg_temp.send('2027-02-02 17:30'), '12:push 13:push 13:email', '11 muted both, 12 the email only');
select is(pg_temp.held('11', '2027-02-03 09:00'), 'none', 'muted on both: the person''s own choice, not listed');
select is(pg_temp.held('12', '2027-02-03 09:00'), '1/1', 'muted by email, and the push failed: listed');
select is(pg_temp.held('13', '2027-02-03 09:00'), '1/1', 'both failed: listed');
insert into public.notification_preferences (person_id, kind, push) values (pg_temp.p('13'), 'task_assigned', false);
select is(pg_temp.held('13', '2027-02-03 09:00'), '1/1', 'push muted since, the email wanted: still listed');
update public.notification_preferences set email = false where person_id = pg_temp.p('13');
select is(pg_temp.held('13', '2027-02-03 09:00'), 'none', 'both muted since: not listed');
update public.notifications set priority = 'critical' where recipient_id = pg_temp.p('13');
select is(pg_temp.held('13', '2027-02-03 09:00'), '1/1', 'critical goes out whatever is muted: listed');

-- A reply on a remark: only for who still sees the record, and not when they muted the remark.
insert into public.tasks (id, key, title, unit_id, department_id, assigned_by, assignee_id, status, due_at)
select 'b9100000-0000-4000-8000-000000000001', 'KG-9951', 'DF fixture task', u.id, d.id, pg_temp.p('14'), pg_temp.p('14'), 'assigned', pg_temp.ist('2027-03-20 18:30')
from public.business_units u, public.departments d where u.code = 'agency' and d.code = 'social_media';
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p('14'), 'role', 'authenticated')::text, true);
insert into public.threads (id, record_type, record_id, page_key, type)
values ('b9200000-0000-4000-8000-000000000001', 'task', 'b9100000-0000-4000-8000-000000000001', 'tasks', 'note');
select set_config('request.jwt.claims', '', true);
update public.notifications set read_at = now() where recipient_id = pg_temp.p('14');
insert into public.thread_participants (thread_id, person_id, role) values ('b9200000-0000-4000-8000-000000000001', pg_temp.p('14'), 'watcher') on conflict do nothing;
select pg_temp.row('14', '2027-02-02 17:00', 'failed', 'skipped', 'skipped', 'remark_reply');
update public.notifications set thread_id = 'b9200000-0000-4000-8000-000000000001', reason = 'reply' where recipient_id = pg_temp.p('14') and title = 'DF 1';
select is(pg_temp.held('14', '2027-02-03 09:00'), '1/1', 'a reply whose push failed: listed');
update public.thread_participants set muted = true where thread_id = 'b9200000-0000-4000-8000-000000000001' and person_id = pg_temp.p('14');
select is(pg_temp.held('14', '2027-02-03 09:00'), 'none', 'the remark was muted since: not listed');

-- ======== a digest that fails ========
select pg_temp.row('15', '2027-02-02 18:00', 'failed', 'failed', 'skipped', 'decision_needed', 12);
select is(pg_temp.digest('15', '2027-02-03 09:00', 'failed'), '12/10', 'Wednesday: 12, 10 listed; that digest fails for good');
select is(pg_temp.digest('15', '2027-02-04 09:00', 'failed') || ' ' || pg_temp.digest('15', '2027-02-05 09:00', 'failed'), '12/10 12/10',
  'it fails for two more days: the same 12, no more (a failed digest is not listed itself)');
select is(pg_temp.digest('15', '2027-02-06 09:00', 'retry') || ' ' || pg_temp.digest('15', '2027-02-06 09:02'), '12/10 12/10', 'Saturday it is sent at the second try');
select is((select string_agg(title, ',' order by created_at) from public.notifications where recipient_id = pg_temp.p('15') and kind <> 'digest'
           and held_back_digest_id = (select id from public.notifications where recipient_id = pg_temp.p('15') and group_key = 'digest:2027-02-06')),
  'DF 3,DF 4,DF 5,DF 6,DF 7,DF 8,DF 9,DF 10,DF 11,DF 12', 'the newest ten are marked with it');
select is(pg_temp.digest('15', '2027-02-08 09:00') || ' ' || pg_temp.digest('15', '2027-02-09 09:00'), '2/2 no digest', 'Monday the other two, then nothing');

-- ======== the bound: 31 days ========
select pg_temp.row('16', '2026-10-01 10:00', 'failed', 'failed', 'skipped', 'decision_needed', 50);
select pg_temp.row('16', '2027-01-03 08:00', 'failed', 'failed');
select is(pg_temp.held('16', '2027-02-03 09:00') || ' ' || pg_temp.digest('16', '2027-02-03 09:00'), 'none no digest', 'fifty of months ago, and one of 31 days and an hour: not listed');
select pg_temp.row('16', '2027-01-03 10:00', 'failed', 'failed');
select is(pg_temp.held('16', '2027-02-03 09:00'), '1/1', 'one of an hour less: listed');
select pg_temp.row('16', '2027-02-03 09:30', 'failed', 'failed');
select is(pg_temp.held('16', '2027-02-03 09:00'), '1/1', 'one from after the time asked for: not listed');

-- After an outage: the newest 50 count at a time, and all are listed in the end, each once.
select pg_temp.row('20', '2027-02-02 12:00', 'failed', 'failed', 'skipped', 'decision_needed', 65);
select is((select string_agg(pg_temp.digest('20', d || ' 09:00'), ' ' order by d) from unnest(array['2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06',
             '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11']) d),
  '50/10 50/10 45/10 35/10 25/10 15/10 5/5 no digest', '65 failed: 10 a day until none is left');
select is((select count(*)::int from public.notifications m join public.notifications d on d.id = m.held_back_digest_id and d.email_sent_at is not null
           where m.recipient_id = pg_temp.p('20')), 65, 'each of the 65 was in a digest that was sent');

-- ======== together with what was held back before ========
select pg_temp.row('17', '2027-02-02 18:00', 'skipped', 'failed'), pg_temp.row('17', '2027-02-02 18:10', 'skipped', 'sent');
update public.notifications set push_detail = 'rate_limited' where recipient_id = pg_temp.p('17');
select is(pg_temp.held('17', '2027-02-03 09:00'), '2/2', 'held back by a cap and failed on the other channel: one line, not two');
insert into public.alerts (id, rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path)
select ('b9300000-0000-4000-8000-00000000000' || g)::uuid, 'task_blocked', 'df-' || g, 'task', pg_temp.p('01'), 'high', 'DF alert ' || g, 'x', '/tasks' from generate_series(1, 2) g;
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, alert_id, created_at)
select pg_temp.p('18'), 'alert_escalated', 'escalated', 'DF E' || g, '/tasks', 'high', ('b9300000-0000-4000-8000-00000000000' || g)::uuid, pg_temp.ist('2027-02-03 11:00:0' || g)
from generate_series(1, 2) g;
select is(pg_temp.send('2027-02-03 11:01') || ' ' || pg_temp.send('2027-02-03 11:03', '{push,email}'), '18:email 18:push 18:email 18:push',
  'the message for two escalations fails for good, so the older one goes out itself');
select is(pg_temp.held('18', '2027-02-04 09:00') || ' ' || (select string_agg(h.label, ',') from delivery.held_back(pg_temp.p('18'), pg_temp.ist('2027-02-04 09:00')) h),
  '1/1 DF E2', 'the one that failed is in the digest (the review''s case)');
update public.alerts set state = 'auto_resolved', resolved_at = now() where id = 'b9300000-0000-4000-8000-000000000002';
select is(pg_temp.held('18', '2027-02-04 09:00'), 'none', 'its alert is over: not listed');

-- ======== access ========
select ok(not has_function_privilege('authenticated', 'delivery.failed_messages(uuid, timestamptz)', 'execute')
      and not has_function_privilege('service_role', 'delivery.failed_messages(uuid, timestamptz)', 'execute')
      and not has_function_privilege('anon', 'delivery.failed_messages(uuid, timestamptz)', 'execute'), 'nobody calls it through the API');
select is(pg_temp.held('19', '2027-02-03 09:00'), 'none', 'somebody else has none of these');

select * from finish();
rollback;
