-- P5 go-live load: what the import check says about the sheets people really send (20261227030000), and the first days after
-- a company was loaded (20261227031000). The whole chain, from the files to the alerts of the first month, is
-- supabase/tests/imports/golive/rehearsal.mjs. Fictional rows in a rolled-back transaction.
begin;
select plan(108);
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
-- 4. The first days: owed from the day the panel was opened to people, and from the day after HR added somebody
-- =====================================================================================================
-- The company was loaded on Thursday 1 January 2026; whoever loads data signed in before the opening, the first Employee
-- on Wednesday 7 January. 11 leads Studio and loaded data on the 2nd; 12 never signs in; 13 is the first Employee; 16 was
-- added by HR on Friday the 9th; 17 was loaded with the others and joins on Monday the 12th. Monday to Saturday.
update public.settings s set value = v.value::jsonb from (values ('daily_update_cutoff', '"18:30"'), ('daily_update_reminder', '"12:30"')) v(key, value) where s.key = v.key;
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at, first_sign_in_at, auth_user_id)
select pg_temp.g(v.n), v.mail, v.mail, v.role::public.app_role, d.unit_id, d.id, pg_temp.p(2), 'active', v.joined::date, v.added::timestamptz, v.signed, v.account
from (values (11, 'gl.studio@kigantoglobal.test', 'team_lead', '2020-01-01', '2026-01-01', timestamptz '2026-01-02 09:30+05:30', pg_temp.g(11)), (12, 'gl.never@kigantoglobal.test', 'employee', '2020-01-01', '2026-01-01', null, null),
             (13, 'gl.old@kigantoglobal.test', 'employee', '2020-01-01', '2026-01-01', null, null), (16, 'gl.added@kigantoglobal.test', 'employee', '2020-01-01', '2026-01-09 15:00+05:30', null, null),
             (17, 'gl.later@kigantoglobal.test', 'employee', '2026-01-12', '2026-01-01', null, null)) v(n, mail, role, joined, added, signed, account) join public.departments d on d.code = 'studio';
update public.departments set lead_person_id = pg_temp.g(11), created_at = '2026-01-01' where code = 'studio';
set local session_replication_role = replica;
update public.audit_log set at = '2026-01-01' where table_name = 'departments';  -- who led it when a summary was due is asked of the log
set local session_replication_role = origin;
update public.people set auth_user_id = null, first_sign_in_at = null where role = 'employee';
update public.settings set value = '""' where key = 'panel_opened_on';  -- the seed's company opened long ago
update public.people set first_sign_in_at = null where id = pg_temp.g(11);
update public.people set first_sign_in_at = '2026-01-02 09:30+05:30' where id = pg_temp.g(11);
create function pg_temp.missing_now() returns text language sql stable as $$ select count(*)::text from alerts.rule_daily_update_missing(now()) $$;
select is(work.panel_opened_on(), null, 'no Employee signed in, only a Team Lead who loads data: the panel is not open yet');
select is((select count(*) from public.people p where work.in_panel_on(p.id, '2026-01-06')), 0::bigint, 'and nobody owes anything, whoever loads data included');
update public.people set first_sign_in_at = '2026-01-07 09:30+05:30' where id = pg_temp.g(13);
update public.people set auth_user_id = id where id = pg_temp.g(13);
select is(work.panel_opened_on(), '2026-01-07'::date, 'the day the first Employee signed in, not the day a Team Lead did to load data');
select is((select l.after ->> 'value' || ' ' || coalesce(l.actor_id::text, 'by itself') from public.audit_log l where l.table_name = 'settings' and l.after ->> 'key' = 'panel_opened_on' order by l.id desc limit 1), '2026-01-07 by itself', 'written down once, and to the audit log');
-- M-1 of the review of round 2: no role that changes later moves it, in either direction, nor does a later sign-in.
create function pg_temp.owes() returns text language sql stable as $$
  select work.panel_opened_on() || ' ' || (select count(*) from public.people p, generate_series(timestamp '2025-10-01', '2026-01-31', '1 day') d where p.id in (pg_temp.g(11), pg_temp.g(12), pg_temp.g(13), pg_temp.g(17)) and work.in_panel_on(p.id, d::date)) $$;
