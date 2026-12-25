-- P2-T02: the sales flow (20261225020100_06_triggers_sales). Every write below runs as a signed-in person
-- through the table (what the Data API does), so each gate is shown to hold without the RPCs.
--   1  a deal from lead to active, blocked at each gate; history; days in stage
--   2  going round the gates: skipping, nurture, lost, system columns, borrowed evidence
--   3  the billing rule: computed values, who may approve
--   4  approvals hold for what the approver saw (proposal, contract, service lines)
--   5  contracts: signed and active below the rule
--   6  who may do what
begin;
select plan(66);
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
create function pg_temp.stage(p_to text, p_deal uuid default 'c2020000-0000-4000-8000-000000000001', w text default 'am', p_msg boolean default false)
  returns text language sql as $$
  select pg_temp.act(w, format('update public.opportunities set stage = %L where id = %L', p_to, p_deal), p_msg);
$$;
create function pg_temp.form(k text) returns jsonb language sql as $$
  select jsonb_object_agg(f.key, 'Answer') from public.sales_call_form(k::public.call_kind) f;
$$;

-- =====================================================================================================
-- 1. Lead to active
-- =====================================================================================================
select is(pg_temp.act('hos', $q$ insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, services_interested)
    values ('c2020000-0000-4000-8000-000000000001', 'TYPED', 'Fictional Deal', 'website', 'a0000000-0000-4000-8000-000000000006',
            'a0000000-0000-4000-8000-000000000008', '{social_media,seo_ai_search}') $q$), 'ok 1', 'the Head of Sales adds a lead');
select is((select (code ~ '^OPP-[0-9]{4,}$')::text || ' ' || stage || ' ' || (stage_entered_at = now())::text || ' ' || (owner_assigned_at = now())::text
           from public.opportunities where id = 'c2020000-0000-4000-8000-000000000001'),
  'true lead true true', 'its code, stage date and assignment time are the system''s');
select is(pg_temp.act('hos', $q$ insert into public.opportunities (code, company_name, source, stage) values ('X', 'Y', 'website', 'onboarding') $q$),
  'P0001 stage_order', 'a deal is never added past lead');
