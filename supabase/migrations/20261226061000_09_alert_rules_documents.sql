-- P4-T06 (2 of 2): the alert rule joining_documents_due (docs/02 F21, spec A(...)), in P1-T13's engine:
-- alerts.rule_<code>(p_now) returning setof alerts.hit, listed by its own registry function.
--
--   joining_documents_due  person  owner HR  daily (10:00 IST and after)
--
-- A joiner is who P1-T20 says: onboarding, or welcomed and still here, on leave or notice too (people who
-- already worked here when the panel started are neither). Due on people_private.documents_due_on, two calendar days after
-- joining. No private row counts as documents not received: missing is not complete (G-10).
-- What the text says: the name and the joining date, never which document or any private detail. HR reads
-- it, and the Founder and the Business Head, who read every alert (docs/04 §3). It carries no department,
-- and the joiner and their Team Lead do not see it.

create or replace function alerts.registry_documents()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: escalation "Business Head", no time given: after 1 more working day, as the other people rules.
    ('joining_documents_due', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["business_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the joining documents were received, or the person left.');
$$;
comment on function alerts.registry_documents() is
  'joining_documents_due (P4-T06): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

create or replace function alerts.rule_joining_documents_due(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('joining_documents_due:' || p.id)::text, 'person'::text, p.id,
         coalesce(setup.holder('hr', p.id), setup.holder('business_head', p.id)),
         alerts.rule_severity('joining_documents_due'),
         'Joining documents due: ' || alerts.name_of(p.id),
         'Joined ' || alerts.day_text(p.joined_on)
           || '. The joining documents are not all received yet. Collect them, then tick it in Private details.',
         ('/people/' || p.id)::text, 'tab=joining'::text, null::uuid, null::uuid
  from public.people p
  left join public.people_private pp on pp.person_id = p.id
  where (p.employment_status = 'onboarding'
         or (p.employment_status in ('active', 'on_leave', 'notice') and p.welcome_sent_at is not null))
    and p.joined_on is not null
    and pp.documents_complete is not true
    and auth_hooks.person_has_access(p.id)
    and p_now >= (coalesce(pp.documents_due_on, p.joined_on + 2) + time '10:00') at time zone work.time_zone();
$$;

revoke all on function alerts.registry_documents(), alerts.rule_joining_documents_due(timestamptz)
  from public, anon, authenticated, service_role;
