-- P1-T04 (8 of 10): policies for the People and Hiring modules (spec modules "People" and "Hiring", 15
-- tables):
--   requisitions, candidates, leave_requests, hr_requests, employee_onboarding_items,
--   policy_acknowledgements, role_profiles, joiner_setups, setup_requests, sheet_templates,
--   sheet_template_columns, work_sheets, work_sheet_columns, work_sheet_rows, person_setup_steps
--
-- docs/04 §3 People rows, with the spec rls notes:
--   Hiring          Rows: the Founder, the Business Head, HR, Talent, and the department's Team Lead.
--                   Writers: the Business Head, Talent, and the Team Lead (§3 Hiring W). HR also updates
--                   candidates (offer and joined fields, P1-T04b). Approval (approved_by) is a P1-T04b
--                   column case.
--   Leave           The employee, their line (who decides, docs/02 F21) and HR. "Others see only who is
--                   away" is not drafted here (open question): it needs a view without reason.
--   HR requests     The employee and HR, plus the Founder and the Business Head (status only; the
--                   summary is hidden from them).
--   Joiners         joiner_setups: HR writes. The Founder, the Business Head, and the planned manager after
--                   Create read it. The private step (draft) is shown to HR only (docs/09 §8, BUILD_PLAN
--                   P1-T04). setup_requests: HR writes, and the row stays pending; approvals go through a
--                   definer RPC that applies the reach (P1-T04b). Everyone else in the spec reads.
--   Self-approval   Closed as a row rule (LOG P1-T04 decision 10): leave, HR and setup requests are filed
--                   only in their initial status, and nobody moves a request of their own to a decided
--                   status. The requester (person_id) is never changed by a direct write (column
--                   grants), so a request cannot leave its person to be decided. Access requests follow
--                   the same rule (03_rls_collab).
--   Sheets          Templates: everyone reads; the Founder, the Business Head and HR write. A person's
--                   sheet: the person, their line, HR, the Founder and the Business Head. The Portal Admin
--                   reads the status fields only. HR writes; rows come only from the sync job.
--   Get started     person_setup_steps: the person, their line and HR read; the steps are created from
--                   the role profile by definer code; the person ticks or skips them.
-- Exited people get nothing: every branch starts from current_person_id(), my_role() or private.me().

-- =====================================================================================================
-- Hidden columns
-- =====================================================================================================
-- candidates.email (spec pii): Founder, Business Head, HR and Talent (can_see_candidate_contacts). The
-- hiring Team Lead sees the rest of the candidate.
revoke select on public.candidates from authenticated;
grant select (id, requisition_id, name, source, stage, stage_at, owner_id, offer_issued_on, offer_accepted,
              joining_on, joined, created_at, created_by, updated_at, updated_by)
  on public.candidates to authenticated;

-- leave_requests.reason (spec pii): the employee, their line and HR, who are also the row's readers
-- today. The column grant keeps the reason hidden if the "who is away" read is added later.
revoke select on public.leave_requests from authenticated;
grant select (id, person_id, from_date, to_date, kind, status, decided_by, decided_at,
              created_at, created_by, updated_at, updated_by)
  on public.leave_requests to authenticated;

-- hr_requests.summary (spec pii): the employee and HR only.
revoke select on public.hr_requests from authenticated;
grant select (id, person_id, status, due_at, resolved_at, created_at, created_by, updated_at, updated_by)
  on public.hr_requests to authenticated;

-- The requester of a leave or HR request never changes (LOG P1-T04 decision 10). Without this, a person
-- could move a pending request of their own to someone they manage and approve it in the same
-- statement. Table-level UPDATE is replaced by column grants without person_id (and without id,
-- created_at and created_by, as on people in P1-T03). A column added later is not updatable until a
-- migration grants it. INSERT stays table-level; the rows are still decided by RLS.
revoke update on public.leave_requests from authenticated;
grant update (from_date, to_date, kind, reason, status, decided_by, decided_at, updated_at, updated_by)
  on public.leave_requests to authenticated;
revoke update on public.hr_requests from authenticated;
grant update (summary, status, due_at, resolved_at, updated_at, updated_by)
  on public.hr_requests to authenticated;

-- joiner_setups.draft (the private step: personal email and phone, date of birth, emergency contact):
-- HR only. It is also masked in audit_log (audit.secret_columns, P1-T05).
revoke select on public.joiner_setups from authenticated;
grant select (id, work_email, full_name, role, department_id, manager_id, joining_on, status, step, checks,
              tools, policies, intro_meeting_at, buddy_id, welcome_note, sheet_setup_by, sheet_template_id,
              sheet_link, sheet_columns, person_id, created_person_at, cancelled_reason,
              created_at, created_by, updated_at, updated_by)
  on public.joiner_setups to authenticated;

