-- P2-T01 (1 of 2): brand health, members and links (docs/02 F7, docs/09 §6).
--
--   A. brands.health_since (spec): when the health last changed colour. health_updated_at is the time of the
--      last review (P1-T04b guard_stamp_health), so it moves every week; "amber for 14 days" cannot be
--      counted from it.
--   B. Amber and red need a reason someone can read, for every writer (constraint brands_health_reason_given).
--   C. private.brand_health_call(), for every writer: trims the reason, limits it to 500 characters, asks for
--      a new one when the colour changes between amber and red, stores none for green or no colour, and
--      stamps health_since.
--   D. public.set_brand_health(brand, health, reason): the weekly review. A review that keeps the colour
--      and the reason changes no column a person may write, so a plain UPDATE would not refresh
--      health_updated_at; this stamps it. Writers are exactly those of brands_update who may change health
--      (can_edit_brand: Founder, Business Head, Head of Sales, the brand's AM). No policy is widened.
--   E. A membership ends on or after the day it starts; a brand link is an https address with no user name
--      or password in it (spec "https address only", G-07).

-- ---- A ----------------------------------------------------------------------------------------------
alter table public.brands add column if not exists health_since timestamptz;
comment on column public.brands.health_since is 'When the health last changed colour (brand_health_red counts 14 days of amber from here; a weekly review that keeps the colour does not move it) [filled by: sys]';
update public.brands set health_since = coalesce(health_updated_at, created_at) where health_since is null;

-- (The listed code points are the blanks [:space:] leaves out, such as the no-break and zero-width space.)
-- ---- B ----------------------------------------------------------------------------------------------
alter table public.brands add constraint brands_health_reason_given
  check (health is null or health = 'green' or coalesce(health_reason, '') ~ '[^[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]');

-- ---- C ----------------------------------------------------------------------------------------------
-- Named to run after the guard_ triggers (alphabetical order): guard_columns compares what the caller
-- changed, and health_since is not the caller's. A signed-in caller's own value for health_since is always
-- replaced; the owner (seed, repair) may give one.
create or replace function private.brand_health_call() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_api boolean := current_user = 'authenticated';
  v_reason text := nullif(regexp_replace(coalesce(new.health_reason, ''), '^[[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]+|[[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]+$', '', 'g'), '');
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
  elsif new.health is distinct from old.health then
    if v_api or new.health_since is not distinct from old.health_since then
      new.health_since := now();
    end if;
  elsif v_api then
    new.health_since := old.health_since;
  end if;
  return new;
end $$;
comment on function private.brand_health_call() is
  'P2-T01: brands.health_since is the time the health last changed colour; the reason is trimmed, at most 500 characters, new for a new colour, and not kept for green.';
revoke all on function private.brand_health_call() from public, anon, authenticated;
create trigger health_call before insert or update on public.brands
  for each row execute function private.brand_health_call();

-- ---- D ----------------------------------------------------------------------------------------------
create or replace function public.set_brand_health(p_brand_id uuid, p_health public.health, p_reason text default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_reason text := nullif(regexp_replace(coalesce(p_reason, ''), '^[[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]+|[[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]+$', '', 'g'), '');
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
comment on function public.set_brand_health(uuid, public.health, text) is
  'P2-T01 (docs/02 F7): the weekly health review of a brand: sets the colour and the reason (required for amber and red) and stamps health_updated_at even when nothing changed. can_edit_brand only; anyone else 42501.';
revoke all on function public.set_brand_health(uuid, public.health, text) from public, anon;
grant execute on function public.set_brand_health(uuid, public.health, text) to authenticated;

-- ---- E ----------------------------------------------------------------------------------------------
alter table public.brand_members add constraint brand_members_ends_after_start
  check (to_date is null or to_date >= from_date);
-- The host part holds no "@", so no user name or password.
alter table public.brand_links add constraint brand_links_https_only
  check (url ~* '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$');
