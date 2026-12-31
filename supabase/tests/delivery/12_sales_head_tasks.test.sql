-- The Head of Sales gives tasks (20261231010000_06_sales_head_tasks; Q-50, docs/04 §3 note 26): to anybody, as the Business
-- Head; and changes the tasks they filed, and those of Sales and Sales Operations as a Team Lead does. Every role is tried on
-- somebody of every department, without the new rule and with it. Fictional rows, rolled back.
begin;
select plan(80);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('salestasks:' || p)::uuid $$;
create function pg_temp.d(p text) returns uuid language sql stable as $$ select id from public.departments where code = p $$;
create temp table who_ as select n, w from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n);
-- What a statement answers to this person, and nothing of it stays: "yes" (rows were hit), else "no".
create function pg_temp.may(p uuid, q text) returns text language plpgsql as $$
declare
  c bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    raise exception using errcode = 'XX999', message = case when c > 0 then 'yes' else 'no' end;
  exception when sqlstate 'XX999' then res := sqlerrm; when others then res := 'no';
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The words of a refusal, or what a query answers; what it did stays.
create function pg_temp.says(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- Somebody of every department, all under the Business Head, and in Sales also people whom the rule leaves out.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select pg_temp.i(v.k), pg_temp.i(v.k), 'sx.' || v.k || '@kigantoglobal.test', 'SX ' || v.k, v.r::public.app_role, d.unit_id, d.id, pg_temp.p(2), 'active', '2024-01-01', now() - interval '60 days'
from (select d.code as k, 'employee' as r, d.code as c from public.departments d
      union all values ('hos2', 'sales_head', 'sales'), ('bh2', 'business_head', 'sales'), ('exec2', 'sales_exec', 'sales'), ('left', 'sales_exec', 'sales')) v(k, r, c)
join public.departments d on d.code = v.c;
-- One task of each in their own department, given by the Business Head; and those that are not so simple.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at, submitted_at)
select pg_temp.i('t ' || v.k), 'SX-' || v.k, 'SX task', d.id, d.unit_id, v.b, v.a, v.s::public.task_status, now() + interval '2 days', case when v.s = 'submitted' then now() end
from (select substr(p.full_name, 4) as k, p.id as a, p.department_id as dep, pg_temp.p(2) as b, 'submitted' as s from public.people p where p.full_name like 'SX %'
      union all values ('sales in seo', pg_temp.i('sales'), pg_temp.d('seo'), pg_temp.p(2), 'submitted'), ('seo in sales', pg_temp.i('seo'), pg_temp.d('sales'), pg_temp.p(2), 'submitted'),
        ('sales open', pg_temp.i('sales'), pg_temp.d('sales'), pg_temp.p(2), 'in_progress'), ('seo open', pg_temp.i('seo'), pg_temp.d('seo'), pg_temp.p(2), 'in_progress'),
        ('given', pg_temp.i('seo'), pg_temp.d('seo'), pg_temp.p(5), 'submitted'), ('given open', pg_temp.i('seo'), pg_temp.d('seo'), pg_temp.p(5), 'in_progress'),
        ('own', pg_temp.p(5), pg_temp.d('sales'), pg_temp.p(5), 'submitted')) v(k, a, dep, b, s)
join public.departments d on d.id = v.dep;

create temp table tries (act text, q text);
insert into tries values
  ('read', 'select 1 from public.tasks where id = %1$L'),
  ('start', 'select * from public.task_move(%1$L, ''under_review'')'), ('approve', 'select * from public.task_move(%1$L, ''approved'')'), ('return', 'select * from public.task_move(%1$L, ''changes_requested'', ''Again'')'),
  ('cancel', 'select * from public.task_move(%1$L, ''cancelled'', ''Why'')'), ('title', 'update public.tasks set title = ''x'', description = ''y'' where id = %1$L'),
  ('due', 'update public.tasks set due_at = now() + interval ''9 days'', priority = ''high'' where id = %1$L'),
  ('to sales', 'update public.tasks set assignee_id = ''a0000000-0000-4000-8000-000000000006'' where id = %1$L'), ('to agency', 'update public.tasks set assignee_id = ''a0000000-0000-4000-8000-000000000010'' where id = %1$L'),
  ('reviewer', 'update public.tasks set reviewer_id = ''a0000000-0000-4000-8000-000000000002'' where id = %1$L'), ('out', format('update public.tasks set department_id = %L, unit_id = null where id = %%1$L', pg_temp.d('studio'))),
  ('evidence', 'update public.tasks set deliverable_url = ''https://example.com/x'' where id = %1$L'), ('step', 'select * from public.task_move(%1$L, ''in_progress'')'), ('hand in', 'select * from public.task_move(%1$L, ''submitted'')'),
  ('note', 'insert into public.task_events (task_id, actor_id, kind, note) values (%1$L, public.current_person_id(), ''note'', ''x'')'),
  ('template', format('update public.task_templates set name = name || '' x'' where department_id = %L and %%1$L is not null', pg_temp.d('sales')));
