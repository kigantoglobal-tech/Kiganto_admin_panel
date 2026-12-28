-- P4-T03: the 55 KPIs of Team Leads, employees and the seven department scorecards. For each: a known seed gives a
-- value worked out by hand in the comment; a missing input gives data_complete = false; an empty period is not a 0; and
-- an edit made after the period has ended does not change it. Who reads them is in 31_delivery_access.
--
-- Everything happens around March 2025, long before the seed's own dates. The week is Mon 3 to Sun 9 March, the month 1
-- to 31 March, the cycle January to March; times IST. Wed 5 March is a holiday. Fixtures are fictional and rolled back.
-- Triggers are off while they are written, so the times below are the times stored and the audit log knows none of them.
begin;
select plan(341);

-- ---- helpers -------------------------------------------------------------------------------------------
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t03:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
-- 'MM-DD HH:MM' in 2025, IST.
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
-- The period of a KPI's cadence that holds the week: from, to. A day KPI: Sunday the 9th.
create function pg_temp.span(p_code text, out f date, out t date) language sql stable as $$
  select case d.cadence when 'day' then '2025-03-09' when 'week' then '2025-03-03' when 'month' then '2025-03-01' else '2025-01-01' end::date,
         case when d.cadence in ('day', 'week') then '2025-03-09' else '2025-03-31' end::date
  from public.kpi_definitions d where d.code = p_code $$;
-- The department a KPI's scorecard is of.
create function pg_temp.home(p_code text) returns text language sql stable as $$
  select 'department:' || coalesce(d.department_code, 'social_media') from public.kpi_definitions d where d.code = p_code $$;
-- A KPI's row for one subject ('department:code', or 'person:key' of these fixtures), as 'numerator/denominator value
-- [records counted] complete or incomplete'. '-' is null.
create function pg_temp.got(p_code text, p_subject text default null, p_from date default null, p_to date default null) returns text language plpgsql as $$
declare
  v text;
begin
  execute format($q$
    select coalesce(max(coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-')
           || ' ' || coalesce(trim_scale(r.actual_value)::text, '-') || ' [' || cardinality(r.source_record_ids) || '] '
           || case when r.data_complete then 'complete' else 'incomplete' end), 'no row') || case when count(*) > 1 then ' x' || count(*) else '' end
    from pg_temp.span($1) s cross join lateral kpi.%I(coalesce($3, s.f), coalesce($4, s.t)) r
    where r.subject_type = split_part($2, ':', 1)
      and r.subject_id = case r.subject_type when 'department' then pg_temp.dept(split_part($2, ':', 2)) else pg_temp.i(split_part($2, ':', 2)) end $q$, kpi.function_of(p_code))
    into v using p_code, coalesce(p_subject, pg_temp.home(p_code)), p_from, p_to;
  return v;
end $$;
-- Its breakdown: 'by:key=num/den unit', without the keys that are 0.
create function pg_temp.split(p_code text, p_subject text default null) returns text language plpgsql as $$
declare
  v text;
begin
  execute format($q$
    select string_agg((e.x ->> 'by') || ':' || (e.x ->> 'key') || '=' || (e.x ->> 'num') || coalesce('/' || (e.x ->> 'den'), '') || coalesce(' ' || (e.x ->> 'unit'), ''), ', ' order by e.n)
           filter (where e.x ->> 'num' <> '0')
    from pg_temp.span($1) s cross join lateral kpi.%I(s.f, s.t) r cross join lateral jsonb_array_elements(r.breakdown) with ordinality e(x, n)
    where r.subject_type = split_part($2, ':', 1)
      and r.subject_id = case r.subject_type when 'department' then pg_temp.dept(split_part($2, ':', 2)) else pg_temp.i(split_part($2, ':', 2)) end $q$, kpi.function_of(p_code))
    into v using p_code, coalesce(p_subject, pg_temp.home(p_code));
  return v;
end $$;
-- The same after a change made with the triggers off (the data had always been like that), which is then undone.
create function pg_temp.with(p_change text, p_code text, p_subject text default null, p_what text default 'row') returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute p_change;
    v := case p_what when 'row' then pg_temp.got(p_code, p_subject) else pg_temp.split(p_code, p_subject) end;
    raise exception using errcode = 'XT001', message = coalesce(v, '(null)');
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;
update public.brands set status = 'paused';
update public.departments set created_at = pg_temp.at('01-01 09:00'), lead_person_id = null;
delete from public.holidays;
delete from public.audit_log;   -- the seed's own changes, made long after March 2025
insert into public.holidays (day, name) values ('2025-03-05', 'Fictional holiday');

-- One Team Lead leads Social media, one all the others. Employees: anu and ben in Social media (ben works Monday to
-- Friday), chi in SEO, dev in Studio, eli in AI. Only anu and ben owe daily updates.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status, joined_on, working_days, daily_update_required, created_at)
select pg_temp.i(c), 'p4t03.' || c || '@kigantoglobal.test', 'Kpi ' || c, r::public.app_role, pg_temp.unit(u), pg_temp.dept(d), 'active', '2024-01-01', w::int[], n, pg_temp.at('01-01 09:00')
from (values ('lead', 'team_lead', 'agency', 'social_media', '{1,2,3,4,5,6}', false), ('lead2', 'team_lead', 'agency', 'performance_ads', '{1,2,3,4,5,6}', false),
             ('anu', 'employee', 'agency', 'social_media', '{1,2,3,4,5,6}', true), ('ben', 'employee', 'agency', 'social_media', '{1,2,3,4,5}', true),
             ('chi', 'employee', 'agency', 'seo', '{1,2,3,4,5,6}', false), ('dev', 'employee', 'studio', 'studio', '{1,2,3,4,5,6}', false),
             ('eli', 'employee', 'ai_studio', 'ai', '{1,2,3,4,5,6}', false)) v(c, r, u, d, w, n);
-- Everybody here has used the panel from the start: nothing is owed before a person first signed in (43_first_days).
update public.people set first_sign_in_at = created_at where first_sign_in_at is null;
update public.departments set lead_person_id = pg_temp.i('lead') where code = 'social_media';
update public.departments set lead_person_id = pg_temp.i('lead2') where code in ('performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech');

insert into public.brands (id, slug, name, kind, status, account_manager_id, created_at) values
  (pg_temp.i('B'), 'kpid-b', 'Kpi brand', 'client', 'active', 'a0000000-0000-4000-8000-000000000008', '2024-01-01'),
  (pg_temp.i('BI'), 'kpid-bi', 'Kpi own brand', 'internal', 'active', 'a0000000-0000-4000-8000-000000000008', '2024-01-01');
insert into public.contracts (id, brand_id, pricing_model, status, start_on, created_at) values (pg_temp.i('K'), pg_temp.i('B'), 'retainer', 'active', '2025-01-01', pg_temp.at('01-01 10:00'));
insert into public.contract_services (id, contract_id, service_id, created_at)
values (pg_temp.i('KS'), pg_temp.i('K'), (select id from public.services where code = 'social_media'), pg_temp.at('01-01 10:00'));

-- ---- projects and milestones ----
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, docs_complete, created_at)
select pg_temp.i(c), 'KPID-' || c, 'Kpi project ' || c, 'campaign', pg_temp.unit(u), pg_temp.dept(d), pg_temp.i('lead2'), s::public.project_status, x, pg_temp.at('02-20 10:00')
from (values ('PS', 'agency', 'social_media', 'active', false), ('PA', 'ai_studio', 'ai', 'build', true), ('PA2', 'ai_studio', 'ai', 'build', false),
             ('PT', 'tech', 'tech', 'uat', true), ('PT2', 'tech', 'tech', 'live', false), ('PT3', 'tech', 'tech', 'build', false), ('PT4', 'tech', 'tech', 'done', true)) v(c, u, d, s, x);
insert into public.milestones (id, project_id, name, due_on, status, accepted_at, created_at)
select pg_temp.i(c), pg_temp.i(p), c, d::date, s::public.milestone_status, a::timestamptz, pg_temp.at('02-20 10:00')
from (values ('MS1', 'PS', '2025-03-04', 'accepted', '2025-03-04 23:30+05:30'), ('MS2', 'PS', '2025-03-05', 'accepted', '2025-03-06 10:00+05:30'),
             ('MS3', 'PS', '2025-03-06', 'planned', null), ('MS4', 'PS', '2025-03-07', 'cancelled', null),
             ('MA1', 'PA', '2025-03-04', 'accepted', '2025-03-06 10:00+05:30'), ('MA2', 'PA2', '2025-03-07', 'planned', null),
             ('MT1', 'PT', '2025-03-05', 'accepted', '2025-03-05 10:00+05:30')) v(c, p, d, s, a);

-- ---- tasks ---- (effort xs 1, s 2, m 3, l 5, xl 8)
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, effort, status, due_at, submitted_at, reviewed_at, approved_at, closed_at, first_pass, deliverable_url, created_at)
select pg_temp.i(c), 'KPID-' || c, 'Kpi ' || c, pg_temp.dept(d), pg_temp.i('lead'), pg_temp.i(p), pg_temp.i('lead'), e::public.effort, s::public.task_status,
       pg_temp.at(due), pg_temp.at(sub), pg_temp.at(rev), pg_temp.at(app), pg_temp.at(clo), fp, url, pg_temp.at('02-20 10:00')
from (values
  ('T1', 'social_media', 'anu', 's',  'approved',          '03-04 18:30', '03-04 10:00', '03-04 18:30', '03-04 18:30', null, true, null),       -- exactly on time
  ('T2', 'social_media', 'anu', 'xl', 'closed',            '03-06 18:30', '03-05 09:00', null, null, '03-07 11:00', null, 'https://example.test/t2'),  -- handed in on time, closed late
  ('T3', 'social_media', 'ben', 'm',  'closed',            '03-06 18:30', null, '03-05 10:00', null, '03-06 10:00', false, null),                -- on time
  ('T4', 'social_media', 'ben', 'l',  'cancelled',         '03-06 18:30', null, null, null, null, null, null),
  ('T5', 'social_media', 'ben', 'xs', 'in_progress',       '03-07 23:59', null, null, null, null, null, null),
  ('T6', 'social_media', 'anu', 's',  'submitted',         '04-20 18:30', '03-06 09:30', null, null, null, null, null),                         -- waits for its review
  ('SE1', 'seo', 'chi', 's', 'closed',                     '03-04 18:30', null, null, null, '03-04 12:00', null, null),
  ('SE2', 'seo', 'chi', 's', 'approved',                   '03-06 18:30', null, null, '03-06 12:00', null, null, null),                         -- approved, not closed
  ('A1', 'ai', 'eli', 's', 'approved',                     '04-20 18:30', null, '03-05 10:00', '03-05 10:00', null, true, null),
  ('A2', 'ai', 'eli', 's', 'changes_requested',            '04-20 18:30', null, '03-06 10:00', null, null, null, null),
  ('A3', 'ai', 'eli', 's', 'submitted',                    '04-20 18:30', '03-31 18:00', null, null, null, null, null),
  ('TT1', 'tech', 'lead2', 's', 'approved',                '03-10 18:30', null, null, '03-20 12:00', null, null, null),                         -- late, but in the cycle
  ('TT2', 'tech', 'lead2', 'xl', 'assigned',               '03-12 18:30', null, null, null, null, null, null)) v(c, d, p, e, s, due, sub, rev, app, clo, fp, url);

-- ---- posts ----
insert into public.content_items (id, brand_id, format, title, planned_publish_at, status, owner_id, published_at, publish_correct, created_at)
select pg_temp.i(c), pg_temp.i('B'), 'post', 'Kpi ' || c, pg_temp.at(pl), s::public.content_status, pg_temp.i(o), pg_temp.at(pu), k, pg_temp.at('02-20 10:00')
from (values ('P1', '03-04 10:00', 'published', 'anu', '03-04 18:00', true),        -- later that day
             ('P2', '03-05 10:00', 'published', 'anu', '03-06 09:00', false),       -- the day after, and wrong
             ('P3', '03-06 10:00', 'scheduled', 'anu', null, true), ('P4', '03-07 10:00', 'in_production', 'anu', null, true),
             ('P5', '03-08 10:00', 'cancelled', 'anu', null, true), ('P6', '03-10 09:00', 'approved', 'anu', null, true),
             ('C1', '05-10 10:00', 'approved', 'anu', null, true), ('C2', '05-10 10:00', 'changes_requested', 'ben', null, true)) v(c, pl, s, o, pu, k);

-- ---- Studio ----
insert into public.studio_items (id, brand_id, type, title, stage, owner_id, shoot_date, brief_ready, brief_ready_at, due_on, delivered_on, asset_url, handover_ok, rework, created_at)
select pg_temp.i(c), pg_temp.i('B'), t::public.studio_type, 'Kpi ' || c, s::public.studio_stage, pg_temp.i('dev'), sd::date, br is not null, pg_temp.at(br), '2025-03-31', de::date, u, h, w, pg_temp.at('02-10 10:00')
from (values ('S1', 'shoot', 'edit',      '2025-03-04', '03-03 18:00', null, null, null, false),
             ('S2', 'shoot', 'scheduled', '2025-03-05', '03-05 09:00', null, null, null, false),     -- the brief came on the day itself
             ('S3', 'shoot', 'cancelled', '2025-03-06', null, null, null, null, false),
             ('S4', 'photo', 'scheduled', '2025-03-06', null, null, null, null, false),              -- no shoot
             ('S5', 'shoot', 'delivered', '2025-03-06', '03-01 10:00', '2025-03-12', 'https://example.test/s5', true, false),   -- 6 days
             ('S6', 'photo', 'delivered', '2025-03-01', null, '2025-03-10', 'https://example.test/s6', false, true),            -- 9 days
             ('S7', 'shoot', 'delivered', '2025-03-02', '02-20 10:00', '2025-03-04', null, true, false),                        -- 2 days
             ('S8', 'design', 'delivered', null, null, '2025-03-11', 'https://example.test/s8', true, false)) v(c, t, s, sd, br, de, u, h, w);

-- ---- reviews ---- The review time is 1 working day of 9 hours (09:30 to 18:30); the lead works Monday to Saturday.
insert into public.reviews (id, record_type, record_id, round, reviewer_id, decision, score, kind, submitted_at, decided_at, created_at)
select pg_temp.i(c), t, pg_temp.i(r), n, pg_temp.i('lead'), d::public.review_decision, sc, k, pg_temp.at(su), pg_temp.at(de), pg_temp.at(de)
from (values
  ('R1', 'task', 'T1', 1, 'approved', 4, 'internal', '03-04 10:00', '03-04 18:30'),              -- due Thursday 10:00, after the holiday
  ('R2', 'task', 'T3', 1, 'changes_requested', null, 'internal', '03-03 09:30', '03-05 10:00'),  -- due Monday 18:30: late
  ('R3', 'task', 'T3', 2, 'approved', 5, 'internal', '03-05 20:00', '03-06 09:45'),              -- due Thursday 18:30
  ('R4', 'content_item', 'C1', 1, 'approved', null, 'internal', '03-07 09:30', '03-07 17:00'),
  ('R5', 'content_item', 'C2', 1, 'changes_requested', null, 'internal', '03-07 12:00', '03-08 13:00'),  -- due Saturday 12:00: late
  ('R6', 'studio_item', 'S1', 1, 'changes_requested', null, 'internal', '03-10 09:30', '03-10 10:00'),
  ('R7', 'studio_item', 'S5', 1, 'approved', null, 'internal', '03-11 09:30', '03-11 10:00'),
  ('R8', 'studio_item', 'S6', 1, 'approved', null, 'client', null, '03-09 10:00')) v(c, t, r, n, d, sc, k, su, de);

