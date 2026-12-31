-- P4-T02: the registry of the 34 KPIs, who reads them (docs/04 §3 and note 9: HR none made of money), and that the records
-- behind them open for those who may read them. The 14 seeded users; fixtures are rolled back.
begin;
select plan(20);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, id uuid not null) on commit drop;
insert into users select n, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 14) n;
-- As 03_access: signs in, runs, always undoes; the number of rows, or the SQLSTATE.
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
create function pg_temp.matrix(q text) returns text language sql as $$ select string_agg(pg_temp.run_as(u.id, q), ' ' order by u.n) from pg_temp.users u $$;

-- ---- registry --------------------------------------------------------------------------------------------
select is((select string_agg(r.code, ',' order by r.code) from kpi.registry_commercial_people() r),
  (select string_agg(d.code, ',' order by d.code) from public.kpi_definitions d where d.role in ('sales_head', 'sales_exec', 'sales_ops', 'account_manager', 'hr', 'talent') and not d.retired),
  'every KPI of these six roles is registered, and no other');
select is((select count(*)::int from kpi.registry_commercial_people()), 34, 'they are 34');
select is((select count(*)::int from kpi.registry_commercial_people() r where r.snapshot), 0, 'none is a snapshot: each can be worked out again for a past period');

-- ---- a run on the seed -------------------------------------------------------------------------------------
-- The seed is added today and only finished days count, so its deals and people are put 40 days back.
set local session_replication_role = replica;
update public.opportunities set created_at = now() - interval '40 days';
update public.people set created_at = now() - interval '40 days', joined_on = least(joined_on, current_date - 40);
insert into public.contracts (id, brand_id, pricing_model, status, start_on, term_months, monthly_fee, signed_on, created_at)
values ('40200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2025-01-01', 12, 100, work.local_date(now()) - 1, now() - interval '40 days');
set local session_replication_role = origin;
insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values ('SAL-06', 'role', null, 'month', 500, '2025-01-01');
create temp table run on commit drop as select kpi.compute_all() as r;
select is((select r -> 'failures' from run), '[]'::jsonb, 'compute_all: none fails');
create temp table mine on commit drop as
  select m.* from public.kpi_measurements m join kpi.registry_commercial_people() r on r.code = m.kpi_code where work.local_date(now()) - 1 between m.period_start and m.period_end;
select is((select count(distinct kpi_code)::int from mine), 34, 'each has a row for the period that holds yesterday');
select is((select string_agg(distinct subject_type, ',') from mine), 'company,person', 'only rows for the company and for people: no unit, no department');
select is_empty($$ select m.kpi_code from mine m join public.kpi_definitions d on d.code = m.kpi_code join public.people p on p.id = m.subject_id where p.role <> d.role $$,
  'a person has the KPIs of their own role only');

create function pg_temp.readers(p_code text, n int) returns text language sql as $$
  select pg_temp.matrix(format('select id, actual_value, breakdown from public.kpi_measurements where id = %L',
    (select m.id from mine m where m.kpi_code = p_code and m.subject_id is not distinct from (select u.id from users u where u.n = $2)))) $$;
--                                             founder bh dmh oh hos exec ops am tl emp hr talent fin admin
select is(pg_temp.readers('SAL-06', 5),       '1 1 0 0 1 0 0 0 0 0 0 0 0 0', 'SAL-06, the revenue on the Head of Sales'' scorecard: themself and up, and not HR');
select is(pg_temp.readers('SAL-06', null),    '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'SAL-06 of the company: the Founder and the Business Head');
select is(pg_temp.matrix($$select target_value from public.kpi_targets where kpi_code = 'SAL-06'$$), '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'and its target');
select is(pg_temp.readers('SAL-01', 5),       '1 1 0 0 1 0 0 0 0 0 1 0 0 0', 'SAL-01, a count: HR too');
select is(pg_temp.readers('SAL-08', 6),       '1 1 0 0 1 1 0 0 0 0 1 0 0 0', 'SAL-08: the executive and their line');
select is(pg_temp.readers('SOP-02', 7),       '1 1 0 0 1 0 1 0 0 0 1 0 0 0', 'SOP-02: Sales Operations and their line');
select is(pg_temp.readers('AM-05', 8),        '1 1 0 0 1 0 0 1 0 0 1 0 0 0', 'AM-05: the Account Manager and their line');
select is(pg_temp.readers('HR-01', 11),       '1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'HR-01: HR and up');
select is(pg_temp.readers('TAL-01', 12),      '1 1 0 0 0 0 0 0 0 0 1 1 0 0', 'TAL-01: Talent and their line');

-- ---- the records behind a number -------------------------------------------------------------------------------
create function pg_temp.opened(p_code text, n int) returns text language sql as $$
  select pg_temp.matrix(format('select * from public.kpi_measurement_records(%L)', (select m.id from mine m where m.kpi_code = p_code and m.subject_id = (select u.id from users u where u.n = $2)))) $$;
select is(pg_temp.opened('SAL-07', 5), '6 6 0 0 6 0 0 0 0 0 0 0 0 0', 'SAL-07: the 6 open deals open for the Head of Sales and up; HR reads the number and opens none');
select is(pg_temp.opened('SAL-06', 5), '1 1 0 0 1 0 0 0 0 0 0 0 0 0', 'SAL-06: the contract, for those who read the number');
select is(pg_temp.opened('HR-01', 11), '0 0 0 0 0 0 0 0 0 0 14 0 0 0', 'HR-01: a person''s record opens for HR only; the Founder reads the number');
select is((select array[m.target_value, m.actual_value] from mine m where m.kpi_code = 'SAL-06' and m.subject_id is not null), '{500,1200}'::numeric[], 'SAL-06: 1.00 rupee x 12 is 1200 paise, beside the target of the role');

select * from finish();
rollback;
