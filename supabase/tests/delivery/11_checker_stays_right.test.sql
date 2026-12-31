-- A task that waits never waits for nobody (20261229032000_06_checker_stays_right; P5-DESIGN-review-3, major 1 and minor 3).
-- Fictional rows, rolled back; every change of people is tried and undone.
begin;
select plan(24);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('stays:' || p)::uuid $$;
create function pg_temp.d(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select pg_temp.i(k), pg_temp.i(k), 'st.' || k || '@kigantoglobal.test', k, r::public.app_role, d.unit_id, d.id, pg_temp.p(2), 'active', '2024-01-01', now()
from (values ('hos2', 'sales_head', 'sales'), ('hr2', 'hr', 'hr')) v(k, r, c) join public.departments d on d.code = v.c;
-- Whoever leads a department keeps role and department until somebody else leads it: nobody does here.
update public.departments set lead_person_id = null;
update public.business_units set head_person_id = null;
-- Short names for people.
create function pg_temp.n(p uuid) returns text language sql stable as $$
  select coalesce((select w from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n) where pg_temp.p(n::int) = $1), (select x.full_name from public.people x where x.id = $1), '-') $$;
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at, approved_at)
select pg_temp.i(v.k), 'ST-' || v.k, 'ST ' || v.k, p.department_id, p.unit_id, pg_temp.p(2), p.id, pg_temp.p(v.r), v.s::public.task_status, now() + interval '2 days', case when v.s <> 'in_progress' then now() - interval '9 days' end, case when v.s = 'approved' then now() end
from (values ('wait', 6, 5, 'submitted'), ('open', 6, 5, 'in_progress'), ('done', 6, 5, 'approved'), ('byhand', 6, 2, 'under_review'), ('ops', 7, 5, 'submitted'), ('talent', 12, 11, 'submitted'), ('team', 10, 9, 'submitted'),
             ('hos', 5, 2, 'submitted'), ('hr', 11, 2, 'submitted'), ('bh', 2, 1, 'submitted'), ('fin', 13, 2, 'submitted')) v(k, a, r, s) join public.people p on p.id = pg_temp.p(v.a);

create function pg_temp.as_who(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, true) $$;
-- Who has it on their list.
create function pg_temp.lists(k text) returns text language plpgsql as $$
declare
  r record; res text := '';
begin
  for r in select x.id from public.people x where x.auth_user_id is not null order by pg_temp.n(x.id) loop
    perform pg_temp.as_who(r.id);
    if exists (select 1 from private.home_waiting() w where w.key = 'task_review' and w.record_id = pg_temp.i(k)) then res := res || ' ' || pg_temp.n(r.id); end if;
  end loop;
  perform pg_temp.as_who(null);
  return coalesce(nullif(btrim(res), ''), '-');
end $$;
create function pg_temp.may(p uuid, q text) returns boolean language plpgsql as $$
declare
  c bigint; res boolean := false;
begin
  perform pg_temp.as_who(p);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    raise exception using errcode = 'XX999', message = c::text;
  exception when sqlstate 'XX999' then res := sqlerrm <> '0'; when others then res := false;
  end;
  execute 'reset role';
  perform pg_temp.as_who(null);
  return res;
end $$;
-- The waiting tasks that nobody has on a list and may approve as well.
create function pg_temp.lost() returns text language plpgsql as $$
declare
  t record; r record; ok boolean; res text := '';
begin
  for t in select x.id, x.key from public.tasks x where x.key like 'ST-%' and x.status in ('submitted', 'under_review') order by x.key loop
    ok := false;
    -- The named one first, then the top: whoever it is, one is enough.
    for r in select x.id from public.people x where x.auth_user_id is not null order by x.id = (select y.reviewer_id from public.tasks y where y.id = t.id) desc nulls last, x.role in ('business_head', 'founder') desc, x.id loop
      perform pg_temp.as_who(r.id);
      ok := exists (select 1 from private.home_waiting() w where w.key = 'task_review' and w.record_id = t.id);
      perform pg_temp.as_who(null);
      ok := ok and pg_temp.may(r.id, format('select * from public.task_move(%L, ''approved'')', t.id));
      exit when ok;
    end loop;
    if not ok then res := res || ' ' || t.key; end if;
  end loop;
  return btrim(res);
