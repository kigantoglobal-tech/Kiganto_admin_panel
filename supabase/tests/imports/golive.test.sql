-- P5 go-live load: what the import check says about the sheets people really send (20261227030000), and the first days after
-- a company was loaded (20261227031000). The whole chain, from the files to the alerts of the first month, is
-- supabase/tests/imports/golive/rehearsal.mjs. Fictional rows in a rolled-back transaction.
begin;
select plan(42);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.g(n int) returns uuid language sql immutable as $$ select ('c5300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;
create function pg_temp.golive_act(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Checks a file as that person and, when it passes, loads it: 'applied 2' or 'failed 0: 3 end_on message | ...'.
create function pg_temp.golive_load(n int, sheet text, headers text[], rows text[]) returns text language plpgsql as $$
declare
  v_id uuid;
  v_rows jsonb;
  j jsonb;
  a boolean;
begin
  insert into public.imports (sheet, file_name, created_by) values (sheet, sheet || '.csv', pg_temp.p(n)) returning id into v_id;
  select jsonb_agg(jsonb_build_object('row', o + 1, 'values', to_jsonb(string_to_array(r, '|')))) into v_rows from unnest(rows) with ordinality u(r, o);
  foreach a in array '{f,t}'::boolean[] loop
    j := pg_temp.golive_act(n, format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, %L)::text', v_id, headers, v_rows, a))::jsonb;
    exit when j ->> 'status' is distinct from 'ready';
  end loop;
  return coalesce((j ->> 'status') || ' ' || (j ->> 'rows_ok')
           || coalesce(': ' || (select string_agg(coalesce(e ->> 'row', '-') || ' ' || coalesce(e ->> 'column', '-') || ' ' || (e ->> 'message'), ' | ' order by o)
                                from jsonb_array_elements(j -> 'errors') with ordinality x(e, o)), ''), j ->> 'reason');
end $$;
create function pg_temp.cell(p_col text, p_type regtype, p_text text) returns text language plpgsql as $$
begin
  perform private.import_cell_check(p_col, p_type, p_text);
  return coalesce(private.import_cell(p_text, p_type, -1, false) #>> '{}', 'null');
exception when others then return sqlerrm;
end $$;

-- =====================================================================================================
-- 1. One cell
-- =====================================================================================================
select is(array(select distinct pg_temp.cell('notes', t, v) from unnest('{text,date,int4,boolean,extensions.citext}'::regtype[]) t, unnest('{N/A,n/a,NA,-,--,#N/A,#REF!,#VALUE!,#DIV/0!,#NAME?}'::text[]) v),
  array['leave the cell empty when there is nothing to fill in'], 'N/A, a dash and the errors of a spreadsheet are refused in every kind of column');
select is(array(select pg_temp.cell('name', 'text', v) from unnest('{Nadia,A-1,#1 Fitness,Na,5e,3E Studio,?,Why?}'::text[]) v), '{Nadia,A-1,"#1 Fitness","leave the cell empty when there is nothing to fill in",5e,"3E Studio",?,Why?}',
  'real names are not touched');
select is(array(select distinct pg_temp.cell('work_phone', 'text', v) from unnest('{9.19E+11,"9,19E+11",9.19876E+11,2.6112E+13,9e11}'::text[]) v),
  array['the spreadsheet cut this number short, and its last digits are gone; format the column as text, type the number again and save'], 'a number that a spreadsheet cut short is refused as a text');
select is(array(select pg_temp.cell('work_phone', 'text', v) from unnest('{+91 90000 00101,919000000101}'::text[]) v), '{"+91 90000 00101",919000000101}', 'a phone number is taken with and without spaces');
select is(array(select distinct pg_temp.cell('full_name', 'text', v) from unnest('{????,???? ????,(???)}'::text[]) v),
  array['the letters are gone, only question marks are left; type it again and save the file as CSV UTF-8'], 'and letters that became question marks');
select is(array(select distinct pg_temp.cell('email', 'extensions.citext', v) from unnest(array['mohan at firm', 'mohan@firm', 'a@b.example; c@d.example', 'Mohan <m@firm.example>']) v),
  array['must be one email address, e.g. name@example.com'], 'an email address is one address');
select is(array(select pg_temp.cell('role', 'public.app_role', v) from unnest('{team_lead,Team Lead,TEAM-LEAD, team_lead,Teamlead}'::text[]) v)::text[] @> '{team_lead}' and pg_temp.cell('role', 'public.app_role', 'Team Lead') = 'team_lead'
  and pg_temp.cell('employment_type', 'public.employment_type', 'Full Time') = 'full_time', true, 'a choice is taken in capitals and with spaces');
select matches(pg_temp.cell('role', 'public.app_role', 'Boss'), '^must be one of: founder, business_head', 'another word names the choices');
select is(array(select pg_temp.cell('performance_terms', 'jsonb', v) from unnest(array['10% of ad spend', '10']) v), array_fill('must be written like {"rate": 10, "basis": "ad_spend_pct"}; if you are not sure, leave it empty and add it later'::text, array[2]),
  'terms in words are told how to be written, without the word JSON');
select is(pg_temp.cell('joined_on', 'date', '31/12/2026'), 'must be a date as YYYY-MM-DD, the year first, e.g. 2026-12-31', 'a date the Indian way is told how');

-- =====================================================================================================
-- 2. A row, and the file
-- =====================================================================================================
select is(pg_temp.golive_load(1, 'people', '{work_email,full_name,role,unit_code,department_code,manager_work_email,employment_status}',
    array['gl.one@kigantoglobal.test|One|Employee|Agency|Social Media|bharat.test@kigantoglobal.test|Active']), 'applied 1', 'codes in capitals and with spaces find their unit and department');
select is(pg_temp.golive_load(1, 'people', '{work_email,full_name,role,unit_code,manager_work_email,employment_status}',
    array['gl.two@kigantoglobal.test|Two|employee|agency|GL.LEAD@kigantoglobal.test|active', 'gl.lead@kigantoglobal.test|Lead|team_lead|agancy|bharat.test@kigantoglobal.test|active', 'gl.three@kigantoglobal.test|Three|employee|agency|gl.lead@kigantoglobal.test|active',
          'gl.four@kigantoglobal.test|Four|employee|agency|gl.nobody@kigantoglobal.test|active', 'gl.five@gmail.com|Five|employee|agency|bharat.test@kigantoglobal.test|active']),
  'failed 0: 2 manager_work_email this person stands further down, in row 3 of this file: move that row above this one'
  || ' | 3 unit_code is not one of the codes there are: agency, ai_studio, management, shared, studio, tech'
  || ' | 4 manager_work_email this person stands in row 3 of this file, and that row has a problem: correct it first'
  || ' | 5 manager_work_email no person has this work email, or you may not see them; check the spelling'
  || ' | 6 work_email nobody can sign in with this address; it must end in @kigantoglobal.com or @kigantoglobal.test',
  'a manager in the same file is named with the row, and an address that cannot sign in is refused');
select is(pg_temp.golive_load(1, 'people', '{work_email,full_name,role,unit_code,manager_work_email,employment_status}', array['gl.six@kigantoglobal.test|Six|employee|agency|gl.one@kigantoglobal.test|active']),
  'failed 0: 2 manager_work_email the manager must work here and be the Founder, the Business Head, a head (Digital Marketing, Operations, Sales) or a Team Lead, and not somebody who reports to this person', 'who can be a manager is said');
select is(pg_temp.golive_load(2, 'brands', '{slug,name,account_manager_work_email,status,health}', array['gl-anvi|Anvi|harish.test@kigantoglobal.test|active|amber']),
  'failed 0: 2 health amber and red need a reason in the column health_reason', 'a rule of the database is said in words');
select is(pg_temp.golive_load(2, 'brands', '{slug,name,account_manager_work_email,status}', array['gl-anvi|Anvi|harish.test@kigantoglobal.test|active', 'gl-anvi-2|ANVI |harish.test@kigantoglobal.test|active']),
  'applied 2: - - Two brands have the same name: gl-anvi and gl-anvi-2. If they are one client, take one of them out of the file.', 'two brands with one name are asked about, not refused');
select is(pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name,phone}', array['GL Anvi|Mohan|+91 90000 00001', 'gl-anvi|Mohan|+91 90000 00001', 'gl-anvi|Mohan|+91 90000 00002']),
  'failed 2: 3 - is there already, in the panel or twice in this file: another row has the same in every filled cell', 'the same contact twice is refused, another number is another contact');
select is(pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name}', array['gl-anvi|Mohan']) || ' then ' || pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name}', array['gl-anvi|Mohan']),
  'applied 1 then failed 0: - - This same file was loaded on ' || pg_temp.today() || ' already. | 2 - is there already, in the panel or twice in this file: another row has the same in every filled cell', 'a file a second time: said, and nothing is doubled');
