-- P4-T02: the 12 KPIs of HR and Talent. As 20_commercial_kpis: known values worked out by hand, missing input, and
-- edits made today that change no finished period. The tables of leave, HR requests, policies and hiring get their pages
-- with P4-T06 and P4-T07; here they are filled directly.
--
-- Everything happens in 2025: the week Mon 3 to Sun 9 March, the month March, the quarter January to March, IST. A cohort
-- of March is followed to 30 April. Office hours 09:30 to 18:30, Monday to Saturday. Fixtures are fictional and rolled back.
begin;
select plan(94);
-- This file is about the rules, not about today's defaults: it brings its own times, as if they had always been so
-- (without an entry in the audit log, where a KPI looks up what a setting was).
set local session_replication_role = replica;
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('leave_request_sla_working_hours', '18')) v(key, value) where s.key = v.key;
set local session_replication_role = origin;

-- ---- helpers -------------------------------------------------------------------------------------------
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t02p:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
-- The days of a KPI's period in the first quarter of 2025.
create function pg_temp.days(p_code text) returns daterange language sql stable as $$
  select case d.cadence when 'week' then '[2025-03-03,2025-03-09]' when 'month' then '[2025-03-01,2025-03-31]' else '[2025-01-01,2025-03-31]' end::daterange
  from public.kpi_definitions d where d.code = p_code $$;
-- One subject's row, as 'numerator/denominator value [records] complete or incomplete'. '-' is null.
-- p_subject: company, role:<role> (its only holder) or a person of the fixtures.
create function pg_temp.got(p_code text, p_subject text default 'company', p_days daterange default null) returns text language plpgsql as $$
declare
  v text;
  d daterange := coalesce(p_days, pg_temp.days(p_code));
begin
  execute format($q$
    select coalesce(max(coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-')
           || ' ' || coalesce(trim_scale(r.actual_value)::text, '-') || ' [' || cardinality(r.source_record_ids) || '] '
           || case when r.data_complete then 'complete' else 'incomplete' end), 'no row') || case when count(*) > 1 then ' x' || count(*) else '' end
    from kpi.%I($1, $2) r
    where case when $3 = 'company' then r.subject_type = 'company' and r.subject_id is null
               when $3 like 'role:%%' then r.subject_type = 'person' and r.subject_id = (select p.id from public.people p where p.role::text = split_part($3, ':', 2) order by p.created_at limit 1)
               else r.subject_type = 'person' and r.subject_id = pg_temp.i($3) end $q$, kpi.function_of(p_code))
    into v using lower(d), upper(d) - 1, p_subject;
  return v;
end $$;
create function pg_temp.split(p_code text, p_days daterange default null) returns text language plpgsql as $$
declare
  v text;
  d daterange := coalesce(p_days, pg_temp.days(p_code));
begin
  execute format($q$ select string_agg((e.x ->> 'by') || ':' || (e.x ->> 'key') || '=' || (e.x ->> 'num'), ', ' order by e.n) filter (where e.x ->> 'num' <> '0')
    from kpi.%I($1, $2) r cross join lateral jsonb_array_elements(r.breakdown) with ordinality e(x, n) where r.subject_type = 'company' $q$, kpi.function_of(p_code))
    into v using lower(d), upper(d) - 1;
  return v;
end $$;
-- Change rows the way the panel does, as the audit log would have it: who changed them is not the point here, so the
-- guards of the tables stay out of it. p_at: when.
create function pg_temp.edit(p_table text, p_set text, p_where text default 'true', p_at timestamptz default now()) returns text language plpgsql as $$
begin
  execute 'set local session_replication_role = replica';
  execute format('create temp table edited as select t.id, to_jsonb(t) as j from public.%I t where %s', p_table, p_where);
  execute format('update public.%I t set %s where t.id in (select e.id from edited e)', p_table, p_set);
  execute format('insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %L, t.id, $1, e.j, to_jsonb(t) from public.%I t join edited e on e.id = t.id', p_table, p_table) using p_at;
  execute 'drop table edited';
  execute 'set local session_replication_role = origin';
  return 'done';
end $$;
-- A KPI after a change, which is then undone. As fixtures: as if the data had always been like that.
-- p_subject 'why': the breakdown instead.
create function pg_temp.after(p_change text, p_code text, p_subject text default 'company') returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute p_change;
    execute 'set local session_replication_role = origin';
    v := case when p_subject = 'why' then coalesce(pg_temp.split(p_code), 'nothing') else pg_temp.got(p_code, p_subject) end;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
-- Every row of the 12 KPIs, as text; and which of them a change moves (undone again).
create function pg_temp.all_rows() returns table (code text, t text) language plpgsql as $$
begin
  for code in select r.code from kpi.registry_commercial_people() r where r.code ~ '^(HR|TAL)-' order by 1 loop
    execute format('select string_agg(r::text, ''|'' order by r.subject_type, r.subject_id) from kpi.%I($1, $2) r', kpi.function_of(code))
      into t using lower(pg_temp.days(code)), upper(pg_temp.days(code)) - 1;
    return next;
  end loop;
