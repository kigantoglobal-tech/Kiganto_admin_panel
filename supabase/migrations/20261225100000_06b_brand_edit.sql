-- P2-T10: create and edit a brand, archive contacts and links, a fuller History (docs/02 F7, docs/04 §3).
--
--   A. Columns archived_at and archived_by on brand_contacts and brand_links (spec, G-03).
--   B. private.visible_text(): text without blanks and invisible characters at its ends. A health reason made
--      only of those is no reason (P2-T01 re-check N-2); health_call and set_brand_health use it.
--   C. The rules of a brand, for every writer, so the panel, an import and the onboarding of a won deal
--      (P2-T05) share them: a name is required; a blank slug is made from the name and is free, a typed one
--      has a plain form; a new name is not another brand's; the Account Manager still works here. A
--      signed-in person never changes a slug: a new name keeps the address, so old links, remarks, alerts
--      and searches still open the brand.
--      Who creates a brand and sets its Account Manager is unchanged: brands_insert and
--      guard_account_manager (Founder, Business Head, Head of Sales).
--   D. Archive and bring back (never delete, G-02), only through the two functions. A brand that has a
--      day-to-day contact keeps one while it has contacts, whoever writes; archiving the last contact has
--      to be confirmed.
--   E. A last day that has passed is corrected only to another day before today (P2-T01 re-check N-1). Today
--      is refused too: a last day of today can still be moved on, so two saves would hide the gap.
--   F. public.brand_changes(): the brand's health changes, changes of Account Manager, and archived or
--      brought back contacts and links, for whoever can open the brand. It reads audit_log and returns
--      only these events; the audit_log policy does not change.
--   G. public.review_brand_health(): set_brand_health, but only over the review the person was shown.
-- No policy is added, changed or dropped.

-- ---- A ----------------------------------------------------------------------------------------------
alter table public.brand_contacts add column archived_at timestamptz, add column archived_by uuid;
alter table public.brand_links add column archived_at timestamptz, add column archived_by uuid;
comment on column public.brand_contacts.archived_at is 'When the contact was archived (kept, never deleted). Archived contacts receive nothing: every reader leaves them out [filled by: sys]';
comment on column public.brand_contacts.archived_by is 'Who archived it [filled by: sys]';
comment on column public.brand_links.archived_at is 'When the link was archived (kept, never deleted) [filled by: sys]';
comment on column public.brand_links.archived_by is 'Who archived it [filled by: sys]';
comment on column public.brands.slug is 'URL key, e.g. urban-threads. Made from the name when left blank; a new name keeps it, so old links work [filled by: am, sales_head]';
alter table public.brand_contacts add foreign key (archived_by) references public.people(id);
alter table public.brand_links add foreign key (archived_by) references public.people(id);
create index on public.brand_contacts (archived_by);
create index on public.brand_links (archived_by);
grant select (archived_at, archived_by) on public.brand_contacts to authenticated;

create or replace view public.brand_contacts_public with (security_invoker = true) as
select bc.id, bc.brand_id, bc.name, bc.designation, h.email, h.phone, bc.is_primary, bc.is_decision_maker,
       bc.is_billing, bc.is_approver, bc.receives_daily_report, bc.whatsapp_opt_in, bc.whatsapp_opt_in_at,
       bc.created_at, bc.created_by, bc.updated_at, bc.updated_by, bc.archived_at, bc.archived_by
from public.brand_contacts bc
left join lateral private.brand_contacts_hidden(bc.id) h on true;