-- ---- daily updates ---- anu owes Mon, Tue, Thu and Sat (Wed is the holiday, Friday she is on leave); ben Mon, Tue, Thu, Fri.
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status, created_at) values (pg_temp.i('L1'), pg_temp.i('anu'), '2025-03-07', '2025-03-07', 'casual', 'approved', pg_temp.at('03-01 10:00')),
  (pg_temp.i('L2'), pg_temp.i('ben'), '2025-03-07', '2025-03-07', 'casual', 'pending', pg_temp.at('03-01 10:00'));
insert into public.daily_updates (id, person_id, work_date, submitted_at, is_late, created_at)
select pg_temp.i('U' || p || d), pg_temp.i(p), ('2025-' || d)::date, pg_temp.at(s), l, pg_temp.at(d || ' 09:00')
from (values ('anu', '03-03', '03-03 18:50', false), ('anu', '03-04', '03-04 21:00', true), ('anu', '03-05', '03-05 18:00', false), ('anu', '03-06', '03-06 18:00', false),
             ('ben', '03-03', '03-03 18:00', false), ('ben', '03-04', '03-04 18:00', false), ('ben', '03-06', null, null)) v(p, d, s, l);

-- ---- blockers ----
insert into public.blockers (id, task_id, project_id, raised_by, owner_id, impact, next_action, review_on, status, resolved_at, created_at)
select pg_temp.i(c), pg_temp.i(t), pg_temp.i(p), pg_temp.i('anu'), pg_temp.i('lead'), im, 'Call them', rv::date, s::public.blocker_status, pg_temp.at(re), pg_temp.at('03-01 10:00')
from (values ('B1', 'T5', null, 'Stops the post', '2025-03-10', 'open', null), ('B2', 'T5', null, 'Stops the post', null, 'open', null),
             ('B3', 'T5', null, null, null, 'resolved', '03-05 10:00'), ('B4', null, null, '  ', '2025-03-10', 'open', null),  -- no task: where anu works
             ('B5', null, 'PT', 'Stops the release', '2025-03-10', 'open', null)) v(c, t, p, im, rv, s, re);

-- ---- remarks, issues, handoffs, reports ----
insert into public.threads (id, record_type, record_id, page_key, record_label, type, status, department_id, assignee_id, due_at, created_at)
select pg_temp.i(c), 'task', pg_temp.i('T1'), 'tasks', 'Kpi', t::public.thread_type, s::public.thread_status, pg_temp.dept('social_media'), pg_temp.i(a), pg_temp.at(due), pg_temp.at(cr)
from (values ('F1', 'feedback', 'resolved', 'lead', '03-12 18:30', '03-10 10:00'), ('F2', 'feedback', 'answered', 'lead', '03-13 18:30', '03-11 10:00'),
             ('F3', 'feedback', 'cancelled', 'lead', '03-13 18:30', '03-11 10:00'),
             ('Q1', 'question', 'open', 'anu', '03-04 12:00', '03-03 10:00'), ('Q2', 'question', 'open', 'anu', '03-05 12:00', '03-03 10:00'),
             ('Q3', 'instruction', 'resolved', 'anu', '03-06 12:00', '03-03 10:00'), ('Q4', 'question', 'cancelled', 'anu', '03-06 12:00', '03-03 10:00'),
             ('Q5', 'question', 'open', 'anu', '03-06 12:00', '03-03 10:00'), ('Q6', 'note', 'open', 'anu', '03-06 12:00', '03-03 10:00')) v(c, t, s, a, due, cr);
insert into public.thread_messages (id, thread_id, author_id, body, kind, created_at)
select pg_temp.i(c), pg_temp.i(t), pg_temp.i(a), 'Fictional', 'message', pg_temp.at(x)
from (values ('m1', 'Q1', 'lead', '03-03 10:00'), ('m2', 'Q1', 'anu', '03-04 09:00'), ('m3', 'Q1', 'lead', '03-04 09:30'),   -- answered, then asked again
             ('m4', 'Q2', 'lead', '03-03 10:00'), ('m5', 'Q2', 'anu', '03-06 09:00'),                                        -- answered late
             ('m6', 'Q5', 'anu', '03-03 10:00')) v(c, t, a, x);                                                              -- she opened it herself: no answer
insert into public.client_issues (id, brand_id, raised_on, summary, department_id, due_at, status, created_at)
select pg_temp.i(c), pg_temp.i(b), pg_temp.at('03-05 10:00'), 'Fictional', pg_temp.dept('social_media'), pg_temp.at('03-06 10:00'), s::public.issue_status, pg_temp.at('03-05 10:00')
from (values ('I1', 'B', 'open'), ('I2', 'B', 'resolved'), ('I3', 'BI', 'open'), ('I4', 'B', 'cancelled')) v(c, b, s);
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, accepted_at, notes_complete, created_at)
select pg_temp.i(c), pg_temp.dept('social_media'), pg_temp.dept('studio'), pg_temp.i('anu'), '2025-03-05', s::public.handoff_status, case when s <> 'requested' then pg_temp.at('03-04 10:00') end, n, pg_temp.at('03-01 10:00')
from (values ('H1', 'accepted', true), ('H2', 'done', false), ('H3', 'requested', false)) v(c, s, n);
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, sent_at, summary, created_at)
select pg_temp.i(c), pg_temp.i(b), 'monthly', sv, date '2025-02-01' + row_number() over ()::int, '2025-02-28', pg_temp.at('03-05 18:30'), pg_temp.at(se), su, pg_temp.at('03-01 10:00')
from (values ('RS1', 'B', 'social', '03-05 18:30', null), ('RS2', 'B', 'social', '03-05 19:00', 'Fine'), ('RS3', 'B', 'all', '03-04 10:00', 'Fine'),   -- the brand has Social media, not SEO
             ('RS4', 'BI', 'social', null, null), ('RS5', 'B', 'ads', null, null),
             ('RQ1', 'B', 'seo', '03-05 10:00', 'Fine'), ('RQ2', 'B', 'seo', '03-05 10:00', ' ')) v(c, b, sv, se, su);

-- ---- social numbers ---- The 90 days before March are 1 December to 28 February.
insert into public.social_accounts (id, brand_id, platform, handle, created_at) values
  (pg_temp.i('IG'), pg_temp.i('B'), 'instagram', '@kpid', '2024-11-01'), (pg_temp.i('FB'), pg_temp.i('B'), 'facebook', 'kpid', '2024-11-01'),
  (pg_temp.i('WA'), pg_temp.i('B'), 'whatsapp', 'kpid', '2024-11-01');
insert into public.social_metrics_daily (social_account_id, date, reach, engagements, saves, shares)
select pg_temp.i('IG'), d::date, case when d < '2025-03-01' then 100 else 150 end, case when d < '2025-03-01' then 10 else 30 end, case when d < '2025-03-01' then 2 else 1 end, 1
from generate_series('2024-12-01'::timestamp, '2025-03-31', '1 day') d;
insert into public.social_metrics_daily (social_account_id, date, reach)
select pg_temp.i('FB'), d::date, 50 from generate_series('2024-12-01'::timestamp, '2025-03-31', '1 day') d;

-- ---- ads ---- in paise. AM Meta leads, AG Google leads with the client's CRM, AS Meta sales, AT Meta traffic.
insert into public.ad_accounts (id, brand_id, platform, external_id, objective, monthly_budget, connection_status, last_synced_at, created_at)
select pg_temp.i(c), pg_temp.i('B'), p::public.ad_platform, x, o::public.ad_objective, b, 'connected', pg_temp.at('04-20 00:47'), '2024-11-01'
from (values ('AM', 'meta', '900000001', 'leads', 31000000), ('AG', 'google', '900000002', 'leads', 31000000), ('AS', 'meta', '900000003', 'sales', 3100000),
             ('AT', 'meta', '900000004', 'traffic', 620000)) v(c, p, x, o, b);
-- P3-T02 adds the time of the first nightly read; before it is merged there is no such column.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ad_accounts' and column_name = 'history_read_at') then
    execute 'update public.ad_accounts set history_read_at = last_synced_at';
  end if;
end $$;
insert into public.ad_campaigns (id, ad_account_id, external_id, name, status, planned_launch_on, launched_on, priority, created_at)
select pg_temp.i(c), pg_temp.i(a), '80000' || c, 'Kpi ' || c, s, pl::date, la::date, pr, pg_temp.at('02-20 10:00')
from (values ('C10', 'AM', 'ACTIVE', '2025-03-04', '2025-03-04', true), ('C11', 'AS', 'ACTIVE', '2025-03-05', '2025-03-06', true),
             ('C12', 'AG', 'PAUSED', '2025-03-06', null, true), ('C13', 'AG', 'ARCHIVED', '2025-03-07', null, false)) v(c, a, s, pl, la, pr);
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, leads, purchases, revenue, results)
select pg_temp.i('AM'), d::date, 100000, 1000, 2, 0, 0, 2 from generate_series('2025-03-03'::timestamp, '2025-03-09', '1 day') d;
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, leads, purchases, revenue, results, qualified_leads) values
  (pg_temp.i('AM'), '2025-03-01', 8300000, 1000, 2, 0, 0, 2, null),
  (pg_temp.i('AG'), '2025-03-03', 200000, 1000, 2, 0, 0, 2, 1), (pg_temp.i('AG'), '2025-03-04', 200000, 1000, 2, 0, 0, 2, 1), (pg_temp.i('AG'), '2025-03-05', 200000, 1000, 0, 0, 0, 0, null),
  (pg_temp.i('AS'), '2025-03-03', 500000, 1000, 0, 5, 2000000, 5, null), (pg_temp.i('AS'), '2025-03-04', 500000, 1000, 0, 0, 0, 0, null), (pg_temp.i('AS'), '2025-03-20', 1000000, 1000, 0, 2, 6000000, 2, null),
  (pg_temp.i('AT'), '2025-03-03', 100000, 1000, 0, 0, 0, 50, null);
-- The same money again, by campaign.
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, leads, purchases, revenue, results)
select pg_temp.i('AM'), pg_temp.i('C10'), d::date, 100000, 1000, 2, 0, 0, 2 from generate_series('2025-03-04'::timestamp, '2025-03-09', '1 day') d;
insert into public.tracking_checks (id, ad_account_id, checked_on, pixel_ok, capi_ok, events_ok, created_at) values
  (pg_temp.i('K1'), pg_temp.i('AM'), '2025-03-04', true, true, true, pg_temp.at('03-04 10:00')), (pg_temp.i('K2'), pg_temp.i('AM'), '2025-03-06', true, false, true, pg_temp.at('03-06 10:00')),
  (pg_temp.i('K3'), pg_temp.i('AS'), '2025-03-05', true, true, true, pg_temp.at('03-05 10:00'));
insert into public.ad_change_log (id, ad_account_id, change, reason, result, at, created_at)
select pg_temp.i(c), pg_temp.i(a), 'Fictional', 'Too dear', r, pg_temp.at(x), pg_temp.at(x)
from (values ('G1', 'AM', 'Cheaper', '03-04 10:00'), ('G2', 'AM', 'No change', '03-05 10:00'), ('G3', 'AM', null, '03-06 10:00'), ('G4', 'AS', 'Better', '03-06 10:00'), ('G5', 'AS', 'Better', '03-10 10:00')) v(c, a, r, x);

-- ---- SEO ---- Clicks are known for March 2024; sessions only since December.
insert into public.seo_sites (id, brand_id, domain, created_at) values (pg_temp.i('W'), pg_temp.i('B'), 'kpid.example', '2024-01-01');
insert into public.seo_metrics_daily (site_id, date, clicks, organic_sessions, organic_conversions)
select pg_temp.i('W'), d::date, case when d < '2025-01-01' then 10 else 20 end, case when d >= '2025-03-01' then 30 when d >= '2024-12-01' then 15 end, case when d >= '2025-03-01' then 1.5 end
from generate_series('2024-03-01'::timestamp, '2025-03-31', '1 day') d;
insert into public.seo_keywords (id, site_id, keyword, target_position, current_position, last_checked_on, created_at)
select pg_temp.i(c), pg_temp.i('W'), lower('kpi ' || c), 10, p, '2025-03-28', pg_temp.at('01-10 10:00') from (values ('W1', 5), ('W2', 10), ('W3', 12)) v(c, p);
insert into public.seo_issues (id, site_id, title, priority, agreed_for_month, status, fixed_on, created_at)
select pg_temp.i(c), pg_temp.i('W'), 'Kpi ' || c, p, '2025-03-01', s::public.seo_issue_status, f::date, pg_temp.at('02-20 10:00')
from (values ('X1', true, 'fixed', '2025-03-20'), ('X2', true, 'open', null), ('X3', true, 'fixed', '2025-04-02'), ('X4', false, 'fixed', '2025-03-10')) v(c, p, s, f);

-- ---- influencer ----
insert into public.influencer_campaigns (id, brand_id, name, objective, status, created_at) values (pg_temp.i('Z'), pg_temp.i('B'), 'Kpi campaign', 'Sales', 'live', pg_temp.at('01-10 10:00'));
insert into public.creators (id, name, handle, platform, sector_id, created_at)
select pg_temp.i('n' || n), 'Kpi ' || n, 'kpid' || n, case when n = 6 then 'youtube' else 'instagram' end::public.social_platform, (select id from public.sectors order by id limit 1), pg_temp.at('01-10 10:00')
from generate_series(1, 6) n;
insert into public.campaign_creators (id, campaign_id, creator_id, status, due_on, received_on, disclosure_ok, approved, usage_rights_until, rights_doc_url, reach, engagements, clicks, leads, created_at)
select pg_temp.i('N' || n), pg_temp.i('Z'), pg_temp.i('n' || n), s::public.creator_status, d::date, r::date, dis, app, ur::date, doc, rea, eng, cli, lea, pg_temp.at('02-10 10:00')
from (values (1, 'live', '2025-03-05', '2025-03-04', true, true, '2026-03-01', 'https://example.test/r1', 1000, 100, 10, 3),
             (2, 'submitted', '2025-03-08', null, null, null, null, null, null, null, null, null), (3, 'rejected', null, null, null, null, null, null, null, null, null, null),
             (4, 'shortlisted', null, null, null, null, null, null, null, null, null, null),
             (5, 'content_received', '2025-03-06', '2025-03-07', null, null, '2026-03-01', null, null, null, null, null),
             (6, 'paid', '2025-03-07', '2025-03-07', false, null, '2026-03-01', 'https://example.test/r6', 500, null, null, 1)) v(n, s, d, r, dis, app, ur, doc, rea, eng, cli, lea);
insert into public.creator_outreach (id, creator_id, by_id, at, responded, created_at)
select pg_temp.i(c), pg_temp.i(k), pg_temp.i('anu'), pg_temp.at(x), r, pg_temp.at(x)
from (values ('O1', 'n1', '03-03 10:00', false), ('O2', 'n1', '03-06 10:00', true), ('O3', 'n2', '03-06 10:00', false), ('O4', 'n3', '03-10 10:00', true)) v(c, k, x, r);

