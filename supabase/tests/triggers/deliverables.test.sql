-- P2-T04: SOW lines and monthly deliverables (docs/02 F6; 20261226110000_06_triggers_catalogue).
--   1  which version is in force on which days, and the pro-rated plan
--   2  opening a month: the job, twice; a SOW signed, a brand given or made active during the month
--   3  delivered, counted from published content, delivered studio items and closed tasks
--   4  linking work to a line, as the 14 seeded users
--   5  the Team Lead's correction
--   6  who reads what
-- Fictional rows only, inside a rolled-back transaction. Counting uses the running month (India time), so
-- those dates are worked out from today; the calendar checks use February 2027.
begin;
select plan(68);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users as
select n::int, w as who, ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid as id
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n);
create function pg_temp.id(w text) returns uuid language sql stable as $$ select id from pg_temp.users where who = w $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- This task's fixture ids: s SOWs, l lines, w work.
create function pg_temp.s(n int) returns uuid language sql immutable as $$ select ('74040000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('75040000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.w(n int) returns uuid language sql immutable as $$ select ('76040000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m0() returns date language sql stable as $$ select date_trunc('month', private.today()::timestamp)::date $$;
create function pg_temp.act(w text, q text, p_undo boolean default false) returns text language plpgsql as $$
declare
  n bigint;
  res text;
  d text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(w), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
    if p_undo then raise exception using errcode = 'XT003'; end if;
  exception
    when sqlstate 'XT003' then null;
    when others then
      get stacked diagnostics d = pg_exception_detail;
      res := btrim(sqlstate || ' ' || case when d ~ '^[a-z_]+$' then d else '' end);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(w text, q text) returns text language plpgsql as $$
declare
  res text;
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
-- The 14 users in their order; every write is undone.
create function pg_temp.matrix(q text) returns text language sql volatile as $$
  select string_agg(u.who || ' ' || pg_temp.act(u.who, q, true), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.reads(q text) returns text language sql volatile as $$
  select string_agg(u.who || ' ' || pg_temp.val(u.who, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql stable as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(string_to_array(v, ',')) with ordinality x(v, n) on x.n = u.n;
$$;
-- 'planned/delivered' of a line in the month p_back months ago; '-' without a row.
create function pg_temp.row_of(l int, p_back int default 0) returns text language sql volatile as $$
  select coalesce((select coalesce(trim_scale(m.planned_qty)::text, 'none') || '/' || trim_scale(m.delivered_qty)
                   from public.monthly_deliverables m
                   where m.sow_item_id = pg_temp.l(l) and m.month = (pg_temp.m0() - make_interval(months => p_back))::date), '-');
$$;

-- =====================================================================================================
-- 1. The version in force, and the pro-rated plan
-- =====================================================================================================
-- mock-motors (4): version 1 ends when 2 starts; 3 was withdrawn unsigned; 4 is a draft. A second deal beside it.
insert into public.sows (id, brand_id, version, status, start_on, end_on, signed_on) values
  (pg_temp.s(1), pg_temp.b(4), 1, 'superseded', '2027-01-01', '2027-12-31', '2026-12-20'),
  (pg_temp.s(2), pg_temp.b(4), 2, 'signed', '2027-02-15', '2027-03-10', '2027-02-10'),
  (pg_temp.s(3), pg_temp.b(4), 3, 'superseded', '2027-02-17', null, null),
  (pg_temp.s(4), pg_temp.b(4), 4, 'draft', '2027-02-18', null, null);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select pg_temp.l(v.l), pg_temp.s(v.s), sv.id, 'Fictional line ' || v.l, v.q, sv.department_id
from (values (1, 1, 20), (2, 2, 40), (3, 3, 5), (4, 4, 5)) v(l, s, q) join public.services sv on sv.code = 'social_media';
select is((select string_agg(coalesce(deliverables.in_force(pg_temp.s(n))::text, 'none'), ' ' order by n) from generate_series(1, 4) n),
  '[2027-01-01,2027-02-15) [2027-02-15,2027-03-11) empty none',
  'a version is in force until the next signed one starts, or its end; one withdrawn before signing never, a draft not yet');
select is((select string_agg(x.m || ':' || (select string_agg(right(l.sow_item_id::text, 1) || '=' || l.planned_qty, ',' order by l.sow_item_id)
                                            from deliverables.lines_of(x.m::date, pg_temp.b(4)) l), ' ' order by x.m)
           from unnest('{2027-01-01,2027-02-01,2027-03-01,2027-04-01}'::text[]) x(m)),
  '2027-01-01:1=20 2027-02-01:1=20,2=40 2027-03-01:2=40',
  'replaced in the middle of February: both versions have their line that month, at the quantity of the SOW; none after the end');
update public.sows set start_on = '2027-02-01' where id = pg_temp.s(2);
select is(deliverables.in_force(pg_temp.s(1))::text || ' ' || deliverables.in_force(pg_temp.s(2))::text, '[2027-01-01,2027-02-10) [2027-02-10,2027-03-11)',
  'a version signed after its start is in force from the signing');
update public.sows set start_on = '2027-02-15' where id = pg_temp.s(2);
-- February 2027 starts on a Monday; Monday to Saturday that is 24 working days, 13 before the 16th.
delete from public.holidays where day between '2027-02-01' and '2027-02-28';
select is(work.working_days_between('2027-01-31', '2027-02-28'), 24, 'the calendar these numbers use');
select is((select string_agg(coalesce(trim_scale(round(deliverables.expected(x.q, x.f::daterange, '2027-02-01', x.d::date), 2))::text, 'none'), ' ' order by x.n)
           from (values (1, 24, '[2027-01-01,)', '2027-02-01'), (2, 24, '[2027-01-01,)', '2027-02-16'), (3, 24, '[2027-01-01,)', '2027-03-05'),
                        (4, 24, '[2027-01-01,2027-02-15)', '2027-02-26'), (5, 48, '[2027-02-15,)', '2027-02-16'),
                        (6, 48, '[2027-02-15,)', '2027-02-10'), (7, null, '[2027-01-01,)', '2027-02-16'), (8, 20, 'empty', '2027-02-16'),
                        (9, 24, '[2027-02-28,)', '2027-03-01')) x(n, q, f, d)),
  '0 13 24 12 2 0 none none 0',
  'expected: nothing on the 1st, 13 of 24 days by the 16th, all at the end; only the days in force; none without a quantity');

update public.brands set status = 'churned' where id = pg_temp.b(4);   -- its dates are fixed: out of the way

-- =====================================================================================================
-- 2. Opening a month
-- =====================================================================================================
-- demo-foods (1): a SOW in force since long; a line without a quantity; a line taken off.
-- sample-skincare (3, onboarding), placeholder-fitness (5, paused); test-threads (2): approved, not signed.
insert into public.sows (id, brand_id, version, status, start_on, end_on, signed_on) values
  (pg_temp.s(10), pg_temp.b(1), 10, 'signed', pg_temp.m0() - 100, null, pg_temp.m0() - 100),
  (pg_temp.s(11), pg_temp.b(3), 11, 'signed', pg_temp.m0() - 100, null, pg_temp.m0() - 100),
  (pg_temp.s(12), pg_temp.b(5), 12, 'signed', pg_temp.m0() - 100, null, pg_temp.m0() - 100),
  (pg_temp.s(13), pg_temp.b(2), 13, 'draft', pg_temp.m0() - 5, null, null),
  (pg_temp.s(14), pg_temp.b(6), 14, 'signed', pg_temp.m0() - 100, pg_temp.m0() - 45, pg_temp.m0() - 100),
  (pg_temp.s(15), pg_temp.b(6), 15, 'signed', (pg_temp.m0() + interval '1 month')::date, null, pg_temp.m0() - 1);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id, archived_at)
select pg_temp.l(v.l), pg_temp.s(v.s), sv.id, 'Fictional line ' || v.l, v.q, sv.department_id, v.gone::timestamptz
from (values (10, 10, 'social_media', 12, null), (11, 10, 'video_production', 4, null), (12, 10, 'social_media', null, null),
             (13, 10, 'social_media', 9, now()), (14, 11, 'social_media', 3, null), (15, 12, 'social_media', 3, null),
             (16, 13, 'social_media', 6, null), (17, 14, 'social_media', 7, null), (18, 15, 'social_media', 8, null)) v(l, s, code, q, gone)
join public.services sv on sv.code = v.code;
update public.sows set status = 'approved', approved_at = now(), approved_by = pg_temp.id('bh') where id = pg_temp.s(13);
select is((select count(*)::int from public.monthly_deliverables where sow_item_id = any (array[pg_temp.l(10), pg_temp.l(14)])), 0, 'nothing is open before the job');
select is(deliverables.open_month(), 4, 'the job opens one row per line of a signed SOW in force');
select is((select string_agg(n || ' ' || pg_temp.row_of(n), ', ' order by n) from generate_series(10, 18) n),
  '10 12/0, 11 4/0, 12 none/0, 13 -, 14 3/0, 15 -, 16 -, 17 -, 18 -',
  'active and onboarding brands; not a line taken off, a paused brand, an unsigned SOW, one that ended or one that starts later');
create temp table opened as select id, planned_qty, delivered_qty, updated_at from public.monthly_deliverables;
select is(deliverables.open_month(), 0, 'the second run opens nothing');
select results_eq('select id, planned_qty, delivered_qty, updated_at from public.monthly_deliverables order by id', 'select * from opened order by id', 'and changes nothing');
select is(deliverables.open_month((pg_temp.m0() + interval '1 month')::date), 5, 'the next month opens its own rows, with the SOW that starts then');
delete from public.monthly_deliverables where month > pg_temp.m0();

select is(pg_temp.act('am', format($q$ update public.sows set status = 'signed', signed_on = private.sales_today(), client_signatory = 'A Client', signed_file_url = 'https://drive.example/s.pdf' where id = %L $q$, pg_temp.s(13)))
  || ' ' || pg_temp.row_of(16), '1 6/0', 'signed during the month: its line opens at once, at the full quantity');
update public.brands set status = 'active' where id = pg_temp.b(5);
select is(pg_temp.row_of(15), '3/0', 'a paused brand that becomes active opens its month');
update public.brands set status = 'paused' where id = pg_temp.b(5);
select is(pg_temp.row_of(15), '3/0', 'paused again, the month stays');
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage) values
  ('c2040000-0000-4000-8000-000000000001', 'OPP-T04A', 'Fictional Late', 'website', pg_temp.id('exec'), pg_temp.id('am'), 'lead');
insert into public.sows (id, opportunity_id, version, status, start_on, signed_on) values
  (pg_temp.s(16), 'c2040000-0000-4000-8000-000000000001', 1, 'signed', pg_temp.m0() - 9, pg_temp.m0() - 9);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month)
select pg_temp.l(19), pg_temp.s(16), id, 'Fictional line 19', 2 from public.services where code = 'social_media';
select is(deliverables.open_month() || ' ' || pg_temp.row_of(19), '0 -', 'a SOW without a brand yet opens nothing');
update public.sows set brand_id = pg_temp.b(3) where id = pg_temp.s(16);
select is(pg_temp.row_of(19), '2/0', 'it does once the brand is filled in');
-- Replaced today: both versions keep their row; the old one is in force until yesterday.
insert into public.sows (id, brand_id, version, status, start_on) values (pg_temp.s(17), pg_temp.b(2), 17, 'draft', pg_temp.m0() - 5);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select pg_temp.l(20), pg_temp.s(17), id, 'Fictional line 20', 9, department_id from public.services where code = 'social_media';
update public.sows set status = 'approved', approved_at = now(), approved_by = pg_temp.id('bh') where id = pg_temp.s(17);
update public.sows set signed_on = private.today() - 1, start_on = pg_temp.m0() - 40 where id = pg_temp.s(13);
select is(pg_temp.act('am', format($q$ update public.sows set status = 'signed', signed_on = private.sales_today(), client_signatory = 'A Client', signed_file_url = 'https://drive.example/s2.pdf' where id = %L $q$, pg_temp.s(17)))
  || ' ' || pg_temp.row_of(16) || ' ' || pg_temp.row_of(20),
  '1 6/0 9/0', 'a new version signed during the month: its lines open, and the replaced ones stay with what they had');
select is((select status::text from public.sows where id = pg_temp.s(13)) || ' ' || (upper(deliverables.in_force(pg_temp.s(13))) - private.today()),
  'superseded 0', 'the replaced version was in force until yesterday');

select throws_ok($$ select private.schedule_deliverables_job() $$, '55000', null, 'the job is not scheduled outside staging and production');
select is(private.schedule_deliverables_job(true), 0, 'quietly: nothing');
select set_config('app.environment', 'staging', true);
select is(private.schedule_deliverables_job(), 1, 'on staging it is');
select is((select schedule || ' ' || command from cron.job where jobname = 'kiganto-deliverables-open-month'),
  '0 19 * * * select deliverables.open_month()', 'at 00:30 India time');
select set_config('app.environment', '', true);

-- =====================================================================================================
-- 3. Delivered
-- =====================================================================================================
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, status, sow_item_id) values
  (pg_temp.w(1), pg_temp.b(1), 'reel', 'Fictional reel', now(), pg_temp.id('emp'), 'scheduled', pg_temp.l(10));
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage, sow_item_id) values
  (pg_temp.w(2), pg_temp.b(1), 'video', 'Fictional video', pg_temp.id('emp'), current_date, 'edit', pg_temp.l(10));
