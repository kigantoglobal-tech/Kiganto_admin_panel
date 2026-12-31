-- P1-T12: the cron migration (*_14_cron.sql). Extensions, the pg_cron jobs (scheduled only on staging or
-- production), the pg_net caller and its Vault secrets, and who may call what. Fixture secrets and the
-- staging jobs are made inside this transaction and rolled back, so pg_net never sees a request (its
-- worker reads committed rows only) and pg_cron never runs a job: no network, no data changed.
begin;
select plan(36);

select has_extension('pg_cron', 'pg_cron is created (first user: P1-T12)');
select has_extension('pg_net', 'pg_net is created');

-- Locally and in CI (app.environment not staging or production) the migration schedules nothing.
select is((select count(*)::int from cron.job where jobname like 'kiganto-%'), 0,
  'local stack: no kiganto-* job is scheduled (they would change the shared seed)');
select ok(coalesce(nullif(current_setting('app.environment', true), ''), 'not set') not in ('staging', 'production'),
  'this test database is not staging or production');
select throws_ok($$ select private.schedule_kiganto_jobs() $$, '55000', null,
  'scheduling is refused while app.environment is not staging or production');
select is((select count(*)::int from cron.job where jobname like 'kiganto-%'), 0, 'and nothing was scheduled');

-- As on staging (P1-T23 sets the database setting; here only for this transaction).
select set_config('app.environment', 'staging', true);
select is(private.schedule_kiganto_jobs(), 10, 'staging: the deploy step schedules the 10 jobs (P1-T13 added the three alert runs, P1-T15 the daily update reminder, P1-T20 the welcome, P2-T08 the calendar sync)');
create temp table jobs_first as select jobid, jobname from cron.job where jobname like 'kiganto-%';
select is(private.schedule_kiganto_jobs(), 10, 'a second call: still 10 jobs');
select results_eq(
  $$ select jobid, jobname::text from cron.job where jobname like 'kiganto-%' order by jobname $$,
  $$ select jobid, jobname::text from jobs_first order by jobname $$,
  'the second call replaces each job in place (same job ids, no duplicates)');
select results_eq(
  $$ select jobname::text, schedule::text, command::text, active from cron.job where jobname like 'kiganto-%' order by jobname $$,
  $$ values ('kiganto-alerts-15m', '*/15 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''15m'')', true),
            ('kiganto-alerts-daily', '30 2,3,4 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''daily'')', true),
            ('kiganto-alerts-hourly', '5 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''hourly'')', true),
            ('kiganto-daily-update-reminder', '*/15 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.send_update_reminders()', true),
            ('kiganto-digest', '*/15 * * * *', 'select private.call_edge_function(''digest'')', true),
            ('kiganto-dispatch', '* * * * *', 'select private.call_edge_function(''dispatch'')', true),
            ('kiganto-revoke-exited-sessions', '32 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select count(*) from public.revoke_exited_sessions()', true),
            ('kiganto-setup-welcome', '30 3 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select setup.send_due_welcomes()', true),
            ('kiganto-sync-calendar', '*/15 * * * *', 'select private.call_edge_function(''sync-calendar'')', true),
            ('kiganto-threads-auto-resolve', '7 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select threads.auto_resolve()', true) $$,
  'ten jobs: the calendar sync every 15 minutes, the welcome daily at 09:00 IST, the alert runs every 15 minutes, hourly and daily at 08:00, 09:00 and 10:00 IST, the daily update reminder every 15 minutes all day (P4-T11: any time the settings page allows), dispatch every minute, digest every 15 minutes, auto-resolve hourly, the exit sweep hourly at 00:02 IST');
select is((select count(*)::int from cron.job where jobname like 'kiganto-%' and username <> 'postgres'), 0,
  'the jobs run as postgres, the owner of the functions they call');
select is((select count(*)::int from cron.job where command ~* 'secret|bearer|https?://'), 0,
  'no URL, key or secret in any job command (they are read from Vault when the job runs)');
select set_config('app.environment', '', true);

-- The jobs' commands run (as the owner) without error. With no Vault secrets nothing is sent.
select lives_ok($$ select threads.auto_resolve() $$, 'the auto-resolve job command runs');
select lives_ok($$ select count(*) from public.revoke_exited_sessions() $$, 'the exit sweep job command runs');

create temp table secrets_before as
  select count(*)::int as n from vault.decrypted_secrets where name in ('kiganto_functions_url', 'kiganto_cron_secret');
create temp table queue_before as select count(*)::int as n from net.http_request_queue;
select is(
  case when (select n from secrets_before) = 0 then private.call_edge_function('dispatch') end, null,
  'no Vault secrets (local, CI): the dispatch job sends nothing and returns null');
select is((select count(*)::int from net.http_request_queue) - (select n from queue_before), 0, 'and queues no request');
select throws_ok($$ select private.call_edge_function('revoke-sessions') $$, '22023', null,
  'only the scheduled functions (dispatch, digest, sync-calendar) can be called');
select throws_ok($$ select private.call_edge_function(null) $$, '22023', null, 'a null name is refused');

