-- P2-T04 (1 of 2): SOW lines and monthly deliverables (docs/02 F6).
--
--   Section A  Columns (spec first, G-03): the link of a task and a content item to its SOW line; the Team
--              Lead's correction apart from the count.
--   Section B  Which SOW version is in force, on which days, and which lines a month plans.
--   Section C  Delivered: counted from linked work, never typed.
--   Section D  Opening a month: deliverables.open_month(), and its job.
--   Section E  Linking work to a line; the correction; the column guards.
--   Section F  What the pages read: brand_deliverables(), sow_lines_to_link().
--
-- How a month works
--   * One row per line of a SOW version that is in force on at least one day of the month, for a brand that is
--     active, onboarding or on notice. A version is in force from the later of its start and its signing, to its end
--     or the day before the next signed version of the same deal takes over; for a brand on notice (or gone) no
--     longer than its last day, see deliverables.last_day().
--   * planned_qty is the line's quantity for a full month. It is never pro-rated (docs/02 F6 pro-rates only what
--     the alert compares with). What is expected by a day is deliverables.expected(): the working days the
--     version has run, of the month's working days. So a SOW that starts, ends or is replaced during a month is
--     only asked for the days it ran, and the old and the new version each keep their own row. Days the brand was
--     paused do not count.
--   * Work counts once, on the line it names, in the month (India time) it happened: content when it was
--     published, a studio item when it was delivered, a task when it was closed. Work that is reopened,
--     cancelled, unpublished, linked to another line or moved to another brand no longer counts where it did;
--     finished again, it counts in the month it was finished again.
--   * A studio item and the posts made from it on the same line are one group. The group counts as many as it has
--     published posts, and at least 1 once the item is delivered: of its dates the earliest ones count. So a
--     delivered item with one later post counts once, in the earlier month; with three posts it counts three.
--   * A line without a plan that month (a replaced version, delivered late) has a row with planned_qty 0 when
--     there is work for it, so the work is not lost.

create schema deliverables;
comment on schema deliverables is 'P2-T04: the monthly deliverables (docs/02 F6). Owner only.';
revoke all on schema deliverables from public;

-- =====================================================================================================
-- A. Columns
-- =====================================================================================================
alter table public.content_items add column sow_item_id uuid;
alter table public.content_items add foreign key (sow_item_id) references public.sow_items(id);
create index on public.content_items (sow_item_id);
comment on column public.content_items.sow_item_id is 'SOW line it delivers [filled by: emp, tl]';

alter table public.tasks add column sow_item_id uuid;
alter table public.tasks add foreign key (sow_item_id) references public.sow_items(id);
create index on public.tasks (sow_item_id);
comment on column public.tasks.sow_item_id is 'SOW line it delivers [filled by: tl, am]';

alter table public.monthly_deliverables
  add column correction_qty numeric,
  add column correction_note text,
  add column corrected_by uuid,
  add column corrected_at timestamptz;
alter table public.monthly_deliverables add foreign key (corrected_by) references public.people(id);
create index on public.monthly_deliverables (corrected_by);
-- The range also refuses NaN and Infinity.
alter table public.monthly_deliverables
  add constraint monthly_deliverables_correction_range check (correction_qty between -100000 and 100000);
comment on table public.monthly_deliverables is 'Planned vs delivered per SOW line per month. delivered_qty is counted from linked work; the Team Lead''s correction is a separate number.';
comment on column public.monthly_deliverables.planned_qty is 'From the SOW line; 0 when the line is not planned this month [filled by: sys]';
comment on column public.monthly_deliverables.delivered_qty is 'Counted from linked work: content published, studio items delivered, tasks closed [filled by: sys]';
comment on column public.monthly_deliverables.correction_qty is 'The Team Lead''s correction, added to the count; can be negative [filled by: tl]';
comment on column public.monthly_deliverables.correction_note is 'Why the count is corrected; required with a correction [filled by: tl]';
comment on column public.monthly_deliverables.corrected_by is 'Who corrected it [filled by: sys]';
comment on column public.monthly_deliverables.corrected_at is 'When [filled by: sys]';

-- =====================================================================================================
-- B. The version in force, and the lines of a month
-- =====================================================================================================
create function deliverables.month_of(p_day date) returns date
  language sql immutable set search_path = public, pg_temp as $$
  select date_trunc('month', p_day::timestamp)::date;
$$;

