-- QA probes for P1-T12 round 3 (own cases, independent of delivery/05_round3):
--   F   nobody but the owner can forge a "system" item (no actor) or write the delivery columns, the
--       held-back marker included; public.digest_claim(p_email_live) is service_role only.
--   D4  null and malformed values in the claim's live list and in report entries never count as live or sent.
--   M2  the round 2 starvation probes (S1, S2, S2b, S3) again; the ceiling for email; criticals with an actor
--       leave the ceiling and keep their own allowance (P5-T01, M-2); system criticals skip the group rule too.
--   L6  the daily actor caps at their boundaries (push 599/600, WhatsApp 29/30).
--   L7  the 30-minute wait for critical email and WhatsApp, its exact end; one sync_runs row per channel,
--       job and hour; the digest with email off (null counts as off).
--   D5  held back until a sent digest lists it: a Friday holiday after a Thursday cap, a Monday digest with
--       email off, a retried digest, a digest never reported, an item older than a week.
-- Fixed IST times as the owner; role switches for the grant probes. Fictional fixtures, rolled back.
begin;
select plan(68);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$
  select ('e3000000-0000-4000-8000-0000000000' || s)::uuid $$;
-- People 01-16, linked, a push device each, a work phone; 13 and 14 work Mon-Fri, the rest Mon-Sat.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status,
                           auth_user_id, work_phone, working_days)
select pg_temp.p(s), 'r3q' || s || '@kigantoglobal.test', 'R3 Qa ' || s, 'R3Q ' || s, 'employee',
       (select id from public.business_units where code = 'agency'), (select id from public.departments where code = 'social_media'),
       'active', pg_temp.p(s), '+91 00000 00031',
       case when s in ('13', '14') then '{1,2,3,4,5}'::int[] else '{1,2,3,4,5,6}'::int[] end
from generate_series(1, 16) g, lpad(g::text, 2, '0') s;
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(lpad(g::text, 2, '0')), 'https://fcm.googleapis.com/fcm/send/r3q-' || g, 'k', 'a' from generate_series(1, 16) g;
insert into public.notification_preferences (person_id, kind, whatsapp)
values (pg_temp.p('03'), 'remark_escalation', true), (pg_temp.p('04'), 'remark_escalation', true),
       (pg_temp.p('03'), 'alert_raised', true);

-- mk(who, kind, prio, at, n, actor, grp): n notifications 1 s apart ending at that IST time.
create function pg_temp.mk(who text, k text, pr text, at text, cnt int default 1, actor uuid default null,
                           grp text default null) returns int language sql as $$
  with ins as (
    insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, group_key, created_at)
    select pg_temp.p(who), k, 'assigned', 'R3Q ' || k || ' ' || g, '/inbox', pr::public.notif_priority, actor, grp,
           pg_temp.ist(at) - make_interval(secs => cnt - g)
    from generate_series(1, cnt) g returning 1)
  select count(*)::int from ins $$;
-- run(at, live): claim like dispatch; report every claim ok through the strict report with the live
-- providers (web_push, resend; WhatsApp 'mock', so never stamped); returns "person:channel:n".
create function pg_temp.run(at text, live text[] default array['push', 'email', 'whatsapp']) returns text
  language plpgsql as $$
declare
  v text;
