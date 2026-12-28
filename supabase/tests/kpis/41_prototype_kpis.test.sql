-- P5-L5: the KPI catalogue of the prototype (user decisions, 28 Dec 2026; docs/02 F19, docs/06): names, order, cadence and
-- evidence; the two KPIs that left the scorecards; CPL / CPR as one KPI; the 12 new ones on a seed worked out by hand; who
-- reads those of the Portal Admin and of an employee. Fixtures are fictional and rolled back.
begin;
select plan(44);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);
create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p5l5p:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.id, q), '-'), ' ' order by u.n) from pg_temp.users u $$;
-- 'numerator/denominator value complete [breakdown without zeros]' of one subject.
create function pg_temp.got(p_code text, p_type text, p_id uuid, p_from date, p_to date) returns text language plpgsql as $$
declare
  v text;
begin
  execute format($q$
    select coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-') || ' ' || coalesce(trim_scale(r.actual_value)::text, '-')
           || case when r.data_complete then ' complete' else ' incomplete' end
           || coalesce(' ' || (select string_agg((e ->> 'key') || '=' || (e ->> 'num'), ',' order by n) from jsonb_array_elements(r.breakdown) with ordinality x(e, n) where e ->> 'num' <> '0'), '')
    from kpi.%I($1, $2) r where r.subject_type = $3 and r.subject_id = $4 $q$, kpi.function_of(p_code)) into v using p_from, p_to, p_type, p_id;
  return coalesce(v, 'no row');
end $$;

-- =====================================================================================================
-- The catalogue
-- =====================================================================================================
create function pg_temp.names(p_role text, p_dept text default null) returns text language sql stable as $$
  select string_agg(d.name, ' | ' order by d.sort) from public.kpi_definitions d where d.role::text = p_role and d.department_code is not distinct from p_dept and not d.retired $$;
select is(pg_temp.names('team_lead', 'performance_ads'), 'Campaign launch adherence | Budget pacing | CPL / CPR | ROAS | Tracking health | Optimization evidence', 'Performance ads: the six of the prototype, in its order');
select is(pg_temp.names('team_lead', 'studio'), 'Package delivery this month | Production brief readiness | Asset delivery turnaround | Creative replacement turnaround | Re-shoot / rework rate | File handover completeness | Shoot schedule adherence | First-pass asset approval',
  'Studio: the six of the prototype, then the two only the panel has');
select is(pg_temp.names('team_lead', 'ai'), 'Milestone acceptance | Proposal approval time | Evaluation quality | Critical defect trend | Deployment reliability | Documentation completeness | Feature acceptance rate', 'AI');
select is(pg_temp.names('team_lead', 'tech'), 'Sprint / milestone completion | Defect resolution SLA | Release success | SaaS accounts live | Change failure rate | Technical documentation | Production incidents', 'Tech');
select is(pg_temp.names('portal_admin'), 'Login mapping coverage | Pending access requests | Platform connections healthy | Access review completion | Leaver access removal', 'Portal Admin: five');
select is(pg_temp.names('sales_ops'), 'Lead assignment accuracy | CRM completeness | Duplicate lead rate | Follow-up queue accuracy', 'Sales Operations: without the weekly summary');
select is(pg_temp.names('employee'), 'Assigned work closure | Delivery timeliness | Work quality | Update completeness | Ownership and handoff | Late work | Open issues and blockers | Health of my projects | Remark response', 'Employee: their own work');
select is(array[(select count(*)::int from public.kpi_definitions where not retired), (select count(*)::int from public.kpi_definitions where retired)], '{127,2}'::int[], '127 on the scorecards, 2 off them');
select is_empty($$ select d.code from public.kpi_definitions d where coalesce(btrim(d.evidence), '') = '' or coalesce(btrim(d.cadence_text), '') = '' or d.sort is null $$, 'each says where its evidence comes from, how often it is looked at and where it stands');
select is(array(select d.code from public.kpi_definitions d where not d.retired and not exists (select 1 from kpi.registry() r where r.code = d.code)), '{ADM-04}'::text[], 'only the access review has no number: nothing records one');

