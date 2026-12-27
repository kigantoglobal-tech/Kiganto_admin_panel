-- P2-T05: the client onboarding (20261226120100_06_triggers_onboarding, docs/02 F5).
--   1  a signed deal moves to onboarding: brand, people, platforms, checklist; once
--   2  each role that moves a deal gives the same
--   3  what stops it, and linking a brand that exists
--   4  the checklist: who writes it, what is refused, who and when
--   5  the items the panel checks follow the records
--   6  the gate to active, and after it
--   7  no contract; the switch that would make it a gate
--   8  platform access: 14 roles, who and when, no place for a password
--   9  a second deal of a brand; a client who comes back
--   10 the brand's status follows its deals; 11 the rest of the review
begin;
select plan(139);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, w, ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
from unnest(array['founder', 'bh', 'dmh', 'oh', 'hos', 'exec', 'ops', 'am', 'tl', 'emp', 'hr', 'talent', 'fin', 'admin'])
     with ordinality u(w, n);
create function pg_temp.id(w text) returns uuid language sql stable as $$ select id from pg_temp.users where who = w $$;
-- One statement as that person, kept: 'ok <rows>', or 'SQLSTATE detail'. msg() gives the message instead.
create function pg_temp.act(w text, q text, p_msg boolean default false, p_undo boolean default false) returns text
  language plpgsql as $$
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
      res := case when p_msg then sqlerrm else btrim(sqlstate || ' ' || case when d ~ '^[a-z_]+$' then d else '' end) end;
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
-- A value read after the writes earlier in the same statement (a plain subquery would see it as it was).
create function pg_temp.now_is(q text) returns text language plpgsql volatile as $$
declare
  res text;
begin
  execute q into res;
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(split_part(pg_temp.act(u.who, q, false, true), ' ', case when pg_temp.act(u.who, q, false, true) like 'ok%' then 2 else 1 end), ' ' order by u.n)
  from pg_temp.users u;
