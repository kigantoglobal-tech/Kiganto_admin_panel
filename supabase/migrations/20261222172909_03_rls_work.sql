-- P1-T04 (2 of 10): policies for the Work module (spec module "Work", 14 tables):
--   projects, project_members, milestones, tasks, task_events, task_templates, blockers, handoffs,
--   reviews, daily_updates, daily_update_items, department_summaries, meetings, meeting_participants
--
-- docs/04 §3 rules the row policies (LOG.md P1-T03 decisions 4 and 5). The spec's rls notes fill in what
-- §3 has no row for. Which columns each writer may change belongs to P1-T04b (column guards).
--   Tasks and projects   Founder R; Business Head RW; DMH, OH and Team Leads S W (work departments);
--                        Head of Sales S; Sales executive and Sales Ops O; the AM S W (own brands);
--                        Employee O W. HR, Talent, Finance and the Portal Admin get nothing beyond the
--                        tasks that name them.
--                        The assignee and the reviewer named on a task also update it: they move it
--                        through its statuses, with its scope unchanged. Everyone may create a task for
--                        themselves inside their own departments (docs/02 F8).
--   Daily updates        The author writes. The author's line, the Founder and the Business Head read the
--                        content. HR reads only submitted_at and is_late (hidden columns, below).
--   Weekly summaries     Founder and Business Head R; DMH, OH, Head of Sales and Team Leads S; Team Leads W.
--
-- Every helper call is written (select public.fn(...)). The SELECT policies of projects, tasks and
-- meetings use the row forms (can_see_*_row), so INSERT ... RETURNING and the new row of an UPDATE are
-- judged on their new values (P1-T03 QA D1). WITH CHECK uses the can_write_* and can_link_* helpers:
-- an AND across every scope column, with parent agreement (02b, rule R2).

-- =====================================================================================================
-- Hidden columns
-- =====================================================================================================
-- daily_updates (docs/04 §6 "Daily update content"): completed, in_progress, pending, blocker, no_blocker,
-- next_step and dept_fields are hidden. daily_updates_public shows them to the author, their line, the
-- Founder and the Business Head (can_see_person_work). HR reads the row (status only) through the base
-- table or the daily_update_status view.
revoke select on public.daily_updates from authenticated;
grant select (id, person_id, work_date, submitted_at, is_late, created_at, created_by, updated_at, updated_by)
  on public.daily_updates to authenticated;

-- meeting_participants.external_email (spec pii): meeting_participants_public shows it to the organiser,
-- the internal participants, the Founder, the Business Head, and the Head of Sales on client calls
-- (can_see_meeting_guests). Managers of the participants see who attends but not the guests' addresses.
revoke select on public.meeting_participants from authenticated;
grant select (id, meeting_id, person_id, response, required, created_at, created_by, updated_at, updated_by)
  on public.meeting_participants to authenticated;
-- INSERT and UPDATE stay table-level on both tables: the writer sends the content, with return=minimal,
-- and then reads the view.

-- ---- projects --------------------------------------------------------------------------------------
create policy projects_select on public.projects for select to authenticated
  using ((select public.can_see_project_row(id, owner_id, brand_id, department_id, unit_id)));
create policy projects_insert on public.projects for insert to authenticated
  with check ((select public.can_write_project(null, unit_id, department_id, brand_id)));
create policy projects_update on public.projects for update to authenticated
  using ((select public.can_edit_project(id)))
  with check ((select public.can_write_project(id, unit_id, department_id, brand_id)));

-- ---- project_members: the same audience as the project; the project's writers keep the list -------
-- A member gets project reach only if their role is a project role (private.in_project, R1).
create policy project_members_select on public.project_members for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy project_members_insert on public.project_members for insert to authenticated
  with check ((select public.can_edit_project(project_id)));
create policy project_members_update on public.project_members for update to authenticated
  using ((select public.can_edit_project(project_id)))
  with check ((select public.can_edit_project(project_id)));

-- ---- milestones: the same audience as the project; the project's writers create them, and its writers
-- and members work them ------------------------------------------------------------------------------
create policy milestones_select on public.milestones for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy milestones_insert on public.milestones for insert to authenticated
  with check ((select public.can_edit_project(project_id)));
