-- QA (independent) probes for P1-T05: audit coverage, masking on all 11 masked tables, the audit_log
-- write matrix for every role, actor on the authenticated path, no-op updates and truncate.
-- Round 2: the D-1 replay on the audit trigger path, joiner_setups.draft in the masked list, and the
-- direct-insert guard (a hand-made change-history row is refused; the nested trigger path still logs).
-- Fictional data only (G-13). Everything is transactional and rolled back (no setval, nothing outside
-- the transaction).
begin;
select plan(32);

-- ---- round 2, D-1 replay on the audit trigger path ---------------------------------------------------------
-- This block must stay first: plpgsql resolves a trigger function's type names when it first runs in a
-- session and keeps them, so the replay only means something before any other audited write here.
-- An authenticated session plants temp domains named uuid and jsonb whose CHECK records who ran it.
-- With pg_temp last in the definer search_path, the audit triggers never use them.
create temp table qa_payload_runs (who text, phase text);
grant insert on qa_payload_runs to authenticated;
create function pg_temp.qa_payload() returns boolean language plpgsql as $$
begin insert into pg_temp.qa_payload_runs values (current_user, current_setting('qa.phase', true)); return true; end $$;
create policy qa_d1_tasks on public.tasks for all to authenticated using (true) with check (true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000008", "role": "authenticated"}', true);
create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.qa_payload());
create domain pg_temp.jsonb as pg_catalog.jsonb check (pg_temp.qa_payload());
select set_config('qa.phase', 'update', true);
update public.tasks set title = title || ' (d1)' where id = 'd0000000-0000-4000-8000-000000000005';
reset role;
select set_config('qa.phase', 'truncate', true);
truncate public.saved_views;
select set_config('qa.phase', 'own cast', true);
set local role authenticated;
do $$ begin perform 'a0000000-0000-4000-8000-000000000008'::uuid; end $$;
reset role;
select set_config('qa.phase', '', true);
drop domain pg_temp.uuid;
drop domain pg_temp.jsonb;
drop policy qa_d1_tasks on public.tasks;
select ok(exists (select 1 from public.audit_log where action = 'update' and table_name = 'tasks' and record_id = 'd0000000-0000-4000-8000-000000000005')
          and exists (select 1 from public.audit_log where action = 'truncate' and table_name = 'saved_views'),
  'D-1 replay: both audit trigger functions ran (an authenticated update and a truncate)');
select is(array(select distinct who || ' ' || phase from pg_temp.qa_payload_runs where phase in ('update', 'truncate') order by 1), '{}'::text[],
  'D-1 replay: a temp domain named uuid or jsonb is never used inside the audit triggers (no code runs as the owner)');
select is(array(select distinct who || ' ' || phase from pg_temp.qa_payload_runs where phase = 'own cast' order by 1), array['authenticated own cast'],
  'D-1 replay control: the planted domain does fire for the session''s own cast, so the check above is not blind');

update public.people set auth_user_id = id where id::text like 'a0000000-0000-4000-8000-0000000000%';

-- ---- coverage: pg_trigger against the LOG.md decision list and spec/schema.json ----------------------------
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_row_change')
        order by 1),
  array['ad_metrics_daily', 'ad_spend_intraday', 'alert_events', 'audit_log', 'calendar_busy', 'chat_members', 'chat_messages', 'chats', 'kpi_measurements', 'notifications',
        'seo_metrics_daily', 'sheet_rows', 'social_metrics_daily', 'sync_runs', 'work_sheet_rows'],
  'the tables without the audit trigger are exactly the LOG.md decision list, calendar_busy (P2-T08) and sheet_rows (P5 sheets, as work_sheet_rows) and the chats between people (Q-51)');
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_row_change')
          and not (exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_row_change' and t.tgenabled = 'O' and t.tgtype = 29)
               and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_truncate' and t.tgenabled = 'O' and t.tgtype = 32))
        order by 1),
  '{}'::text[], 'every audited table has both triggers, enabled');