insert into public.tasks (id, title, department_id, brand_id, assigned_by, assignee_id, due_at, status, sow_item_id)
select pg_temp.w(3), 'Fictional task', d.id, pg_temp.b(1), pg_temp.id('tl'), pg_temp.id('emp'), now(), 'approved', pg_temp.l(10)
from public.departments d where d.code = 'social_media';
select is(pg_temp.row_of(10), '12/0', 'work on its way is not delivered: scheduled, in edit, approved');
select is(pg_temp.act('emp', format('update public.content_items set status = ''published'' where id = %L', pg_temp.w(1))) || ' ' || pg_temp.row_of(10), '1 12/1', 'a post published counts');
select is((select published_at = now() from public.content_items where id = pg_temp.w(1)), true, 'and has its time');
update public.studio_items set stage = 'delivered', delivered_on = private.today() where id = pg_temp.w(2);
select is(pg_temp.row_of(10), '12/2', 'a studio item delivered counts');
select is(pg_temp.act('emp', format('update public.tasks set status = ''closed'' where id = %L', pg_temp.w(3))) || ' ' || pg_temp.row_of(10), '1 12/3', 'a task closed counts');
insert into public.tasks (id, title, department_id, brand_id, assigned_by, assignee_id, due_at, status)
select pg_temp.w(7), 'Fictional job task', d.id, pg_temp.b(1), pg_temp.id('tl'), pg_temp.id('emp'), now(), 'approved' from public.departments d where d.code = 'social_media';
update public.tasks set status = 'closed' where id = pg_temp.w(7);
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage) values (pg_temp.w(8), pg_temp.b(1), 'video', 'Fictional other video', pg_temp.id('emp'), current_date, 'edit');
update public.studio_items set stage = 'delivered' where id = pg_temp.w(8);
select is((select (closed_at = now())::text from public.tasks where id = pg_temp.w(7)) || ' ' || (select (delivered_on = private.today())::text from public.studio_items where id = pg_temp.w(8)),
  'true true', 'finished without a time: this moment, so the work has a month');
