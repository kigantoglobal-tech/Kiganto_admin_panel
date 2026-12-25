-- P2-T02 (2 of 3): the sales flow in the database (docs/02 F2 to F5).
--
--   Section A  Helpers: today, stage labels, deal codes, version numbers.
--   Section B  Call forms: which fields a call kind needs; calls.notes_complete.
--   Section C  The billing rule (docs/02 F4, settings.billing_rules, TODO(Q-15)).
--   Section D  Stage gates: private.sales_stage_blocker(), the opportunities guard, the history.
--   Section E  SOWs, growth plans.
--   Section F  Proposals and contracts: approvals that hold only for what the approver saw.
--   Section G  RPCs for the pages.
--
-- Who is bound. A stage move is checked for EVERY caller (a job or a definer RPC cannot skip a gate). The
-- other guards bind signed-in callers (current_user = 'authenticated', the Data API), as P1-T04b's do.
-- Computed columns are written for every caller.
--
-- Refusals. 42501: the caller may not write this column, or an approval is missing. P0001: the record is
-- not ready. Every message is a plain sentence the page shows as it is. DETAIL is a stable code for the page:
--   stage_gate, stage_order, lost_reason, sow_unsigned_fields, sow_signed, call_closed, moved_parent,
--   needs_approval, stale_approval

-- =====================================================================================================
-- A. Helpers
-- =====================================================================================================
create or replace function private.sales_today() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.local_date(now());
$$;
comment on function private.sales_today() is 'P2-T02: today in the company time zone (G-09).';

create or replace function private.sales_stage_label(p_stage public.opp_stage) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_stage
    when 'lead' then 'Lead' when 'contacted' then 'Contacted' when 'c1' then 'C1' when 'c2' then 'C2'
    when 'growth_plan' then 'Growth plan' when 'proposal' then 'Proposal' when 'negotiation' then 'Negotiation'
    when 'pro_forma' then 'Pro forma' when 'payment' then 'Payment' when 'sow' then 'SOW'
    when 'onboarding' then 'Onboarding' when 'active' then 'Active' when 'review' then 'Review'
    when 'lost' then 'Lost' when 'nurture' then 'Nurture' end;
$$;

-- lead 1, contacted 2, c1 3, c2 4, growth_plan 5, proposal 6, negotiation 7, pro_forma 8, payment 9, sow 10,
-- onboarding 11, active 12, review 13. lost and nurture are exits and have no place in the order.
create or replace function private.sales_stage_rank(p_stage public.opp_stage) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select array_position(array['lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma',
                              'payment', 'sow', 'onboarding', 'active', 'review']::public.opp_stage[], p_stage);
$$;

create sequence if not exists private.opportunity_code_seq as bigint minvalue 1 start with 1 no cycle;
revoke all on sequence private.opportunity_code_seq from public, anon, authenticated;
create or replace function private.next_opportunity_code() returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n bigint;
  v_code text;
begin
  loop
    n := nextval('private.opportunity_code_seq');
    v_code := 'OPP-' || case when n < 10000 then lpad(n::text, 4, '0') else n::text end;
    exit when not exists (select 1 from public.opportunities o where o.code = v_code);
  end loop;
  return v_code;
end $$;
comment on function private.next_opportunity_code() is
  'P2-T02: the next deal code, OPP-<n>, skipping codes that exist (as private.next_task_key).';

-- The next version of a deal's proposal, growth plan or SOW. The lock keeps two people filing at the same
-- moment from getting the same number.
create or replace function private.next_sales_version(p_table text, p_opportunity uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_table || ':' || coalesce(p_opportunity::text, ''), 0));
  case p_table
    when 'proposals' then select max(x.version) into v from public.proposals x where x.opportunity_id = p_opportunity;
    when 'growth_plans' then select max(x.version) into v from public.growth_plans x where x.opportunity_id = p_opportunity;
    when 'sows' then select max(x.version) into v from public.sows x where x.opportunity_id is not distinct from p_opportunity;
  end case;
  return coalesce(v, 0) + 1;
end $$;

-- =====================================================================================================
-- B. Call forms
-- =====================================================================================================
-- The fields of each call's form (docs/02 F3; wording from the pipeline in prototype/index.html, which holds
-- the blueprint's C1 and C2 fields). The page draws the form from this list and stores calls.notes as
-- {"<key>": value}. Every field listed is required.
create or replace function public.sales_call_form(p_kind public.call_kind)
  returns table (place int, key text, label text)
  language sql immutable security invoker set search_path = public, pg_temp as $$
  select f.place::int, split_part(f.item, '|', 1), split_part(f.item, '|', 2)
  from unnest(case p_kind
    when 'sales_call' then array['requirement|Requirement', 'services|Services of interest', 'budget_range|Budget range',
                                 'c1_plan|C1 date and who takes it']
    when 'c1' then array['goals|Goals', 'needs|Needs', 'services|Services', 'current_setup|Current setup',
                         'audience|Audience', 'budget|Budget', 'timeline|Timeline', 'decision_maker|Decision-maker',
                         'next_step|Next step']
    when 'c2' then array['scope|Scope', 'deliverables|Deliverables', 'platforms|Platforms', 'dependencies|Dependencies',
                         'timeline|Timeline', 'exclusions|Exclusions', 'metrics|Metrics',
                         'proposal_due|Proposal due date']
    when 'growth_plan' then array['proposed_actions|Proposed actions', 'client_response|Client response']
    else array['summary|Summary'] end) with ordinality f(item, place);
