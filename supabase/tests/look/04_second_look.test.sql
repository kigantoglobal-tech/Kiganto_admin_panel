-- P5-FIX, second look (20261228097000_53_second_look): a request for a new ad that ends without one, the weekly summaries
-- of the home by who led then, and the two calls for a list against the single questions. Fictional rows, rolled back.
begin;
select plan(25);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('54000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.val(n int, q text, p_undo boolean default false) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute q into res;
    if p_undo then raise exception using errcode = 'XT001'; end if;
  exception when sqlstate 'XT001' then res := 'ok'; when others then res := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.roles(q text, p_undo boolean default false) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(n, q, p_undo), '-'), ' ' order by n) from generate_series(1, 14) n $$;

-- The Account Manager (8) asked Studio, which the Operations Head (4) leads here; the Team Lead (9) leads social media.
set local session_replication_role = replica;
update public.departments set lead_person_id = pg_temp.p(4) where code = 'studio';
insert into public.ad_accounts (id, brand_id, platform, external_id, name, connection_status) select pg_temp.x(1), id, 'meta', '5454', 'L54', 'connected' from public.brands order by id limit 1;
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name) select pg_temp.x(n), pg_temp.x(1), '54' || n, 'L54 ad ' || n from generate_series(2, 4) n;
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id, accepted_by, accepted_at)
select pg_temp.x(n), pg_temp.dept('social_media'), pg_temp.dept('studio'), (select id from public.brands order by id limit 1), pg_temp.p(8), '2030-01-10', s::public.handoff_status, c,
       case when s = 'accepted' then pg_temp.p(4) end, case when s = 'accepted' then now() end
from (values (11, 'accepted', pg_temp.x(2)), (12, 'requested', pg_temp.x(3)), (13, 'accepted', null::uuid), (14, 'done', pg_temp.x(4))) v(n, s, c);
set local session_replication_role = origin;

create function pg_temp.end_it(n int, r text default 'The ad was stopped') returns text language sql immutable as $$ select format('select public.end_ad_request(%L, %L)::text', pg_temp.x(n), r) $$;
select is(pg_temp.roles(pg_temp.end_it(11), true), 'ok ok ok ok 42501 42501 42501 ok ok 42501 42501 42501 42501 42501',
  'ended by who asked, the heads and leads of the two departments, the Founder and the Business Head; by nobody else');
select is(pg_temp.val(8, pg_temp.end_it(13)) || ' ' || pg_temp.val(8, pg_temp.end_it(14)) || ' ' || pg_temp.val(8, pg_temp.end_it(99)), '22023 22023 42501', 'not a handoff without an ad, not one that is done, not one that is not there');
select is(pg_temp.val(8, pg_temp.end_it(11, '  ')) || ' ' || pg_temp.val(8, pg_temp.end_it(11, repeat('x', 501))), '22023 22023', 'only with a reason, of at most 500 characters');
select is(pg_temp.val(1, format('insert into public.handoffs (from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id) select from_department_id, to_department_id, brand_id, %L, due_on, ''requested'', ad_creative_id from public.handoffs where id = %L returning ''new''', pg_temp.p(1), pg_temp.x(11))),
  '23505', 'while it is open, the same ad cannot be asked for');
select is(pg_temp.val(8, pg_temp.end_it(11)), '', 'whoever asked ends it');
select is((select concat_ws(' | ', status, decline_reason, accepted_by = pg_temp.p(4)) from public.handoffs where id = pg_temp.x(11)), 'declined | No longer needed: The ad was stopped | t', 'the reason stands with it, and who had accepted it stays');
select is(pg_temp.val(8, pg_temp.end_it(11)), '22023', 'once');
select is(pg_temp.val(1, format('insert into public.handoffs (from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id) select from_department_id, to_department_id, brand_id, %L, due_on, ''requested'', ad_creative_id from public.handoffs where id = %L returning ''new''', pg_temp.p(1), pg_temp.x(11))),
  'new', 'then the same ad can be asked for again');
select is(pg_temp.val(4, format('update public.handoffs set status = ''declined'', decline_reason = ''x'' where id = %L returning ''ok''', pg_temp.x(13))), '42501', 'without this function an accepted handoff still does not end as declined');
select is(pg_temp.val(4, pg_temp.end_it(12)), '', 'Studio ends one it has not accepted, too');

-- ---- on time or not (BH-03)
create function pg_temp.counted() returns text language sql as $$
  select string_agg(right(f.source_ids[1]::text, 2) || ' ' || coalesce(f.num::text, '-'), ', ' order by f.source_ids[1]) from unnest(kpi.handoff_facts('2031-02-01', '2031-02-28')) f where f.source_ids[1]::text like '54000000%' $$;
