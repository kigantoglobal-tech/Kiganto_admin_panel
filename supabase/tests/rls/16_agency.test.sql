-- P1-T04: agency module RLS (Performance ads, Social media, SEO, Influencers; docs/04 §3 "Content, ads,
-- SEO, influencer, studio"), for the 14 seeded users:
--   ad_accounts, ad_campaigns, ad_metrics_daily, ad_spend_intraday, ad_creatives, ad_change_log,
--   tracking_checks, social_accounts, social_metrics_daily, content_items, qc_templates, seo_sites,
--   seo_metrics_daily, seo_keywords, seo_issues, creators, creator_outreach, influencer_campaigns,
--   campaign_creators
-- The seed has no rows in these tables, so every row below is a fictional fixture inside a rolled-back
-- transaction. Expected counts are worked out by hand in the comments.
--
-- How the counts follow from the helpers (02b), per brand and module department:
--   can_see_brand_work(brand, module) is true for:
--     * the Founder, the Business Head and the Head of Sales, on every brand;
--     * readers of the brand who are not Sales Ops or Finance: am b1-b6 (P1-T04b seed); tl b1 b2 b4 b6;
--       emp b1 b2 b6; dmh b6;
--     * anyone with the module's department among their work departments: dmh for performance_ads,
--       social_media, seo and influencer (every brand); oh for studio; tl for social_media.
--   can_edit_brand_work(brand, module): the same scope, but only for the DMH, Team Leads and Employees.
--   Nobody seeded is in the Influencer department, so the creator pool is the Founder, the BH, the Head of
--   Sales and the DMH; the DMH is its only writer.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(81);

-- ---- sign-in (same harness as P1-T03 10_org .. 14_billing) ---------------------------------------------
-- Each seeded person is linked to a fictional auth user id equal to their person id, inside this
-- transaction. pg_temp.run_as(person, sql) signs in as that person, runs the statement, always rolls it
-- back, and answers with the number of rows it read or changed, or its SQLSTATE (42501 = refused).
-- pg_temp.matrix(sql) does this for the 14 seeded users in the order founder, bh (Business Head), dmh
-- (Digital Marketing Head), oh (Operations Head), hos (Head of Sales), exec (Sales executive), ops (Sales
-- Ops), am (Account Manager), tl (Team Lead, social media), emp (Employee, social media), hr, talent, fin
-- (Finance), admin (Portal Admin).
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

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

-- The same answer v for all 14 users.
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;

-- An expected matrix from 14 answers in user order: pg_temp.want('1 1 0 ...').
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

-- Department and unit ids are random: look them up by code (as postgres, before signing in), and put them
-- into the statements as literals with format().
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql as $$ select id from public.business_units where code = c $$;

-- Every table of the module, read by one signed-in person: 'table n' per table.
create function pg_temp.reads_of(p uuid, ts text[]) returns text[] language sql as $$
  select array_agg(t || ' ' || pg_temp.run_as(p, format('select 1 from public.%I', t)) order by t) from unnest(ts) t;
$$;
create function pg_temp.deletes(ts text[]) returns text[] language sql as $$
  select array_agg(t || ': ' || pg_temp.matrix(format('delete from public.%I', t)) order by t) from unnest(ts) t;
$$;
create function pg_temp.each(ts text[], v text) returns text[] language sql as $$
  select array_agg(t || v order by t) from unnest(ts) t;
$$;

-- exit_on (P1-T06 round 2: access ends at the IST midnight after the last working day, whatever the
-- status). These set the person's exit_on to today + p_off in the company time zone (work.local_date), as
-- postgres, run the reads or the statement as that person, and put exit_on back.
create function pg_temp.reads_on(p uuid, ts text[], p_off int) returns text[] language plpgsql as $$
declare
  v_old date;
  r text[];
begin
  select exit_on into v_old from public.people where id = p;
  update public.people set exit_on = work.local_date(now()) + p_off where id = p;
  r := pg_temp.reads_of(p, ts);
  update public.people set exit_on = v_old where id = p;
  return r;
end $$;
create function pg_temp.run_on(p uuid, p_off int, q text) returns text language plpgsql as $$
declare
  v_old date;
  r text;
begin
  select exit_on into v_old from public.people where id = p;
  update public.people set exit_on = work.local_date(now()) + p_off where id = p;
  r := pg_temp.run_as(p, q);
  update public.people set exit_on = v_old where id = p;
  return r;
end $$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');
select is(
  array(select count(*)::int from public.people p join pg_temp.users u on u.id = p.id
        where p.employment_status = 'exited' or p.exit_on is not null),
  '{0}'::int[], 'nobody seeded has exited or has an exit_on (P1-T06 round 2 access rule)');

-- Reach of each seeded user, as P1-T03 round 2 computes it (the counts below are worked out from this):
--   people and line (manager_id): 01 Founder; 02 BH -> 01; 03 DMH -> 02; 04 OH -> 02; 05 HoS -> 02;
--     06 exec, 07 ops, 08 AM -> 05; 09 TL -> 03; 10 emp -> 09; 11 HR -> 02; 12 talent -> 11; 13 fin,
--     14 admin -> 02. in_line_of(x) is true for x and everyone above x.
--   home department: founder, bh, oh management; hos, exec sales; ops sales_ops; am account_management;
--     tl, emp social_media; hr hr; talent talent; fin finance; dmh and admin none.
--   work departments: dmh {social_media, performance_ads, seo, influencer} (home unit agency, which they
--     head); oh {agency, studio, ai_studio, tech} (by role, Q-35); tl {social_media} (home, and they lead it);
--     everyone else none. Led departments count for Team Leads only (round 2), so the Founder,
--     Head of Sales, HR, Talent and Finance, who are named as leads in the seed, get nothing from it.
--   brands (can_see_brand): founder, bh, hos, ops, fin all six; am b1-b6 (its AM; b5 and b6 since
--     P1-T04b, whose seed moved them from the Head of Sales and the DMH, who stay reviewer members);
--     tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6 (members); oh, exec, hr, talent, admin none.
--   delivery brands (02b): am b1-b6; tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6; nobody else.
--   b1 demo-foods, b2 test-threads, b3 sample-skincare, b4 mock-motors, b5 placeholder-fitness,
--   b6 demo-internal-lab. No contracts are seeded, so no brand reach comes from a contract service.

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
insert into public.sectors (id, code, name) values ('16000000-0000-4000-8000-0000000000a1', 't04_food', 'T04 food');
-- SI1: a b3 studio item owned by the Operations Head, linked from an ad creative and a content item.
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) values
  ('16000000-0000-4000-8000-0000000000b1', 'b0000000-0000-4000-8000-000000000003', 'photo', 'Serum flat lays',
   'a0000000-0000-4000-8000-000000000004', '2026-12-30');
