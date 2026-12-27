-- The mark that says whether a database is staging or production (20261227020000_42_environment_mark.sql).
begin;
select plan(19);

select is((select count(*)::int from kiganto_environment.mark), 0, 'a local database has no mark');
select is(private.environment(), null, 'and is neither');
select set_config('app.environment', 'staging', true);
select is(private.environment(), 'staging', 'without a mark the setting counts, for tests');
select set_config('app.environment', '', true);

insert into kiganto_environment.mark (name) values ('production');
select is(private.environment(), 'production', 'the mark says production');
select set_config('app.environment', 'staging', true);
select is(private.environment(), 'production', 'a session that calls itself staging changes nothing');
select ok(not auth_hooks.test_sign_in_enabled(), 'production: no test sign-in, although the fictional domain is there');
select throws_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'P0001', null, 'production: the fictional seed is refused');
select ok(auth_hooks.drop_email('{}') ? 'error', 'production: the hook that swallows mail answers an error');
select throws_ok($$ insert into kiganto_environment.mark (name) values ('staging') $$, '23505', null, 'there is one mark');
select throws_ok($$ insert into kiganto_environment.mark (only_one, name) values (false, 'staging') $$, '23514', null, 'and no way to a second');
select throws_ok($$ update kiganto_environment.mark set name = 'prod' $$, '23514', null, 'staging or production, nothing else');

update kiganto_environment.mark set name = 'staging';
select ok(auth_hooks.test_sign_in_enabled(), 'staging: the test sign-in may be there');
select lives_ok($$ select private.refuse_on_production('supabase/seed.sql') $$, 'staging: the fictional seed may run');

-- Who reaches it.
select is((select string_agg(r || ' ' || p, ', ' order by r, p) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete']) p
           where has_table_privilege(r, 'kiganto_environment.mark', p)), null, 'no role of the API reads or writes the mark');
select is((select string_agg(r, ', ') from unnest(array['anon', 'authenticated', 'service_role']) r where has_schema_privilege(r, 'kiganto_environment', 'usage')), null, 'nor its schema');
select is((select string_agg(r, ', ') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'private.environment()', 'execute')), null, 'nor asks the function');
select ok((select relrowsecurity from pg_class where oid = 'kiganto_environment.mark'::regclass), 'row security is on');

-- Everybody asks the one function.
select is((select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname !~ '^(pg_|information_schema|extensions|cron|net|vault|graphql|storage|realtime|supabase|pgtap)' and p.prokind = 'f'
             and p.prosrc ~ 'current_setting\(''app\.environment''' and p.oid <> 'private.environment()'::regprocedure), null, 'no function reads the setting by itself');
select cmp_ok((select count(*)::int from pg_proc p where p.prosrc like '%private.environment()%'), '>=', 14, 'the schedule functions, the hooks and the seed guard ask it');

select * from finish();
rollback;
