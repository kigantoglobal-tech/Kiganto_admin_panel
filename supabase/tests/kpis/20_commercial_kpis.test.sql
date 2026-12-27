-- P4-T02: the 23 KPIs of Sales, Sales Operations and Account Managers. For each: a known seed gives a value worked out by
-- hand in the comment, a missing input gives data_complete = false, and an edit made today, long after the period,
-- changes nothing. What happened then and was only recorded later does count.
--
-- Everything happens in 2025: the week Mon 3 to Sun 9 March, the month March, the quarter January to March, IST. A cohort
-- of March is followed to 30 April. Office hours 09:30 to 18:30, Monday to Saturday, no holidays. Fixtures are fictional
-- and rolled back; triggers are off while they are written, so the times below are the times stored.
begin;
select plan(196);
-- This file is about the rules, not about today's defaults: it brings its own times, as if they had always been so
-- (without an entry in the audit log, where a KPI looks up what a setting was).
set local session_replication_role = replica;
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;
set local session_replication_role = origin;

-- ---- helpers -------------------------------------------------------------------------------------------
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t02:' || p)::uuid $$;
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
-- Every row of the 23 KPIs, as text; and which of them a change moves (undone again).
create function pg_temp.all_rows() returns table (code text, t text) language plpgsql as $$
begin
  for code in select r.code from kpi.registry_commercial_people() r where r.code ~ '^(SAL|SOP|AM)-' order by 1 loop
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
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status, joined_on, created_at)
select pg_temp.i(c), 'p4t02.' || c || '@kigantoglobal.test', 'Kpi ' || c, r::public.app_role, d.unit_id, d.id, 'active', '2024-01-01', pg_temp.at('01-01 09:00')
from (values ('am1', 'account_manager', 'account_management'), ('am2', 'account_manager', 'account_management'), ('ex1', 'sales_exec', 'sales'),
             ('ex2', 'sales_exec', 'sales'), ('ops', 'sales_ops', 'sales_ops'), ('lead', 'team_lead', 'sales_ops')) v(c, r, x)
join public.departments d on d.code = v.x;
-- Everybody here has used the panel from the start: nothing is owed before that.
update public.people set first_sign_in_at = created_at where first_sign_in_at is null;
update public.people set first_sign_in_at = pg_temp.at('01-01 09:00') where role = 'employee';  -- and the panel was open (work.panel_opened_on)
update public.departments set created_at = pg_temp.at('01-01 09:00');
update public.departments set lead_person_id = pg_temp.i('lead') where code = 'sales_ops';
insert into public.department_summaries (id, department_id, week_start, submitted_by, submitted_at, is_late, created_at)
values (pg_temp.i('S'), pg_temp.dept('sales_ops'), '2025-03-03', pg_temp.i('lead'), pg_temp.at('03-03 10:00'), false, pg_temp.at('03-03 10:00'));

-- Brands: B1 and B4 are am1's, B2, B3 and B5 am2's. B6 is in onboarding (am1), B7 was lost, BI is our own.
insert into public.brands (id, slug, name, kind, status, account_manager_id, next_review_on, created_at)
select pg_temp.i(c), 'kpi02-' || lower(c), 'Kpi ' || c, k::public.brand_kind, s::public.brand_status, pg_temp.i(m), n::date, pg_temp.at('01-01 10:00')
from (values ('B1', 'client', 'active', 'am1', '2025-03-15'), ('B2', 'client', 'active', 'am2', '2025-03-20'), ('B3', 'client', 'notice', 'am2', '2025-03-25'),
             ('B4', 'client', 'active', 'am1', '2025-06-01'), ('B5', 'client', 'paused', 'am2', '2025-03-12'), ('B6', 'client', 'onboarding', 'am1', null),
             ('B7', 'client', 'churned', 'am2', null), ('BI', 'internal', 'active', 'am1', '2025-03-12')) v(c, k, s, m, n);

-- Deals. D: leads of the week. K: older deals with calls. Q: older deals with a proposal out. W: won ones.
insert into public.opportunities (id, code, company_name, contact_email, contact_phone, source, owner_id, owner_assigned_at, account_manager_id, stage,
                                  qualification, expected_monthly_value, next_action, follow_up_on, first_contacted_at, won_at, duplicate_of, brand_id, created_at)
select pg_temp.i(c), 'K02-' || c, 'Kpi ' || c, case when c <> 'D4' then 'x@kpi.test' end, case when c = 'D4' then '1' end, 'website', pg_temp.i(o), pg_temp.at(oa), pg_temp.i(m),
       s::public.opp_stage, q::public.qualification, v, n, f::date, pg_temp.at(fc), pg_temp.at(w), pg_temp.i(dup), pg_temp.i(b), pg_temp.at(cr)