update public.content_items set title = 'Same reel', status = 'published' where id = pg_temp.w(1);
update public.studio_items set stage = 'delivered' where id = pg_temp.w(2);
select is(pg_temp.row_of(10), '12/3', 'saved again, each still counts once');
select is(deliverables.open_month() || ' ' || pg_temp.row_of(10), '0 12/3', 'and after the job');

-- The month is India's.
update public.content_items set published_at = (pg_temp.m0() + time '00:10') at time zone 'Asia/Kolkata' where id = pg_temp.w(1);
select is(pg_temp.row_of(10) || ' ' || pg_temp.row_of(10, 1), '12/3 -', '00:10 on the 1st in India is this month, though it is not in UTC');
update public.content_items set published_at = (pg_temp.m0() - interval '10 minutes') at time zone 'Asia/Kolkata' where id = pg_temp.w(1);
update public.studio_items set delivered_on = pg_temp.m0() - 1 where id = pg_temp.w(2);
update public.tasks set closed_at = (pg_temp.m0() - interval '1 minute') at time zone 'Asia/Kolkata' where id = pg_temp.w(3);
select is(pg_temp.row_of(10) || ' ' || pg_temp.row_of(10, 1), '12/0 12/3', 'the evening before is last month, which gets its row with the plan it had');
update public.content_items set published_at = now() where id = pg_temp.w(1);
update public.studio_items set delivered_on = private.today() where id = pg_temp.w(2);
update public.tasks set closed_at = now() where id = pg_temp.w(3);
select is(pg_temp.row_of(10) || ' ' || pg_temp.row_of(10, 1), '12/3 12/0', 'corrected dates move the work to its month');

