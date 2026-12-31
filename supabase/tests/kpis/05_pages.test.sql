-- P4-T04: what the KPI pages read and write (docs/02 F19, docs/04 §3): who opens which scorecard, who sets targets and
-- weights (all 14 roles by direct access), that a finished period keeps its target, weight and state, that an old form
-- never overwrites newer data, the records behind a number, and the history. Fixtures are fictional and rolled back.
begin;
select plan(74);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);
create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.m(n int) returns uuid language sql immutable as $$ select ('40500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;

-- Signs in and runs q. p_keep: the writes stay; else they are undone. The number of rows, or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text, p_keep boolean default true) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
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
-- One value as that person.
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(left(pg_temp.act(u.id, q, false), 5), ' ' order by u.n) from pg_temp.users u $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.id, q), '-'), ' ' order by u.n) from pg_temp.users u $$;
create function pg_temp.everyone(t text) returns text language sql immutable as $$ select btrim(repeat(t || ' ', 14)) $$;

-- The running week and the one before it, by the database's own rule.
create temp table w on commit drop as
  select t.period_start as this_start, t.period_end as this_end, l.period_start as last_start, l.period_end as last_end
  from kpi.period_of('week', work.local_date(now())) t, kpi.period_of('week', work.local_date(now()) - 7) l;
grant select on w to authenticated;
create function pg_temp.w(c text) returns date language sql stable as $$ select (to_jsonb(w) ->> c)::date from pg_temp.w w $$;

-- Measurements: OPS-04 (tasks) of last week and this week for the company, last week for the Social media department and
-- the Employee; the Founder's projects; the deals total FND-04 for the company; last week's BH-03, incomplete.
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, target_value, source_record_ids, data_complete)
select pg_temp.m(n), c, t, s, case when last then pg_temp.w('last_start') else pg_temp.w('this_start') end,
       case when last then pg_temp.w('last_end') else pg_temp.w('this_end') end, num, den, num, tgt, src, ok
from (values
  (1, 'OPS-04', 'company', null::uuid, true, 40, null::int, 30, (select array_agg(id order by id) from public.tasks), true),
  (2, 'OPS-04', 'company', null, false, 12, null, null, (select array_agg(id order by id) from (select id from public.tasks order by id limit 12) x), true),
  (3, 'OPS-04', 'department', pg_temp.dept('social_media'), true, 40, null, null, (select array_agg(id order by id) from public.tasks), true),
  (4, 'FND-01', 'person', pg_temp.u('founder'), true, 4, 6, null, (select array_agg(id order by id) from (select id from public.projects order by id limit 2) x), true),
  (5, 'FND-04', 'company', null, true, 55000000, null, null, (select array_agg(id order by id) from public.opportunities), true),
  (6, 'BH-03', 'person', pg_temp.u('bh'), true, 3, 6, null, null, false),
  (7, 'OPS-04', 'person', pg_temp.u('emp'), true, 5, null, null, null, true)) v(n, c, t, s, last, num, den, tgt, src, ok);

-- ---- whose scorecards ------------------------------------------------------------------------------------------
create function pg_temp.lists(p text) returns text language sql as $$
  select pg_temp.values_of(format($q$select count(*) from public.kpi_scorecards() where scope_type = %L$q$, p)) $$;
select is(pg_temp.val(pg_temp.u('emp'), $$select string_agg(scope_type || ' ' || name || ' ' || can_set, ', ') from public.kpi_scorecards()$$),
  (select 'person ' || coalesce(display_name, full_name) || ' false' from public.people where id = pg_temp.u('emp')), 'an employee opens their own scorecard only, and sets nothing');
