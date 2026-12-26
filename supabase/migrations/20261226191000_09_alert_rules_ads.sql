-- P3-T04 (2 of 2): the ads alert rules (docs/02 F12, docs/03 §5, spec A(...) "Performance ads"), in P1-T13's engine,
-- listed by alerts.registry_ads(). alerts.run, alerts.targets and alerts.targets_known are not touched.
--
--   ad_spend_cap             ad_account              hourly, and when the hourly sync ends
--   roas_below_floor         ad_account              daily, 08:00 IST
--   budget_pacing_off        ad_account              daily
--   ad_account_disconnected  ad_account, connection  15m, and when a sync ends
--   creative_fatigue         ad_creative             daily
--   tracking_check_due       ad_account              daily (new in the spec with this task)
--
-- Owner: the ads owner (ad_accounts.owner_id) while they can open the account, else the Performance Ads Team Lead,
-- else the Digital Marketing Head, the Business Head or the Founder (alerts.ads_owner).
--
-- Late data (docs/03 §5 "How the engine runs"). A rule on synced figures raises nothing while the account itself was
-- not read. It goes by the account's own last read, not by the whole source (alerts.source_stale): one broken account
-- of one client must not silence the alerts of all the others. Only creative_fatigue also asks for the source, because
-- its figures come from the nightly job alone and an account does not say which job read it.
-- But the engine clears what a rule no longer returns, and "not read" is not "back to normal": so an alert that is
-- open already stays while the last figures that were read still say so (alerts.is_open), and a step is never closed
-- without the next one taking its place. ad_account_disconnected reads the account's status, not its figures: a
-- refused token is what makes the source late, so it is not silenced.
--
-- Two steps. The cap at 100% and the second bad day of ROAS are alerts of their own, which take the place of the
-- first: the owner is told again, everybody sees one alert, and alerts.tell_ads_head (section B) tells the Digital
-- Marketing Head about it at once. The engine's ladder goes by time only, and cannot do that.
-- Accounts whose access is awaited (request_sent), archived accounts and accounts of brands that have left raise
-- nothing; accounts not in rupees raise nothing about money.
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, the platform, percentages and dates.
-- No brand, no amount, and no name from a platform: anyone can write those there.

create function alerts.registry_ads()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: "Digital Marketing Head at 100%": told by alerts.tell_ads_head, not by a ladder.
    ('ad_spend_cap', 'hourly', '{}'::text[], '[]'::jsonb,
     'Cleared: a new day began, the cap was raised, or the spend reached the next step.'),
    -- Spec: "Digital Marketing Head after 2 days in a row": as above. By the days themselves: a ladder would also
    -- count a day that nobody read.
    ('roas_below_floor', 'daily', '{}', '[]',
     'Cleared: ROAS is back at or above the floor, little was spent, or it was a second day in a row.'),
    -- Spec: "Digital Marketing Head", no time given for the next two: after 1 working day.
    ('budget_pacing_off', 'daily', '{}',
     '[{"level": 2, "to": ["digital_marketing_head"], "after_working_days": 1}]',
     'Cleared: the spend is back in the band, the budget changed, or a new month began.'),
    -- The Portal Admin has a hit of their own (no such target, and their page is Integrations). It does not go on to
    -- the Digital Marketing Head: only the ads owner's does, whatever their post.
    ('ad_account_disconnected', '15m', '{}',
     '[{"level": 1, "to": ["digital_marketing_head"], "after_working_days": 1, "owner_role": "employee"},
       {"level": 2, "to": ["digital_marketing_head"], "after_working_days": 1, "owner_role": "team_lead"}]',
     'Cleared: the account is connected again, or it was archived.'),
    -- Studio gets the replacement as a handoff from the ads team (F9), with the brand and a page they can open: its
    -- Team Lead reads neither the account nor the ad (docs/04), so an alert would lead them nowhere.
    ('creative_fatigue', 'daily', '{}',
     '[{"level": 1, "to": ["team_lead"], "after_working_days": 1}]',
     'Cleared: the ad was paused or replaced, or people respond to it again.'),
    ('tracking_check_due', 'daily', '{}',
     '[{"level": 1, "to": ["team_lead"], "after_working_days": 1}]',
     'Cleared: the tracking was checked, or no priority campaign is running.');
$$;
comment on function alerts.registry_ads() is
  'The 6 ads rules (P3-T04): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- The parameters list belongs to every module: one line is added where it stands.
