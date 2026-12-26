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
--     active or onboarding. A version is in force from the later of its start and its signing, to its end or the
--     day before the next signed version of the same deal takes over.
--   * planned_qty is the line's quantity for a full month. It is never pro-rated (docs/02 F6 pro-rates only what
--     the alert compares with). What is expected by a day is deliverables.expected(): the working days the
--     version has been in force, of the month's working days. So a SOW that starts, ends or is replaced during a
--     month is only asked for the days it ran, and the old and the new version each keep their own row.
--   * Work counts once, on the line it names, in the month (India time) it happened: content when it was
--     published, a studio item when it was delivered, a task when it was closed. Work that is reopened,
--     cancelled, unpublished, linked to another line or moved to another brand no longer counts where it did.
--     A post made from a studio item of the same line is one piece of work: the studio item counts.
--   * A line without a plan that month (a replaced version, delivered late) gets a row with planned_qty 0, so
--     the work is not lost.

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

-- The lines a month plans, with the quantity of a full month. A line taken off the SOW counts nowhere.
create function deliverables.lines_of(p_month date, p_brand uuid default null)
  returns table (sow_item_id uuid, brand_id uuid, planned_qty numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, s.brand_id, i.quantity_per_month
  from public.sows s
  join public.brands b on b.id = s.brand_id
  join public.sow_items i on i.sow_id = s.id and i.archived_at is null
  where b.status in ('active', 'onboarding') and (p_brand is null or b.id = p_brand)
    and s.status in ('signed', 'superseded')
    and deliverables.in_force(s.id) && daterange(p_month, (p_month + interval '1 month')::date);
$$;

-- What should be delivered by the evening before p_today: the full month's quantity times the working days
-- (company calendar) the version has been in force this month, of all the month's working days.
create function deliverables.expected(p_planned numeric, p_in_force daterange, p_month date, p_today date) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_planned * case when d.last_day >= d.first_day
                          then work.working_days_between(d.first_day - 1, d.last_day) else 0 end
         / nullif(work.working_days_between(p_month - 1, (p_month + interval '1 month')::date - 1), 0)
  from (select greatest(p_month, lower(p_in_force)) as first_day,
               least((p_month + interval '1 month')::date - 1, upper(p_in_force) - 1, p_today - 1) as last_day
        where not isempty(p_in_force)) d;
$$;
comment on function deliverables.expected(numeric, daterange, date, date) is
  'P2-T04: the month''s pro-rated plan (docs/02 F6): planned x working days in force so far / working days of the month. Null without a quantity or a period.';

-- =====================================================================================================
-- C. Delivered
-- =====================================================================================================
create function deliverables.counted(p_sow_item uuid, p_month date) returns integer
  language sql stable security definer set search_path = public, pg_temp as $$
  with line as (
    select i.id, s.brand_id, p_month as from_day, (p_month + interval '1 month')::date as to_day
    from public.sow_items i join public.sows s on s.id = i.sow_id
    where i.id = p_sow_item and i.archived_at is null
  )
  select ((select count(*) from line l join public.content_items c on c.sow_item_id = l.id and c.brand_id = l.brand_id
           where c.status = 'published' and work.local_date(c.published_at) >= l.from_day
             and work.local_date(c.published_at) < l.to_day
             -- The same piece of work as its studio item, when that one is delivered on this line too.
             and not exists (select 1 from public.studio_items s
                             where s.id = c.studio_item_id and s.sow_item_id = l.id and s.brand_id = l.brand_id
                               and s.stage = 'delivered' and s.delivered_on is not null))
        + (select count(*) from line l join public.studio_items s on s.sow_item_id = l.id and s.brand_id = l.brand_id
           where s.stage = 'delivered' and s.delivered_on >= l.from_day and s.delivered_on < l.to_day)
        + (select count(*) from line l join public.tasks t on t.sow_item_id = l.id and t.brand_id = l.brand_id
           where t.status = 'closed' and work.local_date(t.closed_at) >= l.from_day
             and work.local_date(t.closed_at) < l.to_day))::int;
$$;
comment on function deliverables.counted(uuid, date) is
  'P2-T04: the work delivered on a SOW line in a month (India time): content published, studio items delivered, tasks closed, each once.';

-- Two people finishing work of one line at the same time take turns, and each counts what the other saved.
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
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('deliverables:' || p_sow_item || ':' || p_month, 0));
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
  r record;
