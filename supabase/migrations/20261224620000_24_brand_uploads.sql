-- P1-T24: brand uploads at go-live (user decision 2026-12-24; BUILD_PLAN P1-T24; docs/04 §3 note 3).
--
-- The decision: the Business Head and the leads and heads (Digital Marketing Head, Operations Head, Head
-- of Sales, Account Manager, Team Lead) may upload brands.csv and brand_members.csv from /admin/imports,
-- instead of typing the brands into the panel by hand. The Founder, who already writes brands (docs/04 §3
-- Brands RW), is included. The Business Head fills the files privately; in the panel each person still
-- sees only the brands they are on.
--
-- UPLOAD ONLY. This migration changes the sheet rule private.import_may_load and nothing else (the scoped
-- brand_members writes of the second decision are the next migration, 24_brand_member_assign): no grant,
-- no policy, no column guard and no helper is touched. import_start (who may record an upload) and
-- imports_update (who may run or cancel it) both read this one function, so they follow it. Every row is
-- still written by public.import_rows as the uploader (security invoker), through brands_insert,
-- brand_members_insert, guard_account_manager, guard_columns, guard_stamp_health, the constraints and the
-- audit triggers, exactly as the panel writes it. So each role loads only the rows it may already write;
-- every other row is refused with its row number and reason, and one refused row writes nothing.
--
-- What each role loads today, under the existing rules (pinned in supabase/tests/imports/brand_uploads):
--   brands.csv         Founder, Business Head, Head of Sales: every row (brands_insert). The Account
--                      Manager, Digital Marketing Head, Operations Head and Team Lead: none
--                      (brands_insert is the three roles above; guard_account_manager lets only them set
--                      account_manager_id, so an AM can neither create a brand nor name its owner).
--   brand_members.csv  Founder, Business Head, Head of Sales: every row; the Account Manager: rows for the
--                      brands it manages (can_edit_brand); the Digital Marketing Head, Operations Head and
--                      Team Lead: rows in their own area, after the second decision of the same day
--                      (20261224621000_24_brand_member_assign, can_edit_brand_members). A brand the
--                      uploader cannot see is refused with the same message as a missing one
--                      (private.import_ref: no oracle).
--
-- The other sheets keep their rule (P1-T18): the Portal Admin any sheet (it loads only the reference
-- sheets it may write), Finance invoices, payments and people_costs, HR people, people_private and
-- people_costs. Every other role (Sales executive, Sales Operations, Employee, Talent) uploads nothing.

create or replace function private.import_may_load(p_sheet text) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select case public.my_role()::text
           when 'portal_admin' then true
           when 'finance' then p_sheet in ('invoices', 'payments', 'people_costs')
           when 'hr' then p_sheet in ('people', 'people_private', 'people_costs')
           -- P1-T24 (user decision 2026-12-24): brand uploads at go-live, rows written as the uploader
           when 'founder' then p_sheet in ('brands', 'brand_members')
           when 'business_head' then p_sheet in ('brands', 'brand_members')
           when 'digital_marketing_head' then p_sheet in ('brands', 'brand_members')
           when 'operations_head' then p_sheet in ('brands', 'brand_members')
           when 'sales_head' then p_sheet in ('brands', 'brand_members')
           when 'account_manager' then p_sheet in ('brands', 'brand_members')
           when 'team_lead' then p_sheet in ('brands', 'brand_members')
           else false
         end;
$$;
comment on function private.import_may_load(text) is
  'P1-T18, P1-T24: the import sheet rule (docs/04 §3): Portal Admin any sheet; Finance invoices, payments, people_costs; HR people, people_private, people_costs; Founder, Business Head, Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead brands and brand_members (user decision 2026-12-24; rows still written as the uploader).';
revoke all on function private.import_may_load(text) from public, anon;
grant execute on function private.import_may_load(text) to authenticated, service_role;
