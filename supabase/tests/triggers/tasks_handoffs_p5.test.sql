-- P5 tasks (20261227100000): editing and handing on a task, where a task came from, the one task of a handoff, role
-- profiles that two people edit, and the new day of a deferred decision.
begin;
select plan(44);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- A seeded person by number, and the fixtures of this file (n > 90).
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ((case when n > 90 then '44000000' else 'a0000000' end) || '-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.r(n int) returns uuid language sql immutable as $$
  select ('44100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dep(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
-- As that person, kept: the rows it touched or the text of a select, or the SQLSTATE.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
  cnt int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.people where id = pg_temp.p(n)), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then
      execute q into res;
    else
      execute q;
      get diagnostics cnt = row_count;
      res := cnt::text;
    end if;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(res, 'null');
end $$;

-- ---- Fixtures ---------------------------------------------------------------------------------------
-- 91 leads Studio, 92 works there, 93 has left Social media.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, exit_on, auth_user_id)
select pg_temp.p(v.n), v.mail, v.name, v.name, v.role::public.app_role, d.unit_id, d.id, pg_temp.p(v.boss), v.st::public.employment_status, v.gone, null
from (values (91, 'p5.studio.lead@kigantoglobal.test', 'P5 Studio lead', 'team_lead', 'studio', 4, 'active', null::date),
             (92, 'p5.studio.one@kigantoglobal.test', 'P5 Studio one', 'employee', 'studio', 91, 'active', null),
             (93, 'p5.gone@kigantoglobal.test', 'P5 gone', 'employee', 'social_media', 9, 'exited', private.today() - 3)) v(n, mail, name, role, dept, boss, st, gone)
join public.departments d on d.code = v.dept;
update public.people set auth_user_id = id where id in (pg_temp.p(91), pg_temp.p(92));
update public.departments set lead_person_id = pg_temp.p(91) where code = 'studio';

insert into public.tasks (id, key, title, department_id, unit_id, brand_id, assigned_by, assignee_id, reviewer_id, status, due_at, source, started_at)
select pg_temp.r(v.n), 'P5-' || v.n, 'P5 task ' || v.n, d.id, d.unit_id, v.brand::uuid, pg_temp.p(9), pg_temp.p(v.who), pg_temp.p(v.rev),
       v.st::public.task_status, now() + interval '3 days', v.src::public.task_source, v.begun
from (values (1, 'social_media', 'b0000000-0000-4000-8000-000000000001', 10, null::int, 'assigned', 'manual', null::timestamptz),
             (2, 'social_media', null, 10, 91, 'submitted', 'manual', now()),
             (3, 'social_media', null, 9, null, 'assigned', 'recurring', null),
             (4, 'social_media', null, 9, null, 'in_progress', 'recurring', now()),
             (5, 'social_media', null, 9, null, 'assigned', 'manual', null),
             (6, 'social_media', null, 10, null, 'assigned', 'recurring', null),
             (7, 'social_media', null, 10, null, 'closed', 'manual', now()),
             (8, 'studio', 'b0000000-0000-4000-8000-000000000003', 92, null, 'assigned', 'manual', null)) v(n, dept, brand, who, rev, st, src, begun)
join public.departments d on d.code = v.dept;

-- ---- A. Who sees which form -------------------------------------------------------------------------
create function pg_temp.rights(t int) returns text language sql as $$
  select string_agg(n || '=' || pg_temp.act(n, format('select public.task_edit_rights(%L)', pg_temp.r(t))), ' ' order by n)
  from unnest(array[1, 2, 8, 9, 10, 11, 14, 91]) n $$;
select is(pg_temp.rights(1), '1=all 2=all 8=all 9=all 10=none 11=none 14=none 91=none',
  'a client task: the Founder, the Business Head, its Account Manager and the Team Lead; not its assignee, HR, IT or another lead');
