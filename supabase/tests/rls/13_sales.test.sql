-- P1-T03: Sales module RLS for the 14 seeded users (docs/04 §3 Sales pipeline row; §6 proposal fees;
-- lead contact details).
--   opportunities, opportunity_stage_history, calls, growth_plans, proposals, proposal_follow_ups,
--   onboarding_items
-- Fictional rows only, inside a rolled-back transaction.
begin;
select plan(63);

-- ---- sign-in -----------------------------------------------------------------------------------------
-- The seeded people have auth_user_id null. Inside this transaction each one is linked to a fictional
-- auth user id equal to their person id. pg_temp.run_as(person, sql) signs in as that person
-- (request.jwt.claims {"sub": person, "role": "authenticated"} and SET LOCAL ROLE authenticated), runs
-- the statement, always rolls it back, returns to postgres, and answers with the number of rows the
-- statement read or changed, or its SQLSTATE (42501 = refused). pg_temp.matrix(sql) does this for
-- the 14 seeded users in this order: founder, bh (Business Head), dmh (Digital Marketing Head),
-- oh (Operations Head), hos (Head of Sales), exec (Sales executive), ops (Sales Ops),
-- am (Account Manager), tl (Team Lead, social media), emp (Employee, social media), hr, talent,
-- fin (Finance), admin (Portal Admin).
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

-- The same answer v for all 14 users.
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');


-- ---- fixtures the seed lacks (fictional) ---------------------------------------------------------------
-- The seeded leads have contact_email but no contact_phone: give every one a fictional phone.
update public.opportunities set contact_phone = '+91-00000-3' || right(code, 4)
where id::text like 'c0000000-0000-4000-8000-00000000000%';
insert into public.opportunity_stage_history (id, opportunity_id, from_stage, to_stage, changed_by, changed_at) values
  ('76000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'contacted', 'c1',
   'a0000000-0000-4000-8000-000000000006', now() - interval '4 days'),
  ('76000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000005', 'c2', 'growth_plan',
   'a0000000-0000-4000-8000-000000000005', now() - interval '5 days');
-- CL1: a C1 call on OPP-0002 (owner: Sales executive). CL2: an account review on test-threads (owner: AM).
insert into public.calls (id, opportunity_id, brand_id, kind, scheduled_at, owner_id) values
  ('76100000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', null, 'c1',
   now() + interval '1 day', 'a0000000-0000-4000-8000-000000000006'),
  ('76100000-0000-4000-8000-000000000002', null, 'b0000000-0000-4000-8000-000000000002', 'account_review',
   now() + interval '2 days', 'a0000000-0000-4000-8000-000000000008');
-- G1: the growth plan for OPP-0005, prepared by the social media Team Lead (a brief), presented by
-- the Head of Sales.
insert into public.growth_plans (id, opportunity_id, version, prepared_by, presented_by, summary) values
  ('76200000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000005', 1,
   'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000005', 'Fictional growth plan (T03 test)');
-- P1: OPP-0006, prepared by the Team Lead. P2: OPP-0002 (no AM yet), prepared by the Sales executive.
insert into public.proposals (id, opportunity_id, version, status, prepared_by, value, monthly_value, term_months) values
  ('76300000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 1, 'sent',
   'a0000000-0000-4000-8000-000000000009', 18000000, 1500000, 12),
  ('76300000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 1, 'drafting',
   'a0000000-0000-4000-8000-000000000006', 9600000, 800000, 12);
insert into public.proposal_follow_ups (id, proposal_id, channel, outcome) values
  ('76400000-0000-4000-8000-000000000001', '76300000-0000-4000-8000-000000000001', 'email', 'Shared the revised deck (T03 test)');
-- O1: sample-skincare (AM Harish). O2: demo-internal-lab (AM: the DMH).
insert into public.onboarding_items (id, brand_id, item_code, label) values
  ('76500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 't03_kickoff', 'Kick-off call (T03 test)'),
  ('76500000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', 't03_access', 'Access checklist (T03 test)');

-- ---- reads -------------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.opportunities'),
  'founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 8 | admin 0',
  'opportunities: Founder, Business Head, Head of Sales, Sales Ops, Finance all; Sales executive own; AM assigned; Team Lead none');