-- Reopened, cancelled, linked elsewhere, moved.
update public.content_items set status = 'changes_requested' where id = pg_temp.w(1);
select is(pg_temp.row_of(10), '12/2', 'a post taken back no longer counts');
update public.studio_items set stage = 'cancelled' where id = pg_temp.w(2);
select is(pg_temp.row_of(10), '12/1', 'nor a studio item cancelled');
update public.tasks set status = 'in_progress' where id = pg_temp.w(3);
select is(pg_temp.row_of(10), '12/0', 'nor a task reopened');
update public.content_items set status = 'published' where id = pg_temp.w(1);
update public.studio_items set stage = 'delivered' where id = pg_temp.w(2);
update public.tasks set status = 'closed' where id = pg_temp.w(3);
select is(pg_temp.row_of(10), '12/3', 'done again, they count again');
select is(pg_temp.act('tl', format('update public.tasks set sow_item_id = %L where id = %L', pg_temp.l(11), pg_temp.w(3))) || ' ' || pg_temp.row_of(10) || ' ' || pg_temp.row_of(11),
  '1 12/2 4/1', 'linked to another line, the task counts there and only there');
update public.tasks set sow_item_id = null where id = pg_temp.w(3);
select is(pg_temp.row_of(11), '4/0', 'without a line it counts nowhere');
update public.content_items set brand_id = pg_temp.b(2) where id = pg_temp.w(1);
update public.studio_items set brand_id = pg_temp.b(2) where id = pg_temp.w(2);
select is(pg_temp.row_of(10) || ' ' || (select count(*) from public.content_items where id = pg_temp.w(1) and sow_item_id is null)
  || (select count(*) from public.studio_items where id = pg_temp.w(2) and sow_item_id is null), '12/0 11', 'moved to another brand, the work leaves the line and its link is taken off');
