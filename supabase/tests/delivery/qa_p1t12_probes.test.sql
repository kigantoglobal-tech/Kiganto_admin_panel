-- QA probes for P1-T12 (independent of the builder's 01-03 files): quiet-hour boundaries in IST, the
-- critical bypass, working-minute email delays with holidays and per-person working days, the
-- 1/4/16-minute retry cap, expired push subscriptions (marked, not deleted, scoped to the recipient),
-- exactly-once reports, the digest (who gets it, what it lists, muting), grants, and the cron guard.
-- Fictional fixtures, fixed times, one transaction rolled back; nothing reaches pg_net.
begin;
select plan(71);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.fmt(t timestamptz) returns text language sql immutable as $$
  select to_char(t at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS') $$;

-- People. Asha: Mon-Sat (default), phone, two push devices, opted in to WhatsApp for escalations and has
-- muted their push (critical must ignore that). Bala: Mon-Fri. Chitra: quiet 22:00-07:00, email delay 10.
-- Dev: active but never signed in (no auth user). Esha: muted the digest.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status, work_phone,
                           auth_user_id, working_days)
select v.id::uuid, v.email, v.name, v.short, 'employee', (select id from public.business_units where code = 'agency'),
       'active', '+91 00000 00009', case when v.linked then v.id::uuid end, v.days::int[]
from (values ('d1000000-0000-4000-8000-000000000001', 'asha.qa@kigantoglobal.test', 'Asha Qa', 'Asha Q.', true, '{1,2,3,4,5,6}'),
             ('d1000000-0000-4000-8000-000000000002', 'bala.qa@kigantoglobal.test', 'Bala Qa', 'Bala Q.', true, '{1,2,3,4,5}'),
             ('d1000000-0000-4000-8000-000000000003', 'chitra.qa@kigantoglobal.test', 'Chitra Qa', 'Chitra Q.', true, '{1,2,3,4,5,6}'),
             ('d1000000-0000-4000-8000-000000000004', 'dev.qa@kigantoglobal.test', 'Dev Qa', 'Dev Q.', false, '{1,2,3,4,5,6}'),
             ('d1000000-0000-4000-8000-000000000005', 'esha.qa@kigantoglobal.test', 'Esha Qa', 'Esha Q.', true, '{1,2,3,4,5,6}'))
     v(id, email, name, short, linked, days);
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
values ('d1000000-0000-4000-8000-000000000001', 'https://fcm.googleapis.com/fcm/send/qa-asha-1', 'k', 'a'),
       ('d1000000-0000-4000-8000-000000000001', 'https://fcm.googleapis.com/fcm/send/qa-asha-2', 'k', 'a'),
       ('d1000000-0000-4000-8000-000000000002', 'https://fcm.googleapis.com/fcm/send/qa-bala-1', 'k', 'a'),
       ('d1000000-0000-4000-8000-000000000003', 'https://fcm.googleapis.com/fcm/send/qa-chitra-1', 'k', 'a');
insert into public.notification_preferences (person_id, kind, push, email, whatsapp)
values ('d1000000-0000-4000-8000-000000000001', 'remark_escalation', false, false, true),
       ('d1000000-0000-4000-8000-000000000005', 'digest', true, false, false);
insert into public.person_settings (person_id, quiet_start, quiet_end, email_unread_delay_min)
values ('d1000000-0000-4000-8000-000000000003', '22:00', '07:00', 10);

create function pg_temp.nid(suffix text) returns uuid language sql immutable as $$
  select ('e1000000-0000-4000-8000-0000000000' || suffix)::uuid $$;
create function pg_temp.n(suffix text, k text, p text, at text, who text default '01') returns uuid language sql as $$
  insert into public.notifications (id, recipient_id, kind, reason, title, link_path, link_query, priority, created_at)
  values (pg_temp.nid(suffix), ('d1000000-0000-4000-8000-0000000000' || who)::uuid, k, 'assigned', 'QA fixture ' || k,
          '/tasks/KG-9801', 'thread=t1', p::public.notif_priority, pg_temp.ist(at))
  returning id $$;
-- plan(suffix, channel, at): "action detail due(IST)".
create function pg_temp.plan(suffix text, ch text, at text) returns text language sql as $$
  select concat_ws(' ', p.o_action, p.o_detail, pg_temp.fmt(p.o_due))
  from public.notifications n, lateral delivery.plan(n, ch, pg_temp.ist(at)) p where n.id = pg_temp.nid(suffix) $$;
-- cl(at, pat): claim at that time; list my fixtures' claims "suffix:channel:attempt" matching pat.
create function pg_temp.cl(at text, pat text default '.') returns text language sql as $$
  select coalesce(string_agg(right(c.notification_id::text, 2) || ':' || c.channel || ':' || c.attempt, ' '
                             order by c.notification_id, c.channel) filter (where right(c.notification_id::text, 2) ~ pat), '-')
  from delivery.claim(pg_temp.ist(at), 500) c where c.notification_id::text like 'e1000000-%' $$;
-- cl_ok(at): claim and report every claimed send as sent.
create function pg_temp.cl_ok(at text) returns text language plpgsql as $$
declare
  r record;
  v text[] := '{}';
begin
  for r in select * from delivery.claim(pg_temp.ist(at), 500) c where c.notification_id::text like 'e1000000-%'
           order by c.notification_id, c.channel loop
    v := v || (right(r.notification_id::text, 2) || ':' || r.channel || ':' || r.attempt);
    perform delivery.report(jsonb_build_array(jsonb_build_object('notification_id', r.notification_id,
      'channel', r.channel, 'attempt', r.attempt, 'ok', true, 'detail', 'mock')), pg_temp.ist(at));
  end loop;
  return coalesce(nullif(array_to_string(v, ' '), ''), '-');
end $$;
create function pg_temp.rep(suffix text, ch text, att int, at text, ok boolean, retry boolean default false,
                            detail text default null, provider text default null, gone jsonb default null)
  returns int language sql as $$
  select delivery.report(jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('notification_id', pg_temp.nid(suffix),
    'channel', ch, 'attempt', att, 'ok', ok, 'retry', retry, 'detail', detail, 'provider', provider, 'gone', gone))),
    pg_temp.ist(at)) $$;
