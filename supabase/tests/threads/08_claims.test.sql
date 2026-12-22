-- P1-T09: switching JWT claims inside definer functions (coordinator rules after the draft):
--   * set_config(..., true) only (transaction-local);
--   * the caller's claims are back before the function returns, also when the read inside fails;
--   * claims are switched only to people the migration computed, never to people an API caller named.
-- Fixture: remark T1, an instruction by the TL on task KG-1001 (owner the Employee). Readers of KG-1001:
-- Founder, BH, DMH, AM, TL, Employee.
begin;
select plan(12);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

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
-- As an API user: run a write that switches claims inside (guards, record_readers, notify), then report
-- who the session is afterwards, in the same role and transaction.
create function pg_temp.after_write(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
  v_claims text := json_build_object('sub', p, 'role', 'authenticated')::text;
begin
  perform set_config('request.jwt.claims', v_claims, true);
  execute 'set local role authenticated';
  begin
    execute q;
    res := 'ok';
  exception when others then res := sqlstate;
  end;
  res := res || ' | me ' || coalesce(public.current_person_id()::text, 'null')
             || ' | claims kept ' || (current_setting('request.jwt.claims', true) = v_claims)::text
             || ' | sub ' || coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), 'unset');
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions') $q$)],
  array['ok', 'ok'], 'the TL raises remark 1 on KG-1001');

-- ---- only transaction-local switches, in one function -----------------------------------------------
select results_eq(
  $$ select n.nspname::text collate "default" || '.' || p.proname::text collate "default",
            (select count(*)::int from regexp_matches(p.prosrc, 'set_config\(', 'g')),
            (select count(*)::int from regexp_matches(p.prosrc, 'set_config\([^;]*, true\)', 'g'))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private', 'threads') and p.prosrc ~ 'set_config\(''request\.jwt' $$,
  $$ values ('threads.person_sees', 6, 6) $$,
  'only threads.person_sees switches claims, and every set_config there is transaction-local (true)');

-- ---- person_sees puts the caller's claims back -------------------------------------------------------
do $$ begin
  perform set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
select is(array[threads.person_sees('a0000000-0000-4000-8000-000000000010', 'task', 'd0000000-0000-4000-8000-000000000001', null)::text,
                threads.person_sees('a0000000-0000-4000-8000-000000000011', 'task', 'd0000000-0000-4000-8000-000000000001', null)::text,
                public.current_person_id()::text,
                current_setting('request.jwt.claims', true),
                current_setting('request.jwt.claim.sub', true)],
  array['true', 'false', 'a0000000-0000-4000-8000-000000000009',
        '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}', ''],
  'person_sees: the Employee reads KG-1001, HR does not; afterwards the caller is the TL again, claims unchanged');

-- The read inside fails: the error reaches the caller and the caller's claims are back.
create or replace function threads.kpi_scope_type(p_id uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception using errcode = 'XT009', message = 'failing on purpose (test)';
end $$;
create function pg_temp.fails() returns text language plpgsql as $$
begin
  perform threads.person_sees('a0000000-0000-4000-8000-000000000010', 'kpi', 'a0000000-0000-4000-8000-000000000010', null);
  return 'no error';
exception when others then
  return sqlstate || ' | me ' || coalesce(public.current_person_id()::text, 'null') || ' | claims '
         || current_setting('request.jwt.claims', true);
end $$;
select is(pg_temp.fails(),
  'XT009 | me a0000000-0000-4000-8000-000000000009 | claims {"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}',
  'person_sees: when the read fails, the error is raised to the caller and the caller''s claims are back');
select is(public.current_person_id()::text, 'a0000000-0000-4000-8000-000000000009', 'and the session is still the TL');
do $$ begin perform set_config('request.jwt.claims', '', true); end $$;

-- A person without a login is not evaluated (no switch) and reads nothing.
update public.people set auth_user_id = null where id = 'a0000000-0000-4000-8000-000000000003';
select is(threads.person_sees('a0000000-0000-4000-8000-000000000003', 'task', 'd0000000-0000-4000-8000-000000000001', null),
  false, 'person_sees: a person without a login (the DMH, unlinked here) is false');

-- ---- record_readers: the people evaluated are everyone with access ----------------------------------
select is(threads.record_readers('task', 'd0000000-0000-4000-8000-000000000001', null),
  array['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
        'a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000009',
        'a0000000-0000-4000-8000-000000000010']::uuid[],
  'record_readers(KG-1001): Founder, BH, AM, TL, Employee (the DMH is unlinked here)');
select is(threads.record_readers('page', null, 'people'),
  array['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
        'a0000000-0000-4000-8000-000000000011']::uuid[],
  'record_readers(page people): Founder, BH, HR');
select is(array[pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ select threads.person_sees('a0000000-0000-4000-8000-000000000010', 'task', 'd0000000-0000-4000-8000-000000000001', null) $q$),
                pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ select threads.record_readers('task', 'd0000000-0000-4000-8000-000000000001', null) $q$)],
  array['42501: permission denied for schema threads', '42501: permission denied for schema threads'],
  'person_sees and record_readers: not callable from the API');

-- ---- API paths that switch inside leave the caller as they were -------------------------------------
select is(pg_temp.after_write('a0000000-0000-4000-8000-000000000009', $q$ select count(*) from public.thread_mention_check('task', 'd0000000-0000-4000-8000-000000000001', null,
    '{a0000000-0000-4000-8000-000000000001,a0000000-0000-4000-8000-000000000003,a0000000-0000-4000-8000-000000000011,a0000000-0000-4000-8000-000000000099}') $q$),
  'ok | me a0000000-0000-4000-8000-000000000009 | claims kept true | sub unset',
  'thread_mention_check (Founder, unlinked DMH, HR, an unknown id): the TL is still the TL afterwards');
select is(pg_temp.after_write('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please check with @Harish',
            '{a0000000-0000-4000-8000-000000000008}') $q$),
  'ok | me a0000000-0000-4000-8000-000000000009 | claims kept true | sub unset',
  'a reply with a mention (guard, record_readers, notify to the Employee and the AM): the TL is still the TL afterwards');
select is(pg_temp.after_write('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'And @Kavya', '{a0000000-0000-4000-8000-000000000011}') $q$),
  '42501 | me a0000000-0000-4000-8000-000000000009 | claims kept true | sub unset',
  'a refused mention (HR cannot read KG-1001): refused, and the TL is still the TL afterwards');

select * from finish();
rollback;
