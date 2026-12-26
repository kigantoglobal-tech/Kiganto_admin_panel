-- P5 loose ends A (3): two retention periods of docs/07 §8. TODO(Q-30): the periods are the defaults of the question.
--
--   notifications       12 months, read or not. What happened stays in the remark, the alert and the audit log. No
--                       reminder or job decides something by one that old; an item the digest held back and never
--                       listed goes with the others.
--   ad_spend_intraday   90 days: the hourly readings of a day that is long over. The totals per day (ad_metrics_daily)
--                       are never touched, nor is the audit log.
--
-- Rows go in batches, the oldest first, and at most p_batches batches of each table in a night: the first nights after a
-- long time work the rest off. A digest is newer than what it lists, so a held-back item goes before its digest.
create function private.remove_old_rows(p_now timestamptz default now(), p_batch int default 5000, p_batches int default 20)
  returns table (table_name text, removed int)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  if p_batch is null or p_batch < 1 or p_batches is null or p_batches < 1 then
    raise exception using errcode = '22023', message = 'remove_old_rows: at least one row and one batch';
  end if;
  table_name := 'notifications'; removed := 0;
  for i in 1 .. p_batches loop
    delete from public.notifications n
    where n.id in (select x.id from public.notifications x where x.created_at < p_now - interval '12 months'
                   order by x.created_at, x.id limit p_batch);
    get diagnostics v_n = row_count;
    removed := removed + v_n;
    exit when v_n < p_batch;
  end loop;
  return next;

  table_name := 'ad_spend_intraday'; removed := 0;
  for i in 1 .. p_batches loop
    delete from public.ad_spend_intraday s
    where (s.ad_account_id, s.captured_at) in (select x.ad_account_id, x.captured_at from public.ad_spend_intraday x
                                               where x.captured_at < p_now - interval '90 days'
                                               order by x.captured_at, x.ad_account_id limit p_batch);
    get diagnostics v_n = row_count;
    removed := removed + v_n;
    exit when v_n < p_batch;
  end loop;
  return next;
end $$;
comment on function private.remove_old_rows(timestamptz, int, int) is
  'P5 loose ends A, TODO(Q-30): removes notifications older than 12 months and hourly ad spend older than 90 days, in batches. Nightly on staging and production; owner only (pg_cron).';

create function private.schedule_retention_jobs(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'retention job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'the retention job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- 22:30 UTC = 04:00 IST (docs/02 Scheduled jobs).
  perform cron.schedule('kiganto-retention', '30 22 * * *', $j$select * from private.remove_old_rows()$j$);
end $$;
comment on function private.schedule_retention_jobs(boolean) is
  'P5 loose ends A: schedules the nightly retention of notifications and hourly ad spend (idempotent; staging and production only). postgres only.';

revoke all on function private.remove_old_rows(timestamptz, int, int), private.schedule_retention_jobs(boolean)
  from public, anon, authenticated, service_role;

select private.schedule_retention_jobs(true);
