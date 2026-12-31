-- P5 loose ends A, round 3: ending, pausing, resuming and reopening a contract (20261226236000_38_contract_life). Fictional
-- rows in a rolled-back transaction; every day is worked out from today in India.
begin;
select plan(59);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media), 10 emp, 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c6000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(n int default 0) returns date language sql stable as $$ select work.local_date(now()) + n $$;
create function pg_temp.got(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return r; end $$;
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- A step as that person: 'ok' or why not.
create function pg_temp.move(n int, k int, p_move text, p_day date, p_reason text default 'The client left') returns text language plpgsql as $$
declare
  r text := pg_temp.act(n, format('select public.move_contract(%L, %L, %L, %L, %L)', pg_temp.c(k), p_move, p_day, p_reason, (select updated_at from public.contracts where id = pg_temp.c(k))));
begin
  return case when r ~ '^\d{4}-' then 'ok' else r end;
end $$;
-- The same as each of the 14, always undone.
create function pg_temp.all14(k int, p_move text, p_day date) returns text language plpgsql as $$
declare
  r text;
  o text[] := '{}';
begin
  for u in 1..14 loop
    begin
      r := left(pg_temp.move(u, k, p_move, p_day), 5);
      raise exception using errcode = 'XT001', message = r;
    exception when sqlstate 'XT001' then o := o || sqlerrm;
    end;
  end loop;
  return array_to_string(o, ' ');
end $$;
create function pg_temp.state(k int) returns text language sql stable as $$
  select concat_ws(' ', status, coalesce((end_on - pg_temp.d())::text, '-'), 'on ' || (status_on - pg_temp.d()), 'paused ' || (paused_on - pg_temp.d()),
                   case when end_decided_at is not null then 'decided' end, case when ended_at is not null then 'at' end)
  from public.contracts where id = pg_temp.c(k) $$;

insert into public.brands (id, slug, name, kind, status, account_manager_id) values
  ('b6000000-0000-4000-8000-000000000001', 'p5-life', 'P5 Life (fictional)', 'client', 'active', pg_temp.p(8)),
  ('b6000000-0000-4000-8000-000000000002', 'p5-notice', 'P5 Notice (fictional)', 'client', 'notice', pg_temp.p(8));
insert into public.opportunities (id, company_name, contact_name, source, stage, brand_id, account_manager_id, owner_id)
values ('d6000000-0000-4000-8000-000000000001', 'P5 Life', 'Fictional', 'referral', 'active', 'b6000000-0000-4000-8000-000000000001', pg_temp.p(8), pg_temp.p(6));
insert into public.proposals (opportunity_id, status, monthly_value, value, term_months) values ('d6000000-0000-4000-8000-000000000001', 'accepted', 1000000, 12000000, 12);
insert into public.contracts (id, brand_id, opportunity_id, number, pricing_model, status, start_on, monthly_fee, created_at)
select pg_temp.c(n), 'b6000000-0000-4000-8000-000000000001', case when n = 1 then 'd6000000-0000-4000-8000-000000000001'::uuid end, 'P5L-' || n, 'retainer', s::public.contract_status,
       pg_temp.d(-400), 1000000, now() - interval '400 days'
from (values (1, 'active'), (2, 'active'), (3, 'draft'), (4, 'active'), (5, 'active'), (6, 'cancelled')) v(n, s);
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, monthly_fee, created_at) values
  (pg_temp.c(7), 'b6000000-0000-4000-8000-000000000002', 'P5L-7', 'retainer', 'active', pg_temp.d(-400), 1000000, now() - interval '400 days');
insert into public.contract_services (contract_id, service_id) select pg_temp.c(1), s.id from public.services s where s.code = 'social_media';
insert into public.sows (id, opportunity_id, brand_id, contract_id, status, start_on, signed_on, approved_at)
values ('e6000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001', pg_temp.c(1), 'signed', pg_temp.d(-400), pg_temp.d(-401), now() - interval '401 days');
create temp table sow as select to_jsonb(s) as j from public.sows s where s.id = 'e6000000-0000-4000-8000-000000000001';
create temp table told as select count(*) as n from public.notifications;