$$;
comment on function public.sales_call_form(public.call_kind) is
  'P2-T02: the required fields of a call kind''s form (key in calls.notes, label), in order.';

-- The labels of the fields still empty. An answer counts when it is not null, blank, [] or {}.
create or replace function private.call_form_missing(p_kind public.call_kind, p_notes jsonb) returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(array_agg(f.label order by f.place), '{}')
  from public.sales_call_form(p_kind) f
  where case jsonb_typeof(case when jsonb_typeof(p_notes) = 'object' then p_notes -> f.key end)
          when 'string' then (p_notes ->> f.key) !~ '[^[:space:]]'
          when 'number' then false
          when 'boolean' then false
          when 'array' then p_notes -> f.key = '[]'::jsonb
          when 'object' then p_notes -> f.key = '{}'::jsonb
          else true end;
$$;

create or replace function private.guard_calls() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
begin
  if v_signed_in then
    if (tg_op = 'INSERT' and (new.notes_complete is not null or new.notes_submitted_at is not null))
       or (tg_op = 'UPDATE' and (new.notes_complete, new.notes_submitted_at)
                                is distinct from (old.notes_complete, old.notes_submitted_at)) then
      raise exception using errcode = '42501',
        message = 'Whether the call notes are complete is worked out from the form. Fill in the form instead.';
    end if;
    -- A held call is evidence for its own deal and its own stage only.
    if tg_op = 'UPDATE' and old.status = 'completed'
       and (new.kind, new.opportunity_id, new.brand_id) is distinct from (old.kind, old.opportunity_id, old.brand_id) then
      raise exception using errcode = 'P0001', detail = 'call_closed',
        message = 'This call is already completed, so its type and its deal can no longer change. Record a new call.';
    end if;
  end if;
  new.notes_complete := cardinality(private.call_form_missing(new.kind, new.notes)) = 0;
  if new.notes_complete and new.notes_submitted_at is null then
    new.notes_submitted_at := now();
  end if;
  return new;
end $$;
comment on function private.guard_calls() is
  'P2-T02: calls.notes_complete (every field of the form filled) and notes_submitted_at (first time complete) are the database''s; a completed call keeps its kind and deal.';
create trigger guard_calls before insert or update on public.calls
  for each row execute function private.guard_calls();

-- =====================================================================================================
-- C. The billing rule
-- =====================================================================================================
-- TODO(Q-15): the minimums are the defaults in settings.billing_rules (35,000 rupees a month per service
-- category, 1,00,000 rupees per deed; paise here, G-08), and either the Business Head or the Founder approves
-- an exception.
create or replace function private.billing_minimums() returns table (per_category bigint, per_deed bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (s.value ->> 'min_monthly_per_category_paise')::bigint from public.settings s
                   where s.key = 'billing_rules'
                     and jsonb_typeof(s.value -> 'min_monthly_per_category_paise') = 'number'), 3500000),
         coalesce((select (s.value ->> 'min_per_deed_paise')::bigint from public.settings s
                   where s.key = 'billing_rules'
                     and jsonb_typeof(s.value -> 'min_per_deed_paise') = 'number'), 10000000);
$$;

-- True: under a minimum. False: at or above both. Null: no price yet, so nobody can say (G-10); a gate
-- treats null as "needs approval".
--   * per category: the monthly fee is at least the sum of the floors of the services priced (each service's
--     services.min_monthly_fee, else the setting), and at least one category's.
--   * per deed: the total value. For a proposal its value, else monthly x term. A missing term counts as one
--     month, the only month then committed.
create or replace function private.proposal_below_rule(p_value bigint, p_monthly bigint, p_term int, p_services text[])
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_value is null and p_monthly is null then null
    else coalesce(p_monthly < greatest(m.per_category, f.floors), false)
      or coalesce(p_value::numeric, p_monthly::numeric * greatest(coalesce(p_term, 1), 1)) < m.per_deed end
  from private.billing_minimums() m
  cross join lateral (
    select coalesce(sum(coalesce(s.min_monthly_fee, m.per_category)), 0) as floors
    from (select distinct c as code from unnest(p_services) c) x
    left join public.services s on s.code = x.code) f;
$$;

-- The same for a contract with its service lines. A line priced once only (one_time_fee, no monthly_fee) has
-- no monthly floor. Each monthly line also meets its own floor. When both term_months and end_on are given, the
-- shorter counts.
create or replace function private.contract_below_rule(c public.contracts) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when l.line_low then true
    when p.monthly is null and p.once is null then null
    when p.monthly is null and c.pricing_model in ('retainer', 'hybrid') then null
    else coalesce(p.monthly < greatest(m.per_category, l.floors), false)
      or coalesce(p.monthly, 0) * t.months + coalesce(p.once, 0) < m.per_deed end
  from private.billing_minimums() m
  cross join lateral (
    select coalesce(sum(coalesce(s.min_monthly_fee, m.per_category))
                    filter (where cs.monthly_fee is not null or cs.one_time_fee is null), 0) as floors,
           coalesce(bool_or(cs.monthly_fee < coalesce(s.min_monthly_fee, m.per_category)), false) as line_low,
           sum(cs.monthly_fee) as monthly, sum(cs.one_time_fee) as once
    from public.contract_services cs join public.services s on s.id = cs.service_id
    where cs.contract_id = c.id and (cs.end_on is null or cs.end_on >= private.sales_today())) l
  cross join lateral (
    select coalesce(c.monthly_fee::numeric, l.monthly) as monthly, coalesce(c.one_time_fee::numeric, l.once) as once) p
  cross join lateral (
    select greatest(coalesce(least(
      c.term_months,
      (extract(year from age(c.end_on + 1, c.start_on)) * 12 + extract(month from age(c.end_on + 1, c.start_on)))::int), 1), 1)
      as months) t;