-- ---- AI and Tech ----
insert into public.evaluations (id, project_id, metric, value, target, run_at, created_at)
select pg_temp.i(c), pg_temp.i(p), m, v, t, pg_temp.at(x), pg_temp.at(x)
from (values ('E1', 'PA', 'Accuracy', 0.5, 0.8, '03-10 10:00'), ('E2', 'PA', 'accuracy', 0.9, 0.8, '03-20 10:00'), ('E3', 'PA2', 'accuracy', 0.6, 0.8, '03-20 10:00'),
             ('E4', 'PA', 'groundedness', 0.7, 0.7, '03-20 10:00'), ('E5', 'PT', 'accuracy', 0.1, 0.8, '03-20 10:00')) v(c, p, m, v, t, x);
insert into public.defects (id, project_id, title, severity, status, reported_on, due_on, resolved_on, created_at)
select pg_temp.i(c), pg_temp.i(p), 'Kpi ' || c, s::public.severity, st, r::date, d::date, f::date, r::timestamptz
from (values ('D1', 'PA', 'critical', 'open', '2025-03-08', null, null), ('D2', 'PA', 'high', 'open', '2025-03-01', null, null), ('D3', 'PA', 'high', 'fixed', '2025-02-20', null, '2025-03-05'),
             ('D4', 'PA', 'medium', 'open', '2025-03-01', null, null), ('D5', 'PA', 'high', 'closed', '2025-03-04', null, '2025-03-12'),
             ('DT1', 'PT', 'critical', 'fixed', '2025-03-03', '2025-03-05', '2025-03-05'), ('DT2', 'PT', 'high', 'fixed', '2025-03-03', '2025-03-06', '2025-03-07'),
             ('DT3', 'PT', 'high', 'open', '2025-03-03', '2025-03-07', null), ('DT4', 'PT', 'medium', 'open', '2025-03-03', '2025-03-07', null)) v(c, p, s, st, r, d, f);
insert into public.releases (id, project_id, version, released_at, rolled_back, caused_incident, created_at)
select pg_temp.i(c), pg_temp.i(p), c, pg_temp.at('03-10 09:00'), b, x, pg_temp.at('03-10 09:00')
from (values ('RA1', 'PA', false, false), ('RA2', 'PA', true, false), ('RA3', 'PA', false, true),
             ('RT1', 'PT', false, false), ('RT2', 'PT', false, true), ('RT3', 'PT', false, true), ('RT4', 'PT', true, false)) v(c, p, b, x);
insert into public.incidents (id, project_id, severity, started_at, restored_at, release_id, created_at)
select pg_temp.i(c), pg_temp.i(p), s::public.severity, pg_temp.at(a), pg_temp.at(b), pg_temp.i(r), pg_temp.at(a)
from (values ('IN1', 'PT', 'critical', '03-10 10:00', '03-10 11:00', 'RT2'), ('IN2', 'PT', 'critical', '03-12 23:00', '03-13 01:00', null), ('IN3', 'PT', 'medium', '03-11 10:00', '03-11 10:30', 'RT3'),
             ('IN4', 'PT', 'high', '03-20 10:00', null, null), ('IN5', 'PA', 'medium', '03-11 10:00', '03-11 10:30', 'RA3')) v(c, p, s, a, b, r);
set local session_replication_role = origin;

-- =====================================================================================================
-- Every KPI: the registry, before the first record, and one scorecard for the department and its lead
-- =====================================================================================================
select is((select count(*)::int from kpi.registry_delivery()), 55, 'registry_delivery: the 55 KPIs');
select is_empty($$ select d.code from public.kpi_definitions d where d.role in ('team_lead', 'employee') and not d.retired and d.code not in (select r.code from kpi.registry_delivery() r union all select r.code from kpi.registry_prototype() r) $$, 'none of the Team Lead and employee KPIs is missing');
select is_empty($$ select r.code from kpi.registry_delivery() r where r.snapshot $$, 'none reads only how things are now');
create temp table span on commit drop as select r.code, s.f, s.t, case when r.code like 'EMP%' then 'person:anu' else pg_temp.home(r.code) end as who from kpi.registry_delivery() r cross join lateral pg_temp.span(r.code) s;
select is(array(select code || ' ' || pg_temp.got(code, who, '2023-01-01', '2023-01-31') from span where code not like 'EMP%' order by code),
  array(select code || ' -/- - [0] incomplete' from span where code not like 'EMP%' order by code), 'a month before anything was recorded: no KPI has a number, none says 0');
select is(array(select code || ' ' || pg_temp.got(code, who, '2025-01-01', '2025-01-03') from span where code like 'EMP%' order by code),
  '{EMP-01 -/- - [0] incomplete,EMP-02 -/- - [0] incomplete,EMP-03 -/- - [0] incomplete,EMP-04 -/- - [0] incomplete,EMP-05 -/- - [0] incomplete,EMP-06 -/- - [0] incomplete}'::text[], 'the same for the employee');
select is(array(select code || ' ' || pg_temp.got(code, who, '2025-08-04', '2025-08-04') from span
                where code not in ('TL-04', 'EMP-04', 'TL-05', 'AI-04', 'TEC-06', 'SOC-04', 'SEO-02', 'SEO-03', 'SEO-04', 'ADS-02', 'ADS-03', 'ADS-05', 'ADS-06', 'ADS-07') order by code),
          array(select code || ' 0/' || case when code in ('TL-07', 'TEC-04') then '- 0' else '0 -' end || ' [0] complete' from span
                where code not in ('TL-04', 'EMP-04', 'TL-05', 'AI-04', 'TEC-06', 'SOC-04', 'SEO-02', 'SEO-03', 'SEO-04', 'ADS-02', 'ADS-03', 'ADS-05', 'ADS-06', 'ADS-07') order by code),
  'a day on which nothing was due: 0 of 0 and no value (a count is 0), complete');
select is(array(select code || ' ' || pg_temp.got(code, case when who = 'department:social_media' then 'person:lead' else 'person:lead2' end) from span where code !~ '^(EMP|TL)' order by code),
          array(select code || ' ' || pg_temp.got(code, who) from span where code !~ '^(EMP|TL)' order by code), 'a department''s 42 KPIs: its Team Lead reads the same number');
select is(array(select code || ' ' || pg_temp.got(code, 'person:lead') from span where code like 'TL%' order by code),
          array(select code || ' ' || pg_temp.got(code, 'department:social_media') from span where code like 'TL%' order by code), 'and the same for the common ones of a lead with one department');

-- =====================================================================================================
-- Team Leads
-- =====================================================================================================
-- MS1 kept; MS2 accepted a day late; MS3 open; MS4 cancelled before it was due.
select is(pg_temp.got('TL-01'), '1/3 33.33 [3] complete', 'TL-01: 1 of 3 milestones in time');
select is(pg_temp.got('TL-01', 'department:ai'), '0/2 0 [2] complete', 'TL-01: accepted two days late is late');
select is(pg_temp.got('TL-01', 'person:lead2'), '1/3 33.33 [3] complete', 'TL-01: a lead of several departments: MA1, MA2 and MT1 together, 1 of 3, not an average of 0 and 100');
select is(pg_temp.with($$update public.milestones set accepted_at = null where id = pg_temp.i('MS1')$$, 'TL-01'), '0/2 0 [2] incomplete', 'TL-01: accepted with no time: left out, incomplete');
-- T1 (2) exactly on time, T3 (3) on time; T2 (8) late, T5 (1) open; T4 cancelled: 5 of 14 points.
select is(pg_temp.got('TL-02'), '5/14 35.71 [4] complete', 'TL-02: 5 of 14 effort points');
select is(pg_temp.with($$update public.tasks set closed_at = null where id = pg_temp.i('T3')$$, 'TL-02'), '2/11 18.18 [3] incomplete', 'TL-02: closed with no time: left out, incomplete');
-- First rounds in March: T1 yes, T3 no, C1 yes, C2 no. T3's second round does not count.
select is(pg_temp.got('TL-03'), '2/4 50 [4] complete', 'TL-03: 2 of 4 first reviews approved');
select is(pg_temp.got('TL-03', 'department:studio'), '1/2 50 [2] complete', 'TL-03: Studio: the client''s answer on S6 is no review of ours');
-- anu 2 of 4 (late on Tuesday, nothing on Saturday), ben 2 of 4 (a draft on Thursday, nothing on Friday: his leave is not approved).
select is(pg_temp.got('TL-04'), '4/8 50 [7] complete', 'TL-04: 4 of 8 updates; the 5 sent and the 2 people who missed one');
select is(pg_temp.with($$update public.daily_updates set is_late = null where id = pg_temp.i('Uanu03-04')$$, 'TL-04'), '4/7 57.14 [6] incomplete', 'TL-04: sent, and not known whether in time: left out, incomplete');
select is(pg_temp.with($$delete from public.holidays$$, 'TL-04'), '5/10 50 [8] complete', 'TL-04: without the holiday both owe Wednesday too');
-- Sunday night: B1 has everything; B2 no review day; B4 an empty impact; B3 is resolved.
select is(pg_temp.got('TL-05'), '1/3 33.33 [3] complete', 'TL-05: 1 of 3 open blockers has all four');
select is(pg_temp.got('TL-05', 'department:tech'), '1/1 100 [1] complete', 'TL-05: a blocker of a project is its department''s');
select is(pg_temp.got('TL-05', null, '2025-03-04', '2025-03-04'), '1/4 25 [4] complete', 'TL-05: on Tuesday B3 was still open');
select is(pg_temp.with($$update public.blockers set resolved_at = null where id = pg_temp.i('B3')$$, 'TL-05'), '1/3 33.33 [3] incomplete', 'TL-05: resolved with no time: incomplete');
-- In time: T1, T3's second round, C1. Late: T3's first, C2; T6 waits since Thursday 09:30 (due 18:30).
select is(pg_temp.got('TL-06'), '3/6 50 [5] complete', 'TL-06: 3 of 6 submissions; the one that waits counts');
select is(pg_temp.with($$update public.reviews set submitted_at = null where id = pg_temp.i('R4')$$, 'TL-06'), '2/5 40 [4] incomplete', 'TL-06: a review and nobody knows when it was handed in: incomplete');
select is(pg_temp.with($$update public.people set working_days = '{1,2,3,4,5}' where id = pg_temp.i('lead')$$, 'TL-06'), '3/5 60 [4] complete', 'TL-06: a reviewer who does not work on Saturday has C2 until Monday');
select is(pg_temp.with($$update public.settings set value = '2' where key = 'review_sla_working_days'$$, 'TL-06'), '3/5 60 [4] complete', 'TL-06: with 2 days T1, T3''s second round and C1 are in time; T3''s first is still late, T6 waits past Friday, and C2 has until Monday');
select is(array[pg_temp.with($$update public.reviews set decided_at = pg_temp.at('03-08 12:00') where id = pg_temp.i('R5')$$, 'TL-06'),
                pg_temp.with($$update public.reviews set decided_at = pg_temp.at('03-08 12:00') + interval '1 microsecond' where id = pg_temp.i('R5')$$, 'TL-06')],
  '{4/6 66.67 [5] complete,3/6 50 [5] complete}'::text[], 'TL-06: C2 reviewed exactly when its time was up is in time; a moment later it is not');
select is(array[pg_temp.got('TL-07'), pg_temp.split('TL-07')], '{4/- 4 [4] complete,"feedback:open=1/2, feedback:closed=1/2, client_issues:open=1/2, client_issues:closed=1/2"}'::text[],
  'TL-07: 2 feedback remarks and 2 issues; not the cancelled ones, nor the one of our own brand');

-- =====================================================================================================
-- Employees
-- =====================================================================================================
select is(array[pg_temp.got('EMP-01', 'person:anu'), pg_temp.got('EMP-01', 'person:ben')], '{2/10 20 [2] complete,3/4 75 [2] complete}'::text[], 'EMP-01: 2 of 10 points; 3 of 4');
select is(pg_temp.with($$update public.tasks set approved_at = null where id = pg_temp.i('T1')$$, 'EMP-01', 'person:anu'), '0/8 0 [1] incomplete', 'EMP-01: approved with no time: incomplete');
-- P5-L5: a task that falls due on a day its person does not work is nobody's lateness.
select is(array[pg_temp.with($$insert into public.holidays (day, name) values ('2025-03-06', 'Fictional')$$, 'EMP-01', 'person:anu'), pg_temp.with($$update public.leave_requests set status = 'approved' where id = pg_temp.i('L2')$$, 'EMP-01', 'person:ben'),
                pg_temp.with($$update public.people set working_days = '{1,2,3,4}' where id = pg_temp.i('ben')$$, 'EMP-01', 'person:ben')], '{2/2 100 [1] complete,3/3 100 [1] complete,3/3 100 [1] complete}'::text[],
  'EMP-01: a holiday, approved leave and a day off are in neither sum');
-- T2 was handed in on time and closed late; T3 was closed in time and never handed in.
select is(array[pg_temp.got('EMP-02', 'person:anu'), pg_temp.got('EMP-02', 'person:ben')], '{2/2 100 [2] complete,1/2 50 [2] complete}'::text[], 'EMP-02: handed in by the due time');
select is(pg_temp.with($$update public.tasks set closed_at = null where id = pg_temp.i('T3')$$, 'EMP-02', 'person:ben'), '0/1 0 [1] incomplete', 'EMP-02: finished, no time at all: incomplete');
select is(array[pg_temp.got('EMP-03', 'person:anu'), pg_temp.split('EMP-03', 'person:anu')], '{2/2 100 [2] complete,"score_points:total=4, score_reviews:total=1"}'::text[], 'EMP-03: T1 and C1 passed first time; one score, 4');
select is(array[pg_temp.got('EMP-03', 'person:ben'), pg_temp.split('EMP-03', 'person:ben')], '{0/2 0 [2] complete,"score_points:total=5, score_reviews:total=1"}'::text[], 'EMP-03: the 5 of the second round is a score, not a first pass');
select is(array[pg_temp.got('EMP-04', 'person:anu'), pg_temp.got('EMP-04', 'person:ben')], '{2/4 50 [4] complete,2/4 50 [3] complete}'::text[], 'EMP-04: 2 of 4 each');
select is(pg_temp.with($$update public.leave_requests set status = 'approved' where id = pg_temp.i('L2')$$, 'EMP-04', 'person:ben'), '2/3 66.67 [3] complete', 'EMP-04: approved leave is no day due');
select is(pg_temp.with($$update public.daily_updates set is_late = null where person_id = pg_temp.i('anu')$$, 'EMP-04', 'person:anu'), '0/1 0 [1] incomplete', 'EMP-04: lateness not known: incomplete');
-- T2 has its link; H1 complete notes, H2 not; H3 was never accepted.
select is(array[pg_temp.got('EMP-05', 'person:anu'), pg_temp.split('EMP-05', 'person:anu')], '{2/3 66.67 [3] complete,"handoffs:complete=1/2, handoffs:not_complete=1/2, tasks:complete=1/1"}'::text[], 'EMP-05: 2 of 3');
select is(pg_temp.got('EMP-05', 'person:ben'), '0/1 0 [1] complete', 'EMP-05: a closed task without a link');
select is(pg_temp.with($$update public.handoffs set notes_complete = null where id = pg_temp.i('H1')$$, 'EMP-05', 'person:anu'), '1/2 50 [2] incomplete', 'EMP-05: notes not judged: incomplete');
-- Q1 answered in time and asked again; Q3 resolved; Q2 late; Q5 only her own opening message; Q4 cancelled, Q6 a note.
select is(pg_temp.got('EMP-06', 'person:anu'), '2/4 50 [4] complete', 'EMP-06: 2 of 4 remarks');
select is(array[pg_temp.with($$update public.thread_messages set removed_at = pg_temp.at('03-04 11:00') where id = pg_temp.i('m2')$$, 'EMP-06', 'person:anu'),
                pg_temp.with($$update public.thread_messages set removed_at = pg_temp.at('03-04 13:00') where id = pg_temp.i('m2')$$, 'EMP-06', 'person:anu')],
  '{1/4 25 [4] complete,2/4 50 [4] complete}'::text[], 'EMP-06: an answer taken back before the reply-by time is no answer; one taken back later was there in time');
