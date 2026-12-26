-- P1-T05b: audit and grants hardening (BUILD_PLAN P1-T05b, migration *_05b_hardening.sql).
-- One section per item of the task:
--   1. service_role has no TRIGGER, REFERENCES or TRUNCATE in public (now and on tables created later);
--   2. audit_log event rows carry no before or after image (42501), and the triggers still log everything;
--   3. created_by and updated_by (current_person_id()), created_at and updated_at (now()) are stamped for
--      authenticated callers;
--   4. authenticated has no UPDATE (setval) on sequences in public (now and later);
--   5. no auth_hooks function is executable by PUBLIC (pinned list);
--   6. supabase_admin's default privileges cannot be changed by the migration role (01_grants guards).
-- Fictional rows only, inside a rolled-back transaction (test rows may be deleted, LOG.md P1-T05).
-- Sign-in is simulated with request.jwt.claims. Objects added by the migration are looked up through the
-- catalog (not cast with ::regprocedure), so this file runs, and fails, against the code before it.
begin;
select plan(55);

update public.people set auth_user_id = id where id::text like 'a0000000-0000-4000-8000-0000000000%';
create function pg_temp.sign_in(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.set(k text, v text) returns void language sql as $$
  select set_config(k, v, true);
$$;
-- Founder, Account Manager, HR (supabase/seed.sql).
create function pg_temp.founder() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.am() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000008'::uuid $$;
create function pg_temp.hr() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000011'::uuid $$;
create function pg_temp.holiday(d date) returns public.holidays language sql as $$
  select * from public.holidays where day = d;
$$;
create function pg_temp.last_audit() returns public.audit_log language sql as $$
  select * from public.audit_log order by id desc limit 1;
$$;

-- =====================================================================================================
-- 1. service_role: no TRIGGER, REFERENCES or TRUNCATE in public
-- =====================================================================================================
select is_empty(
  $$ select c.relname || ' ' || x.priv from pg_class c
     cross join unnest(array['TRUNCATE', 'REFERENCES', 'TRIGGER']) x(priv)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('service_role', c.oid, x.priv) $$,
  'service_role: no TRUNCATE, REFERENCES or TRIGGER on any table or view in public');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_any_column_privilege('service_role', c.oid, 'REFERENCES') $$,
  'service_role: no column-level REFERENCES either');
select is_empty(
  $$ select a.privilege_type
     from pg_default_acl d cross join aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
       and d.defaclobjtype = 'r' and a.grantee = 'service_role'::regrole
       and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER') $$,
  'default privileges: no TRUNCATE, REFERENCES or TRIGGER for service_role on tables postgres creates later in public');
select ok(has_table_privilege('service_role', 'public.brands', 'SELECT')
          and has_table_privilege('service_role', 'public.brands', 'INSERT')
          and has_table_privilege('service_role', 'public.brands', 'UPDATE')
          and has_table_privilege('service_role', 'public.brands', 'DELETE'),
  'service_role keeps SELECT, INSERT, UPDATE and DELETE (edge functions)');

create table public.t05b_probe (id int primary key);
select is(has_table_privilege('service_role', 'public.t05b_probe', 'TRUNCATE')
          or has_table_privilege('service_role', 'public.t05b_probe', 'REFERENCES')
          or has_table_privilege('service_role', 'public.t05b_probe', 'TRIGGER'),
  false, 'a table created later: service_role has no TRUNCATE, REFERENCES or TRIGGER');
select ok(has_table_privilege('service_role', 'public.t05b_probe', 'SELECT')
          and has_table_privilege('service_role', 'public.t05b_probe', 'INSERT')
          and has_table_privilege('service_role', 'public.t05b_probe', 'UPDATE')
          and has_table_privilege('service_role', 'public.t05b_probe', 'DELETE'),
  'a table created later: service_role keeps SELECT, INSERT, UPDATE and DELETE');

-- The attack itself (P1-T05 QA round 2, G3c): service_role plants a trigger on a public table.
create function pg_temp.t05b_planted() returns trigger language plpgsql as $$ begin return new; end $$;
set local role service_role;
select throws_ok(
  $$ create trigger t05b_planted before update on public.brands for each row execute function pg_temp.t05b_planted() $$,
  '42501', null, 'service_role cannot create a trigger on a public table (brands)');
select throws_ok(
  $$ create trigger t05b_planted before insert on public.t05b_probe for each row execute function pg_temp.t05b_planted() $$,
  '42501', null, 'service_role cannot create a trigger on a table created later');
