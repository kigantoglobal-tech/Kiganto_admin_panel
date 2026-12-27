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
-- Written by the guards below, never by a person: who did the work, and which approvals are for the work as
-- it is now (round 2, M-1 and L-3).
alter table public.studio_items
  add column worker_ids uuid[],
  add column handover_files_url text,
  add column approved_by_id uuid,
  add column client_approved_at timestamptz;
alter table public.studio_items add foreign key (approved_by_id) references public.people(id);
create index on public.studio_items (approved_by_id);
comment on column public.studio_items.worker_ids is 'Everyone who owned it since production first started or put in final files; they do not review it or check its handover [filled by: sys]';
comment on column public.studio_items.handover_files_url is 'The files link the Team Lead saw when they checked it; it must be the item''s link at that moment [filled by: sys]';
comment on column public.studio_items.approved_by_id is 'Who approved the current work in internal review; empty again when it goes back or its files change [filled by: sys]';
comment on column public.studio_items.client_approved_at is 'When the client''s approval of the current work was recorded; empty again when it goes back or its files change [filled by: sys]';

-- Which review it was is stored, not read from the reviewer's role today (L-3). A score is 1 to 5 (L-4).
alter table public.reviews add column kind text default 'internal' not null, add column files_url text;
alter table public.reviews
  add constraint reviews_kind_known check (kind in ('internal', 'client')),
  add constraint reviews_score_1_to_5 check (score between 1 and 5);
comment on column public.reviews.kind is 'internal, or client (the client''s answer to a studio item, written down for them) [filled by: sys]';
comment on column public.reviews.files_url is 'The final files link a studio approval was given for; it must be the item''s link at that moment [filled by: sys]';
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
--
-- Round 2 (security review):
--   H-1  the id is the database's and never changes: reviews point at it without a foreign key.
--   M-2  the brand never changes: an item on the wrong brand is cancelled and filed again.
--   H-2  a new files link voids the approvals and the handover check. From client review on, only the lead
--        changes it, and nobody does while a handoff carries the item (re-open it through Changes).
--   M-1  leaving internal review needs an approval of the work as it is now, by someone who has not owned the
--        item since production started; the same people do not check its handover. The Business Head and
--        the Founder are the exception (user decision).
--   L-1  an employee's delivery is always dated today.
-- Round 3 (combined review):
--   S-1  whoever puts in final files worked on the item too, at any stage.
--   S-3  the handover check names the files link the person saw; another link than the item's is refused.
--   S-4  an approver who becomes the owner loses the approval only while the item is under review.
create or replace function private.studio_item_handed_over(p_id uuid, p_to uuid default null) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  -- Volatile, so it sees a handoff committed while this update waited for the item's lock.
  select exists (select 1 from public.handoffs h where h.studio_item_id = p_id
                   and case when p_to is null then h.status <> 'declined'
                            else h.to_department_id = p_to and h.status in ('requested', 'accepted') end);
$$;
comment on function private.studio_item_handed_over(uuid, uuid) is
  'P3-T08: a handoff that was not declined carries this studio item; with a department, one to it is still open. Definer: the lead may not see every handoff.';

