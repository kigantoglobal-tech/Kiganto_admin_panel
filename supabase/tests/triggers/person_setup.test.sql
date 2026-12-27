-- P1-T20: person setup automation (docs/02 F27), migrations 20261224300000_06_triggers_people.sql,
-- 20261224300100_09_alert_rules_people.sql and 20261224300200_06_triggers_people_r2.sql (round 2).
--   shape     the people triggers and their order, the setup schema is the owner's only;
--   14 roles  one joiner (onboarding) per role: get-started steps, joiner checklist with owners and due
--             dates, KPI scorecard, the role profile's defaults, the manager's new_joiner message, no
--             welcome yet (joining in 10 days), the access check;
--   welcome   sent on insert when the joining date is near, else by setup.send_due_welcomes once due;
--   existing  an active person gets defaults only, then steps at the first sign-in;
--   steps     what the person may change (done stamped, skip only optional, fact steps tick
--             themselves), self-ticking from push, daily update and policies, setup_completed_at;
--   paths     person_setup_steps.link_path app-path check (P1-T19 I-5);
--   profiles  role_profiles values checked for API writers;
--   change    employee to team_lead: access moves at once, old work listed by handover_items, the new
--             role's steps and role items, role_changed to the person and the manager;
--   D-1       a role change and back undoes itself (steps back, old role items closed, reopened);
--             HR correcting a joiner's role before day one sends nothing and swaps the checklist;
--   O-11      a department lead or unit head keeps the role (and a lead the department) until the post
--             is handed on; the refusal in plain words; handover_items' can_see_person gate;
--   L-1       a joiner is onboarding or joining later, whatever the profile's checklist;
--   auth      staff auth accounts only from Google sign-in on a real domain (P1-T06 guard, pinned);
--   alerts    joiner_not_signed_in and setup_incomplete raise, own and clear;
--   SEC-I1    the daily update reminder skips people who never signed in.
-- Fixtures are fictional, inserted in this rolled-back transaction.
begin;
select plan(139);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('daily_update_cutoff', '"19:00"'),
  ('daily_update_reminder', '"18:00"')) v(key, value) where s.key = v.key;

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

-- ---------------------------------------------------------------- shape
select is(
  array(select t.tgname::text from pg_trigger t where t.tgrelid = 'public.people'::regclass and not t.tgisinternal
          and t.tgname in ('guard_people', 'guard_people_self', 'people_65_setup_rules', 'people_70_apply_role')
        order by t.tgname),
  '{guard_people,guard_people_self,people_65_setup_rules,people_70_apply_role}'::text[],
  'people: the setup triggers sort after the guards (BEFORE triggers fire in name order)');
select ok((select tgtype & 2 = 2 from pg_trigger where tgname = 'people_65_setup_rules' and tgrelid = 'public.people'::regclass)
          and (select tgtype & 2 = 0 from pg_trigger where tgname = 'people_70_apply_role' and tgrelid = 'public.people'::regclass),
          'people_65_setup_rules is BEFORE, people_70_apply_role is AFTER');
select is(array(select r || '=' || has_schema_privilege(r, 'setup', 'USAGE') from unnest(array['anon', 'authenticated', 'service_role']) r),
          '{anon=false,authenticated=false,service_role=false}'::text[], 'schema setup: the owner''s only');
select is(array(select r || '=' || has_function_privilege(r, 'public.handover_items(uuid)', 'EXECUTE')
                       || '/' || has_function_privilege(r, 'public.person_scorecard(uuid)', 'EXECUTE')
                from unnest(array['anon', 'authenticated']) r),
          '{anon=false/false,authenticated=true/true}'::text[], 'the two RPCs: authenticated only');

-- ---------------------------------------------------------------- 14 roles, one joiner each
-- f2000000-...-0000000000NN, NN = the role's place in app_role. Added as onboarding (the default),
-- joining in 10 days; manager the Business Head (the Founder for the Business Head; none for the
-- Founder); department social_media for the Team Lead and the Employee.
create temp table j as
  select r.role, r.n, ('f2000000-0000-4000-8000-0000000000' || lpad(r.n::text, 2, '0'))::uuid as id
  from unnest(enum_range(null::public.app_role)) with ordinality r(role, n);
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, joined_on)
select j.id, 'p1t20.' || j.role || '@kigantoglobal.test', 'Joiner ' || j.role, 'J ' || j.role, j.role,
       case when j.role in ('team_lead', 'employee') then d.unit_id
            else (select id from public.business_units where code = 'shared') end,
       case when j.role in ('team_lead', 'employee') then d.id end,
       case when j.role = 'founder' then null when j.role = 'business_head' then 'a0000000-0000-4000-8000-000000000001'::uuid
            else 'a0000000-0000-4000-8000-000000000002'::uuid end,
       work.local_date(now()) + 10
from j, public.departments d where d.code = 'social_media';

select is((select count(*)::int from j
           where array(select s.step_code from public.person_setup_steps s where s.person_id = j.id order by 1)
                 is distinct from
                 array(select x ->> 'code' from public.role_profiles r, jsonb_array_elements(r.get_started_steps) x
                       where r.role = j.role order by 1)), 0,
          'every role: the joiner has exactly the role profile''s get-started steps');
select is((select count(*)::int from j
           where (select count(*) from public.person_setup_steps s where s.person_id = j.id)
                 <> (select jsonb_array_length(r.get_started_steps) from public.role_profiles r where r.role = j.role)), 0,
          'every role: one step per profile step');
