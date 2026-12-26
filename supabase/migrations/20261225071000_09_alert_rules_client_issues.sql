-- P2-T07 (2 of 2): the alert rule client_issue_sla (docs/02 F14, docs/03 §5, spec A(...)), in P1-T13's engine
-- (20261223140000_08_alerts_engine), listed by alerts.registry_client_issues().
--
--   client_issue_sla  client_issue  owner the issue's owner  15m
--
-- The spec escalates to "Account Manager, then Digital Marketing Head or Operations Head". The engine could
-- name neither the brand's Account Manager nor "whichever of the two heads runs this department", so
-- Section A adds two escalation targets. Changed there (create or replace, no other rule names them):
--   alerts.targets_known()  + account_manager, delivery_head
--   alerts.targets_on_brand()  new: alerts.targets plus those two, worked out for the alert's brand
--   alerts.brand_lead()     new: who looks after the alert's brand
--   alerts.run()            10's text; its two calls of alerts.targets now pass the alert's brand, and a client
--                           issue whose cancelling was undone goes on with its alert instead of a new one
-- A later migration that re-creates alerts.run or alerts.targets_known must start from this text.
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, people's names and times. Not
-- the client, the summary, the channel or the severity. The link names the brand by id, not by slug: the
-- slug is the client's name, and the owner's line and the heads may read the alert without the brand.

-- =====================================================================================================
-- A. Two escalation targets
-- =====================================================================================================
--   account_manager  the Account Manager of the alert's brand, or who stands in: see brand_lead
--   delivery_head    the Digital Marketing Head or the Operations Head (docs/04 §1): see targets_on_brand
create or replace function alerts.targets_known() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{manager,team_lead,unit_head,account_manager,delivery_head,operations_head,digital_marketing_head,sales_head,hr,business_head,founder}'::text[];
$$;

-- The brand's Account Manager when they can open the brand and have a login; else at once the Head of Sales, the
-- Business Head or the Founder, the first who can. When nobody there has signed in yet, the holder of the role,
-- so that a late issue still has an alert.
create or replace function alerts.brand_lead(p_brand uuid) returns uuid
  language sql volatile security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select p.id
     from public.brands b
     join public.people p on p.id = b.account_manager_id or p.role in ('sales_head', 'business_head', 'founder')
     where b.id = p_brand and auth_hooks.person_has_access(p.id) and threads.person_sees(p.id, 'brand', b.id, null)
     order by p.id = b.account_manager_id desc nulls last,
              case p.role when 'sales_head' then 1 when 'business_head' then 2 else 3 end,
              (p.employment_status = 'active') desc, p.joined_on nulls last, p.id
     limit 1),
    setup.holder('sales_head'), setup.holder('business_head'), setup.holder('founder'));
$$;
comment on function alerts.brand_lead(uuid) is
  'P2-T07: who an alert on this brand goes to when its owner cannot act: the Account Manager if they can open the brand and have a login, else the Head of Sales, the Business Head or the Founder.';

-- alerts.targets_on_brand answers both. Which head runs delivery (Agency: the Digital Marketing Head; Studio,
-- AI Studio or Tech: the Operations Head) is read from the first of these that points to one of those units:
--   1. the alert's department;
--   2. the department or unit of the alert's owner (an Account Manager's is a shared function: no answer);
--   3. the brand's live contract lines (as can_see_brand_row counts them), when they all belong to one head.
-- When nothing decides, the Digital Marketing Head comes first. Only someone who can open the brand is picked,
-- so a head who cannot gives way to the other one; the Business Head is told only when neither can, and the
-- Founder when there is no Business Head either. The alert's owner is told already: the next in line is.
-- alerts.targets is not changed and does not know the two targets, so public.can_see_alert_reached lets nobody
-- in through them: whoever they reach reads the alert because they can open the issue. An alert with no brand
-- has neither.
create or replace function alerts.targets_on_brand(p_targets text[], p_owner uuid, p_department uuid, p_brand uuid)
  returns uuid[]
  language sql volatile security definer set search_path = public, pg_temp as $$
  with points as (   -- what points to a unit, nearest first
    select 1 as n, u.code
    from public.departments d join public.business_units u on u.id = d.unit_id
    where d.id = p_department
    union all
    select 2, u.code
    from public.people o
    left join public.departments d on d.id = o.department_id
    join public.business_units u on u.id = coalesce(d.unit_id, o.unit_id)
    where o.id = p_owner
    union all
    select 3, u.code
    from public.contracts c
    join public.contract_services cs on cs.contract_id = c.id
    join public.services s on s.id = cs.service_id
    join public.business_units u on u.id = s.unit_id
    where c.brand_id = p_brand and c.status in ('draft', 'active', 'paused')
      and (cs.end_on is null or cs.end_on >= (select private.today()))
  ), unit as (
    select not bool_or(t.code = 'agency') as operations
    from points t
    where t.code in ('agency', 'studio', 'ai_studio', 'tech')
    group by t.n order by t.n limit 1
  ), heads as materialized (
    select p.id, rank() over (order by case p.role
                                when 'digital_marketing_head' then case when unit.operations then 2 else 1 end
                                when 'operations_head' then case when unit.operations then 1 else 2 end
                                when 'business_head' then 3 else 4 end) as place
    from public.people p left join unit on true
    where p.role in ('digital_marketing_head', 'operations_head', 'business_head', 'founder')
      and p_brand is not null and 'delivery_head' = any (p_targets) and p.id is distinct from p_owner
      and auth_hooks.person_has_access(p.id) and threads.person_sees(p.id, 'brand', p_brand, null)
  )
  select coalesce(array_agg(distinct x.person order by x.person), '{}')
  from (select unnest(alerts.targets(p_targets, p_owner, p_department)) as person
        union all
        select alerts.brand_lead(b.id) from public.brands b
        where b.id = p_brand and 'account_manager' = any (p_targets)
        union all
        select h.id from heads h where h.place = 1) x
  where x.person is not null and x.person is distinct from p_owner and auth_hooks.person_has_access(x.person);
