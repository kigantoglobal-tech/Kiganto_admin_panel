-- P5 A1: what the new pages need from the database (tools/briefs_this_pc/look-pages.md, section 22).
--
--   A  service_pitches            the pitch log under the cross-sell matrix (Brands)
--   B  handoffs.ad_creative_id    the running ad a handoff asks Studio to replace; public.ad_replacements() reads them
--   C  department_deliverables()  planned and delivered this month, every brand of one team (Content calendar, Studio)
--   D  sales_funnel()             how far the deals came and where they were lost (Sales)
--
-- Nobody reads or writes more than docs/04 §3 gives them (note 24). Results by hour and place are another package (C1).

-- =====================================================================================================
-- A. The pitch log
-- =====================================================================================================
create type public.pitch_outcome as enum ('waiting', 'accepted', 'declined', 'cancelled');

create table public.service_pitches (
  id uuid default gen_random_uuid() primary key,
  brand_id uuid not null,
  department_id uuid not null,
  service_id uuid,
  pitched_by uuid not null,
  pitched_on date default current_date not null,
  outcome public.pitch_outcome default 'waiting' not null,
  outcome_by uuid,
  outcome_at timestamptz,
  note text,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.service_pitches enable row level security;
comment on table public.service_pitches is 'Every time a service was offered to a brand that does not buy it yet, and what came of it (the pitch log under the cross-sell matrix).';
comment on column public.service_pitches.id is 'Primary key [filled by: sys]';
comment on column public.service_pitches.brand_id is 'Brand it was offered to [filled by: sales_head, am]';
comment on column public.service_pitches.department_id is 'Team that would do the work: one column of the matrix [filled by: sales_head, am]';
comment on column public.service_pitches.service_id is 'The one service offered, of that team; empty = its work in general [filled by: sales_head, am]';
comment on column public.service_pitches.pitched_by is 'Who offered it: whoever logs it [filled by: sys]';
comment on column public.service_pitches.pitched_on is 'Day it was offered; not after today [filled by: sales_head, am]';
comment on column public.service_pitches.outcome is 'waiting, accepted, declined, cancelled [filled by: sales_head, am]';
comment on column public.service_pitches.outcome_by is 'Who set the outcome [filled by: sys]';
comment on column public.service_pitches.outcome_at is 'When [filled by: sys]';
comment on column public.service_pitches.note is 'What was offered or answered [filled by: sales_head, am]';
comment on column public.service_pitches.created_at is 'Created [filled by: sys]';
comment on column public.service_pitches.created_by is 'Creator [filled by: sys]';
comment on column public.service_pitches.updated_at is 'Last change [filled by: sys]';
comment on column public.service_pitches.updated_by is 'Last changed by [filled by: sys]';
create unique index on public.service_pitches (brand_id, service_id) where outcome = 'waiting' and service_id is not null;
create unique index on public.service_pitches (brand_id, department_id) where outcome = 'waiting' and service_id is null;
alter table public.service_pitches add foreign key (brand_id) references public.brands(id);
alter table public.service_pitches add foreign key (department_id) references public.departments(id);
alter table public.service_pitches add foreign key (service_id) references public.services(id);
alter table public.service_pitches add foreign key (pitched_by) references public.people(id);
alter table public.service_pitches add foreign key (outcome_by) references public.people(id);
alter table public.service_pitches add foreign key (created_by) references public.people(id);
alter table public.service_pitches add foreign key (updated_by) references public.people(id);
create index on public.service_pitches (brand_id);
create index on public.service_pitches (department_id);
create index on public.service_pitches (service_id);
create index on public.service_pitches (pitched_by);
create index on public.service_pitches (outcome_by);

alter table public.service_pitches add constraint service_pitches_note_length check (char_length(note) <= 2000);

-- Read by whoever reads the brand's fees (docs/04 §3 "Contracts and fees", §6): the rule of public.can_see_brand_fees, as sets.
create policy service_pitches_select on public.service_pitches for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'sales_head', 'finance')
         or brand_id in (select private.reach_managed_brands()));