select is((select count(*)::int from public.person_setup_steps s join j on j.id = s.person_id
           join public.role_profiles r on r.role = j.role
           cross join lateral jsonb_array_elements(r.get_started_steps) x
           where x ->> 'code' = s.step_code
             and (s.label, s.link_path, s.required) is distinct from (x ->> 'label', x ->> 'link_path', (x ->> 'required')::boolean)), 0,
          'every step has the profile''s label, link and required flag');
select is((select count(*)::int from public.person_setup_steps s join j on j.id = s.person_id where s.due_on is not null or s.done_at is not null), 0,
          'no due date before the first sign-in, nothing done');
select is((select count(*)::int from j
           where array(select e.item from public.employee_onboarding_items e where e.person_id = j.id order by 1)
                 is distinct from
                 array(select x ->> 'item' from public.role_profiles r, jsonb_array_elements(r.joiner_items) x
                       where r.role = j.role order by 1)), 0,
          'every role: the joiner checklist is the role profile''s (no access problem on these joiners)');
select is((select count(*)::int from public.employee_onboarding_items e join j on j.id = e.person_id
           join public.role_profiles r on r.role = j.role
           cross join lateral jsonb_array_elements(r.joiner_items) x
           where x ->> 'item' = e.item
             and (e.category, e.due_on) is distinct from
                 (x ->> 'category', work.add_working_days(work.local_date(now()) + 10, (x ->> 'due_working_days')::int))), 0,
          'every item has the profile''s category and is due its working days after the joining date');
select is((select count(*)::int from public.employee_onboarding_items e join j on j.id = e.person_id
           join public.people p on p.id = j.id
           where e.category = 'manager' and e.owner_id is distinct from p.manager_id), 0,
          'manager items: owned by the joiner''s manager');
select is((select string_agg(distinct coalesce(o.full_name, 'nobody'), ', ' order by coalesce(o.full_name, 'nobody'))
           from public.employee_onboarding_items e join j on j.id = e.person_id
           left join public.people o on o.id = e.owner_id where e.category in ('it', 'hr')),
          'Kavya Test, Nikhil Test', 'it items: the Portal Admin; hr items: HR (the HR department''s lead)');
select is((select string_agg(j.role || ': ' || e.item || ' (' || coalesce(o.full_name, 'nobody') || ')', '; ' order by j.n)
           from public.employee_onboarding_items e join j on j.id = e.person_id
           left join public.people o on o.id = e.owner_id where e.category = 'role'),
          'digital_marketing_head: Set as head of the Agency unit (Asha Test); operations_head: Grant the units and departments to oversee (Bharat Test); '
          'sales_exec: Add to lead routing (Gauri Test); account_manager: Assign brands with a handover note (Esha Test); '
          'team_lead: Set as department lead (Bharat Test); employee: Add to brands or projects (Bharat Test)',
          'role items: their owners (the Founder, the Business Head, Sales Ops, the Head of Sales, the manager)');
select is((select count(*)::int from j where
           array(select s.kpi_code from setup.scorecard_codes(j.role, (select department_id from public.people where id = j.id)) s
                 where s.source = 'role' order by 1)
           is distinct from (select array(select unnest(r.default_kpi_codes) order by 1) from public.role_profiles r where r.role = j.role)), 0,
          'every role: the KPI scorecard holds the role''s default_kpi_codes');
select is((select string_agg(s.kpi_code, ',' order by s.kpi_code) from setup.scorecard_codes('team_lead',
             (select id from public.departments where code = 'social_media')) s where s.source = 'department'),
          'SOC-01,SOC-02,SOC-03,SOC-04,SOC-05,SOC-06', 'Team Lead: plus the department''s scorecard');
select is((select count(*)::int from setup.scorecard_codes('employee', (select id from public.departments where code = 'social_media')) s
           where s.source = 'department'), 0, 'Employee: no department scorecard');
update public.people set auth_user_id = id where id = 'f2000000-0000-4000-8000-000000000009';
select is(pg_temp.value_as('f2000000-0000-4000-8000-000000000009',
            $q$ select count(*)::text from public.person_scorecard('f2000000-0000-4000-8000-000000000009') $q$), '13',
          'person_scorecard, read by the Team Lead joiner: 7 role and 6 department KPIs');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000010',
            $q$ select count(*)::text from public.person_scorecard('f2000000-0000-4000-8000-000000000009') $q$), '0',
          'person_scorecard: nothing for someone who may not see that scorecard (the seeded Employee)');
select is((select string_agg(j.role || '=' || p.daily_update_required || '/' || p.capacity_points_per_week, ',' order by j.n)
           from j join public.people p on p.id = j.id),
          'founder=false/10,business_head=false/10,digital_marketing_head=true/10,operations_head=true/10,sales_head=true/10,'
          'sales_exec=true/20,sales_ops=true/20,account_manager=true/20,team_lead=true/20,employee=true/20,hr=true/20,'
          'talent=true/20,finance=true/20,portal_admin=false/20',
          'defaults: daily update and capacity from the role profile');
select is((select count(*)::int from public.notifications n join j on n.title like 'J ' || j.role || ' joins on %'
           where n.kind = 'new_joiner'), 13,
          'new_joiner: one per joiner with a manager (13; the Founder joiner has none)');
select is((select string_agg(distinct n.recipient_id::text || ' ' || n.link_path || ' ' || n.priority, ', ')
           from public.notifications n join j on n.title like 'J ' || j.role || ' joins on %' where n.kind = 'new_joiner' and j.role <> 'business_head'),
          'a0000000-0000-4000-8000-000000000002 /tasks normal', 'new_joiner goes to the manager, normal priority, to /tasks');