end $$;
create function pg_temp.moved(p_change text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute p_change;
    select coalesce(string_agg(a.code, ' ' order by a.code), 'none') into v from pg_temp.all_rows() a join base b on b.code = a.code where a.t is distinct from b.t;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;
-- c1, c2 and tal are complete; f has no manager and is a Founder. h1 has no designation, h4 no joining date. h2 left on
-- 15 March, h3 joins on 10 April.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, designation, employment_status, joined_on, exit_on, created_at)
select pg_temp.i(c), 'p4t02p.' || c || '@kigantoglobal.test', 'Kpi ' || c, r::public.app_role, d.unit_id, d.id,
       case when r <> 'founder' then 'a0000000-0000-4000-8000-000000000002'::uuid end, t, s::public.employment_status, j::date, e::date, pg_temp.at('01-01 09:00')
from (values ('c1', 'employee', 'Designer', 'active', '2024-01-01', null), ('c2', 'employee', 'Designer', 'on_leave', '2024-01-01', null),
             ('tal', 'talent', 'Recruiter', 'active', '2024-01-01', null), ('f', 'founder', 'Founder', 'active', '2024-01-01', null),
             ('h1', 'employee', ' ', 'active', '2024-01-01', null), ('h2', 'employee', 'Designer', 'exited', '2024-01-01', '2025-03-15'),
             ('h3', 'employee', 'Designer', 'onboarding', '2025-04-10', null), ('h4', 'employee', 'Designer', 'onboarding', null, null)) v(c, r, t, s, j, e)
join public.departments d on d.code = 'hr';

insert into public.employee_onboarding_items (id, person_id, item, due_on, done_at, created_at)
select pg_temp.i(c), pg_temp.i(p), 'Kpi ' || c, d::date, pg_temp.at(dn), pg_temp.at('02-20 10:00')
from (values ('E1', 'h4', '2025-03-05', '03-05 23:00'), ('E2', 'h4', '2025-03-06', '03-07 10:00'), ('E3', 'h4', '2025-03-10', null),
             ('E4', 'h2', '2025-03-20', null), ('E5', 'h4', '2025-04-02', null), ('E6', 'h4', null, null)) v(c, p, d, dn);

insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, decided_at, created_at)
select pg_temp.i(c), pg_temp.i('c1'), '2025-05-01', '2025-05-02', 'casual', s::public.leave_status, pg_temp.at(d), pg_temp.at(cr)
from (values ('L1', 'approved', '03-05 10:00', '03-03 10:00'), ('L2', 'declined', '03-07 10:00', '03-04 10:00'), ('L3', 'pending', null, '03-10 10:00'),
             ('L4', 'cancelled', null, '03-10 10:00'), ('L5', 'pending', null, '03-31 10:00')) v(c, s, d, cr);

insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, status, completed_at, created_at)
select pg_temp.i(c), pg_temp.i(p), '2025-Q1', pg_temp.i('f'), d::date, s::public.perf_review_status, pg_temp.at(cp), pg_temp.at('01-05 10:00')
from (values ('V1', 'c1', '2025-03-20', 'acknowledged', '03-20 22:00'), ('V2', 'c2', '2025-03-25', 'draft', null), ('V3', 'h1', '2025-02-10', 'submitted', '02-12 10:00'),
             ('V4', 'tal', '2025-04-05', 'draft', null)) v(c, p, d, s, cp);

insert into public.hr_requests (id, person_id, summary, status, due_at, resolved_at, created_at)
select pg_temp.i(c), pg_temp.i('c1'), 'Fictional', s::public.request_status, pg_temp.at(d), pg_temp.at(r), pg_temp.at('03-03 10:00')
from (values ('H1', 'resolved', '03-04 12:00', '03-04 12:00'), ('H2', 'resolved', '03-05 12:00', '03-05 12:01'), ('H3', 'cancelled', '03-06 12:00', null),
             ('H4', 'in_progress', '03-10 12:00', null), ('H5', 'open', '04-02 12:00', null)) v(c, s, d, r);

insert into public.policy_acknowledgements (id, person_id, policy, assigned_on, acknowledged_at, created_at)
select pg_temp.i(c), pg_temp.i(p), 'Kpi ' || c, a::date, pg_temp.at(k), pg_temp.at('03-01 10:00')
from (values ('A1', 'c1', '2025-03-01', '03-10 10:00'), ('A2', 'c1', '2025-03-02', '04-30 23:00'), ('A3', 'c1', '2025-03-03', '05-01 10:00'), ('A4', 'c1', '2025-03-31', null),
             ('A5', 'h2', '2025-03-02', null), ('A6', 'c1', '2025-04-01', '04-01 10:00')) v(c, p, a, k);

