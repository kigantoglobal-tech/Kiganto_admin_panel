-- P1-T12 round 2: what may go out, and how much.
--   provider off (QA D1): a channel without a live provider is never claimed or stamped; due sends there
--     become provider_off for good; public.dispatch_report stamps a success only for a live provider.
--   send caps (security M-1): per recipient per channel per hour (push 30, email 20), critical items 5 of
--     their own, per actor per channel per hour (push 120, email 60), escalations grouped per thread
--     (one per thread per channel per hour), capped items listed in the next digest; at most 20
--     mentions per message (14b), for every role.
--   L-3: a person banned in Auth gets nothing; the digest lists only threads the person can still see.
-- delivery.* driven with fixed IST times as the owner; the public RPCs as service_role. Fictional
-- fixtures, all rolled back; no network (nothing here calls pg_net).
begin;
select plan(39);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$
  select ('b6000000-0000-4000-8000-0000000000' || s)::uuid $$;

-- People b6..01-14 (active, linked: auth_user_id = id, a push device each); 11 gets a real Auth user below.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                           employment_status, auth_user_id)
select pg_temp.p(s), 'cap' || s || '.fixture@kigantoglobal.test', 'Cap Fixture ' || s, 'Cap ' || s, 'employee',
       (select id from public.business_units where code = 'agency'),
       (select id from public.departments where code = 'social_media'), 'active', pg_temp.p(s)
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) s;
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(s), 'https://fcm.googleapis.com/fcm/send/cap-' || s, 'fixture-p256dh', 'fixture-auth'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) s;

-- mk(person, kind, priority, at, count, actor, thread): inserts count notifications just before that IST
-- time (1 ms apart, so a claim at that time sees them all).
create function pg_temp.mk(who text, k text, pr text, at text, cnt int default 1, actor uuid default null,
                           thr uuid default null) returns int language sql as $$
  with ins as (
    insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, thread_id, created_at)
    select pg_temp.p(who), k, 'fixture', 'Fixture ' || k, '/inbox', pr::public.notif_priority, actor, thr,
           pg_temp.ist(at) - make_interval(secs => g / 1000.0)
    from generate_series(1, cnt) g
    returning 1)
  select count(*)::int from ins $$;
-- run(at, live): one claim as dispatch would (only the b6 fixtures are reported), every claimed send
-- reported as sent by a mock; returns person:channel:count for what was claimed.
create function pg_temp.run(at text, live text[] default array['push', 'email', 'whatsapp']) returns text
  language plpgsql as $$
declare
  v_run int;
  v text;
