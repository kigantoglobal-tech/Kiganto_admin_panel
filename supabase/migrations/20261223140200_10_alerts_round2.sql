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
-- Round 3 (QA D1 and Lows, security M-1, M-2, L-1, L-2, L-4 and Info; coordinator decisions). This file
-- is not merged yet, so it was edited in place and keeps its version:
--   Section 0  Two alerts columns from spec/spec.py: rule_owner_id (the owner the rule names, which the
--              ladder follows even after a hand-over: M-1) and snooze_seconds (the snooze time granted
--              in this episode: D1). escalation_level is checked to 0..3 (Info I-5). The helper
--              alerts.record_is_restricted (L-1).
--   Section A  The guard: the snooze cap is for the whole episode (D1); once escalated, only the top or
--              someone the ladder reached may snooze, never the owner or whoever handed it over (M-2).
--              A hand-over needs a new owner with access who can read the alert's record (L-2,
--              alerts.check_handover, a definer trigger after the guard).
--   Section B  alerts.run: "I'm on it" lapses 24 hours after acknowledged_at (a note does not reset it);
--              ladder targets, timing and owner_role from rule_owner_id (M-1); the escalation event says
--              why someone was not told (no login yet, a restricted record, cannot see it).
--   Section C  alerts_select evaluates the reached branch only above level 0 (L-4); for restricted
--              records the reached branch is left out of can_see_thread_record('alert') (L-1), so the
--              people reached see the alert row (generic text) but not its remarks. They are still told
--              (round 3b): threads.notify checks an alert notification against the alert row
--              (can_see_thread_record('alert_row'), alerts_select's branches), and alerts.tell sends an
--              escalation on a restricted record with no record and the link /inbox?alert=<id>.
--              can_see_thread_record also answers for the record types an alert may live on that are
--              not remark records (blocker, handoff, decision, access_request, department), so
--              threads.person_sees can check a hand-over's new owner (L-2).
--
-- Round 3d (security review D2 and a Low; coordinator decisions):
--   Section A  "I'm on it" holds the ladder for 24 hours per episode: acknowledged_at is the first
--              "I'm on it" of the episode and is kept by later ones (wake, then ack again, restarts
--              nothing). Once escalated, "I'm on it" follows M-2: only the top or someone the ladder
--              reached, never the owner or a hander.
--   Section B  alerts.run: a snooze is cut when the severity rises to high or critical, to what is left
--              of the 24 hours those allow for the episode.
--
-- Changed outside this task's own objects (create or replace / alter, nothing dropped):
--   threads.notification_kinds() (P1-T09): one kind added; everything else is P1-T09's text.
--   public.can_see_thread_record() (P1-T09): the 'alert' branch also asks can_see_alert_reached (not for
--     restricted records); five record types an alert lives on answer with the record's content check.
--     An 'alert_row' answer (the alert row's visibility, for notifications; round 3b).
--   threads.notify() (P1-T09): an alert notification checks 'alert_row' instead of 'alert' (round 3b);
--     everything else is P1-T09's text.
--   alerts.tell() (08, this task): redefined here, as it needs alerts.record_is_restricted (round 3b).
--   policy alerts_select on public.alerts (P1-T04): a third branch, can_see_alert_reached, above level 0.
--   public.alerts: two columns (spec), a check constraint on escalation_level.

-- =====================================================================================================
-- 0. Columns, constraint, the restricted-record helper (round 3)
-- =====================================================================================================
alter table public.alerts add column if not exists rule_owner_id uuid references public.people(id);
alter table public.alerts add column if not exists snooze_seconds int not null default 0;
comment on column public.alerts.rule_owner_id is 'The owner the rule names; escalation targets follow it even after a hand-over [filled by: sys]';
comment on column public.alerts.snooze_seconds is 'Snooze time granted in this episode, against its cap (24 hours high and critical, 7 days otherwise) [filled by: sys]';
alter table public.alerts add constraint alerts_escalation_level_check check (escalation_level between 0 and 3);

-- Records whose content is HR's or private (docs/03 §1 Visibility: person, people_private,
-- performance_reviews, leave_requests, hr_requests; and people_costs), and a remark ('thread') that lives
-- on one of them. People an escalation reached see such an alert's row, never its remarks (L-1).
create or replace function alerts.restricted_types() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{person,people_private,people_cost,people_costs,performance_review,performance_reviews,leave_request,leave_requests,hr_request,hr_requests}'::text[];
$$;
create or replace function alerts.record_is_restricted(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_record_type = any (alerts.restricted_types())
      or (p_record_type = 'thread'
          and exists (select 1 from public.threads t
                      where t.id = p_record_id and t.record_type = any (alerts.restricted_types())));
$$;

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
  v_cap int;
  v_used numeric;
  v_want numeric;
  v_left numeric;
  v_may_decide boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.state in ('resolved', 'auto_resolved') then
    raise exception using errcode = '42501', message = 'This alert is closed. If the cause comes back, the rule opens a new one.';
  end if;
  -- Who acknowledged or resolved an alert, and when, is the database's to record (round 3, P1-T04b QA
  -- D-3): the guard stamps them below from the caller and now(); a value typed by hand is refused,
  -- whatever a column grant would allow. (There is no snoozed_by: who snoozed is the snoozed event's
  -- actor, written by alerts_30_after_update.)
  if new.acknowledged_by is distinct from old.acknowledged_by or new.acknowledged_at is distinct from old.acknowledged_at
     or new.resolved_by is distinct from old.resolved_by or new.resolved_at is distinct from old.resolved_at then
    raise exception using errcode = '42501',
      message = 'Who acknowledged or resolved an alert, and when, is recorded by the database';
  end if;
  if (to_jsonb(new) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[])
     is distinct from (to_jsonb(old) - '{state,ack_note,snoozed_until,resolution_note,owner_id,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501',
      message = 'Only the state, the notes, the snooze and the owner of an alert change; its rule, record and text belong to the alert engine (docs/03 §5)';
  end if;
  -- Once escalated (level 1 or more), only the top (Founder, Business Head) or someone the ladder
  -- reached decides on a snooze or says "I'm on it", and never the current owner or anyone who handed
  -- the alert over (security M-2; round 3d, D2 (b) for "I'm on it").
  v_may_decide := coalesce(old.escalation_level, 0) < 1
    or (v_me is distinct from old.owner_id
        and not exists (select 1 from public.alert_events e
                        where e.alert_id = old.id and e.kind = 'handed_over' and e.actor_id = v_me)
        and (public.is_top()
             or public.can_see_alert_reached(old.rule_code, coalesce(old.rule_owner_id, old.owner_id),
                                             old.department_id, old.escalation_level)));
  -- Hand-over: someone who still works here (the access and record checks follow in
  -- alerts.check_handover, round 3 L-2).
  if new.owner_id is distinct from old.owner_id
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'Hand the alert to someone who still works here';
  end if;

  if new.state is distinct from old.state then
    if new.state = 'acknowledged' then
      if old.state not in ('open', 'snoozed') then
        raise exception using errcode = '22023', message = 'Only an open or snoozed alert can be acknowledged';
      end if;
      if not v_may_decide then
        raise exception using errcode = '42501',
          message = 'This alert was escalated, so the person it was escalated to (or above) says who is on it';
      end if;
      if nullif(btrim(coalesce(new.ack_note, '')), '') is null then
        raise exception using errcode = '22023', message = 'Say what you are doing about it (a note is required)';
      end if;
      -- The 24 hours of "I'm on it" are for the whole episode (round 3d, D2 (a)): acknowledged_at is
      -- the first "I'm on it" of the episode and is kept by every later one, so waking the alert and
      -- acknowledging it again does not restart the window. acknowledged_by is the latest caller.
      new.acknowledged_by := v_me;
      new.acknowledged_at := coalesce(old.acknowledged_at, now());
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

  -- A snooze ended early by hand (woken, acknowledged or resolved) gives back its unused part (D1).
  if old.state = 'snoozed' and new.state is distinct from 'snoozed' and old.snoozed_until > now() then
    new.snooze_seconds := greatest(0, coalesce(old.snooze_seconds, 0)
                                      - floor(extract(epoch from old.snoozed_until - now()))::int);
  end if;

  -- Snoozing (N10; docs/03 §5 snooze limits): low and medium up to 7 days, high and critical up to 24
  -- hours, for the whole episode (round 3, QA D1): snooze_seconds holds the time granted so far, the
  -- current snooze counted to its end. A renewal gives back what is left of the current snooze and
  -- may not end later than the rest of the cap allows; after a snooze that ran out, only the rest is
  -- left. Once escalated (level 1 or more), only the top (Founder, Business Head) or someone the ladder
  -- reached decides on a snooze, and never the current owner or anyone who handed the alert over
  -- (security M-2).
  if new.state = 'snoozed' and (new.state is distinct from old.state or new.snoozed_until is distinct from old.snoozed_until) then
    v_cap := case when old.severity in ('high', 'critical') then 86400 else 604800 end;
    if new.snoozed_until is null or new.snoozed_until <= now() then
      raise exception using errcode = '22023', message = 'Pick when the snooze ends';
    end if;
    if not v_may_decide then
      raise exception using errcode = '42501',
        message = 'This alert was escalated, so the person it was escalated to (or above) decides on a snooze';
    end if;
    v_used := greatest(0, coalesce(old.snooze_seconds, 0)
                          - case when old.state = 'snoozed' and old.snoozed_until > now()
                                 then extract(epoch from old.snoozed_until - now()) else 0 end);
    v_want := extract(epoch from new.snoozed_until - now());
    if v_used + v_want > v_cap then
      v_left := v_cap - v_used;
      raise exception using errcode = '22023',
        message = case
          when v_used = 0 and old.severity in ('high', 'critical') then 'High and critical alerts can be snoozed for up to 24 hours'
          when v_used = 0 then 'Alerts can be snoozed for up to 7 days'
          when v_left < 60 then 'This alert has used all its snooze time ('
                                || case when old.severity in ('high', 'critical') then '24 hours' else '7 days' end
                                || ' for the whole alert)'
          else case when old.severity in ('high', 'critical') then 'High and critical alerts can be snoozed for up to 24 hours in all'
                    else 'Alerts can be snoozed for up to 7 days in all' end
               || '; this one has ' || floor(v_left / 3600)::int || ' h ' || floor(mod(v_left, 3600) / 60)::int || ' min left'
        end;
    end if;
    new.snooze_seconds := ceil(v_used + v_want)::int;
  elsif new.snoozed_until is distinct from old.snoozed_until and new.state <> 'snoozed'
        and not (new.snoozed_until is null and new.state is distinct from old.state) then
    raise exception using errcode = '22023', message = 'Snooze by setting the state to snoozed';
  end if;
  return new;
end $$;
comment on function private.guard_alert_write() is
  'alerts: what people may change (P1-T04 L-5, docs/03 §5): state moves with their notes, the snooze cap per episode and who may snooze once escalated, hand-over, resolving only for manual_resolve rules; never the rule, record or text.';

-- Hand-over (round 3, security L-2 and I-7): the new owner must have access (a login and not left) and
-- be able to read the alert's record, as threads.person_sees answers for them. A definer trigger, so
-- it can ask for another person; it runs after the guard (BEFORE triggers fire in name order) and only
-- for API callers. The policy's WITH CHECK still decides whether the caller may give it to them.
create or replace function alerts.check_handover() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated'
     or new.owner_id is not distinct from old.owner_id then
    return new;
  end if;
  -- Outside the caller's reach: the policy's WITH CHECK refuses it (42501) after this trigger, and this
  -- check says nothing about that person first.
  if not public.can_see_alert_for(new.owner_id, new.rule_code) then
    return new;
  end if;
  if not auth_hooks.person_has_access(new.owner_id)
     or not exists (select 1 from public.people p where p.id = new.owner_id and p.auth_user_id is not null) then
    raise exception using errcode = '22023', message = 'Hand the alert to someone who can sign in';
  end if;
  if not threads.person_sees(new.owner_id, old.record_type, old.record_id, null) then
    raise exception using errcode = '22023',
      message = alerts.name_of(new.owner_id) || ' cannot open this alert''s record, so it cannot be handed to them';
  end if;
  return new;
end $$;
revoke all on function alerts.check_handover() from public, anon, authenticated, service_role;
create trigger alerts_25_handover before update of owner_id on public.alerts
  for each row execute function alerts.check_handover();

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
  v_rule_owner uuid;
  v_before uuid[];
  v_told_ids uuid[];
  v_why text;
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
                                   owner_id, rule_owner_id, severity, title, detail, link_path, link_query, state,
                                   first_seen_at, last_seen_at, escalation_level)
        values (v_id, r.code, h.dedupe_key, h.record_type, h.record_id, h.brand_id, h.department_id,
                h.owner_id, h.owner_id, h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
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
        -- rule_owner_id always follows the rule (M-1): the ladder works from it.
        if (a.severity, a.title, a.detail, a.link_path, a.link_query, a.brand_id, a.department_id, a.owner_id,
            a.rule_owner_id)
           is distinct from (h.severity, left(h.title, 200), left(h.detail, 500), coalesce(h.link_path, '/'),
                             alerts.link_query(h.link_query, a.id), h.brand_id, h.department_id, v_owner, h.owner_id) then
          update public.alerts
          set severity = h.severity, title = left(h.title, 200), detail = left(h.detail, 500),
              link_path = coalesce(h.link_path, '/'), link_query = alerts.link_query(h.link_query, a.id),
              brand_id = h.brand_id, department_id = h.department_id, owner_id = v_owner,
              rule_owner_id = h.owner_id, last_seen_at = p_now
          where id = a.id;
          -- The severity rose to high or critical during a snooze (round 3d): the snooze is cut to what
          -- is left of the 24 hours those allow for the whole episode; if nothing is left, step 5 below
          -- opens the alert in this run.
          if a.state = 'snoozed' and h.severity in ('high', 'critical') and a.severity not in ('high', 'critical')
             and coalesce(a.snooze_seconds, 0) > 86400 then
            update public.alerts
            set snoozed_until = a.snoozed_until - make_interval(secs => a.snooze_seconds - 86400),
                snooze_seconds = 86400
            where id = a.id;
            perform alerts.log(a.id, 'snoozed',
              'Now ' || h.severity || ': the snooze is cut to the 24 hours in all that ' || h.severity
              || ' alerts allow', p_now);
          end if;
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
    -- "I'm on it" lapses 24 hours after it was first clicked in this episode (acknowledged_at); a note
    -- does not reset the clock (round 3, QA note 1), and nor does a later "I'm on it" (round 3d, D2).
    v_ladder := alerts.ladder(r.code);
    for a in select * from public.alerts x
             where x.rule_code = r.code and x.state in ('open', 'acknowledged', 'snoozed') for update loop
      if (a.state = 'snoozed' and coalesce(a.snoozed_until, p_now) <= p_now)
         or (a.state = 'acknowledged'
             and coalesce(a.acknowledged_at, a.first_seen_at) <= p_now - interval '24 hours') then
        update public.alerts set state = 'open', snoozed_until = null where id = a.id;
        perform alerts.log(a.id, 'reopened',
          case when a.state = 'snoozed' then 'Snooze ended and it is still true.'
               else 'Still true 24 hours after "I''m on it".' end, p_now);
        select * into a from public.alerts x where x.id = a.id;
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id], 'Still open: ' || a.title);
        v_reopened := v_reopened + 1;
      end if;
      continue when a.state <> 'open';
      -- The ladder follows the owner the rule names, not one a person handed the alert to (round 3,
      -- security M-1): its targets, its calendar and owner_role. The current owner is never a target.
      v_rule_owner := coalesce(a.rule_owner_id, a.owner_id);
      v_level := coalesce(a.escalation_level, 0);
      v_people := '{}';
      for v_step in select e from jsonb_array_elements(v_ladder) e order by (e ->> 'level')::int loop
        continue when (v_step ->> 'level')::int <= coalesce(a.escalation_level, 0);
        continue when v_step ? 'owner_role'
                      and not exists (select 1 from public.people p where p.id = v_rule_owner
                                      and p.role::text = v_step ->> 'owner_role');
        -- A step whose time cannot be worked out (a missing parameter) never fires.
        continue when coalesce(alerts.step_due(v_step, a.first_seen_at, v_rule_owner) > p_now, true);
        v_level := greatest(v_level, (v_step ->> 'level')::int);
        v_people := v_people || alerts.targets(array(select jsonb_array_elements_text(v_step -> 'to')),
                                                v_rule_owner, a.department_id);
      end loop;
      if v_level > coalesce(a.escalation_level, 0) then
        -- notify() tells only those who can see the alert, as that person. The level is written first,
        -- so the people of the steps now reached can see it (public.can_see_alert_reached, round 2); the
        -- event names the people the step is for, how many of them were told, and why the others were
        -- not (round 3, QA note 2). On a restricted record they are told generically (alerts.tell, 3b).
        v_people := array(select distinct x from unnest(v_people) x where x is distinct from a.owner_id order by 1);
        update public.alerts set escalation_level = v_level, escalated_at = p_now where id = a.id;
        select * into a from public.alerts x where x.id = a.id;
        v_before := array(select n.id from public.notifications n where n.alert_id = a.id);
        v_told := alerts.tell(a, 'alert_escalated', 'escalated', v_people, 'Escalated: ' || a.title);
        v_told_ids := array(select n.recipient_id from public.notifications n
                            where n.alert_id = a.id and n.id <> all (v_before));
        select string_agg(alerts.name_of(x), ', ' order by alerts.name_of(x)) into v_names from unnest(v_people) x;
        select string_agg(alerts.name_of(x) || case
                 when p.auth_user_id is null then ' has no login yet'
                 else ' cannot see this alert' end, '; ' order by alerts.name_of(x))
          into v_why
        from unnest(v_people) x join public.people p on p.id = x
        where x <> all (v_told_ids);
        perform alerts.log(a.id, 'escalated',
          'Level ' || v_level || ', owner ' || alerts.name_of(a.owner_id) || ', for: ' || coalesce(v_names, 'nobody')
          || '; told ' || coalesce(v_told, 0) || ' of ' || coalesce(cardinality(v_people), 0)
          || coalesce(' (' || v_why || ')', ''),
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
-- (alerts.ladder) at or below the alert's escalation_level, for the owner the rule names (callers pass
-- coalesce(rule_owner_id, owner_id), round 3 M-1) and the department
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
-- The reached branch is evaluated only above level 0 (round 3, security L-4): most alerts never
-- escalate, and a level 0 row skips the definer call and the ladder work.
alter policy alerts_select on public.alerts
  using ((select public.can_see_alert_for(owner_id, rule_code))
         or (select public.can_see_record(record_type, record_id))
         or (escalation_level > 0
             and (select public.can_see_alert_reached(rule_code, coalesce(rule_owner_id, owner_id), department_id,
                                                      escalation_level))));

