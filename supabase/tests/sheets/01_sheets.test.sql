-- P1-T22: each person's Google Sheet (docs/02 F28, docs/08, docs/09 §8 step ⑤), migration
-- 20261224500000_07_sheets.sql. Against fixtures only: no Google call is made from the database.
--   shape     triggers, grants (panel RPCs for signed-in people, the functions' RPCs for service_role only),
--             no delete anywhere, the seeded templates (Employee · Performance ads has 11 columns);
--   step ⑤    a link must be a Google Sheets link, required columns stay on, names are unique;
--   create    HR, now: an Ads employee gets a sheet record with 11 columns and the make is asked for;
--             the joiner: no make yet, a "Create my Google Sheet" step; none: no sheet;
--   make      the queue, the answer (created, column places, step ticked, sheet_ready);
--   read      "4,2k" in Spend: 1 good row and 1 red cell, seen by the person and HR; the good row fills
--             that day's daily update with submitted_at = the sync's own time (P1-T15 security L-2);
--   access    a person cannot read another person's rows (RLS);
--   column    HR adds a column, the next run writes it, the person gets sheet_ready; required columns
--             stay on; rows are never deleted;
--   alerts    work_sheet_rows_invalid, work_sheet_sync_failed (Portal Admin), work_sheet_not_made.
-- Fixtures are fictional (G-13), in this rolled-back transaction.
begin;
select plan(71);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.as_person(p uuid, q text) returns text language plpgsql as $$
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

create function pg_temp.value_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- The edge functions call as service_role.
create function pg_temp.as_service(q text) returns text language plpgsql as $$
declare
  res text;
begin
  execute 'set local role service_role';
  begin
    execute q into res;
  exception when others then
    res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  return res;
end $$;

-- People: 03 digital marketing head (manager), 10 employee, 11 HR, 14 Portal Admin.
-- The template of an Ads employee, and the 11 columns of it.
create temp table ads as
select t.id from public.sheet_templates t join public.departments d on d.id = t.department_id
where t.role = 'employee' and d.code = 'performance_ads';

-- ---------------------------------------------------------------- shape
select is(
  array(select c.relname || '.' || t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where not t.tgisinternal and t.tgname in ('sheets_joiner_step', 'sheets_joiner_created', 'work_sheets_10_guard',
                                                  'work_sheet_columns_10_guard')
        order by 1),
  '{joiner_setups.sheets_joiner_created,joiner_setups.sheets_joiner_step,work_sheet_columns.work_sheet_columns_10_guard,work_sheets.work_sheets_10_guard}'::text[],
  'the four sheet triggers');
select ok(has_function_privilege('authenticated', 'public.make_work_sheet(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.start_work_sheet(uuid, public.sheet_setup_by, uuid, text, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.make_work_sheet(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.start_work_sheet(uuid, public.sheet_setup_by, uuid, text, jsonb)', 'execute'),
          'the panel RPCs: signed-in people only (each checks the caller again)');
select is(
  array(select p.proname::text from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname like 'sheets\_%'
          and has_function_privilege('service_role', p.oid, 'execute')
          and not has_function_privilege('authenticated', p.oid, 'execute')
          and not has_function_privilege('anon', p.oid, 'execute')
        order by 1),
  '{sheets_archived,sheets_credentials,sheets_ingest,sheets_make_done,sheets_make_queue,sheets_sync_failed,sheets_sync_queue}'::text[],
  'the seven RPCs of sheets-make and sync-sheets: service_role only');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'sheets'::regnamespace
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))),
  0, 'the sheets helpers are the owner''s only');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where (p.pronamespace = 'sheets'::regnamespace or p.proname like 'sheets\_%' or p.proname like '%work_sheet%')
       and p.prosrc ~* '(delete\s+from|truncate|drop\s+table)' $$,
  'never: no sheet function deletes, truncates or drops anything');
select is((select count(*)::int from public.sheet_templates), 19, '19 sheet templates are seeded from the spec (docs/06)');
select is((select string_agg(c.label, ', ' order by c.col_order) from public.sheet_template_columns c where c.template_id = (select id from ads)),
          'Date, Brand or project, What I did, Hours, Blockers, Platform, Campaign, Spend, Results, Cost per result, Changes made',
          'Employee · Performance ads: the 11 columns in order');
select is((select private.call_edge_function('sheets-make')), null::bigint,
          'sheets-make is an allowed function; without the Vault secrets nothing is sent');
