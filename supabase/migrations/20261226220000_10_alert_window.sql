-- P4-T12: what the alert window reads and does (docs/03 §5, docs/09 AlertPopover; the web half of P1-T13).
--
-- The window works from the alert itself, whatever record it is on: nothing here lists modules.
--
--   A  private.alert_facts      what the alert's own row cannot say: who may do what, who was told, the ladder with
--                               names and times, the record's name for those who may open it, the task made from it
--   B  public.alert_window      one call for everything the window shows; the alert, its history and the other alerts
--                               of the record are read as the caller, so alerts_select decides
--      public.my_alerts         the Inbox's Alerts tab: what I own, what was escalated to me, what I cover
--   C  public.alert_window_act  alert_act, but only over the alert the person was looking at: when someone else acted
--                               meanwhile nothing is changed, and the answer is the alert as it is now
--      public.alert_handover_people  who the caller may hand this alert to
--   D  public.alert_make_task   a task from an alert, filed as the caller, linked both ways, once per alert
--   E  Hand-over                the new owner must be able to open the alert's record: asked for every record type an
--                               alert lives on (it said no for client issues, contracts, deliverables and others, which
--                               are not remark records, so those alerts could not be handed to anyone); and of whoever
--                               gets it from someone covering for the owner, who was not asked before
--   F  Links                    "Go to" of a late handoff, and of a blocker on no task, opened the task list
--
-- No policy, column grant or guard is changed: alerts_update and private.guard_alert_write still decide every write.
-- alert_facts only says beforehand what they will answer, so that the window offers nothing it would refuse;
-- supabase/tests/alerts/12_alert_window.test.sql holds the two against each other for all 14 roles.

-- =====================================================================================================
-- E. Hand-over (first: section A asks it)
-- =====================================================================================================
-- 'alert_record' (not a remark type, like 'alert_row'): may the person open the record this alert is on? Asked by the
-- alert's id. A department is read by everyone. Both functions are changed in place, so whatever a later task added to
-- them stays.
do $$
declare
  v_old text;
  v_new text;
begin
  v_old := pg_catalog.pg_get_functiondef('public.can_see_thread_record(text, uuid, text)'::regprocedure);
  v_new := replace(v_old,
    '    when p_record_type = any (threads.record_types()) then',
    '    when p_record_type = ''alert_record'' then' || E'\n'
    || '      (select a.record_type = ''department'' or public.can_see_record(a.record_type, a.record_id)' || E'\n'
    || '       from public.alerts a where a.id = p_record_id)' || E'\n'
    || '    when p_record_type = any (threads.record_types()) then');
  if v_new = v_old then
    raise exception 'P4-T12: can_see_thread_record has changed; add its alert_record branch by hand';
  end if;
  execute v_new;

  v_old := pg_catalog.pg_get_functiondef('alerts.check_handover()'::regprocedure);
  v_new := replace(v_old, 'threads.person_sees(new.owner_id, old.record_type, old.record_id, null)',
                          'threads.person_sees(new.owner_id, ''alert_record'', old.id, null)');
  if v_new = v_old then
    raise exception 'P4-T12: alerts.check_handover has changed; let it ask for alert_record by hand';
  end if;
  -- It returned early for anyone outside the caller's line, "as the policy refuses it"; but the policy lets someone
  -- who covers for the new owner give it to them. So: early only when the policy does refuse.
  v_old := v_new;
  v_new := replace(v_old, 'if not public.can_see_alert_for(new.owner_id, new.rule_code) then',
    'if not private.may_act_on_alert(new.owner_id, new.rule_code, new.record_type, new.record_id) then');
  if v_new = v_old then
    raise exception 'P4-T12: alerts.check_handover has changed; let it ask may_act_on_alert by hand';
  end if;
  execute v_new;
end $$;

