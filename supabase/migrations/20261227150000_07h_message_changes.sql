-- P5 (audit S-14, A-12): a sent message can be corrected and taken back, and there are reactions and a mute (docs/03 §1,
-- §2). The tables and policies were there since P1-T09; no screen used them, and nothing said what such a change does to
-- the rest. Nobody may do more than before, but for naming people in a correction (E).
--
--   A. message_reactions: one for each person on a message. It is changed, or taken back ('none', G-02: nothing is
--      deleted). thread_id, filled here, is what an open chat listens by.
--   B. attachments.removed_at: a file goes with its message. Its name and the file are no longer read by anybody else.
--   C. private.guard_message_edit: the first message of a remark with an owner is what was asked. Once somebody answered,
--      or it was marked done, its wording stays; and it is taken back by cancelling or resolving the remark first. A message
--      a task or a decision was made from keeps its wording too. (Not another's message, no system line and nothing on a
--      closed remark: the policy and guard of P1-T09.)
--   D. threads.after_message_update: what follows from a correction or a removal: previews, messages not sent yet, people
--      newly named, files, and whether the remark still counts as answered.
--   E. A correction may name other people: mentions is granted, and checked as on a new message.
--   F. A removed message is no unread message, no answer for KPI EMP-06, and does not stop the closing by itself.
--   G. A reply that waits to be sent is not sent to somebody who muted the remark meanwhile.
create function pg_temp.patch_message_changes(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 message changes: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---- A. reactions ------------------------------------------------------------------------------------
alter table public.message_reactions add column thread_id uuid references public.threads(id);
update public.message_reactions r set thread_id = m.thread_id from public.thread_messages m where m.id = r.message_id;
create index on public.message_reactions (thread_id);
alter table public.message_reactions add unique nulls not distinct (message_id, person_id);
comment on table public.message_reactions is 'Quick reactions: acknowledged, thumbs up, looking. One for each person on a message.';
comment on column public.message_reactions.emoji is 'One of: ack, thumbs_up, eyes; none when it was taken back [filled by: emp]';
comment on column public.message_reactions.thread_id is 'The remark of the message: an open chat listens by it [filled by: sys]';
comment on column public.thread_messages.original_body is 'Body before the first edit; everyone in the chat can look at it [filled by: sys]';

create function threads.fill_reaction() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.thread_id := (select m.thread_id from public.thread_messages m where m.id = new.message_id);
  return new;
end $$;
comment on function threads.fill_reaction() is 'P5: a reaction carries the remark of its message, whatever was sent.';
create trigger message_reactions_10_fill before insert or update on public.message_reactions
  for each row execute function threads.fill_reaction();

alter policy message_reactions_update on public.message_reactions
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()) and emoji in ('ack', 'thumbs_up', 'eyes', 'none')
              and (select public.can_react_to(message_id)));

-- ---- B. files ----------------------------------------------------------------------------------------
alter table public.attachments add column removed_at timestamptz;
comment on column public.attachments.removed_at is 'When the message that carried the file was removed: nobody opens it any more [filled by: sys]';
alter policy attachments_select on public.attachments
  using (removed_at is null and (select public.can_see_record(record_type, record_id)));
