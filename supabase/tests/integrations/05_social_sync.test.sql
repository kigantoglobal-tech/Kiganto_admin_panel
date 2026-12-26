-- P3-T05: what sync-social writes (20261226182000_33b_social_sync): the rows of the three connectors as
-- supabase/functions/sync-social/social.test.ts makes them (it compares them with the block below), written twice;
-- which posts of the calendar get figures; an account's health; and who may call it.
begin;
select plan(46);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.a(n int) returns uuid language sql immutable as $$
  select ('f5000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create temp table sent (platform text, n int, rows jsonb, primary key (platform, n)) on commit drop;
insert into sent values
-- BEGIN rows
  ('instagram', 1, $j$[{"kind":"profile","id":"17800000000000001","handle":"demo.foods"},{"kind":"day","date":"2026-12-24","followers":1234}]$j$),
  ('instagram', 2, $j$[{"kind":"day","date":"2026-12-21","reach":101,"impressions":201,"engagements":11,"shares":0,"link_clicks":3},{"kind":"day","date":"2026-12-22","reach":102,"impressions":202,"engagements":12,"shares":0,"link_clicks":3},{"kind":"day","date":"2026-12-23","reach":103,"impressions":203,"engagements":13,"shares":0,"link_clicks":3}]$j$),
  ('instagram', 3, $j$[{"kind":"post","id":"17900000000000001","url":"https://www.instagram.com/reel/DEMOreel01/","published_at":"2026-12-20T12:30:00.000Z","reach":900,"engagements":77,"views":1500},{"kind":"post","id":"17900000000000002","url":"https://www.instagram.com/p/DEMOpost02/","published_at":"2026-12-18T12:30:00.000Z","reach":400,"engagements":31,"views":610}]$j$),
  ('instagram', 4, $j$[{"kind":"post","id":"17900000000000003","url":"https://www.instagram.com/p/DEMOpost03/","published_at":"2026-12-10T12:30:00.000Z"}]$j$),
  ('facebook', 1, $j$[{"kind":"profile","id":"100000000000001","handle":"DemoFoods"},{"kind":"day","date":"2026-12-24","followers":500}]$j$),
  ('facebook', 2, $j$[{"kind":"day","date":"2026-12-21","followers":490,"impressions":70,"engagements":0},{"kind":"day","date":"2026-12-22","followers":491,"impressions":71,"engagements":1},{"kind":"day","date":"2026-12-23","followers":492,"impressions":72,"engagements":2}]$j$),
  ('facebook', 3, $j$[{"kind":"post","id":"100000000000001_555000111","url":"https://www.facebook.com/demofoods/posts/pfbid0DEMO","published_at":"2026-12-21T06:00:00.000Z","reach":222,"engagements":17,"views":333},{"kind":"post","id":"100000000000001_555000222","url":"https://www.facebook.com/demofoods/posts/555000222","published_at":"2026-12-22T06:00:00.000Z","engagements":1}]$j$),
  ('youtube', 1, $j$[{"kind":"profile","id":"UCdemofoods0000000000000","handle":"@demofoods"},{"kind":"day","date":"2026-12-24","followers":1230}]$j$),
  ('youtube', 2, $j$[{"kind":"day","date":"2026-12-21","impressions":40,"engagements":5,"shares":0},{"kind":"day","date":"2026-12-22","impressions":45,"engagements":7,"shares":2}]$j$),
  ('youtube', 3, $j$[{"kind":"post","id":"demovideo01","url":"https://www.youtube.com/watch?v=demovideo01","published_at":"2026-12-19T10:00:00.000Z","engagements":35,"views":820},{"kind":"post","id":"demovideo02","url":"https://www.youtube.com/watch?v=demovideo02","published_at":"2026-12-15T10:00:00.000Z","views":15}]$j$),
  ('linkedin', 1, $j$[{"kind":"profile","id":"9000001","handle":null},{"kind":"day","date":"2026-12-24","followers":321}]$j$),
  ('linkedin', 2, $j$[{"kind":"day","date":"2026-12-21","reach":30,"impressions":50,"engagements":0,"shares":1,"link_clicks":2},{"kind":"day","date":"2026-12-22","reach":30,"impressions":50,"engagements":0,"shares":1,"link_clicks":2},{"kind":"day","date":"2026-12-23","reach":30,"impressions":50,"engagements":0,"shares":1,"link_clicks":2}]$j$),
  ('linkedin', 3, $j$[{"kind":"post","id":"urn:li:share:7001","url":"https://www.linkedin.com/feed/update/urn:li:share:7001","published_at":"2026-12-21T05:00:00.000Z","reach":60,"engagements":10,"views":90},{"kind":"post","id":"urn:li:ugcPost:7002","url":"https://www.linkedin.com/feed/update/urn:li:ugcPost:7002","published_at":"2026-12-20T05:00:00.000Z","reach":0,"engagements":0,"views":0}]$j$);
-- END rows
grant select on sent to service_role;

insert into public.social_accounts (id, brand_id, platform, handle) values
  (pg_temp.a(1), pg_temp.b(1), 'instagram', '@Demo.Foods'), (pg_temp.a(2), pg_temp.b(1), 'facebook', 'demofoods'),
  (pg_temp.a(4), pg_temp.b(1), 'youtube', 'https://www.youtube.com/@DemoFoods'), (pg_temp.a(6), pg_temp.b(1), 'linkedin', 'https://www.linkedin.com/company/demo-foods/'),
  (pg_temp.a(7), pg_temp.b(2), 'instagram', 'test_threads_fictional'), (pg_temp.a(8), pg_temp.b(1), 'x', 'demofoods');

-- One call as the function (service_role): its answer, or the SQLSTATE.
create function pg_temp.svc(q text) returns text language plpgsql as $$
declare
  r text;
begin
  execute 'set local role service_role';
  begin
    execute q into r;
  exception when others then r := sqlstate;
  end;
  execute 'reset role';
  return r;
end $$;
create function pg_temp.play(p text, account int) returns int language plpgsql as $$
declare
  s record;
  total int := 0;
begin
  for s in select * from sent x where x.platform = p order by x.n loop
    total := total + pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(account), s.rows))::int;
  end loop;
  return total;