select is(pg_temp.rights(2), '1=all 2=all 8=none 9=all 10=none 11=none 14=none 91=details', 'a reviewer from another department: the details');
select is(pg_temp.rights(3), '1=all 2=all 8=none 9=hand_on 10=none 11=none 14=none 91=none', 'recurring work: its lead hands it on');
select is(pg_temp.rights(4) || pg_temp.rights(5) ~ '9=hand_on', false, 'not once they started it, and not a task they filed for themselves');
select is(pg_temp.act(10, format('select public.task_edit_rights(%L)', pg_temp.r(6))), 'none', 'an employee hands on no recurring task');
select is(pg_temp.act(2, format('select public.task_edit_rights(%L)', pg_temp.r(7))), 'none', 'a closed task is not edited');

select is(pg_temp.act(9, format('update public.tasks set title = ''New words'', due_at = due_at + interval ''1 day'', priority = ''high'', assignee_id = %L where id = %L', pg_temp.p(10), pg_temp.r(1))),
  '1', 'the Team Lead changes a task');
select is((select string_agg(kind, ',' order by kind) from public.task_events where task_id = pg_temp.r(1)), 'due_at,priority', 'and the history says so');
select is(pg_temp.act(10, format('update public.tasks set due_at = due_at + interval ''1 day'' where id = %L', pg_temp.r(1))), '42501', 'the assignee does not move the due date');
select is(pg_temp.act(91, format('update public.tasks set priority = ''high'' where id = %L', pg_temp.r(2))) || ' '
       || pg_temp.act(91, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(92), pg_temp.r(2))),
  '1 42501', 'details: the priority, not the person');
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(93), pg_temp.r(1))), '22023', 'nobody gives a task to somebody who left');
select is(pg_temp.act(9, format('insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at) select '''', ''x'', id, unit_id, public.current_person_id(), %L, now() from public.departments where code = ''social_media''', pg_temp.p(93))),
  '22023', 'nor files one for them');

-- Handing on
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L, due_at = due_at + interval ''1 day'' where id = %L', pg_temp.p(10), pg_temp.r(3))), '42501', 'handing on does not move the due date');
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L, status = ''acknowledged'' where id = %L', pg_temp.p(10), pg_temp.r(3))), '42501', 'nor the status');
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(10), pg_temp.r(4))), '42501', 'work that began is not handed on by its assignee');
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(10), pg_temp.r(5))), '42501', 'nor a task that is not recurring');
select is(pg_temp.act(10, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(9), pg_temp.r(6))), '42501', 'nor by an employee');
select is(pg_temp.act(9, format('update public.tasks set assignee_id = %L, reviewer_id = %L where id = %L', pg_temp.p(10), pg_temp.p(9), pg_temp.r(3))), '1', 'the lead hands on a recurring task and reviews it');
select is(
  pg_temp.act(10, format('select status from public.task_move(%L, ''in_progress'')', pg_temp.r(3))) || ' '
  || pg_temp.act(10, format('select status from public.task_move(%L, ''submitted'')', pg_temp.r(3))) || ' '
  || pg_temp.act(9, format('select status from public.task_move(%L, ''approved'')', pg_temp.r(3))),
  'in_progress submitted approved', 'and approves what the other person did');

select is(pg_temp.act(2, format('select public.task_assignee_lacks_client(%L)', pg_temp.r(8))) || ' ' || pg_temp.act(2, format('select public.task_assignee_lacks_client(%L)', pg_temp.r(1)))
       || ' ' || pg_temp.act(92, format('select public.task_assignee_lacks_client(%L)', pg_temp.r(8))),
  'true false false', 'whoever may change the task hears that its assignee cannot open the client; the assignee does not');

-- ---- B. Where a task came from ----------------------------------------------------------------------
insert into public.decisions (id, title, owner_id, decider_id, required_by, status, decision)
values (pg_temp.r(21), 'P5 decided', pg_temp.p(9), pg_temp.p(2), private.today(), 'decided', 'Yes'),
       (pg_temp.r(22), 'P5 open', pg_temp.p(9), pg_temp.p(2), private.today() + 3, 'open', null),
       (pg_temp.r(23), 'P5 deferred, the new day is over', pg_temp.p(9), pg_temp.p(2), private.today() - 1, 'deferred', null),
       (pg_temp.r(24), 'P5 deferred', pg_temp.p(9), pg_temp.p(2), private.today() + 1, 'deferred', null);
