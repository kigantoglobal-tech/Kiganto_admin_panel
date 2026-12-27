-- P1-T04: Insight module RLS (competitors, competitor_snapshots, recommendations, budget_plans,
-- client_reports; spec rls note "brand visibility"), for the 14 seeded users. The seed has no insight
-- rows: every row is a fictional fixture in a rolled-back transaction, and the expected counts are worked
-- out in the comments.
--   Readers, can_see_brand: founder, bh, hos, ops, fin on every brand; am b1-b6 (P1-T04b seed); tl b1 b2 b4 b6;
--     emp b1 b2 b6; dmh b6; oh, exec, hr, talent, admin none.
--   Writers, can_edit_insight: the BH; the brand's AM (am on b1-b4); the DMH or a TL who reads the
--     brand (dmh b6; tl b1 b2 b4 b6). The Founder only reads.
--   Snapshot writers, can_edit_competitor: the insight writers, plus Employees who read the brand.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(22);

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
insert into public.competitors (id, brand_id, name) values
  ('19000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Rival Foods'),
  ('19000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', 'Other Lab');
insert into public.competitor_snapshots (id, competitor_id, captured_on, active_ads_meta) values
  ('19100000-0000-4000-8000-000000000001', '19000000-0000-4000-8000-000000000001', '2026-12-15', 12),
  ('19100000-0000-4000-8000-000000000002', '19000000-0000-4000-8000-000000000002', '2026-12-15', 3);
insert into public.recommendations (id, brand_id, text) values
  ('19200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 'Test a bundle offer');
insert into public.budget_plans (id, brand_id, month, total, splits) values
  ('19300000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '2027-01-01', 20000000, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]');
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at) values
  ('19400000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000006', 'monthly', '2026-11-01', '2026-11-30', '2026-12-05 10:00+05:30');

-- ---- competitors: CP1 b1 (founder bh hos ops fin am tl emp), CP2 b6 (founder bh hos ops fin dmh tl emp)
select is(pg_temp.matrix('select 1 from public.competitors'),
  pg_temp.want('2 2 1 0 2 0 2 2 2 2 0 0 2 0'), 'competitors: as the brand (Sales Ops and Finance read all brands)');
select is(pg_temp.matrix($q$ insert into public.competitors (brand_id, name) values ('b0000000-0000-4000-8000-000000000001', 'New rival') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 42501'), 'competitors insert (b1): BH, AM, TL (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.competitors set notes = 'Price cut' where id = '19000000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 1 1 0 0 0 0 0'), 'competitors update (CP2, b6): BH, DMH, TL, and the AM (b6''s Account Manager since P1-T04b) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.competitors set brand_id = 'b0000000-0000-4000-8000-000000000003'
                             where id = '19000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 42501 0 0 0 0 0'), 'R2: moving CP1 to b3: BH and the AM of b3; not the TL (P2-T11: the Founder too)');

-- ---- competitor_snapshots (as the competitor) --------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.competitor_snapshots'),
  pg_temp.want('2 2 1 0 2 0 2 2 2 2 0 0 2 0'), 'competitor_snapshots: as the competitor');
select is(pg_temp.matrix($q$ insert into public.competitor_snapshots (competitor_id, captured_on)
    values ('19000000-0000-4000-8000-000000000001', '2026-12-22') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 1 42501 42501 42501 42501'), 'competitor_snapshots insert (CP1): BH, AM, TL, Employee (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.competitor_snapshots set posts_per_week = 4 where id = '19100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 1 1 1 0 0 0 0'), 'competitor_snapshots update (CP2, b6): BH, DMH, TL, Employee, and the AM (b6''s Account Manager since P1-T04b) (P2-T11: the Founder too)');

-- ---- recommendations: REC1 b3 (founder bh hos ops fin am) --------------------------------------------
select is(pg_temp.matrix('select 1 from public.recommendations'),
  pg_temp.want('1 1 0 0 1 0 1 1 0 0 0 0 1 0'), 'recommendations: as the brand');
select is(pg_temp.matrix($q$ insert into public.recommendations (brand_id, text) values ('b0000000-0000-4000-8000-000000000003', 'Try UGC') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501'), 'recommendations insert (b3): BH, AM (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.recommendations set status = 'done' where id = '19200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 0 0 0 0 0 0'), 'recommendations update (b3): BH, AM (P2-T11: the Founder too)');

-- ---- budget_plans: BP1 b2 (founder bh hos ops fin am tl emp) -----------------------------------------
select is(pg_temp.matrix('select 1 from public.budget_plans'),
  pg_temp.want('1 1 0 0 1 0 1 1 1 1 0 0 1 0'), 'budget_plans: as the brand');
select is(pg_temp.matrix($q$ insert into public.budget_plans (brand_id, month, total, splits)
    values ('b0000000-0000-4000-8000-000000000002', '2027-02-01', 1, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 42501'), 'budget_plans insert (b2): BH, AM, TL (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.budget_plans set total = total + 1 where id = '19300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 1 0 0 0 0 0'), 'budget_plans update (b2): BH, AM, TL (P2-T11: the Founder too)');

-- ---- client_reports: CRP1 b6 (founder bh hos ops fin dmh tl emp) -------------------------------------
select is(pg_temp.matrix('select 1 from public.client_reports'),
  pg_temp.want('1 1 1 0 1 0 1 1 1 1 0 0 1 0'), 'client_reports: as the brand');
select is(pg_temp.matrix($q$ insert into public.client_reports (brand_id, kind, period_start, period_end, due_at)
    values ('b0000000-0000-4000-8000-000000000006', 'weekly', '2026-12-14', '2026-12-20', now()) returning id $q$),
  pg_temp.everyone('42501'), 'client_reports insert: the report schedule only (service_role)');
select is(pg_temp.matrix($q$ update public.client_reports set summary = 'Reach up 12%' where id = '19400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 1 1 0 0 0 0 0'), 'client_reports update (b6): BH, DMH, TL, and the AM (b6''s Account Manager since P1-T04b) (P2-T11: the Founder too)');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('competitors'), ('competitor_snapshots'), ('recommendations'), ('budget_plans'), ('client_reports');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 5 insight tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Finance reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000013', array(select t from mod), 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000013', array(select t from mod)),
  'exit_on today (IST): the Finance keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000013', array(select t from mod), -1),
          pg_temp.each(array(select t from mod), ' 0'),
  'exit_on passed, status unchanged: the Finance reads nothing in every insight table');

-- Finance reads a row in all five tables; once exited, nothing.
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000013';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000013', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Finance: 0 rows in every insight table');

select * from finish();
rollback;