-- work_sheets.google_file_id, url (the link to the person's own sheet): the person, their line, HR, the
-- Founder and the Business Head (can_see_person). The Portal Admin, who reads the status fields for
-- sync support, does not get the link.
revoke select on public.work_sheets from authenticated;
grant select (id, person_id, template_id, setup_by, status, linked_existing, made_by, made_at, header_locked,
              last_synced_at, last_sync_error, rows_synced, rows_invalid, created_at, created_by, updated_at,
              updated_by)
  on public.work_sheets to authenticated;
-- INSERT and UPDATE stay table-level on these five tables (rows are still decided by RLS).

-- ---- hiring ------------------------------------------------------------------------------------------
create policy requisitions_select on public.requisitions for select to authenticated
  using ((select public.can_see_requisition(department_id)));
create policy requisitions_insert on public.requisitions for insert to authenticated
  with check (requested_by = (select public.current_person_id())
              and (select public.can_edit_requisition(department_id)));
create policy requisitions_update on public.requisitions for update to authenticated
  using ((select public.can_edit_requisition(department_id)))
  with check ((select public.can_edit_requisition(department_id)));

create policy candidates_select on public.candidates for select to authenticated
  using ((select public.can_see_candidates_of(requisition_id)));
create policy candidates_insert on public.candidates for insert to authenticated
  with check ((select public.can_edit_candidates_of(requisition_id)));
create policy candidates_update on public.candidates for update to authenticated
  using ((select public.can_edit_candidates_of(requisition_id)) or (select public.my_role()) = 'hr')
  with check ((select public.can_edit_candidates_of(requisition_id)) or (select public.my_role()) = 'hr');

-- ---- leave and HR requests ---------------------------------------------------------------------------
-- An employee files their own leave (HR may file it for them); the line and HR decide.
-- No self-approval (LOG P1-T04 decision 10, a row rule until the approval RPCs of P1-T04b):
--   * a request is filed only in its initial status (leave_status pending; the column default);
--   * on a row of their own (person_id = me) a person sets the status only to pending or cancelled,
--     whatever their role, HR included. can_manage_person never covers oneself.
-- The status is checked on the new row; person_id cannot change (the column grants above), so a row of
-- one's own stays one's own.
-- Nor does a delegate decide the requests of whoever delegated to them while the delegation runs
-- (can_decide_request_of; round 2, security M-1): nobody chooses who decides their own request. The
-- Founder and the Business Head are not bound by it. The same holds for HR requests and access requests.
-- And the Founder, at the top of every line, decides only as the requester's direct manager or as the
-- manager of the requester's Team Lead (Q-19 cover); otherwise the Founder reads (round 2, QA D-4;
-- docs/04 §3 Leave, HR requests: Founder R). That is in can_decide_request_of too.
create policy leave_requests_select on public.leave_requests for select to authenticated
  using ((select public.can_see_person(person_id)));
create policy leave_requests_insert on public.leave_requests for insert to authenticated
  with check (status = 'pending'
              and (person_id = (select public.current_person_id()) or (select public.my_role()) = 'hr'));
create policy leave_requests_update on public.leave_requests for update to authenticated
  using (person_id = (select public.current_person_id())
         or (select public.my_role()) = 'hr'
         or (select public.can_manage_person(person_id)))
  with check ((person_id = (select public.current_person_id()) and status in ('pending', 'cancelled'))
              or (person_id <> (select public.current_person_id())
                  and (select public.can_decide_request_of(person_id))
                  and ((select public.my_role()) = 'hr' or (select public.can_manage_person(person_id)))));

-- HR requests (request_status: open, in_progress, resolved, cancelled): the same rule. A request is
-- filed open; on a row of their own a person sets only open or cancelled. HR moves other people's
-- requests along (in_progress, resolved), never their own.
create policy hr_requests_select on public.hr_requests for select to authenticated
  using (person_id = (select public.current_person_id())
         or (select public.my_role()) in ('hr', 'founder', 'business_head'));
create policy hr_requests_insert on public.hr_requests for insert to authenticated
  with check (person_id = (select public.current_person_id()) and status = 'open');
create policy hr_requests_update on public.hr_requests for update to authenticated
  using (person_id = (select public.current_person_id()) or (select public.my_role()) = 'hr')
  with check ((person_id = (select public.current_person_id()) and status in ('open', 'cancelled'))
              or (person_id <> (select public.current_person_id())
                  and (select public.can_decide_request_of(person_id))
                  and (select public.my_role()) = 'hr'));