select throws_ok($$ select private.call_edge_function('drop-everything') $$, '22023', null,
                 'any other function name is refused');
select is(pg_temp.as_service('select public.sheets_credentials()::text'), null,
          'no service account in Vault: no credentials (nothing is called)');

-- ---------------------------------------------------------------- step ⑤ checks
-- J1: an Ads employee, HR makes the sheet now. Manager: the Digital Marketing Head.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, sheet_setup_by)
  select 'f9220000-0000-4000-8000-000000000001', 'p1t22.ads@kigantoglobal.test', 'Ads Joiner', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 5, 'hr'
  from public.departments d where d.code = 'performance_ads' $q$), '1', 'HR saves J1 (Ads employee, HR now)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set sheet_columns = '{"off": ["spend"]}' where id = 'f9220000-0000-4000-8000-000000000001' $q$),
  '22023', 'step ⑤: a required column cannot be turned off');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set sheet_link = 'https://example.test/sheet/1' where id = 'f9220000-0000-4000-8000-000000000001' $q$),
  '22023', 'step ⑤: a link must be a Google Sheets link');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set sheet_columns = '{"custom": [{"label": "spend", "col_type": "money"}]}'
   where id = 'f9220000-0000-4000-8000-000000000001' $q$),
  '22023', 'step ⑤: column names are unique (any case)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set sheet_columns = '{"custom": [{"label": "Mood", "col_type": "list"}]}'
   where id = 'f9220000-0000-4000-8000-000000000001' $q$),
  '22023', 'step ⑤: a list column of HR''s own needs its choices');

-- J2: an Ads employee who makes the sheet at first sign-in; Cost per result off, one column of HR's own.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, sheet_setup_by,
                                    sheet_columns)
  select 'f9220000-0000-4000-8000-000000000002', 'p1t22.self@kigantoglobal.test', 'Self Joiner', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 5, 'joiner',
         '{"off": ["cpr"], "custom": [{"label": "Client feedback", "col_type": "text", "required": false}]}'
  from public.departments d where d.code = 'performance_ads' $q$), '1', 'HR saves J2 (the joiner makes it; one column off, one added)');
-- J3: no sheet.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, sheet_setup_by)
  select 'f9220000-0000-4000-8000-000000000003', 'p1t22.none@kigantoglobal.test', 'No Sheet Joiner', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 5, 'none'
  from public.departments d where d.code = 'performance_ads' $q$), '1', 'HR saves J3 (no sheet)');

