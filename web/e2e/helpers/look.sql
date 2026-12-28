-- Enough made-up data for the pages to look lived in (e2e/look.spec.ts). Run by that spec only, on the throwaway local
-- database of the "Look" workflow, after supabase/seed.sql. The company is the one of prototype/index.html (its people, brands,
-- tasks and deals, all fictional, G-13), so a picture of the panel can be laid beside a picture of the prototype.
-- The spec runs the lines above "@people" before each of the two parts. It renames the seeded people and brands: after a run on your own machine, `supabase db reset`.
select private.refuse_on_production('web/e2e/helpers/look.sql');

create function pg_temp.look_day(n int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date + n $$;
create function pg_temp.look_at(n int, t time) returns timestamptz language sql as $$ select (pg_temp.look_day(n) + t) at time zone 'Asia/Kolkata' $$;
create function pg_temp.who(k text) returns uuid language sql as $$ select id from public.people where work_email = (k || '@kigantoglobal.test')::extensions.citext $$;
create function pg_temp.brand(k text) returns uuid language sql as $$ select id from public.brands where slug = k $$;
create function pg_temp.dept(k text) returns uuid language sql as $$ select id from public.departments where code = k $$;
-- A number from 0 to 1 that is the same at every run.
create function pg_temp.dice(k text) returns numeric language sql as $$ select (('x' || substr(md5(k), 1, 7))::bit(28)::int % 1000) / 1000.0 $$;

-- @people: before anybody signs in
update public.people p set work_email = v.k || '@kigantoglobal.test', full_name = v.n, display_name = v.n
from (values ('asha', 'arjun', 'Arjun K.'), ('bharat', 'meera', 'Meera R.'), ('chitra', 'kabir', 'Kabir N.'), ('dev', 'nisha', 'Nisha P.'),
             ('esha', 'rohan', 'Rohan V.'), ('farhan', 'ritika', 'Ritika S.'), ('gauri', 'ishita', 'Ishita B.'), ('harish', 'ananya', 'Ananya G.'),
             ('isha', 'tara', 'Tara M.'), ('jai', 'maya', 'Maya J.'), ('kavya', 'pooja', 'Pooja D.'), ('lokesh', 'sana', 'Sana Q.'),
             ('meera', 'devika', 'Devika L.'), ('nikhil', 'admin', 'Imran S.')) v(was, k, n)
where p.work_email = (v.was || '.test@kigantoglobal.test')::extensions.citext;

insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, manager_id, designation, employee_code,
                           employment_status, employment_type, joined_on, location, daily_update_required, capacity_points_per_week, created_at)
select v.k || '@kigantoglobal.test', v.n, v.n, v.r::public.app_role, d.unit_id, d.id, pg_temp.who(v.m), v.t, 'KG-' || lpad(v.c::text, 4, '0'),
       'active', 'full_time', pg_temp.look_day(-v.ago), 'Head office', rp.daily_update_required, rp.capacity_points_per_week, now() - interval '60 days'
from (values
  (1, 'dev', 'Dev S.', 'account_manager', 'account_management', 'rohan', 'Account Manager', 21, 300),
  (2, 'vikram', 'Vikram J.', 'team_lead', 'performance_ads', 'kabir', 'Team Lead, Performance Ads', 22, 420),
  (3, 'neel', 'Neel A.', 'team_lead', 'seo', 'kabir', 'Team Lead, SEO', 23, 380),
  (4, 'zoya', 'Zoya F.', 'team_lead', 'influencer', 'kabir', 'Team Lead, Influencers', 24, 350),
  (5, 'kunal', 'Kunal T.', 'team_lead', 'studio', 'nisha', 'Team Lead, Studio', 25, 500),
  (6, 'aditi', 'Aditi C.', 'team_lead', 'ai', 'nisha', 'Team Lead, AI', 26, 260),
  (7, 'harsh', 'Harsh L.', 'team_lead', 'tech', 'nisha', 'Team Lead, Tech', 27, 440)) v(o, k, n, r, d, m, t, c, ago)
join public.departments d on d.code = v.d join public.role_profiles rp on rp.role = v.r::public.app_role order by v.o;
insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, manager_id, designation, employee_code,
                           employment_status, employment_type, joined_on, location, daily_update_required, capacity_points_per_week, created_at)
select v.k || '@kigantoglobal.test', v.n, v.n, 'employee', d.unit_id, d.id, pg_temp.who(v.m), v.t, 'KG-' || lpad(v.c::text, 4, '0'),
       v.s::public.employment_status, 'full_time', pg_temp.look_day(-v.ago), 'Head office', rp.daily_update_required, rp.capacity_points_per_week, now() - interval '60 days'
from (values
  ('rahul', 'Rahul T.', 'social_media', 'tara', 'Social Media Executive', 28, 200, 'active'),
  ('farhan', 'Farhan A.', 'performance_ads', 'vikram', 'Performance Marketer', 29, 240, 'active'),
  ('leela', 'Leela S.', 'seo', 'neel', 'SEO Executive', 30, 210, 'active'),
  ('omar', 'Omar H.', 'influencer', 'zoya', 'Creator Partnerships', 31, 25, 'onboarding'),
  ('priya', 'Priya R.', 'studio', 'kunal', 'Video Editor', 32, 330, 'active'),
  ('samir', 'Samir W.', 'ai', 'aditi', 'AI Engineer', 33, 150, 'active'),
  ('kavya', 'Kavya M.', 'tech', 'harsh', 'Software Engineer', 34, 280, 'active'),
  ('yash', 'Yash P.', 'tech', 'harsh', 'Software Engineer', 35, 20, 'onboarding')) v(k, n, d, m, t, c, ago, s)
join public.departments d on d.code = v.d join public.role_profiles rp on rp.role = 'employee';
update public.people set manager_id = pg_temp.who('meera') where work_email in ('ananya@kigantoglobal.test', 'dev@kigantoglobal.test');
update public.departments d set lead_person_id = pg_temp.who(v.k)
from (values ('performance_ads', 'vikram'), ('seo', 'neel'), ('influencer', 'zoya'), ('studio', 'kunal'), ('ai', 'aditi'), ('tech', 'harsh'),
             ('sales_ops', 'ishita'), ('account_management', 'ananya')) v(d, k) where d.code = v.d;

-- @records: when everybody has an account, so remarks and alerts reach their bells
create temp table look_words as select * from (values ('Demo Foods', 'Northwind Foods'), ('Test Threads', 'Urban Threads'), ('Sample Skincare', 'Greenleaf Organics'),
  ('Mock Motors', 'Crest Motors'), ('Placeholder Fitness', 'Coastline Travel'), ('Demo Internal Lab', 'Kiganto Agency'),
  ('Trial Tea Company', 'Harbor Café Group'), ('Example Electronics', 'Peak Fitness'), ('Fixture Furniture', 'Indigo Watches'), ('Stub Apparel', 'Solace Hotels'),
  ('Mockup Jewels', 'Meridian Logistics'), ('Sandbox Organics', 'Mango Mobile'), ('Dummy Dental Care', 'Metro Opticals'), ('Pretend Pets', 'Quill Books')) v(was, now);
create function pg_temp.words(t text) returns text language plpgsql as $$
declare r record;
begin
  for r in select * from look_words loop t := replace(t, r.was, r.now); end loop;
  return replace(replace(t, ' (fictional)', ''), 'fictional ', '');
end $$;
update public.brands b set name = pg_temp.words(b.name), slug = v.slug, legal_name = null, health_reason = pg_temp.words(b.health_reason), notes = null,
  industry = v.i, city = v.c, website = null, client_since = date_trunc('month', pg_temp.look_day(-30 * v.m))::date
from (values ('demo-foods', 'northwind-foods', 'Packaged food', 'Pune', 5), ('test-threads', 'urban-threads', 'Fashion D2C', 'Mumbai', 9),
             ('sample-skincare', 'greenleaf-organics', 'Organic grocery', 'Bengaluru', 0), ('mock-motors', 'crest-motors', 'Car dealership', 'Hyderabad', 3),
             ('placeholder-fitness', 'coastline-travel', 'Travel', 'Goa', 7), ('demo-internal-lab', 'kiganto-agency', 'Marketing', 'Mumbai', 24)) v(was, slug, i, c, m)
where b.slug = v.was;
insert into public.brands (slug, name, kind, status, health, health_reason, health_updated_at, health_since, industry, city, account_manager_id, client_since,
                           review_cadence_months, next_review_on, created_at)
select v.slug, v.n, 'client', 'active', v.h::public.health, v.why, now() - interval '3 days', now() - interval '9 days', v.i, v.c, pg_temp.who(v.am),
       date_trunc('month', pg_temp.look_day(-30 * v.m))::date, 3, pg_temp.look_day(v.r), now() - interval '90 days'
from (values
  ('bloom-skincare', 'Bloom Skincare', 'amber', 'Creator shortlist for the January launch is not agreed yet', 'Skincare D2C', 'Mumbai', 'ananya', 10, 20),
  ('aurum-jewels', 'Aurum Jewels', 'red', 'Two overdue commitments and a blocked post', 'Jewellery', 'Jaipur', 'ananya', 7, 34),
  ('oakline-furniture', 'Oakline Furniture', 'amber', 'Meta ad account has a payment issue', 'Home furniture', 'Pune', 'dev', 9, 12),
  ('pixel-labs', 'Pixel Labs', 'green', null, 'Consumer electronics', 'Bengaluru', 'dev', 11, 45),
  ('vista-realty', 'Vista Realty', 'red', 'WhatsApp agent waits for the client''s API credentials', 'Real estate', 'Mumbai', 'ananya', 10, 8),
  ('lumen-health', 'Lumen Health', 'amber', 'Landing page proposal has waited six days for approval', 'Healthcare clinics', 'Hyderabad', 'ananya', 6, 27),
  ('saffron-kitchen', 'Saffron Kitchen', 'amber', 'Return on ad spend is under the floor', 'Restaurant chain', 'Delhi', 'ananya', 8, 16),
  ('veda-naturals', 'Veda Naturals', 'green', null, 'Ayurveda, 320 SKUs', 'Ahmedabad', 'ananya', 11, 40)) v(slug, n, h, why, i, c, am, m, r);