create function pg_temp.new_for(p_who uuid, p_dep uuid, p_more text default '') returns text language sql as $$
  select format('insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, due_at, status%s) select ''SX new'', d.id, d.unit_id, public.current_person_id(), %L, now() + interval ''3 days'', ''assigned''%s from public.departments d where d.id = %L returning key',
    case when p_more <> '' then ', ' || split_part(p_more, '=', 1) else '' end, p_who, case when p_more <> '' then ', ' || quote_literal(split_part(p_more, '=', 2)) else '' end, p_dep) $$;
insert into public.task_templates (id, name, department_id, items, recurrence, gives_to, updated_by) values (pg_temp.i('list'), 'SX list', pg_temp.d('sales'), '[{"title": "SX"}]', 'FREQ=DAILY', 'lead', pg_temp.p(2));
create function pg_temp.world() returns table (act text, who text, whose text, may text) language sql as $$
  select t.act, u.w, substr(k.key, 4), pg_temp.may(pg_temp.p(u.n::int), format(t.q, k.id)) from tries t cross join pg_temp.who_ u cross join public.tasks k where k.key like 'SX-%'
  union all
  select 'new', u.w, substr(x.full_name, 4), pg_temp.may(pg_temp.p(u.n::int), pg_temp.new_for(x.id, x.department_id)) from pg_temp.who_ u cross join public.people x where x.full_name like 'SX %'
  union all
  select 'new', u.w, 'self', pg_temp.may(pg_temp.p(u.n::int), pg_temp.new_for(x.id, x.department_id)) from pg_temp.who_ u join public.people x on x.id = pg_temp.p(u.n::int)
  union all
  select 'rights ' || k.r, u.w, substr(t.key, 4), case when pg_temp.says(pg_temp.p(u.n::int), format('select public.task_edit_rights(%L)', t.id)) = k.r then 'yes' else 'no' end
  from pg_temp.who_ u cross join public.tasks t cross join unnest('{all,details,hand_on}'::text[]) k(r) where t.key like 'SX-%' $$;
create temp table now_ as select * from pg_temp.world();
-- END OF THE WORLD (the report compares this table with the one of the database before the migration)

-- The same company without the new rule: nobody heads a task.
create temp table defs_ as select pg_get_functiondef(f::regprocedure) as def from unnest('{private.task_fits(uuid\,uuid),private.heads_task(uuid\,uuid\,uuid)}'::text[]) f;
create or replace function private.task_fits(p_assignee uuid, p_department uuid) returns boolean language sql stable as $$ select false $$;
create or replace function private.heads_task(p_assignee uuid, p_assigned_by uuid, p_department uuid) returns boolean language sql stable as $$ select false $$;
create temp table before_ as select * from pg_temp.world();
do $$ declare r record; begin for r in select def from defs_ loop execute r.def; end loop; end $$;

select is((select count(*)::int from now_), 14 * (16 * 25 + 18 + 1 + 3 * 25), 'every role was tried on every task and every person');
select is((select coalesce(string_agg(who || ' ' || act || ' ' || whose, ', '), 'nobody') from before_ b join now_ n using (act, who, whose) where b.may = 'yes' and n.may = 'no'), 'nobody', 'nobody lost anything');
select is((select string_agg(distinct who, ' ') from before_ b join now_ n using (act, who, whose) where b.may <> n.may), 'hos', 'and only the Head of Sales gained');
create function pg_temp.gained(p_act text) returns text language sql as $$
  select coalesce(string_agg(n.whose, ', ' order by n.whose), 'nothing') from now_ n join before_ b using (act, who, whose) where n.act = $1 and n.who = 'hos' and n.may = 'yes' and b.may = 'no' $$;
create function pg_temp.can(p_who text, p_act text) returns text language sql as $$
  select coalesce(string_agg(n.whose, ', ' order by n.whose), 'nothing') from now_ n where n.act = $2 and n.who = $1 and n.may = 'yes' $$;
select is(pg_temp.can('hos', 'new'), pg_temp.can('bh', 'new'), 'new tasks: for the same people as the Business Head');
select is((select count(*)::int from now_ where who = 'hos' and act = 'new' and may = 'yes'), 19, 'who are somebody of each of the 14 departments, four people more and themself');
select is(array(select distinct pg_temp.gained(a) from unnest('{title,cancel,reviewer,note,"rights all"}'::text[]) a), array['exec2, given, given open, left, sales, sales open, sales_ops'],
  'the words, a cancelled one, the reviewer and notes: what they gave themselves, and the tasks of the sales people whoever gave them');
select is(array(select distinct pg_temp.gained(a) from unnest('{due,"to sales"}'::text[]) a), array['given open, sales open'], 'the day and who does it: the same, but not once the work is handed in');
select is(pg_temp.gained('to agency'), 'given open', 'to another team: only what they gave themselves');
select is(array(select pg_temp.gained(a) from unnest('{evidence,step}'::text[]) a), '{"exec2, left, sales, sales open, sales_ops","exec2, left, sales, sales_ops"}'::text[], 'the work itself: that of the sales people, as a Team Lead; never of another team');
select is(array(select pg_temp.gained(a) from unnest('{out,read,start,approve,return,template,"rights details","rights hand_on"}'::text[]) a), array_fill('nothing'::text, array[8]),
  'nothing new: another department, reading, deciding, recurring work');