insert into public.requisitions (id, department_id, role_title, skills, urgency, requested_by, approved_by, approved_at, status, first_shortlist_on, created_at)
select pg_temp.i(c), pg_temp.dept('studio'), 'Editor', sk, 'normal', pg_temp.i('c2'), pg_temp.i(ap), pg_temp.at(aa), s::public.requisition_status, sh::date, pg_temp.at('01-10 10:00')
from (values ('R1', 'Video', null, null, 'draft', null), ('R2', 'Video', 'f', '02-01 10:00', 'open', '2025-02-11'), ('R3', null, 'f', '03-01 10:00', 'approved', '2025-03-05'),
             ('R4', 'Video', 'f', '03-01 23:50', 'filled', '2025-03-20'), ('R5', null, 'f', '02-01 10:00', 'on_hold', null), ('R6', 'Video', 'f', '02-01 10:00', 'approved', null),
             ('R7', 'Video', 'f', '01-15 10:00', 'filled', '2025-04-02')) v(c, sk, ap, aa, s, sh);

insert into public.candidates (id, requisition_id, name, stage, stage_at, offer_issued_on, offer_accepted, joining_on, joined, created_at)
select pg_temp.i(c), pg_temp.i('R2'), 'Fictional ' || c, s::public.candidate_stage, pg_temp.at(sa), oi::date, oa, jo::date, jd, pg_temp.at('02-01 10:00')
from (values ('C1', 'submitted', '03-05 10:00', null, null::boolean, null, null::boolean), ('C2', 'interview', '03-10 10:00', null, null, null, null),
             ('C3', 'sourced', '02-01 10:00', null, null, null, null), ('C4', 'sourced', '02-01 10:00', null, null, null, null), ('C5', 'submitted', '02-28 23:00', null, null, null, null),
             ('O1', 'accepted', '02-15 10:00', '2025-03-04', true, '2025-04-15', null), ('O2', 'offer', '02-15 10:00', '2025-03-31', null, null, null),
             ('O3', 'withdrawn', '03-15 10:00', '2025-03-04', false, null, null), ('O4', 'offer', '02-15 10:00', '2025-04-01', null, null, null),
             ('J1', 'joined', '02-15 10:00', '2025-02-10', true, '2025-03-10', true), ('J2', 'withdrawn', '02-15 10:00', '2025-02-10', true, '2025-03-12', false)) v(c, s, sa, oi, oa, jo, jd);
insert into public.meetings (id, kind, title, starts_at, ends_at, status, created_at) values
  (pg_temp.i('M1'), 'interview', 'Fictional', pg_temp.at('03-05 10:00'), pg_temp.at('03-05 11:00'), 'done', pg_temp.at('03-04 10:00')),
  (pg_temp.i('M2'), 'interview', 'Fictional', pg_temp.at('03-10 10:00'), pg_temp.at('03-10 11:00'), 'scheduled', pg_temp.at('03-04 10:00')),
  (pg_temp.i('M3'), 'interview', 'Fictional', pg_temp.at('03-07 10:00'), pg_temp.at('03-07 11:00'), 'cancelled', pg_temp.at('03-04 10:00')),
  (pg_temp.i('M4'), 'interview', 'Fictional', pg_temp.at('03-07 16:00'), pg_temp.at('03-07 17:00'), 'done', pg_temp.at('03-06 10:00')),
  (pg_temp.i('M5'), 'interview', 'Fictional', pg_temp.at('03-07 16:00'), pg_temp.at('03-07 17:00'), 'done', pg_temp.at('03-06 10:00')),
  (pg_temp.i('M6'), 'other', 'Fictional', pg_temp.at('03-07 09:00'), pg_temp.at('03-07 10:00'), 'done', pg_temp.at('03-06 10:00'));
insert into public.interviews (id, candidate_id, wanted_by, meeting_id, cancelled_at, created_at)
select pg_temp.i(c), pg_temp.i(k), w::date, pg_temp.i(m), pg_temp.at(x), pg_temp.at('03-04 10:00')
from (values ('V1i', 'C2', '2025-03-05', 'M1', null), ('V2i', 'C1', '2025-03-06', 'M2', null), ('V3i', 'C3', '2025-03-07', null, null), ('V4a', 'C4', '2025-03-07', 'M3', null),
             ('V4b', 'C4', '2025-03-07', 'M4', null), ('V5i', 'C5', '2025-03-07', null, '03-05 10:00'), ('V6i', 'J2', '2025-03-07', null, null), ('V7i', 'O1', null, 'M5', null),
             ('V8i', 'C5', '2025-03-10', null, null)) v(c, k, w, m, x);
set local session_replication_role = origin;
-- C3 was submitted on 20 March and accepted for an interview on 20 April; C4 on 25 March and 2 May.
do $$ begin
  perform pg_temp.edit('candidates', 'stage = ''submitted'', stage_at = ''2025-03-20 10:00+05:30''', 't.id = pg_temp.i(''C3'')', pg_temp.at('03-20 10:00'));
  perform pg_temp.edit('candidates', 'stage = ''interview'', stage_at = ''2025-04-20 10:00+05:30''', 't.id = pg_temp.i(''C3'')', pg_temp.at('04-20 10:00'));
  perform pg_temp.edit('candidates', 'stage = ''submitted'', stage_at = ''2025-03-25 10:00+05:30''', 't.id = pg_temp.i(''C4'')', pg_temp.at('03-25 10:00'));
  perform pg_temp.edit('candidates', 'stage = ''interview'', stage_at = ''2025-05-02 10:00+05:30''', 't.id = pg_temp.i(''C4'')', pg_temp.at('05-02 10:00'));