create function deliverables.in_force(p_sow uuid) returns daterange
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
           when v.from_day is null or v.to_day < v.from_day
                or (v.status = 'superseded' and v.next_day is null) then 'empty'::daterange
           else daterange(v.from_day, v.to_day, '[]')
         end
  from (select s.status, greatest(s.start_on, s.signed_on) as from_day, n.next_day,
               least(s.end_on, n.next_day - 1) as to_day
        from public.sows s
        left join lateral (
          -- Later versions of the same deal, as private.after_sows pairs them. One withdrawn before signing
          -- has no signing date.
          select min(greatest(x.start_on, x.signed_on)) as next_day
          from public.sows x
          where x.version > s.version and x.status in ('signed', 'superseded') and x.signed_on is not null
            and (x.opportunity_id = s.opportunity_id
                 or (x.opportunity_id is null and s.opportunity_id is null and x.brand_id = s.brand_id))) n on true
        where s.id = p_sow and s.status in ('signed', 'superseded')) v;
$$;
comment on function deliverables.in_force(uuid) is
  'P2-T04: the days a signed SOW version is in force: from the later of its start and its signing, to its end or the day before the next signed version of the deal takes over. Empty for one that never was; null for one that is not signed.';

-- When a brand's deliveries stop: the last day of a brand on notice, or of one that left. The latest end of its
-- running contracts (active, paused); one of them without an end runs on, so there is no last day. When none runs any
-- more, the latest end of those that ended, so that a contract marked as ended does not open the months again.
-- Without any date: null, until the brand is churned (user decision, 2026-12-26).
create function deliverables.last_day(p_brand uuid) returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) filter (where c.status in ('active', 'paused')) > 0
              then case when bool_or(c.end_on is null) filter (where c.status in ('active', 'paused')) then null
                        else max(c.end_on) filter (where c.status in ('active', 'paused')) end
              else max(c.end_on) filter (where c.status = 'ended') end
  from public.brands b join public.contracts c on c.brand_id = b.id
  where b.id = p_brand and b.status in ('notice', 'churned');
$$;
comment on function deliverables.last_day(uuid) is
  'P2-T04: the last day of a brand on notice (or churned): the latest end_on of its running contracts, else of its ended ones. Null for any other brand, with an open-ended running contract, and without a date.';

-- The days a brand was paused or gone, from the day it was marked so to the day before it went on. brands keeps only
-- today's status.
create table deliverables.brand_stops (
  brand_id uuid not null references public.brands (id) on delete cascade,
  days daterange not null,
  id bigint generated always as identity primary key
);
create index on deliverables.brand_stops (brand_id);
alter table deliverables.brand_stops enable row level security;
revoke all on deliverables.brand_stops from public, anon, authenticated, service_role;
comment on table deliverables.brand_stops is
  'P2-T04: days a brand was paused or churned; they are not asked for (docs/02 F6). Written by deliverables.after_plan_change.';
insert into deliverables.brand_stops (brand_id, days)
select b.id, daterange(private.today(), null) from public.brands b where b.status in ('paused', 'churned');

-- The days a version covers for its brand: in force, but not after the brand's last day.
create function deliverables.period(p_sow uuid) returns daterange
  language sql stable security definer set search_path = public, pg_temp as $$
  select deliverables.in_force(s.id) * daterange(null, deliverables.last_day(s.brand_id), '[]')
  from public.sows s where s.id = p_sow;
$$;

-- Those days without the ones the brand was paused.
create function deliverables.running(p_sow uuid) returns datemultirange
  language sql stable security definer set search_path = public, pg_temp as $$
  select datemultirange(deliverables.period(s.id))
         - coalesce((select range_agg(x.days) from deliverables.brand_stops x where x.brand_id = s.brand_id), '{}')
  from public.sows s where s.id = p_sow;
$$;

