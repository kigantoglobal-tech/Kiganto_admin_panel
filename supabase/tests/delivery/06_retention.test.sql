-- P5 loose ends A: retention (20261226232000_14k_retention; Q-30's defaults, docs/07 §8). Fictional rows, rolled back.
begin;
select plan(14);
create function pg_temp.at(v text) returns timestamptz language sql immutable as $$ select ('2031-06-15 04:00+05:30')::timestamptz - v::interval $$;
-- How many rows of ours are left, by what they are called.
create function pg_temp.left_over() returns text language sql stable as $$
  select coalesce(string_agg(title, ' ' order by title), '') from public.notifications where title like 'ret-%' $$;
create function pg_temp.spend() returns text language sql stable as $$
  select coalesce(string_agg(spend_today::text, ' ' order by spend_today), '') from public.ad_spend_intraday where ad_account_id = 'ad050000-0000-4000-8000-000000000001' $$;
-- Only the made-up rows count here.
update public.notifications set created_at = pg_temp.at('0');
delete from public.ad_spend_intraday;

insert into public.notifications (id, recipient_id, kind, reason, title, link_path, created_at, read_at)
select ('ae050000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'a0000000-0000-4000-8000-000000000010', k, 'assigned', t, '/inbox', a, r
from (values (1, 'task_assigned', 'ret-a-read', pg_temp.at('13 months'), pg_temp.at('12 months')),
             (2, 'task_assigned', 'ret-b-unread', pg_temp.at('12 months 1 minute'), null),
             (3, 'task_assigned', 'ret-c-at-12-months', pg_temp.at('12 months'), null),
             (4, 'task_assigned', 'ret-d-yesterday', pg_temp.at('1 day'), pg_temp.at('1 day')),
             (5, 'digest', 'ret-e-digest', pg_temp.at('12 months 30 minutes'), null)) v(n, k, t, a, r);
-- The unread one was held back and listed in the digest that came after it.
update public.notifications set created_at = pg_temp.at('12 months 40 minutes'), held_back_digest_id = 'ae050000-0000-4000-8000-000000000005'
where id = 'ae050000-0000-4000-8000-000000000002';
insert into public.ad_accounts (id, brand_id, platform, external_id, name)
select 'ad050000-0000-4000-8000-000000000001', b.id, 'meta', '900000000000501', 'P5 fictional account' from public.brands b order by b.slug limit 1;
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today) values
  ('ad050000-0000-4000-8000-000000000001', pg_temp.at('91 days'), 1), ('ad050000-0000-4000-8000-000000000001', pg_temp.at('90 days 1 minute'), 2),
  ('ad050000-0000-4000-8000-000000000001', pg_temp.at('90 days'), 3), ('ad050000-0000-4000-8000-000000000001', pg_temp.at('1 hour'), 4);
insert into public.ad_metrics_daily (ad_account_id, date, spend) values ('ad050000-0000-4000-8000-000000000001', '2030-01-01', 100);
create temp table logged as select count(*) as n from public.audit_log;

select is((select string_agg(r.table_name || ' ' || r.removed, ', ') from private.remove_old_rows(pg_temp.at('0'), 1, 1) r), 'notifications 1, ad_spend_intraday 1',
  'one batch of one row: the rest waits for the next night');
select is(pg_temp.left_over(), 'ret-b-unread ret-c-at-12-months ret-d-yesterday ret-e-digest', 'the oldest goes first');
select is((select string_agg(r.table_name || ' ' || r.removed, ', ') from private.remove_old_rows(pg_temp.at('0'), 1, 20) r), 'notifications 2, ad_spend_intraday 1',
  'more batches: a held-back item goes before the digest that lists it');
select is(pg_temp.left_over(), 'ret-c-at-12-months ret-d-yesterday', 'older than 12 months are gone, read or not; one of exactly 12 months stays');
select is(pg_temp.spend(), '3 4', 'hourly ad spend of the last 90 days stays');
select is((select count(*)::int from public.ad_metrics_daily where ad_account_id = 'ad050000-0000-4000-8000-000000000001'), 1, 'the totals per day are never touched');
select is((select count(*) from public.audit_log) - (select n from logged), 0::bigint, 'nor is the audit log, and nothing is written to it');
select is((select string_agg(r.table_name || ' ' || r.removed, ', ') from private.remove_old_rows(pg_temp.at('0')) r), 'notifications 0, ad_spend_intraday 0', 'again: nothing left to do');
select throws_ok($$ select * from private.remove_old_rows(now(), 0, 1) $$, '22023', null, 'a batch of none is refused, it would never end');

-- ---- who runs it, and when
select is((select string_agg(r || ' ' || has_function_privilege(r, 'private.remove_old_rows(timestamptz, int, int)', 'execute'), ', ' order by r)
           from unnest('{anon,authenticated,service_role}'::text[]) r), 'anon false, authenticated false, service_role false', 'only the owner (pg_cron)');
select throws_ok($$ select private.schedule_retention_jobs() $$, '55000', null, 'scheduling is refused outside staging and production');
select lives_ok($$ select private.schedule_retention_jobs(true) $$, 'the quiet call of the migration does nothing there');
select set_config('app.environment', 'staging', true);
select private.schedule_retention_jobs();
select private.schedule_retention_jobs();
select results_eq($$ select schedule::text, command::text, active from cron.job where jobname = 'kiganto-retention' $$,
  $$ values ('30 22 * * *', 'select * from private.remove_old_rows()', true) $$, 'staging: once, every night at 04:00 IST');
select lives_ok($$ select * from private.remove_old_rows() $$, 'the job''s command runs');
select * from finish();
rollback;
