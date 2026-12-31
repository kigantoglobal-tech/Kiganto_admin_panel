-- P5 Operations Head (20261227050000_44_operations_head_all_units; user decision 27 Dec 2026, Q-35): the role oversees the four
-- units that work for clients, without a grant. Three worlds are compared over every table and view of public, all with the
-- same rows:
--   before    the role gives no unit (private.operations_unit_ids answers nothing, which is the state before the migration),
--             and nobody has a unit granted
--   granted   the same, and the Operations Head has a grant for each of the four units
--   now       the role gives them, and nobody has a unit granted
-- Everybody but the Operations Head reads the same rows before and now. The Operations Head reads and writes now exactly what
-- they did with the four grants: not one row more, whatever the table, but for the people on brands.
-- Those came with 20261228020000_49_operations_head_assigns (user decision, 28 Dec 2026): a fourth world, "unassigned", is the
-- database without that line. All 14 roles write the same in it, but for the Operations Head and brand_members. Rows for every table are made up here (G-13), rolled back.
begin;
select plan(29);
set local statement_timeout = 0;

-- =====================================================================================================
-- Rows in every table
-- =====================================================================================================
set local session_replication_role = replica;
-- One value for a column, the same every time: a foreign key names a row that is there, an enum each of its values in turn.
create function pg_temp.val(p_tbl text, p_attr pg_attribute, i int) returns text language plpgsql as $$
declare
  v_type text := format_type(p_attr.atttypid, null);
  v_ref regclass; v_key text; v_out text;
  n int := ('x' || substr(md5(p_tbl || p_attr.attname || i), 1, 7))::bit(28)::int;
begin
  if p_attr.attname = 'id' then return md5('t92:' || p_tbl || i); end if;
  case p_attr.attname   -- what a check asks for
    when 'external_id' then return (92000 + i)::text;
    when 'domain' then return 't92-' || i || '.test';
    when 'url' then return 'https://t92.test/' || i;
    when 'link_path' then return '/';
    when 'approved_at' then return null; when 'approved_by' then return null;
    when 'removed_at' then return null; when 'archived_at' then return null; when 'left_at' then return null;   -- still there
    when 'direct_key' then if i % 2 = 1 then return null; end if;   -- a chat is one of two people, or a group with a name (Q-51)
    when 'name' then if p_tbl = 'chats' and i % 2 = 0 then return null; end if;
    when 'gives_to' then return 'person'; when 'for_role' then return null;   -- recurring work for one person
    when 'channel' then return 'email';
    when 'platform' then if p_tbl = 'platform_access' then return 'google_ads'; end if;
    when 'status' then if p_tbl = 'budget_plans' then return 'draft'; end if;
    else null;
  end case;
  select c.confrelid::regclass, quote_ident(k.attname) into v_ref, v_key
  from pg_constraint c join pg_attribute k on k.attrelid = c.confrelid and k.attnum = c.confkey[1]
  where c.conrelid = p_attr.attrelid and c.contype = 'f' and c.conkey = array[p_attr.attnum];
  if v_ref is not null then
    execute format('select %1$s::text from %2$s order by %1$s offset %3$s %% greatest((select count(*) from %2$s), 1) limit 1', v_key, v_ref, n) into v_out;
    return v_out;
  end if;
  if p_attr.attname in ('scope_id', 'subject_id') then return (select d.id from public.departments d order by d.id offset n % 14 limit 1); end if;
  if p_attr.attname in ('scope_type', 'subject_type') then return 'department'; end if;
  if p_attr.attname = 'record_type' then return 'brand'; end if;
  if v_type = 'uuid' then return (select b.id from public.brands b order by b.id offset n % 5 limit 1); end if;
  if (select t.typtype from pg_type t where t.oid = p_attr.atttypid) = 'e' then
    return (select e.enumlabel from pg_enum e where e.enumtypid = p_attr.atttypid order by e.enumsortorder offset i % (select count(*) from pg_enum x where x.enumtypid = p_attr.atttypid) limit 1);
  end if;
  return case
    when v_type = 'boolean' then (i % 2 = 0)::text
    when v_type in ('integer', 'bigint', 'smallint', 'numeric') then (1 + i % 28)::text
    when v_type = 'date' then ('2026-01-01'::date + i)::text
    when v_type like 'timestamp%' then ('2026-01-01'::date + i)::text
    when v_type = 'time without time zone' then '10:00'
    when v_type = 'jsonb' then '{}' when v_type like '%[]' then '{}'
    when v_type = 'inet' then '10.0.0.1'
    else 't92-' || left(p_tbl, 20) || '-' || i end;