end $$;
-- A change by somebody (null: not a person), what an expression says after it, and all of it undone.
create function pg_temp.after(p_who uuid, p_change text, p_ask text) returns text language plpgsql as $$
declare
  res text;
begin
  begin
    perform pg_temp.as_who(p_who);
    if p_who is not null then execute 'set local role authenticated'; end if;
    execute p_change;
    execute 'reset role';
    perform pg_temp.as_who(null);
    execute 'select ' || p_ask into res;
    raise exception using errcode = 'XX998', message = coalesce(res, '');
  exception when sqlstate 'XX998' then res := sqlerrm;
  end;
  execute 'reset role';
  perform pg_temp.as_who(null);
  return res;
end $$;
create function pg_temp.checkers() returns text language sql stable as $$ select string_agg(substr(t.key, 4) || '=' || pg_temp.n(t.reviewer_id), ' ' order by t.key) from public.tasks t where t.key like 'ST-%' and t.assignee_id in (pg_temp.p(6), pg_temp.p(7)) $$;
create function pg_temp.told() returns text language sql stable as $$
  select coalesce(string_agg(pg_temp.n(x.recipient_id) || ': ' || x.title, ', ' order by pg_temp.n(x.recipient_id), x.title), '-') from public.notifications x where x.kind = 'task_submitted' and x.title like '%review%' $$;
create function pg_temp.alert_to(k text) returns text language sql stable as $$ select coalesce((select pg_temp.n(h.owner_id) from alerts.rule_task_review_waiting(now()) h where h.record_id = pg_temp.i(k)), '-') $$;
create function pg_temp.move(n int, c text) returns text language sql as $$ select format('update public.people set department_id = %L, unit_id = %L where id = %L', d.id, d.unit_id, pg_temp.p(n)) from public.departments d where d.code = c $$;

select is(pg_temp.checkers() || ' / ' || pg_temp.lists('wait') || ' / ' || pg_temp.lost(), 'byhand=bh done=hos open=hos ops=hos wait=hos / hos / ', 'at first everything is where it belongs');

-- ---- the person who has the task ----
select is(pg_temp.after(pg_temp.p(11), pg_temp.move(6, 'seo'), $$ pg_temp.checkers() || ' / ' || pg_temp.lists('wait') || ' / alert ' || pg_temp.alert_to('wait') || ' / ' || pg_temp.told() $$),
  'byhand=bh done=hos open=bh ops=hos wait=bh / bh / alert bh / bh: Ready for your review: ST-wait · ST wait',
  'HR moves somebody of Sales to SEO: the Business Head checks what is open, has it on the list, is told of what waits, and the alert goes there; what is approved, and the colleague''s, stay');
select is(pg_temp.after(pg_temp.p(11), pg_temp.move(6, 'seo'), $$ (select string_agg(concat_ws(' ', substr(t.key, 4), e.kind, pg_temp.n(e.from_value::uuid), pg_temp.n(e.to_value::uuid), 'by', pg_temp.n(e.actor_id)), ', ' order by t.key) from public.task_events e join public.tasks t on t.id = e.task_id where t.key like 'ST-%') $$),
  'open reviewer hos bh by hr, wait reviewer hos bh by hr', 'the history of the task has it, with who made the change');
select is(pg_temp.after(pg_temp.p(2), pg_temp.move(6, 'talent'), $$ pg_temp.checkers() || ' / ' || pg_temp.lists('wait') || ' / ' || pg_temp.told() $$),
  'byhand=bh done=hos open=hr ops=hos wait=hr / hr / hr: Ready for your review: ST-wait · ST wait', 'from Sales into Talent: HR');
