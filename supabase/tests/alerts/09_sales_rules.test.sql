-- P2-T02: the sales alert rules (20261225020200_09_alert_rules_sales). Each rule is quiet before its time,
-- raises one alert with the right owner, keeps it to one on the next run, and resolves it when the condition
-- ends. Then: escalation, no hidden text, and who may read the alerts.
begin;
select plan(36);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(r text, t timestamptz) returns void language sql volatile as $$
  select null::void from alerts.run('all', t, r);
$$;
-- "<live alerts> <all episodes> <owner nn> <severity> <title>" of a key.
create function pg_temp.a(k text) returns text language sql stable as $$
  select concat_ws(' ', (select count(*) from public.alerts where dedupe_key = k and state = 'open'),
                   (select count(*) from public.alerts where dedupe_key = k),
                   (select right(owner_id::text, 2) || ' ' || severity || ' ' || title from public.alerts where dedupe_key = k and state = 'open'));
$$;
create function pg_temp.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind, ', ' order by n.kind, n.recipient_id), '')
  from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = k;
$$;
-- 12:00 IST on a Wednesday: far from midnight, a working day.
create temp table t0 on commit drop as select timestamptz '2027-01-13 12:00+05:30' as t;
create function pg_temp.t(i interval default '0') returns timestamptz language sql stable as $$ select t + i from pg_temp.t0; $$;
-- The seeded deals are not part of this test.
update public.opportunities set stage = 'nurture', nurture_until = '2027-06-01' where stage not in ('lost', 'nurture');

insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage, stage_entered_at, won_at) values
  ('c2030000-0000-4000-8000-000000000001', 'OPP-T1', 'HIDDENNAME One', 'website', pg_temp.p(6), pg_temp.p(8), 'c1', pg_temp.t(), null),
  ('c2030000-0000-4000-8000-000000000002', 'OPP-T2', 'HIDDENNAME Two', 'website', pg_temp.p(6), pg_temp.p(8), 'growth_plan', pg_temp.t(), null),
  ('c2030000-0000-4000-8000-000000000003', 'OPP-T3', 'HIDDENNAME Three', 'website', pg_temp.p(6), pg_temp.p(8), 'proposal', pg_temp.t(), null),
  ('c2030000-0000-4000-8000-000000000004', 'OPP-T4', 'HIDDENNAME Four', 'website', pg_temp.p(6), pg_temp.p(8), 'payment', pg_temp.t(), pg_temp.t()),
  ('c2030000-0000-4000-8000-000000000005', 'OPP-T5', 'HIDDENNAME Five', 'website', pg_temp.p(6), pg_temp.p(8), 'lead', pg_temp.t(), null);

-- ---- registry
select is((select string_agg(code, ' ' order by code) from alerts.registry_sales()),
  'below_billing_rule call_notes_missing call_unclaimed deal_stuck growth_plan_missing proposal_approval_waiting proposal_followup_due sow_not_signed',
  'the 7 rules of docs/02 F3 and below_billing_rule of F4');

-- ---- call_unclaimed
insert into public.calls (id, opportunity_id, kind, scheduled_at, notes) values
  ('76130000-0000-4000-8000-000000000001', 'c2030000-0000-4000-8000-000000000001', 'c1', pg_temp.t('48 hours'), '{"goals": "HIDDENNOTE"}'),
  ('76130000-0000-4000-8000-000000000002', 'c2030000-0000-4000-8000-000000000001', 'sales_call', pg_temp.t('1 hour'), null);
select pg_temp.run('call_unclaimed', pg_temp.t('23 hours'));
select is(pg_temp.a('call_unclaimed:76130000-0000-4000-8000-000000000001'), '0 0', 'call_unclaimed: quiet 25 hours before the call');
select pg_temp.run('call_unclaimed', pg_temp.t('24 hours'));
select pg_temp.run('call_unclaimed', pg_temp.t('25 hours'));
select is(pg_temp.a('call_unclaimed:76130000-0000-4000-8000-000000000001'), '1 1 05 high C1 call with no owner: OPP-T1', '... raised once at 24 hours, to the Head of Sales');
select is(pg_temp.a('call_unclaimed:76130000-0000-4000-8000-000000000002'), '0 0', '... a sales call is not one of its kinds');
select pg_temp.run('call_unclaimed', pg_temp.t('28 hours'));
select is(pg_temp.told('call_unclaimed:76130000-0000-4000-8000-000000000001'), '02 alert_escalated, 05 alert_raised', '... the Business Head after 4 hours');
update public.calls set owner_id = pg_temp.p(8) where id = '76130000-0000-4000-8000-000000000001';
select pg_temp.run('call_unclaimed', pg_temp.t('29 hours'));
select is(pg_temp.a('call_unclaimed:76130000-0000-4000-8000-000000000001'), '0 1', '... cleared when someone takes it');