end $$;
-- Rows for a table: every column first, then only what it cannot do without. A row that a check refuses is left out.
create function pg_temp.fill(p_tbl text, p_rows int) returns void language plpgsql as $$
declare a pg_attribute; v_cols text; v_vals text; i int; v_all boolean;
begin
  for i in 1 .. p_rows loop
    foreach v_all in array array[true, false] loop
      v_cols := null; v_vals := null;
      for a in select x.* from pg_attribute x where x.attrelid = ('public.' || p_tbl)::regclass and x.attnum > 0 and not x.attisdropped
                 and x.attgenerated = '' and x.attidentity = '' and x.attname !~ '^(created|updated)_(at|by)$'
                 and (v_all or x.attname = 'id' or (x.attnotnull and not x.atthasdef)
                      or exists (select 1 from pg_constraint c where c.conrelid = x.attrelid and c.contype = 'f' and c.conkey = array[x.attnum])) loop
        v_cols := concat_ws(', ', v_cols, quote_ident(a.attname));
        v_vals := concat_ws(', ', v_vals, quote_nullable(pg_temp.val(p_tbl, a, i)) || '::' || format_type(a.atttypid, a.atttypmod));
      end loop;
      begin
        execute format('insert into public.%I (%s) values (%s)', p_tbl, v_cols, v_vals);
        exit;
      exception when others then
        null;
      end;
    end loop;
  end loop;
end $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- Tables that name others come after them, so three times over; the last ones only where rows are still missing. The company
-- itself (people, departments, units) is the seed's.
do $$
declare t text; k int; n int;
begin
  for k in 1 .. 3 loop
    for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('people', 'departments', 'business_units')
             order by (select count(*) from pg_constraint f where f.conrelid = c.oid and f.contype = 'f'), 1 loop
      execute format('select count(*) from public.%I', t) into n;
      if k = 1 or n < 5 then perform pg_temp.fill(t, 14); end if;
    end loop;
  end loop;
end $$;
-- No grants but for brands and projects (rows of the generator name a department): each world has its own.
update public.access_grants set expires_at = '2026-01-01' where scope_type in ('unit', 'department');
-- One brand, project and piece of work of each unit, and of nobody's department: by unit code.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select md5('t92u:' || p)::uuid $$;
create temp table un on commit drop as
select u.id, u.code, u.code not in ('management', 'shared') as client,
       (select d.id from public.departments d where d.unit_id = u.id order by d.code limit 1) as dept
