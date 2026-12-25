-- P2-T01: brand_health_red (docs/02 F7, docs/03 §5; 20261225011000_09_alert_rules_clients).
-- People (seed): 01 founder, 02 business_head, 03 digital_marketing_head, 08 account_manager, 10 employee.
begin;
select plan(28);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.id(n int) returns uuid language sql immutable as $$
  select ('c2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, 'brand_health_red');
$$;
create function pg_temp.live(n int) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = 'brand_health_red:' || pg_temp.id(n) and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(n int, k text) returns text language sql stable as $$
  select string_agg(distinct p.role::text, ' ' order by p.role::text)
  from public.notifications x join public.people p on p.id = x.recipient_id
  where x.alert_id = (pg_temp.live(n)).id and x.kind::text like k;
$$;
create function pg_temp.sees(p int, n int) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute format('select count(*)::text from public.alerts where dedupe_key = %L', 'brand_health_red:' || pg_temp.id(n)) into res;
  execute 'reset role';
  return res;
end $$;

-- Fixed clock: Wednesday 3 March 2027, 12:30 in India.
insert into public.brands (id, slug, name, kind, status, account_manager_id, health, health_reason, health_since, health_updated_at)
select pg_temp.id(n), 't01-r' || n, 'Rule brand ' || n, k::public.brand_kind, s::public.brand_status, pg_temp.p(8), h::public.health,
       case when h <> 'green' then 'Private words ' || n end, since::timestamptz, '2027-03-02 07:00+00'
from (values
  (1, 'client',   'active',  'red',   '2027-03-03 06:00+00'),
  (2, 'client',   'active',  'amber', '2027-02-17 07:00+00'),  -- exactly 14 days
  (3, 'client',   'active',  'amber', '2027-02-17 07:01+00'),  -- a minute short
  (4, 'client',   'active',  'green', '2026-01-01 07:00+00'),
  (5, 'client',   'churned', 'red',   '2027-01-01 07:00+00'),
  (6, 'internal', 'active',  'red',   '2027-03-01 07:00+00'),
  (7, 'client',   'paused',  'red',   '2027-03-01 07:00+00')) v(n, k, s, h, since);
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.id(8), 't01-r8', 'Rule brand 8', 'client', 'active', pg_temp.p(8));
select pg_temp.run('2027-03-03 07:00+00');

select isnt((pg_temp.live(1)).id, null, 'red raises an alert');
select isnt((pg_temp.live(2)).id, null, 'amber for 14 days raises one');
select is((pg_temp.live(3)).id, null, 'amber for a minute less does not');
select is((pg_temp.live(4)).id, null, 'green does not');
select is((pg_temp.live(5)).id, null, 'a churned brand does not');
select isnt((pg_temp.live(6)).id, null, 'an internal brand does (TODO(Q-14))');
select isnt((pg_temp.live(7)).id, null, 'a paused brand does');
select is((pg_temp.live(8)).id, null, 'a brand never reviewed does not');

select is((pg_temp.live(1)).owner_id, pg_temp.p(8), 'the owner is the Account Manager');
select is((pg_temp.live(1)).severity::text, 'high', 'severity high');
select is((pg_temp.live(1)).title, 'Brand turned red: Rule brand 1', 'title when red');
select is((pg_temp.live(2)).title, 'Brand amber for 14 days: Rule brand 2', 'title when amber');
select matches((pg_temp.live(2)).detail, '^Amber since .*17 Feb.*\. Account Manager Harish T\.\.$', 'detail: since when, and who');
select is((pg_temp.live(1)).link_path, '/brands/t01-r1', 'opens the brand page');
select is((select count(*)::int from public.alerts where title || detail like '%Private words%'), 0, 'the written reason is never in the alert');
select matches(pg_temp.told(1, '%'), 'business_head.*founder', 'the Business Head and the Founder are told when it opens');

select is(pg_temp.sees(1, 1) || pg_temp.sees(2, 1) || pg_temp.sees(8, 1), '111', 'the Founder, the Business Head and the Account Manager see it');
select is(pg_temp.sees(10, 1), '0', 'an employee who is not on the brand does not');

-- One episode, escalated once, cleared by itself.
select pg_temp.run('2027-03-03 07:15+00');
select is((select count(*)::int from public.alerts where dedupe_key = 'brand_health_red:' || pg_temp.id(1)), 1, 'a second run adds no second episode');
select pg_temp.run('2027-03-05 07:00+00');
select is((pg_temp.live(1)).escalation_level, 3, 'still open after 1 working day: escalated');
update public.brands set health = 'amber', health_reason = 'Private words, better', health_since = '2027-03-05 07:00+00' where id = pg_temp.id(1);
update public.brands set health = 'green' where id = pg_temp.id(2);
select pg_temp.run('2027-03-05 07:15+00');
select is((pg_temp.live(1)).id, null, 'red to amber clears it');
select is((select resolution_note from public.alerts where dedupe_key = 'brand_health_red:' || pg_temp.id(1)),
          'Cleared: the brand is green, or amber for less than 14 days.', 'and says why');
select is((pg_temp.live(2)).id, null, 'back to green clears it');
select pg_temp.run('2027-03-19 07:00+00');
select isnt((pg_temp.live(1)).id, null, 'the same brand amber for another 14 days is a new episode');

-- The escalation is 1 working day after it opens: opened on a Saturday (worked), Sunday off, Monday a
-- holiday, so due on Tuesday at the same time.
insert into public.holidays (day, name) values ('2027-04-12', 'Rule test holiday') on conflict (day) do nothing;
insert into public.brands (id, slug, name, kind, status, account_manager_id, health, health_reason, health_since)
values (pg_temp.id(9), 't01-r9', 'Rule brand 9', 'client', 'active', pg_temp.p(8), 'red', 'Private words 9', '2027-04-10 06:00+00');
select pg_temp.run('2027-04-10 07:00+00');
select is((pg_temp.live(9)).escalation_level, 0, 'opened on Saturday 12:30: not escalated');
select pg_temp.run('2027-04-12 12:00+00');
select is((pg_temp.live(9)).escalation_level, 0, 'Sunday and a holiday do not count');
select pg_temp.run('2027-04-13 06:59+00');
select is((pg_temp.live(9)).escalation_level, 0, 'a minute before 1 working day: not yet');
select pg_temp.run('2027-04-13 07:00+00');
select is((pg_temp.live(9)).escalation_level, 3, 'at 1 working day: the Business Head and the Founder');

select * from finish();
rollback;
