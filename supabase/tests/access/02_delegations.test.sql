-- P1-T17: delegations (docs/02 F17; BUILD_PLAN P1-T17): who may write them, the guard, delegated reach,
-- notify() routing to the delegate (a remark assigned to the person away, alerts they own), the generic
-- line for a delegate who cannot see the record, and a delegate acting on an alert.
-- Task KG-1001 (d0000000-...-001): assignee Jai (Employee); the AM, the DMH and the TL read it; HR does not.
begin;
select plan(63);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');
create function pg_temp.p(n int) returns uuid language sql as $$ select id from users where users.n = p.n $$;

create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- An insert as that person, undone: 'ok' or the SQLSTATE.
create function pg_temp.try(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'ok';
  exception
    when sqlstate 'XT003' then res := 'ok';
    when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.ins(from_n int, to_n int, starts int, ends int, covers text default '{approvals,remarks,alerts}')
  returns text language sql as $$
  select format('insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (%L, %L, work.local_date(now()) + %s, work.local_date(now()) + %s, %L)',
                pg_temp.p(from_n), pg_temp.p(to_n), starts, ends, covers);
$$;

-- ===================================================================================================== 1
-- Who writes delegations (BUILD_PLAN P1-T17: HR again, never naming HR as the delegate; the Portal Admin never).
-- Round 2 (security H-1, M-2): approvals and alerts are handed over only by the person away, the Founder or
-- the Business Head; HR sets remarks-only cover for others, and anyone who may write a cover may end it early.
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(9, 10, 0, 5, '{remarks}')), 'ok', 'HR sets up the Team Lead''s remarks cover (TL to Employee)');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(9, 10, 0, 5)),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1: HR cannot hand over the Team Lead''s approvals (the default covers everything)');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(9, 12, 0, 5, '{approvals}')),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1 (reviewer probe 1): HR cannot give the Team Lead''s approvals to Talent');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(9, 12, 0, 5, '{alerts}')),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 M-2: nor her alerts');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(1, 12, 0, 5, '{alerts,remarks}')),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 M-2: nor the Founder''s alerts');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(2, 12, 0, 5, '{approvals}')),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1 (reviewer probe 2): HR cannot make a colleague the delegate of HR''s own approver (the Business Head)');
select is(pg_temp.val(pg_temp.p(12), $q$ select (public.can_decide_access_request('a0000000-0000-4000-8000-000000000011')
                                               or public.delegated_to_me('a0000000-0000-4000-8000-000000000002', 'approvals'))::text $q$),
  'false', 'round 2 H-1: so Talent cannot decide HR''s own access requests');
select is(pg_temp.try(pg_temp.p(1), pg_temp.ins(9, 12, 0, 5, '{approvals}')), 'ok', 'the Founder may hand over the Team Lead''s approvals');
select is(pg_temp.try(pg_temp.p(2), pg_temp.ins(9, 12, 0, 5, '{alerts}')), 'ok', 'and the Business Head her alerts');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 14, 0, 5, '{remarks}')),
  '42501: The Portal Admin never gives or takes on cover', 'round 2 M-1: nobody names the Portal Admin as a delegate, not even for remarks');
select is(pg_temp.try(pg_temp.p(1), pg_temp.ins(9, 14, 0, 5, '{approvals}')),
  '42501: The Portal Admin never gives or takes on cover', 'round 2 M-1: not even the Founder');
select is(pg_temp.try(pg_temp.p(1), pg_temp.ins(14, 10, 0, 5, '{remarks}')),
  '42501: The Portal Admin never gives or takes on cover', 'round 2 M-1: and the Portal Admin is never the person away');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(9, 11, 0, 5)),
  '42501: new row violates row-level security policy for table "delegations"', 'HR never names HR as the delegate');
select is(pg_temp.try(pg_temp.p(11), pg_temp.ins(11, 10, 0, 5)), 'ok', 'HR delegates their own work');
select is(pg_temp.try(pg_temp.p(14), pg_temp.ins(14, 10, 0, 5)),
  '42501: new row violates row-level security policy for table "delegations"', 'the Portal Admin never writes a delegation, not even their own');
select is(pg_temp.try(pg_temp.p(14), pg_temp.ins(9, 10, 0, 5)),
  '42501: new row violates row-level security policy for table "delegations"', 'nor anyone else''s');