begin
  create temp table if not exists cl (notification_id uuid, channel text, attempt int, recipient_id uuid);
  delete from cl;
  insert into cl select c.notification_id, c.channel, c.attempt, c.recipient_id
    from delivery.claim(pg_temp.ist(at), 2000, live) c where c.recipient_id::text like 'e3000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true,
            'provider', case channel when 'push' then 'web_push' when 'email' then 'resend' else 'mock' end)), '[]'),
          pg_temp.ist(at), 'dispatch', true) from cl;
  select coalesce(string_agg(x, ' ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ':' || channel || ':' || count(*) x from cl group by recipient_id, channel) y;
  return v;
end $$;
create function pg_temp.states(who text, ch text) returns text language sql as $$
  select coalesce(string_agg(s || '=' || n, ' ' order by s), '-') from (
    select case ch when 'push' then coalesce(push_state::text, '-') || '/' || coalesce(push_detail, '-')
                   when 'email' then coalesce(email_state::text, '-') || '/' || coalesce(email_detail, '-')
                   else coalesce(whatsapp_state::text, '-') || '/' || coalesce(whatsapp_detail, '-') end s, count(*) n
    from public.notifications where recipient_id = pg_temp.p(who) and kind <> 'digest' group by 1) z $$;
-- it(who, kind, at, ch): state/detail of that person's notification(s) of that kind created at that IST time.
create function pg_temp.it(who text, k text, at text, ch text) returns text language sql as $$
  select coalesce(string_agg(case ch when 'push' then coalesce(push_state::text, '-') || '/' || coalesce(push_detail, '-')
                                     when 'email' then coalesce(email_state::text, '-') || '/' || coalesce(email_detail, '-')
                                     else coalesce(whatsapp_state::text, '-') || '/' || coalesce(whatsapp_detail, '-') end, ' '), 'none')
  from public.notifications where recipient_id = pg_temp.p(who) and kind = k and created_at = pg_temp.ist(at) $$;
create function pg_temp.held(who text, at text) returns text language sql as $$
  select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                   from jsonb_array_elements(delivery.digest_items(pg_temp.p(who), pg_temp.ist(at))) s
                   where s ->> 'key' = 'held_back'), 'none') $$;
-- dg(who, at, outcome, live): claim the digests due at that time; this person's is reported sent, failed
-- (not retryable), retry (retryable failure) or left unanswered (none). Returns its held_back count/listed.
create function pg_temp.dg(who text, at text, outcome text default 'sent', live boolean default true) returns text
  language plpgsql as $$
declare
  d record;
  v text := 'not claimed';
begin
  for d in select * from delivery.digest_claim(pg_temp.ist(at), 500, live) c where c.recipient_id = pg_temp.p(who) loop
    select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                     from jsonb_array_elements(d.sections) s where s ->> 'key' = 'held_back'), 'no held_back') into v;
    if outcome <> 'none' then
      perform delivery.report(jsonb_build_array(jsonb_build_object('notification_id', d.notification_id, 'channel', 'email',
                'attempt', d.attempt, 'ok', outcome = 'sent', 'retry', outcome = 'retry',
                'detail', case when outcome = 'sent' then null else 'http_500' end, 'provider', 'resend')),
              pg_temp.ist(at), 'digest', true);
    end if;
  end loop;
  return v;
end $$;
create function pg_temp.marker(who text) returns text language sql as $$
  select coalesce(string_agg(coalesce(d.group_key, '-') || '/' || coalesce(d.email_state::text, '-'), ' ' order by d.group_key), 'none')
  from public.notifications m join public.notifications d on d.id = m.held_back_digest_id
  where m.recipient_id = pg_temp.p(who) $$;

select pass('setup');

