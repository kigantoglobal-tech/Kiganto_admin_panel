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
--                    (can_write_performance_review, R2). Round 2 (security M-3): nobody, HR included,
--                    creates, edits or reads before submission a review of themselves; the subject only
--                    acknowledges; after submission the score, comments and status are the reviewer's
--                    (trigger guard_performance_reviews below).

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
-- Insert: HR, never a review of itself, and nobody is the reviewer of their own review (round 2, M-3).
create policy performance_reviews_insert on public.performance_reviews for insert to authenticated
  with check ((select public.my_role()) = 'hr'
              and person_id <> (select public.current_person_id())
              and reviewer_id is distinct from person_id);
create policy performance_reviews_update on public.performance_reviews for update to authenticated
  using ((select public.can_write_performance_review(id, person_id, reviewer_id, status)))
  with check ((select public.can_write_performance_review(id, person_id, reviewer_id, status)));

-- Column rules a row policy cannot express, because they compare the old row with the new (round 2,
-- security M-3). For authenticated callers only (definer code and the service role are not bound):
--   * the subject of the review (person_id = me, before or after) changes only the status, from submitted
--     to acknowledged, and nothing else (docs/04 §6: the employee sees the review after submission and
--     acknowledges it);
--   * once a review is submitted (or acknowledged), the score, strengths, improvements, status, person,
--     reviewer and cycle change only by its reviewer (the stored reviewer_id). docs/04 §3 gives the
--     Founder and the Business Head R only, so there is no top exception; HR prepares the review before
--     submission.
-- P1-T04b's performance review RPCs (submit, acknowledge) run as definer and are not bound by it.
create or replace function private.guard_performance_reviews() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  me := public.current_person_id();
  if me is not null and (old.person_id = me or new.person_id = me) then
    if not (old.status = 'submitted' and new.status = 'acknowledged'
            and (new.person_id, new.cycle, new.reviewer_id, new.due_on, new.kpi_snapshot, new.score,
                 new.strengths, new.improvements, new.completed_at)
                is not distinct from
                (old.person_id, old.cycle, old.reviewer_id, old.due_on, old.kpi_snapshot, old.score,
                 old.strengths, old.improvements, old.completed_at)) then
      raise exception using errcode = '42501',
        message = 'performance_reviews: the person reviewed only acknowledges a submitted review (docs/04 §6)';
    end if;
  elsif old.status in ('submitted', 'acknowledged')
        and old.reviewer_id is distinct from me
        and (new.score, new.strengths, new.improvements, new.status, new.person_id, new.reviewer_id, new.cycle)
            is distinct from
            (old.score, old.strengths, old.improvements, old.status, old.person_id, old.reviewer_id, old.cycle) then
    raise exception using errcode = '42501',
      message = 'performance_reviews: after submission the score, comments and status are the reviewer''s (docs/04 §3)';
  end if;
  return new;
end $$;
comment on function private.guard_performance_reviews() is
  'performance_reviews columns (P1-T04 round 2, M-3): the subject only acknowledges; after submission the reviewer alone changes score, comments, status, people and cycle.';
revoke all on function private.guard_performance_reviews() from public, anon, authenticated;
create trigger guard_performance_reviews before update on public.performance_reviews
  for each row execute function private.guard_performance_reviews();