set local session_replication_role = replica;
update public.handoffs set due_on = '2031-02-10' where id in (pg_temp.x(12), pg_temp.x(13), pg_temp.x(14));
update public.handoffs set status = 'declined', decline_reason = 'Busy', ad_creative_id = null where id = pg_temp.x(14);
set local session_replication_role = origin;
select is(pg_temp.counted(), '12 0, 13 1, 14 0', 'one that nobody needed (11) counts neither for nor against accepting in time; one that was declined does, also by the head of both sides (12)');

-- Closed by Studio itself, by its Team Lead: a decline, and one it had accepted counts by that day. The mark, not the words, says it.
set local session_replication_role = replica;
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, employment_status, created_at)
select pg_temp.p(90), pg_temp.p(90), 'l54.studio@kigantoglobal.test', 'L54 Studio lead', 'team_lead', d.unit_id, d.id, 'active', '2020-01-01' from public.departments d where d.code = 'studio';
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name) select pg_temp.x(n), pg_temp.x(1), '54' || n, 'L54 ad ' || n from generate_series(31, 36) n;
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id, accepted_by, accepted_at)
select pg_temp.x(n), pg_temp.dept('social_media'), pg_temp.dept('studio'), (select id from public.brands order by id limit 1), pg_temp.p(8), '2031-03-10', s::public.handoff_status, pg_temp.x(n), case when a is not null then pg_temp.p(90) end, a::timestamptz
from (values (31, 'requested', null), (32, 'accepted', '2031-03-09 10:00+05:30'), (33, 'accepted', '2031-03-12 10:00+05:30'), (34, 'requested', null), (35, 'requested', null), (36, 'requested', null)) v(n, s, a);
set local session_replication_role = origin;
select is(array[pg_temp.val(90, pg_temp.end_it(31)), pg_temp.val(90, pg_temp.end_it(32)), pg_temp.val(90, pg_temp.end_it(33)), pg_temp.val(8, pg_temp.end_it(34)), pg_temp.val(4, pg_temp.end_it(35)),
    pg_temp.val(90, format('update public.handoffs set status = ''declined'', decline_reason = ''No longer needed: busy'' where id = %L returning ''declined''', pg_temp.x(36)))], '{"","","","","",declined}'::text[], 'Studio, who asked and a head end them, and Studio declines one with the same words');
select is((select string_agg(right(id::text, 2) || case when not_needed then ' not needed' else '' end, ', ' order by id) from public.handoffs where due_on = '2031-03-10'), '31, 32, 33, 34 not needed, 35, 36', 'who asked says that nobody needs it; the Operations Head, who runs both sides and has OPS-02 from it, closes it as a decline');
select is((select string_agg(right(f.source_ids[1]::text, 2) || ' ' || coalesce(f.num::text, '-'), ', ' order by f.source_ids[1]) from unnest(kpi.handoff_facts('2031-03-01', '2031-03-31')) f where f.source_ids[1]::text like '54000000%'),
  '31 0, 32 1, 33 0, 35 0, 36 0', 'closed by Studio before it accepted, by the head of both sides, or with these words, is a decline; accepted in time stays in time, and late stays late; only 34 counts nowhere');
-- Asked by Sales, which the Operations Head does not run: the head of Studio alone does not take it out of the counting.
set local session_replication_role = replica;
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name) select pg_temp.x(n), pg_temp.x(1), '54' || n, 'L54 ad ' || n from generate_series(37, 38) n;
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id)
select pg_temp.x(n), pg_temp.dept('sales'), pg_temp.dept('studio'), (select id from public.brands order by id limit 1), pg_temp.p(5), '2031-04-10', 'requested', pg_temp.x(n) from generate_series(37, 38) n;
set local session_replication_role = origin;
create temp table ended as select pg_temp.val(4, pg_temp.end_it(37)) as oh, pg_temp.val(2, pg_temp.end_it(38)) as bh;
select is((select concat_ws('|', oh, bh) from ended) || '|' || (select string_agg(right(id::text, 2) || ' ' || status || ' ' || not_needed, ', ' order by id) from public.handoffs where due_on = '2031-04-10'),
  '||37 declined false, 38 declined true', 'a head on the receiving side only closes it as a decline; the Business Head says that nobody needs it');
select is(concat_ws(' ', pg_temp.val(8, format('update public.handoffs set not_needed = true where id = %L returning ''done''', pg_temp.x(13))), pg_temp.val(1, format('update public.handoffs set not_needed = false where id = %L returning ''done''', pg_temp.x(34)))), '42501 42501', 'nobody writes the mark by hand');

