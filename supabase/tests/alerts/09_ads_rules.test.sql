-- P3-T04: the ads alert rules (20261226191000): raise, dedupe, escalate, clear; silent on late data, for awaited,
-- archived and left accounts and, for money, for accounts not in rupees (docs/02 F12, docs/03 §5).
-- Mon 15 Mar 2027 is the day of most of it: 14 whole days of a month of 31.
begin;
select plan(70);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 08 am (b1 to b6), 09 tl and 10 emp (social media,
-- b1), 11 hr, 12 talent, 13 fin, 14 admin. Fictional here: 91 the Performance Ads Team Lead, 92 the ads owner, 93 the
-- Studio Team Lead.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(91), 'ads.lead@kigantoglobal.test', 'Asha Fixture', 'Asha F.', 'team_lead', pg_temp.p(3), 'performance_ads'),
             (pg_temp.p(92), 'ads.emp@kigantoglobal.test', 'Vik Fixture', 'Vik F.', 'employee', pg_temp.p(91), 'performance_ads'),
             (pg_temp.p(93), 'studio.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', pg_temp.p(2), 'studio'))
     as v(id, mail, name, short, role, boss, dept)
join public.departments d on d.code = v.dept;
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
select ('b0000000-0000-4000-8000-00000000000' || b)::uuid, p.id, 'executor', p.department_id from unnest(array[1, 6]) b, public.people p where p.id = pg_temp.p(92);
update public.departments set lead_person_id = pg_temp.p(91) where code = 'performance_ads';
update public.departments set lead_person_id = pg_temp.p(93) where code = 'studio';