select throws_ok($$ truncate public.saved_views $$, '42501', null, 'service_role cannot truncate a public table');
reset role;
select is((select count(*)::int from pg_trigger where tgname = 't05b_planted'), 0, 'no planted trigger exists');

-- =====================================================================================================
-- 2. audit_log: events carry no images; the triggers still log every action
-- =====================================================================================================
set local role service_role;
-- P1-T04b (P1-T05b security L2): service_role inserts only actor_id, actor_role, action, table_name,
-- record_id and ip, so an image is now refused by the column privilege before the trigger runs.
select throws_ok($$ insert into public.audit_log (action, table_name, before) values ('export', 'brands', '{"name": "x"}') $$,
  '42501', 'permission denied for table audit_log',
  'service_role: an export event with a before image is refused (no INSERT privilege on before since P1-T04b)');
select throws_ok($$ insert into public.audit_log (action, after) values ('sign_in', '{"role": "founder"}') $$,
  '42501', null, 'service_role: a sign_in event with an after image is refused');
select throws_ok($$ insert into public.audit_log (action, table_name, record_id, before, after)
                    values ('impersonate_view', 'people', 'a0000000-0000-4000-8000-000000000008', '{}', '{}') $$,
  '42501', null, 'service_role: an impersonate_view event with both images is refused');
select throws_ok($$ insert into public.audit_log (action, after) values ('export', 'null'::jsonb) $$,
  '42501', null, 'service_role: a jsonb null image is still an image (refused)');
select lives_ok($$ insert into public.audit_log (action, table_name) values ('export', 'brands') $$,
  'service_role: an export event without images still goes in');
select lives_ok($$ insert into public.audit_log (action) values ('sign_in') $$,
  'service_role: a sign_in event without images still goes in');
select lives_ok($$ insert into public.audit_log (action, table_name, record_id)
                   values ('impersonate_view', 'people', 'a0000000-0000-4000-8000-000000000008') $$,
  'service_role: an impersonate_view event without images still goes in');
select throws_ok($$ insert into public.audit_log (action, table_name) values ('update', 'brands') $$,
  '42501', 'audit_log: a direct insert may only record sign_in, export or impersonate_view, not update',
  'service_role: a change-history row is still refused, with P1-T05''s message');
reset role;
select throws_ok($$ insert into public.audit_log (action, after) values ('export', '{"rows": 3}') $$,
  '42501', null, 'postgres typing an event with an image: refused');

-- The trigger path (owner, inside a trigger) is where P1-T06's sign-in record comes from. An event
-- written there still carries no image, and only change history may use the path for anything else.
create temp table t05b_fire (action text, after jsonb);
create function pg_temp.t05b_write_audit() returns trigger language plpgsql as $$
begin
  insert into public.audit_log (actor_id, action, table_name, record_id, after)
  values (pg_temp.am(), new.action, 'people', pg_temp.am(), new.after);
  return null;
end $$;
create trigger t05b_write_audit after insert on t05b_fire for each row execute function pg_temp.t05b_write_audit();
select lives_ok($$ insert into t05b_fire values ('sign_in', null) $$,
  'the owner inside a trigger may write a sign_in event without images (P1-T06''s record_sign_in path)');
select throws_ok($$ insert into t05b_fire values ('sign_in', '{"email": "x@example.test"}') $$,
  '42501', 'audit_log: an event (sign_in) carries no before or after image',
  'the owner inside a trigger: a sign_in event with an after image is refused');
select throws_ok($$ insert into t05b_fire values ('forged', null) $$,
  '42501', null, 'the owner inside a trigger: an action that is neither an event nor a change is refused');

-- Every action is still logged by the audit triggers: postgres, service_role and authenticated.
select pg_temp.set('test.mark', (select max(id)::text from public.audit_log));
insert into public.holidays (day, name) values ('2031-03-03', 'T05b holiday');
update public.holidays set name = 'T05b holiday 2' where day = '2031-03-03';
delete from public.holidays where day = '2031-03-03';
truncate public.saved_views;
set local role service_role;
insert into public.holidays (day, name) values ('2031-03-04', 'T05b holiday');
update public.holidays set name = 'T05b holiday 2' where day = '2031-03-04';
delete from public.holidays where day = '2031-03-04';
reset role;
create policy t05b_any on public.holidays for all to authenticated using (true) with check (true);
select pg_temp.sign_in(pg_temp.am());
set local role authenticated;
insert into public.holidays (day, name) values ('2031-03-05', 'T05b holiday');
update public.holidays set name = 'T05b holiday 2' where day = '2031-03-05';
reset role;
select pg_temp.set('request.jwt.claims', '');
select is(
  array(select action || ' ' || table_name || ' ' || coalesce(actor_id::text, '-') from public.audit_log
        where id > current_setting('test.mark')::bigint order by id),
  array['insert holidays -', 'update holidays -', 'delete holidays -', 'truncate saved_views -',
        'insert holidays -', 'update holidays -', 'delete holidays -',
        'insert holidays a0000000-0000-4000-8000-000000000008', 'update holidays a0000000-0000-4000-8000-000000000008'],
  'the audit triggers still log insert, update, delete and truncate (postgres, service_role, authenticated)');