-- The lines a month plans, with the quantity of a full month. A line taken off the SOW counts nowhere.
create function deliverables.lines_of(p_month date, p_brand uuid default null)
  returns table (sow_item_id uuid, brand_id uuid, planned_qty numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, s.brand_id, i.quantity_per_month
  from public.sows s
  join public.brands b on b.id = s.brand_id
  join public.sow_items i on i.sow_id = s.id and i.archived_at is null
  where b.status in ('active', 'onboarding', 'notice') and (p_brand is null or b.id = p_brand)
    and s.status in ('signed', 'superseded')
    and deliverables.period(s.id) && daterange(p_month, (p_month + interval '1 month')::date);
$$;

-- What should be delivered by the evening before p_today: the full month's quantity times the working days
-- (company calendar) the version has run this month, of all the month's working days.
create function deliverables.expected(p_planned numeric, p_running datemultirange, p_month date, p_today date) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_running is not null then
           p_planned * coalesce((
             select sum(work.working_days_between(lower(d) - 1, upper(d) - 1))
             from unnest(p_running * datemultirange(daterange(p_month,
                    greatest(p_month, least(p_today, (p_month + interval '1 month')::date))))) d), 0)
           / nullif(work.working_days_between(p_month - 1, (p_month + interval '1 month')::date - 1), 0) end;
$$;
comment on function deliverables.expected(numeric, datemultirange, date, date) is
  'P2-T04: the month''s pro-rated plan (docs/02 F6): planned x working days run so far / working days of the month. Null without a quantity or for a SOW that is not signed.';

-- =====================================================================================================
-- C. Delivered
-- =====================================================================================================
create function deliverables.counted(p_sow_item uuid, p_month date) returns integer
  language sql stable security definer set search_path = public, pg_temp as $$
  with line as (
    select i.id, s.brand_id
    from public.sow_items i join public.sows s on s.id = i.sow_id
    where i.id = p_sow_item and i.archived_at is null and s.status in ('signed', 'superseded')
  ), done as (
    -- Each finished piece with its day, its group (a studio item on this line, or itself) and whether it is a post.
    select coalesce(g.id, c.id) as grp, c.id, work.local_date(c.published_at) as day, true as post
    from line l
    join public.content_items c on c.sow_item_id = l.id and c.brand_id = l.brand_id
    left join public.studio_items g on g.id = c.studio_item_id and g.sow_item_id = l.id and g.brand_id = l.brand_id
    where c.status = 'published' and c.published_at is not null
    union all
    select s.id, s.id, s.delivered_on, false
    from line l join public.studio_items s on s.sow_item_id = l.id and s.brand_id = l.brand_id
    where s.stage = 'delivered' and s.delivered_on is not null
    union all
    select t.id, t.id, work.local_date(t.closed_at), true
    from line l join public.tasks t on t.sow_item_id = l.id and t.brand_id = l.brand_id
    where t.status = 'closed' and t.closed_at is not null
  ), placed as (
    select d.day, row_number() over (partition by d.grp order by d.day, d.post, d.id) as n,
           greatest(1, count(*) filter (where d.post) over (partition by d.grp)) as counts
    from done d
  )
  select count(*)::int from placed p
  where p.n <= p.counts and p.day >= p_month and p.day < (p_month + interval '1 month')::date;
$$;
comment on function deliverables.counted(uuid, date) is
  'P2-T04: the work delivered on a SOW line in a month (India time): content published, studio items delivered, tasks closed. A studio item with its posts on the line counts the greater of 1 and the number of posts, earliest dates first.';

-- Finished work of a line without a date: nobody knows its month, so it counts in none. The page says so.
create function deliverables.undated(p_sow_item uuid) returns integer
  language sql stable security definer set search_path = public, pg_temp as $$
  select ((select count(*) from public.content_items c where c.sow_item_id = p_sow_item and c.status = 'published' and c.published_at is null)
        + (select count(*) from public.studio_items s where s.sow_item_id = p_sow_item and s.stage = 'delivered' and s.delivered_on is null)
        + (select count(*) from public.tasks t where t.sow_item_id = p_sow_item and t.status = 'closed' and t.closed_at is null))::int;
$$;

-- Two people finishing work of one line at the same time take turns, and each counts what the other saved. By line,
-- not by month: a post can change in which month its studio item's group counts.
create function deliverables.lock_line(p_sow_item uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('deliverables:' || p_sow_item, 0));
$$;

create function deliverables.recount(p_sow_item uuid, p_month date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_brand uuid;
  v_planned numeric;
begin
  if p_sow_item is null or p_month is null or p_month > deliverables.month_of(private.today()) then
    return;
  end if;
  perform deliverables.lock_line(p_sow_item);
  n := deliverables.counted(p_sow_item, p_month);
  update public.monthly_deliverables m set delivered_qty = n
  where m.sow_item_id = p_sow_item and m.month = p_month and m.delivered_qty is distinct from n;
  if not found and n > 0 then
    select s.brand_id into v_brand from public.sow_items i join public.sows s on s.id = i.sow_id where i.id = p_sow_item;
    select l.planned_qty into v_planned from deliverables.lines_of(p_month, v_brand) l where l.sow_item_id = p_sow_item;
    if not found then
      v_planned := 0;   -- delivered in a month this line is not planned in
    end if;
    insert into public.monthly_deliverables (brand_id, sow_item_id, month, planned_qty, delivered_qty)
    values (v_brand, p_sow_item, p_month, v_planned, n)
    on conflict (sow_item_id, month) do nothing;
  end if;
end $$;

-- Where and when a row of work counts: its line and month, or nothing.
create function deliverables.place_of(p_table text, p_row jsonb, out sow_item_id uuid, out month date)
  language sql stable set search_path = public, pg_temp as $$
  select (p_row ->> 'sow_item_id')::uuid,
         deliverables.month_of(case
           when p_table = 'content_items' and p_row ->> 'status' = 'published'
             then work.local_date((p_row ->> 'published_at')::timestamptz)
           when p_table = 'studio_items' and p_row ->> 'stage' = 'delivered' then (p_row ->> 'delivered_on')::date
           when p_table = 'tasks' and p_row ->> 'status' = 'closed'
             then work.local_date((p_row ->> 'closed_at')::timestamptz)
         end);
$$;

create function deliverables.after_work() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_lines uuid[];
  v_groups uuid[];
  r record;
begin
  -- The lines first, in one order, so that what follows sees everything saved on them.
  select array_agg(distinct x order by x) into v_lines
  from unnest(array[(n ->> 'sow_item_id')::uuid, (o ->> 'sow_item_id')::uuid]) x where x is not null;
  if v_lines is null then
    return null;
  end if;
  for r in select x from unnest(v_lines) x order by x loop
    perform deliverables.lock_line(r.x);
  end loop;
  v_groups := case tg_table_name
                when 'studio_items' then array[(n ->> 'id')::uuid]
                when 'content_items' then array[(n ->> 'studio_item_id')::uuid, (o ->> 'studio_item_id')::uuid]
              end;
  for r in
    select distinct p.sow_item_id, p.month
    from (select * from deliverables.place_of(tg_table_name, n)
          union all
          select * from deliverables.place_of(tg_table_name, o)
          union all
          -- The other work of the same studio item: which of its dates count may have changed.
          select x.* from public.content_items c, deliverables.place_of('content_items', to_jsonb(c)) x
          where c.studio_item_id = any (v_groups)
          union all
          select x.* from public.studio_items s, deliverables.place_of('studio_items', to_jsonb(s)) x
          where s.id = any (v_groups)) p
    where p.sow_item_id = any (v_lines) and p.month is not null
    order by 1, 2
  loop
    perform deliverables.recount(r.sow_item_id, r.month);
  end loop;
  return null;
end $$;

create trigger deliverables_count after insert or update of status, published_at, sow_item_id, brand_id, studio_item_id
  on public.content_items for each row execute function deliverables.after_work();
create trigger deliverables_count after insert or update of stage, delivered_on, sow_item_id, brand_id
  on public.studio_items for each row execute function deliverables.after_work();
create trigger deliverables_count after insert or update of status, closed_at, sow_item_id, brand_id
  on public.tasks for each row execute function deliverables.after_work();

-- =====================================================================================================
-- D. Opening a month
-- =====================================================================================================
create function deliverables.open_brand(p_brand uuid, p_today date default private.today()) returns integer
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_month date := deliverables.month_of(p_today);
  l record;
  v_new boolean;
  v_opened int := 0;
begin
  -- A version that turns out not to be in force on any day of this month (the next one was signed for an earlier
  -- day) loses its plan. Not for a pause: that only takes days off what is due.
  update public.monthly_deliverables m set planned_qty = 0
  from public.sow_items i
  where i.id = m.sow_item_id and m.month = v_month and (p_brand is null or m.brand_id = p_brand)
    and m.planned_qty is distinct from 0
    and not coalesce(deliverables.period(i.sow_id) && daterange(v_month, (v_month + interval '1 month')::date), false);
  for l in select * from deliverables.lines_of(v_month, p_brand) x order by x.sow_item_id loop
    v_new := null;
    insert into public.monthly_deliverables as m (brand_id, sow_item_id, month, planned_qty, delivered_qty)
    values (l.brand_id, l.sow_item_id, v_month, l.planned_qty, 0)
    on conflict (sow_item_id, month) do update set planned_qty = excluded.planned_qty
      where m.planned_qty is distinct from excluded.planned_qty
    returning xmax = 0 into v_new;
    if v_new then
      v_opened := v_opened + 1;
      perform deliverables.recount(l.sow_item_id, v_month);
    end if;
  end loop;
  return v_opened;
end $$;

-- The job: this month's rows for every brand, then this month's and last month's counts once more. It does
-- nothing the second time. It runs every night, not only on the 1st: pg_cron keeps UTC, where 00:30 IST on
-- the 1st falls on the last day of the month before, and a night it did not run is made good by the next.
create function deliverables.open_month(p_today date default private.today()) returns integer
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_opened int;
  r record;
begin
  v_opened := deliverables.open_brand(null, p_today);
  for r in select m.sow_item_id, m.month from public.monthly_deliverables m
           where m.month >= (deliverables.month_of(p_today) - interval '1 month')::date
             and m.month <= deliverables.month_of(p_today)
           order by 1, 2 loop
    perform deliverables.recount(r.sow_item_id, r.month);
  end loop;
  return v_opened;
end $$;
comment on function deliverables.open_month(date) is
  'P2-T04 (docs/02 F6, the job table): one monthly_deliverables row per line in force this month, with planned_qty; then recounts this and last month. Safe to run again. Returns how many rows it opened.';

-- A SOW signed, or given its brand, during the month, and a brand that becomes active, do not wait for the night.
-- The days a brand is paused or gone are kept here too.
create function deliverables.after_plan_change() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'brands' then
    update deliverables.brand_stops x set days = daterange(lower(x.days), greatest(lower(x.days), private.today()))
    where x.brand_id = new.id and upper_inf(x.days) and not isempty(x.days) and new.status not in ('paused', 'churned');
    if new.status in ('paused', 'churned') and not exists (
         select 1 from deliverables.brand_stops x where x.brand_id = new.id and upper_inf(x.days) and not isempty(x.days)) then
      insert into deliverables.brand_stops (brand_id, days) values (new.id, daterange(private.today(), null));
    end if;
    perform deliverables.open_brand(new.id);
  elsif new.brand_id is not null and new.status in ('signed', 'superseded') then
    perform deliverables.open_brand(new.brand_id);
  end if;
  return null;
end $$;
create trigger deliverables_open after update of status on public.brands
  for each row when (new.status is distinct from old.status) execute function deliverables.after_plan_change();
create trigger deliverables_open_new after insert on public.brands
  for each row when (new.status in ('paused', 'churned')) execute function deliverables.after_plan_change();
create trigger deliverables_open after insert or update of status, brand_id on public.sows
  for each row execute function deliverables.after_plan_change();

create function private.schedule_deliverables_job(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'deliverables job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return 0;
    end if;
    raise exception 'the deliverables job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-deliverables-open-month', '0 19 * * *', $j$select deliverables.open_month()$j$);
  return 1;
end $$;
comment on function private.schedule_deliverables_job(boolean) is
  'P2-T04: schedules kiganto-deliverables-open-month, deliverables.open_month() at 00:30 IST every night (idempotent; staging and production only). postgres only.';
revoke all on function private.schedule_deliverables_job(boolean) from public, anon, authenticated, service_role;
select private.schedule_deliverables_job(true);

-- =====================================================================================================
-- E. Linking work, and the correction
-- =====================================================================================================
create function public.can_link_sow_item(p_brand_id uuid, p_sow_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sow_items i join public.sows s on s.id = i.sow_id
                 where i.id = p_sow_item_id and i.archived_at is null and s.brand_id = p_brand_id
                   and s.status in ('signed', 'superseded')
                   and (public.current_person_id() is null or public.can_see_sow(s.id)));
$$;
comment on function public.can_link_sow_item(uuid, uuid) is
  'P2-T04: work of this brand may name this SOW line: a line of a signed SOW of the same brand that was not taken off, and that the caller can see. Who may change the work is the work''s own rule.';
revoke all on function public.can_link_sow_item(uuid, uuid) from public, anon;
-- service_role too: the trigger below runs as the caller, so a sync that writes posts needs it.
grant execute on function public.can_link_sow_item(uuid, uuid) to authenticated, service_role;

-- After the table's own guards (g comes before s), so a link cleared here is not read as a change by the person.
create function private.sow_line_link() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.brand_id is distinct from old.brand_id
     and new.sow_item_id is not distinct from old.sow_item_id then
    new.sow_item_id := null;   -- moved to another brand: it no longer delivers this one's line
  elsif new.sow_item_id is not null and (tg_op = 'INSERT' or new.sow_item_id is distinct from old.sow_item_id)
        and not public.can_link_sow_item(new.brand_id, new.sow_item_id) then
    raise exception using errcode = '42501', detail = 'sow_line',
      message = 'This SOW line cannot be used for this work. Choose a line of the same brand''s SOW, or leave it empty.';
  end if;
  -- Work counts in the month it was finished, so a move to the end that names no time gets this one, and work
  -- that is taken back loses its time: finished again, it counts in that month (docs/02 F6). A row that is filed
  -- as finished without a time (an import) stays without: nobody knows its month.
  if tg_op = 'UPDATE' then
    if tg_table_name = 'content_items' then
      if new.status = 'published' and old.status is distinct from new.status and new.published_at is null then
        new.published_at := now();
      elsif old.status = 'published' and new.status is distinct from old.status
            and new.published_at is not distinct from old.published_at then
        new.published_at := null;
      end if;
    elsif tg_table_name = 'studio_items' then
      if new.stage = 'delivered' and old.stage is distinct from new.stage and new.delivered_on is null then
        new.delivered_on := work.local_date(now());
      elsif old.stage = 'delivered' and new.stage is distinct from old.stage
            and new.delivered_on is not distinct from old.delivered_on then
        new.delivered_on := null;
      end if;
    elsif new.status = 'closed' and old.status is distinct from new.status and new.closed_at is null then
      new.closed_at := now();
    elsif old.status = 'closed' and new.status is distinct from old.status
          and new.closed_at is not distinct from old.closed_at then
      new.closed_at := null;
    end if;
  end if;
  return new;
end $$;
comment on function private.sow_line_link() is
  'P2-T04: a SOW line on work is one of the same brand; moving the work to another brand takes the link off; finished work has its time, and work taken back has none.';
revoke all on function private.sow_line_link() from public, anon, authenticated, service_role;
create trigger sow_line_link before insert or update on public.content_items
  for each row execute function private.sow_line_link();
create trigger sow_line_link before insert or update on public.studio_items
  for each row execute function private.sow_line_link();
create trigger sow_line_link before insert or update on public.tasks
  for each row execute function private.sow_line_link();

-- Who corrects a line: the Team Lead of the department that delivers it, the one the alert goes to: the line's own
-- department, else its service's. Not also the lead of the service's department, as can_edit_sow_item has it for writing
-- the SOW. And only this month and the one before (India time): older months are closed.
create function public.can_correct_deliverable(p_sow_item_id uuid, p_brand_id uuid, p_month date) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.my_role() = 'team_lead'
       and s.brand_id = p_brand_id
       and coalesce(i.owner_department_id, sv.department_id) = any (public.my_department_ids())
       and p_month >= (date_trunc('month', private.today()::timestamp) - interval '1 month')::date
       and public.can_see_sow(s.id)
    from public.sow_items i
    join public.sows s on s.id = i.sow_id
    join public.services sv on sv.id = i.service_id
    where i.id = p_sow_item_id), false);
