-- P1-T13 round 2 (coordinator decisions 1 to 3 on the build report). Sorts after 08 and 09, which are
-- committed (3da273e); nothing there is edited, and nothing is dropped here.
--
--   Section A  Manual resolve (decision 1; docs/03 §5 lifecycle "open --> resolved: manual resolve (only
--              for rules marked manual_resolve)", which outranks BUILD_PLAN). A person resolves an alert
--              only when its rule is manual_resolve; every other alert clears itself when the cause is
--              gone. private.guard_alert_write() is 08's text with that one check added.
--   Section B  The owner is told when a high or critical alert clears itself (decision 2; docs/03 §5
--              "The owner is told only if the alert was high or critical"): notification kind
--              alert_auto_resolved (spec/spec.py NOTIFS, spec/notification_kinds.json), added to
--              threads.notification_kinds() (P1-T09's copy, pinned by threads/01_shape), the helper
--              alerts.tell_cleared(), and alerts.run(), which is 08's text with two calls to it (a rule
--              that clears, and a rule switched off).
--   Section C  An escalation reaches the person it names (decision 3). Someone named by a step of the
--              alert's ladder that the alert has reached (escalation_level) may see that alert, even
--              outside the owner's line (the Operations Head for blocker_unowned, handoff_not_accepted
--              and capacity_overload). public.can_see_alert_reached() decides from the alert row's own
--              columns; alerts_select (P1-T04) gains it as a third branch, and can_see_thread_record's
--              'alert' branch (P1-T09), which threads.notify uses, gains it too. Alert text is generic
--              (09's header), so this shows nothing the person could not otherwise read. Seeing is all
--              it grants: acting on the alert (alerts_update, alert_act) stays with the owner's line.
--
-- Changed outside this task's own objects (create or replace / alter, nothing dropped):
--   threads.notification_kinds() (P1-T09): one kind added; everything else is P1-T09's text.
--   public.can_see_thread_record() (P1-T09): the 'alert' branch also asks can_see_alert_reached.
--   policy alerts_select on public.alerts (P1-T04): a third branch, can_see_alert_reached.

-- =====================================================================================================
-- A. Manual resolve
-- =====================================================================================================
-- Who and what are as in 08 Section E. Resolving: only an alert of a rule marked manual_resolve
-- (alert_rules.manual_resolve; the Founder or the Business Head sets it). Such a rule never clears its
-- alerts by itself, so a person closes the episode; if the cause is still there at the next run, a new
-- alert opens. alert_rules is read by every signed-in user, so this invoker guard can read the flag.
create or replace function private.guard_alert_write() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_cap interval;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.state in ('resolved', 'auto_resolved') then
    raise exception using errcode = '42501', message = 'This alert is closed. If the cause comes back, the rule opens a new one.';
  end if;
  if (to_jsonb(new) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[])
     is distinct from (to_jsonb(old) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501',
      message = 'Only the state, the notes, the snooze and the owner of an alert change; its rule, record and text belong to the alert engine (docs/03 §5)';
  end if;
  if new.owner_id is distinct from old.owner_id
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'Hand the alert to someone who still works here';
  end if;

  if new.state is distinct from old.state then
    if new.state = 'acknowledged' then
      if old.state not in ('open', 'snoozed') then
        raise exception using errcode = '22023', message = 'Only an open or snoozed alert can be acknowledged';
      end if;
      if nullif(btrim(coalesce(new.ack_note, '')), '') is null then
        raise exception using errcode = '22023', message = 'Say what you are doing about it (a note is required)';
      end if;
      new.acknowledged_by := v_me;
      new.acknowledged_at := now();
      new.snoozed_until := null;
    elsif new.state = 'snoozed' then
      if old.state not in ('open', 'acknowledged') then
        raise exception using errcode = '22023', message = 'Only an open or acknowledged alert can be snoozed';
      end if;
    elsif new.state = 'open' then
      if old.state not in ('snoozed', 'acknowledged') then
        raise exception using errcode = '22023', message = 'This alert is already open';
      end if;
      new.snoozed_until := null;
    elsif new.state = 'resolved' then
      if not coalesce((select r.manual_resolve from public.alert_rules r where r.code = old.rule_code), false) then
        raise exception using errcode = '42501',
          message = 'This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand';
      end if;
      if nullif(btrim(coalesce(new.resolution_note, '')), '') is null then
        raise exception using errcode = '22023', message = 'Say how it was fixed (a note is required)';
      end if;
      new.resolved_by := v_me;
      new.resolved_at := now();
      new.snoozed_until := null;
    else
      raise exception using errcode = '42501', message = 'Only the alert engine clears an alert by itself';
    end if;
  else
    if new.resolution_note is distinct from old.resolution_note then
      raise exception using errcode = '22023', message = 'A resolution note goes with resolving the alert';
    end if;
  end if;

  -- Snoozing (N10; docs/03 §5 snooze limits): low and medium up to 7 days, high and critical up to 24
  -- hours. Once escalated (level 1 or more) the owner cannot snooze it; the person it was escalated to,
  -- or someone above, can.
  if new.state = 'snoozed' and (new.state is distinct from old.state or new.snoozed_until is distinct from old.snoozed_until) then
    v_cap := case when old.severity in ('high', 'critical') then interval '24 hours' else interval '7 days' end;
    if new.snoozed_until is null or new.snoozed_until <= now() then
      raise exception using errcode = '22023', message = 'Pick when the snooze ends';
    end if;
    if new.snoozed_until > now() + v_cap then
      raise exception using errcode = '22023',
        message = case when old.severity in ('high', 'critical')
                       then 'High and critical alerts can be snoozed for up to 24 hours'
                       else 'Alerts can be snoozed for up to 7 days' end;
    end if;
    if coalesce(old.escalation_level, 0) >= 1 and v_me = old.owner_id and not public.is_top() then
      raise exception using errcode = '42501',
        message = 'This alert was escalated, so the person it was escalated to (or above) decides on a snooze';
    end if;
  elsif new.snoozed_until is distinct from old.snoozed_until and new.state <> 'snoozed'
        and not (new.snoozed_until is null and new.state is distinct from old.state) then
    raise exception using errcode = '22023', message = 'Snooze by setting the state to snoozed';
  end if;
  return new;
end $$;
comment on function private.guard_alert_write() is
  'alerts: what people may change (P1-T04 L-5, docs/03 §5): state moves with their notes, the snooze cap, hand-over, resolving only for manual_resolve rules; never the rule, record or text.';

-- =====================================================================================================
-- B. Telling the owner that a high or critical alert cleared itself
-- =====================================================================================================
-- Notification kinds: P1-T09's copy of spec/notification_kinds.json, now 29 kinds with
-- alert_auto_resolved (normal priority; the person may mute it). Pinned by
-- supabase/tests/threads/01_shape.test.sql.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('remark_assigned', 'high'::public.notif_priority, false), ('remark_escalation', 'critical', false),
    ('remark_reply', 'normal', true), ('remark_mention', 'high', false), ('remark_done_check', 'high', false),
    ('remark_resolved', 'low', true), ('remark_reopened', 'high', false), ('remark_overdue', 'high', false),
    ('alert_raised', null, false), ('alert_escalated', 'high', false), ('alert_auto_resolved', 'normal', true),
    ('task_assigned', 'normal', true),
    ('task_due_soon', 'normal', true), ('task_submitted', 'normal', true), ('task_returned', 'high', false),
    ('task_approved', 'low', true), ('access_requested', 'normal', true), ('access_decided', 'normal', true),
    ('meeting_invite', 'normal', true), ('meeting_conflict', 'high', false), ('call_claim_needed', 'high', false),
    ('daily_update_reminder', 'low', true), ('decision_needed', 'high', false), ('welcome', 'normal', false),
    ('new_joiner', 'normal', true), ('role_changed', 'high', false), ('setup_request', 'high', false),
    ('sheet_ready', 'normal', true), ('digest', 'low', true);
$$;

-- The owner of a high or critical alert that cleared itself is told so, with the rule's "Cleared: ..."
-- note (docs/03 §5 Auto-resolve). Low and medium alerts clear quietly. threads.notify drops the owner
-- if they cannot see the alert (it does not depend on the state).
create or replace function alerts.tell_cleared(p_alert public.alerts, p_note text) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select case when p_alert.severity in ('high', 'critical') then
    threads.notify(
      'alert_auto_resolved', 'owner', array[p_alert.owner_id], null, 'Cleared: ' || p_alert.title, p_note,
      p_alert.link_path, p_alert.link_query, p_alert.record_type, p_alert.record_id, null, null, p_alert.id,
      null, 'alert:' || p_alert.id)
  else 0 end;
$$;
revoke all on function alerts.tell_cleared(public.alerts, text) from public, anon, authenticated, service_role;

-- The engine: 08's text; steps 4 (clear) and the switched-off rule now call alerts.tell_cleared.
create or replace function alerts.run(p_schedule text default 'all', p_now timestamptz default now(),
                                      p_rule text default null)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_rule public.alert_rules;
  v_hits alerts.hit[];
  h alerts.hit;
  a public.alerts;
  v_keys text[];
  v_id uuid;
  v_owner uuid;
  v_ladder jsonb;
  v_step jsonb;
  v_level int;
  v_people uuid[];
  v_names text;
  v_told int;
  v_raised int := 0;
  v_touched int := 0;
  v_changed int := 0;
  v_cleared int := 0;
  v_reopened int := 0;
  v_escalated int := 0;
  v_rules int := 0;
begin
  if p_schedule is null or p_schedule not in ('15m', 'hourly', 'daily', 'all') then
    raise exception using errcode = '22023', message = 'alerts.run: schedule is 15m, hourly, daily or all';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('alerts.run'));

  for r in
    select x.code, x.first_also, x.cleared from alerts.rules() x
    where (p_schedule = 'all' or x.bucket = p_schedule) and (p_rule is null or x.code = p_rule)
    order by x.code
  loop
    select * into v_rule from public.alert_rules ar where ar.code = r.code;
    continue when not found;   -- not seeded: nothing to run
    v_rules := v_rules + 1;

    -- A switched-off rule clears what it raised.
    if not coalesce(v_rule.enabled, true) then
      for a in select * from public.alerts x
               where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed') for update loop
        update public.alerts set state = 'auto_resolved', resolved_at = p_now, resolved_by = null,
                                 snoozed_until = null, resolution_note = 'Cleared: the rule was switched off.'
        where id = a.id;
        perform alerts.log(a.id, 'auto_resolved', 'Cleared: the rule was switched off.', p_now);
        perform alerts.tell_cleared(a, 'Cleared: the rule was switched off.');
        v_cleared := v_cleared + 1;
      end loop;
      continue;
    end if;

    execute format('select coalesce(array_agg(h), ''{}'') from alerts.%I($1) h', 'rule_' || r.code)
      into v_hits using p_now;

    -- 1 to 3: open, touch, update.
    v_keys := '{}';
    foreach h in array v_hits loop
      continue when h.dedupe_key is null or h.owner_id is null or h.dedupe_key = any (v_keys);
      v_keys := v_keys || h.dedupe_key;
      select * into a from public.alerts x
      where x.dedupe_key = h.dedupe_key and x.state in ('open', 'acknowledged', 'snoozed') for update;
      if not found then
        v_id := gen_random_uuid();
        insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, brand_id, department_id,
                                   owner_id, severity, title, detail, link_path, link_query, state,
                                   first_seen_at, last_seen_at, escalation_level)
        values (v_id, r.code, h.dedupe_key, h.record_type, h.record_id, h.brand_id, h.department_id,
                h.owner_id, h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
                alerts.link_query(h.link_query, v_id), 'open', p_now, p_now, 0)
        on conflict (dedupe_key) where state in ('open', 'acknowledged', 'snoozed') do nothing;
        continue when not found;
        select * into a from public.alerts x where x.id = v_id;
        perform alerts.log(a.id, 'raised', null, p_now);
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id] || alerts.targets(r.first_also, a.owner_id, a.department_id), a.title);
        v_raised := v_raised + 1;
      else
        -- The owner the rule names, unless a person handed this alert to someone (that stays).
        v_owner := case when exists (select 1 from public.alert_events e where e.alert_id = a.id and e.kind = 'handed_over')
                        then a.owner_id else h.owner_id end;
        if (a.severity, a.title, a.detail, a.link_path, a.link_query, a.brand_id, a.department_id, a.owner_id)
           is distinct from (h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
                             alerts.link_query(h.link_query, a.id), h.brand_id, h.department_id, v_owner) then
          update public.alerts
          set severity = h.severity, title = left(h.title, 200), detail = left(h.detail, 500),
              link_path = coalesce(h.link_path, '/'), link_query = alerts.link_query(h.link_query, a.id),
              brand_id = h.brand_id, department_id = h.department_id, owner_id = v_owner, last_seen_at = p_now
          where id = a.id;
          if v_owner is distinct from a.owner_id then
            perform alerts.log(a.id, 'owner_changed', 'Now with ' || alerts.name_of(v_owner), p_now);
            select * into a from public.alerts x where x.id = a.id;
            perform alerts.tell(a, 'alert_raised', 'owner', array[v_owner], a.title);
          end if;
          v_changed := v_changed + 1;
        else
          -- Still true, nothing else changed: last_seen_at only, which writes no audit row (Section A).
          update public.alerts set last_seen_at = p_now where id = a.id;
          v_touched := v_touched + 1;
        end if;
      end if;
    end loop;

    -- 4: clear what is no longer true (not for rules a person must resolve).
    if not coalesce(v_rule.manual_resolve, false) then
      for a in select * from public.alerts x
               where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed')
                 and x.dedupe_key <> all (v_keys) for update loop
        update public.alerts set state = 'auto_resolved', resolved_at = p_now, resolved_by = null,
                                 snoozed_until = null, resolution_note = r.cleared
        where id = a.id;
        perform alerts.log(a.id, 'auto_resolved', r.cleared, p_now);
        perform alerts.tell_cleared(a, r.cleared);
        v_cleared := v_cleared + 1;
      end loop;
    end if;

    -- 5 and 6: wake snoozed and acknowledged alerts that are still true; escalate open ones.
    v_ladder := alerts.ladder(r.code);
    for a in select * from public.alerts x
             where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed') for update loop
      if (a.state = 'snoozed' and coalesce(a.snoozed_until, p_now) <= p_now)
         or (a.state = 'acknowledged'
             and greatest(coalesce(a.acknowledged_at, a.first_seen_at), a.updated_at) <= p_now - interval '24 hours') then
        update public.alerts set state = 'open', snoozed_until = null where id = a.id;
        perform alerts.log(a.id, 'reopened',
          case when a.state = 'snoozed' then 'Snooze ended and it is still true.'
               else 'Still true 24 hours after "I''m on it".' end, p_now);
        select * into a from public.alerts x where x.id = a.id;
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id], 'Still open: ' || a.title);
        v_reopened := v_reopened + 1;
      end if;
      continue when a.state <> 'open';
      v_level := coalesce(a.escalation_level, 0);
      v_people := '{}';
      for v_step in select e from jsonb_array_elements(v_ladder) e order by (e ->> 'level')::int loop
        continue when (v_step ->> 'level')::int <= coalesce(a.escalation_level, 0);
        continue when v_step ? 'owner_role'
                      and not exists (select 1 from public.people p where p.id = a.owner_id
                                      and p.role::text = v_step ->> 'owner_role');
        -- A step whose time cannot be worked out (a missing parameter) never fires.
        continue when coalesce(alerts.step_due(v_step, a.first_seen_at, a.owner_id) > p_now, true);
        v_level := greatest(v_level, (v_step ->> 'level')::int);
        v_people := v_people || alerts.targets(array(select jsonb_array_elements_text(v_step -> 'to')),
                                                a.owner_id, a.department_id);
      end loop;
      if v_level > coalesce(a.escalation_level, 0) then
        -- notify() tells only those who can see the alert, as that person. The level is written first,
        -- so the people of the steps now reached can see it (public.can_see_alert_reached, round 2); the
        -- event names the people the step is for and how many of them were told.
        v_people := array(select distinct x from unnest(v_people) x order by 1);
        update public.alerts set escalation_level = v_level, escalated_at = p_now where id = a.id;
        select * into a from public.alerts x where x.id = a.id;
        v_told := alerts.tell(a, 'alert_escalated', 'escalated', v_people, 'Escalated: ' || a.title);
        select string_agg(alerts.name_of(x), ', ' order by alerts.name_of(x)) into v_names from unnest(v_people) x;
        perform alerts.log(a.id, 'escalated',
          'Level ' || v_level || ', owner ' || alerts.name_of(a.owner_id) || ', for: ' || coalesce(v_names, 'nobody')
          || '; told ' || coalesce(v_told, 0) || ' of ' || coalesce(cardinality(v_people), 0)
          || case when coalesce(v_told, 0) < coalesce(cardinality(v_people), 0) then ' (the others cannot see this alert)' else '' end,
          p_now);
        v_escalated := v_escalated + 1;
      end if;
    end loop;
  end loop;

  return jsonb_build_object('rules', v_rules, 'raised', v_raised, 'touched', v_touched, 'changed', v_changed,
                            'cleared', v_cleared, 'reopened', v_reopened, 'escalated', v_escalated);