from public.business_units u;
grant select on un to authenticated;
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select pg_temp.id('b' || code), 't92u-' || replace(code, '_', '-'), 'T92 ' || code, 'client', 'active', 'a0000000-0000-4000-8000-000000000008' from un;
insert into public.services (id, code, name, unit_id) select pg_temp.id('s' || code), 'T92-' || code, 'T92 ' || code, id from un;
insert into public.contracts (id, brand_id, pricing_model, status, start_on) select pg_temp.id('c' || code), pg_temp.id('b' || code), 'retainer', 'active', '2026-01-01' from un;
insert into public.contract_services (id, contract_id, service_id, monthly_fee) select pg_temp.id('cs' || code), pg_temp.id('c' || code), pg_temp.id('s' || code), 9200 from un;
insert into public.projects (id, code, unit_id, name, kind, owner_id) select pg_temp.id('p' || code), 'T92U-' || code, id, 'T92 of the unit', 'internal', 'a0000000-0000-4000-8000-000000000002' from un;
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id) select pg_temp.id('pd' || code), 'T92D-' || code, id, dept, 'T92 of a department', 'internal', 'a0000000-0000-4000-8000-000000000002' from un;
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at) select pg_temp.id('t' || code), 'T92U-' || code, 'T92 task', dept, 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', now() from un;
insert into public.department_summaries (id, department_id, week_start) select pg_temp.id('ds' || code), dept, '2025-01-06' from un;
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end)
select pg_temp.id('k' || code), (select min(d.code) from public.kpi_definitions d where d.unit = 'pct'), 'unit', id, '2025-01-01', '2025-01-31' from un;
-- The other rows of a brand go to those six, so that each kind has some of every unit; remarks and alerts are about a brand here.
do $$
declare t record;
begin
  for t in select c.relname, a.attname from pg_class c join pg_attribute a on a.attrelid = c.oid and not a.attisdropped
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('contracts', 'projects', 'brand_members')
             and (a.attname = 'brand_id' or (a.attname = 'record_id' and c.relname in ('threads', 'alerts'))) loop
    begin
      execute format('update public.%1$I x set %2$I = pg_temp.id(''b'' || (select code from un order by code offset ascii(md5(x.ctid::text)) %% 6 limit 1)) where x.%2$I is not null', t.relname, t.attname);
    exception when unique_violation then null;
    end;
  end loop;
end $$;
-- Somebody of each unit, on the brand of that unit.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status)
select pg_temp.id('w' || code), 't92.w.' || code || '@kigantoglobal.test', 'T92 of ' || code, 'employee', id, dept, 'active' from un;
insert into public.brand_members (id, brand_id, person_id, department_id, role_on_brand, from_date)
select pg_temp.id('m' || code), pg_temp.id('b' || code), pg_temp.id('w' || code), dept, 'executor', '2026-01-01' from un;
-- An Operations Head who left, and one whose last day was yesterday.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, employment_status, exit_on)
select pg_temp.id(x.n), pg_temp.id(x.n), 't92.' || x.n || '@kigantoglobal.test', x.n, 'operations_head', un.id, x.s::public.employment_status, private.today() - 1
from (values ('left', 'exited'), ('over', 'notice')) x (n, s), un where un.code = 'management';
set local session_replication_role = origin;

create function pg_temp.ops() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000004'::uuid $$;
create function pg_temp.sign_in(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, true);
end $$;

-- =====================================================================================================
-- What one person reads and writes
-- =====================================================================================================
create temp table seen (world text, uid uuid, tbl text, key text) on commit drop;
create temp table wrote (world text, uid uuid, tbl text, what text, key text, answer text) on commit drop;
grant insert, select on seen, wrote to authenticated;
-- Every row of every table and view, with every column the person may select: a value they see now and did not see before differs too.
create function pg_temp.look(p_world text, p_uid uuid) returns void language plpgsql as $$
declare r record;
begin
  perform pg_temp.sign_in(p_uid);
  execute 'set local role authenticated';
  for r in select c.relname as t, string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols
           from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_column_privilege('authenticated', c.oid, a.attnum, 'select')
             and c.relname <> 'access_grants'   -- the grants themselves differ between the worlds
           group by 1 loop
    execute format('insert into seen select %L, %L, %L, row(%s)::text from public.%I', p_world, p_uid, r.t, r.cols, r.t);
  end loop;
  execute 'reset role';