from (values
  ('D1', 'ex1', '03-03 12:00', null, 'contacted', 'qualified', 100, 'Call', '2025-03-05', '03-03 14:00', null, null, null, '03-03 10:00'),
  ('D2', 'ex1', '03-03 12:01', null, 'contacted', 'qualified', null, 'Call', '2025-03-20', '03-03 14:01', null, null, null, '03-03 10:00'),
  ('D3', null,  null,          null, 'lead', 'unqualified', null, null, '2025-03-06', null, null, null, null, '03-04 10:00'),
  ('D4', 'ex1', '02-28 17:40', null, 'contacted', 'qualified', 100, 'Call', '2025-03-20', '03-05 10:00', null, null, null, '02-28 17:30'),
  ('D5', 'ex2', '03-08 17:10', null, 'contacted', 'unqualified', 100, 'Call', null, '03-08 17:30', null, null, null, '03-08 17:00'),
  ('D6', null,  null,          null, 'lead', 'qualified', null, null, null, null, null, 'D1', null, '03-05 10:00'),
  ('D7', 'ex2', '03-05 11:00', null, 'contacted', 'unqualified', 100, '  ', '2025-03-20', '03-05 12:00', null, null, null, '03-05 10:00'),
  ('DI', 'ex2', null,          null, 'contacted', 'qualified', 100, 'Call', '2025-03-05', null, null, null, 'BI', '03-04 10:00'),
  ('K1', 'ex1', '01-10 11:00', 'am1', 'sow', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', '04-10 10:00', null, null, '01-10 10:00'),
  ('K2', 'ex1', '01-10 11:00', 'am1', 'c2', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('K3', 'ex2', '01-10 11:00', 'am2', 'c1', 'qualified', 100, 'Call', '2025-03-08', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('K4', 'ex2', '01-10 11:00', 'am2', 'nurture', 'qualified', 100, 'Call', '2025-03-07', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('K5', 'ex1', '01-10 11:00', 'am1', 'sow', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', '04-20 10:00', null, null, '01-10 10:00'),
  ('K6', 'ex1', '01-10 11:00', 'am1', 'c2', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('K7', 'ex2', '01-10 11:00', 'am2', 'c2', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('Q1', 'ex1', '01-10 11:00', 'am1', 'proposal', 'qualified', 100, 'Call', '2025-03-07', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('Q2', 'ex1', '01-10 11:00', 'am1', 'proposal', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('Q3', 'ex2', '01-10 11:00', 'am2', 'proposal', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('Q4', 'ex2', '01-10 11:00', 'am2', 'proposal', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('Q5', 'ex2', '01-10 11:00', 'am2', 'negotiation', 'qualified', 100, 'Call', '2025-03-20', '01-10 12:00', null, null, null, '01-10 10:00'),
  ('W1', 'ex1', '01-10 11:00', 'am1', 'sow', 'qualified', 100, 'Call', null, '01-10 12:00', '03-10 10:00', null, null, '01-10 10:00'),
  ('W2', 'ex1', '01-10 11:00', 'am2', 'sow', 'qualified', 100, 'Call', null, '01-10 12:00', '03-11 10:00', null, null, '01-10 10:00'),
  ('W3', 'ex1', '01-10 11:00', 'am2', 'sow', 'qualified', 100, 'Call', null, '01-10 12:00', '03-30 10:00', null, null, '01-10 10:00'),
  ('W4', 'ex1', '01-10 11:00', 'am2', 'active', 'qualified', 100, 'Call', null, '01-10 12:00', '02-27 10:00', null, null, '01-10 10:00')) v(c, o, oa, m, s, q, v, n, f, fc, w, dup, b, cr);

insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_at)
select pg_temp.i(c), f::public.opp_stage, t::public.opp_stage, pg_temp.at(a)
from (values ('D1', null, 'lead', '03-03 10:00'), ('D1', 'lead', 'contacted', '03-03 14:00'), ('D2', null, 'lead', '03-03 10:00'), ('D7', 'lead', 'contacted', '03-05 12:00'),
             ('K3', 'contacted', 'c1', '03-06 10:00'), ('K3', 'c1', 'contacted', '03-07 10:00'), ('Q1', 'growth_plan', 'proposal', '03-04 10:00'),
             ('K2', 'c1', 'c2', '03-10 00:00')) v(c, f, t, a);

insert into public.calls (id, opportunity_id, brand_id, kind, scheduled_at, held_at, owner_id, status, notes_complete, notes_submitted_at, created_at)
select pg_temp.i(c), pg_temp.i(o), pg_temp.i(b), k::public.call_kind, pg_temp.at(s), pg_temp.at(h), pg_temp.i(w), t::public.call_status, nc, pg_temp.at(ns), pg_temp.at(s) - interval '2 days'
from (values
  ('K1a', 'K1', null, 'c1', '03-04 11:00', '03-04 11:00', 'am1', 'completed', true, '03-04 18:00'),
  ('K1b', 'K1', null, 'c2', '03-20 11:00', '03-20 11:00', 'am1', 'completed', true, '03-20 18:00'),
  ('K2a', 'K2', null, 'c1', '03-05 11:00', '03-05 11:00', 'am1', 'completed', true, '03-06 09:00'),
  ('K2b', 'K2', null, 'c2', '04-29 11:00', '04-30 23:30', 'am1', 'completed', true, '04-30 23:40'),
  ('K3a', 'K3', null, 'c1', '03-06 11:00', '03-06 11:00', 'ex2', 'completed', true, '03-06 12:00'),
  ('K3b', 'K3', null, 'c2', '04-03 11:00', null, 'am2', 'scheduled', false, null),
  ('K4a', 'K4', null, 'c1', '03-07 11:00', '03-07 11:00', 'am2', 'completed', false, null),
  ('K4b', 'K4', null, 'c2', '05-04 11:00', '05-04 11:00', 'am2', 'completed', true, '05-04 12:00'),
  ('K5a', 'K5', null, 'c1', '02-20 11:00', '02-20 11:00', 'am1', 'completed', true, '02-20 12:00'),
  ('K5c', 'K5', null, 'c1', '03-10 11:00', '03-10 11:00', 'am1', 'completed', true, '03-10 12:00'),
  ('K5b', 'K5', null, 'c2', '03-05 11:00', '03-05 11:00', 'am1', 'completed', true, '03-05 12:00'),
  ('K6a', 'K6', null, 'c1', '02-10 11:00', '02-10 11:00', 'am1', 'completed', true, '02-10 12:00'),
  ('K6b', 'K6', null, 'c2', '03-03 11:00', '03-03 11:00', null,  'completed', true, '03-03 23:59'),
  ('K7a', 'K7', null, 'c1', '02-12 11:00', '02-12 11:00', 'am2', 'completed', true, '02-12 12:00'),
  ('K7b', 'K7', null, 'c2', '03-07 11:00', '03-07 11:00', 'am2', 'completed', true, '03-07 12:00'),
  ('Q1n', 'Q1', null, 'negotiation', '03-06 11:00', null, 'am1', 'no_show', false, null),
  ('R1', null, 'B1', 'account_review', '03-10 11:00', '03-10 11:00', 'am1', 'completed', true, '03-10 12:00'),
  ('R3', null, 'B3', 'account_review', '03-26 11:00', '03-26 11:00', 'am2', 'completed', true, '03-26 12:00')) v(c, o, b, k, s, h, w, t, nc, ns);

insert into public.proposals (id, opportunity_id, version, status, brief_sent_at, sent_at, follow_up_due_on, last_follow_up_at, created_at)
select pg_temp.i('P' || c), pg_temp.i(left(c, 2)), ver, s::public.proposal_status, pg_temp.at(b), pg_temp.at(se), f::date, pg_temp.at(l), pg_temp.at(cr)
from (values
  ('K1', 1, 'accepted', '03-21 10:00', '04-02 10:00', null, null, '03-21 10:00'),
  ('K2', 1, 'sent', null, '03-28 10:00', '2025-03-31', null, '03-27 10:00'),
  ('K5', 1, 'accepted', '03-07 17:00', '03-12 10:00', null, null, '03-06 10:00'),
  ('K7', 1, 'sent', '03-10 10:00', '05-03 10:00', '2025-05-06', null, '03-10 09:00'),
  ('Q1', 1, 'sent', null, '02-20 10:00', '2025-03-12', '03-05 10:00', '02-19 10:00'),
  ('Q2', 1, 'sent', null, '02-21 10:00', '2025-03-08', '03-04 10:00', '02-19 10:00'),
  ('Q3', 1, 'sent', null, '03-03 10:00', '2025-03-20', null, '03-02 10:00'),
  ('Q4', 1, 'sent', null, '03-08 10:00', '2025-03-11', null, '03-07 10:00'),
  ('Q5', 1, 'accepted', null, '02-22 10:00', null, null, '02-20 10:00')) v(c, ver, s, b, se, f, l, cr);

insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on, term_months, monthly_fee, one_time_fee, signed_on, created_at)
select pg_temp.i(c), pg_temp.i(b), p::public.pricing_model, s::public.contract_status, st::date, e::date, t, m, o, sg::date, pg_temp.at(cr)
from (values
  -- signed in March
  ('S1', 'B1', 'retainer', 'draft', '2025-04-01', null, 12, 5000000::bigint, 1000000::bigint, '2025-03-10', '03-10 10:00'),
  ('S2', 'B2', 'project', 'draft', '2025-04-01', null, null, null, 20000000, '2025-03-31', '03-31 10:00'),
  ('S3', 'B2', 'retainer', 'draft', '2025-04-01', '2025-09-30', null, 4000000, null, '2025-03-12', '03-12 10:00'),
  ('S4', 'B2', 'retainer', 'draft', '2025-04-01', null, 12, 9000000, null, '2025-04-01', '03-12 10:00'),
  ('S5', 'BI', 'retainer', 'draft', '2025-04-01', null, 12, 9000000, null, '2025-03-12', '03-12 10:00'),
  ('S6', 'B2', 'retainer', 'cancelled', '2025-04-01', null, 12, 9000000, null, '2025-03-12', '03-12 10:00'),
  -- running in March
  ('V1', 'B1', 'retainer', 'active', '2025-01-01', null, 12, 5000000, null, '2024-12-20', '01-01 10:00'),
  ('V2', 'B2', 'retainer', 'active', '2025-01-01', null, 12, 5000000, null, '2024-12-20', '01-01 10:00'),
  ('V3', 'B2', 'performance', 'active', '2025-01-01', null, 12, null, null, '2024-12-20', '01-01 10:00'),
  ('V4', 'B3', 'retainer', 'active', '2025-01-01', null, 12, 5000000, null, '2024-12-20', '01-01 10:00'),
  ('V5', 'B4', 'project', 'active', '2025-01-01', null, null, null, 5000000, '2024-12-20', '01-01 10:00'),
  ('V6', 'B4', 'retainer', 'active', '2025-03-06', null, 12, 5000000, null, '2024-12-20', '01-01 10:00'),
  ('V7', 'B5', 'retainer', 'active', '2025-01-01', null, 12, 5000000, null, '2024-12-20', '01-01 10:00'),
  ('V8', 'BI', 'retainer', 'active', '2025-01-01', null, 12, 5000000, null, '2024-12-20', '01-01 10:00')) v(c, b, p, s, st, e, t, m, o, sg, cr);

insert into public.invoices (id, brand_id, contract_id, kind, period_month, amount, status, sent_on, created_at)
select pg_temp.i(c), pg_temp.i(b), pg_temp.i(k), n::public.invoice_kind, m::date, 100, s::public.invoice_status, se::date, pg_temp.at('03-02 10:00')
from (values ('N1', 'B1', 'V1', 'tax_invoice', '2025-03-01', 'sent', '2025-03-05'), ('N2', 'B2', 'V2', 'tax_invoice', '2025-03-01', 'sent', '2025-03-06'),
             ('N2p', 'B2', 'V2', 'pro_forma', '2025-03-01', 'sent', '2025-03-02'), ('N3', 'B2', null, 'tax_invoice', '2025-03-01', 'sent', '2025-03-04'),
             ('N4', 'B3', null, 'tax_invoice', '2025-03-01', 'sent', '2025-03-03'), ('N5', 'B1', 'V1', 'tax_invoice', '2025-04-01', 'not_sent', null)) v(c, b, k, n, m, s, se);

insert into public.sows (id, opportunity_id, version, status, signed_on, created_at) values
  (pg_temp.i('Z1'), pg_temp.i('W1'), 1, 'signed', '2025-03-13', pg_temp.at('03-11 10:00')),
  (pg_temp.i('Z2'), pg_temp.i('W2'), 1, 'signed', '2025-03-15', pg_temp.at('03-12 10:00')),
  (pg_temp.i('Z4'), pg_temp.i('W4'), 1, 'superseded', '2025-02-27', pg_temp.at('02-26 10:00')),
  (pg_temp.i('Z5'), pg_temp.i('W4'), 2, 'draft', null, pg_temp.at('02-28 10:00'));

insert into public.onboarding_items (id, brand_id, item_code, label, status, na_reason, created_at)
select pg_temp.i('O' || c), pg_temp.i(b), c, 'Kpi', s::public.checklist_status, r, pg_temp.at(cr)
from (values ('a', 'B6', 'done', null, '02-01 10:00'), ('b', 'B6', 'done', null, '02-01 10:00'), ('c', 'B6', 'done', null, '02-01 10:00'),
             ('d', 'B6', 'not_applicable', 'No ads', '02-01 10:00'), ('e', 'B6', 'not_applicable', ' ', '02-01 10:00'), ('f', 'B6', 'pending', null, '02-01 10:00'),
             ('h', 'B7', 'pending', null, '02-01 10:00'), ('i', 'BI', 'done', null, '02-01 10:00'), ('j', 'B6', 'pending', null, '04-01 10:00')) v(c, b, s, r, cr);
insert into public.onboarding_items (id, brand_id, item_code, label, status, created_at) values
  (pg_temp.i('Ok'), pg_temp.i('B1'), 'k', 'Kpi', 'pending', '2024-12-01 10:00+05:30'), (pg_temp.i('Ol'), pg_temp.i('B1'), 'l', 'Kpi', 'done', '2024-12-01 10:00+05:30');

insert into public.client_issues (id, brand_id, raised_on, summary, due_at, responded_at, status, reopened_at, earlier_rounds, created_at)
select pg_temp.i(c), pg_temp.i(b), pg_temp.at('03-03 10:00'), 'Fictional', pg_temp.at(d), pg_temp.at(r), s::public.issue_status, pg_temp.at(ro), e::jsonb, pg_temp.at('03-03 10:00')
from (values ('I1', 'B1', '03-04 12:00', '03-04 12:00', 'responded', null, null), ('I2', 'B1', '03-04 12:00', '03-05 10:00', 'resolved', null, null),
             ('I3', 'B1', '03-10 12:00', null, 'cancelled', null, null),
             ('I4', 'B2', '03-11 10:00', null, 'open', '03-10 10:00', '[{"opened_at": "2025-03-03T10:00:00+05:30", "due_at": "2025-03-06T12:00:00+05:30", "responded_at": "2025-03-05T10:00:00+05:30", "resolved_at": "2025-03-05T10:00:00+05:30", "status": "resolved"}]'),
             ('I5', 'BI', '03-04 12:00', null, 'open', null, null), ('I6', 'B1', '04-01 10:00', null, 'open', null, null)) v(c, b, d, r, s, ro, e);
set local session_replication_role = origin;

-- =====================================================================================================
-- Known values
-- =====================================================================================================
-- D1 and D2 were added qualified this week. D4 was already qualified, D6 is a duplicate, DI is of our own brand.
select is(pg_temp.got('SAL-01'), '2/- 2 [2] complete', 'SAL-01: 2 leads qualified in the week');
select is(pg_temp.got('SAL-01', 'role:sales_head'), '2/- 2 [2] complete', 'SAL-01: on the Head of Sales'' scorecard');
-- 4 working hours. D1 added Mon 10:00, contacted 14:00: just in time. D2 14:01: late. D3 (Tue): never. D7: in time.
-- D4 (Fri 17:30) was due Sat 1 March 12:30, the week before; D5 (Sat 17:00) is due Mon 10 March 12:00, the week after.
select is(pg_temp.got('SAL-02'), '2/4 50 [4] complete', 'SAL-02: 2 of 4 leads contacted within 4 working hours');
select is(pg_temp.got('SAL-02', 'company', '[2025-02-24,2025-03-02]'), '0/1 0 [1] complete', 'SAL-02: a lead of Friday evening is due on Saturday');
select is(pg_temp.got('SAL-02', 'company', '[2025-03-10,2025-03-16]'), '1/1 100 [1] complete', 'SAL-02: one of Saturday evening on Monday');
-- First C1 in March: K1, K2, K3, K4 (K5's first was in February). C2 by 30 April: K1, and K2 on 30 April at 23:30.
select is(pg_temp.got('SAL-03'), '2/4 50 [4] complete', 'SAL-03: 2 of the 4 deals with a C1 in March had a C2 by the end of April');
-- First C2 in March: K1, K5, K6, K7. Proposal by 30 April: K1 (2 April) and K5. K7's was sent on 3 May, K6 has none.
select is(pg_temp.got('SAL-04'), '2/4 50 [4] complete', 'SAL-04: 2 of 4 got a proposal');
-- First proposal in March: K2, K5, Q3, Q4. At payment by 30 April: K5.
select is(pg_temp.got('SAL-05'), '1/4 25 [4] complete', 'SAL-05: 1 of 4 reached payment');
-- S1 50,000 x 12 + 10,000 = 6,10,000; S2 2,00,000 once; S3 40,000 x 6 (April to September) = 2,40,000. 10,50,000 rupees.
-- Not S4 (1 April), S5 (our own brand), S6 (cancelled).
select is(pg_temp.got('SAL-06'), '105000000/- 105000000 [3] complete', 'SAL-06: 10,50,000 rupees booked, in paise');
select is(pg_temp.got('SAL-06', 'role:sales_head'), '105000000/- 105000000 [3] complete', 'SAL-06: on the Head of Sales'' scorecard');
select is((select string_agg(distinct r.subject_type, ',') from kpi.sal_06('2025-03-01', '2025-03-31') r), 'company,person', 'SAL-06: money, so no row for a unit or department');
-- Open: D1 to D5, D7, K2, K3, K6, K7, Q1 to Q5 = 15. Not complete: D2 (value), D3 (all), D5 (follow-up), D7 (blank action).
select is(pg_temp.got('SAL-07'), '11/15 73.33 [15] complete', 'SAL-07: 11 of 15 open deals are complete');
-- The same 15. Moved: D1, D7, K3 (twice, counts once), Q1. K2 moved on Monday the 10th at 00:00; D2 was only added.
select is(pg_temp.got('SAL-08'), '4/15 26.67 [15] complete', 'SAL-08: 4 of 15 open deals moved');
select is(pg_temp.got('SAL-08', 'ex1'), '2/7 28.57 [7] complete', 'SAL-08: one executive: D1 and Q1, of D1 D2 D4 K2 K6 Q1 Q2');
select is(pg_temp.got('SAL-08', 'ex2'), '2/7 28.57 [7] complete', 'SAL-08: the other: D7 and K3, of D5 D7 K3 K7 Q3 Q4 Q5');

-- 2 working hours: D1 at 12:00 just in time, D2 a minute late, D3 never, D7 in time.
select is(pg_temp.got('SOP-01'), '2/4 50 [4] complete', 'SOP-01: 2 of 4 leads had an owner within 2 working hours');
select is(pg_temp.split('SOP-01'), 'assigned:in_time=2, assigned:late=2', 'SOP-01: the breakdown');
select is(pg_temp.got('SOP-01', 'ops'), '2/4 50 [4] complete', 'SOP-01: on the scorecard of Sales Operations');
-- Not complete: D3 (owner, action), D7 (blank action). D4 has a phone and no email, D2 no value: both fine here.
select is(pg_temp.got('SOP-02'), '13/15 86.67 [15] complete', 'SOP-02: 13 of 15');
-- Added in March: D1 D2 D3 D5 D6 D7 DI. Duplicate: D6.
select is(pg_temp.got('SOP-03'), '1/7 14.29 [7] complete', 'SOP-03: 1 of 7 new leads is a duplicate');
-- Due in the week: D1, D3 (no owner), K3, Q1; not K4 (in nurture) or DI. D5 is contacted and has no date.
select is(pg_temp.got('SOP-04'), '3/5 60 [5] complete', 'SOP-04: 3 of 5 follow-ups have an owner and a date');
select is(pg_temp.got('SOP-05'), '1/1 100 [1] complete', 'SOP-05: the summary was in time');

-- Held by an Account Manager: K1a, K2a (form on the 6th), K4a (never), K5b, K6b (no owner: the deal's, at 23:59), K7b. K3a was
-- held by a sales executive.
select is(pg_temp.got('AM-01'), '4/6 66.67 [6] complete', 'AM-01: 4 of 6 calls written up the same day');
select is(pg_temp.got('AM-01', 'am1'), '3/4 75 [4] complete', 'AM-01: one Account Manager');
select is(pg_temp.got('AM-01', 'am2'), '1/2 50 [2] complete', 'AM-01: the other');
select is(pg_temp.got('AM-02'), '2/3 66.67 [3] complete', 'AM-02: the form of K1a and K2a is complete, not of K4a');
select is(pg_temp.got('AM-02', 'am2'), '0/1 0 [1] complete', 'AM-02: a real 0');
-- As SAL-03, and K3 has a C2 planned. K4's was only put in the diary on 2 May.
select is(pg_temp.got('AM-03'), '3/4 75 [4] complete', 'AM-03: 3 of 4 deals have a C2 planned or held');
select is(pg_temp.got('AM-03', 'am1'), '2/2 100 [2] complete', 'AM-03: K1 and K2');
select is(pg_temp.got('AM-03', 'am2'), '1/2 50 [2] complete', 'AM-03: K3 and K4: the deal''s Account Manager, whoever held the call');
-- C2 of K6 on Mon 3: due Wed 5, no brief. K5 on Wed 5: due Fri 7, sent that day. K7 on Fri 7: due Mon 10, not yet.
select is(pg_temp.got('AM-04'), '1/2 50 [2] complete', 'AM-04: 1 of 2 briefs in time');
select is(pg_temp.got('AM-04', 'am2'), '0/0 - [0] complete', 'AM-04: nothing due');
select is(pg_temp.got('AM-04', 'company', '[2025-03-10,2025-03-16]'), '1/1 100 [1] complete', 'AM-04: two working days after a Friday is Monday');
-- Q1: followed up, next on the 12th. Q2: its next date (the 8th) has passed. Q3: date moved, nothing logged. Q4 was sent on
-- the 8th, so nothing is due before the 11th. Q5 is accepted.
select is(pg_temp.got('AM-05'), '1/3 33.33 [3] complete', 'AM-05: 1 of 3 sent proposals is followed up');
select is(pg_temp.got('AM-05', 'am1'), '1/2 50 [2] complete', 'AM-05: Q1 and Q2');
-- B6: 3 done, 1 not applicable with a reason, 1 without, 1 pending; and one of B1 open since December. Not: one closed
-- before January, one of April, those of the lost brand and of our own.
select is(pg_temp.got('AM-06'), '4/7 57.14 [7] complete', 'AM-06: 4 of 7 onboarding items');
select is(pg_temp.got('AM-06', 'am2'), '0/0 - [0] complete', 'AM-06: no onboarding');
-- I1 at the very minute, I2 a day late, I4 in time in its first round and open in its second.
select is(pg_temp.got('AM-07'), '2/4 50 [3] complete', 'AM-07: 2 of 4 answers in time, over 3 issues');
select is(pg_temp.got('AM-07', 'am2'), '1/2 50 [1] complete', 'AM-07: a reopened issue counts twice');
-- B1 due 15 March, held on the 10th; B2 due on the 20th, none; B3 due on the 25th, held on the 26th. B5 is paused.
select is(pg_temp.got('AM-08'), '1/3 33.33 [3] complete', 'AM-08: 1 of 3 reviews held by their date');
select is(pg_temp.got('AM-08', 'am1'), '1/1 100 [1] complete', 'AM-08: B1');
-- V1 sent on the 5th; V2 on the 6th; V3 has none (an invoice without a contract does not say which of the two of B2); V4 is
-- B3's only contract, so the invoice without one is its. Not V5 (project), V6 (began on the 6th), V7 (paused), V8 (our own).
select is(pg_temp.got('AM-09'), '2/4 50 [4] complete', 'AM-09: 2 of 4 invoices sent by the 5th');
select is(pg_temp.got('AM-09', 'am2'), '1/3 33.33 [3] complete', 'AM-09: B2 and B3');
-- P5: a contract from before the panel, loaded that month: its invoice was dealt with outside, as public.invoices_to_send has it.
select is((select string_agg(pg_temp.after(format($$update public.contracts set imported_on = '2025-%s' where id = pg_temp.i('V3')$$, d), 'AM-09'), ', ' order by o) from unnest('{03-01,03-02,03-06}'::text[]) with ordinality u(d, o)),
  '2/3 66.67 [3] complete, 2/3 66.67 [3] complete, 2/3 66.67 [3] complete', 'AM-09: a contract loaded on the 1st, the 2nd or the 6th is not asked for that month');
select is(pg_temp.after($$update public.contracts set imported_on = '2025-02-28' where id = pg_temp.i('V3')$$, 'AM-09'), '2/4 50 [4] complete', 'AM-09: loaded the month before, it is');
-- P5 round 3: a contract that ended in the month still owes that month's invoice, unless it was paused when it ended.
select is((select string_agg(pg_temp.after(format($$update public.contracts set status = 'ended', %s where id = pg_temp.i('V3')$$, x), 'AM-09'), ', ' order by o)
           from unnest(array['end_on = ''2025-03-02''', 'end_on = ''2025-02-28''', 'end_on = ''2025-03-02'', paused_on = ''2025-02-10''', 'end_on = null']) with ordinality u(x, o)),
  '2/4 50 [4] complete, 3/3 100 [3] complete, 2/3 66.67 [3] complete, 2/3 66.67 [3] complete', 'AM-09: ended on the 2nd it is still asked for; ended before the month (then the brand''s invoice without a contract is the other one''s), during a pause, or without a day it is not');
select is(pg_temp.got('AM-09', 'company', '[2025-03-01,2025-03-04]'), '0/0 - [0] complete', 'AM-09: nothing is due before the 5th is over');
-- W1 paid on the 10th, signed on the 13th; W2 on the 11th and 15th; W4 (27 February, due 2 March) signed at once, replaced
-- later. W3 is due on 2 April.
select is(pg_temp.got('AM-10'), '2/3 66.67 [5] complete', 'AM-10: 2 of 3 SOWs signed within 3 days');
select is(pg_temp.got('AM-10', 'am2'), '1/2 50 [3] complete', 'AM-10: W2 and W4');

-- The Head of Sales and Sales Operations read the company's numbers on their own scorecards.
select is_empty($$ select v.code from unnest('{SAL-01,SAL-02,SAL-03,SAL-04,SAL-05,SAL-06,SAL-07}'::text[]) v(code) where pg_temp.got(v.code) <> pg_temp.got(v.code, 'role:sales_head')
                   union all select v.code from unnest('{SOP-01,SOP-02,SOP-03,SOP-04,SOP-05}'::text[]) v(code) where pg_temp.got(v.code) <> pg_temp.got(v.code, 'ops') $$,
  'SAL-01 to 07 and SOP: the person''s row is the company''s');

-- ---- nothing recorded yet, and nothing due ---------------------------------------------------------------
select is_empty($$ select d.code || ' ' || pg_temp.got(d.code, 'company', '[2023-01-01,2023-01-31]') from public.kpi_definitions d
                   where d.code ~ '^(SAL|SOP|AM)-' and d.code <> 'SOP-05' and pg_temp.got(d.code, 'company', '[2023-01-01,2023-01-31]') <> '-/- - [0] incomplete' $$,
  'before anything was recorded: no number, and not complete');
select is_empty($$ select v.code || ' ' || pg_temp.got(v.code, 'company', '[2025-08-01,2025-08-31]')
                   from unnest('{SAL-02,SAL-03,SAL-04,SAL-05,SOP-01,SOP-03,AM-01,AM-02,AM-03,AM-04,AM-07,AM-10}'::text[]) v(code)
                   where pg_temp.got(v.code, 'company', '[2025-08-01,2025-08-31]') <> '0/0 - [0] complete' $$, 'nothing due: 0 of 0, no value, complete');
select is(array[pg_temp.got('SAL-01', 'company', '[2025-08-01,2025-08-31]'), pg_temp.got('SAL-06', 'company', '[2025-08-01,2025-08-31]')],
  '{0/- 0 [0] complete,0/- 0 [0] complete}'::text[], 'a count and a sum: none is 0, on a register that is in use');

-- =====================================================================================================
-- Missing input
-- =====================================================================================================
select is(pg_temp.after($$delete from public.opportunities$$, 'SAL-01'), '-/- - [0] incomplete', 'SAL-01: no deals at all: no number');
select is(pg_temp.after($$update public.opportunities set first_contacted_at = null where id = pg_temp.i('D7')$$, 'SAL-02'), '1/3 33.33 [3] incomplete', 'SAL-02: past the first stage and nothing says when it was contacted');
select is(pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'SAL-03'), '1/3 33.33 [3] incomplete', 'SAL-03: a C1 held at an unknown time');
select is(pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1b')$$, 'SAL-03'), '1/3 33.33 [3] incomplete', 'SAL-03: or a C2');
select is(pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PK5')$$, 'SAL-04'), '1/3 33.33 [3] incomplete', 'SAL-04: a proposal sent at an unknown time');
select is(pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PK5')$$, 'SAL-05'), '0/3 0 [3] incomplete', 'SAL-05: the same');
select is(pg_temp.after($$update public.contracts set end_on = null where id = pg_temp.i('S3')$$, 'SAL-06'), '81000000/- 81000000 [2] incomplete', 'SAL-06: a monthly fee and no length');
select is(pg_temp.after($$update public.contracts set monthly_fee = null where id = pg_temp.i('S1')$$, 'SAL-06'), '44000000/- 44000000 [2] incomplete', 'SAL-06: a retainer without a monthly fee');
select is(pg_temp.after($$update public.contracts set end_on = '2025-10-01' where id = pg_temp.i('S3')$$, 'SAL-06'), '105000000/- 105000000 [3] complete', 'SAL-06: an end written as the day after is the same 6 months');
select is(pg_temp.after($$delete from public.opportunities$$, 'SAL-07'), '-/- - [0] incomplete', 'SAL-07: no deals at all');
select is(pg_temp.after($$delete from public.opportunities$$, 'SAL-08'), '-/- - [0] incomplete', 'SAL-08: the same');
select is(pg_temp.after($$update public.opportunities set owner_assigned_at = null where id = pg_temp.i('D1')$$, 'SOP-01'), '1/3 33.33 [3] incomplete', 'SOP-01: an owner given at an unknown time');
select is(pg_temp.after($$delete from public.opportunities$$, 'SOP-02'), '-/- - [0] incomplete', 'SOP-02: no deals at all');
select is(pg_temp.after($$delete from public.opportunities$$, 'SOP-03'), '-/- - [0] incomplete', 'SOP-03: the same');
select is(pg_temp.after($$delete from public.opportunities$$, 'SOP-04'), '-/- - [0] incomplete', 'SOP-04: the same');
select is(pg_temp.after($$update public.department_summaries set is_late = null$$, 'SOP-05'), '-/- - [0] incomplete', 'SOP-05: a summary that does not say whether it was late');
select is(pg_temp.after($$update public.department_summaries set is_late = true$$, 'SOP-05'), '0/1 0 [1] complete', 'SOP-05: a late one is a real 0');
select is(pg_temp.after($$update public.department_summaries set submitted_at = null, submitted_by = null$$, 'SOP-05'), '0/1 0 [1] complete', 'SOP-05: none sent, by a department with a Team Lead: a miss');
select is(pg_temp.after($$update public.department_summaries set submitted_at = null, submitted_by = null; update public.departments set lead_person_id = null where code = 'sales_ops'$$, 'SOP-05'),
  '-/- - [0] incomplete', 'SOP-05: no Team Lead, so nobody could send one: not a miss');
select is(pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'AM-01'), '3/5 60 [5] incomplete', 'AM-01: a call held at an unknown time');
select is(pg_temp.after($$update public.calls set notes_complete = null where id = pg_temp.i('K1a')$$, 'AM-02'), '1/2 50 [2] incomplete', 'AM-02: a form nobody checked');
select is(pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'AM-03', 'am1'), '1/1 100 [1] incomplete', 'AM-03: a C1 at an unknown time');
select is(pg_temp.after($$update public.proposals set brief_sent_at = null$$, 'AM-04'), '-/- - [0] incomplete', 'AM-04: nothing in the panel records a brief yet: no number instead of 0');
select is(pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PQ1')$$, 'AM-05'), '0/2 0 [2] incomplete', 'AM-05: sent at an unknown time');
select is(pg_temp.after($$delete from public.onboarding_items$$, 'AM-06'), '-/- - [0] incomplete', 'AM-06: no checklist at all');
select is(pg_temp.after($$update public.client_issues set due_at = null where id = pg_temp.i('I1')$$, 'AM-07'), '1/3 33.33 [2] incomplete', 'AM-07: no due time');
select is(pg_temp.after($$update public.client_issues set responded_at = null where id = pg_temp.i('I1')$$, 'AM-07'), '1/3 33.33 [2] incomplete', 'AM-07: answered at an unknown time');
select is(pg_temp.after($$update public.brands set next_review_on = null$$, 'AM-08'), '-/- - [0] incomplete', 'AM-08: nothing fills the review date yet: no number');
select is(pg_temp.after($$update public.brands set next_review_on = null where id = pg_temp.i('B4')$$, 'AM-08', 'am2'), '0/2 0 [2] complete', 'AM-08: another Account Manager''s missing date does not touch this row');
select is(pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('R1')$$, 'AM-08'), '0/2 0 [2] incomplete', 'AM-08: a review held at an unknown time');
select is(pg_temp.after($$update public.invoices set sent_on = null where id = pg_temp.i('N1')$$, 'AM-09'), '1/3 33.33 [3] incomplete', 'AM-09: sent on an unknown day');
select is(pg_temp.after($$update public.sows set signed_on = null where id = pg_temp.i('Z1')$$, 'AM-10'), '1/2 50 [3] incomplete', 'AM-10: signed on an unknown day');

-- =====================================================================================================
-- Edits made today change no finished period. Each edit, all 23 KPIs, every row.
-- =====================================================================================================
create temp table base on commit drop as select * from pg_temp.all_rows();
select is((select count(*)::int from base where t like '%person%'), 23, 'all 23 KPIs have rows to compare');
select is(pg_temp.moved($$select 1$$), 'none', 'and nothing moves by itself');
create function pg_temp.edits(p_table text, p_set text, p_where text default 'true') returns text language sql as $$
  select pg_temp.moved(format('select pg_temp.edit(%L, %L, %L)', p_table, p_set, p_where)) $$;
select is(pg_temp.edits('opportunities', 'owner_id = pg_temp.i(''ex2''), owner_assigned_at = now()'), 'none', 'deals: another owner');
select is(pg_temp.edits('opportunities', 'owner_id = null, owner_assigned_at = null'), 'none', 'deals: no owner');
select is(pg_temp.edits('opportunities', 'account_manager_id = pg_temp.i(''am2'')'), 'none', 'deals: another Account Manager');
select is(pg_temp.edits('opportunities', 'account_manager_id = null'), 'none', 'deals: no Account Manager');
select is(pg_temp.edits('opportunities', 'expected_monthly_value = null, next_action = null, contact_email = null, contact_phone = null'), 'none', 'deals: amount, next action and contact emptied');
select is(pg_temp.edits('opportunities', 'expected_monthly_value = 1, next_action = ''x'', follow_up_on = ''2027-01-31'', contact_email = ''x@y.test'''), 'none', 'deals: or filled in at last, with a new follow-up date');
select is(pg_temp.edits('opportunities', 'follow_up_on = null'), 'none', 'deals: follow-up date emptied');
select is(pg_temp.edits('opportunities', 'qualification = ''disqualified'', stage = ''lost'', won_at = null, stage_entered_at = now()'), 'none', 'deals: all lost');
select is(pg_temp.edits('opportunities', 'qualification = ''qualified'', stage = ''payment'', won_at = now(), stage_entered_at = now()'), 'none', 'deals: all at payment today');
select is(pg_temp.edits('opportunities', 'duplicate_of = pg_temp.i(''D1'')', 't.id <> pg_temp.i(''D1'')'), 'none', 'deals: all marked as duplicates');
select is(pg_temp.edits('opportunities', 'duplicate_of = null'), 'none', 'deals: a duplicate unmarked');
select is(pg_temp.edits('opportunities', 'first_contacted_at = now()'), 'none', 'deals: another time of first contact');
select is(pg_temp.edits('opportunities', 'brand_id = pg_temp.i(''BI'')'), 'none', 'deals: put on one of our own brands');
select is(pg_temp.edits('calls', 'status = ''cancelled'''), 'none', 'calls: cancelled');
select is(pg_temp.edits('calls', 'held_at = held_at + interval ''45 days'''), 'none', 'calls: another day');
select is(pg_temp.edits('calls', 'held_at = null, scheduled_at = now()'), 'none', 'calls: no day');
select is(pg_temp.edits('calls', 'owner_id = pg_temp.i(''am2'')'), 'none', 'calls: another owner');
select is(pg_temp.edits('calls', 'notes_complete = not notes_complete, notes_submitted_at = coalesce(notes_submitted_at, now())'), 'none', 'calls: a form filled in, or emptied');
select is(pg_temp.edits('proposals', 'status = ''rejected'', follow_up_due_on = ''2027-01-31'', last_follow_up_at = now()'), 'none', 'proposals: followed up and answered');
select is(pg_temp.edits('proposals', 'status = ''sent'', sent_at = now(), follow_up_due_on = null'), 'none', 'proposals: sent again');
select is(pg_temp.edits('proposals', 'brief_sent_at = brief_sent_at + interval ''60 days'''), 'none', 'proposals: another day for the brief');
select is(pg_temp.edits('contracts', 'monthly_fee = monthly_fee * 2, one_time_fee = one_time_fee * 2, term_months = 24, end_on = ''2027-01-31'''), 'none', 'contracts: renewed at another price and length');
select is(pg_temp.edits('contracts', 'signed_on = signed_on + 45'), 'none', 'contracts: another signing day');
select is(pg_temp.edits('contracts', 'status = ''cancelled'', signed_on = null'), 'none', 'contracts: cancelled');
select is(pg_temp.edits('contracts', 'brand_id = pg_temp.i(''B2''), start_on = ''2026-01-01'', pricing_model = ''project'''), 'none', 'contracts: on another brand');
select is(pg_temp.edits('contracts', 'start_on = ''2026-01-01'', pricing_model = ''project'''), 'none', 'contracts: another start and pricing');
select is(pg_temp.edits('brands', 'account_manager_id = pg_temp.i(''am2'')'), 'none', 'brands: another Account Manager');
select is(pg_temp.edits('brands', 'status = ''churned'''), 'none', 'brands: gone');
select is(pg_temp.edits('brands', 'status = ''active'''), 'none', 'brands: all active');
select is(pg_temp.edits('brands', 'next_review_on = ''2027-01-31'''), 'none', 'brands: another review date');
select is(pg_temp.edits('brands', 'next_review_on = null'), 'none', 'brands: no review date');
select is(pg_temp.edits('onboarding_items', 'status = ''done'', done_at = now()'), 'none', 'onboarding: finished');
select is(pg_temp.edits('onboarding_items', 'status = ''pending'', done_at = null'), 'none', 'onboarding: opened again');
select is(pg_temp.edits('client_issues', 'status = ''cancelled'''), 'none', 'issues: cancelled');
select is(pg_temp.edits('client_issues', 'due_at = ''2027-01-31 12:00+05:30'''), 'none', 'issues: another due time');
select is(pg_temp.edits('client_issues', 'due_at = null'), 'none', 'issues: no due time');
select is(pg_temp.edits('client_issues', 'status = ''responded'', responded_at = now()'), 'none', 'issues: answered today');
select is(pg_temp.edits('client_issues', 'status = ''open'', responded_at = null, resolved_at = null, reopened_at = now(), due_at = now() + interval ''2 days'', earlier_rounds = coalesce(earlier_rounds, ''[]'') || jsonb_build_array(jsonb_build_object(''opened_at'', coalesce(reopened_at, raised_on), ''due_at'', due_at, ''responded_at'', responded_at, ''resolved_at'', resolved_at, ''status'', status))', 't.status <> ''cancelled'''),
  'none', 'issues: reopened: the first answer stays the first answer');
select is(pg_temp.edits('invoices', 'status = ''void'', sent_on = null'), 'none', 'invoices: void');
select is(pg_temp.edits('invoices', 'brand_id = pg_temp.i(''B5''), contract_id = null, period_month = ''2025-05-01'''), 'none', 'invoices: put on another brand and month');
select is(pg_temp.edits('invoices', 'status = ''sent'', sent_on = current_date'), 'none', 'invoices: sent today');
select is(pg_temp.edits('sows', 'signed_on = ''2026-01-31'''), 'none', 'SOWs: another signing day');
select is(pg_temp.edits('sows', 'status = ''superseded'', signed_on = null'), 'none', 'SOWs: withdrawn');
select is(pg_temp.edits('people', 'role = ''team_lead'', role_changed_at = now()', 't.role in (''account_manager'', ''sales_exec'')'), 'none', 'people: another role today');
select is(pg_temp.edits('people', 'employment_status = ''exited'', exit_on = current_date', 't.role in (''account_manager'', ''sales_exec'', ''team_lead'')'), 'none', 'people: gone today');
select is(pg_temp.edits('departments', 'lead_person_id = null'), 'none', 'departments: no lead today');
select is(pg_temp.edits('department_summaries', 'updated_at = now()'), 'none', 'summaries: saved again');

-- The same through the real audit triggers, and a new response time in the settings.
select is(pg_temp.moved($$update public.opportunities set owner_id = pg_temp.i('ex2') where code like 'K02-%'; update public.calls set owner_id = pg_temp.i('am2'), notes = '{}' where id = pg_temp.i('K1a');
  update public.contracts set monthly_fee = 1 where id = pg_temp.i('S1'); update public.brands set account_manager_id = pg_temp.i('am2') where id = pg_temp.i('B1')$$), 'none',
  'the audit log of the panel itself is enough: owner, call, amount, Account Manager');
select is(pg_temp.moved($$update public.settings set value = '1' where key in ('lead_routing_sla_working_hours', 'lead_first_response_sla_working_hours')$$), 'none',
  'a shorter response time set today does not judge the leads of March');
select is(pg_temp.after($$update public.settings set value = '1' where key = 'lead_first_response_sla_working_hours'$$, 'SAL-02'), '1/5 20 [5] complete', 'had it been 1 hour then: D1, D2, D3 and D7 late, and D5 due on Saturday, in time');

-- =====================================================================================================
-- What happened then and was recorded later counts, as it was recorded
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
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'first_contacted_at = ''2025-03-04 11:00+05:30''', 't.id = pg_temp.i(''D3'')')$$], 'SAL-02'), '3/4 75 [4] complete',
  'SAL-02: a first contact of that day, recorded today');
-- Fee 30,000 x 12 entered on 2 April for a contract signed on 28 March; put right to 60,000 on 20 April, and again in May.
select is(pg_temp.then_(array[$$set local session_replication_role = replica; insert into public.contracts (id, brand_id, pricing_model, status, start_on, term_months, monthly_fee, signed_on, created_at)
    values (pg_temp.i('S7'), pg_temp.i('B1'), 'retainer', 'active', '2025-04-01', 12, 3000000, '2025-03-28', pg_temp.at('04-02 10:00'))$$,
    $$select pg_temp.edit('contracts', 'monthly_fee = 6000000', 't.id = pg_temp.i(''S7'')', pg_temp.at('04-20 10:00'))$$,
    $$select pg_temp.edit('contracts', 'monthly_fee = 9000000', 't.id = pg_temp.i(''S7'')', pg_temp.at('05-02 10:00'))$$], 'SAL-06'), '177000000/- 177000000 [4] complete',
  'SAL-06: signed in March, entered in April: at the fee it had when March closed, at the end of April');
select is(pg_temp.then_(array[$$select pg_temp.edit('calls', 'status = ''completed'', held_at = ''2025-03-06 11:00+05:30'', notes_complete = true, notes_submitted_at = ''2025-03-12 10:00+05:30''', 't.id = pg_temp.i(''Q1n'')', pg_temp.at('03-12 10:00'))$$,
    $$select pg_temp.edit('calls', 'owner_id = pg_temp.i(''am2'')', 't.id = pg_temp.i(''Q1n'')')$$], 'AM-01', 'am1'), '3/5 60 [5] complete',
  'AM-01: a call of the week entered the week after: held, not written up that day, by who it was then');
select is(pg_temp.then_(array[$$select pg_temp.edit('proposals', 'sent_at = ''2025-04-05 10:00+05:30''', 't.id = pg_temp.i(''PK5'')', pg_temp.at('04-05 10:00'))$$], 'SAL-05'), '1/4 25 [4] complete',
  'SAL-05: a revised proposal sent again in April: the deal stays with March');
select is(pg_temp.then_(array[$$select pg_temp.edit('proposals', 'sent_at = ''2025-04-05 10:00+05:30''', 't.id = pg_temp.i(''PK5'')', pg_temp.at('04-05 10:00'))$$], 'SAL-05', 'company', '[2025-04-01,2025-04-30]'), '1/1 100 [1] complete',
  'SAL-05: and is not counted again in April, which has K1 only');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'won_at = null, stage = ''negotiation''', 't.id = pg_temp.i(''K5'')', pg_temp.at('04-25 10:00'))$$], 'SAL-05'), '0/4 0 [4] complete',
  'SAL-05: moved back from payment before the end of April: not won');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'won_at = null, stage = ''negotiation''', 't.id = pg_temp.i(''W2'')', pg_temp.at('03-12 10:00'))$$], 'AM-10'), '2/2 100 [4] complete',
  'AM-10: moved back the next day: no SOW was due');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'qualification = ''qualified''', 't.id = pg_temp.i(''D4'')', pg_temp.at('03-04 10:00'))$$,
    $$set local session_replication_role = replica; update public.audit_log set before = before || '{"qualification": "unqualified"}' where table_name = 'opportunities' and record_id = pg_temp.i('D4')$$], 'SAL-01'), '3/- 3 [3] complete',
  'SAL-01: an older lead qualified during the week counts');