select is((select title from public.notifications where kind = 'new_joiner' and title like 'J employee %'),
          'J employee joins on ' || to_char(work.local_date(now()) + 10, 'Dy DD Mon') || ': set their first tasks',
          'new_joiner text: "X joins on <date>, set their first tasks"');
select is((select count(*)::int from public.notifications n join j on n.recipient_id = j.id), 0,
          'no welcome yet: joining is 10 days away');
select is((select count(*)::int from j join public.people p on p.id = j.id where p.welcome_sent_at is not null or p.setup_completed_at is not null), 0,
          'welcome_sent_at and setup_completed_at stay empty');

-- The access check: a joiner without a manager and department, on a domain that is not allowed.
insert into public.people (id, work_email, full_name, role, unit_id, joined_on)
select 'f2000000-0000-4000-8000-000000000020', 'p1t20.odd@not-allowed.test', 'Odd Joiner', 'employee', id, work.local_date(now()) + 10
from public.business_units where code = 'shared';
select is((select string_agg(item, ' | ' order by item) from public.employee_onboarding_items
           where person_id = 'f2000000-0000-4000-8000-000000000020' and item like 'Fix before joining:%'),
          'Fix before joining: No department is set | Fix before joining: No manager is set | Fix before joining: The work email''s domain is not allowed for Google sign-in',
          'access check: one HR item per problem');
select is((select string_agg(distinct coalesce(owner_id::text, 'none') || ' ' || category || ' ' || due_on, ',') from public.employee_onboarding_items
           where person_id = 'f2000000-0000-4000-8000-000000000020' and item like 'Fix before joining:%'),
          'a0000000-0000-4000-8000-000000000011 hr ' || work.local_date(now()), 'owned by HR, due today (IST)');

-- ---------------------------------------------------------------- welcome
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, joined_on)
select 'f2000000-0000-4000-8000-000000000021', 'p1t20.today@kigantoglobal.test', 'Today Joiner', 'Today J.', 'employee',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', work.local_date(now())
from public.departments d where d.code = 'social_media';
select is((select kind || ' ' || priority || ' ' || link_path from public.notifications where recipient_id = 'f2000000-0000-4000-8000-000000000021'),
          'welcome normal /', 'a joiner starting today gets the welcome at once (normal, home page)');
select is((select body from public.notifications where recipient_id = 'f2000000-0000-4000-8000-000000000021'),
          'Sign in with your company Google account, p1t20.today@kigantoglobal.test. Your first steps are on your home page.',
          'welcome text: their sign-in address and where the first steps are');
select isnt((select welcome_sent_at from public.people where id = 'f2000000-0000-4000-8000-000000000021'), null,
            'welcome_sent_at is set');
select is(setup.send_due_welcomes(now()), 0, 'the daily run: nobody else is due today (the others join in 10 days)');
select is(setup.send_due_welcomes(now() + interval '12 days'), 15, 'twelve days on: every joiner with access gets it once');
select is(setup.send_due_welcomes(now() + interval '13 days'), 0, 'and never twice');
select is((select count(*)::int from public.notifications n join public.people p on p.id = n.recipient_id
           where n.kind = 'welcome' and p.work_email::text like 'p1t20.%'), 16, 'one welcome per joiner (16)');

-- ---------------------------------------------------------------- existing staff
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select 'f2000000-0000-4000-8000-000000000022', 'p1t20.existing@kigantoglobal.test', 'Existing Person', 'employee',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', 'active', work.local_date(now()) - 400
from public.departments d where d.code = 'social_media';
select is((select count(*)::int from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022')
          + (select count(*)::int from public.employee_onboarding_items where person_id = 'f2000000-0000-4000-8000-000000000022')
          + (select count(*)::int from public.notifications where title like 'Existing Person%' or recipient_id = 'f2000000-0000-4000-8000-000000000022'),
          0, 'an existing employee (active): no steps, checklist or messages on insert');
update public.people set first_sign_in_at = now() where id = 'f2000000-0000-4000-8000-000000000022';
select is((select count(*)::int from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022'), 7,
          'their first sign-in makes their steps (7 for an Employee)');
select is((select due_on from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'policies'),
          work.add_working_days(work.local_date(now()), 3, 'f2000000-0000-4000-8000-000000000022'),
          'due in the person''s working days from the sign-in (policies: 3)');
update public.people set first_sign_in_at = now() where id = 'f2000000-0000-4000-8000-000000000010';
select is((select count(*)::int from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000010' and due_on is null), 0,
          'a joiner''s first sign-in fills every due date');

-- ---------------------------------------------------------------- steps: what the person may change
update public.people set auth_user_id = id where id = 'f2000000-0000-4000-8000-000000000022';
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = '2020-01-01' where person_id = current_person_id() and step_code = 'profile' $q$),
          '1', 'the person ticks a step');
select is((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'profile'),
          now(), 'done_at is the database''s time, not the one sent');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = now() - interval '1 day' where person_id = current_person_id() and step_code = 'profile' $q$),
          '1', 'a second tick');
select is((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'profile'),
          now(), 'does not move the time');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set link_path = '/x' where person_id = current_person_id() and step_code = 'profile' $q$),
          '42501', 'the link cannot be changed');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set required = false where person_id = current_person_id() and step_code = 'policies' $q$),
          '42501', 'nor whether it is required');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = now() where person_id = current_person_id() and step_code = 'first_update' $q$),
          '42501', 'the first daily update step ticks itself only');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set skipped_reason = 'later' where person_id = current_person_id() and step_code = 'policies' $q$),
          '42501', 'a required step cannot be skipped');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set skipped_reason = '  Not asked to  ' where person_id = current_person_id() and step_code = 'calendar' $q$),
          '1', 'an optional step can be skipped with a reason');