select is(pg_temp.after(pg_temp.p(2), format('update public.people set role = ''sales_head'' where id = %L', pg_temp.p(6)), 'pg_temp.checkers() || '' / '' || pg_temp.lists(''wait'')'), 'byhand=bh done=hos open=bh ops=hos wait=bh / bh', 'somebody who becomes a Head of Sales: the Business Head, not the other one');
select is(pg_temp.after(pg_temp.p(11), pg_temp.move(10, 'seo'), $$ (select pg_temp.n(t.reviewer_id) from public.tasks t where t.key = 'ST-team') || ' ' || pg_temp.lists('team') || ' ' || pg_temp.told() $$), 'tl tl -', 'a Team Lead who is named may still decide, so they stay');
select is(pg_temp.after(pg_temp.p(2), format('update public.people set manager_id = %L where id = %L', pg_temp.p(9), pg_temp.p(6)), 'pg_temp.checkers()'), 'byhand=bh done=hos open=hos ops=hos wait=hos', 'another manager alone changes nothing while the checker may decide');

-- ---- the checker ----
select is(pg_temp.after(pg_temp.p(2), format('update public.people set role = ''finance'' where id = %L', pg_temp.p(5)), $$ pg_temp.checkers() || ' / ' || pg_temp.lists('ops') || ' / ' || pg_temp.told() $$),
  'byhand=bh done=hos open=hos2 ops=hos2 wait=hos2 / hos2 / hos2: 2 tasks are ready for your review', 'the Head of Sales gets another role: the other one has it, told once of both that wait');
select is(pg_temp.after(null, format('update public.people set employment_status = ''exited'', exit_on = private.today() - 1 where id in (%L, %L)', pg_temp.p(5), pg_temp.i('hos2')), $$ pg_temp.checkers() || ' / ' || pg_temp.told() $$),
  'byhand=bh done=hos open=bh ops=bh wait=bh / bh: 2 tasks are ready for your review', 'both have left: the Business Head');
select is(pg_temp.after(null, format('update public.people set role = ''talent'' where id = %L', pg_temp.p(11)), $$ (select pg_temp.n(t.reviewer_id) from public.tasks t where t.key = 'ST-talent') || ' ' || pg_temp.lists('talent') $$), 'hr2 hr2', 'HR gets another role: the other one of HR');

-- ---- every role, every department, no manager, gone: nothing waits for nobody ----
create temp table changes as
  select format('role of %s: %s', pg_temp.n(p.id), r.r) as what, format('update public.people set role = %L where id = %L', r.r, p.id) as q
  from public.people p cross join unnest(enum_range(null::public.app_role)) r(r) where p.id in (select pg_temp.p(n) from unnest('{2,5,6,9,10,11,12}'::int[]) n)
  union all select format('department of %s: %s', pg_temp.n(p.id), d.code), format('update public.people set department_id = %L, unit_id = %L where id = %L', d.id, d.unit_id, p.id)
  from public.people p cross join public.departments d where p.id in (select pg_temp.p(n) from unnest('{5,6,10,11,12}'::int[]) n)
  union all select 'no manager ' || pg_temp.n(p.id), format('update public.people set manager_id = null where id = %L', p.id) from public.people p where p.id in (select pg_temp.p(n) from unnest('{5,6,9,10,11,12}'::int[]) n)
  union all select 'gone ' || pg_temp.n(p.id), format('update public.people set employment_status = ''exited'', exit_on = private.today() - 1 where id = %L', p.id) from public.people p where p.id in (select pg_temp.p(n) from unnest('{5,9,11}'::int[]) n);