end $$;

-- =====================================================================================================
-- Known values
-- =====================================================================================================
-- Here on 31 March: c1, c2, tal, f, h1, h4. h1 has no designation, h4 no joining date.
select is(pg_temp.got('HR-01'), '4/6 66.67 [6] complete', 'HR-01: 4 of 6 records are complete; the Founder needs no manager');
select is(pg_temp.got('HR-01', 'role:hr'), '4/6 66.67 [6] complete', 'HR-01: on the scorecard of HR');
-- E1 late on its due day, E2 a day late, E3 never. E4: h2 had left. E5 is due in April, E6 has no due day.
select is(pg_temp.got('HR-02'), '1/3 33.33 [4] complete', 'HR-02: 1 of 3 checklist items in time (the records: 3 items and their person)');
-- With 18 working hours (2 days): L1 due Wed 5 10:00, decided at that minute; L2 due Thu 6, decided Friday; L3 never; L5 due 2 April.
select is((select s.value from public.settings s where s.key = 'leave_request_sla_working_hours'), '18'::jsonb, 'HR-03: the setting is 18 working hours (Q-09)');
select is(pg_temp.got('HR-03'), '1/3 33.33 [3] complete', 'HR-03: 1 of 3 requests decided in time');
select is(pg_temp.after($$update public.settings set value = '9' where key = 'leave_request_sla_working_hours'$$, 'HR-03'), '0/3 0 [3] complete', 'HR-03: and in one working day: none');
-- V1 on its due day, V2 never, V3 two days late. V4 is due in April.
select is(pg_temp.got('HR-04'), '1/3 33.33 [3] complete', 'HR-04: 1 of 3 reviews in time, in the quarter');
-- H1 at the very minute, H2 a minute late, H4 still open; H3 was cancelled.
select is(pg_temp.got('HR-05'), '1/3 33.33 [3] complete', 'HR-05: 1 of 3 HR requests in time');
-- Assigned in March: A1 to A4 (A5: h2 had left). By 30 April: A1, A2.
select is(pg_temp.got('HR-06'), '2/4 50 [5] complete', 'HR-06: 2 of 4 policies acknowledged (the records: 4 and their person)');
-- Open: R1 (no approval), R2, R3 (no skills), R6. R4 and R7 are filled, R5 is on hold.
select is(pg_temp.got('TAL-01'), '2/4 50 [4] complete', 'TAL-01: 2 of 4 open requisitions are complete');
select is(pg_temp.got('TAL-01', 'tal'), '2/4 50 [4] complete', 'TAL-01: on the scorecard of Talent');
-- R2 10 days, R3 4, R4 19 (approved on 1 March at 23:50 in India): the median is 10, the average would be 11.
select is(pg_temp.got('TAL-02'), '-/3 10 [3] complete', 'TAL-02: a median of 10 days, of 3 requisitions');
select is(pg_temp.split('TAL-02'), 'requisitions:shortlisted=3, requisitions:waiting=1', 'TAL-02: and one approved and still waiting');
-- Submitted in March: C1, C2 (straight to interview), C3, C4. Accepted by 30 April: C2, C3. C5 was submitted in February.
select is(pg_temp.got('TAL-03'), '2/4 50 [4] complete', 'TAL-03: 2 of 4 submitted candidates got an interview');
-- C2 held on its day; C1 planned for the 10th, wanted by the 6th; C3 never booked; C4 called off and booked again for the
-- same day, which counts once. Not C5 (request dropped), J2 (had withdrawn), O1 (booked without a day), nor the 10th.
select is(pg_temp.got('TAL-04'), '2/4 50 [6] complete', 'TAL-04: 2 of 4 interviews by the agreed day (the records: 4 candidates and the 2 meetings)');
select is(pg_temp.after($$update public.interviews set wanted_by = null where id = pg_temp.i('V3i')$$, 'TAL-04'), '2/3 66.67 [5] incomplete', 'TAL-04: asked for without a day');
select is(pg_temp.after($$update public.interviews set wanted_by = null where id = pg_temp.i('V3i')$$, 'TAL-04', 'why'), 'not_counted:no_agreed_date=1', 'TAL-04: and it says why');
select is(pg_temp.got('TAL-05'), '1/3 33.33 [3] complete', 'TAL-05: 1 of 3 offers of March accepted (O1; O2 waits, O3 said no)');
select is(pg_temp.got('TAL-06'), '1/2 50 [2] complete', 'TAL-06: 1 of 2 who accepted and were to join in March did');
select is_empty($$ select v.code from unnest('{TAL-01,TAL-02,TAL-03,TAL-04,TAL-05,TAL-06}'::text[]) v(code) where pg_temp.got(v.code) <> pg_temp.got(v.code, 'tal')
                   union all select v.code from unnest('{HR-01,HR-02,HR-03,HR-04,HR-05,HR-06}'::text[]) v(code) where pg_temp.got(v.code) <> pg_temp.got(v.code, 'role:hr') $$,
  'the person''s row is the company''s');

