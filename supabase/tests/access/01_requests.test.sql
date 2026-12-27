-- P1-T17: access requests and grants (docs/02 F17; docs/04 §1, §7). Jai (Employee, social media) asks for
-- Sample Skincare, which he cannot see; his Team Lead Isha decides. Routing, who sees what, limits,
-- self-approval, the grant and its read-time expiry, revoke, withdraw, decline, audit, the alert owner,
-- and that grants never reach people_private, people_costs or the HR tables.
begin;
select plan(91);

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
grant select on users to authenticated;
create function pg_temp.p(n int) returns uuid language sql as $$ select id from users where users.n = p.n $$;

-- One statement as that person, kept: 'ok', or the SQLSTATE and message.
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
-- One value read as that person (kept).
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
-- The same count for each of the 14 people, as 'founder 1 | bh 0 | ...'.
create function pg_temp.matrix(q text) returns text language plpgsql as $$
declare
  u record;
  out text[] := '{}';
begin
  for u in select * from users order by n loop
    out := out || (u.who || ' ' || pg_temp.val(u.id, 'select count(*) from (' || q || ') x'));
  end loop;
  return array_to_string(out, ' | ');
end $$;

-- Fixtures: a project nobody but its owner (the DMH) is in, and the people's counts on the HR-only tables
-- before any grant (for the "grants never widen" checks).
insert into public.projects (id, code, unit_id, name, kind, owner_id)
select '17000000-0000-4000-8000-000000000001', 'PRJ-T17', u.id, 'T17 internal tool', 'internal',
       'a0000000-0000-4000-8000-000000000003'
from public.business_units u where u.code = 'agency';
create temp table hr_before (t text primary key, n text) on commit drop;
insert into hr_before
select t, pg_temp.val(pg_temp.p(10), format('select count(*) from public.%I', t))
from unnest(array['people_private', 'people_costs', 'hr_requests', 'leave_requests', 'performance_reviews']) t;

-- ===================================================================================================== 1
-- Request
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.brands where slug = 'sample-skincare' $q$), '0',
  'fixture: Jai cannot see Sample Skincare');
select is(pg_temp.val(pg_temp.p(10), $q$ select concat_ws(' ', label, has_access, pending_request_id is null, approver_name, open_requests)
                                           from public.access_target('brand', 'sample-skincare') $q$),
  'sample-skincare f t Isha T. 0',
  'access_target: the no-access panel gets only the slug Jai opened (never the name, P1-T10 Q5), no access, and the approver (his Team Lead)');
select is(pg_temp.val(pg_temp.p(10), $q$ select concat_ws(' ', label, has_access, scope_id is null, pending_request_id is null, approver_name, open_requests)
                                           from public.access_target('brand', 'no-such-brand') $q$),
  'no-such-brand f t t Isha T. 0',
  'round 2 L-3: an unknown slug gets the same row as one Jai cannot see (no id, the reference, no access)');
select is(pg_temp.val(pg_temp.p(10), $q$ select ((select row(scope_type, scope_id, has_access, pending_request_id, pending_since, grant_ends_at, approver_name, open_requests)::text
                                                   from public.access_target('brand', 'sample-skincare'))
                                                = (select row(scope_type, scope_id, has_access, pending_request_id, pending_since, grant_ends_at, approver_name, open_requests)::text
                                                   from public.access_target('brand', 'no-such-brand')))::text $q$),
  'true', 'round 2 L-3: apart from the reference typed, the two answers are identical');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access_to('brand', 'no-such-brand', 'Covering a client') $q$),
  'ok', 'round 2 L-3: asking by an unknown slug answers like a real request');
select is((select count(*)::int from public.access_requests where person_id = pg_temp.p(10))
          + (select count(*)::int from public.notifications where kind = 'access_requested'), 0,
  'round 2 L-3: and stores nothing, tells nobody');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access_to('brand', 'no-such-brand', '  ') $q$)
          || ' / ' || pg_temp.act(pg_temp.p(10), $q$ select public.request_access_to('brand', 'sample-skincare', '  ') $q$),
  '22023: Say why you need access / 22023: Say why you need access', 'round 2 L-3: the reason is checked the same way for both');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000003', '  Covering Harish''s client calls next week  ') $q$),
  'ok', 'Jai asks for Sample Skincare with a reason');
create temp table req (k text primary key, id uuid) on commit drop;
insert into req select 'skin', id from public.access_requests
  where person_id = pg_temp.p(10) and scope_id = 'b0000000-0000-4000-8000-000000000003' and status = 'pending';