create policy milestones_update on public.milestones for update to authenticated
  using ((select public.can_work_on_project(project_id)))
  with check ((select public.can_work_on_project(project_id)));

-- ---- tasks -----------------------------------------------------------------------------------------
-- Insert: assigned_by must be the caller, so nobody forges an assigner. can_write_task then checks the
-- whole new row: unit, project and milestone agree with department and brand, and the caller reaches the
-- scope (or the task is for themself, inside their departments).
-- Update: the scope writers, the assignee and the reviewer. The new row passes can_write_task again: the
-- assignee and the reviewer may change nothing that sets the task's scope or its people, and the assignee
-- never sets the outcome (approved, first_pass, approved_at; round 2, security M-2).
create policy tasks_select on public.tasks for select to authenticated
  using ((select public.can_see_task_row(assignee_id, reviewer_id, assigned_by, department_id, brand_id, project_id)));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    assigned_by = (select public.current_person_id())
    and (select public.can_write_task(null, department_id, brand_id, project_id, milestone_id, unit_id,
                                      assignee_id, reviewer_id, status, first_pass, approved_at)));
create policy tasks_update on public.tasks for update to authenticated
  using ((select public.can_edit_task(id)))
  with check ((select public.can_write_task(id, department_id, brand_id, project_id, milestone_id, unit_id,
                                            assignee_id, reviewer_id, status, first_pass, approved_at)));

-- ---- task_events: the same audience as the task; history is append-only ----------------------------
-- Status events come from the task workflow (definer code, later tasks). A person who can update the task
-- may add an event in their own name (a note). Nobody edits history.
create policy task_events_select on public.task_events for select to authenticated
  using ((select public.can_see_task(task_id)));
create policy task_events_insert on public.task_events for insert to authenticated
  with check (actor_id = (select public.current_person_id()) and (select public.can_edit_task(task_id)));
create policy task_events_update on public.task_events for update to authenticated
  using (false) with check (false);

-- ---- task_templates: the department reads and its Team Lead writes (spec); Business Head RW (§3) -----
-- A template with no department is company-wide: everyone signed in reads it, and only the Business Head
-- writes it.
create policy task_templates_select on public.task_templates for select to authenticated
  using ((select public.can_see_department(department_id))
         or (department_id is null and (select public.current_person_id()) is not null));
create policy task_templates_insert on public.task_templates for insert to authenticated
  with check ((select public.can_lead_department(department_id)) or (select public.my_role()) = 'business_head');
create policy task_templates_update on public.task_templates for update to authenticated
  using ((select public.can_lead_department(department_id)) or (select public.my_role()) = 'business_head')
  with check ((select public.can_lead_department(department_id)) or (select public.my_role()) = 'business_head');

-- ---- blockers: the same audience as the task or project (spec) --------------------------------------
-- Insert: raised_by is the caller, and the scope is one the caller reaches with parents that agree.
-- Update: the new row's scope is either unchanged or one the caller could raise in, and the caller is
-- still a writer of the new row.
create policy blockers_select on public.blockers for select to authenticated
  using ((select public.can_see_blocker_for(task_id, project_id, brand_id, raised_by, owner_id)));
create policy blockers_insert on public.blockers for insert to authenticated
  with check (
    raised_by = (select public.current_person_id())
    and (select public.can_raise_blocker_for(null, task_id, project_id, brand_id)));
create policy blockers_update on public.blockers for update to authenticated
  using ((select public.can_edit_blocker_for(task_id, project_id, brand_id, raised_by, owner_id)))
  with check ((select public.can_raise_blocker_for(id, task_id, project_id, brand_id))
              and (select public.can_edit_blocker_for(task_id, project_id, brand_id, raised_by, owner_id)));

-- ---- handoffs: both departments, their managers, OH, Founder, Business Head (spec; Q-35 default) ----
-- Writes (can_write_handoff): filed in the caller's own name, the requester never changes (round 2, L-3);
-- accepted or declined only by the receiving side, never by the requester (round 2, M-2; docs/02 F9).
create policy handoffs_select on public.handoffs for select to authenticated
  using ((select public.can_see_handoff_for(from_department_id, to_department_id, requested_by)));
