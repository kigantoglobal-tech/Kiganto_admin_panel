-- P3-T10: competitors, the weekly count of their ads, recommendations and budget plans (docs/02 F23).
--
--   A. Columns and keys (spec, G-03): competitors.archived_at/by, budget_plans.approved_at; one active
--      competitor per name and brand, names compared as brand names are; one snapshot per competitor and week.
--   B. The words of a recommendation, the ad library ids and the counts have a plain form, for every writer.
--   C. Archive a competitor and bring it back (never delete, G-02), only through set_competitor_archived().
--   D. Snapshots: captured_on is the Monday of the week. save_competitor_snapshot() writes this week's counts,
--      over what the person was shown only, and only in the week they were shown. The column guard refuses any
--      other change of a count, and a signed-in person never moves a snapshot to another competitor.
--   E. private.open_competitor_snapshots(), Monday 06:00 IST: this week's empty row for each competitor. It
--      calls nothing outside (G-12, docs/08): people count from the two public ad libraries.
--   F. Budget plans: a visible reason for every share, shares of exactly 100%, amounts in paise worked out
--      here so that they add up to the total. A change of the plan makes it a draft again. Approval only
--      through approve_budget_plan(), over the version the approver was shown.
-- No policy is added, changed or dropped. docs/04 §3 has no row for these tables: who writes is
-- can_edit_insight and can_edit_competitor (P1-T04), who approves is the spec's (budget_plans.approved_by).
-- private.schedule_kiganto_jobs and private.column_guard_rules are not redefined.

-- ---- A ----------------------------------------------------------------------------------------------
alter table public.competitors add column archived_at timestamptz, add column archived_by uuid;
alter table public.budget_plans add column approved_at timestamptz;
comment on column public.competitors.name is 'Competitor. A brand has each one once while it is not archived, compared as brand names are [filled by: am, tl]';
comment on column public.competitors.archived_at is 'When the competitor was archived (kept, never deleted, with its snapshots). It gets no new snapshots [filled by: sys]';
comment on column public.competitors.archived_by is 'Who archived it [filled by: sys]';
comment on column public.competitor_snapshots.captured_on is 'Monday of the week counted, one row per competitor and week [filled by: sys]';
comment on column public.competitor_snapshots.active_ads_meta is 'Active Meta ads; empty means not counted, 0 means none [filled by: integ.adlibrary, emp]';
comment on column public.competitor_snapshots.active_ads_google is 'Active Google ads; empty means not counted, 0 means none [filled by: integ.adlibrary, emp]';
comment on column public.budget_plans.splits is '[{channel, share_pct, amount_paise, reason}] summing to 100; the database works out amount_paise [filled by: am, tl]';
comment on column public.budget_plans.status is 'draft, approved. A change of the plan makes it a draft again [filled by: am, tl, dmh]';
comment on column public.budget_plans.approved_at is 'When it was approved [filled by: sys]';
alter table public.competitors add foreign key (archived_by) references public.people(id);
create index on public.competitors (archived_by);
-- "Nike", "nike" and "Nike " are one competitor (private.brand_name_key, P2-T10).
create unique index competitors_name_once on public.competitors (brand_id, private.brand_name_key(name))
  where archived_at is null;
alter table public.competitor_snapshots add unique nulls not distinct (competitor_id, captured_on);

-- ---- B ----------------------------------------------------------------------------------------------
alter table public.competitors
  add constraint competitors_name_given check (private.visible_text(name) is not null and char_length(name) <= 200),
  add constraint competitors_meta_page_id_form check (meta_page_id ~ '^[0-9]{5,20}$'),
  add constraint competitors_google_advertiser_id_form check (google_advertiser_id ~ '^AR[0-9]{10,30}$');
alter table public.competitor_snapshots
  -- The upper bounds also refuse NaN.
  add constraint competitor_snapshots_counts check (
    active_ads_meta between 0 and 1000000 and active_ads_google between 0 and 1000000 and posts_per_week between 0 and 10000),
  add constraint competitor_snapshots_notes check (
    char_length(differentiators) <= 2000 and char_length(array_to_string(main_formats || channels, ',')) <= 2000);
