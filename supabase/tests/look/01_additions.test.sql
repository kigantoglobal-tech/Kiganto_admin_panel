-- P5 A1 (20261228060000_51_page_data): the pitch log, the ad a handoff asks Studio to replace, planned and delivered per team,
-- and how far the deals came. Who may do and see what, and that the numbers are those of the pages that were there before.
-- Fictional rows only, rolled back.
begin;
select plan(52);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users as
select n::int, w as who, ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid as id
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n);
create function pg_temp.id(w text) returns uuid language sql stable as $$ select id from pg_temp.users where who = w $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('a1a10000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.sv(c text) returns uuid language sql stable as $$ select id from public.services where code = c $$;
-- What a write does as that person: rows, or the refusal.
create function pg_temp.act(w text, q text, p_undo boolean default false) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(w), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
    if p_undo then raise exception using errcode = 'XT003'; end if;
  exception when sqlstate 'XT003' then null; when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(w text, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(w), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.writes(q text) returns text language sql volatile as $$
  select string_agg(u.who || ' ' || pg_temp.act(u.who, q, true), ', ' order by u.n) from pg_temp.users u $$;
create function pg_temp.reads(q text) returns text language sql volatile as $$
  select string_agg(u.who || ' ' || coalesce(pg_temp.val(u.who, q), '-'), ', ' order by u.n) from pg_temp.users u $$;

-- Brand 2 is not of an Account Manager; the seed's Account Manager (am) has the others.
set local session_replication_role = replica;
update public.brands set account_manager_id = pg_temp.id('founder') where id = pg_temp.b(2);
delete from public.brand_members where brand_id = pg_temp.b(2) and person_id = pg_temp.id('am');
set local session_replication_role = origin;

-- ---- A. The pitch log ----------------------------------------------------------------------------------
create function pg_temp.pitch(p_id int, p_brand int, p_dep text, p_service text default null, p_by text default 'me', p_more text default '') returns text language sql stable as $$
  select format('insert into public.service_pitches (id, brand_id, department_id, service_id, pitched_by, pitched_on%s) values (%L, %L, %L, %L, %s, private.today()%s)',
    case when p_more <> '' then ', ' || split_part(p_more, '=', 1) else '' end, pg_temp.x(p_id), pg_temp.b(p_brand), pg_temp.d(p_dep), pg_temp.sv(p_service),
    case when p_by = 'me' then 'public.current_person_id()' else quote_literal(pg_temp.id(p_by)) end, case when p_more <> '' then ', ' || split_part(p_more, '=', 2) else '' end) $$;
select is(pg_temp.writes(pg_temp.pitch(1, 1, 'seo')),
  'founder 1, bh 1, dmh 42501, oh 42501, hos 1, exec 42501, ops 42501, am 1, tl 42501, emp 42501, hr 42501, talent 42501, fin 42501, admin 42501',
  'a pitch is logged by the Founder, the Business Head, the Head of Sales and the brand''s Account Manager, and by nobody else');
select is(pg_temp.act('am', pg_temp.pitch(1, 2, 'seo')), '42501', 'an Account Manager logs none on a brand of somebody else');
select is(pg_temp.act('hos', pg_temp.pitch(1, 1, 'seo', null, 'am')) || ' ' || pg_temp.act('founder', pg_temp.pitch(1, 1, 'seo', null, 'am')), '42501 42501', 'nor anybody in the name of another');
select is(pg_temp.act('am', pg_temp.pitch(1, 1, 'seo')) || pg_temp.act('hos', pg_temp.pitch(2, 2, 'studio', 'photography')), '11', 'two pitches: a team''s work in general, and one service');
select is(pg_temp.reads('select count(*) from public.service_pitches'),
  'founder 2, bh 2, dmh 0, oh 0, hos 2, exec 0, ops 0, am 1, tl 0, emp 0, hr 0, talent 0, fin 2, admin 0', 'read by who reads the fees of the brand');
select is(pg_temp.reads('select count(*) from public.service_pitches'),
  (select string_agg(u.who || ' ' || pg_temp.val(u.who, format('select public.can_see_brand_fees(%L)::int + public.can_see_brand_fees(%L)::int', pg_temp.b(1), pg_temp.b(2))), ', ' order by u.n) from users u),
  'which is the rule of can_see_brand_fees, brand by brand');
select is(pg_temp.act('hos', pg_temp.pitch(3, 1, 'seo')), '23505', 'one open pitch of a team to a brand at a time');
select is(pg_temp.act('founder', pg_temp.pitch(3, 2, 'studio', 'photography')), '23505', 'and one of a service');
select is(pg_temp.act('hos', pg_temp.pitch(3, 1, 'studio', 'seo_ai_search'), true) || ' ' || pg_temp.act('hos', pg_temp.pitch(3, 1, 'hr'), true), '22023 22023', 'the service is one of that team, and the team sells something');
select is(pg_temp.act('am', pg_temp.pitch(3, 3, 'seo', null, 'me', 'outcome=''accepted'''), true) || ' ' || pg_temp.act('am', pg_temp.pitch(3, 3, 'seo', null, 'me', 'outcome_at=now()'), true), '42501 42501', 'a new pitch waits for its answer');
select is(pg_temp.act('am', format('insert into public.service_pitches (brand_id, department_id, pitched_by, pitched_on) values (%L, %L, public.current_person_id(), private.today() + 1)', pg_temp.b(3), pg_temp.d('seo')), true), '22023', 'and is not made tomorrow');
-- Added on 10 March 2026; brand 1 is a client since 1 February 2026, brand 2 since later than it was added.
set local session_replication_role = replica;
update public.brands set created_at = '2026-03-10 10:00+05:30', client_since = case id when pg_temp.b(1) then date '2026-02-01' when pg_temp.b(2) then date '2026-04-01' end where id in (pg_temp.b(1), pg_temp.b(2));
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.x(90), 'l51-own', 'L51 Our own', 'internal', 'active', pg_temp.id('am'));
set local session_replication_role = origin;
create function pg_temp.pitch_on(p_brand uuid, p_day date) returns text language sql as $$
  select pg_temp.act('hos', format('insert into public.service_pitches (brand_id, department_id, pitched_by, pitched_on) values (%L, %L, public.current_person_id(), %L)', p_brand, pg_temp.d('influencer'), p_day), true) $$;
select is(array[pg_temp.pitch_on(pg_temp.b(1), '2026-02-01'), pg_temp.pitch_on(pg_temp.b(1), '2026-01-31'), pg_temp.pitch_on(pg_temp.b(1), '1900-01-01')], '{1,22023,22023}'::text[], 'nor before the brand''s first contract');
select is(array[pg_temp.pitch_on(pg_temp.b(2), '2026-03-10'), pg_temp.pitch_on(pg_temp.b(2), '2026-03-09')], '{1,22023}'::text[], 'nor before it was added here, when that came first');
select is(pg_temp.pitch_on(pg_temp.x(90), private.today()), '22023', 'nor to a brand of our own');
select is(pg_temp.writes(format('update public.service_pitches set outcome = ''accepted'' where id = %L', pg_temp.x(1))),
  'founder 1, bh 1, dmh 0, oh 0, hos 0, exec 0, ops 0, am 1, tl 0, emp 0, hr 0, talent 0, fin 0, admin 0', 'changed by who logged it, the Founder and the Business Head; not by the Head of Sales');
select is(pg_temp.act('bh', format('update public.service_pitches set outcome = ''declined'', note = ''Next quarter'' where id = %L', pg_temp.x(1))), '1', 'the Business Head sets the outcome');
select is((select outcome || ' ' || (outcome_by = pg_temp.id('bh')) || ' ' || (outcome_at = now()) || ' ' || (pitched_by = pg_temp.id('am')) from public.service_pitches where id = pg_temp.x(1)), 'declined true true true', 'the database writes who and when');
select is(pg_temp.act('am', pg_temp.pitch(3, 1, 'seo')), '1', 'after an answer it can be pitched again');
select is(pg_temp.act('am', format('update public.service_pitches set outcome = ''waiting'' where id = %L', pg_temp.x(1)), true), '23505', 'and the old one does not open beside the new one');
select is((select string_agg(pg_temp.act('founder', format('update public.service_pitches set %s where id = %L', c, pg_temp.x(3)), true), ' ' order by n)
           from unnest(array['brand_id = ''' || pg_temp.b(3) || '''', 'department_id = ''' || pg_temp.d('studio') || '''', 'service_id = ''' || pg_temp.sv('seo_ai_search') || '''',
                             'pitched_by = ''' || pg_temp.id('founder') || '''', 'outcome_by = ''' || pg_temp.id('am') || '''', 'outcome_at = now()', 'pitched_on = private.today() + 1', 'note = ''x''']) with ordinality u(c, n)),
  '42501 42501 42501 42501 42501 42501 22023 1', 'what was pitched, to whom and by whom stays; the note can be corrected');
select is(pg_temp.act('am', format('update public.service_pitches set outcome = ''cancelled'' where id = %L', pg_temp.x(3))) || ' '
  || pg_temp.act('am', format('update public.service_pitches set outcome = ''waiting'' where id = %L', pg_temp.x(3))) || ' ' || pg_temp.act('founder', format('update public.service_pitches set note = ''x'' where id = %L', pg_temp.x(3))),
  '1 42501 42501', 'logged by mistake: cancelled, and closed then');
select is(pg_temp.act('founder', 'delete from public.service_pitches'), '42501', 'nobody deletes one');
select is((select count(*)::int from public.service_pitches), 3, 'all three are still there');
set local session_replication_role = replica;
update public.brands set account_manager_id = pg_temp.id('founder') where id = pg_temp.b(1);
set local session_replication_role = origin;
select is(pg_temp.act('am', format('update public.service_pitches set note = ''x'' where id = %L', pg_temp.x(1)), true) || pg_temp.val('am', 'select count(*) from public.service_pitches'), '00', 'who gave the brand away no longer reads or changes what they logged');
set local session_replication_role = replica;
update public.brands set account_manager_id = pg_temp.id('am') where id = pg_temp.b(1);
set local session_replication_role = origin;
select is((select count(*)::int from public.audit_log where table_name = 'service_pitches' and record_id = pg_temp.x(1)), 2, 'and the audit log has each change');

-- ---- B. The ad to replace ------------------------------------------------------------------------------
set local session_replication_role = replica;
insert into public.ad_accounts (id, brand_id, platform, external_id, name)
values (pg_temp.x(11), pg_temp.b(1), 'meta', '511', 'A1'), (pg_temp.x(12), pg_temp.b(2), 'google', '512', 'A2'), (pg_temp.x(13), pg_temp.b(5), 'meta', '513', 'A3');
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name, format, thumbnail_url)
values (pg_temp.x(21), pg_temp.x(11), '9001', 'Winter reel', 'reel', 'https://a1.test/1.jpg'), (pg_temp.x(22), pg_temp.x(12), '9002', '  ', null, null), (pg_temp.x(23), pg_temp.x(13), '9003', 'Hidden', null, null);
set local session_replication_role = origin;
create function pg_temp.ask(p_id int, p_ad int, p_brand int, p_to text default 'studio') returns text language sql stable as $$
  select format('insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id) values (%L, %L, %L, %L, public.current_person_id(), private.today() + 3, ''requested'', %L)',
                pg_temp.x(p_id), pg_temp.d('social_media'), pg_temp.d(p_to), pg_temp.b(p_brand), pg_temp.x(p_ad)) $$;
