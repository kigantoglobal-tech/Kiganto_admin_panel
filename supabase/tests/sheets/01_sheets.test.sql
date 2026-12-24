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
-- Round 2: one file per person (security H-1); the make claimed and its file kept (M-2); rows that left
--   the sheet are removed and stop counting, a moved row leaves nothing on its old day (QA-4, M-1); who
--   may open the sheet follows people (M-3, L-1, L-4); a red cell keeps what was typed (QA-2); a role or
--   department change after step ⑤ never blocks Create or the approval (QA-3); the first submitted_at
--   is kept against a fixed earlier stamp (QA-5); HR's column keys are the database's (L-5).
-- Fixtures are fictional (G-13), in this rolled-back transaction.
begin;
select plan(114);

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

-- The make queue claims what it hands out (round 2, M-2): tests that read it again let the claims go.
create function pg_temp.unclaim() returns void language sql as $$
  update public.work_sheets set make_claimed_at = null where make_claimed_at is not null $$;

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
                                                  'work_sheet_columns_10_guard', 'sheets_people_access')
        order by 1),
  '{joiner_setups.sheets_joiner_created,joiner_setups.sheets_joiner_step,people.sheets_people_access,work_sheet_columns.work_sheet_columns_10_guard,work_sheets.work_sheets_10_guard}'::text[],
  'the five sheet triggers');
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
  '{sheets_access_done,sheets_archived,sheets_credentials,sheets_ingest,sheets_make_done,sheets_make_queue,sheets_make_started,sheets_sync_failed,sheets_sync_queue}'::text[],
  'the nine RPCs of sheets-make and sync-sheets: service_role only');
select ok((select indisunique from pg_index where indexrelid = 'public.work_sheets_google_file_id_key'::regclass),
          'H-1: one Google file belongs to one sheet record (a unique index, archived sheets included)');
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
select pg_temp.unclaim();
select is(pg_temp.as_service(format($q$
  select (j ->> 'title') || ' | ' || jsonb_array_length(j -> 'columns') || ' | ' || (j ->> 'writer')
  from jsonb_array_elements(public.sheets_make_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$, pg_temp.ws(1))),
  'Ads Joiner · Daily work | 11 | p1t22.ads@kigantoglobal.test', 'the make queue gives sheets-make J1''s name, 11 columns and the writer');
select is(pg_temp.as_service(format($q$
  select count(*)::text from jsonb_array_elements(public.sheets_make_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$,
  pg_temp.ws(1))),
  '0', 'M-2: the queue claimed J1 a moment ago, so a second run at once does not get it');
select pg_temp.unclaim();
select is(pg_temp.as_service(format($q$
  select (select count(*) from jsonb_array_elements_text(j -> 'readers') r
          where r in (select lower(work_email::text) from public.people where id = 'a0000000-0000-4000-8000-000000000003' or role = 'hr'))::text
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
          'ok:- invalid:[{"raw": "4,2k", "col_key": "spend", "message": "Not an amount in rupees: write digits, for example 4200 or 4,200"}]',
          '1 good row and 1 red cell (Spend), with a plain message and what was typed (QA-2)');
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
  values (%L, 'hours', 'Leads', 'number', false, 'daily_updates.completed', 1, 3) $q$, pg_temp.ws(1))),
  '1', 'HR adds a column "Leads" (asking for the key hours)');
select is((select c.col_key || ' ' || c.source || ' ' || c.col_order || ' ' || coalesce(c.sheet_col::text, 'none') || ' '
                  || coalesce(c.maps_to, 'kept on the row') || ' ' || (c.added_by = 'a0000000-0000-4000-8000-000000000011')::text
           from public.work_sheet_columns c where c.work_sheet_id = pg_temp.ws(1) and c.label = 'Leads'),
          'c_12 custom 12 none kept on the row true',
          'the new column: the database''s key (never hours, L-5), custom, at the end, not in the sheet yet; HR cannot point it at the daily update');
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
  '{"rows": 2, "changed": 2, "invalid": 0, "removed": 0, "days_filled": 1, "columns_added": 1}', 'the next run writes the new column and reads it');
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
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
                                   pg_temp.row(3, '22222222-2222-4222-8222-222222222222', '4200')))),
  '0', 'an unchanged read writes nothing again');

