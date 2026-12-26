-- P2-T09: lead intake and routing (docs/02 F2, docs/08 "Lead intake").
--
--   A. Keys that find the same lead written in another way: email, phone (Indian numbers), company.
--   B. Who a lead belongs to, duplicates and disqualifying: private.guard_leads.
--   C. public.lead_duplicates: possible duplicates of a deal, with the reason. Someone who may not see the other
--      deal learns only that there is one.
--   D. public.lead_intake_facts: the two clocks of F2 (owner within 2 working hours, first contact within 4) and what
--      the prospect wrote in the form.
--   E. What came in from outside: private.lead_deliveries and the RPCs of the edge function lead-intake, which only
--      service_role may call.
--
-- No column or table of the spec changes. private.lead_deliveries holds what the page never lists: delivery ids, and
-- the prospect's own words, which only the people who may see the lead's email and phone read (docs/04 §6). Kept
-- there they also stay out of audit_log.
-- No alert rule is added: docs/02 F2 names deal_stuck, which exists and skips duplicates.
-- TODO(Q-07): default A, leads live in the panel. crm_lead_id links a lead to the CRM; nothing writes it yet, and
-- nothing is read from the CRM.

-- =====================================================================================================
-- A. Keys
-- =====================================================================================================
create or replace function private.lead_email_key(p_email text) returns text
  language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select nullif(lower(btrim(p_email)), '');
$$;

-- "+91 98765 43210", "098765-43210", "0091 (0) 98765 43210" and "9876543210" give the same key: the ten digits.
-- Any other number keeps all its digits. Fewer than 7 digits is no number to compare.
create or replace function private.lead_phone_key(p_phone text) returns text
  language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select case when length(d) >= 7 then d end
  from (select case when x ~ '^910*[0-9]{10}$' then right(x, 10) else x end
        from (select ltrim(regexp_replace(p_phone, '[^0-9]', '', 'g'), '0')) a(x)) b(d);
$$;

-- "M/s. Demo Foods Pvt. Ltd.", "Demo Foods (P) Ltd" and "demo-foods" give the same key, "Dr Rao & Co." the key of "Dr Rao".
-- A lone P is part of the name, or "S P Limited" would be "S Ltd". A lead without a company (private.add_lead) has none.
create or replace function private.lead_company_key(p_name text) returns text
  language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select nullif(replace(regexp_replace(
           btrim(regexp_replace(regexp_replace(replace(replace(lower(p_name), '(p)', ' pvt '), '&', ' and '), '^\s*m/s\M', ''),
                                '[[:punct:][:space:]]+', ' ', 'g')),
           '((?: and)? (private|pvt|limited|ltd|llp|llc|inc|incorporated|corp|corporation|co|company|opc))+$', ''), ' ', ''), '')
  where p_name !~* '^company not given';
$$;
comment on function private.lead_email_key(text) is 'P2-T09: an email address for comparing leads.';
comment on function private.lead_phone_key(text) is 'P2-T09: a phone number for comparing leads; an Indian number is its last ten digits, however it is written.';
comment on function private.lead_company_key(text) is 'P2-T09: a company name for comparing leads, without punctuation and Pvt Ltd, LLP and the like.';

create index opportunities_lead_email on public.opportunities (private.lead_email_key(contact_email::text));
create index opportunities_lead_phone on public.opportunities (private.lead_phone_key(contact_phone));
create index opportunities_lead_company on public.opportunities (private.lead_company_key(company_name));

-- =====================================================================================================
-- B. Owner, duplicate, disqualified
-- =====================================================================================================
create or replace function private.may_own_leads(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.people p where p.id = p_person and p.role in ('sales_exec', 'sales_head')
                   and auth_hooks.person_has_access(p.id));
$$;
comment on function private.may_own_leads(uuid) is
  'P2-T09: a lead owner is a Sales executive or the Head of Sales with access. A lead given to anyone else would be seen by nobody who works it.';