create temp table owed_before on commit drop as select pg_temp.owes() as v;
update public.people set first_sign_in_at = '2025-11-17 09:30+05:30' where id = pg_temp.p(6);
select is(pg_temp.golive_act(11, format('update public.people set role = ''employee'' where id = %L returning role', pg_temp.p(6))), 'employee', 'HR makes an Employee of the Sales Executive who signed in weeks before to load data');
select is(pg_temp.owes(), (select v from owed_before), 'M-1: the opening stays, and nobody owes a day more');
update public.people set role = 'team_lead' where id = pg_temp.g(13);
select is(pg_temp.owes(), (select v from owed_before), 'M-1: it stays when the only Employee who signed in is promoted, and everybody still owes');
update public.people set role = 'employee' where id = pg_temp.g(13);
update public.people set role = 'sales_exec' where id = pg_temp.p(6);
update public.people set first_sign_in_at = '2026-01-05 09:30+05:30' where id = pg_temp.p(10);
select is(pg_temp.owes(), (select v from owed_before), 'M-1: it stays when another Employee signs in');
-- An Employee who looked in too early: the Founder or the Business Head corrects it, nobody else.
create function pg_temp.open_as(n int, v text) returns text language sql as $$
  select coalesce(pg_temp.golive_act(n, format('update public.settings set value = %L where key = ''panel_opened_on'' returning value #>> ''{}''', to_jsonb(v))), 'nothing changed') $$;
select is(array(select pg_temp.open_as(n, '2026-01-01') from unnest('{3,4,5,6,7,8,9,10,11,12,13,14}'::int[]) n), array_fill('nothing changed'::text, array[12]), 'the other twelve roles cannot move it, HR and the Portal Admin included');
select is(pg_temp.open_as(2, '2026-01-12'), '2026-01-12', 'the Business Head can');
select is(work.panel_opened_on(), '2026-01-12'::date, 'and it counts at once');
select is(pg_temp.open_as(1, '2026-01-07'), '2026-01-07', 'so can the Founder');
select is((select string_agg(right(l.actor_id::text, 2) || ' ' || (l.before ->> 'value') || ' to ' || (l.after ->> 'value'), ', ' order by l.id) from public.audit_log l where l.table_name = 'settings' and l.after ->> 'key' = 'panel_opened_on' and l.actor_id is not null),
  '02 2026-01-07 to 2026-01-12, 01 2026-01-12 to 2026-01-07', 'and the audit log says who did, from what to what');
select is(array(select pg_temp.open_as(1, v) from unnest('{4 January,2026-02-30,2019-12-31}'::text[]) v) || (pg_temp.open_as(1, (pg_temp.today() + 367)::text) like '22023: The value must be a day from 1 Jan 2020 to %')::text,
  array['22023: The value must be a day, such as 2027-01-04.', '22023: The value must be a day, such as 2027-01-04.', '22023: The value must be a day from 1 Jan 2020 to ' || to_char(pg_temp.today() + 366, 'FMDD Mon YYYY') || '.', 'true'], 'only a day, and none of another age');
select is(pg_temp.open_as(1, (pg_temp.today() + 7)::text), (pg_temp.today() + 7)::text, 'go-live day can be entered beforehand');
select is(pg_temp.missing_now(), '0', 'until then nobody owes anything');
update public.people set first_sign_in_at = null where id = pg_temp.p(10);
update public.people set first_sign_in_at = now() where id = pg_temp.p(10);
select is(work.panel_opened_on(), pg_temp.today() + 7, 'and an Employee who signs in before does not move it');
select is(pg_temp.open_as(1, ''), '', 'it can be emptied');
select is(work.panel_opened_on(), null, 'then it is not open, until the next first sign-in of an Employee');
update public.settings set value = '"2026-01-07"' where key = 'panel_opened_on';
select is((select string_agg(right(q.id::text, 2) || ' ' || coalesce((select min(d)::date::text from generate_series(timestamp '2025-12-20', '2026-01-31', '1 day') d where work.in_panel_on(q.id, d::date)), 'never'), ', ' order by q.id)
           from (select pg_temp.g(n) as id from unnest('{11,12,13,16,17,99}'::int[]) n) q),
  '11 2026-01-07, 12 2026-01-07, 13 2026-01-07, 16 2026-01-10, 17 2026-01-12, 99 never', 'from the opening; after it from the day after HR added somebody; not before the joining date; signed in or not');
create function pg_temp.missing(p_now timestamptz) returns text language sql as $$
  select string_agg(right(x.record_id::text, 2) || ' ' || split_part(x.dedupe_key, ':', 3), ', ' order by x.dedupe_key) from alerts.rule_daily_update_missing(p_now) x where x.record_id in (pg_temp.g(11), pg_temp.g(12), pg_temp.g(16), pg_temp.g(17)) $$;