-- ---------------------------------------------------------------- rows that leave the sheet (QA-4, M-1)
-- QA-5: the update carries a fixed earlier submitted_at, so a later run that stamped it again would show.
update public.daily_updates set submitted_at = now() - interval '3 hours'
 where person_id = pg_temp.pid(1) and work_date = (select d from dd);
-- The person deletes row 3 and types the same content again lower down (a new row id).
select is(pg_temp.as_service(format($q$
  select (public.sheets_ingest(%L, %L::jsonb) - 'days_filled' - 'columns_added')::text $q$,
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
                                   pg_temp.row(6, '33333333-3333-4333-8333-333333333333', '4200')))),
  '{"rows": 2, "changed": 1, "invalid": 0, "removed": 1}', 'delete and retype: the old row is removed, the new one read');
select is((select string_agg(row_key || '=' || status, ' ' order by row_key) from public.work_sheet_rows where work_sheet_id = pg_temp.ws(1)),
          '11111111-1111-4111-8111-111111111111=ok 22222222-2222-4222-8222-222222222222=removed 33333333-3333-4333-8333-333333333333=ok',
          'never deleted: the row no longer in the sheet stays, marked removed');
select is((select (dept_fields ->> 'spend') || ' ' || (submitted_at = now() - interval '3 hours')::text
           from public.daily_updates where person_id = pg_temp.pid(1) and work_date = (select d from dd)),
          '840000 true', 'the day does not double (Spend stays 8,400 rupees), and it keeps its first submitted_at (QA-5)');
select is((select rows_synced from public.work_sheets where id = pg_temp.ws(1)), 2, 'rows read: the 2 rows in the sheet');

-- The retyped row moves to an earlier day D2.
create temp table dd2 as
select max(x::date) as d from generate_series(work.local_date(now()) - 20, (select d from dd) - 1, interval '1 day') x
where work.daily_update_owed(x::date, pg_temp.pid(1));
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'changed' $q$,
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
                                   pg_temp.row(6, '33333333-3333-4333-8333-333333333333', '4200',
                                               jsonb_build_object('date', (select d from dd2)::text))))),
  '1', 'a row moved to another day');
select is((select string_agg(du.work_date::text || ':' || (du.dept_fields ->> 'spend'), ' ' order by du.work_date)
           from public.daily_updates du where du.person_id = pg_temp.pid(1) and du.work_date in ((select d from dd), (select d from dd2))),
          (select d from dd2)::text || ':420000 ' || (select d from dd)::text || ':420000',
          'the moved row fills its new day and leaves nothing stale on the old one');
-- Row 2 goes too: nothing of the sheet is left on day D.
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'removed' $q$,
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(6, '33333333-3333-4333-8333-333333333333', '4200',
                                               jsonb_build_object('date', (select d from dd2)::text))))),
  '1', 'the last row of day D is removed from the sheet');
select is((select coalesce(du.completed, 'none') || ' ' || coalesce(du.dept_fields::text, 'none') || ' ' || (du.submitted_at is null)::text
                  || ' ' || (select count(*) from public.daily_update_items i where i.daily_update_id = du.id and i.hours is not null)::text
           from public.daily_updates du where du.person_id = pg_temp.pid(1) and du.work_date = (select d from dd)),
          'none none true 0', 'day D''s update goes back to not submitted: missing shows as missing (G-10), nothing counts, nothing deleted');
-- Both rows come back (the person undid the deletion): read again, day D filled again.
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'days_filled' $q$,
  pg_temp.ws(1), jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
                                   pg_temp.row(6, '33333333-3333-4333-8333-333333333333', '4200',
                                               jsonb_build_object('date', (select d from dd2)::text))))),
  '1', 'a row that comes back is read again');
select is((select (dept_fields ->> 'spend') || ' ' || (submitted_at = now())::text from public.daily_updates
           where person_id = pg_temp.pid(1) and work_date = (select d from dd)),
          '420000 true', 'and its day counts it again');