-- Logged in one's own name by the Founder, the Business Head, the Head of Sales, or the Account Manager of the brand.
create policy service_pitches_insert on public.service_pitches for insert to authenticated
  with check (pitched_by = (select public.current_person_id())
              and ((select private.holds('sales_head')) or (select public.manages_brand(brand_id))));
-- Changed by whoever logged it, as long as they may still log one there, and by the Founder and the Business Head.
create policy service_pitches_update on public.service_pitches for update to authenticated
  using ((select public.is_top())
         or (pitched_by = (select public.current_person_id())
             and ((select private.holds('sales_head')) or (select public.manages_brand(brand_id)))))
  with check ((select public.is_top())
              or (pitched_by = (select public.current_person_id())
                  and ((select private.holds('sales_head')) or (select public.manages_brand(brand_id)))));

create function private.guard_service_pitches() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.pitched_on > private.today() and (tg_op = 'INSERT' or new.pitched_on is distinct from old.pitched_on) then
    raise exception using errcode = '22023', detail = 'pitched_on', message = 'A pitch is logged on or after the day it was made.';
  end if;
  -- The brand is there from the day it was added, or from its first contract when that is older.
  if (tg_op = 'INSERT' or new.pitched_on is distinct from old.pitched_on)
     and exists (select 1 from public.brands b where b.id = new.brand_id and new.pitched_on < least(b.client_since, work.local_date(b.created_at))) then
    raise exception using errcode = '22023', detail = 'pitched_on', message = 'A pitch is not made before the brand came to us.';
  end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.brands b where b.id = new.brand_id and b.kind = 'internal') then
      raise exception using errcode = '22023', detail = 'brand_id', message = 'Our own brands are not pitched to.';
    end if;
    if new.outcome <> 'waiting' or num_nonnulls(new.outcome_by, new.outcome_at) > 0 then
      raise exception using errcode = '42501', message = 'service_pitches: a new pitch waits for its answer';
    end if;
    if not exists (select 1 from public.services s
                   where s.department_id = new.department_id and s.active and (new.service_id is null or s.id = new.service_id)) then
      raise exception using errcode = '22023', detail = 'service_id', message = 'Choose a team that sells a service, and a service of that team.';
    end if;
    return new;
  end if;
  if (new.brand_id, new.department_id, new.service_id, new.pitched_by) is distinct from (old.brand_id, old.department_id, old.service_id, old.pitched_by) then
    raise exception using errcode = '42501',
      message = 'service_pitches: the brand, the service and who pitched it do not change; cancel the pitch and log a new one';
  end if;
  if old.outcome = 'cancelled' then
    raise exception using errcode = '42501', message = 'service_pitches: a cancelled pitch does not change';
  end if;
  if new.outcome is distinct from old.outcome then
    new.outcome_by := case when new.outcome <> 'waiting' then public.current_person_id() end;
    new.outcome_at := case when new.outcome <> 'waiting' then now() end;
  elsif (new.outcome_by, new.outcome_at) is distinct from (old.outcome_by, old.outcome_at) then
    raise exception using errcode = '42501', message = 'service_pitches: who set the outcome, and when, is written by the database';
  end if;
  return new;
end $$;
comment on function private.guard_service_pitches() is
  'P5 A1: a pitch starts waiting, to a client brand, for a service of a team that sells, not after today and not before the brand came to us; brand, service and author are fixed; a cancelled one is closed; outcome_by and outcome_at are the database''s.';
revoke all on function private.guard_service_pitches() from public, anon, authenticated;
create trigger guard_service_pitches before insert or update on public.service_pitches
  for each row execute function private.guard_service_pitches();
select audit.attach_all();

-- =====================================================================================================
-- B. The ad a handoff asks Studio to replace
-- =====================================================================================================
alter table public.handoffs add column ad_creative_id uuid;
alter table public.handoffs add foreign key (ad_creative_id) references public.ad_creatives(id);
-- One open request per ad; a declined or finished one leaves room for the next.
create unique index on public.handoffs (ad_creative_id) where status in ('requested', 'accepted');
create index on public.handoffs (ad_creative_id);
comment on column public.handoffs.ad_creative_id is 'Running ad that Studio is asked to replace (to Studio only; an ad of the same brand; docs/02 F9) [filled by: tl, emp]';

