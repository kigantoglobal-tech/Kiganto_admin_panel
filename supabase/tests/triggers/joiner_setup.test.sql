-- P1-T21: the New joiner side panel (docs/09 §8, docs/02 F27), migrations 20261224400000_06_triggers_joiners,
-- 20261224400100_09_alert_rules_joiners, and round 2's 20261224400200_06_joiner_approval_columns and
-- 20261224400300_06_triggers_joiners_r2 (approval first), and round 3's 20261224400400_06_joiner_sender.
--   shape      the joiner_setups triggers, who may run what;
--   M1, M-1    the draft keeps only the panel's keys: the private step never stays in it (any depth, any
--              case or spelling, any writer) and never reaches the audit log;
--   guard      a sheet starts as a draft, only Create makes the person or sends it, the approval columns
--              are the database's, a sent or created sheet is frozen, a cancel needs a reason, the draft
--              is a form, a work email is stored only on an allowed domain (security L-1);
--   checks     domain, duplicate email, blocking checks, approvers, who approves the sheet;
--   approval   (H-1) HR's Create sends a Team Lead's sheet to the Business Head: nobody is made, no reach;
--              who may read and decide it; a decline goes back to HR as a draft; the approval creates the
--              person, the private row, checklist, steps, policies, intro meeting and the lead (approved
--              with the sheet, so no pending post on a new person); HR then adds the private step;
--   direct     an employee is created at once by HR, with the private step and a brand request to the AM;
--   decide     (D-1, L-2..L-4) the approver or their approvals delegate decides; never the requester, the
--              joiner, the Portal Admin; delegates get copies; role fit for every kind; no self-requests;
--              no Portal Admin or requester as project owner approver;
--   role       (L-6, R2-S1, R2-2) a role change withdraws requests that no longer fit; a correction needs
--              nothing to hand over; a joiner who signed in still gets role_changed;
--   access     who sees a sheet and a request (docs/04);
--   alerts     setup_request_pending and joiner_setup_stale raise, are owned and clear.
--   round 3    (R2-H1) no HR caller decides a sheet or a request in any capacity; the sender is recorded and
--              never decides (MS), as a delegate either; the Portal Admin delegate is refused (MPA); the
--              person never approves their own request even when they hold the post (MD).
-- Fixtures are fictional (G-13), inserted in this rolled-back transaction. No salary, bank, PAN or Aadhaar.
begin;
select plan(187);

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

-- As the owner, keeping nothing: ok or the SQLSTATE.
create function pg_temp.try(q text) returns text language plpgsql as $$
begin
  begin
    execute q;
    raise exception using errcode = 'XT007';
  exception
    when sqlstate 'XT007' then return 'ok';
    when others then return sqlstate;
  end;
end $$;

-- The fictional private values; none may appear in a draft or an audit row.
create function pg_temp.private_hits(t text) returns boolean language sql immutable as $$
  -- Without ids and fractions of a second: about one run in 70 had such digits in one of them by chance.
  select regexp_replace(coalesce(t, ''), '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]+', '', 'g')
         ~ '(99901|99902|99903|99904|99905|j1home|x1home|x2home|1999-04-05|1999-01-01|1999-02-02|Fictional Contact)';
$$;

-- People: 01 founder, 02 business head, 03 digital marketing head, 05 head of sales, 08 account manager,
-- 09 team lead, 10 employee, 11 HR, 14 portal admin.

-- ---------------------------------------------------------------- shape
select is(
  array(select t.tgname::text from pg_trigger t where t.tgrelid = 'public.joiner_setups'::regclass and not t.tgisinternal
          and t.tgname like 'joiner_setups_%' order by t.tgname),
  '{joiner_setups_10_guard,joiner_setups_20_rules}'::text[],
  'joiner_setups: the guard runs before the rules (BEFORE triggers fire in name order)');
select is(
  array(select t.tgname::text from pg_trigger t where t.tgrelid = 'public.setup_requests'::regclass and not t.tgisinternal
          and t.tgname like 'setup_requests_%' order by t.tgname),
  '{setup_requests_10_hr_role,setup_requests_30_rules,setup_requests_40_tell}'::text[],
  'setup_requests: the role-fit rules (every writer) and the approver''s notification');