end $$;
-- An update of every row (or of the first p_max of a table) and new rows for every table, each undone: allowed, or the reason it was refused.
create function pg_temp.try(p_world text, p_uid uuid, p_max int default null) returns void language plpgsql as $$
declare r record; o record; a pg_attribute; i int; n int; v text; v_cols text; v_vals text;
begin
  for r in select c.oid, c.relname as t,
                  (select quote_ident(x.attname) from pg_attribute x where x.attrelid = c.oid and x.attnum > 0 and not x.attisdropped
                     and has_column_privilege('authenticated', c.oid, x.attnum, 'update') order by x.attname <> 'updated_by', x.attnum desc limit 1) as col
           from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'access_grants' loop
    if r.col is not null then
      for o in execute format('select ctid as at, md5(t::text) as key from public.%I t order by ctid limit %L', r.t, case when r.t <> 'brand_members' then p_max end) loop
        begin
          perform pg_temp.sign_in(p_uid);
          execute 'set local role authenticated';
          execute format('update public.%1$I set %2$s = %2$s where ctid = %3$L', r.t, r.col, o.at);
          get diagnostics n = row_count;
          raise exception using errcode = 'T9200', message = n;
        exception when sqlstate 'T9200' then v := sqlerrm; when others then v := sqlstate;
        end;
        insert into wrote values (p_world, p_uid, r.t, 'update', o.key, v);
      end loop;
    end if;
    for i in 101 .. 100 + coalesce(p_max, 14) loop
      v_cols := null; v_vals := null;
      for a in select x.* from pg_attribute x where x.attrelid = r.oid and x.attnum > 0 and not x.attisdropped and x.attgenerated = '' and x.attidentity = ''
                 and has_column_privilege('authenticated', r.oid, x.attnum, 'insert')
                 and (x.attname = 'id' or (x.attnotnull and not x.atthasdef)
                      or exists (select 1 from pg_constraint f where f.conrelid = x.attrelid and f.contype = 'f' and f.conkey = array[x.attnum])) loop
        v_cols := concat_ws(', ', v_cols, quote_ident(a.attname));
        v_vals := concat_ws(', ', v_vals, quote_nullable(pg_temp.val(r.t, a, i)) || '::' || format_type(a.atttypid, a.atttypmod));
      end loop;
      continue when v_cols is null;
      begin
        perform pg_temp.sign_in(p_uid);
        execute 'set local role authenticated';
        execute format('insert into public.%I (%s) values (%s)', r.t, v_cols, v_vals);
        raise exception using errcode = 'T9200', message = 'added';
      exception when sqlstate 'T9200' then v := sqlerrm; when others then v := sqlstate;
      end;
      insert into wrote values (p_world, p_uid, r.t, 'insert', i::text, v);
    end loop;
  end loop;
end $$;

-- One person put on one brand, undone.
create function pg_temp.put(p_uid uuid, p_brand uuid, p_person uuid, p_role text default 'reviewer') returns text language plpgsql as $$
declare v text; d uuid := (select x.department_id from public.people x where x.id = p_person);
begin
  perform pg_temp.sign_in(p_uid);
  execute 'set local role authenticated';
  insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date) values (p_brand, p_person, p_role::public.member_role, d, '2026-02-01');
  raise exception using errcode = 'T9200', message = 'added';
exception when sqlstate 'T9200' then return sqlerrm; when others then return sqlstate;
end $$;
-- All 14 roles: everybody of the company on each of the six brands, in two roles.
create function pg_temp.staff(p_world text) returns void language sql as $$
  insert into wrote select p_world, w.id, 'brand_members', 'put', concat_ws(' ', u.code, x.id, r), pg_temp.put(w.id, pg_temp.id('b' || u.code), x.id, r)
  from public.people w cross join un u cross join public.people x cross join unnest('{reviewer,account_manager}'::text[]) r
  where w.id::text ~ '^a0000000' and w.auth_user_id is not null and (x.id::text ~ '^a0000000' or x.id in (select pg_temp.id('w' || code) from un))
    and not exists (select 1 from public.brand_members m where m.brand_id = pg_temp.id('b' || u.code) and m.person_id = x.id) $$;

