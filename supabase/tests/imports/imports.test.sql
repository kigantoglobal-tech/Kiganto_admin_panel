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
-- Fixtures are fictional and live in this rolled-back transaction. Users: the 14 seeded people.
begin;
select plan(69);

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
       and (p.prosecdef or not (p.proconfig && array['search_path=public, pg_temp', 'search_path=public, extensions, pg_temp'])) $$,
  'A1: every P1-T18 function is security invoker with a fixed search_path (the uploader''s own rights)');
select ok((select proconfig @> array['statement_timeout=60s'] from pg_proc where oid = 'public.import_rows(uuid,text[],jsonb,boolean)'::regprocedure),
  'A2: import_rows has its own 60 s statement timeout');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
       and (p.proname like 'import\_%' or p.proname = 'imports_bookkeeping')
       and (has_function_privilege('anon', p.oid, 'EXECUTE')
            or (p.proname <> 'imports_bookkeeping') <> has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'A3: anon executes none; authenticated executes the import functions (invoker) but not the trigger function');
select is(
  array(select tg.tgname::text || ' ' || tg.tgtype || ' ' || pr.oid::regprocedure::text
        from pg_trigger tg join pg_proc pr on pr.oid = tg.tgfoid
        where tg.tgrelid = 'public.imports'::regclass and not tg.tgisinternal and tg.tgname = 'imports_bookkeeping'),
  array['imports_bookkeeping 23 private.imports_bookkeeping()'],
  'A4: imports_bookkeeping is a BEFORE INSERT OR UPDATE row trigger');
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
  '1', 'B3 control: Finance records an upload with the defaults');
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
  'founder sheet_not_allowed | bh sheet_not_allowed | dmh sheet_not_allowed | oh sheet_not_allowed | hos sheet_not_allowed | exec sheet_not_allowed | ops sheet_not_allowed | am sheet_not_allowed | tl sheet_not_allowed | emp sheet_not_allowed | hr ok | talent sheet_not_allowed | fin sheet_not_allowed | admin ok',
  'C3: people.csv: HR and the Portal Admin only (docs/04 §3)');
select is(
  array[pg_temp.start('a0000000-0000-4000-8000-000000000013', 'invoices') ->> 'ok',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments') ->> 'ok',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'people_costs') ->> 'reason',
        pg_temp.start('a0000000-0000-4000-8000-000000000013', 'people') ->> 'reason'],
  '{true,true,sheet_not_allowed,sheet_not_allowed}'::text[],
  'C4: Finance loads invoices and payments, never people_costs or people');
select is((select count(*)::int from public.imports where created_by = 'a0000000-0000-4000-8000-000000000013' and sheet in ('people_costs', 'people')),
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
create function pg_temp.hr_rows(rows jsonb, apply boolean) returns jsonb language sql as $$
  select pg_temp.rows('a0000000-0000-4000-8000-000000000011', pg_temp.hr_import(), (select v from h where k = 'people'), rows, apply);
$$;

insert into answers select 'good', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                    pg_temp.person(3, 'p1t18.two@kigantoglobal.test')), false);
select is((select v - 'errors' from answers where k = 'good'),
  '{"ok": true, "applied": false, "rows_total": 2, "rows_ok": 2, "rows_error": 0}'::jsonb,
  'D1: a good file checks clean');
select is(pg_temp.people_written(), 0::bigint, 'D2: and a check writes nothing');

