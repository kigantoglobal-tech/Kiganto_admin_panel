-- P4-T03: who reads the KPIs of Team Leads, employees and departments, on rows the engine wrote itself (docs/04 §3: the
-- scorecard's own people and those above them; HR none made of money). The rule is P4-T01's (03_access); this checks that it
-- holds for these 56, their breakdowns and their records. The 14 seeded users; everything is rolled back.
begin;
select plan(12);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);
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
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(pg_temp.run_as(u.id, q), ' ' order by u.n) from pg_temp.users u $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;

-- A Meta account with leads and one with sales, read last night, so that each money KPI has a number and a breakdown.
insert into public.ad_accounts (id, brand_id, platform, external_id, objective, monthly_budget, connection_status, last_synced_at, created_at)
select md5('p4t03a:' || o)::uuid, (select id from public.brands where status = 'active' and kind = 'client' order by slug limit 1), 'meta', '91000000' || n, o::public.ad_objective, 31000000, 'connected', now(), now() - interval '90 days'
from (values (1, 'leads'), (2, 'sales')) v(n, o);
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ad_accounts' and column_name = 'history_read_at') then
    execute 'update public.ad_accounts set history_read_at = now()';   -- P3-T02
  end if;
end $$;
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, leads, purchases, revenue, results)
select a.id, work.local_date(now()) - 1, 100000, 1000, 2, 2, 400000, 2 from public.ad_accounts a where a.external_id like '91000000%';
do $$ begin perform kpi.compute(r.code) from kpi.registry_delivery() r; end $$;

select is((select count(*)::int from public.kpi_measurements m join kpi.registry_delivery() r on r.code = m.kpi_code
           where m.subject_type not in ('department', 'person')), 0, 'only departments and people have a row: none is of the company or a unit');
select is(array(select m.kpi_code || ' ' || round(m.actual_value, 2) from public.kpi_measurements m
                where m.kpi_code in ('ADS-03', 'ADS-04', 'ADS-05') and m.subject_id = pg_temp.dept('performance_ads') order by 1),
  '{ADS-03 50000.00,ADS-04 50000.00,ADS-05 4.00}'::text[], 'the money KPIs of these rows have numbers (paise; a ROAS of 4)');

select is_empty($$
  select m.kpi_code || ' ' || m.period_end from public.kpi_measurements m join kpi.registry_delivery() r on r.code = m.kpi_code join public.kpi_definitions d on d.code = m.kpi_code
  where num_nonnulls(m.numerator, m.denominator) > 0
    and coalesce(m.breakdown @> '[{"by": "status", "key": "still_open"}]', false)
        is distinct from (work.local_date(now()) <= coalesce(m.period_end + kpi.delivery_open_days(m.kpi_code), (kpi.period_of(d.cadence, m.period_end + 1)).period_end)) $$,
  'L-4: each of the 56 passes through kpi.delivery_open: a row that can still change says so, any other does not');

-- founder bh dmh oh hos exec ops am tl emp hr talent fin admin. The Operations Head has Studio and Tech; the Team Lead Social media.
select is(pg_temp.matrix($$select m.id, m.numerator, m.breakdown from public.kpi_measurements m where m.kpi_code in ('ADS-02', 'ADS-03', 'ADS-04', 'ADS-05') and m.subject_type = 'department'$$),
  '4 4 4 0 0 0 0 0 0 0 0 0 0 0', 'the four made of money: the Founder, the Business Head and the head of the Agency; not HR');
select is(pg_temp.matrix($$select m.id from public.kpi_measurements m where m.kpi_code in ('ADS-01', 'ADS-06', 'ADS-07') and m.subject_type = 'department'$$),
  '3 3 3 0 0 0 0 0 0 0 3 0 0 0', 'rates and counts of the same department: HR too');
select is_empty($$ select r.code from kpi.registry_delivery() r join public.kpi_measurements m on m.kpi_code = r.code
                   where (m.breakdown @> '[{"unit": "inr"}]' or r.measures ~ 'paise') and r.code not in ('ADS-02', 'ADS-03', 'ADS-04', 'ADS-05') $$,
  'no other of the 56 holds money, in its number or its breakdown');
select is(pg_temp.matrix($$select m.id from public.kpi_measurements m where m.kpi_code = 'SOC-01' and m.subject_type = 'department'$$),
  '1 1 1 0 0 0 0 0 1 0 1 0 0 0', 'the Social media scorecard: its Team Lead and those above, and HR');
select is(pg_temp.matrix($$select m.id from public.kpi_measurements m where m.kpi_code = 'STU-01' and m.subject_type = 'department'$$),
  '1 1 0 1 0 0 0 0 0 0 1 0 0 0', 'the Studio scorecard: the Operations Head who has Studio, not the head of the Agency');
select is(pg_temp.matrix($$select m.id from public.kpi_measurements m where m.kpi_code = 'EMP-01' and m.subject_id = 'a0000000-0000-4000-8000-000000000010'$$),
  (select string_agg(case when u.who in ('founder', 'bh', 'hr') or exists (
       with recursive up as (select p.id, p.manager_id, 0 as d from public.people p where p.id = 'a0000000-0000-4000-8000-000000000010'
                             union all select p.id, p.manager_id, up.d + 1 from up join public.people p on p.id = up.manager_id where up.d < 6)
       select 1 from up where up.id = u.id) then '1' else '0' end, ' ' order by u.n) from users u),
  'an employee''s own KPI: that person, their managers up the line, the Founder, the Business Head and HR');
select is(pg_temp.matrix($$select m.source_record_ids from public.kpi_measurements m where m.kpi_code = 'TL-02'$$), btrim(repeat('42501 ', 14)), 'the ids of the records counted: closed to all 14');
select is(pg_temp.run_as((select id from users where who = 'hr'), format($$select * from public.kpi_measurement_records(%L)$$,
           (select m.id from public.kpi_measurements m where m.kpi_code = 'ADS-05' and m.subject_id = pg_temp.dept('performance_ads') and m.actual_value is not null limit 1))), '0', 'HR gets no ad account from a money KPI');
select is(pg_temp.run_as((select id from users where who = 'founder'), format($$select * from public.kpi_measurement_records(%L)$$,
           (select m.id from public.kpi_measurements m where m.kpi_code = 'ADS-05' and m.subject_id = pg_temp.dept('performance_ads') and m.actual_value is not null limit 1))), '1', 'the Founder opens the one account counted');

select * from finish();
rollback;
