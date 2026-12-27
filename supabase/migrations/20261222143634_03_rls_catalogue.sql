-- P1-T03 (4 of 7): policies for the Catalogue module (spec module "Catalogue", 6 tables).
--   services, contracts, contract_services, sows, sow_items, monthly_deliverables
-- docs/04 §3 rows: Contracts and fees (Founder R, Business Head RW, Head of Sales RW, AM S,
-- Finance RW, everyone else none) and SOW (Founder, Business Head, Head of Sales, Finance R; DMH, OH,
-- Employee S; AM and Team Lead S W; Sales executive and Sales Ops none).
-- contracts and contract_services fees are hidden columns (02_rls_helpers section B, views
-- contracts_public and contract_services_public in 04_views).

-- ---- services: everyone reads; Business Head and Portal Admin write (spec: filled by admin, bh) ---
-- min_monthly_fee is the catalogue floor (billing rule, Q-15), not a client fee: it stays readable.
-- Moving a service to another department or unit moves the brand reach of its contract lines to that
-- department's Team Lead or that unit's head, so the change is Founder or Business Head only (trigger
-- guard_service_reach; round 2, security H2; early column guard listed in 03_rls_org for P1-T04b).
-- A new service has no contract line yet, so inserting one stays with the Portal Admin.
create policy services_select on public.services for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy services_insert on public.services for insert to authenticated
  with check ((select public.my_role()) in ('business_head', 'portal_admin'));
create policy services_update on public.services for update to authenticated
  using ((select public.my_role()) in ('business_head', 'portal_admin'))
  with check ((select public.my_role()) in ('business_head', 'portal_admin'));
create trigger guard_service_reach before update of department_id, unit_id on public.services
  for each row execute function private.guard_top_only_columns('department_id', 'unit_id');

-- ---- contracts: Founder, Business Head, Head of Sales, Finance, the brand's AM read ---------------
-- Write: Business Head, Head of Sales, Finance (§3 RW). The Founder and the AM read only (§3 R, S).
-- Approval (approved_by: Founder or Business Head in the spec) is open for the Founder: see report.
create policy contracts_select on public.contracts for select to authenticated
  using ((select public.can_see_brand_fees(brand_id)));
create policy contracts_insert on public.contracts for insert to authenticated
  with check ((select public.my_role()) in ('business_head', 'sales_head', 'finance'));
create policy contracts_update on public.contracts for update to authenticated
  using ((select public.my_role()) in ('business_head', 'sales_head', 'finance'))
  with check ((select public.my_role()) in ('business_head', 'sales_head', 'finance'));

-- ---- contract_services: same as contracts, plus delivery teams (names only, fees hidden) --------
create policy contract_services_select on public.contract_services for select to authenticated
  using ((select public.can_see_contract_services(contract_id)));
create policy contract_services_insert on public.contract_services for insert to authenticated
  with check ((select public.my_role()) in ('business_head', 'sales_head', 'finance'));
create policy contract_services_update on public.contract_services for update to authenticated
  using ((select public.my_role()) in ('business_head', 'sales_head', 'finance'))
  with check ((select public.my_role()) in ('business_head', 'sales_head', 'finance'));

-- ---- sows: same as the brand, and the Team Leads of the services in it --------------------------
-- Write: the AM (of the brand, or of the opportunity before the brand exists; spec: filled by am).
-- TODO(Q-34): the SOW process is open; the safe default keeps writes with the AM.
-- Read decides from the row's own columns and its parents (can_see_sow_row), so INSERT ... RETURNING
-- works (round 2, QA D1).
create policy sows_select on public.sows for select to authenticated
  using ((select public.can_see_sow_row(id, brand_id, opportunity_id)));
-- Brand, opportunity and contract must agree (can_edit_sow_for; round 2, security M1).
create policy sows_insert on public.sows for insert to authenticated
  with check ((select public.can_edit_sow_for(brand_id, opportunity_id, contract_id)));
create policy sows_update on public.sows for update to authenticated
  using ((select public.can_edit_sow(id)))
  with check ((select public.can_edit_sow_for(brand_id, opportunity_id, contract_id)));

-- ---- sow_items: same as the SOW; the AM, and Team Leads for the lines of their department -------
create policy sow_items_select on public.sow_items for select to authenticated
  using ((select public.can_see_sow(sow_id)));
create policy sow_items_insert on public.sow_items for insert to authenticated
  with check ((select public.can_edit_sow_line(sow_id, service_id, owner_department_id)));
create policy sow_items_update on public.sow_items for update to authenticated
  using ((select public.can_edit_sow_item(id)))
  with check ((select public.can_edit_sow_line(sow_id, service_id, owner_department_id)));

-- ---- monthly_deliverables: same as the brand, not Sales Ops; rows come from the monthly job -------
-- Read: who sees the brand, except Sales Ops (§3 SOW: Sales Ops none; round 2, security L3).
-- Updates follow the §3 SOW row (AM S W, Team Lead S W): the SOW's AM or the Team Lead of the line
-- (can_edit_sow_item), and the row keeps the brand of the line's SOW (can_edit_deliverable; round 2,
-- security M1). Which columns each may change (delivered_qty and note for the Team Lead in the spec)
-- is P1-T04b's.
create policy monthly_deliverables_select on public.monthly_deliverables for select to authenticated
  using ((select public.my_role()) <> 'sales_ops' and (select public.can_see_brand(brand_id)));
create policy monthly_deliverables_insert on public.monthly_deliverables for insert to authenticated
  with check (false);
create policy monthly_deliverables_update on public.monthly_deliverables for update to authenticated
  using ((select public.can_edit_sow_item(sow_item_id)))
  with check ((select public.can_edit_deliverable(sow_item_id, brand_id)));