-- Who had the lead. D1: owner given 11:00, another one 12:30, contact 14:00.
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'owner_id = pg_temp.i(''ex2'')', 't.id = pg_temp.i(''D1'')', pg_temp.at('03-03 12:30'))$$], 'SOP-01'), '1/3 33.33 [3] incomplete',
  'SOP-01: given to someone else before the first contact: nothing says whether the first owner was wrong, so it is not counted');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'owner_id = pg_temp.i(''ex2'')', 't.id = pg_temp.i(''D1'')', pg_temp.at('03-03 15:00'))$$], 'SOP-01'), '2/4 50 [4] complete',
  'SOP-01: after the first contact it is a handover');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'owner_id = pg_temp.i(''ex2'')', 't.id = pg_temp.i(''D1'')', pg_temp.at('03-06 10:00'))$$], 'SAL-08', 'ex2'), '3/8 37.5 [8] complete',
  'SAL-08: the owner at the end of the week has it');
-- Follow-ups. D1's date is 5 March.
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'follow_up_on = ''2025-03-20''', 't.id = pg_temp.i(''D1'')', pg_temp.at('03-05 16:00'))$$], 'SOP-04'), '3/5 60 [5] complete',
  'SOP-04: followed up on the day, with a next date: it was due and counts');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'follow_up_on = ''2025-03-20''', 't.id = pg_temp.i(''D1'')', pg_temp.at('03-04 16:00'))$$], 'SOP-04'), '2/4 50 [4] complete',
  'SOP-04: moved the day before: it did not come due');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'owner_id = pg_temp.i(''ex1'')', 't.id = pg_temp.i(''D3'')', pg_temp.at('03-07 10:00'))$$], 'SOP-04'), '3/5 60 [5] complete',
  'SOP-04: an owner given the day after came too late');