select is(pg_temp.golive_load(2, 'brand_members', '{brand_slug,person_work_email,role_on_brand}', array['gl-anvi|chitra.test@kigantoglobal.test|observer', 'gl-anvi|chitra.test@kigantoglobal.test|executor']),
  'failed 1: 3 - this person is on the brand already, without a department', 'nor a member without a department');
select is(array(select r.conname::text from pg_constraint r where r.contype in ('c', 'x') and r.conrelid in (select to_regclass('public.' || s) from unnest(public.import_sheets()) s)
    and private.import_rule(r.conname) ~ 'tell IT' order by 1),
  -- Of columns no sheet has.
  '{content_items_asset_url_https,content_items_published_url_https,creators_internal_score_1_to_5,creators_status_known,invoices_paid_has_date,payments_cancelled_has_reason,seo_keywords_current_position_from_1,studio_items_asset_url_https,studio_items_shot_list_url_https,tasks_deliverable_url_http}'::text[],
  'every rule a sheet can break has words');
select is(array(select private.import_say(m) from unnest(array['people.role team_lead: needs the Founder or the Business Head (docs/04 §7)', 'brands.account_manager_id: names only an Account Manager (docs/04 §1)',
    'invoices.source, sent_by: set by the system (spec @sys)', 'payments.received_on: the date is not in the future', 'The end date is before the start date.']) m),
  array['needs the Founder or the Business Head', 'names only an Account Manager', 'set by the system', 'the date must not be in the future', 'The end date is before the start date.'], 'a guard speaks without its column and its reference');