update public.brands set account_manager_id = pg_temp.who('dev') where slug in ('northwind-foods', 'urban-threads', 'greenleaf-organics', 'crest-motors');
update public.tasks set title = pg_temp.words(title), blocked_reason = pg_temp.words(blocked_reason), deliverable_url = null;
update public.opportunities set company_name = pg_temp.words(company_name), lost_reason = pg_temp.words(lost_reason), competitor_context = pg_temp.words(competitor_context),
  source_detail = pg_temp.words(source_detail), next_action = pg_temp.words(next_action), contact_email = null;

-- What each brand takes: brand, unit fee, services (code, per month, in rupees), and who works on it.
create temp table look_takes as
select v.brand, s.id as service_id, s.code, s.name as service, s.department_id, s.deliverable_unit as unit, v.fee::bigint * 100 as fee, v.qty, v.label
from (values
  ('bloom-skincare', 'social_media', 45000, 24, 'Posts, reels and stories'), ('bloom-skincare', 'performance_marketing', 45000, 2, 'Meta and Google campaigns'),
  ('bloom-skincare', 'influencer_pr', 30000, 4, 'Creator collaborations'), ('bloom-skincare', 'creator_production', 25000, 10, 'UGC videos'),
  ('bloom-skincare', 'creative_design', 15000, 18, 'Static creatives and carousels'), ('bloom-skincare', 'video_production', 20000, 12, 'Short videos'),
  ('aurum-jewels', 'social_media', 40000, 16, 'Posts, reels and stories'), ('aurum-jewels', 'influencer_pr', 30000, 4, 'Creator collaborations'),
  ('aurum-jewels', 'creative_design', 45000, 20, 'Static creatives and carousels'),
  ('oakline-furniture', 'performance_marketing', 50000, 2, 'Meta and Google campaigns'), ('oakline-furniture', 'seo_ai_search', 40000, 20, 'Tracked keywords'),
  ('oakline-furniture', 'video_production', 55000, 8, 'Long videos'),
  ('pixel-labs', 'seo_ai_search', 40000, 20, 'Tracked keywords'), ('pixel-labs', 'web_development', 150000, 1, 'Custom build'),
  ('northwind-foods', 'social_media', 35000, 12, 'Posts, reels and stories'), ('northwind-foods', 'creative_design', 25000, 10, 'Static creatives'),
  ('vista-realty', 'performance_marketing', 60000, 2, 'Meta and Google campaigns'), ('vista-realty', 'chatbots', 40000, 1, 'AI chatbot'),
  ('vista-realty', 'ai_agents', 40000, 1, 'AI agent'),
  ('lumen-health', 'seo_ai_search', 45000, 20, 'Tracked keywords'), ('lumen-health', 'chatbots', 55000, 1, 'AI support'), ('lumen-health', 'ai_websites', 40000, 1, 'Landing page'),
  ('crest-motors', 'performance_marketing', 55000, 2, 'Meta and Google campaigns'), ('crest-motors', 'saas_software', 30000, 1, 'Kiganto CRM'),
  ('saffron-kitchen', 'social_media', 40000, 20, 'Posts, reels and stories'), ('saffron-kitchen', 'performance_marketing', 40000, 2, 'Meta and Google campaigns'),
  ('saffron-kitchen', 'influencer_pr', 30000, 4, 'Creator collaborations'), ('saffron-kitchen', 'creator_production', 40000, 8, 'UGC videos'),
  ('saffron-kitchen', 'chatbots', 50000, 1, 'AI chatbot'), ('saffron-kitchen', 'saas_software', 35000, 1, 'Kiganto CRM'),
  ('urban-threads', 'social_media', 70000, 28, 'Posts, reels and stories'), ('urban-threads', 'performance_marketing', 70000, 2, 'Meta and Google campaigns'),
  ('urban-threads', 'creator_production', 50000, 12, 'UGC videos'), ('urban-threads', 'creative_design', 40000, 15, 'Ad campaign creatives'),
  ('veda-naturals', 'social_media', 45000, 20, 'Posts, reels and stories'), ('veda-naturals', 'performance_marketing', 50000, 2, 'Meta and Google campaigns'),
  ('veda-naturals', 'seo_ai_search', 35000, 20, 'Tracked keywords'), ('veda-naturals', 'creative_design', 50000, 15, 'Static creatives'),
  ('greenleaf-organics', 'social_media', 35000, 12, 'Posts, reels and stories'), ('greenleaf-organics', 'influencer_pr', 30000, 4, 'Creator collaborations')) v(brand, code, fee, qty, label)
join public.services s on s.code = v.code;

insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select distinct b.id, p.id, case p.role when 'team_lead' then 'team_lead' else 'executor' end::public.member_role, p.department_id, b.client_since
from look_takes t join public.brands b on b.slug = t.brand
join public.people p on p.department_id = t.department_id and p.role in ('team_lead', 'employee')
where not exists (select 1 from public.brand_members m where m.brand_id = b.id and m.person_id = p.id and m.to_date is null);
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select b.id, b.account_manager_id, 'account_manager', pg_temp.dept('account_management'), b.client_since from public.brands b
where not exists (select 1 from public.brand_members m where m.brand_id = b.id and m.person_id = b.account_manager_id and m.to_date is null);

insert into public.brand_links (brand_id, kind, url)
select b.id, v.kind::public.link_kind, v.url || case when v.own then b.slug else '' end
from public.brands b cross join (values ('meta_ads_manager', 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=', true), ('google_ads', 'https://ads.google.com/aw/overview?ocid=', true),
  ('meta_business_suite', 'https://business.facebook.com/latest/home?asset=', true), ('instagram', 'https://www.instagram.com/', true),
  ('google_analytics', 'https://analytics.google.com/analytics/web/#/', true), ('search_console', 'https://search.google.com/search-console?resource_id=', true),
  ('drive_folder', 'https://drive.google.com/drive/folders/', true), ('youtube_studio', 'https://studio.youtube.com/channel/', true)) v(kind, url, own)
where b.kind = 'client' and pg_temp.dice(b.slug || v.kind) < 0.86;

-- ------------------------------------------------------------------------------------------ contracts, scope, bills
-- The deals these brands came from.
insert into public.opportunities (id, code, company_name, source, city, services_interested, owner_id, owner_assigned_at, account_manager_id, stage, stage_entered_at, qualification,
                                  expected_monthly_value, expected_term_months, first_contacted_at, won_at, brand_id, created_at)
select md5('look won ' || b.slug)::uuid, 'OPP-' || lpad((100 + row_number() over (order by b.client_since, b.slug))::text, 4, '0'), b.name,
       (array['referral', 'website', 'meta_ads', 'outbound'])[1 + (pg_temp.dice(b.slug) * 3)::int]::public.lead_source, b.city, t.codes, pg_temp.who('ritika'), b.client_since - interval '40 days',
       b.account_manager_id, 'active', b.client_since::timestamptz, 'qualified', t.fee, 12, b.client_since - interval '39 days', b.client_since - interval '4 days', b.id, b.client_since - interval '41 days'
from public.brands b join (select brand, sum(fee) as fee, array_agg(distinct code) as codes from look_takes group by 1) t on t.brand = b.slug;
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, term_months, end_on, monthly_fee, gst_rate, payment_terms_days, renewal_on, signed_on, approved_by)
select md5('look contract ' || b.slug)::uuid, b.id, 'KG/2026/' || lpad((row_number() over (order by b.slug))::text, 3, '0'), 'retainer', 'active', b.client_since, 12,
       (b.client_since + interval '12 months')::date - 1, t.fee, 18, 7, (b.client_since + interval '12 months')::date, b.client_since - 6, pg_temp.who('meera')
from public.brands b join (select brand, sum(fee) as fee from look_takes group by 1) t on t.brand = b.slug;
insert into public.contract_services (contract_id, service_id, monthly_fee)
select md5('look contract ' || brand)::uuid, service_id, fee from look_takes;
insert into public.sows (id, brand_id, opportunity_id, contract_id, version, status, written_by, start_on, approved_by, approved_at, sent_on, signed_on, client_signatory, reporting_cadence)
select md5('look sow ' || b.slug)::uuid, b.id, md5('look won ' || b.slug)::uuid, c.id, 1, 'signed', b.account_manager_id, c.start_on, pg_temp.who('meera'), c.start_on - interval '5 days', c.start_on - 4, c.start_on - 2,
       'Marketing head', 'Daily ads report, monthly review'
from public.brands b join public.contracts c on c.id = md5('look contract ' || b.slug)::uuid;
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit, owner_department_id)
select md5('look item ' || brand || code)::uuid, md5('look sow ' || brand)::uuid, service_id, label, qty, unit, department_id from look_takes;

-- Six months of bills: a pro forma and, once it is paid, the tax invoice; the last month is partly open.
insert into public.invoices (id, brand_id, contract_id, kind, number, period_month, issued_on, due_on, amount, gst, total, status, sent_on, sent_by)
select md5('look bill ' || b.slug || m)::uuid, b.id, c.id, 'tax_invoice', 'INV-' || to_char(m, 'YYYYMM') || '-' || lpad((100 + (pg_temp.dice(b.slug) * 899)::int)::text, 3, '0'), m, m + 1, m + 8,
       x.a, (x.a * 18 / 100)::bigint, x.a + (x.a * 18 / 100)::bigint, 'sent', m + 1, pg_temp.who('devika')
from public.brands b join public.contracts c on c.id = md5('look contract ' || b.slug)::uuid
cross join lateral (select g::date as m from generate_series(greatest(date_trunc('month', b.client_since), date_trunc('month', pg_temp.look_day(0)) - interval '5 months'), date_trunc('month', pg_temp.look_day(0)), interval '1 month') g) g
cross join lateral (select c.monthly_fee as a) x
where not (m = date_trunc('month', pg_temp.look_day(0)) and b.slug in ('northwind-foods', 'greenleaf-organics'));
insert into public.payments (invoice_id, amount, received_on, method, reference)
select i.id, i.total, i.due_on - (pg_temp.dice(i.number) * 5)::int, 'bank_transfer', 'NEFT ' || i.number
from public.invoices i join public.brands b on b.id = i.brand_id
where i.kind = 'tax_invoice' and i.due_on < pg_temp.look_day(-20) and not (b.slug in ('aurum-jewels', 'crest-motors') and i.due_on > pg_temp.look_day(-55));