-- A date typed today for a day of March was never a date to follow up on.
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'follow_up_on = ''2025-03-06''', 't.id = pg_temp.i(''Q3'')')$$], 'SOP-04'), '3/5 60 [5] complete', 'SOP-04: a date typed in afterwards does not count');
-- K4's C1 was held on the 7th, and its Account Manager is named on the 12th.
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'account_manager_id = pg_temp.i(''am1'')', 't.id = pg_temp.i(''K4'')', pg_temp.at('03-12 10:00'))$$,
    $$set local session_replication_role = replica; update public.audit_log set before = before || '{"account_manager_id": null}' where table_name = 'opportunities' and record_id = pg_temp.i('K4')$$,
    $$select pg_temp.edit('opportunities', 'account_manager_id = pg_temp.i(''am2'')', 't.id = pg_temp.i(''K4'')')$$], 'AM-03', 'am1'), '2/3 66.67 [3] complete',
  'AM-03: a deal without an Account Manager at its C1 is the first one''s it got');
-- The panel moves the review date on when a review is held: B2, due 20 March, held 18 March, next date 18 June.
select is(pg_temp.then_(array[$$set local session_replication_role = replica; insert into public.calls (id, brand_id, kind, scheduled_at, held_at, owner_id, status, created_at)
    values (pg_temp.i('R2'), pg_temp.i('B2'), 'account_review', pg_temp.at('03-18 11:00'), pg_temp.at('03-18 11:00'), pg_temp.i('am2'), 'completed', pg_temp.at('03-15 10:00'))$$,
    $$select pg_temp.edit('brands', 'next_review_on = ''2025-06-18''', 't.id = pg_temp.i(''B2'')', pg_temp.at('03-18 12:00'))$$], 'AM-08'), '2/3 66.67 [3] complete',
  'AM-08: a review held early moves the date on, and still counts for the month it was due');
