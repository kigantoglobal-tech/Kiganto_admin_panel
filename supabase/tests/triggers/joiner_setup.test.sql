-- P1-T21: the New joiner side panel (docs/09 §8, docs/02 F27), migrations 20261224400000_06_triggers_joiners.sql
-- and 20261224400100_09_alert_rules_joiners.sql.
--   shape      the joiner_setups triggers, who may run what;
--   M1         the private step never stays in joiner_setups.draft (any depth, any writer) and never
--              reaches the audit log, after a save and after Create (P1-T02/T05 security M1);
--   guard      a sheet starts as a draft, only Create makes the person, a created sheet is frozen, a
--              cancel needs a reason, the draft is a form;
--   checks     domain, duplicate email (person and other draft), blocking checks, approvers;
--   create     blocked by the checks; then the person, people_private, checklist with tool items,
--              get-started steps, policies, the intro meeting and a department-lead request to the
--              Business Head, who is told; HR only; the private step takes only its 4 fields;
--   decide     only the approver; a decline needs a note; approval makes the lead; once only;
--   access     who sees a sheet and a request (docs/04);
--   alerts     setup_request_pending and joiner_setup_stale raise, are owned and clear.
-- Fixtures are fictional (G-13), inserted in this rolled-back transaction. No salary, bank, PAN or Aadhaar.
begin;
select plan(80);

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

-- The fictional private values; none may appear in a draft or an audit row.
create function pg_temp.private_hits(t text) returns boolean language sql immutable as $$
  select coalesce(t, '') ~ '(99901|99902|99903|j1home|1999-04-05|Fictional Contact)';
$$;

-- People: 01 founder, 02 business head, 03 digital marketing head, 09 team lead, 10 employee, 11 HR.

-- ---------------------------------------------------------------- shape
select is(
  array(select t.tgname::text from pg_trigger t where t.tgrelid = 'public.joiner_setups'::regclass and not t.tgisinternal
          and t.tgname like 'joiner_setups_%' order by t.tgname),
  '{joiner_setups_10_guard,joiner_setups_20_rules}'::text[],
  'joiner_setups: the guard runs before the rules (BEFORE triggers fire in name order)');
select ok(not has_function_privilege('authenticated', 'setup.strip_private(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'setup.apply_request(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'setup.private_row(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'setup.joiner_checks(public.joiner_setups)', 'execute'),
          'the setup helpers are the owner''s only');
select ok(has_function_privilege('authenticated', 'public.create_joiner(uuid, jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.decide_setup_request(uuid, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.create_joiner(uuid, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.decide_setup_request(uuid, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.joiner_email_check(text, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.joiner_scope_options()', 'execute'),
          'the panel RPCs: signed-in people only (each checks the caller again)');
select ok(not has_function_privilege('authenticated', 'alerts.rule_setup_request_pending(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'alerts.rule_joiner_setup_stale(timestamptz)', 'execute'),
          'the alert rules are the engine''s only');

-- ---------------------------------------------------------------- M1: a save never keeps the private step
-- J1: a Team Lead for Social media, managed by the Digital Marketing Head, joining in 10 days, asking
-- to be the department lead. The private step is pushed into the draft on purpose, top level and nested.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, tools,
                                    policies, intro_meeting_at, draft)
  select 'f9100000-0000-4000-8000-000000000001', 'p1t21.lead@kigantoglobal.test', 'Joiner Lead', 'team_lead', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 10, '{laptop,canva}', '{Code of conduct}',
         now() + interval '10 days',
         jsonb_build_object(
           'designation', 'Social media lead',
           'personal_phone', '+91 00000 99901',
           'personal_email', 'j1home@example.test',
           'date_of_birth', '1999-04-05',
           'emergency_contact', 'Fictional Contact +91 00000 99902',
           'private', jsonb_build_object('note', 'anything'),
           'requests', jsonb_build_array(jsonb_build_object('kind', 'department_lead', 'scope_id', d.id,
                                                            'personal_phone', '+91 00000 99903')))
  from public.departments d where d.code = 'social_media' $q$), '1', 'HR saves a draft');