-- ---- joiner checklist and policies -------------------------------------------------------------------
-- HR creates the items and names their owner. The owner, and the Portal Admin for access (it) items,
-- tick them off (done_at; P1-T04b limits them to that).
create policy employee_onboarding_items_select on public.employee_onboarding_items for select to authenticated
  using ((select public.can_see_onboarding_item(person_id, owner_id, category)));
create policy employee_onboarding_items_insert on public.employee_onboarding_items for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy employee_onboarding_items_update on public.employee_onboarding_items for update to authenticated
  using ((select public.my_role()) = 'hr'
         or owner_id = (select public.current_person_id())
         or ((select public.my_role()) = 'portal_admin' and category = 'it'))
  with check ((select public.my_role()) = 'hr'
              or owner_id = (select public.current_person_id())
              or ((select public.my_role()) = 'portal_admin' and category = 'it'));

-- Spec: the employee and HR. HR assigns; the employee acknowledges.
create policy policy_acknowledgements_select on public.policy_acknowledgements for select to authenticated
  using (person_id = (select public.current_person_id()) or (select public.my_role()) = 'hr');
create policy policy_acknowledgements_insert on public.policy_acknowledgements for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy policy_acknowledgements_update on public.policy_acknowledgements for update to authenticated
  using (person_id = (select public.current_person_id()) or (select public.my_role()) = 'hr')
  with check (person_id = (select public.current_person_id()) or (select public.my_role()) = 'hr');

-- ---- role profiles -----------------------------------------------------------------------------------
-- One row per role, seeded: nobody inserts. The Founder, the Business Head and HR update. The Portal
-- Admin's home_page (spec "by admin") waits for the P1-T04b column guard (open question).
create policy role_profiles_select on public.role_profiles for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy role_profiles_insert on public.role_profiles for insert to authenticated
  with check (false);
create policy role_profiles_update on public.role_profiles for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'hr'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr'));

-- ---- joiner setups and setup requests ----------------------------------------------------------------
create policy joiner_setups_select on public.joiner_setups for select to authenticated
  using ((select public.can_see_joiner_setup_row(status, manager_id)));
create policy joiner_setups_insert on public.joiner_setups for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy joiner_setups_update on public.joiner_setups for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr');

-- Setup requests (access_status): HR files them (spec: kind, scope, note filled by hr) and the approver
-- decides (status filled by bh, founder, sales_head, tl, am) through the approval RPC of P1-T04b, which
-- also applies the reach. The table has no requester column: HR is the requesting side of every row,
-- and the joiner (person_id) writes nothing. So a direct write keeps the request pending: it is filed
-- pending, and HR's updates (note, scope before the decision) leave it pending. Nobody, HR included,
-- approves a setup request by writing the row, and so nobody approves their own (LOG P1-T04 decision
-- 10).
create policy setup_requests_select on public.setup_requests for select to authenticated
  using ((select public.can_see_setup_request_row(person_id, approver_id)));
create policy setup_requests_insert on public.setup_requests for insert to authenticated
  with check ((select public.my_role()) = 'hr' and status = 'pending');
create policy setup_requests_update on public.setup_requests for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr' and status = 'pending');

-- ---- sheet templates ---------------------------------------------------------------------------------
create policy sheet_templates_select on public.sheet_templates for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy sheet_templates_insert on public.sheet_templates for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr'));
create policy sheet_templates_update on public.sheet_templates for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'hr'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr'));

create policy sheet_template_columns_select on public.sheet_template_columns for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy sheet_template_columns_insert on public.sheet_template_columns for insert to authenticated
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr'));
create policy sheet_template_columns_update on public.sheet_template_columns for update to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'hr'))
  with check ((select public.my_role()) in ('founder', 'business_head', 'hr'));

-- ---- a person's sheet --------------------------------------------------------------------------------
create policy work_sheets_select on public.work_sheets for select to authenticated
  using ((select public.can_see_person(person_id)) or (select public.my_role()) = 'portal_admin');
create policy work_sheets_insert on public.work_sheets for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy work_sheets_update on public.work_sheets for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr');

create policy work_sheet_columns_select on public.work_sheet_columns for select to authenticated
  using ((select public.can_see_work_sheet(work_sheet_id)));
create policy work_sheet_columns_insert on public.work_sheet_columns for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy work_sheet_columns_update on public.work_sheet_columns for update to authenticated
  using ((select public.my_role()) = 'hr')
  with check ((select public.my_role()) = 'hr');