create policy handoffs_insert on public.handoffs for insert to authenticated
  with check ((select public.can_write_handoff(null, from_department_id, to_department_id, brand_id, task_id, requested_by,
                                               status, accepted_by, accepted_at)));
create policy handoffs_update on public.handoffs for update to authenticated
  using ((select public.can_edit_handoff_for(from_department_id, to_department_id, requested_by)))
  with check ((select public.can_write_handoff(id, from_department_id, to_department_id, brand_id, task_id, requested_by,
                                               status, accepted_by, accepted_at)));

-- ---- reviews: the same audience as the reviewed record's content (spec) -----------------------------
-- can_see_record (private.can_read_record_content) answers with the reviewed table's select rule on the
-- record's row, plus its hidden columns where it has any (round 2, security H-2: HR reads daily update
-- rows but not their content, so not the reviews of them either). A review is recorded by a reviewer (can_review: a record
-- type with a review flow, never by the subject of the work; round 2, M-2), in their own name, on a
-- record whose content they can read. Only the reviewer edits their review, and it must stay on a record they can read (the note and
-- score columns belong to P1-T04b).
create policy reviews_select on public.reviews for select to authenticated
  using ((select public.can_see_record(record_type, record_id))
         or reviewer_id = (select public.current_person_id()));
create policy reviews_insert on public.reviews for insert to authenticated
  with check (
    reviewer_id = (select public.current_person_id())
    and (select public.can_review(record_type, record_id))
    and (select public.can_see_record(record_type, record_id)));
create policy reviews_update on public.reviews for update to authenticated
  using (reviewer_id = (select public.current_person_id()))
  with check (
    reviewer_id = (select public.current_person_id())
    and (select public.can_review(record_type, record_id))
    and (select public.can_see_record(record_type, record_id)));

-- ---- daily_updates ---------------------------------------------------------------------------------
-- Rows: the author, their line, the Founder, the Business Head, and HR (status columns only, above).
create policy daily_updates_select on public.daily_updates for select to authenticated
  using ((select public.can_see_person_work(person_id)) or (select public.my_role()) = 'hr');
create policy daily_updates_insert on public.daily_updates for insert to authenticated
  with check (person_id = (select public.current_person_id()));
create policy daily_updates_update on public.daily_updates for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

-- ---- daily_update_items: the same audience as the update's content; the author writes -------------
-- Each line's task must be readable, and its brand must be the task's or one the author delivers for.
create policy daily_update_items_select on public.daily_update_items for select to authenticated
  using ((select public.can_see_daily_update(daily_update_id)));
create policy daily_update_items_insert on public.daily_update_items for insert to authenticated
  with check ((select public.can_edit_daily_update(daily_update_id))
              and (select public.can_log_daily_item(task_id, brand_id)));
create policy daily_update_items_update on public.daily_update_items for update to authenticated
  using ((select public.can_edit_daily_update(daily_update_id)))
  with check ((select public.can_edit_daily_update(daily_update_id))
              and (select public.can_log_daily_item(task_id, brand_id)));

-- ---- department_summaries: §3 Weekly summaries -----------------------------------------------------
-- The Team Lead submits in their own name (submitted_by may be null for a draft the cron opens).
create policy department_summaries_select on public.department_summaries for select to authenticated
  using ((select public.can_see_department_summary(department_id)));
create policy department_summaries_insert on public.department_summaries for insert to authenticated
  with check ((select public.can_lead_department(department_id))
              and (submitted_by is null or submitted_by = (select public.current_person_id())));
create policy department_summaries_update on public.department_summaries for update to authenticated
  using ((select public.can_lead_department(department_id)))
  with check ((select public.can_lead_department(department_id))
              and (submitted_by is null or submitted_by = (select public.current_person_id())));

-- ---- meetings: participants, organiser, Head of Sales for client calls, managers, Founder, BH ------
-- Anyone signed in organises a meeting in their own name, on a brand, opportunity and project they can
-- read that agree with each other. Only the organiser edits it.
create policy meetings_select on public.meetings for select to authenticated
  using ((select public.can_see_meeting_row(id, kind, organizer_id)));
