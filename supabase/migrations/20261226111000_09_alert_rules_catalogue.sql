-- P2-T04 (2 of 2): the alert rule deliverables_behind (docs/02 F6, docs/03 §5, spec A(...)), in P1-T13's engine,
-- listed by alerts.registry_catalogue(). alerts.run, alerts.targets and alerts.targets_known are not touched.
--
--   deliverables_behind  monthly_deliverable  owner the Team Lead of the department that delivers  daily
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, the service's catalogue name,
-- numbers and the month. Not the client and not the line's own text. The link names the brand by id.

create function alerts.registry_catalogue()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: "Account Manager, then Digital Marketing Head or Operations Head", no times given. The head is the
    -- one who runs that department and can open the brand (P2-T07's targets).
    ('deliverables_behind', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["account_manager"], "after_working_days": 1},
       {"level": 2, "to": ["delivery_head"], "after_working_days": 3}]'::jsonb,
     'Cleared: delivery caught up, the month ended, or the SOW is no longer in force.');
$$;
comment on function alerts.registry_catalogue() is
  'The SOW deliverables rule (P2-T04): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- From the 16th at 10:00 to the end of the month, one episode per line and month. Owner: the lead of the line's
-- department while they can open the brand, else alerts.brand_lead (the Account Manager, then the Head of Sales,
-- the Business Head or the Founder).
create function alerts.rule_deliverables_behind(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('deliverables_behind:' || x.id)::text, 'monthly_deliverable'::text, x.id,
         case when auth_hooks.person_has_access(d.lead_person_id)
                   and threads.person_sees(d.lead_person_id, 'brand', x.brand_id, null) then d.lead_person_id
              else alerts.brand_lead(x.brand_id) end,
         alerts.rule_severity('deliverables_behind'),
         'Deliverables behind: ' || sv.name,
         trim_scale(x.total_qty) || ' delivered of ' || trim_scale(x.planned_qty) || ' planned for '
           || to_char(x.month, 'FMMonth') || '. About ' || trim_scale(round(x.expected_qty, 1)) || ' were due by now.',
         '/brands/' || x.brand_id, ('line=' || x.sow_item_id)::text, x.brand_id, d.id
  from deliverables.standing(work.local_date(p_now), deliverables.month_of(work.local_date(p_now))) x
  join public.sow_items i on i.id = x.sow_item_id
  join public.services sv on sv.id = i.service_id
  left join public.departments d on d.id = coalesce(i.owner_department_id, sv.department_id)
  where x.behind and p_now >= (x.month + 15 + time '10:00') at time zone work.time_zone();
$$;

revoke all on function alerts.registry_catalogue(), alerts.rule_deliverables_behind(timestamptz)
  from public, anon, authenticated, service_role;
