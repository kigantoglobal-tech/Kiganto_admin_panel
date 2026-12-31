-- Who checks the regular work (20261229031000_06_who_checks; Q-48, docs/04 §3 note 26): the Head of Sales the tasks of Sales
-- and Sales Operations, HR those of Talent; nothing else opens. Every role is tried on a task of somebody of every
-- department, before the rule and with it. Fictional rows, rolled back.
begin;
select plan(34);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('whochecks:' || p)::uuid $$;
create temp table who_ as select n, w from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n);
grant select on who_ to authenticated;
-- What a statement answers to this person, and nothing of it stays: "yes" (rows were hit), "no" (none, or refused).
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
-- The words of a refusal.
create function pg_temp.says(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'done';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q; exception when others then res := sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- Somebody of every department, all under the Business Head, so that no line of managers opens anything; and in Sales and
-- Talent also people of the checking roles.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select pg_temp.i(v.k), pg_temp.i(v.k), 'wc.' || v.k || '@kigantoglobal.test', 'WC ' || v.k, v.r::public.app_role, d.unit_id, d.id, pg_temp.p(2), 'active', '2024-01-01', now() - interval '60 days'
from (select d.code as k, 'employee' as r, d.code as c from public.departments d
      union all values ('hos2', 'sales_head', 'sales'), ('bh2', 'business_head', 'sales'), ('hr2', 'hr', 'talent'), ('exec2', 'sales_exec', 'sales')) v(k, r, c)
join public.departments d on d.code = v.c;
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at, submitted_at)
select pg_temp.i('t ' || p.full_name), 'WC-' || substr(p.full_name, 4), 'WC task', p.department_id, p.unit_id, pg_temp.p(2), p.id, 'submitted', now() + interval '2 days', now()
from public.people p where p.full_name like 'WC %';

create temp table tries (act text, q text);
insert into tries values
  ('read', 'select 1 from public.tasks where id = %1$L'), ('history', 'select 1 from public.tasks t where t.id = %1$L and public.can_see_record(''task'', t.id)'),
  ('start', 'select * from public.task_move(%1$L, ''under_review'')'), ('approve', 'select * from public.task_move(%1$L, ''approved'')'), ('return', 'select * from public.task_move(%1$L, ''changes_requested'', ''Again'')'),
  ('cancel', 'select * from public.task_move(%1$L, ''cancelled'', ''Why'')'), ('back', 'select * from public.task_move(%1$L, ''in_progress'')'),
  ('title', 'update public.tasks set title = ''x'' where id = %1$L'), ('due', 'update public.tasks set due_at = now() + interval ''9 days'' where id = %1$L'),
  ('assignee', 'update public.tasks set assignee_id = ''a0000000-0000-4000-8000-000000000010'' where id = %1$L'), ('reviewer', 'update public.tasks set reviewer_id = ''a0000000-0000-4000-8000-000000000002'' where id = %1$L'),
  ('both', 'update public.tasks set status = ''approved'', title = ''x'' where id = %1$L'), ('note', 'insert into public.task_events (task_id, actor_id, kind, note) values (%1$L, public.current_person_id(), ''note'', ''x'')');
create function pg_temp.world() returns table (act text, who text, whose text, may text) language sql as $$
  select t.act, u.w, x.k, pg_temp.may(pg_temp.p(u.n::int), format(t.q, pg_temp.i('t WC ' || x.k)))
  from tries t cross join pg_temp.who_ u cross join (select substr(p.full_name, 4) as k from public.people p where p.full_name like 'WC %') x $$;
create temp table now_ as select * from pg_temp.world();
-- The same company without the rule.
create or replace function private.task_check_rule() returns table (role public.app_role, department text) language sql immutable set search_path = public, pg_temp as $$ select 'hr'::public.app_role, 'x' where false $$;
create temp table before_ as select * from pg_temp.world();
create or replace function private.task_check_rule() returns table (role public.app_role, department text) language sql immutable set search_path = public, pg_temp as $$
  values ('sales_head'::public.app_role, 'sales'), ('sales_head', 'sales_ops'), ('hr', 'talent') $$;

