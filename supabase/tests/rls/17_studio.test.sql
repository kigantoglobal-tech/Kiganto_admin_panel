-- P1-T04: Studio module RLS (studio_items; docs/04 §3 "Content, ads, SEO, influencer, studio"), for the
-- 14 seeded users. The seed has no studio items: every row is a fictional fixture in a rolled-back
-- transaction, and the expected counts are worked out in the comments.
--
-- can_see_studio_item_row(brand, owner) = can_see_brand_work(brand, 'studio') or (I own it and my role
-- does delivery work: DMH, OH, TL, Employee). can_see_brand_work(brand, 'studio') is true for:
--   * the Founder, the BH and the Head of Sales, on every brand;
--   * the OH, on every brand (the Studio department is one of their work departments, via the unit
--     grant f..01);
--   * brand readers other than Sales Ops and Finance: am b1-b6 (P1-T04b seed); tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6.
-- Writers (can_edit_brand_work): the DMH, Team Leads and Employees in that scope. The OH reads but does not
-- write studio items (docs/04 §3 W column; open question).
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(13);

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
-- ST1 b1, owned by the Employee. ST2 b5, owned by the OH. ST3 b3, owned by the TL. ST4 b6, owned by HR
-- (not a delivery role: R1). SOW1 is a b2 SOW with one line, SOWI1.
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) values
  ('17000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'shoot', 'Menu shoot', 'a0000000-0000-4000-8000-000000000010', '2026-12-29'),
  ('17000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'video', 'Gym reel', 'a0000000-0000-4000-8000-000000000004', '2026-12-30'),
  ('17000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'design', 'Label refresh', 'a0000000-0000-4000-8000-000000000009', '2026-12-31'),
  ('17000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000006', 'ugc', 'Lab UGC', 'a0000000-0000-4000-8000-000000000011', '2027-01-05');
insert into public.sows (id, brand_id, status) values ('17100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'signed');  -- P2-T04: work names lines of a signed SOW
insert into public.sow_items (id, sow_id, service_id, deliverable)
  select '17110000-0000-4000-8000-000000000001', '17100000-0000-4000-8000-000000000001', s.id, '8 photos a month'
  from public.services s where s.code = 'photography';

-- ST1 (b1): founder, bh, hos, oh; am, tl, emp (b1).
-- ST2 (b5): founder, bh, hos, oh (also the owner).
-- ST3 (b3): founder, bh, hos, oh; am (b3); tl (the owner, a delivery role; b3 is not otherwise theirs).
-- ST4 (b6): founder, bh, hos, oh; dmh, tl, emp (b6 members). HR owns it but is not a delivery role.
select is(pg_temp.matrix('select 1 from public.studio_items'),
  pg_temp.want('4 4 1 4 4 0 0 4 3 2 0 0 0 0'), 'studio_items: reads (brand studio readers; the OH everywhere; delivery owners)');
select is(pg_temp.matrix($q$ insert into public.studio_items (brand_id, type, title, owner_id, due_on)
    values ('b0000000-0000-4000-8000-000000000001', 'photo', 'New', public.current_person_id(), '2027-01-10') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'studio_items insert (b1): the TL and the Employee (b1 readers who write delivery work) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.studio_items (brand_id, type, title, owner_id, due_on, sow_item_id)
    values ('b0000000-0000-4000-8000-000000000002', 'photo', 'On SOW', public.current_person_id(), '2027-01-10',
            '17110000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'studio_items insert (b2, on a b2 SOW line): the TL and the Employee (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.studio_items (brand_id, type, title, owner_id, due_on, sow_item_id)
    values ('b0000000-0000-4000-8000-000000000001', 'photo', 'Wrong SOW', public.current_person_id(), '2027-01-10',
            '17110000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.everyone('42501'), 'R2: a b1 studio item on a line of a b2 SOW: refused to all');
select is(pg_temp.matrix($q$ update public.studio_items set stage = 'scheduled' where id = '17000000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'studio_items update (ST4, b6): DMH, TL, Employee (b6 members) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.studio_items set stage = 'scheduled' where id = '17000000-0000-4000-8000-000000000003' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0', 'studio_items update (ST3, b3): nobody; the owner TL reads it but b3 is not in their write scope (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.studio_items set brand_id = 'b0000000-0000-4000-8000-000000000005'
                             where id = '17000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 42501 0 0 0 0'), 'R2: moving ST1 to b5: refused to its writers (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the OH reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000004', array['studio_items'], 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000004', array['studio_items']),
  'exit_on today (IST): the OH keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000004', array['studio_items'], -1),
          pg_temp.each(array['studio_items'], ' 0'),
  'exit_on passed, status unchanged: the OH reads nothing in every studio table');

select is(pg_temp.deletes(array['studio_items']), pg_temp.each(array['studio_items'], ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 (G-02)');
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000004';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000004', array['studio_items']), array['studio_items 0'],
  'exited OH: 0 studio items (they read 4 before)');

select * from finish();
rollback;