-- =====================================================================================================
-- 3. created_by, created_at, updated_by, updated_at stamped for authenticated callers
-- =====================================================================================================
-- Structure: every public table with any of the four columns has _stamp_actor, BEFORE INSERT OR UPDATE
-- FOR EACH ROW (tgtype 23 = row 1 + before 2 + insert 4 + update 16), enabled, calling audit.stamp_actor
-- with the table's stamped columns in name order. A table added later fails here until audit.attach_all()
-- runs.
create temp view t05b_actor_tables as
  select c.oid, c.relname::text as t,
         (select string_agg(a.attname::text || '\000', '' order by a.attname) from pg_attribute a
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
            and a.attname in ('created_at', 'created_by', 'updated_at', 'updated_by')) as args
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                  and a.attname in ('created_at', 'created_by', 'updated_at', 'updated_by'));
select is((select count(*)::int || ' tables, ' || count(*) filter (where args = 'created_at\000created_by\000updated_at\000updated_by\000') || ' with all four'
           from t05b_actor_tables),
  '101 tables, 101 with all four', '101 public tables have the stamped columns, each all four of them');
select is(
  array(select x.t from t05b_actor_tables x
        where not exists (select 1 from pg_trigger tg join pg_proc p on p.oid = tg.tgfoid
                          where tg.tgrelid = x.oid and tg.tgname = '_stamp_actor' and tg.tgtype = 23
                            and tg.tgenabled = 'O' and p.pronamespace = 'audit'::regnamespace
                            and p.proname = 'stamp_actor' and encode(tg.tgargs, 'escape') = x.args)
        order by 1),
  '{}'::text[], 'every such table has _stamp_actor with all its stamped columns as arguments (created_at, created_by, updated_at, updated_by)');
select is(
  array(select tg.tgrelid::regclass::text from pg_trigger tg
        where tg.tgname = '_stamp_actor' and tg.tgrelid not in (select oid from t05b_actor_tables) order by 1),
  '{}'::text[], 'no other table has it');
-- Order: _stamp_actor fires first of the BEFORE ROW triggers (row bit 1, before bit 2, not instead 64),
-- so the guard triggers see the stamped values. Trigger names are compared bytewise, as Postgres does.
select is(
  array(select x.t from t05b_actor_tables x
        where (select min(tg.tgname::text collate "C") from pg_trigger tg
               where tg.tgrelid = x.oid and not tg.tgisinternal and tg.tgtype & 67 = 3) is distinct from '_stamp_actor'
        order by 1),
  '{}'::text[], '_stamp_actor is the first BEFORE ROW trigger of every table that has it (people: before guard_people)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'audit'::regnamespace and p.proname = 'stamp_actor'
       and (p.prosecdef or p.proconfig is distinct from array['search_path=public, pg_temp']
            or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
            or has_function_privilege('service_role', p.oid, 'EXECUTE')) $$,
  'audit.stamp_actor: security invoker (current_user is the caller), search_path = public, pg_temp, no API grant');

-- Behaviour, on holidays (a temporary policy lets any signed-in person write; RLS is not under test).
-- The four values print as "<created_by> <created_at> / <updated_by> <updated_at>", with people as hr, am,
-- founder and times as past-c, past-u (set by postgres below), forged (sent by a caller) or now (the
-- transaction time, which is what the column defaults and the stamp use).
create function pg_temp.t_created() returns timestamptz language sql immutable as $$ select '2030-01-01 00:00:00+00'::timestamptz $$;
create function pg_temp.t_updated() returns timestamptz language sql immutable as $$ select '2030-01-02 00:00:00+00'::timestamptz $$;
create function pg_temp.t_forged() returns timestamptz language sql immutable as $$ select '2001-01-01 00:00:00+00'::timestamptz $$;
create function pg_temp.plabel(p uuid) returns text language sql as $$
  select case p when pg_temp.hr() then 'hr' when pg_temp.am() then 'am' when pg_temp.founder() then 'founder'
                else coalesce(p::text, 'null') end;