create policy meetings_insert on public.meetings for insert to authenticated
  with check (organizer_id = (select public.current_person_id())
              and (select public.can_link_meeting(brand_id, opportunity_id, project_id)));
create policy meetings_update on public.meetings for update to authenticated
  using ((select public.can_edit_meeting(id)))
  with check (organizer_id = (select public.current_person_id())
              and (select public.can_link_meeting(brand_id, opportunity_id, project_id)));

-- ---- meeting_participants: the same audience as the meeting; the organiser keeps the list ---------
create policy meeting_participants_select on public.meeting_participants for select to authenticated
  using ((select public.can_see_meeting(meeting_id)));
create policy meeting_participants_insert on public.meeting_participants for insert to authenticated
  with check ((select public.can_edit_meeting(meeting_id)));
create policy meeting_participants_update on public.meeting_participants for update to authenticated
  using ((select public.can_edit_meeting(meeting_id)))
  with check ((select public.can_edit_meeting(meeting_id)));

-- =====================================================================================================
-- Accessors and views (pattern of P1-T03 04_views: the accessor checks the row AND the column, R3)
-- =====================================================================================================
create or replace function private.daily_updates_hidden(p_id uuid)
  returns table (completed text, in_progress text, pending text, blocker text, no_blocker boolean,
                 next_step text, dept_fields jsonb)
  language sql stable security definer set search_path = public, pg_temp as $$
  select du.completed, du.in_progress, du.pending, du.blocker, du.no_blocker, du.next_step, du.dept_fields
  from public.daily_updates du
  where du.id = p_id
    and public.can_see_person_work(du.person_id);   -- row (daily_updates_select) and columns; HR gets no row here
$$;

create or replace function private.meeting_participants_hidden(p_id uuid)
  returns table (external_email extensions.citext)
  language sql stable security definer set search_path = public, pg_temp as $$
  select mp.external_email
  from public.meeting_participants mp
  where mp.id = p_id
    and public.can_see_meeting(mp.meeting_id)          -- row: meeting_participants_select
    and public.can_see_meeting_guests(mp.meeting_id);  -- column
$$;

revoke all on function private.daily_updates_hidden(uuid), private.meeting_participants_hidden(uuid)
  from public, anon;
grant execute on function private.daily_updates_hidden(uuid), private.meeting_participants_hidden(uuid)
  to authenticated, service_role;

create view public.daily_updates_public with (security_invoker = true) as
select du.id, du.person_id, du.work_date, h.completed, h.in_progress, h.pending, h.blocker, h.no_blocker,
       h.next_step, h.dept_fields, du.submitted_at, du.is_late,
       du.created_at, du.created_by, du.updated_at, du.updated_by
from public.daily_updates du
left join lateral private.daily_updates_hidden(du.id) h on true;
comment on view public.daily_updates_public is
  'daily_updates with the content for the author, their line, Founder and Business Head (not HR). docs/04 §6.';

-- HR's view (docs/04 §6: "HR gets submitted_at and is_late only"). It runs as the caller, so the base
-- table's rows and column grants apply.
create view public.daily_update_status with (security_invoker = true) as
select du.id, du.person_id, du.work_date, du.submitted_at, du.is_late
from public.daily_updates du;
comment on view public.daily_update_status is
  'Who submitted a daily update and when (no content). Rows as daily_updates. docs/04 §6.';

create view public.meeting_participants_public with (security_invoker = true) as
select mp.id, mp.meeting_id, mp.person_id, h.external_email, mp.response, mp.required,
       mp.created_at, mp.created_by, mp.updated_at, mp.updated_by
from public.meeting_participants mp
left join lateral private.meeting_participants_hidden(mp.id) h on true;
comment on view public.meeting_participants_public is
  'meeting_participants with external guests'' email for the organiser, participants, Founder, BH, Head of Sales on client calls.';

revoke all on public.daily_updates_public, public.daily_update_status, public.meeting_participants_public
  from public, anon, authenticated;
grant select on public.daily_updates_public, public.daily_update_status, public.meeting_participants_public
  to authenticated;
