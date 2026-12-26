-- P4-T01 (3 of 3): who accepts a milestone and when (spec milestones.accepted_by, accepted_at; docs/02 F9;
-- P4-T01 review M-3). KPIs FND-02, BH-01 and DMH-02 read accepted_at, and until now nothing filled it and
-- anyone on the project could type it.
--
--   A. private.accepts_milestones(project): who may.
--   B. The trigger: accepted_at and accepted_by are the database's; the due day is fixed once accepted.
--   C. Milestones accepted before this, from the audit log.
--
-- WITH P4-T08 (20261226080000_30_tech, not merged yet), which has its own steps for AI and Tech milestones:
--   * private.accepts_milestones has the same name, argument and rule there; it is replaced by P4-T08's when that
--     runs, and this trigger then follows it.
--   * This trigger's name sorts after tech_milestones_flow, so for AI and Tech projects P4-T08's checks and messages
--     come first and this one finds the same two values and writes them again.
--   * P4-T08 also bars whoever handed the milestone in, or owned the project since (accept_barred_ids), on AI and
--     Tech projects only. To join after both are merged: take that check for every project.

-- ---- A ----------------------------------------------------------------------------------------------
-- The lead side of the project (Business Head; Digital Marketing Head, Operations Head or Team Lead over its department
-- or unit) or the brand's Account Manager (spec accepted_by @tl/am), and never the project's owner, the Business
-- Head excepted. TODO(P2-T11): the Founder.
create or replace function private.accepts_milestones(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'business_head'
        or (me.id is distinct from p.owner_id and public.can_edit_project(p.id))
    from public.projects p, private.me() me where p.id = p_project_id), false);
$$;
comment on function private.accepts_milestones(uuid) is
  'P4-T01, P4-T08: may the caller accept this project''s milestones: its lead side or the brand''s Account Manager, never its owner (the Business Head excepted).';
revoke all on function private.accepts_milestones(uuid) from public, anon;
grant execute on function private.accepts_milestones(uuid) to authenticated;

-- ---- B ----------------------------------------------------------------------------------------------
-- Security invoker, for signed-in callers only, as P1-T04b's guards: seeds, imports by the owner and repairs keep
-- the times they give. Who may write the row at all is still milestones_insert and milestones_update.
create or replace function private.work_milestones_accept() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_accepted boolean := new.status = 'accepted';
  v_was boolean := false;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_was := old.status = 'accepted';
    if new.project_id is distinct from old.project_id then
      raise exception using errcode = '42501', message = 'milestones: a milestone stays on its project';
    end if;
    if v_was and new.due_on is distinct from old.due_on then
      raise exception using errcode = '42501', message = 'milestones.due_on: the due day of an accepted milestone does not change';
    end if;
  end if;
  if v_accepted is distinct from v_was then
    -- Taking the acceptance back is for the same people.
    if not private.accepts_milestones(new.project_id) then
      raise exception using errcode = '42501',
        message = 'milestones.status: the Team Lead or the Account Manager accepts it, never the project''s owner';
    end if;
    new.accepted_at := case when v_accepted then now() end;
    new.accepted_by := case when v_accepted then public.current_person_id() end;
  elsif tg_op = 'INSERT' and num_nonnulls(new.accepted_at, new.accepted_by) > 0
        or tg_op = 'UPDATE' and (new.accepted_at, new.accepted_by) is distinct from (old.accepted_at, old.accepted_by) then
    raise exception using errcode = '42501',
      message = 'milestones.accepted_at, accepted_by: set by the database when the milestone is accepted';
  end if;
  return new;
end $$;
comment on function private.work_milestones_accept() is
  'P4-T01 (review M-3): milestones.accepted_at and accepted_by are the time and the person of the move to accepted, empty again when it is taken back, never typed; due_on is fixed once accepted; the project''s owner does not accept (signed-in callers).';
revoke all on function private.work_milestones_accept() from public, anon, authenticated;
create trigger work_milestones_accept before insert or update on public.milestones
  for each row execute function private.work_milestones_accept();

-- ---- C ----------------------------------------------------------------------------------------------
-- The last move to accepted in the audit log. One added as already accepted was accepted some time before that:
-- its day is not known. A milestone whose move is not in the log keeps no time, and its KPI
-- says that data are incomplete.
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
revoke all on function private.fill_milestone_acceptance() from public, anon, authenticated, service_role;
select private.fill_milestone_acceptance();
