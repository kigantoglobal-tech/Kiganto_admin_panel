-- P1-T03 (3 of 7): policies for the Clients module (spec module "Clients", 5 tables).
--   brands, brand_contacts, brand_members, brand_links, client_issues
-- Reads follow can_see_brand (docs/04 §4, §3 Brands row). Writes:
--   brand record      Founder, Business Head, Head of Sales, the brand's AM (§3 Brands W; DMH, OH,
--                     Team Lead, Employee, Sales Ops and Finance read only);
--   child tables      the same writers (can_edit_brand).
-- docs/04 §3 rules the row policies (LOG.md P1-T03 decisions 4 and 5). Where the spec's filled-by
-- names another role (the Team Lead on brand_members, brand_links and client_issues), that is
-- P1-T04b's to decide, through column guards or definer functions.
-- brand_contacts email and phone are hidden columns (02_rls_helpers section B, view
-- brand_contacts_public in 04_views).

-- ---- brands ----------------------------------------------------------------------------------------
-- Insert: Founder, Business Head, Head of Sales (account_manager_id is filled by sales_head or bh).
-- Update: those three, or the brand's AM; the new row must still be theirs, so an AM cannot hand a
-- brand to someone else (reassignment is for the Head of Sales and Business Head).
-- Read decides from the row's own columns (can_see_brand_row), never by looking the same row up by
-- id, so INSERT ... RETURNING works for every writer (round 2, QA D1).
create policy brands_select on public.brands for select to authenticated
  using ((select public.can_see_brand_row(id, account_manager_id)));
create policy brands_insert on public.brands for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'sales_head'));
create policy brands_update on public.brands for update to authenticated
  using ((select public.can_edit_brand(id)))
  with check (
    (select public.my_role()) in ('founder', 'business_head', 'sales_head')
    or ((select public.my_role()) = 'account_manager'
        and account_manager_id = (select public.current_person_id())));

-- ---- brand_contacts: same as the brand; written by the brand's writers (spec: filled by am) ------
create policy brand_contacts_select on public.brand_contacts for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy brand_contacts_insert on public.brand_contacts for insert to authenticated
  with check ((select public.can_edit_brand(brand_id)));
create policy brand_contacts_update on public.brand_contacts for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));

-- ---- brand_members: same as the brand; written by the brand's writers -----------------------------
create policy brand_members_select on public.brand_members for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy brand_members_insert on public.brand_members for insert to authenticated
  with check ((select public.can_edit_brand(brand_id)));
create policy brand_members_update on public.brand_members for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));

-- ---- brand_links: same as the brand; written by the brand's writers -------------------------------
create policy brand_links_select on public.brand_links for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy brand_links_insert on public.brand_links for insert to authenticated
  with check ((select public.can_edit_brand(brand_id)));
create policy brand_links_update on public.brand_links for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));

-- ---- client_issues: same as the brand; written by the brand's writers ------------------------------
create policy client_issues_select on public.client_issues for select to authenticated
  using ((select public.can_see_brand(brand_id)));
create policy client_issues_insert on public.client_issues for insert to authenticated
  with check ((select public.can_edit_brand(brand_id)));
create policy client_issues_update on public.client_issues for update to authenticated
  using ((select public.can_edit_brand(brand_id)))
  with check ((select public.can_edit_brand(brand_id)));
