-- P3-T08 (2 of 2): the Studio alert rule (docs/02 F13, spec A("studio_item_late")), in P1-T13's engine.
-- The rule is alerts.rule_studio_item_late(p_now), listed by alerts.registry_studio(). alerts.run,
-- alerts.targets and alerts.targets_known are not touched.
--
--   studio_item_late  studio_item  owner the item's owner  daily (09:00 IST and after)
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, people's names, dates and
-- stages. The item's title is free text its readers wrote, so it is not in the alert.

create or replace function alerts.registry_studio()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: "Studio Team Lead after 1 day; Operations Head after 3".
    ('studio_item_late', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["team_lead"], "after_hours": 24},
       {"level": 2, "to": ["operations_head"], "after_hours": 72}]'::jsonb,
     'Cleared: the item was delivered or cancelled, or its due date moved.');
$$;
comment on function alerts.registry_studio() is
  'The Studio rule (P3-T08): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- studio_item_late: from 09:00 IST on the day after due_on while the item is neither delivered nor
-- cancelled. Owner: the item's owner while they have access, else the Studio Team Lead (else the owner's
-- manager), so an item left behind by a leaver is not silent.
create or replace function alerts.rule_studio_item_late(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('studio_item_late:' || s.id)::text, 'studio_item'::text, s.id,
         case when auth_hooks.person_has_access(s.owner_id) then s.owner_id else alerts.lead_of(d.id, s.owner_id) end,
         alerts.rule_severity('studio_item_late'),
         'Studio item late: due ' || alerts.day_text(s.due_on),
         'Owner ' || alerts.name_of(s.owner_id) || ', stage ' || replace(s.stage::text, '_', ' ') || '.',
         '/studio/' || s.id, null::text, s.brand_id, d.id
  from public.studio_items s
  left join public.departments d on d.code = 'studio'
  where s.stage not in ('delivered', 'cancelled')
    and s.delivered_on is null
    and p_now >= (s.due_on + 1 + time '09:00') at time zone work.time_zone();
$$;

revoke all on function alerts.registry_studio(), alerts.rule_studio_item_late(timestamptz)
  from public, anon, authenticated, service_role;
