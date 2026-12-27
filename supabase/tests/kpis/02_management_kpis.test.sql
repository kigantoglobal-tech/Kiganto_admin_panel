-- P4-T01: the 26 KPIs of the Founder, Business Head, Digital Marketing Head and Operations Head. For each: a
-- known seed gives a value worked out by hand in the comment, a missing input gives data_complete = false, an
-- empty period and a period before anything was recorded.
--
-- Everything happens in March 2025, long before the seed's own dates. The week counted is Mon 3 to Sun 9 March,
-- the month 1 to 31 March, all times IST. Fixtures are fictional and rolled back. Triggers are off while they are
-- written, so the times below are the times stored (the triggers would stamp now()).
begin;
select plan(143);
-- This file is about the rules, not about today's defaults: it brings its own times, as if they had always been so
-- (without an entry in the audit log, where a KPI looks up what a setting was).
set local session_replication_role = replica;
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;
set local session_replication_role = origin;

-- ---- helpers -------------------------------------------------------------------------------------------
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t01:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.svc(c text) returns uuid language sql stable as $$ select id from public.services where code = c $$;
-- 'MM-DD HH:MM' in 2025, IST.
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;

-- A KPI's row for one subject, as 'numerator/denominator value [records counted] complete or incomplete'. '-' is null.
create function pg_temp.got(p_code text, p_from date, p_to date, p_subject text) returns text language plpgsql as $$
declare
  v text;
begin
  execute format($q$
    select coalesce(max(coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-')
           || ' ' || coalesce(trim_scale(r.actual_value)::text, '-') || ' [' || cardinality(r.source_record_ids) || '] '
           || case when r.data_complete then 'complete' else 'incomplete' end), 'no row') || case when count(*) > 1 then ' x' || count(*) else '' end
    from kpi.%I($1, $2) r
    where case split_part($3, ':', 1)
      when 'company' then r.subject_type = 'company' and r.subject_id is null
      when 'person' then r.subject_type = 'person' and r.subject_id = (select p.id from public.people p where p.role::text = split_part($3, ':', 2))
      when 'unit' then r.subject_type = 'unit' and r.subject_id = pg_temp.unit(split_part($3, ':', 2))
      else r.subject_type = 'department' and r.subject_id = pg_temp.dept(split_part($3, ':', 2)) end $q$, kpi.function_of(p_code))
    into v using p_from, p_to, p_subject;
  return v;
end $$;
-- The breakdown of the week's row: 'by:key=num/den', without the keys that are 0.
create function pg_temp.split(p_code text, p_from date, p_to date, p_subject text) returns text language plpgsql as $$
declare
  v text;
begin
  execute format($q$
    select string_agg((e.x ->> 'by') || ':' || (e.x ->> 'key') || '=' || (e.x ->> 'num') || coalesce('/' || (e.x ->> 'den'), '') || coalesce(' ' || (e.x ->> 'unit'), ''), ', ' order by e.n)
           filter (where e.x ->> 'num' <> '0')
    from kpi.%I($1, $2) r cross join lateral jsonb_array_elements(r.breakdown) with ordinality e(x, n)
    where r.subject_type = split_part($3, ':', 1)
      and case r.subject_type when 'company' then true when 'person' then r.subject_id = (select p.id from public.people p where p.role::text = split_part($3, ':', 2))
                              when 'unit' then r.subject_id = pg_temp.unit(split_part($3, ':', 2)) else r.subject_id = pg_temp.dept(split_part($3, ':', 2)) end $q$, kpi.function_of(p_code))
    into v using p_from, p_to, p_subject;
  return v;
end $$;
create function pg_temp.week(p_code text, p_subject text) returns text language sql as $$
  select pg_temp.got(p_code, '2025-03-03', '2025-03-09', p_subject) $$;
create function pg_temp.month(p_code text, p_subject text) returns text language sql as $$
  select pg_temp.got(p_code, '2025-03-01', '2025-03-31', p_subject) $$;
-- The same after a change, which is then undone. The change is made with the triggers off, so the audit log does not
-- know it: the data had always been like that. (Changes made later, in the open, are in 04_later_changes.)
create function pg_temp.after(p_change text, p_code text, p_from date, p_to date, p_subject text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute p_change;
    v := pg_temp.got(p_code, p_from, p_to, p_subject);
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
create function pg_temp.week_after(p_change text, p_code text, p_subject text) returns text language sql as $$
  select pg_temp.after(p_change, p_code, '2025-03-03', '2025-03-09', p_subject) $$;
create function pg_temp.month_after(p_change text, p_code text, p_subject text) returns text language sql as $$
  select pg_temp.after(p_change, p_code, '2025-03-01', '2025-03-31', p_subject) $$;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;

-- The seed's own brands and deals step aside; departments and grants existed in January 2025.
update public.brands set status = 'paused';
update public.opportunities set stage = 'nurture';
update public.departments set created_at = pg_temp.at('01-01 09:00');
update public.access_grants set created_at = pg_temp.at('01-01 09:00');   -- the Operations Head's grants; the role gives all four units
delete from public.holidays;

-- Two more Team Leads. tl9 (seeded) leads Social media; tl2 Performance ads and SEO; tl3 Studio.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status, joined_on, created_at)
values (pg_temp.i('tl2'), 'p4t01.tl2@kigantoglobal.test', 'Kpi Lead Two', 'team_lead', pg_temp.unit('agency'), pg_temp.dept('performance_ads'), 'active', '2024-01-01', pg_temp.at('01-01 09:00')),
       (pg_temp.i('tl3'), 'p4t01.tl3@kigantoglobal.test', 'Kpi Lead Three', 'team_lead', pg_temp.unit('studio'), pg_temp.dept('studio'), 'active', '2024-01-01', pg_temp.at('01-01 09:00'));
-- Everybody is in the panel from the start, which the seed's company opened long ago (work.in_panel_on).
update public.people set created_at = pg_temp.at('01-01 09:00') where created_at > pg_temp.at('01-01 09:00');
update public.people set first_sign_in_at = created_at where first_sign_in_at is null;
update public.departments set lead_person_id = pg_temp.i('tl2') where code in ('performance_ads', 'seo');
update public.departments set lead_person_id = pg_temp.i('tl3') where code = 'studio';

-- Projects: P1 Agency, P2 Studio, P3 Tech are active; P4 on hold and P6 done are not.
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, health, target_end_on, created_at)
select pg_temp.i(c), 'KPI-' || c, 'Kpi project ' || c, 'campaign', pg_temp.unit(u), pg_temp.dept(d), pg_temp.i('tl2'), s::public.project_status, h::public.health, e::date, pg_temp.at('02-20 10:00')
from (values ('P1', 'agency', 'social_media', 'active', 'green', '2025-06-30'), ('P2', 'studio', 'studio', 'planning', 'amber', null),
             ('P3', 'tech', 'tech', 'build', 'green', '2025-05-31'), ('P4', 'agency', 'seo', 'on_hold', 'green', '2025-06-30'),
             ('P6', 'agency', 'seo', 'done', 'green', '2025-03-07')) v(c, u, d, s, h, e);

