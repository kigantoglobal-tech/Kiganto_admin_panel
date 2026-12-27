-- P5 loose ends A (1): what /people/holidays needs (spec holidays; docs/02 F21, docs/04 §3).
--
-- Everyone reads the holidays, HR writes them: both as before (03_rls_org). New is that a holiday can be taken off the
-- list. Nothing is deleted (G-02): the row gets removed_at, nobody signed in reads it any more, and no function counts
-- it. The audit log keeps who did it.
--
--   A. holidays.removed_at; the select policy leaves removed rows out.
--   B. holidays_10_check, for signed-in callers: a holiday that has passed stays as it is, because the updates and
--      KPIs of that day were counted with it. One that was forgotten may still be added, back to 1 January, and one that
--      was added by mistake may be taken off within 7 days of adding it (holidays.added_at), also when it has passed.
--   C. holidays_20_back: adding a day that was removed takes the old row back, so a day stays unique, also in a file.
--   D. public.remove_holiday().
--   E. Every function that reads the holidays leaves the removed ones out, changed where it stands.
--
-- Due times that are already set do not move when a holiday changes: they are stored on their record. The page says so.

-- =====================================================================================================
-- A. The column and who reads it
-- =====================================================================================================
alter table public.holidays add column removed_at timestamptz;
alter table public.holidays add column added_at timestamptz not null default now();
update public.holidays set added_at = created_at;
comment on column public.holidays.added_at is 'When it was put on the list, or put back; one that has passed can be taken off for 7 days from then [filled by: sys]';
comment on column public.holidays.removed_at is 'When it was taken off the list; it no longer counts and nobody reads it [filled by: sys]';

alter policy holidays_select on public.holidays
  using ((select public.current_person_id()) is not null and removed_at is null);

-- Who writes holidays, for the two functions below; the policies holidays_insert and holidays_update say it for the
-- table. P2-T11 (private.holds) adds the Founder and the Business Head in all three.
create function private.writes_holidays() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.my_role() = 'hr', false);
$$;
comment on function private.writes_holidays() is 'P5 loose ends A: the caller keeps the holiday list (docs/04 §3: HR).';

-- =====================================================================================================
-- B, C. What may be written
-- =====================================================================================================
create function private.check_holiday() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.removed_at is distinct from (case when tg_op = 'UPDATE' then old.removed_at end) then
    raise exception using errcode = '42501', column = 'removed_at',
      message = 'A holiday is taken off the list on the Holidays page.';
  end if;
  -- Nobody types when it was added: an insert is now, whatever was sent.
  new.added_at := case when tg_op = 'UPDATE' then old.added_at else now() end;
  new.name := btrim(new.name);
  if new.name = '' or length(new.name) > 100 then
    raise exception using errcode = 'P0001', column = 'name', message = 'Give the holiday a name of at most 100 characters.';
  end if;
  if new.day > (date_trunc('year', v_today) + interval '11 years')::date - 1 then
    raise exception using errcode = 'P0001', column = 'day',
      message = 'This day is more than ten years ahead. Check the year.';
  end if;
  if tg_op = 'INSERT' then
    if new.day < date_trunc('year', v_today)::date then
      raise exception using errcode = 'P0001', column = 'day', message = 'This day is in an earlier year. Check the year.';
    end if;
  elsif (new.day, new.name) is distinct from (old.day, old.name) then
    if old.day < v_today then
      raise exception using errcode = 'P0001', column = 'day', message = 'This holiday has passed, so it stays as it is.';
    elsif new.day < v_today then
      raise exception using errcode = 'P0001', column = 'day', message = 'The new day has passed already. Choose a day from today on.';
    end if;
  end if;
  return new;
end $$;
comment on function private.check_holiday() is
  'P5 loose ends A: signed-in callers never change a holiday that has passed, nor added_at and removed_at by hand.';

-- Runs as the owner, because nobody signed in reads a removed row. Anyone but HR falls through, and the policy refuses
-- the insert as before.
create function private.holiday_back() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.day <> old.day and private.writes_holidays()
       and exists (select 1 from public.holidays h where h.day = new.day and h.removed_at is not null) then
      raise exception using errcode = 'P0001', column = 'day',
        message = 'A holiday on this day was taken off the list before. Add that day, and remove this one.';
    end if;
    return new;
  end if;
  if private.writes_holidays() then
    update public.holidays h set removed_at = null, added_at = now(), name = new.name where h.day = new.day and h.removed_at is not null;
    if found then
      return null;
    end if;
  end if;
  return new;
end $$;
comment on function private.holiday_back() is
  'P5 loose ends A: adding a day that was taken off the list brings its row back, with the new name.';

create trigger holidays_10_check before insert or update on public.holidays
  for each row execute function private.check_holiday();
create trigger holidays_20_back before insert or update of day on public.holidays
  for each row execute function private.holiday_back();

-- =====================================================================================================
-- D. Taking one off the list
-- =====================================================================================================
create function public.remove_holiday(p_id uuid, p_seen timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  h public.holidays;
begin
  if not private.writes_holidays() then
    raise exception using errcode = '42501', message = 'Only HR changes the holidays.';
  end if;
  select * into h from public.holidays x where x.id = p_id and x.removed_at is null for update;
  if not found or h.updated_at is distinct from p_seen then
    raise exception using errcode = 'P0001', message = 'This holiday was changed or removed after you opened the page.';
  end if;
  if h.day < work.local_date(now()) and h.added_at < now() - interval '7 days' then
    raise exception using errcode = 'P0001', message = 'This holiday has passed and was added more than 7 days ago, so it stays as it is.';
  end if;
  update public.holidays x set removed_at = now() where x.id = h.id;
end $$;
comment on function public.remove_holiday(uuid, timestamptz) is
  'P5 loose ends A: takes a holiday off the list, if nobody changed it since p_seen: one that has not passed, or one added in the last 7 days. HR.';

revoke all on function private.writes_holidays(), private.check_holiday(), private.holiday_back(),
  public.remove_holiday(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.remove_holiday(uuid, timestamptz) to authenticated;

-- =====================================================================================================
-- E. The readers. Each keeps its text; only its look at the holidays gets the condition.
-- =====================================================================================================
do $$
declare
  c_old constant text := 'public.holidays h where h.day';
  c_new constant text := 'public.holidays h where h.removed_at is null and h.day';
  r record;
  v_changed text[] := '{}';
begin
  for r in
    select p.oid, p.oid::regprocedure::text as name
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f' and n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc like '%public.holidays%'
      and p.oid <> all (array['private.holiday_back()'::regprocedure, 'public.remove_holiday(uuid, timestamptz)'::regprocedure]::oid[])
    order by 2
  loop
    if replace(pg_get_functiondef(r.oid), c_old, '') like '%public.holidays%' then
      raise exception 'P5 loose ends A: % reads public.holidays in a way this migration does not know', r.name;
    end if;
    execute replace(pg_get_functiondef(r.oid), c_old, c_new);
    v_changed := v_changed || r.name;
  end loop;
  if not ('work.is_working_day(date,uuid)' = any (v_changed)) then
    raise exception 'P5 loose ends A: work.is_working_day was not changed (changed: %)', v_changed;
  end if;
end $$;