-- Off every scorecard, list and form; the definition stays.
create function pg_temp.codes(p uuid) returns text language sql as $$
  select pg_temp.val(pg_temp.u('founder'), format('select string_agg(code, '' '') from public.kpi_scorecard(''person'', %L)', p)) $$;
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete)
select 'SOP-05', t, s, p.period_start, p.period_end, 1, 1, 100, true
from kpi.period_of('week', work.local_date(now())) p, (values ('person', pg_temp.u('ops')), ('company', null)) v(t, s);
select is(pg_temp.codes(pg_temp.u('ops')), 'SOP-01 SOP-02 SOP-03 SOP-04', 'the scorecard of Sales Operations, also with an old number of it');
select is(pg_temp.val(pg_temp.u('founder'), $$select count(*)::text from public.kpi_scorecard('company', null) where code = 'SOP-05'$$), '0', 'and the company''s');
update public.role_profiles set default_kpi_codes = '{SOP-05,SOP-01}' where role = 'sales_ops';
select is(pg_temp.codes(pg_temp.u('ops')), 'SOP-01', 'a role profile that still names it does not bring it back');
select alike(pg_temp.val(pg_temp.u('founder'), format('select public.set_kpi_target(''SOP-05'', ''person'', %L, work.local_date(now()), 90, 80, null)::text', pg_temp.u('ops'))), '22023%on no scorecard any more', 'nobody sets a target for it');
select is(pg_temp.val(pg_temp.u('founder'), $$select coalesce(public.set_kpi_weights('sales_ops', null, '{"SOP-01":25,"SOP-02":25,"SOP-03":25,"SOP-04":25}', '{"SOP-01":null,"SOP-02":null,"SOP-03":null,"SOP-04":null}')::text, 'saved')$$), '', 'the weights of the four add up to 100 without it');
select is(pg_temp.codes(pg_temp.u('tl')), (select string_agg(d.code, ' ' order by d.department_code nulls first, d.sort) from public.kpi_definitions d where d.role = 'team_lead' and (d.department_code is null or d.department_code = 'social_media')),
  'a Team Lead: the role''s, then the department''s, each in the prototype''s order');

-- An employee sees their own scorecard and nothing of the department.
select is(pg_temp.codes(pg_temp.u('emp')), 'EMP-01 EMP-02 EMP-03 EMP-04 EMP-05 EMP-07 EMP-08 EMP-09 EMP-06', 'an employee: nine about their own work');
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete)
select 'SOC-01', 'department', pg_temp.dept('social_media'), p.period_start, p.period_end, 1, 2, 50, true from kpi.period_of('week', work.local_date(now())) p;
select is(array[pg_temp.val(pg_temp.u('emp'), format('select count(*)::text from public.kpi_scorecard(''department'', %L)', pg_temp.dept('social_media'))),
                pg_temp.val(pg_temp.u('emp'), $$select count(*)::text from public.kpi_measurements where subject_type <> 'person' or subject_id <> public.current_person_id()$$),
                pg_temp.val(pg_temp.u('emp'), $$select count(*)::text from public.kpi_scorecards()$$)], '{0,0,1}'::text[], 'and not one number of the department, by function or table');

-- =====================================================================================================
-- The new ones. The week is Mon 3 to Sun 9 March 2025, times IST
-- =====================================================================================================
set local session_replication_role = replica;
delete from public.audit_log;
delete from public.holidays;
delete from public.alerts;
delete from public.access_requests;
delete from public.monthly_deliverables;
update public.brands set status = 'paused';
update public.people set created_at = pg_temp.at('01-01 09:00'), joined_on = '2024-01-01', role_changed_at = null;
update public.departments set lead_person_id = pg_temp.u('tl') where code in ('studio', 'ai', 'tech');
insert into public.brands (id, slug, name, kind, status, account_manager_id, created_at) values
  (pg_temp.i('B1'), 'l5-b1', 'L5 one', 'client', 'active', pg_temp.u('am'), '2024-01-01'), (pg_temp.i('B2'), 'l5-b2', 'L5 two', 'client', 'active', pg_temp.u('am'), '2024-01-01'),
  (pg_temp.i('BI'), 'l5-bi', 'L5 own', 'internal', 'active', pg_temp.u('am'), '2024-01-01');

