-- P1-T12 round 3.
--   D4   delivery.report is null-safe: a strict success with no provider, a malformed one ('Resend', ''),
--        or no channel at all is never stamped.
--   D5   held_back lists capped unread items that no sent digest has listed, whatever their age: a Friday
--        burst reaches Monday's digest of a Mon-Fri person, and the Tuesday digest after a Monday holiday;
--        a digest that was not sent lists them again; at most 10 are listed and marked, the rest follow.
--   M-2  caps per (recipient, actor); the recipient's hourly ceiling (push 60, email 40); items with no
--        actor have a ceiling of their own, those of priority high again their own (P5-T01, M-2); system
--        critical items are never rate-limited.
--   L-6  a daily per-actor cap (push 600, email 300, WhatsApp 30 in a rolling 24 hours).
--   L-7  provider off: a sync_runs row (failed) per channel and job per hour, critical items wait 30
--        minutes for a provider set late, the digest with email off records provider_off.
-- delivery.* driven with fixed IST times as the owner. Fictional fixtures, all rolled back; no network.
begin;
select plan(89);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$
  select ('b8000000-0000-4000-8000-0000000000' || s)::uuid $$;

-- People b8..01-12, linked, a push device each, a work phone; 10 and 11 work Mon-Fri, the rest Mon-Sat.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                           employment_status, auth_user_id, work_phone, working_days)
select pg_temp.p(s), 'r3' || s || '.fixture@kigantoglobal.test', 'R3 Fixture ' || s, 'R3 ' || s, 'employee',
       (select id from public.business_units where code = 'agency'),
       (select id from public.departments where code = 'social_media'), 'active', pg_temp.p(s), '+91 00000 00030',
       case when s in ('10', '11') then '{1,2,3,4,5}'::int[] else '{1,2,3,4,5,6}'::int[] end
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) s;
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(s), 'https://fcm.googleapis.com/fcm/send/r3-' || s, 'fixture-p256dh', 'fixture-auth'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) s;
insert into public.notification_preferences (person_id, kind, whatsapp)
values (pg_temp.p('02'), 'remark_escalation', true);

-- mk(who, kind, priority, at, n, actor): n notifications just before that IST time (1 ms apart).
create function pg_temp.mk(who text, k text, pr text, at text, cnt int default 1, actor uuid default null)
  returns int language sql as $$
  with ins as (
    insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, created_at)
    select pg_temp.p(who), k, 'fixture', 'R3 ' || k, '/inbox', pr::public.notif_priority, actor,
           pg_temp.ist(at) - make_interval(secs => g / 1000.0)
    from generate_series(1, cnt) g
    returning 1)
  select count(*)::int from ins $$;
-- run(at, live): one claim as dispatch would; every claimed b8 send reported sent by a mock (not strict);
-- returns person:channel:count of what was claimed.
create function pg_temp.run(at text, live text[] default array['push', 'email', 'whatsapp']) returns text
  language plpgsql as $$
declare
  v text;
begin
  create temp table if not exists cl (notification_id uuid, channel text, attempt int, recipient_id uuid);
  delete from cl;
  insert into cl select c.notification_id, c.channel, c.attempt, c.recipient_id
    from delivery.claim(pg_temp.ist(at), 500, live) c where c.recipient_id::text like 'b8000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
                                    'attempt', attempt, 'ok', true, 'detail', 'mock')), '[]'), pg_temp.ist(at))
  from cl;
  select coalesce(string_agg(x, ' ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ':' || channel || ':' || count(*) as x
        from cl group by recipient_id, channel) y;
  return v;
end $$;
-- states(who, channel): state/detail:count over that person's notifications on that channel.
create function pg_temp.states(who text, ch text) returns text language sql as $$
  select coalesce(string_agg(d || ':' || n, ' ' order by d), '-')
  from (select case ch when 'push' then coalesce(push_state::text, '-') || '/' || coalesce(push_detail, '')
                       when 'email' then coalesce(email_state::text, '-') || '/' || coalesce(email_detail, '')
                       else coalesce(whatsapp_state::text, '-') || '/' || coalesce(whatsapp_detail, '') end as d,
               count(*) as n
        from public.notifications where recipient_id = pg_temp.p(who) and kind <> 'digest' group by 1) x $$;
-- held(who, at): "count/listed" of the held_back section of that person's digest at that time, or none.
create function pg_temp.held(who text, at text) returns text language sql as $$
  select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                   from jsonb_array_elements(delivery.digest_items(pg_temp.p(who), pg_temp.ist(at))) s
                   where s ->> 'key' = 'held_back'), 'none') $$;