select is(pg_temp.got('EMP-06', 'person:ben'), '0/0 - [0] complete', 'EMP-06: no remark was due for him: no value, not 0');

-- =====================================================================================================
-- Social media
-- =====================================================================================================
-- P1 on its day; P2 the day after; P3 not published. P4 was not approved, P5 cancelled.
select is(pg_temp.got('SOC-01'), '1/3 33.33 [3] complete', 'SOC-01: 1 of 3 approved posts on their day');
select is(pg_temp.with($$update public.content_items set published_at = null where id = pg_temp.i('P1')$$, 'SOC-01'), '0/2 0 [2] incomplete', 'SOC-01: published with no time: incomplete');
select is(pg_temp.with($$update public.content_items set published_at = pg_temp.at('03-03 23:00') where id = pg_temp.i('P1')$$, 'SOC-01'), '0/3 0 [3] complete', 'SOC-01: a day early is not the planned day');
-- Deadlines in the week: P1 to P6 without the cancelled P5; P4 was still in production.
select is(pg_temp.got('SOC-02'), '4/5 80 [5] complete', 'SOC-02: 4 of 5 approved a day before');
select is(pg_temp.with($$update public.content_items set created_at = pg_temp.at('03-04 09:00') where id = pg_temp.i('P1')$$, 'SOC-02'), '3/4 75 [4] complete', 'SOC-02: a post planned only on the day it went out is left out, neither right nor wrong');
select is(pg_temp.with($$update public.content_items set created_at = pg_temp.at('03-03 20:00') where id = pg_temp.i('P1')$$, 'SOC-02'), '3/5 60 [5] complete', 'SOC-02: filed the evening before: not approved a day before');
select is(pg_temp.got('SOC-03'), '1/2 50 [2] complete', 'SOC-03: 1 of 2 first reviews of posts');
-- Instagram, March against the 90 days: reach 31 x 150 against 31 x 100; engagements 930 against 4650 x 10%; saves 31
-- against 62; shares 31 against 31. Facebook: reach 1550 against 1550, no other figure. WhatsApp has no connection.
select is(array[pg_temp.got('SOC-04'), pg_temp.split('SOC-04')], array['-/0 - [2] complete',
  'status:split_only=1, engagement_rate:instagram=930/465, reach:facebook=1550/1550, reach:instagram=4650/3100, saves:instagram=31/62, shares:instagram=31/31'],
  'SOC-04: each platform and metric apart, and no number for all');
select is(pg_temp.with($$delete from public.social_metrics_daily where social_account_id = pg_temp.i('FB'); update public.social_metrics_daily set engagements = null, saves = null, shares = null; delete from public.social_accounts where id = pg_temp.i('FB')$$, 'SOC-04'),
  '4650/3100 1.5 [1] complete', 'SOC-04: one platform and one metric: 1.5 times the baseline');
select is(pg_temp.with($$delete from public.social_metrics_daily where date = '2025-03-31'$$, 'SOC-04', null, 'split'),
  'status:split_only=1, engagement_rate:instagram=900/450, reach:facebook=1500/1500, reach:instagram=4500/3000, saves:instagram=30/60, shares:instagram=30/30, left_out:last_days=5', 'SOC-04: the last day is not in yet: 30 days against 30');
select is(pg_temp.with($$delete from public.social_metrics_daily where date = '2025-03-31'$$, 'SOC-04'), '-/0 - [2] incomplete', 'SOC-04: and incomplete');
select is(pg_temp.with($$delete from public.social_metrics_daily where date = '2025-03-10' and social_account_id = pg_temp.i('IG')$$, 'SOC-04'), '1550/1550 1 [1] incomplete', 'SOC-04: a day missing in the middle: Instagram is left out');
select is(pg_temp.with($$delete from public.social_metrics_daily where date < '2025-02-15'$$, 'SOC-04'), '-/- - [0] incomplete', 'SOC-04: 14 days are no baseline');
select is(pg_temp.with($$delete from public.social_metrics_daily$$, 'SOC-04', null, 'split'), 'left_out:no_numbers=2', 'SOC-04: accounts with no numbers at all are named');
-- RS1 exactly on time, RS3 (all services; the brand has Social media) on time, RS2 half an hour late.
select is(pg_temp.got('SOC-05'), '2/3 66.67 [3] complete', 'SOC-05: 2 of 3 reports in time; not our own brand''s, nor the ads report');
select is(array[pg_temp.got('SOC-06'), pg_temp.split('SOC-06')], '{1/2 50 [2] complete,"checked:by_somebody=1/2, checked:by_nobody=1/2"}'::text[], 'SOC-06: P2 went out wrong; P1 counts as right, and nobody ever touched its tick');
select is(pg_temp.with($$update public.content_items set publish_correct = null where id = pg_temp.i('P1')$$, 'SOC-06'), '0/1 0 [1] incomplete', 'SOC-06: not judged: incomplete');
select is(pg_temp.with($$update public.content_items set published_at = null where id = pg_temp.i('P1')$$, 'SOC-06'), '0/1 0 [1] incomplete', 'SOC-06: published with no time: incomplete');

-- =====================================================================================================
-- Performance ads
-- =====================================================================================================
-- C10 on its day, C11 a day late, C12 not launched; C13 was archived.
select is(pg_temp.got('ADS-01'), '1/3 33.33 [3] complete', 'ADS-01: 1 of 3 campaigns');
select is(pg_temp.with($$update public.ad_campaigns set launched_on = null where id = pg_temp.i('C10')$$, 'ADS-01'), '0/2 0 [2] incomplete', 'ADS-01: it ran, and the first day is not known: incomplete, not a miss');
select is(pg_temp.with($$update public.ad_accounts set last_synced_at = pg_temp.at('03-06 12:00') where id = pg_temp.i('AG')$$, 'ADS-01'), '1/2 50 [2] incomplete', 'ADS-01: the account was not read since: incomplete');
-- 1 to 9 March is 9/31 of the budget. Spent 90,000 of 90,000; 6,000 of 90,000; 10,000 of 9,000; 1,000 of 1,800 rupees.
select is(array[pg_temp.got('ADS-02'), pg_temp.split('ADS-02')], array['10700000/19080000 0.5608 [4] complete',
  'spend:meta=10100000/10700000 inr, expected:meta=10080000/19080000 inr, spend:google=600000/10700000 inr, expected:google=9000000/19080000 inr, accounts:too_slow=2/4, accounts:on_pace=1/4, accounts:too_fast=1/4'],
  'ADS-02: the sums, not the average of the accounts'' ratios; campaigns are not counted on top of their account');
select is(pg_temp.with($$update public.ad_accounts set monthly_budget = null where id = pg_temp.i('AT')$$, 'ADS-02'), '10600000/18900000 0.5608 [3] incomplete', 'ADS-02: no budget: incomplete');
select is(pg_temp.with($$update public.ad_accounts set last_synced_at = pg_temp.at('03-08 12:00') where id = pg_temp.i('AT')$$, 'ADS-02'), '10600000/18900000 0.5608 [3] incomplete', 'ADS-02: not read up to the last day: incomplete');
select is(pg_temp.with($$update public.ad_metrics_daily set spend = null where ad_account_id = pg_temp.i('AT')$$, 'ADS-02'), '10600000/18900000 0.5608 [3] incomplete', 'ADS-02: a day with no spend stored: incomplete');
select is(pg_temp.with($$delete from public.ad_metrics_daily where ad_account_id = pg_temp.i('AM') and campaign_id is null and date = '2025-03-06'$$, 'ADS-02', null, 'split'),
  'spend:meta=1100000/1700000 inr, expected:meta=1080000/10080000 inr, spend:google=600000/1700000 inr, expected:google=9000000/10080000 inr, accounts:too_slow=2/3, accounts:too_fast=1/3, left_out:no_total=1/1', 'ADS-02: a day with campaigns and no account total: the account is left out');
-- An account in dollars: its money is not stored, and 3,000 dollars would not be rupees either.
select is(pg_temp.with($$update public.ad_accounts set currency = 'USD' where id = pg_temp.i('AM')$$, 'ADS-02', null, 'split'),
  'spend:meta=1100000/1700000 inr, expected:meta=1080000/10080000 inr, spend:google=600000/1700000 inr, expected:google=9000000/10080000 inr, accounts:too_slow=2/3, accounts:too_fast=1/3, left_out:not_inr=1/1', 'ADS-02: an account in another currency is never added');
-- The ads pages (P3-T04): a budget from the approved plan, archived accounts, the account's own time zone.
create function pg_temp.plan(p_channel text, p_status text, p_account text, p_then text default 'select 1') returns text language sql as $$
  select pg_temp.with(format('update public.ad_accounts set monthly_budget = null where id = pg_temp.i(%L);
    insert into public.budget_plans (id, brand_id, month, total, splits, status, approved_by, approved_at, created_at) values (pg_temp.i(''BP''), pg_temp.i(''B''), ''2025-03-01'', 31000000,
      jsonb_build_array(jsonb_build_object(''channel'', %L, ''share_pct'', 100, ''amount_paise'', 31000000)), %L, %s, pg_temp.at(''02-25 10:00''))', p_account, p_channel, p_status,
      case p_status when 'approved' then 'pg_temp.i(''lead2''), pg_temp.at(''02-26 10:00'')' else 'null, null' end) || '; ' || p_then, 'ADS-02') $$;
select is(pg_temp.plan('Google ads', 'approved', 'AG'), '10700000/19080000 0.5608 [4] complete', 'ADS-02: no budget of its own: the brand''s approved plan for Google, its only account there');
select is(pg_temp.plan('Google ads', 'draft', 'AG'), '10100000/10080000 1.002 [3] incomplete', 'ADS-02: a draft plan is no budget');
select is(pg_temp.plan('Meta', 'approved', 'AT'), '10600000/18900000 0.5608 [3] incomplete', 'ADS-02: the brand has three Meta accounts: nobody knows which part is whose');
select is(pg_temp.plan('Google ads', 'approved', 'AG', $$set local session_replication_role = origin; update public.ad_accounts set brand_id = pg_temp.i('BI') where id = pg_temp.i('AG')$$),
  '10700000/19080000 0.5608 [4] complete', 'ADS-02: the account given to another brand today: that week it had this brand''s plan');
select is(pg_temp.plan('Google ads', 'approved', 'AG', $$insert into public.ad_accounts (id, brand_id, platform, external_id, objective, archived_at, created_at) values (pg_temp.i('AG2'), pg_temp.i('B'), 'google', '900000009', 'leads', pg_temp.at('02-01 10:00'), '2024-11-01');
  set local session_replication_role = origin; update public.ad_accounts set archived_at = null where id = pg_temp.i('AG2')$$),
  '10700000/19080000 0.5608 [4] complete', 'ADS-02: a second account brought back from the archive today: that week there was one');
select is(pg_temp.with($$delete from public.ad_metrics_daily where ad_account_id = pg_temp.i('AT')$$, 'ADS-02'), '10600000/19080000 0.5556 [4] complete', 'ADS-02: an account that spent nothing is behind its budget');
select is(pg_temp.with($$delete from public.ad_metrics_daily where ad_account_id = pg_temp.i('AT'); alter table public.ad_accounts add column if not exists archived_at timestamptz;
  update public.ad_accounts set archived_at = pg_temp.at('02-20 10:00') where id = pg_temp.i('AT')$$, 'ADS-02'), '10600000/18900000 0.5608 [3] complete', 'ADS-02 with P3-T04: unless it was archived by then');
select is(pg_temp.with($$alter table public.ad_accounts add column if not exists time_zone text default 'Asia/Kolkata';
  update public.ad_accounts set last_synced_at = pg_temp.at('03-10 00:47'), time_zone = case when id = pg_temp.i('AT') then 'America/New_York' else 'Asia/Kolkata' end$$, 'ADS-02'), '10600000/18900000 0.5608 [3] incomplete',
  'ADS-02 with P3-T04: read at 00:47 on the 10th in India, when the 9th was not over in New York');
select is((select count(*)::int from kpi.ads_02('2025-03-03', '2025-03-04') r cross join lateral jsonb_array_elements(r.breakdown) e where e ->> 'by' = 'accounts' and (e ->> 'num')::int > 0), 0,
  'ADS-02: before the 5th no account is called too slow or too fast (as the alert)');
-- Meta 7,000 rupees for 14 platform leads = 500; Google 6,000 for 2 qualified leads = 3,000; sales 10,000 for 5 purchases =
-- 2,000; traffic 1,000 for 50 results = 20.
select is(array[pg_temp.got('ADS-03'), pg_temp.split('ADS-03')], array['-/0 - [4] complete',
  'status:split_only=1, cost_per_result:google_qualified_leads=300000 inr, spend:google_qualified_leads=600000 inr, results:google_qualified_leads=2, cost_per_result:meta_platform_leads=50000 inr, spend:meta_platform_leads=700000 inr, results:meta_platform_leads=14, cost_per_result:meta_purchases=200000 inr, spend:meta_purchases=1000000 inr, results:meta_purchases=5, cost_per_result:meta_traffic=2000 inr, spend:meta_traffic=100000 inr, results:meta_traffic=50'],
  'ADS-03: platforms and kinds of result apart, a lead and a purchase too, and no number for them all');
-- One account left at a time: the others want awareness, which has no result.
create function pg_temp.alone(p_keep text, p_change text default 'select 1') returns text language sql as $$
  select pg_temp.with(format('update public.ad_accounts set objective = ''awareness'' where id <> all (%L::uuid[]); %s', array(select pg_temp.i(k) from unnest(string_to_array(p_keep, ',')) k), p_change), 'ADS-03') $$;
select is(pg_temp.alone('AM'), '700000/14 50000 [1] complete', 'ADS-03: one kind only: 500 rupees a lead, in paise');
select is(pg_temp.alone('AS'), '1000000/5 200000 [1] complete', 'ADS-03: one kind only: 2,000 rupees a purchase');
select is(pg_temp.alone('AM,AG', $$update public.ad_metrics_daily set qualified_leads = null where ad_account_id = pg_temp.i('AG') and date = '2025-03-04'$$), '700000/14 50000 [1] incomplete', 'ADS-03: leads the CRM has not judged: incomplete');
select is(pg_temp.alone('AM,AG', $$update public.ad_accounts set objective = null where id = pg_temp.i('AG')$$), '700000/14 50000 [1] incomplete', 'ADS-03: an account with no objective cannot be placed: incomplete');
select is(pg_temp.alone('AM,AG', $$update public.ad_metrics_daily set leads = null where ad_account_id = pg_temp.i('AM') and date = '2025-03-04'$$), '600000/2 300000 [1] incomplete', 'ADS-03: a day whose leads are not known: incomplete');
select is(pg_temp.alone('AM', $$update public.ad_metrics_daily set leads = 0$$), '700000/0 - [1] complete', 'ADS-03: spend and no lead: no cost per lead, not 0');
select is(pg_temp.alone('AS,AT', $$update public.ad_metrics_daily set results = null where ad_account_id = pg_temp.i('AT')$$), '1000000/5 200000 [1] incomplete', 'ADS-03: results not known: incomplete');
-- 80,000 rupees over 20,000. The average of the days' ratios (4, 0 and 6) would be 3.33.
select is(pg_temp.got('ADS-05'), '8000000/2000000 4 [1] complete', 'ADS-05: ROAS 4, the sum over the sum');
select is(pg_temp.with($$update public.ad_accounts set objective = 'sales' where id = pg_temp.i('AG'); update public.ad_metrics_daily set revenue = 300000, purchases = 1 where ad_account_id = pg_temp.i('AG')$$, 'ADS-05'), '-/0 - [2] complete', 'ADS-05: Meta and Google count revenue by different windows: no ROAS of both');
select is(pg_temp.with($$update public.ad_accounts set objective = 'sales' where id = pg_temp.i('AG'); update public.ad_metrics_daily set revenue = 300000, purchases = 1 where ad_account_id = pg_temp.i('AG')$$, 'ADS-05', null, 'split'),
  'status:split_only=1, roas:google=1.5, revenue:google=900000 inr, spend:google=600000 inr, roas:meta=4, revenue:meta=8000000 inr, spend:meta=2000000 inr', 'ADS-05: each apart');
