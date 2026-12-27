-- P1-T09 after sign-out (P1-T06r QA and security I-2). NEEDS P1-T06r's current_person_id() (migration
-- 13b_session_check, on p1-foundation since 332975f): a token's session_id counts only while auth.sessions
-- still has it. p1-t09 merges p1-foundation before apply; until then this file fails by design.
--
-- The Employee and the TL sign in (auth user, session, refresh token, as auth/auth_hook makes them). The TL
-- raises remark T1 on KG-1001 and attaches notes.pdf; the Employee has uploaded brief.pdf and not attached
-- it yet. Then the Employee signs out (the session row is deleted, as POST /auth/v1/logout does) and the
-- same token is tried again on storage, the attachments path, realtime topics and the published tables.
begin;
select plan(9);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at)
values ('a0000000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'pgtap-p1t09-sessions.tl@example.test', now(), '{"provider": "google", "providers": ["google"]}', '{}', now(), now()),
       ('a0000000-0000-4000-8000-000000000010', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'pgtap-p1t09-sessions.emp@example.test', now(), '{"provider": "google", "providers": ["google"]}', '{}', now(), now());
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('0c000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000009', now(), now()),
  ('0c000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', now(), now());
insert into auth.refresh_tokens (token, user_id, revoked, session_id, created_at, updated_at) values
  ('p1t09sessions00000000000009', 'a0000000-0000-4000-8000-000000000009', false, '0c000000-0000-4000-8000-000000000009', now(), now()),
  ('p1t09sessions00000000000010', 'a0000000-0000-4000-8000-000000000010', false, '0c000000-0000-4000-8000-000000000010', now(), now());

create temp table tokens (who text primary key, claims text not null) on commit drop;
insert into tokens values
  ('tl', '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated", "session_id": "0c000000-0000-4000-8000-000000000009"}'),
  ('emp', '{"sub": "a0000000-0000-4000-8000-000000000010", "role": "authenticated", "session_id": "0c000000-0000-4000-8000-000000000010"}');
grant select on tokens to authenticated;

-- Run q with that person's token as authenticated: the row count, or the SQLSTATE; always undone.
create function pg_temp.run_t(who text, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', (select t.claims from pg_temp.tokens t where t.who = run_t.who), true);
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
-- Run q with that person's token as authenticated and keep its effect; 'ok' or the error.
create function pg_temp.act_t(who text, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', (select t.claims from pg_temp.tokens t where t.who = act_t.who), true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- What a token reaches, in one line: storage files, the realtime topic, messages, notifications, remarks.
create function pg_temp.reach(who text) returns text language sql as $$
  select 'files ' || pg_temp.run_t(who, $q$ select 1 from storage.objects where bucket_id = 'attachments' $q$)
      || ' | topic ' || pg_temp.run_t(who, $q$ select 1 where public.can_use_realtime_topic('thread:09000000-0000-4000-8000-000000000001') $q$)
      || ' | messages ' || pg_temp.run_t(who, $q$ select 1 from public.thread_messages $q$)
      || ' | notifications ' || pg_temp.run_t(who, $q$ select 1 from public.notifications $q$)
      || ' | remarks ' || pg_temp.run_t(who, $q$ select 1 from public.threads $q$);
$$;

select is(array[
  pg_temp.act_t('tl', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act_t('tl', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions') $q$)],
  array['ok', 'ok'], 'the TL (signed in) raises remark 1 on KG-1001; the Employee is told');

-- Uploads (simulated as Storage writes them: owner_id is the uploader's auth user id).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf',
   'a0000000-0000-4000-8000-000000000010', '{"mimetype": "application/pdf", "size": 1234}'),
  ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf',
   'a0000000-0000-4000-8000-000000000009', '{"mimetype": "application/pdf", "size": 2048}');
select is(pg_temp.act_t('tl', $q$ insert into public.attachments (record_type, record_id, storage_path, name)
    values ('thread', '09000000-0000-4000-8000-000000000001',
            'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000002/notes.pdf', 'notes.pdf') $q$),
  'ok', 'the TL attaches notes.pdf; the Employee''s brief.pdf is uploaded, not attached');
-- The attachment-check function confirms notes.pdf's type (it writes checked_mime with the service role;
-- P1-T07, P1-T10 L-2): only then do the remark's readers read it.
update public.attachments set checked_mime = mime where name = 'notes.pdf';

select is(array[pg_temp.reach('emp'), pg_temp.reach('tl')],
  array['files 2 | topic 1 | messages 1 | notifications 1 | remarks 1',
        'files 1 | topic 1 | messages 1 | notifications 0 | remarks 1'],
  'signed in: the Employee reads both files (own upload, attached file), the topic, the message, their notification');

-- ---- the Employee signs out ---------------------------------------------------------------------------
delete from auth.refresh_tokens where session_id = '0c000000-0000-4000-8000-000000000010';
delete from auth.sessions where id = '0c000000-0000-4000-8000-000000000010';

select is(pg_temp.reach('emp'),
  'files 0 | topic 0 | messages 0 | notifications 0 | remarks 0',
  'signed out, same token: no file (not even their own upload), no realtime topic, no message, notification or remark');
select is(pg_temp.run_t('emp', $q$ select 1 from storage.objects
    where name = 'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf' $q$),
  '0', 'signed out: the uploader cannot read their own file (P1-T06r QA)');
select is(array[pg_temp.act_t('emp', $q$ insert into public.attachments (record_type, record_id, storage_path, name)
                  values ('thread', '09000000-0000-4000-8000-000000000001',
                          'thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf', 'brief.pdf') $q$),
                pg_temp.run_t('emp', $q$ insert into storage.objects (bucket_id, name, owner_id)
                  values ('attachments', 'thread/09000000-0000-4000-8000-000000000001/0b000000-0000-4000-8000-000000000001/x.pdf',
                          'a0000000-0000-4000-8000-000000000010') $q$)],
  array['42501: new row violates row-level security policy for table "attachments"', '42501'],
  'signed out: cannot attach their upload or upload another file');
select is(array[pg_temp.run_t('emp', $q$ insert into public.thread_messages (thread_id, author_id, body)
                  values ('09000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'Still here?') $q$),
                pg_temp.run_t('emp', $q$ select 1 from public.thread_badges_for('[{"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000001"}]') b
                  where b.open_count > 0 $q$),
                pg_temp.run_t('emp', $q$ select 1 from public.thread_mention_check('task', 'd0000000-0000-4000-8000-000000000001', null,
                  '{a0000000-0000-4000-8000-000000000009}') $q$)],
  array['42501', '0', '0'], 'signed out: no reply, no badge counts, no mention answers');

select is(pg_temp.reach('tl'),
  'files 1 | topic 1 | messages 1 | notifications 0 | remarks 1',
  'control: the TL''s live session is unaffected');
-- Signing out is not losing access: notify() checks a recipient as themself with claims that carry no
-- session_id (08_claims #13), so a signed-out person who still has access is still told. Reading what
-- they were told needs a live session (above).
create function pg_temp.count_q(q text) returns text language plpgsql as $$
declare
  n bigint;
begin
  execute q into n;
  return n::text;
end $$;
select is(array[pg_temp.act_t('tl', $q$ insert into public.thread_messages (thread_id, author_id, body)
                  values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Any news?') $q$),
                pg_temp.count_q($q$ select count(*) from public.notifications n
                  where n.recipient_id = 'a0000000-0000-4000-8000-000000000010' and n.kind = 'remark_reply' $q$)],
  array['ok', '1'], 'the TL replies: the signed-out Employee is still notified (they read it after signing in again)');

select * from finish();
rollback;
