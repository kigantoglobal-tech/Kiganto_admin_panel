-- P3-T06 (3 of 3): the two SEO jobs (docs/08 "How to add a connector" step 3; docs/02 "Scheduled jobs": 02:00).
-- A run has 40 seconds and goes on where the last one stopped, so there are more times a night than a short list needs:
-- with 60 websites, 50 keywords each and 1.2 s a request, everyone is read within an hour (seo.test.ts). Each job has
-- a connection of its own, so the minutes only have to be spread: Meta has :02 to :52 and :07, :27, :47, Google Ads
-- :04, :14, :24, :34, :44, :54, social :17, :37, :57.
--   gsc.search.daily    :09, :19, :29, :39, :49, :59 from 20 to 22 UTC: 01:39 to 04:29 in India
--   ga4.organic.daily   :03, :23, :43 from 20 to 22 UTC: 01:33 to 04:13 in India
create or replace function private.sync_registry_seo()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('gsc.search.daily', 'sync-seo', 'search_console', 'daily', '9,19,29,39,49,59 20-22 * * *', 'vault'),
         ('ga4.organic.daily', 'sync-seo', 'ga4', 'daily', '3,23,43 20-22 * * *', 'vault');
$$;
comment on function private.sync_registry_seo() is 'P3-T06: the Search Console and Google Analytics jobs (supabase/functions/sync-seo).';
revoke all on function private.sync_registry_seo() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
