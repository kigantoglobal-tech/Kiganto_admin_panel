-- P1-T04 (7 of 10): policies for the Management module (spec module "Management", 5 tables):
--   decisions, kpi_definitions, kpi_targets, kpi_measurements, performance_reviews
--
--   Decisions        Spec: the Founder, the Business Head, the raiser and the people named. §3 decisions
--                    RW for the Founder and the Business Head. The raiser (owner_id) reads and writes the
--                    row only when their role raises decisions (R1). The brand, if set, is one the writer
--                    reads (R2). status and decision belong to the Founder and the Business Head
--                    (P1-T04b).
--   KPIs             Definitions: everyone reads; the Founder and the Business Head activate and weigh
--                    them; the catalogue is generated, so authenticated inserts none. Targets: the scope
--                    rule (can_see_kpi_scope, can_edit_kpi_scope). Measurements are computed by the KPI
--                    job (service_role) and read like targets.
--   Reviews          docs/04 §6. HR creates them. The reviewer, a Team Lead above the person, or the
--                    employee acknowledging work them, with person and reviewer unchanged
--                    (can_write_performance_review, R2).

create policy decisions_select on public.decisions for select to authenticated
  using ((select public.can_see_decision_row(owner_id)));
create policy decisions_insert on public.decisions for insert to authenticated
  with check ((select public.can_raise_decision(owner_id, brand_id)));
create policy decisions_update on public.decisions for update to authenticated
  using ((select public.can_see_decision_row(owner_id)))
  with check ((select public.can_raise_decision(owner_id, brand_id)));

create policy kpi_definitions_select on public.kpi_definitions for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy kpi_definitions_insert on public.kpi_definitions for insert to authenticated
  with check (false);
create policy kpi_definitions_update on public.kpi_definitions for update to authenticated
  using ((select public.is_top()))
  with check ((select public.is_top()));

create policy kpi_targets_select on public.kpi_targets for select to authenticated
  using ((select public.can_see_kpi_scope(scope_type, scope_id)));
create policy kpi_targets_insert on public.kpi_targets for insert to authenticated
  with check ((select public.can_edit_kpi_scope(scope_type, scope_id)));
create policy kpi_targets_update on public.kpi_targets for update to authenticated
  using ((select public.can_edit_kpi_scope(scope_type, scope_id)))
  with check ((select public.can_edit_kpi_scope(scope_type, scope_id)));

create policy kpi_measurements_select on public.kpi_measurements for select to authenticated
  using ((select public.can_see_kpi_scope(subject_type, subject_id)));
create policy kpi_measurements_insert on public.kpi_measurements for insert to authenticated
  with check (false);
create policy kpi_measurements_update on public.kpi_measurements for update to authenticated
  using (false) with check (false);

create policy performance_reviews_select on public.performance_reviews for select to authenticated
  using ((select public.can_see_performance_review_row(person_id, reviewer_id, status)));
create policy performance_reviews_insert on public.performance_reviews for insert to authenticated
  with check ((select public.my_role()) = 'hr');
create policy performance_reviews_update on public.performance_reviews for update to authenticated
  using ((select public.can_write_performance_review(id, person_id, reviewer_id, status)))
  with check ((select public.can_write_performance_review(id, person_id, reviewer_id, status)));
