-- P2-T09: lead intake and routing (20261226130000_06_lead_intake).
--   1  keys: the same email, phone or company written in another way
--   2  the website's deliveries: one lead each, limits, nothing said about other leads
--   3  Meta's lead ids and the fetched leads
--   4  possible duplicates: who learns what (14 roles)
--   5  marking a duplicate; owner; disqualifying
--   6  the two clocks, and the prospect's own text (14 roles)
--   7  who may call what; deal_stuck
-- Fictional rows only, in a rolled-back transaction.
begin;
select plan(87);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, w, ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
from unnest(array['founder', 'bh', 'dmh', 'oh', 'hos', 'exec', 'ops', 'am', 'tl', 'emp', 'hr', 'talent', 'fin', 'admin'])
     with ordinality u(w, n);
create function pg_temp.id(w text) returns uuid language sql stable as $$ select id from pg_temp.users where who = w $$;
-- One statement as that person: 'ok <rows>', or 'SQLSTATE detail'; undone when p_undo.
create function pg_temp.act(w text, q text, p_undo boolean default false) returns text language plpgsql as $$
declare
  n bigint;
  res text;
  d text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(w), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'ok ' || n;
    if p_undo then raise exception using errcode = 'XT003'; end if;
  exception
    when sqlstate 'XT003' then null;
    when others then
      get stacked diagnostics d = pg_exception_detail;
      res := btrim(sqlstate || ' ' || case when d ~ '^[a-z_]+$' then d else '' end);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(w text, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(w), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The people who get anything but p_none, with what they get: 'bh ok 1 | ops ok 1'.
create function pg_temp.who_acts(q text, p_none text[]) returns text language sql as $$
  select coalesce(string_agg(who || ' ' || r, ' | ' order by n), 'nobody')
  from (select n, who, pg_temp.act(who, q, true) as r from pg_temp.users) x where r <> all (p_none);
$$;
create function pg_temp.who_reads(q text) returns text language sql as $$
  select coalesce(string_agg(who || ' ' || r, ' | ' order by n), 'nobody')
  from (select n, who, pg_temp.val(who, q) as r from pg_temp.users) x where r is not null and r <> '0';
$$;
create function pg_temp.opp(p_company text) returns uuid language sql stable as $$
  select id from public.opportunities where company_name = p_company order by created_at desc limit 1 $$;
create function pg_temp.dl(n int) returns uuid language sql immutable as $$
  select ('5f0c6a1e-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- ---- 1. Keys ---------------------------------------------------------------------------------------------
select is(array(select distinct private.lead_phone_key(p) from unnest(array['+91 98765 43210', '09876543210', '98765-43210',
    '0091 (0) 98765 43210', '919876543210', '+91-98765-43210', '(+91) 9876 543 210', ' 9876543210 ']) p), array['9876543210'],
  'phone: an Indian number written in eight ways is one number');
select is(private.lead_phone_key('9198765432'), '9198765432', 'phone: a ten digit number that starts with 91 keeps all ten');
select is(private.lead_phone_key('+1 415 555 0100'), '14155550100', 'phone: another country keeps its code');
select is(array[private.lead_phone_key('ext 12'), private.lead_phone_key(''), private.lead_phone_key(null)], array[null, null, null]::text[],
  'phone: no number, no key');
select is(array(select distinct private.lead_company_key(c) from unnest(array['Demo Foods Pvt. Ltd.', 'M/s Demo-Foods (P) Ltd',
    'DEMO FOODS PRIVATE LIMITED', 'demo foods llp', 'Demo  Foods']) c), array['demofoods'], 'company: Pvt Ltd, LLP, M/s, case and punctuation do not count');
select is(private.lead_company_key('Salt & Pepper Co.'), private.lead_company_key('Salt and Pepper'), 'company: & is and');
select ok(private.lead_company_key('S P Limited') <> private.lead_company_key('S Ltd'), 'company: a lone P is part of the name (L-4)');
select is(private.lead_company_key('Dr Rao & Co.'), private.lead_company_key('Dr Rao'), 'company: & Co. does not count (L-4)');
select is(array[private.lead_company_key('Company'), private.lead_company_key('Limited Edition'), private.lead_company_key(' - ')],
  array['company', 'limitededition', null], 'company: a name is never emptied, and no letters give no key');
select is(private.lead_email_key(' Riya@Demo-Foods.TEST '), 'riya@demo-foods.test', 'email: case and spaces do not count');

-- ---- 2. The website ----------------------------------------------------------------------------------------
create temp table form (lead jsonb) on commit drop;
insert into form values ('{"company_name": "Demo Foods Pvt Ltd", "contact_name": "Riya Sample", "email": "riya@demo-foods.test",
  "phone": "+91 98765 43210", "city": "Kochi", "source_detail": "/contact", "message": "Call me on 98765 43210",
  "services": ["social_media", "no_such_service"]}');
grant select on form to service_role;
set local role service_role;
select is(public.receive_website_lead(pg_temp.dl(1), 'hash-1', (select lead from form)), 'created', 'website: a new delivery makes a lead');
select is(public.receive_website_lead(pg_temp.dl(1), 'hash-1', (select lead from form)), 'repeat', 'website: the same delivery again does not');
select is(public.receive_website_lead(pg_temp.dl(1), 'hash-2', (select lead from form)), 'reused', 'website: its id with another body is refused');
select is(public.receive_website_lead(pg_temp.dl(2), 'hash-3', (select lead from form)), 'created',
  'website: a lead like one that exists gets the same answer, so the answer tells nothing');
reset role;
select is((select count(*)::int from public.opportunities where company_name = 'Demo Foods Pvt Ltd'), 2, 'website: two deliveries, two leads: nothing is merged or dropped');
select is((select row(o.stage, o.source, o.owner_id, o.contact_email, o.contact_phone, o.city, o.source_detail, o.services_interested, o.created_by)::text
           from public.opportunities o join private.lead_deliveries d on d.opportunity_id = o.id where d.delivery_id = pg_temp.dl(1)::text),
  '(lead,website,,riya@demo-foods.test,"+91 98765 43210",Kochi,/contact,{social_media},)',
  'website: an unassigned lead with its details; a service nobody knows is left out');
select matches((select code from public.opportunities where id = pg_temp.opp('Demo Foods Pvt Ltd')), '^OPP-[0-9]{4,}$', 'website: the database gives the code');
select is((select count(*)::int from public.opportunity_stage_history h where h.opportunity_id = pg_temp.opp('Demo Foods Pvt Ltd')), 1, 'website: its first history row');
select is((select count(*)::int from public.audit_log a where a.after::text like '%Call me on%' or a.after::text like '%98765%'), 0,
  'website: neither the prospect''s text nor the phone number is in the audit log');
select is((select count(*)::int from public.notifications n where n.title like '%Demo Foods%' or n.body like '%Demo Foods%'), 0,
  'website: no notification carries the lead''s text');
set local role service_role;
select is((select string_agg(distinct public.receive_website_lead(pg_temp.dl(n), 'h', '{"company_name": "T209 Flood", "email": "f@flood.test"}'), ',')
           from generate_series(3, 30) n), 'created', 'website: 30 in ten minutes are taken');
select is(public.receive_website_lead(pg_temp.dl(31), 'h', '{"company_name": "T209 Flood"}'), 'limited', 'website: the 31st waits');
select is(public.receive_website_lead(pg_temp.dl(2), 'hash-3', (select lead from form)), 'repeat', 'website: a repeated delivery is still answered');
select is(public.receive_meta_leads('[]'), 'ok', 'the limit counts for one source, not for the others');
reset role;
select is((select count(*)::int from public.opportunities where company_name = 'T209 Flood'), 28, 'website: a lead that waits is not stored');
update private.lead_rate set window_start = window_start - interval '10 minutes' where source = 'website';
set local role service_role;
select is(public.receive_website_lead(pg_temp.dl(31), 'h', jsonb_build_object('company_name', repeat('x', 500), 'message', repeat('y', 9000))), 'created',
  'website: after ten minutes it is taken');
reset role;
select is((select row(length(o.company_name), length(d.enquiry))::text from private.lead_deliveries d join public.opportunities o on o.id = d.opportunity_id
           where d.delivery_id = pg_temp.dl(31)::text), '(200,4000)', 'the database cuts what is too long, whatever the function sent');

-- ---- 3. Meta ------------------------------------------------------------------------------------------------
set local role service_role;
select is(public.receive_meta_leads('[{"lead_id": "700", "form_id": "900"}, {"lead_id": "700"}, {"lead_id": "701"}]')
          || public.receive_meta_leads('[{"lead_id": "700", "form_id": "900"}]'), 'okok', 'Meta: ids are kept');
select is(array(select public.meta_leads_to_fetch()), array['700', '701'], 'Meta: each id once, and both wait to be fetched');
reset role;
select is((select count(*)::int from public.opportunities where source = 'meta_ads' and created_at = now()), 0, 'Meta: an id alone makes no lead');
select is(pg_temp.who_reads('select waiting from public.meta_leads_waiting()'), 'founder 2 | bh 2 | hos 2 | ops 2',
  'Meta: only those who route or oversee leads learn how many wait');
set local role service_role;
select lives_ok($q$ select public.store_meta_lead('700', '{"contact_name": "Kabir Sample", "phone": "9876543210", "message": "Ads please"}', null, false),
                           public.store_meta_lead('700', '{"contact_name": "Kabir Sample"}', null, false),
                           public.store_meta_lead('701', null, 'http_400', true), public.store_meta_lead('701', null, 'http_500', false),
                           public.store_meta_lead('no such id', '{}', null, false),
                           public.receive_meta_leads('[{"lead_id": "702"}]') $q$, 'Meta: results are stored');
select is(array(select public.meta_leads_to_fetch()), array['702', '701'], 'Meta: a lead that failed waits behind one that was never tried (M-1)');
reset role;
select is((select string_agg(company_name || ' ' || source, ',') from public.opportunities where contact_name = 'Kabir Sample' and created_at = now()),
  'Company not given (Kabir Sample) meta_ads', 'Meta: a lead fetched twice is one deal; without a company it says so');
select is((select row(tries, error, opportunity_id)::text from private.lead_deliveries where delivery_id = '701'), '(1,http_500,)',
  'Meta: a refusal uses up a try, an outage does not');
create function pg_temp.meta() returns text language sql immutable as $$ select 'select waiting || '' '' || lost from public.meta_leads_waiting()' $$;
update private.lead_deliveries set tries = 10 where delivery_id = '701';
select is(array(select public.meta_leads_to_fetch()), array['702'], 'Meta: after ten refusals it is not asked for again');
select is(pg_temp.val('ops', pg_temp.meta()), '1 1', 'Meta: and Sales Ops sees one that waits and one that is lost (L-5)');
update private.lead_deliveries set received_at = now() - interval '91 days' where delivery_id = '702';
select is(pg_temp.val('ops', pg_temp.meta()), '0 2', 'Meta: after 90 days Meta has deleted the lead, so it is lost too (L-5)');
select is(pg_temp.who_acts($q$ select public.close_meta_leads(2, now()) $q$, array['42501']), 'founder ok 1 | bh ok 1 | hos ok 1 | ops ok 1',
  'Meta: Sales Ops, the Head of Sales and the Business Head close leads they added by hand (P2-T11)');
select is(pg_temp.act('ops', $q$ select public.close_meta_leads(1, now()) $q$), 'P0001 meta_leads_changed', 'Meta: only the number they were shown is closed');
select is(pg_temp.act('ops', $q$ select public.close_meta_leads(2, now()) $q$) || ' ' || pg_temp.val('ops', pg_temp.meta()), 'ok 1 0 0', 'Meta: closed, and no longer listed');
set local role service_role;
do $$ begin perform public.store_meta_lead('702', '{"contact_name": "T209 Late"}', null, false); end $$;
reset role;
select is((select count(*)::int from public.opportunities where contact_name = 'T209 Late'), 0, 'Meta: a closed lead does not come in a second time');

-- ---- 4. Possible duplicates -----------------------------------------------------------------------------------
-- OPP-0002 belongs to the Sales executive, OPP-0005 to the Head of Sales (AM: the AM).
update public.opportunities set contact_phone = '098765 11111' where code = 'OPP-0005';
insert into public.opportunities (id, company_name, contact_email, contact_phone, source, owner_id) values
  ('c2090000-0000-4000-8000-000000000001', 'EXAMPLE ELECTRONICS PVT. LTD.', 'Kabir.Sample@EXAMPLE-elec.test', '+91 98765 11111', 'website', pg_temp.id('exec'));
-- 'OPP-0002 email+phone, OPP-0005 phone (2)', then 'hidden' when there is a deal the reader may not see.
create function pg_temp.dups_of(p_id text) returns text language sql immutable as $$
  select format($q$ select concat_ws(', ', (select string_agg(d ->> 'code' || ' ' || replace(replace(d ->> 'reasons', '["', ''), '"]', ''), ', ' order by d ->> 'code')
                                            from jsonb_array_elements(deals) d),
                                     '(' || visible || case when capped then ' or more' else '' end || ')', case when hidden then 'hidden' end)
                    from public.lead_duplicates(array[%L::uuid]) $q$, p_id) $$;
create function pg_temp.dups() returns text language sql immutable as $$ select pg_temp.dups_of('c2090000-0000-4000-8000-000000000001') $$;
select is(pg_temp.val('ops', pg_temp.dups()), 'OPP-0002 company_name", "email, OPP-0005 phone, (2)', 'duplicates: found by company, email and phone, each with the reason');
select is(pg_temp.val('exec', pg_temp.dups()), 'OPP-0002 company_name", "email, (1), hidden',
  'duplicates: the Sales executive learns that another one exists, not which, whose or why');
select is(pg_temp.who_reads(pg_temp.dups()),
  'founder OPP-0002 company_name", "email, OPP-0005 phone, (2) | bh OPP-0002 company_name", "email, OPP-0005 phone, (2) | hos OPP-0002 company_name", "email, OPP-0005 phone, (2) | exec OPP-0002 company_name", "email, (1), hidden | ops OPP-0002 company_name", "email, OPP-0005 phone, (2)',
  'duplicates: 14 roles; nothing for those who do not see the lead, nor for Finance, who does not see its contacts');
insert into public.opportunities (company_name, contact_phone, source) values ('T209 Hidden One', '9876511111', 'other'), ('T209 Hidden Two', '9876511111', 'other');
select is(pg_temp.val('exec', pg_temp.dups()), 'OPP-0002 company_name", "email, (1), hidden', 'duplicates: more hidden deals read the same, so they are not counted out');
update public.opportunities set contact_phone = null where company_name like 'T209 Hidden%';
select is(pg_temp.val('ops', $q$ select count(*) from public.lead_duplicates(array[]::uuid[]) $q$), '0', 'duplicates: nothing asked, nothing said');

-- M-3: a hundred leads that look alike.
insert into public.opportunities (company_name, contact_phone, source, created_at)
select 'T209 Alike', '90000 20909', 'website', now() - make_interval(mins => n) from generate_series(1, 100) n;
create function pg_temp.alike(p text) returns text language sql stable as $$
  select format($q$ select %s from public.lead_duplicates(%L::uuid[]) $q$, p, (select array_agg(id) from public.opportunities where company_name = 'T209 Alike')) $$;
select is(pg_temp.val('ops', pg_temp.alike($q$ row(count(*), min(visible), bool_and(capped), bool_and(jsonb_array_length(deals) = 3), bool_or(hidden)) $q$)),
  '(100,50,t,t,f)', 'duplicates: one line per lead, three deals and that there are 50 or more');
update public.opportunities set owner_id = pg_temp.id('exec') where company_name = 'T209 Alike' and created_at > now() - interval '3 minutes 30 seconds';
select is(pg_temp.val('exec', pg_temp.alike($q$ row(count(*), max(visible), bool_or(capped), bool_and(hidden)) $q$)), '(3,0,f,t)',
  'duplicates: a Sales executive is not told that there are many hidden ones');
-- L-4: leads without a company.
insert into public.opportunities (id, company_name, contact_name, source) values
  ('c2090000-0000-4000-8000-000000000008', 'Company not given', null, 'meta_ads'), ('c2090000-0000-4000-8000-000000000009', 'Company not given (Riya Sample)', null, 'meta_ads'),
  ('c2090000-0000-4000-8000-000000000010', 'Company not given (Riya Sample)', null, 'meta_ads');
select is(pg_temp.val('ops', pg_temp.dups_of('c2090000-0000-4000-8000-000000000008')) || pg_temp.val('ops', pg_temp.dups_of('c2090000-0000-4000-8000-000000000010')),
  '(0)(0)', 'duplicates: leads without a company are not the same company');

-- ---- 5. Marking, owner, disqualifying ----------------------------------------------------------------------
create function pg_temp.set_sql(p_id text, p_set text) returns text language sql immutable as $$
  select format('update public.opportunities set %s where id = %L', p_set, p_id) $$;
create function pg_temp.of(p_code text) returns text language sql stable as $$ select id::text from public.opportunities where code = p_code $$;
select is(pg_temp.who_acts(pg_temp.set_sql('c2090000-0000-4000-8000-000000000001', 'duplicate_of = ' || quote_literal(pg_temp.of('OPP-0002'))), array['ok 0']),
  'founder ok 1 | bh ok 1 | hos ok 1 | exec 42501 | ops ok 1', 'mark a duplicate: Sales Ops, the Head of Sales, the Business Head; the owner may not (P2-T11)');
select is(pg_temp.act('am', pg_temp.set_sql(pg_temp.of('OPP-0006'), 'duplicate_of = ' || quote_literal(pg_temp.of('OPP-0002')))), '42501',
  'mark a duplicate: the Account Manager of the deal may not');
select is(pg_temp.act('exec', format('insert into public.opportunities (company_name, source, owner_id, duplicate_of) values (''T209 New'', ''other'', %L, %L)',
    pg_temp.id('exec'), pg_temp.of('OPP-0002'))), '42501', 'mark a duplicate: nor in a new lead');
select is(pg_temp.act('am', format('insert into public.opportunities (company_name, source, account_manager_id, owner_id) values (''T209 New'', ''other'', %L, %L)',
    pg_temp.id('am'), pg_temp.id('exec'))), '42501', 'assign: nor does an Account Manager in a new lead');
select is(pg_temp.act('ops', pg_temp.set_sql(pg_temp.of('OPP-0002'), 'duplicate_of = id')), 'P0001 duplicate_self', 'mark a duplicate: never of itself');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000001', 'duplicate_of = ' || quote_literal(pg_temp.of('OPP-0002')))), 'ok 1',
  'mark a duplicate: Sales Ops marks it');
select is(pg_temp.act('ops', pg_temp.set_sql(pg_temp.of('OPP-0002'), 'duplicate_of = ''c2090000-0000-4000-8000-000000000001''')), 'P0001 duplicate_chain',
  'mark a duplicate: not the other way round as well');
select is(pg_temp.act('ops', pg_temp.set_sql(pg_temp.of('OPP-0003'), 'duplicate_of = ''c2090000-0000-4000-8000-000000000001''')), 'P0001 duplicate_chain',
  'mark a duplicate: only of the deal that counts');
select is((select row(stage, company_name, owner_id is not null)::text from public.opportunities where id = 'c2090000-0000-4000-8000-000000000001'),
  '(lead,"EXAMPLE ELECTRONICS PVT. LTD.",t)', 'mark a duplicate: the lead itself stays as it was');
select is(pg_temp.val('ops', pg_temp.dups()), '(0)', 'a marked lead is not asked about again');
insert into public.opportunities (id, company_name, contact_phone, source) values
  ('c2090000-0000-4000-8000-000000000002', 'T209 Third', '98765 11111', 'website');
update public.opportunities set contact_phone = null where code = 'OPP-0005';
select is(pg_temp.val('ops', pg_temp.dups_of('c2090000-0000-4000-8000-000000000002')),
  'OPP-0002 phone, (1)', 'a lead that looks like a marked duplicate points to the deal that counts');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000001', 'duplicate_of = null')), 'ok 1', 'the mark can be taken off');

select is(pg_temp.who_acts(pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'owner_id = ' || quote_literal(pg_temp.id('exec'))), array['ok 0']),
  'founder ok 1 | bh ok 1 | hos ok 1 | ops ok 1', 'assign: Sales Ops, the Head of Sales, the Business Head (P2-T11)');