-- ---------------------------------------------------------------- create
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  $q$ select public.create_joiner('f9220000-0000-4000-8000-000000000001')::text $q$) ~ '^[0-9a-f-]{36}$', 'HR creates J1');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  $q$ select public.create_joiner('f9220000-0000-4000-8000-000000000002')::text $q$) ~ '^[0-9a-f-]{36}$', 'HR creates J2');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  $q$ select public.create_joiner('f9220000-0000-4000-8000-000000000003')::text $q$) ~ '^[0-9a-f-]{36}$', 'HR creates J3');
create temp table j as
select js.id as setup_id, js.person_id, ws.id as ws_id
from public.joiner_setups js left join public.work_sheets ws on ws.person_id = js.person_id
where js.id::text like 'f9220000-%';
create function pg_temp.ws(n int) returns uuid language sql as $$
  select ws_id from j where setup_id = ('f9220000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.pid(n int) returns uuid language sql as $$
  select person_id from j where setup_id = ('f9220000-0000-4000-8000-00000000000' || n)::uuid $$;

select is((select ws.setup_by::text || ' ' || ws.status::text || ' ' || (ws.template_id = (select id from ads))::text || ' '
                  || (ws.make_requested_at = now())::text || ' ' || (ws.made_by = 'a0000000-0000-4000-8000-000000000011')::text
           from public.work_sheets ws where ws.id = pg_temp.ws(1)),
          'hr pending true true true',
          'J1 (HR, now): a sheet record from the Ads template, and the make is asked for (made_by HR) at Create');
select is((select count(*)::int from public.work_sheet_columns c where c.work_sheet_id = pg_temp.ws(1)), 11,
          'J1: the sheet record has 11 columns');
select is((select string_agg(c.col_key, ',' order by c.col_order) from public.work_sheet_columns c
           where c.work_sheet_id = pg_temp.ws(1) and c.sheet_col is null and c.source = 'template'),
          'date,brand,work,hours,blockers,platform,campaign,spend,results,cpr,changes',
          'J1: the template''s columns in order, not in the Google Sheet yet');
select is((select ws.status::text || ' ' || (ws.make_requested_at is null)::text || ' '
                  || (select count(*)::text from public.work_sheet_columns c where c.work_sheet_id = ws.id) || ' '
                  || (select string_agg(c.col_key || '=' || c.source, ',') from public.work_sheet_columns c
                      where c.work_sheet_id = ws.id and c.source = 'custom')
           from public.work_sheets ws where ws.id = pg_temp.ws(2)),
          'pending true 11 c_1=custom',
          'J2 (the joiner): no make yet; Cost per result off and HR''s column added (11 columns)');
select is((select label || ' ' || link_path || ' ' || required::text from public.person_setup_steps
           where person_id = pg_temp.pid(2) and step_code = 'google_sheet'),
          'Create my Google Sheet / false', 'J2: a "Create my Google Sheet" get-started step waits for the joiner');
select is(pg_temp.ws(3), null, 'J3 (none): no sheet');

-- ---------------------------------------------------------------- work_sheet_not_made, the joiner's click
update public.people set auth_user_id = id, first_sign_in_at = now() - interval '5 days', employment_status = 'active',
                         joined_on = work.local_date(now()) - 20
 where id in (pg_temp.pid(1), pg_temp.pid(2));
select is((select count(*)::int from alerts.rule_work_sheet_not_made(now()) h where h.record_id = pg_temp.ws(2) and h.owner_id = pg_temp.pid(2)),
          1, 'work_sheet_not_made: J2 signed in days ago and has not made it (owner: the person)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', format($q$ select public.make_work_sheet(%L)::text $q$, pg_temp.pid(2))),
          '42501', 'someone else cannot make J2''s sheet');
select is(pg_temp.value_as(pg_temp.pid(1), $q$ select public.make_work_sheet()::text $q$), '42501',
          'J1''s sheet is HR''s to make: J1 cannot click (asked already, it is not the joiner''s)');
select ok(pg_temp.value_as(pg_temp.pid(2), $q$ select public.make_work_sheet()::text $q$) ~ '^\d{4}-\d{2}-\d{2} ',
          'J2 clicks Create my Google Sheet: the make is asked for');
select is((select count(*)::int from alerts.rule_work_sheet_not_made(now()) h where h.record_id = pg_temp.ws(2)), 0,
          'work_sheet_not_made clears once the make is asked for');

-- ---------------------------------------------------------------- make (sheets-make against fixtures)
select is(pg_temp.as_service(format($q$
  select (j ->> 'title') || ' | ' || jsonb_array_length(j -> 'columns') || ' | ' || (j ->> 'writer')
  from jsonb_array_elements(public.sheets_make_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$, pg_temp.ws(1))),
  'Ads Joiner · Daily work | 11 | p1t22.ads@kigantoglobal.test', 'the make queue gives sheets-make J1''s name, 11 columns and the writer');
select is(pg_temp.as_service(format($q$
  select (select count(*) from jsonb_array_elements_text(j -> 'readers') r
          where r in (select work_email::text from public.people where id = 'a0000000-0000-4000-8000-000000000003' or role = 'hr'))::text
         || '/' || jsonb_array_length(j -> 'readers')
  from jsonb_array_elements(public.sheets_make_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$, pg_temp.ws(1))),
  '2/2', 'shared with: the manager and HR read (the person writes)');
select is(pg_temp.as_service(format($q$
  select public.sheets_make_done(%L, 'fixtureFileAdsJoiner0000000001', 'https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit', 12,
    %L::jsonb) $q$,
  pg_temp.ws(1), (select jsonb_agg(jsonb_build_object('id', c.id, 'sheet_col', c.col_order)) from public.work_sheet_columns c where c.work_sheet_id = pg_temp.ws(1)))), 'made', 'sheets-make reports J1''s sheet made');
select is((select status::text || ' ' || row_id_col || ' ' || (made_at = now())::text || ' '
                  || (select count(*)::text from public.work_sheet_columns c where c.work_sheet_id = ws.id and c.sheet_col = c.col_order)
           from public.work_sheets ws where ws.id = pg_temp.ws(1)),
          'created 12 true 11', 'J1: created, the 11 columns in A to K, the hidden row id in L');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.pid(1) and n.kind = 'sheet_ready'), 1,
          'sheet_ready goes to the person');
