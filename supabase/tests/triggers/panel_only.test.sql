-- P1-T25: panel only, no Google Sheets (user decision 2026-12-24), migration 20261224630000_25_panel_only.
--   defaults   joiner_setups.sheet_setup_by and sheet_templates.default_setup_by default to 'none'; the
--              seeded templates are 'none'; the columns, tables and enum stay (G-17);
--   kinds      sheet_ready is gone from threads.notification_kinds() and delivery.kind_channels();
--   defaults   no role profile's get-started step or joiner item promises a Google Sheet;
--   every role a new joiner of every role HR may add (all but the Founder and the Business Head, whom HR
--              never adds) is saved with no sheet choice, then created by HR or approved by its approver,
--              with no sheet step: no work sheet, no step or checklist item about a Google Sheet.
-- Fixtures are fictional (G-13), inserted in this rolled-back transaction. No salary, bank, PAN or Aadhaar.
begin;
select plan(17);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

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

-- ---------------------------------------------------------------- defaults
select col_default_is('public', 'joiner_setups', 'sheet_setup_by', 'none'::public.sheet_setup_by,
  'joiner_setups.sheet_setup_by defaults to none (panel only)');
select col_default_is('public', 'sheet_templates', 'default_setup_by', 'none'::public.sheet_setup_by,
  'sheet_templates.default_setup_by defaults to none (panel only)');
select is((select string_agg(distinct default_setup_by::text, ',') || ' ' || count(*)::text from public.sheet_templates),
  'none 19', 'the 19 seeded sheet templates default to none');
select ok(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'joiner_setups'
                    and column_name in ('sheet_setup_by', 'sheet_template_id', 'sheet_link', 'sheet_columns')
                  having count(*) = 4)
          and to_regclass('public.work_sheets') is not null and to_regclass('public.sheet_templates') is not null
          and to_regtype('public.sheet_setup_by') is not null,
  'nothing is dropped: the sheet columns, tables and enum stay, unused (G-17)');

-- ---------------------------------------------------------------- kinds
select is((select count(*)::int from threads.notification_kinds() k where k.kind = 'sheet_ready'), 0,
  'threads.notification_kinds(): no sheet_ready');
select is((select count(*)::int from delivery.kind_channels() k where k.kind = 'sheet_ready'), 0,
  'delivery.kind_channels(): no sheet_ready');

-- ---------------------------------------------------------------- role defaults
select is((select count(*)::int from public.role_profiles rp, jsonb_array_elements(rp.get_started_steps) s
           where s::text ~* 'google sheet|sheet'), 0,
  'no get-started step of any role mentions a sheet');
select is((select count(*)::int from public.role_profiles rp, jsonb_array_elements(rp.joiner_items) i
           where i::text ~* 'google sheet'), 0,
  'no joiner checklist item of any role mentions a Google Sheet');

-- ---------------------------------------------------------------- every role
-- HR (11) saves one sheet per role, with no sheet choice: manager the Business Head (02), Social media.
create temp table r as
select row_number() over (order by e.enumsortorder)::int n, e.enumlabel::public.app_role role
from pg_enum e where e.enumtypid = 'public.app_role'::regtype and e.enumlabel not in ('founder', 'business_head');
alter table r add column id uuid;
update r set id = ('f9250000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid;
grant select on r to authenticated;

select is((select string_agg(pg_temp.value_as('a0000000-0000-4000-8000-000000000011', format($q$
    insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on)
    select %L, %L, %L, %L, d.id, 'a0000000-0000-4000-8000-000000000002', work.local_date(now()) + 10
    from public.departments d where d.code = 'social_media' returning sheet_setup_by::text $q$,
    r.id, 'p1t25.r' || r.n || '@kigantoglobal.test', 'Panel Only ' || r.n, r.role)), ',' order by r.n) from r),
  'none,none,none,none,none,none,none,none,none,none,none,none',
  'HR saves a sheet for each of the 12 roles it may add, with no sheet choice: each is none');
select is((select count(*)::int from public.joiner_setups js join r on r.id = js.id
           where js.status = 'draft' and (js.checks ->> 'blocking')::int = 0), 12,
  'no check holds any of them up');

-- Create: the roles HR adds alone are made now; the rest go to their approver.
create temp table created as
select r.n, r.role, r.id,
       coalesce(pg_temp.value_as('a0000000-0000-4000-8000-000000000011',
                                 format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz)::text', r.id)), 'sent') made
from r;
select is((select string_agg(c.role::text || '=' || case when c.made ~ '^[0-9a-f-]{36}$' then 'made' else c.made end, ',' order by c.n)
           from created c),
  'digital_marketing_head=sent,operations_head=sent,sales_head=sent,sales_exec=made,sales_ops=sent,account_manager=sent,'
  || 'team_lead=sent,employee=made,hr=sent,talent=made,finance=sent,portal_admin=sent',
  'Create: employee, sales executive and talent are made at once; every other role is sent for approval');

-- The approver of each sent sheet approves it.
select is((select string_agg(pg_temp.value_as(js.approver_id, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true)', js.id)), ','
                             order by r.n)
           from public.joiner_setups js join r on r.id = js.id where js.status = 'submitted'),
  'created,created,created,created,created,created,created,created,created',
  'each of the 9 sheets sent for approval is approved by its approver, with nothing about a sheet to decide');

select is((select count(*)::int from public.joiner_setups js join r on r.id = js.id
           join public.people p on p.id = js.person_id
             and p.role = case when r.role = 'hr' then 'employee' else r.role end   -- HR waits for the Founder (P2-T11)
           where js.status = 'created' and js.sheet_setup_by = 'none'), 12,
  'all 12: the sheet is created, the person has the planned role, and the sheet choice is none');
select is((select count(*)::int from public.work_sheets ws join public.joiner_setups js on js.person_id = ws.person_id
           join r on r.id = js.id), 0,
  'no Google Sheet is made or waiting for any of them');
select is((select count(*)::int from public.person_setup_steps s join public.joiner_setups js on js.person_id = s.person_id
           join r on r.id = js.id where s.label ~* 'sheet'), 0,
  'no get-started step about a sheet for any of them');
select is((select count(*)::int from public.employee_onboarding_items i join public.joiner_setups js on js.person_id = i.person_id
           join r on r.id = js.id where i.item ~* 'google sheet'), 0,
  'no checklist item about a Google Sheet for any of them');
select ok((select count(*) from public.person_setup_steps s join public.joiner_setups js on js.person_id = s.person_id
           join r on r.id = js.id) >= 12 * 5,
  'and each still gets the role''s get-started steps (at least the five common ones)');

select * from finish();
rollback;