select is(pg_temp.lists('company'), '1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'the company: Founder, Business Head and HR');
select is(pg_temp.values_of($$select bool_and(public.can_see_kpi_scope(scope_type, scope_id)) from public.kpi_scorecards()$$), pg_temp.everyone('true'), 'everything listed may be opened (can_see_kpi_scope)');
select is(pg_temp.values_of($$select (select count(*) from public.kpi_scorecards() where scope_type in ('department', 'unit'))
    = (select count(*) from public.departments d where d.active and public.can_see_kpi_scope('department', d.id)) + (select count(*) from public.business_units b where coalesce(b.active, true) and public.can_see_kpi_scope('unit', b.id))$$),
  pg_temp.everyone('true'), 'and no department or unit that may be opened is missing');
select is(pg_temp.val(pg_temp.u('tl'), $$select string_agg(distinct scope_type, ',' order by scope_type) filter (where can_set) || ' / ' || bool_or(can_set) filter (where scope_id = public.current_person_id()) from public.kpi_scorecards()$$),
  'department,person / false', 'a Team Lead sets targets for their people and departments, not for themself');
select is(pg_temp.val(pg_temp.u('founder'), 'select scope_id::text from public.kpi_scorecards() limit 1'), pg_temp.u('founder')::text, 'one''s own comes first');

-- ---- reading one -----------------------------------------------------------------------------------------------
select is(pg_temp.values_of($$select count(*) from public.kpi_scorecard('company', null)$$), '2 2 0 0 0 0 0 0 0 0 2 0 0 0', 'the company''s scorecard: what is measured for it, for the three who see it; nobody else a row');
select is(pg_temp.values_of($$select coalesce(trim_scale(actual)::text, '-') || '/' || hidden from public.kpi_scorecard('company', null, false, 'FND-04')$$),
  '55000000/false 55000000/false - - - - - - - - -/true - - -', 'money (docs/04 §3 note 9): HR is told that it is not shown, and gets no figure');
select is(pg_temp.val(pg_temp.u('hr'), $$select num_nonnulls(active, weight, target, baseline, measurement_id, period_start, numerator, breakdown, computed_at) || ' ' || past from public.kpi_scorecard('company', null, false, 'FND-04')$$), '0 []', 'nor a period or a past value');
select is(pg_temp.values_of(format($$select count(*) from public.kpi_scorecard('person', %L)$$, pg_temp.u('tl'))),
  (select string_agg(case when who in ('founder', 'bh', 'dmh', 'tl', 'hr') then '13' else '0' end, ' ' order by n) from users), 'a Team Lead''s: 7 of the role and 6 of their department, for them, their line and HR');
select is(pg_temp.val(pg_temp.u('founder'), $$select period_end = pg_temp.w('this_end') and running and actual = 12 and jsonb_array_length(past) = 2 from public.kpi_scorecard('company', null, false, 'OPS-04')$$), 'true', 'the running period comes first, marked as running, with the past behind it');
select is(pg_temp.val(pg_temp.u('founder'), $$select period_end = pg_temp.w('last_end') and not running and actual = 40 and target = 30 and jsonb_array_length(past) = 1 from public.kpi_scorecard('company', null, true, 'OPS-04')$$), 'true', 'or the last finished one, with the target it had');
-- A change of role: OPS-04 was measured for the Employee last week, BH-01 three weeks ago, neither is an Employee's KPI.
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete, breakdown) values
  (pg_temp.m(9), 'BH-01', 'person', pg_temp.u('emp'), pg_temp.w('last_start') - 14, pg_temp.w('last_end') - 14, 1, 2, 50, true, null),
  (pg_temp.m(10), 'FND-04', 'person', pg_temp.u('emp'), pg_temp.w('last_start'), pg_temp.w('last_end'), 700, null, 700, true, null),
  (pg_temp.m(11), 'FND-03', 'person', pg_temp.u('emp'), pg_temp.w('last_start'), pg_temp.w('last_end'), null, 0, null, true, '[{"by": "status", "key": "split_only", "num": 1}]');
create function pg_temp.listed(p_who text, p_finished boolean) returns text language sql as $$
  select pg_temp.val(pg_temp.u(p_who), format($q$select string_agg(code || ' ' || source || ' ' || role || ' ' || coalesce(trim_scale(actual)::text, case when hidden then 'hidden' else '-' end), ', ' order by code)
    from public.kpi_scorecard('person', %L, %L) where source <> 'role'$q$, pg_temp.u('emp'), p_finished)) $$;
