-- P2-T02: the sales flow (20261225020100_06_triggers_sales). Every write below runs as a signed-in person
-- through the table (what the Data API does), so each gate is shown to hold without the RPCs.
--   1  a deal from lead to active, blocked at each gate; history; days in stage
--   2  going round the gates: skipping, nurture, lost, system columns, borrowed evidence
--   3  the billing minimum: computed, a flag that blocks nothing
--   4  proposals and contracts need no approval (Q-15, 2026-12-25)
--   5  the SOW: approved for what the approver saw, then signed, then frozen; onboarding
--   6  the Business Head and the Founder are told a deal's amount
--   6b the contract of a deal follows the approved price; 6c asked at once, and a line taken off
--   6d the contract follows the approved term; 6e and it is not taken off the deal to open the gate
--   6f who sets a price, the contract's pricing, asking once, old pages
--   7  who may do what
begin;
select plan(163);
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
-- The onboarding checklist of a deal, closed by the owner (P2-T05; its own rules are in triggers/onboarding).
create function pg_temp.finish(p_deal uuid default 'c2020000-0000-4000-8000-000000000001') returns text language plpgsql as $$
begin
  update public.onboarding_items set status = 'not_applicable', na_reason = 'Test' where opportunity_id = p_deal;
  return '';
end $$;
create function pg_temp.form(k text) returns jsonb language sql as $$
  select jsonb_object_agg(f.key, 'Answer') from public.sales_call_form(k::public.call_kind) f;
$$;

-- An update of the SOW as the AM; an approval with the values as they are now.
create function pg_temp.sow(p_set text, p_id uuid default '74020000-0000-4000-8000-000000000001', w text default 'am', p_msg boolean default false)
  returns text language sql as $$
  select pg_temp.act(w, format('update public.sows set %s where id = %L', p_set, p_id), p_msg);
$$;
create function pg_temp.seen(p_id uuid) returns jsonb language sql volatile security definer as $$
  select private.sow_values(s) from public.sows s where s.id = p_id;
$$;
create function pg_temp.approve(w text, p_id uuid default '74020000-0000-4000-8000-000000000001') returns text language sql as $$
  select pg_temp.act(w, format('select public.approve_sow(%L, pg_temp.seen(%L))', p_id, p_id));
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
select is(pg_temp.stage('pro_forma', p_msg => true), 'Send the proposal to the client first.', 'pro forma waits for a sent proposal');
-- 80,000 rupees a month for 12 months, two services: above both minimums.
select is(pg_temp.act('am', $q$ insert into public.proposals (id, opportunity_id, value, monthly_value, term_months, file_url)
    values ('76320000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000001', 96000000, 8000000, 12, 'https://drive.example/v1.pdf') $q$), 'ok 1', 'the AM drafts a proposal');
select is((select concat_ws(' ', version, services, below_billing_rule) from public.proposals where id = '76320000-0000-4000-8000-000000000001'),
  '1 {social_media,seo_ai_search} f', 'it takes the deal''s services and is above the minimums');
select is(pg_temp.stage('negotiation') || ', ' || pg_temp.stage('pro_forma'), 'P0001 stage_gate, P0001 stage_gate', 'an unsent proposal opens neither stage');
select is(pg_temp.act('am', $q$ update public.proposals set status = 'accepted' where id = '76320000-0000-4000-8000-000000000001' $q$), 'P0001 stage_order', 'nor is an unsent one accepted');
create temp table seen (k text primary key, v jsonb) on commit drop;
grant all on seen to authenticated;
select is(pg_temp.act('am', $q$ update public.proposals set status = 'sent' where id = '76320000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', sent_at = now(), follow_up_due_on - work.local_date(now())) from public.proposals where id = '76320000-0000-4000-8000-000000000001' $r$),
  'ok 1 t 3', 'sent with no approval (Q-15): the time is kept and the first follow-up is due in 3 days');
select is(pg_temp.act('am', $q$ insert into public.proposal_follow_ups (proposal_id, channel, outcome, next_follow_up_on)
                               values ('76320000-0000-4000-8000-000000000001', 'call', 'Thinking', current_date + 9) $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', last_follow_up_at = now(), follow_up_due_on - current_date) from public.proposals where id = '76320000-0000-4000-8000-000000000001' $r$),
  'ok 1 t 9', 'a follow-up moves the next follow-up date');
select is(pg_temp.stage('payment', p_msg => true), 'Move the deal to Pro forma first.', 'the money stages come one after the other');
select is(pg_temp.stage('pro_forma') || ', ' || pg_temp.stage('payment'), 'ok 1, ok 1', 'pro forma, then payment (the optional negotiation skipped)');
select is((select (won_at = now())::text from public.opportunities where id = 'c2020000-0000-4000-8000-000000000001'), 'true', 'payment sets won_at');
select is(pg_temp.stage('sow') || ', ' || pg_temp.stage('onboarding', p_msg => true),
  'ok 1, There is no SOW yet. Write it, get it approved and have the client sign it before onboarding.', 'onboarding without a SOW is refused');
select is(pg_temp.act('am', $q$ insert into public.sows (opportunity_id, status, signed_on, client_signatory, signed_file_url)
    values ('c2020000-0000-4000-8000-000000000001', 'signed', current_date, 'x', 'not a link') $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sows (opportunity_id, status, signed_on, client_signatory, signed_file_url)
    values ('c2020000-0000-4000-8000-000000000001', 'signed', current_date, 'x', 'https://drive.example/s.pdf') $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sows (opportunity_id, status) values ('c2020000-0000-4000-8000-000000000001', 'approved') $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sows (opportunity_id, approved_by, approved_at)
    values ('c2020000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', now()) $q$),
  'P0001 bad_link, 42501 needs_approval, 42501 needs_approval, 42501 needs_approval', 'H-1: a SOW is never added as signed or approved');
select is(pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id) values ('74020000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000001') $q$)
  || ', ' || pg_temp.sow('status = ''in_review''', p_msg => true),
  'ok 1, Before you send the SOW for approval, add the SOW file, the start date, at least one deliverable.', 'an empty SOW is not sent for approval, and the message says what is missing');
select is(pg_temp.sow('file_url = ''https://drive.example/sow-v1.pdf'', start_on = current_date + 5, end_on = current_date + 4') || ', '
  || pg_temp.sow('file_url = ''https://drive.example/sow-v1.pdf'', start_on = current_date + 5, end_on = current_date + 370') || ', '
  || pg_temp.act('am', $q$ insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
       select '75020000-0000-4000-8000-000000000001', '74020000-0000-4000-8000-000000000001', s.id, 'Static creatives', 8, s.department_id from public.services s where s.code = 'social_media' $q$),
  'P0001 sow_dates, ok 1, ok 1', 'its file, dates and a line; the end is not before the start');
select is(pg_temp.sow('status = ''sent''') || ', ' || pg_temp.sow('status = ''approved''') || ', ' || pg_temp.sow('approved_at = now()') || ', ' || pg_temp.sow('proposal_id = null') || ', '
  || pg_temp.sow('status = ''signed'', signed_on = current_date, client_signatory = ''A Client'', signed_file_url = ''https://drive.example/s.pdf'''),
  '42501 needs_approval, 42501 needs_approval, 42501, 42501, 42501 needs_approval', 'unapproved, it is not sent, not signed, and the AM cannot approve it by hand');
select is(pg_temp.sow('status = ''in_review''') || ' ' || pg_temp.now_is($r$ select concat_ws(' ', status, review_requested_at = now(), proposal_id = '76320000-0000-4000-8000-000000000001') from public.sows where id = '74020000-0000-4000-8000-000000000001' $r$),
  'ok 1 in_review t t', 'complete, it waits for approval and carries the latest proposal');
select is(pg_temp.stage('onboarding', p_msg => true) || ', ' || pg_temp.stage('onboarding', w => 'bh') || ', ' || pg_temp.stage('onboarding', w => 'hos'),
  'SOW version 1 is not approved yet. The Business Head or the Founder approves it, then the client signs it., P0001 stage_gate, P0001 stage_gate', 'an unapproved SOW is refused for the AM, the BH and the Head of Sales alike');
select is(pg_temp.approve('bh') || ', ' || pg_temp.stage('onboarding', p_msg => true),
  'ok 1, The client has not signed SOW version 1 yet. Mark it as signed before onboarding.', 'approved but unsigned: refused');
select throws_ok($q$ update public.opportunities set stage = 'onboarding' where id = 'c2020000-0000-4000-8000-000000000001' $q$,
  'P0001', null, 'and for the database owner (a job or an RPC)');
select is(pg_temp.sow('status = ''signed''') || ', ' || pg_temp.sow('status = ''signed'', signed_on = current_date - 9, client_signatory = ''A Client'', signed_file_url = ''https://drive.example/s.pdf'''),
  'P0001 sow_unsigned_fields, P0001 sow_unsigned_fields', 'signed needs the date, the signatory and the file, and a date after the approval');
select is(pg_temp.sow('status = ''sent''') || ', ' || pg_temp.sow('status = ''signed'', signed_on = private.sales_today(), client_signatory = ''A Client'', signed_file_url = ''https://drive.example/s.pdf'''),
  'ok 1, ok 1', 'sent, then signed');
select is(pg_temp.stage('onboarding') || ', ' || pg_temp.stage('active') || ', ' || pg_temp.finish() || pg_temp.stage('active'), 'ok 1, P0001 stage_gate, ok 1',
  'approved and signed: the deal goes to onboarding and, with its checklist done, to active');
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
  || ', ' || pg_temp.act('am', $q$ update public.opportunities set lost_reason = null where id = 'c2020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.opportunities set lost_reason = 'Other' where id = 'c2020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.opportunities set lost_reason = 'Budget cut by the client' where id = 'c2020000-0000-4000-8000-000000000002' $q$),
  'ok 1 c1, P0001 lost_reason, 42501 lost_reason, ok 1', 'the stage it was lost at is kept; the reason stays, and only the Head of Sales or above corrects it (L-3)');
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
select is(pg_temp.act('hos', $q$ update public.calls set status = 'cancelled' where id = '76120000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.calls set status = 'completed', opportunity_id = 'c2020000-0000-4000-8000-000000000002' where id = '76120000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.calls set status = 'completed' where id = '76120000-0000-4000-8000-000000000001' $q$),
  'ok 1, P0001 call_closed, ok 1', 'nor in two steps, by cancelling the call first (L-1)');

-- =====================================================================================================
-- 3. The billing minimum (Q-15: 35,000 rupees a month per category, 1,00,000 a deed): a flag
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
select is(private.proposal_below_rule(10000000, null, 12, '{social_media,seo_ai_search}')::text || ' ' || private.proposal_below_rule(84000000, null, 12, '{social_media,seo_ai_search}')::text,
  'true false', 'a total with a term is spread over the months');
select is(pg_temp.act('hos', $q$ update public.contracts set below_billing_rule = false where id = '27020000-0000-4000-8000-000000000002' $q$), '42501',
  'nobody types below_billing_rule');
