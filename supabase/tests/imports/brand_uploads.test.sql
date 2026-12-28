-- P1-T24: brand uploads at go-live (supabase/migrations/*_24_brand_uploads.sql; BUILD_PLAN P1-T24;
-- docs/04 §3 note 3; user decision 2026-12-24).
--   A  the sheet rule: the Founder, the Business Head, the Digital Marketing Head, the Operations Head, the
--      Head of Sales, the Account Manager and the Team Lead may upload brands.csv and brand_members.csv,
--      and nothing else new; every other role is refused both, at upload and at run time
--   B  brands.csv, per listed role: the Founder, the Business Head and the Head of Sales load a good row;
--      the Account Manager, Digital Marketing Head, Operations Head and Team Lead load none (brands_insert,
--      guard_account_manager), each row refused with its row number and reason; one refused row writes
--      nothing
--   C  brand_members.csv, per listed role: the Founder, the Business Head and the Head of Sales load a good
--      row; the Account Manager loads the members of its own brands only; the Digital Marketing Head, the
--      Operations Head and the Team Lead nothing outside their area (brands with no service of theirs); a
--      hidden brand is refused like a missing one; one refused row writes nothing
--   D  the second decision (24_brand_member_assign): the Operations Head, the DMH and the Team Lead assign
--      people to brands in their own area, in the panel and by upload, and are refused outside it;
--      brands writes are not widened; the Founder and the Business Head keep full rights
-- No grant or guard is changed; only brand_members_insert and brand_members_update (section D). The
-- generic pins rls/01_grants, 02_policy_shape and 03_policy_shape_t04 pass unchanged. Fixtures are
-- fictional and live in this rolled-back transaction.
begin;
select plan(44);

-- ---- sign-in (the harness of imports.test.sql) ------------------------------------------------------------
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
create function pg_temp.uid(w text) returns uuid language sql stable as $$ select id from pg_temp.users where who = w $$;

-- call_as: a query returning one jsonb, as that person, kept; an error answers {sqlstate, message}.
create function pg_temp.call_as(p uuid, q text) returns jsonb language plpgsql as $$
declare
  res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := jsonb_build_object('sqlstate', sqlstate, 'message', sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.start(p uuid, sheet text) returns jsonb language sql as $$
  select pg_temp.call_as(p, format('select public.import_start(%L, %L)', sheet, sheet || '.csv'));
$$;
create function pg_temp.rows(p uuid, id uuid, headers text[], rows jsonb, apply boolean) returns jsonb language sql as $$
  select pg_temp.call_as(p, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, %L::boolean)',
                                   id, headers, rows, apply));
$$;
-- fresh: a fixture upload (as postgres, so no rate limit), validating and never checked.
create function pg_temp.fresh(p uuid, sheet text) returns uuid language sql as $$
  insert into public.imports (sheet, file_name, created_by) values (sheet, sheet || '.csv', p) returning id;
$$;
-- check: a fresh upload checked as that person (everything undone by import_rows).
create function pg_temp.check(p uuid, sheet text, headers text[], rows jsonb) returns jsonb language sql as $$
  select pg_temp.rows(p, pg_temp.fresh(p, sheet), headers, rows, false);
$$;
-- check_apply: a fresh upload checked, then applied with the same file, as that person: the apply answer
-- (or the check answer when the check did not pass).
create function pg_temp.check_apply(p uuid, sheet text, headers text[], rows jsonb) returns jsonb language plpgsql as $$
declare
  v_id uuid := pg_temp.fresh(p, sheet);
  v_check jsonb := pg_temp.rows(p, v_id, headers, rows, false);
begin
  if v_check ->> 'status' is distinct from 'ready' then
    return v_check;
  end if;
  return pg_temp.rows(p, v_id, headers, rows, true);
end $$;
create function pg_temp.r(n int, vals text[]) returns jsonb language sql as $$
  select jsonb_build_object('row', n, 'values', to_jsonb(vals));
$$;
-- outcome: 'status ok=<n> bad=<n>'; errs: 'row column message | ...' in file order.
create function pg_temp.outcome(j jsonb) returns text language sql as $$
  select coalesce(j ->> 'status', 'reason=' || (j ->> 'reason'), j ->> 'message')
         || coalesce(' ok=' || (j ->> 'rows_ok') || ' bad=' || (j ->> 'rows_error'), '');
$$;
create function pg_temp.errs(j jsonb) returns text language sql as $$
  select string_agg((e ->> 'row') || ' ' || coalesce(e ->> 'column', '-') || ' ' || (e ->> 'message'), ' | ' order by o)
  from jsonb_array_elements(j -> 'errors') with ordinality x(e, o);
$$;

-- ---- fixtures (fictional): a second Account Manager and two of its brands ------------------------------
-- p1t24-hidden: nobody else is on it. p1t24-visible: the seeded AM, DMH, Operations Head and Team Lead are
-- members, so they see it but do not manage it.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select 'a2400000-0000-4000-8000-000000000001', 'am2.p1t24@kigantoglobal.test', 'Second AM P1T24', 'account_manager',
       u.id, d.id, 'a0000000-0000-4000-8000-000000000005', 'active'
from public.business_units u, public.departments d where u.code = 'shared' and d.code = 'account_management';
insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  ('b2400000-0000-4000-8000-000000000001', 'p1t24-hidden', 'P1T24 Hidden (fictional)', 'client', 'active', 'a2400000-0000-4000-8000-000000000001'),
  ('b2400000-0000-4000-8000-000000000002', 'p1t24-visible', 'P1T24 Visible (fictional)', 'client', 'active', 'a2400000-0000-4000-8000-000000000001');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values
  ('b2400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000008', 'reviewer', current_date),
  ('b2400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'team_lead', current_date),
  ('b2400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'reviewer', current_date),
  ('b2400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'reviewer', current_date);

create temp table h (k text primary key, v text[]) on commit drop;
insert into h values
  ('brands', '{slug,name,kind,status,account_manager_work_email}'),
  ('members', '{brand_slug,person_work_email,role_on_brand,department_code,from_date}');
create function pg_temp.hd(k text) returns text[] language sql stable as $$ select v from pg_temp.h where h.k = $1 $$;
-- a brands.csv row naming an Account Manager by work email ('' for none)
create function pg_temp.brand(n int, slug text, am text default 'harish.test@kigantoglobal.test') returns jsonb
  language sql as $$ select pg_temp.r(n, array[slug, 'P1T24 ' || slug || ' (fictional)', 'client', 'onboarding', am]) $$;
-- a brand_members.csv row: jai (the seeded employee) as executor for social media
create function pg_temp.member(n int, slug text, person text default 'jai.test@kigantoglobal.test') returns jsonb
  language sql as $$ select pg_temp.r(n, array[slug, person, 'executor', 'social_media', '2026-12-24']) $$;
create function pg_temp.brands_written() returns bigint language sql as $$
  select count(*) from public.brands where slug like 'p1t24-new-%';
$$;

create temp table answers (k text primary key, v jsonb) on commit drop;
-- the plain-words refusal of the scoped roles (24_brand_member_scope_r2, QA D3)
create function pg_temp.no_line() returns text language sql immutable as $$
  select 'No live contract line of your unit or department on this brand yet. Ask the Business Head to add this person, or add the contract first.'::text
$$;

-- =====================================================================================================
-- A. the sheet rule (private.import_may_load, through import_start and imports_update)
-- =====================================================================================================
select is(
  (select string_agg(u.who || ' ' || coalesce(pg_temp.start(u.id, 'brands') ->> 'reason', 'ok'), ' | ' order by u.n) from users u),
  'founder ok | bh ok | dmh ok | oh ok | hos ok | exec sheet_not_allowed | ops sheet_not_allowed | am ok | tl ok | emp sheet_not_allowed | hr sheet_not_allowed | talent sheet_not_allowed | fin sheet_not_allowed | admin ok',
  'A1: brands.csv: the Founder, the Business Head, the DMH, the Operations Head, the Head of Sales, the AM, the Team Lead (P1-T24) and the Portal Admin (any sheet)');
select is(
  (select string_agg(u.who || ' ' || coalesce(pg_temp.start(u.id, 'brand_members') ->> 'reason', 'ok'), ' | ' order by u.n) from users u),
  'founder ok | bh ok | dmh ok | oh ok | hos ok | exec sheet_not_allowed | ops sheet_not_allowed | am ok | tl ok | emp sheet_not_allowed | hr sheet_not_allowed | talent sheet_not_allowed | fin sheet_not_allowed | admin ok',
  'A2: brand_members.csv: the same roles');
select is(
  (select string_agg(u.who || ' ' || (pg_temp.call_as(u.id,
            $q$ select to_jsonb(array(select s from unnest(public.import_sheets()) s where private.import_may_load(s))) $q$))::text,
          ' | ' order by u.n)
   from users u where u.who in ('dmh', 'oh', 'hos', 'am', 'tl')),
  'dmh ["brands", "brand_members"] | oh ["brands", "brand_members"] | hos ["brands", "brand_members", "contracts", "contract_services"] | am ["brands", "brand_members"] | tl ["brands", "brand_members"]',
  'A3: five of them load these two sheets, the Head of Sales also contracts and their services (P5), and no other of the 41 (the Founder and the Business Head all but people_private since P2-T11: rls/26_security_r3)');
select is(
  (select p.prolang = (select oid from pg_language where lanname = 'sql') and not p.prosecdef and p.provolatile = 's'
          and p.proconfig = array['search_path=public, pg_temp']
          and not has_function_privilege('anon', p.oid, 'EXECUTE') and has_function_privilege('authenticated', p.oid, 'EXECUTE')
   from pg_proc p where p.oid = 'private.import_may_load(text)'::regprocedure),
  true, 'A4: import_may_load is still a stable SQL invoker function with a fixed search_path; anon cannot run it');
-- The run applies the rule again with the role the uploader has now (imports_update): an upload of a role
-- outside the list, filed directly, is refused at run time for both sheets.
select is(
  (select string_agg(u.who || ' ' || s || ' ' || coalesce(pg_temp.rows(u.id, pg_temp.fresh(u.id, s), pg_temp.hd('members'),
                       jsonb_build_array(pg_temp.member(2, 'demo-foods')), false) ->> 'reason', 'ran'), ' | ' order by u.n, s)
   from users u, unnest('{brands,brand_members}'::text[]) s where u.who in ('emp', 'hr', 'fin')),
  'emp brand_members sheet_not_allowed | emp brands sheet_not_allowed | hr brand_members sheet_not_allowed | hr brands sheet_not_allowed | fin brand_members sheet_not_allowed | fin brands sheet_not_allowed',
  'A5: the Employee, HR and Finance cannot run a brands or brand_members upload (refused before any row)');

-- =====================================================================================================
-- B. brands.csv as each listed role
-- =====================================================================================================
-- Each answer is kept first, then read: a statement does not see rows written by a function it calls.
insert into answers select 'b_' || w, pg_temp.check_apply(pg_temp.uid(w), 'brands', pg_temp.hd('brands'),
  jsonb_build_array(pg_temp.brand(2, 'p1t24-new-' || w, case w when 'bh' then 'am2.p1t24@kigantoglobal.test' else 'harish.test@kigantoglobal.test' end)))
from unnest('{founder,bh,hos}'::text[]) w;
create function pg_temp.loaded_brand(w text) returns text language sql as $$
  select pg_temp.outcome(a.v) || ' ' || coalesce((select b.account_manager_id::text || ' ' || b.created_by::text
                                                  from public.brands b where b.slug = 'p1t24-new-' || w), 'not written')
  from pg_temp.answers a where a.k = 'b_' || w;
$$;
select is(pg_temp.loaded_brand('founder'),
  'applied ok=1 bad=0 a0000000-0000-4000-8000-000000000008 a0000000-0000-4000-8000-000000000001',
  'B1: the Founder loads a brand (brands_insert), written in the Founder''s name, owned by the named AM');
select is(pg_temp.loaded_brand('bh'),
  'applied ok=1 bad=0 a2400000-0000-4000-8000-000000000001 a0000000-0000-4000-8000-000000000002',
  'B2: the Business Head loads a brand and names its AM');
select is(pg_temp.loaded_brand('hos'),
  'applied ok=1 bad=0 a0000000-0000-4000-8000-000000000008 a0000000-0000-4000-8000-000000000005',
  'B3: the Head of Sales loads a brand');
insert into answers select 'b_mixed', pg_temp.check_apply(pg_temp.uid('founder'), 'brands', pg_temp.hd('brands'),
  jsonb_build_array(pg_temp.brand(2, 'p1t24-new-mixed'), pg_temp.brand(3, 'p1t24-new-notam', 'jai.test@kigantoglobal.test'),
                    pg_temp.brand(4, 'demo-foods')));
select is(
  (select pg_temp.outcome(v) || ' :: ' || pg_temp.errs(v) || ' :: written ' ||
          (select count(*) from public.brands where slug in ('p1t24-new-mixed', 'p1t24-new-notam')) from answers where k = 'b_mixed'),
  'failed ok=1 bad=2 :: 3 account_manager_work_email names only an Account Manager | 4 slug already exists: another row has the same slug :: written 0',
  'B4: the Founder''s file with a good row, an owner who is no AM and a slug in use: each refused row named, and nothing written');
-- The AM, DMH, Operations Head and Team Lead: an own-name owner, another AM, and no owner. Every row is
-- refused: only the Founder, the Business Head and the Head of Sales set account_manager_id
-- (guard_account_manager) or insert a brand at all (brands_insert); a slug in use gives no answer.
select is(
  (select string_agg(u.who || ': ' || pg_temp.errs(pg_temp.check(u.id, 'brands', pg_temp.hd('brands'),
            jsonb_build_array(pg_temp.brand(2, 'p1t24-new-' || u.who), pg_temp.brand(3, 'p1t24-new-other-' || u.who, 'am2.p1t24@kigantoglobal.test'),
                              pg_temp.brand(4, 'p1t24-new-none-' || u.who, ''), pg_temp.brand(5, 'p1t24-visible', '')))), ' || ' order by u.n)
   from users u where u.who in ('dmh', 'oh', 'am', 'tl')),
  (select string_agg(w || ': 2 account_manager_work_email set only by the Founder, the Business Head or the Head of Sales'
                       || ' | 3 account_manager_work_email set only by the Founder, the Business Head or the Head of Sales'
                       || ' | 4 - you may not add this row: it is outside what your role may write'
                       || ' | 5 - you may not add this row: it is outside what your role may write', ' || ' order by o)
   from unnest('{dmh,oh,am,tl}'::text[]) with ordinality x(w, o)),
  'B5: the DMH, the Operations Head, the AM and the Team Lead load no brands.csv row: each refused with its row and reason (the AM cannot create a brand or name its owner, itself included)');
select is(pg_temp.brands_written(), 3::bigint,
  'B6: only the three brands of B1 to B3 were written (B4 and B5 wrote nothing)');

-- =====================================================================================================
-- C. brand_members.csv as each listed role
-- =====================================================================================================
select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('founder'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'p1t24-hidden'))))),
  'applied ok=1 bad=0', 'C1: the Founder loads a member of any brand');
select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('bh'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'p1t24-visible'))))),
  'applied ok=1 bad=0', 'C2: the Business Head loads a member of any brand');
select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('hos'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'mock-motors'))))),
  'applied ok=1 bad=0', 'C3: the Head of Sales loads a member of any brand');
insert into answers select 'am_own', pg_temp.check_apply(pg_temp.uid('am'), 'brand_members', pg_temp.hd('members'),
  jsonb_build_array(pg_temp.member(2, 'sample-skincare')));
select is(
  (select pg_temp.outcome(v) || ' ' || coalesce((select m.role_on_brand::text || ' ' || m.created_by::text
                     from public.brand_members m join public.brands b on b.id = m.brand_id join public.people p on p.id = m.person_id
                     where b.slug = 'sample-skincare' and p.work_email = 'jai.test@kigantoglobal.test'), 'not written')
   from answers where k = 'am_own'),
  'applied ok=1 bad=0 executor a0000000-0000-4000-8000-000000000008',
  'C4: the Account Manager loads a member of a brand it manages, in its own name');
insert into answers select 'am_mixed', pg_temp.check_apply(pg_temp.uid('am'), 'brand_members', pg_temp.hd('members'),
  jsonb_build_array(pg_temp.member(2, 'placeholder-fitness'), pg_temp.member(3, 'p1t24-visible'), pg_temp.member(4, 'p1t24-hidden')));
select is(
  (select pg_temp.outcome(v) || ' :: ' || pg_temp.errs(v) from answers where k = 'am_mixed'),
  'failed ok=1 bad=2 :: 3 - you may not add this row: it is outside what your role may write | 4 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands',
  'C5: the AM''s file with a row of its own brand, a brand it is only a member of, and a brand it cannot see: the two out-of-scope rows refused with their row and reason');
select is(
  (select count(*) from public.brand_members m join public.brands b on b.id = m.brand_id
   where m.person_id = 'a0000000-0000-4000-8000-000000000010' and b.slug = 'placeholder-fitness'),
  0::bigint, 'C6: and nothing of that file was written, not even the good row');
select is(
  (select string_agg(u.who || ': ' || pg_temp.errs(pg_temp.check(u.id, 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'p1t24-visible', 'farhan.test@kigantoglobal.test'), pg_temp.member(3, 'p1t24-hidden', 'farhan.test@kigantoglobal.test')))),
          ' || ' order by u.n)
   from users u where u.who in ('dmh', 'oh', 'tl')),
  'dmh: 2 - ' || pg_temp.no_line() || ' | 3 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands || '
  || 'oh: 2 - ' || pg_temp.no_line() || ' | 3 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands || '
  || 'tl: 2 - ' || pg_temp.no_line() || ' | 3 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands',
  'C7: the DMH, the Operations Head and the Team Lead load no brand_members.csv row on a brand with no service of their area, even one they are on');
select is(
  (select count(*) from public.brand_members where person_id = 'a0000000-0000-4000-8000-000000000006'),
  0::bigint, 'C8: nothing was written by C7');
-- A brand the Team Lead is on (seeded team_lead member) but with no contract line of its department:
-- outside its area, even for its own department's person (round 2, QA D1; section D has the in-area case).
-- The refusal says in plain words that the contract comes first (QA D3).
select is(
  (select pg_temp.errs(pg_temp.check(pg_temp.uid('tl'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'demo-foods'))))),
  '2 - ' || pg_temp.no_line(),
  'C9: the Team Lead cannot add its own department''s person to a brand it is on that has no service of its department, and is told why');
select is(
  (select pg_temp.errs(pg_temp.check(pg_temp.uid('am'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.member(2, 'p1t24-hidden'), pg_temp.member(3, 'p1t24-no-such-brand'))))),
  '2 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands | 3 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands',
  'C10: a brand the AM cannot see is refused with the same words as a brand that does not exist (no oracle)');
-- The privacy concern behind the decision: after the uploads each person sees only the brands they are
-- on. The Employee (jai) was added to p1t24-hidden (C1) and p1t24-visible (C2); the AM owns the brands
-- of B1 and B3 and is a member of p1t24-visible; the Team Lead is on p1t24-visible only.
select is(
  (select string_agg(u.who || ' ' || (pg_temp.call_as(u.id,
            $q$ select to_jsonb(coalesce(string_agg(slug, ',' order by slug), '')) from public.brands where slug like 'p1t24-%' $q$) #>> '{}'),
          ' | ' order by u.n)
   from users u where u.who in ('am', 'tl', 'emp', 'talent')),
  'am p1t24-new-founder,p1t24-new-hos,p1t24-visible | tl p1t24-visible | emp p1t24-hidden,p1t24-visible | talent ',
  'C11: each person sees only the brands they are on or manage: an uploaded brand or membership gives reach to nobody else');

-- =====================================================================================================
-- D. assignment in their own area (user decision 2026-12-24, second message; 24_brand_member_assign,
--    narrowed by 24_brand_member_scope_r2 after the first reviews; 28 Dec 2026, 49_operations_head_assigns:
--    the Operations Head in every unit that works for clients, by role): the DMH for a person of a unit
--    they head (or their home unit, never management), the Operations Head for a person of the four units,
--    on a brand with a live contract line of that same unit; the Team Lead for a person of its home or led department, for that
--    department, on a brand with a live line of it. Never themselves, never the Founder or the Business
--    Head, never as account_manager, never through grants or delegations. In the panel (direct SQL as the
--    person) and by upload. brands writes are not widened; the Founder and the BH keep full rights. No
--    delete policy: an assignment is ended with to_date.
-- =====================================================================================================
-- Fixtures (fictional). People: a Studio person (S), a Tech person (T), an SEO person (Q), a performance
-- ads person (P) and a second social media person (J2). Brands of the second AM, each with contract lines:
--   p1t24-agency  social_media (live)            p1t24-tech   web_development (live)
--   p1t24-studio  content_creation (live)        p1t24-perf   performance_marketing (live)
--   p1t24-seo     seo_ai_search (live)
--   p1t24-mixed   draft contract: content_creation and seo_ai_search live, app_development and social_media
--                 ended yesterday; cancelled contract: ecommerce and social_media, lines not ended
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select v.id::uuid, v.email, v.name, 'employee', u.id, d.id, v.mgr::uuid, 'active'
from (values
  ('a2400000-0000-4000-8000-000000000002', 'studio.p1t24@kigantoglobal.test', 'Studio Person P1T24', 'studio', 'studio', 'a0000000-0000-4000-8000-000000000004'),
  ('a2400000-0000-4000-8000-000000000003', 'tech.p1t24@kigantoglobal.test', 'Tech Person P1T24', 'tech', 'tech', 'a0000000-0000-4000-8000-000000000004'),
  ('a2400000-0000-4000-8000-000000000004', 'seo.p1t24@kigantoglobal.test', 'SEO Person P1T24', 'agency', 'seo', 'a0000000-0000-4000-8000-000000000003'),
  ('a2400000-0000-4000-8000-000000000005', 'perf.p1t24@kigantoglobal.test', 'Perf Person P1T24', 'agency', 'performance_ads', 'a0000000-0000-4000-8000-000000000003'),
  ('a2400000-0000-4000-8000-000000000006', 'social2.p1t24@kigantoglobal.test', 'Social Person P1T24', 'agency', 'social_media', 'a0000000-0000-4000-8000-000000000009')
) v(id, email, name, unit, dept, mgr)
join public.business_units u on u.code = v.unit join public.departments d on d.code = v.dept;
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select v.id::uuid, v.slug, 'P1T24 ' || v.slug || ' (fictional)', 'client', 'active', 'a2400000-0000-4000-8000-000000000001'
from (values ('b2400000-0000-4000-8000-000000000003', 'p1t24-agency'), ('b2400000-0000-4000-8000-000000000004', 'p1t24-studio'),
             ('b2400000-0000-4000-8000-000000000005', 'p1t24-seo'), ('b2400000-0000-4000-8000-000000000006', 'p1t24-tech'),
             ('b2400000-0000-4000-8000-000000000007', 'p1t24-mixed'), ('b2400000-0000-4000-8000-000000000008', 'p1t24-perf')) v(id, slug);
insert into public.contracts (id, brand_id, pricing_model, status, start_on)
select v.c::uuid, v.b::uuid, 'retainer', v.st::public.contract_status, current_date - 30
from (values ('c2400000-0000-4000-8000-000000000001', 'b2400000-0000-4000-8000-000000000003', 'draft'),
             ('c2400000-0000-4000-8000-000000000002', 'b2400000-0000-4000-8000-000000000004', 'draft'),
             ('c2400000-0000-4000-8000-000000000003', 'b2400000-0000-4000-8000-000000000005', 'draft'),
             ('c2400000-0000-4000-8000-000000000004', 'b2400000-0000-4000-8000-000000000007', 'draft'),
             ('c2400000-0000-4000-8000-000000000005', 'b2400000-0000-4000-8000-000000000007', 'cancelled'),
             ('c2400000-0000-4000-8000-000000000006', 'b2400000-0000-4000-8000-000000000006', 'draft'),
             ('c2400000-0000-4000-8000-000000000007', 'b2400000-0000-4000-8000-000000000008', 'draft')) v(c, b, st);
insert into public.contract_services (contract_id, service_id, start_on, end_on)
select v.c::uuid, s.id, current_date - 30, case when v.ended then current_date - 1 end
from (values ('c2400000-0000-4000-8000-000000000001', 'social_media', false),
             ('c2400000-0000-4000-8000-000000000002', 'content_creation', false),
             ('c2400000-0000-4000-8000-000000000003', 'seo_ai_search', false),
             ('c2400000-0000-4000-8000-000000000004', 'content_creation', false),
             ('c2400000-0000-4000-8000-000000000004', 'seo_ai_search', false),
             ('c2400000-0000-4000-8000-000000000004', 'app_development', true),
             ('c2400000-0000-4000-8000-000000000004', 'social_media', true),
             ('c2400000-0000-4000-8000-000000000005', 'ecommerce', false),
             ('c2400000-0000-4000-8000-000000000005', 'social_media', false),
             ('c2400000-0000-4000-8000-000000000006', 'web_development', false),
             ('c2400000-0000-4000-8000-000000000007', 'performance_marketing', false)) v(c, code, ended)
join public.services s on s.code = v.code;

-- a brand_members.csv row with every field chosen
create function pg_temp.mrow(n int, slug text, person text, role text, dept text) returns jsonb language sql as $$
  select pg_temp.r(n, array[slug, person, role, dept, '2026-12-24']);
$$;
-- run_as: the statement as that person, always undone; answers the row count or the SQLSTATE.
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
-- ins: a direct (panel) insert of one brand_members row by ids, as that person; answers run_as.
create function pg_temp.ins(w text, brand text, person text, dept text, role text default 'executor') returns text language sql as $$
  select pg_temp.run_as(pg_temp.uid(w), format(
    'insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date) values (%L, %L, %L, (select id from public.departments where code = %L), current_date)',
    brand, person, role, dept));
$$;
-- sees: the p1t24 brands a person sees, by slug
create function pg_temp.sees(w text) returns text language sql as $$
  select pg_temp.call_as(pg_temp.uid(w),
    $q$ select to_jsonb(coalesce(string_agg(slug, ',' order by slug), '')) from public.brands where slug like 'p1t24-%' $q$) #>> '{}';
$$;
create function pg_temp.area_rows() returns text language sql as $$
  select coalesce(string_agg(b.slug || ' ' || p.work_email::text || ' ' || coalesce(d.code, '-') || ' '
                             || coalesce((select u.who from pg_temp.users u where u.id = m.created_by), 'fixture'), ' | '
                             order by b.slug, p.work_email), '')
  from public.brand_members m join public.brands b on b.id = m.brand_id join public.people p on p.id = m.person_id
  left join public.departments d on d.id = m.department_id
  where b.slug in ('p1t24-agency', 'p1t24-studio', 'p1t24-seo', 'p1t24-tech', 'p1t24-mixed', 'p1t24-perf');
$$;

-- ---- the DMH (heads Agency, home Agency) --------------------------------------------------------------
select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('dmh'), 'brand_members', pg_temp.hd('members'),
            jsonb_build_array(pg_temp.mrow(2, 'p1t24-agency', 'jai.test@kigantoglobal.test', 'executor', 'social_media'))))),
  'applied ok=1 bad=0', 'D1: the DMH loads an Agency person onto a brand with an Agency service (the unit it heads)');
select is(
  (select pg_temp.errs(pg_temp.check(pg_temp.uid('dmh'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-studio', 'jai.test@kigantoglobal.test', 'executor', 'social_media'),
     pg_temp.mrow(3, 'p1t24-agency', 'studio.p1t24@kigantoglobal.test', 'executor', ''),
     pg_temp.mrow(4, 'p1t24-agency', 'farhan.test@kigantoglobal.test', 'executor', ''),
     pg_temp.mrow(5, 'p1t24-seo', 'jai.test@kigantoglobal.test', 'account_manager', 'seo'),
     pg_temp.mrow(6, 'p1t24-seo', 'jai.test@kigantoglobal.test', 'executor', 'studio'),
     pg_temp.mrow(7, 'p1t24-seo', 'chitra.test@kigantoglobal.test', 'reviewer', ''),
     pg_temp.mrow(8, 'p1t24-seo', 'bharat.test@kigantoglobal.test', 'observer', ''),
     pg_temp.mrow(9, 'p1t24-visible', 'jai.test@kigantoglobal.test', 'executor', 'social_media'))))),
  '2 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands'
  || ' | 3 - you may not add this row: it is outside what your role may write'
  || ' | 4 - you may not add this row: it is outside what your role may write'
  || ' | 5 - you may not add this row: it is outside what your role may write'
  || ' | 6 - you may not add this row: it is outside what your role may write'
  || ' | 7 - you may not add this row: it is outside what your role may write'
  || ' | 8 - you may not add this row: it is outside what your role may write'
  || ' | 9 - ' || pg_temp.no_line(),
  'D2: the DMH is refused a Studio brand, a Studio person, a Sales person, the account_manager role, a Studio department, itself (H-1), the Business Head, and a brand it is on with no line of its unit (told why)');

-- ---- the Operations Head: the four units by role, heading none; a stand-in turn gives nobody a scope (M-1) --
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('e2400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004',
   current_date - 2, current_date + 3, '{approvals}');
select is(
  (select pg_temp.outcome(pg_temp.check(pg_temp.uid('oh'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-studio', 'studio.p1t24@kigantoglobal.test', 'executor', 'studio'),
     pg_temp.mrow(3, 'p1t24-tech', 'tech.p1t24@kigantoglobal.test', 'executor', 'tech'),
     pg_temp.mrow(4, 'p1t24-perf', 'perf.p1t24@kigantoglobal.test', 'executor', 'performance_ads'))))
   || ' :: heads ' || (select count(*) from public.business_units where head_person_id = pg_temp.uid('oh'))
   || ' :: sees ' || pg_temp.sees('oh')),
  'ready ok=3 bad=0 :: heads 0 :: sees p1t24-agency,p1t24-mixed,p1t24-perf,p1t24-seo,p1t24-studio,p1t24-tech,p1t24-visible',
  'D3: the Operations Head heads no unit, and by role may put a Studio, a Tech and an Agency person on a brand with a line of their unit');
update public.delegations set ends_on = current_date - 1 where id = 'e2400000-0000-4000-8000-000000000001';
-- Whoever covers for the Operations Head: what covers gave before, which is no scope.
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers)
select ('e2400000-0000-4000-8000-00000000001' || right(x::text, 1))::uuid, pg_temp.uid('oh'), x, current_date - 2, current_date + 3, '{approvals,alerts,remarks}'
from unnest(array[pg_temp.uid('dmh'), pg_temp.uid('tl'), pg_temp.uid('emp')]) x;
select is(
  array(select u.who || ' ' || pg_temp.ins(u.who, 'b2400000-0000-4000-8000-000000000006', 'a2400000-0000-4000-8000-000000000003', 'tech')
               || ' ' || pg_temp.ins(u.who, 'b2400000-0000-4000-8000-000000000004', 'a2400000-0000-4000-8000-000000000002', 'studio')
        from users u where u.who in ('dmh', 'oh', 'tl', 'emp') order by u.n),
  '{"dmh 42501 42501","oh 1 1","tl 42501 42501","emp 42501 42501"}'::text[],
  'D4: whoever covers for the Operations Head puts nobody on a Tech or Studio brand; the Operations Head does');
update public.delegations set ends_on = current_date - 1 where id::text like 'e2400000-0000-4000-8000-00000000001%';

select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('oh'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-studio', 'studio.p1t24@kigantoglobal.test', 'executor', 'studio'),
     pg_temp.mrow(3, 'p1t24-mixed', 'studio.p1t24@kigantoglobal.test', 'executor', 'studio'),
     pg_temp.mrow(4, 'p1t24-tech', 'tech.p1t24@kigantoglobal.test', 'executor', 'tech'))))),
  'applied ok=3 bad=0', 'D5: the Operations Head loads a Studio person onto Studio brands and a Tech person onto a Tech brand');
select is(
  (select pg_temp.errs(pg_temp.check(pg_temp.uid('oh'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-studio', 'jai.test@kigantoglobal.test', 'executor', ''),
     pg_temp.mrow(3, 'p1t24-agency', 'studio.p1t24@kigantoglobal.test', 'executor', 'studio'),
     pg_temp.mrow(4, 'p1t24-studio', 'tech.p1t24@kigantoglobal.test', 'executor', 'tech'),
     pg_temp.mrow(5, 'p1t24-mixed', 'tech.p1t24@kigantoglobal.test', 'executor', 'tech'),
     pg_temp.mrow(6, 'p1t24-mixed', 'studio.p1t24@kigantoglobal.test', 'reviewer', 'tech'),
     pg_temp.mrow(7, 'p1t24-studio', 'dev.test@kigantoglobal.test', 'reviewer', ''),
     pg_temp.mrow(8, 'p1t24-studio', 'asha.test@kigantoglobal.test', 'observer', ''),
     pg_temp.mrow(9, 'p1t24-tech', 'bharat.test@kigantoglobal.test', 'observer', ''),
     pg_temp.mrow(10, 'p1t24-visible', 'studio.p1t24@kigantoglobal.test', 'executor', 'studio'))))),
  '2 - you may not add this row: it is outside what your role may write'
  || ' | 3 - you may not add this row: it is outside what your role may write'
  || ' | 4 - you may not add this row: it is outside what your role may write'
  || ' | 5 - you may not add this row: it is outside what your role may write'
  || ' | 6 - you may not add this row: it is outside what your role may write'
  || ' | 7 - you may not add this row: it is outside what your role may write'
  || ' | 8 - you may not add this row: it is outside what your role may write'
  || ' | 9 - you may not add this row: it is outside what your role may write'
  || ' | 10 - ' || pg_temp.no_line(),
  'D6: the Operations Head is refused an Agency person on a Studio brand; a Studio person on an Agency brand; a Tech person on a brand with only a Studio line, or whose Tech lines ended or sit on a cancelled contract; another unit''s department; itself; the Founder; the Business Head; a brand with no line of its units (told why)');

-- ---- the Team Lead (home and led: social media; it also leads SEO here, fixture) ----------------------
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'seo';
select is(
  (select pg_temp.outcome(pg_temp.check_apply(pg_temp.uid('tl'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-agency', 'social2.p1t24@kigantoglobal.test', 'executor', 'social_media'),
     pg_temp.mrow(3, 'p1t24-seo', 'seo.p1t24@kigantoglobal.test', 'executor', 'seo'))))),
  'applied ok=2 bad=0', 'D7: the Team Lead loads its home department''s person and a person of the department it leads, each onto a brand with a live line of that department');
select is(
  (select pg_temp.errs(pg_temp.check(pg_temp.uid('tl'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
     pg_temp.mrow(2, 'p1t24-seo', 'jai.test@kigantoglobal.test', 'executor', 'social_media'),
     pg_temp.mrow(3, 'p1t24-mixed', 'jai.test@kigantoglobal.test', 'executor', 'social_media'),
     pg_temp.mrow(4, 'p1t24-agency', 'farhan.test@kigantoglobal.test', 'executor', 'social_media'),
     pg_temp.mrow(5, 'p1t24-agency', 'jai.test@kigantoglobal.test', 'reviewer', 'seo'),
     pg_temp.mrow(6, 'p1t24-agency', 'jai.test@kigantoglobal.test', 'reviewer', ''),
     pg_temp.mrow(7, 'p1t24-agency', 'social2.p1t24@kigantoglobal.test', 'account_manager', 'social_media'),
     pg_temp.mrow(8, 'p1t24-agency', 'isha.test@kigantoglobal.test', 'reviewer', 'social_media'),
     pg_temp.mrow(9, 'p1t24-agency', 'asha.test@kigantoglobal.test', 'observer', 'management'),
     pg_temp.mrow(10, 'p1t24-perf', 'perf.p1t24@kigantoglobal.test', 'executor', 'performance_ads'),
     pg_temp.mrow(11, 'p1t24-studio', 'seo.p1t24@kigantoglobal.test', 'executor', 'seo'))))),
  '2 - you may not add this row: it is outside what your role may write'
  || ' | 3 - you may not add this row: it is outside what your role may write'
  || ' | 4 - you may not add this row: it is outside what your role may write'
  || ' | 5 - you may not add this row: it is outside what your role may write'
  || ' | 6 - you may not add this row: it is outside what your role may write'
  || ' | 7 - you may not add this row: it is outside what your role may write'
  || ' | 8 - you may not add this row: it is outside what your role may write'
  || ' | 9 - you may not add this row: it is outside what your role may write'
  || ' | 10 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands'
  || ' | 11 brand_slug no brand has this slug, or you may not see it; check it against the sheet of brands',
  'D8: the Team Lead is refused its person on a brand whose only live line is of another department it leads, or whose line of its department ended or sits on a cancelled contract; another department''s person; another or no department; the account_manager role; itself; the Founder; brands it cannot see');

-- A read grant never becomes the right to staff (M-1), and nothing outlives it (H-1).
insert into public.access_grants (id, person_id, scope_type, scope_id, reason, granted_by, expires_at)
select 'f2400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'department', d.id,
       'P1T24 fixture: read grant', 'a0000000-0000-4000-8000-000000000002', now() + interval '1 day'
from public.departments d where d.code = 'performance_ads';
select is(
  array[pg_temp.sees('tl'),
        pg_temp.errs(pg_temp.check(pg_temp.uid('tl'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
          pg_temp.mrow(2, 'p1t24-perf', 'perf.p1t24@kigantoglobal.test', 'executor', 'performance_ads')))),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000008', 'a2400000-0000-4000-8000-000000000005', 'performance_ads'),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000009', 'social_media', 'reviewer')],
  array['p1t24-agency,p1t24-mixed,p1t24-perf,p1t24-seo,p1t24-visible', '2 - ' || pg_temp.no_line(), '42501', '42501'],
  'D9: with a read grant on performance ads the Team Lead sees that brand but may not staff it, nor put itself on it');
update public.access_grants set expires_at = now() - interval '1 minute' where id = 'f2400000-0000-4000-8000-000000000001';
select is(
  (select pg_temp.sees('tl') || ' :: written ' || count(*)
   from public.brand_members where brand_id = 'b2400000-0000-4000-8000-000000000008'),
  'p1t24-agency,p1t24-mixed,p1t24-seo,p1t24-visible :: written 0',
  'D10: once the grant expires the brand is gone, and no membership it allowed outlives it');

-- ---- the panel (direct SQL by brand id): the clauses the upload cannot reach (M-2, QA D1) -------------
select is(
  array[pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000004', 'a2400000-0000-4000-8000-000000000003', 'tech'),
        pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000007', 'a2400000-0000-4000-8000-000000000003', 'tech'),
        pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000003', 'a2400000-0000-4000-8000-000000000002', 'studio'),
        pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000003', 'a2400000-0000-4000-8000-000000000005', 'performance_ads'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010', 'social_media'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'social_media'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000003', 'a2400000-0000-4000-8000-000000000002', 'studio'),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000010', 'social_media'),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000010', 'social_media'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000003', 'a2400000-0000-4000-8000-000000000005', 'performance_ads')],
  '{42501,42501,42501,1,42501,42501,42501,42501,42501,1}'::text[],
  'D11: panel inserts by brand id: a Tech person on a brand with only a Studio line, or only ended and cancelled Tech lines; a Studio person on an Agency brand for the Operations Head; a Studio brand, a member-only brand and a Studio person for the DMH; a person on a brand with only another department''s line, or an ended or cancelled one, for the Team Lead: all refused; an Agency person onto an Agency brand by the Operations Head and by the DMH is written');
select is(
  array[pg_temp.run_as(pg_temp.uid('oh'), $q$ update public.brand_members set person_id = 'a2400000-0000-4000-8000-000000000003'
          where brand_id = 'b2400000-0000-4000-8000-000000000004' and person_id = 'a2400000-0000-4000-8000-000000000002' $q$),
        pg_temp.run_as(pg_temp.uid('oh'), $q$ update public.brand_members set brand_id = 'b2400000-0000-4000-8000-000000000007'
          where brand_id = 'b2400000-0000-4000-8000-000000000006' and person_id = 'a2400000-0000-4000-8000-000000000003' $q$),
        pg_temp.run_as(pg_temp.uid('tl'), $q$ update public.brand_members set brand_id = 'b2400000-0000-4000-8000-000000000005'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a2400000-0000-4000-8000-000000000006' $q$),
        pg_temp.run_as(pg_temp.uid('dmh'), $q$ update public.brand_members set brand_id = 'b2400000-0000-4000-8000-000000000004'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('tl'), $q$ update public.brand_members set brand_id = 'b2400000-0000-4000-8000-000000000007'
          where brand_id = 'b2400000-0000-4000-8000-000000000005' and person_id = 'a2400000-0000-4000-8000-000000000004' $q$)],
  '{42501,42501,42501,42501,1}'::text[],
  'D12: panel updates by brand id: a Studio row moved to a Tech person, a Tech row moved to a brand whose Tech lines ended or were cancelled, a social media row moved to an SEO-only brand, an Agency row moved to a Studio brand: refused; an SEO row moved to a brand with a live SEO line is written');

-- ---- never themselves (H-1), never the Founder or the Business Head ------------------------------------
select is(
  array[pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000003', null, 'reviewer'),
        pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', null, 'reviewer'),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'social_media', 'reviewer'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', null, 'observer'),
        pg_temp.ins('dmh', 'b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', null, 'observer'),
        pg_temp.ins('oh', 'b2400000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', null, 'observer'),
        pg_temp.ins('tl', 'b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'social_media', 'observer')],
  '{42501,42501,42501,42501,42501,42501,42501}'::text[],
  'D13: in the panel the DMH, the Operations Head and the Team Lead cannot put themselves on a brand in their area, nor the Founder or the Business Head');
-- Self rows written by the Founder (fixture, as postgres): only can_edit_brand writers end them.
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select v.b::uuid, v.p::uuid, 'reviewer', (select id from public.departments where code = v.d), current_date
from (values ('b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', null),
             ('b2400000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', null),
             ('b2400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'social_media')) v(b, p, d);
select is(
  array(select u.who || ' ' || pg_temp.run_as(u.id, format(
          'update public.brand_members set to_date = current_date where person_id = %L and role_on_brand = ''reviewer''', u.id))
        from users u where u.who in ('dmh', 'oh', 'tl') order by u.n)
  || pg_temp.run_as(pg_temp.uid('bh'), $q$ update public.brand_members set to_date = current_date
       where role_on_brand = 'reviewer' and brand_id in ('b2400000-0000-4000-8000-000000000003', 'b2400000-0000-4000-8000-000000000004')
         and person_id in ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000009') $q$),
  '{"dmh 0","oh 0","tl 0",3}'::text[],
  'D14: a self row (written by the Founder) is ended by neither the DMH, the Operations Head nor the Team Lead; the Business Head ends all three');

-- QA D2: can_edit_brand is asked first, so a blank person says "is required" again.
select is(
  array[pg_temp.errs(pg_temp.check(pg_temp.uid('bh'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
          pg_temp.mrow(2, 'p1t24-visible', '', 'executor', 'social_media')))),
        pg_temp.errs(pg_temp.check(pg_temp.uid('am'), 'brand_members', pg_temp.hd('members'), jsonb_build_array(
          pg_temp.mrow(2, 'sample-skincare', '', 'executor', 'social_media'))))],
  array['2 person_work_email is required', '2 person_work_email is required'],
  'D15: a blank person_work_email from the Business Head or the brand''s AM says "is required" (QA D2)');

select is(pg_temp.area_rows(),
  'p1t24-agency chitra.test@kigantoglobal.test - fixture'
  || ' | p1t24-agency isha.test@kigantoglobal.test social_media fixture'
  || ' | p1t24-agency jai.test@kigantoglobal.test social_media dmh'
  || ' | p1t24-agency social2.p1t24@kigantoglobal.test social_media tl'
  || ' | p1t24-mixed studio.p1t24@kigantoglobal.test studio oh'
  || ' | p1t24-seo seo.p1t24@kigantoglobal.test seo tl'
  || ' | p1t24-studio dev.test@kigantoglobal.test - fixture'
  || ' | p1t24-studio studio.p1t24@kigantoglobal.test studio oh'
  || ' | p1t24-tech tech.p1t24@kigantoglobal.test tech oh',
  'D16: exactly the in-area rows of D1, D5 and D7 were written, each in its uploader''s name (plus the D14 fixtures); every refusal wrote nothing');

-- In the panel: end an assignment, move one, add one out of area, delete.
select is(
  array[pg_temp.run_as(pg_temp.uid('tl'), $q$ update public.brand_members set to_date = current_date
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('dmh'), $q$ update public.brand_members set to_date = current_date
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('oh'), $q$ update public.brand_members set to_date = current_date
          where brand_id = 'b2400000-0000-4000-8000-000000000004' $q$),
        pg_temp.run_as(pg_temp.uid('tl'), $q$ update public.brand_members set to_date = current_date
          where brand_id = 'b2400000-0000-4000-8000-000000000004' $q$),
        pg_temp.run_as(pg_temp.uid('oh'), $q$ update public.brand_members set to_date = current_date
          where brand_id = 'b2400000-0000-4000-8000-000000000003' $q$)],
  '{1,1,1,0,4}'::text[],
  'D17: in the panel the TL, the DMH and the Operations Head end an assignment in their area (to_date), the Operations Head of the Agency too; not one outside it, nor their own');
select is(
  array[pg_temp.run_as(pg_temp.uid('tl'), $q$ update public.brand_members set brand_id = 'b2400000-0000-4000-8000-000000000005'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('dmh'), $q$ update public.brand_members set person_id = 'a0000000-0000-4000-8000-000000000006'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('dmh'), $q$ update public.brand_members set role_on_brand = 'account_manager'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('dmh'), $q$ update public.brand_members set person_id = 'a0000000-0000-4000-8000-000000000003'
          where brand_id = 'b2400000-0000-4000-8000-000000000003' and person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
        pg_temp.run_as(pg_temp.uid('tl'), $q$ delete from public.brand_members where brand_id = 'b2400000-0000-4000-8000-000000000003' $q$)],
  '{42501,42501,42501,42501,42501}'::text[],
  'D18: in the panel an assignment cannot be moved onto a brand or person outside the area, made account_manager, or moved onto oneself; nothing is deleted (no delete policy, no delete grant)');
select is(
  array(select u.who || ' ' || pg_temp.run_as(u.id, $q$ update public.brands set name = name || ' x' where slug in ('p1t24-agency', 'p1t24-studio') $q$)
               || ' ' || pg_temp.run_as(u.id, $q$ insert into public.brands (slug, name, kind, status) values ('p1t24-new-x', 'X', 'client', 'onboarding') $q$)
        from users u where u.who in ('dmh', 'oh', 'tl') order by u.n),
  '{"dmh 0 42501","oh 0 42501","tl 0 42501"}'::text[],
  'D19: brands writes are not widened: the DMH, the Operations Head and the Team Lead edit and create no brand');
select is(
  array(select u.who || ' ' || pg_temp.run_as(u.id, $q$ update public.brands set name = name || ' x', account_manager_id = 'a0000000-0000-4000-8000-000000000008'
                                                         where slug = 'p1t24-agency' $q$)
               || ' ' || pg_temp.run_as(u.id, $q$ update public.brand_members set to_date = current_date where brand_id = 'b2400000-0000-4000-8000-000000000004' $q$)
               || ' ' || pg_temp.run_as(u.id, $q$ insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
                                                   values ('b2400000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000006', 'account_manager', current_date) $q$)
        from users u where u.who in ('founder', 'bh') order by u.n),
  '{"founder 1 2 1","bh 1 2 1"}'::text[],
  'D20: the Founder and the Business Head keep full rights: edit a brand and reassign its AM, end and add any assignment');
select is(
  array(select p.oid::regprocedure::text || ' definer=' || p.prosecdef || ' path=' || coalesce(array_to_string(p.proconfig, ','), '-')
               || ' anon=' || has_function_privilege('anon', p.oid, 'EXECUTE')
               || ' authenticated=' || has_function_privilege('authenticated', p.oid, 'EXECUTE')
        from pg_proc p
        where p.oid in ('public.can_edit_brand_members(uuid,uuid,uuid,public.member_role)'::regprocedure,
                        'private.brand_member_scope()'::regprocedure, 'private.brand_member_line_in_scope(uuid)'::regprocedure,
                        'private.brand_members_scope_message()'::regprocedure)
        order by 1)
  || array(select tgname::text || ' ' || tgtype || ' ' || tgfoid::regproc::text from pg_trigger
           where tgrelid = 'public.brand_members'::regclass and not tgisinternal and tgname not like 'audit%' and tgname <> '_stamp_actor' order by 1),
  array['can_edit_brand_members(uuid,uuid,uuid,member_role) definer=true path=search_path=public, pg_temp anon=false authenticated=true',
        'private.brand_member_line_in_scope(uuid) definer=true path=search_path=public, pg_temp anon=false authenticated=true',
        'private.brand_member_scope() definer=true path=search_path=public, pg_temp anon=false authenticated=false',
        'private.brand_members_scope_message() definer=false path=search_path=public, pg_temp anon=false authenticated=false',
        'brand_members_scope_message 23 private.brand_members_scope_message',
        'import_twice 5 private.import_twice',  -- only while a file of members is loaded (P5 go-live)
        'last_day_stays_past 19 private.last_day_stays_past',
        'onboarding_follows 21 private.onboarding_records_changed',
        'zz_live_mark 28 private.live_mark'],  -- alerts at once and live pages (Q-49)
  'D21: the helpers: definer with a fixed search_path, anon runs none; the scope itself only inside them; the message trigger is an invoker BEFORE INSERT OR UPDATE row trigger');
select is(
  array(select policyname || ' ' || cmd || ' ' || coalesce(qual, '-') || ' / ' || coalesce(with_check, '-')
        from pg_policies where schemaname = 'public' and tablename = 'brand_members' order by policyname),
  array['brand_members_insert INSERT - / ( SELECT can_edit_brand_members(brand_members.brand_id, brand_members.person_id, brand_members.department_id, brand_members.role_on_brand) AS can_edit_brand_members)',
        'brand_members_select SELECT (brand_id IN ( SELECT private.visible_brands() AS visible_brands)) / -',
        'brand_members_update UPDATE ( SELECT can_edit_brand_members(brand_members.brand_id, brand_members.person_id, brand_members.department_id, brand_members.role_on_brand) AS can_edit_brand_members) / ( SELECT can_edit_brand_members(brand_members.brand_id, brand_members.person_id, brand_members.department_id, brand_members.role_on_brand) AS can_edit_brand_members)'],
  'D22: brand_members: the insert and update policies use can_edit_brand_members; select unchanged; no delete policy');

select * from finish();
rollback;
