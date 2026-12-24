-- P1-T07 (P1-T10 review L-2): the server checks an attached file's real type, not only the type the
-- uploader declared.
--
-- Before: the browser sniffed the first bytes (web/src/components/threads/mime.ts), but the database took
-- attachments.mime from the stored object's metadata, which is the Content-Type the uploader declared. A
-- direct Storage API call could store HTML or SVG declared as image/png.
--
-- Now:
--   1. attachments.checked_mime (spec, [filled by: sys]) is the type the attachment-check edge function
--      read from the file's first bytes (supabase/functions/attachment-check, _shared/sniff.ts, the same
--      rules as mime.ts). The function reads the bytes with the uploader's own token (Storage RLS: only
--      the uploader reads a file nobody else can yet) and writes checked_mime with the service role, only
--      when the sniffed type equals the declared mime. A signed-in caller never writes it: the insert
--      guard clears it, and attachments_update is false for everyone.
--   2. A remark's readers read a file through Storage only once it is checked (can_read_thread_file).
--      Its uploader still reads it (the bucket select policy's own-upload branch) while it can be attached.
--   3. A message attaches a file by path only once it is checked (trigger thread_messages_21_attachment).
-- A file whose bytes do not match stays unchecked: only its uploader reads it, and it is never attached.

-- ---- 1. the column ---------------------------------------------------------------------------------------
alter table public.attachments add column checked_mime text;
comment on column public.attachments.checked_mime is 'Type read from the file''s first bytes by the attachment-check function (P1-T07); null until checked [filled by: sys]';

-- 07_threads' insert guard, with checked_mime cleared for a signed-in insert.
create or replace function private.guard_attachment_insert() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_meta jsonb;
begin
  if current_user <> 'authenticated' or new.record_type is distinct from 'thread' then
    return new;
  end if;
  select o.metadata into v_meta
  from storage.objects o
  where o.bucket_id = 'attachments' and o.name = new.storage_path and public.is_my_upload(o.owner_id);
  new.mime := left(v_meta ->> 'mimetype', 200);
  new.size_bytes := case when (v_meta ->> 'size') ~ '^[0-9]{1,15}$' then (v_meta ->> 'size')::bigint end;
  new.name := left(btrim(coalesce(new.name, '')), 200);
  new.checked_mime := null;  -- P1-T07: only the attachment-check function (service role) sets it
  return new;
end $$;
revoke all on function private.guard_attachment_insert() from public, anon, authenticated;

-- ---- 2. readers read only checked files ----------------------------------------------------------------
create or replace function public.can_read_thread_file(p_name text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(exists (select 1 from public.attachments a
                          where a.record_type = 'thread' and a.storage_path = p_name
                            and a.checked_mime is not null and a.checked_mime = a.mime
                            and public.can_see_thread(a.record_id)), false);
$$;
comment on function public.can_read_thread_file(text) is
  'storage select: an attached file of a remark the caller reads, once attachment-check has confirmed its type (P1-T07).';

-- ---- 3. messages attach only checked files -------------------------------------------------------------
-- Runs after thread_messages_20_guard (name order), which has already shaped and checked the list and
-- refused a path that is not an attachment of this remark.
create or replace function private.guard_message_attachments_checked() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or new.attachments is null or jsonb_typeof(new.attachments) <> 'array' then
    return new;
  end if;
  if exists (select 1 from jsonb_array_elements(new.attachments) e
             where e ? 'path'
               and not exists (select 1 from public.attachments x
                               where x.record_type = 'thread' and x.record_id = new.thread_id
                                 and x.storage_path = e ->> 'path'
                                 and x.checked_mime is not null and x.checked_mime = x.mime)) then
    raise exception using errcode = '22023',
      message = 'This file''s type has not been confirmed. Upload it again (docs/03 §2)';
  end if;
  return new;
end $$;
comment on function private.guard_message_attachments_checked() is
  'P1-T07 (P1-T10 L-2): a message attaches a file only after attachment-check confirmed its type (attachments.checked_mime = mime).';
revoke all on function private.guard_message_attachments_checked() from public, anon, authenticated;
create trigger thread_messages_21_attachment before insert on public.thread_messages
  for each row execute function private.guard_message_attachments_checked();