insert into answers select 'bad', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                   pg_temp.person(3, 'p1t18.two@kigantoglobal.test', joined => '01/12/2026')), false);
select is((select v from answers where k = 'bad'),
  '{"ok": false, "applied": false, "rows_total": 2, "rows_ok": 1, "rows_error": 1,
    "errors": [{"row": 3, "column": "joined_on", "message": "must be a date as YYYY-MM-DD"}]}'::jsonb,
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
select matches((select v #>> '{errors,0,message}' from answers where k = 'role'), '^people\.role team_lead: needs the Founder or the Business Head',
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
select matches((select v #>> '{errors,0,message}' from answers where k = 'mgr'), '^people\.manager_id: ', 'D10: with guard_people''s H-1 reason');
select is(
  array(select coalesce(pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.seven@kigantoglobal.test', manager => m)), false) #>> '{errors,0,column}', 'ok')
        from unnest(array['isha.test@kigantoglobal.test', 'chitra.test@kigantoglobal.test', 'kavya.test@kigantoglobal.test',
                          'lokesh.test@kigantoglobal.test', 'jai.test@kigantoglobal.test', 'harish.test@kigantoglobal.test']) m),
  '{ok,ok,manager_work_email,manager_work_email,manager_work_email,manager_work_email}'::text[],
  'D11: managers: a Team Lead or the DMH yes; HR itself, HR''s report, an employee or an AM (no managing post) no');
select is(pg_temp.people_written(), 0::bigint, 'D12: none of the refused files wrote anything');

-- the fixed file applies, in one transaction, as HR
insert into answers select 'fixed', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test'),
                                                                     pg_temp.person(3, 'p1t18.two@kigantoglobal.test')), true);
select is((select v from answers where k = 'fixed'),
  '{"ok": true, "applied": true, "rows_total": 2, "rows_ok": 2, "rows_error": 0, "errors": []}'::jsonb, 'D13: the fixed file applies');
select is(
  array(select p.work_email::text || ' ' || p.role || ' ' || u.code || ' ' || d.code || ' ' || m.work_email::text || ' ' || p.joined_on
               || ' ' || p.working_days::text || ' ' || p.created_by::text
        from public.people p join public.business_units u on u.id = p.unit_id join public.departments d on d.id = p.department_id
        join public.people m on m.id = p.manager_id
        where p.work_email::text like 'p1t18.%' order by 1),
  array['p1t18.one@kigantoglobal.test employee agency social_media isha.test@kigantoglobal.test 2026-12-01 {1,2,3,4,5} a0000000-0000-4000-8000-000000000011',
        'p1t18.two@kigantoglobal.test employee agency social_media isha.test@kigantoglobal.test 2026-12-01 {1,2,3,4,5} a0000000-0000-4000-8000-000000000011'],
  'D14: both people are written as HR, with codes and emails resolved to ids and the list converted');
select is((select status::text || ' ' || coalesce(rows_total::text, '-') || ' ' || coalesce(applied_at::text, '-')
           from public.imports where id = pg_temp.hr_import()),
  'validating - -', 'D15: import_rows never writes the bookkeeping (the function records it with the service role)');
insert into answers select 'again', pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.one@kigantoglobal.test')), false);
select is((select v -> 'errors' from answers where k = 'again'),
  '[{"row": 2, "column": "work_email", "message": "already exists: another row has the same work_email"}]'::jsonb,
  'D16: the same person again: refused on work_email');
select is(pg_temp.hr_rows(jsonb_build_array(pg_temp.person(2, 'p1t18.eight@kigantoglobal.test'), pg_temp.person(5, 'P1T18.Eight@kigantoglobal.test')), false) -> 'errors',
  '[{"row": 5, "column": "work_email", "message": "already exists: another row has the same work_email"}]'::jsonb,
  'D17: a duplicate inside the file (citext, any case) is refused on the second row');

-- headers and cells
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000011', pg_temp.hr_import(),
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
    {"row": 2, "column": "unit_code", "message": "no business_units row with this code that you can see"},
    {"row": 2, "column": "manager_work_email", "message": "no people row with this work_email that you can see"},
    {"row": 2, "column": "joined_on", "message": "is not a real date (YYYY-MM-DD)"},
    {"row": 2, "column": "working_days", "message": "list item \"x\" must be a whole number"},
    {"row": 2, "column": "daily_update_required", "message": "must be true or false"},
    {"row": 2, "column": "capacity_points_per_week", "message": "must be a whole number"},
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
        private.import_cell('9999999999999.99', 'bigint', -1, true)],
  array['3500000', '3500050', '10', '7', '999999999999999']::jsonb[],
  'E1: rupees to paise exactly: 35000, 35000.50, 0.1, 0.07 and the largest 13-digit amount');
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

-- payments.csv as Finance, end to end: the amount is stored in paise
insert into public.invoices (id, brand_id, kind, period_month, issued_on, due_on, amount, gst, total, status) values
  ('18100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2026-12-01',
   '2026-12-01', '2026-12-08', 3000000, 540000, 3540000, 'sent');
insert into answers select 'fin_pay', pg_temp.start('a0000000-0000-4000-8000-000000000013', 'payments');
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', (select (v ->> 'import_id')::uuid from answers where k = 'fin_pay'),
                       '{invoice_id,amount_inr,received_on,method,reference}',
                       jsonb_build_array(pg_temp.r(2, '{18100000-0000-4000-8000-000000000001,35000.50,2026-12-20,upi,P1T18-PAY-1}')), true) -> 'applied',
  'true'::jsonb, 'E5: Finance applies payments.csv');
select is((select amount from public.payments where reference = 'P1T18-PAY-1'), 3500050::bigint,
  'E6: 35000.50 rupees is stored as 3500050 paise');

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
select is((select v #>> '{errors,0,message}' from answers where k = 'links'), 'no brands row with this slug that you can see',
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
  array['no people_private row with this person_id that you can see', 'no people_private row with this personal_email that you can see'],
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
  'import_not_open', 'G4: so is a ready one: the function claims it (ready -> validating) before an apply');
insert into public.imports (id, sheet, file_name, created_by) values
  ('18000000-0000-4000-8000-000000000011', 'invoices', 'invoices.csv', 'a0000000-0000-4000-8000-000000000013');
update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000013';
select is(pg_temp.rows('a0000000-0000-4000-8000-000000000013', '18000000-0000-4000-8000-000000000011', '{brand_slug}', '[]', false) ->> 'reason',
  'sheet_not_allowed', 'G5: the sheet rule is applied with the role the uploader has now, not at upload');
update public.people set role = 'finance' where id = 'a0000000-0000-4000-8000-000000000013';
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

select * from finish();
rollback;
