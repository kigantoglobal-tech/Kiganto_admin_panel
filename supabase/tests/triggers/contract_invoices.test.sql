-- P5 loose ends A, round 4: is a client asked for the monthly invoice? A contract is walked through every step, and after each
-- one it is said for this month, the next one and the one after whether its invoice is asked for. The three that ask have to
-- agree: the list (public.invoices_to_send with a day it is due by), the alert (invoice_not_sent, on the last day of that
-- month) and KPI AM-09 (that month). Fictional rows in a rolled-back transaction; the days are worked out from today in India.
begin;
select plan(51);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(k text) returns uuid language sql immutable as $$ select md5('p5inv:' || k)::uuid $$;
-- Day p_day of the month p_month months from now; d(): today; d(n): n days from today.
create function pg_temp.d(n int default 0) returns date language sql stable as $$ select work.local_date(now()) + n $$;
create function pg_temp.m(p_month int, p_day int default 1) returns date language sql stable as $$
  select (date_trunc('month', pg_temp.d()::timestamp) + make_interval(months => p_month))::date + p_day - 1 $$;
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
-- The Head of Sales takes a step on the page.
create function pg_temp.move(k text, p_move text, p_day date default null) returns text language plpgsql as $$
declare
  r text := pg_temp.act(5, format('select public.move_contract(%L, %L, %L, ''Table test'', %L)', pg_temp.c(k), p_move, p_day, (select updated_at from public.contracts where id = pg_temp.c(k))));
begin
  return case when r ~ '^\d{4}-' then 'ok' else r end;
end $$;
-- "yes no no": asked for this month, the next, the one after. Where the three do not agree it says who says what.
create function pg_temp.asked(k text) returns text language plpgsql as $$
declare
  v_list boolean;
  v_alert boolean;
  v_kpi boolean;
  o text[] := '{}';
begin
  -- AM-09 judges a month as it stood on the 5th. What was done here was done before all three months.
  execute 'set local session_replication_role = replica';
  update public.audit_log set at = now() - interval '70 days' where at > now() - interval '70 days' and table_name in ('contracts', 'brands');
  execute 'set local session_replication_role = origin';
  for i in 0..2 loop
    v_list := exists (select 1 from public.invoices_to_send(pg_temp.m(i)) s where s.contract_id = pg_temp.c(k) and s.due_by is not null);
    v_alert := exists (select 1 from alerts.rule_invoice_not_sent((pg_temp.m(i + 1) - 1 + time '12:00') at time zone work.time_zone()) h where h.record_id = pg_temp.c(k));
    v_kpi := exists (select 1 from kpi.am_09(pg_temp.m(i), pg_temp.m(i + 1) - 1) r where r.subject_type = 'company' and pg_temp.c(k) = any (r.source_record_ids));
    o := o || case when v_list and v_alert and v_kpi then 'yes' when not (v_list or v_alert or v_kpi) then 'no'
                   else format('[list %s, alert %s, AM-09 %s]', v_list, v_alert, v_kpi) end;
  end loop;
  return array_to_string(o, ' ');
end $$;
create function pg_temp.brand(k text, s text) returns text language sql as $$
  select pg_temp.act(5, format('update public.brands set status = %L where id = %L', s, pg_temp.c(k))) $$;
create function pg_temp.night(p_day date) returns text language plpgsql as $$
begin
  perform private.end_due_contracts((p_day + time '00:05') at time zone work.time_zone());
  return 'ok';
end $$;