-- ======== F. forging a system item, writing delivery columns ========
insert into public.notifications (id, recipient_id, kind, reason, title, link_path, priority, actor_id, created_at)
values ('e3100000-0000-4000-8000-000000000001', pg_temp.p('01'), 'task_assigned', 'assigned', 'R3Q own', '/inbox', 'normal',
        pg_temp.p('02'), pg_temp.ist('2027-03-01 08:00'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "e3000000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
select is(public.current_person_id(), 'e3000000-0000-4000-8000-000000000001'::uuid, 'signed in as 01');
select throws_ok($$ insert into public.notifications (recipient_id, kind, reason, title, link_path, priority)
                    values ('e3000000-0000-4000-8000-000000000005', 'alert_raised', 'owner', 'forged', '/inbox', 'critical') $$, '42501', null,
  'a user cannot insert a notification (a forged system critical) for someone else');
select throws_ok($$ insert into public.notifications (recipient_id, kind, reason, title, link_path, priority)
                    values ('e3000000-0000-4000-8000-000000000001', 'alert_raised', 'owner', 'forged', '/inbox', 'critical') $$, '42501', null,
  '... nor for themself');
select throws_ok($$ select threads.notify('alert_raised', 'owner', array['e3000000-0000-4000-8000-000000000005'::uuid], null, 'forged',
                    null, '/inbox', null, 'person', 'e3000000-0000-4000-8000-000000000005'::uuid, null, null, null, 'critical') $$, '42501', null,
  'threads.notify with a null actor: refused to a user');
select throws_ok($$ update public.notifications set actor_id = null where id = 'e3100000-0000-4000-8000-000000000001' $$,
  '42501', null, 'a recipient cannot clear actor_id (making an item "system")');
select throws_ok($$ update public.notifications set priority = 'critical' where id = 'e3100000-0000-4000-8000-000000000001' $$,
  '42501', null, '... nor raise its priority');
select throws_ok($$ update public.notifications set held_back_digest_id = id where id = 'e3100000-0000-4000-8000-000000000001' $$,
  '42501', null, '... nor write held_back_digest_id');
select throws_ok($$ update public.notifications set push_detail = 'rate_limited', email_state = null
                    where id = 'e3100000-0000-4000-8000-000000000001' $$,
  '42501', null, '... nor the delivery columns');
select throws_ok($$ select * from public.digest_claim(10, false) $$, '42501', null, 'digest_claim(p_email_live) refused to a user');
select throws_ok($$ select * from delivery.digest_claim(now(), 10, false) $$, '42501', null, 'delivery.digest_claim refused to a user');
select throws_ok($$ select * from delivery.claim(now(), 10, '{}'::text[]) $$, '42501', null, 'delivery.claim refused to a user');
select throws_ok($$ select delivery.note_provider_off('push', 'dispatch', 1, 0, now()) $$, '42501', null,
  'delivery.note_provider_off refused to a user');
select lives_ok($$ update public.notifications set read_at = now() where id = 'e3100000-0000-4000-8000-000000000001' $$,
  'the granted read_at update still works');
reset role;
select set_config('request.jwt.claims', '', true);
select is(array[has_function_privilege('anon', 'public.digest_claim(int, boolean, int)', 'execute'),
                has_function_privilege('authenticated', 'public.digest_claim(int, boolean, int)', 'execute'),
                has_function_privilege('service_role', 'public.digest_claim(int, boolean, int)', 'execute'),
                has_function_privilege('service_role', 'delivery.digest_claim(timestamptz, int, boolean, int)', 'execute'),
                has_function_privilege('service_role', 'delivery.mark_held_back(uuid, uuid, timestamptz)', 'execute'),
                has_function_privilege('service_role', 'delivery.held_back(uuid, timestamptz)', 'execute'),
                has_function_privilege('service_role', 'threads.notify(text, text, uuid[], uuid, text, text, text, text, text, uuid, text, uuid, uuid, public.notif_priority, text)', 'execute')],
          array[false, false, true, false, false, false, false],
  'execute: public.digest_claim service_role only; delivery.* and threads.notify owner only');
select is((select count(*)::int from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'notifications' and grantee in ('authenticated', 'anon')
             and privilege_type = 'UPDATE'
             and column_name not in ('read_at', 'seen_at', 'done_at', 'snoozed_until')), 0,
  'no update grant on any other notifications column (held_back_digest_id, actor_id, priority, *_state); inserts are refused by the policy (above)');
select is((select string_agg(distinct p.proname, ',' order by p.proname) from pg_proc p
           where p.prosrc ~* 'insert\s+into\s+public\.notifications' and p.pronamespace::regnamespace::text not in ('pg_temp')
             and p.pronamespace::regnamespace::text !~ '^pg_temp'),
          'ask_for_hr_role,digest_claim,notify,send_update_reminders,tell,tell_decider,tell_former_leads,tell_hiring,tell_people_request', 'only nine functions insert notifications: threads.notify, delivery.digest_claim, private.send_update_reminders (P1-T15), setup.tell (P1-T20), setup.tell_decider (P1-T21 r2: the approver and their approvals delegates), private.tell_people_request (P4-T06: leave and HR requests), private.tell_hiring (P4-T07), access.tell_former_leads (P5 cover: a Team Lead who can no longer open the request HR decided) and private.ask_for_hr_role (P2-T11: the Founders, that somebody waits to become HR), all owner-only');
select ok(not has_function_privilege('authenticated', 'setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[])', 'execute')
          and not has_function_privilege('anon', 'setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[])', 'execute')
          and not has_function_privilege('service_role', 'setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[])', 'execute'),
  'setup.tell_decider (P1-T21 r2) is owner-only too');

-- ======== D4. nulls and odd values never count as live or sent (Tuesday 2 Mar 2027) ========
select pg_temp.mk('02', 'remark_overdue', 'high', '2027-03-02 10:00');
select is(pg_temp.run('2027-03-02 10:00', array[null, 'push']), '02:push:1', 'p_live {null, push}: only push is live');
select is(pg_temp.states('02', 'email'), 'provider_off/provider_off=1', 'the email is provider_off, not claimed by a null');
select pg_temp.mk('02', 'remark_overdue', 'high', '2027-03-02 10:05');
select is(pg_temp.run('2027-03-02 10:05', null::text[]) || ' ' || pg_temp.run('2027-03-02 10:06', array['PUSH', 'Email', ' push']),
  '- -', 'p_live null, or upper-case or padded names: nothing is live');
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-03-02 10:00', 1, pg_temp.p('16'));
create temp table c03 as select c.* from delivery.claim(pg_temp.ist('2027-03-02 10:00'), 500) c where c.recipient_id = pg_temp.p('03');
select is((select string_agg(channel, ',' order by channel) from c03), 'email,push,whatsapp', 'fixture: 03 claimed on all three');
select is(delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id,
            'channel', case channel when 'push' then 'Push' when 'email' then 'email ' else null end,
            'attempt', attempt, 'ok', true, 'provider', 'resend')) from c03), pg_temp.ist('2027-03-02 10:00')), 0,
  'non-strict report: channel ''Push'', ''email '' and a missing channel are not applied');
