-- P1-T05: audit trigger on every table but the excluded ones, pii and secret-like columns masked,
-- audit_log insert-only (docs/07 §7, docs/04 §3).
-- Fictional rows only, inside a rolled-back transaction. Sign-in is simulated with request.jwt.claims.
begin;
select plan(90);

update public.people set auth_user_id = id where id::text like 'a0000000-0000-4000-8000-0000000000%';
create function pg_temp.sign_in(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.set(k text, v text) returns void language sql as $$
  select set_config(k, v, true);
$$;
create function pg_temp.last_audit() returns public.audit_log language sql as $$
  select * from public.audit_log order by id desc limit 1;
$$;
select pg_temp.set('test.first_id', (select coalesce(max(id), 0)::text from public.audit_log));

-- ---- coverage, exclusions and drift -------------------------------------------------------------------------
-- The one exclusion list: audit_log and the tables written only by sync jobs or cron (see 05_audit).
select is(audit.excluded_tables(),
  '{audit_log,ad_metrics_daily,ad_spend_intraday,social_metrics_daily,seo_metrics_daily,kpi_measurements,work_sheet_rows,sync_runs,notifications,alert_events,calendar_busy,sheet_rows,chats,chat_members,chat_messages}'::name[],
  'the exclusion list is exactly audit_log, the sync- and cron-only tables and the chats between people (Q-51)');
select is(
  array(select x::text from unnest(audit.excluded_tables()) x
        where to_regclass('public.' || x) is null order by 1),
  '{}'::text[], 'every excluded table exists (a rename would silently audit or skip it)');
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and c.relname <> all (audit.excluded_tables())
          and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_row_change')
        order by 1),
  '{}'::text[], 'every public table not excluded has the audit trigger');
select is(
  array(select t.tgrelid::regclass::text from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where t.tgname in ('audit_row_change', 'audit_truncate') and c.relname = any (audit.excluded_tables())
        order by 1),
  '{}'::text[], 'no excluded table has an audit trigger');
select is((select count(*)::int from pg_trigger t where t.tgname = 'audit_row_change'), 114,
  '114 of the 126 tables are audited');
-- tgtype 29 = row (1) + insert (4) + delete (8) + update (16), after.
select is(
  array(select t.tgrelid::regclass::text from pg_trigger t where t.tgname = 'audit_row_change' and t.tgtype <> 29 order by 1),
  '{}'::text[], 'every audit trigger is AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW');
-- tgtype 32 = truncate, statement, after.
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and c.relname <> all (audit.excluded_tables())
          and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_truncate' and t.tgtype = 32)
        order by 1),
  '{}'::text[], 'every audited table also logs TRUNCATE (AFTER TRUNCATE FOR EACH STATEMENT)');
select is(
  array(select t.tgrelid::regclass::text from pg_trigger t
        where t.tgname = 'audit_row_change'
          and encode(t.tgargs, 'escape') <> (select string_agg(x || '\000', '' order by o)
                                             from unnest(audit.trigger_args(t.tgrelid)) with ordinality u(x, o))
        order by 1),
  '{}'::text[], 'trigger arguments match the current key, pii comments and secret list of every table (run audit.attach_all() after a spec change)');
-- Secret-like columns masked on top of pii (architect decision, P1-T05). P1-T04 adds the two hidden
-- columns the audit readers may not read (people.auth_user_id, people_private.documents_due_on), and people_private.documents_complete (P5-T01).
select is(
  array(select s.table_name || '.' || s.column_name from audit.secret_columns() s order by 1),
  array['candidates.name', 'candidates.source', 'imports.file_sha256', 'integration_connections.secret_ref', 'joiner_setups.draft', 'people.auth_user_id',
        'people_private.documents_complete', 'people_private.documents_due_on', 'performance_reviews.correction_reason', 'performance_reviews.goals',
        'performance_reviews.improvements', 'performance_reviews.kpi_snapshot', 'performance_reviews.person_comment',
        'performance_reviews.score', 'performance_reviews.strengths', 'push_subscriptions.auth', 'push_subscriptions.p256dh',
        'sheet_files.channel_id', 'sheet_files.shared', 'sheet_tabs.content_hash'],
  'the secret-like column list is exactly push_subscriptions.p256dh, auth, integration_connections.secret_ref, joiner_setups.draft, people.auth_user_id, people_private.documents_complete and documents_due_on, candidates.name, candidates.source, what a performance review says (P4-T05), and who a connected sheet is shared with, its channel and its hash (P5 sheets)');
