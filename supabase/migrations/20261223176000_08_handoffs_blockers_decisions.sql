-- P1-T16: handoffs, blockers and decisions (docs/02 F9, F22; docs/03 §3 "Turning a remark into work").
--
--   Section A  public.promote_thread(): a message of a remark becomes a task or a decision.
--   Section B  blockers.resolved_at is the database's (spec @sys).
--   Section C  Grants.
--   Section D  handoffs.decline_reason (round 2, QA D4): a decline says why (docs/02 F9 step 2).
--
-- It sorts after P1-T14's 06_triggers_work (20261223170000) and after P1-T04b's 05c (20261223120000) and
-- 05d (20261223160000). It changes no policy and no function of theirs; it adds four functions, two
-- triggers, and one column with its check (handoffs.decline_reason, spec first, G-03).
--
-- =====================================================================================================
-- HOW PROMOTE COMPOSES WITH THE TASK AND DECISION RULES (P1-T14, P1-T04b)
-- =====================================================================================================
-- public.promote_thread is SECURITY INVOKER. The new task or decision is inserted AS THE CALLER, through
-- the Data API's role, so every rule on those tables applies as it does to a hand-filed record, whatever
-- shape those rules have when they land:
--   tasks      tasks_insert (can_write_task, can_write_task_columns), guard_tasks (03c today; P1-T04b's
--              05c: draft or assigned only, no system times, source 'manual'), P1-T14's work_tasks_flow
--              (the key: none is sent, so the database gives one) and work_tasks_log;
--   decisions  decisions_insert (can_raise_decision; P1-T04b: open only below the Founder and the BH),
--              guard_columns and guard_decisions (P1-T04b: decided_at is the database's, the decider is a
--              Founder or a Business Head).
-- Nothing here repeats those checks. The task is filed 'assigned' with no key, the decision 'open' with
-- no decision and no decided_at.
--
-- What a signed-in caller may not write (spec @sys, and P1-T04b refuses it on insert): tasks.source and
-- tasks.source_ref, and the remark's system line. Those are written by two private SECURITY DEFINER
-- steps that promote_thread calls before and after the insert. Each checks its own rule; neither inserts
-- the record:
--   private.promote_open(message, kind, ...)   who and what: a signed-in person who reads the message
--       (can_see_message), a person's message that is still there, a remark that is not cancelled, and
--       for a decision a remark of type decision (docs/02 F22, docs/03 §3); the decider, if named, is a
--       Founder or a Business Head (the RPC picks a default otherwise). Takes a transaction lock on
--       (message, kind) and returns the record already made from it, if any (idempotent), or the
--       defaults copied from the remark (docs/03 §3: "copies the owner and due date").
--   private.promote_close(message, kind, record)   only for a record the caller filed in this very
--       transaction (created_by = me, created_at = now()), not linked yet: the leak check, then the link.
--       LEAK CHECK. The new record would carry the message's text (title, description or context). So
--       everyone who can read the new record must already read the remark: the record's readers
--       (task: threads.record_readers('task', id), each person evaluated as themself on the uncommitted
--       row; decision: the Founder and Business Head people, plus the caller, per can_see_decision_row)
--       must all be among the remark's readers (threads.record_readers on the remark's record or page,
--       the same answer as can_see_thread_record). Otherwise 42501 and the whole call is undone, so
--       nothing was written. Everyone with access counts, signed in or not (round 2, security M-1):
--       record_readers evaluates people who have a login, so inside a block that is always rolled back
--       each person with access and no login gets a stand-in people.auth_user_id (a random id, no auth
--       user, nothing else changed), both lists are taken, and the rollback removes the stand-ins.
--       LINK. A task gets source = 'remark' and source_ref = the remark's id (docs/03 §3); a decision has
--       no such column (spec), so its context ends with a link to the remark. The remark gets a system
--       line (kind 'system', system_event 'promoted_task' or 'promoted_decision', author = the caller)
--       whose attachments hold the link [{name, url, record_type, record_id, message_id}]. That line is
--       also the idempotency record: one per (message, kind), found by private.promote_open.
-- promote_close is reached only inside promote_thread: schema private is not exposed by the Data API,
-- and a record filed in an earlier transaction (a separate API call) is refused.
--
-- Idempotency and races: promote_open takes pg_advisory_xact_lock on (message, kind). A second call for
-- the same pair waits for the first to commit, then reads its system line (a fresh snapshot per
-- statement, READ COMMITTED) and returns the same record with created = false.
--
-- Style kept from P1-T04 and P1-T09: definer functions pin search_path = public, pg_temp and qualify every
-- name; EXECUTE is revoked from PUBLIC and anon; error messages carry fixed text only (no record content).

-- =====================================================================================================
-- A. Promote
-- =====================================================================================================

