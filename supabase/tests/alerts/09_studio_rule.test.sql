-- P3-T08: studio_item_late (20261225181000): raise, dedupe, resolve, escalate, who sees it, and no title in
-- the text (docs/02 F13, docs/03 §5). Due Mon 1 Mar 2027; the rule looks from Tue 2 Mar 09:00 IST (03:30 UTC).
begin;
select plan(18);
-- The 14 seeded people get a login (auth_user_id = id), so notify() can tell them and act can act.
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh (reaches Studio by a unit grant), 05 hos, 06 exec,
-- 07 ops, 08 am (b1 to b6), 09 tl (social media), 10 emp (social media; on b1), 11 hr, 12 talent, 13 fin,
-- 14 admin. The seed has nobody in Studio, so two fictional fixtures: 91 the Studio Team Lead, 92 a Studio
-- employee under them.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(91), 'studio.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', pg_temp.p(2)),
             (pg_temp.p(92), 'studio.emp@kigantoglobal.test', 'Priya Fixture', 'Priya F.', 'employee', pg_temp.p(91)))
     as v(id, mail, name, short, role, boss)
join public.departments d on d.code = 'studio';
update public.departments set lead_person_id = pg_temp.p(91) where code = 'studio';

-- One statement as that person, kept: 'done <rows>', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'done ' || n;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.it(n int) returns uuid language sql immutable as $$
  select ('29000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.run(t timestamptz) returns void language sql as $$
  select null::void from alerts.run('daily', t, 'studio_item_late');
$$;
create function pg_temp.k(n int) returns text language sql immutable as $$ select 'studio_item_late:' || pg_temp.it(n) $$;
create function pg_temp.live(n int) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = pg_temp.k(n) and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.episodes(n int) returns int language sql stable as $$
  select count(*)::int from public.alerts where dedupe_key = pg_temp.k(n);
$$;
-- Who was told: "<kind> <person nn>", by kind then person.
create function pg_temp.told(n int) returns text language sql stable as $$
  select coalesce(string_agg(x.kind || ' ' || right(x.recipient_id::text, 2), ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = pg_temp.k(n);
$$;
create function pg_temp.sees(p int, n int) returns int language plpgsql as $$
declare
  v_key text := pg_temp.k(n);
  r int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into r from public.alerts where dedupe_key = v_key;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;

-- 1 late, 2 delivered, 3 cancelled, 4 due today, 5 late and owned by the Team Lead, 6 late, its owner has left.
insert into public.studio_items (id, brand_id, type, title, stage, owner_id, due_on, delivered_on, brief_ready) values
  (pg_temp.it(1), 'b0000000-0000-4000-8000-000000000001', 'photo', 'HIDDENTITLE one', 'edit', pg_temp.p(92), '2027-03-01', null, true),
  (pg_temp.it(2), 'b0000000-0000-4000-8000-000000000001', 'photo', 'Done', 'delivered', pg_temp.p(92), '2027-03-01', '2027-03-01', true),
  (pg_temp.it(3), 'b0000000-0000-4000-8000-000000000001', 'photo', 'Off', 'cancelled', pg_temp.p(92), '2027-03-01', null, false),
  (pg_temp.it(4), 'b0000000-0000-4000-8000-000000000001', 'photo', 'Today', 'edit', pg_temp.p(92), '2027-03-02', null, true),
  (pg_temp.it(5), 'b0000000-0000-4000-8000-000000000001', 'design', 'Lead', 'brief', pg_temp.p(91), '2027-03-01', null, false),
  (pg_temp.it(6), 'b0000000-0000-4000-8000-000000000001', 'design', 'Left', 'brief', pg_temp.p(10), '2027-03-01', null, false);
update public.people set employment_status = 'exited' where id = pg_temp.p(10);

select is((select a.severity::text || ' ' || r.bucket from alerts.rules() r join public.alert_rules a on a.code = r.code where r.code = 'studio_item_late'),
  'medium daily', 'registered: medium, daily (spec A)');
select pg_temp.run('2027-03-02 02:30+00');
select is(pg_temp.episodes(1), 0, '08:00 IST the day after: not yet (spec: Daily 09:00)');
select pg_temp.run('2027-03-02 03:30+00');
select is((select state::text || ' ' || right(owner_id::text, 2) || ' ' || severity || ' ' || record_type || ' ' || title || ' | ' || detail || ' | ' || link_path from pg_temp.live(1)),
  'open 92 medium studio_item Studio item late: due Mon 01 Mar | Owner Priya F., stage edit. | /studio/29000000-0000-4000-8000-000000000001',
  '09:00 IST: raised for the owner, linking to the item');
select is(array[pg_temp.episodes(2), pg_temp.episodes(3), pg_temp.episodes(4)], '{0,0,0}'::int[], 'not for a delivered or cancelled item, nor one due today');
select is((select right(owner_id::text, 2) from pg_temp.live(6)), '91', 'the owner has left: the Studio Team Lead has it');
select is(pg_temp.told(1), 'alert_raised 92', 'the owner is told');
select is((select count(*)::int from public.alerts a left join public.alert_events e on e.alert_id = a.id
           where concat(a.title, a.detail, a.link_path, a.link_query, e.note) like '%HIDDENTITLE%'), 0, 'the item''s title is not in the alert');
select is(array[pg_temp.sees(92, 1), pg_temp.sees(91, 1), pg_temp.sees(8, 1), pg_temp.sees(2, 1), pg_temp.sees(7, 1), pg_temp.sees(11, 1)],
  '{1,1,1,1,0,0}'::int[], 'seen by the owner, their lead, the brand''s AM and the BH; not Sales Ops or HR');
select pg_temp.run('2027-03-02 04:30+00');
select is(pg_temp.episodes(1), 1, 'dedupe: the next run opens no second alert');
select pg_temp.run('2027-03-03 03:29+00');
select is((select escalation_level from pg_temp.live(1)), 0, 'under a day: no escalation');
select pg_temp.run('2027-03-03 03:30+00');
select is((select escalation_level from pg_temp.live(1)), 1, 'after 1 day: level 1');
select is(pg_temp.told(1), 'alert_escalated 91, alert_raised 92', 'the Studio Team Lead is told');
select is((select escalation_level::text from pg_temp.live(5)) || ' ' || pg_temp.told(5), '1 alert_escalated 02, alert_raised 91',
  'when the Team Lead owns it, level 1 goes to their manager');
select pg_temp.run('2027-03-05 03:30+00');
select is((select escalation_level from pg_temp.live(1)), 2, 'after 3 days: level 2');
select is(pg_temp.told(1), 'alert_escalated 04, alert_escalated 91, alert_raised 92', 'the Operations Head is told');
-- Date moved: clears. Late again after the new date: a new episode. Delivered: clears.
update public.studio_items set due_on = '2027-03-08' where id = pg_temp.it(1);
select pg_temp.run('2027-03-05 04:30+00');
select is((select state::text || ' ' || resolution_note from public.alerts where dedupe_key = pg_temp.k(1)),
  'auto_resolved Cleared: the item was delivered or cancelled, or its due date moved.', 'moving the due date clears it');
select pg_temp.run('2027-03-09 03:30+00');
select is(pg_temp.episodes(1), 2, 'late again: a new episode');
update public.studio_items set stage = 'delivered', delivered_on = '2027-03-09' where id = pg_temp.it(1);
select pg_temp.run('2027-03-10 03:30+00');
select is((select count(*)::int from public.alerts where dedupe_key = pg_temp.k(1) and state = 'auto_resolved'), 2, 'delivering clears it');

select * from finish();
rollback;