select ok(not has_function_privilege('authenticated', 'setup.strip_private(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'setup.apply_request(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'setup.private_row(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'setup.make_person(uuid, jsonb, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[])', 'execute')
          and not has_function_privilege('authenticated', 'setup.joiner_checks(public.joiner_setups)', 'execute'),
          'the setup helpers are the owner''s only');
select ok(has_function_privilege('authenticated', 'public.create_joiner(uuid, timestamptz, jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.decide_setup_request(uuid, boolean, text)', 'execute')
          and has_function_privilege('authenticated', 'public.decide_joiner_setup(uuid, timestamptz, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.create_joiner(uuid, timestamptz, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.decide_setup_request(uuid, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.decide_joiner_setup(uuid, timestamptz, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.joiner_sheet_review(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.save_joiner_private(uuid, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.setup_request_card(uuid)', 'execute')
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

-- M-1 (security round 1): the allowlist drops every other key, whatever its case or spelling.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
  values ('f9100000-0000-4000-8000-000000000007', 'p1t21.allow@kigantoglobal.test', 'Allowlist Probe', 'employee',
          (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000009',
          work.local_date(now()) + 10,
          '{"Personal_Email": "x1home@example.test", "personalEmail": "x2home@example.test", "dob": "1999-01-01",
            "PERSONAL_PHONE": "+91 00000 99904", " personal_email ": "x1home@example.test",
            "notes": {"date_of_birth ": "1999-02-02"},
            "designation": {"personal_phone": "+91 00000 99905"},
            "location": "Pune",
            "working_days": [1, 2, {"dob": "1999-01-01"}],
            "requests": [{"kind": "brand_member", "scope_id": "b0000000-0000-4000-8000-000000000001",
                          "Emergency_Contact": "Fictional Contact 99905", "note": "Fictional note",
                          "extra": {"x": 1}}, "Fictional Contact 99904"]}') $q$), '1',
  'M-1: HR saves a draft with renamed, re-cased, padded and nested private keys');
select ok(not pg_temp.private_hits(draft::text), 'M-1: none of those values is kept')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000007';
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(draft) k), 'location,requests,working_days',
          'M-1: only the panel''s keys are kept (a non-plain designation is dropped)')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000007';
select is(draft -> 'requests', '[{"kind": "brand_member", "note": "Fictional note", "scope_id": "b0000000-0000-4000-8000-000000000001"}]'::jsonb,
          'M-1: a request keeps only kind, scope_id, role_on_brand and note; a request that is not a form is dropped')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000007';
select is(draft -> 'working_days', '[1, 2]'::jsonb, 'M-1: working days keep only plain values')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000007';
select is((select count(*)::int from public.audit_log a
           where pg_temp.private_hits(a.before::text) or pg_temp.private_hits(a.after::text)), 0,
          'M-1: and no audit row holds them');

-- ---------------------------------------------------------------- guard
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name, status)
  values ('p1t21.x1@kigantoglobal.test', 'Skip Draft', 'created') $q$), '42501', 'a sheet cannot start as created');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name, status)
  values ('p1t21.x1@kigantoglobal.test', 'Skip Draft', 'submitted') $q$), '42501', 'nor as sent for approval');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name, person_id)
  values ('p1t21.x2@kigantoglobal.test', 'Own Person', 'a0000000-0000-4000-8000-000000000010') $q$), '42501',
  'a sheet cannot name its person');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'created' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'only Create moves a draft to created');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'submitted' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'only Create sends a sheet for approval');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set approver_id = 'a0000000-0000-4000-8000-000000000011'
  where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501', 'the approver is the database''s');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set decision_note = 'Fictional', decided_at = now()
  where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501', 'so is the decision');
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
-- Security L-1: a personal address typed as the work email is never stored.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (work_email, full_name) values ('someone.home@gmail.test', 'Home Address') $q$), '22023',
  'L-1: a work email on a domain that is not allowed is not saved');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set work_email = 'someone.home@gmail.test' where id = 'f9100000-0000-4000-8000-000000000007' $q$), '22023',
  'L-1: nor changed to one');
select is((select count(*)::int from public.audit_log a where coalesce(a.after::text, '') ~ 'someone\.home'), 0,
          'L-1: and the audit log never holds it');

-- ---------------------------------------------------------------- checks
select is((select (checks ->> 'blocking')::int from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'), 0,
          'J1: every blocking check passes');
select is((select a ->> 'approver_id' || ' ' || (a ->> 'kind') || ' ' || (a ->> 'with_sheet')
           from public.joiner_setups js, jsonb_array_elements(js.checks -> 'approvers') a
           where js.id = 'f9100000-0000-4000-8000-000000000001'),
          'a0000000-0000-4000-8000-000000000002 department_lead true',
          'J1: the department-lead request goes to the Business Head, with the sheet');
select is((select (checks ->> 'direct') || ' ' || (checks ->> 'sheet_approver_id') || ' | '
                  || (select c ->> 'text' from jsonb_array_elements(checks -> 'items') c where c ->> 'code' = 'approval')
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'),
          'false a0000000-0000-4000-8000-000000000002 | Create sends this sheet to Bharat T. to approve',
          'H-1: a Team Lead is not HR''s alone; the Business Head approves the sheet');
select is((select (checks ->> 'direct') || ' ' || coalesce(checks ->> 'sheet_approver_id', 'none')
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000007'),
          'true none', 'an employee is HR''s own: Create makes them');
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

-- J2: a sheet with red checks (department, past joining date without a reason, a lead request for
-- another department).
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, manager_id, joining_on, draft)
  select 'f9100000-0000-4000-8000-000000000002', 'p1t21.red@kigantoglobal.test', 'Red Checks', 'team_lead',
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) - 3,
         jsonb_build_object('requests', jsonb_build_array(jsonb_build_object('kind', 'department_lead', 'scope_id', d.id)))
  from public.departments d where d.code = 'management' $q$), '1', 'HR saves J2');
select is((select string_agg(c ->> 'code', ',' order by c ->> 'code')
           from public.joiner_setups js, jsonb_array_elements(js.checks -> 'items') c
           where js.id = 'f9100000-0000-4000-8000-000000000002'
             and (c ->> 'blocking')::boolean and not (c ->> 'ok')::boolean),
          'department,joining,requests,unit', 'J2: the red checks are the ones that are wrong');
select is((select c ->> 'text' from public.joiner_setups js, jsonb_array_elements(js.checks -> 'items') c
           where js.id = 'f9100000-0000-4000-8000-000000000002' and c ->> 'code' = 'requests'),
          'A department-lead request is for their own department', 'QA L-2: a lead request names their own department');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select (public.joiner_setup_checks('f9100000-0000-4000-8000-000000000002') ->> 'blocking') $q$), '4',
  'joiner_setup_checks gives HR the same answer');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000002', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000002') ->> 'version')::timestamptz)::text $q$), '22023', 'Create is blocked by red checks');
select is((select status::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000002'), 'draft',
          'and the sheet stays a draft');
-- A Digital Marketing Head is a unit head post: the Founder approves.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, joining_on)
  values ('f9100000-0000-4000-8000-000000000010', 'p1t21.head@kigantoglobal.test', 'Unit Head', 'digital_marketing_head',
          work.local_date(now()) + 20) $q$), '1', 'HR saves a Digital Marketing Head sheet');