create function pg_temp.tried(q text) returns text language plpgsql as $$
begin
  return pg_temp.after(null, q, 'coalesce(nullif(pg_temp.lost(), ''''), ''none'')');
exception when others then return 'refused ' || sqlstate;
end $$;
create temp table results as select c.what, pg_temp.tried(c.q) as lost from changes c;
select is((select string_agg(what || ' -> ' || lost, '; ' order by what) from results where lost <> 'none' and lost not like 'refused%'), null, 'after each of these changes every task that waits is on the list of somebody who may approve it');
select cmp_ok((select count(*)::int from results where lost = 'none'), '>=', 150, 'and at least 150 of them could be made');

-- ---- the second line: a checker who may not decide, however that came about ----
set local session_replication_role = replica;
update public.tasks set reviewer_id = pg_temp.p(13) where id = pg_temp.i('wait');
set local session_replication_role = origin;
select is(pg_temp.lists('wait') || ' / ' || pg_temp.alert_to('wait') || ' / ' || pg_temp.lost(), 'bh founder hos hos2 / hos / ', 'counts as none: on the list of whoever may, the Business Head too, and the alert goes to the right one');
select is(pg_temp.after(null, 'select tasks.create_recurring()', $$ pg_temp.checkers() || ' / ' || pg_temp.told() || ' / ' || (select pg_temp.n(e.from_value::uuid) || ' ' || pg_temp.n(e.to_value::uuid) || ' by ' || pg_temp.n(e.actor_id) from public.task_events e where e.task_id = pg_temp.i('wait')) $$),
  'byhand=bh done=hos open=hos ops=hos wait=hos / hos: Ready for your review: ST-wait · ST wait / fin hos by -', 'the nightly job sets it right, and tells the one who has it now');
update public.tasks set reviewer_id = pg_temp.p(5) where id = pg_temp.i('wait');

-- Who worked on it does not check it; who covers for the person who has it does not decide while the cover runs.
insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at) values (pg_temp.i('team'), pg_temp.p(9), 'status', 'assigned', 'in_progress', now() - interval '3 hours'), (pg_temp.i('team'), pg_temp.p(2), 'assignee', pg_temp.p(9)::text, pg_temp.p(10)::text, now() - interval '2 hours');
select is(pg_temp.after(null, 'select private.renew_checkers()', $$ (select pg_temp.n(t.reviewer_id) from public.tasks t where t.key = 'ST-team') || ' ' || pg_temp.lost() $$), 'dmh ', 'the Team Lead did part of it: the next one above');
delete from public.task_events where task_id = pg_temp.i('team');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i('cover'), pg_temp.p(10), pg_temp.p(9), private.today(), private.today(), '{approvals}');
select is(pg_temp.after(null, 'select private.renew_checkers()', $$ (select pg_temp.n(t.reviewer_id) from public.tasks t where t.key = 'ST-team') || ' / ' || pg_temp.lists('team') || ' / ' || pg_temp.lost() $$), 'tl / bh dmh founder oh / ', 'a cover that passes changes no name, but the others have it on their lists meanwhile');
delete from public.delegations where id = pg_temp.i('cover');

-- ---- what the change of people does not open ----
select is(pg_temp.may(pg_temp.p(11), format('update public.tasks set reviewer_id = %L where id = %L', pg_temp.p(2), pg_temp.i('talent'))), false, 'HR still names no checker by hand');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(5), pg_temp.p(10), private.today(), private.today(), '{approvals}'), (pg_temp.p(5), pg_temp.p(8), private.today(), private.today(), '{approvals}');
create function pg_temp.note(k text) returns text language sql immutable as $$ select format('insert into public.task_events (task_id, actor_id, kind, note) values (%L, public.current_person_id(), ''note'', ''x'')', pg_temp.i(k)) $$;
select is(array(select pg_temp.may(pg_temp.p(n), pg_temp.note('ops')) from unnest('{5,8,10}'::int[]) n), '{t,f,f}'::boolean[], 'who covers the approvals of the Head of Sales writes no notes on these tasks; the Head of Sales does since Q-50');
select is(array[pg_temp.may(pg_temp.p(10), pg_temp.note('team')), pg_temp.may(pg_temp.p(9), pg_temp.note('team')), pg_temp.may(pg_temp.p(2), pg_temp.note('ops')), pg_temp.may(pg_temp.p(10), format('select * from public.task_move(%L, ''approved'')', pg_temp.i('ops')))], '{t,t,t,t}'::boolean[],
  'everybody else writes them as before, and the cover still decides');
select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r, unnest('{private.may_check_task(uuid\,uuid),private.checker_decides(uuid\,uuid),private.tasks_without_checker(uuid[]\,boolean),private.checker_candidates(uuid\,uuid),private.may_check_person(uuid\,uuid),private.may_check_work(uuid\,uuid),private.checker_of_task(uuid),private.renew_checkers(uuid[]\,boolean\,int)}'::text[]) f
  where has_function_privilege(r, f, 'execute') $$, 'nobody asks these directly');
-- ---- fast, and the same answers (P5-DESIGN-review-4; supabase/perf/95_who_checks.sql has the times) ----
-- The rule in words, in one statement: whoever may (can_be_task_reviewer), the nearest above, the Team Lead of the department, who
-- checks it by the rule, the Business Head, the Founder.
create function pg_temp.plain(p uuid, dep uuid) returns uuid language sql stable as $$
  with recursive up (id, depth) as (select x.manager_id, 1 from public.people x where x.id = $1 union all select x.manager_id, u.depth + 1 from up u join public.people x on x.id = u.id where u.depth < 6)
  select c.id from public.people c left join (select u.id, min(u.depth) as depth from up u group by 1) u on u.id = c.id cross join (select x.role from public.people x where x.id = $1) me
  where me.role <> 'founder' and not (me.role = 'business_head' and c.role = 'business_head') and private.can_be_task_reviewer(c.id, $1, $2, null)
    and (u.id is not null or c.role in ('business_head', 'founder') or private.checks_tasks_of(c.id, $1) or c.id = (select d.lead_person_id from public.departments d where d.id = $2))
  order by case when c.role in ('business_head', 'founder') then 4 when private.checks_tasks_of(c.id, $1) then 3 when u.id is null then 2 else 1 end, u.depth nulls last, c.role = 'founder',
    exists (select 1 from public.departments d where d.lead_person_id = c.id) desc, c.created_at, c.id limit 1 $$;
update public.departments set lead_person_id = pg_temp.p(9) where code in ('social_media', 'seo');
update public.people set manager_id = null where id = pg_temp.p(10);
select is_empty($$ select pg_temp.n(p.id), pg_temp.n(private.task_checker(p.id, d.id, null)), pg_temp.n(pg_temp.plain(p.id, d.id)) from public.people p cross join public.departments d
  where private.task_checker(p.id, d.id, null) is distinct from pg_temp.plain(p.id, d.id) $$, 'who checks: for everybody and every department the same as the plain rule');
select is_empty($$ select t.key, r.role from public.tasks t cross join lateral (select x.* from public.people x where x.id = t.reviewer_id) r
  where t.status not in ('approved', 'closed', 'cancelled') and private.may_check_task(t.reviewer_id, t.id) = (t.id in (select private.tasks_without_checker(null, false)))
  union all select t.key, r.role from public.tasks t join public.people r on r.id = t.reviewer_id
  where t.status in ('submitted', 'under_review') and private.checker_decides(t.reviewer_id, t.id) = (t.id in (select private.tasks_without_checker(null, true))) $$, 'the question for many tasks at once answers as the one for a single task');
-- More than 200 at once: those that wait first, the rest at night; the change stands.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at)
select pg_temp.i('many' || n), 'MANY-' || n, 'ST many', p.department_id, p.unit_id, pg_temp.p(2), p.id, pg_temp.p(5), case when n % 10 = 0 then 'submitted' else 'in_progress' end::public.task_status, now() + interval '1 day', case when n % 10 = 0 then now() end
from generate_series(1, 230) n join public.people p on p.id = pg_temp.p(7);
create function pg_temp.left_over() returns text language sql stable as $$ select count(*) || ' of them waiting ' || count(*) filter (where t.status = 'submitted') from public.tasks t where t.reviewer_id = pg_temp.p(5) and t.status not in ('approved', 'closed', 'cancelled') and t.assignee_id in (pg_temp.p(6), pg_temp.p(7)) $$;
select is(pg_temp.after(pg_temp.p(2), format('update public.people set role = ''finance'' where id = %L', pg_temp.p(5)), $$ pg_temp.left_over() || ' / ' || (select role from public.people where id = pg_temp.p(5)) || ' / ' || pg_temp.lists('many230') $$),
  '33 of them waiting 0 / finance / hos2', '233 tasks: 200 get the other Head of Sales in the same step, those that wait first');
select is(pg_temp.after(null, format('update public.people set role = ''finance'' where id = %L; select tasks.create_recurring()', pg_temp.p(5)), 'pg_temp.left_over()'), '0 of them waiting 0', 'and the night does the rest');
select * from finish();
rollback;