-- =====================================================================================================
-- The worlds
-- =====================================================================================================
create temp table fn on commit drop as select pg_get_functiondef('private.operations_unit_ids()'::regprocedure) as def;
do $$
declare w record;
begin
  for w in select p.id from public.people p where p.auth_user_id is not null loop
    perform pg_temp.look('now', w.id);
  end loop;
  for w in select p.id from public.people p where p.id::text ~ '^a0000000' and p.auth_user_id is not null loop
    perform pg_temp.try('now', w.id, case when w.id <> pg_temp.ops() then 3 end);
  end loop;
  perform pg_temp.staff('now');
  -- Without the line of 28 December 2026.
  insert into fn select pg_get_functiondef('private.brand_member_scope()'::regprocedure);
  execute (select replace(def, 'where me.role = ''operations_head''  -- by role (28 Dec 2026)', 'where false') from fn where def ~ 'by role \(28 Dec 2026\)');
  for w in select p.id from public.people p where p.id::text ~ '^a0000000' and p.auth_user_id is not null loop
    perform pg_temp.try('unassigned', w.id, case when w.id <> pg_temp.ops() then 3 end);
  end loop;
  perform pg_temp.staff('unassigned');
  execute (select def from fn where def ~ 'by role \(28 Dec 2026\)');
  create or replace function private.operations_unit_ids() returns uuid[] language sql stable security definer set search_path = public, pg_temp as 'select ''{}''::uuid[]';
  for w in select p.id from public.people p where p.auth_user_id is not null loop
    perform pg_temp.look('before', w.id);
  end loop;
  set local session_replication_role = replica;
  insert into public.access_grants (id, person_id, scope_type, scope_id) select pg_temp.id('g' || code), pg_temp.ops(), 'unit', id from un where client;
  set local session_replication_role = origin;
  perform pg_temp.look('granted', pg_temp.ops());
  perform pg_temp.try('granted', pg_temp.ops());
  update public.access_grants set expires_at = '2026-01-01' where person_id = pg_temp.ops() and scope_type = 'unit';
  execute (select def from fn where def !~ 'by role \(28 Dec 2026\)');
end $$;
create function pg_temp.reads_differ(a text, b text, p_ops boolean) returns setof text language sql stable as $$
  select format('%s, %s: %s', p.role, coalesce(x.tbl, y.tbl), case when x.key is null then 'only ' || b else 'only ' || a end)
  from (select * from seen where world = a and (uid = pg_temp.ops()) = p_ops) x
  full join (select * from seen where world = b and (uid = pg_temp.ops()) = p_ops) y on x.uid = y.uid and x.tbl = y.tbl and x.key = y.key
  join public.people p on p.id = coalesce(x.uid, y.uid)
  where x.key is null or y.key is null limit 20 $$;
select is((select array_agg(distinct p.role::text) from public.people p where p.id in (select uid from seen)), (select array_agg(r::text order by r::text) from unnest(enum_range(null::public.app_role)) r),
  'the 14 roles are compared');
select is_empty($$ select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('access_grants', 'whatsapp_stops')
                   and not exists (select 1 from seen s where s.tbl = c.relname) and has_table_privilege('authenticated', c.oid, 'select') $$, 'somebody reads rows of every table (whatsapp_stops is for nobody)');
select is_empty($$ select pg_temp.reads_differ('before', 'now', false) $$, 'everybody but the Operations Head reads what they read before, table by table');
select is_empty($$ select pg_temp.reads_differ('granted', 'now', true) $$, 'the Operations Head reads what four unit grants gave them: not one row more or less, whatever the table');
select is_empty($$ select tbl, key from seen where world = 'before' and uid = pg_temp.ops() except select tbl, key from seen where world = 'now' and uid = pg_temp.ops() $$,
  'and everything they read before');
create function pg_temp.more() returns setof text language sql stable as $$
  select n.tbl from (select tbl, count(*) as c from seen where world = 'now' and uid = pg_temp.ops() group by 1) n
  left join (select tbl, count(*) as c from seen where world = 'before' and uid = pg_temp.ops() group by 1) b using (tbl) where n.c > coalesce(b.c, 0) $$;
select set_has('select pg_temp.more()', $$ select unnest('{brands,projects,tasks,threads,alerts,client_issues,client_reports,department_summaries,sows,sow_items,contract_services,content_items,studio_items,ad_accounts,seo_sites,social_accounts,kpi_measurements}'::text[]) $$,
  'the work of the units is what they read more of');