select is((select count(*)::int from now_), 13 * 14 * 18, 'every role was tried on somebody of each of the 14 departments and four people more');
select is((select count(*)::int from before_ b join now_ n using (act, who, whose) where b.may = 'yes' and n.may = 'no'), 0, 'nobody lost anything');
create function pg_temp.gained(p_act text) returns text language sql as $$
  select coalesce(string_agg(n.who || ' ' || n.whose, ', ' order by n.who, n.whose), 'nobody') from now_ n join before_ b using (act, who, whose) where n.act = $1 and n.may = 'yes' and b.may = 'no' $$;
select is(array(select distinct pg_temp.gained(a) from unnest('{read,history,start,approve,return}'::text[]) a), array['hos exec2, hos sales, hos sales_ops, hr talent'],
  'the Head of Sales reads and decides on the tasks of Sales and Sales Operations, HR on those of Talent: nothing else is new, of no department and for no role');
select is(array(select distinct pg_temp.gained(a) from unnest('{cancel,back,title,due,assignee,reviewer,both,note}'::text[]) a), array['hos exec2, hos sales, hos sales_ops', 'nobody'],
  'beside the decision HR changes nothing on them; the Head of Sales does since Q-50 (31 Dec 2026; 12_sales_head_tasks), and gives them to no other team');
select is((select string_agg(distinct whose, ' ' order by whose) from now_ where who = 'hr' and act = 'read' and may = 'yes'), 'talent', 'HR sees no other of these tasks');
select is((select string_agg(distinct n.whose, ' ' order by n.whose) from now_ n where n.who = 'bh' and n.act = 'approve' and n.may = 'yes'),
  (select string_agg(substr(p.full_name, 4), ' ' order by substr(p.full_name, 4)) from public.people p where p.full_name like 'WC %'), 'the Business Head still decides on everybody''s, those of the Head of Sales and HR included');

-- ---- own work, and before it is handed in ----
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at, submitted_at)
select pg_temp.i('own ' || p.id), 'WCO-' || p.role, 'WC own', p.department_id, p.unit_id, pg_temp.p(2), p.id, 'submitted', now() + interval '2 days', now() from public.people p where p.id in (pg_temp.p(5), pg_temp.p(11));
select is(array(select pg_temp.may(pg_temp.p(n), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('own ' || pg_temp.p(n)))) from unnest('{5,11}'::int[]) n), '{no,no}'::text[], 'neither approves their own');
update public.tasks set status = 'in_progress' where id = pg_temp.i('t WC sales');
select is(pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('t WC sales'))) || pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''under_review'')', pg_temp.i('t WC sales'))),
  'nono', 'nothing to decide while the work goes on');
update public.tasks set status = 'submitted' where id = pg_temp.i('t WC sales');
select is(pg_temp.says(pg_temp.p(11), format('update public.tasks set title = ''x'' where id = %L', pg_temp.i('t WC talent'))),
  'tasks: whoever checks this work approves it or asks for changes once it is submitted, and changes nothing else on it (docs/04 §3)', 'and the refusal of HR says why');
select is(pg_temp.may(pg_temp.p(11), $$ insert into public.tasks (title, department_id, assigned_by, assignee_id, due_at) select 'x', p.department_id, public.current_person_id(), p.id, now() from public.people p where p.full_name = 'WC talent' $$),
  'no', 'HR gives nobody a task');

-- ---- naming one, and the nightly job ----
select is((select string_agg(r || ' ' || a, ', ' order by r, a) from (values ('hos', pg_temp.p(5)), ('hr', pg_temp.p(11))) c(r, id) cross join (select substr(p.full_name, 4) as a, p.id as pid from public.people p where p.full_name like 'WC %') x
           where private.can_be_task_reviewer(c.id, x.pid, null, null)), 'hos exec2, hos sales, hos sales_ops, hr talent', 'they are named as reviewer for these people only');
select is((select string_agg(k || '=' || right(private.task_checker(pg_temp.i(k), dep, null)::text, 2), ' ' order by k) from (select substr(p.full_name, 4) as k, p.department_id as dep from public.people p where p.full_name like 'WC %') x where k not in ('hos2', 'bh2', 'hr2')),
  'account_management=02 ai=02 exec2=05 finance=02 hr=02 influencer=02 management=02 performance_ads=02 sales=05 sales_ops=05 seo=02 social_media=09 studio=02 talent=11 tech=02',
  'the job names them although these people report to the Business Head, the Team Lead where the department has one; the Business Head has the rest');
