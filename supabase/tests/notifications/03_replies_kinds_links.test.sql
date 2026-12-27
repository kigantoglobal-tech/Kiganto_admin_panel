-- P5 notify: unread replies in the morning digest (A-7), the kinds of their own that three alerts have (A-8), a handoff to a
-- department without a lead (A-9), links to the record and not to its list (S-7). Fictional fixtures, rolled back.
begin;
select plan(35);

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$
  select ('d4500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.act(who int, q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.say(thread int, who int, body text) returns text language sql as $$
  select pg_temp.act(who, format('insert into public.thread_messages (thread_id, author_id, body) values (%L, %L, %L)', pg_temp.x(thread), pg_temp.p(who), body)) $$;
create function pg_temp.ask(thread int, who int, task int, type text default 'question') returns text language sql as $$
  select pg_temp.act(who, format('insert into public.threads (id, record_type, record_id, page_key, type) values (%L, ''task'', %L, ''tasks'', %L)', pg_temp.x(thread), pg_temp.x(task), type))
      || ' ' || pg_temp.say(thread, who, 'Fixture question') $$;
-- What the dispatcher makes of the emails of these replies.
create function pg_temp.dispatch() returns void language sql as $$
  update public.notifications n set push_state = 'skipped', push_detail = 'no_device', email_state = 'skipped', whatsapp_state = 'skipped', whatsapp_detail = 'off',
         email_detail = (select o_detail from delivery.plan(n, 'email', now() + interval '1 minute'))
  where n.kind = 'remark_reply' and n.push_state is distinct from 'failed' and n.push_state is distinct from 'skipped' $$;
create function pg_temp.section(who int, k text default 'replies', at interval default '1 hour') returns text language sql as $$
  select coalesce((select (s ->> 'count') || ': ' || (select string_agg((i ->> 'label') || ' ' || split_part(i ->> 'link', '&', 1), '; ') from jsonb_array_elements(s -> 'items') i)
    from jsonb_array_elements(delivery.digest_items(pg_temp.p(who), now() + at)) s where s ->> 'key' = k), '-') $$;
-- A digest of that person that lists what there is; sent or not.
create function pg_temp.digest(who int, day text, sent boolean) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.notifications (recipient_id, kind, reason, title, link_path, group_key, priority) values (pg_temp.p(who), 'digest', 'digest', 'x', '/inbox', 'digest:' || day, 'low') returning id into v;
  perform delivery.mark_held_back(pg_temp.p(who), v, now() + interval '1 hour');
  if sent then update public.notifications set email_sent_at = now() where id = v; end if;
end $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
select pg_temp.x(v.n), 'NR-' || v.n, 'NR task ' || v.n, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', now() + interval '9 days'
from public.departments d, (values (1), (2), (3)) v(n) where d.code = 'social_media';

-- ======== A-7: replies ========
select is(pg_temp.ask(11, 9, 1), 'ok ok', 'the Team Lead asks');
select is(pg_temp.say(11, 10, 'One') || pg_temp.say(11, 10, 'Two'), 'okok', 'the owner answers twice');
select is(pg_temp.section(9), '-', 'not before the dispatcher has left them to the digest');
select pg_temp.dispatch() as _ \g /dev/null
select is((select string_agg(distinct email_detail, ',') from public.notifications where kind = 'remark_reply' and thread_id = pg_temp.x(11)), 'digest_only', 'which it does');
select is(pg_temp.section(9), '1: Jai T. replied on NR-1 · NR task 1 (2 replies) /tasks/NR-1?thread=' || pg_temp.x(11), 'one line for the remark, with a link to it');
select is(delivery.digest_title(delivery.digest_items(pg_temp.p(9), now() + interval '1 hour')) ~ '1 remark with a new reply', true, 'the title counts it');
select pg_temp.digest(9, 'nr1', false) as _ \g /dev/null
select isnt(pg_temp.section(9), '-', 'a digest that did not go out: listed again');
select pg_temp.digest(9, 'nr2', true) as _ \g /dev/null
select is(pg_temp.section(9), '-', 'one that did: not again');
select is(pg_temp.say(11, 10, 'Three'), 'ok', 'another reply');
select pg_temp.dispatch() as _ \g /dev/null
select ok(pg_temp.section(9) like '1: Jai T. replied on NR-1 · NR task 1 /tasks/%', 'is a new line, for itself');
update public.notifications set read_at = now() where thread_id = pg_temp.x(11) and recipient_id = pg_temp.p(9);
select is(pg_temp.section(9), '-', 'read: gone');
-- The person it waits for has the remark in the digest already.
select is(pg_temp.ask(12, 9, 2) || pg_temp.say(12, 9, 'And this?'), 'ok okok', 'a second question, and more to it');
select pg_temp.dispatch() as _ \g /dev/null
select is(pg_temp.section(10) || ' ' || (pg_temp.section(10, 'remarks_waiting') ~ 'NR-2'), '- true', 'not twice: it is under what waits for them');
select is(pg_temp.ask(13, 9, 3) || pg_temp.say(13, 10, 'Here'), 'ok okok', 'a third');
select pg_temp.dispatch() as _ \g /dev/null
update public.notifications set push_state = 'skipped', push_detail = 'rate_limited' where thread_id = pg_temp.x(13) and recipient_id = pg_temp.p(9);
select is(pg_temp.section(9) || ' ' || (pg_temp.section(9, 'held_back') ~ 'NR-3'), '- true', 'nor when a send cap held it back: it is there');
update public.notifications set push_detail = 'no_device' where thread_id = pg_temp.x(13) and recipient_id = pg_temp.p(9);
select isnt(pg_temp.section(9), '-', 'otherwise it is a reply');
update public.thread_participants set muted = true where thread_id = pg_temp.x(13) and person_id = pg_temp.p(9);
select is(pg_temp.section(9), '-', 'a muted remark: not');
update public.thread_participants set muted = false where thread_id = pg_temp.x(13) and person_id = pg_temp.p(9);
select is(pg_temp.section(9, at => '32 days'), '-', 'nor after a month');
update public.people set auth_user_id = null where id = pg_temp.p(9);
select is(pg_temp.section(9), '-', 'nor to somebody who cannot open the record now');
update public.people set auth_user_id = id where id = pg_temp.p(9);
select ok(not has_function_privilege('authenticated', 'delivery.unread_replies(uuid, timestamptz)', 'execute'), 'nobody signed in calls it');

-- ======== A-8: a kind of their own ========
create function pg_temp.tell(rule text, sev text) returns text language sql as $$
  with a as (insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path)
             values (rule, 'nr:' || rule || sev, 'task', pg_temp.x(1), pg_temp.p(10), sev::public.severity, 'NR alert', 'x', '/tasks/NR-1') returning *)
  select alerts.tell(a.*::public.alerts, 'alert_raised', 'owner', array[pg_temp.p(10)], a.title)::text from a $$;