select is((select checks ->> 'sheet_approver_id' from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000010'),
          'a0000000-0000-4000-8000-000000000001', 'a unit head post goes to the Founder');

-- ---------------------------------------------------------------- approval first (H-1)
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz)::text $q$), '42501', 'only HR clicks Create');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, '{"personal_phone": "+91 00000 99901", "salary": "1"}')::text $q$),
  '22023', 'the private step takes only its four fields (never salary, bank, PAN or Aadhaar)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, '{"personal_phone": "+91 00000 99901"}')::text $q$),
  '22023', 'a sheet that is approved first takes the private step only after approval');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select coalesce(public.create_joiner('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz)::text, 'sent') $q$),
  'sent', 'H-1: HR clicks Create on a Team Lead: the sheet is sent, nobody is made');
select is((select status::text || ' ' || approver_id::text || ' ' || (submitted_at is not null)::text || ' ' || (person_id is null)::text
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'),
          'submitted a0000000-0000-4000-8000-000000000002 true true', 'submitted to the Business Head');
select is((select count(*)::int from public.people where work_email = 'p1t21.lead@kigantoglobal.test')
          + (select count(*)::int from public.setup_requests where joiner_setup_id = 'f9100000-0000-4000-8000-000000000001'), 0,
          'H-1: no person and no request yet, so no lead reach before the approval');
select is((select n.title || ' | ' || n.link_path || '?' || n.link_query || ' | ' || n.kind || ' ' || n.record_type
           from public.notifications n
           where n.recipient_id = 'a0000000-0000-4000-8000-000000000002' and n.record_id = 'f9100000-0000-4000-8000-000000000001'),
          'Approve a new joiner: Joiner Lead, Team Lead | /people?joiner_approval=f9100000-0000-4000-8000-000000000001 | setup_request joiner_setup',
          'the Business Head is told, with a link to the centred window');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set full_name = 'Changed While Waiting' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'a sheet waiting for approval is not edited');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, true) $q$), '42501',
  'HR, who sent it, cannot approve it');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, true) $q$), '42501',
  'the current department lead cannot');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, true) $q$), '42501',
  'the Portal Admin cannot');
-- P2-T11: the Founder may decide it as well, though the Business Head is its approver (access/04_full_rights does).
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000001', $q$
  select public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'can_decide' $q$), 'true',
  'the Founder may too (P2-T11), though the Business Head is its approver');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select (r ->> 'can_decide') || ' ' || (r ->> 'role') || ' ' || (r ->> 'department') || ' ' || (r ->> 'manager') || ' '
         || (r -> 'requests' -> 0 ->> 'label') || ' ' || (r ->> 'submitted_by') || ' ' || (r ->> 'capacity_points_per_week')
  from public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') r $q$),
  'true team_lead Social media Chitra T. Lead of Social media Kavya T. '
    || (select capacity_points_per_week from public.role_profiles where role = 'team_lead'),
  'the Business Head reads the whole sheet (role, department, manager, the lead request, who sent it, the profile''s capacity)');
select ok(not pg_temp.private_hits(pg_temp.value_as('a0000000-0000-4000-8000-000000000002',
            $q$ select public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001')::text $q$)),
          'M1: the review holds no private value');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', $q$
  select coalesce(public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001')::text, 'none') $q$), 'none',
  'an employee reads no sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014', $q$
  select coalesce(public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001')::text, 'none') $q$), 'none',
  'the Portal Admin reads no sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, false) $q$), '22023',
  'a decline needs a note');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, false, 'Check the joining date (fictional)') $q$),
  'declined', 'the Business Head declines with a note');
select is((select status::text || ' ' || decision_note || ' ' || (person_id is null)::text
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'),
          'draft Check the joining date (fictional) true', 'the sheet goes back to HR as a draft, with the note');
select is((select n.title from public.notifications n
           where n.recipient_id = 'a0000000-0000-4000-8000-000000000011' and n.kind = 'access_decided'
             and n.link_query = 'joiner=f9100000-0000-4000-8000-000000000001'),
          'Declined: the joiner sheet for Joiner Lead', 'HR is told');
select is((select count(*)::int from public.notifications
           where record_id = 'f9100000-0000-4000-8000-000000000001' and record_type = 'joiner_setup' and done_at is null), 0,
          'the approver''s notification is done');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select coalesce(public.create_joiner('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz)::text, 'sent') $q$),
  'sent', 'HR sends it again');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, true) $q$),
  'created', 'the Business Head approves: the person is created');