select is(array(select right(private.task_checker(x, (select p.department_id from public.people p where p.id = x), null)::text, 2) from unnest(array[pg_temp.i('hos2'), pg_temp.i('hr2'), pg_temp.p(5), pg_temp.p(11), pg_temp.p(6), pg_temp.p(7), pg_temp.p(12), pg_temp.p(10), pg_temp.p(2), pg_temp.i('bh2')]) x),
  '{02,02,02,02,05,05,11,09,01,01}'::text[], 'the Business Head has a Head of Sales and HR; the seeded people their own checkers; a Business Head the Founder, also one under the other Business Head');
update public.people set manager_id = pg_temp.p(9) where id = pg_temp.i('sales');
select is(right(private.task_checker(pg_temp.i('sales'), null, null)::text, 2), '09', 'a Team Lead above comes first');
update public.people set manager_id = pg_temp.p(2) where id = pg_temp.i('sales');

-- ---- a cover of their approvals ----
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(5), pg_temp.p(10), private.today(), private.today(), '{approvals}'), (pg_temp.p(11), pg_temp.p(12), private.today(), private.today(), '{approvals}'),
  (pg_temp.p(5), pg_temp.p(13), private.today(), private.today(), '{remarks}'), (pg_temp.p(5), pg_temp.i('exec2'), private.today() - 9, private.today() - 1, '{approvals}');
create function pg_temp.can(n uuid) returns text language sql as $$
  select coalesce(string_agg(x.k, ' ' order by x.k), '-') from (select t.id, substr(p.full_name, 4) as k from public.tasks t join public.people p on p.id = t.assignee_id where t.key like 'WC-%'
    union all select t.id, 'own ' || p.role from public.tasks t join public.people p on p.id = t.assignee_id where t.key like 'WCO-%') x where pg_temp.may($1, format('select * from public.task_move(%L, ''approved'')', x.id)) = 'yes' $$;
select is(array[pg_temp.can(pg_temp.p(10)), pg_temp.can(pg_temp.p(12)), pg_temp.can(pg_temp.p(13)), pg_temp.can(pg_temp.i('exec2'))], '{exec2 sales sales_ops,talent,-,-}'::text[],
  'who covers their approvals decides on the same, and not on the task of the one away; a cover of remarks or one that is over gives nothing');
select is(pg_temp.says(pg_temp.p(10), format('update public.tasks set due_at = now() where id = %L', pg_temp.i('t WC sales'))) like '%changes nothing else on it%', true, 'nor does the cover change anything else');

-- Who reads a task, asked the other way round (messages and remarks go by it): the same answer.
create temp table readers_ as select t.id, p.id as person, p.id = any (coalesce(threads.record_readers('task', t.id, null), '{}')) as listed, threads.person_sees(p.id, 'task', t.id, null) as sees
  from public.tasks t cross join public.people p where t.key like 'WC%' and p.auth_user_id is not null;
select is((select count(*) filter (where listed is distinct from sees) || ' of ' || (count(*) > 500)::text from readers_), '0 of true', 'whoever is told of a task is whoever reads it, the checkers and their covers included');

-- ---- the lists ----
create function pg_temp.waiting(p uuid) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select string_agg(t.key, ' ' order by t.key) into res from private.home_waiting() w join public.tasks t on t.id = w.record_id where w.key = 'task_review' and t.key like 'WC%';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(res, '-');
end $$;
select is(array[pg_temp.waiting(pg_temp.p(5)), pg_temp.waiting(pg_temp.p(11)), pg_temp.waiting(pg_temp.p(10)), pg_temp.waiting(pg_temp.p(13)), pg_temp.waiting(pg_temp.p(6))],
  '{WC-exec2 WC-sales WC-sales_ops,WC-talent,WC-exec2 WC-sales WC-sales_ops,-,-}'::text[], 'Waiting for my decision has the same tasks, for them and for whoever covers');