create temp table kinds as
  select r.rule, r.sev, null::text as said from (values ('remark_overdue', 'medium'), ('meeting_conflict', 'high'), ('call_unclaimed', 'high'), ('task_overdue', 'medium'), ('remark_overdue', 'critical')) r(rule, sev);
do $$
declare r record;
begin
  for r in select * from kinds loop
    perform pg_temp.tell(r.rule, r.sev);
    update kinds k set said = (select n.kind || ' ' || n.priority from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = 'nr:' || r.rule || r.sev)
    where k.rule = r.rule and k.sev = r.sev;
  end loop;
end $$;
select is((select said from kinds where rule = 'remark_overdue' and sev = 'medium'), 'remark_overdue high', 'a late remark is told as that, at its priority');
select is((select email from delivery.kind_channels() where kind = 'remark_overdue'), 'now', 'so it is emailed at once');
select is((select said from kinds where rule = 'meeting_conflict'), 'meeting_conflict high', 'a double booking');
select is((select said from kinds where rule = 'call_unclaimed'), 'call_claim_needed high', 'a call without an owner');
select is((select said from kinds where rule = 'task_overdue'), 'alert_raised normal', 'every other alert as before');
select is((select said from kinds where sev = 'critical'), 'alert_raised critical', 'also one set to critical, which WhatsApp gets too');
select is(array(select access.cover_of(k) from unnest(array['remark_overdue', 'meeting_conflict', 'call_claim_needed', 'remark_reply']) with ordinality u(k, n) order by n),
  array['alerts', 'alerts', 'alerts', 'remarks'], 'they go to who covers the alerts');