select is((select skipped_reason from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'calendar'),
          'Not asked to', 'the reason is trimmed');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000009',
            $q$ update public.person_setup_steps set done_at = now() where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'tour' $q$),
          '0', 'their manager cannot tick their steps');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000009',
            $q$ select 1 from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' $q$),
          '7', 'their manager reads them (their line)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000006',
            $q$ select 1 from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' $q$),
          '0', 'someone outside their line does not');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ insert into public.person_setup_steps (person_id, step_code, label, link_path) values (current_person_id(), 'own', 'Own', '/') $q$),
          '42501', 'nobody adds a step by hand');

-- self-ticking steps
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
values ('f2000000-0000-4000-8000-000000000022', 'https://fcm.googleapis.com/fcm/send/p1t20', 'k', 'a');
select isnt((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'notifications'),
            null, 'a saved push subscription ticks "Turn on notifications"');
insert into public.policy_acknowledgements (person_id, policy, assigned_on) values
  ('f2000000-0000-4000-8000-000000000022', 'Code of conduct', work.local_date(now())),
  ('f2000000-0000-4000-8000-000000000022', 'Data protection', work.local_date(now()));
update public.policy_acknowledgements set acknowledged_at = now()
where person_id = 'f2000000-0000-4000-8000-000000000022' and policy = 'Code of conduct';
select is((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'policies'),
          null, 'one policy of two acknowledged: policies not done');
update public.policy_acknowledgements set acknowledged_at = now()
where person_id = 'f2000000-0000-4000-8000-000000000022' and policy = 'Data protection';
select isnt((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'policies'),
            null, 'every policy acknowledged: policies done');
select is((select setup_completed_at from public.people where id = 'f2000000-0000-4000-8000-000000000022'), null,
          'setup not complete while required steps are open (first_update, tasks)');
insert into public.daily_updates (person_id, work_date, completed, submitted_at)
values ('f2000000-0000-4000-8000-000000000022', work.local_date(now()), 'P1T20 fixture work', now());
select isnt((select done_at from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'first_update'),
            null, 'a submitted daily update ticks "Write your first daily update"');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = now() where person_id = current_person_id() and step_code = 'tasks' $q$),
          '1', 'the last required step ticked');
select is((select setup_completed_at from public.people where id = 'f2000000-0000-4000-8000-000000000022'), now(),
          'setup_completed_at: every required step done (optional tour still open)');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = null where person_id = current_person_id() and step_code = 'tasks' $q$),
          '1', 'un-ticking a step');
select is((select setup_completed_at from public.people where id = 'f2000000-0000-4000-8000-000000000022'), null,
          'clears setup_completed_at');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ update public.person_setup_steps set done_at = now() where person_id = current_person_id() and step_code = 'tasks' $q$),
          '1', 'ticked again');

-- ---------------------------------------------------------------- link paths (P1-T19 I-5)
select throws_ok($$ update public.person_setup_steps set link_path = 'javascript:alert(1)' where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'tour' $$,
                 '23514', null, 'link_path: javascript: refused, whoever writes');
select throws_ok($$ update public.person_setup_steps set link_path = '//evil.example/x' where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'tour' $$,
                 '23514', null, 'link_path: //host refused');
select throws_ok($$ update public.person_setup_steps set link_path = 'https://evil.example' where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'tour' $$,
                 '23514', null, 'link_path: a full URL refused');
select lives_ok($$ update public.person_setup_steps set link_path = '/settings?tab=profile#top' where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'tour' $$,
                'link_path: an app path with query and fragment passes');

-- ---------------------------------------------------------------- role_profiles values (Admin, Role profiles)
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set get_started_steps = get_started_steps || '[{"code": "Bad Code", "label": "x", "link_path": "/", "required": true, "due_working_days": 1}]' where role = 'employee' $q$),
          '22023', 'HR: a step code with spaces is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set get_started_steps = get_started_steps || '[{"code": "tasks", "label": "Again", "link_path": "/tasks", "required": true, "due_working_days": 1}]' where role = 'employee' $q$),
          '22023', 'HR: a code used twice is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set get_started_steps = get_started_steps || '[{"code": "late", "label": "Late", "link_path": "/", "required": true, "due_working_days": 61}]' where role = 'employee' $q$),
          '22023', 'HR: due days over 60 are refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set get_started_steps = get_started_steps || '[{"code": "evil", "label": "Evil", "link_path": "javascript:x", "required": false, "due_working_days": 1}]' where role = 'employee' $q$),
          '22023', 'HR: a non-app link is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set joiner_items = joiner_items || '[{"item": "Desk", "category": "facilities", "owner": "hr", "due_working_days": 1}]' where role = 'employee' $q$),
          '22023', 'HR: a checklist category outside hr, it, manager, role is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set joiner_items = joiner_items || '[{"item": "Desk", "category": "hr", "owner": "nobody", "due_working_days": 1}]' where role = 'employee' $q$),
          '22023', 'HR: an unknown owner is refused');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ update public.role_profiles set default_kpi_codes = array['EMP-01', 'NOPE-99'] where role = 'employee' $q$),
          '22023', 'Founder: a KPI code that does not exist is refused');