select is(
  array(select s.table_name || '.' || s.column_name from audit.secret_columns() s
        where not exists (select 1 from pg_attribute a
                          where a.attrelid = to_regclass('public.' || s.table_name) and a.attname = s.column_name
                            and not a.attisdropped)
        order by 1),
  '{}'::text[], 'every secret-like column exists');
-- The spec's pii columns today (spec/spec.py flag pii). If this fails after a spec change, the
-- migration must carry the generated comments and call audit.attach_all(); then update this list.
select is(
  array(select a.attrelid::regclass::text || '.' || a.attname
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
          and col_description(a.attrelid, a.attnum) like '%[restricted personal data]%'
        order by 1),
  array['brand_contacts.email', 'brand_contacts.phone', 'candidate_stages.note', 'candidates.email', 'creators.contact_email',
        'creators.contact_phone', 'hr_requests.summary', 'interview_feedback.notes', 'interview_feedback.recommendation', 'leave_requests.reason',
        'meeting_participants.external_email', 'opportunities.contact_email', 'opportunities.contact_phone',
        'people_costs.monthly_cost', 'people_private.date_of_birth', 'people_private.emergency_contact',
        'people_private.personal_email', 'people_private.personal_phone'],
  'the pii columns marked in the database are the spec''s 18');

-- ---- insert, update, delete with masking --------------------------------------------------------------------
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000008');  -- Account Manager
select pg_temp.set('request.headers', '{"x-forwarded-for": "203.0.113.7, 10.0.0.1"}');

insert into public.brand_contacts (id, brand_id, name, email, phone)
values ('e1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Ravi Test',
        'ravi.secret@demo-foods.test', '+91-00000-11111');
select is((pg_temp.last_audit()).action, 'insert', 'insert: action');
select is((pg_temp.last_audit()).table_name, 'brand_contacts', 'insert: table_name');
select is((pg_temp.last_audit()).record_id, 'e1000000-0000-4000-8000-000000000001'::uuid, 'insert: record_id');
select is((pg_temp.last_audit()).before, null, 'insert: no before');
select is((pg_temp.last_audit()).after ->> 'name', 'Ravi Test', 'insert: after has the row');
select is((pg_temp.last_audit()).after ->> 'email', '[masked]', 'insert: pii email masked');
select is((pg_temp.last_audit()).after ->> 'phone', '[masked]', 'insert: pii phone masked');
select is((pg_temp.last_audit()).actor_id, 'a0000000-0000-4000-8000-000000000008'::uuid, 'insert: actor_id is the signed-in person');
select is((pg_temp.last_audit()).actor_role, 'account_manager'::public.app_role, 'insert: actor_role');
select is((pg_temp.last_audit()).ip, '203.0.113.7'::inet, 'insert: ip from x-forwarded-for');

update public.brand_contacts set name = 'Ravi Kumar Test', phone = '+91-00000-22222'
where id = 'e1000000-0000-4000-8000-000000000001';
select is((pg_temp.last_audit()).action, 'update', 'update: action');
select is((pg_temp.last_audit()).before ->> 'name', 'Ravi Test', 'update: before has the old value');
select is((pg_temp.last_audit()).after ->> 'name', 'Ravi Kumar Test', 'update: after has the new value');
select is((pg_temp.last_audit()).before ->> 'email', '[masked]', 'update: unchanged pii masked in before');
select is((pg_temp.last_audit()).after ->> 'email', '[masked]', 'update: unchanged pii masked in after');
select is((pg_temp.last_audit()).before ->> 'phone', '[masked]', 'update: changed pii masked in before');
select is((pg_temp.last_audit()).after ->> 'phone', '[masked, changed]', 'update: changed pii shows only that it changed');
select is(
  (select count(*)::int from public.audit_log l
   where l.table_name = 'brand_contacts' and l.record_id = 'e1000000-0000-4000-8000-000000000001'
     and (coalesce(l.before::text, '') || coalesce(l.after::text, '')) ~ '(ravi\.secret|00000-11111|00000-22222)'),
  0, 'no pii value appears anywhere in the audit rows');

update public.brand_contacts set phone = null where id = 'e1000000-0000-4000-8000-000000000001';
select is((pg_temp.last_audit()).after -> 'phone', 'null'::jsonb, 'update: pii set to null shows as null');