update public.tasks set reviewer_id = pg_temp.p(2) where id = pg_temp.i('t WC sales');
select is(pg_temp.waiting(pg_temp.p(5)) || ' / ' || pg_temp.may(pg_temp.p(5), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('t WC sales'))), 'WC-exec2 WC-sales_ops / yes',
  'one that names somebody else waits on that person''s list, as for every head, and they may still decide');

-- ---- recurring work that names somebody who leaves ----
create function pg_temp.told(n int) returns text language sql as $$ select coalesce(string_agg(x.title || ': ' || x.body, ' | ' order by x.title), '-') from public.notifications x where x.recipient_id = pg_temp.p(n) and x.title like 'Recurring work stopped: WC%' $$;
insert into public.task_templates (id, name, department_id, items, recurrence, gives_to, person_id, updated_by)
select pg_temp.i(k), 'WC ' || k, (select id from public.departments where code = c), '[{"title": "WC"}]', 'FREQ=DAILY', 'person', pg_temp.i(w), pg_temp.p(b)
from (values ('one', 'social_media', 'social_media', 9), ('two', null, 'finance', 2), ('off', 'social_media', 'social_media', 9)) v(k, c, w, b);
update public.task_templates set active = false where id = pg_temp.i('off');
create function pg_temp.lists(n int, p uuid) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(r.label || ' ' || coalesce(r.detail, '-'), ', ' order by r.label) into res from public.handover_records(p) r where r.kind = 'recurring';
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(res, 'none');
end $$;
select is(array[pg_temp.lists(2, pg_temp.i('social_media')), pg_temp.lists(2, pg_temp.i('finance')), pg_temp.lists(2, pg_temp.i('seo'))], '{WC one Social media,WC two -,none}'::text[], 'Handover lists the recurring work that names them, what is switched off left out');
create function pg_temp.hand(p_to uuid) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(9), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select concat_ws(' ', x ->> 'kind', x ->> 'moved', x -> 'problems' -> 0 ->> 'why') into res
    from jsonb_array_elements(public.hand_over(pg_temp.i('social_media'), jsonb_build_array(jsonb_build_object('kind', 'recurring', 'id', pg_temp.i('one'), 'to', p_to)), true) -> 'kinds') x;
  exception when others then res := sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
update public.people set manager_id = pg_temp.p(9) where id = pg_temp.i('social_media');
select is(array[pg_temp.hand(pg_temp.p(10)), pg_temp.hand(pg_temp.i('seo'))], '{recurring 1,"recurring 0 Choose somebody of this department"}'::text[], 'and the Team Lead gives it to somebody else of the department there');
do $$ begin perform tasks.create_recurring(private.today()); end $$;
select is(pg_temp.told(9) || pg_temp.told(2), '--', 'while they are here nobody is told anything');
update public.people set employment_status = 'exited', exit_on = private.today() - 1 where id in (pg_temp.i('social_media'), pg_temp.i('finance'));
do $$ begin perform tasks.create_recurring(private.today() + 1); perform tasks.create_recurring(private.today() + 2); end $$;
select is(pg_temp.told(9), 'Recurring work stopped: WC one: WC social_media has left, so nothing is created from it. Choose somebody else, or switch it off.', 'when they left, the Team Lead of the department is told, once');
select is(pg_temp.told(2), 'Recurring work stopped: WC two: WC finance has left, so nothing is created from it. Choose somebody else, or switch it off.', 'the Business Head of their own');
update public.task_templates set person_id = pg_temp.i('seo') where id = pg_temp.i('one');
do $$ begin perform tasks.create_recurring(private.today() + 3); end $$;
select is((select count(*)::int from public.notifications x where x.recipient_id = pg_temp.p(9) and x.body like 'WC seo is not in Social media any more%'), 1, 'another person who is not in the department is told anew');
-- Without a manager: the Team Lead of the department, else the rule; a Business Head the Founder.
update public.people set manager_id = null where id in (pg_temp.p(10), pg_temp.i('seo'), pg_temp.i('sales'), pg_temp.i('bh2'), pg_temp.p(2));
select is(array(select (select c.role::text from public.people c where c.id = private.task_checker(p.id, p.department_id, null)) from unnest(array[pg_temp.p(10), pg_temp.i('seo'), pg_temp.i('sales'), pg_temp.i('bh2'), pg_temp.p(2)]) with ordinality x(id, o) join public.people p on p.id = x.id order by x.o),
  '{team_lead,business_head,sales_head,founder,founder}'::text[], 'somebody without a manager is checked by the Team Lead of their department, else by the rule or the Business Head; a Business Head by the Founder, never by the other one');