select is((select count(*)::int from public.sync_runs r where r.provider = 'google_sheets' and r.job = 'sheets-make' and r.status = 'ok'), 1,
          'the make is recorded in sync_runs');

-- ---------------------------------------------------------------- read: "4,2k" in Spend
-- J1 works on Demo Foods. D: the latest past day J1 owes an update.
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.pid(1), 'executor', work.local_date(now()) - 20);
create temp table dd as
select max(x::date) as d from generate_series(work.local_date(now()) - 10, work.local_date(now()) - 1, interval '1 day') x
where work.daily_update_owed(x::date, pg_temp.pid(1));
create function pg_temp.d() returns text language sql as $$ select d::text from dd $$;
create function pg_temp.row(n int, id text, spend text, extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('row', n, 'id', id, 'cells', jsonb_build_object(
    'date', pg_temp.d(), 'brand', 'demo foods', 'work', 'Launched the winter campaign', 'hours', '6',
    'blockers', '', 'platform', 'Meta', 'campaign', 'Winter', 'spend', spend, 'results', '35') || extra) $$;

select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'invalid' $q$, pg_temp.ws(1), jsonb_build_array(
    pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"submitted_at": "2020-01-01T00:00:00Z"}'),
    pg_temp.row(3, '22222222-2222-4222-8222-222222222222', '4,2k')))),
  '1', 'a read with one row "4,2k" in Spend: 1 invalid row');
select is((select string_agg(w.status || ':' || coalesce(w.errors::text, '-'), ' ' order by w.sheet_row)
           from public.work_sheet_rows w where w.work_sheet_id = pg_temp.ws(1)),
          'ok:- invalid:[{"col_key": "spend", "message": "Not an amount in rupees: write digits, for example 4200 or 4,200"}]',
          '1 good row and 1 red cell (Spend), with a plain message');
select is((select (cells ->> 'spend') || ' ' || (cells ->> 'brand') || ' ' || (brand_id = 'b0000000-0000-4000-8000-000000000001')::text
                  || ' ' || row_date::text
           from public.work_sheet_rows where work_sheet_id = pg_temp.ws(1) and sheet_row = 2),
          '420000 Demo Foods ' || 'true ' || pg_temp.d(), 'the good row: Spend 4,200 rupees is 420000 paise, the brand matched, the day kept');
select is((select rows_synced || ' ' || rows_invalid || ' ' || (last_synced_at = now())::text || ' ' || status::text
           from public.work_sheets where id = pg_temp.ws(1)), '2 1 true created', 'the sheet: 2 rows read, 1 invalid, read now');
select is(pg_temp.value_as(pg_temp.pid(1), format($q$
  select count(*)::text || ' ' || count(*) filter (where errors::text like '%%spend%%')::text
  from public.work_sheet_rows where work_sheet_id = %L $q$, pg_temp.ws(1))), '2 1', 'the person sees both rows and the red cell');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', format($q$
  select count(*)::text || ' ' || count(*) filter (where status = 'invalid')::text
  from public.work_sheet_rows where work_sheet_id = %L $q$, pg_temp.ws(1))), '2 1', 'HR sees both rows and the red cell');

-- The good row fills that day's update. L-2: submitted_at is the sync's own time (now() of this run),
-- never a time from a sheet cell (the row even carried a "submitted_at" cell).
select is((select du.completed || ' | ' || (du.dept_fields ->> 'spend') || ' ' || (du.dept_fields ->> 'results') || ' | '
                  || (du.submitted_at = now())::text || ' ' || (du.is_late = work.daily_update_is_late(du.person_id, du.work_date, now()))::text
           from public.daily_updates du where du.person_id = pg_temp.pid(1) and du.work_date = (select d from dd)),
          'Demo Foods: Launched the winter campaign | 420000 35 | true true',
          'the good row fills the day''s daily update; submitted_at is the sync''s time; is_late follows from it');
select is((select string_agg(i.hours::text, ',') from public.daily_update_items i
           join public.daily_updates du on du.id = i.daily_update_id
           where du.person_id = pg_temp.pid(1) and du.work_date = (select d from dd) and i.brand_id = 'b0000000-0000-4000-8000-000000000001'),
          '6.00', 'its hours go to the brand (daily_update_items)');
