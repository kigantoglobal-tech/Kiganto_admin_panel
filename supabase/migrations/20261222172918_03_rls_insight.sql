-- P1-T04 (6 of 10): policies for the Insight module (spec module "Insight", 5 tables):
--   competitors, competitor_snapshots, recommendations, budget_plans, client_reports
--
-- Spec rls note for all five: brand visibility (can_see_brand). docs/04 §3 has no Insight row, so the
-- spec's filled-by roles decide the writers:
--   * am and tl, plus dmh for budget status (can_edit_insight): the Business Head, the brand's AM, and the
--     DMH or a Team Lead who reads the brand;
--   * snapshots are also filled by employees who read the brand (can_edit_competitor).
-- Readers follow can_see_brand literally, so Sales Ops and Finance (all brands R) read insight too
-- (open question). Client reports are opened by the report schedule (service_role): authenticated
-- inserts nothing and updates summary and sent_at (P1-T04b: only those). Budget approval
-- (approved_by) is a P1-T04b column case.

create policy competitors_select on public.competitors for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy competitors_insert on public.competitors for insert to authenticated
  with check ((select public.can_edit_insight(brand_id)));
create policy competitors_update on public.competitors for update to authenticated
  using ((select public.can_edit_insight(brand_id)))
  with check ((select public.can_edit_insight(brand_id)));

create policy competitor_snapshots_select on public.competitor_snapshots for select to authenticated
  using ((select public.can_see_competitor(competitor_id)));
create policy competitor_snapshots_insert on public.competitor_snapshots for insert to authenticated
  with check ((select public.can_edit_competitor(competitor_id)));
create policy competitor_snapshots_update on public.competitor_snapshots for update to authenticated
  using ((select public.can_edit_competitor(competitor_id)))
  with check ((select public.can_edit_competitor(competitor_id)));

create policy recommendations_select on public.recommendations for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy recommendations_insert on public.recommendations for insert to authenticated
  with check ((select public.can_edit_insight(brand_id)));
create policy recommendations_update on public.recommendations for update to authenticated
  using ((select public.can_edit_insight(brand_id)))
  with check ((select public.can_edit_insight(brand_id)));

create policy budget_plans_select on public.budget_plans for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy budget_plans_insert on public.budget_plans for insert to authenticated
  with check ((select public.can_edit_insight(brand_id)));
create policy budget_plans_update on public.budget_plans for update to authenticated
  using ((select public.can_edit_insight(brand_id)))
  with check ((select public.can_edit_insight(brand_id)));

create policy client_reports_select on public.client_reports for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy client_reports_insert on public.client_reports for insert to authenticated
  with check (false);
create policy client_reports_update on public.client_reports for update to authenticated
  using ((select public.can_edit_insight(brand_id)))
  with check ((select public.can_edit_insight(brand_id)));