do $$
declare
  v_def text := pg_get_functiondef('alerts.param_spec()'::regprocedure);
  v_line constant text := '(''creative_fatigue'', ''{}''::jsonb),';
begin
  if (length(v_def) - length(replace(v_def, v_line, ''))) <> length(v_line) then
    raise exception 'P3-T04: the creative_fatigue line of alerts.param_spec was not found once';
  end if;
  execute replace(v_def, v_line, v_line || E'\n    (''tracking_check_due'', ''{"days": 7}''::jsonb),');
end $$;

-- Volatile, because threads.person_sees looks as that person.
create function alerts.ads_owner(p_owner uuid, p_ad_account uuid) returns uuid
  language sql volatile security definer set search_path = public, pg_temp as $$
  select case when auth_hooks.person_has_access(p_owner) and threads.person_sees(p_owner, 'ad_account', p_ad_account, null) then p_owner
              else coalesce((select d.lead_person_id from public.departments d
                             where d.code = 'performance_ads' and auth_hooks.person_has_access(d.lead_person_id)),
                            setup.holder('digital_marketing_head'), setup.holder('business_head'), setup.holder('founder')) end;
$$;
comment on function alerts.ads_owner(uuid, uuid) is
  'P3-T04: who has the alerts of an ad account: its owner while they can open it, else the Performance Ads Team Lead, the Digital Marketing Head, the Business Head or the Founder.';

create function alerts.is_open(p_key text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.alerts x where x.dedupe_key = p_key and x.state in ('open', 'acknowledged', 'snoozed'));
$$;

-- The accounts the rules look at, with who has their alerts.
create function alerts.ads_watched(p_now timestamptz)
  returns table (id uuid, brand_id uuid, owner_id uuid, platform text, today date, last_day date, fresh boolean, up_to_date boolean,
                 in_rupees boolean, cap_pct numeric, pace_days int, pace_pct numeric, budget_from text, needs_check boolean,
                 last_check_on date, next_check_on date, department_id uuid, path text)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select s.ad_account_id, s.brand_id, alerts.ads_owner(s.owner_id, s.ad_account_id),
         alerts.provider_name(case s.platform when 'google' then 'google_ads' else s.platform::text end),
         s.today, s.last_day, s.fresh, s.up_to_date, s.in_rupees, s.cap_pct, s.pace_days, s.pace_pct, s.budget_from,
         s.needs_check, s.last_check_on, s.next_check_on,
         (select d.id from public.departments d where d.code = 'performance_ads'), '/agency/ads/' || s.ad_account_id
  from private.ads_state(p_now) s join public.brands b on b.id = s.brand_id
  where not s.archived and b.status <> 'churned';
$$;

