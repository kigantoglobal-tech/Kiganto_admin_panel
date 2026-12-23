-- QA (independent) probes for P1-T04p (02c_rls_perf): reach paths that 90_perf's fixtures do not use.
-- QA mutation testing found four one-change mutants of 02c that pass 90_perf and the whole suite. Each probe
-- below fails under one of them and passes on 02c and on the code before it (88a45d5):
--   M03 tasks_select without assigned_by: the assigner, with no other route, no longer sees the task;
--   M23 projects_select without the unit branch: a unit head no longer sees a project with no department;
--   M26 department_ids counts a delegation that has not started yet;
--   M28 unit_ids counts a delegation from a unit head who no longer has access (exit_on passed).
-- Each refusal has a control that grants the same row by the same path, so no probe passes by being empty.
-- Fictional data only (G-13), inserted as postgres in this rolled-back transaction.
begin;
select plan(14);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- ids(person, sql): the sorted ids a statement returns, read as that person (RLS applies).
create function pg_temp.ids(p uuid, q text) returns uuid[] language plpgsql as $$
declare r uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, '{}');
end $$;
-- as_postgres(person, sql): a helper value with that person's claims, read as postgres.
create function pg_temp.as_postgres(p uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute q into r;
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql as $$ select id from public.business_units where code = c $$;

-- People: two delegates of the social media Team Lead (one delegation running, one starting tomorrow),
-- an AI studio head whose exit_on has passed (status still active), and that head's delegate.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                           employment_status, exit_on, auth_user_id)
select v.id::uuid, v.email, v.name, v.name, v.role::public.app_role, pg_temp.unit(v.u), pg_temp.dept(v.d),
       v.mgr::uuid, 'active', v.exit_on, v.id::uuid
from (values
  ('c4b00000-0000-4000-8000-000000000001', 'qa4p.future@kigantoglobal.test', 'Qa4p future delegate', 'employee',
   'agency', 'seo', 'a0000000-0000-4000-8000-000000000005', null::date),
  ('c4b00000-0000-4000-8000-000000000002', 'qa4p.running@kigantoglobal.test', 'Qa4p running delegate', 'employee',
   'agency', 'seo', 'a0000000-0000-4000-8000-000000000005', null),
  ('c4b00000-0000-4000-8000-000000000003', 'qa4p.exhead@kigantoglobal.test', 'Qa4p exited unit head', 'digital_marketing_head',
   'ai_studio', 'ai', 'a0000000-0000-4000-8000-000000000002', pg_temp.today() - 1),
  ('c4b00000-0000-4000-8000-000000000004', 'qa4p.unitdel@kigantoglobal.test', 'Qa4p head delegate', 'employee',
   'shared', 'account_management', 'a0000000-0000-4000-8000-000000000005', null)
) v (id, email, name, role, u, d, mgr, exit_on);
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000004' where code = 'tech';
update public.business_units set head_person_id = 'c4b00000-0000-4000-8000-000000000003' where code = 'ai_studio';
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('a0000000-0000-4000-8000-000000000009', 'c4b00000-0000-4000-8000-000000000001', pg_temp.today() + 1, pg_temp.today() + 4, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000009', 'c4b00000-0000-4000-8000-000000000002', pg_temp.today() - 1, pg_temp.today() + 1, '{approvals}'),
  ('c4b00000-0000-4000-8000-000000000003', 'c4b00000-0000-4000-8000-000000000004', pg_temp.today() - 1, pg_temp.today() + 1, '{approvals}');

-- Tasks: QA4P-1 in tech, Founder to Founder, assigned by Finance (Finance's only route is assigned_by);
-- QA4P-2 in social media, Founder to Founder (the Team Lead's department).
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at) values
  ('c4b10000-0000-4000-8000-000000000001', 'QA4P-1', 'Qa4p assigner-only task', pg_temp.dept('tech'),
   'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000001', now() + interval '3 days'),
  ('c4b10000-0000-4000-8000-000000000002', 'QA4P-2', 'Qa4p social media task', pg_temp.dept('social_media'),
   'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '3 days');
-- Projects with a unit and no department, brand or team: QA4P-P1 in tech (head: the OH), QA4P-P2 in AI studio.
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id) values
  ('c4b20000-0000-4000-8000-000000000001', 'QA4P-P1', null, pg_temp.unit('tech'), null, 'Qa4p tech tool', 'internal',
   'a0000000-0000-4000-8000-000000000001'),
  ('c4b20000-0000-4000-8000-000000000002', 'QA4P-P2', null, pg_temp.unit('ai_studio'), null, 'Qa4p ai tool', 'internal',
   'a0000000-0000-4000-8000-000000000001');

-- ---- M03: the assigner --------------------------------------------------------------------------------
select is(pg_temp.ids('a0000000-0000-4000-8000-000000000013', 'select array_agg(id order by id) from public.tasks where key = ''QA4P-1'''),
  '{c4b10000-0000-4000-8000-000000000001}'::uuid[],
  'M03: Finance sees the task it assigned (assigned_by is its only route)');
select is(pg_temp.ids('a0000000-0000-4000-8000-000000000012', 'select array_agg(id order by id) from public.tasks where key = ''QA4P-1'''),
  '{}'::uuid[],
  'M03 control: Talent, with no route, does not see it');
select is(pg_temp.as_postgres('a0000000-0000-4000-8000-000000000013', 'select public.can_see_record(''task'', ''c4b10000-0000-4000-8000-000000000001'')::text'),
  'true', 'M03: can_see_record agrees for the assigner');

-- ---- M23: a unit head and a project with no department ----------------------------------------------------
select is(pg_temp.ids('a0000000-0000-4000-8000-000000000004', 'select array_agg(id order by id) from public.projects where code = ''QA4P-P1'''),
  '{c4b20000-0000-4000-8000-000000000001}'::uuid[],
  'M23: the Operations Head, head of tech, sees the tech project that has no department');
select is(pg_temp.ids('a0000000-0000-4000-8000-000000000010', 'select array_agg(id order by id) from public.projects where code = ''QA4P-P1'''),
  '{}'::uuid[],
  'M23 control: the Employee does not see it');

-- ---- M26: a Team Lead delegation that starts tomorrow ------------------------------------------------------
select is(pg_temp.as_postgres('c4b00000-0000-4000-8000-000000000001', 'select (private.department_ids(false))::text'),
  '{}', 'M26: department_ids(false) of the delegate whose delegation starts tomorrow is empty');
select is(pg_temp.ids('c4b00000-0000-4000-8000-000000000001', 'select array_agg(id order by id) from public.tasks where key like ''QA4P-%'''),
  '{}'::uuid[],
  'M26: that delegate sees no social media task yet');
select is(pg_temp.as_postgres('c4b00000-0000-4000-8000-000000000002', 'select (private.department_ids(false))::text'),
  '{' || pg_temp.dept('social_media') || '}', 'M26 control: the running delegate has the social media department');
select is(pg_temp.ids('c4b00000-0000-4000-8000-000000000002', 'select array_agg(id order by id) from public.tasks where key like ''QA4P-%'''),
  '{c4b10000-0000-4000-8000-000000000002}'::uuid[],
  'M26 control: the running delegate sees the social media task');

-- ---- M28: a delegation from a unit head whose exit_on has passed -------------------------------------------
select is(pg_temp.as_postgres('c4b00000-0000-4000-8000-000000000004', 'select (private.unit_ids(false))::text'),
  '{}', 'M28: unit_ids(false) of the exited head''s delegate is empty');
select is(pg_temp.ids('c4b00000-0000-4000-8000-000000000004', 'select array_agg(id order by id) from public.projects where code like ''QA4P-%'''),
  '{}'::uuid[],
  'M28: that delegate sees no AI studio project');
update public.people set exit_on = null where id = 'c4b00000-0000-4000-8000-000000000003';
select is(pg_temp.as_postgres('c4b00000-0000-4000-8000-000000000004', 'select (private.unit_ids(false))::text'),
  '{' || pg_temp.unit('ai_studio') || '}', 'M28 control: with the head''s access back, the delegate has the AI studio unit');
select is(pg_temp.ids('c4b00000-0000-4000-8000-000000000004', 'select array_agg(id order by id) from public.projects where code like ''QA4P-%'''),
  '{c4b20000-0000-4000-8000-000000000002}'::uuid[],
  'M28 control: and sees the AI studio project');

-- Signed out, none of the probe rows.
select is(pg_temp.ids('0f000000-0000-4000-8000-0000000000ff',
  'select array_agg(id order by id) from (select id from public.tasks where key like ''QA4P-%'' union all select id from public.projects where code like ''QA4P-%'') x'),
  '{}'::uuid[], 'signed in without a person: none of the probe rows');

select * from finish();
rollback;
