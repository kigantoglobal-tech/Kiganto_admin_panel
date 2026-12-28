-- P1-T09: who may read remarks on a record or page (can_see_thread_record), for the 14 seeded users.
-- A remark is read by whoever may read its record's CONTENT, never widened by participation. For the ten
-- record types a remark may live on, that is P1-T04's private.can_read_record_content (through
-- can_see_record for the app); 'person' is people_private's content readers, HR only (P1-T04 H-2).
begin;
select plan(32);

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

-- One statement as that person, always undone: the row count, or the SQLSTATE.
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
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

-- ---- fixtures (fictional), inserted as postgres: one record of each type the seed does not have -----
insert into public.invoices (id, brand_id, kind, period_month, issued_on, due_on, amount, gst, total, status) values
  ('09700000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2026-11-01',
   '2026-11-01', '2026-11-08', 15000000, 2700000, 17700000, 'sent');
insert into public.ad_accounts (id, brand_id, platform, external_id, name) values
  ('09700000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'meta', '9000007001', 'Demo foods Meta');
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) values
  ('09700000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'photo', 'Serum flat lays',
   'a0000000-0000-4000-8000-000000000004', '2026-12-30');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id) values
  ('09700000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'reel', 'Soup of the week',
   '2026-12-24 18:00+05:30', 'a0000000-0000-4000-8000-000000000010');
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id)
select '09700000-0000-4000-8000-000000000005', 'T09-P1', 'b0000000-0000-4000-8000-000000000001', d.unit_id, d.id,
       'Demo foods retainer', 'retainer_delivery', 'a0000000-0000-4000-8000-000000000009'
from public.departments d where d.code = 'social_media';
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id) values
  ('09700000-0000-4000-8000-000000000006', 'client_call', 'Demo foods monthly', '2026-12-23 10:00+05:30',
   '2026-12-23 11:00+05:30', 'a0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000001');
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('09700000-0000-4000-8000-000000000007', 'task_overdue', 't09-1', 'task', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000010', 'medium', 'KG-1001 overdue', 'Due yesterday', '/tasks');

-- Every record a remark may live on, except kpi, alert and page (their own rules, below).
create temp view t09_records as
  select 'brand'::text as rt, id from public.brands
  union all select 'task', id from public.tasks
  union all select 'opportunity', id from public.opportunities
  union all select 'person', id from public.people
  union all select 'invoice', id from public.invoices
  union all select 'ad_account', id from public.ad_accounts
  union all select 'studio_item', id from public.studio_items
  union all select 'content_item', id from public.content_items
  union all select 'project', id from public.projects
  union all select 'meeting', id from public.meetings;
grant select on t09_records to authenticated;
select is((select count(*)::int from t09_records), 74, 'fixtures: 74 records (6 brands, 40 tasks, 8 opportunities, 14 people, 6 others)');

-- ---- the ten record types: the same answer as the record's select policy ----------------------------
select is(pg_temp.matrix($q$ select 1 from pg_temp.t09_records r
    where public.can_see_thread_record(r.rt, r.id, null) is distinct from public.can_see_record(r.rt, r.id) $q$),
  pg_temp.everyone('0'), 'record remarks: can_see_thread_record = can_see_record for all 74 records and 14 users');
select is(pg_temp.matrix($q$ select 1 from public.tasks t where public.can_see_thread_record('task', t.id, null) $q$),
  pg_temp.want('40 40 16 17 14 4 3 21 20 15 4 2 2 1'), 'task remarks: the 40 seeded tasks, as tasks_select (15_work; the AM 21 since P1-T04b''s seed made it b5''s and b6''s AM) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('task', 'd0000000-0000-4000-8000-000000000001', null) $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'task 1 (KG-1001): Founder, BH, DMH, AM, TL, Employee (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('person', 'a0000000-0000-4000-8000-000000000010', null) $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'),
  'person remark on the Employee: HR only, as P1-T04''s content check for a person (people_private''s readers; not self, the line or the Founder)');

-- ---- kpi: the scorecard (person, department, unit) --------------------------------------------------
select is(pg_temp.matrix($q$ select 1 from public.people p
    where public.can_see_thread_record('kpi', p.id, null) is distinct from public.can_see_kpi_scope('person', p.id) $q$),
  pg_temp.everyone('0'), 'kpi remarks on a person''s scorecard: can_see_kpi_scope(person)');
select is(pg_temp.matrix($q$ select 1 from public.departments d
    where public.can_see_thread_record('kpi', d.id, null) is distinct from public.can_see_kpi_scope('department', d.id)
    union all
    select 1 from public.business_units u
    where public.can_see_thread_record('kpi', u.id, null) is distinct from public.can_see_kpi_scope('unit', u.id) $q$),
  pg_temp.everyone('0'), 'kpi remarks on a department or unit scorecard: can_see_kpi_scope(department / unit)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('kpi', 'a0000000-0000-4000-8000-000000000010', null) $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'kpi remark on the Employee''s scorecard: Founder, BH, HR and the line');
select is(pg_temp.matrix($q$ select 1 from (select id from public.people union all select id from public.departments
                                            union all select id from public.business_units) s
    where public.can_see_record('kpi', s.id) is distinct from public.can_see_thread_record('kpi', s.id, null) $q$),
  pg_temp.everyone('0'), 'can_see_record(''kpi'') has the same (scorecard) meaning');

-- ---- alert: the owner rule only ---------------------------------------------------------------------
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('alert', '09700000-0000-4000-8000-000000000007', null) $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'alert remark: the alert owner (the Employee), their line and top');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('alert', '09700000-0000-4000-8000-000000000007') $q$),
  pg_temp.everyone('0'), 'can_see_record still refuses alert (LOG P1-T04 decision 9)');

