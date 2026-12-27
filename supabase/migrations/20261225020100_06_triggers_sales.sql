-- P2-T02 (2 of 3): the sales flow in the database (docs/02 F2 to F5).
--
--   Section A  Helpers: today, stage labels, deal codes, version numbers.
--   Section B  Call forms: which fields a call kind needs; calls.notes_complete.
--   Section C  The billing minimum (docs/02 F4, settings.billing_rules): information, it blocks nothing.
--   Section D  Stage gates: private.sales_stage_blocker(), the opportunities guard, the history.
--   Section E  SOWs: written, approved for what the approver saw, signed. Growth plans.
--   Section F  Proposals and contracts: no approval (Q-15, 2026-12-25); the Business Head and the Founder are told
--              each deal's amount, and a contract whose fee, pricing or term is not the agreed one.
--   Section G  RPCs for the pages.
--
-- Who is bound. A stage move is checked for EVERY caller (a job or a definer RPC cannot skip a gate). The
-- other guards bind signed-in callers (current_user = 'authenticated', the Data API), as P1-T04b's do.
-- Computed columns are written for every caller.
--
-- Refusals. 42501: the caller may not write this column, or an approval is missing. P0001: the record is
-- not ready. Every message is a plain sentence the page shows as it is. DETAIL is a stable code for the page:
--   stage_gate, stage_order, lost_reason, sow_unsigned_fields, sow_signed, sow_incomplete, sow_dates, bad_link,
--   call_closed, moved_parent, needs_approval, not_approver, not_waiting, stale_approval, unknown_service, price_role,
--   stage_changed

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

-- Who hears of each deal's amount and approves its SOW (Q-15).
create or replace function private.deal_approvers() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array_agg(x.id) from public.people x
  where x.role in ('founder', 'business_head') and auth_hooks.person_has_access(x.id);
$$;

-- One writer at a time on a deal's SOWs (the key next_sales_version uses): a new version, a change of a SOW or
-- its lines, an approval and a move to onboarding wait for each other. Row locks come first, this lock second.
create or replace function private.lock_deal_sows(p_opportunity uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sows:' || p_opportunity::text, 0))
  where p_opportunity is not null;
$$;

-- Paise as rupees with Indian grouping: 96000000 is ₹9,60,000 (G-08).
create or replace function private.rupees(p_paise bigint) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select '₹' || case when length(x.n) > 3
                     then regexp_replace(left(x.n, -3), '(\d)(?=(\d\d)+$)', '\1,', 'g') || ',' || right(x.n, 3) else x.n end
         || case when p_paise % 100 <> 0 then '.' || lpad((p_paise % 100)::text, 2, '0') else '' end
  from (select (p_paise / 100)::text as n) x;
$$;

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
    if tg_op = 'UPDATE' and (old.status = 'completed' or old.held_at is not null or old.notes_submitted_at is not null)
       and (new.kind, new.opportunity_id, new.brand_id) is distinct from (old.kind, old.opportunity_id, old.brand_id) then
      raise exception using errcode = 'P0001', detail = 'call_closed',
        message = 'This call is already held or written up, so its type and its deal can no longer change. Record a new call.';
    end if;
  end if;
  new.notes_complete := cardinality(private.call_form_missing(new.kind, new.notes)) = 0;
  if new.notes_complete and new.notes_submitted_at is null then
    new.notes_submitted_at := now();
  end if;
  return new;
end $$;
comment on function private.guard_calls() is
  'P2-T02: calls.notes_complete (every field of the form filled) and notes_submitted_at (first time complete) are the database''s; a held or written-up call keeps its kind and deal.';
create trigger guard_calls before insert or update on public.calls
  for each row execute function private.guard_calls();

-- =====================================================================================================
-- C. The billing rule
-- =====================================================================================================
-- The minimums are in settings.billing_rules (35,000 rupees a month per service category, 1,00,000 rupees per
-- deed; paise here, G-08). Below them is a flag for people to see, never a block (Q-15, 2026-12-25).
create or replace function private.billing_minimums() returns table (per_category bigint, per_deed bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (s.value ->> 'min_monthly_per_category_paise')::bigint from public.settings s
                   where s.key = 'billing_rules'
                     and jsonb_typeof(s.value -> 'min_monthly_per_category_paise') = 'number'), 3500000),
         coalesce((select (s.value ->> 'min_per_deed_paise')::bigint from public.settings s
                   where s.key = 'billing_rules'
                     and jsonb_typeof(s.value -> 'min_per_deed_paise') = 'number'), 10000000);
$$;

-- True: under a minimum. False: at or above both. Null: no price yet, so nobody can say (G-10).
--   * per category: the monthly fee is at least the sum of the floors of the services priced (each service's
--     services.min_monthly_fee, else the setting), and at least one category's.
--   * per deed: the total value. For a proposal its value, else monthly x term. A missing term counts as one
--     month, the only month then committed. A total with a term but no monthly value is spread over the term.
create or replace function private.proposal_below_rule(p_value bigint, p_monthly bigint, p_term int, p_services text[])
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_value is null and p_monthly is null then null
    else coalesce(coalesce(p_monthly::numeric, p_value::numeric / nullif(p_term, 0)) < greatest(m.per_category, f.floors), false)
      or coalesce(p_value::numeric, p_monthly::numeric * greatest(coalesce(p_term, 1), 1)) < m.per_deed end
  from private.billing_minimums() m
  cross join lateral (
    select coalesce(sum(coalesce(s.min_monthly_fee, m.per_category)), 0) as floors
    from (select distinct c as code from unnest(p_services) c) x
    left join public.services s on s.code = x.code) f;
$$;

