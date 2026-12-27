-- P4-T09: role, place, manager, last working day and units to oversee (docs/02 F1, F24; docs/04 §1, §7;
-- 20261226090000_32_people_changes), by direct access as each of the 14 seeded users. Fictional rows in a
-- rolled-back transaction. Two people at the same moment need two connections: checked by hand,
-- orchestration/reports/P4-T09-build.md.
begin;
select plan(84);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media, reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- T409 people, by number: see the values below.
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
insert into auth.users (id, email) select pg_temp.h(n), 't409-' || n || '@kigantoglobal.test' from unnest(array[1, 2, 3, 4, 8, 9]) n;
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id, joined_on, first_sign_in_at)
select pg_temp.h(n), 't409-' || n || '@kigantoglobal.test', name, role::public.app_role, pg_temp.un(unit), pg_temp.d(dept), manager, status::public.employment_status,
       case when n in (1, 2, 3, 4) then pg_temp.h(n) end, work.local_date(now()) - 400, now() - interval '400 days'
from (values
  (1, 'T409 Lead', 'team_lead', 'tech', 'tech', pg_temp.p(2), 'active'),
  (2, 'T409 Other lead', 'team_lead', 'ai_studio', 'ai', pg_temp.p(2), 'active'),
  (3, 'T409 Person', 'employee', 'tech', 'tech', pg_temp.h(1), 'active'),
  (4, 'T409 Overseer', 'operations_head', 'management', 'management', pg_temp.p(2), 'active'),
  (5, 'T409 Gone', 'team_lead', 'tech', 'tech', pg_temp.p(2), 'exited'),
  (8, 'T409 Second founder', 'founder', 'management', 'management', null, 'active'),
  (9, 'T409 Second admin', 'portal_admin', 'shared', null, pg_temp.p(1), 'active')) v(n, name, role, unit, dept, manager, status);
update public.departments set lead_person_id = pg_temp.h(1) where code = 'tech';
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at, status) values
  (pg_temp.h(340), 'T409-T1', 'T409 task', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(3), now() + interval '2 days', 'in_progress');

-- What the form would send: everything as it is now, with some fields changed. was: with some of the old values wrong.
create function pg_temp.place(who uuid, target uuid, changes jsonb, was jsonb default '{}') returns text language sql volatile as $$
  select pg_temp.act(who, format('select x ->> ''changed'' from public.change_person_place(%L, %L, %L, %L, %L, %L) x', target,
      n.v ->> 'role', n.v ->> 'unit_id', n.v ->> 'department_id', n.v ->> 'manager_id', o.v || was))
  from (select jsonb_build_object('role', p.role, 'unit_id', p.unit_id, 'department_id', p.department_id, 'manager_id', p.manager_id) as v
        from public.people p where p.id = target) o, lateral (select o.v || changes as v) n;
$$;
create function pg_temp.leave_on(who uuid, target uuid, day date, gone boolean, sure boolean, was jsonb default '{}') returns text language sql volatile as $$
  select pg_temp.act(who, format('select x ->> ''employment_status'' || '' '' || coalesce(((x ->> ''exit_on'')::date - work.local_date(now()))::text, ''-'') from public.set_person_exit(%L, %L, %L, %L, %L) x',
      target, day, gone, sure, jsonb_build_object('exit_on', p.exit_on, 'employment_status', p.employment_status) || was))
  from public.people p where p.id = target;
$$;
-- As each of the 14, undone: the SQLSTATE or what it answered.
create function pg_temp.each14(q text) returns text language plpgsql as $$
declare
  res text;
  out text := '';
begin
  for u in 1..14 loop
    begin
      execute q into res using pg_temp.p(u);
      raise exception using errcode = 'XT002', message = split_part(res, ':', 1);
    exception when sqlstate 'XT002' then out := out || ' ' || sqlerrm;
    end;
  end loop;
  return btrim(out);
end $$;
create function pg_temp.day(n int) returns date language sql stable as $$ select work.local_date(now()) + n; $$;
create function pg_temp.told() returns text language sql stable as $$
  select coalesce(string_agg(coalesce((select p.full_name from public.people p where p.id = n.recipient_id), '?') || ' ' || n.kind || ': ' || n.title || ' / ' || coalesce(n.body, '-') || ' ' || n.link_path || coalesce('?' || n.link_query, ''), '; ' order by n.title, n.recipient_id), 'nobody')
  from public.notifications n where n.recipient_id::text ~ '^409' and n.done_at is null;