create function pg_temp.st(suffix text, ch text) returns text language sql as $$
  select case ch
    when 'push' then coalesce(push_state::text, '-') || '/' || coalesce(push_detail, '-') || '/' || push_attempts
    when 'email' then coalesce(email_state::text, '-') || '/' || coalesce(email_detail, '-') || '/' || email_attempts
    else coalesce(whatsapp_state::text, '-') || '/' || coalesce(whatsapp_detail, '-') || '/' || whatsapp_attempts end
  from public.notifications where id = pg_temp.nid(suffix) $$;

-- ======== 1. Quiet hours: boundaries in IST (default 21:00-08:00; Chitra 22:00-07:00) ========
select is(array(select delivery.in_quiet('d1000000-0000-4000-8000-000000000001', pg_temp.ist(t))
                from unnest(array['2027-01-05 20:59:59', '2027-01-05 21:00', '2027-01-06 00:00', '2027-01-06 07:59:59',
                                  '2027-01-06 08:00']) t),
          array[false, true, true, true, false], 'default quiet hours: 21:00 inclusive to 08:00 exclusive, IST');
select is(array(select delivery.in_quiet('d1000000-0000-4000-8000-000000000003', pg_temp.ist(t))
                from unnest(array['2027-01-05 21:59', '2027-01-05 22:00', '2027-01-06 06:59', '2027-01-06 07:00']) t),
          array[false, true, true, false], 'person_settings quiet hours 22:00-07:00 are used for that person');
select is(array(select pg_temp.fmt(delivery.quiet_release('d1000000-0000-4000-8000-000000000001', pg_temp.ist(t)))
                from unnest(array['2027-01-05 21:00', '2027-01-06 03:00', '2027-01-06 12:00']) t),
          array['2027-01-06 08:00:00', '2027-01-06 08:00:00', '2027-01-06 12:00:00'],
          'release: evening -> next 08:00, early morning -> same-day 08:00, daytime unchanged');

select pg_temp.n('01', 'task_assigned', 'normal', '2027-01-05 20:59:59');
select is(pg_temp.cl_ok('2027-01-05 20:59:59'), '01:push:1', 'a normal push one second before quiet hours goes at once');
select pg_temp.n('02', 'task_assigned', 'normal', '2027-01-05 21:00');
select is(pg_temp.cl_ok('2027-01-05 21:00'), '-', 'a normal push at exactly 21:00 IST is held');
select is(pg_temp.fmt((select push_next_at from public.notifications where id = pg_temp.nid('02'))), '2027-01-06 08:00:00',
  'held until 08:00 IST');