select is(pg_temp.matrix('select 1 from public.opportunities_public where contact_email is not null'),
  'founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunities.contact_email: the people who work the lead; not Finance');
select is(pg_temp.matrix('select 1 from public.opportunities_public where contact_phone is not null'),
  'founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunities.contact_phone: the people who work the lead; not Finance');
select is(pg_temp.matrix('select 1 from public.opportunity_stage_history'),
  'founder 10 | bh 10 | dmh 0 | oh 0 | hos 10 | exec 7 | ops 10 | am 7 | tl 0 | emp 0 | hr 0 | talent 0 | fin 10 | admin 0',
  'opportunity_stage_history: same as the opportunity (the 2 above and, since P2-T02, the first row of each of the 8 deals)');
select is(pg_temp.matrix('select 1 from public.calls'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 1 | ops 2 | am 1 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0',
  'calls: same as the opportunity (sales call) or the brand (account review)');
select is(pg_temp.matrix('select 1 from public.growth_plans'),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'growth_plans: same as the opportunity, plus its preparer (Team Lead or AM) and its presenter (AM or Sales executive)');
select is(pg_temp.matrix('select 1 from public.proposals'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 2 | ops 2 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'proposals: same as the opportunity, plus its preparer when a Team Lead, AM or Sales executive');
select is(pg_temp.matrix('select 1 from public.proposals_public where value is not null'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'proposals.value: Founder, Business Head, Head of Sales, Finance, the AM, and the Team Lead who prepared P1; not the Sales executive who prepared P2 (round 2, H1; §6)');
select is(pg_temp.matrix('select 1 from public.proposals_public where monthly_value is not null'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'proposals.monthly_value: Founder, Business Head, Head of Sales, Finance, the AM, and the Team Lead who prepared it');
select is(pg_temp.matrix('select 1 from public.proposal_follow_ups'),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'proposal_follow_ups: same as the proposal');
select is(pg_temp.matrix('select 1 from public.onboarding_items'),
  'founder 2 | bh 2 | dmh 1 | oh 0 | hos 2 | exec 0 | ops 2 | am 2 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0',
  'onboarding_items: same as the brand');

-- ---- hidden columns are not selectable from the base tables, by anyone ---------------------------------
select is(pg_temp.matrix('select contact_email from public.opportunities'), pg_temp.everyone('42501'),
  'opportunities.contact_email: refused on the base table for all 14');
select is(pg_temp.matrix('select contact_phone from public.opportunities'), pg_temp.everyone('42501'),
  'opportunities.contact_phone: refused on the base table for all 14');
select is(pg_temp.matrix('select value from public.proposals'), pg_temp.everyone('42501'),
  'proposals.value: refused on the base table for all 14');
select is(pg_temp.matrix('select monthly_value from public.proposals'), pg_temp.everyone('42501'),
  'proposals.monthly_value: refused on the base table for all 14');

-- ---- writes (each one rolled back) -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.opportunities (code, company_name, source, owner_id)
                             values ('OPP-T03A', 'T03 Lead Company', 'website', 'a0000000-0000-4000-8000-000000000006') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'opportunities insert (a lead owned by the Sales executive): Business Head, Head of Sales, Sales Ops, that executive (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.opportunities (code, company_name, source, account_manager_id)
                             values ('OPP-T03B', 'T03 Upsell Company', 'referral', 'a0000000-0000-4000-8000-000000000008') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'opportunities insert (an upsell assigned to the AM): Business Head, Head of Sales, that AM (Sales Ops refused since P1-T04b: spec account_manager_id @sales_head) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.opportunities set next_action = 'T03' where id = 'c0000000-0000-4000-8000-000000000003' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunities update (OPP-0003): Business Head, Head of Sales, Sales Ops, owner, AM; Founder and Finance read only (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.opportunities set next_action = 'T03' where id = 'c0000000-0000-4000-8000-000000000005' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunities update (OPP-0005, owned by the Head of Sales): not the Sales executive (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000005'
                             where id = 'c0000000-0000-4000-8000-000000000003' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 42501 | ops 1 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunities update (hand OPP-0003 to another owner): Sales Ops, the Head of Sales, the Business Head (P2-T09: no longer the Account Manager; spec owner_id @sales_ops/sales_head) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.opportunity_stage_history (opportunity_id, to_stage)
                             values ('c0000000-0000-4000-8000-000000000003', 'c2') returning id $q$),
  pg_temp.everyone('42501'), 'opportunity_stage_history insert: nobody signed in (the stage trigger writes it)');
select is(pg_temp.matrix($q$ update public.opportunity_stage_history set note = 'T03' where id = '76000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'opportunity_stage_history update (the note): who edits the opportunity (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.calls (brand_id, kind, scheduled_at, owner_id)
                             values ('b0000000-0000-4000-8000-000000000002', 'account_review', now(), 'a0000000-0000-4000-8000-000000000008') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'calls insert (account review on test-threads): the brand''s writers');
select is(pg_temp.matrix($q$ insert into public.calls (opportunity_id, kind, scheduled_at)
                             values ('c0000000-0000-4000-8000-000000000002', 'c1', now()) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'calls insert (C1 on OPP-0002): who edits the opportunity (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.growth_plans set summary = 'T03' where id = '76200000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'growth_plans update: who edits the opportunity; the preparing Team Lead reads only (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.proposals (opportunity_id, version, value)
                             values ('c0000000-0000-4000-8000-000000000006', 2, 19000000) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'proposals insert with a price (OPP-0006): who edits the opportunity, but not Sales Ops (P2-T02 review M-1) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.proposals (opportunity_id, version)
                             values ('c0000000-0000-4000-8000-000000000006', 2) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'proposals insert without a price (OPP-0006): who edits the opportunity (P2-T11: the Founder too)');
-- P1-T04b: approving (status approved, approved_at) is public.approve_proposal()'s; the row's writers
-- are shown here with an ordinary column (27_column_guards tests the approval).
select is(pg_temp.matrix($q$ update public.proposals set file_url = 'https://example.test/p1'
                             where id = '76300000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'proposals update: who edits the opportunity; the Founder reads only (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.proposal_follow_ups (proposal_id, channel, outcome)
                             values ('76300000-0000-4000-8000-000000000001', 'call', 'T03 follow-up') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'proposal_follow_ups insert: who edits the opportunity (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.onboarding_items set status = 'done' where id = '76500000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'onboarding_items update (sample-skincare): the brand''s writers');
select is(pg_temp.matrix($q$ update public.onboarding_items set status = 'done' where id = '76500000-0000-4000-8000-000000000002' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'onboarding_items update (demo-internal-lab): its writers, its AM included (the DMH until P1-T04b); the Team Lead cannot (§3 Brands)');
select is(pg_temp.matrix($q$ insert into public.onboarding_items (brand_id, item_code, label)
                             values ('b0000000-0000-4000-8000-000000000003', 't03_extra', 'T03 extra') returning id $q$),
  pg_temp.everyone('42501'), 'onboarding_items insert: nobody signed in (generated when onboarding starts)');
select is(pg_temp.matrix($q$ delete from public.opportunities where id = 'c0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'opportunities delete: refused for all 14 (G-02)');

-- =====================================================================================================
-- Round 2 (security H1, L4, M1): person columns give reach only to the role they are meant for;
-- accessors answer only for rows the caller sees; a call's parents must be visible to its writer
-- =====================================================================================================
-- steer(writer, write, viewer, read): the writer's statement is kept while the viewer runs the read,
-- then both are undone. Answer: '<rows the write changed, or its SQLSTATE> then <rows the read saw>'.
create function pg_temp.steer(w uuid, wq text, v uuid, rq text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', w, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute wq;
      get diagnostics n = row_count;
      res := n::text;
    exception when others then res := sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    res := res || ' then ' || pg_temp.run_as(v, rq);
    raise exception using errcode = 'XT004', message = res;  -- undo the write
  exception when sqlstate 'XT004' then
    res := sqlerrm;
  end;
  return res;
end $$;

-- ---- H1: steering account_manager_id, owner_id, prepared_by, presented_by ------------------------------
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set account_manager_id = public.current_person_id() where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000007', 'select 1 from public.proposals_public where value is not null'),
  '42501 then 0', 'H1 (security H1a): Sales Ops makes itself AM of OPP-0006 and still sees no proposal value (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set account_manager_id = public.current_person_id() where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000007', 'select 1 from public.proposals pr, private.proposals_hidden(pr.id) h where h.monthly_value is not null'),
  '42501 then 0', 'H1 (security H1a): ... nor through private.proposals_hidden');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000006', $q$ update public.opportunities set account_manager_id = public.current_person_id() where owner_id = public.current_person_id() $q$,
                        'a0000000-0000-4000-8000-000000000006', 'select 1 from public.proposals_public where value is not null'),
  '42501 then 0', 'H1 (security H1b): the Sales executive makes itself AM of its six leads and still sees no proposal value (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.proposals set prepared_by = public.current_person_id() where id = '76300000-0000-4000-8000-000000000001' $q$,
                        'a0000000-0000-4000-8000-000000000007', 'select 1 from public.proposals_public where value is not null'),
  '42501 then 0', 'H1 (security H1c): Sales Ops names itself preparer of P1 and still sees no value (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000006', $q$ update public.proposals set prepared_by = public.current_person_id()
                                   where opportunity_id in (select id from public.opportunities where owner_id = public.current_person_id()) $q$,
                        'a0000000-0000-4000-8000-000000000006', 'select 1 from public.proposals_public where value is not null'),
  '42501 then 0', 'H1 (security H1d): the Sales executive names itself preparer of its proposals and still sees no value (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000005' where code = 'OPP-0002' $q$,
                        'a0000000-0000-4000-8000-000000000006', 'select 1 from public.proposals'),
  '1 then 2', 'H1: the Sales executive who prepared P2 keeps the row after Sales Ops moves OPP-0002 away (spec: prepared_by am/sales)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000005' where code = 'OPP-0002' $q$,
                        'a0000000-0000-4000-8000-000000000006', 'select 1 from public.proposals_public where value is not null'),
  '1 then 0', 'H1: ... but never the values, which stay with the fee audience and a preparing Team Lead');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set account_manager_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.proposals_public where value is not null'),
  '42501 then 0', 'H1 (security B7): Sales Ops names the Portal Admin AM of OPP-0006: no proposal value for the Portal Admin (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set account_manager_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities_public where contact_email is not null or contact_phone is not null'),
  '42501 then 0', 'H1 (security B7): ... no lead contact for the Portal Admin');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set account_manager_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities'),
  '42501 then 0', 'H1: ... and not even the opportunity row');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities_public where contact_email is not null'),
  'P0001 then 0', 'H1: Sales Ops names the Portal Admin owner of OPP-0006: no lead contact (P2-T09: the write itself is refused)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities'),
  'P0001 then 0', 'H1 (round 3, QA D5): ... and not the opportunity row itself');