select is(pg_temp.act('am', format('update public.tasks set brand_id = %L, sow_item_id = %L where id = %L', pg_temp.b(2), pg_temp.l(20), pg_temp.w(3))) || ' ' || pg_temp.row_of(20),
  '1 9/1', 'moved with a line of the new brand, it counts there');

-- A post and the studio item it was made from.
update public.content_items set brand_id = pg_temp.b(1), sow_item_id = pg_temp.l(10), studio_item_id = pg_temp.w(2) where id = pg_temp.w(1);
select is(pg_temp.row_of(10), '12/1', 'the studio item is not linked: the post counts');
update public.studio_items set brand_id = pg_temp.b(1), sow_item_id = pg_temp.l(10) where id = pg_temp.w(2);
select is(pg_temp.row_of(10), '12/1', 'both linked to one line are one piece of work');
update public.studio_items set stage = 'changes' where id = pg_temp.w(2);
select is(pg_temp.row_of(10), '12/1', 'the studio item reopened: the post counts instead');
update public.studio_items set stage = 'delivered', sow_item_id = pg_temp.l(11) where id = pg_temp.w(2);
select is(pg_temp.row_of(10) || ' ' || pg_temp.row_of(11), '12/1 4/1', 'on two lines, each line has its own');

-- Lines outside a plan.
insert into public.tasks (id, title, department_id, brand_id, assigned_by, assignee_id, due_at, status, closed_at, sow_item_id)
select pg_temp.w(4), 'Fictional late task', d.id, pg_temp.b(6), pg_temp.id('tl'), pg_temp.id('emp'), now(), 'closed', now(), pg_temp.l(17)
from public.departments d where d.code = 'social_media';
select is(pg_temp.row_of(17), '0/1', 'work for a SOW that ended is shown, with nothing planned');
insert into public.sows (id, brand_id, version, status, start_on) values (pg_temp.s(18), pg_temp.b(3), 18, 'draft', pg_temp.m0() - 5);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month) select pg_temp.l(21), pg_temp.s(18), id, 'Fictional line 21', 5 from public.services where code = 'social_media';
insert into public.tasks (id, title, department_id, brand_id, assigned_by, assignee_id, due_at, status, closed_at, sow_item_id)
select pg_temp.w(5), 'Fictional early task', d.id, pg_temp.b(3), pg_temp.id('tl'), pg_temp.id('emp'), now(), 'closed', now(), pg_temp.l(21)
from public.departments d where d.code = 'social_media';
update public.sow_items set archived_at = now() where id = pg_temp.l(21);
select is(deliverables.counted(pg_temp.l(21), pg_temp.m0()), 0, 'a line taken off the SOW counts nothing, also when work was linked to it');

