-- L-4 of the review of round 2: the morning digest names only what its reader can open when it is made
-- (20261227166000_14m_digest_open_records.sql). As the owner, with real access rules. Fictional fixtures, rolled back.
begin;
select plan(24);
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('d9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
update public.people set auth_user_id = id where id in (select pg_temp.p(n) from generate_series(1, 14) n);
delete from public.notifications;
update public.alerts set state = 'resolved' where state <> 'resolved';
-- What a section of the digest of that person lists: "label > link", in order.
create function pg_temp.lists(n int, k text) returns text language sql as $$
  select string_agg((i ->> 'label') || ' > ' || (i ->> 'link'), ' | ' order by o)
  from jsonb_array_elements(delivery.digest_items(pg_temp.p(n), now() + interval '1 minute')) s, jsonb_array_elements(s -> 'items') with ordinality e(i, o) where s ->> 'key' = k $$;
create function pg_temp.counted(n int, k text) returns int language sql as $$
  select coalesce((select (s ->> 'count')::int from jsonb_array_elements(delivery.digest_items(pg_temp.p(n), now() + interval '1 minute')) s where s ->> 'key' = k), 0) $$;
-- A message that failed on every channel, with its record.
create function pg_temp.failed(id uuid, n int, k text, title text, rt text, rid uuid, a uuid default null) returns void language sql as $$
  insert into public.notifications (id, recipient_id, kind, reason, title, link_path, record_type, record_id, alert_id, priority, push_state, email_state, whatsapp_state)
  values (id, pg_temp.p(n), k, 'assigned', title, '/x/' || title, rt, rid, a, 'normal', 'failed', 'failed', 'skipped') $$;

-- ---------------------------------------------------------------- the case of the review: a task given and taken back
insert into public.tasks (id, title, department_id, assignee_id, assigned_by, status, due_at) values
  (pg_temp.x(1), 'Confidential T', (select id from public.departments where code = 'management'), pg_temp.p(12), pg_temp.p(2), 'assigned', now() + interval '2 days');
select pg_temp.failed(pg_temp.x(11), 12, 'task_assigned', 'Bharat T. gave you a task: Confidential T', 'task', pg_temp.x(1));
select is(pg_temp.lists(12, 'held_back'), 'Bharat T. gave you a task: Confidential T > /x/Bharat T. gave you a task: Confidential T', 'a task that is theirs: named');
update public.tasks set assignee_id = pg_temp.p(2) where id = pg_temp.x(1);
select is(pg_temp.lists(12, 'held_back'), null, 'L-4: taken back: not named any more');
select is(pg_temp.counted(12, 'held_back'), 0, 'nor counted');
-- Other records, and messages without one.
select pg_temp.failed(pg_temp.x(12), 8, 'deal_amount', 'Demo Foods message', 'brand', 'b0000000-0000-4000-8000-000000000001');
select pg_temp.failed(pg_temp.x(13), 8, 'role_changed', 'Your department is now Sales', null, null);
select pg_temp.failed(pg_temp.x(14), 8, 'new_joiner', 'A person joins', 'person', pg_temp.p(10));
select is(pg_temp.counted(8, 'held_back'), 3, 'a client one works for, a message without a record and one about a person');
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status) select pg_temp.x(31), 'l4.am@kigantoglobal.test', 'Other Manager', 'account_manager', p.unit_id, p.department_id, 'active' from public.people p where p.id = pg_temp.p(8);
update public.brands set account_manager_id = pg_temp.x(31) where id = 'b0000000-0000-4000-8000-000000000001';
delete from public.brand_members where brand_id = 'b0000000-0000-4000-8000-000000000001' and person_id = pg_temp.p(8);
select is(pg_temp.lists(8, 'held_back') ~ 'Demo Foods', false, 'the client went to somebody else: not named');
select is(pg_temp.counted(8, 'held_back'), 2, 'the other two stay');

-- ---------------------------------------------------------------- alerts
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, first_seen_at) values
  (pg_temp.x(21), 'brand_health_red', 'l4:1', 'brand', 'b0000000-0000-4000-8000-000000000001', pg_temp.p(8), 'high', 'Brand turned red: Demo Foods', 'x', '/brands/demo-foods', now() - interval '3 hours'),
  (pg_temp.x(22), 'brand_health_red', 'l4:2', 'brand', 'b0000000-0000-4000-8000-000000000002', pg_temp.p(8), 'high', 'Brand turned red: Test Threads', 'x', '/brands/test-threads', now() - interval '2 hours'),
  (pg_temp.x(23), 'daily_update_missing', 'l4:3', 'person', pg_temp.p(8), pg_temp.p(8), 'low', 'Daily update missing: Mon 04 Jan', 'x', '/updates', now() - interval '1 hour');
select is(pg_temp.lists(8, 'alerts'), (select r1.name || ' > /inbox?alert=' || pg_temp.x(21) || ' | ' || r1.name || ' · Brand turned red: Test Threads > /brands/test-threads?alert=' || pg_temp.x(22) || ' | '
    || r2.name || ' · Daily update missing: Mon 04 Jan > /updates?alert=' || pg_temp.x(23) from public.alert_rules r1, public.alert_rules r2 where r1.code = 'brand_health_red' and r2.code = 'daily_update_missing'),
  'an alert about a client one cannot open is named by its rule and opens the alert; the others and one''s own update in full');
