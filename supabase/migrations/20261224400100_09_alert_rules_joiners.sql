-- P1-T21 (2 of 2): the New joiner panel's alert rules (docs/02 F27, docs/09 §8, spec A(...)), in P1-T13's
-- engine (20261223140000_08_alerts_engine), as P1-T20's 09_alert_rules_people: each rule is
-- alerts.rule_<code>(p_now) returning setof alerts.hit, listed by alerts.registry_joiners().
--
--   setup_request_pending  setup_request  owner the approver     hourly
--   joiner_setup_stale     joiner_setup   owner HR               daily (10:00 IST and after)
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, people's names, dates
-- and counts. Neither text names the private step or the request's note.

create or replace function alerts.registry_joiners()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: escalation "Business Head", no time given: after 1 more working day. When the approver is
    -- the Business Head the step names nobody else (the engine never escalates to the owner).
    ('setup_request_pending', 'hourly', '{}'::text[],
     '[{"level": 1, "to": ["business_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the request was approved or declined.'),
    -- Spec: escalation "Business Head", no time given: after 1 more working day.
    ('joiner_setup_stale', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["business_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the joiner sheet was created or cancelled.');
$$;
comment on function alerts.registry_joiners() is
  'The 2 New joiner panel rules (P1-T21): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- setup_request_pending: a pending setup request older than `working_days` (1) working days of its
-- approver. Owner: the approver. Clears when it is decided.
create or replace function alerts.rule_setup_request_pending(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('setup_request_pending:' || r.id)::text, 'setup_request'::text, r.id, r.approver_id,
         alerts.rule_severity('setup_request_pending'),
         'Setup approval waiting: ' || alerts.name_of(r.person_id),
         setup.request_label(r.kind, r.scope_id, r.role_on_brand) || ', asked ' || alerts.at_text(r.created_at)
           || '. Waiting on ' || alerts.name_of(r.approver_id) || '.',
         '/people'::text, ('setup_request=' || r.id)::text, null::uuid, p.department_id
  from public.setup_requests r
  join public.people p on p.id = r.person_id
  where r.status = 'pending'
    and p.employment_status <> 'exited'
    and auth_hooks.person_has_access(r.approver_id)
    and work.add_working_hours(r.created_at,
                               alerts.num('setup_request_pending', 'working_days', 1) * work.day_hours(),
                               r.approver_id) <= p_now;
$$;

-- joiner_setup_stale: a joiner sheet still a draft from 10:00 IST on the day `working_days` (2) working
-- days before its joining date (company working days; the joiner has no record yet). Owner: the HR
-- person who started it while they have access, else HR (setup.holder). Clears on Create or cancel.
create or replace function alerts.rule_joiner_setup_stale(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('joiner_setup_stale:' || js.id)::text, 'joiner_setup'::text, js.id, o.owner,
         alerts.rule_severity('joiner_setup_stale'),
         'Joiner sheet still a draft: ' || js.full_name,
         'Joins ' || alerts.day_text(js.joining_on) || '. Create the joiner or cancel the sheet.',
         '/people'::text, ('joiner=' || js.id)::text, null::uuid, js.department_id
  from public.joiner_setups js
  cross join lateral (
    select coalesce(case when (select p.role from public.people p where p.id = js.created_by) = 'hr'
                              and auth_hooks.person_has_access(js.created_by) then js.created_by end,
                    setup.holder('hr')) as owner) o
  where js.status = 'draft'
    and js.joining_on is not null
    and o.owner is not null
    and p_now >= (setup.working_days_before(js.joining_on, alerts.num('joiner_setup_stale', 'working_days', 2)::int)
                  + time '10:00') at time zone work.time_zone();
$$;

revoke all on function alerts.registry_joiners(), alerts.rule_setup_request_pending(timestamptz),
  alerts.rule_joiner_setup_stale(timestamptz)
  from public, anon, authenticated, service_role;