-- ------------------------------------------------------------------------------------------ ads
create temp table look_ads as select * from (values
  -- brand, platform, daily cap, spend, clicks, impressions, results, revenue: rupees, a usual day
  ('bloom-skincare', 'meta', 60000, 52800, 4100, 210000, 182, 171000, 'sales'), ('bloom-skincare', 'google', 25000, 18200, 1500, 64000, 61, 58000, 'sales'),
  ('oakline-furniture', 'meta', 40000, 27100, 2300, 150000, 31, 118000, 'sales'), ('oakline-furniture', 'google', 35000, 24300, 2100, 52000, 28, 104000, 'sales'),
  ('vista-realty', 'meta', 30000, 26400, 1900, 98000, 44, 0, 'leads'), ('vista-realty', 'google', 20000, 15800, 900, 31000, 21, 0, 'leads'),
  ('crest-motors', 'meta', 20000, 12100, 1100, 61000, 23, 0, 'leads'), ('crest-motors', 'google', 25000, 19800, 1300, 40000, 30, 0, 'leads'),
  ('saffron-kitchen', 'meta', 25000, 14900, 1700, 88000, 96, 21000, 'sales'), ('saffron-kitchen', 'google', 10000, 6100, 600, 19000, 40, 9800, 'sales'),
  ('urban-threads', 'meta', 80000, 86500, 6900, 380000, 240, 198000, 'sales'), ('urban-threads', 'google', 30000, 22100, 1800, 70000, 70, 71000, 'sales'),
  ('veda-naturals', 'meta', 70000, 48200, 5200, 260000, 310, 236000, 'sales'), ('veda-naturals', 'google', 40000, 29900, 2600, 88000, 150, 121000, 'sales')) v(brand, platform, cap, spend, clicks, seen, results, revenue, goal);
insert into public.ad_accounts (id, brand_id, platform, external_id, name, currency, time_zone, connection_status, objective, daily_cap, monthly_budget, roas_floor, cpl_target, owner_id, last_synced_at, last_error, history_read_at)
select md5('look account ' || a.brand || a.platform)::uuid, b.id, a.platform::public.ad_platform,
       case a.platform when 'meta' then '2380' || lpad((pg_temp.dice(a.brand) * 99999)::int::text, 11, '1') else '9' || lpad((pg_temp.dice(a.brand) * 99999)::int::text, 9, '4') end,
       b.name || case a.platform when 'meta' then ' Meta' else ' Google' end, 'INR', 'Asia/Kolkata',
       case when a.brand = 'oakline-furniture' and a.platform = 'meta' then 'payment_issue' when a.brand = 'crest-motors' and a.platform = 'google' then 'token_expired' else 'connected' end::public.connection_status,
       a.goal::public.ad_objective, a.cap * 100, a.cap * 2600, case a.goal when 'sales' then 2.0 end, case a.goal when 'leads' then 80000 end, pg_temp.who('farhan'), now() - interval '25 minutes', null, now() - interval '60 days'
from look_ads a join public.brands b on b.slug = a.brand;
insert into public.ad_campaigns (id, ad_account_id, external_id, name, status, objective, daily_budget, planned_launch_on, launched_on, priority)
select md5('look campaign ' || a.brand || a.platform || v.n)::uuid, md5('look account ' || a.brand || a.platform)::uuid, '7' || v.n || lpad((pg_temp.dice(a.brand || a.platform) * 9999)::int::text, 5, '0'),
       b.name || ' · ' || v.name, v.state, a.goal, a.cap * v.share, pg_temp.look_day(v.d), pg_temp.look_day(v.d + v.late), v.n = 1
from look_ads a join public.brands b on b.slug = a.brand
cross join (values (1, 'Winter sale · Prospecting', 'ACTIVE', 55, -40, 0), (2, 'Winter sale · Retargeting', 'ACTIVE', 30, -21, 1), (3, 'Always on · Brand', 'ACTIVE', 15, -70, 0), (4, 'Diwali offer', 'PAUSED', 40, -75, 0)) v(n, name, state, share, d, late);
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue, frequency, synced_at)
select md5('look account ' || a.brand || a.platform)::uuid, c.id, pg_temp.look_day(-g.n), (a.spend * 100 * x.f * c.share)::bigint, (a.seen * x.f * c.share)::bigint, (a.clicks * x.f * c.share)::bigint,
       round(a.results * x.f * x.g * c.share), case a.goal when 'leads' then round(a.results * x.f * x.g * c.share) else 0 end, case a.goal when 'sales' then round(a.results * x.f * x.g * c.share) else 0 end,
       (a.revenue * 100 * x.f * x.g * c.share)::bigint, 1.4 + pg_temp.dice(a.brand || g.n), now() - interval '25 minutes'
from look_ads a cross join generate_series(0, 62) g(n)
cross join lateral (select (0.8 + pg_temp.dice(a.brand || a.platform || g.n) * 0.4) * case g.n when 0 then 0.75 else 1 end as f, 0.85 + pg_temp.dice(g.n || a.brand) * 0.3 as g) x
cross join lateral (values (null::uuid, 1.0), (md5('look campaign ' || a.brand || a.platform || 1)::uuid, 0.55), (md5('look campaign ' || a.brand || a.platform || 2)::uuid, 0.3), (md5('look campaign ' || a.brand || a.platform || 3)::uuid, 0.15)) c(id, share);
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
select md5('look account ' || a.brand || a.platform)::uuid, x.at, (a.spend * 100 * extract(epoch from x.at - pg_temp.look_at(0, '00:00')) / extract(epoch from now() - pg_temp.look_at(0, '00:00')))::bigint
from look_ads a cross join lateral (select g as at from generate_series(now() - least(interval '10 hours', now() - pg_temp.look_at(0, '00:00')), now(), interval '30 minutes') g) x;
insert into public.ad_creatives (ad_account_id, external_ad_id, name, format, status, spend_28d, results_28d, ctr_28d, frequency_7d, ctr_change_pct, fatigued)
select md5('look account ' || a.brand || a.platform)::uuid, '55' || v.n || lpad((pg_temp.dice(a.brand || a.platform) * 9999)::int::text, 5, '0'), v.name, v.f::public.creative_format, 'active',
       (a.spend * 2800 * (0.08 + x.r * 0.22))::bigint, round(a.results * 28 * (0.08 + x.r * 0.2)), 0.5 + x.r * 2.2, 1.3 + (1 - x.r) * 3.2, case when x.r < 0.3 then -38 else 6 end, x.r < 0.3
from look_ads a cross join (values (1, 'Festive offer', 'reel'), (2, 'Founder story', 'video'), (3, 'Before and after', 'carousel'), (4, 'Bestseller', 'static'), (5, 'Unboxing', 'video')) v(n, name, f)
cross join lateral (select pg_temp.dice(a.brand || a.platform || v.name) as r) x;
insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok, capi_ok, events_ok)
select md5('look account ' || a.brand || a.platform)::uuid, pg_temp.look_day(-3), pg_temp.who('farhan'), true, a.brand <> 'saffron-kitchen', true from look_ads a where a.brand <> 'vista-realty';

-- ------------------------------------------------------------------------------------------ studio, content, SEO, creators
insert into public.studio_items (id, brand_id, category_id, type, title, stage, owner_id, sow_item_id, brief_ready, brief_ready_at, shoot_date, location, due_on, created_at)
select md5('look studio ' || t.brand || t.code || g.n)::uuid, b.id, c.id, case t.code when 'creator_production' then 'ugc' when 'video_production' then 'video' else 'design' end::public.studio_type,
       (array['Festive offer', 'Founder story', 'Bestseller', 'How it is made', 'Unboxing', 'Customer story', 'New range', 'Behind the scenes'])[1 + g.n % 8] || case t.code when 'creator_production' then ' UGC video' when 'video_production' then ' film' else ' creative' end,
       (array['brief', 'shoot_generate', 'edit', 'internal_review', 'client_review', 'changes', 'scheduled', 'edit'])[1 + g.n % 8]::public.studio_stage, pg_temp.who(case when g.n % 3 = 0 then 'kunal' else 'priya' end),
       md5('look item ' || t.brand || t.code)::uuid, true, now() - interval '8 days', case when t.code <> 'creative_design' then pg_temp.look_day(g.n - 3) end, case when t.code <> 'creative_design' then 'Andheri studio' end,
       pg_temp.look_day(g.n * 2 - 3), now() - interval '10 days'
from look_takes t join public.brands b on b.slug = t.brand left join public.studio_categories c on c.code = case t.code when 'creator_production' then 'ugc_video' when 'video_production' then 'product_video' else 'social_creative' end
cross join generate_series(1, 4) g(n) where t.code in ('creator_production', 'video_production', 'creative_design');

insert into public.social_accounts (id, brand_id, platform, handle, connection_status, posts_per_month_target, owner_id, last_synced_at)
select md5('look social ' || t.brand)::uuid, b.id, 'instagram', replace(t.brand, '-', ''), 'connected', t.qty, pg_temp.who('maya'), now() - interval '40 minutes' from look_takes t join public.brands b on b.slug = t.brand where t.code = 'social_media';
insert into public.social_metrics_daily (social_account_id, date, followers, reach, impressions, engagements, saves, shares, link_clicks)
select md5('look social ' || t.brand)::uuid, pg_temp.look_day(-g.n), 42000 + (pg_temp.dice(t.brand) * 90000)::int - g.n * 60, x.r, (x.r * 1.6)::int, (x.r * 0.05)::int, (x.r * 0.008)::int, (x.r * 0.006)::int, (x.r * 0.01)::int
from look_takes t cross join generate_series(1, 60) g(n) cross join lateral (select (6000 + pg_temp.dice(t.brand || g.n) * 22000)::int as r) x where t.code = 'social_media';
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, sow_item_id, created_at,
                                  qc_passed_by, qc_passed_at, client_approved_at, published_at, published_url, publish_correct, reach, engagements)
