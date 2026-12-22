-- P1-T03 (2 of 7): policies for the Organisation module (spec module "Organisation", 11 tables).
--   business_units, departments, people, people_private, people_costs, access_grants, delegations,
--   allowed_email_domains, holidays, sectors, studio_categories
-- One select, one insert and one update policy per table, all "to authenticated". No delete policy
-- (G-02): authenticated has no DELETE privilege either (02_rls_helpers). Helpers are called as
-- (select fn(...)). "Signed in" means current_person_id() is not null, so an exited person, or a
-- session without a linked person row, sees nothing (docs/04 §8 item 7).
-- people_private and people_costs also have hidden columns: see 02_rls_helpers section B and the
-- *_public views in 04_views.

-- ---- business_units: everyone reads; Founder, Business Head and Portal Admin write ----------------
create policy business_units_select on public.business_units for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy business_units_insert on public.business_units for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
create policy business_units_update on public.business_units for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));

-- ---- departments: everyone reads; Founder, Business Head, HR and Portal Admin write ---------------
-- (daily_update_fields is filled by the Team Lead in the spec: a column-limited write that needs a
-- trigger or a definer function; not granted here.)
create policy departments_select on public.departments for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy departments_insert on public.departments for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin'));
create policy departments_update on public.departments for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr', 'portal_admin'));

-- ---- people: the directory --------------------------------------------------------------------------
-- Read: everyone signed in (docs/04 §3 People directory R for all; work_phone visible to all, §6).
-- Write: HR only (docs/04 §3 People directory: HR RW, everyone else R; LOG.md P1-T03 decisions 4
-- and 5). Guards against raising access: HR never writes the Founder's or the Business Head's rows,
-- never gives those two roles, and never writes their own row (HR sets roles, so editing their own
-- would let them promote themselves). The spec rls note ("HR, Founder and Business Head write"),
-- self-service fields (avatar_url, capacity_points_per_week) and the Portal Admin's role edits are
-- P1-T04b's (column guards and definer functions). auth_user_id is never written or read by
-- authenticated (02_rls_helpers section B).
create policy people_select on public.people for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy people_insert on public.people for insert to authenticated
  with check ((select public.my_role()) = 'hr' and role not in ('founder', 'business_head'));
create policy people_update on public.people for update to authenticated
  using ((select public.my_role()) = 'hr' and role not in ('founder', 'business_head')
         and id <> (select public.current_person_id()))
  with check ((select public.my_role()) = 'hr' and role not in ('founder', 'business_head')
              and id <> (select public.current_person_id()));

-- ---- people_private: HR only; the Founder reads documents_complete only --------------------------
-- Rows: HR and the Founder. Columns: the base table grants only person_id and documents_complete;
-- the other columns are read through people_private_public, which shows them to HR only.
create policy people_private_select on public.people_private for select to authenticated
  using ((select public.my_role()) in ('hr', 'founder'));
create policy people_private_insert on public.people_private for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy people_private_update on public.people_private for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr');

-- ---- people_costs: Founder, Business Head and Finance read; Finance writes (docs/04 §3) ----------
-- TODO(Q-28): the cost basis is open; access follows the safe default (these three roles only).
create policy people_costs_select on public.people_costs for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'finance'));
create policy people_costs_insert on public.people_costs for insert to authenticated
  with check ((select public.my_role()) = 'finance');
create policy people_costs_update on public.people_costs for update to authenticated
  using ((select public.my_role()) = 'finance')
  with check ((select public.my_role()) = 'finance');

-- ---- access_grants: the person reads their own; Founder, Business Head, Portal Admin read all ----
-- Writes only through approved access requests (spec rls note, F17): the approval function (a later
-- task) is security definer. No direct insert or update for anyone signed in.
create policy access_grants_select on public.access_grants for select to authenticated
  using (
    person_id = (select public.current_person_id())
    or (select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
create policy access_grants_insert on public.access_grants for insert to authenticated
  with check (false);
create policy access_grants_update on public.access_grants for update to authenticated
  using (false)
  with check (false);

-- ---- delegations: both people, their managers, HR, Founder, Business Head --------------------------
-- Write: the delegating person or someone above them in the line (in_line_of), HR, Founder,
-- Business Head (spec: filled by tl, hr, founder, bh). A delegation passes on the delegator's led
-- departments and headed units (my_department_ids, my_unit_ids), so nobody can create one from a
-- person outside their line.
create policy delegations_select on public.delegations for select to authenticated
  using (
    (select public.in_line_of(from_person_id))
    or (select public.in_line_of(to_person_id))
    or (select public.my_role()) in ('hr', 'founder', 'business_head'));
create policy delegations_insert on public.delegations for insert to authenticated
  with check (
    (select public.in_line_of(from_person_id))
    or (select public.my_role()) in ('hr', 'founder', 'business_head'));
create policy delegations_update on public.delegations for update to authenticated
  using (
    (select public.in_line_of(from_person_id))
    or (select public.my_role()) in ('hr', 'founder', 'business_head'))
  with check (
    (select public.in_line_of(from_person_id))
    or (select public.my_role()) in ('hr', 'founder', 'business_head'));

-- ---- allowed_email_domains: Portal Admin and Founder ----------------------------------------------
create policy allowed_email_domains_select on public.allowed_email_domains for select to authenticated
  using ((select public.my_role()) in ('portal_admin', 'founder'));
create policy allowed_email_domains_insert on public.allowed_email_domains for insert to authenticated
  with check ((select public.my_role()) in ('portal_admin', 'founder'));
create policy allowed_email_domains_update on public.allowed_email_domains for update to authenticated
  using ((select public.my_role()) in ('portal_admin', 'founder'))
  with check ((select public.my_role()) in ('portal_admin', 'founder'));

-- ---- holidays: everyone reads; HR writes -----------------------------------------------------------
create policy holidays_select on public.holidays for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy holidays_insert on public.holidays for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy holidays_update on public.holidays for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr');

-- ---- sectors: everyone reads; Portal Admin writes (spec: filled by admin) -----------------------
create policy sectors_select on public.sectors for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy sectors_insert on public.sectors for insert to authenticated
  with check ((select public.my_role()) = 'portal_admin');
create policy sectors_update on public.sectors for update to authenticated
  using ((select public.my_role()) = 'portal_admin')
  with check ((select public.my_role()) = 'portal_admin');

-- ---- studio_categories: everyone reads; the Studio Team Lead writes ------------------------------
-- "Studio Team Lead": a Team Lead who reaches the studio department (home, led, granted, delegated).
create policy studio_categories_select on public.studio_categories for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy studio_categories_insert on public.studio_categories for insert to authenticated
  with check (
    (select public.my_role()) = 'team_lead'
    and exists (select 1 from public.departments d
                where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[])));
create policy studio_categories_update on public.studio_categories for update to authenticated
  using (
    (select public.my_role()) = 'team_lead'
    and exists (select 1 from public.departments d
                where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[])))
  with check (
    (select public.my_role()) = 'team_lead'
    and exists (select 1 from public.departments d
                where d.code = 'studio' and d.id = any ((select public.my_department_ids())::uuid[])));
