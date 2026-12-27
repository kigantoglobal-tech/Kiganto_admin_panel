-- P5 sales, fix round (20261227180000_47_sales_fixes, review F-7): the 5-second draft of a SOW line is saved only while its
-- SOW is being written, so it never clears an approval. Fictional rows in a rolled-back transaction.
begin;
select plan(9);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p5sowdraft:' || p)::uuid $$;
insert into public.opportunities (id, company_name, source, owner_id, account_manager_id) values
  (pg_temp.i('D'), 'SD Foods', 'website', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008');
insert into public.sows (id, opportunity_id, status) values (pg_temp.i('S'), pg_temp.i('D'), 'draft');
insert into public.sow_items (id, sow_id, service_id, deliverable) select pg_temp.i('L'), pg_temp.i('S'), s.id, 'Reels' from public.services s where s.code = 'social_media';
create function pg_temp.draft(n int, p_line jsonb, p_version timestamptz default null) returns text language plpgsql as $$
declare res text;
begin
  p_version := coalesce(p_version, (select updated_at from public.sow_items where id = pg_temp.i('L')));
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    res := case when public.draft_sow_line(pg_temp.i('L'), p_line, p_version) is null then 'nothing' else 'saved' end;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.line() returns text language sql volatile as $$ select concat_ws(' ', deliverable, quantity_per_month, (sow_id = pg_temp.i('S')), archived_at) from public.sow_items where id = pg_temp.i('L') $$;
select is(pg_temp.draft(8, '{"deliverable": "Reels and posts", "quantity_per_month": "12"}') || ' ' || pg_temp.line(), 'saved Reels and posts 12 t', 'while the SOW is written the draft is saved');
select is(pg_temp.draft(8, '{"deliverable": "Old"}', now() - interval '1 day') || ' ' || pg_temp.line(), 'nothing Reels and posts 12 t', 'not over a newer line');
select is(pg_temp.draft(8, jsonb_build_object('sow_id', gen_random_uuid(), 'archived_at', now(), 'timeline', 'May')) || ' ' || pg_temp.line(), 'saved Reels and posts 12 t', 'only the fields of the form are taken');
select is(pg_temp.draft(6, '{"deliverable": "X"}') || ' ' || pg_temp.draft(10, '{"deliverable": "X"}') || ' ' || pg_temp.draft(5, '{"deliverable": "X"}') || ' ' || pg_temp.line(), 'nothing nothing nothing Reels and posts 12 t', 'who does not write the SOW saves no draft');
update public.sows set status = 'in_review' where id = pg_temp.i('S');
select is(pg_temp.draft(8, '{"deliverable": "Late"}') || ' ' || pg_temp.line(), 'nothing Reels and posts 12 t', 'not while it waits for approval');
update public.sows set status = 'approved', approved_at = now(), approved_by = 'a0000000-0000-4000-8000-000000000002' where id = pg_temp.i('S');
select is(pg_temp.draft(8, '{"deliverable": "Late"}') || ' ' || pg_temp.line(), 'nothing Reels and posts 12 t', 'nor once it is approved');
select is((select status || ' ' || (approved_at is not null) from public.sows where id = pg_temp.i('S')), 'approved true', 'the approval stands');
select is(has_function_privilege('anon', 'public.draft_sow_line(uuid, jsonb, timestamptz)', 'execute'), false, 'anon does not run it');
select is((select prosecdef from pg_proc where oid = 'public.draft_sow_line(uuid, jsonb, timestamptz)'::regprocedure), false, 'it runs as the caller, through the policies');
select * from finish();
rollback;
