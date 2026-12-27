-- P3-T01: the integration framework's database side (20261225110000_28_integrations, 20261225112000_14e_sync_cron).
--   A  who may call what; no function a person can call returns or reads a token
--   B  what each role reads: connections, runs, health
--   C  what the Portal Admin may write on a connection
--   D  the runner's path: not connected, start, the lock, the token, progress, finish, resuming, a dead run
--   E  a token never lands in a run, a connection, an alert or the audit log
--   F  the registry and its cron jobs
-- Fixture tokens are made up and rolled back. Nothing is called (pg_net's worker reads committed rows only).
begin;
select plan(118);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as person n, undone: its row count, or its SQLSTATE.
create function pg_temp.run_as(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    raise exception using errcode = 'XT003', message = c::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same, kept; 'ok' or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Founder, BH, DMH, OH, HoS, exec, ops, AM, TL, employee, HR, talent, finance, Portal Admin.
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(pg_temp.run_as(n, q), ' ' order by n) from generate_series(1, 14) n;
$$;
create function pg_temp.conn() returns public.integration_connections language sql stable as $$
  select * from public.integration_connections where id = 'c3010000-0000-4000-8000-000000000001';
$$;
create function pg_temp.run(p uuid) returns public.sync_runs language sql stable as $$
  select * from public.sync_runs where id = p;
$$;
create temp table v (k text primary key, id uuid) on commit drop;
create function pg_temp.g(p text) returns uuid language sql stable as $$ select id from pg_temp.v where k = p; $$;
create function pg_temp.start(p_k text, p_job text default 'fixture.views.daily') returns text language plpgsql as $$
declare
  j jsonb := public.sync_start('c3010000-0000-4000-8000-000000000001', p_job);
begin
  insert into pg_temp.v values (p_k, (j ->> 'run_id')::uuid);
  return j ->> 'state';
end $$;
create function pg_temp.counts(i int, u int, f int, t int, tf int) returns jsonb language sql immutable as $$
  select jsonb_build_object('rows_in', i, 'rows_upserted', u, 'rows_failed', f, 'targets_total', t, 'targets_failed', tf);
$$;

-- =====================================================================================================
-- A. Who may call what
-- =====================================================================================================
select is(
  (select string_agg(f || ' ' || r || '=' || has_function_privilege(r, f, 'EXECUTE'), ', ' order by f, r)
   from unnest(array['public.sync_connections(text)', 'public.sync_secret(uuid)', 'public.sync_start(uuid, text, int)',
                     'public.sync_progress(uuid, jsonb, jsonb, int)',
                     'public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[], boolean, timestamptz)']) f
   cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f, 'EXECUTE') is distinct from (r = 'service_role')), null,
  'the five runner RPCs: service_role only');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private', 'alerts', 'delivery', 'setup', 'threads', 'work', 'auth_hooks', 'audit')
       and p.prosrc ~ 'decrypted_secret|vault\.|run_token|sync_secret'
       and (has_function_privilege('authenticated', p.oid, 'EXECUTE') and has_schema_privilege('authenticated', n.oid, 'USAGE')
            or has_function_privilege('anon', p.oid, 'EXECUTE') and has_schema_privilege('anon', n.oid, 'USAGE')) $$,
  'no function that a signed-in person can call reads Vault itself');
select is_empty(
  $$ select r || ' ' || t from unnest(array['anon', 'authenticated']) r cross join unnest(array['vault.secrets', 'vault.decrypted_secrets']) t
     where has_schema_privilege(r, 'vault', 'USAGE') and has_table_privilege(r, t, 'SELECT') $$,
  'and nobody signed in reads the Vault tables');
select is_empty(
  $$ select p.proname::text from pg_proc p where p.pronamespace = 'private'::regnamespace
       and p.proname in ('sync_jobs', 'sync_registry_calendar', 'token_stored', 'secret_name_ok', 'run_token', 'run_token_value', 'shows_token', 'sync_error_code',
                         'check_resume', 'stale_sources', 'call_sync_job', 'schedule_sync_jobs', 'guard_integration_connections')
       and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
            or has_function_privilege('anon', p.oid, 'EXECUTE')) $$,
  'the private parts: owner only');