-- A.1 The opening step (definer): checks, the lock, an earlier promotion, the defaults.
create or replace function private.promote_open(p_message_id uuid, p_kind text, p_decider_id uuid)
  returns table (thread_id uuid, record_type text, record_id uuid, page_key text, anchor text, label text,
                 brand_id uuid, department_id uuid, project_id uuid, owner_id uuid, due_at timestamptz,
                 priority public.priority, body text, link_path text, decider_id uuid, existing_id uuid,
                 existing_key text)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  me uuid := public.current_person_id();
  m public.thread_messages;
  t public.threads;
  f record;
  v_existing jsonb;
  v_decider uuid := p_decider_id;
begin
  if me is null then
    raise exception using errcode = '42501', message = 'promote: sign in first';
  end if;
  if p_kind is null or p_kind not in ('task', 'decision') then
    raise exception using errcode = '22023', message = 'promote: a message becomes a task or a decision';
  end if;
  select * into m from public.thread_messages x where x.id = p_message_id;
  -- Missing and hidden give the same answer.
  if not found or not public.can_see_message(p_message_id) then
    raise exception using errcode = '42501', message = 'promote: this message is not one you can read';
  end if;
  if m.kind <> 'message' or m.removed_at is not null then
    raise exception using errcode = '42501', message = 'promote: only a message that is still there becomes work';
  end if;
  select * into t from public.threads x where x.id = m.thread_id;
  if t.status = 'cancelled' then
    raise exception using errcode = '42501', message = 'promote: this remark was cancelled';
  end if;
  if p_kind = 'decision' and t.type <> 'decision' then
    raise exception using errcode = '42501',
      message = 'promote: only a decision remark becomes a decision (docs/02 F22)';
  end if;
  if p_kind = 'decision' then
    if v_decider is null then
      -- The Business Head by default, else the Founder (spec decisions.decider_id: Founder or Business Head).
      select p.id into v_decider from public.people p
      where p.role in ('business_head', 'founder') and p.employment_status = 'active'
      order by (p.role = 'business_head') desc, p.created_at, p.id limit 1;
    elsif not exists (select 1 from public.people p
                      where p.id = v_decider and p.role in ('founder', 'business_head')) then
      raise exception using errcode = '42501',
        message = 'promote: the decider is the Founder or the Business Head (docs/02 F22)';
    end if;
  end if;

  -- One promotion per (message, kind): wait for a concurrent one, then read what it made.
  perform pg_advisory_xact_lock(hashtextextended('promote_thread:' || p_message_id::text || ':' || p_kind, 0));
  select e.value into v_existing
  from public.thread_messages s, jsonb_array_elements(coalesce(s.attachments, '[]'::jsonb)) e
  where s.thread_id = t.id and s.kind = 'system' and s.system_event = 'promoted_' || p_kind
    and e.value ->> 'message_id' = p_message_id::text
  order by s.created_at limit 1;

  select * into f from threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor);
  return query select
    t.id, t.record_type, t.record_id, t.page_key, t.anchor, t.record_label,
    t.brand_id,
    coalesce(case when t.record_type = 'task' then (select x.department_id from public.tasks x where x.id = t.record_id) end,
             t.department_id),
    case when t.record_type = 'project' then t.record_id
         when t.record_type = 'task' then (select x.project_id from public.tasks x where x.id = t.record_id) end,
    coalesce(t.assignee_id, m.author_id),
    coalesce(t.due_at,
             work.working_day_end(work.add_working_days(work.local_date(now()), 2, coalesce(t.assignee_id, m.author_id)))),
    coalesce(t.priority, 'normal'::public.priority),
    m.body,
    coalesce(f.o_link_path, '/inbox') || '?thread=' || t.id::text,
    v_decider,
    nullif(v_existing ->> 'record_id', '')::uuid,
    v_existing ->> 'name';
end $$;
comment on function private.promote_open(uuid, text, uuid) is
  'P1-T16: promote step 1 (definer): a signed-in reader of a person''s message on a remark that is not cancelled (a decision remark for a decision; a Founder or BH decider); locks (message, kind); the record already made from it, else the defaults copied from the remark.';

-- A.2 The closing step (definer): the leak check, then the link and the system line.
create or replace function private.promote_close(p_message_id uuid, p_kind text, p_record_id uuid)
  returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  m public.thread_messages;
  t public.threads;
  v_key text;
  v_url text;
  v_name text;
  v_thread_readers uuid[];
  v_record_readers uuid[];
