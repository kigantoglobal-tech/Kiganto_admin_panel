-- P4-T05: performance reviews (docs/02 F19 step 5, docs/04 §3 note 20 and §6). Who starts, writes, shares, reads,
-- acknowledges, corrects and cancels one: all 14 roles by direct access, in every state. The KPI numbers frozen when it is
-- shared, versions instead of overwriting, one's own review, a manager who changed, someone who left, and that no text
-- reaches the audit log. Where P2-T11 gives the Founder and the Business Head the right too, the test asks
-- can_start_performance_reviews() for the expected answer. Fixtures are fictional and rolled back.
begin;
select plan(120);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);
-- A second Team Lead under the Digital Marketing Head, and somebody of theirs.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select ('405f0000-0000-4000-8000-0000000000' || v.n)::uuid, ('405f0000-0000-4000-8000-0000000000' || v.n)::uuid,
       't405.' || v.n || '@kigantoglobal.test', v.name, v.role::public.app_role, d.unit_id, d.id, v.manager::uuid, 'active', '2024-01-08'
from (values ('15', 'T405 Lead', 'team_lead', 'a0000000-0000-4000-8000-000000000003'),
             ('16', 'T405 Maker', 'employee', '405f0000-0000-4000-8000-000000000015')) v(n, name, role, manager),
     public.departments d where d.code = 'seo';
insert into users values (15, 'tl2', '405f0000-0000-4000-8000-000000000015'), (16, 'emp2', '405f0000-0000-4000-8000-000000000016');

create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create temp table keep (k text primary key, v text) on commit drop;
grant select on pg_temp.keep, pg_temp.users to authenticated;
create function pg_temp.k(p text) returns text language sql stable as $$ select v from pg_temp.keep where k = p $$;

-- Signs in and runs q. p_keep: the writes stay; else they are undone. The number of rows, or the SQLSTATE and message.
create function pg_temp.act(p text, q text, p_keep boolean default true) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
    if not p_keep then
      raise exception using errcode = 'XT003', message = res;
    end if;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p text, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The 14 roles in the order of docs/04 §3: what each gets, undone.
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(left(pg_temp.act(u.who, q, false), 5), ' ' order by u.n) from pg_temp.users u where u.n <= 14 $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.who, q), '-'), ' ' order by u.n) from pg_temp.users u where u.n <= 14 $$;
-- "42501 42501 ..." for who may not, and the answer of the Founder and the Business Head from the one helper.
create function pg_temp.tops(p_yes text, p_no text) returns text language sql as $$
  select case when pg_temp.val('founder', 'select public.can_start_performance_reviews()::text') = 'true' then p_yes || ' ' || p_yes else p_no || ' ' || p_no end $$;

-- The quarter that ended last, and the running one.
insert into keep
select 'last', to_char(date_trunc('quarter', current_date) - interval '1 day', 'YYYY-"Q"Q') union all
select 'last_from', (date_trunc('quarter', current_date) - interval '3 months')::date::text union all
select 'last_to', (date_trunc('quarter', current_date)::date - 1)::text union all
select 'next', to_char(date_trunc('quarter', current_date) + interval '3 months', 'YYYY-"Q"Q') union all
select 'due', (work.local_date(now()) + 10)::text;

-- Measurements of the last quarter: EMP-02 by the month (one month incomplete), ADS-03 (rupees) from an earlier role.
insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, baseline_value, effective_from)
values ('EMP-02', 'role', null, 'month', 90, 70, '2020-01-01');
-- Without the audit row, which would say (rightly) that the last quarter had no weight yet.
alter table public.kpi_definitions disable trigger audit_row_change;
update public.kpi_definitions set weight = 100, active = true where code = 'EMP-02';
update public.kpi_definitions set weight = 40, active = true where code = 'EMP-05';
alter table public.kpi_definitions enable trigger audit_row_change;
update public.kpi_definitions set weight = 60, active = false where code = 'EMP-05';
alter table public.kpi_definitions disable trigger audit_row_change;
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, target_value, data_complete)
select 'EMP-02', 'person', pg_temp.u('emp'), s, (s + interval '1 month')::date - 1, v.num, 10, v.num * 10, 90, v.ok
from (select (pg_temp.k('last_from')::date + (n || ' months')::interval)::date as s, n from generate_series(0, 2) n) m
join (values (0, 9, true), (1, 8, false), (2, 7, true)) v(n, num, ok) on v.n = m.n;
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, target_value, data_complete)
values ('ADS-03', 'person', pg_temp.u('emp'), pg_temp.k('last_from')::date, pg_temp.k('last_from')::date + 6, 4050500, 10, 405050, 300000, true);

-- =====================================================================================================
-- 1. Shape
-- =====================================================================================================
select is(array(select p.proname::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ 'performance_reviews?'
                and has_function_privilege('anon', p.oid, 'execute') order by 1), '{}'::text[], 'nobody signed out runs a function about reviews');
select is(array(select p.proname::text from pg_proc p where p.pronamespace in ('private'::regnamespace, 'kpi'::regnamespace)
                and p.proname in ('runs_reviews', 'acts_as_reviewer', 'may_correct_review', 'performance_reviews_flow', 'default_reviewer', 'review_snapshot')
                and has_function_privilege('authenticated', p.oid, 'execute') order by 1), '{}'::text[], 'the building blocks are run by the functions only');