-- L-2: the KPIs are the Founder's and the Business Head's (spec @founder/bh, guard_columns); the
-- checklists are also theirs and HR's (docs/02 F27, spec @founder/bh/hr).
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set default_kpi_codes = default_kpi_codes where role = 'employee' $q$),
          '1', 'HR: saving the KPIs unchanged passes (the guard looks at changes only)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set default_kpi_codes = array['EMP-01'] where role = 'employee' $q$),
          '42501', 'L-2: HR cannot change the KPIs on a role''s scorecard');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000002',
            $q$ update public.role_profiles set joiner_items = joiner_items where role = 'employee' $q$),
          '1', 'L-2: the Business Head may edit the joiner checklist');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.role_profiles set get_started_steps = get_started_steps || '[{"code": "buddy", "label": "Meet your buddy", "link_path": "/calendar", "required": false, "due_working_days": 2}]' where role = 'employee' $q$),
          '1', 'HR: a good step is saved');
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id)
select 'f2000000-0000-4000-8000-000000000023', 'p1t20.buddy@kigantoglobal.test', 'Buddy Joiner', 'employee', d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009'
from public.departments d where d.code = 'social_media';
select is((select label || ' ' || link_path || ' ' || required from public.person_setup_steps
           where person_id = 'f2000000-0000-4000-8000-000000000023' and step_code = 'buddy'),
          'Meet your buddy /calendar false', 'the next joiner gets the edited steps, with no code change');

-- ---------------------------------------------------------------- role change: employee to team_lead
-- f..22 is an Employee in social media (signed in, linked). A task of the seeded Employee in the same
-- department, and one of f..22's own.
insert into public.tasks (id, title, department_id, assignee_id, assigned_by, status, due_at)
select 'f2000000-0000-4000-8000-0000000000a1', 'P1T20 colleague task', d.id, 'a0000000-0000-4000-8000-000000000010',
       'a0000000-0000-4000-8000-000000000009', 'assigned', now() + interval '3 days'
from public.departments d where d.code = 'social_media';
insert into public.tasks (id, title, department_id, assignee_id, assigned_by, status, due_at)
select 'f2000000-0000-4000-8000-0000000000a2', 'P1T20 own task', d.id, 'f2000000-0000-4000-8000-000000000022',
       'a0000000-0000-4000-8000-000000000009', 'assigned', now() + interval '3 days'
from public.departments d where d.code = 'social_media';
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ select 1 from public.tasks where id = 'f2000000-0000-4000-8000-0000000000a1' $q$),
          '0', 'as an Employee: a colleague''s task is not visible');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000022', 'team_lead') $q$),
          '1', 'the Founder makes them a Team Lead');
select is(pg_temp.as_person('f2000000-0000-4000-8000-000000000022',
            $q$ select 1 from public.tasks where id = 'f2000000-0000-4000-8000-0000000000a1' $q$),
          '1', 'access moves at once: the department''s task is visible');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000009',
            $q$ select string_agg(kind || ' ' || label, ', ' order by kind) from public.handover_items('f2000000-0000-4000-8000-000000000022') $q$),
          (select 'task ' || key from public.tasks where id = 'f2000000-0000-4000-8000-0000000000a2'),
          'their old work is listed for handover (read by their manager)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000006',
            $q$ select count(*)::text from public.handover_items('f2000000-0000-4000-8000-000000000022') $q$),
          '0', 'handover_items: nothing for someone outside their line');
select is((select string_agg(step_code, ',' order by step_code) from public.person_setup_steps
           where person_id = 'f2000000-0000-4000-8000-000000000022' and done_at is null and skipped_reason is null and required),
          'dept_targets,team', 'the Team Lead''s new required steps are open');
select is((select skipped_reason from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and step_code = 'templates'),
          null, 'the new optional step is there too');
select is((select count(*)::int from public.person_setup_steps where person_id = 'f2000000-0000-4000-8000-000000000022' and due_on is null), 0,
          'new steps are due from the change (they have signed in)');
select is((select setup_completed_at from public.people where id = 'f2000000-0000-4000-8000-000000000022'), null,
          'setup is not complete any more');
select is((select string_agg(item || ' (' || (select full_name from public.people where id = owner_id) || ')', ', ')
           from public.employee_onboarding_items where person_id = 'f2000000-0000-4000-8000-000000000022'),
          'Set as department lead (Bharat Test)', 'the new role''s own checklist item: the Business Head sets them as department lead');
select is((select string_agg(recipient_id || ' ' || title || ' / ' || coalesce(body, '') || ' ' || link_path || coalesce('?' || link_query, ''), ' | ' order by recipient_id)
           from public.notifications where kind = 'role_changed' and created_at = now()),
          'a0000000-0000-4000-8000-000000000009 Existing Person is now Team Lead: hand over their open work / Open work: 1 task. /handover?person=f2000000-0000-4000-8000-000000000022 | '
          'f2000000-0000-4000-8000-000000000022 Your role is now Team Lead / New get-started steps are waiting on your home page. /',
          'role_changed: to the person, and to their manager with the open work');
select is((select role_changed_at from public.people where id = 'f2000000-0000-4000-8000-000000000022'), now(), 'role_changed_at is stamped');
select is((select capacity_points_per_week || ' ' || daily_update_required from public.people where id = 'f2000000-0000-4000-8000-000000000022'),
          '20 true', 'defaults: the Team Lead''s are the same as the Employee''s');

-- defaults follow a role change only where the old role's default was still in place
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000008', 'operations_head') $q$),
          '1', 'the Founder makes the Account Manager joiner an Operations Head');