-- Expected arguments derived from spec/schema.json (pii flags, in column order) plus the secret-like columns:
-- push_subscriptions.p256dh and auth, integration_connections.secret_ref, and (round 2, security review M1)
-- joiner_setups.draft, the joiner panel autosave that holds the private step until Create. P1-T04 adds
-- people.auth_user_id and people_private.documents_due_on (hidden columns the audit readers may not read),
-- P4-T05 what a performance review says, and P5 go-live the hash of an imported file.
select is(
  array(select c.relname || ':' || array_to_string(string_to_array(rtrim(encode(t.tgargs, 'escape'), '\000'), '\000'), ',')
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where t.tgname = 'audit_row_change' and t.tgnargs > 1 order by 1),
  array['brand_contacts:id,email,phone', 'candidate_stages:id,note', 'candidates:id,email,name,source', 'creators:id,contact_email,contact_phone',
        'hr_requests:id,summary', 'imports:id,file_sha256', 'integration_connections:id,secret_ref', 'interview_feedback:id,recommendation,notes', 'joiner_setups:id,draft', 'leave_requests:id,reason',
        'meeting_participants:id,external_email', 'opportunities:id,contact_email,contact_phone',
        'people:id,auth_user_id', 'people_costs:id,monthly_cost',
        'people_private:person_id,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete,documents_due_on',
        'performance_reviews:id,correction_reason,goals,improvements,kpi_snapshot,person_comment,score,strengths',
        'push_subscriptions:id,auth,p256dh', 'sheet_files:id,channel_id,shared', 'sheet_tabs:id,content_hash'],
  'masked columns per table match spec/schema.json pii flags plus the secret-like list');