$$;

-- =====================================================================================================
-- D. Stage gates
-- =====================================================================================================
-- Why a deal cannot be at p_to yet, or null. p_from is the last pipeline stage it was in (never lost or
-- nurture). The requirements add up by target: a deal that skips a stage, or comes back from nurture, still
-- needs everything the stages before the target ask for (docs/02 F3 "Exit criteria"). P2-T05 adds the
-- onboarding checklist for active here.
create or replace function private.sales_stage_blocker(p_opportunity uuid, p_from public.opp_stage,
                                                       p_to public.opp_stage) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_to int := private.sales_stage_rank(p_to);
  v_from int := private.sales_stage_rank(p_from);
  v_kind public.call_kind;
  c public.calls;
  v_status public.proposal_status;
begin
  if v_to is null or v_to <= v_from then
    return null;   -- an exit, or a move back
  end if;
  -- The money stages come one after the other: won_at and the SOW alert count from them.
  if v_to >= 9 and v_from < v_to - 1 then
    return format('Move the deal to %s first.',
                  private.sales_stage_label((array['pro_forma', 'payment', 'sow', 'onboarding', 'active']::public.opp_stage[])[v_to - 8]));
  end if;

  foreach v_kind in array array['c1', 'c2']::public.call_kind[] loop
    continue when v_to <= private.sales_stage_rank(v_kind::text::public.opp_stage);
    if not exists (select 1 from public.calls x
                   where x.opportunity_id = p_opportunity and x.kind = v_kind and x.status = 'completed'
                     and x.held_at <= now() and x.owner_id is not null and x.notes_complete) then
      select * into c from public.calls x
      where x.opportunity_id = p_opportunity and x.kind = v_kind and x.status = 'completed'
      order by x.held_at desc nulls last limit 1;
      if not found then
        return format('Record the %s call as completed first.', upper(v_kind::text));
      elsif c.owner_id is null then
        return format('Add who took the %s call first.', upper(v_kind::text));
      elsif c.held_at is null or c.held_at > now() then
        return format('Add when the %s call was held first.', upper(v_kind::text));
      end if;
      return format('Complete the %s form first. Still empty: %s.', upper(v_kind::text),
                    array_to_string(private.call_form_missing(c.kind, c.notes), ', '));
    end if;
  end loop;

  if v_to > 5 and not exists (select 1 from public.growth_plans g
                              where g.opportunity_id = p_opportunity and g.presented_on <= private.sales_today()
                                and g.status in ('presented', 'accepted', 'revised')) then
    return 'Record the growth plan and the date it was presented first.';
  end if;

  if v_to = 7 then
    if not exists (select 1 from public.proposals p
                   where p.opportunity_id = p_opportunity and p.sent_at is not null) then
      return 'Send an approved proposal to the client first.';
    end if;
  elsif v_to > 7 then
    -- The latest version is the one the client agreed to, so that version must be approved and sent.
    select p.status into v_status from public.proposals p
    where p.opportunity_id = p_opportunity order by p.version desc limit 1;
    if v_status is null then
      return 'Send an approved proposal to the client first.';
    elsif v_status not in ('sent', 'accepted') then
      return 'The latest proposal version is not approved and sent yet.';
    end if;
  end if;

  if v_to > 10 and not exists (select 1 from public.sows s
                               where s.opportunity_id = p_opportunity and s.status = 'signed'
                                 and s.signed_on <= private.sales_today()) then
    return 'The client has not signed the SOW yet. Mark the SOW as signed before onboarding.';
  end if;
  return null;
end $$;
comment on function private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage) is
  'P2-T02: the plain reason a deal cannot move to a stage yet, or null (docs/02 F3 exit criteria, cumulative by target stage).';

-- The last pipeline stage a deal was in: its stage, or for a lost or nurtured deal the one it left.
create or replace function private.sales_last_stage(p_opportunity uuid, p_stage public.opp_stage,
                                                    p_lost_at public.opp_stage) returns public.opp_stage
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_stage not in ('lost', 'nurture') then p_stage
    else coalesce(p_lost_at,
                  (select h.from_stage from public.opportunity_stage_history h
                   where h.opportunity_id = p_opportunity and h.from_stage not in ('lost', 'nurture')
                   order by h.changed_at desc, h.created_at desc limit 1),
                  'lead') end;
$$;

create or replace function private.guard_opportunities() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_from public.opp_stage;
  v_why text;
