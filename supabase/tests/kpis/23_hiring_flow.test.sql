-- P4-T02 round 2: TAL-01 to TAL-06 through hiring's own functions (P4-T07), as the roles that use them: one requisition
-- and five candidates, today. The values by hand are in 21_people_kpis. Fictional rows, rolled back.
begin;
select plan(17);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- 02 Business Head, 09 Team Lead (Social media), 11 HR, 12 Talent.
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t02h:' || p)::uuid $$;
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;
-- The company row, 'numerator/denominator value complete or not', over the month of today (TAL-02: its quarter; TAL-01: up to
-- today; TAL-04: today and the two days after it).
create function pg_temp.got(p_code text) returns text language plpgsql as $$
declare
  v text;
  a date := case p_code when 'TAL-02' then date_trunc('quarter', pg_temp.today()::timestamp)::date when 'TAL-04' then pg_temp.today() when 'TAL-01' then pg_temp.today() - 6
                        else date_trunc('month', pg_temp.today()::timestamp)::date end;
  b date := case p_code when 'TAL-02' then (a + interval '3 months')::date - 1 when 'TAL-04' then a + 2 when 'TAL-01' then pg_temp.today() else (a + interval '1 month')::date - 1 end;
begin
  execute format($q$ select coalesce(trim_scale(r.numerator)::text, '-') || '/' || coalesce(trim_scale(r.denominator)::text, '-') || ' ' || coalesce(trim_scale(r.actual_value)::text, '-')
                            || case when r.data_complete then ' complete' else ' incomplete' end from kpi.%I($1, $2) r where r.subject_type = 'company' $q$, kpi.function_of(p_code)) into v using a, b;
  return v;
end $$;
-- A candidate moved step by step by Talent; the Team Lead accepts them for an interview, to be held in two days.
create function pg_temp.walk(p_who text, p_to text) returns text language plpgsql as $$
declare
  steps constant text[] := '{sourced,screened,shortlisted,submitted,interview,offer}';
  res text;
begin
  for k in 2 .. array_position(steps, p_to) loop
    res := pg_temp.act(case when steps[k] = 'interview' then 9 else 12 end, format('select public.move_candidate(%L, %L, %L, null, %L)', pg_temp.i(p_who), steps[k - 1], steps[k],
             case steps[k] when 'interview' then pg_temp.today() + 2 end));
    exit when res <> 'ok';
  end loop;
  return res;
end $$;

select is(array(select pg_temp.got('TAL-0' || n) from generate_series(1, 6) n order by n), array_fill('-/- - incomplete'::text, array[6]), 'nothing yet: no number');
select is(pg_temp.act(9, format($$insert into public.requisitions (id, department_id, role_title, skills, urgency, requested_by) values (%L, (select id from public.departments where code = 'social_media'), 'Video editor', 'Premiere', 'high', %L)$$, pg_temp.i('R'), pg_temp.p(9))),
  'ok', 'the Team Lead raises a requisition');
select is(pg_temp.got('TAL-01'), '0/1 0 complete', 'TAL-01: it waits for approval');
select is(pg_temp.act(2, format('select public.decide_requisition(%L, %L, true)', pg_temp.i('R'), (select updated_at from public.requisitions where id = pg_temp.i('R')))), 'ok', 'the Business Head approves it');
select is(pg_temp.got('TAL-01'), '1/1 100 complete', 'TAL-01: role, skills, urgency, requester and approval');
select is((select string_agg(distinct pg_temp.act(12, format('insert into public.candidates (id, requisition_id, name, source, consent_on) values (%L, %L, %L, ''Referral'', %L)', pg_temp.i(c), pg_temp.i('R'), 'Fictional ' || c, pg_temp.today())), ' ')
           from unnest('{A,B,C,D,E}'::text[]) c), 'ok', 'Talent adds five candidates');
select is(pg_temp.walk('E', 'submitted') || ' ' || pg_temp.act(9, format('select public.move_candidate(%L, ''submitted'', ''rejected'', ''Not this time'')', pg_temp.i('E'))), 'ok ok', 'E is submitted, and the Team Lead says no');
select is(array[pg_temp.got('TAL-02'), pg_temp.got('TAL-03')], '{-/1 0 complete,0/1 0 complete}'::text[], 'TAL-02: shortlisted on the day of the approval; TAL-03: none accepted yet');
select is(pg_temp.walk('A', 'interview') || ' ' || pg_temp.walk('B', 'interview') || ' ' || pg_temp.walk('C', 'offer') || ' ' || pg_temp.walk('D', 'offer'), 'ok ok ok ok', 'A and B wait for an interview, C and D go on to an offer');
select is(array[pg_temp.got('TAL-03'), pg_temp.got('TAL-04')], '{4/5 80 complete,0/2 0 complete}'::text[], 'TAL-03: 4 of 5 accepted for an interview; TAL-04: two asked for, none booked; C and D no longer need one');
create function pg_temp.book(p_who text) returns text language sql volatile as $$
  select pg_temp.act(12, format('select public.book_interview(%L, %L, ''waiting'', %L, %L::uuid[]) ->> ''saved''', pg_temp.i(p_who), (select i.id from public.interviews i where i.candidate_id = pg_temp.i(p_who) and i.meeting_id is null),
    jsonb_build_object('starts_at', now() + h * interval '1 hour', 'ends_at', now() + h * interval '1 hour' + interval '30 minutes'), array[pg_temp.p(9)]))
  from (select case p_who when 'A' then 24 else 30 end as h) x $$;
select is(pg_temp.book('A') || ' ' || pg_temp.book('B'), 'true true', 'Talent books both');
select is(pg_temp.got('TAL-04'), '2/2 100 complete', 'TAL-04: both before the agreed day is over');
select is(pg_temp.act(9, (select format('select public.cancel_interview(%L, %L)', i.id, private.interview_version(i.id)) from public.interviews i where i.candidate_id = pg_temp.i('B'))), 'ok', 'the Team Lead calls B''s off');
select is(pg_temp.got('TAL-04'), '1/2 50 complete', 'TAL-04: it waits again for the same day, and counts once');
select is(pg_temp.act(12, format('select public.move_candidate(%L, ''interview'', ''offer'')', pg_temp.i('A')))
  || ' ' || pg_temp.act(11, format('select public.move_candidate(%L, ''offer'', ''accepted'', null, %L)', pg_temp.i('A'), pg_temp.today())) || ' ' || pg_temp.act(11, format('select public.move_candidate(%L, ''accepted'', ''joined'')', pg_temp.i('A')))
  || ' ' || pg_temp.act(11, format('select public.move_candidate(%L, ''offer'', ''withdrawn'', ''Took another job'')', pg_temp.i('C')))
  || ' ' || pg_temp.act(11, format('select public.move_candidate(%L, ''offer'', ''accepted'', null, %L)', pg_temp.i('D'), pg_temp.today())) || ' ' || pg_temp.act(11, format('select public.move_candidate(%L, ''accepted'', ''withdrawn'', ''Did not come'')', pg_temp.i('D'))),
  'ok ok ok ok ok ok', 'A accepts and joins, C says no, D accepts and does not come');
select is(array[pg_temp.got('TAL-05'), pg_temp.got('TAL-06')], '{2/3 66.67 complete,1/2 50 complete}'::text[], 'TAL-05: 2 of 3 offers accepted; TAL-06: 1 of 2 joined');
select is(array[pg_temp.got('TAL-02'), pg_temp.got('TAL-03'), pg_temp.got('TAL-04')], '{-/1 0 complete,4/5 80 complete,1/2 50 complete}'::text[], 'and the others stay as they were');

select * from finish();
rollback;
