-- P4-T01 round 2 (review M-1, M-2, L-1, L-2, L-3, L-5, L-6, L-9): a past period is judged by how things stood then.
-- Each test changes something the way people do, with the triggers on, so the audit log records the change today,
-- long after the period; then the same week is worked out again. The change is undone after each test.
--
-- The week is Mon 3 to Sun 9 March 2025, times IST. Fixtures are fictional and rolled back.
begin;
select plan(72);

create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t01l:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
-- 'numerator/denominator complete' of one subject; p_change is run first and undone.
create function pg_temp.later(p_change text, p_code text, p_subject text default 'company', p_from date default '2025-03-03', p_to date default '2025-03-09')
  returns text language plpgsql as $$
declare
  v text;
begin
  begin
    if p_change is not null then
      execute p_change;
    end if;
    execute format($q$
      select coalesce(max(coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-')
             || case when r.data_complete then ' complete' else ' incomplete' end), 'no row')
      from kpi.%I($1, $2) r
      where r.subject_type = split_part($3, ':', 1)
        and case r.subject_type when 'company' then true
              when 'unit' then r.subject_id = pg_temp.unit(split_part($3, ':', 2))
              when 'department' then r.subject_id = pg_temp.dept(split_part($3, ':', 2)) else r.subject_id::text = split_part($3, ':', 2) end $q$, kpi.function_of(p_code))
      into v using p_from, p_to, p_subject;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
create function pg_temp.now_is(p_code text, p_subject text default 'company') returns text language sql as $$ select pg_temp.later(null, p_code, p_subject) $$;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;
update public.departments set created_at = pg_temp.at('01-01 09:00'), lead_person_id = null;
update public.access_grants set created_at = pg_temp.at('01-01 09:00');
-- This file is about who oversaw what then: an Operations Head with Studio and Tech by grant, so without the four units of the
-- role (Q-35), which hold every one of these records (they are counted in 02_management_kpis and rls/92_operations_head_units).
create or replace function private.works_for_clients(p_unit_code text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$ select false $$;
update public.brands set status = 'paused';
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status, joined_on, working_days, created_at)
select pg_temp.i(c), 'p4t01l.' || c || '@kigantoglobal.test', 'Kpi ' || c, r::public.app_role, pg_temp.unit(u), pg_temp.dept(d), 'active', '2024-01-01', w::int[], pg_temp.at('01-01 09:00')
from (values ('lsocial', 'team_lead', 'agency', 'social_media', '{1,2,3,4,5,6}'), ('lads', 'team_lead', 'agency', 'performance_ads', '{1,2,3,4,5,6}'),
             ('lstudio', 'team_lead', 'studio', 'studio', '{1,2,3,4,5,6}'), ('new', 'team_lead', 'agency', 'seo', '{1,2,3,4,5,6}'),
             ('editor', 'employee', 'agency', 'social_media', '{1,2,3,4,5}')) v(c, r, u, d, w);
-- Everybody here has used the panel from the start: nothing is owed before a person first signed in (43_first_days).
update public.people set first_sign_in_at = created_at where first_sign_in_at is null;
-- Social, Ads and Studio have a lead; SEO has none.
update public.departments set lead_person_id = pg_temp.i('lsocial') where code = 'social_media';
update public.departments set lead_person_id = pg_temp.i('lads') where code = 'performance_ads';
update public.departments set lead_person_id = pg_temp.i('lstudio') where code = 'studio';
insert into public.department_summaries (id, department_id, week_start, submitted_by, submitted_at, is_late, created_at)
values (pg_temp.i('S1'), pg_temp.dept('social_media'), '2025-03-03', pg_temp.i('lsocial'), pg_temp.at('03-03 10:00'), false, pg_temp.at('03-03 10:00'));

insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, health, created_at)
values (pg_temp.i('P'), 'KPIL-1', 'Kpi project', 'campaign', pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.i('lads'), 'active', 'green', pg_temp.at('02-01 10:00')),
       (pg_temp.i('PX'), 'KPIL-2', 'Kpi cancelled project', 'campaign', pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.i('lads'), 'cancelled', 'green', pg_temp.at('02-01 10:00'));