select is(pg_temp.try(pg_temp.p(10), pg_temp.ins(9, 10, 0, 5)),
  '42501: new row violates row-level security policy for table "delegations"', 'the Employee cannot write the Team Lead''s delegation to himself');
select is(pg_temp.try(pg_temp.p(1), pg_temp.ins(9, 9, 0, 5)),
  '42501: A delegation goes from one person to another', 'nobody delegates to themself (asked of the Founder, whom the policies let write it)');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, 5, 2)),
  '22023: The last day comes on or after the first day', 'the last day is on or after the first');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, 0, 91)),
  '22023: A delegation covers at most 90 days', 'at most 90 days');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, 0, 90)),
  '22023: A delegation covers at most 90 days', '91 calendar days, both ends counted, is one too many');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, -5, -1)),
  '22023: The last day has already passed', 'a new delegation has not already ended');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, 0, 5, '{payroll}')),
  '22023: A delegation covers approvals, remarks, alerts, or some of them', 'covers only approvals, remarks and alerts');
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 10, 0, 5, '{}')),
  '22023: A delegation covers approvals, remarks, alerts, or some of them', 'covers something');
update public.people set employment_status = 'exited' where id = pg_temp.p(12);
select is(pg_temp.try(pg_temp.p(9), pg_temp.ins(9, 12, 0, 5)),
  '22023: Pick a delegate who still works here', 'the delegate still has access');
update public.people set employment_status = 'active' where id = pg_temp.p(12);

-- Delegated reach (P1-T03, unchanged): a delegation from a post holder covering approvals passes on the
-- post's department; covering remarks only, or from someone who holds no post, passes on nothing.
create function pg_temp.reaches_social(p uuid) returns text language sql as $$
  select pg_temp.val(p, $q$ select count(*) from public.departments d where d.code = 'social_media' and d.id = any (public.my_department_ids()) $q$);
$$;
select is(pg_temp.reaches_social(pg_temp.p(12)), '0', 'fixture: Talent does not reach social media');
select is(pg_temp.act(pg_temp.p(11), pg_temp.ins(9, 12, 0, 3, '{remarks}')), 'ok', 'HR sets the Team Lead''s remarks cover to Talent');
select is(pg_temp.reaches_social(pg_temp.p(12)), '0', 'remarks only: no reach passes');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set covers = '{approvals,remarks}' where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1: HR cannot add approvals to it (this pinned ''ok'' in round 1)');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set covers = '{alerts,remarks}' where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 M-2: nor alerts');
select is(pg_temp.reaches_social(pg_temp.p(12)), '0', 'round 2 H-1: so no reach passes to Talent');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set to_person_id = %L, ends_on = ends_on + 10 where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(13), pg_temp.p(9), pg_temp.p(12))),
  'ok', 'HR may still re-point and extend a remarks-only cover');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set to_person_id = %L, ends_on = ends_on - 10 where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(12), pg_temp.p(9), pg_temp.p(13))),
  'ok', '(and back)');