$$;

-- ================================================================ B. who changes whom
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.h(2)))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 true 42501 42501 42501', 'manager: the Founder, the Business Head and HR; the Portal Admin only reads the page');
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.h(3), jsonb_build_object('role', 'team_lead'))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'role: a post-holding role is not HR''s to give');
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.h(3), jsonb_build_object('role', 'talent'))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 true 42501 42501 42501', 'role: HR moves someone between the three basic roles');
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.h(3), jsonb_build_object('role', 'founder'))),
  'true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'role: only the Founder makes a Founder');
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.p(2), jsonb_build_object('manager_id', pg_temp.h(8)))),
  'true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'the Business Head''s own record: only the Founder changes it');
select is(pg_temp.each14(format('select pg_temp.place($1, %L, %L)', pg_temp.h(1), jsonb_build_object('manager_id', pg_temp.p(3)))),
  'true true 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'manager of a Team Lead: not HR''s (P1-T04 H-1)');

-- ---------------------------------------------------------------- nobody raises themselves, by any way in
select is(pg_temp.each14('select pg_temp.place($1, $1, ''{"role": "founder"}'', ''{"role": "x"}'')'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'self: no role for oneself on the page');
select is(pg_temp.each14('select pg_temp.act($1, format(''select public.set_person_role(%L, ''''founder'''')'', $1))'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'self: nor through set_person_role');
create function pg_temp.places() returns text language sql volatile as $$
  select md5(string_agg(concat_ws(',', id, role, unit_id, department_id, manager_id, employment_status, exit_on), ';' order by id)) from public.people;
$$;
create temp table places_before on commit drop as select pg_temp.places() as v;
create temp table by_hand on commit drop as
select pg_temp.act(pg_temp.p(u.n), 'update public.people set ' || c.v || format(' where id = %L', pg_temp.p(u.n))) as res
from generate_series(1, 14) u(n), (values ('role = ''founder'''), ('role = ''business_head'''), (format('manager_id = %L', pg_temp.p(1))), (format('unit_id = %L', pg_temp.un('tech'))),
  (format('department_id = %L', pg_temp.d('studio'))), ('employment_status = ''notice'''), ('exit_on = current_date + 900')) c(v);
select is(pg_temp.places(), (select v from places_before), 'self: nor by writing the row');
select is(pg_temp.each14('select pg_temp.act($1, format(''insert into public.access_grants (person_id, scope_type, scope_id) values (%L, ''''unit'''', %L)'', $1, pg_temp.un(''tech'')))'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'self: nor an access grant by hand');
select is(pg_temp.each14('select pg_temp.act($1, format(''select public.grant_remit(%L, ''''unit'''', %L, ''''T409'''')'', $1, pg_temp.un(''tech'')))'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'self: nor on the page');
select is(pg_temp.each14('select pg_temp.leave_on($1, $1, pg_temp.day(9), false, true)'),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'self: nobody sets their own last day');

-- ---------------------------------------------------------------- the place itself
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('department_id', pg_temp.d('studio'))), '42501: That department is not in that unit', 'place: the department belongs to the unit');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), '{"department_id": null}'), '42501: A Team Lead and an employee need a department', 'place: an employee has a department');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), '{"unit_id": null}'), '42501: Choose a unit', 'place: and a unit');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.h(3))), '42501: Nobody reports to themselves', 'place: nobody is their own manager');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(1), jsonb_build_object('manager_id', pg_temp.h(3))), '42501: T409 Person reports to T409 Lead, so it cannot be the other way round', 'place: no circle of managers');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.h(5))), '42501: T409 Gone no longer works here, so nobody can report to them', 'place: a manager works here');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.p(14))), '42501: The Portal Admin manages nobody', 'place: not the Portal Admin');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), '{"manager_id": null}'), '42501: Everyone below the Founder and the Business Head has a manager', 'place: somebody');
select is(pg_temp.place(pg_temp.p(11), pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.p(11))) ~ 'never themselves or someone below them', true, 'place: HR does not become the manager');
select is(pg_temp.place(pg_temp.p(11), pg_temp.h(3), jsonb_build_object('manager_id', pg_temp.p(12))) ~ 'never themselves or someone below them', true, 'place: nor someone below HR');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(1), jsonb_build_object('role', 'employee')) ~ '^42501: T409 Lead leads the Tech.* department. Hand that over to someone else first', true, 'place: who leads a department hands it on first (O-11)');

