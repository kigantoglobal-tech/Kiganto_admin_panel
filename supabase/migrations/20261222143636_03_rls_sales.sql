-- P1-T03 (5 of 7): policies for the Sales module (spec module "Sales", 7 tables).
--   opportunities, opportunity_stage_history, calls, growth_plans, proposals, proposal_follow_ups,
--   onboarding_items
-- docs/04 §3 Sales pipeline: Founder R, Business Head RW, Head of Sales RW, Sales executive own W,
-- Sales Ops RW, AM assigned W, Team Lead "brief only", Finance R, everyone else none.
-- "Brief only": a Team Lead gets no opportunity rows; they read the growth plans and proposals they
-- prepare (prepared_by). Briefs sent to them as threads are P1-T04 (collab).
-- opportunities contact_email and contact_phone, and proposals value and monthly_value, are hidden
-- columns (02_rls_helpers section B, views opportunities_public and proposals_public in 04_views).

-- ---- opportunities ----------------------------------------------------------------------------------
-- Insert: Business Head, Head of Sales, Sales Ops; a Sales executive for a lead they own; an AM for
-- an opportunity they are assigned to (upsell).
-- Update: can_edit_opportunity on the old row; the new row must stay with the writer, so an owner
-- or AM cannot pass a lead on (assignment is for Sales Ops and the Head of Sales).
create policy opportunities_select on public.opportunities for select to authenticated
  using ((select public.can_see_opportunity(id)));
create policy opportunities_insert on public.opportunities for insert to authenticated
  with check (
    (select public.my_role()) in ('business_head', 'sales_head', 'sales_ops')
    or ((select public.my_role()) = 'sales_exec' and owner_id = (select public.current_person_id()))
    or ((select public.my_role()) = 'account_manager' and account_manager_id = (select public.current_person_id())));
create policy opportunities_update on public.opportunities for update to authenticated
  using ((select public.can_edit_opportunity(id)))
  with check (
    (select public.my_role()) in ('business_head', 'sales_head', 'sales_ops')
    or owner_id = (select public.current_person_id())
    or account_manager_id = (select public.current_person_id()));

-- ---- opportunity_stage_history: same as the opportunity -------------------------------------------
-- Rows are written by the stage-change trigger (a later task; it must be security definer). People
-- only add a note (spec: note filled by sales, am).
create policy opportunity_stage_history_select on public.opportunity_stage_history for select to authenticated
  using ((select public.can_see_opportunity(opportunity_id)));
create policy opportunity_stage_history_insert on public.opportunity_stage_history for insert to authenticated
  with check (false);
create policy opportunity_stage_history_update on public.opportunity_stage_history for update to authenticated
  using ((select public.can_edit_opportunity(opportunity_id)))
  with check ((select public.can_edit_opportunity(opportunity_id)));

-- ---- calls: same as the opportunity or the brand -------------------------------------------------
-- Read: who sees the opportunity, who sees the brand, and the call's owner.
-- Write: who edits the opportunity, or who edits the brand (account reviews).
create policy calls_select on public.calls for select to authenticated
  using (
    (select public.can_see_opportunity(opportunity_id))
    or (select public.can_see_brand(brand_id))
    or owner_id = (select public.current_person_id()));
create policy calls_insert on public.calls for insert to authenticated
  with check (
    (select public.can_edit_opportunity(opportunity_id))
    or (select public.can_edit_brand(brand_id)));
create policy calls_update on public.calls for update to authenticated
  using (
    (select public.can_edit_opportunity(opportunity_id))
    or (select public.can_edit_brand(brand_id)))
  with check (
    (select public.can_edit_opportunity(opportunity_id))
    or (select public.can_edit_brand(brand_id)));

-- ---- growth_plans: same as the opportunity; Founder and Business Head list every plan -----------
-- The Team Lead who prepares or the person who presents a plan reads it ("brief only").
create policy growth_plans_select on public.growth_plans for select to authenticated
  using (
    (select public.can_see_opportunity(opportunity_id))
    or prepared_by = (select public.current_person_id())
    or presented_by = (select public.current_person_id()));
create policy growth_plans_insert on public.growth_plans for insert to authenticated
  with check ((select public.can_edit_opportunity(opportunity_id)));
create policy growth_plans_update on public.growth_plans for update to authenticated
  using ((select public.can_edit_opportunity(opportunity_id)))
  with check ((select public.can_edit_opportunity(opportunity_id)));

-- ---- proposals: same as the opportunity, plus whoever prepares the proposal ----------------------
-- value and monthly_value are hidden (proposals_public shows them to Founder, Business Head, Head of
-- Sales, Finance and the AM, docs/04 §6). Approval (approved_at) by the Business Head or Head of
-- Sales goes through can_edit_opportunity; the Founder reads only (§3 R).
create policy proposals_select on public.proposals for select to authenticated
  using (
    (select public.can_see_opportunity(opportunity_id))
    or prepared_by = (select public.current_person_id()));
create policy proposals_insert on public.proposals for insert to authenticated
  with check ((select public.can_edit_opportunity(opportunity_id)));
create policy proposals_update on public.proposals for update to authenticated
  using ((select public.can_edit_opportunity(opportunity_id)))
  with check ((select public.can_edit_opportunity(opportunity_id)));

-- ---- proposal_follow_ups: same as the opportunity (through the proposal) -------------------------
create policy proposal_follow_ups_select on public.proposal_follow_ups for select to authenticated
  using ((select public.can_see_proposal(proposal_id)));
create policy proposal_follow_ups_insert on public.proposal_follow_ups for insert to authenticated
  with check ((select public.can_edit_proposal(proposal_id)));
create policy proposal_follow_ups_update on public.proposal_follow_ups for update to authenticated
  using ((select public.can_edit_proposal(proposal_id)))
  with check ((select public.can_edit_proposal(proposal_id)));

-- ---- onboarding_items: same as the brand ----------------------------------------------------------
-- Rows are generated when onboarding starts (F5; brand_id, item_code and label are filled by the
-- system). The brand's writers progress them (§3 Brands W). The spec's Team Lead filled-by is
-- P1-T04b's.
create policy onboarding_items_select on public.onboarding_items for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy onboarding_items_insert on public.onboarding_items for insert to authenticated
  with check (false);
create policy onboarding_items_update on public.onboarding_items for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));
