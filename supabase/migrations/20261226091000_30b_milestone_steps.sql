-- P4-T01, joined with P4-T08 (coordinator's decision, 2026-12-26): the milestones of every project follow the steps
-- P4-T08 gave AI and Tech (20261226080000_30_tech). Handed in (submitted) first, then accepted by the Team Lead side
-- or the brand's Account Manager, never by whoever handed it in or has owned the project since (the Business Head
-- excepted). KPIs FND-02, BH-01 and DMH-02 read accepted_at.
--
--   A. private.tech_milestones_flow: P4-T08's text for every project, plus two rules of the P4-T01 review (M-3): the
--      due day of an accepted milestone stays, and typing the time or the person is refused.
--   B. Milestones accepted before the trigger: accepted_at and accepted_by from the audit log.
--   C. Milestones handed in before the trigger: accept_barred_ids from the audit log.
--
-- Unchanged from P4-T08: private.accepts_milestones, private.tech_milestone_next, and tech_projects_owner_moved, which
-- already served every project. A later change of the flow starts from the text here.

-- ---- A ----------------------------------------------------------------------------------------------
create or replace function private.tech_milestones_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.can_edit_project(new.project_id) then
      return new;  -- milestones_insert refuses it
    end if;
    new.id := gen_random_uuid();
    new.accepted_by := null;
    new.accepted_at := null;
    new.accept_barred_ids := null;
    if new.status <> 'planned' then
      raise exception using errcode = '22023', message = 'milestones.status: a new milestone starts as planned';
    end if;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'milestones: a milestone stays on its project';
    end if;
    if (new.name, new.due_on, new.acceptance_criteria) is distinct from (old.name, old.due_on, old.acceptance_criteria)
       and not public.can_edit_project(old.project_id) then
      raise exception using errcode = '42501', message = 'milestones: the Team Lead sets the name, the due day and how it is accepted';
    end if;
    if old.status = 'accepted' and new.due_on is distinct from old.due_on then
      raise exception using errcode = '42501', message = 'milestones.due_on: the due day of an accepted milestone does not change';
    end if;
    if new.status is not distinct from old.status
       and (new.accepted_at, new.accepted_by) is distinct from (old.accepted_at, old.accepted_by) then
      raise exception using errcode = '42501',
        message = 'milestones.accepted_at, accepted_by: set by the database when the milestone is accepted';
    end if;
    new.accepted_by := old.accepted_by;
    new.accepted_at := old.accepted_at;
    new.accept_barred_ids := old.accept_barred_ids;
    if new.status is distinct from old.status then
      if new.status <> all (private.tech_milestone_next(old.status)) then
        raise exception using errcode = '22023', message = 'milestones.status: this is not a next step of the milestone';
      end if;
      if new.status in ('accepted', 'changes_requested')
         and (not private.accepts_milestones(old.project_id)
              or (public.current_person_id() = any (coalesce(old.accept_barred_ids, '{}'))
                  and not private.approves_own(public.current_person_id()))) then
        raise exception using errcode = '42501',
          message = 'milestones.status: the Team Lead or the Account Manager accepts it or asks for changes, never whoever handed it in or owned the project since';
      end if;
      if new.status = 'submitted' then
        new.accept_barred_ids := private.with_people(old.accept_barred_ids, public.current_person_id(),
          (select p.owner_id from public.projects p where p.id = old.project_id));
      end if;
      if (new.status in ('cancelled', 'missed') or old.status = 'cancelled') and not private.leads_tech_project(old.project_id) then
        raise exception using errcode = '42501', message = 'milestones.status: only the Team Lead cancels a milestone or marks it missed';
      end if;
      new.accepted_by := case when new.status = 'accepted' then public.current_person_id() end;
      new.accepted_at := case when new.status = 'accepted' then now() end;
    end if;
  end if;
  if tg_op = 'INSERT' or (new.name, new.acceptance_criteria) is distinct from (old.name, old.acceptance_criteria) then
    new.name := private.tech_text('milestones.name', new.name, 200, true);
    new.acceptance_criteria := private.tech_text('milestones.acceptance_criteria', new.acceptance_criteria, 2000);
  end if;
  return new;
end $$;
comment on function private.tech_milestones_flow() is
  'P4-T08, for every project since P4-T01''s join: BEFORE INSERT OR UPDATE on milestones, for signed-in callers: the steps, who accepts, accepted_by and accepted_at, and the due day of an accepted one.';
comment on column public.milestones.accept_barred_ids is 'Who handed it in, or owned the project then or since; they do not accept it [filled by: sys]';

-- ---- B ----------------------------------------------------------------------------------------------
-- The last move to accepted in the audit log. One added as already accepted was accepted some time before that:
-- its day is not known. A milestone whose move is not in the log keeps no time, and its KPI says that data are
-- incomplete.
create function private.fill_milestone_acceptance() returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  n int;
begin
  with moved as (
    select distinct on (a.record_id) a.record_id, a.at, a.actor_id
    from public.audit_log a
    where a.table_name = 'milestones' and a.action = 'update' and a.after ->> 'status' = 'accepted' and a.before ->> 'status' is distinct from 'accepted'
    order by a.record_id, a.at desc, a.id desc
  )
  update public.milestones m set accepted_at = moved.at, accepted_by = coalesce(m.accepted_by, moved.actor_id)
  from moved where moved.record_id = m.id and m.status = 'accepted' and m.accepted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function private.fill_milestone_acceptance() is
  'P4-T01: fills accepted_at and accepted_by of milestones accepted before the trigger existed, from the audit log. Run once by the migration; owner only.';

-- ---- C ----------------------------------------------------------------------------------------------
-- What the triggers would have written: everyone who handed it in; the project's owner at the first time and every
-- owner since; and whoever changed the owner while it waited. One that waits without a trace of who handed it in
-- bars at least the owner. Lists that exist are left alone.
create function private.fill_milestone_barred() returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  n int;
begin
  with handed as (
    select a.record_id, min(a.at) as first_at, array_agg(a.actor_id) as people
    from public.audit_log a
    where a.table_name = 'milestones' and a.action in ('insert', 'update')
      and a.after ->> 'status' = 'submitted' and a.before ->> 'status' is distinct from 'submitted'
    group by a.record_id
  ), found as (
    select m.id, coalesce(h.people, '{}')
             || kpi.was('projects', pr.id, 'owner_id', h.first_at, pr.owner_id::text)::uuid || pr.owner_id
             || array(select x from public.audit_log a
                      cross join lateral unnest(array[(a.before ->> 'owner_id')::uuid, (a.after ->> 'owner_id')::uuid,
                        case when kpi.row_at('milestones', m.id, a.at, to_jsonb(m)) ->> 'status' = 'submitted' then a.actor_id end]) x
                      where a.table_name = 'projects' and a.record_id = pr.id and a.action = 'update' and a.at >= h.first_at
                        and a.before ->> 'owner_id' is distinct from a.after ->> 'owner_id') as people
    from public.milestones m join public.projects pr on pr.id = m.project_id left join handed h on h.record_id = m.id
    where m.accept_barred_ids is null and (h.record_id is not null or m.status = 'submitted')
  )
  update public.milestones m set accept_barred_ids = private.with_people(null, variadic found.people)
  from found where found.id = m.id;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function private.fill_milestone_barred() is
  'P4-T01: fills accept_barred_ids of milestones handed in before the trigger existed, from the audit log. Run once by the migration; owner only.';

revoke all on function private.fill_milestone_acceptance(), private.fill_milestone_barred() from public, anon, authenticated, service_role;
select private.fill_milestone_acceptance(), private.fill_milestone_barred();