-- Fixture secrets (made-up values, rolled back).
select ok((select n from secrets_before) = 0, 'no kiganto Vault secrets in this database before the fixtures');
select vault.create_secret('https://fixture.functions.test/functions/v1/', 'kiganto_functions_url');
select vault.create_secret('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx', 'kiganto_cron_secret');
create temp table req as select private.call_edge_function('digest') as id;
select ok((select id from req) is not null, 'with both secrets: a pg_net request id');
select results_eq(
  $$ select q.method::text, q.url, q.headers ? 'x-cron-secret', q.headers ->> 'Content-Type', q.timeout_milliseconds
     from net.http_request_queue q where q.id = (select id from req) $$,
  $$ values ('POST', 'https://fixture.functions.test/functions/v1/digest', false, 'application/json', 60000) $$,
  'POST to <kiganto_functions_url>/digest, and no x-cron-secret header (P1-T07, P1-T12 security L-1)');
-- P1-T07: a signature instead of the secret: t (now, unix seconds) and HMAC-SHA256 of "<t>.digest".
select ok(
  (select q.headers ->> 'x-cron-signature' ~ '^t=[0-9]+,v1=[0-9a-f]{64}$'
      and abs(split_part(substr(q.headers ->> 'x-cron-signature', 3), ',', 1)::bigint - extract(epoch from clock_timestamp())) < 5
      and q.headers ->> 'x-cron-signature' = private.cron_signature('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx',
            split_part(substr(q.headers ->> 'x-cron-signature', 3), ',', 1)::bigint, 'digest')
      and position('fixture-cron-secret' in q.headers::text) = 0
   from net.http_request_queue q where q.id = (select id from req)),
  'x-cron-signature: t is now, v1 is the HMAC of "<t>.digest" with the Vault secret, and the secret is nowhere in the headers');
-- The same test vector as supabase/functions/_shared/render.test.ts (auth.ts cronSignature).
select is(private.cron_signature('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx', 1767225600, 'dispatch'),
  't=1767225600,v1=c766c591cabc61cff44c85771185544378f4c6ee98dc337556a7be90fe41180a',
  'cron_signature: the value the edge functions compute (shared test vector)');
select ok(not has_function_privilege('anon', 'private.cron_signature(text, bigint, text)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'private.cron_signature(text, bigint, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'private.cron_signature(text, bigint, text)', 'EXECUTE'),
  'private.cron_signature: owner only');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_cron_secret'), 'too-short');
select is(private.call_edge_function('dispatch'), null, 'a secret under 32 characters: nothing is sent');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_cron_secret'), 'fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_functions_url'), 'ftp://fixture.functions.test');
select is(private.call_edge_function('dispatch'), null, 'a URL that is not http(s): nothing is sent');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_functions_url'), 'http://fixture.functions.test/functions/v1');
select is(private.call_edge_function('dispatch'), null, 'an http:// URL: nothing is sent (the request carries the secret; https only, security L-5)');
select vault.update_secret((select id from vault.secrets where name = 'kiganto_functions_url'), 'https:///functions/v1');
select is(private.call_edge_function('dispatch'), null, 'an https URL without a host: nothing is sent');

-- ---- who may call what --------------------------------------------------------------------------------
select is_empty(
  $$ select p.oid::regprocedure::text || ' ' || r from pg_proc p
     cross join unnest(array['public', 'anon', 'authenticated', 'service_role']) r
     where p.pronamespace = 'delivery'::regnamespace
       and (r = 'public' and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                     where a.grantee = 0 and a.privilege_type = 'EXECUTE')
            or r <> 'public' and has_function_privilege(r, p.oid, 'EXECUTE')) $$,
  'schema delivery: no function is executable by anyone but its owner');
select is(
  array(select r || '=' || has_function_privilege(r, f, 'EXECUTE')
        from unnest(array['public.dispatch_claim(text[], int, int)', 'public.dispatch_report(jsonb, text)', 'public.digest_claim(int, boolean, int)']) f
        cross join unnest(array['anon', 'authenticated', 'service_role']) r order by f, r),
  array['anon=false', 'authenticated=false', 'service_role=true', 'anon=false', 'authenticated=false', 'service_role=true',
        'anon=false', 'authenticated=false', 'service_role=true'],
  'the three RPCs: service_role only');
select is(
  array(select r || '=' || has_function_privilege(r, 'private.schedule_kiganto_jobs()', 'EXECUTE')
        from unnest(array['anon', 'authenticated', 'service_role']) r order by r),
  array['anon=false', 'authenticated=false', 'service_role=false'],
  'private.schedule_kiganto_jobs: postgres only (security L-2: the environment check is a guard, not a boundary)');
select ok(not has_function_privilege('anon', 'private.call_edge_function(text)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'private.call_edge_function(text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'private.call_edge_function(text)', 'EXECUTE'),
  'private.call_edge_function: owner only (pg_cron)');
select ok(not has_schema_privilege('anon', 'delivery', 'USAGE') and not has_schema_privilege('authenticated', 'delivery', 'USAGE'),
  'no usage on schema delivery for anon or authenticated');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace in ('delivery'::regnamespace, 'private'::regnamespace)
       and (p.proname in ('call_edge_function', 'schedule_kiganto_jobs') or p.pronamespace = 'delivery'::regnamespace)
       and (not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
            or (p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp'))) $$,
  'every delivery function sets search_path; definers end it with pg_temp');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000010", "role": "authenticated"}', true);
select throws_ok($$ select * from public.dispatch_claim(array['email'], 10) $$, '42501', null, 'a signed-in person cannot claim sends');
select throws_ok($$ select public.dispatch_report('[]'::jsonb) $$, '42501', null, 'nor report results');
reset role;

select * from finish();
rollback;