$$;
-- A deal in the SOW stage with everything the earlier stages ask for, and a SOW that is approved and signed.
create function pg_temp.did(n int) returns uuid language sql immutable as $$ select ('c2050000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.sid(n int) returns uuid language sql immutable as $$ select ('74050000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.deal(n int, p_company text, p_services text[], p_am text default 'am') returns void language plpgsql as $$
declare
  v_prop uuid;
begin
  insert into public.opportunities (id, company_name, source, owner_id, account_manager_id, services_interested, stage, city)
  values (pg_temp.did(n), p_company, 'website', pg_temp.id('exec'), case when p_am is not null then pg_temp.id(p_am) end, p_services, 'sow', 'Pune');
  insert into public.calls (opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
  select pg_temp.did(n), k, now() - interval '1 day', now() - interval '1 day', 'completed', pg_temp.id('am'),
         (select jsonb_object_agg(f.key, 'Answer') from public.sales_call_form(k) f)
  from unnest('{c1,c2}'::public.call_kind[]) k;
  insert into public.growth_plans (opportunity_id, status, presented_on) values (pg_temp.did(n), 'presented', current_date - 5);
  insert into public.proposals (opportunity_id, status, value, monthly_value, term_months, services, sent_at)
  values (pg_temp.did(n), 'sent', 120000000, 10000000, 12, p_services, now()) returning id into v_prop;
  insert into public.sows (id, opportunity_id, status, proposal_id, file_url, start_on, end_on)
  values (pg_temp.sid(n), pg_temp.did(n), 'draft', v_prop, 'https://drive.example/s.pdf', '2027-02-01', '2028-01-31');
  insert into public.sow_items (sow_id, service_id, deliverable, quantity_per_month)
  select pg_temp.sid(n), s.id, 'Line ' || s.code, 4 from public.services s where s.code = any (p_services);
  update public.sows set status = 'signed', approved_by = pg_temp.id('bh'), approved_at = now(), signed_on = private.sales_today(),
         signed_file_url = 'https://drive.example/signed.pdf', client_signatory = 'A Client' where id = pg_temp.sid(n);
end $$;
create function pg_temp.move(n int, p_to text, w text default 'am', p_msg boolean default false) returns text language sql as $$
  select pg_temp.act(w, format('update public.opportunities set stage = %L where id = %L', p_to, pg_temp.did(n)), p_msg);
$$;
create function pg_temp.brand(n int) returns uuid language plpgsql volatile as $$
begin
  return (select brand_id from public.opportunities where id = pg_temp.did(n));
end $$;
create function pg_temp.item(n int, p_code text, p_set text, w text default 'am', p_msg boolean default false) returns text language sql as $$
  select pg_temp.act(w, format('update public.onboarding_items set %s where opportunity_id = %L and item_code = %L', p_set, pg_temp.did(n), p_code), p_msg);
$$;
-- What is stored for an item: status, who closed it, when, why.
create function pg_temp.of_item(n int, p_code text) returns text language plpgsql volatile as $$
begin
  return (select concat_ws(' ', i.status, coalesce(right(i.done_by::text, 2), '-'), case when i.done_at = now() then 'now' when i.done_at is null then '-' else 'other' end, i.na_reason)
          from public.onboarding_items i where i.opportunity_id = pg_temp.did(n) and i.item_code = p_code);
end $$;
-- What the page shows: the open items, or what one of them waits for.
create function pg_temp.open_items(n int, w text default 'am') returns text language sql as $$
  select pg_temp.val(w, format('select string_agg(item_code, '' '') from public.onboarding_checklist(%L) where status = ''pending''', pg_temp.did(n)));
$$;
create function pg_temp.waits(n int, p_code text, w text default 'am') returns text language sql as $$
  select pg_temp.val(w, format('select waiting_for from public.onboarding_checklist(%L) where item_code = %L', pg_temp.did(n), p_code));
$$;

-- =====================================================================================================
-- 1. Into onboarding
-- =====================================================================================================
select pg_temp.deal(1, '  Fictional Foods ', '{social_media,performance_marketing}');
select is(pg_temp.val('am', format('select coalesce(blocked_reason, ''may move'') from public.opportunity_stage_checks(%L) where stage = ''onboarding''', pg_temp.did(1))), 'may move',
  'a deal with an approved and signed SOW may move');
select is(pg_temp.move(1, 'onboarding'), 'ok 1', 'the Account Manager moves it');
select is((select concat_ws('|', b.name, b.slug, b.kind, b.status, coalesce(b.health::text, 'not reviewed'), right(b.account_manager_id::text, 2), b.city,
                            coalesce(b.client_since::text, 'no date'), right(b.created_by::text, 2))
           from public.brands b where b.opportunity_id = pg_temp.did(1)),
  'Fictional Foods|fictional-foods|client|onboarding|not reviewed|08|Pune|no date|08', 'its brand is made from what the deal knows, and nothing is guessed');
select is((select (o.brand_id = b.id)::text || ' ' || (s.brand_id = b.id)::text from public.opportunities o join public.brands b on b.opportunity_id = o.id
           join public.sows s on s.opportunity_id = o.id where o.id = pg_temp.did(1)), 'true true', 'the deal and its SOW are the brand''s');
select is((select string_agg(right(m.person_id::text, 2) || ' ' || m.role_on_brand || ' ' || d.code, ', ' order by m.role_on_brand)
           from public.brand_members m join public.departments d on d.id = m.department_id where m.brand_id = pg_temp.brand(1)),
  '08 account_manager account_management, 09 team_lead social_media',
  'its people: the Account Manager and the Team Lead of social media; performance ads has no lead, so nobody is guessed');
select is((select string_agg(platform || ' ' || status, ', ' order by platform) from public.platform_access where brand_id = pg_temp.brand(1)),
  'google_ads not_requested, meta_business not_requested', 'the platforms its departments work in, each once');
select is((select string_agg(i.item_code || ' ' || i.status || ' ' || right(i.owner_id::text, 2) || ' ' || coalesce((i.due_on - private.sales_today())::text, 'no day'), ', ' order by c.place)
           from public.onboarding_items i join private.onboarding_catalogue() c on c.code = i.item_code where i.opportunity_id = pg_temp.did(1)),
  'signed_scope done 08 7, commercials pending 08 7, contacts pending 08 7, goals pending 08 7, assets_access pending 08 7, owners_assigned pending 08 7, '
  'timeline pending 08 7, cadence pending 08 7, kickoff pending 08 no day, final_review pending 08 7',
  'the 10 items, with the Account Manager as owner and due in 7 days; the kickoff has no day until someone sets one');
select is(pg_temp.of_item(1, 'signed_scope'), 'done - now', 'the signed scope is read from the SOW: nobody ticked it');
select is(pg_temp.waits(1, 'owners_assigned') || ' / ' || pg_temp.waits(1, 'contacts') || ' / ' || pg_temp.waits(1, 'assets_access'),
  'Still missing: a Team Lead for Performance ads. / Add to the brand''s contacts: a day-to-day contact, who approves creatives, who receives the daily report. / '
  'Still missing: Google Ads (not requested), Meta Business Manager (not requested), the link to the Drive folder.', 'what is missing is named');
create temp table before_again on commit drop as
  select (select count(*) from public.brands) as brands, (select count(*) from public.brand_members) as members,
         (select count(*) from public.onboarding_items) as items, (select count(*) from public.platform_access) as access;
select is(pg_temp.move(1, 'nurture') || ', ' || pg_temp.move(1, 'onboarding') || ', ' || pg_temp.move(1, 'sow') || ', ' || pg_temp.move(1, 'onboarding'), 'ok 1, ok 1, ok 1, ok 1',
  'away and back again, twice');
select is((select concat_ws(' ', (select count(*) from public.brands) - b.brands, (select count(*) from public.brand_members) - b.members,
                            (select count(*) from public.onboarding_items) - b.items, (select count(*) from public.platform_access) - b.access) from before_again b),
  '0 0 0 0', 'makes nothing twice');

-- =====================================================================================================
-- 2. The same for everyone who moves a deal, and for a job
-- =====================================================================================================
select pg_temp.deal(10 + n, 'Mover ' || n, '{social_media}') from generate_series(1, 5) n;
select is(pg_temp.move(11, 'onboarding', 'bh') || ', ' || pg_temp.move(12, 'onboarding', 'hos') || ', ' || pg_temp.move(13, 'onboarding', 'exec') || ', ' || pg_temp.move(14, 'onboarding', 'ops'),
  'ok 1, ok 1, ok 1, ok 1', 'the Business Head, the Head of Sales, the lead''s Sales executive and Sales Ops move a deal');
update public.opportunities set stage = 'onboarding' where id = pg_temp.did(15);
select is((select string_agg((select count(*) from public.brands b where b.opportunity_id = o.id) || ' '
             || (select count(*) from public.onboarding_items i where i.opportunity_id = o.id) || ' '
             || (select count(*) from public.brand_members m where m.brand_id = o.brand_id), ', ' order by o.id)
           from public.opportunities o where o.id in (select pg_temp.did(10 + n) from generate_series(1, 5) n)),
  '1 10 2, 1 10 2, 1 10 2, 1 10 2, 1 10 2', 'each deal has one brand, 10 items and two people, also when a job moved it');
select is(pg_temp.matrix(format('insert into public.brands (name, slug, account_manager_id) values (''Not theirs'', '''', %L)', pg_temp.id('am'))),
  '1 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'adding a brand by hand stays with the Founder, the Business Head and the Head of Sales');
select is(pg_temp.matrix(format('select 1 from public.onboarding_checklist(%L)', pg_temp.did(1))), '10 10 0 0 10 0 10 10 10 0 0 0 10 0',
  'the checklist is read by who sees the brand (docs/04 §3): not by the lead''s Sales executive, HR, Talent or the Portal Admin, and by a unit''s head once a contract names the unit');

-- =====================================================================================================
-- 3. What stops it, and a brand that exists
-- =====================================================================================================
select pg_temp.deal(21, 'No Manager Mills', '{social_media}', null);
select is(pg_temp.move(21, 'onboarding', 'hos', true), 'Name the Account Manager of this deal first. The brand is created with them.', 'no Account Manager: refused, nobody is guessed');
select is(pg_temp.val('hos', format('select blocked_reason from public.opportunity_stage_checks(%L) where stage = ''onboarding''', pg_temp.did(21))),
  'Name the Account Manager of this deal first. The brand is created with them.', 'and the stage picker says so before');
insert into public.people (id, work_email, full_name, role, employment_status, unit_id, department_id)
select 'a2050000-0000-4000-8000-000000000001', 'gone.am@kigantoglobal.test', 'Gone Manager', 'account_manager', 'active', unit_id, department_id
from public.people where id = pg_temp.id('am');
insert into pg_temp.users values (15, 'am2', 'a2050000-0000-4000-8000-000000000001');
update public.opportunities set account_manager_id = 'a2050000-0000-4000-8000-000000000001' where id = pg_temp.did(21);
update public.people set employment_status = 'exited', exit_on = private.sales_today() - 1 where id = 'a2050000-0000-4000-8000-000000000001';
select is(pg_temp.move(21, 'onboarding', 'hos', true), 'The Account Manager of this deal has left. Name another one first.', 'nor does one who left get the brand');
update public.people set employment_status = 'active', exit_on = null, auth_user_id = id where id = 'a2050000-0000-4000-8000-000000000001';
update public.opportunities set company_name = U&'\200B ' where id = pg_temp.did(21);
select is(left(pg_temp.move(21, 'onboarding', 'hos', true), 42), 'Check the company name of this deal first.', 'nor is a brand made without a name');
update public.opportunities set company_name = 'DEMO  foods' where id = pg_temp.did(21);
select is(pg_temp.move(21, 'onboarding', 'am2', true),
  'There is already a brand with the name of this company. Link the deal to that brand first, or ask the Head of Sales to correct the company name.', 'a second brand of one name is not made');
select is((select count(*)::int from public.onboarding_items where opportunity_id = pg_temp.did(21)), 0, 'a refused move leaves nothing behind');

select pg_temp.deal(22, 'Demo Foods', '{social_media}');
select is(pg_temp.matrix(format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(22))),
  '1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501',
  'the Business Head, the Head of Sales and the Account Manager of both link a deal to a brand (docs/04: those who write both) (P2-T11)');
select is(pg_temp.act('am2', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(21))), '42501 brand_link', 'not to a brand they do not write');
select is(pg_temp.act('hos', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000006'', null)', pg_temp.did(22))), 'P0001 brand_link', 'nor to one of our own brands');
select is(pg_temp.act('am', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', ''b0000000-0000-4000-8000-000000000006'')', pg_temp.did(22))), 'P0001 stale_brand', 'nor over a brand someone else linked meanwhile');
select is(pg_temp.act('am', format('update public.opportunities set brand_id = ''b0000000-0000-4000-8000-000000000001'' where id = %L', pg_temp.did(22))), '42501', 'the column itself stays the system''s');
select is(pg_temp.act('am', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(22)))
  || ', ' || pg_temp.act('am', format('select public.link_deal_brand(%L, null, ''b0000000-0000-4000-8000-000000000001'')', pg_temp.did(22))) || ' ' || coalesce(pg_temp.brand(22)::text, 'no brand')
  || ', ' || pg_temp.act('am', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(22)))
  || ', ' || pg_temp.move(22, 'onboarding'), 'ok 1, ok 1 no brand, ok 1, ok 1', 'linked, taken off, linked again; then the onboarding uses that brand');