select is(pg_temp.act('am', pg_temp.set_sql(pg_temp.of('OPP-0006'), 'owner_id = ' || quote_literal(pg_temp.id('hos')))), '42501', 'assign: the Account Manager does not change the lead owner');
select is((select string_agg(who, ',' order by n) from pg_temp.users u
           where pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'owner_id = ' || quote_literal(u.id)), true) = 'ok 1'),
  'hos,exec', 'assign: of the 14, only a Sales executive or the Head of Sales gets a lead');
update public.people set employment_status = 'exited' where id = pg_temp.id('exec');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'owner_id = ' || quote_literal(pg_temp.id('exec')))), 'P0001 lead_owner',
  'assign: not to someone who has left');
update public.people set employment_status = 'active' where id = pg_temp.id('exec');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'owner_id = ' || quote_literal(pg_temp.id('exec')))), 'ok 1', 'assign: done');
select is((select owner_assigned_at from public.opportunities where id = 'c2090000-0000-4000-8000-000000000002'), now(), 'assign: the time is recorded (SOP-01)');

select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'qualification = ''disqualified''')), 'P0001 disqualify_reason', 'disqualify: not without closing it');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'qualification = ''disqualified'', stage = ''lost'', lost_reason = '' ''')),
  'P0001 disqualify_reason', 'disqualify: not without a reason');
