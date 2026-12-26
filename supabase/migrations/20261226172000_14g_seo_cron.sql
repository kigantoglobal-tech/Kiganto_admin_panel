-- P3-T06 (3 of 3): the two SEO jobs (docs/08 "How to add a connector" step 3; docs/02 "Scheduled jobs": 02:00).
-- Three times a night, so that a long list of sites or a first read of 16 months gets through: a run has 40 seconds
-- and goes on where the last one stopped. Two connections, so the two never wait for each other.
--   gsc.search.daily    20:33, 21:33 and 22:33 UTC: 02:03, 03:03 and 04:03 in India
--   ga4.organic.daily   20:43, 21:43 and 22:43 UTC: 02:13, 03:13 and 04:13 in India
create or replace function private.sync_registry_seo()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('gsc.search.daily', 'sync-seo', 'search_console', 'daily', '33 20-22 * * *', 'vault'),
         ('ga4.organic.daily', 'sync-seo', 'ga4', 'daily', '43 20-22 * * *', 'vault');
$$;
comment on function private.sync_registry_seo() is 'P3-T06: the Search Console and Google Analytics jobs (supabase/functions/sync-seo).';
revoke all on function private.sync_registry_seo() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
