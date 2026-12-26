-- P3-T09 (1 of 4): client reports, what is stored and what they say (docs/02 F15, docs/08).
--
--   A. Columns on client_reports, and the tables client_report_deliveries and whatsapp_stops (spec, G-03).
--   B. Who writes: people write only the summary, while the report is a draft. Everything else is changed by the
--      functions of 20261226201000. The numbers and the text of a report that was approved or went out are fixed,
--      for every writer.
--   C. WhatsApp consent: a STOP belongs to the number, on every brand and for contacts typed in later, until the same
--      person says START or a consent dated after it is recorded. A changed number needs a new consent.
--      private.report_address() is the one place that says whether a contact may get a report, and where.
--   D. What a report says: private.daily_report() and private.monthly_report(). The text the client reads is
--      made here once and stored in client_reports.data, so the email, the WhatsApp message and the panel's page
--      cannot differ. Missing or old numbers are left out and named as not available, never 0 (G-10). Ratios
--      are sum over sum (G-11). Nothing internal goes in: no cost, margin, health, remark, note or employee
--      other than the Account Manager.
--
-- client_reports_select is unchanged (brand visibility). private.column_guard_rules is not redefined.
-- audit.ignored_columns() is redefined (20261223190000's two lines and five more): the summary is saved every few seconds while it is
-- typed, and each of those would copy the whole report into the audit log twice. The change of status that
-- approves it is recorded, with the text in it.

-- ---- A ----------------------------------------------------------------------------------------------
alter table public.client_reports
  add column status text default 'draft' not null,
  add column status_note text,
  add column data jsonb,
  add column data_at timestamptz,
  add column approved_by uuid,
  add column approved_at timestamptz,
  add column revision int default 1 not null;
alter table public.client_reports add foreign key (approved_by) references public.people(id);
create index on public.client_reports (approved_by);
comment on column public.client_reports.channel is 'email, whatsapp: how it reached the client [filled by: sys]';
comment on column public.client_reports.file_url is 'Report file. Not used: the whole report is in the email [filled by: sys]';
comment on column public.client_reports.summary is 'Interpretation and actions (monthly). Written while the report is a draft [filled by: am, tl]';
comment on column public.client_reports.status is 'Daily: waiting (for the numbers), sending, sent or not_sent. Monthly: draft, approved (numbers and text fixed), sending, sent or not_sent. Only functions change it [filled by: sys, am, dmh]';
comment on column public.client_reports.status_note is 'Why it waits or was not sent, a short code (meta_late, meta_lost, zone_unknown, build_failed, no_contact, sending_off, no_answer, failed) [filled by: sys]';
comment on column public.client_reports.data is 'The numbers as the client reads them. Fixed when the report is approved (monthly) or goes out (daily) [filled by: sys]';
comment on column public.client_reports.data_at is 'When the numbers were put together [filled by: sys]';
comment on column public.client_reports.approved_by is 'Who approved the monthly report [filled by: sys]';
comment on column public.client_reports.approved_at is 'When it was approved [filled by: sys]';
comment on column public.client_reports.revision is 'Goes up when a sent report is corrected [filled by: sys]';

create table public.client_report_deliveries (
  id uuid default gen_random_uuid() primary key,
  report_id uuid not null,
  brand_id uuid not null,
  contact_id uuid not null,
  channel text not null,
  revision int default 1 not null,
  state public.delivery_state default 'waiting' not null,
  attempts int default 0 not null,
  next_at timestamptz,
  address_key text,
  detail text,
  provider text,
  message_key text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (report_id, revision, contact_id, channel)
);
alter table public.client_report_deliveries enable row level security;
comment on table public.client_report_deliveries is 'Each contact a client report goes to, per channel, and what became of it. No address, number, message or message id is kept here.';
comment on column public.client_report_deliveries.id is 'Primary key [filled by: sys]';
comment on column public.client_report_deliveries.report_id is 'Report [filled by: sys]';
comment on column public.client_report_deliveries.brand_id is 'Brand [filled by: sys]';
comment on column public.client_report_deliveries.contact_id is 'Contact [filled by: sys]';
comment on column public.client_report_deliveries.channel is 'email or whatsapp [filled by: sys]';
comment on column public.client_report_deliveries.revision is 'The report''s revision it carries [filled by: sys]';
comment on column public.client_report_deliveries.state is 'waiting, sending, sent, skipped, failed or provider_off (sending was switched off; the row says what would have been sent) [filled by: sys]';
comment on column public.client_report_deliveries.attempts is 'Tries so far [filled by: sys]';
comment on column public.client_report_deliveries.next_at is 'Earliest next look, or until when the run that is sending holds it [filled by: sys]';
comment on column public.client_report_deliveries.address_key is 'SHA-256 of the address or number it goes to, so that one address gets a report once [filled by: sys]';
comment on column public.client_report_deliveries.detail is 'Why it was skipped or failed; a short code, never personal data [filled by: sys]';
comment on column public.client_report_deliveries.provider is 'The service that took it: gmail, resend or whatsapp_cloud [filled by: sys]';
comment on column public.client_report_deliveries.message_key is 'SHA-256 of WhatsApp''s message id (the id itself holds the number), to match its delivery status [filled by: sys]';
comment on column public.client_report_deliveries.sent_at is 'Handed to the service [filled by: sys]';
comment on column public.client_report_deliveries.delivered_at is 'WhatsApp says it arrived [filled by: sys]';
comment on column public.client_report_deliveries.read_at is 'WhatsApp says it was read [filled by: sys]';
comment on column public.client_report_deliveries.created_at is 'Created [filled by: sys]';
comment on column public.client_report_deliveries.created_by is 'Creator [filled by: sys]';
comment on column public.client_report_deliveries.updated_at is 'Last change [filled by: sys]';
comment on column public.client_report_deliveries.updated_by is 'Last changed by [filled by: sys]';
create unique index on public.client_report_deliveries (message_key) where message_key is not null;
alter table public.client_report_deliveries add foreign key (report_id) references public.client_reports(id);
alter table public.client_report_deliveries add foreign key (brand_id) references public.brands(id);
alter table public.client_report_deliveries add foreign key (contact_id) references public.brand_contacts(id);
alter table public.client_report_deliveries add foreign key (created_by) references public.people(id);
alter table public.client_report_deliveries add foreign key (updated_by) references public.people(id);
create index on public.client_report_deliveries (report_id);
create index on public.client_report_deliveries (brand_id);
create index on public.client_report_deliveries (contact_id);

create table public.whatsapp_stops (
  id uuid default gen_random_uuid() primary key,
  number_key text not null unique,
  stopped_at timestamptz,
  started_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.whatsapp_stops enable row level security;
comment on table public.whatsapp_stops is 'Phone numbers whose owner said STOP on WhatsApp. It belongs to the number, on every brand, also when a contact with it is added later.';
comment on column public.whatsapp_stops.id is 'Primary key [filled by: sys]';
comment on column public.whatsapp_stops.number_key is 'SHA-256 of the number as WhatsApp writes it; the number itself is not kept here [filled by: sys]';
comment on column public.whatsapp_stops.stopped_at is 'Their last STOP [filled by: sys]';
comment on column public.whatsapp_stops.started_at is 'Their last START; later than the STOP, it takes it back [filled by: sys]';
comment on column public.whatsapp_stops.created_at is 'Created [filled by: sys]';
comment on column public.whatsapp_stops.created_by is 'Creator [filled by: sys]';
comment on column public.whatsapp_stops.updated_at is 'Last change [filled by: sys]';
comment on column public.whatsapp_stops.updated_by is 'Last changed by [filled by: sys]';
alter table public.whatsapp_stops add foreign key (created_by) references public.people(id);
alter table public.whatsapp_stops add foreign key (updated_by) references public.people(id);

alter table public.client_reports
  add constraint client_reports_status_known check (status in ('waiting', 'draft', 'approved', 'sending', 'sent', 'not_sent')),
  add constraint client_reports_period check (period_end >= period_start),
  add constraint client_reports_summary_length check (char_length(summary) <= 10000);
alter table public.client_report_deliveries
  add constraint client_report_deliveries_channel check (channel in ('email', 'whatsapp'));

create policy client_report_deliveries_select on public.client_report_deliveries for select to authenticated
  using (brand_id in (select private.visible_brands()));
create policy client_report_deliveries_insert on public.client_report_deliveries for insert to authenticated with check (false);
create policy client_report_deliveries_update on public.client_report_deliveries for update to authenticated using (false) with check (false);
revoke insert, update on public.client_report_deliveries from authenticated, anon;
create policy whatsapp_stops_select on public.whatsapp_stops for select to authenticated using (false);
create policy whatsapp_stops_insert on public.whatsapp_stops for insert to authenticated with check (false);
create policy whatsapp_stops_update on public.whatsapp_stops for update to authenticated using (false) with check (false);
revoke insert, update on public.whatsapp_stops from authenticated, anon;

create or replace function audit.ignored_columns() returns table (table_name name, column_name name)
  language sql immutable set search_path = public, pg_temp as $$
  values ('alerts'::name, 'last_seen_at'::name),
         ('thread_participants', 'last_read_at'),
         ('client_reports', 'summary'), ('client_reports', 'data'), ('client_reports', 'data_at'),
         ('client_reports', 'updated_at'), ('client_reports', 'updated_by');
$$;
comment on function audit.ignored_columns() is
  'Columns whose change alone writes no audit row: alerts.last_seen_at (P1-T13), the alert engine''s refresh; thread_participants.last_read_at (P1-T04q), a person''s read state; the text and numbers of a client report that is still a draft (P3-T09), which are recorded with the next change of its status.';
select audit.attach_all();

-- ---- B ----------------------------------------------------------------------------------------------
create function private.guard_client_reports() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated'
     and (tg_op = 'INSERT' or to_jsonb(new) - '{summary,updated_at,updated_by}'::text[]
                              is distinct from to_jsonb(old) - '{summary,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501', message = 'client_reports: people write only the summary; the rest is changed by its own functions';
  end if;
  -- Not on a daily report, and not while one waits: the client would read a text nobody approved.
  if current_user = 'authenticated' and new.summary is distinct from old.summary and (old.kind = 'daily' or old.status <> 'draft') then
    raise exception using errcode = '42501', message = 'client_reports: a summary is written only on a draft, and never on a daily report';
  end if;
  if tg_op = 'UPDATE' and old.status in ('approved', 'sending', 'sent', 'not_sent') and new.status <> 'draft'
     and (new.data, new.data_at, new.summary, new.brand_id, new.kind, new.period_start, new.period_end)
         is distinct from (old.data, old.data_at, old.summary, old.brand_id, old.kind, old.period_start, old.period_end) then
    raise exception using errcode = '22023', message = 'This report is not a draft any more, so its numbers and its text are fixed';
  end if;
  return new;
end $$;
comment on function private.guard_client_reports() is
  'P3-T09: a signed-in person writes only client_reports.summary, and only on a draft that is not a daily report; for every writer the numbers and the text are fixed once the report was approved or went out, until it is a draft again.';
create trigger guard_client_reports before insert or update on public.client_reports
  for each row execute function private.guard_client_reports();

-- ---- C ----------------------------------------------------------------------------------------------
-- A phone number as WhatsApp writes it: country code and number, digits only. People type them, so only what is
-- plainly one number is taken: an Indian mobile number with or without 0, 91 or +91, or any number with + or 00.
create function private.whatsapp_number(p_phone text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when x.n ~ '^(\+|00)[1-9][0-9]{9,14}$' then regexp_replace(x.n, '^(\+|00)', '')
    when x.n ~ '^0?[6-9][0-9]{9}$' then '91' || right(x.n, 10)
    when x.n ~ '^91[6-9][0-9]{9}$' then x.n
  end
  from (select regexp_replace(p_phone, '[[:space:] ().-]', '', 'g') as n) x;
$$;
comment on function private.whatsapp_number(text) is
  'P3-T09: a typed phone number as WhatsApp uses it (919876543210), or null when it is not plainly one number.';

create function private.address_key(p_address text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(p_address, 'UTF8')), 'hex');
$$;

-- When this number said STOP, or null: never, or it said START later. In the same second the STOP counts.
create function private.whatsapp_stopped_at(p_phone text) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.stopped_at from public.whatsapp_stops s
  where s.number_key = private.address_key(private.whatsapp_number(p_phone)) and coalesce(s.started_at <= s.stopped_at, true);
$$;
comment on function private.whatsapp_stopped_at(text) is
  'P3-T09: when the owner of this number said STOP on WhatsApp, on whatever brand; null when never, or when they said START after it.';

-- Does a consent of this date still count for this number? WhatsApp gives whole seconds.
create function private.whatsapp_consent_counts(p_phone text, p_opt_in_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_opt_in_at is not null and coalesce(date_trunc('second', p_opt_in_at) > private.whatsapp_stopped_at(p_phone), true);
$$;

create function private.guard_whatsapp_consent() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_new_number boolean := tg_op = 'UPDATE' and old.phone is not null
    and coalesce(private.whatsapp_number(new.phone), new.phone, '') <> coalesce(private.whatsapp_number(old.phone), old.phone);
begin
  if current_user <> 'authenticated' or new.whatsapp_opt_in is not true then
    return new;
  end if;
  -- Whoever has the new number was never asked.
  if v_new_number and old.whatsapp_opt_in and new.whatsapp_opt_in_at is not distinct from old.whatsapp_opt_in_at then
    raise exception using errcode = '22023', message = 'The agreement to WhatsApp messages was for the old number';
  end if;
  if tg_op = 'INSERT' or v_new_number
     or (new.whatsapp_opt_in, new.whatsapp_opt_in_at, new.phone) is distinct from (old.whatsapp_opt_in, old.whatsapp_opt_in_at, old.phone) then
    if new.whatsapp_opt_in_at > now() + interval '5 minutes' then
      raise exception using errcode = '22023', message = 'Consent cannot be dated in the future';
    elsif new.whatsapp_opt_in_at is not null and not private.whatsapp_consent_counts(new.phone, new.whatsapp_opt_in_at) then
      raise exception using errcode = '22023', message = 'This number said STOP on WhatsApp after that consent';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_whatsapp_consent() is
  'P3-T09: a consent dated in the future, or before the number''s last STOP on any brand, is refused, and a changed number needs a new one; signed-in callers.';
create trigger guard_whatsapp_consent before insert or update on public.brand_contacts
  for each row execute function private.guard_whatsapp_consent();

-- The STOP that holds for a contact, for whoever reads the contact: also when they may not see the number.
create function private.contact_stopped_at(p_id uuid) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.whatsapp_stopped_at(c.phone) from public.brand_contacts c
  where c.id = p_id and public.can_see_brand(c.brand_id)
    and not (coalesce(c.whatsapp_opt_in, false) and private.whatsapp_consent_counts(c.phone, c.whatsapp_opt_in_at));
$$;
create or replace view public.brand_contacts_public with (security_invoker = true) as
select bc.id, bc.brand_id, bc.name, bc.designation, h.email, h.phone, bc.is_primary, bc.is_decision_maker,
       bc.is_billing, bc.is_approver, bc.receives_daily_report, bc.whatsapp_opt_in, bc.whatsapp_opt_in_at,
       bc.created_at, bc.created_by, bc.updated_at, bc.updated_by, bc.archived_at, bc.archived_by,
       private.contact_stopped_at(bc.id) as whatsapp_stopped_at
from public.brand_contacts bc
left join lateral private.brand_contacts_hidden(bc.id) h on true;

-- Does this brand get reports of this kind? Never an internal brand or one that has left. A brand on pause runs
-- no ads, so it gets no daily report.
create function private.brand_gets_reports(p_brand_id uuid, p_kind public.report_kind) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.brands b where b.id = p_brand_id and b.kind = 'client'
                 and case p_kind when 'daily' then b.status in ('onboarding', 'active', 'notice') else b.status <> 'churned' end);
$$;

-- Where a report of this brand may go for this contact on this channel now, or null: the one place that decides it.
-- Asked when a report is queued and again when it is handed out for sending: a contact may be at another brand by then.
--   daily    contacts marked "gets the daily report"
--   monthly  by email only: the same contacts, the day-to-day contact and whoever signs off scope and spend.
--            TODO(user question, 2026-12-26): who gets the monthly report.
--   WhatsApp needs a tick, the date of the consent (docs/07 §8) and no STOP since.
create function private.report_address(p_contact_id uuid, p_brand_id uuid, p_kind public.report_kind, p_channel text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_channel = 'email' and c.email::text ~ '^[^@[:space:]<>,;:"()\\]+@[^@[:space:]<>,;:"()\\]+[.][^@[:space:]<>,;:"()\\]+$' then lower(c.email::text)
    when p_channel = 'whatsapp' and p_kind = 'daily' and c.whatsapp_opt_in
         and private.whatsapp_consent_counts(c.phone, c.whatsapp_opt_in_at) then private.whatsapp_number(c.phone)
  end
  from public.brand_contacts c
  where c.id = p_contact_id and c.brand_id = p_brand_id and c.archived_at is null and private.brand_gets_reports(p_brand_id, p_kind)
    and (c.receives_daily_report or (p_kind <> 'daily' and (c.is_primary or c.is_decision_maker)));
$$;
comment on function private.report_address(uuid, uuid, public.report_kind, text) is
  'P3-T09: the address or number a report of this brand goes to for this contact and channel, or null when it may not. The one place that decides it.';

-- One message per address, also when two contacts share it.
create function private.report_recipients(p_brand_id uuid, p_kind public.report_kind)
  returns table (contact_id uuid, channel text, address_key text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (ch.channel, a.address) c.id, ch.channel, private.address_key(a.address)
  from public.brand_contacts c
  cross join (values ('email'), ('whatsapp')) ch(channel)
  cross join lateral (select private.report_address(c.id, p_brand_id, p_kind, ch.channel) as address) a
  where c.brand_id = p_brand_id and a.address is not null
  order by ch.channel, a.address, c.is_primary desc nulls last, c.created_at, c.id;
$$;

-- ---- D ----------------------------------------------------------------------------------------------
create function private.report_number(p_value numeric) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select substr(private.rupees(round(p_value)::bigint * 100), 2);
$$;
create function private.report_rupees(p_paise numeric) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select private.rupees(round(p_paise / 100)::bigint * 100);
$$;
-- "12% more than in November"; null when there is nothing to compare with.
create function private.report_change(p_now numeric, p_before numeric, p_before_name text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_before_name is null or p_now is null or coalesce(p_before, 0) <= 0 then null
              when round((p_now - p_before) * 100 / p_before) = 0 then 'about the same as in ' || p_before_name
              else private.report_number(abs(p_now - p_before) * 100 / p_before) || '% '
                   || case when p_now > p_before then 'more' else 'less' end || ' than in ' || p_before_name end;
$$;
-- One line of a report. A number that is not known says so.
create function private.report_row(p_label text, p_text text, p_change text default null) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('label', p_label, 'text', coalesce(p_text, 'Not available'), 'change', p_change));
$$;
create function private.report_section(p_key text, p_title text, p_rows jsonb, p_notes text[]) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('key', p_key, 'title', p_title,
           'note', nullif(array_to_string(array_remove(p_notes, null), ' '), ''))) || jsonb_build_object('rows', coalesce(p_rows, '[]'::jsonb));
$$;

-- The brand's ad accounts as a report uses them. An archived one (P3-T04) is not read any more and counts nowhere: that
-- is how a lost account is taken out. was_read: its first nightly read, which goes 35 days back, was finished; before
-- it, "no row" does not mean "no ads". zone: where its days begin and end, as the platform says (P3-T04).
-- time_zone and archived_at are read through the row, because P3-T04's migration may not be in this database yet.
create function private.report_ad_accounts(p_brand_id uuid)
  returns table (id uuid, platform public.ad_platform, currency text, objective public.ad_objective, last_synced_at timestamptz,
                 was_read boolean, lost boolean, zone text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.platform, a.currency, a.objective, a.last_synced_at, a.last_synced_at is not null and a.history_read_at is not null,
         coalesce(a.connection_status in ('access_removed', 'disconnected'), false), to_jsonb(a) ->> 'time_zone'
  from public.ad_accounts a
  where a.brand_id = p_brand_id and to_jsonb(a) ->> 'archived_at' is null;
$$;

-- When a day of an ad account is over. A zone we do not know: 24 hours after it is over in India, which is late enough
-- for every zone.
create function private.ad_day_ends(p_day date, p_zone text) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select case when p_zone is not null then (p_day + 1)::timestamp at time zone p_zone
              else (p_day + 2)::timestamp at time zone work.time_zone() end;
$$;

-- What the ads platforms counted for a brand in a period, one row per platform. Only accounts that were read
-- before count; one that never was is named. An account is up to date when it was read after the last day ended in its
-- own time zone: ad_accounts.last_synced_at is up to when it was read, not when the sync ran (P3-T02). A day without delivery has
-- no row, so for such an account no row is a true "no ads". Money only when every account is in rupees: others
-- are not converted. Daily rows are the account's totals (no campaign); a day with campaigns and no total was not
-- written to its end.
create function private.ads_period(p_brand_id uuid, p_from date, p_to date)
  returns table (platform public.ad_platform, late boolean, read_to timestamptz, unread int, inr boolean, days bigint, starts date, all_from date,
                 reason text,
                 spend numeric, impressions numeric, clicks numeric, leads numeric, purchases numeric, revenue numeric, results numeric,
                 for_leads boolean, for_sales boolean, spend_28d numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  with ok as (
    select a.*, a.last_synced_at < private.ad_day_ends(p_to, a.zone) as behind
    from private.report_ad_accounts(p_brand_id) a where a.was_read
  ), sums as (
    select ok.platform, count(*) as days,
      case when count(m.spend) = count(*) then sum(m.spend) end as spend,
      case when count(m.impressions) = count(*) then sum(m.impressions) end as impressions,
      case when count(m.clicks) = count(*) then sum(m.clicks) end as clicks,
      case when count(m.leads) = count(*) then sum(m.leads) end as leads,
      case when count(m.purchases) = count(*) then sum(m.purchases) end as purchases,
      case when count(m.revenue) = count(*) then sum(m.revenue) end as revenue,
      case when count(m.results) = count(*) then sum(m.results) end as results
    from ok join public.ad_metrics_daily m on m.ad_account_id = ok.id and m.campaign_id is null and m.date between p_from and p_to
    group by ok.platform
  ), accounts as (
    select ok.*,
      exists (select 1 from public.ad_metrics_daily c
              where c.ad_account_id = ok.id and c.campaign_id is not null and c.date between p_from and p_to
                and not exists (select 1 from public.ad_metrics_daily t
                                where t.ad_account_id = ok.id and t.date = c.date and t.campaign_id is null)) as half_written,
      (select min(m.date) from public.ad_metrics_daily m where m.ad_account_id = ok.id and m.campaign_id is null) as first_day,
      (select sum(m.spend) from public.ad_metrics_daily m
       where m.ad_account_id = ok.id and m.campaign_id is null and m.date between p_to - 27 and p_to) as month_spend
    from ok
  )
  select o.platform,
         bool_or(o.behind or o.half_written),
         min(o.last_synced_at),
         (select count(*)::int from private.report_ad_accounts(p_brand_id) a where a.platform = o.platform and not a.was_read),
         bool_and(o.currency is not distinct from 'INR'), coalesce(max(s.days), 0), min(o.first_day), max(o.first_day),
         case when bool_or(o.behind and o.lost) then o.platform || '_lost'
              when bool_or(o.behind and o.zone is null) then 'zone_unknown'
              when bool_or(o.behind or o.half_written) then o.platform || '_late' end,
         max(s.spend), max(s.impressions), max(s.clicks), max(s.leads), max(s.purchases), max(s.revenue), max(s.results),
         coalesce(bool_or(o.objective = 'leads'), false), coalesce(bool_or(o.objective = 'sales'), false),
         sum(o.month_spend)
  from accounts o left join sums s on s.platform = o.platform
  group by o.platform;
$$;

-- A section per platform. p_before_name: the month before, for the monthly report; null in the daily one. The
-- month before is compared only when every account has numbers from its first day.
create function private.ads_sections(p_brand_id uuid, p_from date, p_to date, p_before_name text default null)
  returns table (platform public.ad_platform, reason text, read_to timestamptz, main boolean, section jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  t record;
  b record;
  v_before text;
  v_rows jsonb;
  v_notes text[];
begin
  for t in
    select a.*, row_number() over (order by a.spend_28d desc nulls last, a.platform) as place
    from private.ads_period(p_brand_id, p_from, p_to) a order by a.platform
  loop
    v_rows := '[]';
    v_notes := '{}';
    if t.late then
      v_notes := array['Not available yet.'];
    elsif t.days = 0 or (t.impressions = 0 and (t.spend = 0 or not t.inr)) then
      v_notes := array[case when p_before_name is null then 'No ads ran on this day.' else 'No ads ran in this month.' end];
    else
      select a.* into b from private.ads_period(p_brand_id, (p_from - interval '1 month')::date, p_from - 1) a
      where a.platform = t.platform and p_before_name is not null;
      v_before := case when b.all_from <= (p_from - interval '1 month')::date and not b.late then p_before_name end;
      if t.inr then
        v_rows := v_rows || private.report_row('Spend', private.report_rupees(t.spend), private.report_change(t.spend, b.spend, v_before));
      else
        v_notes := v_notes || 'Amounts are not shown, because the ad account is not in rupees.'::text;
      end if;
      v_rows := v_rows || private.report_row('Impressions', private.report_number(t.impressions), private.report_change(t.impressions, b.impressions, v_before))
                       || private.report_row('Clicks', private.report_number(t.clicks), private.report_change(t.clicks, b.clicks, v_before));
      if t.for_leads or t.leads > 0 then
        v_rows := v_rows || private.report_row('Leads', private.report_number(t.leads), private.report_change(t.leads, b.leads, v_before));
        if t.inr and t.spend > 0 and t.leads > 0 then
          v_rows := v_rows || private.report_row('Cost per lead', private.report_rupees(t.spend / t.leads),
            private.report_change(t.spend / t.leads, case when b.leads > 0 then b.spend / b.leads end, v_before));
        end if;
      end if;
      if t.for_sales or t.purchases > 0 then
        v_rows := v_rows || private.report_row('Purchases', private.report_number(t.purchases), private.report_change(t.purchases, b.purchases, v_before));
        if t.inr then
          v_rows := v_rows || private.report_row('Sales value', private.report_rupees(t.revenue), private.report_change(t.revenue, b.revenue, v_before));
          if t.spend > 0 and t.revenue is not null then
            v_rows := v_rows || private.report_row('Return on ad spend (ROAS)', round(t.revenue / t.spend, 2) || 'x',
              private.report_change(t.revenue / t.spend, case when b.spend > 0 then b.revenue / b.spend end, v_before));
          end if;
        end if;
      end if;
      if not (t.for_leads or t.for_sales or coalesce(t.leads, 0) > 0 or coalesce(t.purchases, 0) > 0) and t.results > 0 then
        v_rows := v_rows || private.report_row('Results', private.report_number(t.results), private.report_change(t.results, b.results, v_before));
      end if;
      if p_before_name is not null and t.starts > p_from then
        v_notes := v_notes || ('The numbers start on ' || to_char(t.starts, 'FMDD FMMonth') || '.');
      elsif p_before_name is not null and t.all_from > p_from then
        v_notes := v_notes || ('One of the ad accounts has numbers only from ' || to_char(t.all_from, 'FMDD FMMonth') || '.');
      end if;
    end if;
    if t.unread > 0 then
      v_notes := v_notes || case when t.unread = 1 then 'Another ad account is not connected yet, so it is not counted here.'
                                 else t.unread || ' other ad accounts are not connected yet, so they are not counted here.' end;
    end if;
    platform := t.platform;
    reason := t.reason;
    read_to := t.read_to;
    main := t.place = 1;
    section := private.report_section(t.platform::text, case t.platform when 'meta' then 'Meta Ads' else 'Google Ads' end, v_rows, v_notes);
    return next;
  end loop;
end $$;

-- The Account Manager is the only employee a client's report names, and only while they work here.
create function private.report_frame(p_brand_id uuid, p_kind public.report_kind, p_period text, p_sections jsonb, p_notes text[]) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('v', 1, 'kind', p_kind, 'brand', b.name, 'period', p_period,
           'sections', p_sections, 'notes', to_jsonb(array_remove(p_notes, null)),
           'manager', case when p.id is not null then jsonb_build_object('name', coalesce(private.visible_text(p.display_name), p.full_name), 'email', p.work_email) end)
  from public.brands b
  left join public.people p on p.id = b.account_manager_id and auth_hooks.person_has_access(p.id)
  where b.id = p_brand_id;
$$;
create function private.attribution_note(p_brand_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  -- TODO(Q-26): 7-day click, 1-day view.
  select 'Meta counts a lead or a purchase within 7 days of a click or 1 day of a view.'
  where exists (select 1 from public.ad_accounts a where a.brand_id = p_brand_id and a.platform = 'meta' and a.last_synced_at is not null);
$$;

-- {"note": null or why it has to wait, "read_to", "data"}. It waits only for the main source, the platform with the
-- most spend in the last 28 days; another platform that is late is named as not available. TODO(Q-10): yesterday's
-- spend and results per platform and the top ads.
create function private.daily_report(p_brand_id uuid, p_day date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_sections jsonb;
  v_main record;
  v_ads jsonb;
begin
  select jsonb_agg(s.section order by s.main desc, s.platform) into v_sections from private.ads_sections(p_brand_id, p_day, p_day) s;
  select s.* into v_main from private.ads_sections(p_brand_id, p_day, p_day) s where s.main;
  if v_main.platform is null or v_main.reason is not null then
    return jsonb_build_object('note', coalesce(v_main.reason, 'ads_late'), 'read_to', v_main.read_to);
  end if;
  -- The platforms' own count of the last 28 days, of accounts that are up to date and in rupees.
  select jsonb_agg(private.report_row(x.name, private.report_rupees(x.spend_28d)
           || case when round(x.results_28d) = 1 then ', 1 result' when x.results_28d > 1 then ', ' || private.report_number(x.results_28d) || ' results' else '' end)
           order by x.spend_28d desc, x.id) into v_ads
  from (select c.id, coalesce(left(private.visible_text(c.name), 80), 'Ad ' || c.external_ad_id) as name, c.spend_28d, c.results_28d
        from public.ad_creatives c join private.report_ad_accounts(p_brand_id) a on a.id = c.ad_account_id
        where a.was_read and a.currency = 'INR' and c.spend_28d > 0 and a.last_synced_at >= private.ad_day_ends(p_day, a.zone)
        order by c.spend_28d desc, c.id limit 3) x;
  if v_ads is not null then
    v_sections := v_sections || private.report_section('top_ads', 'Top ads by spend, last 28 days', v_ads, null);
  end if;
  return jsonb_build_object('note', null, 'read_to', v_main.read_to, 'data',
    private.report_frame(p_brand_id, 'daily', to_char(p_day, 'FMDay, FMDD FMMonth YYYY'), v_sections, array[private.attribution_note(p_brand_id)]));
end $$;
comment on function private.daily_report(uuid, date) is
  'P3-T09: what a brand''s daily report for this day says ("data"), or why it has to wait ("note", e.g. meta_late).';

-- A sum of a daily table for the monthly report. p_until is the last day it has numbers for: a source that was not
-- read to the end of the month is not available. Days without a number in between are named, not counted as 0.
create function private.report_sum(p_label text, p_sum numeric, p_days bigint, p_until date, p_from date, p_to date,
                                   p_before numeric, p_before_days bigint, p_before_name text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select private.report_row(p_label,
    case when p_until >= p_to and p_sum is not null then private.report_number(p_sum)
           || case when p_days < p_to - p_from + 1 then ' (numbers for ' || p_days || ' of ' || (p_to - p_from + 1) || ' days)' else '' end end,
    case when p_until >= p_to and p_days = p_to - p_from + 1 and p_before_days = p_from - (p_from - interval '1 month')::date
         then private.report_change(p_sum, p_before, p_before_name) end);
$$;

create function private.monthly_report(p_brand_id uuid, p_month date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_to date := (p_month + interval '1 month')::date - 1;
  v_prev date := (p_month - interval '1 month')::date;
  v_before text := to_char(p_month - interval '1 month', 'FMMonth');
  v_out jsonb := '[]';
  v_rows jsonb;
  r record;
begin
  -- The goals of the scope of work that was in force in the month, also when a newer version was signed since; how they were met is the Account
  -- Manager's to say (unlike numbers are never made into one score, G-11).
  select jsonb_agg(private.report_row(g.name, g.goal) order by g.name, g.goal) into v_rows
  from (select distinct sv.name, private.visible_text(i.goal_metric) as goal
        from public.sow_items i join public.sows s on s.id = i.sow_id join public.services sv on sv.id = i.service_id
        where s.brand_id = p_brand_id and s.status in ('signed', 'superseded') and i.archived_at is null
          and deliverables.period(s.id) && daterange(p_month, v_to, '[]')) g
  where g.goal is not null;
  if v_rows is not null then
    v_out := v_out || private.report_section('goals', 'Goals we agreed', v_rows, null);
  end if;

  select v_out || coalesce(jsonb_agg(s.section order by s.main desc, s.platform), '[]') into v_out
  from private.ads_sections(p_brand_id, p_month, v_to, v_before) s;

  for r in
    select a.platform, a.handle, m.*
    from public.social_accounts a
    cross join lateral (
      select (array_agg(d.followers order by d.date desc) filter (where d.followers is not null and d.date between v_to - 2 and v_to))[1] as followers,
             (array_agg(d.followers order by d.date desc) filter (where d.followers is not null and d.date between p_month - 3 and p_month - 1))[1] as followers_before,
             sum(d.reach) filter (where d.date between p_month and v_to) as reach, count(d.reach) filter (where d.date between p_month and v_to) as reach_days,
             max(d.date) filter (where d.reach is not null) as reach_until,
             sum(d.reach) filter (where d.date < p_month) as reach_before, count(d.reach) filter (where d.date < p_month) as reach_before_days,
             sum(d.engagements) filter (where d.date between p_month and v_to) as engaged, count(d.engagements) filter (where d.date between p_month and v_to) as engaged_days,
             max(d.date) filter (where d.engagements is not null) as engaged_until,
             sum(d.engagements) filter (where d.date < p_month) as engaged_before, count(d.engagements) filter (where d.date < p_month) as engaged_before_days
      from public.social_metrics_daily d where d.social_account_id = a.id and d.date >= v_prev) m
    where a.brand_id = p_brand_id
    order by a.platform, a.handle
  loop
    v_rows := null;
    if num_nonnulls(r.followers, r.reach, r.engaged) > 0 then
      v_rows := jsonb_build_array(
        private.report_row('Followers', private.report_number(r.followers),
          case when r.followers > r.followers_before then private.report_number(r.followers - r.followers_before) || ' more than at the end of ' || v_before
               when r.followers < r.followers_before then private.report_number(r.followers_before - r.followers) || ' fewer than at the end of ' || v_before
               when r.followers = r.followers_before then 'as many as at the end of ' || v_before end),
        private.report_sum('Accounts reached, added up by day', r.reach, r.reach_days, r.reach_until, p_month, v_to, r.reach_before, r.reach_before_days, v_before),
        private.report_sum('Likes, comments, shares and saves', r.engaged, r.engaged_days, r.engaged_until, p_month, v_to, r.engaged_before, r.engaged_before_days, v_before));
    end if;
    v_out := v_out || private.report_section('social', case r.platform when 'instagram' then 'Instagram' when 'facebook' then 'Facebook' when 'youtube' then 'YouTube'
        when 'linkedin' then 'LinkedIn' when 'x' then 'X' else 'WhatsApp' end || ', ' || left(r.handle, 80),
      v_rows, array[case when v_rows is null then 'Not available yet.' end]);
  end loop;

  select private.report_row('Published', private.report_number(count(*))) into v_rows
  from public.content_items c
  where c.brand_id = p_brand_id and c.published_at >= (p_month::timestamp at time zone work.time_zone())
    and c.published_at < ((v_to + 1)::timestamp at time zone work.time_zone())
  having count(*) > 0;
  if v_rows is not null then
    v_out := v_out || private.report_section('posts', 'Posts', jsonb_build_array(v_rows), null);
  end if;

  for r in
    select s.domain, m.*
    from public.seo_sites s
    cross join lateral (
      select sum(d.clicks) filter (where d.date between p_month and v_to) as clicks, count(d.clicks) filter (where d.date between p_month and v_to) as clicks_days,
             max(d.date) filter (where d.clicks is not null) as clicks_until,
             sum(d.clicks) filter (where d.date < p_month) as clicks_before, count(d.clicks) filter (where d.date < p_month) as clicks_before_days,
             sum(d.impressions) filter (where d.date between p_month and v_to) as shown, count(d.impressions) filter (where d.date between p_month and v_to) as shown_days,
             max(d.date) filter (where d.impressions is not null) as shown_until,
             sum(d.impressions) filter (where d.date < p_month) as shown_before, count(d.impressions) filter (where d.date < p_month) as shown_before_days,
             sum(d.organic_sessions) filter (where d.date between p_month and v_to) as visits, count(d.organic_sessions) filter (where d.date between p_month and v_to) as visits_days,
             max(d.date) filter (where d.organic_sessions is not null) as visits_until,
             sum(d.organic_sessions) filter (where d.date < p_month) as visits_before, count(d.organic_sessions) filter (where d.date < p_month) as visits_before_days
      from public.seo_metrics_daily d where d.site_id = s.id and d.date >= v_prev) m
    where s.brand_id = p_brand_id
    order by s.domain
  loop
    v_rows := null;
    if num_nonnulls(r.clicks, r.shown, r.visits) > 0 then
      v_rows := jsonb_build_array(
        private.report_sum('Clicks from Google search', r.clicks, r.clicks_days, r.clicks_until, p_month, v_to, r.clicks_before, r.clicks_before_days, v_before),
        private.report_sum('Times shown in Google search', r.shown, r.shown_days, r.shown_until, p_month, v_to, r.shown_before, r.shown_before_days, v_before),
        private.report_sum('Visits from search', r.visits, r.visits_days, r.visits_until, p_month, v_to, r.visits_before, r.visits_before_days, v_before));
    end if;
    v_out := v_out || private.report_section('seo', 'Google search, ' || left(r.domain, 80), v_rows, array[case when v_rows is null then 'Not available yet.' end]);
  end loop;

  -- As the brand page counts them (P2-T04): what was counted with the Team Lead's correction, and not a line whose plan was
  -- taken back before anything was done. Why a line is behind or corrected is the team's own and stays out.
  select jsonb_agg(private.report_row(i.deliverable, case when d.delivered_qty is not null or d.correction_qty is not null
           then trim_scale(d.total_qty) || case when d.planned_qty > 0 then ' of ' || trim_scale(d.planned_qty) else '' end
                || coalesce(' ' || private.visible_text(i.unit), '') end)
           order by i.deliverable, i.id) into v_rows
  from deliverables.standing(private.today(), p_month, p_brand_id) d join public.sow_items i on i.id = d.sow_item_id
  where d.month = p_month
    and (d.planned_qty is distinct from 0 or coalesce(d.delivered_qty, 0) <> 0 or d.correction_qty is not null);
  if v_rows is not null then
    v_out := v_out || private.report_section('deliverables', 'What we delivered', v_rows, null);
  end if;
  return private.report_frame(p_brand_id, 'monthly', to_char(p_month, 'FMMonth YYYY'), v_out, array[private.attribution_note(p_brand_id)]);
end $$;
comment on function private.monthly_report(uuid, date) is
  'P3-T09: the numbers of a brand''s monthly report: goals of the signed scope of work, ads, social, posts, search and deliverables, with the month before where both months are complete.';

revoke all on function private.guard_client_reports(), private.whatsapp_number(text), private.guard_whatsapp_consent(),
  private.address_key(text), private.whatsapp_stopped_at(text), private.whatsapp_consent_counts(text, timestamptz), private.contact_stopped_at(uuid),
  private.brand_gets_reports(uuid, public.report_kind), private.report_address(uuid, uuid, public.report_kind, text),
  private.report_recipients(uuid, public.report_kind), private.report_number(numeric), private.report_rupees(numeric),
  private.report_change(numeric, numeric, text), private.report_row(text, text, text), private.report_section(text, text, jsonb, text[]),
  private.report_ad_accounts(uuid), private.ad_day_ends(date, text), private.ads_period(uuid, date, date), private.ads_sections(uuid, date, date, text),
  private.report_frame(uuid, public.report_kind, text, jsonb, text[]), private.attribution_note(uuid), private.daily_report(uuid, date),
  private.report_sum(text, numeric, bigint, date, date, date, numeric, bigint, text), private.monthly_report(uuid, date)
  from public, anon, authenticated, service_role;
-- The guard and the view run as the signed-in person; schema private is not reachable through the API.
grant execute on function private.whatsapp_number(text), private.whatsapp_consent_counts(text, timestamptz), private.contact_stopped_at(uuid) to authenticated;
grant execute on function private.contact_stopped_at(uuid) to service_role;