-- =====================================================================================================
-- 4. Linking, as the 14 users
-- =====================================================================================================
insert into public.tasks (id, title, department_id, brand_id, assigned_by, assignee_id, due_at, status)
select pg_temp.w(6), 'Fictional open task', d.id, pg_temp.b(1), pg_temp.id('tl'), pg_temp.id('emp'), now(), 'assigned'
from public.departments d where d.code = 'social_media';
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage) values (pg_temp.w(9), pg_temp.b(1), 'design', 'Fictional design', pg_temp.id('emp'), current_date, 'brief');
select is(pg_temp.matrix(format('update public.tasks set sow_item_id = %L where id = %L', pg_temp.l(10), pg_temp.w(6))),
  pg_temp.want('0,1,1,0,0,0,0,1,1,42501,0,0,0,0'), 'a task: the Business Head, the Digital Marketing Head, the brand''s Account Manager and the Team Lead who may edit it; not its assignee');
select is(pg_temp.matrix(format('update public.content_items set sow_item_id = %L where id = %L', pg_temp.l(11), pg_temp.w(1))),
  pg_temp.want('0,0,1,0,0,0,0,1,1,1,0,0,0,0'), 'a post: those who edit it');
-- Without the employee: today they may, P3-T08 leaves the line of a studio item to the lead.
select is(replace(replace(pg_temp.matrix(format('update public.studio_items set sow_item_id = %L where id = %L', pg_temp.l(10), pg_temp.w(9))), 'emp 1 | ', ''), 'emp 42501 | ', ''),
  replace(pg_temp.want('0,0,0,0,0,0,0,0,1,x,0,0,0,0'), 'emp x | ', ''), 'a studio item: the Team Lead who edits it');
select is(pg_temp.act('tl', format('update public.tasks set sow_item_id = %L where id = %L', pg_temp.l(20), pg_temp.w(6))) || ', '
  || pg_temp.act('tl', format('update public.tasks set sow_item_id = %L where id = %L', pg_temp.l(13), pg_temp.w(6))) || ', '
  || pg_temp.act('tl', format('update public.tasks set sow_item_id = %L where id = %L', gen_random_uuid(), pg_temp.w(6))) || ', '
  || pg_temp.act('emp', format('update public.content_items set sow_item_id = %L where id = %L', pg_temp.l(20), pg_temp.w(1))) || ', '
  || pg_temp.act('tl', format('update public.studio_items set sow_item_id = %L where id = %L', pg_temp.l(20), pg_temp.w(9))),
  '42501 sow_line, 42501 sow_line, 42501 sow_line, 42501 sow_line, 42501 sow_line', 'never a line of another brand, one taken off, or one that does not exist: the same answer');
select throws_ok(format('update public.tasks set sow_item_id = %L where id = %L', pg_temp.l(20), pg_temp.w(6)), '42501', null, 'nor for a job');
select is(pg_temp.act('emp', format($q$ insert into public.tasks (key, title, department_id, brand_id, assigned_by, assignee_id, due_at, status, sow_item_id)
    select '', 'Fictional own task', d.id, %L, %L, %L, now(), 'assigned', %L from public.departments d where d.code = 'social_media' $q$, pg_temp.b(1), pg_temp.id('emp'), pg_temp.id('emp'), pg_temp.l(10)), true),
  '1', 'a new task names its line from the start');
select is(pg_temp.act('emp', format($q$ insert into public.tasks (key, title, department_id, assigned_by, assignee_id, due_at, status, sow_item_id)
    select '', 'Fictional own task', d.id, %L, %L, now(), 'assigned', %L from public.departments d where d.code = 'social_media' $q$, pg_temp.id('emp'), pg_temp.id('emp'), pg_temp.l(10)), true),
  '42501 sow_line', 'but not without the brand');

-- =====================================================================================================
-- 5. The correction
-- =====================================================================================================
create function pg_temp.set_row(l int, c text) returns text language sql immutable as $$
  select format('update public.monthly_deliverables set %s where sow_item_id = %L and month = %L', c, pg_temp.l(l), pg_temp.m0());