create or replace function private.guard_leads() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_signed_in boolean := current_user = 'authenticated';
  v_routes boolean := coalesce(public.my_role()::text, '') in ('sales_ops', 'sales_head', 'business_head');
  v_new_owner boolean := new.owner_id is not null;
  v_new_duplicate boolean := new.duplicate_of is not null;
  v_disqualified boolean := coalesce(new.qualification = 'disqualified', false);
  v_code text;
begin
  if tg_op = 'UPDATE' then
    if v_signed_in and not v_routes
       and (new.owner_id, new.duplicate_of) is distinct from (old.owner_id, old.duplicate_of) then
      raise exception using errcode = '42501',
        message = 'Sales Operations and the Head of Sales give a lead its owner and mark duplicates.';
    end if;
    v_new_owner := v_new_owner and new.owner_id is distinct from old.owner_id;
    v_new_duplicate := v_new_duplicate and new.duplicate_of is distinct from old.duplicate_of;
    v_disqualified := v_disqualified and old.qualification is distinct from 'disqualified';
    -- Opened again: guard_opportunities clears the reason, so the lead is looked at anew.
    if old.stage = 'lost' and new.stage <> 'lost' and new.qualification = 'disqualified' then
      new.qualification := 'unqualified';
    end if;
  -- A new lead: RLS lets a Sales executive name only themselves; an Account Manager names nobody.
  elsif v_signed_in and not v_routes
        and (v_new_duplicate or (v_new_owner and coalesce(public.my_role()::text, '') = 'account_manager')) then
    raise exception using errcode = '42501',
      message = 'Sales Operations and the Head of Sales give a lead its owner and mark duplicates.';
  end if;

  -- docs/02 F2 step 4. A disqualified lead is closed as lost, so it leaves the open deals and deal_stuck.
  if v_disqualified and (new.stage <> 'lost' or coalesce(new.lost_reason, '') !~ '[^[:space:]]') then
    raise exception using errcode = 'P0001', detail = 'disqualify_reason',
      message = 'To disqualify a lead, give the reason. The lead is then closed as lost.';
  end if;

  if v_signed_in and v_new_owner and not private.may_own_leads(new.owner_id) then
    raise exception using errcode = 'P0001', detail = 'lead_owner',
      message = 'A lead is given to a Sales executive or the Head of Sales who can sign in.';
  end if;

  if v_new_duplicate then
    -- One mark at a time, so two people cannot mark two leads as duplicates of each other.
    perform pg_advisory_xact_lock(hashtextextended('kiganto.lead_duplicates', 0));
    if new.duplicate_of = new.id then
      raise exception using errcode = 'P0001', detail = 'duplicate_self',
        message = 'A lead is not a duplicate of itself. Choose the other deal.';
    end if;
    select d.code into v_code from public.opportunities o join public.opportunities d on d.id = o.duplicate_of
    where o.id = new.duplicate_of;
    if found then
      raise exception using errcode = 'P0001', detail = 'duplicate_chain',
        message = 'That deal is itself marked as a duplicate of ' || v_code || '. Choose ' || v_code || '.';
    end if;
    select o.code into v_code from public.opportunities o where o.duplicate_of = new.id order by o.code limit 1;
    if found then
      raise exception using errcode = 'P0001', detail = 'duplicate_chain',
        message = v_code || ' is marked as a duplicate of this lead. Change that mark first.';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_leads() is
  'P2-T09 (docs/02 F2): who gives a lead its owner and marks duplicates, who may own a lead, no chain of duplicates, and a reason for a disqualified lead.';
create trigger guard_leads before insert or update on public.opportunities
  for each row execute function private.guard_leads();