select ok(not (draft ?| setup.private_keys()), 'M1: the private keys are removed from the saved draft')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select ok(not pg_temp.private_hits(draft::text), 'M1: none of the private values is in the saved draft (nested included)')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is(draft ->> 'designation', 'Social media lead', 'the rest of the draft is kept')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is(jsonb_array_length(draft -> 'requests'), 1, 'the request is kept, without the private key')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups
     set draft = jsonb_build_object('emergency_contact', 'Fictional Contact 99902', 'designation', 'Lead, social media',
                                    'requests', jsonb_build_array(jsonb_build_object('kind', 'department_lead', 'scope_id', d.id)))
    from public.departments d
   where d.code = 'social_media' and joiner_setups.id = 'f9100000-0000-4000-8000-000000000001' $q$), '1',
  'HR saves again (the panel sends the whole draft) with the private step in it');
select ok(not pg_temp.private_hits(draft::text) and draft ->> 'designation' = 'Lead, social media',
          'M1: the second save is stripped too')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select (draft ?| '{personal_email,personal_phone,date_of_birth,emergency_contact}'::text[])::text
  from public.joiner_setups_public where id = 'f9100000-0000-4000-8000-000000000001' $q$), 'false',
  'HR reads the draft through joiner_setups_public: no private step');
select is((select count(*)::int from public.audit_log a
           where a.table_name = 'joiner_setups' and a.record_id = 'f9100000-0000-4000-8000-000000000001'), 2,
          'both saves are in the audit log');
select is((select count(*)::int from public.audit_log a
           where pg_temp.private_hits(a.before::text) or pg_temp.private_hits(a.after::text)), 0,
          'M1: no audit row holds a private value after the saves');
-- Every writer, the owner too.
update public.joiner_setups set draft = draft || '{"personal_phone": "+91 00000 99901"}'::jsonb
where id = 'f9100000-0000-4000-8000-000000000001';
select ok(not (draft ? 'personal_phone'), 'M1: the owner''s writes are stripped too')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------- guard
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name, status)
  values ('p1t21.x1@kigantoglobal.test', 'Skip Draft', 'created') $q$), '42501', 'a sheet cannot start as created');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name, person_id)
  values ('p1t21.x2@kigantoglobal.test', 'Own Person', 'a0000000-0000-4000-8000-000000000010') $q$), '42501',
  'a sheet cannot name its person');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'created' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'only Create moves a draft to created');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set person_id = 'a0000000-0000-4000-8000-000000000010'
  where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501', 'person_id is Create''s');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'cancelled' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '22023',
  'a cancel needs a reason');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set draft = '[1, 2]'::jsonb where id = 'f9100000-0000-4000-8000-000000000001' $q$), '22023',
  'the draft is a form (an object)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.joiner_setups (work_email, full_name) values ('p1t21.x3@kigantoglobal.test', 'Not HR') $q$), '42501',
  'only HR files a joiner sheet');

-- ---------------------------------------------------------------- checks
select is((select (checks ->> 'blocking')::int from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'), 0,
          'J1: every blocking check passes');
select is((select a ->> 'approver_id' || ' ' || (a ->> 'kind')
           from public.joiner_setups js, jsonb_array_elements(js.checks -> 'approvers') a
           where js.id = 'f9100000-0000-4000-8000-000000000001'),
          'a0000000-0000-4000-8000-000000000002 department_lead',
          'J1: the department-lead request goes to the Business Head');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select string_agg(c ->> 'code' || '=' || (c ->> 'ok'), ',' order by c ->> 'code')
  from jsonb_array_elements(public.joiner_email_check('someone@example.test')) c $q$),
  'domain=false,email_new=true', 'live check: a domain that is not allowed');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', format($q$
  select c ->> 'text' from jsonb_array_elements(public.joiner_email_check(%L)) c where c ->> 'code' = 'email_new' $q$,
  (select work_email::text from public.people where id = 'a0000000-0000-4000-8000-000000000010'))),
  'This email already belongs to someone in Kiganto OS', 'live check: the email of someone already here');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select c ->> 'text' from jsonb_array_elements(public.joiner_email_check('P1T21.Lead@kigantoglobal.test')) c
  where c ->> 'code' = 'email_new' $q$),
  'Another joiner sheet already uses this email', 'live check: another draft has the email (any case)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select c ->> 'ok' from jsonb_array_elements(public.joiner_email_check('p1t21.lead@kigantoglobal.test',
                                                                        'f9100000-0000-4000-8000-000000000001')) c
  where c ->> 'code' = 'email_new' $q$),
  'true', 'live check: the sheet''s own email is not a duplicate of itself');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select public.joiner_email_check('a@kigantoglobal.test')::text $q$), '42501', 'the live check is HR''s');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select count(*)::text from public.joiner_scope_options() $q$), '42501', 'the scope options are HR''s');

