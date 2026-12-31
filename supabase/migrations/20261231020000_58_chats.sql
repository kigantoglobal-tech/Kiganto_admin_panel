-- P5-CHAT (user decision, 31 Dec 2026, Q-51): anybody writes to a colleague directly, or to a group with a name.
--
-- A chat is not a remark. It is on no record, nobody owes an answer in it, no rule, KPI, alert or digest looks at it, and it
-- is read by the people who are in it now and by nobody else: not the Founder, not HR, not the Portal Admin, not in the audit
-- log. So it has its own three tables and none of the remarks' functions reads them.
--
--   A. Tables (spec/spec.py)
--   B. Who is in it: my_chat_ids, can_see_chat, can_write_chat, chat_owner
--   C. Policies and column grants. Chats and members are written by the functions of F only; messages by their author.
--   D. private.guard_chat_message: what a person may write, correct and remove
--   E. What follows from a message: its place in the list, the notices, the files of a removed one
--   F. What the screens call: start, name, add, remove, leave, hand over, read, unread, list
--   G. Files: the bucket and the checks of the remarks, under chat/<chat id>/
--   H. Notices: two kinds, through threads.notify and delivery.plan; never by email, never in the digest
--   I. Live: the hint "chats" on person:<id>
--   J. The audit log leaves the three tables out
--
-- Changed outside its own objects, in place: threads.person_sees, delivery.plan, private.person_hint,
-- delivery.recent_to and recent_by, private.guard_attachment_insert, audit.excluded_tables, attachments_select and _insert; and the notification kinds block.
create function pg_temp.patch_chats(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5-CHAT: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---- A. tables (spec/schema.sql) ---------------------------------------------------------------------
create type public.chat_kind as enum ('direct', 'group');
create type public.chat_role as enum ('owner', 'member');
create table public.chats (
  id uuid default gen_random_uuid() primary key,
  kind public.chat_kind not null,
  name text,
  direct_key text unique,
  last_message_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.chats enable row level security;
comment on table public.chats is 'A chat between people: two of them (direct) or a named group (Q-51). Not a remark: it is on no record, has no owner of an answer and no reply-by, and only the people in it read it.';
comment on column public.chats.id is 'Primary key [filled by: sys]';
comment on column public.chats.kind is 'direct or group [filled by: emp]';
comment on column public.chats.name is 'Name of a group, 1 to 80 characters; empty for a direct chat [filled by: emp]';
comment on column public.chats.direct_key is 'The two people of a direct chat, smaller id first, so there is one chat for each pair; empty for a group [filled by: sys]';
comment on column public.chats.last_message_at is 'Sorting [filled by: sys]';
comment on column public.chats.created_at is 'Created [filled by: sys]';
comment on column public.chats.created_by is 'Creator [filled by: sys]';
comment on column public.chats.updated_at is 'Last change [filled by: sys]';
comment on column public.chats.updated_by is 'Last changed by [filled by: sys]';

create table public.chat_members (
  chat_id uuid not null,
  person_id uuid not null,
  role public.chat_role default 'member' not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  last_read_at timestamptz,
  muted boolean default false not null,
  primary key (chat_id, person_id)
);
alter table public.chat_members enable row level security;
comment on table public.chat_members is 'Who is in a chat and up to when they have read it. Who leaves or is removed stays in the list with the time.';
comment on column public.chat_members.chat_id is 'Chat [filled by: sys]';
comment on column public.chat_members.person_id is 'Person [filled by: emp]';
comment on column public.chat_members.role is 'owner or member [filled by: sys]';
comment on column public.chat_members.joined_at is 'When they came in, the last time; the longest in the group follows an owner who leaves [filled by: sys]';
comment on column public.chat_members.left_at is 'When they left or were removed; from then on they read nothing of it [filled by: sys]';
comment on column public.chat_members.last_read_at is 'Unread counts [filled by: sys]';
comment on column public.chat_members.muted is 'Told only when somebody mentions them [filled by: emp]';

create table public.chat_messages (
  id uuid default gen_random_uuid() primary key,
  chat_id uuid not null,
  author_id uuid not null,
  body text not null,
  mentions uuid[],
  attachments jsonb,
  reply_to_id uuid,
  kind public.message_kind default 'message' not null,
  system_event text,
  edited_at timestamptz,
  original_body text,
  removed_at timestamptz,
  removed_content jsonb,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.chat_messages enable row level security;
comment on table public.chat_messages is 'Messages in a chat. Edits keep the original; removal leaves a marker.';
comment on column public.chat_messages.id is 'Primary key [filled by: sys]';
comment on column public.chat_messages.chat_id is 'Chat [filled by: sys]';
comment on column public.chat_messages.author_id is 'Author [filled by: sys]';
comment on column public.chat_messages.body is 'Text (plain text with @mentions and links) [filled by: emp]';
comment on column public.chat_messages.mentions is 'Mentioned people, all of them in the chat [filled by: sys]';
comment on column public.chat_messages.attachments is '[{name, url}] links or storage paths [filled by: emp]';
comment on column public.chat_messages.reply_to_id is 'The message it answers, in the same chat [filled by: emp]';
comment on column public.chat_messages.kind is 'message or system (who came, left, renamed) [filled by: sys]';
comment on column public.chat_messages.system_event is 'created, renamed, added, removed, left, owner [filled by: sys]';
comment on column public.chat_messages.edited_at is 'Last edit [filled by: sys]';
comment on column public.chat_messages.original_body is 'Body before the first edit; everyone in the chat can look at it [filled by: sys]';
comment on column public.chat_messages.removed_at is 'Soft removal [filled by: sys]';
comment on column public.chat_messages.removed_content is 'What a removed message said: {body, original_body, attachments}. Nobody signed in reads it [filled by: sys]';
comment on column public.chat_messages.created_at is 'Created [filled by: sys]';
comment on column public.chat_messages.created_by is 'Creator [filled by: sys]';
comment on column public.chat_messages.updated_at is 'Last change [filled by: sys]';
comment on column public.chat_messages.updated_by is 'Last changed by [filled by: sys]';

alter table public.chats add foreign key (created_by) references public.people(id);
alter table public.chats add foreign key (updated_by) references public.people(id);
alter table public.chat_members add foreign key (chat_id) references public.chats(id);
alter table public.chat_members add foreign key (person_id) references public.people(id);
alter table public.chat_messages add foreign key (chat_id) references public.chats(id);
alter table public.chat_messages add foreign key (author_id) references public.people(id);
alter table public.chat_messages add foreign key (reply_to_id) references public.chat_messages(id);
alter table public.chat_messages add foreign key (created_by) references public.people(id);
alter table public.chat_messages add foreign key (updated_by) references public.people(id);
create index on public.chat_members (chat_id);
create index on public.chat_members (person_id);
create index on public.chat_messages (chat_id);
create index on public.chat_messages (author_id);
create index on public.chat_messages (reply_to_id);

alter table public.chats add constraint chats_shape check (
  case kind when 'direct' then name is null and direct_key is not null
            else direct_key is null and name is not null and name = btrim(name) and length(name) between 1 and 80 end);
create index chats_created_idx on public.chats (created_by, created_at);
create index chat_messages_page_idx on public.chat_messages (chat_id, created_at desc, id desc);
create index chat_messages_changed_idx on public.chat_messages (chat_id, updated_at);
create index chat_messages_author_idx on public.chat_messages (author_id, created_at desc);
create index chat_messages_files_idx on public.chat_messages (chat_id) where attachments is not null;

-- ---- B. who is in it ---------------------------------------------------------------------------------
-- The chats the signed-in person is in now. Nobody for who has left the company, is signed out or banned (current_person_id).
create function private.my_chat_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(m.chat_id), '{}'::uuid[]) from public.chat_members m
  where m.person_id = public.current_person_id() and m.left_at is null;
$$;
comment on function private.my_chat_ids() is 'P5-CHAT: the chats the signed-in person is in now. What every policy of the chats asks, once for each query.';

create function public.can_see_chat(p_chat_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.chat_members m
                 where m.chat_id = p_chat_id and m.person_id = public.current_person_id() and m.left_at is null);
$$;
comment on function public.can_see_chat(uuid) is 'P5-CHAT: is the signed-in person in this chat now? No role opens one.';

-- To a colleague who has left nobody writes any more; what was written stays readable.
create function public.can_write_chat(p_chat_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_see_chat(p_chat_id)
     and exists (select 1 from public.chats c where c.id = p_chat_id
                   and (c.kind = 'group' or exists (
                         select 1 from public.chat_members o
                         where o.chat_id = c.id and o.person_id <> public.current_person_id() and auth_hooks.person_has_access(o.person_id))));
$$;

-- The owner; when they have left the company, whoever is longest in the group.
create function private.chat_owner(p_chat_id uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.person_id from public.chat_members m join public.chats c on c.id = m.chat_id
  where m.chat_id = p_chat_id and c.kind = 'group' and m.left_at is null and auth_hooks.person_has_access(m.person_id)
  order by m.role = 'owner' desc, m.joined_at, m.person_id limit 1;
$$;

-- Which of these people are not in the chat now, by name; null when all are.
create function private.not_in_chat(p_chat_id uuid, p_people uuid[]) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select string_agg(coalesce(threads.person_name(x.id), 'Someone'), ', ')
  from (select distinct u as id from unnest(p_people) u) x
  where public.can_see_chat(p_chat_id)
    and not exists (select 1 from public.chat_members m where m.chat_id = p_chat_id and m.person_id = x.id and m.left_at is null
                      and auth_hooks.person_has_access(x.id));
$$;

-- More than anybody types: 40 messages in a minute.
create function private.chat_too_fast() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select count(*) >= 40 from (
    select 1 from public.chat_messages m
    where m.author_id = public.current_person_id() and m.kind = 'message' and m.created_at > now() - interval '1 minute' limit 40) x;
$$;

-- ---- C. policies and grants --------------------------------------------------------------------------
create policy chats_select on public.chats for select to authenticated
  using (id = any ((select private.my_chat_ids())::uuid[]));
create policy chats_insert on public.chats for insert to authenticated with check (false);
create policy chats_update on public.chats for update to authenticated using (false) with check (false);

create policy chat_members_select on public.chat_members for select to authenticated
  using (chat_id = any ((select private.my_chat_ids())::uuid[]));
create policy chat_members_insert on public.chat_members for insert to authenticated with check (false);
create policy chat_members_update on public.chat_members for update to authenticated
  using (person_id = (select public.current_person_id()) and chat_id = any ((select private.my_chat_ids())::uuid[]))
  with check (person_id = (select public.current_person_id()) and chat_id = any ((select private.my_chat_ids())::uuid[]));

create policy chat_messages_select on public.chat_messages for select to authenticated
  using (chat_id = any ((select private.my_chat_ids())::uuid[]));
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (author_id = (select public.current_person_id()) and kind = 'message' and system_event is null
              and (select public.can_write_chat(chat_id)));
create policy chat_messages_update on public.chat_messages for update to authenticated
  using (author_id = (select public.current_person_id()) and kind = 'message' and chat_id = any ((select private.my_chat_ids())::uuid[]))
  with check (author_id = (select public.current_person_id()) and kind = 'message' and chat_id = any ((select private.my_chat_ids())::uuid[]));

-- No job and no edge function needs a chat, so the service role has nothing on them either.
revoke all on public.chats, public.chat_members, public.chat_messages from anon, authenticated, service_role;
-- What others have read and muted is theirs: nobody asks for it (as on remarks, P1-T09 security I-5). The own is in my_chats.
grant select on public.chats to authenticated;
grant select (chat_id, person_id, role, joined_at, left_at) on public.chat_members to authenticated;
grant update (muted) on public.chat_members to authenticated;
grant select (id, chat_id, author_id, body, mentions, attachments, reply_to_id, kind, system_event, edited_at, original_body,
              removed_at, created_at, created_by, updated_at, updated_by) on public.chat_messages to authenticated;
grant insert (id, chat_id, author_id, body, mentions, attachments, reply_to_id) on public.chat_messages to authenticated;
grant update (body, mentions, removed_at) on public.chat_messages to authenticated;

-- ---- D. what a person may write, correct and remove ---------------------------------------------------
create function private.guard_chat_message() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_bad text;
  v_asked uuid[];
  a jsonb;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- The policy lets only the author touch their own plain message, while they are in the chat.
    if old.removed_at is not null then
      raise exception using errcode = '42501', message = 'A removed message cannot be changed';
    end if;
    if new.removed_at is not null then
      new.removed_at := now();
      new.removed_content := jsonb_strip_nulls(jsonb_build_object('body', old.body, 'original_body', old.original_body,
                                                                  'attachments', old.attachments));
      new.body := '';
      new.original_body := null;
      new.attachments := null;
      new.mentions := null;
      return new;
    end if;
    if new.body is not distinct from old.body then
      new.mentions := old.mentions;  -- nobody is named without a word in the text
      return new;
    end if;
    new.original_body := coalesce(old.original_body, old.body);
    new.edited_at := now();
  else
    new.author_id := coalesce(new.author_id, public.current_person_id());
    if not public.can_see_chat(new.chat_id) or new.author_id is distinct from public.current_person_id() then
      return new;  -- refused by the insert policy
    end if;
    if not public.can_write_chat(new.chat_id) then
      raise exception using errcode = '42501', message = 'They have left the company, so nobody can write to them any more';
    end if;
    if private.chat_too_fast() then
      raise exception using errcode = '54000', message = 'That was a lot of messages in a minute. Wait a moment, then send it again';
    end if;
    if new.reply_to_id is not null and not exists (
         select 1 from public.chat_messages m
         where m.id = new.reply_to_id and m.chat_id = new.chat_id and m.kind = 'message') then
      raise exception using errcode = '22023', message = 'The message this answers is not in this chat';
    end if;
  end if;

  new.body := btrim(coalesce(new.body, ''), E' \t\r\n');
  if new.body = '' or length(new.body) > 4000 then
    raise exception using errcode = '22023', message = 'A message has 1 to 4,000 characters';
  end if;

  new.mentions := nullif(array(select distinct m from unnest(coalesce(new.mentions, '{}'::uuid[])) m
                               where m is not null and m is distinct from new.author_id), '{}'::uuid[]);
  if cardinality(new.mentions) > 20 then
    raise exception using errcode = '22023', message = 'A message can mention up to 20 people';
  end if;
  -- Who was named before a correction may have left since.
  v_asked := case when tg_op = 'UPDATE' then array(select m from unnest(new.mentions) m where m <> all (coalesce(old.mentions, '{}'::uuid[])))
                  else new.mentions end;
  v_bad := private.not_in_chat(new.chat_id, v_asked);
  if v_bad is not null then
    raise exception using errcode = '42501', message = format('Not in this chat: %s', v_bad);
  end if;

  if tg_op = 'INSERT' and new.attachments is not null then
    if jsonb_typeof(new.attachments) <> 'array' or jsonb_array_length(new.attachments) > 3 then
      raise exception using errcode = '22023', message = 'A message has up to 3 attachments';
    end if;
    for a in select e from jsonb_array_elements(new.attachments) e loop
      if jsonb_typeof(a) <> 'object' or coalesce(length(a ->> 'name'), 0) not between 1 and 200
         or exists (select 1 from jsonb_object_keys(a) k where k not in ('name', 'url', 'path')) or (a ? 'url') = (a ? 'path') then
        raise exception using errcode = '22023', message = 'Each attachment is {name, url} or {name, path}';
      end if;
      if a ? 'url' and (coalesce(a ->> 'url', '') !~ '^https://[^[:space:]]+$' or length(a ->> 'url') > 2000) then
        raise exception using errcode = '22023', message = 'An attached link starts with https://';
      end if;
      -- A signed link outlives the sign-out and the chat: files are kept by path (as on remarks, P1-T06r security I-2).
      if a ? 'url' and (a ->> 'url') ~* '/storage/v1/(object|render)/' then
        raise exception using errcode = '22023', message = 'Attach the file instead of a link to it';
      end if;
      if a ? 'path' and not exists (select 1 from public.attachments x
                                    where x.record_type = 'chat' and x.record_id = new.chat_id and x.storage_path = a ->> 'path'
                                      and x.checked_mime is not null and x.checked_mime = x.mime) then
        raise exception using errcode = '22023', message = 'Upload the file to this chat first';
      end if;
    end loop;
    if new.attachments = '[]'::jsonb then
      new.attachments := null;
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_chat_message() is
  'P5-CHAT: signed-in writes: 1 to 4,000 characters, in the own name, mentions of people in the chat, up to 3 checked files of this chat; a correction keeps the first wording; a removed message is empty and stays so.';
create trigger chat_messages_20_guard before insert or update on public.chat_messages
  for each row execute function private.guard_chat_message();

-- ---- E. what follows from a message ------------------------------------------------------------------
-- A notice says who wrote and, for a group, its name; never what. A run of messages is one group until the person has read
-- the chat, so what comes after they read it goes to their phone again.
create function private.tell_chat(p_chat_id uuid, p_message_id uuid, p_kind text, p_people uuid[], p_actor uuid, p_title text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  for r in select m.person_id, coalesce(floor(extract(epoch from m.last_read_at))::bigint, 0) as read
           from public.chat_members m where m.chat_id = p_chat_id and m.left_at is null and m.person_id = any (p_people) loop
    perform threads.notify(p_kind, case p_kind when 'chat_mention' then 'mentioned' else 'reply' end, array[r.person_id], p_actor, p_title, null,
      '/inbox', 'chat=' || p_chat_id || coalesce('&msg=' || p_message_id, ''), 'chat', p_chat_id,
      p_group_base => case p_kind when 'chat_message' then 'chat:' || p_chat_id || ':' || r.read end);
  end loop;
end $$;

create function private.work_chat_message() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.chats;
  v_name text;
  v_named uuid[] := coalesce(new.mentions, '{}'::uuid[]);
  v_where text;
begin
  if new.kind = 'system' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    update public.chats set last_message_at = greatest(last_message_at, new.created_at) where id = new.chat_id returning * into c;
    -- It may have waited there for the owner, who removed its author meanwhile: asked again behind the lock.
    if public.current_person_id() = new.author_id and not public.can_see_chat(new.chat_id) then
      raise exception using errcode = '42501', message = 'This chat is not there, or you are not in it';
    end if;
  else
    if old.removed_at is not null or (new.removed_at is null and new.body is not distinct from old.body) then
      return null;
    end if;
    select * into c from public.chats where id = new.chat_id;
  end if;

  if new.removed_at is not null then
    -- Its notices are over, and what was not sent yet stays unsent. Its files go with it, but for one another message carries.
    update public.notifications n
    set group_key = null, seen_at = coalesce(n.seen_at, now()), read_at = coalesce(n.read_at, now()), done_at = coalesce(n.done_at, now())
    where n.record_type = 'chat' and n.record_id = c.id and n.link_query = 'chat=' || c.id || '&msg=' || new.id;
    update public.attachments a set removed_at = now()
    where a.record_type = 'chat' and a.record_id = c.id and a.removed_at is null
      and a.storage_path in (select e ->> 'path' from jsonb_array_elements(coalesce(old.attachments, '[]'::jsonb)) e)
      and not exists (select 1 from public.chat_messages m
                      where m.chat_id = c.id and m.id <> new.id and m.attachments is not null and m.removed_at is null
                        and m.attachments @> jsonb_build_array(jsonb_build_object('path', a.storage_path)));
    return null;
  end if;

  -- Written by a person who is signed in, not by a job or a fixture.
  if public.current_person_id() is distinct from new.author_id then
    return null;
  end if;
  v_name := coalesce(threads.person_name(new.author_id), 'Someone');
  v_where := case when c.kind = 'group' then ' in ' || c.name else '' end;
  if tg_op = 'UPDATE' then
    -- Who a correction names, and who was not told of this message yet (as on remarks).
    v_named := array(select m from unnest(v_named) m
                     where m <> all (coalesce(old.mentions, '{}'::uuid[]))
                       and not exists (select 1 from public.notifications n
                                       where n.recipient_id = m and n.record_type = 'chat' and n.record_id = c.id
                                         and n.link_query = 'chat=' || c.id || '&msg=' || new.id));
  else
    perform private.tell_chat(c.id, new.id, 'chat_message',
      array(select m.person_id from public.chat_members m
            where m.chat_id = c.id and m.left_at is null and not m.muted and m.person_id <> new.author_id and m.person_id <> all (v_named)),
      new.author_id, v_name || case when c.kind = 'group' then ' wrote' || v_where else ' wrote to you' end);
  end if;
  perform private.tell_chat(c.id, new.id, 'chat_mention', v_named, new.author_id, v_name || ' mentioned you' || v_where);
  return null;
end $$;
create trigger chat_messages_30_work after insert or update on public.chat_messages
  for each row execute function private.work_chat_message();

-- ---- F. what the screens call -------------------------------------------------------------------------
-- A line of the group itself. A name may end with its own full stop.
create function private.chat_line(p_chat_id uuid, p_event text, p_text text) returns void
  language sql security definer set search_path = public, pg_temp as $$
  insert into public.chat_messages (chat_id, author_id, body, kind, system_event)
  values (p_chat_id, public.current_person_id(), p_text || case when right(p_text, 1) = '.' then '' else '.' end, 'system', p_event);
$$;

-- The name also stands in lists and on phones: without marks that turn the text around or show nothing, and with something
-- to see in it. The two joiners stay: Indian scripts need them inside a word.
create function private.chat_name(p_name text) returns text
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v text := regexp_replace(coalesce(p_name, ''), '[\u00AD\u034F\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\U000E0000-\U000E007F]', '', 'g');
begin
  v := btrim(regexp_replace(v, '[[:space:][:cntrl:]\u00A0\u115F\u1160\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u2800\u3000\u3164\uFFA0]+', ' ', 'g'));
  if length(v) not between 1 and 80 or regexp_replace(v, '[ \u200C\u200D\uFE00-\uFE0F]', '', 'g') = '' then
    raise exception using errcode = '22023', message = 'A group needs a name of 1 to 80 characters';
  end if;
  return v;
end $$;

create function private.names_of(p_people uuid[]) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) = 1 then min(n)
              else string_agg(n, ', ' order by rn) filter (where rn < total) || ' and ' || max(n) filter (where rn = total) end
  from (select coalesce(threads.person_name(p), 'Someone') as n, row_number() over (order by coalesce(threads.person_name(p), 'Someone'), p) as rn,
               count(*) over () as total from unnest(p_people) p) x;
$$;

-- The people who can be written to: everybody who may sign in, but not oneself. Else it says who is not.
create function private.chat_people_ok(p_people uuid[]) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v uuid[] := array(select distinct x from unnest(coalesce(p_people, '{}'::uuid[])) x where x is not null and x <> public.current_person_id());
  v_bad text;
begin
  if cardinality(v) > 200 then
    raise exception using errcode = '22023', message = 'A group has up to 100 people';
  end if;
  select string_agg(coalesce(threads.person_name(x), 'Somebody'), ', ') into v_bad from unnest(v) x where not auth_hooks.person_has_access(x);
  if v_bad is not null then
    raise exception using errcode = '42501', message = format('%s cannot use the panel, so nobody can write to them here', v_bad);
  end if;
  return v;
end $$;

create function private.may_start_chat() returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
begin
  if me is null then
    raise exception using errcode = '42501', message = 'Sign in first';
  end if;
  if (select count(*) from public.chats c where c.created_by = me and c.created_at > now() - interval '10 minutes') >= 30 then
    raise exception using errcode = '54000', message = 'You started 30 chats in 10 minutes. Wait a little, then try again';
  end if;
  return me;
end $$;

create function public.start_direct_chat(p_person_id uuid) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_key text;
  v_id uuid;
begin
  if me is null then
    raise exception using errcode = '42501', message = 'Sign in first';
  end if;
  if p_person_id is null or p_person_id = me then
    raise exception using errcode = '22023', message = 'Pick a colleague to write to';
  end if;
  v_key := least(me, p_person_id)::text || ':' || greatest(me, p_person_id)::text;
  select c.id into v_id from public.chats c where c.direct_key = v_key;
  if v_id is null then
    perform private.may_start_chat();
    perform private.chat_people_ok(array[p_person_id]);
    -- Two people who press at the same moment: the second waits here and then finds the chat of the first.
    insert into public.chats (kind, direct_key) values ('direct', v_key) on conflict (direct_key) do nothing returning id into v_id;
    if v_id is null then
      select c.id into strict v_id from public.chats c where c.direct_key = v_key;
    else
      insert into public.chat_members (chat_id, person_id) values (v_id, me), (v_id, p_person_id);
    end if;
  end if;
  -- An empty chat is in the list of who opened it, and in the other's with the first message.
  update public.chat_members m set last_read_at = now() where m.chat_id = v_id and m.person_id = me and m.last_read_at is null
    and not exists (select 1 from public.chat_messages x where x.chat_id = v_id);
  return v_id;
end $$;
comment on function public.start_direct_chat(uuid) is 'P5-CHAT: the chat with this colleague: the one there is, or a new one. One for each pair.';

create function public.start_group_chat(p_name text, p_people uuid[]) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := private.may_start_chat();
  v_name text := private.chat_name(p_name);
  v_people uuid[] := private.chat_people_ok(p_people);
  v_id uuid;
begin
  if cardinality(v_people) not between 1 and 99 then
    raise exception using errcode = '22023', message = 'A group has 2 to 100 people, with you';
  end if;
  insert into public.chats (kind, name) values ('group', v_name) returning id into v_id;
  insert into public.chat_members (chat_id, person_id, role, last_read_at) values (v_id, me, 'owner', now());
  insert into public.chat_members (chat_id, person_id) select v_id, x from unnest(v_people) x;
  perform private.chat_line(v_id, 'created', format('%s made the group with %s', threads.person_name(me), private.names_of(v_people)));
  perform private.tell_chat(v_id, null, 'chat_message', v_people, me, format('%s added you to %s', threads.person_name(me), v_name));
  return v_id;
end $$;
comment on function public.start_group_chat(text, uuid[]) is 'P5-CHAT: a group with a name; whoever makes it is its owner.';

-- Locks the group and gives its name. Who is not in it hears no more than "not there"; p_owner: only for its owner.
create function private.my_group(p_chat_id uuid, p_owner boolean) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  c public.chats;
begin
  if public.can_see_chat(p_chat_id) then
    select * into c from public.chats where id = p_chat_id for update;
  end if;
  -- Asked again behind the lock: they may have been removed while this waited.
  if c.id is null or not public.can_see_chat(p_chat_id) then
    raise exception using errcode = '42501', message = 'This chat is not there, or you are not in it';
  end if;
  if c.kind <> 'group' then
    raise exception using errcode = '22023', message = 'A chat of two stays a chat of two. Make a group instead';
  end if;
  if p_owner then
    if private.chat_owner(p_chat_id) is distinct from me then
      raise exception using errcode = '42501', message = 'Only the owner of the group can do this';
    end if;
    -- After an owner who left the company.
    update public.chat_members set role = case when person_id = me then 'owner'::public.chat_role else 'member' end
    where chat_id = p_chat_id and (role = 'owner') <> (person_id = me);
  end if;
  return c.name;
end $$;

-- p_seen: the name the form was opened on, so an old form does not write over a newer name.
create function public.rename_chat(p_chat_id uuid, p_name text, p_seen text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old text := private.my_group(p_chat_id, true);
  v_new text := private.chat_name(p_name);
begin
  if v_new = v_old then
    return;
  end if;
  if p_seen is distinct from v_old then
    raise exception using errcode = '22023', message = format('The group was renamed to %s meanwhile, so your name was not saved', v_old);
  end if;
  update public.chats set name = v_new where id = p_chat_id;
  perform private.chat_line(p_chat_id, 'renamed', format('%s renamed the group to %s', threads.person_name(public.current_person_id()), v_new));
end $$;

create function public.add_to_chat(p_chat_id uuid, p_people uuid[]) returns int
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := private.my_group(p_chat_id, true);
  v_people uuid[] := private.chat_people_ok(p_people);
  me uuid := public.current_person_id();
  v_new uuid[];
begin
  v_new := array(select x from unnest(v_people) x
                 where not exists (select 1 from public.chat_members m where m.chat_id = p_chat_id and m.person_id = x and m.left_at is null));
  if cardinality(v_new) = 0 then
    return 0;
  end if;
  if cardinality(v_new) + (select count(*) from public.chat_members m
                           where m.chat_id = p_chat_id and m.left_at is null and auth_hooks.person_has_access(m.person_id)) > 100 then
    raise exception using errcode = '22023', message = 'A group has up to 100 people';
  end if;
  insert into public.chat_members (chat_id, person_id) select p_chat_id, x from unnest(v_new) x
  on conflict (chat_id, person_id) do update set role = 'member', joined_at = now(), left_at = null, last_read_at = null, muted = false;
  perform private.chat_line(p_chat_id, 'added', format('%s added %s', threads.person_name(me), private.names_of(v_new)));
  perform private.tell_chat(p_chat_id, null, 'chat_message', v_new, me, format('%s added you to %s', threads.person_name(me), v_name));
  return cardinality(v_new);
end $$;

-- Out of the group: they read nothing of it from now on, and its notices are over.
create function private.out_of_chat(p_chat_id uuid, p_person_id uuid) returns boolean
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.chat_members set left_at = now(), role = 'member' where chat_id = p_chat_id and person_id = p_person_id and left_at is null;
  if not found then
    return false;
  end if;
  update public.notifications n
  set group_key = null, seen_at = coalesce(n.seen_at, now()), read_at = coalesce(n.read_at, now()), done_at = coalesce(n.done_at, now())
  where n.recipient_id = p_person_id and n.record_type = 'chat' and n.record_id = p_chat_id and n.done_at is null;
  return true;
end $$;

create function public.remove_from_chat(p_chat_id uuid, p_person_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
begin
  perform private.my_group(p_chat_id, true);
  if p_person_id = me then
    raise exception using errcode = '22023', message = 'To go yourself, leave the group';
  end if;
  if private.out_of_chat(p_chat_id, p_person_id) then
    perform private.chat_line(p_chat_id, 'removed', format('%s removed %s', threads.person_name(me), threads.person_name(p_person_id)));
  end if;
end $$;

create function public.leave_chat(p_chat_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_owned boolean;
  v_next uuid;
begin
  perform private.my_group(p_chat_id, false);
  v_owned := private.chat_owner(p_chat_id) is not distinct from me;
  perform private.out_of_chat(p_chat_id, me);
  if v_owned then
    v_next := private.chat_owner(p_chat_id);
    update public.chat_members set role = case when person_id = v_next then 'owner'::public.chat_role else 'member' end
    where chat_id = p_chat_id and (role = 'owner') <> coalesce(person_id = v_next, false);
  end if;
  perform private.chat_line(p_chat_id, 'left', format('%s left.', threads.person_name(me))
    || case when v_next is null then '' else format(' %s is the owner now.', threads.person_name(v_next)) end);
end $$;

create function public.hand_over_chat(p_chat_id uuid, p_person_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
begin
  perform private.my_group(p_chat_id, true);
  if p_person_id is null or private.not_in_chat(p_chat_id, array[p_person_id]) is not null then
    raise exception using errcode = '22023', message = 'The new owner has to be in the group';
  end if;
  if p_person_id = me then
    return;
  end if;
  update public.chat_members set role = case when person_id = p_person_id then 'owner'::public.chat_role else 'member' end
  where chat_id = p_chat_id and person_id in (me, p_person_id);
  perform private.chat_line(p_chat_id, 'owner', format('%s made %s the owner', threads.person_name(me), threads.person_name(p_person_id)));
end $$;

-- Read up to a moment: the newest message on the screen, so one that came meanwhile stays unread. No ids: all of them.
-- A notice goes by its message: a correction that names somebody makes one later than the message is.
-- Nothing is written, and so nothing is announced, when there is nothing new to read.
create function public.mark_chats_read(p_chat_ids uuid[] default null, p_upto timestamptz default null) returns int
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_upto timestamptz := least(coalesce(p_upto, now()), now());
  v_n int;
begin
  if me is null then
    return 0;
  end if;
  update public.chat_members m set last_read_at = v_upto
  where m.person_id = me and m.left_at is null and (p_chat_ids is null or m.chat_id = any (p_chat_ids))
    -- An empty chat somebody opened with me stays out of my list, also after "Mark all read".
    and (m.last_read_at is null and (p_chat_ids is not null or exists (
           select 1 from public.chats c where c.id = m.chat_id and (c.kind = 'group' or c.last_message_at is not null)))
         or m.last_read_at < v_upto and exists (select 1 from public.chat_messages x
                                                where x.chat_id = m.chat_id and x.author_id <> me and x.kind = 'message'
                                                  and x.created_at > m.last_read_at and x.created_at <= v_upto));
  get diagnostics v_n = row_count;
  update public.notifications n set read_at = now(), seen_at = coalesce(n.seen_at, now())
  where n.recipient_id = me and n.record_type = 'chat' and n.read_at is null
    and (n.created_at <= v_upto
         or exists (select 1 from public.chat_messages x
                    where x.chat_id = n.record_id and x.id = substring(n.link_query from 'msg=([0-9a-f-]{36})$')::uuid and x.created_at <= v_upto))
    and (p_chat_ids is null or n.record_id = any (p_chat_ids));
  return v_n;
end $$;

-- As if the last message of somebody else had not been read. False: nobody else wrote yet.
create function public.mark_chat_unread(p_chat_id uuid) returns boolean
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_at timestamptz;
begin
  if not public.can_see_chat(p_chat_id) then
    return false;
  end if;
  select m.created_at into v_at from public.chat_messages m
  where m.chat_id = p_chat_id and m.kind = 'message' and m.removed_at is null and m.author_id <> me
  order by m.created_at desc limit 1;
  if v_at is null then
    return false;
  end if;
  update public.chat_members m set last_read_at = v_at - interval '1 microsecond'
  where m.chat_id = p_chat_id and m.person_id = me and m.last_read_at >= v_at;
  update public.notifications n set read_at = null
  where n.id = (select x.id from public.notifications x
                where x.recipient_id = me and x.record_type = 'chat' and x.record_id = p_chat_id and x.done_at is null
                order by x.created_at desc limit 1);
  return true;
end $$;

-- The list of the Inbox: my chats, newest first; one of them with p_chat_id. A direct chat nobody wrote in is only in the list
-- of who opened it. unread counts to 100. A group somebody was added to counts as one until they have opened it. called: a notice of it is unread
-- (in a muted chat a mention), also when no message is: a correction that names me.
create function public.my_chats(p_chat_id uuid default null, p_limit int default 300)
  returns table (id uuid, kind public.chat_kind, name text, muted boolean, is_owner boolean, member_count int, unread int, called boolean, last_read_at timestamptz,
                 last_at timestamptz, last_author_id uuid, last_author text, last_body text, last_removed boolean,
                 person_id uuid, person_role public.app_role, person_department text, person_avatar text, person_here boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, c.kind, coalesce(c.name, o.name), m.muted, coalesce(c.kind = 'group' and private.chat_owner(c.id) = m.person_id, false),
         n.members, case when m.last_read_at is null and c.kind = 'group' then greatest(u.unread, 1) else u.unread end,
         coalesce(t.mention or t.unread and not m.muted, false), m.last_read_at,
         coalesce(c.last_message_at, c.created_at), l.author_id, threads.person_name(l.author_id), left(l.body, 200), l.removed_at is not null,
         o.id, o.role, o.department, o.avatar_url, o.here
  from public.chat_members m
  join public.chats c on c.id = m.chat_id
  cross join lateral (
    select count(*)::int as members from public.chat_members x
    where x.chat_id = c.id and x.left_at is null and auth_hooks.person_has_access(x.person_id)) n
  cross join lateral (
    select count(*)::int as unread from (
      select 1 from public.chat_messages x
      where x.chat_id = c.id and x.kind = 'message' and x.removed_at is null and x.author_id <> m.person_id
        and x.created_at > coalesce(m.last_read_at, case when c.kind = 'group' then m.joined_at else '-infinity' end)
      limit 100) x) u
  left join (
    select n.record_id, true as unread, bool_or(n.kind = 'chat_mention') as mention from public.notifications n
    where n.recipient_id = public.current_person_id() and n.record_type = 'chat' and n.read_at is null and n.done_at is null
    group by 1) t on t.record_id = c.id
  left join lateral (
    select x.author_id, x.body, x.removed_at from public.chat_messages x
    where x.chat_id = c.id and x.kind = 'message' order by x.created_at desc, x.id desc limit 1) l on true
  left join lateral (
    select p.id, coalesce(p.display_name, p.full_name) as name, p.role, d.name as department, p.avatar_url, auth_hooks.person_has_access(p.id) as here
    from public.chat_members x join public.people p on p.id = x.person_id left join public.departments d on d.id = p.department_id
    where c.kind = 'direct' and x.chat_id = c.id and x.person_id <> m.person_id) o on true
  where m.person_id = public.current_person_id() and m.left_at is null
    and (p_chat_id is null and (c.kind = 'group' or c.last_message_at is not null or m.last_read_at is not null) or c.id = p_chat_id)
  order by coalesce(c.last_message_at, c.created_at) desc, c.id
  limit least(greatest(coalesce(p_limit, 300), 1), 500);
$$;
comment on function public.my_chats(uuid, int) is 'P5-CHAT: the chats the signed-in person is in, with the last message and how many are unread.';

create function public.chat_people(p_chat_id uuid)
  returns table (person_id uuid, name text, role public.app_role, department text, avatar_url text, is_owner boolean, here boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, coalesce(p.display_name, p.full_name), p.role, d.name, p.avatar_url, coalesce(p.id = private.chat_owner(p_chat_id), false),
         auth_hooks.person_has_access(p.id)
  from public.chat_members m join public.people p on p.id = m.person_id left join public.departments d on d.id = p.department_id
  where m.chat_id = p_chat_id and m.left_at is null and public.can_see_chat(p_chat_id)
  order by 6 desc, 2, 1;
$$;
comment on function public.chat_people(uuid) is 'P5-CHAT: who is in a chat now, for somebody who is in it.';

-- ---- G. files ----------------------------------------------------------------------------------------
-- As on remarks (07_threads K, 07_attachment_check): chat/<chat id>/<uuid>/<file name> in the private bucket, 25 MB, the type
-- confirmed by attachment-check. A file opens for who is in the chat now, while a message that was not removed carries it.
create function public.can_upload_chat_file(p_name text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_name is null or p_name !~ ('^chat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
                                  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]{1,200}$') then
    return false;
  end if;
  return public.can_write_chat(split_part(p_name, '/', 2)::uuid);
end $$;
create function public.can_read_chat_file(p_name text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.attachments a
                 join public.chat_messages m on m.chat_id = a.record_id and m.attachments is not null and m.removed_at is null
                                            and m.attachments @> jsonb_build_array(jsonb_build_object('path', a.storage_path))
                 where a.record_type = 'chat' and a.storage_path = p_name and a.removed_at is null
                   and a.checked_mime is not null and a.checked_mime = a.mime and public.can_see_chat(a.record_id));
$$;
create function public.can_attach_to_chat(p_chat_id uuid, p_path text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_chat_id is not null and split_part(p_path, '/', 2) = p_chat_id::text and public.can_upload_chat_file(p_path)
    and exists (select 1 from storage.objects o where o.bucket_id = 'attachments' and o.name = p_path and public.is_my_upload(o.owner_id))
    and not exists (select 1 from public.attachments a where a.storage_path = p_path), false);
$$;
-- The row of a file: as the file, and for its uploader before it is sent.
create function public.can_see_chat_attachment(p_chat_id uuid, p_path text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_see_chat(p_chat_id) and (public.can_read_chat_file(p_path) or exists (
    select 1 from storage.objects o where o.bucket_id = 'attachments' and o.name = p_path and public.is_my_upload(o.owner_id)));
$$;
comment on function public.can_upload_chat_file(text) is 'Storage: may the caller upload this object name (chat/<chat>/<uuid>/<file>)?';
comment on function public.can_read_chat_file(text) is 'Storage: a file of a chat, for who is in it now, while a message carries it.';
comment on function public.can_attach_to_chat(uuid, text) is 'attachments insert: the caller''s own upload in this chat''s folder, not attached yet.';
comment on function public.can_see_chat_attachment(uuid, text) is 'attachments select: the row of a chat''s file, as the file, and for its uploader.';

alter policy attachments_select on public.attachments
  using (removed_at is null and case when record_type = 'chat' then (select public.can_see_chat_attachment(record_id, storage_path))
                                     else (select public.can_see_record(record_type, record_id)) end);
alter policy attachments_insert on public.attachments
  with check (size_bytes is not null and size_bytes between 1 and 26214400
              and (record_type = 'thread' and (select public.can_attach_to_thread(record_id, storage_path))
                   or record_type = 'chat' and (select public.can_attach_to_chat(record_id, storage_path))));
create policy attachments_bucket_chat_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (select public.can_upload_chat_file(name)));
create policy attachments_bucket_chat_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and ((select public.can_read_chat_file(name))
              or ((select public.is_my_upload(owner_id)) and (select public.can_upload_chat_file(name)))));
select pg_temp.patch_chats('private.guard_attachment_insert()', 'or new.record_type is distinct from ''thread'' then',
                           'or new.record_type is null or new.record_type not in (''thread'', ''chat'') then');

-- ---- H. notices --------------------------------------------------------------------------------------
-- threads.notify asks this for each recipient. can_see_thread_record does not know chats, so no remark can stand on one, and
-- can_see_record says no: the digest leaves out what it cannot open (delivery.held_back).
select pg_temp.patch_chats('threads.person_sees(uuid,text,uuid,text)', 'else public.can_see_thread_record(p_record_type, p_record_id, p_page_key) end;',
                           'when p_record_type = ''chat'' then public.can_see_chat(p_record_id)
                     else public.can_see_thread_record(p_record_type, p_record_id, p_page_key) end;');
-- What waits to be sent is asked again: still in the chat, and not muted since. And no email, whatever the settings say.
select pg_temp.patch_chats('delivery.plan(public.notifications,text,timestamptz)', '  if p_channel = ''push'' then
', '  if p_n.record_type = ''chat'' then
    if p_channel <> ''push'' then
      o_detail := ''off'';
      return;
    end if;
    if not exists (select 1 from public.chat_members m
                   where m.chat_id = p_n.record_id and m.person_id = p_n.recipient_id and m.left_at is null) then
      o_detail := ''no_access'';
      return;
    end if;
    if p_n.kind = ''chat_message'' and exists (select 1 from public.chat_members m
                   where m.chat_id = p_n.record_id and m.person_id = p_n.recipient_id and m.muted) then
      o_detail := ''muted'';
      return;
    end if;
  end if;
  if p_channel = ''push'' then
');

-- The limits on what goes to phones. One message in a group is a push to each of its people, so chats have limits of their
-- own and count nowhere else: neither do they use up the pushes about remarks, tasks and approvals, nor the other way round.
-- 30 an hour from one person to one other, 60 an hour to one person, and 600 an hour and 3,000 a day from one person:
-- six rounds an hour in a group of 100.
create function delivery.chat_pushes(p_self uuid, p_now timestamptz, p_window interval, p_to uuid default null, p_by uuid default null) returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.notifications m
  where m.record_type = 'chat' and m.id <> p_self and (p_to is null or m.recipient_id = p_to) and (p_by is null or m.actor_id = p_by)
    and (p_to is not null or p_by is not null)
    and m.created_at > p_now - p_window - interval '8 days' and m.created_at <= p_now
    and (m.push_state = 'sending' or m.push_sent_at > p_now - p_window);
$$;
comment on function delivery.chat_pushes(uuid, timestamptz, interval, uuid, uuid) is
  'P5-CHAT: pushes about chats to a person, from a person, or both, in the time before p_now, but for p_self.';
select pg_temp.patch_chats('delivery.recent_to(text,uuid,uuid,timestamptz,text,boolean,uuid)', 'and (p_group is null or m.group_key = p_group)',
  'and case when p_group is null then m.record_type is distinct from ''chat'' else m.group_key = p_group end');
select pg_temp.patch_chats('delivery.recent_by(text,uuid,uuid,timestamptz,interval)', 'where m.actor_id = p_actor and m.id <> p_self',
  'where m.actor_id = p_actor and m.id <> p_self and m.record_type is distinct from ''chat''');
select pg_temp.patch_chats('delivery.plan(public.notifications,text,timestamptz)', '  -- P5-T01 (M-2): the ceiling holds back what people write.',
'  if p_n.record_type = ''chat'' then
    if delivery.chat_pushes(p_n.id, p_now, interval ''1 hour'', p_n.recipient_id) >= 60
       or delivery.chat_pushes(p_n.id, p_now, interval ''1 hour'', p_n.recipient_id, p_n.actor_id) >= 30 then
      o_detail := ''rate_limited'';
    elsif delivery.chat_pushes(p_n.id, p_now, interval ''1 hour'', null, p_n.actor_id) >= 600
       or delivery.chat_pushes(p_n.id, p_now, interval ''24 hours'', null, p_n.actor_id) >= 3000 then
      o_detail := ''actor_limited'';
    else
      o_action := ''send'';
      o_detail := null;
    end if;
    return;
  end if;
  -- P5-T01 (M-2): the ceiling holds back what people write.');

-- BEGIN spec/notification_kinds.sql
-- Generated by spec/spec.py from NOTIFS. Do not edit by hand. A migration copies this file verbatim;
-- supabase/tests/schema/01_notification_kinds.test.sql pins the database to the same list.
-- Needs schemas threads (P1-T09) and delivery (P1-T12).

-- Kind, default priority (null = the caller passes it: alert_raised goes by severity) and whether a
-- person may mute it. 32 kinds.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', 'normal'::public.notif_priority, true),
    ('access_requested', 'normal'::public.notif_priority, true),
    ('alert_auto_resolved', 'normal'::public.notif_priority, true),
    ('alert_escalated', 'high'::public.notif_priority, false),
    ('alert_raised', null::public.notif_priority, false),
    ('call_claim_needed', 'high'::public.notif_priority, false),
    ('chat_mention', 'high'::public.notif_priority, false),
    ('chat_message', 'normal'::public.notif_priority, true),
    ('daily_update_reminder', 'low'::public.notif_priority, true),
    ('deal_amount', 'normal'::public.notif_priority, false),
    ('decision_needed', 'high'::public.notif_priority, false),
    ('digest', 'low'::public.notif_priority, true),
    ('issue_assigned', 'high'::public.notif_priority, false),
    ('meeting_conflict', 'high'::public.notif_priority, false),
    ('meeting_invite', 'normal'::public.notif_priority, true),
    ('new_joiner', 'normal'::public.notif_priority, true),
    ('remark_assigned', 'high'::public.notif_priority, false),
    ('remark_done_check', 'high'::public.notif_priority, false),
    ('remark_escalation', 'critical'::public.notif_priority, false),
    ('remark_mention', 'high'::public.notif_priority, false),
    ('remark_overdue', 'high'::public.notif_priority, false),
    ('remark_reopened', 'high'::public.notif_priority, false),
    ('remark_reply', 'normal'::public.notif_priority, true),
    ('remark_resolved', 'low'::public.notif_priority, true),
    ('role_changed', 'high'::public.notif_priority, false),
    ('setup_request', 'high'::public.notif_priority, false),
    ('task_approved', 'low'::public.notif_priority, true),
    ('task_assigned', 'normal'::public.notif_priority, true),
    ('task_due_soon', 'normal'::public.notif_priority, true),
    ('task_returned', 'high'::public.notif_priority, false),
    ('task_submitted', 'normal'::public.notif_priority, true),
    ('welcome', 'normal'::public.notif_priority, false);
$$;

-- Default channels per kind (in-app is always on): push, email (now, if_unread, digest, none or
-- by_severity) and WhatsApp (critical items only, for people who opted in).
create or replace function delivery.kind_channels()
  returns table (kind text, push boolean, email text, whatsapp boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', true, 'if_unread', false),
    ('access_requested', true, 'if_unread', false),
    ('alert_auto_resolved', true, 'if_unread', false),
    ('alert_escalated', true, 'now', true),
    ('alert_raised', true, 'by_severity', true),
    ('call_claim_needed', true, 'now', false),
    ('chat_mention', true, 'none', false),
    ('chat_message', true, 'none', false),
    ('daily_update_reminder', true, 'none', false),
    ('deal_amount', true, 'if_unread', false),
    ('decision_needed', true, 'now', false),
    ('digest', false, 'now', false),
    ('issue_assigned', true, 'if_unread', false),
    ('meeting_conflict', true, 'now', false),
    ('meeting_invite', true, 'none', false),
    ('new_joiner', true, 'if_unread', false),
    ('remark_assigned', true, 'if_unread', false),
    ('remark_done_check', true, 'if_unread', false),
    ('remark_escalation', true, 'now', true),
    ('remark_mention', true, 'if_unread', false),
    ('remark_overdue', true, 'now', false),
    ('remark_reopened', true, 'if_unread', false),
    ('remark_reply', true, 'digest', false),
    ('remark_resolved', false, 'none', false),
    ('role_changed', true, 'now', false),
    ('setup_request', true, 'if_unread', false),
    ('task_approved', false, 'none', false),
    ('task_assigned', true, 'if_unread', false),
    ('task_due_soon', true, 'none', false),
    ('task_returned', true, 'if_unread', false),
    ('task_submitted', true, 'if_unread', false),
    ('welcome', false, 'now', false);
$$;
-- END spec/notification_kinds.sql

-- ---- I. live -----------------------------------------------------------------------------------------
-- "Read again", and no more: not which chat, not who. To everybody in a chat with each message of it (its lines too: who came,
-- left, renamed), and to a person whose own part changed (added, removed, read, muted), for their other windows.
select pg_temp.patch_chats('private.person_hint(uuid[],text)', 'not in (''notifications'', ''remarks'')', 'not in (''notifications'', ''remarks'', ''chats'')');
create function private.hint_chat_messages() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(array(select distinct m.person_id from public.chat_members m
                                    where m.left_at is null and m.chat_id in (select n.chat_id from new_rows n)), 'chats');
  return null;
end $$;
create function private.hint_chat_members() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(array(select distinct n.person_id from new_rows n), 'chats');
  return null;
end $$;
create trigger chat_messages_realtime_hint_insert after insert on public.chat_messages
  referencing new table as new_rows for each statement execute function private.hint_chat_messages();
create trigger chat_messages_realtime_hint_update after update on public.chat_messages
  referencing new table as new_rows for each statement execute function private.hint_chat_messages();
create trigger chat_members_realtime_hint_insert after insert on public.chat_members
  referencing new table as new_rows for each statement execute function private.hint_chat_members();
create trigger chat_members_realtime_hint_update after update on public.chat_members
  referencing new table as new_rows for each statement execute function private.hint_chat_members();

-- ---- J. the audit log --------------------------------------------------------------------------------
-- The Founder and the Portal Admin read it, so chats are not in it: neither what was said nor who talks to whom. Who came, left
-- and renamed stands in the chat itself. (The row of a file is logged as every attachment is, and
-- can_read_audit_content shows it to nobody: no role reads the content of a "chat" record.)
select pg_temp.patch_chats('audit.excluded_tables()', 'calendar_busy,sheet_rows}', 'calendar_busy,sheet_rows,chats,chat_members,chat_messages}');
select audit.attach_all();

-- ---- grants ------------------------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'private'::regnamespace
             and p.proname in ('my_chat_ids', 'chat_owner', 'not_in_chat', 'chat_too_fast', 'guard_chat_message', 'tell_chat',
                               'work_chat_message', 'chat_line', 'chat_name', 'names_of', 'chat_people_ok', 'may_start_chat', 'my_group',
                               'out_of_chat', 'hint_chat_messages', 'hint_chat_members') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  revoke all on function delivery.chat_pushes(uuid, timestamptz, interval, uuid, uuid) from public, anon, authenticated, service_role;
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('can_see_chat', 'can_write_chat', 'start_direct_chat', 'start_group_chat', 'rename_chat', 'add_to_chat', 'remove_from_chat', 'leave_chat',
                               'hand_over_chat', 'mark_chats_read', 'mark_chat_unread', 'my_chats', 'chat_people', 'can_upload_chat_file',
                               'can_read_chat_file', 'can_attach_to_chat', 'can_see_chat_attachment') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- What the policies and the guard ask as the caller.
grant execute on function private.my_chat_ids(), private.not_in_chat(uuid, uuid[]), private.chat_too_fast() to authenticated;
