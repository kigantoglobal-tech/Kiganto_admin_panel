-- P1-T04 (10 of 10): policies for the Platform module (spec module "Platform", 7 tables):
--   attachments, integration_connections, sync_runs, imports, settings, saved_views, audit_log
-- It also masks, in the audit trigger, every hidden column the audit readers may not read.
--
--   Attachments     Those who may read the record's content: can_see_record, which is
--                   private.can_read_record_content (round 2, security H-2: a file attached to a daily
--                   update, an HR request, a joiner or a work sheet repeats the hidden content, so the
--                   row readers who may not read it do not get the file). Uploading belongs to the
--                   storage work in P1-T09 (signed upload, then a definer insert), so authenticated
--                   inserts and updates nothing yet.
--   Integrations    Spec: Portal Admin and Founder read connections; the Portal Admin writes them.
--                   Sync runs: Portal Admin, Founder and Business Head read; only jobs write them.
--   Imports         docs/04 §3 "Integrations, imports, sync runs" decides (round 2, QA D-2; the spec's
--                   filled-by on imports.sheet says who fills a CSV in, not who may upload it):
--                     read: the Founder and the Business Head (R), the Portal Admin (RW), and the
--                     uploader;
--                     upload: the Portal Admin any sheet; Finance "import billing", the billing sheets
--                     invoices and payments; HR "import people", the people sheets people and
--                     people_private; nobody else.
--                   The uploader is created_by. It is pinned to the caller on insert and on update, and
--                   is the one place a policy reads created_by (02b rule R4; P1-T05b stamps it server
--                   side). The sheet rule holds on update too, so an upload is never moved to a sheet
--                   its uploader may not load.
--   Settings        Everyone reads. The Founder and the Business Head change every key, including
--                   working_hours and timezone, which drive every SLA (BUILD_PLAN P1-T04). The Portal
--                   Admin changes only the platform keys in private.portal_admin_setting_keys(). The rows
--                   are seeded, so nobody inserts.
--   Saved views     The owner; the owner's department when shared. Written only in one's own name.
--   audit_log       The Founder reads every row. The Portal Admin reads only the rows of
--                   private.portal_admin_audit_tables() (configuration; never attachments or saved_views).
--                   Nobody else reads any row. INSERT and UPDATE policies refuse everyone: the trigger
--                   writes as definer, and P1-T05 gave authenticated no INSERT or UPDATE privilege anyway.

-- ---- attachments -------------------------------------------------------------------------------------
create policy attachments_select on public.attachments for select to authenticated
  using ((select public.can_see_record(record_type, record_id)));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (false);
create policy attachments_update on public.attachments for update to authenticated
  using (false) with check (false);

-- ---- integrations ------------------------------------------------------------------------------------
create policy integration_connections_select on public.integration_connections for select to authenticated
  using ((select public.my_role()) in ('founder', 'portal_admin'));
create policy integration_connections_insert on public.integration_connections for insert to authenticated
  with check ((select public.my_role()) = 'portal_admin');
create policy integration_connections_update on public.integration_connections for update to authenticated
  using ((select public.my_role()) = 'portal_admin')
  with check ((select public.my_role()) = 'portal_admin');

create policy sync_runs_select on public.sync_runs for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
create policy sync_runs_insert on public.sync_runs for insert to authenticated
  with check (false);
create policy sync_runs_update on public.sync_runs for update to authenticated
  using (false) with check (false);

