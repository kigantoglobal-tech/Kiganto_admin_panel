-- P5 Projects, fix round 2 (F-7 of orchestration/reports/P5-round2-last-review.md): no way round the steps and the approval of
-- AI and Tech by another department.
--
-- The rules of docs/02 F26 looked only at the unit a project is saved in. So a project that waited for its approval could be
-- saved in the Agency as active, and then back in Tech, where it stood as active without its approval. Now, for signed-in
-- callers:
--   * Leaving AI and Tech is still a move of an AI and Tech project: the status stays, or is a next step, and one that was
--     never approved does not start work with it. (The proposal steps do not exist elsewhere, so it is put on hold or
--     cancelled first, or with the move.)
--   * Entering AI and Tech is as filing a new project there, wherever it stood and whatever was changed meanwhile: at
--     proposal drafting or at planning, or parked (on hold, cancelled). Planning not for one whose proposal was never
--     approved. The documentation is confirmed again, because in between the Team Lead of AI or Tech did not lead it.
--
-- And no way round a new approval (L-1, the second look): needs_approval was false for good after the first approval. So a
-- proposal that changed after it, or came back to drafting, went on by a hold or a cancellation without a new one. Now
-- private.tech_projects_track keeps it true for as long as the proposal has no approval: from drafting on, when the approval is
-- dropped, and on through a hold or a cancellation. An approval that stands (sent, on hold, cancelled, planned again) is not
-- asked for twice.
--
-- Rows that exist are not touched, and imports, seeds and jobs are not bound by the steps, as before. A project that was
-- approved once and is at work without a current approval stays there and takes its next steps; only a proposal still at
-- drafting, or waiting, needs its approval from its next change on, whatever was approved before.
create function pg_temp.patch_tech_detour(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'P5 detour: "%" was not found once in %', v_old, p_fn;
  end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end $$;

do $$
begin
  perform pg_temp.patch_tech_detour('private.tech_projects_flow()'::regprocedure, '  if tg_op = ''INSERT'' or not private.is_tech_unit(new.unit_id) then
    return new;
  end if;
', '  if tg_op = ''INSERT'' or not (private.is_tech_unit(new.unit_id) or private.is_tech_unit(old.unit_id)) then
    return new;
  end if;

  -- It enters AI and Tech from another unit: as a new project does. The steps it took elsewhere are not theirs.
  if not private.is_tech_unit(old.unit_id) then
    if new.status not in (''proposal_drafting'', ''planning'', ''on_hold'', ''cancelled'') then
      raise exception using errcode = ''22023'',
        message = ''projects.status: a project comes to AI and Tech at proposal drafting or at planning, on hold or cancelled'';
    end if;
    if old.needs_approval and new.status = ''planning'' then
      raise exception using errcode = ''22023'', message = ''projects.status: its proposal was never approved, so it goes back to proposal drafting'';
    end if;
    if new.status = ''proposal_drafting'' then
      new.waiting_since := null;
      new.approval_asker_ids := null;
      new.approved_by := null;
      new.approved_at := null;
    end if;
    new.docs_complete := false;
    return new;
  end if;
  -- From here on: a project of AI and Tech, also one that leaves with this change.
');
  perform pg_temp.patch_tech_detour('private.tech_projects_track()'::regprocedure, '  if new.status in (''proposal_drafting'', ''awaiting_approval'') then
    new.needs_approval := coalesce(new.needs_approval, true);
  end if;
', '  if new.status in (''proposal_drafting'', ''awaiting_approval'')
     or (tg_op = ''UPDATE'' and old.status in (''proposal_drafting'', ''awaiting_approval'') and new.status in (''on_hold'', ''cancelled'')) then
    new.needs_approval := new.approved_at is null;
  end if;
');
end $$;

comment on function private.tech_projects_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on projects: code for all; for signed-in callers the name, the text, a reason for amber and red, the dates and the owner (every project), and for AI and Tech units the steps, the internal approval and docs_complete by the lead side, also with the change that takes a project out; one that comes in starts as a new one (docs/02 F8, F26).';
comment on function private.tech_projects_track() is
  'P4-T08 round 2 BEFORE INSERT OR UPDATE on projects, for every caller: the proposal''s version, whether it needs an approval (true while the proposal has none, also after an earlier one was dropped), who may not approve it (owners since it was asked for, askers and changers), and the wait starting again.';
comment on column public.projects.needs_approval is 'True while its proposal has no approval, also after an earlier one was dropped, and through a hold or a cancellation; false once approved; empty when it never had a proposal (AI and Tech) [filled by: sys]';