select md5('look post ' || t.brand || g.n)::uuid, b.id, md5('look social ' || t.brand)::uuid, (array['reel', 'post', 'carousel', 'story', 'short'])[1 + (pg_temp.dice(t.brand || g.n) * 4)::int]::public.content_format,
       (array['Product spotlight', 'Customer story', 'Festive offer', 'How-to', 'Behind the scenes', 'Bestseller drop', 'Giveaway', 'Founder note'])[1 + (pg_temp.dice(g.n || t.brand) * 7)::int], 'Caption to follow',
       pg_temp.look_at(g.n, (array['10:00', '13:30', '18:00', '20:30'])[1 + abs(g.n) % 4]::time),
       case when g.n < 0 then 'published' when g.n <= 2 then 'scheduled' when g.n <= 5 then 'approved' when g.n <= 7 then 'client_review' when g.n <= 9 then 'in_production' else 'idea' end::public.content_status,
       pg_temp.who(case when pg_temp.dice(t.brand) < 0.5 then 'maya' else 'rahul' end), md5('look item ' || t.brand || t.code)::uuid, now() - interval '30 days',
       case when g.n <= 7 then pg_temp.who('tara') end, case when g.n <= 7 then pg_temp.look_at(least(g.n - 3, -1), '12:00') end, case when g.n <= 5 then pg_temp.look_at(least(g.n - 2, -1), '15:00') end,
       case when g.n < 0 then pg_temp.look_at(g.n, '18:05') end, case when g.n < 0 then 'https://www.instagram.com/p/' || substr(md5(t.brand || g.n), 1, 11) end, case when g.n < 0 then true end,
       case when g.n < 0 then 5000 + (pg_temp.dice(t.brand || 'r' || g.n) * 40000)::int end, case when g.n < 0 then 200 + (pg_temp.dice(t.brand || 'e' || g.n) * 1900)::int end
from look_takes t join public.brands b on b.slug = t.brand cross join generate_series(-27, 13) g(n) where t.code = 'social_media' and pg_temp.dice(t.brand || 'p' || g.n) < t.qty / 40.0;

insert into public.seo_sites (id, brand_id, domain, gsc_property, ga4_property_id, owner_id, connection_status, gsc_synced_at, ga4_synced_at)
select md5('look site ' || t.brand)::uuid, b.id, replace(t.brand, '-', '') || '.test', 'sc-domain:' || replace(t.brand, '-', '') || '.test', '3' || lpad((pg_temp.dice(t.brand) * 99999)::int::text, 8, '1'), pg_temp.who('leela'), 'connected', now() - interval '6 hours', now() - interval '6 hours'
from look_takes t join public.brands b on b.slug = t.brand where t.code = 'seo_ai_search';
insert into public.seo_metrics_daily (site_id, date, clicks, impressions, avg_position, organic_sessions, organic_conversions)
select md5('look site ' || t.brand)::uuid, pg_temp.look_day(-g.n), x.c, x.c * 24, 14 + g.n * 0.05, (x.c * 1.2)::int, round(x.c * 0.02)
from look_takes t cross join generate_series(2, 95) g(n) cross join lateral (select (260 + pg_temp.dice(t.brand) * 500 + pg_temp.dice(t.brand || g.n) * 90 - g.n)::int as c) x where t.code = 'seo_ai_search';
insert into public.seo_keywords (site_id, keyword, target_position, current_position, url, priority, last_checked_on)
select md5('look site ' || t.brand)::uuid, v.k || ' ' || lower(split_part(b.industry, ',', 1)), v.t, 1 + round(pg_temp.dice(t.brand || v.k) * 24), 'https://' || replace(t.brand, '-', '') || '.test/' || replace(v.k, ' ', '-'), v.n <= 3, pg_temp.look_day(-4)
from look_takes t join public.brands b on b.slug = t.brand cross join (values (1, 'best', 3), (2, 'buy online', 5), (3, 'top rated', 5), (4, 'near me', 3), (5, 'price of', 10), (6, 'reviews of', 10), (7, 'offers on', 10)) v(n, k, t) where t.code = 'seo_ai_search';
insert into public.seo_issues (site_id, title, severity, priority, agreed_for_month, status, owner_id, due_on, found_on)
select md5('look site ' || t.brand)::uuid, v.t, v.s::public.severity, v.p, date_trunc('month', pg_temp.look_day(0))::date, v.st::public.seo_issue_status, pg_temp.who('leela'), pg_temp.look_day(v.d), pg_temp.look_day(-24)
from look_takes t cross join (values ('Crawl errors on product pages', 'high', true, 'in_progress', -1), ('Missing titles on category pages', 'medium', true, 'open', 6), ('Slow largest paint on phones', 'medium', false, 'open', 12)) v(t, s, p, st, d) where t.code = 'seo_ai_search';

insert into public.creators (id, name, handle, platform, profile_url, sector_id, categories, city, followers, avg_views, engagement_rate, internal_score, status, rate_card)
select md5('look creator ' || v.n)::uuid, v.n, '@' || lower(replace(v.n, ' ', '')), 'instagram', 'https://www.instagram.com/' || lower(replace(v.n, ' ', '')), (select id from public.sectors s where s.code = v.s), array[v.s], v.c, v.f * 1000, v.w * 1000, v.e, v.q, 'active', jsonb_build_object('reel', v.f * 20000)
from (values ('Riya Kapoor', 'beauty', 'Mumbai', 182, 96, 4.8, 4.7), ('Aman Sethi', 'food', 'Delhi', 94, 71, 6.1, 4.5), ('Nikita Rao', 'fashion', 'Bengaluru', 310, 140, 3.2, 4.2), ('Kabir Malhotra', 'fitness_sports', 'Mumbai', 66, 58, 7.4, 4.6),
             ('Sara Ali', 'beauty', 'Hyderabad', 48, 41, 8.1, 4.4), ('Dhruv Menon', 'tech_gadgets', 'Chennai', 220, 118, 3.9, 4.1), ('Ishaan Gill', 'lifestyle', 'Chandigarh', 128, 74, 5.2, 4.0), ('Tanvi Shah', 'home_decor', 'Ahmedabad', 75, 52, 6.6, 4.3),
             ('Meher Bedi', 'jewellery', 'Jaipur', 158, 88, 4.4, 4.5), ('Arnav Pillai', 'food', 'Kochi', 57, 49, 7.9, 4.2)) v(n, s, c, f, w, e, q);
insert into public.influencer_campaigns (id, brand_id, name, objective, budget, start_on, end_on, owner_id, status)
select md5('look push ' || v.b)::uuid, pg_temp.brand(v.b), v.n, v.o, v.m * 100, pg_temp.look_day(v.f), pg_temp.look_day(v.f + 40), pg_temp.who('zoya'), 'live'
from (values ('bloom-skincare', 'January launch', 'Reach before the launch', 450000, -8), ('aurum-jewels', 'Wedding season', 'Reels with bridal looks', 380000, -25), ('saffron-kitchen', 'New menu tastings', 'Visits to six outlets', 220000, -15), ('greenleaf-organics', 'Organic pantry', 'First orders', 180000, 3)) v(b, n, o, m, f);
insert into public.campaign_creators (campaign_id, creator_id, status, fee, deliverables, due_on)
select md5('look push ' || v.b)::uuid, md5('look creator ' || v.c)::uuid, v.s::public.creator_status, v.f * 100, '1 reel, 2 stories', pg_temp.look_day(v.d)
from (values ('bloom-skincare', 'Riya Kapoor', 'submitted', 65000, 9), ('bloom-skincare', 'Sara Ali', 'submitted', 28000, 9), ('bloom-skincare', 'Ishaan Gill', 'shortlisted', 40000, 12), ('aurum-jewels', 'Meher Bedi', 'shortlisted', 55000, -2),
             ('aurum-jewels', 'Nikita Rao', 'submitted', 90000, 4), ('saffron-kitchen', 'Aman Sethi', 'shortlisted', 35000, 3), ('saffron-kitchen', 'Arnav Pillai', 'submitted', 22000, 6)) v(b, c, s, f, d);
insert into public.creator_outreach (creator_id, brand_id, by_id, at, channel, responded, outcome)
select id, pg_temp.brand('bloom-skincare'), pg_temp.who('omar'), now() - interval '4 days', 'email', internal_score > 4.2, case when internal_score > 4.2 then 'Interested, sent the brief' end from public.creators where id = md5('look creator ' || name)::uuid;

-- ------------------------------------------------------------------------------------------ projects
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status, health, health_reason, start_on, target_end_on, value, approver_id, waiting_since, needs_approval)
select md5('look project ' || v.code)::uuid, v.code, pg_temp.brand(v.b), d.unit_id, d.id, v.n, v.k::public.project_kind, pg_temp.who(v.o), v.s::public.project_status, v.h::public.health, v.why, pg_temp.look_day(v.f), pg_temp.look_day(v.t), v.m * 100,
       pg_temp.who(v.ap), case when v.ap is not null then now() - make_interval(days => v.w) end, v.ap is not null
from (values
  ('AI-11', 'vista-realty', 'ai', 'AI chatbot', 'chatbot', 'aditi', 'live', 'green', null, -120, -10, 40000, null, 0),
  ('AI-12', 'vista-realty', 'ai', 'AI lead-routing agent', 'ai_agent', 'samir', 'build', 'red', 'Client API credentials not received', -40, 18, 40000, null, 0),
  ('AI-14', 'lumen-health', 'ai', 'AI support assistant', 'chatbot', 'samir', 'uat', 'amber', 'Evaluation run 3 is under review', -55, 9, 55000, null, 0),
  ('AI-15', 'lumen-health', 'ai', 'Landing page', 'website', 'aditi', 'awaiting_approval', null, null, null, 30, 40000, 'arjun', 6),
  ('AI-16', 'saffron-kitchen', 'ai', 'AI chatbot', 'chatbot', 'aditi', 'live', 'green', null, -100, -20, 50000, null, 0),
  ('AI-18', 'urban-threads', 'ai', 'Landing page', 'website', 'aditi', 'awaiting_approval', null, null, null, 24, 35000, 'meera', 3),
  ('TE-21', 'pixel-labs', 'tech', 'Store rebuild', 'ecommerce', 'harsh', 'build', 'green', null, -60, 35, 150000, null, 0),
  ('TE-22', 'crest-motors', 'tech', 'Kiganto CRM', 'saas', 'harsh', 'live', 'green', null, -80, -5, 30000, null, 0),
  ('TE-23', 'saffron-kitchen', 'tech', 'Kiganto CRM', 'saas', 'kavya', 'live', 'green', null, -90, -30, 35000, null, 0)) v(code, b, d, n, k, o, s, h, why, f, t, m, ap, w)