select is(pg_temp.with($$update public.ad_metrics_daily set revenue = 0 where ad_account_id = pg_temp.i('AS')$$, 'ADS-05'), '-/- - [0] incomplete', 'ADS-05: purchases without any revenue: not reliable, not a ROAS of 0');
select is(pg_temp.with($$update public.ad_metrics_daily set revenue = null where ad_account_id = pg_temp.i('AS') and date = '2025-03-04'$$, 'ADS-05'), '-/- - [0] incomplete', 'ADS-05: a day with no revenue stored: incomplete');
select is(pg_temp.with($$update public.ad_metrics_daily set revenue = 0, purchases = 0 where ad_account_id = pg_temp.i('AS')$$, 'ADS-05'), '0/2000000 0 [1] complete', 'ADS-05: ads that sold nothing: 0 is true');
select is(pg_temp.with($$update public.ad_accounts set currency = 'USD' where id = pg_temp.i('AS')$$, 'ADS-05', null, 'split'), 'left_out:not_inr=1', 'ADS-05: another currency: left out');
select is(pg_temp.with($$alter table public.ad_accounts add column if not exists history_read_at timestamptz; update public.ad_accounts set history_read_at = null$$, 'ADS-05', null, 'split'), 'left_out:not_synced=1', 'ADS-05 with P3-T02: the days before the first nightly read are not all here');
-- C10's account: the check of the 6th found the conversions API broken; C11's is fine; C12 is paused.
select is(pg_temp.got('ADS-06'), '1/2 50 [2] complete', 'ADS-06: the last check counts: 1 of 2');
select is(pg_temp.with($$delete from public.tracking_checks where id = pg_temp.i('K3')$$, 'ADS-06'), '0/1 0 [1] incomplete', 'ADS-06: no check this week: incomplete');
select is(pg_temp.with($$update public.tracking_checks set events_ok = null where id = pg_temp.i('K3')$$, 'ADS-06'), '0/1 0 [1] incomplete', 'ADS-06: a check that is not filled in: incomplete');
-- Two on AM, one on AS with reason and result, for four accounts that ran ads.
select is(pg_temp.got('ADS-07'), '3/4 0.75 [4] complete', 'ADS-07: 3 entries for 4 accounts');
select is(pg_temp.with($$update public.ad_accounts set last_synced_at = null where id = pg_temp.i('AT')$$, 'ADS-07'), '3/3 1 [3] incomplete', 'ADS-07: not known whether an account ran ads: incomplete');

-- =====================================================================================================
-- SEO
-- =====================================================================================================
select is(pg_temp.got('SEO-01'), '1/3 33.33 [3] complete', 'SEO-01: 1 of 3; X3 was fixed in April, X4 was no priority');
select is(pg_temp.with($$alter table public.seo_issues drop constraint if exists seo_issues_fixed_when_fixed; update public.seo_issues set fixed_on = null where id = pg_temp.i('X1')$$, 'SEO-01'), '0/2 0 [2] incomplete', 'SEO-01: fixed with no day: incomplete');
-- Clicks 620 against 310 of March last year; sessions 930 against 15 a day of the three months before, for 31 days: 465.
select is(array[pg_temp.got('SEO-02'), pg_temp.split('SEO-02')], array['-/0 - [1] complete', 'status:split_only=1, clicks:against_last_year=620/310, sessions:against_3_months=930/465'], 'SEO-02: clicks and sessions apart, each with its baseline');
select is(pg_temp.with($$update public.seo_metrics_daily set organic_sessions = null$$, 'SEO-02'), '620/310 2 [1] incomplete', 'SEO-02: no sessions at all: the clicks, and incomplete');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date >= '2025-03-29'$$, 'SEO-02', null, 'split'), 'status:split_only=1, clicks:against_last_year=560/280, sessions:against_3_months=840/420, left_out:last_days=2', 'SEO-02: three days not in yet: the same 28 days of last year');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date = '2025-03-10'$$, 'SEO-02', null, 'split'), 'left_out:days_missing=2', 'SEO-02: a day missing in the middle: left out');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date < '2025-03-01'$$, 'SEO-02', null, 'split'), 'left_out:no_baseline=2', 'SEO-02: nothing to compare with: left out');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date = '2024-03-10'$$, 'SEO-02', null, 'split'), 'status:split_only=1, clicks:against_3_months=620/513.2222, sessions:against_3_months=930/465',
  'SEO-02: last year is not whole: the three months before (31 days of 10 and 59 of 20: 1490 in 90 days, 513.2 for 31)');