-- J2: a sheet with red checks (domain, department, past joining date without a reason).
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, manager_id, joining_on)
  values ('f9100000-0000-4000-8000-000000000002', 'p1t21.red@example.test', 'Red Checks', 'team_lead',
          'a0000000-0000-4000-8000-000000000003', work.local_date(now()) - 3) $q$), '1', 'HR saves J2');
select is((select string_agg(c ->> 'code', ',' order by c ->> 'code')
           from public.joiner_setups js, jsonb_array_elements(js.checks -> 'items') c
           where js.id = 'f9100000-0000-4000-8000-000000000002'
             and (c ->> 'blocking')::boolean and not (c ->> 'ok')::boolean),
          'department,domain,joining,unit', 'J2: the red checks are the ones that are wrong');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select (public.joiner_setup_checks('f9100000-0000-4000-8000-000000000002') ->> 'blocking') $q$), '4',
  'joiner_setup_checks gives HR the same answer');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000002')::text $q$), '22023', 'Create is blocked by red checks');
select is((select count(*)::int from public.people where work_email = 'p1t21.red@example.test'), 0, 'and nobody was made');

-- ---------------------------------------------------------------- create
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001')::text $q$), '42501', 'only HR clicks Create');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001', '{"personal_phone": "+91 00000 99901", "salary": "1"}')::text $q$),
  '22023', 'the private step takes only its four fields (never salary, bank, PAN or Aadhaar)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001', '{"personal_phone": "12"}')::text $q$),
  '22023', 'a phone number that is not one is refused');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001',
    '{"personal_email": "j1home@example.test", "personal_phone": "+91 00000 99901",
      "date_of_birth": "1999-04-05", "emergency_contact": "Fictional Contact +91 00000 99902"}')::text $q$)
          ~ '^[0-9a-f-]{36}$', 'HR clicks Create: the new person''s id');
