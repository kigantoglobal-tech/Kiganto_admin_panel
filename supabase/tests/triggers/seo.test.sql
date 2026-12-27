-- P3-T06: SEO sites, keywords and issues (20261226170000_31_seo; docs/02 F13, docs/04 §3).
--   1  sites: every role, and two people of the SEO department; one spelling; whose property; the sync's columns
--   2  keywords     3  issues     4  limits for every writer     5  public.seo_overview
-- Row reach per role is 16_agency; here every role meets the new rules, with an SEO Team Lead and an Employee added,
-- because the seed has nobody in that department. Names, websites and figures are made up; everything is rolled back.
begin;
select plan(77);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- 71 the SEO Team Lead, 72 an SEO Employee on b1; 73 has left. The seeded Team Lead and Employee are on b1 too.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, exit_on)
select v.id, v.id, v.mail, v.name, v.role::public.app_role, d.unit_id, d.id, v.boss, v.state::public.employment_status, v.exit_on
from (values (pg_temp.p(71), 'seo.lead@kigantoglobal.test', 'Leela Fixture', 'team_lead', pg_temp.p(3), 'active', null::date),
             (pg_temp.p(72), 'seo.emp@kigantoglobal.test', 'Imran Fixture', 'employee', pg_temp.p(71), 'active', null),
             (pg_temp.p(73), 'seo.gone@kigantoglobal.test', 'Gauri Fixture', 'employee', pg_temp.p(71), 'exited', current_date - 9))
     as v(id, mail, name, role, boss, state, exit_on)
join public.departments d on d.code = 'seo';
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.p(72), 'executor', d.id, '2026-01-01' from public.departments d where d.code = 'seo';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users
select x.n, x.who, pg_temp.p(case x.n when 15 then 71 when 16 then 72 else x.n::int end)
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin,itl,iemp}'::text[]) with ordinality x(who, n);

