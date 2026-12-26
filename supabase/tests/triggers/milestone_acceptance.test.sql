-- P4-T01, joined with P4-T08: the milestones of every project, here outside AI and Tech: handed in, then accepted;
-- by whom; accepted_at and accepted_by are the database's. AI and Tech projects: tech and tech_approval.
-- Seeded people: BH 02, TL of Social media 09, employee 10 (Social media), AM 08. Fixtures are fictional, rolled back.
begin;
select plan(37);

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

-- ---- the steps --------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(9, 14, $$status = 'accepted'$$), '^22023: milestones.status: this is not a next step', 'a planned milestone is not accepted at once');
select matches(pg_temp.act(9, format($$insert into public.milestones (project_id, name, due_on, status) values (%L, 'Six', '2026-12-31', 'accepted')$$, pg_temp.i(1))), '^22023: milestones.status: a new milestone starts as planned', 'nor filed as accepted');
select is(pg_temp.act(9, format($$insert into public.milestones (project_id, name, due_on, accepted_at, accepted_by) values (%L, 'Five', '2026-12-31', now(), %L)$$, pg_temp.i(1), pg_temp.p(9))), 'done 1', 'a time sent with a new one');
select is((select num_nonnulls(accepted_at, accepted_by) from public.milestones where name = 'Five'), 0, '... is not kept');
select is(pg_temp.set_to(10, 14, $$status = 'submitted'$$), 'done 1', 'a member of the project hands it in');
select matches(pg_temp.set_to(10, 14, $$name = 'Mine'$$), '^42501: milestones: the Team Lead sets', 'the name and the due day are the Team Lead''s');
select matches(pg_temp.set_to(10, 14, $$status = 'cancelled'$$), '^42501: milestones.status: only the Team Lead cancels', 'and so is cancelling it');

-- ---- who ------------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(10, 12, $$status = 'accepted', accepted_at = '2025-12-20', accepted_by = 'a0000000-0000-4000-8000-000000000001'$$), '^42501: milestones.status',
  'the review''s case: a member of the project cannot accept it, with a date and a name of their choice');
select matches(pg_temp.set_to(10, 11, $$status = 'accepted'$$), '^42501: milestones.status', 'nor the project''s owner');
select matches(pg_temp.set_to(9, 12, $$status = 'accepted'$$), '^42501: milestones.status', 'nor a Team Lead who owns the project');
select is(array[pg_temp.state(11), pg_temp.state(12)], '{submitted - -,submitted - -}'::text[], 'nothing was written');
select is(pg_temp.set_to(9, 11, $$status = 'accepted', accepted_at = '2025-12-20', accepted_by = 'a0000000-0000-4000-8000-000000000001'$$), 'done 1', 'the Team Lead accepts a colleague''s');
select is(pg_temp.state(11), 'accepted 09 true', 'now, by them, whatever they sent');
select is(pg_temp.set_to(8, 13, $$status = 'accepted'$$) || ', ' || pg_temp.state(13), 'done 1, accepted 08 true', 'the brand''s Account Manager too');

-- ---- one's own, also after giving the project away --------------------------------------------------------
create function pg_temp.owner(n int, project int, who int) returns text language sql as $$
  select pg_temp.act(n, format('update public.projects set owner_id = %L where id = %L', pg_temp.p(who), pg_temp.i(project))) $$;
insert into public.milestones (id, project_id, name, due_on) values (pg_temp.i(17), pg_temp.i(2), 'Eight', '2026-12-31');
select is(pg_temp.set_to(10, 17, $$status = 'submitted'$$) || ' | ' || pg_temp.owner(9, 2, 10), 'done 1 | done 1', 'handed in, and the Team Lead gives the project they own away');
select matches(pg_temp.set_to(9, 17, $$status = 'accepted'$$), '^42501: milestones.status: .* never whoever handed it in or owned the project since', '... and does not accept the milestone');
select matches(pg_temp.set_to(9, 17, $$accept_barred_ids = null, status = 'accepted'$$), '^42501: milestones.status', '... not by wiping the list either');
insert into public.milestones (id, project_id, name, due_on) values (pg_temp.i(18), pg_temp.i(1), 'Nine', '2026-12-31');
select matches(pg_temp.set_to(9, 18, $$status = 'submitted'$$) || ' | ' || pg_temp.set_to(9, 18, $$status = 'accepted'$$), '^done 1 \| 42501: milestones.status', 'a Team Lead does not accept what they handed in');
select is(pg_temp.set_to(2, 18, $$status = 'accepted'$$) || ', ' || pg_temp.state(18), 'done 1, accepted 02 true', 'the Business Head accepts it');
insert into public.milestones (id, project_id, name, due_on) values (pg_temp.i(19), pg_temp.i(1), 'Ten', '2026-12-31');
select is(pg_temp.set_to(2, 19, $$status = 'submitted'$$) || ' | ' || pg_temp.set_to(2, 19, $$status = 'accepted'$$), 'done 1 | done 1', 'also their own');