begin
  if tg_op = 'INSERT' then
    if v_signed_in then
      if new.stage <> 'lead' then
        raise exception using errcode = 'P0001', detail = 'stage_order',
          message = 'A new deal starts as a lead. Add it first, then move it through the stages.';
      end if;
      if num_nonnulls(new.won_at, new.lost_at_stage, new.brand_id, new.crm_lead_id) > 0 then
        raise exception using errcode = '42501',
          message = 'The won date, the lost stage, the brand and the CRM id of a deal are filled in by the system.';
      end if;
      new.code := private.next_opportunity_code();
      new.stage_entered_at := now();
      new.owner_assigned_at := case when new.owner_id is not null then now() end;
    else
      new.code := coalesce(new.code, private.next_opportunity_code());
      new.stage_entered_at := coalesce(new.stage_entered_at, now());
    end if;
    return new;
  end if;

  if v_signed_in and (new.code, new.owner_assigned_at, new.stage_entered_at, new.won_at, new.lost_at_stage, new.brand_id, new.crm_lead_id)
     is distinct from (old.code, old.owner_assigned_at, old.stage_entered_at, old.won_at, old.lost_at_stage, old.brand_id, old.crm_lead_id) then
    raise exception using errcode = '42501',
      message = 'The code, the stage dates, the brand and the CRM id of a deal are filled in by the system.';
  end if;
  if new.owner_id is distinct from old.owner_id then
    new.owner_assigned_at := case when new.owner_id is not null then now() end;
  end if;

  if new.stage is distinct from old.stage then
    v_from := private.sales_last_stage(old.id, old.stage, old.lost_at_stage);
    v_why := private.sales_stage_blocker(old.id, v_from, new.stage);
    if v_why is not null then
      raise exception using errcode = 'P0001', message = v_why,
        detail = case when v_why like 'Move the deal to %' then 'stage_order' else 'stage_gate' end;
    end if;
    new.stage_entered_at := now();
    if new.stage = 'lost' then
      new.lost_at_stage := v_from;
    elsif old.stage = 'lost' then
      -- Open again: no longer a loss. The audit log and the stage history keep what it was. In nurture the
      -- stage it left stays readable from the history.
      new.lost_at_stage := null;
      new.lost_reason := null;
    end if;
    if private.sales_stage_rank(new.stage) >= 9 then
      new.won_at := coalesce(old.won_at, now());
    elsif new.stage not in ('lost', 'nurture') then
      new.won_at := null;
    end if;
  end if;
  if new.stage = 'lost' and (old.stage <> 'lost' or new.lost_reason is distinct from old.lost_reason)
     and coalesce(new.lost_reason, '') !~ '[^[:space:]]' then
    raise exception using errcode = 'P0001', detail = 'lost_reason',
      message = 'Say why the deal was lost before you mark it as lost.';
  end if;
  return new;
end $$;
comment on function private.guard_opportunities() is
  'P2-T02: stage gates for every caller (docs/02 F3), a required lost reason, and the system''s columns (code, owner_assigned_at, stage_entered_at, won_at, lost_at_stage).';
create trigger guard_opportunities before insert or update on public.opportunities
  for each row execute function private.guard_opportunities();

-- One history row per stage change, and one when the deal is added (from_stage empty).
create or replace function private.log_opportunity_stage() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_by, changed_at)
    values (new.id, null, new.stage, public.current_person_id(), new.stage_entered_at);
  elsif new.stage is distinct from old.stage then
    insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_by, changed_at)
    values (new.id, old.stage, new.stage, public.current_person_id(), clock_timestamp());
  end if;
  return null;
end $$;
create trigger log_opportunity_stage after insert or update on public.opportunities
  for each row execute function private.log_opportunity_stage();

-- =====================================================================================================
-- E. SOWs and growth plans
-- =====================================================================================================
create or replace function private.guard_sows() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.version := private.next_sales_version('sows', new.opportunity_id);
    new.written_by := public.current_person_id();
  else
    if (new.version, new.written_by) is distinct from (old.version, old.written_by) then
      raise exception using errcode = '42501', message = 'The version and the author of a SOW are filled in by the system.';
    end if;
    if old.opportunity_id is not null and new.opportunity_id is distinct from old.opportunity_id then
      raise exception using errcode = 'P0001', detail = 'moved_parent',
        message = 'A SOW stays with its deal. Write a new one for the other deal.';
    end if;
    -- Signed is signed (docs/02 F6): a change of scope is a new version. The brand and the contract may still
    -- be filled in once they exist.
    if old.status in ('signed', 'superseded')
       and (not (new.status = old.status or (old.status = 'signed' and new.status = 'superseded'))
            or (to_jsonb(new) - array['status', 'brand_id', 'contract_id', 'updated_at', 'updated_by'])
               is distinct from (to_jsonb(old) - array['status', 'brand_id', 'contract_id', 'updated_at', 'updated_by'])
            or (old.brand_id is not null and new.brand_id is distinct from old.brand_id)
            or (old.contract_id is not null and new.contract_id is distinct from old.contract_id)) then
      raise exception using errcode = 'P0001', detail = 'sow_signed',
        message = 'This SOW is signed, so it can no longer change. Create a new version for a change of scope.';
    end if;
  end if;
  if new.status = 'signed' and (tg_op = 'INSERT' or old.status <> 'signed')
     and (new.signed_on is null or new.signed_on > private.sales_today()
          or coalesce(new.client_signatory, '') !~ '[^[:space:]]'
          or coalesce(new.signed_file_url, '') !~ '[^[:space:]]') then
    raise exception using errcode = 'P0001', detail = 'sow_unsigned_fields',
      message = 'To mark the SOW as signed, add the date it was signed (today or earlier), who signed it and the link to the signed file.';
  end if;
  return new;
end $$;
comment on function private.guard_sows() is
  'P2-T02: signed needs a date, a signatory and a file; a signed SOW is frozen (only superseded follows); a SOW never moves to another deal; version and written_by are the system''s.';
create trigger guard_sows before insert or update on public.sows
  for each row execute function private.guard_sows();