-- Rows come only from the sync job (service_role). The row's person must be the sheet's person: both
-- columns are checked, so a row can never be shown through someone else's sheet.
create policy work_sheet_rows_select on public.work_sheet_rows for select to authenticated
  using ((select public.can_see_work_sheet(work_sheet_id)) and (select public.can_see_person(person_id)));
create policy work_sheet_rows_insert on public.work_sheet_rows for insert to authenticated
  with check (false);
create policy work_sheet_rows_update on public.work_sheet_rows for update to authenticated
  using (false) with check (false);

-- ---- get-started steps -------------------------------------------------------------------------------
create policy person_setup_steps_select on public.person_setup_steps for select to authenticated
  using ((select public.can_see_person(person_id)));
create policy person_setup_steps_insert on public.person_setup_steps for insert to authenticated
  with check (false);
create policy person_setup_steps_update on public.person_setup_steps for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

-- =====================================================================================================
-- Accessors and views (row AND column, R3)
-- =====================================================================================================
create or replace function private.candidates_hidden(p_id uuid)
  returns table (email extensions.citext)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.email
  from public.candidates c
  where c.id = p_id
    and public.can_see_candidates_of(c.requisition_id)   -- row: candidates_select
    and public.can_see_candidate_contacts();             -- column
$$;

