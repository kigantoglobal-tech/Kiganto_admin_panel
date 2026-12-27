-- P1-T04: Platform module RLS (attachments, integration_connections, sync_runs, imports, settings,
-- saved_views, audit_log), for the 14 seeded users, and the audit decision:
--   * audit_log: the Founder reads every row; the Portal Admin reads only the rows of its configuration
--     tables (private.portal_admin_audit_tables: never attachments or saved_views); nobody else reads
--     any; INSERT and UPDATE refuse everyone.
--   * Hidden columns in the trail: masked in the trigger (people.auth_user_id and
--     people_private.documents_due_on added to audit.secret_columns), and row filtering for the Portal
--     Admin, whose tables have no hidden column (pinned in 03_policy_shape_t04).
--   * settings.working_hours and settings.timezone: only the Founder and the Business Head.
-- settings is seeded (26 keys); every other row is a fictional fixture in a rolled-back transaction.
-- Expected counts are worked out in the comments.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(50);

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
-- Seeded rows
-- =====================================================================================================
select is((select count(*)::int from public.settings), 26, 'seed: 26 settings keys (seed/reference.sql)');
select is(pg_temp.matrix('select 1 from public.settings'), pg_temp.everyone('26'), 'settings: everyone signed in reads all 26');

-- =====================================================================================================
-- settings writes (BUILD_PLAN P1-T04: only the Founder and the Business Head change working_hours and
-- timezone)
-- =====================================================================================================
select is(pg_temp.matrix($q$ update public.settings set value = '{"start": "09:30", "end": "18:30"}' where key = 'working_hours' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'settings.working_hours: only the Founder and the Business Head');
select is(pg_temp.matrix($q$ update public.settings set value = '"Asia/Kolkata"' where key = 'timezone' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'settings.timezone: only the Founder and the Business Head');
select is(pg_temp.matrix($q$ update public.settings set value = '{"min_monthly_per_category_paise": 4000000, "min_per_deed_paise": 10000000}' where key = 'billing_rules' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'settings.billing_rules: Founder, Business Head');
-- The Portal Admin's keys: joiner_tools, notification_email_delay_min, people_sheets_folder,
-- sheet_sync_minutes.
select is(pg_temp.matrix($q$ update public.settings set value = '20' where key = 'sheet_sync_minutes' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'), 'settings.sheet_sync_minutes: Founder, BH, the Portal Admin');
select is(pg_temp.matrix($q$ update public.settings set value = value
                             where key in ('joiner_tools', 'notification_email_delay_min', 'people_sheets_folder', 'sheet_sync_minutes') $q$),
  pg_temp.want('4 4 0 0 0 0 0 0 0 0 0 0 0 4'), 'settings: the Portal Admin changes its 4 platform keys');
select is(pg_temp.matrix('update public.settings set value = value'),
  pg_temp.want('26 26 0 0 0 0 0 0 0 0 0 0 0 4'), 'settings: Founder and BH change all 26 keys; the Portal Admin 4; nobody else any');
select is(pg_temp.matrix($q$ update public.settings set key = 't04_renamed' where key = 'sheet_sync_minutes' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 0 0 0 0 0 42501'), 'nobody renames a key (R2: the Portal Admin; P4-T11: the Founder and the Business Head)');
select is(pg_temp.matrix($q$ insert into public.settings (key, value) values ('t04_new', '1') $q$),
  pg_temp.everyone('42501'), 'settings insert: nobody (keys are seeded)');

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres. Each audited write below adds one audit_log row with
-- at = now() (the transaction time); the harness's people link added 14 people rows the same way.
-- =====================================================================================================
-- Audited here: settings 2 updates; integration_connections 1; imports 2; attachments 3; saved_views 3;
-- people_private 1 insert and 1 update. sync_runs is not audited (audit.excluded_tables).
update public.settings set value = to_jsonb('t04-sheet'::text) where key = 'sheet_sync_minutes';
update public.settings set value = to_jsonb('t04-hours'::text) where key = 'working_hours';
insert into public.integration_connections (id, provider, account_ref, secret_ref) values
  ('23000000-0000-4000-8000-000000000001', 'google_sheets', 't04-sheets', 'vault:t04-placeholder');
insert into public.sync_runs (id, provider, job) values
  ('23100000-0000-4000-8000-000000000001', 'google_sheets', 'sync-sheets');
insert into public.imports (id, sheet, file_name, created_by) values
  ('23200000-0000-4000-8000-000000000001', 'people', 'people.csv', 'a0000000-0000-4000-8000-000000000011'),
  ('23200000-0000-4000-8000-000000000002', 'brands', 'brands.csv', 'a0000000-0000-4000-8000-000000000008');
-- AT1 on task 1; AT2 on the Head of Sales (a person record); AT3 on an unknown record type.
insert into public.attachments (id, record_type, record_id, storage_path, name) values
  ('23300000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 't04/brief.pdf', 'brief.pdf'),
  ('23300000-0000-4000-8000-000000000002', 'person', 'a0000000-0000-4000-8000-000000000005', 't04/offer.pdf', 'offer.pdf'),
  ('23300000-0000-4000-8000-000000000003', 'page', 'b0000000-0000-4000-8000-000000000001', 't04/page.png', 'page.png');
-- SV1 TL, shared; SV2 Employee, private; SV3 Head of Sales, shared.
insert into public.saved_views (id, person_id, page_key, name, filters, shared) values
  ('23400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'tasks', 'My team', '{}', true),
  ('23400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'tasks', 'Mine', '{}', false),
  ('23400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005', 'pipeline', 'Hot deals', '{}', true);
insert into public.people_private (person_id, documents_due_on) values ('a0000000-0000-4000-8000-000000000010', '2027-01-02');
update public.people_private set documents_due_on = '2027-01-03' where person_id = 'a0000000-0000-4000-8000-000000000010';
-- An event without a table (P1-T05 allows sign_in, export and impersonate_view by direct insert).
insert into public.audit_log (actor_id, action) values ('a0000000-0000-4000-8000-000000000010', 'sign_in');

-- =====================================================================================================
-- attachments (as the record, can_see_record run as the caller)
-- =====================================================================================================
-- AT1: readers of task 1 (founder bh dmh am tl emp). AT2, on the Head of Sales's person record: a
-- personal document, so people_private's content readers, HR only (round 2, coordinator's decision on
-- H-2; it was can_see_person: founder bh hr hos).
-- AT3: an unknown record type is refused.
select is(pg_temp.matrix('select 1 from public.attachments'),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 1 0 0 0'), 'attachments: the record''s content readers (a person: HR); unknown record types to nobody (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 't04/x.pdf', 'x.pdf') $q$),
  pg_temp.everyone('42501'), 'attachments insert: nobody until the storage work (P1-T09)');
select is(pg_temp.matrix('update public.attachments set name = name'), pg_temp.everyone('42501'), 'attachments update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- =====================================================================================================
-- integrations, sync runs, imports
-- =====================================================================================================
select is(pg_temp.matrix('select 1 from public.integration_connections'),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'), 'integration_connections: the Founder, the Business Head (user decision 2026-12-25) and the Portal Admin');
select is(pg_temp.matrix($q$ insert into public.integration_connections (provider, account_ref) values ('meta', '1234567') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1'), 'integration_connections insert: the Portal Admin (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.integration_connections set account_ref = 't04@kigantoglobal.test' where id = '23000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'), 'integration_connections update: the Portal Admin (last_error is the system''s since P3-T01) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix('select 1 from public.sync_runs'),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'), 'sync_runs: Founder, BH, the Portal Admin');
select is(pg_temp.matrix($q$ insert into public.sync_runs (provider, job) values ('meta', 'x') $q$),
  pg_temp.everyone('42501'), 'sync_runs insert: jobs only');
select is(pg_temp.matrix('update public.sync_runs set error = error'), pg_temp.everyone('42501'), 'sync_runs update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');
-- IM1 by HR (people), IM2 by the AM (brands, from before round 2): the uploader; the Founder, the
-- Business Head (docs/04 §3 R; round 2, QA D-2) and the Portal Admin read all.
select is(pg_temp.matrix('select 1 from public.imports'),
  pg_temp.want('2 2 0 0 0 0 0 1 0 0 1 0 0 2'), 'imports: the uploader, the Founder, the Business Head, the Portal Admin');
-- Upload (round 2, QA D-2, docs/04 §3): the Portal Admin any sheet, Finance the billing sheets, HR the
-- people sheets (24_security_r2 has each). tasks.csv is none of those, so only the Portal Admin.
-- Since P1-T18 round 2 (security L-1) an upload is made only through public.import_start (the sheet rule
-- and the rate limit); nobody inserts into imports directly.
select is(pg_temp.matrix($q$ select 1 from (select public.import_start('tasks', 'tasks.csv') r) x where r ->> 'ok' = 'true' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'),
  'imports upload (import_start) of tasks.csv: the Portal Admin only (docs/04 §3; no longer HR, AM, TL, Sales Ops) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.imports (sheet, file_name, created_by) values ('tasks', 'tasks.csv', public.current_person_id()) returning id $q$),
  pg_temp.everyone('42501'), 'imports insert (own name): nobody inserts directly (P1-T18 round 2, import_start only)');
-- No import in someone else's name: a direct insert naming HR is refused to everyone (P1-T18 round 2),
-- and import_start always writes the caller as created_by.
select is(pg_temp.matrix($q$ with i as (insert into public.imports (sheet, file_name, created_by)
                                          values ('tasks', 'tasks.csv', 'a0000000-0000-4000-8000-000000000011') returning created_by)
                             select 1 from i where i.created_by = public.current_person_id() $q$),
  pg_temp.everyone('42501'),
  'imports insert naming HR: refused to everyone (P1-T18 round 2: import_start only, in the caller''s name)');
select is(pg_temp.matrix($q$ update public.imports set status = 'cancelled' where id = '23200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'imports update (IM1): the uploader only');

-- =====================================================================================================
-- saved_views
-- =====================================================================================================
-- SV1 (TL, shared): tl; emp (home social media). SV2 (emp, private): emp. SV3 (hos, shared): hos; exec
-- (home sales). Nobody else has those departments among department_ids(true).
select is(pg_temp.matrix('select 1 from public.saved_views'),
  pg_temp.want('0 0 0 0 1 1 0 0 1 2 0 0 0 0'), 'saved_views: the owner; the owner''s department when shared');
select is(pg_temp.matrix($q$ insert into public.saved_views (person_id, page_key, name, filters) values (public.current_person_id(), 'tasks', 't04', '{}') returning id $q$),
  pg_temp.everyone('1'), 'saved_views insert: own');
select is(pg_temp.matrix($q$ insert into public.saved_views (person_id, page_key, name, filters, shared)
    values ('a0000000-0000-4000-8000-000000000009', 'tasks', 't04', '{}', true) returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'), 'saved_views insert in the TL''s name: only the TL');
select is(pg_temp.matrix($q$ update public.saved_views set name = 'Team' where id = '23400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 1 0 0 0 0 0'), 'saved_views update (SV1): the owner; the Employee reads it but cannot change it');
select is(pg_temp.matrix($q$ update public.saved_views set person_id = 'a0000000-0000-4000-8000-000000000010' where id = '23400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 42501 0 0 0 0 0'), 'saved_views: the owner cannot hand a view to someone else');

-- =====================================================================================================
-- audit_log (BUILD_PLAN P1-T04)
-- =====================================================================================================
-- Every row, seeded or new: the Founder all of them, the Portal Admin those of its table list, nobody
-- else any (computed as postgres, below the signed-in calls). P1-T04b (P1-T09 security I-2): the rows of
-- an attachment whose record content the Founder does not read on its own table (AT2 on a person: HR's;
-- AT3 of an unknown record type: nobody's) are not readable in the trail either.
select is(pg_temp.matrix('select 1 from public.audit_log'),
  pg_temp.want(format('%1$s %1$s 0 0 0 0 0 0 0 0 0 0 0 %2$s',
    (select count(*) from public.audit_log)
      - (select count(*) from public.audit_log where table_name = 'attachments'
         and record_id in ('23300000-0000-4000-8000-000000000002', '23300000-0000-4000-8000-000000000003')),
    (select count(*) from public.audit_log
     where table_name in ('alert_rules', 'allowed_email_domains', 'business_units', 'departments', 'imports',
                          'integration_connections', 'role_profiles', 'sectors', 'services', 'settings')))),
  'audit_log: the Founder reads every row; the Portal Admin only its configuration tables; nobody else (P2-T11: the Business Head reads as the Founder)');
-- This test's rows, counted from the fixtures above (at = now()):
--   settings 2, integration_connections 1, imports 2 (Portal Admin tables: 5);
--   attachments 3, saved_views 3, people_private 2 (not the Portal Admin's). The Founder reads 11: not
--   the rows of AT2 and AT3 (P1-T04b, see above).
select is(pg_temp.matrix($q$ select 1 from public.audit_log where at = now()
                             and table_name in ('settings', 'integration_connections', 'imports', 'attachments', 'saved_views', 'people_private') $q$),
  pg_temp.want('11 11 0 0 0 0 0 0 0 0 0 0 0 5'), 'audit_log: this test''s fixture rows (13), of which the Founder reads 11 and the Portal Admin 5 (P2-T11: the Business Head too)');
select is(pg_temp.matrix($q$ select 1 from public.audit_log where table_name in ('attachments', 'saved_views') $q$),
  pg_temp.want(format('%1$s %1$s 0 0 0 0 0 0 0 0 0 0 0 0',
    (select count(*) from public.audit_log where table_name in ('attachments', 'saved_views'))
      - (select count(*) from public.audit_log where table_name = 'attachments'
         and record_id in ('23300000-0000-4000-8000-000000000002', '23300000-0000-4000-8000-000000000003')))),
  'audit_log: the Portal Admin never reads attachments or saved_views rows (the Founder: all but AT2''s and AT3''s; P2-T11: the Business Head as the Founder)');
select is(pg_temp.matrix($q$ select 1 from public.audit_log where action = 'sign_in' and at = now() $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'audit_log: events without a table go to the Founder only (not even the person who signed in) (P2-T11: the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.audit_log (action) values ('sign_in') $q$),
  pg_temp.everyone('42501'), 'audit_log insert: refused to everyone');
select is(pg_temp.matrix($q$ update public.audit_log set action = action $q$),
  pg_temp.everyone('42501'), 'audit_log update: refused to everyone (no privilege; the policy is false as well)');

-- What an entry held is read through audit_images (P5-T01, L-1).
-- Hidden column values in the trail (masking). The Founder reads every audit row, so a hidden column the
-- Founder may not read must be masked in the images.
--   people.auth_user_id (nobody reads it): the 14 rows of the harness's people link all say
--   "[masked, changed]".
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ select 1 from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where table_name = 'people' and at = now() and after ->> 'auth_user_id' = '[masked, changed]' $q$),
  '14', 'audit: people.auth_user_id is masked in all 14 link rows the Founder reads');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ select 1 from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where table_name = 'people'
        and (coalesce(after ->> 'auth_user_id', '[masked]') not like '[masked%' or coalesce(before ->> 'auth_user_id', '[masked]') not like '[masked%') $q$),
  '0', 'audit: no people row shows an auth_user_id value');
--   people_private.documents_due_on (HR only): insert "[masked]", update "[masked, changed]".
select is(array(select coalesce(before ->> 'documents_due_on', 'null') || ' -> ' || (after ->> 'documents_due_on')
                from public.audit_log where table_name = 'people_private' and at = now() order by id),
  array['null -> [masked]', '[masked] -> [masked, changed]'], 'audit: people_private.documents_due_on is masked');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ select 1 from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where table_name = 'people_private' and at = now() and after::text like '%2027-01-0%' $q$),
  '0', 'audit: the Founder never sees the documents_due_on date in the trail');
--   The trigger on these two tables carries the new arguments (audit.attach_all ran again).
select ok((select pg_get_triggerdef(t.oid) like '%auth_user_id%' from pg_trigger t
           where t.tgrelid = 'public.people'::regclass and t.tgfoid = 'audit.log_row_change'::regproc),
  'audit trigger on people masks auth_user_id');
select ok((select pg_get_triggerdef(t.oid) like '%documents_due_on%' from pg_trigger t
           where t.tgrelid = 'public.people_private'::regclass and t.tgfoid = 'audit.log_row_change'::regproc),
  'audit trigger on people_private masks documents_due_on');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('attachments'), ('integration_connections'), ('sync_runs'), ('imports'), ('settings'), ('saved_views'), ('audit_log');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 7 platform tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Founder reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
-- The today check leaves audit_log out: setting and restoring exit_on writes people audit rows, which
-- the Founder reads.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000001', array(select t from mod where t <> 'audit_log'), 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000001', array(select t from mod where t <> 'audit_log')),
  'exit_on today (IST): the Founder keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000001', array(select t from mod), -1),
          pg_temp.each(array(select t from mod), ' 0'),
  'exit_on passed, status unchanged: the Founder reads nothing in every platform table, audit_log included');
select is(pg_temp.run_on('a0000000-0000-4000-8000-000000000001', -1,
    $q$ update public.settings set value = value where key = 'timezone' $q$),
  '0', 'exit_on passed: the Founder cannot write settings (0 rows)');

-- The Portal Admin reads rows in every platform table except attachments; the Founder reads all 7. Both
-- exit; then nothing.
update public.people set employment_status = 'exited'
where id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000014');
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000001', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Founder: 0 rows in every platform table, audit_log included');
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000014', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Portal Admin: 0 rows in every platform table');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.settings set value = value where key = 'timezone' $q$),
  '0', 'exited Founder: cannot change settings');

select * from finish();
rollback;