create temp table j1 as
select p.* from public.people p where p.work_email = 'p1t21.lead@kigantoglobal.test';
update public.people set auth_user_id = id where id = (select id from j1);
select is((select count(*)::int from j1), 1, 'one person was made');
select is((select status::text || ' ' || (person_id = (select id from j1))::text || ' ' || (decided_at is not null)::text
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001'),
          'created true true', 'the sheet is created, names the person and the decision time');
select is((select role::text || ' ' || employment_status::text || ' ' || (manager_id = 'a0000000-0000-4000-8000-000000000003')::text
                  || ' ' || designation || ' ' || (department_id = (select id from public.departments where code = 'social_media'))::text
                  || ' ' || joined_on::text from j1),
          'team_lead onboarding true Lead, social media true ' || (work.local_date(now()) + 10)::text,
          'the person: Team Lead, onboarding, the manager, designation, department, joining date');
select is((select capacity_points_per_week from j1),
          (select capacity_points_per_week from public.role_profiles where role = 'team_lead'),
          'QA L-1: capacity from the role profile');
select is((select (personal_email is null and personal_phone is null and date_of_birth is null and emergency_contact is null)::text
                  || ' ' || documents_due_on::text
           from public.people_private where person_id = (select id from j1)),
          'true ' || (work.local_date(now()) + 12)::text, 'people_private exists, empty until HR adds the private step');
select is((select kind::text || ' ' || status::text || ' ' || approver_id::text || ' ' || decision_note
           from public.setup_requests where person_id = (select id from j1)),
          'department_lead approved a0000000-0000-4000-8000-000000000002 Approved with the joiner sheet',
          'H-1: the department-lead request is approved with the sheet');
select is((select lead_person_id from public.departments where code = 'social_media'), (select id from j1),
          'the joiner is the Social media lead from the start');
select is(pg_temp.value_as((select id from j1), $q$
  select public.can_lead_department((select id from public.departments where code = 'social_media'))::text $q$), 'true',
  'their lead reach comes with the approved post');
select is((select count(*)::int from public.setup_requests where person_id = (select id from j1) and status = 'pending'), 0,
          'H-1: no post is pending on a new person');
select ok((select count(*) from public.employee_onboarding_items e where e.person_id = (select id from j1)
           and e.item in ('Access: Laptop', 'Access: Canva team seat')) = 2,
          'the checklist has one item per tool');
select ok((select owner_id from public.employee_onboarding_items e where e.person_id = (select id from j1) and e.item = 'Access: Laptop')
          = setup.holder('portal_admin', (select id from j1)),
          'a tool item is owned as the tool says (laptop: the Portal Admin)');
select is((select count(*)::int from public.employee_onboarding_items e
           where e.person_id = (select id from j1) and e.item ilike '%google workspace%'), 1,
          'one item about the Google Workspace account, not two (TODO(Q-41))');
select is((select string_agg(e.item || '=' || (e.done_at is not null)::text, ',' order by e.item)
           from public.employee_onboarding_items e
           where e.person_id = (select id from j1) and e.item in ('Set as department lead', 'Policies assigned')),
          'Policies assigned=true,Set as department lead=true', 'QA L-7: the lead and the policies items are done');
select ok((select count(*) from public.person_setup_steps s where s.person_id = (select id from j1)) > 0,
          'the get-started steps exist');
select is((select count(*)::int from public.policy_acknowledgements a where a.person_id = (select id from j1)
           and a.policy = 'Code of conduct'), 1, 'the policy to acknowledge');
select is((select string_agg(mp.person_id::text, ',' order by mp.person_id)
           from public.meetings m join public.meeting_participants mp on mp.meeting_id = m.id
           where m.title = 'Intro: Joiner Lead'),
          (select string_agg(x::text, ',' order by x) from unnest(array[(select id from j1), 'a0000000-0000-4000-8000-000000000003'::uuid]) x),
          'the intro meeting: the joiner and the manager');
select is((select n.title from public.notifications n
           where n.recipient_id = 'a0000000-0000-4000-8000-000000000011' and n.kind = 'access_decided'
             and n.link_query = 'joiner=f9100000-0000-4000-8000-000000000001' and n.title like 'Approved%'),
          'Approved: Joiner Lead is in Kiganto OS. Add their private details', 'HR is told to add the private step');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000001', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000001') ->> 'version')::timestamptz, true) $q$), '22023', 'the approval runs once');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set full_name = 'Renamed' where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'a created sheet is not edited');
-- The private step after approval: straight to people_private.
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009', $q$
  select public.save_joiner_private('f9100000-0000-4000-8000-000000000001', '{"personal_phone": "+91 00000 99901"}') $q$),
  '42501', 'only HR adds the private details');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.save_joiner_private('f9100000-0000-4000-8000-000000000001', '{"pan": "1"}') $q$),
  '22023', 'the private step takes only its four fields');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.save_joiner_private('f9100000-0000-4000-8000-000000000001',
    '{"personal_email": "j1home@example.test", "personal_phone": "+91 00000 99901",
      "date_of_birth": "1999-04-05", "emergency_contact": "Fictional Contact +91 00000 99902"}') $q$),
  'saved', 'HR adds the private step');
select is((select personal_email || ' ' || personal_phone || ' ' || date_of_birth::text || ' ' || emergency_contact
           from public.people_private where person_id = (select id from j1)),
          'j1home@example.test +91 00000 99901 1999-04-05 Fictional Contact +91 00000 99902',
          'people_private holds the private step');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.joiner_private_status('f9100000-0000-4000-8000-000000000001')::text $q$),
  '{"date_of_birth": true, "personal_email": true, "personal_phone": true, "emergency_contact": true}',
  'the panel learns only which fields are there');
select ok(not pg_temp.private_hits(draft::text) and not (draft ?| setup.private_keys()),
          'M1: the draft holds no private value after the approval')
from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.audit_log a
           where pg_temp.private_hits(a.before::text) or pg_temp.private_hits(a.after::text)), 0,
          'M1: no audit row holds a private value (people_private is masked)');
-- The invariant behind H-1: a lead post is never left pending on a new person.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
  select 'f9100000-0000-4000-8000-000000000011', 'p1t21.lead2@kigantoglobal.test', 'Second Lead', 'team_lead', d.id,
         'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 10,
         jsonb_build_object('requests', jsonb_build_array(jsonb_build_object('kind', 'department_lead', 'scope_id', d.id)))
  from public.departments d where d.code = 'social_media' $q$), '1', 'HR saves a second Team Lead sheet');
select is(pg_temp.try($q$ select setup.make_person('f9100000-0000-4000-8000-000000000011', '{}', null) $q$), '22023',
          'H-1: making a Team Lead without the sheet''s approver (the lead post left pending) is refused');

-- ---------------------------------------------------------------- direct: an employee (HR's own role)
-- The account manager (08) is away today: approvals go to the DMH (03); an owner-written delegation to the
-- Portal Admin (14) must never route (P1-T07 r2).
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000003', work.local_date(now()), work.local_date(now()) + 3, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000014', work.local_date(now()), work.local_date(now()) + 3, '{approvals}');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
  select 'f9100000-0000-4000-8000-000000000005', 'p1t21.emp@kigantoglobal.test', 'Joiner Employee', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000009', work.local_date(now()) + 10,
         jsonb_build_object('designation', 'Executive',
           'requests', jsonb_build_array(jsonb_build_object('kind', 'brand_member', 'scope_id', 'b0000000-0000-4000-8000-000000000003',
                                                            'role_on_brand', 'executor')))
  from public.departments d where d.code = 'social_media' $q$), '1', 'HR saves J5, an employee asking to join Sample Skincare');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000005', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000005') ->> 'version')::timestamptz,
    '{"personal_phone": "+91 00000 99903"}')::text $q$) ~ '^[0-9a-f-]{36}$',
  'an employee is created at once by HR, with the private step');