create or replace function private.guard_studio_items() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_name text;
  v_lead boolean;
  v_today date := work.local_date(now());
  v_top boolean;
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception using errcode = '42501', message = 'studio_items: the id of an item does not change';
    end if;
    if new.brand_id is distinct from old.brand_id then
      raise exception using errcode = '42501',
        message = 'studio_items: an item stays on its brand; cancel it and file it on the other one';
    end if;
  end if;
  -- The board shows who updated an item last (every path with a signed-in person, the review trigger included).
  select coalesce(p.display_name, p.full_name) into v_name from public.people p where p.id = me;
  if v_name is not null then
    new.updated_by_name := v_name;
  end if;
  if current_user <> 'authenticated' or not public.can_edit_brand_work(new.brand_id, 'studio') then
    return new;
  end if;
  v_lead := public.my_role() is distinct from 'employee';
  v_top := coalesce(public.my_role() in ('founder', 'business_head'), false);

  if tg_op = 'INSERT' then
    if new.stage is distinct from 'brief' or new.brief_ready is true or new.delivered_on is not null
       or new.handover_ok is true or new.rework is true then
      raise exception using errcode = '22023',
        message = 'studio_items: a new item starts at the brief stage, with nothing confirmed yet';
    end if;
    if not v_lead and new.owner_id is distinct from me then
      raise exception using errcode = '42501', message = 'studio_items: an employee files items for themselves; the Team Lead gives work to others';
    end if;
    new.id := gen_random_uuid();
    new.brief_ready := false;
    new.brief_ready_at := null;
    new.worker_ids := case when new.asset_url is not null then array[me] end;
    new.handover_files_url := null;
    new.approved_by_id := null;
    new.client_approved_at := null;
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
    new.approved_by_id := old.approved_by_id;
    new.client_approved_at := old.client_approved_at;
    -- Who did the work: every owner from the first day of production, and whoever put in final files (S-1).
    -- Nobody ever leaves the list.
    select array_agg(distinct w.id) into new.worker_ids
    from unnest(coalesce(old.worker_ids, '{}')
                || case when old.stage not in ('brief', 'scheduled', 'cancelled') then old.owner_id end
                || case when new.stage not in ('brief', 'scheduled', 'cancelled') then new.owner_id end
                || case when new.asset_url is distinct from old.asset_url and new.asset_url is not null then me end) w(id)
    where w.id is not null;
    -- An approver who becomes the owner did not review someone else's work any more. Once it is delivered the
    -- approval was given and used (S-4).
    if old.stage in ('internal_review', 'client_review') and new.approved_by_id = any (new.worker_ids)
       and not exists (select 1 from public.people p
                       where p.id = new.approved_by_id and p.role in ('founder', 'business_head')) then
      new.approved_by_id := null;
    end if;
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

  -- The files: approvals are for the files the reviewer saw.
  if new.asset_url is distinct from old.asset_url and old.stage in ('internal_review', 'client_review', 'delivered') then
    if not v_lead and old.stage <> 'internal_review' then
      raise exception using errcode = '42501',
        message = 'studio_items: the files are fixed from client review on; send the item back through Changes';
    end if;
    if old.stage = 'delivered' and private.studio_item_handed_over(old.id) then
      raise exception using errcode = '42501',
        message = 'studio_items: these files are handed over; open the item again before changing them';
    end if;
    if new.handover_ok is true and old.handover_ok is true then
      new.handover_ok := null;
    elsif new.handover_ok is true then
      raise exception using errcode = '22023', message = 'studio_items: save the new files first, then check them';
    end if;
    new.approved_by_id := null;
    new.client_approved_at := null;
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
    if new.stage = 'delivered' and new.asset_url is null then
      raise exception using errcode = '22023', message = 'studio_items: add the link to the final files before delivering';
    end if;
    if new.stage in ('client_review', 'delivered') then
      if new.approved_by_id is null then
        raise exception using errcode = '22023',
          message = 'studio_items: these files need an internal approval by someone who did not work on the item';
      end if;
    else
      new.approved_by_id := null;
      new.client_approved_at := null;
    end if;
  end if;

  -- Delivery: the files are there, and the day is today unless an earlier one is given.
  if new.stage = 'delivered' then
    if new.asset_url is null then
      raise exception using errcode = '22023', message = 'studio_items: add the link to the final files before delivering';
    end if;
    if old.stage is distinct from 'delivered' and (new.delivered_on is null or not v_lead) then
      new.delivered_on := v_today;
    end if;
    if new.delivered_on is null or new.delivered_on > v_today then
      raise exception using errcode = '22023', message = 'studio_items: the delivery day is today or earlier';
    end if;
    if old.stage = 'delivered' and new.delivered_on is distinct from old.delivered_on and not v_lead then
      raise exception using errcode = '42501', message = 'studio_items: only the Team Lead corrects the delivery day';
    end if;
    if new.handover_ok is true and old.handover_ok is not true and not v_top
       and me = any (coalesce(new.worker_ids, '{}') || new.owner_id) then
      raise exception using errcode = '42501',
        message = 'studio_items: someone who did not work on the item checks its handover';
    end if;
    if new.handover_ok is not true then
      new.handover_files_url := null;
    elsif (old.handover_ok is not true or new.handover_files_url is distinct from old.handover_files_url)
          and new.handover_files_url is distinct from new.asset_url then
      raise exception using errcode = '22023',
        message = 'studio_items: the final files are not the ones you saw; look at them before checking them';
    end if;
  else
    if new.handover_ok is true and old.stage is distinct from 'delivered' then
      raise exception using errcode = '22023', message = 'studio_items: the handover is checked once the item is delivered';
    end if;
    new.delivered_on := null;
    new.handover_ok := null;
    new.handover_files_url := null;
  end if;

  if new.rework is true and nullif(btrim(coalesce(new.rework_reason, '')), '') is null then
    raise exception using errcode = '22023', message = 'studio_items: say why it needed rework';
  end if;
  return new;
