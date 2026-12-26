-- P4-T12: what the alert window reads and does (20261226220000_10_alert_window). The main check: for all 14 roles and
-- alerts of several kinds and states, what the window offers is what the database lets that person do.
begin;
select plan(56);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media,
-- reports to dmh), 10 emp (reports to tl), 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
-- One statement as that person: 'ok', or the SQLSTATE and message. Kept, or undone.
create function pg_temp.act(p uuid, q text, keep boolean default true) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    if not keep then
      raise exception using errcode = 'XT003', message = 'undo';
    end if;
  exception
    when sqlstate 'XT003' then res := 'ok';
    when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One value read as that person.
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.a(n int) returns uuid language sql immutable as $$
  select ('72a00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.w(p int, n int, field text) returns text language sql as $$
  select pg_temp.val(pg_temp.p(p), format('select public.alert_window(%L) #>> %L', pg_temp.a(n), field));
$$;
create function pg_temp.do_(p int, n int, action text, rest text default '', seen text default null) returns text
  language sql as $$
  select pg_temp.val(pg_temp.p(p), format('select public.alert_window_act(%L, %L, %L%s) ->> ''done''', pg_temp.a(n),
    coalesce(seen, (select private.alert_version(x) from public.alerts x where x.id = pg_temp.a(n))), action, rest));
$$;

-- ---------------------------------------------------------------- the alerts
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort,
                          brand_id)
values ('72d00000-0000-4000-8000-000000000001', 'KG-7201', 'Festive reels', pg_temp.dept('social_media'), pg_temp.p(9),
        pg_temp.p(10), 'in_progress', now() - interval '4 days', 's',
        (select b.id from public.brands b where b.account_manager_id = pg_temp.p(8) order by b.slug limit 1));
insert into public.client_issues (id, brand_id, raised_on, summary, severity, owner_id)
select '72d00000-0000-4000-8000-000000000002', b.id, now() - interval '1 day', 'Reply is late', 'high', pg_temp.p(8)
from public.brands b where b.account_manager_id = pg_temp.p(8) order by b.slug limit 1;

create function pg_temp.raise(n int, rule text, sev text, typ text, rec uuid, own int, dept uuid, since interval,
                              lvl int default 0, st text default 'open') returns void language sql as $$
  insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, department_id,
                             brand_id, severity, title, detail, link_path, link_query, first_seen_at, last_seen_at,
                             escalation_level, state, snoozed_until, snooze_seconds, acknowledged_by, acknowledged_at,
                             ack_note)
  values (pg_temp.a(n), rule, 't12:' || n, typ, rec, pg_temp.p(own), pg_temp.p(own), dept,
          (select brand_id from public.client_issues i where i.id = rec and typ = 'client_issue'
           union all select t.brand_id from public.tasks t where t.id = rec), sev::public.severity, 'Alert ' || n, 'Detail',
          '/somewhere', 'alert=' || pg_temp.a(n), now() - since, now(), lvl, st::public.alert_state,
          case when st = 'snoozed' then now() + interval '3 hours' end, case when st = 'snoozed' then 3 * 3600 else 0 end,
          case when st = 'acknowledged' then pg_temp.p(own) end, case when st = 'acknowledged' then now() - interval '1 hour' end,
          case when st = 'acknowledged' then 'On it' end);
  insert into public.alert_events (alert_id, kind, at) values (pg_temp.a(n), 'raised', now() - since);