$$;
create function pg_temp.tlabel(t timestamptz) returns text language sql as $$
  select case t when pg_temp.t_created() then 'past-c' when pg_temp.t_updated() then 'past-u'
                when pg_temp.t_forged() then 'forged' when now() then 'now' else coalesce(t::text, 'null') end;
$$;
create function pg_temp.stamps(d date) returns text language sql as $$
  select pg_temp.plabel(h.created_by) || ' ' || pg_temp.tlabel(h.created_at) || ' / ' || pg_temp.plabel(h.updated_by) || ' ' || pg_temp.tlabel(h.updated_at)
  from public.holidays h where h.day = d;
$$;
create function pg_temp.stamps(j jsonb) returns text language sql as $$
  select pg_temp.plabel((j ->> 'created_by')::uuid) || ' ' || pg_temp.tlabel((j ->> 'created_at')::timestamptz) || ' / '
      || pg_temp.plabel((j ->> 'updated_by')::uuid) || ' ' || pg_temp.tlabel((j ->> 'updated_at')::timestamptz);
$$;

-- Rows made by postgres with past times and HR as author: supplied values are kept for postgres.
insert into public.holidays (day, name, created_by, created_at, updated_by, updated_at) values
  ('2031-04-01', 'T05b row', pg_temp.hr(), pg_temp.t_created(), pg_temp.hr(), pg_temp.t_updated()),
  ('2031-04-04', 'T05b quiet row', pg_temp.hr(), pg_temp.t_created(), pg_temp.hr(), pg_temp.t_updated()),
  ('2031-04-05', 'T05b postgres row', pg_temp.hr(), pg_temp.t_created(), pg_temp.hr(), pg_temp.t_updated());
select is(pg_temp.stamps('2031-04-01'::date), 'hr past-c / hr past-u', 'postgres insert: supplied authors and times are kept');

-- The Account Manager inserts with all four forged (the Founder, 2001).
select pg_temp.sign_in(pg_temp.am());
set local role authenticated;
insert into public.holidays (day, name, created_by, created_at, updated_by, updated_at)
  values ('2031-04-02', 'T05b AM row', pg_temp.founder(), pg_temp.t_forged(), pg_temp.founder(), pg_temp.t_forged());
reset role;
select is(pg_temp.stamps('2031-04-02'::date), 'am now / am now',
  'authenticated insert: authors are the caller and times are now, whatever was sent');

-- The Account Manager renames HR's row and tries to rewrite all four.
set local role authenticated;
update public.holidays set name = 'T05b row, renamed', created_by = pg_temp.founder(), created_at = pg_temp.t_forged(),
                           updated_by = pg_temp.founder(), updated_at = pg_temp.t_forged()
  where day = '2031-04-01';
reset role;
select is(pg_temp.stamps('2031-04-01'::date), 'hr past-c / am now',
  'authenticated update: created_by and created_at never change; updated_by is the caller and updated_at now');
select is(pg_temp.stamps((pg_temp.last_audit()).after), 'hr past-c / am now', 'the audit row''s after image holds the stamped values');

-- The Founder runs a no-op update and an update that only forges the four columns: nothing changes.
select pg_temp.sign_in(pg_temp.founder());
select pg_temp.set('test.mark', (select max(id)::text from public.audit_log));
set local role authenticated;
update public.holidays set name = name where day = '2031-04-04';
update public.holidays set created_by = pg_temp.founder(), created_at = pg_temp.t_forged(),
                           updated_by = pg_temp.founder(), updated_at = pg_temp.t_forged()
  where day = '2031-04-04';
reset role;
select is(pg_temp.stamps('2031-04-04'::date), 'hr past-c / hr past-u',
  'a no-op or forge-only update keeps all four (updated_by and updated_at move only on a real change)');
select is((select max(id)::text from public.audit_log), current_setting('test.mark'),
  'a no-op or forge-only update by authenticated writes no audit row');

-- Upsert by the Founder: the conflict update keeps the creation columns and stamps the change columns.
set local role authenticated;
insert into public.holidays (day, name, created_by, created_at, updated_by, updated_at)
  values ('2031-04-01', 'T05b upsert', pg_temp.am(), pg_temp.t_forged(), pg_temp.am(), pg_temp.t_forged())
  on conflict (day) do update set name = excluded.name, created_by = excluded.created_by, created_at = excluded.created_at,
                                  updated_by = excluded.updated_by, updated_at = excluded.updated_at;