begin
  select * into m from public.thread_messages x where x.id = p_message_id;
  if me is null or not found or not public.can_see_message(p_message_id) or m.kind <> 'message'
     or m.removed_at is not null or p_kind is null or p_kind not in ('task', 'decision') then
    raise exception using errcode = '42501', message = 'promote: this message is not one you can read';
  end if;
  select * into t from public.threads x where x.id = m.thread_id;

  -- Only the record the caller has just filed, in this transaction, and not linked yet.
  if p_kind = 'task' then
    select x.key into v_key from public.tasks x
    where x.id = p_record_id and x.created_by = me and x.created_at = now()
      and x.source = 'manual' and x.source_ref is null;
  else
    select 'decision' into v_key from public.decisions x
    where x.id = p_record_id and x.created_by = me and x.created_at = now() and x.owner_id = me;
  end if;
  if v_key is null then
    raise exception using errcode = '42501', message = 'promote: only a record filed by this promotion is linked';
  end if;

  -- Leak check: whoever can read the new record already reads the remark. Everyone with access is
  -- evaluated, including people who have never signed in (security M-1): they get a stand-in login id
  -- for the length of a block that always ends in a rollback (only the two lists survive it).
  begin
    update public.people x set auth_user_id = gen_random_uuid()
    where x.auth_user_id is null and auth_hooks.person_has_access(x.id);
    v_thread_readers := threads.record_readers(t.record_type, t.record_id, t.page_key);
    if p_kind = 'task' then
      v_record_readers := threads.record_readers('task', p_record_id, null);
    else
      select coalesce(array_agg(p.id), '{}') || array[me] into v_record_readers
      from public.people p
      where p.role in ('founder', 'business_head') and auth_hooks.person_has_access(p.id);
    end if;
    raise exception using errcode = 'P0001', message = 'promote: undo the stand-in logins';
  exception when raise_exception then
    if sqlerrm is distinct from 'promote: undo the stand-in logins' then
      raise;
    end if;
  end;
  if v_thread_readers is null or v_record_readers is null then
    raise exception using errcode = 'XX000', message = 'promote: the readers could not be worked out';
  end if;
  if exists (select r from unnest(v_record_readers) r where r is not null and r <> all (v_thread_readers)) then
    raise exception using errcode = '42501',
      message = 'promote: people who cannot read this remark would see the new record; file it by hand, or choose people who read the remark (docs/03 §3)';
  end if;

  v_name := coalesce(threads.person_name(me), 'Someone');
  if p_kind = 'task' then
    update public.tasks x set source = 'remark', source_ref = t.id where x.id = p_record_id;
    v_url := '/tasks/' || v_key;
  else
    v_key := 'Decision';
    v_url := '/decisions/' || p_record_id::text;
  end if;
  insert into public.thread_messages (thread_id, author_id, body, kind, system_event, attachments)
  values (t.id, me,
          case p_kind when 'task' then v_name || ' made task ' || v_key || ' from a message'
                      else v_name || ' raised a decision from a message' end,
          'system', 'promoted_' || p_kind,
          jsonb_build_array(jsonb_build_object('name', v_key, 'url', v_url, 'record_type', p_kind,
                                               'record_id', p_record_id, 'message_id', p_message_id)));
  return v_key;
end $$;
comment on function private.promote_close(uuid, text, uuid) is
  'P1-T16: promote step 2 (definer): for the record the caller filed in this transaction only; refuses (42501) when anyone who reads the new record does not read the remark; links a task (source remark, source_ref the remark) and writes the remark''s promoted_task or promoted_decision system line (the idempotency record).';

-- A.3 The RPC (invoker): the record is filed as the caller, under every rule of its table.
create or replace function public.promote_thread(p_message_id uuid, p_kind text, p_title text default null,
                                                 p_assignee_id uuid default null, p_due_at timestamptz default null,
                                                 p_department_id uuid default null,
                                                 p_priority public.priority default null,
                                                 p_decider_id uuid default null, p_required_by date default null)
  returns table (record_type text, record_id uuid, record_key text, created boolean)
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  o record;
  v_title text;
  v_dept uuid;
  v_assignee uuid;
  v_id uuid;
  v_key text;