create temp table j5 as select p.* from public.people p where p.work_email = 'p1t21.emp@kigantoglobal.test';
update public.people set auth_user_id = id where id = (select id from j5);
select is((select personal_phone from public.people_private where person_id = (select id from j5)), '+91 00000 99903',
          'people_private from the private step sent with Create');
select is((select capacity_points_per_week from j5),
          (select capacity_points_per_week from public.role_profiles where role = 'employee'),
          'QA L-1: capacity from the role profile');
create temp table j5r as select id from public.setup_requests where person_id = (select id from j5);
select is((select kind::text || ' ' || status::text || ' ' || approver_id::text from public.setup_requests where id = (select id from j5r)),
          'brand_member pending a0000000-0000-4000-8000-000000000008', 'the brand request goes to the brand''s Account Manager');
select is((select string_agg(n.recipient_id::text || ' ' || coalesce(n.on_behalf_of::text, '-'), ', ' order by n.recipient_id)
           from public.notifications n where n.record_type = 'setup_request' and n.record_id = (select id from j5r)),
          'a0000000-0000-4000-8000-000000000003 a0000000-0000-4000-8000-000000000008, a0000000-0000-4000-8000-000000000008 -',
          'QA D-1: the approver is told, and their approvals delegate gets a copy; never the Portal Admin');

-- ---------------------------------------------------------------- decide
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
  format('select public.decide_setup_request(%L, true)', (select id from j5r))), '42501',
  'L-3: HR, who asked, cannot decide it');
select is(pg_temp.value_as((select id from j5),
  format('select public.decide_setup_request(%L, true)', (select id from j5r))), '42501',
  'L-4: the joiner cannot decide their own request');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014',
  format('select public.decide_setup_request(%L, true)', (select id from j5r))), '42501',
  'the Portal Admin cannot, even with a delegation');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009',
  format('select public.decide_setup_request(%L, true)', (select id from j5r))), '42501',
  'the department''s Team Lead is not the approver here');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014',
  format('select coalesce(public.setup_request_card(%L)::text, %L)', (select id from j5r), 'none')), 'none',
  'the Portal Admin cannot open it');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000003',
  format($q$ select (c ->> 'can_decide') || ' ' || (c ->> 'on_behalf_of_name') || ' ' || (c ->> 'scope_name') || ' ' || (c ->> 'joiner_name')
             from public.setup_request_card(%L) c $q$, (select id from j5r))),
  'true Harish T. a brand you cannot open Joiner Employee',
  'the delegate opens it, for whom they cover, and may decide (the brand''s name only for who can see the brand)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000008',
  format('select public.decide_setup_request(%L, false)', (select id from j5r))), '22023',
  'a decline needs a note');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000003',
  format('select public.decide_setup_request(%L, true)', (select id from j5r))), 'approved',
  'QA D-1: the delegate approves');
select is((select status::text || ' ' || decision_note from public.setup_requests where id = (select id from j5r)),
          'approved (Decided by Chitra T. for Harish T.)', 'the request says who decided for whom');
select is((select count(*)::int from public.brand_members
           where brand_id = 'b0000000-0000-4000-8000-000000000003' and person_id = (select id from j5)), 1,
          'the joiner is on the brand');
select is((select count(*)::int from public.notifications
           where record_type = 'setup_request' and record_id = (select id from j5r) and done_at is null), 0,
          'every copy of the notification is done');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000008',
  format('select public.decide_setup_request(%L, false, %L)', (select id from j5r), 'Changed my mind')), '22023',
  'a decided request is not decided again');
-- Security L-2: a direct request fits the person's role, and HR never files one for herself.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  select 'a0000000-0000-4000-8000-000000000010', 'scope_grant', u.id, 'a0000000-0000-4000-8000-000000000002'
  from public.business_units u where u.code = 'agency' $q$), '22023', 'L-2: oversight for an employee is refused (role fit)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  select 'a0000000-0000-4000-8000-000000000003', 'unit_head', u.id, 'a0000000-0000-4000-8000-000000000002'
  from public.business_units u where u.code = 'studio' $q$), '42501', 'L-2: a unit head request goes to the Founder only');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  values ('a0000000-0000-4000-8000-000000000011', 'brand_member', 'b0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000008') $q$), '42501', 'L-2: HR never files a request for herself');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  select 'a0000000-0000-4000-8000-000000000009', 'department_lead', d.id, 'a0000000-0000-4000-8000-000000000002'
  from public.departments d where d.code = 'seo' $q$), '22023', 'QA L-2: a lead request for another department is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  values ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000004',
          'a0000000-0000-4000-8000-000000000010') $q$), '42501', 'L-4: the person is never their own approver');
-- Security L-3: a project owned by the Portal Admin, or by HR (the requester), does not make them the approver.
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id)
select '19100000-0000-4000-8000-000000000001', 'PRJ-T21A', d.unit_id, d.id, 'T21 owned by the Portal Admin', 'internal',
       'a0000000-0000-4000-8000-000000000014'
from public.departments d where d.code = 'social_media';
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id)
select '19100000-0000-4000-8000-000000000002', 'PRJ-T21B', d.unit_id, d.id, 'T21 owned by HR', 'internal',
       'a0000000-0000-4000-8000-000000000011'
from public.departments d where d.code = 'social_media';
select is(setup.approver_of('project_member', '19100000-0000-4000-8000-000000000001',
                            (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000011')::text
          || ' ' || setup.approver_of('project_member', '19100000-0000-4000-8000-000000000002',
                            (select id from public.departments where code = 'social_media'), 'a0000000-0000-4000-8000-000000000011')::text,
          (select id::text || ' ' || id::text from j1),
          'L-3: the project request goes to the department''s Team Lead (J1, the lead now), not the Portal Admin or HR who own the projects');
select is(setup.approver_ok('a0000000-0000-4000-8000-000000000014', 'project_member', '19100000-0000-4000-8000-000000000001',
                            'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000011')::text || ' '
          || setup.approver_ok('a0000000-0000-4000-8000-000000000011', 'project_member', '19100000-0000-4000-8000-000000000002',
                            'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000011')::text,
          'false false', 'L-3: neither may decide it');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  values ('a0000000-0000-4000-8000-000000000010', 'project_member', '19100000-0000-4000-8000-000000000002',
          'a0000000-0000-4000-8000-000000000011') $q$), '42501', 'L-3: HR cannot name herself as the owner-approver');