delete from public.brand_contacts where id = 'e1000000-0000-4000-8000-000000000001';
select is((pg_temp.last_audit()).action, 'delete', 'delete: action');
select is((pg_temp.last_audit()).before ->> 'name', 'Ravi Kumar Test', 'delete: before has the row');
select is((pg_temp.last_audit()).after, null, 'delete: no after');
select is((pg_temp.last_audit()).before ->> 'email', '[masked]', 'delete: pii masked in before');

-- ---- other keys ---------------------------------------------------------------------------------------------
insert into public.people_private (person_id, personal_email, date_of_birth)
values ('a0000000-0000-4000-8000-000000000010', 'jai.personal@mail.test', '1999-01-01')
on conflict (person_id) do update set personal_email = excluded.personal_email, date_of_birth = excluded.date_of_birth;
select is((pg_temp.last_audit()).record_id, 'a0000000-0000-4000-8000-000000000010'::uuid, 'people_private: record_id is person_id');
select is((pg_temp.last_audit()).after ->> 'personal_email', '[masked]', 'people_private: personal_email masked');
select is((pg_temp.last_audit()).after ->> 'date_of_birth', '[masked]', 'people_private: date_of_birth masked');
select is((pg_temp.last_audit()).after ->> 'documents_complete', '[masked]', 'people_private: documents_complete masked too (P5-T01)');

insert into public.push_subscriptions (id, person_id, endpoint, p256dh, auth, user_agent)
values ('e1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000008',
        'https://fcm.googleapis.com/fcm/send/test-endpoint', 'test-p256dh-value', 'test-auth-value', 'Test browser');
select is((pg_temp.last_audit()).after ->> 'p256dh', '[masked]', 'push_subscriptions: p256dh masked');
select is((pg_temp.last_audit()).after ->> 'auth', '[masked]', 'push_subscriptions: auth masked');
select is((pg_temp.last_audit()).after ->> 'user_agent', 'Test browser', 'push_subscriptions: other columns kept');
insert into public.integration_connections (id, provider, account_ref, secret_ref)
values ('e1000000-0000-4000-8000-000000000003', 'resend', 'test-sender', 'test_vault_secret_name');
select is((pg_temp.last_audit()).after ->> 'secret_ref', '[masked]', 'integration_connections: secret_ref masked');
select is((pg_temp.last_audit()).after ->> 'account_ref', 'test-sender', 'integration_connections: account_ref kept');
-- joiner_setups.draft (round 2, security review M1): the autosaved private step never reaches the log.
insert into public.joiner_setups (id, work_email, full_name, draft)
values ('e1000000-0000-4000-8000-000000000004', 'test.joiner@kigantoglobal.test', 'Test Joiner',
        '{"personal_email": "joiner.private@example.test", "personal_phone": "+91-00000-33333", "date_of_birth": "1999-09-09"}');
select is((pg_temp.last_audit()).after -> 'draft', '"[masked]"'::jsonb, 'joiner_setups: draft masked on insert');
select is((pg_temp.last_audit()).after ->> 'full_name', 'Test Joiner', 'joiner_setups: other columns kept');
-- P1-T21: the private keys never reach the draft at all (setup.strip_private); the designation is a
-- normal draft field, so the update still changes the draft.
update public.joiner_setups set draft = draft || '{"emergency_contact": "Test contact +91-00000-44444", "designation": "Executive"}'
where id = 'e1000000-0000-4000-8000-000000000004';
select is((pg_temp.last_audit()).before ->> 'draft', '[masked]', 'joiner_setups: draft masked in before');
select is((pg_temp.last_audit()).after ->> 'draft', '[masked, changed]', 'joiner_setups: a changed draft says [masked, changed]');
select is((select count(*)::int from public.audit_log
           where table_name = 'joiner_setups'
             and (coalesce(before::text, '') || coalesce(after::text, '')) ~ '(joiner\.private|00000-33333|00000-44444|1999-09-09)'),
  0, 'joiner_setups: no private draft value in any audit row');

update public.settings set value = '{"start": "09:30", "end": "18:00"}' where key = 'working_hours';
select is((pg_temp.last_audit()).table_name, 'settings', 'settings: audited');
select is((pg_temp.last_audit()).record_id, null, 'settings: text key, record_id null');
select is((pg_temp.last_audit()).before -> 'value', '{"start": "09:30", "end": "19:30"}'::jsonb, 'settings: before value');