select is(pg_temp.can('hos', 'approve'), 'exec2, left, sales, sales in seo, sales_ops', 'they decide on the work of the same people as before: not on what they gave to another team, nor on their own');
select is((select string_agg(distinct act, ',' order by act) from now_ where who = 'hos' and whose = 'sales in seo' and may = 'yes'), 'approve,read,return,start', 'a task of a sales person in another department that somebody else gave: the check, and nothing else');
select is((select string_agg(distinct whose, ', ' order by whose) from now_ where who = 'hos' and act not in ('new', 'template') and may = 'yes'), 'exec2, given, given open, left, own, sales, sales in seo, sales open, sales_ops',
  'having given somebody a task opens no other: not the person''s others (seo, seo open, seo in sales), nor another one of their department');
select is((select string_agg(distinct who, ',' order by who) from now_ where act = 'new' and may = 'yes' and who in ('hr', 'talent', 'fin', 'exec', 'ops', 'admin')), null, 'HR, Talent, Finance, Sales, Sales Operations and the Portal Admin file none');

-- ---- the words ----
select is(pg_temp.says(pg_temp.p(5), pg_temp.new_for(pg_temp.i('seo'), pg_temp.d('studio'))), 'tasks: choose the department of the person who gets the task (docs/04 §3)', 'a task stands in the department of whoever does it');
select is(pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.i('sales'), pg_temp.d('sales_ops'))) || pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.i('sales'), pg_temp.d('seo'))), 'yesno', 'for the sales people in either of their two');
select is((select string_agg(pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.p(n), pg_temp.d(c))), ' ' order by o) from (values (1, 3, 'seo'), (2, 3, 'finance'), (3, 14, 'finance'), (4, 1, 'management')) v(o, n, c)), 'yes no yes yes', 'somebody without a department: one of their unit; the Founder and the Portal Admin as the Business Head may');
select is(pg_temp.says(pg_temp.p(5), format('update public.tasks set assignee_id = %L where id = %L', pg_temp.i('seo'), pg_temp.i('t sales open'))),
  'tasks: a task that somebody else gave to the sales people stays in Sales and Sales Operations; the Head of Sales gives a new one to another team (docs/04 §3)', 'what the Business Head gave to Sales stays there');
select is(pg_temp.says(pg_temp.p(5), format('select key from public.task_move(%L, ''approved'')', pg_temp.i('t given'))),
  'tasks: the Head of Sales gave this task and cancels it; whoever does it moves it on, and whoever checks that person decides on it (docs/04 §3)', 'what they gave to another team is approved there');
select is(pg_temp.says(pg_temp.p(5), format('update public.tasks set due_at = now() where id = %L', pg_temp.i('t given'))), 'tasks: this work was handed in, so its person and its due time stay for good; give a new task instead (docs/02 F8)', 'and once handed in it is not made late');
select is(pg_temp.says(pg_temp.p(5), format('update public.tasks set deliverable_url = ''https://example.com/x'' where id = %L', pg_temp.i('t given open'))), 'tasks: the evidence and the progress of a task belong to whoever does it (docs/04 §3)', 'nor is its evidence theirs');
select is(pg_temp.says(pg_temp.p(5), format('update public.tasks set title = ''x'' where id = %L', pg_temp.i('t sales in seo'))),
  'tasks: whoever checks this work approves it or asks for changes once it is submitted, and changes nothing else on it (docs/04 §3)', 'a task on the list of another department');
select is(pg_temp.says(pg_temp.p(11), pg_temp.new_for(pg_temp.i('talent'), pg_temp.d('talent'))),
  'tasks: this role does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers, Team Leads and employees do (docs/04 §3)', 'HR files none, as before');

-- ---- a client, a project, the reviewer ----
create temp table b_ as select (select id from public.brands where slug = 'demo-foods') as seen;
grant select on b_ to authenticated;
select is(pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.i('seo'), pg_temp.d('seo'), 'brand_id=' || (select seen from b_))) || pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.p(5), pg_temp.d('sales'), 'brand_id=' || (select seen from b_))), 'yesyes', 'with a client they see');
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, brand_id)
select pg_temp.i('for brand'), 'SX-brand', 'SX brand', d.id, d.unit_id, pg_temp.p(5), pg_temp.i('studio'), now() + interval '2 days', (select seen from b_) from public.departments d where d.code = 'studio';
select is(array[pg_temp.says(pg_temp.i('studio'), format('select count(*)::text from public.tasks where id = %L', pg_temp.i('for brand'))), pg_temp.says(pg_temp.i('studio'), format('select count(*)::text from public.brands where id = %L', (select seen from b_))),
  pg_temp.says(pg_temp.p(5), format('select public.task_assignee_lacks_client(%L)::text', pg_temp.i('for brand')))], '{1,0,true}'::text[], 'whoever gets it opens the task and not the client by it, and the page says so to the Head of Sales, as to the Business Head');
