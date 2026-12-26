-- P3-T04 (1 of 2): ad accounts entered in the panel, their caps, budgets and targets, the change log, the tracking
-- checks, and the figures of the Ads pages (docs/02 F12). The panel only writes its own rows: nothing here changes
-- anything on an ad platform (Q-25).
--
--   A. Columns (spec, G-03): ad_accounts.time_zone, archived_at, archived_by; ad_change_log.expected_effect.
--   B. An account: only its own rules here, the policies (P1-T04) stay. Entered as "request_sent"; its number,
--      platform and time zone stay once it was read, and the sync writes the platform's own time zone; caps, budgets, targets, objective and owner are the Team Lead's and the Digital
--      Marketing Head's (column guard); archived, never deleted, and then not read any more.
--      TODO(user question, 2026-12-26): limits not for Employees, and no accounts entered by the Portal Admin (docs/04 note 11).
--   C. Change log and tracking checks: what someone recorded stays theirs.
--   D. private.ads_state: one definition of today's spend against the cap, the month's pace and the days that were
--      really read, for the pages and for the alert rules (2 of 2). public.ads_accounts and public.ads_totals give it
--      to the readers of an ad account, and to nobody else.
--
-- Changed in place, a line or two each, because other tasks own the rest: private.column_guard_rules,
-- private.stale_sources, private.archive_columns, public.ads_sync_write (P3-T02; both platforms go through it).
-- public.ads_sync_targets (P3-T02) is re-created: an archived account is not read.

-- ---- A ----------------------------------------------------------------------------------------------
alter table public.ad_accounts
  add column time_zone text default 'Asia/Kolkata',
  add column archived_at timestamptz,
  add column archived_by uuid;
alter table public.ad_change_log add column expected_effect text;
alter table public.ad_accounts add foreign key (archived_by) references public.people(id);
create index on public.ad_accounts (archived_by);
comment on column public.ad_accounts.currency is 'Account currency: entered with the account, then as the platform says [filled by: tl, dmh, emp, integ.meta, integ.google_ads]';
comment on column public.ad_accounts.time_zone is 'The account''s time zone at the platform: its days begin and end there. Entered with the account, then as the platform says [filled by: tl, dmh, emp, integ.meta, integ.google_ads]';
comment on column public.ad_accounts.monthly_budget is 'Approved monthly budget (paise); empty: the platform''s share of the brand''s approved budget plan, when the brand has one account there [filled by: tl, dmh]';
comment on column public.ad_accounts.archived_at is 'When the account was archived (kept, never deleted, with its figures). It is not read any more and raises no alerts [filled by: sys]';
comment on column public.ad_accounts.archived_by is 'Who archived it [filled by: sys]';
comment on column public.ad_change_log.expected_effect is 'What it should do, and by when [filled by: emp, tl]';

-- ---- B ----------------------------------------------------------------------------------------------
alter table public.ad_accounts
  add constraint ad_accounts_currency_code check (currency ~ '^[A-Z]{3}$'),
  -- The upper bounds are those of a budget plan (P3-T10), and refuse NaN.
  add constraint ad_accounts_limits check (
    daily_cap between 1 and 10000000000000 and monthly_budget between 1 and 10000000000000
    and cpl_target between 1 and 10000000000000 and cpa_target between 1 and 10000000000000
    and roas_floor between 0.01 and 1000);