select is(delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true,
            'provider', case channel when 'push' then '["web_push"]' when 'email' then 'gmail ' else 'web_push' end))
            from c03), pg_temp.ist('2027-03-02 10:00'), 'dispatch', true), 3, 'strict report: three applied');
select is(pg_temp.states('03', 'push') || ' | ' || pg_temp.states('03', 'email') || ' | ' || pg_temp.states('03', 'whatsapp'),
  'provider_off/provider_off=1 | provider_off/provider_off=1 | provider_off/provider_off=1',
  'a provider as a JSON array, with a trailing space, or push''s on WhatsApp: provider_off, never stamped');
select pg_temp.mk('04', 'remark_overdue', 'high', '2027-03-02 10:00');
create temp table c04 as select c.* from delivery.claim(pg_temp.ist('2027-03-02 10:00'), 500) c where c.recipient_id = pg_temp.p('04');
select is(delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', null, 'provider', 'resend')) from c04), pg_temp.ist('2027-03-02 10:00'), 'dispatch', true)
          || ' ' || (select count(*)::text from public.notifications where recipient_id = pg_temp.p('04')
                     and (push_sent_at is not null or email_sent_at is not null)),
  '2 0', 'ok: null is not a success: nothing stamped');

-- ======== M2. round 2 starvation probes again (Wednesday 3 Mar) ========
-- S1: 12 raises 5 critical escalations to 01 on distinct threads (no group), then a 6th.
select pg_temp.mk('01', 'remark_escalation', 'critical', '2027-03-03 11:00', 5, pg_temp.p('12'));
select is(pg_temp.run('2027-03-03 11:00'), '01:email:5 01:push:5', 'S1: 5 from 12 go out');
select pg_temp.mk('01', 'remark_escalation', 'critical', '2027-03-03 11:02', 1, pg_temp.p('12'));
select is(pg_temp.run('2027-03-03 11:02'), '-', 'S1: the 6th from 12 is rate_limited');
-- S2: a system critical (alert_raised, no actor) 10 minutes later now goes out.
select pg_temp.mk('01', 'alert_raised', 'critical', '2027-03-03 11:10', 1, null, 'alert:r3q');
select is(pg_temp.run('2027-03-03 11:10'), '01:email:1 01:push:1', 'S2: the system critical alert goes out by push and email');
select pg_temp.mk('01', 'alert_raised', 'critical', '2027-03-03 11:12', 1, null, 'alert:r3q');
select is(pg_temp.run('2027-03-03 11:12'), '01:email:1 01:push:1', 'S2: a second one in the same group within the hour also goes (no group limit)');
select pg_temp.mk('01', 'remark_escalation', 'critical', '2027-03-03 11:14', 1, pg_temp.p('11'));
select is(pg_temp.run('2027-03-03 11:14'), '01:email:1 01:push:1', 'S1: another user''s escalation to 01 goes');
-- S2b: 12 sends 25 mentions to 02; 11 sends one.
select pg_temp.mk('02', 'decision_needed', 'high', '2027-03-03 12:00', 25, pg_temp.p('12'));
select is(pg_temp.run('2027-03-03 12:00'), '02:email:20 02:push:25', 'S2b: 12 to 02, 25 pushes, 20 emails (decision_needed: email at once)');
select pg_temp.mk('02', 'decision_needed', 'high', '2027-03-03 12:10', 1, pg_temp.p('11'));
select is(pg_temp.run('2027-03-03 12:10'), '02:email:1 02:push:1', 'S2b: 11''s email to 02 now goes (12 filled only its own share)');
-- S3: 15 sends 6 critical to each of 11 people (66): 5 per recipient.
select pg_temp.mk(lpad(g::text, 2, '0'), 'remark_escalation', 'critical', '2027-03-03 14:00', 6, pg_temp.p('15'))
from generate_series(1, 11) g;
select pg_temp.run('2027-03-03 14:00');
select is((select count(*) filter (where push_sent_at is not null) || '/' || count(*) filter (where email_sent_at is not null)
                  || '/' || count(*) filter (where push_detail = 'rate_limited' and email_detail = 'rate_limited')
           from public.notifications where actor_id = pg_temp.p('15')), '55/55/11',
  'S3: 55 pushes and 55 emails sent (5 per recipient and actor), 11 rate_limited');
