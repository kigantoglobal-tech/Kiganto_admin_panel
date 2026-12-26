-- P3-T05: posts_behind_plan and qc_skipped (20261226181000): raise, dedupe, resolve, escalate, who sees them, and no
-- free text in them (docs/02 F11, docs/03 §5). The month is March 2027; "to date" is until yesterday, and the day
-- changes at 10:00 IST (04:30 UTC).
begin;
select plan(42);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- People by role (seed): 03 dmh, 09 tl (leads social media), 10 emp (social media; on b1).
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('33100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(t timestamptz) returns void language sql as $$
  select null::void from alerts.run('daily', t, 'posts_behind_plan') a cross join alerts.run('15m', t, 'qc_skipped') b;
$$;
-- '<state> <owner> <title> | <detail>' of the newest alert with this key.
create function pg_temp.alert(k text) returns text language sql volatile as $$
  select state || ' ' || right(owner_id::text, 2) || ' ' || title || ' | ' || detail from public.alerts where dedupe_key = k order by first_seen_at desc, created_at desc limit 1;
$$;
create function pg_temp.told(k text) returns text language sql volatile as $$
  select coalesce(string_agg(x.kind || ' ' || right(x.recipient_id::text, 2), ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = k;
$$;
-- A post of account a (or none) planned at t; published at u.
create function pg_temp.post(n int, a int, t timestamptz, u timestamptz default null, s text default null, brand int default 1) returns void language sql as $$
  insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, status, owner_id, published_at, qc_passed_by, qc_passed_at)
  values (pg_temp.c(n), pg_temp.b(brand), case when a is not null then pg_temp.c(900 + a) end, 'post', 'HIDDENTITLE', t,
          coalesce(s, case when u is null then 'approved' else 'published' end)::public.content_status, pg_temp.p(10), u, pg_temp.p(9), now());
$$;
insert into public.social_accounts (id, brand_id, platform, handle, owner_id, posts_per_month_target, created_at) values
  (pg_temp.c(901), pg_temp.b(1), 'instagram', 'hiddenhandle1', pg_temp.p(10), null, '2027-01-10'),
  (pg_temp.c(902), pg_temp.b(1), 'facebook', 'hiddenhandle2', null, 31, '2027-02-26 12:00+05:30'),
  (pg_temp.c(903), pg_temp.b(5), 'instagram', 'hiddenhandle3', pg_temp.p(10), 31, '2027-01-10'),   -- b5 is paused
  (pg_temp.c(904), pg_temp.b(2), 'youtube', 'hiddenhandle4', pg_temp.p(10), 0, '2027-01-10'),
  (pg_temp.c(905), pg_temp.b(2), 'facebook', 'hiddenhandle5', pg_temp.p(10), 30, '2027-06-20 23:59+05:30');

-- ---- posts_behind_plan --------------------------------------------------------------------------------------
select is((select string_agg(planned || '/' || published, ' ') from private.posts_to_date('2027-03-01 12:00+05:30') where month = '2027-03-01' and social_account_id is not null and brand_id = pg_temp.b(1)), '0/0', 'on the 1st nothing is due yet');
-- Instagram, by the calendar: planned on 1, 2, 3, 4 and 9 March; one of them went out.
select pg_temp.post(1, 1, '2027-03-01 18:00+05:30', '2027-03-01 18:05+05:30');
select pg_temp.post(2, 1, '2027-03-02 18:00+05:30');
select pg_temp.post(3, 1, '2027-03-03 18:00+05:30');
select pg_temp.post(4, 1, '2027-03-04 18:00+05:30');
select pg_temp.post(5, 1, '2027-03-09 18:00+05:30');
select pg_temp.post(6, 1, '2027-03-02 10:00+05:30', null, 'cancelled');
create function pg_temp.todate(t timestamptz, a int, m date default '2027-03-01') returns text language sql volatile as $$
  select planned || '/' || published from private.posts_to_date(t) where social_account_id = pg_temp.c(900 + a) and month = m;
$$;
select is(pg_temp.todate('2027-03-03 12:00+05:30', 1), '2/1', 'planned until yesterday; the cancelled one does not count');
select is(pg_temp.todate('2027-03-04 09:59+05:30', 1), '2/1', 'before 10:00 it is still yesterday''s count');
select is(pg_temp.todate('2027-03-04 10:00+05:30', 1), '3/1', 'from 10:00 today''s');
select is(pg_temp.todate('2027-03-31 12:00+05:30', 2), '30/0', 'an empty calendar: the monthly plan for the days that are over');
select is(pg_temp.todate('2027-03-02 12:00+05:30', 2), '1/0', 'one a day');
select is(pg_temp.todate('2027-03-31 12:00+05:30', 3), null, 'nothing is asked of a paused brand');
select is(pg_temp.todate('2027-03-31 12:00+05:30', 4), null, 'no plan and no calendar: nothing to be behind of');
select pg_temp.run('2027-03-03 12:00+05:30');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), null, 'one post behind is not an alert');
select pg_temp.run('2027-03-04 10:00+05:30');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'open 10 Posts behind plan: 2 behind on Instagram in March | 3 planned for March until yesterday, 1 published.', 'two behind: the account''s owner is told');
select is((select record_type || ' ' || severity || ' ' || link_path || '?' || split_part(link_query, '&alert=', 1) from public.alerts where dedupe_key = 'posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'social_account medium /agency/content?account=' || pg_temp.c(901) || '&day=2027-03-01', 'it opens the calendar of that account and month');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-03'), 'open 09 Posts behind plan: 3 behind on Facebook in March | 3 planned for March until yesterday, 0 published.', 'an account without an owner: the Social Team Lead');
select pg_temp.run('2027-03-04 11:00+05:30');
select is((select count(*)::int from public.alerts where dedupe_key = 'posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 1, 'one episode');
select is(pg_temp.told('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'alert_raised 10', 'the owner was told once');
select pg_temp.run('2027-03-05 11:00+05:30');
select is(pg_temp.told('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'alert_escalated 09, alert_raised 10', 'after a day the Social Team Lead');
select pg_temp.run('2027-03-07 11:00+05:30');
select is(pg_temp.told('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'alert_escalated 03, alert_escalated 09, alert_raised 10', 'after three the Digital Marketing Head');
update public.content_items set status = 'published', published_at = '2027-03-07 15:00+05:30' where id = pg_temp.c(3);
select pg_temp.run('2027-03-08 10:00+05:30');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), '^open 10 Posts behind plan: 2 behind', '4 planned, 2 out: still behind');
update public.content_items set status = 'published', published_at = '2027-03-08 09:00+05:30' where id = pg_temp.c(4);
select pg_temp.run('2027-03-08 10:01+05:30');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), '^auto_resolved', 'a late post counts: back on plan');
select is((select resolution_note from public.alerts where dedupe_key = 'posts_behind_plan:' || pg_temp.c(901) || ':2027-03'), 'Cleared: back on plan, or the month is over for a week.', 'and says so');
-- L-3: the last days of a month are not forgotten when the next one begins.
select pg_temp.run('2027-04-01 10:00+05:30');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-03'), 'open 09 Posts behind plan: 31 behind on Facebook in March | 31 planned for March, 0 published.', 'L-3: on the 1st March is asked for as a whole, its last day too');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-04'), null, 'and April starts from nothing');
select pg_temp.run('2027-04-08 09:59+05:30');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-03'), '^open', 'for a week');
select pg_temp.run('2027-04-08 10:00+05:30');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-03'), '^auto_resolved', 'then the old month is over');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.c(902) || ':2027-04'), '^open .* 7 behind on Facebook in April', 'and April has its own');
-- A post belongs to the month it was planned for.
select pg_temp.post(7, 1, '2027-04-30 18:00+05:30', '2027-05-02 18:00+05:30');
select is(pg_temp.todate('2027-05-04 12:00+05:30', 1, '2027-04-01') || ' ' || coalesce(pg_temp.todate('2027-05-04 12:00+05:30', 1, '2027-05-01'), 'none'), '1/1 none', 'L-3: planned in April and out in May counts for April, and hides nothing of May');
-- M-4: an account that is entered during a month is asked for the days since then.
select is(pg_temp.todate('2027-06-21 09:00+05:30', 5, '2027-06-01'), '0/0', 'M-4: entered on 20 June: nothing is due that day');
select is(pg_temp.todate('2027-06-23 12:00+05:30', 5, '2027-06-01'), '3/0', 'M-4: three days later three of thirty');
select is(pg_temp.todate('2027-07-02 12:00+05:30', 5, '2027-06-01'), '11/0', 'M-4: for the whole of June the 11 days from the 20th');
select is(pg_temp.todate('2027-06-19 12:00+05:30', 5, '2027-05-01'), null, 'M-4: and nothing of the month before');
-- Posts without an account are counted for their brand.
select pg_temp.post(11, null, '2027-05-01 10:00+05:30', null, null, 2);
select pg_temp.post(12, null, '2027-05-02 10:00+05:30', null, null, 2);
select pg_temp.run('2027-05-03 10:00+05:30');
select is(pg_temp.alert('posts_behind_plan:' || pg_temp.b(2) || ':2027-05'), 'open 09 Posts behind plan: 2 behind in May | 2 planned for May until yesterday, 0 published.', 'posts without an account are not lost');
select is((select record_type || ' ' || split_part(link_query, '&', 1) from public.alerts where dedupe_key = 'posts_behind_plan:' || pg_temp.b(2) || ':2027-05'), 'brand brand=' || pg_temp.b(2), 'they open the brand''s calendar');
-- The gap is a setting.
update public.alert_rules set params = '{"gap": 5}' where code = 'posts_behind_plan';
select pg_temp.run('2027-05-03 10:15+05:30');
select matches(pg_temp.alert('posts_behind_plan:' || pg_temp.b(2) || ':2027-05'), '^auto_resolved', 'the gap comes from the rule''s settings');

-- ---- qc_skipped ---------------------------------------------------------------------------------------------
insert into public.content_items (id, brand_id, format, title, caption, planned_publish_at, status, owner_id) values
  (pg_temp.c(21), pg_temp.b(1), 'reel', 'HIDDENTITLE', 'x', '2027-05-10 10:00+05:30', 'in_production', pg_temp.p(10));
select pg_temp.run('2027-05-10 11:00+05:30');
select is(pg_temp.alert('qc_skipped:' || pg_temp.c(21)), null, 'no alert while nothing went out');
update public.content_items set published_at = '2027-05-10 10:30+05:30' where id = pg_temp.c(21);
select pg_temp.run('2027-05-10 11:15+05:30');
select matches(pg_temp.alert('qc_skipped:' || pg_temp.c(21)), '^open 09 Post published without QC \| Live since .* Owner .*\. Check it now and say why QC was skipped\.$', 'live without QC: the Social Team Lead is told');
select is((select record_type || ' ' || severity || ' ' || link_path from public.alerts where dedupe_key = 'qc_skipped:' || pg_temp.c(21)), 'content_item high /agency/content/' || pg_temp.c(21), 'and the alert opens the post');
select pg_temp.run('2027-05-11 11:30+05:30');
select is(pg_temp.told('qc_skipped:' || pg_temp.c(21)), 'alert_escalated 03, alert_raised 09', 'after a day the Digital Marketing Head');
update public.content_items set qc_passed_by = pg_temp.p(9), qc_passed_at = now(), qc_late_reason = 'Fictional', status = 'published' where id = pg_temp.c(21);
select pg_temp.run('2027-05-11 11:45+05:30');
select matches(pg_temp.alert('qc_skipped:' || pg_temp.c(21)), '^auto_resolved', 'QC afterwards clears it');
-- A scheduled row from before the gate.
alter table public.content_items disable trigger guard_content_items;
insert into public.content_items (id, brand_id, format, title, planned_publish_at, status, owner_id) values (pg_temp.c(22), pg_temp.b(1), 'reel', 'HIDDENTITLE', '2027-05-20 10:00+05:30', 'scheduled', pg_temp.p(10));
alter table public.content_items enable trigger guard_content_items;
select pg_temp.run('2027-05-11 12:00+05:30');
select matches(pg_temp.alert('qc_skipped:' || pg_temp.c(22)), '^open 09 Post scheduled without QC \| Owner ', 'a scheduled post from before the gate');
select is((select count(*)::int from public.alerts where rule_code in ('posts_behind_plan', 'qc_skipped') and title || detail ~* 'hidden'), 0, 'no title and no handle in any of them');
-- No lead: nobody is not told.
update public.departments set lead_person_id = null where code = 'social_media';
select is(right(alerts.social_owner(null)::text, 2), '03', 'without a Social Team Lead the Digital Marketing Head gets it');

-- ---- who sees them ------------------------------------------------------------------------------------------
create function pg_temp.sees(p int, k text) returns int language plpgsql as $$
declare
  r int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- Behind, back on plan, behind again: more than one episode of one key.
  select least(count(*), 1) into r from public.alerts where dedupe_key = k;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
select is((select string_agg(pg_temp.sees(n, 'qc_skipped:' || pg_temp.c(21))::text, ' ' order by n) from generate_series(1, 14) n), '1 1 1 0 1 0 0 1 1 1 0 0 0 0', 'qc_skipped: the readers of the post');
select is((select string_agg(pg_temp.sees(n, 'posts_behind_plan:' || pg_temp.c(901) || ':2027-03')::text, ' ' order by n) from generate_series(1, 14) n), '1 1 1 0 1 0 0 1 1 1 0 0 0 0', 'posts_behind_plan: the readers of the account');
select * from finish();
rollback;
