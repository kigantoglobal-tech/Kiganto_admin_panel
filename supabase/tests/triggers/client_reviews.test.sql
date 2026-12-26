-- P4-T02 round 2: brands.next_review_on follows the account reviews (20261226151000, docs/02 F7), as the people who write
-- the calls, and AM-08 counts by it. Fictional rows in a rolled-back transaction.
begin;
select plan(19);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t02r:' || p)::uuid $$;
-- One statement as that person, kept: 'ok <rows>', or the SQLSTATE. 05 Head of Sales, 08 Account Manager.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  r bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics r = row_count;
    res := 'ok ' || r;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.due(p text default 'B') returns date language sql volatile as $$ select b.next_review_on from public.brands b where b.id = pg_temp.i(p) $$;
create function pg_temp.at(d date) returns timestamptz language sql immutable as $$ select (d + time '11:00') at time zone 'Asia/Kolkata' $$;

select is(pg_temp.act(5, format($$insert into public.brands (id, slug, name, kind, status, account_manager_id, client_since) values (%L, '', 'P4T02 reviews', 'client', 'active', 'a0000000-0000-4000-8000-000000000008', '2026-01-31')$$, pg_temp.i('B'))), 'ok 1', 'the Head of Sales adds a brand');
select is(pg_temp.due(), '2026-04-30'::date, 'no review yet: 3 months after "client since", the last day of a shorter month');
select is(pg_temp.act(8, format('update public.brands set review_cadence_months = 6 where id = %L', pg_temp.i('B'))), 'ok 1', 'the Account Manager changes how often: the guard does not mistake the new date for theirs');
select is(pg_temp.due(), '2026-07-31'::date, 'and the date follows');
select is(pg_temp.act(8, format($$update public.brands set client_since = '2026-02-15' where id = %L$$, pg_temp.i('B'))) || ' ' || pg_temp.due(), 'ok 1 2026-08-15', '"client since" put right: the same');
select is(pg_temp.act(8, format($$update public.brands set next_review_on = '2027-01-01' where id = %L$$, pg_temp.i('B'))), '42501', 'nobody types the date');
select is(pg_temp.act(8, format($$insert into public.calls (id, brand_id, kind, scheduled_at, owner_id) values (%L, %L, 'account_review', %L, 'a0000000-0000-4000-8000-000000000008')$$, pg_temp.i('R1'), pg_temp.i('B'), pg_temp.at('2026-03-10'))) || ' ' || pg_temp.due(),
  'ok 1 2026-08-15', 'a review that is only planned moves nothing');
select is(pg_temp.act(8, format($$update public.calls set status = 'completed', held_at = %L where id = %L$$, pg_temp.at('2026-03-10'), pg_temp.i('R1'))) || ' ' || pg_temp.due(), 'ok 1 2026-09-10', 'held: 6 months later');
select is(pg_temp.act(8, format($$update public.calls set held_at = %L where id = %L$$, '2026-03-12 23:30+05:30', pg_temp.i('R1'))) || ' ' || pg_temp.due(), 'ok 1 2026-09-12', 'its time put right: from that day, in India');
select is(pg_temp.act(8, format($$insert into public.calls (id, brand_id, kind, scheduled_at, held_at, status, owner_id) values (%L, %L, 'account_review', %L, %L, 'completed', 'a0000000-0000-4000-8000-000000000008')$$, pg_temp.i('R0'), pg_temp.i('B'), pg_temp.at('2026-02-20'), pg_temp.at('2026-02-20')))
  || ' ' || pg_temp.due(), 'ok 1 2026-09-12', 'an older review entered later: the last one counts');
select is(pg_temp.act(8, format($$insert into public.calls (id, brand_id, kind, scheduled_at, held_at, status, owner_id) values (%L, %L, 'negotiation', %L, %L, 'completed', 'a0000000-0000-4000-8000-000000000008')$$, pg_temp.i('N'), pg_temp.i('B'), pg_temp.at('2026-06-01'), pg_temp.at('2026-06-01')))
  || ' ' || pg_temp.due(), 'ok 1 2026-09-12', 'another kind of call is no review');
select is(pg_temp.act(8, format($$update public.calls set status = 'no_show' where id = %L$$, pg_temp.i('R1'))) || ' ' || pg_temp.due(), 'ok 1 2026-08-20', 'the last review taken back: the one before it counts');
update public.brands set review_cadence_months = null where id = pg_temp.i('B');
select is(pg_temp.due(), '2026-05-20'::date, 'no cadence: 3 months');
update public.brands set review_cadence_months = 0 where id = pg_temp.i('B');
select is(pg_temp.due(), null, 'a cadence of 0: no date');
update public.calls set brand_id = 'b0000000-0000-4000-8000-000000000001' where id = pg_temp.i('R0');
update public.brands set review_cadence_months = 3 where id = pg_temp.i('B');
select is(pg_temp.due(), '2026-05-15'::date, 'a review that belongs to another brand after all: back to "client since"');
select is((select b.next_review_on from public.brands b where b.id = 'b0000000-0000-4000-8000-000000000001') >= '2026-05-20', true, 'and that brand has it');
select is(array[has_function_privilege('authenticated', 'private.next_review_on(uuid, int, date)', 'execute'), has_function_privilege('authenticated', 'private.after_account_review()', 'execute')], '{f,f}'::boolean[], 'nobody signed in calls the functions');

-- AM-08 by the trigger's dates. A client since 10 March 2025, a review due on 10 June; held on 5 June, entered by the
-- panel that day: 1 of 1. And one that did not hold it: 0 of 1.
create function pg_temp.am_08() returns text language sql as $$
  select r.numerator || '/' || r.denominator from kpi.am_08('2025-06-01', '2025-06-30') r where r.subject_type = 'company' $$;
insert into public.brands (id, slug, name, kind, status, account_manager_id, client_since, created_at)
select pg_temp.i(b), '', 'P4T02 ' || b, 'client', 'active', 'a0000000-0000-4000-8000-000000000008', '2025-03-10', pg_temp.at('2025-03-10') from unnest('{C,D}'::text[]) b;
insert into public.calls (id, brand_id, kind, scheduled_at, status, created_at) values (pg_temp.i('R2'), pg_temp.i('C'), 'account_review', pg_temp.at('2025-06-05'), 'scheduled', pg_temp.at('2025-06-01'));
select is(pg_temp.am_08(), '0/2', 'AM-08: two reviews due on 10 June, none held');
update public.calls set status = 'completed', held_at = pg_temp.at('2025-06-05') where id = pg_temp.i('R2');
-- As if it had been entered that day: the audit log of the panel says "now".
set local session_replication_role = replica;
update public.audit_log set at = pg_temp.at('2025-06-05') + interval '1 hour' where record_id in (pg_temp.i('R2'), pg_temp.i('C')) and action = 'update';
set local session_replication_role = origin;
select is(pg_temp.am_08(), '1/2', 'AM-08: one held before its date, which then moved on to 5 September: it was due, and kept');

select * from finish();
rollback;