create or replace function private.guard_growth_plans() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.status is null or new.status not in ('draft', 'presented', 'accepted', 'revised') then
    raise exception using errcode = 'P0001', message = 'A growth plan is a draft, presented, accepted or revised.';
  end if;
  if tg_op = 'INSERT' then
    new.version := private.next_sales_version('growth_plans', new.opportunity_id);
  elsif new.version is distinct from old.version then
    raise exception using errcode = '42501', message = 'The version of a growth plan is filled in by the system.';
  elsif new.opportunity_id <> old.opportunity_id then
    raise exception using errcode = 'P0001', detail = 'moved_parent',
      message = 'A growth plan stays with its deal. Add a new one for the other deal.';
  end if;
  return new;
end $$;
create trigger guard_growth_plans before insert or update on public.growth_plans
  for each row execute function private.guard_growth_plans();

-- =====================================================================================================
-- F. Proposals and contracts
-- =====================================================================================================
-- Who a proposal waits on: under the billing rule (or with no price) the Business Head, else the Head of
-- Sales. TODO(Q-15): the Founder may approve too (approve_proposal).
create or replace function private.proposal_approver(p_below boolean) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case when p_below is false then setup.holder('sales_head') end,
                  setup.holder('business_head'), setup.holder('founder'));
$$;

-- Replaces P1-T04b's body (same rules), plus: the file and the services clear the approval as the price does
-- (P1-T04b R2-L1); below_billing_rule is computed; in_review records when and who it waits on; sending
-- stamps sent_at and the first follow-up; a version stays with its deal.
create or replace function private.guard_proposals() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_changed boolean := true;
begin
  if v_signed_in then
    if (tg_op = 'INSERT' and num_nonnulls(new.below_billing_rule, new.review_requested_at, new.last_follow_up_at) > 0)
       or (tg_op = 'UPDATE' and (new.version, new.below_billing_rule, new.review_requested_at, new.last_follow_up_at)
                                is distinct from (old.version, old.below_billing_rule, old.review_requested_at, old.last_follow_up_at)) then
      raise exception using errcode = '42501',
        message = 'The version, the billing check, the review date and the last follow-up of a proposal are filled in by the system.';
    end if;
    if tg_op = 'INSERT' then
      new.version := private.next_sales_version('proposals', new.opportunity_id);
      -- A version prices the services the deal asks for, unless it names its own.
      if coalesce(cardinality(new.services), 0) = 0 then
        select o.services_interested into new.services from public.opportunities o where o.id = new.opportunity_id;
      end if;
    elsif new.opportunity_id <> old.opportunity_id then
      raise exception using errcode = 'P0001', detail = 'moved_parent',
        message = 'A proposal stays with its deal. Create a new one for the other deal.';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    v_changed := (new.value, new.monthly_value, new.term_months, new.file_url, new.services)
                 is distinct from (old.value, old.monthly_value, old.term_months, old.file_url, old.services);
  end if;
  if v_changed or new.approved_at is null then
    new.below_billing_rule := private.proposal_below_rule(new.value, new.monthly_value, new.term_months, new.services);
  end if;
  if not v_signed_in then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status in ('approved', 'sent', 'accepted') or new.sent_at is not null then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'A new proposal starts before approval. Save it as a draft or send it for review.';
    end if;
  else
    if new.status = 'approved' and old.status is distinct from 'approved' then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'A proposal is approved with the Approve button, by the Head of Sales, the Business Head or the Founder.';
    end if;
    -- The approval covers what the approver saw: a change of the price, the term, the services or the file
    -- clears it, and so does moving the proposal back before approval.
    if old.approved_at is not null
       and (v_changed or (new.status in ('drafting', 'in_review', 'revised') and new.status is distinct from old.status)) then
      new.approved_at := null;
      new.approver_id := null;
      if new.status not in ('drafting', 'in_review', 'revised') then
        new.status := 'revised';
      end if;
    end if;
    if new.approved_at is null
       and ((new.status in ('sent', 'accepted') and new.status is distinct from old.status)
            or (new.sent_at is not null and new.sent_at is distinct from old.sent_at)) then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'This proposal is not approved yet. Get the price approved before you send it to the client.';
    end if;
    if new.status = 'sent' and old.status <> 'sent' then
      if new.sent_at is not distinct from old.sent_at then
        new.sent_at := now();
      end if;
      if new.follow_up_due_on is not distinct from old.follow_up_due_on then
        new.follow_up_due_on := private.sales_today() + 3;
      end if;
    end if;
  end if;

  if new.status = 'in_review' then
    if tg_op = 'INSERT' or old.status <> 'in_review' then
      new.review_requested_at := now();
    end if;
    if tg_op = 'INSERT' or old.status <> 'in_review' or v_changed then
      new.approver_id := private.proposal_approver(new.below_billing_rule);
    end if;
  elsif new.approved_at is null then
    new.review_requested_at := null;
    new.approver_id := null;
  end if;
  return new;
end $$;
comment on function private.guard_proposals() is
  'P1-T04b round 3, P2-T02: approved only through approve_proposal(); sent and accepted need the approval; a change of price, term, services or file clears it; below_billing_rule, review_requested_at, approver_id, sent_at and version are the system''s.';

create or replace function private.proposal_followed_up() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  foreach v_id in array case when tg_op = 'UPDATE' and old.proposal_id <> new.proposal_id
                             then array[old.proposal_id, new.proposal_id] else array[new.proposal_id] end loop
    perform 1 from public.proposals p where p.id = v_id for update;
    update public.proposals p
    set last_follow_up_at = f.at,
        follow_up_due_on = coalesce(f.next_follow_up_on, work.local_date(f.at) + 3)
    from (select x.at, x.next_follow_up_on from public.proposal_follow_ups x
          where x.proposal_id = v_id order by x.at desc, x.created_at desc limit 1) f
    where p.id = v_id;
  end loop;
  return null;