grant select on req to authenticated;
select is((select concat_ws(' | ', status, reason, decider_id is null, grant_until is null) from public.access_requests where id = (select id from req where k = 'skin')),
  'pending | Covering Harish''s client calls next week | t | t', 'the request is pending, reason trimmed, no decision');
select is(pg_temp.val(pg_temp.p(10), $q$ select concat_ws(' ', has_access, pending_request_id = (select id from req where k = 'skin'), open_requests)
                                           from public.access_target('brand', 'sample-skincare') $q$),
  'f t 1', 'access_target: the panel now shows the waiting request');
select is((select concat_ws(' | ', kind, reason, title, body, link_path, link_query, record_type, on_behalf_of is null)
           from public.notifications where recipient_id = pg_temp.p(9) and kind = 'access_requested'),
  'access_requested | access | Jai T. asked for access to a brand | Covering Harish''s client calls next week | /access-requests | request='
    || (select id from req where k = 'skin') || ' | access_request | t',
  'the Team Lead (the routed approver) is told, with the reason and a link to the queue');
select is((select count(*)::int from public.notifications where kind = 'access_requested'), 1,
  'only the routed approver is told (not the DMH, the Business Head or the requester)');

-- Who sees it: the requester, the routed approver, the line above (Q-19 cover), top, the Portal Admin (spec).
select is(pg_temp.matrix($q$ select 1 from public.access_requests where id = (select id from req where k = 'skin') $q$),
  'founder 1 | bh 1 | dmh 1 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 1 | hr 0 | talent 0 | fin 0 | admin 1',
  'the request: Jai, his Team Lead, her manager (cover), Founder, Business Head, Portal Admin; nobody else');
select is(pg_temp.matrix($q$ select 1 from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'founder 1 | bh 1 | dmh 1 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 1 | hr 0 | talent 0 | fin 0 | admin 1',
  'access_requests_overview: the same people as the select policy');
select is(pg_temp.matrix($q$ select 1 from public.access_requests_overview() where id = (select id from req where k = 'skin') and routed_to_me $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'routed_to_me: only the Team Lead');
select is(pg_temp.matrix($q$ select 1 from public.access_requests_overview() where id = (select id from req where k = 'skin') and can_decide $q$),
  'founder 1 | bh 1 | dmh 1 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'can_decide: the Team Lead, her manager and the Business Head; never Jai, the Portal Admin or the Founder (D-4) (P2-T11: the Founder too)');
select is(pg_temp.val(pg_temp.p(9), $q$ select concat_ws(' | ', person_name, scope_label, scope_path, shown_status, mine)
                                         from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'Jai T. | a brand | pending | f',
  'the queue row: names; round 2 L-4: the Team Lead cannot read the brand, so it is "a brand" with no link');
select is(pg_temp.val(pg_temp.p(10), $q$ select concat_ws(' | ', scope_label, mine, can_decide)
                                         from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'the brand sample-skincare | t | f', 'Jai''s own row names the brand only by its slug while he cannot see it');
select is(pg_temp.val(pg_temp.p(14), $q$ select concat_ws(' | ', scope_label, scope_path is null, can_decide)
                                         from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'a brand | t | f', 'round 2 L-4: the Portal Admin, who cannot read the brand, sees "a brand" and no link');
select is(pg_temp.val(pg_temp.p(2), $q$ select concat_ws(' | ', scope_label, scope_path) from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'Sample Skincare | /brands/sample-skincare', 'round 2 L-4: a reader who can see it (the Business Head) gets the name and the link');

-- ===================================================================================================== 2
-- Refusals and limits
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000003', 'Again') $q$),
  '22023: You already asked for access to this; it is waiting for a decision', 'dedupe: one waiting request per record');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access_to('brand', 'sample-skincare', 'Again') $q$),
  '22023: You already asked for access to this; it is waiting for a decision', 'dedupe holds when asking by the slug too');
select is(pg_temp.act(pg_temp.p(9), $q$ update public.access_requests set reason = 'edited by TL' where id = (select id from req where k = 'skin') $q$),
  '42501: Only the person who asked can change the reason', 'round 2 L-2: a decider cannot rewrite the waiting reason');
select is((select reason from public.access_requests where id = (select id from req where k = 'skin')),
  'Covering Harish''s client calls next week', 'round 2 L-2: the requester''s words stand');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000001', 'x') $q$),
  '22023: You can already see this', 'no request for a brand Jai already sees');
select is(pg_temp.act(pg_temp.p(10), $q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
                                          values (public.current_person_id(), 'department', (select id from public.departments where code = 'hr'), 'x') $q$),
  '22023: Ask for access to a brand or a project', 'a request is for a brand or a project only (spec), even by direct insert');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', '17000000-0000-4000-8000-0000000000ff', 'x') $q$),
  '22023: That brand or project does not exist', 'an unknown record is refused');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('project', '17000000-0000-4000-8000-000000000001', '   ') $q$),
  '22023: Say why you need access', 'a reason is required');