-- P2-T09: the write above is refused, so the read rule is tested on a deal that has such an owner all the same.
update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000014' where code = 'OPP-0006';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities')
          || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', 'select 1 from public.opportunities_public where contact_email is not null'), '00',
  'H1: a deal owned by the Portal Admin all the same: neither the row nor the contact (owner counts for a Sales executive only)');
update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000010' where code = 'OPP-0006';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010', 'select 1 from public.opportunities'), '0', 'H1: ... nor for an Employee');
update public.opportunities set owner_id = 'a0000000-0000-4000-8000-000000000006' where code = 'OPP-0006';
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.proposals set prepared_by = 'a0000000-0000-4000-8000-000000000014' where id = '76300000-0000-4000-8000-000000000001' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.proposals_public'),
  '42501 then 0', 'H1: Sales Ops names the Portal Admin preparer of P1: no proposal row (preparer counts for a Team Lead, AM or Sales executive only) (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000006', $q$ update public.proposals set prepared_by = 'a0000000-0000-4000-8000-000000000014' where id = '76300000-0000-4000-8000-000000000002' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.proposals_public'),
  '42501 then 0', 'H1: the Sales executive names the Portal Admin preparer of P2: no proposal row (the write itself is refused since P1-T04b: 42501)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.growth_plans set presented_by = 'a0000000-0000-4000-8000-000000000014' where id = '76200000-0000-4000-8000-000000000001' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.growth_plans'),
  '1 then 0', 'H1: Sales Ops names the Portal Admin presenter of G1: no growth plan (presenter counts for an AM or Sales executive only)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000007', $q$ update public.calls set owner_id = 'a0000000-0000-4000-8000-000000000014' where id = '76100000-0000-4000-8000-000000000001' $q$,
                        'a0000000-0000-4000-8000-000000000014', 'select 1 from public.calls'),
  '1 then 0', 'H1: Sales Ops names the Portal Admin owner of CL1: no call (owner counts for a Sales executive or an AM only)');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000005', $q$ update public.opportunities set account_manager_id = 'a0000000-0000-4000-8000-000000000008' where code = 'OPP-0002' $q$,
                        'a0000000-0000-4000-8000-000000000008', 'select 1 from public.proposals_public where value is not null'),
  '1 then 2', 'control: an Account Manager assigned to OPP-0002 (by the Head of Sales: Sales Ops no longer sets the AM, P1-T04b) sees its value (P2) besides P1');