begin
  create temp table if not exists claimed (run int, notification_id uuid, channel text, attempt int, recipient_id uuid);
  v_run := coalesce((select max(run) from claimed), 0) + 1;
  insert into claimed
    select v_run, c.notification_id, c.channel, c.attempt, c.recipient_id from delivery.claim(pg_temp.ist(at), 500, live) c
    where c.recipient_id::text like 'b6000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
                                    'attempt', attempt, 'ok', true, 'detail', 'mock')), '[]'), pg_temp.ist(at))
  from claimed where run = v_run;
  select coalesce(string_agg(x, ' ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ':' || channel || ':' || count(*) as x
        from claimed where run = v_run group by recipient_id, channel) y;
  return v;
end $$;
-- details(person, channel): detail:count over that person's notifications on that channel.
create function pg_temp.details(who text, ch text) returns text language sql as $$
  select coalesce(string_agg(d || ':' || n, ' ' order by d), '-')
  from (select coalesce(case ch when 'push' then push_state::text || '/' || coalesce(push_detail, '')
                                when 'email' then email_state::text || '/' || coalesce(email_detail, '')
                                else whatsapp_state::text || '/' || coalesce(whatsapp_detail, '') end, '-') as d,
               count(*) as n
        from public.notifications where recipient_id = pg_temp.p(who) and kind <> 'digest' group by 1) x $$;

-- ---- the numbers ---------------------------------------------------------------------------------------
select is(array[delivery.recipient_cap('push'), delivery.recipient_cap('email'), delivery.recipient_cap('whatsapp'),
                delivery.critical_allowance(), delivery.actor_cap('push'), delivery.actor_cap('email'),
                delivery.actor_cap('whatsapp')],
          array[30, 20, 5, 5, 120, 60, 10],
  'caps per hour: recipient push 30, email 20, WhatsApp 5; critical 5; actor push 120, email 60, WhatsApp 10');

-- ---- per recipient (Tuesday 5 January 2027, 11:00 IST: a working day, outside quiet hours) -----------
-- Since round 3 (security M-2) the recipient caps count per (recipient, actor), so these items come from
-- one actor, 14. Items with no actor are in 05_round3.
-- 01: 31 meeting invites (push only, normal). 02: 21 decisions needed (push and email now, high).
select pg_temp.mk('01', 'meeting_invite', 'normal', '2027-01-05 11:00', 31, pg_temp.p('14'));
select pg_temp.mk('02', 'decision_needed', 'high', '2027-01-05 11:00', 21, pg_temp.p('14'));
select is(pg_temp.run('2027-01-05 11:00'), '01:push:30 02:email:20 02:push:21',
  'one run: 30 pushes to 01 and 20 emails to 02 go out; the 31st push and the 21st email do not');
select is(pg_temp.details('01', 'push'), 'sent/mock:30 skipped/rate_limited:1', '01: the 31st push is skipped, rate_limited');
select is(pg_temp.details('02', 'email'), 'sent/mock:20 skipped/rate_limited:1', '02: the 21st email is skipped, rate_limited');
select is(pg_temp.run('2027-01-05 11:30'), '-', 'a capped item is never sent later (no burst when the hour ends)');
-- Critical items have their own allowance: 01 is over the cap, a critical push still goes out.
select pg_temp.mk('01', 'remark_escalation', 'critical', '2027-01-05 11:40', 1, pg_temp.p('14'));
select is(pg_temp.run('2027-01-05 11:40'), '01:email:1 01:push:1', 'over the cap, a critical item still goes out (its own allowance)');
-- An hour later the window has moved on.
select pg_temp.mk('01', 'meeting_invite', 'normal', '2027-01-05 12:05', 1, pg_temp.p('14'));
select is(pg_temp.run('2027-01-05 12:05'), '01:push:1', 'an hour after the burst: sends again');

-- Critical: 6 escalations from 14 (no thread) to 03 in one minute: 5 go out on each channel, the 6th does not.
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-01-05 23:00', 6, pg_temp.p('14'));
select is(pg_temp.run('2027-01-05 23:00'), '03:email:5 03:push:5', 'critical (night, quiet hours ignored): 5 per channel per hour');
select is(pg_temp.details('03', 'push'), 'sent/mock:5 skipped/rate_limited:1', '03: the 6th critical push is rate_limited');

-- ---- per actor: one person causes 125 pushes to 5 people (25 each, under their own cap) ---------------
select pg_temp.mk(s, 'meeting_invite', 'normal', '2027-01-05 14:00', 25, pg_temp.p('13'))
from unnest(array['04', '05', '06', '07', '08']) s;
select is((select sum(split_part(x, ':', 3)::int)::int
           from unnest(string_to_array(pg_temp.run('2027-01-05 14:00'), ' ')) x),
          120, 'one actor: 120 pushes in an hour, across everyone');
select is((select count(*)::int from public.notifications where actor_id = pg_temp.p('13') and push_detail = 'actor_limited'),
          5, 'the other 5 are skipped, actor_limited');
select is((select count(*)::int from public.notifications where actor_id = pg_temp.p('13') and push_sent_at is not null),
          120, 'and 120 stamped');

-- ---- escalations grouped per thread (14b) -------------------------------------------------------------
-- A thread on 01's person record, assigned to 10 (10 cannot see that record: the digest check below).
insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, status)
values ('b6100000-0000-4000-8000-000000000001', 'person', pg_temp.p('01'), 'people', 'Cap 01', 'instruction',
        pg_temp.p('10'), 'open');
-- And one that 09 reads: nothing is sent about a remark on a record its reader cannot open (P5, 20261227185000).
insert into public.threads (id, record_type, page_key, record_label, type, status)
values ('b6100000-0000-4000-8000-000000000002', 'page', 'content', 'Cap 09', 'instruction', 'open');
-- From actor 14: system critical items (no actor) are never rate-limited, not even per group (round 3).
select pg_temp.mk('09', 'remark_escalation', 'critical', '2027-01-05 15:00', 1, pg_temp.p('14'), 'b6100000-0000-4000-8000-000000000002');
select pg_temp.mk('09', 'remark_mention', 'high', '2027-01-05 15:00', 1, pg_temp.p('14'), 'b6100000-0000-4000-8000-000000000002');
select is(array(select coalesce(group_key, '-') from public.notifications where recipient_id = pg_temp.p('09') order by kind),
          array['escalation:b6100000-0000-4000-8000-000000000002', '-'],
  'an escalation gets group_key escalation:<thread>; other kinds keep theirs');