select is(pg_temp.then_(array[$$select pg_temp.edit('brands', 'next_review_on = ''2025-06-18''', 't.id = pg_temp.i(''B2'')', pg_temp.at('03-18 12:00'))$$], 'AM-08'), '1/2 50 [2] complete',
  'AM-08: a date moved ahead without a review was not due');
select is(pg_temp.then_(array[$$select pg_temp.edit('client_issues', 'due_at = ''2025-03-07 12:00+05:30''', 't.id = pg_temp.i(''I2'')', pg_temp.at('03-03 12:00'))$$], 'AM-07'), '3/4 75 [3] complete',
  'AM-07: a due time changed before it came is the one that counts');
select is(pg_temp.then_(array[$$select pg_temp.edit('client_issues', 'status = ''cancelled''', 't.id = pg_temp.i(''I2'')', pg_temp.at('03-04 11:00'))$$], 'AM-07'), '2/3 66.67 [2] complete',
  'AM-07: cancelled before it was due: left out');
select is(pg_temp.then_(array[$$select pg_temp.edit('invoices', 'status = ''sent'', sent_on = ''2025-03-04''', 't.id = pg_temp.i(''N2'')', pg_temp.at('03-10 10:00'))$$], 'AM-09'), '3/4 75 [4] complete',
  'AM-09: sent on the 4th, recorded on the 10th');
