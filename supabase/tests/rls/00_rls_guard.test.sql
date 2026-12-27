-- G-02 guard, written by qa-tester (P1-T01). Holds for every migration from P1-T01 on:
-- every table in public has RLS enabled, and no policy can delete (no DELETE policy, and no
-- FOR ALL policy, because FOR ALL also covers DELETE). Records are cancelled, ended or archived.
begin;
select plan(2);

select is_empty(
  $$ select c.relname::text
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'G-02: every public table has RLS enabled'
);

select is_empty(
  $$ select tablename || '.' || policyname || ' (' || cmd || ')'
     from pg_policies
     where schemaname = 'public' and cmd in ('DELETE', 'ALL') $$,
  'G-02: no DELETE or FOR ALL policy on any public table'
);

select * from finish();
rollback;
