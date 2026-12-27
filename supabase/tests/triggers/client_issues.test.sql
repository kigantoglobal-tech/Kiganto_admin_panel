-- P2-T07: client issues (docs/02 F14, Q-13): due times by severity across nights, weekends and holidays; who
-- logs, assigns, answers, resolves, reopens and cancels, for all 14 roles; the moves and their times.
-- Fictional rows only, inside a rolled-back transaction.
begin;
select plan(96);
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
-- One statement as that person, kept: 'ok <rows>', or the SQLSTATE and message.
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
    res := 'ok ' || n;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same for each of the 14, always undone: rows, or the SQLSTATE.
create function pg_temp.matrix(q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
  out text := '';
  who text[] := '{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}';
begin
  for i in 1..14 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(i), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q;
      get diagnostics n = row_count;
      raise exception using errcode = 'XT003', message = n::text;
    exception
      when sqlstate 'XT003' then res := sqlerrm;
      when others then res := sqlstate;
    end;
    execute 'reset role';
    out := out || case when i > 1 then ' | ' else '' end || who[i] || ' ' || res;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
create function pg_temp.due(t text, s public.severity) returns text language sql stable as $$
  select to_char(private.client_issue_due(t::timestamp at time zone 'Asia/Kolkata', s) at time zone 'Asia/Kolkata', 'Dy DD HH24:MI');
$$;

-- ---------------------------------------------------------------- Q-13's hours
-- Office hours 09:30 to 18:30, Monday to Saturday. 1 January 2027 is a Friday.
select is((select string_agg(s::text || ' ' || private.client_issue_sla_hours(s), ', ' order by s) from unnest(enum_range(null::public.severity)) s),
          'critical 2, high 4, medium 10, low 20', 'Q-13: 2 and 4 working hours, 1 and 2 working days of 10 hours (Q-12)');
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}'),
  ('client_issue_sla_hours', '{"critical": 2, "high": 4, "medium": 9, "low": 18}')) v(key, value) where s.key = v.key;
select is(pg_temp.due('2027-01-01 10:00', 'critical'), 'Fri 01 12:00', 'critical: 2 working hours the same day');
select is(pg_temp.due('2027-01-01 20:00', 'high'), 'Sat 02 13:30', 'raised in the evening: counts from the next opening');
select is(pg_temp.due('2027-01-02 17:30', 'critical'), 'Mon 04 10:30', 'over the weekend: 1 hour on Saturday, 1 on Monday');
select is(pg_temp.due('2027-01-03 11:00', 'critical'), 'Mon 04 11:30', 'raised on Sunday: counts from Monday');
select is(pg_temp.due('2027-01-02 12:00', 'medium'), 'Mon 04 12:00', 'medium: 1 working day');
select is(pg_temp.due('2027-01-01 10:00', 'low'), 'Mon 04 10:00', 'low: 2 working days');
insert into public.holidays (day, name) values ('2027-01-04', 'T07 holiday') on conflict (day) do nothing;
select is(pg_temp.due('2027-01-02 17:30', 'critical'), 'Tue 05 10:30', 'a holiday after the weekend is skipped too');
select is(pg_temp.due('2027-01-04 11:00', 'high'), 'Tue 05 13:30', 'raised on a holiday: counts from the next working day');
update public.settings set value = '{"critical": 1, "high": "four"}' where key = 'client_issue_sla_hours';
select is((select string_agg(private.client_issue_sla_hours(s)::text, ',' order by s) from unnest(enum_range(null::public.severity)) s),
          '1,4,10,20', 'the setting decides; a missing or malformed value falls back to the Q-13 default');
update public.settings set value = '{"critical": 2, "high": 4, "medium": 9, "low": 18}' where key = 'client_issue_sla_hours';

-- ---------------------------------------------------------------- roles
insert into public.client_issues (id, brand_id, raised_on, summary, severity) values
  ('77000000-0000-4000-8000-000000000001', pg_temp.b(1), now() - interval '40 days', 'T07 issue one', 'high');
