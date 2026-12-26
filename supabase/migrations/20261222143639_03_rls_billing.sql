-- P1-T03 (6 of 7): policies for the Billing module (spec module "Billing", 2 tables).
--   invoices, payments
-- docs/04 §3 Invoices and payments: Founder, Business Head, Head of Sales R; AM S W; Finance RW;
-- everyone else none. The amounts are the brand's fees, so reads follow can_see_brand_fees.
-- Writes follow the §3 row for both tables (LOG.md P1-T03 decisions 4 and 5): Finance, and the AM of
-- the brand (S W). Which columns the AM may change (the spec fills payments by finance) is P1-T04b's.

-- ---- invoices ------------------------------------------------------------------------------------
create policy invoices_select on public.invoices for select to authenticated
  using ((select public.can_see_brand_fees(brand_id)));
-- The contract, if set, must be the invoice brand's contract (can_edit_invoice_for; round 2, M1).
create policy invoices_insert on public.invoices for insert to authenticated
  with check ((select public.can_edit_invoice_for(brand_id, contract_id)));
create policy invoices_update on public.invoices for update to authenticated
  using ((select public.my_role()) = 'finance' or (select public.manages_brand(brand_id)))
  with check ((select public.can_edit_invoice_for(brand_id, contract_id)));

-- ---- payments: same as the invoice ----------------------------------------------------------------
create policy payments_select on public.payments for select to authenticated
  using ((select public.can_see_invoice(invoice_id)));
create policy payments_insert on public.payments for insert to authenticated
  with check ((select public.can_edit_invoice(invoice_id)));
create policy payments_update on public.payments for update to authenticated
  using ((select public.can_edit_invoice(invoice_id)))
  with check ((select public.can_edit_invoice(invoice_id)));