-- ---- one person without working days ----
update public.task_templates set active = false;
insert into public.task_templates (id, name, items, recurrence, gives_to, for_role, instructions) values (pg_temp.i('all'), 'WC all', '[{"title": "WC all"}]', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'role', 'employee', 'x');
update public.people set working_days = '{}' where id = pg_temp.i('ai');
do $$ begin perform tasks.create_recurring(private.today()); end $$;
select is((select count(distinct t.assignee_id) || ' ' || bool_or(t.assignee_id = pg_temp.i('ai')) from public.tasks t where t.template_id = pg_temp.i('all')),
  (select count(*) || ' false' from public.people p where p.role = 'employee' and p.employment_status = 'active' and p.id <> pg_temp.i('ai')), 'they get none, and everybody else with the role gets theirs');

-- ---- who reads a list of the whole company ----
insert into public.task_templates (id, name, department_id, items, recurrence, gives_to, person_id, for_role, instructions) values
  (pg_temp.i('for hr'), 'WC for hr', null, '[{"title": "WC"}]', 'FREQ=DAILY', 'person', pg_temp.p(11), null, 'Private words for HR'), (pg_temp.i('for jai'), 'WC for jai', null, '[{"title": "WC"}]', 'FREQ=DAILY', 'person', pg_temp.p(10), null, 'Private words for Jai'),
  (pg_temp.i('for exec'), 'WC for exec', null, '[{"title": "WC"}]', 'FREQ=DAILY', 'role', null, 'sales_exec', 'x'), (pg_temp.i('for am'), 'WC for am', null, '[{"title": "WC"}]', 'FREQ=DAILY', 'brand_managers', null, null, 'x'),
  (pg_temp.i('for sm'), 'WC for sm', (select id from public.departments where code = 'social_media'), '[{"title": "WC"}]', 'FREQ=DAILY', 'person', pg_temp.p(10), null, 'x');
delete from public.delegations;
update public.people p set manager_id = pg_temp.p(9) where p.id = pg_temp.p(10);
-- As every role: who reads the list on the table and who gets it by the function.
create function pg_temp.readers(k text) returns text language plpgsql as $$
declare
  u record; a boolean; b boolean; res text := '';
begin
  for u in select * from pg_temp.who_ order by n loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(u.n::int), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    a := exists (select 1 from public.task_templates t where t.id = pg_temp.i(k));
    b := exists (select 1 from public.recurring_people() r where r.template_id = pg_temp.i(k));
    execute 'reset role';
    res := res || case when a and b then ' ' || u.w when a or b then ' ' || u.w || '?' else '' end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return btrim(res);
end $$;
select is(pg_temp.readers('for hr'), 'founder bh hr', 'a list for one person: they, and the Business Head who checks it and the Founder; none of the other eleven roles');
select is(pg_temp.readers('for jai'), 'founder bh dmh oh tl emp', 'an employee''s: also their Team Lead and the two heads of their unit');
select is(pg_temp.readers('for exec'), 'founder bh hos exec', 'a role''s: who has it, and the Head of Sales who checks them');
select is(pg_temp.readers('for am'), 'founder bh hos am', 'the Account Managers'': they, and their manager');
select is(pg_temp.readers('for sm'), 'founder bh dmh oh tl emp', 'one with a department stays the department''s');
select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r,
    unnest('{private.task_check_rule(),private.checks_tasks_of(uuid\,uuid),private.only_checks_task(uuid\,uuid\,uuid\,uuid)}'::text[]) f where has_function_privilege(r, f, 'execute')
  union all select 'anon', 'reach' where has_function_privilege('anon', 'private.reach_checked_people()', 'execute') $$, 'nobody asks the rule directly');
select is((select string_agg(role || ' ' || department, ', ' order by role::text, department) from private.task_check_rule()), 'hr talent, sales_head sales, sales_head sales_ops', 'the rule');
select * from finish();
rollback;