select is(pg_temp.counted(8, 'alerts'), 3, 'all three are counted');
select pg_temp.failed(pg_temp.x(15), 8, 'alert_raised', 'Brand turned red: Demo Foods', 'brand', 'b0000000-0000-4000-8000-000000000001', pg_temp.x(21));
select is(pg_temp.lists(8, 'held_back') ~ ((select name from public.alert_rules where code = 'brand_health_red') || ' > /inbox\?alert=' || pg_temp.x(21)) and pg_temp.lists(8, 'held_back') !~ 'Demo Foods', true, 'a message about that alert stands the same way');
select is((select string_agg(s ->> 'key', ',') from jsonb_array_elements(delivery.digest_items(pg_temp.p(8), now() + interval '1 minute')) s where s::text ~ 'Demo Foods'), null, 'no section names the client');

-- ---------------------------------------------------------------- tasks: whose they are always reads them
select is(array(select threads.person_sees(k.assignee_id, 'task', k.id, null) from public.tasks k where k.assignee_id is not null union select threads.person_sees(k.reviewer_id, 'task', k.id, null) from public.tasks k where k.reviewer_id is not null), '{t}'::boolean[],
  'overdue tasks and reviews: whoever has the task or reviews it can open it');

-- ---------------------------------------------------------------- the question itself
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000006","role":"authenticated"}', true) is not null as kept;
select is((select count(*) from delivery.open_records(pg_temp.p(1), '{brand,brand,person,nothing}', array['b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.p(3), pg_temp.p(3)]::uuid[])), 2::bigint, 'each record once; an unknown kind is not open');
select is(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', pg_temp.p(6)::text, 'whoever asked is still who they were');
select set_config('request.jwt.claims', '', true) is not null as emptied;
update public.people set auth_user_id = null where id = pg_temp.p(1);
select is((select string_agg(o.record_type, ',') from delivery.open_records(pg_temp.p(1), '{brand,person}', array['b0000000-0000-4000-8000-000000000001', pg_temp.p(3)]::uuid[]) o), 'person', 'who never signed in opens nothing; people stay named');
select is((select count(*) from delivery.open_records(pg_temp.p(2), null, null)), 0::bigint, 'nothing asked, nothing answered');
select is_empty($$ select r from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'delivery.open_records(uuid,text[],uuid[])', 'execute') $$, 'only the owner asks for another person');
-- N-2: four kinds of record are opened by more people than read their remarks and files.
update public.people set auth_user_id = id where id = pg_temp.p(1);
insert into public.joiner_setups (id, status, work_email, full_name, role, department_id, manager_id, joining_on, created_by, submitted_by, submitted_at, approver_id)
select pg_temp.x(41), 'submitted', 'n2.joiner@kigantoglobal.test', 'N2 Joiner', 'employee', d.id, pg_temp.p(9), current_date + 20, pg_temp.p(11), pg_temp.p(11), now(), pg_temp.p(2) from public.departments d where d.code = 'social_media';
select pg_temp.failed(pg_temp.x(45), 2, 'setup_request', 'Approve a new joiner: N2 Joiner', 'joiner_setup', pg_temp.x(41));
select is(pg_temp.lists(2, 'held_back') ~ 'Approve a new joiner: N2 Joiner', true, 'N-2: a joiner sheet to approve is in the digest of the Business Head');
create function pg_temp.opens(t text, i uuid) returns text language sql as $$
  select coalesce(string_agg(n::text, ' ' order by n), 'nobody') from generate_series(1, 14) n where exists (select 1 from delivery.open_records(pg_temp.p(n), array[t], array[i])) $$;
select is(pg_temp.opens('joiner_setup', pg_temp.x(41)), '1 2 11', 'opened by the Founder, the Business Head and HR');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(2), pg_temp.p(5), current_date - 1, current_date + 2, '{approvals}');
select is(pg_temp.opens('joiner_setup', pg_temp.x(41)), '1 2 5 11', 'and by whoever covers for its approver');
insert into public.requisitions (id, department_id, role_title, status, requested_by) select pg_temp.x(43), d.id, 'N2 role', 'open', pg_temp.p(9) from public.departments d where d.code = 'social_media';
insert into public.candidates (id, requisition_id, name, stage, owner_id) values (pg_temp.x(44), pg_temp.x(43), 'N2 Candidate', 'submitted', pg_temp.p(12));
select is(pg_temp.opens('candidate', pg_temp.x(44)), '1 2 9 11 12', 'a candidate: the hiring Team Lead too');
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, created_by) values (pg_temp.x(46), pg_temp.p(12), 'hr_role', pg_temp.p(12), pg_temp.p(1), pg_temp.p(2));
select is(pg_temp.opens('setup_request', pg_temp.x(46)), (select string_agg(n::text, ' ' order by n) from generate_series(1, 14) n where n in (1, 2, 11)), 'a setup request: who reads it');
insert into public.threads (id, record_type, record_id, page_key, record_label, type, status, assignee_id, due_at, last_message_at) values (pg_temp.x(47), 'brand', 'b0000000-0000-4000-8000-000000000001', 'brands', 'N2', 'question', 'open', pg_temp.p(5), now(), now());
select is(pg_temp.opens('thread', pg_temp.x(47)) ~ '\m5\M' and pg_temp.opens('thread', pg_temp.x(47)) !~ '\m12\M', true, 'a remark: whoever may open it, nobody else');
select is(pg_temp.opens('hr_request', gen_random_uuid()), 'nobody', 'a record that is not there: nobody');
-- What a digest listed is marked, and what it left out is not.
do $$ begin perform delivery.mark_held_back(pg_temp.p(8), pg_temp.x(13), now() + interval '1 minute'); end $$;
select is(array(select right(n.id::text, 2) from public.notifications n where n.recipient_id = pg_temp.p(8) and n.held_back_digest_id is not null order by 1), '{13,14,15}', 'what was left out is not marked as listed');
select * from finish();
rollback;