select is(pg_temp.matrix($q$ select 1 from public.client_issues where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 1 | emp 1 | hr 0 | talent 0 | fin 1 | admin 0',
  'read: whoever reads the brand');
select is(pg_temp.matrix($q$ insert into public.client_issues (brand_id, raised_on, summary, severity, owner_id)
                             values ('b0000000-0000-4000-8000-000000000001', now(), 'T07 new', 'high', 'a0000000-0000-4000-8000-000000000010') $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'log and assign: the brand''s writers only (docs/04 §3)');
select is(pg_temp.matrix($q$ update public.client_issues set status = 'responded' where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'answer: the brand''s writers only; the Team Lead and the Employee on the brand read');
select is(pg_temp.matrix($q$ update public.client_issues set status = 'resolved' where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'resolve: the same');
select is(pg_temp.matrix($q$ delete from public.client_issues where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'delete: nobody (G-02)');
select is(pg_temp.matrix($q$ select 1 from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  'founder 4 | bh 4 | dmh 0 | oh 0 | hos 4 | exec 0 | ops 0 | am 4 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'who may be named: listed for the brand''s writers only');
select is(has_function_privilege('anon', 'public.client_issue_owners(uuid)', 'execute'), false, 'client_issue_owners: never anon');

-- ---------------------------------------------------------------- logging
select is(pg_temp.act(pg_temp.p(8), $q$ insert into public.client_issues (id, brand_id, raised_on, summary, severity, channel, owner_id, department_id)
  select '77000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', now() - interval '20 days', 'T07 issue two', 'low', 'call',
         'a0000000-0000-4000-8000-000000000010', id from public.departments where code = 'social_media' $q$), 'ok 1', 'the AM logs an issue');
select is((select row(status, due_at = private.client_issue_due(raised_on, 'low'), responded_at, resolved_at)::text from public.client_issues where id = '77000000-0000-4000-8000-000000000002'),
  '(open,t,,)', 'it starts open with its due time');
select is(pg_temp.act(pg_temp.p(8), $q$ insert into public.client_issues (brand_id, raised_on, summary) values ('b0000000-0000-4000-8000-000000000001', now() + interval '1 hour', 'x') $q$),
  '22023: The client cannot have raised it in the future', 'not raised in the future');
select is(pg_temp.act(pg_temp.p(8), $q$ insert into public.client_issues (brand_id, raised_on, summary) values ('b0000000-0000-4000-8000-000000000001', now(), '  ') $q$),
  '22023: Say what the client asked or complained about', 'a summary is needed');
select is(pg_temp.act(pg_temp.p(8), $q$ insert into public.client_issues (brand_id, raised_on, summary, due_at) values ('b0000000-0000-4000-8000-000000000001', now(), 'x', now() + interval '9 days') $q$),
  '42501: client_issues.due_at: worked out from the severity, never typed (docs/02 F14)', 'the due time is never typed');
select is(pg_temp.act(pg_temp.p(8), $q$ insert into public.client_issues (brand_id, raised_on, summary, status, responded_at) values ('b0000000-0000-4000-8000-000000000001', now(), 'x', 'responded', now()) $q$),
  '22023: A new issue starts open; record the answer after logging it', 'a new issue starts open');

-- ---------------------------------------------------------------- assigning
select is(pg_temp.val(pg_temp.p(8), $q$ select string_agg(right(person_id::text, 2), ',' order by person_id) from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  '05,08,09,10', 'may be named: the Head of Sales, the brand''s AM and its members');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set owner_id = 'a0000000-0000-4000-8000-000000000012' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: Pick someone who works on this brand, or add them to the brand first', 'not someone who cannot open the brand');
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(1), pg_temp.p(12), 'observer', current_date - 5);
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date, to_date) values (pg_temp.b(1), pg_temp.p(6), 'executor', current_date - 50, current_date - 30);
select is(pg_temp.val(pg_temp.p(8), $q$ select string_agg(right(person_id::text, 2), ',' order by person_id) from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  '05,08,09,10', 'nor an observer, nor someone whose membership ended');
-- A Portal Admin on the brand, and a department lead whose role opens no brand (Talent), cannot open it.
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (pg_temp.b(1), pg_temp.p(14), 'executor', current_date - 5);
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values ('7c000000-0000-4000-8000-000000000001', pg_temp.b(1), 'retainer', 'active', '2026-01-01');
insert into public.contract_services (contract_id, service_id) select '7c000000-0000-4000-8000-000000000001', id from public.services where code = 'video_production';
update public.departments set lead_person_id = pg_temp.p(12) where code = 'studio';
select is(pg_temp.val(pg_temp.p(8), $q$ select string_agg(right(person_id::text, 2), ',' order by person_id) from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  '05,08,09,10', 'nor a Portal Admin on the brand, nor a department lead who cannot open brands');
update public.departments set lead_person_id = pg_temp.p(4) where code = 'studio';
select is(pg_temp.val(pg_temp.p(8), $q$ select string_agg(right(person_id::text, 2), ',' order by person_id) from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  '04,05,08,09,10', 'the Operations Head who leads Studio may be named');
update public.people set auth_user_id = null where id = pg_temp.p(10);
select is(pg_temp.val(pg_temp.p(8), $q$ select string_agg(right(person_id::text, 2) || case when has_login then '' else ' no login' end, ',' order by person_id) from public.client_issue_owners('b0000000-0000-4000-8000-000000000001') $q$),
  '04,05,08,09,10 no login', 'and the list says who has not signed in yet');
update public.people set auth_user_id = id where id = pg_temp.p(10);
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set owner_id = 'a0000000-0000-4000-8000-000000000009' where id = '77000000-0000-4000-8000-000000000002' $q$),
  'ok 1', 'the AM hands it to the Team Lead on the brand');
select is((select due_at = private.client_issue_due(raised_on, 'low') from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), true,
  'reassigning does not move the due time');

-- ---------------------------------------------------------------- changing before the answer
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'critical' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'the severity can change');
select is((select due_at = private.client_issue_due(raised_on, 'critical') from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), true,
  'and the due time follows it');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set due_at = now() + interval '9 days' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: client_issues.due_at: worked out from the severity, never typed (docs/02 F14)', 'the due time is not edited');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set brand_id = 'b0000000-0000-4000-8000-000000000002' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: An issue stays with its brand; cancel it and log it on the other brand', 'the brand does not change');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set id = '77000000-0000-4000-8000-000000000009' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: client_issues.id: an issue keeps its id', 'nor the id, which would start its alert again');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set responded_at = now() where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: The answer and resolve times change only with the status', 'no answer time without the answer');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low', status = 'responded' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: Change the severity or the time it was raised first, then the status', 'the severity does not change with the answer');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = raised_on - interval '1 day', status = 'cancelled' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: Change the severity or the time it was raised first, then the status', 'nor the time it was raised with any other move');

-- ---------------------------------------------------------------- no more time once it is late
-- Three: critical, raised 20 days ago, so late. Four: raised now, so not late.
insert into public.client_issues (id, brand_id, raised_on, summary, severity) values
  ('77000000-0000-4000-8000-000000000003', pg_temp.b(1), now() - interval '20 days', 'T07 issue three', 'critical'),
  ('77000000-0000-4000-8000-000000000004', pg_temp.b(1), now(), 'T07 issue four', 'critical');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000003' $q$),
  '22023: The time to answer has passed, so this change cannot give the issue more time', 'late: a lower severity gives no more time');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = now() where id = '77000000-0000-4000-8000-000000000003' $q$),
  '22023: The time to answer has passed, so this change cannot give the issue more time', 'nor does a later time it was raised');