select is_empty($$ select d.code || ' ' || pg_temp.got(d.code, 'company', '[2023-01-01,2023-01-31]') from public.kpi_definitions d
                   where d.code ~ '^(HR|TAL)-' and pg_temp.got(d.code, 'company', '[2023-01-01,2023-01-31]') <> '-/- - [0] incomplete' $$,
  'before anything was recorded: no number, and not complete');
select is_empty($$ select v.code || ' ' || pg_temp.got(v.code, 'company', '[2025-08-01,2025-08-31]')
                   from unnest('{HR-02,HR-03,HR-04,HR-05,HR-06,TAL-02,TAL-03,TAL-04,TAL-05,TAL-06}'::text[]) v(code)
                   where pg_temp.got(v.code, 'company', '[2025-08-01,2025-08-31]') <> '0/0 - [0] complete' $$, 'nothing due: 0 of 0, no value, complete');

-- =====================================================================================================
-- Missing input
-- =====================================================================================================
select is(pg_temp.after($$update public.people set created_at = '2026-01-01'$$, 'HR-01'), '-/- - [0] incomplete', 'HR-01: nobody was in the panel yet');
select is(pg_temp.after($$delete from public.employee_onboarding_items$$, 'HR-02'), '-/- - [0] incomplete', 'HR-02: no checklist at all');
select is(pg_temp.after($$update public.leave_requests set decided_at = null where id = pg_temp.i('L1')$$, 'HR-03'),
  '0/2 0 [2] incomplete', 'HR-03: decided at an unknown time');
select is(pg_temp.after($$update public.settings set value = '"two days"' where key = 'leave_request_sla_working_hours'$$, 'HR-03'), '1/3 33.33 [3] complete', 'HR-03: a setting that is not a number: the default, 18');
select is(pg_temp.after($$update public.performance_reviews set completed_at = null where id = pg_temp.i('V1')$$, 'HR-04'), '0/2 0 [2] incomplete', 'HR-04: submitted at an unknown time');
select is(pg_temp.after($$update public.hr_requests set due_at = null where id = pg_temp.i('H4')$$, 'HR-05'), '1/2 50 [2] incomplete', 'HR-05: a request with no due time');
select is(pg_temp.after($$update public.hr_requests set resolved_at = null where id = pg_temp.i('H1')$$, 'HR-05'), '0/2 0 [2] incomplete', 'HR-05: resolved at an unknown time');
select is(pg_temp.after($$delete from public.policy_acknowledgements$$, 'HR-06'), '-/- - [0] incomplete', 'HR-06: no policies at all');
select is(pg_temp.after($$delete from public.candidates; delete from public.requisitions$$, 'TAL-01'), '-/- - [0] incomplete', 'TAL-01: no requisitions at all');
select is(pg_temp.after($$update public.requisitions set approved_at = null where id = pg_temp.i('R2')$$, 'TAL-02'), '-/2 11.5 [2] incomplete', 'TAL-02: shortlisted, approved at an unknown time: the median of 4 and 19');
select is(pg_temp.after($$update public.requisitions set approved_at = '2025-06-01' where first_shortlist_on is not null$$, 'TAL-02'), '-/- - [0] incomplete', 'TAL-02: approved after the shortlist: no number of days');
select is(pg_temp.after($$delete from public.candidates$$, 'TAL-03'), '-/- - [0] incomplete', 'TAL-03: no candidates at all');
select is(pg_temp.after($$update public.candidates set offer_issued_on = null, stage_at = pg_temp.at('03-04 10:00') where id = pg_temp.i('O1')$$, 'TAL-05'), '0/2 0 [2] incomplete', 'TAL-05: an offer with no day');
select is(pg_temp.after($$update public.candidates set joining_on = null, stage_at = pg_temp.at('03-04 10:00') where id = pg_temp.i('O1')$$, 'TAL-06'), '1/2 50 [2] incomplete', 'TAL-06: an accepted offer with no joining day');

-- =====================================================================================================
-- Edits made today change no finished period. Each edit, all 12 KPIs, every row.
-- =====================================================================================================
create temp table base on commit drop as select * from pg_temp.all_rows();
select is((select count(*)::int from base where t like '%person%'), 12, 'all 12 KPIs have rows to compare');
select is(pg_temp.moved($$select 1$$), 'none', 'and nothing moves by itself');
create function pg_temp.edits(p_table text, p_set text, p_where text default 'true') returns text language sql as $$
  select pg_temp.moved(format('select pg_temp.edit(%L, %L, %L)', p_table, p_set, p_where)) $$;