-- ---- masking on all 11 tables: insert, update (pii changed), pii to null, delete --------------------------
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000011", "role": "authenticated"}', true);
select set_config('qa.s0', (select coalesce(max(id), 0)::text from public.audit_log), true);
insert into public.sectors (id, code, name) values ('e2000000-0000-4000-8000-000000000001', 'qa_sector', 'QA sector');
insert into public.requisitions (id, department_id, role_title) select 'e2000000-0000-4000-8000-000000000002', id, 'QA role' from public.departments where code = 'ai';
insert into public.meetings (id, kind, title, starts_at, ends_at) values ('e2000000-0000-4000-8000-000000000003', 'internal', 'QA meeting', now(), now() + interval '1 hour');
insert into public.brand_contacts (id, brand_id, name, email, phone) values ('e3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'QA visible contact', 'qaleak.bc@x.test', 'qaleak-bc-phone');
insert into public.candidates (id, requisition_id, name, email) values ('e3000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000002', 'QA visible candidate', 'qaleak.cand@x.test');
insert into public.creators (id, name, handle, platform, sector_id, contact_email, contact_phone) values ('e3000000-0000-4000-8000-000000000003', 'QA visible creator', 'qa_handle', 'instagram', 'e2000000-0000-4000-8000-000000000001', 'qaleak.cr@x.test', 'qaleak-cr-phone');
insert into public.hr_requests (id, person_id, summary) values ('e3000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010', 'qaleak hr summary');
insert into public.integration_connections (id, provider, account_ref, secret_ref) values ('e3000000-0000-4000-8000-000000000005', 'resend', 'QA visible account', 'qaleak_vault_name');
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values ('e3000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000010', '2027-02-01', '2027-02-02', 'casual', 'qaleak leave reason');
insert into public.meeting_participants (id, meeting_id, external_email) values ('e3000000-0000-4000-8000-000000000007', 'e2000000-0000-4000-8000-000000000003', 'qaleak.mp@x.test');
insert into public.opportunities (id, code, company_name, contact_email, contact_phone, source) select 'e3000000-0000-4000-8000-000000000008', 'QA-OPP-1', 'QA visible company', 'qaleak.opp@x.test', 'qaleak-opp-phone', (enum_range(null::public.lead_source))[1];
insert into public.people_costs (id, person_id, monthly_cost, effective_from) values ('e3000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 987654321, '2027-01-01');
insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact) values ('a0000000-0000-4000-8000-000000000012', 'qaleak.pp@x.test', 'qaleak-pp-phone', '1911-11-11', 'qaleak emergency');
insert into public.push_subscriptions (id, person_id, endpoint, p256dh, auth, user_agent) values ('e3000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000011', 'https://fcm.googleapis.com/fcm/send/qa', 'qaleak-p256dh', 'qaleak-auth', 'QA visible agent');
update public.brand_contacts set email = 'qaleak2.bc@x.test', designation = 'QA visible designation' where id = 'e3000000-0000-4000-8000-000000000001';
update public.candidates set email = 'qaleak2.cand@x.test', source = 'QA visible source' where id = 'e3000000-0000-4000-8000-000000000002';
update public.creators set contact_phone = 'qaleak2-cr-phone', city = 'QA visible city' where id = 'e3000000-0000-4000-8000-000000000003';
update public.hr_requests set summary = 'qaleak2 hr summary' where id = 'e3000000-0000-4000-8000-000000000004';
update public.integration_connections set secret_ref = 'qaleak2_vault_name', last_error = 'QA visible error' where id = 'e3000000-0000-4000-8000-000000000005';
update public.leave_requests set reason = 'qaleak2 leave reason', kind = 'sick' where id = 'e3000000-0000-4000-8000-000000000006';
update public.meeting_participants set external_email = 'qaleak2.mp@x.test' where id = 'e3000000-0000-4000-8000-000000000007';
update public.opportunities set contact_phone = 'qaleak2-opp-phone', city = 'QA visible city' where id = 'e3000000-0000-4000-8000-000000000008';
update public.people_costs set monthly_cost = 987654322 where id = 'e3000000-0000-4000-8000-000000000009';
update public.people_private set date_of_birth = '1912-12-12', documents_complete = true where person_id = 'a0000000-0000-4000-8000-000000000012';
update public.push_subscriptions set auth = 'qaleak2-auth', user_agent = 'QA visible agent 2' where id = 'e3000000-0000-4000-8000-000000000011';
update public.brand_contacts set phone = null where id = 'e3000000-0000-4000-8000-000000000001';
select is((select after -> 'phone' from public.audit_log order by id desc limit 1), 'null'::jsonb, 'a pii value set to null shows as null');
delete from public.brand_contacts where id = 'e3000000-0000-4000-8000-000000000001';
delete from public.candidate_stages where candidate_id = 'e3000000-0000-4000-8000-000000000002';  -- P4-T07: its history
delete from public.candidates where id = 'e3000000-0000-4000-8000-000000000002';
delete from public.creators where id = 'e3000000-0000-4000-8000-000000000003';
delete from public.hr_requests where id = 'e3000000-0000-4000-8000-000000000004';
delete from public.integration_connections where id = 'e3000000-0000-4000-8000-000000000005';
delete from public.leave_requests where id = 'e3000000-0000-4000-8000-000000000006';
delete from public.meeting_participants where id = 'e3000000-0000-4000-8000-000000000007';
delete from public.opportunity_stage_history where opportunity_id = 'e3000000-0000-4000-8000-000000000008';  -- P2-T02: its first history row
delete from public.opportunities where id = 'e3000000-0000-4000-8000-000000000008';
delete from public.people_costs where id = 'e3000000-0000-4000-8000-000000000009';
delete from public.people_private where person_id = 'a0000000-0000-4000-8000-000000000012';
delete from public.push_subscriptions where id = 'e3000000-0000-4000-8000-000000000011';
create temp table qa_mask as
  select * from public.audit_log where id > current_setting('qa.s0')::bigint
    and table_name in ('brand_contacts', 'candidates', 'creators', 'hr_requests', 'integration_connections', 'leave_requests',
                       'meeting_participants', 'opportunities', 'people_costs', 'people_private', 'push_subscriptions');
select is((select count(*)::int from qa_mask
           where (coalesce(before::text, '') || coalesce(after::text, '')) ~* '(qaleak|987654321|987654322|1911-11-11|1912-12-12)'),
  0, 'no pii or secret-like value appears in any audit row of the 11 masked tables');
select is((select count(distinct table_name)::int from qa_mask where action = 'insert'), 11, 'inserts on all 11 masked tables are audited');
select is((select count(distinct table_name)::int from qa_mask where action = 'delete'), 11, 'deletes on all 11 masked tables are audited');
select is((select count(*)::int from qa_mask where action = 'update' and after::text like '%[masked, changed]%'), 11,
  'each table''s pii-changing update says "[masked, changed]"');
select ok((select count(*) from qa_mask where (coalesce(before::text, '') || coalesce(after::text, '')) like '%QA visible%') > 0,
  'non-pii values are kept in the images');

-- ---- audit_log write matrix: every role, every path -------------------------------------------------------
-- Round 2: a direct insert may only record an event (sign_in, export, impersonate_view), so "who may insert"
-- is probed with an export, and a hand-made change-history row (update) is probed separately.
create temp table qa_mx (role text, op text, result text, msg text);
do $$
declare r text; op text; res text; m text;
begin
  foreach r in array array['postgres', 'service_role', 'authenticated', 'anon'] loop
    foreach op in array array[
      'update public.audit_log set action = ''x''',
      'update public.audit_log set action = ''x'' where false',
      'delete from public.audit_log',
      'delete from public.audit_log where false',
      'truncate public.audit_log',
      'insert into public.audit_log (id, action) overriding system value values (1, ''x'') on conflict (id) do update set action = ''x''',
      'merge into public.audit_log t using (select 1::bigint as id) s on t.id = s.id when matched then update set action = ''x''',
      'merge into public.audit_log t using (select 1::bigint as id) s on t.id = s.id when matched then delete',
      'insert into public.audit_log (action, table_name) values (''export'', ''brands'')',
      'insert into public.audit_log (action, table_name) values (''update'', ''brands'')'] loop
      m := null;
      begin
        execute format('set local role %I', r);
        execute op;
        res := 'allowed';
        raise exception using errcode = 'QA001';  -- undo it
      exception when sqlstate 'QA001' then null;
                when others then res := 'refused ' || sqlstate; m := sqlerrm;
      end;
      insert into qa_mx values (r, op, res, m);
    end loop;
  end loop;
end $$;
select is((select count(*)::int from qa_mx where op not like 'insert into public.audit_log (action%' and result <> 'refused 42501'), 0,
  'update, delete, truncate, upsert and merge on audit_log are refused (42501) for postgres, service_role, authenticated and anon');
select is((select array_agg(role || '=' || result order by role) from qa_mx where op like '%values (''export''%'),
  array['anon=refused 42501', 'authenticated=refused 42501', 'postgres=allowed', 'service_role=allowed'],
  'only postgres and service_role may insert into audit_log (an export event); authenticated and anon may not');
select is((select array_agg(role || '=' || result || case when msg like 'audit_log: a direct insert may only record%' then ' (guard)' else '' end
                            order by role) from qa_mx where op like '%values (''update''%'),
  array['anon=refused 42501', 'authenticated=refused 42501', 'postgres=refused 42501 (guard)', 'service_role=refused 42501 (guard)'],
  'nobody can insert a change-history row by hand: anon and authenticated have no grant, the guard stops postgres and service_role');
set local role service_role;
select throws_ok($$ alter table public.audit_log disable trigger audit_log_append_only $$, '42501', null, 'service_role cannot disable the append-only trigger');
select throws_ok($$ set local session_replication_role = replica $$, '42501', null, 'service_role cannot switch triggers off with session_replication_role');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.audit_log $$, '42501', null, 'anon cannot read audit_log');
reset role;
select ok(not has_schema_privilege('anon', 'audit', 'usage') and not has_schema_privilege('authenticated', 'audit', 'usage')
          and not has_schema_privilege('service_role', 'audit', 'usage'),
  'no API role can reach the audit schema (attach, mask, lists)');

