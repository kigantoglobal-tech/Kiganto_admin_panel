-- P5 Projects, fix round: the name and the due day of a milestone are changed on the project's page, as signed-in people, with
-- the triggers on. Who may, what an accepted one still allows, the history, and the KPIs: a late milestone stays late when its
-- day is moved (kpis/32_due_moved_back has the weeks one by one). No migration belongs to this: the rules were there.
-- Seeded people: BH 02, AM 08 (brand b1), TL of Social media 09, employee 10 (Social media), HR 11. Rolled back.
begin;
select plan(20);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('5b270000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.day(n int) returns date language sql stable as $$ select work.local_date(now()) + n $$;
-- Changes a milestone as a person: 'done n' or 'SQLSTATE: message'.
create function pg_temp.set_to(n int, m int, s text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute format('update public.milestones set %s where id = %L', s, pg_temp.i(m));
    get diagnostics c = row_count;
    res := 'done ' || c;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.due(m int, n int) returns text language sql stable as $$
  select (select due_on from public.milestones where id = pg_temp.i(m)) = pg_temp.day(n) $$;

-- Everything was made 40 days ago; the milestones by the day they are due, seen from today.
set local session_replication_role = replica;
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, brand_id, created_at)
select pg_temp.i(1), 'PMOVE-1', 'Moved days', 'campaign', d.unit_id, d.id, pg_temp.p(10), 'active', 'b0000000-0000-4000-8000-000000000001', now() - interval '40 days'
from public.departments d where d.code = 'social_media';
insert into public.milestones (id, project_id, name, due_on, status, created_at)
select pg_temp.i(v.n), pg_temp.i(1), v.name, pg_temp.day(v.d), v.s::public.milestone_status, now() - interval '40 days'
from (values (11, 'Late', -3, 'planned'), (12, 'Next week', 4, 'planned'), (13, 'In time', 4, 'in_progress'), (14, 'Back', 4, 'planned')) v(n, name, d, s);
set local session_replication_role = origin;

-- ---- who
select is(pg_temp.set_to(9, 12, format('name = ''Next month'', due_on = %L', pg_temp.day(30))), 'done 1', 'the Team Lead changes the name and the day');
select is(pg_temp.set_to(8, 12, format('due_on = %L', pg_temp.day(20))), 'done 1', 'so does the Account Manager of the brand');
select is(pg_temp.due(12, 20), 'true', '... and it is stored');
select matches(pg_temp.set_to(10, 12, format('due_on = %L', pg_temp.day(9))), '^42501: milestones: the Team Lead sets', 'an employee does not, although they own the project');
select is(pg_temp.set_to(11, 12, format('due_on = %L', pg_temp.day(9))), 'done 0', 'HR does not reach it');

-- ---- the history
select is((select string_agg(right(a.actor_id::text, 2) || ' ' || ((a.before ->> 'due_on')::date - pg_temp.day(0)) || ' > ' || ((a.after ->> 'due_on')::date - pg_temp.day(0)), ', ' order by a.id)
           from public.audit_log a where a.table_name = 'milestones' and a.record_id = pg_temp.i(12) and a.action = 'update'),
  '09 4 > 30, 08 30 > 20', 'each move is in the audit log: who, from which day, to which');

-- ---- the KPIs. In which days a milestone is due, and whether it was kept (0 or 1).
create function pg_temp.counts(m int, a int, b int) returns text language sql stable as $$
  select coalesce(string_agg((f.num)::text, ' '), 'not due')
  from unnest(kpi.milestone_facts(pg_temp.day(a), pg_temp.day(b))) f where f.source_ids = array[pg_temp.i(m)];
$$;
select is(pg_temp.counts(11, -9, -1), '0', 'three days late and open: a miss');
select is(pg_temp.set_to(9, 11, format('due_on = %L', pg_temp.day(5))), 'done 1', 'its day is moved to next week');
select is(pg_temp.counts(11, -9, -1) || ', ' || pg_temp.counts(11, 0, 9), '0, not due', '... it is still the miss of the old day');
select is(pg_temp.set_to(10, 11, 'status = ''submitted''') || ' ' || pg_temp.set_to(9, 11, 'status = ''accepted'''), 'done 1 done 1', 'handed in and accepted before the new day');
select is(pg_temp.counts(11, -9, -1) || ', ' || pg_temp.counts(11, 0, 9), '0, not due', '... and not punctual either');
-- (Each move in a statement of its own: counts() is stable and sees the rows as its statement began.)
select is(pg_temp.set_to(9, 13, format('due_on = %L', pg_temp.day(12))) || ' ' || pg_temp.set_to(9, 14, format('due_on = %L', pg_temp.day(-17))), 'done 1 done 1', 'two others are moved: on, before its day; and back, to a day that has passed');
select is(pg_temp.due(13, 12) || ' ' || pg_temp.due(14, -17), 'true true', '... and stored');
select is(pg_temp.counts(13, 0, 9) || ', ' || pg_temp.counts(13, 10, 14), 'not due, 0', 'moved on in time: due on the new day');
select is(pg_temp.counts(14, -30, -1) || ', ' || pg_temp.counts(14, 0, 9), 'not due, 0', 'moved back to a day that has passed: due in its own week');

-- ---- accepted
select matches(pg_temp.set_to(9, 11, format('due_on = %L', pg_temp.day(-1))), '^42501: milestones.due_on: the due day of an accepted', 'the day of an accepted milestone stays');
select matches(pg_temp.set_to(2, 11, format('due_on = %L', pg_temp.day(-1))), '^42501: milestones.due_on', 'for the Business Head too');
select is(pg_temp.set_to(9, 11, 'name = ''Late, renamed'''), 'done 1', 'its name does not');
select is(pg_temp.set_to(9, 11, 'status = ''changes_requested''') || ' ' || pg_temp.set_to(9, 11, format('due_on = %L', pg_temp.day(8))) || ' ' || pg_temp.set_to(10, 11, 'status = ''submitted''')
          || ' ' || pg_temp.set_to(2, 11, 'status = ''accepted'''), 'done 1 done 1 done 1 done 1', 'sent back, moved, handed in and accepted again');
select is(pg_temp.counts(11, -9, -1) || ', ' || pg_temp.counts(11, 0, 9), '0, not due', '... is no way round it');
select * from finish();
rollback;