insert into public.milestones (id, project_id, name, due_on, status, accepted_at, created_at) values
  (pg_temp.i('M1'), pg_temp.i('P'), 'Missed', '2025-03-04', 'planned', null, pg_temp.at('02-01 10:00')),
  (pg_temp.i('M2'), pg_temp.i('P'), 'Kept', '2025-03-05', 'accepted', pg_temp.at('03-05 10:00'), pg_temp.at('02-01 10:00')),
  (pg_temp.i('M3'), pg_temp.i('PX'), 'Of a cancelled project', '2025-03-05', 'planned', null, pg_temp.at('02-01 10:00'));
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, source, due_at, created_at)
select pg_temp.i(c), 'KPIL-' || c, 'Kpi ' || c, pg_temp.dept(d), pg_temp.i('lsocial'), pg_temp.i('editor'), s::public.task_status, o::public.task_source, pg_temp.at(due), pg_temp.at('02-20 10:00')
from (values ('T1', 'social_media', 'in_progress', 'manual', '03-04 18:30'), ('T2', 'social_media', 'assigned', 'manual', '03-05 18:30'),
             ('T3', 'social_media', 'blocked', 'manual', '03-06 18:30'), ('TD', 'management', 'assigned', 'decision', '03-07 18:30'),
             ('TI', 'studio', 'assigned', 'improvement', '03-07 18:30')) v(c, d, s, o, due);
insert into public.decisions (id, title, decider_id, required_by, status, created_at)
values (pg_temp.i('D'), 'Kpi decision', 'a0000000-0000-4000-8000-000000000002', '2025-03-06', 'open', pg_temp.at('02-20 10:00'));
insert into public.handoffs (id, from_department_id, to_department_id, due_on, status, created_at)
values (pg_temp.i('H'), pg_temp.dept('social_media'), pg_temp.dept('studio'), '2025-03-06', 'requested', pg_temp.at('02-20 10:00'));
insert into public.handoffs (id, from_department_id, to_department_id, due_on, status, accepted_at, created_at)
values (pg_temp.i('H2'), pg_temp.dept('social_media'), pg_temp.dept('performance_ads'), '2025-03-06', 'accepted', pg_temp.at('03-05 10:00'), pg_temp.at('02-20 10:00'));
insert into public.threads (id, record_type, record_id, page_key, record_label, type, status, assignee_id, created_at, resolved_at) values
  (pg_temp.i('E1'), 'project', pg_temp.i('P'), 'projects', 'Kpi', 'escalation', 'open', pg_temp.i('lsocial'), pg_temp.at('03-04 10:00'), null),
  (pg_temp.i('E2'), 'project', pg_temp.i('P'), 'projects', 'Kpi', 'escalation', 'resolved', pg_temp.i('lsocial'), pg_temp.at('03-05 10:00'), pg_temp.at('03-05 12:00')),
  -- Friday 16:30, to someone who works on Saturdays: due Saturday 8 March 11:30
  (pg_temp.i('E4'), 'project', pg_temp.i('P'), 'projects', 'Kpi', 'escalation', 'open', pg_temp.i('lsocial'), pg_temp.at('03-07 16:30'), null),
  -- Friday 16:30, to someone who works Monday to Friday: due Monday 10 March 11:30, not Saturday
  (pg_temp.i('E3'), 'project', pg_temp.i('P'), 'projects', 'Kpi', 'escalation', 'open', pg_temp.i('editor'), pg_temp.at('03-07 16:30'), null);
insert into public.brands (id, slug, name, kind, status, health, health_updated_at, account_manager_id, created_at)
values (pg_temp.i('B'), 'kpil-b', 'Kpi brand', 'client', 'active', 'green', pg_temp.at('03-07 10:00'), 'a0000000-0000-4000-8000-000000000008', pg_temp.at('01-01 10:00'));
insert into public.client_issues (id, brand_id, raised_on, summary, department_id, due_at, status, resolved_at, created_at) values
  (pg_temp.i('I1'), pg_temp.i('B'), pg_temp.at('03-03 10:00'), 'Fictional', pg_temp.dept('seo'), pg_temp.at('03-04 12:00'), 'open', null, pg_temp.at('03-03 10:00')),
  (pg_temp.i('I2'), pg_temp.i('B'), pg_temp.at('03-03 10:00'), 'Fictional', pg_temp.dept('seo'), pg_temp.at('03-04 12:00'), 'resolved', pg_temp.at('03-04 10:00'), pg_temp.at('03-03 10:00'));
insert into public.blockers (id, task_id, status, severity, created_at, resolved_at) values
  (pg_temp.i('B1'), pg_temp.i('T1'), 'open', 'high', pg_temp.at('03-01 10:00'), null),
  (pg_temp.i('B2'), pg_temp.i('T1'), 'resolved', 'high', pg_temp.at('03-01 10:00'), pg_temp.at('03-04 10:00'));
-- B3 is Tech's through its project, B4 Social media's through the person who raised it.
insert into public.blockers (id, project_id, raised_by, status, severity, created_at) values
  (pg_temp.i('B3'), pg_temp.i('P'), pg_temp.i('editor'), 'open', 'low', pg_temp.at('03-01 10:00')),
  (pg_temp.i('B4'), null, pg_temp.i('editor'), 'open', 'low', pg_temp.at('03-01 10:00'));
