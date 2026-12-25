-- P2-T01 (2 of 2): the brand health alert rule (docs/02 F7, docs/03 §5, spec A("brand_health_red")), in
-- P1-T13's engine (20261223140000_08_alerts_engine): alerts.rule_<code>(p_now) returning setof alerts.hit,
-- listed by alerts.registry_clients().
--
--   brand_health_red  brand   owner the brand's Account Manager   every 15 minutes
--
-- Schedule: the spec says "On change; daily". The 15-minute run covers both: a brand set to red is raised
-- within 15 minutes, and a slow or failing engine can never block the Account Manager's save (a trigger
-- would run it inside that save, behind the engine's lock).
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, names and dates. The reason
-- the Account Manager wrote is not in it; it is on the brand page.

create or replace function alerts.registry_clients()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- docs/02 F7: "brand_health_red alerts the Business Head and Founder", so they are told with the
    -- Account Manager when it opens. The spec's escalation names the same two, with no time: again after
    -- 1 working day while it is still open.
    ('brand_health_red', '15m', '{business_head,founder}'::text[],
     '[{"level": 3, "to": ["business_head", "founder"], "after_working_days": 1}]'::jsonb,
     'Cleared: the brand is green, or amber for less than 14 days.');
$$;
comment on function alerts.registry_clients() is
  'The client rules (P2-T01): code, run bucket, first responders besides the owner, default escalation ladder, clear note. P2-T07 adds client_issue_sla in its own registry function.';

-- brand_health_red: health red, or amber for 14 days (health_since). Internal brands count too: they are
-- tracked like clients (TODO(Q-14): default). A churned brand has no health to act on. The 14 days are in
-- the spec's condition, not in alert_rules.params (it defines none), so they are fixed here.
create or replace function alerts.rule_brand_health_red(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('brand_health_red:' || b.id)::text, 'brand'::text, b.id, b.account_manager_id,
         alerts.rule_severity('brand_health_red'),
         case b.health when 'red' then 'Brand turned red: ' else 'Brand amber for 14 days: ' end || b.name,
         initcap(b.health::text) || ' since ' || alerts.day_text(work.local_date(b.health_since))
           || '. Account Manager ' || alerts.name_of(b.account_manager_id) || '.',
         '/brands/' || b.slug, null::text, b.id, null::uuid
  from public.brands b
  where b.status <> 'churned'
    and (b.health = 'red' or (b.health = 'amber' and b.health_since <= p_now - interval '14 days'));
$$;

revoke all on function alerts.registry_clients(), alerts.rule_brand_health_red(timestamptz)
  from public, anon, authenticated, service_role;