-- ---------------------------------------------------------------- work_sheet_sync_failed
select is(pg_temp.as_service(format($q$
  select public.sheets_sync_failed(%L, 'not_found (404)')::text || public.sheets_sync_failed(%L, 'not_found (404)')::text
         || public.sheets_sync_failed(%L, 'not_found (404)')::text $q$, pg_temp.ws(1), pg_temp.ws(1), pg_temp.ws(1))),
  '123', 'three reads fail in a row');
select is((select h.owner_id::text || ' ' || h.detail from alerts.rule_work_sheet_sync_failed(now()) h where h.record_id = pg_temp.ws(1)),
          'a0000000-0000-4000-8000-000000000014 3 tries in a row failed. Last: not_found (404).',
          'work_sheet_sync_failed: to the Portal Admin, with no link or cell in the text');
select is(pg_temp.as_service(format($q$
  select public.sheets_ingest(%L, %L::jsonb) ->> 'rows' $q$, pg_temp.ws(1),
  jsonb_build_array(pg_temp.row(2, '11111111-1111-4111-8111-111111111111', '4,200', '{"c_12": "5"}'),
                    pg_temp.row(6, '33333333-3333-4333-8333-333333333333', '4200',
                                jsonb_build_object('date', (select d from dd2)::text))))), '2', 'the next read works');
select is((select status::text || ' ' || sync_failures || ' '
                  || (select count(*) from alerts.rule_work_sheet_sync_failed(now()) h where h.record_id = ws.id)::text
           from public.work_sheets ws where ws.id = pg_temp.ws(1)),
          'created 0 0', 'back to created; the alert clears');

-- ---------------------------------------------------------------- one file, one person (security H-1)
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.start_work_sheet('a0000000-0000-4000-8000-000000000006', 'hr', null,
    'https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit')::text $q$),
  '22023', 'H-1: HR cannot link J1''s sheet to someone else (sheets.start)');
select is((select count(*)::int from public.work_sheets where person_id = 'a0000000-0000-4000-8000-000000000006'), 0,
          'nothing was started for them');
select is(pg_temp.as_service(format($q$
  select public.sheets_make_done(%L, 'fixtureFileAdsJoiner0000000001',
    'https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit', 12, '[]') $q$, pg_temp.ws(2))),
  'refused', 'H-1: sheets_make_done refuses a file another sheet has');
select is((select status::text || ' ' || coalesce(google_file_id, 'none') || ' ' || last_sync_error
           from public.work_sheets where id = pg_temp.ws(2)),
          'pending none make: file_in_use', 'J2''s sheet stays pending, with a plain code');
select throws_ok($$ insert into public.work_sheets (person_id, setup_by, status, google_file_id)
                    values ('a0000000-0000-4000-8000-000000000006', 'hr', 'pending', 'fixtureFileAdsJoiner0000000001') $$,
                 '23505', null, 'H-1: the database itself keeps one sheet record per file');

-- ---------------------------------------------------------------- the make keeps its file (security M-2)
select is(pg_temp.as_service(format($q$ select public.sheets_make_started(%L, 'fixtureFileSelfJoiner000000001') $q$, pg_temp.ws(2))),
          'kept', 'M-2: the new file''s id is kept as soon as Drive gives it');
select is(pg_temp.as_service(format($q$ select public.sheets_make_started(%L, 'fixtureFileSelfJoiner000000002') $q$, pg_temp.ws(2))),
          'refused', 'a second file is never kept for the same sheet');
select is(pg_temp.as_service(format($q$
  select public.sheets_make_done(%L, null, null, null, '[]', 'bad_request invalidSharingRequest (400)') $q$, pg_temp.ws(2))),
  'failed', 'a later step (the share) fails');