-- ---- never typed ------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(9, 11, $$accepted_at = '2025-12-20'$$), '^42501: milestones.accepted_at', 'the time is not changed by hand');
select matches(pg_temp.set_to(2, 11, $$accepted_by = 'a0000000-0000-4000-8000-000000000002'$$), '^42501: milestones.accepted_at', 'nor the person, not by the Business Head either');
select matches(pg_temp.set_to(10, 14, $$accepted_at = now()$$), '^42501: milestones.accepted_at', 'nor filled in on an open one');

-- ---- afterwards ---------------------------------------------------------------------------------------------
select matches(pg_temp.set_to(9, 11, $$due_on = '2027-01-31'$$), '^42501: milestones.due_on', 'once accepted the due day does not change');
select matches(pg_temp.set_to(9, 11, $$due_on = '2027-01-31', status = 'changes_requested'$$), '^42501: milestones.due_on', 'nor in the same step as taking it back');
select matches(pg_temp.set_to(10, 11, $$status = 'changes_requested'$$), '^42501: milestones.status', 'the owner does not take the acceptance back');
select is(pg_temp.set_to(9, 11, $$status = 'changes_requested'$$) || ', ' || pg_temp.state(11), 'done 1, changes_requested - -', 'the Team Lead does, and the time and the name go');
select is(pg_temp.set_to(9, 11, $$due_on = '2027-01-31'$$), 'done 1', 'then the date can be moved');
select matches(pg_temp.set_to(9, 14, format('project_id = %L', pg_temp.i(2))), '^42501: milestones: a milestone stays', 'a milestone stays on its project');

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

-- Project 1 was owned by 7 when 9 handed a milestone in on the 5th; 4 gave it to 8 on the 6th while it waited, and 2 gave
-- it to 10 on the 8th, when it had been accepted. The list starts empty, as before the column.
set local session_replication_role = replica;
update public.milestones set status = 'accepted', accept_barred_ids = null where id = pg_temp.i(18);
update public.milestones set status = 'submitted', accept_barred_ids = null where id = pg_temp.i(12);   -- waits, and nobody knows who handed it in
update public.milestones set accept_barred_ids = array[pg_temp.p(5)] where id = pg_temp.i(17);
delete from public.audit_log where table_name = 'milestones' and record_id in (pg_temp.i(18), pg_temp.i(12));
delete from public.audit_log where table_name = 'projects' and record_id = pg_temp.i(1);
insert into public.audit_log (action, table_name, record_id, actor_id, at, before, after) values
  ('update', 'milestones', pg_temp.i(18), pg_temp.p(9), '2026-01-05 10:00+05:30', '{"status": "planned"}', '{"status": "submitted"}'),
  ('update', 'milestones', pg_temp.i(18), pg_temp.p(2), '2026-01-07 10:00+05:30', '{"status": "submitted"}', '{"status": "accepted"}'),
  ('update', 'projects', pg_temp.i(1), pg_temp.p(3), '2026-01-04 10:00+05:30', format('{"owner_id": "%s"}', pg_temp.p(6))::jsonb, format('{"owner_id": "%s"}', pg_temp.p(7))::jsonb),
  ('update', 'projects', pg_temp.i(1), pg_temp.p(4), '2026-01-06 10:00+05:30', format('{"owner_id": "%s"}', pg_temp.p(7))::jsonb, format('{"owner_id": "%s"}', pg_temp.p(8))::jsonb),
  ('update', 'projects', pg_temp.i(1), pg_temp.p(2), '2026-01-08 10:00+05:30', format('{"owner_id": "%s"}', pg_temp.p(8))::jsonb, format('{"owner_id": "%s"}', pg_temp.p(10))::jsonb);
set local session_replication_role = origin;
select ok(private.fill_milestone_barred() >= 2, 'milestones handed in before the list existed get one from the audit log');
select is((select accept_barred_ids from public.milestones where id = pg_temp.i(18)), array(select pg_temp.p(n) from unnest('{4,7,8,9,10}'::int[]) n order by 1),
  'who handed it in (9), the owner then (7) and since (8, 10), and who changed the owner while it waited (4); not the owner before (6), nor who changed it later (2) or earlier (3)');
select is((select accept_barred_ids from public.milestones where id = pg_temp.i(12)), array[(select owner_id from public.projects where id = pg_temp.i(2))], 'one that waits without a trace: at least the owner');
select is((select accept_barred_ids from public.milestones where id = pg_temp.i(17)), array[pg_temp.p(5)], 'a list that exists is left alone');
select ok(not exists (select 1 from unnest('{private.fill_milestone_acceptance(),private.fill_milestone_barred()}'::text[]) f cross join unnest('{anon,authenticated,service_role}'::text[]) r
                      where has_function_privilege(r, f, 'EXECUTE')), 'both owner only');

select * from finish();
rollback;