insert into public.brands (id, slug, name, kind, status, account_manager_id, created_at)
select pg_temp.c('brand-' || b), 'p5-inv-' || b, 'P5 Invoice ' || b || ' (fictional)', 'client', 'active', pg_temp.p(8), now() - interval '500 days' from unnest('{a,b,c}'::text[]) b;
insert into public.opportunities (id, company_name, contact_name, source, stage, brand_id, account_manager_id, owner_id)
values (pg_temp.c('deal'), 'P5 Invoice a', 'Fictional', 'referral', 'active', pg_temp.c('brand-a'), pg_temp.p(8), pg_temp.p(6));
insert into public.contracts (id, brand_id, opportunity_id, number, pricing_model, status, start_on, end_on, imported_on, monthly_fee, created_at)
select pg_temp.c(k), pg_temp.c('brand-' || b), case when deal then pg_temp.c('deal') end, 'P5I-' || k, m::public.pricing_model, s::public.contract_status, st, en, im, 1000000, now() - interval '400 days'
from (values
  ('deal-1',        'a', true,  'retainer', 'draft',  pg_temp.d(-400), null::date,         null::date),
  ('deal-2',        'a', true,  'retainer', 'active', pg_temp.d(-400), null,               null),
  ('loaded-now',    'b', false, 'retainer', 'active', pg_temp.d(-800), null,               pg_temp.m(0)),
  ('loaded-before', 'b', false, 'retainer', 'active', pg_temp.d(-800), null,               pg_temp.m(-1, 3)),
  ('loaded-paused', 'b', false, 'retainer', 'paused', pg_temp.d(-800), null,               pg_temp.m(-1, 3)),
  ('loaded-plan',   'b', false, 'retainer', 'paused', pg_temp.d(-800), null,               pg_temp.m(-1, 3)),
  ('loaded-ended',  'b', false, 'retainer', 'ended',  pg_temp.d(-800), pg_temp.m(-3, 20),  pg_temp.m(-1, 3)),
  ('project',       'c', false, 'project',  'active', pg_temp.d(-400), null,               null),
  ('late-start',    'c', false, 'retainer', 'active', pg_temp.m(1, 10), null,              null),
  ('term',          'c', false, 'retainer', 'active', pg_temp.d(-400), pg_temp.m(1, 20),   null),
  ('before-pause',  'c', false, 'retainer', 'active', pg_temp.d(-400), null,               null)) v(k, b, deal, m, s, st, en, im);