select is(array(select p.proname::text from pg_proc p where p.proname ~ '(performance_review|runs_reviews|acts_as_reviewer|may_correct_review|default_reviewer|^review_)'
                and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'kpi'::regnamespace)
                and p.proconfig is distinct from array['search_path=public, pg_temp'] order by 1), '{}'::text[], 'each has a fixed search_path');
select is((select string_agg(cmd, ',' order by cmd) from pg_policies where schemaname = 'public' and tablename = 'performance_reviews'), 'INSERT,SELECT,UPDATE', 'no delete policy (G-02)');
select is((select string_agg(coalesce(x.period_start::text, '-') || ' ' || coalesce(x.period_end::text, '-'), ', ' order by c.o)
           from unnest('{2027-Q1,2026-Q4,2026-H2,Q1,2027-Q5,x}'::text[]) with ordinality c(c, o), private.review_period(c.c) x),
  '2027-01-01 2027-03-31, 2026-10-01 2026-12-31, 2026-07-01 2026-12-31, - -, - -, - -', 'a period: a quarter or a half year, anything else has no days');

-- =====================================================================================================
-- 2. Starting
-- =====================================================================================================
select is(pg_temp.matrix(format('select public.start_performance_reviews(%L, %L, %L)', pg_temp.k('last'), pg_temp.k('due'), pg_temp.u('emp'))),
  pg_temp.tops('1', '42501') || ' 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'HR starts a review, nobody else');
select is(pg_temp.values_of('select public.can_start_performance_reviews()::text'), pg_temp.tops('true', 'false') || ' false false false false false false false false true false false false', 'the page asks the same function');
select matches(pg_temp.act('hr', format('select public.start_performance_reviews(%L, %L)', pg_temp.k('next'), pg_temp.k('due'))), '^22023 performance_reviews.cycle', 'not for a quarter that has not started');
select matches(pg_temp.act('hr', format('select public.start_performance_reviews(%L, %L)', '2026-H1', pg_temp.k('due'))), '^22023 performance_reviews.cycle', 'nor for something that is no quarter');
select matches(pg_temp.act('hr', format('select public.start_performance_reviews(%L, current_date - 3)', pg_temp.k('last'))), '^22023 performance_reviews.due_on', 'nor due in the past');
update public.people set joined_on = pg_temp.k('last_to')::date + 1 where id = pg_temp.u('ops');
insert into keep select 'started', pg_temp.val('hr', format('select public.start_performance_reviews(%L, %L)::text', pg_temp.k('last'), pg_temp.k('due')));
select is((select string_agg(u.who || ':' || (s ->> 'why'), ' ' order by u.n) from jsonb_array_elements(pg_temp.k('started')::jsonb -> 'skipped') s
           join users u on u.id = (s ->> 'id')::uuid), 'founder:no_reviewer ops:joined_later hr:own', 'everybody at once: who was skipped, and why');
select is((pg_temp.k('started')::jsonb ->> 'started')::int, (select count(*)::int from public.performance_reviews where cycle = pg_temp.k('last')), 'and how many were started');
select is((select string_agg(u.who || '>' || r.who, ' ' order by u.n) from public.performance_reviews x join users u on u.id = x.person_id join users r on r.id = x.reviewer_id),
  'bh>founder dmh>bh oh>bh hos>bh exec>hos am>hos tl>dmh emp>tl talent>hr fin>bh admin>bh tl2>dmh emp2>tl2',
  'the reviewer is the nearest manager who may review; the heads are the Business Head''s, and the Business Head''s is the Founder (Q-43)');
select is((pg_temp.val('hr', format('select public.start_performance_reviews(%L, %L, %L)::text', pg_temp.k('last'), pg_temp.k('due'), pg_temp.u('emp')))::jsonb #>> '{skipped,0,why}'), 'exists', 'a second one for the same quarter is not made');
select matches(pg_temp.act('hr', format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, %L, %L, current_date)', pg_temp.u('emp'), pg_temp.k('last'), pg_temp.u('tl'))),
  '^23505', 'nor by a direct write');
insert into keep select 'r_' || u.who, x.id::text from public.performance_reviews x join users u on u.id = x.person_id;

create function pg_temp.save(p_id text, p_seen text, p_text text, p_score text default '4', p_goals text default null) returns text language sql as $$
  select format('select public.save_performance_review(%L, %L, %s, %L, null, %L, null)', p_id, p_seen, p_score, p_text, p_goals) $$;
create function pg_temp.seen(p_id text) returns text language sql as $$
  select private.review_text_version(score, strengths, improvements, goals, correction_reason) from public.performance_reviews where id = p_id::uuid $$;

-- =====================================================================================================
-- 3. A draft: who reads it, who writes it
-- =====================================================================================================
select is(pg_temp.matrix(format('select 1 from public.performance_reviews where id = %L', pg_temp.k('r_emp'))), '1 1 1 0 0 0 0 0 1 0 1 0 0 0',
  'a draft: the reviewer, the line, HR, the Founder and the Business Head; never the person');
select is(pg_temp.matrix(pg_temp.save(pg_temp.k('r_emp'), pg_temp.seen(pg_temp.k('r_emp')), 'T405 text')),
  pg_temp.tops('1', '42501') || ' 42501 42501 42501 42501 42501 42501 1 42501 1 42501 42501 42501', 'the reviewer and HR write it');
select is(pg_temp.matrix(format('update public.performance_reviews set strengths = ''x'' where id = %L', pg_temp.k('r_emp'))),
  pg_temp.tops('1', '0') || ' 0 0 0 0 0 0 1 0 1 0 0 0', 'by a direct write too');
select is(pg_temp.values_of(format('select (f.can_edit, f.can_share, f.can_manage, f.can_cancel)::text from public.performance_review_facts(array[%L::uuid]) f', pg_temp.k('r_emp'))),
  pg_temp.tops('(t,t,t,t)', '(f,f,f,f)') || ' (f,f,f,f) - - - - - (t,t,f,f) - (t,f,t,t) - - -', 'the page is told the same: the reviewer writes and shares, HR writes, hands over and cancels');
select is(pg_temp.val('emp', format('select count(*)::text from public.performance_review_facts(array[%L::uuid])', pg_temp.k('r_emp'))) || pg_temp.val('emp', format('select coalesce(public.performance_review_kpis(%L)::text, ''nothing'')', pg_temp.k('r_emp'))),
  '0nothing', 'the person learns nothing of a draft from the functions either');

insert into keep select 'v1', pg_temp.val('tl', format('select public.save_performance_review(%L, %L, 4.5, ''T405 strong start'', ''T405 plan earlier'', ''[{"goal": "T405 two launches", "due_on": "2027-06-30"}]'', null)',
  pg_temp.k('r_emp'), pg_temp.seen(pg_temp.k('r_emp'))));
select is(pg_temp.k('v1'), pg_temp.seen(pg_temp.k('r_emp')), 'a save says what is stored now');
select matches(pg_temp.act('hr', pg_temp.save(pg_temp.k('r_emp'), 'an older one', 'T405 other')), '^22023 .*changed after this page was opened', 'a save from an older copy is refused');
select is((select strengths from public.performance_reviews where id = pg_temp.k('r_emp')::uuid), 'T405 strong start', 'and changes nothing');
select is((select count(*)::int from public.audit_log where table_name = 'performance_reviews' and action = 'update' and record_id = pg_temp.k('r_emp')::uuid),
  (select count(*)::int from public.audit_log where table_name = 'performance_reviews' and action = 'update' and record_id = pg_temp.k('r_emp')::uuid
     and pg_temp.act('tl', format('select public.save_performance_review(%L, ''older'', 4.5, ''T405 strong start '', ''T405 plan earlier'', ''[{"goal": "T405 two launches", "due_on": "2027-06-30"}]'', null)', pg_temp.k('r_emp'))) = '1'),
  'saving the same text again writes nothing');
select matches(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.k('v1'), 'x', '5.5')), '^22023 .*1 to 5', 'a score above 5 is refused');
select matches(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.k('v1'), 'x', '3.3')), '^22023 .*in halves', 'and one that is no half');
select matches(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.k('v1'), 'PAN ABCDE1234F')), '^22023 What went well: this looks like', 'an identity number is refused (G-07)');
select matches(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.k('v1'), 'x', '4', '[{"goal": "PAN ABCDE1234F", "due_on": null}]')), '^22023 Goals: this looks like', 'in a goal too');
select is((select string_agg(left(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.k('v1'), 'x', '4', g.v)), 5), ' ' order by g.o)
           from unnest(array['{}', '["a"]', '[{"goal": 1}]', '[{"goal": "a", "due_on": "2027-02-30"}]', '[{"goal": "a", "who": "b"}]', '[' || repeat('{"goal": "a"},', 10) || '{"goal": "a"}]']) with ordinality g(v, o)),
  '22023 22023 22023 22023 22023 22023', 'goals: a list of at most ten, each a text and a real day');