select is((select (select count(*) from public.brands where private.brand_name_key(name) = 'demo foods') || ' ' || b.status || ' '
             || (select count(*) from public.brand_members m where m.brand_id = b.id and (m.person_id, m.role_on_brand) in ((pg_temp.id('am'), 'account_manager'), (pg_temp.id('tl'), 'team_lead')))
           from public.brands b where b.id = pg_temp.brand(22)), '1 active 2', 'no new brand, its status stays, and nobody is added twice');
select is(pg_temp.act('hos', format('select public.link_deal_brand(%L, null, ''b0000000-0000-4000-8000-000000000001'')', pg_temp.did(22))), 'P0001 brand_link', 'once the onboarding started the brand stays');

-- A contract on a brand that exists: that brand, and the contract is the deal's.
select pg_temp.deal(23, 'Contract First', '{social_media}');
insert into public.contracts (id, brand_id, pricing_model, start_on, end_on, monthly_fee, one_time_fee, term_months, status)
values ('27050000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004', 'retainer', '2027-02-01', '2028-01-31', 10000000, 0, 12, 'active');
update public.sows set contract_id = '27050000-0000-4000-8000-000000000001' where id = pg_temp.sid(23);
select is(pg_temp.move(23, 'onboarding'), 'ok 1', 'a deal whose SOW names a contract of a brand that exists');
select is((select (o.brand_id = c.brand_id)::text || ' ' || (c.opportunity_id = o.id)::text || ' ' || (select count(*) from public.brands b where b.opportunity_id = o.id)
           from public.opportunities o, public.contracts c where o.id = pg_temp.did(23) and c.id = '27050000-0000-4000-8000-000000000001'),
  'true true 0', 'gets that brand, and the contract is linked to the deal');
select pg_temp.deal(24, 'Two Brands', '{social_media}');
insert into public.contracts (brand_id, opportunity_id, pricing_model, start_on, end_on, monthly_fee, one_time_fee, term_months, status)
values ('b0000000-0000-4000-8000-000000000004', pg_temp.did(24), 'retainer', '2027-02-01', '2028-01-31', 10000000, 0, 12, 'active');
select is(pg_temp.act('hos', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(24)), true),
  'The contract or the SOW of this deal is on another brand. Link the deal to that one.', 'a deal is not linked past its contract');
update public.opportunities set brand_id = 'b0000000-0000-4000-8000-000000000001' where id = pg_temp.did(24);
select is(pg_temp.move(24, 'onboarding', 'hos', true),
  'The contract or the SOW of this deal is on another brand than the deal. Link the deal to that brand first.', 'and does not start with two brands');

-- =====================================================================================================
-- 4. The checklist
-- =====================================================================================================
select is(pg_temp.matrix(format('update public.onboarding_items set due_on = current_date where opportunity_id = %L and item_code = ''goals''', pg_temp.did(1))),
  '1 1 0 0 1 0 0 1 0 0 0 0 0 0 0', 'written by the Founder, the Business Head, the Head of Sales and the brand''s Account Manager (docs/04 §3 Brands)');
select is(pg_temp.matrix(format('insert into public.onboarding_items (brand_id, opportunity_id, item_code, label) values (%L, %L, ''own'', ''Own'')', pg_temp.brand(1), pg_temp.did(1))),
  repeat('42501 ', 14) || '42501', 'nobody adds an item');
select is(pg_temp.matrix(format('delete from public.onboarding_items where opportunity_id = %L', pg_temp.did(1))), repeat('42501 ', 14) || '42501', 'or removes one');
select is((select string_agg(pg_temp.item(1, 'goals', x), ', ') from unnest(array['label = ''Mine''', 'done_at = now()', format('done_by = %L', pg_temp.id('bh')), 'item_code = ''other''',
             'opportunity_id = null', 'brand_id = ''b0000000-0000-4000-8000-000000000001''']) x), '42501, 42501, 42501, 42501, 42501, 42501', 'the text, the deal and the stamps are the system''s');
select is(pg_temp.item(1, 'goals', 'status = ''done''') || ' ' || pg_temp.of_item(1, 'goals'), 'ok 1 done 08 now', 'ticked: by whom and when');
select is(pg_temp.item(1, 'goals', 'status = ''pending''') || ' ' || pg_temp.of_item(1, 'goals'), 'ok 1 pending - -', 'opened again, the stamp is gone');
select is(pg_temp.item(1, 'goals', 'status = ''not_applicable'', na_reason = U&'' \200B ''', 'am', true) || ' ' || pg_temp.item(1, 'goals', 'status = ''not_applicable''', 'bh'),
  'Say why this item is not applicable. P0001 checklist_item', 'not applicable needs a reason someone can read');