-- =====================================================================================================
-- C. Possible duplicates
-- =====================================================================================================
-- One row per lead, however many deals look like it (the Data API gives at most 1,000 rows): the three best deals with
-- their reasons, how many the caller may see, and whether there is one the caller may not see.
--   * Each key is looked up once for all leads that share it, and reads the 51 oldest deals. capped: there are more.
--     It is said only when the caller may see all 51, so it tells nothing about hidden deals.
--   * Access is checked once per deal. Who sees a deal's contacts also sees the deal (docs/04 §6).
--   * A deal marked as a duplicate stands for the one it points to; the caller must see both.
create or replace function public.lead_duplicates(p_ids uuid[])
  returns table (lead_id uuid, deals jsonb, visible int, capped boolean, hidden boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  with mine as materialized (
    select o.id, o.duplicate_of, private.lead_email_key(o.contact_email::text) as email,
           private.lead_phone_key(o.contact_phone) as phone, private.lead_company_key(o.company_name) as company
    from public.opportunities o
    where o.id = any (p_ids[1:200]) and public.can_see_opportunity_contacts(o.id)
  ), keys as materialized (
    select m.id as lead_id, k.reason, k.key
    from mine m cross join lateral (values ('email', m.email), ('phone', m.phone), ('company_name', m.company)) k(reason, key)
    where k.key is not null and m.duplicate_of is null
  ), found as materialized (
    select k.reason, k.key, x.id, coalesce(x.duplicate_of, x.id) as other_id
    from (select distinct reason, key from keys) k
    cross join lateral (
      (select o.id, o.duplicate_of from public.opportunities o
       where k.reason = 'email' and private.lead_email_key(o.contact_email::text) = k.key order by o.created_at, o.id limit 51)
      union all
      (select o.id, o.duplicate_of from public.opportunities o
       where k.reason = 'phone' and private.lead_phone_key(o.contact_phone) = k.key order by o.created_at, o.id limit 51)
      union all
      (select o.id, o.duplicate_of from public.opportunities o
       where k.reason = 'company_name' and private.lead_company_key(o.company_name) = k.key order by o.created_at, o.id limit 51)) x
  ), access as materialized (
    select d.id, public.can_see_opportunity_contacts(d.id) as ok from (select f.id from found f union select f.other_id from found f) d
  ), looked as materialized (
    select f.*, a.ok and b.ok as ok, count(*) over (partition by f.reason, f.key) = 51 as more
    from found f join access a on a.id = f.id join access b on b.id = f.other_id
  ), hits as (
    select k.lead_id, l.other_id, l.reason, l.ok from keys k join looked l using (reason, key) where l.other_id <> k.lead_id
  ), best as (
    select h.lead_id, h.reasons, o.code, o.company_name, o.stage,
           row_number() over (partition by h.lead_id order by cardinality(h.reasons) desc, o.created_at, o.id) as place
    from (select x.lead_id, x.other_id, array_agg(distinct x.reason order by x.reason) as reasons
          from hits x where x.ok group by 1, 2) h
    join public.opportunities o on o.id = h.other_id
  )
  select m.id,
         coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'company_name', b.company_name, 'stage', b.stage,
                                                       'reasons', b.reasons) order by b.place)
                   from best b where b.lead_id = m.id and b.place <= 3), '[]'),
         (select count(*)::int from best b where b.lead_id = m.id),
         exists (select 1 from keys k join looked l using (reason, key) where k.lead_id = m.id
                 group by l.reason, l.key having bool_and(l.ok and l.more)),
         exists (select 1 from hits h where h.lead_id = m.id and not h.ok)
  from mine m;
$$;
comment on function public.lead_duplicates(uuid[]) is
  'P2-T09: possible duplicates (same email, phone or company_name), one row for each lead the caller works on. Of a deal the caller may not see it says only that there is one (hidden): not which, how many or why. Nothing is merged or marked.';

-- =====================================================================================================
-- D. The clocks, and what the prospect wrote
-- =====================================================================================================
create or replace function private.lead_sla_hours(p_key text, p_default numeric) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (s.value #>> '{}')::numeric from public.settings s
                   where s.key = p_key and jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric > 0), p_default);
$$;