-- STU-08: 5 working days. Came on Mon 24 Feb: due Sat 1 March or Mon 3 March by the office days.
insert into public.ad_accounts (id, brand_id, platform, external_id, created_at) values (pg_temp.i('A'), pg_temp.i('B1'), 'meta', '955500001', pg_temp.at('01-01 09:00'));
insert into public.ad_creatives (id, ad_account_id, external_ad_id, created_at) select pg_temp.i('C' || n), pg_temp.i('A'), n::text, pg_temp.at('01-01 09:00') from generate_series(1, 4) n;
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, state, first_seen_at, last_seen_at, resolved_at, created_at)
select pg_temp.i('F' || n), 'creative_fatigue', 'creative_fatigue:' || pg_temp.i('C' || n), 'ad_creative', pg_temp.i('C' || n), pg_temp.u('tl'), 'low', 'Fictional', 'Fictional', '/', case when r is null then 'open' else 'resolved' end::public.alert_state,
       pg_temp.at(f), pg_temp.at(f), pg_temp.at(r), pg_temp.at(f)
from (values (1, '02-27 08:00', '03-01 08:00'), (2, '02-27 08:00', '03-08 08:00'), (3, '02-28 08:00', null), (4, '03-07 08:00', null)) v(n, f, r);
select is(pg_temp.got('STU-08', 'department', pg_temp.dept('studio'), '2025-03-03', '2025-03-09'), '1/3 33.33 complete', 'STU-08: replaced in two days; after nine; not at all; the fourth still has time');
select is(pg_temp.got('STU-08', 'person', pg_temp.u('tl'), '2025-03-03', '2025-03-09'), '1/3 33.33 complete', 'STU-08: the Team Lead of Studio reads the same');

-- AI-07: waiting at the end of Sunday the 9th.
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, waiting_since, created_at)
select pg_temp.i(c), 'L5-' || c, 'L5 ' || c, 'website', d.unit_id, d.id, pg_temp.u('tl'), s::public.project_status, pg_temp.at(w), pg_temp.at('01-02 09:00')
from (values ('P1', 'ai', 'awaiting_approval', '03-04 10:00'), ('P2', 'ai', 'awaiting_approval', '03-08 10:00'), ('P3', 'tech', 'awaiting_approval', '02-01 10:00'), ('P4', 'ai', 'build', null)) v(c, x, s, w)
join public.departments d on d.code = v.x;
select is(pg_temp.got('AI-07', 'department', pg_temp.dept('ai'), '2025-03-03', '2025-03-09'), '-/2 5 complete', 'AI-07: two wait, the longest 5 days; not the one of Tech');
insert into public.audit_log (at, action, table_name, record_id, before, after)
select pg_temp.at('03-10 10:00'), 'update', 'projects', p.id, to_jsonb(p), to_jsonb(p) || '{"status": "proposal_sent", "waiting_since": null}' from public.projects p where p.id = pg_temp.i('P1');
update public.projects set status = 'proposal_sent', waiting_since = null where id = pg_temp.i('P1');
select is(pg_temp.got('AI-07', 'department', pg_temp.dept('ai'), '2025-03-03', '2025-03-09'), '-/2 5 complete', 'AI-07: approved on Monday, the week before keeps its number');
select is(pg_temp.got('AI-07', 'department', pg_temp.dept('ai'), '2025-03-10', '2025-03-16'), '-/1 8 complete', 'AI-07: and the next one has the other');

