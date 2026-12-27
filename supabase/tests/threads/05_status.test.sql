-- P1-T09: the status rules of a remark (docs/03 §1 Status flow, Who can resolve, Auto-resolve; N6, N7).
-- Remarks raised by the TL on the Employee's tasks (the Employee is the owner). Task KG-1001's owner is
-- the Employee, so "a manager of the record's owner" is the TL, the DMH, the BH and the Founder.
begin;
select plan(33);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
-- The TL raises remark n (instruction) on task n, with a first message.
create function pg_temp.raise(n int) returns text language sql as $$
  select pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ insert into public.threads (id, record_type, record_id, page_key, type)
           values ('09000000-0000-4000-8000-%s', 'task', 'd0000000-0000-4000-8000-%s', 'tasks', 'instruction') $q$, lpad(n::text, 12, '0'), lpad(n::text, 12, '0')))
      || ' ' ||
         pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ insert into public.thread_messages (thread_id, author_id, body)
           values ('09000000-0000-4000-8000-%s', public.current_person_id(), 'Please check this') $q$, lpad(n::text, 12, '0')));
$$;
create function pg_temp.say(p uuid, n int, body text) returns text language sql as $$
  select pg_temp.act(p, format($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-%s', public.current_person_id(), %L) $q$, lpad(n::text, 12, '0'), body));
$$;
create function pg_temp.move(p uuid, n int, st text) returns text language sql as $$
  select pg_temp.act(p, format($q$ update public.threads set status = %L where id = '09000000-0000-4000-8000-%s' $q$,
                               st, lpad(n::text, 12, '0')));
$$;
create function pg_temp.status(n int) returns text language sql as $$
  select status::text from public.threads where id = ('09000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- The system lines of remark n for one event (rows written in one transaction share created_at, so
-- "the last line" has no order to rely on).
create function pg_temp.line(n int, ev text) returns text language sql as $$
  select string_agg(distinct m.body, ' / ') from public.thread_messages m
  where m.thread_id = ('09000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid and m.kind = 'system'
    and m.system_event = ev;
$$;
-- What the job takes from a setting.
create function pg_temp.days(v jsonb) returns int language plpgsql as $$
begin
  update public.settings set value = v where key = 'remark_auto_resolve_working_days';
  return threads.auto_resolve_days();
end $$;
-- A query run with a fresh snapshot: a plain subquery in the same statement as an act() does not see
-- what the act() wrote.
create function pg_temp.got(q text) returns text language plpgsql as $$
declare
  res text;
begin
  execute q into res;
  return res;
end $$;

select is(pg_temp.raise(1), 'ok ok', 'the TL raises remark 1 on KG-1001 (owner: the Employee)');

-- ---- who may move an open remark --------------------------------------------------------------------
select is(pg_temp.matrix($q$ update public.threads set status = 'done_check' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 42501 42501 1 0 0 0 0'), 'open -> done_check: the owner only (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.threads set status = 'resolved' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 42501 0 0 0 42501 1 42501 0 0 0 0'), 'open -> resolved: the raiser or a manager of the record''s owner (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.threads set status = 'cancelled' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 42501 1 42501 0 0 0 0'), 'open -> cancelled: the raiser only (Q-35: the Operations Head too)');
select is(array[pg_temp.matrix($q$ update public.threads set status = 'answered' where id = '09000000-0000-4000-8000-000000000001' $q$),
                pg_temp.matrix($q$ update public.threads set status = 'reopened' where id = '09000000-0000-4000-8000-000000000001' $q$)],
  array[pg_temp.want('42501 42501 42501 42501 0 0 0 42501 42501 42501 0 0 0 0'),
        pg_temp.want('42501 42501 42501 42501 0 0 0 42501 42501 42501 0 0 0 0')],
  'open -> answered (replies only) and open -> reopened: nobody');

-- ---- replies move open <-> answered -----------------------------------------------------------------
select is(array[pg_temp.say('a0000000-0000-4000-8000-000000000010', 1, 'Done, please look'), pg_temp.status(1),
                pg_temp.say('a0000000-0000-4000-8000-000000000009', 1, 'One caption is missing'), pg_temp.status(1),
                pg_temp.say('a0000000-0000-4000-8000-000000000010', 1, 'Added'), pg_temp.status(1)],
  array['ok', 'answered', 'ok', 'open', 'ok', 'answered'], 'the owner''s reply answers; the raiser''s reply opens it again');

-- ---- done_check, reopen -----------------------------------------------------------------------------
select is(array[pg_temp.move('a0000000-0000-4000-8000-000000000010', 1, 'done_check'), pg_temp.status(1), pg_temp.line(1, 'done_check')],
  array['ok', 'done_check', 'Jai T. marked this done. Isha T., please check it.'],
  'the owner marks it done: done_check, with a system line');
select is((select string_agg(n.kind || '/' || n.reason, ' ') from public.notifications n
           where n.recipient_id = 'a0000000-0000-4000-8000-000000000009' and n.kind = 'remark_done_check'),
  'remark_done_check/reply', 'the raiser is told to check it');
select is(pg_temp.matrix($q$ update public.threads set status = 'reopened' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 42501 1 42501 0 0 0 0'), 'done_check -> reopened ("not done"): the raiser only (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.threads set status = 'resolved' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 42501 0 0 0 42501 1 42501 0 0 0 0'), 'done_check -> resolved: the raiser or a manager of the record''s owner (Q-35: the Operations Head too)');
select is(array[pg_temp.move('a0000000-0000-4000-8000-000000000009', 1, 'reopened'), pg_temp.status(1), pg_temp.line(1, 'reopened'),
                pg_temp.got($q$ select string_agg(n.kind || '/' || n.reason, ' ') from public.notifications n
                  where n.recipient_id = 'a0000000-0000-4000-8000-000000000010' and n.kind = 'remark_reopened' $q$)],
  array['ok', 'reopened', 'Isha T. reopened this.', 'remark_reopened/assigned'], 'the raiser says not done: reopened, the owner is told');
select is(array[pg_temp.move('a0000000-0000-4000-8000-000000000010', 1, 'done_check'), pg_temp.status(1)],
  array['ok', 'done_check'], 'reopened -> done_check by the owner');

-- ---- N7: auto-resolve after 3 working days without the raiser ---------------------------------------
select is(array[pg_temp.raise(2), pg_temp.move('a0000000-0000-4000-8000-000000000010', 2, 'done_check'),
                pg_temp.raise(3), pg_temp.move('a0000000-0000-4000-8000-000000000010', 3, 'done_check')],
  array['ok ok', 'ok', 'ok ok', 'ok'], 'controls: remarks 2 and 3 on KG-1002 and KG-1003 are marked done too');
-- Remarks 1 and 3 happened 10 days ago (every message, so the order of their lines is kept).
update public.thread_messages set created_at = created_at - interval '10 days'
where thread_id in ('09000000-0000-4000-8000-000000000001', '09000000-0000-4000-8000-000000000003');
select is(pg_temp.say('a0000000-0000-4000-8000-000000000009', 3, 'Still checking'), 'ok',
  'remarks 1 and 3 were marked done 10 days ago; the raiser answered on remark 3 since');
select is(threads.auto_resolve(), 1, 'N7: auto_resolve resolves one remark');
select results_eq(
  $$ select t.id::text, t.status::text, t.resolved_by is null, t.resolved_at is not null from public.threads t order by 1 $$,
  $$ values ('09000000-0000-4000-8000-000000000001', 'resolved', true, true),
            ('09000000-0000-4000-8000-000000000002', 'done_check', true, false),
            ('09000000-0000-4000-8000-000000000003', 'done_check', true, false) $$,
  'N7: remark 1 resolved by nobody; remark 2 (marked done today) and remark 3 (raiser answered) are not');
select is(pg_temp.line(1, 'resolved'),
  'Resolved automatically: no reply from the person who raised it for 3 working days after it was marked done.',
  'N7: with a system message saying so');
select is((select string_agg(n.recipient_id::text || ' ' || n.reason, ', ' order by n.recipient_id) from public.notifications n
           where n.thread_id = '09000000-0000-4000-8000-000000000001' and n.kind = 'remark_resolved'),
  'a0000000-0000-4000-8000-000000000009 reply, a0000000-0000-4000-8000-000000000010 assigned',
  'N7: the raiser and the owner are told');
select is(threads.auto_resolve(), 0, 'auto_resolve again: nothing left to do');

-- ---- resolved -> reopened by anyone in the remark; nothing is written on a closed remark -------------
select is(pg_temp.matrix($q$ update public.threads set status = 'reopened' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 42501 1 1 0 0 0 0'), 'resolved -> reopened: anyone in the remark (the TL, the Employee) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'One more') $q$),
  pg_temp.everyone('42501'), 'no reply on a resolved remark (reopen it first)');

-- ---- N6: overdue, then a reply clears it ------------------------------------------------------------
select is(pg_temp.raise(4), 'ok ok', 'the TL raises remark 4 on KG-1004');
update public.threads set due_at = now() - interval '1 hour' where id = '09000000-0000-4000-8000-000000000004';
select is(pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$ select b.open_count || ' ' || b.overdue
    from public.thread_badges_for('[{"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000004"}]') b $q$),
  '1 true', 'N6: past its reply-by and open: the badge shows overdue');
select is(array[pg_temp.say('a0000000-0000-4000-8000-000000000010', 4, 'Sorry, on it now'), pg_temp.status(4),
                pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$ select b.open_count || ' ' || b.overdue
                  from public.thread_badges_for('[{"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000004"}]') b $q$)],
  array['ok', 'answered', '1 false'], 'N6: the owner''s reply moves it to answered and clears overdue (still open in the count)');

-- ---- owner, reply-by, priority ----------------------------------------------------------------------
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ update public.threads set assignee_id = 'a0000000-0000-4000-8000-000000000011'
    where id = '09000000-0000-4000-8000-000000000002' $q$),
  '42501: Kavya T. can''t see this record (docs/03 §1)', 'a new owner who cannot read the record is refused, with the reason');
select is(array[pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ update public.threads set assignee_id = 'a0000000-0000-4000-8000-000000000008'
                  where id = '09000000-0000-4000-8000-000000000002' $q$),
                pg_temp.line(2, 'assigned'),
                pg_temp.got($q$ select string_agg(p.person_id::text || ' ' || p.role, ', ' order by p.person_id) from public.thread_participants p
                  where p.thread_id = '09000000-0000-4000-8000-000000000002' $q$),
                pg_temp.got($q$ select string_agg(n.kind, ' ') from public.notifications n
                  where n.recipient_id = 'a0000000-0000-4000-8000-000000000008' and n.thread_id = '09000000-0000-4000-8000-000000000002' $q$)],
  array['ok', 'Isha T. made Harish T. the owner.',
        'a0000000-0000-4000-8000-000000000008 assignee, a0000000-0000-4000-8000-000000000009 raiser, a0000000-0000-4000-8000-000000000010 watcher',
        'remark_assigned'],
  'reassigned to the AM: a system line, the AM is the owner and told, the old owner keeps watching');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ update public.threads set due_at = now() - interval '1 day'
    where id = '09000000-0000-4000-8000-000000000002' $q$),
  '22023: The reply-by time must be in the future (docs/03 §3)', 'a reply-by in the past is refused');
select is(array[pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.threads (id, record_type, record_id, page_key)
                  values ('09000000-0000-4000-8000-000000000005', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks') $q$),
                pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ update public.threads set assignee_id = 'a0000000-0000-4000-8000-000000000008'
                  where id = '09000000-0000-4000-8000-000000000005' $q$)],
  array['ok', '22023: A note has no owner, reply-by or priority (docs/03 §1)'], 'a note never gets an owner');

-- ---- cancel -----------------------------------------------------------------------------------------
select is(array[pg_temp.raise(6), pg_temp.move('a0000000-0000-4000-8000-000000000009', 6, 'cancelled'), pg_temp.status(6),
                pg_temp.line(6, 'cancelled')],
  array['ok ok', 'ok', 'cancelled', 'Isha T. cancelled this.'], 'the raiser cancels an open remark, with a system line');

-- ---- P5: settings.remark_auto_resolve_working_days ----------------------------------------------------
select is(array[pg_temp.raise(7), pg_temp.move('a0000000-0000-4000-8000-000000000010', 7, 'done_check')], array['ok ok', 'ok'], 'control: remark 7 is marked done');
-- 10 days ago: 8 or 9 working days, Monday to Saturday.
update public.thread_messages set created_at = created_at - interval '10 days' where thread_id = '09000000-0000-4000-8000-000000000007';
update public.settings set value = '12' where key = 'remark_auto_resolve_working_days';
select is(array[threads.auto_resolve()::text, pg_temp.status(7)], array['0', 'done_check'], 'with 12 working days in the setting it still waits after 10 days');
update public.settings set value = '1' where key = 'remark_auto_resolve_working_days';
select is(array[threads.auto_resolve()::text, pg_temp.got($q$ select pg_temp.status(7) $q$), pg_temp.got($q$ select pg_temp.line(7, 'resolved') $q$)],
  array['1', 'resolved', 'Resolved automatically: no reply from the person who raised it for 1 working day after it was marked done.'],
  'with 1 it closes, and the line in the chat says how long it waited');
select is(array(select pg_temp.days(v::jsonb) from unnest('{5,0,99,"\"three\"",2.9}'::text[]) with ordinality u(v, n) order by n), '{5,1,30,3,2}'::int[],
  'a whole number from 1 to 30; anything that is not a number counts as 3');

select * from finish();
rollback;
