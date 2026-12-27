-- P5 speed (20261227011000_10_alert_rules_apart): one alert rule that fails, or returns an alert without a text, does not stop
-- the other rules of the run. Four made-up rules, fictional records, rolled back.
begin;
select plan(13);

insert into public.alert_rules (code, name, severity, schedule) values
  ('t14_a_breaks', 'T14 breaks at once', 'low', 'hourly'), ('t14_b_half', 'T14 breaks half way', 'low', 'hourly'),
  ('t14_c_empty', 'T14 one without a detail', 'low', 'hourly'), ('t14_d_fine', 'T14 in order', 'low', 'hourly');
create function alerts.registry_t14() returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text) language sql stable as $$
  select x, 'hourly', '{}'::text[], '[]'::jsonb, 'Cleared: T14' from unnest('{t14_a_breaks,t14_b_half,t14_c_empty,t14_d_fine}'::text[]) x $$;
create temp table mode (broken boolean) on commit drop;
insert into mode values (false);
create function pg_temp.hit(p_key text, p_owner uuid, p_detail text) returns alerts.hit language sql as $$
  select row(p_key, 'brand', 'b0000000-0000-4000-8000-000000000001', p_owner, 'low', 'T14 ' || p_key, p_detail, '/', null, null, null)::alerts.hit $$;
create function alerts.rule_t14_a_breaks(p_now timestamptz) returns setof alerts.hit language plpgsql as $$
begin
  if (select broken from pg_temp.mode) then perform 1 / 0; end if;
  return query select h.* from pg_temp.hit('t14:a', 'a0000000-0000-4000-8000-000000000008', 'fine') h;
end $$;
-- The second alert names an owner who does not exist: the first is written by then.
create function alerts.rule_t14_b_half(p_now timestamptz) returns setof alerts.hit language sql as $$
  select h.* from pg_temp.hit('t14:b1', 'a0000000-0000-4000-8000-000000000008', 'fine') h
  union all
  select h.* from pg_temp.hit('t14:b2', case when (select broken from pg_temp.mode) then '0f000000-0000-4000-8000-0000000000ff' else 'a0000000-0000-4000-8000-000000000008' end::uuid, 'fine') h $$;
create function alerts.rule_t14_c_empty(p_now timestamptz) returns setof alerts.hit language sql as $$
  select h.* from (values ('t14:c1', 'fine'), ('t14:c2', case when not (select broken from pg_temp.mode) then 'fine' end), ('t14:c3', 'fine')) v(k, d)
  cross join lateral pg_temp.hit(v.k, 'a0000000-0000-4000-8000-000000000008', v.d) h $$;
create function alerts.rule_t14_d_fine(p_now timestamptz) returns setof alerts.hit language sql as $$
  select h.* from pg_temp.hit('t14:d', 'a0000000-0000-4000-8000-000000000008', 'fine') h $$;
create function pg_temp.open_keys() returns text language sql as $$
  select coalesce(string_agg(dedupe_key, ' ' order by dedupe_key), '') from public.alerts where dedupe_key like 't14:%' and state = 'open' $$;
create temp table answer (n int, j jsonb) on commit drop;

-- ---- broken from the start ----
update mode set broken = true;
select lives_ok($$ insert into answer select 1, alerts.run('hourly', now()) $$, 'a run with rules that fail ends, and does not fail itself');
select is(pg_temp.open_keys(), 't14:c1 t14:c3 t14:d', 'the rules in order raise their alerts; the first alert of a rule that broke half way is undone; one without a detail is left out by itself');
select is((select string_agg(f ->> 'rule' || ' ' || (f ->> 'code'), ', ' order by f ->> 'rule') from answer, jsonb_array_elements(j -> 'failed') f where n = 1 and f ->> 'rule' like 't14%'),
  't14_a_breaks 22012, t14_b_half 23503, t14_c_empty empty', 'the answer of the run names each and its error code');
select is((select f ->> 'about' from answer, jsonb_array_elements(j -> 'failed') f where n = 1 and f ->> 'rule' = 't14_c_empty'),
  '1 without a record, severity, title or detail', 'and how many alerts were left out');
select is((select count(*)::int from public.alert_events e join public.alerts a on a.id = e.alert_id where a.dedupe_key like 't14:%' and e.kind = 'raised'), 3, 'three alerts were raised, in the history too');
select ok((select prosrc from pg_proc where oid = 'alerts.run(text,timestamptz,text)'::regprocedure) ~ 'raise warning ''alerts.run: rule % failed \(%\)',
  'a failure is written to the log as a warning with the rule and the code');

-- ---- in order again ----
update mode set broken = false;
insert into answer select 2, alerts.run('hourly', now() + interval '1 hour');
select is(pg_temp.open_keys(), 't14:a t14:b1 t14:b2 t14:c1 t14:c2 t14:c3 t14:d', 'the next run without the fault raises what was missing');
select ok((select not j ? 'failed' from answer where n = 2), 'and says nothing of failures');

-- ---- broken while their alerts are open ----
update mode set broken = true;
insert into answer select 3, alerts.run('hourly', now() + interval '2 hours');
select is(pg_temp.open_keys(), 't14:a t14:b1 t14:b2 t14:c1 t14:c2 t14:c3 t14:d', 'alerts of a rule that fails stay open, and so does one that comes back without a detail: not read is not cleared');
select is((select string_agg(dedupe_key || ' ' || extract(epoch from last_seen_at - now())::int / 3600, ', ' order by dedupe_key) from public.alerts where dedupe_key like 't14:%' and state = 'open'),
  't14:a 1, t14:b1 1, t14:b2 1, t14:c1 2, t14:c2 1, t14:c3 2, t14:d 2', 'they are as the last good run left them; the others were seen in this one');
select is((select (j ->> 'touched')::int - (select (j ->> 'touched')::int from answer where n = 2) from answer where n = 3),
  0, 'what a failed rule did before it failed is not counted: c1, c3 and d are touched in both runs');

-- ---- one rule by itself, and a switched off one ----
update public.alert_rules set enabled = false where code = 't14_a_breaks';
insert into answer select 4, alerts.run('hourly', now() + interval '3 hours');
select is((select string_agg(f ->> 'rule', ', ' order by f ->> 'rule') from answer, jsonb_array_elements(j -> 'failed') f where n = 4 and f ->> 'rule' like 't14%'), 't14_b_half, t14_c_empty',
  'a rule that is switched off is not run, so it cannot fail');
select throws_ok($$ select alerts.run('weekly') $$, '22023', null, 'a schedule that does not exist is still refused');

select * from finish();
rollback;