end $$;
comment on function private.guard_studio_items() is
  'P3-T08: studio_items for signed-in writers: start at brief; the brief gate before production; the stage moves; delivery with files; the lead''s columns (spec filled-by); ids, brands, brief_ready_at, delivered_on, updated_by_name, worker_ids and approvals held by the database; internal approval by someone else before client review or delivery; new files void it; the handover check names the files it was for.';
create trigger guard_studio_items before insert or update on public.studio_items
  for each row execute function private.guard_studio_items();

-- =====================================================================================================
-- C. Reviews of a studio item (docs/02 F13 internal_review and client_review; KPI STU-04)
-- =====================================================================================================
-- Who may review stays public.can_review and the reviews policies. Here: which review it is. The client
-- does not sign in: their answer is recorded at client review by the brand's Account Manager, whoever
-- covers that person's approvals (docs/02 F17), the Business Head or the Founder (round 2, L-2; user
-- decision). At internal review it is the internal review, never by an Account Manager nor by anyone who
-- owned the item since production started or put in its files. The kind, the round and the time are the
-- database's; a recorded decision is history and is not edited. An approval names the files link the person
-- saw (reviews.files_url): when the item's link is another one by now, it is refused (round 3, S-3).

-- The item, locked until the transaction ends, so a review or a handoff and a move of the same item take
-- turns (round 2, M-3). Definer because the Account Manager may not update the item; it gives the row only
-- to a person who reads it. Volatile: each query sees what was committed while it waited.
create or replace function private.lock_studio_item(p_id uuid) returns public.studio_items
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s public.studio_items;
begin
  if not public.can_see_studio_item(p_id) then
    return null;
  end if;
  select * into s from public.studio_items x where x.id = p_id for update;
  return s;
end $$;
comment on function private.lock_studio_item(uuid) is
  'P3-T08: locks a studio item the caller reads and returns it as it is now; null when they do not read it.';