select is(pg_temp.missing('2026-01-06 18:45+05:30'), null, 'no daily update is asked for before the opening');
select is(pg_temp.missing('2026-01-07 18:29+05:30'), null, 'on the opening day nor before 18:30');
select is(pg_temp.missing('2026-01-07 18:31+05:30'), '11 2026-01-07, 12 2026-01-07', 'then it is, also from whoever never signed in, and only for that day');
insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('daily_update_missing', 'daily_update_missing:' || pg_temp.g(12) || ':2026-01-05', 'person', pg_temp.g(12), pg_temp.g(12), 'low', 'x', 'x', '/updates');
select is(pg_temp.missing('2026-01-08 18:45+05:30'), '11 2026-01-07, 11 2026-01-08, 12 2026-01-07, 12 2026-01-08', 'an alert for a day before the opening closes itself');
select is(pg_temp.missing('2026-01-12 18:45+05:30'), (select string_agg(n || ' 2026-01-' || d, ', ' order by n, d) from (values (11, '{07,08,09,10,12}'::text[]), (12, '{07,08,09,10,12}'), (16, '{10,12}'), (17, '{12}')) v(n, days), unnest(days) d),
  'who was added on Friday owes from Saturday, who joins on Monday from Monday, nobody on Sunday');
-- The reminder: in the bell for who has an account, by email to who never signed in. Not on the day somebody was added.
select is(private.send_update_reminders('2026-01-06 12:30+05:30'), 0, 'no reminder before the opening');
select is(private.send_update_reminders('2026-01-09 12:29+05:30'), 0, 'none before 12:30');
select is(private.send_update_reminders('2026-01-09 12:30+05:30'), 3, 'at 12:30 to the three who owe one, not to who is added that day or joins later');
update public.notifications set created_at = '2026-01-09 12:30+05:30' where kind = 'daily_update_reminder' and link_query = 'view=mine&date=2026-01-09';
select is((select string_agg(concat_ws(' ', right(n.recipient_id::text, 2), x.o_action, x.o_detail), ', ' order by n.recipient_id) from public.notifications n, delivery.plan(n, 'email', '2026-01-09 12:31+05:30') x
           where n.kind = 'daily_update_reminder' and n.link_query = 'view=mine&date=2026-01-09'), '11 skip off, 12 send, 13 skip off', 'by email only to who never signed in');
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, created_at) values (pg_temp.g(12), 'task_due_soon', 'owner', 'x', '/tasks', 'low', '2026-01-09 12:30+05:30');
select is((select concat_ws(' ', x.o_action, x.o_detail) from public.notifications n, delivery.plan(n, 'email', '2026-01-09 12:31+05:30') x where n.recipient_id = pg_temp.g(12) and n.kind = 'task_due_soon'), 'skip off', 'and nothing else that has no email');
do $$ begin perform private.send_update_reminders((d::date + time '12:30') at time zone 'Asia/Kolkata') from generate_series(timestamp '2026-01-01', '2026-01-24', '1 day') d; end $$;
select is((select string_agg(x.who || ' ' || x.days, ', ' order by x.who) from (
             select right(n.recipient_id::text, 2) as who, case when right(n.recipient_id::text, 2) = '13' then count(*)::text else string_agg(right(n.link_query, 2), ' ' order by n.link_query) end as days
             from public.notifications n where n.kind = 'daily_update_reminder' and n.recipient_id in (pg_temp.g(12), pg_temp.g(13), pg_temp.g(16), pg_temp.g(17)) group by 1, n.recipient_id) x),
  '12 07 08 09 10 12, 13 16, 16 10 12 13 14 15, 17 12 13 14 15 16', 'who never signed in is reminded on the first five working days from when they owe one, who has an account every day');
select is(array(select distinct right(x.record_id::text, 2) from alerts.rule_daily_update_missing('2026-01-24 18:45+05:30') x where x.record_id in (pg_temp.g(12), pg_temp.g(16)) and x.dedupe_key like '%2026-01-24' order by 1), '{12,16}', 'their update still counts as missing after that');
-- A Team Lead's weekly summary.
create function pg_temp.studio_due(p_now timestamptz) returns text language sql as $$
  select string_agg(split_part(x.dedupe_key, ':', 3), ', ') from alerts.rule_weekly_summary_missing(p_now) x where x.department_id = (select id from public.departments where code = 'studio') $$;