-- Every project, by who sees it: the task of the Head of Sales goes with those and no others.
select is((select count(*)::int from public.projects x where x.brand_id is null or x.brand_id is not null), (select count(*)::int from public.projects x where
  (pg_temp.may(pg_temp.p(5), format('insert into public.tasks (title, department_id, assigned_by, assignee_id, due_at, brand_id, project_id) values (''SX p'', %L, %L, %L, now() + interval ''1 day'', %L, %L)', pg_temp.d('seo'), pg_temp.p(5), pg_temp.i('seo'), x.brand_id, x.id)) = 'yes')
  = (pg_temp.says(pg_temp.p(5), format('select public.can_see_project(%L)::text', x.id)) = 'true')), 'with a project when they can see it, and only then');
select is((select string_agg(right(r::text, 2) || pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.i('sales'), pg_temp.d('sales'), 'reviewer_id=' || r)), ' ' order by r) from unnest(array[pg_temp.p(2), pg_temp.p(5), pg_temp.p(9), pg_temp.p(11)]) r),
  '02yes 05yes 09no 11no', 'the reviewer by the rule there is: for a sales person themself or the Business Head');
select is((select string_agg(right(r::text, 2) || pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.p(10), pg_temp.d('social_media'), 'reviewer_id=' || r)), ' ' order by r) from unnest(array[pg_temp.p(2), pg_temp.p(5), pg_temp.p(9), pg_temp.p(11)]) r),
  '02yes 05no 09yes 11no', 'for somebody of another team their Team Lead or the Business Head, never themself');
select is(pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.p(5), pg_temp.d('sales'), 'reviewer_id=' || pg_temp.p(5))) || pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.p(5), pg_temp.d('sales'), 'reviewer_id=' || pg_temp.p(2))), 'noyes', 'never themself for their own');
update public.people set employment_status = 'exited', exit_on = private.today() - 1 where id = pg_temp.i('left');
select is(pg_temp.may(pg_temp.p(5), pg_temp.new_for(pg_temp.i('left'), pg_temp.d('sales'))), 'no', 'nobody gives a task to somebody who left');

-- ---- one task from its first day to its last, for a sales person and for another team ----
create function pg_temp.mv(n uuid, t uuid, s text, r text default null) returns text language sql as $$
  select coalesce(pg_temp.says($1, format('select key from public.task_move(%L, %L%s)', $2, $3, coalesce(', ' || quote_literal($4), ''))), 'nothing') $$;
select matches(pg_temp.says(pg_temp.p(5), pg_temp.new_for(x.id, x.department_id)), '^KG-', 'filed for ' || x.full_name || ', with the key of the database') from public.people x where x.id in (pg_temp.i('exec2'), pg_temp.p(10)) order by x.full_name;
create temp table one_ as select id, assignee_id from public.tasks where title = 'SX new';
do $$ begin perform pg_temp.mv(o.assignee_id, o.id, 'in_progress'), pg_temp.mv(o.assignee_id, o.id, 'submitted'), pg_temp.mv(pg_temp.p(5), o.id, 'approved') from one_ o; perform pg_temp.mv(pg_temp.p(9), o.id, 'approved') from one_ o where o.assignee_id = pg_temp.p(10); end $$;
select is((select string_agg(status || ' ' || first_pass || ' ' || (select right(r.reviewer_id::text, 2) from public.reviews r where r.record_id = t.id), ', ' order by t.assignee_id = pg_temp.p(10)) from public.tasks t where t.title = 'SX new'),
  'approved true 05, approved true 09', 'the first is approved by the Head of Sales, the second by the Team Lead of that person');
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
select pg_temp.i('swap'), 'SX-swap', 'SX swap', d.id, d.unit_id, pg_temp.p(5), pg_temp.p(5), 'in_progress', now() + interval '1 day' from public.departments d where d.code = 'sales';
select is(array[pg_temp.may(pg_temp.p(5), format('update public.tasks set assignee_id = %L where id = %L', pg_temp.i('sales'), pg_temp.i('swap'))), pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''cancelled'', ''x'')', pg_temp.i('swap'))),
  pg_temp.may(pg_temp.p(5), format('update public.tasks set due_at = now() where id = %L', pg_temp.i('swap'))), pg_temp.may(pg_temp.p(5), format('update public.tasks set assignee_id = %L where id = %L', pg_temp.p(5), pg_temp.i('t given open')))], '{no,no,no,no}'::text[],
  'their own: not handed on, cancelled or moved by them, and none is taken over to be their own, as for a Team Lead');
do $$ begin perform pg_temp.mv(pg_temp.p(5), pg_temp.i('swap'), 'submitted'); end $$;
select is(pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('swap'))) || pg_temp.may(pg_temp.p(2), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('swap'))), 'noyes', 'nor approved: the Business Head does');