select is(pg_temp.act(pg_temp.p(10), $q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
                                          values ('a0000000-0000-4000-8000-000000000006', 'brand', 'b0000000-0000-4000-8000-000000000003', 'x') $q$),
  '42501: new row violates row-level security policy for table "access_requests"', 'nobody files a request for someone else');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.decide_access_request((select id from req where k = 'skin'), true) $q$),
  '42501: You cannot decide this request', 'nobody approves their own request');
select is(pg_temp.act(pg_temp.p(5), $q$ select public.decide_access_request((select id from req where k = 'skin'), true) $q$),
  '42501: You cannot decide this request', 'the Head of Sales (not routed, not in the line) cannot decide it');
select is(pg_temp.act(pg_temp.p(14), $q$ select public.decide_access_request((select id from req where k = 'skin'), true) $q$),
  '42501: You cannot decide this request', 'the Portal Admin reads it but cannot decide it');
select is(pg_temp.act(pg_temp.p(9), $q$ update public.access_requests set scope_id = 'b0000000-0000-4000-8000-000000000005' where id = (select id from req where k = 'skin') $q$),
  '42501: The brand or project of a request never changes; ask again instead', 'a decider cannot re-point the request at another brand');
select is(pg_temp.act(pg_temp.p(9), $q$ update public.access_requests set status = 'revoked' where id = (select id from req where k = 'skin') $q$),
  '42501: A waiting request is approved or declined here; withdrawing and revoking have their own actions',
  'a waiting request moves only to approved or declined');
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'skin'), true, null, now() + interval '100 days') $q$),
  '22023: Access can be given for up to 90 days', 'a grant lasts at most 90 days');
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'skin'), true, null, now() + interval '10 minutes') $q$),
  '22023: Pick an end at least an hour from now', 'a grant lasts at least an hour');

-- 10 open requests at most: 9 more (as the owner, for brands that do not need to exist), then the 11th.
insert into public.access_requests (person_id, scope_type, scope_id, reason)
select pg_temp.p(10), 'brand', ('17000000-0000-4000-8000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'filler'
from generate_series(1, 9) g;
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('project', '17000000-0000-4000-8000-000000000001', 'Need the tool') $q$),
  '22023: You have 10 requests waiting. Wait for a decision, or withdraw one, before asking again', 'at most 10 waiting requests per person');
select is(pg_temp.act(pg_temp.p(9), $q$ select public.withdraw_access_request((select id from public.access_requests where reason = 'filler' limit 1)) $q$),
  '42501: Only the person who asked can withdraw a request', 'only the requester withdraws');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.withdraw_access_request(x.id) from public.access_requests x where x.reason = 'filler' $q$),
  'ok', 'Jai withdraws the 9 fillers');
select is((select count(*)::int from public.access_requests where reason = 'filler' and status = 'withdrawn' and decider_id = pg_temp.p(10)), 9,
  'withdrawn, stamped with who and when');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.withdraw_access_request(x.id) from public.access_requests x where x.reason = 'filler' limit 1 $q$),
  '22023: Only a waiting request can be withdrawn', 'a withdrawn request cannot be withdrawn again');

-- ===================================================================================================== 3
-- Approve: a time-limited grant, and the brand becomes visible
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'skin'), true, 'For the handover week') $q$),
  'ok', 'the Team Lead approves (default end)');
select is((select concat_ws(' | ', status, decider_id = pg_temp.p(9), decided_at is not null, decision_note,
                            grant_until between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour')
           from public.access_requests where id = (select id from req where k = 'skin')),
  'approved | t | t | For the handover week | t', 'approved: decider, time, note and an end 30 days out');
select is((select concat_ws(' | ', person_id = pg_temp.p(10), scope_type, scope_id, granted_by = pg_temp.p(9),
                            expires_at = (select grant_until from public.access_requests where id = (select id from req where k = 'skin')),
                            reason)
           from public.access_grants where request_id = (select id from req where k = 'skin')),
  't | brand | b0000000-0000-4000-8000-000000000003 | t | t | Covering Harish''s client calls next week',
  'the grant: Jai, the brand, granted by the Team Lead, ending when the approval said');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.brands where slug = 'sample-skincare' $q$), '1',
  'reach: Jai now sees Sample Skincare (can_see_brand_row reads the grant)');