select is(pg_temp.studio_due('2026-01-12 11:15+05:30'), null, 'no summary for the week in which the panel was opened');
select is(pg_temp.studio_due('2026-01-19 11:15+05:30'), '2026-01-19', 'the first full week has one');
update public.people set first_sign_in_at = null, auth_user_id = null where id = pg_temp.g(11);
select is(pg_temp.studio_due('2026-01-19 11:15+05:30'), '2026-01-19', 'also when the Team Lead never signed in');
update public.people set created_at = '2026-01-13 10:00+05:30' where id = pg_temp.g(11);
select is(pg_temp.studio_due('2026-01-19 11:15+05:30'), null, 'a Team Lead added on Tuesday the 13th owes none for that week');
select is(pg_temp.studio_due('2026-01-26 11:15+05:30'), '2026-01-26', 'and one for the week after');
update public.people set created_at = '2026-01-01', first_sign_in_at = '2026-01-02 09:30+05:30', auth_user_id = id where id = pg_temp.g(11);
select is((select count(*) from kpi.summaries_due('2026-01-12', '2026-01-12') x where x is not null and exists (select 1 from public.departments d where d.code = 'studio' and x::text ~ d.id::text)), 0::bigint, 'nor does the KPI count the week of the opening');
insert into public.daily_updates (id, person_id, work_date, is_late, submitted_at, created_at) values (pg_temp.g(15), pg_temp.g(11), '2026-01-08', false, '2026-01-08 18:00+05:30', '2026-01-08 18:00+05:30');
select is((select string_agg((f).num || '/' || (f).den, ' ' order by (f).num) from (select unnest(kpi.delivery_update_facts('2026-01-05', '2026-01-08')) as f) x where (f)::text ~ 'c5300000-0000-4000-8000-00000000001[125]'), '0/1 0/1 0/1 1/1',
  'the KPI counts the two days from the opening, for the lead and for who never signed in, not the four of the week');
-- The pages, on the day after an opening.
update public.settings set value = to_jsonb((pg_temp.today() - 1)::text) where key = 'panel_opened_on';
select is(pg_temp.golive_act(1, format('select string_agg(distinct b.status, '' '') from public.daily_update_board(%L, %L) b where b.person_id in (%L, %L)', pg_temp.today() - 9, pg_temp.today() - 2, pg_temp.g(11), pg_temp.g(12))), 'not_due', 'the board says not due for the days before');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) select b.id, pg_temp.g(12), 'executor', pg_temp.today() - 9 from public.brands b where b.slug = 'gl-anvi';
select is(pg_temp.golive_act(1, format('select string_agg(distinct w.status, '' '') from public.brand_work_lines((select id from public.brands where slug = ''gl-anvi''), %L, %L) w where w.person_id = %L', pg_temp.today() - 9, pg_temp.today() - 2, pg_temp.g(12))), 'not_due', 'so does the work on a brand');
select is(pg_temp.golive_act(1, 'select string_agg(distinct w.status, '' '') from public.weekly_summary_board(6) w where w.department_name = ''Studio'''), 'not_due', 'and for the weeks before');
select is(pg_temp.golive_act(1, 'select public.home_section(''{weekly-summaries}'') -> ''tiles'' -> ''weekly-summaries'' -> ''keys''') ~ 'missing.*due.*missing', false, 'the home page asks for none of them');
update public.settings set value = to_jsonb((pg_temp.today() - 9)::text) where key = 'panel_opened_on';
select is(pg_temp.golive_act(1, format('select string_agg(distinct b.status, '' '') from public.daily_update_board(%L, %L) b where b.person_id = %L and b.status not in (''off'', ''leave'')', pg_temp.today() - 9, pg_temp.today() - 2, pg_temp.g(12))), 'missing', 'and missing from the opening on for who never signed in');
update public.people set auth_user_id = id where id = pg_temp.p(10);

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
-- =====================================================================================================
-- 6. Round 2 of the review
-- =====================================================================================================
-- G-1: a contract typed in the panel says that the client was here, whatever is loaded later.
insert into public.brands (slug, name, account_manager_id, status, client_since) values ('gl-typed', 'Typed', pg_temp.p(8), 'active', '2024-04-01'), ('gl-typed-2', 'Typed Two', pg_temp.p(8), 'active', '2024-04-01');
insert into public.contracts (brand_id, number, pricing_model, status, start_on, imported_on)
select b.id, v.number, 'retainer', 'active', '2025-01-01', v.loaded from (values ('gl-typed', 'GL-T1', null::date), ('gl-typed', 'GL-T2', '2026-04-20'), ('gl-typed-2', 'GL-T3', '2026-02-20'), ('gl-typed-2', 'GL-T4', null)) v(slug, number, loaded)
  join public.brands b on b.slug = v.slug;