-- ---- the review of part 1 ----
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select pg_temp.i(v.k), pg_temp.i(v.k), 'sx.' || v.k || '@kigantoglobal.test', 'SX ' || v.k, 'team_lead', d.unit_id, d.id, pg_temp.p(2), 'active', '2024-01-01' from (values ('lead seo', 'seo'), ('lead studio', 'studio')) v(k, c) join public.departments d on d.code = v.c;
update public.departments set lead_person_id = pg_temp.i('lead ' || code) where code in ('seo', 'studio');
-- A task given by p_by, standing in the department of its person, and its state.
create function pg_temp.task(k text, p_by uuid, p_for text, p_reviewer uuid default null, p_status text default 'assigned') returns uuid language sql as $$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at)
  select pg_temp.i('r ' || k), 'SXR-' || k, 'SX review', p.department_id, p.unit_id, p_by, p.id, p_reviewer, p_status::public.task_status, now() + interval '3 days' from public.people p where p.id = pg_temp.i(p_for) returning id $$;
create function pg_temp.keeps(p_task uuid) returns text language sql as $$
  select pg_temp.may(pg_temp.p(5), format('update public.tasks set assignee_id = %L where id = %L', pg_temp.i('studio'), p_task)) || ' '
      || pg_temp.may(pg_temp.p(5), format('update public.tasks set due_at = due_at + interval ''1 day'' where id = %L', p_task)) || ' ' || pg_temp.says(pg_temp.p(5), format('select public.task_stays_with_person(%L)::text', p_task)) $$;
-- 1a. Handed in, cancelled, opened again.
create temp table f_ as select pg_temp.task('a', pg_temp.p(5), 'seo') as a, pg_temp.task('b', pg_temp.p(5), 'sales') as b, pg_temp.task('c', pg_temp.p(2), 'sales') as c, pg_temp.task('n', pg_temp.p(5), 'seo') as n;
select is(pg_temp.keeps(a), 'yes yes false', 'before it is handed in, the person and the day of a task they gave are theirs to change') from f_;
do $$ begin perform pg_temp.mv(pg_temp.i('seo'), a, 'in_progress'), pg_temp.mv(pg_temp.i('seo'), a, 'submitted'), pg_temp.mv(pg_temp.p(5), a, 'cancelled', 'x'), pg_temp.mv(pg_temp.p(5), a, 'assigned') from f_; end $$;
select is((select t.status::text from public.tasks t join f_ on f_.a = t.id) || ' ' || pg_temp.keeps(a), 'assigned no no true', '1: handed in, cancelled and opened again: person and day stay') from f_;
do $$ begin update public.tasks set submitted_at = null where id = (select a from f_); end $$;
select is(pg_temp.keeps(a), 'no no true', 'which the history says, also without the time on the task') from f_;
do $$ begin perform pg_temp.mv(pg_temp.p(5), n, 'cancelled', 'x'), pg_temp.mv(pg_temp.p(5), n, 'assigned') from f_; end $$;
select is(pg_temp.keeps(n), 'yes yes false', 'one that was never handed in may still go to somebody else after that') from f_;
-- 1b. Approved through a sales person, then given to somebody who did nothing.
do $$ begin perform pg_temp.mv(pg_temp.i('sales'), x, 'in_progress'), pg_temp.mv(pg_temp.i('sales'), x, 'submitted'), pg_temp.mv(pg_temp.p(5), x, 'changes_requested', 'Again') from f_, unnest(array[b, c]) x; end $$;
select is(pg_temp.keeps(b) || ', ' || pg_temp.keeps(c), 'no no true, no no true', 'sent back counts as handed in, for the sales people too, whoever gave it') from f_;
do $$ begin perform pg_temp.mv(pg_temp.i('sales'), b, 'in_progress') from f_; end $$;
select is(pg_temp.keeps(b), 'no no true', 'also while the changes are made') from f_;
do $$ begin perform pg_temp.mv(pg_temp.i('sales'), b, 'submitted'), pg_temp.mv(pg_temp.p(5), b, 'approved') from f_; end $$;
select is(pg_temp.keeps(b), 'no no true', '1: an approved one goes to nobody else') from f_;
do $$ begin perform pg_temp.mv(pg_temp.p(5), b, 'closed') from f_; end $$;
select is((select t.status::text from public.tasks t join f_ on f_.b = t.id) || ' ' || pg_temp.keeps(b), 'closed no no true', 'nor a closed one') from f_;
select is(pg_temp.may(pg_temp.p(2), format('update public.tasks set assignee_id = %L where id = %L', pg_temp.i('exec2'), c)) || pg_temp.says(pg_temp.p(2), format('select public.task_stays_with_person(%L)::text', c)), 'yesfalse', 'the Business Head may still, as before') from f_;

-- 2. The department follows the person, and the checker is one who may.
create function pg_temp.moved(p_who uuid, k text, p_by uuid, p_from text, p_to uuid, p_reviewer uuid default null, p_more text default '') returns text language plpgsql as $$
declare
  t uuid := pg_temp.task(k, p_by, p_from, p_reviewer); v text;
begin
  v := pg_temp.says(p_who, format('update public.tasks set assignee_id = %L%s where id = %L returning ''ok''', p_to, p_more, t));
  return (select concat_ws(' ', v, d.code, (x.unit_id = d.unit_id)::text, coalesce((select p.full_name from public.people p where p.id = x.reviewer_id), '-')) from public.tasks x join public.departments d on d.id = x.department_id where x.id = t);