join public.departments d on d.code = v.d;
insert into public.milestones (project_id, name, due_on, status, acceptance_criteria)
select md5('look project ' || v.c)::uuid, v.n, pg_temp.look_day(v.d), v.s::public.milestone_status, v.a
from (values ('AI-12', 'Agent answers in WhatsApp', -2, 'in_progress', 'Ten test chats routed to the right agent'), ('AI-12', 'Handover to the client team', 18, 'planned', 'Two people trained'),
             ('AI-14', 'Evaluation run 3', 1, 'submitted', '90% of the test questions right'), ('AI-14', 'Go live on the website', 9, 'planned', 'No open critical defect'),
             ('TE-21', 'Checkout and payments', 3, 'in_progress', 'Paid test order on three phones'), ('TE-21', 'Product import', 14, 'planned', 'All 420 products in'), ('TE-21', 'Launch', 35, 'planned', 'Client signs off')) v(c, n, d, s, a);
insert into public.defects (project_id, title, severity, owner_id, reported_on, due_on)
select md5('look project ' || v.c)::uuid, v.t, v.s::public.severity, pg_temp.who(v.o), pg_temp.look_day(v.r), pg_temp.look_day(v.d)
from (values ('TE-21', 'Payment fails with a saved card', 'critical', 'kavya', -1, 0), ('TE-21', 'Coupon box overlaps the total on small phones', 'low', 'yash', -4, 6), ('AI-14', 'Assistant answers in English to a Hindi question', 'high', 'samir', -2, 1)) v(c, t, s, o, r, d);
insert into public.releases (project_id, version, released_at, notes)
select md5('look project ' || v.c)::uuid, v.v, now() - make_interval(days => v.d), v.n from (values ('TE-21', '2.2', 34, 'Cart and wish list'), ('TE-21', '2.3', 13, 'Product filters'), ('AI-14', '0.9', 6, 'New answers for clinics'), ('TE-22', '1.8', 20, 'Pipeline view')) v(c, v, d, n);
insert into public.evaluations (project_id, metric, value, target, run_at)
select md5('look project ' || v.c)::uuid, v.m, v.x, v.t, now() - make_interval(days => v.d) from (values ('AI-14', 'Task success', 88, 90, 9), ('AI-14', 'Task success', 91, 90, 1), ('AI-12', 'Right routing', 84, 95, 3)) v(c, m, x, t, d);

-- ------------------------------------------------------------------------------------------ tasks
update public.tasks set key = 'KG-' || (900 + substr(key, 4)::int - 1000) where key like 'KG-10%';
insert into public.tasks (id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, reviewer_id, priority, effort, status, due_at, created_at, acknowledged_at, started_at, submitted_at, reviewed_at, approved_at,
                          first_pass, blocked_reason, blocked_needed_from, source)
select md5('look task ' || v.k)::uuid, v.k, v.t, pg_temp.brand(v.b), d.unit_id, d.id, pg_temp.who(v.a), pg_temp.who(v.o), pg_temp.who(v.r), v.p::public.priority, 'm', v.s::public.task_status, pg_temp.look_at(v.due, '18:30'),
       pg_temp.look_at(v.due - 6, '10:00'), case when v.s <> 'assigned' then pg_temp.look_at(v.due - 5, '10:00') end, case when v.s not in ('assigned', 'acknowledged') then pg_temp.look_at(v.due - 4, '11:00') end,
       case when v.s in ('submitted', 'under_review', 'changes_requested', 'approved') then now() - interval '20 hours' end, case when v.s in ('changes_requested', 'approved') then now() - interval '4 hours' end,
       case when v.s = 'approved' then now() - interval '4 hours' end, case when v.s = 'approved' then true end, v.why, case when v.why is not null then pg_temp.who(v.r) end, 'manual'
from (values
  ('KG-1041', 'Publish December festive carousel set', 'social_media', 'bloom-skincare', 'maya', 'tara', 'tara', 'high', 'in_progress', 0, null),
  ('KG-1042', 'Fix scheduled post with the wrong brand tag', 'social_media', 'aurum-jewels', 'rahul', 'tara', 'tara', 'high', 'blocked', -1, 'Waiting for the client to confirm their new handle'),
  ('KG-1043', 'January content calendar draft', 'social_media', 'northwind-foods', 'rahul', 'tara', 'tara', 'normal', 'submitted', 1, null),
  ('KG-1050', 'Launch lead-gen campaign v2', 'performance_ads', 'vista-realty', 'farhan', 'vikram', 'vikram', 'high', 'under_review', 0, null),
  ('KG-1051', 'Verify conversion pixel on checkout', 'performance_ads', 'bloom-skincare', 'farhan', 'vikram', 'vikram', 'high', 'assigned', -2, null),
  ('KG-1052', 'Shift Urban Threads budget to the 11 PM to 1 AM window', 'performance_ads', 'urban-threads', 'vikram', 'kabir', 'kabir', 'high', 'in_progress', 0, null),
  ('KG-1060', 'Resolve crawl errors on product pages', 'seo', 'oakline-furniture', 'leela', 'neel', 'neel', 'high', 'in_progress', -1, null),
  ('KG-1061', 'Monthly SEO report for November', 'seo', 'lumen-health', 'leela', 'neel', 'neel', 'normal', 'changes_requested', 2, null),
  ('KG-1062', 'Keyword map for new service pages', 'seo', 'pixel-labs', 'neel', 'kabir', 'kabir', 'low', 'acknowledged', 5, null),
  ('KG-1070', 'Creator shortlist for January launch', 'influencer', 'bloom-skincare', 'omar', 'zoya', 'zoya', 'high', 'submitted', 0, null),
  ('KG-1071', 'Collect usage-rights forms from 6 creators', 'influencer', 'aurum-jewels', 'omar', 'zoya', 'zoya', 'normal', 'blocked', -3, 'Two creators have not returned signed forms'),
  ('KG-1080', 'Winter catalogue product shoot', 'studio', 'oakline-furniture', 'priya', 'kunal', 'kunal', 'high', 'in_progress', 2, null),
  ('KG-1081', 'Final retouched assets handover', 'studio', 'aurum-jewels', 'priya', 'kunal', 'kunal', 'normal', 'assigned', -1, null),
  ('KG-1082', 'Hand Studio assets to Social for Aurum', 'studio', 'aurum-jewels', 'kunal', 'nisha', 'nisha', 'high', 'in_progress', 0, null),
  ('KG-1090', 'Assistant evaluation run 3', 'ai', 'lumen-health', 'samir', 'aditi', 'aditi', 'high', 'under_review', 0, null),
  ('KG-1091', 'Deploy WhatsApp lead-routing agent', 'ai', 'vista-realty', 'samir', 'aditi', 'aditi', 'high', 'blocked', -2, 'Client API credentials not received'),
  ('KG-1100', 'Fix checkout payment bug', 'tech', 'pixel-labs', 'kavya', 'harsh', 'harsh', 'urgent', 'in_progress', 0, null),
  ('KG-1101', 'Release 2.4 to production', 'tech', 'pixel-labs', 'yash', 'harsh', 'harsh', 'normal', 'submitted', 1, null),
  ('KG-1102', 'CRM pipeline view for Crest Motors', 'tech', 'crest-motors', 'yash', 'harsh', 'harsh', 'low', 'assigned', 6, null),
  ('KG-1110', 'Proposal brief for Lumen Health expansion', 'account_management', 'lumen-health', 'ananya', 'meera', 'meera', 'normal', 'in_progress', 1, null),
  ('KG-1111', 'Onboarding checklist for Greenleaf Organics', 'account_management', 'greenleaf-organics', 'dev', 'meera', 'meera', 'high', 'in_progress', -1, null),
  ('KG-1103', 'Agency case-study deck refresh', 'social_media', null, 'maya', 'tara', 'tara', 'low', 'approved', -4, null)) v(k, t, d, b, o, a, r, p, s, due, why)
join public.departments d on d.code = v.d;
insert into public.blockers (task_id, brand_id, raised_by, owner_id, impact, needed_from_id, required_by, next_action, review_on, severity)
select md5('look task ' || v.k)::uuid, pg_temp.brand(v.b), pg_temp.who(v.r), pg_temp.who(v.o), v.i, pg_temp.who(v.n), pg_temp.look_day(v.d), v.a, pg_temp.look_day(1), v.s::public.severity
from (values ('KG-1091', 'vista-realty', 'samir', 'aditi', 'The agent cannot go live, and leads wait for a person', 'ananya', -1, 'Call their IT head', 'high'), ('KG-1071', 'aurum-jewels', 'omar', 'zoya', 'Two reels cannot be used in ads', 'zoya', 1, 'Send the form again on WhatsApp', 'medium'),
             ('KG-1042', 'aurum-jewels', 'rahul', 'tara', 'Post is off the calendar until the handle is right', 'ananya', 0, 'Ask the client today', 'medium')) v(k, b, r, o, i, n, d, a, s);
insert into public.handoffs (from_department_id, to_department_id, task_id, brand_id, requested_by, due_on)
select pg_temp.dept(v.f), pg_temp.dept(v.t), md5('look task ' || v.k)::uuid, pg_temp.brand(v.b), pg_temp.who(v.w), pg_temp.look_day(v.d)
from (values ('studio', 'social_media', 'KG-1082', 'aurum-jewels', 'kunal', 0), ('performance_ads', 'studio', 'KG-1052', 'urban-threads', 'vikram', 2), ('seo', 'tech', 'KG-1060', 'oakline-furniture', 'neel', 1)) v(f, t, k, b, w, d);
insert into public.decisions (title, context, options, owner_id, decider_id, required_by, impact_if_delayed, brand_id, recommendation)
select v.t, v.c, v.o, pg_temp.who(v.w), pg_temp.who(v.d), pg_temp.look_day(v.n), v.i, pg_temp.brand(v.b), v.r
from (values ('Approve Q1 pricing model for AI retainers', 'Fixed monthly retainer or milestone billing. The Meridian Logistics proposal waits on this.', 'Fixed retainer; milestone billing', 'aditi', 'arjun', 1, 'Proposal slips a week', null, 'Fixed retainer'),
             ('Extra creator budget for the Bloom January launch', 'Shortlist exceeds the approved budget by three creators.', 'Raise the budget; drop three creators', 'kabir', 'meera', 0, 'Launch date at risk', 'bloom-skincare', 'Raise the budget'),
             ('Confirm whether the Operations Head covers Studio', 'Handoff ownership between Studio and Social is unclear.', 'Yes; no', 'nisha', 'arjun', 3, 'Repeat handoff delays', null, 'Yes'),
             ('Raise Urban Threads daily cap or hold spend', 'Meta spend crossed the ₹80,000 daily cap by 6 PM; return on ad spend is still 2.5×.', 'Raise the cap; hold spend', 'vikram', 'meera', 0, 'Campaigns stop at the cap', 'urban-threads', 'Raise the cap')) v(t, c, o, w, d, n, i, b, r);