-- =====================================================================================================
-- A. The facts
-- =====================================================================================================
-- May the caller act on an alert: alerts_update's condition (P1-T07 07_delegation_split), on the row's own columns.
-- (Asking the policy itself with a row lock would wait for a run of the engine, which locks every open alert.)
create function private.may_act_on_alert(p_owner uuid, p_rule text, p_record_type text, p_record_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_see_alert_for(p_owner, p_rule)
      or (public.delegated_to_me(p_owner, 'alerts')
          and public.my_role() is distinct from 'portal_admin'
          and public.can_see_record(p_record_type, p_record_id));
$$;
comment on function private.may_act_on_alert(uuid, text, text, uuid) is
  'P4-T12: the condition of the alerts_update policy, for the alert window. Keep the two alike (alerts/12_alert_window).';

-- The record types whose alerts may become a task, written out, so a new type starts closed. A task is read by its
-- department, by everyone who works on its brand and by its project; these are the records all of them read too. Not:
-- money, deals, contracts, decisions, meetings, handoffs, people, access and setup (fewer people read those), and
-- remarks (a task is made from the remark itself, docs/03 §3). alerts/13_alert_tasks compares the readers.
create function alerts.task_types() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{ad_account,ad_creative,blocker,brand,client_issue,content_item,monthly_deliverable,project,social_account,studio_item,task}'::text[];
$$;
comment on function alerts.task_types() is
  'P4-T12: the record types whose alerts may become a task: everyone who reads the task reads the record.';

-- What the person sees when they decide: another state, owner, snooze or note since then means someone else acted.
create function private.alert_version(a public.alerts) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select md5(concat_ws('|', a.state, a.owner_id, extract(epoch from a.snoozed_until), a.acknowledged_by, a.ack_note));
$$;
comment on function private.alert_version(public.alerts) is
  'P4-T12: changes when someone acts on the alert or the engine opens or closes it, not when the engine only sees it again.';

-- Definer, because the ladder is the engine's, notifications are their recipients', and rights are asked for other
-- people. It answers nothing about an alert the caller cannot see. The names are the directory's, which everyone
-- signed in reads; the alert's own history names the same people. A record's name is given only to who may open it.
create function private.alert_facts(p_alert_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  a public.alerts;
  v_live boolean;
  v_line boolean;
  v_act boolean;
  v_decide boolean;
  v_open boolean;
  v_label text;
  -- Who covers for whom is told to those who read delegations (delegations_select).
  v_covers boolean := public.my_role() in ('hr', 'founder', 'business_head');
  v_rule_owner uuid;
  v_cap int;
  v_left numeric;
  v_holds timestamptz;
  v_ladder jsonb := '[]'::jsonb;
  v_step jsonb;
  v_due timestamptz;
  v_task_for jsonb := '[]'::jsonb;
  v_no_task boolean;
begin
  if me is null or not public.can_see_thread_record('alert_row', p_alert_id, null) then
    return null;
  end if;
  select * into a from public.alerts x where x.id = p_alert_id;
  v_live := a.state in ('open', 'acknowledged', 'snoozed');
  v_line := public.can_see_alert_for(a.owner_id, a.rule_code);
  v_act := v_live and private.may_act_on_alert(a.owner_id, a.rule_code, a.record_type, a.record_id);
  v_rule_owner := coalesce(a.rule_owner_id, a.owner_id);

  -- Once escalated: guard_alert_write's v_may_decide.
  v_decide := v_act and (coalesce(a.escalation_level, 0) < 1
    or (me is distinct from a.owner_id
        and not exists (select 1 from public.alert_events e
                        where e.alert_id = a.id and e.kind = 'handed_over' and e.actor_id = me)
        and (public.is_top()
             or public.can_see_alert_reached(a.rule_code, v_rule_owner, a.department_id, a.escalation_level))));

  -- The record: the content check of its type. An alert about a person or a department leads to a page everyone may
  -- open (the directory, the updates), so there the owner and their line have the link.
  v_open := case when a.record_type = 'department' then true
                 when a.record_type = 'person' or a.record_id is null
                 then v_line or public.can_see_record(a.record_type, a.record_id)
                 else public.can_see_record(a.record_type, a.record_id) end;
  if v_open and a.record_id is not null and a.record_type <> 'thread' then
    select f.o_label into v_label from threads.record_facts(a.record_type, a.record_id, null, null) f where f.o_found;
  end if;

  -- The rest of the episode's snooze time, as guard_alert_write counts it.
  v_cap := case when a.severity in ('high', 'critical') then 86400 else 604800 end;
  v_left := v_cap - greatest(0, coalesce(a.snooze_seconds, 0)
                                - case when a.state = 'snoozed' and a.snoozed_until > now()
                                       then extract(epoch from a.snoozed_until - now()) else 0 end);

  -- The ladder as alerts.run climbs it: from the owner the rule names, never to the current owner; it waits while the
  -- alert is snoozed or someone is on it.
  v_holds := case a.state when 'snoozed' then a.snoozed_until
                          when 'acknowledged' then coalesce(a.acknowledged_at, a.first_seen_at) + interval '24 hours' end;
  for v_step in select e from jsonb_array_elements(alerts.ladder(a.rule_code)) e order by (e ->> 'level')::int loop
    continue when v_step ? 'owner_role'
                  and not exists (select 1 from public.people p where p.id = v_rule_owner
                                  and p.role::text = v_step ->> 'owner_role');
    v_due := alerts.step_due(v_step, a.first_seen_at, v_rule_owner);
    continue when v_due is null;
    v_ladder := v_ladder || jsonb_build_object(
      'level', (v_step ->> 'level')::int,
      'reached', (v_step ->> 'level')::int <= coalesce(a.escalation_level, 0),
      'at', greatest(v_due, v_holds),
      'to', v_step -> 'to',
      'people', coalesce((select jsonb_agg(alerts.name_of(x) order by alerts.name_of(x))
                          from unnest(alerts.targets_on_brand(array(select jsonb_array_elements_text(v_step -> 'to')),
                                                              v_rule_owner, a.department_id, a.brand_id)) x
                          where x is distinct from a.owner_id), '[]'::jsonb));
  end loop;

  -- A task from it (section D): for the alert's owner, or for the caller, whom tasks_insert lets them give it to.
  v_no_task := v_act and a.task_id is null
    and public.my_role() not in ('founder', 'sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent', 'finance',
                                 'portal_admin');
  if v_no_task and a.record_type = any (alerts.task_types()) then
    v_no_task := false;
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', alerts.name_of(p.id)) order by p.id <> a.owner_id), '[]')
      into v_task_for
    from public.people p
    join public.departments d on d.id = coalesce(p.department_id, a.department_id)
    where p.id in (a.owner_id, me) and p.role <> 'founder' and auth_hooks.person_has_access(p.id)
      and public.can_write_task(null, d.id, a.brand_id, null, null, d.unit_id, p.id, null, 'assigned', null, null);
  end if;

  return jsonb_build_object(
    'version', private.alert_version(a),
    'live', v_live,
    'may', jsonb_build_object(
      'act', v_act,
      'acknowledge', v_decide and a.state <> 'acknowledged',
      'snooze', v_decide and v_left >= 60 and (coalesce(a.escalation_level, 0) < 1 or v_line),
      'wake', v_act and a.state <> 'open',
      'note', v_act,
      'resolve', v_act and coalesce((select r.manual_resolve from public.alert_rules r where r.code = a.rule_code), false),
      'hand_over', v_act and v_line
                   and exists (select 1 from public.people p
                               where p.id <> a.owner_id and p.auth_user_id is not null
                                 and auth_hooks.person_has_access(p.id)
                                 and private.may_act_on_alert(p.id, a.rule_code, a.record_type, a.record_id)),
      'comment', public.can_see_thread_record('alert', a.id, null),
      'make_task', v_task_for <> '[]'::jsonb),
    'clears_itself', not coalesce((select r.manual_resolve from public.alert_rules r where r.code = a.rule_code), false),
    'snooze_until', case when v_left >= 60 then now() + make_interval(secs => v_left::double precision) end,
    'rule', (select r.name from public.alert_rules r where r.code = a.rule_code),
    'owner', alerts.name_of(a.owner_id),
    'mine', me = a.owner_id,
    'task_for', v_task_for,
    'no_task', v_no_task,
    'rule_owner', case when v_rule_owner <> a.owner_id then alerts.name_of(v_rule_owner) end,
    'acknowledged_by', case when a.acknowledged_by is not null then alerts.name_of(a.acknowledged_by) end,
    'resolved_by', case when a.resolved_by is not null then alerts.name_of(a.resolved_by) end,
    'record_open', v_open,
    'record_label', v_label,
    'told', coalesce((
      select jsonb_agg(jsonb_build_object('name', alerts.name_of(t.recipient_id), 'at', t.at, 'escalated', t.escalated,
                                          'covers', case when t.for_ is not null then alerts.name_of(t.for_) end)
                       order by t.at, alerts.name_of(t.recipient_id))
      from (select n.recipient_id,
                   case when v_covers or me in (n.recipient_id, n.on_behalf_of) then n.on_behalf_of end as for_,
                   min(n.created_at) as at,
                   bool_and(n.kind = 'alert_escalated') as escalated
            from public.notifications n
            where n.alert_id = a.id and n.kind in ('alert_raised', 'alert_escalated')
            group by 1, 2) t), '[]'::jsonb),
    'ladder', v_ladder,
    'task', (select jsonb_build_object('id', t.id,
                                       'key', case when public.can_see_record('task', t.id) then t.key end)
             from public.tasks t where t.id = a.task_id));
end $$;
comment on function private.alert_facts(uuid) is
  'P4-T12: for the alert window: what the caller may do with this alert, who was told and who is told next, the record''s name if they may open it, the task made from it. Null for an alert they cannot see.';

-- =====================================================================================================
-- B. What the window and the Inbox read
-- =====================================================================================================
create function public.alert_window(p_alert_id uuid) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  a public.alerts;
begin
  select * into a from public.alerts x where x.id = p_alert_id;   -- alerts_select
  if not found then
    return null;   -- hidden and missing are the same answer
  end if;
  return private.alert_facts(a.id) || jsonb_build_object(
    'id', a.id, 'rule_code', a.rule_code, 'severity', a.severity, 'state', a.state, 'title', a.title,
    'detail', a.detail, 'record_type', a.record_type, 'record_id', a.record_id, 'brand_id', a.brand_id,
    'owner_id', a.owner_id,
    'link_path', a.link_path, 'link_query', a.link_query, 'first_seen_at', a.first_seen_at,
    'last_seen_at', a.last_seen_at, 'acknowledged_at', a.acknowledged_at, 'ack_note', a.ack_note,
    'snoozed_until', a.snoozed_until, 'level', coalesce(a.escalation_level, 0), 'resolved_at', a.resolved_at,
    'resolution_note', a.resolution_note,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'at', e.at, 'note', e.note,
                                          'by', coalesce(p.display_name, p.full_name))
                       order by e.at, e.created_at, e.id)
      from (select * from public.alert_events x where x.alert_id = a.id order by x.at desc, x.created_at desc limit 200) e
      left join public.people p on p.id = e.actor_id), '[]'::jsonb),
    'others', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'severity', o.severity)
                       order by o.severity, o.first_seen_at)
      from (select * from public.alerts x
            where x.record_type = a.record_type and x.record_id = a.record_id and x.id <> a.id
              and x.state in ('open', 'acknowledged', 'snoozed')
            order by x.severity, x.first_seen_at limit 10) o), '[]'::jsonb));