create function pg_temp.a(n int) returns uuid language sql immutable as $$
  select ('54000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql as $$
  select null::void from alerts.run('all', t, r);
$$;
create function pg_temp.live(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = k and state in ('open', 'acknowledged', 'snoozed');
$$;
-- The live alerts of a rule, as "<last two digits of the account><rest of the key>".
create function pg_temp.keys(r text) returns text language sql stable as $$
  select coalesce(string_agg(replace(dedupe_key, r || ':54000000-0000-4000-8000-0000000000', ''), ', ' order by dedupe_key), '')
  from public.alerts where rule_code = r and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(x.kind || ' ' || right(x.recipient_id::text, 2), ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = k;
$$;
create function pg_temp.sees(p int, k text) returns int language plpgsql as $$
declare r int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into r from public.alerts where dedupe_key = k;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
-- The Inbox's Alerts tab of that person (P4-T12), alerts of one rule: "<title> <why>".
create function pg_temp.mine(p int, r text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(m.title || ' ' || m.why, ', ' order by m.title, m.id) into res
  from public.my_alerts() m join public.alerts a on a.id = m.id where a.rule_code = r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Every account we have access to was read at t, and its first read is finished.
create function pg_temp.read_at(t timestamptz) returns void language sql as $$
  update public.ad_accounts set last_synced_at = t, history_read_at = coalesce(history_read_at, t)
  where id::text like '54%' and connection_status <> 'request_sent';
$$;
create function pg_temp.spent(n int, t timestamptz, paise bigint) returns void language sql as $$
  insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today) values (pg_temp.a(n), t, paise);
$$;

-- 1 the usual one. 2 in dollars. 3 access awaited. 4 archived. 5 of a brand that left. 6 its owner cannot open it
-- (Talent). 7 Google Ads, in Los Angeles. Cap 10,000 rupees a day, budget 310,000 a month.
insert into public.ad_accounts (id, brand_id, platform, external_id, name, currency, connection_status, objective, daily_cap, monthly_budget,
                                owner_id, time_zone, archived_at, created_at)
select pg_temp.a(v.n), ('b0000000-0000-4000-8000-00000000000' || v.b)::uuid, v.platform::public.ad_platform, '5400' || v.n, 'HIDDENNAME ' || v.n, v.cur,
       v.status::public.connection_status, 'sales', 1000000, 31000000, pg_temp.p(v.own), v.zone, v.archived, '2027-01-01'
from (values (1, 1, 'meta', 'INR', 'connected', 92, 'Asia/Kolkata', null::timestamptz),
             (2, 1, 'meta', 'USD', 'connected', 92, 'Asia/Kolkata', null),
             (3, 1, 'meta', 'INR', 'request_sent', 92, 'Asia/Kolkata', null),
             (4, 1, 'meta', 'INR', 'connected', 92, 'Asia/Kolkata', '2027-02-01'),
             (5, 6, 'meta', 'INR', 'connected', 92, 'Asia/Kolkata', null),
             (6, 1, 'meta', 'INR', 'connected', 12, 'Asia/Kolkata', null),
             (7, 1, 'google', 'INR', 'connected', 92, 'America/Los_Angeles', null)) v(n, b, platform, cur, status, own, zone, archived);
update public.brands set status = 'churned' where id = 'b0000000-0000-4000-8000-000000000006';

select is((select string_agg(r.code || ' ' || r.bucket || ' ' || a.severity, ', ' order by r.code) from alerts.registry_ads() r join public.alert_rules a on a.code = r.code),
  'ad_account_disconnected 15m high, ad_spend_cap hourly medium, budget_pacing_off daily medium, creative_fatigue daily low, roas_below_floor daily medium, tracking_check_due daily medium',
  'the six rules are registered, with the spec''s severity');

-- ---------------------------------------------------------------- ad_spend_cap: Mon 15 Mar, 12:00 IST = 06:30 UTC
select pg_temp.read_at('2027-03-15 06:30+00');
select pg_temp.spent(n, '2027-03-15 06:30+00', 849900) from unnest(array[1, 2, 3, 4, 5, 6]) n;
select pg_temp.run('ad_spend_cap', '2027-03-15 06:31+00');
select is(pg_temp.keys('ad_spend_cap'), '', '84.99% of the cap: nothing');
select pg_temp.spent(n, '2027-03-15 07:30+00', 850000) from unnest(array[1, 2, 3, 4, 5, 6]) n;
select pg_temp.read_at('2027-03-15 07:30+00');
select pg_temp.run('ad_spend_cap', '2027-03-15 07:31+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:near, 06:2027-03-15:near',
  '85%: raised; not for the account in dollars, the awaited one, the archived one, or the one of a brand that left');
select is((select severity || ' ' || right(owner_id::text, 2) || ' ' || title || ' | ' || detail || ' | ' || link_path from pg_temp.live('ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:near')),
  'medium 92 Near the daily cap: Meta | Today''s spend is at 85% of the daily cap. The panel does not pause anything: decide in Ads Manager. | /agency/ads/54000000-0000-4000-8000-000000000001',
  'medium, for the ads owner, with a link to the account');
select is(pg_temp.told('ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:near'), 'alert_raised 92', 'only the ads owner is told at 85%');
select is((select right(owner_id::text, 2) from pg_temp.live('ad_spend_cap:' || pg_temp.a(6) || ':2027-03-15:near')), '91',
  'an owner who cannot open the account: the Performance Ads Team Lead has it');
select pg_temp.run('ad_spend_cap', '2027-03-15 07:46+00');
select is((select count(*)::int from public.alerts where rule_code = 'ad_spend_cap'), 2, 'dedupe: the next run opens nothing');
select pg_temp.spent(1, '2027-03-15 08:30+00', 1000000);
select pg_temp.read_at('2027-03-15 08:30+00');
select pg_temp.run('ad_spend_cap', '2027-03-15 08:31+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:over, 06:2027-03-15:near', '100%: the next step takes the place of the first, one alert at a time');
select is((select severity::text || ' ' || title from pg_temp.live('ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:over')), 'high Daily cap reached: Meta', 'at 100% it is high');
select is(pg_temp.told('ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:over'), 'alert_escalated 03, alert_raised 92', 'the owner is told again, and the Digital Marketing Head at once');
select is(pg_temp.mine(3, 'ad_spend_cap'), 'Daily cap reached: Meta escalated', 'P4-T12: it is among the Digital Marketing Head''s alerts, though it is at level 0');
select is(pg_temp.mine(92, 'ad_spend_cap') || ' / ' || coalesce(pg_temp.mine(2, 'ad_spend_cap'), 'none'), 'Daily cap reached: Meta owner / none',
  'and the owner''s; not among those of the Business Head, who was not told');
select is((select a.escalation_level || ' ' || string_agg(e.kind || ' ' || coalesce(e.note, '-'), ', ' order by e.kind) from public.alerts a join public.alert_events e on e.alert_id = a.id
           where a.dedupe_key = 'ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:over' group by a.escalation_level), '0 escalated For the Digital Marketing Head: ' || alerts.name_of(pg_temp.p(3)) || '; told 1 of 1, raised -',
  'the alert''s history says so, and its owner may still say "I''m on it"');
select is((select string_agg(pg_temp.sees(p, 'ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:over')::text, '' order by p) from unnest(array[2, 8, 11, 13, 14, 92]) p),
  '110001', 'seen by the Business Head, the brand''s Account Manager and the owner; not by HR, Finance or the Portal Admin');
-- One account of another client cannot be read, so the whole source counts as late. This one was read: it is judged by itself.
insert into public.sync_runs (provider, job, status, started_at, finished_at, up_to_date)
values ('meta', 'meta.spend.hourly', 'ok', '2027-03-15 08:00+00', '2027-03-15 08:01+00', false);
select ok(alerts.source_stale('meta', '2027-03-15 09:00+00'), 'the Meta source is late');
select pg_temp.spent(6, '2027-03-15 08:45+00', 1500000);
select pg_temp.run('ad_spend_cap', '2027-03-15 09:00+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:over, 06:2027-03-15:over', 'the broken account of another client silences nobody: 06 goes on to 100%');
update public.ad_accounts set daily_cap = 5000000 where id = pg_temp.a(1);
select pg_temp.run('ad_spend_cap', '2027-03-15 09:15+00');
select is(pg_temp.keys('ad_spend_cap'), '06:2027-03-15:over', 'the cap raised clears it, also while the source is late');
select is((select resolution_note from public.alerts where dedupe_key = 'ad_spend_cap:' || pg_temp.a(1) || ':2027-03-15:over'),
  'Cleared: a new day began, the cap was raised, or the spend reached the next step.', 'and says why');
update public.sync_runs set up_to_date = true where job = 'meta.spend.hourly';
update public.ad_accounts set daily_cap = 1000000 where id = pg_temp.a(1);
-- The account itself was not read for more than 3 hours (08:30 to 11:31).
select pg_temp.run('ad_spend_cap', '2027-03-15 11:31+00');
select is(pg_temp.keys('ad_spend_cap'), '06:2027-03-15:over', 'an account not read for over 3 hours raises nothing new; what is open stays');
update public.ad_accounts set daily_cap = 1111111 where id = pg_temp.a(1);
select pg_temp.read_at('2027-03-15 11:30+00');
select pg_temp.run('ad_spend_cap', '2027-03-15 11:31+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:near, 06:2027-03-15:over', 'read again: 90% of the new cap is raised');
select pg_temp.spent(1, '2027-03-15 12:00+00', 1666667);
select pg_temp.run('ad_spend_cap', '2027-03-15 15:00+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:over, 06:2027-03-15:over', 'the read broke off after the spend: 85% is never closed without 100% taking its place');
select pg_temp.run('ad_spend_cap', '2027-03-15 15:15+00');
select is(pg_temp.keys('ad_spend_cap'), '01:2027-03-15:over, 06:2027-03-15:over', 'and 100% stays while nothing newer is read');
update public.ad_accounts set daily_cap = 1000000 where id = pg_temp.a(1);
select pg_temp.read_at('2027-03-15 18:31+00');
select pg_temp.run('ad_spend_cap', '2027-03-15 18:31+00');
select is(pg_temp.keys('ad_spend_cap'), '', 'after midnight in India yesterday''s spend counts no more');
-- Los Angeles: 15 March runs from 07:00 UTC that day to 07:00 UTC the next.
select pg_temp.spent(7, '2027-03-16 05:00+00', 900000);
select pg_temp.read_at('2027-03-16 05:00+00');
select pg_temp.run('ad_spend_cap', '2027-03-16 05:01+00');
select is(pg_temp.keys('ad_spend_cap'), '07:2027-03-15:near', 'another time zone: the account''s own day');
select is((select title || ' | ' || detail from pg_temp.live('ad_spend_cap:' || pg_temp.a(7) || ':2027-03-15:near')),
  'Near the daily cap: Google Ads | Today''s spend is at 90% of the daily cap. The panel does not pause anything: decide in Google Ads.', 'Google Ads by its name');
select pg_temp.read_at('2027-03-16 07:01+00');
select pg_temp.run('ad_spend_cap', '2027-03-16 07:01+00');
select is(pg_temp.keys('ad_spend_cap'), '', 'and it clears when that day ends');

-- The Digital Marketing Head owns the account: one alert, told once.
update public.ad_accounts set owner_id = pg_temp.p(3) where id = pg_temp.a(1);
select pg_temp.spent(1, '2027-03-16 08:00+00', 1000000);
select pg_temp.read_at('2027-03-16 08:00+00');
select pg_temp.run('ad_spend_cap', '2027-03-16 08:01+00');
select is(pg_temp.told('ad_spend_cap:' || pg_temp.a(1) || ':2027-03-16:over'), 'alert_raised 03', 'the Digital Marketing Head owns it: told once, as the owner');
update public.ad_accounts set owner_id = pg_temp.p(92) where id = pg_temp.a(1);

-- ---------------------------------------------------------------- roas_below_floor: Tue 16 Mar, 08:00 IST = 02:30 UTC
insert into public.ad_metrics_daily (ad_account_id, date, spend, revenue)
select pg_temp.a(v.n), v.d::date, v.s, v.r from (values
  (1, '2027-03-15', 1000000, 1999900), (2, '2027-03-15', null, null), (6, '2027-03-15', 200000, 0)) v(n, d, s, r);
select pg_temp.read_at('2027-03-16 02:00+00');
select pg_temp.run('roas_below_floor', '2027-03-16 02:30+00');
select is(pg_temp.keys('roas_below_floor'), '01', 'under the default floor of 2.0; not at 2,000 rupees of spend or less, nor in dollars');
select is((select severity || ' ' || detail from pg_temp.live('roas_below_floor:' || pg_temp.a(1))), 'medium ROAS on Mon 15 Mar was 1.99, the floor is 2.00. Conversions of the last days still come in, so it may go up.',
  'the day, the ratio (cut, not rounded up to the floor) and the floor');
update public.ad_accounts set roas_floor = 1.99 where id = pg_temp.a(1);
select pg_temp.run('roas_below_floor', '2027-03-16 02:31+00');
select is(pg_temp.keys('roas_below_floor'), '', 'a floor of its own is used');
update public.ad_accounts set roas_floor = 3 where id = pg_temp.a(1);
select pg_temp.run('roas_below_floor', '2027-03-16 02:32+00');
select pg_temp.run('roas_below_floor', '2027-03-17 02:30+00');
select is(pg_temp.keys('roas_below_floor') || ' ' || pg_temp.told('roas_below_floor:' || pg_temp.a(1)), '01 alert_raised 92, alert_raised 92',
  'one bad day, and the next was not read: that is no second day, so only the owner knows');
insert into public.ad_metrics_daily (ad_account_id, date, spend, revenue) values (pg_temp.a(1), '2027-03-16', 1000000, 2900000);
select pg_temp.read_at('2027-03-17 02:40+00');
select pg_temp.run('roas_below_floor', '2027-03-17 02:41+00');
select is(pg_temp.keys('roas_below_floor'), '01:again', 'two bad days in a row: the second step takes the place of the first');
select is(pg_temp.told('roas_below_floor:' || pg_temp.a(1) || ':again'), 'alert_escalated 03, alert_raised 92', 'and the Digital Marketing Head is told');
select ok(pg_temp.mine(3, 'roas_below_floor') like '%escalated', 'P4-T12: and has it among their alerts');
select ok(coalesce(pg_temp.mine(8, 'roas_below_floor'), 'none') = 'none', 'the Account Manager, who only reads it, has not');
update public.ad_metrics_daily set revenue = 9000000 where ad_account_id = pg_temp.a(1) and date = '2027-03-15';
select pg_temp.run('roas_below_floor', '2027-03-18 02:30+00');
select is((select dedupe_key || ' ' || split_part(detail, ' Conv', 1) from pg_temp.live('roas_below_floor:' || pg_temp.a(1) || ':again')),
  'roas_below_floor:' || pg_temp.a(1) || ':again ROAS on Tue 16 Mar was 2.90, the floor is 3.00.',
  'the 17th was not read: it stays, on the last day that was, also when the first day''s conversions came in later');
insert into public.ad_metrics_daily (ad_account_id, date, spend, revenue) values (pg_temp.a(1), '2027-03-17', 1000000, 3000000);
select pg_temp.read_at('2027-03-18 02:35+00');
select pg_temp.run('roas_below_floor', '2027-03-18 02:36+00');
select is(pg_temp.keys('roas_below_floor'), '', 'at the floor again: cleared');
update public.ad_accounts set objective = 'leads', roas_floor = 5 where id = pg_temp.a(1);
select pg_temp.run('roas_below_floor', '2027-03-18 02:37+00');
select is(pg_temp.keys('roas_below_floor'), '', 'only sales accounts have a ROAS floor');

-- ---------------------------------------------------------------- budget_pacing_off: 310,000 rupees a month, 10,000 a day
delete from public.ad_metrics_daily where ad_account_id::text like '54%';
insert into public.ad_metrics_daily (ad_account_id, date, spend)
select pg_temp.a(n), '2027-03-01'::date + i, case n when 1 then 799000 when 6 then 1110000 else 800000 end
from unnest(array[1, 4, 5, 6]) n, generate_series(0, 4) i;
select pg_temp.read_at('2027-03-05 02:00+00');
select pg_temp.run('budget_pacing_off', '2027-03-05 02:30+00');
select is(pg_temp.keys('budget_pacing_off'), '', 'four whole days: too early to judge');
select pg_temp.read_at('2027-03-06 02:00+00');
update public.ad_accounts set history_read_at = null where id = pg_temp.a(6);
select pg_temp.run('budget_pacing_off', '2027-03-06 02:30+00');
select is(pg_temp.keys('budget_pacing_off'), '01:2027-03', 'after day 5: 79.9% is under the band; an account whose first read is not finished is left alone');
select is((select severity || ' ' || title || ' | ' || detail from pg_temp.live('budget_pacing_off:' || pg_temp.a(1) || ':2027-03')),
  'medium Spending too slowly: Meta | After 5 days the month''s spend is at 79% of its pace. The band is 80 to 110% of the monthly budget.', 'what it says; under the band is never rounded into it');
update public.ad_accounts set history_read_at = '2027-03-06' where id = pg_temp.a(6);
select pg_temp.run('budget_pacing_off', '2027-03-06 02:31+00');
select is(pg_temp.keys('budget_pacing_off'), '01:2027-03, 06:2027-03', '111% is over the band');
update public.ad_metrics_daily set spend = 800000 where ad_account_id = pg_temp.a(1);
update public.ad_metrics_daily set spend = 1100000 where ad_account_id = pg_temp.a(6);
select pg_temp.run('budget_pacing_off', '2027-03-06 02:32+00');
select is(pg_temp.keys('budget_pacing_off'), '', 'exactly 80% and 110% are inside: cleared');
update public.ad_metrics_daily set spend = 100 where ad_account_id = pg_temp.a(1);
select pg_temp.run('budget_pacing_off', '2027-03-07 02:30+00');
select is(pg_temp.keys('budget_pacing_off'), '', 'yesterday was not read: nothing new');
update public.ad_metrics_daily set spend = 800000 where ad_account_id = pg_temp.a(1);
-- The budget plan of the brand (P3-T10) stands in only for a brand's one account of a platform.
update public.ad_accounts set monthly_budget = null where id = pg_temp.a(1);
insert into public.budget_plans (brand_id, month, total, splits, status, approved_by, approved_at) values
  ('b0000000-0000-4000-8000-000000000001', '2027-03-01', 100000000,
   '[{"channel": "Meta", "share_pct": 62, "reason": "Best"}, {"channel": "Google", "share_pct": 38, "reason": "Search"}]', 'draft', null, null);
update public.budget_plans set status = 'approved', approved_by = pg_temp.p(8), approved_at = now()
where brand_id = 'b0000000-0000-4000-8000-000000000001' and month = '2027-03-01';
select is((select concat_ws(' ', budget_from, plan_amount, platform_accounts) from private.ads_state('2027-03-06 02:32+00') where ad_account_id = pg_temp.a(1)),
  '62000000 4', 'four accounts on Meta: the plan''s share is the budget of none of them');
update public.ad_accounts set archived_at = now() where id in (pg_temp.a(2), pg_temp.a(3), pg_temp.a(6));
select pg_temp.run('budget_pacing_off', '2027-03-06 02:33+00');
select is((select detail from pg_temp.live('budget_pacing_off:' || pg_temp.a(1) || ':2027-03')),
  'After 5 days the month''s spend is at 40% of its pace. The band is 80 to 110% of the approved budget plan.', 'one account: the approved plan''s share is its budget');
update public.budget_plans set total = 100000001 where brand_id = 'b0000000-0000-4000-8000-000000000001' and month = '2027-03-01';
select pg_temp.run('budget_pacing_off', '2027-03-06 02:34+00');
select is(pg_temp.keys('budget_pacing_off'), '', 'a plan that is a draft again is no budget');
update public.ad_accounts set monthly_budget = 31000000 where id = pg_temp.a(1);
update public.ad_accounts set archived_at = null where id in (pg_temp.a(2), pg_temp.a(3), pg_temp.a(6));
update public.ad_metrics_daily set spend = 100 where ad_account_id = pg_temp.a(1);
select pg_temp.run('budget_pacing_off', '2027-03-06 04:30+00');
select pg_temp.read_at('2027-03-09 04:00+00');
select pg_temp.run('budget_pacing_off', '2027-03-09 04:30+00');
select is((select escalation_level || ' ' || (select string_agg(distinct right(n.recipient_id::text, 2), ',') from public.notifications n where n.alert_id = x.id and n.kind = 'alert_escalated')
           from pg_temp.live('budget_pacing_off:' || pg_temp.a(1) || ':2027-03') x), '2 03', 'after a working day: the Digital Marketing Head');

-- ---------------------------------------------------------------- ad_account_disconnected
delete from public.integration_connections where provider = 'meta';
insert into public.integration_connections (id, provider, status) values ('54000000-0000-4000-8000-0000000000c1', 'meta', 'connected');
select pg_temp.run('ad_account_disconnected', '2027-03-15 06:00+00');
select is(pg_temp.keys('ad_account_disconnected'), '', 'connected and awaited accounts: nothing');
update public.ad_accounts set connection_status = 'token_expired' where id in (pg_temp.a(1), pg_temp.a(4), pg_temp.a(5), pg_temp.a(6));
update public.ad_accounts set connection_status = 'payment_issue' where id = pg_temp.a(2);
update public.sync_runs set up_to_date = false where job = 'meta.spend.hourly';
select pg_temp.run('ad_account_disconnected', '2027-03-15 06:15+00');
select is(pg_temp.keys('ad_account_disconnected'), '01, 02, 06, c1:admin',
  'raised although the refused token made the source late, also in dollars; not for an archived account or a brand that left');
select is((select string_agg(severity || ' ' || right(owner_id::text, 2) || ' ' || detail, ' ' order by dedupe_key) from public.alerts
           where dedupe_key in ('ad_account_disconnected:' || pg_temp.a(1), 'ad_account_disconnected:54000000-0000-4000-8000-0000000000c1:admin')),
  'high 92 The token was refused or has expired. high 14 1 account: the platform reports a payment problem; 2 accounts: the token was refused or has expired.',
  'the ads owner has the account; the Portal Admin the connection, with a count');
select is((select concat_ws(' ', brand_id, record_type, link_path) from pg_temp.live('ad_account_disconnected:54000000-0000-4000-8000-0000000000c1:admin')),
  'integration_connection /admin/integrations', 'and the Portal Admin''s names no brand');
select pg_temp.run('ad_account_disconnected', '2027-03-16 06:16+00');
select is(pg_temp.told('ad_account_disconnected:' || pg_temp.a(1)) || ' / ' || pg_temp.told('ad_account_disconnected:' || pg_temp.a(6)) || ' / '
          || pg_temp.told('ad_account_disconnected:54000000-0000-4000-8000-0000000000c1:admin'),
  'alert_escalated 03, alert_raised 92 / alert_escalated 03, alert_raised 91 / alert_raised 14', 'after a working day: the Digital Marketing Head, once for each account');
update public.ad_accounts set connection_status = 'connected' where id::text like '54%' and connection_status in ('token_expired', 'payment_issue');
select pg_temp.run('ad_account_disconnected', '2027-03-16 06:30+00');
select is(pg_temp.keys('ad_account_disconnected'), '', 'connected again: cleared');
update public.sync_runs set up_to_date = true where job = 'meta.spend.hourly';

-- ---------------------------------------------------------------- creative_fatigue
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name, status, frequency_7d, ctr_change_pct, fatigued)
select pg_temp.a(v.n), pg_temp.a(v.acc), 't54-' || v.n, 'HIDDENNAME ad', v.st, 3.6, -41.4, v.f
from (values (101, 1, 'active', true), (102, 1, 'paused', true), (103, 1, 'active', false), (104, 1, 'active', null), (105, 4, 'active', true)) v(n, acc, st, f);
select pg_temp.run('creative_fatigue', '2027-03-17 02:30+00');
select is(pg_temp.keys('creative_fatigue'), '', 'yesterday was not read: nothing new');
select pg_temp.read_at('2027-03-17 02:00+00');
insert into public.sync_runs (provider, job, status, started_at, finished_at, up_to_date)
values ('meta', 'meta.insights.daily', 'ok', '2027-03-17 01:00+00', '2027-03-17 01:01+00', false);
select pg_temp.run('creative_fatigue', '2027-03-17 02:30+00');
select is(pg_temp.keys('creative_fatigue'), '', 'nor while the nightly job is late, where the signs come from');
update public.sync_runs set up_to_date = true where job = 'meta.insights.daily';
-- P5: the social job shares the connection, and nothing here reads it.
insert into public.sync_runs (provider, job, status, started_at, finished_at, up_to_date)
values ('meta', 'meta.social.daily', 'ok', '2027-03-17 01:10+00', '2027-03-17 01:11+00', false);
select ok(alerts.source_stale('meta', '2027-03-17 02:31+00'), 'the social job is late, so Meta as a whole is');
select is((select count(*)::int from private.sync_jobs() j where j.job in ('meta.insights.daily', 'google_ads.metrics.daily')), 2, 'the two jobs the rule asks for are real ones');
select pg_temp.run('creative_fatigue', '2027-03-17 02:31+00');
select is((select string_agg(right(record_id::text, 3), ',') from public.alerts where rule_code = 'creative_fatigue' and state = 'open'), '101',
  'an active, tired ad; not a paused one, one that is fine or not known, nor one of an archived account');
select is((select severity || ' ' || record_type || ' ' || detail || ' ' || link_path || '?' || split_part(link_query, '&', 1) from pg_temp.live('creative_fatigue:' || pg_temp.a(101))),
  'low ad_creative People saw this ad 3.6 times on average in 7 days, and its CTR fell by 41% in a week. Ask Studio for a replacement: the account''s page starts the handoff. '
  '/agency/ads/54000000-0000-4000-8000-000000000001?ad=54000000-0000-4000-8000-000000000101', 'why, and where');
select pg_temp.run('creative_fatigue', '2027-03-18 02:32+00');
select is(pg_temp.told('creative_fatigue:' || pg_temp.a(101)), 'alert_escalated 91, alert_raised 92', 'not read since: it stays, and goes on to the Performance Ads Team Lead; Studio could not open it, and gets a handoff');
update public.ad_creatives set status = 'paused' where id = pg_temp.a(101);
select pg_temp.run('creative_fatigue', '2027-03-18 02:33+00');
select is((select state::text from public.alerts where dedupe_key = 'creative_fatigue:' || pg_temp.a(101)), 'auto_resolved', 'paused: cleared');

-- ---------------------------------------------------------------- tracking_check_due
insert into public.ad_campaigns (id, ad_account_id, external_id, name, status, priority) values
  (pg_temp.a(201), pg_temp.a(1), '201', 'HIDDENNAME c', 'ACTIVE', true), (pg_temp.a(202), pg_temp.a(2), '202', 'c', 'PAUSED', true),
  (pg_temp.a(203), pg_temp.a(6), '203', 'c', 'ACTIVE', false), (pg_temp.a(204), pg_temp.a(7), '204', 'c', 'ENABLED', true);
select pg_temp.run('tracking_check_due', '2027-03-17 02:30+00');
select is(pg_temp.keys('tracking_check_due'), '01, 07', 'a priority campaign that runs, on either platform; not a paused one, nor one that is no priority');
select is((select severity || ' ' || detail from pg_temp.live('tracking_check_due:' || pg_temp.a(1))), 'medium A priority campaign is running. The tracking was never checked.',
  'never checked is said so');
select pg_temp.run('tracking_check_due', '2027-03-18 02:31+00');
select is(pg_temp.told('tracking_check_due:' || pg_temp.a(1)), 'alert_escalated 91, alert_raised 92', 'after a working day: the Performance Ads Team Lead');
insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok) values (pg_temp.a(1), '2027-03-18', pg_temp.p(92), false);
select pg_temp.run('tracking_check_due', '2027-03-24 04:30+00');
select is(pg_temp.keys('tracking_check_due'), '07', 'checked: cleared, for six days');
select pg_temp.run('tracking_check_due', '2027-03-25 02:30+00');
select is((select detail from pg_temp.live('tracking_check_due:' || pg_temp.a(1))), 'A priority campaign is running. The last check was on Thu 18 Mar.', 'due again on the seventh day');

-- ---------------------------------------------------------------- text and reach
select is((select count(*)::int from public.alerts a left join public.alert_events e on e.alert_id = a.id
           where concat(a.title, a.detail, a.link_path, a.link_query, e.note) like '%HIDDENNAME%'), 0, 'no name from a platform is in an alert');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
           cross join unnest(array['private.ads_state(timestamptz,uuid[])', 'alerts.ads_watched(timestamptz)', 'alerts.ads_owner(uuid,uuid)',
                                   'alerts.is_open(text)', 'alerts.registry_ads()']) f
           where has_function_privilege(r, f, 'execute')), 0, 'nobody but the owner calls what the rules read');
update public.departments set lead_person_id = null where code = 'performance_ads';
select is(right(alerts.ads_owner(null, pg_temp.a(1))::text, 2), '03', 'no owner and no Team Lead: the Digital Marketing Head');

select * from finish();
rollback;
