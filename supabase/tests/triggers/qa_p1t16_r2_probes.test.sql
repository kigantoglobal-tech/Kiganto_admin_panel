-- P1-T16 round 2 re-check (QA): the stand-in logins of promote_close's leak check (security M-1) never
-- outlive the call, on the success path, on a refusal, and when something inside the block fails.
-- Without this file, a promote_close that skips its forced rollback passes every other test while
-- committing a random people.auth_user_id for everyone who has never signed in.
-- Seed people a0..01 Founder, 02 BH, 06 sales executive, 08 AM, 09 TL social media, 10 employee.
begin;
select plan(10);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(01|08|09|10)$';
update public.people set auth_user_id = null
where id::text !~ '^a0000000-0000-4000-8000-0000000000(01|08|09|10)$';

-- One statement as that person, kept: 'ok', or the SQLSTATE and message.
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
-- One value read as that person ('ERR <sqlstate>' on an error).
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := 'ERR ' || sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- promote_thread as that person, kept: 'kind key created' or the SQLSTATE.
create function pg_temp.promote(p uuid, msg uuid, kind text, extra text default '') returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute format('select r.record_type || '' '' || coalesce(r.record_key, ''-'') || '' '' || r.created::text
                    from public.promote_thread(%L, %L %s) r', msg, kind, extra) into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create temp table qa_snap as select id, auth_user_id from public.people;
create temp table qa_audit0 as select count(*) as n from public.audit_log where table_name = 'people';
create function pg_temp.logins_changed() returns int language sql as $$
  select count(*)::int from public.people p join qa_snap s using (id) where p.auth_user_id is distinct from s.auth_user_id $$;

-- Fixtures: the Team Lead's question on KG-1001, the AM's decision remark on Demo Foods.
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.threads (id, record_type, record_id, page_key, type)
  values ('16400000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'question') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.thread_messages (id, thread_id, author_id, body) values
  ('16500000-0000-4000-8000-000000000001', '16400000-0000-4000-8000-000000000001', public.current_person_id(), 'QA r2 first'),
  ('16500000-0000-4000-8000-000000000002', '16400000-0000-4000-8000-000000000001', public.current_person_id(), 'QA r2 second') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$
  insert into public.threads (id, record_type, record_id, page_key, type)
  values ('16400000-0000-4000-8000-000000000002', 'brand', 'b0000000-0000-4000-8000-000000000001', 'brand:demo-foods', 'decision') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$
  insert into public.thread_messages (id, thread_id, author_id, body) values
  ('16500000-0000-4000-8000-000000000003', '16400000-0000-4000-8000-000000000002', public.current_person_id(), 'QA r2 decide') $q$),
  'ok ok ok ok', 'fixtures: a question remark and a decision remark');

-- Success: a task, and no login changed (the Business Head and the sales staff have never signed in).
select matches(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16500000-0000-4000-8000-000000000001', 'task',
  ', p_assignee_id => ''a0000000-0000-4000-8000-000000000010''::uuid'),
  '^task KG-[0-9]+ true$', 'the Team Lead makes a task for the employee');
select is(pg_temp.logins_changed(), 0, 'after a promotion, no person has a stand-in login left');
select is((select count(*)::int from public.audit_log where table_name = 'people') - (select n::int from qa_audit0), 0,
  'the stand-ins leave no audit row on people');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000008', '16500000-0000-4000-8000-000000000003', 'decision'),
  'decision Decision true', 'the AM raises a decision while the Business Head has never signed in');
select is(pg_temp.logins_changed(), 0, 'after a decision, no stand-in login is left');

-- Refused: the new task's readers include the sales executive, who never signed in and cannot read it.
-- (The Business Head signs in for this; the snapshot is taken again.)
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000002';
truncate qa_snap;
insert into qa_snap select id, auth_user_id from public.people;
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16500000-0000-4000-8000-000000000002', 'task',
  ', p_assignee_id => ''a0000000-0000-4000-8000-000000000006''::uuid, p_department_id => (select id from public.departments where code = ''sales'')'),
  '42501', 'the Business Head cannot carry the remark to a never-signed-in sales executive');

-- Something inside the block fails: the error comes out, the stand-ins are undone.
-- Since P1-T04q (02d), record_readers computes task, brand, project, page and person readers as a set in
-- private.readers_of and asks person_sees only for the other types, so the failure is injected in both.
create or replace function threads.person_sees(p_person uuid, p_record_type text, p_record_id uuid, p_page_key text)
  returns boolean language plpgsql volatile security definer set search_path = public, pg_temp as $f$
begin raise exception using errcode = '22012', message = 'qa: a reader check failed'; end $f$;
create or replace function private.readers_of(p_record_type text, p_record_id uuid, p_page_key text)
  returns uuid[] language plpgsql stable security definer set search_path = public, pg_temp as $f$
begin raise exception using errcode = '22012', message = 'qa: a reader check failed'; end $f$;
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16500000-0000-4000-8000-000000000002', 'task',
  ', p_assignee_id => ''a0000000-0000-4000-8000-000000000010''::uuid'),
  '22012', 'an error inside the reader lists is not swallowed');
-- The block's own sentinel raised from inside: the lists are missing, so the call stops (not a silent pass).
create or replace function threads.person_sees(p_person uuid, p_record_type text, p_record_id uuid, p_page_key text)
  returns boolean language plpgsql volatile security definer set search_path = public, pg_temp as $f$
begin raise exception 'promote: undo the stand-in logins'; end $f$;
create or replace function private.readers_of(p_record_type text, p_record_id uuid, p_page_key text)
  returns uuid[] language plpgsql stable security definer set search_path = public, pg_temp as $f$
begin raise exception 'promote: undo the stand-in logins'; end $f$;
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16500000-0000-4000-8000-000000000002', 'task',
  ', p_assignee_id => ''a0000000-0000-4000-8000-000000000010''::uuid'),
  'XX000', 'a swallowed sentinel leaves no reader list, and the call stops');
select is(pg_temp.logins_changed(), 0, 'after the refusal and the errors, no stand-in login is left');

select * from finish();
rollback;