-- STU-07 and TEC-07 read how things are now.
insert into public.sows (id, brand_id, version, status) values (pg_temp.i('S'), pg_temp.i('B1'), 1, 'signed');
insert into public.sow_items (id, sow_id, service_id, deliverable) select pg_temp.i('SI' || n), pg_temp.i('S'), (select id from public.services where code = c), 'L5 ' || n
from (values (1, 'video_production'), (2, 'photography'), (3, 'social_media'), (4, 'photography')) v(n, c);
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty, correction_qty, created_at)
select pg_temp.i('D' || n), pg_temp.i('B1'), pg_temp.i('SI' || n), '2025-03-01', p, d, c, pg_temp.at('03-01 01:00')
from (values (1, 10, 14, null::int), (2, 10, 5, -1), (3, 30, 30, null), (4, 0, 2, null)) v(n, p, d, c);
select is(pg_temp.got('STU-07', 'department', pg_temp.dept('studio'), '2025-03-01', '2025-03-09'), '14/20 70 complete', 'STU-07: 10 of 10 (14 were made) and 4 of 10; no social posts, nothing that was not planned');
update public.monthly_deliverables set delivered_qty = null where id = pg_temp.i('D1');
select is(pg_temp.got('STU-07', 'department', pg_temp.dept('studio'), '2025-03-01', '2025-03-09'), '4/10 40 incomplete', 'STU-07: a line nobody counted yet is missing, not 0');
-- The scope of both lines was loaded from a file on 5 March: only the corrected line counts.
update public.monthly_deliverables set delivered_qty = 0 where id = pg_temp.i('D1');
update public.sows set imported_on = '2025-03-05' where id = pg_temp.i('S');
select is(pg_temp.got('STU-07', 'department', pg_temp.dept('studio'), '2025-03-01', '2025-03-09'), '4/10 40 incomplete', 'STU-07: what was delivered before the scope was loaded is not known, so not 0');
update public.sows set imported_on = '2025-03-01' where id = pg_temp.i('S');
select is(pg_temp.got('STU-07', 'department', pg_temp.dept('studio'), '2025-03-01', '2025-03-09'), '4/20 20 complete', 'STU-07: loaded on the first day, the whole month is in the panel');
update public.sows set imported_on = null where id = pg_temp.i('S');
delete from public.contract_services;
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on)
select pg_temp.i(c), pg_temp.i(b), 'retainer', s::public.contract_status, '2025-01-01', e::date from (values ('K1', 'B1', 'active', null), ('K2', 'B1', 'active', null), ('K3', 'B2', 'paused', null), ('K4', 'BI', 'active', null), ('K5', 'B2', 'active', '2025-02-01')) v(c, b, s, e);
insert into public.contract_services (id, contract_id, service_id) select pg_temp.i('L' || c), pg_temp.i(c), (select id from public.services where code = 'saas_software') from unnest('{K1,K2,K3,K4,K5}'::text[]) c;
select is(pg_temp.got('TEC-07', 'department', pg_temp.dept('tech'), '2025-03-01', '2025-03-09'), '1/- 1 complete', 'TEC-07: a brand once; not a paused contract, an ended one or our own brand');

-- The employee: late work, open issues, project health.
delete from public.blockers;
delete from public.project_members;
update public.tasks set status = 'cancelled';
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, approved_at, project_id, created_at)
select pg_temp.i(c), 'L5-' || c, 'L5 ' || c, pg_temp.dept('social_media'), pg_temp.u('tl'), pg_temp.u(w), s::public.task_status, pg_temp.at(d), pg_temp.at(a), pg_temp.i(p), pg_temp.at('02-01 09:00')
from (values ('T1', 'emp', 'in_progress', '03-04 18:30', null, 'P4'), ('T2', 'emp', 'submitted', '03-05 18:30', null, null), ('T3', 'emp', 'approved', '03-05 18:30', '03-06 10:00', null),
             ('T4', 'emp', 'approved', '03-05 18:30', '03-12 10:00', 'P3'), ('T5', 'emp', 'assigned', '03-12 18:30', null, null), ('T6', 'tl', 'assigned', '03-04 18:30', null, null)) v(c, w, s, d, a, p);
