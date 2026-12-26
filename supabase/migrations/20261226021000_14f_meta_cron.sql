-- P3-T02 (2 of 2): the two Meta jobs (docs/08 "How to add a connector" step 3). Both run on the one Meta connection,
-- which one run holds at a time, so their minutes are 10 or more apart. A run has 40 seconds, so each job has more
-- times than it needs with few accounts: a run goes on where the last one stopped.
--   meta.spend.hourly     at :07 and :37 every hour
--   meta.insights.daily   at :17 and :47 from 20:00 to 23:59 UTC, 01:47 to 05:17 in India: after the day has ended
--                         there, before the 08:00 alert rules
-- Free minutes for the other jobs of this connection (P3-T05): :00, :27, :57.
create or replace function private.sync_registry_meta()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('meta.spend.hourly', 'sync-meta', 'meta', 'hourly', '7,37 * * * *', 'vault'),
         ('meta.insights.daily', 'sync-meta', 'meta', 'daily', '17,47 20-23 * * *', 'vault');
$$;
comment on function private.sync_registry_meta() is 'P3-T02: the Meta ads jobs (supabase/functions/sync-meta).';
revoke all on function private.sync_registry_meta() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