select ok(threads.person_sees(pg_temp.p(10), 'brand', 'b0000000-0000-4000-8000-000000000003', null),
  'reach: threads.person_sees agrees (remarks and notifications on the brand reach Jai)');
select is(pg_temp.val(pg_temp.p(10), $q$ select public.can_see_record('brand', 'b0000000-0000-4000-8000-000000000003')::text $q$), 'true',
  'reach: the record content check agrees');
select is((select concat_ws(' | ', kind, title like 'You have access to Sample Skincare until %', body, link_path, actor_id = pg_temp.p(9))
           from public.notifications where recipient_id = pg_temp.p(10) and kind = 'access_decided'),
  'access_decided | t | For the handover week | /brands/sample-skincare | t', 'Jai is told, with a link to the brand');
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'skin'), false) $q$),
  '22023: This request was already decided', 'a decided request cannot be decided again');
select is(pg_temp.act(pg_temp.p(9), $q$ update public.access_requests set decision_note = 'changed' where id = (select id from req where k = 'skin') $q$),
  '22023: This request was already decided', 'nor edited');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000003', 'More') $q$),
  '22023: You can already see this', 'no new request while the grant runs');
select is(pg_temp.act(pg_temp.p(10), $q$ update public.access_grants set expires_at = now() + interval '1 year' $q$),
  '42501: permission denied for table access_grants', 'a grant holder''s direct update is refused (no UPDATE grant since P1-T07 round 2, security M-1) ...');
select ok((select expires_at < now() + interval '31 days' from public.access_grants where request_id = (select id from req where k = 'skin')),
  '... so Jai cannot extend his grant');

-- Grants never widen into HR-private data (people_private, people_costs, HR tables): with the brand
-- grant, and with project and department grants on top (as the owner), Jai reads exactly what he read.
insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at, granted_by)
select pg_temp.p(10), 'department', d.id, 'T17 probe', now() + interval '1 day', pg_temp.p(2)
from public.departments d where d.code in ('hr', 'finance', 'talent');
insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at, granted_by)
select pg_temp.p(10), 'unit', u.id, 'T17 probe', now() + interval '1 day', pg_temp.p(2)
from public.business_units u where u.code = 'shared';
select is((select array_agg(t || ' ' || pg_temp.val(pg_temp.p(10), format('select count(*) from public.%I', t)) order by t) from hr_before),
          (select array_agg(t || ' ' || n order by t) from hr_before),
  'grants (brand, HR, Finance and Talent departments, the shared unit) never widen Jai''s reads of people_private, people_costs, hr_requests, leave_requests, performance_reviews');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.people_private $q$), '0', 'people_private: still nothing for Jai');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.people_costs $q$), '0', 'people_costs: still nothing for Jai');
delete from public.access_grants where reason = 'T17 probe';

-- Expiry at read time: the grant ends a minute ago (as the owner); Jai no longer sees the brand.
update public.access_grants set expires_at = now() - interval '1 minute' where request_id = (select id from req where k = 'skin');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.brands where slug = 'sample-skincare' $q$), '0',
  'expiry: once the grant has ended, Jai no longer sees the brand (read time, no job)');
select ok(not threads.person_sees(pg_temp.p(10), 'brand', 'b0000000-0000-4000-8000-000000000003', null),
  'expiry: notifications and remarks on the brand no longer reach Jai');
select is(pg_temp.val(pg_temp.p(10), $q$ select shown_status from public.access_requests_overview() where id = (select id from req where k = 'skin') $q$),
  'expired', 'the overview shows the request as expired');
select is(pg_temp.val(pg_temp.p(10), $q$ select concat_ws(' ', has_access, grant_ends_at is null) from public.access_target('brand', 'sample-skincare') $q$),
  'f t', 'access_target: no access and no live grant');

-- ===================================================================================================== 4
-- Revoke (project), decline (brand), audit, alert owner
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('project', '17000000-0000-4000-8000-000000000001', 'Need the tool') $q$),
  'ok', 'Jai asks for the project');