select is(pg_temp.stage('contacted') || ', ' || pg_temp.stage('c1'), 'ok 1, ok 1', 'contacted and C1 need nothing');
select is(pg_temp.stage('c2', p_msg => true), 'Record the C1 call as completed first.', 'C2 waits for the C1 call');
select is(pg_temp.act('am', $q$ insert into public.calls (id, opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
    values ('76120000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000001', 'c1', now() - interval '1 hour',
            now() - interval '1 hour', 'completed', 'a0000000-0000-4000-8000-000000000008', '{"goals": "Growth", "budget": "  "}') $q$),
  'ok 1', 'the AM records C1 with a half-filled form');
select is(pg_temp.stage('c2', p_msg => true),
  'Complete the C1 form first. Still empty: Needs, Services, Current setup, Audience, Budget, Timeline, Decision-maker, Next step.',
  'an incomplete C1 form blocks C2, and the message names the empty fields');
select is(pg_temp.act('am', $q$ update public.calls set notes_complete = true where id = '76120000-0000-4000-8000-000000000001' $q$),
  '42501', 'notes_complete is not typed by hand');
select is(pg_temp.act('am', format('update public.calls set notes = %L where id = %L', pg_temp.form('c1'), '76120000-0000-4000-8000-000000000001'))
  || ' ' || pg_temp.now_is($r$ select notes_complete::text || ' ' || (notes_submitted_at = now())::text from public.calls where id = '76120000-0000-4000-8000-000000000001' $r$),
  'ok 1 true true', 'a full form is complete, and the time is kept');
select is(pg_temp.stage('growth_plan', p_msg => true), 'Record the C2 call as completed first.', 'skipping C2 needs C2 all the same');
select is(pg_temp.stage('c2'), 'ok 1', 'with the C1 form complete the deal moves to C2');
select is(pg_temp.act('am', format($q$ insert into public.calls (opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
    values ('c2020000-0000-4000-8000-000000000001', 'c2', now(), now(), 'completed', 'a0000000-0000-4000-8000-000000000008', %L) $q$, pg_temp.form('c2')))
  || ', ' || pg_temp.stage('growth_plan'), 'ok 1, ok 1', 'C2 held with its form: growth plan');
select is(pg_temp.act('am', $q$ insert into public.growth_plans (opportunity_id, summary) values ('c2020000-0000-4000-8000-000000000001', 'Plan') $q$)
  || ', ' || pg_temp.stage('proposal'), 'ok 1, P0001 stage_gate', 'a draft growth plan is not enough');
select is(pg_temp.act('am', $q$ update public.growth_plans set status = 'presented', presented_on = current_date - 1 where opportunity_id = 'c2020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.stage('proposal'), 'ok 1, ok 1', 'a presented one is');
select is(pg_temp.stage('pro_forma', p_msg => true), 'Send an approved proposal to the client first.', 'pro forma waits for a sent proposal');
-- 80,000 rupees a month for 12 months, two services: above both minimums.
select is(pg_temp.act('am', $q$ insert into public.proposals (id, opportunity_id, status, value, monthly_value, term_months, file_url)
    values ('76320000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000001', 'in_review', 96000000, 8000000, 12, 'https://drive.example/v1.pdf') $q$), 'ok 1', 'the AM sends a proposal for approval');
select is((select concat_ws(' ', version, services, below_billing_rule, review_requested_at = now(), approver_id = pg_temp.id('hos'))
           from public.proposals where id = '76320000-0000-4000-8000-000000000001'),
  '1 {social_media,seo_ai_search} f t t', 'it takes the deal''s services, is above the rule, and waits on the Head of Sales');
select is(pg_temp.stage('negotiation') || ', ' || pg_temp.stage('pro_forma'), 'P0001 stage_gate, P0001 stage_gate', 'an unsent proposal opens neither stage');
create temp table seen (k text primary key, v jsonb) on commit drop;
grant all on seen to authenticated;
insert into seen select 'p1', pg_temp.val('hos', $q$ select public.proposal_approval_values('76320000-0000-4000-8000-000000000001') $q$)::jsonb;
select is(pg_temp.act('hos', $q$ select public.approve_proposal('76320000-0000-4000-8000-000000000001', (select v from seen where k = 'p1')) $q$),
  'ok 1', 'the Head of Sales approves what they saw');
select is(pg_temp.act('am', $q$ update public.proposals set status = 'sent' where id = '76320000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', sent_at = now(), follow_up_due_on - work.local_date(now())) from public.proposals where id = '76320000-0000-4000-8000-000000000001' $r$),
  'ok 1 t 3', 'sent: the time is kept and the first follow-up is due in 3 days');
select is(pg_temp.act('am', $q$ insert into public.proposal_follow_ups (proposal_id, channel, outcome, next_follow_up_on)
                               values ('76320000-0000-4000-8000-000000000001', 'call', 'Thinking', current_date + 9) $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', last_follow_up_at = now(), follow_up_due_on - current_date) from public.proposals where id = '76320000-0000-4000-8000-000000000001' $r$),
  'ok 1 t 9', 'a follow-up moves the next follow-up date');
select is(pg_temp.stage('payment', p_msg => true), 'Move the deal to Pro forma first.', 'the money stages come one after the other');
select is(pg_temp.stage('pro_forma') || ', ' || pg_temp.stage('payment'), 'ok 1, ok 1', 'pro forma, then payment (the optional negotiation skipped)');
select is((select (won_at = now())::text from public.opportunities where id = 'c2020000-0000-4000-8000-000000000001'), 'true', 'payment sets won_at');
select is(pg_temp.stage('sow') || ', ' || pg_temp.stage('onboarding', p_msg => true),
  'ok 1, The client has not signed the SOW yet. Mark the SOW as signed before onboarding.', 'onboarding without a SOW is refused');
select is(pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, status, sent_on)
    values ('74020000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000001', 'sent', current_date) $q$)
  || ', ' || pg_temp.stage('onboarding') || ', ' || pg_temp.stage('onboarding', w => 'bh') || ', ' || pg_temp.stage('onboarding', w => 'hos'),
  'ok 1, P0001 stage_gate, P0001 stage_gate, P0001 stage_gate', 'an unsigned SOW is refused for the AM, the BH and the Head of Sales alike');
select throws_ok($q$ update public.opportunities set stage = 'onboarding' where id = 'c2020000-0000-4000-8000-000000000001' $q$,
  'P0001', null, 'and for the database owner (a job or an RPC)');
select is(pg_temp.act('am', $q$ update public.sows set status = 'signed' where id = '74020000-0000-4000-8000-000000000001' $q$),
  'P0001 sow_unsigned_fields', 'signed needs the date, the signatory and the file');
select is(pg_temp.act('am', $q$ update public.sows set status = 'signed', signed_on = current_date - 1, client_signatory = 'A Client',
                               signed_file_url = 'https://drive.example/sow.pdf' where id = '74020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.sows set signed_file_url = 'https://drive.example/other.pdf' where id = '74020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.sows set status = 'draft' where id = '74020000-0000-4000-8000-000000000001' $q$),
  'ok 1, P0001 sow_signed, P0001 sow_signed', 'once signed, the SOW no longer changes');
select is(pg_temp.stage('onboarding') || ', ' || pg_temp.stage('active'), 'ok 1, ok 1', 'with the signed SOW the deal goes to onboarding and active');
select is((select string_agg(to_stage::text, ' ' order by changed_at, created_at) from public.opportunity_stage_history
           where opportunity_id = 'c2020000-0000-4000-8000-000000000001'),
  'lead contacted c1 c2 growth_plan proposal pro_forma payment sow onboarding active', 'every move is in the history, once');
select is((select count(*)::text || ' ' || count(*) filter (where changed_by = pg_temp.id('am'))::text from public.opportunity_stage_history
           where opportunity_id = 'c2020000-0000-4000-8000-000000000001' and from_stage is not null), '10 10', 'with who moved it');
select is(pg_temp.act('am', $q$ update public.opportunity_stage_history set changed_at = now() - interval '9 days' where opportunity_id = 'c2020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.opportunity_stage_history set note = 'Kickoff agreed' where opportunity_id = 'c2020000-0000-4000-8000-000000000001' and to_stage = 'onboarding' $q$),
  '42501, ok 1', 'people add a note to the history and nothing else');

-- =====================================================================================================
-- 2. Going round the gates
-- =====================================================================================================
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage) values
  ('c2020000-0000-4000-8000-000000000002', 'OPP-T02B', 'Fictional Two', 'website', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'c1');
create function pg_temp.two(p_to text) returns text language sql as $$ select pg_temp.stage(p_to, 'c2020000-0000-4000-8000-000000000002') $$;
select is((select string_agg(s || '=' || pg_temp.act('am', format('update public.opportunities set stage = %L where id = %L', s, 'c2020000-0000-4000-8000-000000000002'), false, true), ', ' order by o)
           from unnest(array['c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment', 'sow', 'onboarding', 'active', 'review']) with ordinality x(s, o)),
  'c2=P0001 stage_gate, growth_plan=P0001 stage_gate, proposal=P0001 stage_gate, negotiation=P0001 stage_gate, pro_forma=P0001 stage_gate, '
  'payment=P0001 stage_order, sow=P0001 stage_order, onboarding=P0001 stage_order, active=P0001 stage_order, review=P0001 stage_order',
  'from C1 with nothing recorded, no later stage opens');
select is(pg_temp.two('nurture') || ', ' || pg_temp.two('onboarding') || ', ' || pg_temp.two('c2') || ', ' || pg_temp.two('c1'),
  'ok 1, P0001 stage_order, P0001 stage_gate, ok 1', 'nurture is not a way round: back only to where it was');
select is(pg_temp.two('lost'), 'P0001 lost_reason', 'lost needs a reason');
select is(pg_temp.act('am', $q$ update public.opportunities set stage = 'lost', lost_reason = E' \n\t' where id = 'c2020000-0000-4000-8000-000000000002' $q$),
  'P0001 lost_reason', 'a blank reason is no reason');
select is(pg_temp.act('am', $q$ update public.opportunities set stage = 'lost', lost_reason = 'Budget cut' where id = 'c2020000-0000-4000-8000-000000000002' $q$)
  || ' ' || pg_temp.now_is($r$ select lost_at_stage::text from public.opportunities where id = 'c2020000-0000-4000-8000-000000000002' $r$)
  || ', ' || pg_temp.act('am', $q$ update public.opportunities set lost_reason = null where id = 'c2020000-0000-4000-8000-000000000002' $q$),
  'ok 1 c1, P0001 lost_reason', 'the stage it was lost at is kept, and the reason stays');
select is(pg_temp.two('active') || ', ' || pg_temp.two('contacted') || ' ' ||
          pg_temp.now_is($r$ select concat_ws(' ', coalesce(lost_at_stage::text, 'none'), coalesce(lost_reason, 'none')) from public.opportunities where id = 'c2020000-0000-4000-8000-000000000002' $r$),
  'P0001 stage_order, ok 1 none none', 'a lost deal reopens at or before that stage, and needs a new reason next time');
select is((select string_agg(c || '=' || pg_temp.act('hos', format('update public.opportunities set %s where id = %L', c, 'c2020000-0000-4000-8000-000000000002')), ', ' order by o)
           from unnest(array['won_at = now()', 'code = ''Z''', 'stage_entered_at = now() - interval ''1 day''', 'lost_at_stage = ''c2''']) with ordinality x(c, o)),
  'won_at = now()=42501, code = ''Z''=42501, stage_entered_at = now() - interval ''1 day''=42501, lost_at_stage = ''c2''=42501',
  'the system''s columns are not typed by hand');
select is(pg_temp.act('hos', $q$ update public.calls set opportunity_id = 'c2020000-0000-4000-8000-000000000002' where id = '76120000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.calls set kind = 'c2' where id = '76120000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.growth_plans set opportunity_id = 'c2020000-0000-4000-8000-000000000002' where opportunity_id = 'c2020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set opportunity_id = 'c2020000-0000-4000-8000-000000000002' where id = '76320000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.sows set opportunity_id = 'c2020000-0000-4000-8000-000000000002' where id = '74020000-0000-4000-8000-000000000001' $q$),
  'P0001 call_closed, P0001 call_closed, P0001 moved_parent, P0001 moved_parent, P0001 moved_parent', 'one deal''s evidence never opens another deal''s gate');

-- =====================================================================================================
-- 3. The billing rule (TODO Q-15: 35,000 rupees a month per category, 1,00,000 a deed)
-- =====================================================================================================
select is(private.proposal_below_rule(42000000, 3500000, 12, '{social_media}')::text || ' ' || private.proposal_below_rule(42000000, 3499999, 12, '{social_media}')::text
  || ' ' || private.proposal_below_rule(84000000, 6999999, 12, '{social_media,seo_ai_search}')::text || ' ' || private.proposal_below_rule(84000000, 7000000, 12, '{social_media,seo_ai_search}')::text,
  'false true true false', 'per category: exactly at the minimum passes, one paisa under does not, and two services need twice as much');
select is(private.proposal_below_rule(9999999, null, null, null)::text || ' ' || private.proposal_below_rule(10000000, null, null, null)::text
  || ' ' || private.proposal_below_rule(null, 3500000, 2, null)::text || ' ' || private.proposal_below_rule(null, 3500000, 3, null)::text
  || ' ' || coalesce(private.proposal_below_rule(null, null, 12, null)::text, 'unknown'),
  'true false true false unknown', 'per deed: the value, else monthly x term; no price is unknown, not zero');
insert into public.contracts (id, brand_id, pricing_model, start_on, term_months, monthly_fee, one_time_fee) values
  ('27020000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', '2026-01-01', 12, 7000000, null),
  ('27020000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'retainer', '2026-01-01', 12, 3000000, null),
  ('27020000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'project', '2026-01-01', null, null, 9000000),
  ('27020000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'project', '2026-01-01', null, null, 10000000),
  ('27020000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', 'performance', '2026-01-01', 12, null, null);
select is((select string_agg(coalesce(below_billing_rule::text, 'unknown'), ' ' order by id) from public.contracts where id::text like '27020000%'),
  'false true true false unknown', 'contracts: below_billing_rule is computed for retainers, projects and a performance deal with no fixed price');
select is((select renewal_on::text from public.contracts where id = '27020000-0000-4000-8000-000000000001'), '2027-01-01', 'renewal_on is start plus term');
select is(pg_temp.act('hos', $q$ update public.contracts set below_billing_rule = false where id = '27020000-0000-4000-8000-000000000002' $q$), '42501',
  'nobody types below_billing_rule');
select is(pg_temp.act('am', $q$ insert into public.proposals (id, opportunity_id, status, value, monthly_value, term_months, services)
    values ('76320000-0000-4000-8000-000000000002', 'c2020000-0000-4000-8000-000000000002', 'in_review', 36000000, 3000000, 12, '{social_media}') $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', below_billing_rule, approver_id = pg_temp.id('bh')) from public.proposals where id = '76320000-0000-4000-8000-000000000002' $r$),
  'ok 1 t t', 'a proposal below the rule waits on the Business Head');
select is((select string_agg(split_part(pg_temp.act(u.who, $q$ select public.approve_proposal('76320000-0000-4000-8000-000000000002',
             (select private.proposal_approval_values(p) from public.proposals p where p.id = '76320000-0000-4000-8000-000000000002')) $q$, false, true), ' ', 1), ' ' order by u.n) from pg_temp.users u),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'the hidden price is not readable to build an approval by hand');
insert into seen select 'p2', private.proposal_approval_values(p) from public.proposals p where p.id = '76320000-0000-4000-8000-000000000002';
select is(pg_temp.matrix($q$ select public.approve_proposal('76320000-0000-4000-8000-000000000002', (select v from seen where k = 'p2')) $q$),
  '1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'Q-15: below the rule only the Founder or the BH approves, not the Head of Sales');

-- =====================================================================================================
-- 4. Approvals hold for what the approver saw
-- =====================================================================================================
select is(pg_temp.act('am', $q$ update public.proposals set monthly_value = 2500000 where id = '76320000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('bh', $q$ select public.approve_proposal('76320000-0000-4000-8000-000000000002', (select v from seen where k = 'p2')) $q$, true)
  || ' ' || pg_temp.now_is($r$ select (approved_at is null)::text from public.proposals where id = '76320000-0000-4000-8000-000000000002' $r$),
  'ok 1, This proposal changed after you opened it. Check the new price, services and file, then approve again. true',
  'approve after re-price: the stale approval is refused');
select is(pg_temp.act('bh', $q$ select public.approve_proposal('76320000-0000-4000-8000-000000000002', null) $q$)
  || ', ' || pg_temp.act('bh', $q$ select public.approve_proposal('76320000-0000-4000-8000-000000000002', '{}') $q$),
  'P0001 stale_approval, P0001 stale_approval', 'an approval that names no values is refused');
select is(to_regprocedure('public.approve_proposal(uuid)') is null and to_regprocedure('public.approve_contract(uuid)') is null, true,
  'the approvals that took no values are gone');
create function pg_temp.clears(p_set text) returns text language plpgsql as $$
declare
  r text;
begin
  update public.proposals set status = 'approved', approved_at = now(), approver_id = pg_temp.id('bh') where id = '76320000-0000-4000-8000-000000000002';
  r := pg_temp.act('am', format('update public.proposals set %s where id = %L', p_set, '76320000-0000-4000-8000-000000000002'));
  return r || ' ' || (select status || ' ' || (approved_at is null)::text from public.proposals where id = '76320000-0000-4000-8000-000000000002');
end $$;
select is(pg_temp.clears('file_url = ''https://drive.example/other.pdf'''), 'ok 1 revised true', 'R2-L1: a new file clears the approval');
select is(pg_temp.clears('monthly_value = 2600000'), 'ok 1 revised true', 'a new price clears it');
select is(pg_temp.clears('services = ''{social_media,seo_ai_search}'''), 'ok 1 revised true', 'other services clear it');
select is(pg_temp.clears('decision_due_on = current_date + 5'), 'ok 1 approved false', 'control: another date does not');
select is(pg_temp.clears('status = ''sent'', file_url = ''https://drive.example/swap.pdf''') , 'ok 1 revised true', 'a swap and a send in one write is not a send');

insert into public.contract_services (contract_id, service_id, monthly_fee)
select '27020000-0000-4000-8000-000000000001', s.id, 3500000 from public.services s where s.code in ('social_media', 'seo_ai_search');
insert into seen select 'c1', pg_temp.val('bh', $q$ select public.contract_approval_values('27020000-0000-4000-8000-000000000001') $q$)::jsonb;
select is(pg_temp.act('hos', $q$ update public.contract_services set monthly_fee = 3600000 where contract_id = '27020000-0000-4000-8000-000000000001' and service_id = (select id from public.services where code = 'social_media') $q$)
  || ', ' || pg_temp.act('bh', $q$ select public.approve_contract('27020000-0000-4000-8000-000000000001', (select v from seen where k = 'c1')) $q$),
  'ok 1, P0001 stale_approval', 'a contract whose service fee changed meanwhile is not approved');
create function pg_temp.con(q text) returns text language plpgsql as $$
declare
  r text;
begin
  update public.contracts set approved_by = pg_temp.id('bh') where id = '27020000-0000-4000-8000-000000000001';
  r := pg_temp.act('hos', q);
  return r || ' ' || (select (approved_by is null)::text from public.contracts where id = '27020000-0000-4000-8000-000000000001');
end $$;
select is(pg_temp.con($q$ update public.contract_services set monthly_fee = 3700000 where contract_id = '27020000-0000-4000-8000-000000000001' and service_id = (select id from public.services where code = 'social_media') $q$)
  || ', ' || pg_temp.con($q$ update public.contracts set end_on = '2036-01-01' where id = '27020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.con($q$ insert into public.contract_services (contract_id, service_id, one_time_fee) select '27020000-0000-4000-8000-000000000001', id, 5000000 from public.services where code = 'influencer_pr' $q$)
  || ', ' || pg_temp.con($q$ update public.contracts set signed_deed_url = 'https://drive.example/deed.pdf' where id = '27020000-0000-4000-8000-000000000001' $q$),
  'ok 1 true, ok 1 true, ok 1 true, ok 1 false', 'R2-L2: a service fee, the end date and an added service clear approved_by; the deed link does not');

-- =====================================================================================================
-- 5. Signed and active below the rule (O-10)
-- =====================================================================================================
update public.contracts set approved_by = null where id = '27020000-0000-4000-8000-000000000001';
select is(pg_temp.act('hos', $q$ update public.contracts set signed_on = current_date, status = 'active' where id = '27020000-0000-4000-8000-000000000001' $q$),
  'ok 1', 'at or above the rule a contract is signed and active without an approval');
select is(pg_temp.act('hos', $q$ update public.contracts set signed_on = current_date where id = '27020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set status = 'active' where id = '27020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set status = 'active' where id = '27020000-0000-4000-8000-000000000005' $q$),
  '42501 needs_approval, 42501 needs_approval, 42501 needs_approval', 'below it, or with no price, neither signed nor active');
insert into seen select 'c2', pg_temp.val('founder', $q$ select public.contract_approval_values('27020000-0000-4000-8000-000000000002') $q$)::jsonb;
select is(pg_temp.act('founder', $q$ select public.approve_contract('27020000-0000-4000-8000-000000000002', (select v from seen where k = 'c2')) $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set signed_on = current_date, status = 'active' where id = '27020000-0000-4000-8000-000000000002' $q$),
  'ok 1, ok 1', 'once the Founder approves it, it is signed and active');
select is(pg_temp.act('hos', $q$ update public.contract_services set monthly_fee = 1 where contract_id = '27020000-0000-4000-8000-000000000001' and service_id = (select id from public.services where code = 'social_media') $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set monthly_fee = 1 where id = '27020000-0000-4000-8000-000000000001' $q$),
  '42501 needs_approval, 42501 needs_approval', 'an active contract is not re-priced below the rule, by its fee or by a service line');

-- =====================================================================================================
-- 6. Who
-- =====================================================================================================
select is(pg_temp.matrix($q$ update public.opportunities set stage = 'c1' where id = 'c2020000-0000-4000-8000-000000000002' $q$),
  '0 1 0 0 1 1 1 1 0 0 0 0 0 0', 'moving a deal: BH, Head of Sales, its owner, Sales Ops, its AM');
select is((select string_agg(u.who, ' ' order by u.n) from pg_temp.users u where pg_temp.val(u.who, $q$ select count(*) from public.opportunity_stage_checks('c2020000-0000-4000-8000-000000000002') $q$) = '14')
  || ' / ' || (select string_agg(u.who, ' ' order by u.n) from pg_temp.users u where pg_temp.val(u.who, $q$ select public.contract_approval_values('27020000-0000-4000-8000-000000000002') $q$) is not null)
  || ' / ' || (select string_agg(u.who, ' ' order by u.n) from pg_temp.users u where pg_temp.val(u.who, $q$ select public.proposal_approval_values('76320000-0000-4000-8000-000000000002') $q$) is not null),
  'founder bh hos exec ops am fin / founder bh / founder bh hos', 'the stage checks follow the deal; approval values only for approvers');
select is(pg_temp.act('am', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'c1', 'Call booked') $q$)
  || ' ' || pg_temp.now_is($r$ select note from public.opportunity_stage_history where opportunity_id = 'c2020000-0000-4000-8000-000000000002' order by changed_at desc limit 1 $r$)
  || ', ' || pg_temp.act('am', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'onboarding') $q$)
  || ', ' || pg_temp.act('emp', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'contacted') $q$),
  'ok 1 Call booked, P0001 stage_order, P0002', 'move_opportunity keeps the note, meets the same gates and the same policies');

select * from finish();
rollback;