select is(pg_temp.golive_act(11, 'select private.sign_in_address_problem(''a@kigantoglobal.test'')'), null, 'HR may ask whether an address can sign in');
select is(array(select pg_temp.golive_act(n, 'select private.import_row_there(''brand_contacts'', ''{"name": "Mohan"}'')') from unnest('{1,2,8,13,14}'::int[]) n), '{true,true,false,false,false}', 'whether such a contact is there is answered to the Founder and the Business Head, not to an Account Manager, Finance or the Portal Admin');

-- =====================================================================================================
-- 3. Invoices from before the panel
-- =====================================================================================================
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, imported_on) select pg_temp.g(n), b.id, 'GL-' || n, 'retainer', 'active', '2024-04-01', pg_temp.today() - 60
  from (values (1, 'gl-anvi'), (2, 'gl-anvi-2')) v(n, slug) join public.brands b on b.slug = v.slug;
select is(pg_temp.golive_load(13, 'invoices', '{brand_slug,contract_number,kind,number,period_month,issued_on,due_on,amount_inr,gst_inr,total_inr}', array[
    'gl-anvi|GL-1|tax_invoice|GL/1|2025-05-01|2025-05-02|2025-05-17|100|18|118', 'gl-anvi|GL-1|Tax Invoice|GL/2|2025-06-01|2025-06-02||100|18|118',
    'gl-anvi|GL-1|tax_invoice|GL/3||' || (pg_temp.today() + 5) || '||100|18|118', 'gl-anvi|GL-1|credit_note|GL/4||2025-06-02||100|18|118', 'gl-anvi||pro_forma|||||100||']), 'applied 5', 'invoices of before the panel load');
