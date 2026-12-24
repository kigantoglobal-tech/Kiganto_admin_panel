-- P1-T23: staging deploy guards (migration *_23_staging_guards.sql).
--   * private.refuse_on_production(what): supabase/seed.sql's first statement; raises only when
--     app.environment is 'production' (P1-T01 security M1). scripts/seed-guard.test.mjs pins that the
--     seed calls it first.
--   * auth_hooks.drop_email(event): the staging Send Email hook; answers {} (nothing sent) and an
--     error on production (P1-T06 security L-5, R2-I1). Only supabase_auth_admin may execute it.
-- app.environment is set with set_config(..., true), local to this rolled-back transaction.
begin;
select plan(22);

-- ---- refuse_on_production --------------------------------------------------------------------------
select has_function('private', 'refuse_on_production', array['text'], 'private.refuse_on_production(text) exists');
select is((select p.prosecdef from pg_proc p where p.oid = 'private.refuse_on_production(text)'::regprocedure),
  false, 'refuse_on_production is security invoker');
select ok((select p.proconfig @> array['search_path=pg_catalog, pg_temp'] from pg_proc p
           where p.oid = 'private.refuse_on_production(text)'::regprocedure),
  'refuse_on_production pins search_path = pg_catalog, pg_temp');
select ok(not has_function_privilege(r, 'private.refuse_on_production(text)', 'execute'),
  format('%s may not execute refuse_on_production', r))
from unnest(array['anon', 'authenticated', 'service_role']) r;

select set_config('app.environment', 'production', true);
select throws_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'P0001',
  'Kiganto OS: supabase/seed.sql must never run in production (app.environment is production). Nothing was written.',
  'app.environment = production: the seed guard raises');
select set_config('app.environment', 'staging', true);
select lives_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'app.environment = staging: passes');
select set_config('app.environment', 'local', true);
select lives_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'app.environment = local: passes');
select set_config('app.environment', '', true);
select lives_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'app.environment not set: passes (counts as local)');
select set_config('app.environment', 'Production', true);
select lives_ok($$ select private.refuse_on_production(null) $$,
  'only the exact value production raises (as the hook and the cron guard read it)');

-- A whole seed-shaped script stops at the guard: nothing after it is written.
create temp table seed_probe (x int);
select set_config('app.environment', 'production', true);
select throws_ok($$ do $b$ begin
    perform private.refuse_on_production('supabase/seed.sql');
    insert into seed_probe values (1);
  end $b$ $$, 'P0001', null, 'production: a script that starts with the guard raises before its first insert');
select is((select count(*)::int from seed_probe), 0, 'production: the insert after the guard did not happen');

-- ---- drop_email -------------------------------------------------------------------------------------
select has_function('auth_hooks', 'drop_email', array['jsonb'], 'auth_hooks.drop_email(jsonb) exists');
select ok((select p.proconfig @> array['search_path=pg_catalog, pg_temp'] from pg_proc p
           where p.oid = 'auth_hooks.drop_email(jsonb)'::regprocedure),
  'drop_email pins search_path = pg_catalog, pg_temp');
select ok(has_function_privilege('supabase_auth_admin', 'auth_hooks.drop_email(jsonb)', 'execute'),
  'supabase_auth_admin may execute drop_email (the hook caller)');
select ok(not has_function_privilege(r, 'auth_hooks.drop_email(jsonb)', 'execute'),
  format('%s may not execute drop_email', r))
from unnest(array['anon', 'authenticated', 'service_role']) r;

select set_config('app.environment', 'staging', true);
select is(auth_hooks.drop_email('{"user": {"email": "asha.test@kigantoglobal.test"}, "email_data": {"email_action_type": "magiclink"}}'),
  '{}'::jsonb, 'staging: any auth mail is dropped and reported as sent ({})');
select is(auth_hooks.drop_email('{"user": {"email": "someone@kigantoglobal.com"}, "email_data": {"email_action_type": "email_change"}}'),
  '{}'::jsonb, 'staging: mail to a staff address is dropped too (L-5, R2-I1)');
select set_config('app.environment', 'production', true);
select is((auth_hooks.drop_email('{}') -> 'error' ->> 'http_code')::int, 500,
  'production: drop_email answers an error, so a mistaken enable fails loudly');

select * from finish();
rollback;