-- ======== A-9: a handoff to a department without a lead ========
create function pg_temp.owner() returns text language sql as $$
  select coalesce((select right(h.owner_id::text, 2) || h.detail from alerts.rule_handoff_not_accepted(now()) h where h.record_id = pg_temp.x(21)), '-') $$;
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, created_at)
select pg_temp.x(21), f.id, t.id, pg_temp.p(5), current_date - 1, 'requested', now() - interval '9 days'
from public.departments f, public.departments t where f.code = 'sales' and t.code = 'social_media';
select ok(pg_temp.owner() ~ '^09.*not yet accepted by Isha T\.$', 'the lead, as before');
update public.departments set lead_person_id = null where code = 'social_media';
select ok(pg_temp.owner() ~ '^03.*Social media has no lead who could accept it$', 'no lead: the head of the unit, and the alert says why');
update public.departments set lead_person_id = pg_temp.p(9) where code = 'social_media';
update public.people set exit_on = current_date - 2 where id = pg_temp.p(9);
select ok(pg_temp.owner() ~ '^03', 'a lead who has left: the same');
update public.business_units set head_person_id = null where code = 'agency';
select ok(pg_temp.owner() ~ '^04', 'no head either: the Operations Head');
update public.people set exit_on = current_date - 2 where id = pg_temp.p(4);
select ok(pg_temp.owner() ~ '^02', 'nor one of those: the Business Head');
update public.people set exit_on = null where id in (pg_temp.p(4), pg_temp.p(9));

-- ======== S-7: links ========
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id) values (pg_temp.x(31), 'internal', 'NR meeting', now(), now() + interval '1 hour', pg_temp.p(9));
insert into public.decisions (id, title, owner_id, decider_id, required_by) values (pg_temp.x(32), 'NR decision', pg_temp.p(4), pg_temp.p(2), current_date);
insert into public.blockers (id, impact, raised_by) values (pg_temp.x(33), 'NR', pg_temp.p(10));
select is(array(select (kpi.record_card(k, pg_temp.x(i))).path from (values ('meeting', 31), ('decision', 32), ('blocker', 33), ('handoff', 21)) v(k, i) order by i desc),
  array['/blockers/' || pg_temp.x(33), '/decisions/' || pg_temp.x(32), '/calendar/' || pg_temp.x(31), '/handoffs/' || pg_temp.x(21)], 'a KPI''s records lead to the record');
select is((threads.record_facts('meeting', pg_temp.x(31), 'calendar', null)).o_link_path, '/calendar/' || pg_temp.x(31), 'a message about a remark: the meeting');
insert into public.brands (id, name, slug, status, account_manager_id) values (pg_temp.x(40), 'NR Client', 'nr-client', 'active', pg_temp.p(8));
insert into public.ad_accounts (id, brand_id, platform, external_id) values (pg_temp.x(41), pg_temp.x(40), 'meta', '4500000001');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id) values (pg_temp.x(42), pg_temp.x(40), 'post', 'NR post', now() + interval '5 days', pg_temp.p(10));
insert into public.studio_items (id, brand_id, type, title, due_on, owner_id) select pg_temp.x(43), pg_temp.x(40), (enum_range(null::public.studio_type))[1], 'NR shoot', current_date + 5, pg_temp.p(10);
insert into public.invoices (id, brand_id, kind, number, amount, period_month) values (pg_temp.x(44), pg_temp.x(40), (enum_range(null::public.invoice_kind))[1], 'NR-INV', 100, date_trunc('month', current_date)::date);
select is(array(select (threads.record_facts(k, pg_temp.x(i), 'x', null)).o_link_path from (values ('ad_account', 41), ('content_item', 42), ('studio_item', 43), ('invoice', 44)) v(k, i) order by i),
  array['/agency/ads/' || pg_temp.x(41), '/agency/content/' || pg_temp.x(42), '/studio/' || pg_temp.x(43), '/billing/' || pg_temp.x(44)], 'the ad account, the post, the Studio item, the invoice');

select * from finish();
rollback;
