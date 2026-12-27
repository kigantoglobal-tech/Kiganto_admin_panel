-- P1-T20 (2 of 2): the people setup alert rules (docs/02 F27 row 10, docs/03 §5, spec A(...)), in
-- P1-T13's engine (20261223140000_08_alerts_engine): each rule is alerts.rule_<code>(p_now) returning
-- setof alerts.hit, listed by alerts.registry_people().
--
--   joiner_not_signed_in  person   owner HR                       daily (10:00 IST and after)
--   setup_incomplete      person   owner the person               daily (10:00 IST and after)
--
-- Who counts as a joiner: a person with a joiner checklist (employee_onboarding_items other than the
-- 'role' items a role change adds), which setup.apply_role makes only for a person added as onboarding
-- (06_triggers_people). Existing staff loaded as active get none, so a never-linked existing employee
-- is not a "new joiner", even after a role change.
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, people's names, dates
-- and counts. A person record is HR's content (alerts.restricted_types), so people an escalation
-- reaches see the alert row, never remarks on it.

create or replace function alerts.registry_people()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: escalation "the person's manager". The engine names targets from the owner (HR) and the
    -- alert's department, so the step is the Team Lead of the joiner's department (the alert carries
    -- it), else HR's manager, after 1 more working day.
    ('joiner_not_signed_in', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["team_lead"], "after_working_days": 1}]'::jsonb,
     'Cleared: the person signed in.'),
    -- Spec: "Their manager after 2 more working days".
    ('setup_incomplete', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["manager"], "after_working_days": 2}]'::jsonb,
     'Cleared: every required get-started step is done.');
$$;
comment on function alerts.registry_people() is
  'The 2 people setup rules (P1-T20): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- The moment a "N working days after day D" rule falls due: 10:00 IST (the spec's "Daily 10:00") on
-- the person's N-th working day after D.
create or replace function alerts.people_due(p_day date, p_days int, p_person uuid) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select (work.add_working_days(p_day, greatest(p_days, 0), p_person) + time '10:00') at time zone work.time_zone();
$$;

-- joiner_not_signed_in: `working_days` (2) working days after joined_on, an onboarding or active joiner
-- with access has never signed in. Owner: HR (setup.holder). Clears when they sign in (or leave).
create or replace function alerts.rule_joiner_not_signed_in(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('joiner_not_signed_in:' || p.id)::text, 'person'::text, p.id, setup.holder('hr', p.id),
         alerts.rule_severity('joiner_not_signed_in'),
         'New joiner not signed in: ' || alerts.name_of(p.id),
         'Joined ' || alerts.day_text(p.joined_on) || ' and has not signed in yet. Check that their Google account exists and that they have the sign-in link.',
         '/people'::text, null::text, null::uuid, p.department_id
  from public.people p
  where p.employment_status in ('onboarding', 'active')
    and p.first_sign_in_at is null
    and p.joined_on is not null
    and auth_hooks.person_has_access(p.id)
    and exists (select 1 from public.employee_onboarding_items e where e.person_id = p.id and e.category <> 'role')
    and p_now >= alerts.people_due(p.joined_on, alerts.num('joiner_not_signed_in', 'working_days', 2)::int, p.id);
$$;

-- setup_incomplete: required get-started steps still open (not done, not skipped) `working_days` (3)
-- working days after the later of the first sign-in and the last role change. Owner: the person.
-- Someone who never signed in is joiner_not_signed_in's, not this rule's.
create or replace function alerts.rule_setup_incomplete(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('setup_incomplete:' || p.id)::text, 'person'::text, p.id, p.id,
         alerts.rule_severity('setup_incomplete'),
         'Get-started steps not done: ' || alerts.name_of(p.id),
         o.n || case when o.n = 1 then ' required step is' else ' required steps are' end
           || ' still open since ' || alerts.day_text(work.local_date(greatest(p.first_sign_in_at, p.role_changed_at))) || '.',
         '/'::text, null::text, null::uuid, p.department_id
  from public.people p
  cross join lateral (
    select count(*)::int as n from public.person_setup_steps s
    where s.person_id = p.id and coalesce(s.required, true) and s.done_at is null and s.skipped_reason is null) o
  where p.employment_status <> 'exited'
    and p.first_sign_in_at is not null
    and o.n > 0
    and auth_hooks.person_has_access(p.id)
    and p_now >= alerts.people_due(work.local_date(greatest(p.first_sign_in_at, p.role_changed_at)),
                                   alerts.num('setup_incomplete', 'working_days', 3)::int, p.id);
$$;

revoke all on function alerts.registry_people(), alerts.people_due(date, int, uuid),
  alerts.rule_joiner_not_signed_in(timestamptz), alerts.rule_setup_incomplete(timestamptz)
  from public, anon, authenticated, service_role;
