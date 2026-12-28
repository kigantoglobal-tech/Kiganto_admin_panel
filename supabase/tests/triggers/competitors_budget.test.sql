-- P3-T10: competitors, weekly counts, the Monday job, recommendations and budget plans
-- (20261226030000_31_competitors_budget). Fictional rows, in a rolled-back transaction.
-- People (seed): 01 founder, 02 business_head, 03 digital_marketing_head, 04 operations_head, 05 sales_head,
-- 06 sales_exec, 07 sales_ops, 08 account_manager (of b1 to b6), 09 team_lead, 10 employee, 11 hr, 12 talent,
-- 13 finance, 14 portal_admin. Added here: 16 another Account Manager.
-- Reach (rls/19_insight): brand b6 is written by 2, 3, 8 and 9 and read by 10 too; b1 not by 3.
begin;
select plan(210);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$
  select ('31000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.role_of(n int) returns text language sql stable as $$
  select role::text from public.people where id = pg_temp.p(n);
$$;
-- One statement as that person: 'done <rows>', or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
  k bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics k = row_count;
    res := 'done ' || k;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same, undone afterwards.
create function pg_temp.try(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  begin
    res := pg_temp.act(n, q);
    raise exception using errcode = 'P0T10';
  exception when sqlstate 'P0T10' then null;
  end;
  return res;
end $$;

insert into public.people (id, work_email, full_name, role, unit_id, employment_status, auth_user_id)
select pg_temp.p(16), 't310.am@kigantoglobal.test', 'T310 Other AM', 'account_manager', u.id, 'active', pg_temp.p(16)
from public.business_units u where u.code = 'management';

-- ================================================================ competitors
insert into public.competitors (id, brand_id, name) values
  (pg_temp.x(1), pg_temp.b(6), 'T310 Rival'), (pg_temp.x(2), pg_temp.b(1), 'T310 Snacks');

select is(split_part(pg_temp.try(n, format('select public.set_competitor_archived(%L, true)', pg_temp.x(1))), ':', 1),
          case when n in (1, 2, 3, 8, 9) then 'done 1' else '42501' end, 'archive a competitor of b6 as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.try(16, format('select public.set_competitor_archived(%L, true)', pg_temp.x(1))),
  '42501: You cannot change this competitor', 'nor another Account Manager');
select is(pg_temp.try(2, format('select public.set_competitor_archived(%L, true)', pg_temp.x(99))),
  '42501: You cannot change this competitor', 'a competitor that does not exist gets the same answer');
select is(pg_temp.try(2, format('select public.set_competitor_archived(%L, null)', pg_temp.x(1))),
  '22023: Say whether to archive the competitor or bring it back', 'yes or no has to be given');

create function pg_temp.add_competitor(p_name text, p_meta text default null, p_google text default null) returns text language sql as $$
  select format('insert into public.competitors (brand_id, name, meta_page_id, google_advertiser_id) values (%L, %L, %L, %L)',
                pg_temp.b(6), p_name, p_meta, p_google);
$$;
select is(pg_temp.try(8, pg_temp.add_competitor('T310 New', '123456789012345', 'AR01234567890123456789')), 'done 1', 'a competitor with both ids');
select matches(pg_temp.try(8, pg_temp.add_competitor(E' ​ ')), '^23514: .*competitors_name_given', 'a name nobody can read is no name');
select matches(pg_temp.try(8, pg_temp.add_competitor('T310 New', 'facebook.com/rival')), '^23514: .*competitors_meta_page_id_form', 'the Meta page id is a number');
select matches(pg_temp.try(8, pg_temp.add_competitor('T310 New', null, '0123456789')), '^23514: .*competitors_google_advertiser_id_form', 'the Google id starts with AR');
select matches(pg_temp.try(8, pg_temp.add_competitor('T310 Rival')), '^23505: .*competitors_name_once', 'a brand has each competitor once');
select matches(pg_temp.try(8, pg_temp.add_competitor(x)), '^23505: .*competitors_name_once', 'also written as ' || to_json(x)::text)
from unnest(array['t310 RIVAL', ' T310  Rival ', E'T310\u00a0Ri\u200bval']) x;
select is(pg_temp.try(8, format('insert into public.competitors (brand_id, name) values (%L, ''t310 rival'')', pg_temp.b(1))), 'done 1', 'another brand can have it too');

-- ================================================================ this week's counts
create function pg_temp.save(c int, meta int, google int, seen timestamptz default null, formats text[] default null,
                             posts numeric default null, different text default null,
                             week date default private.this_monday()) returns text language sql as $$
  select format('select public.save_competitor_snapshot(%L, %L, %L, %L, null, %L, %L, %L, %L)',
                pg_temp.x(c), meta, google, formats, posts, different, week, seen);
$$;
select is(split_part(pg_temp.try(n, pg_temp.save(1, 4, 2)), ':', 1),
          case when n in (1, 2, 3, 8, 9, 10) then 'done 1' else '42501' end, 'count a competitor of b6 as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(split_part(pg_temp.try(3, pg_temp.save(2, 4, 2)), ':', 1), '42501', 'the Digital Marketing Head not on a brand they cannot open');
select is(pg_temp.try(10, pg_temp.save(1, null, null, null, '{}', null, '  ')), '22023: Fill in at least one count or note', 'nothing filled in is not a count');
select matches(pg_temp.try(10, pg_temp.save(1, -1, null)), '^23514: .*competitor_snapshots_counts', 'no negative count');
select matches(pg_temp.try(10, pg_temp.save(1, 1, null, null, null, 'NaN')), '^23514: .*competitor_snapshots_counts', 'nor one that is not a number');

select is(pg_temp.try(10, pg_temp.save(1, 4, 2, week => private.this_monday() + d)),
  '22023: A new week has started since this page was opened', 'counts for another week (' || coalesce(d || ' days off', 'none named') || ') are not filed under this one')
from unnest('{-7,7,1,null}'::int[]) d;

-- The Monday job: one empty row each, never a zero (G-10).
insert into public.competitors (id, brand_id, name, archived_at) values (pg_temp.x(3), pg_temp.b(1), 'T310 Archived', now());
insert into public.brands (id, slug, name, account_manager_id, status) values
  (pg_temp.x(90), 't310-left', 'T310 Left', pg_temp.p(8), 'churned');
insert into public.competitors (id, brand_id, name) values (pg_temp.x(4), pg_temp.x(90), 'T310 Of a brand that left');
select is(private.open_competitor_snapshots(), 2, 'the job opens a row for each competitor');
select results_eq(
  $$select s.competitor_id, s.captured_on,
           num_nonnulls(s.active_ads_meta, s.active_ads_google, s.main_formats, s.channels, s.posts_per_week, s.differentiators), s.created_by
    from public.competitor_snapshots s order by 1$$,
  $$values (pg_temp.x(1), date_trunc('week', now() at time zone 'Asia/Kolkata')::date, 0, null::uuid),
           (pg_temp.x(2), date_trunc('week', now() at time zone 'Asia/Kolkata')::date, 0, null::uuid)$$,
  'dated on the Monday of this week in India, with nothing counted; none for an archived competitor or a brand that has left');
select is(private.open_competitor_snapshots(), 0, 'run again it adds nothing');

select is(pg_temp.act(10, pg_temp.save(1, 0, null, null, '{Reels,Static}', 4.5, ' Daily reels ')), 'done 1',
  'the empty row does not make an open form old: it is filled in');
select results_eq(
  $$select active_ads_meta, active_ads_google, main_formats, channels, posts_per_week, differentiators, updated_by
    from public.competitor_snapshots where competitor_id = pg_temp.x(1)$$,
  $$values (0, null::int, '{Reels,Static}'::text[], null::text[], 4.5, 'Daily reels', pg_temp.p(10))$$,
  'none is 0, not counted stays empty');
select is(private.open_competitor_snapshots(), 0, 'the job leaves a counted week alone');
select is((select active_ads_meta from public.competitor_snapshots where competitor_id = pg_temp.x(1)), 0, 'with its count');
select is(pg_temp.try(9, pg_temp.save(1, 7, 7)), '22023: These counts were changed after this page was opened',
  'counts the person was not shown are not overwritten');
update public.competitor_snapshots set updated_at = now() - interval '1 hour' where competitor_id = pg_temp.x(1);
select is(pg_temp.try(9, pg_temp.save(1, 7, 7, now())), '22023: These counts were changed after this page was opened', 'nor another version');
select is(pg_temp.act(9, pg_temp.save(1, 7, 7, now() - interval '1 hour')), 'done 1', 'over the counts that were shown it is saved');
select is((select updated_at from public.competitor_snapshots where competitor_id = pg_temp.x(1)), now(), 'with a new version');
select is((select count(*)::int from public.competitor_snapshots where competitor_id = pg_temp.x(1)), 1, 'in the same row');

select matches(pg_temp.try(n, format('update public.competitor_snapshots set active_ads_meta = 9 where competitor_id = %L', pg_temp.x(1))),
  '^42501: competitor_snapshots', 'a count is changed only through the function, by ' || pg_temp.role_of(n))
from unnest('{2,3,8,9,10}'::int[]) n;
select is(pg_temp.act(8, 'insert into public.competitor_snapshots (competitor_id, captured_on) select id, ''2020-01-01'' from public.competitors where name = ''T310 Snacks'' on conflict do nothing'),
  'done 0', 'a row added by hand is this week''s, whatever date was given');
insert into public.competitor_snapshots (competitor_id, captured_on) values (pg_temp.x(2), '2026-01-08');
select is((select min(captured_on) from public.competitor_snapshots where competitor_id = pg_temp.x(2)), '2026-01-05'::date,
  'every other writer''s date becomes its Monday');
select throws_ok($$insert into public.competitor_snapshots (competitor_id, captured_on) values (pg_temp.x(2), '2026-01-11')$$, '23505', null,
  'one row per week');
-- Review L-1: a past week stays with its competitor.
insert into public.competitors (id, brand_id, name) values (pg_temp.x(5), pg_temp.b(1), 'T310 Second');
select is(pg_temp.try(n, format('update public.competitor_snapshots set competitor_id = %L where competitor_id = %L and captured_on = ''2026-01-05''', pg_temp.x(5), pg_temp.x(2))),
  '42501: A snapshot stays with its competitor', 'a past week is not moved to another competitor by ' || pg_temp.role_of(n))
from unnest('{2,8,9,10}'::int[]) n;
select is(pg_temp.try(10, format('update public.competitor_snapshots set differentiators = ''Late note'' where competitor_id = %L and captured_on = ''2026-01-05''', pg_temp.x(2))),
  'done 1', 'a note on it is still possible');
-- Review L-2: an empty list, an empty item or a blank note is nothing filled in.
select is(pg_temp.act(10, format('update public.competitor_snapshots set main_formats = ''{}'', channels = array[null]::text[], differentiators = '' '' where competitor_id = %L and captured_on = private.this_monday()', pg_temp.x(2))),
  'done 1', 'empty lists written by hand');
select is((select num_nonnulls(main_formats, channels, differentiators) from public.competitor_snapshots
           where competitor_id = pg_temp.x(2) and captured_on = private.this_monday()), 0, 'are stored as nothing');
select is(pg_temp.try(10, pg_temp.save(2, 3, 3)), 'done 1', 'and do not block the week''s form');

-- Archive and bring back.
select is(pg_temp.act(9, format('select public.set_competitor_archived(%L, true)', pg_temp.x(1))), 'done 1', 'the Team Lead archives a competitor');
select results_eq($$select archived_at, archived_by from public.competitors where id = pg_temp.x(1)$$, $$values (now(), pg_temp.p(9))$$, 'with who and when');
select is((select count(*)::int from public.competitor_snapshots where competitor_id = pg_temp.x(1)), 1, 'its counts stay');
select is(pg_temp.try(8, pg_temp.save(1, 1, 1, now())), '22023: This is archived. Bring it back before you change it', 'it is not counted any more');
select is(pg_temp.try(8, format('insert into public.competitor_snapshots (competitor_id, captured_on) values (%L, current_date)', pg_temp.x(1))),
  '22023: This is archived. Bring it back before you change it', 'nor by hand');
select is(pg_temp.try(10, format('update public.competitor_snapshots set differentiators = ''x'' where competitor_id = %L', pg_temp.x(1))),
  '22023: This is archived. Bring it back before you change it', 'nor its notes changed');
select is(pg_temp.try(8, format('update public.competitors set name = ''x'' where id = %L', pg_temp.x(1))),
  '22023: This is archived. Bring it back before you change it', 'nor edited');
select matches(pg_temp.try(8, format('update public.competitors set archived_at = null, archived_by = null where id = %L', pg_temp.x(1))),
  '^42501: Archive and bring back with', 'nor brought back by writing the columns');
select matches(pg_temp.try(8, format('update public.competitors set archived_at = now() where id = %L', pg_temp.x(2))),
  '^42501: Archive and bring back with', 'nor archived that way');
select is(pg_temp.try(8, format('insert into public.competitors (brand_id, name, archived_at) values (%L, ''T310 Old'', now())', pg_temp.b(6))),
  '42501: A new record cannot be archived already', 'nor added as archived');
select is(pg_temp.act(8, pg_temp.add_competitor('T310 Rival')), 'done 1', 'its name can be used again');
select matches(pg_temp.try(8, format('select public.set_competitor_archived(%L, false)', pg_temp.x(1))), '^23505: .*competitors_name_once',
  'and then it does not come back beside it');
select is(pg_temp.act(8, 'update public.competitors set name = ''T310 Rival 2'' where archived_at is null and name = ''T310 Rival'''), 'done 1',
  'until the other has another name');
select is(pg_temp.act(8, format('select public.set_competitor_archived(%L, false)', pg_temp.x(1))), 'done 1', 'it is brought back');
select results_eq($$select archived_at, archived_by from public.competitors where id = pg_temp.x(1)$$, $$values (null::timestamptz, null::uuid)$$, 'as it was');

-- ================================================================ the job's schedule, and who may call what
select throws_ok($$select private.schedule_competitor_job()$$, '55000', null, 'the job is not scheduled outside staging and production');
select is(private.schedule_competitor_job(true), 0, 'a migration only says so');
select set_config('app.environment', 'staging', true);
select is(private.schedule_competitor_job(), 1, 'staging: scheduled');
select is(private.schedule_competitor_job(), 1, 'and again');
select results_eq($$select schedule::text, command::text from cron.job where jobname = 'kiganto-competitor-snapshots'$$,
  $$values ('30 0 * * 1', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.open_competitor_snapshots()')$$, 'once, Monday 00:30 UTC (06:00 IST)');
select set_config('app.environment', '', true);
select is(
  array(select f || ' ' || r from unnest(array['private.open_competitor_snapshots()', 'private.schedule_competitor_job(boolean)',
          'public.set_competitor_archived(uuid, boolean)', 'public.approve_budget_plan(uuid, timestamptz)', 'public.can_approve_budget_plan(uuid)',
          'public.save_competitor_snapshot(uuid, int, int, text[], text[], numeric, text, date, timestamptz)']) f,
        unnest(array['anon', 'authenticated']) r where has_function_privilege(r, f, 'EXECUTE') order by 1),
  array['public.approve_budget_plan(uuid, timestamptz) authenticated', 'public.can_approve_budget_plan(uuid) authenticated',
        'public.save_competitor_snapshot(uuid, int, int, text[], text[], numeric, text, date, timestamptz) authenticated',
        'public.set_competitor_archived(uuid, boolean) authenticated'],
  'the job is the owner''s; signed-in people call the four functions of the page');

-- ================================================================ recommendations
create function pg_temp.add_recommendation(p_text text, p_source text default 'competitor', p_status text default 'open') returns text language sql as $$
  select format('insert into public.recommendations (brand_id, text, source, status) values (%L, %L, %L, %L)', pg_temp.b(6), p_text, p_source, p_status);
$$;
select is(split_part(pg_temp.try(n, pg_temp.add_recommendation('Two statics fewer, two reels more')), ':', 1),
          case when n in (1, 2, 3, 8, 9) then 'done 1' else '42501' end, 'add a recommendation on b6 as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.try(8, pg_temp.add_recommendation('x', null, s)), 'done 1', 'a recommendation can be ' || s)
from unnest('{open,accepted,done,rejected}'::text[]) s;
select matches(pg_temp.try(8, pg_temp.add_recommendation('x', 'competitor', 'closed')), '^23514: .*recommendations_status_known', 'and nothing else');
select matches(pg_temp.try(8, pg_temp.add_recommendation('x', 'competitor', null)), '^23514: .*recommendations_status_known', 'nor without a status');
select matches(pg_temp.try(8, pg_temp.add_recommendation('x', 'rumour')), '^23514: .*recommendations_source_known', 'its source is one of the four');
select matches(pg_temp.try(8, pg_temp.add_recommendation('  ')), '^23514: .*recommendations_text_given', 'it says something');

-- ================================================================ budget plans: the split
create function pg_temp.s(channel text, share numeric, reason text default 'Because') returns jsonb language sql immutable as $$
  select jsonb_build_object('channel', channel, 'share_pct', share, 'reason', reason);
$$;
create function pg_temp.add_plan(splits jsonb, total bigint default 10000000, m date default '2031-01-01', brand int default 6) returns text language sql as $$
  select format('insert into public.budget_plans (brand_id, month, total, splits) values (%L, %L, %L, %L)', pg_temp.b(brand), m, total, splits);
$$;
create function pg_temp.two() returns jsonb language sql immutable as $$
  select jsonb_build_array(pg_temp.s('Meta', 70, 'Most sales come from here'), pg_temp.s('Google', 30, 'Search demand'));
$$;
select is(split_part(pg_temp.try(n, pg_temp.add_plan(pg_temp.two())), ':', 1),
          case when n in (1, 2, 3, 8, 9) then 'done 1' else '42501' end, 'draft a plan for b6 as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.try(8, pg_temp.add_plan(x.splits, x.total)), '22023: ' || x.message, 'refused: ' || x.what)
from (values
  (jsonb_build_array(pg_temp.s('Meta', 70), pg_temp.s('Google', 29.99)), 100::bigint, 'The shares add up to 99.99%. Make them 100%', 'shares below 100%'),
  (jsonb_build_array(pg_temp.s('Meta', 70), pg_temp.s('Google', 30.01)), 100, 'The shares add up to 100.01%. Make them 100%', 'shares above 100%'),
  (jsonb_build_array(pg_temp.s('Meta', 100), pg_temp.s('Google', 0)), 100, 'Give every channel a share above 0%, with at most two decimals', 'a share of 0%'),
  (jsonb_build_array(pg_temp.s('Meta', 110), pg_temp.s('Google', -10)), 100, 'Give every channel a share above 0%, with at most two decimals', 'a share below 0%'),
  (jsonb_build_array(pg_temp.s('Meta', 33.333), pg_temp.s('Google', 66.667)), 100, 'Give every channel a share above 0%, with at most two decimals', 'three decimals'),
  ('[{"channel": "Meta", "share_pct": "100", "reason": "x"}]', 100, 'Give every channel a share above 0%, with at most two decimals', 'a share that is text'),
  ('[{"channel": "Meta", "reason": "x"}]', 100, 'Give every channel a share above 0%, with at most two decimals', 'no share'),
  (jsonb_build_array(pg_temp.s('Meta', 70), pg_temp.s('Google', 30, E' ​ ')), 100, 'Give a reason for every share, in at most 1000 characters', 'a share without a visible reason'),
  (jsonb_build_array(pg_temp.s('Meta', 70), pg_temp.s('  ', 30)), 100, 'Name every channel, in at most 100 characters', 'a share without a channel'),
  (jsonb_build_array(pg_temp.s('Meta', 70), pg_temp.s(' meta', 30)), 100, 'Each channel is in the plan once', 'a channel twice'),
  ('{"meta": 70, "google": 30}', 100, 'Add at least one channel', 'not a list'),
  ('["Meta"]', 100, 'Name every channel, in at most 100 characters', 'a list of words'),
  ('[]', 100, 'Add at least one channel', 'no channel'),
  (pg_temp.two(), 0, 'Enter the budget for the month', 'no money'),
  (pg_temp.two(), -5, 'Enter the budget for the month', 'less than no money'),
  (pg_temp.two(), 10000000000001, 'The budget is too large', 'more than any plan')) x(splits, total, message, what);

select is(private.budget_splits(x.total, x.splits), x.want::jsonb, x.what)
from (values
  (10000000::bigint, pg_temp.two(), '[{"channel": "Meta", "share_pct": 70, "amount_paise": 7000000, "reason": "Most sales come from here"}, {"channel": "Google", "share_pct": 30, "amount_paise": 3000000, "reason": "Search demand"}]', 'one lakh rupees, 70 and 30'),
  (100, jsonb_build_array(pg_temp.s('A', 33.33), pg_temp.s('B', 33.33), pg_temp.s('C', 33.34)), '[{"channel": "A", "share_pct": 33.33, "amount_paise": 33, "reason": "Because"}, {"channel": "B", "share_pct": 33.33, "amount_paise": 33, "reason": "Because"}, {"channel": "C", "share_pct": 33.34, "amount_paise": 34, "reason": "Because"}]', 'the paisa left over goes to the largest remainder'),
  (101, jsonb_build_array(pg_temp.s('A', 50), pg_temp.s('B', 50)), '[{"channel": "A", "share_pct": 50, "amount_paise": 51, "reason": "Because"}, {"channel": "B", "share_pct": 50, "amount_paise": 50, "reason": "Because"}]', 'and to the first of two equal ones'),
  (5, '[{"channel": " A ", "share_pct": 100.00, "reason": " x ", "amount_paise": 999, "more": 1}]', '[{"channel": "A", "share_pct": 100, "amount_paise": 5, "reason": "x"}]', 'an amount that was sent is not believed, and nothing else is kept')) x(total, splits, want, what);
select is((select sum((e ->> 'amount_paise')::bigint)::text
           from jsonb_array_elements(private.budget_splits(9999999999999,
             (select jsonb_agg(pg_temp.s('C' || i, case when i = 7 then 14.32 else 14.28 end)) from generate_series(1, 7) i))) e),
  '9999999999999', 'seven channels of a very large budget still add up to the paisa');

-- ================================================================ drafts and approval
select is(pg_temp.act(9, pg_temp.add_plan(pg_temp.two(), 10000000, '2031-01-17')), 'done 1', 'the Team Lead drafts a plan');
select results_eq($$select month, status, approved_by, approved_at from public.budget_plans where brand_id = pg_temp.b(6)$$,
  $$values ('2031-01-01'::date, 'draft', null::uuid, null::timestamptz)$$, 'for the whole month, as a draft');
select matches(pg_temp.try(8, pg_temp.add_plan(pg_temp.two(), 1, '2031-01-31')), '^23505: ', 'a month has one plan');
update public.budget_plans set id = pg_temp.x(50), updated_at = now() - interval '2 hours' where brand_id = pg_temp.b(6);

create function pg_temp.approve(seen timestamptz) returns text language sql as $$
  select format('select public.approve_budget_plan(%L, %L)', pg_temp.x(50), seen);
$$;
create function pg_temp.approval() returns text language sql as $$
  select concat_ws(' ', status, approved_by, approved_at is not null) from public.budget_plans where id = pg_temp.x(50);
$$;
select is(split_part(pg_temp.try(n, pg_temp.approve(now() - interval '2 hours')), ':', 1),
          case when n in (1, 2, 3, 8) then 'done 1' else '42501' end, 'approve a plan of b6 as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(split_part(pg_temp.try(16, pg_temp.approve(now() - interval '2 hours')), ':', 1), '42501', 'nor another Account Manager');
select matches(pg_temp.try(n, format('update public.budget_plans set %s where id = %L', x, pg_temp.x(50))), '^42501: ',
  pg_temp.role_of(n) || ' cannot write the approval by hand: ' || x)
from unnest('{2,3,8,9}'::int[]) n,
     unnest(array['status = ''approved''', 'approved_by = public.current_person_id()', 'approved_at = now()',
                  'status = ''approved'', approved_by = public.current_person_id(), approved_at = now()']) x;
select is(pg_temp.try(8, format('insert into public.budget_plans (brand_id, month, total, splits, status, approved_by, approved_at) values (%L, ''2031-02-01'', 1, %L, ''approved'', public.current_person_id(), now())', pg_temp.b(6), pg_temp.two())),
  '42501: A budget plan is a draft until approve_budget_plan() approves it', 'nor add an approved plan');
select throws_ok($$update public.budget_plans set status = 'approved' where id = pg_temp.x(50)$$, '23514', null, 'every writer: an approval has who and when');

select is(pg_temp.act(3, pg_temp.approve(now())), '22023: The plan was changed after this page was opened', 'a version the approver did not see is not approved');
select is(pg_temp.act(3, pg_temp.approve(null)), '22023: The plan was changed after this page was opened', 'nor one they do not name');
select is(pg_temp.approval(), 'draft f', 'it is still a draft');
select is(pg_temp.act(3, pg_temp.approve(now() - interval '2 hours')), 'done 1', 'the Digital Marketing Head approves what they saw');
select is(pg_temp.approval(), 'approved ' || pg_temp.p(3) || ' t', 'with who and when');
select is(pg_temp.act(8, pg_temp.approve(now())), '22023: This plan is already approved', 'once');
select is(pg_temp.act(9, format('update public.budget_plans set total = total, splits = %L where id = %L', pg_temp.two(), pg_temp.x(50))), 'done 1', 'saving the same plan again');
select is(pg_temp.approval(), 'approved ' || pg_temp.p(3) || ' t', 'keeps the approval');
select matches(pg_temp.try(9, format('update public.budget_plans set status = ''draft'', approved_by = null, approved_at = null where id = %L', pg_temp.x(50))),
  '^42501: ', 'the approval is not taken back by hand');

-- Every change of the plan needs a new approval. Each one is tried on the approved plan and undone (0: the owner).
create function pg_temp.after(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  begin
    if n = 0 then
      execute q;
    else
      perform pg_temp.act(n, q);
    end if;
    res := pg_temp.approval();
    raise exception using errcode = 'P0T10';
  exception when sqlstate 'P0T10' then null;
  end;
  return res;
end $$;
select is(pg_temp.after(n, format('update public.budget_plans set %s where id = %L', x, pg_temp.x(50))), 'draft f',
  'a new approval is needed after the ' || split_part(x, ' ', 1) || ' changed, by ' || case n when 0 then 'the system' else pg_temp.role_of(n) end)
from unnest('{0,8}'::int[]) n,
     unnest(array['total = total + 1', 'month = ''2031-03-01''', format('brand_id = %L', pg_temp.b(1)),
                  format('splits = %L', jsonb_build_array(pg_temp.s('Meta', 70, 'Another reason'), pg_temp.s('Google', 30, 'Search demand')))]) x;
select is(pg_temp.act(8, format('update public.budget_plans set total = 200 where id = %L', pg_temp.x(50))), 'done 1', 'the Account Manager changes the approved plan');
select is(pg_temp.approval(), 'draft f', 'it is a draft again');
select is((select jsonb_path_query_array(splits, '$[*].amount_paise') from public.budget_plans where id = pg_temp.x(50)), '[140, 60]'::jsonb, 'with the amounts of the new total');

select * from finish();
rollback;