-- AA1 on b1, AA2 on b3.
insert into public.ad_accounts (id, brand_id, platform, external_id, name) values
  ('16100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'meta', '9000004001', 'Demo foods Meta'),
  ('16100000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'google', '9000004002', 'Sample skincare Google');
insert into public.ad_campaigns (id, ad_account_id, external_id, name) values
  ('16110000-0000-4000-8000-000000000001', '16100000-0000-4000-8000-000000000001', 't04-cmp-1', 'Winter menu'),
  ('16110000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000002', 't04-cmp-2', 'Serum launch');
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend) values
  ('16100000-0000-4000-8000-000000000001', '16110000-0000-4000-8000-000000000001', '2026-12-21', 1000),
  ('16100000-0000-4000-8000-000000000002', '16110000-0000-4000-8000-000000000002', '2026-12-21', 2000);
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today) values
  ('16100000-0000-4000-8000-000000000001', '2026-12-22 10:00+05:30', 400);
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name, studio_item_id) values
  ('16120000-0000-4000-8000-000000000001', '16100000-0000-4000-8000-000000000001', 't04-ad-1', 'Soup reel', null),
  ('16120000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000002', 't04-ad-2', 'Serum still',
   '16000000-0000-4000-8000-0000000000b1');
insert into public.ad_change_log (id, ad_account_id, campaign_id, changed_by, change, reason) values
  ('16130000-0000-4000-8000-000000000001', '16100000-0000-4000-8000-000000000001', '16110000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000009', 'Budget +10%', 'ROAS above floor');
insert into public.tracking_checks (id, ad_account_id, checked_on, checked_by, pixel_ok) values
  ('16140000-0000-4000-8000-000000000001', '16100000-0000-4000-8000-000000000002', '2026-12-21', 'a0000000-0000-4000-8000-000000000003', true);