select throws_ok(format('update public.onboarding_items set status = ''not_applicable'' where opportunity_id = %L and item_code = ''goals''', pg_temp.did(1)), 'P0001', null, 'from a job too');
select is(pg_temp.item(1, 'goals', format('status = ''not_applicable'', na_reason = %L', repeat('x', 501)), 'am', true), 'Keep the reason to 500 characters.', 'at most 500 characters');
select is(pg_temp.item(1, 'goals', 'status = ''not_applicable'', na_reason = '' Set by the group ''', 'hos') || ' ' || pg_temp.of_item(1, 'goals'),
  'ok 1 not_applicable 05 now Set by the group', 'with a reason it is closed: by whom, when and why');
select is(pg_temp.item(1, 'goals', 'na_reason = null'), 'P0001 checklist_item', 'the reason is not taken out afterwards');
select is(pg_temp.item(1, 'goals', 'status = ''done''') || ' ' || pg_temp.of_item(1, 'goals'), 'ok 1 done 08 now', 'done after all: the reason goes with the state it was for');
select is(pg_temp.item(1, 'contacts', 'status = ''done''', 'am', true),
  'The panel checks this item itself. Add to the brand''s contacts: a day-to-day contact, who approves creatives, who receives the daily report.',
  'an item the panel checks is not ticked, and it says what is missing');
select is(pg_temp.item(1, 'kickoff', 'due_on = private.sales_today() + 3') || ' ' || pg_temp.item(1, 'kickoff', 'status = ''done'''), 'ok 1 P0001 checklist_item', 'a kickoff that is still to come was not held');
select is(pg_temp.waits(1, 'kickoff') like 'The kickoff is planned for %. Mark it as done once it was held.', true, 'it says when it is planned');
select is(pg_temp.item(1, 'kickoff', 'due_on = private.sales_today()') || ' ' || pg_temp.item(1, 'kickoff', 'status = ''done'''), 'ok 1 ok 1', 'held today: done');
select is(pg_temp.item(1, 'kickoff', 'status = ''pending'', due_on = private.sales_today() + 3') || ' ' || pg_temp.item(1, 'kickoff', 'status = ''done'', due_on = private.sales_today()'), 'ok 1 ok 1',
  'the day and the tick are saved in one step');
select is(pg_temp.item(1, 'signed_scope', 'status = ''pending'', due_on = private.sales_today()') || ' ' || pg_temp.of_item(1, 'signed_scope'), 'ok 1 done - now', 'an item the panel shows as done is not opened by hand; its day is saved');
select is(pg_temp.item(1, 'signed_scope', 'status = ''not_applicable'', na_reason = ''Test''') || ' ' || pg_temp.item(1, 'signed_scope', 'status = ''pending''') || ' ' || pg_temp.of_item(1, 'signed_scope'), 'ok 1 ok 1 done - now', 'taken back from not applicable, the panel reads it again');
select is(pg_temp.item(1, 'final_review', 'status = ''done''', 'am', true),
  'Finish the other items first: Commercials, Contacts, Assets and access, Owners assigned, Timeline, Reporting cadence.', 'the review comes last');
update public.people set employment_status = 'exited', exit_on = private.sales_today() - 1 where id = 'a2050000-0000-4000-8000-000000000001';
select is(pg_temp.item(1, 'goals', 'owner_id = ''a2050000-0000-4000-8000-000000000001''', 'am', true) || ' ' || pg_temp.item(1, 'goals', format('owner_id = %L', pg_temp.id('tl'))),
  'Choose an owner who works here. ok 1', 'an owner is someone who works here');

-- =====================================================================================================
-- 5. The panel's items follow the records
-- =====================================================================================================
select is(pg_temp.open_items(1), 'commercials contacts assets_access owners_assigned timeline cadence final_review', 'what is open now');
insert into public.brand_contacts (id, brand_id, name, is_primary, is_approver) values ('2c050000-0000-4000-8000-000000000001', pg_temp.brand(1), 'Riya Client', true, true);
select is(pg_temp.waits(1, 'contacts'), 'Add to the brand''s contacts: who receives the daily report.', 'one contact can be two of the three');
insert into public.brand_contacts (id, brand_id, name, receives_daily_report) values ('2c050000-0000-4000-8000-000000000002', pg_temp.brand(1), 'Kabir Client', true);
select is(pg_temp.of_item(1, 'contacts'), 'done - now', 'contacts are complete: done, by nobody');
select is(pg_temp.act('am', 'select public.set_brand_contact_archived(''2c050000-0000-4000-8000-000000000002'', true)') || ' ' || pg_temp.of_item(1, 'contacts'), 'ok 1 pending - -', 'one is archived: open again');
select is(pg_temp.act('am', 'select public.set_brand_contact_archived(''2c050000-0000-4000-8000-000000000002'', false)') || ' ' || pg_temp.of_item(1, 'contacts'), 'ok 1 done - now', 'brought back: done');
select is(pg_temp.act('am', format('insert into public.brand_links (brand_id, kind, url) values (%L, ''drive_folder'', ''https://drive.example/f'')', pg_temp.brand(1)))
  || ' ' || pg_temp.act('am', format('update public.platform_access set status = ''connected'' where brand_id = %L and platform = ''google_ads''', pg_temp.brand(1)))
  || ' ' || pg_temp.act('am', format('update public.platform_access set status = ''request_sent'' where brand_id = %L and platform = ''meta_business''', pg_temp.brand(1))),
  'ok 1 ok 1 ok 1', 'the folder is linked, Google Ads connected, Meta asked');
select is(pg_temp.waits(1, 'assets_access'), 'Still missing: Meta Business Manager (request sent).', 'a request that was sent is not access yet');
select is(pg_temp.act('am', format('update public.platform_access set status = ''connected'' where brand_id = %L', pg_temp.brand(1))) || ' ' || pg_temp.of_item(1, 'assets_access'),
  'ok 2 done - now', 'both connected: assets and access are done');
select is(pg_temp.act('bh', format('insert into public.brand_members (brand_id, person_id, role_on_brand, department_id) select %L, %L, ''team_lead'', id from public.departments where code = ''performance_ads''',
             pg_temp.brand(1), pg_temp.id('dmh'))) || ' ' || pg_temp.of_item(1, 'owners_assigned'), 'ok 1 done - now', 'someone leads performance ads for this brand: every department has its Team Lead');
update public.brand_members set from_date = private.sales_today() - 2, to_date = private.sales_today() - 1 where brand_id = pg_temp.brand(1) and person_id = pg_temp.id('tl');
select is(pg_temp.waits(1, 'owners_assigned'), 'Still missing: a Team Lead for Social media.', 'one who left the brand no longer counts');
update public.brand_members set to_date = null where brand_id = pg_temp.brand(1) and person_id = pg_temp.id('tl');