begin
  select * into o from private.promote_open(p_message_id, p_kind, p_decider_id);
  if o.existing_id is not null then
    return query select p_kind, o.existing_id, o.existing_key, false;
    return;
  end if;

  -- The title: what the caller typed, else the message's first line.
  v_title := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
  if v_title is null then
    v_title := left(btrim(split_part(replace(o.body, E'\r', ''), E'\n', 1), E' \t'), 120);
  end if;
  if v_title is null or v_title = '' or length(v_title) > 200 then
    raise exception using errcode = '22023', message = 'promote: a title has 1 to 200 characters';
  end if;

  if p_kind = 'task' then
    v_assignee := coalesce(p_assignee_id, o.owner_id);
    v_dept := coalesce(p_department_id, o.department_id,
                       (select p.department_id from public.people p where p.id = v_assignee));
    if v_dept is null then
      raise exception using errcode = '22023', message = 'promote: choose the department the task belongs to';
    end if;
    insert into public.tasks (title, description, brand_id, project_id, department_id, unit_id, assigned_by,
                              assignee_id, priority, status, due_at)
    select v_title, o.body, o.brand_id,
           case when o.project_id is not null and o.department_id is not distinct from v_dept then o.project_id end,
           v_dept, d.unit_id, public.current_person_id(), v_assignee,
           coalesce(p_priority, o.priority), 'assigned', coalesce(p_due_at, o.due_at)
    from public.departments d where d.id = v_dept
    returning id into v_id;
    if v_id is null then
      raise exception using errcode = '22023', message = 'promote: choose the department the task belongs to';
    end if;
  else
    insert into public.decisions (title, context, owner_id, decider_id, required_by, brand_id, status)
    values (v_title,
            o.body || E'\n\nFrom a remark on ' || o.label || ': ' || o.link_path,
            public.current_person_id(), o.decider_id,
            coalesce(p_required_by, work.local_date(o.due_at)), o.brand_id, 'open')
    returning id into v_id;
  end if;

  v_key := private.promote_close(p_message_id, p_kind, v_id);
  return query select p_kind, v_id, v_key, true;
end $$;
comment on function public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date) is
  'P1-T16 (docs/03 §3, docs/02 F22): make a task or a decision from a remark''s message, as the caller (invoker: the table''s policies and guards apply). Copies the owner, reply-by, brand and department; one per message and kind (a repeat returns the same record, created = false); refused when the new record would be read by someone who cannot read the remark.';

-- =====================================================================================================
-- B. Blockers: resolved_at is the database's (spec blockers.resolved_at @sys)
-- =====================================================================================================
-- Invoker, like the P1-T03 guards: it acts for signed-in callers only (jobs, imports and seeds run as the
-- owner and keep their explicit values). On the move to resolved the time is now(); a blocker that is
-- re-opened or cancelled has none; any other hand change is put back.
create or replace function private.work_blockers_stamp() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.resolved_at := case when new.status = 'resolved' then now() end;
  elsif new.status = 'resolved' and old.status is distinct from 'resolved' then
    new.resolved_at := now();
  elsif new.status is distinct from 'resolved' then
    new.resolved_at := null;
  else
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end $$;
comment on function private.work_blockers_stamp() is
  'P1-T16: blockers.resolved_at is the time of the move to resolved (signed-in callers; cleared when the blocker is open or cancelled; never typed).';

create trigger work_blockers_stamp before insert or update on public.blockers
  for each row execute function private.work_blockers_stamp();

-- =====================================================================================================
-- C. Grants
-- =====================================================================================================
revoke all on function private.work_blockers_stamp() from public, anon, authenticated;
revoke all on function private.promote_open(uuid, text, uuid), private.promote_close(uuid, text, uuid)
  from public, anon;
grant execute on function private.promote_open(uuid, text, uuid), private.promote_close(uuid, text, uuid)
  to authenticated;
revoke all on function public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)
  from public, anon;
grant execute on function public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)
  to authenticated;

-- =====================================================================================================
-- D. handoffs.decline_reason (round 2, QA D4; spec handoffs.decline_reason @tl)
-- =====================================================================================================
-- docs/02 F9 step 2: the receiving Team Lead "declines with a reason". The check holds for every writer
-- (no declined handoff exists before this migration: the column is new and seeds file none). Who may
-- decline stays the policy's and guard_handoffs' (the receiving side, from requested). The reason is
-- written in the same write as the decline and frozen afterwards (signed-in callers; the trigger below).
alter table public.handoffs add column decline_reason text;
comment on column public.handoffs.decline_reason is
  'Why the receiving side declined; required when declined (docs/02 F9) [filled by: tl]';
alter table public.handoffs add constraint handoffs_decline_reason_given
  check (status is distinct from 'declined'
         or nullif(btrim(coalesce(decline_reason, ''), E' \t\r\n'), '') is not null);

create or replace function private.work_handoffs_decline() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.decline_reason is not null then
      raise exception using errcode = '42501',
        message = 'handoffs: a reason is given only when the receiving side declines (docs/02 F9)';
    end if;
  elsif new.decline_reason is distinct from old.decline_reason
        and not (old.status = 'requested' and new.status = 'declined') then
    raise exception using errcode = '42501',
      message = 'handoffs: a reason is given only when the receiving side declines (docs/02 F9)';
  end if;
  return new;
end $$;
comment on function private.work_handoffs_decline() is
  'P1-T16 round 2: handoffs.decline_reason is written only with the move from requested to declined (signed-in callers); the check handoffs_decline_reason_given makes it required then.';
revoke all on function private.work_handoffs_decline() from public, anon, authenticated;
create trigger work_handoffs_decline before insert or update on public.handoffs
  for each row execute function private.work_handoffs_decline();