select pg_temp.n('03', 'remark_escalation', 'critical', '2027-01-06 02:00');
select is(pg_temp.cl_ok('2027-01-06 02:00'), '03:email:1 03:push:1 03:whatsapp:1',
  'critical at 02:00 IST: push, email and WhatsApp at once (quiet hours and the push/email mutes ignored)');
select is(pg_temp.st('03', 'whatsapp'), 'sent/mock/1', 'WhatsApp (opted in, work phone) goes through the mock');
select is(pg_temp.cl_ok('2027-01-06 07:59:59'), '-', 'nothing at 07:59:59');
select is(pg_temp.cl_ok('2027-01-06 08:00'), '02:push:1', 'the held push goes at 08:00:00');

select pg_temp.n('04', 'task_assigned', 'normal', '2027-01-05 21:30', '03');
select is(pg_temp.cl_ok('2027-01-05 21:30'), '04:push:1', 'Chitra (quiet from 22:00): a push at 21:30 goes');
select pg_temp.n('05', 'task_assigned', 'normal', '2027-01-06 06:59', '03');
select is(pg_temp.cl_ok('2027-01-06 06:59'), '-', 'Chitra: held at 06:59');
select is(pg_temp.fmt((select push_next_at from public.notifications where id = pg_temp.nid('05'))), '2027-01-06 07:00:00',
  'Chitra: released at her own quiet end, 07:00');

-- ======== 2. Email delays: working minutes (normal), clock minutes (high), holidays ========
select pg_temp.n('06', 'remark_assigned', 'high', '2027-01-05 20:45');
select is(pg_temp.plan('06', 'email', '2027-01-05 20:45'), 'hold not_yet 2027-01-06 08:00:00',
  'high if_unread at 20:45: due 21:15 (clock minutes), inside quiet hours, so 08:00');
select pg_temp.n('07', 'task_assigned', 'normal', '2027-01-08 18:15', '02');
select is(pg_temp.plan('07', 'email', '2027-01-08 18:15'), 'hold not_yet 2027-01-11 09:45:00',
  'Bala (Mon-Fri), normal Friday 18:15: 15 working minutes Friday, 15 on Monday -> Mon 09:45');
select pg_temp.n('08', 'task_assigned', 'normal', '2027-01-08 18:15');
select is(pg_temp.plan('08', 'email', '2027-01-08 18:15'), 'hold not_yet 2027-01-09 09:45:00',
  'Asha (Mon-Sat): Saturday 09:45');
insert into public.holidays (day, name) values ('2027-01-09', 'QA fixture holiday');
select is(pg_temp.plan('08', 'email', '2027-01-08 18:15'), 'hold not_yet 2027-01-11 09:45:00',
  'a holiday on Saturday moves it to Monday 09:45 (work.add_working_hours)');
select pg_temp.n('09', 'task_assigned', 'normal', '2027-01-05 11:00', '03');
select is(pg_temp.plan('09', 'email', '2027-01-05 11:00') || ' / ' || pg_temp.plan('09', 'email', '2027-01-05 11:10'),
  'hold not_yet 2027-01-05 11:10:00 / send 2027-01-05 11:10:00', 'Chitra''s 10-minute delay (person_settings) is used');
select pg_temp.n('10', 'remark_overdue', 'high', '2027-01-05 23:00');
select is(pg_temp.plan('10', 'email', '2027-01-05 23:00'), 'hold not_yet 2027-01-06 08:00:00',
  'a high "now" email in quiet hours is held to 08:00 (docs/03: push and email held, except critical)');
select pg_temp.n('11', 'alert_raised', 'low', '2027-01-05 10:00');
select is(pg_temp.plan('11', 'email', '2027-01-05 10:00') || ' / ' || pg_temp.plan('11', 'whatsapp', '2027-01-05 10:00'),
  'skip digest_only / skip off', 'alert_raised low: email waits for the digest; no WhatsApp');
select pg_temp.n('12', 'alert_raised', 'critical', '2027-01-05 23:30');
select is(pg_temp.plan('12', 'email', '2027-01-05 23:30') || ' / ' || pg_temp.plan('12', 'whatsapp', '2027-01-05 23:30'),
  'send 2027-01-05 23:30:00 / skip not_opted_in', 'alert_raised critical: email at once in quiet hours; WhatsApp needs the per-kind opt-in');