-- ---------------------------------------------------------------- old forms, and who is told
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('role', 'talent'), '{"role": "sales_exec"}') ~ '^P0001: Someone changed this person', true, 'old form: a field that changed meanwhile is not written over');
update public.notifications set done_at = now() where recipient_id::text ~ '^409';
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), jsonb_build_object('role', 'talent', 'unit_id', pg_temp.un('ai_studio'), 'department_id', pg_temp.d('ai'), 'manager_id', pg_temp.h(2)), '{"role": "talent"}'), 'true', 'old form: a field the caller left alone stays as it is now');
select is((select p.role || ' ' || d.code || ' ' || right(p.manager_id::text, 1) from public.people p join public.departments d on d.id = p.department_id where p.id = pg_temp.h(3)), 'employee ai 2', 'the change is kept');
select is(pg_temp.told(),
  'T409 Lead role_changed: T409 Person moved: hand over their open work / Open work: 1 task. /handover?person=40900000-0000-4000-8000-000000000003; '
  'T409 Other lead role_changed: T409 Person moved: hand over their open work / Open work: 1 task. /handover?person=40900000-0000-4000-8000-000000000003; '
  || (select 'T409 Person role_changed: Your department is now ' || name from public.departments where code = 'ai') || ' / New get-started steps are waiting on your home page. /',
  'told: the person, the new manager, and the one before, whose department the work is in');
select is(pg_temp.act(pg_temp.h(1), format('select string_agg(kind || coalesce(total::text, '''') , '','') from public.handover_sections(%L) where kind = ''task''', pg_temp.h(3)))
          || ' ' || pg_temp.act(pg_temp.h(1), format('select string_agg(label, '','') from public.handover_records(%L)', pg_temp.h(3))),
  'task T409-T1 T409 task', 'and the one before can open the handover, without the counts');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(3), '{}'), 'false', 'nothing changed: nothing written');

-- ================================================================ A. the last one
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.p(14), pg_temp.day(9), false, true) ~ '^42501: Nikhil T. is the only Portal Admin who can sign in', true, 'last: HR sets no last day for the only Portal Admin (the second one has never signed in)');
select is(pg_temp.act(pg_temp.p(11), format('update public.people set employment_status = ''exited'' where id = %L', pg_temp.p(14))) ~ '^42501: Nikhil T. is the only', true, 'last: nor by writing the row');
select is(pg_temp.act(pg_temp.p(1), format('select public.set_person_role(%L, ''employee'')', pg_temp.p(14))) ~ '^42501: Nikhil T. is the only', true, 'last: nor does the Founder take the role');
select is(pg_temp.place(pg_temp.p(1), pg_temp.p(14), jsonb_build_object('role', 'finance')) ~ '^42501: Nikhil T. is the only', true, 'last: on the page neither');
update public.people set auth_user_id = id where id = pg_temp.h(9);
update public.people set exit_on = pg_temp.day(3) where id = pg_temp.h(9);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.p(14), pg_temp.day(9), false, true) ~ '^42501', true, 'last: a second one who leaves earlier does not count');
update public.people set exit_on = null where id = pg_temp.h(9);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.p(14), pg_temp.day(9), false, true), 'notice 9', 'last: with a second one it goes');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(9), pg_temp.day(30), false, true) ~ '^42501', true, 'last: but not both');
update public.people set auth_user_id = id where id = pg_temp.h(8);
update public.departments set lead_person_id = null where code = 'management';
select is(pg_temp.place(pg_temp.h(8), pg_temp.p(1), jsonb_build_object('role', 'business_head')), 'true', 'last: one of two Founders can be changed by the other');
select is(pg_temp.act(pg_temp.p(1), format('select public.set_person_role(%L, ''employee'')', pg_temp.h(8))) ~ '^42501', true, 'last: who was changed cannot answer in kind');
update public.people set role = 'founder' where id = pg_temp.p(1);