begin
  for r in
    select distinct p.sow_item_id, p.month
    from (select * from deliverables.place_of(tg_table_name, n)
          union all
          select * from deliverables.place_of(tg_table_name, o)
          union all
          -- A studio item that counts, or no longer does, changes whether the posts made from it do.
          select x.* from public.content_items c, deliverables.place_of('content_items', to_jsonb(c)) x
          where tg_table_name = 'studio_items' and c.studio_item_id = (n ->> 'id')::uuid) p
    where p.sow_item_id is not null and p.month is not null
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
create function deliverables.after_plan_change() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'brands' then
    perform deliverables.open_brand(new.id);
  elsif new.brand_id is not null and new.status in ('signed', 'superseded') then
    perform deliverables.open_brand(new.brand_id);
  end if;
  return null;
end $$;
create trigger deliverables_open after update of status on public.brands
  for each row when (new.status is distinct from old.status) execute function deliverables.after_plan_change();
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
                   and (public.current_person_id() is null or public.can_see_sow(s.id)));
$$;
comment on function public.can_link_sow_item(uuid, uuid) is
  'P2-T04: work of this brand may name this SOW line: a line of the same brand that was not taken off, and that the caller can see. Who may change the work is the work''s own rule.';
revoke all on function public.can_link_sow_item(uuid, uuid) from public, anon, service_role;
grant execute on function public.can_link_sow_item(uuid, uuid) to authenticated;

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
  -- Work counts in the month it was finished, so a move to the end that names no time gets this one. A row that
  -- is filed as finished without a time (an import) stays without: nobody knows its month.
  if tg_op = 'UPDATE' then
    if tg_table_name = 'content_items' then
      if new.status = 'published' and old.status is distinct from new.status and new.published_at is null then
        new.published_at := now();
      end if;
    elsif tg_table_name = 'studio_items' then
      if new.stage = 'delivered' and old.stage is distinct from new.stage and new.delivered_on is null then
        new.delivered_on := work.local_date(now());
      end if;
    elsif new.status = 'closed' and old.status is distinct from new.status and new.closed_at is null then
      new.closed_at := now();
    end if;
  end if;
  return new;
end $$;
comment on function private.sow_line_link() is
  'P2-T04: a SOW line on work is one of the same brand; moving the work to another brand takes the link off; work that is finished has its time.';
revoke all on function private.sow_line_link() from public, anon, authenticated, service_role;
create trigger sow_line_link before insert or update on public.content_items
  for each row execute function private.sow_line_link();
create trigger sow_line_link before insert or update on public.studio_items
  for each row execute function private.sow_line_link();
create trigger sow_line_link before insert or update on public.tasks
  for each row execute function private.sow_line_link();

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