select is(pg_temp.edits('people', 'designation = null, manager_id = null'), 'none', 'people: designation and manager emptied');
select is(pg_temp.edits('people', 'designation = ''x'', joined_on = ''2024-01-01''', 't.work_email like ''p4t02p.%'''), 'none', 'people: or filled in at last');
select is(pg_temp.edits('people', 'department_id = null'), 'none', 'people: no department');
select is(pg_temp.edits('people', 'employment_status = ''exited'', exit_on = current_date'), 'HR-01 HR-02 HR-06', 'people: gone today, h2 too: only the last day of who had left already moves, as a correction');
select is(pg_temp.edits('people', 'employment_status = ''exited'', exit_on = current_date', 't.employment_status <> ''exited'''), 'none', 'people: gone today');
select is(pg_temp.edits('people', 'employment_status = ''active'', exit_on = null'), 'none', 'people: the one who left comes back today');
select is(pg_temp.edits('people', 'role = ''employee'', role_changed_at = now()'), 'none', 'people: another role today');
select is(pg_temp.edits('employee_onboarding_items', 'due_on = ''2027-01-31'''), 'none', 'checklist: another due day');
select is(pg_temp.edits('employee_onboarding_items', 'due_on = null, done_at = null'), 'none', 'checklist: no day, not done');
select is(pg_temp.edits('employee_onboarding_items', 'done_at = now()', 't.done_at is null'), 'none', 'checklist: ticked today');
select is(pg_temp.edits('leave_requests', 'status = ''cancelled'''), 'none', 'leave: cancelled');
select is(pg_temp.edits('leave_requests', 'status = ''approved'', decided_at = now()'), 'none', 'leave: decided today');
select is(pg_temp.edits('performance_reviews', 'due_on = ''2027-01-31'''), 'none', 'reviews: another due day');
select is(pg_temp.edits('performance_reviews', 'status = ''submitted'', completed_at = now()'), 'none', 'reviews: submitted today');
select is(pg_temp.edits('performance_reviews', 'status = ''draft'', completed_at = null'), 'none', 'reviews: taken back');
select is(pg_temp.edits('hr_requests', 'due_at = ''2027-01-31 12:00+05:30'''), 'none', 'HR requests: another due time');
select is(pg_temp.edits('hr_requests', 'status = ''cancelled'''), 'none', 'HR requests: cancelled');
select is(pg_temp.edits('hr_requests', 'status = ''resolved'', resolved_at = now()'), 'none', 'HR requests: resolved today');
select is(pg_temp.edits('policy_acknowledgements', 'assigned_on = ''2026-01-31'''), 'none', 'policies: another day');
select is(pg_temp.edits('policy_acknowledgements', 'acknowledged_at = now()'), 'none', 'policies: acknowledged today');
select is(pg_temp.edits('policy_acknowledgements', 'acknowledged_at = null'), 'none', 'policies: taken back');
select is(pg_temp.edits('requisitions', 'status = ''cancelled'', skills = null, approved_by = null'), 'none', 'requisitions: cancelled');
select is(pg_temp.edits('requisitions', 'status = ''open'', skills = ''x'', approved_by = pg_temp.i(''f''), approved_at = now()'), 'none', 'requisitions: approved today');
select is(pg_temp.edits('requisitions', 'first_shortlist_on = current_date'), 'none', 'requisitions: shortlisted today');
select is(pg_temp.edits('requisitions', 'first_shortlist_on = null'), 'none', 'requisitions: no shortlist');
select is(pg_temp.edits('interviews', 'wanted_by = ''2027-01-31'''), 'none', 'interviews: another day');
select is(pg_temp.edits('interviews', 'wanted_by = null, meeting_id = null, cancelled_at = now()'), 'none', 'interviews: dropped');
select is(pg_temp.edits('interviews', 'meeting_id = pg_temp.i(''M6'')', 't.id = pg_temp.i(''V3i'')'), 'none', 'interviews: booked today');
select is(pg_temp.edits('meetings', 'starts_at = now(), ends_at = now() + interval ''1 hour'''), 'none', 'meetings: moved to today');
select is(pg_temp.edits('meetings', 'status = ''cancelled'''), 'none', 'meetings: cancelled');
select is(pg_temp.edits('candidates', 'stage = ''rejected'', stage_at = now()'), 'none', 'candidates: rejected today');
select is(pg_temp.edits('candidates', 'offer_issued_on = current_date, offer_accepted = not coalesce(offer_accepted, false)'), 'none', 'candidates: another offer');
select is(pg_temp.edits('candidates', 'offer_issued_on = null, offer_accepted = null'), 'none', 'candidates: no offer');
select is(pg_temp.edits('candidates', 'joining_on = ''2027-01-31'', joined = null'), 'none', 'candidates: another joining day');
select is(pg_temp.edits('candidates', 'joining_on = null, joined = not coalesce(joined, false)'), 'none', 'candidates: no joining day');
select is(pg_temp.moved($$update public.settings set value = '1' where key = 'leave_request_sla_working_hours'$$), 'none', 'a shorter time for leave set today does not judge March');
select is(pg_temp.moved($$update public.people set designation = null where id = pg_temp.i('c1'); update public.employee_onboarding_items set due_on = '2027-01-31' where id = pg_temp.i('E2');
  update public.candidates set joined = false where id = pg_temp.i('J1')$$), 'none', 'the audit log of the panel itself is enough: a person, a checklist item, a candidate');