-- ---- call_notes_missing
update public.calls set status = 'completed', held_at = pg_temp.t('48 hours') where id = '76130000-0000-4000-8000-000000000001';
select pg_temp.run('call_notes_missing', pg_temp.t('55 hours 59 minutes'));
select is(pg_temp.a('call_notes_missing:76130000-0000-4000-8000-000000000001'), '0 0', 'call_notes_missing: quiet until 20:00 that day');
select pg_temp.run('call_notes_missing', pg_temp.t('56 hours'));
select pg_temp.run('call_notes_missing', pg_temp.t('57 hours'));
select is(pg_temp.a('call_notes_missing:76130000-0000-4000-8000-000000000001'), '1 1 08 medium Call notes missing: OPP-T1', '... raised once at 20:00, to whoever took the call');
update public.calls set notes = (select jsonb_object_agg(key, 'x') from public.sales_call_form('c1')) where id = '76130000-0000-4000-8000-000000000001';
select pg_temp.run('call_notes_missing', pg_temp.t('58 hours'));
select is(pg_temp.a('call_notes_missing:76130000-0000-4000-8000-000000000001'), '0 1', '... cleared when the form is complete');

-- ---- deal_stuck
select pg_temp.run('deal_stuck', pg_temp.t('7 days'));
select is(pg_temp.a('deal_stuck:c2030000-0000-4000-8000-000000000005:lead'), '0 0', 'deal_stuck: quiet at exactly 7 days');
select pg_temp.run('deal_stuck', pg_temp.t('7 days 1 hour'));
select pg_temp.run('deal_stuck', pg_temp.t('7 days 2 hours'));
select is(pg_temp.a('deal_stuck:c2030000-0000-4000-8000-000000000005:lead'), '1 1 06 medium Deal stuck: OPP-T5', '... a lead goes to the lead owner');
select is(pg_temp.a('deal_stuck:c2030000-0000-4000-8000-000000000001:c1'), '1 1 08 medium Deal stuck: OPP-T1', '... from C1 to the Account Manager');
update public.opportunities set stage = 'contacted' where id = 'c2030000-0000-4000-8000-000000000005';
select pg_temp.run('deal_stuck', pg_temp.t('7 days 3 hours'));
select is(pg_temp.a('deal_stuck:c2030000-0000-4000-8000-000000000005:lead'), '0 1', '... cleared when the deal moves');

-- ---- growth_plan_missing
select pg_temp.run('growth_plan_missing', pg_temp.t('2 days 23 hours'));
select is(pg_temp.a('growth_plan_missing:c2030000-0000-4000-8000-000000000002'), '0 0', 'growth_plan_missing: quiet before 3 days');
select pg_temp.run('growth_plan_missing', pg_temp.t('3 days'));
select pg_temp.run('growth_plan_missing', pg_temp.t('4 days'));
select is(pg_temp.a('growth_plan_missing:c2030000-0000-4000-8000-000000000002'), '1 1 08 medium Growth plan not recorded: OPP-T2', '... raised once, to the Account Manager');
insert into public.growth_plans (opportunity_id, summary) values ('c2030000-0000-4000-8000-000000000002', 'HIDDENNOTE');
select pg_temp.run('growth_plan_missing', pg_temp.t('5 days'));
select is(pg_temp.a('growth_plan_missing:c2030000-0000-4000-8000-000000000002'), '0 1', '... cleared when the plan is recorded');