select pg_temp.unclaim();
select is(pg_temp.as_service(format($q$
  select j ->> 'file_id' from jsonb_array_elements(public.sheets_make_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$,
  pg_temp.ws(2))),
  'fixtureFileSelfJoiner000000001', 'M-2: the retry gets the file it made, so no second spreadsheet is created');
select is(pg_temp.as_service(format($q$
  select public.sheets_make_done(%L, 'fixtureFileSelfJoiner000000001',
    'https://docs.google.com/spreadsheets/d/fixtureFileSelfJoiner000000001/edit', 11, '[]') $q$, pg_temp.ws(2))),
  'made', 'the retry finishes on the same file');
select is((select status::text || ' ' || google_file_id || ' ' || (make_claimed_at is null)::text
           from public.work_sheets where id = pg_temp.ws(2)),
          'created fixtureFileSelfJoiner000000001 true', 'J2''s sheet: created on its one file; the claim let go');

-- ---------------------------------------------------------------- only HR starts a sheet (security L-4)
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014', $q$
  select public.start_work_sheet('a0000000-0000-4000-8000-000000000006', 'hr')::text $q$),
  '42501', 'L-4: the Portal Admin cannot start a sheet for someone');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000006', $q$
  select public.start_work_sheet('a0000000-0000-4000-8000-000000000006', 'hr')::text $q$),
  '42501', 'nor can the person for themselves');

-- ---------------------------------------------------------------- role or department changed after step ⑤ (QA-3)
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, sheet_setup_by,
                                    sheet_columns)
  select 'f9220000-0000-4000-8000-000000000004', 'p1t22.move@kigantoglobal.test', 'Moved Joiner', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 5, 'hr',
         '{"off": ["cpr"], "custom": [{"label": "Reels", "col_type": "number"}]}'
  from public.departments d where d.code = 'performance_ads' $q$), '1',
  'HR saves J4 as an Ads employee: Cost per result off, a column "Reels" of their own');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set sheet_link = 'https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit'
   where id = 'f9220000-0000-4000-8000-000000000004' $q$), '22023', 'H-1: step ⑤ refuses a link that is already someone''s sheet');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set department_id = (select id from public.departments where code = 'social_media')
   where id = 'f9220000-0000-4000-8000-000000000004' $q$), '1', 'HR moves J4 to Social media after step ⑤');
select is((select sheet_columns::text from public.joiner_setups where id = 'f9220000-0000-4000-8000-000000000004'),
          '{"off": [], "custom": [{"label": "Reels (own)", "col_type": "number"}]}',
          'the choice now fits Social media: the Ads key is dropped, the clashing name is renamed');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  $q$ select public.create_joiner('f9220000-0000-4000-8000-000000000004')::text $q$) ~ '^[0-9a-f-]{36}$',
  'QA-3: Create works after the move');
select is((select count(*)::text || ' ' || count(*) filter (where c.label = 'Reels (own)')::text || ' '
                  || count(*) filter (where c.col_key = 'cpr')::text
           from public.work_sheet_columns c join public.work_sheets ws on ws.id = c.work_sheet_id
           join public.joiner_setups js on js.person_id = ws.person_id
           where js.id = 'f9220000-0000-4000-8000-000000000004'),
          '12 1 0', 'J4''s sheet: Social media''s 11 columns and "Reels (own)"');
-- The approval path (P1-T21 round 2): a role HR does not add alone.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, sheet_setup_by,
                                    sheet_columns)
  select 'f9220000-0000-4000-8000-000000000005', 'p1t22.lead@kigantoglobal.test', 'Lead Joiner', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 5, 'hr', '{"off": ["changes"]}'
  from public.departments d where d.code = 'performance_ads' $q$), '1', 'HR saves J5 as an Ads employee, Changes made off');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set role = 'team_lead', department_id = (select id from public.departments where code = 'social_media')
   where id = 'f9220000-0000-4000-8000-000000000005' $q$), '1', 'then makes J5 a Social media Team Lead');
select is((select sheet_columns::text from public.joiner_setups where id = 'f9220000-0000-4000-8000-000000000005'),
          '{"off": []}', 'the key the new template lacks is dropped');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  $q$ select coalesce(public.create_joiner('f9220000-0000-4000-8000-000000000005')::text, 'sent') $q$), 'sent',
  'QA-3: Create sends J5 for approval');
select is(pg_temp.value_as((select approver_id from public.joiner_setups where id = 'f9220000-0000-4000-8000-000000000005'),
  $q$ select public.decide_joiner_setup('f9220000-0000-4000-8000-000000000005', true) $q$), 'created',
  'QA-3: and the approval still works');