-- SA1 on b1, SA2 on b5.
insert into public.social_accounts (id, brand_id, platform, handle) values
  ('16200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'instagram', 't04_demo_foods'),
  ('16200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'instagram', 't04_placeholder_fit');
insert into public.social_metrics_daily (social_account_id, date, followers) values
  ('16200000-0000-4000-8000-000000000001', '2026-12-21', 1200),
  ('16200000-0000-4000-8000-000000000002', '2026-12-21', 800);
-- CI1: b1 reel on SA1, owned by the Employee. CI2: b3 post linked to SI1, owned by the OH, designed by
-- the Employee.
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, owner_id, designer_id, studio_item_id) values
  ('16210000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', '16200000-0000-4000-8000-000000000001',
   'reel', 'Soup of the week', '2026-12-24 18:00+05:30', 'a0000000-0000-4000-8000-000000000010', null, null),
  ('16210000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', null,
   'post', 'Serum carousel', '2026-12-26 18:00+05:30', 'a0000000-0000-4000-8000-000000000004',
   'a0000000-0000-4000-8000-000000000010', '16000000-0000-4000-8000-0000000000b1');
insert into public.qc_templates (id, name, applies_to, items) values
  ('16220000-0000-4000-8000-000000000001', 'Reel QC', 'reel', '["captions", "logo"]');
-- SS1 on b4.
insert into public.seo_sites (id, brand_id, domain) values
  ('16300000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004', 'mock-motors.test');
insert into public.seo_metrics_daily (site_id, date, clicks) values
  ('16300000-0000-4000-8000-000000000001', '2026-12-21', 40);
insert into public.seo_keywords (id, site_id, keyword) values
  ('16310000-0000-4000-8000-000000000001', '16300000-0000-4000-8000-000000000001', 'demo hatchback');
insert into public.seo_issues (id, site_id, title) values
  ('16320000-0000-4000-8000-000000000001', '16300000-0000-4000-8000-000000000001', 'Missing meta descriptions');
-- CR1 is in campaign IC1 (b1); CR2 is in no campaign. IC2 is on b6.
insert into public.creators (id, name, handle, platform, sector_id, contact_email, contact_phone) values
  ('16400000-0000-4000-8000-000000000001', 'Creator One', 't04_creator_one', 'instagram', '16000000-0000-4000-8000-0000000000a1',
   'creator.one@kigantoglobal.test', '0000000001'),
  ('16400000-0000-4000-8000-000000000002', 'Creator Two', 't04_creator_two', 'youtube', '16000000-0000-4000-8000-0000000000a1',
   'creator.two@kigantoglobal.test', null);
insert into public.influencer_campaigns (id, brand_id, name) values
  ('16410000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Winter creators'),
  ('16410000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', 'Lab creators');
insert into public.campaign_creators (id, campaign_id, creator_id) values
  ('16420000-0000-4000-8000-000000000001', '16410000-0000-4000-8000-000000000001', '16400000-0000-4000-8000-000000000001');
insert into public.creator_outreach (id, creator_id, brand_id, campaign_id, by_id, channel) values
  ('16430000-0000-4000-8000-000000000001', '16400000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
   '16410000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'email');

-- =====================================================================================================
-- Performance ads
-- =====================================================================================================
-- AA1 (b1): founder, bh, hos (all brands); dmh and oh (performance_ads is a work department); am, tl, emp (b1).
-- AA2 (b3): founder, bh, hos, dmh, oh, am (b3). exec, ops, hr, talent, fin, admin: none.
select is(pg_temp.matrix('select 1 from public.ad_accounts'),
  pg_temp.want('2 2 2 2 2 0 0 2 1 1 0 0 0 0'), 'ad_accounts: reads by brand and the Performance Ads department (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_accounts (brand_id, platform, external_id)
    values ('b0000000-0000-4000-8000-000000000001', 'meta', '9000004009') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'ad_accounts insert (b1): DMH, TL, Employee (§3 W); the Founder, BH, Head of Sales and the AM only read (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.ad_accounts set daily_cap = 5000 where id = '16100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0'), 'ad_accounts update (AA2, b3): only the DMH writes b3 ads (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.ad_accounts set brand_id = 'b0000000-0000-4000-8000-000000000005'
                             where id = '16100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 42501 42501 0 0 0 0'),
  'R2: moving AA1 to b5: the DMH (department scope); the TL and the Employee cannot reach b5 (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.ad_campaigns'),
  pg_temp.want('2 2 2 2 2 0 0 2 1 1 0 0 0 0'), 'ad_campaigns: as the ad account (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_campaigns (ad_account_id, external_id)
    values ('16100000-0000-4000-8000-000000000001', 't04-cmp-9') returning id $q$),
  pg_temp.everyone('42501'), 'ad_campaigns insert: synced only (service_role)');
