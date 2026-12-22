-- P1-T03 (2 of 7): policies for the Organisation module (spec module "Organisation", 11 tables).
--   business_units, departments, people, people_private, people_costs, access_grants, delegations,
--   allowed_email_domains, holidays, sectors, studio_categories
-- One select, one insert and one update policy per table, all "to authenticated". No delete policy
-- (G-02): authenticated has no DELETE privilege either (02_rls_helpers). Helpers are called as
-- (select fn(...)). "Signed in" means current_person_id() is not null, so an exited person, or a
-- session without a linked person row, sees nothing (docs/04 §8 item 7).
-- people_private and people_costs also have hidden columns: see 02_rls_helpers section B and the
-- *_public views in 04_views.

-- ---- early column guards (round 2, security H2 and M2) -------------------------------------------
-- Some columns carry reach that docs/04 §7 says only the Founder or the Business Head grants (the
-- approval flow comes later). Until P1-T04b's column limits exist, these BEFORE INSERT OR UPDATE
-- triggers refuse a change to them with 42501 unless is_top(). They are security invoker and act only
-- on statements run as authenticated (the Data API): the seed, migrations, service_role jobs and the
-- security definer approval functions (which run as their owner) pass.
-- P1-T04b: take these over with the column limits, and keep them listed there.
--   departments.lead_person_id            set or changed               Founder or Business Head
--   business_units.head_person_id         set or changed               Founder or Business Head
--   services.department_id, unit_id       changed (03_rls_catalogue)   Founder or Business Head
--   people.role                           changed unless both the old and the new role are employee,
--                                         sales_exec or talent (given on insert: one of those three)
--   people.department_id / unit_id        changed for a Team Lead / a unit head (old or new role)
--   people.manager_id                     my own, or naming me as the manager
--   people.work_email                     changed on a linked person (auth_user_id set) or on a person
--                                         whose role is not employee, sales_exec or talent
-- They complement private.department_ids and private.unit_ids (02_rls_helpers), which count a lead or a
-- head only for the role that holds the post.

-- The named columns (trigger arguments) may be set on insert, or changed on update, only by the
-- Founder or the Business Head.
create or replace function private.guard_top_only_columns() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c text;
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
begin
  if current_user <> 'authenticated' or public.is_top() then
    return new;
  end if;
  foreach c in array tg_argv loop
    if (tg_op = 'INSERT' and coalesce(n -> c, 'null'::jsonb) <> 'null'::jsonb)
       or (tg_op = 'UPDATE' and n -> c is distinct from o -> c) then
      raise exception using errcode = '42501',
        message = format('%s.%s: only the Founder or the Business Head may set this (docs/04 §7)', tg_table_name, c);
    end if;
  end loop;
  return new;
end $$;
comment on function private.guard_top_only_columns() is
  'Early column guard (P1-T04b takes it over): the columns named as trigger arguments change only by is_top().';

-- people (docs/04 §7: HR creates people, but cannot by itself grant reach that belongs to others):
--   role        HR may give only employee, sales_exec and talent, and may change a role only when the
--               old role is one of those three too (round 3, security L-R2-1: no demoting a post
--               holder). Every other role carries money, brand or lead reach, a unit or department post,
--               personal data (hr) or the portal's settings (portal_admin), and needs the Founder or
--               the Business Head.
--   department  moving a Team Lead (home department reach) or a unit head (home unit reach) needs them
--   / unit      too, judged on the old and the new role.
--   work_email  sign-in links a person to a Google account by work_email (P1-T06). HR may change it only
--               on a person not yet linked (auth_user_id null) whose role is employee, sales_exec or
--               talent (round 3, QA F01). Otherwise nobody changes it through the API until the P1-T04b
--               RPC.
--   manager_id  nobody sets their own manager, or makes themselves someone's manager (line reach,
--               in_line_of), unless is_top().
create or replace function private.guard_people() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
begin
  if current_user <> 'authenticated' or public.is_top() then
    return new;
  end if;
  me := public.current_person_id();
  if new.role not in ('employee', 'sales_exec', 'talent')
     and (tg_op = 'INSERT' or new.role is distinct from old.role) then
    raise exception using errcode = '42501',
      message = format('people.role %s: needs the Founder or the Business Head (docs/04 §7)', new.role);
  end if;
  if tg_op = 'UPDATE' and new.role is distinct from old.role
     and old.role not in ('employee', 'sales_exec', 'talent') then
    raise exception using errcode = '42501',
      message = format('people.role %s to %s: taking a post-holding role away needs the Founder or the Business Head (docs/04 §7)',
                       old.role, new.role);
  end if;
  if tg_op = 'UPDATE'
     and (('team_lead' in (new.role, old.role) and new.department_id is distinct from old.department_id)
          or ((new.role in ('digital_marketing_head', 'operations_head')
               or old.role in ('digital_marketing_head', 'operations_head'))
              and new.unit_id is distinct from old.unit_id)) then
    raise exception using errcode = '42501',
      message = 'people: moving a Team Lead or a unit head needs the Founder or the Business Head (docs/04 §7)';
  end if;
  if (tg_op = 'INSERT' or new.manager_id is distinct from old.manager_id)
     and new.manager_id is not null
     and (new.id = me or new.manager_id = me) then
    raise exception using errcode = '42501',
      message = 'people.manager_id: nobody sets their own manager or makes themselves a manager (docs/04 §7)';
  end if;
  if tg_op = 'UPDATE' and new.work_email is distinct from old.work_email
     and (old.auth_user_id is not null or old.role not in ('employee', 'sales_exec', 'talent')) then
    raise exception using errcode = '42501',
      message = 'people.work_email: only on a person not yet linked, with role employee, sales_exec or talent (sign-in links by work_email)';
  end if;
  return new;