end $$;
comment on function public.alert_window(uuid) is
  'P4-T12: everything the alert window shows, in one call, as the caller (alerts_select decides); null when they cannot see the alert or it does not exist.';

-- docs/03 §5 "Where alerts show", Inbox: everything I own or that was escalated to me; and what I cover (F17).
create function public.my_alerts()
  returns table (id uuid, severity public.severity, state public.alert_state, title text, detail text,
                 first_seen_at timestamptz, snoozed_until timestamptz, owner_id uuid, owner_name text, why text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select x.id, x.severity, x.state, x.title, x.detail, x.first_seen_at, x.snoozed_until, x.owner_id,
         coalesce(p.display_name, p.full_name), x.why
  from (
    select a.*, case
             when a.owner_id = me.id then 'owner'
             -- Told at once, at level 0, by a rule without a ladder (alerts.tell_ads_head); or by the ladder; or holding
             -- a post the ladder has reached.
             when exists (select 1 from public.notifications n
                          where n.alert_id = a.id and n.recipient_id = me.id and n.kind = 'alert_escalated'
                            and n.on_behalf_of is null)
                  or (coalesce(a.escalation_level, 0) > 0
                      and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id),
                                                       a.department_id, a.escalation_level)) then 'escalated'
             when public.delegated_to_me(a.owner_id, 'alerts') then 'cover' end as why
    from public.alerts a, (select public.current_person_id() as id) me
    where a.state in ('open', 'acknowledged', 'snoozed') and me.id is not null
  ) x left join public.people p on p.id = x.owner_id
  where x.why is not null
  order by x.severity, x.first_seen_at, x.id
  limit 300;