-- digest(who, at, ok): claims the digests due at that time (live email), reports this person's as sent
-- (ok) or failed, through the strict report; returns the held_back "count/listed" it carried, or none.
create function pg_temp.digest(who text, at text, ok boolean default true) returns text language plpgsql as $$
declare
  d record;
  v text := 'none';
begin
  for d in select * from delivery.digest_claim(pg_temp.ist(at), 200) c where c.recipient_id = pg_temp.p(who) loop
    select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                     from jsonb_array_elements(d.sections) s where s ->> 'key' = 'held_back'), 'no held_back') into v;
    perform delivery.report(jsonb_build_array(jsonb_build_object('notification_id', d.notification_id, 'channel', 'email',
              'attempt', d.attempt, 'ok', ok, 'retry', false, 'detail', case when ok then null else 'http_400' end,
              'provider', 'resend')), pg_temp.ist(at), 'digest', true);
  end loop;
  return v;
end $$;

-- ======== the numbers ========
select is(array[delivery.recipient_cap('push'), delivery.recipient_cap('email'), delivery.recipient_cap('whatsapp'),
                delivery.critical_allowance(),
                delivery.recipient_ceiling('push'), delivery.recipient_ceiling('email'), delivery.recipient_ceiling('whatsapp'),
                delivery.actor_cap('push'), delivery.actor_cap('email'), delivery.actor_cap('whatsapp'),
                delivery.actor_daily_cap('push'), delivery.actor_daily_cap('email'), delivery.actor_daily_cap('whatsapp')],
          array[30, 20, 5, 5, 60, 40, 10, 120, 60, 10, 600, 300, 30],
  'per (recipient, actor) an hour 30/20/5, critical 5; recipient ceiling 60/40/10; actor 120/60/10 an hour, 600/300/30 a day');
select is(delivery.provider_grace(), interval '30 minutes', 'critical items wait 30 minutes for a provider');

-- ======== D4: the strict report is null-safe (Tuesday 2 Feb 2027) ========
select pg_temp.mk('01', 'decision_needed', 'high', '2027-02-02 10:00', 3);
create temp table c01 as
  select c.notification_id, c.channel, c.attempt,
         row_number() over (partition by c.channel order by c.notification_id) as k
  from delivery.claim(pg_temp.ist('2027-02-02 10:00'), 500) c where c.recipient_id = pg_temp.p('01');
select is((select count(*)::int from c01), 6, 'fixture: 3 pushes and 3 emails claimed');
select is(delivery.report((select jsonb_agg(
            case when channel = 'email' and k = 1
                   then jsonb_build_object('notification_id', notification_id, 'channel', channel, 'attempt', attempt, 'ok', true)
                 when channel = 'push' and k = 1
                   then jsonb_build_object('notification_id', notification_id, 'attempt', attempt, 'ok', true, 'provider', 'web_push')
                 else jsonb_build_object('notification_id', notification_id, 'channel', channel, 'attempt', attempt, 'ok', true,
                        'provider', case when channel = 'email' then case k when 2 then 'Resend' else 'resend' end
                                         else case k when 2 then '' else 'web_push' end end) end) from c01),
          pg_temp.ist('2027-02-02 10:00'), 'dispatch', true), 5,
  'strict report: five results applied; the one with no channel is ignored');
select is(pg_temp.states('01', 'email'), 'provider_off/provider_off:2 sent/resend:1',
  'email: no provider, and ''Resend'' (wrong case), are provider_off; resend is sent');
select is(pg_temp.states('01', 'push'), 'provider_off/provider_off:1 sending/:1 sent/web_push:1',
  'push: an empty provider is provider_off; a result with no channel changes nothing');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('01')
           and (email_state = 'provider_off' and email_sent_at is not null or push_state = 'provider_off' and push_sent_at is not null)),
          0, 'provider_off is never stamped');
-- A result with no channel must not land on another channel: 02's WhatsApp claim answered without a channel.
select pg_temp.mk('02', 'remark_escalation', 'critical', '2027-02-02 10:00');
create temp table c02 as
  select c.notification_id, c.channel, c.attempt from delivery.claim(pg_temp.ist('2027-02-02 10:00'), 500) c
  where c.recipient_id = pg_temp.p('02') and c.channel = 'whatsapp';
select is(delivery.report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'attempt', attempt,
            'ok', true, 'provider', 'web_push')) from c02), pg_temp.ist('2027-02-02 10:00'), 'dispatch', true), 0,
  'a success with no channel, whose attempt matches a WhatsApp claim: not applied');
