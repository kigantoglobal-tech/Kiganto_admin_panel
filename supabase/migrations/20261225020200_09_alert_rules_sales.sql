-- P2-T02 (3 of 3): the sales alert rules (docs/02 F3 and F5, docs/03 §5, spec A(...)), in P1-T13's engine
-- (20261223140000_08_alerts_engine): each rule is alerts.rule_<code>(p_now) returning setof alerts.hit,
-- listed by alerts.registry_sales().
--
--   call_unclaimed             a call               owner the Head of Sales                 hourly
--   call_notes_missing         a call               owner whoever took the call             hourly (from 20:00 IST)
--   deal_stuck                 a deal in a stage    owner the lead owner, from C1 the AM    daily
--   growth_plan_missing        a deal               owner the AM                            daily
--   proposal_followup_due      a proposal           owner the AM, else the lead owner       daily
--   proposal_approval_waiting  a project            owner the approver                      daily
--   sow_approval_waiting       a SOW                owner the Business Head                 daily
--   sow_not_signed             a deal               owner the AM                            daily
-- onboarding_incomplete is the ninth rule of the spec's Sales module; it reads the checklist P2-T05 builds.
--
-- Calls, proposals and SOWs have no page of their own: the alert's record is the deal (or the brand for a SOW
-- with no deal), and the link opens it.
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, record codes, people's names and
-- dates. Never the company, a price, a note or a reason.

create or replace function alerts.registry_sales()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('call_unclaimed', 'hourly', '{}'::text[],
     '[{"level": 3, "to": ["business_head"], "after_hours": 4}]'::jsonb,
     'Cleared: someone took the call, or it is no longer planned.'),
    ('call_notes_missing', 'hourly', '{}',
     '[{"level": 1, "to": ["sales_head"], "next_working_day_at": "09:30"}]',
     'Cleared: the call notes are complete.'),
    -- Spec: "Head of Sales", no time given for the next three: after 1 more working day.
    ('deal_stuck', 'daily', '{}',
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1}]',
     'Cleared: the deal moved to another stage.'),
    ('growth_plan_missing', 'daily', '{}',
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1}]',
     'Cleared: the growth plan was recorded, or the deal moved.'),
    ('sow_not_signed', 'daily', '{}',
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1}]',
     'Cleared: the SOW was approved and signed, or the deal moved.'),
    ('proposal_followup_due', 'daily', '{}',
     '[{"level": 1, "to": ["sales_head"], "after_hours": {"param": "head_after_days", "times": 24}}]',
     'Cleared: a follow-up was logged, or the proposal was decided.'),
    -- Spec: "Business Head", no time given: after 1 more working day.
    ('proposal_approval_waiting', 'daily', '{}',
     '[{"level": 3, "to": ["business_head"], "after_working_days": 1}]',
     'Cleared: it was approved or returned.'),
    ('sow_approval_waiting', 'daily', '{}',
     '[{"level": 3, "to": ["founder"], "after_working_days": 1}]',
     'Cleared: the SOW was approved, changed or withdrawn.');
$$;
comment on function alerts.registry_sales() is
  'The sales rules (P2-T02): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- The first of these people with access, else the Head of Sales, else the Business Head.
create or replace function alerts.sales_owner(p_people uuid[]) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select x.id from unnest(p_people) with ordinality x(id, n)
                   where x.id is not null and auth_hooks.person_has_access(x.id) order by x.n limit 1),
                  setup.holder('sales_head'), setup.holder('business_head'));
$$;

