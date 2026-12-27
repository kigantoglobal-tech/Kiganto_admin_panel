-- P3-T04: ad accounts entered in the panel, their limits, archive, change log, tracking checks and the figures of the
-- Ads pages (20261226190000_32_ads_pages). Fictional rows, in a rolled-back transaction.
-- Order of the roles in every matrix: founder, bh, dmh, oh, hos, exec, ops, am, tl (social media), emp (social media),
-- hr, talent, fin, admin. Reach (rls/16_agency): b1 is read by founder, bh, dmh, hos, am, tl, emp and written by dmh,
-- tl, emp; b3 is read by founder, bh, dmh, hos, am and written by dmh.
begin;
select plan(82);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.a(n int) returns uuid language sql immutable as $$
  select ('32000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as that person, always undone: the rows, or the SQLSTATE (and its message).
create function pg_temp.try(n int, q text, words boolean default true) returns text language plpgsql as $$
declare
  k bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics k = row_count;
    raise exception using errcode = 'XT032', message = k::text;
  exception
    when sqlstate 'XT032' then res := sqlerrm;
    when others then res := sqlstate || case when words then ': ' || sqlerrm else '' end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(pg_temp.try(n, q, false), ' ' order by n) from generate_series(1, 14) n;
$$;
-- One value as that person.
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- 1 on b1 (Meta), 2 on b3 (Google Ads), 3 on b1 in dollars, 4 on b1 with access awaited. Read a moment ago, except 4.
insert into public.ad_accounts (id, brand_id, platform, external_id, name, currency, connection_status, objective, daily_cap, monthly_budget, last_synced_at, history_read_at) values
  (pg_temp.a(1), pg_temp.b(1), 'meta', '320001', 'Demo Meta', 'INR', 'connected', 'sales', 1000000, 3000000000, now(), now()),
  (pg_temp.a(2), pg_temp.b(3), 'google', '320002', 'Demo Google', 'INR', 'connected', 'leads', null, null, now(), now()),
  (pg_temp.a(3), pg_temp.b(1), 'meta', '320003', 'Demo export', 'USD', 'connected', 'sales', null, null, now(), now()),
  (pg_temp.a(4), pg_temp.b(1), 'meta', '320004', null, 'INR', 'request_sent', null, null, null, null, null);
insert into public.ad_campaigns (id, ad_account_id, external_id, name, status) values
  (pg_temp.a(11), pg_temp.a(1), '11', '<script>alert(1)</script>', 'ACTIVE'), (pg_temp.a(12), pg_temp.a(1), '12', 'Other', 'PAUSED'),
  (pg_temp.a(21), pg_temp.a(2), '21', 'Search', 'ENABLED');
create temp view day as select (now() at time zone 'Asia/Kolkata')::date as today;
-- Two days that an average of ratios gets wrong: 1,000 spent for 5,000, and 9,000 for 9,000. ROAS is 1.4, not 3.0.
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue)
select v.acc, v.c, today - v.ago, v.s, v.i, v.k, v.r, v.l, v.r, v.rev from day,
  (values (pg_temp.a(1), null::uuid, 1, 100000, 1000, 50, 5, 1, 500000), (pg_temp.a(1), null, 2, 900000, 99000, 950, 9, 2, 900000),
          (pg_temp.a(1), pg_temp.a(11), 1, 60000, 600, 30, 3, 1, 300000), (pg_temp.a(1), pg_temp.a(12), 1, 40000, 400, 20, 2, 0, 200000),
          (pg_temp.a(1), pg_temp.a(11), 9, 70000, 700, 35, 1, 0, 0),
          (pg_temp.a(1), null, 30, 11, 1, 1, 0, 0, 0), (pg_temp.a(1), null, 31, 1000000000, 1, 1, 0, 0, 0), (pg_temp.a(1), null, 0, 77, 1, 1, 0, 0, 0),
          (pg_temp.a(2), null, 1, 5000, 10, 1, 1, 1, 0),
          (pg_temp.a(3), null, 1, null, 2000, 20, 4, 0, null)) v(acc, c, ago, s, i, k, r, l, rev);
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today) values
  (pg_temp.a(1), now(), 850000), (pg_temp.a(1), now() - interval '2 days', 999999999);