insert into public.reviews (id, record_type, record_id, round, reviewer_id, decision, decided_at, created_at)
values (pg_temp.i('R1'), 'task', pg_temp.i('T1'), 1, pg_temp.i('lsocial'), 'approved', pg_temp.at('03-05 10:00'), pg_temp.at('03-05 10:00')),
       (pg_temp.i('R2'), 'content_item', pg_temp.i('C1'), 1, pg_temp.i('lsocial'), 'approved', pg_temp.at('03-05 10:00'), pg_temp.at('03-05 10:00'));
insert into public.reviews (id, record_type, record_id, round, reviewer_id, decision, kind, decided_at, created_at)
values (pg_temp.i('R3'), 'ad_creative', pg_temp.i('AD'), 1, pg_temp.i('lsocial'), 'rejected', 'client', pg_temp.at('03-05 10:00'), pg_temp.at('03-05 10:00'));
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, created_at)
values (pg_temp.i('C1'), pg_temp.i('B'), 'post', 'Kpi post', pg_temp.at('03-10 10:00'), pg_temp.i('editor'), pg_temp.at('03-01 10:00'));
insert into public.contracts (id, brand_id, pricing_model, status, start_on, created_at) values
  (pg_temp.i('K'), pg_temp.i('B'), 'retainer', 'active', '2025-01-01', pg_temp.at('01-01 10:00')),
  (pg_temp.i('K2'), pg_temp.i('B'), 'retainer', 'active', '2025-01-01', pg_temp.at('01-01 10:00'));
insert into public.contract_services (id, contract_id, service_id, created_at)
select pg_temp.i('KS' || k), pg_temp.i(k), (select id from public.services where code = 'social_media'), pg_temp.at('01-01 10:00') from unnest('{K,K2}'::text[]) k;
insert into public.sows (id, brand_id, contract_id, status, signed_on, created_at)
values (pg_temp.i('W'), pg_temp.i('B'), pg_temp.i('K'), 'signed', '2025-01-05', pg_temp.at('01-05 10:00'));
insert into public.sow_items (id, sow_id, service_id, deliverable, goal_metric, created_at)
values (pg_temp.i('L'), pg_temp.i('W'), (select id from public.services where code = 'social_media'), 'Fictional', 'Reach', pg_temp.at('01-05 10:00'));
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, sent_at, summary, created_at)
values (pg_temp.i('RP'), pg_temp.i('B'), 'monthly', 'all', '2025-02-01', '2025-02-28', pg_temp.at('03-05 18:30'), pg_temp.at('03-05 12:00'), 'Fine', pg_temp.at('03-01 10:00')),
       (pg_temp.i('RP2'), pg_temp.i('B'), 'weekly', 'ads', '2025-02-24', '2025-03-02', pg_temp.at('03-05 18:30'), null, null, pg_temp.at('03-01 10:00'));
-- A repair by hand (as the owner) does not move updated_at.
update public.tasks set updated_at = pg_temp.at('02-20 10:00') where key like 'KPIL-%';
update public.blockers set updated_at = pg_temp.at('03-04 10:00');
set local session_replication_role = origin;

-- An audit row of the past: how a row stood before a change made at p_at.
create function pg_temp.change_at(p_table text, p_id uuid, p_at timestamptz, p_before jsonb) returns text language plpgsql as $$
begin
  execute 'set local session_replication_role = replica';
  execute format('insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %L, t.id, $1, to_jsonb(t) || $2, to_jsonb(t) from public.%I t where t.id = $3', p_table, p_table)
    using p_at, p_before, p_id;
  execute 'set local session_replication_role = origin';
  return 'done';
end $$;

-- =====================================================================================================
-- M-1: OPS-04, tasks past due
-- =====================================================================================================
select is(array[pg_temp.now_is('OPS-04'), pg_temp.now_is('OPS-04', 'department:social_media')], '{5/- complete,3/- complete}'::text[], 'OPS-04: 5 past due at the end of the week, 3 of Social media');
select is(pg_temp.later($$update public.tasks set due_at = '2027-01-31 18:30+05:30' where department_id = pg_temp.dept('social_media') and key like 'KPIL-%'$$, 'OPS-04', 'department:social_media'),
  '3/- complete', 'M-1: the Team Lead moves the three dates: the week still had 3');