update public.notifications set read_at = pg_temp.ist('2027-01-05 15:00') where recipient_id = pg_temp.p('09') and kind = 'remark_mention';
select pg_temp.mk('09', 'remark_escalation', 'critical', '2027-01-05 15:00:30', 1, pg_temp.p('14'), 'b6100000-0000-4000-8000-000000000002');
select is(pg_temp.run('2027-01-05 15:01', array['push', 'email']), '09:email:1 09:push:1',
  'two escalations on one thread: one goes out (the newest)');
select is((select string_agg(coalesce(push_detail, '-'), ' ' order by created_at) from public.notifications
           where recipient_id = pg_temp.p('09') and kind = 'remark_escalation'),
          'grouped mock', 'the older one is grouped into it');
select pg_temp.mk('09', 'remark_escalation', 'critical', '2027-01-05 15:20', 1, pg_temp.p('14'), 'b6100000-0000-4000-8000-000000000002');
select is(pg_temp.run('2027-01-05 15:21', array['push', 'email']), '-',
  'another escalation on the thread 20 minutes later: grouped (one per thread per channel per hour)');
select pg_temp.mk('09', 'remark_escalation', 'critical', '2027-01-05 16:05', 1, pg_temp.p('14'), 'b6100000-0000-4000-8000-000000000002');
select is(pg_temp.run('2027-01-05 16:06', array['push', 'email']), '09:email:1 09:push:1', 'after the hour: one goes out again');

-- ---- provider off (QA D1) -----------------------------------------------------------------------------
select pg_temp.mk('12', 'decision_needed', 'high', '2027-01-05 11:00');
select is(pg_temp.run('2027-01-05 11:00', array['email']), '12:email:1', 'only email live: only the email is claimed');
select is(pg_temp.details('12', 'push'), 'provider_off/provider_off:1', 'the due push is provider_off');
select is((select push_sent_at from public.notifications where recipient_id = pg_temp.p('12')), null, 'and never stamped');
select is(pg_temp.run('2027-01-05 11:05'), '-', 'a provider switched on later does not send it (no burst of old messages)');

-- Strict report (what public.dispatch_report does): a success counts only from a live provider.
select pg_temp.mk('14', 'decision_needed', 'high', '2027-01-05 11:00', 2);
create temp table c14 as
  select c.notification_id, c.channel, c.attempt, row_number() over (partition by c.channel order by c.notification_id) as k
  from delivery.claim(pg_temp.ist('2027-01-05 11:00'), 500) c where c.recipient_id = pg_temp.p('14');
select is(delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true, 'detail', null,
            'provider', case when k = 1 then 'mock' when channel = 'push' then 'web_push' else 'resend' end)) from c14),
          pg_temp.ist('2027-01-05 11:00'), 'dispatch', true), 4, 'strict report: four results applied');
select is(pg_temp.details('14', 'push') || ' | ' || pg_temp.details('14', 'email'),
          'provider_off/provider_off:1 sent/web_push:1 | provider_off/provider_off:1 sent/resend:1',
  'a mock success is provider_off (never stamped); web_push and resend are sent, the detail names them');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('14')
           and (push_state = 'provider_off' and push_sent_at is not null or email_state = 'provider_off' and email_sent_at is not null)),
          0, 'provider_off rows have no *_sent_at');

-- The RPCs the functions call (service_role, now()): channels named by the caller; strict report.
insert into public.notifications (id, recipient_id, kind, reason, title, link_path, priority)
values ('b6200000-0000-4000-8000-000000000001', pg_temp.p('14'), 'remark_escalation', 'fixture', 'Fixture now', '/inbox', 'critical');
set local role service_role;
create temp table rpc as
  select notification_id, channel, attempt from public.dispatch_claim(array['email', 'bogus'], 500)
  where notification_id = 'b6200000-0000-4000-8000-000000000001';
select is((select string_agg(channel, ' ') from rpc), 'email', 'dispatch_claim(channels): only the named live channels are claimed');
select is(public.dispatch_report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true, 'detail', 'mock', 'provider', 'mock')) from rpc)), 1, 'dispatch_report applies it');
reset role;
select is((select coalesce(push_state::text, 'waiting') || '/' || push_detail || ' ' || email_state::text || ' '
                  || coalesce(email_sent_at::text, 'unstamped')
           from public.notifications where id = 'b6200000-0000-4000-8000-000000000001'),
          'waiting/provider_wait provider_off unstamped',
  'the mock email is provider_off, unstamped; the critical push (not live) waits for a provider (round 3, L-7)');