create function pg_temp.file(n int, src text, ref uuid) returns text language sql as $$
  select pg_temp.act(n, format('insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, source, source_ref)
    select '''', ''P5 filed'', id, unit_id, public.current_person_id(), %L, now() + interval ''1 day'', %L, %L from public.departments where code = ''social_media''', pg_temp.p(10), src, ref)) $$;
select is(pg_temp.file(9, 'decision', pg_temp.r(21)) || ' ' || pg_temp.file(2, 'decision', pg_temp.r(21)), '1 1', 'whoever raised a decision, and the Business Head, file its follow-up tasks');
select is(pg_temp.file(9, 'decision', pg_temp.r(22)), '42501', 'not of a decision that is still open');
select is(pg_temp.file(10, 'decision', pg_temp.r(21)), '42501', 'nor of one they do not read');
select is(pg_temp.file(9, 'decision', null) || ' ' || pg_temp.file(9, 'decision', gen_random_uuid()), '42501 42501', 'nor of none');
select is(pg_temp.file(10, 'improvement', null) || ' ' || pg_temp.file(9, 'improvement', pg_temp.r(21)), '1 42501', 'a process improvement names no record');
select is((select string_agg(s || '=' || pg_temp.file(9, s, null), ' ' order by s) from unnest(array['remark', 'alert', 'template', 'recurring', 'import']) s),
  'alert=42501 import=42501 recurring=42501 remark=42501 template=42501', 'every other source stays the system''s');
select is(pg_temp.act(9, format('update public.tasks set source = ''improvement'' where id = %L', pg_temp.r(1))), '42501', 'and the source never changes later');
select is(kpi.task_source_tracked('decision', private.today()) and kpi.task_source_tracked('improvement', private.today()), true, 'BH-06 and OPS-06 have something to count');
select is((select string_agg(right(dedupe_key, 2), ',') from alerts.rule_decision_overdue(now()) where record_id in (pg_temp.r(22), pg_temp.r(23), pg_temp.r(24))),
  '23', 'E: a deferred decision is overdue once its new day is over');

-- ---- C. Handoffs ------------------------------------------------------------------------------------
-- 31 and 32 for a client Studio does not work for; 33 declined; 34 asked by the Business Head.
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, decline_reason)
select pg_temp.r(v.n), pg_temp.dep('social_media'), pg_temp.dep('studio'), v.brand::uuid, pg_temp.p(v.by), private.today() + 5, v.st::public.handoff_status, v.why
from (values (31, 'b0000000-0000-4000-8000-000000000003', 9, 'requested', null), (32, 'b0000000-0000-4000-8000-000000000003', 9, 'requested', null),
             (33, null, 9, 'declined', 'Busy'), (34, null, 91, 'requested', null)) v(n, brand, by, st, why);
create function pg_temp.accept(n int, h int, who int, more text default '') returns text language sql as $$
  select pg_temp.act(n, format('select created::text from public.accept_handoff(%L, %L, ''2027-03-01 13:00+00'' %s)', pg_temp.r(h), pg_temp.p(who), more)) $$;
select is(pg_temp.accept(9, 31, 92) || ' ' || pg_temp.accept(92, 31, 92) || ' ' || pg_temp.accept(11, 31, 92) || ' ' || pg_temp.accept(14, 31, 92) || ' ' || pg_temp.accept(91, 34, 92),
  '42501 42501 42501 42501 42501', 'not whoever asked, an employee of the receiving side, HR or IT; and a lead does not accept what they asked for');
select is(pg_temp.accept(91, 31, 93) || ' ' || pg_temp.act(91, format('select created from public.accept_handoff(%L, null, now())', pg_temp.r(31)))
       || ' ' || pg_temp.act(91, format('select created from public.accept_handoff(%L, %L, null)', pg_temp.r(31), pg_temp.p(92))) || ' ' || pg_temp.accept(91, 33, 92),
  '22023 22023 22023 22023', 'not for somebody who left, for nobody, without a due time, or when it is closed');