select is(pg_temp.then_(array[$$select pg_temp.edit('contracts', 'status = ''paused''', 't.id = pg_temp.i(''V3'')', pg_temp.at('03-04 10:00'))$$], 'AM-09'), '2/3 66.67 [3] complete', 'AM-09: a contract paused before the 5th');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'stage = ''lost''', 't.id = pg_temp.i(''K6'')', pg_temp.at('03-04 10:00'))$$], 'AM-04'), '1/1 100 [1] complete', 'AM-04: a deal lost before the brief was due');
select is(pg_temp.then_(array[$$insert into public.holidays (day, name) values ('2025-03-04', 'Kpi holiday')$$], 'AM-04'), '1/2 50 [2] complete', 'AM-04: with a holiday on the 4th, K6 is due on the 6th');
select is(pg_temp.then_(array[$$insert into public.holidays (day, name) values ('2025-03-08', 'Kpi holiday'), ('2025-03-07', 'Kpi holiday 2')$$], 'AM-04'), '0/1 0 [1] complete', 'AM-04: and with one on the 7th and 8th, K5 is due after the week');

-- =====================================================================================================
-- Review R-1: one record, one month (or week), whichever is asked for
-- =====================================================================================================
create function pg_temp.both(p_changes text[], p_code text, p_a daterange, p_b daterange) returns text[] language sql as $$
  select array[pg_temp.then_(p_changes, p_code, 'company', p_a), pg_temp.then_(p_changes, p_code, 'company', p_b)] $$;
create function pg_temp.months(p_changes text[], p_code text) returns text[] language sql as $$ select pg_temp.both(p_changes, p_code, '[2025-03-01,2025-03-31]', '[2025-04-01,2025-04-30]') $$;
create function pg_temp.weeks(p_changes text[], p_code text) returns text[] language sql as $$ select pg_temp.both(p_changes, p_code, '[2025-03-03,2025-03-09]', '[2025-03-10,2025-03-16]') $$;
-- March 10,50,000 rupees (S1, S2, S3); April S4 alone, 90,000 x 12 = 10,80,000.
select is(pg_temp.months(array['select 1'], 'SAL-06'), '{105000000/- 105000000 [3] complete,108000000/- 108000000 [1] complete}'::text[], 'SAL-06: March and April as entered');
select is(pg_temp.months(array[$$select pg_temp.edit('contracts', 'signed_on = ''2025-04-02''', 't.id = pg_temp.i(''S2'')', pg_temp.at('04-03 10:00'))$$], 'SAL-06'),
  '{85000000/- 85000000 [2] complete,128000000/- 128000000 [2] complete}'::text[], 'R-1: signed 31 March, put right to 2 April on 3 April: April has it, March not');