end $$;
comment on function private.guard_people() is
  'Early column guard on people (P1-T04b takes it over): roles with reach, moves of post holders, own line, work_email.';

revoke all on function private.guard_top_only_columns(), private.guard_people() from public, anon, authenticated;

create trigger guard_lead_person_id before insert or update of lead_person_id on public.departments
  for each row execute function private.guard_top_only_columns('lead_person_id');
create trigger guard_head_person_id before insert or update of head_person_id on public.business_units
  for each row execute function private.guard_top_only_columns('head_person_id');
create trigger guard_people before insert or update of role, department_id, unit_id, manager_id, work_email on public.people
  for each row execute function private.guard_people();

-- ---- business_units: everyone reads; Founder, Business Head and Portal Admin write ----------------
-- head_person_id: Founder or Business Head only (trigger guard_head_person_id above).
create policy business_units_select on public.business_units for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy business_units_insert on public.business_units for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
create policy business_units_update on public.business_units for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));

-- ---- departments: everyone reads; Founder, Business Head, HR and Portal Admin write ---------------
-- lead_person_id: Founder or Business Head only (trigger guard_lead_person_id above).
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
-- authenticated (02_rls_helpers section B). Roles, moves of post holders and manager_id: trigger
-- guard_people above (round 2, security M2).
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
-- person_id = me needs no role check: any role may hold a grant, and no one signed in writes the rows.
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
-- Read: both people, their line, HR, Founder, Business Head (spec rls note).
-- Write (round 3, security M-R2-1): the Founder and the Business Head; otherwise only the delegating
-- person (from_person_id = me), never HR or the Portal Admin, and never naming themselves as the
-- delegate. A delegation covering approvals passes on the delegator's led department or headed unit
-- (02_rls_helpers, private.department_ids and unit_ids). Round 2 also let the delegator's line write
-- it (in_line_of), but HR writes manager_id, so HR could put a colleague above a Team Lead and have
-- that colleague hand the post's reach on. The spec's "someone above them in the line" and docs/02
-- F17's "or HR" return with managed delegation in P1-T17 (LOG.md, P1-T03 round 2 decisions).
create policy delegations_select on public.delegations for select to authenticated
  using (
    (select public.in_line_of(from_person_id))
    or (select public.in_line_of(to_person_id))
    or (select public.my_role()) in ('hr', 'founder', 'business_head'));
create policy delegations_insert on public.delegations for insert to authenticated
  with check (
    (select public.is_top())
    or ((select public.my_role()) not in ('hr', 'portal_admin')
        and from_person_id = (select public.current_person_id())
        and to_person_id <> (select public.current_person_id())));
create policy delegations_update on public.delegations for update to authenticated
  using (
    (select public.is_top())
    or ((select public.my_role()) not in ('hr', 'portal_admin')
        and from_person_id = (select public.current_person_id())))
  with check (
    (select public.is_top())
    or ((select public.my_role()) not in ('hr', 'portal_admin')
        and from_person_id = (select public.current_person_id())
        and to_person_id <> (select public.current_person_id())));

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