$$;
comment on function public.my_alerts() is
  'P4-T12: the Inbox''s Alerts tab (docs/03 §5): the live alerts the caller owns, that were escalated to them, or whose owner they cover; highest first, then oldest; at most 300.';

-- =====================================================================================================
-- C. Acting from the window
-- =====================================================================================================
create function public.alert_window_act(p_alert_id uuid, p_seen text, p_action text, p_note text default null,
                                        p_until timestamptz default null, p_owner uuid default null)
  returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  a public.alerts;
begin
  -- The lock is alerts_update's to give (a row it hides is not found) and makes a second person wait for the first.
  select * into a from public.alerts x where x.id = p_alert_id for no key update;
  if not found then
    raise exception using errcode = '42501', message = 'You cannot act on this alert';
  end if;
  if p_seen is distinct from private.alert_version(a) then
    return jsonb_build_object('done', false, 'alert', public.alert_window(p_alert_id));
  end if;
  perform 1 from public.alert_act(p_alert_id, p_action, p_note, p_until, p_owner);
  return jsonb_build_object('done', true, 'alert', public.alert_window(p_alert_id));
end $$;
comment on function public.alert_window_act(uuid, text, text, text, timestamptz, uuid) is
  'P4-T12: public.alert_act over the alert as the person saw it (p_seen: the version alert_window gave). done false: someone else changed it meanwhile, nothing was done, alert is how it is now.';

