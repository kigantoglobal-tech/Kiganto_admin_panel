-- P1-T04: Collaboration module RLS (threads, thread_messages, thread_participants, message_reactions,
-- notifications, notification_preferences, person_settings, push_subscriptions, alert_rules, alerts,
-- alert_events, access_requests), for the 14 seeded users. alert_rules is seeded (47 rows); every other
-- row is a fictional fixture in a rolled-back transaction. Expected counts are worked out in the
-- comments. The four thread tables follow P1-T09 (07_threads); the five thread assertions below were
-- P1-T04's deny-all placeholders and now pin P1-T09's rules (updated at P1-T09 apply, coordinator-approved).
-- Self-approval of access requests is closed (LOG P1-T04 decision 10; filed pending, a decider's own
-- request stays pending, person_id is not updatable), and can_see_record refuses
-- record_type 'alert' (decision 9), so alerts_select cannot recurse.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(53);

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
--   brands (can_see_brand): founder, bh, hos, ops, fin all six; am b1-b4 (its AM); tl b1 b2 b4 b6;
--     emp b1 b2 b6; dmh b6 (members); oh, exec, hr, talent, admin none. b5's account_manager_id is the
--     Head of Sales and b6's is the DMH, neither an Account Manager, so manages_brand is false for both.
--   delivery brands (02b): am b1-b4; tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6; nobody else.
--   b1 demo-foods, b2 test-threads, b3 sample-skincare, b4 mock-motors, b5 placeholder-fitness,
--   b6 demo-internal-lab. No contracts are seeded, so no brand reach comes from a contract service.

-- =====================================================================================================
-- Seeded rows
-- =====================================================================================================
select is((select count(*)::int from public.alert_rules), 47, 'seed: 47 alert rules (seed/reference.sql)');
select is(pg_temp.matrix('select 1 from public.alert_rules'), pg_temp.everyone('47'), 'alert_rules: everyone reads all 47');
select is(pg_temp.matrix($q$ insert into public.alert_rules (code, name, severity, schedule) values ('t04_rule', 'x', 'low', 'hourly') $q$),
  pg_temp.everyone('42501'), 'alert_rules insert: nobody (spec/alert_rules.json is the source)');
