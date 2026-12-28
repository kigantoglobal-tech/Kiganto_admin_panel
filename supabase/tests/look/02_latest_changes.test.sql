-- P5 live (Q-49): public.latest_changes: "Latest changes" on the overview of the Founder and the Business Head. Fictional
-- rows, rolled back.
begin;
select plan(21);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.name(n int) returns text language sql stable as $$
  select coalesce(display_name, full_name) from public.people where id = pg_temp.p(n) $$;
-- The log is append-only: its triggers are off for this one step, without a lock on the table.
create function pg_temp.earlier(p_by interval) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.audit_log set at = at - p_by where at > now() - interval '8 days';
  set local session_replication_role = origin;
end $$;
-- What person n does, at a time of its own (the log's time is that of the transaction).
create function pg_temp.does(n int, q text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute q;
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.earlier('1 minute');
end $$;
-- The list as person n sees it: newest first.
create function pg_temp.lines(n int, p_limit int default 12) returns text[] language plpgsql as $$
declare
  v text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select array_agg(concat_ws(' | ', c.actor, c.what, c.how, c.now_is, c.records, c.label, c.place, c.path) order by c.at desc, c.id desc) into v
  from public.latest_changes(p_limit) c;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return coalesce(v, '{}');
end $$;
select pg_temp.earlier('30 days');

select is(pg_temp.lines(1), '{}', 'nothing in the last 7 days: no line');
select pg_temp.does(8, $$ insert into public.client_issues (id, brand_id, raised_on, summary, severity)
  values ('77170000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now(), 'ZQXSECRET', 'critical') $$);
select is(pg_temp.lines(1), array[pg_temp.name(8) || ' | client_issues | added | open | 1 | Client issue of ' || to_char(now(), 'DD Mon YYYY') || ' | '
  || (select name || ' | /brands/' || slug from public.brands where id = 'b0000000-0000-4000-8000-000000000001')], 'who, what, how it stands, which, on which brand, and the way there');
select ok(array_to_string(pg_temp.lines(1), ' ') !~ 'ZQXSECRET', 'not what the client said');

select pg_temp.does(9, $$ update public.tasks set status = 'in_progress', started_at = now() where id = (select id from public.tasks where status = 'assigned' and brand_id is not null order by key limit 1) $$);
select ok((pg_temp.lines(1))[1] like pg_temp.name(9) || ' | tasks | moved | in_progress | 1 | KG-%', 'a step forward says where it stands now');
select pg_temp.does(9, $$ update public.tasks set priority = 'high' where id = (select record_id from public.audit_log where table_name = 'tasks' order by at desc, id desc limit 1) $$);
select is(cardinality(pg_temp.lines(1)), 2, 'the same person on the same record within 10 minutes: still one line');
select ok((pg_temp.lines(1))[1] like '% | moved | in_progress | %', 'and the step stays the news');
select pg_temp.does(8, $$ update public.tasks set updated_at = now() + interval '1 second' where id in (select id from public.tasks limit 5) $$);
select is(cardinality(pg_temp.lines(1)), 2, 'a time stamp is no change');
select pg_temp.does(9, $$ insert into public.tasks (title, department_id, assignee_id, assigned_by, due_at)
  select 'T17 ' || g, (select department_id from public.people where id = 'a0000000-0000-4000-8000-000000000010'), 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', now() + interval '9 days' from generate_series(1, 12) g $$);
select is((pg_temp.lines(1))[1], pg_temp.name(9) || ' | tasks | added | assigned | 12', 'twelve at once are one line with their number, no name and no link');

-- A daily update counts when it is sent.
select pg_temp.does(10, $$ insert into public.daily_updates (id, person_id, work_date, completed) values ('77170000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', current_date - 300, 'x') $$);
select is(cardinality(pg_temp.lines(1)), 3, 'an update that is still being written: nothing');
select pg_temp.does(10, $$ update public.daily_updates set submitted_at = now() where id = '77170000-0000-4000-8000-000000000002' $$);
select ok((pg_temp.lines(1))[1] like pg_temp.name(10) || ' | daily_updates | sent | 1 | %', 'sent: a line');

-- What is somebody's alone.
select pg_temp.does(8, $$ insert into public.hr_requests (person_id, summary, founder_only) values ('a0000000-0000-4000-8000-000000000008', 'x', true) $$);
select is(pg_temp.lines(2), pg_temp.lines(1), 'a request for the Founder alone is no line for anybody, so the Business Head cannot tell');
select is(cardinality(pg_temp.lines(1)), 4, 'also not for the Founder, who has it under what waits for them');
select is((select string_agg(tbl, ' ') from private.change_records() where tbl in
  ('hr_requests', 'performance_reviews', 'people', 'people_private', 'people_costs', 'threads', 'thread_messages', 'reviews', 'attachments', 'leave_requests', 'access_requests')), null,
  'and requests, reviews, people, costs and remarks are not in the list');

-- A job, with nobody signed in.
update public.brands set health = 'red', health_reason = 'x' where id = 'b0000000-0000-4000-8000-000000000001';
select ok((pg_temp.lines(1))[1] like 'brands | moved | red | 1 | %', 'without a person the line has none; the page says "The panel"');

-- Who sees it.
select is((select count(*)::int from generate_series(3, 14) n where pg_temp.lines(n) <> '{}'), 0, 'nobody but the two');
select is(cardinality(pg_temp.lines(1, 2)), 2, 'as many as asked for');
select is(cardinality(pg_temp.lines(1, null)), 5, 'no number: 12 at most');
select ok(has_function_privilege('authenticated', 'public.latest_changes(int)', 'EXECUTE') and not has_function_privilege('anon', 'public.latest_changes(int)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.latest_changes(int)', 'EXECUTE'), 'signed-in people only');
select ok(not has_function_privilege('authenticated', 'private.change_records()', 'EXECUTE'), 'its list is closed');
select is((select coalesce(string_agg(c.tbl, ' '), '') from private.change_records() c where to_regclass('public.' || c.tbl) is null
           or (c.status_column is not null and not exists (select 1 from information_schema.columns x where x.table_schema = 'public' and x.table_name = c.tbl and x.column_name = c.status_column))), '',
  'every table and column in it exists');
select is((select coalesce(string_agg(c.tbl, ' '), '') from private.change_records() c where not exists
           (select 1 from private.live_pages() p where p.page = 'overview' and c.tbl = any (p.tables))), '',
  'and a change of each refreshes the overview it stands on');
select * from finish();
rollback;
