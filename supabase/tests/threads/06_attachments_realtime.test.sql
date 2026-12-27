-- P1-T09: files on remarks (private bucket, storage RLS, the attachments insert path) and realtime topics.
-- Remark 1: an instruction on task KG-1001 by the TL (readers: Founder, BH, DMH, AM, TL, Employee).
-- Storage uploads are simulated by inserting storage.objects rows as postgres, owned by the uploader.
begin;
select plan(23);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
create function pg_temp.say(p uuid, att text) returns text language sql as $$
  select pg_temp.act(p, format($q$ insert into public.thread_messages (thread_id, author_id, body, attachments)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'See attached', %L::jsonb) $q$, att));
$$;

select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions') $q$)],
  array['ok', 'ok'], 'the TL raises remark 1 on KG-1001');

-- The Employee uploads brief.pdf to the remark's folder; the TL uploads notes.pdf (simulated uploads).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf',
   'a0000000-0000-4000-8000-000000000010', '{"mimetype": "application/pdf", "size": 1234}'),
  ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf',
   'a0000000-0000-4000-8000-000000000009', '{"mimetype": "application/pdf", "size": 2048}');

-- ---- storage.objects --------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ select 1 from storage.objects where bucket_id = 'attachments' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 1 1 0 0 0 0'), 'storage: before attaching, each uploader reads only their own file');
select is(pg_temp.matrix($q$ insert into storage.objects (bucket_id, name, owner_id)
    values ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0b000000-0000-4000-8000-000000000001/x.pdf', (select auth.uid())::text) $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'), 'storage upload: readers of the remark, into its folder (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into storage.objects (bucket_id, name, owner_id)
    values ('attachments', 'brand/b0000000-0000-4000-8000-000000000001/x.pdf', (select auth.uid())::text) $q$),
  pg_temp.everyone('42501'), 'storage upload: nowhere but thread/<remark>/<uuid>/<file>');
select is(pg_temp.matrix($q$ insert into storage.objects (bucket_id, name, owner_id)
    values ('attachments', 'thread/09000000-0000-4000-8000-000000000099/0b000000-0000-4000-8000-000000000001/x.pdf', (select auth.uid())::text) $q$),
  pg_temp.everyone('42501'), 'storage upload: not into the folder of a remark that does not exist');

-- ---- attachments insert path ------------------------------------------------------------------------
select is(pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf', 'brief.pdf') $q$),
  'ok', 'the Employee attaches their upload to the remark');
select results_eq(
  $$ select a.mime, a.size_bytes from public.attachments a where a.name = 'brief.pdf' $$,
  $$ values ('application/pdf'::text, 1234::bigint) $$, 'type and size come from the stored object, not from the browser');
-- P1-T07 (P1-T10 L-2): the declared type is not trusted until the attachment-check function has read the
-- file's first bytes. Until then only the uploader reads the file, no message attaches it, and a
-- signed-in caller cannot mark it checked.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$
    with i as (insert into public.attachments (record_type, record_id, storage_path, name, checked_mime)
               values ('thread', '09000000-0000-4000-8000-000000000001',
                       'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf',
                       'notes.pdf', 'application/pdf')
               returning checked_mime)
    select 1 from i where checked_mime is null $q$),
  '42501', 'attachments insert: a signed-in caller cannot send checked_mime (no INSERT on the column since P1-T07 round 2, security L-1; only the check function sets it)');