-- call_unclaimed: a planned C1, C2 or growth plan call within `hours` (24) hours, or already past, with no owner.
create or replace function alerts.rule_call_unclaimed(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('call_unclaimed:' || c.id)::text, 'opportunity'::text, o.id, alerts.sales_owner('{}'),
         alerts.rule_severity('call_unclaimed'),
         case c.kind when 'growth_plan' then 'Growth plan' else upper(c.kind::text) end || ' call with no owner: ' || o.code,
         'Planned for ' || alerts.at_text(c.scheduled_at) || '. Nobody has taken it yet.',
         '/sales/' || o.code, null::text, o.brand_id, null::uuid
  from public.calls c join public.opportunities o on o.id = c.opportunity_id
  where c.kind in ('c1', 'c2', 'growth_plan') and c.status in ('scheduled', 'rescheduled') and c.owner_id is null
    and o.stage not in ('lost', 'nurture')
    and c.scheduled_at <= p_now + make_interval(hours => alerts.num('call_unclaimed', 'hours', 24)::int);
$$;

-- call_notes_missing: a held call whose form is not complete by 20:00 IST that day (midnight for a call held
-- after 20:00). Account reviews are on the brand. Whoever took the call hears of it if they can open the deal or the
-- brand (review L-8: a Team Lead may join a call without seeing the deal), else the Account Manager.
create or replace function alerts.rule_call_notes_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('call_notes_missing:' || c.id)::text, case when o.id is not null then 'opportunity' else 'brand' end::text,
         coalesce(o.id, b.id), alerts.sales_owner(array[
           case when threads.person_sees(c.owner_id, case when o.id is not null then 'opportunity' else 'brand' end, coalesce(o.id, b.id), null) then c.owner_id end,
           o.account_manager_id, o.owner_id, b.account_manager_id]),
         alerts.rule_severity('call_notes_missing'),
         'Call notes missing' || coalesce(': ' || o.code, ''),
         'The call was held on ' || alerts.at_text(c.held_at) || ' and its form is not complete.',
         case when o.id is not null then '/sales/' || o.code else '/brands/' || b.slug end, null::text,
         coalesce(o.brand_id, b.id), null::uuid
  from public.calls c
  left join public.opportunities o on o.id = c.opportunity_id
  left join public.brands b on b.id = c.brand_id
  cross join lateral (select work.local_date(c.held_at) as day) d
  where c.status = 'completed' and c.held_at is not null and c.notes_complete is not true
    and coalesce(o.id, b.id) is not null
    and p_now >= case when c.held_at < (d.day + time '20:00') at time zone work.time_zone()
                      then (d.day + time '20:00') at time zone work.time_zone()
                      else (d.day + 1)::timestamp at time zone work.time_zone() end;
$$;

-- deal_stuck: more than `days` (7) days in the same stage, lead to sow. The key holds the stage, so a deal
-- that moves and is stuck again is a new alert. A duplicate is not a deal.
create or replace function alerts.rule_deal_stuck(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('deal_stuck:' || o.id || ':' || o.stage)::text, 'opportunity'::text, o.id,
         alerts.sales_owner(case when o.stage in ('lead', 'contacted') then array[o.owner_id, o.account_manager_id]
                                 else array[o.account_manager_id, o.owner_id] end),
         alerts.rule_severity('deal_stuck'), 'Deal stuck: ' || o.code,
         'In ' || private.sales_stage_label(o.stage) || ' since ' || alerts.at_text(o.stage_entered_at) || '.',
         '/sales/' || o.code, null::text, o.brand_id, null::uuid
  from public.opportunities o
  where private.sales_stage_rank(o.stage) <= 10 and o.duplicate_of is null
    and o.stage_entered_at < p_now - make_interval(days => alerts.num('deal_stuck', 'days', 7)::int);
$$;

-- growth_plan_missing: `days` (3) days in the growth plan stage without a growth plan.
create or replace function alerts.rule_growth_plan_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('growth_plan_missing:' || o.id)::text, 'opportunity'::text, o.id,
         alerts.sales_owner(array[o.account_manager_id, o.owner_id]),
         alerts.rule_severity('growth_plan_missing'), 'Growth plan not recorded: ' || o.code,
         'In the growth plan stage since ' || alerts.at_text(o.stage_entered_at) || '.',
         '/sales/' || o.code, null::text, o.brand_id, null::uuid
  from public.opportunities o
  where o.stage = 'growth_plan'
    and o.stage_entered_at <= p_now - make_interval(days => alerts.num('growth_plan_missing', 'days', 3)::int)
    and not exists (select 1 from public.growth_plans g where g.opportunity_id = o.id);
$$;

-- proposal_followup_due: a sent proposal (the deal's latest version) whose follow-up date passed with no
-- follow-up on or after it. Logging one moves the date (private.proposal_followed_up).
create or replace function alerts.rule_proposal_followup_due(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('proposal_followup_due:' || p.id)::text, 'opportunity'::text, o.id,
         alerts.sales_owner(array[o.account_manager_id, o.owner_id]),
         alerts.rule_severity('proposal_followup_due'), 'Proposal not followed up: ' || o.code,
         'Version ' || p.version || ', follow-up was due ' || alerts.day_text(p.follow_up_due_on) || '.',
         '/sales/' || o.code, null::text, o.brand_id, null::uuid
  from public.proposals p join public.opportunities o on o.id = p.opportunity_id
  where p.status = 'sent' and o.stage not in ('lost', 'nurture')
    and p.follow_up_due_on < work.local_date(p_now)
    and (p.last_follow_up_at is null or work.local_date(p.last_follow_up_at) < p.follow_up_due_on)
    and not exists (select 1 from public.proposals n where n.opportunity_id = p.opportunity_id and n.version > p.version);
$$;

-- proposal_approval_waiting: an AI and Tech project awaiting its internal approval (docs/02 F21) for `days` (3)
-- days. Owner: its approver. Sales proposals need no approval (Q-15, 2026-12-25).
create or replace function alerts.rule_proposal_approval_waiting(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('proposal_approval_waiting:' || pr.id)::text, 'project'::text, pr.id,
         coalesce((select pr.approver_id where auth_hooks.person_has_access(pr.approver_id)), setup.holder('business_head')),
         alerts.rule_severity('proposal_approval_waiting'), 'Project waiting for approval: ' || pr.code,
         'Waiting since ' || alerts.at_text(pr.waiting_since) || '.',
         f.o_link_path, null::text, pr.brand_id, pr.department_id
  from public.projects pr
  cross join lateral threads.record_facts('project', pr.id, null, null) f
  where pr.status = 'awaiting_approval'
    and pr.waiting_since <= p_now - make_interval(days => alerts.num('proposal_approval_waiting', 'days', 3)::int);
$$;

-- The rules' parameters (P1-T13's list, last replaced in 07_updates): sow_approval_waiting in, below_billing_rule out.
create or replace function alerts.param_spec() returns table (code text, params jsonb)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('task_overdue', '{"tl_after_days": 3, "top_after_days": 7}'::jsonb),
    ('task_blocked', '{"days": 3}'::jsonb),
    ('task_review_waiting', '{"working_days": 1}'::jsonb),
    ('daily_update_missing', '{}'::jsonb),
    ('weekly_summary_missing', '{}'::jsonb),
    ('blocker_unowned', '{"hours": 24}'::jsonb),
    ('handoff_not_accepted', '{"working_days": 1}'::jsonb),
    ('remark_overdue', '{"manager_after_hours": 24}'::jsonb),
    ('decision_overdue', '{}'::jsonb),
    ('call_unclaimed', '{"hours": 24}'::jsonb),
    ('call_notes_missing', '{}'::jsonb),
    ('deal_stuck', '{"days": 7}'::jsonb),
    ('growth_plan_missing', '{"days": 3}'::jsonb),
    ('proposal_followup_due', '{"head_after_days": 7}'::jsonb),
    ('proposal_approval_waiting', '{"days": 3}'::jsonb),
    ('sow_approval_waiting', '{"days": 3}'::jsonb),
    ('sow_not_signed', '{"days": 3}'::jsonb),
    ('onboarding_incomplete', '{"days": 7}'::jsonb),
    ('invoice_not_sent', '{"day": 5}'::jsonb),
    ('invoice_unpaid', '{}'::jsonb),
    ('renewal_due', '{"days": 30}'::jsonb),
    ('client_issue_sla', '{}'::jsonb),
    ('brand_health_red', '{}'::jsonb),
    ('ad_spend_cap', '{"warn_pct": 85, "over_pct": 100}'::jsonb),
    ('roas_below_floor', '{"min_spend_rupees": 2000}'::jsonb),
    ('budget_pacing_off', '{"low_pct": 80, "high_pct": 110}'::jsonb),
    ('ad_account_disconnected', '{}'::jsonb),
    ('creative_fatigue', '{}'::jsonb),
    ('integration_stale', '{}'::jsonb),
    ('posts_behind_plan', '{"gap": 2}'::jsonb),
    ('qc_skipped', '{}'::jsonb),
    ('client_report_not_sent', '{}'::jsonb),
    ('studio_item_late', '{}'::jsonb),
    ('deliverables_behind', '{"pct": 20}'::jsonb),
    ('meeting_conflict', '{}'::jsonb),
    ('access_request_pending', '{"hours": 24}'::jsonb),
    ('joining_documents_due', '{}'::jsonb),
    ('joiner_not_signed_in', '{"working_days": 2}'::jsonb),
    ('setup_incomplete', '{"working_days": 3}'::jsonb),
    ('setup_request_pending', '{"working_days": 1}'::jsonb),
    ('joiner_setup_stale', '{"working_days": 2}'::jsonb),
    ('work_sheet_not_made', '{"working_days": 1}'::jsonb),
    ('work_sheet_sync_failed', '{"runs": 3}'::jsonb),
    ('work_sheet_rows_invalid', '{"working_days": 1}'::jsonb),
    ('capacity_overload', '{"pct": 120}'::jsonb);
$$;

-- sow_approval_waiting: a SOW sent for approval `days` (3) days ago. Owner: the Business Head, else the Founder.
create or replace function alerts.rule_sow_approval_waiting(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('sow_approval_waiting:' || s.id)::text, case when o.id is not null then 'opportunity' else 'brand' end::text,
         coalesce(o.id, b.id), coalesce(setup.holder('business_head'), setup.holder('founder')),
         alerts.rule_severity('sow_approval_waiting'), 'SOW waiting for approval' || coalesce(': ' || o.code, ''),
         'Version ' || s.version || ', sent for approval ' || alerts.at_text(s.review_requested_at) || '.',
         case when o.id is not null then '/sales/' || o.code else '/brands/' || b.slug end, null::text,
         coalesce(s.brand_id, o.brand_id), null::uuid
  from public.sows s
  left join public.opportunities o on o.id = s.opportunity_id
  left join public.brands b on b.id = s.brand_id
  where s.status = 'in_review' and coalesce(o.id, b.id) is not null
    and (o.id is null or o.stage not in ('lost', 'nurture'))
    and s.review_requested_at <= p_now - make_interval(days => alerts.num('sow_approval_waiting', 'days', 3)::int);
$$;

-- sow_not_signed: `days` (3) days after payment (won_at) and the latest SOW is not approved and signed
-- (private.sow_blocker, the gate's own check). High `days` days later.
create or replace function alerts.rule_sow_not_signed(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('sow_not_signed:' || o.id)::text, 'opportunity'::text, o.id,
         alerts.sales_owner(array[o.account_manager_id, o.owner_id]),
         case when o.won_at <= p_now - 2 * d.wait then alerts.max_severity(alerts.rule_severity('sow_not_signed'), 'high')
              else alerts.rule_severity('sow_not_signed') end,
         'SOW not signed: ' || o.code,
         'Payment received ' || alerts.at_text(o.won_at) || '. The SOW is '
           || case when s.any_sow then 'not signed yet.' else 'not written yet.' end,
         '/sales/' || o.code, null::text, o.brand_id, null::uuid
  from public.opportunities o
  cross join lateral (select make_interval(days => alerts.num('sow_not_signed', 'days', 3)::int) as wait) d
  cross join lateral (select count(*) > 0 as any_sow, private.sow_blocker(o.id) is null as signed
                      from public.sows x where x.opportunity_id = o.id) s
  where o.stage in ('payment', 'sow') and o.won_at <= p_now - d.wait and not s.signed;
$$;

revoke all on function alerts.registry_sales(), alerts.sales_owner(uuid[]),
  alerts.rule_call_unclaimed(timestamptz), alerts.rule_call_notes_missing(timestamptz),
  alerts.rule_deal_stuck(timestamptz), alerts.rule_growth_plan_missing(timestamptz),
  alerts.rule_proposal_followup_due(timestamptz), alerts.rule_proposal_approval_waiting(timestamptz),
  alerts.rule_sow_not_signed(timestamptz), alerts.rule_sow_approval_waiting(timestamptz)
  from public, anon, authenticated, service_role;