select is((select count(*)::int from public.work_sheet_rows w
           where w.work_sheet_id = pg_temp.ws(1) and w.daily_update_id is not null and w.status = 'ok'), 1,
          'the good row points to the update it filled; the red one does not');

-- ---------------------------------------------------------------- access (RLS)
insert into public.work_sheets (id, person_id, setup_by, status, google_file_id, row_id_col)
values ('f9230000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'hr', 'created', 'otherPersonFile0000000001', 5);
insert into public.work_sheet_rows (work_sheet_id, person_id, row_key, cells, read_at)
values ('f9230000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'other-row', '{"work": "x"}', now());
select is(pg_temp.value_as(pg_temp.pid(1), $q$ select count(*)::text from public.work_sheet_rows
                                             where person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
          '0', 'RLS: J1 cannot read another person''s rows');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', format($q$
  select count(*)::text from public.work_sheet_rows where work_sheet_id = %L $q$, pg_temp.ws(1))),
          '0', 'RLS: the other employee cannot read J1''s rows');
select is(pg_temp.as_person(pg_temp.pid(1), $q$ insert into public.work_sheet_rows (work_sheet_id, person_id, row_key, cells, read_at)
  select ws.id, ws.person_id, 'forged', '{}', now() from public.work_sheets ws where ws.person_id = public.current_person_id() $q$),
  '42501', 'nobody signed in writes rows (only the sync job)');

-- ---------------------------------------------------------------- alerts on the read
select is((select h.owner_id::text || ' ' || h.link_path from alerts.rule_work_sheet_rows_invalid(now()) h where h.record_id = pg_temp.ws(1)),
          pg_temp.pid(1)::text || ' /', 'work_sheet_rows_invalid: owned by the person, opens Home');

-- ---------------------------------------------------------------- HR adds a column; guards
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', format($q$
  insert into public.work_sheet_columns (work_sheet_id, col_key, label, col_type, required, maps_to, col_order, sheet_col)
  values (%L, '', 'Leads', 'number', false, 'daily_updates.completed', 1, 3) $q$, pg_temp.ws(1))),
  '1', 'HR adds a column "Leads"');
select is((select c.col_key || ' ' || c.source || ' ' || c.col_order || ' ' || coalesce(c.sheet_col::text, 'none') || ' '
                  || coalesce(c.maps_to, 'kept on the row') || ' ' || (c.added_by = 'a0000000-0000-4000-8000-000000000011')::text
           from public.work_sheet_columns c where c.work_sheet_id = pg_temp.ws(1) and c.label = 'Leads'),
          'c_12 custom 12 none kept on the row true',
          'the new column: a key, custom, at the end, not in the sheet yet; HR cannot point it at the daily update');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000010', format($q$
  insert into public.work_sheet_columns (work_sheet_id, col_key, label, col_type, col_order)
  values (%L, 'x', 'X', 'text', 1) $q$, pg_temp.ws(1))), '42501', 'only HR adds a column');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', format($q$
  update public.work_sheet_columns set archived_at = now() where work_sheet_id = %L and col_key = 'spend' $q$, pg_temp.ws(1))),
  '22023', 'required columns stay on');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', format($q$
  update public.work_sheet_columns set archived_at = now() where work_sheet_id = %L and col_key = 'cpr' $q$, pg_temp.ws(1))),
  '1', 'an optional column is turned off (archived, never deleted)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', format($q$
  update public.work_sheets set status = 'archived', url = 'https://example.test/forged', rows_invalid = 0 where id = %L $q$, pg_temp.ws(1))),
  '1', 'HR''s update of a sheet runs');
select is((select status::text || ' ' || coalesce(url, '') || ' ' || rows_invalid from public.work_sheets where id = pg_temp.ws(1)),
          'created https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit 1',
          'but the status, link and counts stay the database''s');
select is(pg_temp.as_service(format($q$
  select string_agg((c ->> 'col_key') || ':' || coalesce(c ->> 'sheet_col', 'new'), ',')
  from jsonb_array_elements(public.sheets_sync_queue()) j, jsonb_array_elements(j -> 'columns') c
  where (j ->> 'work_sheet_id')::uuid = %L and ((c ->> 'sheet_col') is null or (c ->> 'archived')::boolean) $q$, pg_temp.ws(1))),
  'cpr:10,c_12:new', 'the sync queue: the new column to write, the turned-off one kept where it is');