select is(pg_temp.act(pg_temp.p(9), format($q$ update public.delegations set covers = '{approvals,remarks}' where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  'ok', 'the Team Lead adds approvals herself');
select is(pg_temp.reaches_social(pg_temp.p(12)), '1', 'with approvals, the Team Lead''s department passes to Talent while it runs');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set to_person_id = %L where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(13), pg_temp.p(9), pg_temp.p(12))),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1 (reviewer probe 3): HR cannot re-point the Team Lead''s approvals cover');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set ends_on = ends_on + 30 where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1: nor extend it');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set covers = '{remarks}' where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  '42501: Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early', 'round 2 H-1: nor change its covers in any other way');
select is(pg_temp.act(pg_temp.p(11), format($q$ update public.delegations set ends_on = ends_on - 1 where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  'ok', 'round 2: HR may shorten it (the last day only moves earlier)');
select is(pg_temp.act(pg_temp.p(12), format($q$ select public.end_delegation(id) from public.delegations where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  '42501: You cannot end this delegation, or it has already ended', 'the delegate cannot end it');
select is(pg_temp.act(pg_temp.p(11), format($q$ select public.end_delegation(id) from public.delegations where from_person_id = %L and to_person_id = %L $q$, pg_temp.p(9), pg_temp.p(12))),
  'ok', 'round 2: HR may end it early (ending only removes power)');
select is(pg_temp.reaches_social(pg_temp.p(12)), '0', 'ended: the reach is gone at once');
select is((select ends_on = work.local_date(now()) - 1 from public.delegations where from_person_id = pg_temp.p(9) and to_person_id = pg_temp.p(12))::text,
  'true', 'ending moves the last day to yesterday');

-- ===================================================================================================== 2
-- notify(): a remark assigned to the person away reaches their delegates
-- Jai (away) delegates remarks to his Team Lead Isha (who can see KG-1001) and remarks and alerts to HR
-- (who cannot), and alerts only to Harish (the AM, who can).
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  (pg_temp.p(10), pg_temp.p(9), work.local_date(now()), work.local_date(now()) + 2, '{remarks}'),
  (pg_temp.p(10), pg_temp.p(11), work.local_date(now()), work.local_date(now()) + 2, '{remarks,alerts}'),
  (pg_temp.p(10), pg_temp.p(8), work.local_date(now()), work.local_date(now()) + 2, '{alerts}');
select is(pg_temp.act(pg_temp.p(3), $q$ select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null,
                                          'instruction', 'Please finish the T17 captions before Friday', 'a0000000-0000-4000-8000-000000000010') $q$),
  'ok', 'the DMH assigns Jai an instruction on KG-1001 while he is away');
create temp table t (id uuid) on commit drop;
insert into t select id from public.threads where record_id = 'd0000000-0000-4000-8000-000000000001' order by created_at desc limit 1;
select is((select concat_ws(' | ', kind, reason, on_behalf_of is null) from public.notifications where recipient_id = pg_temp.p(10) and thread_id = (select id from t)),
  'remark_assigned | assigned | t', 'Jai gets it (his own)');
select is((select concat_ws(' | ', n.kind, n.reason, n.on_behalf_of = pg_temp.p(10), n.thread_id = (select id from t),
                            n.title = (select j.title from public.notifications j where j.recipient_id = pg_temp.p(10) and j.thread_id = (select id from t)),
                            n.link_query = (select j.link_query from public.notifications j where j.recipient_id = pg_temp.p(10) and j.thread_id = (select id from t)))
           from public.notifications n where n.recipient_id = pg_temp.p(9) and n.on_behalf_of = pg_temp.p(10)),
  'remark_assigned | assigned | t | t | t | t',
  'the delegate who can see the task gets the same notification, on behalf of Jai');
select is((select concat_ws(' | ', n.kind, n.title, n.body, n.link_path, n.link_query is null, n.record_type is null, n.record_id is null,
                            n.thread_id is null, n.alert_id is null)
           from public.notifications n where n.recipient_id = pg_temp.p(11) and n.on_behalf_of = pg_temp.p(10)),
  'remark_assigned | Something new for Jai T., whom you cover | You are covering for Jai T., but you cannot open this record. Ask them or their manager if it needs you. | /settings/delegation | t | t | t | t | t',
  'HR, who cannot see the task, gets a generic line: no record, thread, text or link from it');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.p(8) and n.on_behalf_of is not null), 0,
  'a delegation that covers alerts only passes on no remark');
select is(pg_temp.val(pg_temp.p(11), $q$ select public.can_see_record('task', 'd0000000-0000-4000-8000-000000000001')::text $q$), 'false',
  'delegation never widens reach: HR still cannot read the task');

-- The delegate replying is the actor: no copy to themself. Jai's TL replies; Jai is told; nobody gets a
-- copy on behalf of Jai from the TL's own reply except HR (generic, so HR now has 2).
select is(pg_temp.act(pg_temp.p(9), format($q$ insert into public.thread_messages (thread_id, author_id, body) values (%L, public.current_person_id(), 'I will take this while Jai is away') $q$, (select id from t))),
  'ok', 'the delegate (TL) replies');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.p(9) and n.on_behalf_of = pg_temp.p(10)), 1,
  'the TL gets no copy of her own reply');

