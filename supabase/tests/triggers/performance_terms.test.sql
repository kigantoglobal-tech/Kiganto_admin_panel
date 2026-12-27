-- P5 sales (20261227121000_45b_performance_terms, docs/02 F4): contracts.performance_terms are checked the same way on the
-- form and in the file, and the approvers read them in words. Fictional rows in a rolled-back transaction.
begin;
select plan(9);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.contracts (id, brand_id, pricing_model, start_on) values ('27050000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'performance', '2027-02-01');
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
create function pg_temp.terms(n int, v text) returns text language sql as $$
  select pg_temp.act(n, format('update public.contracts set performance_terms = %L where id = ''27050000-0000-4000-8000-000000000001''', v)) $$;
create temp table t (n int, v text, ok boolean);
insert into t values (1, '{"basis": "ad_spend_pct", "rate": 10, "cap_paise": 50000000}', true), (2, '{"rate": 7.5}', true), (3, '{"note": "5 per lead"}', true),
  (4, '{}', true), (5, '10', false), (6, '["10"]', false), (7, '{"rate": "10%"}', false), (8, '{"rate": 0}', false), (9, '{"rate": 101}', false),
  (10, '{"rate": 10, "cap_paise": 100.5}', false), (11, '{"cap_paise": -1}', false), (12, '{"cap_paise": "5,00,000"}', false), (13, '{"basis": ""}', false), (14, '{"basis": 5}', false), (15, '{"rate": null}', false),
  (16, '{"rate": 10.125}', false), (17, '{"rate": 10.10}', true), (18, '{"rate": 10.250}', true);  -- F-5: two decimals, as on the form
select is((select string_agg(n || ' ' || pg_temp.terms(5, v), ', ' order by n) from t), (select string_agg(n || case when ok then ' ok 1' else ' P0001' end, ', ' order by n) from t),
  'the form: an object, a percentage above 0 and up to 100, a cap in whole paise, a basis in words');
select is(pg_temp.terms(5, null), 'ok 1', 'the terms may be empty');
create function pg_temp.cell(v text) returns text language plpgsql as $$
begin
  perform private.import_cell_check('performance_terms', 'jsonb', v);
  return 'ok 1';
exception when others then return 'P0001';
end $$;
select is((select string_agg(n || ' ' || pg_temp.cell(v), ', ' order by n) from t), (select string_agg(n || case when ok then ' ok 1' else ' P0001' end, ', ' order by n) from t), 'the file: the same');
select is((select string_agg(n || ' ' || pg_temp.terms(n, '{"rate": 20}'), ', ' order by n) from unnest(array[6, 7, 8, 9, 10, 11]) n), '6 ok 0, 7 ok 0, 8 ok 0, 9 ok 0, 10 ok 0, 11 ok 0', 'who may not change a contract does not change its terms');
select is(pg_temp.terms(13, '{"rate": 20}'), '42501', 'nor does Finance');
select is(private.pricing_text('[{"pricing_model": "hybrid", "performance_terms": {"basis": "ad_spend_pct", "rate": 7.5, "cap_paise": 50000000}}]'), 'Hybrid with performance terms (7.5% of ad spend, cap ₹5,00,000)', 'the message to the approvers is in words and rupees');
select is(private.pricing_text('[{"pricing_model": "performance", "performance_terms": {"rate": 10, "basis": "leads", "note": "x"}}]'), 'Performance with performance terms (rate 10, basis leads, note x)', 'terms in other words are told as they are');
alter table public.contracts disable trigger check_performance_terms;
update public.contracts set performance_terms = '"ten percent"' where id = '27050000-0000-4000-8000-000000000001';
alter table public.contracts enable trigger check_performance_terms;
select is(pg_temp.act(5, 'update public.contracts set number = ''P5-T'', monthly_fee = 100 where id = ''27050000-0000-4000-8000-000000000001'''), 'ok 1', 'terms from before do not stand in the way of another change');
select is(has_function_privilege('authenticated', 'private.performance_text(jsonb)', 'execute'), false, 'nobody signed in calls the wording');
select * from finish();
rollback;