-- Remarks and notifications on an alert (threads.person_sees): P1-T09's text; the 'alert' branch also
-- lets in the people the alert's escalation reached, so notify() tells them, except when the alert's
-- record is restricted (round 3, security L-1: they still see the alert row through alerts_select,
-- with its generic text, but not the remarks on it, and notify() does not tell them).
-- Round 3, L-2: the record types an alert may live on that are not remark records answer with the
-- record's content check (departments: everyone reads them), so threads.person_sees can tell whether a
-- hand-over's new owner can read the record. No remark is ever on them (threads.record_types() is
-- checked when a remark is written), so this widens no remark.
-- Round 3b (coordinator, decision 1 on L-1): 'alert_row' is not a remark type (no remark can carry it):
-- it answers whether the person may see the alert row itself, by alerts_select's own three branches,
-- so that threads.notify tells about an alert everyone who can see it, the people its escalation
-- reached included, even on a restricted record (the 'alert' remark branch above stays closed to them).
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
              or (a.escalation_level > 0
                  and not alerts.record_is_restricted(a.record_type, a.record_id)
                  and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id),
                                                   a.department_id, a.escalation_level))
       from public.alerts a where a.id = p_record_id)
    when p_record_type = 'alert_row' then
      (select public.can_see_alert_for(a.owner_id, a.rule_code)
              or public.can_see_record(a.record_type, a.record_id)
              or (a.escalation_level > 0
                  and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id),
                                                   a.department_id, a.escalation_level))
       from public.alerts a where a.id = p_record_id)
    when p_record_type = any (threads.record_types()) then
      private.can_read_record_content(p_record_type, p_record_id)
    when p_record_type in ('blocker', 'handoff', 'decision', 'access_request') then
      private.can_read_record_content(p_record_type, p_record_id)
    when p_record_type = 'department' then
      exists (select 1 from public.departments d where d.id = p_record_id)
    else false
  end, false);