-- ---------------------------------------------------------------- access (docs/04)
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select count(*)::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001' $q$), '1',
  'the Business Head sees the sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select draft::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001' $q$), '42501',
  'but not its draft column');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select approver_id::text from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000001' $q$),
  'a0000000-0000-4000-8000-000000000002', 'the approval columns are readable like the rest of the sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', $q$
  select count(*)::text from public.joiner_setups $q$), '0', 'an employee sees no joiner sheet');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select count(*)::text from public.setup_requests r join public.people p on p.id = r.person_id
  where p.work_email = 'p1t21.lead@kigantoglobal.test' $q$), '1', 'the Business Head sees the request');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010', $q$
  select count(*)::text from public.setup_requests $q$), '0', 'an employee sees no setup request');

-- ---------------------------------------------------------------- role changes (QA L-6, R2-S1, R2-2)
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  values ((select id from public.people where work_email = 'p1t21.emp@kigantoglobal.test'), 'brand_member',
          'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000008') $q$), '1',
  'HR asks for a second brand for J5');
create temp table j5r2 as select id from public.setup_requests
where person_id = (select id from j5) and scope_id = 'b0000000-0000-4000-8000-000000000004';
update public.people set role = 'sales_exec' where id = (select id from j5);
select is((select status::text || ' ' || (decided_at is not null)::text from public.setup_requests where id = (select id from j5r2)),
          'withdrawn true', 'L-6: a role change withdraws the request that no longer fits');
select is((select count(*)::int from public.notifications where record_id = (select id from j5r2) and done_at is null), 0,
          'L-6: and its notifications are done');
select is(pg_temp.try(format('select setup.apply_request(%L)', (select id from j5r2))), '22023',
          'L-6: applying it anyway is refused (role fit for every kind)');
-- R2-S1: an existing employee (Jai, on brands) with joined_on moved into the future is not a joiner
-- correction: the role change still tells them and their manager.
update public.people set joined_on = work.local_date(now()) + 30 where id = 'a0000000-0000-4000-8000-000000000010';
update public.people set role = 'sales_exec' where id = 'a0000000-0000-4000-8000-000000000010';
select is((select count(*)::int from public.notifications where kind = 'role_changed'
             and (recipient_id = 'a0000000-0000-4000-8000-000000000010'
                  or (recipient_id = 'a0000000-0000-4000-8000-000000000009' and link_query = 'person=a0000000-0000-4000-8000-000000000010'))), 2,
          'R2-S1: someone with work to hand over gets role_changed and the handover prompt, whatever joined_on says');
-- A true correction: J6, an employee joiner with nothing to hand over, before day one.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on)
  select 'f9100000-0000-4000-8000-000000000006', 'p1t21.fix@kigantoglobal.test', 'Joiner Fix', 'employee', d.id,
         'a0000000-0000-4000-8000-000000000009', work.local_date(now()) + 10
  from public.departments d where d.code = 'social_media' $q$), '1', 'HR saves J6');
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000006', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000006') ->> 'version')::timestamptz)::text $q$) ~ '^[0-9a-f-]{36}$', 'HR creates J6');
create temp table j6 as select p.* from public.people p where p.work_email = 'p1t21.fix@kigantoglobal.test';
update public.people set role = 'talent' where id = (select id from j6);
select is((select count(*)::int from public.notifications where kind = 'role_changed' and recipient_id = (select id from j6)), 0,
          'a correction before day one with nothing to hand over sends no role_changed');
-- R2-2: once the joiner has signed in (before day one), a role change is not a correction.
update public.people set first_sign_in_at = now() where id = (select id from j6);
update public.people set role = 'sales_exec' where id = (select id from j6);
select is((select count(*)::int from public.notifications where kind = 'role_changed'
             and recipient_id in ((select id from j6), 'a0000000-0000-4000-8000-000000000009')
             and (recipient_id = (select id from j6) or link_query = 'person=' || (select id from j6))), 2,
          'R2-2: a joiner who signed in before day one gets role_changed, and the manager the handover prompt');

-- ---------------------------------------------------------------- alerts
-- setup_request_pending: J7's request (an employee's brand) waits more than 1 working day of the approver.
select ok(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select public.create_joiner('f9100000-0000-4000-8000-000000000007', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000007') ->> 'version')::timestamptz)::text $q$) ~ '^[0-9a-f-]{36}$', 'HR creates J7');
create temp table j7r as select r.id from public.setup_requests r join public.people p on p.id = r.person_id
where p.work_email = 'p1t21.allow@kigantoglobal.test';
select is((select count(*)::int from alerts.rule_setup_request_pending(now()) h where h.record_id = (select id from j7r)), 0,
          'setup_request_pending: not on the day it was asked');
update public.setup_requests set created_at = now() - interval '7 days' where id = (select id from j7r);
select is((select h.owner_id::text || ' ' || h.title || ' ' || h.link_path || '?' || h.link_query
           from alerts.rule_setup_request_pending(now()) h where h.record_id = (select id from j7r)),
          'a0000000-0000-4000-8000-000000000008 Setup approval waiting: Allowlist Probe /people?setup_request=' || (select id from j7r),
          'a week later: raised for the approver, linking to the window');
select alerts.run('hourly', now(), 'setup_request_pending');
select is((select owner_id from public.alerts
           where dedupe_key = 'setup_request_pending:' || (select id from j7r) and state = 'open'),
          'a0000000-0000-4000-8000-000000000008'::uuid, 'the engine opens one alert, owned by the approver');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000008',
  format('select public.decide_setup_request(%L, false, %L)', (select id from j7r), 'Not this brand (fictional)')), 'declined',
  'the Account Manager declines it');