select is((select whatsapp_state::text || ' ' || coalesce(whatsapp_sent_at::text, 'unstamped')
           from public.notifications where recipient_id = pg_temp.p('02')),
          'sending unstamped', 'the WhatsApp claim is untouched (before: it was stamped sent)');
select is(delivery.report('[{"notification_id": null, "channel": "push", "attempt": 1, "ok": true}, 7, "x", {"channel": "email"}]'::jsonb,
                          pg_temp.ist('2027-02-02 10:00'), 'dispatch', true), 0, 'malformed entries change nothing');

select is(pg_temp.run('2027-02-02 10:30'), '01:push:1 02:email:1 02:push:1 02:whatsapp:1',
  'the leases have run out: the claims left unanswered above go again (attempt 2)');

-- ======== M-2: caps per (recipient, actor); system critical never limited ========
-- The security probe: one user (12) raises 5 critical escalations to 03 within the hour, then a system
-- critical alert (no actor) to 03 still goes out by push and email.
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-02-02 11:00', 5, pg_temp.p('12'));
select is(pg_temp.run('2027-02-02 11:00'), '03:email:5 03:push:5', '5 critical escalations from 12: all out');
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-02-02 11:05', 1, pg_temp.p('12'));
select is(pg_temp.run('2027-02-02 11:05'), '-', 'a 6th from 12 within the hour: rate_limited (5 per recipient and actor)');
select pg_temp.mk('03', 'alert_raised', 'critical', '2027-02-02 11:10');
select is(pg_temp.run('2027-02-02 11:10'), '03:email:1 03:push:1',
  'then a system critical alert (no actor) to 03: push and email go out');
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-02-02 11:15', 1, pg_temp.p('11'));
select is(pg_temp.run('2027-02-02 11:15'), '03:email:1 03:push:1', 'another user''s escalation to 03 has its own allowance');
select is(pg_temp.states('03', 'push'), 'sent/mock:7 skipped/rate_limited:1', '03: only 12''s 6th push is rate_limited');
-- System critical items skip every cap: 70 at once to 07 (over the ceiling of 60) all go out.
select pg_temp.mk('07', 'alert_raised', 'critical', '2027-02-02 11:20', 70);
select is(pg_temp.run('2027-02-02 11:20'), '07:email:70 07:push:70', 'system critical: never rate-limited, not even by the ceiling');

-- Normal items (security S2b): 12 sends 25 decisions to 04; then 11 sends one.
select pg_temp.mk('04', 'decision_needed', 'high', '2027-02-02 12:00', 25, pg_temp.p('12'));
select is(pg_temp.run('2027-02-02 12:00'), '04:email:20 04:push:25', '12 to 04: 25 pushes (cap 30), 20 emails (cap 20)');
select pg_temp.mk('04', 'decision_needed', 'high', '2027-02-02 12:10', 1, pg_temp.p('11'));
select is(pg_temp.run('2027-02-02 12:10'), '04:email:1 04:push:1', '11''s email to 04 still goes: 12 filled only its own share');

-- The ceiling: 07 and 08 send 30 pushes each to 05 (60 in the hour); then 09's 12 and a system one.
select pg_temp.mk('05', 'meeting_invite', 'normal', '2027-02-02 13:00', 30, pg_temp.p('07'));
select pg_temp.mk('05', 'meeting_invite', 'normal', '2027-02-02 13:00', 30, pg_temp.p('08'));
select is(pg_temp.run('2027-02-02 13:00'), '05:push:60', 'two actors, 30 each: 60 pushes to 05');
select pg_temp.mk('05', 'meeting_invite', 'normal', '2027-02-02 13:10', 12, pg_temp.p('09'));
select pg_temp.mk('05', 'meeting_invite', 'normal', '2027-02-02 13:10');
select is(pg_temp.run('2027-02-02 13:10'), '05:push:1', 'the recipient ceiling (60 an hour): a third actor''s pushes are skipped, the system''s goes');
select is(pg_temp.states('05', 'push'), 'sent/mock:61 skipped/rate_limited:12', '12 rate_limited');
-- P5-T01, M-2: what people write never uses up what the system needs, nor another person's critical item.
select pg_temp.mk('05', 'alert_escalated', 'high', '2027-02-02 13:12');
select pg_temp.mk('05', 'remark_escalation', 'critical', '2027-02-02 13:12', 1, pg_temp.p('09'));
select is(pg_temp.run('2027-02-02 13:12'), '05:email:2 05:push:2', 'over the ceiling, a system alert of level high goes out, and a third person''s escalation');
select pg_temp.mk('05', 'alert_raised', 'critical', '2027-02-02 13:15');
select is(pg_temp.run('2027-02-02 13:15'), '05:email:1 05:push:1', 'a system critical alert still goes out over the ceiling');
-- Items with no actor are not counted per actor: 35 system pushes to 06 all go (under the ceiling).
select pg_temp.mk('06', 'meeting_invite', 'normal', '2027-02-02 13:00', 35);
select is(pg_temp.run('2027-02-02 13:00:30'), '06:push:35', 'system (no actor) normal items: only the ceiling counts (35 < 60)');