end $$;
create function pg_temp.days(account int) returns text[] language sql volatile as $$
  select array_agg(date || ' ' || concat_ws(' ', coalesce(followers::text, '-'), coalesce(reach::text, '-'), coalesce(impressions::text, '-'), coalesce(engagements::text, '-'),
                                            coalesce(saves::text, '-'), coalesce(shares::text, '-'), coalesce(link_clicks::text, '-')) order by date)
  from public.social_metrics_daily where social_account_id = pg_temp.a(account);
$$;
create function pg_temp.post(n int) returns text language sql volatile as $$
  select concat_ws(' ', coalesce(external_post_id, '-'), coalesce(views::text, '-'), coalesce(reach::text, '-'), coalesce(engagements::text, '-'),
                   to_char(published_at at time zone 'UTC', 'MM-DD HH24:MI'))
  from public.content_items where id = pg_temp.a(n);
$$;

-- ---- which accounts -----------------------------------------------------------------------------------------
select is(pg_temp.svc($$select string_agg(platform || ' ' || handle || ' ' || is_new || ' ' || awaited, ', ' order by platform, handle) from public.social_sync_targets('meta')$$),
  'facebook demofoods true true, instagram demo.foods true true, instagram test_threads_fictional true true', 'Meta reads Instagram and Facebook, by the plain handle');
select is(pg_temp.svc($$select string_agg(handle, ',') from public.social_sync_targets('youtube')$$), 'demofoods', 'an address is read as its handle');
select is(pg_temp.svc($$select string_agg(handle, ',') from public.social_sync_targets('linkedin')$$), 'demo-foods', 'LinkedIn too');
select is(pg_temp.svc($$select count(*) from public.social_sync_targets('google_ads')$$), '0', 'another provider has none');
update public.brands set status = 'churned' where id = pg_temp.b(2);
select is(pg_temp.svc($$select count(*) from public.social_sync_targets('meta')$$), '2', 'the accounts of a client who left are not read');
update public.brands set status = 'active' where id = pg_temp.b(2);

-- ---- the calendar's posts -----------------------------------------------------------------------------------
-- 11 and 12 are on Instagram, 13 to 15 on Facebook, 16 on YouTube, 17 on LinkedIn; 18 has no link, 19 is another
-- brand's with a link of ours, 20 was recorded with a time that is a little off.
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, published_at, published_url)
select pg_temp.a(n), pg_temp.b(b), pg_temp.a(account), 'post', 'Fictional', 'x', '2026-12-20 18:00+05:30', 'published', 'a0000000-0000-4000-8000-000000000010',
       'a0000000-0000-4000-8000-000000000009', '2026-12-20 10:00+05:30', '2026-12-20 18:05+05:30', url
