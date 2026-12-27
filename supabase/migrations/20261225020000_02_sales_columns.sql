-- P2-T02 (1 of 3): sales and SOW columns (spec), their read path, and money checks. Nothing is dropped.
--   proposals.services            the service codes this version prices; the billing minimum counts them (docs/02 F4).
--   proposals.below_billing_rule  computed on save. Information only (Q-15, 2026-12-25): it blocks nothing.
--   sows.*                        what an SOW approval covers (docs/02 F5): the file, the dates, the proposal whose
--                                 price it carries, who approved it and when.
-- in_review and approved are used from the next migration on: a new enum value cannot be used in the transaction
-- that adds it.
alter type public.sow_status add value if not exists 'in_review' after 'draft';
alter type public.sow_status add value if not exists 'approved' after 'in_review';

alter table public.proposals
  add column services text[],
  add column below_billing_rule boolean;
comment on column public.proposals.services is 'Service codes this version prices (from the deal unless named) [filled by: am, sales]';
comment on column public.proposals.below_billing_rule is 'True when under the per-category or per-deed minimum; empty while there is no price [filled by: sys] [computed]';
comment on column public.proposals.approver_id is 'Not used (Q-15: deal amounts are informed, not approved) [filled by: sys]';
comment on column public.proposals.approved_at is 'Not used (Q-15: deal amounts are informed, not approved) [filled by: sys]';
comment on column public.contracts.approved_by is 'Not used (Q-15: deal amounts are informed, not approved) [filled by: sys]';
comment on table public.proposals is 'Proposal versions with their price and follow-up.';

alter table public.sows
  add column proposal_id uuid references public.proposals(id),
  add column start_on date,
  add column end_on date,
  add column file_url text,
  add column review_requested_at timestamptz,
  add column approved_by uuid references public.people(id),
  add column approved_at timestamptz;
create index on public.sows (proposal_id);
create index on public.sows (approved_by);
comment on table public.sows is 'Scope of work. Written after the final invoice is paid; the Business Head or Founder approves it; the client signs it; it gates onboarding.';
comment on column public.sows.status is 'draft, in_review, approved, sent, signed, superseded [filled by: am]';
comment on column public.sows.proposal_id is 'The deal''s latest proposal: the price this SOW carries (read it there; SOW readers may not see prices) [filled by: sys]';
comment on column public.sows.start_on is 'Work starts [filled by: am]';
comment on column public.sows.end_on is 'Work ends (empty = ongoing) [filled by: am]';
comment on column public.sows.file_url is 'The SOW file sent for approval, before signing [filled by: am]';
comment on column public.sows.review_requested_at is 'When it was last sent for approval [filled by: sys]';
comment on column public.sows.approved_by is 'Business Head or Founder who approved it [filled by: sys]';
comment on column public.sows.approved_at is 'Approved; empties when the price, file, services or dates change [filled by: sys]';
-- SOW readers include Team Leads and employees (docs/04 section 3), who may not read prices (section 6). So sows
-- holds no price: only the id of the proposal, whose value columns stay hidden from them.

-- A line added by mistake is taken off with archived_at (security L-3; G-02: nothing is deleted).
alter table public.sow_items add column archived_at timestamptz;
comment on column public.sow_items.archived_at is 'Taken off the SOW before signing; the line counts nowhere [filled by: am, tl]';
-- 02_rls_helpers' function: a line taken off no longer lets its Team Lead, unit or named owner see the SOW.
create or replace function public.can_see_sow_row(p_sow_id uuid, p_brand_id uuid, p_opportunity_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'finance')
        or (p_brand_id is not null and me.role <> 'sales_ops' and public.can_see_brand(p_brand_id))
        or (p_opportunity_id is not null and me.role = 'account_manager'
            and exists (select 1 from public.opportunities o
                        where o.id = p_opportunity_id and o.account_manager_id = me.id))
        or exists (
             select 1 from public.sow_items si
             left join public.services sv on sv.id = si.service_id
             where si.sow_id = p_sow_id and si.archived_at is null
               and ((si.owner_person_id = me.id and me.role in ('team_lead', 'employee'))
                    or si.owner_department_id = any (private.department_ids(me.role = 'team_lead'))
                    or sv.department_id = any (private.department_ids(me.role = 'team_lead'))
                    or sv.unit_id = any (private.unit_ids(me.role in ('digital_marketing_head', 'operations_head'))))
               and me.role not in ('sales_exec', 'sales_ops'))
    from private.me() me), false);