insert into req select 'prj', id from public.access_requests where person_id = pg_temp.p(10) and scope_type = 'project' and status = 'pending';
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'prj'), true, null, now() + interval '7 days') $q$),
  'ok', 'the Team Lead approves it for 7 days');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.projects where code = 'PRJ-T17' $q$), '1',
  'reach: Jai sees the project (private.in_project_team reads the grant)');
select is(pg_temp.act(pg_temp.p(5), $q$ select public.revoke_access_grant((select id from public.access_grants where request_id = (select id from req where k = 'prj'))) $q$),
  '42501: You cannot revoke this access', 'the Head of Sales cannot revoke it');
select is(pg_temp.act(pg_temp.p(9), $q$ select public.revoke_access_grant((select g.id from public.access_grants g join req on req.id = g.request_id where req.k = 'prj'), 'Tool moved') $q$),
  '42501: You cannot revoke this access', 'the Team Lead cannot even name a grant she cannot read ...');
select is(pg_temp.act(pg_temp.p(9), format('select public.revoke_access_grant(%L, %L)',
            (select id from public.access_grants where request_id = (select id from req where k = 'prj')), 'Tool moved')),
  'ok', '... but revokes it by id (she granted it)');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.projects where code = 'PRJ-T17' $q$), '0',
  'revoked: Jai no longer sees the project');
select is((select status::text from public.access_requests where id = (select id from req where k = 'prj')), 'revoked',
  'the request it came from is revoked');
select is((select concat_ws(' | ', title, body) from public.notifications where recipient_id = pg_temp.p(10) and kind = 'access_decided' and title like 'Your access to%'),
  'Your access to a project ended | Tool moved',
  'Jai is told, with the note; round 3 (QA L-c): generic, as he can no longer see the project');
select is(pg_temp.act(pg_temp.p(9), format('select public.revoke_access_grant(%L)',
            (select id from public.access_grants where request_id = (select id from req where k = 'prj')))),
  '22023: This access has already ended', 'an ended grant cannot be revoked again');

select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000005', 'Pitch support') $q$),
  'ok', 'Jai asks for Placeholder Fitness');
insert into req select 'fit', id from public.access_requests where person_id = pg_temp.p(10) and scope_id = 'b0000000-0000-4000-8000-000000000005' and status = 'pending';
select is(pg_temp.act(pg_temp.p(9), $q$ select public.decide_access_request((select id from req where k = 'fit'), false, 'Esha covers it') $q$),
  'ok', 'the Team Lead declines it with a reason');
select is((select concat_ws(' | ', r.status, r.decision_note, r.grant_until is null, (select count(*) from public.access_grants g where g.request_id = r.id))
           from public.access_requests r where r.id = (select id from req where k = 'fit')),
  'declined | Esha covers it | t | 0', 'declined: the note kept, no grant');
select is((select concat_ws(' | ', title, body) from public.notifications where recipient_id = pg_temp.p(10) and title like '%declined'),
  'Your request for the brand placeholder-fitness was declined | Esha covers it', 'Jai is told why, by the brand''s slug, never its name');

select is((select array_agg(distinct a.table_name || ' ' || a.action order by a.table_name || ' ' || a.action)::text
           from public.audit_log a
           where a.record_id in (select id from req union all select g.id from public.access_grants g join req on req.id = g.request_id)),
  '{"access_grants insert","access_grants update","access_requests insert","access_requests update"}',
  'audited: requests filed and decided, grants made and revoked (P1-T05 row trigger)');

-- access_request_pending is owned by the routed approver.
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000005', 'Second try') $q$),
  'ok', 'a new waiting request');
select is((select right(h.owner_id::text, 2) || ' ' || h.link_path || ' ' || (h.link_query = 'request=' || h.record_id)
           from alerts.rule_access_request_pending(now() + interval '2 days') h
           join public.access_requests r on r.id = h.record_id
           where r.person_id = pg_temp.p(10) and r.reason = 'Second try'),
  '09 /access-requests true', 'access_request_pending: owned by the Team Lead, linked to the queue');

-- ===================================================================================================== 5
-- The approver's delegate (covers approvals) is told and decides; the delegate never decides a request
-- of whoever delegated to them.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(9), pg_temp.p(8), work.local_date(now()), work.local_date(now()) + 3, '{approvals}');
select is(pg_temp.act(pg_temp.p(10), $q$ select public.request_access('project', '17000000-0000-4000-8000-000000000001', 'Back on the tool') $q$),
  'ok', 'Jai asks again while Isha is away (her approvals go to Harish)');
