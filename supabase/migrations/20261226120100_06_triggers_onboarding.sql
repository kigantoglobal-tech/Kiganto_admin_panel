-- P2-T05 (2 of 3): the client onboarding in the database (docs/02 F5), so every route does the same.
--
--   Section A  The 10 checklist items, the platforms, small helpers.
--   Section B  What the panel reads from the records for each item: private.onboarding_missing().
--   Section C  The gates: private.sales_stage_blocker() with the brand (for onboarding) and the checklist (for active).
--   Section D  A deal moves to onboarding: the brand, its people, the platforms and the checklist, once.
--   Section E  The checklist and the platform access are written: who, what and when.
--   Section F  Records change during onboarding: the items the panel checks follow them.
--   Section G  RPCs for the page: onboarding_checklist(), link_deal_brand().
--   Section H  Grants. Section I  Deals that are in onboarding already.
--
-- Which items a person ticks. The panel checks signed_scope, contacts, assets_access and owners_assigned itself: what
-- they ask for is in the records, whole. The others hold something that was said or done outside the panel, so a person
-- ticks them; a tick is refused while the records say otherwise (contract at another fee, kickoff in the future, a
-- review before the rest is done). Every item can be "not applicable" with a reason.
--
-- Refusals are plain sentences the page shows as they are. P0001: not ready. 42501: not yours to write. DETAIL:
--   stage_gate, checklist_item, onboarding_closed, brand_link, stale_brand, access_reason, company_name

-- =====================================================================================================
-- A. Helpers
-- =====================================================================================================
-- by_panel: read from the records, never ticked.
create or replace function private.onboarding_catalogue()
  returns table (place int, code text, name text, label text, by_panel boolean)
  language sql immutable set search_path = public, pg_temp as $$
  values
    (1, 'signed_scope', 'Signed scope', 'SOW approved and signed by the client', true),
    (2, 'commercials', 'Commercials', 'Billing contact, payment terms and advance agreed', false),
    (3, 'contacts', 'Contacts', 'Client contacts added: day to day, who approves creatives, who receives the daily report', true),
    (4, 'goals', 'Goals', 'Goals, success metrics and audience agreed', false),
    (5, 'assets_access', 'Assets and access', 'Platform access connected as partner or manager, and the Drive folder linked', true),
    (6, 'owners_assigned', 'Owners assigned', 'Account Manager and a Team Lead for each department of the SOW', true),
    (7, 'timeline', 'Timeline', 'Timeline, deliverables and approval process agreed', false),
    (8, 'cadence', 'Reporting cadence', 'Communication channel, meetings and reporting cadence agreed', false),
    (9, 'kickoff', 'Kickoff', 'Kickoff held; notes, decisions and owners recorded', false),
    (10, 'final_review', 'Final review', 'Checklist reviewed by the Account Manager and the delivery owner', false);
$$;
comment on function private.onboarding_catalogue() is
  'P2-T05: the 10 onboarding items (docs/02 F5), in order; by_panel items are read from the records.';

create or replace function private.platform_label(p_platform text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_platform
    when 'meta_business' then 'Meta Business Manager' when 'google_ads' then 'Google Ads'
    when 'google_analytics' then 'Google Analytics' when 'search_console' then 'Search Console'
    when 'youtube' then 'YouTube' when 'linkedin' then 'LinkedIn' else p_platform end;
$$;

-- TODO(user question, 2026-12-26): must a deal have a contract before it becomes active? Default: no. This is the one
-- place to turn it into a gate: return true.
create or replace function private.onboarding_needs_contract() returns boolean
  language sql immutable set search_path = public, pg_temp as $$ select false; $$;
comment on function private.onboarding_needs_contract() is
  'P2-T05: whether a deal without a contract is kept from becoming active. TODO(user question, 2026-12-26); default no.';

-- The brands a deal is tied to already: its own, its contracts', and its latest SOW's. Normally none or one.
create or replace function private.deal_brands(p_opportunity uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct x.brand_id), '{}')
  from (select o.brand_id from public.opportunities o where o.id = p_opportunity
        union all
        select c.brand_id from private.deal_contracts(p_opportunity) c
        union all
        (select s.brand_id from public.sows s
         where s.opportunity_id = p_opportunity and s.status <> 'superseded' order by s.version desc limit 1)) x
  where x.brand_id is not null;
$$;