$$;
-- 1 to 3: a task alert, open, snoozed and acknowledged; 4 the same, escalated to the Team Lead; 5 of a rule a person
-- resolves; 6 about a person (restricted), escalated to the Team Lead; 7 an integration rule; 8 a client issue;
-- 9 about a department; 10 escalated to the Operations Head, who is not in the owner's line.
select pg_temp.raise(1, 'task_overdue', 'medium', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '1 day');
select pg_temp.raise(2, 'task_overdue', 'medium', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '1 day', 0, 'snoozed');
select pg_temp.raise(3, 'task_overdue', 'high', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '1 day', 0, 'acknowledged');
select pg_temp.raise(4, 'task_overdue', 'high', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '4 days', 1);
select pg_temp.raise(5, 'task_blocked', 'high', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '1 hour');
select pg_temp.raise(6, 'daily_update_missing', 'low', 'person', pg_temp.p(10), 10, pg_temp.dept('social_media'), '3 days', 1);
select pg_temp.raise(7, 'integration_stale', 'high', 'integration_connection', null, 14, null, '1 hour');
select pg_temp.raise(8, 'client_issue_sla', 'high', 'client_issue', '72d00000-0000-4000-8000-000000000002', 8, null, '1 hour');
select pg_temp.raise(9, 'weekly_summary_missing', 'medium', 'department', pg_temp.dept('social_media'), 9, pg_temp.dept('social_media'), '1 hour');
select pg_temp.raise(10, 'blocker_unowned', 'high', 'task', '72d00000-0000-4000-8000-000000000001', 9, pg_temp.dept('social_media'), '9 days', 1);
update public.alert_rules set manual_resolve = true where code = 'task_blocked';
-- The Account Manager covers the Employee's alerts (F17).
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(10), pg_temp.p(8), current_date - 1, current_date + 1, '{alerts}');

-- ---------------------------------------------------------------- what is offered is what is allowed
create temp table m (who int, n int, what text, offered boolean, answer text) on commit drop;
create function pg_temp.matrix() returns void language plpgsql as $$
declare
  w jsonb;
  who int;
  n int;
  i int;
  hand text;
  got text;
  t text;