$$;
comment on function alerts.targets_on_brand(text[], uuid, uuid, uuid) is
  'P2-T07: alerts.targets, plus the targets account_manager and delivery_head, who depend on the alert''s brand: the Digital Marketing Head or the Operations Head, by the alert''s department, the owner''s, then the brand''s live contract lines; one who cannot open the brand gives way to the other, then to the Business Head.';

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
  v_back boolean;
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
      v_back := false;
      if not found and r.code = 'client_issue_sla' then
        -- Late since this due time and cleared meanwhile: the issue was cancelled and that was undone. The same
        -- alert goes on, with its level and its time. A new response time has a later due_at, so a new alert.
        update public.alerts x set state = 'open', resolved_at = null, resolved_by = null, resolution_note = null
        where x.id = (select y.id from public.alerts y join public.client_issues i on i.id = h.record_id
                      where y.dedupe_key = h.dedupe_key and y.state = 'auto_resolved' and y.first_seen_at >= i.due_at
                      order by y.first_seen_at desc limit 1)
        returning * into a;
        v_back := found;
      end if;
      if a.id is null then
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
        perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id] || alerts.targets_on_brand(r.first_also, a.owner_id, a.department_id, a.brand_id), a.title);
        v_raised := v_raised + 1;
      else
        -- The owner the rule names, unless a person handed this alert to someone (that stays).
        v_owner := case when exists (select 1 from public.alert_events e where e.alert_id = a.id and e.kind = 'handed_over')
                        then a.owner_id else h.owner_id end;
        if v_back then
          perform alerts.log(a.id, 'reopened', 'The issue is open again with the same due time.', p_now);
          if v_owner = a.owner_id then
            perform alerts.tell(a, 'alert_raised', 'owner', array[a.owner_id], 'Still open: ' || a.title);
          end if;
          v_reopened := v_reopened + 1;
        end if;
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
        v_people := v_people || alerts.targets_on_brand(array(select jsonb_array_elements_text(v_step -> 'to')),
                                                         v_rule_owner, a.department_id, a.brand_id);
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
-- B. client_issue_sla
-- =====================================================================================================
create or replace function alerts.registry_client_issues()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: no times given. The promise to the client is already broken, so sooner than the other rules:
    -- the Account Manager after half a working day, the delivery head after one.
    ('client_issue_sla', '15m', '{}'::text[],
     '[{"level": 1, "to": ["account_manager"], "after_working_days": 0.5},
       {"level": 2, "to": ["delivery_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the client was answered, or the issue was cancelled or given more time.');
$$;
comment on function alerts.registry_client_issues() is
  'The client issue rule (P2-T07): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- client_issue_sla: an open issue nobody has answered at its due_at. Owner: who answers it while they can open
-- the brand, else alerts.brand_lead: the brand's Account Manager, the Head of Sales, the Business Head or the
-- Founder, so an issue is never late without an alert. An issue reopened after an answer is due again from
-- that moment, so it can raise again.
create or replace function alerts.rule_client_issue_sla(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('client_issue_sla:' || i.id)::text, 'client_issue'::text, i.id, o.owner,
         alerts.rule_severity('client_issue_sla'),
         'Client issue not answered in time'::text,
         case when i.reopened_at is null then 'Raised ' else 'Reopened ' end || alerts.at_text(coalesce(i.reopened_at, i.raised_on)) || ', answer due ' || alerts.at_text(i.due_at)
           || '. Waiting on ' || alerts.name_of(o.owner) || '.',
         '/brands/' || i.brand_id, ('issue=' || i.id)::text, i.brand_id, i.department_id
  from public.client_issues i
  join public.brands b on b.id = i.brand_id
  cross join lateral (
    select case when auth_hooks.person_has_access(i.owner_id)
                     and threads.person_sees(i.owner_id, 'brand', i.brand_id, null) then i.owner_id
                else alerts.brand_lead(b.id) end as owner) o
  where i.status = 'open' and i.responded_at is null and i.due_at <= p_now;
$$;

revoke all on function alerts.targets_known(), alerts.brand_lead(uuid),
  alerts.targets_on_brand(text[], uuid, uuid, uuid), alerts.run(text, timestamptz, text),
  alerts.registry_client_issues(), alerts.rule_client_issue_sla(timestamptz)
  from public, anon, authenticated, service_role;
