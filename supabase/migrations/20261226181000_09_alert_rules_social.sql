-- P3-T05 (2 of 4): the two Social media alert rules (docs/02 F11, spec A("posts_behind_plan"), A("qc_skipped")), in
-- P1-T13's engine, listed by alerts.registry_social(). alerts.run, alerts.targets and alerts.targets_known are not
-- touched.
--
--   posts_behind_plan  social_account  owner the account's owner  daily, from 10:00 IST
--   qc_skipped         content_item    owner the Social Team Lead  every 15 minutes (the spec: on change)
--
-- Both read what people entered in the panel, not synced figures, so a late sync does not switch them off.
-- What alert text may say (09_alert_rules_work header): the rule's own words, numbers, dates and platforms. A post's
-- title and an account's handle are free text, so they are not in it.

create or replace function alerts.registry_social()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: "Social Team Lead after 1 day; Digital Marketing Head after 3".
    ('posts_behind_plan', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["team_lead"], "after_hours": 24},
       {"level": 2, "to": ["digital_marketing_head"], "after_hours": 72}]'::jsonb,
     'Cleared: back on plan, or a new month began.'),
    -- Spec: "Digital Marketing Head after 1 day".
    ('qc_skipped', '15m', '{}'::text[],
     '[{"level": 1, "to": ["digital_marketing_head"], "after_hours": 24}]'::jsonb,
     'Cleared: QC was recorded with a reason, or the link was taken back.');
$$;
comment on function alerts.registry_social() is
  'The Social media rules (P3-T05): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- Who gets a social alert: this person while they have access, else the Social Team Lead, else the Digital Marketing Head.
create or replace function alerts.social_owner(p_person uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    case when auth_hooks.person_has_access(p_person) then p_person end,
    (select d.lead_person_id from public.departments d where d.code = 'social_media' and auth_hooks.person_has_access(d.lead_person_id)),
    setup.holder('digital_marketing_head'));
$$;
comment on function alerts.social_owner(uuid) is 'P3-T05: the owner of a social alert: this person, else the Social Team Lead, else the Digital Marketing Head.';

-- This month's plan and what went out, per account; posts without an account are counted for their brand, so they are
-- not lost. "To date" is up to the end of yesterday, and the day changes at 10:00 (the daily rules run at 8, 9 and 10):
--   planned    posts of the calendar planned for the month until then, cancelled ones not; or, when that is more, the
--              account's monthly plan for the days that are over, whole posts only. An empty calendar is behind too.
--   published  posts that went out this month, with or without QC (without it, qc_skipped says so).
create or replace function private.posts_to_date(p_now timestamptz default now())
  returns table (brand_id uuid, social_account_id uuid, planned int, published int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as (
    select work.local_date(p_now - interval '10 hours') as today
  ), m as (
    select t.today, date_trunc('month', t.today)::date as first,
           extract(day from date_trunc('month', t.today) + interval '1 month - 1 day')::int as days
    from t
  ), posts as (
    select c.brand_id, c.social_account_id,
           count(*) filter (where c.status <> 'cancelled' and work.local_date(c.planned_publish_at) >= m.first
                              and work.local_date(c.planned_publish_at) < m.today)::int as planned,
           count(*) filter (where c.published_at is not null and c.published_at <= p_now and work.local_date(c.published_at) >= m.first)::int as published
    from public.content_items c cross join m
    where work.local_date(c.planned_publish_at) between m.first and m.first + 40 or work.local_date(c.published_at) >= m.first
    group by c.brand_id, c.social_account_id
  ), plan as (
    select a.brand_id, a.id as social_account_id,
           floor(a.posts_per_month_target * (m.today - m.first)::numeric / m.days)::int as due
    from public.social_accounts a cross join m where a.posts_per_month_target > 0
  )
  select coalesce(p.brand_id, l.brand_id), coalesce(p.social_account_id, l.social_account_id),
         greatest(coalesce(p.planned, 0), coalesce(l.due, 0)), coalesce(p.published, 0)
  from posts p full join plan l on l.social_account_id = p.social_account_id
  join public.brands b on b.id = coalesce(p.brand_id, l.brand_id)
  where b.status in ('onboarding', 'active', 'notice');
$$;
comment on function private.posts_to_date(timestamptz) is 'P3-T05: posts planned until yesterday and published this month, per account (or per brand for posts without one).';

create or replace function alerts.rule_posts_behind_plan(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select 'posts_behind_plan:' || coalesce(a.id, x.brand_id),
         case when a.id is null then 'brand' else 'social_account' end, coalesce(a.id, x.brand_id),
         alerts.social_owner(a.owner_id), alerts.rule_severity('posts_behind_plan'),
         'Posts behind plan: ' || (x.planned - x.published) || case when a.id is null then ' behind' else ' behind on ' || case a.platform
           when 'instagram' then 'Instagram' when 'facebook' then 'Facebook' when 'youtube' then 'YouTube'
           when 'linkedin' then 'LinkedIn' when 'whatsapp' then 'WhatsApp' else 'X' end end,
         x.planned || ' planned this month until yesterday, ' || x.published || ' published.',
         '/agency/content', case when a.id is null then 'brand=' || x.brand_id else 'account=' || a.id end,
         x.brand_id, d.id
  from private.posts_to_date(p_now) x
  left join public.social_accounts a on a.id = x.social_account_id
  left join public.departments d on d.code = 'social_media'
  where x.planned - x.published >= greatest(1, alerts.num('posts_behind_plan', 'gap', 2));
$$;

-- The gate stops a status, not a hand on a phone: a post can go out without QC. Then its link is recorded, or it was
-- past the gate before the gate existed. Cleared by a QC afterwards, which needs a reason.
create or replace function alerts.rule_qc_skipped(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select 'qc_skipped:' || c.id, 'content_item'::text, c.id, alerts.social_owner(null), alerts.rule_severity('qc_skipped'),
         case when c.published_at is not null or c.status = 'published' then 'Post published without QC' else 'Post scheduled without QC' end,
         case when c.published_at is not null then 'Live since ' || alerts.at_text(c.published_at) || '. ' else '' end
           || 'Owner ' || alerts.name_of(c.owner_id) || '. Check it now and say why QC was skipped.',
         '/agency/content/' || c.id, null::text, c.brand_id, d.id
  from public.content_items c
  left join public.departments d on d.code = 'social_media'
  where c.qc_passed_at is null and c.status <> 'cancelled'
    and (c.published_at is not null or c.status in ('scheduled', 'published'));
$$;

revoke all on function alerts.registry_social(), alerts.social_owner(uuid), private.posts_to_date(timestamptz),
  alerts.rule_posts_behind_plan(timestamptz), alerts.rule_qc_skipped(timestamptz)
  from public, anon, authenticated, service_role;