-- ---- L4: an accessor never answers for a row the caller cannot select ---------------------------------
-- OPP-0002 is linked to demo-foods (the AM's brand) but not assigned to the AM: the AM cannot select P2.
update public.opportunities set brand_id = 'b0000000-0000-4000-8000-000000000001' where code = 'OPP-0002';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000008', 'select 1 from public.proposals where id = ''76300000-0000-4000-8000-000000000002'''), '0',
  'L4 setup: the AM of OPP-0002''s brand does not see P2');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ select 1 from private.proposals_hidden('76300000-0000-4000-8000-000000000002') $q$), '0',
  'L4 (security H7): private.proposals_hidden returns nothing for P2 to that AM (before: the value)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ select 1 from private.proposals_hidden('76300000-0000-4000-8000-000000000001') where value is not null $q$), '1',
  'control: the same accessor gives the AM the value of P1 (OPP-0006, assigned)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000006', $q$ select 1 from private.opportunities_hidden('c0000000-0000-4000-8000-000000000005') $q$), '0',
  'L4: private.opportunities_hidden returns nothing to the Sales executive for a lead it does not own');
update public.opportunities set brand_id = null where code = 'OPP-0002';

-- ---- M1: the writer of a call must be able to edit every parent it names (security M1, QA D3) -------
select is(pg_temp.matrix($q$ insert into public.calls (opportunity_id, brand_id, kind, scheduled_at)
                             values ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'c1', now()) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'M1 (security H5d): a call on OPP-0002 filed under placeholder-fitness: only the Business Head and the Head of Sales, who edit both (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.calls (opportunity_id, brand_id, kind, scheduled_at)
                             values ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'account_review', now()) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'M1 (security H5e): a demo-foods call tied to OPP-0001: refused to the AM, who cannot edit that opportunity (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.calls (opportunity_id, brand_id, kind, scheduled_at)
                             values ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', 'sales_call', now()) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'M1 (QA W34): OPP-0002 tied to demo-internal-lab: refused to the executive, Sales Ops and the Founder, who each edit one side only (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.calls set opportunity_id = 'c0000000-0000-4000-8000-000000000001'
                             where id = '76100000-0000-4000-8000-000000000002' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'M1: re-pointing the test-threads review to OPP-0001 needs both sides: refused to the AM and the Founder (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.growth_plans (opportunity_id, version, summary)
                             values ('c0000000-0000-4000-8000-000000000006', 2, 'R2 plan') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'growth_plans insert (OPP-0006) with RETURNING: who edits the opportunity (QA D1) (P2-T11: the Founder too)');

-- ---- an exited person sees nothing (docs/04 §8 item 7) ------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000006';
select is(pg_temp.matrix('select 1 from public.opportunities'),
  'founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 0 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 8 | admin 0',
  'opportunities: the exited Sales executive reads nothing');

select * from finish();
rollback;
