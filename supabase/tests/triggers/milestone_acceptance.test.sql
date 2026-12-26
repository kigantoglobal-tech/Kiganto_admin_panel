-- P4-T01 round 2 (review M-3): who accepts a milestone, and that accepted_at and accepted_by are the database's.
-- Seeded people: BH 02, TL of Social media 09, employee 10 (Social media), AM 08. Fixtures are fictional, rolled back.
begin;
select plan(25);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('40130000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- Runs as a person and keeps it: 'done n' or 'SQLSTATE: message'.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    res := 'done ' || c;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.set_to(n int, m int, s text) returns text language sql as $$
  select pg_temp.act(n, format('update public.milestones set %s where id = %L', s, pg_temp.i(m))) $$;
create function pg_temp.state(m int) returns text language sql as $$
  select status || ' ' || coalesce(right(accepted_by::text, 2), '-') || ' ' || coalesce((accepted_at = now())::text, '-') from public.milestones where id = pg_temp.i(m) $$;

-- Project 1: of Social media, owned by its Team Lead's colleague (the employee), who is on it. Project 2: owned by the
-- Team Lead. Project 3: of a brand of the Account Manager.
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, brand_id)
select pg_temp.i(n), 'KPIM-' || n, 'Kpi milestones ' || n, 'campaign', d.unit_id, d.id, pg_temp.p(o), 'active', b::uuid
from (values (1, 10, null), (2, 9, null), (3, 9, 'b0000000-0000-4000-8000-000000000001')) v(n, o, b), public.departments d where d.code = 'social_media';
insert into public.project_members (project_id, person_id) values (pg_temp.i(2), pg_temp.p(10));
insert into public.milestones (id, project_id, name, due_on, status) values
  (pg_temp.i(11), pg_temp.i(1), 'One', '2026-12-31', 'submitted'), (pg_temp.i(12), pg_temp.i(2), 'Two', '2026-12-31', 'submitted'),
  (pg_temp.i(13), pg_temp.i(3), 'Three', '2026-12-31', 'submitted'), (pg_temp.i(14), pg_temp.i(1), 'Four', '2026-12-31', 'planned');

-- ---- who ------------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(10, 12, $$status = 'accepted', accepted_at = '2025-12-20', accepted_by = 'a0000000-0000-4000-8000-000000000001'$$), '^42501: milestones.status',
  'the review''s case: a member of the project cannot accept it, with a date and a name of their choice');
select matches(pg_temp.set_to(10, 11, $$status = 'accepted'$$), '^42501: milestones.status', 'nor the project''s owner');
select matches(pg_temp.set_to(9, 12, $$status = 'accepted'$$), '^42501: milestones.status', 'nor a Team Lead who owns the project');
select is(array[pg_temp.state(11), pg_temp.state(12)], '{submitted - -,submitted - -}'::text[], 'nothing was written');
select is(pg_temp.set_to(9, 11, $$status = 'accepted', accepted_at = '2025-12-20', accepted_by = 'a0000000-0000-4000-8000-000000000001'$$), 'done 1', 'the Team Lead accepts a colleague''s');
select is(pg_temp.state(11), 'accepted 09 true', 'now, by them, whatever they sent');
select is(pg_temp.set_to(2, 12, $$status = 'accepted'$$) || ', ' || pg_temp.state(12), 'done 1, accepted 02 true', 'the Business Head too');
select is(pg_temp.set_to(8, 13, $$status = 'accepted'$$) || ', ' || pg_temp.state(13), 'done 1, accepted 08 true', 'and the brand''s Account Manager');

-- ---- never typed ------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(9, 11, $$accepted_at = '2025-12-20'$$), '^42501: milestones.accepted_at', 'the time is not changed by hand');
select matches(pg_temp.set_to(2, 11, $$accepted_by = 'a0000000-0000-4000-8000-000000000002'$$), '^42501: milestones.accepted_at', 'nor the person, not by the Business Head either');
select matches(pg_temp.set_to(10, 14, $$accepted_at = now()$$), '^42501: milestones.accepted_at', 'nor filled in on an open one');
select matches(pg_temp.act(9, format($$insert into public.milestones (project_id, name, due_on, accepted_at) values (%L, 'Five', '2026-12-31', now())$$, pg_temp.i(1))), '^42501: milestones.accepted_at', 'nor on a new one');
select is(pg_temp.act(9, format($$insert into public.milestones (id, project_id, name, due_on, status) values (%L, %L, 'Six', '2026-12-31', 'accepted')$$, pg_temp.i(16), pg_temp.i(1))) || ', ' || pg_temp.state(16),
  'done 1, accepted 09 true', 'one filed as accepted is stamped');
