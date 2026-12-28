-- P5 live (Q-49): client_issue_raised: an alert when a client's problem is written down (docs/02 F14, docs/03a). Fictional
-- rows, rolled back.
begin;
select plan(26);
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('client_issue_sla_hours', '{"critical": 2, "high": 4, "medium": 9, "low": 18}')) v(key, value) where s.key = v.key;
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('77160000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Both rules of issues, as the 15-minute run has them.
create function pg_temp.run(t text) returns void language sql as $$
  select null::void from alerts.run('15m', t::timestamp at time zone 'Asia/Kolkata', 'client_issue_raised');
  select null::void from alerts.run('15m', t::timestamp at time zone 'Asia/Kolkata', 'client_issue_sla') $$;
create function pg_temp.open(n int) returns text language sql stable as $$
  select coalesce(string_agg(rule_code || ' ' || severity, ', ' order by rule_code), '') from public.alerts
  where record_id = pg_temp.i(n) and state in ('open', 'acknowledged', 'snoozed') $$;
create function pg_temp.told(n int, k text) returns text language sql stable as $$
  select coalesce(string_agg(right(x.recipient_id::text, 2) || ' ' || x.priority, ', ' order by x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id
  where a.record_id = pg_temp.i(n) and a.rule_code = 'client_issue_raised' and x.kind = k $$;

select is((select bucket || ' ' || array_to_string(first_also, ',') || ' ' || ladder from alerts.rules() where code = 'client_issue_raised'),
  '15m business_head,founder []', 'the Business Head and the Founder hear of it at once; it has no steps of its own');
select is((select severity::text || ' ' || enabled || ' ' || params from public.alert_rules where code = 'client_issue_raised'), 'medium true {}', 'seeded, and on');

-- Monday 1 February 2027, 10:00. Written down as it was raised.
--   1 critical, the owner is the Employee            2 low, no owner: the Account Manager's
--   3 critical, raised in the morning of the Friday before, written down today: late
--   4 as 3, but raised 10 days before: an old list    5 no severity said
insert into public.client_issues (id, brand_id, raised_on, created_at, summary, severity, owner_id)
select pg_temp.i(v.n), 'b0000000-0000-4000-8000-000000000001', v.raised::timestamptz, '2027-02-01 10:00+05:30', 'ZQXSECRET summary', v.s::public.severity, pg_temp.p(v.o)
from (values (1, '2027-02-01 10:00+05:30', 'critical', 10), (2, '2027-02-01 10:00+05:30', 'low', null), (3, '2027-01-29 11:00+05:30', 'critical', null),
             (4, '2027-01-22 11:00+05:30', 'critical', null)) v(n, raised, s, o);
insert into public.client_issues (id, brand_id, raised_on, created_at, summary) values (pg_temp.i(5), 'b0000000-0000-4000-8000-000000000001', '2027-02-01 10:00+05:30', '2027-02-01 10:00+05:30', 'x');
select pg_temp.run('2027-02-01 10:00:05');

select is(pg_temp.open(1), 'client_issue_raised critical', 'open from the moment it is written down, as serious as the issue');
select is(pg_temp.open(2), 'client_issue_raised medium', 'one that is less serious than the rule: as the rule says');
select is(pg_temp.open(5), 'client_issue_raised medium', 'one nobody gave a severity');
select is(pg_temp.open(3), 'client_issue_raised critical, client_issue_sla high', 'written down after its answer was due: both, so that the Founder hears of it');
select is(pg_temp.open(4), 'client_issue_sla high', 'an old one from a list: only that its answer is late');
select is(pg_temp.told(1, 'alert_raised'), '01 critical, 02 critical, 10 critical', 'the owner, the Business Head and the Founder are told, as critical');
select is(pg_temp.told(2, 'alert_raised'), '01 normal, 02 normal, 08 normal', 'without an owner: the Account Manager, and the two');
select is((select title || ' | ' || detail || ' | ' || link_path || '?' || split_part(link_query, '&alert=', 1) from public.alerts where record_id = pg_temp.i(1)),
  'New client issue | Critical. Raised 01 Feb 10:00, answer due 01 Feb 12:00. Waiting on ' || (select coalesce(display_name, full_name) from public.people where id = pg_temp.p(10))
  || '. | /brands/b0000000-0000-4000-8000-000000000001?issue=' || pg_temp.i(1), 'what it says, and where it leads');
select is((select count(*)::int from public.alerts where record_id::text like '77160000%' and (title || detail) ~ 'ZQXSECRET|Demo'), 0,
  'neither what the client said nor the client is in a text that goes into emails and pushes');

select pg_temp.run('2027-02-01 11:30');
select is(pg_temp.open(3), 'client_issue_sla high', 'the one that was late already: after an hour one alert is left');
select is(pg_temp.open(1), 'client_issue_raised critical', 'before the answer is due: one alert');
select pg_temp.run('2027-02-01 12:00');
select pg_temp.run('2027-02-01 12:15');
select is(pg_temp.open(1), 'client_issue_sla high', 'when the answer is late, that alert takes its place');
select is(pg_temp.told(1, 'alert_auto_resolved'), '', 'and nobody is told that something cleared');
update public.client_issues set status = 'responded', responded_at = '2027-02-01 12:20+05:30' where id in (pg_temp.i(1), pg_temp.i(2));
select pg_temp.run('2027-02-01 12:30');
select is(pg_temp.open(1) || pg_temp.open(2), '', 'answered: nothing is open');
update public.client_issues set status = 'cancelled' where id = pg_temp.i(5);
select pg_temp.run('2027-02-01 12:45');
select is(pg_temp.open(5), '', 'cancelled: nothing either');

-- Without the rule of the late answer it stays until somebody answers.
update public.alert_rules set enabled = false where code = 'client_issue_sla';
insert into public.client_issues (id, brand_id, raised_on, created_at, summary, severity) values
  (pg_temp.i(6), 'b0000000-0000-4000-8000-000000000001', '2027-02-01 13:00+05:30', '2027-02-01 13:00+05:30', 'x', 'critical');
select pg_temp.run('2027-02-01 13:05');
select pg_temp.run('2027-02-02 13:05');
select is(pg_temp.open(6), 'client_issue_raised critical', 'the other rule is switched off: this one stays open');
update public.alert_rules set enabled = true where code = 'client_issue_sla';

-- Nobody is told what they did, or were told by the assignment.
create function pg_temp.writes(n int, i int, p_owner int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  insert into public.client_issues (id, brand_id, raised_on, summary, severity, owner_id)
  values (pg_temp.i(i), 'b0000000-0000-4000-8000-000000000001', now(), 'x', 'high', pg_temp.p(p_owner));
  perform set_config('request.jwt.claims', '', true);
end $$;
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.p(9), 'team_lead', current_date - 10) on conflict do nothing;
select pg_temp.writes(8, 7, 9);
select pg_temp.writes(1, 8, 8);
select pg_temp.writes(8, 9, 8);
select alerts.run('15m', now(), 'client_issue_raised') is not null as raised \gset
select is(pg_temp.open(7) || pg_temp.open(8) || pg_temp.open(9), repeat('client_issue_raised high', 3), 'three written down by signed-in people');
select is(pg_temp.told(7, 'alert_raised'), '01 high, 02 high', 'the owner was told by the assignment already');
select is((select count(*)::int from public.notifications where kind = 'issue_assigned' and link_query = 'issue=' || pg_temp.i(7)), 1, 'once');
select is(pg_temp.told(8, 'alert_raised'), '02 high', 'the Founder wrote it down: the Business Head is told');
select is(pg_temp.told(9, 'alert_raised'), '01 high, 02 high', 'the Account Manager wrote down their own: the two are told');

-- Opened again after an answer: news again.
update public.client_issues set status = 'resolved', responded_at = now(), resolved_at = now() where id = pg_temp.i(7);
select alerts.run('15m', now(), 'client_issue_raised') is not null as closed \gset
update public.client_issues set status = 'open' where id = pg_temp.i(7);
select alerts.run('15m', now(), 'client_issue_raised') is not null as again \gset
select is((select title from public.alerts where record_id = pg_temp.i(7) and state = 'open'), 'Client issue opened again', 'an issue that was solved and comes back');
select is((select count(*)::int from public.alerts where record_id = pg_temp.i(7)), 2, 'is a second alert');
select is_empty($$ select p.oid::regprocedure::text || ' ' || r from pg_proc p cross join unnest('{anon,authenticated,service_role}'::text[]) r
                   where p.pronamespace = 'alerts'::regnamespace and p.proname in ('rule_client_issue_raised', 'knows_already', 'without_those_who_know', 'makes_way', 'registry_client_issues')
                     and has_function_privilege(r, p.oid, 'EXECUTE') $$, 'the engine''s alone');
select * from finish();
rollback;
