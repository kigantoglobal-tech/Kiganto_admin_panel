-- P3-T03 (2 of 2): the two Google Ads jobs (docs/08 "How to add a connector" step 3), on the one Google Ads
-- connection, which one run holds at a time. A run has 40 seconds and the next one goes on where it stopped, so each
-- job has more times than it needs with few accounts.
--   google_ads.spend.hourly    at :14 and :44 every hour
--   google_ads.metrics.daily   at :04, :24, :34 and :54 from 20:00 to 23:59 UTC, 01:34 to 05:24 in India: after the
--                              day has ended there, before the 08:00 alert rules
-- No other job of the panel runs at these minutes, apart from the one that runs every minute.
create or replace function private.sync_registry_google_ads()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('google_ads.spend.hourly', 'sync-google-ads', 'google_ads', 'hourly', '14,44 * * * *', 'vault'),
         ('google_ads.metrics.daily', 'sync-google-ads', 'google_ads', 'daily', '4,24,34,54 20-23 * * *', 'vault');
$$;
comment on function private.sync_registry_google_ads() is 'P3-T03: the Google Ads jobs (supabase/functions/sync-google-ads).';
revoke all on function private.sync_registry_google_ads() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