-- ======== L-6: 600 pushes and 300 emails a day per actor ========
-- Actor 06 caused 600 pushes (300 with email) between 22 and 2 hours before Wednesday 3 Feb 12:00.
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, created_at,
                                  push_state, push_sent_at, push_detail, email_state, email_sent_at, email_detail,
                                  whatsapp_state, whatsapp_detail)
select pg_temp.p(lpad((1 + g % 5)::text, 2, '0')), 'decision_needed', 'fixture', 'R3 earlier', '/inbox', 'high', pg_temp.p('06'),
       pg_temp.ist('2027-02-03 10:00') - make_interval(mins => g * 2) - interval '1 second',
       'sent', pg_temp.ist('2027-02-03 10:00') - make_interval(mins => g * 2), 'mock',
       case when g < 300 then 'sent' else 'skipped' end::public.delivery_state,
       case when g < 300 then pg_temp.ist('2027-02-03 10:00') - make_interval(mins => g * 2) end,
       case when g < 300 then 'mock' else 'off' end, 'skipped', 'off'
from generate_series(0, 599) g;
select is(delivery.recent_by('push', pg_temp.p('06'), gen_random_uuid(), pg_temp.ist('2027-02-03 12:00'), interval '24 hours'), 600,
  'fixture: 06 caused 600 pushes in the last 24 hours, none in the last hour');
select pg_temp.mk('12', 'decision_needed', 'high', '2027-02-03 12:00', 1, pg_temp.p('06'));
select is(pg_temp.run('2027-02-03 12:00'), '-', 'the 601st push and 301st email of the day: skipped');
select is(pg_temp.states('12', 'push') || ' | ' || pg_temp.states('12', 'email'),
          'skipped/actor_limited:1 | skipped/actor_limited:1', 'actor_limited on both channels');
select pg_temp.mk('12', 'decision_needed', 'high', '2027-02-04 08:01', 1, pg_temp.p('06'));
select is(pg_temp.run('2027-02-04 08:01'), '12:email:1 12:push:1', 'once the oldest have left the 24 hours: sends again');

-- ======== D5: held back until a sent digest lists it, whatever its age ========
-- At most 10 listed and marked; the rest follow in the next sent digest. 05 has 13 capped (above).
select is(pg_temp.digest('05', '2027-02-03 09:00'), '12/10', 'Wednesday 3 Feb: 05''s 12 held back, 10 listed');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('05') and held_back_digest_id is not null),
          10, 'the 10 listed are the 10 marked');
select is(pg_temp.digest('05', '2027-02-04 09:00'), '2/2', 'Thursday: the other 2');
update public.notifications set read_at = pg_temp.ist('2027-02-04 20:00')
where recipient_id = pg_temp.p('05') and push_detail = 'rate_limited';
select is(pg_temp.held('05', '2027-02-05 09:00'), 'none', 'read: never listed again');

-- 10 works Mon-Fri. Friday 5 Feb 15:00: 09 sends 31 pushes; the 31st is capped.
select pg_temp.mk('10', 'meeting_invite', 'normal', '2027-02-05 15:00', 31, pg_temp.p('09'));
select is(pg_temp.run('2027-02-05 15:00'), '10:push:30', 'Friday: 30 pushes to 10, the 31st capped');
select is(pg_temp.digest('10', '2027-02-06 09:00'), 'none', 'Saturday: 10 does not work, no digest');
select is(pg_temp.digest('10', '2027-02-08 09:00'), '1/1', 'Monday 09:00: Friday''s capped push is in the digest');
select is((select count(*)::int from public.notifications m join public.notifications d on d.id = m.held_back_digest_id
           where m.recipient_id = pg_temp.p('10') and d.kind = 'digest' and d.email_sent_at is not null), 1,
  'it is marked with Monday''s digest, which was sent');
