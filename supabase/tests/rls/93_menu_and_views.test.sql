-- P5 (20261227140000_46_menu_and_views): the numbers beside the menu entries, and saved views that can be taken away.
begin;
select plan(17);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 06 sales executive, 08 account manager, 09 team lead (social media), 10 employee (reports to 09),
-- 11 HR, 14 portal admin. Task d0..01 is of social media: 09 and 10 read it, 06 does not (threads/02_visibility).
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One value, or the refusal, as that person.
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.menu(n int) returns text language sql as $$
  select pg_temp.val(n, 'select coalesce(string_agg(place || '' '' || open_count, '', '' order by place), ''nothing'') from public.menu_counts()');
$$;

-- ---- the menu ------------------------------------------------------------------------------------------
delete from public.thread_participants; delete from public.notifications where thread_id is not null or alert_id is not null;
create function pg_temp.remark(n int, page text, typ text, rec uuid, own int, st text) returns void language plpgsql as $$
declare v_id uuid := ('93000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  set local session_replication_role = replica;
  insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, status, created_by)
  values (v_id, typ, rec, page, 'T93', 'question', pg_temp.p(own), st::public.thread_status, pg_temp.p(9));
  insert into public.thread_participants (thread_id, person_id, role) values
    (v_id, pg_temp.p(9), 'raiser'), (v_id, pg_temp.p(own), 'assignee') on conflict do nothing;
  set local session_replication_role = origin;
end $$;
create function pg_temp.alert(n int, own int, link text, st text) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, severity, title, detail, link_path, state, snoozed_until)
  values (('93a00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'task_overdue', 't93:' || n, 'task', 'd0000000-0000-4000-8000-000000000001',
          pg_temp.p(own), pg_temp.p(own), 'medium', 'T93', 'Detail', link, st::public.alert_state,
          case when st = 'snoozed' then now() + interval '3 hours' end);
  set local session_replication_role = origin;
end $$;
update public.alerts set state = 'resolved', resolved_at = now() where state in ('open', 'acknowledged', 'snoozed');
update public.threads set status = 'resolved' where status <> 'resolved';

select is(pg_temp.menu(10), 'nothing', 'nothing waits: no row at all, never a 0');
select pg_temp.remark(1, 'tasks', 'task', 'd0000000-0000-4000-8000-000000000001', 10, 'open');
select pg_temp.remark(2, 'tasks', 'task', 'd0000000-0000-4000-8000-000000000001', 10, 'reopened');
select pg_temp.remark(3, 'tasks', 'task', 'd0000000-0000-4000-8000-000000000001', 10, 'answered');
select is(pg_temp.menu(10), 'tasks 2', 'remarks I have to answer count by their page; an answered one does not');
select is(pg_temp.menu(9), 'nothing', 'the one who asked waits: not counted for them');
select pg_temp.remark(4, 'updates', 'page', null, 10, 'done_check');
select is(pg_temp.menu(9), 'updates 1', 'one I raised that its owner says is done waits for me');
select is(pg_temp.menu(10), 'tasks 2', 'and no longer for the owner');
-- 06 may not read the task (they left the work, say): the row names them, the policy hides it.
select pg_temp.remark(5, 'tasks', 'task', 'd0000000-0000-4000-8000-000000000001', 6, 'open');
select is(pg_temp.menu(6), 'nothing', 'a remark on a record the person cannot open is not counted');
select pg_temp.alert(1, 10, '/tasks/KG-1', 'open');
select pg_temp.alert(2, 10, '/tasks/KG-1', 'snoozed');
select is(pg_temp.menu(10), '/tasks/KG-1 1, tasks 2', 'my open alerts count by the page they open on; a snoozed one does not');
select is(pg_temp.menu(9), 'updates 1', 'an alert of my team that is not mine is not counted, though I may read it');
select is(pg_temp.val(9, $$select count(*)::text from public.alerts where title = 'T93'$$), '2', 'control: the Team Lead does read those alerts');
select ok(not has_function_privilege('anon', 'public.menu_counts()', 'execute')
          and not (select prosecdef from pg_proc where oid = 'public.menu_counts()'::regprocedure),
  'menu_counts: not for visitors, and it runs as the caller');

-- ---- saved views ---------------------------------------------------------------------------------------
insert into public.saved_views (id, person_id, page_key, name, filters, shared) values
  ('93b00000-0000-4000-8000-000000000001', pg_temp.p(9), 'tasks', 'Festive work', '{"view": "team"}', true);
create function pg_temp.sees(n int) returns text language sql as $$
  select pg_temp.val(n, $q$select count(*)::text from public.saved_views where id = '93b00000-0000-4000-8000-000000000001'$q$);
$$;
select is(pg_temp.sees(9) || pg_temp.sees(10) || pg_temp.sees(8) || pg_temp.sees(1), '1100', 'a shared view: its owner and the department, not the Founder or an Account Manager');
select is(pg_temp.val(10, $$with x as (update public.saved_views set removed_at = now() where id = '93b00000-0000-4000-8000-000000000001' returning 1) select count(*)::text from x$$),
  '0', 'someone it is shared with cannot take it away');
select is(pg_temp.val(9, $$insert into public.saved_views (person_id, page_key, name, filters) values (public.current_person_id(), 'tasks', 'Festive work', '{}') returning 'ok'$$),
  '23505', 'two views of one page do not have the same name');
select is(pg_temp.val(9, $$with x as (update public.saved_views set removed_at = now() where id = '93b00000-0000-4000-8000-000000000001' returning 1) select count(*)::text from x$$),
  '1', 'the owner takes it away');
select is(pg_temp.sees(9) || pg_temp.sees(10), '10', 'then the department no longer sees it, and the row is kept');
select is(pg_temp.val(9, $$insert into public.saved_views (person_id, page_key, name, filters) values (public.current_person_id(), 'tasks', 'Festive work', '{}') returning 'ok'$$),
  'ok', 'and its name is free again');
select is(pg_temp.val(9, $$delete from public.saved_views where id = '93b00000-0000-4000-8000-000000000001' returning 'gone'$$), '42501', 'nobody deletes one (G-02)');
select * from finish();
rollback;