-- An ended delegation routes nothing.
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 1
where from_person_id = pg_temp.p(10) and to_person_id = pg_temp.p(11);
select is(pg_temp.act(pg_temp.p(3), format($q$ insert into public.thread_messages (thread_id, author_id, body) values (%L, public.current_person_id(), 'Thanks Isha') $q$, (select id from t))),
  'ok', 'the DMH replies after HR''s cover ended');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.p(11) and n.on_behalf_of = pg_temp.p(10)), 2,
  'HR gets nothing more once the delegation has ended (2: the assignment and the TL''s reply, both generic)');
update public.delegations set starts_on = work.local_date(now()), ends_on = work.local_date(now()) + 2
where from_person_id = pg_temp.p(10) and to_person_id = pg_temp.p(11);

-- ===================================================================================================== 3
-- Alerts owned by the person away route to the delegate (covers alerts)
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path)
values ('17a00000-0000-4000-8000-000000000001', 'task_overdue', 'task_overdue:t17', 'task', 'd0000000-0000-4000-8000-000000000001',
        pg_temp.p(10), 'medium', 'Task overdue: KG-1001', 'KG-1001 was due yesterday.', '/tasks/KG-1001');
select is((select alerts.tell(a, 'alert_raised', 'owner', array[pg_temp.p(10)], a.title) from public.alerts a where a.id = '17a00000-0000-4000-8000-000000000001'),
  3, 'the engine tells the owner: 3 rows (Jai, and copies for his two alert delegates)');
select is((select concat_ws(' | ', n.kind, n.title, n.alert_id = '17a00000-0000-4000-8000-000000000001', n.on_behalf_of = pg_temp.p(10))
           from public.notifications n where n.recipient_id = pg_temp.p(8) and n.kind = 'alert_raised'),
  'alert_raised | Task overdue: KG-1001 | t | t', 'the AM (who can see the task) gets the alert on behalf of Jai');
select is((select concat_ws(' | ', n.title, n.alert_id is null, n.record_id is null)
           from public.notifications n where n.recipient_id = pg_temp.p(11) and n.kind = 'alert_raised'),
  'Something new for Jai T., whom you cover | t | t', 'HR gets the generic line');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.p(9) and n.kind = 'alert_raised'), 0,
  'the TL''s delegation covers remarks only: no alert copy');

-- Acting on it: the AM may acknowledge (they cover alerts and can see the task); not hand it over, not
-- snooze it once escalated; HR (cannot see the task) may not act at all.
select is(pg_temp.act(pg_temp.p(8), $q$ select public.alert_act('17a00000-0000-4000-8000-000000000001', 'acknowledge', 'Checking with the client for Jai') $q$),
  'ok', 'the AM acknowledges the alert for Jai');
select is((select concat_ws(' | ', state, acknowledged_by = pg_temp.p(8), owner_id = pg_temp.p(10)) from public.alerts where id = '17a00000-0000-4000-8000-000000000001'),
  'acknowledged | t | t', 'acknowledged by the AM; Jai still owns it');
select is(pg_temp.act(pg_temp.p(8), $q$ select public.alert_act('17a00000-0000-4000-8000-000000000001', 'hand_over', null, null, 'a0000000-0000-4000-8000-000000000008') $q$),
  '42501: You cover this alert for its owner; only they or their manager hand it over', 'the delegate cannot hand the alert over');
update public.alerts set escalation_level = 1 where id = '17a00000-0000-4000-8000-000000000001';
select is(pg_temp.act(pg_temp.p(8), $q$ select public.alert_act('17a00000-0000-4000-8000-000000000001', 'snooze', null, now() + interval '1 day') $q$),
  '42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze', 'the delegate cannot snooze an escalated alert');
select is(pg_temp.act(pg_temp.p(11), $q$ select public.alert_act('17a00000-0000-4000-8000-000000000001', 'note', 'x') $q$),
  '42501: You cannot act on this alert', 'HR, a delegate who cannot see the task, cannot act on it');
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 1
where from_person_id = pg_temp.p(10) and to_person_id = pg_temp.p(8);
select is(pg_temp.act(pg_temp.p(8), $q$ select public.alert_act('17a00000-0000-4000-8000-000000000001', 'note', 'x') $q$),
  '42501: You cannot act on this alert', 'once the delegation ends, the AM cannot act on Jai''s alert');

select * from finish();
rollback;