-- ---- truncate is logged ---------------------------------------------------------------------------------------
select is((select count(*)::int from public.saved_views), 0, 'saved_views is empty, so the truncate below removes nothing');
truncate public.saved_views;
select is((pg_temp.last_audit()).action || ' ' || (pg_temp.last_audit()).table_name, 'truncate saved_views',
  'a truncate of an audited table writes one audit row');

-- ---- excluded tables write nothing -----------------------------------------------------------------------------
select pg_temp.set('test.last_audit_id', (select max(id)::text from public.audit_log));
insert into public.sync_runs (provider, job, status) values ('meta', 'test-sync', 'ok');
select is((select max(id)::text from public.audit_log), current_setting('test.last_audit_id'),
  'a write to an excluded table (sync_runs) writes no audit row');

-- ---- no-op update, signed out, exited, bad ip ------------------------------------------------------------------
select pg_temp.set('test.last_audit_id', (select max(id)::text from public.audit_log));
update public.settings set value = value where key = 'working_hours';
select is((select max(id)::text from public.audit_log), current_setting('test.last_audit_id'),
  'an update that changes nothing writes no audit row');

select pg_temp.set('request.jwt.claims', '');
select pg_temp.set('request.headers', '{"x-forwarded-for": "not-an-ip"}');
insert into public.holidays (day, name) values ('2027-01-07', 'Test holiday') on conflict (day) do update set name = 'Test holiday';
select is((pg_temp.last_audit()).actor_id, null, 'signed out (migration, job): actor_id null');
select is((pg_temp.last_audit()).ip, null, 'an unreadable x-forwarded-for gives ip null, not an error');

update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000010');
update public.holidays set name = 'Test holiday 2' where day = '2027-01-07';
select is((pg_temp.last_audit()).actor_id, 'a0000000-0000-4000-8000-000000000010'::uuid, 'an exited person''s write is still attributed to them');
select pg_temp.set('request.jwt.claims', '');

-- ---- audit_log is insert-only for everyone -------------------------------------------------------------------
select is(has_table_privilege('authenticated', 'public.audit_log', 'insert,update,delete,truncate'), false,
  'authenticated: no insert, update, delete or truncate on audit_log');
select is(has_table_privilege('service_role', 'public.audit_log', 'update,delete,truncate'), false,
  'service_role: no update, delete or truncate on audit_log');
select is(has_table_privilege('anon', 'public.audit_log', 'select,insert,update,delete,truncate'), false,
  'anon: nothing on audit_log');

select throws_ok($$ update public.audit_log set action = 'x' $$, '42501',
  'audit_log is append-only: update is not allowed', 'postgres (table owner): update refused by the trigger');
select throws_ok($$ delete from public.audit_log $$, '42501',
  'audit_log is append-only: delete is not allowed', 'postgres (table owner): delete refused by the trigger');
select throws_ok($$ truncate public.audit_log $$, '42501',
  'audit_log is append-only: truncate is not allowed', 'postgres (table owner): truncate refused by the trigger');
select throws_ok($$ update public.audit_log set action = 'x' where false $$, '42501',
  'audit_log is append-only: update is not allowed', 'postgres: refused even when no row matches (statement trigger)');

set local role service_role;
select throws_ok($$ update public.audit_log set action = 'x' $$, '42501', null, 'service_role: update refused');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'service_role: delete refused');
reset role;

-- ---- direct inserts may only record events (round 2, security review L2) --------------------------------------
-- The trigger path is: current_user = owner of audit.log_row_change() and pg_trigger_depth() > 1.
select is(
  array(select t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || p.proname
        from pg_trigger t join pg_proc p on p.oid = t.tgfoid
        where t.tgrelid = 'public.audit_log'::regclass and not t.tgisinternal order by 1),
  array['audit_log_append_only:58:O:refuse_change', 'audit_log_direct_insert_guard:7:O:check_insert'],
  'audit_log has the append-only statement trigger and the before-insert row guard, both enabled');
set local role service_role;
select lives_ok($$ insert into public.audit_log (action, table_name) values ('export', 'brands') $$,
  'service_role: an export event may be inserted (edge functions log events)');
select lives_ok($$ insert into public.audit_log (action) values ('sign_in') $$, 'service_role: a sign_in event may be inserted');
select lives_ok($$ insert into public.audit_log (action, table_name, record_id)
                   values ('impersonate_view', 'people', 'a0000000-0000-4000-8000-000000000008') $$,
  'service_role: an impersonate_view event may be inserted');