do $$
begin
  perform pg_temp.patch_message_changes('public.can_read_thread_file(text)'::regprocedure, 'and a.storage_path = p_name
', 'and a.storage_path = p_name and a.removed_at is null
');
end $$;

-- ---- C. and E. what may be corrected -----------------------------------------------------------------
grant update (mentions) on public.thread_messages to authenticated;

-- After thread_messages_20_guard, which has the rules for every message. As the caller: the author reads the remark.
create function private.guard_message_edit() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  t record;
  v_first boolean;
  v_bad text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.removed_at is null and new.body is not distinct from old.body then
    new.mentions := old.mentions;  -- nobody is named without a word in the text
    return new;
  end if;
  select th.type, th.status into t from public.threads th where th.id = old.thread_id;
  -- The first message of who raised it, as the chat shows it (buildTimeline).
  v_first := t.type <> 'note'
    and exists (select 1 from public.thread_participants tp
                where tp.thread_id = old.thread_id and tp.person_id = old.author_id and tp.role = 'raiser')
    and not exists (select 1 from public.thread_messages m
                    where m.thread_id = old.thread_id and m.kind = 'message' and m.author_id = old.author_id
                      and (m.created_at, m.id) < (old.created_at, old.id));

  if new.removed_at is not null then
    new.mentions := null;
    if v_first and t.status not in ('resolved', 'cancelled') then
      raise exception using errcode = '42501',
        message = 'This message is what the remark asks for. Cancel or resolve the remark first, then remove it (docs/03 §1)';
    end if;
    return new;
  end if;

  if v_first and (t.status <> 'open' or exists (
       select 1 from public.thread_messages m
       where m.thread_id = old.thread_id
         and (m.kind = 'message' and m.author_id <> old.author_id and m.removed_at is null
              or m.kind = 'system' and m.system_event in ('done_check', 'resolved', 'reopened')))) then
    raise exception using errcode = '42501',
      message = 'Somebody has already answered this, so its wording stays. Write a new message instead (docs/03 §1)';
  end if;
  if exists (select 1 from public.thread_messages m
             where m.thread_id = old.thread_id and m.kind = 'system' and m.system_event in ('promoted_task', 'promoted_decision')
               and m.attachments @> jsonb_build_array(jsonb_build_object('message_id', old.id))) then
    raise exception using errcode = '42501',
      message = 'A task or decision was made from this message, so its wording stays. Write a new message instead (docs/03 §1)';
  end if;

  new.mentions := array(select distinct m from unnest(coalesce(new.mentions, '{}'::uuid[])) m
                        where m is not null and m is distinct from old.author_id);
  if cardinality(new.mentions) = 0 then
    new.mentions := null;
    return new;
  end if;
  -- Only who is new: a correction is not refused because of somebody who has left since. Fail closed, as on a new message.
  select string_agg(coalesce(c.display_name, 'Someone'), ', ' order by c.display_name) into v_bad
  from unnest(new.mentions) m
  left join public.thread_people_check(old.thread_id, new.mentions) c on c.person_id = m
  where m <> all (coalesce(old.mentions, '{}'::uuid[])) and not coalesce(c.can_see, false);
  if v_bad is not null then
    raise exception using errcode = '42501', message = format('%s can''t see this record (docs/03 §1)', v_bad);
  end if;
  return new;
end $$;
comment on function private.guard_message_edit() is
  'P5: signed-in corrections and removals: the first message of a remark with an owner keeps its wording once it was answered and is removed only when the remark is closed; a message a task or decision was made from keeps its wording; who is newly mentioned can see the record.';
create trigger thread_messages_22_edit before update on public.thread_messages
  for each row execute function private.guard_message_edit();

-- ---- D. what follows ---------------------------------------------------------------------------------
create or replace function threads.after_message_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.threads;
  v_query text := 'thread=' || new.thread_id || '&msg=' || new.id;
  v_raiser uuid;
  v_first uuid;
  v_last uuid;
  v_status public.thread_status;
  v_name text;
  v_new uuid[];
begin
  if old.removed_at is not null or (new.removed_at is null and new.body is not distinct from old.body) then
    return null;
  end if;
  select * into t from public.threads th where th.id = new.thread_id for update;
  select tp.person_id into v_raiser from public.thread_participants tp where tp.thread_id = t.id and tp.role = 'raiser';
  select m.id into v_first from public.thread_messages m
  where m.thread_id = t.id and m.kind = 'message' and (v_raiser is null or m.author_id = v_raiser)
  order by m.created_at, m.id limit 1;

  if new.removed_at is not null then
    -- Its notices have nothing to say any more: no preview, not unread, and what was not sent yet stays unsent. Out of its
    -- group, so an earlier reply that waited behind it goes out itself (delivery.plan).
    update public.notifications
    set body = null, group_key = null, seen_at = coalesce(seen_at, now()), read_at = coalesce(read_at, now()),
        done_at = coalesce(done_at, now())
    where thread_id = t.id and link_query = v_query;
    -- Its files go with it, but for one that another message carries too.
    update public.attachments a set removed_at = now()
    where a.record_type = 'thread' and a.record_id = t.id and a.removed_at is null
      and a.storage_path in (select e ->> 'path' from jsonb_array_elements(
            case when jsonb_typeof(old.attachments) = 'array' then old.attachments else '[]'::jsonb end) e)
      and not exists (select 1 from public.thread_messages m
                      where m.thread_id = t.id and m.id <> new.id and m.removed_at is null
                        and m.attachments @> jsonb_build_array(jsonb_build_object('path', a.storage_path)));
    -- An answer that was taken back is no answer: the reply-by counts again. And the other way round for a question back.
    if t.type <> 'note' and t.status in ('open', 'answered') and new.author_id in (t.assignee_id, v_raiser) then
      select m.author_id into v_last from public.thread_messages m
      where m.thread_id = t.id and m.kind = 'message' and m.removed_at is null and m.id is distinct from v_first
        and m.author_id in (t.assignee_id, v_raiser)
        and m.created_at > coalesce((select max(s.created_at) from public.thread_messages s
                                     where s.thread_id = t.id and s.kind = 'system' and s.system_event = 'reopened'), '-infinity')
      order by m.created_at desc, m.id desc limit 1;
      v_status := case when v_last = t.assignee_id then 'answered' else 'open' end;
      if v_status <> t.status then
        update public.threads set status = v_status where id = t.id;
      end if;
    end if;
    return null;
  end if;

  -- Corrected: the previews, and what is still to be sent, say the new wording. Nobody hears of the message again.
  update public.notifications set body = left(new.body, 140) where thread_id = t.id and link_query = v_query;
  if public.current_person_id() is distinct from new.author_id then
    return null;
  end if;
  v_name := coalesce(threads.person_name(new.author_id), 'Someone');
  -- Who is named now and was not told of this message.
  v_new := array(select m from unnest(coalesce(new.mentions, '{}'::uuid[])) m
                 where m <> all (coalesce(old.mentions, '{}'::uuid[]))
                   and not exists (select 1 from public.notifications n
                                   where n.recipient_id = m and n.thread_id = t.id and n.link_query = v_query));
  perform threads.add_participant(t.id, m, 'mentioned')
  from unnest(coalesce(new.mentions, '{}'::uuid[])) m where m <> all (coalesce(old.mentions, '{}'::uuid[]));
  perform threads.notify('remark_mention', 'mentioned', v_new, new.author_id,
    format('%s mentioned you on %s', v_name, t.record_label), left(new.body, 140),
    (threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_link_path, v_query,
    t.record_type, t.record_id, t.page_key, t.id);
  -- What was asked is other than what the owner has read: a line in the chat, which makes it unread for them again. One
  -- line until they read it.
  if new.id = v_first and t.type <> 'note' and t.assignee_id <> new.author_id
     and exists (select 1 from public.thread_participants tp
                 where tp.thread_id = t.id and tp.person_id = t.assignee_id
                   and tp.last_read_at >= (select max(m.created_at) from public.thread_messages m
                                           where m.thread_id = t.id and (m.id = new.id or m.system_event = 'edited'))) then
    insert into public.thread_messages (thread_id, author_id, body, kind, system_event)
    values (t.id, new.author_id, format('%s changed the wording of this.', v_name), 'system', 'edited');
  end if;
  return null;
end $$;
comment on function threads.after_message_update() is
  'P5: a corrected message: its notices say the new wording, people newly mentioned are told once, the owner of a remark who had read it sees a line. A removed one: its notices are over, its files closed, and an answer taken back no longer answers the remark.';
create or replace trigger thread_messages_31_after_update after update of body, removed_at on public.thread_messages
  for each row execute function threads.after_message_update();

-- The badges of the people in the remark, as for a new message.
create trigger thread_messages_realtime_hint_update after update on public.thread_messages
  referencing new table as new_rows for each statement execute function private.hint_thread_messages_insert();

revoke all on function threads.fill_reaction() from public, anon, authenticated, service_role;
revoke all on function private.guard_message_edit() from public, anon, authenticated;

-- ---- F. and G. ---------------------------------------------------------------------------------------
do $$
begin
  perform pg_temp.patch_message_changes('public.thread_badges_for(jsonb)'::regprocedure,
    'where m.thread_id = t.t_id and m.author_id <> v_me
', 'where m.thread_id = t.t_id and m.author_id <> v_me and m.removed_at is null
');
  perform pg_temp.patch_message_changes('threads.auto_resolve()'::regprocedure,
    'and m.kind = ''message'' and m.author_id = rp.person_id
', 'and m.kind = ''message'' and m.author_id = rp.person_id and m.removed_at is null
');
  perform pg_temp.patch_message_changes('kpi.emp_06(date,date)'::regprocedure, 'and m.created_at <= d.over_at
', 'and m.created_at <= d.over_at
                                        and (m.removed_at is null or m.removed_at > d.over_at)
');
  perform pg_temp.patch_message_changes('delivery.plan(public.notifications,text,timestamptz)'::regprocedure,
    '  if p_n.read_at is not null or p_n.done_at is not null then
    o_detail := ''read'';
    return;
  end if;
', '  if p_n.read_at is not null or p_n.done_at is not null then
    o_detail := ''read'';
    return;
  end if;
  -- P5: muted since it was written, as threads.notify has it (docs/03 §6 Muting).
  if p_n.thread_id is not null and p_n.reason in (''reply'', ''watching'')
     and exists (select 1 from threads.notification_kinds() k where k.kind = p_n.kind and k.can_mute)
     and exists (select 1 from public.thread_participants tp
                 where tp.thread_id = p_n.thread_id and tp.person_id = p_n.recipient_id and tp.muted) then
    o_detail := ''muted'';
    return;
  end if;
');
end $$;