-- ================================================================ C. the last working day
select is(pg_temp.each14(format('select pg_temp.leave_on($1, %L, pg_temp.day(9), false, true)', pg_temp.h(3))),
  (select string_agg(case when n in (1, 2, 11) then 'notice 9' else '42501' end, ' ' order by n) from generate_series(1, 14) n), 'last day: the Founder, the Business Head and HR');
select is(pg_temp.each14(format('select pg_temp.leave_on($1, %L, pg_temp.day(9), false, true)', pg_temp.p(2))),
  (select string_agg(case when n = 1 then 'notice 9' else '42501' end, ' ' order by n) from generate_series(1, 14) n), 'last day of the Business Head: the Founder');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(9), false, false), 'P0001: T409 Person still has 1 task. Tick the box to go on; the work can be handed over afterwards too', 'open work: said, and confirmed');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(-1), false, true), '22023: That day has passed. Mark the person as left instead', 'dates: a day that has passed is an exit');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(1), true, true) ~ '^22023: That day is still ahead', true, 'dates: nobody has left tomorrow');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(-401), true, true), '22023: The last working day is not before the joining date', 'dates: nor before they joined');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(9), false, true, '{"exit_on": "2055-01-01"}') ~ '^P0001: Someone changed this person', true, 'old form: refused');
update public.notifications set done_at = now() where recipient_id::text ~ '^409';
insert into auth.sessions (id, user_id) values (gen_random_uuid(), pg_temp.h(3));
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(9), false, true), 'notice 9', 'last day ahead: set');
select is((select count(*)::int from auth.sessions where user_id = pg_temp.h(3)) || ' ' || pg_temp.act(pg_temp.h(3), 'select public.my_role()::text'), '1 employee', 'last day ahead: works on until then');
select is(pg_temp.told(), 'T409 Other lead role_changed: Hand over T409 Person''s open work / Still with them: 1 task. Please finish by ' || to_char(pg_temp.day(9), 'Dy DD Mon') || '. /handover?person=40900000-0000-4000-8000-000000000003',
  'told: the manager, what and by when, not that somebody is on notice');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, false, false), 'active -', 'taken back: active again');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, true, true), 'exited 0', 'left: today, without a date');
select is((select count(*)::int from auth.sessions where user_id = pg_temp.h(3)) || ' ' || (select (banned_until > now() + interval '50 years')::text from auth.users where id = pg_temp.h(3)) || ' ' || pg_temp.act(pg_temp.h(3), 'select public.my_role()::text'),
  '0 true ok', 'left: sessions gone, the account closed, and nobody to the database (P1-T06)');
select is(pg_temp.act(pg_temp.h(2), format('select count(*) from public.handover_records(%L)', pg_temp.h(3))), '1', 'left: the manager still hands over the work');
insert into auth.sessions (id, user_id) values (gen_random_uuid(), pg_temp.h(3));
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, false, false), 'active -', 'taken back: works here again');
select is((select count(*)::int from auth.sessions where user_id = pg_temp.h(3)) || ' ' || coalesce((select banned_until::text from auth.users where id = pg_temp.h(3)), 'open') || ' ' || pg_temp.act(pg_temp.h(3), 'select public.my_role()::text'),
  '0 open employee', 'taken back: the account is open, and no old session came back with it');
update public.people set employment_status = 'exited' where id = pg_temp.h(3);
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.h(3);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, false, false) || (select (banned_until > now())::text from auth.users where id = pg_temp.h(3)), 'active -true', 'taken back: a ban somebody else set stays');
update auth.users set banned_until = null where id = pg_temp.h(3);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, false, false), 'active -', 'nothing to take back: nothing happens');