select is((select capacity_points_per_week from public.people where id = 'f2000000-0000-4000-8000-000000000008'), 10,
          'capacity follows: 20 (the Account Manager default) becomes 10 (the head default)');

-- handover_items: the can_see_person gate. f..22 is a member of a brand; Sales Ops reads every brand's
-- members (can_see_brand) but is outside f..22's line, so gets nothing.
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
select b.id, 'f2000000-0000-4000-8000-000000000022', 'executor', work.local_date(now()) from public.brands b order by b.slug limit 1;
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000007',
            $q$ select count(*)::text from public.brand_members where person_id = 'f2000000-0000-4000-8000-000000000022' $q$),
          '1', 'Sales Ops reads the brand membership');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000007',
            $q$ select count(*)::text from public.handover_items('f2000000-0000-4000-8000-000000000022') $q$),
          '0', 'handover_items: still nothing for Sales Ops (not in their line)');
select is(pg_temp.value_as('a0000000-0000-4000-8000-000000000001',
            $q$ select count(*)::text from public.handover_items('f2000000-0000-4000-8000-000000000022') where kind = 'brand' $q$),
          '1', 'the Founder (who may see the person) gets the brand in the handover list');

-- ---------------------------------------------------------------- D-1: a role change and back undoes itself
-- f..22 (Team Lead since above, signed in) goes back to Employee, to Team Lead again, and back.
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000022', 'employee') $q$),
          '1', 'D-1: the Founder makes the Team Lead an Employee again');
select is((select string_agg(s.step_code, ',' order by s.step_code) from public.person_setup_steps s
           where s.person_id = 'f2000000-0000-4000-8000-000000000022' and s.skipped_reason = 'Not part of your new role'),
          'dept_targets,team,templates', 'D-1: only the Team Lead''s own steps are set aside now');
select is(array(select s.step_code from public.person_setup_steps s
                where s.person_id = 'f2000000-0000-4000-8000-000000000022' and s.required and s.skipped_reason is null order by 1),
          array(select x ->> 'code' from public.role_profiles r, jsonb_array_elements(r.get_started_steps) x
                where r.role = 'employee' and coalesce((x ->> 'required')::boolean, true) order by 1),
          'D-1: every required step of the Employee profile counts again (set aside by the first change, back now)');
select is((select string_agg(item || ' ' || (done_at is not null), ', ' order by item) from public.employee_onboarding_items
           where person_id = 'f2000000-0000-4000-8000-000000000022'),
          'Add to brands or projects false, Not needed after the role change: Set as department lead true',
          'D-1: the Team Lead''s "Set as department lead" item is closed, marked not needed; the Employee''s role item is added');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000022', 'team_lead') $q$),
          '1', 'D-1: and a Team Lead once more');
select is((select string_agg(item || ' ' || (done_at is not null), ', ' order by item) from public.employee_onboarding_items
           where person_id = 'f2000000-0000-4000-8000-000000000022'),
          'Not needed after the role change: Add to brands or projects true, Set as department lead false',
          'D-1: the closed item is reopened, not added twice; the Employee''s role item is closed in turn');
select is((select string_agg(s.step_code, ',' order by s.step_code) from public.person_setup_steps s
           where s.person_id = 'f2000000-0000-4000-8000-000000000022' and s.required and s.skipped_reason is null and s.done_at is null
             and s.step_code in ('dept_targets', 'team')),
          'dept_targets,team', 'D-1: the Team Lead''s required steps count again');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000022', 'employee') $q$),
          '1', 'D-1: back to Employee for the tests below');

-- ---------------------------------------------------------------- D-1: HR corrects a joiner's role before day one
-- f..26: entered as a Team Lead joining in 10 days (manager the Business Head), never signed in; the
-- Founder fixes the role to Employee (HR may not change a Team Lead's role: P1-T04b column guards).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on)
select 'f2000000-0000-4000-8000-000000000026', 'p1t20.fixed@kigantoglobal.test', 'Fixed Joiner', 'team_lead',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000002', work.local_date(now()) + 10
from public.departments d where d.code = 'social_media';
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('f2000000-0000-4000-8000-000000000026', 'employee') $q$),
          '1', 'correction: the Founder fixes the joiner''s role before they start');
select is((select count(*)::int from public.notifications
           where kind = 'role_changed' and (recipient_id = 'f2000000-0000-4000-8000-000000000026'
                                            or link_query = 'person=f2000000-0000-4000-8000-000000000026')),
          0, 'correction: no role_changed to the joiner and no handover prompt to the manager');
select is(array(select e.item from public.employee_onboarding_items e
                where e.person_id = 'f2000000-0000-4000-8000-000000000026' and e.done_at is null order by 1),
          array(select btrim(i ->> 'item') from public.role_profiles r, jsonb_array_elements(r.joiner_items) i
                where r.role = 'employee' order by 1),
          'correction: the open checklist is the Employee profile''s');
select is((select string_agg(item, ', ' order by item) from public.employee_onboarding_items
           where person_id = 'f2000000-0000-4000-8000-000000000026' and done_at is not null and item like 'Not needed%'
             and item like '%Set as department lead'),
          'Not needed after the role change: Set as department lead', 'correction: the Team Lead''s items are closed');
select is(array(select s.step_code from public.person_setup_steps s
                where s.person_id = 'f2000000-0000-4000-8000-000000000026' and s.required and s.skipped_reason is null order by 1),
          array(select x ->> 'code' from public.role_profiles r, jsonb_array_elements(r.get_started_steps) x
                where r.role = 'employee' and coalesce((x ->> 'required')::boolean, true) order by 1),
          'correction: the required steps are the Employee profile''s');