-- ---- actor on the real path: role authenticated, JWT claims, through an RLS policy ------------------------
create policy qa_tmp_tasks on public.tasks for all to authenticated using (true) with check (true);
select set_config('qa.title', (select title from public.tasks where id = 'd0000000-0000-4000-8000-000000000001'), true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000008", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-forwarded-for": "198.51.100.9, 10.0.0.1"}', true);
update public.tasks set title = title || ' (QA)' where id = 'd0000000-0000-4000-8000-000000000001';
reset role;
create temp table qa_last as select * from public.audit_log order by id desc limit 1;
select is((select actor_id from qa_last), 'a0000000-0000-4000-8000-000000000008'::uuid, 'authenticated write: actor_id is the signed-in Account Manager');
select is((select actor_role from qa_last), 'account_manager'::public.app_role, 'authenticated write: actor_role from people.role');
select is((select ip from qa_last), '198.51.100.9'::inet, 'authenticated write: ip is the first x-forwarded-for value');
select is((select before ->> 'title' from qa_last), current_setting('qa.title'), 'update: before image has the old title');
select is((select after ->> 'title' from qa_last), current_setting('qa.title') || ' (QA)', 'update: after image has the new title');
select is((select record_id from qa_last), 'd0000000-0000-4000-8000-000000000001'::uuid, 'update: record_id is the task id');