select is(pg_temp.act('fin', $q$ update public.contracts set one_time_fee = -1 where id = '27020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set one_time_fee = -1 where id = '27020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ insert into public.contract_services (contract_id, service_id, monthly_fee) select '27020000-0000-4000-8000-000000000002', id, -1 from public.services where code = 'photography' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set value = -1 where id = '76320000-0000-4000-8000-000000000001' $q$, false, true)
  || ', ' || pg_temp.act('bh', $q$ update public.services set min_monthly_fee = -1 where code = 'photography' $q$),
  '42501, 23514, 23514, 23514, 23514', 'no amount is negative');
select is((select string_agg(u.who || ' ' || pg_temp.act(u.who, $q$ update public.services set min_monthly_fee = 0 where code = 'photography' $q$, false, true), ' | ' order by u.n)
           from pg_temp.users u where u.who in ('founder', 'bh', 'admin')), 'founder ok 1 | bh ok 1 | admin 42501', 'M-3: the Portal Admin does not lower a minimum (P2-T11)');

-- =====================================================================================================
-- 4. Proposals and contracts need no approval
-- =====================================================================================================
select is(to_regprocedure('public.approve_proposal(uuid)') is null and to_regprocedure('public.approve_contract(uuid)') is null
          and to_regprocedure('public.approve_proposal(uuid,jsonb)') is null and to_regprocedure('public.approve_contract(uuid,jsonb)') is null, true, 'the price approvals are gone');
select is(pg_temp.act('am', $q$ insert into public.proposals (id, opportunity_id, status, value, monthly_value, term_months, services)
    values ('76320000-0000-4000-8000-000000000002', 'c2020000-0000-4000-8000-000000000002', 'sent', 36000000, 3000000, 12, '{social_media}') $q$)
  || ' ' || pg_temp.now_is($r$ select concat_ws(' ', status, below_billing_rule, sent_at = now()) from public.proposals where id = '76320000-0000-4000-8000-000000000002' $r$),
  'ok 1 sent t t', 'below the minimum it is flagged and sent all the same');
select is(pg_temp.act('am', $q$ update public.proposals set status = 'in_review' where id = '76320000-0000-4000-8000-000000000002' $q$) || ', '
  || pg_temp.act('am', $q$ update public.proposals set status = 'approved' where id = '76320000-0000-4000-8000-000000000002' $q$) || ', '
  || pg_temp.act('bh', $q$ update public.proposals set approved_at = now() where id = '76320000-0000-4000-8000-000000000002' $q$),
  'P0001 not_waiting, P0001 not_waiting, 42501', 'no proposal waits for an approval, or has one');
select is(pg_temp.act('am', $q$ update public.proposals set monthly_value = 2900000 where id = '76320000-0000-4000-8000-000000000002' $q$)
  || ' ' || pg_temp.now_is($r$ select status::text from public.proposals where id = '76320000-0000-4000-8000-000000000002' $r$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set status = 'accepted' where id = '76320000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set status = 'sent' where id = '76320000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set status = 'accepted' where id = '76320000-0000-4000-8000-000000000002' $q$),
  'ok 1 revised, P0001 stage_order, ok 1, ok 1', 're-priced after sending it is revised, and accepted only once it is sent again');
select is(pg_temp.act('am', $q$ update public.proposals set services = '{social_media,made_up}' where id = '76320000-0000-4000-8000-000000000002' $q$), 'P0001 unknown_service', 'L-2: a made-up service is refused');
select is(pg_temp.matrix($q$ select 1 from public.proposals_public where id = '76320000-0000-4000-8000-000000000002' and below_billing_rule $q$)
  || ', ' || pg_temp.val('exec', $q$ select below_billing_rule from public.proposals limit 1 $q$),
  '1 1 0 0 1 0 0 1 0 0 0 0 1 0, 42501', 'L-2: the flag is read by those who read the price, not by the Sales executive or Sales Ops');
select is(pg_temp.act('hos', $q$ update public.contracts set signed_on = current_date, status = 'active' where id = '27020000-0000-4000-8000-000000000002' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.contracts set status = 'active' where id = '27020000-0000-4000-8000-000000000005' $q$)
  || ', ' || pg_temp.act('hos', $q$ insert into public.contract_services (contract_id, service_id) select '27020000-0000-4000-8000-000000000001', id from public.services where code in ('photography', 'social_media', 'ai_creative') $q$)
  || ' ' || pg_temp.now_is($r$ select below_billing_rule::text from public.contracts where id = '27020000-0000-4000-8000-000000000001' $r$)
  || ', ' || pg_temp.act('bh', $q$ update public.contracts set approved_by = 'a0000000-0000-4000-8000-000000000002' where id = '27020000-0000-4000-8000-000000000001' $q$),
  'ok 1, ok 1, ok 3 true, 42501', 'a contract below the minimum, or with no price, is signed and active; its lines move the flag');

-- =====================================================================================================
-- 5. The SOW after approval and after signing
-- =====================================================================================================
-- 5a. The first deal: active, SOW version 1 signed.
select is(pg_temp.sow('file_url = ''https://drive.example/other.pdf''') || ', ' || pg_temp.sow('start_on = current_date') || ', ' || pg_temp.sow('status = ''draft''') || ', ' || pg_temp.sow('status = ''superseded'''),
  'P0001 sow_signed, P0001 sow_signed, P0001 sow_signed, P0001 sow_signed', 'a signed SOW keeps its file, dates and status; nobody supersedes it by hand (M-1)');
select is(pg_temp.act('am', $q$ update public.sow_items set quantity_per_month = 80 where id = '75020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('tl', $q$ update public.sow_items set deliverable = 'Reels' where id = '75020000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000001', id, 'More' from public.services where code = 'photography' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.sow_items set owner_person_id = 'a0000000-0000-4000-8000-000000000010' where id = '75020000-0000-4000-8000-000000000001' $q$),
  'P0001 sow_signed, P0001 sow_signed, P0001 sow_signed, ok 1', 'H-1: the lines of a signed SOW do not change; who is named to do one may');
select is(pg_temp.act('am', $q$ update public.proposals set monthly_value = 7900000 where id = '76320000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('hos', $q$ update public.proposals set file_url = 'https://drive.example/v1b.pdf' where id = '76320000-0000-4000-8000-000000000001' $q$)
  || ', ' || pg_temp.act('am', $q$ update public.proposals set status = 'accepted' where id = '76320000-0000-4000-8000-000000000001' $q$),
  'P0001 sow_signed, P0001 sow_signed, ok 1', 'nor does the price it was signed for');
select is(pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, file_url, start_on) values ('74020000-0000-4000-8000-000000000002', 'c2020000-0000-4000-8000-000000000001', 'https://drive.example/sow-v2.pdf', current_date + 9) $q$)
  || ' ' || pg_temp.now_is($r$ select version::text from public.sows where id = '74020000-0000-4000-8000-000000000002' $r$)
  || ', ' || pg_temp.stage('review') || ', ' || pg_temp.stage('active'), 'ok 1 2, ok 1, ok 1', 'a change of scope is version 2; an active client moves on meanwhile');
select is(pg_temp.stage('nurture') || ', ' || pg_temp.stage('onboarding', p_msg => true) || ', ' || pg_temp.stage('active'),
  'ok 1, SOW version 2 is not approved yet. The Business Head or the Founder approves it, then the client signs it., P0001 stage_gate',
  'M-1: a trip through nurture is checked again, and the latest version counts, not the older signed one');
select is(pg_temp.act('am', $q$ insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month)
    select '75020000-0000-4000-8000-000000000002', '74020000-0000-4000-8000-000000000002', id, 'Reels', 12 from public.services where code = 'social_media' $q$)
  || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000002') || ', ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000002')
  || ', ' || pg_temp.sow('status = ''signed'', signed_on = private.sales_today(), client_signatory = ''A Client'', signed_file_url = ''https://drive.example/s2.pdf''', '74020000-0000-4000-8000-000000000002')
  || ' ' || pg_temp.now_is($r$ select string_agg(status::text, ' ' order by version) from public.sows where opportunity_id = 'c2020000-0000-4000-8000-000000000001' $r$)
  || ', ' || pg_temp.stage('active'), 'ok 1, ok 1, ok 1, ok 1 superseded signed, ok 1', 'version 2 approved and signed replaces version 1, and the deal is active again');
select is(pg_temp.act('am', $q$ insert into public.proposals (opportunity_id, status, value, monthly_value, term_months) values ('c2020000-0000-4000-8000-000000000001', 'sent', 120000000, 10000000, 12) $q$)
  || ', ' || pg_temp.stage('lost', p_msg => true) || ', ' || pg_temp.stage('nurture') || ', ' || pg_temp.stage('onboarding', p_msg => true),
  'ok 1, Say why the deal was lost before you mark it as lost., ok 1, There is a newer proposal than the one in the signed SOW. Write a new SOW version for it.', 'a newer price needs a newer SOW');

-- 5b. An approval and each thing it covers, on the second deal (its SOW is not signed).
insert into public.sows (id, opportunity_id, version, status, written_by, proposal_id, file_url, start_on, end_on) values
  ('74020000-0000-4000-8000-000000000003', 'c2020000-0000-4000-8000-000000000002', 1, 'draft', pg_temp.id('am'), '76320000-0000-4000-8000-000000000002',
   'https://drive.example/b.pdf', '2027-02-01', '2028-01-31');
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select '75020000-0000-4000-8000-000000000003', '74020000-0000-4000-8000-000000000003', id, 'Static creatives', 8, department_id from public.services where code = 'social_media';
-- Approved without approve_sow, at its own time: an approval's time tells which contract price was seen with it.
create function pg_temp.ready(p_status text default 'approved') returns void language sql as $$
  update public.sows set status = p_status::public.sow_status, review_requested_at = now(),
    approved_by = case when p_status in ('approved', 'sent') then pg_temp.id('bh') end, approved_at = case when p_status in ('approved', 'sent') then clock_timestamp() end
  where id = '74020000-0000-4000-8000-000000000003';
$$;
create function pg_temp.state() returns text language sql volatile as $$
  select status || case when approved_at is null and approved_by is null then ' unapproved' else ' approved' end from public.sows where id = '74020000-0000-4000-8000-000000000003';
$$;
create function pg_temp.clears(q text, w text default 'am') returns text language plpgsql as $$
begin
  perform pg_temp.ready();
  return pg_temp.act(w, q) || ' ' || pg_temp.state();
end $$;
create function pg_temp.sow3(p_set text) returns text language sql as $$ select format('update public.sows set %s where id = %L', p_set, '74020000-0000-4000-8000-000000000003') $$;
select is((select string_agg(c || ': ' || pg_temp.clears(pg_temp.sow3(c)), ' | ' order by o)
           from unnest(array['file_url = ''https://drive.example/c.pdf''', 'start_on = ''2027-02-02''', 'end_on = null', 'reporting_cadence = ''weekly''']) with ordinality x(c, o)),
  'file_url = ''https://drive.example/c.pdf'': ok 1 draft unapproved | start_on = ''2027-02-02'': ok 1 draft unapproved | end_on = null: ok 1 draft unapproved | reporting_cadence = ''weekly'': ok 1 draft unapproved',
  'a change of the file, a date or the cadence clears the approval');