-- The next run writes Leads to column M (13), and the person fixes the red cell.
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb, %L::jsonb)::text $q$, pg_temp.ws(1), jsonb_build_array(
      pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
      pg_temp.row(3, '22222222-2222-4222-8222-222222222222', '4200')),
    (select jsonb_agg(jsonb_build_object('id', c.id, 'sheet_col', 13)) from public.work_sheet_columns c
     where c.work_sheet_id = pg_temp.ws(1) and c.label = 'Leads'))),
  '{"rows": 2, "changed": 2, "invalid": 0, "days_filled": 1, "columns_added": 1}', 'the next run writes the new column and reads it');
select is((select (select sheet_col from public.work_sheet_columns where work_sheet_id = pg_temp.ws(1) and label = 'Leads')::text
                  || ' ' || (cells ->> 'c_12')
           from public.work_sheet_rows where work_sheet_id = pg_temp.ws(1) and sheet_row = 2),
          '13 5', 'the new column is in the sheet (M) and its value is on the row');
select is((select count(*)::int from public.notifications n where n.recipient_id = pg_temp.pid(1) and n.kind = 'sheet_ready'
             and n.title = 'HR added a column to your Google Sheet'), 1, 'the person gets sheet_ready for the new column');
select is((select dept_fields ->> 'spend' from public.daily_updates where person_id = pg_temp.pid(1) and work_date = (select d from dd)),
          '840000', 'both good rows now feed the day: Spend is the sum (8,400 rupees)');
select is((select count(*)::int from alerts.rule_work_sheet_rows_invalid(now()) h where h.record_id = pg_temp.ws(1)), 0,
          'work_sheet_rows_invalid clears when every row passes');
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'changed' $q$,
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}')))), '0', 'an unchanged row is not written again');
select is((select count(*)::int from public.work_sheet_rows where work_sheet_id = pg_temp.ws(1)), 2,
          'never deleted: a row that is no longer in the read stays');

-- ---------------------------------------------------------------- a panel update is not overwritten
select is((select count(*)::int from public.daily_updates du
           where du.person_id = pg_temp.pid(1) and du.work_date = (select d from dd) and du.submitted_at = now()), 1,
          'the update keeps its first submitted_at');

-- ---------------------------------------------------------------- work_sheet_sync_failed
select is(pg_temp.as_service(format($q$
  select public.sheets_sync_failed(%L, 'not_found (404)')::text || public.sheets_sync_failed(%L, 'not_found (404)')::text
         || public.sheets_sync_failed(%L, 'not_found (404)')::text $q$, pg_temp.ws(1), pg_temp.ws(1), pg_temp.ws(1))),
  '123', 'three reads fail in a row');
select is((select h.owner_id::text || ' ' || h.detail from alerts.rule_work_sheet_sync_failed(now()) h where h.record_id = pg_temp.ws(1)),
          'a0000000-0000-4000-8000-000000000014 3 tries in a row failed. Last: not_found (404).',
          'work_sheet_sync_failed: to the Portal Admin, with no link or cell in the text');
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, '[]'::jsonb) ->> 'rows' $q$, pg_temp.ws(1))), '0', 'the next read works');
select is((select status::text || ' ' || sync_failures || ' '
                  || (select count(*) from alerts.rule_work_sheet_sync_failed(now()) h where h.record_id = ws.id)::text
           from public.work_sheets ws where ws.id = pg_temp.ws(1)),
          'created 0 0', 'back to created; the alert clears');

-- ---------------------------------------------------------------- cells
select is((select string_agg(coalesce(v.value::text, 'x') || '/' || coalesce(v.error, '-'), ' ; ')
           from (values ('money'::public.sheet_column_type, '₹1,25,000.50'), ('money', 'Rs 4200'), ('number', '7.5'),
                        ('number', '12 apples'), ('date', '24/11/2026'), ('yes_no', 'Yes'), ('list', 'meta')) t(ty, raw),
                lateral sheets.check_cell(t.ty, true, '{Meta,Google}', null, t.raw, date '2026-12-24') v),
          '12500050/- ; 420000/- ; 7.5/- ; x/Not a number: write digits only, for example 12 or 7.5 ; "2026-11-24"/- ; true/- ; "Meta"/-',
          'cells: rupees with Indian grouping to paise, numbers, DD/MM/YYYY dates, yes/no, list spelling');

select * from finish();
rollback;