select is(pg_temp.matrix($q$ update public.alert_rules set enabled = enabled where code = 'task_overdue' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'alert_rules update (thresholds): Founder, Business Head');

-- =====================================================================================================
-- Threads: P1-T09's rules (one fixture row each, inserted as postgres). The remark is on task KG-1001, whose
-- content readers are the Founder, BH, DMH, AM, TL and Employee (24_security_r2, task 1); a remark is read
-- by exactly them, never widened by being named on it (P1-T09 threads/02_visibility, 03_policies).
-- =====================================================================================================
insert into public.threads (id, record_type, record_id, page_key, record_label) values
  ('22000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'KG-1001');
insert into public.thread_messages (id, thread_id, author_id, body) values
  ('22010000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'Please add captions');
insert into public.thread_participants (thread_id, person_id, role) values
  ('22000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'raiser');
insert into public.message_reactions (message_id, person_id, emoji) values
  ('22010000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'ok');
create temp table threads_t (t text) on commit drop;
insert into threads_t values ('threads'), ('thread_messages'), ('thread_participants'), ('message_reactions');
-- Each of the four rows is read by the readers of task 1, and by nobody else.
select is(array(select t || ': ' || pg_temp.matrix(format('select 1 from public.%I', t)) from threads_t order by t),
  pg_temp.each(array(select t from threads_t), ': ' || pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0')),
  'threads: the remark, its message, participant and reaction are read by the readers of task 1 (P1-T09) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key, record_label)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'KG-1001') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'threads insert (a note on task 1): its readers; everyone else refused (P1-T09) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('22000000-0000-4000-8000-000000000001', public.current_person_id(), 'x') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'thread_messages insert (a reply in one''s own name): the remark''s readers (P1-T09) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.thread_participants (thread_id, person_id, role)
    values ('22000000-0000-4000-8000-000000000001', public.current_person_id(), 'watcher') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 23505 1 42501 42501 42501 42501'),
  'thread_participants insert (oneself as watcher): the remark''s readers; the TL is in already as the raiser (P1-T09) (Q-35: the Operations Head too)');
select is(array[pg_temp.matrix($q$ insert into public.message_reactions (message_id, person_id, emoji)
                    values ('22010000-0000-4000-8000-000000000001', public.current_person_id(), 'ack') $q$),
                 pg_temp.matrix($q$ insert into public.message_reactions (message_id, person_id, emoji)
                    values ('22010000-0000-4000-8000-000000000001', public.current_person_id(), 'up') $q$)],
  array[pg_temp.want('1 1 1 1 42501 42501 42501 1 1 23505 42501 42501 42501 42501'), pg_temp.everyone('42501')],
  'message_reactions insert (one''s own ''ack''): the remark''s readers (the Employee has one there already: one for each person, P5); an emoji outside ack, thumbs_up, eyes: nobody (P1-T09 round 2, QA I-2) (Q-35: the Operations Head too)');
select is(array(select t || ': ' || pg_temp.matrix(format('update public.%I set person_id = person_id', t))
                from threads_t where t in ('thread_participants', 'message_reactions') order by t)
          || array(select 'threads: ' || pg_temp.matrix('update public.threads set anchor = anchor'))
          || array(select 'thread_messages: ' || pg_temp.matrix('update public.thread_messages set body = body')),
  array['message_reactions: ' || pg_temp.everyone('42501'), 'thread_participants: ' || pg_temp.everyone('42501'),
        'threads: ' || pg_temp.everyone('42501'), 'thread_messages: ' || pg_temp.want('0 0 0 0 0 0 0 0 1 0 0 0 0 0')],
  'threads update: person_id and anchor are not updatable by anyone (column grants); a message body only by its author, the TL (P1-T09)');

-- =====================================================================================================
-- Notifications and a person's own settings
-- =====================================================================================================
insert into public.notifications (id, recipient_id, kind, reason, title, link_path) values
  ('22100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'task_assigned', 'assignee', 'New task', '/tasks'),
  ('22100000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'review_waiting', 'reviewer', 'Review', '/tasks');
select is(pg_temp.matrix('select 1 from public.notifications'),
  pg_temp.want('0 0 0 0 0 0 0 0 1 1 0 0 0 0'), 'notifications: the recipient only (not even the Founder)');
select is(pg_temp.matrix($q$ insert into public.notifications (recipient_id, kind, reason, title, link_path)
    values (public.current_person_id(), 'x', 'x', 'x', '/') $q$),
  pg_temp.everyone('42501'), 'notifications insert: notify() only');
select is(pg_temp.matrix($q$ update public.notifications set done_at = now() where id = '22100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'notifications update: the recipient (done, snooze)');

insert into public.notification_preferences (person_id, kind) values ('a0000000-0000-4000-8000-000000000010', 'task_assigned');
select is(pg_temp.matrix('select 1 from public.notification_preferences'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'notification_preferences: the owner only');
select is(pg_temp.matrix($q$ insert into public.notification_preferences (person_id, kind) values (public.current_person_id(), 't04_kind') returning person_id $q$),
  pg_temp.everyone('1'), 'notification_preferences insert: own');
select is(pg_temp.matrix($q$ insert into public.notification_preferences (person_id, kind) values ('a0000000-0000-4000-8000-000000000010', 't04_kind') returning person_id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'notification_preferences insert for the Employee: only the Employee');
select is(pg_temp.matrix($q$ update public.notification_preferences set push = false $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'notification_preferences update: own rows only');

-- Nobody has person_settings yet, so everyone can create their own; then the Employee gets one.
select is(pg_temp.matrix($q$ insert into public.person_settings (person_id) values (public.current_person_id()) returning person_id $q$),
  pg_temp.everyone('1'), 'person_settings insert: own');
select is(pg_temp.matrix($q$ insert into public.person_settings (person_id) values ('a0000000-0000-4000-8000-000000000010') returning person_id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'person_settings insert for the Employee: only the Employee');
insert into public.person_settings (person_id) values ('a0000000-0000-4000-8000-000000000010');
select is(pg_temp.matrix('select 1 from public.person_settings'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'person_settings: the owner only');
select is(pg_temp.matrix($q$ update public.person_settings set theme = 'dark' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'person_settings update: own row only');

insert into public.push_subscriptions (id, person_id, endpoint, p256dh, auth) values
  ('22200000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'https://fcm.googleapis.com/fcm/send/t04-1', 'test-key', 'test-auth');
select is(pg_temp.matrix('select 1 from public.push_subscriptions'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'push_subscriptions: the owner only');
select is(pg_temp.matrix($q$ insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
    values (public.current_person_id(), 'https://fcm.googleapis.com/fcm/send/t04-2', 'k', 'a') returning id $q$),
  pg_temp.everyone('1'), 'push_subscriptions insert: own');
select is(pg_temp.matrix($q$ insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
    values ('a0000000-0000-4000-8000-000000000010', 'https://fcm.googleapis.com/fcm/send/t04-3', 'k', 'a') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'push_subscriptions insert for the Employee: only the Employee');
select is(pg_temp.matrix($q$ update public.push_subscriptions set user_agent = 'x' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'push_subscriptions update: own rows only');

-- =====================================================================================================
-- Alerts
-- =====================================================================================================
-- AL1 task_overdue on task 1, owner the Employee.
-- AL2 integration_stale on a sync run that does not exist, owner HR.
-- AL3 brand_health_red on b5, owner the Head of Sales.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('22300000-0000-4000-8000-000000000001', 'task_overdue', 't04-1', 'task', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000010', 'medium', 'KG-1001 overdue', 'Due yesterday', '/tasks'),
  ('22300000-0000-4000-8000-000000000002', 'integration_stale', 't04-2', 'sync_run', '22399999-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000011', 'high', 'Sheets sync stale', 'No run for 2 hours', '/settings/integrations'),
  ('22300000-0000-4000-8000-000000000003', 'brand_health_red', 't04-3', 'brand', 'b0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000005', 'high', 'Placeholder fitness is red', 'Two misses', '/brands');
insert into public.alert_events (id, alert_id, kind) values
  ('22310000-0000-4000-8000-000000000001', '22300000-0000-4000-8000-000000000001', 'raised'),
  ('22310000-0000-4000-8000-000000000002', '22300000-0000-4000-8000-000000000002', 'raised');
-- AL1: top; the owner's line (emp, tl, dmh); readers of task 1 (dmh, am, tl, emp).
-- AL2: top; the owner's line (hr); the Portal Admin (an integration rule). The record does not exist.
-- AL3: top; the owner's line (hos); readers of b5 (hos, ops, fin).
select is(pg_temp.matrix('select 1 from public.alerts'),
  pg_temp.want('3 3 1 1 1 0 1 2 1 1 1 0 1 1'), 'alerts: owner and line, top, Portal Admin for integration rules, readers of the record (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.alerts (rule_code, dedupe_key, record_type, owner_id, severity, title, detail, link_path)
    values ('task_overdue', 't04-x', 'task', public.current_person_id(), 'low', 'x', 'x', '/') $q$),
  pg_temp.everyone('42501'), 'alerts insert: the alert engine only (G-16)');
select is(pg_temp.matrix($q$ update public.alerts set ack_note = 'On it' where id = '22300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'alerts update (AL1): owner, line, top; the AM reads it through the task but does not act');
select is(pg_temp.matrix($q$ update public.alerts set ack_note = 'Checking' where id = '22300000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 1'), 'alerts update (AL2): owner HR, top, the Portal Admin');
-- R2 hands AL1 to the AM: outside the owner's line (the AM reports to the Head of Sales), but a reader of
-- task 1 with a login, so the hand-over check (P1-T13 round 3, security L-2) lets it through.
select is(pg_temp.matrix($q$ update public.alerts set owner_id = 'a0000000-0000-4000-8000-000000000008' where id = '22300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 0 42501 42501 0 0 0 0'), 'R2: handing AL1 to someone outside one''s line: only top');
-- Talent cannot read task 1, so nobody may hand AL1 to them (P1-T13 round 3, L-2): the top gets the
-- hand-over check's 22023; the owner's line is refused first by the policy (42501: Talent is outside
-- their reach, and nothing is said about them); everyone else cannot act on AL1 at all (0 rows).
select is(pg_temp.matrix($q$ update public.alerts set owner_id = 'a0000000-0000-4000-8000-000000000012' where id = '22300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('22023 22023 42501 0 0 0 0 0 42501 42501 0 0 0 0'), 'L-2: handing AL1 to someone who cannot read its task: refused for everyone');
select is(pg_temp.matrix('select 1 from public.alert_events'),
  pg_temp.want('2 2 1 1 0 0 0 1 1 1 1 0 0 1'), 'alert_events: as the alert (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.alert_events (alert_id, kind) values ('22300000-0000-4000-8000-000000000001', 'note') $q$),
  pg_temp.everyone('42501'), 'alert_events insert: the alert engine only');
select is(pg_temp.matrix('update public.alert_events set note = note'), pg_temp.everyone('42501'), 'alert_events update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- can_see_record refuses record_type 'alert' (LOG P1-T04 decision 9), so alerts_select cannot recurse.
-- AL4 (inserted here, after the counts above) is an alert about AL1 (record_type alert), owned by Talent.
-- It is read through its owner only: top, and Talent's line (talent, hr). AL1's readers through its task
-- (dmh, am, tl, emp) get nothing from the record path, and neither does anyone through can_see_record.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('22300000-0000-4000-8000-000000000004', 'task_overdue', 't04-4', 'alert', '22300000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000012', 'low', 'KG-1001 alert still open', 'Raised again', '/alerts');
insert into public.alert_events (id, alert_id, kind) values
  ('22310000-0000-4000-8000-000000000004', '22300000-0000-4000-8000-000000000004', 'raised');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('alert', '22300000-0000-4000-8000-000000000001') $q$),
  pg_temp.everyone('0'), 'can_see_record(''alert'', AL1): false for everyone, AL1''s readers included');
select is(pg_temp.matrix($q$ select 1 from public.alerts where id = '22300000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 1 0 0'), 'AL4 (record_type alert): top and the owner''s line only; no recursion');
select is(pg_temp.matrix($q$ select 1 from public.alert_events where alert_id = '22300000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 1 0 0'), 'alert_events of AL4: as AL4 (the subquery on alerts runs as the caller)');

-- =====================================================================================================
-- Access requests
-- =====================================================================================================
-- AR1 (emp): emp; deciders top, tl, dmh (line), tl (social media TL); the Portal Admin. The Founder reads
-- AR1 but decides only as direct manager or Q-19 cover (round 2, QA D-4), so updates no row of it.
-- AR2 (exec): exec; deciders top, hos (line); the Portal Admin.
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values
  ('22400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000003', 'Cover for a colleague'),
  ('22400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000006', 'department', pg_temp.dept('social_media'), 'Joint pitch');
select is(pg_temp.matrix('select 1 from public.access_requests'),
  pg_temp.want('2 2 1 0 1 1 0 0 1 1 0 0 0 2'), 'access_requests: requester, deciders, Portal Admin');
select is(pg_temp.matrix($q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
    values (public.current_person_id(), 'brand', 'b0000000-0000-4000-8000-000000000001', 'x') returning id $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 42501'),
  'access_requests insert: everyone for themself, except the Portal Admin (P1-T17 round 3, QA D-1: docs/04 §1)');
select is(pg_temp.matrix($q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
    values ('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000001', 'x') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'access_requests insert for the Employee: only the Employee');
select is(pg_temp.matrix($q$ update public.access_requests set status = 'approved' where id = '22400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 0'), 'access_requests update (AR1): deciders; not the requester, not the Portal Admin, not the Founder (D-4) (P2-T11: the Founder too)');
-- No self-approval (LOG P1-T04 decision 10): a request is filed only as pending, and a decider's own request
-- stays pending. AR3 (inserted here, after the reads above) is the Business Head's own request: the BH
-- decides other people's requests (can_decide_access_request) but not this one; the Founder (above the
-- BH) can. While it is pending the BH may still edit it.
select is(pg_temp.matrix($q$ insert into public.access_requests (person_id, scope_type, scope_id, reason, status)
    values (public.current_person_id(), 'brand', 'b0000000-0000-4000-8000-000000000001', 'x', 'approved') returning id $q$),
  pg_temp.everyone('42501'), 'self-approval: nobody files their own access request as approved');
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values
  ('22400000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'brand', 'b0000000-0000-4000-8000-000000000003', 'Account review');
select is(pg_temp.matrix($q$ update public.access_requests set status = 'approved' where id = '22400000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 42501 0 0 0 0 0 0 0 0 0 0 0 0'), 'self-approval: the Business Head cannot approve their own request (AR3); the Founder can');
-- The requester never changes (column grants without person_id): the BH cannot hand AR3 to the
-- Employee and approve it in one statement. The privilege check refuses everyone.
select is(pg_temp.matrix($q$ update public.access_requests set person_id = 'a0000000-0000-4000-8000-000000000010', status = 'approved'
    where id = '22400000-0000-4000-8000-000000000003' $q$),
  pg_temp.everyone('42501'), 'self-approval: nobody moves an access request to another person (person_id is not updatable)');
select is(pg_temp.matrix($q$ update public.access_requests set reason = 'Account review, Q1' where id = '22400000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('42501 1 0 0 0 0 0 0 0 0 0 0 0 0'),
  'AR3 still pending: the Business Head may edit their own request; the Founder decides it but never rewrites its reason (P1-T17 round 2, security L-2)');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('threads'), ('thread_messages'), ('thread_participants'), ('message_reactions'), ('notifications'),
  ('notification_preferences'), ('person_settings'), ('push_subscriptions'), ('alert_rules'), ('alerts'), ('alert_events'),
  ('access_requests');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 12 collaboration tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Employee reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000010', array(select t from mod), 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000010', array(select t from mod)),
  'exit_on today (IST): the Employee keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000010', array(select t from mod), -1),
          pg_temp.each(array(select t from mod), ' 0'),
  'exit_on passed, status unchanged: the Employee reads nothing in every collaboration table');
select is(pg_temp.run_on('a0000000-0000-4000-8000-000000000010', -1,
    $q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
        values ('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000001', 'x') $q$),
  '42501', 'exit_on passed: the Employee cannot write an access request');

-- The Employee reads rows in every non-thread table above; once exited, nothing.
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000010', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Employee: 0 rows in every collaboration table');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.access_requests (person_id, scope_type, scope_id, reason)
        values ('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000001', 'x') $q$),
  '42501', 'exited Employee: cannot file an access request');

select * from finish();
rollback;