end $$;
select is(array(select pg_temp.moved(w, 'm1' || w, pg_temp.p(5), 'seo', pg_temp.i('studio'), pg_temp.i('lead seo')) from unnest(array[pg_temp.p(5), pg_temp.p(2), pg_temp.p(1)]) w), array_fill('ok studio true SX lead studio'::text, array[3]),
  '2: from SEO to somebody of Studio: the task stands in Studio and its Team Lead checks it, for the Head of Sales, the Business Head and the Founder');
select is(array(select pg_temp.may(w, format('select * from public.task_move(%L, ''cancelled'', ''x'')', pg_temp.i('r m1' || pg_temp.p(5)))) from unnest(array[pg_temp.i('lead studio'), pg_temp.i('lead seo')]) w), '{yes,no}'::text[], 'so the lead of the new person decides on it, and the one of the old no more');
select is(pg_temp.moved(pg_temp.p(5), 'm2', pg_temp.p(5), 'sales', pg_temp.i('studio')), 'ok studio true -', 'from a sales person, without a reviewer: the lead of Studio has it on the list');
select is(pg_temp.moved(pg_temp.p(2), 'm3', pg_temp.p(2), 'seo', pg_temp.i('studio'), pg_temp.p(2)), 'ok studio true ' || (select full_name from public.people where id = pg_temp.p(2)), 'a reviewer who still may stays');
select is(pg_temp.moved(pg_temp.p(2), 'm4', pg_temp.p(2), 'seo', pg_temp.i('studio'), null, format(', department_id = %L', pg_temp.d('social_media'))), 'ok social_media true -', 'a department chosen in the same change stays');
select is(pg_temp.moved(pg_temp.p(2), 'm5', pg_temp.p(2), 'seo', pg_temp.p(3)), 'ok seo true -', 'to somebody without a department: it stays where it is');
do $$ begin perform pg_temp.task('m6', pg_temp.p(2), 'seo'); update public.tasks set department_id = pg_temp.d('tech'), unit_id = (select unit_id from public.departments where code = 'tech') where id = pg_temp.i('r m6'); end $$;
select is(pg_temp.says(pg_temp.p(2), format('update public.tasks set assignee_id = %L where id = %L returning (select d.code from public.departments d where d.id = department_id)', pg_temp.i('studio'), pg_temp.i('r m6'))), 'tech', 'one that stood in another department than its person''s stays there');
select is(pg_temp.moved(pg_temp.i('lead seo'), 'm7', pg_temp.i('lead seo'), 'seo', pg_temp.i('studio')), 'ok seo true -', 'a Team Lead moves none out of their department, as before');
select is(pg_temp.moved(pg_temp.p(5), 'm8', pg_temp.p(2), 'sales', pg_temp.i('sales_ops')), 'ok sales_ops true -', 'and between Sales and Sales Operations it follows too');

-- 3. No due time that is over.
create function pg_temp.late(p_who uuid) returns text language sql as $$
  select pg_temp.says(p_who, format('insert into public.tasks (title, department_id, assigned_by, assignee_id, due_at) values (''SX late'', %L, %L, %L, now() - interval ''1 minute'') returning ''ok''', pg_temp.d('studio'), p_who, pg_temp.i('studio'))) $$;
select is(pg_temp.late(pg_temp.p(5)) || ' | ' || pg_temp.says(pg_temp.p(5), format('update public.tasks set due_at = now() - interval ''1 minute'' where id = %L', n)),
  'tasks: this due time is over already; choose a later one (docs/02 F8) | tasks: this due time is over already; choose a later one (docs/02 F8)', '3: the Head of Sales gives no day that is over, and moves none there') from f_;
select is(pg_temp.late(pg_temp.p(2)) || pg_temp.late(pg_temp.i('lead studio')), 'okok', 'the others may, as before');
do $$ begin update public.tasks set due_at = now() - interval '1 day' where id = (select n from f_); end $$;
select is(pg_temp.may(pg_temp.p(5), format('update public.tasks set title = ''x'' where id = %L', n)), 'yes', 'a task that is late may still be changed otherwise') from f_;

-- 4 and 5. Written down in docs/04 note 26: kept.
insert into public.blockers (id, task_id, raised_by, owner_id, impact, needed_from_id) select pg_temp.i('blk ' || k), t, pg_temp.i('seo'), pg_temp.i('seo'), 'SX', pg_temp.p(2) from (select 'gave' as k, n as t from f_ union all select 'other', pg_temp.i('t seo open')) x;
select is(array(select pg_temp.may(pg_temp.p(5), format('update public.blockers set next_action = ''x'' where id = %L', pg_temp.i('blk ' || k))) from unnest('{gave,other}'::text[]) k), '{yes,no}'::text[], '4: they move the blockers of a task they gave, and of no other');
select is(pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''closed'')', pg_temp.i('t sales open'))) || pg_temp.may(pg_temp.i('lead seo'), format('select * from public.task_move(%L, ''closed'')', pg_temp.i('t seo open'))) || pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''closed'')', n)), 'yesyesno',
  '5: they close a task of a sales person that was never handed in, as a Team Lead in their department; of another team none') from f_;