-- ---- the home
set local session_replication_role = replica;
update public.departments d set lead_person_id = pg_temp.p(9), active = true, created_at = '2020-01-01' where code = 'seo';
update public.people set created_at = '2020-01-01', joined_on = '2020-01-01' where id = pg_temp.p(9);
delete from public.department_summaries;
delete from public.audit_log where table_name = 'departments';
update public.settings set value = '{"weekday": 1, "time": "00:00"}' where key = 'weekly_summary_due';
update public.settings set value = '"2020-01-01"' where key = 'panel_opened_on';
insert into public.audit_log (at, actor_id, action, table_name, record_id, before, after)
select work.weekly_summary_due(date_trunc('week', now() at time zone work.time_zone())::date), pg_temp.p(2), 'update', 'departments', d.id, to_jsonb(d) || '{"lead_person_id": null}', to_jsonb(d) from public.departments d where d.code = 'seo';
set local session_replication_role = origin;
create function pg_temp.seo() returns text language sql as $$
  select pg_temp.val(1, format('select count(*) from private.home_facts(''weekly-summaries'') f where f.record_id = %L and f.key = ''missing''', pg_temp.dept('seo'))) $$;
create function pg_temp.page() returns text language sql as $$
  select pg_temp.val(1, format('select status from public.weekly_summary_board(1) where department_id = %L', pg_temp.dept('seo'))) $$;
select is(pg_temp.page() || ' ' || pg_temp.seo(), 'not_due 0', 'a Team Lead who came after the due time: not due on the page, and not missing on the home');
set local session_replication_role = replica;
update public.audit_log a set before = a.before || jsonb_build_object('lead_person_id', pg_temp.p(9)) where a.table_name = 'departments';
set local session_replication_role = origin;
select is(pg_temp.page() || ' ' || pg_temp.seo(), 'missing 1', 'somebody led then: missing on both');

-- ---- the two lists
set local session_replication_role = replica;
update public.handoffs set status = 'requested', not_needed = false, decline_reason = null, accepted_by = null, accepted_at = null where id = pg_temp.x(12);
set local session_replication_role = origin;
create function pg_temp.single() returns text language sql stable as $$
  select string_agg(right(h.id::text, 2), ',' order by h.id) from public.handoffs h where h.id::text like '54000000%' and h.status in ('requested', 'accepted')
    and public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by,
      case h.status when 'requested' then 'accepted' else 'done' end::public.handoff_status, h.accepted_by, h.accepted_at) $$;
create temp table asked as select pg_temp.roles('select pg_temp.single()') as said;
select is(pg_temp.roles($$ select string_agg(right(x::text, 2), ',' order by x) from public.handoffs_to_move(array(select ('54000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(9, 15) n)) x $$),
  (select said from asked), 'which requests a role may move on: the same as one by one');
select matches((select said from asked), '^12,13 12,13 - 12,13 -', 'the Founder, the Business Head and the lead of Studio may');

insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, status) values
  (pg_temp.x(21), 'internal', 'L54 seen', now() + interval '2 days', now() + interval '49 hours', pg_temp.p(9), 'scheduled'),
  (pg_temp.x(22), 'internal', 'L54 hidden', now() + interval '3 days', now() + interval '73 hours', pg_temp.p(12), 'scheduled');
insert into public.meeting_participants (meeting_id, person_id, required) values (pg_temp.x(21), pg_temp.p(10), true), (pg_temp.x(22), pg_temp.p(12), true) on conflict do nothing;
create temp table ask as select jsonb_agg(jsonb_build_object('from', date_trunc('day', now()) + g * interval '1 day', 'to', date_trunc('day', now()) + (g + 1) * interval '1 day', 'people', jsonb_build_array(pg_temp.p(10), pg_temp.p(12)))) as asks from generate_series(0, 6) g;
grant select on ask to authenticated;
create temp table busy as select pg_temp.roles($$ select md5(string_agg(c::text, '|' order by c::text)) from pg_temp.ask, jsonb_to_recordset(asks) a("from" timestamptz, "to" timestamptz, people uuid[]), public.meeting_conflicts(a."from", a."to", a.people) c $$) as said;
select is(pg_temp.roles($$ select md5(string_agg(c::text, '|' order by c::text)) from pg_temp.ask, public.meetings_busy(asks) c $$), (select said from busy), 'when people are busy: the same as a day at a time');
select cmp_ok((select count(distinct w) from busy, regexp_split_to_table(said, ' ') w), '>=', 2::bigint, 'and not the same for every role: a title only to who may see the meeting');
select is(pg_temp.val(1, 'select count(*) from public.meetings_busy(''[]'')') || ' ' || pg_temp.val(1, 'select count(*) from public.meetings_busy(null)')
  || ' ' || pg_temp.val(1, 'select count(*) from public.meetings_busy((select jsonb_agg(''{}''::jsonb) from generate_series(1, 41)))'), '0 22023 22023', 'nothing asked, no list, too many');
select is(pg_temp.val(1, 'select count(*) from public.handoffs_to_move(array(select gen_random_uuid() from generate_series(1, 201)))'), '22023', 'more than 200 is an error');
select ok(not has_function_privilege('anon', 'public.end_ad_request(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.handoffs_to_move(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.meetings_busy(jsonb)', 'execute'), 'visitors call none of them');
select * from finish();
rollback;