-- One statement as that person. keep: it stays and answers 'done <rows>' or 'SQLSTATE: message'.
-- Without keep it is undone and answers the rows or the SQLSTATE.
create function pg_temp.act(p uuid, q text, keep boolean default true) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'done ' || n;
    if not keep then
      raise exception using errcode = 'XT003', message = n::text;
    end if;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := case when keep then sqlstate || ': ' || sqlerrm else sqlstate end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.act(u.id, q, false), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.id(kind int, n int) returns uuid language sql immutable as $$
  select ('5e' || kind || '00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.fails(q text) returns text language plpgsql as $$
declare
  c text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics c = constraint_name;
  return sqlstate || ' ' || c;
end $$;
create function pg_temp.set1(t text, sets text, id uuid) returns text language sql as $$
  select pg_temp.fails(format('update public.%I set %s where id = %L', t, sets, id));
$$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;

insert into public.seo_sites (id, brand_id, domain, gsc_property) values
  (pg_temp.id(1, 1), 'b0000000-0000-4000-8000-000000000001', 'demo-one.test', null),
  (pg_temp.id(1, 2), 'b0000000-0000-4000-8000-000000000005', 'demo-five.test', 'sc-domain:demo-five.test');
insert into public.seo_keywords (id, site_id, keyword) values
  (pg_temp.id(2, 1), pg_temp.id(1, 1), 'demo snacks'), (pg_temp.id(2, 2), pg_temp.id(1, 2), 'demo five');
insert into public.seo_issues (id, site_id, title, found_on) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Slow pages', '2026-01-10'), (pg_temp.id(3, 2), pg_temp.id(1, 2), 'No sitemap', '2026-01-10');

-- =====================================================================================================
-- 1. Sites
-- =====================================================================================================
create function pg_temp.new_site(domain text, more_cols text default '', more_vals text default '', brand int default 1) returns text language sql as $$
  select format('insert into public.seo_sites (brand_id, domain%s) values (%L, %L%s)', more_cols, 'b0000000-0000-4000-8000-00000000000' || brand, domain, more_vals);
$$;
select is(pg_temp.matrix(pg_temp.new_site('demo-new.test')),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 1 42501'), 'a site: the DMH and Team Leads in scope; not the Employee (spec @tl) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_site('demo-new.test')), '42501: seo_sites: the Team Lead adds and changes a site (spec @tl)', 'the Employee is told why');
select is(pg_temp.matrix(format('update public.seo_sites set ga4_property_id = ''300000009'' where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('1 1 1 0 0 0 0 0 1 42501 0 0 0 0 1 42501'), 'and changing one (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format('update public.seo_sites set ga4_property_id = ''300000009'' where id = %L', pg_temp.id(1, 2))),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0 1 0'), 'on a brand nobody else is on: the DMH and the SEO Team Lead (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(format('update public.seo_sites set gsc_synced_at = now() where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('42501 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0 42501 42501'), 'how it was read is the sync''s (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix(format('update public.seo_sites set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('42501 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0 42501 42501'), 'a site stays on its brand (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.act(pg_temp.p(71), pg_temp.new_site('x.test', ', ga4_error', ', ''http_403''')), '42501: seo_sites: how the sources were read is written by the sync (spec @sys)', 'nor filed with a sync result');

select is(pg_temp.act(pg_temp.p(71), pg_temp.new_site(' HTTPS://www.Demo-Shop.test/en?a=1 ', ', gsc_property, ga4_property_id, owner_id, connection_status',
    format(', '' https://WWW.Demo-Shop.test/En/ '', ''properties/300000001'', %L, ''connected''', pg_temp.p(72)))), 'done 1', 'a site however it was pasted');
select is((select concat_ws(' ', domain, gsc_property, ga4_property_id, connection_status) from public.seo_sites where domain like 'demo-shop%'),
  'demo-shop.test https://www.demo-shop.test/En/ 300000001 request_sent', 'one spelling; the status is not theirs');
select is(left(pg_temp.act(pg_temp.p(71), pg_temp.new_site('demo-shop.test', ', ga4_property_id', ', ''300000005''', 5)), 5), '23505', 'a website has its properties on one site only');
select is(left(pg_temp.act(pg_temp.p(71), pg_temp.new_site('demo-shop.test')), 5), '23505', 'and is on a brand once');
select is(pg_temp.act(pg_temp.p(71), pg_temp.new_site('demo-shop.test', '', '', 5), false), '1', 'without properties it can be filed for another brand: a client who comes back');
select is(left(pg_temp.act(pg_temp.p(71), pg_temp.new_site(v.d)), 5), '23514', 'an ending that many websites share is no website: ' || v.d)
from (values ('co.in'), ('https://www.myshopify.com/')) v(d);
select is(pg_temp.act(pg_temp.p(71), pg_temp.new_site('demo-shop.co.in', ', gsc_property', ', ''sc-domain:demo-shop.co.in'''), false), '1', 'control: a website under it is');
select is(left(pg_temp.act(pg_temp.p(9), format('update public.seo_sites set gsc_property = ''sc-domain:demo-five.test'' where id = %L', pg_temp.id(1, 1))), 5), '23514',
  'another website''s property is refused: nobody reads another client''s numbers on their own brand');
select is(left(pg_temp.act(pg_temp.p(9), pg_temp.new_site('five.test', ', gsc_property', ', ''sc-domain:demo-five.test''')), 5), '23514', 'nor with a website whose name only ends the same');
select is(left(pg_temp.act(pg_temp.p(9), format('update public.seo_sites set ga4_property_id = ''300000001'' where id = %L', pg_temp.id(1, 1))), 5), '23505', 'a GA4 property is on one site only');
select is(pg_temp.act(pg_temp.p(71), format('update public.seo_sites set owner_id = %L where id = %L', pg_temp.p(73), pg_temp.id(1, 1))), '22023: seo_sites.owner_id: the owner is a person who works here', 'the owner works here');

-- The numbers go with their property (M-1): taken off or changed, that source's and no other's.
insert into public.seo_metrics_daily (site_id, date, clicks, impressions, avg_position, organic_sessions, organic_conversions)
select pg_temp.id(1, 1), current_date - n, 10, 100, 5, 7, 1 from unnest(array[3, 600]) n;
-- volatile: it must see what the same statement just did.
create function pg_temp.numbers() returns text language sql volatile as $$
  select concat_ws(' ', count(clicks), count(impressions), count(avg_position), count(organic_sessions), count(organic_conversions))
  from public.seo_metrics_daily where site_id = pg_temp.id(1, 1);
$$;
create function pg_temp.site(sets text) returns text language sql as $$
  select format('update public.seo_sites set %s where id = %L', sets, pg_temp.id(1, 1));
$$;
update public.seo_sites set gsc_property = 'sc-domain:demo-one.test', ga4_property_id = '300000011' where id = pg_temp.id(1, 1);
update public.seo_metrics_daily set clicks = 10, impressions = 100, avg_position = 5, organic_sessions = 7, organic_conversions = 1 where site_id = pg_temp.id(1, 1);
select is(pg_temp.numbers(), '2 2 2 2 2', 'control: both sources have numbers');
select is(pg_temp.act(pg_temp.p(9), pg_temp.site(format('owner_id = %L', pg_temp.p(72)))) || ' ' || pg_temp.numbers(), 'done 1 2 2 2 2 2', 'another change leaves them');
select is(pg_temp.act(pg_temp.p(9), pg_temp.site('ga4_property_id = null')) || ' ' || pg_temp.numbers(), 'done 1 2 2 2 0 0', 'Google Analytics taken off: its numbers go, however old');
update public.seo_sites set ga4_property_id = '300000012' where id = pg_temp.id(1, 1);
update public.seo_metrics_daily set organic_sessions = 7, organic_conversions = 1 where site_id = pg_temp.id(1, 1);
select is(pg_temp.act(pg_temp.p(9), pg_temp.site('ga4_property_id = ''300000013''')) || ' ' || pg_temp.numbers(), 'done 1 2 2 2 0 0', 'another property: the first one''s sessions go');
update public.seo_metrics_daily set organic_sessions = 7, organic_conversions = 1 where site_id = pg_temp.id(1, 1);
update public.seo_sites set ga4_synced_at = now() where id = pg_temp.id(1, 1);
select is(pg_temp.act(pg_temp.p(9), pg_temp.site('domain = ''demo-one.example.test'', gsc_property = null')) || ' ' || pg_temp.numbers(), 'done 1 0 0 0 0 0',
  'another address: Google Analytics was asked for the old one''s visits; and Search Console taken off');
select is((select concat_ws(' ', ga4_property_id, ga4_synced_at is null) from public.seo_sites where id = pg_temp.id(1, 1)), '300000013 t', 'it is read from the start');
update public.seo_sites set domain = 'demo-one.test', ga4_property_id = null where id = pg_temp.id(1, 1);
delete from public.seo_metrics_daily where site_id = pg_temp.id(1, 1);

-- =====================================================================================================
-- 2. Keywords
-- =====================================================================================================
create function pg_temp.new_keyword(kw text, more_cols text default '', more_vals text default '', site int default 1) returns text language sql as $$
  select format('insert into public.seo_keywords (site_id, keyword%s) values (%L, %L%s)', more_cols, pg_temp.id(1, site), kw, more_vals);
$$;
create function pg_temp.keyword(sets text) returns text language sql as $$
  select format('update public.seo_keywords set %s where id = %L', sets, pg_temp.id(2, 1));
$$;
select is(pg_temp.matrix(pg_temp.new_keyword('new word')), pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 1 1'), 'a keyword: every writer in scope, the Employee too (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.new_keyword('new word', '', '', 2)), pg_temp.want('1 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501'), 'on a brand outside their scope: no (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.keyword('target_position = 3')), pg_temp.want('1 1 1 0 0 0 0 0 1 42501 0 0 0 0 1 42501'), 'the target is not the Employee''s (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.keyword('priority = true')), pg_temp.want('1 1 1 0 0 0 0 0 1 42501 0 0 0 0 1 42501'), 'nor the priority (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.keyword('active = false')), pg_temp.want('1 1 1 0 0 0 0 0 1 42501 0 0 0 0 1 42501'), 'nor taking it off the list (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.keyword('url = ''https://demo-one.test/snacks''')), pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0 1 1'), 'control: the page is (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_keyword('new word', ', target_position', ', 3')),
  '42501: seo_keywords: the Team Lead sets the target, the priority and whether it is tracked (spec @tl)', 'nor on a new one');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_keyword('  Best   DEMO  Snacks ')), 'done 1', 'the Employee adds a keyword');
select is((select concat_ws(' ', keyword, target_position, priority, active) from public.seo_keywords where keyword like 'best%'), 'best demo snacks 10 f t', 'in one spelling, with the usual target');
select is(left(pg_temp.act(pg_temp.p(72), pg_temp.new_keyword('best demo SNACKS')), 5), '23505', 'the same words are the same keyword');
select is(pg_temp.act(pg_temp.p(71), pg_temp.keyword(format('site_id = %L', pg_temp.id(1, 2)))), '42501: seo_keywords: a keyword stays on its site', 'a keyword stays on its site');

select is(pg_temp.act(pg_temp.p(72), pg_temp.keyword('current_position = 4.5')), 'done 1', 'no Search Console: a position is typed');
select is((select last_checked_on from public.seo_keywords where id = pg_temp.id(2, 1)), pg_temp.today(), 'and dated by the database');
create function pg_temp.day(n int) returns date language sql volatile as $$
  select last_checked_on from public.seo_keywords where id = pg_temp.id(2, n);
$$;
update public.seo_keywords set last_checked_on = current_date - 30 where id = pg_temp.id(2, 1);
select is(pg_temp.act(pg_temp.p(72), pg_temp.keyword('url = ''https://demo-one.test/a''')) || ' ' || (pg_temp.day(1) = current_date - 30),
  'done 1 true', 'another field does not date it');
select is(pg_temp.act(pg_temp.p(72), pg_temp.keyword('current_position = 4.5')) || ' ' || (pg_temp.day(1) = pg_temp.today()),
  'done 1 true', 'the same number typed again is today''s');
select is(pg_temp.act(pg_temp.p(72), pg_temp.keyword('keyword = ''other snacks''')), 'done 1', 'another keyword');
select is((select concat_ws(' ', coalesce(current_position::text, '-'), coalesce(last_checked_on::text, '-')) from public.seo_keywords where id = pg_temp.id(2, 1)), '- -', 'does not take over the old one''s position');
select is(pg_temp.act(pg_temp.p(71), format('update public.seo_keywords set current_position = 1 where id = %L', pg_temp.id(2, 2))),
  '42501: seo_keywords.current_position: Search Console fills it for this site', 'with Search Console it is not typed');
update public.seo_keywords set last_checked_on = '2026-05-01' where id = pg_temp.id(2, 2);
select is(pg_temp.act(pg_temp.p(71), format('update public.seo_keywords set target_position = 4 where id = %L', pg_temp.id(2, 2))) || ' ' || pg_temp.day(2),
  'done 1 2026-05-01', 'a keyword that is not found any more keeps the day it was');
-- Positions go with Search Console, and typed ones when it is added.
create function pg_temp.position_after(p_site text) returns text language plpgsql as $$
begin
  update public.seo_keywords set current_position = 2, last_checked_on = '2026-05-01' where id = pg_temp.id(2, 1);
  execute pg_temp.site(p_site);
  return (select concat_ws(' ', coalesce(current_position::text, '-'), coalesce(last_checked_on::text, '-')) from public.seo_keywords where id = pg_temp.id(2, 1));
end $$;
select is(pg_temp.position_after('ga4_property_id = ''300000014'''), '2.00 2026-05-01', 'control: Google Analytics has nothing to do with them');
select is(pg_temp.position_after('gsc_property = ''sc-domain:demo-one.test'''), '- -', 'Search Console added: a typed position is not its');
select is(pg_temp.position_after('gsc_property = null'), '- -', 'taken off: its positions go');

-- =====================================================================================================
-- 3. Issues
-- =====================================================================================================
create function pg_temp.issue(sets text) returns text language sql as $$
  select format('update public.seo_issues set %s where id = %L', sets, pg_temp.id(3, 1));
$$;
create function pg_temp.new_issue(cols text default '', vals text default '') returns text language sql as $$
  select format('insert into public.seo_issues (site_id, title%s) values (%L, ''Broken links''%s)', cols, pg_temp.id(1, 1), vals);
$$;
select is(pg_temp.matrix(pg_temp.new_issue()), pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 1 1'), 'an issue: every writer in scope (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.issue('status = ''fixed''')), pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0 1 1'), 'and its status (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix(pg_temp.issue(v.s)), pg_temp.want('1 1 1 0 0 0 0 0 1 42501 0 0 0 0 1 42501'), 'not the Employee''s: ' || v.s)
from (values ('severity = ''high'''), ('priority = true'), ('agreed_for_month = ''2026-02-01'''), (format('owner_id = %L', pg_temp.p(72))), ('due_on = ''2026-02-10''')) v(s);
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_issue(', due_on', ', current_date')),
  '42501: seo_issues: the Team Lead sets the severity, the priority, the month, the owner and the due date (spec @tl)', 'nor on a new one');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_issue(', status', ', null')), 'done 1', 'the Employee files an issue');
select is((select concat_ws(' ', severity, status, found_on = pg_temp.today(), fixed_on is null) from public.seo_issues where title = 'Broken links'), 'medium open t t', 'found today, open, not fixed');
select is(pg_temp.act(pg_temp.p(71), pg_temp.issue('agreed_for_month = ''2026-02-17'', priority = true, status = ''fixed''')), 'done 1', 'agreed for a month, and fixed');
select is((select concat_ws(' ', agreed_for_month, fixed_on = pg_temp.today()) from public.seo_issues where id = pg_temp.id(3, 1)), '2026-02-01 t', 'the month''s first day, fixed today');
select is(pg_temp.act(pg_temp.p(72), pg_temp.issue('status = ''in_progress''')), 'done 1', 'opened again');
select is((select fixed_on from public.seo_issues where id = pg_temp.id(3, 1)), null, 'it is not fixed any more');
select is(pg_temp.act(pg_temp.p(72), pg_temp.issue('status = ''fixed'', fixed_on = current_date + 9')), '22023: seo_issues: found and fixed are today or earlier', 'nothing is fixed in the future');
select is(pg_temp.act(pg_temp.p(71), pg_temp.issue(format('owner_id = %L', pg_temp.p(73)))), '22023: seo_issues.owner_id: the owner is a person who works here', 'the owner works here');
select is(pg_temp.act(pg_temp.p(71), pg_temp.issue(format('site_id = %L', pg_temp.id(1, 2)))), '42501: seo_issues: an issue stays on its site', 'an issue stays on its site');

-- =====================================================================================================
-- 4. Limits, for every writer
-- =====================================================================================================
select is(string_agg(pg_temp.set1(v.t, v.s, pg_temp.id(v.k, 1)), ' | ' order by v.n), string_agg('23514 ' || v.w, ' | ' order by v.n), 'limits: ' || v.t)
from (values (1, 'seo_sites', 1, $$domain = 'not a website'$$, 'seo_sites_domain_plain'),
             (2, 'seo_sites', 1, $$domain = 'www.demo-one.test'$$, 'seo_sites_domain_plain'),
             (3, 'seo_sites', 1, $$gsc_property = 'demo-one.test'$$, 'seo_sites_gsc_property_shape'),
             (4, 'seo_sites', 1, $$gsc_property = 'https://demo-one.test/a?b/'$$, 'seo_sites_gsc_property_shape'),
             (5, 'seo_sites', 1, $$ga4_property_id = 'G-ABC123'$$, 'seo_sites_ga4_property_number'),
             (6, 'seo_keywords', 2, $$keyword = 'Two  Words'$$, 'seo_keywords_keyword_plain'),
             (7, 'seo_keywords', 2, $$keyword = ''$$, 'seo_keywords_keyword_plain'),
             (8, 'seo_keywords', 2, $$target_position = 0$$, 'seo_keywords_target_position_1_to_100'),
             (9, 'seo_keywords', 2, $$current_position = 0$$, 'seo_keywords_current_position_from_1'),
             (10, 'seo_keywords', 2, $$url = 'javascript:alert(1)'$$, 'seo_keywords_url_web'),
             (11, 'seo_issues', 3, $$title = ' '$$, 'seo_issues_titled'),
             (12, 'seo_issues', 3, $$agreed_for_month = '2026-02-02'$$, 'seo_issues_agreed_first_day'),
             (13, 'seo_issues', 3, $$status = 'fixed'$$, 'seo_issues_fixed_when_fixed'),
             (14, 'seo_issues', 3, $$status = 'fixed', fixed_on = '2026-01-09'$$, 'seo_issues_fixed_after_found')) v(n, t, k, s, w)
group by v.t order by v.t;

-- =====================================================================================================
-- 5. The overview
-- =====================================================================================================
-- Site 1: Search Console for 60 days to 22 December without the 1st; Google Analytics for 3 days to the 23rd.
insert into public.seo_metrics_daily (site_id, date, clicks, impressions, avg_position)
select pg_temp.id(1, 1), d::date, case when d > '2026-11-24' then 10 else 5 end, case when d = '2026-12-22' then 900 else 100 end, case when d = '2026-12-22' then 3 else 8 end
from generate_series('2026-10-24'::date, '2026-12-22', '1 day') d where d <> '2026-12-01';
update public.seo_sites set gsc_property = 'sc-domain:demo-one.test' where id = pg_temp.id(1, 1);
update public.seo_metrics_daily set clicks = case when date > '2026-11-24' then 10 else 5 end, impressions = case when date = '2026-12-22' then 900 else 100 end,
  avg_position = case when date = '2026-12-22' then 3 else 8 end where site_id = pg_temp.id(1, 1);
insert into public.seo_keywords (site_id, keyword, current_position, active) values (pg_temp.id(1, 1), 'taken off', 1, false);
insert into public.seo_issues (site_id, title, status, fixed_on, due_on) values (pg_temp.id(1, 1), 'Done', 'fixed', '2026-02-01', '2026-01-01'), (pg_temp.id(1, 1), 'No', 'wont_fix', null, '2026-01-01');
insert into public.seo_metrics_daily as m (site_id, date, organic_sessions, organic_conversions)
values (pg_temp.id(1, 1), '2026-12-21', 20, 1.5), (pg_temp.id(1, 1), '2026-12-22', 30, 0), (pg_temp.id(1, 1), '2026-12-23', 0, 0)
on conflict (site_id, date) do update set organic_sessions = excluded.organic_sessions, organic_conversions = excluded.organic_conversions;
create function pg_temp.overview(n int) returns text language sql stable as $$
  select concat_ws(' | ',
    concat_ws(' ', search_to, search_days, clicks, impressions, avg_position), concat_ws(' ', clicks_before, impressions_before, avg_position_before),
    concat_ws(' ', visits_to, visits_days, sessions, conversions), coalesce(sessions_before::text, 'no earlier'), concat_ws(' ', keywords, keywords_at_target, keywords_unknown, issues_open, issues_overdue))
  from public.seo_overview(null, pg_temp.id(1, n));
$$;
update public.seo_keywords set current_position = case keyword when 'best demo snacks' then 10 end where site_id = pg_temp.id(1, 1);
update public.seo_issues set due_on = pg_temp.today() - 1 where id = pg_temp.id(3, 1);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(1), 'role', 'authenticated')::text, true);
select is(pg_temp.overview(1),
  '2026-12-22 27 270 3500 6.7 | 140 2800 8.0 | 2026-12-23 3 50 1.5 | no earlier | 2 1 1 2 1',
  'Search Console to its last day with 27 of 28 days, the position by impressions (900 x 3 + 2600 x 8 over 3500), and the 28 days before; Google Analytics to its own last day, with no history to compare; 1 of 2 keywords at the target, without the one that was taken off; 2 open issues, not the closed ones');
create function pg_temp.before(p_change text) returns text language plpgsql as $$
declare
  v text;
begin
  execute p_change;
  v := split_part(pg_temp.overview(1), ' | ', 2);
  raise exception using errcode = 'XT004', message = v;
exception when sqlstate 'XT004' then
  return sqlerrm;
end $$;
select is(pg_temp.before('delete from public.seo_metrics_daily where date < ''2026-10-29'''), '', 'the history does not reach back 56 days: nothing to compare with');
select is(pg_temp.before('delete from public.seo_metrics_daily where date between ''2026-11-01'' and ''2026-11-24'''), '', 'most of the earlier days are missing: no comparison');
select is(pg_temp.before('delete from public.seo_metrics_daily where date between ''2026-11-01'' and ''2026-11-04'''), '120 2400 8.0', 'a few are missing: compared');
insert into public.seo_metrics_daily (site_id, date, clicks, organic_sessions) values (pg_temp.id(1, 2), '2026-12-22', 5, 6);
update public.seo_sites set gsc_property = null where id = pg_temp.id(1, 2);
update public.seo_metrics_daily set clicks = 5 where site_id = pg_temp.id(1, 2);
select is((select concat_ws(' ', coalesce(clicks::text, '-'), coalesce(sessions::text, '-')) from public.seo_overview(null, pg_temp.id(1, 2))), '- -', 'a source without a property has no numbers, whatever is stored');
delete from public.seo_metrics_daily where site_id = pg_temp.id(1, 2);
select is(pg_temp.overview(2), '0 |  | 0 | no earlier | 1 0 1 1 0', 'a site never read: 0 days with numbers, and no 0 for clicks or sessions');
select is((select count(*)::int from public.seo_overview('b0000000-0000-4000-8000-000000000005')), 1, 'one brand');
select set_config('request.jwt.claims', '', true);
select is(pg_temp.matrix('select 1 from public.seo_overview()'), pg_temp.want('3 3 3 3 3 0 0 3 2 2 0 0 0 0 3 2'), 'whose sites: the same as the table''s (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.seo_sites'), pg_temp.want('3 3 3 3 3 0 0 3 2 2 0 0 0 0 3 2'), 'control: seo_sites itself (Q-35: the Operations Head too)');
select ok(not has_function_privilege('anon', 'public.seo_overview(uuid, uuid)', 'EXECUTE'), 'never without signing in');

select * from finish();
rollback;
