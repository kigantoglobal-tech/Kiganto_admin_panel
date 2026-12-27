-- P5 loose ends A (3): two retention periods of docs/07 §8. TODO(Q-30): the periods are the defaults of the question.
--
--   notifications       12 months, read or not. What happened stays in the remark, the alert and the audit log. No
--                       reminder or job decides something by one that old; an item the digest held back and never
--                       listed goes with the others.
--   ad_spend_intraday   90 days: the hourly readings of a day that is long over. The totals per day (ad_metrics_daily)
--                       are never touched, nor is the audit log.
--
-- Rows go in batches, the oldest first, and at most p_batches batches in a night: the first nights after a long time work
-- the rest off. Each table has its own job, so what goes wrong with one does not undo the other.
--
-- A digest can be older than an item it lists: when its email is tried again, delivery.digest_claim adds what came in the
-- meantime. Removing the digest first then forgets which digest listed the item, instead of stopping the job for good.
alter table public.notifications drop constraint notifications_held_back_digest_id_fkey;
alter table public.notifications add constraint notifications_held_back_digest_id_fkey
  foreign key (held_back_digest_id) references public.notifications (id) on delete set null;

create function private.remove_old_notifications(p_now timestamptz default now(), p_batch int default 5000, p_batches int default 20)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int;
  v_all int := 0;
begin
  if p_batch is null or p_batch < 1 or p_batches is null or p_batches < 1 then
    raise exception using errcode = '22023', message = 'remove_old_notifications: at least one row and one batch';
  end if;
  for i in 1 .. p_batches loop
    delete from public.notifications n
    where n.id in (select x.id from public.notifications x where x.created_at < p_now - interval '12 months'
                   order by x.created_at, x.id limit p_batch);
    get diagnostics v_n = row_count;
    v_all := v_all + v_n;
    exit when v_n < p_batch;
  end loop;
  return v_all;
end $$;
comment on function private.remove_old_notifications(timestamptz, int, int) is
  'P5 loose ends A, TODO(Q-30): removes notifications older than 12 months, read or not, in batches; returns how many. Nightly on staging and production; owner only (pg_cron).';

create function private.remove_old_ad_spend(p_now timestamptz default now(), p_batch int default 5000, p_batches int default 20)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int;
  v_all int := 0;
begin
  if p_batch is null or p_batch < 1 or p_batches is null or p_batches < 1 then
    raise exception using errcode = '22023', message = 'remove_old_ad_spend: at least one row and one batch';
  end if;
  for i in 1 .. p_batches loop
    delete from public.ad_spend_intraday s
    where (s.ad_account_id, s.captured_at) in (select x.ad_account_id, x.captured_at from public.ad_spend_intraday x
                                               where x.captured_at < p_now - interval '90 days'
                                               order by x.captured_at, x.ad_account_id limit p_batch);
    get diagnostics v_n = row_count;
    v_all := v_all + v_n;
    exit when v_n < p_batch;
  end loop;
  return v_all;
end $$;
comment on function private.remove_old_ad_spend(timestamptz, int, int) is
  'P5 loose ends A, TODO(Q-30): removes hourly ad spend older than 90 days in batches, never the totals per day; returns how many. Nightly on staging and production; owner only (pg_cron).';

create function private.schedule_retention_jobs(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'retention jobs not scheduled: app.environment is % (only staging or production run them)', v_env;
      return;
    end if;
    raise exception 'the retention jobs run only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- 22:30 and 22:40 UTC = 04:00 and 04:10 IST (docs/02 Scheduled jobs).
  perform cron.schedule('kiganto-retention-notifications', '30 22 * * *', $j$select private.remove_old_notifications()$j$);
  perform cron.schedule('kiganto-retention-ad-spend', '40 22 * * *', $j$select private.remove_old_ad_spend()$j$);
end $$;
comment on function private.schedule_retention_jobs(boolean) is
  'P5 loose ends A: schedules the nightly retention of notifications and of hourly ad spend (idempotent; staging and production only). postgres only.';

revoke all on function private.remove_old_notifications(timestamptz, int, int), private.remove_old_ad_spend(timestamptz, int, int),
  private.schedule_retention_jobs(boolean) from public, anon, authenticated, service_role;

select private.schedule_retention_jobs(true);