select is((select status::text || ' ' || (person_id is not null)::text || ' ' || (created_person_at is not null)::text
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'),
          'created true true', 'the sheet is created and names the person');

create temp table j1 as
select p.* from public.people p where p.work_email = 'p1t21.lead@kigantoglobal.test';
select is((select count(*)::int from j1), 1, 'one person was made');
select is((select role::text || ' ' || employment_status::text || ' ' || (manager_id = 'a0000000-0000-4000-8000-000000000003')::text
                  || ' ' || designation || ' ' || (department_id = (select id from public.departments where code = 'social_media'))::text
                  || ' ' || joined_on::text from j1),
          'team_lead onboarding true Lead, social media true ' || (work.local_date(now()) + 10)::text,
          'the person: Team Lead, onboarding, the manager, designation, department, joining date');
select is((select personal_email || ' ' || personal_phone || ' ' || date_of_birth::text || ' ' || emergency_contact
           from public.people_private where person_id = (select id from j1)),
          'j1home@example.test +91 00000 99901 1999-04-05 Fictional Contact +91 00000 99902',
          'people_private holds the private step');
select ok((select count(*) from public.employee_onboarding_items e where e.person_id = (select id from j1)
           and e.item in ('Access: Laptop', 'Access: Canva team seat')) = 2,
          'the checklist has one item per tool');
select ok((select owner_id from public.employee_onboarding_items e where e.person_id = (select id from j1) and e.item = 'Access: Laptop')
          = setup.holder('portal_admin', (select id from j1)),
          'a tool item is owned as the tool says (laptop: the Portal Admin)');
select ok((select count(*) from public.employee_onboarding_items e where e.person_id = (select id from j1)) > 2,
          'and the role''s own checklist items');
select is((select count(*)::int from public.employee_onboarding_items e
           where e.person_id = (select id from j1) and e.item ilike '%google workspace%'), 1,
          'one item about the Google Workspace account, not two (TODO(Q-41))');
select ok((select count(*) from public.person_setup_steps s where s.person_id = (select id from j1)) > 0,
          'the get-started steps exist');
select is((select count(*)::int from public.policy_acknowledgements a where a.person_id = (select id from j1)
           and a.policy = 'Code of conduct'), 1, 'the policy to acknowledge');
select is((select string_agg(mp.person_id::text, ',' order by mp.person_id)
           from public.meetings m join public.meeting_participants mp on mp.meeting_id = m.id
           where m.title = 'Intro: Joiner Lead'),
          (select string_agg(x::text, ',' order by x) from unnest(array[(select id from j1), 'a0000000-0000-4000-8000-000000000003'::uuid]) x),
          'the intro meeting: the joiner and the manager');
select is((select kind::text || ' ' || status::text || ' ' || approver_id::text || ' ' || (joiner_setup_id = 'f9100000-0000-4000-8000-000000000001')::text
           from public.setup_requests where person_id = (select id from j1)),
          'department_lead pending a0000000-0000-4000-8000-000000000002 true',
          'a department-lead request to the Business Head');
select is((select n.title || ' | ' || n.link_path || '?' || n.link_query
           from public.notifications n join public.setup_requests r on r.id = n.record_id
           where n.recipient_id = 'a0000000-0000-4000-8000-000000000002' and n.record_type = 'setup_request'
             and r.person_id = (select id from j1)),
          'Approve for Joiner Lead: Lead of Social media | /people?setup_request='
            || (select id from public.setup_requests where person_id = (select id from j1)),
          'the Business Head is told, with a link to the centred window');
select ok(not pg_temp.private_hits(draft::text) and not (draft ?| setup.private_keys()),
          'M1: the draft holds no private value after Create')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.audit_log a
           where pg_temp.private_hits(a.before::text) or pg_temp.private_hits(a.after::text)), 0,
          'M1: no audit row holds a private value after Create (people_private is masked)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001')::text $q$), '22023', 'Create runs once');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set full_name = 'Renamed' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'a created sheet is not edited');

-- ---------------------------------------------------------------- access (docs/04)
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select count(*)::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001' $q$), '1',
  'the Business Head sees the sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select draft::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'but not its draft column');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', $q$
  select count(*)::text from public.joiner_setups $q$), '0', 'an employee sees no joiner sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select count(*)::text from public.setup_requests r join public.people p on p.id = r.person_id
  where p.work_email = 'p1t21.lead@kigantoglobal.test' $q$), '1', 'the approver sees the request');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', $q$
  select count(*)::text from public.setup_requests $q$), '0', 'an employee sees no setup request');

-- ---------------------------------------------------------------- alerts
-- setup_request_pending: waiting more than 1 working day of the approver.
select is((select count(*)::int from alerts.rule_setup_request_pending(now()) h
           where h.record_id = (select id from public.setup_requests where person_id = (select id from j1))), 0,
          'setup_request_pending: not on the day it was asked');
update public.setup_requests set created_at = now() - interval '7 days' where person_id = (select id from j1);
select is((select h.owner_id::text || ' ' || h.title || ' ' || h.link_path || '?' || h.link_query
           from alerts.rule_setup_request_pending(now()) h
           where h.record_id = (select id from public.setup_requests where person_id = (select id from j1))),
          'a0000000-0000-4000-8000-000000000002 Setup approval waiting: Joiner Lead /people?setup_request='
            || (select id from public.setup_requests where person_id = (select id from j1)),
          'a week later: raised for the approver, linking to the window');
