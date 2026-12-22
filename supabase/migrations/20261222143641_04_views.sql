-- P1-T03 (7 of 7): views for the hidden columns (docs/04 §6, P1-T01 security review M2).
--
-- The seven tables below have no table-level SELECT for authenticated (02_rls_helpers section B):
-- the base table grants only the columns everyone with the row may see. Each table gets one view
-- with security_invoker = true, so the base table's RLS and column grants apply to the caller. The
-- hidden columns come from a security definer accessor in schema private that returns them only to
-- the people allowed to see them (null otherwise):
--
--   view                        hidden columns                         shown to
--   people_private_public       personal_email, personal_phone,        HR
--                               date_of_birth, emergency_contact,
--                               documents_due_on
--   people_costs_public         monthly_cost                           Founder, Business Head, Finance
--   brand_contacts_public       email, phone                           can_see_brand_contacts; Finance
--                                                                      for billing contacts (is_billing)
--   contracts_public            monthly_fee, one_time_fee,             can_see_brand_fees
--                               performance_terms
--   contract_services_public    monthly_fee, one_time_fee              can_see_brand_fees
--                               (+ brand_id, service_code, service_name for delivery teams)
--   opportunities_public        contact_email, contact_phone           can_see_opportunity_contacts
--   proposals_public            value, monthly_value                   can_see_opportunity_fees, and
--                                                                      the Team Lead who prepared it
--
-- Views are read-only for authenticated (writes go to the base tables under their policies). The
-- views add no column to the schema: every column is a base column or a lookup of one.
-- The accessors take a row id and re-check access themselves, so calling one directly (it is not
-- reachable through the Data API: schema private is not exposed) reveals nothing extra. Each one checks
-- two things (round 2, security L4): the caller may select the row (the table's select policy, as a
-- helper), and may see the hidden columns. A row the caller cannot select returns no row at all, so an
-- accessor is never an oracle for rows outside the caller's reach.

-- =====================================================================================================
-- Accessors (schema private)
-- =====================================================================================================

create or replace function private.people_private_hidden(p_person_id uuid)
  returns table (personal_email extensions.citext, personal_phone text, date_of_birth date,
                 emergency_contact text, documents_due_on date)
  language sql stable security definer set search_path = public, pg_temp as $$
  select pp.personal_email, pp.personal_phone, pp.date_of_birth, pp.emergency_contact, pp.documents_due_on
  from public.people_private pp
  where pp.person_id = p_person_id
    and public.my_role() in ('hr', 'founder')   -- row: people_private_select
    and public.my_role() = 'hr';                -- columns: HR only
$$;