-- =====================================================================================================
-- 6. Active
-- =====================================================================================================
select is(pg_temp.move(1, 'active', 'am', true) || ' ' || pg_temp.move(1, 'active', 'bh') || ' ' || pg_temp.move(1, 'active', 'hos'),
  'Finish the onboarding checklist first. Still open: Commercials, Timeline, Reporting cadence, Final review. P0001 stage_gate P0001 stage_gate',
  'an open item keeps the deal in onboarding, for everyone');
select throws_ok(format('update public.opportunities set stage = ''active'' where id = %L', pg_temp.did(1)), 'P0001', null, 'for a job too');
select is(pg_temp.item(1, 'commercials', 'status = ''done''') || ' ' || pg_temp.item(1, 'timeline', 'status = ''done''') || ' '
  || pg_temp.item(1, 'cadence', 'status = ''not_applicable'', na_reason = ''One-off project''') || ' ' || pg_temp.item(1, 'final_review', 'status = ''done'''),
  'ok 1 ok 1 ok 1 ok 1', 'the rest is closed, the review last');
select is(pg_temp.item(1, 'timeline', 'status = ''pending''') || ' ' || pg_temp.of_item(1, 'final_review'), 'ok 1 pending - -', 'an item opened after the review opens the review too');
select is(pg_temp.item(1, 'timeline', 'status = ''done''') || ' ' || pg_temp.item(1, 'final_review', 'status = ''done'''), 'ok 1 ok 1', 'both done again');
-- An old tick is not trusted: the stored "done" of an item the panel checks does not open the gate.
alter table public.brand_contacts disable trigger onboarding_follows;
update public.brand_contacts set receives_daily_report = false where brand_id = pg_temp.brand(1);
select is(pg_temp.of_item(1, 'contacts') || ' / ' || pg_temp.move(1, 'active', 'am', true), 'done - now / Finish the onboarding checklist first. Still open: Contacts.',
  'the gate reads the records, not what is stored');
update public.brand_contacts set receives_daily_report = true where id = '2c050000-0000-4000-8000-000000000002';
alter table public.brand_contacts enable trigger onboarding_follows;
select is(pg_temp.move(1, 'active'), 'ok 1', 'every item done or not applicable: active');
select is((select status || ' ' || coalesce(client_since::text, 'no date') from public.brands where id = pg_temp.brand(1)), 'active no date',
  'the brand is active; without a contract its first contract day stays unknown');
select is(pg_temp.item(1, 'timeline', 'status = ''pending''', 'am', true), 'The deal is not in onboarding now, so its checklist is kept as it is.', 'the checklist is kept as it was');
select is(pg_temp.act('am', 'select public.set_brand_contact_archived(''2c050000-0000-4000-8000-000000000002'', true)') || ' ' || coalesce(pg_temp.open_items(1), 'none open'), 'ok 1 none open',
  'a contact who leaves later opens nothing');
select is(pg_temp.move(1, 'review') || ' ' || pg_temp.move(1, 'nurture') || ' ' || pg_temp.move(1, 'active'), 'ok 1 ok 1 ok 1', 'a client who was active comes back without a new checklist');
select is(pg_temp.move(1, 'onboarding') || ' ' || pg_temp.move(1, 'active', 'am', true), 'ok 1 Finish the onboarding checklist first. Still open: Contacts, Final review.', 'moved back to onboarding, it counts again');

-- =====================================================================================================
-- 7. No contract
-- =====================================================================================================
select is((select string_agg(coalesce(pg_temp.val(u.who, format('select note from public.onboarding_checklist(%L) where item_code = ''commercials''', pg_temp.did(11))), '-'), ', ' order by u.n)
           from pg_temp.users u where u.n <= 14),
  'No contract recorded, No contract recorded, -, -, No contract recorded, -, -, No contract recorded, -, -, -, -, No contract recorded, -',
  'a deal without a contract says so, to people who see contracts (docs/04 §6)');
update public.onboarding_items set status = 'not_applicable', na_reason = 'Test' where opportunity_id in (pg_temp.did(11), pg_temp.did(12));
select is(pg_temp.move(11, 'active', 'bh'), 'ok 1', 'today it does not stop the deal (default; the user has been asked)');
create or replace function private.onboarding_needs_contract() returns boolean language sql immutable set search_path = public, pg_temp as $$ select true; $$;
select is(pg_temp.move(12, 'active', 'bh', true), 'No contract recorded. Add the contract of this deal before it becomes active.', 'with the one switch on, it does');
select is(pg_temp.waits(13, 'commercials'), 'No contract recorded.', 'and the item waits for it');
create or replace function private.onboarding_needs_contract() returns boolean language sql immutable set search_path = public, pg_temp as $$ select false; $$;
insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, end_on, monthly_fee, one_time_fee, term_months)
values ('27050000-0000-4000-8000-000000000003', pg_temp.brand(13), pg_temp.did(13), 'retainer', '2027-02-01', '2028-01-31', 9000000, 0, 12);
select is(left(pg_temp.item(13, 'commercials', 'status = ''done''', 'am', true), 62), 'The fee on the contract is not the price approved with SOW ver', 'a contract at another fee: the commercials are not agreed');
update public.contracts set monthly_fee = 10000000 where id = '27050000-0000-4000-8000-000000000003';
select is(pg_temp.item(13, 'commercials', 'status = ''done''') || ' '
  || coalesce(pg_temp.val('hos', format('select note from public.onboarding_checklist(%L) where item_code = ''commercials''', pg_temp.did(13))), 'no note'), 'ok 1 no note', 'at the approved fee they are');
update public.onboarding_items set status = 'not_applicable', na_reason = 'Test' where opportunity_id = pg_temp.did(13) and status = 'pending';
select is(pg_temp.move(13, 'active', 'hos'), 'ok 1', 'active with a contract');
select is((select status || ' ' || client_since from public.brands where id = pg_temp.brand(13)), 'active 2027-02-01', 'the brand is a client since the contract started');

-- =====================================================================================================
-- 8. Platform access
-- =====================================================================================================
select is(pg_temp.matrix(format('select 1 from public.platform_access where brand_id = %L', pg_temp.brand(14))), '1 1 0 0 1 0 1 1 1 0 0 0 1 0 0', 'read by who sees the brand');
select is(pg_temp.matrix(format('update public.platform_access set status = ''request_sent'' where brand_id = %L', pg_temp.brand(14))), '1 1 0 0 1 0 0 1 0 0 0 0 0 0 0', 'written by who edits the brand');
select is(pg_temp.matrix(format('insert into public.platform_access (brand_id, platform) values (%L, ''youtube'')', pg_temp.brand(14))),
  '1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501', 'and added by them');
select is(pg_temp.matrix(format('delete from public.platform_access where brand_id = %L', pg_temp.brand(14))), repeat('42501 ', 14) || '42501', 'never deleted');
create function pg_temp.meta(p_set text, w text default 'am') returns text language sql as $$
  select pg_temp.act(w, format('update public.platform_access set %s where brand_id = %L and platform = ''meta_business''', p_set, pg_temp.brand(14)));