end $$;
comment on function private.proposal_followed_up() is
  'P2-T02: each follow-up moves proposals.last_follow_up_at and follow_up_due_on (its next date, else 3 days later).';
create trigger proposal_followed_up after insert or update on public.proposal_follow_ups
  for each row execute function private.proposal_followed_up();

create or replace function private.guard_proposal_follow_ups() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' and new.at > now() + interval '5 minutes' then
    raise exception using errcode = 'P0001',
      message = 'A follow-up is logged once it has happened. Use the next follow-up date to plan one.';
  end if;
  return new;
end $$;
create trigger guard_proposal_follow_ups before insert or update on public.proposal_follow_ups
  for each row execute function private.guard_proposal_follow_ups();

-- Contracts. Replaces P1-T04b's body, with two changes:
--   * O-10: the commercial approval is needed only below the billing rule, or while there is no price
--     (docs/02 F4). Without it such a contract is neither active nor signed.
--   * R2-L2: the brand and the dates clear the approval too, as do the service lines (guard_contract_services).
create or replace function private.guard_contracts() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_changed boolean := true;
begin
  if v_signed_in and ((tg_op = 'INSERT' and num_nonnulls(new.below_billing_rule, new.renewal_on) > 0)
                      or (tg_op = 'UPDATE' and (new.below_billing_rule, new.renewal_on)
                                               is distinct from (old.below_billing_rule, old.renewal_on))) then
    raise exception using errcode = '42501',
      message = 'The billing check and the renewal date of a contract are filled in by the system.';
  end if;
  if tg_op = 'UPDATE' then
    v_changed := (new.brand_id, new.pricing_model, new.monthly_fee, new.one_time_fee, new.term_months, new.performance_terms,
                  new.start_on, new.end_on)
                 is distinct from
                 (old.brand_id, old.pricing_model, old.monthly_fee, old.one_time_fee, old.term_months, old.performance_terms,
                  old.start_on, old.end_on);
    if v_changed and v_signed_in then
      new.approved_by := null;
    end if;
  end if;
  if v_changed or new.status = 'draft' or new.status is distinct from old.status
     or new.signed_on is distinct from old.signed_on then
    new.below_billing_rule := private.contract_below_rule(new);
  end if;
  if v_changed then
    new.renewal_on := coalesce(new.end_on, (new.start_on + make_interval(months => new.term_months))::date, new.renewal_on);
  end if;
  if not v_signed_in then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'cancelled') then
      raise exception using errcode = '42501', message = 'A new contract starts as a draft.';
    end if;
    if public.my_role() is distinct from 'finance'
       and (new.gst_rate is distinct from 18 or new.payment_terms_days is distinct from 7) then
      raise exception using errcode = '42501',
        message = 'Finance sets the GST rate and the payment terms. Leave them as they are.';
    end if;
  end if;
  if new.approved_by is null and new.below_billing_rule is distinct from false
     and ((new.status = 'active' and (v_changed or old.status <> 'active'))
          or (new.signed_on is not null and (v_changed or new.signed_on is distinct from old.signed_on))) then
    raise exception using errcode = '42501', detail = 'needs_approval',
      message = case when new.below_billing_rule
        then 'This contract is below the billing minimum. The Business Head or the Founder must approve it before it is signed or active.'
        else 'This contract has no price yet. Add the price, or ask the Business Head or the Founder to approve it, before it is signed or active.' end;
  end if;
  return new;
end $$;
comment on function private.guard_contracts() is
  'P1-T04b round 3, P2-T02: below_billing_rule and renewal_on are computed; a change of brand, price, term or dates clears approved_by; signed or active below the billing rule (or with no price) only with approved_by (docs/02 F4, O-10).';

-- A service line changed: the contract's approval no longer covers it.
create or replace function private.contract_lines_changed(p_contract uuid, p_signed_in boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.contracts;
  v_below boolean;
begin
  select * into c from public.contracts x where x.id = p_contract for update;
  if not found then
    return;
  end if;
  v_below := private.contract_below_rule(c);
  if p_signed_in and v_below is distinct from false and (c.status = 'active' or c.signed_on is not null) then
    raise exception using errcode = '42501', detail = 'needs_approval',
      message = 'This change puts a signed or active contract below the billing minimum. Pause the contract and clear its signing date, change the services, then ask the Business Head or the Founder to approve it.';
  end if;
  update public.contracts x
  set below_billing_rule = v_below, approved_by = case when p_signed_in then null else x.approved_by end
  where x.id = p_contract
    and (x.below_billing_rule is distinct from v_below or (p_signed_in and x.approved_by is not null));
end $$;

create or replace function private.guard_contract_services() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.contract_id, new.service_id, new.monthly_fee, new.one_time_fee, new.start_on, new.end_on)
       is not distinct from (old.contract_id, old.service_id, old.monthly_fee, old.one_time_fee, old.start_on, old.end_on) then
      return null;
    end if;
    if new.contract_id <> old.contract_id then
      perform private.contract_lines_changed(old.contract_id, current_user = 'authenticated');
    end if;
  end if;
  perform private.contract_lines_changed(new.contract_id, current_user = 'authenticated');
  return null;