-- ad_spend_cap: warn_pct (85) and over_pct (100) of the daily cap, by the newest snapshot of the account's own day.
-- One alert for each step, account and day; the one at 100% is high. While the account is not read, 100% is raised only
-- in the place of an open 85%: spend does not go down again within a day, so what was read stays true.
create function alerts.rule_ad_spend_cap(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  with near as (
    select w.*, w.cap_pct >= alerts.num('ad_spend_cap', 'over_pct', 100) as is_over
    from alerts.ads_watched(p_now) w
    where w.cap_pct >= least(alerts.num('ad_spend_cap', 'warn_pct', 85), alerts.num('ad_spend_cap', 'over_pct', 100))
  ), told as (
    select n.*, 'ad_spend_cap:' || n.id || ':' || n.today as step from near n
  )
  select t.step || case when t.is_over then ':over' else ':near' end, 'ad_account'::text, t.id, t.owner_id,
         case when t.is_over then alerts.max_severity(alerts.rule_severity('ad_spend_cap'), 'high') else alerts.rule_severity('ad_spend_cap') end,
         case when t.is_over then 'Daily cap reached: ' else 'Near the daily cap: ' end || t.platform,
         'Today''s spend is at ' || floor(t.cap_pct) || '% of the daily cap. The panel does not pause anything: decide in '
           || case when t.platform = 'Meta' then 'Ads Manager.' else 'Google Ads.' end,
         t.path, null::text, t.brand_id, t.department_id
  from told t
  where t.fresh or alerts.is_open(t.step || ':near') or (t.is_over and alerts.is_open(t.step || ':over'));
$$;

-- roas_below_floor: the last whole day's revenue over spend, on a sales account that spent more than min_spend_rupees.
-- The day before it was under the floor too: the second step (":again"), which stays until a good day, also when the
-- first day's conversions still come in.
create function alerts.rule_roas_below_floor(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  select k.key || case when s.again then ':again' else '' end, 'ad_account'::text, w.id, w.owner_id, alerts.rule_severity('roas_below_floor'),
         case when s.again then 'ROAS below the floor, 2 days in a row: ' else 'ROAS below the floor: ' end || w.platform,
         'ROAS on ' || alerts.day_text(w.last_day) || ' was ' || to_char(trunc(m.revenue::numeric / m.spend, 2), 'FM999990.00')
           || ', the floor is ' || to_char(f.floor, 'FM999990.00') || '. Conversions of the last days still come in, so it may go up.',
         w.path, null::text, w.brand_id, w.department_id
  from alerts.ads_watched(p_now) w
  join public.ad_accounts a on a.id = w.id
  join public.ad_metrics_daily m on m.ad_account_id = w.id and m.campaign_id is null and m.date = w.last_day
  cross join lateral (select coalesce(a.roas_floor, 2.0) as floor) f
  cross join lateral (select 'roas_below_floor:' || w.id as key) k
  cross join lateral (
    select alerts.is_open(k.key || ':again')
           or exists (select 1 from public.ad_metrics_daily b
                      where b.ad_account_id = w.id and b.campaign_id is null and b.date = w.last_day - 1
                        and b.spend > alerts.num('roas_below_floor', 'min_spend_rupees', 2000) * 100
                        and b.revenue < f.floor * b.spend) as again) s
  where w.in_rupees and a.objective = 'sales'
    and m.spend > alerts.num('roas_below_floor', 'min_spend_rupees', 2000) * 100
    and m.revenue < f.floor * m.spend
    and (w.up_to_date or alerts.is_open(k.key) or alerts.is_open(k.key || ':again'));
$$;

-- budget_pacing_off: outside low_pct (80) to high_pct (110) of the month's pace, once 5 whole days have passed.
create function alerts.rule_budget_pacing_off(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  select k.key, 'ad_account'::text, w.id, w.owner_id, alerts.rule_severity('budget_pacing_off'),
         case when w.pace_pct > 100 then 'Spending too fast: ' else 'Spending too slowly: ' end || w.platform,
         'After ' || w.pace_days || ' days the month''s spend is at ' || case when w.pace_pct < p.low then floor(w.pace_pct) else ceil(w.pace_pct) end || '% of its pace. The band is '
           || p.low || ' to ' || p.high || '% of the ' || case w.budget_from when 'plan' then 'approved budget plan.' else 'monthly budget.' end,
         w.path, null::text, w.brand_id, w.department_id
  from alerts.ads_watched(p_now) w
  cross join (select alerts.num('budget_pacing_off', 'low_pct', 80) as low, alerts.num('budget_pacing_off', 'high_pct', 110) as high) p
  cross join lateral (select 'budget_pacing_off:' || w.id || ':' || to_char(w.today, 'YYYY-MM') as key) k
  where w.pace_days >= 5 and (w.pace_pct < p.low or w.pace_pct > p.high)
    and (w.up_to_date or alerts.is_open(k.key));
$$;

-- ad_account_disconnected: the platform refused us, or stopped the account. One for each account for its owner, and
-- one for each connection for the Portal Admin (the Founder when nobody holds that role), with a count and no brand.
create function alerts.rule_ad_account_disconnected(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  with lost as (
    select w.*, a.connection_status as status, case a.connection_status
             when 'token_expired' then 'the token was refused or has expired'
             when 'access_removed' then 'our access was removed'
             when 'payment_issue' then 'the platform reports a payment problem'
             else 'the platform has disabled or closed it' end as why
    from alerts.ads_watched(p_now) w join public.ad_accounts a on a.id = w.id
    where a.connection_status in ('token_expired', 'access_removed', 'payment_issue', 'disconnected')
  )
  select ('ad_account_disconnected:' || l.id)::text, 'ad_account'::text, l.id, l.owner_id, alerts.rule_severity('ad_account_disconnected'),
         'Ad account disconnected: ' || l.platform, upper(left(l.why, 1)) || substr(l.why, 2) || '.', l.path, null::text, l.brand_id, l.department_id
  from lost l
  union all
  select 'ad_account_disconnected:' || c.id || ':admin', 'integration_connection', c.id,
         coalesce(setup.holder('portal_admin'), setup.holder('founder')), alerts.rule_severity('ad_account_disconnected'),
         'Ad accounts disconnected: ' || x.platform,
         (select string_agg(y.n || case when y.n = 1 then ' account: ' else ' accounts: ' end || y.why, '; ' order by y.why)
          from (select l.why, count(*) as n from lost l where l.platform = x.platform group by l.why) y) || '.',
         '/admin/integrations', null, null, null
  from (select distinct l.platform from lost l) x
  join public.integration_connections c on alerts.provider_name(c.provider::text) = x.platform and c.provider in ('meta', 'google_ads');
$$;

-- creative_fatigue: an active ad that the sync found fatigued (frequency over 3.5 and CTR down over 30%).
create function alerts.rule_creative_fatigue(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  select ('creative_fatigue:' || c.id)::text, 'ad_creative'::text, c.id, w.owner_id, alerts.rule_severity('creative_fatigue'),
         'Creative fatigued: ' || w.platform,
         'People saw this ad ' || to_char(c.frequency_7d, 'FM9990.0') || ' times on average in 7 days, and its CTR fell by '
           || round(abs(c.ctr_change_pct)) || '% in a week. Ask Studio for a replacement: the account''s page starts the handoff.',
         w.path, 'ad=' || c.id, w.brand_id, w.department_id
  from (values ('Meta', alerts.source_stale('meta', p_now)), ('Google Ads', alerts.source_stale('google_ads', p_now))) l(platform, is_late)
  join alerts.ads_watched(p_now) w on w.platform = l.platform
  join public.ad_creatives c on c.ad_account_id = w.id
  where c.fatigued and lower(c.status) in ('active', 'enabled')
    and ((w.up_to_date and not l.is_late) or alerts.is_open('creative_fatigue:' || c.id));
$$;

-- tracking_check_due: a priority campaign is running and nobody checked the tracking for `days` (7) days; never
-- checked counts from the day the account was entered. The check is typed in the panel, so a late source changes nothing.
create function alerts.rule_tracking_check_due(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  select ('tracking_check_due:' || w.id)::text, 'ad_account'::text, w.id, w.owner_id, alerts.rule_severity('tracking_check_due'),
         'Tracking check due: ' || w.platform,
         'A priority campaign is running. ' || case when w.last_check_on is null then 'The tracking was never checked.'
           else 'The last check was on ' || alerts.day_text(w.last_check_on) || '.' end,
         w.path, null::text, w.brand_id, w.department_id
  from alerts.ads_watched(p_now) w
  where w.needs_check and w.next_check_on <= work.local_date(p_now);
$$;

-- ---- B. The Digital Marketing Head at the second step ---------------------------------------------------------------
-- When a second step opens, they are told as an escalation tells people, and the alert's history says so. Not an
-- escalation of the engine's: the owner may still say "I'm on it". They read every ad account's alerts (docs/04 §3).
create function alerts.tell_ads_head() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_head uuid := setup.holder('digital_marketing_head');
  v_told int;
begin
  if v_head is null or v_head = new.owner_id then
    return null;
  end if;
  v_told := alerts.tell(new, 'alert_escalated', 'escalated', array[v_head], new.title);
  perform alerts.log(new.id, 'escalated', 'For the Digital Marketing Head: ' || alerts.name_of(v_head) || '; told ' || coalesce(v_told, 0) || ' of 1', new.first_seen_at);
  return null;
end $$;
comment on function alerts.tell_ads_head() is
  'P3-T04: tells the Digital Marketing Head at once when an ad account reaches its daily cap, or its ROAS is under the floor for a second day.';
create trigger alerts_40_tell_ads_head after insert on public.alerts
  for each row when (new.rule_code in ('ad_spend_cap', 'roas_below_floor') and new.dedupe_key ~ ':(over|again)$')
  execute function alerts.tell_ads_head();

revoke all on function alerts.registry_ads(), alerts.tell_ads_head(), alerts.ads_owner(uuid, uuid), alerts.is_open(text), alerts.ads_watched(timestamptz),
  alerts.rule_ad_spend_cap(timestamptz), alerts.rule_roas_below_floor(timestamptz), alerts.rule_budget_pacing_off(timestamptz),
  alerts.rule_ad_account_disconnected(timestamptz), alerts.rule_creative_fatigue(timestamptz), alerts.rule_tracking_check_due(timestamptz)
  from public, anon, authenticated, service_role;