-- ======== 3. Retries: 1, 4, 16 minutes, then failed with one sync_runs row ========
select pg_temp.n('13', 'remark_overdue', 'high', '2027-01-12 10:00');
select is(pg_temp.cl('2027-01-12 10:00', '13'), '13:email:1 13:push:1', 'try 1');
select is(pg_temp.rep('13', 'push', 1, '2027-01-12 10:00', true, detail => 'mock')
          + pg_temp.rep('13', 'email', 1, '2027-01-12 10:00', false, true, 'http_503'), 2, 'push sent, email retryable failure');
select is(pg_temp.st('13', 'email') || ' ' || pg_temp.fmt((select email_next_at from public.notifications where id = pg_temp.nid('13'))),
  'waiting/http_503/1 2027-01-12 10:01:00', 'waits 1 minute');
select is(pg_temp.cl('2027-01-12 10:00:59', '13') || ' | ' || pg_temp.cl('2027-01-12 10:01', '13'), '- | 13:email:2',
  'not at 10:00:59; try 2 at 10:01');
select is(pg_temp.rep('13', 'email', 2, '2027-01-12 10:01', false, true, 'timeout'), 1, 'try 2 fails');
select is(pg_temp.cl('2027-01-12 10:04:59', '13') || ' | ' || pg_temp.cl('2027-01-12 10:05', '13'), '- | 13:email:3',
  'waits 4 minutes: try 3 at 10:05');
select is(pg_temp.rep('13', 'email', 3, '2027-01-12 10:05', false, true, 'http_429'), 1, 'try 3 fails');
select is(pg_temp.cl('2027-01-12 10:20:59', '13') || ' | ' || pg_temp.cl('2027-01-12 10:21', '13'), '- | 13:email:4',
  'waits 16 minutes: try 4 at 10:21');
select is(pg_temp.rep('13', 'email', 4, '2027-01-12 10:21', false, true, 'http_503', 'gmail'), 1, 'try 4 fails');
select is(pg_temp.st('13', 'email'), 'failed/http_503/4', 'after 4 tries the email is failed, even though retry was asked');
select results_eq(
  $$ select provider::text, job, status::text, error from public.sync_runs where error like '%' || pg_temp.nid('13') || '%' $$,
  $$ values ('gmail', 'dispatch', 'failed', 'email notification e1000000-0000-4000-8000-000000000013: http_503') $$,
  'one sync_runs row: provider as reported, a short code, no address or title');
select is(pg_temp.cl('2027-01-12 11:00', '13') || ' | ' || pg_temp.cl('2027-01-13 11:00', '13'), '- | -', 'never claimed again');
select is((select email_sent_at from public.notifications where id = pg_temp.nid('13')), null, 'and never marked sent');

select pg_temp.n('14', 'remark_overdue', 'high', '2027-01-12 12:00');
select is(pg_temp.cl('2027-01-12 12:00', '14'), '14:email:1 14:push:1', 'another one');
select is(pg_temp.rep('14', 'email', 1, '2027-01-12 12:00', false, false, 'http_400'), 1, 'a permanent failure');
select is(pg_temp.st('14', 'email') || ' ' ||
          (select count(*)::text || ' ' || min(provider::text) from public.sync_runs where error like '%' || pg_temp.nid('14') || '%'),
  'failed/http_400/1 1 resend', 'fails at once, no retry; sync_runs provider falls back to resend (TODO(Q-03))');
select is(pg_temp.rep('14', 'email', 1, '2027-01-12 12:01', false, true, 'x<b>@evil.test</b> long detail with personal data'), 0,
  'a report on a failed channel changes nothing');

-- ======== 4. Push subscriptions that are gone: marked expired, never deleted, recipient only ========
select pg_temp.n('15', 'remark_overdue', 'high', '2027-01-12 13:00');
create temp table c15 as select * from delivery.claim(pg_temp.ist('2027-01-12 13:00'), 500) c where c.notification_id = pg_temp.nid('15');
select is((select jsonb_array_length(subscriptions) from c15 where channel = 'push'), 2, 'the push claim carries both of Asha''s devices');
select is((select count(*)::int from c15 where channel = 'push' and subscriptions::text ~ 'bala'), 0, 'and nobody else''s');
select is(pg_temp.rep('15', 'push', 1, '2027-01-12 13:00', true,
                      gone => '["https://fcm.googleapis.com/fcm/send/qa-asha-1", "https://fcm.googleapis.com/fcm/send/qa-bala-1"]'), 1,
  'push reported sent with one gone device (and a foreign endpoint slipped in)');