-- The departments that deliver the signed SOW, with the lines each has. A line with no department gives a null one: it
-- is shown as missing, never guessed.
create or replace function private.onboarding_departments(p_opportunity uuid)
  returns table (department_id uuid, code text, name text, lead_person_id uuid, lines int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select d.id, d.code, d.name, d.lead_person_id, count(*)::int
  from public.sow_items i
  join public.services v on v.id = i.service_id
  left join public.departments d on d.id = coalesce(i.owner_department_id, v.department_id)
  where i.archived_at is null
    and i.sow_id = (select s.id from public.sows s
                    where s.opportunity_id = p_opportunity and s.status = 'signed' order by s.version desc limit 1)
  group by d.id, d.code, d.name, d.lead_person_id;
$$;

create or replace function private.on_brand_now(p_from date, p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select p_from <= private.sales_today() and (p_to is null or p_to >= private.sales_today());
$$;

create or replace function private.works_here(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(auth_hooks.person_has_access(p_person), false);
$$;

create or replace function private.kickoff_to_come(p_day date) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case when p_day > private.sales_today()
              then format('The kickoff is planned for %s. Mark it as done once it was held.', to_char(p_day, 'FMDD Mon YYYY')) end;
$$;

-- =====================================================================================================
-- B. What an item still waits for
-- =====================================================================================================
-- What the records of a deal still miss for an item, as a sentence, or null. For an item the panel checks, null means
-- done. For one a person ticks, null means it may be ticked. No amounts: people without prices read it too.
create or replace function private.onboarding_missing(p_opportunity uuid, p_code text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b public.brands;
  v text[];
  v_day date;
begin
  select x.* into b from public.brands x join public.opportunities o on o.brand_id = x.id where o.id = p_opportunity;
  case p_code
    when 'signed_scope' then
      return private.sow_blocker(p_opportunity);
    when 'commercials' then
      if private.onboarding_needs_contract() and not exists (select 1 from private.deal_contracts(p_opportunity)) then
        return 'No contract recorded.';
      end if;
      return private.contract_blocker(p_opportunity);
    when 'contacts' then
      select array_remove(array[
               case when not coalesce(bool_or(c.is_primary), false) then 'a day-to-day contact' end,
               case when not coalesce(bool_or(c.is_approver), false) then 'who approves creatives' end,
               case when not coalesce(bool_or(c.receives_daily_report), false) then 'who receives the daily report' end], null)
        into v from public.brand_contacts c where c.brand_id = b.id and c.archived_at is null;
      return 'Add to the brand''s contacts: ' || nullif(array_to_string(v, ', '), '') || '.';
    when 'assets_access' then
      select array_agg(private.platform_label(p.platform)
                       || case p.status when 'request_sent' then ' (request sent)' else ' (not requested)' end order by p.platform)
        into v from public.platform_access p
      where p.brand_id = b.id and p.status not in ('connected', 'not_needed');
      if b.drive_folder_url is null and not exists (select 1 from public.brand_links l
                       where l.brand_id = b.id and l.kind = 'drive_folder' and l.archived_at is null) then
        v := v || 'the link to the Drive folder'::text;
      end if;
      return 'Still missing: ' || nullif(array_to_string(v, ', '), '') || '.';
    when 'owners_assigned' then
      if not private.can_hold_brand(b.account_manager_id) then
        v := v || 'an Account Manager who works here'::text;
      end if;
      select v || array_agg(coalesce('a Team Lead for ' || d.name, 'a department for a line of the SOW') order by d.name) into v
      from private.onboarding_departments(p_opportunity) d
      where not exists (select 1 from public.brand_members m
                        where m.brand_id = b.id and m.department_id = d.department_id
                          and (m.role_on_brand = 'team_lead' or m.person_id = d.lead_person_id)
                          and private.on_brand_now(m.from_date, m.to_date) and auth_hooks.person_has_access(m.person_id));
      return 'Still missing: ' || nullif(array_to_string(v, ', '), '') || '.';
    when 'kickoff' then
      select i.due_on into v_day from public.onboarding_items i
      where i.opportunity_id = p_opportunity and i.item_code = 'kickoff';
      return private.kickoff_to_come(v_day);
    when 'final_review' then
      select array_agg(s.name order by s.place) into v from private.onboarding_state(p_opportunity) s
      where s.code <> 'final_review' and s.status = 'pending';
      return 'Finish the other items first: ' || nullif(array_to_string(v, ', '), '') || '.';
    else
      return null;
  end case;
end $$;
comment on function private.onboarding_missing(uuid, text) is
  'P2-T05: what the records of a deal still miss for an onboarding item, or null (done, for an item the panel checks; may be ticked, for the others).';

-- The checklist of a deal as it is now. The items the panel checks are read from the records, not from what is stored,
-- so the gate never trusts an old tick, also when the deal comes from nurture or lost (review L-3). While the deal is
-- active, the stored checklist is the record of its onboarding.
create or replace function private.onboarding_state(p_opportunity uuid)
  returns table (id uuid, brand_id uuid, code text, place int, name text, by_panel boolean, status public.checklist_status)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, i.brand_id, c.code, c.place, c.name, c.by_panel,
         case when i.status = 'not_applicable' or not c.by_panel
                   or o.stage in ('active', 'review') then i.status
              when private.onboarding_missing(o.id, c.code) is null then 'done'
              else 'pending' end
  from public.onboarding_items i
  join private.onboarding_catalogue() c on c.code = i.item_code
  join public.opportunities o on o.id = i.opportunity_id
  where i.opportunity_id = p_opportunity;
$$;

-- =====================================================================================================
-- C. The gates
-- =====================================================================================================
-- Why the onboarding of a deal cannot start, as far as its brand goes, or null. A deal that is tied to one brand
-- already (linked by hand, or through its contract) uses that brand; otherwise a new one is made from the deal.
create or replace function private.onboarding_brand_blocker(p_opportunity uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o public.opportunities;
  v_brands uuid[] := private.deal_brands(p_opportunity);
  v_name text;
begin
  if exists (select 1 from public.brands b where b.id = any (v_brands) and b.kind = 'internal') then
    return 'This deal, its contract or its SOW is on one of our own brands. Put it on a client brand first.';
  elsif cardinality(v_brands) > 1 then
    return 'The contract or the SOW of this deal is on another brand than the deal. Link the deal to that brand first.';
  elsif cardinality(v_brands) = 1 then
    return null;
  end if;
  select * into o from public.opportunities x where x.id = p_opportunity;
  v_name := private.visible_text(o.company_name);
  if o.account_manager_id is null then
    return 'Name the Account Manager of this deal first. The brand is created with them.';
  elsif not private.can_hold_brand(o.account_manager_id) then
    return 'The Account Manager of this deal has left. Name another one first.';
  elsif v_name is null or char_length(v_name) > 200 then
    return 'Check the company name of this deal first. The brand gets that name, of at most 200 characters.';
  elsif exists (select 1 from public.brands b where private.brand_name_key(b.name) = private.brand_name_key(v_name)) then
    return 'There is already a brand with the name of this company. Link the deal to that brand first, or ask the Head of Sales to correct the company name.';
  end if;
  return null;
end $$;

-- Why a deal in onboarding cannot become active, or null: every item is done or not applicable.
create or replace function private.onboarding_blocker(p_opportunity uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_open text;
begin
  if not exists (select 1 from public.onboarding_items i where i.opportunity_id = p_opportunity) then
    return 'This deal has no onboarding checklist yet. Move it back to SOW, then to onboarding again.';
  end if;
  if private.onboarding_needs_contract() and not exists (select 1 from private.deal_contracts(p_opportunity)) then
    return 'No contract recorded. Add the contract of this deal before it becomes active.';
  end if;
  select string_agg(s.name, ', ' order by s.place) into v_open
  from private.onboarding_state(p_opportunity) s where s.status = 'pending';
  return 'Finish the onboarding checklist first. Still open: ' || v_open || '.';
end $$;
comment on function private.onboarding_blocker(uuid) is
  'P2-T05: why a deal cannot leave onboarding for active: the open checklist items, or null (docs/02 F3).';

-- 20261225020100's text (P2-T02 and P2-T03, with their round 3), with two lines more where a deal enters onboarding or a later stage:
-- onboarding_brand_blocker, and onboarding_blocker for active. A client who was active before comes back from nurture
-- or lost without a new checklist; a deal moved back to onboarding needs it done again.
create or replace function private.sales_stage_blocker(p_opportunity uuid, p_from public.opp_stage,
                                                       p_to public.opp_stage) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_to int := private.sales_stage_rank(p_to);
  v_from int := private.sales_stage_rank(p_from);
  v_kind public.call_kind;
  c public.calls;
  v_status public.proposal_status;
  -- Where the deal is now: null in lost and nurture.
  v_now int := (select private.sales_stage_rank(o.stage) from public.opportunities o where o.id = p_opportunity);
  v_sow boolean := v_to >= 11 and (coalesce(v_now, 0) < 11 or (v_now = 11 and v_to > 11));
begin
  if v_to is null or v_to <= v_from then   -- an exit, or a move back
    return case when v_sow then coalesce(private.sow_blocker(p_opportunity), private.contract_blocker(p_opportunity),
                                         private.onboarding_brand_blocker(p_opportunity)) end;
  end if;
  if v_now >= 12 then
    return null;   -- active to review
  end if;
  -- The money stages come one after the other: won_at and the SOW alert count from them.
  if v_to >= 9 and v_from < v_to - 1 then
    return format('Move the deal to %s first.',
                  private.sales_stage_label((array['pro_forma', 'payment', 'sow', 'onboarding', 'active']::public.opp_stage[])[v_to - 8]));
  end if;

  foreach v_kind in array array['c1', 'c2']::public.call_kind[] loop
    continue when v_to <= private.sales_stage_rank(v_kind::text::public.opp_stage);
    if not exists (select 1 from public.calls x
                   where x.opportunity_id = p_opportunity and x.kind = v_kind and x.status = 'completed'
                     and x.held_at <= now() and x.owner_id is not null and x.notes_complete) then
      select * into c from public.calls x
      where x.opportunity_id = p_opportunity and x.kind = v_kind and x.status = 'completed'
      order by x.held_at desc nulls last limit 1;
      if not found then
        return format('Record the %s call as completed first.', upper(v_kind::text));
      elsif c.owner_id is null then
        return format('Add who took the %s call first.', upper(v_kind::text));
      elsif c.held_at is null or c.held_at > now() then
        return format('Add when the %s call was held first.', upper(v_kind::text));
      end if;
      return format('Complete the %s form first. Still empty: %s.', upper(v_kind::text),
                    array_to_string(private.call_form_missing(c.kind, c.notes), ', '));
    end if;
  end loop;

  if v_to > 5 and not exists (select 1 from public.growth_plans g
                              where g.opportunity_id = p_opportunity and g.presented_on <= private.sales_today()
                                and g.status in ('presented', 'accepted', 'revised')) then
    return 'Record the growth plan and the date it was presented first.';
  end if;

  if v_to = 7 then
    if not exists (select 1 from public.proposals p
                   where p.opportunity_id = p_opportunity and p.sent_at is not null) then
      return 'Send the proposal to the client first.';
    end if;
  elsif v_to > 7 then
    -- The latest version is the one the client agreed to, so that version must have been sent.
    select p.status into v_status from public.proposals p
    where p.opportunity_id = p_opportunity order by p.version desc limit 1;
    if v_status is null then
      return 'Send the proposal to the client first.';
    elsif v_status = 'rejected' then
      return 'The client rejected the latest proposal version. Send a new version first.';
    elsif v_status not in ('sent', 'accepted') then
      return 'The latest proposal version is not sent to the client yet.';
    end if;
  end if;

  if v_sow then
    return coalesce(private.sow_blocker(p_opportunity), private.contract_blocker(p_opportunity),
                    private.onboarding_brand_blocker(p_opportunity),
                    case when v_to > 11 then private.onboarding_blocker(p_opportunity) end);
  end if;
  return null;
end $$;
comment on function private.sales_stage_blocker(uuid, public.opp_stage, public.opp_stage) is
  'P2-T02, P2-T05: the plain reason a deal cannot move to a stage yet, or null (docs/02 F3 exit criteria, cumulative by target stage).';


-- =====================================================================================================
-- D. A deal moves to onboarding, and to active
-- =====================================================================================================
-- The brand's people for the signed SOW: its Account Manager, and the lead of each department that delivers it. Who is
-- on the brand already stays as they are. A department without a lead who works here gets nobody: it shows as missing.
create or replace function private.onboarding_team(p_opportunity uuid, p_brand uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
  select p_brand, x.person_id, x.role, x.department_id, private.sales_today()
  from (select b.account_manager_id as person_id, 'account_manager'::public.member_role as role, p.department_id
        from public.brands b join public.people p on p.id = b.account_manager_id where b.id = p_brand
        union all
        select d.lead_person_id, 'team_lead', d.department_id
        from private.onboarding_departments(p_opportunity) d where d.department_id is not null and d.lead_person_id is not null) x
  where auth_hooks.person_has_access(x.person_id)
    and not exists (select 1 from public.brand_members m
                    where m.brand_id = p_brand and m.person_id = x.person_id
                      and m.department_id is not distinct from x.department_id
                      and (m.to_date is null or m.to_date >= private.sales_today()))
  on conflict do nothing;
$$;

-- The platforms the SOW's departments work in (docs/02 F5: partner access in Meta Business Manager, manager access in
-- Google Ads; Analytics and Search Console for SEO). Others are added on the page; one that is not used is "not needed".
create or replace function private.onboarding_platforms(p_opportunity uuid, p_brand uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.platform_access (brand_id, platform)
  select distinct p_brand, x.platform
  from private.onboarding_departments(p_opportunity) d
  join (values ('performance_ads', 'meta_business'), ('performance_ads', 'google_ads'), ('social_media', 'meta_business'),
               ('seo', 'google_analytics'), ('seo', 'search_console')) x(code, platform) on x.code = d.code
  on conflict do nothing;
$$;

-- The items the panel checks are stored as they are now, for the KPI (AM-06) and for the time they were first complete.
-- A person's "not applicable" stays.
create or replace function private.refresh_onboarding(p_opportunity uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.onboarding_items i
  set status = case when x.why is null then 'done' else 'pending' end::public.checklist_status
  from (select y.id, private.onboarding_missing(p_opportunity, y.item_code) as why
        from public.onboarding_items y join private.onboarding_catalogue() c on c.code = y.item_code and c.by_panel
        where y.opportunity_id = p_opportunity) x
  where i.id = x.id and i.status <> 'not_applicable' and (i.status = 'done') <> (x.why is null);
$$;

-- The brand, its people, the platforms and the checklist of a deal that enters onboarding. Run again (the deal comes back
-- from nurture) it adds only what is not there. The caller holds the deal's row, so two people who move the same deal
-- do this one after the other, and the second finds it done.
create or replace function private.start_onboarding(p_opportunity uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  o public.opportunities;
  v_why text;
  v_brand uuid;
begin
  select * into o from public.opportunities x where x.id = p_opportunity for update;
  -- The lock of refuse_taken_brand_name: two deals of one company do not both make its brand.
  perform pg_advisory_xact_lock(hashtext('private.brand_name'));
  v_why := private.onboarding_brand_blocker(p_opportunity);
  if v_why is not null then
    raise exception using errcode = 'P0001', detail = 'stage_gate', message = v_why;
  end if;
  v_brand := (private.deal_brands(p_opportunity))[1];
  if v_brand is null then
    -- What the deal knows, and nothing else. No health: nobody has reviewed the brand yet (G-10).
    insert into public.brands (slug, name, kind, status, health, account_manager_id, sector_id, city, opportunity_id)
    values ('', o.company_name, 'client', 'onboarding', null, o.account_manager_id, o.sector_id, o.city, o.id)
    returning id into v_brand;
  else
    update public.brands b set status = 'onboarding' where b.id = v_brand and b.status = 'churned';   -- a client who comes back
  end if;
  update public.opportunities x set brand_id = v_brand where x.id = o.id and x.brand_id is null;
  update public.sows s set brand_id = v_brand where s.opportunity_id = o.id and s.brand_id is null;
  update public.contracts c set opportunity_id = o.id
  where c.opportunity_id is null and c.id in (select d.id from private.deal_contracts(o.id) d);

  perform private.onboarding_team(o.id, v_brand);
  perform private.onboarding_platforms(o.id, v_brand);
  -- Due when the onboarding should be over (alert rule onboarding_incomplete). The kickoff has its own day: the client's.
  insert into public.onboarding_items (brand_id, opportunity_id, item_code, label, owner_id, due_on)
  select v_brand, o.id, c.code, c.label, b.account_manager_id,
         case when c.code <> 'kickoff' then private.sales_today() + alerts.num('onboarding_incomplete', 'days', 7)::int end
  from private.onboarding_catalogue() c join public.brands b on b.id = v_brand
  on conflict do nothing;
  -- A deal that comes back: open items whose day has passed get a new one, and a kickoff is planned anew.
  update public.onboarding_items i
  set due_on = case when i.item_code <> 'kickoff' then private.sales_today() + alerts.num('onboarding_incomplete', 'days', 7)::int end
  where i.opportunity_id = o.id and i.status = 'pending' and i.due_on < private.sales_today();
  perform private.refresh_onboarding(o.id);
end $$;
comment on function private.start_onboarding(uuid) is
  'P2-T05 (docs/02 F5): creates or links the brand of a deal, its Account Manager and Team Leads as members, the platforms to ask access for, and the 10 checklist items; once, for every route.';

-- A deal lost before it was ever active leaves nothing to onboard: the brand made or taken up for it becomes churned. Not
-- while another deal of the brand is not lost, and not a brand that was active, paused or in notice (review M-1).
create or replace function private.onboarding_lost(p_opportunity uuid, p_brand uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  -- Two deals of one brand lost at the same moment: the second waits, and sees the first.
  perform 1 from public.brands b where b.id = p_brand for no key update;
  update public.brands b set status = 'churned'
  where b.id = p_brand and b.status = 'onboarding'
    and exists (select 1 from public.onboarding_items i where i.brand_id = p_brand and i.opportunity_id is not null)
    and not private.deal_onboarded(p_opportunity, null)
    and not exists (select 1 from public.opportunities d where d.brand_id = p_brand and d.id <> p_opportunity and d.stage <> 'lost');
end $$;

create or replace function private.onboarding_stage() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.stage = 'onboarding' then
    perform private.start_onboarding(new.id);
  elsif new.stage = 'lost' then
    perform private.onboarding_lost(new.id, new.brand_id);
  else
    -- The checklist was the gate: it is kept as it was at this moment.
    if private.sales_last_stage(new.id, old.stage, old.lost_at_stage) = 'onboarding' then
      perform private.refresh_onboarding(new.id);
    end if;
    -- Also a client who comes back from lost or nurture without a new onboarding (review M-1). Paused and in notice are
    -- the Account Manager's words about the client, so they stay.
    update public.brands b
    set status = 'active',
        client_since = coalesce(b.client_since, (select min(c.start_on) from private.deal_contracts(new.id) c))
    where b.id = new.brand_id and b.status in ('onboarding', 'churned');
  end if;
  return null;
end $$;
comment on function private.onboarding_stage() is
  'P2-T05: a deal that enters onboarding gets its brand and checklist; one that becomes active makes the brand active; one lost before it was ever active leaves the brand churned.';
create trigger onboarding_stage after update on public.opportunities
  for each row when (new.stage is distinct from old.stage and new.stage in ('onboarding', 'active', 'lost'))
  execute function private.onboarding_stage();

-- The company name decides whether a brand with that name exists, and the answer tells that it does. From the signed SOW on
-- the panel gives that answer, so from then on only those who add brands change the name (review L-1).
create or replace function private.deal_signed(p_opportunity uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sows s where s.opportunity_id = p_opportunity and s.status = 'signed');
$$;
create or replace function private.keep_company_name() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' and coalesce(public.my_role()::text, '') not in ('business_head', 'sales_head')
     and private.deal_signed(new.id) then
    raise exception using errcode = '42501', detail = 'company_name',
      message = 'The SOW is signed, so only the Business Head or the Head of Sales changes the company name.';
  end if;
  return new;
end $$;
comment on function private.keep_company_name() is
  'P2-T05 (review L-1): once a SOW of the deal is signed, only the Business Head and the Head of Sales change opportunities.company_name.';
create trigger keep_company_name before update on public.opportunities
  for each row when (new.company_name is distinct from old.company_name)
  execute function private.keep_company_name();

-- =====================================================================================================
-- E. Writing the checklist and the platform access
-- =====================================================================================================
-- A tick waits for a stage move under way, and the move for the tick.
create or replace function private.hold_deal(p_opportunity uuid) returns public.opp_stage
  language sql volatile security definer set search_path = public, pg_temp as $$
  select o.stage from public.opportunities o where o.id = p_opportunity for share;
$$;

-- onboarding_items_update lets the brand's writers through (can_edit_brand); this decides what they may write.
create or replace function private.guard_deal_onboarding_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_by_panel boolean := new.opportunity_id is not null
                        and coalesce((select c.by_panel from private.onboarding_catalogue() c where c.code = new.item_code), false);
  v_why text;
begin
  new.na_reason := private.visible_text(new.na_reason);
  if v_signed_in and tg_op = 'UPDATE' then
    if (new.brand_id, new.opportunity_id, new.item_code, new.label, new.done_by, new.done_at)
       is distinct from (old.brand_id, old.opportunity_id, old.item_code, old.label, old.done_by, old.done_at) then
      raise exception using errcode = '42501',
        message = 'The text of a checklist item, and who closed it and when, are filled in by the system.';
    end if;
    if new.opportunity_id is not null and private.hold_deal(new.opportunity_id) is distinct from 'onboarding' then
      raise exception using errcode = 'P0001', detail = 'onboarding_closed',
        message = 'The deal is not in onboarding now, so its checklist is kept as it is.';
    end if;
    if new.owner_id is distinct from old.owner_id and new.owner_id is not null
       and not private.works_here(new.owner_id) then
      raise exception using errcode = 'P0001', detail = 'checklist_item', message = 'Choose an owner who works here.';
    end if;
    if new.status = 'done' and old.status <> 'done' and new.opportunity_id is not null then
      -- The kickoff's day may be set in the same step.
      v_why := case when new.item_code = 'kickoff' then private.kickoff_to_come(new.due_on)
                    else private.onboarding_missing(new.opportunity_id, new.item_code) end;
      if v_by_panel then
        raise exception using errcode = 'P0001', detail = 'checklist_item',
          message = 'The panel checks this item itself. ' || coalesce(v_why, 'Reload the page to see it.');
      elsif v_why is not null then
        raise exception using errcode = 'P0001', detail = 'checklist_item', message = v_why;
      end if;
    elsif new.status = 'pending' and old.status = 'done' and v_by_panel then
      new.status := 'done';   -- a person does not open what the records show; saving its owner or day changes nothing else
    end if;
  end if;
  if new.status = 'not_applicable' then
    if new.na_reason is null then
      raise exception using errcode = 'P0001', detail = 'checklist_item', message = 'Say why this item is not applicable.';
    elsif char_length(new.na_reason) > 500 then
      raise exception using errcode = 'P0001', detail = 'checklist_item', message = 'Keep the reason to 500 characters.';
    end if;
  else
    new.na_reason := null;
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.done_at := case when new.status <> 'pending' then coalesce(case when not v_signed_in and tg_op = 'INSERT' then new.done_at end, now()) end;
    new.done_by := case when new.status = 'pending' then null when v_signed_in then public.current_person_id()
                        when tg_op = 'INSERT' then new.done_by end;
  elsif new.na_reason is distinct from old.na_reason then   -- the name stands beside the reason, so it is who gave it
    new.done_at := now();
    new.done_by := case when v_signed_in then public.current_person_id() end;
  end if;
  return new;
end $$;
comment on function private.guard_deal_onboarding_items() is
  'P2-T05: a checklist item changes only during onboarding; the panel''s own items are not ticked; a tick is refused while the records say otherwise; not applicable needs a reason; who and when are stamped.';
create trigger guard_onboarding_items before insert or update on public.onboarding_items
  for each row execute function private.guard_deal_onboarding_items();

-- An item opened again: the final review was of a checklist that no longer stands. "Not applicable" taken back on an item
-- the panel checks: it reads the records again.
create or replace function private.onboarding_item_opened() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.item_code <> 'final_review' then
    update public.onboarding_items i set status = 'pending'
    where i.opportunity_id = new.opportunity_id and i.item_code = 'final_review' and i.status = 'done';
  end if;
  if old.status = 'not_applicable' then
    perform private.refresh_onboarding(new.opportunity_id);
  end if;
  return null;
end $$;
create trigger onboarding_item_opened after update on public.onboarding_items
  for each row when (new.status = 'pending' and old.status <> 'pending' and new.opportunity_id is not null)
  execute function private.onboarding_item_opened();

create or replace function private.guard_platform_access() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_me uuid := public.current_person_id();
begin
  if tg_op = 'UPDATE' and (new.brand_id, new.platform) is distinct from (old.brand_id, old.platform) then
    raise exception using errcode = '42501', message = 'The access of a platform stays with its brand.';
  end if;
  if v_signed_in and (new.requested_at, new.requested_by, new.connected_at, new.connected_by) is distinct from
     (case when tg_op = 'UPDATE' then old.requested_at end, case when tg_op = 'UPDATE' then old.requested_by end,
      case when tg_op = 'UPDATE' then old.connected_at end, case when tg_op = 'UPDATE' then old.connected_by end) then
    raise exception using errcode = '42501', message = 'Who asked for the access and who confirmed it are filled in by the system.';
  end if;
  new.not_needed_reason := case when new.status = 'not_needed' then private.visible_text(new.not_needed_reason) end;
  if new.status = 'not_needed' and (new.not_needed_reason is null or char_length(new.not_needed_reason) > 500) then
    raise exception using errcode = 'P0001', detail = 'access_reason',
      message = 'Say why this platform is not needed, in at most 500 characters.';
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'request_sent' then
      new.requested_at := now();
      new.requested_by := v_me;
    elsif new.status = 'not_requested' then
      new.requested_at := null;
      new.requested_by := null;
    end if;
    new.connected_at := case when new.status = 'connected' then now() end;
    new.connected_by := case when new.status = 'connected' then v_me end;
  end if;
  return new;
end $$;
comment on function private.guard_platform_access() is
  'P2-T05: who asked for a platform''s access and who confirmed it, and when, are stamped with the status; not needed says why.';
create trigger guard_platform_access before insert or update on public.platform_access
  for each row execute function private.guard_platform_access();

-- =====================================================================================================
-- F. Records change during onboarding
-- =====================================================================================================
-- Runs after a write of a brand, its contacts, links, members or platform access, or of a SOW. Only deals in onboarding
-- have anything to follow. A new SOW version of a deal with a brand is the brand's, and once signed it brings the
-- people and the platforms of its departments.
create or replace function private.onboarding_records_changed() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  o record;
begin
  if tg_table_name = 'sows' then
    if v_new ->> 'opportunity_id' is null then
      return null;
    end if;
    update public.sows s set brand_id = d.brand_id from public.opportunities d
    where s.id = (v_new ->> 'id')::uuid and s.brand_id is null and d.id = s.opportunity_id and d.brand_id is not null
      and private.sales_stage_rank(d.stage) >= 11;   -- before onboarding the deal may still be linked to another brand
  end if;
  for o in
    select d.id, d.brand_id from public.opportunities d
    where d.stage = 'onboarding'
      and case tg_table_name
            when 'sows' then d.id = (v_new ->> 'opportunity_id')::uuid
            when 'brands' then d.brand_id = (v_new ->> 'id')::uuid
            else d.brand_id in ((v_new ->> 'brand_id')::uuid, (v_old ->> 'brand_id')::uuid) end
    order by d.id
  loop
    -- A move to active waits for this change and then sees it, or this change waits and finds the deal active (review L-4).
    -- A SOW holds its own lock already (lock_deal_sows), which that move takes after the deal's row.
    continue when tg_table_name <> 'sows' and private.hold_deal(o.id) is distinct from 'onboarding';
    -- The brand has a new Account Manager: what is open goes with it (review M-2).
    if tg_table_name = 'brands' then
      update public.onboarding_items i set owner_id = (v_new ->> 'account_manager_id')::uuid
      where i.opportunity_id = o.id and i.status = 'pending' and i.owner_id = (v_old ->> 'account_manager_id')::uuid
        and v_new ->> 'account_manager_id' is distinct from v_old ->> 'account_manager_id';
    end if;
    if tg_table_name = 'sows' and v_new ->> 'status' = 'signed' and v_old ->> 'status' is distinct from 'signed' then
      perform private.onboarding_team(o.id, o.brand_id);
      perform private.onboarding_platforms(o.id, o.brand_id);
    end if;
    perform private.refresh_onboarding(o.id);
  end loop;
  return null;
end $$;
comment on function private.onboarding_records_changed() is
  'P2-T05: during onboarding, the checklist items the panel checks follow the brand''s contacts, links, people, platform access and SOW.';
create trigger onboarding_follows after insert or update on public.brand_contacts
  for each row execute function private.onboarding_records_changed();
create trigger onboarding_follows after insert or update on public.brand_links
  for each row execute function private.onboarding_records_changed();
create trigger onboarding_follows after insert or update on public.brand_members
  for each row execute function private.onboarding_records_changed();
create trigger onboarding_follows after insert or update on public.platform_access
  for each row execute function private.onboarding_records_changed();
create trigger onboarding_follows after insert or update on public.sows
  for each row execute function private.onboarding_records_changed();
create trigger onboarding_follows after update on public.brands
  for each row when ((new.account_manager_id, new.drive_folder_url) is distinct from (old.account_manager_id, old.drive_folder_url))
  execute function private.onboarding_records_changed();

-- =====================================================================================================
-- G. RPCs
-- =====================================================================================================
-- The checklist for the page, for whoever sees the brand (docs/04: "same as the brand"). waiting_for: what the records
-- still miss; an item with it cannot be done yet (someone without contracts reads no more than that about one). note: a deal without a contract says so, to people who see contracts.
create or replace function public.onboarding_checklist(p_opportunity_id uuid)
  returns table (id uuid, item_code text, name text, label text, by_panel boolean, status public.checklist_status,
                 waiting_for text, note text, na_reason text, owner_id uuid, due_on date, done_by uuid, done_at timestamptz,
                 updated_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, s.code, s.name, i.label, s.by_panel, s.status,
         case when s.status = 'pending' and o.stage = 'onboarding' then
           case when s.code = 'commercials' and not public.can_see_brand_fees(s.brand_id) and private.onboarding_missing(o.id, s.code) is not null
                then 'The contract is not as agreed yet.' else private.onboarding_missing(o.id, s.code) end end,
         case when s.code = 'commercials' and public.can_see_brand_fees(s.brand_id)
                   and not exists (select 1 from private.deal_contracts(o.id)) then 'No contract recorded' end,
         i.na_reason, i.owner_id, i.due_on,
         case when s.status <> 'pending' then i.done_by end, case when s.status <> 'pending' then i.done_at end, i.updated_at
  from public.opportunities o
  cross join lateral private.onboarding_state(o.id) s
  join public.onboarding_items i on i.id = s.id
  where o.id = p_opportunity_id and public.can_see_brand(s.brand_id)
  order by s.place;
$$;
comment on function public.onboarding_checklist(uuid) is
  'P2-T05: the onboarding checklist of a deal as the records are now, for whoever sees its brand.';

-- Links a deal to a brand that exists, before its onboarding, or takes the link off (null). For people who write both the
-- deal and the brand: the Business Head, the Head of Sales, and the Account Manager of both. p_seen: the brand the person
-- was shown (null: none).
create or replace function public.link_deal_brand(p_opportunity_id uuid, p_brand_id uuid, p_seen uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  o public.opportunities;
begin
  if not coalesce(public.can_edit_opportunity(p_opportunity_id), false)
     or (p_brand_id is not null and not coalesce(public.can_edit_brand(p_brand_id), false)) then
    raise exception using errcode = '42501', detail = 'brand_link',
      message = 'You can link only a deal and a brand that you both write. Ask the Head of Sales.';
  end if;
  select * into o from public.opportunities x where x.id = p_opportunity_id for update;
  if o.brand_id is not distinct from p_brand_id then
    return;
  end if;
  if o.brand_id is distinct from p_seen then
    raise exception using errcode = 'P0001', detail = 'stale_brand',
      message = 'Someone else changed the brand of this deal meanwhile. Nothing was changed.';
  end if;
  if o.brand_id is not null and not coalesce(public.can_edit_brand(o.brand_id), false) then
    raise exception using errcode = '42501', detail = 'brand_link',
      message = 'This deal is linked to a brand that you do not write. Ask the Head of Sales.';
  end if;
  if private.sales_stage_rank(o.stage) > 10 or exists (select 1 from public.onboarding_items i where i.opportunity_id = o.id) then
    raise exception using errcode = 'P0001', detail = 'brand_link',
      message = 'The onboarding of this deal has started, so its brand no longer changes.';
  end if;
  if p_brand_id is not null and exists (select 1 from public.brands b where b.id = p_brand_id and b.kind = 'internal') then
    raise exception using errcode = 'P0001', detail = 'brand_link', message = 'This is one of our own brands. Choose a client brand.';
  end if;
  update public.opportunities x set brand_id = null where x.id = o.id and x.brand_id is not null;
  -- What is left are the brands of its contract and its SOW.
  if exists (select 1 from unnest(private.deal_brands(o.id)) b where b is distinct from p_brand_id) then
    raise exception using errcode = 'P0001', detail = 'brand_link',
      message = 'The contract or the SOW of this deal is on another brand. Link the deal to that one.';
  end if;
  update public.opportunities x set brand_id = p_brand_id where x.id = o.id and p_brand_id is not null;
end $$;
comment on function public.link_deal_brand(uuid, uuid, uuid) is
  'P2-T05: links a deal to an existing client brand before its onboarding, or takes the link off; for people who write both.';

-- The brand's History also says when its status changed, and who did it: a deal that is lost or won changes it without
-- anyone opening the brand. 20261225100000's text (P2-T10) with one source more, for whoever can open the brand.
create or replace function public.brand_changes(p_brand_id uuid, p_limit int default 200)
  returns table (at timestamptz, what text, who text, old_value text, new_value text, detail text,
                 record_id uuid, still_archived boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.can_see_brand(p_brand_id), false) then
    raise exception using errcode = '42501', message = 'You cannot open this brand';
  end if;
  return query
  select e.at, e.what, coalesce(nullif(p.display_name, ''), p.full_name), e.old_value, e.new_value, e.detail,
         e.record_id, e.still_archived
  from (
    select l.id, l.at, l.actor_id, 'health' as what, l.before ->> 'health' as old_value, l.after ->> 'health' as new_value,
           l.after ->> 'health_reason' as detail, null::uuid as record_id, false as still_archived
    from public.audit_log l
    where l.table_name = 'brands' and l.record_id = p_brand_id and l.action = 'update'
      and l.before ->> 'health' is distinct from l.after ->> 'health'
    union all
    select l.id, l.at, l.actor_id, 'account_manager',
           (select coalesce(nullif(o.display_name, ''), o.full_name) from public.people o
            where o.id = (l.before ->> 'account_manager_id')::uuid),
           (select coalesce(nullif(n.display_name, ''), n.full_name) from public.people n
            where n.id = (l.after ->> 'account_manager_id')::uuid),
           null, null, false
    from public.audit_log l
    where l.table_name = 'brands' and l.record_id = p_brand_id and l.action = 'update'
      and l.before ->> 'account_manager_id' is distinct from l.after ->> 'account_manager_id'
    union all
    select l.id, l.at, l.actor_id, 'status', l.before ->> 'status', l.after ->> 'status', null, null, false
    from public.audit_log l
    where l.table_name = 'brands' and l.record_id = p_brand_id and l.action = 'update'
      and l.before ->> 'status' is distinct from l.after ->> 'status'
    union all
    -- new_value: the contact's name. Never the email or phone.
    select l.id, l.at, l.actor_id,
           case when l.after ->> 'archived_at' is null then 'contact_restored' else 'contact_archived' end,
           null, l.after ->> 'name', null, l.record_id,
           coalesce(c.archived_at = (l.after ->> 'archived_at')::timestamptz, false)
    from public.audit_log l
    left join public.brand_contacts c on c.id = l.record_id and c.brand_id = p_brand_id
    where l.table_name = 'brand_contacts' and l.action = 'update' and l.after ->> 'brand_id' = p_brand_id::text
      and (l.before ->> 'archived_at' is null) <> (l.after ->> 'archived_at' is null)
    union all
    -- new_value: the link's name (may be empty); old_value: its platform; detail: its address.
    select l.id, l.at, l.actor_id,
           case when l.after ->> 'archived_at' is null then 'link_restored' else 'link_archived' end,
           l.after ->> 'kind', l.after ->> 'label', l.after ->> 'url', l.record_id,
           coalesce(k.archived_at = (l.after ->> 'archived_at')::timestamptz, false)
    from public.audit_log l
    left join public.brand_links k on k.id = l.record_id and k.brand_id = p_brand_id
    where l.table_name = 'brand_links' and l.action = 'update' and l.after ->> 'brand_id' = p_brand_id::text
      and (l.before ->> 'archived_at' is null) <> (l.after ->> 'archived_at' is null)
  ) e
  left join public.people p on p.id = e.actor_id
  order by e.at desc, e.id desc
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;
comment on function public.brand_changes(uuid, int) is
  'P2-T10, P2-T05 (docs/02 F7 History): for whoever can open the brand, its health changes (with the reason given), changes of status and of Account Manager, and contacts and links archived or brought back. Reads audit_log and returns nothing else from it; anyone else 42501.';

-- =====================================================================================================
-- H. Grants
-- =====================================================================================================
revoke all on function
  private.onboarding_catalogue(), private.platform_label(text), private.kickoff_to_come(date), private.onboarding_needs_contract(), private.deal_brands(uuid),
  private.onboarding_departments(uuid), private.on_brand_now(date, date), private.onboarding_missing(uuid, text),
  private.onboarding_state(uuid), private.onboarding_brand_blocker(uuid), private.onboarding_blocker(uuid),
  private.onboarding_team(uuid, uuid), private.onboarding_platforms(uuid, uuid), private.refresh_onboarding(uuid),
  private.start_onboarding(uuid), private.onboarding_stage(), private.onboarding_lost(uuid, uuid), private.deal_signed(uuid),
  private.keep_company_name(), private.hold_deal(uuid), private.guard_deal_onboarding_items(),
  private.onboarding_item_opened(), private.guard_platform_access(), private.works_here(uuid),
  private.onboarding_records_changed(), public.onboarding_checklist(uuid), public.link_deal_brand(uuid, uuid, uuid)
  from public, anon, authenticated;
-- The guard of the checklist runs as the caller (schema private is not in the Data API).
grant execute on function private.onboarding_catalogue(), private.onboarding_missing(uuid, text), private.hold_deal(uuid),
  private.works_here(uuid), private.kickoff_to_come(date), private.deal_signed(uuid) to authenticated, service_role;
grant execute on function public.onboarding_checklist(uuid), public.link_deal_brand(uuid, uuid, uuid) to authenticated;

-- =====================================================================================================
-- I. Deals that are in onboarding already
-- =====================================================================================================
-- They get their brand and checklist like the others. One that cannot (no Account Manager, a brand with that name) stays
-- as it is; its gate says what to do.
do $$
declare
  v_deal uuid;
begin
  for v_deal in select o.id from public.opportunities o where o.stage = 'onboarding' order by o.id loop
    if private.onboarding_brand_blocker(v_deal) is null then
      perform private.start_onboarding(v_deal);
    end if;
  end loop;
end $$;
