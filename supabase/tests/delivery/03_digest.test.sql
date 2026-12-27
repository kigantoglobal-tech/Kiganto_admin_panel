-- P1-T12: the 09:00 digest (docs/03 §6): who gets it and when, what it lists, once a day, retries.
-- delivery.digest_claim and delivery.report are driven with fixed IST times as the owner; the remark is
-- raised through the real thread path as the seeded Team Lead. Fictional fixtures, rolled back.
begin;
select plan(24);

create function pg_temp.ist(t text) returns timestamptz language sql immutable as $$
  select (t::timestamp at time zone 'Asia/Kolkata') $$;
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- People: Vani (active, things waiting), Wasim (active, nothing waiting), Xavier (exited, things
-- waiting), the seeded Team Lead (Isha) linked so she can raise a remark. auth_user_id = id, as the
-- P1-T09 tests do.
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000009';
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                           employment_status, auth_user_id)
select v.id::uuid, v.email, v.name, v.short, 'employee', (select id from public.business_units where code = 'agency'),
       (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000009',
       v.status::public.employment_status, v.id::uuid
from (values ('b2000000-0000-4000-8000-000000000001', 'vani.fixture@kigantoglobal.test', 'Vani Fixture', 'Vani F.', 'active'),
             ('b2000000-0000-4000-8000-000000000002', 'wasim.fixture@kigantoglobal.test', 'Wasim Fixture', 'Wasim F.', 'active'),
             ('b2000000-0000-4000-8000-000000000003', 'xavier.fixture@kigantoglobal.test', 'Xavier Fixture', 'Xavier F.', 'exited'))
     v(id, email, name, short, status);

-- Work: Vani's overdue task, a task not yet due, a task waiting for her review, an approved one.
insert into public.tasks (id, key, title, unit_id, department_id, assigned_by, assignee_id, reviewer_id, status, due_at)
select v.id::uuid, v.key, v.title, (select id from public.business_units where code = 'agency'),
       (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000009',
       v.assignee::uuid, v.reviewer::uuid, v.status::public.task_status, pg_temp.ist(v.due)
from (values
  ('b3000000-0000-4000-8000-000000000001', 'KG-9901', 'Fixture overdue reel', 'b2000000-0000-4000-8000-000000000001', null, 'in_progress', '2027-01-04 18:30'),
  ('b3000000-0000-4000-8000-000000000002', 'KG-9902', 'Fixture calendar', 'b2000000-0000-4000-8000-000000000001', null, 'assigned', '2027-01-20 18:30'),
  ('b3000000-0000-4000-8000-000000000003', 'KG-9903', 'Fixture caption set', 'b2000000-0000-4000-8000-000000000003', 'b2000000-0000-4000-8000-000000000001', 'submitted', '2027-01-20 18:30'),
  ('b3000000-0000-4000-8000-000000000004', 'KG-9904', 'Fixture old post', 'b2000000-0000-4000-8000-000000000003', 'b2000000-0000-4000-8000-000000000001', 'approved', '2027-01-02 18:30'),
  ('b3000000-0000-4000-8000-000000000005', 'KG-9905', 'Fixture exited work', 'b2000000-0000-4000-8000-000000000003', null, 'in_progress', '2027-01-04 18:30'))
  v(id, key, title, assignee, reviewer, status, due);
-- An alert Vani owns; its detail holds a figure that must never reach an email.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, link_query, state)
values ('b4000000-0000-4000-8000-000000000001', 'task_overdue', 'task_overdue:fixture-9901', 'task',
        'b3000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 'medium', 'KG-9901',
        'Overdue by 1 day; fee 125000', '/tasks/KG-9901', 'alert=b4000000-0000-4000-8000-000000000001', 'open'),
       ('b4000000-0000-4000-8000-000000000002', 'task_overdue', 'task_overdue:fixture-9905', 'task',
        'b3000000-0000-4000-8000-000000000005', 'b2000000-0000-4000-8000-000000000003', 'medium', 'KG-9905',
        'Overdue', '/tasks/KG-9905', null, 'open');

-- The Team Lead raises an instruction on KG-9902: its owner is the assignee, Vani (docs/03 §3).
select is(
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('b5000000-0000-4000-8000-000000000001', 'task', 'b3000000-0000-4000-8000-000000000002', 'tasks', 'instruction') $q$)
  || ' ' ||
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('b5000000-0000-4000-8000-000000000001', public.current_person_id(), 'Fixture: please plan the calendar') $q$),
  'ok ok', 'fixture remark raised by the Team Lead');
select is((select assignee_id::text from public.threads where id = 'b5000000-0000-4000-8000-000000000001'),
  'b2000000-0000-4000-8000-000000000001', 'its owner is Vani');
update public.threads set due_at = pg_temp.ist('2027-01-04 18:30') where id = 'b5000000-0000-4000-8000-000000000001';

create function pg_temp.claim(at text) returns text language sql as $$
  select coalesce(string_agg(c.display_name || ':' || c.attempt || ':' || c.digest_date, ' ' order by c.display_name), '-')
  from delivery.digest_claim(pg_temp.ist(at), 200) c
  where c.recipient_id::text like 'b2000000-%' $$;