$$;
comment on function public.can_correct_deliverable(uuid, uuid, date) is
  'P2-T04: the caller corrects this line''s count for this month: a Team Lead of the department that delivers it, for the running month and the one before.';
revoke all on function public.can_correct_deliverable(uuid, uuid, date) from public, anon, service_role;
grant execute on function public.can_correct_deliverable(uuid, uuid, date) to authenticated;
alter policy monthly_deliverables_update on public.monthly_deliverables
  using ((select public.can_correct_deliverable(sow_item_id, brand_id, month)))
  with check ((select public.can_correct_deliverable(sow_item_id, brand_id, month)));

-- The page's way to save one: only over the values the person saw. A function, because the two texts are compared,
-- and in a web address they could be too long.
create function public.correct_deliverable(p_id uuid, p_correction_qty numeric, p_correction_note text, p_note text, p_seen jsonb)
  returns table (id uuid, correction_qty numeric, correction_note text, note text)
  language sql volatile security invoker set search_path = public, pg_temp as $$
  update public.monthly_deliverables m
  set correction_qty = p_correction_qty, correction_note = p_correction_note, note = p_note
  where m.id = p_id and jsonb_build_array(m.correction_qty, m.correction_note, m.note) = p_seen
  returning m.id, m.correction_qty, m.correction_note, m.note;
