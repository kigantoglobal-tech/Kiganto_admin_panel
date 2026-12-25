-- P3-T08 (1 of 2): Studio production (docs/02 F13, Studio part; docs/04 §3 "Content, ads, SEO, influencer,
-- studio"). The policies of 03_rls_studio and 03_rls_org are not changed and nothing is widened.
--
--   Section A  Columns (spec first, G-03): studio_categories.active, handoffs.studio_item_id; https links.
--   Section B  private.guard_studio_items: the stages, the brief gate, delivery, and who fills what.
--   Section C  Reviews of a studio item: the internal review and the client's answer.
--   Section D  A handoff that carries a studio item.
--
-- Guards are security invoker and bind signed-in callers only (current_user = authenticated), as P1-T03's:
-- seeds and jobs run as the owner. When the caller may not write the row at all, the guard steps aside and
-- the policy gives its usual 42501. Messages are fixed text (no record content); web/src/app/(app)/studio
-- turns them into plain words.

-- =====================================================================================================
-- A. Columns
-- =====================================================================================================
-- TODO(Q-17): the 28 categories are a draft (spec/spec.py STUDIO_CATEGORIES, seeded by reference.sql).
-- Nothing is deleted (G-02), so a category that leaves the list is switched off.
alter table public.studio_categories add column active boolean default true not null;
comment on column public.studio_categories.active is 'Offered on new items; false keeps the category on old items only (nothing is deleted) [filled by: tl]';

alter table public.handoffs add column studio_item_id uuid;
alter table public.handoffs add foreign key (studio_item_id) references public.studio_items(id);
create index on public.handoffs (studio_item_id);
comment on column public.handoffs.studio_item_id is 'Studio item handed over (from Studio only; same brand, delivered with its files; docs/02 F13) [filled by: tl, emp]';

-- Files are links. https only, and no user name or password inside the address (G-07).
alter table public.studio_items
  add constraint studio_items_shot_list_url_https
    check (shot_list_url is null or shot_list_url ~* '^https://[^[:space:]/@]+(/[^[:space:]]*)?$'),
  add constraint studio_items_asset_url_https
    check (asset_url is null or asset_url ~* '^https://[^[:space:]/@]+(/[^[:space:]]*)?$');
comment on column public.studio_items.shot_list_url is 'Brief or shot list (https link) [filled by: emp]';
comment on column public.studio_items.asset_url is 'Final files (Drive, https link) [filled by: emp]';

-- =====================================================================================================
-- B. Studio items
-- =====================================================================================================
-- What is missing before production may start (spec brief_ready: "Brief, shot list, product and resources
-- ready"): a category and a brief or shot list link on every item; a shoot date and a location when
-- something is shot. Product and resources have no column: the person confirms them with brief_ready.
-- web/src/app/(app)/studio/_lib/model.ts briefMissing() shows the same list.
create or replace function private.studio_brief_missing(p_type public.studio_type, p_category uuid, p_shot_list text,
                                                        p_shoot_date date, p_location text) returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select array_remove(array[
    case when p_category is null then 'category' end,
    case when p_shot_list is null then 'shot_list' end,
    case when p_type in ('shoot', 'photo', 'video', 'raw_content') and p_shoot_date is null then 'shoot_date' end,
    case when p_type in ('shoot', 'photo', 'video', 'raw_content') and nullif(btrim(p_location), '') is null then 'location' end
  ], null);
$$;
comment on function private.studio_brief_missing(public.studio_type, uuid, text, date, text) is
  'P3-T08: what a studio item''s brief still needs before it can be confirmed ready: category, shot_list, and for shoots shoot_date and location.';

-- The stage moves (docs/02 F13: brief, scheduled, shoot_generate, edit, internal_review, client_review,
-- changes, delivered). Work without a shoot goes from brief to edit; an internal brand has no client
-- review. Delivered re-opens as changes; cancelled re-opens as brief.
create or replace function private.studio_next_stages(p_stage public.studio_stage) returns public.studio_stage[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_stage
    when 'brief' then '{scheduled,shoot_generate,edit,cancelled}'
    when 'scheduled' then '{brief,shoot_generate,edit,cancelled}'
    when 'shoot_generate' then '{scheduled,edit,internal_review,cancelled}'
    when 'edit' then '{shoot_generate,internal_review,cancelled}'
    when 'internal_review' then '{edit,changes,client_review,delivered,cancelled}'
    when 'client_review' then '{changes,delivered,cancelled}'
    when 'changes' then '{shoot_generate,edit,internal_review,cancelled}'
    when 'delivered' then '{changes}'
    when 'cancelled' then '{brief}'
  end::public.studio_stage[];
$$;
comment on function private.studio_next_stages(public.studio_stage) is 'P3-T08: the stages a studio item may move to from this one (docs/02 F13).';

-- Who fills what (the spec's "filled by"): the lead side (every writer role but the employee) sets the
-- category, type, owner, SOW line, shoot date, location, due date, handover check and rework, cancels and
-- re-opens. An employee files items for themselves and moves the work: title, brief link, brief ready,
-- stage, files. So nobody clears a late alert on their own item by moving its due date.
create or replace function private.guard_studio_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_name text;
  v_lead boolean;
  v_today date := work.local_date(now());
begin
  -- The board shows who updated an item last (every path with a signed-in person, the review trigger included).
  select coalesce(p.display_name, p.full_name) into v_name from public.people p where p.id = me;
  if v_name is not null then
    new.updated_by_name := v_name;
  end if;
  if current_user <> 'authenticated' or not public.can_edit_brand_work(new.brand_id, 'studio') then
    return new;
  end if;
  v_lead := public.my_role() is distinct from 'employee';

  if tg_op = 'INSERT' then
    if new.stage is distinct from 'brief' or new.brief_ready is true or new.delivered_on is not null
       or new.handover_ok is true or new.rework is true then
      raise exception using errcode = '22023',
        message = 'studio_items: a new item starts at the brief stage, with nothing confirmed yet';
    end if;
    if not v_lead and new.owner_id is distinct from me then
      raise exception using errcode = '42501', message = 'studio_items: an employee files items for themselves; the Team Lead gives work to others';
    end if;
    new.brief_ready := false;
    new.brief_ready_at := null;
  else
    if not v_lead and (new.category_id, new.type, new.owner_id, new.sow_item_id, new.shoot_date, new.location, new.due_on,
                       coalesce(new.handover_ok, false), coalesce(new.rework, false), new.rework_reason)
                      is distinct from
                      (old.category_id, old.type, old.owner_id, old.sow_item_id, old.shoot_date, old.location, old.due_on,
                       coalesce(old.handover_ok, false), coalesce(old.rework, false), old.rework_reason) then
      raise exception using errcode = '42501',
        message = 'studio_items: only the Team Lead changes the category, type, owner, SOW line, dates, location, handover check and rework';
    end if;
    new.brief_ready_at := old.brief_ready_at;
  end if;

  if (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from public.people p where p.id = new.owner_id and p.employment_status <> 'exited'
                       and p.role in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee')) then
    raise exception using errcode = '22023', message = 'studio_items: the owner is a delivery person who works here';
  end if;
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and not exists (select 1 from public.studio_categories c where c.id = new.category_id and c.active) then
    raise exception using errcode = '22023', message = 'studio_items: choose a category from the current list';
  end if;
  if tg_op = 'INSERT' then
    return new;
  end if;

  -- The brief: confirmed only when nothing is missing, and it stays complete while it is confirmed.
  if new.brief_ready is true and cardinality(private.studio_brief_missing(
       new.type, new.category_id, new.shot_list_url, new.shoot_date, new.location)) > 0
     and (old.brief_ready is not true
          or (new.type, new.category_id, new.shot_list_url, new.shoot_date, new.location)
             is distinct from (old.type, old.category_id, old.shot_list_url, old.shoot_date, old.location)) then
    raise exception using errcode = '22023', message = 'studio_items: the brief is not complete';
  end if;
  if new.brief_ready is true and old.brief_ready is not true then
    new.brief_ready_at := now();
  elsif new.brief_ready is not true then
    new.brief_ready_at := null;
    if old.brief_ready is true and new.stage not in ('brief', 'scheduled', 'cancelled') then
      raise exception using errcode = '22023', message = 'studio_items: production has started, so the brief stays confirmed';
    end if;
  end if;

  -- The stage.
  if new.stage is distinct from old.stage then
    if new.stage <> all (private.studio_next_stages(old.stage)) then
      raise exception using errcode = '22023', message = 'studio_items: this is not the next stage (docs/02 F13)';
    end if;
    if not v_lead and (new.stage = 'cancelled' or old.stage in ('delivered', 'cancelled')) then
      raise exception using errcode = '42501', message = 'studio_items: only the Team Lead cancels an item or opens it again';
    end if;
    if new.stage not in ('brief', 'scheduled', 'cancelled') and new.brief_ready is not true then
      raise exception using errcode = '22023', message = 'studio_items: the brief must be ready before production starts';
    end if;
  end if;

  -- Delivery: the files are there, and the day is today unless an earlier one is given.
  if new.stage = 'delivered' then
    if new.asset_url is null then
      raise exception using errcode = '22023', message = 'studio_items: add the link to the final files before delivering';
    end if;
    if old.stage is distinct from 'delivered' and new.delivered_on is null then
      new.delivered_on := v_today;
    end if;
    if new.delivered_on is null or new.delivered_on > v_today then
      raise exception using errcode = '22023', message = 'studio_items: the delivery day is today or earlier';
    end if;
    if old.stage = 'delivered' and new.delivered_on is distinct from old.delivered_on and not v_lead then
      raise exception using errcode = '42501', message = 'studio_items: only the Team Lead corrects the delivery day';
    end if;
  else
    if new.handover_ok is true and old.stage is distinct from 'delivered' then
      raise exception using errcode = '22023', message = 'studio_items: the handover is checked once the item is delivered';
    end if;
    new.delivered_on := null;
    new.handover_ok := null;
  end if;

  if new.rework is true and nullif(btrim(coalesce(new.rework_reason, '')), '') is null then
    raise exception using errcode = '22023', message = 'studio_items: say why it needed rework';
  end if;
  return new;
end $$;
comment on function private.guard_studio_items() is
  'P3-T08: studio_items for signed-in writers: start at brief; the brief gate before production; the stage moves; delivery with files; the lead''s columns (spec filled-by); brief_ready_at, delivered_on and updated_by_name written by the database.';
create trigger guard_studio_items before insert or update on public.studio_items
  for each row execute function private.guard_studio_items();

-- =====================================================================================================
-- C. Reviews of a studio item (docs/02 F13 internal_review and client_review; KPI STU-04)
-- =====================================================================================================
-- Who may review stays public.can_review and the reviews policies. Here: which review it is. The client
-- does not sign in: their answer is recorded by the Account Manager, at client review. Everyone else who
-- may review does the internal review. The round and the time are the database's; a recorded decision is
-- history and is not edited.
create or replace function private.guard_studio_reviews() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_stage public.studio_stage;
  v_am boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if 'studio_item' in (old.record_type, new.record_type) then
      raise exception using errcode = '42501', message = 'reviews: a recorded studio review is not edited; record a new one';
    end if;
    return new;
  end if;
  if new.record_type is distinct from 'studio_item' or not public.can_review('studio_item', new.record_id) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('studio_review:' || new.record_id, 0));
  select s.stage into v_stage from public.studio_items s where s.id = new.record_id;
  v_am := public.my_role() = 'account_manager';
  if v_am and v_stage is distinct from 'client_review' then
    raise exception using errcode = '22023', message = 'reviews: the client''s answer is recorded while the item is at client review';
  elsif not v_am and v_stage = 'client_review' then
    raise exception using errcode = '42501', message = 'reviews: the client''s answer is recorded by the Account Manager';
  elsif not v_am and v_stage is distinct from 'internal_review' then
    raise exception using errcode = '22023', message = 'reviews: a studio item is reviewed while it is at internal review';
  end if;
  if new.decision <> 'approved' and nullif(btrim(coalesce(new.note, '')), '') is null then
    raise exception using errcode = '22023', message = 'reviews: say what to change';
  end if;
  select coalesce(max(r.round), 0) + 1 into new.round
  from public.reviews r where r.record_type = 'studio_item' and r.record_id = new.record_id;
  new.decided_at := now();
  return new;
end $$;
comment on function private.guard_studio_reviews() is
  'P3-T08: studio reviews: the Account Manager records the client''s answer at client review, other reviewers decide at internal review; a note unless approved; round and time by the database; never edited.';
create trigger guard_studio_reviews before insert or update on public.reviews
  for each row execute function private.guard_studio_reviews();

-- Asking for changes sends the item to Changes in the same act (as a task's review does, P1-T14). Definer:
-- the Account Manager reads studio items and does not write them; this is the only effect their answer has.
create or replace function private.studio_review_moves() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.studio_items s set stage = 'changes'
  where s.id = new.record_id and s.stage in ('internal_review', 'client_review');
  return null;
end $$;
comment on function private.studio_review_moves() is
  'P3-T08: a studio review that is not an approval moves the item from internal or client review to changes.';
create trigger studio_review_moves after insert on public.reviews
  for each row when (new.record_type = 'studio_item' and new.decision <> 'approved')
  execute function private.studio_review_moves();

-- =====================================================================================================
-- D. Handing an item to the next team (docs/02 F9 and F13)
-- =====================================================================================================
-- An ordinary handoff (handoffs_insert decides who files it), with the item on it. The item is one the
-- caller reads, of the handoff's brand, leaving Studio, and really ready: delivered, with its files,
-- checked by the lead (handover_ok). It never changes afterwards.
create or replace function private.guard_handoff_studio_item() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  s public.studio_items;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.studio_item_id is distinct from old.studio_item_id then
      raise exception using errcode = '42501', message = 'handoffs: the studio item on a handoff does not change';
    end if;
    return new;
  end if;
  if new.studio_item_id is null then
    return new;
  end if;
  select * into s from public.studio_items x where x.id = new.studio_item_id;
  if not found or s.brand_id is distinct from new.brand_id
     or not exists (select 1 from public.departments d where d.id = new.from_department_id and d.code = 'studio') then
    raise exception using errcode = '42501', message = 'handoffs: a studio item leaves Studio, on its own brand';
  end if;
  if s.stage <> 'delivered' or s.asset_url is null or s.handover_ok is not true then
    raise exception using errcode = '22023',
      message = 'handoffs: hand over a studio item once it is delivered and its files are checked';
  end if;
  return new;
end $$;
comment on function private.guard_handoff_studio_item() is
  'P3-T08: handoffs.studio_item_id: an item the caller reads, same brand, from Studio, delivered with checked files; frozen once filed.';
create trigger guard_handoff_studio_item before insert or update on public.handoffs
  for each row execute function private.guard_handoff_studio_item();

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.studio_brief_missing(public.studio_type, uuid, text, date, text),
  private.studio_next_stages(public.studio_stage), private.guard_studio_items(), private.guard_studio_reviews(),
  private.studio_review_moves(), private.guard_handoff_studio_item() from public, anon, authenticated;
-- The invoker guard calls these two as the caller. They read no table.
grant execute on function private.studio_brief_missing(public.studio_type, uuid, text, date, text),
  private.studio_next_stages(public.studio_stage) to authenticated;