-- Four weeks of work that is done, so the KPIs have something to count.
insert into public.tasks (key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, reviewer_id, priority, effort, status, due_at, created_at, acknowledged_at, started_at, submitted_at, reviewed_at, approved_at, closed_at, first_pass, source)
select 'KG-' || (500 + row_number() over (order by p.work_email, g.n)), (array['Weekly report', 'Creative set', 'Page fixes', 'Client answers', 'Plan for next week', 'Quality check'])[1 + g.n % 6] || ' ' || g.n, null, d.unit_id, d.id, p.manager_id, p.id, p.manager_id, 'normal', 's', 'closed',
       x.due, x.due - interval '5 days', x.due - interval '4 days', x.due - interval '3 days', x.done - interval '20 hours', x.done - interval '2 hours', x.done - interval '2 hours', x.done, pg_temp.dice(p.work_email || 'f' || g.n) < 0.84, 'manual'
from public.people p join public.departments d on d.id = p.department_id cross join generate_series(1, 26) g(n)
cross join lateral (select pg_temp.look_at(-g.n, '18:30') as due, pg_temp.look_at(-g.n, '18:30') + make_interval(hours => case when pg_temp.dice(p.work_email || 'l' || g.n) < 0.85 then -5 else 20 end) as done) x
where p.role in ('team_lead', 'employee') and g.n % 2 = 1;
-- The regular work of everybody else (docs/02 F8), so that they have a score as well: two or three a week, checked by whoever checks it.
insert into public.tasks (key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, reviewer_id, priority, effort, status, due_at, created_at, acknowledged_at, started_at, submitted_at, reviewed_at, approved_at, closed_at, first_pass, source)
select 'KG-' || (750 + row_number() over (order by p.work_email, g.n)), v.titles[1 + g.n % 3],
       case when p.role = 'account_manager' then (select b.id from public.brands b where b.account_manager_id = p.id and b.kind = 'client' order by md5(b.slug || g.n) limit 1) end,
       d.unit_id, d.id, c.id, p.id, c.id, 'normal', 's', 'closed', x.due, x.due - interval '7 days', x.due - interval '4 days', x.due - interval '2 days', x.done - interval '3 hours', x.done - interval '2 hours', x.done - interval '2 hours', x.done,
       pg_temp.dice(p.work_email || 'f' || g.n) < 0.86, 'recurring'
from (values ('finance', array['Send the monthly invoices', 'Follow up unpaid invoices', 'Check the payments of the month']), ('hr', array['Check the staff records', 'Check the papers and checklists of new joiners', 'Remind people of policies not yet acknowledged']),
             ('talent', array['Go through offers and joinings', 'Bring the open positions up to date', 'Go through the shortlists with the hiring managers']), ('sales_exec', array['Complete the notes of your calls', 'Bring your deals up to date', 'Follow up proposals without an answer']),
             ('sales_ops', array['Mark duplicate leads', 'Clean up the open leads and follow-ups', 'Check how leads were given out']), ('account_manager', array['Weekly client check-in', 'Weekly client check-in', 'Write and send the monthly report']),
             ('sales_head', array['Look at how deals moved on last month', 'Go through the pipeline', 'Go through contracts that renew or end']), ('operations_head', array['Go through projects and late work', 'Go through handoffs and blockers', 'Go through projects and late work']),
             ('digital_marketing_head', array['Check that the client reports went out', 'Go through the health of the Agency''s clients', 'Go through the budget plans for next month'])) v(role, titles)
join public.people p on p.role = v.role::public.app_role and p.employment_status <> 'exited'
join public.departments d on d.id = coalesce(p.department_id, pg_temp.dept('management')) join public.people c on c.id = private.task_checker(p.id, d.id, null) cross join generate_series(1, 29) g(n)
cross join lateral (select pg_temp.look_at(-g.n, '18:30') as due, pg_temp.look_at(-g.n, '18:30') + make_interval(hours => case when pg_temp.dice(p.work_email || 'r' || g.n) < 0.88 then -4 else 20 end) as done) x
where g.n % 7 in (1, 3, 6) or g.n = 14;
insert into public.task_templates (name, items, recurrence, gives_to, for_role, instructions)
select v.n, jsonb_build_array(jsonb_build_object('title', v.n, 'effort', 's', 'offset_days', 0)), v.r, v.g::public.recurring_receiver, v.f::public.app_role, v.i
from (values ('Follow up unpaid invoices', 'FREQ=WEEKLY;BYDAY=TU', 'role', 'finance', 'Go through the invoices that are past their due day and ask for the payment.'),
             ('Check the papers and checklists of new joiners', 'FREQ=WEEKLY;BYDAY=MO', 'role', 'hr', 'Are the papers in, and is every item of the checklist done by its day?'),
             ('Bring your deals up to date', 'FREQ=WEEKLY;BYDAY=FR', 'role', 'sales_exec', 'Every open deal has a next action, a follow-up day, an expected value and the right stage.'),
             ('Weekly client check-in', 'FREQ=WEEKLY;BYDAY=TU', 'brand_managers', null, 'Talk to the client, then set the health of the client.')) v(n, r, g, f, i);
select count(*) from (select tasks.create_recurring()) x;
insert into public.milestones (project_id, name, due_on, status, acceptance_criteria, accepted_by, accepted_at)
select p.id, 'Step ' || g.n, pg_temp.look_day(-g.n * 6), 'accepted', 'Agreed with the client', p.owner_id, pg_temp.look_at(-g.n * 6 + case when g.n = 2 then 2 else -1 end, '16:00')
from public.projects p cross join generate_series(1, 4) g(n) where p.code in ('AI-12', 'AI-14', 'TE-21');

-- ------------------------------------------------------------------------------------------ sales
insert into public.opportunities (id, code, company_name, contact_name, source, source_detail, city, services_interested, owner_id, owner_assigned_at, account_manager_id, stage, stage_entered_at, qualification, expected_monthly_value,
                                  expected_term_months, next_action, next_action_due_on, follow_up_on, first_contacted_at, created_at)
select md5('look deal ' || v.n)::uuid, 'OPP-' || (200 + v.o), v.n, v.w, v.src::public.lead_source, null, v.c, v.s, pg_temp.who('ritika'), now() - make_interval(days => v.d + 2), pg_temp.who(v.am), v.st::public.opp_stage, now() - make_interval(days => v.d),
       'qualified', v.m * 100, v.term, v.nx, pg_temp.look_day(v.f), pg_temp.look_day(v.f), now() - make_interval(days => v.d + 1), now() - make_interval(days => v.d + 4)
from (values
  (1, 'Lotus Bakery', 'Farida Lal', 'website', 'Pune', array['social_media', 'creator_production'], 'ananya', 'contacted', 45000, 6, 'Align C1', 1, 3), (2, 'Vertex Fintech', 'Nakul Jain', 'referral', 'Bengaluru', array['web_development'], 'ananya', 'pro_forma', 180000, 6, 'Pro forma sent; waiting for the advance', 3, 4),
  (3, 'Tiny Toes', 'Rhea Dutt', 'meta_ads', 'Mumbai', array['social_media'], 'dev', 'proposal', 25000, 3, 'Fails the billing rules', 1, 5), (4, 'Orbit Electronics', 'Joel Mathew', 'event', 'Kochi', array['performance_marketing', 'creative_design'], 'dev', 'sow', 80000, 12, 'Write the SOW with the Ads and Studio leads', 1, 6),
  (5, 'Lumen Health expansion', 'Dr Asha Nair', 'referral', 'Hyderabad', array['ai_websites'], 'ananya', 'growth_plan', 40000, 3, 'Brief to the AI Team Lead', 1, 2), (6, 'Bright Smiles', 'Karan Vij', 'google_ads', 'Delhi', array['performance_marketing'], 'dev', 'c1', 60000, 6, 'Run C1', 0, 1),
  (7, 'Hilltop Resorts', 'Mina Rai', 'outbound', 'Shimla', array['seo_ai_search', 'social_media'], 'ananya', 'c2', 85000, 12, 'Confirm the scope', 2, 9)) v(o, n, w, src, c, s, am, st, m, term, nx, f, d);
insert into public.growth_plans (opportunity_id, version, prepared_by, presented_by, presented_on, summary, proposed_actions, status)
select o.id, 1, o.account_manager_id, pg_temp.who(v.p), pg_temp.look_day(v.d), v.a, v.a, 'accepted'
from (values ('Tiny Toes', 'tara', -4, 'Reels-first plan, 3 creators a month, festive bundle push'), ('Vertex Fintech', 'harsh', -14, 'Custom onboarding portal with KYC flow; phase 1 in 10 weeks'),
             ('Orbit Electronics', 'vikram', -18, 'Meta and Google search for launch week, 12 static creatives a month')) v(n, p, d, a) join public.opportunities o on o.id = md5('look deal ' || v.n)::uuid;
insert into public.calls (opportunity_id, kind, scheduled_at, owner_id, status)
select md5('look deal ' || v.n)::uuid, v.k::public.call_kind, pg_temp.look_at(v.d, v.t::time), pg_temp.who(v.w), 'scheduled'
from (values ('Lotus Bakery', 'c1', 2, '12:00', null), ('Bright Smiles', 'c1', 0, '20:30', null), ('Hilltop Resorts', 'c2', 1, '15:00', 'ananya')) v(n, k, d, t, w);

