-- QA probes for P1-T12 round 2 (own cases): provider_off is final and never stamped, a strict report
-- never stamps a mock or a wrong provider, the send caps (recipient, critical allowance, actor, group),
-- capped items in the next digest as held back and never sent later, the mention cap, a digest retry
-- of a person who muted it. Fixed IST times as the owner; one dispatch_report call as service_role.
-- Fictional fixtures, rolled back; nothing reaches pg_net.
begin;
select plan(46);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.p(s text) returns uuid language sql immutable as $$
  select ('d2000000-0000-4000-8000-0000000000' || s)::uuid $$;
-- People 01-12, Mon-Sat, linked, one push device each, a work phone; 10 works Mon-Fri.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status,
                           auth_user_id, work_phone, working_days)
select pg_temp.p(s), 'r2q' || s || '@kigantoglobal.test', 'R2 Qa ' || s, 'R2 ' || s, 'employee',
       (select id from public.business_units where code = 'agency'), (select id from public.departments where code = 'social_media'),
       'active', pg_temp.p(s), '+91 00000 00010', case when s = '10' then '{1,2,3,4,5}'::int[] else '{1,2,3,4,5,6}'::int[] end
from unnest(array['01','02','03','04','05','06','07','08','09','10','11','12']) s;
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(s), 'https://fcm.googleapis.com/fcm/send/r2q-' || s, 'k', 'a'
from unnest(array['01','02','03','04','05','06','07','08','09','10','11','12']) s;
insert into public.notification_preferences (person_id, kind, whatsapp)
values (pg_temp.p('03'), 'remark_escalation', true);

-- mk(who, kind, prio, at, n, actor, grp): n notifications 1 s apart ending at that IST time.
create function pg_temp.mk(who text, k text, pr text, at text, cnt int default 1, actor uuid default null,
                           grp text default null) returns int language sql as $$
  with ins as (
    insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, group_key, created_at)
    select pg_temp.p(who), k, 'assigned', 'R2 ' || k || ' ' || g, '/tasks/KG-9701', pr::public.notif_priority, actor, grp,
           pg_temp.ist(at) - make_interval(secs => cnt - g)
    from generate_series(1, cnt) g returning 1)
  select count(*)::int from ins $$;
-- run(at, live, provider_push, provider_email): claim like dispatch, report every claim with ok=true and
-- the given provider through the strict report; returns "person:channel:n" of what was claimed.
create function pg_temp.run(at text, live text[] default array['push', 'email', 'whatsapp'],
                            pp text default 'web_push', pe text default 'resend') returns text language plpgsql as $$
declare
  v text;
begin
  create temp table if not exists cl (run_at text, notification_id uuid, channel text, attempt int, recipient_id uuid);
  delete from cl;
  insert into cl select at, c.notification_id, c.channel, c.attempt, c.recipient_id
    from delivery.claim(pg_temp.ist(at), 500, live) c where c.recipient_id::text like 'd2000000-%';
  perform delivery.report(coalesce(jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true, 'provider', case channel when 'push' then pp when 'email' then pe else 'mock' end)), '[]'),
          pg_temp.ist(at), 'dispatch', true) from cl;
  select coalesce(string_agg(x, ' ' order by x), '-') into v
  from (select right(recipient_id::text, 2) || ':' || channel || ':' || count(*) x from cl group by recipient_id, channel) y;
  return v;
end $$;
-- states(who, channel): "state/detail=count ..." for that person's notifications on a channel.
create function pg_temp.states(who text, ch text) returns text language sql as $$
  select string_agg(s || '=' || n, ' ' order by s) from (
    select coalesce(case ch when 'push' then push_state::text || '/' || coalesce(push_detail, '-')
                            when 'email' then email_state::text || '/' || coalesce(email_detail, '-')
                            else whatsapp_state::text || '/' || coalesce(whatsapp_detail, '-') end, 'none') s, count(*) n
    from public.notifications where recipient_id = pg_temp.p(who) and kind <> 'digest' group by 1) z $$;

select pass('setup');

-- ======== A. provider_off ========
select pg_temp.mk('01', 'remark_overdue', 'high', '2027-01-12 10:00');
select is(pg_temp.run('2027-01-12 10:00', array['push']), '01:push:1', 'email has no live provider: only push is claimed');
select is(pg_temp.states('01', 'email'), 'provider_off/provider_off=1', 'the due email is recorded provider_off');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('01') and email_sent_at is not null), 0,
  'and not stamped');