-- ================================================================ who may do what
select is(pg_temp.matrix('select 1 from public.ad_accounts where id::text like ''32%'''), '4 4 4 4 4 0 0 4 3 3 0 0 0 0', 'the accounts each role reads (P1-T04, unchanged) (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.ads_accounts() where ad_account_id::text like ''32%'''), '4 4 4 4 4 0 0 4 3 3 0 0 0 0', 'ads_accounts: exactly those (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.ads_totals() where ad_account_id::text like ''32%'' and period = ''yesterday'''), '4 4 4 4 4 0 0 4 3 3 0 0 0 0', 'ads_totals: exactly those (Q-35: the Operations Head too)');
select is(pg_temp.matrix(format('select 1 from public.ads_totals(null, %L, true) where period = ''yesterday''', pg_temp.a(1))), '2 2 2 2 2 0 0 2 2 2 0 0 0 0', 'its campaigns: as the account (Q-35: the Operations Head too)');
select is(pg_temp.matrix(format('select 1 from public.ads_accounts(%L)', pg_temp.b(3))), '1 1 1 1 1 0 0 1 0 0 0 0 0 0', 'of one brand: only its readers (Q-35: the Operations Head too)');
select is((select count(*)::int from unnest(array['ads_accounts(uuid)', 'ads_totals(uuid,uuid,boolean)', 'set_ad_account_archived(uuid,boolean)', 'can_set_ad_limits(uuid)']) f
           cross join unnest(array['anon', 'service_role']) r where r = 'anon' and has_function_privilege(r, 'public.' || f, 'execute')), 0, 'anon calls none of them');
select is(pg_temp.matrix(format($q$ insert into public.ad_accounts (brand_id, platform, external_id, currency, time_zone) values (%L, 'google', '3200099', 'INR', 'Asia/Kolkata') $q$, pg_temp.b(1))),
  '1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501', 'an account is entered by the Digital Marketing Head, a Team Lead and an Employee in reach (docs/04 §3) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format($q$ insert into public.ad_accounts (brand_id, platform, external_id, daily_cap) values (%L, 'google', '3200099', 100) $q$, pg_temp.b(1))),
  '1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'with a cap: not by the Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format('update public.ad_accounts set daily_cap = 2000000 where id = %L', pg_temp.a(1))), '1 1 1 0 0 0 0 0 1 42501 0 0 0 0', 'the cap: the Team Lead and the Digital Marketing Head (P2-T11: the Founder and the Business Head too)');
select is((select string_agg(c || '=' || pg_temp.try(10, format('update public.ad_accounts set %I = %s where id = %L', c, v, pg_temp.a(1)), false), ' ' order by c)
           from (values ('monthly_budget', '5'), ('roas_floor', '3'), ('cpl_target', '5'), ('cpa_target', '5'), ('objective', '''leads'''), ('owner_id', quote_literal(pg_temp.p(10)))) x(c, v)),
  'cpa_target=42501 cpl_target=42501 monthly_budget=42501 objective=42501 owner_id=42501 roas_floor=42501', 'nor budget, targets, objective or owner by the Employee');