-- ================================================================ D. units to oversee
select is(pg_temp.each14(format('select left(pg_temp.act($1, format(''select public.grant_remit(%%L, ''''unit'''', %%L, ''''T409 covers Shared'''')'', %L::uuid, pg_temp.un(''shared''))), 5)', pg_temp.h(4))) ~ '^[0-9a-f-]{5} [0-9a-f-]{5}( 42501){12}$', true, 'oversee: given by the Founder and the Business Head only');
select is(pg_temp.act(pg_temp.p(2), format('select public.grant_remit(%L, ''unit'', %L, ''T409'')', pg_temp.h(3), pg_temp.un('tech'))) ~ 'are for an Operations Head', true, 'oversee: for an Operations Head');
select is(pg_temp.act(pg_temp.p(2), format('select public.grant_remit(%L, ''brand'', %L, ''T409'')', pg_temp.h(4), 'b0000000-0000-4000-8000-000000000001')), '22023: Choose a unit or a department', 'oversee: a brand goes through a request');
select is(pg_temp.act(pg_temp.p(2), format('select public.grant_remit(%L, ''unit'', %L, ''  '')', pg_temp.h(4), pg_temp.un('shared'))), '22023: Say why, in under 500 characters', 'oversee: with a reason');
select is(pg_temp.act(pg_temp.p(2), format('select length(public.grant_remit(%L, ''unit'', %L, ''T409 covers Shared'')::text)', pg_temp.h(4), pg_temp.un('shared'))) || pg_temp.act(pg_temp.p(2), format('select public.grant_remit(%L, ''unit'', %L, ''T409'')', pg_temp.h(4), pg_temp.un('shared'))), '3622023: They already oversee it', 'oversee: once');
select is(pg_temp.act(pg_temp.p(2), format('select public.grant_remit(%L, ''unit'', %L, ''T409'')', pg_temp.h(4), pg_temp.un('tech'))) || ' ' || pg_temp.act(pg_temp.p(1), format('select public.grant_remit(%L, ''department'', %L, ''T409'')', pg_temp.h(4), pg_temp.d('seo'))),
  '22023: The role gives this already: an Operations Head oversees every unit that works for clients 22023: The role gives this already: an Operations Head oversees every unit that works for clients', 'oversee: not what the role gives (Q-35)');
select is(pg_temp.act(pg_temp.h(4), format('select (array[%L, %L]::uuid[] <@ public.my_unit_ids())::text', pg_temp.un('tech'), pg_temp.un('shared'))), 'true', 'oversee: it reaches the unit, and those of the role');
select is(pg_temp.place(pg_temp.p(2), pg_temp.h(4), jsonb_build_object('role', 'employee')), 'true', 'oversee: when they stop being Operations Head');
select is((select count(*)::int from public.access_grants where person_id = pg_temp.h(4) and (expires_at is null or expires_at > now())) || pg_temp.act(pg_temp.h(4), format('select (array[%L, %L]::uuid[] && public.my_unit_ids())::text', pg_temp.un('tech'), pg_temp.un('shared'))), '0false', 'oversee: it ends, and what the role gave');