alter table public.recommendations
  add constraint recommendations_text_given check (private.visible_text(text) is not null and char_length(text) <= 2000),
  add constraint recommendations_source_known check (source in ('competitor', 'performance', 'client', 'other')),
  add constraint recommendations_status_known check (status is not null and status in ('open', 'accepted', 'done', 'rejected'));

-- ---- C ----------------------------------------------------------------------------------------------
-- As in 20261225100000; only the message no longer names the two functions of contacts and links.
create or replace function private.archive_columns() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.archived_at is not null or new.archived_by is not null then
      raise exception using errcode = '42501', message = 'A new record cannot be archived already';
    end if;
  elsif (new.archived_at, new.archived_by) is distinct from (old.archived_at, old.archived_by) then
    raise exception using errcode = '42501',
      message = 'Archive and bring back with the record''s own function (set_brand_contact_archived, set_brand_link_archived, set_competitor_archived)';
  elsif old.archived_at is not null then
    raise exception using errcode = '22023', message = 'This is archived. Bring it back before you change it';
  end if;
  return new;
end $$;
comment on function private.archive_columns() is
  'P2-T10, P3-T10: archived_at and archived_by are written only by the archive functions, and an archived contact, link or competitor is not edited; signed-in callers only.';
create trigger archive_columns before insert or update on public.competitors
  for each row execute function private.archive_columns();

