-- P4-T09 and P4-T07: what somebody who leaves holds in hiring (docs/02 F21, F24): interviews they booked and are to
-- take part in. Until P4-T07's tables are there the two kinds are left out, and this file only says so.
select to_regclass('public.interviews') is null as without \gset
begin;
\if :without
select plan(1);
select is((select count(*)::int from private.handover_kinds() where kind in ('interview', 'interviewer')), 0, 'without interviews there is no kind for them');
\else
select plan(11);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media, reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- T409 people: 1 leaves (Team Lead of Tech), 2 the next Team Lead.
create function pg_temp.h(n int) returns uuid language sql immutable as $$
  select ('40900000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.d(c text) returns uuid language sql stable as $$ select id from public.departments where code = c; $$;
create function pg_temp.un(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c; $$;
-- One statement as that person, kept: the first column, 'ok', or the SQLSTATE and message.
create function pg_temp.act(who uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then
      execute q into res;
    else
      execute q;
    end if;
    res := coalesce(res, 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select pg_temp.h(n), 't409-' || n || '@kigantoglobal.test', name, 'team_lead', pg_temp.un('tech'), pg_temp.d('tech'), pg_temp.p(2), 'active', pg_temp.h(n)
from (values (1, 'T409 Leaver'), (2, 'T409 Taker')) v(n, name);
insert into public.requisitions (id, department_id, role_title, requested_by, status) values (pg_temp.h(400), pg_temp.d('tech'), 'T409 developer', pg_temp.h(1), 'open');
insert into public.candidates (id, requisition_id, name, owner_id, stage) values (pg_temp.h(401), pg_temp.h(400), 'T409 Candidate', pg_temp.p(12), 'interview');
insert into public.meetings (id, title, kind, starts_at, ends_at, organizer_id, status) values
  (pg_temp.h(420), 'Interview: T409 developer', 'interview', now() + interval '3 days', now() + interval '3 days 1 hour', pg_temp.h(1), 'scheduled'),
  (pg_temp.h(421), 'Interview: T409 developer', 'interview', now() - interval '3 days', now() - interval '71 hours', pg_temp.h(1), 'scheduled');
insert into public.meeting_participants (meeting_id, person_id, required) values
  (pg_temp.h(420), pg_temp.h(1), true), (pg_temp.h(420), pg_temp.h(2), true), (pg_temp.h(421), pg_temp.h(1), true);
insert into public.interviews (id, candidate_id, meeting_id, wanted_by) values
  (pg_temp.h(430), pg_temp.h(401), pg_temp.h(420), current_date + 9), (pg_temp.h(431), pg_temp.h(401), pg_temp.h(421), current_date);
insert into public.interview_feedback (interview_id, person_id) values (pg_temp.h(430), pg_temp.h(1)), (pg_temp.h(430), pg_temp.h(2)), (pg_temp.h(431), pg_temp.h(1));

select is((select string_agg(c.kind || ' ' || c.total, ', ' order by c.kind) from private.handover_counts_of(pg_temp.h(1)) c),
  'interview 1, interviewer 1, requisition 1', 'list: the interview ahead, not the one that is over');
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(kind || '': '' || label || '' '' || link_path, ''; '' order by kind) from public.handover_records(%L)', pg_temp.h(1))),
  'interview: T409 developer: T409 Candidate /hiring/candidates/' || pg_temp.h(401) || '; interviewer: T409 developer: T409 Candidate /hiring/candidates/' || pg_temp.h(401) || '; requisition: T409 developer /hiring/' || pg_temp.h(400),
  'list: named for those who read the candidate');
update public.people set manager_id = pg_temp.p(4) where id = pg_temp.h(1);
select is(pg_temp.act(pg_temp.p(4), format('select count(*) from public.handover_records(%L)', pg_temp.h(1))) || ' ' || pg_temp.act(pg_temp.p(4), format('select sum(total) from public.handover_sections(%L)', pg_temp.h(1))),
  '0 3', 'list: a manager who does not read hiring gets the number only');
select is(pg_temp.act(pg_temp.p(4), format('select x -> ''problems'' -> 0 ->> ''why'' from jsonb_array_elements(public.hand_over(%L, %L, true) -> ''kinds'') x', pg_temp.h(1), jsonb_build_array(jsonb_build_object('kind', 'interview', 'id', pg_temp.h(430))))),
  'You cannot open this record', 'call off: not by them');
select is(pg_temp.act(pg_temp.p(2), format('select x -> ''problems'' -> 0 ->> ''why'' from jsonb_array_elements(public.hand_over(%L, %L, true) -> ''kinds'') x', pg_temp.h(1), jsonb_build_array(jsonb_build_object('kind', 'interviewer', 'id', pg_temp.h(430), 'to', pg_temp.h(2))))),
  'Whoever booked the interview, Talent or the hiring Team Lead changes who takes part, on the candidate''s page.', 'take part: changed on the candidate''s page');
select is(pg_temp.act(pg_temp.p(2), format('select x ->> ''moved'' from jsonb_array_elements(public.hand_over(%L, %L, true) -> ''kinds'') x', pg_temp.h(1), jsonb_build_array(jsonb_build_object('kind', 'interview', 'id', pg_temp.h(430)))))
          || (select status from public.meetings where id = pg_temp.h(420)), '1scheduled', 'call off: a check calls nothing off');
select is(pg_temp.act(pg_temp.p(2), format('select x ->> ''moved'' from jsonb_array_elements(public.hand_over(%L, %L, false) -> ''kinds'') x', pg_temp.h(1), jsonb_build_array(jsonb_build_object('kind', 'interview', 'id', pg_temp.h(430))))), '1', 'call off: the Business Head does');
select is((select status::text from public.meetings where id = pg_temp.h(420)) || ' ' || (select count(*) from public.interviews where candidate_id = pg_temp.h(401) and meeting_id is null and cancelled_at is null and wanted_by = current_date + 9),
  'cancelled 1', 'call off: it waits to be booked again for the same day');
select is((select string_agg(kind || ' ' || coalesce(to_person_id::text, '-'), ',') from public.handovers where person_id = pg_temp.h(1)), 'interview -', 'record: called off, taken over by nobody');
select is(private.handover_text(pg_temp.h(1)), '', 'text: nothing of it asks for a new owner');
select is((select string_agg(p.role::text, ',' order by p.role) from public.people p where p.id in (pg_temp.p(1), pg_temp.p(2), pg_temp.p(11), pg_temp.p(12)) and private.runs_hiring(p.role)
             and p.role = any (select unnest(k.roles) from private.handover_kinds() k where k.kind = 'candidate')), 'founder,business_head,talent', 'candidate: offered to exactly who may be the recruiter');
\endif
select * from finish();
rollback;