select alerts.run('hourly', now(), 'setup_request_pending');
select is((select state::text from public.alerts where dedupe_key = 'setup_request_pending:' || (select id from j7r)),
          'auto_resolved', 'setup_request_pending clears once decided');

-- joiner_setup_stale: J3 joins tomorrow and is still a draft; J4 joins in 30 days; J9 (Finance) joins
-- tomorrow and waits for the Business Head.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, joining_on) values
    ('f9100000-0000-4000-8000-000000000003', 'p1t21.soon@kigantoglobal.test', 'Soon Joiner', 'employee', work.local_date(now()) + 1),
    ('f9100000-0000-4000-8000-000000000004', 'p1t21.later@kigantoglobal.test', 'Later Joiner', 'employee', work.local_date(now()) + 30) $q$),
  '2', 'HR saves J3 and J4');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, manager_id, joining_on, draft)
  select 'f9100000-0000-4000-8000-000000000009', 'p1t21.fin@kigantoglobal.test', 'Finance Joiner', 'finance',
         'a0000000-0000-4000-8000-000000000002', work.local_date(now()) + 1, jsonb_build_object('unit_id', u.id)
  from public.business_units u where u.code = 'shared' $q$), '1', 'HR saves J9, a Finance joiner');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', $q$
  select coalesce(public.create_joiner('f9100000-0000-4000-8000-000000000009', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000009') ->> 'version')::timestamptz)::text, 'sent') $q$), 'sent',
  'H-1: a Finance joiner is not made by HR alone: sent');
select is((select count(*)::int from public.people where work_email = 'p1t21.fin@kigantoglobal.test'), 0,
          'H-1: and nobody was made');
select is((select string_agg(h.owner_id::text || ' ' || h.title || ' ' || h.link_query, ', ' order by h.title)
           from alerts.rule_joiner_setup_stale(now()) h
           where h.record_id in ('f9100000-0000-4000-8000-000000000003', 'f9100000-0000-4000-8000-000000000004',
                                 'f9100000-0000-4000-8000-000000000009')),
          'a0000000-0000-4000-8000-000000000011 Joiner sheet still a draft: Soon Joiner joiner=f9100000-0000-4000-8000-000000000003, '
          || 'a0000000-0000-4000-8000-000000000002 Joiner sheet waiting for approval: Finance Joiner joiner_approval=f9100000-0000-4000-8000-000000000009',
          'joiner_setup_stale: J3 for HR, J9 for its approver; not J4');
select is((select count(*)::int from alerts.rule_joiner_setup_stale(now()) h
           where h.record_id = 'f9100000-0000-4000-8000-000000000001'), 0, 'never for a created sheet');
select alerts.run('daily', now(), 'joiner_setup_stale');
select is((select owner_id from public.alerts where dedupe_key = 'joiner_setup_stale:f9100000-0000-4000-8000-000000000003' and state = 'open'),
          'a0000000-0000-4000-8000-000000000011'::uuid, 'the engine opens it, owned by HR');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'cancelled', cancelled_reason = 'Offer withdrawn (fictional)'
  where id = 'f9100000-0000-4000-8000-000000000003' $q$), '1', 'HR cancels J3 with a reason');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  update public.joiner_setups set status = 'cancelled', cancelled_reason = 'Offer withdrawn (fictional)'
  where id = 'f9100000-0000-4000-8000-000000000009' $q$), '1', 'HR cancels J9 while it waits');
select is((select count(*)::int from public.notifications where record_id = 'f9100000-0000-4000-8000-000000000009' and done_at is null), 0,
          'the approver''s notification about J9 is done');
select alerts.run('daily', now(), 'joiner_setup_stale');
select is((select state::text from public.alerts where dedupe_key = 'joiner_setup_stale:f9100000-0000-4000-8000-000000000003'),
          'auto_resolved', 'joiner_setup_stale clears on cancel');
select is((select string_agg(code || ' ' || bucket, ', ' order by code) from alerts.rules()
           where code in ('setup_request_pending', 'joiner_setup_stale')),
          'joiner_setup_stale daily, setup_request_pending hourly', 'both rules are registered');

-- ---------------------------------------------------------------- round 3 (security R2-H1 and the test gaps)
-- The probe t21s_r2d: a second HR person (…099) is the Business Head's approvals delegate (an owner-written
-- cover, as the Business Head would set before leave); HR1 (…011) starts a Portal Admin draft, HR2 sends it.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                           employment_status, auth_user_id)
select 'a0000000-0000-4000-8000-000000000099', 'p1t21.hr2@kigantoglobal.test', 'Second HR', 'Second H.', 'hr', u.id,
       (select d.id from public.departments d where d.code = 'hr'), 'a0000000-0000-4000-8000-000000000002', 'active',
       'a0000000-0000-4000-8000-000000000099'
from public.business_units u where u.code = 'shared';
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000099', work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014', work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000099', work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.joiner_setups (id, work_email, full_name, role, manager_id, joining_on, draft)
  select 'f9100000-0000-4000-8000-000000000012', 'p1t21.pa2@kigantoglobal.test', 'Portal Joiner', 'portal_admin',
         'a0000000-0000-4000-8000-000000000002', work.local_date(now()) + 6, jsonb_build_object('unit_id', u.id)
  from public.business_units u where u.code = 'shared' $q$), '1', 'r3: HR1 starts a Portal Admin draft');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000099', $q$
  select coalesce(public.create_joiner('f9100000-0000-4000-8000-000000000012', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'version')::timestamptz)::text, 'sent') $q$), 'sent',
  'r3: HR2 sends it');
select is((select (created_by = 'a0000000-0000-4000-8000-000000000011')::text || ' '
                  || (submitted_by = 'a0000000-0000-4000-8000-000000000099')::text || ' ' || status::text
           from public.joiner_setups where id = 'f9100000-0000-4000-8000-000000000012'),
          'true true submitted', 'r3 (b): the sheet records who started it and who sent it');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000099', $q$
  update public.joiner_setups set submitted_by = null where id = 'f9100000-0000-4000-8000-000000000012' $q$), '42501',
  'r3 (b): the sender is the database''s');