insert into public.audit_log (at, action, table_name, record_id, before, after)
select pg_temp.at('03-12 10:00'), 'update', 'tasks', t.id, to_jsonb(t) || '{"status": "blocked", "approved_at": null}', to_jsonb(t) from public.tasks t where t.id = pg_temp.i('T4');
select is(pg_temp.got('EMP-07', 'person', pg_temp.u('emp'), '2025-03-03', '2025-03-09'), '3/- 3 complete in_progress=1,blocked=1,waiting_for_review=1', 'EMP-07: three were late on Sunday, one of them blocked then and done since');
insert into public.blockers (id, task_id, owner_id, raised_by, status, resolved_at, created_at)
select pg_temp.i(c), pg_temp.i(t), pg_temp.u(o), pg_temp.u(r), s::public.blocker_status, pg_temp.at(x), pg_temp.at('03-03 09:00')
from (values ('X1', 'T1', 'tl', 'tl', 'open', null), ('X2', 'T6', 'emp', 'tl', 'open', null), ('X3', 'T1', 'emp', 'emp', 'resolved', '03-05 09:00'), ('X4', 'T6', 'tl', 'tl', 'open', null)) v(c, t, o, r, s, x);
insert into public.defects (id, project_id, title, severity, status, owner_id, reported_on, created_at)
select pg_temp.i(c), pg_temp.i('P4'), 'L5', 'high', s, pg_temp.u(o), '2025-03-03', pg_temp.at('03-03 09:00') from (values ('E1', 'open', 'emp'), ('E2', 'fixed', 'emp'), ('E3', 'open', 'tl')) v(c, s, o);
insert into public.client_issues (id, brand_id, raised_on, summary, owner_id, status, created_at) values (pg_temp.i('I1'), pg_temp.i('B1'), pg_temp.at('03-03 09:00'), 'L5', pg_temp.u('emp'), 'responded', pg_temp.at('03-03 09:00'));
select is(pg_temp.got('EMP-08', 'person', pg_temp.u('emp'), '2025-03-03', '2025-03-09'), '4/- 4 complete blockers=2,defects=1,client_issues=1', 'EMP-08: a blocker on their task, one that is theirs to resolve, a defect and an issue; not what is done or a colleague''s');
update public.projects set health = 'red' where id = pg_temp.i('P4');
update public.projects set health = 'green', status = 'build', waiting_since = null where id in (pg_temp.i('P2'), pg_temp.i('P3'));
insert into public.project_members (id, project_id, person_id) values (pg_temp.i('PM'), pg_temp.i('P2'), pg_temp.u('emp'));
update public.projects set status = 'done' where id not in (pg_temp.i('P2'), pg_temp.i('P3'), pg_temp.i('P4'));
select is(pg_temp.got('EMP-09', 'person', pg_temp.u('emp'), '2025-03-03', '2025-03-09'), '1/2 1 complete green=1,red=1', 'EMP-09: the project they are a member of, and the one with an open task of theirs; not one whose task is done');

-- The Portal Admin.
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status, created_at)
select pg_temp.i('R' || n), pg_temp.u('emp'), 'brand', pg_temp.i('B' || n), 'L5', s::public.access_status, pg_temp.at(c) from (values (1, 'pending', '03-04 10:00'), (2, 'approved', '03-04 10:00')) v(n, s, c);
select is(pg_temp.got('ADM-02', 'person', pg_temp.u('admin'), '2025-03-09', '2025-03-09'), '1/- 1 complete', 'ADM-02: one waits');
update public.ad_accounts set archived_at = now() where id <> pg_temp.i('A');
update public.ad_accounts set connection_status = 'connected' where id = pg_temp.i('A');
delete from public.social_metrics_daily;
delete from public.social_accounts;
insert into public.social_accounts (id, brand_id, platform, handle, connection_status) select pg_temp.i('SA' || n), pg_temp.i('B1'), (array['instagram', 'facebook', 'linkedin'])[n]::public.social_platform, 'l5', c::public.connection_status
from (values (1, 'connected'), (2, 'token_expired'), (3, 'request_sent')) v(n, c);
select is(pg_temp.got('ADM-03', 'person', pg_temp.u('admin'), '2025-03-09', '2025-03-09'), '2/3 66.67 complete connected=2,token_expired=1,request_sent=1', 'ADM-03: two work, one expired; one that was never connected is shown and not counted');
insert into public.people (id, work_email, full_name, role, unit_id, employment_status, joined_on, exit_on, created_at)
select pg_temp.i(c), 'l5.' || c || '@kigantoglobal.test', 'L5 ' || c, 'employee', (select id from public.business_units where code = 'agency'), 'exited', '2024-01-01', '2025-03-07', pg_temp.at('01-01 09:00') from unnest('{x1,x2}'::text[]) c;
insert into public.audit_log (at, action, table_name, record_id, before, after)
select pg_temp.at(a), 'update', 'people', p.id, to_jsonb(p) || '{"exit_on": null, "employment_status": "active"}', to_jsonb(p) from public.people p join (values ('x1', '03-06 10:00'), ('x2', '03-08 10:00')) v(c, a) on p.id = pg_temp.i(v.c);
select is(pg_temp.got('ADM-05', 'person', pg_temp.u('admin'), '2025-03-01', '2025-03-31'), '1/2 50 complete', 'ADM-05: one exit was on record before the last day ended, the other a day later');
select is((select r.numerator || '/' || r.denominator from kpi.adm_01('2025-03-03', '2025-03-09') r where r.subject_id = pg_temp.u('admin')),
  (select count(*) filter (where auth_user_id is not null) || '/' || count(*) from public.people where employment_status <> 'exited' and coalesce(joined_on <= '2025-03-09', true) and coalesce(exit_on >= '2025-03-09', true)), 'ADM-01: who signed in, out of who works here');