select matches(pg_temp.act(9, format($$insert into public.milestones (project_id, name, due_on, status) values (%L, 'Seven', '2026-12-31', 'accepted')$$, pg_temp.i(2))), '^42501: milestones.status', 'but not by the project''s owner');

-- ---- afterwards ---------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(9, 11, $$due_on = '2027-01-31'$$), '^42501: milestones.due_on', 'once accepted the due day does not change');
select matches(pg_temp.set_to(9, 11, $$due_on = '2027-01-31', status = 'changes_requested'$$), '^42501: milestones.due_on', 'nor in the same step as taking it back');
select matches(pg_temp.set_to(10, 11, $$status = 'in_progress'$$), '^42501: milestones.status', 'the owner does not take the acceptance back');
select is(pg_temp.set_to(9, 11, $$status = 'changes_requested'$$) || ', ' || pg_temp.state(11), 'done 1, changes_requested - -', 'the Team Lead does, and the time and the name go');
select is(pg_temp.set_to(9, 11, $$due_on = '2027-01-31'$$), 'done 1', 'then the date can be moved');
select matches(pg_temp.set_to(9, 14, format('project_id = %L', pg_temp.i(2))), '^42501: milestones: a milestone stays', 'a milestone stays on its project');
select is(pg_temp.set_to(10, 14, $$status = 'in_progress'$$), 'done 1', 'the other steps are unchanged: the owner works on it');

-- ---- old rows -------------------------------------------------------------------------------------------------
-- 14 was accepted before the trigger, which the audit log knows.
set local session_replication_role = replica;
update public.milestones set status = 'accepted', accepted_at = null, accepted_by = null where id = pg_temp.i(14);
insert into public.audit_log (action, table_name, record_id, actor_id, at, before, after) values
  ('update', 'milestones', pg_temp.i(14), pg_temp.p(9), '2026-01-10 10:00+05:30', '{"status": "submitted"}', '{"status": "accepted"}'),
  ('update', 'milestones', pg_temp.i(14), pg_temp.p(9), '2026-01-11 10:00+05:30', '{"status": "accepted"}', '{"status": "changes_requested"}'),
  ('update', 'milestones', pg_temp.i(14), pg_temp.p(2), '2026-01-12 10:00+05:30', '{"status": "changes_requested"}', '{"status": "accepted"}'),
  ('update', 'milestones', pg_temp.i(14), pg_temp.p(9), '2026-01-13 10:00+05:30', '{"status": "accepted", "name": "Four"}', '{"status": "accepted", "name": "4"}');
-- 13 was added as already accepted: when it was accepted is not known.
update public.milestones set accepted_at = null, accepted_by = null where id = pg_temp.i(13);
insert into public.audit_log (action, table_name, record_id, actor_id, at, after) values
  ('insert', 'milestones', pg_temp.i(13), pg_temp.p(9), '2026-01-10 10:00+05:30', '{"status": "accepted"}');
delete from public.audit_log where table_name = 'milestones' and record_id = pg_temp.i(13) and action = 'update';
set local session_replication_role = origin;
select ok(private.fill_milestone_acceptance() >= 1, 'accepted milestones without a time are filled from the audit log');
select is((select accepted_at = '2026-01-12 10:00+05:30' and accepted_by = pg_temp.p(2) from public.milestones where id = pg_temp.i(14)), true, 'with the last move to accepted');
select is((select accepted_at from public.milestones where id = pg_temp.i(13)), null, 'one added as already accepted keeps "Time not recorded"');
select ok(not has_function_privilege('authenticated', 'private.fill_milestone_acceptance()', 'EXECUTE') and not has_function_privilege('service_role', 'private.fill_milestone_acceptance()', 'EXECUTE'), 'owner only');

select * from finish();
rollback;