-- Definer: it asks for each colleague what alerts.check_handover and the policy's check will ask. The people evaluated
-- are everyone with access (threads.record_readers), never someone the caller named.
create function public.alert_handover_people(p_alert_id uuid)
  returns table (person_id uuid, person_name text, role public.app_role)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  a public.alerts;
  v_readers uuid[];
begin
  select * into a from public.alerts x
  where x.id = p_alert_id and x.state in ('open', 'acknowledged', 'snoozed')
    and public.can_see_alert_for(x.owner_id, x.rule_code);
  if not found then
    return;
  end if;
  v_readers := threads.record_readers('alert_record', a.id, null);
  return query
    select p.id, coalesce(p.display_name, p.full_name), p.role from public.people p
    where p.id = any (v_readers) and p.id <> a.owner_id
      and private.may_act_on_alert(p.id, a.rule_code, a.record_type, a.record_id)   -- the policy's check on the new row
    order by (p.id = public.current_person_id()) desc, 2, 1;
end $$;
comment on function public.alert_handover_people(uuid) is
  'P4-T12: who the caller may hand this alert to: in their reach, with a login, and able to open the alert''s record. Nobody for an alert that is not theirs to hand over.';

-- =====================================================================================================
-- D. A task from an alert (docs/09 AlertPopover "Create task"; tasks.source alert, alerts.task_id)
-- =====================================================================================================
-- As promote_thread (P1-T16): the task is filed as the caller, under every rule of tasks; two definer steps read what
-- it starts from and write the links, which no signed-in caller may write (spec @sys). One task per alert.
-- Alert text may say something of the record ("Part of it is still unpaid"), so whoever reads the task must read the
-- alert: only the types of alerts.task_types(), and the last step looks at the two lists of readers once more.
-- TODO(user question, 2026-12-26): defaults, as no document says it. Whoever may act on the alert and files tasks makes
-- one; it goes to the alert's owner or to the maker; due at the end of the second working day unless they pick a time.
create function private.alert_task_open(p_alert_id uuid)
  returns table (task_id uuid, brand_id uuid, project_id uuid, department_id uuid, owner_id uuid, severity public.severity)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  a public.alerts;