select is(pg_temp.matrix(format('update public.ad_accounts set time_zone = ''Asia/Dubai'' where id = %L', pg_temp.a(4))), '1 1 1 0 0 0 0 0 1 42501 0 0 0 0',
  'the time zone, before the first read: the Team Lead and the Digital Marketing Head, not the Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format('update public.ad_accounts set time_zone = ''America/Denver'' where id = %L', pg_temp.a(1))), '22023 22023 22023 0 0 0 0 0 22023 22023 0 0 0 0',
  'after it: nobody, so nobody moves midnight under an open alert (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format('select 1 from (select public.set_ad_account_archived(%L, true)) x', pg_temp.a(1))),
  '1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'archived by the Team Lead or the Digital Marketing Head (P2-T11: the Founder and the Business Head too)');
select is((select string_agg(pg_temp.val(n, format('select public.can_set_ad_limits(%L)', pg_temp.b(1)))::boolean::int::text, '' order by n) from generate_series(1, 14) n), '11100000100000', 'can_set_ad_limits says the same (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix('delete from public.ad_accounts'), repeat('42501 ', 13) || '42501', 'nobody deletes an account');

-- ================================================================ the rules of an account
select is((select concat_ws(' ', connection_status, currency, time_zone) from public.ad_accounts where id = pg_temp.a(4)), 'request_sent INR Asia/Kolkata', 'the defaults');
select is(pg_temp.try(3, format($q$ insert into public.ad_accounts (brand_id, platform, external_id, connection_status) values (%L, 'meta', '3200099', 'connected') $q$, pg_temp.b(1))),
  '42501: A new ad account starts as access requested; the platform says when it is connected', 'nobody types that it is connected');
select is((select string_agg(pg_temp.try(3, format($q$ insert into public.ad_accounts (brand_id, platform, external_id) values (%L, 'meta', %L) $q$, pg_temp.b(1), x), false), ' ' order by n)
           from unnest(array['act_3200099', '320-009-9999', '0320', '320001']) with ordinality t(x, n)), '23514 23514 23514 23505', 'act_, dashes, a leading zero, and a number entered already');
select is(pg_temp.try(3, format('update public.ad_accounts set external_id = ''3299'' where id = %L', pg_temp.a(1))), '22023: This account has been read, so its number stays', 'a number that was read stays');
select is(pg_temp.try(3, format('update public.ad_accounts set external_id = ''3299'', platform = ''google'' where id = %L', pg_temp.a(4))), '1', 'one that was never read is corrected');
select is(pg_temp.try(3, format('update public.ad_accounts set brand_id = %L where id = %L', pg_temp.b(3), pg_temp.a(1))), '1', 'an account entered on the wrong brand is moved');
select is(pg_temp.try(3, format('update public.ad_accounts set time_zone = ''Mars/Base'' where id = %L', pg_temp.a(4))), '22023: This is not a time zone', 'a time zone that does not exist');
select is(pg_temp.try(3, format('update public.ad_accounts set time_zone = ''IST'' where id = %L', pg_temp.a(4))), '22023: This is not a time zone', 'a short name that means several');
select is(pg_temp.try(3, format('update public.ad_accounts set daily_cap = 5 where id = %L', pg_temp.a(3))), '22023: Caps, budgets and targets are in rupees, and this account is not', 'no rupee cap on an account in dollars');
select is(pg_temp.try(3, format($q$ insert into public.ad_accounts (brand_id, platform, external_id, currency, daily_cap) values (%L, 'meta', '3200099', 'USD', 5) $q$, pg_temp.b(1))),
  '22023: Caps, budgets and targets are in rupees, and this account is not', 'nor on a new one');
select is(pg_temp.try(3, format('update public.ad_accounts set roas_floor = 3 where id = %L', pg_temp.a(3))), '1', 'a ROAS floor has no currency');
select is((select string_agg(pg_temp.try(3, format('update public.ad_accounts set %s where id = %L', x, pg_temp.a(1)), false), ' ' order by n)
           from unnest(array['daily_cap = 0', 'monthly_budget = -1', 'roas_floor = ''NaN''', 'cpa_target = 10000000000001', 'daily_cap = null']) with ordinality t(x, n)), '23514 23514 23514 23514 1', 'a limit is above 0, or empty');

-- ================================================================ archive
select is(pg_temp.try(3, format('update public.ad_accounts set archived_at = now() where id = %L', pg_temp.a(1)), false), '42501', 'not by hand');
select lives_ok(format('update public.ad_accounts set archived_at = now(), archived_by = %L where id = %L', pg_temp.p(3), pg_temp.a(4)), 'account 4 is archived');
select is(pg_temp.try(3, format('update public.ad_accounts set daily_cap = 5 where id = %L', pg_temp.a(4))), '22023: This is archived. Bring it back before you change it', 'an archived account is not changed');
select is((select string_agg(external_id, ' ' order by external_id) from public.ads_sync_targets('meta') where external_id like '32000%'), '320001 320003', 'and not read any more');
select is(pg_temp.val(3, format('select public.set_ad_account_archived(%L, false)::text || ''back''', pg_temp.a(4))), 'back', 'brought back');
select is((select archived_at is null and archived_by is null from public.ad_accounts where id = pg_temp.a(4)), true, 'with nothing left over');
-- Account 1 was read all along, then lay in the archive for a while: nobody knows what it spent meanwhile.
select is(pg_temp.val(3, format('select public.set_ad_account_archived(%L, true)::text || ''gone''', pg_temp.a(1))), 'gone', 'account 1 is archived');
select is((select history_read_at is not null from public.ad_accounts where id = pg_temp.a(1)), true, 'its first read is remembered while it is there');
select is(pg_temp.val(3, format('select public.set_ad_account_archived(%L, false)::text || ''back''', pg_temp.a(1))), 'back', 'and brought back');
update public.ad_accounts set last_synced_at = now() where id = pg_temp.a(1);  -- the first hourly run
select is((select is_new from public.ads_sync_targets('meta') where external_id = '320001'), true, 'the next night reads 35 days back, as for a new one');
select is(pg_temp.val(3, format($q$ select string_agg(distinct concat_ws(' ', complete, coalesce(spend::text, 'none')), ',') from public.ads_totals(null, %L) $q$, pg_temp.a(1))), 'f none',
  'until then no sum is shown: the gap is not "nothing spent"');
select is((select coalesce(month_spend::text, 'none') || ' ' || coalesce(pace_pct::text, 'none') from private.ads_state(now(), array[pg_temp.a(1)])), 'none none', 'nor a pace');
update public.ad_accounts set history_read_at = now() where id = pg_temp.a(1);
select is(pg_temp.val(3, format('select public.set_ad_account_archived(%L, null)::text', pg_temp.a(4))), '22023: Say whether to archive the account or bring it back', 'null is no answer');
select is(position('a.archived_at is null and a.connection_status = ''connected''' in pg_get_functiondef('private.stale_sources(timestamptz)'::regprocedure)) > 0, true, 'an archived account is not counted as late');

-- ================================================================ sums (docs/02 F12, G-10, G-11)
select is(pg_temp.val(3, format($q$ select concat_ws(' ', spend, impressions, clicks, results, leads, purchases, revenue, complete) from public.ads_totals(null, %L) where period = 'last_7' $q$, pg_temp.a(1))),
  '1000000 100000 1000 14 3 14 1400000 t', 'last 7 days: sums, of the account''s own rows and not its campaigns'' as well');
select is(pg_temp.val(3, format($q$ select round(revenue::numeric / spend, 2) || ' ' || round((select avg(m.revenue::numeric / m.spend) from public.ad_metrics_daily m where m.ad_account_id = %L and m.campaign_id is null and m.date between first_day and last_day), 2)
    from public.ads_totals(null, %L) where period = 'last_7' $q$, pg_temp.a(1), pg_temp.a(1))), '1.40 3.00', 'ROAS is sum over sum (1.40); the average of the days would say 3.00');
select is(pg_temp.val(3, format($q$ select string_agg(period || ' ' || spend, ', ' order by period) from public.ads_totals(null, %L) where period <> 'month' $q$, pg_temp.a(1))),
  'last_30 1000011, last_7 1000000, yesterday 100000', 'whole days only, to yesterday; the 31st day back and today are not in it');
select is(pg_temp.val(3, format($q$ select (last_day - first_day + 1) || ' ' || (last_day = (now() at time zone 'Asia/Kolkata')::date - 1) from public.ads_totals(null, %L) where period = 'last_30' $q$, pg_temp.a(1))), '30 true', '30 days');
select is(pg_temp.val(3, format($q$ select string_agg(right(campaign_id::text, 2) || ' ' || spend || ' ' || revenue, ', ' order by campaign_id) from public.ads_totals(null, %L, true) where period = 'yesterday' $q$, pg_temp.a(1))),
  '11 60000 300000, 12 40000 200000', 'by campaign');
select is(pg_temp.val(3, format($q$ select count(*) from public.ads_totals(null, %L, true) where period = 'last_7' and campaign_id = %L and spend = 60000 $q$, pg_temp.a(1), pg_temp.a(11))), '1', 'a campaign''s own days');
select is(pg_temp.val(3, 'select 1 from public.ads_totals(null, null, true)'), '22023: ads_totals: campaigns are for one account', 'campaigns of everything at once are refused');
select is(pg_temp.val(3, format($q$ select concat_ws(' ', coalesce(spend::text, 'none'), coalesce(revenue::text, 'none'), impressions, clicks, complete) from public.ads_totals(null, %L) where period = 'yesterday' $q$, pg_temp.a(3))),
  'none none 2000 20 t', 'in dollars: no money, never 0; the counts stay');
select is(pg_temp.val(3, format($q$ select string_agg(distinct concat_ws(' ', complete, coalesce(spend::text, 'none'), coalesce(clicks::text, 'none')), ',') from public.ads_totals(null, %L) $q$, pg_temp.a(4))), 'f none none', 'never read: nothing, not 0');
update public.ad_metrics_daily set leads = null where ad_account_id = pg_temp.a(1) and campaign_id is null and date = (select today from day) - 2;
select is(pg_temp.val(3, format($q$ select concat_ws(' ', complete, coalesce(leads::text, 'none'), purchases) from public.ads_totals(null, %L) where period = 'last_7' $q$, pg_temp.a(1))), 't none 14',
  'one day without a number of leads: no sum of leads, never a smaller one');
delete from public.ad_metrics_daily where ad_account_id = pg_temp.a(2);
select is(pg_temp.val(3, format($q$ select concat_ws(' ', complete, spend, clicks) from public.ads_totals(null, %L) where period = 'last_7' $q$, pg_temp.a(2))), 't 0 0', 'read, and nothing ran: that is 0');
update public.ad_accounts set last_synced_at = (select today from day)::timestamp at time zone 'Asia/Kolkata' - interval '1 minute' where id = pg_temp.a(1);
select is(pg_temp.val(3, format($q$ select string_agg(distinct concat_ws(' ', complete, coalesce(spend::text, 'none')), ',') from public.ads_totals(null, %L) $q$, pg_temp.a(1))), 'f none', 'read last before yesterday ended: no part of a sum is shown');
update public.ad_accounts set last_synced_at = (select today from day)::timestamp at time zone 'Asia/Kolkata' where id = pg_temp.a(1);
select is(pg_temp.val(3, format($q$ select spend from public.ads_totals(null, %L) where period = 'yesterday' $q$, pg_temp.a(1))), '100000', 'read at midnight: yesterday is whole');
update public.ad_accounts set last_synced_at = now(), history_read_at = null where id = pg_temp.a(1);
select is(pg_temp.val(3, format($q$ select string_agg(period || ' ' || complete, ', ' order by period) from public.ads_totals(null, %L) where period <> 'month' $q$, pg_temp.a(1))),
  'last_30 false, last_7 false, yesterday false', 'the first nightly read is not finished: not even yesterday is sure');
update public.ad_accounts set history_read_at = now() where id = pg_temp.a(1);

-- ================================================================ today and the month (private.ads_state)
select is(pg_temp.val(3, format($q$ select concat_ws(' ', spend_today, round(cap_pct), cap_state, fresh, up_to_date, budget, budget_from) from public.ads_accounts() where ad_account_id = %L $q$, pg_temp.a(1))),
  '850000 85 near t t 3000000000 account', 'today''s newest snapshot against the cap');
select is(pg_temp.val(3, format($q$ select concat_ws(' ', coalesce(spend_today::text, 'none'), coalesce(cap_pct::text, 'none'), coalesce(budget::text, 'none')) from public.ads_accounts() where ad_account_id = %L $q$, pg_temp.a(3))), 'none none none', 'in dollars: none');
insert into public.ad_metrics_daily (ad_account_id, date, spend) select pg_temp.a(2), '2027-04-01'::date + i, 100000 from generate_series(0, 9) i;
update public.ad_accounts set monthly_budget = 3000000, last_synced_at = '2027-04-11 02:00+00' where id = pg_temp.a(2);
select is((select concat_ws(' ', today, last_day, month_spend, pace_days, pace_pct::numeric(9,2)) from private.ads_state('2027-04-11 02:00+00', array[pg_temp.a(2)])),
  '2027-04-11 2027-04-10 1000000 10 100.00', 'ten days of thirty and a third of the budget: 100% of pace');
select is((select concat_ws(' ', month_start, coalesce(pace_days::text, 'none'), coalesce(month_spend::text, 'none')) from private.ads_state('2027-05-01 02:00+00', array[pg_temp.a(2)])), '2027-05-01 none none', 'the 1st: no whole day yet');
select is((select up_to_date::text || ' ' || fresh from private.ads_state('2027-04-12 02:00+00', array[pg_temp.a(2)])), 'false false', 'not read since yesterday morning: not up to date');

select is((select coalesce(last_day::text, 'none') || ' ' || up_to_date || ' ' || fresh from private.ads_state(now(), array[pg_temp.a(4)])), 'none false false', 'never read: no last day, and not up to date');

-- ================================================================ what the sync says about an account (public.ads_sync_write)
create function pg_temp.sync(zone text) returns text language sql volatile as $$
  select public.ads_sync_write(pg_temp.a(1), json_build_array(json_build_object('kind', 'account', 'name', 'Demo Meta', 'currency', 'INR', 'status', 'connected', 'time_zone', zone))::jsonb)
         || ' ' || (select a.time_zone from public.ad_accounts a where a.id = pg_temp.a(1));
$$;
select is(pg_temp.sync('America/Los_Angeles'), '1 Asia/Kolkata', 'the row is written');
select is((select time_zone from public.ad_accounts where id = pg_temp.a(1)), 'America/Los_Angeles', 'the platform''s time zone replaces what somebody typed');
select is(pg_temp.sync('America/Los_Angeles'), '0 America/Los_Angeles', 'the same again writes nothing');
select is(pg_temp.sync('Mars/Base'), '0 America/Los_Angeles', 'a name Postgres does not know changes nothing and stops nothing');
select is(pg_temp.sync(null), '0 America/Los_Angeles', 'nor does none');
select is(pg_temp.sync('Asia/Calcutta'), '1 America/Los_Angeles', 'Google''s name for India''s zone is known too');
select is((select (now() at time zone time_zone) = (now() at time zone 'Asia/Kolkata') from public.ad_accounts where id = pg_temp.a(1)), true, 'and is the same zone');
update public.ad_accounts set time_zone = 'Asia/Kolkata' where id = pg_temp.a(1);

-- ================================================================ change log
select is(pg_temp.try(10, format($q$ insert into public.ad_change_log (ad_account_id, campaign_id, changed_by, change, reason, expected_effect) values (%L, %L, %L, 'Budget +10%%', 'ROAS held', 'More orders by Friday') $q$, pg_temp.a(1), pg_temp.a(11), pg_temp.p(10))), '1', 'what, why and the expected effect');
select is((select string_agg(pg_temp.try(10, format($q$ insert into public.ad_change_log (ad_account_id, changed_by, change, reason) values (%L, %L, %L, %L) $q$, pg_temp.a(1), pg_temp.p(10), c, r), false), ' ' order by n)
           from (values (1, 'Paused', ''), (2, '   ', 'why'), (3, repeat('x', 2001), 'why')) x(n, c, r)), '23514 23514 23514', 'both are needed, in at most 2,000 characters');
insert into public.ad_change_log (id, ad_account_id, changed_by, change, reason, at) values (pg_temp.a(31), pg_temp.a(1), pg_temp.p(10), 'Budget +10%', 'ROAS held', now() - interval '4 days');
select is(pg_temp.try(9, format('update public.ad_change_log set result = ''Held at 3.1'' where id = %L', pg_temp.a(31))), '1', 'the result: every writer of the account');
select is(pg_temp.try(9, format('update public.ad_change_log set reason = ''Because'' where id = %L', pg_temp.a(31))), '42501: Only the person who recorded this can change it', 'the reason: only who gave it');
select is(pg_temp.try(10, format('update public.ad_change_log set reason = ''Because'' where id = %L', pg_temp.a(31))), '1', 'they can correct it');
select is((select string_agg(pg_temp.try(10, format('update public.ad_change_log set %s where id = %L', x, pg_temp.a(31)), false), ' ') from unnest(array['at = now()', 'changed_by = null', format('ad_account_id = %L', pg_temp.a(3))]) x),
  '42501 42501 42501', 'when, who and which account stay');
select is(pg_temp.val(10, format($q$ with n as (insert into public.ad_change_log (ad_account_id, changed_by, change, reason, at) values (%L, %L, 'x', 'y', '2020-01-01') returning at) select at = now() from n $q$, pg_temp.a(1), pg_temp.p(10))), 'true', 'nobody dates a change themselves');

-- ================================================================ tracking checks
select is(pg_temp.try(10, format($q$ insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok, capi_ok, notes) values (%L, (now() at time zone 'Asia/Kolkata')::date, %L, true, false, 'CAPI sends no value') $q$, pg_temp.a(1), pg_temp.p(10))), '1', 'a check, with one part not looked at');
select is(pg_temp.try(10, format($q$ insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok) values (%L, current_date + 3, %L, true) $q$, pg_temp.a(1), pg_temp.p(10))), '22023: A tracking check cannot be in the future', 'not ahead of time');
select is(pg_temp.try(10, format($q$ insert into public.tracking_checks (ad_account_id, checked_on, checked_by) values (%L, current_date, %L) $q$, pg_temp.a(1), pg_temp.p(10)), false), '23514', 'a check says something');
insert into public.tracking_checks (id, ad_account_id, checked_on, checked_by, pixel_ok) values (pg_temp.a(41), pg_temp.a(1), current_date - 1, pg_temp.p(10), false);
select is(pg_temp.try(9, format('update public.tracking_checks set pixel_ok = true where id = %L', pg_temp.a(41))), '42501: Only the person who recorded this can change it', 'nobody else turns a failed check into a good one');
select is(pg_temp.try(9, format('update public.tracking_checks set notes = ''Fixed'' where id = %L', pg_temp.a(41))), '1', 'what was fixed: every writer');
update public.ad_campaigns set priority = true where id = pg_temp.a(11);
select is(pg_temp.val(10, format($q$ select concat_ws(' ', needs_check, last_check_on = current_date - 1, next_check_on - last_check_on) from public.ads_accounts() where ad_account_id = %L $q$, pg_temp.a(1))), 't t 7', 'the next check is due a week after the last');

-- ================================================================ nothing here writes to a platform (Q-25)
select is((select count(*)::int from pg_proc p where p.oid in ('public.ads_accounts(uuid)'::regprocedure, 'public.ads_totals(uuid,uuid,boolean)'::regprocedure, 'public.set_ad_account_archived(uuid,boolean)'::regprocedure,
             'private.ads_state(timestamptz,uuid[])'::regprocedure) and p.prosrc ~* 'net\.http|call_edge_function|call_sync_job'), 0, 'no function of this task calls anything outside');

select * from finish();
rollback;