-- =====================================================================================================
-- What happened then and was recorded later counts
-- =====================================================================================================
create function pg_temp.then_(p_changes text[], p_code text, p_subject text default 'company', p_days daterange default null) returns text language plpgsql as $$
declare
  v text;
  c text;
begin
  begin
    foreach c in array p_changes loop
      execute c;
    end loop;
    v := pg_temp.got(p_code, p_subject, p_days);
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
select is(pg_temp.then_(array[$$select pg_temp.edit('employee_onboarding_items', 'done_at = ''2025-03-10 10:00+05:30''', 't.id = pg_temp.i(''E3'')')$$], 'HR-02'), '2/3 66.67 [4] complete', 'HR-02: done that day, ticked today with that day');
select is(pg_temp.then_(array[$$select pg_temp.edit('employee_onboarding_items', 'due_on = ''2025-03-08''', 't.id = pg_temp.i(''E2'')', pg_temp.at('03-06 10:00'))$$], 'HR-02'), '2/3 66.67 [4] complete', 'HR-02: a day moved before it had passed is the one that counts');
select is(pg_temp.then_(array[$$select pg_temp.edit('people', 'employment_status = ''exited'', exit_on = ''2025-03-28''', 't.id = pg_temp.i(''h1'')')$$], 'HR-01'), '4/5 80 [5] complete', 'HR-01: a last day of March recorded today: gone at the end of March');
select is(pg_temp.then_(array[$$select pg_temp.edit('leave_requests', 'status = ''cancelled''', 't.id = pg_temp.i(''L3'')', pg_temp.at('03-11 10:00'))$$], 'HR-03'), '1/2 50 [2] complete', 'HR-03: cancelled before it was due: left out');
select is(pg_temp.then_(array[$$select pg_temp.edit('candidates', 'offer_accepted = true', 't.id = pg_temp.i(''O2'')', pg_temp.at('04-30 23:00'))$$], 'TAL-05'), '2/3 66.67 [3] complete', 'TAL-05: an offer of 31 March accepted on 30 April');
select is(pg_temp.then_(array[$$select pg_temp.edit('candidates', 'offer_accepted = true', 't.id = pg_temp.i(''O2'')', pg_temp.at('05-01 00:00'))$$], 'TAL-05'), '1/3 33.33 [3] complete', 'TAL-05: an hour later is too late');
-- J2 was to join on 12 March, came on the 14th; the panel then sets the joining day to the day they came.
select is(pg_temp.then_(array[$$select pg_temp.edit('candidates', 'joined = true, joining_on = ''2025-03-14''', 't.id = pg_temp.i(''J2'')', pg_temp.at('03-14 10:00'))$$], 'TAL-06'), '2/2 100 [2] complete', 'TAL-06: joined two days late is joined, and counts once');
select is(pg_temp.then_(array[$$select pg_temp.edit('candidates', 'joining_on = ''2025-05-14''', 't.id = pg_temp.i(''J2'')', pg_temp.at('03-10 10:00'))$$], 'TAL-06'), '1/1 100 [1] complete', 'TAL-06: a joining day moved before it came');
select is(pg_temp.then_(array[$$select pg_temp.edit('candidates', 'stage = ''interview''', 't.id = pg_temp.i(''C1'')', pg_temp.at('04-30 23:00'))$$], 'TAL-03'), '3/4 75 [4] complete', 'TAL-03: accepted for an interview on the last day of April');

-- ---- Review R-1: one record, one month -----------------------------------------------------------------------------
create function pg_temp.months(p_changes text[], p_code text, p_a daterange default '[2025-03-01,2025-03-31]', p_b daterange default '[2025-04-01,2025-04-30]') returns text[] language sql as $$
  select array[pg_temp.then_(p_changes, p_code, 'company', p_a), pg_temp.then_(p_changes, p_code, 'company', p_b)] $$;
-- April has O4 as well.
select is(pg_temp.months(array[$$select pg_temp.edit('candidates', 'offer_issued_on = ''2025-04-01''', 't.id = pg_temp.i(''O2'')', pg_temp.at('04-03 10:00'))$$], 'TAL-05'),
  '{1/2 50 [2] complete,0/2 0 [2] complete}'::text[], 'R-1, TAL-05: an offer put right from 31 March to 1 April is in April only');
select is(pg_temp.months(array[$$select pg_temp.edit('policy_acknowledgements', 'assigned_on = ''2025-04-02''', 't.id = pg_temp.i(''A4'')', pg_temp.at('04-05 10:00'))$$], 'HR-06'),
  '{2/3 66.67 [4] complete,1/2 50 [3] complete}'::text[], 'R-1, HR-06: a policy put right to April is in April only');