begin
  select * into a from public.alerts x where x.id = p_alert_id for no key update;
  if not found or not private.may_act_on_alert(a.owner_id, a.rule_code, a.record_type, a.record_id) then
    raise exception using errcode = '42501', message = 'You cannot act on this alert';
  end if;
  if a.task_id is null then
    if a.state not in ('open', 'acknowledged', 'snoozed') then
      raise exception using errcode = '42501', message = 'This alert is closed. If the cause comes back, the rule opens a new one.';
    end if;
    if a.record_type <> all (alerts.task_types()) then
      raise exception using errcode = '42501', message = 'This alert makes no task: more people read a task than may read what it is about';
    end if;
  end if;
  return query select a.task_id, a.brand_id,
    case when a.record_type = 'project' then a.record_id
         when a.record_type = 'task' then (select t.project_id from public.tasks t where t.id = a.record_id) end,
    a.department_id,
    case when auth_hooks.person_has_access(a.owner_id) then a.owner_id else public.current_person_id() end, a.severity;
end $$;

create function private.alert_task_close(p_alert_id uuid, p_task_id uuid) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_key text;
  v_task uuid[];
  v_alert uuid[];
begin
  -- Only a task the caller has just filed, in this transaction, and that nothing else is linked to.
  select t.key into v_key from public.tasks t
  where t.id = p_task_id and t.created_by = me and t.created_at = now() and t.source = 'manual' and t.source_ref is null;
  if v_key is null or not exists (
       select 1 from public.alerts x
       where x.id = p_alert_id and x.task_id is null and x.state in ('open', 'acknowledged', 'snoozed')
         and x.record_type = any (alerts.task_types())
         and private.may_act_on_alert(x.owner_id, x.rule_code, x.record_type, x.record_id)) then
    raise exception using errcode = '42501', message = 'alert task: only a task filed from this alert is linked';
  end if;

  -- Whoever reads the task reads the alert: everyone with access, also who has never signed in, by a stand-in login for
  -- the length of a block that always ends in a rollback (as promote_close, P1-T16).
  begin
    update public.people x set auth_user_id = gen_random_uuid()
    where x.auth_user_id is null and auth_hooks.person_has_access(x.id);
    v_task := threads.record_readers('task', p_task_id, null);
    v_alert := threads.record_readers('alert_row', p_alert_id, null);
    raise exception using errcode = 'P0001', message = 'alert task: undo the stand-in logins';
  exception when raise_exception then
    if sqlerrm is distinct from 'alert task: undo the stand-in logins' then
      raise;
    end if;
  end;
  if v_task is null or v_alert is null or exists (select 1 from unnest(v_task) r where r <> all (v_alert)) then
    raise exception using errcode = '42501',
      message = 'People who cannot read this alert would read the task. Give it to someone else, or file it by hand';
  end if;

  update public.tasks t set source = 'alert', source_ref = p_alert_id where t.id = p_task_id;
  update public.alerts x set task_id = p_task_id where x.id = p_alert_id;
  perform alerts.log(p_alert_id, 'task_made', 'Task ' || v_key, now(), me);
  return v_key;
end $$;

create function public.alert_make_task(p_alert_id uuid, p_title text, p_description text default null,
                                       p_assignee_id uuid default null, p_due_at timestamptz default null,
                                       p_priority public.priority default null)
  returns table (task_id uuid, created boolean)
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  o record;
  v_title text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
  v_assignee uuid;
  v_dept uuid;
  v_id uuid;
