-- P1-T04 (4 of 10): policies for the Studio module (spec module "Studio", 1 table): studio_items.
--
-- Spec rls note: brand visibility; the Studio department; the Operations Head. docs/04 §3 "Content, ads,
-- SEO, influencer, studio" applies:
--   * Founder, Business Head and Head of Sales: R.
--   * DMH, OH, AM, Team Lead and Employee: scoped.
--   * Writers: DMH, Team Lead and Employee.
-- The Operations Head reaches every brand's studio work through the Studio department among their work
-- departments (granted unit, TODO(Q-35)). The owner reads the item when their role does delivery work
-- (R1), but writes only through the brand or department scope.

create policy studio_items_select on public.studio_items for select to authenticated
  using ((select public.can_see_studio_item_row(brand_id, owner_id)));
create policy studio_items_insert on public.studio_items for insert to authenticated
  with check ((select public.can_edit_brand_work(brand_id, 'studio'))
              and (select public.can_link_studio_item(brand_id, sow_item_id)));
create policy studio_items_update on public.studio_items for update to authenticated
  using ((select public.can_edit_brand_work(brand_id, 'studio')))
  with check ((select public.can_edit_brand_work(brand_id, 'studio'))
              and (select public.can_link_studio_item(brand_id, sow_item_id)));