-- What clients pay, private people data, HR requests and complaints, deals, hiring: nothing more than before. What a unit grant
-- has always opened comes with the work: ad spend and ad budgets, creators' fees, client calls of the brands.
select is_empty($$ select pg_temp.more() intersect select unnest('{people,people_private,people_private_public,people_costs,people_costs_public,hr_requests,hr_requests_public,leave_requests,
    performance_reviews,setup_requests,joiner_setups,employee_onboarding_items,policy_acknowledgements,contracts,invoices,payments,opportunities,proposals,
    requisitions,candidates,interviews,interview_feedback,audit_log,settings,integration_connections,imports,access_requests,delegations,daily_updates}'::text[]) $$,
  'none of it is contracts, bills, private data, HR requests, reviews, deals or hiring');
select is_empty($$ select tbl, key from seen where world = 'now' and uid = pg_temp.ops() and tbl = 'contract_services_public'
                   and key ~ ',9200[,)]' $$, 'the fees of the lines they read stay hidden');
select is_empty($$ select a.tbl, a.what, a.answer, b.answer from wrote a join wrote b using (uid, tbl, what, key) where a.world = 'granted' and b.world = 'now' and a.answer <> b.answer and tbl <> 'brand_members' limit 20 $$,
  'they write what four unit grants let them write, on every row of every table and with new ones, but for the people on brands');
select ok((select count(*) > 10 and count(distinct tbl) > 3 from wrote where world = 'now' and answer in ('1', 'added')), 'and some of it is allowed');

-- Before and after 28 December 2026, what all 14 roles may write: only the Operations Head, and only who works on a brand.
create temp table changed on commit drop as
select p.role::text as role, a.tbl, a.what, a.key, a.answer as before, b.answer as now
from wrote a join wrote b using (uid, tbl, what, key) join public.people p on p.id = uid
where a.world = 'unassigned' and b.world = 'now' and a.answer is distinct from b.answer;
select is((select count(distinct p.role)::int || ' roles, ' || (count(distinct w.tbl) > 90)::text || ', the same tries: '
                  || (count(*) filter (where w.world = 'now') = count(*) filter (where w.world = 'unassigned'))::text
           from wrote w join public.people p on p.id = w.uid where w.world in ('now', 'unassigned')), '14 roles, true, the same tries: true',
  'every role tried every table in both worlds, with the same rows (the Operations Head all of them)');
select results_eq('select distinct role, tbl from changed', $$ values ('operations_head', 'brand_members') $$,
  'what anybody may write changed for the Operations Head only, and only in brand_members');
select set_eq($$ select what, case what when 'update' then '' else key end as key, before, now from changed $$,
  $$ select 'update' as what, '' as key, '0' as before, '1' as now from un where client
     union select 'put', concat_ws(' ', u.code, p.id, 'reviewer'), '42501', 'added' from un u join public.people p on p.unit_id = u.id
     where u.client and (p.id::text ~ '^a0000000' or p.id = pg_temp.id('w' || u.code)) and p.id <> pg_temp.id('w' || u.code) $$,
  'they put people of each of the four units on a brand with a service of that same unit, and change such a place: nobody of another unit, not themselves, not the top, nobody as Account Manager');