select is(pg_temp.later($$update public.tasks set status = 'cancelled', cancelled_reason = 'Fictional' where key like 'KPIL-%'$$, 'OPS-04'), '5/- complete', 'cancelled afterwards: they were past due');
select is(pg_temp.later($$update public.tasks set department_id = pg_temp.dept('seo') where id = pg_temp.i('T1')$$, 'OPS-04', 'department:social_media'), '3/- complete', 'moved to another department afterwards: it was Social media''s');
select is(pg_temp.later($$update public.tasks set status = 'approved', approved_at = pg_temp.at('03-08 10:00') where id = pg_temp.i('T1')$$, 'OPS-04'), '4/- complete', 'but an approval of that week, recorded late, counts');
select is(pg_temp.later($$select pg_temp.change_at('tasks', pg_temp.i('T1'), pg_temp.at('03-08 10:00'), '{"due_at": "2025-03-20T18:30:00+05:30"}')$$, 'OPS-04'), '5/- complete', 'a date moved before the week ended is the date of the week');

-- =====================================================================================================
-- M-2: weekly summaries. Social in time, Ads and Studio nothing: 1 of 3
-- =====================================================================================================
select is(array[pg_temp.now_is('FND-07'), pg_temp.now_is('BH-02'), pg_temp.now_is('OPS-05')], array_fill('1/3 complete'::text, array[3]), 'FND-07, BH-02 and OPS-05: 1 of 3');
create function pg_temp.three(p_change text) returns text[] language sql as $$
  select array[pg_temp.later(p_change, 'FND-07'), pg_temp.later(p_change, 'BH-02'), pg_temp.later(p_change, 'OPS-05')] $$;
select is(pg_temp.three($$update public.departments set lead_person_id = pg_temp.i('new') where code = 'seo'$$), array_fill('1/3 complete'::text, array[3]),
  'M-2: SEO gets a Team Lead today: it owed nothing then');
select is(pg_temp.three($$set local session_replication_role = replica; update public.departments set lead_person_id = pg_temp.i('new') where code = 'seo';
    select pg_temp.change_at('departments', pg_temp.dept('seo'), pg_temp.at('03-03 12:00'), '{"lead_person_id": null}')$$), array_fill('1/3 complete'::text, array[3]),
  'nor when the lead came that Monday, after 11:00');
select is(pg_temp.three($$set local session_replication_role = replica; update public.departments set lead_person_id = pg_temp.i('new') where code = 'seo';
    select pg_temp.change_at('departments', pg_temp.dept('seo'), pg_temp.at('03-03 10:00'), '{"lead_person_id": null}')$$), array_fill('1/4 complete'::text, array[3]),
  'but before 11:00: then SEO owed one');
select is(pg_temp.three($$update public.people set employment_status = 'exited', exit_on = '2025-03-12' where id = pg_temp.i('lstudio')$$), array_fill('1/3 complete'::text, array[3]),
  'a lead who sent nothing leaves the week after: still 1 of 3');
select is(pg_temp.three($$update public.departments set lead_person_id = pg_temp.i('lads') where code = 'social_media'$$), array_fill('1/3 complete'::text, array[3]),
  'another lead takes over Social media: the summary stays with the one who sent it');
select is(pg_temp.three($$update public.departments set lead_person_id = null where code = 'social_media'; update public.people set role = 'operations_head' where id = pg_temp.i('lsocial')$$),
  array_fill('1/3 complete'::text, array[3]), 'the lead who was in time is promoted, with no successor: still 1 of 3');
select is(pg_temp.three($$update public.departments set active = false where code = 'studio'$$), array_fill('1/3 complete'::text, array[3]), 'a department closed afterwards: it owed one');

