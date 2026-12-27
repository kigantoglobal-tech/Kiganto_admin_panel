-- P1-T04 (5 of 10): policies for the AI and Tech module (spec module "AI and Tech", 4 tables):
--   defects, releases, incidents, evaluations
--
-- Spec rls note for all four: same as the project. Readers are can_see_project. Writers are the project's
-- writers and the people in it (can_work_on_project: owner, members and grants, for project roles only).
-- A release named on an incident or an evaluation must belong to the same project (R2).

create policy defects_select on public.defects for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy defects_insert on public.defects for insert to authenticated
  with check ((select public.can_work_on_project(project_id)));
create policy defects_update on public.defects for update to authenticated
  using ((select public.can_work_on_project(project_id)))
  with check ((select public.can_work_on_project(project_id)));

create policy releases_select on public.releases for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy releases_insert on public.releases for insert to authenticated
  with check ((select public.can_work_on_project(project_id)));
create policy releases_update on public.releases for update to authenticated
  using ((select public.can_work_on_project(project_id)))
  with check ((select public.can_work_on_project(project_id)));

create policy incidents_select on public.incidents for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy incidents_insert on public.incidents for insert to authenticated
  with check ((select public.can_work_on_project(project_id))
              and (select public.can_link_release(project_id, release_id)));
create policy incidents_update on public.incidents for update to authenticated
  using ((select public.can_work_on_project(project_id)))
  with check ((select public.can_work_on_project(project_id))
              and (select public.can_link_release(project_id, release_id)));

create policy evaluations_select on public.evaluations for select to authenticated
  using ((select public.can_see_project(project_id)));
create policy evaluations_insert on public.evaluations for insert to authenticated
  with check ((select public.can_work_on_project(project_id))
              and (select public.can_link_release(project_id, release_id)));
create policy evaluations_update on public.evaluations for update to authenticated
  using ((select public.can_work_on_project(project_id)))
  with check ((select public.can_work_on_project(project_id))
              and (select public.can_link_release(project_id, release_id)));