select results_eq(
  $$ select endpoint, expired_at is not null from public.push_subscriptions where endpoint like '%/qa-%' order by endpoint $$,
  $$ values ('https://fcm.googleapis.com/fcm/send/qa-asha-1', true), ('https://fcm.googleapis.com/fcm/send/qa-asha-2', false),
            ('https://fcm.googleapis.com/fcm/send/qa-bala-1', false), ('https://fcm.googleapis.com/fcm/send/qa-chitra-1', false) $$,
  'Asha''s gone device is marked expired (row kept); another person''s endpoint is untouched');
select pg_temp.n('16', 'remark_overdue', 'high', '2027-01-12 13:30');
create temp table c16 as select * from delivery.claim(pg_temp.ist('2027-01-12 13:30'), 500) c where c.notification_id = pg_temp.nid('16');
select is((select subscriptions from c16 where channel = 'push'),
  '[{"auth": "a", "p256dh": "k", "endpoint": "https://fcm.googleapis.com/fcm/send/qa-asha-2"}]'::jsonb, 'the expired device is never used again');
select is(pg_temp.rep('16', 'push', 2, '2027-01-12 13:30', true, gone => '["https://fcm.googleapis.com/fcm/send/qa-asha-2"]'), 0,
  'a report for another attempt is ignored');
select is((select expired_at from public.push_subscriptions where endpoint like '%qa-asha-2'), null, 'and expires nothing');
select is(pg_temp.rep('16', 'push', 1, '2027-01-12 13:31', false, false, 'no_device',
                      gone => '["https://fcm.googleapis.com/fcm/send/qa-asha-2"]'), 1, 'all devices gone');
select pg_temp.n('17', 'remark_overdue', 'high', '2027-01-12 14:00');
select is(pg_temp.plan('17', 'push', '2027-01-12 14:00'), 'skip no_device', 'no active device: push skipped');
select is((select count(*)::int from public.push_subscriptions where person_id = 'd1000000-0000-4000-8000-000000000001'), 2,
  'both rows still exist (G-17: expired, not deleted)');

-- ======== 5. Exactly once ========
select pg_temp.n('18', 'remark_overdue', 'high', '2027-01-12 15:00', '02');
select is(pg_temp.cl('2027-01-12 15:00', '18'), '18:email:1 18:push:1', 'claimed');
select is(pg_temp.rep('18', 'email', 1, '2027-01-12 15:00', true, detail => 'mock'), 1, 'first report applies');
select is(pg_temp.rep('18', 'email', 1, '2027-01-12 15:03', true, detail => 'mock')
          + pg_temp.rep('18', 'email', 1, '2027-01-12 15:03', false, true, 'http_503'), 0, 'repeats (ok or failure) change nothing');
select is(pg_temp.fmt((select email_sent_at from public.notifications where id = pg_temp.nid('18'))), '2027-01-12 15:00:00',
  'the first stamp is kept');
select is(pg_temp.rep('18', 'whatsapp', 1, '2027-01-12 15:00', true)
          + pg_temp.rep('18', 'whatsapp', 0, '2027-01-12 15:00', true), 0, 'a report for a channel that was never claimed is ignored');
select is((select whatsapp_sent_at from public.notifications where id = pg_temp.nid('18')), null, 'WhatsApp not stamped');
select is(pg_temp.cl('2027-01-12 15:00', '18') || ' | ' || pg_temp.cl('2027-01-12 15:06', '18') || ' | ' ||
          pg_temp.rep('18', 'push', 2, '2027-01-12 15:06', true, detail => 'mock') || ' | ' ||
          pg_temp.cl('2027-01-13 15:00', '18'), '- | 18:push:2 | 1 | -',
  'email never again; the unreported push is claimed again only after its 5-minute lease');
select pg_temp.n('19', 'remark_overdue', 'high', '2027-01-12 16:00', '02');
select is(pg_temp.cl('2027-01-12 16:00', '19'), '19:email:1 19:push:1', 'claimed');
select is(pg_temp.rep('19', 'email', 1, '2027-01-12 16:00', false, true, 'timeout')
          + pg_temp.rep('19', 'email', 1, '2027-01-12 16:00:30', true), 1, 'a late ok after the retry was scheduled is ignored');
select is(pg_temp.st('19', 'email'), 'waiting/timeout/1', 'still waiting for try 2, not marked sent');

-- ======== 6. The digest: who gets it, what it lists ========
insert into public.tasks (id, key, title, unit_id, department_id, assigned_by, assignee_id, status, due_at)
select gen_random_uuid(), 'KG-98' || lpad(g::text, 2, '0'), 'QA task ' || g, (select id from public.business_units where code = 'agency'),
       (select id from public.departments where code = 'social_media'),
       'a0000000-0000-4000-8000-000000000009', w.who::uuid,
       (case when g = 99 then 'closed' else 'in_progress' end)::public.task_status, pg_temp.ist('2027-01-04 18:30')
