-- P4-T02 round 2: brands.next_review_on, which nothing filled (docs/02 F7; KPI AM-08). An account review is due every
-- review_cadence_months (3 when empty), and is a completed call of the kind account_review on the brand.
--   next_review_on = the day of the last review held + the cadence; before the first review: "client since" + the cadence.
-- It is written again when a review call is held, put right or taken back, and when the cadence or "client since" changes.
-- No review yet and no "client since", or a cadence below 1: no date, and AM-08 says that it is missing.
-- The column stays the system's: signed-in people may not write it (private.column_guard_rules, "system").

create function private.next_review_on(p_brand uuid, p_cadence int, p_client_since date) returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select (coalesce((select max(work.local_date(c.held_at)) from public.calls c
                    where c.brand_id = p_brand and c.kind = 'account_review' and c.status = 'completed'),
                   p_client_since) + make_interval(months => coalesce(p_cadence, 3)))::date
  where coalesce(p_cadence, 3) >= 1;
$$;
comment on function private.next_review_on(uuid, int, date) is
  'P4-T02 (docs/02 F7): when the next account review of a brand is due: the last one held, else client_since, plus the cadence in months.';

-- Its name sorts after guard_columns and the other guards, so a guard compares what the person sent, not this.
create function private.set_next_review_on() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.next_review_on := private.next_review_on(new.id, new.review_cadence_months, new.client_since);
  return new;
end $$;
create trigger review_date_new before insert on public.brands
  for each row execute function private.set_next_review_on();
create trigger review_date before update of review_cadence_months, client_since on public.brands
  for each row when ((new.review_cadence_months, new.client_since) is distinct from (old.review_cadence_months, old.client_since))
  execute function private.set_next_review_on();

create function private.after_account_review() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.brands b
  set next_review_on = private.next_review_on(b.id, b.review_cadence_months, b.client_since)
  where b.id in (new.brand_id, case when tg_op = 'UPDATE' then old.brand_id end)
    and b.next_review_on is distinct from private.next_review_on(b.id, b.review_cadence_months, b.client_since);
  return null;
end $$;
comment on function private.after_account_review() is
  'P4-T02 (docs/02 F7): a held account review moves the brand''s next review; one put right or taken back moves it again.';
create trigger account_review_new after insert on public.calls
  for each row when (new.kind = 'account_review' and new.held_at is not null) execute function private.after_account_review();
create trigger account_review after update on public.calls
  for each row when ((new.kind = 'account_review' or old.kind = 'account_review')
                     and (new.kind, new.status, new.held_at, new.brand_id) is distinct from (old.kind, old.status, old.held_at, old.brand_id))
  execute function private.after_account_review();

revoke all on function private.next_review_on(uuid, int, date), private.set_next_review_on(), private.after_account_review()
  from public, anon, authenticated;

-- The brands that are here already.
update public.brands b
set next_review_on = private.next_review_on(b.id, b.review_cadence_months, b.client_since)
where b.next_review_on is distinct from private.next_review_on(b.id, b.review_cadence_months, b.client_since);