-- =====================================================================================================
-- L-1: a date moved after it had passed does not remove the miss
-- =====================================================================================================
select is(array[pg_temp.now_is('FND-02'), pg_temp.now_is('BH-01', 'unit:tech')], '{1/2 complete,1/2 complete}'::text[], 'milestones: 1 of 2; the one of a cancelled project is not counted (L-9)');
select is(pg_temp.later($$update public.milestones set due_on = '2025-03-29' where id = pg_temp.i('M1')$$, 'FND-02'), '1/2 complete', 'L-1: the missed milestone gets a new date: still missed');
select is(pg_temp.later($$update public.milestones set due_on = '2025-03-29' where id = pg_temp.i('M1')$$, 'FND-02', 'company', '2025-03-24', '2025-03-30'), '0/0 complete', 'and it counts once, not again on the new date');
select is(pg_temp.later($$update public.milestones set due_on = '2025-03-20' where id = pg_temp.i('M1'); update public.milestones set due_on = '2025-03-29' where id = pg_temp.i('M1')$$, 'FND-02'), '1/2 complete', 'moved twice: the first date it missed');
select is(pg_temp.later($$select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-04 12:00'), '{"due_on": "2025-02-26"}')$$, 'FND-02'), '1/1 complete', 'due 26 February and moved on 4 March: the miss is of that week, not of this one');
select is(pg_temp.later($$select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-04 12:00'), '{"due_on": "2025-02-26"}')$$, 'FND-02', 'company', '2025-02-24', '2025-03-02'), '0/1 complete', 'where it counts');
select is(pg_temp.later($$select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-04 12:00'), '{"due_on": "2025-03-20"}')$$, 'FND-02'), '1/2 complete', 'a date moved before it came is fine: the new one counts');
select is(pg_temp.later($$set local session_replication_role = replica; update public.milestones set due_on = '2025-03-20' where id = pg_temp.i('M1');
    select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-04 23:59'), '{"due_on": "2025-03-04"}')$$, 'FND-02'), '1/1 complete', 'also on the due day itself, up to midnight in India');
select is(pg_temp.later($$set local session_replication_role = replica; update public.milestones set due_on = '2025-03-20' where id = pg_temp.i('M1');
    select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-05 00:00'), '{"due_on": "2025-03-04"}')$$, 'FND-02'), '1/2 complete', 'not a minute later');
select is(pg_temp.later($$select pg_temp.change_at('milestones', pg_temp.i('M1'), pg_temp.at('03-04 12:00'), '{"due_on": "2025-01-05"}')$$, 'FND-02'), '1/2 complete', 'a first date from before the record was filed was a mistake, not a miss');
select is(pg_temp.later($$update public.milestones set status = 'cancelled' where id = pg_temp.i('M1')$$, 'FND-02'), '1/2 complete', 'a missed milestone cancelled afterwards: still missed');
select is(pg_temp.later($$update public.projects set status = 'cancelled' where id = pg_temp.i('P')$$, 'FND-02'), '1/2 complete', 'its project cancelled afterwards: the same');
select is(pg_temp.later($$update public.projects set unit_id = pg_temp.unit('studio') where id = pg_temp.i('P')$$, 'BH-01', 'unit:tech'), '1/2 complete', 'its project moved to another unit afterwards: the same');
select is(pg_temp.later($$update public.milestones set status = 'changes_requested', accepted_at = null where id = pg_temp.i('M2')$$, 'FND-02'), '1/2 complete', 'an acceptance taken back afterwards: it was accepted in time');
select is(array[pg_temp.later($$update public.tasks set due_at = '2027-01-31 18:30+05:30' where source in ('decision', 'improvement')$$, 'BH-06'),
                pg_temp.later($$update public.tasks set due_at = '2027-01-31 18:30+05:30' where source in ('decision', 'improvement')$$, 'OPS-06', 'company', '2025-03-01', '2025-03-31')],
  '{0/1 complete,0/1 complete}'::text[], 'BH-06 and OPS-06: a task moved after its due time: still missed');
select is(pg_temp.later($$update public.decisions set required_by = '2027-01-31' where id = pg_temp.i('D')$$, 'FND-06'), '0/1 complete', 'FND-06: a decision moved after the date it was needed');
select is(pg_temp.later($$update public.decisions set status = 'cancelled' where id = pg_temp.i('D')$$, 'FND-06'), '0/1 complete', 'FND-06: or cancelled then');
select is(array[pg_temp.later($$update public.handoffs set due_on = '2027-01-31' where id = pg_temp.i('H')$$, 'BH-03'), pg_temp.later($$update public.handoffs set due_on = '2027-01-31' where id = pg_temp.i('H')$$, 'OPS-02')],
  '{1/2 complete,1/2 complete}'::text[], 'BH-03 and OPS-02: 1 of 2, also when a handoff nobody had accepted is moved afterwards');
select is(pg_temp.now_is('BH-04'), '1/3 complete', 'BH-04: 1 of 3; the one for someone who does not work on Saturday is due on Monday the 10th (L-9)');
select is(pg_temp.later($$update public.threads set status = 'cancelled' where id = pg_temp.i('E1')$$, 'BH-04'), '1/3 complete', 'BH-04: an escalation cancelled after it was due');
select is(pg_temp.later($$update public.threads set status = 'reopened', resolved_at = null where id = pg_temp.i('E2')$$, 'BH-04'), '1/3 complete', 'BH-04: one resolved in time and reopened later');
select is(pg_temp.later($$update public.threads set assignee_id = pg_temp.i('editor') where id = pg_temp.i('E1')$$, 'BH-04'), '1/3 complete', 'BH-04: and one handed to somebody with another calendar');
select is(pg_temp.now_is('DMH-06', 'unit:agency'), '1/2 complete', 'DMH-06: 1 of 2');
select is(pg_temp.later($$update public.client_issues set due_at = '2027-01-31 12:00+05:30', status = 'open', resolved_at = null where id in (pg_temp.i('I1'), pg_temp.i('I2'))$$, 'DMH-06', 'unit:agency'),
  '1/2 complete', 'DMH-06: both reopened later with a new due time: the first round stands');
select is(pg_temp.later($$update public.client_issues set department_id = pg_temp.dept('studio') where id = pg_temp.i('I1')$$, 'DMH-06', 'unit:agency'), '1/2 complete', 'DMH-06: an issue given to another unit afterwards');
select is(array[pg_temp.now_is('OPS-03'), pg_temp.now_is('OPS-03', 'person:a0000000-0000-4000-8000-000000000004')], '{3/- complete,1/- complete}'::text[],
  'OPS-03: three open blockers at the end of the 9th, one of them in what the Operations Head oversees (Studio and Tech)');
select is(array[pg_temp.later($$update public.blockers set status = 'cancelled' where id = pg_temp.i('B1')$$, 'OPS-03'), pg_temp.later($$update public.blockers set status = 'open', resolved_at = null where id = pg_temp.i('B2')$$, 'OPS-03')],
  '{3/- complete,3/- complete}'::text[], 'OPS-03: cancelled or reopened later: the day stays');

-- =====================================================================================================
-- L-5: reviews belong to the unit of that day
-- =====================================================================================================
select is(pg_temp.now_is('FND-05', 'unit:agency'), '2/2 complete', 'FND-05: two reviews of the Agency');
select is(pg_temp.later($$update public.people set unit_id = pg_temp.unit('studio'), department_id = pg_temp.dept('studio') where id = pg_temp.i('editor')$$, 'FND-05', 'unit:agency'), '2/2 complete', 'L-5: the owner of a post moves to Studio: the review stays with the Agency');
select is(pg_temp.later($$update public.content_items set owner_id = pg_temp.i('lstudio') where id = pg_temp.i('C1')$$, 'FND-05', 'unit:agency'), '2/2 complete', 'or the post gets another owner');
select is(pg_temp.later($$update public.tasks set department_id = pg_temp.dept('studio') where id = pg_temp.i('T1')$$, 'DMH-05', 'department:social_media'), '1/1 complete', 'DMH-05: a task moved to another department afterwards');

-- =====================================================================================================
-- L-6: DMH-07 follows the contract, as DMH-01 does
-- =====================================================================================================
create function pg_temp.sow_lines(p_change text) returns text language sql as $$ select pg_temp.later(p_change, 'DMH-07', 'unit:agency', '2025-03-01', '2025-03-31') $$;
select is(pg_temp.sow_lines(null), '1/1 complete', 'DMH-07: one active line, shown');
select is(array[pg_temp.sow_lines($$update public.contracts set end_on = '2025-03-15' where id = pg_temp.i('K')$$), pg_temp.sow_lines($$update public.contracts set status = 'paused' where id = pg_temp.i('K')$$),
                pg_temp.sow_lines($$update public.contract_services set end_on = '2025-02-28' where contract_id in (pg_temp.i('K'), pg_temp.i('K2'))$$)],
  array_fill('0/0 complete'::text, array[3]), 'L-6: not when the contract''s end date has passed, it is paused, or the brand has no live Agency line');
-- P5: the night job marks a contract as ended before the KPIs of the day before are worked out.
select is(array[pg_temp.sow_lines($$update public.contracts set status = 'ended', end_on = '2025-03-31' where id = pg_temp.i('K')$$), pg_temp.sow_lines($$update public.contracts set status = 'ended', end_on = '2025-03-30' where id = pg_temp.i('K')$$),
                pg_temp.sow_lines($$update public.contracts set status = 'ended', end_on = '2025-03-31', paused_on = '2025-03-10' where id = pg_temp.i('K')$$)],
  '{1/1 complete,0/0 complete,0/0 complete}'::text[], 'DMH-07: a contract whose last day is the last of the month still counts for it; not one that ended the day before, or during a pause');

-- =====================================================================================================
-- L-2, L-3, L-9: people
-- =====================================================================================================
create function pg_temp.has_row(p_change text, p_person text, p_from date, p_to date) returns boolean language sql as $$
  select pg_temp.later(p_change, 'OPS-01', 'person:' || p_person, p_from, p_to) <> 'no row' $$;
select is(array[pg_temp.has_row($$update public.people set employment_status = 'exited', exit_on = '2025-03-05' where role = 'operations_head'$$, 'a0000000-0000-4000-8000-000000000004', '2025-03-03', '2025-03-09'),
                pg_temp.has_row($$update public.people set employment_status = 'exited', exit_on = '2025-03-05' where role = 'operations_head'$$, 'a0000000-0000-4000-8000-000000000004', '2025-03-10', '2025-03-16')],
  '{t,f}'::boolean[], 'L-2: someone who left on Wednesday keeps their row for that week, to its end; none for the next');
select is(array[pg_temp.has_row($$update public.people set role = 'operations_head', department_id = null where id = pg_temp.i('new')$$, pg_temp.i('new')::text, '2025-03-03', '2025-03-09'),
                pg_temp.has_row($$update public.people set role = 'employee', department_id = pg_temp.dept('studio') where role = 'operations_head'$$, 'a0000000-0000-4000-8000-000000000004', '2025-03-03', '2025-03-09')],
  '{f,t}'::boolean[], 'L-9: no row for a role taken later, and one for whoever held it then');
select is(pg_temp.later($$set local session_replication_role = replica; update public.people set working_days = '{}' where id = pg_temp.i('lsocial')$$, 'BH-04'), '-/- incomplete', 'L-3: someone who had no working days: those escalations are missing input, and the KPI does not fail');
select is(pg_temp.later($$set local session_replication_role = replica; update public.people set working_days = '{}' where id = pg_temp.i('editor')$$, 'BH-04'), '1/3 incomplete', 'L-3: and the others are still counted');

-- =====================================================================================================
-- Round 3 (re-check R-1, R-2 and the low points)
-- =====================================================================================================
create function pg_temp.reports(p_change text) returns text language sql as $$ select pg_temp.later(p_change, 'DMH-04', 'unit:agency', '2025-03-01', '2025-03-31') $$;
select is(pg_temp.reports(null), '1/2 complete', 'DMH-04: one report sent in time, one never');
select is(pg_temp.reports($$update public.client_reports set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('RP2')$$), '1/2 complete', 'R-1: the missed one gets a new due time: still missed');
select is(pg_temp.reports($$update public.client_reports set sent_at = pg_temp.at('03-05 18:30') where id = pg_temp.i('RP2')$$), '2/2 complete', 'one sent exactly on time, recorded late, counts');
select is(pg_temp.reports($$update public.client_reports set sent_at = null where id = pg_temp.i('RP')$$), '1/2 complete', 'one that was sent in time stays so');

create function pg_temp.ops(p_change text, p_code text) returns text language sql as $$ select pg_temp.later(p_change, p_code, 'person:a0000000-0000-4000-8000-000000000004') $$;
select is(pg_temp.ops($$update public.tasks set department_id = pg_temp.dept('studio') where id = pg_temp.i('T1')$$, 'OPS-03'), '1/- complete', 'R-2: the task with a blocker moves to Studio afterwards: it was Social media''s');
select is(pg_temp.ops($$update public.projects set unit_id = pg_temp.unit('agency'), department_id = pg_temp.dept('seo') where id = pg_temp.i('P')$$, 'OPS-03'), '1/- complete', 'R-2: the project with a blocker moves to the Agency: it was Tech''s');
select is(pg_temp.ops($$update public.people set unit_id = pg_temp.unit('studio'), department_id = pg_temp.dept('studio') where id = pg_temp.i('editor')$$, 'OPS-03'), '1/- complete', 'R-2: the person who raised one moves to Studio');
select is(pg_temp.later($$update public.people set working_days = '{1,2,3,4,5}' where id = pg_temp.i('lsocial')$$, 'BH-04'), '1/3 complete', 'R-2: the person asked stops working on Saturdays today: that Friday''s escalation was due on Saturday');
select is(pg_temp.later($$update public.people set working_days = '{}' where id = pg_temp.i('lsocial')$$, 'BH-04'), '1/3 complete', 'and one whose days are emptied today had them then');

create function pg_temp.moved(p_code text, p_subject text) returns text[] language sql as $$
  select array[pg_temp.now_is(p_code, p_subject), pg_temp.later($q$update public.departments set unit_id = pg_temp.unit('studio') where code = 'social_media'$q$, p_code, p_subject)] $$;
select is(array[pg_temp.moved('DMH-03', 'unit:agency'), pg_temp.moved('DMH-05', 'unit:agency'), pg_temp.moved('FND-05', 'unit:agency')],
  '{{1/1 complete,1/1 complete},{1/1 complete,1/1 complete},{2/2 complete,2/2 complete}}'::text[], 'a department that moves to another unit leaves its past where it was: DMH-03, DMH-05, FND-05; a client''s own review is not counted');
select is(array[pg_temp.moved('OPS-02', 'person:a0000000-0000-4000-8000-000000000004'), pg_temp.moved('OPS-04', 'person:a0000000-0000-4000-8000-000000000004')],
  '{{0/1 complete,0/1 complete},{1/- complete,1/- complete}}'::text[], 'the same for what the Operations Head oversees: OPS-02, OPS-04');
select is(pg_temp.later($$update public.departments set unit_id = pg_temp.unit('studio') where code = 'seo'$$, 'DMH-06', 'unit:agency'), '1/2 complete', 'and for client issues: DMH-06');

select is(pg_temp.later($$update public.client_issues set due_at = null where id = pg_temp.i('I1')$$, 'DMH-06', 'unit:agency'), '1/2 complete', 'DMH-06: a due time emptied after it had passed: one miss, counted once');
-- An issue that was solved in time on the 4th, reopened on the 11th and due again on the 12th (P2-T07 keeps the rounds).
create function pg_temp.rounds(p_from date, p_to date) returns text language sql as $$ select pg_temp.later($q$
  set local session_replication_role = replica;
  update public.client_issues set status = 'open', resolved_at = null, due_at = pg_temp.at('03-12 12:00'), reopened_at = pg_temp.at('03-11 10:00'),
    earlier_rounds = jsonb_build_array(jsonb_build_object('opened_at', raised_on, 'due_at', due_at, 'responded_at', resolved_at, 'resolved_at', resolved_at, 'status', status))
  where id = pg_temp.i('I2') $q$, 'DMH-06', 'unit:agency', p_from, p_to) $$;
select is(array[pg_temp.rounds('2025-03-03', '2025-03-09'), pg_temp.rounds('2025-03-10', '2025-03-16')], '{1/2 complete,0/1 complete}'::text[],
  'DMH-06: each round counts in its own week: solved in time in the first, missed in the second');
select is(pg_temp.later($$update public.client_issues set status = 'open' where id = pg_temp.i('I2')$$, 'DMH-06', 'unit:agency'), '1/2 complete', 'DMH-06: reopened today through the real triggers: the finished week stays');
select is(pg_temp.ops($$insert into public.access_grants (person_id, scope_type, scope_id, reason) values ('a0000000-0000-4000-8000-000000000004', 'unit', pg_temp.unit('agency'), 'Fictional')$$, 'OPS-04'),
  '1/- complete', 'a unit granted after the week does not count for it');

-- Subjects for P4-T03.
select is((select s.department_ids from unnest(kpi.each_lead('2025-03-03', '2025-03-09')) s where s.subject_id = pg_temp.i('lads')), array[pg_temp.dept('performance_ads')], 'each_lead: a Team Lead over the departments they led');
select is((select array_agg(s.subject_id) from unnest(kpi.department('seo')) s), array[pg_temp.dept('seo')], 'department: one department by its code');

-- The whole of it, through the engine: a second run a month of edits later writes the same rows.
select lives_ok($$select count(kpi.compute(r.code, '2025-03-05')) from kpi.registry_management() r where not r.snapshot$$, 'the week is written');
create temp table was on commit drop as
  select m.kpi_code, m.subject_type, m.subject_id, m.numerator, m.denominator, m.actual_value, m.data_complete, m.source_record_ids, m.breakdown
  from public.kpi_measurements m where m.period_start between '2025-03-01' and '2025-03-05';
update public.tasks set due_at = '2027-01-31 18:30+05:30' where key like 'KPIL-%';
update public.tasks set status = 'in_progress', department_id = pg_temp.dept('seo') where id = pg_temp.i('T3');  -- it was blocked, and Social media's
update public.milestones set due_on = '2027-01-31' where id = pg_temp.i('M1');
update public.handoffs set due_on = '2027-01-31' where id = pg_temp.i('H');
update public.decisions set required_by = '2027-01-31' where id = pg_temp.i('D');
update public.departments set lead_person_id = pg_temp.i('new') where code in ('seo', 'studio');
update public.blockers set status = 'cancelled' where id = pg_temp.i('B1');
do $$ begin perform kpi.compute(r.code, '2025-03-05') from kpi.registry_management() r where not r.snapshot; end $$;
select results_eq(
  $$ select m.kpi_code, m.subject_type, m.subject_id, m.numerator, m.denominator, m.actual_value, m.data_complete, m.source_record_ids, m.breakdown
     from public.kpi_measurements m where m.period_start between '2025-03-01' and '2025-03-05' order by 1, 2, 3 $$,
  $$ select * from pg_temp.was order by 1, 2, 3 $$, 'after all those edits together the same rows come out, for every KPI that is worked out again');

select * from finish();
rollback;