$$;

-- 02_rls_helpers' function (review L-9): a contract that a SOW of the deal names already stays acceptable when it is
-- moved off the deal. Else the Account Manager could no longer change that SOW, not even take the contract out.
create or replace function public.can_edit_sow_for(p_brand_id uuid, p_opportunity_id uuid, p_contract_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'account_manager'
       and case
             when p_brand_id is not null then
               public.manages_brand(p_brand_id)
               and (p_contract_id is null
                    or exists (select 1 from public.contracts c
                               where c.id = p_contract_id and c.brand_id = p_brand_id))
               and (p_opportunity_id is null
                    or exists (select 1 from public.opportunities o
                               where o.id = p_opportunity_id
                                 and (o.brand_id = p_brand_id
                                      or (o.brand_id is null and o.account_manager_id = me.id))))
             when p_opportunity_id is not null then
               exists (select 1 from public.opportunities o
                       where o.id = p_opportunity_id and o.account_manager_id = me.id)
               and (p_contract_id is null
                    or exists (select 1 from public.contracts c
                               where c.id = p_contract_id and c.opportunity_id = p_opportunity_id)
                    or exists (select 1 from public.sows s
                               where s.opportunity_id = p_opportunity_id and s.contract_id = p_contract_id))
             else false
           end
    from private.me() me), false);
$$;

-- An amount is never negative.
alter table public.proposals add constraint proposals_amounts_check
  check (value >= 0 and monthly_value >= 0 and term_months > 0);
alter table public.contracts add constraint contracts_amounts_check
  check (monthly_fee >= 0 and one_time_fee >= 0 and term_months > 0);
alter table public.contract_services add constraint contract_services_amounts_check
  check (monthly_fee >= 0 and one_time_fee >= 0);
alter table public.services add constraint services_min_monthly_fee_check check (min_monthly_fee >= 0);

-- proposals has column grants instead of a table SELECT (02_rls_helpers section B). below_billing_rule stays
-- hidden with the price: next to services, which the writer may change, it would give the price away.
grant select (services) on public.proposals to authenticated;
create or replace function private.proposal_below_hidden(p_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  -- The readers of private.proposals_hidden (04_views).
  select pr.below_billing_rule from public.proposals pr
  where pr.id = p_id and public.can_see_proposal(pr.id)
    and (public.can_see_opportunity_fees(pr.opportunity_id)
         or (public.my_role() = 'team_lead' and pr.prepared_by = public.current_person_id()));
$$;
revoke all on function private.proposal_below_hidden(uuid) from public, anon, authenticated;
grant execute on function private.proposal_below_hidden(uuid) to authenticated, service_role;

create or replace view public.proposals_public with (security_invoker = true) as
select pr.id, pr.opportunity_id, pr.version, pr.status, pr.brief_sent_at, pr.prepared_by, pr.approver_id,
       pr.approved_at, h.value, h.monthly_value, pr.term_months, pr.file_url, pr.sent_at, pr.valid_until,
       pr.decision_due_on, pr.follow_up_due_on, pr.last_follow_up_at,
       pr.created_at, pr.created_by, pr.updated_at, pr.updated_by,
       pr.services, private.proposal_below_hidden(pr.id) as below_billing_rule
from public.proposals pr
left join lateral private.proposals_hidden(pr.id) h on true;

-- opportunity_stage_history: people only add the note (spec: note @sales/am). The stage, the times and who
-- moved it are the trigger's record, which the conversion and days-in-stage KPIs read.
revoke update on public.opportunity_stage_history from authenticated;
grant update (note) on public.opportunity_stage_history to authenticated;

-- services.min_monthly_fee counts in the billing minimum, a business threshold: the Founder and the Business
-- Head set it, not the Portal Admin (docs/04 section 3; spec @bh). P1-T04's trigger, with that column added.
create or replace trigger guard_service_reach before update of department_id, unit_id, min_monthly_fee on public.services
  for each row execute function private.guard_top_only_columns('department_id', 'unit_id', 'min_monthly_fee');