end $$;
comment on function private.guard_contract_services() is
  'P2-T02 (P1-T04b R2-L2): a service added, re-priced, re-dated or moved re-checks the billing rule and clears contracts.approved_by.';
create trigger guard_contract_services after insert or update on public.contract_services
  for each row execute function private.guard_contract_services();

-- =====================================================================================================
-- G. RPCs
-- =====================================================================================================
-- What an approver approves. The page shows these values and hands the same object back to approve_*; if
-- anything in it changed in between, the approval is refused.
create or replace function private.proposal_approval_values(p public.proposals) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'version', p.version, 'value', p.value, 'monthly_value', p.monthly_value, 'term_months', p.term_months,
    'services', to_jsonb(p.services), 'file_url', p.file_url,
    'below_billing_rule', private.proposal_below_rule(p.value, p.monthly_value, p.term_months, p.services));
$$;
create or replace function private.contract_approval_values(c public.contracts) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'brand_id', c.brand_id, 'pricing_model', c.pricing_model, 'monthly_fee', c.monthly_fee,
    'one_time_fee', c.one_time_fee, 'term_months', c.term_months, 'performance_terms', c.performance_terms,
    'start_on', c.start_on, 'end_on', c.end_on, 'below_billing_rule', private.contract_below_rule(c),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('service', s.code, 'monthly_fee', cs.monthly_fee,
                                          'one_time_fee', cs.one_time_fee, 'start_on', cs.start_on, 'end_on', cs.end_on)
                       order by s.code)
      from public.contract_services cs join public.services s on s.id = cs.service_id
      where cs.contract_id = c.id), '[]'::jsonb));
$$;