-- ---------------------------------------------------------------- O-11: post holders
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000011', 'employee') $q$),
          '42501', 'O-11: the HR Manager still leads the HR department: not demoted');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000005', 'account_manager') $q$),
          '42501', 'O-11: nor the Head of Sales (leads sales)');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000012' $q$),
          '42501', 'O-11: HR cannot move Talent (leads talent) to employee either');
select throws_like($$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000011' $$,
                   '% leads the % department. Hand that over to someone else first%',
                   'O-11: the refusal says in plain words who leads what and what to do first');
-- A unit head on a direct update (as the owner, as a migration or the service role could: no other
-- guard applies, so only O-11 refuses).
select throws_like($$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000003' $$,
                   '% leads the % unit. Hand that over to someone else first%',
                   'O-11: a direct update cannot change the role of the Digital Marketing Head while they head the agency unit');
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.people set department_id = (select id from public.departments where code = 'hr')
                where id = 'a0000000-0000-4000-8000-000000000012' $q$),
          '42501', 'O-11: nor move the Talent lead out of the department they lead');
update public.departments set lead_person_id = null where code = 'talent';
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000011',
            $q$ update public.people set department_id = (select id from public.departments where code = 'hr')
                where id = 'a0000000-0000-4000-8000-000000000012' $q$),
          '1', 'O-11: once the lead is handed on, the move goes through');
update public.people set department_id = (select id from public.departments where code = 'talent')
where id = 'a0000000-0000-4000-8000-000000000012';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000012' where code = 'talent';
update public.departments set lead_person_id = null where code = 'hr';
select is(pg_temp.as_person('a0000000-0000-4000-8000-000000000001',
            $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000011', 'employee') $q$),
          '1', 'once the HR department''s lead is handed on, the demotion goes through');
select is((select string_agg(code, ',') from public.departments where lead_person_id = 'a0000000-0000-4000-8000-000000000011'),
          null, 'and no department is left with a lead who does not hold the post');
-- Back as it was, for the alerts below (HR owns joiner_not_signed_in).
update public.people set role = 'hr' where id = 'a0000000-0000-4000-8000-000000000011';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000011' where code = 'hr';

-- ---------------------------------------------------------------- auth: Google sign-in only
select throws_ok($$ insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
                    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                            'p1t20.invite@kigantoglobal.com', '{"provider": "email", "providers": ["email"]}', now(), now()) $$,
                 '42501', null, 'auth: an invite or admin-made email account on the company domain is refused');
select throws_ok($$ insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
                    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                            'p1t20.pw@kigantoglobal.com', 'pgtap-placeholder-not-a-hash', '{"provider": "google", "providers": ["google"]}', now(), now()) $$,
                 '42501', null, 'auth: a password on a company-domain account is refused');
select lives_ok($$ insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
                   values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                           'p1t20.google@kigantoglobal.com', '{"provider": "google", "providers": ["google"]}', now(), now()) $$,
                'auth: a Google account on the company domain is made (the hook has checked it at sign-in)');

-- ---------------------------------------------------------------- alerts
-- joiner_not_signed_in: a joiner who joined 10 days ago and never signed in.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, joined_on)
select 'f2000000-0000-4000-8000-000000000024', 'p1t20.late@kigantoglobal.test', 'Late Joiner', 'Late J.', 'employee',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', work.local_date(now()) - 10
from public.departments d where d.code = 'social_media';
select is((select string_agg(owner_id || ' ' || record_type || ' ' || title, ', ') from alerts.rule_joiner_not_signed_in(now())
           where record_id = 'f2000000-0000-4000-8000-000000000024'),
          'a0000000-0000-4000-8000-000000000011 person New joiner not signed in: Late J.',
          'joiner_not_signed_in: owned by HR, on the person');
select is((select count(*)::int from alerts.rule_joiner_not_signed_in(now()) h
           where h.record_id::text like 'a0000000-%' or h.record_id = 'f2000000-0000-4000-8000-000000000022'), 0,
          'never for existing staff (active, joined long ago, never welcomed)');
select is((select count(*)::int from alerts.rule_joiner_not_signed_in(
             (work.add_working_days(work.local_date(now()) - 10, 2, 'f2000000-0000-4000-8000-000000000024') + time '09:59') at time zone 'Asia/Kolkata')
           where record_id = 'f2000000-0000-4000-8000-000000000024'), 0,
          'not before 10:00 IST on the second working day after joining');
select is((select count(*)::int from alerts.rule_joiner_not_signed_in(
             (work.add_working_days(work.local_date(now()) - 10, 2, 'f2000000-0000-4000-8000-000000000024') + time '10:00') at time zone 'Asia/Kolkata')
           where record_id = 'f2000000-0000-4000-8000-000000000024'), 1, 'from then on');
select is((alerts.run('daily', now(), 'joiner_not_signed_in') ->> 'raised')::int >= 1, true, 'the engine opens it');
select is((select owner_id from public.alerts where dedupe_key = 'joiner_not_signed_in:f2000000-0000-4000-8000-000000000024' and state = 'open'),
          'a0000000-0000-4000-8000-000000000011'::uuid, 'one open alert, owned by HR');
update public.people set first_sign_in_at = now() where id = 'f2000000-0000-4000-8000-000000000024';
select alerts.run('daily', now(), 'joiner_not_signed_in');
select is((select state::text from public.alerts where dedupe_key = 'joiner_not_signed_in:f2000000-0000-4000-8000-000000000024'),
          'auto_resolved', 'it clears when they sign in');