-- ---- proposal_approval_waiting (and the approver)
insert into public.proposals (id, opportunity_id, version, status, value, monthly_value, term_months, approver_id, review_requested_at) values
  ('76330000-0000-4000-8000-000000000001', 'c2030000-0000-4000-8000-000000000003', 1, 'in_review', 77777700, 6481475, 12, pg_temp.p(5), pg_temp.t());
select pg_temp.run('proposal_approval_waiting', pg_temp.t('2 days'));
select is(pg_temp.a('proposal_approval_waiting:76330000-0000-4000-8000-000000000001'), '0 0', 'proposal_approval_waiting: quiet before 3 days');
select pg_temp.run('proposal_approval_waiting', pg_temp.t('3 days'));
select pg_temp.run('proposal_approval_waiting', pg_temp.t('3 days 1 hour'));
select is(pg_temp.a('proposal_approval_waiting:76330000-0000-4000-8000-000000000001'), '1 1 05 medium Proposal waiting for approval: OPP-T3', '... raised once, to the approver it waits on');
update public.proposals set status = 'approved', approved_at = pg_temp.t('4 days') where id = '76330000-0000-4000-8000-000000000001';
select pg_temp.run('proposal_approval_waiting', pg_temp.t('4 days'));
select is(pg_temp.a('proposal_approval_waiting:76330000-0000-4000-8000-000000000001'), '0 1', '... cleared when it is approved');
insert into public.projects (id, code, unit_id, name, kind, owner_id, status, waiting_since, approver_id)
select '77030000-0000-4000-8000-000000000001', 'PRJ-T2', u.id, 'HIDDENNAME project', (enum_range(null::public.project_kind))[1], pg_temp.p(4), 'awaiting_approval', pg_temp.t(), pg_temp.p(4)
from public.business_units u order by u.code limit 1;
select pg_temp.run('proposal_approval_waiting', pg_temp.t('3 days'));
select is(pg_temp.a('proposal_approval_waiting:77030000-0000-4000-8000-000000000001'), '1 1 04 medium Project waiting for approval: PRJ-T2', '... an AI and Tech project goes to its approver');
update public.projects set status = 'planning' where id = '77030000-0000-4000-8000-000000000001';
select pg_temp.run('proposal_approval_waiting', pg_temp.t('4 days'));
select is(pg_temp.a('proposal_approval_waiting:77030000-0000-4000-8000-000000000001'), '0 1', '... and clears when the project moves on');

-- ---- proposal_followup_due
update public.proposals set status = 'sent', sent_at = pg_temp.t('4 days'), follow_up_due_on = '2027-01-20' where id = '76330000-0000-4000-8000-000000000001';
select pg_temp.run('proposal_followup_due', timestamptz '2027-01-20 23:00+05:30');
select is(pg_temp.a('proposal_followup_due:76330000-0000-4000-8000-000000000001'), '0 0', 'proposal_followup_due: quiet on the day itself');
select pg_temp.run('proposal_followup_due', timestamptz '2027-01-21 09:00+05:30');
select pg_temp.run('proposal_followup_due', timestamptz '2027-01-22 09:00+05:30');
select is(pg_temp.a('proposal_followup_due:76330000-0000-4000-8000-000000000001'), '1 1 08 medium Proposal not followed up: OPP-T3', '... raised once the day after, to the Account Manager');
select pg_temp.run('proposal_followup_due', timestamptz '2027-01-28 09:00+05:30');
select is(pg_temp.told('proposal_followup_due:76330000-0000-4000-8000-000000000001'), '05 alert_escalated, 08 alert_raised', '... the Head of Sales after 7 days');
insert into public.proposal_follow_ups (proposal_id, at, channel, outcome) values ('76330000-0000-4000-8000-000000000001', '2027-01-28 10:00+05:30', 'call', 'HIDDENNOTE');
select pg_temp.run('proposal_followup_due', timestamptz '2027-01-28 11:00+05:30');
select is(pg_temp.a('proposal_followup_due:76330000-0000-4000-8000-000000000001'), '0 1', '... cleared when a follow-up is logged');
select pg_temp.run('proposal_followup_due', timestamptz '2027-02-01 09:00+05:30');
select is(pg_temp.a('proposal_followup_due:76330000-0000-4000-8000-000000000001'), '1 2 08 medium Proposal not followed up: OPP-T3', '... and raised again 3 days after a follow-up with no next date');