select is((select string_agg(n.recipient_id::text || ' ' || coalesce(n.on_behalf_of::text, '-'), ', ' order by n.recipient_id)
           from public.notifications n where n.record_type = 'joiner_setup' and n.record_id = 'f9100000-0000-4000-8000-000000000012'),
          'a0000000-0000-4000-8000-000000000002 -, a0000000-0000-4000-8000-000000000004 a0000000-0000-4000-8000-000000000002',
          'r3 (a): the Business Head and their Ops Head delegate are told; never the HR delegate or the Portal Admin');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000099', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000012', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'version')::timestamptz, true) $q$), '42501',
  'R2-H1: HR2, the Business Head''s approvals delegate, cannot approve what HR2 sent');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000099', $q$
  select (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'can_decide') $q$), 'false',
  'R2-H1: and the window offers HR2 no decision');
select is((select count(*)::int from public.people where work_email = 'p1t21.pa2@kigantoglobal.test'), 0,
          'R2-H1: no Portal Admin was made');
-- MPA: the Portal Admin as the Business Head's approvals delegate.
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000014', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000012', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'version')::timestamptz, true) $q$), '42501',
  'MPA: the Portal Admin, as the Business Head''s approvals delegate, cannot decide a sheet');
-- MS: the sender is excluded even when not HR. A sheet whose sender (owner-written) is the Ops Head
-- delegate: the delegate may not decide it; with HR2 as the sender again, the delegate may.
update public.joiner_setups set submitted_by = 'a0000000-0000-4000-8000-000000000004'
where id = 'f9100000-0000-4000-8000-000000000012';
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000004', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000012', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'version')::timestamptz, false, 'Fictional') $q$), '42501',
  'MS: whoever sent a sheet never decides it, as a delegate either');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000004', $q$
  select (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'can_decide') $q$), 'false',
  'MS: and the window offers the sender no decision');
update public.joiner_setups set submitted_by = 'a0000000-0000-4000-8000-000000000002'
where id = 'f9100000-0000-4000-8000-000000000012';
select is(setup.sheet_approver_ok('a0000000-0000-4000-8000-000000000002', js)::text, 'false',
          'MS: the sender is never the sheet''s approver')
from public.joiner_setups js where js.id = 'f9100000-0000-4000-8000-000000000012';
update public.joiner_setups set submitted_by = 'a0000000-0000-4000-8000-000000000099'
where id = 'f9100000-0000-4000-8000-000000000012';
select is(setup.sheet_approver_ok('a0000000-0000-4000-8000-000000000002', js)::text || ' '
          || setup.sheet_approver_ok('a0000000-0000-4000-8000-000000000011', js)::text, 'true false',
          'r3 (a): the Business Head approves it; no HR person ever does')
from public.joiner_setups js where js.id = 'f9100000-0000-4000-8000-000000000012';
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000004', $q$
  select (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'can_decide') $q$), 'true',
  'the Ops Head delegate (not the sender) may decide it');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000002', $q$
  select public.decide_joiner_setup('f9100000-0000-4000-8000-000000000012', (public.joiner_sheet_review('f9100000-0000-4000-8000-000000000012') ->> 'version')::timestamptz, true) $q$), 'created',
  'the Business Head approves it');
select is((select role::text from public.people where work_email = 'p1t21.pa2@kigantoglobal.test'), 'portal_admin',
          'only then is the Portal Admin made');
select is((select count(*)::int from public.notifications
           where recipient_id = 'a0000000-0000-4000-8000-000000000099' and kind = 'access_decided'
             and link_query = 'joiner=f9100000-0000-4000-8000-000000000012'), 1,
          'r3: the HR person who sent it is told');
-- Setup requests (part a, MD).
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.setup_requests (person_id, kind, scope_id, approver_id)
  values ((select id from public.people where work_email = 'p1t21.allow@kigantoglobal.test'), 'brand_member',
          'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000008') $q$), '1',
  'r3: HR1 asks for a brand for J7 (approver the Account Manager)');
create temp table j7r3 as select r.id from public.setup_requests r join public.people p on p.id = r.person_id
where p.work_email = 'p1t21.allow@kigantoglobal.test' and r.status = 'pending';
select is((select string_agg(n.recipient_id::text, ', ' order by n.recipient_id)
           from public.notifications n where n.record_type = 'setup_request' and n.record_id = (select id from j7r3)),
          'a0000000-0000-4000-8000-000000000003, a0000000-0000-4000-8000-000000000008',
          'r3 (a): the Account Manager and their DMH delegate are told; not the HR delegate, not the Portal Admin');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000099',
  format('select public.decide_setup_request(%L, true)', (select id from j7r3))), '42501',
  'r3 (a): an HR person never decides a setup request, even as the approver''s delegate');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000099',
  format($q$ select (public.setup_request_card(%L) ->> 'can_decide') $q$, (select id from j7r3))), 'false',
  'r3 (a): and the card offers them no decision');
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id)
select '19100000-0000-4000-8000-000000000003', 'PRJ-T21C', d.unit_id, d.id, 'T21 owned by the employee', 'internal',
       'a0000000-0000-4000-8000-000000000010'
from public.departments d where d.code = 'social_media';
select is(setup.approver_ok('a0000000-0000-4000-8000-000000000010', 'project_member', '19100000-0000-4000-8000-000000000003',
                            'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000011')::text || ' '
          || setup.approver_ok('a0000000-0000-4000-8000-000000000010', 'project_member', '19100000-0000-4000-8000-000000000003',
                            (select id from j1), 'a0000000-0000-4000-8000-000000000011')::text,
          'false true', 'MD: the project''s owner approves others joining it, never their own request');
select is(setup.approver_ok('a0000000-0000-4000-8000-000000000011', 'project_member', '19100000-0000-4000-8000-000000000002',
                            'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000099')::text, 'false',
          'r3 (a): an HR person who owns a project is not its approver, whoever asked');

select * from finish();
rollback;