create function pg_temp.months(p_slug text) returns text language plpgsql as $$
begin
  perform private.monthly_reports_tick(d::timestamptz) from unnest('{2026-03-02 06:11+05:30,2026-04-02 06:11+05:30,2026-05-02 06:11+05:30,2026-06-02 06:11+05:30}'::text[]) d;
  return (select string_agg(to_char(r.period_start, 'YYYY-MM'), ' ' order by r.period_start) from public.client_reports r join public.brands b on b.id = r.brand_id where b.slug = p_slug);
end $$;
select is(pg_temp.months('gl-typed'), '2026-02 2026-03 2026-04 2026-05', 'G-1: a contract loaded on 20 April takes no report from a client with a typed one');
select is(pg_temp.months('gl-typed-2'), '2026-02 2026-03 2026-04 2026-05', 'G-1: nor in the go-live month, when one was typed and one loaded on the 20th');

-- G-2: what is compared is what was stored. Each file is checked, loaded and sent again.
create function pg_temp.twice(n int, sheet text, headers text[], rows text[], again text[] default null) returns text language sql as $$
  select split_part(pg_temp.golive_load(n, sheet, headers, rows), ':', 1) || ', then ' || regexp_replace(pg_temp.golive_load(n, sheet, headers, coalesce(again, rows)), '- - This same file was loaded on [-0-9]+ already\. \| ', '') $$;
select is(pg_temp.twice(2, 'brand_members', '{brand_slug,person_work_email,role_on_brand,department_code,from_date,to_date}',
    array['gl-anvi|gauri.test@kigantoglobal.test|observer||2025-01-01|2025-06-30', 'gl-anvi|gauri.test@kigantoglobal.test|executor|social_media|2025-01-01|2025-06-30']),
  'applied 2, then failed 0: 2 - is there already, in the panel or twice in this file: another row has the same in every filled cell | 3 - is there already, in the panel or twice in this file: another row has the same in every filled cell',
  'G-2: a past member, with and without a department');
select is(pg_temp.twice(2, 'delegations', '{from_person_work_email,to_person_work_email,starts_on,ends_on,covers}',
    array[format('harish.test@kigantoglobal.test|esha.test@kigantoglobal.test|%s|%s|remarks;approvals', pg_temp.today() + 1, pg_temp.today() + 5)],
    array[format('harish.test@kigantoglobal.test|esha.test@kigantoglobal.test|%s|%s|approvals;remarks', pg_temp.today() + 1, pg_temp.today() + 5)]) ~ '^applied 1, then failed 0: 2 - is there already', true, 'G-2: a cover, in whichever order its parts stand');
select is(pg_temp.twice(13, 'invoices', '{brand_slug,contract_number,kind,period_month,amount_inr}', array['gl-anvi|GL-1|pro_forma|2025-03-17|500'], array['gl-anvi|GL-1|pro_forma|2025-03-01|500']) ~ '^applied 1, then failed 0: 2 - is there already', true,
  'G-2: an invoice without a number, whichever day of its month the file has');
