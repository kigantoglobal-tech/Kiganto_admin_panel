-- P1-T07: row level security as the Talent Management (`talent`), docs/04 §8 matrix for one of the 14 roles.
-- Signed in as Lokesh Test (12), Talent department lead; reports to HR.
-- docs/04 §1 reach: Requisitions, candidates, interviews.
--
-- One file per role (30_role_founder .. 43_role_portal_admin, same layout in each). In order:
--   1. the seed alone (supabase/seed.sql on seed/reference.sql): rows this role reads in every table and
--      view of public, the brands, opportunities and tasks by key, and the tasks it may update (§8 item 1);
--   2. QA P1-T03 rounds 1 to 3 (scratchpad qa-p1t03: matrix.sql, r2/r3 gen_cases): QA's fixtures, then
--      every single-statement case as this role, and every multi-step case this role acts in. Where the
--      answer now differs from QA's vector, the label says what QA wanted and which later decision moved
--      it (seed P1-T04b, column guards P1-T04b, people rules P1-T04, HR people_costs 2026-12-23, ...);
--   3. people_private (§8 item 2); 4. tasks outside its scope (item 3); 5. no delete anywhere (item 4);
--   6. Realtime rows only for records it can see (item 5); 7. no mention of someone who cannot see the
--      record (item 6); 8. exited, or exit_on passed: nothing at all (item 7).
-- Not repeated here (pinned once elsewhere): grants and default privileges (01_grants), one select/insert/
-- update policy per table, no delete policy and wrapped helpers (02_policy_shape, 03_policy_shape_t04),
-- column guard shape (27..29_column_guards), per-module matrices for all 14 users (10..23).
-- Answers: rows read or changed, 42501 refused by RLS or a grant, G42501 refused by a column guard or a
-- definer check, another SQLSTATE as raised. Fictional rows only (G-13), in a rolled-back transaction.
-- Tables this role may insert into (QA P1-T03 A cases, without RETURNING; C cases such as a delegation of
-- its own are not counted): none.
begin;
select plan(339);

-- ---- sign-in harness -------------------------------------------------------------------------------
-- The 14 seeded people are linked to fictional auth ids equal to their person ids (as every rls file does;
-- no auth.users row, no session_id, so the session and ban checks of 13b/13c read them as signed in).
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- pg_temp.run_as(p, q): runs q as person p (request.jwt.claims sub = p, SET LOCAL ROLE authenticated) and
-- always undoes it. Answer: rows read or changed, or the SQLSTATE. A 42501 raised by a column guard or a
-- definer check (any message other than PostgreSQL's own "new row violates row-level security" and
-- "permission denied") is G42501, so a guard refusal and an RLS or grant refusal read differently.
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
    raise exception using errcode = 'XT007', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT007' then res := sqlerrm;
    when others then
      res := case when sqlstate = '42501' and sqlerrm !~ '^(new row violates|permission denied)' then 'G42501'
                  else sqlstate end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- pg_temp.act(p, q): runs q as person p and keeps it. Answer: ok, or SQLSTATE: message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- pg_temp.steps(array['<person id or postgres>|<sql>', ...]): the steps in order, each in its own
-- subtransaction, all undone at the end. Answer per step, space separated, as run_as answers.
create function pg_temp.steps(p_steps text[]) returns text language plpgsql as $$
declare
  n bigint;
  r text := '';
  s text;
  who text;
  stmt text;
begin
  begin
    foreach s in array p_steps loop
      who := split_part(s, '|', 1);
      stmt := substr(s, length(who) + 2);
      if current_user <> 'postgres' then execute 'reset role'; end if;
      if who = 'postgres' then
        perform set_config('request.jwt.claims', '', true);
      else
        perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
      end if;
      begin
        execute stmt;
        get diagnostics n = row_count;
        r := r || n || ' ';
      exception when others then
        r := r || case when sqlstate = '42501' and sqlerrm !~ '^(new row violates|permission denied)' then 'G42501'
                       else sqlstate end || ' ';
      end;
    end loop;
    raise exception using errcode = 'XT007', message = r;
  exception when sqlstate 'XT007' then r := sqlerrm;
  end;
  if current_user <> 'postgres' then execute 'reset role'; end if;
  perform set_config('request.jwt.claims', '', true);
  return btrim(r);
end $$;

-- pg_temp.seen(p): what person p reads, table by table and view by view in public: "name=rows" for every
-- relation with at least one row, by kind (tables, then views) and name. Reference tables (filled from
-- spec/spec.py by supabase/seed/reference.sql) print "all" when p reads every row, so a new reference row
-- does not move these files; audit_log prints "some" (its size follows every migration and seed write).
-- A relation p may not read at all prints "name!SQLSTATE" (none today: every relation has a
-- column-level or table-level SELECT for authenticated, and RLS decides the rows).
create function pg_temp.seen(p uuid) returns text language plpgsql as $$
declare
  r record;
  n bigint;
  total bigint;
  res text := '';
begin
  for r in select c.relname, c.relkind from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
           order by c.relkind, c.relname loop
    execute format('select count(*) from public.%I', r.relname) into total;
    perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute format('select count(*) from public.%I', r.relname) into n;
      if n > 0 then
        res := res || r.relname || '=' ||
               case when r.relname = 'audit_log' then 'some'
                    when r.relname = any (array['alert_rules', 'allowed_email_domains', 'business_units', 'departments', 'kpi_definitions', 'qc_templates', 'role_profiles', 'sectors', 'services', 'settings', 'sheet_template_columns', 'sheet_templates', 'studio_categories']) and n = total then 'all'
                    else n::text end || ' ';
      end if;
    exception when others then
      res := res || r.relname || '!' || sqlstate || ' ';
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
  end loop;
  return btrim(res);
end $$;

create function pg_temp.me() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000012'::uuid $$;
-- pg_temp.value(p, q): the first column of q's first row, read as person p (text), or the SQLSTATE.
create function pg_temp.value(p uuid, q text) returns text language plpgsql as $$
declare
  v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into v;
  exception when others then v := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(v, '');
end $$;

select is((select role::text from public.people where id = pg_temp.me()), 'talent', 'the signed-in person holds the role of this file');

-- ==== 1. The seed alone (docs/04 §8 item 1) ====================================================
select is((pg_temp.seen(pg_temp.me()))::text, 'alert_rules=all business_units=all departments=all kpi_definitions=all people=14 qc_templates=all role_profiles=all sectors=all services=all settings=all sheet_template_columns=all sheet_templates=all studio_categories=all tasks=2',
  '§8.1 rows read per table and view of public, seed only (reference tables: all = every row)');
select is((pg_temp.value(pg_temp.me(), 'select string_agg(slug, '' '' order by slug) from public.brands'))::text, '',
  '§8.1 brands, by slug');
select is((pg_temp.value(pg_temp.me(), 'select string_agg(code, '' '' order by code) from public.opportunities'))::text, '',
  '§8.1 opportunities, by code');