select is(pg_temp.matrix($$ select public.sync_secret(gen_random_uuid()) $$), repeat('42501 ', 13) || '42501', 'sync_secret is refused to every role');

-- =====================================================================================================
-- D1. Not connected
-- =====================================================================================================
select is((select count(*)::int from public.sync_connections('youtube')), 0, 'nothing set up: no connection');
insert into public.integration_connections (id, provider, account_ref, secret_ref)
values ('c3010000-0000-4000-8000-000000000001', 'youtube', 'yt@kigantoglobal.test', 'integ_youtube_test');
select is((select ready from public.sync_connections('youtube')), false, 'a name with no token in Vault is not ready');
select is(pg_temp.start('none'), 'not_connected', 'and a run does not start');
select is(public.sync_start(gen_random_uuid(), 'fixture.views.daily') ->> 'state', 'not_connected', 'nor on a connection that does not exist');
select is((select count(*)::int from public.sync_runs where provider = 'youtube'), 0, 'and no run is recorded');
select vault.create_secret('Fixture-Token-Not-A-Credential-0001', 'integ_youtube_test');
select vault.create_secret('fixture-other-secret-0002', 'not_ours_test');
select vault.create_secret('Fixture-Meta-Token-0003', 'integ_meta');

-- =====================================================================================================
-- B. What each role reads
-- =====================================================================================================
insert into public.sync_runs (provider, job, status, finished_at, connection_id)
values ('youtube', 'fixture.other.daily', 'ok', now(), 'c3010000-0000-4000-8000-000000000001');
select is(pg_temp.matrix($$ select 1 from public.integration_connections where provider = 'youtube' $$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 1', 'connections: the Founder, the Business Head and the Portal Admin (user decision 2026-12-25)');
select is(pg_temp.matrix($$ select 1 from public.integration_health() $$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 1', 'integration_health: the same three');
select is((select string_agg((pg_temp.run_as(n, $$ select 1 where public.can_see_record('integration_connection', 'c3010000-0000-4000-8000-000000000001') $$)), ' ' order by n)
           from generate_series(1, 14) n), '1 1 0 0 0 0 0 0 0 0 0 0 0 1', 'and can_see_record, which remarks and alerts use');
select is(pg_temp.matrix($$ select 1 from public.sync_runs where provider = 'youtube' $$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 1', 'sync runs: the same three (unchanged)');
select is(pg_temp.matrix($$ select resume from public.sync_runs $$) || '/' || pg_temp.matrix($$ select secret_ref from public.sync_runs $$),
  repeat('42501 ', 13) || '42501/' || repeat('42501 ', 13) || '42501', 'nobody signed in reads a saved place or the Vault name of a run');
select is(pg_temp.run_as(14, $$ select id, provider, job, status, has_more, up_to_date, complete_at, error from public.sync_runs where provider = 'youtube' $$), '1',
  'the rest they do, and whether there is more to read');
select is(pg_temp.act(14, $$ do $x$ begin
    if (select count(*) from public.integration_health() h where h.token_stored) <> 1 then raise exception 'no'; end if; end $x$ $$),
  'ok', 'the Portal Admin sees that a token is stored');
select is((select string_agg(a.n, ',' order by a.n) from pg_proc p cross join unnest(p.proargnames) a(n)
           where p.oid = 'public.integration_health()'::regprocedure), 'all_read,connection_id,last_run_failed,stale_since,token_stored',
  'and integration_health has nothing else to say about it');

-- =====================================================================================================
-- C. What the Portal Admin may write
-- =====================================================================================================
select is(pg_temp.matrix($$ update public.integration_connections set account_ref = 'x1@kigantoglobal.test' where provider = 'youtube' $$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 1', 'only the Portal Admin changes a connection (P2-T11)');
select is(pg_temp.act(14, $$ insert into public.integration_connections (provider, account_ref, secret_ref, status, last_ok_at, last_error, connected_by, scopes)
    values ('linkedin', '1234', 'integ_linkedin_test', 'connected', now(), 'x', 'a0000000-0000-4000-8000-000000000001', '{abcdef0123456789abcdef0123456789}') $$), 'ok', 'the Portal Admin adds one');
select is((select concat_ws('/', status, last_ok_at, last_error, scopes::text, connected_by, connected_at = now()) from public.integration_connections where provider = 'linkedin'),
  'request_sent/a0000000-0000-4000-8000-000000000014/t', 'its health and scopes are not theirs to set: request sent, and they connected it, now');
select is(pg_temp.run_as(14, $$ insert into public.integration_connections (provider, secret_ref) values ('linkedin', 'integ_linkedin_two') $$), '23505',
  'a provider has one connection: a second one is refused');
select is(pg_temp.run_as(14, format($$ update public.integration_connections set %s where provider = 'linkedin' $$, x)), '42501', 'refused: ' || x)
from unnest(array['status = ''connected''', 'last_ok_at = now()', 'last_error = ''ok''', 'provider = ''meta''', 'connected_at = now() - interval ''1 day''', 'scopes = ''{x}''']) x;
select is(pg_temp.run_as(14, format($$ update public.integration_connections set secret_ref = %L where provider = 'linkedin' $$, x)), '22023', 'not a name we accept: ' || y)
from (values ('Fixture-Token-Not-A-Credential-0001', 'a pasted token'), ('kiganto_cron_secret', 'another secret of ours'),
             ('integ_EAAB12345', 'capitals'), ('', 'an empty name'), ('integ_meta', 'the token of another provider'),
             ('integ_linkedinx', 'a name that only begins like the provider'), ('integ_test', 'no provider in it')) t(x, y);
select is((select string_agg(a.p || ' ' || b.p, ', ') from unnest(enum_range(null::public.provider)::text[]) a(p)
           join unnest(enum_range(null::public.provider)::text[]) b(p) on starts_with(b.p, a.p || '_')), null,
  'no provider''s name begins with another''s, so a name in Vault belongs to one provider');
select is(pg_temp.run_as(14, format($$ update public.integration_connections set account_ref = %L where provider = 'linkedin' $$, x)), y, 'account_ref ' || z)
from (values (repeat('Ab1', 15), '22023', 'refuses a token'), (repeat('9', 26), '22023', 'refuses a long number'), ('123-456-7890', '1', 'takes a number'),
             ('AbCdEfGhIjKlMnOpQrStUv', '22023', 'refuses a 22-character key'), ('GOCSPX-abc def.ghi', '22023', 'refuses a client secret with a space'),
             ('a.name@kigantoglobal.test', '22023', 'refuses an address where a number belongs')) t(x, y, z);
select is(pg_temp.run_as(14, format($$ update public.integration_connections set account_ref = %L where provider = 'youtube' $$, x)), y, 'an address: ' || z)
from (values ('a.very.long.name.for.a.mailbox@kigantoglobal.test', '1', 'taken'), ('svc-1@my-project.iam.gserviceaccount.com', '1', 'a service account''s, taken'),
             ('@GOCSPX-abcdef', '22023', 'a secret with an @ is refused'), ('Summer@2026', '22023', 'and a password with one'), ('1234567890', '22023', 'and a number')) t(x, y, z);
select is(pg_temp.run_as(14, format($$ insert into public.integration_connections (provider, account_ref) values (%L, %L) $$, p, x)), y, p || ' takes no account until we know its shape: ' || coalesce(x, 'none'))
from (values ('kiganto_crm', 'kiganto-main', '22023'), ('kiganto_crm', 'summer2026', '22023'), ('kiganto_crm', '12345', '22023'),
             ('kiganto_crm', null, '1'), ('finance_invoice', 'hunter2', '22023'), ('finance_invoice', null, '1')) t(p, x, y);
select ok(position('Fixture-Token' in pg_temp.act(14, $$ update public.integration_connections set secret_ref = 'Fixture-Token-Not-A-Credential-0001' where provider = 'linkedin' $$)) = 0,
  'the refusal does not repeat what was typed');
select is(pg_temp.act(14, $$ update public.integration_connections set secret_ref = null where provider = 'linkedin' $$), 'ok', 'disconnect: the name is taken off');
select is((select concat_ws('/', status, secret_ref) from public.integration_connections where provider = 'linkedin'), 'disconnected', 'and the status follows');

-- =====================================================================================================
-- D2. The lock, the token, progress, finish
-- =====================================================================================================
select is((select ready from public.sync_connections('youtube')), true, 'with its token stored the connection is ready');
select is(pg_temp.start('r1'), 'started', 'a run starts');
select is((pg_temp.run(pg_temp.g('r1'))).status::text || ' ' || ((pg_temp.run(pg_temp.g('r1'))).lease_until > now())::text, 'running true', 'its row is running, on a lease');
select is(pg_temp.start('r1b'), 'busy', 'a second run of the same job: busy');
select is(pg_temp.start('r1c', 'fixture.backfill.daily'), 'busy', 'and another job on the same connection: busy too');
select throws_ok($$ insert into public.sync_runs (provider, job, connection_id) values ('youtube', 'x', 'c3010000-0000-4000-8000-000000000001') $$,
  '23505', null, 'the database itself allows one running run per connection');
select is(public.sync_secret(pg_temp.g('r1')), 'Fixture-Token-Not-A-Credential-0001', 'the run that holds the lock gets the token');
select is(public.sync_progress(pg_temp.g('r1'), pg_temp.counts(5, 4, 1, 3, 0), '{"target": "t1", "cursor": "p2"}'), true, 'progress is kept');
select is((pg_temp.run(pg_temp.g('r1'))).rows_upserted, 4, 'with its counts');
select throws_ok(format($$ select public.sync_progress(%L, '{}', %L) $$, pg_temp.g('r1'), x), '22023', null, 'a saved place is refused with ' || y)
from (values ('{"cursor": "https://graph.fixture.test/?after=1"}', 'a link in it'), ('{"cursor": "Fixture-Token-Not-A-Credential-0001"}', 'the token in it'),
             (jsonb_build_object('cursor', repeat('x', 40001))::text, 'more than 40000 characters')) t(x, y);
select is(public.sync_finish(pg_temp.g('r1'), 'partial', pg_temp.counts(5, 4, 1, 3, 0), 'time_limit', '{"target": "t1", "cursor": "p2"}', p_complete_at => now() - interval '2 days'), true,
  'it finishes, out of time');
select is((select concat_ws('/', status, rows_in, rows_upserted, rows_failed, targets_total, targets_failed, error, lease_until, has_more, up_to_date) from pg_temp.run(pg_temp.g('r1'))),
  'partial/5/4/1/3/0/time_limit/t/t', 'the run says how far it got and that there is more, and the lease is gone');
select is((select concat_ws('/', status, last_error, last_ok_at is not null) from pg_temp.conn()), 'connected/time_limit/t', 'the connection works');
select is(public.sync_secret(pg_temp.g('r1')), null, 'a finished run gets no token');
select is(array[public.sync_progress(pg_temp.g('r1'), '{}', null), public.sync_finish(pg_temp.g('r1'), 'ok', '{}', null, null)], array[false, false], 'nor can it write again');

-- Resuming, and a run that died.
select pg_temp.start('r2', 'fixture.backfill.daily');
select is((pg_temp.run(pg_temp.g('r2'))).status || coalesce((pg_temp.run(pg_temp.g('r2'))).resume::text, ''), 'running', 'another job has its own place: none');
select is(public.sync_finish(pg_temp.g('r2'), 'ok', '{}', 'ignored_when_ok', null), true, 'and finishes');
select is((select concat_ws('/', has_more, up_to_date, complete_at) from pg_temp.run(pg_temp.g('r2'))), 'f/t', 'nothing left; and it did not say that every account was read');
select is((select concat_ws('/', status, last_error) from pg_temp.conn()), 'connected', 'a good run clears the last error');
select pg_temp.start('r3');
select is((pg_temp.run(pg_temp.g('r3'))).status || ' ' || ((pg_temp.run(pg_temp.g('r3'))).resume ->> 'cursor'), 'running p2', 'the next run of the first job goes on from its saved page');
update public.sync_runs set lease_until = now() - interval '1 second' where id = pg_temp.g('r3');
select is(public.sync_secret(pg_temp.g('r3')), null, 'past its lease a run gets no token');
select pg_temp.start('r4');
select is((pg_temp.run(pg_temp.g('r4'))).status || ' ' || ((pg_temp.run(pg_temp.g('r4'))).resume ->> 'cursor'), 'running p2', 'a dead run gives up the lock, and its place is taken up');
select is((select concat_ws('/', status, error) from pg_temp.run(pg_temp.g('r3'))), 'failed/lease_expired', 'and it is closed as failed');
select is(public.sync_finish(pg_temp.g('r3'), 'ok', '{}', null, null), false, 'if it comes back it can close nothing');

-- What a failure says about the connection.
select is(public.sync_finish(pg_temp.g('r4'), 'failed', '{}', 'http_503', null), true, 'a failed run');
select is((select up_to_date from pg_temp.run(pg_temp.g('r4'))), null, 'which says nothing about how new the data is');
select is((select concat_ws('/', status, last_error) from pg_temp.conn()), 'connected/http_503', 'a bad hour at the provider is not a lost connection');
select pg_temp.start('r5');
select public.sync_finish(pg_temp.g('r5'), 'failed', '{}', 'graph.190', null, 'token_expired');
select is((select concat_ws('/', status, last_error) from pg_temp.conn()), 'token_expired/graph.190', 'a refused token is');

-- How far back the next run has to read, and a run that only caught up on older days (QA Q-1).
select is((public.sync_start('c3010000-0000-4000-8000-000000000001', 'fixture.views.daily') ->> 'last_complete_at')::timestamptz, now() - interval '2 days',
  'a run is told up to when every account was read');
insert into pg_temp.v select 'r5b', id from public.sync_runs where status = 'running' and connection_id = 'c3010000-0000-4000-8000-000000000001';
update public.integration_connections set last_ok_at = now() - interval '12 days', status = 'connected' where provider = 'youtube';
select public.sync_finish(pg_temp.g('r5b'), 'partial', '{}', 'time_limit', '{"after": null}', p_up_to_date => false, p_complete_at => now() + interval '1 day');
select is((select concat_ws('/', status, last_error, last_ok_at = now() - interval '12 days') from pg_temp.conn()), 'connected/time_limit/t', 'an account is unread: recorded, but the last good sync does not move');
select is((select concat_ws('/', up_to_date, complete_at = now()) from pg_temp.run(pg_temp.g('r5b'))), 'f/t', 'the run says so, and nothing is complete later than now');

select pg_temp.start('r5b2');
select public.sync_finish(pg_temp.g('r5b2'), 'partial', '{}', 'time_limit', null, p_complete_at => now() - interval '5 hours');
select is((pg_temp.conn()).last_ok_at, now() - interval '5 hours', 'every account was read up to 5 hours ago: that is the last good sync, not now');
select pg_temp.start('r5b3');
select public.sync_finish(pg_temp.g('r5b3'), 'partial', '{}', 'time_limit', null, p_complete_at => now() - interval '9 hours');
select is((pg_temp.conn()).last_ok_at, now() - interval '5 hours', 'and it never goes back');
select is(private.sync_error_code(pg_temp.g('r5b'), 'catching_up'), 'unspecified_error', 'a code the runner no longer has is not stored');

-- A connection that is changed while its run is on (security L-2, L-3).
select vault.create_secret('Fixture-Second-Token-0004', 'integ_youtube_second');
select pg_temp.start('r5c');
select public.sync_progress(pg_temp.g('r5c'), pg_temp.counts(1, 1, 0, 1, 0), '{"cursor": "kept"}');
select is(pg_temp.act(14, $$ update public.integration_connections set secret_ref = 'integ_youtube_second' where provider = 'youtube' $$), 'ok', 'another token is named while a run is on');
select is(public.sync_secret(pg_temp.g('r5c')), null, 'the run gets neither token any more');
select throws_ok(format($$ select public.sync_finish(%L, 'failed', '{}', 'http_401', '{"cursor": "Fixture-Token-Not-A-Credential-0001"}') $$, pg_temp.g('r5c')), '22023', null,
  'its saved place is still compared with the token it started with');
select is(public.sync_finish(pg_temp.g('r5c'), 'failed', '{}', 'http_401', '{"cursor": "p9"}', 'token_expired'), true, 'the old token is refused');
select is((select concat_ws('/', status, last_error) from pg_temp.conn()), 'request_sent', 'which says nothing about the new one');
select pg_temp.start('r5d');
select is(pg_temp.act(14, $$ update public.integration_connections set secret_ref = null where provider = 'youtube' $$), 'ok', 'disconnected while a run is on');
select is(public.sync_progress(pg_temp.g('r5d'), pg_temp.counts(1, 1, 0, 1, 0), '{"cursor": "p10"}'), false, 'the run is told to stop at its next page');
select is((select concat_ws('/', status, error, resume ->> 'cursor') from pg_temp.run(pg_temp.g('r5d'))), 'failed/token_changed/p9', 'and it is closed, with its last checked place');
update public.integration_connections set secret_ref = 'integ_youtube_second' where provider = 'youtube';
select pg_temp.start('r5e');
delete from vault.secrets where name = 'integ_youtube_second';
select public.sync_finish(pg_temp.g('r5e'), 'partial', '{}', 'time_limit', '{"cursor": "Fixture-Second-Token-0004"}');
select is((pg_temp.run(pg_temp.g('r5e'))).resume ->> 'cursor', 'p9', 'with no token left to compare with, a new place is not taken');
update public.integration_connections set secret_ref = 'integ_youtube_test' where provider = 'youtube';

-- =====================================================================================================
-- E. No token anywhere
-- =====================================================================================================
select vault.update_secret((select id from vault.secrets where name = 'integ_youtube_test'), '{"installed": {"client_id": "fixture-client", "keys": ["fixturetokenlowercase"]}}');
select pg_temp.start('r6');
select throws_ok(format($$ select public.sync_progress(%L, '{}', '{"cursor": "a-fixturetokenlowercase"}') $$, pg_temp.g('r6')), '22023', null, 'a value deep inside a JSON token is found too');
select is((select string_agg(private.sync_error_code(pg_temp.g('r6'), x), ' ' order by o) from unnest(array['http_403', 'graph.190', 'page_repeats']) with ordinality u(x, o)),
  'http_403 graph.190 page_repeats', 'the codes we know are stored');
select is((select string_agg(distinct private.sync_error_code(pg_temp.g('r6'), x), ' ') from unnest(array['act_1234567890', 'brand_acme_foods.no_access', 'graph.1234567890', 'http_999', 'google.no_access']) x),
  'unspecified_error', 'an account, a brand or anything else is not');
select public.sync_finish(pg_temp.g('r6'), 'failed', '{}', 'fixturetokenlowercase', null);
select pg_temp.start('r7');
select public.sync_finish(pg_temp.g('r7'), 'failed', '{}', 'Error validating access token: Fixture-Token-Not-A-Credential-0001', null);
select is((select string_agg(distinct error, ',') from public.sync_runs where id in (pg_temp.g('r6'), pg_temp.g('r7'))) || '/' || (pg_temp.conn()).last_error,
  'unspecified_error/unspecified_error', 'an error that is a token, or a provider''s sentence, is not stored');
update public.integration_connections set secret_ref = 'not_ours_test' where provider = 'youtube';
select is((select ready from public.sync_connections('youtube')), false, 'a connection cannot reach a Vault secret without the integ_ prefix, whoever wrote the row');
update public.integration_connections set secret_ref = 'integ_meta' where provider = 'youtube';
select is((select ready from public.sync_connections('youtube')), false, 'nor another provider''s token');
select is(pg_temp.start('r8'), 'not_connected', 'and no run starts with it');
update public.integration_connections set secret_ref = 'integ_youtube_test' where provider = 'youtube';
select pg_temp.start('r9');
update public.integration_connections set secret_ref = 'integ_meta' where provider = 'youtube';
update public.sync_runs set secret_ref = 'integ_meta' where id = pg_temp.g('r9');
select is(public.sync_secret(pg_temp.g('r9')), null, 'not even a run whose rows name it');
update public.integration_connections set secret_ref = 'integ_youtube_test' where provider = 'youtube';
select is(
  (select count(*)::int from (
     select to_jsonb(r)::text as t from public.sync_runs r union all select to_jsonb(c)::text from public.integration_connections c
     union all select to_jsonb(l)::text from public.audit_log l union all select to_jsonb(a)::text from public.alerts a
     union all select to_jsonb(n)::text from public.notifications n) x
   where x.t ~* 'fixture-token|fixturetoken|fixture-other-secret|fixture-second|fixture-meta'), 0,
  'no run, connection, audit row, alert or notification holds a token');

-- =====================================================================================================
-- F. The registry and its cron jobs
-- =====================================================================================================
create function private.sync_registry_fixture_test()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable as $$ values ('fixture.views.daily', 'sync-fixture', 'youtube', 'daily', '20 21 * * *', 'vault') $$;
select is((select count(*)::int from private.sync_jobs() j
           where j.cadence not in ('hourly', 'daily') or j.token not in ('vault', 'function') or j.job !~ '^[a-z][a-z0-9._-]{2,59}$'
              or j.function_name !~ '^sync-[a-z0-9-]+$' or j.provider not in (select unnest(enum_range(null::public.provider))::text))
          + (select count(*) - count(distinct job) from private.sync_jobs())::int, 0,
  'every registered job is well formed, and its name is its own');
select throws_ok($$ select private.schedule_sync_jobs() $$, '55000', null, 'scheduling is refused outside staging and production');
select is(private.schedule_sync_jobs(true), 0, 'a migration''s quiet call does nothing there');
select set_config('app.environment', 'staging', true);
select private.schedule_sync_jobs();
select results_eq($$ select jobname::text, schedule::text, command::text from cron.job where jobname like 'kiganto-fixture%' $$,
  $$ values ('kiganto-fixture-views-daily', '20 21 * * *', 'select private.call_sync_job(''fixture.views.daily'')') $$, 'on staging each registered job is scheduled');
select set_config('app.environment', '', true);
select throws_ok($$ select private.call_sync_job('sync-calendar') $$, '22023', null, 'a job scheduled elsewhere, or unknown, is not called');
select vault.create_secret('https://fixture.functions.test/functions/v1', 'kiganto_functions_url');
select vault.create_secret('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx', 'kiganto_cron_secret');
create temp table req as select private.call_sync_job('fixture.views.daily') as id;
select is((select q.url || ' ' || convert_from(q.body, 'UTF8') || ' ' || (q.headers::text ~ 'fixture-cron|fixturetoken')::text
           from net.http_request_queue q where q.id = (select id from req)),
  'https://fixture.functions.test/functions/v1/sync-fixture {"job": "fixture.views.daily"} false', 'the call names the job and carries no secret');
update public.integration_connections set secret_ref = 'integ_meta' where provider = 'youtube';
select is(private.call_sync_job('fixture.views.daily'), null, 'another provider''s token is no connection');
update public.integration_connections set secret_ref = null where provider = 'youtube';
select is(private.call_sync_job('fixture.views.daily'), null, 'nothing connected: nothing is called');

select * from finish();
rollback;