end $$;

-- =====================================================================================================
-- C. People an escalation reached may see the alert
-- =====================================================================================================
-- True when the signed-in person is among the people named by a step of the rule's ladder in force
-- (alerts.ladder) at or below the alert's escalation_level, for its current owner and department
-- (alerts.targets: people with access, never the owner), counting a step with an owner_role only when
-- the owner holds that role, as alerts.run does. It decides from the alert row's own columns, never by
-- looking the alert up (QA D1), and is false for an alert that has not escalated. The ladder and targets
-- are worked out again on each read, so a new Operations Head sees what the post was sent.
create or replace function public.can_see_alert_reached(p_rule_code text, p_owner_id uuid,
                                                        p_department_id uuid, p_level int)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_level, 0) > 0 and public.current_person_id() is not null and coalesce((
    select bool_or(public.current_person_id() = any (
             alerts.targets(array(select jsonb_array_elements_text(s -> 'to')), p_owner_id, p_department_id)))
    from jsonb_array_elements(alerts.ladder(p_rule_code)) s
    where (s ->> 'level')::int <= p_level
      and (not (s ? 'owner_role')
           or exists (select 1 from public.people p where p.id = p_owner_id and p.role::text = s ->> 'owner_role'))),
    false);
$$;
comment on function public.can_see_alert_reached(text, uuid, uuid, int) is
  'Alerts: is the signed-in person named by an escalation step this alert has reached (decision 3, P1-T13 round 2)?';