select is((select string_agg(coalesce(right(i.number, 1), '-') || ' ' || i.status || ' ' || coalesce((i.sent_on = i.issued_on)::text, 'no day') || ' ' || (i.sent_by is not null)::text || ' ' || (i.due_on is not null)::text, ', ' order by i.number)
           from public.invoices i join public.brands b on b.id = i.brand_id where b.slug = 'gl-anvi'),
  '1 sent true true true, 2 sent true true true, 3 not_sent no day false false, 4 not_sent no day false false, - not_sent no day false false', 'one that was issued was sent on that day and has a due day; one of next week, a credit note and one without a day were not');
select is(pg_temp.golive_load(13, 'invoices', '{brand_slug,contract_number,kind,number,amount_inr,gst_inr,total_inr}', array['gl-anvi|GL-2|tax_invoice|GL/7|100|18|118', 'gl-anvi|GL-1|tax_invoice|GL/8|100|18|100', 'gl-anvi||pro_forma||100||']),
  'failed 0: 2 contract_number this contract belongs to another client; check the number and the client | 3 total_inr the total must be the amount plus the GST | 4 - is there already, in the panel or twice in this file: another row has the same in every filled cell',
  'the contract of another client, a total that does not add up and one without a number twice are named');
select is((select string_agg(x.detail, ' ' order by x.detail) from alerts.rule_invoice_unpaid('2026-01-15 10:00+05:30') x join public.invoices i on i.id = x.record_id where i.number = 'GL/1'), 'It was due Sat 17 May 2025. Follow up with the client.',
  'the alert follows it up and names the year when it is another one');
insert into public.invoices (brand_id, contract_id, kind, number, issued_on, amount) select c.brand_id, c.id, 'pro_forma', 'GL/9', '2025-07-01', 100 from public.contracts c where c.id = pg_temp.g(1);
select is((select status::text from public.invoices where number = 'GL/9'), 'not_sent', 'outside a file nothing is sent by itself');

-- =====================================================================================================
-- 4. The first days: nothing is owed before a person opened the panel
-- =====================================================================================================
-- Asha to Naveen of the seed have an account; the lead of a department opened it on Wednesday 6 January, an employee never.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at, first_sign_in_at, auth_user_id)
select pg_temp.g(v.n), v.mail, v.mail, v.role::public.app_role, d.unit_id, d.id, pg_temp.p(2), 'active', '2020-01-01', '2026-01-01', v.signed, v.account
from (values (11, 'gl.studio@kigantoglobal.test', 'team_lead', timestamptz '2026-01-07 09:30+05:30', pg_temp.g(11)), (12, 'gl.never@kigantoglobal.test', 'employee', null, null),
             (13, 'gl.old@kigantoglobal.test', 'employee', null, pg_temp.g(13))) v(n, mail, role, signed, account) join public.departments d on d.code = 'studio';
update public.departments set lead_person_id = pg_temp.g(11), created_at = '2026-01-01' where code = 'studio';
select is(array(select work.in_panel_on(p, d::date) from unnest(array[pg_temp.g(11), pg_temp.g(12), pg_temp.g(13), pg_temp.g(99)]) with ordinality u(p, o), unnest('{2026-01-06,2026-01-07}'::text[]) d order by o, d),
  '{f,t,f,f,t,t,f,f}', 'from the day of the first sign-in; never without an account; an account from before that was kept counts');
create function pg_temp.missing(p_now timestamptz) returns text language sql as $$
  select string_agg(right(x.record_id::text, 2) || ' ' || split_part(x.dedupe_key, ':', 3), ', ' order by x.dedupe_key) from alerts.rule_daily_update_missing(p_now) x where x.record_id in (pg_temp.g(11), pg_temp.g(12)) $$;