create or replace function private.people_costs_hidden(p_id uuid)
  returns table (monthly_cost bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select pc.monthly_cost
  from public.people_costs pc
  where pc.id = p_id
    and public.my_role() in ('founder', 'business_head', 'finance');  -- row (people_costs_select) and column
$$;

create or replace function private.brand_contacts_hidden(p_id uuid)
  returns table (email extensions.citext, phone text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select bc.email, bc.phone
  from public.brand_contacts bc
  where bc.id = p_id
    and public.can_see_brand(bc.brand_id)                       -- row: brand_contacts_select
    and (public.can_see_brand_contacts(bc.brand_id)             -- columns
         or (bc.is_billing and public.my_role() = 'finance'));
$$;

create or replace function private.contracts_hidden(p_id uuid)
  returns table (monthly_fee bigint, one_time_fee bigint, performance_terms jsonb)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.monthly_fee, c.one_time_fee, c.performance_terms
  from public.contracts c
  where c.id = p_id
    and public.can_see_brand_fees(c.brand_id);  -- row (contracts_select) and columns
$$;

-- brand_id comes through here because delivery teams do not see the contracts row itself.
create or replace function private.contract_services_hidden(p_id uuid)
  returns table (brand_id uuid, monthly_fee bigint, one_time_fee bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.brand_id,
         case when public.can_see_brand_fees(c.brand_id) then cs.monthly_fee end,
         case when public.can_see_brand_fees(c.brand_id) then cs.one_time_fee end
  from public.contract_services cs
  join public.contracts c on c.id = cs.contract_id
  where cs.id = p_id
    and public.can_see_contract_services(cs.contract_id);  -- row: contract_services_select
$$;

create or replace function private.opportunities_hidden(p_id uuid)
  returns table (contact_email extensions.citext, contact_phone text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select o.contact_email, o.contact_phone
  from public.opportunities o
  where o.id = p_id
    and public.can_see_opportunity(o.id)            -- row: opportunities_select
    and public.can_see_opportunity_contacts(o.id);  -- columns
$$;

create or replace function private.proposals_hidden(p_id uuid)
  returns table (value bigint, monthly_value bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select pr.value, pr.monthly_value
  from public.proposals pr
  where pr.id = p_id
    and public.can_see_proposal(pr.id)                          -- row: proposals_select
    and (public.can_see_opportunity_fees(pr.opportunity_id)     -- columns: the fee audience, and the
         or (public.my_role() = 'team_lead'                     -- Team Lead who prepared it (round 2,
             and pr.prepared_by = public.current_person_id())); -- H1: not whoever is named preparer)
$$;

revoke all on function
  private.people_private_hidden(uuid), private.people_costs_hidden(uuid), private.brand_contacts_hidden(uuid),
  private.contracts_hidden(uuid), private.contract_services_hidden(uuid), private.opportunities_hidden(uuid),
  private.proposals_hidden(uuid)
  from public, anon;
-- The views run as the caller (security_invoker), so the caller needs EXECUTE on the accessors.
grant execute on function
  private.people_private_hidden(uuid), private.people_costs_hidden(uuid), private.brand_contacts_hidden(uuid),
  private.contracts_hidden(uuid), private.contract_services_hidden(uuid), private.opportunities_hidden(uuid),
  private.proposals_hidden(uuid)
  to authenticated, service_role;

-- =====================================================================================================
-- Views (schema public, security_invoker)
-- =====================================================================================================

create view public.people_private_public with (security_invoker = true) as
select pp.person_id, h.personal_email, h.personal_phone, h.date_of_birth, h.emergency_contact,
       pp.documents_complete, h.documents_due_on
from public.people_private pp
left join lateral private.people_private_hidden(pp.person_id) h on true;
comment on view public.people_private_public is
  'people_private for HR (all columns) and the Founder (documents_complete only; the rest null). docs/04 §5-6.';

create view public.people_costs_public with (security_invoker = true) as
select pc.id, pc.person_id, h.monthly_cost, pc.effective_from,
       pc.created_at, pc.created_by, pc.updated_at, pc.updated_by
from public.people_costs pc
left join lateral private.people_costs_hidden(pc.id) h on true;
comment on view public.people_costs_public is
  'people_costs with monthly_cost for the Founder, Business Head and Finance. docs/04 §6.';

create view public.brand_contacts_public with (security_invoker = true) as
select bc.id, bc.brand_id, bc.name, bc.designation, h.email, h.phone, bc.is_primary, bc.is_decision_maker,
       bc.is_billing, bc.is_approver, bc.receives_daily_report, bc.whatsapp_opt_in, bc.whatsapp_opt_in_at,
       bc.created_at, bc.created_by, bc.updated_at, bc.updated_by
from public.brand_contacts bc
left join lateral private.brand_contacts_hidden(bc.id) h on true;
comment on view public.brand_contacts_public is
  'brand_contacts; email and phone for brand members except observers, the AM, Head of Sales, Founder, Business Head, and Finance for billing contacts. docs/04 §6.';

create view public.contracts_public with (security_invoker = true) as
select c.id, c.brand_id, c.opportunity_id, c.number, c.pricing_model, c.status, c.start_on, c.end_on,
       c.term_months, h.monthly_fee, h.one_time_fee, h.performance_terms, c.gst_rate, c.payment_terms_days,
       c.renewal_on, c.signed_on, c.signed_deed_url, c.approved_by, c.below_billing_rule,
       c.created_at, c.created_by, c.updated_at, c.updated_by
from public.contracts c
left join lateral private.contracts_hidden(c.id) h on true;
comment on view public.contracts_public is
  'contracts with fees for the Founder, Business Head, Head of Sales, Finance and the brand''s AM. docs/04 §6.';

create view public.contract_services_public with (security_invoker = true) as
select cs.id, cs.contract_id, h.brand_id, cs.service_id, s.code as service_code, s.name as service_name,
       h.monthly_fee, h.one_time_fee, cs.start_on, cs.end_on,
       cs.created_at, cs.created_by, cs.updated_at, cs.updated_by
from public.contract_services cs
left join public.services s on s.id = cs.service_id
left join lateral private.contract_services_hidden(cs.id) h on true;
comment on view public.contract_services_public is
  'Contract lines: delivery teams see the brand and service names, fees only for the fee audience. docs/04 §6.';

create view public.opportunities_public with (security_invoker = true) as
select o.id, o.code, o.company_name, o.contact_name, h.contact_email, h.contact_phone, o.source,
       o.source_detail, o.sector_id, o.city, o.services_interested, o.owner_id, o.owner_assigned_at,
       o.account_manager_id, o.stage, o.stage_entered_at, o.qualification, o.expected_monthly_value,
       o.expected_term_months, o.next_action, o.next_action_due_on, o.follow_up_on, o.first_contacted_at,
       o.duplicate_of, o.won_at, o.lost_at_stage, o.lost_reason, o.competitor_context, o.nurture_until,
       o.brand_id, o.crm_lead_id, o.created_at, o.created_by, o.updated_at, o.updated_by
from public.opportunities o
left join lateral private.opportunities_hidden(o.id) h on true;
comment on view public.opportunities_public is
  'opportunities with the lead''s contact details for the Founder, Business Head, Head of Sales, Sales Ops, owner and AM.';

create view public.proposals_public with (security_invoker = true) as
select pr.id, pr.opportunity_id, pr.version, pr.status, pr.brief_sent_at, pr.prepared_by, pr.approver_id,
       pr.approved_at, h.value, h.monthly_value, pr.term_months, pr.file_url, pr.sent_at, pr.valid_until,
       pr.decision_due_on, pr.follow_up_due_on, pr.last_follow_up_at,
       pr.created_at, pr.created_by, pr.updated_at, pr.updated_by
from public.proposals pr
left join lateral private.proposals_hidden(pr.id) h on true;
comment on view public.proposals_public is
  'proposals with value and monthly_value for the Founder, Business Head, Head of Sales, Finance, the AM and the Team Lead who prepared it. docs/04 §6.';

-- Read-only for signed-in users; nothing for anon.
revoke all on public.people_private_public, public.people_costs_public, public.brand_contacts_public,
  public.contracts_public, public.contract_services_public, public.opportunities_public, public.proposals_public
  from public, anon, authenticated;
grant select on public.people_private_public, public.people_costs_public, public.brand_contacts_public,
  public.contracts_public, public.contract_services_public, public.opportunities_public, public.proposals_public
  to authenticated;