select is(pg_temp.act('ops', 'insert into public.opportunities (company_name, source, qualification) values (''T209 New'', ''other'', ''disqualified'')'),
  'P0001 disqualify_reason', 'disqualify: nor can a new lead be added that way (L-3)');
select is(pg_temp.who_acts(pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'qualification = ''disqualified'', stage = ''lost'', lost_reason = ''Not a business'''), array['ok 0']),
  'founder ok 1 | bh ok 1 | hos ok 1 | exec ok 1 | ops ok 1', 'disqualify: those who write the lead, its owner included (docs/02 F2 step 4) (P2-T11)');
select is(pg_temp.act('exec', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'qualification = ''disqualified'', stage = ''lost'', lost_reason = ''Not a business''')), 'ok 1', 'disqualify: with a reason');
select is((select row(lost_at_stage, lost_reason)::text from public.opportunities where id = 'c2090000-0000-4000-8000-000000000002'), '(lead,"Not a business")', 'disqualify: the reason and the stage stay');
select is(pg_temp.act('ops', pg_temp.set_sql('c2090000-0000-4000-8000-000000000002', 'stage = ''lead''')), 'ok 1', 'a disqualified lead can be opened again');
select is((select row(qualification, lost_reason)::text from public.opportunities where id = 'c2090000-0000-4000-8000-000000000002'), '(unqualified,)', 'opened again: to be qualified anew');