insert into req select 'prj2', id from public.access_requests where person_id = pg_temp.p(10) and reason = 'Back on the tool';
select is((select concat_ws(' | ', title, on_behalf_of = pg_temp.p(9), record_id = (select id from req where k = 'prj2'))
           from public.notifications where recipient_id = pg_temp.p(8) and kind = 'access_requested'),
  'Jai T. asked for access to a project | t | t', 'the delegate gets the request too, on behalf of Isha');
select is(pg_temp.val(pg_temp.p(8), $q$ select concat_ws(' | ', routed_to_me, on_behalf_of_name, can_decide)
                                         from public.access_requests_overview() where id = (select id from req where k = 'prj2') $q$),
  't | Isha T. | t', 'in the delegate''s queue: routed to them, on behalf of Isha, decidable');
select is(pg_temp.act(pg_temp.p(8), $q$ select public.decide_access_request((select id from req where k = 'prj2'), true) $q$),
  'ok', 'the delegate approves it');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.projects where code = 'PRJ-T17' $q$), '1',
  'Jai sees the project again');

-- ===================================================================================================== 6
-- Round 3 (QA D-1): the Portal Admin never asks for, nor holds, brand or project access (docs/04 §1)
select is(pg_temp.act(pg_temp.p(14), $q$ select public.request_access_to('brand', 'mock-motors', 'IT check (fictional)') $q$),
  '42501: The Portal Admin role does not get access to brands or projects', 'the Portal Admin cannot ask by slug');
select is(pg_temp.act(pg_temp.p(14), $q$ select public.request_access('brand', 'b0000000-0000-4000-8000-000000000004', 'IT check') $q$),
  '42501: The Portal Admin role does not get access to brands or projects', 'nor by id');
select is(pg_temp.act(pg_temp.p(14), $q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
                                          values (public.current_person_id(), 'brand', 'b0000000-0000-4000-8000-000000000005', 'IT check') $q$),
  '42501: The Portal Admin role does not get access to brands or projects', 'nor by a direct insert');
select is(pg_temp.act(pg_temp.p(14), $q$ select public.request_access_to('brand', 'no-such-brand', 'IT check') $q$),
  '42501: The Portal Admin role does not get access to brands or projects', 'the same answer for a brand that does not exist');
-- A waiting request of the Portal Admin's from before the rule (written as the owner): approving it
-- writes no grant.
insert into public.access_requests (person_id, scope_type, scope_id, reason)
values (pg_temp.p(14), 'brand', 'b0000000-0000-4000-8000-000000000004', 'Stale request (fictional)');
insert into req select 'admin', id from public.access_requests where person_id = pg_temp.p(14);
select is(pg_temp.act(pg_temp.p(2), $q$ select public.decide_access_request((select id from req where k = 'admin'), true) $q$),
  '42501: The Portal Admin role does not get access to brands or projects', 'backstop: the Business Head approving a stale request of the Portal Admin''s is refused');
select is((select count(*)::int from public.access_grants where person_id = pg_temp.p(14) and (expires_at is null or expires_at > now())), 0,
  'backstop: the Portal Admin holds no live grant');
select is(pg_temp.val(pg_temp.p(14), $q$ select count(*) from public.tasks t join public.brands b on b.id = t.brand_id where b.slug = 'mock-motors' $q$), '0',
  'and sees none of the brand''s tasks');
-- A person who becomes the Portal Admin keeps no live grant.
insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at)
values (pg_temp.p(6), 'brand', 'b0000000-0000-4000-8000-000000000004', 'T17 round 3 fixture', now() + interval '5 days');
-- ...and no delegation from or to them keeps running (round 3 re-check N-1).
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  (pg_temp.p(5), pg_temp.p(6), work.local_date(now()), work.local_date(now()) + 3, '{approvals}'),
  (pg_temp.p(6), pg_temp.p(7), work.local_date(now()) + 2, work.local_date(now()) + 5, '{remarks}');
update public.people set role = 'portal_admin' where id = pg_temp.p(6);
select is((select count(*)::int from public.access_grants where person_id = pg_temp.p(6) and (expires_at is null or expires_at > now())), 0,
  'backstop: a person whose role becomes the Portal Admin has every live grant ended');
select is((select count(*)::int from public.delegations
            where (from_person_id = pg_temp.p(6) or to_person_id = pg_temp.p(6)) and ends_on >= work.local_date(now())), 0,
  'N-1: a running cover to them and a future cover from them both end when their role becomes the Portal Admin');

select * from finish();
rollback;