create or replace function public.can_record_client_answer(p_studio_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_review('studio_item', p_studio_item_id)
     and exists (
       select 1 from public.studio_items s join public.brands b on b.id = s.brand_id
       where s.id = p_studio_item_id
         and (public.manages_brand(b.id)
              or public.my_role() in ('business_head', 'founder')
              or (b.account_manager_id is not null and public.delegated_to_me(b.account_manager_id, 'approvals')
                  -- can_review stops the owner of today; a cover who owned it earlier or put in files did the work too.
                  and public.current_person_id() <> all (coalesce(s.worker_ids, '{}')))));
$$;
comment on function public.can_record_client_answer(uuid) is
  'P3-T08: a reviewer of the studio item who is the brand''s Account Manager, covers their approvals without having worked on the item, or is the Business Head or the Founder.';

create or replace function private.guard_studio_reviews() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  s public.studio_items;
  me uuid := public.current_person_id();
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if 'studio_item' in (old.record_type, new.record_type) then
      raise exception using errcode = '42501', message = 'reviews: a recorded studio review is not edited; record a new one';
    end if;
    new.kind := old.kind;
    new.files_url := old.files_url;
    return new;
  end if;
  new.kind := 'internal';  -- a client's answer exists on studio items only, below
  if new.record_type is distinct from 'studio_item' or new.decision is distinct from 'approved' then
    new.files_url := null;  -- only an approval of a studio item names its files
  end if;
  if new.record_type is distinct from 'studio_item' or not public.can_review('studio_item', new.record_id) then
    return new;
  end if;
  s := private.lock_studio_item(new.record_id);
  if s.stage = 'client_review' then
    if not public.can_record_client_answer(new.record_id) then
      raise exception using errcode = '42501', message = 'reviews: the client''s answer is recorded by the brand''s Account Manager';
    end if;
    new.kind := 'client';
  elsif public.my_role() = 'account_manager' then
    raise exception using errcode = '22023', message = 'reviews: the client''s answer is recorded while the item is at client review';
  elsif s.stage is distinct from 'internal_review' then
    raise exception using errcode = '22023', message = 'reviews: a studio item is reviewed while it is at internal review';
  else
    if me = any (coalesce(s.worker_ids, '{}') || s.owner_id) and public.my_role() not in ('founder', 'business_head') then
      raise exception using errcode = '42501', message = 'reviews: someone who did not work on the item reviews it';
    end if;
  end if;
  if new.decision = 'approved' and s.asset_url is null then
    raise exception using errcode = '22023', message = 'reviews: there are no final files to approve yet';
  end if;
  if new.decision = 'approved' and new.files_url is distinct from s.asset_url then
    raise exception using errcode = '22023',
      message = 'reviews: the final files are not the ones you saw; look at them before approving';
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
  'P3-T08: studio reviews: the client''s answer at client review by the brand''s Account Manager, their cover, the Business Head or the Founder; the internal review by someone who did not work on the item; a note unless approved; an approval names the item''s current files; kind, round and time by the database; never edited.';
create trigger guard_studio_reviews before insert or update on public.reviews
  for each row execute function private.guard_studio_reviews();

-- Asking for changes sends the item to Changes in the same act (as a task's review does, P1-T14); an
-- approval is noted on the item, for the work as it is now. Definer: the Account Manager reads studio items
-- and does not write them; this is the only effect their answer has.
create or replace function private.studio_review_moves() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.decision <> 'approved' then
    update public.studio_items s set stage = 'changes', approved_by_id = null, client_approved_at = null
    where s.id = new.record_id and s.stage in ('internal_review', 'client_review');
  elsif new.kind = 'client' then
    update public.studio_items s set client_approved_at = new.decided_at
    where s.id = new.record_id and s.stage = 'client_review';
  else
    update public.studio_items s set approved_by_id = new.reviewer_id
    where s.id = new.record_id and s.stage = 'internal_review';
  end if;
  return null;
end $$;
comment on function private.studio_review_moves() is
  'P3-T08: a studio review that is not an approval moves the item from internal or client review to changes; an approval is noted on the item.';
create trigger studio_review_moves after insert on public.reviews
  for each row when (new.record_type = 'studio_item')
  execute function private.studio_review_moves();

-- =====================================================================================================
-- D. Handing an item to the next team (docs/02 F9 and F13)
-- =====================================================================================================
-- An ordinary handoff (handoffs_insert decides who files it), with the item on it. The item is one the
-- caller reads, of the handoff's brand, leaving Studio, and really ready: delivered, with its files,
-- checked by the lead (handover_ok), with the item locked so it is not re-opened meanwhile (round 2, M-3).
-- The item, the brand and the from-department of such a handoff never change afterwards. One team has one
-- open handoff of an item at a time (round 3, Q-4).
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
    -- Nor what was checked when it was filed (round 2, M-2: the item stays on its brand, so does this).
    if old.studio_item_id is not null
       and (new.brand_id, new.from_department_id) is distinct from (old.brand_id, old.from_department_id) then
      raise exception using errcode = '42501', message = 'handoffs: a handoff with a studio item keeps its brand and leaves Studio';
    end if;
    if old.studio_item_id is not null and new.to_department_id is distinct from old.to_department_id then
      perform private.lock_studio_item(old.studio_item_id);
      if private.studio_item_handed_over(old.studio_item_id, new.to_department_id) then
        raise exception using errcode = '22023', message = 'handoffs: this studio item is already handed to that team';
      end if;
    end if;
    return new;
  end if;
  if new.studio_item_id is null then
    return new;
  end if;
  s := private.lock_studio_item(new.studio_item_id);
  if s.id is null or s.brand_id is distinct from new.brand_id
     or not exists (select 1 from public.departments d where d.id = new.from_department_id and d.code = 'studio') then
    raise exception using errcode = '42501', message = 'handoffs: a studio item leaves Studio, on its own brand';
  end if;
  if s.stage <> 'delivered' or s.asset_url is null or s.handover_ok is not true then
    raise exception using errcode = '22023',
      message = 'handoffs: hand over a studio item once it is delivered and its files are checked';
  end if;
  if private.studio_item_handed_over(s.id, new.to_department_id) then
    raise exception using errcode = '22023', message = 'handoffs: this studio item is already handed to that team';
  end if;
  return new;
end $$;
comment on function private.guard_handoff_studio_item() is
  'P3-T08: handoffs.studio_item_id: an item the caller reads, same brand, from Studio, delivered with checked files; item, brand and from-department frozen once filed; one open handoff per team.';
create trigger guard_handoff_studio_item before insert or update on public.handoffs
  for each row execute function private.guard_handoff_studio_item();

-- =====================================================================================================
-- E. Who can give the internal review (round 2, M-1: the page names them)
-- =====================================================================================================
-- The people for whom public.can_review and guard_studio_reviews say yes at internal review: Team Leads,
-- and the Business Head, the Digital Marketing Head or the Operations Head above the owner, who read the
-- item and have neither owned it since production started nor put in its files (the Business Head excepted). can_review answers only
-- for the caller, so the rule is written out here; triggers/studio_items compares the two for everyone.
-- Who reads it comes from threads.record_readers (threads/01_shape: nothing else switches claims).
-- Only for a reader of the item; names are what every signed-in person reads (docs/04, People directory).
create or replace function public.studio_item_reviewers(p_studio_item_id uuid) returns table (id uuid, name text)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  s public.studio_items;
  v_readers uuid[];
begin
  if not public.can_see_studio_item(p_studio_item_id) then
    return;
  end if;
  v_readers := threads.record_readers('studio_item', p_studio_item_id, null);  -- once, not per person below
  select * into s from public.studio_items x where x.id = p_studio_item_id;
  return query
    select p.id, coalesce(p.display_name, p.full_name)
    from public.people p
    where p.id = any (v_readers)
      and p.id <> s.owner_id
      and (p.role = 'team_lead'
           or (p.role in ('business_head', 'digital_marketing_head', 'operations_head') and setup.in_line(s.owner_id, p.id)))
      and (p.role = 'business_head' or p.id <> all (coalesce(s.worker_ids, '{}')))
    order by 2, 1;
end $$;
comment on function public.studio_item_reviewers(uuid) is
  'P3-T08: who can give this studio item its internal review (names), for a reader of the item.';

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.studio_brief_missing(public.studio_type, uuid, text, date, text),
  private.studio_next_stages(public.studio_stage), private.guard_studio_items(), private.guard_studio_reviews(),
  private.studio_review_moves(), private.guard_handoff_studio_item(), private.studio_item_handed_over(uuid, uuid),
  private.lock_studio_item(uuid), public.can_record_client_answer(uuid), public.studio_item_reviewers(uuid)
  from public, anon, authenticated;
grant execute on function public.can_record_client_answer(uuid), public.studio_item_reviewers(uuid) to authenticated;
-- The invoker guards call these as the caller (the private schema is not in the API).
grant execute on function private.studio_brief_missing(public.studio_type, uuid, text, date, text),
  private.studio_next_stages(public.studio_stage), private.studio_item_handed_over(uuid, uuid),
  private.lock_studio_item(uuid) to authenticated;