select is(pg_temp.clears($q$ update public.sow_items set quantity_per_month = 9 where id = '75020000-0000-4000-8000-000000000003' $q$) || ', '
  || pg_temp.clears($q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000003', id, 'Shoot' from public.services where code = 'photography' $q$) || ', '
  || pg_temp.clears($q$ update public.sow_items set owner_person_id = null, unit = unit where id = '75020000-0000-4000-8000-000000000003' $q$),
  'ok 1 draft unapproved, ok 1 draft unapproved, ok 1 approved approved', 'so does a line changed or added; naming who does it does not');
select is(pg_temp.clears($q$ update public.proposals set monthly_value = 3100000 where id = '76320000-0000-4000-8000-000000000002' $q$, 'hos') || ', '
  || pg_temp.clears($q$ update public.proposals set term_months = 6 where id = '76320000-0000-4000-8000-000000000002' $q$) || ', '
  || pg_temp.clears($q$ update public.proposals set services = '{social_media,photography}' where id = '76320000-0000-4000-8000-000000000002' $q$) || ', '
  || pg_temp.clears($q$ update public.proposals set decision_due_on = current_date + 5 where id = '76320000-0000-4000-8000-000000000002' $q$),
  'ok 1 draft unapproved, ok 1 draft unapproved, ok 1 draft unapproved, ok 1 approved approved', 'and the price, term and services of its proposal; another date does not');
select is(pg_temp.clears($q$ insert into public.proposals (id, opportunity_id, value, monthly_value, term_months) values ('76320000-0000-4000-8000-000000000003', 'c2020000-0000-4000-8000-000000000002', 60000000, 5000000, 12) $q$)
  || ' ' || pg_temp.now_is($r$ select (proposal_id = '76320000-0000-4000-8000-000000000003')::text from public.sows where id = '74020000-0000-4000-8000-000000000003' $r$),
  'ok 1 draft unapproved true', 'a new proposal version clears it too, and the SOW then carries that one');
select is(pg_temp.clears(pg_temp.sow3('status = ''signed'', file_url = ''https://drive.example/swap.pdf'', signed_on = private.sales_today(), client_signatory = ''A'', signed_file_url = ''https://drive.example/s.pdf''')),
  '42501 needs_approval approved approved', 'a swap and a signature in one write is refused');

-- 5c. A stale approval.
select pg_temp.ready('in_review');
update public.sows set status = 'draft', review_requested_at = null, proposal_id = null where id = '74020000-0000-4000-8000-000000000003';
select is(pg_temp.act('am', pg_temp.sow3('status = ''in_review''')) || ' ' || pg_temp.now_is($r$ select (proposal_id = '76320000-0000-4000-8000-000000000003')::text from public.sows where id = '74020000-0000-4000-8000-000000000003' $r$),
  'ok 1 true', 'sent for approval, a SOW from before takes the latest proposal');
insert into seen select 's3', pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000003') $q$)::jsonb;
select is((select (v ->> 'monthly_value') || ' ' || (v ->> 'file_url') || ' ' || jsonb_array_length(v -> 'items') from seen where k = 's3'), '5000000 https://drive.example/c.pdf 2', 'the approver sees the price, the file and the lines');
create function pg_temp.stale(q text) returns text language plpgsql as $$
declare
  r text;
begin
  begin
    execute q;
    r := pg_temp.act('bh', $a$ select public.approve_sow('74020000-0000-4000-8000-000000000003', (select v from seen where k = 's3')) $a$);
    raise exception using errcode = 'XT003';
  exception when sqlstate 'XT003' then return r;
  end;
end $$;
select is((select string_agg(pg_temp.stale(q), ', ' order by o) from unnest(array[
    $q$ update public.sows set file_url = 'https://drive.example/d.pdf' where id = '74020000-0000-4000-8000-000000000003' $q$,
    $q$ update public.sows set end_on = '2029-01-31' where id = '74020000-0000-4000-8000-000000000003' $q$,
    $q$ update public.sow_items set exclusions = 'Reels' where id = '75020000-0000-4000-8000-000000000003' $q$,
    $q$ update public.proposals set value = 1 where id = '76320000-0000-4000-8000-000000000003' $q$,
    $q$ select 1 $q$]) with ordinality x(q, o)),
  'P0001 stale_approval, P0001 stale_approval, P0001 stale_approval, P0001 stale_approval, ok 1', 'an approval of values that changed since is refused; unchanged, it holds');
select is(pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', null) $q$) || ', ' || pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', '{}') $q$)
  || ', ' || pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', (select v || '{"x": 1}' from seen where k = 's3')) $q$),
  'P0001 stale_approval, P0001 stale_approval, P0001 stale_approval', 'so is one that names no values, or others');

-- 5d. Who approves: the Founder and the Business Head, their own included; nobody else, own or not.
create function pg_temp.approvers(p_writer text) returns text language plpgsql as $$
begin
  update public.sows set written_by = coalesce(pg_temp.id(p_writer), written_by) where id = '74020000-0000-4000-8000-000000000003';
  return pg_temp.matrix($q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', (select v from seen where k = 's3')) $q$);
end $$;
select is((select string_agg(w || ': ' || pg_temp.approvers(w), E'\n' order by o) from unnest(array['founder', 'bh', 'am', 'hos', 'admin']) with ordinality x(w, o)),
  (select string_agg(w || ': 1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', E'\n' order by o) from unnest(array['founder', 'bh', 'am', 'hos', 'admin']) with ordinality x(w, o)),
  'whoever wrote the SOW, the Founder and the Business Head approve it and nobody else does');
select is(pg_temp.approve('bh', '74020000-0000-4000-8000-000000000003') || ' ' || pg_temp.now_is($r$ select (approved_by = 'a0000000-0000-4000-8000-000000000002' and approved_at = now())::text from public.sows where id = '74020000-0000-4000-8000-000000000003' $r$)
  || ', ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000003'), 'ok 1 true, P0001 not_waiting', 'who and when are kept; an approved SOW is not approved twice');
select is((select string_agg(u.who, ' ' order by u.n) from pg_temp.users u where pg_temp.val(u.who, $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000003') $q$) is not null),
  'founder bh', 'the approval values hold the price, so only the approvers read them');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name in ('sows', 'sow_items') and column_name ~ '(value|fee|price|amount|paise|cost)'), 0, 'sows and sow_items hold no price that a Team Lead or an employee could read');

-- =====================================================================================================
-- 6. The Business Head and the Founder are told a deal's amount
-- =====================================================================================================
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage) values
  ('c2020000-0000-4000-8000-000000000004', 'OPP-T02D', 'Fictional Four', 'website', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'lead');
create function pg_temp.told() returns text language sql volatile as $$
  select count(*) || ' ' || coalesce(string_agg(distinct p.role::text, ',' order by p.role::text), '-')
  from public.notifications n join public.people p on p.id = n.recipient_id where n.record_id = 'c2020000-0000-4000-8000-000000000004' and n.kind = 'deal_amount';
$$;
create function pg_temp.four(p_set text, w text default 'am') returns text language sql as $$
  select pg_temp.act(w, format('update public.proposals set %s where id = %L', p_set, '76320000-0000-4000-8000-000000000004')) || ' ' || pg_temp.told();
$$;
select is(pg_temp.act('am', $q$ insert into public.proposals (id, opportunity_id, services) values ('76320000-0000-4000-8000-000000000004', 'c2020000-0000-4000-8000-000000000004', '{social_media}') $q$) || ' ' || pg_temp.told(),
  'ok 1 0 -', 'no amount yet: nobody is told');
select is(pg_temp.four('monthly_value = 3000000, value = 36000000, term_months = 12'), 'ok 1 2 business_head,founder', 'the first amount: the Business Head and the Founder, once each');
select is((select string_agg(distinct concat_ws(' | ', title, body, link_path || '?' || link_query, alert_id, thread_id), ' // ') from public.notifications where record_id = 'c2020000-0000-4000-8000-000000000004' and kind = 'deal_amount'),
  'New deal: OPP-T02D | ₹30,000 a month, ₹3,60,000 in total, 12 months. Below the billing minimum. | /sales/OPP-T02D?tab=remarks', 'it says the amount and the flag, opens the deal''s remarks, and is no alert or remark');
select is(pg_temp.four('monthly_value = 3000000, value = 36000000') || ', ' || pg_temp.four('decision_due_on = current_date') || ', ' || pg_temp.four('status = ''sent'''),
  'ok 1 2 business_head,founder, ok 1 2 business_head,founder, ok 1 2 business_head,founder', 'the same amount saved again, or another change: nothing');
select is(pg_temp.four('monthly_value = 4000000, value = 48000000'), 'ok 1 4 business_head,founder', 'a new amount: once more each');
select is((select body from public.notifications where record_id = 'c2020000-0000-4000-8000-000000000004' and title like 'Deal amount changed%' limit 1),
  '₹40,000 a month, ₹4,80,000 in total, 12 months. Before: ₹30,000 a month, ₹3,60,000 in total, 12 months.', 'with the amount before');
select is(pg_temp.act('am', $q$ insert into public.proposals (opportunity_id, value, monthly_value, term_months) values ('c2020000-0000-4000-8000-000000000004', 48000000, 4000000, 12) $q$) || ' ' || pg_temp.told()
  || ', ' || pg_temp.four('monthly_value = 1000000'), 'ok 1 4 business_head,founder, ok 1 4 business_head,founder', 'a new version at the same amount: nothing; nor an old version re-priced');
select is(pg_temp.act('bh', $q$ update public.proposals set monthly_value = 5000000 where opportunity_id = 'c2020000-0000-4000-8000-000000000004' and version = 2 $q$)
  || ' ' || pg_temp.now_is($r$ select string_agg(right(recipient_id::text, 2), ' ') from public.notifications where record_id = 'c2020000-0000-4000-8000-000000000004' and body like '₹50,000%' $r$),
  'ok 1 01', 'who made the change is not told of it; the other one is');
select is((select count(*)::int from public.notifications n join public.people p on p.id = n.recipient_id where n.kind = 'deal_amount' and p.role not in ('founder', 'business_head'))
  || ' ' || (select count(*)::int from public.alerts where rule_code = 'below_billing_rule'), '0 0', 'nobody else is told, and no alert says it');
select is(private.rupees(0) || ' ' || private.rupees(99900) || ' ' || private.rupees(123456789) || ' ' || private.rupees(10000000000), '₹0 ₹999 ₹12,34,567.89 ₹10,00,00,000', 'rupees with Indian grouping');