-- The email ceiling (40): 07 and 08 send 20 each to 09; then 10 sends one.
select pg_temp.mk('09', 'remark_overdue', 'high', '2027-03-03 16:00', 20, pg_temp.p('07'));
select pg_temp.mk('09', 'remark_overdue', 'high', '2027-03-03 16:00', 20, pg_temp.p('08'));
select is(pg_temp.run('2027-03-03 16:00'), '09:email:40 09:push:40', 'two actors, 20 emails each: 40');
select pg_temp.mk('09', 'remark_overdue', 'high', '2027-03-03 16:05', 1, pg_temp.p('10'));
select is(pg_temp.run('2027-03-03 16:05'), '09:push:1', 'the email ceiling (40): a third actor''s email is rate_limited, its push goes');
-- A critical from an actor goes out over the ceiling (push 60), since P5-T01: 07 and 08 send 30 pushes each to 10.
select pg_temp.mk('10', 'meeting_invite', 'normal', '2027-03-03 17:00', 30, pg_temp.p('07'));
select pg_temp.mk('10', 'meeting_invite', 'normal', '2027-03-03 17:00', 30, pg_temp.p('08'));
select is(pg_temp.run('2027-03-03 17:00'), '10:push:60', 'fixture: 60 pushes to 10');
select pg_temp.mk('10', 'remark_escalation', 'critical', '2027-03-03 17:05', 1, pg_temp.p('11'));
select pg_temp.mk('10', 'alert_raised', 'critical', '2027-03-03 17:05');
select is(pg_temp.run('2027-03-03 17:05'), '10:email:2 10:push:2',
  'at the push ceiling: the system critical push goes, and a user''s critical one (its own allowance)');

-- ======== L6. daily actor caps at the boundary (Thursday 4 Mar 12:00) ========
-- 13 caused 599 pushes 2 to 22 hours ago (none in the last hour).
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, created_at,
                                  push_state, push_sent_at, push_detail, email_state, email_detail, whatsapp_state, whatsapp_detail)
select pg_temp.p('16'), 'meeting_invite', 'assigned', 'R3Q earlier', '/inbox', 'normal', pg_temp.p('13'),
       pg_temp.ist('2027-03-04 10:00') - make_interval(secs => g * 120) - interval '1 second',
       'sent', pg_temp.ist('2027-03-04 10:00') - make_interval(secs => g * 120), 'web_push', 'skipped', 'off', 'skipped', 'off'
from generate_series(0, 598) g;
select pg_temp.mk('05', 'meeting_invite', 'normal', '2027-03-04 12:00', 1, pg_temp.p('13'));
select is(pg_temp.run('2027-03-04 12:00', array['push']), '05:push:1', 'push 600th of the day: still sent');
select pg_temp.mk('06', 'meeting_invite', 'normal', '2027-03-04 12:01', 1, pg_temp.p('13'));
select is(pg_temp.run('2027-03-04 12:01', array['push']) || ' ' || pg_temp.it('06', 'meeting_invite', '2027-03-04 12:01', 'push'), '- skipped/actor_limited',
  'push 601st: actor_limited');