-- What the brand page offers (public.brand_team_choices) is what the policies let through, for every role.
create function pg_temp.choices(p_uid uuid, p_code text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.sign_in(p_uid);
  execute 'set local role authenticated';
  v := public.brand_team_choices(pg_temp.id('b' || p_code));
  execute 'reset role';
  return v;
end $$;
create function pg_temp.assigns_in(p_uid uuid) returns text language sql as $$
  select string_agg(code, ' ' order by code collate "C") from un where pg_temp.choices(p_uid, code) -> 'members' ? pg_temp.id('m' || code)::text $$;
create temp table offered on commit drop as
select p.id as uid, u.code, pg_temp.choices(p.id, u.code) as c from public.people p cross join un u where p.id::text ~ '^a0000000' and p.auth_user_id is not null;
select is_empty($$ select w.uid, w.key, w.answer from wrote w join offered o on o.uid = w.uid and o.code = split_part(w.key, ' ', 1)
                   where w.world = 'now' and w.what = 'put' and w.key ~ 'reviewer$' and (o.c -> 'people' ? split_part(w.key, ' ', 2)) <> (w.answer = 'added') $$,
  'for all 14 roles the people offered for a brand are exactly those they may put on it');
select is_empty($$ select o.uid, o.code from offered o join public.brand_members m on m.id = pg_temp.id('m' || o.code)
                   join wrote w on w.world = 'now' and w.uid = o.uid and w.tbl = 'brand_members' and w.what = 'update' and w.key = md5(m::text)
                   where (o.c -> 'members' ? m.id::text) <> (w.answer = '1') $$, 'and the places offered to end are exactly those they may change');

-- =====================================================================================================
-- Now: the four units, one by one
-- =====================================================================================================
create function pg_temp.reach(p_uid uuid) returns table (code text, reads text) language plpgsql as $$
begin
  perform pg_temp.sign_in(p_uid);
  execute 'set local role authenticated';
  return query
    select u.code, concat_ws(' ', case when exists (select 1 from public.brands x where x.id = pg_temp.id('b' || u.code)) then 'brand' end,
      case when exists (select 1 from public.contract_services x where x.id = pg_temp.id('cs' || u.code)) then 'service' end,
      case when exists (select 1 from public.contracts x where x.id = pg_temp.id('c' || u.code)) then 'CONTRACT' end,
      case when exists (select 1 from public.projects x where x.id = pg_temp.id('p' || u.code)) then 'project' end,
      case when exists (select 1 from public.projects x where x.id = pg_temp.id('pd' || u.code)) then 'department-project' end,
      case when exists (select 1 from public.tasks x where x.id = pg_temp.id('t' || u.code)) then 'task' end,
      case when exists (select 1 from public.department_summaries x where x.id = pg_temp.id('ds' || u.code)) then 'summary' end,
      case when exists (select 1 from public.kpi_measurements x where x.id = pg_temp.id('k' || u.code)) then 'scorecard' end)
    from un u;
  execute 'reset role';
end $$;
select results_eq('select code, reads from pg_temp.reach(pg_temp.ops()) order by code collate "C"',
  $$ values ('agency', 'brand service project department-project task summary scorecard'), ('ai_studio', 'brand service project department-project task summary scorecard'),
            ('management', 'brand service'), ('shared', ''),
            ('studio', 'brand service project department-project task summary scorecard'), ('tech', 'brand service project department-project task summary scorecard') $$,
  'without a grant: brands, services, projects, tasks, summaries and scorecards of the four units; of Management what works there reads, of Shared functions nothing');
select is_empty($$ select * from pg_temp.reach(pg_temp.id('left')) where reads <> '' union all select * from pg_temp.reach(pg_temp.id('over')) where reads <> '' $$,
  'nothing for one who left or whose last day has passed');
select is((select string_agg(code, ' ' order by code collate "C") from pg_temp.reach('a0000000-0000-4000-8000-000000000003') where reads ~ 'project'), 'agency',
  'the Digital Marketing Head keeps the Agency, and only that');

-- The row form, the set form and the list of who reaches a record agree.
create function pg_temp.forms_differ(p_uid uuid) returns setof text language plpgsql as $$
begin
  perform pg_temp.sign_in(p_uid);
  return query
    select k.kind || ' ' || k.id from (
      select 'brand' as kind, b.id, public.can_see_brand_row(b.id, b.account_manager_id) as by_row, b.id in (select private.reach_brands()) as by_set from public.brands b
      union all select 'project', p.id, public.can_see_project_row(p.id, p.owner_id, p.brand_id, p.department_id, p.unit_id), null from public.projects p
      union all select 'task', t.id, public.can_see_record('task', t.id), null from public.tasks t) k
    where k.by_row <> coalesce(k.by_set, k.by_row) or k.by_row <> (p_uid = any (coalesce(threads.record_readers(k.kind, k.id, null), '{}')));
end $$;
select is_empty('select pg_temp.forms_differ(pg_temp.ops())', 'per row, per set and by who reaches the record: the same answer for every brand, project and task');

-- Writing, unit by unit: a project is changed and a task is given, in the four units only.
create function pg_temp.writes(p_code text) returns text language plpgsql as $$
declare u un; v text; n int;
begin
  select * into u from un where code = p_code;
  perform pg_temp.sign_in(pg_temp.ops());
  begin
    execute 'set local role authenticated';
    update public.projects set name = 'T92 changed' where id in (pg_temp.id('p' || p_code), pg_temp.id('pd' || p_code));
    get diagnostics n = row_count;
    begin
      insert into public.projects (code, unit_id, department_id, name, kind, owner_id) values ('T92N-' || p_code, u.id, u.dept, 'T92 new', 'internal', pg_temp.ops());
      v := 'new';
    exception when insufficient_privilege then v := 'refused';
    end;
    raise exception using errcode = 'T9200', message = n || ' ' || v;
  exception when sqlstate 'T9200' then return sqlerrm;
  end;
end $$;
select results_eq('select code, pg_temp.writes(code) from un order by code collate "C"',
  $$ values ('agency', '2 new'), ('ai_studio', '2 new'), ('management', '0 refused'), ('shared', '0 refused'), ('studio', '2 new'), ('tech', '2 new') $$,
  'they change and add projects in the four units, nowhere else');

-- =====================================================================================================
-- Units come and go, roles too; grants go on working
-- =====================================================================================================
create function pg_temp.units_of(p_uid uuid) returns text language plpgsql as $$
begin
  perform pg_temp.sign_in(p_uid);
  return (select string_agg(u.code, ' ' order by u.code collate "C") from public.business_units u where u.id in (select private.reach_work_units()));
end $$;
select is(pg_temp.units_of(pg_temp.ops()), 'agency ai_studio studio tech', 'the units: the four');
insert into public.business_units (id, code, name) values (pg_temp.id('new unit'), 't92_events', 'T92 events');
select is(pg_temp.units_of(pg_temp.ops()), 'agency ai_studio studio t92_events tech', 'a new unit is overseen from its first day');
update public.business_units set active = false where code in ('t92_events', 'ai_studio');
select is(pg_temp.units_of(pg_temp.ops()), 'agency studio tech', 'one that is not used any more is not');
insert into public.access_grants (person_id, scope_type, scope_id) select pg_temp.ops(), 'unit', id from un where code in ('ai_studio', 'shared');
select is(pg_temp.units_of(pg_temp.ops()), 'agency ai_studio shared studio tech', 'a grant still gives a unit: one not in use, or Shared functions');
select ok((select count(*) = 1 and bool_and(s.unit_ids @> array(select id from un where code in ('agency', 'studio', 'tech'))
                                            and s.department_ids @> array(select d.id from public.departments d join un on un.id = d.unit_id where un.code in ('agency', 'studio', 'tech')))
           from unnest(kpi.overseers(private.today() - 7, private.today())) s where s.subject_id = pg_temp.ops()),
  'their own KPIs count the units the role gives, with all departments');
-- People on brands follow the units of the role, not the grants (docs/04 §3 note 4).
select is(pg_temp.assigns_in(pg_temp.ops()), 'agency studio tech', 'people on brands: the units in use that the role gives, not the granted ones');
update public.business_units set head_person_id = pg_temp.ops() where code = 'shared';
select is(pg_temp.assigns_in(pg_temp.ops()), 'agency shared studio tech', 'and a unit they head, as before');
update public.business_units set head_person_id = null where code = 'shared';
select is(pg_temp.units_of('a0000000-0000-4000-8000-000000000010'), null, 'an employee has none');
update public.people set role = 'operations_head' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.units_of('a0000000-0000-4000-8000-000000000010'), 'agency studio tech', 'and has them the moment their role is Operations Head');
select * from finish();
rollback;