-- The same for a contract with its service lines. A line priced once only (a one_time_fee above 0, no
-- monthly_fee) has no monthly floor. Each monthly line also meets its own floor. When both term_months and end_on are given, the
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
                    filter (where cs.monthly_fee is not null or coalesce(cs.one_time_fee, 0) = 0), 0) as floors,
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
--
-- Onboarding needs the deal's latest SOW version approved and signed. It is checked each time a deal enters
-- onboarding or a later stage from outside them, also from nurture or lost (security M-1), and so are the fee and the
-- term of the deal's contract: they are those approved with that SOW (private.contract_blocker). A client who is active
-- already moves between active and review without it, while a new SOW version is being written.
create or replace function private.sow_blocker(p_opportunity uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.sows;
begin
  select * into s from public.sows x
  where x.opportunity_id = p_opportunity and x.status <> 'superseded' order by x.version desc limit 1;
  if not found then
    return 'There is no SOW yet. Write it, get it approved and have the client sign it before onboarding.';
  elsif s.approved_at is null then
    return format('SOW version %s is not approved yet. The Business Head or the Founder approves it, then the client signs it.', s.version);
  elsif s.status <> 'signed' or s.signed_on is null or s.signed_on > private.sales_today() then
    return format('The client has not signed SOW version %s yet. Mark it as signed before onboarding.', s.version);
  elsif s.proposal_id is distinct from private.latest_proposal(p_opportunity) then
    return 'There is a newer proposal than the one in the signed SOW. Write a new SOW version for it.';
  end if;
  return null;
end $$;

-- The contracts of a deal: those that name it, and the one its latest SOW version with a contract names (a version that
-- was withdrawn unsigned does not count). An ended or cancelled contract no longer counts.
create or replace function private.deal_contracts(p_opportunity uuid) returns setof public.contracts
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.* from public.contracts c
  where c.status not in ('ended', 'cancelled')
    and (c.opportunity_id = p_opportunity
         or c.id = (select s.contract_id from public.sows s
                    where s.opportunity_id = p_opportunity and s.contract_id is not null
                      and (s.status <> 'superseded' or s.signed_on is not null)
                    order by s.version desc limit 1));
$$;

-- Their price: the fee on the contract, or the sum of its service lines still running when that is more (a line is never
-- a way past the fee) or when there is no fee. More than one contract adds up.
-- Null, null: no contract, or no fee on it yet. Else an empty part is 0.
create or replace function private.deal_contract_price(p_opportunity uuid)
  returns table (monthly bigint, once bigint, term int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(f.monthly) + count(f.once) > 0 then coalesce(sum(f.monthly), 0)::bigint end,
         case when count(f.monthly) + count(f.once) > 0 then coalesce(sum(f.once), 0)::bigint end,
         max(c.term_months)
  from private.deal_contracts(p_opportunity) c
  cross join lateral (
    select greatest(c.monthly_fee::numeric, sum(cs.monthly_fee)) as monthly, greatest(c.one_time_fee::numeric, sum(cs.one_time_fee)) as once
    from public.contract_services cs
    where cs.contract_id = c.id and (cs.end_on is null or cs.end_on >= private.sales_today())) f;
$$;

-- Is a contract's price the proposal's? Monthly and one-time are compared on their own. A proposal's one-time part is
-- its total less the months; a rest below one rupee a month is rounding. A proposal with only a total does not say how it
-- splits, so then the contract's total counts. No price on the proposal: no.
create or replace function private.price_matches(p public.proposals, p_monthly bigint, p_once bigint, p_term int) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(case
    when num_nonnulls(p.value, p.monthly_value) = 0 then false
    when p.monthly_value is null then
      abs(p_monthly::numeric * t.m + p_once - p.value) < case when p_monthly > 0 then t.m * 100 else 1 end
    else p_monthly = p.monthly_value
         and p_once = case when r.rest >= t.m * 100 then r.rest else 0 end end, false)
  from (select greatest(coalesce(p.term_months, p_term, 1), 1) as m) t
  cross join lateral (select coalesce(p.value - p.monthly_value::numeric * t.m, 0) as rest) r;
$$;

-- The terms of a deal's contracts: one {start_on, end_on, term_months} for each. An empty list: no contract.
create or replace function private.deal_contract_terms(p_opportunity uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('start_on', c.start_on, 'end_on', c.end_on, 'term_months', c.term_months)
                            order by c.start_on, c.end_on, c.term_months), '[]')
  from private.deal_contracts(p_opportunity) c;
$$;

-- The term a SOW is approved with: its dates, and the months of the proposal whose price it carries.
create or replace function private.sow_term(s public.sows) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_array(jsonb_build_object('start_on', s.start_on, 'end_on', s.end_on,
           'term_months', (select p.term_months from public.proposals p where p.id = s.proposal_id)));
$$;

-- Does a term end where its start and its months say? People write the last day (31 January) or the day after it
-- (1 February); both are right. Null when a part is not known. The cap keeps a mistyped length within the date range.
create or replace function private.term_ends(p_start date, p_months int, p_end date) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select p_end - (p_start + make_interval(months => case when p_months > 1200 then 1200 else p_months end))::date in (-1, 0);
$$;

-- Is one contract's term an approved one? The start, the end and the months are compared where both have them. An end
-- on one side only is compared with the start and the months of the other. What is empty is "not known yet": it
-- differs from nothing.
create or replace function private.term_matches(p_term jsonb, p_approved jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(t.start_on = a.start_on, true)
     and coalesce(case when a.end_on is not null then t.end_on = a.end_on
                       else private.term_ends(t.start_on, a.term_months, t.end_on) end, true)
     and coalesce(case when a.term_months is not null then t.term_months = a.term_months
                       else private.term_ends(t.start_on, t.term_months, a.end_on) end, true)
  from jsonb_to_record(p_term) as t(start_on date, end_on date, term_months int),
       jsonb_to_record(p_approved) as a(start_on date, end_on date, term_months int);
$$;

-- The same for all contracts of a deal: each has an approved term, and no approved term is left without its contract.
-- No contract: nothing to compare.
create or replace function private.terms_match(p_terms jsonb, p_approved jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select p_terms = '[]'
      or (not exists (select 1 from jsonb_array_elements(p_terms) t
                      where not exists (select 1 from jsonb_array_elements(p_approved) a where private.term_matches(t, a)))
          and not exists (select 1 from jsonb_array_elements(p_approved) a
                          where not exists (select 1 from jsonb_array_elements(p_terms) t where private.term_matches(t, a))));
$$;

-- How a deal's contracts are priced: the pricing model and the performance terms of each, equal ones once. An empty
-- list: no contract.
create or replace function private.deal_contract_pricing(p_opportunity uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('pricing_model', c.pricing_model,
           'performance_terms', case when c.performance_terms in ('{}', '[]', 'null', '""') then null else c.performance_terms end)), '[]')
  from private.deal_contracts(p_opportunity) c;
$$;

-- Does one of them earn on performance? A proposal states a fixed price, so that is never its price.
create or replace function private.has_performance(p_pricing jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select exists (select 1 from jsonb_array_elements(p_pricing) x
                 where x ->> 'pricing_model' = 'performance' or x ->> 'performance_terms' is not null);
$$;

-- What a deal's contracts have now: a contract, a fee, a length (an end or a number of months).
create or replace function private.deal_contract_parts(p_opportunity uuid) returns text[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array_remove(array[
    case when count(*) > 0 then 'contract' end,
    case when count(c.end_on) + count(c.term_months) > 0 then 'length' end,
    case when (select x.monthly is not null from private.deal_contract_price(p_opportunity) x) then 'fee' end], null)
  from private.deal_contracts(p_opportunity) c;
$$;

-- What a deal's SOW was approved with, as far as the contract goes. Kept apart from sows, whose readers may not see
-- prices. It counts for that approval only (approved_at). Written by approve_sow, and parts by deal_contract_changed.
create table private.sow_contract_prices (
  sow_id uuid primary key references public.sows(id) on delete cascade,
  monthly bigint,                      -- the contract's price the approver saw; null: there was none
  once bigint,
  terms jsonb not null,                -- the approved terms: the contracts' own if the approver saw any, else the SOW's
  pricing jsonb not null default '[]', -- the pricing model and performance terms the approver saw; empty: no contract
  parts text[] not null default '{}',  -- what the deal's contracts had at the approval or at any time since
  approved_at timestamptz not null
);
alter table private.sow_contract_prices enable row level security;
revoke all on private.sow_contract_prices from public, anon, authenticated, service_role;
comment on table private.sow_contract_prices is
  'P2-T02 (security M-1): the contract price, pricing model and term approved with a SOW; the onboarding gate compares the contract with them.';

-- Is the deal's contract still at the price approved with this SOW? That is the contract's own price if the approver
-- saw one, else the proposal's. A deal with no contract, or no fee on it yet, has nothing to compare.
create or replace function private.sow_price_held(s public.sows) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when c.monthly is null then true
    when q.monthly is not null then (c.monthly, c.once) = (q.monthly, q.once)
    else coalesce((select private.price_matches(p, c.monthly, c.once, c.term) from public.proposals p where p.id = s.proposal_id), false) end
  from private.deal_contract_price(s.opportunity_id) c
  left join private.sow_contract_prices q on q.sow_id = s.id and q.approved_at = s.approved_at;
$$;

-- Was the deal active already, since this approval? Then its contract is renewed and re-dated as usual: the term no
-- longer counts, only the fee does (a client who comes back from nurture or lost).
create or replace function private.deal_onboarded(p_opportunity uuid, p_since timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.opportunities o where o.id = p_opportunity and o.stage in ('active', 'review'))
      or exists (select 1 from public.opportunity_stage_history h
                 where h.opportunity_id = p_opportunity and h.to_stage = 'active' and h.changed_at >= coalesce(p_since, '-infinity'));
$$;

-- Is the deal's contract still at the term approved with this SOW (start, end, months)? User decision 2026-12-25: a
-- change of dates after the approval needs a new approval, on the contract too.
create or replace function private.sow_terms_held(s public.sows) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.deal_onboarded(s.opportunity_id, s.approved_at)
      or private.terms_match(private.deal_contract_terms(s.opportunity_id),
           coalesce((select q.terms from private.sow_contract_prices q where q.sow_id = s.id and q.approved_at = s.approved_at),
                    private.sow_term(s)));
$$;

-- Is it still priced the way approved with this SOW (user decision: this counts like the fee, also after the deal was
-- active)? If the approver saw a contract, its pricing model and performance terms stay as they were; if not, the
-- contract has no performance part.
create or replace function private.sow_pricing_held(s public.sows) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.pricing = '[]'
      or case when coalesce(q.pricing, '[]') <> '[]' then c.pricing = q.pricing else not private.has_performance(c.pricing) end
  from private.deal_contract_pricing(s.opportunity_id) c(pricing)
  left join private.sow_contract_prices q on q.sow_id = s.id and q.approved_at = s.approved_at;
$$;

-- A contract that was on the deal at the approval or since is not taken off, cancelled or emptied to open the gate: else
-- it could come back with any fee or term once the deal is active. One at the approved fee and term may replace it.
create or replace function private.contract_blocker(p_opportunity uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select format(case
    when not private.sow_price_held(s) then
      'The fee on the contract is not the price approved with SOW version %s. Set the fee back to the approved price, or write a new SOW version, get it approved and have the client sign it.'
    when not private.sow_pricing_held(s) then
      'The pricing model or the performance terms of the contract are not what was approved with SOW version %s. Set them back, or write a new SOW version, get it approved and have the client sign it.'
    when not private.sow_terms_held(s) then
      'The dates or the length of the contract are not what was approved with SOW version %s. Set them back, or write a new SOW version, get it approved and have the client sign it.'
    when not private.deal_onboarded(p_opportunity, s.approved_at)
         and exists (select 1 from private.sow_contract_prices q where q.sow_id = s.id and q.approved_at = s.approved_at
                       and not q.parts <@ private.deal_contract_parts(p_opportunity)) then
      'The contract of this deal was taken off or cancelled, or its fee or length was taken out, after SOW version %s was approved. Add a contract with the approved fee and term, or write a new SOW version, get it approved and have the client sign it.'
    end, s.version)
  from public.sows s
  where s.opportunity_id = p_opportunity and s.status <> 'superseded' order by s.version desc limit 1;
$$;

create or replace function private.latest_proposal(p_opportunity uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.proposals p where p.opportunity_id = p_opportunity order by p.version desc limit 1;
$$;

create or replace function private.sales_stage_blocker(p_opportunity uuid, p_from public.opp_stage,
                                                       p_to public.opp_stage) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_to int := private.sales_stage_rank(p_to);
  v_from int := private.sales_stage_rank(p_from);
  v_kind public.call_kind;
  c public.calls;
  v_status public.proposal_status;
  -- Where the deal is now: null in lost and nurture.
  v_now int := (select private.sales_stage_rank(o.stage) from public.opportunities o where o.id = p_opportunity);
  v_sow boolean := v_to >= 11 and (coalesce(v_now, 0) < 11 or (v_now = 11 and v_to > 11));
begin
  if v_to is null or v_to <= v_from then   -- an exit, or a move back
    return case when v_sow then coalesce(private.sow_blocker(p_opportunity), private.contract_blocker(p_opportunity)) end;
  end if;
  if v_now >= 12 then
    return null;   -- active to review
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
      return 'Send the proposal to the client first.';
    end if;
  elsif v_to > 7 then
    -- The latest version is the one the client agreed to, so that version must have been sent.
    select p.status into v_status from public.proposals p
    where p.opportunity_id = p_opportunity order by p.version desc limit 1;
    if v_status is null then
      return 'Send the proposal to the client first.';
    elsif v_status = 'rejected' then
      return 'The client rejected the latest proposal version. Send a new version first.';
    elsif v_status not in ('sent', 'accepted') then
      return 'The latest proposal version is not sent to the client yet.';
    end if;
  end if;

  if v_sow then
    return coalesce(private.sow_blocker(p_opportunity), private.contract_blocker(p_opportunity));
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
    if private.sales_stage_rank(new.stage) >= 11 then
      perform private.lock_deal_sows(old.id);   -- a SOW change under way finishes first, and is seen
    end if;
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
  if v_signed_in and new.stage = 'lost' and old.stage = 'lost' and new.lost_reason is distinct from old.lost_reason
     and coalesce(public.my_role()::text, '') not in ('sales_head', 'business_head', 'founder') then
    raise exception using errcode = '42501', detail = 'lost_reason',
      message = 'The reason a deal was lost stays as it was given. Ask the Head of Sales to correct it.';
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
-- A SOW (docs/02 F5 and F6; user decision 2026-12-25, Q-15):
--   draft, sent for approval (in_review), approved by the Business Head or the Founder, sent, signed; then onboarding.
-- The approval covers what the approver saw: the file, the dates, the reporting cadence, the lines and the price of
-- the deal's latest proposal. A change of any of them before signing clears it and puts the SOW back to draft. After
-- signing none of them changes: a change of scope is a new version, and signing that one supersedes the old.

-- What is still missing before a SOW can be approved.
create or replace function private.sow_missing(s public.sows) returns text[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array_remove(array[
    case when s.file_url is null then 'the SOW file' end,
    case when s.start_on is null then 'the start date' end,
    case when not exists (select 1 from public.sow_items i where i.sow_id = s.id and i.archived_at is null) then 'at least one deliverable' end,
    case when s.opportunity_id is not null
              and not exists (select 1 from public.proposals p
                              where p.id = s.proposal_id and num_nonnulls(p.value, p.monthly_value) > 0)
           then 'a price on the proposal'
         when s.opportunity_id is null
              and not exists (select 1 from public.contracts c
                              where c.id = s.contract_id
                                and (num_nonnulls(c.monthly_fee, c.one_time_fee) > 0
                                     or exists (select 1 from public.contract_services cs
                                                where cs.contract_id = c.id and num_nonnulls(cs.monthly_fee, cs.one_time_fee) > 0)))
           then 'a contract with its price' end], null);
$$;

-- The approval no longer covers the SOW.
create or replace function private.clear_sow_approval(p_sow uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.sows s
  set status = 'draft', approved_by = null, approved_at = null, review_requested_at = null, sent_on = null
  where s.id = p_sow and s.approved_at is not null and s.status not in ('signed', 'superseded');
$$;

create or replace function private.guard_sows() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_changed boolean := false;
  v_missing text[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if (new.file_url is not null and (tg_op = 'INSERT' or new.file_url is distinct from old.file_url)
      and new.file_url !~ '^https://[^[:space:]]+$')
     or (new.signed_file_url is not null and (tg_op = 'INSERT' or new.signed_file_url is distinct from old.signed_file_url)
         and new.signed_file_url !~ '^https://[^[:space:]]+$') then
    raise exception using errcode = 'P0001', detail = 'bad_link', message = 'Paste the full link to the file. It starts with https://';
  end if;
  if new.end_on < new.start_on then
    raise exception using errcode = 'P0001', detail = 'sow_dates', message = 'The end date of the SOW is before its start date.';
  end if;

  if tg_op = 'INSERT' then
    if num_nonnulls(new.approved_by, new.approved_at, new.review_requested_at, new.proposal_id) > 0 then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'The approval and the proposal of a SOW are filled in by the system.';
    end if;
    if new.status <> 'draft' then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'A new SOW starts as a draft. Add its lines, then send it for approval.';
    end if;
    new.version := private.next_sales_version('sows', new.opportunity_id);
    new.written_by := public.current_person_id();
    new.proposal_id := private.latest_proposal(new.opportunity_id);
    return new;
  end if;

  perform private.lock_deal_sows(old.opportunity_id);
  if (new.version, new.written_by, new.proposal_id, new.approved_by, new.approved_at, new.review_requested_at)
     is distinct from (old.version, old.written_by, old.proposal_id, old.approved_by, old.approved_at, old.review_requested_at) then
    raise exception using errcode = '42501',
      message = 'The version, the author, the proposal and the approval of a SOW are filled in by the system.';
  end if;
  if new.opportunity_id is distinct from old.opportunity_id then
    raise exception using errcode = 'P0001', detail = 'moved_parent',
      message = 'A SOW stays with its deal. Write a new one for the other deal.';
  end if;
  -- Signed is signed (docs/02 F6). The brand and the contract may still be filled in once they exist.
  if old.status in ('signed', 'superseded') then
    if (to_jsonb(new) - array['brand_id', 'contract_id', 'updated_at', 'updated_by'])
         is distinct from (to_jsonb(old) - array['brand_id', 'contract_id', 'updated_at', 'updated_by'])
       or (old.brand_id is not null and new.brand_id is distinct from old.brand_id)
       or (old.contract_id is not null and new.contract_id is distinct from old.contract_id) then
      raise exception using errcode = 'P0001', detail = 'sow_signed',
        message = case when old.status = 'signed'
          then 'This SOW is signed, so it can no longer change. For a change of scope write a new version; once that one is approved and signed it replaces this one.'
          else 'This SOW version was replaced, so it can no longer change.' end;
    end if;
    return new;
  end if;

  v_changed := (new.file_url, new.start_on, new.end_on, new.reporting_cadence)
               is distinct from (old.file_url, old.start_on, old.end_on, old.reporting_cadence)
               or (new.opportunity_id is null and new.contract_id is distinct from old.contract_id);
  if v_changed and old.approved_at is not null then
    new.approved_at := null;
    new.approved_by := null;
    new.review_requested_at := null;
    if new.status = old.status then
      new.status := 'draft';
      new.sent_on := null;
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'approved' then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'A SOW is approved with the Approve button, by the Business Head or the Founder.';
    elsif new.status in ('draft', 'in_review') then
      new.approved_at := null;
      new.approved_by := null;
      new.sent_on := null;
      new.review_requested_at := null;
      if new.status = 'in_review' then
        new.proposal_id := private.latest_proposal(new.opportunity_id);
        v_missing := private.sow_missing(new);
        if cardinality(v_missing) > 0 then
          raise exception using errcode = 'P0001', detail = 'sow_incomplete',
            message = format('Before you send the SOW for approval, add %s.', array_to_string(v_missing, ', '));
        end if;
        new.review_requested_at := now();
      end if;
    elsif new.status in ('sent', 'signed') and new.approved_at is null then
      raise exception using errcode = '42501', detail = 'needs_approval',
        message = 'This SOW is not approved yet. The Business Head or the Founder approves it before it goes to the client and is signed.';
    end if;
    if new.status = 'superseded' then
      new.signed_on := null;   -- withdrawn before signing: only a signed version keeps a signing date
    elsif new.status = 'sent' then
      new.sent_on := coalesce(new.sent_on, private.sales_today());
    elsif new.status = 'signed' then
      if new.signed_on is null or new.signed_on > private.sales_today()
         or coalesce(new.client_signatory, '') !~ '[^[:space:]]' or new.signed_file_url is null then
        raise exception using errcode = 'P0001', detail = 'sow_unsigned_fields',
          message = 'To mark the SOW as signed, add the date it was signed (today or earlier), who signed it and the link to the signed file.';
      elsif new.signed_on < work.local_date(new.approved_at) then
        raise exception using errcode = 'P0001', detail = 'sow_unsigned_fields',
          message = 'The signing date is before the approval. The client signs the SOW after it is approved.';
      end if;
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_sows() is
  'P2-T02 (Q-15): sent and signed need the approval of the Business Head or the Founder (approve_sow); a change of file, dates or cadence clears it; signed needs a date, a signatory and a file; a signed SOW is frozen; version, author, proposal and approval are the system''s.';
create trigger guard_sows before insert or update on public.sows
  for each row execute function private.guard_sows();

-- What the Business Head and the Founder were last asked to approve, so that sending the same SOW again does not ask
-- them again. Emptied by the approval: a new round asks anew.
create table private.sow_requests (
  sow_id uuid primary key references public.sows(id) on delete cascade,
  asked jsonb
);
alter table private.sow_requests enable row level security;
revoke all on private.sow_requests from public, anon, authenticated, service_role;
comment on table private.sow_requests is 'P2-T02 (review L-3): the values a SOW was last sent for approval with.';

-- After a SOW is written:
--   * signing a version replaces the ones before it;
--   * sent for approval, the Business Head and the Founder are asked at once. The text holds no amount, because a
--     delegate of theirs may get it too. Whoever sent it is not asked. The same SOW sent again asks nobody;
--   * a deal's SOW that names another contract, or is withdrawn with one: the deal's contract price is checked again.
create or replace function private.after_sows() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.opportunities;
  b public.brands;
begin
  if tg_op = 'UPDATE' and new.status = 'signed' and old.status <> 'signed' then
    update public.sows s set status = 'superseded'
    where s.id <> new.id and s.version < new.version and s.status <> 'superseded'
      and (s.opportunity_id = new.opportunity_id
           or (new.opportunity_id is null and s.opportunity_id is null and s.brand_id = new.brand_id));
  end if;
  if tg_op = 'UPDATE' and new.status = 'in_review' and old.status <> 'in_review' then
    select * into o from public.opportunities x where x.id = new.opportunity_id;
    select * into b from public.brands x where x.id = new.brand_id;
    insert into private.sow_requests as r (sow_id, asked) values (new.id, private.sow_values(new))
    on conflict (sow_id) do update set asked = excluded.asked where r.asked is distinct from excluded.asked;
    if found and coalesce(o.id, b.id) is not null then
      perform threads.notify('decision_needed', 'review', private.deal_approvers(), public.current_person_id(),
        'SOW to approve: ' || coalesce(o.code, b.name),
        'Version ' || new.version || ' was sent for approval. Open it to check the values and approve.',
        case when o.id is not null then '/sales/' || o.code else '/brands/' || b.slug end, null,
        case when o.id is not null then 'opportunity' else 'brand' end, coalesce(o.id, b.id));
    end if;
  end if;
  if new.opportunity_id is not null
     and (new.contract_id is distinct from (case when tg_op = 'UPDATE' then old.contract_id end)
          or (tg_op = 'UPDATE' and new.contract_id is not null and new.status = 'superseded' and old.status <> 'superseded')) then
    -- A fee change under way on a contract that does not name the deal yet is finished first, and seen.
    perform 1 from public.contracts c
    where c.id = new.contract_id and c.opportunity_id is distinct from new.opportunity_id for share;
    perform private.deal_contract_changed(new.opportunity_id);
  end if;
  return null;
end $$;
create trigger after_sows after insert or update on public.sows
  for each row execute function private.after_sows();

-- The lines. Every part of a line is scope, except who is named to do it (owner_person_id), which the Team Lead may
-- change at any time. A line is taken off, or put back, with archived_at (security L-3), which counts like any change.
create or replace function private.sow_lines_changed(p_sow uuid, p_signed_in boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s public.sows;
begin
  select * into s from public.sows x where x.id = p_sow for update;
  if not found then
    return;
  end if;
  perform private.lock_deal_sows(s.opportunity_id);
  if p_signed_in and s.status in ('signed', 'superseded') then
    raise exception using errcode = 'P0001', detail = 'sow_signed',
      message = 'This SOW is signed, so its lines can no longer change. Write a new version for a change of scope.';
  end if;
  perform private.clear_sow_approval(p_sow);
end $$;

create or replace function private.guard_sow_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['owner_person_id', 'updated_at', 'updated_by'])
       is not distinct from (to_jsonb(old) - array['owner_person_id', 'updated_at', 'updated_by']) then
      return null;
    end if;
    if new.sow_id <> old.sow_id then
      perform private.sow_lines_changed(old.sow_id, current_user = 'authenticated');
    end if;
  end if;
  perform private.sow_lines_changed(new.sow_id, current_user = 'authenticated');
  return null;
end $$;
comment on function private.guard_sow_items() is
  'P2-T02 (security H-1): a line added or changed clears the SOW''s approval, and is refused once the SOW is signed.';
create trigger guard_sow_items after insert or update on public.sow_items
  for each row execute function private.guard_sow_items();

-- The price of a SOW is the deal's latest proposal. A new version, or a change of the price, term, services or
-- file of the one a SOW carries, clears the approval. Once the SOW is signed that proposal no longer changes: a
-- new price is a new proposal version and a new SOW version.
create or replace function private.proposal_price_changed(p_proposal uuid, p_opportunity uuid, p_new boolean,
                                                          p_signed_in boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s public.sows;
begin
  for s in select * from public.sows x
           where x.opportunity_id = p_opportunity and x.status <> 'superseded'
             and (p_new or x.proposal_id = p_proposal)
           order by x.id for update loop
    perform private.lock_deal_sows(p_opportunity);
    if s.status = 'signed' then
      if not p_new and p_signed_in then
        raise exception using errcode = 'P0001', detail = 'sow_signed',
          message = 'The client signed a SOW for this proposal, so its price, term, services and file can no longer change. Create a new proposal version and a new SOW version.';
      end if;
      continue;
    end if;
    perform private.clear_sow_approval(s.id);
    if p_new then
      update public.sows x set proposal_id = private.latest_proposal(p_opportunity) where x.id = s.id;
    end if;
  end loop;
end $$;

-- A SOW without a deal (a brand that is a client already) carries the price of its contract.
create or replace function private.contract_price_changed(p_contract uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select private.clear_sow_approval(x.id)
  from (select s.id from public.sows s
        where s.contract_id = p_contract and s.opportunity_id is null order by s.id for update) x;
$$;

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
-- Proposals. Replaces P1-T04b's body. The amount of a deal is never approved in the panel (user decision
-- 2026-12-25, Q-15), so the approval is gone: a proposal is drafted, sent, and accepted or rejected.
-- below_billing_rule is computed; sending stamps sent_at and the first follow-up; a version stays with its deal.
-- A proposal re-priced after it was sent is revised until it is sent again.
create or replace function private.guard_proposals() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_changed boolean := true;
  v_unknown text;
begin
  if v_signed_in then
    if (tg_op = 'INSERT' and num_nonnulls(new.below_billing_rule, new.last_follow_up_at) > 0)
       or (tg_op = 'UPDATE' and (new.version, new.below_billing_rule, new.last_follow_up_at)
                                is distinct from (old.version, old.below_billing_rule, old.last_follow_up_at)) then
      raise exception using errcode = '42501',
        message = 'The version, the billing check and the last follow-up of a proposal are filled in by the system.';
    end if;
    -- Sales Ops adds a version, never a price (user decision): they do not see the one they would replace.
    if public.my_role() = 'sales_ops'
       and (new.value, new.monthly_value) is distinct from (case when tg_op = 'UPDATE' then old.value end, case when tg_op = 'UPDATE' then old.monthly_value end) then
      raise exception using errcode = '42501', detail = 'price_role',
        message = 'Your role does not set the price of a proposal. Save it without a price. The Account Manager or the Head of Sales adds it.';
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
    if new.status in ('in_review', 'approved') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
      raise exception using errcode = 'P0001', detail = 'not_waiting',
        message = 'A proposal needs no approval. Send it to the client when it is ready.';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    v_changed := (new.value, new.monthly_value, new.term_months, new.file_url, new.services)
                 is distinct from (old.value, old.monthly_value, old.term_months, old.file_url, old.services);
  end if;
  if v_changed then
    new.below_billing_rule := private.proposal_below_rule(new.value, new.monthly_value, new.term_months, new.services);
  end if;
  if not v_signed_in then
    return new;
  end if;

  if tg_op = 'INSERT' or new.services is distinct from old.services then
    select c into v_unknown from unnest(new.services) c
    where not exists (select 1 from public.services s where s.code = c) limit 1;
    if v_unknown is not null then
      raise exception using errcode = 'P0001', detail = 'unknown_service',
        message = 'One of the services is not in the service list. Choose the services from the list.';
    end if;
  end if;
  if new.status = 'accepted' and (tg_op = 'INSERT' or (old.status <> 'accepted' and (old.status <> 'sent' or v_changed))) then
    raise exception using errcode = 'P0001', detail = 'stage_order',
      message = 'Mark the proposal as sent first. The client accepts the version that was sent.';
  end if;
  if tg_op = 'UPDATE' and v_changed and old.status in ('sent', 'accepted') and new.status = old.status then
    new.status := 'revised';
  end if;
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status <> 'sent') then
    if tg_op = 'INSERT' or new.sent_at is not distinct from old.sent_at then
      new.sent_at := now();
    end if;
    if new.follow_up_due_on is null or (tg_op = 'UPDATE' and new.follow_up_due_on is not distinct from old.follow_up_due_on) then
      new.follow_up_due_on := private.sales_today() + 3;
    end if;
  elsif new.sent_at is not null and (tg_op = 'INSERT' or new.sent_at is distinct from old.sent_at) then
    raise exception using errcode = '42501',
      message = 'The date a proposal was sent is filled in when you mark it as sent.';
  end if;
  return new;
end $$;
comment on function private.guard_proposals() is
  'P2-T02 (Q-15): a proposal needs no approval; below_billing_rule, version and the last follow-up are the system''s; a change of price, term, services or file after sending makes it revised.';

-- The price or the term of a deal's contract may have changed (security M-1). A SOW approved but not signed loses its
-- approval when the contract is no longer at the approved price and term; a signed one stays as it is, and the
-- onboarding gate refuses (private.contract_blocker). Saving the contract is never refused.
create or replace function private.deal_contract_changed(p_opportunity uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_sow uuid;
  v_parts text[];
  v_term_left boolean;
  v_pricing_left boolean;
begin
  perform 1 from public.sows x
  where x.opportunity_id = p_opportunity and x.status not in ('signed', 'superseded') order by x.id for update;
  perform private.lock_deal_sows(p_opportunity);   -- also with no SOW to lock: a move to onboarding waits
  v_term_left := exists (select 1 from public.sows x
                         where x.opportunity_id = p_opportunity and x.status <> 'superseded' and x.approved_at is not null
                           and not private.sow_terms_held(x));
  v_pricing_left := exists (select 1 from public.sows x
                            where x.opportunity_id = p_opportunity and x.status <> 'superseded' and x.approved_at is not null
                              and not private.sow_pricing_held(x));
  for v_sow in select x.id from public.sows x
               where x.opportunity_id = p_opportunity and x.status not in ('signed', 'superseded') and x.approved_at is not null
                 and not (private.sow_price_held(x) and private.sow_pricing_held(x) and private.sow_terms_held(x)) loop
    perform private.clear_sow_approval(v_sow);
  end loop;
  v_parts := private.deal_contract_parts(p_opportunity);
  update private.sow_contract_prices q set parts = array(select distinct unnest(q.parts || v_parts))
  from public.sows s
  where s.id = q.sow_id and s.approved_at = q.approved_at and s.opportunity_id = p_opportunity and not v_parts <@ q.parts;
  perform private.tell_deal_amount(p_opportunity, v_term_left, v_pricing_left);
end $$;

-- The deals of a contract: the one it names (and named before), and those whose SOW names it.
create or replace function private.contract_deals_changed(p_contract uuid, p_before uuid default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_deal uuid;
begin
  for v_deal in
    select c.opportunity_id from public.contracts c where c.id = p_contract and c.opportunity_id is not null
    union select s.opportunity_id from public.sows s where s.contract_id = p_contract and s.opportunity_id is not null
    union select p_before where p_before is not null
    order by 1 loop
    perform private.deal_contract_changed(v_deal);
  end loop;
end $$;

-- What the Business Head and the Founder were last told a deal is worth. Only the functions below touch it.
create table private.deal_amounts (
  opportunity_id uuid primary key references public.opportunities(id),
  value bigint,
  monthly_value bigint,
  term_months int,
  below boolean,
  contract_monthly bigint,
  contract_once bigint,
  contract_told boolean not null default false,   -- they know the contract's price because it differs from the proposal's
  contract_terms jsonb not null default '[]',
  terms_told boolean not null default false,      -- the same for the contract's term
  contract_pricing jsonb not null default '[]',
  pricing_told boolean not null default false,    -- the same for its pricing model and performance terms
  told_at timestamptz not null default now()
);
alter table private.deal_amounts enable row level security;
revoke all on private.deal_amounts from public, anon, authenticated, service_role;
comment on table private.deal_amounts is
  'P2-T02 (Q-15): the amount of each deal the Business Head and the Founder were last told, so that they are told once per change.';

create or replace function private.amount_text(p_value bigint, p_monthly bigint, p_term int) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select concat_ws(', ', private.rupees(p_monthly) || ' a month', private.rupees(p_value) || ' in total',
                   p_term || case when p_term = 1 then ' month' else ' months' end);
$$;

create or replace function private.contract_text(p_monthly bigint, p_once bigint) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(private.rupees(p_monthly) || ' a month and ' || private.rupees(p_once) || ' one-time', 'no fee');
$$;

-- "from 1 Feb 2027 to 31 Jan 2028, 12 months" for each contract.
create or replace function private.terms_text(p_terms jsonb) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(string_agg(concat_ws(', ',
           concat_ws(' ', 'from ' || to_char(t.start_on, 'FMDD Mon YYYY'), 'to ' || to_char(t.end_on, 'FMDD Mon YYYY')),
           t.term_months || case when t.term_months = 1 then ' month' else ' months' end,
           case when num_nonnulls(t.end_on, t.term_months) = 0 then 'no end' end), '; '), 'no contract')
  from jsonb_to_recordset(p_terms) as t(start_on date, end_on date, term_months int);
$$;

-- "Hybrid with performance terms (rate 10, basis ad_spend_pct)" for each way of pricing.
create or replace function private.pricing_text(p_pricing jsonb) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(string_agg(initcap(x ->> 'pricing_model') || case when x ->> 'performance_terms' is null then ''
           when jsonb_typeof(x -> 'performance_terms') = 'object' then ' with performance terms ('
             || (select string_agg(replace(e.key, '_', ' ') || ' ' || e.value, ', ') from jsonb_each_text(x -> 'performance_terms') e) || ')'
           else ' with performance terms (' || (x ->> 'performance_terms') || ')' end, '; '), 'no contract')
  from jsonb_array_elements(p_pricing) x;
$$;

-- Tells the Business Head and the Founder, once for each real change:
--   * the deal first has an amount, or it changes or is taken out. The deal's amount is the price of its latest
--     proposal version;
--   * the price falls below the minimum though the amount stays (a service was added);
--   * the contract's fee is not the proposal's price, and then each change of that fee;
--   * the contract earns on performance, or is no longer priced the approved way (p_pricing_left), and then each change;
--   * until the deal is active: the contract's term is not the SOW's dates and the proposal's months, or no longer the
--     approved one (p_term_left), and then each change of that term.
-- A notification to them alone, never an alert or a remark: others who see the deal may not see its price (docs/04
-- section 6; security M-2). Whoever made the change is not told about it.
create or replace function private.tell_deal_amount(p_opportunity uuid, p_term_left boolean default false,
                                                     p_pricing_left boolean default false) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.proposals;
  s public.sows;
  d private.deal_amounts;
  c record;
  v_priced boolean;
  v_differs boolean;
  v_terms jsonb;
  v_agreed jsonb;
  v_term_differs boolean;
  v_term boolean;
  v_pricing jsonb;
  v_pricing_differs boolean;
  v_model boolean;
  v_amount boolean;
  v_contract boolean;
  v_flag boolean;
  v_code text;
  v_now text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('deal_amount:' || p_opportunity::text, 0));
  select * into p from public.proposals x where x.id = private.latest_proposal(p_opportunity);
  select * into d from private.deal_amounts x where x.opportunity_id = p_opportunity;
  select * into c from private.deal_contract_price(p_opportunity);
  v_priced := num_nonnulls(p.value, p.monthly_value) > 0;
  v_differs := c.monthly is not null and not private.price_matches(p, c.monthly, c.once, c.term);
  v_amount := (v_priced or num_nonnulls(d.value, d.monthly_value) > 0)
              and (d.value, d.monthly_value, d.term_months) is distinct from (p.value, p.monthly_value, p.term_months);
  v_flag := coalesce(p.below_billing_rule, false) and not coalesce(d.below, false);
  v_contract := case when d.contract_told then (d.contract_monthly, d.contract_once) is distinct from (c.monthly, c.once)
                     else v_differs end;
  select * into s from public.sows x where x.opportunity_id = p_opportunity and x.status <> 'superseded' order by x.version desc limit 1;
  v_terms := private.deal_contract_terms(p_opportunity);
  v_agreed := jsonb_build_array(jsonb_build_object('start_on', s.start_on, 'end_on', s.end_on, 'term_months', p.term_months));
  v_term_differs := not private.deal_onboarded(p_opportunity, s.approved_at)
                    and (p_term_left or not private.terms_match(v_terms, v_agreed));
  v_term := case when d.terms_told then d.contract_terms is distinct from v_terms and not private.deal_onboarded(p_opportunity, s.approved_at)
                 else v_term_differs end;
  v_pricing := private.deal_contract_pricing(p_opportunity);
  v_pricing_differs := p_pricing_left or private.has_performance(v_pricing);
  v_model := case when d.pricing_told then d.contract_pricing is distinct from v_pricing else v_pricing_differs end;
  insert into private.deal_amounts as x (opportunity_id, value, monthly_value, term_months, below, contract_monthly, contract_once, contract_told,
                                         contract_terms, terms_told, contract_pricing, pricing_told)
  values (p_opportunity, p.value, p.monthly_value, p.term_months, p.below_billing_rule, c.monthly, c.once, v_differs,
          v_terms, v_term_differs or coalesce(d.terms_told and d.contract_terms = v_terms, false),
          v_pricing, v_pricing_differs or coalesce(d.pricing_told and d.contract_pricing = v_pricing, false))
  on conflict (opportunity_id) do update
    set value = excluded.value, monthly_value = excluded.monthly_value, term_months = excluded.term_months, below = excluded.below,
        contract_monthly = excluded.contract_monthly, contract_once = excluded.contract_once, contract_told = excluded.contract_told,
        contract_terms = excluded.contract_terms, terms_told = excluded.terms_told,
        contract_pricing = excluded.contract_pricing, pricing_told = excluded.pricing_told,
        told_at = case when v_amount or v_flag or v_contract or v_model or v_term then now() else x.told_at end;
  if not (v_amount or v_flag or v_contract or v_model or v_term) then
    return;
  end if;
  select o.code into v_code from public.opportunities o where o.id = p_opportunity;
  v_now := case when v_priced then private.amount_text(p.value, p.monthly_value, p.term_months) else 'No price' end || '.';
  perform threads.notify('deal_amount', 'watching', private.deal_approvers(), public.current_person_id(),
    case when v_amount and not v_priced then 'Deal price taken out: '
         when v_amount and num_nonnulls(d.value, d.monthly_value) = 0 then 'New deal: '
         when v_amount then 'Deal amount changed: '
         when v_contract and v_differs and not v_priced then 'Contract fee, but no price on the proposal: '
         when v_contract and v_differs then 'Contract fee is not the proposal''s price: '
         when v_contract then 'Contract fee changed: '
         when v_model and v_pricing_differs then 'Contract pricing is not the agreed one: '
         when v_model then 'Contract pricing changed: '
         when v_term and v_term_differs then 'Contract term is not the agreed one: '
         when v_term then 'Contract term changed: '
         else 'Deal below the billing minimum: ' end || v_code,
    case when v_contract or v_differs
         then 'Contract: ' || private.contract_text(c.monthly, c.once) || '.'
              || case when d.contract_told and v_contract then ' Before: ' || private.contract_text(d.contract_monthly, d.contract_once) || '.' else '' end
              || ' ' else '' end
      || case when v_model or v_pricing_differs
         then 'Contract pricing: ' || private.pricing_text(v_pricing) || '.'
              || case when v_model and coalesce(d.contract_pricing, '[]') not in ('[]', v_pricing) then ' Before: ' || private.pricing_text(d.contract_pricing) || '.' else '' end
              || ' ' else '' end
      || case when v_term or v_term_differs
         then 'Contract term: ' || private.terms_text(v_terms) || '.'
              || case when v_term and coalesce(d.contract_terms, '[]') not in ('[]', v_terms) then ' Before: ' || private.terms_text(d.contract_terms) || '.' else '' end
              || case when s.start_on is not null then ' SOW: ' || private.terms_text(v_agreed) || '.' else '' end
              || ' ' else '' end
      || case when v_contract or v_differs or v_model or v_pricing_differs or v_term or v_term_differs then 'Proposal: ' else '' end
      || v_now
      || case when v_amount and num_nonnulls(d.value, d.monthly_value) > 0
              then ' Before: ' || private.amount_text(d.value, d.monthly_value, d.term_months) || '.' else '' end
      || case when p.below_billing_rule then ' Below the billing minimum.' else '' end,
    '/sales/' || v_code, 'tab=remarks', 'opportunity', p_opportunity);
end $$;

create or replace function private.after_proposals() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform private.proposal_price_changed(new.id, new.opportunity_id, true, current_user = 'authenticated');
  elsif (new.value, new.monthly_value, new.term_months, new.services, new.file_url)
        is distinct from (old.value, old.monthly_value, old.term_months, old.services, old.file_url) then
    perform private.proposal_price_changed(new.id, new.opportunity_id, false, current_user = 'authenticated');
  else
    return null;
  end if;
  perform private.tell_deal_amount(new.opportunity_id);
  return null;
end $$;
comment on function private.after_proposals() is
  'P2-T02 (Q-15): a new or re-priced proposal clears the approval of the SOW that carries its price, and tells the Business Head and the Founder the deal''s amount.';
create trigger after_proposals after insert or update on public.proposals
  for each row execute function private.after_proposals();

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

-- Contracts. Replaces P1-T04b's body: no commercial approval (Q-15, 2026-12-25). below_billing_rule and
-- renewal_on are computed. A change of price also clears the approval of a SOW that carries it.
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
  end if;
  if v_changed then
    new.below_billing_rule := private.contract_below_rule(new);
    new.renewal_on := coalesce(new.end_on, (new.start_on + make_interval(months => new.term_months))::date, new.renewal_on);
    if tg_op = 'UPDATE' then
      perform private.contract_price_changed(new.id);
    end if;
  end if;
  if v_signed_in and tg_op = 'INSERT' then
    if new.status not in ('draft', 'cancelled') then
      raise exception using errcode = '42501', message = 'A new contract starts as a draft.';
    end if;
    if public.my_role() is distinct from 'finance'
       and (new.gst_rate is distinct from 18 or new.payment_terms_days is distinct from 7) then
      raise exception using errcode = '42501',
        message = 'Finance sets the GST rate and the payment terms. Leave them as they are.';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_contracts() is
  'P2-T02 (Q-15): a contract needs no approval; below_billing_rule and renewal_on are computed; a new contract starts as a draft; GST and payment terms are Finance''s.';

create or replace function private.after_contracts() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform private.contract_deals_changed(new.id);
  elsif (new.monthly_fee, new.one_time_fee, new.pricing_model, new.performance_terms, new.start_on, new.end_on, new.term_months,
         new.status, new.opportunity_id)
        is distinct from (old.monthly_fee, old.one_time_fee, old.pricing_model, old.performance_terms, old.start_on, old.end_on, old.term_months,
                          old.status, old.opportunity_id) then
    perform private.contract_deals_changed(new.id, old.opportunity_id);
  end if;
  return null;
end $$;
comment on function private.after_contracts() is
  'P2-T02 (security M-1): the fee, the pricing model, the performance terms or the term of a deal''s contract, set or changed: the Business Head and the Founder hear of one that is not the agreed one, and an unsigned SOW loses its approval.';
create trigger after_contracts after insert or update on public.contracts
  for each row execute function private.after_contracts();

-- A service line changed: the contract's billing check is worked out again.
create or replace function private.contract_lines_changed(p_contract uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.contracts;
begin
  select * into c from public.contracts x where x.id = p_contract for update;
  if found then
    update public.contracts x set below_billing_rule = private.contract_below_rule(c)
    where x.id = p_contract and x.below_billing_rule is distinct from private.contract_below_rule(c);
    perform private.contract_price_changed(p_contract);
    perform private.contract_deals_changed(p_contract);
  end if;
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
      perform private.contract_lines_changed(old.contract_id);
    end if;
  end if;
  perform private.contract_lines_changed(new.contract_id);
  return null;
end $$;
comment on function private.guard_contract_services() is
  'P2-T02: a service added, re-priced, re-dated or moved re-computes the contract''s billing check and clears the approval of a SOW that carries its price.';
create trigger guard_contract_services after insert or update on public.contract_services
  for each row execute function private.guard_contract_services();

-- =====================================================================================================
-- G. RPCs
-- =====================================================================================================
-- P1-T04b's price approvals go: deal amounts are not approved (Q-15, 2026-12-25). Nothing else calls them.
drop function if exists public.approve_proposal(uuid);
drop function if exists public.approve_contract(uuid);

-- What the approver of a SOW approves. The page shows these values and hands the same object back to
-- approve_sow(); if anything in it changed in between, the approval is refused.
create or replace function private.sow_values(s public.sows) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
      'version', s.version, 'file_url', s.file_url, 'start_on', s.start_on, 'end_on', s.end_on,
      'reporting_cadence', s.reporting_cadence,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'service', sv.code, 'deliverable', i.deliverable, 'quantity_per_month', i.quantity_per_month,
                 'unit', i.unit, 'department', d.code, 'timeline', i.timeline, 'exclusions', i.exclusions,
                 'acceptance_criteria', i.acceptance_criteria, 'goal_metric', i.goal_metric)
               order by sv.code, i.deliverable, i.id)
        from public.sow_items i
        join public.services sv on sv.id = i.service_id
        left join public.departments d on d.id = i.owner_department_id
        where i.sow_id = s.id and i.archived_at is null), '[]'::jsonb))
    || case when s.opportunity_id is not null then (
         select jsonb_build_object(
                  'proposal_version', max(p.version), 'value', max(p.value), 'monthly_value', max(p.monthly_value),
                  'term_months', max(p.term_months), 'services', (array_agg(to_jsonb(p.services)))[1],
                  'below_billing_rule', bool_or(private.proposal_below_rule(p.value, p.monthly_value, p.term_months, p.services)))
         from public.proposals p where p.id = s.proposal_id)
         -- The deal's contract next to the proposal and the SOW's dates (security M-1). The fees are null while there is no
         -- contract fee, the other two *_differs while there is no contract. contract_terms has one entry for each contract.
         || (select jsonb_build_object('contract_monthly_fee', c.monthly, 'contract_one_time_fee', c.once,
                      'contract_pricing', m.pricing,
                      'contract_pricing_differs', case when m.pricing <> '[]' then private.has_performance(m.pricing) end,
                      'contract_terms', t.terms,
                      'contract_term_differs', case when t.terms <> '[]' then not private.terms_match(t.terms, private.sow_term(s)) end,
                      'contract_fee_differs', case when c.monthly is not null then not coalesce(
                        (select private.price_matches(p, c.monthly, c.once, c.term) from public.proposals p where p.id = s.proposal_id), false) end)
             from private.deal_contract_price(s.opportunity_id) c, private.deal_contract_terms(s.opportunity_id) t(terms),
                  private.deal_contract_pricing(s.opportunity_id) m(pricing))
       else (
         select jsonb_build_object(
                  'monthly_fee', max(c.monthly_fee), 'one_time_fee', max(c.one_time_fee), 'term_months', max(c.term_months),
                  'below_billing_rule', bool_or(private.contract_below_rule(c)),
                  'contract_services', coalesce((
                    select jsonb_agg(jsonb_build_object('service', sv.code, 'monthly_fee', cs.monthly_fee,
                                                        'one_time_fee', cs.one_time_fee) order by sv.code)
                    from public.contract_services cs join public.services sv on sv.id = cs.service_id
                    where cs.contract_id = s.contract_id), '[]'::jsonb))
         from public.contracts c where c.id = s.contract_id) end;
$$;

create or replace function public.sow_approval_values(p_sow_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.sow_values(s) from public.sows s
  where s.id = p_sow_id and public.current_person_id() is not null and public.is_top();
$$;
comment on function public.sow_approval_values(uuid) is
  'P2-T02 (Q-15): what the Business Head or the Founder approves (file, dates, lines, price); pass the object shown to approve_sow(). It holds the price, so it is null for anyone else.';

create or replace function public.approve_sow(p_sow_id uuid, p_seen jsonb) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  s public.sows;
  v_missing text[];
begin
  -- The Business Head and the Founder approve any SOW, one they wrote themselves included (user decision
  -- 2026-12-25). Nobody else does.
  if me is null or not coalesce(public.is_top(), false) then
    raise exception using errcode = '42501', detail = 'not_approver',
      message = 'Only the Business Head or the Founder approves a SOW.';
  end if;
  -- The lock comes before the comparison: a change of the SOW or its lines that was under way is finished and
  -- seen, and one that comes later clears this approval. A change of the price waits for this row too.
  select * into s from public.sows x where x.id = p_sow_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This SOW could not be found.';
  end if;
  perform private.lock_deal_sows(s.opportunity_id);
  if p_seen is null or p_seen is distinct from private.sow_values(s) then
    raise exception using errcode = 'P0001', detail = 'stale_approval',
      message = 'This SOW changed after you opened it. Check the price, the file, the services and the dates, then approve again.';
  end if;
  if s.status <> 'in_review' then
    raise exception using errcode = 'P0001', detail = 'not_waiting',
      message = 'This SOW is not waiting for approval.';
  end if;
  v_missing := private.sow_missing(s);
  if cardinality(v_missing) > 0 then
    raise exception using errcode = 'P0001', detail = 'sow_incomplete',
      message = format('This SOW is not complete, so it cannot be approved yet. Missing: %s.', array_to_string(v_missing, ', '));
  end if;
  update public.sows x set status = 'approved', approved_by = me, approved_at = now() where x.id = p_sow_id;
  update private.sow_requests r set asked = null where r.sow_id = p_sow_id;
  if s.opportunity_id is not null then
    -- A contract with no length yet takes the SOW's: that is what its length is compared with later.
    insert into private.sow_contract_prices (sow_id, monthly, once, pricing, terms, parts, approved_at)
    select p_sow_id, c.monthly, c.once, private.deal_contract_pricing(s.opportunity_id),
           coalesce((select jsonb_agg(case when coalesce(t -> 'end_on', 'null') = 'null' and coalesce(t -> 'term_months', 'null') = 'null'
                                           then private.sow_term(s) -> 0 || jsonb_build_object('start_on', t -> 'start_on') else t end)
                     from jsonb_array_elements(private.deal_contract_terms(s.opportunity_id)) t), private.sow_term(s)),
           private.deal_contract_parts(s.opportunity_id), now()
    from private.deal_contract_price(s.opportunity_id) c
    on conflict (sow_id) do update
      set monthly = excluded.monthly, once = excluded.once, pricing = excluded.pricing, terms = excluded.terms, parts = excluded.parts, approved_at = excluded.approved_at;
  end if;
end $$;
comment on function public.approve_sow(uuid, jsonb) is
  'P2-T02 (Q-15): the Business Head or the Founder approves a SOW exactly as sow_approval_values() showed it.';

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
-- p_seen_stage is the stage the person saw: if the deal is at another one by now, nothing moves (review M-2).
create or replace function public.move_opportunity(p_opportunity_id uuid, p_stage public.opp_stage,
                                                   p_note text default null, p_lost_reason text default null,
                                                   p_nurture_until date default null,
                                                   p_seen_stage public.opp_stage default null) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_now public.opp_stage;
begin
  update public.opportunities o
  set stage = p_stage,
      lost_reason = case when p_stage = 'lost' then coalesce(p_lost_reason, o.lost_reason) else o.lost_reason end,
      nurture_until = case when p_stage = 'nurture' then coalesce(p_nurture_until, o.nurture_until) else o.nurture_until end
  where o.id = p_opportunity_id and o.stage <> p_stage and (p_seen_stage is null or o.stage = p_seen_stage);
  if not found then
    select o.stage into v_now from public.opportunities o where o.id = p_opportunity_id;
    if v_now <> p_seen_stage then
      raise exception using errcode = 'P0001', detail = 'stage_changed',
        message = format('This deal is at %s now. Someone moved it after you opened the page, so nothing was moved. Look at the deal again, then choose the stage.',
                         private.sales_stage_label(v_now));
    end if;
    raise exception using errcode = 'P0002',
      message = 'The deal was not moved. It is already in that stage, or you cannot change it.';
  end if;
  if p_note ~ '[^[:space:]]' then
    update public.opportunity_stage_history h set note = p_note
    where h.id = (select x.id from public.opportunity_stage_history x
                  where x.opportunity_id = p_opportunity_id order by x.changed_at desc, x.created_at desc limit 1);
  end if;
end $$;
comment on function public.move_opportunity(uuid, public.opp_stage, text, text, date, public.opp_stage) is
  'P2-T02: moves a deal as the caller, with the history note, from the stage the person saw; the stage gates apply as to any write.';

-- =====================================================================================================
-- H. Grants
-- =====================================================================================================
revoke all on function
  private.sales_today(), private.sales_stage_label(public.opp_stage), private.sales_stage_rank(public.opp_stage),
  private.next_opportunity_code(), private.next_sales_version(text, uuid), private.lock_deal_sows(uuid),
  private.latest_proposal(uuid), private.sow_blocker(uuid), private.sow_missing(public.sows),
  private.deal_contracts(uuid), private.deal_contract_price(uuid), private.price_matches(public.proposals, bigint, bigint, int),
  private.deal_contract_terms(uuid), private.sow_term(public.sows), private.term_ends(date, int, date), private.term_matches(jsonb, jsonb),
  private.terms_match(jsonb, jsonb), private.deal_contract_parts(uuid), private.deal_onboarded(uuid, timestamptz),
  private.sow_terms_held(public.sows), private.terms_text(jsonb), private.deal_contract_pricing(uuid), private.has_performance(jsonb),
  private.sow_pricing_held(public.sows), private.pricing_text(jsonb),
  private.sow_price_held(public.sows), private.contract_blocker(uuid), private.deal_approvers(),
  private.deal_contract_changed(uuid), private.contract_deals_changed(uuid, uuid), private.contract_text(bigint, bigint),
  private.call_form_missing(public.call_kind, jsonb), private.billing_minimums(),
  private.proposal_below_rule(bigint, bigint, int, text[]), private.contract_below_rule(public.contracts),
  private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage),
  private.sales_last_stage(uuid, public.opp_stage, public.opp_stage),
  private.contract_lines_changed(uuid), private.contract_price_changed(uuid), private.sow_lines_changed(uuid, boolean),
  private.proposal_price_changed(uuid, uuid, boolean, boolean), private.clear_sow_approval(uuid),
  private.sow_values(public.sows), private.rupees(bigint), private.amount_text(bigint, bigint, int),
  private.tell_deal_amount(uuid, boolean, boolean), private.after_sows(), private.after_contracts(), private.after_proposals(), private.guard_sow_items(),
  private.guard_calls(), private.guard_opportunities(), private.log_opportunity_stage(), private.guard_sows(),
  private.guard_growth_plans(), private.proposal_followed_up(), private.guard_proposal_follow_ups(),
  private.guard_contract_services(), private.guard_proposals(), private.guard_contracts(),
  public.sales_call_form(public.call_kind), public.sow_approval_values(uuid), public.approve_sow(uuid, jsonb),
  public.opportunity_stage_checks(uuid),
  public.move_opportunity(uuid, public.opp_stage, text, text, date, public.opp_stage)
  from public, anon, authenticated;
-- The guards run as the caller, so the caller executes the helpers they call (schema private is not in the
-- Data API, so nobody calls one directly).
grant execute on function
  private.sales_today(), private.sales_stage_label(public.opp_stage), private.sales_stage_rank(public.opp_stage),
  private.next_opportunity_code(), private.next_sales_version(text, uuid), private.lock_deal_sows(uuid),
  private.latest_proposal(uuid), private.sow_blocker(uuid), private.sow_missing(public.sows),
  private.call_form_missing(public.call_kind, jsonb),
  private.proposal_below_rule(bigint, bigint, int, text[]), private.contract_below_rule(public.contracts),
  private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage),
  private.sales_last_stage(uuid, public.opp_stage, public.opp_stage),
  private.contract_lines_changed(uuid), private.contract_price_changed(uuid), private.sow_lines_changed(uuid, boolean),
  private.proposal_price_changed(uuid, uuid, boolean, boolean), private.tell_deal_amount(uuid, boolean, boolean)
  to authenticated, service_role;
grant execute on function
  public.sales_call_form(public.call_kind), public.sow_approval_values(uuid), public.approve_sow(uuid, jsonb),
  public.opportunity_stage_checks(uuid),
  public.move_opportunity(uuid, public.opp_stage, text, text, date, public.opp_stage)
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
-- The alert rule that asked for a price approval is gone (Q-15). A database seeded before keeps its row, switched off.
update public.alert_rules set enabled = false where code = 'below_billing_rule';

-- =====================================================================================================
-- J. The notification kinds, with deal_amount
-- =====================================================================================================
-- BEGIN spec/notification_kinds.sql
-- Generated by spec/spec.py from NOTIFS. Do not edit by hand. A migration copies this file verbatim;
-- supabase/tests/schema/01_notification_kinds.test.sql pins the database to the same list.
-- Needs schemas threads (P1-T09) and delivery (P1-T12).

-- Kind, default priority (null = the caller passes it: alert_raised goes by severity) and whether a
-- person may mute it. 29 kinds.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', 'normal'::public.notif_priority, true),
    ('access_requested', 'normal'::public.notif_priority, true),
    ('alert_auto_resolved', 'normal'::public.notif_priority, true),
    ('alert_escalated', 'high'::public.notif_priority, false),
    ('alert_raised', null::public.notif_priority, false),
    ('call_claim_needed', 'high'::public.notif_priority, false),
    ('daily_update_reminder', 'low'::public.notif_priority, true),
    ('deal_amount', 'normal'::public.notif_priority, false),
    ('decision_needed', 'high'::public.notif_priority, false),
    ('digest', 'low'::public.notif_priority, true),
    ('meeting_conflict', 'high'::public.notif_priority, false),
    ('meeting_invite', 'normal'::public.notif_priority, true),
    ('new_joiner', 'normal'::public.notif_priority, true),
    ('remark_assigned', 'high'::public.notif_priority, false),
    ('remark_done_check', 'high'::public.notif_priority, false),
    ('remark_escalation', 'critical'::public.notif_priority, false),
    ('remark_mention', 'high'::public.notif_priority, false),
    ('remark_overdue', 'high'::public.notif_priority, false),
    ('remark_reopened', 'high'::public.notif_priority, false),
    ('remark_reply', 'normal'::public.notif_priority, true),
    ('remark_resolved', 'low'::public.notif_priority, true),
    ('role_changed', 'high'::public.notif_priority, false),
    ('setup_request', 'high'::public.notif_priority, false),
    ('task_approved', 'low'::public.notif_priority, true),
    ('task_assigned', 'normal'::public.notif_priority, true),
    ('task_due_soon', 'normal'::public.notif_priority, true),
    ('task_returned', 'high'::public.notif_priority, false),
    ('task_submitted', 'normal'::public.notif_priority, true),
    ('welcome', 'normal'::public.notif_priority, false);
$$;

-- Default channels per kind (in-app is always on): push, email (now, if_unread, digest, none or
-- by_severity) and WhatsApp (critical items only, for people who opted in).
create or replace function delivery.kind_channels()
  returns table (kind text, push boolean, email text, whatsapp boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', true, 'if_unread', false),
    ('access_requested', true, 'if_unread', false),
    ('alert_auto_resolved', true, 'if_unread', false),
    ('alert_escalated', true, 'now', true),
    ('alert_raised', true, 'by_severity', true),
    ('call_claim_needed', true, 'now', false),
    ('daily_update_reminder', true, 'none', false),
    ('deal_amount', true, 'if_unread', false),
    ('decision_needed', true, 'now', false),
    ('digest', false, 'now', false),
    ('meeting_conflict', true, 'now', false),
    ('meeting_invite', true, 'none', false),
    ('new_joiner', true, 'if_unread', false),
    ('remark_assigned', true, 'if_unread', false),
    ('remark_done_check', true, 'if_unread', false),
    ('remark_escalation', true, 'now', true),
    ('remark_mention', true, 'if_unread', false),
    ('remark_overdue', true, 'now', false),
    ('remark_reopened', true, 'if_unread', false),
    ('remark_reply', true, 'digest', false),
    ('remark_resolved', false, 'none', false),
    ('role_changed', true, 'now', false),
    ('setup_request', true, 'if_unread', false),
    ('task_approved', false, 'none', false),
    ('task_assigned', true, 'if_unread', false),
    ('task_due_soon', true, 'none', false),
    ('task_returned', true, 'if_unread', false),
    ('task_submitted', true, 'if_unread', false),
    ('welcome', false, 'now', false);
$$;
-- END spec/notification_kinds.sql