reset role;
select is(pg_temp.stamps('2031-04-01'::date), 'hr past-c / founder now',
  'authenticated upsert: creation columns kept, updated_by the caller, updated_at now');

-- A security definer function (owned by postgres) called by a signed-in person records that person.
create function pg_temp.t05b_definer_rename(d date, n text) returns void language sql security definer as $$
  update public.holidays set name = n, updated_by = 'a0000000-0000-4000-8000-000000000011',
                             updated_at = '2001-01-01 00:00:00+00', created_at = '2001-01-01 00:00:00+00'
  where day = d;
$$;
select pg_temp.sign_in(pg_temp.am());
set local role authenticated;
select pg_temp.t05b_definer_rename('2031-04-04', 'T05b via definer');
reset role;
select is(pg_temp.stamps('2031-04-04'::date), 'hr past-c / am now',
  'a definer function called by authenticated: the caller and now, not the values the function wrote');

-- service_role and postgres keep what they supply, on insert and on update.
set local role service_role;
insert into public.holidays (day, name, created_by, created_at, updated_by, updated_at)
  values ('2031-04-03', 'T05b service row', pg_temp.hr(), pg_temp.t_created(), pg_temp.founder(), pg_temp.t_updated());
update public.holidays set created_by = pg_temp.am(), created_at = pg_temp.t_forged(), updated_by = pg_temp.am(),
                           updated_at = pg_temp.t_forged()
  where day = '2031-04-01';
reset role;
select is(pg_temp.stamps('2031-04-03'::date), 'hr past-c / founder past-u', 'service_role insert: supplied authors and times are kept');
select is(pg_temp.stamps('2031-04-01'::date), 'am forged / am forged', 'service_role update: supplied authors and times are kept');
-- postgres with a person's claims set but no role switch (seed, cron, e2e fixture): nothing stamped.
select pg_temp.sign_in(pg_temp.founder());
update public.holidays set name = 'T05b by postgres', created_by = pg_temp.founder(), updated_at = pg_temp.t_forged()
  where day = '2031-04-05';
select is(pg_temp.stamps('2031-04-05'::date), 'founder past-c / hr forged',
  'postgres update: values as supplied, the rest untouched');
select pg_temp.set('request.jwt.claims', '');

-- people: HR inserts a person (column grants) with a forged author and forged times.
create policy t05b_people on public.people for all to authenticated using (true) with check (true);
select pg_temp.sign_in(pg_temp.hr());
set local role authenticated;
-- (P1-T04b: an active person below the top always has a manager; the Business Head here.)
insert into public.people (id, work_email, full_name, role, unit_id, employment_status, manager_id, created_by, created_at, updated_by, updated_at)
  values ('c5b00000-0000-4000-8000-000000000001', 't05b.person@kigantoglobal.test', 'T05b Person', 'employee',
          (select unit_id from public.people where id = 'a0000000-0000-4000-8000-000000000011'), 'active',
          'a0000000-0000-4000-8000-000000000002',
          pg_temp.founder(), pg_temp.t_forged(), pg_temp.founder(), pg_temp.t_forged());
reset role;
select is((select pg_temp.plabel(created_by) || ' ' || pg_temp.tlabel(created_at) || ' / ' || pg_temp.plabel(updated_by) || ' ' || pg_temp.tlabel(updated_at)
           from public.people where id = 'c5b00000-0000-4000-8000-000000000001'),
  'hr now / hr now', 'people insert by HR: HR and now, not the forged Founder and 2001');
select pg_temp.set('request.jwt.claims', '');

-- =====================================================================================================
-- 4. authenticated: no UPDATE (setval) on sequences in public
-- =====================================================================================================
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
       and case when c.relkind = 'S' then has_sequence_privilege('authenticated', c.oid, 'UPDATE') end $$,
  'authenticated: no UPDATE on any sequence in public');
select is_empty(
  $$ select a.privilege_type
     from pg_default_acl d cross join aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
       and d.defaclobjtype = 'S' and a.grantee = 'authenticated'::regrole and a.privilege_type = 'UPDATE' $$,
  'default privileges: no UPDATE for authenticated on sequences postgres creates later in public');
create sequence public.t05b_probe_seq;
select is(has_sequence_privilege('authenticated', 'public.t05b_probe_seq', 'UPDATE'), false,
  'a sequence created later: authenticated has no UPDATE');