-- WhatsApp: 14 caused 29 WhatsApp sends 2 to 20 hours ago.
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, created_at,
                                  push_state, push_detail, email_state, email_detail, whatsapp_state, whatsapp_sent_at, whatsapp_detail)
select pg_temp.p('16'), 'remark_escalation', 'escalated', 'R3Q earlier', '/inbox', 'critical', pg_temp.p('14'),
       pg_temp.ist('2027-03-04 10:00') - make_interval(mins => g * 40) - interval '1 second', 'skipped', 'off', 'skipped', 'off',
       'sent', pg_temp.ist('2027-03-04 10:00') - make_interval(mins => g * 40), 'twilio'
from generate_series(0, 28) g;
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-03-04 12:00', 1, pg_temp.p('14'));
create temp table w1 as select c.* from delivery.claim(pg_temp.ist('2027-03-04 12:00'), 500) c
  where c.recipient_id = pg_temp.p('03') and c.channel = 'whatsapp';
select is((select count(*)::int from w1), 1, 'WhatsApp 30th of the day: claimed');
select delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
          'attempt', attempt, 'ok', true, 'detail', 'mock')) from w1), pg_temp.ist('2027-03-04 12:00'));
select pg_temp.mk('04', 'remark_escalation', 'critical', '2027-03-04 12:01', 1, pg_temp.p('14'));
select is((select count(*)::text from delivery.claim(pg_temp.ist('2027-03-04 12:01'), 500) c
           where c.recipient_id = pg_temp.p('04') and c.channel = 'whatsapp') || ' ' || pg_temp.it('04', 'remark_escalation', '2027-03-04 12:01', 'whatsapp'),
  '0 skipped/actor_limited', 'WhatsApp 31st of the day: actor_limited');

-- ======== L7. critical waits, its end, sync_runs rows (Friday 5 Mar) ========
select pg_temp.mk('07', 'alert_raised', 'critical', '2027-03-05 14:00');
select is(pg_temp.run('2027-03-05 14:00', array['push']), '07:push:1', 'email off: the critical push goes');
select is(pg_temp.it('07', 'alert_raised', '2027-03-05 14:00', 'email'), '-/provider_wait', 'the critical email waits (provider_wait)');
select is(pg_temp.run('2027-03-05 14:29:59', array['push']) || ' ' || pg_temp.it('07', 'alert_raised', '2027-03-05 14:00', 'email'),
  '- -/provider_wait', '14:29:59: still waiting');
select is(pg_temp.run('2027-03-05 14:30', array['push']) || ' ' || pg_temp.it('07', 'alert_raised', '2027-03-05 14:00', 'email'),
  '- -/provider_wait', '14:30: not looked at again until the minute set at 14:29:59 is over');
select is(pg_temp.run('2027-03-05 14:31', array['push']) || ' ' || pg_temp.it('07', 'alert_raised', '2027-03-05 14:00', 'email'),
  '- provider_off/provider_off', '14:31, past the 30 minutes: provider_off, never sent');
select pg_temp.mk('03', 'alert_raised', 'critical', '2027-03-05 15:00');
select is(pg_temp.run('2027-03-05 15:00', array['push', 'email']), '03:email:1 03:push:1', 'WhatsApp off: push and email go');
select is(pg_temp.it('03', 'alert_raised', '2027-03-05 15:00', 'whatsapp'), '-/provider_wait',
  'the opted-in critical WhatsApp waits too');
select is(pg_temp.run('2027-03-05 15:20', array['push', 'email', 'whatsapp']), '03:whatsapp:1',
  'a WhatsApp provider set inside the 30 minutes: claimed');
select pg_temp.mk('08', 'task_assigned', 'normal', '2027-03-05 16:00', 1, pg_temp.p('12'));
select is(pg_temp.run('2027-03-05 16:00', array['email']) || ' ' || pg_temp.it('08', 'task_assigned', '2027-03-05 16:00', 'push'), '- provider_off/provider_off',
  'a normal push with push off: provider_off at once (no wait)');
select is((select string_agg(s.job || ':' || s.provider || ':' || to_char(s.started_at at time zone 'Asia/Kolkata', 'HH24:MI')
                             || '-' || to_char(s.finished_at at time zone 'Asia/Kolkata', 'HH24:MI'), ' '
                             order by s.job, s.provider::text, s.started_at)
           from public.sync_runs s where s.error like 'provider_off:%'
             and s.started_at >= pg_temp.ist('2027-03-05 00:00') and s.started_at < pg_temp.ist('2027-03-06 00:00')),
  'dispatch:brevo:14:00-14:31 dispatch:web_push:16:00-16:00 dispatch:whatsapp:15:00-15:00',
  'one row per channel and job per hour: the email row of 14:00 is updated by the runs to 14:31, no second row');