begin
  select * into o from private.alert_task_open(p_alert_id);
  if o.task_id is not null then
    return query select o.task_id, false;
    return;
  end if;
  if v_title is null or length(v_title) > 200 then
    raise exception using errcode = '22023', message = 'Give the task a title of 1 to 200 characters';
  end if;
  v_assignee := coalesce(p_assignee_id, o.owner_id);
  -- The department that does the work, not the alert's: its head may be someone who cannot open the brand.
  v_dept := coalesce((select p.department_id from public.people p where p.id = v_assignee), o.department_id);
  insert into public.tasks (title, description, brand_id, project_id, department_id, unit_id, assigned_by, assignee_id,
                            priority, status, due_at)
  select v_title, nullif(btrim(coalesce(p_description, ''), E' \t\r\n'), ''), o.brand_id,
         (select p.id from public.projects_public p where p.id = o.project_id and p.department_id = v_dept),
         v_dept, d.unit_id, public.current_person_id(), v_assignee,
         coalesce(p_priority, case when o.severity in ('critical', 'high') then 'high' else 'normal' end::public.priority),
         'assigned',
         coalesce(p_due_at, work.working_day_end(work.add_working_days(work.local_date(now()), 2, v_assignee)))
  from public.departments d where d.id = v_dept
  returning id into v_id;
  if v_id is null then
    raise exception using errcode = '22023', message = 'This alert has no department, so file its task on the New task page';
  end if;
  perform private.alert_task_close(p_alert_id, v_id);
  return query select v_id, true;
end $$;
comment on function public.alert_make_task(uuid, text, text, uuid, timestamptz, public.priority) is
  'P4-T12: a task from an alert, filed as the caller (the rules of tasks apply), linked by tasks.source alert and alerts.task_id. One per alert: a second call returns the same task, created false.';
comment on function private.alert_task_open(uuid) is
  'P4-T12: alert_make_task step 1 (definer): locks an alert the caller may act on; the task it already has, else what the new one starts with.';
comment on function private.alert_task_close(uuid, uuid) is
  'P4-T12: alert_make_task step 2 (definer): links the task the caller filed in this transaction to the alert, and writes the alert''s history.';

-- =====================================================================================================
-- F. Links
-- =====================================================================================================
-- An alert's link opens its record (docs/03 §2 Go to). An open alert gets the new one at the next run.
do $$
declare
  r record;
  v_old text;
  v_new text;
begin
  for r in select * from (values
    ('alerts.rule_handoff_not_accepted(timestamptz)', '''/tasks''::text, null::text, h.brand_id',
     '''/handoffs/'' || h.id, null::text, h.brand_id'),
    ('alerts.rule_blocker_unowned(timestamptz)', 'coalesce(''/tasks/'' || t.key, ''/tasks'')',
     'coalesce(''/tasks/'' || t.key, ''/blockers/'' || b.id)')) v (f, a, b)
  loop
    v_old := pg_catalog.pg_get_functiondef(r.f::regprocedure);
    v_new := replace(v_old, r.a, r.b);
    if v_new = v_old then
      raise exception 'P4-T12: % has changed; correct its link by hand', r.f;
    end if;
    execute v_new;
  end loop;
end $$;

-- =====================================================================================================
-- Grants: signed-in people, never anon
-- =====================================================================================================
revoke all on function alerts.task_types() from public, anon, authenticated, service_role;
revoke all on function private.may_act_on_alert(uuid, text, text, uuid), private.alert_version(public.alerts),
  private.alert_facts(uuid), private.alert_task_open(uuid), private.alert_task_close(uuid, uuid),
  public.alert_window(uuid), public.my_alerts(), public.alert_window_act(uuid, text, text, text, timestamptz, uuid),
  public.alert_handover_people(uuid), public.alert_make_task(uuid, text, text, uuid, timestamptz, public.priority)
  from public, anon;
grant execute on function private.alert_version(public.alerts), private.alert_facts(uuid), private.alert_task_open(uuid),
  private.alert_task_close(uuid, uuid), public.alert_window(uuid), public.my_alerts(),
  public.alert_window_act(uuid, text, text, text, timestamptz, uuid), public.alert_handover_people(uuid),
  public.alert_make_task(uuid, text, text, uuid, timestamptz, public.priority) to authenticated;