-- ---- 6. The clocks and the prospect's text ------------------------------------------------------------------
-- Monday 4 January 2027, 10:30 to Tuesday; the default working day is 09:30 to 18:30.
insert into public.opportunities (id, company_name, source, created_at) values
  ('c2090000-0000-4000-8000-000000000003', 'T209 Clock', 'website', '2027-01-04 17:30+05:30');
create function pg_temp.facts(p text) returns text language sql immutable as $$
  select format('select %s from public.lead_intake_facts(array[''c2090000-0000-4000-8000-000000000003''::uuid])', p) $$;
select is(pg_temp.val('ops', pg_temp.facts($q$ (assign_due_at at time zone 'Asia/Kolkata')::text || ' ' || (contact_due_at at time zone 'Asia/Kolkata') $q$)),
  (select (work.add_working_hours('2027-01-04 17:30+05:30', 2) at time zone 'Asia/Kolkata')::text || ' ' || (work.add_working_hours('2027-01-04 17:30+05:30', 4) at time zone 'Asia/Kolkata')),
  'clock: 2 working hours for the owner, 4 for the first contact, from the lead''s arrival');
select is(pg_temp.val('ops', pg_temp.facts($q$ (assign_due_at at time zone 'Asia/Kolkata')::date - date '2027-01-04' $q$)), '1', 'clock: an evening lead is due the next working day');
update public.opportunities set created_at = work.add_working_hours(now() - interval '40 days', 0) where id = 'c2090000-0000-4000-8000-000000000003';
select ok(pg_temp.val('ops', pg_temp.facts('assign_minutes_left'))::int < -600, 'clock: a late lead counts below zero');
update public.settings set value = '4000'::jsonb where key = 'lead_routing_sla_working_hours';
select ok(pg_temp.val('ops', pg_temp.facts('assign_minutes_left'))::int > 0, 'clock: the time allowed is a setting');
update public.settings set value = '"soon"'::jsonb where key = 'lead_routing_sla_working_hours';
select ok(pg_temp.val('ops', pg_temp.facts('assign_minutes_left'))::int < 0, 'clock: a setting that is no number falls back to 2 hours');
update public.opportunities set owner_id = pg_temp.id('exec'), first_contacted_at = now() where id = 'c2090000-0000-4000-8000-000000000003';
select is(pg_temp.val('exec', pg_temp.facts('(assign_minutes_left is null and contact_minutes_left is null and contact_due_at is not null)::text')), 'true',
  'clock: it stops when the step is done');