select is(pg_temp.run('2027-01-12 10:30') || ' | ' || pg_temp.run('2027-01-13 10:30'), '- | -',
  'switching email on later never sends it (provider_off is final)');
select pg_temp.mk('01', 'remark_overdue', 'high', '2027-01-12 11:00');
select is(pg_temp.run('2027-01-12 11:00', '{}'::text[]), '-', 'no live channel at all: nothing is claimed');
select is(pg_temp.states('01', 'push'), 'provider_off/provider_off=1 sent/web_push=1', 'push due with push off: provider_off');

select pg_temp.mk('02', 'remark_overdue', 'high', '2027-01-12 10:10');
select is(pg_temp.run('2027-01-12 10:10', pp => 'resend', pe => 'Resend'), '02:email:1 02:push:1', 'claimed');
select is(pg_temp.states('02', 'push') || ' | ' || pg_temp.states('02', 'email'),
  'provider_off/provider_off=1 | provider_off/provider_off=1',
  'strict: an email provider on push, or a provider name in the wrong case, is not a live provider');
select pg_temp.mk('02', 'remark_overdue', 'high', '2027-01-12 10:20');
select pg_temp.run('2027-01-12 10:20', pp => null, pe => 'mock');
select is(pg_temp.states('02', 'push') || ' | ' || pg_temp.states('02', 'email'),
  'provider_off/provider_off=2 | provider_off/provider_off=2', 'strict: no provider, or mock, never counts as sent');
select pg_temp.mk('02', 'remark_overdue', 'high', '2027-01-12 10:30');
select pg_temp.run('2027-01-12 10:30', pp => 'web_push', pe => 'gmail');
select is(pg_temp.states('02', 'push') || ' | ' || pg_temp.states('02', 'email'),
  'provider_off/provider_off=2 sent/web_push=1 | provider_off/provider_off=2 sent/gmail=1', 'live providers are stamped, with their name');
select pg_temp.mk('04', 'remark_overdue', 'high', '2027-01-12 10:40');
select pg_temp.run('2027-01-12 10:40', pp => 'web_push', pe => null);
select is(pg_temp.states('04', 'email'), 'provider_off/provider_off=1', 'strict: an email success with no provider is provider_off, never stamped');
select pg_temp.mk('03', 'remark_escalation', 'critical', '2027-01-12 10:00');
select is(pg_temp.run('2027-01-12 10:00'), '03:email:1 03:push:1 03:whatsapp:1', 'critical with WhatsApp opt-in: all three claimed (tests pass every channel)');
select is(pg_temp.states('03', 'whatsapp') || ' ' ||
          (select count(*)::text from public.notifications where recipient_id = pg_temp.p('03') and whatsapp_sent_at is not null),
  'provider_off/provider_off=1 0', 'a WhatsApp success is never stamped until P3 (no live WhatsApp provider)');
select is((select count(*)::int from public.sync_runs where error ~ 'd2000000-'), 0, 'provider_off writes no sync_runs failure');

-- the public RPCs (service_role, now())
insert into public.notifications (id, recipient_id, kind, reason, title, link_path, priority, created_at)
values ('d2100000-0000-4000-8000-000000000001', pg_temp.p('04'), 'remark_escalation', 'assigned', 'R2 now', '/inbox', 'critical',
        now() - interval '1 minute');
create temp table cnow as select c.* from delivery.claim(now(), 500) c where c.notification_id = 'd2100000-0000-4000-8000-000000000001';
select is((select string_agg(channel, ',' order by channel) from cnow), 'email,push', 'claimed now');
grant select on cnow to service_role;
set local role service_role;
select is(public.dispatch_report((select jsonb_agg(jsonb_build_object('notification_id', notification_id, 'channel', channel,
            'attempt', attempt, 'ok', true, 'provider', 'mock')) from cnow)), 2, 'dispatch_report as service_role: applied');
select throws_ok($$ select * from public.dispatch_claim(10) $$, '42883', null, 'the old dispatch_claim(int) is gone');
reset role;
select is((select push_state::text || ' ' || email_state::text || ' ' || (push_sent_at is null and email_sent_at is null)
           from public.notifications where id = 'd2100000-0000-4000-8000-000000000001'),
  'provider_off provider_off true', 'public.dispatch_report is strict: a mock success is provider_off, never stamped');