$$;
select is(pg_temp.matrix(pg_temp.set_row(10, 'correction_qty = 2, correction_note = ''Two went out by hand''')),
  pg_temp.want('0,0,0,0,0,0,0,42501,1,0,0,0,0,0'), 'the Team Lead of the line''s department corrects; the Account Manager does not');
select is(pg_temp.act('tl', pg_temp.set_row(11, 'correction_qty = 2, correction_note = ''x''')), '0', 'not a line of another department');
select is(pg_temp.matrix(pg_temp.set_row(10, 'delivered_qty = 12')) || ' / ' || pg_temp.act('tl', pg_temp.set_row(10, 'corrected_by = null, corrected_at = now()')),
  pg_temp.want('0,0,0,0,0,0,0,42501,42501,0,0,0,0,0') || ' / 42501', 'nobody types the count, or who corrected it');
select is(pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = 2')) || ', ' || pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = 2, correction_note = ''  '''))
  || ', ' || pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = -2, correction_note = ''x''')) || ', ' || pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = ''NaN'', correction_note = ''x''')),
  'P0001 correction_note, P0001 correction_note, P0001 correction_below_zero, 23514', 'it needs a reason, a real number, and takes away no more than was counted');
create function pg_temp.correction(l int) returns text language sql volatile as $$
  select concat_ws(' ', trim_scale(m.delivered_qty), trim_scale(m.correction_qty), m.correction_note, right(m.corrected_by::text, 2), trim_scale(s.total_qty), m.note)
  from public.monthly_deliverables m join deliverables.standing(private.today(), pg_temp.m0()) s on s.id = m.id
  where m.sow_item_id = pg_temp.l(l) and m.month = pg_temp.m0();
$$;
select is(pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = 2, correction_note = '' Sent by hand '', note = ''Client was late''')) || ' ' || pg_temp.correction(10),
  '1 1 2 Sent by hand 09 3 Client was late', 'the correction stands beside the count, with who and why');
update public.content_items set status = 'cancelled' where id = pg_temp.w(1);
select is(pg_temp.correction(10), '0 2 Sent by hand 09 2 Client was late', 'the count changes, the correction stays');
select is(deliverables.open_month() || ' ' || pg_temp.correction(10), '0 0 2 Sent by hand 09 2 Client was late', 'the job leaves it too');
select is(pg_temp.act('tl', pg_temp.set_row(10, 'correction_qty = 0')) || ' ' || pg_temp.correction(10), '1 0 0 Client was late', 'zero takes it off');

-- =====================================================================================================
-- 6. Who reads what
-- =====================================================================================================
select is(pg_temp.reads(format('select count(*)::text from public.brand_deliverables(%L, 1)', pg_temp.b(1))),
  pg_temp.want('3,3,42501,42501,3,42501,42501,3,3,3,42501,42501,3,42501'), 'the strip: everyone who can open the brand, but not Sales Ops');
select is(pg_temp.reads(format('select count(*)::text from public.monthly_deliverables where brand_id = %L and month = %L', pg_temp.b(1), pg_temp.m0())),
  pg_temp.want('3,3,0,0,3,0,0,3,3,3,0,0,3,0'), 'the same people as the table''s own policy');
select is(pg_temp.val('tl', format('select string_agg(right(sow_item_id::text, 2), '' '' order by sow_item_id) from public.brand_deliverables(%L, 1) where can_correct', pg_temp.b(1)))
  || ' ' || coalesce(pg_temp.val('am', format('select string_agg(right(sow_item_id::text, 2), '' '') from public.brand_deliverables(%L, 1) where can_correct', pg_temp.b(1))), 'none'),
  '10 12 none', 'and says who may correct a line');
select is(pg_temp.reads(format('select count(*)::text from public.sow_lines_to_link(%L)', pg_temp.b(1))),
  pg_temp.want('3,3,3,3,3,0,0,3,3,3,0,0,3,0'), 'the lines to choose from: of the SOWs one can see, without the line taken off');
select is(pg_temp.val('am', format('select string_agg(right(id::text, 2), '' '') from public.sow_lines_to_link(%L)', pg_temp.b(2))), '20', 'and only the version in force today or later');
select is((select count(*)::int from pg_proc p, unnest(p.proargnames) a where p.proname in ('brand_deliverables', 'sow_lines_to_link') and a ~ '(value|fee|price|amount|paise|cost)'), 0, 'no prices');

select * from finish();
rollback;
