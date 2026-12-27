-- P4-T06: the alert rule joining_documents_due (docs/02 F21): raised, one per person, for HR, escalated,
-- cleared, and silent about what the documents are. People are fictional; dates are in 2027.
begin;
select plan(23);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- J1 to J6, the people of this file.
create function pg_temp.j(n int) returns uuid language sql immutable as $$
  select ('a4060000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(t timestamptz) returns void language sql as $$
  select null::void from alerts.run('daily', t, 'joining_documents_due');
$$;
create function pg_temp.live() returns text language sql stable as $$
  select coalesce(string_agg(right(record_id::text, 1), ' ' order by record_id), 'none')
  from public.alerts where rule_code = 'joining_documents_due' and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- J1 joined Mon 4 Jan 2027 with a private row; J2 the same day with none; J3 documents in; J4 an existing
-- employee loaded as active (never welcomed); J5 active and welcomed; J6 exited.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, welcome_sent_at)
select pg_temp.j(n), 't406.j' || n || '@kigantoglobal.test', 'T406 Person ' || n, 'employee', d.unit_id, d.id, pg_temp.p(9),
       s::public.employment_status, '2027-01-04', w
from (values (1, 'onboarding', null::timestamptz), (2, 'onboarding', null), (3, 'onboarding', null), (4, 'active', null),
             (5, 'active', '2027-01-01 09:00+05:30'), (6, 'exited', null)) x(n, s, w)
cross join public.departments d where d.code = 'social_media';
insert into public.people_private (person_id, personal_phone, emergency_contact, documents_complete, documents_due_on) values
  (pg_temp.j(1), '+91 00000 40601', 'T406SECRET contact', false, '2027-01-06'),
  (pg_temp.j(3), null, null, true, '2027-01-06'),
  (pg_temp.j(4), null, null, false, '2027-01-06'),
  (pg_temp.j(5), null, null, null, '2027-01-06'),
  (pg_temp.j(6), null, null, false, '2027-01-06');

select pg_temp.run('2027-01-06 09:59+05:30');
select is(pg_temp.live(), 'none', 'nothing before 10:00 on the second day after joining');
select pg_temp.run('2027-01-06 10:00+05:30');
select is(pg_temp.live(), '1 2 5', 'then: documents not in, a private row that does not exist, and a flag never set; not one who is done, was here before, or left');
select is((select a.record_type || ' ' || a.severity || ' ' || right(a.owner_id::text, 2) || ' ' || a.link_path || ' ' || a.title || ' | ' || a.detail
           from public.alerts a where a.dedupe_key = 'joining_documents_due:' || pg_temp.j(1)),
  'person medium 11 /people/' || pg_temp.j(1) || ' Joining documents due: T406 Person 1 | Joined Mon 04 Jan. The joining documents are not all received yet. Collect them, then tick it in Private details.',
  'it is HR''s, medium, on the person, and opens the joining tab');
select ok((select a.link_query like 'tab=joining%' from public.alerts a where a.dedupe_key = 'joining_documents_due:' || pg_temp.j(1)), 'the link names the tab');
select is((select a.department_id from public.alerts a where a.dedupe_key = 'joining_documents_due:' || pg_temp.j(1)), null, 'it carries no department');
select is((select string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind, ', ' order by n.recipient_id)
           from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = 'joining_documents_due:' || pg_temp.j(1)),
  '11 alert_raised', 'HR is told, and nobody else yet');
select is((select string_agg(lpad(u.n::text, 2, '0'), ' ' order by u.n) from generate_series(1, 14) u(n)
           where pg_temp.val(pg_temp.p(u.n), $q$ select count(*)::text from public.alerts where rule_code = 'joining_documents_due' $q$) <> '0'),
  '01 02 11', 'read by HR and by the Founder and the Business Head (docs/04 §3 Alerts), not by the joiner''s Team Lead');