select is(pg_temp.months(array[$$set local session_replication_role = replica; insert into public.contracts (id, brand_id, pricing_model, status, start_on, one_time_fee, signed_on, created_at)
    values (pg_temp.i('S8'), pg_temp.i('B1'), 'project', 'active', '2025-04-01', 10000000, '2025-04-01', pg_temp.at('04-03 10:00'))$$,
    $$select pg_temp.edit('contracts', 'signed_on = ''2025-03-31''', 't.id = pg_temp.i(''S8'')', pg_temp.at('04-04 10:00'))$$], 'SAL-06'),
  '{115000000/- 115000000 [4] complete,108000000/- 108000000 [1] complete}'::text[], 'R-1: entered on 3 April with 1 April, put right to 31 March the next day: March has it');
select is(pg_temp.months(array[$$select pg_temp.edit('contracts', 'status = ''cancelled''', 't.id = pg_temp.i(''S1'')', pg_temp.at('04-10 10:00'))$$,
    $$set local session_replication_role = replica; insert into public.contracts (id, brand_id, pricing_model, status, start_on, term_months, monthly_fee, one_time_fee, signed_on, created_at)
    values (pg_temp.i('S9'), pg_temp.i('B1'), 'retainer', 'draft', '2025-04-01', 12, 5000000, 1000000, '2025-03-10', pg_temp.at('04-10 11:00'))$$], 'SAL-06'),
  '{105000000/- 105000000 [3] complete,108000000/- 108000000 [1] complete}'::text[], 'R-1: cancelled and written again in April: booked once');
select is(pg_temp.months(array[$$select pg_temp.edit('contracts', 'signed_on = ''2025-04-02''', 't.id = pg_temp.i(''S2'')', pg_temp.at('05-02 10:00'))$$], 'SAL-06'),
  '{105000000/- 105000000 [3] complete,108000000/- 108000000 [1] complete}'::text[], 'R-1: put right to April after March had closed: it stays in March, and is not in April too');
select is(pg_temp.months(array[$$select pg_temp.edit('contracts', 'signed_on = ''2025-03-31''', 't.id = pg_temp.i(''S4'')', pg_temp.at('05-02 10:00'))$$], 'SAL-06'),
  '{105000000/- 105000000 [3] complete,108000000/- 108000000 [1] complete}'::text[], 'R-1: and one moved back into the closed March stays in April, instead of nowhere');
-- K1's C1 (4 March) and C2 (20 March) get another day on 5 April.
select is(pg_temp.months(array[$$select pg_temp.edit('calls', 'held_at = ''2025-04-02 11:00+05:30''', 't.id = pg_temp.i(''K1a'')', pg_temp.at('04-05 10:00'))$$], 'SAL-03'),
  '{1/3 33.33 [3] complete,1/1 100 [1] complete}'::text[], 'R-1, SAL-03: a C1 moved to April: its deal is in April only');
select is(pg_temp.months(array[$$select pg_temp.edit('calls', 'held_at = ''2025-04-02 11:00+05:30''', 't.id = pg_temp.i(''K1a'')', pg_temp.at('04-05 10:00'))$$], 'AM-03'),
  '{2/3 66.67 [3] complete,1/1 100 [1] complete}'::text[], 'R-1, AM-03: the same');
select is(pg_temp.months(array[$$select pg_temp.edit('calls', 'held_at = ''2025-04-02 11:00+05:30''', 't.id = pg_temp.i(''K1b'')', pg_temp.at('04-05 10:00'))$$], 'SAL-04'),
  '{1/3 33.33 [3] complete,2/2 100 [2] complete}'::text[], 'R-1, SAL-04: a C2 moved to April, where K2''s is');
-- The weekly ones that use the time of a call have the same fault. K4a (Friday the 7th, never written up) is put right to
-- Monday the 10th, where K5c and R1 are; K6b (Monday the 3rd) to the 10th, so its brief is due on the 12th.
select is(pg_temp.weeks(array[$$select pg_temp.edit('calls', 'held_at = ''2025-03-10 11:00+05:30''', 't.id = pg_temp.i(''K4a'')', pg_temp.at('03-10 12:00'))$$], 'AM-01'),
  '{4/5 80 [5] complete,2/3 66.67 [3] complete}'::text[], 'R-1, AM-01: a call is in one week');
select is(pg_temp.weeks(array[$$select pg_temp.edit('calls', 'held_at = ''2025-03-10 11:00+05:30''', 't.id = pg_temp.i(''K4a'')', pg_temp.at('03-10 12:00'))$$], 'AM-02'),
  '{2/2 100 [2] complete,1/2 50 [2] complete}'::text[], 'R-1, AM-02: the same');
select is(pg_temp.weeks(array[$$select pg_temp.edit('calls', 'held_at = ''2025-03-10 11:00+05:30''', 't.id = pg_temp.i(''K6b'')', pg_temp.at('03-11 10:00'))$$], 'AM-04'),
  '{1/1 100 [1] complete,1/2 50 [2] complete}'::text[], 'R-1, AM-04: a brief is due in one week');

-- ---- R-2: the checklist of a second deal of an active client ---------------------------------------------------
create function pg_temp.second_deal(p_stage text, p_at text, p_days daterange default null) returns text language sql as $$
  select pg_temp.then_(array[$q$set local session_replication_role = replica; insert into public.opportunities (id, code, company_name, source, stage, account_manager_id, brand_id, created_at)
      values (pg_temp.i('Y1'), 'K02-Y1', 'Kpi Y1', 'website', 'onboarding', pg_temp.i('am1'), pg_temp.i('B1'), pg_temp.at('02-01 10:00'));
      insert into public.onboarding_items (id, brand_id, opportunity_id, item_code, label, status, created_at)
      select pg_temp.i('Y' || c), pg_temp.i('B1'), pg_temp.i('Y1'), c, 'Kpi', 'pending', pg_temp.at('03-01 10:00') from unnest('{y1,y2}'::text[]) c$q$,
    format($q$select pg_temp.edit('opportunities', 'stage = ''%s''', 't.id = pg_temp.i(''Y1'')', pg_temp.at(%L))$q$, p_stage, p_at)], 'AM-06', 'am1', p_days) $$;
select is(pg_temp.second_deal('onboarding', '03-20 10:00'), '4/9 44.44 [9] complete', 'AM-06: a second deal of an active client has its own open items');
select is(array[pg_temp.second_deal('lost', '03-20 10:00'), pg_temp.second_deal('nurture', '03-20 10:00')], '{4/7 57.14 [7] complete,4/7 57.14 [7] complete}'::text[],
  'R-2: lost or parked in the quarter: nobody can close them, so they are left out');
select is(pg_temp.second_deal('lost', '04-05 10:00'), '4/9 44.44 [9] complete', 'R-2: lost after the quarter: they were open work then');
-- April to June: Of, Oj and Ok are open, whatever became of the second deal.
select is(array[pg_temp.second_deal('onboarding', '03-20 10:00', '[2025-04-01,2025-06-30]'), pg_temp.second_deal('lost', '03-20 10:00', '[2025-04-01,2025-06-30]')],
  '{0/5 0 [5] complete,0/3 0 [3] complete}'::text[], 'R-2: and the next quarter does not hold them against the Account Manager for good');

-- ---- R-3: a time that was on record cannot be typed again ------------------------------------------------------
-- D2 was contacted at 14:01, a minute late. After the week somebody types 13:00, or empties it.
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'first_contacted_at = ''2025-03-03 13:00+05:30''', 't.id = pg_temp.i(''D2'')', pg_temp.at('03-12 10:00'))$$], 'SAL-02'), '2/4 50 [4] complete',
  'R-3, SAL-02: a late contact typed again after the week is still late');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'first_contacted_at = null', 't.id = pg_temp.i(''D2'')', pg_temp.at('03-12 10:00'))$$], 'SAL-02'), '2/4 50 [4] complete',
  'R-3, SAL-02: nor does emptying it take the miss away');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'first_contacted_at = ''2025-03-03 13:00+05:30''', 't.id = pg_temp.i(''D2'')', pg_temp.at('03-06 10:00'))$$], 'SAL-02'), '3/4 75 [4] complete',
  'SAL-02: put right within the week: the week counts what was on record at its end');
select is(pg_temp.then_(array[$$select pg_temp.edit('opportunities', 'first_contacted_at = ''2025-03-04 16:00+05:30''', 't.id = pg_temp.i(''D3'')', pg_temp.at('03-12 10:00'))$$,
    $$select pg_temp.edit('opportunities', 'first_contacted_at = ''2025-03-04 11:00+05:30''', 't.id = pg_temp.i(''D3'')', pg_temp.at('03-13 10:00'))$$], 'SAL-02'), '2/4 50 [4] complete',
  'R-3, SAL-02: one entered after the week counts as it was first entered');
-- K5's brief went out on the 8th, a day late; on the 12th somebody types the 7th.
select is(pg_temp.then_(array[$$set local session_replication_role = replica; update public.proposals set brief_sent_at = pg_temp.at('03-08 10:00') where id = pg_temp.i('PK5')$$,
    $$select pg_temp.edit('proposals', 'brief_sent_at = ''2025-03-07 10:00+05:30''', 't.id = pg_temp.i(''PK5'')', pg_temp.at('03-12 10:00'))$$], 'AM-04'), '0/2 0 [2] complete',
  'R-3, AM-04: a late brief typed again after the week is still late');