-- ------------------------------------------------------------------------------------------ meetings
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id, location)
select md5('look meeting ' || v.t)::uuid, v.k::public.meeting_kind, v.t, pg_temp.look_at(v.d, v.h::time), pg_temp.look_at(v.d, v.h::time) + interval '45 minutes', pg_temp.who(v.w[1]), pg_temp.brand(v.b), v.l
from (values
  ('client_call', 'C1 with Bright Smiles', 0, '20:30', array['rohan', 'dev'], null, null), ('client_call', 'C2 with Hilltop Resorts', 1, '15:00', array['ananya', 'neel'], null, null), ('client_call', 'C2 with Meridian Logistics', 2, '15:00', array['dev', 'aditi', 'rohan'], null, null),
  ('client_call', 'Proposal follow-up with Mango Mobile', 2, '15:30', array['dev', 'arjun'], null, null), ('shoot', 'Winter catalogue shoot for Oakline', 2, '09:30', array['kunal', 'priya', 'dev'], 'oakline-furniture', 'Andheri studio'),
  ('review', 'Release 2.4 go or no-go', 1, '17:00', array['harsh', 'yash', 'kavya', 'nisha', 'arjun'], 'pixel-labs', null), ('interview', 'Senior Performance Marketer, round 2', 3, '12:00', array['sana', 'vikram'], null, null),
  ('internal', 'Weekly leadership review', 2, '10:00', array['arjun', 'meera', 'nisha', 'kabir', 'pooja'], null, null), ('review', 'Bloom creator shortlist review', 0, '21:30', array['zoya', 'omar', 'ananya', 'kabir', 'arjun'], 'bloom-skincare', null),
  ('internal', 'Agency stand-up', 1, '09:45', array['kabir', 'tara', 'vikram', 'neel', 'zoya', 'maya', 'rahul', 'farhan', 'leela', 'omar'], null, null), ('internal', 'Agency stand-up, last week', -6, '09:45', array['kabir', 'tara', 'vikram', 'maya', 'farhan'], null, null),
  ('client_call', 'Monthly review with Veda Naturals', -4, '11:30', array['ananya', 'vikram', 'tara', 'farhan'], 'veda-naturals', null)) v(k, t, d, h, w, b, l);
insert into public.meeting_participants (meeting_id, person_id, response)
select m.id, p.id, 'accepted' from (values
  ('C1 with Bright Smiles', array['rohan', 'dev']), ('C2 with Hilltop Resorts', array['ananya', 'neel']), ('C2 with Meridian Logistics', array['dev', 'aditi', 'rohan']), ('Proposal follow-up with Mango Mobile', array['dev', 'arjun']), ('Winter catalogue shoot for Oakline', array['kunal', 'priya', 'dev']),
  ('Release 2.4 go or no-go', array['harsh', 'yash', 'kavya', 'nisha', 'arjun']), ('Senior Performance Marketer, round 2', array['sana', 'vikram']), ('Weekly leadership review', array['arjun', 'meera', 'nisha', 'kabir', 'pooja']), ('Bloom creator shortlist review', array['zoya', 'omar', 'ananya', 'kabir', 'arjun']),
  ('Agency stand-up', array['kabir', 'tara', 'vikram', 'neel', 'zoya', 'maya', 'rahul', 'farhan', 'leela', 'omar']), ('Agency stand-up, last week', array['kabir', 'tara', 'vikram', 'maya', 'farhan']), ('Monthly review with Veda Naturals', array['ananya', 'vikram', 'tara', 'farhan'])) v(t, w)
join public.meetings m on m.id = md5('look meeting ' || v.t)::uuid join public.people p on split_part(p.work_email::text, '@', 1) = any (v.w)
where not exists (select 1 from public.meeting_participants x where x.meeting_id = m.id and x.person_id = p.id);

-- ------------------------------------------------------------------------------------------ remarks: thread, then the messages in order
create temp table look_chats (n int, type text, id text, page text, anchor text, kind text, by_who text, to_who text, due int, lines jsonb);
insert into look_chats values
  (1, 'brand', pg_temp.brand('urban-threads')::text, 'brands', null, 'escalation', 'arjun', 'vikram', -1, '[["arjun", -46, "Spend crosses the daily cap by 6 PM almost every day. Send me a revised cap with the ROAS case, or hold spend."]]'),
  (2, 'opportunity', md5('look deal Orbit Electronics')::uuid::text, 'sales', null, 'instruction', 'meera', 'dev', 0, '[["meera", -70, "The SOW has waited a week. Call them today and log the follow-up here."], ["dev", -22, "Spoke to their marketing head. Sign-off expected Monday; they asked for a UGC sample pack."]]'),
  (3, 'task', md5('look task KG-1091')::uuid::text, 'tasks', null, 'question', 'arjun', 'samir', 1, '[["arjun", -26, "Who on the client side owes us the API credentials, and have we escalated to their CTO?"]]'),
  (4, 'page', null, 'ads', null, 'feedback', 'kabir', 'vikram', 1, '[["kabir", -50, "Add the city split to every client daily report; clients keep asking where sales come from."], ["vikram", -44, "Added from today''s report onwards."]]'),
  (5, 'task', md5('look task KG-1081')::uuid::text, 'tasks', null, 'feedback', 'meera', 'kunal', 2, '[["meera", -5, "Retouching on the last catalogue was excellent. Keep this standard for the January shoot and share the checklist with Priya."]]'),
  (6, 'kpi', pg_temp.who('farhan')::text, 'home', 'kpi:EMP-01', 'question', 'vikram', 'farhan', 0, '[["vikram", -30, "Two Urban Threads campaigns went live a day late this week. What held them up?"], ["farhan", -27, "Studio sent the winter sale creatives on Tuesday evening instead of Monday, so I launched the next morning."], ["kabir", -25, "Vikram, put the Studio handoff date on the launch checklist so we see this coming."], ["vikram", -6, "Added. Kunal now confirms the handoff date in the stand-up."]]'),
  (7, 'kpi', pg_temp.who('vikram')::text, 'home', 'kpi:TL-02', 'question', 'kabir', 'vikram', 1, '[["kabir", -52, "Task closure dipped this week. Which tasks slipped, and what is the fix?"], ["vikram", -47, "KG-1050 and KG-1051 waited on client approvals. Both close tomorrow."]]'),
  (8, 'page', null, 'content', null, 'instruction', 'meera', 'tara', 1, '[["meera", -28, "Move the Bloom Skincare festive posts up by two days; the client wants them live before their sale starts."]]'),
  (9, 'brand', pg_temp.brand('bloom-skincare')::text, 'brands', null, 'question', 'arjun', 'ananya', 1, '[["arjun", -8, "Is the creator budget for January agreed with the client?"], ["ananya", -7, "They agreed on seven creators. I asked for three more and expect an answer tomorrow."], ["arjun", -1, "Good. Tell me here when it is signed."]]'),
  (10, 'person', pg_temp.who('farhan')::text, 'people', null, 'instruction', 'pooja', 'farhan', -1, '[["pooja", -72, "Your review form is still pending. Please complete the self-assessment."]]'),
  (11, 'task', md5('look task KG-1041')::uuid::text, 'tasks', null, 'instruction', 'tara', 'maya', 0, '[["tara", -9, "Use the new product photos in slide 2 and 3."], ["maya", -8, "Done, slides 2 and 3 are new. Please look at the caption too."]]'),
  (12, 'task', md5('look task KG-1052')::uuid::text, 'tasks', null, 'question', 'kabir', 'vikram', 1, '[["kabir", -4, "How much of the budget moves to the late window?"], ["vikram", -2, "A third, from tonight. I report the result on Friday."]]');
do $$
declare c record; l record; v uuid;
begin
  for c in select * from look_chats order by n loop
    v := md5('look chat ' || c.n)::uuid;
    insert into public.threads (id, record_type, record_id, page_key, anchor, type, assignee_id, due_at, created_by, created_at)
    values (v, c.type, c.id::uuid, c.page, c.anchor, c.kind::public.thread_type, pg_temp.who(c.to_who), pg_temp.look_at(c.due, '19:30'), pg_temp.who(c.by_who), now() + make_interval(hours => (c.lines -> 0 ->> 1)::int));
    for l in select x ->> 0 as w, (x ->> 1)::int as h, x ->> 2 as b from jsonb_array_elements(c.lines) with ordinality t(x, o) order by o loop
      insert into public.thread_messages (thread_id, author_id, body, created_at) values (v, pg_temp.who(l.w), l.b, now() + make_interval(hours => l.h));
    end loop;
    -- As start_thread does for the person who raises it; and the time of the last message, not of this script.
    perform threads.add_participant(v, pg_temp.who(c.by_who), 'raiser');
    update public.threads set last_message_at = (select max(m.created_at) from public.thread_messages m where m.thread_id = v) where id = v;
  end loop;
end $$;

-- ------------------------------------------------------------------------------------------ updates, people, hiring
insert into public.daily_updates (person_id, work_date, completed, in_progress, pending, blocker, no_blocker, next_step, submitted_at)
select p.id, pg_temp.look_day(-g.n), 'Finished yesterday''s list and answered the client questions', 'Work for ' || (array['Bloom Skincare', 'Urban Threads', 'Aurum Jewels', 'Pixel Labs'])[1 + (pg_temp.dice(p.work_email || g.n) * 3)::int], 'Review of the January plan', null, true, 'Start with the overdue task tomorrow', least(pg_temp.look_at(-g.n, '18:10'), now())
from public.people p cross join generate_series(0, 24) g(n)
where p.daily_update_required and work.is_working_day(pg_temp.look_day(-g.n)) and pg_temp.dice(p.work_email || 'u' || g.n) < 0.86;
insert into public.department_summaries (department_id, week_start, submitted_by, milestones, deliverables, client_issues, blockers, next_priorities, submitted_at)
select d.id, w.d, d.lead_person_id, 'Two milestones accepted, one moved by three days', 'All planned items out but two', 'None open', 'One client answer missing', 'Clear the overdue tasks, plan January', (w.d + 7 + time '10:20') at time zone 'Asia/Kolkata'
from public.departments d cross join lateral (select (date_trunc('week', pg_temp.look_day(0)) - make_interval(days => 7 * g))::date as d from generate_series(2, 4) g) w
where d.lead_person_id is not null and d.code in ('social_media', 'performance_ads', 'seo', 'studio', 'tech', 'ai', 'influencer');
insert into public.leave_requests (person_id, from_date, to_date, kind, reason, status, decided_by, decided_at)
select pg_temp.who(v.p), pg_temp.look_day(v.f), pg_temp.look_day(v.t), v.k, v.r, v.s::public.leave_status, pg_temp.who(v.d), case when v.d is not null then now() - interval '2 days' end
from (values ('farhan', 9, 11, 'casual', 'Family wedding', 'pending', null), ('leela', 16, 16, 'casual', 'Bank work', 'pending', null), ('kavya', 2, 3, 'casual', 'Travel', 'approved', 'harsh')) v(p, f, t, k, r, s, d);
insert into public.requisitions (id, department_id, role_title, skills, urgency, reason, requested_by, approved_by, approved_at, status, created_at)
select md5('look role ' || v.t)::uuid, pg_temp.dept(v.d), v.t, v.s, v.u::public.priority, v.r, pg_temp.who(v.w), pg_temp.who('meera'), now() - make_interval(days => v.n), 'open', now() - make_interval(days => v.n + 2)
from (values ('Senior Performance Marketer', 'performance_ads', 'Meta, Google, reporting', 'high', 'Two new brands from January', 'vikram', 21), ('Video Editor', 'studio', 'Premiere, After Effects', 'normal', 'Edits wait three days', 'kunal', 12),
             ('Backend Engineer', 'tech', 'Postgres, TypeScript', 'normal', 'Pixel Labs launch', 'harsh', 30), ('Social Media Executive', 'social_media', 'Reels, captions', 'normal', 'Seven brands for two people', 'tara', 6)) v(t, d, s, u, r, w, n);