-- ================================================================ E. who changed what
select is(pg_temp.each14(format('select pg_temp.act($1, format(''select string_agg(distinct field, '''','''' order by field) from public.person_changes(%%L)'', %L::uuid))', pg_temp.h(4))),
  'Access ended,Access given,Department,Manager,Role,Status,Unit Access ended,Access given,Department,Manager,Role,Status,Unit ok ok ok ok ok ok ok ok Department,Manager,Role,Status,Unit ok ok Department,Manager,Role,Unit',
  'history: the top reads all of it, HR not the access, the Portal Admin neither access nor status, nobody else anything');
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(by_name || '': '' || field || '' '' || coalesce(from_text, ''-'') || '' > '' || coalesce(to_text, ''-''), ''; '') from public.person_changes(%L) where by_name <> ''Kiganto OS''', pg_temp.h(4))),
  'Bharat T.: Access ended - > ' || (select name from public.business_units where code = 'shared') || '; Bharat T.: Role Operations Head > Employee; Bharat T.: Access given - > ' || (select name from public.business_units where code = 'shared'),
  'history: who, and from what to what');
select is(pg_temp.act(pg_temp.p(11), format('select string_agg(field || '' '' || coalesce(from_text, ''-'') || '' > '' || coalesce(to_text, ''-''), ''; '') from (select * from public.person_changes(%L) where by_name = ''Kavya T.'' limit 4) x', pg_temp.h(3))) ~ 'Status Left > Active', true, 'history: an exit taken back stays readable');

-- ================================================================ round 2
-- M-2: a post HR may not give does not come back through HR, and what was overseen has ended.
update public.people set role = 'operations_head', employment_status = 'active', exit_on = null, department_id = null where id = pg_temp.h(4);
insert into public.access_grants (person_id, scope_type, scope_id, reason) values (pg_temp.h(4), 'unit', pg_temp.un('studio'), 'T409 remit');
select is(pg_temp.leave_on(pg_temp.p(1), pg_temp.h(4), pg_temp.day(9), false, true) || ' ' || pg_temp.leave_on(pg_temp.p(11), pg_temp.h(4), null, false, true), 'notice 9 active -', 'back: a last day still ahead HR takes back for anyone');
select is((select count(*)::int from public.access_grants where person_id = pg_temp.h(4) and (expires_at is null or expires_at > now())), 1, 'back: and nothing overseen has ended by it');
select is(pg_temp.leave_on(pg_temp.p(1), pg_temp.h(4), null, true, true), 'exited 0', 'exit: the Founder ends it');
select is((select count(*) from public.access_grants where person_id = pg_temp.h(4) and (expires_at is null or expires_at > now()))::int, 0, 'exit: units to oversee end with it');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(4), null, false, true), '42501: Only the Business Head or the Founder brings back someone who is Operations Head', 'back: not by HR after an exit');
select is(pg_temp.act(pg_temp.p(11), format('update public.people set employment_status = ''active'', exit_on = null where id = %L', pg_temp.h(4))) ~ '^42501: Only the Business Head', true, 'back: nor by writing the row');
update public.people set employment_status = 'notice', exit_on = pg_temp.day(-1) where id = pg_temp.h(4);
insert into public.access_grants (person_id, scope_type, scope_id, reason) values (pg_temp.h(4), 'unit', pg_temp.un('studio'), 'T409 remit');
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(4), null, false, true) ~ '^42501: Only the Business Head', true, 'back: nor when the last day has only passed');
select is(pg_temp.leave_on(pg_temp.p(2), pg_temp.h(4), null, false, true), 'active -', 'back: the Business Head does');
select is((select count(*) from public.access_grants where person_id = pg_temp.h(4) and (expires_at is null or expires_at > now()))::int, 0, 'back: without what was overseen before');

-- L-1: a closed account cannot sign in, whatever the status says.
update public.people set employment_status = 'exited' where id = pg_temp.h(3);
update public.people set employment_status = 'active', exit_on = null where id = pg_temp.h(3);   -- the status alone was put back
select is((select (banned_until > now())::text from auth.users where id = pg_temp.h(3)) || ' ' || pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), null, false, false)
          , 'true active -', 'closed account: the status is right, the account is not');
select is(coalesce((select banned_until::text from auth.users where id = pg_temp.h(3)), 'open'), 'open', 'closed account: opened although the status was right already');
update public.people set employment_status = 'exited' where id = pg_temp.h(4);
update public.people set employment_status = 'active', exit_on = null where id = pg_temp.h(4);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(4), null, false, false) ~ '^42501: Only the Business Head', true, 'closed account: for a post, not by HR');
update public.people set employment_status = 'active', exit_on = null where id in (pg_temp.p(14), pg_temp.h(9));
update auth.users set banned_until = now() + interval '100 years' where id = pg_temp.h(9);
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.p(14), null, true, true) ~ '^42501: Nikhil T. is the only Portal Admin who can sign in', true, 'last: a second one whose account is closed does not count');

-- L-2: circles. The page looks six levels up; the row itself is checked all the way, one change at a time.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select pg_temp.h(20 + n), 't409-' || (20 + n) || '@kigantoglobal.test', 'T409 Chain ' || n, 'team_lead', pg_temp.un('tech'), pg_temp.d('tech'), case when n > 1 then pg_temp.h(19 + n) else pg_temp.p(2) end, 'active'
from generate_series(1, 9) n;
select is(pg_temp.place(pg_temp.p(1), pg_temp.h(21), jsonb_build_object('manager_id', pg_temp.h(29))), '42501: T409 Chain 9 reports to T409 Chain 1, so it cannot be the other way round', 'circle: also a long one');
select is((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and objid::bigint = (hashtext('kiganto.managers')::bigint & 4294967295)), 1, 'circle: a change of managers holds the lock until it is done');

-- L-5: an old exit form.
select is(pg_temp.leave_on(pg_temp.p(11), pg_temp.h(3), pg_temp.day(9), false, true, '{"employment_status": "on_leave"}') ~ '^P0001: Someone changed this person', true, 'old form: a status that changed is not written over either');

select * from finish();
rollback;