select is(pg_temp.missing('2026-01-06 19:15+05:30'), null, 'no daily update is asked for before that');
select is(pg_temp.missing('2026-01-08 19:15+05:30'), '11 2026-01-07, 11 2026-01-08', 'from that day on it is, and never for whoever did not sign in');
insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('daily_update_missing', 'daily_update_missing:' || pg_temp.g(12) || ':2026-01-05', 'person', pg_temp.g(12), pg_temp.g(12), 'low', 'x', 'x', '/updates');
select is(pg_temp.missing('2026-01-08 19:15+05:30'), '11 2026-01-07, 11 2026-01-08', 'an alert of before this rule closes itself');
select is((select count(*) from alerts.rule_weekly_summary_missing('2026-01-12 11:15+05:30') x where x.department_id = (select id from public.departments where code = 'studio')), 0::bigint, 'no summary for the week in which the Team Lead came');
select is((select x.dedupe_key ~ '2026-01-19$' from alerts.rule_weekly_summary_missing('2026-01-19 11:15+05:30') x where x.department_id = (select id from public.departments where code = 'studio')), true, 'the next week has one');
select is((select count(*) from kpi.summaries_due('2026-01-12', '2026-01-12') x where x is not null and exists (select 1 from public.departments d where d.code = 'studio' and x::text ~ d.id::text)), 0::bigint, 'nor does the KPI count it');
insert into public.daily_updates (id, person_id, work_date, is_late, submitted_at, created_at) values (pg_temp.g(15), pg_temp.g(11), '2026-01-08', false, '2026-01-08 18:00+05:30', '2026-01-08 18:00+05:30');
select is((select string_agg((f).num || '/' || (f).den, ' ' order by (f).num) from (select unnest(kpi.delivery_update_facts('2026-01-05', '2026-01-08')) as f) x where (f)::text ~ 'c5300000-0000-4000-8000-00000000001[125]'), '0/1 1/1', 'the KPI counts two days of the lead, not the four of the week, and nobody who has no account');
update public.people set first_sign_in_at = now() - interval '1 day' where id = pg_temp.g(11);
select is(pg_temp.golive_act(1, format('select string_agg(distinct b.status, '' '') from public.daily_update_board(%L, %L) b where b.person_id = %L', pg_temp.today() - 9, pg_temp.today() - 2, pg_temp.g(11))), 'not_due', 'the board says not due for the days before');
select is(pg_temp.golive_act(1, 'select string_agg(distinct w.status, '' '') from public.weekly_summary_board(6) w where w.department_name = ''Studio'''), 'not_due', 'and for the weeks before');
select is(pg_temp.golive_act(1, 'select public.home_section(''{weekly-summaries}'') -> ''tiles'' -> ''weekly-summaries'' -> ''keys''') ~ 'missing.*due.*missing', false, 'the home page asks for none of them');

-- =====================================================================================================
-- 5. Monthly reports of clients from before the panel
-- =====================================================================================================
create function pg_temp.reports(p_now timestamptz) returns text language plpgsql as $$
begin
  perform private.monthly_reports_tick(p_now);
  return (select string_agg(b.slug || ' ' || to_char(r.period_start, 'YYYY-MM'), ', ' order by b.slug, r.period_start) from public.client_reports r join public.brands b on b.id = r.brand_id where b.slug like 'gl-anvi%');
end $$;
update public.brands set client_since = '2024-04-01' where slug like 'gl-anvi%';
update public.contracts set imported_on = case id when pg_temp.g(1) then date '2026-02-15' else date '2026-02-16' end where id in (pg_temp.g(1), pg_temp.g(2));
select is(pg_temp.reports('2026-02-03 06:11+05:30'), null, 'no report for the month before the load');
select is(pg_temp.reports('2026-03-02 06:11+05:30'), 'gl-anvi 2026-02', 'for the month of the load when the contract was there by the 15th');
select is(pg_temp.reports('2026-04-02 06:11+05:30'), 'gl-anvi 2026-02, gl-anvi 2026-03, gl-anvi-2 2026-03', 'and from the next month in any case');
insert into public.contracts (brand_id, number, pricing_model, status, start_on, imported_on) select b.id, 'GL-LATER', 'retainer', 'active', '2026-04-01', '2026-04-28' from public.brands b where b.slug = 'gl-anvi';
select is(pg_temp.reports('2026-05-02 06:11+05:30') ~ 'gl-anvi 2026-04', true, 'a second contract that is loaded later takes no report away');
select * from finish();
rollback;