select is(pg_temp.held('10', '2027-02-09 09:00'), 'none', 'Tuesday: listed once in a sent digest, not again');

-- 11 works Mon-Fri; Monday 15 Feb is a holiday. Friday 12 Feb 16:00: one push capped.
insert into public.holidays (day, name) values ('2027-02-15', 'R3 fixture holiday');
select pg_temp.mk('11', 'meeting_invite', 'normal', '2027-02-12 16:00', 31, pg_temp.p('09'));
select is(pg_temp.run('2027-02-12 16:00'), '11:push:30', 'Friday: the 31st push to 11 capped');
select is(pg_temp.digest('11', '2027-02-15 09:00'), 'none', 'Monday 15 Feb, a holiday: no digest');
select is(pg_temp.digest('11', '2027-02-16 09:00', false), '1/1',
  'Tuesday, the first working day after the weekend and the holiday: listed (that email then fails)');
select is(pg_temp.digest('11', '2027-02-17 09:00'), '1/1', 'Wednesday: the failed digest did not count, listed again');
select is(pg_temp.held('11', '2027-02-18 09:00'), 'none', 'Thursday: Wednesday''s digest was sent, no longer listed');
select is(pg_temp.held('11', '2027-02-16 10:00'), '1/1', 'before Wednesday''s digest was sent it still counted as not listed');

-- ======== L-7: provider off is reported, critical items wait 30 minutes ========
create function pg_temp.offrows(ch text, job text, day text) returns text language sql as $$
  select coalesce(string_agg(s.status::text || '/' || s.rows_in, ' ' order by s.started_at), '-')
  from public.sync_runs s
  where s.provider = ch::public.provider and s.job = job and s.error like 'provider_off:%'
    and (s.started_at at time zone 'Asia/Kolkata')::date = day::date $$;
select pg_temp.mk('06', 'decision_needed', 'high', '2027-02-09 14:00', 1, pg_temp.p('12'));
select is(pg_temp.run('2027-02-09 14:00', array['email']), '06:email:1', 'only email live: the email goes');
select is(pg_temp.offrows('web_push', 'dispatch', '2027-02-09'), 'failed/1', 'a failed sync_runs row for web_push: 1 due push not sent');
select ok((select error from public.sync_runs where provider = 'web_push' and error like 'provider_off:%'
           and (started_at at time zone 'Asia/Kolkata')::date = '2027-02-09') ~ 'no live provider for push',
  'its note says what is missing (no ids, titles or addresses)');
select pg_temp.mk('06', 'decision_needed', 'high', '2027-02-09 14:05', 1, pg_temp.p('12'));
select pg_temp.run('2027-02-09 14:05', array['email']);
select is(pg_temp.offrows('web_push', 'dispatch', '2027-02-09'), 'failed/2', 'the same hour: the same row, now 2');
select pg_temp.mk('06', 'decision_needed', 'high', '2027-02-09 15:10', 1, pg_temp.p('12'));
select pg_temp.run('2027-02-09 15:10', array['email']);
select is(pg_temp.offrows('web_push', 'dispatch', '2027-02-09'), 'failed/2 failed/1', 'an hour later: a new row');

-- Critical (08: no actor; 09: from 12) with push off: they wait; 08's provider is set at 14:25, 09's never.
select pg_temp.mk('08', 'remark_escalation', 'critical', '2027-02-10 14:00');
select pg_temp.mk('09', 'remark_escalation', 'critical', '2027-02-10 14:00', 1, pg_temp.p('12'));
select is(pg_temp.run('2027-02-10 14:00', array['email']), '08:email:1 09:email:1', 'push off: only the emails go');
select is(pg_temp.states('08', 'push') || ' | ' || pg_temp.states('09', 'push'), '-/provider_wait:1 | -/provider_wait:1',
  'the critical pushes wait (no state yet, detail provider_wait)');
select is(pg_temp.offrows('web_push', 'dispatch', '2027-02-10'), 'failed/0', 'a sync_runs row at once, with nothing lost yet');
select is(pg_temp.run('2027-02-10 14:20', array['email']), '-', '14:20, still off: still waiting');
select is(pg_temp.run('2027-02-10 14:25'), '08:push:1 09:push:1', '14:25, the provider is set: both pushes go out');
select pg_temp.mk('08', 'remark_escalation', 'critical', '2027-02-10 16:00');
select pg_temp.run('2027-02-10 16:00', array['email']);
select pg_temp.run('2027-02-10 16:29', array['email']);
select is(pg_temp.states('08', 'push'), '-/provider_wait:1 sent/mock:1', '16:29: still waiting');
select pg_temp.run('2027-02-10 16:31', array['email']);
select is(pg_temp.states('08', 'push'), 'provider_off/provider_off:1 sent/mock:1', 'after 30 minutes: provider_off');