begin
  for who in 1..14 loop
    for n in 1..10 loop
      w := pg_temp.val(pg_temp.p(who), format('select public.alert_window(%L)', pg_temp.a(n)))::jsonb;
      foreach t in array '{acknowledge,snooze,wake,note,resolve}'::text[] loop
        insert into m values (who, n, t, coalesce((w #>> array['may', t])::boolean, false),
          pg_temp.act(pg_temp.p(who), format('select public.alert_act(%L, %L, %L, %s)', pg_temp.a(n), t, 'Because',
            case t when 'snooze' then 'now() + interval ''2 minutes''' else 'null' end), false));
      end loop;
      hand := null;
      for i in 1..14 loop
        continue when pg_temp.p(i) = (select owner_id from public.alerts where id = pg_temp.a(n));
        got := pg_temp.act(pg_temp.p(who), format('select public.alert_act(%L, ''hand_over'', null, null, %L)', pg_temp.a(n), pg_temp.p(i)), false);
        if got = 'ok' then hand := concat_ws(',', hand, i); end if;
      end loop;
      insert into m values (who, n, 'hand over to ' || coalesce(hand, 'nobody'), true,
        case when hand is not distinct from pg_temp.val(pg_temp.p(who), format(
          'select string_agg(right(person_id::text, 2)::int::text, '','' order by person_id) from public.alert_handover_people(%L)', pg_temp.a(n)))
          then 'ok' else 'the list differs' end);
      -- Someone on the list means it is offered.
      insert into m values (who, n, 'hand_over', coalesce((w #>> '{may,hand_over}')::boolean, false) or hand is null,
        'ok');
      insert into m values (who, n, 'comment', coalesce((w #>> '{may,comment}')::boolean, false),
        pg_temp.act(pg_temp.p(who), format('select public.start_thread(''alert'', %L, ''home'', null, ''note'', ''Why is this red?'')', pg_temp.a(n)), false));
      insert into m values (who, n, 'make_task', coalesce((w #>> '{may,make_task}')::boolean, false),
        case when exists (select 1 from generate_series(1, 14) x
                          where pg_temp.act(pg_temp.p(who), format('select * from public.alert_make_task(%L, ''Look into it'', null, %L)', pg_temp.a(n), pg_temp.p(x)), false) = 'ok')
             then 'ok' else 'refused' end);
    end loop;
  end loop;
end $$;
select pg_temp.matrix();
select is((select string_agg(who || ' alert ' || n || ' ' || what || ': offered ' || offered || ', ' || answer, E'\n' order by who, n, what)
           from m where offered <> (answer = 'ok')
             -- "I'm on it" on an alert someone is already on only changes the note, which has its own action.
             and not (n = 3 and what = 'acknowledge' and answer = 'ok')), null, 'all 14 roles, 10 alerts, 8 actions: the window offers exactly what the database allows');
select is((select count(*)::int from m where answer = 'ok' and offered and what not like 'hand%') > 100, true, 'and that is not because nobody may do anything');
select is((select count(*)::int from m), 14 * 10 * 9, 'every pair was tried');

-- ---------------------------------------------------------------- who sees it
select is((select string_agg(x::text, ',' order by x) from generate_series(1, 14) x where pg_temp.w(x, 1, '{id}') is not null),
          (select string_agg(x::text, ',' order by x) from generate_series(1, 14) x
           where pg_temp.val(pg_temp.p(x), format('select count(*)::text from public.alerts where id = %L', pg_temp.a(1))) = '1'),
          'the window opens for whoever reads the alert, and for nobody else');
select is(pg_temp.w(12, 1, '{}'), null, 'Talent cannot see the task alert: null, like an alert that does not exist');
select is(pg_temp.val(pg_temp.p(1), 'select public.alert_window(gen_random_uuid())::text'), null, 'an alert that does not exist: null');
select is(pg_temp.val(pg_temp.p(12), format('select private.alert_facts(%L)::text', pg_temp.a(1))), null, 'the definer step says nothing either');
select is(pg_temp.val(pg_temp.p(12), format('select count(*)::text from public.alert_handover_people(%L)', pg_temp.a(1))), '0', 'nor the hand-over list');
update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = pg_temp.p(13);
select is(pg_temp.val(pg_temp.p(13), 'select count(*)::text from public.my_alerts()'), '0', 'someone who left has no alerts');

-- ---------------------------------------------------------------- the record: its name only for who may open it
select is(pg_temp.w(10, 1, '{record_label}') || ' ' || pg_temp.w(10, 1, '{record_open}'), 'KG-7201 · Festive reels true', 'the assignee gets the task''s name');
select pg_temp.raise(11, 'task_overdue', 'low', 'task', '72d00000-0000-4000-8000-000000000001', 11, null, '1 hour');
select is(pg_temp.w(11, 11, '{title}') || ' ' || pg_temp.w(11, 11, '{record_open}') || ' ' || coalesce(pg_temp.w(11, 11, '{record_label}'), 'no name'), 'Alert 11 false no name',
          'an owner who cannot read the task gets the alert, no link and not the task''s name');
select is(pg_temp.w(14, 7, '{record_open}'), 'true', 'an alert on no record still leads its owner to its page');
select is(pg_temp.w(9, 6, '{record_open}') || ' ' || pg_temp.w(9, 6, '{record_label}'),
          'true ' || (select display_name from public.people where id = pg_temp.p(10)),
          'about a person: the manager has the link (the updates page) and the name in the directory');
select is(pg_temp.w(8, 8, '{record_open}'), 'true', 'a client issue: its owner has the link');

-- ---------------------------------------------------------------- the ladder and who was told
select is(pg_temp.w(10, 1, '{ladder,0,level}') || ' ' || pg_temp.w(10, 1, '{ladder,0,reached}') || ' ' || pg_temp.w(10, 1, '{ladder,0,people}'),
          '1 false ["' || (select display_name from public.people where id = pg_temp.p(9)) || '"]', 'next: the Team Lead, by name');
select is(floor(extract(epoch from pg_temp.w(10, 1, '{ladder,0,at}')::timestamptz)),
          floor(extract(epoch from now() + interval '2 days')), 'three days after it was raised (the rule''s parameter)');
select is(pg_temp.w(10, 4, '{ladder,0,reached}') || ' ' || pg_temp.w(10, 4, '{ladder,1,reached}'), 'true false', 'escalated once: the first step is behind it');
update public.alerts set snoozed_until = now() + interval '5 days', snooze_seconds = 5 * 86400 where id = pg_temp.a(2);
select is(floor(extract(epoch from pg_temp.w(10, 2, '{ladder,0,at}')::timestamptz)), floor(extract(epoch from now() + interval '5 days')),
          'a snooze holds the ladder back');
select is(pg_temp.w(10, 3, '{ladder,0,at}')::timestamptz >= now() + interval '23 hours', true, 'so does "I''m on it"');
insert into public.notifications (recipient_id, kind, reason, title, link_path, alert_id, priority, created_at)
values (pg_temp.p(10), 'alert_raised', 'owner', 'x', '/', pg_temp.a(4), 'high', now() - interval '4 days'),
       (pg_temp.p(9), 'alert_escalated', 'escalated', 'x', '/', pg_temp.a(4), 'high', now() - interval '1 day'),
       (pg_temp.p(10), 'alert_auto_resolved', 'owner', 'x', '/', pg_temp.a(4), 'high', now());
select is(pg_temp.val(pg_temp.p(10), format('select string_agg((t ->> ''name'') || '' '' || (t ->> ''escalated''), '', '') from jsonb_array_elements(public.alert_window(%L) -> ''told'') t', pg_temp.a(4))),
          (select display_name from public.people where id = pg_temp.p(10)) || ' false, ' || (select display_name from public.people where id = pg_temp.p(9)) || ' true',
          'who was told, in order, and who because it was escalated');

-- ---------------------------------------------------------------- snooze limits
select is(floor(extract(epoch from pg_temp.w(10, 1, '{snooze_until}')::timestamptz - now())), 604800::numeric, 'medium: up to 7 days');
select is(floor(extract(epoch from pg_temp.w(10, 3, '{snooze_until}')::timestamptz - now())), 86400::numeric, 'high: up to 24 hours');
update public.alerts set snooze_seconds = 604800 where id = pg_temp.a(1);
select is(coalesce(pg_temp.w(10, 1, '{snooze_until}'), 'none') || ' ' || pg_temp.w(10, 1, '{may,snooze}'), 'none false', 'all used: no snooze is offered');
update public.alerts set snooze_seconds = 604800 - 7200 where id = pg_temp.a(1);
select is(pg_temp.do_(10, 1, 'snooze', format(', null, %L', pg_temp.w(10, 1, '{snooze_until}'))), 'true', 'the last time offered is accepted');
select is(pg_temp.do_(10, 1, 'wake'), 'true', 'and woken');

-- ---------------------------------------------------------------- two people at once
create temp table seen on commit drop as select pg_temp.w(9, 1, '{version}') as v;
select is(pg_temp.do_(10, 1, 'acknowledge', ', ''Finishing it today'''), 'true', 'the owner takes it');
select is(pg_temp.do_(9, 1, 'snooze', ', null, now() + interval ''1 hour''', (select v from seen)), 'false', 'the Team Lead, looking at the alert as it was, changes nothing');
select is(pg_temp.w(9, 1, '{state}') || ' ' || pg_temp.w(9, 1, '{ack_note}'), 'acknowledged Finishing it today', 'and gets it as it is now');
select is(pg_temp.val(pg_temp.p(9), format('select public.alert_window_act(%L, %L, ''snooze'', null, now() + interval ''1 hour'') #>> ''{alert,state}''', pg_temp.a(1), (select v from seen))), 'acknowledged',
          'in the same answer');
update public.alerts set last_seen_at = now() + interval '15 minutes' where id = pg_temp.a(1);
select is(pg_temp.do_(9, 1, 'snooze', ', null, now() + interval ''1 hour'''), 'true', 'the engine seeing it again is not someone else acting');
select is(pg_temp.do_(12, 1, 'acknowledge', ', ''Mine'''), '42501: You cannot act on this alert', 'someone who cannot see it is refused');
select is(pg_temp.do_(7, 1, 'acknowledge', ', ''Mine'''), '42501: You cannot act on this alert', 'nor someone outside the line');
create temp table seen5 on commit drop as select pg_temp.w(10, 5, '{version}') as v;
update public.alerts set state = 'auto_resolved', resolved_at = now(), resolution_note = 'Cleared: x' where id = pg_temp.a(5);
select is(pg_temp.do_(10, 5, 'acknowledge', ', ''Late''', (select v from seen5)), 'false', 'it cleared itself meanwhile: nothing is done');
select is(pg_temp.w(10, 5, '{live}') || ' ' || pg_temp.w(10, 5, '{resolution_note}') || ' ' || pg_temp.w(10, 5, '{may,act}'), 'false Cleared: x false', 'and the window says so');

-- ---------------------------------------------------------------- hand over: every record type
select is(pg_temp.do_(2, 8, 'hand_over', format(', null, null, %L', pg_temp.p(5))), 'true',
          'an alert on a client issue can be handed to someone who opens the brand (it could be handed to nobody before)');
select is(pg_temp.do_(1, 9, 'hand_over', format(', null, null, %L', pg_temp.p(12))), 'true', 'an alert about a department: anyone');
select is(pg_temp.act(pg_temp.p(1), format('select public.alert_act(%L, ''hand_over'', null, null, %L)', pg_temp.a(3), pg_temp.p(12))),
          '22023: Lokesh T. cannot open this alert''s record, so it cannot be handed to them', 'still not to someone who cannot open the record');

-- ---------------------------------------------------------------- a task from it
select is(pg_temp.val(pg_temp.p(9), format('select created::text from public.alert_make_task(%L, ''  Finish the reels  '', ''Two are left'')', pg_temp.a(3))), 'true', 'the Team Lead makes a task');
select is((select t.title || '|' || t.description || '|' || t.source || '|' || t.priority || '|' || right(t.assignee_id::text, 2) || '|' || right(t.assigned_by::text, 2)
           from public.alerts a join public.tasks t on t.id = a.task_id and t.source_ref = a.id where a.id = pg_temp.a(3)),
          'Finish the reels|Two are left|alert|high|10|09', 'linked both ways, for the alert''s owner, high because the alert is');
select is(pg_temp.val(pg_temp.p(10), format('select created::text from public.alert_make_task(%L, ''Again'')', pg_temp.a(3))), 'false', 'a second one gives the same task');
select is(pg_temp.w(10, 3, '{task,key}') || ' ' || pg_temp.w(10, 3, '{may,make_task}'), (select key from public.tasks where source_ref = pg_temp.a(3)) || ' false', 'the window shows it');
select is((select string_agg(kind || ' ' || right(actor_id::text, 2), ',') from public.alert_events where alert_id = pg_temp.a(3) and kind = 'task_made'), 'task_made 09', 'and the history');
select is(pg_temp.val(pg_temp.p(9), format('select private.alert_task_close(%L, ''72d00000-0000-4000-8000-000000000001'')', pg_temp.a(4))),
          '42501: alert task: only a task filed from this alert is linked', 'no other task can be linked');

select is(pg_temp.act(pg_temp.p(8), format($q$ do $d$ declare v uuid; begin
            insert into public.tasks (title, brand_id, department_id, unit_id, assigned_by, assignee_id, status, due_at)
            select 'Mine', t.brand_id, d.id, d.unit_id, %1$L, %1$L, 'assigned', now() + interval '2 days'
            from public.tasks t, public.departments d where t.id = '72d00000-0000-4000-8000-000000000001' and d.code = 'account_management'
            returning id into v;
            perform private.alert_task_close(%2$L, v);
          end $d$ $q$, pg_temp.p(8), pg_temp.a(9)), false),
          '42501: alert task: only a task filed from this alert is linked', 'nor a task of my own to an alert that is not mine to act on');

-- ---------------------------------------------------------------- the Inbox's Alerts tab
select is(pg_temp.val(pg_temp.p(9), 'select string_agg(title || '' '' || why, '', '' order by title) from public.my_alerts() where title like ''Alert %'''),
          'Alert 10 owner, Alert 4 escalated, Alert 6 escalated', 'what I own and what was escalated to me; not every alert of my line');
select is(pg_temp.val(pg_temp.p(8), 'select string_agg(title || '' '' || why, '', '' order by title) from public.my_alerts() where title like ''Alert %'' and why = ''cover''') ~ '^Alert 1 cover', true,
          'the alerts of someone I cover, when I can open their record');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname, p.proname) in (('public', 'alert_window'), ('public', 'my_alerts'), ('public', 'alert_window_act'), ('public', 'alert_handover_people'), ('public', 'alert_make_task'),
                                            ('private', 'alert_facts'), ('private', 'alert_task_open'), ('private', 'alert_task_close'), ('private', 'alert_version'), ('private', 'may_act_on_alert'))
             and not has_function_privilege('anon', p.oid, 'EXECUTE') and p.proconfig = array['search_path=public, pg_temp']
             and p.prosecdef = (p.proname in ('alert_facts', 'alert_task_open', 'alert_task_close', 'alert_handover_people', 'may_act_on_alert'))), 10,
          'grants: never anon; the search_path; the window, the tab and the writes run as the caller');

-- ---------------------------------------------------------------- round 2 (review)
-- L-1: someone covering for a colleague gives them only what they can open.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(8), pg_temp.p(10), current_date - 1, current_date + 1, '{alerts}');
insert into public.leave_requests (id, person_id, kind, from_date, to_date)
select '72d00000-0000-4000-8000-000000000003', pg_temp.p(10), 'casual', current_date + 5, current_date + 6;
select pg_temp.raise(12, 'task_overdue', 'low', 'leave_request', '72d00000-0000-4000-8000-000000000003', 10, null, '1 hour');
select is(pg_temp.val(pg_temp.p(8), 'select public.can_see_record(''leave_request'', ''72d00000-0000-4000-8000-000000000003'')::text'), 'false', 'the Account Manager cannot open the leave request');
select is(pg_temp.do_(10, 12, 'hand_over', format(', null, null, %L', pg_temp.p(8))),
          '22023: Harish T. cannot open this alert''s record, so it cannot be handed to them', 'L-1: whoever covers for them cannot hand them its alert');
select pg_temp.raise(13, 'task_overdue', 'low', 'task', '72d00000-0000-4000-8000-000000000001', 10, pg_temp.dept('social_media'), '1 hour');
select is(pg_temp.do_(10, 13, 'hand_over', format(', null, null, %L', pg_temp.p(8))), 'true', 'but one on a task they can open');
-- L-2: who covers for whom.
insert into public.notifications (recipient_id, kind, reason, title, link_path, alert_id, priority, on_behalf_of)
values (pg_temp.p(9), 'alert_raised', 'owner', 'x', '/', pg_temp.a(8), 'high', pg_temp.p(5));
select is((select string_agg(x || ' ' || coalesce(pg_temp.val(pg_temp.p(x), format('select (public.alert_window(%L) #>> ''{told,0,covers}'')', pg_temp.a(8))), 'not said'), ', ' order by x)
           from unnest(array[2, 5, 9, 10, 7]) x where pg_temp.w(x, 8, '{told,0,name}') is not null),
          (select string_agg(x || ' ' || case when pg_temp.val(pg_temp.p(x), 'select (public.my_role() in (''hr'', ''founder'', ''business_head''))::text') = 'true' or x in (5, 9)
                                              then (select display_name from public.people where id = pg_temp.p(5)) else 'not said' end, ', ' order by x)
           from unnest(array[2, 5, 9, 10, 7]) x where pg_temp.w(x, 8, '{told,0,name}') is not null),
          'L-2: who covers for whom only for those two, HR, the Business Head and the Founder');
select ok((select count(*) > 0 from unnest(array[7, 10]) x where pg_temp.w(x, 8, '{told,0,name}') is not null), 'someone else does see that person was told');
-- L-4: covering for the owner is not enough to act: the record must be open to them too.
update public.delegations set to_person_id = pg_temp.p(12) where from_person_id = pg_temp.p(10) and to_person_id = pg_temp.p(8);
select is(pg_temp.val(pg_temp.p(12), format('select task_id::text from public.alert_make_task(%L, ''x'')', pg_temp.a(4))), '42501: You cannot act on this alert',
          'L-4: Talent covers for the Employee, cannot open the task, and makes no task from its alert');
select is(pg_temp.do_(12, 4, 'acknowledge', ', ''x'''), '42501: You cannot act on this alert', 'nor acts on it');
-- L-6: HR opens people.
select is(pg_temp.w(11, 6, '{record_open}'), 'true', 'L-6: HR may open the person an alert is about');
-- L-12: links that open the record.
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, brand_id, due_on, status, created_at)
select '72d00000-0000-4000-8000-000000000004', pg_temp.dept('performance_ads'), pg_temp.dept('social_media'), pg_temp.p(3), null, current_date - 3, 'requested', now() - interval '9 days';
insert into public.blockers (id, impact, raised_by, created_at)
values ('72d00000-0000-4000-8000-000000000005', 'Fixture', pg_temp.p(10), now() - interval '9 days');
select is((select link_path from alerts.rule_handoff_not_accepted(now()) where record_id = '72d00000-0000-4000-8000-000000000004') || ' '
          || (select link_path from alerts.rule_blocker_unowned(now()) where record_id = '72d00000-0000-4000-8000-000000000005'),
          '/handoffs/72d00000-0000-4000-8000-000000000004 /blockers/72d00000-0000-4000-8000-000000000005', 'L-12: Go to opens the handoff and the blocker, not the task list');
select * from finish();
rollback;