-- ---- sow_not_signed
select pg_temp.run('sow_not_signed', pg_temp.t('2 days'));
select is(pg_temp.a('sow_not_signed:c2030000-0000-4000-8000-000000000004'), '0 0', 'sow_not_signed: quiet before 3 days');
select pg_temp.run('sow_not_signed', pg_temp.t('3 days'));
select is(pg_temp.a('sow_not_signed:c2030000-0000-4000-8000-000000000004'), '1 1 08 medium SOW not signed: OPP-T4', '... raised at 3 days with no SOW, to the Account Manager');
insert into public.sows (id, opportunity_id, status) values ('74030000-0000-4000-8000-000000000001', 'c2030000-0000-4000-8000-000000000004', 'sent');
select pg_temp.run('sow_not_signed', pg_temp.t('6 days'));
select is(pg_temp.a('sow_not_signed:c2030000-0000-4000-8000-000000000004'), '1 1 08 high SOW not signed: OPP-T4', '... the same alert, high 3 days later; a sent SOW is not a signed one');
update public.sows set status = 'signed', signed_on = '2027-01-19' where id = '74030000-0000-4000-8000-000000000001';
select pg_temp.run('sow_not_signed', pg_temp.t('7 days'));
select is(pg_temp.a('sow_not_signed:c2030000-0000-4000-8000-000000000004'), '0 1', '... cleared when it is signed');

-- ---- below_billing_rule
insert into public.proposals (id, opportunity_id, version, status, value, monthly_value, term_months) values
  ('76330000-0000-4000-8000-000000000002', 'c2030000-0000-4000-8000-000000000001', 1, 'drafting', 7777700, 648141, 12),
  ('76330000-0000-4000-8000-000000000003', 'c2030000-0000-4000-8000-000000000002', 1, 'drafting', null, null, null);
insert into public.contracts (id, brand_id, pricing_model, start_on, term_months, monthly_fee) values
  ('27030000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', '2027-01-01', 12, 777770);
select pg_temp.run('below_billing_rule', pg_temp.t());
select pg_temp.run('below_billing_rule', pg_temp.t('15 minutes'));
select is(pg_temp.a('below_billing_rule:proposal:76330000-0000-4000-8000-000000000002'), '1 1 06 medium Below the billing minimum: OPP-T1', 'below_billing_rule: a proposal, once, to the lead owner');
select is(pg_temp.a('below_billing_rule:contract:27030000-0000-4000-8000-000000000001'), '1 1 08 medium Below the billing minimum', '... a contract with no deal, to the brand''s Account Manager');
select is(pg_temp.a('below_billing_rule:proposal:76330000-0000-4000-8000-000000000003'), '0 0', '... no price yet raises nothing');
update public.proposals set value = 60000000, monthly_value = 5000000 where id = '76330000-0000-4000-8000-000000000002';
update public.contracts set approved_by = pg_temp.p(2) where id = '27030000-0000-4000-8000-000000000001';
select pg_temp.run('below_billing_rule', pg_temp.t('30 minutes'));
select is(pg_temp.a('below_billing_rule:proposal:76330000-0000-4000-8000-000000000002') || ', ' || pg_temp.a('below_billing_rule:contract:27030000-0000-4000-8000-000000000001'),
  '0 1, 0 1', '... cleared by a higher price or by an approval');

-- ---- text and readers
select is((select count(*)::int from public.alerts a where a.rule_code in (select code from alerts.registry_sales())
             and concat_ws(' ', a.title, a.detail, a.link_path, a.link_query) ~ 'HIDDEN|7777'), 0, 'no alert carries a company name, a note or a price');
create function pg_temp.sees(w uuid) returns int language plpgsql as $$
declare
  n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', w, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.alerts where rule_code = 'sow_not_signed';
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return n;
end $$;
select is((select string_agg(pg_temp.sees(pg_temp.p(n))::text, ' ' order by n) from generate_series(1, 14) n), '1 1 0 0 1 1 1 1 0 0 0 0 0 0',
  'a deal''s alert is read by the Founder, the BH, the Head of Sales, its owner, Sales Ops and its AM, nobody else');

select * from finish();
rollback;