revoke all on function public.can_see_alert_reached(text, uuid, uuid, int) from public, anon;
grant execute on function public.can_see_alert_reached(text, uuid, uuid, int) to authenticated;

-- alerts_select: P1-T04's two branches and the people the alert's escalation reached. alerts_update is
-- unchanged (acting stays with the owner's line); alert_events_select follows alerts_select.
alter policy alerts_select on public.alerts
  using ((select public.can_see_alert_for(owner_id, rule_code))
         or (select public.can_see_record(record_type, record_id))
         or (select public.can_see_alert_reached(rule_code, owner_id, department_id, escalation_level)));

-- Remarks and notifications on an alert (threads.person_sees): P1-T09's text; the 'alert' branch also
-- lets in the people the alert's escalation reached, so notify() tells them.
create or replace function public.can_see_thread_record(p_record_type text, p_record_id uuid, p_page_key text)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case
    when public.current_person_id() is null then false
    when p_record_type = 'page' then p_record_id is null and public.can_see_page(p_page_key)
    when p_record_id is null then false
    when p_record_type = 'kpi' then
      public.can_see_kpi_scope(threads.kpi_scope_type(p_record_id), p_record_id)
    when p_record_type = 'alert' then
      (select public.can_see_alert_for(a.owner_id, a.rule_code)
              or public.can_see_alert_reached(a.rule_code, a.owner_id, a.department_id, a.escalation_level)
       from public.alerts a where a.id = p_record_id)
    when p_record_type = any (threads.record_types()) then
      private.can_read_record_content(p_record_type, p_record_id)
    else false
  end, false);
$$;
comment on function public.can_see_thread_record(text, uuid, text) is
  'Remarks: may the signed-in person read the remarks on this record or page (the record''s content; never widened by participation)?';