-- R4: 1 March to 2 April is 32 days; R7: 15 January to 2 April is 77.
select is(pg_temp.months(array[$$select pg_temp.edit('requisitions', 'first_shortlist_on = ''2025-04-02''', 't.id = pg_temp.i(''R4'')', pg_temp.at('04-05 10:00'))$$], 'TAL-02', '[2025-01-01,2025-03-31]', '[2025-04-01,2025-06-30]'),
  '{-/2 7 [2] complete,-/2 54.5 [2] complete}'::text[], 'R-1, TAL-02: a first shortlist put right to April is in the second quarter only');

-- ---- R-4 ---------------------------------------------------------------------------------------------------------------
create temp table m on commit drop as select date_trunc('month', work.local_date(now())::timestamp)::date as d;
select is(array(select (select string_agg(c, ' ' order by c) from unnest('{HR-01,HR-02,HR-03,HR-05,HR-06,TAL-03,TAL-05,TAL-06}'::text[]) c
                        where pg_temp.split(c, daterange((m.d - n * interval '1 month')::date, (m.d - (n - 1) * interval '1 month')::date)) like '%status:still_open=1%') from m, generate_series(0, 2) n order by n),
  array['HR-06 TAL-03 TAL-05 TAL-06', 'HR-06 TAL-03 TAL-05 TAL-06', null], 'R-4: this month and the one before are open for the four that follow their records, the one before that is final');

-- ---- the Low ones --------------------------------------------------------------------------------------------------------
select is(array[pg_temp.after($$update public.leave_requests set decided_at = null where id = pg_temp.i('L1')$$, 'HR-03', 'why'), pg_temp.after($$update public.performance_reviews set completed_at = null where id = pg_temp.i('V1')$$, 'HR-04', 'why'),
                pg_temp.after($$update public.hr_requests set due_at = null where id = pg_temp.i('H4')$$, 'HR-05', 'why'), pg_temp.after($$update public.requisitions set approved_at = null where id = pg_temp.i('R2')$$, 'TAL-02', 'why'),
                pg_temp.after($$update public.candidates set offer_issued_on = null, stage_at = pg_temp.at('03-04 10:00') where id = pg_temp.i('O1')$$, 'TAL-05', 'why'),
                pg_temp.after($$update public.candidates set joining_on = null, stage_at = pg_temp.at('03-04 10:00') where id = pg_temp.i('O1')$$, 'TAL-06', 'why')],
  array['not_counted:no_decision_time=1', 'not_counted:no_completion_time=1', 'not_counted:no_due_time=1', 'requisitions:shortlisted=2, requisitions:waiting=1, not_counted:no_approval_day=1', 'not_counted:no_offer_day=1',
        'not_counted:no_joining_day=1'], 'L-2: every incomplete row says what is missing');
select is(pg_temp.after($$insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, status, created_at) values (pg_temp.i('V9'), pg_temp.i('h2'), '2025-Q1', pg_temp.i('f'), '2025-03-20', 'draft', pg_temp.at('01-05 10:00'))$$, 'HR-04'),
  '1/3 33.33 [3] complete', 'L-4: the review of someone who had left before it was due is left out');
-- P4-T05: a correction is no second review that was due, and a cancelled one is none.
select is(pg_temp.after($$insert into public.performance_reviews (id, person_id, cycle, version, replaces_id, reviewer_id, due_on, status, completed_at, created_at) values (pg_temp.i('V8'), pg_temp.i('c1'), '2025-Q1', 2, pg_temp.i('V1'), pg_temp.i('f'), '2025-03-20', 'submitted', pg_temp.at('03-28 10:00'), pg_temp.at('01-05 10:00'))$$, 'HR-04'), pg_temp.after($$select 1$$, 'HR-04'), 'HR-04: a correction shared after the due day counts as nothing');
select is(pg_temp.after($$insert into public.performance_reviews (id, person_id, cycle, version, replaces_id, reviewer_id, due_on, status, completed_at, created_at) values (pg_temp.i('V7'), pg_temp.i('c1'), '2024-Q4', 1, null, pg_temp.i('f'), '2025-03-20', 'cancelled', null, pg_temp.at('01-05 10:00'))$$, 'HR-04'), pg_temp.after($$select 1$$, 'HR-04'), 'HR-04: a cancelled review counts as nothing');
select isnt(pg_temp.after($$insert into public.performance_reviews (id, person_id, cycle, version, replaces_id, reviewer_id, due_on, status, completed_at, created_at) values (pg_temp.i('V6'), pg_temp.i('c1'), '2024-Q4', 1, null, pg_temp.i('f'), '2025-03-20', 'draft', null, pg_temp.at('01-05 10:00'))$$, 'HR-04'), pg_temp.after($$select 1$$, 'HR-04'), 'HR-04 control: a draft past its due day counts');
select is(pg_temp.then_(array[$$select pg_temp.edit('employee_onboarding_items', 'done_at = ''2025-03-06 10:00+05:30''', 't.id = pg_temp.i(''E2'')', pg_temp.at('04-02 10:00'))$$], 'HR-02'), '1/3 33.33 [4] complete',
  'R-3, HR-02: a late tick typed again after the month is still late');

select * from finish();

rollback;