-- The digest with email off: nothing claimed, the due digest recorded provider_off, a sync_runs row.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, state)
values ('b8400000-0000-4000-8000-000000000001', 'task_overdue', 'task_overdue:r3-fixture', 'person', pg_temp.p('06'),
        pg_temp.p('06'), 'medium', 'R3 06', 'Fixture', '/inbox', 'open');
select is((select count(*)::int from delivery.digest_claim(pg_temp.ist('2027-02-18 09:00'), 200, false)), 0,
  'email off: digest_claim returns nothing');
select is((select email_state::text || '/' || email_detail || '/' || email_attempts || '/' || coalesce(email_next_at::text, '-')
           from public.notifications where recipient_id = pg_temp.p('06') and kind = 'digest' and group_key = 'digest:2027-02-18'),
          'provider_off/provider_off/0/-', '06''s digest is written in-app with email provider_off');
select ok((select rows_in from public.sync_runs where job = 'digest' and error like 'provider_off:%'
           and (started_at at time zone 'Asia/Kolkata')::date = '2027-02-18') >= 1,
  'a failed sync_runs row for the digest (rows_in counts the digests not sent)');
select is((select count(*)::int from delivery.digest_claim(pg_temp.ist('2027-02-18 09:15'), 200) where recipient_id = pg_temp.p('06')), 0,
  'email on again at 09:15: that day''s digest is not sent late');

-- A bad day: 70 system items of priority normal stop at the ceiling; those of priority high have 60 of their own.
select pg_temp.mk('02', 'meeting_invite', 'normal', '2027-02-17 14:00', 70);
select is(pg_temp.run('2027-02-17 14:00'), '02:push:60', 'the system too stops at 60 in the hour');
select pg_temp.mk('02', 'alert_raised', 'high', '2027-02-17 14:05', 70);
select is(pg_temp.run('2027-02-17 14:05'), '02:push:60', 'and its high ones at 60, whatever the normal ones used');
select is(pg_temp.run('2027-02-17 14:40'), '02:email:40', 'their emails, half an hour later, at 40');
-- ======== R2-1: escalations of one rule go out as one message an hour, and none is dropped ========
-- alert(n, rule, severity) with its record; esc(who, n, at): its escalation; heard(at): what a run sends, with the titles.
create function pg_temp.a(n int) returns uuid language sql immutable as $$ select ('b8a00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.alerts (id, rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path)
select pg_temp.a(g), case when g between 101 and 102 then 'invoice_unpaid' when g between 301 and 302 then 'ad_spend_cap' else 'task_blocked' end, 'r3-' || g, 'task', pg_temp.p('01'),
       case when g between 301 and 302 then 'critical' else 'high' end::public.severity, 'R3 alert ' || g, 'x', '/tasks'
from generate_series(1, 302) g where g <= 102 or g between 201 and 230 or g > 300;
create function pg_temp.esc(who text, n int, at text) returns uuid language sql as $$
  insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, alert_id, group_key, created_at)
  values (pg_temp.p(who), 'alert_escalated', 'escalated', 'E' || n, '/tasks', 'high', pg_temp.a(n), 'alert:' || pg_temp.a(n) || ':' || at, pg_temp.ist(at)) returning id $$;
