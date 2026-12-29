-- (spec/sheet_examples.sql: the helpers of this test.)
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()); $$;
create table pg_temp.tabs (kind text primary key, id uuid);
grant select on pg_temp.tabs to service_role;
-- The people the examples name, but First Person, who is an example herself.
insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, employment_status, manager_id)
select v.mail, v.name, v.name, v.role::public.app_role, d.unit_id, d.id, 'active', 'a0000000-0000-4000-8000-000000000001'
from (values ('second.person@kigantoglobal.com', 'Second Person', 'team_lead', 'social_media'), ('third.person@kigantoglobal.com', 'Third Person', 'account_manager', 'account_management'),
             ('fourth.person@kigantoglobal.com', 'Fourth Person', 'sales_exec', 'sales')) v(mail, name, role, dept) join public.departments d on d.code = v.dept;
create function pg_temp.code(p_kind text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select x.code from public.%I x join public.sheet_rows r on r.record_id = x.id join pg_temp.tabs t on t.id = r.tab_id where t.kind = %L', p_kind, p_kind) into v;
  return v;
end $$;
-- One row into the tab of its kind, acting for the Founder (people_private: HR): saved, or what the sheet would say.
create function pg_temp.example(p_kind text, p_head text[], p_cells text[]) returns text language plpgsql as $$
declare
  v_person uuid := case p_kind when 'people_private' then 'a0000000-0000-4000-8000-000000000011' else 'a0000000-0000-4000-8000-000000000001' end;
  v_file uuid; v_tab uuid; r jsonb;
begin
  insert into public.sheet_files (file_id, title, status, connected_by) values ('example-' || p_kind || '-0000000000', 'Examples', 'connected', v_person) returning id into v_file;
  insert into public.sheet_tabs (file_id, gid, title, kind, person_id, person_role, status, started_at)
  values (v_file, 0, p_kind, p_kind, v_person, (select p.role from public.people p where p.id = v_person), 'first', now()) returning id into v_tab;
  insert into pg_temp.tabs values (p_kind, v_tab);
  execute 'set local role service_role';
  r := public.sheet_rows_take(v_tab, p_head, jsonb_build_array(jsonb_build_object('id', 'example', 'n', 2, 'hash', 'h', 'v', to_jsonb(p_cells))));
  execute 'reset role';
  return case when r #>> '{rows,0,status}' = 'saved' then 'saved' else coalesce(r #>> '{rows,0,text}', r::text) end;
end $$;
-- Kinds and roles where the list of readers (true: a reader who reads nothing; false: somebody else who reads the row) and
-- the database differ. Reading a proposal is not reading its value, which contracts_public and its like keep to the readers.
create function pg_temp.wrong_readers(p_named boolean) returns text language plpgsql as $$
declare x record; v boolean; v_out text[] := '{}';
begin
  for x in select k.kind, k.readers, p.id, p.role::text as role, r.record_id from public.sheet_kinds() k
           join pg_temp.tabs t on t.kind = k.kind join public.sheet_rows r on r.tab_id = t.id
           cross join public.people p
           where cardinality(k.readers) > 0 and p.id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$' and (p.role::text = any (k.readers)) = p_named
           order by k.place, p.role loop
    perform set_config('request.jwt.claims', json_build_object('sub', x.id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute format('select exists (select id from public.%I where id = $1)', x.kind) into v using x.record_id;
    execute 'reset role';
    if v is distinct from p_named then v_out := v_out || (x.kind || ':' || x.role); end if;
  end loop;
  return nullif(array_to_string(v_out, ', '), '');
end $$;