select matches(pg_temp.act('tl', format('update public.performance_reviews set person_comment = ''x'' where id = %L', pg_temp.k('r_emp'))), '^42501', 'the reviewer does not write the person''s comment');
select matches(pg_temp.act('tl', format('update public.performance_reviews set version = 2 where id = %L', pg_temp.k('r_emp'))), '^42501', 'nor a version');
select matches(pg_temp.act('hr', format('update public.performance_reviews set person_id = %L where id = %L', pg_temp.u('emp2'), pg_temp.k('r_emp'))), '^42501', 'a review does not move to another person');

-- One's own, for everyone who has a draft: not read, not written.
select is((select string_agg(pg_temp.act(u.who, format('select 1 from public.performance_reviews where id = %L', pg_temp.k('r_' || u.who)), false)
                             || left(pg_temp.act(u.who, pg_temp.save(pg_temp.k('r_' || u.who), pg_temp.seen(pg_temp.k('r_' || u.who)), 'x'), false), 5), ' ' order by u.n)
           from users u where pg_temp.k('r_' || u.who) is not null),
  btrim(repeat('042501 ', 13)), 'nobody reads or writes a draft about themselves, whatever their role');
select matches(pg_temp.act('hr', format('select public.start_performance_reviews(%L, %L, %L)', pg_temp.k('last'), pg_temp.k('due'), pg_temp.u('hr'))) || (select count(*) from public.performance_reviews where person_id = pg_temp.u('hr')), '10', 'HR does not start their own');
select is(pg_temp.val('hr', format('select count(*)::text from public.performance_reviewers(%L)', pg_temp.u('hr'))), '0', 'nor choose who reviews them');

-- =====================================================================================================
-- 4. The KPI numbers, live while it is a draft
-- =====================================================================================================
create function pg_temp.kpi(p text, p_id text, p_code text, p_key text) returns text language sql as $$
  select pg_temp.val(p, format('select k ->> %L from jsonb_array_elements(public.performance_review_kpis(%L) -> ''kpis'') k where k ->> ''code'' = %L', p_key, p_id, p_code)) $$;
