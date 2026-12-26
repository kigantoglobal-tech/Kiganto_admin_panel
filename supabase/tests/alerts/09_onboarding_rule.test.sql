-- P2-T05: the alert rule onboarding_incomplete (20261226120200_09_alert_rules_onboarding): quiet before its time, raised
-- once to the Account Manager, escalated to the Head of Sales and the delivery Team Lead, cleared when the checklist is
-- done or the deal leaves onboarding, and earlier when the kickoff is near.
begin;
select plan(22);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.did(n int) returns uuid language sql immutable as $$ select ('c2051000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n int) returns text language sql immutable as $$ select 'onboarding_incomplete:' || pg_temp.did(n) $$;
create function pg_temp.run(t timestamptz) returns void language sql volatile as $$
  select null::void from alerts.run('daily', t, 'onboarding_incomplete');
$$;
-- "<live alerts> <all episodes> <owner nn> <severity> <title>" of a deal.
create function pg_temp.a(n int) returns text language sql stable as $$
  select concat_ws(' ', (select count(*) from public.alerts where dedupe_key = pg_temp.k(n) and state = 'open'),
                   (select count(*) from public.alerts where dedupe_key = pg_temp.k(n)),
                   (select right(owner_id::text, 2) || ' ' || severity || ' ' || title from public.alerts where dedupe_key = pg_temp.k(n) and state = 'open'));
$$;
create function pg_temp.told(n int) returns text language sql stable as $$
  select coalesce(string_agg(right(x.recipient_id::text, 2) || ' ' || x.kind, ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = pg_temp.k(n);
$$;
create function pg_temp.close_items(n int, p_but text[] default '{}') returns void language sql volatile as $$
  update public.onboarding_items set status = 'not_applicable', na_reason = 'HIDDENREASON'
  where opportunity_id = pg_temp.did(n) and status = 'pending' and item_code <> all (p_but);
$$;
-- 12:00 IST on a Wednesday: far from midnight, a working day.
create function pg_temp.t(i interval default '0') returns timestamptz language sql immutable as $$ select timestamptz '2027-01-13 12:00+05:30' + i; $$;

-- Three deals in onboarding since then, with a signed SOW for social media (its lead is person 09).
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage, stage_entered_at, won_at)
select pg_temp.did(n), 'OPP-U' || n, 'HIDDENNAME ' || n, 'website', pg_temp.p(6), pg_temp.p(8), 'onboarding', pg_temp.t(), pg_temp.t() from generate_series(1, 4) n;
insert into public.sows (id, opportunity_id, status, start_on, approved_at, signed_on)
select ('74051000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.did(n), 'signed', '2027-02-01', now(), current_date - 1 from generate_series(1, 3) n;
insert into public.sow_items (sow_id, service_id, deliverable)
select s.id, v.id, 'Reels' from public.sows s, public.services v where s.id::text like '74051000%' and v.code = 'social_media';
select private.start_onboarding(pg_temp.did(n)) from generate_series(1, 3) n;

select is((select string_agg(code || ' ' || bucket, ' ') from alerts.registry_onboarding()), 'onboarding_incomplete daily', 'one rule, run daily');

-- ---- more than 7 days
select pg_temp.run(pg_temp.t('7 days'));
select is(pg_temp.a(1), '0 0', 'quiet at exactly 7 days');
select pg_temp.run(pg_temp.t('7 days 1 hour'));
select pg_temp.run(pg_temp.t('7 days 2 hours'));
select is(pg_temp.a(1), '1 1 08 medium Onboarding incomplete: OPP-U1', 'raised once after 7 days, to the Account Manager');
select is((select detail from public.alerts where dedupe_key = pg_temp.k(1)),
  'In onboarding since 13 Jan 12:00. Still open: Commercials, Contacts, Goals, Assets and access, Timeline, Reporting cadence, Kickoff, Final review.', 'it names what is open');
select is((select link_path from public.alerts where dedupe_key = pg_temp.k(1)), '/sales/OPP-U1', 'and opens the deal');
select is(pg_temp.told(1), '08 alert_raised', 'only the Account Manager is told at first');
select pg_temp.run(pg_temp.t('8 days 2 hours'));
select is(pg_temp.told(1), '05 alert_escalated, 08 alert_raised', 'after one more working day the Head of Sales');
create function pg_temp.lead_alert(n int) returns text language sql stable as $$
  select string_agg(concat_ws(' ', right(a.owner_id::text, 2), a.state, a.title, a.record_type,
                              case when a.link_path = '/brands/' || o.brand_id and a.record_id = o.brand_id then 'links to the brand' else a.link_path end), '; ')
  from public.alerts a join public.opportunities o on o.id = pg_temp.did(n) where a.dedupe_key like pg_temp.k(n) || ':%';
$$;
select is(pg_temp.lead_alert(1), '09 open Onboarding incomplete: OPP-U1 brand links to the brand', 'and the delivery Team Lead, with a link to the brand: they cannot open the deal');
select is((select string_agg(right(x.recipient_id::text, 2) || ' ' || x.kind || ' ' || (x.link_path = '/brands/' || o.brand_id)::text, ', ')
           from public.notifications x join public.alerts a on a.id = x.alert_id join public.opportunities o on o.id = pg_temp.did(1) where a.dedupe_key = pg_temp.k(1) || ':' || pg_temp.p(9)),
  '09 alert_raised true', 'the Team Lead is told, once, with that link');
select is((select threads.person_sees(pg_temp.p(9), 'brand', brand_id, null) || ' ' || threads.person_sees(pg_temp.p(9), 'opportunity', id, null) from public.opportunities where id = pg_temp.did(1)), 'true false',
  'which they can open, and the deal they cannot');
select pg_temp.run(pg_temp.t('9 days 2 hours'));
select is(pg_temp.told(1) || ' / ' || (select count(*) from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key like pg_temp.k(1) || ':%'), '05 alert_escalated, 08 alert_raised / 1', 'nobody is told twice');
select is(pg_temp.a(4), '1 1 08 medium Onboarding incomplete: OPP-U4', 'a deal in onboarding without any checklist is late too');

-- ---- cleared
select pg_temp.close_items(1);
select pg_temp.run(pg_temp.t('9 days 3 hours'));
select is(pg_temp.a(1) || ' ' || split_part(pg_temp.lead_alert(1), ' ', 2), '0 1 auto_resolved', 'cleared when every item is done or not applicable, the Team Lead''s too');
update public.opportunities set stage = 'nurture' where id = pg_temp.did(2);
select pg_temp.run(pg_temp.t('9 days 4 hours'));
select is(pg_temp.a(2), '0 1', 'cleared when the deal leaves onboarding');

-- ---- the deal and its brand have different Account Managers (review M-2)
insert into public.people (id, work_email, full_name, role, employment_status, unit_id, department_id)
select 'a2051000-0000-4000-8000-000000000077', 'new.am.t205@kigantoglobal.test', 'New Manager', 'account_manager', 'active', unit_id, department_id from public.people where id = pg_temp.p(8);
update public.opportunities set account_manager_id = 'a2051000-0000-4000-8000-000000000077' where id = pg_temp.did(3);
select pg_temp.run(pg_temp.t('9 days 5 hours'));
select is(pg_temp.a(3) || ' ' || (select (detail like '%The deal and its brand have different Account Managers.')::text from public.alerts where dedupe_key = pg_temp.k(3)),
  '1 1 05 medium Onboarding incomplete: OPP-U3 true', 'M-2: then it is with the Head of Sales, who can name one person on both');
update public.opportunities set account_manager_id = pg_temp.p(8) where id = pg_temp.did(3);
select pg_temp.run(pg_temp.t('9 days 6 hours'));
select is(pg_temp.a(3), '1 1 08 medium Onboarding incomplete: OPP-U3', 'one person on both: it is with them');

-- ---- the kickoff is near (the third deal, as if it had just started)
update public.opportunities set stage_entered_at = pg_temp.t('10 days') where id = pg_temp.did(3);
update public.onboarding_items set due_on = '2027-01-29' where opportunity_id = pg_temp.did(3) and item_code = 'kickoff';
select pg_temp.run(pg_temp.t('13 days'));
select is(pg_temp.a(3), '0 1', 'three days before the kickoff: quiet (the alert of the long onboarding is cleared)');
select pg_temp.run(pg_temp.t('14 days'));
select is(pg_temp.a(3), '1 2 08 medium Onboarding incomplete: OPP-U3', 'two days before it, with items open: a new alert');
select is((select detail like '%Kickoff Fri 29 Jan. Still open: %' from public.alerts where dedupe_key = pg_temp.k(3) and state = 'open'), true, 'with the day of the kickoff');
select pg_temp.close_items(3, '{kickoff,final_review}');
select pg_temp.run(pg_temp.t('14 days 1 hour'));
select is(pg_temp.a(3), '0 2', 'only the kickoff and the review after it are left: nothing is late');

-- ---- no hidden text, and the threshold is data
select is((select count(*)::int from public.alerts where rule_code = 'onboarding_incomplete' and concat_ws(' ', title, detail, link_path, link_query) ~ 'HIDDEN'), 0,
  'the alert never holds the company or a reason');
update public.alert_rules set params = '{"days": 1}' where code = 'onboarding_incomplete';
select is((select count(*)::int from alerts.rule_onboarding_incomplete(pg_temp.t('12 days')) h where h.record_id = pg_temp.did(3)), 1, 'the number of days is the rule''s parameter');

select * from finish();
rollback;