create temp table step (n int generated always as identity, k text, what text, act text, want text);
insert into step (k, what, act, want) values
  -- one contract from a deal, from its start to its last end
  ('deal-1', 'a draft', null, 'no no no'),
  ('deal-1', 'made active', $$pg_temp.act(5, format('update public.contracts set status = ''active'' where id = %L', pg_temp.c('deal-1')))$$, 'yes yes yes'),
  ('deal-1', 'paused from today', $$pg_temp.move('deal-1', 'pause', pg_temp.d())$$, 'no no no'),
  ('deal-1', 'resumed', $$pg_temp.move('deal-1', 'resume', pg_temp.d())$$, 'yes yes yes'),
  ('deal-1', 'to end on the 15th of next month', $$pg_temp.move('deal-1', 'end', pg_temp.m(1, 15))$$, 'yes yes no'),
  ('deal-1', 'paused with that end ahead', $$pg_temp.move('deal-1', 'pause', pg_temp.d())$$, 'no no no'),
  ('deal-1', 'resumed, the end still stands', $$pg_temp.move('deal-1', 'resume', pg_temp.d())$$, 'yes yes no'),
  ('deal-1', 'the brand churned: up to the agreed day it is asked for all the same', $$pg_temp.brand('brand-a', 'churned')$$, 'yes yes no'),
  ('deal-1', 'the brand paused: likewise', $$pg_temp.brand('brand-a', 'paused')$$, 'yes yes no'),
  ('deal-1', 'the brand active again', $$pg_temp.brand('brand-a', 'active')$$, 'yes yes no'),
  ('deal-1', 'another end date typed on a form: the plan is taken back, its term runs to that day', $$pg_temp.act(5, format('update public.contracts set end_on = %L where id = %L', pg_temp.m(2, 20), pg_temp.c('deal-1')))$$, 'yes yes yes'),
  ('deal-1', 'the night after the old day: nothing ends it', $$pg_temp.night(pg_temp.m(1, 16))$$, 'yes yes yes'),
  ('deal-1', 'the brand churned with no end decided: no longer', $$pg_temp.brand('brand-a', 'churned')$$, 'no no no'),
  ('deal-1', 'to end on the last day of next month, the brand still churned', $$pg_temp.move('deal-1', 'end', pg_temp.m(2) - 1)$$, 'yes yes no'),
  ('deal-1', 'the night after that day: ended, its last month still asked for (this month is over by then)', $$pg_temp.night(pg_temp.m(2))$$, 'no yes no'),
  ('deal-1', 'reopened, the brand still churned', $$pg_temp.move('deal-1', 'reopen')$$, 'no no no'),
  ('deal-1', 'the brand active again', $$pg_temp.brand('brand-a', 'active')$$, 'yes yes yes'),
  ('deal-1', 'ended today', $$pg_temp.move('deal-1', 'end', pg_temp.d())$$, 'yes no no'),
  ('deal-1', 'then the brand on notice', $$pg_temp.brand('brand-a', 'notice')$$, 'yes no no'),
  ('deal-1', 'then churned: the last invoice is not lost', $$pg_temp.brand('brand-a', 'churned')$$, 'yes no no'),
  ('deal-1', 'or paused', $$pg_temp.brand('brand-a', 'paused')$$, 'yes no no'),
  ('deal-2', 'the second contract of that brand, still running with the brand paused', null, 'no no no'),
  ('deal-2', 'the brand active: the second one goes on, the first one is over', $$pg_temp.brand('brand-a', 'active')$$, 'yes yes yes'),
  ('deal-2', 'ended today as well', $$pg_temp.move('deal-2', 'end', pg_temp.d())$$, 'yes no no'),
  ('deal-2', 'reopened and paused', $$pg_temp.move('deal-2', 'reopen') || pg_temp.move('deal-2', 'pause', pg_temp.d())$$, 'no no no'),
  ('deal-2', 'ended today during the pause: nothing is owed', $$pg_temp.move('deal-2', 'end', pg_temp.d())$$, 'no no no'),
  -- loaded from a file
  ('loaded-now', 'loaded this month: this month was dealt with outside', null, 'no yes yes'),
  ('loaded-now', 'and ended this month', $$pg_temp.move('loaded-now', 'end', pg_temp.d())$$, 'no no no'),
  ('loaded-before', 'loaded last month', null, 'yes yes yes'),
  ('loaded-before', 'ended today', $$pg_temp.move('loaded-before', 'end', pg_temp.d())$$, 'yes no no'),
  ('loaded-before', 'the brand churned', $$pg_temp.brand('brand-b', 'churned')$$, 'yes no no'),
  ('loaded-paused', 'loaded as paused', $$pg_temp.brand('brand-b', 'active')$$, 'no no no'),
  ('loaded-paused', 'ended today: it was paused when it ended', $$pg_temp.move('loaded-paused', 'end', pg_temp.d())$$, 'no no no'),
  ('loaded-plan', 'loaded as paused, to end next month', $$pg_temp.move('loaded-plan', 'end', pg_temp.m(1, 15))$$, 'no no no'),
  ('loaded-plan', 'ended by the night job during the pause', $$pg_temp.night(pg_temp.m(1, 16))$$, 'no no no'),
  ('loaded-ended', 'loaded as ended', null, 'no no no'),
  ('loaded-ended', 'its last day corrected, to a day before it was loaded', $$pg_temp.act(5, format('update public.contracts set end_on = %L where id = %L', pg_temp.m(-1, 2), pg_temp.c('loaded-ended')))$$, 'no no no'),
  -- the rest
  ('project', 'a project is not billed by the month', null, 'no no no'),
  ('late-start', 'starts on the 10th of next month: asked from the month after', null, 'no no yes'),
  ('term', 'a term that runs out next month, nobody decided anything', null, 'yes yes no'),
  ('term', 'the brand churned', $$pg_temp.brand('brand-c', 'churned')$$, 'no no no'),
  ('before-pause', 'paused from today', $$pg_temp.brand('brand-c', 'active') || pg_temp.move('before-pause', 'pause', pg_temp.d())$$, 'no no no');

create function pg_temp.walk() returns setof text language plpgsql as $$
declare
  s record;
  r text;
begin
  for s in select * from step order by n loop
    r := null;
    if s.act is not null then
      execute 'select ' || s.act into r;
    end if;
    return next is(coalesce(nullif(replace(r, 'ok', ''), '') || ' / ', '') || pg_temp.asked(s.k), s.want, s.k || ': ' || s.what);
  end loop;
end $$;
select * from pg_temp.walk();