create function public.set_competitor_archived(p_competitor_id uuid, p_archived boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v public.competitors;
begin
  select * into v from public.competitors c where c.id = p_competitor_id for update;
  if v.id is null or not coalesce(public.can_edit_insight(v.brand_id), false) then
    raise exception using errcode = '42501', message = 'You cannot change this competitor';
  end if;
  if p_archived is null then
    raise exception using errcode = '22023', message = 'Say whether to archive the competitor or bring it back';
  end if;
  if p_archived <> (v.archived_at is not null) then
    update public.competitors
    set archived_at = case when p_archived then now() end,
        archived_by = case when p_archived then public.current_person_id() end
    where id = v.id;
  end if;
end $$;
comment on function public.set_competitor_archived(uuid, boolean) is
  'P3-T10: archives a competitor or brings it back (can_edit_insight only). Its snapshots stay.';

-- ---- D ----------------------------------------------------------------------------------------------
create function private.this_monday() returns date
  language sql stable set search_path = public, pg_temp as $$
  select date_trunc('week', work.local_date(now()))::date;
$$;
comment on function private.this_monday() is 'P3-T10: the Monday of the current week in India.';

-- Fires after guard_columns (name order).
create function private.snapshot_week() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and new.competitor_id is distinct from old.competitor_id then
      raise exception using errcode = '42501', message = 'A snapshot stays with its competitor';
    end if;
    if exists (select 1 from public.competitors c where c.id = new.competitor_id and c.archived_at is not null) then
      raise exception using errcode = '22023', message = 'This is archived. Bring it back before you change it';
    end if;
  end if;
  if current_user = 'authenticated' and tg_op = 'INSERT' then
    new.captured_on := private.this_monday();  -- spec @sys: nobody dates a count themselves
  else
    new.captured_on := date_trunc('week', new.captured_on)::date;
  end if;
  -- An empty list or a blank note is nothing filled in, for the page and for save_competitor_snapshot alike.
  new.main_formats := nullif(array_remove(new.main_formats, null), '{}');
  new.channels := nullif(array_remove(new.channels, null), '{}');
  new.differentiators := private.visible_text(new.differentiators);
  return new;
end $$;
comment on function private.snapshot_week() is
  'P3-T10: for every writer, competitor_snapshots.captured_on is the Monday of its week, and an empty list or a blank note is null. What a signed-in person adds is always this week''s; they never move a snapshot to another competitor, or add or change one of an archived competitor.';
create trigger snapshot_week before insert or update on public.competitor_snapshots
  for each row execute function private.snapshot_week();

-- What a person saw: the version (updated_at) of this week's counts, or null when nobody has filled
-- anything in. The empty row of the Monday job is "nothing filled in" too, so it makes no open form old.
create function public.save_competitor_snapshot(
  p_competitor_id uuid, p_active_ads_meta int, p_active_ads_google int, p_main_formats text[], p_channels text[],
  p_posts_per_week numeric, p_differentiators text, p_week date, p_seen timestamptz) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_competitor public.competitors;
  v_formats text[] := nullif(array_remove(p_main_formats, null), '{}');
  v_channels text[] := nullif(array_remove(p_channels, null), '{}');
  v_different text := private.visible_text(p_differentiators);
  v_version timestamptz;
begin
  -- One save at a time per competitor, also while the week has no row yet.
  select * into v_competitor from public.competitors c where c.id = p_competitor_id for no key update;
  if v_competitor.id is null or not coalesce(public.can_edit_competitor(p_competitor_id), false) then
    raise exception using errcode = '42501', message = 'You cannot count this competitor''s ads';
  end if;
  if v_competitor.archived_at is not null then
    raise exception using errcode = '22023', message = 'This is archived. Bring it back before you change it';
  end if;
  if p_week is distinct from private.this_monday() then
    -- Counted for the week on the page, which is over.
    raise exception using errcode = '22023', message = 'A new week has started since this page was opened';
  end if;
  if num_nonnulls(p_active_ads_meta, p_active_ads_google, v_formats, v_channels, p_posts_per_week, v_different) = 0 then
    raise exception using errcode = '22023', message = 'Fill in at least one count or note';
  end if;
  select s.updated_at into v_version from public.competitor_snapshots s
  where s.competitor_id = p_competitor_id and s.captured_on = private.this_monday()
    and num_nonnulls(s.active_ads_meta, s.active_ads_google, s.main_formats, s.channels, s.posts_per_week, s.differentiators) > 0;
  if v_version is distinct from p_seen then
    raise exception using errcode = '22023', message = 'These counts were changed after this page was opened';
  end if;
  insert into public.competitor_snapshots as s
    (competitor_id, captured_on, active_ads_meta, active_ads_google, main_formats, channels, posts_per_week, differentiators)
  values (p_competitor_id, private.this_monday(), p_active_ads_meta, p_active_ads_google, v_formats, v_channels,
          p_posts_per_week, v_different)
  on conflict (competitor_id, captured_on) do update
  set active_ads_meta = excluded.active_ads_meta, active_ads_google = excluded.active_ads_google,
      main_formats = excluded.main_formats, channels = excluded.channels,
      posts_per_week = excluded.posts_per_week, differentiators = excluded.differentiators
  returning s.updated_at into v_version;
  return v_version;
end $$;
comment on function public.save_competitor_snapshot(uuid, int, int, text[], text[], numeric, text, date, timestamptz) is
  'P3-T10: this week''s counts and notes for a competitor (can_edit_competitor only). An empty value means not counted, never 0. p_week is the Monday the person was shown; refused in another week. Refused when the counts were changed after p_seen (the updated_at shown; null: nothing was filled in). Returns the new updated_at.';

-- ---- E ----------------------------------------------------------------------------------------------
create function private.open_competitor_snapshots() returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  insert into public.competitor_snapshots (competitor_id, captured_on)
  select c.id, private.this_monday()
  from public.competitors c join public.brands b on b.id = c.brand_id
  where c.archived_at is null and b.status <> 'churned'
  on conflict (competitor_id, captured_on) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
comment on function private.open_competitor_snapshots() is
  'P3-T10 (docs/02 jobs, competitors.snapshot): this week''s empty snapshot for every competitor that is not archived, of brands that have not left. Safe to repeat: a week that has a row is left alone. Returns the rows added. Owner only (pg_cron).';

-- Its own function, so private.schedule_kiganto_jobs (20261225082000) is not redefined. pg_cron is UTC:
-- Monday 00:30 UTC = Monday 06:00 IST.
create function private.schedule_competitor_job(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'competitor job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return 0;
    end if;
    raise exception 'the competitor job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-competitor-snapshots', '30 0 * * 1', $j$select private.open_competitor_snapshots()$j$);
  return 1;
end $$;
comment on function private.schedule_competitor_job(boolean) is
  'P3-T10: schedules kiganto-competitor-snapshots, private.open_competitor_snapshots() on Monday at 06:00 IST (idempotent; staging and production only). postgres only.';
select private.schedule_competitor_job(true);

-- ---- F ----------------------------------------------------------------------------------------------
-- The splits as they are stored: trimmed, checked, with amounts that add up to the total. Each amount is
-- rounded down, and the paise left over go one each to the largest remainders, first channel first.
-- web/src/app/(app)/brands/[slug]/_components/BudgetModel.ts shows the same amounts while a plan is typed.
create function private.budget_splits(p_total bigint, p_splits jsonb) returns jsonb
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
declare
  e jsonb;
  v_channel text;
  v_share numeric;
  v_sum numeric := 0;
  v_channels text[] := '{}';
  v_out jsonb;
begin
  if p_total is null or p_total <= 0 then
    raise exception using errcode = '22023', message = 'Enter the budget for the month';
  elsif p_total > 10000000000000 then
    raise exception using errcode = '22023', message = 'The budget is too large';
  end if;
  if jsonb_typeof(p_splits) is distinct from 'array' or p_splits = '[]' then
    raise exception using errcode = '22023', message = 'Add at least one channel';
  elsif jsonb_array_length(p_splits) > 20 then
    raise exception using errcode = '22023', message = 'Keep the plan to 20 channels';
  end if;
  for e in select x.value from jsonb_array_elements(p_splits) x loop
    v_channel := private.visible_text(e ->> 'channel');
    if v_channel is null or char_length(v_channel) > 100 then
      raise exception using errcode = '22023', message = 'Name every channel, in at most 100 characters';
    elsif lower(v_channel) = any (v_channels) then
      raise exception using errcode = '22023', message = 'Each channel is in the plan once';
    end if;
    v_channels := v_channels || lower(v_channel);
    if private.visible_text(e ->> 'reason') is null or char_length(e ->> 'reason') > 1000 then
      raise exception using errcode = '22023', message = 'Give a reason for every share, in at most 1000 characters';
    end if;
    if jsonb_typeof(e -> 'share_pct') is distinct from 'number' then
      raise exception using errcode = '22023', message = 'Give every channel a share above 0%, with at most two decimals';
    end if;
    v_share := (e ->> 'share_pct')::numeric;
    if v_share <= 0 or v_share > 100 or v_share <> round(v_share, 2) then
      raise exception using errcode = '22023', message = 'Give every channel a share above 0%, with at most two decimals';
    end if;
    v_sum := v_sum + v_share;
  end loop;
  if v_sum <> 100 then
    raise exception using errcode = '22023',
      message = format('The shares add up to %s%%. Make them 100%%', trim_scale(v_sum));
  end if;
  -- * 0.01 and not / 100: a division of a large number would round it.
  with s as (
    select x.ordinality as ord, x.value as v, p_total * (x.value ->> 'share_pct')::numeric * 0.01 as exact
    from jsonb_array_elements(p_splits) with ordinality x
  ), r as (
    select s.*, floor(s.exact) as base, row_number() over (order by s.exact - floor(s.exact) desc, s.ord) as place,
           p_total - sum(floor(s.exact)) over () as left_over
    from s
  )
  select jsonb_agg(jsonb_build_object(
           'channel', private.visible_text(r.v ->> 'channel'),
           'share_pct', trim_scale((r.v ->> 'share_pct')::numeric),
           'amount_paise', (r.base + case when r.place <= r.left_over then 1 else 0 end)::bigint,
           'reason', private.visible_text(r.v ->> 'reason')) order by r.ord)
  into v_out from r;
  return v_out;
end $$;
comment on function private.budget_splits(bigint, jsonb) is
  'P3-T10: budget_plans.splits checked and completed: every share has a channel (once) and a reason, the shares make exactly 100%, and amount_paise (worked out here, whatever was sent) adds up to the total.';

-- Fires after guard_columns (name order), which already refuses approved_by to everyone but the two approvers.
create function private.plan_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' then
    if (tg_op = 'INSERT' and (new.status is distinct from 'draft' or num_nonnulls(new.approved_by, new.approved_at) > 0))
       or (tg_op = 'UPDATE' and (new.status, new.approved_by, new.approved_at)
                                is distinct from (old.status, old.approved_by, old.approved_at)) then
      raise exception using errcode = '42501',
        message = 'A budget plan is a draft until approve_budget_plan() approves it';
    end if;
  end if;
  new.month := date_trunc('month', new.month)::date;
  if tg_op = 'INSERT' or (new.brand_id, new.month, new.total, new.splits)
                         is distinct from (old.brand_id, old.month, old.total, old.splits) then
    new.splits := private.budget_splits(new.total, new.splits);
  end if;
  -- An approval is for the plan the approver saw, not for this one.
  if tg_op = 'UPDATE' and (new.brand_id, new.month, new.total, new.splits)
                          is distinct from (old.brand_id, old.month, old.total, old.splits) then
    new.status := 'draft';
    new.approved_by := null;
    new.approved_at := null;
  end if;
  return new;
end $$;
comment on function private.plan_rules() is
  'P3-T10: a budget plan is for a whole month, its splits are checked (private.budget_splits), and any change of brand, month, total or splits makes it a draft again, for every writer. A signed-in person never writes the approval themselves.';
create trigger plan_rules before insert or update on public.budget_plans
  for each row execute function private.plan_rules();
alter table public.budget_plans
  add constraint budget_plans_status_known check (status is not null and status in ('draft', 'approved')),
  add constraint budget_plans_approval_whole check (
    (status = 'approved') = (approved_at is not null) and (approved_at is null) = (approved_by is null));

create function public.can_approve_budget_plan(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('digital_marketing_head', 'account_manager') and public.can_edit_insight(p_brand_id), false);
$$;
comment on function public.can_approve_budget_plan(uuid) is
  'P3-T10 (spec budget_plans.approved_by): the brand''s Account Manager, or the Digital Marketing Head who can open the brand.';

create function public.approve_budget_plan(p_plan_id uuid, p_seen timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v public.budget_plans;
begin
  select * into v from public.budget_plans b where b.id = p_plan_id for update;
  if v.id is null or not public.can_approve_budget_plan(v.brand_id) then
    raise exception using errcode = '42501',
      message = 'A budget plan is approved by the brand''s Account Manager or the Digital Marketing Head';
  end if;
  if v.updated_at is distinct from p_seen then
    raise exception using errcode = '22023', message = 'The plan was changed after this page was opened';
  end if;
  if v.status = 'approved' then
    raise exception using errcode = '22023', message = 'This plan is already approved';
  end if;
  update public.budget_plans
  set status = 'approved', approved_by = public.current_person_id(), approved_at = now()
  where id = v.id;
end $$;
comment on function public.approve_budget_plan(uuid, timestamptz) is
  'P3-T10: approves a budget plan (can_approve_budget_plan only), but only the version the approver was shown (p_seen, its updated_at). A later change makes it a draft again.';

-- ---- who may call what --------------------------------------------------------------------------------
revoke all on function private.this_monday(), private.snapshot_week(), private.open_competitor_snapshots(),
  private.schedule_competitor_job(boolean), private.budget_splits(bigint, jsonb), private.plan_rules()
  from public, anon, authenticated, service_role;
-- The two triggers run as the writer.
grant execute on function private.this_monday(), private.budget_splits(bigint, jsonb) to authenticated, service_role;
revoke all on function public.set_competitor_archived(uuid, boolean), public.can_approve_budget_plan(uuid),
  public.save_competitor_snapshot(uuid, int, int, text[], text[], numeric, text, date, timestamptz),
  public.approve_budget_plan(uuid, timestamptz) from public, anon;
grant execute on function public.set_competitor_archived(uuid, boolean), public.can_approve_budget_plan(uuid),
  public.save_competitor_snapshot(uuid, int, int, text[], text[], numeric, text, date, timestamptz),
  public.approve_budget_plan(uuid, timestamptz) to authenticated;