$$;
comment on function public.correct_deliverable(uuid, numeric, text, text, jsonb) is
  'P2-T04: saves a correction and the note as the signed-in person (policy and guards apply), if the row still has p_seen: [correction_qty, correction_note, note]. No row: it changed, or it is not theirs.';
revoke all on function public.correct_deliverable(uuid, numeric, text, text, jsonb) from public, anon, service_role;
grant execute on function public.correct_deliverable(uuid, numeric, text, text, jsonb) to authenticated;

-- The correction stands beside the count: recounting never touches it.
create function private.monthly_deliverables_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  new.note := nullif(btrim(new.note), '');
  new.correction_note := nullif(btrim(new.correction_note), '');
  if new.correction_qty = 0 then
    new.correction_qty := null;
  end if;
  if new.correction_qty is null then
    new.correction_note := null;
    new.corrected_by := null;
    new.corrected_at := null;
    return new;
  end if;
  if new.correction_note is null then
    raise exception using errcode = 'P0001', detail = 'correction_note', message = 'Say why the count is corrected.';
  end if;
  if tg_op = 'INSERT' or (new.correction_qty, new.correction_note) is distinct from (old.correction_qty, old.correction_note) then
    if coalesce(new.delivered_qty, 0) + new.correction_qty < 0 then
      raise exception using errcode = 'P0001', detail = 'correction_below_zero',
        message = 'The correction takes away more than was counted.';
    end if;
    new.corrected_by := public.current_person_id();
    new.corrected_at := now();
  end if;
  return new;
