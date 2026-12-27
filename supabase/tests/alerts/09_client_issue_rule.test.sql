-- P2-T07: the alert rule client_issue_sla (docs/02 F14, docs/03 §5): raised once at the due time, told to the
-- issue's owner, climbs to the brand's Account Manager and then the delivery head, clears on the answer; and
-- the two escalation targets it adds. Fictional rows only, inside a rolled-back transaction.
begin;
select plan(62);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('client_issue_sla_hours', '{"critical": 2, "high": 4, "medium": 9, "low": 18}')) v(key, value) where s.key = v.key;
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social
-- media), 10 emp (social media), 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
-- One value read as that person.
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.live(n int) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = 'client_issue_sla:77000000-0000-4000-8000-00000000000' || n
    and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(n int, k text) returns text language sql stable as $$
  select coalesce(string_agg(right(x.recipient_id::text, 2) || ' ' || x.priority, ', ' order by x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id
  where a.dedupe_key = 'client_issue_sla:77000000-0000-4000-8000-00000000000' || n and x.kind = k;
$$;
-- The engine for this rule, at a time in India.
create function pg_temp.run(t text) returns text language sql as $$
  select (r ->> 'raised') || ' raised, ' || (r ->> 'cleared') || ' cleared'
  from alerts.run('15m', t::timestamp at time zone 'Asia/Kolkata', 'client_issue_sla') r;
$$;

-- Monday 1 February 2027, office hours 09:30 to 18:30.
--   1  demo-foods, critical, owner the Employee, Social media (Agency): due 12:00
--   2  demo-foods, low: due Wednesday 10:00
--   3  demo-foods, critical, no owner, no department: due 12:00, the AM's
--   4  placeholder-fitness, critical, the form's defaults (owner the AM, no department): due 12:00
-- Live contract lines (seed: the Digital Marketing Head heads the Agency unit, the Operations Head oversees
-- all four; a head opens the brands with a line of theirs):
--   sample-skincare (3) Studio, and an Agency line that ended; mock-motors (4) Agency and Tech;
--   placeholder-fitness (5) Agency; demo-foods (1) and brand 2 none
insert into public.contracts (id, brand_id, pricing_model, status, start_on)
select ('7c000000-0000-4000-8000-00000000000' || n)::uuid, pg_temp.b(n), 'retainer', 'active', '2026-01-01' from unnest('{3,4,5}'::int[]) n;
insert into public.contract_services (contract_id, service_id, end_on)
select ('7c000000-0000-4000-8000-00000000000' || v.b)::uuid, s.id, v.ends
from (values (3, 'video_production', null), (3, 'social_media', current_date - 10), (4, 'social_media', null),
             (4, 'web_development', null), (5, 'social_media', null)) v(b, code, ends)
join public.services s on s.code = v.code;
insert into public.client_issues (id, brand_id, raised_on, summary, severity, owner_id, department_id)
select ('77000000-0000-4000-8000-00000000000' || v.n)::uuid, pg_temp.b(v.b), '2027-02-01 10:00+05:30', 'ZQXSECRET summary', v.s::public.severity,
       pg_temp.p(v.o), pg_temp.dept(v.d)
from (values (1, 1, 'critical', 10, 'social_media'), (2, 1, 'low', 10, null), (3, 1, 'critical', null, null),
             (4, 5, 'critical', 8, null)) v(n, b, s, o, d);

select is((select bucket || ' ' || array_to_string(first_also, ',') from alerts.rules() where code = 'client_issue_sla'), '15m ', 'runs every 15 minutes');
select is(alerts.ladder_problem(alerts.ladder('client_issue_sla')), null, 'its ladder is valid');
select is(pg_temp.run('2027-02-01 11:59'), '0 raised, 0 cleared', 'nothing before the due time');
select is(pg_temp.run('2027-02-01 12:00'), '3 raised, 0 cleared', 'raised at the due time; the low one is not due');
select is(pg_temp.run('2027-02-01 12:15'), '0 raised, 0 cleared', 'one open episode per issue');
select is((select row(right(owner_id::text, 2), severity, title, detail, link_path, record_type, brand_id = pg_temp.b(1), department_id = pg_temp.dept('social_media'))::text from pg_temp.live(1)),
  '(10,high,"Client issue not answered in time","Raised 01 Feb 10:00, answer due 01 Feb 12:00. Waiting on Jai T..",/brands/b0000000-0000-4000-8000-000000000001,client_issue,t,t)',
  'the alert is the owner''s, names the times and the person, and links the brand by id');
select is((select link_query ~ 'issue=77000000-0000-4000-8000-000000000001' from pg_temp.live(1)), true, 'and the issue');
select is((select right(owner_id::text, 2) from pg_temp.live(3)), '08', 'no owner: the brand''s Account Manager');
select is(pg_temp.told(1, 'alert_raised'), '10 high', 'only the owner is told at first');
select is((select count(*)::int from public.alerts where rule_code = 'client_issue_sla' and concat_ws(' ', title, detail, link_path, link_query) ~* 'ZQXSECRET|demo|foods|critical'), 0,
  'the text names neither the client, the summary nor the severity');

-- ---------------------------------------------------------------- who reads it; the ladder
select is(pg_temp.val(pg_temp.p(4), $q$ select count(*)::text from public.alerts where rule_code = 'client_issue_sla' $q$), '1', 'the Operations Head reads the one on a brand with a line of the Agency (Q-35), not those on a brand without a line');
select pg_temp.run('2027-02-01 16:29') is not null;
select is(pg_temp.told(1, 'alert_escalated'), '', 'not escalated before half a working day');
select pg_temp.run('2027-02-01 16:30') is not null;
select is(pg_temp.told(1, 'alert_escalated'), '08 high', 'half a working day: the brand''s Account Manager');
select is(pg_temp.told(3, 'alert_escalated'), '', 'nobody more when the Account Manager owns it');
-- Issue 1's and 3's brand is opened to the Digital Marketing Head; it has no line, so it is not open to the Operations Head.
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(1), pg_temp.p(3), 'reviewer', '2026-01-01');
select pg_temp.run('2027-02-02 12:00') is not null;
select is(pg_temp.told(1, 'alert_escalated'), '03 high, 08 high', 'one working day, an Agency department: the Digital Marketing Head, who can open the brand');
select is(pg_temp.told(3, 'alert_escalated'), '03 high', 'no department, no owner, no contract line: the head who can open the brand');
select is(pg_temp.told(4, 'alert_escalated'), '03 high', 'logged with the form''s defaults on an Agency brand: the Digital Marketing Head, not the Business Head');
select is(pg_temp.val(pg_temp.p(4), $q$ select count(*)::text from public.alerts where rule_code = 'client_issue_sla' $q$), '1',
  'the Operations Head gets no alert they cannot open, before or after it escalates');
select is((select count(*)::int from public.notifications x join public.alerts a on a.id = x.alert_id
           where a.rule_code = 'client_issue_sla' and not threads.person_sees(x.recipient_id, 'brand', a.brand_id, null)), 0,
  'everyone told can open the brand the link leads to');
select is((select right(owner_id::text, 2) || ' ' || escalation_level from pg_temp.live(1)), '10 2', 'the owner stays the owner');

-- ---------------------------------------------------------------- clearing
update public.client_issues set status = 'responded', responded_at = '2027-02-02 12:05+05:30' where id = '77000000-0000-4000-8000-000000000001';
update public.client_issues set status = 'cancelled' where id = '77000000-0000-4000-8000-000000000003';
select is(pg_temp.run('2027-02-02 12:15'), '0 raised, 2 cleared', 'answered or cancelled: cleared by the next run');
select is((select state || ' ' || resolution_note from public.alerts where record_id = '77000000-0000-4000-8000-000000000001'),
  'auto_resolved Cleared: the client was answered, or the issue was cancelled or given more time.', 'with the rule''s note');
update public.client_issues set status = 'resolved', resolved_at = '2027-02-02 12:10+05:30' where id = '77000000-0000-4000-8000-000000000001';
-- Reopened on Tuesday at 12:15 (the trigger writes the real time, so the test moves it): critical, due 14:15.
update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000001';
update public.client_issues set reopened_at = '2027-02-02 12:15+05:30', due_at = private.client_issue_due('2027-02-02 12:15+05:30', severity)
where id = '77000000-0000-4000-8000-000000000001';
select is(pg_temp.run('2027-02-02 14:00'), '0 raised, 0 cleared', 'an issue reopened after an answer has its new response time first');
select is(pg_temp.run('2027-02-02 14:15'), '1 raised, 0 cleared', 'and then alerts again');
-- Issue 3 was cancelled without an answer, at level 2: reopening undoes that.
update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000003';
select is(pg_temp.run('2027-02-02 14:30'), '0 raised, 0 cleared', 'cancelled, never answered, reopened: no new alert');
select is((select count(*) || ' ' || min(state::text || ' level ' || escalation_level || to_char(first_seen_at at time zone 'Asia/Kolkata', ' DD HH24:MI') || coalesce(resolution_note, ''))
           from public.alerts where record_id = '77000000-0000-4000-8000-000000000003'), '1 open level 2 01 12:00', 'the same alert goes on, with its level and its time');
select is((select e.note from public.alert_events e join public.alerts a on a.id = e.alert_id
           where a.record_id = '77000000-0000-4000-8000-000000000003' and e.kind = 'reopened'), 'The issue is open again with the same due time.', 'its history says why');
select is(pg_temp.told(3, 'alert_escalated'), '03 high', 'nobody is told of an escalation twice');
select is((select count(*)::int from public.notifications x join public.alerts a on a.id = x.alert_id
           where a.record_id = '77000000-0000-4000-8000-000000000003' and x.title like 'Still open: %' and x.recipient_id = pg_temp.p(8)), 1, 'its owner is told once that it is still open');
select is(pg_temp.run('2027-02-02 14:45'), '0 raised, 0 cleared', 'and it stays that one alert');
select is((select detail || ' level ' || escalation_level from pg_temp.live(1)), 'Reopened 02 Feb 12:15, answer due 02 Feb 14:15. Waiting on Jai T.. level 0',
  'a new episode, from the time it was reopened');
select is(pg_temp.run('2027-02-03 10:00'), '1 raised, 0 cleared', 'the low one after two working days');
update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000004';
select is((select count(*)::int from alerts.rule_client_issue_sla('2027-02-02 12:45+05:30') where record_id = '77000000-0000-4000-8000-000000000004'), 0,
  'a severity with more time takes it off the list');

-- ---------------------------------------------------------------- the targets
select is(alerts.targets_on_brand('{delivery_head}', pg_temp.p(9), null, pg_temp.b(1)), array[pg_temp.p(3)], 'delivery_head: from the owner''s department when the alert has none');
select is(alerts.targets_on_brand('{delivery_head}', pg_temp.p(9), pg_temp.dept('studio'), pg_temp.b(1)), array[pg_temp.p(3)], 'delivery_head: Studio is the Operations Head''s, who cannot open this brand: the Digital Marketing Head, who can');
-- The Account Manager owns it, a shared function: the brand's live contract lines decide.
create function pg_temp.head(o int, d text, b int) returns text language sql volatile as $$
  select string_agg(right(x::text, 2), ',' order by x) from unnest(alerts.targets_on_brand('{delivery_head}', pg_temp.p(o), pg_temp.dept(d), pg_temp.b(b))) x;
$$;
select is(pg_temp.head(8, null, 5), '03', 'lines: only Agency, the Digital Marketing Head');
select is(pg_temp.head(8, null, 3), '04', 'lines: only Studio (the Agency line ended), the Operations Head');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(3), pg_temp.p(3), 'reviewer', '2026-01-01');
select is(pg_temp.head(8, null, 3), '04', 'also when the Digital Marketing Head can open the brand too');
select is(pg_temp.head(8, null, 4), '03', 'lines: both, the Digital Marketing Head first');
select is(pg_temp.head(8, null, 2), '02', 'neither head can open the brand: the Business Head');
select is(pg_temp.head(8, 'studio', 4), '04', 'the issue''s department comes before the lines');
select is(pg_temp.head(8, 'finance', 3), '04', 'a department of a shared function decides nothing: the lines do');
update public.people set department_id = pg_temp.dept('tech') where id = pg_temp.p(10);
select is(pg_temp.head(10, null, 4), '04', 'the owner''s delivery department comes before the lines');
select is(pg_temp.head(10, 'social_media', 4), '03', 'and after the issue''s own department');
select is(pg_temp.head(3, null, 4), '04', 'the head owns the issue: the other head who can open the brand');
select is(pg_temp.head(3, null, 5), '04', 'the same on a brand with only an Agency line, which the Operations Head opens too (Q-35)');
select is(alerts.targets_on_brand('{delivery_head}', pg_temp.p(9), null, null), '{}'::uuid[], 'no brand: nobody');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(1), pg_temp.p(4), 'reviewer', '2026-01-01');
select is(alerts.targets_on_brand('{delivery_head}', pg_temp.p(9), pg_temp.dept('studio'), pg_temp.b(1)), array[pg_temp.p(4)], 'and the Operations Head when they can');
select is(alerts.targets_on_brand('{delivery_head}', pg_temp.p(4), pg_temp.dept('studio'), pg_temp.b(1)), array[pg_temp.p(3)], 'never the owner, and never nobody');
select is(alerts.targets('{delivery_head,account_manager}', pg_temp.p(9), null), '{}'::uuid[], 'alerts.targets, which decides who may read an escalated alert, knows neither');
select is((select array_agg(x order by x) from unnest(alerts.targets_on_brand('{account_manager,manager}', pg_temp.p(9), null, pg_temp.b(1))) x),
  array[pg_temp.p(3), pg_temp.p(8)], 'account_manager joins the other targets of a step');