from (values ('d1000000-0000-4000-8000-000000000001', 10, 20), ('d1000000-0000-4000-8000-000000000001', 99, 99),
             ('d1000000-0000-4000-8000-000000000002', 30, 30), ('d1000000-0000-4000-8000-000000000004', 40, 40),
             ('d1000000-0000-4000-8000-000000000005', 50, 50)) w(who, lo, hi),
     generate_series(w.lo, w.hi) g;
insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, state)
values ('task_overdue', 'qa:resolved', 'task', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'medium',
        'QA resolved', 'fee 99999', '/tasks/KG-9810', 'resolved');
create function pg_temp.dg(at text) returns text language sql as $$
  select coalesce(string_agg(c.display_name || ':' || c.attempt, ' ' order by c.display_name), '-')
  from delivery.digest_claim(pg_temp.ist(at), 200) c where c.recipient_id::text like 'd1000000-%' $$;
select is(
  (select jsonb_agg(jsonb_build_object('k', s ->> 'key', 'count', s -> 'count', 'items', jsonb_array_length(s -> 'items')))
   from jsonb_array_elements(delivery.digest_items('d1000000-0000-4000-8000-000000000001', pg_temp.ist('2027-01-08 09:00'))) s),
  '[{"k": "tasks_overdue", "count": 11, "items": 10}]'::jsonb,
  'Asha''s digest: 11 overdue tasks (the closed one left out), 10 listed; the resolved alert is not listed');
select is(delivery.digest_title(delivery.digest_items('d1000000-0000-4000-8000-000000000001', pg_temp.ist('2027-01-08 09:00'))),
  'Your morning digest: 11 overdue tasks', 'title');
select is(pg_temp.dg('2027-01-09 09:00'), '-',
  'Saturday 9 Jan: holiday for everyone, so nobody (Bala does not work Saturdays anyway)');
select ok(x ~ 'Asha Q[.]:1' and x !~ 'Bala',
  'Saturday 16 Jan (no holiday): Asha (Mon-Sat) gets a digest, Bala (Mon-Fri, people.working_days) does not')
from (select pg_temp.dg('2027-01-16 09:00') as x) s;
select is(pg_temp.dg('2027-01-08 09:00'), 'Asha Q.:1 Bala Q.:1',
  'Friday 09:00: Asha and Bala; not Dev (never signed in), not Esha (muted the digest kind, which can be muted)');

-- ======== 7. Who may touch the delivery columns ========
select set_config('request.jwt.claims', '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok($$ update public.notifications set email_sent_at = now() where id = 'e1000000-0000-4000-8000-000000000006' $$,
  '42501', null, 'a recipient cannot stamp their own email as sent');
select throws_ok($$ update public.notifications set push_state = 'sent', push_attempts = 0 where id = 'e1000000-0000-4000-8000-000000000006' $$,
  '42501', null, 'nor change delivery state');
select throws_ok($$ select public.digest_claim(5) $$, '42501', null, 'nor claim digests');
reset role;
select set_config('request.jwt.claims', '', true);

-- ======== 8. Cron guard and the cron secret length ========
select throws_ok($$ select set_config('app.environment', 'Production', true); select private.schedule_kiganto_jobs() $$,
  '55000', null, 'app.environment must be exactly staging or production (Production refused)');
select set_config('app.environment', 'production', true);
select is(private.schedule_kiganto_jobs(), 10, 'production: 10 jobs (P1-T13 added the three alert runs, P1-T15 the daily update reminder, P1-T20 the welcome, P2-T08 the calendar sync)');
select set_config('app.environment', '', true);
select is((select count(*)::int from cron.job where jobname like 'kiganto-%' and command ~* 'http|secret|key'), 0,
  'no URL or secret in the commands');
select vault.create_secret('https://qa.functions.test/functions/v1', 'kiganto_functions_url');
select vault.create_secret(repeat('q', 31), 'kiganto_cron_secret');
select is(private.call_edge_function('dispatch'), null, 'a 31-character cron secret is refused');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_cron_secret'), repeat('q', 32));
select isnt(private.call_edge_function('dispatch'), null, 'a 32-character secret is accepted (request queued, rolled back)');

select * from finish();
rollback;