-- Milestones. Due in the week: M1 M2 M3 M4 M7. M5 is cancelled, M6 is due the Monday after.
insert into public.milestones (id, project_id, name, due_on, status, accepted_at, created_at)
select pg_temp.i(c), pg_temp.i(p), c, d::date, s::public.milestone_status, a::timestamptz, pg_temp.at('02-20 10:00')
from (values ('M1', 'P1', '2025-03-04', 'accepted', '2025-03-04 23:30+05:30'),   -- on time: still the 4th in India
             ('M2', 'P1', '2025-03-04', 'accepted', '2025-03-05 00:30+05:30'),   -- late, though still the 4th in UTC
             ('M3', 'P2', '2025-03-06', 'accepted', '2025-03-01 12:00+05:30'),   -- early
             ('M4', 'P3', '2025-03-09', 'planned', null),
             ('M5', 'P2', '2025-03-05', 'cancelled', null),
             ('M6', 'P1', '2025-03-10', 'planned', null),
             ('M7', 'P6', '2025-03-07', 'accepted', '2025-03-07 18:00+05:30')) v(c, p, d, s, a);

-- Brands: A, B, C, D are active clients; I is internal, E is still onboarding.
insert into public.brands (id, slug, name, kind, status, health, health_reason, health_updated_at, account_manager_id, created_at)
select pg_temp.i(c), 'kpi-' || lower(c), 'Kpi brand ' || c, k::public.brand_kind, s::public.brand_status, h::public.health,
       case when h <> 'green' then 'Fictional' end, pg_temp.at(u), 'a0000000-0000-4000-8000-000000000008', pg_temp.at('01-10 10:00')
from (values ('A', 'client', 'active', 'green', '03-07 11:00'), ('B', 'client', 'active', 'amber', '03-05 11:00'),
             ('C', 'client', 'notice', 'green', '03-03 11:00'), ('D', 'client', 'active', 'red', '03-08 11:00'),
             ('E', 'client', 'onboarding', 'green', '03-07 11:00'), ('I', 'internal', 'active', 'green', '03-07 11:00')) v(c, k, s, h, u);

-- Contracts: A Social, B Performance (Agency); C Studio only; D an Agency line that ended in February; I internal.
insert into public.contracts (id, brand_id, pricing_model, status, start_on, created_at)
select pg_temp.i('K' || c), pg_temp.i(c), 'retainer', 'active', '2025-01-01', pg_temp.at('01-10 10:00') from unnest('{A,B,C,D,I}'::text[]) c;
insert into public.contract_services (id, contract_id, service_id, end_on, created_at)
select pg_temp.i('KS' || c), pg_temp.i('K' || c), pg_temp.svc(s), e::date, pg_temp.at('01-10 10:00')
from (values ('A', 'social_media', null), ('B', 'performance_marketing', null), ('C', 'photography', null),
             ('D', 'seo_ai_search', '2025-02-28'), ('I', 'social_media', null)) v(c, s, e);

-- Deals: O1, O2, O3 are open. O4 won, O5 lost, O6 a duplicate, O7 of an internal brand.
insert into public.opportunities (id, code, company_name, source, stage, expected_monthly_value, won_at, duplicate_of, brand_id, created_at)
select pg_temp.i(c), 'KPI-' || c, 'Kpi company ' || c, 'other', s::public.opp_stage, v, w::timestamptz, d, b, pg_temp.at('02-20 10:00')
from (values ('O1', 'lead', 1000000, null, null::uuid, null::uuid), ('O2', 'proposal', 2500000, null, null, null),
             ('O3', 'payment', 500000, null, null, null), ('O4', 'sow', 900000, '2025-03-02 10:00+05:30', null, null),
             ('O5', 'lost', 700000, null, null, null), ('O6', 'lead', 800000, null, pg_temp.i('O1'), null),
             ('O7', 'c1', 600000, null, null, pg_temp.i('I'))) x(c, s, v, w, d, b);

-- Tasks.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, source, due_at, approved_at, closed_at, created_at)
select pg_temp.i(c), 'KPI-' || c, 'Kpi task ' || c, pg_temp.dept(d), pg_temp.i('tl2'), pg_temp.i('tl2'), s::public.task_status,
       o::public.task_source, pg_temp.at(due), pg_temp.at(ap), pg_temp.at(cl), pg_temp.at('03-01 10:00')
from (values
  ('T1', 'social_media', 'approved', 'manual', '03-02 18:30', '03-03 10:00', null),
  ('T2', 'performance_ads', 'approved', 'manual', '03-20 18:30', '03-05 10:00', null),
  ('T3', 'tech', 'approved', 'manual', '03-20 18:30', '03-20 10:00', null),
  ('T4', 'social_media', 'approved', 'manual', '03-28 18:30', '04-01 00:30', null),
  -- from decisions, due in the week: TD1 in time, TD2 late, TD3 open, TD4 cancelled
  ('TD1', 'management', 'closed', 'decision', '03-05 18:30', '03-05 16:00', '03-05 17:00'),
  ('TD2', 'management', 'closed', 'decision', '03-06 18:30', '03-07 10:00', '03-07 11:00'),
  ('TD3', 'management', 'in_progress', 'decision', '03-07 18:30', null, null),
  ('TD4', 'management', 'cancelled', 'decision', '03-07 18:30', null, null),
  -- improvements, due in the month
  ('TI1', 'studio', 'closed', 'improvement', '03-10 18:30', '03-10 10:00', '03-10 11:00'),
  ('TI2', 'social_media', 'assigned', 'improvement', '03-12 18:30', null, null),
  -- past due at the end of the week: OT1 approved on the 12th, OT2 open, OT3 cancelled on the 11th; OT4 was cancelled on the 6th
  ('OT1', 'studio', 'closed', 'manual', '03-04 18:30', '03-12 10:00', '03-13 10:00'),
  ('OT2', 'tech', 'assigned', 'manual', '03-09 18:30', null, null),
  ('OT3', 'social_media', 'cancelled', 'manual', '03-05 18:30', null, null),
  ('OT4', 'social_media', 'cancelled', 'manual', '03-05 18:30', null, null)) v(c, d, s, o, due, ap, cl);
insert into public.audit_log (action, table_name, record_id, at, before, after)
select 'update', 'tasks', t.id, pg_temp.at(a), to_jsonb(t) || '{"status": "assigned"}', to_jsonb(t)
from (values ('OT3', '03-11 10:00'), ('OT4', '03-06 10:00')) v(c, a) join public.tasks t on t.id = pg_temp.i(v.c);