-- ---- who
select is(pg_temp.all14(1, 'end', pg_temp.d()), 'ok ok 42501 42501 ok 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'the Business Head and the Head of Sales end a contract, as they changed its status before (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(1, 'pause', pg_temp.d()), 'ok ok 42501 42501 ok 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'and pause it (P2-T11: the Founder and the Business Head too)');
select is(array[has_function_privilege('anon', 'public.move_contract(uuid, text, date, text, timestamptz)', 'execute'), has_function_privilege('anon', 'public.contract_history(uuid)', 'execute'),
                has_function_privilege('authenticated', 'private.end_due_contracts(timestamptz)', 'execute'), has_function_privilege('service_role', 'private.end_due_contracts(timestamptz)', 'execute')],
  '{f,f,f,f}', 'nobody without a session does, and the night job is the owner''s');
select is((select not prosecdef from pg_proc where oid = 'public.move_contract(uuid, text, date, text, timestamptz)'::regprocedure), true, 'it runs as the caller, so the policies and guards decide');

-- ---- a last day ahead
select is(pg_temp.move(5, 1, 'end', pg_temp.d(20), 'Contract not renewed'), 'ok', 'the Head of Sales plans the end of a deal''s contract');
select is(pg_temp.state(1), 'active 20 on 20 decided', 'it goes on until that day');
select is(array[private.end_due_contracts(now()), private.end_due_contracts(now() + interval '20 days')], '{0,0}', 'the night job leaves it alone, on the last day itself too');
select is(pg_temp.state(1), 'active 20 on 20 decided', 'nothing changed');
select is(private.end_due_contracts(now() + interval '21 days'), 1, 'the night after the last day it ends');
select is(pg_temp.state(1), 'ended 20 on 20 decided at', 'the status is ended, the last day stays');
select is(private.end_due_contracts(now() + interval '22 days'), 0, 'once');
select is((select to_jsonb(s) from public.sows s where s.id = 'e6000000-0000-4000-8000-000000000001'), (select j from sow), 'the signed SOW is untouched');
-- An end date nobody decided on: a term that runs out waits to be renewed.
update public.contracts set end_on = pg_temp.d(-3) where id = pg_temp.c(4);
select is(private.end_due_contracts(now()), 0, 'a term that ran out does not end the contract');
select is(pg_temp.state(4), 'active -3', 'it stays active, and renewal_due goes on asking');
update public.contracts set end_on = null where id = pg_temp.c(4);

-- ---- taking a planned end back
select is(array[pg_temp.move(5, 2, 'end', pg_temp.d(10)), pg_temp.move(5, 2, 'keep', null, 'They stay after all')], '{ok,ok}', 'a planned end is taken back');
select is(pg_temp.state(2), 'active - on 0', 'and it runs on without an end');
select is(pg_temp.move(5, 2, 'keep', null), 'P0001: No end is planned for this contract.', 'there is nothing more to take back');
select is(array[pg_temp.move(5, 2, 'end', pg_temp.d(10)), pg_temp.act(5, format('update public.contracts set end_on = null where id = %L', pg_temp.c(2)))], '{ok,ok}', 'the last day taken out on another form');
select is(pg_temp.state(2), 'active - on 10', 'takes the plan with it: the job will not end it');

-- ---- today or earlier
select is(pg_temp.move(2, 2, 'end', pg_temp.d()), 'ok', 'a last day of today');
select is(pg_temp.state(2), 'ended 0 on 0 decided at', 'ends it at once');
select is(pg_temp.move(2, 4, 'end', pg_temp.d(-30)), 'ok', 'so does a day that has passed');
select is(pg_temp.state(4), 'ended -30 on -30 decided at', 'from that day');
select is(array[pg_temp.move(5, 5, 'end', pg_temp.d(-401)), pg_temp.move(5, 5, 'end', null), pg_temp.move(5, 5, 'end', pg_temp.d(2000)), pg_temp.move(5, 5, 'end', pg_temp.d(), ' x '),
                pg_temp.move(5, 5, 'end', pg_temp.d(), 'refund to 4000 0000 0000 0002'), pg_temp.move(5, 3, 'end', pg_temp.d()), pg_temp.move(5, 6, 'end', pg_temp.d()), pg_temp.move(5, 2, 'end', pg_temp.d())],
  array['P0001: The last day is before the contract started.', 'P0001: Add the last day.', 'P0001: The last day is more than five years ahead. Check the year.', 'P0001: Give a reason, in 3 to 500 characters.',
        'P0001: This looks like a card, account or PAN number. Leave it out.', 'P0001: Only a contract that is active or paused can be ended.', 'P0001: Only a contract that is active or paused can be ended.',
        'P0001: Only a contract that is active or paused can be ended.'], 'what is refused, in plain words');
select is(pg_temp.act(5, format('select public.move_contract(%L, ''end'', %L, ''The client left'', now() - interval ''1 day'')', pg_temp.c(5), pg_temp.d())), 'P0001: Someone changed this contract after you opened it.', 'an old form changes nothing');

-- ---- reopening
select is(pg_temp.move(5, 4, 'reopen', pg_temp.d(-1), 'By mistake'), 'P0001: The end date has passed already. Choose a later one, or leave it empty.', 'reopened with an end that has passed: refused');
update public.contracts set ended_at = now() - interval '7 days' where id = pg_temp.c(4);
select is(pg_temp.all14(4, 'reopen', null), 'ok ok 42501 42501 ok 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'within 7 days the same two reopen it (P2-T11: the Founder and the Business Head too)');
update public.contracts set ended_at = now() - interval '7 days 1 minute' where id = pg_temp.c(4);
select is(pg_temp.move(5, 4, 'reopen', null, 'By mistake'), 'P0001: This contract ended more than 7 days ago, or before the panel. Make a new contract.', 'later a new contract is needed');
select is(pg_temp.move(5, 2, 'reopen', pg_temp.d(90), 'By mistake'), 'ok', 'reopened with an end of its own');
select is(pg_temp.state(2), 'active 90 on 0', 'it runs again, and nothing ends it but somebody');

-- ---- pause and resume
select is(pg_temp.move(5, 5, 'pause', pg_temp.d(1)), 'P0001: Choose today or an earlier day.', 'a pause is not planned ahead');
select is(pg_temp.move(5, 5, 'pause', pg_temp.d(-2), 'Season over'), 'ok', 'paused from two days ago');
select is(pg_temp.state(5), 'paused - on -2 paused -2', 'paused');
select is(array[pg_temp.move(5, 5, 'pause', pg_temp.d()), pg_temp.move(5, 5, 'resume', pg_temp.d(-3)), pg_temp.move(5, 5, 'resume', pg_temp.d(), 'New season')],
  array['P0001: Only an active contract can be paused.', 'P0001: This day is before the pause began.', 'ok'], 'resumed, from the pause on');
select is(pg_temp.state(5), 'active - on 0', 'it runs again');

-- ---- only through these steps
select is((select string_agg(pg_temp.act(5, format('update public.contracts set %s where id = %L', x.s, pg_temp.c(x.k))), ' | ' order by x.o)
           from (values (1, 5, 'status = ''ended'''), (2, 5, 'status = ''paused'''), (3, 1, 'status = ''active'''), (4, 1, 'status = ''cancelled'''), (5, 5, 'ended_at = now()'), (6, 5, 'status_reason = ''x'''), (7, 1, 'end_on = null'),
                        (8, 1, format('end_on = %L', pg_temp.d(30)))) x(o, k, s)),
  '42501: A contract is ended, paused, resumed or reopened on the Billing tab of the brand, with the day and the reason. | 42501: A contract is ended, paused, resumed or reopened on the Billing tab of the brand, with the day and the reason. | '
  || '42501: A contract is ended, paused, resumed or reopened on the Billing tab of the brand, with the day and the reason. | 42501: A contract is ended, paused, resumed or reopened on the Billing tab of the brand, with the day and the reason. | '
  || '42501: When and why a contract was ended or paused is filled in by the system. | 42501: When and why a contract was ended or paused is filled in by the system. | '
  || 'P0001: This contract has ended, so its last day stays. Reopen it and end it again to change it. | P0001: This contract has ended, so its last day stays. Reopen it and end it again to change it.',
  'by a direct call nothing moves the status past the reason and the 7 days');
select is(array[pg_temp.act(5, format('update public.contracts set status = ''active'' where id = %L', pg_temp.c(3))), pg_temp.act(5, format('update public.contracts set status = ''cancelled'' where id = %L', pg_temp.c(3)))], '{ok,ok}', 'a draft goes active, and a contract is cancelled, as before');

-- ---- round 4: a plan does not outlive the day it named, and keeps its reason (M-5, L-1, L-3)
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, created_at) select pg_temp.c(n), 'b6000000-0000-4000-8000-000000000001', 'P5L-' || n, 'retainer', 'active', pg_temp.d(-400), now() - interval '400 days' from unnest('{11,12,13,14}'::int[]) n;
select is(array[pg_temp.move(5, 11, 'end', pg_temp.d(3), 'Not renewed'), pg_temp.act(5, format('update public.contracts set end_on = %L where id = %L', pg_temp.d(365), pg_temp.c(11)))], '{ok,ok}', 'an end is planned, then the client stays: a new end date on a form');
select is(pg_temp.state(11), 'active 365 on 3', 'the plan is taken back, the date is the term''s');
select is(private.end_due_contracts(now() + interval '366 days') - (select count(*)::int from public.contracts where status = 'ended' and ended_at = now() + interval '366 days'), 0, 'control: the job ran');
select is((select status::text from public.contracts where id = pg_temp.c(11)), 'active', 'and nothing ended the renewed contract, in a year either');
select is(pg_temp.act(5, format('select string_agg(h.what || '' '' || (h.day - %L::date) || '' '' || h.who, '' | '' order by h.what) from public.contract_history(%L) h where h.contract_id = %L', pg_temp.d(), 'b6000000-0000-4000-8000-000000000001', pg_temp.c(11))),
  'end_planned 3 ' || alerts.name_of(pg_temp.p(5)) || ' | end_withdrawn 365 ' || alerts.name_of(pg_temp.p(5)), 'the history has both, with who did it');
select is(array[pg_temp.move(5, 12, 'end', pg_temp.d(20), 'Moves in-house'), pg_temp.move(5, 12, 'pause', pg_temp.d(), 'Shop closed'), pg_temp.move(5, 12, 'resume', pg_temp.d(), 'Shop open again')], '{ok,ok,ok}', 'an end planned, then a pause and its end');
select is(array[pg_temp.move(5, 13, 'pause', pg_temp.d(), 'Shop closed'), pg_temp.move(5, 13, 'end', pg_temp.d(20), 'Moves in-house')], '{ok,ok}', 'and one that is still paused');
do $$ begin perform private.end_due_contracts(now() + interval '21 days'); end $$;
select is((select string_agg(status || ' ' || status_reason || ' ' || coalesce((paused_on - pg_temp.d())::text, '-'), ' | ' order by number) from public.contracts where id in (pg_temp.c(12), pg_temp.c(13))),
  'ended Moves in-house - | ended Moves in-house 0', 'the night job ends both, also the paused one, for the reason they were planned with');
select is(array[pg_temp.move(5, 14, 'pause', pg_temp.d()), pg_temp.act(5, format('update public.contracts set status = ''cancelled'' where id = %L', pg_temp.c(14))), pg_temp.act(5, format('update public.contracts set status = ''active'' where id = %L', pg_temp.c(14))),
                pg_temp.act(5, format('update public.contracts set status = ''draft'' where id = %L', pg_temp.c(14)))],
  array['ok', 'ok', 'P0001: This contract was cancelled while it was paused. Make a new one.', 'P0001: This contract was cancelled while it was paused. Make a new one.'], 'cancelling is no way round resuming with a reason');
delete from public.contracts where id = any (array[pg_temp.c(11), pg_temp.c(12), pg_temp.c(13), pg_temp.c(14)]);

-- ---- what follows from it: the invoice of the month
create temp table m as select date_trunc('month', pg_temp.d()::timestamp)::date as this, (date_trunc('month', pg_temp.d()::timestamp) + interval '1 month')::date as next;
create function pg_temp.asked(k int, p_month date) returns text language sql stable as $$
  select coalesce((select coalesce(to_char(s.due_by, 'DD'), 'no day') from public.invoices_to_send(p_month) s where s.contract_id = pg_temp.c(k)), 'no') $$;
update public.contracts set status = 'ended', end_on = (select this from m), paused_on = null where id = pg_temp.c(4);
update public.contracts set status = 'ended', end_on = (select this - 1 from m), paused_on = null where id = pg_temp.c(2);
select is(array[pg_temp.asked(4, (select this from m)), pg_temp.asked(4, (select next from m)), pg_temp.asked(2, (select this from m))], '{05,no,no}',
  'a contract that ended on the 1st owes that month''s invoice, and no later one; one that ended the day before owes none');
update public.contracts set paused_on = (select this - 5 from m) where id = pg_temp.c(4);
select is(pg_temp.asked(4, (select this from m)), 'no', 'one that ended while it was paused owes none');
update public.contracts set status = 'paused', end_on = null where id = pg_temp.c(4);
select is(pg_temp.asked(4, (select this from m)), 'no', 'a paused one is not asked for');
update public.contracts set status = 'active', paused_on = null where id = pg_temp.c(4);
select is(pg_temp.asked(4, (select this from m)), '05', 'resumed, it is asked again, this month too');

-- ---- renewals: a decided end is not a renewal
update public.contracts set end_on = pg_temp.d(10), end_decided_at = null where id = pg_temp.c(4);
update public.contracts set end_on = pg_temp.d(10), end_decided_at = now() where id = pg_temp.c(5);
select is((select string_agg(c.number, ' ' order by c.number) from alerts.rule_renewal_due((pg_temp.d() + time '12:00') at time zone work.time_zone()) r join public.contracts c on c.id = r.record_id where c.number like 'P5L-%'),
  'P5L-4', 'renewal_due asks about a term that runs out, not about an end that was decided');

-- ---- access and deliverables
update public.contracts set status = 'active', end_on = null, ended_at = null, end_decided_at = null where id = pg_temp.c(1);
create temp table saw as select pg_temp.act(9, 'select (count(*))::text from public.brands where slug = ''p5-life''') as before;
do $$ begin perform pg_temp.move(5, 1, 'end', pg_temp.d()); end $$;
select is(array[(select before from saw), pg_temp.act(9, 'select (count(*))::text from public.brands where slug = ''p5-life'''), pg_temp.act(8, 'select (count(*))::text from public.brands where slug = ''p5-life''')],
  '{1,0,1}', 'a Team Lead who opened the brand only through its services no longer does, as the page says; the Account Manager does');
select is(array[coalesce(deliverables.last_day('b6000000-0000-4000-8000-000000000002')::text, 'none'), pg_temp.move(5, 7, 'end', pg_temp.d(12)),
                pg_temp.got($q$ select (deliverables.last_day('b6000000-0000-4000-8000-000000000002') - pg_temp.d())::text $q$), pg_temp.got($q$ select status::text from public.brands where slug = 'p5-notice' $q$),
                pg_temp.got($q$ select coalesce(deliverables.last_day('b6000000-0000-4000-8000-000000000001')::text, 'none') || ' ' || status from public.brands where slug = 'p5-life' $q$)],
  array['none', 'ok', '12', 'notice', 'none active'], 'deliverables of a brand on notice stop on the last day; of an active brand they go on, and no brand changes its status by itself');

-- ---- what is told, and the history
select is((select count(*) from public.notifications) - (select n from told), 0::bigint,
  'nobody is sent anything, also not that the deal''s fee is gone: no notification kind fits');
create function pg_temp.history(n int) returns text language sql as $$
  select pg_temp.act(n, format($q$ select string_agg(concat_ws(' ', h.what, h.day - %L::date, h.reason, 'by ' || h.who), ' | ' order by h.what, h.day, h.reason)
    from (select distinct what, day, reason, who from public.contract_history('b6000000-0000-4000-8000-000000000001') where contract_id = %L) h $q$, pg_temp.d(), pg_temp.c(5))) $$;
select is(pg_temp.history(8), 'end_planned 10 by Kiganto OS | paused -2 Season over by ' || alerts.name_of(pg_temp.p(5)) || ' | resumed 0 New season by ' || alerts.name_of(pg_temp.p(5)),
  'the brand''s Account Manager reads what happened, when, why and who did it');
select is((select string_agg(n || ' ' || case when pg_temp.history(n) is null then '-' else 'reads' end, ', ' order by n) from generate_series(1, 14) n where pg_temp.history(n) is not null),
  '1 reads, 2 reads, 5 reads, 8 reads, 13 reads', 'read by those who read the contract: Founder, Business Head, Head of Sales, the Account Manager, Finance');
select is((select count(*)::int from public.audit_log a where a.table_name = 'contracts' and a.record_id = pg_temp.c(5) and a.actor_id = pg_temp.p(5) and a.after ->> 'status_reason' = 'Season over'), 1, 'the audit log has the reason and the person');

-- ---- the job
select throws_ok($$ select private.schedule_contract_jobs() $$, '55000', null, 'scheduling is refused outside staging and production');
select set_config('app.environment', 'staging', true);
select private.schedule_contract_jobs();
select private.schedule_contract_jobs();
select results_eq($$ select schedule::text, command::text, active from cron.job where jobname = 'kiganto-contracts-end' $$,
  $$ values ('35 18 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.end_due_contracts()', true) $$, 'staging: once, every night at 00:05 IST');
select * from finish();
rollback;