do $$
declare
  v_pair text[];
  v_def text := pg_get_functiondef('private.column_guard_rules()'::regprocedure);
  v_line constant text := '(''ad_campaigns'', ''only'', ''*'', array[''planned_launch_on'', ''priority''],';
  v_columns constant text := 'array[''objective'', ''daily_cap'', ''monthly_budget'', ''roas_floor'', ''cpl_target'', ''cpa_target'', ''owner_id''], '
    || '''the Team Lead or the Digital Marketing Head sets the caps, budget, targets, objective and owner of an ad account''),';
begin
  if (length(v_def) - length(replace(v_def, v_line, ''))) <> length(v_line) then
    raise exception 'P3-T04: the ad_campaigns line of private.column_guard_rules was not found once';
  end if;
  execute replace(v_def, v_line,
    '(''ad_accounts'', ''roles'', ''team_lead,digital_marketing_head'', ' || v_columns || E'\n    '
    || '(''ad_accounts'', ''unset'', ''team_lead,digital_marketing_head'', ' || v_columns || E'\n    ' || v_line);

  -- An archived account is not read, so it is not "not read for more than 3 hours" either.
  v_def := pg_get_functiondef('private.stale_sources(timestamptz)'::regprocedure);
  if position('where a.connection_status = ''connected''' in v_def) = 0 then
    raise exception 'P3-T04: the accounts of private.stale_sources were not found';
  end if;
  execute replace(v_def, 'where a.connection_status = ''connected''', 'where a.archived_at is null and a.connection_status = ''connected''');

  -- What the platform says about the account now has its time zone too: the days are cut there, so a wrong one makes a
  -- part of a day look like the whole. A name Postgres does not know is left out: it must not stop the account.
  v_def := pg_get_functiondef('public.ads_sync_write(uuid, jsonb)'::regprocedure);
  foreach v_pair slice 1 in array array[
    ['connection_status = x.status, updated_at = now()',
     'connection_status = x.status, time_zone = coalesce(x.time_zone, a.time_zone), updated_at = now()'],
    ['(r ->> ''status'')::public.connection_status as status' || E'\n        from jsonb_array_elements(p_rows) r where r ->> ''kind'' = ''account''',
     '(r ->> ''status'')::public.connection_status as status,' || E'\n               '
       || '(select z.name from pg_catalog.pg_timezone_names z where z.name = r ->> ''time_zone'' and (z.name ~ ''/'' or z.name = ''UTC'')) as time_zone'
       || E'\n        from jsonb_array_elements(p_rows) r where r ->> ''kind'' = ''account'''],
    ['(a.name, a.currency, a.connection_status) is distinct from (coalesce(x.name, a.name), coalesce(x.currency, a.currency), x.status)',
     '(a.name, a.currency, a.connection_status, a.time_zone)' || E'\n        '
       || 'is distinct from (coalesce(x.name, a.name), coalesce(x.currency, a.currency), x.status, coalesce(x.time_zone, a.time_zone))']] loop
    if position(v_pair[1] in v_def) = 0 then
      raise exception 'P3-T04: the account part of public.ads_sync_write was not found: %', v_pair[1];
    end if;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  end loop;
  execute v_def;

  -- The message names no function: four tables use this trigger now.
  v_def := pg_get_functiondef('private.archive_columns()'::regprocedure);
  if v_def !~ 'own function \([a-z_, ]+\)' then
    raise exception 'P3-T04: the message of private.archive_columns was not found';
  end if;
  execute regexp_replace(v_def, 'own function \([a-z_, ]+\)', 'own function');
end $$;

create function private.ad_account_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_read boolean;
begin
  new.time_zone := coalesce(new.time_zone, 'Asia/Kolkata');
  if (tg_op = 'INSERT' or new.time_zone is distinct from old.time_zone) and new.time_zone <> 'Asia/Kolkata'
     and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.time_zone and (z.name ~ '/' or z.name = 'UTC')) then
    raise exception using errcode = '22023', message = 'This is not a time zone';
  end if;
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.connection_status is distinct from 'request_sent' then
      raise exception using errcode = '42501', message = 'A new ad account starts as access requested; the platform says when it is connected';
    end if;
  elsif (new.platform, new.external_id, new.time_zone) is distinct from (old.platform, old.external_id, old.time_zone) then
    v_read := old.last_synced_at is not null or exists (select 1 from public.ad_metrics_daily m where m.ad_account_id = old.id);
    if v_read and new.time_zone is distinct from old.time_zone then
      raise exception using errcode = '22023', message = 'This account has been read, so its time zone is the platform''s';
    elsif v_read then
      raise exception using errcode = '22023', message = 'This account has been read, so its number stays';
    elsif new.time_zone is distinct from old.time_zone and coalesce(public.my_role() not in ('team_lead', 'digital_marketing_head'), true) then
      -- Moving the account's midnight would end an alert about today's cap.
      raise exception using errcode = '42501', message = 'Only a Team Lead or the Digital Marketing Head changes the time zone';
    end if;
  end if;
  if new.currency is distinct from 'INR' and num_nonnulls(new.daily_cap, new.monthly_budget, new.cpl_target, new.cpa_target) > 0
     and (tg_op = 'INSERT' or (new.daily_cap, new.monthly_budget, new.cpl_target, new.cpa_target)
                              is distinct from (old.daily_cap, old.monthly_budget, old.cpl_target, old.cpa_target)) then
    raise exception using errcode = '22023', message = 'Caps, budgets and targets are in rupees, and this account is not';
  end if;
  return new;