create or replace function private.leave_requests_hidden(p_id uuid)
  returns table (reason text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select lr.reason
  from public.leave_requests lr
  where lr.id = p_id
    and public.can_see_person(lr.person_id);   -- row (leave_requests_select) and column
$$;

create or replace function private.hr_requests_hidden(p_id uuid)
  returns table (summary text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select hr.summary
  from public.hr_requests hr
  where hr.id = p_id
    and (hr.person_id = public.current_person_id() or public.my_role() = 'hr');  -- row and column
$$;

create or replace function private.joiner_setups_hidden(p_id uuid)
  returns table (draft jsonb)
  language sql stable security definer set search_path = public, pg_temp as $$
  select js.draft
  from public.joiner_setups js
  where js.id = p_id
    and public.can_see_joiner_setup_row(js.status, js.manager_id)  -- row: joiner_setups_select
    and public.my_role() = 'hr';                                   -- column: HR only
$$;

create or replace function private.work_sheets_hidden(p_id uuid)
  returns table (google_file_id text, url text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select ws.google_file_id, ws.url
  from public.work_sheets ws
  where ws.id = p_id
    and public.can_see_person(ws.person_id);   -- row (without the Portal Admin branch) and columns
$$;

revoke all on function private.candidates_hidden(uuid), private.leave_requests_hidden(uuid),
  private.hr_requests_hidden(uuid), private.joiner_setups_hidden(uuid), private.work_sheets_hidden(uuid)
  from public, anon;
grant execute on function private.candidates_hidden(uuid), private.leave_requests_hidden(uuid),
  private.hr_requests_hidden(uuid), private.joiner_setups_hidden(uuid), private.work_sheets_hidden(uuid)
  to authenticated, service_role;

create view public.candidates_public with (security_invoker = true) as
select c.id, c.requisition_id, c.name, h.email, c.source, c.stage, c.stage_at, c.owner_id, c.offer_issued_on,
       c.offer_accepted, c.joining_on, c.joined, c.created_at, c.created_by, c.updated_at, c.updated_by
from public.candidates c
left join lateral private.candidates_hidden(c.id) h on true;
comment on view public.candidates_public is 'candidates with email for Founder, Business Head, HR and Talent.';

create view public.leave_requests_public with (security_invoker = true) as
select lr.id, lr.person_id, lr.from_date, lr.to_date, lr.kind, h.reason, lr.status, lr.decided_by, lr.decided_at,
       lr.created_at, lr.created_by, lr.updated_at, lr.updated_by
from public.leave_requests lr
left join lateral private.leave_requests_hidden(lr.id) h on true;
comment on view public.leave_requests_public is 'leave_requests with reason for the employee, their line and HR.';

create view public.hr_requests_public with (security_invoker = true) as
select hr.id, hr.person_id, h.summary, hr.status, hr.due_at, hr.resolved_at,
       hr.created_at, hr.created_by, hr.updated_at, hr.updated_by
from public.hr_requests hr
left join lateral private.hr_requests_hidden(hr.id) h on true;
comment on view public.hr_requests_public is 'hr_requests with summary for the employee and HR.';

create view public.joiner_setups_public with (security_invoker = true) as
select js.id, js.work_email, js.full_name, js.role, js.department_id, js.manager_id, js.joining_on, js.status,
       js.step, h.draft, js.checks, js.tools, js.policies, js.intro_meeting_at, js.buddy_id, js.welcome_note,
       js.sheet_setup_by, js.sheet_template_id, js.sheet_link, js.sheet_columns, js.person_id,
       js.created_person_at, js.cancelled_reason, js.created_at, js.created_by, js.updated_at, js.updated_by
from public.joiner_setups js
left join lateral private.joiner_setups_hidden(js.id) h on true;
comment on view public.joiner_setups_public is 'joiner_setups with the private step (draft) for HR only (docs/09 §8).';

create view public.work_sheets_public with (security_invoker = true) as
select ws.id, ws.person_id, ws.template_id, ws.setup_by, ws.status, h.google_file_id, h.url, ws.linked_existing,
       ws.made_by, ws.made_at, ws.header_locked, ws.last_synced_at, ws.last_sync_error, ws.rows_synced,
       ws.rows_invalid, ws.created_at, ws.created_by, ws.updated_at, ws.updated_by
from public.work_sheets ws
left join lateral private.work_sheets_hidden(ws.id) h on true;
comment on view public.work_sheets_public is
  'work_sheets with the sheet link for the person, their line, HR, Founder, BH (not the Portal Admin).';

revoke all on public.candidates_public, public.leave_requests_public, public.hr_requests_public,
  public.joiner_setups_public, public.work_sheets_public from public, anon, authenticated;
grant select on public.candidates_public, public.leave_requests_public, public.hr_requests_public,
  public.joiner_setups_public, public.work_sheets_public to authenticated;

-- =====================================================================================================
-- people.manager_id (round 2, security H-1)
-- =====================================================================================================
-- P1-T03's guard_people refused only "my own manager" and "I become the manager". HR, the only writer of
-- people below the top (people_update), could still put anyone under its own report (Talent reports to
-- HR) and so gain the line (in_line_of) over them: their daily update content, tasks, meetings,
-- performance reviews and leave and access decisions. The line is the widest reach in docs/04 §4, so
-- below the Founder and the Business Head (is_top) a manager changes only when all of these hold:
--   (a) the person is in a base role (employee, sales_exec, talent), before and after the change; the
--       manager of a post holder is set by the Founder or the Business Head (docs/04 §7);
--   (b) the new manager holds a managing post: founder, business_head, digital_marketing_head,
--       operations_head, sales_head or team_lead (docs/04 §1: the roles with people under them). The
--       account manager is not one: an AM manages brands, not people;
--   (c) the new manager is not the caller, nor anyone below the caller (public.in_line_of), so the
--       caller never gains line reach by a move;
--   (d) the person is not the caller.
-- Clearing the manager (null) of a base-role person is allowed: it gives nobody reach.
-- P1-T04 replaces P1-T03's function in place (create or replace; the trigger guard_people of 03_rls_org
-- keeps pointing at it). Every other rule is P1-T03's, unchanged. The role list is written out because
-- this function runs as the caller, who cannot execute the private constant lists.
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
  if (tg_op = 'INSERT' and new.manager_id is not null)
     or (tg_op = 'UPDATE' and new.manager_id is distinct from old.manager_id) then
    if new.id = me
       or new.role not in ('employee', 'sales_exec', 'talent')
       or (tg_op = 'UPDATE' and old.role not in ('employee', 'sales_exec', 'talent')) then
      raise exception using errcode = '42501',
        message = 'people.manager_id: below the Founder and the Business Head, only the manager of an employee, sales executive or talent changes, and never one''s own (docs/04 §7)';
    end if;
    if new.manager_id is not null
       and (public.in_line_of(new.manager_id)
            or not exists (select 1 from public.people m
                           where m.id = new.manager_id
                             and m.role in ('founder', 'business_head', 'digital_marketing_head',
                                            'operations_head', 'sales_head', 'team_lead'))) then
      raise exception using errcode = '42501',
        message = 'people.manager_id: the new manager must hold a managing post and must not be the caller or below the caller (docs/04 §4, §7)';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.work_email is distinct from old.work_email
     and (old.auth_user_id is not null or old.role not in ('employee', 'sales_exec', 'talent')) then
    raise exception using errcode = '42501',
      message = 'people.work_email: only on a person not yet linked, with role employee, sales_exec or talent (sign-in links by work_email)';
  end if;
  return new;
end $$;
comment on function private.guard_people() is
  'Early column guard on people (P1-T04b takes it over): roles with reach, moves of post holders, manager_id (base roles only, to a managing post outside the caller''s line; P1-T04 round 2, H-1), work_email.';
revoke all on function private.guard_people() from public, anon, authenticated;