create temp table twice_all (o int, sheet text, headers text, line text, first text, again text) on commit drop;
insert into twice_all (o, sheet, headers, line) values
  (1, 'business_units', 'code,name', 'gl_unit|Unit'), (2, 'departments', 'unit_code,code,name', 'gl_unit|gl_dept|Dept'), (3, 'allowed_email_domains', 'domain', 'gl.kigantoglobal.test'),
  (4, 'holidays', 'day,name', '{later}|Day off'), (5, 'sectors', 'code,name', 'gl_sector|Sector'), (6, 'studio_categories', 'code,name', 'gl_cat|Cat'),
  (7, 'people', 'work_email,full_name,role,unit_code,manager_work_email,employment_status', 'gl.twice@kigantoglobal.test|Twice|employee|agency|bharat.test@kigantoglobal.test|active'),
  (8, 'people_private', 'person_work_email,personal_phone', 'gl.twice@kigantoglobal.test|+91 90000 00009'), (9, 'people_costs', 'person_work_email,monthly_cost_inr,effective_from', 'gl.twice@kigantoglobal.test|1000|2026-04-01'),
  (10, 'delegations', 'from_person_work_email,to_person_work_email,starts_on,ends_on,covers', 'esha.test@kigantoglobal.test|harish.test@kigantoglobal.test|{later}|{later}|'),
  (11, 'services', 'unit_code,department_code,code,name', 'agency|seo|gl_service|Service'), (12, 'brands', 'slug,name,account_manager_work_email', 'gl-twice|Twice|harish.test@kigantoglobal.test'),
  (13, 'brand_contacts', 'brand_slug,name,email', 'gl-twice|Anu|Anu@Twice.example'), (14, 'brand_members', 'brand_slug,person_work_email,role_on_brand,department_code', 'gl-twice|gauri.test@kigantoglobal.test|observer|seo'),
  (15, 'brand_links', 'brand_slug,kind,label,url', 'gl-twice|website||https://twice.example'), (16, 'contracts', 'brand_slug,number,pricing_model,status,start_on', 'gl-twice|GL-TW|retainer|active|2024-04-01'),
  (17, 'contract_services', 'contract_number,service_code,monthly_fee_inr', 'GL-TW|seo_ai_search|1000'), (18, 'sows', 'contract_number,start_on,signed_on', 'GL-TW|2024-04-01|2024-03-01'),
  (19, 'sow_items', 'sow_contract_number,service_code,deliverable,quantity_per_month', 'GL-TW|seo_ai_search|Blog posts|4'),
  (20, 'opportunities', 'company_name,contact_name,contact_phone,source,services_interested', 'Twice Deal|Anu|+91 90000 00008|Referral|seo_ai_search;social_media'),
  (21, 'calls', 'opportunity_code,kind,scheduled_at', '{deal}|sales_call|{later} 11:00'), (22, 'growth_plans', 'opportunity_code,presented_on,summary', '{deal}||Plan'),
  (23, 'proposals', 'opportunity_code,value_inr,term_months', '{deal}|1000|3'), (24, 'invoices', 'brand_slug,contract_number,kind,period_month,amount_inr', 'gl-twice|GL-TW|tax_invoice|2025-03-17|500'),
  (26, 'projects', 'brand_slug,unit_code,department_code,name,kind,owner_work_email', 'gl-twice|agency|seo|Twice|seo|bharat.test@kigantoglobal.test'), (27, 'milestones', 'project_code,name,due_on', '{project}|First|{later}'),
  (28, 'tasks', 'title,description,department_code,assignee_work_email,priority,due_at', 'Twice||social_media|gauri.test@kigantoglobal.test|High|{later} 18:00'),
  (29, 'task_templates', 'name,department_code,items', 'Twice|seo|[{"title": "One"}]'), (30, 'ad_accounts', 'brand_slug,platform,external_id', 'gl-twice|Meta|5300000001'),
  (31, 'social_accounts', 'brand_slug,platform,handle', 'gl-twice|instagram|@Twice.Example'), (32, 'seo_sites', 'brand_slug,domain', 'gl-twice|twice.example'), (33, 'seo_keywords', 'site_id,keyword', '{site}|best twice'),
  (34, 'creators', 'name,handle,platform,sector_code', 'Twice|@Twice.Creator|instagram|food'), (35, 'studio_items', 'brand_slug,category_code,type,title,owner_work_email,due_on', 'gl-twice|gl_cat|shoot|Twice|jai.test@kigantoglobal.test|{later}'),
  (36, 'competitors', 'brand_slug,name', 'gl-twice|Rival'), (37, 'kpi_targets', 'kpi_code,scope_type,period_type,target_value,effective_from', 'FND-07|company|week|90|{first}'),
  (38, 'requisitions', 'department_code,role_title,skills,urgency,reason', 'seo|Analyst|sql;seo|High|Growth'), (39, 'qc_templates', 'name,applies_to,items', '{qc}'),
  (40, 'client_issues', 'brand_slug,raised_on,channel,summary,severity,owner_work_email', 'gl-twice|{yesterday} 09:00|Email|Late|High|harish.test@kigantoglobal.test'),
  (41, 'content_items', 'brand_slug,format,title,planned_publish_at,owner_work_email', 'gl-twice|post|Twice|{later} 10:00|jai.test@kigantoglobal.test');
do $$
declare
  r record;
  v text;
  n int;