end $$;
comment on function private.ad_account_rules() is
  'P3-T04: ad_accounts for every writer: a real time zone. For a signed-in person also: a new account starts as request_sent, the number, platform and time zone of an account that was read stay (before that only a Team Lead or the Digital Marketing Head corrects the time zone), and an account not in rupees has no rupee limits.';
create trigger ad_account_rules before insert or update on public.ad_accounts
  for each row execute function private.ad_account_rules();
create trigger archive_columns before insert or update on public.ad_accounts
  for each row execute function private.archive_columns();

create function public.can_set_ad_limits(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('team_lead', 'digital_marketing_head') and public.can_edit_brand_work(p_brand_id, 'performance_ads'), false);
$$;
comment on function public.can_set_ad_limits(uuid) is
  'P3-T04 (docs/04 §3 note 11): who sets caps, budgets, targets and owner of a brand''s ad accounts and archives one: the Team Lead or the Digital Marketing Head who may write the brand''s ads. The column guard decides; this is for the page and for set_ad_account_archived.';

create function public.set_ad_account_archived(p_ad_account_id uuid, p_archived boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v public.ad_accounts;
begin
  select * into v from public.ad_accounts a where a.id = p_ad_account_id for update;
  if v.id is null or not public.can_set_ad_limits(v.brand_id) then
    raise exception using errcode = '42501', message = 'You cannot archive this ad account';
  end if;
  if p_archived is null then
    raise exception using errcode = '22023', message = 'Say whether to archive the account or bring it back';
  end if;
  if p_archived <> (v.archived_at is not null) then
    update public.ad_accounts
    set archived_at = case when p_archived then now() end,
        archived_by = case when p_archived then public.current_person_id() end,
        -- Nobody read it while it was archived. As if new, the next night reads 35 days back, and until then no sum
        -- is shown: the gap must not look like days without spend.
        history_read_at = case when p_archived then history_read_at end
    where id = v.id;
  end if;
end $$;
comment on function public.set_ad_account_archived(uuid, boolean) is
  'P3-T04: archives an ad account or brings it back (can_set_ad_limits only). Its figures, change log and checks stay. Brought back, its first read (35 days) is due again.';

-- As in 20261226020000, without the archived ones.
create or replace function public.ads_sync_targets(p_provider text)
  returns table (ad_account_id uuid, external_id text, objective text, is_new boolean, awaited boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.external_id, a.objective::text,
         a.history_read_at is null, a.connection_status = 'request_sent' and a.last_synced_at is null
  from public.ad_accounts a
  where a.platform = private.ads_platform(p_provider) and a.archived_at is null
  order by a.id;
$$;

-- ---- C ----------------------------------------------------------------------------------------------
alter table public.ad_change_log
  add constraint ad_change_log_text check (
    private.visible_text(change) is not null and private.visible_text(reason) is not null
    and char_length(change) <= 2000 and char_length(reason) <= 2000
    and char_length(expected_effect) <= 2000 and char_length(result) <= 2000);
alter table public.tracking_checks
  add constraint tracking_checks_result check (num_nonnulls(pixel_ok, capi_ok, events_ok) > 0),
  add constraint tracking_checks_notes check (char_length(notes) <= 2000);

create function private.ads_evidence() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  o jsonb;
  n jsonb := to_jsonb(new);
  v_theirs text[] := case tg_table_name when 'ad_change_log' then '{campaign_id,change,reason,expected_effect}'
                                        else '{checked_on,pixel_ok,capi_ok,events_ok}' end::text[];
  v_who text := case tg_table_name when 'ad_change_log' then 'changed_by' else 'checked_by' end;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_table_name = 'tracking_checks' and (n ->> 'checked_on')::date > work.local_date(now()) then
    raise exception using errcode = '22023', message = 'A tracking check cannot be in the future';
  end if;
  if tg_op = 'INSERT' then
    if tg_table_name = 'ad_change_log' then
      new.at := now();  -- spec @sys
    end if;
    return new;
  end if;
  o := to_jsonb(old);
  if (n -> 'ad_account_id', n -> v_who, n -> 'at') is distinct from (o -> 'ad_account_id', o -> v_who, o -> 'at') then
    raise exception using errcode = '42501', message = 'The account, the person and the time of this record stay';
  end if;
  if exists (select 1 from unnest(v_theirs) c where n -> c is distinct from o -> c)
     and (o ->> v_who) is distinct from (public.current_person_id())::text then
    raise exception using errcode = '42501', message = 'Only the person who recorded this can change it';
  end if;
  return new;
end $$;
comment on function private.ads_evidence() is
  'P3-T04: ad_change_log and tracking_checks for a signed-in person: a change is stamped now, a check is not in the future; the account, person and time stay; what was changed or found is changed only by who recorded it, the result (or the note) by every writer of the account.';
create trigger ads_evidence before insert or update on public.ad_change_log
  for each row execute function private.ads_evidence();
create trigger ads_evidence before insert or update on public.tracking_checks
  for each row execute function private.ads_evidence();

-- ---- D ----------------------------------------------------------------------------------------------
-- One row per account at p_now. A day counts as read when the account was read after the day had ended in its own
-- time zone; nothing is worked out over days that were not read (G-10).
--   today          the account's date now
--   last_day       the newest whole day that was read (at most yesterday); empty: never read
--   fresh          this account was read in the last 3 hours
--   up_to_date     yesterday was read to its end
--                  Both by the account's own last read. The source as a whole (alerts.source_stale) is late as soon as
--                  one account of any client cannot be read; that says nothing about the figures of the others.
--   spend_today    the newest snapshot of today; empty: not read yet today, or not in rupees
--   budget         the account's own monthly budget; else the platform's share of the brand's approved budget plan of
--                  this month (P3-T10; the channel is called Meta or Google, "ads" may follow), when the brand has only
--                  this account there
--   month_spend    from the 1st to last_day; empty while the first 35 days are not read
--   pace_pct       month_spend against the same part of the budget: spend / (budget * days / days in the month)
--   (a percentage is cut after four decimals, never rounded up onto a limit)
--   needs_check    a priority campaign is running, so the weekly tracking check is due (docs/02 F12)
create function private.ads_state(p_now timestamptz default now(), p_ids uuid[] default null)
  returns table (ad_account_id uuid, brand_id uuid, platform public.ad_platform, owner_id uuid, archived boolean, in_rupees boolean,
                 today date, last_day date, fresh boolean, up_to_date boolean, spend_today bigint, spend_at timestamptz,
                 cap_pct numeric, budget bigint, budget_from text, plan_amount bigint, platform_accounts int, month_start date,
                 month_spend bigint, pace_days int, pace_pct numeric, needs_check boolean, last_check_on date, next_check_on date)
  language sql stable security definer set search_path = public, pg_temp as $$
  with a as materialized (
    select x.*, (p_now at time zone x.time_zone)::date as day_now,
           case when x.last_synced_at is not null then
             least((p_now at time zone x.time_zone)::date, (x.last_synced_at at time zone x.time_zone)::date) - 1 end as read_to,
           date_trunc('month', p_now at time zone x.time_zone)::date as month1,
           coalesce(x.currency = 'INR', false) as inr
    from public.ad_accounts x
    where p_ids is null or x.id = any (p_ids)
  ), facts as (
    select a.*, s.spend_today as spent, s.captured_at, m.spend as month_spent, p.amount as planned, n.accounts,
           coalesce(a.monthly_budget, case when n.accounts = 1 and a.archived_at is null then p.amount end) as money,
           a.read_to - a.month1 + 1 as days, extract(day from a.month1 + interval '1 month' - interval '1 day')::int as month_days,
           c.on_day, w.runs
    from a
    left join lateral (
      select i.spend_today, i.captured_at from public.ad_spend_intraday i
      where i.ad_account_id = a.id and a.inr and i.captured_at <= p_now
        and i.captured_at >= a.day_now::timestamp at time zone a.time_zone
      order by i.captured_at desc limit 1) s on true
    left join lateral (
      select case when bool_or(d.spend is null) then null else coalesce(sum(d.spend), 0) end::bigint as spend
      from public.ad_metrics_daily d
      where d.ad_account_id = a.id and d.campaign_id is null and d.date between a.month1 and a.read_to) m
      on a.inr and a.history_read_at is not null and a.read_to >= a.month1
    left join lateral (
      select sum((e ->> 'amount_paise')::bigint)::bigint as amount
      from public.budget_plans b cross join lateral jsonb_array_elements(b.splits) e
      where b.brand_id = a.brand_id and b.month = a.month1 and b.status = 'approved' and a.inr
        and lower(e ->> 'channel') in (a.platform::text, a.platform::text || ' ads')) p on true
    left join lateral (
      select count(*)::int as accounts from public.ad_accounts o
      where o.brand_id = a.brand_id and o.platform = a.platform and o.archived_at is null) n on true
    left join lateral (select max(t.checked_on) as on_day from public.tracking_checks t where t.ad_account_id = a.id) c on true
    left join lateral (
      -- Meta says ACTIVE (or WITH_ISSUES while it delivers), Google Ads ENABLED.
      select exists (select 1 from public.ad_campaigns k where k.ad_account_id = a.id and k.priority
                       and upper(k.status) in ('ACTIVE', 'WITH_ISSUES', 'ENABLED')) as runs) w on true
  )
  select f.id, f.brand_id, f.platform, f.owner_id, f.archived_at is not null, f.inr, f.day_now, f.read_to,
         coalesce(f.last_synced_at >= p_now - interval '3 hours', false),
         coalesce(f.read_to = f.day_now - 1, false),
         f.spent, f.captured_at,
         case when f.inr then trunc(f.spent * 100.0 / f.daily_cap, 4) end,
         case when f.inr then f.money end,
         case when not f.inr or f.money is null then null when f.monthly_budget is not null then 'account' else 'plan' end,
         f.planned, f.accounts, f.month1, f.month_spent,
         case when f.days > 0 then f.days end,
         case when f.inr and f.days > 0 then trunc(f.month_spent * 100.0 * f.month_days / (f.money * f.days::numeric), 4) end,
         f.runs, f.on_day,
         case when f.runs then coalesce(f.on_day, (f.created_at at time zone work.time_zone())::date)
                               + alerts.num('tracking_check_due', 'days', 7)::int end
  from facts f;
$$;
comment on function private.ads_state(timestamptz, uuid[]) is
  'P3-T04: what is known of each ad account now: days read, spend against the cap, the month''s pace, the tracking check. Read by the ads alert rules and public.ads_accounts. Owner only.';

create function public.ads_accounts(p_brand_id uuid default null)
  returns table (ad_account_id uuid, today date, last_day date, fresh boolean, up_to_date boolean, spend_today bigint, spend_at timestamptz,
                 cap_pct numeric, budget bigint, budget_from text, plan_amount bigint, platform_accounts int, month_spend bigint,
                 pace_days int, pace_pct numeric, needs_check boolean, last_check_on date, next_check_on date, cap_state text, pace_state text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.ad_account_id, s.today, s.last_day, s.fresh, s.up_to_date, s.spend_today, s.spend_at, s.cap_pct, s.budget, s.budget_from,
         s.plan_amount, s.platform_accounts, s.month_spend, s.pace_days, s.pace_pct, s.needs_check, s.last_check_on, s.next_check_on,
         -- The limits of the alerts ad_spend_cap and budget_pacing_off, so that the page and an alert never disagree.
         case when s.cap_pct >= alerts.num('ad_spend_cap', 'over_pct', 100) then 'over'
              when s.cap_pct >= alerts.num('ad_spend_cap', 'warn_pct', 85) then 'near' end,
         case when s.pace_days >= 5 and s.pace_pct < alerts.num('budget_pacing_off', 'low_pct', 80) then 'slow'
              when s.pace_days >= 5 and s.pace_pct > alerts.num('budget_pacing_off', 'high_pct', 110) then 'fast' end
  from private.ads_state(now(), array(select a.id from public.ad_accounts a
                                      where (p_brand_id is null or a.brand_id = p_brand_id)
                                        and public.can_see_brand_work(a.brand_id, 'performance_ads'))) s;
$$;
comment on function public.ads_accounts(uuid) is
  'P3-T04: today''s spend against the cap (near, over), the month''s pace (slow, fast) and the tracking check of every ad account the caller may read (as ad_accounts_select), of one brand when given.';

-- Sums over whole days, for one account's campaigns or for every account the caller may read. The page divides sum by
-- sum (G-11) and never sees a day's ratio. Periods, in the account's own days: yesterday, last_7 and last_30 (up to
-- yesterday), month (the 1st to yesterday).
--   complete   every day of the period was read. When false every sum is empty: a part would look like the whole (G-10).
--              Before the first nightly read is finished not even yesterday is sure: the hourly job reads from the day
--              the account came in.
--   a sum      0 when nothing ran; empty when a day of it is not known (not in rupees, or no such number)
-- A campaign that did not run in a period has no row for it.
create function public.ads_totals(p_brand_id uuid default null, p_ad_account_id uuid default null, p_by_campaign boolean default false)
  returns table (ad_account_id uuid, campaign_id uuid, period text, first_day date, last_day date, complete boolean, spend bigint,
                 impressions bigint, clicks bigint, results numeric, leads numeric, purchases numeric, revenue bigint)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_by_campaign and p_ad_account_id is null then
    raise exception using errcode = '22023', message = 'ads_totals: campaigns are for one account';
  end if;
  return query
  with a as materialized (
    select x.id, (now() at time zone x.time_zone)::date - 1 as yesterday, x.history_read_at is not null as history,
           (x.last_synced_at at time zone x.time_zone)::date - 1 as read_to, coalesce(x.currency = 'INR', false) as inr
    from public.ad_accounts x
    where (p_brand_id is null or x.brand_id = p_brand_id) and (p_ad_account_id is null or x.id = p_ad_account_id)
      and public.can_see_brand_work(x.brand_id, 'performance_ads')
  ), w as (
    select a.*, v.name, v.start, coalesce(a.read_to >= a.yesterday and a.history and v.start <= a.yesterday, false) as whole
    from a cross join lateral (values ('yesterday', a.yesterday), ('last_7', a.yesterday - 6), ('last_30', a.yesterday - 29),
                                      ('month', date_trunc('month', a.yesterday + 1)::date)) v(name, start)
  )
  select w.id, m.campaign_id, w.name, w.start, w.yesterday, w.whole,
         case when w.whole and w.inr and count(m.id) = count(m.spend) then coalesce(sum(m.spend), 0) end::bigint,
         case when w.whole and count(m.id) = count(m.impressions) then coalesce(sum(m.impressions), 0) end::bigint,
         case when w.whole and count(m.id) = count(m.clicks) then coalesce(sum(m.clicks), 0) end::bigint,
         case when w.whole and count(m.id) = count(m.results) then coalesce(sum(m.results), 0) end,
         case when w.whole and count(m.id) = count(m.leads) then coalesce(sum(m.leads), 0) end,
         case when w.whole and count(m.id) = count(m.purchases) then coalesce(sum(m.purchases), 0) end,
         case when w.whole and w.inr and count(m.id) = count(m.revenue) then coalesce(sum(m.revenue), 0) end::bigint
  from w left join public.ad_metrics_daily m on m.ad_account_id = w.id and m.date between w.start and w.yesterday
                                            and (m.campaign_id is not null) = p_by_campaign
  where not p_by_campaign or m.id is not null
  group by w.id, m.campaign_id, w.name, w.start, w.yesterday, w.whole, w.inr;
end $$;
comment on function public.ads_totals(uuid, uuid, boolean) is
  'P3-T04: sums of ad_metrics_daily over yesterday, the last 7 and 30 days and the month so far, per ad account the caller may read, or per campaign of one account. Empty when a day of the period was not read or a number is not known, never a part (G-10, G-11).';

-- ---- who may call what --------------------------------------------------------------------------------
revoke all on function private.ad_account_rules(), private.ads_evidence(), private.ads_state(timestamptz, uuid[])
  from public, anon, authenticated, service_role;
revoke all on function public.can_set_ad_limits(uuid), public.set_ad_account_archived(uuid, boolean), public.ads_accounts(uuid),
  public.ads_totals(uuid, uuid, boolean) from public, anon;
grant execute on function public.can_set_ad_limits(uuid), public.set_ad_account_archived(uuid, boolean), public.ads_accounts(uuid),
  public.ads_totals(uuid, uuid, boolean) to authenticated;
revoke all on function public.ads_sync_targets(text) from public, anon, authenticated;
grant execute on function public.ads_sync_targets(text) to service_role;