select is(pg_temp.matrix($q$ select 1 from storage.objects where name like '%/brief.pdf' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'storage: an attached file not yet checked is read by its uploader only');
select is(pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "brief.pdf", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf"}]'),
  '22023: This file''s type has not been confirmed. Upload it again (docs/03 §2)',
  'message attachments: a file whose type is not confirmed cannot be attached');
-- The attachment-check function found the bytes to be a PDF, as declared (service role write).
update public.attachments set checked_mime = mime where name = 'brief.pdf';
select is(pg_temp.matrix($q$ select 1 from public.attachments where record_type = 'thread' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'attachments of a remark: its readers (can_see_record(''thread'')) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 from storage.objects where name like '%/brief.pdf' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'storage: an attached file is read by the remark''s readers (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf', 'notes.pdf') $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'attachments insert: only the uploader attaches their file');
select is(pg_temp.matrix($q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf', 'again.pdf') $q$),
  pg_temp.everyone('42501'), 'attachments insert: a file is attached once');
select is(pg_temp.matrix($q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('task', 'd0000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf', 'notes.pdf') $q$),
  pg_temp.everyone('42501'), 'attachments insert: other record types stay closed (their own tasks open them)');

-- ---- attachments on messages ------------------------------------------------------------------------
select is(array[
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "brief.pdf", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf"},
      {"name": "Reference", "url": "https://example.com/brief"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "notes.pdf", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009', '[{"name": "Reference", "url": "http://example.com/brief"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "a", "url": "https://a.example"}, {"name": "b", "url": "https://b.example"}, {"name": "c", "url": "https://c.example"}, {"name": "d", "url": "https://d.example"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009', '[{"name": "x", "url": "https://x.example", "path": "y"}]')],
  array['ok', '22023: Upload the file to this remark first (docs/03 §2)', '22023: An attached link starts with https:// (docs/03 §2)',
        '22023: A message has up to 3 attachments (docs/03 §2)', '22023: Each attachment is {name, url} or {name, path} (docs/03 §2)'],
  'message attachments: an attached file of this remark or an https link, at most 3');

select is(array[
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "brief.pdf", "url": "https://abcd.supabase.co/storage/v1/object/sign/attachments/thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf?token=x"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "brief.pdf", "url": "https://abcd.supabase.co/storage/v1/object/public/attachments/brief.pdf"}]'),
  pg_temp.say('a0000000-0000-4000-8000-000000000009',
    '[{"name": "brief.png", "url": "https://abcd.supabase.co/STORAGE/v1/render/image/sign/attachments/brief.png?token=x"}]')],
  array['22023: Attach the file instead of a link to it (docs/03 §2)', '22023: Attach the file instead of a link to it (docs/03 §2)',
        '22023: Attach the file instead of a link to it (docs/03 §2)'],
  'message attachments: no link into Storage (signed URLs outlive sign-out; files are kept by path and signed when shown)');

-- ---- realtime topics --------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ select 1 where public.can_use_realtime_topic('thread:09000000-0000-4000-8000-000000000001') $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'realtime: thread:<remark> is open to the remark''s readers (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 where public.can_use_realtime_topic('thread:09000000-0000-4000-8000-000000000001:x')
    or public.can_use_realtime_topic('THREAD:09000000-0000-4000-8000-000000000001')
    or public.can_use_realtime_topic('brand:b0000000-0000-4000-8000-000000000001')
    or public.can_use_realtime_topic('thread:') or public.can_use_realtime_topic(null) $q$),
  pg_temp.everyone('0'), 'realtime: any other topic is closed to everyone');
select is(
  (select count(*)::int from pg_policies p
   where p.schemaname = 'realtime' and p.tablename = 'messages' and p.policyname like 'thread\_topics\_%'
     and p.roles = '{authenticated}'
     and coalesce(p.qual, p.with_check) ~ 'can_use_realtime_topic' and coalesce(p.qual, p.with_check) ~ 'topic\(\)'
     and coalesce(p.qual, p.with_check) ~ 'broadcast' and coalesce(p.qual, p.with_check) ~ 'presence'),
  2, 'realtime.messages: both policies (receive, send) check the topic with can_use_realtime_topic, broadcast and presence only');
select is(pg_temp.matrix($q$ select 1 from public.thread_messages $q$),
  pg_temp.want('2 2 2 2 0 0 0 2 2 2 0 0 0 0'),
  'postgres changes on thread_messages (the first message and the one with attachments) reach only the readers (RLS on the table) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ select 1 from public.notifications $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 2 0 0 0 0'),
  'postgres changes on notifications (assigned, then the reply) reach only the recipient (the owner)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update storage.objects set name = 'thread/x' where bucket_id = 'attachments' $q$),
  '0', 'storage: nobody renames or replaces a file (no update policy)');

select * from finish();
rollback;