-- An emptied price, and a flag turned on by the services alone (security L-1). Version 2 is at 50,000 a month.
select is(pg_temp.act('am', $q$ update public.proposals set services = '{social_media,photography}' where opportunity_id = 'c2020000-0000-4000-8000-000000000004' and version = 2 $q$) || ' ' || pg_temp.told()
  || ' ' || pg_temp.now_is($r$ select count(*) || ' ' || max(body) from public.notifications where record_id = 'c2020000-0000-4000-8000-000000000004' and title = 'Deal below the billing minimum: OPP-T02D' $r$),
  'ok 1 7 business_head,founder 2 ₹50,000 a month, ₹4,80,000 in total, 12 months. Below the billing minimum.', 'L-1: a service that puts the price below the minimum: told once each');
select is(pg_temp.act('am', $q$ update public.proposals set services = '{social_media,photography,ai_creative}' where opportunity_id = 'c2020000-0000-4000-8000-000000000004' and version = 2 $q$) || ' ' || pg_temp.told(),
  'ok 1 7 business_head,founder', '... and not again while it stays below');
select is(pg_temp.act('am', $q$ update public.proposals set value = null, monthly_value = null where opportunity_id = 'c2020000-0000-4000-8000-000000000004' and version = 2 $q$) || ' ' || pg_temp.told()
  || ' ' || pg_temp.now_is($r$ select max(body) from public.notifications where record_id = 'c2020000-0000-4000-8000-000000000004' and title = 'Deal price taken out: OPP-T02D' $r$),
  'ok 1 9 business_head,founder No price. Before: ₹50,000 a month, ₹4,80,000 in total, 12 months.', 'L-1: a price taken out is told, with the one before');

-- =====================================================================================================
-- 6b. The contract of a deal follows the approved price (security M-1)
-- =====================================================================================================
-- p_value, p_monthly, p_term of the proposal against monthly, one-time, term of the contract.
create function pg_temp.pm(v bigint, m bigint, t int, cm bigint, co bigint, ct int default null) returns text language sql as $$
  select case when private.price_matches(jsonb_populate_record(null::public.proposals, jsonb_build_object('value', v, 'monthly_value', m, 'term_months', t)), cm, co, ct) then 'y' else 'n' end;
$$;
select is(concat(pg_temp.pm(96000000, 8000000, 12, 8000000, 0), pg_temp.pm(null, 8000000, 12, 8000000, 0), pg_temp.pm(106000000, 8000000, 12, 8000000, 10000000),
                 pg_temp.pm(100000000, 8333300, 12, 8333300, 0), pg_temp.pm(96000000, null, 12, 8000000, 0), pg_temp.pm(50000000, null, null, 0, 50000000), pg_temp.pm(50000000, 0, null, 0, 50000000),
                 pg_temp.pm(96000000, 8000000, null, 8000000, 0, 12)), 'yyyyyyyy', 'the same price: monthly, monthly with a one-time part, rounding, only a total, a term on the contract alone');
select is(concat(pg_temp.pm(96000000, 8000000, 12, 8000100, 0), pg_temp.pm(96000000, 8000000, 12, 0, 96000000), pg_temp.pm(96000000, 8000000, 12, 8000000, 100), pg_temp.pm(106000000, 8000000, 12, 8000000, 0),
                 pg_temp.pm(96000000, null, 12, 7000000, 0), pg_temp.pm(null, null, 12, 0, 0), pg_temp.pm(0, 0, null, 100, 0), pg_temp.pm(null, 8000000, 12, 0, 0)), 'nnnnnnnn',
  'another price: monthly, all of it one-time, an extra or a missing one-time part, no price on the proposal, zero');

create function pg_temp.told2(d text default '2') returns int language sql volatile as $$
  select count(*)::int from public.notifications where kind = 'deal_amount' and record_id = ('c2020000-0000-4000-8000-00000000000' || d)::uuid;
$$;
create function pg_temp.gate(d text default '2') returns text language plpgsql volatile as $$   -- plpgsql: a SQL one is inlined and reads old data
begin
  return coalesce(private.contract_blocker(('c2020000-0000-4000-8000-00000000000' || d)::uuid), 'open');
end $$;
create temp table n0 (d text primary key, n int) on commit drop;
insert into n0 select d, pg_temp.told2(d) from unnest(array['1', '2']) d;
create function pg_temp.news(d text default '2') returns text language sql volatile as $$
  with x as (select pg_temp.told2(d) as n), y as (select x.n - n0.n as k from x, pg_temp.n0 where n0.d = $1) select '+' || k from y;
$$;
-- The second deal: proposal at 50,000 a month for 12 months; SOW 1 is approved, with no contract yet.
create function pg_temp.con(p_set text, w text default 'hos') returns text language sql as $$
  select pg_temp.act(w, format('update public.contracts set %s where id = %L', p_set, '27020000-0000-4000-8000-0000000000a2')) || ' ' || pg_temp.state() || ' ' || pg_temp.news();
$$;
select is(pg_temp.state() || ', ' || pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, term_months)
    values ('27020000-0000-4000-8000-0000000000a2', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000002', 'retainer', '2027-02-02', 12) $q$)
  || ' ' || pg_temp.state() || ' ' || pg_temp.news() || ', ' || pg_temp.con('monthly_fee = 5000000') || ', ' || pg_temp.con('one_time_fee = 0'),
  'approved approved, ok 1 approved approved +0, ok 1 approved approved +0, ok 1 approved approved +0', 'M-1: a contract with no fee yet, or at the approved price, changes nothing');
select is(pg_temp.con('monthly_fee = 100') || ', ' || pg_temp.now_is($r$ select max(body) from public.notifications where title = 'Contract fee is not the proposal''s price: ' || (select code from public.opportunities where id = 'c2020000-0000-4000-8000-000000000002') $r$),
  'ok 1 draft unapproved +2, Contract: ₹1 a month and ₹0 one-time. Proposal: ₹50,000 a month, ₹6,00,000 in total, 12 months.', 'M-1: another fee is saved, clears the approval and is told to both');
select is(pg_temp.con('monthly_fee = 50') || ', ' || pg_temp.con('monthly_fee = 50') || ', ' || pg_temp.con('number = ''C-A2''') || ', ' || pg_temp.con('one_time_fee = 1000') || ', ' || pg_temp.con('monthly_fee = 5000000, one_time_fee = null') || ', ' || pg_temp.con('monthly_fee = 4000000'),
  'ok 1 draft unapproved +4, ok 1 draft unapproved +4, ok 1 draft unapproved +4, ok 1 draft unapproved +6, ok 1 draft unapproved +8, ok 1 draft unapproved +10', 'every later change of it is told, once; a save that changes no fee is not');