select is((select due_at = private.client_issue_due(now() - interval '20 days', 'critical') from public.client_issues where id = '77000000-0000-4000-8000-000000000003'), true, 'its due time stays');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = raised_on - interval '1 day', owner_id = 'a0000000-0000-4000-8000-000000000008', summary = 'T07 issue three, edited' where id = '77000000-0000-4000-8000-000000000003' $q$),
  'ok 1', 'late: the owner, the words and an earlier time can still change');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000004' $q$),
  'ok 1', 'not late: a lower severity is fine');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'cancelled' where id = '77000000-0000-4000-8000-000000000003' $q$), 'ok 1', 'the late one is cancelled');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000003' $q$), 'ok 1', 'and reopened');
select is((select row(status, due_at = private.client_issue_due(raised_on, 'critical'), due_at < now(), reopened_at, earlier_rounds)::text from public.client_issues where id = '77000000-0000-4000-8000-000000000003'),
  '(open,t,t,,)', 'never answered: cancelling and reopening gives no new time, it is still late');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000003' $q$),
  '22023: The time to answer has passed, so this change cannot give the issue more time', 'and a lower severity still gives none');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded' where id = '77000000-0000-4000-8000-000000000003' $q$), 'ok 1', 'answered now');
select is((select responded_at > due_at from public.client_issues where id = '77000000-0000-4000-8000-000000000003'), true, 'the answer is late');
-- Not due yet, logged 2 minutes ago: the time it was raised is not moved past that.
insert into public.client_issues (id, brand_id, raised_on, summary, severity, created_at) values
  ('77000000-0000-4000-8000-000000000005', pg_temp.b(1), now() - interval '10 minutes', 'T07 issue five', 'low', now() - interval '2 minutes');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = now() - interval '1 minute' where id = '77000000-0000-4000-8000-000000000005' $q$),
  '22023: The client raised it before it was logged', 'the time it was raised is not later than when it was logged');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = created_at where id = '77000000-0000-4000-8000-000000000005' $q$), 'ok 1', 'up to that moment it can be corrected');