-- Who files a handoff stays with handoffs_insert. The ad is one the caller reads (their own row security: this runs as them),
-- of the brand on the handoff, and the handoff goes to Studio. None of the three changes afterwards.
create function private.guard_handoff_ad() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.ad_creative_id is distinct from old.ad_creative_id then
      raise exception using errcode = '42501', message = 'handoffs: the ad on a handoff does not change';
    end if;
    if old.ad_creative_id is not null
       and (new.brand_id, new.to_department_id) is distinct from (old.brand_id, old.to_department_id) then
      raise exception using errcode = '42501', message = 'handoffs: a handoff with an ad keeps its brand and goes to Studio';
    end if;
  elsif new.ad_creative_id is not null
        and not (exists (select 1 from public.departments d where d.id = new.to_department_id and d.code = 'studio')
                 and exists (select 1 from public.ad_creatives c join public.ad_accounts a on a.id = c.ad_account_id
                             where c.id = new.ad_creative_id and a.brand_id = new.brand_id)) then
    raise exception using errcode = '42501', message = 'handoffs: an ad to replace goes to Studio, on its own brand';
  end if;
  return new;
end $$;
comment on function private.guard_handoff_ad() is
  'P5 A1: handoffs.ad_creative_id: an ad the caller reads, of the handoff''s brand, to Studio only; ad, brand and receiving department fixed once filed. One open handoff per ad is the unique index.';
revoke all on function private.guard_handoff_ad() from public, anon, authenticated;
create trigger guard_handoff_ad before insert or update on public.handoffs
  for each row execute function private.guard_handoff_ad();