select is((select string_agg(distinct p.role::text, ' ' order by p.role::text) from public.notifications n join public.people p on p.id = n.recipient_id where n.title like 'Contract fee%'), 'business_head founder', 'to nobody else');
select is(pg_temp.act('am', pg_temp.sow3('status = ''in_review''')) || ' ' || (select concat_ws(' ', v ->> 'monthly_value', v ->> 'contract_monthly_fee', v ->> 'contract_one_time_fee', v ->> 'contract_fee_differs', v ->> 'contract_term_differs')
    from (select pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000003') $q$)::jsonb as v) x), 'ok 1 5000000 4000000 0 true false', 'the approver sees the contract''s fee next to the proposal''s, and that they differ');
create temp table seen2 on commit drop as select pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000003') $q$)::jsonb as v;
grant select on seen2 to authenticated;
update public.contracts set monthly_fee = 3900000 where id = '27020000-0000-4000-8000-0000000000a2';
select is(pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', (select v from seen2)) $q$), 'P0001 stale_approval', 'a fee changed since is not approved unseen');
update public.contracts set monthly_fee = 4000000 where id = '27020000-0000-4000-8000-0000000000a2';
select is(pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000003', (select v from seen2)) $q$) || ' ' || pg_temp.state() || ', ' || pg_temp.gate()
  || ', ' || split_part(pg_temp.con('number = ''C-A3'''), ' +', 1) || ', ' || split_part(pg_temp.con('monthly_fee = 5000000'), ' +', 1), 'ok 1 approved approved, open, ok 1 approved approved, ok 1 draft unapproved',
  'approved with a fee the approver saw, that fee is the approved price; any other clears it');
-- Through the service lines, and by linking a contract that names no deal.
select pg_temp.ready();
select is(pg_temp.con('monthly_fee = null') || ', ' || pg_temp.act('hos', $q$ insert into public.contract_services (contract_id, service_id, monthly_fee) select '27020000-0000-4000-8000-0000000000a2', id, 5000000 from public.services where code = 'social_media' $q$) || ' ' || pg_temp.state()
  || ', ' || pg_temp.act('hos', $q$ update public.contract_services set monthly_fee = 4900000 where contract_id = '27020000-0000-4000-8000-0000000000a2' $q$) || ' ' || pg_temp.state() || ' ' || pg_temp.news(),
  'ok 1 approved approved +16, ok 1 approved approved, ok 1 draft unapproved +18', 'a fee given by the service lines counts the same');
update public.contracts set opportunity_id = null, status = 'draft' where id = '27020000-0000-4000-8000-0000000000a2';
select pg_temp.ready();
update public.sows set contract_id = '27020000-0000-4000-8000-0000000000a2' where id = '74020000-0000-4000-8000-000000000003';
select is(pg_temp.state(), 'draft unapproved', 'a contract that names no deal counts once the SOW names it');
update public.contracts set status = 'cancelled' where id = '27020000-0000-4000-8000-0000000000a2';
select pg_temp.ready();
select is(pg_temp.con('monthly_fee = 1') || ', ' || pg_temp.gate(), 'ok 1 approved approved ' || pg_temp.news() || ', open', 'a cancelled contract does not');
-- Which contract a SOW's names add: the latest version's; a version withdrawn unsigned gives it back to the one before.
update public.contracts set status = 'draft', monthly_fee = 5000000 where id = '27020000-0000-4000-8000-0000000000a2';
insert into public.contracts (id, brand_id, pricing_model, start_on, term_months, monthly_fee)
values ('27020000-0000-4000-8000-0000000000a3', 'b0000000-0000-4000-8000-000000000001', 'retainer', '2027-02-02', 12, 4500000);
update public.sows set status = 'signed', approved_at = clock_timestamp(), approved_by = pg_temp.id('bh'), signed_on = private.sales_today() where id = '74020000-0000-4000-8000-000000000003';
create function pg_temp.fee() returns text language sql volatile as $$
  select coalesce(monthly::text, 'none') from private.deal_contract_price('c2020000-0000-4000-8000-000000000002');
$$;
insert into public.sows (id, brand_id, opportunity_id, version, status, written_by, contract_id) values
  ('74020000-0000-4000-8000-000000000033', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000002', 2, 'draft', pg_temp.id('am'), '27020000-0000-4000-8000-0000000000a3');
select is(pg_temp.fee() || ' ' || pg_temp.sow('signed_on = private.sales_today()', '74020000-0000-4000-8000-000000000033') || ' ' || pg_temp.sow('status = ''superseded''', '74020000-0000-4000-8000-000000000033')
  || ' ' || pg_temp.fee() || ' ' || pg_temp.gate() || ', ' || pg_temp.con('monthly_fee = 1') || ' ' || left(pg_temp.gate(), 23),
  '4500000 ok 1 ok 1 5000000 open, ok 1 signed approved ' || pg_temp.news() || ' The fee on the contract', 'a withdrawn version does not hide the contract of the signed one, whatever it names');
select is((select count(*)::int from public.sows where id = '74020000-0000-4000-8000-000000000033' and signed_on is null), 1, '... nor does it keep a signing date');
select is(has_table_privilege('authenticated', 'private.sow_contract_prices', 'select') or has_function_privilege('authenticated', 'private.deal_contract_price(uuid)', 'execute')
  or has_function_privilege('authenticated', 'private.sow_values(public.sows)', 'execute'), false, 'nobody signed in reads a contract price through the helpers');
insert into public.contracts (brand_id, opportunity_id, pricing_model, start_on, monthly_fee) values ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'retainer', '2027-02-01', 0);
select is((select string_agg(distinct title || ' | ' || body, ' // ') from public.notifications where kind = 'deal_amount' and record_id = 'c0000000-0000-4000-8000-000000000003'),
  'Contract fee, but no price on the proposal: OPP-0003 | Contract: ₹0 a month and ₹0 one-time. Proposal: No price.', 'a fee before any proposal price is told too, a fee of zero included');

-- The gate, on the first deal: proposal 2 at 1,00,000 a month; SOW 3 approved and signed.
insert into public.sows (id, opportunity_id, version, status, proposal_id, file_url, start_on, approved_by, approved_at, signed_on, client_signatory, signed_file_url)
select '74020000-0000-4000-8000-000000000031', 'c2020000-0000-4000-8000-000000000001', 4, 'signed', private.latest_proposal('c2020000-0000-4000-8000-000000000001'), 'https://drive.example/v4.pdf', '2027-02-01',
       pg_temp.id('bh'), now(), private.sales_today(), 'A Client', 'https://drive.example/s4.pdf';
create function pg_temp.con1(p_set text, w text default 'hos') returns text language sql as $$
  select pg_temp.act(w, format('update public.contracts set %s where id = %L', p_set, '27020000-0000-4000-8000-0000000000a1'));
$$;
select is(pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, term_months, monthly_fee)
    values ('27020000-0000-4000-8000-0000000000a1', (select brand_id from public.opportunities where id = 'c2020000-0000-4000-8000-000000000001'), 'c2020000-0000-4000-8000-000000000001', 'retainer', '2027-02-01', 12, 100) $q$)
  || ' ' || (select status::text from public.sows where id = '74020000-0000-4000-8000-000000000031') || ', ' || pg_temp.stage('onboarding', p_msg => true) || ', ' || pg_temp.stage('active', w => 'bh') || ', ' || pg_temp.stage('review', w => 'hos'),
  'ok 1 signed, The fee on the contract is not the price approved with SOW version 4. Set the fee back to the approved price, or write a new SOW version, get it approved and have the client sign it., P0001 stage_gate, P0001 stage_gate',
  'M-1: the contract is saved and the signed SOW stays, but the deal does not go to onboarding, for anyone');
select is(pg_temp.con1('monthly_fee = 10000000') || ', ' || pg_temp.stage('onboarding') || ', ' || pg_temp.con1('monthly_fee = 9000000') || ', ' || pg_temp.stage('active') || ', ' || pg_temp.con1('monthly_fee = 10000000') || ', ' || pg_temp.stage('active'),
  'ok 1, ok 1, ok 1, P0001 stage_gate, ok 1, ok 1', 'back at the approved price it goes on; a change in onboarding stops it before active');
select is(pg_temp.con1('monthly_fee = 9000000') || ', ' || pg_temp.stage('review') || ', ' || pg_temp.stage('nurture') || ', ' || pg_temp.stage('active'), 'ok 1, ok 1, ok 1, P0001 stage_gate', 'an active client moves on, but does not come back from nurture');
select is(pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, file_url, start_on) values ('74020000-0000-4000-8000-000000000032', 'c2020000-0000-4000-8000-000000000001', 'https://drive.example/v5.pdf', '2027-02-01') $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000032', id, 'Reels' from public.services where code = 'social_media' $q$)
  || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000032') || ', ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000032')
  || ', ' || pg_temp.sow('status = ''signed'', signed_on = private.sales_today(), client_signatory = ''A'', signed_file_url = ''https://drive.example/s5.pdf''', '74020000-0000-4000-8000-000000000032') || ', ' || pg_temp.stage('active'),
  'ok 1, ok 1, ok 1, ok 1, ok 1, ok 1', 'or a new SOW version, approved with that fee and signed, lets it through');

-- =====================================================================================================
-- 6c. Asked at once (L-2), and a line taken off (L-3)
-- =====================================================================================================
create function pg_temp.asked() returns text language sql volatile as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.title || ' | ' || n.body || ' | ' || n.link_path, ' // ' order by n.recipient_id), 'nobody') from public.notifications n
  where n.kind = 'decision_needed' and n.record_id = 'c2020000-0000-4000-8000-000000000004';
$$;
update public.proposals set value = 60000000, monthly_value = 5000000 where opportunity_id = 'c2020000-0000-4000-8000-000000000004' and version = 2;
insert into public.sows (id, opportunity_id, version, status, written_by, file_url, start_on) values
  ('74020000-0000-4000-8000-000000000041', 'c2020000-0000-4000-8000-000000000004', 1, 'draft', pg_temp.id('am'), 'https://drive.example/d.pdf', '2027-02-01');
insert into public.sow_items (id, sow_id, service_id, deliverable, owner_department_id) select ('75020000-0000-4000-8000-00000000004' || n)::uuid, '74020000-0000-4000-8000-000000000041', id, 'Line ' || n, department_id
from public.services, generate_series(1, 2) n where code = 'social_media';
select is(pg_temp.asked() || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000041') || ', ' || pg_temp.asked(),
  'nobody, ok 1, 01 SOW to approve: OPP-T02D | Version 1 was sent for approval. Open it to check the values and approve. | /sales/OPP-T02D // 02 SOW to approve: OPP-T02D | Version 1 was sent for approval. Open it to check the values and approve. | /sales/OPP-T02D',
  'L-2: sent for approval, the Founder and the Business Head are asked at once, with no amount');
update public.sows set status = 'draft', reporting_cadence = 'monthly' where id = '74020000-0000-4000-8000-000000000041';
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('bh'), 'role', 'authenticated')::text, true);
update public.sows set status = 'in_review', review_requested_at = now() where id = '74020000-0000-4000-8000-000000000041';
select set_config('request.jwt.claims', '', true);
select is((select string_agg(right(recipient_id::text, 2) || ' ' || c, ' ' order by recipient_id) from (select recipient_id, count(*) c from public.notifications where kind = 'decision_needed' and record_id = 'c2020000-0000-4000-8000-000000000004' group by 1) x),
  '01 2 02 1', 'whoever sends it is not asked');
insert into public.sows (id, brand_id, contract_id, version, status, file_url, start_on)
select '74020000-0000-4000-8000-000000000051', c.brand_id, c.id, 1, 'draft', 'https://drive.example/e.pdf', '2027-02-01' from public.contracts c where c.id = '27020000-0000-4000-8000-0000000000a3';
insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000051', id, 'Line' from public.services where code = 'social_media';
select is(pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000051') || ' ' || pg_temp.now_is($r$ select string_agg(right(n.recipient_id::text, 2) || ' ' || (n.link_path = '/brands/' || b.slug)::text, ' ' order by n.recipient_id)
    from public.notifications n join public.brands b on b.id = n.record_id where n.kind = 'decision_needed' and n.record_type = 'brand' and n.record_id = 'b0000000-0000-4000-8000-000000000001' $r$),
  'ok 1 01 true 02 true', 'for a client without a deal the link opens the brand');

create function pg_temp.off(n int, p_at text default 'now()', w text default 'am') returns text language sql as $$
  select pg_temp.act(w, format('update public.sow_items set archived_at = %s where id = %L', p_at, '75020000-0000-4000-8000-00000000004' || n));
$$;
create function pg_temp.d4() returns text language sql volatile as $$
  select s.status || ' ' || jsonb_array_length(private.sow_values(s) -> 'items') from public.sows s where id = '74020000-0000-4000-8000-000000000041';
$$;
select is(pg_temp.approve('bh', '74020000-0000-4000-8000-000000000041') || ' ' || pg_temp.d4() || ', ' || pg_temp.off(1, w => 'exec') || ', ' || pg_temp.off(1, w => 'emp') || ' ' || pg_temp.d4() || ', ' || pg_temp.off(1) || ' ' || pg_temp.d4(),
  'ok 1 approved 2, ok 0, ok 0 approved 2, ok 1 draft 1', 'L-3: a line is taken off by those who write it; that clears the approval, and the approver no longer sees it');