-- ---- imports -----------------------------------------------------------------------------------------
-- docs/04 §3: Founder R, BH R, HR "import people", Finance "import billing", Admin RW, everyone else none
-- (round 2, QA D-2). The sheet is the template's table name (spec imports.sheet; templates/import).
create policy imports_select on public.imports for select to authenticated
  using (created_by = (select public.current_person_id())
         or (select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
create policy imports_insert on public.imports for insert to authenticated
  with check (created_by = (select public.current_person_id())
              and ((select public.my_role()) = 'portal_admin'
                   or ((select public.my_role()) = 'finance' and sheet in ('invoices', 'payments'))
                   or ((select public.my_role()) = 'hr' and sheet in ('people', 'people_private'))));
create policy imports_update on public.imports for update to authenticated
  using (created_by = (select public.current_person_id()))
  with check (created_by = (select public.current_person_id())
              and ((select public.my_role()) = 'portal_admin'
                   or ((select public.my_role()) = 'finance' and sheet in ('invoices', 'payments'))
                   or ((select public.my_role()) = 'hr' and sheet in ('people', 'people_private'))));

-- ---- settings ----------------------------------------------------------------------------------------
create policy settings_select on public.settings for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy settings_insert on public.settings for insert to authenticated
  with check (false);
create policy settings_update on public.settings for update to authenticated
  using ((select public.can_edit_setting(key)))
  with check ((select public.can_edit_setting(key)));

-- ---- saved views -------------------------------------------------------------------------------------
create policy saved_views_select on public.saved_views for select to authenticated
  using ((select public.can_see_saved_view(person_id, shared)));
create policy saved_views_insert on public.saved_views for insert to authenticated
  with check (person_id = (select public.current_person_id()));
create policy saved_views_update on public.saved_views for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

-- ---- audit_log ---------------------------------------------------------------------------------------
create policy audit_log_select on public.audit_log for select to authenticated
  using ((select public.can_see_audit_row(table_name)));
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check (false);
create policy audit_log_update on public.audit_log for update to authenticated
  using (false) with check (false);

-- =====================================================================================================
-- Hidden columns in the audit trail (BUILD_PLAN P1-T04: "audit_log rows never show a hidden column's
-- value to a reader who cannot read that column on its table")
-- =====================================================================================================
-- Decision: mask in the audit trigger, together with row filtering for the Portal Admin. Masking alone or
-- filtering alone is not enough.
--   * Readers of audit_log are only the Founder (every row) and the Portal Admin (rows of the
--     configuration tables). None of those tables has a hidden or personal-data column: pinned per table
--     in 03_policy_shape_t04. So the Portal Admin never sees a hidden value, by row filtering.
--   * The Founder reads every hidden column except the ones masked below, and those are masked in the
--     trigger. pii columns are already masked from their comments (P1-T05), and so are the secrets of
--     audit.secret_columns().
--   * The Founder reads these hidden columns, so they stay in the trail: change history of fees matters,
--     and docs/04 §1 gives the Founder everything but people_private. Pinned in 03_policy_shape_t04 as
--     the allowlist:
--       contracts.monthly_fee, one_time_fee, performance_terms; contract_services.monthly_fee,
--       one_time_fee; proposals.value, monthly_value (can_see_brand_fees, can_see_opportunity_fees);
--       daily_updates content (can_see_person_work); work_sheets.google_file_id, url (can_see_person).
--   * Masked here (the Founder cannot read them on their table):
--       people_private.documents_due_on   HR only (P1-T03 04_views)
--       people.auth_user_id               nobody (P1-T03 decision 6; linked by the P1-T06 trigger)
--     joiner_setups.draft (HR only) was already in the list.
-- Filtering alone would hide whole rows, including the history of every other column. Masking alone would
-- need every hidden column in the list, even those the readers may see. A future audit reader (for
-- example HR on people tables) must be added together with a review of this list; the shape test fails
-- when a hidden column is in neither the masked list nor the allowlist.
-- The trigger arguments are fixed when the triggers are attached, so they are attached again below (only
-- `create or replace trigger`, nothing is dropped; G-17).
create or replace function audit.secret_columns() returns table (table_name name, column_name name)
  language sql immutable set search_path = public, pg_temp as $$
  values ('push_subscriptions'::name, 'p256dh'::name),
         ('push_subscriptions', 'auth'),
         ('integration_connections', 'secret_ref'),
         ('joiner_setups', 'draft'),
         ('people', 'auth_user_id'),
         ('people_private', 'documents_due_on');
$$;
comment on function audit.secret_columns() is
  'Columns masked in audit images besides pii: secrets, and hidden columns the audit readers may not read (P1-T04).';

select audit.attach_all();