select alerts.run('hourly', now(), 'setup_request_pending');
select is((select owner_id from public.alerts
           where dedupe_key = 'setup_request_pending:' || (select id from public.setup_requests where person_id = (select id from j1))
             and state = 'open'),
          'a0000000-0000-4000-8000-000000000002'::uuid, 'the engine opens one alert, owned by the approver');

-- ---------------------------------------------------------------- decide
create temp table j1r as select id from public.setup_requests where person_id = (select id from j1);
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009',
  format('select public.decide_setup_request(%L, true)', (select id from j1r))), '42501',
  'the current lead cannot decide it');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  format('select public.decide_setup_request(%L, true)', (select id from j1r))), '42501',
  'HR cannot decide it');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002',
  format('select public.decide_setup_request(%L, false)', (select id from j1r))), '22023',
  'a decline needs a note');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002',
  format('select public.decide_setup_request(%L, true)', (select id from j1r))), 'approved',
  'the Business Head approves');
select is((select lead_person_id from public.departments where code = 'social_media'), (select id from j1),
          'the joiner is the Social media lead now');
select is((select status::text || ' ' || (decided_at is not null)::text from public.setup_requests where id = (select id from j1r)),
          'approved true', 'the request is approved, with the time');
select is((select count(*)::int from public.notifications
           where recipient_id = 'a0000000-0000-4000-8000-000000000002' and record_id = (select id from j1r) and done_at is null), 0,
          'the approver''s notification is done');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002',
  format('select public.decide_setup_request(%L, false, %L)', (select id from j1r), 'Changed my mind')), '22023',
  'a decided request is not decided again');
select alerts.run('hourly', now(), 'setup_request_pending');
select is((select state::text from public.alerts where dedupe_key = 'setup_request_pending:' || (select id from j1r)),
          'auto_resolved', 'setup_request_pending clears once decided');

-- joiner_setup_stale: J3 joins tomorrow and is still a draft; J4 joins in 30 days.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, joining_on) values
    ('f9100000-0000-4000-8000-000000000003', 'p1t21.soon@kigantoglobal.test', 'Soon Joiner', 'employee', work.local_date(now()) + 1),
    ('f9100000-0000-4000-8000-000000000004', 'p1t21.later@kigantoglobal.test', 'Later Joiner', 'employee', work.local_date(now()) + 30) $q$),
  '2', 'HR saves J3 and J4');
select is((select string_agg(h.owner_id::text || ' ' || h.title || ' ' || h.link_query, ', ')
           from alerts.rule_joiner_setup_stale(now()) h
           where h.record_id in ('f9100000-0000-4000-8000-000000000003', 'f9100000-0000-4000-8000-000000000004')),
          'a0000000-0000-4000-8000-000000000011 Joiner sheet still a draft: Soon Joiner joiner=f9100000-0000-4000-8000-000000000003',
          'joiner_setup_stale: J3 (joins tomorrow) for the HR person who started it; not J4');
select is((select count(*)::int from alerts.rule_joiner_setup_stale(now()) h
           where h.record_id = 'f9100000-0000-4000-8000-000000000001'), 0, 'never for a created sheet');
select alerts.run('daily', now(), 'joiner_setup_stale');
select is((select owner_id from public.alerts where dedupe_key = 'joiner_setup_stale:f9100000-0000-4000-8000-000000000003' and state = 'open'),
          'a0000000-0000-4000-8000-000000000011'::uuid, 'the engine opens it, owned by HR');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'cancelled', cancelled_reason = 'Offer withdrawn (fictional)'
  where id = 'f9100000-0000-4000-8000-000000000003' $q$), '1', 'HR cancels J3 with a reason');
select alerts.run('daily', now(), 'joiner_setup_stale');
select is((select state::text from public.alerts where dedupe_key = 'joiner_setup_stale:f9100000-0000-4000-8000-000000000003'),
          'auto_resolved', 'joiner_setup_stale clears on cancel');
select is((select string_agg(code || ' ' || bucket, ', ' order by code) from alerts.rules()
           where code in ('setup_request_pending', 'joiner_setup_stale')),
          'joiner_setup_stale daily, setup_request_pending hourly', 'both rules are registered');

select * from finish();
rollback;
