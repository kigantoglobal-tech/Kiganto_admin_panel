-- P2-T04: the alert rule deliverables_behind (docs/02 F6, docs/03 §5): from the 16th at 10:00, more than 20% below
-- the pro-rated plan; one episode per line and month; told to the department's Team Lead, then the brand's Account
-- Manager and the delivery head; clears when delivery or a correction catches up, or the month ends.
-- Fictional rows only, inside a rolled-back transaction.
begin;
select plan(27);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 07 ops, 08 am, 09 tl (social media), 10 emp.
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('78040000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.live() returns text language sql volatile as $$
  select coalesce(string_agg(right(a.record_id::text, 1) || ':' || right(a.owner_id::text, 2), ' ' order by a.record_id), '')
  from public.alerts a where a.rule_code = 'deliverables_behind' and a.state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(n int, k text) returns text language sql volatile as $$
  select coalesce(string_agg(right(x.recipient_id::text, 2), ' ' order by x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id
  where a.dedupe_key = 'deliverables_behind:' || pg_temp.x(n) and x.kind = k;
$$;
create function pg_temp.run(t text) returns text language sql as $$
  select (r ->> 'raised') || ' raised, ' || (r ->> 'cleared') || ' cleared'
  from alerts.run('daily', t::timestamp at time zone 'Asia/Kolkata', 'deliverables_behind') r;
$$;

-- February 2027: Monday the 1st, 24 working days (Monday to Saturday), 13 of them before Tuesday the 16th.
delete from public.holidays where day between '2027-02-01' and '2027-03-31';
-- A studio line's head can open demo-foods only through a contract line of Studio: none here.
insert into public.sows (id, brand_id, version, status, start_on, end_on, signed_on) values
  (pg_temp.x(101), pg_temp.b(1), 1, 'signed', '2027-01-01', null, '2027-01-01'),
  (pg_temp.x(102), pg_temp.b(5), 2, 'signed', '2027-01-01', null, '2027-01-01'),
  (pg_temp.x(103), pg_temp.b(2), 3, 'superseded', '2027-01-01', null, '2027-01-01'),
  (pg_temp.x(104), pg_temp.b(2), 4, 'signed', '2027-02-11', null, '2027-02-11');
-- 13 are due by the 16th. 1 is exactly 20% below (10.4): not behind. 2 just more. 3 no quantity. 4 Studio, no lead.
-- 5 a paused brand. 6 replaced. 7 the version that replaced it: 4 days in force. 8 taken off.
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select pg_temp.x(200 + v.n), pg_temp.x(v.s), sv.id, 'ZQXSECRET line ' || v.n, v.q, sv.department_id
from (values (1, 101, 'social_media', 24), (2, 101, 'social_media', 24), (3, 101, 'social_media', null), (4, 101, 'video_production', 4),
             (5, 102, 'social_media', 24), (6, 103, 'social_media', 24), (7, 104, 'social_media', 24), (8, 101, 'social_media', 24)) v(n, s, code, q)
join public.services sv on sv.code = v.code;
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty)
select pg_temp.x(v.n), s.brand_id, i.id, '2027-02-01', i.quantity_per_month, v.d
from (values (1, 10.4), (2, 10.3), (3, 0), (4, 0), (5, 0), (6, 0), (7, 3.5), (8, 0)) v(n, d)
join public.sow_items i on i.id = pg_temp.x(200 + v.n) join public.sows s on s.id = i.sow_id;
update public.sow_items set archived_at = now() where id = pg_temp.x(208);

select is((select bucket from alerts.rules() where code = 'deliverables_behind'), 'daily', 'runs with the daily rules');
select is(alerts.ladder_problem(alerts.ladder('deliverables_behind')), null, 'its ladder is valid');
select is(pg_temp.run('2027-02-15 10:00'), '0 raised, 0 cleared', 'nothing on the 15th');
select is(pg_temp.run('2027-02-16 09:00'), '0 raised, 0 cleared', 'nor before 10:00 on the 16th');
select is(pg_temp.run('2027-02-16 10:00') || ' ' || pg_temp.live(), '2 raised, 0 cleared 2:09 4:08',
  'more than 20% below: not exactly 20%, not without a quantity, not a paused brand, a replaced version or a line taken off; no Studio lead, so the Account Manager');
-- Lines 1 and 7 move on, so only 2 and 4 stay behind for the ladder.
update public.monthly_deliverables set delivered_qty = 13 where id = pg_temp.x(1);
update public.monthly_deliverables set delivered_qty = 8 where id = pg_temp.x(7);
select is(pg_temp.run('2027-02-16 10:00') || ' ' || pg_temp.run('2027-02-17 08:00'), '0 raised, 0 cleared 0 raised, 0 cleared', 'one episode per line and month, also at 08:00 the next day');
select is((select row(severity, title, detail, link_path, record_type)::text from public.alerts where record_id = pg_temp.x(2)),
  '(medium,"Deliverables behind: Social media management","10.3 delivered of 24 planned for February. About 14 were due by now.",/brands/b0000000-0000-4000-8000-000000000001,monthly_deliverable)',
  'it names the service and the numbers of the day, and links the brand by id');
select ok((select link_query ~ ('line=' || pg_temp.x(202)) from public.alerts where record_id = pg_temp.x(2)), 'and the line');
select is((select count(*)::int from public.alerts where rule_code = 'deliverables_behind' and concat_ws(' ', title, detail, link_path, link_query) ~* 'ZQXSECRET|demo|foods'), 0,
  'not the client nor the line''s own words');
select is(pg_temp.told(2, 'alert_raised') || ', ' || pg_temp.told(4, 'alert_raised'), '09, 08', 'only the owner is told at first');

-- ---------------------------------------------------------------- the ladder
select is(pg_temp.run('2027-02-17 10:00') || ' ' || pg_temp.told(2, 'alert_escalated'), '0 raised, 0 cleared 08', 'one working day: the brand''s Account Manager');
select is(pg_temp.run('2027-02-19 09:00') || ' ' || pg_temp.told(2, 'alert_escalated'), '0 raised, 0 cleared 08', 'not the head before three');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(1), pg_temp.p(4), 'reviewer', '2026-01-01');
select is(pg_temp.run('2027-02-19 10:00') || ' ' || pg_temp.told(4, 'alert_escalated') || ', ' || pg_temp.told(2, 'alert_escalated'), '0 raised, 0 cleared 04, 04 08',
  'three working days: the Operations Head for the Studio line, and for the other one while the Digital Marketing Head cannot open the brand');
select is((select count(*)::int from public.notifications x join public.alerts a on a.id = x.alert_id
           where a.rule_code = 'deliverables_behind' and not threads.person_sees(x.recipient_id, 'brand', a.brand_id, null)), 0, 'everyone told can open the brand');
select is((select right(owner_id::text, 2) || ' ' || escalation_level from public.alerts where record_id = pg_temp.x(2)), '09 2', 'the owner stays the owner');

-- ---------------------------------------------------------------- clearing
-- Monday the 22nd: 18 of 24 days, so 18 are due and 14.4 are enough.
update public.monthly_deliverables set correction_qty = 4.1, correction_note = 'Sent by hand' where id = pg_temp.x(2);
select is(pg_temp.run('2027-02-22 10:00') || ' ' || pg_temp.live(), '1 raised, 1 cleared 1:09 4:08', 'a correction that closes most of the gap clears it; the line that stood still is behind now');
update public.monthly_deliverables set delivered_qty = 14.4 where id = pg_temp.x(1);
update public.monthly_deliverables set delivered_qty = 3 where id = pg_temp.x(4);
select is(pg_temp.run('2027-02-22 10:15') || ' ' || pg_temp.live(), '0 raised, 2 cleared ', 'and so does delivery');
select is((select distinct state || ' ' || resolution_note from public.alerts where rule_code = 'deliverables_behind'),
  'auto_resolved Cleared: delivery caught up, the month ended, or the SOW no longer runs.', 'with the rule''s note');
update public.monthly_deliverables set delivered_qty = 0 where id in (pg_temp.x(1), pg_temp.x(7));
select is(pg_temp.run('2027-02-26 10:00') || ' ' || pg_temp.live(), '3 raised, 0 cleared 1:09 2:09 7:09', 'behind again is a new episode; the version that came on the 11th is asked for its own days');
update public.sows set end_on = '2027-02-25' where id = pg_temp.x(104);
select is(pg_temp.run('2027-02-26 10:15') || ' ' || pg_temp.live(), '0 raised, 1 cleared 1:09 2:09', 'a SOW that ended is not chased');
-- On notice: the alert goes on, for the days until the brand's last day.
update public.brands set status = 'notice' where id = pg_temp.b(1);
select is(pg_temp.run('2027-02-26 10:20') || ' ' || pg_temp.live(), '0 raised, 0 cleared 1:09 2:09', 'setting the brand on notice clears nothing');
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on) values (pg_temp.x(300), pg_temp.b(1), 'retainer', 'active', '2026-01-01', '2027-02-26');
select is(pg_temp.run('2027-02-26 10:25') || ' ' || pg_temp.live() || ', ' || pg_temp.run('2027-02-27 10:00') || ' ' || pg_temp.live(),
  '0 raised, 0 cleared 1:09 2:09, 0 raised, 2 cleared ', 'on its last day still; after it nothing is chased');