-- ---- B ----------------------------------------------------------------------------------------------
create or replace function private.visible_text(p_text text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select nullif(regexp_replace(p_text, '^[' || c || ']+|[' || c || ']+$', '', 'g'), '')
  from (values ('[:space:][:cntrl:]\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\U000e0000-\U000e0fff')) x(c);
$$;
comment on function private.visible_text(text) is
  'P2-T10 (P2-T01 N-2): the text without blanks and invisible characters (joiners, soft hyphen, fillers, blank braille, tags) at its ends; null when nothing visible is left.';
revoke all on function private.visible_text(text) from public, anon;
-- The triggers that call it run as the caller; schema private is not exposed by the API.
grant execute on function private.visible_text(text) to authenticated, service_role;

-- As in 20261225010000, with two changes: the reason is read with visible_text (a reason left empty for amber
-- or red is refused by brands_health_reason_given), and a brand added with no colour has no review time.
create or replace function private.brand_health_call() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_api boolean := current_user = 'authenticated';
  v_reason text := private.visible_text(new.health_reason);
begin
  if new.health is null or new.health = 'green' then
    v_reason := null;
  elsif char_length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'Keep the reason to 500 characters';
  elsif tg_op = 'UPDATE' and old.health in ('amber', 'red') and new.health <> old.health
        and v_reason is not distinct from old.health_reason then
    raise exception using errcode = '22023', message = 'A new colour needs a new reason';
  end if;
  new.health_reason := v_reason;

  if tg_op = 'INSERT' then
    new.health_since := case when v_api then now()
                             else coalesce(new.health_since, new.health_updated_at, now()) end;
    if v_api and new.health is null then
      new.health_updated_at := null;  -- added without a colour: nobody has reviewed it (G-10)
    end if;
  elsif new.health is distinct from old.health then
    if v_api or new.health_since is not distinct from old.health_since then
      new.health_since := now();
    end if;
  elsif v_api then
    new.health_since := old.health_since;
  end if;
  return new;
end $$;

create or replace function public.set_brand_health(p_brand_id uuid, p_health public.health, p_reason text default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_reason text := private.visible_text(p_reason);
begin
  if not coalesce(public.can_edit_brand(p_brand_id), false) then
    raise exception using errcode = '42501',
      message = 'Only the brand''s Account Manager, the Head of Sales, the Business Head and the Founder set its health';
  end if;
  if p_health is null then
    raise exception using errcode = '22023', message = 'Choose green, amber or red';
  end if;
  if p_health <> 'green' and v_reason is null then
    raise exception using errcode = '22023', message = 'Say why the brand is amber or red';
  end if;
  -- The trigger health_call holds the length, the new reason for a new colour, and green without one.
  update public.brands
  set health = p_health,
      health_reason = v_reason,
      health_updated_at = now()
  where id = p_brand_id;
end $$;

-- ---- C ----------------------------------------------------------------------------------------------
-- A name as two people would call it the same: small letters, one form of each accent, blanks joined, invisible
-- characters left out wherever they are.
create or replace function private.brand_name_key(p_name text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select lower(normalize(btrim(regexp_replace(
    regexp_replace(p_name, '[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\U000e0000-\U000e0fff]', '', 'g'),
    '[[:space:][:cntrl:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', ' ', 'g')), NFKC));
$$;
comment on function private.brand_name_key(text) is
  'P2-T10: a brand name for comparing: lower case, blanks joined, invisible characters removed.';

-- Refuses a name another brand has. One name at a time (the lock), so two people do not both take it.
create or replace function private.refuse_taken_brand_name(p_name text, p_brand_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('private.brand_name'));
  if exists (select 1 from public.brands b
             where b.id is distinct from p_brand_id and private.brand_name_key(b.name) = private.brand_name_key(p_name)) then
    raise exception using errcode = '22023', message = 'There is already a brand with this name';
  end if;
end $$;
comment on function private.refuse_taken_brand_name(text, uuid) is
  'P2-T10: raises when a brand other than p_brand_id has this name (private.brand_name_key).';

-- A free slug for a new brand: the name in lower case without accents, "-" between words, at most 60
-- characters, then -2, -3 and so on. A name with no Latin letter or digit gives "brand". Called under the lock of
-- refuse_taken_brand_name, so two brands added together do not get the same one.
create or replace function private.new_brand_slug(p_name text) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_base text;
  v_slug text;
  n int := 1;
begin
  v_base := regexp_replace(normalize(lower(p_name), NFKD), '[\u0300-\u036f''\u2019]', '', 'g');
  v_base := btrim(left(btrim(regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'), '-'), 60), '-');
  v_base := coalesce(nullif(v_base, ''), 'brand');
  v_slug := v_base;
  while exists (select 1 from public.brands b where b.slug = v_slug) loop
    n := n + 1;
    v_slug := v_base || '-' || n;
  end loop;
  return v_slug;
end $$;
comment on function private.new_brand_slug(text) is
  'P2-T10: a free slug made from a new brand''s name.';

-- Someone who can hold a brand: an Account Manager who still has access (not exited, last day not passed).
create or replace function private.can_hold_brand(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select p.role = 'account_manager' and auth_hooks.person_has_access(p.id)
                   from public.people p where p.id = p_person_id), false);
$$;
comment on function private.can_hold_brand(uuid) is
  'P2-T10: the person is an Account Manager and still has access (auth_hooks.person_has_access).';
revoke all on function private.brand_name_key(text), private.refuse_taken_brand_name(text, uuid),
  private.new_brand_slug(text), private.can_hold_brand(uuid) from public, anon;
grant execute on function private.brand_name_key(text), private.refuse_taken_brand_name(text, uuid),
  private.new_brand_slug(text), private.can_hold_brand(uuid) to authenticated, service_role;

-- Fires after the guard_ triggers (name order), which refuse who may not write the column first.
create or replace function private.brand_name_and_slug() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  -- The rule of brands_insert, before anything below looks at other brands: this trigger runs before the
  -- policy, and nobody else may learn from it whether a name exists. The answer is the policy's own.
  if tg_op = 'INSERT' and current_user = 'authenticated'
     and coalesce(public.my_role()::text, '') not in ('founder', 'business_head', 'sales_head') then
    raise exception using errcode = '42501', message = 'new row violates row-level security policy for table "brands"';
  end if;
  if tg_op = 'INSERT' or new.name is distinct from old.name then
    new.name := private.visible_text(new.name);
    if new.name is null then
      raise exception using errcode = '22023', message = 'Give the brand a name';
    elsif char_length(new.name) > 200 then
      raise exception using errcode = '22023', message = 'Keep the name to 200 characters';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.name is distinct from old.name then
    perform private.refuse_taken_brand_name(new.name, new.id);
  end if;
  if tg_op = 'INSERT' and coalesce(btrim(new.slug), '') = '' then
    perform private.refuse_taken_brand_name(new.name, new.id);
    new.slug := private.new_brand_slug(new.name);
  elsif tg_op = 'INSERT' and new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    -- It can never be corrected afterwards, and it is part of the page's address.
    raise exception using errcode = '22023',
      message = 'The slug may have only small letters, digits and single hyphens between them, e.g. urban-threads';
  elsif tg_op = 'UPDATE' and current_user = 'authenticated' and new.slug is distinct from old.slug then
    raise exception using errcode = '42501', message = 'A brand keeps its address, so old links still open it';
  end if;
  if (tg_op = 'INSERT' or new.account_manager_id is distinct from old.account_manager_id)
     and new.account_manager_id is not null and not private.can_hold_brand(new.account_manager_id) then
    raise exception using errcode = '22023', message = 'The Account Manager has left. Choose someone who works here';
  end if;
  return new;
end $$;
comment on function private.brand_name_and_slug() is
  'P2-T10: a brand has a visible name; no other brand''s when it is changed or the slug is blank; a blank slug is made from it, a typed one has a plain form; a signed-in person never changes a slug; the Account Manager still works here.';
revoke all on function private.brand_name_and_slug() from public, anon, authenticated;
create trigger name_and_slug before insert or update on public.brands
  for each row execute function private.brand_name_and_slug();

-- ---- D ----------------------------------------------------------------------------------------------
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
      message = 'Archive and bring back with set_brand_contact_archived() or set_brand_link_archived()';
  elsif old.archived_at is not null then
    raise exception using errcode = '22023', message = 'This is archived. Bring it back before you change it';
  end if;
  return new;
end $$;
comment on function private.archive_columns() is
  'P2-T10: archived_at and archived_by are written only by the two archive functions, and an archived contact or link is not edited; signed-in callers only.';
create trigger archive_columns before insert or update on public.brand_contacts
  for each row execute function private.archive_columns();
create trigger archive_columns before insert or update on public.brand_links
  for each row execute function private.archive_columns();

-- Every writer: a brand with contacts does not lose its last day-to-day contact. The brand row is locked,
-- so two people who each take one away do not both succeed.
create or replace function private.keep_day_to_day_contact() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.brands b where b.id = old.brand_id for no key update;
  if exists (select 1 from public.brand_contacts c where c.brand_id = old.brand_id and c.archived_at is null)
     and not exists (select 1 from public.brand_contacts c
                     where c.brand_id = old.brand_id and c.archived_at is null and c.is_primary) then
    raise exception using errcode = '22023', message = 'Choose another day-to-day contact first';
  end if;
  return null;
end $$;
comment on function private.keep_day_to_day_contact() is
  'P2-T10: a change never leaves a brand that has contacts without its last day-to-day contact (brand_contacts.is_primary).';
revoke all on function private.archive_columns(), private.keep_day_to_day_contact() from public, anon, authenticated;
create trigger keep_day_to_day_contact after update on public.brand_contacts
  for each row
  when (old.is_primary and old.archived_at is null
        and (new.is_primary is not true or new.archived_at is not null or new.brand_id <> old.brand_id))
  execute function private.keep_day_to_day_contact();

create or replace function public.set_brand_contact_archived(
  p_contact_id uuid, p_archived boolean, p_next_primary_id uuid default null, p_leave_none boolean default false)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v public.brand_contacts;
  v_others boolean;
begin
  -- The contacts first, then the brand: the order a plain update takes them in (keep_day_to_day_contact).
  perform 1 from public.brand_contacts c where c.id in (p_contact_id, p_next_primary_id) order by c.id for update;
  select * into v from public.brand_contacts c where c.id = p_contact_id;
  if v.id is null or not coalesce(public.can_edit_brand(v.brand_id), false) then
    raise exception using errcode = '42501', message = 'You cannot change this contact';
  end if;
  if p_archived is null then
    raise exception using errcode = '22023', message = 'Say whether to archive the contact or bring it back';
  end if;
  if p_archived = (v.archived_at is not null) then
    return;
  end if;
  if not p_archived then
    update public.brand_contacts set archived_at = null, archived_by = null where id = v.id;
    return;
  end if;

  perform 1 from public.brands b where b.id = v.brand_id for no key update;
  v_others := exists (select 1 from public.brand_contacts c
                      where c.brand_id = v.brand_id and c.id <> v.id and c.archived_at is null);
  if not v_others then
    if p_leave_none is not true then
      raise exception using errcode = '22023', message = 'This is the only contact. Confirm that the brand will have none';
    end if;
  elsif v.is_primary and not exists (select 1 from public.brand_contacts c
                                     where c.brand_id = v.brand_id and c.id <> v.id and c.archived_at is null
                                       and c.is_primary) then
    update public.brand_contacts set is_primary = true
    where id = p_next_primary_id and id <> v.id and brand_id = v.brand_id and archived_at is null;
    if not found then
      raise exception using errcode = '22023', message = 'Choose who becomes the day-to-day contact';
    end if;
  end if;
  -- The last contact keeps its mark, so bringing it back gives the brand its day-to-day contact again.
  update public.brand_contacts
  set archived_at = now(), archived_by = public.current_person_id(), is_primary = is_primary and not v_others
  where id = v.id;
end $$;
comment on function public.set_brand_contact_archived(uuid, boolean, uuid, boolean) is
  'P2-T10: archives a client contact or brings it back (can_edit_brand only). The last day-to-day contact goes only with a successor (p_next_primary_id); the only contact only when confirmed (p_leave_none).';

create or replace function public.set_brand_link_archived(p_link_id uuid, p_archived boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v public.brand_links;
begin
  select * into v from public.brand_links l where l.id = p_link_id for update;
  if v.id is null or not coalesce(public.can_edit_brand(v.brand_id), false) then
    raise exception using errcode = '42501', message = 'You cannot change this link';
  end if;
  if p_archived is null then
    raise exception using errcode = '22023', message = 'Say whether to archive the link or bring it back';
  end if;
  if p_archived <> (v.archived_at is not null) then
    update public.brand_links
    set archived_at = case when p_archived then now() end,
        archived_by = case when p_archived then public.current_person_id() end
    where id = v.id;
  end if;
end $$;
comment on function public.set_brand_link_archived(uuid, boolean) is
  'P2-T10: archives a brand link or brings it back (can_edit_brand only).';

-- ---- E ----------------------------------------------------------------------------------------------
create or replace function private.last_day_stays_past() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if current_user = 'authenticated' and old.to_date < v_today and (new.to_date is null or new.to_date >= v_today) then
    raise exception using errcode = '22023',
      message = 'A last day that has passed can only be moved to another day before today. Add the person again instead';
  end if;
  return new;
end $$;
comment on function private.last_day_stays_past() is
  'P2-T10 (P2-T01 N-1): a signed-in person corrects a passed brand_members.to_date only to another day before today, so History keeps the gap when someone returns.';
revoke all on function private.last_day_stays_past() from public, anon, authenticated;
create trigger last_day_stays_past before update on public.brand_members
  for each row execute function private.last_day_stays_past();

-- ---- F ----------------------------------------------------------------------------------------------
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
  'P2-T10 (docs/02 F7 History): for whoever can open the brand, its health changes (with the reason given), changes of Account Manager, and contacts and links archived or brought back. Reads audit_log and returns nothing else from it; anyone else 42501.';

revoke all on function public.set_brand_contact_archived(uuid, boolean, uuid, boolean),
  public.set_brand_link_archived(uuid, boolean), public.brand_changes(uuid, int) from public, anon;
grant execute on function public.set_brand_contact_archived(uuid, boolean, uuid, boolean),
  public.set_brand_link_archived(uuid, boolean), public.brand_changes(uuid, int) to authenticated;

-- ---- G ----------------------------------------------------------------------------------------------
-- The review form of the page: set_brand_health decides who may and what is valid; this adds that nobody
-- reviewed the brand since the person's page was filled. p_seen is the health_updated_at they were shown.
create or replace function public.review_brand_health(
  p_brand_id uuid, p_health public.health, p_reason text, p_seen timestamptz) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_reviewed timestamptz;
begin
  if coalesce(public.can_edit_brand(p_brand_id), false) then
    select b.health_updated_at into v_reviewed from public.brands b where b.id = p_brand_id for no key update;
    if v_reviewed is distinct from p_seen then
      raise exception using errcode = '22023', message = 'The health was reviewed after this page was opened';
    end if;
  end if;
  perform public.set_brand_health(p_brand_id, p_health, p_reason);
  select b.health_updated_at into v_reviewed from public.brands b where b.id = p_brand_id;
  return v_reviewed;
end $$;
comment on function public.review_brand_health(uuid, public.health, text, timestamptz) is
  'P2-T10: set_brand_health for the page''s form: refused when the health was reviewed after p_seen (the health_updated_at shown); returns the new health_updated_at.';
revoke all on function public.review_brand_health(uuid, public.health, text, timestamptz) from public, anon;
grant execute on function public.review_brand_health(uuid, public.health, text, timestamptz) to authenticated;
