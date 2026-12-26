-- P3-T06 (1 of 3): SEO sites, keywords and issues (docs/02 F13, SEO part; docs/04 §3 "Content, ads, SEO,
-- influencer, studio"). No role gains or loses a row; three select policies are restated to be fast (section F).
--
--   Section A  Columns and limits (spec first, G-03).
--   Section B  private.guard_seo_sites: one spelling, the property of this website only, the sync's columns;
--              private.forget_seo_property: the numbers go with their property.
--   Section C  private.guard_seo_keywords, private.guard_seo_position.
--   Section D  private.guard_seo_issues.
--   Section E  public.seo_overview: the numbers of each site, for the pages.
--   Section F  The select policies of keywords, issues and numbers, once per statement; who sees what is the same.
--
-- Guards are security invoker and judge signed-in callers only (current_user = authenticated), as P3-T07's: seeds
-- and the sync run as the owner. When the caller may not write the row at all, the guard steps aside and the policy
-- gives its usual 42501. Messages are fixed text: web/src/app/(app)/agency/seo turns them into plain words.
--
-- Columns the spec gives to the Team Lead (@tl) are not the Employee's. "Not the Employee" and not "the Team
-- Lead": the Digital Marketing Head writes too, and the Business Head and the Founder with P2-T11, without a
-- change here.

-- =====================================================================================================
-- A. Columns and limits
-- =====================================================================================================
alter table public.seo_sites
  add column gsc_synced_at timestamptz,
  add column gsc_error text,
  add column ga4_synced_at timestamptz,
  add column ga4_error text;
comment on column public.seo_sites.domain is 'example.com; its Google properties are on one site only [filled by: tl]';
comment on column public.seo_sites.gsc_property is 'Search Console property of this website: sc-domain:example.com or https://www.example.com/ [filled by: tl, admin]';
comment on column public.seo_sites.ga4_property_id is 'GA4 property id, the number [filled by: tl, admin]';
comment on column public.seo_sites.connection_status is 'Both sources together: connected once each entered one was read, access_removed when one no longer lets us in [filled by: sys]';
comment on column public.seo_sites.gsc_synced_at is 'Search Console was read up to this time; empty until the first read of this property [filled by: sys]';
comment on column public.seo_sites.gsc_error is 'Last Search Console error, a short code [filled by: sys]';
comment on column public.seo_sites.ga4_synced_at is 'Google Analytics was read up to this time; empty until the first read of this property [filled by: sys]';
comment on column public.seo_sites.ga4_error is 'Last Google Analytics error, a short code [filled by: sys]';

alter table public.seo_keywords add column active boolean default true not null;
comment on column public.seo_keywords.current_position is 'Latest position (1 is the best): the average of 7 days from Search Console; empty when it was not found lately; typed only on a site without it [filled by: integ.gsc, emp]';
comment on column public.seo_keywords.active is 'Tracked; a keyword is taken off the list, never deleted [filled by: tl]';
comment on column public.seo_keywords.last_checked_on is 'The last day the position is for, or was for when it is empty now [filled by: sys]';

alter table public.seo_issues add column due_on date;
comment on column public.seo_issues.due_on is 'Fix by [filled by: tl]';
comment on column public.seo_issues.fixed_on is 'Fixed; only while the status is fixed [filled by: emp]';

-- One service account reads every client's website, so whoever types a property here chooses whose numbers a brand
-- shows. A property is therefore filed once, and a website has its properties on one site only. A Search Console
-- property must be the one of the site's own website; a site cannot be an ending that many websites share. A GA4
-- number says nothing about its website, so the sync asks it for this website's visits only (sync-seo/seo.ts).
-- Without a property a website shows no numbers, so a client who comes back as a new brand can be filed again once
-- the properties are taken off the old one.
alter table public.seo_sites
  add constraint seo_sites_brand_id_domain_key unique nulls not distinct (brand_id, domain),
  add constraint seo_sites_domain_plain
    check (domain ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$' and domain !~ '^www\.' and length(domain) <= 253),
  -- Not a full list: the endings our clients use, and the shop and site builders.
  add constraint seo_sites_domain_not_shared
    check (domain <> all ('{co.in,org.in,net.in,gen.in,firm.in,ind.in,ac.in,edu.in,res.in,gov.in,nic.in,co.uk,org.uk,me.uk,ac.uk,gov.uk,com.au,net.au,org.au,co.nz,com.sg,com.my,com.bd,com.np,com.pk,com.sa,com.qa,co.za,com.hk,co.jp,co.id,co.th,com.br,com.mx,com.tr,myshopify.com,mydukaan.io,wixsite.com,wordpress.com,blogspot.com,business.site,godaddysites.com,squarespace.com,weebly.com,webflow.io,framer.website,notion.site,carrd.co,bigcartel.com,github.io,netlify.app,vercel.app,web.app,firebaseapp.com,pages.dev,herokuapp.com,azurewebsites.net,cloudfront.net,amazonaws.com}'::text[])),
  add constraint seo_sites_gsc_property_shape
    check (gsc_property ~ '^(sc-domain:[a-z0-9.-]+|https?://[a-z0-9.-]+(:[0-9]{1,5})?/([^?#[:space:]]*/)?)$'),
  -- The host is the website itself or a part of it (www.example.com, shop.example.com).
  add constraint seo_sites_gsc_property_own
    check (right('.' || substring(gsc_property from '^(?:sc-domain:|https?://)([a-z0-9.-]+)'), length(domain) + 1) = '.' || domain),
  add constraint seo_sites_ga4_property_number check (ga4_property_id ~ '^[1-9][0-9]{3,14}$');
create unique index seo_sites_domain_idx on public.seo_sites (domain) where gsc_property is not null or ga4_property_id is not null;
create unique index seo_sites_gsc_property_idx on public.seo_sites (gsc_property) where gsc_property is not null;
create unique index seo_sites_ga4_property_id_idx on public.seo_sites (ga4_property_id) where ga4_property_id is not null;

alter table public.seo_keywords
  -- Search Console keeps searches in small letters; one spelling, so nothing is tracked twice.
  add constraint seo_keywords_keyword_plain
    check (keyword = lower(regexp_replace(btrim(keyword), '\s+', ' ', 'g')) and length(keyword) between 1 and 120),
  add constraint seo_keywords_target_position_1_to_100 check (target_position between 1 and 100),
  add constraint seo_keywords_current_position_from_1 check (current_position >= 1),
  -- http too: a client's page may still be on it, which is an SEO issue and not a reason to refuse it here.
  add constraint seo_keywords_url_web check (url ~* '^https?://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$');
alter table public.seo_issues
  add constraint seo_issues_titled check (btrim(title) <> ''),
  add constraint seo_issues_agreed_first_day check (extract(day from agreed_for_month) = 1),
  add constraint seo_issues_fixed_when_fixed check ((status is not distinct from 'fixed') = (fixed_on is not null)),
  add constraint seo_issues_fixed_after_found check (fixed_on >= found_on);
-- The lists by due day.
create index seo_issues_due_idx on public.seo_issues (due_on) where status in ('open', 'in_progress');

-- =====================================================================================================
-- B. Sites
-- =====================================================================================================
create or replace function private.guard_seo_sites() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' and public.can_edit_brand_work(new.brand_id, 'seo') then
    if public.my_role() = 'employee' then
      raise exception using errcode = '42501', message = 'seo_sites: the Team Lead adds and changes a site (spec @tl)';
    end if;
    if tg_op = 'INSERT' then
      new.id := gen_random_uuid();
      if num_nonnulls(new.gsc_synced_at, new.gsc_error, new.ga4_synced_at, new.ga4_error) > 0 then
        raise exception using errcode = '42501', message = 'seo_sites: how the sources were read is written by the sync (spec @sys)';
      end if;
    else
      -- Moving it would show one client's numbers to another brand's people.
      if (new.id, new.brand_id) is distinct from (old.id, old.brand_id) then
        raise exception using errcode = '42501', message = 'seo_sites: a site stays on its brand';
      end if;
      if (new.gsc_synced_at, new.gsc_error, new.ga4_synced_at, new.ga4_error)
         is distinct from (old.gsc_synced_at, old.gsc_error, old.ga4_synced_at, old.ga4_error) then
        raise exception using errcode = '42501', message = 'seo_sites: how the sources were read is written by the sync (spec @sys)';
      end if;
    end if;
    -- example.com, however it was pasted; properties/123 is how Google writes a property in a link.
    new.domain := regexp_replace(regexp_replace(lower(btrim(new.domain)), '^https?://', ''), '^www\.|[/?#].*$', '', 'g');
    new.gsc_property := nullif(btrim(new.gsc_property), '');
    -- The host in small letters; the path of an https:// property keeps its letters.
    new.gsc_property := lower(substring(new.gsc_property from '^(?:https?://)?[^/]*')) || coalesce(substring(new.gsc_property from '^(?:https?://)?[^/]*(/.*)$'), '');
    new.ga4_property_id := nullif(regexp_replace(btrim(new.ga4_property_id), '^properties/', ''), '');
    if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
       and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
      raise exception using errcode = '22023', message = 'seo_sites.owner_id: the owner is a person who works here';
    end if;
  end if;
  -- For every writer: what was known about another property no longer holds, and the status follows from the rest.
  if tg_op = 'UPDATE' then
    if new.gsc_property is distinct from old.gsc_property then
      new.gsc_synced_at := null;
      new.gsc_error := null;
    end if;
    if (new.ga4_property_id, new.domain) is distinct from (old.ga4_property_id, old.domain) then
      new.ga4_synced_at := null;
      new.ga4_error := null;
    end if;
  end if;
  new.connection_status := case
    when (new.gsc_synced_at is not null and new.gsc_error in ('http_403', 'http_404'))
      or (new.ga4_synced_at is not null and new.ga4_error in ('http_403', 'http_404')) then 'access_removed'
    when num_nonnulls(new.gsc_property, new.ga4_property_id) > 0
      and (new.gsc_property is null or new.gsc_synced_at is not null)
      and (new.ga4_property_id is null or new.ga4_synced_at is not null) then 'connected'
    else 'request_sent' end::public.connection_status;
  return new;
end $$;
comment on function private.guard_seo_sites() is
  'P3-T06: seo_sites: signed-in writers (not the Employee) enter the website, its properties and its owner in one spelling; the sync''s columns and the brand are not theirs. For everyone: a new property starts unread, and connection_status follows from both sources.';
revoke all on function private.guard_seo_sites() from public, anon, authenticated;
create trigger guard_seo_sites before insert or update on public.seo_sites
  for each row execute function private.guard_seo_sites();

-- The numbers of a source belong to its property. When that is taken off or changed they are emptied, all of them:
-- the property may have been another client's, and a site without a property shows no numbers. The sync reads 480
-- days again for the property that is entered (Search Console keeps 16 months). Google Analytics is asked for the
-- visits to this website, so its numbers go when the address changes too. Keyword positions go with Search Console,
-- and typed ones when it is added: from then on it fills them. The page asks before it saves such a change.
-- Definer: nobody signed in writes the numbers.
create or replace function private.forget_seo_property() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.gsc_property is distinct from old.gsc_property then
    update public.seo_metrics_daily m set clicks = null, impressions = null, avg_position = null
    where m.site_id = new.id and num_nonnulls(m.clicks, m.impressions, m.avg_position) > 0;
    update public.seo_keywords k set current_position = null, last_checked_on = null
    where k.site_id = new.id and num_nonnulls(k.current_position, k.last_checked_on) > 0;
  end if;
  if (new.ga4_property_id, new.domain) is distinct from (old.ga4_property_id, old.domain) then
    update public.seo_metrics_daily m set organic_sessions = null, organic_conversions = null
    where m.site_id = new.id and num_nonnulls(m.organic_sessions, m.organic_conversions) > 0;
  end if;
  return null;
end $$;
comment on function private.forget_seo_property() is
  'P3-T06: a site whose property is taken off or changed: empties that source''s numbers, so a site never shows the numbers of a property it does not have.';
revoke all on function private.forget_seo_property() from public, anon, authenticated;
create trigger forget_seo_property after update of domain, gsc_property, ga4_property_id on public.seo_sites
  for each row execute function private.forget_seo_property();

-- =====================================================================================================
-- C. Keywords (KPI SEO-04: tracked keywords at or above the target)
-- =====================================================================================================
-- Named to run after guard_columns, which judges what the person sent (last_checked_on is the sync's).
create or replace function private.guard_seo_keywords() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or not public.can_edit_seo_site(new.site_id) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    if public.my_role() = 'employee' and (new.target_position, coalesce(new.priority, false), new.active) is distinct from (10, false, true) then
      raise exception using errcode = '42501', message = 'seo_keywords: the Team Lead sets the target, the priority and whether it is tracked (spec @tl)';
    end if;
  else
    if (new.id, new.site_id) is distinct from (old.id, old.site_id) then
      raise exception using errcode = '42501', message = 'seo_keywords: a keyword stays on its site';
    end if;
    if public.my_role() = 'employee' and (new.target_position, new.priority, new.active) is distinct from (old.target_position, old.priority, old.active) then
      raise exception using errcode = '42501', message = 'seo_keywords: the Team Lead sets the target, the priority and whether it is tracked (spec @tl)';
    end if;
  end if;
  new.priority := coalesce(new.priority, false);
  new.keyword := lower(regexp_replace(btrim(new.keyword), '\s+', ' ', 'g'));
  new.url := nullif(btrim(new.url), '');
  if tg_op = 'INSERT' then
    return new;
  end if;
  -- Cleared, or another keyword: the position was the old one's.
  if new.current_position is not distinct from old.current_position and new.keyword is distinct from old.keyword then
    new.current_position := null;
  end if;
  if new.current_position is null and (old.current_position is not null or new.keyword is distinct from old.keyword) then
    new.last_checked_on := null;
  end if;
  return new;
end $$;
comment on function private.guard_seo_keywords() is
  'P3-T06: seo_keywords for signed-in writers: one spelling, the site never changes, target, priority and tracking are not the Employee''s.';
revoke all on function private.guard_seo_keywords() from public, anon, authenticated;
create trigger guard_seo_keywords before insert or update on public.seo_keywords
  for each row execute function private.guard_seo_keywords();

-- A position that a person types is today's, also when it is the same number as last time: "update of" fires
-- whenever the column is sent.
create or replace function private.guard_seo_position() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or new.current_position is null or not public.can_edit_seo_site(new.site_id) then
    return new;
  end if;
  if exists (select 1 from public.seo_sites s where s.id = new.site_id and s.gsc_property is not null) then
    if tg_op = 'INSERT' or new.current_position is distinct from old.current_position then
      raise exception using errcode = '42501', message = 'seo_keywords.current_position: Search Console fills it for this site';
    end if;
    return new;
  end if;
  new.last_checked_on := work.local_date(now());
  return new;
end $$;
comment on function private.guard_seo_position() is
  'P3-T06: seo_keywords.current_position for signed-in writers: typed only on a site without Search Console, and dated today by the database.';
revoke all on function private.guard_seo_position() from public, anon, authenticated;
create trigger guard_seo_position before insert or update of current_position on public.seo_keywords
  for each row execute function private.guard_seo_position();

-- =====================================================================================================
-- D. Issues (KPI SEO-01: priority issues agreed for the month and fixed)
-- =====================================================================================================
create or replace function private.guard_seo_issues() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if current_user <> 'authenticated' or not public.can_edit_seo_site(new.site_id) then
    return new;
  end if;
  new.severity := coalesce(new.severity, 'medium');
  new.priority := coalesce(new.priority, false);
  new.status := coalesce(new.status, 'open');
  new.agreed_for_month := date_trunc('month', new.agreed_for_month)::date;
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.found_on := coalesce(new.found_on, least(new.fixed_on, v_today));
    if public.my_role() = 'employee'
       and (new.severity, new.priority, new.agreed_for_month, new.owner_id, new.due_on) is distinct from ('medium'::public.severity, false, null::date, null::uuid, null::date) then
      raise exception using errcode = '42501', message = 'seo_issues: the Team Lead sets the severity, the priority, the month, the owner and the due date (spec @tl)';
    end if;
  else
    if (new.id, new.site_id) is distinct from (old.id, old.site_id) then
      raise exception using errcode = '42501', message = 'seo_issues: an issue stays on its site';
    end if;
    if public.my_role() = 'employee'
       and (new.severity, new.priority, new.agreed_for_month, new.owner_id, new.due_on)
           is distinct from (coalesce(old.severity, 'medium'), coalesce(old.priority, false), old.agreed_for_month, old.owner_id, old.due_on) then
      raise exception using errcode = '42501', message = 'seo_issues: the Team Lead sets the severity, the priority, the month, the owner and the due date (spec @tl)';
    end if;
  end if;
  new.fixed_on := case when new.status = 'fixed' then coalesce(new.fixed_on, v_today) end;
  if greatest(new.found_on, new.fixed_on) > v_today then
    raise exception using errcode = '22023', message = 'seo_issues: found and fixed are today or earlier';
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'seo_issues.owner_id: the owner is a person who works here';
  end if;
  return new;
end $$;
comment on function private.guard_seo_issues() is
  'P3-T06: seo_issues for signed-in writers: the site never changes, the Team Lead''s columns are not the Employee''s, and the fixed day is there exactly while the status is fixed.';
revoke all on function private.guard_seo_issues() from public, anon, authenticated;
create trigger guard_seo_issues before insert or update on public.seo_issues
  for each row execute function private.guard_seo_issues();

-- =====================================================================================================
-- E. The numbers of each site
-- =====================================================================================================
-- One row per site the caller reads (the same check as seo_sites_select, asked once per site and not once per day).
-- For each source: the 28 days up to its last day with numbers, and the 28 before them. A day without a row is
-- missing, not 0; *_days says how many of the 28 have numbers. The earlier 28 days are given only when the
-- history reaches back to their start and three quarters as many of them have numbers, so that neither a site that
-- was just added nor one that was not read for months seems to have grown. A source without a property has none.
-- The position is weighted by impressions (G-11).
create or replace function public.seo_overview(p_brand_id uuid default null, p_site_id uuid default null)
  returns table (site_id uuid,
                 search_to date, search_days int, clicks bigint, impressions bigint, avg_position numeric,
                 clicks_before bigint, impressions_before bigint, avg_position_before numeric,
                 visits_to date, visits_days int, sessions bigint, conversions numeric,
                 sessions_before bigint, conversions_before numeric,
                 keywords int, keywords_at_target int, keywords_unknown int, issues_open int, issues_overdue int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.id,
         g.last_day, gs.days, gs.clicks, gs.impressions, gs.pos,
         case when g.reaches and gs.days_before >= 0.75 * gs.days then gs.clicks_before end,
         case when g.reaches and gs.days_before >= 0.75 * gs.days then gs.impressions_before end,
         case when g.reaches and gs.days_before >= 0.75 * gs.days then gs.pos_before end,
         v.last_day, vs.days, vs.sessions, vs.conversions,
         case when v.reaches and vs.days_before >= 0.75 * vs.days then vs.sessions_before end,
         case when v.reaches and vs.days_before >= 0.75 * vs.days then vs.conversions_before end,
         k.n, k.at_target, k.unknown, i.n, i.overdue
  from public.seo_sites s
  cross join lateral (
    select x.last_day, exists (select 1 from public.seo_metrics_daily m
                               where m.site_id = s.id and m.clicks is not null and m.date <= x.last_day - 55) as reaches
    from (select max(m.date) as last_day from public.seo_metrics_daily m where m.site_id = s.id and m.clicks is not null and s.gsc_property is not null) x) g
  cross join lateral (
    select count(m.clicks) filter (where m.date > g.last_day - 28)::int as days,
           sum(m.clicks) filter (where m.date > g.last_day - 28)::bigint as clicks,
           sum(m.impressions) filter (where m.date > g.last_day - 28)::bigint as impressions,
           round(sum(m.avg_position * m.impressions) filter (where m.date > g.last_day - 28)
                 / nullif(sum(m.impressions) filter (where m.date > g.last_day - 28 and m.avg_position is not null), 0), 1) as pos,
           count(m.clicks) filter (where m.date <= g.last_day - 28)::int as days_before,
           sum(m.clicks) filter (where m.date <= g.last_day - 28)::bigint as clicks_before,
           sum(m.impressions) filter (where m.date <= g.last_day - 28)::bigint as impressions_before,
           round(sum(m.avg_position * m.impressions) filter (where m.date <= g.last_day - 28)
                 / nullif(sum(m.impressions) filter (where m.date <= g.last_day - 28 and m.avg_position is not null), 0), 1) as pos_before
    from public.seo_metrics_daily m
    where m.site_id = s.id and m.date > g.last_day - 56 and m.date <= g.last_day) gs
  cross join lateral (
    select x.last_day, exists (select 1 from public.seo_metrics_daily m
                               where m.site_id = s.id and m.organic_sessions is not null and m.date <= x.last_day - 55) as reaches
    from (select max(m.date) as last_day from public.seo_metrics_daily m where m.site_id = s.id and m.organic_sessions is not null and s.ga4_property_id is not null) x) v
  cross join lateral (
    select count(m.organic_sessions) filter (where m.date > v.last_day - 28)::int as days,
           sum(m.organic_sessions) filter (where m.date > v.last_day - 28)::bigint as sessions,
           sum(m.organic_conversions) filter (where m.date > v.last_day - 28) as conversions,
           count(m.organic_sessions) filter (where m.date <= v.last_day - 28)::int as days_before,
           sum(m.organic_sessions) filter (where m.date <= v.last_day - 28)::bigint as sessions_before,
           sum(m.organic_conversions) filter (where m.date <= v.last_day - 28) as conversions_before
    from public.seo_metrics_daily m
    where m.site_id = s.id and m.date > v.last_day - 56 and m.date <= v.last_day) vs
  cross join lateral (
    select count(*)::int as n, count(*) filter (where q.current_position <= q.target_position)::int as at_target,
           count(*) filter (where q.current_position is null)::int as unknown
    from public.seo_keywords q where q.site_id = s.id and q.active) k
  cross join lateral (
    select count(*)::int as n, count(*) filter (where q.due_on < work.local_date(now()))::int as overdue
    from public.seo_issues q where q.site_id = s.id and q.status in ('open', 'in_progress')) i
  where (p_brand_id is null or s.brand_id = p_brand_id) and (p_site_id is null or s.id = p_site_id)
    and public.can_see_brand_work(s.brand_id, 'seo');
$$;
comment on function public.seo_overview(uuid, uuid) is
  'P3-T06: per SEO site the caller reads: 28 days of Search Console and of Google Analytics up to the last day with numbers, the 28 days before, and counts of tracked keywords and open issues. A missing day is not 0.';
revoke all on function public.seo_overview(uuid, uuid) from public, anon;
grant execute on function public.seo_overview(uuid, uuid) to authenticated;

-- =====================================================================================================
-- F. The lists: the site's visible ids, read once per statement
-- =====================================================================================================
-- The keyword and issue policies asked can_see_seo_site(site_id) for every row: 16 seconds for 1,000 keywords in a
-- measurement. As P1-T04q did for the children of brands and tasks (02d_rls_perf, section A, which explains why
-- this is for select policies only): site_id is among the sites the caller can select, which is what
-- can_see_seo_site decides (the site exists and can_see_brand_work holds for its brand). Who sees what is the same.
create or replace function private.visible_seo_sites() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$
  select s.id from public.seo_sites s;
$$;
comment on function private.visible_seo_sites() is
  'P3-T06: SEO site ids the caller can select (invoker: seo_sites_select applies). For child select policies only.';
revoke all on function private.visible_seo_sites() from public, anon;
grant execute on function private.visible_seo_sites() to authenticated;
alter policy seo_metrics_daily_select on public.seo_metrics_daily using (site_id in (select private.visible_seo_sites()));
alter policy seo_keywords_select on public.seo_keywords using (site_id in (select private.visible_seo_sites()));
alter policy seo_issues_select on public.seo_issues using (site_id in (select private.visible_seo_sites()));