$$;
create function pg_temp.of_meta() returns text language plpgsql volatile as $$
begin
  return (select concat_ws(' ', p.status, 'asked', coalesce(right(p.requested_by::text, 2), '-'), case when p.requested_at is not null then 'at' else '-' end,
                           'confirmed', coalesce(right(p.connected_by::text, 2), '-'), case when p.connected_at is not null then 'at' else '-' end, p.not_needed_reason)
          from public.platform_access p where p.brand_id = pg_temp.brand(14) and p.platform = 'meta_business');
end $$;
select is(pg_temp.meta('status = ''request_sent''') || ' ' || pg_temp.of_meta(), 'ok 1 request_sent asked 08 at confirmed - -', 'the request is sent: by whom and when');
select is(pg_temp.meta('status = ''connected''', 'hos') || ' ' || pg_temp.of_meta(), 'ok 1 connected asked 08 at confirmed 05 at', 'confirmed by someone else, and who asked stays');
select is(pg_temp.meta('connected_by = null') || ' ' || pg_temp.meta('requested_at = now() - interval ''1 day''') || ' ' || pg_temp.meta('platform = ''linkedin'''), '42501 42501 42501', 'the stamps and the platform are not typed');
select is(pg_temp.act('am', format('insert into public.platform_access (brand_id, platform, status, connected_by) values (%L, ''youtube'', ''connected'', %L)', pg_temp.brand(14), pg_temp.id('bh'))), '42501', 'nor in a new row');
select is(pg_temp.meta('status = ''not_needed''') || ' ' || pg_temp.meta('status = ''not_needed'', not_needed_reason = ''They do not advertise''') || ' ' || pg_temp.of_meta(),
  'P0001 access_reason ok 1 not_needed asked 08 at confirmed - - They do not advertise', 'not needed says why, and is not a confirmed access');
select is(pg_temp.meta('status = ''not_requested''') || ' ' || pg_temp.of_meta(), 'ok 1 not_requested asked - - confirmed - -', 'and can start again');
select is(pg_temp.meta('status = ''shared''') || ' ' || pg_temp.act('am', format('insert into public.platform_access (brand_id, platform) values (%L, ''tiktok'')', pg_temp.brand(14))), '23514 23514',
  'only the known states and platforms');