select is(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'value') || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'target') || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'weight')
  || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'complete') || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'end'),
  '70 90 100.00 true ' || pg_temp.k('last_to'), 'the newest number of the quarter with its target, weight and completeness');
select is((select string_agg((p ->> 'num') || '/' || (p ->> 'den') || case when (p ->> 'complete')::boolean then '' else '?' end, ' ')
           from jsonb_array_elements(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-02', 'periods')::jsonb) p), '9/10 8/10? 7/10', 'and every month of it, oldest first, never one average');
select is(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-05', 'weight') || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-05', 'active'), '40.00 true', 'L-6: the weight of the last day of the quarter, not of today');
select is(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-01', 'measured') || coalesce(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'EMP-01', 'value'), ' missing'), 'false missing', 'a KPI nobody measured is there, without a number (G-10)');
select is(pg_temp.kpi('tl', pg_temp.k('r_emp'), 'ADS-03', 'value') || ' ' || pg_temp.kpi('tl', pg_temp.k('r_emp'), 'ADS-03', 'listed'), '405050 false', 'what was measured in an earlier role is there too, marked');
select is(pg_temp.val('hr', format('select (k - ''name'')::text from jsonb_array_elements(public.performance_review_kpis(%L) -> ''kpis'') k where k ->> ''code'' = ''ADS-03''', pg_temp.k('r_emp'))),
  '{"code": "ADS-03", "hidden": true}', 'HR gets the name of a KPI made of money and nothing else');
select is(pg_temp.kpi('hr', pg_temp.k('r_emp'), 'EMP-02', 'value'), '70', 'and the others as they are');

-- =====================================================================================================
-- 5. Sharing
-- =====================================================================================================
create function pg_temp.share(p_id text) returns text language sql as $$
  select format('select public.share_performance_review(%L, %L)', p_id, pg_temp.seen(p_id)) $$;
select matches(pg_temp.act('hos', pg_temp.share(pg_temp.k('r_exec'))), '^22023 .*write a score', 'an empty review is not shared');
select is(pg_temp.act('hos', format('select public.save_performance_review(%L, %L, 3, ''T405 calls'', null, ''[{"goal": "T405 more", "due_on": null}]'', null)', pg_temp.k('r_exec'), pg_temp.seen(pg_temp.k('r_exec')))), '1', 'a goal may wait for its day while the review is written');
select matches(pg_temp.act('hos', pg_temp.share(pg_temp.k('r_exec'))), '^22023 .*every goal needs', 'but not when it is shared');
select is(pg_temp.matrix(pg_temp.share(pg_temp.k('r_emp'))), pg_temp.tops('1', '22023') || ' 22023 22023 22023 22023 22023 22023 1 22023 42501 22023 22023 22023',
  'only the reviewer shares it; HR does not');
select matches(pg_temp.act('tl', format('select public.share_performance_review(%L, ''older'')', pg_temp.k('r_emp'))), '^22023 .*changed after', 'and only the text they were looking at');
select is(pg_temp.act('tl', pg_temp.share(pg_temp.k('r_emp'))), '1', 'the Team Lead shares it');
select is((select status::text || ' ' || (completed_at = now())::text || ' ' || (kpi_snapshot is not null)::text from public.performance_reviews where id = pg_temp.k('r_emp')::uuid), 'submitted true true', 'with the database''s time and the KPI numbers');

-- The numbers, targets, weights and what counts move on; the review does not.
update public.kpi_measurements set numerator = 1, actual_value = 10, target_value = 5, data_complete = false where kpi_code = 'EMP-02';
update public.kpi_definitions set weight = null, active = false, name = 'T405 renamed' where code = 'EMP-02';
insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, baseline_value, effective_from) values ('EMP-02', 'person', pg_temp.u('emp'), 'month', 1, 1, '2020-01-02');
select is((select string_agg(pg_temp.kpi(w, pg_temp.k('r_emp'), 'EMP-02', 'value') || ' ' || pg_temp.kpi(w, pg_temp.k('r_emp'), 'EMP-02', 'target') || ' ' || pg_temp.kpi(w, pg_temp.k('r_emp'), 'EMP-02', 'weight')
             || ' ' || pg_temp.kpi(w, pg_temp.k('r_emp'), 'EMP-02', 'active') || ' ' || pg_temp.kpi(w, pg_temp.k('r_emp'), 'EMP-02', 'complete'), ', ') from unnest('{emp,tl,hr}'::text[]) w),
  '70 90 100.00 true true, 70 90 100.00 true true, 70 90 100.00 true true', 'frozen: value, target, weight, whether it counts and completeness, for every reader');
select is(pg_temp.val('hr', format('select (k ->> ''hidden'') || coalesce(k ->> ''value'', '''') from jsonb_array_elements(public.performance_review_kpis(%L) -> ''kpis'') k where k ->> ''code'' = ''ADS-03''', pg_temp.k('r_emp'))), 'true', 'HR still sees no money in it');
select is(pg_temp.kpi('emp', pg_temp.k('r_emp'), 'ADS-03', 'value'), '405050', 'the person does');
select is(pg_temp.matrix('select kpi_snapshot from public.performance_reviews'), btrim(repeat('42501 ', 14)), 'and nobody reads the column itself');
select is(pg_temp.matrix(format('select 1 from public.performance_reviews where id = %L', pg_temp.k('r_emp'))), '1 1 1 0 0 0 0 0 1 1 1 0 0 0', 'a shared review: the person too');
select is(pg_temp.values_of(format('select (public.performance_review_kpis(%L) is not null)::text', pg_temp.k('r_emp'))), 'true true true false false false false false true true true false false false', 'its numbers: the same people');

-- Shared: nothing changes any more, for anybody.
select is((select string_agg(distinct left(pg_temp.act(u.who, format('update public.performance_reviews set %s where id = %L', s, pg_temp.k('r_emp')), false), 5), ' ')
           from users u, unnest(array['score = 1', 'strengths = ''y''', 'improvements = null', 'goals = null', 'due_on = due_on + 1', 'cycle = ''2025-Q1''', 'status = ''draft''',
             'status = ''cancelled''', 'completed_at = null', 'person_comment = ''y''', 'acknowledged_at = now()', 'kpi_snapshot = null', 'version = 3', format('reviewer_id = %L', pg_temp.u('dmh'))]) s),
  '0 42501', 'no role changes any column of a shared review, its reviewer, HR and the person included');
select matches(pg_temp.act('tl', pg_temp.save(pg_temp.k('r_emp'), pg_temp.seen(pg_temp.k('r_emp')), 'x')), '^22023 .*not a draft any more', 'the form says so');

-- =====================================================================================================
-- 6. The person acknowledges
-- =====================================================================================================
select is(pg_temp.matrix(format('select public.acknowledge_performance_review(%L, ''x'')', pg_temp.k('r_emp'))), '22023 22023 22023 22023 22023 22023 22023 22023 22023 1 22023 22023 22023 22023', 'only the person acknowledges');
select is(pg_temp.matrix(format('update public.performance_reviews set status = ''acknowledged'' where id = %L', pg_temp.k('r_emp'))), pg_temp.tops('42501', '0') || ' 0 0 0 0 0 0 42501 1 42501 0 0 0', 'by a direct write too');
select matches(pg_temp.act('emp', format('select public.acknowledge_performance_review(%L, ''PAN ABCDE1234F'')', pg_temp.k('r_emp'))), '^22023 Comment: this looks like', 'no identity number in the comment');
select matches(pg_temp.act('emp', format('update public.performance_reviews set status = ''acknowledged'', score = 5 where id = %L', pg_temp.k('r_emp'))), '^42501', 'and nothing else changes with it');
select is((select string_agg(left(pg_temp.act('emp', format('update public.performance_reviews set status = ''acknowledged'', %s where id = %L', x, pg_temp.k('r_emp'))), 5), ' ') from unnest('{goals = null,correction_reason = ''y''}'::text[]) x),
  '42501 42501', 'not the goals either');
select is(pg_temp.act('emp', format('select public.acknowledge_performance_review(%L, ''  T405 thank you '')', pg_temp.k('r_emp'))), '1', 'the person acknowledges with a comment');
select is((select status || ' ' || person_comment || ' ' || (acknowledged_at = now()) from public.performance_reviews where id = pg_temp.k('r_emp')::uuid), 'acknowledged T405 thank you true', 'kept with the database''s time');
select matches(pg_temp.act('emp', format('select public.acknowledge_performance_review(%L, ''again'')', pg_temp.k('r_emp'))) || pg_temp.act('emp', format('update public.performance_reviews set person_comment = ''again'' where id = %L', pg_temp.k('r_emp'))),
  '^22023 .*nothing to acknowledge.*42501', 'once');
select is((select string_agg(distinct left(pg_temp.act(u.who, format('update public.performance_reviews set %s where id = %L', s, pg_temp.k('r_emp')), false), 5), ' ')
           from users u, unnest(array['score = 1', 'status = ''submitted''', 'status = ''draft''', 'status = ''cancelled''', 'acknowledged_at = null', 'person_comment = null']) s), '0 42501', 'an acknowledged review is final for every role');

-- =====================================================================================================
-- 7. Corrections are new versions
-- =====================================================================================================
create function pg_temp.fix(p_id text, p_why text default 'T405 wrong month') returns text language sql as $$ select format('select public.correct_performance_review(%L, %L)', p_id, p_why) $$;
select is(pg_temp.matrix(pg_temp.fix(pg_temp.k('r_emp'))), pg_temp.tops('1', '42501') || ' 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'only the reviewer opens a correction');
select matches(pg_temp.act('tl', pg_temp.fix(pg_temp.k('r_emp'), '  ')), '^22023 .*say why', 'with a reason');
select matches(pg_temp.act('hr', format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, version, replaces_id) values (%L, ''2025-Q1'', %L, current_date, 2, %L)', pg_temp.u('emp'), pg_temp.u('tl'), pg_temp.k('r_emp'))),
  '^42501', 'and not by writing a row that says it is one');
insert into keep select 'r2', pg_temp.val('tl', pg_temp.fix(pg_temp.k('r_emp')));
select is((select x.version || ' ' || x.status || ' ' || x.score || ' ' || x.strengths || ' ' || x.correction_reason || ' ' || (x.replaces_id = pg_temp.k('r_emp')::uuid) || ' ' || (x.kpi_snapshot is null) from public.performance_reviews x where x.id = pg_temp.k('r2')::uuid),
  '2 draft 4.5 T405 strong start T405 wrong month true true', 'version 2 starts from the same text');
select matches(pg_temp.act('tl', pg_temp.fix(pg_temp.k('r_emp'))), '^22023 .*once at a time', 'one correction at a time');
select is(pg_temp.val('emp', 'select string_agg(version || '' '' || status, '', '' order by version) from public.performance_reviews'), '1 acknowledged', 'the person still sees version 1 only');
select is(pg_temp.act('tl', format('update public.performance_reviews set status = ''cancelled'' where id = %L', pg_temp.k('r2')), false), '1', 'the reviewer may drop a correction');
select matches(pg_temp.act('tl2', format('update public.performance_reviews set status = ''cancelled'' where id = %L', pg_temp.k('r_emp2'))), '^42501', 'but not the review HR started');
insert into keep select 'v2', pg_temp.val('tl', format('select public.save_performance_review(%L, %L, 5, ''T405 strong start and end'', null, null, ''T405 wrong month'')', pg_temp.k('r2'), pg_temp.seen(pg_temp.k('r2'))));
select is(pg_temp.act('tl', format('select public.share_performance_review(%L, %L)', pg_temp.k('r2'), pg_temp.k('v2'))), '1', 'version 2 is shared');
select is(pg_temp.val('emp', 'select string_agg(version || '' '' || status || '' '' || score || '' '' || strengths, '', '' order by version) from public.performance_reviews'),
  '1 acknowledged 4.5 T405 strong start, 2 submitted 5.0 T405 strong start and end', 'the person reads both, and version 1 is as it was');
select is(pg_temp.kpi('emp', pg_temp.k('r_emp'), 'EMP-02', 'value') || ' ' || pg_temp.kpi('emp', pg_temp.k('r2'), 'EMP-02', 'value'), '70 10', 'each version keeps the numbers of the day it was shared');
select is(pg_temp.act('emp', format('select public.acknowledge_performance_review(%L)', pg_temp.k('r2')), false), '1', 'and version 2 is acknowledged on its own');
select matches(pg_temp.act('tl', pg_temp.fix(pg_temp.k('r_emp'))), '^22023 .*newest shared version', 'only the newest version is corrected');

-- A version that was replaced before it was acknowledged; HR is the reviewer of its own report.
select is(pg_temp.act('hr', pg_temp.save(pg_temp.k('r_talent'), pg_temp.seen(pg_temp.k('r_talent')), 'T405 hiring')) || pg_temp.act('hr', pg_temp.share(pg_temp.k('r_talent'))), '11', 'HR writes and shares the review of its own report');
insert into keep select 'r_talent2', pg_temp.val('hr', pg_temp.fix(pg_temp.k('r_talent')));
select is(pg_temp.act('hr', pg_temp.share(pg_temp.k('r_talent2'))), '1', 'a review nobody acknowledged yet is corrected too');
select matches(pg_temp.act('talent', format('select public.acknowledge_performance_review(%L)', pg_temp.k('r_talent'))), '^22023 .*a newer version replaced', 'then the person acknowledges the newer one');
select is(pg_temp.act('talent', format('select public.acknowledge_performance_review(%L)', pg_temp.k('r_talent2'))), '1', 'which works');

-- =====================================================================================================
-- 8. Another manager, and people who left
-- =====================================================================================================
-- emp2 moves from tl2 to tl while a draft is written.
select is(pg_temp.act('tl2', pg_temp.save(pg_temp.k('r_emp2'), pg_temp.seen(pg_temp.k('r_emp2')), 'T405 by the old lead')), '1', 'the old lead wrote the draft');
update public.people set manager_id = pg_temp.u('tl') where id = pg_temp.u('emp2');
select is(pg_temp.val('tl2', format('select (f.can_edit, f.can_share, f.reviewer_ok)::text from public.performance_review_facts(array[%L::uuid]) f', pg_temp.k('r_emp2'))), '(t,t,f)', 'who was named still finishes it; the page says the manager changed');
select is(pg_temp.val('tl', format('select (f.can_edit, f.can_share)::text from public.performance_review_facts(array[%L::uuid]) f', pg_temp.k('r_emp2'))), '(t,f)', 'the new manager reads and adds to it, and does not share it');
select is(left(pg_temp.act('tl2', format('update public.performance_reviews set due_on = due_on + 300 where id = %L', pg_temp.k('r_emp2'))), 5)
  || ' ' || left(pg_temp.act('tl', format('update public.performance_reviews set due_on = due_on + 300 where id = %L', pg_temp.k('r_emp2'))), 5)
  || ' ' || pg_temp.act('hr', format('update public.performance_reviews set due_on = due_on + 1 where id = %L', pg_temp.k('r_emp2'))),
  '42501 42501 1', 'M-1: neither the reviewer nor a Team Lead above moves the due day by a direct write; HR does');
select is(pg_temp.val('hr', format('select string_agg(name, '', '') from public.performance_reviewers(%L) where id in (%L, %L)', pg_temp.u('emp2'), pg_temp.u('tl'), pg_temp.u('tl2'))),
  (select coalesce(display_name, full_name) from public.people where id = pg_temp.u('tl')), 'HR may name the new manager, not the old one');
select is(pg_temp.act('hr', format('update public.performance_reviews set reviewer_id = %L where id = %L', pg_temp.u('tl'), pg_temp.k('r_emp2'))), '1', 'and hands the draft over');
select is(pg_temp.val('tl2', 'select count(*)::text from public.performance_reviews where person_id = ' || quote_literal(pg_temp.u('emp2'))), '0', 'the old lead does not read it any more');
select is(pg_temp.act('tl', pg_temp.share(pg_temp.k('r_emp2'))), '1', 'the new manager shares it');
-- The reviewer leaves: the shared review is corrected by the manager after them.
update public.people set manager_id = pg_temp.u('tl2') where id = pg_temp.u('emp2');
select is(pg_temp.act('tl2', pg_temp.fix(pg_temp.k('r_emp2')), false) || pg_temp.act('tl', pg_temp.fix(pg_temp.k('r_emp2')), false), '11', 'after the next change both the reviewer and the manager of today may correct it');
select is(left(pg_temp.act('dmh', pg_temp.fix(pg_temp.k('r_emp'))), 5), '42501', 'while the reviewer is still the manager, nobody above them does');
insert into keep select 'r_emp2b', pg_temp.val('tl2', pg_temp.fix(pg_temp.k('r_emp2')));
select is((select u.who from public.performance_reviews x join users u on u.id = x.reviewer_id where x.id = pg_temp.k('r_emp2b')::uuid) || ' ' || pg_temp.act('tl2', pg_temp.share(pg_temp.k('r_emp2b'))),
  'tl2 1', 'L-6: a correction of the manager of today names them, so they can share it');

update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = pg_temp.u('exec');
select matches(pg_temp.act('hos', format('update public.performance_reviews set status = ''submitted'' where id = %L', pg_temp.k('r_exec'))), '^22023 .*has left', 'a review is not shared with someone who left');
select is(pg_temp.val('hos', format('select (f.can_share, f.person_left)::text from public.performance_review_facts(array[%L::uuid]) f', pg_temp.k('r_exec'))), '(f,t)', 'the page says so');
select is(pg_temp.act('hr', format('update public.performance_reviews set status = ''cancelled'' where id = %L', pg_temp.k('r_exec'))), '1', 'HR cancels it');
select matches(pg_temp.act('hr', format('update public.performance_reviews set status = ''draft'' where id = %L', pg_temp.k('r_exec'))), '^42501', 'for good');
select matches(pg_temp.act('hr', format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, ''2025-Q1'', %L, current_date)', pg_temp.u('exec'), pg_temp.u('hos'))), '^22023 .*has left', 'and starts none for them');

-- =====================================================================================================
-- 9. Direct writes to a draft (review M-1): the period, the due day and an empty review
-- =====================================================================================================
-- The Head of Sales shared the review of the Account Manager, who then moved to the Operations Head. The money of the
-- running quarter is not the Head of Sales's to see any more.
select is(pg_temp.act('hos', pg_temp.save(pg_temp.k('r_am'), pg_temp.seen(pg_temp.k('r_am')), 'T405 brands')) || pg_temp.act('hos', pg_temp.share(pg_temp.k('r_am'))), '11', 'the Head of Sales shares a review');
update public.people set manager_id = pg_temp.u('oh') where id = pg_temp.u('am');
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete)
select 'SAL-06', 'person', pg_temp.u('am'), p.period_start, p.period_end, 7654300, 1, 7654300, true from kpi.period_of('month', work.local_date(now())) p;
insert into keep select 'now', to_char(work.local_date(now()), 'YYYY-"Q"Q');
insert into keep select 'r_am2', pg_temp.val('hos', pg_temp.fix(pg_temp.k('r_am')));
select is(pg_temp.val('hos', format('select public.can_see_person(%L)::text || public.can_see_kpi(''SAL-06'', ''person'', %1$L)::text', pg_temp.u('am'))), 'falsefalse', 'premise: a former manager sees neither the person''s file nor that KPI');
select matches(pg_temp.act('hos', format('update public.performance_reviews set cycle = %L where id = %L', pg_temp.k('now'), pg_temp.k('r_am2'))), '^42501 .*its period and its version do not change', 'M-1: a former manager does not move a correction to the running quarter');
select is(pg_temp.val('hos', format('select (public.performance_review_kpis(%L)::text ~ ''7654300'')::text', pg_temp.k('r_am2'))), 'false', 'M-1: so the money figure of the running quarter does not reach them');
select is((select string_agg(distinct left(pg_temp.act(w, format('update public.performance_reviews set cycle = %L where id = %L', c, pg_temp.k('r_am2')), false), 5), ' ')
           from unnest('{hos,hr,bh,founder,dmh,tl}'::text[]) w, unnest(array['2025-Q1', 'anything', pg_temp.k('last') || ' ']) c), '0 42501', 'M-1: nobody moves a review to another period, HR included');
select matches(pg_temp.act('hos', format('update public.performance_reviews set due_on = due_on + 300 where id = %L', pg_temp.k('r_am2'))), '^42501 .*HR sets the day', 'M-1: nor its due day');

-- Whole or not shared, by a direct write as by the page. hos is the reviewer; the draft is a correction, so it needs a reason.
select is((select string_agg(regexp_replace(pg_temp.act('hos', format('update public.performance_reviews set status = ''submitted'', %s where id = %L', x.v, pg_temp.k('r_am2')), false), '^22023 performance_reviews: ', ''), '; ' order by x.o)
           from unnest(array['score = null', 'strengths = null, improvements = null', 'strengths = ''  '', improvements = ''''', 'goals = ''[{"goal": "a", "due_on": null}]''',
                             'goals = ''[{"goal": " ", "due_on": "2027-06-30"}]''', 'correction_reason = null']) with ordinality x(v, o)),
  'write a score and what went well or what to improve first; write a score and what went well or what to improve first; write a score and what went well or what to improve first; every goal needs a text and a date; every goal needs a text and a date; say why the review is corrected',
  'M-1: an empty review, a goal without a date and a correction without a reason are not shared by a direct write');
select is(pg_temp.act('hos', format('update public.performance_reviews set status = ''submitted'' where id = %L', pg_temp.k('r_am2')), false), '1', 'control: whole, it is');
select is((select string_agg(left(pg_temp.act('hr', format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, %L, %L, current_date)', pg_temp.u('emp'), c, pg_temp.u('tl')), false), 5), ' ' order by o)
           from unnest(array['nonsense', '', pg_temp.k('last') || ' ', ' ' || pg_temp.k('last'), lower(pg_temp.k('last')), pg_temp.k('last') || E'\n', '2025-Q1']) with ordinality c(c, o)),
  '22023 22023 22023 22023 22023 22023 1', 'M-1: HR files a real period, written one way, so there is no second review of it through spelling');

-- L-1: nothing but the pages writes a review.
select is((select string_agg(p || ' ' || has_table_privilege('service_role', 'public.performance_reviews', p), ', ' order by o) from unnest('{select,insert,update,delete,truncate}'::text[]) with ordinality x(p, o)),
  'select true, insert false, update false, delete false, truncate false', 'L-1: the service role reads reviews and writes none');

-- Only the Operations Head above them (nobody with reviews): the Business Head. TODO(user question, 2026-12-27). With
-- P2-T11 the Founder and the Business Head may review anybody.
create function pg_temp.tops2(p_yes text, p_no text) returns text language sql as $$
  select case when pg_temp.val('founder', 'select public.can_start_performance_reviews()::text') = 'true' then p_yes else p_no end $$;
select is(private.default_reviewer(pg_temp.u('am')), pg_temp.u('bh'), 'HR''s start names the Business Head for them');
select is(pg_temp.val('hr', format('select string_agg(u.who, '' '' order by u.n) from public.performance_reviewers(%L) r join pg_temp.users u on u.id = r.id', pg_temp.u('am'))) , pg_temp.tops2('founder bh', 'bh'), 'whoever has only the Operations Head above them is reviewed by the Business Head');
select is(pg_temp.val('hr', format('select string_agg(u.who, '' '' order by u.n) from public.performance_reviewers(%L) r join pg_temp.users u on u.id = r.id', pg_temp.u('emp'))) , pg_temp.tops2('founder bh dmh tl', 'dmh tl'), 'whoever has a reviewer above them is not');
select is((select k.roles::text from private.handover_kinds() k where k.kind = 'performance_review'), '{founder,business_head,digital_marketing_head,sales_head,team_lead,hr}', 'and a review to write can be handed over to the Business Head');

-- Which number, and until when it can change. Asked of the snapshot itself, for days around today.
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete, breakdown)
select v.code, 'person', pg_temp.u('dmh'), p.period_start, p.period_end, v.num, 10, v.num, true, v.b
from (values ('EMP-02', 0, 1, null::jsonb), ('EMP-02', 1, 2, null), ('EMP-02', 2, 3, null), ('EMP-03', 2, 4, null),
             ('EMP-05', 1, 5, jsonb_build_array(jsonb_build_object('by', 'open_until', 'key', 'yyyymmdd', 'num', to_char(work.local_date(now()), 'YYYYMMDD')::int)))) v(code, ago, num, b)
cross join lateral kpi.period_of('month', (date_trunc('month', work.local_date(now())) - make_interval(months => v.ago))::date) p;
create function pg_temp.shot(p_code text) returns text language sql stable as $$
  select (k ->> 'value') || ' ' || (k ->> 'running') || ' ' || coalesce(k ->> 'open_until', 'final')
  from jsonb_array_elements(kpi.review_snapshot(pg_temp.u('dmh'), (date_trunc('month', work.local_date(now())) - interval '3 months')::date, (select period_end from kpi.period_of('month', work.local_date(now())))) -> 'kpis') k
  where k ->> 'code' = p_code $$;
select is(pg_temp.shot('EMP-02'), '2 false ' || (select period_end from kpi.period_of('month', work.local_date(now()))), 'L-6, L-4: the last finished month before the running one, and it can change until this month is over');
select is(pg_temp.shot('EMP-03'), '4 false final', 'L-4: a number of two months ago is final');
select is(pg_temp.shot('EMP-05'), '5 false ' || work.local_date(now()), 'L-4: a row that says its own last day keeps it');

-- =====================================================================================================
-- 10. Nothing leaks beside the review
-- =====================================================================================================
select is((select count(*)::int from public.audit_log a where a.table_name = 'performance_reviews' and concat(a.before::text, a.after::text) ~ '(T405 (strong|plan|two|calls|by the|wrong|thank)|405050)'), 0, 'the audit log holds no text and no number of a review');
select ok(exists (select 1 from public.audit_log a where a.table_name = 'performance_reviews' and a.action = 'update' and a.after ->> 'strengths' = '[masked, changed]' and a.actor_id = pg_temp.u('tl')), 'it says who changed it');
select is((select count(*)::int from public.notifications n where n.record_type = 'performance_review' or concat_ws(' ', n.title, n.body) ~* 'T405|performance review'), 0, 'nobody is sent anything: docs/03 names no message for a review');
select is(pg_temp.act('hr', 'delete from public.performance_reviews', false), '42501 permission denied for table performance_reviews', 'and nothing is deleted');

select * from finish();
rollback;