-- setup_incomplete: f..24 signed in now, so not yet; three working days later it is due.
select is((select count(*)::int from alerts.rule_setup_incomplete(now()) where record_id = 'f2000000-0000-4000-8000-000000000024'), 0,
          'setup_incomplete: not on the day of the first sign-in');
select is((select owner_id || ' ' || title from alerts.rule_setup_incomplete(
             (work.add_working_days(work.local_date(now()), 3, 'f2000000-0000-4000-8000-000000000024') + time '10:00') at time zone 'Asia/Kolkata')
           where record_id = 'f2000000-0000-4000-8000-000000000024'),
          'f2000000-0000-4000-8000-000000000024 Get-started steps not done: Late J.',
          'three working days later: raised for the person, who owns it');
update public.person_setup_steps set done_at = now() where person_id = 'f2000000-0000-4000-8000-000000000024' and required;
select is((select count(*)::int from alerts.rule_setup_incomplete(
             (work.add_working_days(work.local_date(now()), 3, 'f2000000-0000-4000-8000-000000000024') + time '10:00') at time zone 'Asia/Kolkata')
           where record_id = 'f2000000-0000-4000-8000-000000000024'), 0, 'every required step done: gone');
select is((select string_agg(code || ' ' || bucket, ', ' order by code) from alerts.rules() where code in ('joiner_not_signed_in', 'setup_incomplete')),
          'joiner_not_signed_in daily, setup_incomplete daily', 'both rules are registered, daily');
select is(alerts.ladder('setup_incomplete'), '[{"to": ["manager"], "level": 1, "after_working_days": 2}]'::jsonb,
          'setup_incomplete: their manager after 2 more working days');

-- ---------------------------------------------------------------- L-1: who is a joiner
-- An active person joining on the next working day is a joiner: steps, checklist, the manager's
-- message and the welcome; and joiner_not_signed_in once day one has passed.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select 'f2000000-0000-4000-8000-000000000027', 'p1t20.activenew@kigantoglobal.test', 'Active Newcomer', 'Active N.', 'employee',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', 'active', work.add_working_days(work.local_date(now()), 1)
from public.departments d where d.code = 'social_media';
select is((select (select count(*) from public.person_setup_steps where person_id = p.id) > 0
                  and (select count(*) from public.employee_onboarding_items where person_id = p.id) > 0
                  and p.welcome_sent_at is not null
                  and exists (select 1 from public.notifications n where n.kind = 'new_joiner' and n.title like 'Active N.%')
           from public.people p where p.id = 'f2000000-0000-4000-8000-000000000027'),
          true, 'L-1: active but joining later is a joiner (steps, checklist, new_joiner, welcome)');
select is((select count(*)::int from alerts.rule_joiner_not_signed_in(
             (work.add_working_days(work.add_working_days(work.local_date(now()), 1), 2, 'f2000000-0000-4000-8000-000000000027') + time '10:00') at time zone 'Asia/Kolkata')
           where record_id = 'f2000000-0000-4000-8000-000000000027'), 1,
          'L-1: and raises joiner_not_signed_in when they have not signed in two working days after day one');
-- An onboarding joiner of a role whose profile has an empty checklist still gets the welcome and the alert.
update public.role_profiles set joiner_items = '[]' where role = 'sales_ops';
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, joined_on)
select 'f2000000-0000-4000-8000-000000000028', 'p1t20.nolist@kigantoglobal.test', 'No List', 'No L.', 'sales_ops',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000005', work.local_date(now()) - 10
from public.departments d where d.code = 'sales';
select is((select count(*)::int from public.employee_onboarding_items where person_id = 'f2000000-0000-4000-8000-000000000028'), 0,
          'L-1: the profile''s checklist is empty, so the joiner has none');
select is((select count(*)::int from public.notifications where recipient_id = 'f2000000-0000-4000-8000-000000000028' and kind = 'welcome'), 1,
          'L-1: they still get the welcome');
select is((select count(*)::int from alerts.rule_joiner_not_signed_in(now()) where record_id = 'f2000000-0000-4000-8000-000000000028'), 1,
          'L-1: and joiner_not_signed_in');

-- ---------------------------------------------------------------- the reminder also reaches who never signed in
-- (user decision, 27 Dec 2026; SEC-I1 left them out). They have no bell yet, so it goes by email: imports/golive.test.sql.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select 'f2000000-0000-4000-8000-000000000025', 'p1t20.never@kigantoglobal.test', 'Never Signed', 'employee',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', 'active', work.local_date(now()) - 30, now() - interval '20 days'
from public.departments d where d.code = 'social_media';
select private.send_update_reminders((work.local_date(now()) + time '18:30') at time zone 'Asia/Kolkata');
select is((select count(*)::int from public.notifications where recipient_id = 'f2000000-0000-4000-8000-000000000025' and kind = 'daily_update_reminder'),
          work.daily_update_owed(work.local_date(now()), 'f2000000-0000-4000-8000-000000000025')::int, 'the reminder goes to someone who has never signed in too (on a day they owe an update)');
select ok((select count(*) from public.notifications n join public.people p on p.id = n.recipient_id
           where n.kind = 'daily_update_reminder' and p.auth_user_id is not null) > 0
          or not work.daily_update_owed(work.local_date(now()), 'a0000000-0000-4000-8000-000000000010'),
          'people who have signed in still get theirs (on a day they owe an update)');

select * from finish();
rollback;