select is(pg_temp.off(2, w => 'tl') || ' ' || pg_temp.d4() || ', ' || pg_temp.val('tl', $q$ select count(*) from public.sows where id = '74020000-0000-4000-8000-000000000041' $q$)
  || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000041', p_msg => true), 'ok 1 draft 0, 0, Before you send the SOW for approval, add at least one deliverable.', 'a line taken off is no deliverable, and opens the SOW to nobody');
select is(pg_temp.off(2, 'null') || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000041') || ', ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000041')
  || ', ' || pg_temp.sow('status = ''signed'', signed_on = private.sales_today(), client_signatory = ''A'', signed_file_url = ''https://drive.example/s.pdf''', '74020000-0000-4000-8000-000000000041')
  || ', ' || pg_temp.off(2) || ', ' || pg_temp.off(1, 'null'), 'ok 1, ok 1, ok 1, ok 1, P0001 sow_signed, P0001 sow_signed', 'it can be put back; after signing no line goes off or comes back');

-- =====================================================================================================
-- 6d. The contract follows the approved term (user decision 2026-12-25: a change of dates needs a new approval)
-- =====================================================================================================
-- start, end, months of a contract against those approved: y the same (or not known yet), n another term.
create function pg_temp.tm(s date, e date, m int, s2 date, e2 date, m2 int) returns text language sql as $$
  select case when private.terms_match(jsonb_build_array(jsonb_build_object('start_on', s, 'end_on', e, 'term_months', m)),
                                       jsonb_build_array(jsonb_build_object('start_on', s2, 'end_on', e2, 'term_months', m2))) then 'y' else 'n' end;
$$;
select is(concat(pg_temp.tm('2027-02-01', null, null, '2027-02-01', '2028-01-31', 12), pg_temp.tm('2027-02-01', null, 12, '2027-02-01', '2028-01-31', 12), pg_temp.tm('2027-02-01', '2028-01-31', 12, '2027-02-01', null, 12),
                 pg_temp.tm('2027-02-01', '2028-02-01', null, '2027-02-01', null, 12), pg_temp.tm('2027-02-01', null, 12, '2027-02-01', '2028-01-31', null), pg_temp.tm('2027-02-01', '2027-03-31', 2, '2027-02-01', null, null),
                 pg_temp.tm('2027-02-01', '2027-03-31', 2, null, null, null), pg_temp.tm('2027-01-31', '2027-02-28', null, '2027-01-31', null, 1)), 'yyyyyyyy',
  'the same term: no length yet, the months, the end as last day or the day after, a side that names no length, a month end');
select is(concat(pg_temp.tm('2027-02-02', null, null, '2027-02-01', null, 12), pg_temp.tm('2027-02-01', null, 1, '2027-02-01', '2028-01-31', 12), pg_temp.tm('2027-02-01', '2027-07-31', 12, '2027-02-01', null, 12),
                 pg_temp.tm('2027-02-01', '2027-07-31', 12, '2027-02-01', '2028-01-31', 12), pg_temp.tm('2027-02-01', null, 6, '2027-02-01', '2028-01-31', null), pg_temp.tm('2027-02-01', '2028-02-15', null, '2027-02-01', null, 12),
                 pg_temp.tm('2027-02-01', null, 2147483647, '2027-02-01', '2028-01-31', null)), 'nnnnnnn',
  'another term: the start, the months, an end that says less than the months, an end that is not the start and the months');

-- A deal at stage SOW with everything before it done: 50,000 a month for 12 months from 1 February 2027.
insert into public.opportunities (id, code, company_name, source, account_manager_id, stage) values
  ('c2020000-0000-4000-8000-000000000005', 'OPP-T02E', 'Fictional Five', 'website', 'a0000000-0000-4000-8000-000000000008', 'sow');
insert into public.calls (opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
select 'c2020000-0000-4000-8000-000000000005', k::public.call_kind, now(), now(), 'completed', pg_temp.id('am'), pg_temp.form(k) from unnest(array['c1', 'c2']) k;
insert into public.growth_plans (opportunity_id, version, status, presented_on) values ('c2020000-0000-4000-8000-000000000005', 1, 'presented', current_date - 1);
insert into public.proposals (opportunity_id, version, status, sent_at, value, monthly_value, term_months) values ('c2020000-0000-4000-8000-000000000005', 1, 'sent', now(), 60000000, 5000000, 12);
insert into public.sows (id, opportunity_id, version, status, written_by, proposal_id, file_url, start_on) values
  ('74020000-0000-4000-8000-000000000061', 'c2020000-0000-4000-8000-000000000005', 1, 'draft', pg_temp.id('am'), private.latest_proposal('c2020000-0000-4000-8000-000000000005'), 'https://drive.example/five.pdf', '2027-02-01');
insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000061', id, 'Reels' from public.services where code = 'social_media';
insert into n0 values ('5', pg_temp.told2('5'));
create function pg_temp.five() returns text language sql volatile as $$
  select s.status || case when s.approved_at is null then ' unapproved ' else ' approved ' end || pg_temp.news('5') from public.sows s
  where s.opportunity_id = 'c2020000-0000-4000-8000-000000000005' order by s.version desc limit 1;
$$;
create function pg_temp.con5(p_set text, n int default 5) returns text language sql as $$
  select pg_temp.act('hos', format('update public.contracts set %s where id = %L', p_set, '27020000-0000-4000-8000-0000000000a' || n)) || ' ' || pg_temp.five();
$$;
create function pg_temp.approved5() returns text language sql as $$
  select pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000061') || ' ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000061');
$$;
create function pg_temp.to5(p_to text) returns text language sql as $$ select pg_temp.stage(p_to, 'c2020000-0000-4000-8000-000000000005', p_msg => true) $$;
create function pg_temp.last5() returns text language sql volatile as $$
  select title || ' | ' || body from public.notifications where kind = 'deal_amount' and record_id = 'c2020000-0000-4000-8000-000000000005' and recipient_id = pg_temp.id('bh') and title like 'Contract term is not%' order by id limit 1;
$$;
select is(pg_temp.approved5() || ', ' || pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, monthly_fee)
    values ('27020000-0000-4000-8000-0000000000a5', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000005', 'retainer', '2027-02-01', 5000000) $q$) || ' ' || pg_temp.five()
  || ', ' || pg_temp.con5('term_months = 12') || ', ' || pg_temp.con5('end_on = ''2028-01-31''') || ', ' || pg_temp.con5('end_on = null, term_months = null') || ', ' || pg_temp.con5('end_on = ''2028-01-31'''),
  'ok 1 ok 1, ok 1 approved approved +0, ok 1 approved approved +0, ok 1 approved approved +0, ok 1 approved approved +0, ok 1 approved approved +0',
  'a contract filled in after the approval: with no length yet, and then with the approved one, it changes nothing');
select is(pg_temp.con5('end_on = ''2027-07-31''') || ', ' || pg_temp.last5(),
  'ok 1 draft unapproved +2, Contract term is not the agreed one: OPP-T02E | Contract term: from 1 Feb 2027 to 31 Jul 2027. Before: from 1 Feb 2027 to 31 Jan 2028. SOW: from 1 Feb 2027, 12 months. Proposal: ₹50,000 a month, ₹6,00,000 in total, 12 months.',
  'another end is saved, clears the approval and is told to the Business Head and the Founder');
select is(pg_temp.con5('end_on = ''2027-07-31''') || ', ' || pg_temp.con5('number = ''C-A5''') || ', ' || pg_temp.con5('end_on = ''2027-06-30''') || ', ' || pg_temp.con5('end_on = null, term_months = 12') || ', ' || pg_temp.con5('end_on = ''2028-01-31'''),
  'ok 1 draft unapproved +2, ok 1 draft unapproved +2, ok 1 draft unapproved +4, ok 1 draft unapproved +6, ok 1 draft unapproved +6', 'the same term saved again is not told again; the next change is, and the one back');
select is((select string_agg(pg_temp.approved5() || ' ' || pg_temp.con5(x.other) || ' / ' || pg_temp.con5('start_on = ''2027-02-01'', term_months = 12, end_on = null'), ', ' order by x.o)
           from unnest(array['term_months = 1', 'start_on = ''2027-03-01''']) with ordinality x(other, o)),
  'ok 1 ok 1 ok 1 draft unapproved +8 / ok 1 draft unapproved +10, ok 1 ok 1 ok 1 draft unapproved +12 / ok 1 draft unapproved +14', 'so do other months and another start');
-- What the approver sees, and approves.
do $$ begin perform pg_temp.con5('term_months = 6'); end $$;
select is(pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000061') || ' ' || (select concat_ws(' ', v ->> 'start_on', v ->> 'term_months', v ->> 'contract_terms', v ->> 'contract_term_differs', v ->> 'contract_fee_differs')
    from (select pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000061') $q$)::jsonb as v) x),
  'ok 1 2027-02-01 12 [{"end_on": null, "start_on": "2027-02-01", "term_months": 6}] true false', 'the approver sees the contract''s term next to the SOW''s dates and the proposal''s months, and that they differ');
create temp table seen5 on commit drop as select pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000061') $q$)::jsonb as v;
grant select on seen5 to authenticated;
do $$ begin perform pg_temp.con5('term_months = 5'); end $$;
select is(pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000061', (select v from seen5)) $q$), 'P0001 stale_approval', 'a term changed since is not approved unseen');
do $$ begin perform pg_temp.con5('term_months = 6'); end $$;
select is(split_part(pg_temp.approve('bh', '74020000-0000-4000-8000-000000000061') || ' ' || pg_temp.con5('end_on = ''2027-07-31'''), ' +', 1) || ', ' || split_part(pg_temp.con5('end_on = null, term_months = 12'), ' +', 1),
  'ok 1 ok 1 approved approved, ok 1 draft unapproved', 'approved with a term the approver saw, that one is the approved term; the proposal''s clears it');
-- Another contract with a short term next to it.
select is(pg_temp.approved5() || ', ' || pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, term_months)
    values ('27020000-0000-4000-8000-0000000000a6', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000005', 'retainer', '2027-02-01', 1) $q$) || ' ' || split_part(pg_temp.five(), ' +', 1), 'ok 1 ok 1, ok 1 draft unapproved',
  'each contract of the deal needs the approved term, not only the longest');
do $$ begin perform pg_temp.con5('opportunity_id = null', 6); end $$;

-- After signing: the SOW stays, the gate refuses.
create function pg_temp.sign5(p_id uuid default '74020000-0000-4000-8000-000000000061') returns text language sql as $$
  select pg_temp.sow('status = ''signed'', signed_on = private.sales_today(), client_signatory = ''A'', signed_file_url = ''https://drive.example/s5.pdf''', p_id);
$$;
select is(pg_temp.approved5() || ' ' || pg_temp.sign5() || ', ' || split_part(pg_temp.con5('term_months = 1'), ' +', 1) || ', ' || pg_temp.to5('onboarding'),
  'ok 1 ok 1 ok 1, ok 1 signed approved, The dates or the length of the contract are not what was approved with SOW version 1. Set them back, or write a new SOW version, get it approved and have the client sign it.',
  'after signing another term is saved and the SOW stays signed, but the deal does not go to onboarding');

-- =====================================================================================================
-- 6e. A contract is not taken off the deal to open the gate
-- =====================================================================================================
create function pg_temp.off5(p_off text, p_back text) returns text language plpgsql as $$
declare
  r text := split_part(pg_temp.con5(p_off), ' +', 1);
begin
  r := r || ' ' || left(pg_temp.to5('onboarding'), 39);
  perform pg_temp.con5(p_back);
  return r;
end $$;
select is((select string_agg(pg_temp.off5(x.off, x.back), ', ' order by x.o) from (values
    (1, 'opportunity_id = null', 'opportunity_id = ''c2020000-0000-4000-8000-000000000005'''), (2, 'status = ''cancelled''', 'status = ''draft'''),
    (3, 'monthly_fee = null, term_months = 12', 'monthly_fee = 5000000'), (4, 'term_months = null', 'term_months = 1')) x(o, off, back)),
  'ok 1 signed approved The contract of this deal was taken off, ok 1 signed approved The contract of this deal was taken off, ok 1 signed approved The contract of this deal was taken off, ok 1 signed approved The contract of this deal was taken off',
  'taken off the deal, cancelled, or emptied of its fee or its length: the gate stays shut');
-- A new SOW version, approved as the contract is now (or with none) and signed; undone afterwards.
create function pg_temp.again5(p_first text) returns text language plpgsql as $$
declare
  r text;
begin
  begin
    perform pg_temp.con5(p_first);
    r := pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, file_url, start_on) values ('74020000-0000-4000-8000-000000000063', 'c2020000-0000-4000-8000-000000000005', 'https://drive.example/five3.pdf', '2027-02-01') $q$);
    perform pg_temp.act('am', $q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000063', id, 'Reels' from public.services where code = 'social_media' $q$);
    r := r || ' ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000063') || ' ' || pg_temp.approve('bh', '74020000-0000-4000-8000-000000000063')
      || ' ' || pg_temp.sign5('74020000-0000-4000-8000-000000000063') || ' ' || pg_temp.to5('onboarding');
    raise exception using errcode = 'XT003';
  exception when sqlstate 'XT003' then return r;
  end;
end $$;
select is(pg_temp.again5('term_months = 1') || ', ' || pg_temp.again5('opportunity_id = null'), 'ok 1 ok 1 ok 1 ok 1 ok 1, ok 1 ok 1 ok 1 ok 1 ok 1',
  'a new SOW version, approved with the other term or without a contract and signed, opens it');
select is(pg_temp.con5('opportunity_id = null') is not null and pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, term_months, monthly_fee)
    values ('27020000-0000-4000-8000-0000000000a7', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000005', 'retainer', '2027-02-01', 12, 5000000) $q$) = 'ok 1', true, '(another contract takes its place)');
select is(pg_temp.to5('onboarding') || ', ' || split_part(pg_temp.con5('end_on = ''2027-02-28''', 7), ' +', 1) || ', ' || left(pg_temp.to5('active'), 36) || ', ' || split_part(pg_temp.con5('status = ''cancelled''', 7), ' +', 1) || ', ' || left(pg_temp.to5('active'), 39),
  'ok 1, ok 1 signed approved, The dates or the length of the contr, ok 1 signed approved, The contract of this deal was taken off', 'one at the approved fee and term opens it; in onboarding both rules hold again before active');
select is(split_part(pg_temp.con5('status = ''draft'', end_on = null', 7), ' +', 1) || ', ' || pg_temp.finish((select opportunity_id from public.sows where id = '74020000-0000-4000-8000-000000000061')) || pg_temp.to5('active'), 'ok 1 signed approved, ok 1', 'with the approved contract back the deal is active');
-- Active: contracts are renewed as usual.
update n0 set n = pg_temp.told2('5') where d = '5';
select is(pg_temp.con5('end_on = ''2029-01-31'', term_months = 24', 7) || ', ' || pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, term_months)
    values ('27020000-0000-4000-8000-0000000000a8', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000005', 'retainer', '2029-02-01', 6) $q$) || ' ' || pg_temp.five()
  || ', ' || pg_temp.to5('review') || ' ' || pg_temp.to5('nurture') || ' ' || pg_temp.to5('active'),
  'ok 1 signed approved +0, ok 1 signed approved +0, ok 1 ok 1 ok 1', 'an active client''s contract is extended and renewed: nobody is told of a term, and a trip through nurture still opens');
select is(pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, file_url, start_on) values ('74020000-0000-4000-8000-000000000062', 'c2020000-0000-4000-8000-000000000005', 'https://drive.example/five2.pdf', '2027-08-01') $q$)
  || ', ' || pg_temp.act('am', $q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000062', id, 'Reels' from public.services where code = 'social_media' $q$)
  || ', ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000062') || ', ' || pg_temp.approve('bh', '74020000-0000-4000-8000-000000000062') || ', ' || pg_temp.con5('term_months = 36, end_on = ''2030-01-31''', 7),
  'ok 1, ok 1, ok 1, ok 1, ok 1 approved approved +0', 'nor does it clear the approval of the next SOW version, not signed yet');
select is(has_function_privilege('authenticated', 'private.deal_contract_terms(uuid)', 'execute') or has_function_privilege('authenticated', 'private.sow_terms_held(public.sows)', 'execute')
  or has_function_privilege('authenticated', 'private.deal_contract_parts(uuid)', 'execute'), false, 'nobody signed in reads a contract through the new helpers');

-- =====================================================================================================
-- 6f. Review round: who sets a price, the pricing model, asking once, old pages, and four rules without a test
-- =====================================================================================================
select is((select string_agg(pg_temp.act('ops', q, false, true), ', ' order by o) from unnest(array[
    $q$ update public.proposals set monthly_value = 1 where id = '76320000-0000-4000-8000-000000000002' $q$,
    $q$ update public.proposals set value = null, monthly_value = null where id = '76320000-0000-4000-8000-000000000002' $q$,
    $q$ insert into public.proposals (opportunity_id, value) values ('c2020000-0000-4000-8000-000000000002', 1) $q$,
    $q$ insert into public.proposals (opportunity_id, monthly_value) values ('c2020000-0000-4000-8000-000000000002', 1) $q$,
    $q$ insert into public.proposals (id, opportunity_id) values ('76320000-0000-4000-8000-000000000002', 'c2020000-0000-4000-8000-000000000002') on conflict (id) do update set value = 5 $q$,
    $q$ insert into public.proposals (opportunity_id, term_months) values ('c2020000-0000-4000-8000-000000000002', 6) $q$,
    $q$ update public.proposals set valid_until = current_date + 9 where id = '76320000-0000-4000-8000-000000000002' $q$]) with ordinality x(q, o)),
  '42501 price_role, 42501 price_role, 42501 price_role, 42501 price_role, 42501 price_role, ok 1, ok 1', 'M-1: Sales Ops never sets, changes or empties a price; a version without one, and its other fields, are theirs');

-- A deal at stage SOW: 50,000 a month for 12 months from 1 February 2027; its SOW is sent for approval.
insert into public.opportunities (id, code, company_name, source, account_manager_id, stage) values
  ('c2020000-0000-4000-8000-000000000006', 'OPP-T02F', 'Fictional Six', 'website', 'a0000000-0000-4000-8000-000000000008', 'sow');
insert into public.calls (opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
select 'c2020000-0000-4000-8000-000000000006', k::public.call_kind, now(), now(), 'completed', pg_temp.id('am'), pg_temp.form(k) from unnest(array['c1', 'c2']) k;
insert into public.growth_plans (opportunity_id, version, status, presented_on) values ('c2020000-0000-4000-8000-000000000006', 1, 'presented', current_date - 1);
insert into public.proposals (opportunity_id, version, status, sent_at, value, monthly_value, term_months) values ('c2020000-0000-4000-8000-000000000006', 1, 'sent', now(), 60000000, 5000000, 12);
insert into public.sows (id, opportunity_id, version, status, written_by, proposal_id, file_url, start_on) values
  ('74020000-0000-4000-8000-000000000071', 'c2020000-0000-4000-8000-000000000006', 1, 'draft', pg_temp.id('am'), private.latest_proposal('c2020000-0000-4000-8000-000000000006'), 'https://drive.example/six.pdf', '2027-02-01');
insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000071', id, 'Reels' from public.services where code = 'social_media';
insert into n0 values ('6', pg_temp.told2('6'));
create function pg_temp.six() returns text language sql volatile as $$
  select s.status || case when s.approved_at is null then ' unapproved ' else ' approved ' end || pg_temp.news('6') from public.sows s where s.id = '74020000-0000-4000-8000-000000000071';
$$;
create function pg_temp.con6(p_set text, n int default 1) returns text language sql as $$
  select pg_temp.act('hos', format('update public.contracts set %s where id = %L', p_set, '27020000-0000-4000-8000-0000000000b' || n)) || ' ' || pg_temp.six();
$$;
create function pg_temp.approved6() returns text language sql as $$
  select pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.approve('founder', '74020000-0000-4000-8000-000000000071');
$$;
create function pg_temp.to6(p_to text) returns text language sql as $$ select pg_temp.stage(p_to, 'c2020000-0000-4000-8000-000000000006', p_msg => true) $$;
create function pg_temp.asked6() returns bigint language sql volatile as $$
  select count(*) from public.notifications where kind = 'decision_needed' and record_id = 'c2020000-0000-4000-8000-000000000006';
$$;

-- L-3: the same SOW sent again.
select is(pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.asked6()
  || ', ' || pg_temp.sow('status = ''draft''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.asked6()
  || ', ' || pg_temp.sow('status = ''draft'', end_on = ''2028-01-31''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.asked6(),
  'ok 1 2, ok 1 ok 1 2, ok 1 ok 1 4', 'L-3: taken back and sent again as it was, nobody is asked twice; changed, they are');
select is(pg_temp.approve('founder', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.sow('status = ''draft''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071') || ' ' || pg_temp.asked6(),
  'ok 1 ok 1 ok 1 6', '... and so they are for a new approval, after the first one was taken back');

-- M-2: a move from a page that is out of date.
create function pg_temp.move6(p_to text, p_seen text, p_msg boolean default false) returns text language sql as $$
  select pg_temp.act('am', format('select public.move_opportunity(p_opportunity_id => %L, p_stage => %L, p_seen_stage => %L)', 'c2020000-0000-4000-8000-000000000006', p_to, p_seen), p_msg);
$$;
select is(pg_temp.move6('nurture', 'payment') || ', ' || pg_temp.move6('sow', 'payment', true) || ', ' || pg_temp.move6('payment', 'sow') || ', ' || pg_temp.move6('sow', 'payment')
  || ', ' || pg_temp.now_is($r$ select stage::text from public.opportunities where id = 'c2020000-0000-4000-8000-000000000006' $r$),
  'P0001 stage_changed, This deal is at SOW now. Someone moved it after you opened the page, so nothing was moved. Look at the deal again, then choose the stage., ok 1, ok 1, sow',
  'M-2: a move needs the stage the person saw, also when the deal is already where they wanted it');
select is(pg_temp.act('am', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000006', 'lost', null, 'Chose a rival') $q$) || ', ' || pg_temp.move6('payment', 'sow')
  || ', ' || pg_temp.now_is($r$ select stage || ' ' || lost_reason from public.opportunities where id = 'c2020000-0000-4000-8000-000000000006' $r$) || ', ' || pg_temp.move6('sow', 'lost'),
  'ok 1, P0001 stage_changed, lost Chose a rival, ok 1', 'an old page does not open a lost deal again; one that shows it as lost does');

-- L-1: the pricing model and the performance terms count like the fee.
select is(pg_temp.approve('founder', '74020000-0000-4000-8000-000000000071') || ', ' || pg_temp.act('hos', $q$ insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, monthly_fee, performance_terms)
    values ('27020000-0000-4000-8000-0000000000b1', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000006', 'retainer', '2027-02-01', 5000000, '{}') $q$) || ' ' || pg_temp.six()
  || ', ' || pg_temp.con6('performance_terms = ''{"rate": 40}''') || ', ' || pg_temp.con6('performance_terms = ''{"rate": 40}''') || ', ' || pg_temp.con6('performance_terms = ''{"rate": 30}''') || ', ' || pg_temp.con6('performance_terms = null'),
  'ok 1, ok 1 approved approved +0, ok 1 draft unapproved +2, ok 1 draft unapproved +2, ok 1 draft unapproved +4, ok 1 draft unapproved +6',
  'L-1: performance terms after the approval clear it and are told, once for each real change');
select is((select string_agg(distinct title || ' | ' || body, ' // ') from public.notifications where kind = 'deal_amount' and record_id = 'c2020000-0000-4000-8000-000000000006' and body like '%rate 30)%'),
  'Contract pricing changed: OPP-T02F | Contract pricing: Retainer. Before: Retainer with performance terms (rate 30). Proposal: ₹50,000 a month, ₹6,00,000 in total, 12 months. // Contract pricing is not the agreed one: OPP-T02F | Contract pricing: Retainer with performance terms (rate 30). Before: Retainer with performance terms (rate 40). Proposal: ₹50,000 a month, ₹6,00,000 in total, 12 months.',
  'the message names both');
select is(pg_temp.approved6() || ' ' || pg_temp.con6('pricing_model = ''project''') || ', ' || pg_temp.con6('pricing_model = ''project''') || ', ' || pg_temp.con6('pricing_model = ''performance'''),
  'ok 1 ok 1 ok 1 draft unapproved +8, ok 1 draft unapproved +8, ok 1 draft unapproved +10', 'so does another pricing model than the one the approver saw');
do $$ begin perform pg_temp.con6('performance_terms = ''{"rate": 20}'''); perform pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000071'); end $$;
create temp table seen6 on commit drop as select pg_temp.val('bh', $q$ select public.sow_approval_values('74020000-0000-4000-8000-000000000071') $q$)::jsonb as v;
grant select on seen6 to authenticated;
select is((select (v ->> 'contract_pricing') || ' ' || (v ->> 'contract_pricing_differs') || ' ' || (v ->> 'contract_fee_differs') from seen6), '[{"pricing_model": "performance", "performance_terms": {"rate": 20}}] true false',
  'the approver sees how the contract is priced, and that the proposal does not say so');
do $$ begin perform pg_temp.con6('performance_terms = ''{"rate": 21}'''); end $$;
select is(pg_temp.act('bh', $q$ select public.approve_sow('74020000-0000-4000-8000-000000000071', (select v from seen6)) $q$) || ', ' || pg_temp.approve('bh', '74020000-0000-4000-8000-000000000071')
  || ', ' || split_part(pg_temp.con6('number = ''C-B1'''), ' +', 1) || ', ' || split_part(pg_temp.con6('performance_terms = ''{"rate": 22}'''), ' +', 1), 'P0001 stale_approval, ok 1, ok 1 approved approved, ok 1 draft unapproved',
  'terms changed since are not approved unseen; approved as seen they hold, and any other clears it');
select is(pg_temp.approved6() || ' ' || pg_temp.sign5('74020000-0000-4000-8000-000000000071') || ', ' || split_part(pg_temp.con6('performance_terms = null, pricing_model = ''retainer'''), ' +', 1) || ', ' || pg_temp.to6('onboarding'),
  'ok 1 ok 1 ok 1, ok 1 signed approved, The pricing model or the performance terms of the contract are not what was approved with SOW version 1. Set them back, or write a new SOW version, get it approved and have the client sign it.',
  'after signing the contract is saved, and the deal does not go to onboarding');

-- L-4: the length the approver did not know is the SOW's; a contract that leaves the deal; a typed signing date.
create function pg_temp.fresh6(p_contract text) returns text language plpgsql as $$   -- back to a SOW sent for approval, as the owner of the database
begin
  update public.sows set status = 'draft', approved_at = null, approved_by = null, signed_on = null, client_signatory = null, signed_file_url = null where id = '74020000-0000-4000-8000-000000000071';
  execute format('update public.contracts set %s where id = %L', p_contract, '27020000-0000-4000-8000-0000000000b1');
  return pg_temp.approved6();
end $$;
select is(pg_temp.fresh6('term_months = null, end_on = null, performance_terms = null, pricing_model = ''retainer'', monthly_fee = 5000000') || ' ' || split_part(pg_temp.con6('term_months = 12'), ' +', 1) || ', ' || split_part(pg_temp.con6('term_months = 1'), ' +', 1),
  'ok 1 ok 1 ok 1 approved approved, ok 1 draft unapproved', 'L-4: a length the approver saw as not known yet is the SOW''s once it is filled in');
insert into public.contracts (id, brand_id, opportunity_id, pricing_model, start_on, monthly_fee) values
  ('27020000-0000-4000-8000-0000000000b2', 'b0000000-0000-4000-8000-000000000001', 'c2020000-0000-4000-8000-000000000006', 'retainer', '2027-02-01', 1000000);
select is(pg_temp.fresh6('term_months = 12, monthly_fee = 4000000') || ' ' || split_part(pg_temp.six(), ' +', 1) || ', ' || (select split_part(x.r, '+', 1) || (split_part(x.r, '+', 2)::int - x.n)
    from (select pg_temp.told2('6') - n0.n as n, pg_temp.con6('opportunity_id = null', 2) as r from n0 where d = '6') x),
  'ok 1 ok 1 approved approved, ok 1 draft unapproved 2', 'L-4: one of two contracts moved off the deal: the approval is cleared and both are told');
select is(pg_temp.fresh6('monthly_fee = 5000000') || ' ' || pg_temp.sow('signed_on = private.sales_today()', '74020000-0000-4000-8000-000000000071') || ', ' || pg_temp.to6('onboarding'),
  'ok 1 ok 1 ok 1, The client has not signed SOW version 1 yet. Mark it as signed before onboarding.', 'L-4: a signing date typed on a SOW that is not signed opens nothing');
-- L-11: service lines above the contract's own fee.
create function pg_temp.line6(p_monthly bigint, p_service text) returns text language sql as $$
  select split_part(pg_temp.act('hos', format($q$ insert into public.contract_services (contract_id, service_id, monthly_fee) select '27020000-0000-4000-8000-0000000000b1', id, %s from public.services where code = %L $q$, p_monthly, p_service)) || ' ' || pg_temp.six(), ' +', 1);
$$;
select is(pg_temp.line6(3000000, 'photography') || ', ' || pg_temp.line6(2000000, 'social_media') || ', ' || pg_temp.line6(100, 'ai_creative'), 'ok 1 approved approved, ok 1 approved approved, ok 1 draft unapproved', 'L-11: services up to the contract''s fee change nothing; above it they are the price');
do $$ begin update public.contract_services set monthly_fee = 0 where contract_id = '27020000-0000-4000-8000-0000000000b1'; end $$;

-- L-9: a contract that the SOW names is moved off the deal.
update public.sows set contract_id = '27020000-0000-4000-8000-0000000000b1' where id = '74020000-0000-4000-8000-000000000071';
do $$ begin perform pg_temp.con6('opportunity_id = null'); end $$;
select is(pg_temp.sow('reporting_cadence = ''weekly''', '74020000-0000-4000-8000-000000000071') || ', ' || pg_temp.sow('contract_id = ''27020000-0000-4000-8000-0000000000b2''', '74020000-0000-4000-8000-000000000071')
  || ', ' || pg_temp.sow('contract_id = null', '74020000-0000-4000-8000-000000000071') || ', ' || pg_temp.sow('contract_id = ''27020000-0000-4000-8000-0000000000b1''', '74020000-0000-4000-8000-000000000071'),
  'ok 1, 42501, ok 1, 42501', 'L-9: the Account Manager still writes the SOW and takes the contract out; naming another one, or that one again, stays refused');

-- L-4: active once, then a new SOW version: the old "active" does not excuse the contract's term.
select is(pg_temp.fresh6('opportunity_id = ''c2020000-0000-4000-8000-000000000006'', term_months = 12') || ' ' || pg_temp.sign5('74020000-0000-4000-8000-000000000071') || ', ' || pg_temp.to6('onboarding') || ' ' || pg_temp.finish('c2020000-0000-4000-8000-000000000006') || pg_temp.to6('active') || ' ' || pg_temp.to6('sow')
  || ', ' || pg_temp.act('am', $q$ insert into public.sows (id, opportunity_id, file_url, start_on) values ('74020000-0000-4000-8000-000000000072', 'c2020000-0000-4000-8000-000000000006', 'https://drive.example/six2.pdf', '2027-02-01') $q$)
  || ' ' || pg_temp.act('am', $q$ insert into public.sow_items (sow_id, service_id, deliverable) select '74020000-0000-4000-8000-000000000072', id, 'Reels' from public.services where code = 'social_media' $q$)
  || ' ' || pg_temp.sow('status = ''in_review''', '74020000-0000-4000-8000-000000000072'), 'ok 1 ok 1 ok 1, ok 1 ok 1 ok 1, ok 1 ok 1 ok 1', '(active once, back at SOW, version 2 sent for approval)');
update public.opportunity_stage_history set changed_at = now() - interval '1 day' where opportunity_id = 'c2020000-0000-4000-8000-000000000006' and to_stage = 'active';
select is(pg_temp.approve('bh', '74020000-0000-4000-8000-000000000072') || ' ' || pg_temp.sign5('74020000-0000-4000-8000-000000000072') || ', ' || left(pg_temp.con6('term_months = 1'), 4) || ', ' || left(pg_temp.to6('onboarding'), 41),
  'ok 1 ok 1, ok 1, The dates or the length of the contract a', 'L-4: after a new approval the term counts again for a deal that was active before');

-- L-12: a rejected proposal.
insert into public.proposals (opportunity_id, version, status, monthly_value) values ('c2020000-0000-4000-8000-000000000006', 2, 'rejected', 5000000);
update public.opportunities set stage = 'nurture' where id = 'c2020000-0000-4000-8000-000000000006';
update public.opportunities set stage = 'proposal' where id = 'c2020000-0000-4000-8000-000000000006';
select is(pg_temp.to6('pro_forma'), 'The client rejected the latest proposal version. Send a new version first.', 'L-12: a rejected proposal is named as rejected');

-- =====================================================================================================
-- 7. Who
-- =====================================================================================================
select is(pg_temp.matrix($q$ update public.opportunities set stage = 'c1' where id = 'c2020000-0000-4000-8000-000000000002' $q$),
  '1 1 0 0 1 1 1 1 0 0 0 0 0 0', 'moving a deal: BH, Head of Sales, its owner, Sales Ops, its AM (P2-T11)');
select is((select string_agg(u.who, ' ' order by u.n) from pg_temp.users u where pg_temp.val(u.who, $q$ select count(*) from public.opportunity_stage_checks('c2020000-0000-4000-8000-000000000002') $q$) = '14'),
  'founder bh hos exec ops am fin', 'the stage checks follow the deal');
select is(pg_temp.act('am', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'c1', 'Call booked') $q$)
  || ' ' || pg_temp.now_is($r$ select note from public.opportunity_stage_history where opportunity_id = 'c2020000-0000-4000-8000-000000000002' order by changed_at desc limit 1 $r$)
  || ', ' || pg_temp.act('am', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'onboarding') $q$)
  || ', ' || pg_temp.act('emp', $q$ select public.move_opportunity('c2020000-0000-4000-8000-000000000002', 'contacted') $q$),
  'ok 1 Call booked, P0001 stage_order, P0002', 'move_opportunity keeps the note, meets the same gates and the same policies');

select * from finish();
rollback;