create function pg_temp.heard(at text, ok boolean default true) returns text language plpgsql as $$
declare v text;
begin
  create temp table h on commit drop as select c.* from delivery.claim(pg_temp.ist(at), 500) c where c.recipient_id::text like 'b8000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel, 'attempt', attempt, 'ok', ok, 'retry', false, 'detail', 'mock')), '[]'), pg_temp.ist(at)) from h;
  select coalesce(string_agg(x, ' | ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ' ' || string_agg(channel, '+' order by channel) || ' ' || title as x from h group by recipient_id, title) y;
  drop table h;
  return v;
end $$;

-- 102 at once: one message for each rule, with the number of the others.
select count(pg_temp.esc(w, g, '2027-02-17 15:00:0' || g % 2)) from generate_series(1, 102) g, unnest(array['08', '11']) w;
select is((select string_agg(right(recipient_id::text, 2) || ':' || channel || ':' || (title ~ '^E(101|102)\. 1 more alert of ')::text || ':' || (title ~ '^E[0-9]+\. 99 more alerts of ')::text, ' ' order by recipient_id, channel, title ~ ' 99 ')
           from (select * from delivery.claim(pg_temp.ist('2027-02-17 15:01'), 500) c where c.recipient_id::text like 'b8000000-%') c),
  '08:email:true:false 08:email:false:true 08:push:true:false 08:push:false:true 11:email:true:false 11:email:false:true 11:push:true:false 11:push:false:true', '102 escalations of two rules: one push and one email for each rule and recipient, which say how many more');
select delivery.report((select jsonb_agg(jsonb_build_object('notification_id', id, 'channel', c, 'attempt', 1, 'ok', true, 'detail', 'mock')) from public.notifications, unnest(array['push', 'email']) c where push_state = 'sending' and alert_id is not null), pg_temp.ist('2027-02-17 15:01'));
select is(pg_temp.heard('2027-02-17 15:03'), '-', 'those that were counted do not go out after it');
select is(pg_temp.states('08', 'email'), (select 'sent/mock:' || (count(*) filter (where email_state = 'sent')) || ' skipped/told_together:100' from public.notifications where recipient_id = pg_temp.p('08') and kind <> 'digest'), 'they are marked as told together');
-- Two more within the hour wait, and go out as one when it is over; one alone goes out on its own.
select pg_temp.esc('08', 201, '2027-02-17 15:10'), pg_temp.esc('08', 202, '2027-02-17 15:20'), pg_temp.esc('11', 201, '2027-02-17 15:10');
select is(pg_temp.heard('2027-02-17 15:20'), '-', 'within the hour the next ones wait');
select is((select string_agg(coalesce(push_state::text, 'open') || ' ' || to_char(push_next_at at time zone 'Asia/Kolkata', 'HH24:MI'), ' ' order by created_at) from public.notifications where recipient_id = pg_temp.p('08') and alert_id in (pg_temp.a(201), pg_temp.a(202))), 'open 15:25 open 15:25', 'they are looked at again in five minutes');
select matches(pg_temp.heard('2027-02-17 16:01'), '^08 email\+push E202\. 1 more alert of [^|]+ \| 11 email\+push E201$', 'then they go out: two as one message, one alone on its own');
select is(pg_temp.heard('2027-02-17 16:03') || pg_temp.heard('2027-02-17 18:00'), '--', 'and once only');
-- The newer one is read, done, cleared, or fails, before it went out: the older one goes out.
select pg_temp.esc('08', 203, '2027-02-18 11:00:01'), pg_temp.esc('11', 203, '2027-02-18 11:00:01'), pg_temp.esc('07', 203, '2027-02-18 11:00:01');
select pg_temp.esc('08', 204, '2027-02-18 11:00:02'), pg_temp.esc('11', 204, '2027-02-18 11:00:02');
update public.notifications set read_at = pg_temp.ist('2027-02-18 11:00:30') where recipient_id = pg_temp.p('08') and alert_id = pg_temp.a(204);
update public.notifications set done_at = pg_temp.ist('2027-02-18 11:00:30') where recipient_id = pg_temp.p('11') and alert_id = pg_temp.a(204);
select pg_temp.esc('07', 205, '2027-02-18 11:00:02');
update public.alerts set state = 'auto_resolved', resolved_at = now() where id = pg_temp.a(205);
select is(pg_temp.heard('2027-02-18 11:01'), '07 email+push E203 | 08 email+push E203 | 11 email+push E203', 'a newer one that was read, done or whose alert is over holds nothing back');
select is(pg_temp.states('07', 'push') ~ 'skipped/cleared:1', true, 'and nothing is sent about an alert that is over');
select pg_temp.esc('08', 206, '2027-02-18 13:00:01'), pg_temp.esc('08', 207, '2027-02-18 13:00:02');
select matches(pg_temp.heard('2027-02-18 13:01', false), '^08 email\+push E207\. 1 more', 'the message for two fails for good');
select is(pg_temp.heard('2027-02-18 13:03'), '08 email+push E206', 'so the one it had counted goes out');
-- At night: the newer one is read in the inbox before quiet hours end.
select pg_temp.esc('08', 208, '2027-02-18 23:00');
select set_config('t.night', pg_temp.esc('08', 209, '2027-02-18 23:10')::text, true);
select is(pg_temp.heard('2027-02-18 23:11'), '-', 'quiet hours');
update public.notifications set read_at = pg_temp.ist('2027-02-19 07:00') where id = current_setting('t.night')::uuid;
select is(pg_temp.heard('2027-02-19 08:01'), '08 email+push E208', 'in the morning the older one goes out');
-- Severity critical: each by itself, at once.
select pg_temp.esc('03', 301, '2027-02-19 11:00');
select is(pg_temp.heard('2027-02-19 11:01'), '03 email+push E301', 'a critical alert of one brand');
select pg_temp.esc('03', 302, '2027-02-19 11:10');
select is(pg_temp.heard('2027-02-19 11:11'), '03 email+push E302', 'and of the next brand ten minutes later');
-- What still waits at 09:00 is in the digest, and so is what only a number told of; the message goes out all the same.
update public.notifications set read_at = pg_temp.ist('2027-02-19 08:00') where recipient_id = pg_temp.p('12');   -- what the caps above left
select pg_temp.esc('12', 210, '2027-02-19 08:20'), pg_temp.esc('12', 211, '2027-02-19 08:30');
select matches(pg_temp.heard('2027-02-19 08:31'), '^12 email\+push E211\. 1 more', 'two at 8:30');
select pg_temp.esc('12', 212, '2027-02-19 08:40');
select is(pg_temp.heard('2027-02-19 08:41') || pg_temp.held('12', '2027-02-19 09:00'), '-2/2', 'the digest has the one that waits and the one that was only counted');
select is(pg_temp.digest('12', '2027-02-19 09:00'), '2/2', 'it is sent');
select is(pg_temp.heard('2027-02-19 09:32') || ' ' || pg_temp.held('12', '2027-02-20 09:00'), '12 email+push E212 none', 'the one that waited goes out in its turn, and the next digest has neither');
select pg_temp.esc('12', 213, '2027-02-19 10:00');
update public.notifications set read_at = pg_temp.ist('2027-02-19 10:05') where recipient_id = pg_temp.p('12') and alert_id = pg_temp.a(213);
select is(pg_temp.held('12', '2027-02-19 10:06'), 'none', 'one that was read is not in it');
select is((select count(distinct group_key)::int from public.notifications where recipient_id = pg_temp.p('08') and alert_id is not null), (select count(distinct alert_id)::int from public.notifications where recipient_id = pg_temp.p('08') and alert_id is not null), 'in the inbox each alert keeps its own line');

-- R3-1: 250 of one rule wait and a run takes 100. A critical item of somebody else goes out in the first run, and the queue
-- moves on to the newest, which speaks for all of them.
insert into public.alerts (id, rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path)
select pg_temp.a(g), 'task_blocked', 'r3-' || g, 'task', pg_temp.p('01'), 'high', 'R3 alert ' || g, 'x', '/tasks' from generate_series(401, 652) g;
create function pg_temp.dispatch(at text) returns text language plpgsql as $$
declare v text;
begin
  create temp table h on commit drop as select c.* from delivery.claim(pg_temp.ist(at), 100) c;
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel, 'attempt', attempt, 'ok', true, 'detail', 'mock')), '[]'), pg_temp.ist(at)) from h;
  select coalesce(string_agg(x, ' | ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ' ' || string_agg(channel, '+' order by channel) || ' ' || title as x from h
        where recipient_id::text like 'b8000000-%' group by recipient_id, title) y;
  drop table h;
  return v;
end $$;
select count(pg_temp.esc('08', g, '2027-02-22 11:00:0' || g % 2)) from generate_series(401, 650) g;
select pg_temp.mk('09', 'decision_needed', 'critical', '2027-02-22 11:00:30');
select is(pg_temp.dispatch('2027-02-22 11:01'), '09 email+push R3 decision_needed', '250 wait: a critical item of somebody else goes out in the first run');
select matches(pg_temp.dispatch('2027-02-22 11:02') || ' ' || pg_temp.dispatch('2027-02-22 11:03') || ' ' || pg_temp.dispatch('2027-02-22 11:04'),
  '08 email\+push E[0-9]+\. 249 more alerts of', 'and within three runs one message for all of them');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('08') and alert_id between pg_temp.a(401) and pg_temp.a(650) and push_sent_at is not null), 1, 'one push, not 250');
-- R3-3: an alert that becomes critical while its message waits does not wait for the hour.
select pg_temp.esc('08', 651, '2027-02-22 11:20');
select is(pg_temp.heard('2027-02-22 11:20'), '-', 'within the hour it waits');
update public.alerts set severity = 'critical' where id = pg_temp.a(651);
select is(pg_temp.heard('2027-02-22 11:25'), '08 email+push E651', 'five minutes later it goes out: it is critical now');

select * from finish();
rollback;