select is((select string_agg(pg_temp.act('tl', q, true), ' ' order by n) from unnest(array[pg_temp.ask(31, 21, 1), pg_temp.ask(31, 21, 2), pg_temp.ask(31, 21, 1, 'seo'), pg_temp.ask(31, 99, 1)]) with ordinality u(q, n)),
  '1 42501 42501 42501', 'an ad is handed to Studio, with its own brand; not with another brand, to another team, or one that does not exist');
select is(pg_temp.val('tl', format('select count(*) from public.ad_creatives where id = %L', pg_temp.x(23))) || ' ' || pg_temp.act('tl', pg_temp.ask(31, 23, 5), true), '0 42501', 'nor an ad the caller cannot read');
select is(pg_temp.act('tl', pg_temp.ask(31, 21, 1)) || pg_temp.act('tl', pg_temp.ask(32, 22, 2)), '11', 'two requests');
select is(pg_temp.act('founder', pg_temp.ask(33, 21, 1)), '23505', 'one open request per ad, whoever asks');
select is((select string_agg(pg_temp.act('founder', format('update public.handoffs set %s where id = %L', c, pg_temp.x(31)), true), ' ' order by n)
           from unnest(array['ad_creative_id = null', 'ad_creative_id = ''' || pg_temp.x(22) || '''', 'to_department_id = ''' || pg_temp.d('seo') || '''', 'brand_id = null', 'due_on = private.today() + 4']) with ordinality u(c, n)),
  '42501 42501 42501 42501 1', 'the ad, its brand and Studio stay on the handoff');
select is(pg_temp.act('founder', format('insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status) values (%L, %L, %L, %L, public.current_person_id(), private.today(), ''requested'')',
  pg_temp.x(34), pg_temp.d('social_media'), pg_temp.d('seo'), pg_temp.b(1))) || ' ' || pg_temp.act('founder', format('update public.handoffs set ad_creative_id = %L where id = %L', pg_temp.x(23), pg_temp.x(34)), true), '1 42501', 'a handoff without an ad works as before, and gets none later');
select is(pg_temp.val('founder', 'select string_agg(concat_ws('' | '', ad_name, format, platform, thumbnail_url, brand_slug, brand_name, status, asked_by, from_department, due_on - private.today()), '' / '' order by handoff_id) from public.ad_replacements()'),
  'Winter reel | reel | meta | https://a1.test/1.jpg | demo-foods | ' || (select name from public.brands where id = pg_temp.b(1)) || ' | requested | Isha T. | Social media | 3 / Ad 9002 | google | test-threads | '
  || (select name from public.brands where id = pg_temp.b(2)) || ' | requested | Isha T. | Social media | 3', 'what Studio reads: the ad, the brand, who asked and until when');
select is(pg_temp.reads('select coalesce(string_agg(right(handoff_id::text, 2), ''+'' order by handoff_id), ''none'') from public.ad_replacements(null, false)'),
  pg_temp.reads('select coalesce(string_agg(right(id::text, 2), ''+'' order by id), ''none'') from public.handoffs where ad_creative_id is not null'), 'exactly the handoffs each of the 14 reads');
select is(pg_temp.val('fin', 'select count(*) from public.ad_replacements(null, false)') || pg_temp.val('emp', 'select count(*) from public.ad_replacements(null, false)'), '02', 'Finance none, an employee of the asking team both');
-- Somebody in Studio who opens neither brand.
set local session_replication_role = replica;
update public.people set role = 'team_lead', department_id = pg_temp.d('studio'), unit_id = (select unit_id from public.departments where code = 'studio') where id = pg_temp.id('talent');
set local session_replication_role = origin;
select is(pg_temp.val('talent', format('select (select count(*) from public.ad_creatives where id = %L) || '' '' || string_agg(ad_name || '' '' || coalesce(brand_name, ''hidden''), '', '' order by handoff_id) from public.ad_replacements()', pg_temp.x(21))),
  '0 Winter reel hidden, Ad 9002 hidden', 'Studio reads which ad it is without reading the ad account, and no name of a brand it cannot open');
select is(pg_temp.act('talent', format('update public.handoffs set status = ''declined'', decline_reason = ''Too late'' where id = %L', pg_temp.x(31))) || ' '
  || pg_temp.val('talent', 'select count(*) from public.ad_replacements()') || pg_temp.val('talent', format('select count(*) from public.ad_replacements(%L, false)', pg_temp.b(1))) || ' ' || pg_temp.act('tl', pg_temp.ask(33, 21, 1)),
  '1 11 1', 'declined: off the open list, kept in the other, and the ad can be asked for again');

-- ---- C. Planned and delivered, per team ----------------------------------------------------------------
set local session_replication_role = replica;
delete from public.monthly_deliverables;
insert into public.sows (id, brand_id, version, status, start_on, signed_on)
select pg_temp.x(40 + n), pg_temp.b(n), 90 + n, 'signed', (private.today() - interval '4 months')::date, (private.today() - interval '4 months')::date from generate_series(1, 4) n;
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit, owner_department_id)
values (pg_temp.x(51), pg_temp.x(41), pg_temp.sv('social_media'), 'Posts', 12, 'posts', null), (pg_temp.x(52), pg_temp.x(41), pg_temp.sv('video_production'), 'Reels', 8, 'videos', null),
       (pg_temp.x(53), pg_temp.x(42), pg_temp.sv('video_production'), 'Reels', 7, 'videos', null), (pg_temp.x(54), pg_temp.x(43), pg_temp.sv('photography'), 'Photos', 3, 'photos', null),
       (pg_temp.x(55), pg_temp.x(44), pg_temp.sv('social_media'), 'Cut-downs', 5, 'edits', pg_temp.d('studio')), (pg_temp.x(56), pg_temp.x(44), pg_temp.sv('photography'), 'Not planned', 0, 'photos', null);
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty, correction_qty)
select pg_temp.x(60 + v.n), pg_temp.b(v.b), pg_temp.x(v.i), (date_trunc('month', private.today()::timestamp) - make_interval(months => v.ago))::date, v.p, v.d, v.c
from (values (1, 1, 51, 0, 12, 7, null), (2, 1, 52, 0, 8, 8, 1), (3, 2, 53, 0, 7, 0, null), (4, 3, 54, 0, 3, null, null), (5, 4, 55, 0, 5, 2, -1), (6, 4, 56, 0, 0, null, null), (7, 1, 52, 1, 8, 6, null)) v(n, b, i, ago, p, d, c);
set local session_replication_role = origin;
select is(pg_temp.val('founder', 'select string_agg(concat_ws('' '', brand_slug, service_code, deliverable, unit, planned_qty, coalesce(delivered_qty::text, ''-''), coalesce(correction_qty::text, ''-''), coalesce(total_qty::text, ''-'')), '', '' order by id) from public.department_deliverables(''studio'')'),
  'demo-foods video_production Reels videos 8 8 1 9, test-threads video_production Reels videos 7 0 - 0, sample-skincare photography Photos photos 3 - - -, mock-motors social_media Cut-downs edits 5 2 -1 1',
  'the lines Studio delivers this month: its own services and one it was given; not counted yet is empty, never 0; a line without a plan is left out');
select is(pg_temp.val('founder', 'select string_agg(service_code || '' '' || total_qty || ''/'' || planned_qty, '', '') from public.department_deliverables(''social_media'', private.today())')
  || ' ' || pg_temp.val('founder', 'select string_agg(total_qty || ''/'' || planned_qty, '', '') from public.department_deliverables(''studio'', (private.today() - interval ''1 month'')::date)')
  || ' ' || pg_temp.val('founder', 'select count(*) from public.department_deliverables(''studio'', (private.today() + interval ''1 month'')::date)'), 'social_media 7/12 6/8 0', 'Social media, last month, and a month that has not come');
select is(pg_temp.val('founder', 'select count(*) from public.department_deliverables(''nothing'')'), '22023', 'a team that does not exist is an error, not an empty list');
-- The page of one brand is the measure: the same lines and numbers for everybody.
create function pg_temp.of_brands(p_month date) returns text language plpgsql stable as $$
declare b record; r record; res text[] := '{}';
begin
  for b in select n from generate_series(1, 6) n loop
    begin
      for r in select x.* from public.brand_deliverables(pg_temp.b(b.n), 3) x where x.month = p_month and x.department in ('Studio', 'Social media') loop
        res := res || concat_ws(' ', right(r.id::text, 2), r.department, r.service, r.planned_qty, coalesce(r.delivered_qty, -9), coalesce(r.correction_qty, -9), r.expected_qty, r.behind, r.in_force);
      end loop;
    exception when insufficient_privilege then null;
    end;
  end loop;
  return (select string_agg(l, ', ' order by l) from unnest(res) l);
end $$;
create function pg_temp.of_teams(p_month date) returns text language sql stable as $$
  select string_agg(l, ', ' order by l) from (
    select concat_ws(' ', right(x.id::text, 2), d.n, x.service, x.planned_qty, coalesce(x.delivered_qty, -9), coalesce(x.correction_qty, -9), x.expected_qty, x.behind, x.in_force) as l
    from (values ('studio', 'Studio'), ('social_media', 'Social media')) d(c, n) cross join lateral public.department_deliverables(d.c, p_month) x) y $$;
select is((select string_agg(u.who, ' ') from users u where u.who <> 'ops' and pg_temp.val(u.who, format('select pg_temp.of_teams(%L)', m)) is distinct from pg_temp.val(u.who, format('select pg_temp.of_brands(%L)', m))), null,
  'the same lines and numbers as brand_deliverables gives each person, brand by brand (' || to_char(m, 'YYYY-MM') || ')')
from (select (date_trunc('month', private.today()::timestamp) - make_interval(months => g))::date as m from generate_series(0, 1) g) x;
select is(pg_temp.reads('select count(*) from public.department_deliverables(''studio'')'),
  'founder 4, bh 4, dmh 0, oh 0, hos 4, exec 0, ops 42501, am 3, tl 3, emp 2, hr 0, talent 0, fin 4, admin 0', 'every brand one can open, and no other; Sales Ops none (docs/04 §3 SOW)');

-- A new version of brand 1's scope takes over on the 2nd: both lines are there, each with the plan of a full month.
set local session_replication_role = replica;
insert into public.sows (id, brand_id, version, status, start_on, signed_on)
select pg_temp.x(45), pg_temp.b(1), 95, 'signed', date_trunc('month', private.today()::timestamp)::date + 1, (private.today() - interval '2 months')::date;
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit) values (pg_temp.x(57), pg_temp.x(45), pg_temp.sv('video_production'), 'Reels', 6, 'videos');
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty) values (pg_temp.x(68), pg_temp.b(1), pg_temp.x(57), date_trunc('month', private.today()::timestamp)::date, 6, 2);
set local session_replication_role = origin;
select is(pg_temp.val('founder', 'select string_agg(right(id::text, 2) || '' '' || planned_qty || '' '' || replaced, '', '' order by id) || '' | '' || sum(total_qty) || ''/'' || sum(planned_qty) filter (where not replaced) from public.department_deliverables(''studio'') where brand_slug = ''demo-foods''')
  || ' ' || pg_temp.val('founder', 'select bool_or(replaced) from public.department_deliverables(''studio'', (private.today() - interval ''1 month'')::date)'),
  '62 8 true, 68 6 false | 11/6 false', 'the month a new version takes over: the plan counts once, the work of both; the month before is not touched');

-- ---- D. How far the deals came -------------------------------------------------------------------------
set local session_replication_role = replica;
update public.opportunities set created_at = '2020-01-05';
insert into public.opportunities (id, code, company_name, source, stage, owner_id, account_manager_id, duplicate_of, brand_id)
select pg_temp.x(70 + v.n), 'A1-' || v.n, 'A1 ' || v.n, 'website', v.s::public.opp_stage, pg_temp.id(v.o), pg_temp.id(v.a), case when v.n = 8 then pg_temp.x(71) end, case when v.n = 9 then pg_temp.b(6) end
from (values (1, 'lead', 'exec', null), (2, 'contacted', null, 'am'), (3, 'lost', 'exec', null), (4, 'nurture', null, null), (5, 'review', null, 'am'),
             (6, 'lost', null, null), (7, 'c2', 'exec', null), (8, 'lead', null, null), (9, 'lead', null, null), (10, 'lost', null, null)) v(n, s, o, a);
insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_at)
select pg_temp.x(70 + v.n), lag(p.s) over (partition by v.n order by p.i), p.s, now() - interval '1 day' + make_interval(mins => p.i::int)
from (values (1, 'lead'), (2, 'lead contacted c1 contacted'), (3, 'lead contacted c1 c2 lost'), (4, 'lead contacted c1 nurture'),
             (5, 'lead contacted c1 c2 growth_plan proposal negotiation pro_forma payment sow onboarding active review'),
             (6, 'lead contacted c1 c2 growth_plan proposal pro_forma lost'), (7, 'c2'), (8, 'lead'), (9, 'lead'), (10, 'lead contacted c1 lost')) v(n, w)
cross join lateral unnest(string_to_array(v.w, ' ')::public.opp_stage[]) with ordinality p(s, i);
set local session_replication_role = origin;
select is(pg_temp.val('founder', 'select string_agg(concat_ws('' '', step, stage, reached, open_here, parked_here, lost_here, coalesce(lost_pct::text, ''-'')), '', '' order by step) from public.sales_funnel(''2026-01-01'')'),
  '1 lead 7 1 0 0 0.0, 2 contacted 6 0 0 0 0.0, 3 c1 6 1 1 1 25.0, 4 c2 3 0 0 1 33.3, 5 growth_plan 2 0 0 0 0.0, 6 proposal 2 0 0 0 0.0, 7 negotiation 2 0 0 0 0.0, 8 pro_forma 2 0 0 1 50.0, 9 payment 1 0 0 0 0.0, 10 sow 1 0 0 0 0.0, 11 onboarding 1 0 0 0 0.0, 12 active 1 1 0 0 -',
  'each deal at every step it came through, once: moved back, lost, parked, past negotiation without it, in account review');
select is(pg_temp.val('founder', 'select string_agg(distinct deals || '' '' || left_out, '','') || '' '' || string_agg(stage::text, '','') filter (where optional) from public.sales_funnel(''2026-01-01'')'), '7 1 negotiation',
  'the deal that came in at C2 is left out and counted; a duplicate and an own brand are not deals');
select is(pg_temp.val('founder', 'select string_agg(distinct deals || '' '' || left_out, '','') from public.sales_funnel()'), '8 8', 'without a day: also the deals from before, of which one started as a lead');
select is(pg_temp.reads('select string_agg(distinct deals || ''+'' || left_out, '','') from public.sales_funnel(''2026-01-01'')'),
  'founder 7+1, bh 7+1, dmh 42501, oh 42501, hos 7+1, exec 2+1, ops 7+1, am 2+0, tl 42501, emp 42501, hr 42501, talent 42501, fin 7+1, admin 42501', 'only the deals the reader may open; who reads none is refused, not told 0');
select is(pg_temp.val('exec', 'select string_agg(coalesce(lost_pct::text, ''-''), '' '' order by step) from public.sales_funnel(''2026-01-01'')'), '0.0 0.0 0.0 100.0 - - - - - - - -', 'no deal decided at a step: no share, never 0');

-- ---- E. Who may call -----------------------------------------------------------------------------------
select is((select string_agg(p.proname || ' ' || p.prosecdef || ' ' || has_function_privilege('anon', p.oid, 'execute') || ' ' || has_function_privilege('authenticated', p.oid, 'execute'), ', ' order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('ad_replacements', 'department_deliverables', 'sales_funnel')),
  'ad_replacements true false true, department_deliverables true false true, sales_funnel false false true', 'signed-in people only; the funnel runs as the caller');
set local role authenticated;
select is((select count(*)::int from public.ad_replacements(null, false)) + (select count(*)::int from public.service_pitches), 0, 'somebody without a person reads nothing');
select throws_ok('select * from public.department_deliverables(''studio'')', '42501', null, 'nor the deliverables');
select throws_ok('select * from public.sales_funnel()', '42501', null, 'nor the deals');
reset role;
select * from finish();
rollback;