select pg_temp.run('2027-01-06 11:00+05:30');
select is((select count(*)::int from public.alerts where rule_code = 'joining_documents_due'), 3, 'a second run opens nothing twice');
select is((select max(escalation_level) from public.alerts where rule_code = 'joining_documents_due'), 0, 'not escalated on the same day');
select pg_temp.run('2027-01-07 11:00+05:30');
select is((select string_agg(distinct right(n.recipient_id::text, 2), ' ') from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.rule_code = 'joining_documents_due' and n.kind = 'alert_escalated'), '02', 'the Business Head after one more working day');

update public.people_private set documents_complete = true where person_id = pg_temp.j(1);
select pg_temp.run('2027-01-08 10:00+05:30');
select is(pg_temp.live(), '2 5', 'documents received clears it');
select is((select state || ' ' || resolution_note from public.alerts where dedupe_key = 'joining_documents_due:' || pg_temp.j(1)),
  'auto_resolved Cleared: the joining documents were received, or the person left.', 'with the reason');
update public.people set employment_status = 'exited' where id = pg_temp.j(2);
select pg_temp.run('2027-01-09 10:00+05:30');
select is(pg_temp.live(), '5', 'leaving clears it');
update public.people_private set documents_complete = false where person_id = pg_temp.j(1);
select pg_temp.run('2027-01-11 10:00+05:30');
select is((select count(*)::int from public.alerts where dedupe_key = 'joining_documents_due:' || pg_temp.j(1)), 2, 'untick it and a new episode opens');

-- Q-2 (review): on leave or on notice the documents are still owed; only then does the reason stay true.
update public.people set employment_status = 'on_leave' where id = pg_temp.j(5);
select pg_temp.run('2027-01-11 11:00+05:30');
select is(pg_temp.live(), '1 5', 'on leave: still open');
update public.people set employment_status = 'notice' where id = pg_temp.j(5);
select pg_temp.run('2027-01-11 12:00+05:30');
select is(pg_temp.live(), '1 5', 'on notice: still open');
select is((select count(*)::int from public.alerts where dedupe_key = 'joining_documents_due:' || pg_temp.j(5)), 1, 'and it is the same alert');
update public.people set employment_status = 'active' where id = pg_temp.j(5);

-- A later joining date moves the due day and clears it until then.
update public.people set joined_on = '2027-01-18' where id = pg_temp.j(1);
select is((select documents_due_on from public.people_private where person_id = pg_temp.j(1)), '2027-01-20'::date, 'the due day follows the joining date');
select pg_temp.run('2027-01-12 10:00+05:30');
select is(pg_temp.live(), '5', 'and the alert clears until the new day');
update public.people_private set documents_due_on = null where person_id = pg_temp.j(1);
select pg_temp.run('2027-01-20 10:00+05:30');
select is(pg_temp.live(), '1 5', 'without a stored due day it is worked out from the joining date');

-- The joiner is the only HR person: the Business Head owns it, never the joiner.
update public.people set employment_status = 'exited' where role = 'hr';
update public.people set role = 'hr', department_id = null where id = pg_temp.j(5);
select pg_temp.run('2027-01-21 10:00+05:30');
select is((select right(a.owner_id::text, 2) from public.alerts a where a.dedupe_key = 'joining_documents_due:' || pg_temp.j(5) and a.state = 'open'),
  '02', 'the only HR person never owns the alert about themself');

select is((select count(*)::int from public.alerts a where a.rule_code = 'joining_documents_due'
           and concat_ws(' ', a.title, a.detail, a.link_query, a.resolution_note) ~* 'T406SECRET|40601|pan|aadhaar|bank'), 0,
  'no private detail and no document name in any alert');
select is((select count(*)::int from public.notifications n join public.alerts a on a.id = n.alert_id where a.rule_code = 'joining_documents_due'
           and concat_ws(' ', n.title, n.body, n.link_query) ~* 'T406SECRET|40601|pan|aadhaar|bank'), 0, 'nor in any notification');
select * from finish();
rollback;