-- Reviews. First rounds in March: T1 yes, T2 no, T3 yes, M3 yes, an ad creative no. T2's second round and T4's
-- (1 April in India, 31 March in UTC) do not count.
insert into public.reviews (id, record_type, record_id, round, reviewer_id, decision, decided_at, created_at)
select pg_temp.i('R' || n), t, pg_temp.i(r), o, pg_temp.i('tl2'), d::public.review_decision, pg_temp.at(a), pg_temp.at(a)
from (values (1, 'task', 'T1', 1, 'approved', '03-03 10:00'), (2, 'task', 'T2', 1, 'changes_requested', '03-04 10:00'),
             (3, 'task', 'T2', 2, 'approved', '03-05 10:00'), (4, 'task', 'T3', 1, 'approved', '03-20 10:00'),
             (5, 'milestone', 'M3', 1, 'approved', '03-06 10:00'), (6, 'ad_creative', 'AD1', 1, 'rejected', '03-10 10:00'),
             (7, 'task', 'T4', 1, 'approved', '04-01 00:30')) v(n, t, r, o, d, a);

-- Decisions needed in the week: DC1 in time, DC2 a day late, DC3 open. DC4 cancelled, DC5 needed later.
insert into public.decisions (id, title, decider_id, required_by, status, decided_at, created_at)
select pg_temp.i(c), c, 'a0000000-0000-4000-8000-000000000002', r::date, s::public.decision_status, pg_temp.at(a), pg_temp.at('02-20 10:00')
from (values ('DC1', '2025-03-05', 'decided', '03-05 22:00'), ('DC2', '2025-03-06', 'decided', '03-07 10:00'),
             ('DC3', '2025-03-07', 'open', null), ('DC4', '2025-03-07', 'cancelled', null), ('DC5', '2025-03-12', 'open', null)) v(c, r, s, a);

-- Weekly summaries due Monday 3 March 11:00, from four departments: Social and Performance in time, SEO late,
-- Studio none.
insert into public.department_summaries (id, department_id, week_start, submitted_by, submitted_at, is_late, created_at)
values (pg_temp.i('S1'), pg_temp.dept('social_media'), '2025-03-03', 'a0000000-0000-4000-8000-000000000009', pg_temp.at('03-03 10:00'), false, pg_temp.at('03-03 10:00')),
       (pg_temp.i('S2'), pg_temp.dept('performance_ads'), '2025-03-03', pg_temp.i('tl2'), pg_temp.at('03-03 10:30'), false, pg_temp.at('03-03 10:30')),
       (pg_temp.i('S3'), pg_temp.dept('seo'), '2025-03-03', pg_temp.i('tl2'), pg_temp.at('03-03 15:00'), true, pg_temp.at('03-03 15:00'));

-- Handoffs due in the week: H1 and H4 accepted in time, H2 a day late, H3 waiting, H5 declined.
insert into public.handoffs (id, from_department_id, to_department_id, due_on, status, accepted_at, decline_reason, created_at)
select pg_temp.i(c), pg_temp.dept(f), pg_temp.dept(t), d::date, s::public.handoff_status, pg_temp.at(a), case when s = 'declined' then 'Fictional' end, pg_temp.at('02-28 10:00')
from (values ('H1', 'social_media', 'performance_ads', '2025-03-05', 'accepted', '03-04 10:00'),
             ('H2', 'social_media', 'studio', '2025-03-06', 'accepted', '03-07 10:00'),
             ('H3', 'performance_ads', 'seo', '2025-03-07', 'requested', null),
             ('H4', 'studio', 'tech', '2025-03-08', 'done', '03-08 20:00'),
             ('H5', 'seo', 'social_media', '2025-03-04', 'declined', null)) v(c, f, t, d, s, a);

-- Escalations have 4 working hours (09:30 to 18:30, Monday to Saturday).
insert into public.threads (id, record_type, record_id, page_key, record_label, type, status, created_at, resolved_at)
select pg_temp.i(c), 'brand', pg_temp.i('A'), 'brands', 'Kpi brand A', y::public.thread_type, s::public.thread_status, pg_temp.at(b), pg_temp.at(r)
from (values ('E1', 'escalation', 'resolved', '03-03 10:00', '03-03 13:59'),   -- due 14:00: in time
             ('E2', 'escalation', 'resolved', '03-07 16:30', '03-08 11:00'),   -- due Saturday 11:30: in time
             ('E3', 'escalation', 'resolved', '03-04 10:00', '03-05 10:00'),   -- late
             ('E4', 'escalation', 'open', '03-05 10:00', null),
             ('E5', 'escalation', 'cancelled', '03-05 10:00', null),
             ('E6', 'escalation', 'open', '03-09 12:00', null),                -- Sunday: due Monday the 10th
             ('E7', 'question', 'open', '03-05 10:00', null),
             ('E8', 'escalation', 'resolved', '03-01 17:00', '03-03 11:00')) v(c, y, s, b, r);  -- due Monday 12:00: in time

-- Client reports due in March.
insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, sent_at, summary, created_at)
select pg_temp.i(c), pg_temp.i(b), k::public.report_kind, s, '2025-02-01', '2025-02-28', pg_temp.at(d), pg_temp.at(e), m, pg_temp.at('03-01 10:00')
from (values ('RP1', 'A', 'monthly', 'ads', '03-05 18:30', '03-05 12:00', ' '),
             ('RP2', 'A', 'monthly', 'social', '03-05 18:30', '03-06 12:00', 'Reach grew'),
             ('RP3', 'B', 'monthly', 'all', '03-05 18:30', '03-05 12:00', 'Leads held'),
             ('RP4', 'C', 'monthly', 'all', '03-05 18:30', '03-05 12:00', 'Studio only'),
             ('RP5', 'I', 'monthly', 'social', '03-05 18:30', '03-05 12:00', 'Internal'),
             ('RP6', 'B', 'daily', 'performance_marketing', '03-06 07:30', null, null)) v(c, b, k, s, d, e, m);

-- Client issues due in the week.
insert into public.client_issues (id, brand_id, raised_on, summary, department_id, due_at, status, resolved_at, created_at)
select pg_temp.i(c), pg_temp.i(b), pg_temp.at('03-03 10:00'), 'Fictional', pg_temp.dept(d), pg_temp.at('03-04 12:00'), s::public.issue_status, pg_temp.at(r), pg_temp.at('03-03 10:00')
from (values ('I1', 'A', 'social_media', 'resolved', '03-04 11:00'), ('I2', 'B', 'performance_ads', 'resolved', '03-05 11:00'),
             ('I3', 'A', 'seo', 'open', null), ('I4', 'C', 'studio', 'open', null), ('I5', 'I', 'social_media', 'open', null),
             ('I6', 'A', 'social_media', 'cancelled', null)) v(c, b, d, s, r);