select ok(has_sequence_privilege('authenticated', 'public.t05b_probe_seq', 'USAGE')
          and has_sequence_privilege('authenticated', 'public.t05b_probe_seq', 'SELECT'),
  'a sequence created later: authenticated keeps USAGE (nextval) and SELECT');
set local role authenticated;
select throws_ok($$ select setval('public.t05b_probe_seq', 1000) $$, '42501', null,
  'authenticated cannot setval a sequence created later');
-- Same value back if it were allowed (setval is not undone by rollback), so the control run changes nothing.
select throws_ok($$ select setval('public.ad_metrics_daily_id_seq', s.last_value, s.is_called) from public.ad_metrics_daily_id_seq s $$,
  '42501', null, 'authenticated cannot setval ad_metrics_daily_id_seq');
select lives_ok($$ select nextval('public.t05b_probe_seq') $$, 'authenticated can still take nextval');
reset role;

-- =====================================================================================================
-- 5. auth_hooks: no function executable by PUBLIC
-- =====================================================================================================
create function pg_temp.auth_hooks_public_exec() returns setof text language sql as $$
  select p.oid::regprocedure::text from pg_proc p
  cross join aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  where p.pronamespace = 'auth_hooks'::regnamespace and a.grantee = 0 and a.privilege_type = 'EXECUTE'
$$;
select is(
  array(select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'auth_hooks'::regnamespace
        order by p.oid::regprocedure::text collate "C"),
  array['auth_hooks.before_user_created(jsonb)', 'auth_hooks.drop_email(jsonb)', 'auth_hooks.end_sessions(uuid,boolean)', 'auth_hooks.end_sessions_on_exit()',
        'auth_hooks.guard_new_user()', 'auth_hooks.guard_user_update()', 'auth_hooks.is_password_account(jsonb,text)',
        'auth_hooks.is_test_address(text)', 'auth_hooks.lift_exit_ban(uuid)', 'auth_hooks.link_person_from_identity()', 'auth_hooks.person_has_access(uuid)',
        'auth_hooks.record_sign_in()', 'auth_hooks.refusal()', 'auth_hooks.test_domain()', 'auth_hooks.test_sign_in_enabled()'],
  'the 15 auth_hooks functions (a new one must revoke EXECUTE from PUBLIC itself, then be listed here; P1-T23 added drop_email, P4-T09 lift_exit_ban)');
select is_empty($$ select * from pg_temp.auth_hooks_public_exec() $$,
  'no auth_hooks function is executable by PUBLIC (every one has an explicit ACL without PUBLIC)');
select is(
  array(select p.oid::regprocedure::text || ' ' || a.grantee::regrole::text
        from pg_proc p cross join aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.pronamespace = 'auth_hooks'::regnamespace and a.grantee <> p.proowner order by 1),
  array['auth_hooks.before_user_created(jsonb) supabase_auth_admin', 'auth_hooks.drop_email(jsonb) supabase_auth_admin'],
  'the only grants in auth_hooks are EXECUTE on the two hooks for supabase_auth_admin (P1-T23: drop_email, the staging Send Email hook)');
select is_empty($$ select 1 from pg_default_acl d where d.defaclnamespace = 'auth_hooks'::regnamespace $$,
  '13_auth_hook''s per-schema default revoke left no entry: it cannot take away the global PUBLIC EXECUTE');
-- Why the pin matters: a function added without its own revoke is executable by PUBLIC.
create function auth_hooks.t05b_probe() returns int language sql as 'select 1';
select is(array(select * from pg_temp.auth_hooks_public_exec()), array['auth_hooks.t05b_probe()'],
  'control: a new auth_hooks function without a revoke is executable by PUBLIC, and the pin finds it');
revoke all on function auth_hooks.t05b_probe() from public;
select is_empty($$ select * from pg_temp.auth_hooks_public_exec() $$, 'control: with its own revoke the pin passes again');

-- =====================================================================================================
-- 6. supabase_admin's default privileges for anon in public (P1-T03 security L5)
-- =====================================================================================================
select is(current_user::text, 'postgres', 'this suite runs as postgres, the role migrations run as');
select throws_ok(
  $$ alter default privileges for role supabase_admin in schema public revoke all on tables from anon $$,
  '42501', 'permission denied to change default privileges',
  'the migration role cannot reverse supabase_admin''s default privileges in public (01_grants stays the guard)');

select * from finish();
rollback;