-- CPL / CPR: an account that wants leads and one that sells, two numbers that are never one.
insert into public.ad_accounts (id, brand_id, platform, external_id, objective, connection_status, daily_cap, monthly_budget, last_synced_at, history_read_at, created_at)
select pg_temp.i(c), pg_temp.i('B2'), 'meta', x, o::public.ad_objective, 'connected', cap, 3100000, now(), now(), pg_temp.at('01-01 09:00') from (values ('AL', '955500002', 'leads', 100000), ('AS', '955500003', 'sales', null)) v(c, x, o, cap);
update public.ad_accounts set archived_at = pg_temp.at('01-02 09:00') where id = pg_temp.i('A');
insert into public.ad_metrics_daily (ad_account_id, date, spend, impressions, leads, purchases, results) values
  (pg_temp.i('AL'), '2025-03-09', 80000, 10, 4, 0, 4), (pg_temp.i('AS'), '2025-03-09', 50000, 10, 0, 2, 2);
set local session_replication_role = origin;
select is(pg_temp.got('ADS-03', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09'),
  '-/0 - complete split_only=1,meta_platform_leads=20000,meta_platform_leads=80000,meta_platform_leads=4,meta_purchases=25000,meta_purchases=50000,meta_purchases=2', 'ADS-03: ₹200 a lead and ₹250 a purchase, side by side');
select is((select array_agg((e ->> 'by') || '=' || (e ->> 'num') order by n) from kpi.ads_02('2025-03-03', '2025-03-09') r, jsonb_array_elements(r.breakdown) with ordinality x(e, n)
           where r.subject_type = 'department' and e ->> 'by' like 'day_%'), '{day_spend=80000,day_caps=100000}'::text[], 'ADS-02: Sunday''s spend against the daily caps, of the account that has one');
select is(array(select x.code from (select r.code from kpi.registry_prototype() r) x where not exists (select 1 from public.kpi_definitions d where d.code = x.code and not d.retired)), '{}'::text[], 'each new one is in the catalogue');

-- ---- who reads them (docs/04 §3) -------------------------------------------------------------------------------
select is(pg_temp.values_of(format('select count(*)::text from public.kpi_scorecard(''person'', %L)', pg_temp.u('admin'))), (select string_agg(case when who in ('founder', 'bh', 'hr', 'admin') then '5' else '0' end, ' ' order by n) from users),
  'the Portal Admin''s five: their own, and the Founder, the Business Head and HR');
select is(pg_temp.val(pg_temp.u('admin'), 'select string_agg(scope_type || '' '' || can_set, '','') from public.kpi_scorecards()'), 'person false', 'the Portal Admin opens their own scorecard only');
do $$ begin perform kpi.compute('ADM-03'); perform kpi.compute('EMP-08'); end $$;
select is(pg_temp.val(pg_temp.u('admin'), format('select x ->> ''total'' || '' closed '' || (x ->> ''closed'') from public.kpi_measurement_record_page((select measurement_id from public.kpi_scorecard(''person'', %L, false, ''ADM-03''))) x', pg_temp.u('admin'))),
  '4 closed 4', 'behind the connections: how many records, and that they may not be opened');
select is(pg_temp.val(pg_temp.u('emp'), format('select x ->> ''closed'' from public.kpi_measurement_record_page((select measurement_id from public.kpi_scorecard(''person'', %L, false, ''EMP-08''))) x', pg_temp.u('emp'))) is not null, true, 'an employee opens what is behind their open issues');
select is((select kpi.compute_all() ->> 'failures'), '[]', 'the nightly run has no failure');
select is((select kpi.compute_all() ->> 'not_built'), '1', 'and says that one KPI has no calculation');

select * from finish();
rollback;