set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
update public.tasks set title = title || ' (QA3)' where id = 'd0000000-0000-4000-8000-000000000003';
reset role;
select is((select actor_id from public.audit_log order by id desc limit 1), null, 'service_role without a user: actor_id null');
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000ff", "role": "authenticated"}', true);
update public.tasks set title = title || ' (QA4)' where id = 'd0000000-0000-4000-8000-000000000004';
select is((select actor_id from public.audit_log order by id desc limit 1), null, 'a sub linked to nobody: actor_id null');

-- ---- no-op updates and truncate -----------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
select set_config('qa.s1', (select max(id)::text from public.audit_log), true);
update public.tasks set title = title;
update public.people set role = role, working_days = working_days;
update public.settings set value = value::text::jsonb;
select is((select max(id)::text from public.audit_log), current_setting('qa.s1'), 'no-op updates (40 tasks, 14 people, all settings) write no audit row');
select is((select count(*)::int from public.saved_views) + (select count(*)::int from public.message_reactions), 0,
  'saved_views and message_reactions are empty, so the truncate below removes nothing');
truncate public.saved_views, public.message_reactions;
select is((select array_agg(action || ' ' || table_name || ' by ' || actor_id order by table_name) from public.audit_log where id > current_setting('qa.s1')::bigint),
  array['truncate message_reactions by a0000000-0000-4000-8000-000000000001', 'truncate saved_views by a0000000-0000-4000-8000-000000000001'],
  'a truncate of two audited tables writes one row per table, with the actor');
select set_config('qa.s2', (select max(id)::text from public.audit_log), true);
truncate public.sync_runs;
select is((select max(id)::text from public.audit_log), current_setting('qa.s2'), 'a truncate of an excluded table (sync_runs) writes nothing');

-- ---- round 2: the guard lets the real trigger path through when it is nested ------------------------------
-- A service_role trigger updates an audited table: the audit trigger runs at depth 2 and the guard at depth 3.
create temp table qa_nest (n int);
grant insert on qa_nest to service_role;
create function pg_temp.qa_nested() returns trigger language plpgsql as $$
begin update public.tasks set title = title || ' (nested)' where id = 'd0000000-0000-4000-8000-000000000006'; return null; end $$;
create trigger qa_nest_update after insert on qa_nest for each row execute function pg_temp.qa_nested();
set local role service_role;
insert into pg_temp.qa_nest values (1);
reset role;
select is((select action || ' ' || table_name || ' ' || record_id from public.audit_log order by id desc limit 1),
  'update tasks d0000000-0000-4000-8000-000000000006',
  'an audited update made inside a service_role trigger is still logged (the nested trigger path passes the guard)');

select * from finish();
rollback;
