-- P1-T14: tasks and projects, the database part. Status triggers (required reasons, the system's
-- timestamps, first pass), task_events, reviews of tasks, the status RPC, task keys and the recurring
-- templates job (docs/02 F8 and "Scheduled jobs"; docs/04 §3 and §4; spec tables tasks, task_events,
-- reviews, task_templates).
--
-- It runs after P1-T04 (02b, 03_rls_work), P1-T04m (03c), P1-T04p (02c), P1-T09 (07), P1-T13 (08, 09)
-- and sorts after P1-T04b's 05c (20261223120000) and 05d (20261223160000), which are not merged yet.
-- It changes none of them: two policies are altered in place (same name, same command), and new
-- functions and triggers are added.
--
-- =====================================================================================================
-- HOW THIS COMPOSES WITH THE COLUMN GUARDS (03c private.guard_tasks, and P1-T04b's replacement)
-- =====================================================================================================
-- Trigger order on public.tasks (BEFORE ROW triggers fire in name order):
--   _stamp_actor (05b)  ->  guard_tasks (03c / 05c)  ->  work_tasks_flow (this file)
-- and AFTER ROW: audit (05) and work_tasks_log (this file).
--
-- guard_tasks decides WHO may make a move and which columns each side may change: the assignee side's
-- moves, due_at (the assignee never moves it), assigned_by, assignee_id, the progress-only column list,
-- closed_at, reviewed_at, and on P1-T04b also approved_at and first_pass. Nothing here repeats those
-- refusals. work_tasks_flow then judges WHAT the move needs and writes what the database owns:
--   F1  required reasons (docs/02 F8), for signed-in callers (role authenticated, as guard_tasks), on
--       the move into the status, and on an insert straight into blocked or cancelled:
--         blocked            blocked_reason (not blank) and blocked_needed_from;
--         cancelled          cancelled_reason (not blank);
--         changes_requested  a note, passed by public.task_move (task_events.note and reviews.note).
--       Errors are 23514 with plain words ("Add a reason ...").
--   F2  acknowledged_at, started_at and submitted_at are the database's (spec @sys): written on the
--       move to acknowledged (first time), in_progress (first time) and submitted (every submission,
--       for review turnaround). For signed-in callers a value sent with that move is replaced by the
--       database's; any other change to them is refused (42501).
--       P1-T04b lets the assignee side change these columns as "progress fields"; this trigger runs
--       after it and keeps them the database's.
--   F3  approved_at and first_pass on the move to approved: approved_at = now(),
--       first_pass = no review decision before this one (OLD.reviewed_at is null; "Round 1 approved
--       means first pass", docs/02 F8). This is the same value P1-T04b's guard_tasks writes (N-2) from
--       the same input. For callers that are not signed in (definer code, the jobs, seeds and tests
--       run as the owner) a value they set explicitly is kept, and filled only when left unchanged;
--       the same holds for F2's timestamps. Hand edits of the two columns are refused by
--       guard_tasks (03c for the assignee side, P1-T04b for everyone); not here.
--       reviewed_at: written by guard_tasks for signed-in callers; here for every other caller too,
--       with the same rule (first move to approved or changes_requested while empty).
--   F4  approval and review decisions: the person deciding (approved or changes_requested) must not
--       have held the task as its assignee while it was being worked on: any status event to
--       acknowledged, in_progress, blocked or submitted made while they were the assignee (P1-T04b row:
--       "the task status transition RPC refuses approval by anyone who was the task's assignee in
--       task_events", the P1-T04 round 2 residual "reassign, then approve"). Someone who only held the
--       task before work started (a recurring task filed to the Team Lead, then handed on) still
--       decides. Signed-in callers only.
--   F5  tasks.key: 'KG-' || nextval(private.task_key_seq), skipping a key that already exists (the
--       seed's, an import's). Signed-in callers never choose a key: whatever they send is replaced
--       (round 2: QA D1, security M-3). Trusted code (seeds, imports, definer RPCs) keeps a key it
--       sends; a blank one is generated. No lock is held: the sequence hands out distinct numbers, and
--       no key a caller sends can stop generation. P1-T04b's guard_tasks freezes the key on update.
--
-- Round 2 (QA D1 to D8, security H-1, M-1 to M-3, L-1 to L-4; coordinator decisions):
--   H-1, M-1, D2  P1-T04b's guard_tasks (05c round 3) refuses every signed-in insert other than draft
--       or assigned, nulls the system times on insert, and refuses a hand-typed acknowledged_at,
--       started_at or submitted_at, even sent with the move; it stamps them on the move. This file
--       composes with it: task_move never sends a time, and F2 here keeps the same rule for callers
--       guard_tasks does not bind (definer code run by a signed-in person).
--   F6  docs/04 §3 "Tasks and projects": HR, Talent and Finance have no task access and the Founder
--       reads only, so none of them files a task (self-tasks included); 42501.
--   F7  L-3 / QA decision 1: approved and changes_requested are reached only from submitted or
--       under_review (signed-in callers).
--   F1  D4: reasons are trimmed of whitespace (spaces, tabs, newlines) and must not be empty; the
--       trimmed text is what is stored. D6: while a task is blocked (cancelled), blocked_reason and
--       blocked_needed_from (cancelled_reason) cannot be cleared.
--   F4  L-2 / QA decision 3 (accepted): someone who only held the task before work started may
--       review it. When the task has no work-step status event at all (seeded or imported past
--       assigned), every earlier assignee counts as having worked on it; and a person who changed the
--       evidence link (deliverable_url, read from audit_log) counts as having worked on it.
--   L-4 tasks.deliverable_url must start with http:// or https:// (check constraint, spec text).
--   M-2 / D3 task_events_insert: only kind 'note' or 'comment_link' (exact), from_value and to_value
--       empty, at within 5 minutes of now(). P1-T13's two rules that read task_events.to_value are
--       filtered on kind = 'status' in 20261223170100_06b_task_alert_rules.sql.
--   L-1 / D5  tasks.create_recurring: at most 50 items per template, one exception block per
--       template, keys from the sequence, no lock held; once-only by template, period and item (the
--       task id is derived from them), never by title.
--   projects.value: column grants on projects without value, plus the security_invoker view
--       public.projects_public (docs/04 §6 pattern). Readers and writers: see round 2b.
--
-- Round 2b (QA D9, security N-1, N-2, N-4; coordinator decisions):
--   F6  D9 option (a): every role sees and works on the tasks assigned to it, but only the roles
--       docs/04 §3 gives W file tasks (self-tasks included): the Business Head, DMH, Operations Head,
--       Account Managers, Team Leads and employees. The Founder, Head of Sales, Sales executive,
--       Sales Ops, HR, Talent, Finance and the Portal Admin get 42501 on insert. The Founder reads only
--       (round 2c, D13: F8 refuses its every change). F8: the other seven change a task only while they are its assignee
--       (the assignee-side moves; guard_tasks keeps them to the assignee side), 42501 otherwise.
--   N-1 a signed-in insert never chooses tasks.id or tasks.template_id (spec @sys): the id is a new
--       gen_random_uuid() and template_id is null, so nobody can squat a recurring occurrence's
--       once-only id (tasks.create_recurring derives it from template, date and item).
--   N-2 F4: the person who made the move to submitted does not approve the task (42501), so an
--       approver cannot submit on the assignee's behalf and then approve.
--   N-4 projects.value follows docs/04 §6 strictly: read and written only by the Founder, the Business
--       Head, Finance, the Head of Sales and the Account Manager of the project's brand
--       (private.can_hold_project_value). Team Leads, the DMH and the Operations Head see the project
--       without its value. private.work_projects_value refuses a value written by anyone else (42501).
--
-- Round 2c (QA D13, D15; coordinator decisions):
--   D13 the Founder is strictly read-only on tasks (docs/04 §3 "R", which wins over docs/02 F8): F8
--       refuses every signed-in change by the Founder (42501), with no assignee or assigner exemption,
--       and no signed-in caller files a task for the Founder or reassigns one to the Founder (22023).
--       Nor is the Founder a task's reviewer (coordinator, round 2c): naming the Founder reviewer on
--       insert or by a change gets the same 22023. (The recurring job sets no reviewer.)
--       tasks.create_recurring skips a template whose department lead is the Founder (counted with the
--       skipped templates), so the job never files one for the Founder either.
--   D15 notes follow changes: task_events_insert (a hand-written note or comment link) also refuses
--       the Founder, and the seven roles F8 limits to their own tasks on a task not assigned to them.
--       Thread remarks (P1-T10) are another path and keep their own rules.
--
-- work_tasks_log (AFTER UPDATE, definer; rows are written as the table owner, so the
-- task_events and reviews policies do not apply to it; _stamp_actor still records the signed-in caller):
--   L1  task_events, one row per changed field on UPDATE: kind status, assignee, due_at, priority,
--       reviewer (spec), from_value and to_value as text, actor_id = the caller, at = clock_timestamp()
--       so the rows of one statement keep their order (an assignee change is written before the status
--       change of the same statement). The note: blocked_reason on the move to blocked,
--       cancelled_reason on the move to cancelled, task_move's note on changes_requested, approved and
--       any other move it makes. Inserts write no event (the row's created_at and created_by are the
--       creation; seeds and fixtures stay as they are).
--   L2  reviews: each move to approved or changes_requested writes one review of the task (docs/02 F8
--       "each decision writes reviews"): round = earlier task reviews + 1, reviewer = the caller (or
--       the task's reviewer when no person is signed in), decision, note, the optional score from
--       task_move (1 to 5), submitted_at = the task's latest submission.
--
-- Policies (altered in place):
--   task_events_insert  a person who can update the task adds only kind 'note' or 'comment_link'
--                       (exactly), in their own name, with no from_value or to_value, dated now (round 2);
--                       status, assignee, due_at, priority and reviewer events come only from
--                       work_tasks_log, so history cannot be forged (and F4 reads only those).
--   reviews_insert      task reviews come only from the status move (L2); other record types unchanged.
--   reviews_update      task reviews are never edited through the API; other record types unchanged.
--
-- public.task_move(task, status, note, needed_from, score): invoker (RLS, guard_tasks and this file's
-- triggers all apply). Sets blocked_reason and blocked_needed_from on blocked, cancelled_reason on
-- cancelled, passes the note and score to the triggers in transaction-local settings, and clears them
-- after. A task the caller cannot change, or cannot see, or that does not exist, gives the same error.
--
-- tasks.create_recurring(today): the daily job (docs/02 "Scheduled jobs", 00:15 IST; the pg_cron entry
-- is P1-T12's: select cron.schedule('tasks-recurring', '45 18 * * *', $$select tasks.create_recurring()$$);).
-- For each active template with a department and an RRULE it understands, it files the next tasks
-- 7 days ahead: one task per item per occurrence. See section E.
--
-- Style kept from P1-T04 (02b R1 to R5): definer helpers, search_path = public, pg_temp; nobody but the
-- owner executes the trigger functions and the job; error messages carry fixed text only.

-- =====================================================================================================
-- A. Task keys (F5)
-- =====================================================================================================
create sequence if not exists private.task_key_seq as bigint minvalue 1001 start with 1001 no cycle;
comment on sequence private.task_key_seq is
  'P1-T14 round 2: task key numbers (KG-<n>); private.next_task_key() skips numbers whose key exists.';
revoke all on sequence private.task_key_seq from public, anon, authenticated;

create or replace function private.next_task_key() returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_key text;
begin
  loop
    v_key := 'KG-' || nextval('private.task_key_seq')::text;
    exit when not exists (select 1 from public.tasks t where t.key = v_key);
  end loop;
  return v_key;
end $$;
comment on function private.next_task_key() is
  'P1-T14: the next task key, KG-<n> from private.task_key_seq (from KG-1001), skipping keys that exist; no lock.';
revoke all on function private.next_task_key() from public, anon, authenticated;

-- A reason as stored: whitespace (spaces, tabs, newlines) trimmed at both ends; null when nothing is left.
create or replace function private.clean_reason(p_text text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select nullif(regexp_replace(coalesce(p_text, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
$$;
comment on function private.clean_reason(text) is
  'P1-T14 round 2 (QA D4): a reason trimmed of whitespace at both ends, or null when empty.';
revoke all on function private.clean_reason(text) from public, anon, authenticated;

-- =====================================================================================================
-- B. Was this person the task's assignee while it was worked on? (F4)
-- =====================================================================================================
-- The assignee at the time of each work-step status event is the to_value of the latest assignee event
-- at or before it; before the first assignee event it is that event's from_value; with no assignee
-- event at all it is the task's current assignee.
-- Round 2 (security L-2, QA decision 3; the coordinator accepted that someone who only held the task
-- before work started may review it):
--   * a task with no work-step status event at all (seeded, imported, or filed past assigned by trusted
--     code) has no history to tell who worked on it, so every earlier assignee (the from_value of an
--     assignee event) counts as having worked on it;
--   * a person who set or changed the evidence link (deliverable_url) counts as having worked on it,
--     whoever held the task then (audit_log: the person's insert or update rows on the task that
--     changed deliverable_url).
create or replace function private.worked_on_task(p_task_id uuid, p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_person is not null and (
    exists (
      select 1
      from public.task_events s
      join public.tasks t on t.id = s.task_id
      where s.task_id = p_task_id
        and s.kind = 'status'
        and s.to_value in ('acknowledged', 'in_progress', 'blocked', 'submitted')
        and coalesce(
              (select a.to_value from public.task_events a
               where a.task_id = p_task_id and a.kind = 'assignee' and a.at <= s.at
               order by a.at desc limit 1),
              (select a.from_value from public.task_events a
               where a.task_id = p_task_id and a.kind = 'assignee'
               order by a.at asc limit 1),
              t.assignee_id::text) = p_person::text)
    or (not exists (select 1 from public.task_events s
                    where s.task_id = p_task_id and s.kind = 'status'
                      and s.to_value in ('acknowledged', 'in_progress', 'blocked', 'submitted'))
        and exists (select 1 from public.task_events a
                    where a.task_id = p_task_id and a.kind = 'assignee' and a.from_value = p_person::text))
    or exists (
      select 1 from public.audit_log l
      where l.actor_id = p_person and l.table_name = 'tasks' and l.record_id = p_task_id
        and l.action in ('insert', 'update')
        and (l.after ->> 'deliverable_url') is distinct from (l.before ->> 'deliverable_url'))), false);
$$;
comment on function private.worked_on_task(uuid, uuid) is
  'P1-T14 (F4): true when the person was the task''s assignee at a work-step status event (acknowledged, in_progress, blocked, submitted) in task_events; or, on a task with no such event, an earlier assignee; or set or changed its deliverable_url (audit_log).';
revoke all on function private.worked_on_task(uuid, uuid) from public, anon, authenticated;

-- =====================================================================================================
-- C. The BEFORE trigger: required reasons, the system's timestamps, first pass, keys (F1 to F5)
-- =====================================================================================================
create or replace function private.work_tasks_flow() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  -- "Signed in" as the guards read it: the statement runs as authenticated (the Data API). Inside this
  -- definer function current_user is the owner, so the session's role setting is read instead (SET ROLE
  -- by PostgREST or a test; a security definer call does not change it).
  v_signed_in boolean := coalesce(current_setting('role', true), '') = 'authenticated';
  v_me uuid := public.current_person_id();
  v_note text := private.clean_reason(current_setting('kiganto.task_note', true));
  v_moved boolean;
begin
  -- F1 (round 2, QA D4): reasons are stored trimmed; whitespace alone is no reason.
  if tg_op = 'INSERT' or new.blocked_reason is distinct from old.blocked_reason then
    new.blocked_reason := private.clean_reason(new.blocked_reason);
  end if;
  if tg_op = 'INSERT' or new.cancelled_reason is distinct from old.cancelled_reason then
    new.cancelled_reason := private.clean_reason(new.cancelled_reason);
  end if;

  if tg_op = 'INSERT' then
    -- F6 (round 2b, QA D9 option (a); docs/04 §3 "Tasks and projects" W): only the Business Head, DMH,
    -- Operations Head, Account Managers, Team Leads and employees file tasks, for themselves or anyone.
    if v_signed_in and public.my_role() in ('founder', 'sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent',
                                            'finance', 'portal_admin') then
      raise exception using errcode = '42501',
        message = 'tasks: this role does not file tasks; the Business Head, DMH, Operations Head, Account Managers, Team Leads and employees do (docs/04 §3)';
    end if;
    -- D13 (round 2c): the Founder reads tasks only, so no task is filed for the Founder.
    if v_signed_in and exists (select 1 from public.people p
                               where p.id = new.assignee_id and p.role = 'founder') then
      raise exception using errcode = '22023',
        message = 'tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)';
    end if;
    if v_signed_in and exists (select 1 from public.people p
                               where p.id = new.reviewer_id and p.role = 'founder') then
      raise exception using errcode = '22023',
        message = 'tasks: the Founder reads tasks only, so no task is reviewed by the Founder (docs/04 §3)';
    end if;
    -- N-1 (round 2b): the id and the template are the system's (spec @sys). A sent id could squat the
    -- once-only id of a future recurring occurrence; a sent template_id would claim a template.
    if v_signed_in then
      new.id := gen_random_uuid();
      new.template_id := null;
    end if;
    -- F5: signed-in callers never choose the key (round 2, QA D1, security M-3).
    if v_signed_in or new.key is null or btrim(new.key) = '' then
      new.key := private.next_task_key();
    end if;
    -- F1 on insert: a task filed blocked or cancelled carries its reason too. (P1-T04b's guard_tasks
    -- files signed-in tasks only as draft or assigned; this covers definer code run by a person.)
    if v_signed_in and new.status = 'blocked'
       and (new.blocked_reason is null or new.blocked_needed_from is null) then
      raise exception using errcode = '23514',
        message = 'tasks: add a reason for blocking and the person who can unblock it (docs/02 F8)';
    end if;
    if v_signed_in and new.status = 'cancelled' and new.cancelled_reason is null then
      raise exception using errcode = '23514',
        message = 'tasks: add a reason for cancelling (docs/02 F8)';
    end if;
    return new;
  end if;

  v_moved := new.status is distinct from old.status;

  -- D13 (round 2c): the Founder changes no task, including one assigned to or filed by the Founder.
  if v_signed_in and public.my_role() = 'founder' then
    raise exception using errcode = '42501',
      message = 'tasks: the Founder reads tasks only (docs/04 §3)';
  end if;
  -- D13: nor is a task reassigned to the Founder.
  if v_signed_in and new.assignee_id is distinct from old.assignee_id
     and exists (select 1 from public.people p where p.id = new.assignee_id and p.role = 'founder') then
    raise exception using errcode = '22023',
      message = 'tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)';
  end if;
  if v_signed_in and new.reviewer_id is distinct from old.reviewer_id
     and exists (select 1 from public.people p where p.id = new.reviewer_id and p.role = 'founder') then
    raise exception using errcode = '22023',
      message = 'tasks: the Founder reads tasks only, so no task is reviewed by the Founder (docs/04 §3)';
  end if;
  -- F8 (round 2b, QA D9 option (a)): the roles that do not file tasks work only on their own: they change
  -- a task while they are its assignee, and no other (guard_tasks keeps the assignee to the assignee side).
  if v_signed_in and public.my_role() in ('sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent', 'finance',
                                          'portal_admin')
     and old.assignee_id is distinct from v_me then
    raise exception using errcode = '42501',
      message = 'tasks: this role changes only the tasks assigned to it (docs/04 §3)';
  end if;
  -- Signed-in callers only, as the guards: trusted code (migrations, seeds, the recurring job, definer
  -- RPCs, fixtures) is not held to the reasons, and a time it sets itself is kept; a time it leaves
  -- unchanged is still written on the move.

  -- F7 (round 2, security L-3, QA decision 1): a review decision follows a submission.
  if v_signed_in and v_moved and new.status in ('approved', 'changes_requested')
     and old.status not in ('submitted', 'under_review') then
    raise exception using errcode = '42501',
      message = 'tasks: a task is approved or sent back for changes only after it is submitted (docs/02 F8)';
  end if;

  -- F1: required reasons, on the move into the status and (round 2, QA D6) while the task stays in it:
  -- the reason and who can unblock it are not cleared from a blocked task, nor the reason from a
  -- cancelled one.
  if v_signed_in and new.status = 'blocked'
     and (v_moved or new.blocked_reason is distinct from old.blocked_reason
          or new.blocked_needed_from is distinct from old.blocked_needed_from)
     and (new.blocked_reason is null or new.blocked_needed_from is null) then
    raise exception using errcode = '23514',
      message = 'tasks: add a reason for blocking and the person who can unblock it (docs/02 F8)';
  end if;
  if v_signed_in and new.status = 'cancelled'
     and (v_moved or new.cancelled_reason is distinct from old.cancelled_reason)
     and new.cancelled_reason is null then
    raise exception using errcode = '23514',
      message = 'tasks: add a reason for cancelling (docs/02 F8)';
  end if;
  if v_signed_in and v_moved and new.status = 'changes_requested' and v_note is null then
    raise exception using errcode = '23514',
      message = 'tasks: add a note saying what to change (docs/02 F8)';
  end if;

  -- F4: the person deciding never worked on the task as its assignee.
  if v_signed_in and v_moved and new.status in ('approved', 'changes_requested')
     and private.worked_on_task(old.id, v_me) then
    raise exception using errcode = '42501',
      message = 'tasks: someone who worked on the task as its assignee does not decide its review (docs/02 F8)';
  end if;
  -- N-2 (round 2b): nor does the person who submitted it approve it (an approver who submits on the
  -- assignee's behalf). The status events come only from work_tasks_log, with the caller as actor.
  if v_signed_in and v_moved and new.status = 'approved'
     and exists (select 1 from public.task_events e
                 where e.task_id = old.id and e.kind = 'status' and e.to_value = 'submitted'
                   and e.actor_id = v_me) then
    raise exception using errcode = '42501',
      message = 'tasks: the person who submitted the task does not approve it (docs/02 F8)';
  end if;

  -- F2: the work-step times are the database's. P1-T04b's guard_tasks (which fires first for the Data
  -- API) refuses a hand-typed value, with the move or without it, and stamps the move; here the same
  -- times are written for every caller, and a signed-in caller that guard_tasks does not bind (definer
  -- code) may not change them other than by the move either.
  if v_signed_in
     and ((new.acknowledged_at is distinct from old.acknowledged_at
           and not (v_moved and new.status = 'acknowledged' and old.acknowledged_at is null))
          or (new.started_at is distinct from old.started_at
              and not (v_moved and new.status = 'in_progress' and old.started_at is null))
          or (new.submitted_at is distinct from old.submitted_at
              and not (v_moved and new.status = 'submitted'))) then
    raise exception using errcode = '42501',
      message = 'tasks: acknowledged_at, started_at and submitted_at are set by the database on the status move';
  end if;
  if v_moved and new.status = 'acknowledged' and old.acknowledged_at is null
     and (v_signed_in or new.acknowledged_at is not distinct from old.acknowledged_at) then
    new.acknowledged_at := now();
  end if;
  if v_moved and new.status = 'in_progress' and old.started_at is null
     and (v_signed_in or new.started_at is not distinct from old.started_at) then
    new.started_at := now();
  end if;
  if v_moved and new.status = 'submitted'
     and (v_signed_in or new.submitted_at is not distinct from old.submitted_at) then
    new.submitted_at := now();
  end if;

  -- F3: the outcome of the review.
  if v_moved and new.status = 'approved' then
    if v_signed_in or new.approved_at is not distinct from old.approved_at then
      new.approved_at := now();
    end if;
    if v_signed_in or new.first_pass is not distinct from old.first_pass then
      new.first_pass := old.reviewed_at is null;
    end if;
  end if;
  if v_moved and new.status in ('approved', 'changes_requested') and old.reviewed_at is null
     and (v_signed_in or new.reviewed_at is not distinct from old.reviewed_at) then
    new.reviewed_at := now();
  end if;
  return new;
end $$;
comment on function private.work_tasks_flow() is
  'P1-T14 BEFORE INSERT OR UPDATE on tasks, after guard_tasks: required reasons (blocked, cancelled, changes requested; trimmed, not cleared while blocked or cancelled), decisions only after submission, tasks filed only by the docs/04 §3 writers (others change only tasks assigned to them), no sent id or template_id, acknowledged_at, started_at, submitted_at written on the move, approved_at and first_pass on approval, reviewed_at at the first decision, no review decision by someone who worked on the task, no approval by the person who submitted it, task keys from the sequence.';
revoke all on function private.work_tasks_flow() from public, anon, authenticated;

create trigger work_tasks_flow before insert or update on public.tasks
  for each row execute function private.work_tasks_flow();

-- =====================================================================================================
-- D. The AFTER trigger: task_events and reviews (L1, L2)
-- =====================================================================================================
create or replace function private.work_tasks_log() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_note text := private.clean_reason(current_setting('kiganto.task_note', true));
  v_score_text text := nullif(btrim(coalesce(current_setting('kiganto.task_score', true), '')), '');
  v_score int;
  v_reviewer uuid;
  v_round int;
begin
  if tg_op <> 'UPDATE' then
    return null;
  end if;
  if v_score_text ~ '^[1-5]$' then
    v_score := v_score_text::int;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at)
    values (new.id, v_me, 'assignee', old.assignee_id::text, new.assignee_id::text, clock_timestamp());
  end if;
  if new.reviewer_id is distinct from old.reviewer_id then
    insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at)
    values (new.id, v_me, 'reviewer', old.reviewer_id::text, new.reviewer_id::text, clock_timestamp());
  end if;
  if new.due_at is distinct from old.due_at then
    insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at)
    values (new.id, v_me, 'due_at', old.due_at::text, new.due_at::text, clock_timestamp());
  end if;
  if new.priority is distinct from old.priority then
    insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at)
    values (new.id, v_me, 'priority', old.priority::text, new.priority::text, clock_timestamp());
  end if;
  if new.status is distinct from old.status then
    insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at, note)
    values (new.id, v_me, 'status', old.status::text, new.status::text, clock_timestamp(),
            case new.status
              when 'blocked' then coalesce(new.blocked_reason, v_note)
              when 'cancelled' then coalesce(new.cancelled_reason, v_note)
              else v_note
            end);
    if new.status in ('approved', 'changes_requested') then
      v_reviewer := coalesce(v_me, new.reviewer_id);
      if v_reviewer is not null then
        select count(*)::int + 1 into v_round
        from public.reviews r where r.record_type = 'task' and r.record_id = new.id;
        insert into public.reviews (record_type, record_id, round, reviewer_id, decision, score, note,
                                    decided_at, submitted_at)
        values ('task', new.id, v_round, v_reviewer, new.status::text::public.review_decision, v_score,
                v_note, now(), new.submitted_at);
      end if;
    end if;
  end if;
  return null;
end $$;
comment on function private.work_tasks_log() is
  'P1-T14 AFTER UPDATE on tasks: one task_events row per changed status, assignee, reviewer, due_at, priority (with the reason as note), and one reviews row per review decision (approved, changes_requested).';
revoke all on function private.work_tasks_log() from public, anon, authenticated;

create trigger work_tasks_log after update on public.tasks
  for each row execute function private.work_tasks_log();

-- =====================================================================================================
-- E. Policies: history and task reviews come only from the triggers
-- =====================================================================================================
-- Round 2 (QA D3, security M-2): a hand-written event is a note or a comment link, compared exactly
-- (so 'Status' or 'status ' is refused), carries no from_value or to_value (rules and the history read
-- those only from the trigger's events), and is dated now (within 5 minutes; never backdated or ahead).
alter policy task_events_insert on public.task_events
  with check (actor_id = (select public.current_person_id())
              and kind in ('note', 'comment_link')
              and from_value is null and to_value is null
              and at between now() - interval '5 minutes' and now() + interval '5 minutes'
              and (select public.can_edit_task(task_id))
              -- D15 (round 2c): whoever may not change the task adds no note to it either (F8, D13).
              and (select public.my_role()) is distinct from 'founder'
              and ((select public.my_role()) not in ('sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent',
                                                     'finance', 'portal_admin')
                   or exists (select 1 from public.tasks t
                              where t.id = task_id
                                and t.assignee_id = (select public.current_person_id()))));

alter policy reviews_insert on public.reviews
  with check (
    record_type <> 'task'
    and reviewer_id = (select public.current_person_id())
    and (select public.can_review(record_type, record_id))
    and (select public.can_see_record(record_type, record_id)));

alter policy reviews_update on public.reviews
  using (record_type <> 'task' and reviewer_id = (select public.current_person_id()))
  with check (
    record_type <> 'task'
    and reviewer_id = (select public.current_person_id())
    and (select public.can_review(record_type, record_id))
    and (select public.can_see_record(record_type, record_id)));

-- =====================================================================================================
-- F. public.task_move: the status RPC the pages use
-- =====================================================================================================
create or replace function public.task_move(p_task_id uuid, p_status public.task_status,
                                            p_note text default null, p_needed_from uuid default null,
                                            p_score int default null)
  returns table (id uuid, key text, status public.task_status)
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  -- The same trimming as private.clean_reason (QA D4: tabs and newlines are whitespace too).
  v_note text := nullif(regexp_replace(coalesce(p_note, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_rows int;
begin
  if p_score is not null and p_score not between 1 and 5 then
    raise exception using errcode = '22023', message = 'task_move: the score is 1 to 5';
  end if;
  if v_note is not null and length(v_note) > 2000 then
    raise exception using errcode = '22023', message = 'task_move: the note is at most 2000 characters';
  end if;
  perform set_config('kiganto.task_note', coalesce(v_note, ''), true);
  perform set_config('kiganto.task_score', coalesce(p_score::text, ''), true);
  return query
  update public.tasks t
     set status = p_status,
         blocked_reason = case when p_status = 'blocked' then v_note else t.blocked_reason end,
         blocked_needed_from = case when p_status = 'blocked' then p_needed_from else t.blocked_needed_from end,
         cancelled_reason = case when p_status = 'cancelled' then v_note else t.cancelled_reason end
   where t.id = p_task_id
     and t.status is distinct from p_status
  returning t.id, t.key, t.status;
  get diagnostics v_rows = row_count;
  perform set_config('kiganto.task_note', '', true);
  perform set_config('kiganto.task_score', '', true);
  if v_rows = 0 then
    raise exception using errcode = '42501',
      message = 'task_move: no task you can move to that status';
  end if;
end $$;
comment on function public.task_move(uuid, public.task_status, text, uuid, int) is
  'P1-T14: move a task to a status as the signed-in person (RLS, guard_tasks and work_tasks_flow apply), with the reason or review note, who can unblock it, and an optional 1-5 score.';
revoke all on function public.task_move(uuid, public.task_status, text, uuid, int) from public, anon;
grant execute on function public.task_move(uuid, public.task_status, text, uuid, int) to authenticated;

-- =====================================================================================================
-- G. The recurring templates job: tasks.create_recurring()
-- =====================================================================================================
-- RRULE subset (anything else is skipped and counted in the job's notice, never guessed):
--   FREQ=DAILY                          every working day of the assignee;
--   FREQ=WEEKLY;BYDAY=MO[,TU...]        those weekdays;
--   FREQ=MONTHLY;BYMONTHDAY=n[,m...]    those days of the month, 1 to 31 (a day the month does not
--                                       have is skipped), or -1 for the last day;
--   INTERVAL=1 is accepted; any other INTERVAL, COUNT, UNTIL or BYSETPOS makes the rule unsupported.
-- Window: occurrences on p_today .. p_today + 7 (IST dates). For each occurrence D (the period) and
-- each item {title, effort, offset_days, reviewer_role}, the first 50 items of a template only (round 2,
-- security L-1: a template with more is cut to 50 and counted in the notice):
--   due day   work.add_working_days(D, offset_days, assignee) (G-09: the SQL helpers, holidays and the
--             person's working days), moved to the assignee's next working day when it is not one;
--             due_at = work.working_day_end(due day);
--   who       assignee and assigned_by: the department's Team Lead (departments.lead_person_id), who
--             hands it on (TODO(Q-xx): templates have no assignee column; docs/02 F8 names none);
--             reviewer: none (reviewer_role is kept in the template for the Team Lead's choice when
--             handing on; the lead cannot review their own task, can_be_task_reviewer);
--   row       status assigned, priority normal, effort from the item (default s), source recurring,
--             source_ref and template_id the template, brand none, unit the department's, key from
--             the sequence (private.next_task_key, no lock held);
--   once      (round 2, QA D5) the task's id is derived from the template, the period D and the item's
--             position: md5('tasks.create_recurring:' || template || ':' || D || ':' || n)::uuid. A task
--             already filed for that template, period and item is never filed again, whatever its
--             title or due date became since; a second run, or a run on the next day, files nothing
--             twice, and two runs at once meet on the primary key.
--   errors    (round 2, security L-1) each template runs in its own exception block: a template that
--             fails is undone alone and counted in the notice; the others are filed.
-- Runs as its owner (pg_cron); nobody signed in may call it. Returns the number of tasks filed.
create schema if not exists tasks;
revoke all on schema tasks from public;

create or replace function tasks.create_recurring(p_today date default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone work.time_zone())::date);
  r record;
  it record;
  v_parts text[];
  v_freq text;
  v_byday int[];
  v_bymonthday int[];
  v_ok boolean;
  v_lead uuid;
  v_unit uuid;
  d date;
  v_due date;
  v_id uuid;
  v_rows int;
  v_effort public.effort;
  v_filed int := 0;
  v_template_filed int;
  v_skipped int := 0;
  v_cut int := 0;
  v_failed int := 0;
  kv text;
  k text;
  v text;
begin
  for r in
    select t.id, t.name, t.department_id, t.items, upper(btrim(t.recurrence)) as rule
    from public.task_templates t
    where t.active is not false and t.department_id is not null
      and nullif(btrim(coalesce(t.recurrence, '')), '') is not null
      and jsonb_typeof(t.items) = 'array'
    order by t.id
  loop
    v_template_filed := 0;
    begin
      v_freq := null; v_byday := null; v_bymonthday := null; v_ok := true;
      v_parts := string_to_array(regexp_replace(r.rule, '^RRULE:', ''), ';');
      foreach kv in array v_parts loop
        continue when btrim(kv) = '';
        k := split_part(kv, '=', 1);
        v := split_part(kv, '=', 2);
        if k = 'FREQ' and v in ('DAILY', 'WEEKLY', 'MONTHLY') then
          v_freq := v;
        elsif k = 'INTERVAL' and v = '1' then
          null;
        elsif k = 'BYDAY' and v ~ '^(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*$' then
          select array_agg(array_position(array['MO','TU','WE','TH','FR','SA','SU'], x))
            into v_byday from unnest(string_to_array(v, ',')) x;
        elsif k = 'BYMONTHDAY' and v ~ '^(-1|[1-9]|[12][0-9]|3[01])(,(-1|[1-9]|[12][0-9]|3[01]))*$' then
          select array_agg(x::int) into v_bymonthday from unnest(string_to_array(v, ',')) x;
        else
          v_ok := false;
        end if;
      end loop;
      if not v_ok or v_freq is null
         or (v_freq = 'WEEKLY' and v_byday is null)
         or (v_freq = 'MONTHLY' and v_bymonthday is null)
         or (v_freq = 'DAILY' and (v_byday is not null or v_bymonthday is not null)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      select dp.lead_person_id, dp.unit_id into v_lead, v_unit
      from public.departments dp where dp.id = r.department_id;
      -- D13 (round 2c): a department the Founder leads gets no recurring task (the Founder reads only).
      if v_lead is null or not auth_hooks.person_has_access(v_lead)
         or exists (select 1 from public.people p where p.id = v_lead and p.role = 'founder') then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if jsonb_array_length(r.items) > 50 then
        v_cut := v_cut + 1;
      end if;

      for d in select g::date from generate_series(v_today, v_today + 7, interval '1 day') g loop
        continue when v_freq = 'DAILY' and not work.is_working_day(d, v_lead);
        continue when v_freq = 'WEEKLY' and not (extract(isodow from d)::int = any (v_byday));
        continue when v_freq = 'MONTHLY'
          and not (extract(day from d)::int = any (v_bymonthday)
                   or (-1 = any (v_bymonthday) and (d + 1) = date_trunc('month', d + 1)::date));
        for it in
          select e.value as item, e.ordinality as n
          from jsonb_array_elements(r.items) with ordinality e
          where e.ordinality <= 50
            and jsonb_typeof(e.value) = 'object'
            and nullif(btrim(coalesce(e.value ->> 'title', '')), '') is not null
        loop
          v_id := md5('tasks.create_recurring:' || r.id::text || ':' || d::text || ':' || it.n::text)::uuid;
          continue when exists (select 1 from public.tasks t where t.id = v_id);
          v_due := work.add_working_days(d, greatest(coalesce(
                     case when (it.item ->> 'offset_days') ~ '^[0-9]{1,3}$' then (it.item ->> 'offset_days')::int end,
                     0), 0), v_lead);
          if not work.is_working_day(v_due, v_lead) then
            v_due := work.add_working_days(v_due, 1, v_lead);
          end if;
          v_effort := case when (it.item ->> 'effort') in ('xs', 's', 'm', 'l', 'xl')
                           then (it.item ->> 'effort')::public.effort else 's' end;
          insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, priority,
                                    effort, status, due_at, source, source_ref, template_id)
          values (v_id, null, btrim(it.item ->> 'title'), r.department_id, v_unit, v_lead, v_lead, 'normal',
                  v_effort, 'assigned', work.working_day_end(v_due), 'recurring', r.id, r.id)
          on conflict (id) do nothing;
          get diagnostics v_rows = row_count;
          v_template_filed := v_template_filed + v_rows;
        end loop;
      end loop;
      v_filed := v_filed + v_template_filed;
    exception when others then
      v_failed := v_failed + 1;
      raise notice 'tasks.create_recurring: template % failed (%), nothing filed for it', r.id, sqlstate;
    end;
  end loop;
  if v_skipped > 0 then
    raise notice 'tasks.create_recurring: % template(s) skipped (unsupported RRULE or no Team Lead)', v_skipped;
  end if;
  if v_cut > 0 then
    raise notice 'tasks.create_recurring: % template(s) have more than 50 items; only the first 50 were filed', v_cut;
  end if;
  if v_failed > 0 then
    raise notice 'tasks.create_recurring: % template(s) failed and were skipped', v_failed;
  end if;
  return v_filed;
end $$;
comment on function tasks.create_recurring(date) is
  'P1-T14: the daily recurring-work job (00:15 IST, pg_cron entry P1-T12''s): files each active template''s tasks for occurrences in the next 7 days (RRULE DAILY, WEEKLY;BYDAY, MONTHLY;BYMONTHDAY), due by working days (work.*), to the department''s Team Lead, once per template, period and item (the task id), at most 50 items per template, each template in its own exception block.';
revoke all on function tasks.create_recurring(date) from public, anon, authenticated;

-- =====================================================================================================
-- H. Round 2: the evidence link is a web address (security L-4, QA O9)
-- =====================================================================================================
-- spec/spec.py tasks.deliverable_url: "Evidence link (http or https address only)". The comment is the
-- spec's generated text (spec/schema.sql). Every caller, trusted code included.
alter table public.tasks add constraint tasks_deliverable_url_http
  check (deliverable_url is null or deliverable_url ~* '^https?://');
comment on column public.tasks.deliverable_url is 'Evidence link (http or https address only) [filled by: emp]';

-- =====================================================================================================
-- I. Round 2 and 2b: projects.value for the Founder, BH, Finance, Head of Sales and the brand's AM
-- =====================================================================================================
-- The docs/04 §6 pattern (02_rls_helpers, 04_views): no table-level SELECT on projects for
-- authenticated, a column grant of every column but value, and a security_invoker view whose value
-- comes from a definer accessor. Who reads value (round 2b, coordinator decision, docs/04 §6 "fees"):
-- the Founder, the Business Head, Finance, the Head of Sales, and the Account Manager of the project's
-- brand, on a project they can see (projects_select, can_see_project). Delivery (Team Leads, the DMH,
-- the Operations Head, employees) and everyone else read the project without its value; the same set
-- writes it (private.work_projects_value). INSERT and UPDATE stay table-level
-- (rows are decided by projects_insert and projects_update); a write that returns rows returns only
-- granted columns. A column added to projects later stays hidden until a migration grants it, and
-- rls/01_grants pins the list.
revoke select on public.projects from authenticated;
grant select (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status, health, health_reason,
              start_on, target_end_on, next_milestone_id, approver_id, waiting_since, docs_complete,
              description, created_at, created_by, updated_at, updated_by)
  on public.projects to authenticated;

-- Who holds a project's value (reads and writes it): by role, or as the AM of the project's brand.
create or replace function private.can_hold_project_value(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('founder', 'business_head', 'finance', 'sales_head'), false)
      or (p_brand_id is not null
          and exists (select 1 from public.brands b
                      where b.id = p_brand_id and b.account_manager_id = public.current_person_id()));
$$;
comment on function private.can_hold_project_value(uuid) is
  'P1-T14 round 2b (docs/04 §6): the signed-in person reads and writes projects.value: the Founder, Business Head, Finance, Head of Sales, or the Account Manager of the brand.';
revoke all on function private.can_hold_project_value(uuid) from public, anon, authenticated;

create or replace function private.projects_hidden(p_id uuid)
  returns table (value bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  -- One row for every project the caller can see (as the other *_hidden accessors: a row means "you read
  -- this record", rls/24 parity), with the value only for its holders.
  select case when private.can_hold_project_value(p.brand_id) then p.value end
  from public.projects p
  where p.id = p_id
    and public.can_see_project(p.id);                             -- row: projects_select
$$;
comment on function private.projects_hidden(uuid) is
  'P1-T14 round 2b: a row for a project the caller can see; its value only for the Founder, Business Head, Finance, Head of Sales and the brand''s Account Manager (null for everyone else).';
revoke all on function private.projects_hidden(uuid) from public, anon;
grant execute on function private.projects_hidden(uuid) to authenticated, service_role;

create view public.projects_public with (security_invoker = true) as
select p.id, p.code, p.brand_id, p.unit_id, p.department_id, p.name, p.kind, p.owner_id, p.status, p.health,
       p.health_reason, p.start_on, p.target_end_on, p.next_milestone_id, h.value, p.approver_id,
       p.waiting_since, p.docs_complete, p.description, p.created_at, p.created_by, p.updated_at, p.updated_by
from public.projects p
left join lateral private.projects_hidden(p.id) h on true;
comment on view public.projects_public is
  'projects with value for the Founder, Business Head, Finance, Head of Sales and the brand''s Account Manager (docs/04 §6). P1-T14 round 2b.';
revoke all on public.projects_public from public, anon, authenticated;
grant select on public.projects_public to authenticated;

-- N-4 (round 2b): nobody writes a value they cannot read. Signed-in callers only (imports, seeds and
-- definer code are trusted). On update the caller must hold the value of the project as it was and as
-- it will be (so a brand move cannot carry a value past its readers).
create or replace function private.work_projects_value() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.value is not null and not private.can_hold_project_value(new.brand_id) then
      raise exception using errcode = '42501',
        message = 'projects: the value is set by the Founder, Business Head, Finance, Head of Sales or the brand''s Account Manager (docs/04 §6)';
    end if;
  elsif new.value is distinct from old.value
        and not (private.can_hold_project_value(old.brand_id) and private.can_hold_project_value(new.brand_id)) then
    raise exception using errcode = '42501',
      message = 'projects: the value is set by the Founder, Business Head, Finance, Head of Sales or the brand''s Account Manager (docs/04 §6)';
  end if;
  return new;
end $$;
comment on function private.work_projects_value() is
  'P1-T14 round 2b BEFORE INSERT OR UPDATE on projects: only the readers of projects.value write it (docs/04 §6; security N-4).';
revoke all on function private.work_projects_value() from public, anon, authenticated;
-- Named work_*, as this file's other triggers: the guard_* triggers are P1-T04b's list (rls/27 pins it).
create trigger work_projects_value before insert or update on public.projects
  for each row execute function private.work_projects_value();

-- spec/spec.py projects.value @sales_head/am/bh/founder/finance (round 2b); the comment is the spec's
-- generated text (spec/schema.sql).
comment on column public.projects.value is 'Project value (paise) [filled by: sales_head, am, bh, founder, finance]';