from (values (11, 1, 1, 'https://instagram.com/reel/DEMOreel01/?igsh=abc'), (12, 1, 1, 'https://www.instagram.com/p/DEMOpost03'),
             (13, 1, 2, 'https://www.facebook.com/demofoods/posts/pfbid0DEMO?x=1'), (14, 1, 2, 'https://www.facebook.com/demofoods/posts/fictional-words/555000222/'),
             (15, 1, 2, 'https://www.facebook.com/demofoods/posts/999999999'), (16, 1, 4, 'https://youtu.be/demovideo01'),
             (17, 1, 6, 'https://www.linkedin.com/feed/update/urn:li:share:7001/'), (18, 1, 1, null),
             (19, 2, 7, 'https://www.instagram.com/p/DEMOpost02/')) v(n, b, account, url);
create temp table audited as select count(*) as n from public.audit_log;

-- ---- the first night ----------------------------------------------------------------------------------------
select is(pg_temp.play('instagram', 1), 7, 'Instagram: the profile, 4 days and the 2 posts that are in the calendar');
select is(pg_temp.days(1), array['2026-12-21 - 101 201 11 - 0 3', '2026-12-22 - 102 202 12 - 0 3', '2026-12-23 - 103 203 13 - 0 3', '2026-12-24 1234 - - - - - -'],
  'its days: what Meta did not send is empty, what it sent as 0 is 0');
select is((select external_id || ' ' || connection_status || ' ' || handle from public.social_accounts where id = pg_temp.a(1)), '17800000000000001 connected @Demo.Foods', 'its id is stored; the handle stays as it was typed');
select is(pg_temp.post(11), '17900000000000001 1500 900 77 12-20 12:30', 'a post is found by its link, however it was written, and gets Meta''s time');
select is(pg_temp.post(12), '17900000000000003 - - - 12-10 12:30', 'one without figures has none, not 0');
select is(pg_temp.post(18), '- - - - 12-20 12:35', 'a post without a link gets nothing');
select is(pg_temp.post(19), '- - - - 12-20 12:35', 'nor does another brand''s post');
select is(pg_temp.play('facebook', 2), 7, 'Facebook: the profile, 4 days and 2 posts');
select is(pg_temp.days(2), array['2026-12-21 490 - 70 0 - - -', '2026-12-22 491 - 71 1 - - -', '2026-12-23 492 - 72 2 - - -', '2026-12-24 500 - - - - - -'], 'its days');
select is(pg_temp.post(13), '100000000000001_555000111 333 222 17 12-21 06:00', 'by Facebook''s short id');
select is(pg_temp.post(14), '100000000000001_555000222 - - 1 12-22 06:00', 'and by its number');
select is(pg_temp.post(15), '- - - - 12-20 12:35', 'a link that Facebook does not know stays without figures');
select is(pg_temp.play('youtube', 4), 5, 'YouTube: the profile, 3 days and a post');
select is(pg_temp.days(4), array['2026-12-21 - - 40 5 - 0 -', '2026-12-22 - - 45 7 - 2 -', '2026-12-24 1230 - - - - - -'], 'its days');
select is(pg_temp.post(16), 'demovideo01 820 - 35 12-19 10:00', 'views, and no reach: YouTube has none');
select is(pg_temp.play('linkedin', 6), 6, 'LinkedIn: the profile, 4 days and a post');
select is(pg_temp.post(17), 'urn:li:share:7001 90 60 10 12-21 05:00', 'its post');

-- ---- the same night again -----------------------------------------------------------------------------------
create temp table before as select (select jsonb_agg(to_jsonb(m) order by m.social_account_id, m.date) from public.social_metrics_daily m) as days,
                                   (select jsonb_agg(to_jsonb(c) order by c.id) from public.content_items c) as posts, (select count(*) from public.audit_log) as audited;
select is(pg_temp.play('instagram', 1) + pg_temp.play('facebook', 2) + pg_temp.play('youtube', 4) + pg_temp.play('linkedin', 6), 0, 'the same rows again: nothing is written');
select ok((select days = (select jsonb_agg(to_jsonb(m) order by m.social_account_id, m.date) from public.social_metrics_daily m)
              and posts = (select jsonb_agg(to_jsonb(c) order by c.id) from public.content_items c)
              and audited = (select count(*) from public.audit_log) from before), 'and nothing is doubled or audited');