select is(pg_temp.got('SEO-03'), '46.5/- 46.5 [1] complete', 'SEO-03: 31 days of 1.5 key events');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date >= '2025-03-29'$$, 'SEO-03'), '42/- 42 [1] incomplete', 'SEO-03: the total so far, incomplete');
select is(pg_temp.with($$delete from public.seo_metrics_daily where date = '2025-03-10'$$, 'SEO-03'), '-/- - [0] incomplete', 'SEO-03: a day missing in the middle: no total');
select is(pg_temp.with($$update public.seo_metrics_daily set organic_conversions = null$$, 'SEO-03'), '-/- - [0] incomplete', 'SEO-03: never read: no value, not 0');
select is(pg_temp.with($$update public.brands set status = 'paused' where id = pg_temp.i('B')$$, 'SEO-03'), '0/0 - [0] complete', 'SEO-03: no site of a brand we work for: no value, not 0');
select is(pg_temp.got('SEO-04'), '2/3 66.67 [1] complete', 'SEO-04: positions 5 and 10 reach 10, 12 does not');
select is(pg_temp.with($$update public.seo_keywords set current_position = null, last_checked_on = null where id = pg_temp.i('W3')$$, 'SEO-04'), '2/2 100 [1] incomplete', 'SEO-04: never looked up: incomplete');
select is(pg_temp.with($$update public.seo_keywords set current_position = null where id = pg_temp.i('W1')$$, 'SEO-04'), '1/3 33.33 [1] complete', 'SEO-04: empty, and it was found before: the keyword is lost, so not at its target');
select is(pg_temp.with($$update public.seo_keywords set last_checked_on = '2025-02-10' where id = pg_temp.i('W1')$$, 'SEO-04'), '1/2 50 [1] incomplete', 'SEO-04: a position of seven weeks ago is stale: incomplete');
select is(pg_temp.got('SEO-05'), '1/2 50 [2] complete', 'SEO-05: closed in time; approved is not closed');
select is(pg_temp.with($$update public.tasks set closed_at = null where id = pg_temp.i('SE1')$$, 'SEO-05'), '0/1 0 [1] incomplete', 'SEO-05: closed with no time: incomplete');
select is(pg_temp.got('SEO-06'), '1/2 50 [2] complete', 'SEO-06: both in time, one without a summary');
-- What P3-T06 adds: until when each source was read, and keywords taken off the list. Read past a day, a day without a row is a
-- day with nothing; a keyword without a position is not in the results.
create function pg_temp.seo_after_p3t06(p_change text, p_code text) returns text language sql as $$
  select pg_temp.with('alter table public.seo_sites add column if not exists gsc_synced_at timestamptz, add column if not exists ga4_synced_at timestamptz;
    alter table public.seo_keywords add column if not exists active boolean default true not null;
    update public.seo_sites set gsc_synced_at = pg_temp.at(''04-20 04:00''), ga4_synced_at = pg_temp.at(''04-20 04:00'') where id = pg_temp.i(''W''); ' || p_change, p_code) $$;
select is(pg_temp.seo_after_p3t06($$delete from public.seo_metrics_daily where date in ('2025-03-10', '2025-03-31')$$, 'SEO-03'), '43.5/- 43.5 [1] complete', 'SEO-03 with P3-T06: read past them, two days without a row are days with nothing');
select is(pg_temp.seo_after_p3t06($$update public.seo_keywords set current_position = null, last_checked_on = null where id = pg_temp.i('W1')$$, 'SEO-04'), '1/3 33.33 [1] complete', 'SEO-04 with P3-T06: never found although the site is read: not at its target');
select is(pg_temp.seo_after_p3t06($$update public.seo_keywords set active = false where id = pg_temp.i('W3')$$, 'SEO-04'), '2/2 100 [1] complete', 'SEO-04 with P3-T06: taken off the list');

-- =====================================================================================================
-- Influencer
-- =====================================================================================================
select is(pg_temp.got('INF-01'), '3/4 75 [4] complete', 'INF-01: N1, N5 and N6 accepted, N2 waits; N3 never went to the client, N4 is on the shortlist');
select is(pg_temp.got('INF-02'), '1/2 50 [2] complete', 'INF-02: two creators in three contacts, one answered');
select is(pg_temp.got('INF-03'), '2/3 66.67 [3] complete', 'INF-03: N5 a day late; N2 had not agreed');
select is(pg_temp.with($$update public.campaign_creators set received_on = null where id = pg_temp.i('N1')$$, 'INF-03'), '1/2 50 [2] incomplete', 'INF-03: live with no day received: incomplete');
select is(pg_temp.with($$update public.influencer_campaigns set status = 'cancelled'$$, 'INF-03'), '0/0 - [0] complete', 'INF-03: a cancelled campaign asks for nothing');
select is(pg_temp.got('INF-04'), '1/2 50 [2] complete', 'INF-04: N6 has no disclosure');
select is(pg_temp.with($$update public.campaign_creators set disclosure_ok = null where id = pg_temp.i('N1')$$, 'INF-04'), '0/1 0 [1] incomplete', 'INF-04: not checked: incomplete');
select is(array[pg_temp.got('INF-05'), pg_temp.split('INF-05')], array['-/0 - [2] complete',
  'status:split_only=1, clicks:instagram_sales=10, engagements:instagram_sales=100, leads:instagram_sales=3, leads:youtube_sales=1, posts:instagram_sales=1, posts:youtube_sales=1, reach:instagram_sales=1000, reach:youtube_sales=500'],
  'INF-05: each result by platform and objective, never one number');
select is(pg_temp.with($$update public.campaign_creators set leads = null where id = pg_temp.i('N6')$$, 'INF-05'), '-/0 - [1] incomplete', 'INF-05: a sales post without its leads: incomplete');
select is(pg_temp.with($$update public.influencer_campaigns set objective = null$$, 'INF-05', null, 'split'), 'left_out:no_objective=2', 'INF-05: no objective: left out');
select is(pg_temp.got('INF-06'), '2/3 66.67 [3] complete', 'INF-06: N5 has no signed agreement');

-- =====================================================================================================
-- Studio
-- =====================================================================================================
select is(pg_temp.got('STU-01'), '2/3 66.67 [3] complete', 'STU-01: S1 and S5 are past the shoot, S2 is not; S3 cancelled, S4 no shoot');
select is(pg_temp.with($$update public.studio_items set created_at = pg_temp.at('03-20 10:00') where id = pg_temp.i('S1')$$, 'STU-01'), '1/2 50 [2] incomplete', 'STU-01: filed after the shoot, already past it: not known when, incomplete');
select is(pg_temp.got('STU-02'), '3/4 75 [4] complete', 'STU-02: S2''s brief came on the day itself');
select is(pg_temp.with($$update public.studio_items set brief_ready_at = null where id = pg_temp.i('S1')$$, 'STU-02'), '2/3 66.67 [3] incomplete', 'STU-02: ready with no time: incomplete');
select is(pg_temp.got('STU-03'), '-/3 6 [3] complete', 'STU-03: 2, 6 and 9 days: the median is 6 (the average would be 5.7)');
select is(pg_temp.with($$update public.studio_items set shoot_date = null where id = pg_temp.i('S7')$$, 'STU-03'), '-/2 7.5 [2] incomplete', 'STU-03: a shoot with no shoot day: incomplete; the median of 6 and 9');
select is(pg_temp.got('STU-04'), '1/2 50 [2] complete', 'STU-04: S5 yes, S1 no; the client''s answer is not ours');
select is(pg_temp.got('STU-05'), '1/4 25 [4] complete', 'STU-05: S6 of 4 items');
select is(pg_temp.with($$update public.studio_items set rework = null where id = pg_temp.i('S5')$$, 'STU-05'), '1/3 33.33 [3] incomplete', 'STU-05: not judged: incomplete');
select is(pg_temp.got('STU-06'), '2/4 50 [4] complete', 'STU-06: S6 is not handed over right, S7 has no files');
select is(pg_temp.with($$update public.studio_items set handover_ok = null where id = pg_temp.i('S5')$$, 'STU-06'), '1/3 33.33 [3] incomplete', 'STU-06: not checked: incomplete');

-- =====================================================================================================
-- AI and Tech
-- =====================================================================================================
select is(array[pg_temp.got('AI-01'), pg_temp.split('AI-01')], '{1/2 50 [2] complete,"accepted:milestones=1, due:milestones=2"}'::text[], 'AI-01: MA1 accepted late, but in the week');
select is(pg_temp.with($$update public.milestones set accepted_at = null where id = pg_temp.i('MA1')$$, 'AI-01'), '0/1 0 [1] incomplete', 'AI-01: accepted with no time: incomplete');
select is(pg_temp.got('AI-02'), '1/2 50 [2] complete', 'AI-02: A1 yes, A2 no, A3 is not reviewed yet');
select is(pg_temp.with($$update public.tasks set first_pass = null where id = pg_temp.i('A1')$$, 'AI-02'), '0/1 0 [1] incomplete', 'AI-02: approved and not known how: incomplete');
-- Accuracy 0.9 on PA (its first run is not its latest) and 0.6 on PA2, both against 0.8: one of two reached it, and no number
-- for the two together. Groundedness 0.7 against 0.7, on PA only.
select is(array[pg_temp.got('AI-03'), pg_temp.split('AI-03')], array['-/0 - [3] complete',
  'status:split_only=1, counted_only:accuracy=2, value_against_target:groundedness=0.7/0.7, reached_target:accuracy=1/2, reached_target:groundedness=1/1'], 'AI-03: each metric apart, and each project');
select is(array[pg_temp.with($$delete from public.evaluations where id = pg_temp.i('E4'); update public.evaluations set value = 95, target = 90 where id = pg_temp.i('E2')$$, 'AI-03'),
                pg_temp.with($$delete from public.evaluations where id = pg_temp.i('E4'); update public.evaluations set value = 95, target = 90 where id = pg_temp.i('E2')$$, 'AI-03', null, 'split')],
  '{-/0 - [2] complete,"status:split_only=1, counted_only:accuracy=2, reached_target:accuracy=1/2"}'::text[], 'AI-03: 95 of 90 on one project does not hide 0.6 of 0.8 on another');
select is(pg_temp.with($$delete from public.evaluations where id in (pg_temp.i('E3'), pg_temp.i('E4'))$$, 'AI-03'), '0.9/0.8 1.125 [1] complete', 'AI-03: one metric on one project: 0.9 of 0.8');
select is(pg_temp.with($$delete from public.evaluations where id = pg_temp.i('E3'); update public.evaluations set target = null where id = pg_temp.i('E4')$$, 'AI-03'), '0.9/0.8 1.125 [1] incomplete', 'AI-03: no target: incomplete');
select is(pg_temp.with($$update public.evaluations set metric = 'Brand X tone' where id = pg_temp.i('E4')$$, 'AI-03', null, 'split'),
  'status:split_only=1, counted_only:accuracy=2, counted_only:other_metrics=1, reached_target:accuracy=1/2', 'AI-03: a metric of their own is counted, its name is not shown');
select is(array[pg_temp.got('AI-04'), pg_temp.split('AI-04')], array['3/- 3 [3] complete', 'age:days_0_2=1/3, age:days_3_7=1/3, age:days_8_more=1/3, severity:critical=1/3, severity:high=2/3'],
  'AI-04: D1, D2 and D5 (fixed on the 12th) were open on Sunday');
select is(pg_temp.with($$update public.defects set resolved_on = null where id = pg_temp.i('D3')$$, 'AI-04'), '3/- 3 [3] incomplete', 'AI-04: fixed with no day: incomplete');
select is(pg_temp.got('AI-05'), '1/3 33.33 [3] complete', 'AI-05: one rolled back, one caused an incident');
select is(pg_temp.with($$update public.releases set rolled_back = null where id = pg_temp.i('RA1')$$, 'AI-05'), '0/2 0 [2] incomplete', 'AI-05: not known: incomplete');
select is(pg_temp.got('AI-06'), '1/2 50 [2] complete', 'AI-06: PA is documented, PA2 is not');
select is(pg_temp.with($$update public.projects set docs_complete = null where id = pg_temp.i('PA')$$, 'AI-06'), '0/1 0 [1] incomplete', 'AI-06: not judged: incomplete');
select is(array[pg_temp.got('TEC-01'), pg_temp.split('TEC-01')], '{2/3 66.67 [3] complete,"accepted:milestones=1/2, accepted:tasks=1/2, due:milestones=1/3, due:tasks=2/3"}'::text[], 'TEC-01: MT1 and TT1 (late, in the cycle), not TT2; an item is one, whatever its effort');
select is(pg_temp.with($$update public.tasks set approved_at = null where id = pg_temp.i('TT1')$$, 'TEC-01'), '1/2 50 [2] incomplete', 'TEC-01: approved with no time: incomplete');
select is(pg_temp.with($$update public.tasks set approved_at = null where id = pg_temp.i('TT1')$$, 'TEC-01', null, 'split'), 'accepted:milestones=1/1, due:milestones=1/2, due:tasks=1/2', 'TEC-01: and it is in no part of the breakdown: the parts add up to the total');
select is(pg_temp.got('TEC-02'), '1/3 33.33 [3] complete', 'TEC-02: DT1 of 3; DT4 is no priority');
select is(pg_temp.with($$update public.defects set resolved_on = null where id = pg_temp.i('DT1')$$, 'TEC-02'), '0/2 0 [2] incomplete', 'TEC-02: fixed with no day: incomplete');
select is(pg_temp.got('TEC-03'), '2/4 50 [4] complete', 'TEC-03: RT1, and RT3, whose incident was not critical');
select is(pg_temp.with($$update public.incidents set release_id = null where id = pg_temp.i('IN1')$$, 'TEC-03'), '2/3 66.67 [3] incomplete', 'TEC-03: it caused an incident and nobody says how bad: incomplete');
-- Critical 60 and 120 minutes: 90. IN5 is an AI project's.
select is(array[pg_temp.got('TEC-04'), pg_temp.split('TEC-04')], array['4/- 4 [4] complete',
  'severity:critical=2/4, severity:high=1/4, severity:medium=1/4, still_down:incidents=1, median_minutes_to_restore:critical=90, median_minutes_to_restore:medium=30'], 'TEC-04: 4 incidents, a median for each severity');
select is(pg_temp.got('TEC-05'), '3/4 75 [4] complete', 'TEC-05: RT2, RT3 and RT4 failed');
select is(pg_temp.with($$update public.releases set caused_incident = null, rolled_back = null where id = pg_temp.i('RT1')$$, 'TEC-05'), '3/3 100 [3] incomplete', 'TEC-05: not known: incomplete');
select is(pg_temp.got('TEC-06'), '2/3 66.67 [3] complete', 'TEC-06: PT and PT4, not PT2; PT3 is still being built');
select is(pg_temp.with($$update public.projects set docs_complete = null where id = pg_temp.i('PT')$$, 'TEC-06'), '1/2 50 [2] incomplete', 'TEC-06: not judged: incomplete');

-- =====================================================================================================
-- A period that has ended: an edit made today changes nothing
-- =====================================================================================================
-- Each edit is made twice and undone: with the triggers on, so the audit log records it today, long after the period; and
-- with the triggers off, as if it had always been so. The first must leave the number as it is, the second must change
-- it, or the test would prove nothing.
create function pg_temp.edited(p_change text, p_code text, p_who text, p_what text default 'row') returns text language plpgsql as $$
declare
  v text;
  n int;
begin
  begin
    execute p_change;
    get diagnostics n = row_count;
    v := case when n = 0 then 'nothing was edited' when p_what = 'split' then pg_temp.split(p_code, p_who) else pg_temp.got(p_code, p_who) end;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
create temp table edit (n int generated always as identity, code text, who text, what text, change text) on commit drop;
insert into edit (code, who, what, change) values
  ('TL-01', null, 'the due day moved', $$update public.milestones set due_on = '2027-01-31' where id = pg_temp.i('MS3')$$),
  ('TL-01', null, 'the milestone cancelled', $$update public.milestones set status = 'cancelled' where id = pg_temp.i('MS3')$$),
  ('TL-01', null, 'the project moved to another department', $$update public.projects set department_id = pg_temp.dept('seo') where id = pg_temp.i('PS')$$),
  ('TL-01', null, 'the acceptance taken back', $$update public.milestones set status = 'in_progress', accepted_at = null where id = pg_temp.i('MS1')$$),
  ('TL-02', null, 'the due date moved', $$update public.tasks set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('T5')$$),
  ('TL-02', null, 'the task cancelled', $$update public.tasks set status = 'cancelled', cancelled_reason = 'Fictional' where id = pg_temp.i('T5')$$),
  ('TL-02', null, 'the task moved to another department', $$update public.tasks set department_id = pg_temp.dept('seo') where id = pg_temp.i('T2')$$),
  ('TL-02', null, 'the effort changed', $$update public.tasks set effort = 'xs' where id = pg_temp.i('T2')$$),
  ('TL-03', null, 'a review changed', $$update public.reviews set decision = 'approved' where id = pg_temp.i('R5')$$),
  ('TL-03', null, 'a reviewed task moved to another department', $$update public.tasks set department_id = pg_temp.dept('seo') where id = pg_temp.i('T3')$$),
  ('TL-03', null, 'the owner of a post moved to another department', $$update public.people set department_id = pg_temp.dept('seo') where id = pg_temp.i('ben')$$),
  ('TL-04', null, 'no longer asked for updates', $$update public.people set daily_update_required = false where id = pg_temp.i('ben')$$),
  ('TL-04', null, 'a person moved to another department', $$update public.people set department_id = pg_temp.dept('seo') where id = pg_temp.i('ben')$$),
  ('TL-05', null, 'the next action emptied', $$update public.blockers set next_action = null where id = pg_temp.i('B1')$$),
  ('TL-05', null, 'the review day filled in', $$update public.blockers set review_on = '2026-12-31' where id = pg_temp.i('B2')$$),
  ('TL-05', null, 'the blocked task moved to another department', $$update public.tasks set department_id = pg_temp.dept('seo') where id = pg_temp.i('T5')$$),
  ('TL-05', null, 'the blocker cancelled', $$update public.blockers set status = 'cancelled' where id = pg_temp.i('B2')$$),
  ('TL-06', null, 'the waiting task cancelled', $$update public.tasks set status = 'cancelled', cancelled_reason = 'Fictional' where id = pg_temp.i('T6')$$),
  ('TL-06', null, 'the reviewer''s working days changed', $$update public.people set working_days = '{1,2,3,4,5}' where id = pg_temp.i('lead')$$),
  ('TL-06', null, 'the owner of a post changed', $$update public.content_items set owner_id = pg_temp.i('dev') where id = pg_temp.i('C2')$$),
  ('TL-06', null, 'the review time changed', $$update public.settings set value = '2' where key = 'review_sla_working_days'$$),
  ('TL-06', null, 'the office hours changed', $$update public.settings set value = '{"start": "09:30", "end": "12:30"}' where key = 'working_hours'$$),
  ('TL-07', null, 'a remark cancelled', $$update public.threads set status = 'cancelled' where id = pg_temp.i('F2')$$),
  ('TL-07', null, 'an issue moved to another department', $$update public.client_issues set department_id = pg_temp.dept('seo') where id = pg_temp.i('I1')$$),
  ('EMP-01', 'person:anu', 'the task given to somebody else', $$update public.tasks set assignee_id = pg_temp.i('ben') where id = pg_temp.i('T2')$$),
  ('EMP-01', 'person:ben', 'the due date moved', $$update public.tasks set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('T5')$$),
  ('EMP-02', 'person:ben', 'the task given to somebody else', $$update public.tasks set assignee_id = pg_temp.i('anu') where id = pg_temp.i('T5')$$),
  ('EMP-02', 'person:ben', 'the task cancelled', $$update public.tasks set status = 'cancelled', cancelled_reason = 'Fictional' where id = pg_temp.i('T5')$$),
  ('EMP-03', 'person:ben', 'the reviewed task given to somebody else', $$update public.tasks set assignee_id = pg_temp.i('anu') where id = pg_temp.i('T3')$$),
  ('EMP-04', 'person:ben', 'the working days changed', $$update public.people set working_days = '{1,2,3}' where id = pg_temp.i('ben')$$),
  ('EMP-04', 'person:ben', 'the leave approved long afterwards', $$update public.leave_requests set status = 'approved' where id = pg_temp.i('L2')$$),
  ('EMP-05', 'person:anu', 'the notes confirmed', $$update public.handoffs set notes_complete = true where id = pg_temp.i('H2')$$),
  ('EMP-05', 'person:anu', 'the due day of a handoff moved', $$update public.handoffs set due_on = '2027-01-31' where id = pg_temp.i('H2')$$),
  ('EMP-05', 'person:ben', 'the link added', $$update public.tasks set deliverable_url = 'https://example.test/t3' where id = pg_temp.i('T3')$$),
  ('EMP-06', 'person:anu', 'the reply-by time moved', $$update public.threads set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('Q2')$$),
  ('EMP-06', 'person:anu', 'the remark given to somebody else', $$update public.threads set assignee_id = pg_temp.i('ben') where id = pg_temp.i('Q2')$$),
  ('EMP-06', 'person:anu', 'the remark resolved', $$update public.threads set status = 'resolved' where id = pg_temp.i('Q2')$$),
  ('SOC-01', null, 'the planned day moved', $$update public.content_items set planned_publish_at = '2027-01-31 10:00+05:30' where id = pg_temp.i('P3')$$),
  ('SOC-01', null, 'the post cancelled', $$update public.content_items set status = 'cancelled' where id = pg_temp.i('P3')$$),
  ('SOC-01', null, 'a post approved', $$update public.content_items set status = 'approved' where id = pg_temp.i('P4')$$),
  ('SOC-02', null, 'the planned day moved', $$update public.content_items set planned_publish_at = '2027-01-31 10:00+05:30' where id = pg_temp.i('P4')$$),
  ('SOC-02', null, 'a post approved', $$update public.content_items set status = 'approved' where id = pg_temp.i('P4')$$),
  ('SOC-02', null, 'an approval taken back', $$update public.content_items set status = 'in_production' where id = pg_temp.i('P3')$$),
  ('SOC-03', null, 'a review changed', $$update public.reviews set decision = 'approved' where id = pg_temp.i('R5')$$),
  ('SOC-04', null, 'the brand left', $$update public.brands set status = 'churned' where id = pg_temp.i('B')$$),
  ('SOC-05', null, 'the due time moved', $$update public.client_reports set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('RS2')$$),
  ('SOC-05', null, 'the contract line ended', $$update public.contract_services set end_on = '2025-01-31' where id = pg_temp.i('KS')$$),
  ('SOC-06', null, 'a post marked wrong', $$update public.content_items set publish_correct = false where id = pg_temp.i('P1')$$),
  ('SOC-06', null, 'a wrong post marked right', $$update public.content_items set publish_correct = true where id = pg_temp.i('P2')$$),
  ('SOC-06', null, 'the publishing day corrected', $$update public.content_items set published_at = '2025-04-02 10:00+05:30' where id = pg_temp.i('P2')$$),
  ('ADS-01', null, 'the planned day moved', $$update public.ad_campaigns set planned_launch_on = '2027-01-31' where id = pg_temp.i('C12')$$),
  ('ADS-01', null, 'the planned day taken out', $$update public.ad_campaigns set planned_launch_on = null where id = pg_temp.i('C12')$$),
  ('ADS-01', null, 'the campaign archived', $$update public.ad_campaigns set status = 'ARCHIVED' where id = pg_temp.i('C12')$$),
  ('ADS-02', null, 'the budget changed', $$update public.ad_accounts set monthly_budget = 1000000 where id = pg_temp.i('AM')$$),
  ('ADS-03', null, 'the objective changed', $$update public.ad_accounts set objective = 'awareness' where id = pg_temp.i('AG')$$),
  ('ADS-03', null, 'the objective of a shop changed', $$update public.ad_accounts set objective = 'awareness' where id = pg_temp.i('AS')$$),
  ('ADS-05', null, 'the objective changed', $$update public.ad_accounts set objective = 'awareness' where id = pg_temp.i('AS')$$),
  ('ADS-06', null, 'a campaign no longer a priority', $$update public.ad_campaigns set priority = false where id = pg_temp.i('C10')$$),
  ('ADS-06', null, 'the campaign paused', $$update public.ad_campaigns set status = 'PAUSED' where id = pg_temp.i('C10')$$),
  ('ADS-06', null, 'the check corrected', $$update public.tracking_checks set capi_ok = true where id = pg_temp.i('K2')$$),
  ('ADS-06', null, 'the day of the check changed', $$update public.tracking_checks set checked_on = '2025-03-12' where id = pg_temp.i('K2')$$),
  ('ADS-07', null, 'the result added', $$update public.ad_change_log set result = 'Better' where id = pg_temp.i('G3')$$),
  ('ADS-07', null, 'the result emptied', $$update public.ad_change_log set result = null where id = pg_temp.i('G4')$$),
  ('SEO-01', null, 'no longer a priority', $$update public.seo_issues set priority = false where id = pg_temp.i('X2')$$),
  ('SEO-01', null, 'moved to another month', $$update public.seo_issues set agreed_for_month = '2026-12-01' where id = pg_temp.i('X2')$$),
  ('SEO-01', null, 'opened again', $$update public.seo_issues set status = 'open', fixed_on = null where id = pg_temp.i('X1')$$),
  ('SEO-04', null, 'the target changed', $$update public.seo_keywords set target_position = 20 where id = pg_temp.i('W3')$$),
  ('SEO-04', null, 'the position of today', $$update public.seo_keywords set current_position = 40, last_checked_on = '2026-12-20' where id = pg_temp.i('W1')$$),
  ('SEO-05', null, 'the due date moved', $$update public.tasks set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('SE2')$$),
  ('SEO-05', null, 'the task moved to another department', $$update public.tasks set department_id = pg_temp.dept('ai') where id = pg_temp.i('SE2')$$),
  -- The text alone is not in the audit log while a report is a draft (P3-T09); it is recorded with the change of the status.
  ('SEO-06', null, 'corrected with the summary written', $$update public.client_reports set summary = 'Fine', status = 'sent' where id = pg_temp.i('RQ2')$$),
  ('INF-01', null, 'the creator accepted', $$update public.campaign_creators set status = 'accepted' where id = pg_temp.i('N2')$$),
  ('INF-01', null, 'the creator dropped', $$update public.campaign_creators set status = 'cancelled' where id = pg_temp.i('N1')$$),
  ('INF-02', null, 'the answer recorded', $$update public.creator_outreach set responded = true where id = pg_temp.i('O3')$$),
  ('INF-03', null, 'the due day moved', $$update public.campaign_creators set due_on = '2027-01-31' where id = pg_temp.i('N5')$$),
  ('INF-03', null, 'the campaign cancelled', $$update public.influencer_campaigns set status = 'cancelled' where id = pg_temp.i('Z')$$),
  ('INF-04', null, 'the disclosure corrected', $$update public.campaign_creators set disclosure_ok = false where id = pg_temp.i('N1')$$),
  ('INF-05', null, 'the leads taken out', $$update public.campaign_creators set leads = null where id = pg_temp.i('N1')$$),
  ('INF-06', null, 'the agreement added', $$update public.campaign_creators set rights_doc_url = 'https://example.test/r5' where id = pg_temp.i('N5')$$),
  ('STU-01', null, 'the item moved on', $$update public.studio_items set stage = 'edit' where id = pg_temp.i('S2')$$),
  ('STU-01', null, 'the shoot moved', $$update public.studio_items set shoot_date = '2027-01-31' where id = pg_temp.i('S2')$$),
  ('STU-01', null, 'the shoot cancelled', $$update public.studio_items set stage = 'cancelled' where id = pg_temp.i('S2')$$),
  ('STU-02', null, 'the shoot moved', $$update public.studio_items set shoot_date = '2027-01-31' where id = pg_temp.i('S2')$$),
  ('STU-03', null, 'the delivery day corrected', $$update public.studio_items set delivered_on = '2025-03-31' where id = pg_temp.i('S5')$$),
  ('STU-04', null, 'a review changed', $$update public.reviews set decision = 'rejected' where id = pg_temp.i('R7')$$),
  ('STU-05', null, 'rework marked', $$update public.studio_items set rework = true, rework_reason = 'Fictional' where id = pg_temp.i('S5')$$),
  ('STU-06', null, 'the handover checked', $$update public.studio_items set handover_ok = true where id = pg_temp.i('S6')$$),
  ('AI-01', null, 'the milestone cancelled', $$update public.milestones set status = 'cancelled' where id = pg_temp.i('MA2')$$),
  ('AI-01', null, 'the project moved to another department', $$update public.projects set department_id = pg_temp.dept('tech') where id = pg_temp.i('PA2')$$),
  ('AI-02', null, 'the task moved to another department', $$update public.tasks set department_id = pg_temp.dept('tech') where id = pg_temp.i('A2')$$),
  ('AI-03', null, 'the target taken out', $$update public.evaluations set target = null where id = pg_temp.i('E3')$$),
  ('AI-04', null, 'the severity changed', $$update public.defects set severity = 'low' where id = pg_temp.i('D1')$$),
  ('AI-04', null, 'the project moved to another department', $$update public.projects set department_id = pg_temp.dept('tech') where id = pg_temp.i('PA')$$),
  ('AI-05', null, 'a rollback marked', $$update public.releases set rolled_back = true where id = pg_temp.i('RA1')$$),
  ('AI-06', null, 'the documentation finished', $$update public.projects set docs_complete = true where id = pg_temp.i('PA2')$$),
  ('TEC-01', null, 'the task cancelled', $$update public.tasks set status = 'cancelled', cancelled_reason = 'Fictional' where id = pg_temp.i('TT2')$$),
  ('TEC-01', null, 'the task moved to another department', $$update public.tasks set department_id = pg_temp.dept('seo') where id = pg_temp.i('TT2')$$),
  ('TEC-01', null, 'the due date moved', $$update public.tasks set due_at = '2027-01-31 18:30+05:30' where id = pg_temp.i('TT2')$$),
  ('TEC-02', null, 'the severity changed, and the due day with it', $$update public.defects set severity = 'low' where id = pg_temp.i('DT3')$$),
  ('TEC-03', null, 'an incident made less severe', $$update public.incidents set severity = 'low' where id = pg_temp.i('IN1')$$),
  ('TEC-04', null, 'the start of an incident corrected', $$update public.incidents set started_at = '2025-04-02 10:00+05:30' where id = pg_temp.i('IN4')$$),
  ('TEC-05', null, 'a rollback marked', $$update public.releases set rolled_back = true where id = pg_temp.i('RT1')$$),
  ('TEC-06', null, 'the documentation finished', $$update public.projects set docs_complete = true where id = pg_temp.i('PT2')$$),
  ('TEC-06', null, 'the project went live', $$update public.projects set status = 'live' where id = pg_temp.i('PT3')$$);
select is(pg_temp.edited(e.change, e.code, e.who), pg_temp.got(e.code, e.who), 'edited after the period, ' || e.code || ': ' || e.what) from edit e order by e.n;
select is(array(select e.code || ': ' || e.what from edit e where pg_temp.with(e.change, e.code, e.who) = pg_temp.got(e.code, e.who) order by e.n), '{}'::text[],
  'each of these edits would have changed the number, had it always been so');
select is_empty($$ select r.code from kpi.registry_delivery() r where r.code not in (select e.code from pg_temp.edit e) and r.code not in ('SEO-02', 'SEO-03') $$,
  'every KPI has such an edit; SEO-02 and SEO-03 read nothing but synced numbers');

-- The same for what is only in the breakdown.
select is(pg_temp.edited(c, k, null, 'split') || case when pg_temp.with(c, k, null, 'split') = pg_temp.split(k) then ' (makes no difference)' else '' end, pg_temp.split(k), 'edited after the period, ' || k || ': ' || t)
from (values ('ADS-02', 'the limits of the alert', $$update public.alert_rules set params = '{"low_pct": 1, "high_pct": 1000}' where code = 'budget_pacing_off'$$),
             ('INF-05', 'the platform of a creator', $$update public.creators set platform = 'facebook' where id = pg_temp.i('n6')$$)) v(k, t, c);

-- Who has the row, and for what.
select is(pg_temp.edited($$update public.departments set lead_person_id = pg_temp.i('lead2') where code = 'social_media'$$, 'TL-02', 'person:lead'), pg_temp.got('TL-02', 'person:lead'), 'another Team Lead since: the week is still the first one''s');
select is(pg_temp.edited($$update public.departments set lead_person_id = pg_temp.i('lead2') where code = 'social_media'$$, 'SOC-01', 'person:lead'), pg_temp.got('SOC-01', 'person:lead'), 'and so is the department''s scorecard');
select is(pg_temp.edited($$update public.people set role = 'team_lead' where id = pg_temp.i('anu')$$, 'EMP-01', 'person:anu'), pg_temp.got('EMP-01', 'person:anu'), 'promoted since: her weeks as an employee stay');

-- ---- What is found after the work ---- 7 days after the period (30 for a creator's results and rights). An audit row of the
-- past: how a row stood before a change made at p_at.
create function pg_temp.changed_on(p_table text, p_id text, p_at text, p_before jsonb, p_code text, p_who text default null) returns text language sql as $$
  select pg_temp.with(format('insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %L, t.id, pg_temp.at(%L), to_jsonb(t) || %L, to_jsonb(t) from public.%I t where t.id = pg_temp.i(%L)',
    p_table, p_at, p_before, p_table, p_id), p_code, p_who) $$;
select is(array[pg_temp.changed_on('content_items', 'P2', '04-07 12:00', '{"publish_correct": true}', 'SOC-06'), pg_temp.changed_on('content_items', 'P2', '04-08 12:00', '{"publish_correct": true}', 'SOC-06')],
  '{1/2 50 [2] complete,2/2 100 [2] complete}'::text[], 'SOC-06: P2 marked wrong on 7 April counts for March, on 8 April it does not');
select is(array[pg_temp.changed_on('ad_change_log', 'G4', '03-16 12:00', '{"result": null}', 'ADS-07'), pg_temp.changed_on('ad_change_log', 'G4', '03-17 12:00', '{"result": null}', 'ADS-07')],
  '{3/4 0.75 [4] complete,2/4 0.5 [4] complete}'::text[], 'ADS-07: a result written on the 16th counts for the week, on the 17th it does not');
select is(array[pg_temp.changed_on('leave_requests', 'L1', '03-15 12:00', '{"status": "pending"}', 'EMP-04', 'person:anu'), pg_temp.changed_on('leave_requests', 'L1', '03-20 12:00', '{"status": "pending"}', 'EMP-04', 'person:anu')],
  '{2/4 50 [4] complete,2/5 40 [4] complete}'::text[], 'EMP-04: leave approved in the week after counts, later it does not');
select is(array[pg_temp.changed_on('campaign_creators', 'N5', '04-20 12:00', '{"rights_doc_url": "https://example.test/r5"}', 'INF-06'), pg_temp.changed_on('campaign_creators', 'N5', '05-02 12:00', '{"rights_doc_url": "https://example.test/r5"}', 'INF-06')],
  '{2/3 66.67 [3] complete,3/3 100 [3] complete}'::text[], 'INF-06: what was there 30 days after the cycle counts');
select is(array[pg_temp.changed_on('tracking_checks', 'K2', '03-09 12:00', '{"capi_ok": true}', 'ADS-06'), pg_temp.changed_on('tracking_checks', 'K2', '03-10 12:00', '{"capi_ok": true}', 'ADS-06')],
  '{1/2 50 [2] complete,2/2 100 [2] complete}'::text[], 'ADS-06: a check as it stood on Sunday night');

-- ---- A date put right ---- A record is in one period only, whichever period asks and whenever. Each record is moved from its
-- period to the next one, and from the next one back; in time (before the first of the two closed) and too late.
create function pg_temp.next_span(p_code text, out f date, out t date) language sql stable as $$
  select p.period_start, p.period_end from pg_temp.span(p_code) s join public.kpi_definitions d on d.code = p_code cross join lateral kpi.period_of(d.cadence, s.t + 1) p $$;
-- In which of the two periods it is counted: 1st, 2nd, both or none. From p_old to p_new at p_at.
create function pg_temp.placed(p_code text, p_table text, p_id text, p_column text, p_old text, p_new text, p_at text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute format('update public.%I set %I = %L where id = pg_temp.i(%L)', p_table, p_column, p_new, p_id);
    if p_at is not null then
      execute format('insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %L, t.id, pg_temp.at(%L), to_jsonb(t) || jsonb_build_object(%L, %L::text), to_jsonb(t) from public.%I t where t.id = pg_temp.i(%L)',
        p_table, p_at, p_column, p_old, p_table, p_id);
    end if;
    execute format($q$
      select case when a.n and b.n then 'both' when a.n then '1st' when b.n then '2nd' else 'none' end
      from pg_temp.span($1) s cross join pg_temp.next_span($1) x
      cross join lateral (select exists (select 1 from kpi.%1$I(s.f, s.t) r where r.source_record_ids @> array[pg_temp.i($2)]) as n) a
      cross join lateral (select exists (select 1 from kpi.%1$I(x.f, x.t) r where r.source_record_ids @> array[pg_temp.i($2)]) as n) b $q$, kpi.function_of(p_code)) into v using p_code, p_id;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
create temp table moved (n int generated always as identity, code text, tab text, id text, col text, d1 text, d2 text, in_time text, late text) on commit drop;
insert into moved (code, tab, id, col, d1, d2, in_time, late) values
  ('SOC-06', 'content_items', 'P2', 'published_at', '2025-03-06 09:00+05:30', '2025-04-02 09:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('STU-03', 'studio_items', 'S5', 'delivered_on', '2025-03-12', '2025-04-02', '04-05 12:00', '04-10 12:00'),
  ('STU-05', 'studio_items', 'S6', 'delivered_on', '2025-03-10', '2025-04-02', '04-05 12:00', '04-10 12:00'),
  ('STU-06', 'studio_items', 'S6', 'delivered_on', '2025-03-10', '2025-04-02', '04-05 12:00', '04-10 12:00'),
  ('INF-06', 'campaign_creators', 'N5', 'received_on', '2025-03-07', '2025-04-02', '04-20 12:00', '05-05 12:00'),
  ('AI-03', 'evaluations', 'E4', 'run_at', '2025-03-20 10:00+05:30', '2025-04-02 10:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('AI-05', 'releases', 'RA2', 'released_at', '2025-03-10 09:00+05:30', '2025-04-02 09:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('TEC-03', 'releases', 'RT4', 'released_at', '2025-03-10 09:00+05:30', '2025-04-02 09:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('TEC-05', 'releases', 'RT4', 'released_at', '2025-03-10 09:00+05:30', '2025-04-02 09:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('TEC-04', 'incidents', 'IN4', 'started_at', '2025-03-20 10:00+05:30', '2025-04-02 10:00+05:30', '04-05 12:00', '04-10 12:00'),
  ('TL-07', 'client_issues', 'I1', 'raised_on', '2025-03-30 10:00+05:30', '2025-04-01 10:00+05:30', '04-01 12:00', '04-10 12:00'),
  ('SEO-01', 'seo_issues', 'X2', 'agreed_for_month', '2025-03-01', '2025-04-01', '03-20 12:00', '04-02 12:00');
select is(array[pg_temp.placed(m.code, m.tab, m.id, m.col, m.d1, m.d2, m.in_time), pg_temp.placed(m.code, m.tab, m.id, m.col, m.d1, m.d2, m.late),
                pg_temp.placed(m.code, m.tab, m.id, m.col, m.d2, m.d1, m.in_time), pg_temp.placed(m.code, m.tab, m.id, m.col, m.d2, m.d1, m.late)],
  '{2nd,1st,1st,2nd}'::text[],
  'R-1, ' || m.code || ': moved on in time, too late, moved back in time, too late: always in one period') from moved m order by m.n;
-- A review is counted for the record it is of, so its id is not in the row: the same question, asked of the records themselves.
create function pg_temp.dated(p_table text, p_id text, p_column text, p_kind text, p_old text, p_new text, p_at text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute format('update public.%I set %I = %L where id = pg_temp.i(%L)', p_table, p_column, p_new, p_id);
    execute format('insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %L, t.id, pg_temp.at(%L), to_jsonb(t) || jsonb_build_object(%L, %L::text), to_jsonb(t) from public.%I t where t.id = pg_temp.i(%L)',
      p_table, p_at, p_column, p_old, p_table, p_id);
    select string_agg(to_char(x.f, 'DD Mon'), ' and ' order by x.f) into v
    from (select g::date as f, (kpi.period_of(p_kind::public.period_type, g::date)).period_end as t from generate_series('2025-02-01'::timestamp, '2025-05-31', '1 day') g
          where (kpi.period_of(p_kind::public.period_type, g::date)).period_start = g::date) x
    where exists (select 1 from kpi.delivery_dated(p_table, p_column, p_kind::public.period_type, x.f, x.t) r where r.id = pg_temp.i(p_id));
    raise exception using errcode = 'XT001', message = coalesce(v, 'none');
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
select is(array[pg_temp.dated(t, i, c, k, d1, d2, e), pg_temp.dated(t, i, c, k, d1, d2, l), pg_temp.dated(t, i, c, k, d2, d1, e), pg_temp.dated(t, i, c, k, d2, d1, l)], array[p2, p1, p1, p2],
  'R-1, ' || n || ': one period, and no other from February to May')
from (values ('TL-03, EMP-03, SOC-03, STU-04', 'reviews', 'R4', 'decided_at', 'month', '2025-03-07 17:00+05:30', '2025-04-02 17:00+05:30', '04-05 12:00', '04-10 12:00', '01 Mar', '01 Apr'),
             ('ADS-06', 'tracking_checks', 'K2', 'checked_on', 'week', '2025-03-06', '2025-03-11', '03-12 12:00', '03-20 12:00', '03 Mar', '10 Mar'),
             ('ADS-07', 'ad_change_log', 'G1', 'at', 'week', '2025-03-04 10:00+05:30', '2025-03-11 10:00+05:30', '03-12 12:00', '03-20 12:00', '03 Mar', '10 Mar'),
             ('INF-02', 'creator_outreach', 'O3', 'at', 'week', '2025-03-06 10:00+05:30', '2025-03-11 10:00+05:30', '03-12 12:00', '03-20 12:00', '03 Mar', '10 Mar')) v(n, t, i, c, k, d1, d2, e, l, p1, p2);
-- The two months together, after the correction that was too late: 2 posts, 1 of them wrong; 4 releases, 3 of them failed.
create function pg_temp.sum_of_two(p_change text, p_code text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute p_change;
    execute format('select sum(r.numerator)::text || ''/'' || sum(r.denominator) from (values (date ''2025-03-01'', date ''2025-03-31''), (''2025-04-01'', ''2025-04-30'')) m(f, t)
      cross join lateral kpi.%I(m.f, m.t) r where r.subject_type = ''department''', kpi.function_of(p_code)) into v;
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
create function pg_temp.corrected(p_table text, p_id text, p_column text, p_old text, p_new text, p_at text) returns text language sql as $$
  select format('update public.%1$I set %3$I = %5$L where id = pg_temp.i(%2$L);
    insert into public.audit_log (action, table_name, record_id, at, before, after) select ''update'', %1$L, t.id, pg_temp.at(%6$L), to_jsonb(t) || jsonb_build_object(%3$L, %4$L::text), to_jsonb(t) from public.%1$I t where t.id = pg_temp.i(%2$L)',
    p_table, p_id, p_column, p_old, p_new, p_at) $$;
select is(array[pg_temp.sum_of_two('select 1', k), pg_temp.sum_of_two(pg_temp.corrected(t, i, c, d1, d2, '04-10 12:00'), k), pg_temp.sum_of_two(pg_temp.corrected(t, i, c, d2, d1, '04-10 12:00'), k),
                pg_temp.sum_of_two(pg_temp.corrected(t, i, c, d1, d2, '04-05 12:00'), k), pg_temp.sum_of_two(pg_temp.corrected(t, i, c, d2, d1, '04-05 12:00'), k)], array_fill(e, array[5]),
  'R-1, ' || k || ': March and April together are the same, whatever was put right and when')
from (values ('SOC-06', 'content_items', 'P2', 'published_at', '2025-03-06 09:00+05:30', '2025-04-02 09:00+05:30', '1/2'),
             ('TEC-05', 'releases', 'RT4', 'released_at', '2025-03-10 09:00+05:30', '2025-04-02 09:00+05:30', '3/4'),
             ('STU-05', 'studio_items', 'S6', 'delivered_on', '2025-03-10', '2025-04-02', '1/4')) v(k, t, i, c, d1, d2, e);
-- Put right twice, both too late: still the first. A date first entered, or a record filed, after its month had closed.
select is(pg_temp.placed('SOC-06', 'content_items', 'P2', 'published_at', null, '2025-03-06 09:00+05:30', '04-10 12:00'), 'none', 'R-1: published in March, written down on 10 April: March is final, and it was not in April');
select is(pg_temp.with($$update public.incidents set created_at = pg_temp.at('04-10 12:00') where id = pg_temp.i('IN4')$$, 'TEC-04'), '3/- 3 [3] complete', 'R-1: an incident of March filed on 10 April does not change March');
select is(pg_temp.with($$update public.incidents set created_at = pg_temp.at('04-05 12:00') where id = pg_temp.i('IN4')$$, 'TEC-04'), '4/- 4 [4] complete', 'filed on 5 April it counts');

-- ---- Until when a row can change ---- (L-4)
select is_empty($$
  select c.code || ' ' || d.day from unnest('{TL-01,TL-05,SOC-06,INF-06,ADS-03,TEC-02,STU-03}'::text[]) c(code) join public.kpi_definitions k on k.code = c.code
  cross join (select work.local_date(now()) - n as day from generate_series(1, 200) n) d
  cross join lateral (select (kpi.period_of(k.cadence, d.day)).period_end as e) p
  cross join lateral (select case c.code when 'TL-01' then p.e when 'TL-05' then p.e when 'SOC-06' then p.e + 7 when 'INF-06' then p.e + 30 when 'ADS-03' then p.e + 31
                                         when 'TEC-02' then p.e + 7 when 'STU-03' then p.e + 7 end as last) l
  cross join lateral (select (kpi.delivery_open(row('department', null, 1, 1, 1, '{}', true, null)::kpi.result, c.code, d.day)).breakdown as b) x
  where x.b is distinct from case when work.local_date(now()) <= l.last then jsonb_build_array('{"by": "status", "key": "still_open", "num": 1}'::jsonb,
                                                                                                jsonb_build_object('by', 'open_until', 'key', 'yyyymmdd', 'num', to_char(l.last, 'YYYYMMDD')::int)) end $$,
  'L-4: still_open with the last day, up to and with that day and not after it; for each of the last 200 days');
select ok(kpi.breakdown_ok((kpi.delivery_open(row('department', null, 1, 1, 1, '{}', true, null)::kpi.result, 'INF-06', work.local_date(now()) - 1)).breakdown), 'in the form the engine takes');
select is((kpi.delivery_open(row('department', null, null, null, null, '{}', false, null)::kpi.result, 'INF-06', work.local_date(now()) - 1)).breakdown, null, 'a row without numbers says incomplete already');
select is((select count(*)::int from kpi.registry_delivery() r where r.measures ~ '(still counts|still arrive for 31 days after the period|counts until the end of the next period)[.]$'), 34,
  'L-4: the measures text of 34 KPIs says until when something counts; the database times the other 21 itself');

-- ---- Steps that are only in the audit log ----
select is(array[pg_temp.changed_on('content_items', 'P1', '03-03 09:00', '{"status": "client_review"}', 'SOC-02'), pg_temp.changed_on('content_items', 'P1', '03-03 11:00', '{"status": "client_review"}', 'SOC-02')],
  '{4/5 80 [5] complete,3/5 60 [5] complete}'::text[], 'SOC-02: P1 (deadline Monday 10:00) approved at 09:00, or at 11:00');
select is(array[pg_temp.changed_on('content_items', 'P4', '03-05 12:00', '{"planned_publish_at": "2025-03-06T10:00:00+05:30"}', 'SOC-02'), pg_temp.changed_on('content_items', 'P4', '03-05 09:00', '{"planned_publish_at": "2025-03-25T10:00:00+05:30"}', 'SOC-02')],
  '{4/5 80 [5] complete,4/5 80 [5] complete}'::text[], 'SOC-02: planned again after the deadline: one miss, not two; planned again before it: the new deadline counts');
select is(array[pg_temp.changed_on('content_items', 'P6', '03-10 08:00', '{"planned_publish_at": "2025-03-25T10:00:00+05:30"}', 'SOC-02'), pg_temp.changed_on('content_items', 'P6', '03-09 20:00', '{"planned_publish_at": "2025-03-25T10:00:00+05:30"}', 'SOC-02')],
  '{3/4 75 [4] complete,4/5 80 [5] complete}'::text[], 'SOC-02: brought forward to today: left out; brought forward the evening before, and approved long ago: counted, right');
select is(array[pg_temp.changed_on('studio_items', 'S1', '03-04 20:00', '{"stage": "shoot_generate"}', 'STU-01'), pg_temp.changed_on('studio_items', 'S1', '03-05 09:00', '{"stage": "shoot_generate"}', 'STU-01')],
  '{2/3 66.67 [3] complete,1/3 33.33 [3] complete}'::text[], 'STU-01: past the shoot stage that evening, or the morning after');
-- S2 waits in internal review since Tuesday 10:00: due Thursday 10:00, after the holiday.
select is(pg_temp.got('TL-06', 'department:studio'), '0/0 - [0] complete', 'TL-06: nothing of Studio was due for review that week');
select is(pg_temp.with($$update public.studio_items set stage = 'internal_review' where id = pg_temp.i('S2');
  insert into public.audit_log (action, table_name, record_id, at, before, after) select 'update', 'studio_items', t.id, pg_temp.at('03-04 10:00'), to_jsonb(t) || '{"stage": "edit"}', to_jsonb(t) from public.studio_items t where t.id = pg_temp.i('S2')$$, 'TL-06', 'department:studio'),
  '0/1 0 [1] complete', 'TL-06: a Studio item in internal review that nobody reviewed: missed');
select is(pg_temp.with($$update public.reviews set submitted_at = null where id = pg_temp.i('R4');
  insert into public.audit_log (action, table_name, record_id, at, before, after) select 'update', 'content_items', t.id, pg_temp.at('03-07 09:30'), to_jsonb(t) || '{"status": "in_production"}', to_jsonb(t) || '{"status": "internal_review"}' from public.content_items t where t.id = pg_temp.i('C1')$$, 'TL-06'),
  '3/6 50 [5] complete', 'TL-06: a review without its submission time takes it from the move to internal review');
select is(array[pg_temp.changed_on('campaign_creators', 'N2', '02-20 10:00', '{"status": "shortlisted"}', 'INF-01'), pg_temp.changed_on('campaign_creators', 'N2', '04-02 10:00', '{"status": "shortlisted"}', 'INF-01')],
  '{3/4 75 [4] complete,3/3 100 [3] complete}'::text[], 'INF-01: a creator counts for the cycle in which the client got the name');
-- Recorded late with an earlier time: it counts.
select is(pg_temp.edited($$update public.defects set status = 'fixed', resolved_on = '2025-03-07' where id = pg_temp.i('DT3')$$, 'TEC-02', null), '2/3 66.67 [3] complete', 'TEC-02: a fix of that day, written down today, counts');
select is(pg_temp.edited($$update public.ad_campaigns set launched_on = '2025-03-06' where id = pg_temp.i('C12')$$, 'ADS-01', null), '2/3 66.67 [3] complete', 'ADS-01: the first day, brought by a late sync, counts');
-- Synced numbers have no history: the period is worked out again with what is stored (compute_all: until the next period has ended).
select is(pg_temp.with($$update public.ad_metrics_daily set revenue = 7000000 where ad_account_id = pg_temp.i('AS') and date = '2025-03-20'$$, 'ADS-05'), '9000000/2000000 4.5 [1] complete', 'ADS-05: conversions that arrive late count');

-- =====================================================================================================
-- Through the engine
-- =====================================================================================================
select lives_ok($$ select kpi.compute(r.code, '2025-03-09') from kpi.registry_delivery() r $$, 'kpi.compute writes all 55 for that week, month and cycle: every breakdown is in the form the engine takes');
select is((select numerator::text || ' ' || denominator || ' ' || actual_value || ' ' || data_complete from public.kpi_measurements
           where kpi_code = 'TL-02' and subject_type = 'department' and subject_id = pg_temp.dept('social_media') and period_start = '2025-03-03'), '5 14 35.71 true', 'and the row holds the number');
select is((select count(*)::int from public.kpi_measurements m join kpi.registry_delivery() r on r.code = m.kpi_code
           where m.data_complete and m.actual_value is null and m.denominator is distinct from 0), 0, 'a complete row without a value has 0 as its denominator (01_engine)');
select is_empty($$ select m.kpi_code from public.kpi_measurements m join kpi.registry_delivery() r on r.code = m.kpi_code
                   where m.data_complete and m.actual_value is null and m.numerator is null and not m.breakdown @> '[{"by": "status", "key": "split_only"}]' $$, 'and one without a numerator says split_only');

-- Google books conversions up to 31 days late (docs/07 section 6); compute_all leaves a week after 7 days. The week to 9 March is
-- final 32 days on: worked out again on the night after 10 April, no more after 11 April.
create function pg_temp.google_cpl() returns text language sql as $$
  select string_agg(e ->> 'num', ', ') from public.kpi_measurements m cross join lateral jsonb_array_elements(m.breakdown) e
  where m.kpi_code = 'ADS-03' and m.subject_type = 'department' and m.period_start = '2025-03-03' and e @> '{"by": "cost_per_result", "key": "google_qualified_leads"}' $$;
update public.ad_metrics_daily set qualified_leads = 2 where ad_account_id = pg_temp.i('AG') and date = '2025-03-03';
select is(pg_temp.google_cpl(), '300000', 'a lead that arrives late is not in the row yet');
select is(kpi.delivery_late_ads('2025-04-10') - 'rows', '{"day": "2025-04-10", "periods": 2, "failures": []}'::jsonb, 'delivery_late_ads: that week of ADS-02 and ADS-03; March of ADS-05 is still compute_all''s');
select is(pg_temp.google_cpl(), '200000', 'and now it is: 6,000 rupees for 3 leads');
update public.ad_metrics_daily set qualified_leads = 9 where ad_account_id = pg_temp.i('AG') and date = '2025-03-03';
select is(kpi.delivery_late_ads('2025-04-11') ->> 'periods', '0', 'a day later the week is final');
select is(pg_temp.google_cpl(), '200000', 'and keeps its number');
select is((select day || ' ' || kpis || ' ' || (finished_at is not null)::text || ' ' || failures from kpi.runs order by id desc offset 1 limit 1), '2025-04-10 3 true []', 'kpi.runs has a line for it');
select throws_ok($$ select private.schedule_kpi_late_ads_job() $$, '55000', null, 'its job is refused outside staging and production');
select is(private.schedule_kpi_late_ads_job(true), 0, 'and a migration there schedules nothing');
select set_config('app.environment', 'staging', true);
select is(array[private.schedule_kpi_late_ads_job(), private.schedule_kpi_late_ads_job()], array[1, 1], 'staging: scheduled, and safe to repeat');
select results_eq($$ select schedule::text, command::text from cron.job where jobname = 'kiganto-kpi-late-ads' $$, $$ values ('45 19 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select kpi.delivery_late_ads()') $$, 'one job: 19:45 UTC, 01:15 IST');

select * from finish();
rollback;