-- ---- page remarks -----------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'sales') $q$),
  pg_temp.want('1 1 0 0 1 1 1 1 0 0 0 0 1 0'), 'page sales: top, Head of Sales, Sales Exec, Sales Ops, AM, Finance');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'people') $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'page people: top and HR only (narrower than the sidebar)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'content') $q$),
  pg_temp.want('1 1 1 1 1 0 0 1 1 1 0 0 0 0'), 'page content: top, DMH, OH, Head of Sales, AM, social media TL and Employee');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'tasks') $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 0 0 0'), 'page tasks: the roles with Tasks and projects in docs/04 §3 (round 2, QA I-3: not HR, Talent, Finance or the Portal Admin)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'reviews') $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'page reviews: the Founder and the Business Head');
-- P5-GLUE: /decisions and /departments have their own; what was written under reviews before is read by nobody more.
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'decisions') $q$),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 0'), 'page decisions: whoever opens /decisions (docs/04 §3 Decisions), nobody else');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'depts') $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 0 0 0 0 0'), 'page depts: whoever opens /departments (docs/04 §2), nobody else');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'projects') $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 0 0 0'), 'page projects: whoever opens /projects (docs/04 §3 Tasks and projects), nobody else');
select is(pg_temp.matrix($q$ select public.start_thread(p_record_type => 'page', p_record_id => null, p_page_key => 'decisions', p_anchor => null, p_type => 'note', p_body => 'GLUE') $q$),
  pg_temp.want('1 1 1 1 1 42501 42501 1 1 42501 42501 42501 42501 42501'), 'and they write there, nobody else');
select is((select string_agg(page_key || ' ' || label || ' ' || link_path, ', ' order by page_key) from threads.pages() where page_key in ('reviews', 'decisions', 'depts', 'projects', 'home')),
  'decisions Reviews and decisions /decisions, depts Departments /departments, projects Projects /projects, reviews Overview /', 'where they lead; the home of everybody is no page for remarks');
select is((select array_agg(k order by k) from public.settings s, jsonb_object_keys(s.value) k where s.key = 'page_owners'),
  (select array_agg(page_key order by page_key) from threads.pages()), 'each page has its owner in the settings');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'no_such_page')
                              or public.can_see_thread_record('page', 'b0000000-0000-4000-8000-000000000001', 'sales') $q$),
  pg_temp.everyone('0'), 'unknown pages, and a page remark with a record id: nobody');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('page', 'b0000000-0000-4000-8000-000000000001') $q$),
  pg_temp.everyone('0'), 'can_see_record(''page'') is refused (a page has no id)');

-- ---- unknown types and signed out -------------------------------------------------------------------
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('thread', 'd0000000-0000-4000-8000-000000000001', null)
                              or public.can_see_thread_record('daily_update', 'd0000000-0000-4000-8000-000000000001', null)
                              or public.can_see_thread_record(null, 'd0000000-0000-4000-8000-000000000001', null)
                              or public.can_see_thread_record('task', null, 'tasks') $q$),
  pg_temp.everyone('0'), 'other record types, a missing type or a missing id: nobody');
select is(
  public.can_see_thread_record('task', 'd0000000-0000-4000-8000-000000000001', null)
  or public.can_see_thread_record('page', null, 'tasks') or public.can_see_page('tasks')
  or public.can_see_thread('09000000-0000-4000-8000-000000000001'),
  false, 'signed out: every remark helper answers no');

-- ---- 'thread' in can_see_record: as the remark's record; participation never widens ------------------
insert into public.threads (id, record_type, record_id, page_key, type) values
  ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'note'),
  ('09000000-0000-4000-8000-000000000002', 'person', 'a0000000-0000-4000-8000-000000000010', 'people', 'note');
insert into public.thread_participants (thread_id, person_id, role) values
  ('09000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000012', 'watcher'),
  ('09000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000012', 'watcher');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('thread', '09000000-0000-4000-8000-000000000001') $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'can_see_record(''thread''): the readers of the remark''s record (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 from public.threads $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 1 0 0 0'),
  'threads_select: as the record (the task remark for its readers, the person remark for HR); Talent, a participant of both, reads neither (no widening) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 from public.threads t
    where public.can_see_thread(t.id) is distinct from public.can_see_record('thread', t.id) $q$),
  pg_temp.everyone('0'), 'can_see_thread = can_see_record(''thread'')');
select is(pg_temp.matrix($q$ select 1 from public.thread_participants $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 1 0 0 0'), 'thread_participants: as the remark (Q-35: the Operations Head too)');

-- ---- the seam ---------------------------------------------------------------------------------------
select is(
  (select array[pg_get_functiondef('public.can_see_thread_record(text, uuid, text)'::regprocedure)
                  ~ 'private\.can_read_record_content\(p_record_type, p_record_id\)',
                to_regprocedure('threads.record_content_readable(text, uuid)') is null]),
  array[true, true], 'the ten record types use P1-T04''s content check directly; the draft''s seam is gone (one content check)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_thread_record('task', 'd0000000-0000-4000-8000-000000000099', null) $q$),
  pg_temp.everyone('0'), 'a record that does not exist: nobody');

select * from finish();
rollback;