select is((select count(*)::int from public.tasks where assigned_by = pg_temp.p(91)), 0, 'a refusal makes no task');
select is(pg_temp.accept(91, 31, 92, ', ''Film the snack box'', ''Three clips'''), 'true', 'the receiving lead accepts');
select is((select concat_ws(' | ', h.status, h.accepted_by = pg_temp.p(91), h.accepted_at is not null, t.title, t.description, t.status, t.brand_id = h.brand_id,
                            t.department_id = h.to_department_id, t.assignee_id = pg_temp.p(92), t.assigned_by = pg_temp.p(91), t.due_at at time zone 'UTC', t.key like 'KG-%', t.source)
           from public.handoffs h join public.tasks t on t.id = h.task_id where h.id = pg_temp.r(31)),
  'accepted | t | t | Film the snack box | Three clips | assigned | t | t | t | t | 2027-03-01 13:00:00 | t | manual',
  'one step: accepted, and the task has its client, department, words, person and due time');
select is(pg_temp.accept(91, 31, 92) || ' ' || pg_temp.accept(2, 31, 91) , 'false false', 'a second try, also by the Business Head, makes nothing');
select is((select count(*)::int from public.tasks where assigned_by in (pg_temp.p(91), pg_temp.p(2)) and brand_id = 'b0000000-0000-4000-8000-000000000003'), 1, 'one handoff, one task');
select is(pg_temp.act(91, format('update public.handoffs set status = ''accepted'' where id = %L', pg_temp.r(32))) || ' ' || pg_temp.accept(91, 32, 91),
  '1 true', 'accepted without a person, and the task made later');
select is((select t.title || ' ' || h.status || ' ' || (h.accepted_by = pg_temp.p(91))::text from public.handoffs h join public.tasks t on t.id = h.task_id where h.id = pg_temp.r(32)),
  'Handoff from Social media accepted true', 'it says who asked when nobody wrote a title');
select is(pg_temp.act(2, format('update public.handoffs set task_id = null where id = %L', pg_temp.r(31))), '42501', 'nobody takes the task off, so none is made twice');

-- ---- D. Role profiles -------------------------------------------------------------------------------
create function pg_temp.save(n int, seen text, new text) returns text language sql as $$
  select pg_temp.act(n, format('select (public.save_role_profile(''employee'', %s, %L) is not null)::text', seen, new)) $$;
create temp table seen as select to_jsonb(r) as v from public.role_profiles r where role = 'employee';
grant select on seen to authenticated;
select is(pg_temp.save(11, '(select v from seen)', '{"capacity_points_per_week": 31, "joiner_items": []}') || ' ' || pg_temp.save(2, '(select v from seen)', '{"joiner_items": [], "default_kpi_codes": ["EMP-01"]}'),
  'true false', 'HR saves the checklist; the Business Head with the old page does not save over it');
select is((select concat_ws(' ', capacity_points_per_week, joiner_items, default_kpi_codes = (select array(select jsonb_array_elements_text(v -> 'default_kpi_codes')) from seen)) from public.role_profiles where role = 'employee'),
  '31 [] t', 'nothing of the refused save is written');
select is(pg_temp.save(14, '(select v from seen)', '{"home_page": "home/personal"}') || ' ' || pg_temp.save(2, '(select v from seen)', '{"default_kpi_codes": ["EMP-02", "EMP-01"]}')
, 'true true', 'parts that nobody else changed are saved');
select is((select default_kpi_codes::text || home_page from public.role_profiles where role = 'employee'), '{EMP-02,EMP-01}home/personal', 'in their order');
select is(pg_temp.save(10, '(select v from seen)', '{"home_page": "home/personal"}') || ' ' || pg_temp.save(11, '(select to_jsonb(r) from public.role_profiles r where role = ''employee'')', '{"default_kpi_codes": []}')
       || ' ' || pg_temp.save(1, '(select v from seen)', '{"role": "hr"}'),
  '42501 42501 22023', 'an employee saves nothing, HR not the KPIs, and nobody the role');

select * from finish();
rollback;