-- 6. Somebody without a department.
select is(pg_temp.says(pg_temp.p(5), pg_temp.new_for(pg_temp.p(3), pg_temp.d('sales'))), 'tasks: this person has no department; choose one of ' || (select u.name from public.business_units u join public.people p on p.unit_id = u.id where p.id = pg_temp.p(3)) || ' (docs/04 §3)', '6: the refusal says from which branch to choose');

-- ---- covers ----
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(5), pg_temp.p(12), private.today(), private.today(), '{approvals}'), (pg_temp.p(11), pg_temp.p(5), private.today(), private.today(), '{approvals}');
select is(array[pg_temp.may(pg_temp.p(12), pg_temp.new_for(pg_temp.i('sales'), pg_temp.d('sales'))), pg_temp.may(pg_temp.p(12), format('update public.tasks set title = ''x'' where id = %L', pg_temp.i('t sales'))), pg_temp.may(pg_temp.p(12), format('update public.tasks set title = ''x'' where id = %L', pg_temp.i('t given'))), pg_temp.may(pg_temp.p(12), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('t sales')))],
  '{no,no,no,yes}'::text[], 'whoever covers for them checks, and files and changes nothing');
select is(array[pg_temp.may(pg_temp.p(5), format('update public.tasks set title = ''x'' where id = %L', pg_temp.i('t talent'))), pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('t talent')))],
  '{no,yes}'::text[], 'and when they cover for HR, they check Talent and change nothing there that they did not give');
delete from public.delegations;

-- ---- from a remark and an alert ----
create function pg_temp.remark(p_owner uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.threads (record_type, record_id, record_label, page_key, type, status, created_by, assignee_id, brand_id, department_id, due_at)
  values ('brand', (select seen from b_), 'Demo Foods', 'brand:demo-foods', 'instruction', 'open', pg_temp.p(5), p_owner, (select seen from b_), pg_temp.d('account_management'), now() + interval '2 days') returning id into v;
  insert into public.thread_messages (thread_id, author_id, kind, body) values (v, pg_temp.p(5), 'message', 'SX call them back') returning id into v;
  return v;
end $$;
select is(pg_temp.says(pg_temp.p(5), format('select record_type || '' '' || created from public.promote_thread(%L, ''task'')', pg_temp.remark(pg_temp.p(n)))), 'task true', 'a remark on a client becomes a task of its owner: ' || n) from unnest('{7,8}'::int[]) n;
select is((select string_agg(right(t.assignee_id::text, 2) || ' ' || d.code || ' ' || (t.brand_id = (select seen from b_)), ', ' order by t.assignee_id) from public.tasks t join public.departments d on d.id = t.department_id where t.title = 'SX call them back'),
  '07 sales_ops true, 08 account_management true', 'in the department of that person, with the client');
do $$ declare m uuid := pg_temp.remark(pg_temp.p(7)); begin update public.threads t set due_at = now() - interval '2 days' from public.thread_messages x where x.id = m and t.id = x.thread_id;
  update public.thread_messages set body = 'SX late remark' where id = m; perform set_config('sx.late', m::text, true); end $$;
select is(pg_temp.says(pg_temp.p(5), format('select created::text from public.promote_thread(%L, ''task'')', current_setting('sx.late'))), 'true', 'a remark that is late already becomes one too');
select is((select (t.due_at > now())::text from public.tasks t where t.title = 'SX late remark'), 'true', 'with a day that is not over');
create temp table al_ as select null::uuid as id;
grant select on al_ to authenticated;
with x as (insert into public.alerts (rule_code, dedupe_key, title, detail, link_path, severity, state, record_type, record_id, owner_id, department_id, first_seen_at, last_seen_at)
  select r.code, 'sx:1', 'SX late', 'x', '/tasks', 'high', 'open', 'task', pg_temp.i('t sales'), pg_temp.p(5), pg_temp.d('sales'), now(), now() from public.alert_rules r where r.code = 'task_overdue' returning id) update al_ set id = x.id from x;
select is(pg_temp.says(pg_temp.p(5), 'select (w #>> ''{may,make_task}'') || '' '' || (w #>> ''{task_for,0,id}'') from public.alert_window((select id from al_)) w'), 'true ' || pg_temp.p(5), 'the window of an alert offers them a task');
select is(pg_temp.says(pg_temp.p(5), 'select created::text from public.alert_make_task((select id from al_), ''SX from an alert'')'), 'true', 'and makes it');
select is((select source || ' ' || right(assignee_id::text, 2) from public.tasks where title = 'SX from an alert'), 'alert 05', 'linked to the alert');
insert into public.decisions (id, title, owner_id, decider_id, required_by, status, decision, decided_at) values (pg_temp.i('dec'), 'SX decision', pg_temp.p(5), pg_temp.p(2), private.today(), 'decided', 'Yes', now());
select is(pg_temp.may(pg_temp.p(5), format('insert into public.tasks (title, department_id, assigned_by, assignee_id, due_at, source, source_ref) values (''x'', %L, %L, %L, now() + interval ''1 day'', ''decision'', %L)', pg_temp.d('seo'), pg_temp.p(5), pg_temp.i('seo'), pg_temp.i('dec'))), 'yes', 'a task that follows from a decision');

-- ---- handoffs and the CSV file, as they were ----
select is((select string_agg(u.w, ',' order by u.n) from who_ u join public.people p on p.id = pg_temp.p(u.n::int) where pg_temp.may(p.id, format('insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, status) values (%L, %L, public.current_person_id(), private.today() + 5, ''requested'')', p.department_id, pg_temp.d('studio'))) = 'yes'),
  'founder,bh,oh,am,tl,emp', 'who asks for a handoff');
select is((select string_agg(u.w, ',' order by u.n) from who_ u where pg_temp.says(pg_temp.p(u.n::int), 'select private.import_may_load(''tasks'')::text') = 'true'), 'founder,bh,admin', 'who loads the CSV file of tasks');
select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r, unnest('{private.sales_departments(),private.task_fits(uuid\,uuid),private.heads_task(uuid\,uuid\,uuid)}'::text[]) f where has_function_privilege(r, f, 'execute')
  union all select 'anon', 'can_head_task' where has_function_privilege('anon', 'public.can_head_task(uuid)', 'execute') $$, 'nobody asks the rules directly');