select is(pg_temp.then_(array[$$set local session_replication_role = replica; update public.proposals set brief_sent_at = null where id = pg_temp.i('PK5')$$,
    $$select pg_temp.edit('proposals', 'brief_sent_at = ''2025-03-07 10:00+05:30''', 't.id = pg_temp.i(''PK5'')', pg_temp.at('03-12 10:00'))$$], 'AM-04'), '1/2 50 [2] complete',
  'AM-04: and one recorded for the first time after it counts');

-- ---- R-4: a row that can still grow says so ----------------------------------------------------------------------
select is(array(select (kpi.commercial_tidy(row('company', null, n, d, null, '{}', true, b::jsonb)::kpi.result, u)).breakdown
                from (values (1, 1, 2, null, work.local_date(now())), (2, 1, 2, null, work.local_date(now()) - 1), (3, null, null, null, work.local_date(now())),
                             (4, 1, 2, '[{"by": "not_counted", "key": "x", "num": 0}, {"by": "not_counted", "key": "y", "num": 2}]', work.local_date(now()))) v(i, n, d, b, u) order by i),
  array[jsonb_build_array('{"by": "status", "key": "still_open", "num": 1}'::jsonb, d.last), null, null,
        jsonb_build_array('{"by": "not_counted", "key": "y", "num": 2}'::jsonb, '{"by": "status", "key": "still_open", "num": 1}'::jsonb, d.last)],
  'R-4: still_open with its last day up to and with that day, not on the night after it; a reason that counts nothing is not shown')
from (select jsonb_build_object('by', 'open_until', 'key', 'yyyymmdd', 'num', to_char(work.local_date(now()), 'YYYYMMDD')::int) as last) d;
create function pg_temp.open_ones(p_from date, p_to date, p_cadence text) returns text language plpgsql as $$
declare
  c text;
  o boolean;
  v text;
begin
  for c in select d.code from public.kpi_definitions d join kpi.registry_commercial_people() r on r.code = d.code
           where d.cadence::text = p_cadence and d.code ~ '^(SAL|SOP|AM)-' order by 1 loop
    execute format('select bool_or(r.breakdown @> ''[{"by": "status", "key": "still_open"}]'') from kpi.%I($1, $2) r', kpi.function_of(c)) into o using p_from, p_to;
    v := concat_ws(' ', nullif(v, ''), case when o then c end);
  end loop;
  return coalesce(nullif(v, ''), 'none');
end $$;
create temp table m on commit drop as select date_trunc('month', work.local_date(now())::timestamp)::date as d, work.local_date(now()) - (extract(isodow from work.local_date(now()))::int - 1) as w;
select is(array(select pg_temp.open_ones((m.d - n * interval '1 month')::date, (m.d - (n - 1) * interval '1 month')::date - 1, 'month') from m, generate_series(0, 2) n order by n),
  '{AM-03 SAL-03 SAL-04 SAL-05 SAL-06 SOP-03,AM-03 SAL-03 SAL-04 SAL-05 SAL-06 SOP-03,none}'::text[], 'R-4: this month and the one before are open for the KPIs that follow their records, the one before that is final');
select is(array(select pg_temp.open_ones(m.w - 7 * n, m.w - 7 * n + 6, 'week') from m, generate_series(0, 2) n order by n), '{SOP-01,SOP-01,none}'::text[],
  'R-4: SOP-01 waits a week for a lead that changes hands');

-- ---- the Low ones --------------------------------------------------------------------------------------------------
select is(pg_temp.moved($$update public.settings set value = '{"start": "11:00", "end": "14:00"}' where key = 'working_hours'$$), 'none', 'L-1: other office hours today do not judge the leads of March');
select is(array[pg_temp.after($$update public.opportunities set first_contacted_at = null where id = pg_temp.i('D7')$$, 'SAL-02', 'why'), pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'SAL-03', 'why'),
                pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PK5')$$, 'SAL-04', 'why'), pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PK5')$$, 'SAL-05', 'why'),
                pg_temp.after($$update public.contracts set pricing_model = 'performance', monthly_fee = null, one_time_fee = null where id = pg_temp.i('S1')$$, 'SAL-06', 'why'),
                pg_temp.after($$update public.department_summaries set is_late = null$$, 'SOP-05', 'why'), pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'AM-01', 'why'),
                pg_temp.after($$update public.calls set notes_complete = null where id = pg_temp.i('K1a')$$, 'AM-02', 'why'), pg_temp.after($$update public.calls set held_at = null where id = pg_temp.i('K1a')$$, 'AM-03', 'why'),
                pg_temp.after($$update public.proposals set brief_sent_at = null$$, 'AM-04', 'why'), pg_temp.after($$update public.proposals set sent_at = null where id = pg_temp.i('PQ1')$$, 'AM-05', 'why'),
                pg_temp.after($$update public.client_issues set due_at = null where id = pg_temp.i('I1')$$, 'AM-07', 'why'), pg_temp.after($$update public.brands set next_review_on = null$$, 'AM-08', 'why'),
                pg_temp.after($$update public.invoices set sent_on = null where id = pg_temp.i('N1')$$, 'AM-09', 'why'), pg_temp.after($$update public.sows set signed_on = null where id = pg_temp.i('Z1')$$, 'AM-10', 'why')],
  array['not_counted:no_contact_time=1', 'not_counted:no_call_time=1', 'not_counted:no_sent_time=1', 'not_counted:no_sent_time=1', 'not_counted:no_contract_value=1', 'not_counted:no_late_mark=1', 'not_counted:no_call_time=1',
        'not_counted:form_not_checked=1', 'not_counted:no_call_time=1', 'not_counted:no_brief_recorded=2', 'not_counted:no_sent_time=1', 'not_counted:no_due_time=1', 'not_counted:no_review_date=4', 'not_counted:no_sent_day=1',
        'not_counted:no_signing_day=1'], 'L-2: every incomplete row says what is missing');
create function pg_temp.spam(p_code text, p_at text) returns text language sql as $$
  select pg_temp.then_(array[format($q$select pg_temp.edit('opportunities', 'qualification = ''disqualified'', stage = ''lost''', 't.id = pg_temp.i(''D3'')', pg_temp.at(%L))$q$, p_at)], p_code) $$;
select is(array[pg_temp.spam('SAL-02', '03-04 11:30'), pg_temp.spam('SOP-01', '03-04 11:30'), pg_temp.spam('SAL-02', '03-04 13:00'), pg_temp.spam('SOP-01', '03-04 13:00'), pg_temp.spam('SAL-02', '03-04 15:00')],
  '{3/4 75 [4] complete,3/4 75 [4] complete,3/4 75 [4] complete,2/4 50 [4] complete,2/4 50 [4] complete}'::text[], 'L-3: spam disqualified within the limit (4 hours, 2 hours) was dealt with in time');
create function pg_temp.new_manager(p_at text) returns text[] language sql as $$
  select array[pg_temp.then_(x.c, 'AM-04'), pg_temp.then_(x.c, 'AM-04', 'am2')] from (select array[
    $q$set local session_replication_role = replica; update public.opportunities set account_manager_id = null where id = pg_temp.i('K6')$q$,
    format($q$select pg_temp.edit('opportunities', 'account_manager_id = pg_temp.i(''am2'')', 't.id = pg_temp.i(''K6'')', pg_temp.at(%L))$q$, p_at)] as c) x $$;
select is(pg_temp.new_manager('03-10 10:00') || pg_temp.new_manager('03-04 10:00'), '{1/2 50 [2] complete,0/0 - [0] complete,1/2 50 [2] complete,0/1 0 [1] complete}'::text[],
  'L-5: an Account Manager who got the deal after the brief was due does not get the miss; one who got it before does');
select is(pg_temp.then_(array[$$set local session_replication_role = replica; insert into public.proposals (id, opportunity_id, version, status, created_at) values (pg_temp.i('PQ2b'), pg_temp.i('Q2'), 2, 'drafting', pg_temp.at('03-08 10:00'))$$], 'AM-05'),
  '1/3 33.33 [3] complete', 'L-6: a new draft does not hide the proposal the client has');
select is(array[pg_temp.after(x.q, 'AM-01'), pg_temp.after(x.q, 'AM-02')], '{4/6 66.67 [6] complete,2/3 66.67 [3] complete}'::text[], 'L-7: calls about our own brands are left out, by the brand and by the deal')
from (values ($$insert into public.calls (id, opportunity_id, brand_id, kind, scheduled_at, held_at, owner_id, status, notes_complete, created_at) values
  (pg_temp.i('X1'), null, pg_temp.i('BI'), 'account_review', pg_temp.at('03-04 10:00'), pg_temp.at('03-04 10:00'), pg_temp.i('am1'), 'completed', false, pg_temp.at('03-04 09:00')),
  (pg_temp.i('X2'), pg_temp.i('DI'), null, 'c1', pg_temp.at('03-04 10:00'), pg_temp.at('03-04 10:00'), pg_temp.i('am1'), 'completed', false, pg_temp.at('03-04 09:00'))$$)) x(q);
select is(array[pg_temp.edits('calls', 'opportunity_id = pg_temp.i(''D7'')', 't.opportunity_id is not null'), pg_temp.edits('calls', 'kind = ''sales_call''')], '{none,none}'::text[], 'L-8: a held call moved to another deal, or of another kind, by a repair of today');
select is(pg_temp.then_(array[$$set local session_replication_role = replica; update public.calls set held_at = null where id = pg_temp.i('K1a')$$, $$select pg_temp.edit('calls', 'owner_id = pg_temp.i(''am2'')', 't.id = pg_temp.i(''K1a'')')$$], 'AM-01', 'am1'),
  '2/3 66.67 [3] incomplete', 'L-8: a call without a time stays with who held it');
select is(pg_temp.then_(array[$$select pg_temp.edit('invoices', 'status = ''void'', sent_on = null', 't.id = pg_temp.i(''N1'')', pg_temp.at('03-20 10:00'))$$], 'AM-09'), '2/4 50 [4] complete',
  'L-9: an invoice sent on the 5th and voided later in the month was sent in time');

select * from finish();

rollback;