-- The handoffs that name an ad, for whoever reads the handoff: the rule of handoffs_select, as sets (look/01_additions compares
-- them). Studio does not read every ad account, so what the ad is comes from here: its name, form and picture, no figure.
create function public.ad_replacements(p_brand_id uuid default null, p_open boolean default true)
  returns table (handoff_id uuid, status public.handoff_status, asked_at timestamptz, due_on date, asked_by text, from_department text,
                 brand_id uuid, brand_slug text, brand_name text, ad_creative_id uuid, ad_name text, format public.creative_format,
                 platform text, thumbnail_url text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select h.id, h.status, h.created_at, h.due_on, coalesce(p.display_name, p.full_name), f.name,
         h.brand_id, b.slug, b.name, c.id, coalesce(nullif(btrim(c.name), ''), 'Ad ' || c.external_ad_id), c.format,
         a.platform::text, c.thumbnail_url
  from public.handoffs h
  join public.ad_creatives c on c.id = h.ad_creative_id
  join public.ad_accounts a on a.id = c.ad_account_id
  join public.departments f on f.id = h.from_department_id
  left join public.people p on p.id = h.requested_by
  -- As on the handoff page: no name for a brand the caller cannot open.
  left join public.brands b on b.id = h.brand_id and b.id in (select private.home_brands())
  where (p_brand_id is null or h.brand_id = p_brand_id)
    and (p_open is not true or h.status in ('requested', 'accepted'))
    and ((select public.my_role()) in ('founder', 'business_head', 'operations_head')
         or h.requested_by in (select private.reach_line_people())
         or h.from_department_id in (select private.reach_home_departments())
         or h.to_department_id in (select private.reach_home_departments())
         or h.from_department_id in (select private.reach_work_departments())
         or h.to_department_id in (select private.reach_work_departments()))
  order by h.due_on, h.created_at, h.id;
$$;
comment on function public.ad_replacements(uuid, boolean) is
  'P5 A1: the handoffs that ask Studio to replace a running ad, soonest due first; open ones only unless p_open is false. For who reads the handoff; the brand''s name only for who opens the brand. No figures of the ad.';

-- =====================================================================================================
-- C. Planned and delivered in a month, every brand of one team
-- =====================================================================================================
-- What public.brand_deliverables gives for one brand, for all the caller may open, and one team: the same readers, lines,
-- numbers and rule for "behind" (look/01_additions compares them). The SOW's dates are worked out once per SOW.
-- In the month a new version takes over, the old line and the new one each have the plan of a full month (docs/02 F6): the old
-- one is marked replaced, so that a page adds up the plan once and the work of both.
create function public.department_deliverables(p_department text, p_month date default null)
  returns table (id uuid, brand_id uuid, brand_slug text, brand_name text, service_code text, service text, deliverable text, unit text,
                 planned_qty numeric, delivered_qty numeric, correction_qty numeric, total_qty numeric, expected_qty numeric,
                 behind boolean, in_force boolean, replaced boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := private.today();
  v_month date := deliverables.month_of(coalesce(p_month, private.today()));
  v_due boolean := deliverables.month_of(private.today()) = v_month and extract(day from private.today()) > 15;
  v_share numeric := (100 - alerts.num('deliverables_behind', 'pct', 20)) / 100;
begin
  if not coalesce(public.my_role() <> 'sales_ops', false) then
    raise exception using errcode = '42501', message = 'The deliverables are shown to the people who can open the brand.';
  end if;
  if not exists (select 1 from public.departments d where d.code = p_department) then
    raise exception using errcode = '22023', detail = 'p_department', message = 'department_deliverables: no such department';
  end if;
  return query
  with line as materialized (
    select m.id, m.brand_id, b.slug, b.name as brand, b.status, i.sow_id, sv.code, sv.name as service, i.deliverable, i.unit,
           m.planned_qty, m.delivered_qty, m.correction_qty,
           greatest(0, coalesce(m.delivered_qty, 0) + coalesce(m.correction_qty, 0)) as total
    from public.monthly_deliverables m
    join public.sow_items i on i.id = m.sow_item_id and i.archived_at is null
    join public.services sv on sv.id = i.service_id
    join public.departments d on d.id = coalesce(i.owner_department_id, sv.department_id) and d.code = p_department
    join public.brands b on b.id = m.brand_id
    where m.month = v_month and v_month <= v_today and m.brand_id in (select private.home_brands())
      and (m.planned_qty is distinct from 0 or coalesce(m.delivered_qty, 0) <> 0 or m.correction_qty is not null)
  ), sow as materialized (
    select s.id, s.brand_id, deliverables.period(s.id) as period, deliverables.running(s.id) as running,
           coalesce(deliverables.month_of(s.imported_on) < v_month, true) as counts,
           -- A later version of the same scope (paired as deliverables.in_force does) is in force on a day of this month too.
           exists (select 1 from public.sows x
                   where x.version > s.version and x.id <> s.id
                     and (x.opportunity_id = s.opportunity_id
                          or (x.opportunity_id is null and s.opportunity_id is null and x.brand_id = s.brand_id
                              and x.contract_id is not distinct from s.contract_id))
                     and deliverables.in_force(x.id) && daterange(v_month, (v_month + interval '1 month')::date)) as replaced
    from public.sows s where s.id in (select l.sow_id from line l)
  ), due as materialized (
    select x.sow_id, x.planned_qty, deliverables.expected(x.planned_qty, s.running, v_month, v_today) as expected
    from (select distinct l.sow_id, l.planned_qty from line l) x join sow s on s.id = x.sow_id
  )
  select l.id, l.brand_id, l.slug, l.brand, l.code, l.service, l.deliverable, l.unit, l.planned_qty, l.delivered_qty, l.correction_qty,
         case when num_nonnulls(l.delivered_qty, l.correction_qty) > 0 then l.total end, round(e.expected, 1),
         coalesce(v_due and v_today <@ s.running and s.counts and l.status in ('active', 'onboarding', 'notice')
                  and l.total < e.expected * v_share, false),
         coalesce(v_today <@ s.period, false), s.replaced
  from line l
  join sow s on s.id = l.sow_id and s.brand_id = l.brand_id
  join due e on e.sow_id = l.sow_id and e.planned_qty is not distinct from l.planned_qty
  order by l.brand, l.brand_id, l.service, l.deliverable, l.id;
end $$;
comment on function public.department_deliverables(text, date) is
  'P5 A1: planned, delivered, corrected and expected per SOW line of one team (departments.code) in one month, for every brand the caller can open, as brand_deliverables gives them for one brand. total_qty is null when nothing is counted yet. replaced: a newer version of the scope took over during the month and has the plan too, so a sum of plans leaves these out (a sum of total_qty does not). Not for Sales Ops (docs/04 §3 SOW). No prices.';

-- =====================================================================================================
-- D. How far the deals came
-- =====================================================================================================
-- One row per step. It runs as the caller, so row security picks the deals: only those the reader may open.
--   A deal counts at every step up to the furthest it ever reached, also when it was moved back or lost later. Negotiation is
--   optional (docs/02 F3): a deal that went past it without stopping there counts as having come through.
--   Left out, and counted in left_out: a deal whose first entry in the history is not "lead" (loaded or taken over at a later
--   step), because its way there is not known. A duplicate and a deal of one of Kiganto's own brands count nowhere, as in the KPIs.
create function public.sales_funnel(p_from date default null)
  returns table (step int, stage public.opp_stage, optional boolean, reached int, open_here int, parked_here int, lost_here int,
                 lost_pct numeric, deals int, left_out int)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not coalesce((select public.my_role()) in ('founder', 'business_head', 'sales_head', 'sales_ops', 'sales_exec', 'account_manager', 'finance'), false) then
    raise exception using errcode = '42501', message = 'The deals are shown to sales, Finance and the Account Managers.';
  end if;
  return query
  with way as materialized (
    select o.stage, h.known, least(h.furthest, 12) as furthest
    from public.opportunities o
    left join public.brands b on b.id = o.brand_id
    left join lateral (
      select (array_agg(x.to_stage order by x.changed_at, x.created_at, x.from_stage nulls first))[1] = 'lead' as known,
             max(private.sales_stage_rank(x.to_stage)) as furthest
      from public.opportunity_stage_history x where x.opportunity_id = o.id) h on true
    where o.duplicate_of is null and coalesce(b.kind, 'client') = 'client'
      and (p_from is null or (o.created_at at time zone 'Asia/Kolkata')::date >= p_from)
  ), total as (
    select count(*) filter (where w.known)::int as deals, count(*) filter (where w.known is not true)::int as left_out from way w
  ), steps as (
    select r.n::int as n, r.stage,
           count(*) filter (where w.furthest >= r.n)::int as reached,
           count(*) filter (where w.furthest = r.n and w.stage not in ('lost', 'nurture'))::int as open_here,
           count(*) filter (where w.furthest = r.n and w.stage = 'nurture')::int as parked_here,
           count(*) filter (where w.furthest = r.n and w.stage = 'lost')::int as lost_here,
           count(*) filter (where w.furthest > r.n)::int as further
    from (select private.sales_stage_rank(e.s) as n, e.s as stage from unnest(enum_range(null::public.opp_stage)) e(s)) r
    left join way w on w.known
    where r.n <= 12
    group by r.n, r.stage
  )
  select s.n, s.stage, s.stage = 'negotiation', s.reached, s.open_here, s.parked_here, s.lost_here,
         -- Of the deals that are past this step or were lost at it; those still there or parked have not decided yet. The last
         -- step has no next one.
         case when s.n < 12 then round(100.0 * s.lost_here / nullif(s.further + s.lost_here, 0), 1) end,
         t.deals, t.left_out
  from steps s cross join total t
  order by s.n;
end $$;
comment on function public.sales_funnel(date) is
  'P5 A1: for each of the 12 steps from lead to active, how many deals the caller may open came that far, and how many are still there, parked or lost there; lost_pct of those decided. Deals added since p_from (India), all when empty. left_out: deals that did not start as a lead in the panel. Runs as the caller.';

revoke all on function public.ad_replacements(uuid, boolean), public.department_deliverables(text, date), public.sales_funnel(date)
  from public, anon, service_role;
grant execute on function public.ad_replacements(uuid, boolean), public.department_deliverables(text, date), public.sales_funnel(date)
  to authenticated;