-- ---------------------------------------------------------------- answer, resolve, reopen
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = raised_on - interval '1 hour' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The answer is after the client raised it and not in the future', 'no answer before the question');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = now() + interval '1 hour' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The answer is after the client raised it and not in the future', 'nor in the future');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = raised_on + interval '1 hour' where id = '77000000-0000-4000-8000-000000000002' $q$),
  'ok 1', 'answered, with the time it happened');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The client was already answered, so the time it was raised and the severity stay as they were', 'a late answer is not made on time by lowering the severity');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: An issue cannot go from responded to open', 'an answered issue does not become unanswered');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'cancelled' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: An issue cannot go from responded to cancelled', 'nor is it cancelled');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'resolved' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'resolved');
select is((select row(responded_at = raised_on + interval '1 hour', resolved_at = now())::text from public.client_issues where id = '77000000-0000-4000-8000-000000000002'),
  '(t,t)', 'the first answer stays; the resolve time is the database''s');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set summary = 'T07 changed' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: This issue is closed; reopen it before changing it', 'a closed issue is frozen');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'reopened');
select is((select row(status, responded_at, resolved_at, reopened_at = now(), due_at = private.client_issue_due(now(), 'critical'))::text
           from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), '(open,,,t,t)',
  'reopening starts a new response time from now, by the severity');
select is((select row(jsonb_array_length(earlier_rounds), (earlier_rounds -> 0 ->> 'opened_at')::timestamptz = raised_on,
                      (earlier_rounds -> 0 ->> 'due_at')::timestamptz = private.client_issue_due(raised_on, 'critical'),
                      (earlier_rounds -> 0 ->> 'responded_at')::timestamptz = raised_on + interval '1 hour',
                      (earlier_rounds -> 0 ->> 'resolved_at')::timestamptz = now(), earlier_rounds -> 0 ->> 'status')::text
           from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), '(1,t,t,t,t,resolved)', 'and the first answer and the earlier times stay on record');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set earlier_rounds = null where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: The earlier rounds of an issue are recorded, never typed', 'nobody rewrites the earlier rounds');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set reopened_at = null where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: The earlier rounds of an issue are recorded, never typed', 'nor the time it was reopened');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set raised_on = raised_on - interval '1 day' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The client was already answered, so the time it was raised and the severity stay as they were', 'nor the time it was raised');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set severity = 'low' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'the severity can change again');
select is((select due_at = private.client_issue_due(now(), 'low') from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), true,
  'and the new due time counts from the reopening');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'cancelled' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The client was already answered, so resolve the issue instead of cancelling it', 'a reopened issue is not cancelled either');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = now() - interval '1 hour' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The answer is after the issue was reopened and not in the future', 'the new answer comes after the reopening');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = reopened_at - interval '1 microsecond' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The answer is after the issue was reopened and not in the future', 'also when it is a moment before');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = date_trunc('minute', reopened_at) - interval '1 minute' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '22023: The answer is after the issue was reopened and not in the future', 'or the minute before');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'responded', responded_at = date_trunc('minute', reopened_at) where id = '77000000-0000-4000-8000-000000000002' $q$),
  'ok 1', 'answered again in the minute it was reopened, as the page sends it: without seconds');
