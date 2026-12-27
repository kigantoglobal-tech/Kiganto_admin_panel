-- P1-T07 (P1-T10 review L-2): an attached file counts only once the attachment-check function confirmed its type.
-- Remark 1 on task KG-1001 by the TL (readers: Founder, BH, DMH, AM, TL, Employee). Storage uploads are simulated
-- as storage.objects rows; the function's service-role write is simulated as service_role.
begin;
select plan(15);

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

select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  'ok', 'the TL raises remark 1 on KG-1001');

-- The Employee uploads page.png, declared image/png (what the bytes are is for the function to find out).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png',
   'a0000000-0000-4000-8000-000000000010', '{"mimetype": "image/png", "size": 1234}');
create temp view att as
  select a.mime, a.checked_mime from public.attachments a where a.name = 'page.png';

-- ---- the column and who writes it ---------------------------------------------------------------------
select is(col_description('public.attachments'::regclass,
            (select attnum from pg_attribute where attrelid = 'public.attachments'::regclass and attname = 'checked_mime')),
  'Type read from the file''s first bytes by the attachment-check function (P1-T07); null until checked [filled by: sys]',
  'attachments.checked_mime: filled by the system (spec)');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.attachments (record_type, record_id, storage_path, name, checked_mime)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png', 'page.png', 'image/png') $q$),
  '42501: permission denied for table attachments',
  'a signed-in insert that sends checked_mime is refused: no INSERT on that column (P1-T07 round 2, security L-1)');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png', 'page.png') $q$),
  'ok', 'the Employee attaches their upload as the panel does (no checked_mime)');
select results_eq($$ select mime, checked_mime from att $$, $$ values ('image/png'::text, null::text) $$,
  'the declared type is not confirmed: checked_mime is null (the insert guard also clears it, defence in depth)');
select is(pg_temp.matrix($q$ update public.attachments set checked_mime = mime where name = 'page.png' $q$),
  pg_temp.everyone('42501'), 'nobody signed in can mark a file checked (no UPDATE grant on attachments since P1-T07 round 2, security M-1)');

-- ---- until checked: only the uploader reads it, no message attaches it ---------------------------------
select is(pg_temp.matrix($q$ select 1 from storage.objects where name like '%/page.png' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'storage: an unchecked attached file is read by its uploader only');
select is(pg_temp.say('a0000000-0000-4000-8000-000000000010',
    '[{"name": "page.png", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png"}]'),
  '22023: This file''s type has not been confirmed. Upload it again (docs/03 §2)',
  'message: an unchecked file cannot be attached');
select is(pg_temp.say('a0000000-0000-4000-8000-000000000010', '[{"name": "Brief", "url": "https://docs.example.test/brief"}]'),
  'ok', 'message: a link needs no check');

-- ---- a check that read another type (defence: checked_mime must equal mime) ---------------------------
set local role service_role;
update public.attachments set checked_mime = 'application/pdf' where name = 'page.png';
reset role;
select is(array[pg_temp.matrix($q$ select 1 from storage.objects where name like '%/page.png' $q$),
                pg_temp.say('a0000000-0000-4000-8000-000000000010',
                  '[{"name": "page.png", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png"}]')],
  array[pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), '22023: This file''s type has not been confirmed. Upload it again (docs/03 §2)'],
  'a checked type other than the declared one confirms nothing');

-- ---- confirmed by the function (service role) -----------------------------------------------------------
set local role service_role;
update public.attachments set checked_mime = mime where name = 'page.png';
reset role;
select results_eq($$ select mime, checked_mime from att $$, $$ values ('image/png'::text, 'image/png'::text) $$,
  'the service role (the attachment-check function) sets checked_mime');
select is(pg_temp.matrix($q$ select 1 from storage.objects where name like '%/page.png' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'storage: once checked, the remark''s readers read the file (Q-35: the Operations Head too)');
select is(pg_temp.say('a0000000-0000-4000-8000-000000000010',
    '[{"name": "page.png", "path": "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/page.png"}]'),
  'ok', 'message: a checked file can be attached');

-- ---- shape ------------------------------------------------------------------------------------------------
select is(
  (select array[p.prosecdef::text, array_to_string(p.proconfig, ','),
                has_function_privilege('anon', p.oid, 'EXECUTE')::text, has_function_privilege('authenticated', p.oid, 'EXECUTE')::text]
   from pg_proc p where p.oid = 'private.guard_message_attachments_checked()'::regprocedure),
  array['false', 'search_path=public, pg_temp', 'false', 'false'],
  'guard_message_attachments_checked: security invoker, search_path set, not executable by anon or authenticated');
select is(
  (select array_agg(tg.tgname::text order by tg.tgname) from pg_trigger tg
   where tg.tgrelid = 'public.thread_messages'::regclass and not tg.tgisinternal and tg.tgname ~ '^thread_messages_2'),
  array['thread_messages_20_guard', 'thread_messages_21_attachment', 'thread_messages_22_edit'],
  'the attachment check runs right after the message guard, the rules for a correction (P5) after it (name order)');

select * from finish();
rollback;