-- ---- what the digest lists -------------------------------------------------------------------------------
select is(
  delivery.digest_items('b2000000-0000-4000-8000-000000000001', pg_temp.ist('2027-01-05 09:00')),
  jsonb_build_array(
    jsonb_build_object('key', 'remarks_waiting', 'count', 1, 'items', jsonb_build_array(jsonb_build_object(
      'label', 'KG-9902 · Fixture calendar', 'link', '/tasks/KG-9902?thread=b5000000-0000-4000-8000-000000000001', 'overdue', true))),
    jsonb_build_object('key', 'tasks_overdue', 'count', 1, 'items', jsonb_build_array(jsonb_build_object(
      'label', 'KG-9901 · Fixture overdue reel', 'link', '/tasks/KG-9901', 'overdue', true))),
    jsonb_build_object('key', 'alerts', 'count', 1, 'items', jsonb_build_array(jsonb_build_object(
      'label', 'Task overdue · KG-9901', 'link', '/tasks/KG-9901?alert=b4000000-0000-4000-8000-000000000001', 'overdue', false))),
    jsonb_build_object('key', 'reviews_waiting', 'count', 1, 'items', jsonb_build_array(jsonb_build_object(
      'label', 'KG-9903 · Fixture caption set', 'link', '/tasks/KG-9903', 'overdue', false)))),
  'Vani: her remark (overdue), her overdue task, her alert (rule name and record, not the detail), the review waiting');
select is(delivery.digest_items('b2000000-0000-4000-8000-000000000002', pg_temp.ist('2027-01-05 09:00')), '[]'::jsonb,
  'Wasim: nothing');
select is(delivery.digest_title(delivery.digest_items('b2000000-0000-4000-8000-000000000001', pg_temp.ist('2027-01-05 09:00'))),
  'Your morning digest: 1 remark waiting, 1 overdue task, 1 alert, 1 review waiting', 'the one line in the bell');

-- ---- when it goes, and only once a day ------------------------------------------------------------------
select is(pg_temp.claim('2027-01-05 08:59'), '-', 'not before 09:00 IST');
select is(pg_temp.claim('2027-01-05 09:00'), 'Vani F.:1:2027-01-05',
  'at 09:00 on a working day: Vani only (Wasim has nothing, Xavier has exited)');
select results_eq(
  $$ select kind, reason, priority::text, link_path, group_key, email_state::text, email_attempts, title
     from public.notifications where kind = 'digest' and recipient_id::text like 'b2000000-%' $$,
  $$ values ('digest', 'digest', 'low', '/inbox', 'digest:2027-01-05', 'sending', 1,
             'Your morning digest: 1 remark waiting, 1 overdue task, 1 alert, 1 review waiting') $$,
  'one digest notification: the in-app record, its email claimed');
select is(pg_temp.claim('2027-01-05 09:04'), '-', 'a run while the first is still sending (5-minute lease) does not claim it again');
select ok(delivery.digest_items('b2000000-0000-4000-8000-000000000001', pg_temp.ist('2027-01-05 09:00'))::text !~ '125000|fee',
  'the alert detail (it holds a figure) is never in the digest (docs/08 Email)');
select is(delivery.report(jsonb_build_array(jsonb_build_object('notification_id',
            (select id from public.notifications where kind = 'digest' and recipient_id = 'b2000000-0000-4000-8000-000000000001'),
            'channel', 'email', 'attempt', 1, 'ok', true, 'detail', 'mock')), pg_temp.ist('2027-01-05 09:01'), 'digest'), 1,
  'the send is reported');
select is(pg_temp.claim('2027-01-05 10:00') || ' / ' || pg_temp.claim('2027-01-05 11:45'), '- / -',
  'sent: never claimed again that day');
select is((select count(*)::int from public.notifications where kind = 'digest' and recipient_id::text like 'b2000000-%'), 1,
  'still one digest row for the day');
select throws_ok($$ insert into public.notifications (recipient_id, kind, reason, title, link_path, group_key)
                    values ('b2000000-0000-4000-8000-000000000001', 'digest', 'digest', 'x', '/inbox', 'digest:2027-01-05') $$,
  '23505', null, 'a second digest for the same day cannot be written (notifications_digest_once_idx)');

select is(pg_temp.claim('2027-01-06 09:00'), 'Vani F.:1:2027-01-06', 'the next working day: a new digest');
select is(pg_temp.claim('2027-01-10 09:00'), '-', 'Sunday is not a working day (work.is_working_day): no digest');
select is(pg_temp.claim('2027-01-07 12:00'), '-', 'more than 3 hours after the digest time: not sent late');
select is(pg_temp.claim('2027-01-07 11:59'), 'Vani F.:1:2027-01-07', 'within 3 hours: sent');

-- ---- the person's own digest time; retries ----------------------------------------------------------------
insert into public.person_settings (person_id, digest_time) values ('b2000000-0000-4000-8000-000000000001', '10:30');
select is(pg_temp.claim('2027-01-08 10:00'), '-', 'digest_time 10:30: nothing at 10:00');
select is(pg_temp.claim('2027-01-08 10:30'), 'Vani F.:1:2027-01-08', 'at 10:30');
select is(delivery.report(jsonb_build_array(jsonb_build_object('notification_id',
            (select id from public.notifications where kind = 'digest' and group_key = 'digest:2027-01-08'
               and recipient_id = 'b2000000-0000-4000-8000-000000000001'),
            'channel', 'email', 'attempt', 1, 'ok', false, 'retry', true, 'detail', 'http_429')), pg_temp.ist('2027-01-08 10:30'), 'digest'), 1,
  'a retryable failure is applied');
select is(pg_temp.claim('2027-01-08 10:30:30'), '-', 'not before the backoff');
select is(pg_temp.claim('2027-01-08 10:31'), 'Vani F.:2:2027-01-08', 'the retry: same digest, try 2, items computed again');
select is((select count(*)::int from public.notifications where kind = 'digest' and group_key = 'digest:2027-01-08'
           and recipient_id::text like 'b2000000-%'), 1, 'the retry reuses the day''s row');

select * from finish();
rollback;