begin
  for r in select * from pg_temp.twice_all order by o loop
    n := case when r.sheet = 'people_private' then 11 else 1 end;
    v := replace(replace(replace(replace(r.line, '{later}', (pg_temp.today() + 20)::text), '{yesterday}', (pg_temp.today() - 1)::text), '{first}', date_trunc('week', pg_temp.today() + 7)::date::text), '{qc}', 'Twice|ad_creative|[{"code": "one", "question": "Is it right?", "required": true}]');
    v := replace(v, '{deal}', coalesce((select o.code from public.opportunities o where o.company_name = 'Twice Deal' limit 1), 'none'));
    v := replace(v, '{project}', coalesce((select p.code from public.projects p where p.name = 'Twice' limit 1), 'none'));
    v := replace(v, '{site}', coalesce((select s.id::text from public.seo_sites s where s.domain = 'twice.example' limit 1), 'none'));
    update pg_temp.twice_all set first = pg_temp.golive_load(n, r.sheet, string_to_array(r.headers, ','), array[v]) where o = r.o;
    update pg_temp.twice_all set again = pg_temp.golive_load(n, r.sheet, string_to_array(r.headers, ','), array[v]) where o = r.o;
  end loop;
end $$;
select is(array(select t.sheet || ': ' || t.first || ' / ' || t.again from twice_all t where t.first !~ '^applied 1($|:)' or t.again !~ '^failed 0' order by t.o), '{}', 'G-2: every sheet, loaded and sent again: no row of it comes in twice');
select is(array(select s from unnest(public.import_sheets()) s where s not in (select t.sheet from twice_all t) order by 1), '{payments}', 'and none is left out but payments, which ask instead of refusing');
select is(array(select t.sheet from twice_all t where t.again !~ 'already' order by 1), '{}', 'each says that it was loaded before');

-- G-3: only the errors there are.
select is(array(select pg_temp.cell('number', 'text', v) from unnest('{#1042,#A12/25,#998877,#DIWALI,#OOTD,#SALE!}'::text[]) v), '{#1042,#A12/25,#998877,#DIWALI,#OOTD,#SALE!}', 'G-3: a number or a hashtag that begins with # is taken');
select is(array(select distinct pg_temp.cell('number', 'text', v) from unnest('{#N/A,#REF!,#NAME?,#VALUE!,#DIV/0!,#NUM!,#NULL!,#SPILL!,#CALC!,#ERROR!,#ref!}'::text[]) v), array['leave the cell empty when there is nothing to fill in'], 'and each error of a spreadsheet is refused');

-- G-4: rows that only look alike.
select is(pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name,phone}', array['gl-anvi-2|Ravi|+91 90000 00003']) || ' then ' || pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name}', array['gl-anvi-2|Ravi']),
  'applied 1 then applied 1: - - gl-anvi-2: a contact has the same name as another one of this client. If it is one person, correct the one that is there and take the row out of the file.',
  'G-4: a contact with only a name, when another one of that name has a number: taken, and said');
update public.brand_contacts set archived_at = now() where name = 'Ravi' and phone is not null;
select is(pg_temp.golive_load(2, 'brand_contacts', '{brand_slug,name,phone}', array['gl-anvi-2|Ravi|+91 90000 00003 ']), 'applied 1: - - gl-anvi-2: a contact has the same name as another one of this client. If it is one person, correct the one that is there and take the row out of the file.', 'an archived contact is not there');
select is(pg_temp.golive_load(2, 'opportunities', '{company_name,source}', array['Lost One|website']), 'applied 1', 'a deal');
alter table public.opportunities disable trigger user;
update public.opportunities set stage = 'lost' where company_name = 'Lost One';
alter table public.opportunities enable trigger user;
select is(pg_temp.golive_load(2, 'opportunities', '{company_name,source,city}', array['Lost One|website|']), 'applied 1', 'that was lost is not there either');
select is(pg_temp.golive_load(2, 'brand_members', '{brand_slug,person_work_email,role_on_brand,from_date,to_date}', array['gl-anvi-2|chitra.test@kigantoglobal.test|observer|2026-01-01|', 'gl-anvi-2|chitra.test@kigantoglobal.test|observer|2025-01-01|2025-03-31']),
  'applied 2', 'nor is the earlier time of somebody who is on the brand now');

-- G-5: two sheets that nobody could load.
select is((select string_agg(right(t.assigned_by::text, 2) || ' ' || t.status, ',') from public.tasks t where t.title = 'Twice') || '; ' || (select string_agg(right(q.requested_by::text, 2) || ' ' || q.status, ',') from public.requisitions q where q.role_title = 'Analyst'),
  '01 assigned; 01 draft', 'G-5: the uploader is who gives the task and who asks for the hire');