create or replace function public.proposal_approval_values(p_proposal_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.proposal_approval_values(p) from public.proposals p
  where p.id = p_proposal_id and public.my_role() in ('founder', 'business_head', 'sales_head')
    and public.can_see_opportunity(p.opportunity_id);
$$;
comment on function public.proposal_approval_values(uuid) is
  'P2-T02: what an approver approves (price, term, services, file); pass the object shown to approve_proposal(). Null for anyone who does not approve pricing.';
create or replace function public.contract_approval_values(p_contract_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.contract_approval_values(c) from public.contracts c
  where c.id = p_contract_id and public.current_person_id() is not null and public.is_top();
$$;
comment on function public.contract_approval_values(uuid) is
  'P2-T02: what the Business Head or the Founder approves (price, dates, service lines); pass the object shown to approve_contract(). Null for anyone else.';

-- P1-T04b's one-argument approvals took no values, so they could approve a price nobody saw. They go; the
-- two-argument ones replace them.
drop function if exists public.approve_proposal(uuid);
drop function if exists public.approve_contract(uuid);

create function public.approve_proposal(p_proposal_id uuid, p_seen jsonb) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  p public.proposals;
begin
  if me is null or public.my_role() is null or public.my_role() not in ('founder', 'business_head', 'sales_head') then
    raise exception using errcode = '42501',
      message = 'Only the Head of Sales, the Business Head or the Founder approves a proposal.';
  end if;
  -- The lock comes before the comparison: a change that was under way is finished and seen, and one that
  -- comes later clears this approval.
  select * into p from public.proposals x where x.id = p_proposal_id for update;
  if not found or not public.can_see_opportunity(p.opportunity_id) then
    raise exception using errcode = 'P0002', message = 'This proposal could not be found.';
  end if;
  if p.status not in ('drafting', 'in_review', 'revised') then
    raise exception using errcode = '42501', message = 'Only a proposal that is waiting for approval can be approved.';
  end if;
  if p_seen is null or p_seen is distinct from private.proposal_approval_values(p) then
    raise exception using errcode = 'P0001', detail = 'stale_approval',
      message = 'This proposal changed after you opened it. Check the new price, services and file, then approve again.';
  end if;
  -- TODO(Q-15): either the Business Head or the Founder approves an exception to the billing rule.
  if private.proposal_below_rule(p.value, p.monthly_value, p.term_months, p.services) is distinct from false
     and not public.is_top() then
    raise exception using errcode = '42501', detail = 'needs_approval',
      message = 'This proposal is below the billing minimum or has no price yet, so the Business Head or the Founder approves it.';
  end if;
  update public.proposals x set status = 'approved', approved_at = now(), approver_id = me where x.id = p_proposal_id;
end $$;
comment on function public.approve_proposal(uuid, jsonb) is
  'P2-T02: approves a proposal exactly as proposal_approval_values() showed it. Head of Sales, Business Head or Founder; below the billing rule the Business Head or the Founder only (TODO Q-15).';

create function public.approve_contract(p_contract_id uuid, p_seen jsonb) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  c public.contracts;
begin
  if me is null or not public.is_top() then
    raise exception using errcode = '42501', message = 'Only the Business Head or the Founder approves a contract.';
  end if;
  -- Service line changes lock the contract row too (contract_lines_changed), so the lines read below are
  -- those of the approval.
  select * into c from public.contracts x where x.id = p_contract_id for update;
  if not found or c.approved_by is not null then
    raise exception using errcode = 'P0002', message = 'This contract is not waiting for approval.';
  end if;
  if p_seen is null or p_seen is distinct from private.contract_approval_values(c) then
    raise exception using errcode = 'P0001', detail = 'stale_approval',
      message = 'This contract changed after you opened it. Check the new price, dates and services, then approve again.';
  end if;
  update public.contracts x set approved_by = me where x.id = p_contract_id;
end $$;
comment on function public.approve_contract(uuid, jsonb) is
  'P2-T02: the Business Head or the Founder approves a contract exactly as contract_approval_values() showed it (TODO Q-15).';

-- Every stage, with why the deal cannot move there yet (null = it can). For the board and the stage picker.
create or replace function public.opportunity_stage_checks(p_opportunity_id uuid)
  returns table (stage public.opp_stage, blocked_reason text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.stage, private.sales_stage_blocker(o.id, private.sales_last_stage(o.id, o.stage, o.lost_at_stage), s.stage)
  from public.opportunities o
  cross join unnest(enum_range(null::public.opp_stage)) s(stage)
  where o.id = p_opportunity_id and public.can_see_opportunity(o.id) and s.stage <> o.stage
  order by s.stage;
$$;
comment on function public.opportunity_stage_checks(uuid) is
  'P2-T02: each other stage of a deal the caller sees, with the plain reason it cannot move there yet (null = it can).';

-- A move with its note in one step. It writes as the caller: the policies and the guard decide.
create or replace function public.move_opportunity(p_opportunity_id uuid, p_stage public.opp_stage,
                                                   p_note text default null, p_lost_reason text default null,
                                                   p_nurture_until date default null) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  update public.opportunities o
  set stage = p_stage,
      lost_reason = case when p_stage = 'lost' then coalesce(p_lost_reason, o.lost_reason) else o.lost_reason end,
      nurture_until = case when p_stage = 'nurture' then coalesce(p_nurture_until, o.nurture_until) else o.nurture_until end
  where o.id = p_opportunity_id and o.stage <> p_stage;
  if not found then
    raise exception using errcode = 'P0002',
      message = 'The deal was not moved. It is already in that stage, or you cannot change it.';
  end if;
  if p_note ~ '[^[:space:]]' then
    update public.opportunity_stage_history h set note = p_note
    where h.id = (select x.id from public.opportunity_stage_history x
                  where x.opportunity_id = p_opportunity_id order by x.changed_at desc, x.created_at desc limit 1);
  end if;
end $$;
comment on function public.move_opportunity(uuid, public.opp_stage, text, text, date) is
  'P2-T02: moves a deal as the caller, with the history note; the stage gates apply as to any write.';

-- =====================================================================================================
-- H. Grants
-- =====================================================================================================
revoke all on function
  private.sales_today(), private.sales_stage_label(public.opp_stage), private.sales_stage_rank(public.opp_stage),
  private.next_opportunity_code(), private.next_sales_version(text, uuid),
  private.call_form_missing(public.call_kind, jsonb), private.billing_minimums(),
  private.proposal_below_rule(bigint, bigint, int, text[]), private.contract_below_rule(public.contracts),
  private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage),
  private.sales_last_stage(uuid, public.opp_stage, public.opp_stage), private.proposal_approver(boolean),
  private.contract_lines_changed(uuid, boolean),
  private.proposal_approval_values(public.proposals), private.contract_approval_values(public.contracts),
  private.guard_calls(), private.guard_opportunities(), private.log_opportunity_stage(), private.guard_sows(),
  private.guard_growth_plans(), private.proposal_followed_up(), private.guard_proposal_follow_ups(),
  private.guard_contract_services(), private.guard_proposals(), private.guard_contracts(),
  public.sales_call_form(public.call_kind), public.proposal_approval_values(uuid), public.contract_approval_values(uuid),
  public.approve_proposal(uuid, jsonb), public.approve_contract(uuid, jsonb), public.opportunity_stage_checks(uuid),
  public.move_opportunity(uuid, public.opp_stage, text, text, date)
  from public, anon, authenticated;
-- The guards run as the caller, so the caller executes the helpers they call (schema private is not in the
-- Data API, so nobody calls one directly).
grant execute on function
  private.sales_today(), private.sales_stage_label(public.opp_stage), private.sales_stage_rank(public.opp_stage),
  private.next_opportunity_code(), private.next_sales_version(text, uuid),
  private.call_form_missing(public.call_kind, jsonb),
  private.proposal_below_rule(bigint, bigint, int, text[]), private.contract_below_rule(public.contracts),
  private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage),
  private.sales_last_stage(uuid, public.opp_stage, public.opp_stage), private.proposal_approver(boolean),
  private.contract_lines_changed(uuid, boolean)
  to authenticated, service_role;
grant execute on function
  public.sales_call_form(public.call_kind), public.proposal_approval_values(uuid), public.contract_approval_values(uuid),
  public.approve_proposal(uuid, jsonb), public.approve_contract(uuid, jsonb), public.opportunity_stage_checks(uuid),
  public.move_opportunity(uuid, public.opp_stage, text, text, date)
  to authenticated;

-- =====================================================================================================
-- I. Rows that were there before
-- =====================================================================================================
-- Existing rows get the computed values and the first history row that new ones get.
update public.contracts c set below_billing_rule = private.contract_below_rule(c)
where c.below_billing_rule is distinct from private.contract_below_rule(c);
update public.proposals p set below_billing_rule = private.proposal_below_rule(p.value, p.monthly_value, p.term_months, p.services)
where p.below_billing_rule is distinct from private.proposal_below_rule(p.value, p.monthly_value, p.term_months, p.services);
update public.calls c set notes_complete = cardinality(private.call_form_missing(c.kind, c.notes)) = 0
where c.notes_complete is null;
insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_at)
select o.id, null, o.stage, coalesce(o.stage_entered_at, o.created_at) from public.opportunities o
where not exists (select 1 from public.opportunity_stage_history h where h.opportunity_id = o.id);