select is((select count(*)::int from public.sync_runs s where s.error like 'provider_off:%'
           and (s.error ~ 'e3000000-' or s.error ~ 'R3Q' or s.error ~ 'kigantoglobal')), 0, 'the notes carry no ids, titles or addresses');

-- ======== D5. held back until a sent digest lists it (March 2027) ========
-- 13 works Mon-Fri. Thursday 11 Mar 16:00 one push capped; Friday 12 Mar a holiday.
insert into public.holidays (day, name) values ('2027-03-12', 'R3Q fixture holiday');
select pg_temp.mk('13', 'meeting_invite', 'normal', '2027-03-11 16:00', 31, pg_temp.p('09'));
select is(pg_temp.run('2027-03-11 16:00', array['push']), '13:push:30', 'Thursday: the 31st push to 13 is capped');
select is(pg_temp.dg('13', '2027-03-12 09:00') || ' ' || pg_temp.dg('13', '2027-03-13 09:00'), 'not claimed not claimed',
  'Friday (holiday) and Saturday: no digest');
select is(pg_temp.dg('13', '2027-03-15 09:00', 'sent', false) || ' ' || pg_temp.marker('13'), 'not claimed none',
  'Monday 15, email off: nothing claimed, nothing marked');
select is(pg_temp.held('13', '2027-03-15 10:00'), '1/1', 'still held back after the provider_off digest');
select is(pg_temp.dg('13', '2027-03-16 09:00'), '1/1', 'Tuesday 16, email on: listed');
select is(pg_temp.marker('13'), 'digest:2027-03-16/sent', 'marked with Tuesday''s sent digest');
select is(pg_temp.held('13', '2027-03-17 09:00'), 'none', 'Wednesday: not listed again');
-- 14 works Mon-Fri. Friday 5 Mar 15:00 capped; Monday 8 Mar digest fails once (retryable), then is sent.
select pg_temp.mk('14', 'meeting_invite', 'normal', '2027-03-05 15:00', 31, pg_temp.p('10'));
select is(pg_temp.run('2027-03-05 15:00', array['push']), '14:push:30', 'Friday: the 31st push to 14 is capped');
select is(pg_temp.dg('14', '2027-03-08 09:00', 'retry'), '1/1', 'Monday 09:00: listed; that try fails (retryable)');
select is(pg_temp.dg('14', '2027-03-08 09:02') || ' ' || pg_temp.marker('14'), '1/1 digest:2027-03-08/sent',
  'the retry lists it again and is sent: marked with Monday''s digest');
select is(pg_temp.held('14', '2027-03-09 09:00'), 'none', 'Tuesday: not listed again');
-- 16 (Mon-Sat): Wednesday 17 Mar capped; Thursday's digest claimed but never answered.
select pg_temp.mk('16', 'meeting_invite', 'normal', '2027-03-17 15:00', 31, pg_temp.p('09'));
select is(pg_temp.run('2027-03-17 15:00', array['push']), '16:push:30', 'Wednesday 17: the 31st push to 16 is capped');
select is(pg_temp.dg('16', '2027-03-18 09:00', 'none'), '1/1', 'Thursday: listed, the email is never reported');
select is(pg_temp.held('16', '2027-03-19 09:00'), '1/1', 'Friday: a digest never sent does not count, listed again');
-- 12 (Mon-Sat): a capped item 20 days old, never listed, is still listed.
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, created_at,
                                  push_state, push_detail, email_state, email_detail, whatsapp_state, whatsapp_detail)
values (pg_temp.p('12'), 'meeting_invite', 'assigned', 'R3Q old capped', '/inbox', 'normal', pg_temp.p('09'),
        pg_temp.ist('2027-02-20 15:00'), 'skipped', 'rate_limited', 'skipped', 'off', 'skipped', 'off');
select is(pg_temp.held('12', '2027-03-12 09:00'), '1/1', 'an item capped 20 days ago and never in a sent digest: listed');

select * from finish();
rollback;
