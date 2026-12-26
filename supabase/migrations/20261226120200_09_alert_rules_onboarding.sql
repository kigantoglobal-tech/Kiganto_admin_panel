-- P2-T05 (3 of 3): the alert rule onboarding_incomplete (docs/02 F5, docs/03 §5, spec A(...)), in P1-T13's engine,
-- listed by alerts.registry_onboarding(). No other engine function is changed.
--
--   onboarding_incomplete   a deal    owner its Account Manager        daily
--                           a brand   owner a Team Lead, one step later
--
-- True while the deal is in onboarding, an item is open, and one of these holds:
--   * it is in onboarding for more than `days` (7) days;
--   * the kickoff is planned (the due day of the kickoff item) within 2 days, or its day has passed, and something other
--     than the kickoff itself and the final review is open: those two come after it.
--
-- Owner: the deal's Account Manager. While the brand has another one, the Head of Sales: neither of the two can finish it,
-- and naming one person on both is the Head of Sales's (review M-2).
--
-- The spec escalates to "Head of Sales and the delivery Team Lead". A Team Lead cannot open deals (docs/04), so theirs is
-- an alert of its own, on the brand, which they can open: raised when the first step of the ladder is due, one for each
-- Team Lead of the SOW's departments on the brand. The ladder itself is only for an alert the Account Manager owns.
-- Text: the deal's code, the items' names and dates; never the company or an amount. The brand's link holds its id, not
-- its name (as client_issue_sla).

create or replace function alerts.registry_onboarding()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: no time given: after 1 more working day, as the other sales rules.
    ('onboarding_incomplete', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1, "owner_role": "account_manager"}]'::jsonb,
     'Cleared: every onboarding item is done or not applicable, or the deal left onboarding.');
$$;
comment on function alerts.registry_onboarding() is
  'The onboarding rule (P2-T05): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

create or replace function alerts.rule_onboarding_incomplete(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with late as (
    select o.id, o.code, o.brand_id, o.account_manager_id as deal_am, b.account_manager_id as brand_am,
           'onboarding_incomplete:' || o.id as key,
           'In onboarding since ' || alerts.at_text(o.stage_entered_at) || '.'
             || coalesce(' Kickoff ' || alerts.day_text(k.due_on) || '.', '') || ' Still open: ' || s.open || '.' as detail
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
           or (k.due_on <= work.local_date(p_now) + 2 and s.before_kickoff > 0))
  )
  select l.key, 'opportunity'::text, l.id,
         alerts.sales_owner(case when l.brand_am is null or l.brand_am = l.deal_am then array[l.deal_am] end),
         alerts.rule_severity('onboarding_incomplete'), 'Onboarding incomplete: ' || l.code,
         l.detail || case when l.brand_am <> l.deal_am then ' The deal and its brand have different Account Managers.' else '' end,
         '/sales/' || l.code, null::text, l.brand_id, null::uuid
  from late l
  union all
  select l.key || ':' || t.person_id, 'brand', l.brand_id, t.person_id, alerts.rule_severity('onboarding_incomplete'),
         'Onboarding incomplete: ' || l.code, l.detail, '/brands/' || l.brand_id, null, l.brand_id, t.department_id
  from late l
  join lateral (
    select distinct on (m.person_id) m.person_id, m.department_id
    from private.onboarding_departments(l.id) d
    join public.brand_members m on m.brand_id = l.brand_id and m.department_id = d.department_id
      and (m.role_on_brand = 'team_lead' or m.person_id = d.lead_person_id)
    where private.on_brand_now(m.from_date, m.to_date) and auth_hooks.person_has_access(m.person_id)
    order by m.person_id, d.lines desc, d.name) t on true
  -- Once raised it stays while the deal is late, also when the owner of the first alert says "I'm on it".
  where exists (select 1 from public.alerts a where a.dedupe_key = l.key || ':' || t.person_id and a.state in ('open', 'acknowledged', 'snoozed'))
     or exists (select 1 from public.alerts a
                where a.dedupe_key = l.key and a.state = 'open' and a.owner_id <> t.person_id
                  and alerts.step_due((select e from jsonb_array_elements(alerts.ladder('onboarding_incomplete')) e
                                       order by (e ->> 'level')::int limit 1),
                                      a.first_seen_at, coalesce(a.rule_owner_id, a.owner_id)) <= p_now);
$$;

revoke all on function alerts.registry_onboarding(), alerts.rule_onboarding_incomplete(timestamptz)
  from public, anon, authenticated, service_role;