-- ---- a live sheet that acts for them ----
create function pg_temp.sheet(p_as uuid, p_rows jsonb) returns text language plpgsql as $$
declare
  v_file uuid; v_tab uuid; r jsonb; h text[] := '{title,department_code,assignee_work_email,due_at,priority,effort}';
begin
  -- The same tab again, for a second look at it.
  select b.id into v_tab from public.sheet_tabs b join public.sheet_files f on f.id = b.file_id where f.file_id = 'sx-tasks-' || p_as;
  if v_tab is null then
  insert into public.sheet_files (file_id, title, status, connected_by) values ('sx-tasks-' || p_as, 'SX', 'connected', pg_temp.p(2)) returning id into v_file;
  insert into public.sheet_tabs (file_id, gid, title, kind, person_id, person_role, status, started_at)
  values (v_file, 0, 'tasks', 'tasks', p_as, (select p.role from public.people p where p.id = p_as), 'first', now()) returning id into v_tab;
  end if;
  execute 'set local role service_role';
  r := public.sheet_rows_take(v_tab, h, p_rows);
  execute 'reset role';
  return (select string_agg(case when x ->> 'status' = 'saved' then 'saved' else x ->> 'text' end, ' | ' order by o) from jsonb_array_elements(r -> 'rows') with ordinality y(x, o));
end $$;
create function pg_temp.row_(n int, d text, w text, p_days int default 9, p_priority text default 'normal') returns jsonb language sql as $$
  select jsonb_build_object('id', 'r' || n, 'n', n, 'hash', md5(d || w || p_days || p_priority), 'v', jsonb_build_array('SX sheet ' || n, d, 'sx.' || w || '@kigantoglobal.test', (private.today() + p_days) || ' 18:00', p_priority, 's')) $$;
select is(pg_temp.sheet(pg_temp.p(5), jsonb_build_array(pg_temp.row_(2, 'seo', 'seo'), pg_temp.row_(3, 'sales', 'sales'), pg_temp.row_(4, 'studio', 'seo'))),
  'saved | saved | Not saved: choose the department of the person who gets the task', 'the sheet of tasks follows the same rule');
-- Only the person is another one in the sheet; then only the priority, while its department still has the old word.
select is(pg_temp.sheet(pg_temp.p(5), jsonb_build_array(pg_temp.row_(2, 'seo', 'studio'))), 'saved', 'another person in the sheet');
select is((select d.code from public.tasks t join public.departments d on d.id = t.department_id where t.title = 'SX sheet 2'), 'studio', 'the department follows there too');
select is(pg_temp.sheet(pg_temp.p(5), jsonb_build_array(pg_temp.row_(2, 'seo', 'studio', 9, 'high'))), 'saved', 'the next change of the row');
select is((select d.code || ' ' || t.priority from public.tasks t join public.departments d on d.id = t.department_id where t.title = 'SX sheet 2'), 'studio high', 'does not take it back');
do $$ begin perform pg_temp.mv(pg_temp.i('studio'), t.id, 'in_progress'), pg_temp.mv(pg_temp.i('studio'), t.id, 'submitted') from public.tasks t where t.title = 'SX sheet 2'; end $$;
select is(pg_temp.sheet(pg_temp.p(5), jsonb_build_array(pg_temp.row_(2, 'seo', 'seo', 9, 'high'), pg_temp.row_(5, 'seo', 'seo', -3))),
  'Not saved: this work was handed in, so its person and its due time stay for good; give a new task instead | Not saved: this due time is over already; choose a later one', 'nor does it change what was handed in, or give a day that is over');
select is(pg_temp.sheet(pg_temp.p(6), jsonb_build_array(pg_temp.row_(2, 'sales', 'sales'))),
  'Not saved: this role does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers, Team Leads and employees do', 'one that acts for a sales executive files none');
select * from finish();
rollback;