select is(array[pg_temp.listed('emp', true), pg_temp.listed('emp', false)], array_fill('FND-03 earlier founder -, FND-04 earlier founder 700, OPS-04 earlier operations_head 5'::text, array[2]),
  'after a change of role the last results stay, with the role they belong to; what is older does not');
select is(pg_temp.listed('hr', true), 'FND-03 earlier founder -, FND-04 earlier founder hidden, OPS-04 earlier operations_head 5', 'money of an earlier role is not shown to HR either');
select is(pg_temp.val(pg_temp.u('emp'), format($$select string_agg(code || ' ' || source, ',' order by code) from public.kpi_scorecard('person', %L) where source = 'role'$$, pg_temp.u('emp'))),
  'EMP-01 role,EMP-02 role,EMP-03 role,EMP-04 role,EMP-05 role,EMP-06 role,EMP-07 role,EMP-08 role,EMP-09 role', 'beside the KPIs of today''s role');
select is(pg_temp.val(pg_temp.u('emp'), format($$select code || ' ' || trim_scale(actual) || ' ' || source from public.kpi_scorecard('person', %L, false, 'BH-01')$$, pg_temp.u('emp'))), 'BH-01 50 earlier', 'an older one opens by its code');
select is(pg_temp.val(pg_temp.u('emp'), format($$select count(*) from public.kpi_scorecard('person', %L, false, 'FND-01')$$, pg_temp.u('emp'))), '0', 'and not one that was never measured for them');
select is(pg_temp.val(pg_temp.u('emp'), format($$select string_agg(code || ' ' || (past -> -1 ->> 'split'), ', ' order by code) from public.kpi_scorecard('person', %L) where source = 'earlier'$$, pg_temp.u('emp'))), 'FND-03 true, FND-04 false, OPS-04 false', 'a period of several numbers that are never one says so');

-- ---- setting a target: who, by the function and by the table ----------------------------------------------------
create function pg_temp.set_for(p_code text, p_scope text, p_id uuid) returns text language sql as $$
  select pg_temp.matrix(format('select public.set_kpi_target(%L, %L, %L, current_date + 30, 90, 70, null)', p_code, p_scope, p_id)) $$;