insert into private.lead_deliveries (source, delivery_id, opportunity_id, enquiry) values ('website', 't209-clock', 'c2090000-0000-4000-8000-000000000003', 'Call 98765 22222');
select is(pg_temp.who_reads(pg_temp.facts($q$ coalesce(enquiry, 'no text') $q$)),
  'founder Call 98765 22222 | bh Call 98765 22222 | hos Call 98765 22222 | exec Call 98765 22222 | ops Call 98765 22222 | fin no text',
  'the prospect''s text: 14 roles; only those who see the lead''s email and phone');

-- ---- 7. Who may call what -----------------------------------------------------------------------------------
select is(array(select r || ' ' || f::regprocedure from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array[
      'public.lead_duplicates(uuid[])', 'public.lead_intake_facts(uuid[])', 'public.meta_leads_waiting()', 'public.receive_website_lead(uuid,text,jsonb)',
      'public.receive_meta_leads(jsonb)', 'public.meta_leads_to_fetch()', 'public.store_meta_lead(text,jsonb,text,boolean)', 'public.close_meta_leads(int,timestamptz)', 'private.meta_lead_lost(private.lead_deliveries)',
      'private.add_lead(public.lead_source,jsonb)', 'private.lead_rate_ok(text,int,interval)']) f
    where has_function_privilege(r, f::regprocedure, 'EXECUTE') order by 1),
  array['authenticated close_meta_leads(integer,timestamp with time zone)', 'authenticated lead_duplicates(uuid[])', 'authenticated lead_intake_facts(uuid[])', 'authenticated meta_leads_waiting()',
        'service_role meta_leads_to_fetch()', 'service_role receive_meta_leads(jsonb)', 'service_role receive_website_lead(uuid,text,jsonb)',
        'service_role store_meta_lead(text,jsonb,text,boolean)'], 'people read, the edge function writes, and nobody else calls anything');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['private.lead_deliveries', 'private.lead_rate']) t
           where has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE')), 0, 'no role reads or writes the two tables directly');
update public.opportunities set stage_entered_at = now() - interval '30 days' where id in ('c2090000-0000-4000-8000-000000000001', 'c2090000-0000-4000-8000-000000000002');
update public.opportunities set duplicate_of = pg_temp.of('OPP-0002')::uuid where id = 'c2090000-0000-4000-8000-000000000001';
select is((select string_agg(o.company_name, ',') from alerts.rule_deal_stuck() a join public.opportunities o on o.id = a.record_id where o.id::text like 'c2090000%'),
  'T209 Third', 'deal_stuck: a lead nobody moves for a week raises it, a marked duplicate does not');
select is((select count(*)::int from alerts.rule_deal_stuck() a join public.opportunities o on o.id = a.record_id where a.title || a.detail like '%' || o.company_name || '%'), 0,
  'deal_stuck: its text never carries the lead''s own words');

select * from finish();
rollback;