select is(pg_temp.golive_act(n, format('select public.import_start(%L, ''x.csv'') ->> ''reason''', s)), 'sheet_not_allowed', 'and nobody else may send ' || s || ': ' || n) from unnest('{4,8,9,10}'::int[]) n, unnest('{tasks,requisitions}'::text[]) s;
select is(array[pg_temp.golive_load(14, 'tasks', '{title,department_code,assignee_work_email,due_at}', array['Not mine|social_media|gauri.test@kigantoglobal.test|' || pg_temp.today() + 9 || ' 18:00']),
                pg_temp.golive_load(14, 'requisitions', '{department_code,role_title}', array['seo|Not mine'])],
  array['failed 0: 2 - this role does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers, Team Leads and employees do', 'failed 0: 2 - you may not add this row: it is outside what your role may write'], 'the Portal Admin, who may send every sheet, still adds neither');

-- G-6: the hash of a file is read by nobody who is signed in.
select is(array(select distinct pg_temp.golive_act(n, 'select count(file_sha256) from public.imports') from unnest('{1,2,11,14}'::int[]) n), array['42501: permission denied for table imports'], 'G-6: not in the imports');
select is((select count(*) from public.audit_log a where a.table_name = 'imports' and coalesce(a.after ->> 'file_sha256', '[masked]') !~ '^\[masked'), 0::bigint, 'nor in the audit log');
select is(array(select a.attname::text from pg_attribute a where a.attrelid = 'public.imports'::regclass and a.attnum > 0 and not a.attisdropped and not has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')), '{file_sha256}', 'every other column is read as before');
select is(pg_temp.golive_act(14, format('select private.import_seen_before(null, ''people_private'', %L)::text', (select i.file_sha256 from public.imports i where i.sheet = 'people_private' and i.status = 'applied' limit 1)))
  || pg_temp.golive_act(1, format('select private.import_seen_before(null, ''people_private'', %L)::text', (select i.file_sha256 from public.imports i where i.sheet = 'people_private' and i.status = 'applied' limit 1))), '[][]', 'whoever guesses a file of private details is told nothing');

-- G-7: a Team Lead who is replaced. The former one missed the weeks, and the audit log knows who led then.
update public.settings set value = '"2020-01-01"' where key = 'panel_opened_on';  -- the panel is open since then
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at, first_sign_in_at)
select pg_temp.g(14), 'gl.newlead@kigantoglobal.test', 'New Lead', 'team_lead', d.unit_id, d.id, pg_temp.p(2), 'active', '2020-01-01', now() - interval '1 day', now() - interval '1 day' from public.departments d where d.code = 'studio';
create function pg_temp.kpi_studio() returns text language sql as $$
  select string_agg(right(x.t[2], 2) || '/' || x.t[3], ' ') from (select string_to_array(btrim(s::text, '()'), ',') as t from public.departments d, kpi.summaries_due(pg_temp.today() - 40, pg_temp.today() - 8) s where d.code = 'studio') x where x.t[1] = (select id::text from public.departments where code = 'studio') $$;
create function pg_temp.board() returns text language sql as $$
  select pg_temp.golive_act(1, 'select string_agg(w.status, '' '' order by w.week_start) from public.weekly_summary_board(6) w where w.department_name = ''Studio'' and w.due_at < now() - interval ''7 days''') $$;
set local session_replication_role = replica;
update public.audit_log set at = '2026-01-01' where table_name = 'departments';  -- the former one led since then
set local session_replication_role = origin;
create temp table lead_before on commit drop as select pg_temp.board() as board, pg_temp.kpi_studio() as kpi;
select is((select board ~ '^missing( missing)+$' from lead_before), true, 'G-7: the weeks a Team Lead missed');
update public.departments set lead_person_id = pg_temp.g(14) where code = 'studio';
select is(pg_temp.board(), (select board from lead_before), 'stay missing when somebody else leads who has just come');
select is(pg_temp.kpi_studio(), (select kpi from lead_before), 'and the KPI counts them for the former one, as before');
select is(work.lead_on((select id from public.departments where code = 'studio'), now() - interval '7 days'), pg_temp.g(11), 'who led then');

-- S-1: whoever applies a sheet holds it until the end, so a second person's file sees what the first one wrote.
select is(array(select x.sheet from (values ('people_private'), ('no_such_sheet')) x (sheet) where exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.granted
  and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('kiganto.import_apply:' || x.sheet, 0))), '{people_private}', 'S-1: a sheet that is applied is held until the end');
select * from finish();
rollback;