delete from public.contracts where id = pg_temp.x(300);
update public.brands set status = 'active' where id = pg_temp.b(1);
select is(pg_temp.run('2027-02-26 10:28') || ' ' || pg_temp.live(), '2 raised, 0 cleared 1:09 2:09', 'active again');
select is(pg_temp.run('2027-03-01 08:00') || ' ' || pg_temp.live(), '0 raised, 2 cleared ', 'the month ended');
update public.alert_rules set params = '{"pct": 100}' where code = 'deliverables_behind';
select is(pg_temp.run('2027-02-26 10:30'), '0 raised, 0 cleared', 'the percentage is the rule''s setting');
update public.alert_rules set params = '{"pct": 20}' where code = 'deliverables_behind';

-- ---------------------------------------------------------------- an owner who cannot act
delete from public.brand_members where brand_id = pg_temp.b(1) and person_id = pg_temp.p(9);
select is(pg_temp.run('2027-02-26 10:45') || ' ' || pg_temp.live(), '2 raised, 0 cleared 1:08 2:08', 'a Team Lead who can no longer open the brand: the Account Manager');
update public.people set auth_user_id = null where id = pg_temp.p(8);
select is(pg_temp.run('2027-02-26 11:00') || ' ' || pg_temp.live(), '0 raised, 0 cleared 1:05 2:05', 'nor an Account Manager with a login: the Head of Sales');

select * from finish();
rollback;