select is((select string_agg(column_name::text, ' ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'platform_access'),
  'id brand_id platform status not_needed_reason requested_at requested_by connected_at connected_by created_at created_by updated_at updated_by', 'G-07: no column for a login or a password');

-- =====================================================================================================
-- 9. A second deal of a brand, and a client who comes back
-- =====================================================================================================
select pg_temp.deal(31, 'Mover 1 again', '{seo_ai_search}');
update public.brands set status = 'churned' where id = pg_temp.brand(11);
update public.opportunities set brand_id = pg_temp.brand(11) where id = pg_temp.did(31);
select is(pg_temp.move(31, 'onboarding'), 'ok 1', 'a former client signs again');
select is((select b.status || ' ' || (select count(*) from public.onboarding_items i where i.opportunity_id = pg_temp.did(31)) || ' ' || (select count(*) from public.onboarding_items i where i.brand_id = b.id)
             || ' ' || (select string_agg(p.platform, ',' order by p.platform) from public.platform_access p where p.brand_id = b.id) from public.brands b where b.id = pg_temp.brand(31)),
  'onboarding 10 20 google_analytics,meta_business,search_console', 'its brand is in onboarding, with a checklist of its own and the platforms SEO needs as well');
select is(pg_temp.move(31, 'active', 'am', true) like 'Finish the onboarding checklist first. Still open: Commercials, %', true, 'the first deal''s checklist does not open the gate of the second');
-- A new SOW version, signed during onboarding, brings the people of its departments.
insert into public.sows (id, opportunity_id, version, status, proposal_id, file_url, start_on, end_on)
select '74050000-0000-4000-8000-0000000000ff', pg_temp.did(31), 2, 'draft', p.id, 'https://drive.example/v2.pdf', '2027-02-01', '2028-01-31' from public.proposals p where p.opportunity_id = pg_temp.did(31);
select is((select (s.brand_id = pg_temp.brand(31))::text from public.sows s where s.id = '74050000-0000-4000-8000-0000000000ff'), 'true', 'a new SOW version is the brand''s');
select is(pg_temp.waits(31, 'signed_scope') like 'SOW version 2 is not approved yet.%', true, 'and until it is signed the scope is open');
insert into public.sow_items (sow_id, service_id, deliverable) select '74050000-0000-4000-8000-0000000000ff', id, 'Website' from public.services where code = 'web_development';
update public.departments set lead_person_id = pg_temp.id('oh') where code = 'tech';
update public.sows set status = 'signed', approved_by = pg_temp.id('bh'), approved_at = now(), signed_on = private.sales_today() where id = '74050000-0000-4000-8000-0000000000ff';
select is((select count(*)::int from public.brand_members m join public.departments d on d.id = m.department_id where m.brand_id = pg_temp.brand(31) and d.code = 'tech' and m.person_id = pg_temp.id('oh')), 1,
  'signed, it brings the lead of its department');
select is(pg_temp.of_item(31, 'signed_scope') || ' ' || pg_temp.of_item(31, 'owners_assigned'), 'done - now done - now', 'and both items are read again');

-- =====================================================================================================
-- 10. The brand's status follows its deals (review M-1)
-- =====================================================================================================
create function pg_temp.lose(n int, w text default 'am') returns text language sql as $$
  select pg_temp.act(w, format('update public.opportunities set stage = ''lost'', lost_reason = ''Test'' where id = %L', pg_temp.did(n)));
$$;
create function pg_temp.status(n int) returns text language plpgsql volatile as $$
begin
  return (select b.status::text from public.brands b where b.id = pg_temp.brand(n));
end $$;
create function pg_temp.close_all(n int) returns text language plpgsql volatile as $$
begin
  update public.onboarding_items set status = 'not_applicable', na_reason = 'Test' where opportunity_id = pg_temp.did(n) and status = 'pending';
  return '';
end $$;
select pg_temp.deal(41, 'Status One', '{social_media}');
select pg_temp.deal(42, 'Status Two', '{social_media}');
select pg_temp.deal(43, 'Status Three', '{social_media}');
select pg_temp.deal(44, 'Status Three', '{social_media}');
select is(pg_temp.move(41, 'onboarding') || ' ' || pg_temp.close_all(41) || pg_temp.move(41, 'active') || ' ' || pg_temp.status(41), 'ok 1 ok 1 active', 'a client is active');
update public.brands set status = 'churned' where id = pg_temp.brand(41);
select is(pg_temp.lose(41) || ' ' || pg_temp.status(41) || ', ' || pg_temp.move(41, 'active') || ' ' || pg_temp.status(41), 'ok 1 churned, ok 1 active',
  'M-1: a client who left and whose deal becomes active again is active again');
update public.brands set status = 'paused' where id = pg_temp.brand(41);
select is(pg_temp.move(41, 'nurture') || ' ' || pg_temp.move(41, 'active') || ' ' || pg_temp.status(41), 'ok 1 ok 1 paused', 'a paused brand stays paused until someone says otherwise');
select is(pg_temp.lose(41) || ' ' || pg_temp.status(41), 'ok 1 paused', 'and a deal that was active leaves its brand as it is when it is lost');
select is(pg_temp.move(42, 'onboarding') || ' ' || pg_temp.status(42) || ', ' || pg_temp.lose(42) || ' ' || pg_temp.status(42), 'ok 1 onboarding, ok 1 churned',
  'M-1: a deal lost before it was ever active leaves its brand churned');
select is(pg_temp.val('am', format('select string_agg(concat_ws('' '', what, old_value, ''to'', new_value, ''by'', who), '', '') from public.brand_changes(%L)', pg_temp.brand(42))),
  'status onboarding to churned by Harish T.', 'and the brand''s History says so, with who');
select is(pg_temp.move(42, 'onboarding') || ' ' || pg_temp.status(42), 'ok 1 onboarding', 'opened again, it is in onboarding again');
select is(pg_temp.move(42, 'nurture') || ' ' || pg_temp.lose(42) || ' ' || pg_temp.status(42), 'ok 1 ok 1 churned', 'lost from nurture is the same');
select is(pg_temp.move(43, 'onboarding'), 'ok 1', 'a brand with two deals');
update public.opportunities set brand_id = pg_temp.brand(43) where id = pg_temp.did(44);
select is(pg_temp.lose(43) || ' ' || pg_temp.status(43), 'ok 1 onboarding', 'M-1: while another deal of it is running, it keeps its status');
select is(pg_temp.lose(44) || ' ' || pg_temp.status(44), 'ok 1 churned', 'with the last one lost, it is churned');
select pg_temp.deal(45, 'Linked And Lost', '{social_media}');
update public.opportunities set brand_id = 'b0000000-0000-4000-8000-000000000002' where id = pg_temp.did(45);
select is(pg_temp.move(45, 'onboarding') || ' ' || pg_temp.lose(45) || ' ' || pg_temp.status(45), 'ok 1 ok 1 active', 'a brand that was active before stays active');

-- =====================================================================================================
-- 11. The rest of the review
-- =====================================================================================================
-- M-3. People who left: not added as a lead, and not counted as one.
insert into public.people (id, work_email, full_name, role, employment_status, unit_id, department_id)
select ('a2050000-0000-4000-8000-00000000000' || n)::uuid, 'lead' || n || '.t205@kigantoglobal.test', 'Lead ' || n, 'team_lead', 'active', d.unit_id, d.id
from (values (2, 'seo'), (3, 'influencer')) v(n, code) join public.departments d on d.code = v.code;
update public.departments d set lead_person_id = v.id::uuid from (values ('seo', 'a2050000-0000-4000-8000-000000000002'), ('influencer', 'a2050000-0000-4000-8000-000000000003')) v(code, id) where d.code = v.code;
update public.people set employment_status = 'exited', exit_on = private.sales_today() - 1 where id = 'a2050000-0000-4000-8000-000000000002';
select pg_temp.deal(51, 'Leads Who Left', '{seo_ai_search,influencer_pr}');
select is(pg_temp.move(51, 'onboarding'), 'ok 1', 'two departments, one lead has left');
select is((select string_agg(right(person_id::text, 1), ' ') from public.brand_members where brand_id = pg_temp.brand(51) and role_on_brand = 'team_lead'), '3', 'M-3: a lead who left is not added to the brand');
select is(pg_temp.waits(51, 'owners_assigned'), 'Still missing: a Team Lead for SEO and AI search.', 'and the department shows as missing');
update public.people set employment_status = 'exited', exit_on = private.sales_today() - 1 where id = 'a2050000-0000-4000-8000-000000000003';
select is(pg_temp.waits(51, 'owners_assigned'), 'Still missing: a Team Lead for Influencer and PR, a Team Lead for SEO and AI search.', 'M-3: one who leaves later no longer counts');
-- M-3. A link that is not theirs to take off; a SOW that is not the brand's yet.
update public.people set employment_status = 'active', exit_on = null, auth_user_id = id where id = 'a2050000-0000-4000-8000-000000000001';
select pg_temp.deal(52, 'Linked By The Head', '{social_media}', 'am2');
select is(pg_temp.act('hos', format('select public.link_deal_brand(%L, ''b0000000-0000-4000-8000-000000000001'', null)', pg_temp.did(52)))
  || ', ' || pg_temp.act('am2', format('select public.link_deal_brand(%L, null, ''b0000000-0000-4000-8000-000000000001'')', pg_temp.did(52)))
  || ', ' || (pg_temp.brand(52) = 'b0000000-0000-4000-8000-000000000001')::text, 'ok 1, 42501 brand_link, true', 'M-3: a deal is not taken off a brand one does not write');
update public.sows set reporting_cadence = 'Weekly' where id = pg_temp.sid(52);
select is((select coalesce(brand_id::text, 'none') from public.sows where id = pg_temp.sid(52)), 'none', 'M-3: before onboarding its SOW is not the brand''s, so the link can still change');
-- M-2. The brand gets the deal's new Account Manager: what is open goes with it, what is closed stays.
select pg_temp.deal(53, 'Handed Over', '{social_media}');
select is(pg_temp.move(53, 'onboarding') || ' ' || pg_temp.item(53, 'goals', 'status = ''done''') || ' ' || pg_temp.item(53, 'timeline', format('owner_id = %L', pg_temp.id('tl'))), 'ok 1 ok 1 ok 1', 'an onboarding under way');
select is(pg_temp.act('hos', format('update public.brands set account_manager_id = ''a2050000-0000-4000-8000-000000000001'' where id = %L', pg_temp.brand(53))), 'ok 1', 'the brand is handed over');
select is((select string_agg(i.item_code || ' ' || right(i.owner_id::text, 2), ', ' order by i.item_code) from public.onboarding_items i where i.opportunity_id = pg_temp.did(53) and i.item_code in ('goals', 'timeline', 'cadence', 'kickoff')),
  'cadence 01, goals 08, kickoff 01, timeline 09', 'M-2: open items of the old Account Manager go to the new one; closed ones and other people''s stay');
-- L-1. The company name.
select pg_temp.deal(54, 'Named Once', '{social_media}');
create function pg_temp.name(n int, p_name text, w text, p_msg boolean default false) returns text language sql as $$
  select pg_temp.act(w, format('update public.opportunities set company_name = %L where id = %L', p_name, pg_temp.did(n)), p_msg);
$$;
select is(pg_temp.name(54, 'Demo Foods', 'exec') || ', ' || pg_temp.name(54, 'Demo Foods', 'am') || ', ' || pg_temp.name(54, 'Demo Foods', 'ops'), '42501 company_name, 42501 company_name, 42501 company_name',
  'L-1: with a signed SOW a Sales executive, the Account Manager and Sales Ops no longer change the company name');
select is(pg_temp.name(54, 'Demo Foods', 'exec', true), 'The SOW is signed, so only the Founder, the Business Head or the Head of Sales changes the company name.', 'it says who does (P2-T11)');
select is(pg_temp.name(54, 'Named Twice', 'bh') || ', ' || pg_temp.name(54, 'Named Once', 'hos') || ', ' || pg_temp.name(54, 'Named Once', 'exec'), 'ok 1, ok 1, ok 1',
  'the Business Head and the Head of Sales do, and saving the same name is no change');
update public.sows set status = 'draft', approved_at = null, approved_by = null, signed_on = null where id = pg_temp.sid(54);
select is(pg_temp.name(54, 'Named Freely', 'exec'), 'ok 1', 'before that, everyone who writes the deal does');
-- L-2. The state of the contract, to people without contracts.
insert into public.contracts (brand_id, opportunity_id, pricing_model, start_on, end_on, monthly_fee, one_time_fee, term_months)
values (pg_temp.brand(53), pg_temp.did(53), 'retainer', '2027-02-01', '2028-01-31', 9000000, 0, 12);
select is(pg_temp.waits(53, 'commercials', 'ops') || ' ' || pg_temp.waits(53, 'commercials', 'tl'), 'The contract is not as agreed yet. The contract is not as agreed yet.', 'L-2: someone without contracts reads no more than that');
select is(left(pg_temp.waits(53, 'commercials', 'hos'), 23), 'The fee on the contract', 'the Head of Sales reads what differs');
-- L-3. A client who was active before: an old tick does not open the gate from nurture either.
select pg_temp.deal(55, 'Back Again', '{social_media}');
select is(pg_temp.move(55, 'onboarding') || ' ' || pg_temp.close_all(55) || pg_temp.move(55, 'active') || ' ' || pg_temp.move(55, 'onboarding'), 'ok 1 ok 1 ok 1', 'active once, then onboarded again');
update public.onboarding_items set status = 'pending' where opportunity_id = pg_temp.did(55) and item_code in ('contacts', 'final_review');
insert into public.brand_contacts (id, brand_id, name, is_primary, is_approver, receives_daily_report) values ('2c050000-0000-4000-8000-000000000055', pg_temp.brand(55), 'Client', true, true, true);
select is(pg_temp.of_item(55, 'contacts') || ' ' || pg_temp.item(55, 'final_review', 'status = ''done''') || ' ' || pg_temp.move(55, 'nurture'), 'done - now ok 1 ok 1', 'all closed, then put aside');
select is(pg_temp.act('am', 'select public.set_brand_contact_archived(''2c050000-0000-4000-8000-000000000055'', true, null, true)') || ' ' || pg_temp.move(55, 'active', 'am', true),
  'ok 1 Finish the onboarding checklist first. Still open: Contacts.', 'L-3: the records are read, not the old tick');
-- L-7. Who gave the reason.
select is(pg_temp.item(53, 'cadence', 'status = ''not_applicable'', na_reason = ''First''', 'bh') || ' ' || pg_temp.of_item(53, 'cadence') || ', '
  || pg_temp.item(53, 'cadence', 'na_reason = ''Second''', 'hos') || ' ' || pg_temp.of_item(53, 'cadence') || ', ' || pg_temp.item(53, 'cadence', 'due_on = private.sales_today()', 'bh') || ' ' || pg_temp.of_item(53, 'cadence'),
  'ok 1 not_applicable 02 now First, ok 1 not_applicable 05 now Second, ok 1 not_applicable 05 now Second', 'L-7: a new reason is its writer''s; another day is not');
-- L-8. Back after a long time.
update public.onboarding_items set due_on = private.sales_today() - 90 where opportunity_id = pg_temp.did(53) and item_code in ('kickoff', 'contacts', 'goals');
update public.onboarding_items set due_on = private.sales_today() + 2 where opportunity_id = pg_temp.did(53) and item_code = 'timeline';
update public.contracts set monthly_fee = 10000000 where opportunity_id = pg_temp.did(53);
select is(pg_temp.move(53, 'nurture', 'hos') || ' ' || pg_temp.move(53, 'onboarding', 'hos'), 'ok 1 ok 1', 'put aside and back');
select is((select string_agg(item_code || ' ' || coalesce((due_on - private.sales_today())::text, 'no day'), ', ' order by item_code) from public.onboarding_items
           where opportunity_id = pg_temp.did(53) and item_code in ('kickoff', 'contacts', 'goals', 'timeline')),
  'contacts 7, goals -90, kickoff no day, timeline 2', 'L-8: open items whose day has passed get a new one; closed ones and days still to come stay');
-- L-9. One of our own brands.
select pg_temp.deal(56, 'Own Brand', '{social_media}');
insert into public.contracts (brand_id, opportunity_id, pricing_model, start_on, end_on, monthly_fee, one_time_fee, term_months)
values ('b0000000-0000-4000-8000-000000000006', pg_temp.did(56), 'retainer', '2027-02-01', '2028-01-31', 10000000, 0, 12);
select is(pg_temp.move(56, 'onboarding', 'hos', true), 'This deal, its contract or its SOW is on one of our own brands. Put it on a client brand first.', 'L-9: a client deal does not get one of our own brands through its contract');

-- L-4. A record that changes takes the deal's row lock first, and leaves the checklist alone when a move to active got there
-- before it. In one session: the lock function is replaced by one that says so (two real sessions: build report).
select is(pg_temp.item(53, 'cadence', 'status = ''pending''', 'hos') || ' ' || pg_temp.of_item(53, 'contacts'), 'ok 1 pending - -', 'a client without contacts');
create temp table held (deal uuid) on commit drop;
create or replace function private.hold_deal(p_opportunity uuid) returns public.opp_stage language sql volatile security definer set search_path = public, pg_temp as $$
  insert into pg_temp.held values (p_opportunity);
  select 'active'::public.opp_stage;
$$;
insert into public.brand_contacts (brand_id, name, is_primary, is_approver, receives_daily_report) values (pg_temp.brand(53), 'Late Client', true, true, true);
select is((select count(*) from held where deal = pg_temp.did(53)) || ' ' || pg_temp.of_item(53, 'contacts'), '1 pending - -', 'L-4: the deal is held, and a checklist that was closed meanwhile is not touched');

select * from finish();
rollback;