-- P1-T20's text (20261224300200_06_triggers_people_r2) with the two monthly_deliverables rows changed. A later
-- migration that redefines it starts from this one.
create or replace function private.column_guard_rules()
  returns table (table_name text, kind text, role text, columns text[], rule text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- brands (docs/04 §3 Brands: AM S W, Finance R; spec filled-by)
    ('brands', 'only', 'account_manager',
     array['slug', 'name', 'legal_name', 'status', 'health', 'health_reason', 'sector_id', 'industry', 'city',
           'website', 'gstin', 'client_since', 'drive_folder_url', 'review_cadence_months', 'notes'],
     'the Account Manager edits the brand''s own fields; kind and account_manager_id are the Head of Sales''s or the Business Head''s, the rest the system''s'),
    ('brands', 'only', 'finance', array['legal_name', 'gstin'],
     'Finance edits only the invoicing fields legal_name and gstin'),
    -- round 3 (QA O-1): the freshness of the health call is stamped (guard_stamp_health); the next review
    -- is computed from the last review meeting (spec @sys).
    ('brands', 'system', null, array['health_updated_at', 'next_review_on'],
     'health_updated_at is stamped when the health call changes and next_review_on is computed from the review meetings'),
    -- contracts (docs/04 §3 Contracts: Finance RW on its own columns; approval through approve_contract)
    ('contracts', 'only', 'finance', array['number', 'gst_rate', 'payment_terms_days'],
     'Finance edits only the contract number, GST rate and payment terms'),
    -- round 3 (QA O-3; decision 5, the spec tags decide): gst_rate and payment_terms_days are @finance.
    ('contracts', 'roles', 'finance', array['gst_rate', 'payment_terms_days'],
     'the GST rate and payment terms are Finance''s'),
    ('contracts', 'system', null, array['approved_by'],
     'the commercial approval is recorded by approve_contract() (Founder or Business Head)'),
    -- proposals (P1-T03 H1; approval through approve_proposal; status rules in guard_proposals)
    ('proposals', 'system', null, array['approved_at', 'approver_id'],
     'the pricing approval is recorded by approve_proposal() (Founder, Business Head or Head of Sales)'),
    ('proposals', 'frozen', null, array['prepared_by'],
     'the preparer is fixed when the proposal is filed (P1-T03 H1)'),
    -- departments (spec: daily_update_fields filled by the Team Lead)
    ('departments', 'only', 'team_lead', array['daily_update_fields'],
     'a Team Lead edits only their department''s daily update fields'),
    -- imports (P1-T04 security R2-L3: the worker's columns)
    ('imports', 'system', null, array['rows_total', 'rows_ok', 'rows_error', 'errors', 'applied_at'],
     'the import worker writes the counts, errors and applied time'),
    ('imports', 'frozen', null, array['sheet', 'file_name'],
     'an upload keeps its sheet and file; cancel it and upload again'),
    -- setup requests (P1-T04 security L-7; round 3 O-1: joiner_setup_id @sys)
    ('setup_requests', 'frozen', null, array['person_id', 'kind', 'scope_id', 'approver_id'],
     'a setup request keeps its person, kind, scope and approver; cancel it and ask again'),
    ('setup_requests', 'system', null, array['joiner_setup_id'],
     'the joiner setup a request came from is recorded by the setup panel''s Create (spec @sys)'),
    -- candidates (P1-T04 security L-6: the hiring Team Lead cannot overwrite the email it cannot read;
    -- round 3 O-1: stage_at stamped by guard_stamp_stage)
    ('candidates', 'only', 'team_lead', array['stage'],
     'a hiring Team Lead moves only the candidate''s stage; the details are Talent''s and HR''s'),
    ('candidates', 'system', null, array['stage_at'], 'stage_at is stamped when the stage moves'),
    -- saved_views (spec: shared @tl)
    ('saved_views', 'roles', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    ('saved_views', 'unset', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    -- meetings (spec: organizer_id @sys; the kind is set by the organiser, the only one meetings_update
    -- lets write once the organiser cannot be re-pointed; round 3: the calendar's columns)
    ('meetings', 'frozen', null, array['organizer_id'],
     'the organiser is fixed when the meeting is booked (only the organiser changes its kind and details)'),
    ('meetings', 'system', null, array['gcal_event_id', 'meet_url'],
     'the calendar event and its Meet link are written by the Google Calendar sync'),
    ('meeting_participants', 'frozen', null, array['response'], 'the response is synced from Google Calendar'),
    -- decisions (spec: owner_id and decided_at @sys; status and decision @founder/bh; decider_id and
    -- decided_at in guard_decisions, status on insert in decisions_insert)
    ('decisions', 'frozen', null, array['owner_id'], 'the person who raised the decision is fixed'),
    ('decisions', 'roles', 'founder,business_head', array['status', 'decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'unset', 'founder,business_head', array['decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'system', null, array['decided_at'], 'decided_at is stamped when the decision is made'),
    -- budget_plans (spec: approved_by @dmh/am)
    ('budget_plans', 'roles', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    ('budget_plans', 'unset', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    -- content_items (spec filled-by; round 3: qc_passed_at stamped, I-3 insert rules in guard_content_items)
    ('content_items', 'roles', 'team_lead', array['owner_id', 'designer_id', 'qc_passed_by', 'publish_correct'],
     'the Team Lead assigns the owner and designer, passes QC and marks a wrong post'),
    ('content_items', 'unset', 'team_lead', array['designer_id', 'qc_passed_by'],
     'the Team Lead names the designer and passes QC'),
    ('content_items', 'roles', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'unset', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'system', null, array['reach', 'engagements', 'qc_passed_at'],
     'reach and engagements are synced from Meta; qc_passed_at is stamped when QC is passed'),
    -- campaign_creators (spec filled-by)
    ('campaign_creators', 'roles', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    ('campaign_creators', 'unset', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    -- round 3 (D-4): the AM's billing columns (spec: invoices brand_id, contract_id, kind, period_month,
    -- status, sent_on @am; every payment column @finance or the CRM sync)
    ('invoices', 'only', 'account_manager', array['brand_id', 'contract_id', 'kind', 'period_month', 'status', 'sent_on'],
     'the Account Manager edits only the invoice''s brand, contract, kind, month, status and sent date; the amounts are Finance''s'),
    ('invoices', 'system', null, array['external_id'], 'the Finance Invoice id is written by the CRM sync'),
    ('payments', 'writers', 'finance', array['*'],
     'payments are recorded by Finance (or the CRM sync), never by the Account Manager'),
    -- P2-T04 (docs/02 F6): the count is the system's too; the Team Lead's correction stands beside it.
    ('monthly_deliverables', 'system', null, array['brand_id', 'sow_item_id', 'month', 'planned_qty', 'delivered_qty', 'corrected_by', 'corrected_at'],
     'the line, its month, its planned quantity and the count of linked work are the system''s'),
    ('monthly_deliverables', 'roles', 'team_lead', array['correction_qty', 'correction_note', 'note'],
     'the Team Lead corrects the count and explains a shortfall'),
    -- round 3 (D-4): role_profiles.home_page is the Portal Admin's (spec @admin); the role is the key.
    ('role_profiles', 'only', 'portal_admin', array['home_page'], 'the Portal Admin edits only the home page layout'),
    ('role_profiles', 'roles', 'portal_admin', array['home_page'], 'the home page layout is the Portal Admin''s'),
    ('role_profiles', 'frozen', null, array['role'], 'one row per role'),
    -- P1-T20 round 2 (QA P1-T20 L-2; spec @founder/bh): the KPIs a role is measured on are the Founder's
    -- and the Business Head's; HR edits the steps and checklists (docs/02 F27).
    ('role_profiles', 'roles', 'founder,business_head', array['default_kpi_codes'],
     'the KPIs on a role''s scorecard are chosen by the Founder or the Business Head'),
    -- round 3 (D-4): synced rows keep their synced columns; people change only the local fields
    ('ad_accounts', 'system', null, array['last_synced_at', 'last_error'], 'written by the platform sync'),
    ('ad_accounts', 'frozen', null, array['name', 'currency', 'connection_status'],
     'synced from the platform (connecting an account is approved by its own RPC)'),
    ('ad_campaigns', 'only', '*', array['planned_launch_on', 'priority'],
     'a synced campaign: people set only the planned launch date and the priority'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): priority is @tl.
    ('ad_campaigns', 'roles', 'team_lead', array['priority'],
     'only the Team Lead marks a priority campaign (for the tracking checks)'),
    ('ad_creatives', 'only', '*', array['studio_item_id'],
     'a synced creative: people only link the studio item it was made from'),
    ('social_accounts', 'system', null, array['last_synced_at'], 'written by the platform sync'),
    ('social_accounts', 'frozen', null, array['external_id', 'connection_status'], 'synced from the platform'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): current_position is @integ.gsc/emp, so a person
    -- who edits the keyword may type a position by hand (a site without Search Console); the freshness
    -- date stays the sync's.
    ('seo_keywords', 'system', null, array['last_checked_on'], 'written by the Search Console sync'),
    ('competitor_snapshots', 'frozen', null, array['captured_on', 'active_ads_meta', 'active_ads_google'],
     'a snapshot keeps its date and the ad library counts; take a new snapshot')
$$;
comment on function private.column_guard_rules() is
  'P1-T04b, P1-T07, P1-T20, P2-T04: the column limits by table and role (only / frozen / system / roles / unset / writers), read by private.guard_columns.';
revoke all on function private.column_guard_rules() from public, anon, authenticated;
grant execute on function private.column_guard_rules() to authenticated;

-- =====================================================================================================
-- F. What the pages read
-- =====================================================================================================
-- Every month row between two months with what it is measured against. The page and the alert rule both read
-- this, so they never disagree. behind: after the 15th of the running month, a line in force today of an active
-- or onboarding brand is more than the rule's percentage below the pro-rated plan.
create function deliverables.standing(p_today date, p_from date, p_brand uuid default null)
  returns table (id uuid, brand_id uuid, sow_item_id uuid, month date, sow_id uuid, in_force daterange,
                 planned_qty numeric, delivered_qty numeric, correction_qty numeric, total_qty numeric,
                 expected_qty numeric, behind boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, m.brand_id, m.sow_item_id, m.month, s.id, f.days,
         m.planned_qty, m.delivered_qty, m.correction_qty, t.total, e.expected,
         coalesce(m.month = deliverables.month_of(p_today) and extract(day from p_today) > 15
                  and p_today <@ f.days and b.status in ('active', 'onboarding')
                  and t.total < e.expected * (100 - alerts.num('deliverables_behind', 'pct', 20)) / 100, false)
  from public.monthly_deliverables m
  join public.sow_items i on i.id = m.sow_item_id and i.archived_at is null
  join public.sows s on s.id = i.sow_id
  join public.brands b on b.id = m.brand_id
  cross join lateral (select deliverables.in_force(s.id) as days) f
  cross join lateral (select greatest(0, coalesce(m.delivered_qty, 0) + coalesce(m.correction_qty, 0)) as total) t
  cross join lateral (select deliverables.expected(m.planned_qty, f.days, m.month, p_today) as expected) e
  where m.month >= p_from and m.month <= deliverables.month_of(p_today) and (p_brand is null or m.brand_id = p_brand);
$$;

-- The brand page's strip and month history. The same readers as monthly_deliverables_select; no prices.
create function public.brand_deliverables(p_brand_id uuid, p_months integer default 6)
  returns table (id uuid, sow_item_id uuid, month date, service text, deliverable text, unit text, department text,
                 sow_version integer, from_day date, to_day date, in_force boolean,
                 planned_qty numeric, delivered_qty numeric, correction_qty numeric, correction_note text,
                 corrected_by_name text, corrected_at timestamptz, note text, expected_qty numeric, behind boolean,
                 can_correct boolean)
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
         lower(x.in_force), upper(x.in_force) - 1, coalesce(v_today <@ x.in_force, false),
         x.planned_qty, x.delivered_qty, x.correction_qty, m.correction_note,
         coalesce(p.display_name, p.full_name), m.corrected_at, m.note, round(x.expected_qty, 1), x.behind,
         coalesce(public.my_role() = 'team_lead' and public.can_edit_sow_item(i.id), false)
  from deliverables.standing(v_today,
         (deliverables.month_of(v_today) - make_interval(months => least(greatest(coalesce(p_months, 6), 1), 24) - 1))::date,
         p_brand_id) x
  join public.monthly_deliverables m on m.id = x.id
  join public.sow_items i on i.id = x.sow_item_id
  join public.sows s on s.id = i.sow_id
  join public.services sv on sv.id = i.service_id
  left join public.departments d on d.id = coalesce(i.owner_department_id, sv.department_id)
  left join public.people p on p.id = m.corrected_by
  order by x.month desc, coalesce(v_today <@ x.in_force, false) desc, sv.name, i.deliverable, i.id;
end $$;
comment on function public.brand_deliverables(uuid, integer) is
  'P2-T04: planned, delivered, corrected and expected per SOW line and month for one brand, newest month first. For everyone who can open the brand but Sales Ops (docs/04 §3 SOW). No prices.';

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