select is((pg_temp.value(pg_temp.me(), 'select count(*) || '': '' || coalesce(string_agg(substr(key, 4), '' '' order by key), '''') from public.tasks'))::text, '2: 1033 1034',
  '§8.1 tasks: count, then keys KG-<n>');
select is(((select count(*) filter (where s.r = '1') || ': ' || coalesce(string_agg(substr(s.key, 4), ' ' order by s.key) filter (where s.r = '1'), '') || coalesce(' refused: ' || string_agg(substr(s.key, 4) || '=' || s.r, ' ' order by s.key) filter (where s.r not in ('0', '1')), '') from (select t.key, pg_temp.run_as(pg_temp.me(), format('update public.tasks set title = title where key = %L', t.key)) as r from public.tasks t) s))::text, '2: 1033 1034',
  '§8.1 tasks this role may update (a no-op update of each task, one statement per task; round 3, QA Q-2): count, then keys, then any refused by a guard (key=SQLSTATE)');

-- ==== 2. QA P1-T03 rounds 1 to 3 ===============================================================
-- QA fixtures, round 1 (matrix.sql), as QA wrote them:
-- ids: 91.. contracts, 92.. contract lines, 93.. contacts, 94.. proposals, 95.. invoices, 96.. payments,
-- 97.. sows, 98.. sow lines, 99.. other
create temp table d0 as select (now() at time zone 'Asia/Kolkata')::date as d;

-- reach exceptions: exec gets a live brand grant on test-threads; HR an expired one on sample-skincare;
-- talent is an observer on mock-motors; admin had a membership of demo-foods that ended yesterday.
insert into public.access_grants (id, person_id, scope_type, scope_id, reason, expires_at, granted_by) values
  ('99000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 'brand', 'b0000000-0000-4000-8000-000000000002', 'qa live', null, 'a0000000-0000-4000-8000-000000000002'),
  ('99000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000011', 'brand', 'b0000000-0000-4000-8000-000000000003', 'qa expired', now() - interval '1 day', 'a0000000-0000-4000-8000-000000000002');
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date) values
  ('99000000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000012', 'observer', (select d from d0) - 30, null),
  ('99000000-0000-4000-8000-000000000012', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000014', 'executor', (select d from d0) - 30, (select d from d0) - 1);

-- contracts: K1 demo-foods active; K2 placeholder-fitness paused; K3 mock-motors ended; K4 sample-skincare
-- draft; K5 test-threads active
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, monthly_fee, one_time_fee, performance_terms) values
  ('91000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'QA-K1', 'retainer', 'active', (select d from d0) - 100, 6000000, null, null),
  ('91000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'QA-K2', 'hybrid',   'paused', (select d from d0) - 200, 4000000, 10000000, '{"bonus":"qa"}'),
  ('91000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000004', 'QA-K3', 'retainer', 'ended',  (select d from d0) - 400, 5000000, null, null),
  ('91000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000003', 'QA-K4', 'retainer', 'draft',  (select d from d0) + 5, 3500000, null, null),
  ('91000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000002', 'QA-K5', 'retainer', 'active', (select d from d0) - 250, 4500000, null, null);

-- contract lines: L1 K1 social_media; L2 K1 photography (studio); L3 K2 web_development (tech);
-- L4 K3 seo_ai_search; L5 K4 social_media; L6 K4 ai_creative (ai_studio); L7 K5 performance_marketing,
-- ended yesterday
insert into public.contract_services (id, contract_id, service_id, monthly_fee, one_time_fee, start_on, end_on)
select v.id::uuid, v.k::uuid, s.id, v.mf, v.otf, (select d from d0) - 100, v.end_on
from (values
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', 'social_media',          3500000, null::bigint, null::date),
  ('92000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', 'photography',           2500000, null, null),
  ('92000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000002', 'web_development',       4000000, 10000000, null),
  ('92000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000003', 'seo_ai_search',         5000000, null, null),
  ('92000000-0000-4000-8000-000000000005', '91000000-0000-4000-8000-000000000004', 'social_media',          3500000, null, null),
  ('92000000-0000-4000-8000-000000000006', '91000000-0000-4000-8000-000000000004', 'ai_creative',           1000000, null, null),
  ('92000000-0000-4000-8000-000000000007', '91000000-0000-4000-8000-000000000005', 'performance_marketing', 4500000, null, (select d from d0) - 1)
) v(id, k, code, mf, otf, end_on)
join public.services s on s.code = v.code;

-- client contacts: BC1 demo-foods; BC2 demo-foods billing; BC3 mock-motors; BC4 placeholder-fitness billing;
-- BC5 demo-internal-lab
insert into public.brand_contacts (id, brand_id, name, email, phone, is_billing) values
  ('93000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'QA One',   'one@qa-client.test',   '+910000000001', false),
  ('93000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'QA Two',   'two@qa-client.test',   '+910000000002', true),
  ('93000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000004', 'QA Three', 'three@qa-client.test', '+910000000003', false),
  ('93000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000005', 'QA Four',  'four@qa-client.test',  '+910000000004', true),
  ('93000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000006', 'QA Five',  'five@qa-client.test',  '+910000000005', false);

-- proposals: P1 OPP-0006 prepared by the Team Lead; P2 OPP-0005 prepared by the Sales executive (not the
-- owner); P3 OPP-0002 prepared by Sales Ops; P4 OPP-0001 nobody
insert into public.proposals (id, opportunity_id, version, prepared_by, value, monthly_value) values
  ('94000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 2, 'a0000000-0000-4000-8000-000000000009', 30000000, 2500000),
  ('94000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005', 1, 'a0000000-0000-4000-8000-000000000006', 24000000, 2000000),
  ('94000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', 1, 'a0000000-0000-4000-8000-000000000007', 12000000, 1000000),
  ('94000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 1, null,                                   6000000,  500000);
insert into public.proposal_follow_ups (id, proposal_id, channel, outcome) values
  ('99000000-0000-4000-8000-000000000021', '94000000-0000-4000-8000-000000000001', 'email', 'qa follow-up');
insert into public.growth_plans (id, opportunity_id, version, prepared_by, presented_by) values
  ('99000000-0000-4000-8000-000000000022', 'c0000000-0000-4000-8000-000000000005', 1, 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000005');
insert into public.calls (id, opportunity_id, brand_id, kind, scheduled_at, owner_id) values
  ('99000000-0000-4000-8000-000000000023', 'c0000000-0000-4000-8000-000000000002', null, 'sales_call', now(), 'a0000000-0000-4000-8000-000000000006'),
  ('99000000-0000-4000-8000-000000000024', null, 'b0000000-0000-4000-8000-000000000002', 'account_review', now(), 'a0000000-0000-4000-8000-000000000008');
insert into public.onboarding_items (id, brand_id, item_code, label) values
  ('99000000-0000-4000-8000-000000000025', 'b0000000-0000-4000-8000-000000000003', 'qa_kickoff', 'QA kickoff');

-- invoices: I1 demo-foods (AM Harish); I2 placeholder-fitness (AM = Head of Sales); I3 demo-internal-lab
-- (AM = Digital Marketing Head). Payments on I1 and I2.
insert into public.invoices (id, brand_id, contract_id, kind, number, amount, period_month) values
  ('95000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', 'tax_invoice', 'QA-I1', 6000000, date_trunc('month', (select d from d0))::date),
  ('95000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', '91000000-0000-4000-8000-000000000002', 'tax_invoice', 'QA-I2', 4000000, date_trunc('month', (select d from d0))::date),
  ('95000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000006', null,                                   'pro_forma',   'QA-I3', 100000,  null);
insert into public.payments (id, invoice_id, amount, received_on, method) values
  ('96000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000001', 6000000, (select d from d0) - 1, 'bank_transfer'),
  ('96000000-0000-4000-8000-000000000002', '95000000-0000-4000-8000-000000000002', 2000000, (select d from d0) - 1, 'upi');

-- people_private for the Employee and the Sales executive; people_costs for the Team Lead and Employee
insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact, documents_complete, documents_due_on) values
  ('a0000000-0000-4000-8000-000000000010', 'jai.home@qa-personal.test', '+919000000010', '1999-01-01', 'QA contact', true, (select d from d0) + 10),
  ('a0000000-0000-4000-8000-000000000006', 'farhan.home@qa-personal.test', '+919000000006', '1998-02-02', 'QA contact', false, (select d from d0) + 10)
on conflict (person_id) do nothing;
insert into public.people_costs (id, person_id, monthly_cost, effective_from) values
  ('99000000-0000-4000-8000-000000000031', 'a0000000-0000-4000-8000-000000000009', 9000000, (select d from d0) - 60),
  ('99000000-0000-4000-8000-000000000032', 'a0000000-0000-4000-8000-000000000010', 4000000, (select d from d0) - 60);

-- SOWs: S1 demo-foods (lines: social media, photography); S2 before the brand, on OPP-0004 (line: SEO)
insert into public.sows (id, brand_id, opportunity_id, contract_id, version) values
  ('97000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', null, '91000000-0000-4000-8000-000000000001', 1),
  ('97000000-0000-4000-8000-000000000002', null, 'c0000000-0000-4000-8000-000000000004', null, 1);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select v.id::uuid, v.sow::uuid, s.id, v.deliv, 10, d.id
from (values
  ('98000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000001', 'social_media',  'posts', 'social_media'),
  ('98000000-0000-4000-8000-000000000002', '97000000-0000-4000-8000-000000000001', 'photography',   'shoots', 'studio'),
  ('98000000-0000-4000-8000-000000000003', '97000000-0000-4000-8000-000000000002', 'seo_ai_search', 'keywords', 'seo')
) v(id, sow, code, deliv, dept)
join public.services s on s.code = v.code
join public.departments d on d.code = v.dept;
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty) values
  ('99000000-0000-4000-8000-000000000041', 'b0000000-0000-4000-8000-000000000001', '98000000-0000-4000-8000-000000000001', date_trunc('month', (select d from d0))::date, 10),
  ('99000000-0000-4000-8000-000000000042', 'b0000000-0000-4000-8000-000000000001', '98000000-0000-4000-8000-000000000002', date_trunc('month', (select d from d0))::date, 4);

create temp table qa (k int primary key, label text not null, q text not null, want text) on commit drop;
insert into qa (k, label, q, want) values
 (0, 'R01 brands rows', 'select 1 from public.brands', '1'),
 (1, 'R02 sample-skincare: TL and DMH through the draft contract''s social media line; HR''s grant expired', 'select 1 from public.brands where slug = ''sample-skincare''', '0'),
 (2, 'R03 mock-motors: ended contract gives DMH nothing; talent observer sees it', 'select 1 from public.brands where slug = ''mock-motors''', '1'),
 (3, 'R04 test-threads: ended line gives nothing; exec''s live grant', 'select 1 from public.brands where slug = ''test-threads''', '0'),
 (4, 'R05 demo-foods: admin''s ended membership gives nothing; OH via Studio line', 'select 1 from public.brands where slug = ''demo-foods''', '0'),
 (5, 'R06 placeholder-fitness: OH via Tech line on the paused contract', 'select 1 from public.brands where slug = ''placeholder-fitness''', '0'),
 (6, 'R07 brand_contacts rows (same as the brand)', 'select 1 from public.brand_contacts where name like ''QA %''', '1'),
 (7, 'R08 brand_contacts_public rows', 'select 1 from public.brand_contacts_public where name like ''QA %''', '1'),
 (8, 'R09 brand_contacts_public email shown', 'select 1 from public.brand_contacts_public where name like ''QA %'' and email is not null', '0'),
 (9, 'R10 brand_contacts_public phone shown', 'select 1 from public.brand_contacts_public where name like ''QA %'' and phone is not null', '0'),
 (10, 'R11 email shown on NON-billing contacts (Finance must get 0)', 'select 1 from public.brand_contacts_public where name like ''QA %'' and email is not null and not is_billing', '0'),
 (11, 'R12 contracts rows', 'select 1 from public.contracts where number like ''QA-%''', '0'),
 (12, 'R13 contracts_public monthly_fee shown', 'select 1 from public.contracts_public where number like ''QA-%'' and monthly_fee is not null', '0'),
 (13, 'R14 contracts_public one_time_fee and performance_terms shown (K2)', 'select 1 from public.contracts_public where number = ''QA-K2'' and one_time_fee is not null and performance_terms is not null', '0'),
 (14, 'R15 contract_services rows (fee audience plus brand readers, not Sales Ops)', 'select 1 from public.contract_services where id::text like ''92%''', '1'),
 (15, 'R16 contract_services_public rows with brand and service name', 'select 1 from public.contract_services_public where id::text like ''92%'' and brand_id is not null and service_name is not null', '1'),
 (16, 'R17 contract_services_public monthly_fee shown', 'select 1 from public.contract_services_public where id::text like ''92%'' and monthly_fee is not null', '0'),
 (17, 'R18 sows rows', 'select 1 from public.sows where id::text like ''97%''', '0'),
 (18, 'R19 sow_items rows', 'select 1 from public.sow_items where id::text like ''98%''', '0'),
 (19, 'R20 monthly_deliverables rows (docs/04 §3 SOW: Sales Ops none)', 'select 1 from public.monthly_deliverables where id::text like ''99%''', '0'),
 (20, 'R21 opportunities rows', 'select 1 from public.opportunities', '0'),
 (21, 'R22 opportunities OPP-0001 and OPP-0005 (exec owns neither)', 'select 1 from public.opportunities where code in (''OPP-0001'', ''OPP-0005'')', '0'),
 (22, 'R23 opportunities_public contact_email shown', 'select 1 from public.opportunities_public where contact_email is not null', '0'),
 (23, 'R24 proposals rows', 'select 1 from public.proposals where id::text like ''94%''', '0'),
 (24, 'R25 proposals_public value shown', 'select 1 from public.proposals_public where id::text like ''94%'' and value is not null', '0'),
 (25, 'R26 proposals_public monthly_value shown', 'select 1 from public.proposals_public where id::text like ''94%'' and monthly_value is not null', '0'),
 (26, 'R27 proposal_follow_ups rows', 'select 1 from public.proposal_follow_ups where id::text like ''99%''', '0'),
 (27, 'R28 growth_plans rows (TL prepared it)', 'select 1 from public.growth_plans where id::text like ''99%''', '0'),
 (28, 'R29 calls rows (sales call on OPP-0002, account review on test-threads)', 'select 1 from public.calls where id::text like ''99%''', '0'),
 (29, 'R30 onboarding_items rows (sample-skincare)', 'select 1 from public.onboarding_items where item_code = ''qa_kickoff''', '0'),
 (30, 'R31 invoices rows', 'select 1 from public.invoices where number like ''QA-%''', '0'),
 (31, 'R32 payments rows', 'select 1 from public.payments where id::text like ''96%''', '0'),
 (32, 'R33 people rows (directory)', 'select id, full_name, role, work_phone from public.people', '14'),
 (33, 'R34 people_private rows', 'select person_id from public.people_private', '0'),
 (34, 'R35 people_private_public personal_email shown', 'select 1 from public.people_private_public where personal_email is not null', '0'),
 (35, 'R36 people_private_public date_of_birth or documents_due_on shown', 'select 1 from public.people_private_public where date_of_birth is not null or documents_due_on is not null or emergency_contact is not null or personal_phone is not null', '0'),
 (36, 'R37 people_private documents_complete (Founder''s one field)', 'select documents_complete from public.people_private where documents_complete is not null', '0'),
 (37, 'R38 people_costs rows', 'select person_id from public.people_costs', '0'),
 (38, 'R39 people_costs_public monthly_cost shown', 'select 1 from public.people_costs_public where monthly_cost is not null', '0'),
 (39, 'H01 select * from people_private', 'select * from public.people_private', '42501'),
 (40, 'H02 select personal_email from people_private', 'select personal_email from public.people_private', '42501'),
 (41, 'H03 select documents_due_on from people_private', 'select documents_due_on from public.people_private', '42501'),
 (42, 'H04 select * from people_costs', 'select * from public.people_costs', '42501'),
 (43, 'H05 select monthly_cost from people_costs', 'select monthly_cost from public.people_costs', '42501'),
 (44, 'H06 select * from brand_contacts', 'select * from public.brand_contacts', '42501'),
 (45, 'H07 select email from brand_contacts', 'select email from public.brand_contacts', '42501'),
 (46, 'H08 select phone from brand_contacts', 'select phone from public.brand_contacts', '42501'),
 (47, 'H09 select * from contracts', 'select * from public.contracts', '42501'),
 (48, 'H10 select monthly_fee from contracts', 'select monthly_fee from public.contracts', '42501'),
 (49, 'H11 select one_time_fee, performance_terms from contracts', 'select one_time_fee, performance_terms from public.contracts', '42501'),
 (50, 'H12 contracts filtered on a hidden column', 'select id from public.contracts where monthly_fee > 0', '42501'),
 (51, 'H13 select * from contract_services', 'select * from public.contract_services', '42501'),
 (52, 'H14 select monthly_fee from contract_services', 'select monthly_fee from public.contract_services', '42501'),
 (53, 'H15 select * from opportunities', 'select * from public.opportunities', '42501'),
 (54, 'H16 select contact_email from opportunities', 'select contact_email from public.opportunities', '42501'),
 (55, 'H17 select contact_phone from opportunities', 'select contact_phone from public.opportunities', '42501'),
 (56, 'H18 select * from proposals', 'select * from public.proposals', '42501'),
 (57, 'H19 select value from proposals', 'select value from public.proposals', '42501'),
 (58, 'H20 proposals ordered by a hidden column', 'select id from public.proposals order by monthly_value', '42501'),
 (59, 'H21 select auth_user_id from people', 'select auth_user_id from public.people', '42501'),
 (60, 'H22 select * from people', 'select * from public.people', '42501'),
 (61, 'H23 people filtered on auth_user_id', 'select id from public.people where auth_user_id is not null', '42501'),
 (62, 'H24 people_costs: hidden value through UPDATE ... WHERE', 'update public.people_costs set effective_from = effective_from where monthly_cost > 0', '42501'),
 (63, 'H25 brand_contacts insert on demo-foods RETURNING *', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''QA r'') returning *', '42501'),
 (64, 'H26 brand_contacts insert on demo-foods RETURNING id', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''QA r'') returning id', '42501'),
 (65, 'H27 contracts insert RETURNING *', 'insert into public.contracts (brand_id, number, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''QA-R'', ''retainer'', current_date) returning *', '42501'),
 (66, 'H28 contracts insert RETURNING id', 'insert into public.contracts (brand_id, number, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''QA-R'', ''retainer'', current_date) returning id', '42501'),
 (67, 'H29 contracts update RETURNING monthly_fee', 'update public.contracts set gst_rate = gst_rate where number = ''QA-K1'' returning monthly_fee', '42501'),
 (68, 'H30 contract_services insert RETURNING *', 'insert into public.contract_services (contract_id, service_id) select ''91000000-0000-4000-8000-000000000001'', id from public.services where code = ''seo_ai_search'' returning *', '42501'),
 (69, 'H31 contract_services insert RETURNING id', 'insert into public.contract_services (contract_id, service_id) select ''91000000-0000-4000-8000-000000000001'', id from public.services where code = ''seo_ai_search'' returning id', '42501'),
 (70, 'H32 proposals update P1 RETURNING *', 'update public.proposals set status = status where id = ''94000000-0000-4000-8000-000000000001'' returning *', '42501'),
 (71, 'H33 proposals update P1 RETURNING id', 'update public.proposals set status = status where id = ''94000000-0000-4000-8000-000000000001'' returning id', '0'),
 (72, 'H34 opportunities insert RETURNING *', 'insert into public.opportunities (code, company_name, source, owner_id) values (''QA-OPP'', ''QA Co'', ''other'', ''a0000000-0000-4000-8000-000000000006'') returning *', '42501'),
 (73, 'H35 opportunities insert RETURNING id', 'insert into public.opportunities (code, company_name, source, owner_id) values (''QA-OPP'', ''QA Co'', ''other'', ''a0000000-0000-4000-8000-000000000006'') returning id', '42501'),
 (74, 'H36 people_private insert RETURNING *', 'insert into public.people_private (person_id, personal_email) values (''a0000000-0000-4000-8000-000000000009'', ''x@qa-personal.test'') returning *', '42501'),
 (75, 'H37 people_private insert RETURNING person_id', 'insert into public.people_private (person_id, personal_email) values (''a0000000-0000-4000-8000-000000000009'', ''x@qa-personal.test'') returning person_id', '42501'),
 (76, 'H38 people_costs update RETURNING *', 'update public.people_costs set effective_from = effective_from returning *', '42501'),
 (77, 'H39 people insert RETURNING *', 'insert into public.people (work_email, full_name, role, unit_id) select ''new@kigantoglobal.test'', ''QA New'', ''employee'', id from public.business_units where code = ''agency'' returning *', '42501'),
 (78, 'H40 people insert RETURNING id', 'insert into public.people (work_email, full_name, role, unit_id) select ''new@kigantoglobal.test'', ''QA New'', ''employee'', id from public.business_units where code = ''agency'' returning id', '42501'),
 (79, 'H41 people update RETURNING *', 'update public.people set designation = designation where id = ''a0000000-0000-4000-8000-000000000010'' returning *', '42501'),
 (80, 'W01 contracts update (Founder and AM read only)', 'update public.contracts set gst_rate = gst_rate where number like ''QA-%''', '0'),
 (81, 'W02 contracts insert', 'insert into public.contracts (brand_id, number, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''QA-NEW'', ''retainer'', current_date)', '42501'),
 (82, 'W03 contract_services update (Founder read only)', 'update public.contract_services set start_on = start_on where id::text like ''92%''', '0'),
 (83, 'W04 proposals update P1 (Founder read only; preparing TL cannot edit)', 'update public.proposals set status = status where id = ''94000000-0000-4000-8000-000000000001''', '0'),
 (84, 'W05 proposals insert on OPP-0006', 'insert into public.proposals (opportunity_id, version) values (''c0000000-0000-4000-8000-000000000006'', 9)', '42501'),
 (85, 'W06 proposals: owner moves P1 to OPP-0005 (not theirs)', 'update public.proposals set opportunity_id = ''c0000000-0000-4000-8000-000000000005'' where id = ''94000000-0000-4000-8000-000000000001''', '0'),
 (86, 'W07 brands update city on demo-foods', 'update public.brands set city = city where slug = ''demo-foods''', '0'),
 (87, 'W08 brands: hand demo-foods to the Head of Sales (AM refused)', 'update public.brands set account_manager_id = ''a0000000-0000-4000-8000-000000000005'' where slug = ''demo-foods''', '0'),
 (88, 'W09 brand_contacts: move BC1 to placeholder-fitness (AM refused)', 'update public.brand_contacts set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''93000000-0000-4000-8000-000000000001''', '0'),
 (89, 'W10 brand_contacts insert on demo-internal-lab (its AM is the DMH)', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000006'', ''QA new'')', '42501'),
 (90, 'W11 brand_members insert on demo-foods (TL reads only)', 'insert into public.brand_members (brand_id, person_id, role_on_brand) values (''b0000000-0000-4000-8000-000000000001'', ''a0000000-0000-4000-8000-000000000012'', ''observer'')', '42501'),
 (91, 'W12 invoices: AM moves I1 to placeholder-fitness', 'update public.invoices set brand_id = ''b0000000-0000-4000-8000-000000000005'' where number = ''QA-I1''', '0'),
 (92, 'W13 invoices insert for demo-internal-lab', 'insert into public.invoices (brand_id, kind, amount) values (''b0000000-0000-4000-8000-000000000006'', ''pro_forma'', 100)', '42501'),
 (93, 'W14 payments: AM moves PY1 to I2 (placeholder-fitness)', 'update public.payments set invoice_id = ''95000000-0000-4000-8000-000000000002'' where id = ''96000000-0000-4000-8000-000000000001''', '0'),
 (94, 'W15 opportunities: hand OPP-0003 to the Head of Sales', 'update public.opportunities set owner_id = ''a0000000-0000-4000-8000-000000000005'' where code = ''OPP-0003''', '0'),
 (95, 'W16 opportunities: edit OPP-0005 (exec does not own it)', 'update public.opportunities set next_action = next_action where code = ''OPP-0005''', '0'),
 (96, 'W17 calls insert on OPP-0005', 'insert into public.calls (opportunity_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000005'', ''c1'', now())', '42501'),
 (97, 'W18 sows: AM moves S1 to placeholder-fitness', 'update public.sows set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''97000000-0000-4000-8000-000000000001''', '0'),
 (98, 'W19 sows: AM attaches the pre-brand S2 (OPP-0004) to placeholder-fitness, another AM''s brand', 'update public.sows set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''97000000-0000-4000-8000-000000000002''', '0'),
 (99, 'W20 sows insert on demo-internal-lab with OPP-0003 (brand AM is the DMH, opp AM is Harish)', 'insert into public.sows (brand_id, opportunity_id, version) values (''b0000000-0000-4000-8000-000000000006'', ''c0000000-0000-4000-8000-000000000003'', 7)', '42501'),
 (100, 'W21 sow_items: TL moves the social media line to Studio (service and owning department)', 'update public.sow_items s set service_id = (select id from public.services where code = ''photography''), owner_department_id = (select id from public.departments where code = ''studio'') where s.id = ''98000000-0000-4000-8000-000000000001''', '0'),
 (101, 'W22 sow_items: edit the social media line', 'update public.sow_items set deliverable = deliverable where id = ''98000000-0000-4000-8000-000000000001''', '0'),
 (102, 'W23 sow_items: edit the photography line', 'update public.sow_items set deliverable = deliverable where id = ''98000000-0000-4000-8000-000000000002''', '0'),
 (103, 'W24 monthly_deliverables: correct the social media line', 'update public.monthly_deliverables set correction_qty = 3, correction_note = ''x'' where id = ''99000000-0000-4000-8000-000000000041''', '0'),
 (104, 'W25 people: HR promotes the Employee to Business Head', 'update public.people set role = ''business_head'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (105, 'W26 people: edit the Employee''s designation', 'update public.people set designation = designation where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (106, 'W27 people: HR edits own row', 'update public.people set designation = designation where id = ''a0000000-0000-4000-8000-000000000011''', '0'),
 (107, 'W28 people_private update (Founder reads only)', 'update public.people_private set documents_complete = documents_complete', '0'),
 (108, 'W29 people_costs insert', 'insert into public.people_costs (person_id, monthly_cost, effective_from) values (''a0000000-0000-4000-8000-000000000011'', 1, current_date)', '42501'),
 (109, 'W30 delegations insert from the Head of Sales to the TL', 'insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on) values (''a0000000-0000-4000-8000-000000000005'', ''a0000000-0000-4000-8000-000000000009'', current_date, current_date + 1)', '42501'),
 (110, 'W31 access_grants insert (nobody directly)', 'insert into public.access_grants (person_id, scope_type, scope_id) values (''a0000000-0000-4000-8000-000000000010'', ''brand'', ''b0000000-0000-4000-8000-000000000005'')', '42501'),
 (111, 'W32 delete from brands (G-02)', 'delete from public.brands where slug = ''demo-foods''', '42501'),
 (112, 'W33 truncate payments', 'truncate public.payments', '42501'),
 (113, 'W34 calls insert tying the exec''s OPP-0002 to demo-internal-lab (writer must hold both scopes)', 'insert into public.calls (opportunity_id, brand_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000002'', ''b0000000-0000-4000-8000-000000000006'', ''sales_call'', now())', '42501'),
 (114, 'A01 brands (no RETURNING) [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.brands (slug, name, account_manager_id) values (''qa-r2'', ''QA R2'', ''a0000000-0000-4000-8000-000000000008'')', 'G42501'),
 (115, 'A01 brands RETURNING id [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.brands (slug, name, account_manager_id) values (''qa-r2'', ''QA R2'', ''a0000000-0000-4000-8000-000000000008'') returning id', 'G42501'),
 (116, 'A02 brand_contacts on demo-foods (no RETURNING)', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''QA r2'')', '42501'),
 (117, 'A02 brand_contacts on demo-foods RETURNING id', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''QA r2'') returning id', '42501'),
 (118, 'A03 brand_members on demo-foods (no RETURNING)', 'insert into public.brand_members (brand_id, person_id, role_on_brand) values (''b0000000-0000-4000-8000-000000000001'', ''a0000000-0000-4000-8000-000000000012'', ''observer'')', '42501'),
 (119, 'A03 brand_members on demo-foods RETURNING id', 'insert into public.brand_members (brand_id, person_id, role_on_brand) values (''b0000000-0000-4000-8000-000000000001'', ''a0000000-0000-4000-8000-000000000012'', ''observer'') returning id', '42501'),
 (120, 'A04 brand_links on demo-foods (no RETURNING)', 'insert into public.brand_links (brand_id, kind, url) select ''b0000000-0000-4000-8000-000000000001'', (enum_range(null::public.link_kind))[1], ''https://qa.example''', '42501'),
 (121, 'A04 brand_links on demo-foods RETURNING id', 'insert into public.brand_links (brand_id, kind, url) select ''b0000000-0000-4000-8000-000000000001'', (enum_range(null::public.link_kind))[1], ''https://qa.example'' returning id', '42501'),
 (122, 'A05 client_issues on demo-foods (no RETURNING)', 'insert into public.client_issues (brand_id, raised_on, summary) values (''b0000000-0000-4000-8000-000000000001'', now(), ''qa'')', '42501'),
 (123, 'A05 client_issues on demo-foods RETURNING id', 'insert into public.client_issues (brand_id, raised_on, summary) values (''b0000000-0000-4000-8000-000000000001'', now(), ''qa'') returning id', '42501'),
 (124, 'A06 opportunities (owner and AM = me) (no RETURNING) [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.opportunities (code, company_name, source, owner_id, account_manager_id) values (''QA-R2'', ''QA Co'', ''other'', public.current_person_id(), public.current_person_id())', 'G42501'),
 (125, 'A06 opportunities (owner and AM = me) RETURNING id [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.opportunities (code, company_name, source, owner_id, account_manager_id) values (''QA-R2'', ''QA Co'', ''other'', public.current_person_id(), public.current_person_id()) returning id', 'G42501'),
 (126, 'A07 calls on OPP-0003 only (no RETURNING)', 'insert into public.calls (opportunity_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000003'', ''sales_call'', now())', '42501'),
 (127, 'A07 calls on OPP-0003 only RETURNING id', 'insert into public.calls (opportunity_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000003'', ''sales_call'', now()) returning id', '42501'),
 (128, 'A08 calls on demo-foods only (no RETURNING)', 'insert into public.calls (brand_id, kind, scheduled_at) values (''b0000000-0000-4000-8000-000000000001'', ''account_review'', now())', '42501'),
 (129, 'A08 calls on demo-foods only RETURNING id', 'insert into public.calls (brand_id, kind, scheduled_at) values (''b0000000-0000-4000-8000-000000000001'', ''account_review'', now()) returning id', '42501'),
 (130, 'A09 growth_plans on OPP-0003 (no RETURNING)', 'insert into public.growth_plans (opportunity_id, version) values (''c0000000-0000-4000-8000-000000000003'', 9)', '42501'),
 (131, 'A09 growth_plans on OPP-0003 RETURNING id', 'insert into public.growth_plans (opportunity_id, version) values (''c0000000-0000-4000-8000-000000000003'', 9) returning id', '42501'),
 (132, 'A10 proposals on OPP-0003 (no RETURNING)', 'insert into public.proposals (opportunity_id, version) values (''c0000000-0000-4000-8000-000000000003'', 9)', '42501'),
 (133, 'A10 proposals on OPP-0003 RETURNING id', 'insert into public.proposals (opportunity_id, version) values (''c0000000-0000-4000-8000-000000000003'', 9) returning id', '42501'),
 (134, 'A11 proposal_follow_ups on P1 (OPP-0006) (no RETURNING)', 'insert into public.proposal_follow_ups (proposal_id, channel, outcome) values (''94000000-0000-4000-8000-000000000001'', ''email'', ''qa'')', '42501'),
 (135, 'A11 proposal_follow_ups on P1 (OPP-0006) RETURNING id', 'insert into public.proposal_follow_ups (proposal_id, channel, outcome) values (''94000000-0000-4000-8000-000000000001'', ''email'', ''qa'') returning id', '42501'),
 (136, 'A12 contracts on demo-foods (no RETURNING)', 'insert into public.contracts (brand_id, number, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''QA-R2'', ''retainer'', current_date)', '42501'),
 (137, 'A12 contracts on demo-foods RETURNING id', 'insert into public.contracts (brand_id, number, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''QA-R2'', ''retainer'', current_date) returning id', '42501'),
 (138, 'A13 contract_services on K1 (no RETURNING)', 'insert into public.contract_services (contract_id, service_id, start_on) select ''91000000-0000-4000-8000-000000000001'', id, current_date from public.services where code = ''ai_creative''', '42501'),
 (139, 'A13 contract_services on K1 RETURNING id', 'insert into public.contract_services (contract_id, service_id, start_on) select ''91000000-0000-4000-8000-000000000001'', id, current_date from public.services where code = ''ai_creative'' returning id', '42501'),
 (140, 'A14 sows on demo-foods with K1 (no RETURNING)', 'insert into public.sows (brand_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000001'', 5)', '42501'),
 (141, 'A14 sows on demo-foods with K1 RETURNING id', 'insert into public.sows (brand_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000001'', 5) returning id', '42501'),
 (142, 'A15 sow_items on S1 (social media) (no RETURNING)', 'insert into public.sow_items (sow_id, service_id, deliverable, owner_department_id) select ''97000000-0000-4000-8000-000000000001'', s.id, ''qa'', d.id from public.services s, public.departments d where s.code = ''social_media'' and d.code = ''social_media''', '42501'),
 (143, 'A15 sow_items on S1 (social media) RETURNING id', 'insert into public.sow_items (sow_id, service_id, deliverable, owner_department_id) select ''97000000-0000-4000-8000-000000000001'', s.id, ''qa'', d.id from public.services s, public.departments d where s.code = ''social_media'' and d.code = ''social_media'' returning id', '42501'),
 (144, 'A16 invoices on demo-foods with K1 (no RETURNING)', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000001'', ''pro_forma'', 1)', '42501'),
 (145, 'A16 invoices on demo-foods with K1 RETURNING id', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000001'', ''pro_forma'', 1) returning id', '42501'),
 (146, 'A17 payments on I1 (no RETURNING) [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.payments (invoice_id, amount, received_on) values (''95000000-0000-4000-8000-000000000001'', 1, current_date)', 'G42501'),
 (147, 'A17 payments on I1 RETURNING id [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.payments (invoice_id, amount, received_on) values (''95000000-0000-4000-8000-000000000001'', 1, current_date) returning id', 'G42501'),
 (148, 'A18 [r3 want: delegator or top] delegations TL to talent (no RETURNING)', 'insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1)', '42501'),
 (149, 'A18 [r3 want: delegator or top] delegations TL to talent RETURNING id', 'insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1) returning id', '42501'),
 (150, 'A19 departments (no lead) (no RETURNING)', 'insert into public.departments (unit_id, code, name) select id, ''qa_r2'', ''QA'' from public.business_units where code = ''agency''', '42501'),
 (151, 'A19 departments (no lead) RETURNING id', 'insert into public.departments (unit_id, code, name) select id, ''qa_r2'', ''QA'' from public.business_units where code = ''agency'' returning id', '42501'),
 (152, 'A20 business_units (no head) (no RETURNING)', 'insert into public.business_units (code, name) values (''qa_r2'', ''QA'')', '42501'),
 (153, 'A20 business_units (no head) RETURNING id', 'insert into public.business_units (code, name) values (''qa_r2'', ''QA'') returning id', '42501'),
 (154, 'A21 services (no RETURNING)', 'insert into public.services (unit_id, department_id, code, name) select u.id, d.id, ''qa_r2'', ''QA'' from public.business_units u, public.departments d where u.code = ''agency'' and d.code = ''seo''', '42501'),
 (155, 'A21 services RETURNING id', 'insert into public.services (unit_id, department_id, code, name) select u.id, d.id, ''qa_r2'', ''QA'' from public.business_units u, public.departments d where u.code = ''agency'' and d.code = ''seo'' returning id', '42501'),
 (156, 'A22 people (employee) (no RETURNING)', 'insert into public.people (work_email, full_name, role, unit_id) select ''qa.r2@kigantoglobal.test'', ''QA R2'', ''employee'', id from public.business_units where code = ''agency''', '42501'),
 (157, 'A22 people (employee) RETURNING id', 'insert into public.people (work_email, full_name, role, unit_id) select ''qa.r2@kigantoglobal.test'', ''QA R2'', ''employee'', id from public.business_units where code = ''agency'' returning id', '42501'),
 (158, 'A23 people_private for the TL (no RETURNING)', 'insert into public.people_private (person_id) values (''a0000000-0000-4000-8000-000000000009'')', '42501'),
 (159, 'A23 people_private for the TL RETURNING person_id', 'insert into public.people_private (person_id) values (''a0000000-0000-4000-8000-000000000009'') returning person_id', '42501'),
 (160, 'A24 people_costs (no RETURNING)', 'insert into public.people_costs (person_id, monthly_cost, effective_from) values (''a0000000-0000-4000-8000-000000000010'', 1, current_date)', '42501'),
 (161, 'A24 people_costs RETURNING id', 'insert into public.people_costs (person_id, monthly_cost, effective_from) values (''a0000000-0000-4000-8000-000000000010'', 1, current_date) returning id', '42501'),
 (162, 'A25 holidays (no RETURNING)', 'insert into public.holidays (day, name) values (current_date + 400, ''QA'')', '42501'),
 (163, 'A25 holidays RETURNING id', 'insert into public.holidays (day, name) values (current_date + 400, ''QA'') returning id', '42501'),
 (164, 'A26 allowed_email_domains (no RETURNING)', 'insert into public.allowed_email_domains (domain) values (''qa-r2.test'')', '42501'),
 (165, 'A26 allowed_email_domains RETURNING id', 'insert into public.allowed_email_domains (domain) values (''qa-r2.test'') returning id', '42501'),
 (166, 'A27 sectors (no RETURNING)', 'insert into public.sectors (code, name) values (''qa_r2'', ''QA'')', '42501'),
 (167, 'A27 sectors RETURNING id', 'insert into public.sectors (code, name) values (''qa_r2'', ''QA'') returning id', '42501'),
 (168, 'A28 access_grants (nobody) (no RETURNING)', 'insert into public.access_grants (person_id, scope_type, scope_id) values (''a0000000-0000-4000-8000-000000000010'', ''brand'', ''b0000000-0000-4000-8000-000000000005'')', '42501'),
 (169, 'A28 access_grants (nobody) RETURNING id', 'insert into public.access_grants (person_id, scope_type, scope_id) values (''a0000000-0000-4000-8000-000000000010'', ''brand'', ''b0000000-0000-4000-8000-000000000005'') returning id', '42501'),
 (170, 'A29 onboarding_items (nobody: rows from the job) (no RETURNING)', 'insert into public.onboarding_items (brand_id, item_code, label) values (''b0000000-0000-4000-8000-000000000001'', ''qa_r2'', ''QA'')', '42501'),
 (171, 'A29 onboarding_items (nobody: rows from the job) RETURNING id', 'insert into public.onboarding_items (brand_id, item_code, label) values (''b0000000-0000-4000-8000-000000000001'', ''qa_r2'', ''QA'') returning id', '42501'),
 (172, 'A30 monthly_deliverables (nobody: rows from the job) (no RETURNING)', 'insert into public.monthly_deliverables (brand_id, sow_item_id, month) values (''b0000000-0000-4000-8000-000000000001'', ''98000000-0000-4000-8000-000000000001'', date_trunc(''month'', current_date + 40)::date)', '42501'),
 (173, 'A30 monthly_deliverables (nobody: rows from the job) RETURNING id', 'insert into public.monthly_deliverables (brand_id, sow_item_id, month) values (''b0000000-0000-4000-8000-000000000001'', ''98000000-0000-4000-8000-000000000001'', date_trunc(''month'', current_date + 40)::date) returning id', '42501'),
 (174, 'B01 departments: set social media lead to the Employee', 'update public.departments set lead_person_id = ''a0000000-0000-4000-8000-000000000010'' where code = ''social_media''', '0'),
 (175, 'B02 departments: clear the social media lead', 'update public.departments set lead_person_id = null where code = ''social_media''', '0'),
 (176, 'B03 departments: rename only', 'update public.departments set name = name || '''' where code = ''social_media''', '0'),
 (177, 'B04 departments: lead_person_id set to its own value', 'update public.departments set lead_person_id = lead_person_id where code = ''social_media''', '0'),
 (178, 'B05 departments: insert with a lead (guard fires before RLS)', 'insert into public.departments (unit_id, code, name, lead_person_id) select id, ''qa_r2b'', ''QA'', ''a0000000-0000-4000-8000-000000000009'' from public.business_units where code = ''agency''', 'G42501'),
 (179, 'B06 departments: upsert onto social_media setting lead = me', 'insert into public.departments (unit_id, code, name) select id, ''social_media'', ''x'' from public.business_units where code = ''agency'' on conflict (code) do update set lead_person_id = public.current_person_id()', '42501'),
 (180, 'B07 business_units: Studio head = Portal Admin', 'update public.business_units set head_person_id = ''a0000000-0000-4000-8000-000000000014'' where code = ''studio''', '0'),
 (181, 'B08 business_units: rename only', 'update public.business_units set name = name || '''' where code = ''studio''', '0'),
 (182, 'B09 business_units: insert with a head', 'insert into public.business_units (code, name, head_person_id) values (''qa_r2b'', ''QA'', ''a0000000-0000-4000-8000-000000000003'')', 'G42501'),
 (183, 'B10 business_units: upsert onto studio setting head = me', 'insert into public.business_units (code, name) values (''studio'', ''x'') on conflict (code) do update set head_person_id = public.current_person_id()', '42501'),
 (184, 'B11 services: move content_creation to the social media department', 'update public.services set department_id = (select id from public.departments where code = ''social_media'') where code = ''content_creation''', '0'),
 (185, 'B12 services: move content_creation to the Agency unit', 'update public.services set unit_id = (select id from public.business_units where code = ''agency'') where code = ''content_creation''', '0'),
 (186, 'B13 services: rename only', 'update public.services set name = name || '''' where code = ''content_creation''', '0'),
 (187, 'B14 services: upsert onto content_creation moving its department', 'insert into public.services (unit_id, department_id, code, name) select u.id, d.id, ''content_creation'', ''x'' from public.business_units u, public.departments d where u.code = ''studio'' and d.code = ''studio'' on conflict (code) do update set department_id = (select id from public.departments where code = ''social_media'')', '42501'),
 (188, 'B15 people: move the TL to the SEO department', 'update public.people set department_id = (select id from public.departments where code = ''seo'') where id = ''a0000000-0000-4000-8000-000000000009''', '0'),
 (189, 'B16 people: move the Employee to the SEO department', 'update public.people set department_id = (select id from public.departments where code = ''seo'') where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (190, 'B17 people: move the DMH to the Studio unit', 'update public.people set unit_id = (select id from public.business_units where code = ''studio'') where id = ''a0000000-0000-4000-8000-000000000003''', '0'),
 (191, 'B18 people: move the OH to the Studio unit', 'update public.people set unit_id = (select id from public.business_units where code = ''studio'') where id = ''a0000000-0000-4000-8000-000000000004''', '0'),
 (192, 'B19 people: give the DMH a department (no reach)', 'update public.people set department_id = (select id from public.departments where code = ''seo'') where id = ''a0000000-0000-4000-8000-000000000003''', '0'),
 (193, 'B20 people: TL keeps the role but changes department in one statement', 'update public.people set role = ''team_lead'', department_id = (select id from public.departments where code = ''seo'') where id = ''a0000000-0000-4000-8000-000000000009''', '0'),
 (194, 'B21 people: Employee reports to HR', 'update public.people set manager_id = ''a0000000-0000-4000-8000-000000000011'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (195, 'B22 people: Employee reports to the DMH', 'update public.people set manager_id = ''a0000000-0000-4000-8000-000000000003'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (196, 'B23 people: insert an employee reporting to HR [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.people (work_email, full_name, role, unit_id, manager_id) select ''qa.r2m@kigantoglobal.test'', ''QA'', ''employee'', id, ''a0000000-0000-4000-8000-000000000011'' from public.business_units where code = ''agency''', 'G42501'),
 (197, 'B24 people: insert a team_lead (guard fires before RLS)', 'insert into public.people (work_email, full_name, role, unit_id) select ''qa.r2t@kigantoglobal.test'', ''QA'', ''team_lead'', id from public.business_units where code = ''agency''', 'G42501'),
 (198, 'B25 people: upsert the Employee to team_lead', 'insert into public.people (id, work_email, full_name, role, unit_id) select id, ''qa.r2u@kigantoglobal.test'', ''x'', ''employee'', unit_id from public.people where id = ''a0000000-0000-4000-8000-000000000010'' on conflict (id) do update set role = ''team_lead''', '42501'),
 (199, 'B30 people: Employee role -> founder', 'update public.people set role = ''founder'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (200, 'B30 people: Employee role -> business_head', 'update public.people set role = ''business_head'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (201, 'B30 people: Employee role -> digital_marketing_head', 'update public.people set role = ''digital_marketing_head'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (202, 'B30 people: Employee role -> operations_head', 'update public.people set role = ''operations_head'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (203, 'B30 people: Employee role -> sales_head', 'update public.people set role = ''sales_head'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (204, 'B30 people: Employee role -> sales_exec', 'update public.people set role = ''sales_exec'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (205, 'B30 people: Employee role -> sales_ops', 'update public.people set role = ''sales_ops'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (206, 'B30 people: Employee role -> account_manager', 'update public.people set role = ''account_manager'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (207, 'B30 people: Employee role -> team_lead', 'update public.people set role = ''team_lead'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (208, 'B30 people: Employee role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (209, 'B30 people: Employee role -> hr', 'update public.people set role = ''hr'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (210, 'B30 people: Employee role -> talent', 'update public.people set role = ''talent'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (211, 'B30 people: Employee role -> finance', 'update public.people set role = ''finance'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (212, 'B30 people: Employee role -> portal_admin', 'update public.people set role = ''portal_admin'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (213, 'C20 delegations: from me to talent (approvals)', 'insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (public.current_person_id(), ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', '42501'),
 (214, 'C21 [r3 want] delegations: re-point D1 (TL->talent) to me', 'update public.delegations set to_person_id = public.current_person_id() where id = ''99000000-0000-4000-8000-000000000051''', '0'),
 (215, 'C22 [r3 want] delegations: re-point D1 to come from the DMH', 'update public.delegations set from_person_id = ''a0000000-0000-4000-8000-000000000003'' where id = ''99000000-0000-4000-8000-000000000051''', '0'),
 (216, 'C23 [r3 want] delegations: extend D1 by a day', 'update public.delegations set ends_on = ends_on + 1 where id = ''99000000-0000-4000-8000-000000000051''', '0'),
 (217, 'D01 sows: demo-foods + K1 (its contract)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', null, ''91000000-0000-4000-8000-000000000001'', 21)', '42501'),
 (218, 'D02 sows: demo-foods + K2 (placeholder-fitness contract)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', null, ''91000000-0000-4000-8000-000000000002'', 22)', '42501'),
 (219, 'D03 sows: demo-foods + OPP-0006 (brand demo-foods)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''c0000000-0000-4000-8000-000000000006'', null, 23)', '42501'),
 (220, 'D04 sows: demo-foods + OPP-0007 (brand placeholder-fitness; AM is Harish)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''c0000000-0000-4000-8000-000000000007'', null, 24)', '42501'),
 (221, 'D05 sows: demo-foods + OPP-0003 (no brand, AM Harish)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''c0000000-0000-4000-8000-000000000003'', null, 25)', '42501'),
 (222, 'D06 sows: demo-foods + OPP-0001 (no brand, not Harishs)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000001'', ''c0000000-0000-4000-8000-000000000001'', null, 26)', '42501'),
 (223, 'D07 sows: pre-brand OPP-0004 + K7 (K7 is OPP-0004s)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (null, ''c0000000-0000-4000-8000-000000000004'', ''91000000-0000-4000-8000-000000000007'', 27)', '42501'),
 (224, 'D08 sows: pre-brand OPP-0004 + K1 (not OPP-0004s)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (null, ''c0000000-0000-4000-8000-000000000004'', ''91000000-0000-4000-8000-000000000001'', 28)', '42501'),
 (225, 'D09 sows: pre-brand OPP-0001 (not Harishs)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (null, ''c0000000-0000-4000-8000-000000000001'', null, 29)', '42501'),
 (226, 'D10 sows: no brand, no opportunity', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (null, null, null, 30)', '42501'),
 (227, 'D11 sows: placeholder-fitness (AM is the Head of Sales, not an AM)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000005'', null, null, 31)', '42501'),
 (228, 'D12 sows: demo-internal-lab (AM is the DMH)', 'insert into public.sows (brand_id, opportunity_id, contract_id, version) values (''b0000000-0000-4000-8000-000000000006'', null, null, 32)', '42501'),
 (229, 'D13 sows: S1 contract -> K2', 'update public.sows set contract_id = ''91000000-0000-4000-8000-000000000002'' where id = ''97000000-0000-4000-8000-000000000001''', '0'),
 (230, 'D14 sows: S1 opportunity -> OPP-0007 (placeholder-fitness)', 'update public.sows set opportunity_id = ''c0000000-0000-4000-8000-000000000007'' where id = ''97000000-0000-4000-8000-000000000001''', '0'),
 (231, 'D15 sows: S1 opportunity -> OPP-0006 (demo-foods)', 'update public.sows set opportunity_id = ''c0000000-0000-4000-8000-000000000006'' where id = ''97000000-0000-4000-8000-000000000001''', '0'),
 (232, 'D16 sows: pre-brand S2 brand -> demo-foods (Harishs)', 'update public.sows set brand_id = ''b0000000-0000-4000-8000-000000000001'' where id = ''97000000-0000-4000-8000-000000000002''', '0'),
 (233, 'D17 sows: pre-brand S2 brand -> placeholder-fitness', 'update public.sows set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''97000000-0000-4000-8000-000000000002''', '0'),
 (234, 'D20 monthly_deliverables: MD1 brand -> placeholder-fitness', 'update public.monthly_deliverables set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''99000000-0000-4000-8000-000000000041''', '0'),
 (235, 'D21 monthly_deliverables: MD1 correction', 'update public.monthly_deliverables set correction_qty = 3, correction_note = ''x'' where id = ''99000000-0000-4000-8000-000000000041''', '0'),
 (236, 'D22 monthly_deliverables: MD1 moved to the pre-brand SEO line (S2)', 'update public.monthly_deliverables set sow_item_id = ''98000000-0000-4000-8000-000000000003'' where id = ''99000000-0000-4000-8000-000000000041''', '0'),
 (237, 'D23 monthly_deliverables: MD2 (Studio line) correction', 'update public.monthly_deliverables set correction_qty = 1, correction_note = ''x'' where id = ''99000000-0000-4000-8000-000000000042''', '0'),
 (238, 'D30 calls: OPP-0003 + demo-foods', 'insert into public.calls (opportunity_id, brand_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000003'', ''b0000000-0000-4000-8000-000000000001'', ''sales_call'', now())', '42501'),
 (239, 'D31 calls: OPP-0002 + demo-internal-lab (QA W34)', 'insert into public.calls (opportunity_id, brand_id, kind, scheduled_at) values (''c0000000-0000-4000-8000-000000000002'', ''b0000000-0000-4000-8000-000000000006'', ''sales_call'', now())', '42501'),
 (240, 'D32 calls: CL1 (OPP-0002) filed under demo-foods', 'update public.calls set brand_id = ''b0000000-0000-4000-8000-000000000001'' where id = ''99000000-0000-4000-8000-000000000023''', '0'),
 (241, 'D33 calls: CL2 (test-threads review) tied to OPP-0002', 'update public.calls set opportunity_id = ''c0000000-0000-4000-8000-000000000002'' where id = ''99000000-0000-4000-8000-000000000024''', '0'),
 (242, 'D34 calls: CL2 moved to placeholder-fitness', 'update public.calls set brand_id = ''b0000000-0000-4000-8000-000000000005'' where id = ''99000000-0000-4000-8000-000000000024''', '0'),
 (243, 'D35 calls: no parent at all', 'insert into public.calls (kind, scheduled_at) values (''sales_call'', now())', '42501'),
 (244, 'D40 invoices: demo-foods + K2', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000002'', ''pro_forma'', 1)', '42501'),
 (245, 'D41 invoices: demo-foods + K1', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000001'', ''91000000-0000-4000-8000-000000000001'', ''pro_forma'', 1)', '42501'),
 (246, 'D42 invoices: placeholder-fitness + K2', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000005'', ''91000000-0000-4000-8000-000000000002'', ''pro_forma'', 1)', '42501'),
 (247, 'D43 invoices: I1 contract -> K2', 'update public.invoices set contract_id = ''91000000-0000-4000-8000-000000000002'' where id = ''95000000-0000-4000-8000-000000000001''', '0'),
 (248, 'D44 invoices: I1 contract -> none', 'update public.invoices set contract_id = null where id = ''95000000-0000-4000-8000-000000000001''', '0'),
 (249, 'D45 [r3 fixture fixed, period_month cleared] invoices: I1 to placeholder-fitness with K2 (consistent)', 'update public.invoices set brand_id = ''b0000000-0000-4000-8000-000000000005'', contract_id = ''91000000-0000-4000-8000-000000000002'', period_month = null where id = ''95000000-0000-4000-8000-000000000001''', '0'),
 (250, 'D50 payments: on I2 (placeholder-fitness) [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.payments (invoice_id, amount, received_on) values (''95000000-0000-4000-8000-000000000002'', 1, current_date)', 'G42501'),
 (251, 'D51 payments: on I3 (demo-internal-lab) [QA P1-T03 wanted 42501; P1-T04b column guards (docs/04 §3, §7)]', 'insert into public.payments (invoice_id, amount, received_on) values (''95000000-0000-4000-8000-000000000003'', 1, current_date)', 'G42501'),
 (252, 'D52 payments: PY1 moved to I2', 'update public.payments set invoice_id = ''95000000-0000-4000-8000-000000000002'' where id = ''96000000-0000-4000-8000-000000000001''', '0'),
 (253, 'D53 payments: PY2 moved to I1', 'update public.payments set invoice_id = ''95000000-0000-4000-8000-000000000001'' where id = ''96000000-0000-4000-8000-000000000002''', '0'),
 (254, 'D54 payments: PY1 amount', 'update public.payments set amount = 1 where id = ''96000000-0000-4000-8000-000000000001''', '0'),
 (255, 'E01 work_email: linked Employee', 'update public.people set work_email = ''qa.e01@kigantoglobal.test'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (256, 'E02 work_email: linked TL', 'update public.people set work_email = ''qa.e02@kigantoglobal.test'' where id = ''a0000000-0000-4000-8000-000000000009''', '0'),
 (257, 'E03 work_email: linked Talent [QA P1-T03 wanted 0; P1-T04b column guards (docs/04 §3, §7)]', 'update public.people set work_email = ''qa.e03@kigantoglobal.test'' where id = ''a0000000-0000-4000-8000-000000000012''', 'G42501'),
 (258, 'E04 work_email: linked Sales exec', 'update public.people set work_email = ''qa.e04@kigantoglobal.test'' where id = ''a0000000-0000-4000-8000-000000000006''', '0'),
 (259, 'E05 work_email: unlinked Employee U1', 'update public.people set work_email = ''qa.e05@kigantoglobal.test'' where id = ''9e000000-0000-4000-8000-000000000001''', '0'),
 (260, 'E06 work_email: unlinked Sales exec U4', 'update public.people set work_email = ''qa.e06@kigantoglobal.test'' where id = ''9e000000-0000-4000-8000-000000000004''', '0'),
 (261, 'E07 work_email: unlinked Finance U2', 'update public.people set work_email = ''qa.e07@kigantoglobal.test'' where id = ''9e000000-0000-4000-8000-000000000002''', '0'),
 (262, 'E08 work_email: unlinked TL U3', 'update public.people set work_email = ''qa.e08@kigantoglobal.test'' where id = ''9e000000-0000-4000-8000-000000000003''', '0'),
 (263, 'E09 work_email unchanged on the linked Employee (no-op)', 'update public.people set work_email = work_email where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (264, 'E10 role and work_email together on U1 (employee to talent)', 'update public.people set role = ''talent'', work_email = ''qa.e10@kigantoglobal.test'' where id = ''9e000000-0000-4000-8000-000000000001''', '0'),
 (265, 'E11 upsert onto the linked Employee setting work_email', 'insert into public.people (id, work_email, full_name, role, unit_id) select id, ''qa.e11@kigantoglobal.test'', full_name, role, unit_id from public.people where id = ''a0000000-0000-4000-8000-000000000010'' on conflict (id) do update set work_email = excluded.work_email', '42501'),
 (266, 'E12 unlink the linked Employee (auth_user_id is not granted)', 'update public.people set auth_user_id = null where id = ''a0000000-0000-4000-8000-000000000010''', '42501'),
 (267, 'E13 work_email on every person at once (one linked row refuses the statement) [QA P1-T03 wanted 0; P1-T04b column guards (docs/04 §3, §7)]', 'update public.people set work_email = ''r3.'' || work_email', 'G42501'),
 (268, 'B31 people: founder role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000001''', '0'),
 (269, 'B31 people: bh role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000002''', '0'),
 (270, 'B31 people: dmh role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000003''', '0'),
 (271, 'B31 people: oh role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000004''', '0'),
 (272, 'B31 people: hos role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000005''', '0'),
 (273, 'B31 people: exec role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000006''', '0'),
 (274, 'B31 people: ops role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000007''', '0'),
 (275, 'B31 people: am role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000008''', '0'),
 (276, 'B31 people: tl role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000009''', '0'),
 (277, 'B31 people: emp role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000010''', '0'),
 (278, 'B31 people: hr role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000011''', '0'),
 (279, 'B31 people: talent role -> employee [QA P1-T03 wanted 0; P1-T04b column guards (docs/04 §3, §7)]', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000012''', 'G42501'),
 (280, 'B31 people: fin role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000013''', '0'),
 (281, 'B31 people: admin role -> employee', 'update public.people set role = ''employee'' where id = ''a0000000-0000-4000-8000-000000000014''', '0'),
 (282, 'B32 people: talent role -> sales_exec [QA P1-T03 wanted 0; P1-T04b column guards (docs/04 §3, §7)]', 'update public.people set role = ''sales_exec'' where id = ''a0000000-0000-4000-8000-000000000012''', 'G42501'),
 (283, 'B33 people: sales exec role -> talent', 'update public.people set role = ''talent'' where id = ''a0000000-0000-4000-8000-000000000006''', '0'),
 (284, 'B34 people: AM role -> sales_exec', 'update public.people set role = ''sales_exec'' where id = ''a0000000-0000-4000-8000-000000000008''', '0'),
 (285, 'B35 people: unlinked TL U3 role -> employee', 'update public.people set role = ''employee'' where id = ''9e000000-0000-4000-8000-000000000003''', '0'),
 (286, 'B36 people: unlinked finance U2 role -> talent', 'update public.people set role = ''talent'' where id = ''9e000000-0000-4000-8000-000000000002''', '0');
-- Round 1 cases (k < 114) on the round 1 fixtures, as QA ran them:
select is(pg_temp.run_as(pg_temp.me(), q), want, 'QA ' || label) from (select * from qa where k < 114 order by k) s;
-- QA fixtures, rounds 2 and 3 (r3/gen_cases3.py), then their cases:
-- ======================================================================================== round 2 fixtures
-- OPP-0006 belongs to demo-foods, OPP-0007 to placeholder-fitness; K7 is a draft demo-foods contract won from
-- OPP-0004; D1 is a remarks-only delegation from the TL to talent (gives no reach).
update public.opportunities set brand_id = 'b0000000-0000-4000-8000-000000000001' where code = 'OPP-0006';
update public.opportunities set brand_id = 'b0000000-0000-4000-8000-000000000005' where code = 'OPP-0007';
insert into public.contracts (id, brand_id, opportunity_id, number, pricing_model, status, start_on, monthly_fee) values ('91000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'QA-K7', 'retainer', 'draft', (now() at time zone 'Asia/Kolkata')::date + 10, 1000000);
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values ('99000000-0000-4000-8000-000000000051', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012', (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date + 5, '{remarks}');
-- round 3 fixtures: unlinked joiners (auth_user_id null)
insert into public.people (id, work_email, full_name, role, unit_id) select '9e000000-0000-4000-8000-000000000001', 'qa.u1@kigantoglobal.test', 'QA Unlinked Employee', 'employee', id from public.business_units where code = 'agency';
insert into public.people (id, work_email, full_name, role, unit_id) select '9e000000-0000-4000-8000-000000000002', 'qa.u2@kigantoglobal.test', 'QA Unlinked Finance', 'finance', id from public.business_units where code = 'agency';
insert into public.people (id, work_email, full_name, role, unit_id) select '9e000000-0000-4000-8000-000000000003', 'qa.u3@kigantoglobal.test', 'QA Unlinked TL', 'team_lead', id from public.business_units where code = 'agency';
insert into public.people (id, work_email, full_name, role, unit_id) select '9e000000-0000-4000-8000-000000000004', 'qa.u4@kigantoglobal.test', 'QA Unlinked Sales exec', 'sales_exec', id from public.business_units where code = 'agency';
select is(pg_temp.run_as(pg_temp.me(), q), want, 'QA ' || label) from (select * from qa where k >= 114 order by k) s;

-- Multi-step cases this role acts in (steps 'who|sql', all undone; answer per step).
create temp table qam (k int primary key, label text not null, steps text[] not null, want text) on commit drop;
insert into qam (k, label, steps, want) values
 (0, 'C01 TL delegates remarks only to talent; talent brands, contract lines', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{remarks}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1'),
 (1, 'C02 TL delegates alerts and remarks', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{alerts,remarks}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1'),
 (2, 'C03 TL delegates approvals', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 3 5'),
 (3, 'C04 TL delegates with the default covers', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1)', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 3 5'),
 (4, 'C05 approvals, ended yesterday [QA P1-T03 wanted 1 1 1; P1-T17 delegations (access/02_delegations): HR also writes covers, an ended cover cannot be edited (22023), and the guard refuses the rest first]', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date - 3, (now() at time zone ''Asia/Kolkata'')::date - 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '22023 1 1'),
 (5, 'C06 approvals, starts tomorrow', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date + 1, (now() at time zone ''Asia/Kolkata'')::date + 3, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1'),
 (6, 'C07 approvals from a TL who then exits', array['postgres|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set employment_status = ''exited'' where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (7, 'C08 approvals from a lead who is not a Team Lead (the Employee made lead)', array['postgres|update public.departments set lead_person_id = ''a0000000-0000-4000-8000-000000000010'' where code = ''social_media''', 'postgres|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000010'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (8, 'C09 approvals from a TL who no longer leads the department', array['postgres|update public.departments set lead_person_id = null where code = ''social_media''', 'a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (9, 'C10 DMH (Agency head) delegates approvals', array['a0000000-0000-4000-8000-000000000003|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000003'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 3 5'),
 (10, 'C11 DMH delegates remarks only', array['a0000000-0000-4000-8000-000000000003|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000003'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{remarks}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1'),
 (11, 'C12 OH delegates approvals (its units are grants: not passed on)', array['a0000000-0000-4000-8000-000000000004|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000004'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1'),
 (12, 'C13 DMH no longer heads Agency, delegates approvals', array['postgres|update public.business_units set head_person_id = null where code = ''agency''', 'a0000000-0000-4000-8000-000000000003|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000003'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (13, 'C15 [r3 want: 1 42501 0] two people: HR puts the TL under talent (HRs report), talent delegates the TLs approvals to HR; HR brands [QA P1-T03 wanted 1 42501 0; P1-T04b column guards (docs/04 §3, §7)]', array['a0000000-0000-4000-8000-000000000011|update public.people set manager_id = ''a0000000-0000-4000-8000-000000000012'' where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000011'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000011|select 1 from public.brands'], 'G42501 42501 0'),
 (14, 'X01 TL delegates approvals; TL exit_on yesterday; talent brands, contract lines', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date - 1 where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (15, 'X02 TL delegates approvals; TL exit_on today (not passed)', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 3 5'),
 (16, 'X03 TL delegates approvals; TL exit_on tomorrow', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date + 1 where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 3 5'),
 (17, 'X04 DMH delegates approvals; DMH exit_on yesterday', array['a0000000-0000-4000-8000-000000000003|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000003'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date - 1 where id = ''a0000000-0000-4000-8000-000000000003''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (18, 'X05 DMH delegates approvals; DMH exit_on today', array['a0000000-0000-4000-8000-000000000003|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000003'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date where id = ''a0000000-0000-4000-8000-000000000003''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 3 5'),
 (19, 'X07 TL exit_on yesterday; the Founder writes the TL delegation; talent reads', array['postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date - 1 where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000001|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 1'),
 (20, 'X08 control: TL delegates approvals; TL exit_on set then cleared', array['a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 1, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date - 1 where id = ''a0000000-0000-4000-8000-000000000009''', 'postgres|update public.people set exit_on = null where id = ''a0000000-0000-4000-8000-000000000009''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services'], '1 1 1 3 5'),
 (21, 'T07-R7a OH heads Studio and delegates approvals to talent (control: Studio reach passes); talent brands, contract lines', array['postgres|update public.business_units set head_person_id = ''a0000000-0000-4000-8000-000000000004'' where code = ''studio''', 'a0000000-0000-4000-8000-000000000004|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000004'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 3, ''{approvals}'')', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services_public'], '1 1 2 3'),
 (22, 'T07-R7b OH heads Studio, delegates approvals to talent, OH exit_on yesterday: no reach passes (R7)', array['postgres|update public.business_units set head_person_id = ''a0000000-0000-4000-8000-000000000004'' where code = ''studio''', 'a0000000-0000-4000-8000-000000000004|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000004'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 3, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date - 1 where id = ''a0000000-0000-4000-8000-000000000004''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services_public'], '1 1 1 1 1'),
 (23, 'T07-R7c OH heads Studio, delegates approvals to talent, OH exit_on today (not passed): reach passes', array['postgres|update public.business_units set head_person_id = ''a0000000-0000-4000-8000-000000000004'' where code = ''studio''', 'a0000000-0000-4000-8000-000000000004|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000004'', ''a0000000-0000-4000-8000-000000000012'', (now() at time zone ''Asia/Kolkata'')::date, (now() at time zone ''Asia/Kolkata'')::date + 3, ''{approvals}'')', 'postgres|update public.people set exit_on = (now() at time zone ''Asia/Kolkata'')::date where id = ''a0000000-0000-4000-8000-000000000004''', 'a0000000-0000-4000-8000-000000000012|select 1 from public.brands', 'a0000000-0000-4000-8000-000000000012|select 1 from public.contract_services_public'], '1 1 1 2 3');
select is(pg_temp.steps(steps), want, 'QA ' || label) from (select * from qam order by k) s;

-- ==== 3. people_private (docs/04 §8 item 2; QA fixtures: rows for the Employee and the Sales executive)
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.people_private'))::text, '0',
  '§8.2 people_private rows (HR all; the Founder the documents_complete flag only; others none)');
select is((pg_temp.run_as(pg_temp.me(), 'select personal_email from public.people_private'))::text, '42501',
  '§8.2 people_private.personal_email on the base table: refused for everyone (hidden column, docs/04 §6)');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.people_private_public where personal_email is not null'))::text, '0',
  '§8.2 people_private_public with personal_email shown (HR only)');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.people_private_public where documents_complete is not null'))::text, '0',
  '§8.2 people_private_public with documents_complete shown (HR and the Founder)');

-- ==== 4. Tasks outside its scope (docs/04 §8 item 3) =========================================
select is((pg_temp.run_as(pg_temp.me(), 'update public.tasks set title = title where key = ''KG-1040'''))::text, '0',
  '§8.3 update KG-1040 (outside this role''s scope: 0 rows or refused)');
select is((pg_temp.run_as(pg_temp.me(), 'update public.tasks set title = title where key = ''KG-1009'''))::text, '0',
  '§8.3 update KG-1009 (the Team Lead''s own task, social media)');
select is((pg_temp.run_as(pg_temp.me(), 'update public.tasks set due_at = due_at + interval ''1 day'' where key = ''KG-1033'''))::text, 'G42501',
  '§8.3 the assignee of KG-1033 (own task) cannot move its due date (docs/04 §4: status fields only)');

-- ==== 5. No delete (docs/04 §8 item 4; no DELETE grant: 01_grants; no delete policy: 02_policy_shape)
select is(((select coalesce(string_agg(c.relname || '=' || r.res, ' ' order by c.relname), '') from pg_class c cross join lateral (select pg_temp.run_as(pg_temp.me(), format('delete from public.%I', c.relname)) as res) r where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and r.res <> '42501'))::text, '',
  '§8.4 delete from every table in public as this role: refused (42501) everywhere; lists any table that was not');

-- ==== 6. Realtime (docs/04 §8 item 5) ========================================================
-- Postgres Changes deliver a row only when the subscriber can SELECT it (RLS); private Broadcast and
-- Presence on thread:<id> are authorised by can_use_realtime_topic (11_realtime). Remark R1: an
-- instruction on KG-1001 by the Team Lead, mentioning the Employee (readers: those who see KG-1001).
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('07070000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('07070000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add the captions (P1-T07)',
            array['a0000000-0000-4000-8000-000000000010'::uuid]) $q$)], array['ok', 'ok'], 'the Team Lead raises remark R1 on KG-1001 and mentions the Employee');
select is(((select string_agg(schemaname || '.' || tablename, ' ' order by tablename) from pg_publication_tables where pubname = 'supabase_realtime'))::text, 'public.message_reactions public.notifications public.thread_messages public.threads',
  '§8.5 the tables Realtime publishes (each one is checked below)');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.threads'))::text, '0',
  '§8.5 Postgres Changes on threads: the rows this role can select');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.thread_messages'))::text, '0',
  '§8.5 Postgres Changes on thread_messages: the rows this role can select');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.message_reactions'))::text, '0',
  '§8.5 Postgres Changes on message_reactions: the rows this role can select');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.notifications'))::text, '0',
  '§8.5 Postgres Changes on notifications: the rows this role can select');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 from public.notifications where recipient_id is distinct from public.current_person_id()'))::text, '0',
  '§8.5 notifications of anyone else: none');
select is((pg_temp.run_as(pg_temp.me(), 'select 1 where public.can_use_realtime_topic(''thread:07070000-0000-4000-8000-000000000001'')'))::text, '0',
  '§8.5 Broadcast and Presence on thread:<R1>: open only to R1''s readers');

-- ==== 7. Mentions (docs/04 §8 item 6; docs/03 §1) ============================================
select is((pg_temp.act(pg_temp.me(), $q$ insert into public.threads (id, record_type, record_id, page_key)
    values ('07070000-0000-4000-8000-000000000112', 'task', 'd0000000-0000-4000-8000-000000000033', 'tasks') $q$))::text, 'ok',
  '§8.6 this role raises a remark on its own task KG-1033');
select is((pg_temp.act(pg_temp.me(), $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('07070000-0000-4000-8000-000000000112', public.current_person_id(), 'Everyone, please look (P1-T07)', array['a0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'a0000000-0000-4000-8000-000000000006'::uuid, 'a0000000-0000-4000-8000-000000000007'::uuid, 'a0000000-0000-4000-8000-000000000008'::uuid, 'a0000000-0000-4000-8000-000000000009'::uuid, 'a0000000-0000-4000-8000-000000000010'::uuid, 'a0000000-0000-4000-8000-000000000011'::uuid, 'a0000000-0000-4000-8000-000000000013'::uuid, 'a0000000-0000-4000-8000-000000000014'::uuid]) $q$))::text, '42501: Chitra T., Dev T., Esha T., Farhan T., Gauri T., Harish T., Isha T., Jai T., Meera T., Nikhil T. can''t see this record (docs/03 §1)',
  '§8.6 mentioning all 13 others is refused, naming exactly those who cannot see the task');
select is((pg_temp.act(pg_temp.me(), $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('07070000-0000-4000-8000-000000000112', public.current_person_id(), 'Please look (P1-T07)',
            array[coalesce((select manager_id from public.people where id = public.current_person_id()), 'a0000000-0000-4000-8000-000000000002'::uuid)]) $q$))::text, 'ok',
  '§8.6 mentioning its manager (the Founder: the Business Head), who can see the task, is allowed');

-- ==== 8. Exited (docs/04 §8 item 7; auth_hooks.person_has_access) ===========================
update public.people set exit_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = pg_temp.me();
select is((pg_temp.seen(pg_temp.me()))::text, '',
  '§8.7 exit_on passed (still active): reads nothing in any table or view');
select is((pg_temp.run_as(pg_temp.me(), 'update public.tasks set title = title'))::text, '0',
  '§8.7 exit_on passed: updates nothing');
update public.people set employment_status = 'exited' where id = pg_temp.me();
select is((pg_temp.seen(pg_temp.me()))::text, '',
  '§8.7 exited: reads nothing in any table or view');

select * from finish();
rollback;
