-- P3-T02 (2 of 2): the two Meta jobs (docs/08 "How to add a connector" step 3). Both run on the one Meta connection,
-- which one run holds at a time, so no two of their minutes are the same or next to each other. A run has 40 seconds
-- and goes on where the last one stopped (openFirst in meta.ts), so each job has enough times for its accounts: with
-- 30 accounts of 60 ads and 1.2 s a request everyone is read within 2 hours, and every night within 23.
--   meta.spend.hourly     at :07, :27 and :47 every hour
--   meta.insights.daily   every 10 minutes from 20:02 to 23:52 UTC, 01:32 to 05:22 in India: after the day has ended
--                         there, before the 08:00 alert rules
-- Free minutes for the other jobs of this connection (P3-T05): :17, :37, :57.
create or replace function private.sync_registry_meta()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('meta.spend.hourly', 'sync-meta', 'meta', 'hourly', '7,27,47 * * * *', 'vault'),
         ('meta.insights.daily', 'sync-meta', 'meta', 'daily', '2,12,22,32,42,52 20-23 * * *', 'vault');
$$;
comment on function private.sync_registry_meta() is 'P3-T02: the Meta ads jobs (supabase/functions/sync-meta).';
revoke all on function private.sync_registry_meta() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