insert into public.candidates (requisition_id, name, email, source, stage, stage_at, owner_id, consent_on)
select md5('look role ' || v.r)::uuid, v.n, lower(split_part(v.n, ' ', 1)) || '@candidate.test', v.src, v.s::public.candidate_stage, now() - make_interval(days => v.d), pg_temp.who('sana'), pg_temp.look_day(-v.d - 4)
from (values ('Aisha N.', 'Senior Performance Marketer', 'interview', 'LinkedIn', 3), ('Karan D.', 'Senior Performance Marketer', 'shortlisted', 'Referral', 5), ('Ritu S.', 'Senior Performance Marketer', 'shortlisted', 'Naukri', 4), ('Mohit G.', 'Video Editor', 'interview', 'Referral', 2),
             ('Elena P.', 'Video Editor', 'sourced', 'LinkedIn', 1), ('Vivek R.', 'Backend Engineer', 'offer', 'LinkedIn', 2), ('Sneha K.', 'Backend Engineer', 'interview', 'Naukri', 6), ('Nidhi L.', 'Social Media Executive', 'sourced', 'Instagram', 1), ('Jay B.', 'Social Media Executive', 'sourced', 'Referral', 2)) v(n, r, s, src, d);
insert into public.joiner_setups (work_email, full_name, role, department_id, manager_id, joining_on, status, step, draft, created_by)
select v.k || '@kigantoglobal.test', v.n, v.r::public.app_role, pg_temp.dept(v.d), pg_temp.who(v.m), pg_temp.look_day(v.j), 'draft', v.s, '{}', pg_temp.who('pooja')
from (values ('karan', 'Karan Mehta', 'employee', 'performance_ads', 'vikram', 4, 4), ('meher', 'Meher Suri', 'account_manager', 'account_management', 'meera', 9, 2)) v(k, n, r, d, m, j, s);

-- ------------------------------------------------------------------------------------------ brand research, plans, reports
insert into public.competitors (id, brand_id, name, website)
select md5('look rival ' || v.b || v.n)::uuid, pg_temp.brand(v.b), v.n, 'https://' || lower(replace(v.n, ' ', '')) || '.test'
from (values ('bloom-skincare', 'Glowlane'), ('bloom-skincare', 'Dermaroot'), ('bloom-skincare', 'Petalcare'), ('urban-threads', 'Loom and Line'), ('urban-threads', 'Everwear'), ('aurum-jewels', 'Kanak House'), ('aurum-jewels', 'Mohra Fine'),
             ('oakline-furniture', 'Woodcraft Lane'), ('northwind-foods', 'Harvest Table'), ('veda-naturals', 'Rootleaf')) v(b, n);
insert into public.competitor_snapshots (competitor_id, captured_on, active_ads_meta, active_ads_google, main_formats, channels, posts_per_week, differentiators)
select c.id, d.d, 6 + (pg_temp.dice(c.name) * 50)::int, 2 + (pg_temp.dice(c.name || 'g') * 20)::int, array['reel', 'static'], array['instagram', 'youtube'], 3 + (pg_temp.dice(c.name) * 8)::int, 'Posts reels daily and works with creators every week'
from public.competitors c cross join lateral (select private.this_monday() - 7 * g as d from generate_series(0, 1) g) d where c.id = md5('look rival ' || (select slug from public.brands where id = c.brand_id) || c.name)::uuid;
insert into public.recommendations (brand_id, text, source, status)
select pg_temp.brand(v.b), v.t, v.s, 'open' from (values ('bloom-skincare', 'Move two static slots to reels in January', 'competitor'), ('bloom-skincare', 'Shift 20% of the budget to Mumbai', 'performance'), ('urban-threads', 'Shop the look carousel every Friday', 'client')) v(b, t, s);
insert into public.budget_plans (brand_id, month, total, splits, status, approved_by, approved_at)
select b.id, date_trunc('month', pg_temp.look_day(0))::date, a.cap * 3000, '[{"channel": "Meta", "share_pct": 60, "reason": "Reels and catalogue ads bring most purchases"}, {"channel": "Google", "share_pct": 30, "reason": "Search and shopping catch people who are ready to buy"}, {"channel": "Creators", "share_pct": 10, "reason": "Warm audiences for the next month"}]', 'approved', pg_temp.who('meera'), now() - interval '20 days'
from public.brands b join (select brand, sum(cap) as cap from look_ads group by 1) a on a.brand = b.slug;
insert into public.client_issues (brand_id, raised_on, channel, summary, severity, owner_id, department_id)
select pg_temp.brand(v.b), now() - make_interval(hours => v.h), v.c::public.contact_channel, v.t, v.s::public.severity, pg_temp.who(v.o), pg_temp.dept(v.d)
from (values ('aurum-jewels', 30, 'whatsapp', 'Wrong brand tag on the Sunday post', 'high', 'tara', 'social_media'), ('oakline-furniture', 6, 'email', 'Ads show a sofa that is sold out', 'medium', 'vikram', 'performance_ads')) v(b, h, c, t, s, o, d);
insert into public.brand_contacts (brand_id, name, email, is_primary, receives_daily_report)
select id, 'Marketing head', 'marketing@' || replace(slug, '-', '') || '.test', true, true from public.brands where kind = 'client';
insert into public.kpi_targets (kpi_code, scope_type, period_type, target_value, baseline_value, effective_from)
select code, 'company', cadence, case unit when 'pct' then 90 else 10 end, case unit when 'pct' then 75 else 6 end, pg_temp.look_day(-90) from public.kpi_definitions where active and unit in ('pct') and pg_temp.dice(code) < 0.7;

-- First reviews of the finished tasks, updates written on their own day by people who were here for weeks: what the score of a person needs.
insert into public.reviews (record_type, record_id, round, reviewer_id, decision, note, decided_at, submitted_at, created_at)
select 'task', t.id, 1, t.reviewer_id, case when t.first_pass then 'approved' else 'changes_requested' end::public.review_decision,
       case when t.first_pass then null else 'Please correct the numbers on page two' end, t.approved_at, t.submitted_at, t.approved_at
from public.tasks t where t.status = 'closed' and t.reviewer_id is not null and not exists (select 1 from public.reviews r where r.record_id = t.id);
update public.daily_updates set created_at = submitted_at, is_late = false where submitted_at < created_at;
update public.people set created_at = now() - interval '60 days' where created_at > now() - interval '60 days';

-- ------------------------------------------------------------------------------------------ what the jobs make of it
select count(*) from (select deliverables.open_month()) x;
update public.monthly_deliverables m set correction_qty = floor(m.planned_qty * (0.5 + pg_temp.dice(m.id::text) * 0.5)), correction_note = 'Delivered before the panel counted', corrected_by = pg_temp.who('meera'), corrected_at = now() - interval '1 day'
where m.planned_qty > 1 and m.delivered_qty = 0;
update public.brands set next_review_on = pg_temp.look_day(8 + (pg_temp.dice(slug) * 60)::int) where kind = 'client';
insert into public.client_reports (brand_id, kind, service_code, period_start, period_end, due_at, status, sent_at, channel, summary)
select b.id, v.k::public.report_kind, v.s, v.f, v.t, v.due, case when b.slug in ('bloom-skincare', 'veda-naturals', 'pixel-labs') then 'sent' else 'draft' end, case when b.slug in ('bloom-skincare', 'veda-naturals', 'pixel-labs') then v.due - interval '10 minutes' end,
       case when b.slug in ('bloom-skincare', 'veda-naturals', 'pixel-labs') then 'email' end, 'Keep what worked, replace the weakest creatives, review the budget split.'
from public.brands b cross join lateral (select date_trunc('month', pg_temp.look_day(0))::date as m) m
cross join lateral (values ('monthly', 'all', (m.m - interval '1 month')::date, m.m - 1, (m.m + 4 + time '18:00') at time zone 'Asia/Kolkata'), ('daily', 'ads', pg_temp.look_day(-1), pg_temp.look_day(-1), pg_temp.look_at(0, '10:30'))) v(k, s, f, t, due)
where b.kind = 'client' and b.slug in (select brand from look_ads union select 'pixel-labs' union select 'aurum-jewels') and (v.k = 'monthly' or b.slug in (select brand from look_ads)) and b.client_since <= v.f
on conflict do nothing;
do $$ begin perform private.monthly_reports_tick(); exception when others then raise notice 'monthly reports: %', sqlerrm; end $$;
do $$
declare d int; s text;
begin
  foreach d in array array[22, 15, 8, 1] loop perform kpi.compute_all(pg_temp.look_day(-d)); end loop;
  foreach s in array array['daily', 'hourly', '15m'] loop perform alerts.run(s, now()); end loop;
end $$;

-- A share that has nothing to count yet gets a made-up number for the last full period, so the tiles show what a tile looks like.
with made as (
  select m.id, v.d, ceil(v.d * (0.62 + pg_temp.dice(m.id::text || 'n') * 0.36))::int as n
  from public.kpi_measurements m join public.kpi_definitions k on k.code = m.kpi_code cross join lateral (select 8 + (pg_temp.dice(m.id::text) * 34)::int as d) v
  where k.unit = 'pct' and m.actual_value is null and m.period_end between pg_temp.look_day(-40) and pg_temp.look_day(-1))
update public.kpi_measurements m set denominator = made.d, numerator = made.n, actual_value = round(100.0 * made.n / made.d, 2), data_complete = true from made where made.id = m.id;