-- A last day before the pause began: it ran that month (on the 1st of a month there is no earlier day in it).
do $$ begin perform pg_temp.move('before-pause', 'end', pg_temp.m(0)); end $$;
select is(pg_temp.asked('before-pause'), case when pg_temp.d() > pg_temp.m(0) then 'yes no no' else 'no no no' end, 'before-pause: ended with a last day before the pause: it ran, so it is asked for');

-- ---- the last day of an ended contract stays, or this month's invoice could be brought back without a reason
select is(pg_temp.act(5, format('update public.contracts set end_on = %L where id = %L', pg_temp.m(0), pg_temp.c('deal-1'))), case when pg_temp.d() > pg_temp.m(0) then 'P0001: This contract has ended, so its last day stays. Reopen it and end it again to change it.' else 'ok' end,
  'by hand the last day of an ended contract does not move');
select is(pg_temp.act(5, format('update public.contracts set end_on = %L where id = %L', pg_temp.d(), pg_temp.c('loaded-ended'))), 'P0001: This contract has ended, so its last day stays. Reopen it and end it again to change it.',
  'nor that of one that was loaded as ended, past the day it was loaded');

-- ---- two contracts of one brand, both ended this month: only an invoice that names its contract counts
insert into public.brands (id, slug, name, kind, status, account_manager_id, created_at) values (pg_temp.c('brand-d'), 'p5-inv-d', 'P5 Invoice d (fictional)', 'client', 'churned', pg_temp.p(8), now() - interval '500 days');
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, end_on, monthly_fee, payment_terms_days, created_at)
select pg_temp.c(k), pg_temp.c('brand-d'), 'P5I-' || k, 'retainer', 'ended', pg_temp.d(-400), pg_temp.m(0), 1000000, 30, now() - interval '400 days' from unnest('{two-1,two-2}'::text[]) k;
create function pg_temp.open(k text) returns text language sql as $$
  select case when exists (select 1 from public.invoices_to_send() s where s.contract_id = pg_temp.c(k)) then 'open' else 'sent' end
         || ' ' || case when exists (select 1 from alerts.rule_invoice_not_sent((pg_temp.m(1) - 1 + time '12:00') at time zone work.time_zone()) h where h.record_id = pg_temp.c(k)) then 'open' else 'sent' end $$;
insert into public.invoices (id, brand_id, kind, period_month, amount, status, sent_on) values (pg_temp.c('inv-1'), pg_temp.c('brand-d'), 'tax_invoice', pg_temp.m(0), 1000000, 'sent', pg_temp.d());
select is(array[pg_temp.open('two-1'), pg_temp.open('two-2')], '{open open,open open}', 'a sent invoice without a contract closes neither');
select is(pg_temp.act(13, format('insert into public.invoices (id, brand_id, contract_id, kind, period_month, issued_on, amount) values (%L, %L, %L, ''tax_invoice'', %L, %L, 1000000)', pg_temp.c('inv-2'), pg_temp.c('brand-d'), pg_temp.c('two-1'), pg_temp.m(0), pg_temp.d())), 'ok',
  'Finance adds the last invoice of an ended contract of a client who has left');
select is(pg_temp.act(13, format('update public.invoices set status = ''sent'' where id = %L', pg_temp.c('inv-2'))), 'ok', 'and marks it sent');
select is(array[pg_temp.open('two-1'), pg_temp.open('two-2')], '{sent sent,open open}', 'which closes that contract''s, and only that one''s');
select is((select due_on - sent_on from public.invoices where id = pg_temp.c('inv-2')), 30, 'due by the terms of the contract, not by 7 days');

-- ---- the month goes by: the open alert of an ended contract stays until its invoice is sent
insert into public.alerts (rule_code, record_type, record_id, dedupe_key, title, detail, link_path, severity, owner_id, brand_id)
values ('invoice_not_sent', 'contract', pg_temp.c('two-2'), 'invoice_not_sent:' || pg_temp.c('two-2') || ':' || to_char(pg_temp.m(0), 'YYYY-MM'), 'Invoice not sent', 'Not sent.', '/billing', 'high', pg_temp.p(8), pg_temp.c('brand-d'));
select is((select count(*)::int from alerts.rule_invoice_not_sent((pg_temp.m(1, 7) + time '12:00') at time zone work.time_zone()) h where h.record_id = pg_temp.c('two-2')), 1, 'next month the alert of the last month is still there');
select * from finish();
rollback;