-- ---- L-3: banned in Auth, and what the digest may list ---------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at, banned_until)
values ('b6300000-0000-4000-8000-000000000011', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'pgtap-cap11.fixture@kigantoglobal.test', now(), '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
        '2099-01-01');
update public.people set auth_user_id = 'b6300000-0000-4000-8000-000000000011' where id = pg_temp.p('11');
select pg_temp.mk('11', 'remark_escalation', 'critical', '2027-01-05 11:00');
select is(pg_temp.run('2027-01-05 11:00'), '-', 'banned in Auth: nothing is claimed');
select is(pg_temp.details('11', 'push') || ' | ' || pg_temp.details('11', 'email'), 'skipped/no_access:1 | skipped/no_access:1',
  'push and email skipped, no_access');
select ok(not delivery.can_receive(pg_temp.p('11'), pg_temp.ist('2027-01-05 11:00'))
          and delivery.can_receive(pg_temp.p('11'), pg_temp.ist('2099-01-02 11:00')),
  'can_receive follows banned_until (a ban that has ended counts as lifted)');

-- 11 owns an open alert, 10 has an open thread assigned on a record 10 cannot see, 01 has a held-back push.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, state)
values ('b6400000-0000-4000-8000-000000000001', 'task_overdue', 'task_overdue:cap-fixture', 'person', pg_temp.p('11'),
        pg_temp.p('11'), 'medium', 'Cap 11', 'Fixture', '/inbox', 'open');
select ok(not threads.person_sees(pg_temp.p('10'), 'person', pg_temp.p('01'), 'people'), 'fixture: 10 cannot see 01''s person record');
select is(jsonb_array_length(delivery.digest_items(pg_temp.p('10'), pg_temp.ist('2027-01-06 09:00'))), 0,
  'the digest does not list a thread on a record the person cannot see (even assigned to them)');
create temp table dg as
  select d.recipient_id, d.sections from delivery.digest_claim(pg_temp.ist('2027-01-06 09:00'), 200) d
  where d.recipient_id::text like 'b6000000-%';
select is((select count(*)::int from dg where recipient_id = pg_temp.p('11'))
          + (select count(*)::int from public.notifications where recipient_id = pg_temp.p('11') and kind = 'digest'),
          0, 'banned in Auth: no digest, though an alert waits');
select is((select s -> 'count' from dg, jsonb_array_elements(dg.sections) s
           where dg.recipient_id = pg_temp.p('01') and s ->> 'key' = 'held_back'), '1'::jsonb,
  'the push the cap held back is listed in the next morning''s digest (held_back)');

-- ---- mentions: at most 20 per message, for every role (14b) ----------------------------------------------
select results_eq(
  $$ select tg.tgname::text collate "default", pr.proname::text collate "default", (tg.tgtype & 2) <> 0, pg_get_triggerdef(tg.oid) ~ 'INSERT OR UPDATE OF mentions'
     from pg_trigger tg join pg_proc pr on pr.oid = tg.tgfoid
     where tg.tgrelid = 'public.thread_messages'::regclass and tg.tgname = 'thread_messages_mention_cap' $$,
  $$ values ('thread_messages_mention_cap', 'cap_message_mentions', true, true) $$,
  'the mention cap: a before insert or update of mentions trigger on thread_messages (fires after the _20_guard)');
select is(array_length(array(select id from public.people order by id limit 20), 1), 20, 'fixture: 20 people to mention');
select lives_ok($$
  insert into public.thread_messages (id, thread_id, author_id, body, mentions)
  values ('b6500000-0000-4000-8000-000000000001', 'b6100000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000010',
          'Fixture: twenty', array(select id from public.people order by id limit 20)
                             || array(select id from public.people order by id limit 5)) $$,
  '20 distinct mentions (duplicates not counted): accepted, also as the owner');
select throws_ok($$
  insert into public.thread_messages (thread_id, author_id, body, mentions)
  values ('b6100000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000010', 'Fixture: too many',
          array(select gen_random_uuid() from generate_series(1, 21))) $$,
  '22023', 'A message can mention up to 20 people', '21 mentions: refused, as the owner (imports, jobs)');
select throws_ok($$
  update public.thread_messages set mentions = array(select gen_random_uuid() from generate_series(1, 21))
  where id = 'b6500000-0000-4000-8000-000000000001' $$,
  '22023', 'A message can mention up to 20 people', 'and an update cannot raise it past 20');

select * from finish();
rollback;