select is(pg_temp.set_for('EMP-01', 'person', pg_temp.u('emp')), '1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'for an employee: Founder, Business Head and the Team Lead above them');
select is(pg_temp.set_for('TL-01', 'person', pg_temp.u('tl')), '1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'for the Team Lead: not themself');
select is(pg_temp.set_for('OPS-04', 'department', pg_temp.dept('social_media')), '1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'for their department: the Team Lead too');
select is(array[pg_temp.set_for('FND-01', 'role', null), pg_temp.set_for('FND-01', 'company', null), pg_temp.set_for('FND-01', 'unit', pg_temp.unit('agency'))],
  array_fill('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'::text, array[3]), 'for a role, the company or a unit: Founder and Business Head');
select is(pg_temp.matrix(format($$insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values ('EMP-01', 'person', %L, (select cadence from public.kpi_definitions where code = 'EMP-01'), 1, current_date + 40)$$, pg_temp.u('emp'))),
  '1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'writing the table directly: the same people');
select is(pg_temp.matrix('delete from public.kpi_targets'), pg_temp.everyone('42501'), 'and nobody deletes one (G-02)');

-- ---- a finished period keeps its target ----------------------------------------------------------------------------
create function pg_temp.direct(p_code text, p_period text, p_target text, p_from text, p_scope text default 'company', p_id text default 'null') returns text language sql as $$
  select pg_temp.act(pg_temp.u('bh'), format('insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values (%L, %L, %s, %L, %s, %s)', p_code, p_scope, p_id, p_period, p_target, p_from), false) $$;
select alike(pg_temp.direct('OPS-04', 'week', '5', $$pg_temp.w('last_end')$$), '22023 %finished period keeps its target%', 'a target cannot start in a period that is over, not even on its last day');
select is(pg_temp.direct('OPS-04', 'week', '5', $$pg_temp.w('this_start')$$), '1', 'from the first day of the running one it can');
select alike(pg_temp.direct('OPS-04', 'month', '5', 'current_date + 40'), '22023 %measured by the week%', 'the period is the KPI''s own: another one would never be read');
select alike(pg_temp.direct('OPS-04', 'week', '-1', 'current_date + 40'), '22023 %0 or more%', 'not below 0');
select alike(pg_temp.direct('OPS-04', 'week', $$'NaN'$$, 'current_date + 40'), '22023 %0 or more%', 'not NaN');
select alike(pg_temp.direct('FND-04', 'week', '100.5', 'current_date + 40'), '22023 %whole paise%', 'money in whole paise');
select alike(pg_temp.direct('OPS-04', 'week', '5', 'current_date + 4000'), '22023 %two years%', 'a mistyped year is refused');
select alike(pg_temp.direct('OPS-04', 'week', '5', 'current_date + 40', 'team'), '22023 %a person, a department%', 'an unknown scope is refused');
select alike(pg_temp.direct('OPS-04', 'week', '5', 'current_date + 40', 'person', $$'40500000-0000-4000-8000-000000000099'$$), '22023 %a person, a department%', 'and a person who does not exist');
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, baseline_value, effective_from, updated_at)
values (pg_temp.m(31), 'BH-03', 'role', null, 'week', 80, 60, pg_temp.w('last_start') - 70, now() - interval '80 days');
create temp table seen on commit drop as select updated_at as v from public.kpi_targets where id = pg_temp.m(31);
grant select on seen to authenticated;
select alike(pg_temp.act(pg_temp.u('founder'), format('update public.kpi_targets set target_value = 50 where id = %L', pg_temp.m(31))), '22023 %already held in a finished period%', 'a target of finished periods is not changed');
select alike(pg_temp.act(pg_temp.u('founder'), format('update public.kpi_targets set effective_from = current_date + 40 where id = %L', pg_temp.m(31))), '22023 %already held in a finished period%', 'nor taken away from them');
select is(pg_temp.act(pg_temp.u('founder'), $$select public.set_kpi_target('BH-03', 'role', null, pg_temp.w('this_start'), 95, 60, (select v from pg_temp.seen))$$), '1', 'a new one is added');
select is(array[kpi.target_for('BH-03', 'week', 'person', pg_temp.u('bh'), pg_temp.w('last_end')), kpi.target_for('BH-03', 'week', 'person', pg_temp.u('bh'), pg_temp.w('this_end'))], '{80,95}'::numeric[], 'last week keeps 80, this week has 95');

-- ---- an old form does not overwrite ---------------------------------------------------------------------------------
select alike(pg_temp.act(pg_temp.u('bh'), $$select public.set_kpi_target('BH-03', 'role', null, pg_temp.w('this_start'), 10, 5, null)$$), '22023 %changed after this page%', 'a form from before the first target');
select alike(pg_temp.act(pg_temp.u('bh'), $$select public.set_kpi_target('BH-03', 'role', null, pg_temp.w('this_start') + 1, 10, 5, (select v from pg_temp.seen))$$), '22023 %changed after this page%', 'nor adds one for another day beside a newer one');
select is(pg_temp.act(pg_temp.u('bh'), $$select public.set_kpi_target('BH-03', 'role', null, pg_temp.w('this_start'), 96, 61, (select max(updated_at) from public.kpi_targets where kpi_code = 'BH-03' and scope_type = 'role'))$$), '1', 'with the newest version it saves');
select is((select count(*) || ' ' || max(target_value)::int from public.kpi_targets where kpi_code = 'BH-03'), '2 96', 'for the same day the target is changed, not added twice');

-- ---- weights ----------------------------------------------------------------------------------------------------------
create function pg_temp.w100(p text) returns text language sql as $$
  select format('select public.set_kpi_weights(''business_head'', null, %L, %L)', p, '{"BH-01": null, "BH-02": null, "BH-03": null, "BH-04": null, "BH-05": null, "BH-06": null}') $$;
select is(pg_temp.matrix(pg_temp.w100('{"BH-01": 20, "BH-02": 20, "BH-03": 60, "BH-04": null, "BH-05": null, "BH-06": null}')),
  '1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'weights: Founder and Business Head, not a Team Lead');
select is(pg_temp.matrix($$update public.kpi_definitions set weight = 100 where code = 'BH-01'$$), '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'the table directly: the same two');
select is(array[pg_temp.act(pg_temp.u('bh'), $$update public.kpi_definitions set weight = 40 where code = 'BH-01'$$), pg_temp.act(pg_temp.u('bh'), pg_temp.w100('{"BH-01": 20, "BH-02": 20, "BH-03": 50.5, "BH-04": null, "BH-05": null, "BH-06": null}'))],
  '{"22023 kpi_definitions.weight: the weights add up to 40, not 100","22023 kpi_definitions.weight: the weights add up to 90.5, not 100"}'::text[], 'they add up to 100, also when the table is written directly');
select alike(pg_temp.act(pg_temp.u('bh'), pg_temp.w100('{"BH-01": 100}')), '22023 %send every KPI%', 'a form without all KPIs of the list is refused');
select alike(pg_temp.act(pg_temp.u('bh'), pg_temp.w100('{"BH-01": 0, "BH-02": 40, "BH-03": 60, "BH-04": null, "BH-05": null, "BH-06": null}')), '22023 %more than 0%', 'a weight of 0 is no weight');
select is(pg_temp.act(pg_temp.u('bh'), pg_temp.w100('{"BH-01": 20, "BH-02": 20, "BH-03": 60, "BH-04": null, "BH-05": null, "BH-06": null}')), '1', 'the Business Head sets them');
select alike(pg_temp.act(pg_temp.u('founder'), pg_temp.w100('{"BH-01": 50, "BH-02": 50, "BH-03": null, "BH-04": null, "BH-05": null, "BH-06": null}')), '22023 %changed after this page%', 'a form filled before that does not overwrite them');
select alike(pg_temp.act(pg_temp.u('founder'), $$update public.kpi_definitions set formula = 'x' where code = 'BH-01'$$), '42501 %only the weight%', 'the catalogue itself comes from the spec');

-- ---- counting ------------------------------------------------------------------------------------------------------------
select alike(pg_temp.act(pg_temp.u('bh'), $$update public.kpi_definitions set active = true where code = 'BH-04'$$), '22023 %give it a weight first%', 'a KPI without a weight cannot count');
select alike(pg_temp.act(pg_temp.u('bh'), $$update public.kpi_definitions set active = true where code = 'BH-01'$$), '22023 %set a target and a baseline first%', 'nor one without a target');
select is(pg_temp.matrix($$update public.kpi_definitions set active = true where code = 'BH-03'$$), '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'with both: Founder and Business Head start it');
select is(pg_temp.act(pg_temp.u('bh'), $$update public.kpi_definitions set active = true where code = 'BH-03'$$), '1', 'the Business Head does');
select alike(pg_temp.act(pg_temp.u('bh'), $$select public.set_kpi_weights('business_head', null, '{"BH-01": 50, "BH-02": 50, "BH-03": null, "BH-04": null, "BH-05": null, "BH-06": null}', '{"BH-01": 20, "BH-02": 20, "BH-03": 60, "BH-04": null, "BH-05": null, "BH-06": null}')$$),
  '22023 %BH-03 counts, so it needs a weight%', 'a KPI that counts keeps a weight');
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete)
values (pg_temp.m(8), 'BH-03', 'person', pg_temp.u('bh'), pg_temp.w('this_start'), pg_temp.w('this_end'), 1, 2, 50, true);
select is(pg_temp.val(pg_temp.u('bh'), format($$select active || ' ' || trim_scale(weight) || ' ' || trim_scale(target) from public.kpi_scorecard('person', %L, false, 'BH-03')$$, pg_temp.u('bh'))), 'true 60 96', 'this week it counts, with weight 60, and shows the target set today before the nightly run has written it');
select is(pg_temp.val(pg_temp.u('bh'), format($$select trim_scale((past -> -1 ->> 'target')::numeric) || ' ' || (trim_scale(target)) || ' ' || trim_scale(role_target) || ' ' || coalesce(past -> -2 ->> 'target', 'none') from public.kpi_scorecard('person', %L, false, 'BH-03')$$, pg_temp.u('bh'))),
  '96 96 96 none', 'the chart and the table have the same target as the number; the week before keeps none');
select is(pg_temp.val(pg_temp.u('bh'), format($$select coalesce(target::text, 'none') || ' ' || trim_scale(role_target) from public.kpi_scorecard('person', %L, true, 'BH-03')$$, pg_temp.u('bh'))), 'none 96', 'the role''s target of today is told also beside a finished period');
select is(pg_temp.val(pg_temp.u('bh'), format($$select active || ' ' || coalesce(weight::text, 'none') from public.kpi_scorecard('person', %L, true, 'BH-03')$$, pg_temp.u('bh'))), 'false none', 'last week it was tracking only, without a weight, and stays so');

-- ---- records ----------------------------------------------------------------------------------------------------------------
create function pg_temp.page(p_m int, p_what text) returns text language sql as $$
  select pg_temp.values_of(format('select %s from public.kpi_measurement_record_page(%L, 0, 50) p', p_what, pg_temp.m(p_m))) $$;
select is(pg_temp.page(1, $$(p ->> 'total') || '/' || jsonb_array_length(p -> 'records') || '/' || (p ->> 'closed')$$), '40/40/0 40/40/0 - - - - - - - - 40/4/36 - - -', 'the company''s tasks: the Founder and the Business Head open all 40; HR 4, and learns that there are 36 others; nobody else anything');
select is(pg_temp.page(1, $$jsonb_array_length(p -> 'records') = (select count(*) from public.kpi_measurement_records('40500000-0000-4000-8000-000000000001'))$$), 'true true - - - - - - - - true - - -', 'the same records as kpi_measurement_records');
select is(pg_temp.val(pg_temp.u('founder'), format($$select jsonb_array_length(a -> 'records') || ' ' || jsonb_array_length(b -> 'records') || ' ' || (a -> 'records' -> 0 <> b -> 'records' -> 0) from public.kpi_measurement_record_page(%1$L, 0, 25) a, public.kpi_measurement_record_page(%1$L, 25, 25) b$$, pg_temp.m(1))), '25 15 true', 'a page at a time');
select is(pg_temp.val(pg_temp.u('founder'), format($$select (p -> 'records' -> 0 ->> 'path') ~ '^/tasks/' and (p -> 'records' -> 0 ->> 'label') like '%% · %%' from public.kpi_measurement_record_page(%L) p$$, pg_temp.m(2))), 'true', 'each with its name and its page');
select is(pg_temp.val(pg_temp.u('hr'), format($$select p is null from public.kpi_measurement_record_page(%L) p$$, pg_temp.m(5))), 'true', 'money: HR learns not even how many deals');
create function pg_temp.cards() returns text language plpgsql as $$
declare
  r record;
  v_id uuid;
  v_label text;
  v_bad text := '';
begin
  -- One row of every type that has one: its card is made without an error and has a name.
  for r in select * from (values ('project', 'projects'), ('milestone', 'milestones'), ('task', 'tasks'), ('brand', 'brands'), ('opportunity', 'opportunities'), ('call', 'calls'), ('proposal', 'proposals'),
      ('sow', 'sows'), ('sow_item', 'sow_items'), ('contract', 'contracts'), ('onboarding_item', 'onboarding_items'), ('invoice', 'invoices'), ('client_report', 'client_reports'), ('client_issue', 'client_issues'),
      ('content_item', 'content_items'), ('studio_item', 'studio_items'), ('ad_account', 'ad_accounts'), ('decision', 'decisions'), ('department', 'departments'), ('department_summary', 'department_summaries'),
      ('daily_update', 'daily_updates'), ('handoff', 'handoffs'), ('blocker', 'blockers'), ('thread', 'threads'), ('meeting', 'meetings'), ('person', 'people'), ('defect', 'defects'), ('release', 'releases'),
      ('incident', 'incidents'), ('evaluation', 'evaluations')) v(kind, tab) loop
    execute format('select id from public.%I order by id limit 1', r.tab) into v_id;
    select c.label into v_label from kpi.record_card(r.kind, coalesce(v_id, gen_random_uuid())) c;
    if v_id is not null and coalesce(v_label, '') = '' then
      v_bad := v_bad || r.kind || ' ';
    end if;
  end loop;
  return v_bad;
end $$;
select is(pg_temp.cards(), '', 'every kind of record has a card, without an error, and a name where the seed has one');
insert into public.ad_accounts (id, brand_id, platform, external_id, name, connection_status) select pg_temp.m(60), b.id, 'meta', '405001405001', 'Fictional account', 'connected' from public.brands b order by b.id limit 1;
select ok((select c.path = '/agency/ads/' || a.id from public.ad_accounts a, kpi.record_card('ad_account', a.id) c order by a.id limit 1), 'an ad account leads to its own page');
select is((select label from kpi.record_card('something_new', gen_random_uuid())), null, 'a kind of a later KPI is listed by its type alone, not refused');

-- ---- history ------------------------------------------------------------------------------------------------------------------
select is(pg_temp.val(pg_temp.u('bh'), format($$select string_agg(what || ' ' || trim_scale(became) || ' ' || (who is not null), ', ' order by what, became) from public.kpi_changes('BH-03', 'person', %L)$$, pg_temp.u('bh'))),
  'counts 1 true, target 80 false, target 95 true, target 96 true, weight 60 true', 'who set the weight, the targets and that it counts');
select is(pg_temp.values_of(format($$select count(*) > 0 from public.kpi_changes('BH-03', 'person', %L)$$, pg_temp.u('bh'))), 'true true false false false false false false false false true false false false', 'for whoever may see that KPI on that scorecard');

-- ---- a KPI that counts keeps its target (review S-1) ------------------------------------------------------------------------
update public.kpi_targets set baseline_value = null where id = pg_temp.m(31);  -- so that one target with a baseline is left
create function pg_temp.change(p text) returns text language sql as $$
  select pg_temp.act(pg_temp.u('founder'), format('update public.kpi_targets set %s where kpi_code = ''BH-03'' and target_value = 96', p), false) $$;
select alike(pg_temp.change('effective_from = current_date + 40'), '22023 %keeps a target and a baseline%', 'the only target of a KPI that counts is not moved to a later period');
select alike(pg_temp.change('baseline_value = null'), '22023 %keeps a target and a baseline%', 'nor its baseline taken off');
select is(pg_temp.change('target_value = 97'), '1', 'another number is fine');
update public.kpi_definitions set active = false where code = 'BH-03';
select is(pg_temp.change('effective_from = current_date + 40'), '1', 'and so is a later day once it does not count');

-- ---- grants ------------------------------------------------------------------------------------------------------------------------
select is_empty($$ select p.proname || ' ' || r from pg_proc p cross join unnest(array['anon', 'public']) r
                   where p.pronamespace = 'public'::regnamespace and p.proname in ('set_kpi_target', 'set_kpi_weights', 'kpi_scorecards', 'kpi_scorecard', 'kpi_measurement_record_page', 'kpi_changes')
                     and has_function_privilege(r, p.oid, 'EXECUTE') $$, 'anon runs none of them');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('set_kpi_target', 'set_kpi_weights', 'kpi_scorecards', 'kpi_scorecard', 'kpi_measurement_record_page', 'kpi_changes') and not p.prosecdef),
  '{set_kpi_target,set_kpi_weights}'::text[], 'the two that write run as the caller, so the policies decide');

select * from finish();
rollback;