-- ======== B. caps ========
-- Round 3 (builder, security M-2): the recipient caps count per (recipient, actor) and items with no actor
-- use only the recipient ceiling (60 push, 40 email an hour), so the recipient-cap items below (05, 06, 10)
-- now come from one actor, 04. Expected values are unchanged.
select pg_temp.mk('05', 'task_assigned', 'normal', '2027-01-13 10:00', 32, pg_temp.p('04'));
select is(pg_temp.run('2027-01-13 10:00'), '05:push:30', 'recipient cap: 30 pushes an hour');
select is(pg_temp.states('05', 'push'), 'sent/web_push=30 skipped/rate_limited=2', 'the other 2 skipped as rate_limited');
select is(pg_temp.run('2027-01-13 10:31'), '05:email:20', 'their if_unread emails fall due: 20 an hour');
select is(pg_temp.states('05', 'email'), 'sent/resend=20 skipped/rate_limited=12', '12 emails rate_limited');
select pg_temp.mk('05', 'task_assigned', 'normal', '2027-01-13 10:40', 1, pg_temp.p('04'));
select is(pg_temp.run('2027-01-13 10:40'), '-', 'still inside the rolling hour: capped');
select pg_temp.mk('05', 'task_assigned', 'normal', '2027-01-13 11:01', 1, pg_temp.p('04'));
select is(pg_temp.run('2027-01-13 11:01'), '05:push:1', 'an hour after the burst: one more goes');
select is(pg_temp.run('2027-01-13 12:00') || ' ' ||
          (select count(*)::text from public.notifications where recipient_id = pg_temp.p('05') and push_sent_at is not null),
  '05:email:2 31', 'capped pushes never go out later (31 = 30 + the 11:01 one); only the emails of 10:40 and 11:01 follow');

select pg_temp.mk('06', 'task_assigned', 'normal', '2027-01-13 10:00', 30, pg_temp.p('04'));
select is(pg_temp.run('2027-01-13 10:00'), '06:push:30', 'person 06 at the push cap');
select pg_temp.mk('06', 'remark_escalation', 'critical', '2027-01-13 10:10', 6, pg_temp.p('04'));
select is(pg_temp.run('2027-01-13 10:10'), '06:email:5 06:push:5', 'critical has its own allowance of 5, also over the normal cap');
select is(pg_temp.states('06', 'whatsapp'), 'skipped/not_opted_in=6 skipped/off=30', 'no WhatsApp without opt-in');

select pg_temp.mk(w, 'task_assigned', 'normal', '2027-01-13 15:00', 25, pg_temp.p('12')) from unnest(array['07', '08', '09', '11', '01']) w;
select is((select string_agg(x, ' ') from (select (pg_temp.run('2027-01-13 15:00') is not null)::text x) z), 'true', 'actor burst run');
select is((select count(*)::text from public.notifications where actor_id = pg_temp.p('12') and push_detail = 'actor_limited') || ' / ' ||
          (select count(*)::text from public.notifications where actor_id = pg_temp.p('12') and push_detail = 'web_push'),
  '5 / 120', 'actor cap: 120 pushes an hour from one actor across recipients, 5 actor_limited');
select pg_temp.run('2027-01-13 15:31');   -- the 15:00 batch's if_unread emails go first
select pg_temp.mk(w, 'remark_overdue', 'high', '2027-01-13 17:00', 16, pg_temp.p('11')) from unnest(array['07', '08', '09', '01']) w;
select pg_temp.run('2027-01-13 17:00');
select is((select count(*) filter (where email_detail = 'resend') || '/' || count(*) filter (where email_detail = 'actor_limited')
                  || '/' || count(*) filter (where push_detail = 'web_push')
           from public.notifications where actor_id = pg_temp.p('11')),
  '60/4/64', 'actor email cap 60 (4 actor_limited); pushes from the same actor still all go (64 < 120)');

select pg_temp.mk('02', 'remark_reply', 'normal', '2027-01-13 10:00', 1, null, 'grp:qa');
select is(pg_temp.run('2027-01-13 10:00'), '02:push:1', 'first of a group goes');
select pg_temp.mk('02', 'remark_reply', 'normal', '2027-01-13 10:20', 1, null, 'grp:qa');
select is(pg_temp.run('2027-01-13 10:20') || ' ' || pg_temp.run('2027-01-13 11:30'), '- -',
  'a second one in the group within the hour is skipped (grouped), and never sent later');