-- SOW lines. A: L1 Social with a goal, L2 Performance with a goal, L3 Social with none, L5 Studio. B: L4 Performance
-- with a goal. The draft SOW of C does not count.
insert into public.sows (id, brand_id, contract_id, status, signed_on, version, created_at)
values (pg_temp.i('SWA'), pg_temp.i('A'), pg_temp.i('KA'), 'signed', '2025-01-05', 1, pg_temp.at('01-05 10:00')),
       (pg_temp.i('SWB'), pg_temp.i('B'), pg_temp.i('KB'), 'signed', '2025-01-05', 2, pg_temp.at('01-05 10:00')),
       (pg_temp.i('SWC'), pg_temp.i('C'), pg_temp.i('KC'), 'draft', null, 3, pg_temp.at('01-05 10:00'));
insert into public.sow_items (id, sow_id, service_id, deliverable, goal_metric, created_at)
select pg_temp.i(c), pg_temp.i(w), pg_temp.svc(s), 'Fictional', g, pg_temp.at('01-05 10:00')
from (values ('L1', 'SWA', 'social_media', 'Reach 1 lakh'), ('L2', 'SWA', 'performance_marketing', 'ROAS 2.5x'), ('L3', 'SWA', 'social_media', ''),
             ('L4', 'SWB', 'performance_marketing', '40 leads'), ('L5', 'SWA', 'photography', '10 photos'), ('L6', 'SWC', 'social_media', 'Reach')) v(c, w, s, g);

-- Blockers.
insert into public.blockers (id, task_id, project_id, status, severity, created_at, resolved_at)
select pg_temp.i(c), pg_temp.i(t), pg_temp.i(p), s::public.blocker_status, 'high', pg_temp.at(b), pg_temp.at(r)
from (values ('B1', 'T3', null, 'open', '03-01 10:00', null),              -- Tech
             ('B2', null, 'P2', 'resolved', '03-04 10:00', '03-06 10:00'),  -- Studio: still open on the 5th
             ('B3', 'T1', null, 'resolved', '03-02 10:00', '03-05 10:00'),  -- Social: resolved on the 5th
             ('B4', 'T1', null, 'cancelled', '03-02 10:00', null),
             ('B5', 'T1', null, 'open', '03-06 10:00', null),               -- raised later
             ('B6', 'T1', null, 'open', '03-02 10:00', null)) v(c, t, p, s, b, r);  -- Social
-- For the breakdowns: OT2 is on brand B (amber), TD3 on D (red), T2 (approved) on A. O5 was lost on the 5th.
update public.tasks set brand_id = pg_temp.i('B') where id = pg_temp.i('OT2');
update public.tasks set brand_id = pg_temp.i('D') where id = pg_temp.i('TD3');
update public.tasks set brand_id = pg_temp.i('A') where id = pg_temp.i('T2');
update public.opportunities set lost_at_stage = 'proposal' where id = pg_temp.i('O5');
insert into public.audit_log (action, table_name, record_id, at, before, after)
select 'update', 'opportunities', o.id, pg_temp.at('03-05 10:00'), to_jsonb(o) || '{"stage": "proposal"}', to_jsonb(o) from public.opportunities o where o.id = pg_temp.i('O5');
insert into public.proposals (id, opportunity_id, version, status, sent_at, created_at)
select pg_temp.i(c), pg_temp.i(o), 1, s::public.proposal_status, pg_temp.at(a), pg_temp.at('02-20 10:00')
from (values ('PR1', 'O2', 'sent', '03-04 10:00'), ('PR2', 'O1', 'sent', '02-21 10:00'), ('PR3', 'O3', 'accepted', '03-05 10:00'),
             ('PR4', 'O7', 'sent', '03-04 10:00'), ('PR5', 'O4', 'drafting', null)) v(c, o, s, a);
set local session_replication_role = origin;

-- Weeks used below: 7 to 13 April has nothing due; 1 to 7 January 2024 is before anything was recorded.

-- =====================================================================================================
-- Founder
-- =====================================================================================================
-- FND-01: active P1 green, P2 amber, P3 green: 2 of 3.
select is(pg_temp.week('FND-01', 'company'), '2/3 2 [3] complete', 'FND-01: 2 green of 3 active projects');
select is(pg_temp.week('FND-01', 'person:founder'), '2/3 2 [3] complete', 'FND-01: the same on the Founder''s scorecard');
select is(pg_temp.week_after($$update public.projects set health = null where id = pg_temp.i('P3')$$, 'FND-01', 'company'),
  '1/2 1 [2] incomplete', 'FND-01: a project with no health is left out and the row is incomplete');