select is(pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(1), '[{"kind":"day","date":"2026-12-23","reach":110}]')), '1', 'a later night has a newer reach');
select is(pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(1), '[{"kind":"day","date":"2026-12-23","followers":1230,"saves":2}]')), '1', 'and another one has other figures');
select is((pg_temp.days(1))[3], '2026-12-23 1230 110 203 13 2 0 3', 'a figure that is not sent again keeps its value');
select is(pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(1), '[{"kind":"day","date":"2026-12-19"}]')), '0', 'a day without any figure is no row');

-- ---- a renamed profile, and a second row for the same one ---------------------------------------------------
select is(pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(1), '[{"kind":"profile","id":"17800000000000001","handle":"demo.foods.india"}]')), '1', 'the profile has a new name');
select is((select handle from public.social_accounts where id = pg_temp.a(1)), 'demo.foods.india', 'the account follows it');
select is(pg_temp.svc(format('select public.social_sync_write(%L, %L)', pg_temp.a(7), '[{"kind":"profile","id":"17800000000000001","handle":"test_threads_fictional"}]')), '23505', 'one profile is not read into two accounts');
select is(pg_temp.svc(format('select public.social_sync_write(%L, ''{}'')', pg_temp.a(1))) || ' ' || pg_temp.svc('select public.social_sync_write(gen_random_uuid(), ''[]'')'), '22023 22023', 'rows are a list, for an account that exists');

-- ---- an account's health ------------------------------------------------------------------------------------
create function pg_temp.done(n int, args text) returns text language plpgsql as $$
begin
  perform pg_temp.svc(format('select public.social_sync_done(%L, %s)', pg_temp.a(n), args));
  return (select connection_status || ' ' || coalesce(last_error, '-') || ' ' || (last_synced_at is not null)::text from public.social_accounts where id = pg_temp.a(n));
end $$;
select is(pg_temp.done(7, 'null, ''http_404'', ''access_removed'''), 'request_sent http_404 false', 'never read: access is awaited, not lost');
select is(pg_temp.done(1, 'now() - interval ''1 minute'''), 'connected - true', 'read to its end');
select is(pg_temp.svc($$select string_agg(is_new || ' ' || awaited, ',' order by handle) from public.social_sync_targets('meta') where platform = 'instagram'$$), 'false false,true true', 'and not new any more');
select is(pg_temp.done(1, 'now(), null, null, ''unusable_rows'''), 'connected unusable_rows true', 'L-4: read, without a figure the platform does not give any more: noted, and the account counts as read');
select is(pg_temp.done(1, 'now()'), 'connected - true', 'until all of them are there again');
select is(pg_temp.done(1, 'null, ''graph.100'''), 'connected graph.100 true', 'a fault is shown and costs no access');
select is(pg_temp.done(1, 'null, ''graph.10'', ''access_removed'''), 'access_removed graph.10 true', 'lost access is said');
select is(pg_temp.done(1, 'null, ''https://evil.test/?access_token=x'''), 'access_removed unspecified_error true', 'an error is a known code, never a text');
select is(pg_temp.done(1, 'now()'), 'connected - true', 'the next good read');
select is(pg_temp.done(2, 'now()'), 'connected - true', 'Facebook too');
select pg_temp.svc('select public.social_sync_token_refused(''meta'', ''graph.190'')');
select is((select string_agg(platform || ' ' || connection_status || ' ' || coalesce(last_error, '-'), ', ' order by platform, id) from public.social_accounts where id in (pg_temp.a(1), pg_temp.a(2), pg_temp.a(4), pg_temp.a(7))),
  'instagram token_expired graph.190, instagram request_sent http_404, facebook token_expired graph.190, youtube connected -', 'a refused token: the accounts that worked, of that connection only');

-- ---- who may call it ----------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc p where p.proname like 'social\_sync\_%' and p.pronamespace = 'public'::regnamespace
             and p.prosecdef and p.proconfig = array['search_path=public, pg_temp'] and has_function_privilege('service_role', p.oid, 'EXECUTE')
             and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('authenticated', p.oid, 'EXECUTE')), 4, 'the four functions: the service role only');
select is((select string_agg(job || ' ' || cron, ', ' order by job) from private.sync_jobs() where function_name = 'sync-social'),
  'linkedin.social.daily 53 20-22 * * *, meta.social.daily 17,37,57 20-23,0-3 * * *, youtube.social.daily 33 20-22 * * *', 'the three jobs are registered');
select is((select count(*)::int from (select minute from private.sync_jobs() j, unnest(string_to_array(split_part(j.cron, ' ', 1), ',')) minute
                                      where j.provider = 'meta' group by minute having count(*) > 1) x), 0, 'no two jobs of the Meta connection in one minute');
select * from finish();
rollback;
