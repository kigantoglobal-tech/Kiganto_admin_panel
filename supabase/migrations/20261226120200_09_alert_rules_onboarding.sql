-- P2-T05 (3 of 3): the alert rule onboarding_incomplete (docs/02 F5, docs/03 §5, spec A(...)), in P1-T13's engine,
-- listed by alerts.registry_onboarding(). No other engine function is changed.
--
--   onboarding_incomplete   a deal   owner its Account Manager   daily
--
-- True while the deal is in onboarding, an item is open, and one of these holds:
--   * it is in onboarding for more than `days` (7) days;
--   * the kickoff is planned (the due day of the kickoff item) within 2 days, or its day has passed, and something other
--     than the kickoff itself and the final review is open: those two come after it.
--
-- "The delivery Team Lead" (escalation) is the lead of the department with the most lines in the signed SOW: an alert
-- has one department. Text: the deal's code, the items' names and dates; never the company or an amount.

create or replace function alerts.registry_onboarding()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: no time given: after 1 more working day, as the other sales rules.
    ('onboarding_incomplete', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["sales_head", "team_lead"], "after_working_days": 1}]'::jsonb,
     'Cleared: every onboarding item is done or not applicable, or the deal left onboarding.');
$$;
comment on function alerts.registry_onboarding() is
  'The onboarding rule (P2-T05): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

create or replace function alerts.rule_onboarding_incomplete(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('onboarding_incomplete:' || o.id)::text, 'opportunity'::text, o.id,
         alerts.sales_owner(array[o.account_manager_id, b.account_manager_id]),
         alerts.rule_severity('onboarding_incomplete'), 'Onboarding incomplete: ' || o.code,
         'In onboarding since ' || alerts.at_text(o.stage_entered_at) || '.'
           || coalesce(' Kickoff ' || alerts.day_text(k.due_on) || '.', '') || ' Still open: ' || s.open || '.',
         '/sales/' || o.code, null::text, o.brand_id,
         (select d.department_id from private.onboarding_departments(o.id) d
          where auth_hooks.person_has_access(d.lead_person_id) order by d.lines desc, d.name limit 1)
  from public.opportunities o
  left join public.brands b on b.id = o.brand_id
  left join public.onboarding_items k on k.opportunity_id = o.id and k.item_code = 'kickoff' and k.status = 'pending'
  cross join lateral (
    -- A deal in onboarding from before the checklist existed, that could not get one, has nothing done.
    select case when count(x.id) = 0 then 'the whole checklist'
                else string_agg(x.name, ', ' order by x.place) filter (where x.status = 'pending') end as open,
           count(*) filter (where x.status = 'pending' and x.code not in ('kickoff', 'final_review')) as before_kickoff
    from private.onboarding_state(o.id) x) s
  where o.stage = 'onboarding' and s.open is not null
    and (o.stage_entered_at < p_now - make_interval(days => alerts.num('onboarding_incomplete', 'days', 7)::int)
         or (k.due_on <= work.local_date(p_now) + 2 and s.before_kickoff > 0));
$$;

revoke all on function alerts.registry_onboarding(), alerts.rule_onboarding_incomplete(timestamptz)
  from public, anon, authenticated, service_role;