select is(pg_temp.week_after($$update public.projects set status = 'done'$$, 'FND-01', 'company'), '0/0 - [0] complete', 'FND-01: no active project: no value');
select is(pg_temp.after($$update public.projects set status = 'done'$$, 'FND-01', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-01: before the first project: not known');

-- FND-02: due M1 M2 M3 M4 M7; in time M1 M3 M7: 3 of 5.
select is(pg_temp.week('FND-02', 'company'), '3/5 60 [5] complete', 'FND-02: 3 of 5 milestones in time (days are Indian days)');
select is(pg_temp.week('FND-02', 'person:founder'), '3/5 60 [5] complete', 'FND-02: on the Founder''s scorecard');
select is((select r.source_record_ids from kpi.fnd_02('2025-03-03', '2025-03-09') r where r.subject_type = 'company'),
  array(select pg_temp.i(x) from unnest('{M1,M2,M3,M4,M7}'::text[]) x order by 1), 'FND-02: the records are exactly the five milestones due, sorted');
select is(pg_temp.week_after($$update public.milestones set accepted_at = null where id = pg_temp.i('M3')$$, 'FND-02', 'company'),
  '2/4 50 [4] incomplete', 'FND-02: accepted with no time: left out, incomplete');
select is(pg_temp.week_after($$update public.milestones set accepted_at = null, status = 'accepted'$$, 'FND-02', 'company'),
  '-/- - [0] incomplete', 'FND-02: every time missing: no number, not 0');
select is(pg_temp.got('FND-02', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'FND-02: nothing due: no value');
select is(pg_temp.got('FND-02', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-02: before the first milestone: not known');

-- FND-03: A green, B amber, C green (on notice), D red. Not I (internal) nor E (onboarding): 2 of 4.
select is(pg_temp.week('FND-03', 'company'), '2/4 2 [4] complete', 'FND-03: 2 green of 4 client brands; the internal brand is not counted (Q-14)');
select is(pg_temp.week_after($$update public.brands set health_updated_at = '2025-02-20 11:00+05:30' where id = pg_temp.i('D')$$, 'FND-03', 'company'),
  '2/3 2 [3] incomplete', 'FND-03: a health call older than 8 days is stale: left out, incomplete');
select is(pg_temp.week_after($$update public.brands set status = 'churned'$$, 'FND-03', 'company'), '0/0 - [0] complete', 'FND-03: no active brand: no value');
select is(pg_temp.after($$update public.brands set status = 'churned'$$, 'FND-03', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-03: before the first brand: not known');

-- FND-04: O1 10,00,000 + O2 25,00,000 + O3 5,00,000 = 40,00,000 paise.
select is(pg_temp.week('FND-04', 'company'), '4000000/- 4000000 [3] complete', 'FND-04: open deals add up to 40,00,000 paise; won, lost, duplicate and internal ones are out');
select is(pg_temp.week_after($$update public.opportunities set expected_monthly_value = null where id = pg_temp.i('O1')$$, 'FND-04', 'company'),
  '3000000/- 3000000 [2] incomplete', 'FND-04: a deal with no value: incomplete');
select is(pg_temp.week_after($$update public.opportunities set expected_monthly_value = null$$, 'FND-04', 'company'), '-/- - [0] incomplete', 'FND-04: no values at all: no number, not 0');
select is(pg_temp.week_after($$update public.opportunities set stage = 'lost'$$, 'FND-04', 'company'), '0/- 0 [0] complete', 'FND-04: no open deal: 0');
select is(pg_temp.after($$update public.opportunities set stage = 'lost'$$, 'FND-04', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-04: before the first deal: not known, not 0');

-- FND-05: T1 yes, T2 no, T3 yes, M3 yes, AD1 no: 3 of 5. Agency T1 T2 AD1: 1 of 3.
select is(pg_temp.month('FND-05', 'company'), '3/5 60 [5] complete', 'FND-05: 3 of 5 first reviews approved');
select is(pg_temp.month('FND-05', 'unit:agency'), '1/3 33.33 [3] complete', 'FND-05: Agency 1 of 3');
select is(pg_temp.month('FND-05', 'unit:tech'), '1/1 100 [1] complete', 'FND-05: Tech 1 of 1');
select is(pg_temp.month('FND-05', 'unit:studio'), '1/1 100 [1] complete', 'FND-05: Studio 1 of 1 (a milestone of its project)');
select is(pg_temp.month('FND-05', 'unit:shared'), '0/0 - [0] complete', 'FND-05: a unit with no review: no value');
select is(pg_temp.got('FND-05', '2025-05-01', '2025-05-31', 'company'), '0/0 - [0] complete', 'FND-05: a month with no review: no value');
select is(pg_temp.got('FND-05', '2024-01-01', '2024-01-31', 'company'), '-/- - [0] incomplete', 'FND-05: before the first review: not known (a review row always has its decision, so this is its missing input)');

-- FND-06: DC1 yes, DC2 no, DC3 no: 1 of 3.
select is(pg_temp.week('FND-06', 'company'), '1/3 33.33 [3] complete', 'FND-06: 1 of 3 decisions in time');
select is(pg_temp.week_after($$update public.decisions set decided_at = null where id = pg_temp.i('DC1')$$, 'FND-06', 'company'), '0/2 0 [2] incomplete', 'FND-06: decided with no time: left out, incomplete');
select is(pg_temp.got('FND-06', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'FND-06: nothing due');
select is(pg_temp.got('FND-06', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-06: before the first decision');

-- FND-07: four departments owe one; Social and Performance in time: 2 of 4.
select is(pg_temp.week('FND-07', 'company'), '2/4 50 [4] complete', 'FND-07: 2 of 4 departments in time (one late, one never)');
select is((select r.source_record_ids from kpi.fnd_07('2025-03-03', '2025-03-09') r where r.subject_type = 'company'),
  array(select x from unnest(array[pg_temp.i('S1'), pg_temp.i('S2'), pg_temp.i('S3'), pg_temp.dept('studio')]) x order by 1), 'FND-07: the records are the summaries, and the department where there is none');
select is(pg_temp.week_after($$update public.department_summaries set is_late = null where id = pg_temp.i('S1')$$, 'FND-07', 'company'), '1/3 33.33 [3] incomplete', 'FND-07: submitted, late or not unknown: incomplete');
select is(pg_temp.got('FND-07', '2025-04-08', '2025-04-13', 'company'), '0/0 - [0] complete', 'FND-07: days with no summary due');
select is(pg_temp.after($$update public.departments set lead_person_id = null$$, 'FND-07', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'FND-07: before the first summary');

-- =====================================================================================================
-- Business Head
-- =====================================================================================================
-- BH-01: Agency M1 M2 M7 2 of 3; Studio M3 1 of 1; Tech M4 0 of 1. Company 3 of 5 = 60, not the average 55.56.
select is(pg_temp.week('BH-01', 'company'), '3/5 60 [5] complete', 'BH-01: the company is the sum over the sum (60), not the average of the units (55.56)');
select is(pg_temp.week('BH-01', 'person:business_head'), '3/5 60 [5] complete', 'BH-01: on the Business Head''s scorecard');
select is(pg_temp.week('BH-01', 'unit:agency'), '2/3 66.67 [3] complete', 'BH-01: Agency');
select is(pg_temp.week('BH-01', 'unit:studio'), '1/1 100 [1] complete', 'BH-01: Studio');
select is(pg_temp.week('BH-01', 'unit:tech'), '0/1 0 [1] complete', 'BH-01: Tech: one was due and not accepted, so a real 0');
select is(pg_temp.week_after($$update public.milestones set accepted_at = null where id = pg_temp.i('M3')$$, 'BH-01', 'unit:studio'), '-/- - [0] incomplete', 'BH-01: Studio''s only time is missing: no number');
select is(pg_temp.week_after($$update public.milestones set accepted_at = null where id = pg_temp.i('M3')$$, 'BH-01', 'unit:agency'), '2/3 66.67 [3] complete', 'BH-01: and Agency''s row stays complete');
select is(pg_temp.got('BH-01', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'BH-01: nothing due');

select is(pg_temp.week('BH-02', 'company'), '2/4 50 [4] complete', 'BH-02: 2 of 4 weekly summaries in time');
select is(pg_temp.week_after($$update public.department_summaries set is_late = null where id = pg_temp.i('S1')$$, 'BH-02', 'company'), '1/3 33.33 [3] incomplete', 'BH-02: missing input');
select is(pg_temp.got('BH-02', '2025-04-08', '2025-04-13', 'company'), '0/0 - [0] complete', 'BH-02: nothing due');

-- BH-03: H1 and H4 of five: 40.
select is(pg_temp.week('BH-03', 'company'), '2/5 40 [5] complete', 'BH-03: 2 of 5 handoffs accepted in time; the declined one was due');
select is(pg_temp.week_after($$update public.handoffs set accepted_at = null where id = pg_temp.i('H4')$$, 'BH-03', 'company'), '1/4 25 [4] incomplete', 'BH-03: missing input');
select is(pg_temp.got('BH-03', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'BH-03: nothing due');
select is(pg_temp.got('BH-03', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'BH-03: before the first handoff');

-- BH-04: due E1 E2 E3 E4 E8; in time E1 E2 E8: 3 of 5.
select is(pg_temp.week('BH-04', 'company'), '3/5 60 [5] complete', 'BH-04: 3 of 5 escalations in 4 working hours (nights and Sunday do not count)');
select is(pg_temp.week_after($$insert into public.holidays (day, name) values ('2025-03-03', 'Fictional holiday')$$, 'BH-04', 'company'), '3/5 60 [5] complete',
  'BH-04: with Monday a holiday E1 and E8 are due on Tuesday, still in time');
select is(pg_temp.week_after($$update public.settings set value = value || '{"escalation": "1_working_hours"}' where key = 'remark_default_reply_by'$$, 'BH-04', 'company'), '0/4 0 [4] complete',
  'BH-04: with 1 working hour nothing is in time, and E8 was due on Saturday, the week before');
select is(pg_temp.week_after($$update public.threads set resolved_at = null where id = pg_temp.i('E1')$$, 'BH-04', 'company'), '2/4 50 [4] incomplete', 'BH-04: missing input');
select is(pg_temp.got('BH-04', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'BH-04: nothing due');
select is(pg_temp.got('BH-04', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'BH-04: before the first remark');

select is(pg_temp.week('BH-05', 'company'), '2/4 2 [4] complete', 'BH-05: 2 green of 4 client brands');
select is(pg_temp.week_after($$update public.brands set health = null where id = pg_temp.i('A')$$, 'BH-05', 'company'), '1/3 1 [3] incomplete', 'BH-05: missing input');
select is(pg_temp.week_after($$update public.brands set status = 'churned'$$, 'BH-05', 'company'), '0/0 - [0] complete', 'BH-05: no active brand');

-- BH-06: TD1 yes, TD2 no, TD3 no: 1 of 3.
select is(pg_temp.week('BH-06', 'company'), '1/3 33.33 [3] complete', 'BH-06: 1 of 3 tasks from decisions closed in time');
select is(pg_temp.week_after($$update public.tasks set closed_at = null where id = pg_temp.i('TD1')$$, 'BH-06', 'company'), '0/2 0 [2] incomplete', 'BH-06: missing input');
select is(pg_temp.got('BH-06', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'BH-06: nothing due');
select is(pg_temp.week_after($$update public.tasks set source = 'manual'$$, 'BH-06', 'company'), '-/- - [0] incomplete', 'BH-06: no task was ever made from a decision: not known');

-- =====================================================================================================
-- Digital Marketing Head
-- =====================================================================================================
-- DMH-01: A green, B amber have a live Agency line. C is Studio only, D's line ended, I is internal: 1 of 2.
select is(pg_temp.week('DMH-01', 'unit:agency'), '1/2 1 [2] complete', 'DMH-01: 1 green of 2 Agency client brands');
select is(pg_temp.week('DMH-01', 'person:digital_marketing_head'), '1/2 1 [2] complete', 'DMH-01: on the scorecard');
select is(pg_temp.week_after($$update public.brands set health_updated_at = null where id = pg_temp.i('B')$$, 'DMH-01', 'unit:agency'), '1/1 1 [1] incomplete', 'DMH-01: missing input');
select is(pg_temp.week_after($$update public.contracts set status = 'ended'$$, 'DMH-01', 'unit:agency'), '0/0 - [0] complete', 'DMH-01: no Agency client');
-- P5: ended by the night job after the last day of the week.
select is(array[pg_temp.week_after($$update public.contracts set status = 'ended', end_on = '2025-03-09' where status = 'active'$$, 'DMH-01', 'unit:agency'), pg_temp.week_after($$update public.contracts set status = 'ended', end_on = '2025-03-08' where status = 'active'$$, 'DMH-01', 'unit:agency'),
                pg_temp.week_after($$update public.contracts set status = 'ended', end_on = '2025-03-09', paused_on = '2025-03-01' where status = 'active'$$, 'DMH-01', 'unit:agency')],
  '{1/2 1 [2] complete,0/0 - [0] complete,0/0 - [0] complete}'::text[], 'DMH-01: contracts whose last day is the last of the week count for it; not when they ended the day before, or during a pause');
select is(pg_temp.got('DMH-01', '2024-01-01', '2024-01-07', 'unit:agency'), '-/- - [0] incomplete', 'DMH-01: before the first contract');

select is(pg_temp.week('DMH-02', 'unit:agency'), '2/3 66.67 [3] complete', 'DMH-02: Agency milestones M1 and M7 of three');
select is(pg_temp.week('DMH-02', 'person:digital_marketing_head'), '2/3 66.67 [3] complete', 'DMH-02: on the scorecard');
select is(pg_temp.week_after($$update public.milestones set accepted_at = null where id = pg_temp.i('M2')$$, 'DMH-02', 'unit:agency'), '2/2 100 [2] incomplete', 'DMH-02: missing input');
select is(pg_temp.got('DMH-02', '2025-04-07', '2025-04-13', 'unit:agency'), '0/0 - [0] complete', 'DMH-02: nothing due');

-- DMH-03: H1 yes, H3 no, H5 no. H2 and H4 involve Studio or Tech.
select is(pg_temp.week('DMH-03', 'unit:agency'), '1/3 33.33 [3] complete', 'DMH-03: 1 of 3 handoffs inside the Agency');
select is(pg_temp.week_after($$update public.handoffs set accepted_at = null where id = pg_temp.i('H1')$$, 'DMH-03', 'unit:agency'), '0/2 0 [2] incomplete', 'DMH-03: missing input');
select is(pg_temp.got('DMH-03', '2025-04-07', '2025-04-13', 'unit:agency'), '0/0 - [0] complete', 'DMH-03: nothing due');

-- DMH-04: RP1 yes, RP2 a day late, RP3 yes, RP6 never. RP4 is a Studio client, RP5 internal: 2 of 4.
select is(pg_temp.month('DMH-04', 'unit:agency'), '2/4 50 [4] complete', 'DMH-04: 2 of 4 Agency reports in time; the internal brand is not counted (Q-14)');
select is(pg_temp.got('DMH-04', '2025-05-01', '2025-05-31', 'unit:agency'), '0/0 - [0] complete', 'DMH-04: nothing due');
select is(pg_temp.got('DMH-04', '2024-01-01', '2024-01-31', 'unit:agency'), '-/- - [0] incomplete', 'DMH-04: before the first report row: not known (an unsent report is a miss, not a missing input)');

-- DMH-05: T1 yes, T2 no. T3 is Tech.
select is(pg_temp.month('DMH-05', 'unit:agency'), '1/2 50 [2] complete', 'DMH-05: 1 of 2 first reviews');
select is(pg_temp.month('DMH-05', 'department:social_media'), '1/1 100 [1] complete', 'DMH-05: Social media');
select is(pg_temp.month('DMH-05', 'department:performance_ads'), '0/1 0 [1] complete', 'DMH-05: Performance ads');
select is(pg_temp.month('DMH-05', 'department:seo'), '0/0 - [0] complete', 'DMH-05: SEO had no review');
select is(pg_temp.month('DMH-05', 'department:tech'), 'no row', 'DMH-05: no row for a department outside the Agency');
select is(pg_temp.got('DMH-05', '2024-01-01', '2024-01-31', 'unit:agency'), '-/- - [0] incomplete', 'DMH-05: before the first review');

-- DMH-06: I1 yes, I2 no, I3 no. I4 is Studio's, I5 internal, I6 cancelled: 1 of 3.
select is(pg_temp.week('DMH-06', 'unit:agency'), '1/3 33.33 [3] complete', 'DMH-06: 1 of 3 issues resolved in time');
select is(pg_temp.week_after($$update public.client_issues set due_at = null where id = pg_temp.i('I1')$$, 'DMH-06', 'unit:agency'), '0/2 0 [2] incomplete', 'DMH-06: raised this week with no due time: incomplete');
select is(pg_temp.week_after($$update public.client_issues set department_id = null where id = pg_temp.i('I3')$$, 'DMH-06', 'unit:agency'), '1/2 50 [2] incomplete', 'DMH-06: an Agency client''s issue with no department: incomplete');
select is(pg_temp.got('DMH-06', '2025-04-07', '2025-04-13', 'unit:agency'), '0/0 - [0] complete', 'DMH-06: nothing due');
select is(pg_temp.got('DMH-06', '2024-01-01', '2024-01-07', 'unit:agency'), '-/- - [0] incomplete', 'DMH-06: before the first issue');

-- DMH-07: L1 yes; L2 no (its report has no write-up); L3 no (no goal); L4 yes. Records: 4 lines, RP2 and RP3.
select is(pg_temp.month('DMH-07', 'unit:agency'), '2/4 50 [6] complete', 'DMH-07: 2 of 4 lines have a goal and a write-up');
select is(pg_temp.got('DMH-07', '2025-03-01', '2025-03-04', 'unit:agency'), '0/0 - [0] complete', 'DMH-07: on the 4th no report is due yet: no value, not 0');
select is(pg_temp.month_after($$update public.client_reports set kind = 'weekly' where id = pg_temp.i('RP3')$$, 'DMH-07', 'unit:agency'), '1/3 33.33 [4] incomplete', 'DMH-07: no monthly report on file for a line: incomplete');
select is(pg_temp.month_after($$update public.sow_items set archived_at = now() where id = pg_temp.i('L2')$$, 'DMH-07', 'unit:agency'), '2/3 66.67 [5] complete', 'DMH-07: a line that was taken off the SOW does not count');
select is(pg_temp.month_after($$update public.sows set status = 'superseded'$$, 'DMH-07', 'unit:agency'), '0/0 - [0] complete', 'DMH-07: no active line');
select is(pg_temp.got('DMH-07', '2024-01-01', '2024-01-31', 'unit:agency'), '-/- - [0] incomplete', 'DMH-07: before the first SOW');

-- =====================================================================================================
-- Operations Head (oversees the four units by role, Q-35: all but Management and Shared functions)
-- =====================================================================================================
-- OPS-01: P1 and P3 have everything, P2 has no target end: 2 of 3; the Operations Head has all three.
select is(pg_temp.week('OPS-01', 'company'), '2/3 66.67 [3] complete', 'OPS-01: 2 of 3 active projects are filled in');
select is(pg_temp.week('OPS-01', 'person:operations_head'), '2/3 66.67 [3] complete', 'OPS-01: the Operations Head: the projects of the four units');
select is(pg_temp.week_after($$update public.milestones set status = 'accepted' where id = pg_temp.i('M4')$$, 'OPS-01', 'person:operations_head'), '1/3 33.33 [3] complete', 'OPS-01: a project with no open milestone has no next one');
select is(pg_temp.week_after($$update public.projects set status = 'done'$$, 'OPS-01', 'company'), '0/0 - [0] complete', 'OPS-01: no active project');
select is(pg_temp.after($$update public.projects set status = 'done'$$, 'OPS-01', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'OPS-01: before the first project');
select is(pg_temp.week_after($$update public.access_grants set expires_at = '2025-03-05 10:00+05:30'$$, 'OPS-01', 'person:operations_head'), '2/3 66.67 [3] complete', 'OPS-01: without any grant the same: the role gives the units');

-- OPS-02: company as BH-03; every one of them is from or to one of the four units.
select is(pg_temp.week('OPS-02', 'company'), '2/5 40 [5] complete', 'OPS-02: 2 of 5');
select is(pg_temp.week('OPS-02', 'person:operations_head'), '2/5 40 [5] complete', 'OPS-02: handoffs from or to the four units');
select is(pg_temp.week_after($$update public.handoffs set accepted_at = null where id = pg_temp.i('H4')$$, 'OPS-02', 'person:operations_head'), '1/4 25 [4] incomplete', 'OPS-02: missing input');
select is(pg_temp.got('OPS-02', '2025-04-07', '2025-04-13', 'company'), '0/0 - [0] complete', 'OPS-02: nothing due');

-- OPS-03 on 5 March: B1 Tech, B2 Studio, B6 Social: 3, all in the four units.
select is(pg_temp.got('OPS-03', '2025-03-05', '2025-03-05', 'company'), '3/- 3 [3] complete', 'OPS-03: 3 blockers open at the end of the day');
select is(pg_temp.got('OPS-03', '2025-03-05', '2025-03-05', 'person:operations_head'), '3/- 3 [3] complete', 'OPS-03: 3 in the four units');
select is(pg_temp.got('OPS-03', '2025-03-06', '2025-03-06', 'company'), '3/- 3 [3] complete', 'OPS-03: a day later B2 is resolved and B5 is new');
select is(pg_temp.after($$update public.blockers set resolved_at = null where id = pg_temp.i('B2')$$, 'OPS-03', '2025-03-05', '2025-03-05', 'company'), '2/- 2 [2] incomplete', 'OPS-03: resolved with no time: incomplete');
select is(pg_temp.after($$update public.blockers set status = 'cancelled'$$, 'OPS-03', '2025-03-05', '2025-03-05', 'company'), '0/- 0 [0] complete', 'OPS-03: none open: a real 0');
select is(pg_temp.got('OPS-03', '2024-01-01', '2024-01-01', 'company'), '-/- - [0] incomplete', 'OPS-03: before the first blocker: not known, not 0');

-- OPS-04 at the end of 9 March: TD3 Management, OT1 Studio, OT2 Tech, OT3 Social: 4.
select is(pg_temp.week('OPS-04', 'company'), '4/- 4 [4] complete', 'OPS-04: 4 tasks past due at the end of the week');
select is(pg_temp.week('OPS-04', 'person:operations_head'), '3/- 3 [3] complete', 'OPS-04: 3 in the four units, not the one of Management');
select is(pg_temp.week('OPS-04', 'department:studio'), '1/- 1 [1] complete', 'OPS-04: Studio (approved only on the 12th)');
select is(pg_temp.week('OPS-04', 'department:performance_ads'), '0/- 0 [0] complete', 'OPS-04: Performance ads has none');
select is(pg_temp.week_after($$update public.tasks set closed_at = null, approved_at = null where id = pg_temp.i('TD1')$$, 'OPS-04', 'company'), '4/- 4 [4] incomplete', 'OPS-04: closed with no time: incomplete');
select is(pg_temp.got('OPS-04', '2024-01-01', '2024-01-07', 'company'), '-/- - [0] incomplete', 'OPS-04: before the first task: not known, not 0');

-- OPS-05: the lead of Social yes; the lead of Performance and SEO no (SEO was late); the lead of Studio no.
select is(pg_temp.week('OPS-05', 'company'), '1/3 33.33 [4] complete', 'OPS-05: 1 of 3 Team Leads in time with everything they lead');
select is(pg_temp.week('OPS-05', 'person:operations_head'), '1/3 33.33 [4] complete', 'OPS-05: the Team Leads of the four units');
select is(pg_temp.week_after($$update public.department_summaries set is_late = null where id = pg_temp.i('S1')$$, 'OPS-05', 'company'), '0/2 0 [3] incomplete', 'OPS-05: missing input');
select is(pg_temp.got('OPS-05', '2025-04-08', '2025-04-13', 'company'), '0/0 - [0] complete', 'OPS-05: nothing due');

-- OPS-06: TI1 yes (Studio), TI2 no (Social).
select is(pg_temp.month('OPS-06', 'company'), '1/2 50 [2] complete', 'OPS-06: 1 of 2 improvements closed in time');
select is(pg_temp.month('OPS-06', 'person:operations_head'), '1/2 50 [2] complete', 'OPS-06: Studio''s and Social''s');
select is(pg_temp.month_after($$update public.tasks set status = 'closed' where id = pg_temp.i('TI2')$$, 'OPS-06', 'company'), '1/1 100 [1] incomplete', 'OPS-06: missing input');
select is(pg_temp.got('OPS-06', '2025-05-01', '2025-05-31', 'company'), '0/0 - [0] complete', 'OPS-06: nothing due');
select is(pg_temp.month_after($$update public.tasks set source = 'manual'$$, 'OPS-06', 'company'), '-/- - [0] incomplete', 'OPS-06: no improvement task was ever filed: not known');

-- =====================================================================================================
-- Breakdowns (docs/06: the splits the formulas name)
-- =====================================================================================================
select is(pg_temp.split('FND-01', '2025-03-03', '2025-03-09', 'company'), 'health:green=2/3, health:amber=1/3', 'FND-01: projects by health');
select is((select r.breakdown -> 2 from kpi.fnd_01('2025-03-03', '2025-03-09') r where r.subject_type = 'company'), '{"by": "health", "key": "red", "num": 0, "den": 3}'::jsonb,
  'a breakdown is a list of {by, key, num, den}; a key with nothing is there, with 0');
-- Escalations E4 and E6 are open on brand A. Issues I3 and I4 are past due; I5 is of the internal brand.
select is(pg_temp.split('FND-03', '2025-03-03', '2025-03-09', 'company'),
  'health:green=2/4, health:amber=1/4, health:red=1/4, escalations_open:brands=2, issues_past_due:client_issues=2', 'FND-03: brands by health; open escalations; issues past due');
-- PR1 and PR3 were sent in the week (PR4 is of the internal brand); PR1 and PR2 wait. O4 was won on 2 March.
select is(pg_temp.split('FND-04', '2025-03-01', '2025-03-09', 'company'),
  'stage:lead=1/3, stage:proposal=1/3, stage:payment=1/3, stage_value:lead=1000000/4000000 inr, stage_value:proposal=2500000/4000000 inr, stage_value:payment=500000/4000000 inr, '
  || 'proposals_sent:period=2, proposals_waiting:now=2, outcome:won=1/2, outcome:lost=1/2, lost_at:proposal=1/1', 'FND-04: deals and paise by stage; proposals; wins and losses; where they were lost');
select is(pg_temp.split('FND-04', '2025-03-10', '2025-03-16', 'company') ~ 'outcome|proposals_sent|lost_at', false, 'FND-04: no win, loss or proposal of another week');
-- OT2 (brand B, amber) and TD3 (brand D, red) are past due; T2 (brand A) is approved.
select is(pg_temp.split('BH-05', '2025-03-03', '2025-03-09', 'company'),
  'health:green=2/4, health:amber=1/4, health:red=1/4, overdue_tasks:amber=1/2, overdue_tasks:red=1/2', 'BH-05: brands by health, with the overdue tasks of each colour');
select is(pg_temp.split('DMH-01', '2025-03-03', '2025-03-09', 'unit:agency'), 'health:green=1/2, health:amber=1/2', 'DMH-01: Agency brands by health; a Tech task on B is not an Agency commitment');
create function pg_temp.split_after(p_change text, p_code text, p_subject text) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    execute p_change;
    v := pg_temp.split(p_code, '2025-03-03', '2025-03-09', p_subject);
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;
select is(pg_temp.split_after($$update public.tasks set due_at = pg_temp.at('03-08 18:30'), brand_id = pg_temp.i('B') where id = pg_temp.i('TI2')$$, 'DMH-01', 'unit:agency'),
  'health:green=1/2, health:amber=1/2, overdue_commitments:tasks=1', 'DMH-01: an overdue Social media task on B is');
select is(pg_temp.split_after($$update public.brands set health_updated_at = null where id = pg_temp.i('B')$$, 'BH-05', 'company'),
  'health:green=2/4, health:red=1/4, health:not_reviewed=1/4, overdue_tasks:red=1/2, overdue_tasks:not_reviewed=1/2', 'a brand that was not reviewed is shown as that, not under its old colour');
-- On 5 March: B1 is 4 days old, B6 3 days, B2 1 day.
select is(pg_temp.split('OPS-03', '2025-03-05', '2025-03-05', 'company'), 'age:days_0_2=1/3, age:days_3_7=2/3, severity:high=3/3', 'OPS-03: by age and severity');
select is(pg_temp.split('OPS-03', '2025-03-05', '2025-03-05', 'person:operations_head'), 'age:days_0_2=1/3, age:days_3_7=2/3, severity:high=3/3', 'OPS-03: what the Operations Head oversees');
select is(pg_temp.split('OPS-04', '2025-03-03', '2025-03-09', 'company'), 'status:not_started=2/4, status:in_progress=1/4, status:not_known=1/4', 'OPS-04: by status at the end of the week');
select is(pg_temp.split('OPS-04', '2025-03-03', '2025-03-09', 'department:tech'), 'status:not_started=1/1', 'OPS-04: a department''s own');
select is((select r.breakdown from kpi.ops_03('2024-01-01', '2024-01-01') r where r.subject_type = 'company'), null, 'nothing known: no breakdown, not a list of zeros');

select * from finish();
rollback;