select pg_temp.mk('02', 'remark_reply', 'normal', '2027-01-13 11:30', 1, null, 'grp:qa');
select is(pg_temp.run('2027-01-13 11:30'), '02:push:1', 'after the hour the group can send again');

-- ======== C. held back in the next digest ========
create function pg_temp.held(who text, at text) returns text language sql as $$
  select coalesce((select (s ->> 'count') || '/' || jsonb_array_length(s -> 'items')
                   from jsonb_array_elements(delivery.digest_items(pg_temp.p(who), pg_temp.ist(at))) s
                   where s ->> 'key' = 'held_back'), 'none') $$;
select is(pg_temp.held('05', '2027-01-14 09:00'), '13/10', 'Thursday 09:00: 05''s 13 capped notifications (12 emails, the 10:40 push) are held back (10 listed)');
update public.notifications set read_at = pg_temp.ist('2027-01-13 20:00')
where id = (select id from public.notifications where recipient_id = pg_temp.p('05') and email_detail = 'rate_limited' order by created_at limit 1);
select is(pg_temp.held('05', '2027-01-14 09:00'), '12/10', 'one read since: no longer listed');
select ok(delivery.digest_title(delivery.digest_items(pg_temp.p('05'), pg_temp.ist('2027-01-14 09:00'))) ~ '12 notifications held back',
  'the digest title names them');
select pg_temp.mk('10', 'task_assigned', 'normal', '2027-01-15 15:00', 31, pg_temp.p('04'));
select is(pg_temp.run('2027-01-15 15:00'), '10:push:30', 'Friday: 10 (Mon-Fri) at the push cap');
select is(pg_temp.held('10', '2027-01-18 09:00'), '1/1',
  'Monday 09:00, the next digest of a Mon-Fri person: Friday''s capped push is held back');

-- ======== D. mention cap for every role; digest retry after a mute ========
insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, status)
values ('d2200000-0000-4000-8000-000000000001', 'person', pg_temp.p('01'), 'people', 'R2', 'instruction', pg_temp.p('02'), 'open');
grant insert on public.thread_messages to service_role;
set local role service_role;
select throws_ok($$ insert into public.thread_messages (thread_id, author_id, body, mentions)
  values ('d2200000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'x',
          array(select gen_random_uuid() from generate_series(1, 21))) $$, '22023', null, '21 mentions refused as service_role');
reset role;
select lives_ok($$ insert into public.thread_messages (thread_id, author_id, body, mentions)
  values ('d2200000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'x',
          array(select id from public.people order by id limit 20) || array[null::uuid, null::uuid]) $$,
  '20 distinct plus nulls: accepted');

-- 07 has overdue work; digest claimed at 09:00, fails (retry), then 07 mutes the digest before the retry.
insert into public.tasks (key, title, unit_id, department_id, assigned_by, assignee_id, status, due_at)
values ('KG-9799', 'R2 overdue', (select id from public.business_units where code = 'agency'),
        (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000009',
        pg_temp.p('07'), 'in_progress', pg_temp.ist('2027-01-04 18:30'));
create temp table dg as select * from delivery.digest_claim(pg_temp.ist('2027-01-19 09:00'), 500) where recipient_id = pg_temp.p('07');
select is((select count(*)::int from dg), 1, 'Tuesday 19 Jan: 07''s digest claimed');
select is(delivery.report(jsonb_build_array(jsonb_build_object('notification_id', (select notification_id from dg), 'channel', 'email',
          'attempt', 1, 'ok', false, 'retry', true, 'detail', 'http_503', 'provider', 'resend')), pg_temp.ist('2027-01-19 09:00'), 'digest', true), 1,
  'try 1 fails, retry due 09:01');
insert into public.notification_preferences (person_id, kind, email) values (pg_temp.p('07'), 'digest', false);
select is((select count(*)::int from delivery.digest_claim(pg_temp.ist('2027-01-19 09:02'), 500) where recipient_id = pg_temp.p('07')), 0,
  'muted before the retry: not claimed');
select is((select email_state::text || '/' || email_detail from public.notifications where id = (select notification_id from dg)),
  'skipped/muted', 'the retry is skipped as muted');

select * from finish();
rollback;
