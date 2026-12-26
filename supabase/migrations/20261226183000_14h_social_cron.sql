-- P3-T05 (4 of 4): the three social jobs (docs/08 "How to add a connector" step 3; the spec: "Daily 02:00"). A run has
-- 40 seconds and goes on where the last one stopped, so each job has more times than a few accounts need.
--   meta.social.daily      :17, :37 and :57 from 20:00 to 03:59 UTC, 01:47 to 09:27 in India. It shares the Meta
--                          connection with the ads jobs (P3-T02), which leave these minutes free: one run holds it at a time.
--                          24 runs of the connector (openFirst) read about 60 accounts at 1.2 s a request.
--   youtube.social.daily   20:33, 21:33 and 22:33 UTC: 02:03, 03:03 and 04:03 in India
--   linkedin.social.daily  20:53, 21:53 and 22:53 UTC: 02:23, 03:23 and 04:23 in India
create or replace function private.sync_registry_social()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('meta.social.daily', 'sync-social', 'meta', 'daily', '17,37,57 20-23,0-3 * * *', 'vault'),
         ('youtube.social.daily', 'sync-social', 'youtube', 'daily', '33 20-22 * * *', 'vault'),
         ('linkedin.social.daily', 'sync-social', 'linkedin', 'daily', '53 20-22 * * *', 'vault');
$$;
comment on function private.sync_registry_social() is 'P3-T05: the Instagram and Facebook, YouTube and LinkedIn jobs (supabase/functions/sync-social).';
revoke all on function private.sync_registry_social() from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);