select is((select responded_at = reopened_at from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), true, 'recorded from the reopening on, never before it');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'resolved', responded_at = now() - interval '1 minute' where id = '77000000-0000-4000-8000-000000000002' $q$),
  '42501: The first answer is already recorded and stays', 'the answer of a round is recorded once');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'resolved' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'and resolved again');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'reopened a second time');
select is((select jsonb_array_length(earlier_rounds) from public.client_issues where id = '77000000-0000-4000-8000-000000000002'), 2, 'each round is kept');

-- ---------------------------------------------------------------- telling the owner
-- issue two went from the Employee (at logging) to the Team Lead; nothing since.
create function pg_temp.told() returns text language sql stable as $$
  select coalesce(string_agg(right(recipient_id::text, 2) || ' by ' || right(actor_id::text, 2), ', ' order by recipient_id), '')
  from public.notifications where kind = 'issue_assigned';
$$;
select is(pg_temp.told(), '09 by 08, 10 by 08', 'the person named at logging and the next one are told once each; edits, answers and reopening tell nobody');
select is((select string_agg(distinct concat_ws(' ', title, link_path, link_query), '; ') from public.notifications where kind = 'issue_assigned'),
  'A client issue was assigned to you /brands/b0000000-0000-4000-8000-000000000001 issue=77000000-0000-4000-8000-000000000002', 'with a link to the issue');
select is((select count(*)::int from public.notifications where kind = 'issue_assigned' and concat_ws(' ', title, body, link_path, link_query) ~* 'T07|demo|foods'), 0,
  'naming neither the client nor the summary');
select is((select body ~ '^[^ ]+.* asks you to answer it by [0-9]{2} [A-Z][a-z]{2} [0-9]{2}:[0-9]{2}[.]$' from public.notifications where kind = 'issue_assigned' and recipient_id = pg_temp.p(9)), true,
  'who asks, and by when');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.client_issues set owner_id = 'a0000000-0000-4000-8000-000000000008' where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'the AM takes it');
select is(pg_temp.told(), '09 by 08, 10 by 08', 'nobody is told about their own assignment');
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set owner_id = null where id = '77000000-0000-4000-8000-000000000002' $q$), 'ok 1', 'unassigned');
select is(pg_temp.told(), '09 by 08, 10 by 08', 'nor when nobody is named');
update public.client_issues set owner_id = pg_temp.p(9) where id = '77000000-0000-4000-8000-000000000002';
select is(pg_temp.told(), '09 by 08, 10 by 08', 'an import or a repair tells nobody');

-- answered and solved at once; cancel; reopen a cancelled one
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set status = 'cancelled' where id = '77000000-0000-4000-8000-000000000001' $q$), 'ok 1', 'the Head of Sales cancels one logged by mistake');
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set status = 'resolved' where id = '77000000-0000-4000-8000-000000000001' $q$),
  '22023: An issue cannot go from cancelled to resolved', 'a cancelled issue is reopened first');
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000001' $q$), 'ok 1', 'reopened');
-- As an import may bring it: closed without an answer.
update public.client_issues set status = 'resolved', resolved_at = now() where id = '77000000-0000-4000-8000-000000000001';
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set status = 'open' where id = '77000000-0000-4000-8000-000000000001' $q$), 'ok 1', 'a closed issue is reopened');
select is((select row(reopened_at = now(), due_at = private.client_issue_due(now(), severity), jsonb_array_length(earlier_rounds))::text from public.client_issues where id = '77000000-0000-4000-8000-000000000001'),
  '(t,t,1)', 'closed, not cancelled: a new response time, and the round before is kept');
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set raised_on = raised_on - interval '1 day' where id = '77000000-0000-4000-8000-000000000001' $q$),
  '22023: The issue was reopened, so the time it was raised stays as it was', 'never answered, but reopened: the refusal says so');
select is(pg_temp.act(pg_temp.p(5), $q$ update public.client_issues set status = 'resolved', responded_at = date_trunc('minute', now()) where id = '77000000-0000-4000-8000-000000000001' $q$), 'ok 1', 'answered and solved at once, in the minute it was reopened');
select is((select row(status, responded_at = now(), resolved_at = now())::text from public.client_issues where id = '77000000-0000-4000-8000-000000000001'),
  '(resolved,t,t)', 'both times are set');

select * from finish();
rollback;