select is((select count(*)::int from public.work_sheet_columns c join public.work_sheets ws on ws.id = c.work_sheet_id
           join public.joiner_setups js on js.person_id = ws.person_id
           where js.id = 'f9220000-0000-4000-8000-000000000005'),
          13, 'J5''s sheet: the Social media Team Lead template''s 13 columns');

-- ---------------------------------------------------------------- who may open the sheet (security M-3, L-1, L-4)
select is((select access_changed_at from public.work_sheets where id = pg_temp.ws(1)), null::timestamptz, 'no access change waits for J1''s sheet');
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000009' where id = pg_temp.pid(1);
select is((select access_changed_at from public.work_sheets where id = pg_temp.ws(1)), now(),
          'M-3: J1''s manager changes: the sheet''s Google access is to be moved');
select is(pg_temp.as_service(format($q$
  select (j -> 'access' ->> 'writer') || ' | ' || (select string_agg(r, ',' order by r) from jsonb_array_elements_text(j -> 'access' -> 'readers') r)
  from jsonb_array_elements(public.sheets_sync_queue()) j where (j ->> 'work_sheet_id')::uuid = %L $q$, pg_temp.ws(1))),
  'p1t22.ads@kigantoglobal.test | isha.test@kigantoglobal.test,kavya.test@kigantoglobal.test',
  'the sync queue gives the set to move to: J1 writes; the new manager and HR read; the old manager is not in it');
select is(pg_temp.as_service(format($q$ select public.sheets_access_done(%L, %L)::text $q$,
          pg_temp.ws(1), (select access_changed_at::text from public.work_sheets where id = pg_temp.ws(1)))),
          'true', 'sync-sheets moved the permissions: the change is done');
select is(pg_temp.as_service(format($q$
  select count(*)::text from jsonb_array_elements(public.sheets_sync_queue()) j
  where (j ->> 'work_sheet_id')::uuid = %L and j -> 'access' <> 'null'::jsonb $q$, pg_temp.ws(1))),
  '0', 'and the next run does not move it again');
-- L-1: only addresses on an allowed company domain are shared with.
update public.allowed_email_domains set domain = 'elsewhere.test' where domain = 'kigantoglobal.test';
select is((select coalesce(sheets.writer_of(pg_temp.pid(1)), 'none') || ' ' || cardinality(sheets.readers_of(pg_temp.pid(1)))),
          'none 0', 'L-1: an address outside the allowed domains is never a writer or a reader');
update public.allowed_email_domains set domain = 'kigantoglobal.test' where domain = 'elsewhere.test';
-- L-4: an HR person whose access ended is not a reader, and every sheet's access is to be moved.
update public.people set exit_on = work.local_date(now()) - 1 where id = 'a0000000-0000-4000-8000-000000000011';
select is((select array_to_string(sheets.readers_of(pg_temp.pid(1)), ',')), 'isha.test@kigantoglobal.test',
          'L-4: people without access (an HR person who left) are not readers');
select is((select access_changed_at from public.work_sheets where id = pg_temp.ws(1)), now(),
          'M-3: an HR person leaving moves the access of every sheet');

-- ---------------------------------------------------------------- cells
select is((select string_agg(coalesce(v.value::text, 'x') || '/' || coalesce(v.error, '-'), ' ; ')
           from (values ('money'::public.sheet_column_type, '₹1,25,000.50'), ('money', 'Rs 4200'), ('number', '7.5'),
                        ('number', '12 apples'), ('date', '24/11/2026'), ('yes_no', 'Yes'), ('list', 'meta')) t(ty, raw),
                lateral sheets.check_cell(t.ty, true, '{Meta,Google}', null, t.raw, date '2026-12-24') v),
          '12500050/- ; 420000/- ; 7.5/- ; x/Not a number: write digits only, for example 12 or 7.5 ; "2026-11-24"/- ; true/- ; "Meta"/-',
          'cells: rupees with Indian grouping to paise, numbers, DD/MM/YYYY dates, yes/no, list spelling');

select * from finish();
rollback;