-- (P1-T04b: service_role has no INSERT privilege on before and after, so the row is sent without them and
-- the trigger's own refusal is what this checks.)
select throws_ok($$ insert into public.audit_log (action, table_name, record_id)
                    values ('update', 'brands', 'b0000000-0000-4000-8000-000000000001') $$,
  '42501', 'audit_log: a direct insert may only record sign_in, export or impersonate_view, not update',
  'service_role: forging an update row is refused');
select throws_ok($$ insert into public.audit_log (action, table_name) values ('delete', 'brands') $$, '42501', null,
  'service_role: forging a delete row is refused');
select throws_ok($$ insert into public.audit_log (action, table_name) values ('insert', 'brands') $$, '42501', null,
  'service_role: forging an insert row is refused');
select throws_ok($$ insert into public.audit_log (action, table_name) values ('truncate', 'brands') $$, '42501', null,
  'service_role: forging a truncate row is refused');
select throws_ok($$ insert into public.audit_log (action, table_name) values ('forged', 'brands') $$, '42501', null,
  'service_role: an action outside the spec list is refused');
select throws_ok($$ insert into public.audit_log (table_name) values ('brands') $$, '42501', null,
  'service_role: an insert without an action is refused');
reset role;
select throws_ok($$ insert into public.audit_log (action, table_name) values ('update', 'brands') $$, '42501', null,
  'postgres (the trigger owner) typing an insert by hand: refused, it is not inside a trigger');
create function pg_temp.forge_direct() returns void language sql security definer as $$
  insert into public.audit_log (action, table_name) values ('delete', 'brands');
$$;
set local role service_role;
select throws_ok($$ select pg_temp.forge_direct() $$, '42501', null,
  'a definer function owned by the trigger owner, called directly: refused (no trigger depth)');
reset role;
create temp table guard_probe (n int);
grant insert on guard_probe to service_role;
create function pg_temp.forge_from_trigger() returns trigger language plpgsql as $$
begin
  insert into public.audit_log (action, table_name) values ('update', 'brands');
  return null;
end $$;
create trigger guard_probe_forge after insert on guard_probe for each row execute function pg_temp.forge_from_trigger();
set local role service_role;
select throws_ok($$ insert into guard_probe values (1) $$, '42501', null,
  'service_role inside a trigger of its own: refused (depth alone is not enough, the role must be the owner)');
reset role;

set local role authenticated;
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000001');  -- even the Founder
select throws_ok($$ update public.audit_log set action = 'x' $$, '42501', null, 'authenticated: update refused');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'authenticated: delete refused');
select throws_ok($$ insert into public.audit_log (action) values ('forged') $$, '42501', null, 'authenticated: direct insert refused');
reset role;

set local role anon;
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'anon: delete refused');
reset role;

select ok((select count(*) from public.audit_log) > 0, 'audit rows are still there');
select is(array(select distinct action from public.audit_log where id > current_setting('test.first_id')::bigint order by 1),
  array['delete', 'export', 'impersonate_view', 'insert', 'sign_in', 'truncate', 'update'],
  'with the guard on, the triggers still wrote insert, update, delete and truncate rows, and only the three events went in directly');

-- ---- fixed search_path on every audit function (round 2, QA D-1 and D-2) -------------------------------------
select is(array(select p.proname::text from pg_proc p
                where p.pronamespace = 'audit'::regnamespace
                  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
                order by 1),
  '{}'::text[], 'every function in the audit schema has a fixed search_path');
select is(array(select p.proname::text from pg_proc p
                where p.pronamespace = 'audit'::regnamespace and p.prosecdef
                  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%pg_temp')
                order by 1),
  '{}'::text[], 'every security definer function in the audit schema ends its search_path with pg_temp');
select is(array(select p.proname::text from pg_proc p where p.pronamespace = 'audit'::regnamespace and p.prosecdef order by 1),
  array['log_row_change', 'log_truncate'], 'only the two audit trigger functions are security definer');
select is(array(select p.proname::text from pg_proc p
                where p.pronamespace = 'audit'::regnamespace
                  and not ('search_path=public, pg_temp' = any (coalesce(p.proconfig, '{}')))
                order by 1),
  '{}'::text[], 'every audit function, the constant lists included, uses search_path = public, pg_temp');

select * from finish();
rollback;