-- =====================================================================================================
-- E. What came in from outside
-- =====================================================================================================
create table private.lead_deliveries (
  source text not null check (source in ('website', 'meta')),
  -- The website's own id of the delivery, or Meta's lead id.
  delivery_id text not null check (length(delivery_id) between 1 and 64),
  body_hash text,
  received_at timestamptz not null default now(),
  opportunity_id uuid references public.opportunities (id),
  enquiry text check (length(enquiry) <= 4000),
  -- Meta only: which form, and how fetching the lead went.
  form_id text,
  tries int not null default 0,
  tried_at timestamptz,
  error text,
  -- Someone added the lead by hand (close_meta_leads).
  closed_at timestamptz,
  closed_by uuid references public.people (id),
  primary key (source, delivery_id)
);
create unique index lead_deliveries_opportunity on private.lead_deliveries (opportunity_id) where opportunity_id is not null;
alter table private.lead_deliveries enable row level security;
revoke all on private.lead_deliveries from public, anon, authenticated, service_role;
comment on table private.lead_deliveries is
  'P2-T09: one row per delivery from the website form or Meta lead ads. A delivery that comes again finds its row and makes no second lead. enquiry is the prospect''s own text, read through lead_intake_facts.';

create table private.lead_rate (
  source text primary key,
  window_start timestamptz not null,
  used int not null
);
alter table private.lead_rate enable row level security;
revoke all on private.lead_rate from public, anon, authenticated, service_role;
comment on table private.lead_rate is 'P2-T09: how many deliveries each source has sent in the current window.';