end $$;
comment on function private.monthly_deliverables_flow() is
  'P2-T04: a correction has a reason and does not take away more than was counted; who and when are filled in; 0 or empty takes it off.';
revoke all on function private.monthly_deliverables_flow() from public, anon, authenticated, service_role;
create trigger monthly_deliverables_flow before insert or update on public.monthly_deliverables
  for each row execute function private.monthly_deliverables_flow();

-- The column guards: the count is the system's too, and the Team Lead's correction stands beside it. The list belongs to
-- every module, so its two lines are changed where they stand: whatever else it holds by now is kept.
do $$
declare
  v_def text := pg_get_functiondef('private.column_guard_rules()'::regprocedure);
  v_lines constant text[][] := array[
    ['(''monthly_deliverables'', ''system'', null, array[''brand_id'', ''sow_item_id'', ''month'', ''planned_qty''],',
     '(''monthly_deliverables'', ''system'', null, array[''brand_id'', ''sow_item_id'', ''month'', ''planned_qty'', ''delivered_qty'', ''corrected_by'', ''corrected_at''],'],
    ['the monthly job files the line, its month and its planned quantity',
     'the line, its month, its planned quantity and the count of linked work are the system''''s'],
    ['(''monthly_deliverables'', ''roles'', ''team_lead'', array[''delivered_qty'', ''note''],',
     '(''monthly_deliverables'', ''roles'', ''team_lead'', array[''correction_qty'', ''correction_note'', ''note''],'],
    ['the Team Lead corrects the delivered quantity and explains a shortfall',
     'the Team Lead corrects the count and explains a shortfall']];
  i int;
begin
  for i in 1 .. array_length(v_lines, 1) loop
    if position(v_lines[i][1] in v_def) = 0 then
      raise exception 'P2-T04: a monthly_deliverables line of private.column_guard_rules was not found: %', v_lines[i][1];
    end if;
    v_def := replace(v_def, v_lines[i][1], v_lines[i][2]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- F. What the pages read
-- =====================================================================================================
-- Every month row between two months with what it is measured against. The page and the alert rule both read
-- this, so they never disagree. behind: after the 15th of the running month, a line that runs today, of an active or
-- onboarding brand or one on notice, is more than the rule's percentage below the pro-rated plan.
create function deliverables.standing(p_today date, p_from date, p_brand uuid default null)
  returns table (id uuid, brand_id uuid, sow_item_id uuid, month date, sow_id uuid, period daterange,
                 running datemultirange, planned_qty numeric, delivered_qty numeric, correction_qty numeric, total_qty numeric,
                 expected_qty numeric, behind boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, m.brand_id, m.sow_item_id, m.month, s.id, f.period, f.running,
         m.planned_qty, m.delivered_qty, m.correction_qty, t.total, e.expected,
         coalesce(m.month = deliverables.month_of(p_today) and extract(day from p_today) > 15
                  and p_today <@ f.running and b.status in ('active', 'onboarding', 'notice')
                  and t.total < e.expected * (100 - alerts.num('deliverables_behind', 'pct', 20)) / 100, false)
  from public.monthly_deliverables m
  join public.sow_items i on i.id = m.sow_item_id and i.archived_at is null
  join public.sows s on s.id = i.sow_id and s.brand_id = m.brand_id
  join public.brands b on b.id = m.brand_id
  cross join lateral (select deliverables.period(s.id) as period, deliverables.running(s.id) as running) f
  cross join lateral (select greatest(0, coalesce(m.delivered_qty, 0) + coalesce(m.correction_qty, 0)) as total) t
  cross join lateral (select deliverables.expected(m.planned_qty, f.running, m.month, p_today) as expected) e
  where m.month >= p_from and m.month <= deliverables.month_of(p_today) and (p_brand is null or m.brand_id = p_brand);
$$;

-- The brand page's strip and month history. The same readers as monthly_deliverables_select; no prices.
create function public.brand_deliverables(p_brand_id uuid, p_months integer default 6)
  returns table (id uuid, sow_item_id uuid, month date, service text, deliverable text, unit text, department text,
                 sow_version integer, from_day date, to_day date, in_force boolean,
                 planned_qty numeric, delivered_qty numeric, correction_qty numeric, correction_note text,
                 corrected_by_name text, corrected_at timestamptz, note text, expected_qty numeric, behind boolean,
                 can_correct boolean, was_paused boolean, undated integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := private.today();
begin
  if not coalesce(public.my_role() <> 'sales_ops' and public.can_see_brand(p_brand_id), false) then
    raise exception using errcode = '42501', message = 'The deliverables are shown to the people who can open the brand.';
  end if;
  return query
  select x.id, x.sow_item_id, x.month, sv.name, i.deliverable, i.unit, d.name, s.version,
         lower(x.period), upper(x.period) - 1, coalesce(v_today <@ x.period, false),
         x.planned_qty, x.delivered_qty, x.correction_qty, m.correction_note,
         coalesce(p.display_name, p.full_name), m.corrected_at, m.note, round(x.expected_qty, 1), x.behind,
         public.can_correct_deliverable(i.id, m.brand_id, m.month),
         -- Paused on a day of this month that has gone by.
         coalesce(datemultirange(x.period) * datemultirange(daterange(x.month, least(v_today + 1, (x.month + interval '1 month')::date)))
                  && (select range_agg(b.days) from deliverables.brand_stops b where b.brand_id = m.brand_id), false),
         case when x.month = deliverables.month_of(v_today) then deliverables.undated(i.id) else 0 end
  from deliverables.standing(v_today,
         (deliverables.month_of(v_today) - make_interval(months => least(greatest(coalesce(p_months, 6), 1), 24) - 1))::date,
         p_brand_id) x
  join public.monthly_deliverables m on m.id = x.id
  join public.sow_items i on i.id = x.sow_item_id
  join public.sows s on s.id = i.sow_id
  join public.services sv on sv.id = i.service_id
  left join public.departments d on d.id = coalesce(i.owner_department_id, sv.department_id)
  left join public.people p on p.id = m.corrected_by
  -- Not a line whose plan was taken back before anything was done for it.
  where m.planned_qty is distinct from 0 or coalesce(m.delivered_qty, 0) <> 0 or m.correction_qty is not null
  order by x.month desc, coalesce(v_today <@ x.period, false) desc, sv.name, i.deliverable, i.id;
end $$;
comment on function public.brand_deliverables(uuid, integer) is
  'P2-T04: planned, delivered, corrected and expected per SOW line and month for one brand, newest month first. undated: finished work of the line that names no date, so it counts in no month. For everyone who can open the brand but Sales Ops (docs/04 §3 SOW). No prices.';

-- The lines a person may choose on a task or a content or studio item: in force today or later.
create function public.sow_lines_to_link(p_brand_id uuid default null)
  returns table (id uuid, brand_id uuid, deliverable text, service text, quantity_per_month numeric, unit text, sow_version integer)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, s.brand_id, i.deliverable, sv.name, i.quantity_per_month, i.unit, s.version
  from public.sows s
  join public.brands b on b.id = s.brand_id and b.status <> 'churned'
  join public.sow_items i on i.sow_id = s.id and i.archived_at is null
  join public.services sv on sv.id = i.service_id
  where (p_brand_id is null or s.brand_id = p_brand_id) and s.status in ('signed', 'superseded')
    and deliverables.in_force(s.id) && daterange(private.today(), null)
    and public.can_see_sow_row(s.id, s.brand_id, s.opportunity_id)
  order by s.brand_id, sv.name, i.deliverable, s.version, i.id;
$$;
comment on function public.sow_lines_to_link(uuid) is
  'P2-T04: the SOW lines work can name, of the SOWs the caller can see: signed versions in force today or later. can_link_sow_item decides on saving.';

revoke all on function public.brand_deliverables(uuid, integer), public.sow_lines_to_link(uuid) from public, anon, service_role;
grant execute on function public.brand_deliverables(uuid, integer), public.sow_lines_to_link(uuid) to authenticated;
revoke all on all functions in schema deliverables from public, anon, authenticated, service_role;