$$;
comment on function public.can_see_thread_record(text, uuid, text) is
  'Remarks: may the signed-in person read the remarks on this record or page (the record''s content; never widened by participation)? For ''alert_row'' (not a remark type): may they see the alert row (alerts_select), for alert notifications.';

-- threads.notify (P1-T09): P1-T09's text, except that an alert notification (p_alert_id, no thread)
-- checks the alert row's visibility ('alert_row') instead of the remark check on the alert. Thread and
-- remark notifications are unchanged.
create or replace function threads.notify(
  p_kind text, p_reason text, p_recipients uuid[], p_actor uuid, p_title text, p_body text,
  p_link_path text, p_link_query text, p_record_type text, p_record_id uuid,
  p_page_key text default null, p_thread_id uuid default null, p_alert_id uuid default null,
  p_priority public.notif_priority default null, p_group_base text default null)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_kind record;
  v_type text := p_record_type;
  v_id uuid := p_record_id;
  v_page text := p_page_key;
  v_priority public.notif_priority;
  v_group text;
  v_n int := 0;
  r uuid;
begin
  select * into v_kind from threads.notification_kinds() k where k.kind = p_kind;
  if not found then
    raise exception 'notify: unknown notification kind %', p_kind;
  end if;
  if p_reason is null or p_reason not in ('assigned', 'mentioned', 'reply', 'owner', 'watching', 'escalated',
                                          'review', 'access', 'digest') then
    raise exception 'notify: unknown reason %', p_reason;
  end if;
  v_priority := coalesce(p_priority, v_kind.priority);
  if v_priority is null then
    raise exception 'notify: % needs a priority (by severity)', p_kind;
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'notify: a title is required';
  end if;
  if p_thread_id is not null then
    select t.record_type, t.record_id, t.page_key into v_type, v_id, v_page
    from public.threads t where t.id = p_thread_id;
  elsif p_alert_id is not null then
    -- Round 3b: an alert notification goes to whoever can see the alert row (alerts_select), not to
    -- whoever can read its remarks; remark notifications (p_thread_id) keep the remark check.
    v_type := 'alert_row';
    v_id := p_alert_id;
    v_page := null;
  end if;

  for r in
    select distinct x from unnest(coalesce(p_recipients, '{}'::uuid[])) x
    where x is not null and x is distinct from p_actor
  loop
    continue when not threads.person_sees(r, v_type, v_id, v_page);
    continue when p_thread_id is not null and v_kind.can_mute and p_reason in ('reply', 'watching')
                  and exists (select 1 from public.thread_participants tp
                              where tp.thread_id = p_thread_id and tp.person_id = r and tp.muted);
    v_group := null;
    if p_group_base is not null then
      select n.group_key into v_group
      from public.notifications n
      where n.recipient_id = r and n.group_key is not null
        and left(n.group_key, length(p_group_base) + 1) = p_group_base || ':'
        and n.created_at > now() - interval '10 minutes'
      order by n.created_at desc
      limit 1;
      v_group := coalesce(v_group,
                          p_group_base || ':' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD"T"HH24MISSUS'));
    end if;
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                      record_type, record_id, thread_id, alert_id, actor_id, priority, group_key)
    values (r, p_kind, p_reason, left(btrim(p_title), 200), left(p_body, 280), coalesce(p_link_path, '/'),
            p_link_query, p_record_type, p_record_id, p_thread_id, p_alert_id, p_actor, v_priority, v_group);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Telling about an alert (08's alerts.tell): an escalation on a restricted record (alerts.record_is_restricted)
-- is told generically: the alert's own text, no record and no record link; it opens the alert itself in
-- the inbox (/inbox?alert=<id>). Round 3b, decision 1 on L-1.
create or replace function alerts.tell(p_alert public.alerts, p_kind text, p_reason text, p_people uuid[],
                                       p_title text) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select case when p_kind = 'alert_escalated' and alerts.record_is_restricted(p_alert.record_type, p_alert.record_id) then
    threads.notify(
      p_kind, p_reason, p_people, null, p_title, p_alert.detail, '/inbox', 'alert=' || p_alert.id,
      null, null, null, null, p_alert.id, null, 'alert:' || p_alert.id)
  else
    threads.notify(
      p_kind, p_reason, p_people, null, p_title, p_alert.detail, p_alert.link_path, p_alert.link_query,
      p_alert.record_type, p_alert.record_id, null, null, p_alert.id,
      case when p_kind = 'alert_raised' then alerts.priority_of(p_alert.severity) end,
      'alert:' || p_alert.id)
  end;
$$;
revoke all on function alerts.tell(public.alerts, text, text, uuid[], text) from public, anon, authenticated, service_role;

-- The round 3 machinery: the owner only, like the engine.
revoke all on function alerts.record_is_restricted(text, uuid), alerts.restricted_types()
  from public, anon, authenticated, service_role;