select is(alerts.targets_on_brand('{manager}', pg_temp.p(9), null, pg_temp.b(1)), alerts.targets('{manager}', pg_temp.p(9), null), 'and is added only when a step names it');

-- ---------------------------------------------------------------- an Account Manager who cannot act
-- Issue 4, placeholder-fitness, is the Account Manager's own; the Digital Marketing Head's step comes later.
create function pg_temp.lead() returns text language sql volatile as $$
  select (select right(owner_id::text, 2) from alerts.rule_client_issue_sla('2027-02-05 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000004')
         || ' ' || (select string_agg(right(x::text, 2), ',') from unnest(alerts.targets_on_brand('{account_manager}', pg_temp.p(9), null, pg_temp.b(5))) x);
$$;
select is(pg_temp.lead(), '08 08', 'the Account Manager');
update public.people set auth_user_id = null where id = pg_temp.p(8);
select is(pg_temp.lead(), '05 05', 'who has no login: at once the Head of Sales, as owner and as first step');
update public.people set auth_user_id = id, role = 'employee' where id = pg_temp.p(8);
select is(pg_temp.lead(), '05 05', 'who no longer opens the brand: the same');
update public.people set auth_user_id = null where role = 'sales_head';
select is(pg_temp.lead(), '02 02', 'nor has the Head of Sales a login: the Business Head');
update public.people set auth_user_id = id where role = 'sales_head';
update public.people set role = 'account_manager' where id = pg_temp.p(8);

-- ---------------------------------------------------------------- the owner has left
update public.brand_members set to_date = current_date - 1 where person_id = pg_temp.p(10) and brand_id = pg_temp.b(1);
select is((select string_agg(right(owner_id::text, 2), ',') from alerts.rule_client_issue_sla('2027-02-03 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000002'), '08',
  'an owner who left the brand cannot open it: the Account Manager');
update public.people set exit_on = current_date - 1 where id = pg_temp.p(10);
select is((select string_agg(right(owner_id::text, 2), ',') from alerts.rule_client_issue_sla('2027-02-03 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000002'), '08',
  'an owner without access: the brand''s Account Manager');
update public.people set exit_on = current_date - 1 where id = pg_temp.p(8);
select is((select string_agg(right(owner_id::text, 2), ',') from alerts.rule_client_issue_sla('2027-02-03 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000002'), '05',
  'and when the Account Manager has left too: the Head of Sales');
update public.people set exit_on = current_date - 1 where role = 'sales_head';
select is((select string_agg(right(owner_id::text, 2), ',') from alerts.rule_client_issue_sla('2027-02-03 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000002'), '02',
  'no Head of Sales either: the Business Head, so the issue still alerts');
update public.people set exit_on = current_date - 1 where role = 'business_head';
select is((select string_agg(right(owner_id::text, 2), ',') from alerts.rule_client_issue_sla('2027-02-03 10:00+05:30') where record_id = '77000000-0000-4000-8000-000000000002'), '01',
  'and at last the Founder');
select is(pg_temp.head(8, null, 2), '01', 'the delivery head''s step too');

select * from finish();
rollback;