select is(pg_temp.matrix($q$ update public.ad_campaigns set priority = true where id = '16110000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 0 1 42501 0 0 0 0'), 'ad_campaigns update (AA1): the account''s writers; priority is the Team Lead''s (P1-T07, spec @tl: the DMH and the Employee are refused by the column guard) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.ad_campaigns set planned_launch_on = planned_launch_on where id = '16110000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'ad_campaigns update: the account''s writers (DMH, TL, Employee) still edit the campaign''s local fields (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.ad_metrics_daily'),
  pg_temp.want('2 2 2 2 2 0 0 2 1 1 0 0 0 0'), 'ad_metrics_daily: as the ad account (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_metrics_daily (ad_account_id, date) values ('16100000-0000-4000-8000-000000000001', '2026-12-22') $q$),
  pg_temp.everyone('42501'), 'ad_metrics_daily insert: synced only');
select is(pg_temp.matrix('update public.ad_metrics_daily set spend = 0'),
  pg_temp.everyone('42501'), 'ad_metrics_daily update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

select is(pg_temp.matrix('select 1 from public.ad_spend_intraday'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 1 0 0 0 0'), 'ad_spend_intraday: as AA1 (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
    values ('16100000-0000-4000-8000-000000000001', now(), 1) $q$),
  pg_temp.everyone('42501'), 'ad_spend_intraday insert: synced only');
select is(pg_temp.matrix('update public.ad_spend_intraday set spend_today = 0'),
  pg_temp.everyone('42501'), 'ad_spend_intraday update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- AD1 (AA1): the AA1 readers. AD2 (AA2, linked to SI1): the AA2 readers, plus the readers of SI1: oh
-- (studio is a work department, and the owner).
select is(pg_temp.matrix('select 1 from public.ad_creatives'),
  pg_temp.want('2 2 2 2 2 0 0 2 1 1 0 0 0 0'), 'ad_creatives: as the account, plus readers of the linked studio item (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_creatives (ad_account_id, external_ad_id) values ('16100000-0000-4000-8000-000000000001', 't04-ad-9') $q$),
  pg_temp.everyone('42501'), 'ad_creatives insert: synced only');
select is(pg_temp.matrix($q$ update public.ad_creatives set studio_item_id = null where id = '16120000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'ad_creatives update (AD1): the account''s writers, on the local studio link (P1-T04b round 3, QA D-4: the synced columns are the sync''s, 29_column_guards) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.ad_creatives set studio_item_id = '16000000-0000-4000-8000-0000000000b1'
                             where id = '16120000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0'),
  'R2: linking AD1 (b1) to SI1 (a b3 studio item): refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

select is(pg_temp.matrix('select 1 from public.ad_change_log'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 1 0 0 0 0'), 'ad_change_log: as AA1 (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_change_log (ad_account_id, campaign_id, changed_by, change, reason)
    values ('16100000-0000-4000-8000-000000000001', '16110000-0000-4000-8000-000000000001', public.current_person_id(), 'Pause', 'Fatigue') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'ad_change_log insert (AA1, its campaign, own name): the account''s writers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.ad_change_log (ad_account_id, campaign_id, changed_by, change, reason)
    values ('16100000-0000-4000-8000-000000000001', '16110000-0000-4000-8000-000000000002', public.current_person_id(), 'Pause', 'Fatigue') returning id $q$),
  pg_temp.everyone('42501'), 'R2: a change on AA1 naming AA2''s campaign: refused to all');
select is(pg_temp.matrix($q$ insert into public.ad_change_log (ad_account_id, changed_by, change, reason)
    values ('16100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'Pause', 'Fatigue') returning id $q$),
  pg_temp.want('42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'ad_change_log insert in the DMH''s name: only the DMH');
select is(pg_temp.matrix($q$ update public.ad_change_log set result = 'ROAS held' where id = '16130000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'ad_change_log update: the account''s writers (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.tracking_checks'),
  pg_temp.want('1 1 1 1 1 0 0 1 0 0 0 0 0 0'), 'tracking_checks: as AA2 (b3) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok)
    values ('16100000-0000-4000-8000-000000000002', '2026-12-22', public.current_person_id(), true) returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'tracking_checks insert (AA2): the DMH (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.tracking_checks set notes = 'CAPI ok' where id = '16140000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0'), 'tracking_checks update (AA2): the DMH (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
-- Social media
-- =====================================================================================================
-- SA1 (b1): founder, bh, hos, dmh, tl (social media is their work department), am, emp (b1).
-- SA2 (b5): founder, bh, hos, dmh, tl. Not the AM (b5's account_manager_id is the Head of Sales) nor emp.
select is(pg_temp.matrix('select 1 from public.social_accounts'),
  pg_temp.want('2 2 2 2 2 0 0 2 2 1 0 0 0 0'), 'social_accounts: by brand and the Social Media department (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.social_accounts (brand_id, platform, handle)
    values ('b0000000-0000-4000-8000-000000000005', 'facebook', 't04_fit_fb') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'social_accounts insert (b5): DMH, TL (department scope); not the Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.social_accounts set posts_per_month_target = 12 where id = '16200000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'social_accounts update (SA2): DMH, TL (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix('select 1 from public.social_metrics_daily'),
  pg_temp.want('2 2 2 2 2 0 0 2 2 1 0 0 0 0'), 'social_metrics_daily: as the social account (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.social_metrics_daily (social_account_id, date) values ('16200000-0000-4000-8000-000000000001', '2026-12-22') $q$),
  pg_temp.everyone('42501'), 'social_metrics_daily insert: synced only');
select is(pg_temp.matrix('update public.social_metrics_daily set followers = 0'),
  pg_temp.everyone('42501'), 'social_metrics_daily update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- CI1 (b1): the b1 social readers. CI2 (b3, SI1, owner oh, designer emp): b3 social readers (founder,
-- bh, hos, dmh, tl by department, am by brand); oh (SI1 and owner); emp (designer).
select is(pg_temp.matrix('select 1 from public.content_items'),
  pg_temp.want('2 2 2 2 2 0 0 2 2 2 0 0 0 0'), 'content_items: brand social readers, linked studio item, owner and designer (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id)
    values ('b0000000-0000-4000-8000-000000000001', '16200000-0000-4000-8000-000000000001', 'story', 'Teaser', now(), public.current_person_id())
    returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'content_items insert (b1 on SA1): the b1 social writers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id)
    values ('b0000000-0000-4000-8000-000000000001', '16200000-0000-4000-8000-000000000002', 'story', 'Teaser', now(), public.current_person_id())
    returning id $q$),
  pg_temp.everyone('42501'), 'R2: a b1 content item on SA2 (a b5 account): refused to all');
select is(pg_temp.matrix($q$ update public.content_items set status = 'brief' where id = '16210000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 42501 1 1 0 0 0 0'), 'content_items update (CI1): the b1 social writers; the AM of b1 records only the client''s answer, as a review (P3-T05) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.content_items set caption = 'New' where id = '16210000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 42501 1 0 0 0 0 0'),
  'content_items update (CI2, b3): DMH, TL (department); not the AM of b3 (P3-T05); the designer Employee reads but cannot write (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.qc_templates'), pg_temp.everyone('2'), 'qc_templates: everyone signed in reads (the seeded one too)');
select is(pg_temp.matrix($q$ insert into public.qc_templates (name, applies_to, items) values ('Creative QC', 'ad_creative', '[{"code": "logo", "question": "Is the logo right?", "required": true}]') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'), 'qc_templates insert: Team Leads (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.qc_templates set name = 'Reel QC 2' where id = '16220000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 0 0 0 0'), 'qc_templates update: Team Leads (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
-- SEO (SS1 on b4): founder, bh, hos, dmh (SEO department), am, tl (b4). Not the Employee (b4 is not theirs).
-- =====================================================================================================
select is(pg_temp.matrix('select 1 from public.seo_sites'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 0'), 'seo_sites: by brand and the SEO department (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.seo_sites (brand_id, domain) values ('b0000000-0000-4000-8000-000000000004', 'shop.mock-motors.test') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'), 'seo_sites insert (b4): DMH, TL (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.seo_sites set gsc_property = 'sc-domain:mock-motors.test' where id = '16300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'seo_sites update (SS1): DMH, TL (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix('select 1 from public.seo_metrics_daily'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 0'), 'seo_metrics_daily: as the site (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.seo_metrics_daily (site_id, date) values ('16300000-0000-4000-8000-000000000001', '2026-12-22') $q$),
  pg_temp.everyone('42501'), 'seo_metrics_daily insert: synced only');
select is(pg_temp.matrix('update public.seo_metrics_daily set clicks = 0'), pg_temp.everyone('42501'), 'seo_metrics_daily update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');
select is(pg_temp.matrix('select 1 from public.seo_keywords'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 0'), 'seo_keywords: as the site (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.seo_keywords (site_id, keyword) values ('16300000-0000-4000-8000-000000000001', 'demo suv') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'), 'seo_keywords insert: the site''s writers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.seo_keywords set priority = true where id = '16310000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'seo_keywords update: the site''s writers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.seo_keywords set current_position = 7.5 where id = '16310000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'seo_keywords.current_position: typed by hand by the site''s writers (P1-T07, spec @integ.gsc/emp) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.seo_keywords set last_checked_on = current_date where id = '16310000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 0 0 0 0 0 42501 0 0 0 0 0'), 'seo_keywords.last_checked_on: the Search Console sync''s only (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix('select 1 from public.seo_issues'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 0'), 'seo_issues: as the site (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.seo_issues (site_id, title) values ('16300000-0000-4000-8000-000000000001', 'Slow pages') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'), 'seo_issues insert: the site''s writers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.seo_issues set priority = true where id = '16320000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'seo_issues update: the site''s writers (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
-- Influencers
-- =====================================================================================================
-- IC1 (b1): founder, bh, hos, dmh (department), am, tl, emp (b1). IC2 (b6): founder, bh, hos, dmh, tl,
-- emp (b6 members); not the AM.
select is(pg_temp.matrix('select 1 from public.influencer_campaigns'),
  pg_temp.want('2 2 2 2 2 0 0 2 2 2 0 0 0 0'), 'influencer_campaigns: by brand and the Influencer department (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.influencer_campaigns (brand_id, name) values ('b0000000-0000-4000-8000-000000000001', 'Spring') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'), 'influencer_campaigns insert (b1): DMH, TL, Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.influencer_campaigns set budget = 50000 where id = '16410000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'influencer_campaigns update (IC2, b6): DMH, TL, Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.influencer_campaigns set brand_id = 'b0000000-0000-4000-8000-000000000003'
                             where id = '16410000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0'), 'R2: moving IC1 to b3: refused to all (P3-T07: a campaign stays on its brand, for the DMH too, who reaches b3) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- CC1 (IC1, CR1): the IC1 readers.
select is(pg_temp.matrix('select 1 from public.campaign_creators'),
  pg_temp.want('1 1 1 1 1 0 0 1 1 1 0 0 0 0'), 'campaign_creators: as the campaign (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.campaign_creators (campaign_id, creator_id)
    values ('16410000-0000-4000-8000-000000000002', '16400000-0000-4000-8000-000000000002') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'campaign_creators insert (IC2, CR2): the TL and the Employee write IC2 but cannot read CR2 (in no campaign of theirs): only the DMH (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.campaign_creators (campaign_id, creator_id)
    values ('16410000-0000-4000-8000-000000000002', '16400000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'campaign_creators insert (IC2, CR1): IC2''s writers, who all read CR1 through IC1 (P2-T11: the Founder and the Business Head too)');
update public.campaign_creators set status = 'submitted' where id = '16420000-0000-4000-8000-000000000001';  -- P3-T07: accepted follows submitted
select is(pg_temp.matrix($q$ update public.campaign_creators set status = 'accepted' where id = '16420000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 1 1 1 0 0 0 0'), 'campaign_creators update (CC1): IC1''s writers and the AM of b1 (approval) (P2-T11: the Founder and the Business Head too)');

-- CR1 (in IC1): the pool (founder, bh, hos, dmh) and IC1's readers (am, tl, emp). CR2: the pool.
select is(pg_temp.matrix('select 1 from public.creators'),
  pg_temp.want('2 2 2 2 2 0 0 1 1 1 0 0 0 0'), 'creators: the pool, plus readers of a campaign the creator is in (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select contact_email from public.creators'),
  pg_temp.everyone('42501'), 'creators: contact_email is not selectable on the table (pii)');
select is(pg_temp.matrix('select contact_phone from public.creators'),
  pg_temp.everyone('42501'), 'creators: contact_phone is not selectable on the table (pii)');
select is(pg_temp.matrix('select 1 from public.creators_public'),
  pg_temp.want('2 2 2 2 2 0 0 1 1 1 0 0 0 0'), 'creators_public: rows as the table (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.creators_public where contact_email is not null'),
  pg_temp.want('2 2 2 2 0 0 0 0 0 0 0 0 0 0'),
  'creators_public: contact fields for the Founder, the BH, the DMH and, since Q-35, the Operations Head only (not the Head of Sales, not campaign readers)');
select is(pg_temp.matrix($q$ insert into public.creators (name, handle, platform, sector_id)
    values ('Creator Three', 't04_creator_three', 'instagram', '16000000-0000-4000-8000-0000000000a1') returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'creators insert: the Influencer department and the DMH (no one seeded is in Influencer) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.creators set city = 'Pune' where id = '16400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0'), 'creators update: the DMH (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.creator_outreach'),
  pg_temp.want('1 1 1 1 1 0 0 0 0 0 0 0 0 0'), 'creator_outreach: the pool readers only (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.creator_outreach (creator_id, brand_id, campaign_id, by_id)
    values ('16400000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', '16410000-0000-4000-8000-000000000001',
            public.current_person_id()) returning id $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'creator_outreach insert (own name, IC1 and its brand): the DMH (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.creator_outreach (creator_id, brand_id, campaign_id, by_id)
    values ('16400000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '16410000-0000-4000-8000-000000000001',
            public.current_person_id()) returning id $q$),
  pg_temp.everyone('42501'), 'R2: outreach on IC1 (b1) naming b2: refused to all');
select is(pg_temp.matrix($q$ update public.creator_outreach set responded = true where id = '16430000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0'), 'creator_outreach update: the DMH (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
-- No deletes; an exited person gets nothing
-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('ad_accounts'), ('ad_campaigns'), ('ad_metrics_daily'), ('ad_spend_intraday'), ('ad_creatives'),
  ('ad_change_log'), ('tracking_checks'), ('social_accounts'), ('social_metrics_daily'), ('content_items'), ('qc_templates'),
  ('seo_sites'), ('seo_metrics_daily'), ('seo_keywords'), ('seo_issues'), ('creators'), ('creator_outreach'),
  ('influencer_campaigns'), ('campaign_creators');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 19 agency tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the DMH reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000003', array(select t from mod) || array['creators_public'], 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000003', array(select t from mod) || array['creators_public']),
  'exit_on today (IST): the DMH keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000003', array(select t from mod) || array['creators_public'], -1),
          pg_temp.each(array(select t from mod) || array['creators_public'], ' 0'),
  'exit_on passed, status unchanged: the DMH reads nothing in every agency table and view');
select is(pg_temp.run_on('a0000000-0000-4000-8000-000000000003', -1,
    $q$ insert into public.ad_accounts (brand_id, platform, external_id) values ('b0000000-0000-4000-8000-000000000001', 'meta', '9000004008') $q$),
  '42501', 'exit_on passed: the DMH cannot write an ad account');

-- The DMH reads rows in all 19 tables above. Once exited, nothing.
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000003';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000003', array(select t from mod) || array['creators_public']),
  pg_temp.each(array(select t from mod) || array['creators_public'], ' 0'),
  'exited DMH: 0 rows in every agency table and view');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ insert into public.ad_accounts (brand_id, platform, external_id) values ('b0000000-0000-4000-8000-000000000001', 'meta', '9000004007') $q$),
  '42501', 'exited DMH: cannot write');

select * from finish();
rollback;