create or replace function public.lead_intake_facts(p_ids uuid[])
  returns table (lead_id uuid, enquiry text, assign_due_at timestamptz, assign_minutes_left int,
                 contact_due_at timestamptz, contact_minutes_left int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select o.id, case when public.can_see_opportunity_contacts(o.id) then d.enquiry end,
         t.assign_at, case when o.owner_id is null then floor(work.working_hours_between(now(), t.assign_at) * 60)::int end,
         t.contact_at, case when o.first_contacted_at is null then floor(work.working_hours_between(now(), t.contact_at) * 60)::int end
  from public.opportunities o
  left join private.lead_deliveries d on d.opportunity_id = o.id
  cross join lateral (
    select work.add_working_hours(o.created_at, private.lead_sla_hours('lead_routing_sla_working_hours', 2)) as assign_at,
           work.add_working_hours(o.created_at, private.lead_sla_hours('lead_first_response_sla_working_hours', 4)) as contact_at) t
  where o.id = any (p_ids[1:200]) and public.can_see_opportunity(o.id);
$$;
comment on function public.lead_intake_facts(uuid[]) is
  'P2-T09 (docs/02 F2; KPIs SOP-01 and SAL-02): when an owner and the first contact are due, counted from the lead''s arrival in working time, the working minutes left (negative = late, null = done), and the prospect''s own text for those who see the lead''s contacts.';

-- Final: Meta refused to give the lead ten times, or deleted it (it keeps a lead for 90 days). An outage at Meta does not
-- use up a try.
create or replace function private.meta_lead_lost(d private.lead_deliveries) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select d.tries >= 10 or d.received_at < now() - interval '90 days';
$$;

-- The leads Meta has announced that are not in the panel, for the people who route leads (G-10).
create or replace function public.meta_leads_waiting() returns table (waiting int, lost int, newest_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select (count(*) filter (where not private.meta_lead_lost(d)))::int, (count(*) filter (where private.meta_lead_lost(d)))::int,
         max(d.received_at)
  from private.lead_deliveries d
  where d.source = 'meta' and d.opportunity_id is null and d.closed_at is null
    and coalesce(public.my_role()::text, '') in ('founder', 'business_head', 'sales_head', 'sales_ops');
$$;
comment on function public.meta_leads_waiting() is
  'P2-T09: Meta leads announced but not in the panel: waiting to be fetched, or lost (never tried again). 0 for everyone who does not route or oversee leads.';

-- "I added them by hand." Only the leads the person was shown: with another number of them nothing is closed.
create or replace function public.close_meta_leads(p_count int, p_newest timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  if coalesce(public.my_role()::text, '') not in ('sales_ops', 'sales_head', 'business_head') then
    raise exception using errcode = '42501', message = 'Sales Operations and the Head of Sales look after the leads from Meta.';
  end if;
  update private.lead_deliveries set closed_at = now(), closed_by = public.current_person_id()
  where source = 'meta' and opportunity_id is null and closed_at is null and received_at <= p_newest;
  get diagnostics n = row_count;
  if n = 0 or n is distinct from p_count then
    raise exception using errcode = 'P0001', detail = 'meta_leads_changed',
      message = 'The leads from Meta changed meanwhile. Look at the new number first.';
  end if;
end $$;
comment on function public.close_meta_leads(int, timestamptz) is
  'P2-T09: closes the announced Meta leads the caller was shown, because they were added by hand. A closed lead is not fetched any more.';

-- One row per source, so the count also puts deliveries of one source in line.
create or replace function private.lead_rate_ok(p_source text, p_max int, p_window interval) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into private.lead_rate as r (source, window_start, used) values (p_source, now(), 1)
  on conflict (source) do update
    set window_start = case when r.window_start <= now() - p_window then now() else r.window_start end,
        used = case when r.window_start <= now() - p_window then 1 else r.used + 1 end
  returning used <= p_max;
$$;

-- The edge function has checked every field. left() is the second fence, so a mistake there cannot fill the database.
create or replace function private.add_lead(p_source public.lead_source, p_lead jsonb) returns uuid
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.opportunities (company_name, contact_name, contact_email, contact_phone, source, source_detail, city,
                                    services_interested)
  -- Without a company: the words lead_company_key knows, so such leads never look like the same company.
  values (left(coalesce(nullif(p_lead ->> 'company_name', ''),
                        'Company not given' || coalesce(' (' || nullif(p_lead ->> 'contact_name', '') || ')', '')), 200),
          left(nullif(p_lead ->> 'contact_name', ''), 200), left(nullif(p_lead ->> 'email', ''), 254),
          left(nullif(p_lead ->> 'phone', ''), 40), p_source, left(nullif(p_lead ->> 'source_detail', ''), 200),
          left(nullif(p_lead ->> 'city', ''), 120),
          -- A code the catalogue does not know is left out: a lead is never lost over it.
          (select array_agg(s.code order by s.code) from public.services s
           where s.code in (select jsonb_array_elements_text(coalesce(p_lead -> 'services', '[]')))))
  returning id;
$$;

create or replace function public.receive_website_lead(p_delivery_id uuid, p_body_hash text, p_lead jsonb) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_hash text;
begin
  select d.body_hash into v_hash from private.lead_deliveries d where d.source = 'website' and d.delivery_id = p_delivery_id::text;
  if not found then
    -- 30 in 10 minutes. The website keeps a refused lead and sends it again (docs/08).
    if not private.lead_rate_ok('website', 30, interval '10 minutes') then
      return 'limited';
    end if;
    insert into private.lead_deliveries (source, delivery_id, body_hash, enquiry)
    values ('website', p_delivery_id::text, p_body_hash, left(nullif(p_lead ->> 'message', ''), 4000))
    on conflict do nothing;
    if found then
      update private.lead_deliveries set opportunity_id = private.add_lead('website', p_lead)
      where source = 'website' and delivery_id = p_delivery_id::text;
      return 'created';
    end if;
    select d.body_hash into v_hash from private.lead_deliveries d where d.source = 'website' and d.delivery_id = p_delivery_id::text;
  end if;
  return case when v_hash = p_body_hash then 'repeat' else 'reused' end;
end $$;
comment on function public.receive_website_lead(uuid, text, jsonb) is
  'P2-T09 lead-intake: created, repeat (the same delivery again), reused (the id with another body) or limited. Says nothing about other leads. service_role only.';

-- Only ids arrive in Meta's webhook. They are kept here until the lead itself can be fetched.
create or replace function public.receive_meta_leads(p_leads jsonb) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not private.lead_rate_ok('meta', 300, interval '10 minutes') then
    return 'limited';
  end if;
  insert into private.lead_deliveries (source, delivery_id, form_id)
  select distinct on (l.lead_id) 'meta', l.lead_id, left(l.form_id, 64) from jsonb_to_recordset(p_leads) as l(lead_id text, form_id text)
  on conflict do nothing;
  return 'ok';
end $$;
comment on function public.receive_meta_leads(jsonb) is 'P2-T09 lead-intake: keeps the ids of new Meta leads, each once. service_role only.';

-- The one tried longest ago comes first, so a lead that fails never holds up the others.
create or replace function public.meta_leads_to_fetch() returns setof text
  language sql stable security definer set search_path = public, pg_temp as $$
  select d.delivery_id from private.lead_deliveries d
  where d.source = 'meta' and d.opportunity_id is null and d.closed_at is null and not private.meta_lead_lost(d)
  order by d.tried_at nulls first, d.received_at limit 25;
$$;
comment on function public.meta_leads_to_fetch() is 'P2-T09 lead-intake: Meta leads still to fetch. service_role only.';

create or replace function public.store_meta_lead(p_lead_id text, p_lead jsonb, p_error text, p_counts boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  d private.lead_deliveries;
begin
  select * into d from private.lead_deliveries x where x.source = 'meta' and x.delivery_id = p_lead_id for update;
  if not found or d.opportunity_id is not null or d.closed_at is not null then
    return;   -- fetched by another run, or added by hand, meanwhile
  end if;
  if p_lead is null then
    update private.lead_deliveries set tries = tries + (case when p_counts then 1 else 0 end), tried_at = clock_timestamp(),
           error = left(p_error, 60)
    where source = 'meta' and delivery_id = p_lead_id;
    return;
  end if;
  update private.lead_deliveries set opportunity_id = private.add_lead('meta_ads', p_lead), error = null,
         enquiry = left(nullif(p_lead ->> 'message', ''), 4000)
  where source = 'meta' and delivery_id = p_lead_id;
end $$;
comment on function public.store_meta_lead(text, jsonb, text, boolean) is
  'P2-T09 lead-intake: a fetched Meta lead becomes one deal; a failed fetch is noted with a short code, and p_counts uses up one of its ten tries. service_role only.';

-- =====================================================================================================
-- F. Grants
-- =====================================================================================================
revoke all on function private.lead_email_key(text), private.lead_phone_key(text), private.lead_company_key(text),
  private.may_own_leads(uuid), private.guard_leads(), private.meta_lead_lost(private.lead_deliveries), private.lead_sla_hours(text, numeric),
  private.lead_rate_ok(text, int, interval), private.add_lead(public.lead_source, jsonb),
  public.lead_duplicates(uuid[]), public.lead_intake_facts(uuid[]), public.meta_leads_waiting(), public.close_meta_leads(int, timestamptz),
  public.receive_website_lead(uuid, text, jsonb), public.receive_meta_leads(jsonb), public.meta_leads_to_fetch(),
  public.store_meta_lead(text, jsonb, text, boolean)
  from public, anon, authenticated, service_role;
-- An index calls its functions as whoever writes the row, and the guard runs as the caller.
grant execute on function private.lead_email_key(text), private.lead_phone_key(text), private.lead_company_key(text)
  to authenticated, service_role;
grant execute on function private.may_own_leads(uuid) to authenticated;
grant execute on function public.lead_duplicates(uuid[]), public.lead_intake_facts(uuid[]), public.meta_leads_waiting(),
  public.close_meta_leads(int, timestamptz) to authenticated;
grant execute on function public.receive_website_lead(uuid, text, jsonb), public.receive_meta_leads(jsonb),
  public.meta_leads_to_fetch(), public.store_meta_lead(text, jsonb, text, boolean) to service_role;
