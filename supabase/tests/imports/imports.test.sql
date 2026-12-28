-- P1-T18: CSV imports (supabase/migrations/*_18_imports.sql; BUILD_PLAN P1-T18).
--   A  shape: invoker functions, pinned search_path, grants, the bookkeeping trigger
--   B  bookkeeping (P1-T04 security R2-L3): signed-in callers never write status, rows_*, errors or
--      applied_at; they only cancel an import that is not applied; the service role writes them
--   C  import_start: the sheet rule of imports_insert (docs/04 §3), the per-person rate limit
--   D  import_rows on people.csv as HR: one bad row writes nothing; a fixed file applies; roles beyond
--      employee, sales_exec and talent and managers outside H-1 are refused for their row (P1-T03/P1-T04
--      guards, as the uploader)
--   E  conversions: rupees to paise exactly, dates, IST times, lists, enums, numbers
--   F  references resolve among visible rows only, with one message for hidden and missing rows
--   G  direct RPC calls: someone else's, closed or no-longer-allowed imports; signed out
--   H  round 2: pii columns (QA D-1), Finance on people_costs, the run budget however import_rows is
--      reached (security L-1), the outcome recorded in the run's transaction (L-2), the checked file
--      (file_sha256), the functions that may write imports (I-4), and QA's test gaps (S02-S04, S10,
--      S15, S24)
--   L  P1-T07 (security L-3): list cells capped at 100 items and built in one pass; a body over 4 MiB
--      refused before any work; a run cancelled by the statement timeout recorded failed, not repeatable
-- Fixtures are fictional and live in this rolled-back transaction. Users: the 14 seeded people.
begin;
select plan(102);

-- ---- sign-in (the harness of 24_security_r2 and 26_security_r3) ----------------------------------------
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
-- check_apply: a fresh upload checked, then applied with the same file, as that person:
-- {"id", "check": <check answer>, "apply": <apply answer>}.
create function pg_temp.check_apply(p uuid, sheet text, headers text[], rows jsonb) returns jsonb language plpgsql as $$
declare
  v_id uuid := pg_temp.fresh(p, sheet);
  v_check jsonb := pg_temp.rows(p, v_id, headers, rows, false);
begin
  return jsonb_build_object('id', v_id, 'check', v_check, 'apply', pg_temp.rows(p, v_id, headers, rows, true));
end $$;
create function pg_temp.r(n int, vals text[]) returns jsonb language sql as $$
  select jsonb_build_object('row', n, 'values', to_jsonb(vals));
$$;

create function pg_temp.as_service(q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  execute 'set local role service_role';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  return res;
end $$;

-- keep_as: the statement as that person, kept; answers the row count or the SQLSTATE.
create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- people.csv columns used below, and two good rows (fictional people at @kigantoglobal.test)
create temp table h (k text primary key, v text[]) on commit drop;
insert into h values ('people', '{work_email,full_name,role,unit_code,department_code,manager_work_email,joined_on,working_days,daily_update_required,capacity_points_per_week}');
create function pg_temp.person(n int, email text, role text default 'employee',
                               manager text default 'isha.test@kigantoglobal.test', joined text default '2026-12-01')
  returns jsonb language sql as $$
  select pg_temp.r(n, array[email, 'P1T18 ' || n, role, 'agency', 'social_media', manager, joined, '1;2;3;4;5', 'true', '20']);
$$;
create function pg_temp.people_written() returns bigint language sql as $$
  select count(*) from public.people where work_email::text like 'p1t18.%';
$$;

-- =====================================================================================================
-- A. shape
-- =====================================================================================================
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in ('public.import_start(text,text)'::regprocedure, 'public.import_rows(uuid,text[],jsonb,boolean)'::regprocedure,
                     'private.import_columns(regclass,text[])'::regprocedure, 'private.import_cell(text,regtype,int,boolean)'::regprocedure,
                     'private.import_ref(regclass,text,text,boolean,text)'::regprocedure, 'private.import_nk(regclass)'::regprocedure,
                     'private.imports_bookkeeping()'::regprocedure, 'public.import_sheets()'::regprocedure)
       and not (p.proconfig && array['search_path=public, pg_temp', 'search_path=public, extensions, pg_temp']) $$,
  'A1: every P1-T18 function has a fixed search_path');
select is(
  array(select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
          and (p.proname like 'import\_%' or p.proname = 'imports_bookkeeping') and p.prosecdef order by 1),
  array['import_start(text,text)', 'private.import_is_file(uuid,text)', 'private.import_record(uuid,import_status,import_status,integer,integer,integer,jsonb,text)', 'private.import_seen_before(uuid,text,text)', 'private.import_twice()'],
  'A1b: only import_start (creates imports), import_record (bookkeeping), the two that compare the hash nobody reads and the trigger import_twice are definer; import_rows, which writes target rows, is invoker');
select is((select array_to_string(proconfig, ' | ') from pg_proc where oid = 'public.import_rows(uuid,text[],jsonb,boolean)'::regprocedure),
  'search_path=public, pg_temp',
  'A2 (P1-T07, security I-6): import_rows sets only its search_path; no statement_timeout of its own (the caller''s 8 s applies, since the timer starts with the statement)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
       and (p.proname like 'import\_%' or p.proname = 'imports_bookkeeping')
       and (has_function_privilege('anon', p.oid, 'EXECUTE')
            or (p.proname not in ('imports_bookkeeping', 'import_twice')) <> has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'A3: anon executes none; authenticated executes the import functions (invoker) but not the two trigger functions');
select is(
  array(select tg.tgname::text || ' ' || tg.tgtype || ' ' || pr.oid::regprocedure::text
        from pg_trigger tg join pg_proc pr on pr.oid = tg.tgfoid
        where tg.tgrelid = 'public.imports'::regclass and not tg.tgisinternal and tg.tgname = 'imports_bookkeeping'),
  array['imports_bookkeeping 19 private.imports_bookkeeping()'],
  'A4: imports_bookkeeping is a BEFORE UPDATE row trigger (no signed-in insert reaches imports: imports_insert is false)');
select is(public.import_sheets(),
  '{business_units,departments,allowed_email_domains,holidays,sectors,studio_categories,people,people_private,people_costs,delegations,services,brands,brand_contacts,brand_members,brand_links,contracts,contract_services,sows,sow_items,opportunities,calls,growth_plans,proposals,invoices,payments,projects,milestones,tasks,task_templates,ad_accounts,social_accounts,seo_sites,seo_keywords,creators,studio_items,competitors,kpi_targets,requisitions,qc_templates,client_issues,content_items}'::text[],
  'A5: the 41 templates of templates/import in load order');
select is_empty(
  $$ select s from unnest(public.import_sheets()) s where to_regclass('public.' || s) is null $$,
  'A6: every template is a table');

-- =====================================================================================================
-- B. bookkeeping (R2-L3)
-- =====================================================================================================
insert into public.imports (id, sheet, file_name, status, rows_total, rows_ok, rows_error, applied_at, created_by) values
  ('18000000-0000-4000-8000-000000000001', 'invoices', 'invoices.csv', 'validating', null, null, null, null, 'a0000000-0000-4000-8000-000000000013'),
  ('18000000-0000-4000-8000-000000000002', 'payments', 'payments.csv', 'ready', 1, 1, 0, null, 'a0000000-0000-4000-8000-000000000013'),
  ('18000000-0000-4000-8000-000000000003', 'invoices', 'invoices.csv', 'applied', 1, 1, 0, now(), 'a0000000-0000-4000-8000-000000000013'),
  ('18000000-0000-4000-8000-000000000004', 'payments', 'payments.csv', 'failed', 1, 0, 1, null, 'a0000000-0000-4000-8000-000000000013');

select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ insert into public.imports (sheet, file_name, status, applied_at) values ('invoices', 'x.csv', 'applied', now()) $q$),
  '42501', 'B1: Finance cannot insert an import as applied');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ insert into public.imports (sheet, file_name, rows_ok, rows_error, errors) values ('invoices', 'x.csv', 999, 0, '[]') $q$),
  '42501', 'B2: Finance cannot insert an import with counts or errors');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ insert into public.imports (sheet, file_name) values ('invoices', 'x.csv') $q$),
  '42501', 'B3: Finance cannot insert an import even with the defaults (import_start is the only way in)');
select is(
  array[pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ insert into public.imports (sheet, file_name, status) values ('invoices', 'x.csv', 'ready') $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ insert into public.imports (sheet, file_name, errors) values ('invoices', 'x.csv', '[]') $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ insert into public.imports (sheet, file_name, applied_at) values ('invoices', 'x.csv', now()) $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ insert into public.imports (sheet, file_name, file_sha256) values ('invoices', 'x.csv', 'x') $q$)],
  '{42501,42501,42501,42501}'::text[],
  'B3b: a forged status, errors, applied_at or file_sha256 alone on insert is refused (QA S02-S04)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ update public.imports set status = 'ready' where id = '18000000-0000-4000-8000-000000000001' $q$),
  '42501', 'B4: Finance cannot mark its upload ready');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ update public.imports set status = 'applied', applied_at = now(), rows_ok = 999, rows_error = 0, errors = null
        where id = '18000000-0000-4000-8000-000000000002' $q$),
  '42501', 'B5: Finance cannot mark its ready upload applied with forged counts (the R2-L3 probe)');
select is(
  array[pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set rows_ok = 999 where id = '18000000-0000-4000-8000-000000000002' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set errors = '[]' where id = '18000000-0000-4000-8000-000000000004' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set applied_at = now() where id = '18000000-0000-4000-8000-000000000001' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set file_name = 'y.csv' where id = '18000000-0000-4000-8000-000000000001' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set status = 'validating' where id = '18000000-0000-4000-8000-000000000004' $q$)],
  '{42501,42501,42501,42501,42501}'::text[],
  'B6: rows_ok, errors, applied_at, file_name and a failed -> validating reset are refused one by one');
select is(
  array[pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set status = 'cancelled' where id = '18000000-0000-4000-8000-000000000001' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set status = 'cancelled' where id = '18000000-0000-4000-8000-000000000002' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set status = 'cancelled' where id = '18000000-0000-4000-8000-000000000004' $q$),
        pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.imports set status = 'cancelled' where id = '18000000-0000-4000-8000-000000000003' $q$)],
  '{1,1,1,42501}'::text[],
  'B7: the uploader cancels a validating, ready or failed import, never an applied one');
select is(pg_temp.as_service($q$ update public.imports set status = 'ready', rows_total = 2, rows_ok = 2, rows_error = 0, errors = null
                               where id = '18000000-0000-4000-8000-000000000001' $q$),
  '1', 'B8: the service role (the import function) writes the bookkeeping');
select is((select status::text || ' ' || rows_ok from public.imports where id = '18000000-0000-4000-8000-000000000001'),
  'ready 2', 'B9: and it is stored');

-- =====================================================================================================
-- C. import_start
-- =====================================================================================================
create temp table answers (k text primary key, v jsonb) on commit drop;
insert into answers select 'hr_people', pg_temp.start('a0000000-0000-4000-8000-000000000011', 'people');
select ok((select v ->> 'ok' = 'true' and (v ->> 'import_id') is not null from answers where k = 'hr_people'),
  'C1: HR records a people.csv upload');
select is((select status::text || ' ' || created_by::text || ' ' || coalesce(rows_total::text, '-')
           from public.imports where id = (select (v ->> 'import_id')::uuid from answers where k = 'hr_people')),
  'validating a0000000-0000-4000-8000-000000000011 -', 'C2: as validating, in HR''s name, with no counts');
select is(
  (select string_agg(u.who || ' ' || coalesce(pg_temp.call_as(u.id, $q$ select public.import_start('people', 'people.csv') $q$) ->> 'reason', 'ok'), ' | ' order by u.n)
   from users u),
  'founder ok | bh ok | dmh sheet_not_allowed | oh sheet_not_allowed | hos sheet_not_allowed | exec sheet_not_allowed | ops sheet_not_allowed | am sheet_not_allowed | tl sheet_not_allowed | emp sheet_not_allowed | hr ok | talent sheet_not_allowed | fin sheet_not_allowed | admin ok',
  'C3: people.csv: HR and the Portal Admin only (docs/04 §3) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(
  array[pg_temp.start('a0000000-0000-4000-8000-000000000013', 'invoices') ->> 'ok',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments') ->> 'ok',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'people_costs') ->> 'ok',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'people') ->> 'reason'],
  '{true,true,true,sheet_not_allowed}'::text[],
  'C4: Finance loads invoices, payments and people_costs (round 2: the spec''s imp @finance sheet), never people');
select is((select count(*)::int from public.imports where created_by = 'a0000000-0000-4000-8000-000000000013' and sheet = 'people'),
  0, 'C5: a refused sheet leaves no imports row');
select is(
  array[pg_temp.start('a0000000-0000-4000-8000-000000000014', 'audit_log') ->> 'reason',
        pg_temp.start('a0000000-0000-4000-8000-000000000014', 'imports') ->> 'reason',
        pg_temp.call_as('a0000000-0000-4000-8000-000000000014', $q$ select public.import_start('brands', '  ') $q$) ->> 'reason'],
  '{unknown_sheet,unknown_sheet,bad_file_name}'::text[],
  'C6: only the 41 templates, with a file name');
-- rate limit: the Talent person may load nothing, so use the Portal Admin (one upload so far, C3)
do $$ begin for i in 1 .. 10 loop perform pg_temp.start('a0000000-0000-4000-8000-000000000014', 'brands'); end loop; end $$;
select is(pg_temp.start('a0000000-0000-4000-8000-000000000014', 'brands') ->> 'ok', 'true',
  'C7: the 12th upload in 10 minutes is accepted');
insert into answers select 'limited', pg_temp.start('a0000000-0000-4000-8000-000000000014', 'brands');
select ok((select v ->> 'reason' = 'rate_limited' and (v ->> 'limit')::int = 12 and (v ->> 'window_seconds')::int = 600
                  and (v ->> 'retry_after_seconds')::int between 1 and 600 from answers where k = 'limited'),
  'C8: the 13th is refused: rate_limited, with the limit, the window and when to retry');
select is((select count(*)::int from public.imports where created_by = 'a0000000-0000-4000-8000-000000000014'),
  12, 'C9: and leaves no row');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.imports set status = 'cancelled', created_at = '2000-01-01' where created_by = public.current_person_id() $q$),
  '12', 'C10: the Portal Admin cancels its 12 uploads and tries to backdate them');
select is(pg_temp.start('a0000000-0000-4000-8000-000000000014', 'brands') ->> 'reason',
  'rate_limited', 'C11: cancelled or "backdated" uploads still count (created_at keeps the database''s stamp)');
select is(pg_temp.call_as('a0000000-0000-4000-8000-000000000011', $q$ select public.import_start('people', 'people.csv') $q$) ->> 'ok',
  'true', 'C12: the limit is per person: HR is not limited by the Portal Admin''s uploads');

-- =====================================================================================================
-- D. people.csv as HR
-- =====================================================================================================
insert into answers select 'hr_id', to_jsonb((select v ->> 'import_id' from answers where k = 'hr_people'));
create function pg_temp.hr_import() returns uuid language sql as $$ select (v #>> '{}')::uuid from answers where k = 'hr_id' $$;
-- hr_rows: HR runs people.csv on a fresh upload. A check checks it. An apply runs on an upload whose
-- check passed earlier with this same file (set up as postgres): the rights or the data have changed
-- since, so this is what the apply's own re-check of every row decides.
create function pg_temp.hr_rows(p_rows jsonb, apply boolean) returns jsonb language plpgsql as $$
declare
  v_id uuid := pg_temp.fresh('a0000000-0000-4000-8000-000000000011', 'people');
  v_h text[] := (select v from h where k = 'people');
begin
  if apply then
    update public.imports set status = 'ready', rows_total = jsonb_array_length(p_rows), rows_ok = jsonb_array_length(p_rows),
                              rows_error = 0, errors = '[]', file_sha256 = private.import_file_hash(v_h, p_rows)
    where id = v_id;
  end if;
  return pg_temp.rows('a0000000-0000-4000-8000-000000000011', v_id, v_h, p_rows, apply);
end $$;

insert into answers select 'good', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                    pg_temp.person(3, 'p1t18.two@kigantoglobal.test')), false);
select is((select v - 'errors' from answers where k = 'good'),
  '{"ok": true, "applied": false, "status": "ready", "rows_total": 2, "rows_ok": 2, "rows_error": 0}'::jsonb,
  'D1: a good file checks clean, and the check records it ready');
select is(pg_temp.people_written(), 0::bigint, 'D2: and a check writes nothing');

insert into answers select 'bad', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                   pg_temp.person(3, 'p1t18.two@kigantoglobal.test', joined => '01/12/2026')), false);
select is((select v from answers where k = 'bad'),
  '{"ok": false, "applied": false, "status": "failed", "rows_total": 2, "rows_ok": 1, "rows_error": 1,
    "errors": [{"row": 3, "column": "joined_on", "message": "must be a date as YYYY-MM-DD, the year first, e.g. 2026-12-31"}]}'::jsonb,
  'D3: one bad row: its row and column, the good row counted');
insert into answers select 'bad_apply', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                         pg_temp.person(3, 'p1t18.two@kigantoglobal.test', joined => '01/12/2026')), true);
select is((select (v ->> 'applied') || ' ' || (v ->> 'rows_error') from answers where k = 'bad_apply'), 'false 1',
  'D4: applying the file with the bad row is refused');
select is(pg_temp.people_written(), 0::bigint, 'D5: and writes nothing, not even the good row');

-- roles beyond employee, sales_exec and talent; managers outside H-1 (guard_people, as HR)
insert into answers select 'role', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.three@kigantoglobal.test', 'team_lead'),
                                                                    pg_temp.person(3, 'p1t18.four@kigantoglobal.test')), true);
select is((select jsonb_build_object('applied', v -> 'applied', 'row', v #> '{errors,0,row}', 'column', v #> '{errors,0,column}') from answers where k = 'role'),
  '{"applied": false, "row": 2, "column": "role"}'::jsonb, 'D6: HR cannot import a Team Lead: refused for that row, on role');
select matches((select v #>> '{errors,0,message}' from answers where k = 'role'), '^needs the Founder or the Business Head$',
  'D7: with guard_people''s own reason');
select is(
  array(select coalesce(pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.five@kigantoglobal.test', r)), false) #>> '{errors,0,column}', 'ok')
        from unnest(array['employee', 'sales_exec', 'talent', 'account_manager', 'founder', 'business_head', 'portal_admin', 'finance', 'hr']) r),
  '{ok,ok,ok,role,role,role,role,role,role}'::text[],
  'D8: HR imports employee, sales_exec and talent only');
insert into answers select 'mgr', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.six@kigantoglobal.test', manager => 'lokesh.test@kigantoglobal.test')), true);
select is((select jsonb_build_object('applied', v -> 'applied', 'row', v #> '{errors,0,row}', 'column', v #> '{errors,0,column}') from answers where k = 'mgr'),
  '{"applied": false, "row": 2, "column": "manager_work_email"}'::jsonb,
  'D9: a manager below HR (Talent reports to HR) is refused for that row, on manager_work_email');
select matches((select v #>> '{errors,0,message}' from answers where k = 'mgr'), '^the manager must work here and be the Founder', 'D10: with guard_people''s H-1 reason, in words');
select is(
  array(select coalesce(pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.seven@kigantoglobal.test', manager => m)), false) #>> '{errors,0,column}', 'ok')
        from unnest(array['isha.test@kigantoglobal.test', 'chitra.test@kigantoglobal.test', 'kavya.test@kigantoglobal.test',
                          'lokesh.test@kigantoglobal.test', 'jai.test@kigantoglobal.test', 'harish.test@kigantoglobal.test']) m),
  '{ok,ok,manager_work_email,manager_work_email,manager_work_email,manager_work_email}'::text[],
  'D11: managers: a Team Lead or the DMH yes; HR itself, HR''s report, an employee or an AM (no managing post) no');
select is(pg_temp.people_written(), 0::bigint, 'D12: none of the refused files wrote anything');

-- the fixed file applies, in one transaction, as HR
insert into answers select 'fixed', pg_temp.check_apply('a0000000-0000-4000-8000-000000000011', 'people', (select v from h where k = 'people'),
                                                         jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                           pg_temp.person(3, 'p1t18.two@kigantoglobal.test')));
select is((select array[v -> 'check' ->> 'status', (v -> 'apply')::text] from answers where k = 'fixed'),
  array['ready', '{"ok": true, "errors": [], "status": "applied", "applied": true, "rows_ok": 2, "rows_error": 0, "rows_total": 2}'],
  'D13: the fixed file is checked, then applied');
select is(
  array(select p.work_email::text || ' ' || p.role || ' ' || u.code || ' ' || d.code || ' ' || m.work_email::text || ' ' || p.joined_on
               || ' ' || p.working_days::text || ' ' || p.created_by::text
        from public.people p join public.business_units u on u.id = p.unit_id join public.departments d on d.id = p.department_id
        join public.people m on m.id = p.manager_id
        where p.work_email::text like 'p1t18.%' order by 1),
  array['p1t18.one@kigantoglobal.test employee agency social_media isha.test@kigantoglobal.test 2026-12-01 {1,2,3,4,5} a0000000-0000-4000-8000-000000000011',
        'p1t18.two@kigantoglobal.test employee agency social_media isha.test@kigantoglobal.test 2026-12-01 {1,2,3,4,5} a0000000-0000-4000-8000-000000000011'],
  'D14: both people are written as HR, with codes and emails resolved to ids and the list converted');
select is((select status::text || ' ' || rows_total || ' ' || rows_ok || ' ' || rows_error || ' ' || errors::text || ' '
                  || (applied_at = now())::text || ' ' || (file_sha256 = private.import_file_hash((select v from h where k = 'people'),
                       jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'), pg_temp.person(3, 'p1t18.two@kigantoglobal.test'))))::text
           from public.imports where id = (select (v ->> 'id')::uuid from answers where k = 'fixed')),
  'applied 2 2 0 [] true true',
  'D15: the apply recorded applied, its counts and applied_at in its own transaction (security L-2), with the checked file''s hash');
insert into answers select 'again', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test')), false);
select is((select v -> 'errors' from answers where k = 'again'),
  '[{"row": 2, "column": "work_email", "message": "already exists: another row has the same work_email"}]'::jsonb,
  'D16: the same person again: refused on work_email');
select is(pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.eight@kigantoglobal.test'), pg_temp.person(5, 'P1T18.Eight@kigantoglobal.test')), false) -> 'errors',
  '[{"row": 5, "column": "work_email", "message": "already exists: another row has the same work_email"}]'::jsonb,
  'D17: a duplicate inside the file (citext, any case) is refused on the second row');

-- headers and cells
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', pg_temp.fresh('a0000000-0000-4000-8000-000000000011', 'people'),
                       '{work_email,password,auth_user_id,created_by,id,role,role,manager_work_email,manager_id}',
                       jsonb_build_array(pg_temp.r(2, '{a,b,c,d,e,f,g,h,i}')), false) -> 'errors',
  '[{"row": 1, "column": "password", "message": "is not a column of this sheet"},
    {"row": 1, "column": "auth_user_id", "message": "is set by the system"},
    {"row": 1, "column": "created_by", "message": "is set by the system"},
    {"row": 1, "column": "id", "message": "is set by the system"},
    {"row": 1, "column": "role", "message": "appears twice in the header"},
    {"row": 1, "column": "manager_id", "message": "fills the same column as another header"}]'::jsonb,
  'D18: unknown, system-filled and duplicate headers are refused on row 1, even in a direct call');
select is(pg_temp.hr_rows(jsonb_build_array(
    pg_temp.r(2, '{p1t18.nine@kigantoglobal.test,Nine,boss,nowhere,social_media,nobody@kigantoglobal.test,2026-02-30,1;x,maybe,twenty}'),
    pg_temp.r(3, '{p1t18.ten@kigantoglobal.test,Ten,employee,agency,social_media,isha.test@kigantoglobal.test,2026-12-01,1,true,20,extra}'),
    pg_temp.r(4, '{p1t18.eleven@kigantoglobal.test,"",employee,agency}')), false) -> 'errors',
  '[{"row": 2, "column": "role", "message": "must be one of: founder, business_head, digital_marketing_head, operations_head, sales_head, sales_exec, sales_ops, account_manager, team_lead, employee, hr, talent, finance, portal_admin"},
    {"row": 2, "column": "unit_code", "message": "is not one of the codes there are: agency, ai_studio, management, shared, studio, tech"},
    {"row": 2, "column": "manager_work_email", "message": "no person has this work email, or you may not see them; check the spelling"},
    {"row": 2, "column": "joined_on", "message": "is not a real date: that month has no such day (YYYY-MM-DD)"},
    {"row": 2, "column": "working_days", "message": "list item \"x\" must be a whole number, e.g. 15 (digits only)"},
    {"row": 2, "column": "daily_update_required", "message": "must be true or false"},
    {"row": 2, "column": "capacity_points_per_week", "message": "must be a whole number, e.g. 15 (digits only)"},
    {"row": 3, "column": null, "message": "the row has 11 values; the header has 10 columns"},
    {"row": 4, "column": "full_name", "message": "is required"}]'::jsonb,
  'D19: every problem of every row, each with its row and column');
select is(
  (select v -> 'errors' -> 500 from (select pg_temp.hr_rows(
     (select jsonb_agg(pg_temp.person(n, 'p1t18.bulk' || n || '@kigantoglobal.test', joined => 'x')) from generate_series(2, 601) n), false) v) x),
  '{"row": null, "column": null, "message": "100 more problems are not listed"}'::jsonb,
  'D20: 600 bad rows: 500 problems are listed, then how many more');
select is(pg_temp.hr_rows((select jsonb_agg(pg_temp.person(n, 'x' || n)) from generate_series(2, 2002) n), false) ->> 'reason',
  'too_many_rows', 'D21: more than 2000 rows is refused');

-- =====================================================================================================
-- E. conversions
-- =====================================================================================================
select is(
  array[private.import_cell('35000', 'bigint', -1, true), private.import_cell('35000.50', 'bigint', -1, true),
        private.import_cell('0.1', 'bigint', -1, true), private.import_cell('0.07', 'bigint', -1, true),
        private.import_cell('9999999999999.99', 'bigint', -1, true), private.import_cell('0.29', 'bigint', -1, true),
        private.import_cell('1.15', 'bigint', -1, true)],
  array['3500000', '3500050', '10', '7', '999999999999999', '29', '115']::jsonb[],
  'E1: rupees to paise exactly: 35000, 35000.50, 0.1, 0.07, the largest 13-digit amount, and 0.29 and 1.15, which float arithmetic gets wrong (QA S10)');
create function pg_temp.cell_error(t text, typ regtype, typmod int, money boolean) returns text language plpgsql as $$
begin
  perform private.import_cell(t, typ, typmod, money);
  return 'ok';
exception when sqlstate '22023' then
  return sqlerrm;
end $$;
select is(
  array(select pg_temp.cell_error(x, 'bigint', -1, true) from unnest(array['35000.505', '1e5', '-5', '35,000', '₹500', '12345678901234', '0x10']) x),
  array_fill('must be rupees, e.g. 35000 or 35000.50 (digits, at most two decimals, no commas, signs or symbols)'::text, array[7]),
  'E2: sub-paise, exponents, signs, commas, symbols, 14 digits and hex are refused, never rounded');
select is(
  array[((private.import_cell('2026-12-23 10:30', 'timestamptz', -1, false) #>> '{}')::timestamptz = timestamptz '2026-12-23 05:00:00+00')::text,
        private.import_cell('2026-12-23', 'date', -1, false) #>> '{}',
        private.import_cell('TRUE', 'boolean', -1, false) #>> '{}',
        private.import_cell('a; b ;;c', 'text[]', -1, false)::text,
        private.import_cell('{"reel": 500000}', 'jsonb', -1, false)::text,
        private.import_cell('18.5', 'numeric', (select atttypmod from pg_attribute where attrelid = 'public.contracts'::regclass and attname = 'gst_rate'), false)::text],
  array['true', '2026-12-23', 'true', '["a", "b", "c"]', '{"reel": 500000}', '18.50'],
  'E3: times are IST (10:30 IST is 05:00 UTC), dates, yes/no, lists split on ;, JSON, numbers');
select is(
  array[pg_temp.cell_error('18.005', 'numeric', (select atttypmod from pg_attribute where attrelid = 'public.contracts'::regclass and attname = 'gst_rate'), false),
        pg_temp.cell_error('1000', 'numeric', (select atttypmod from pg_attribute where attrelid = 'public.contracts'::regclass and attname = 'gst_rate'), false),
        pg_temp.cell_error('2026-12-23T10:30', 'timestamptz', -1, false),
        pg_temp.cell_error('99999999999', 'integer', -1, false),
        pg_temp.cell_error('{bad', 'jsonb', -1, false)],
  array['takes at most 2 decimal places', 'is too large', 'must be a date and time in IST as YYYY-MM-DD HH:MM', 'is too large', 'must be valid JSON'],
  'E4: extra decimals are refused (not rounded), overflow and malformed values too');
select is(array(select pg_temp.cell_error(x, 'boolean', -1, false) from unnest(array['yes', 'no', 'y', '1', '0']) x),
  array_fill('must be true or false'::text, array[5]),
  'E7: a boolean is true or false only: yes, no, y, 1 and 0 are refused, never read as false (QA S15)');

-- payments.csv as Finance, end to end: the amount is stored in paise
insert into public.invoices (id, brand_id, kind, period_month, issued_on, due_on, amount, gst, total, status) values
  ('18100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2026-12-01',
   '2026-12-01', '2026-12-08', 3000000, 540000, 3540000, 'sent');
insert into answers select 'fin_pay', pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments');
insert into answers select 'fin_pay_check', pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_pay'),
                       '{invoice_id,amount_inr,received_on,method,reference}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,35000.50,2026-12-20,upi,P1T18-PAY-1}')), false);
select is(array[(select v ->> 'status' from answers where k = 'fin_pay_check'),
                pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_pay'),
                       '{invoice_id,amount_inr,received_on,method,reference}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,35000.50,2026-12-20,upi,P1T18-PAY-1}')), true) ->> 'status'],
  '{ready,applied}'::text[], 'E5: Finance uploads, checks and applies payments.csv');
select is((select amount from public.payments where reference = 'P1T18-PAY-1'), 3500050::bigint,
  'E6: 35000.50 rupees is stored as 3500050 paise');
-- P2-T06 round 2: the optional TDS column (spec payments.tds), and no payment dated in the future.
insert into answers select 'fin_tds', pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments');
insert into answers select 'fin_tds_check', pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_tds'),
                       '{invoice_id,amount_inr,received_on,method,reference,tds_inr}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,100,2026-12-20,upi,P1T18-PAY-2,10.50}'), pg_temp.r(3, '{18100000-0000-4000-8000-000000000001,100,2026-12-20,upi,P1T18-PAY-3,""}')), false);
insert into answers select 'fin_tds_apply', pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_tds'),
                       '{invoice_id,amount_inr,received_on,method,reference,tds_inr}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,100,2026-12-20,upi,P1T18-PAY-2,10.50}'), pg_temp.r(3, '{18100000-0000-4000-8000-000000000001,100,2026-12-20,upi,P1T18-PAY-3,""}')), true);
select is((select string_agg(coalesce(tds::text, 'none'), ' ' order by reference) from public.payments where reference in ('P1T18-PAY-2', 'P1T18-PAY-3')), '1050 none',
  'E8: payments.csv takes an optional TDS amount; left empty it stays missing');
insert into answers select 'fin_future', pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments');
insert into answers select 'fin_future_check', pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_future'),
                       '{invoice_id,amount_inr,received_on,method,reference}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,100,2099-01-01,upi,P1T18-PAY-4}')), false);
insert into answers select 'fin_future_apply', pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_future'),
                       '{invoice_id,amount_inr,received_on,method,reference}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,100,2099-01-01,upi,P1T18-PAY-4}')), true);
select is((select (v ->> 'status') || ' ' || (v #>> '{errors,0,message}') from answers where k = 'fin_future_check') || ' ' || (select count(*) from public.payments where reference = 'P1T18-PAY-4'),
  'failed the date must not be in the future 0', 'E9: a payment dated in the future is refused by its row, and not loaded');

-- =====================================================================================================
-- F. references: visible rows only, no oracle
-- =====================================================================================================
-- The Portal Admin may load any sheet but reads no brands (docs/04 §1): a real slug and a made-up one
-- answer the same. (A fresh Portal Admin import: its limit was used up in C, so as postgres.)
insert into public.imports (id, sheet, file_name, created_by) values
  ('18000000-0000-4000-8000-000000000010', 'brand_links', 'brand_links.csv', 'a0000000-0000-4000-8000-000000000014');
insert into answers select 'links', pg_temp.rows('a0000000-0000-4000-8000-000000000014', '18000000-0000-4000-8000-000000000010',
  '{brand_slug,kind,label,url}',
  jsonb_build_array(pg_temp.r(2, '{demo-foods,website,Site,https://demo.kigantoglobal.test}'),
                    pg_temp.r(3, '{no-such-brand,website,Site,https://demo.kigantoglobal.test}')), false);
select is((select v #>> '{errors,0,message}' from answers where k = 'links'), 'no brand has this slug, or you may not see it; check it against the sheet of brands',
  'F1: a brand the Portal Admin cannot see is not found');
select is((select v #>> '{errors,0,message}' from answers where k = 'links'), (select v #>> '{errors,1,message}' from answers where k = 'links'),
  'F2: with the same message as a brand that does not exist (no oracle)');
select is((select jsonb_agg(e -> 'column') from answers, jsonb_array_elements(v -> 'errors') e where k = 'links'),
  '["brand_slug", "brand_slug"]'::jsonb, 'F3: both on brand_slug');
select is(private.import_ref('public.people', 'work_email', 'id', true, 'ISHA.test@kigantoglobal.test') #>> '{}',
  'a0000000-0000-4000-8000-000000000009', 'F4: work email compares like citext (any case); a person may also be given by id');
select is(
  array[pg_temp.call_as('a0000000-0000-4000-8000-000000000013',
          $q$ select private.import_ref('public.people_private', 'person_id', 'person_id', false, 'a0000000-0000-4000-8000-000000000001') $q$) ->> 'message',
        pg_temp.call_as('a0000000-0000-4000-8000-000000000013',
          $q$ select private.import_ref('public.people_private', 'personal_email', 'person_id', false, 'x@kigantoglobal.test') $q$) ->> 'message'],
  array['nothing has this value, or you may not see it', 'nothing has this value, or you may not see it'],
  'F5: rows hidden by RLS and columns Finance may not read answer the same not-found');

-- =====================================================================================================
-- G. direct calls
-- =====================================================================================================
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', pg_temp.hr_import(), (select v from h where k = 'people'), '[]', false) ->> 'reason',
  'import_not_found', 'G1: Finance cannot run HR''s import');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000001', pg_temp.hr_import(), (select v from h where k = 'people'), '[]', false) ->> 'reason',
  'import_not_found', 'G2: nor can the Founder, who reads it');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', '18000000-0000-4000-8000-000000000003', '{invoice_id}', '[]', false) ->> 'reason',
  'import_not_open', 'G3: an applied import is closed');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', '18000000-0000-4000-8000-000000000002', '{invoice_id}', '[]', false) ->> 'reason',
  'import_not_open', 'G4: a ready import is not checked again (one check per upload)');
insert into public.imports (id, sheet, file_name, created_by) values
  ('18000000-0000-4000-8000-000000000011', 'invoices', 'invoices.csv', 'a0000000-0000-4000-8000-000000000013');
-- P1-T20 (QA P1-T04b O-11): Finance leads the finance department; the post is handed on for the
-- moment the role changes, and back after.
update public.departments set lead_person_id = null where code = 'finance';
update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000013';
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', '18000000-0000-4000-8000-000000000011', '{brand_slug}', '[]', false) ->> 'reason',
  'sheet_not_allowed', 'G5: the sheet rule is applied with the role the uploader has now, not at upload');
update public.people set role = 'finance' where id = 'a0000000-0000-4000-8000-000000000013';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000013' where code = 'finance';
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', '18000000-0000-4000-8000-000000000011', '{brand_slug}', '[]', false) -> 'errors',
  '[{"row": null, "column": null, "message": "the file has no rows"}]'::jsonb, 'G6 control: with the role back, it runs');
select is((select count(*)::int from (select pg_temp.call_as(u.id, $q$ select public.import_rows('18000000-0000-4000-8000-000000000011', '{}', '[]', false) $q$) ->> 'reason' r
                                      from users u where u.who <> 'fin') x where r = 'import_not_found'),
  13, 'G7: nobody but the uploader runs an import (all 13 others: not found)');
select is(
  array[pg_temp.call_as('00000000-0000-4000-8000-0000000000ff', $q$ select public.import_start('people', 'people.csv') $q$) ->> 'sqlstate',
        pg_temp.call_as('00000000-0000-4000-8000-0000000000ff', $q$ select public.import_rows('18000000-0000-4000-8000-000000000011', '{}', '[]', false) $q$) ->> 'sqlstate'],
  array['42501', '42501'],
  'G8: a token that reaches no person gets 42501 from both');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ select public.import_rows(i.id, '{work_email}', '[{"row": 2, "values": ["p1t18.x@kigantoglobal.test"]}]', true)
        from public.imports i where i.id = '18000000-0000-4000-8000-000000000011' $q$),
  '0', 'G9: HR cannot even see Finance''s import to name it');
select is(pg_temp.people_written(), 2::bigint, 'G10: in all of this, only the fixed file (D13) wrote people');

-- =====================================================================================================
-- H. round 2
-- =====================================================================================================
-- QA D-1 / security I-1: pii columns (comments end "[filled by: …] [restricted personal data]") load.
insert into answers select 'pp', pg_temp.check_apply('a0000000-0000-4000-8000-000000000011', 'people_private',
  '{person_work_email,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete}',
  jsonb_build_array(pg_temp.r(2, '{p1t18.one@kigantoglobal.test,one.personal@example.test,+910000000001,1995-05-06,Fictional contact,true}')));
select is((select array[v -> 'check' ->> 'status', v -> 'apply' ->> 'status', (v -> 'check' -> 'errors')::text] from answers where k = 'pp'),
  '{ready,applied,[]}'::text[], 'H1: HR checks and applies a full people_private.csv row (QA D-1)');
select is((select pp.personal_email || ' ' || pp.personal_phone || ' ' || pp.date_of_birth || ' ' || pp.emergency_contact || ' ' || pp.documents_complete
           from public.people_private pp join public.people p on p.id = pp.person_id where p.work_email = 'p1t18.one@kigantoglobal.test'),
  'one.personal@example.test +910000000001 1995-05-06 Fictional contact true', 'H2: every pii column is stored');
insert into answers select 'pc', pg_temp.check_apply('a0000000-0000-4000-8000-000000000013', 'people_costs',
  '{person_work_email,monthly_cost_inr,effective_from}',
  jsonb_build_array(pg_temp.r(2, '{p1t18.two@kigantoglobal.test,50000.50,2026-12-01}')));
select is((select array[v -> 'check' ->> 'status', v -> 'apply' ->> 'status'] from answers where k = 'pc'),
  '{ready,applied}'::text[], 'H3: Finance checks and applies people_costs.csv (its pii monthly_cost_inr)');
select is((select c.monthly_cost from public.people_costs c join public.people p on p.id = c.person_id where p.work_email = 'p1t18.two@kigantoglobal.test'),
  5000050::bigint, 'H4: 50000.50 rupees stored as 5000050 paise');
select is(
  pg_temp.call_as('a0000000-0000-4000-8000-000000000014', $q$
    select jsonb_agg(x.t || '.' || x.header || ' ' || coalesce(x.problem, 'ok') order by x.t, x.ord) from (
      select 'brand_contacts' t, c.* from private.import_columns('public.brand_contacts', '{email,phone}') c
      union all select 'opportunities', c.* from private.import_columns('public.opportunities', '{contact_email,contact_phone}') c
      union all select 'creators', c.* from private.import_columns('public.creators', '{contact_email,contact_phone}') c) x $q$),
  '["brand_contacts.email ok", "brand_contacts.phone ok", "creators.contact_email ok", "creators.contact_phone ok", "opportunities.contact_email ok", "opportunities.contact_phone ok"]'::jsonb,
  'H5: the other pii template columns are accepted as headers (brand_contacts, opportunities, creators)');

-- QA S24: a whole-row refusal (row-level security) names no column.
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000014', pg_temp.fresh('a0000000-0000-4000-8000-000000000014', 'people_costs'),
                       '{person_work_email,monthly_cost_inr,effective_from}',
                       jsonb_build_array(pg_temp.r(2, '{p1t18.two@kigantoglobal.test,1,2026-12-02}')), false) -> 'errors',
  '[{"row": 2, "column": null, "message": "you may not add this row: it is outside what your role may write"}]'::jsonb,
  'H6: the Portal Admin may upload people_costs but not write it: refused for the whole row, no column named (QA S24)');

-- Security L-1: no direct insert by anyone; one check per upload; an apply only after a passing check.
select is(
  (select string_agg(u.who || ' ' || pg_temp.run_as(u.id, $q$ insert into public.imports (sheet, file_name, created_by)
                                                         values ('invoices', 'invoices.csv', public.current_person_id()) $q$), ' ' order by u.n) from users u),
  'founder 42501 bh 42501 dmh 42501 oh 42501 hos 42501 exec 42501 ops 42501 am 42501 tl 42501 emp 42501 hr 42501 talent 42501 fin 42501 admin 42501',
  'H7: nobody inserts into imports directly; only import_start creates an upload (and counts it)');
insert into answers select 'once', jsonb_build_object('id', pg_temp.fresh('a0000000-0000-4000-8000-000000000013', 'payments'));
select is(
  array[pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'id')::uuid from answers where k = 'once'), '{reference}', '[]', true) ->> 'status',
        pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'id')::uuid from answers where k = 'once'), '{reference}', '[]', false) ->> 'status',
        pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'id')::uuid from answers where k = 'once'), '{reference}', '[]', false) ->> 'reason'],
  '{validating,failed,import_not_open}'::text[],
  'H8: an apply of an unchecked upload is refused (not open); the check runs once and records its outcome; a second check is refused');
-- Security L-2: a re-sent applied import is closed; the checked file is bound (file_sha256).
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v ->> 'id')::uuid from answers where k = 'fixed'), (select v from h where k = 'people'),
                       jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'), pg_temp.person(3, 'p1t18.two@kigantoglobal.test')), true)
          - '{ok}'::text[],
  '{"reason": "import_not_open", "status": "applied"}'::jsonb, 'H9: applying an applied import again is refused (the endpoint answers 409)');
insert into answers select 'bind', jsonb_build_object('id', pg_temp.fresh('a0000000-0000-4000-8000-000000000011', 'people'));
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v ->> 'id')::uuid from answers where k = 'bind'), (select v from h where k = 'people'),
                       jsonb_build_array(pg_temp.person(2, 'p1t18.twelve@kigantoglobal.test')), false) ->> 'status',
  'ready', 'H10 control: a one-row file checks ready');
select is(
  array[pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v ->> 'id')::uuid from answers where k = 'bind'), (select v from h where k = 'people'),
                     jsonb_build_array(pg_temp.person(2, 'p1t18.twelve@kigantoglobal.test'), pg_temp.person(3, 'p1t18.thirteen@kigantoglobal.test')), true) ->> 'reason',
        pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v ->> 'id')::uuid from answers where k = 'bind'), (select v from h where k = 'people'),
                     jsonb_build_array(pg_temp.person(3, 'p1t18.twelve@kigantoglobal.test')), true) ->> 'reason',
        (select status::text from public.imports where id = (select (v ->> 'id')::uuid from answers where k = 'bind')),
        (select count(*)::text from public.people where work_email::text in ('p1t18.twelve@kigantoglobal.test', 'p1t18.thirteen@kigantoglobal.test'))],
  '{file_changed,file_changed,ready,0}'::text[],
  'H11: an apply with another file (a row added, or a row number moved) is refused as file_changed; the import stays ready, nothing written');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v ->> 'id')::uuid from answers where k = 'bind'), (select v from h where k = 'people'),
                       jsonb_build_array(pg_temp.person(2, 'p1t18.twelve@kigantoglobal.test')), true) ->> 'status',
  'applied', 'H12 control: the checked file itself applies');

-- Security I-4: the only definer functions anywhere that write imports.
select is(
  array(select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
          and p.prosecdef and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?imports\M' order by 1),
  array['import_start(text,text)', 'private.import_record(uuid,import_status,import_status,integer,integer,integer,jsonb,text)'],
  'H13: only import_start and import_record, as definer, write imports (the bookkeeping trigger exempts definer code)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in ('private.import_record(uuid,import_status,import_status,integer,integer,integer,jsonb,text)'::regprocedure,
                     'private.import_may_load(text)'::regprocedure, 'private.import_file_hash(text[],jsonb)'::regprocedure)
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')) $$,
  'H14: the private helpers are not executable by anon or public; private is not an API schema');

-- people_costs for HR (user decision 2026-12-23): read, insert, import; others still see no rows.
select is(
  array[pg_temp.call_as('a0000000-0000-4000-8000-000000000011', $q$ select to_jsonb(count(*)) from public.people_costs_public where monthly_cost = 5000050 $q$) #>> '{}',
        pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ insert into public.people_costs (person_id, monthly_cost, effective_from)
                                                                   values ('a0000000-0000-4000-8000-000000000010', 4000000, '2027-02-01') $q$)],
  '{1,1}'::text[], 'H15: HR reads people_costs with monthly_cost (Finance''s H3 row) and inserts a row');
insert into answers select 'hr_pc', pg_temp.check_apply('a0000000-0000-4000-8000-000000000011', 'people_costs',
  '{person_work_email,monthly_cost_inr,effective_from}',
  jsonb_build_array(pg_temp.r(2, '{p1t18.one@kigantoglobal.test,42000,2026-12-01}')));
select is((select array[v -> 'check' ->> 'status', v -> 'apply' ->> 'status',
                        (select c.monthly_cost::text from public.people_costs c join public.people p on p.id = c.person_id
                         where p.work_email = 'p1t18.one@kigantoglobal.test')] from answers where k = 'hr_pc'),
  '{ready,applied,4200000}'::text[], 'H16: HR uploads, checks and applies people_costs.csv');
select is(
  (select string_agg(u.who || ' ' || (pg_temp.call_as(u.id, $q$ select to_jsonb(count(*)) from public.people_costs $q$) #>> '{}'), ' ' order by u.n)
   from users u where u.who in ('emp', 'tl', 'am', 'admin', 'hr', 'fin')),
  'am 0 tl 0 emp 0 hr 2 fin 2 admin 0',  -- H3 and H16 (H15's insert is undone by run_as)
  'H17: the Employee, Team Lead, Account Manager and Portal Admin still read no people_costs rows; HR and Finance read them');

-- =====================================================================================================
-- L. P1-T07: the run budget (security L-3)
-- =====================================================================================================
select is(pg_temp.hr_rows(jsonb_build_array(
    pg_temp.r(2, array['p1t07.one@kigantoglobal.test', 'One', 'employee', 'agency', 'social_media', 'isha.test@kigantoglobal.test',
                       '2026-12-01', (select string_agg('1', ';') from generate_series(1, 101)), 'true', '20'])), false) -> 'errors',
  '[{"row": 2, "column": "working_days", "message": "has 101 list items; at most 100 are allowed"}]'::jsonb,
  'L1: a list cell with 101 items is refused in its column, before any item is converted');
select is(pg_temp.hr_rows(jsonb_build_array(
    pg_temp.r(2, array['p1t07.two@kigantoglobal.test', 'Two', 'employee', 'agency', 'social_media', 'isha.test@kigantoglobal.test',
                       '2026-12-01', (select string_agg(((g % 7) + 1)::text, ' ; ') from generate_series(1, 100) g) || ';;', 'true', '20'])), false)
          ->> 'status',
  'ready', 'L2: 100 items (blanks between semicolons not counted) still convert');
select is(pg_temp.call_as('a0000000-0000-4000-8000-000000000011',
    $q$ select private.import_cell('1;2;x;4', 'smallint[]'::regtype, -1, false) $q$) ->> 'message',
  'list item "x" must be a whole number, e.g. 15 (digits only)', 'L3: one exception block per cell still names the item that failed');
insert into answers select 'big_id', to_jsonb(pg_temp.fresh('a0000000-0000-4000-8000-000000000011', 'people'));
insert into answers select 'big', pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v #>> '{}')::uuid from answers where k = 'big_id'),
  (select v from h where k = 'people'), jsonb_build_array(pg_temp.r(2, array[repeat('x', 4 * 1024 * 1024)])), false);
select is((select (v ->> 'reason') || ' ' || (v ->> 'limit_bytes') || ' ' || i.status::text || ' ' || coalesce(i.rows_total::text, '-')
           from answers a, public.imports i where a.k = 'big' and i.id = (select (v #>> '{}')::uuid from answers where k = 'big_id')),
  'file_too_large 4194304 validating -', 'L4: a body over 4 MiB is refused before any work and records nothing');
-- A check stopped by the statement timeout: 400 valid rows take seconds; the timeout here is 300 ms.
insert into answers select 'slow_id', to_jsonb(pg_temp.fresh('a0000000-0000-4000-8000-000000000011', 'people'));
insert into answers select 'slow_rows', (select jsonb_agg(pg_temp.r(g + 1, array['p1t07.slow' || g || '@kigantoglobal.test', 'Slow ' || g, 'employee',
  'agency', 'social_media', 'isha.test@kigantoglobal.test', '2026-12-01', '1;2;3;4;5', 'true', '20']) order by g) from generate_series(1, 400) g);
set local statement_timeout = '300ms';
insert into answers select 'slow', pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v #>> '{}')::uuid from answers where k = 'slow_id'),
  (select v from h where k = 'people'), (select v from answers where k = 'slow_rows'), false);
set local statement_timeout = 0;
select is((select (v ->> 'status') || ' ' || (v ->> 'reason') || ' ' || i.status::text || ' ' || i.rows_total::text || ' ' || i.rows_ok::text
                  || ' ' || (select count(*) from public.people where work_email like 'p1t07.slow%')
           from answers a, public.imports i where a.k = 'slow' and i.id = (select (v #>> '{}')::uuid from answers where k = 'slow_id')),
  'failed timed_out failed 400 0 0', 'L5: a check cancelled by the statement timeout is recorded failed in its own transaction, and writes no row');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', (select (v #>> '{}')::uuid from answers where k = 'slow_id'),
                       (select v from h where k = 'people'), (select v from answers where k = 'slow_rows'), false) ->> 'reason',
  'import_not_open', 'L6: so the same upload cannot be run again at once (a new attempt needs a new, rate-limited upload)');

-- =====================================================================================================
-- Names where a file asked for an id that nobody can type (P5 sheets): a website, a social account, whose target it is
-- =====================================================================================================
create function pg_temp.f1(sheet text, headers text[], vals text[]) returns text language sql as $$
  select coalesce(nullif(string_agg(x #>> '{}', ' '), ''), 'nothing') from (select pg_temp.check_apply('a0000000-0000-4000-8000-000000000001', sheet, headers, jsonb_build_array(pg_temp.r(2, vals))) as x) y; $$;
insert into public.brands (id, slug, name, kind, status, account_manager_id) values ('18e00000-0000-4000-8000-000000000001', 'names-for-ids', 'Names', 'client', 'active', 'a0000000-0000-4000-8000-000000000008');
insert into public.seo_sites (id, brand_id, domain) values ('18e00000-0000-4000-8000-000000000002', '18e00000-0000-4000-8000-000000000001', 'names.example');
insert into public.social_accounts (id, brand_id, platform, handle) values ('18e00000-0000-4000-8000-000000000003', '18e00000-0000-4000-8000-000000000001', 'instagram', 'names.page');
select pg_temp.f1('seo_keywords', '{site_id,keyword}', '{https://www.names.example/shop,by domain}') as a, pg_temp.f1('seo_keywords', '{site_id,keyword}', '{18e00000-0000-4000-8000-000000000002,by id}') as b;
select is((select count(*)::int from public.seo_keywords where site_id = '18e00000-0000-4000-8000-000000000002'), 2, 'a website by its domain, and still by its id');
select pg_temp.f1('content_items', '{brand_slug,social_account_id,format,title,planned_publish_at,owner_work_email}', array['names-for-ids', 'instagram:@names.page', (enum_range(null::public.content_format))[1]::text, 'By network and page', '2027-03-02 10:00', 'jai.test@kigantoglobal.test']);
select is((select social_account_id::text from public.content_items where title = 'By network and page'), '18e00000-0000-4000-8000-000000000003', 'a social account by network and name');
select pg_temp.f1('content_items', '{brand_slug,social_account_id,format,title,planned_publish_at,owner_work_email}', array['names-for-ids', 'names-for-ids:instagram', (enum_range(null::public.content_format))[1]::text, 'By client and network', '2027-03-02 10:00', 'jai.test@kigantoglobal.test']);
select is((select social_account_id::text from public.content_items where title = 'By client and network'), '18e00000-0000-4000-8000-000000000003', 'or by client and network');
select pg_temp.f1('content_items', '{brand_slug,social_account_id,format,title,planned_publish_at,owner_work_email}', array['names-for-ids', 'instagram:nobody', (enum_range(null::public.content_format))[1]::text, 'Unknown', '2027-03-02 10:00', 'jai.test@kigantoglobal.test']);
select is((select count(*)::int from public.content_items where title = 'Unknown'), 0, 'an unknown one makes nothing');
select pg_temp.f1('kpi_targets', '{kpi_code,scope_type,scope_id,period_type,target_value,effective_from}', array[(select code from public.kpi_definitions order by code limit 1), 'department', 'social_media', 'week', '12', '2027-03-01']);
select is((select t.scope_id = d.id from public.kpi_targets t cross join public.departments d where d.code = 'social_media' and t.effective_from = '2027-03-01' and t.target_value = 12), true, 'whose target it is by the code of the team');

select * from finish();
rollback;
