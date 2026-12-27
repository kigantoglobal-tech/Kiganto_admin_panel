-- P5-T03: used only when a backup is loaded into a NEW, EMPTY Supabase project (docs/runbook.md, Restore).
-- The migrations put a few rows of their own into the tables; the backup brings the same rows again, so they
-- are taken out first. It refuses as soon as one person exists, so it can never empty a database in use.
-- Run it only in the order the runbook gives: one psql --single-transaction call, triggers off, then data.sql.
do $$
declare
  v_tables text;
begin
  if current_setting('session_replication_role') <> 'replica' then
    raise exception 'Kiganto OS: run this as the runbook says (session_replication_role is not replica). Nothing was changed.';
  end if;
  if exists (select 1 from public.people) then
    raise exception 'Kiganto OS: this database has people in it, so it is in use. Nothing was changed.';
  end if;
  select string_agg(format('%I.%I', t.schemaname, t.tablename), ', ') into v_tables
  from pg_catalog.pg_tables t
  where t.schemaname in ('public', 'private', 'kpi', 'deliverables');
  execute 'truncate table ' || v_tables || ' restart identity';
end $$;
