-- P3-T09 (2 of 4): when a client report is made, who may change it, and how it is sent once (docs/02 F15).
--
-- Daily (kind daily, service_code ads), private.client_reports_tick(), every 5 minutes:
--   waiting   opened at settings.client_daily_report_time (IST) for each brand with a contact who gets it and an ad
--             account that was ever read. It holds the day before. It waits while the main source is late.
--   sending   the numbers are fixed, and there is one client_report_deliveries row per contact and channel
--   sent      at least one contact has it;  not_sent  nobody has. The day is over at the start of the quiet hours (21:00).
-- Monthly (kind monthly, service_code all), private.monthly_reports_tick(), every morning:
--   draft     opened on the 1st to the 5th for the month before, due on the 5th. The Account Manager or Team Lead
--             writes the summary; the numbers are read again every morning until the 10th, or when asked.
--   approved  numbers and text fixed;  then sending, sent or not_sent. "Correct" makes it a draft again, and what
--             was sent before then goes out as a corrected report (revision + 1).
--
-- Once only: the unique key (brand, kind, service, period) allows one report, and (report, revision, contact,
-- channel) one message. The edge function daily-client-report takes messages with client_report_claim() and answers
-- with client_report_result(). A message whose outcome is not known (the run died, or the service did not answer) is
-- not sent again by itself: neither Gmail nor WhatsApp can tell a repeat. It is "failed, no_answer", and a person
-- decides. Everything that sends takes one lock, so two runs never hold the same message.
-- Whether a contact may get it is asked again at the moment it is handed out (private.report_address).
-- A channel with no live provider (LIVE_CALLS off) is recorded as provider_off with what would have been sent, and
-- is not sent later by itself.

-- =====================================================================================================
-- A. Shared steps (owner only)
-- =====================================================================================================
create function private.lock_client_reports() returns void
  language sql volatile set search_path = public, pg_temp as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('client_reports.send', 0));
$$;

-- Until when a daily report that waits, or a message of it, may still go out: the start of the quiet hours that day.
create function private.daily_report_closes(p_due_at timestamptz) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select greatest((work.local_date(p_due_at) + delivery.setting_time('quiet_hours', 'start', '21:00')) at time zone work.time_zone(),
                  p_due_at + interval '1 hour');
$$;

-- When a message a person sends may go out: at once, or when the company's quiet hours end.
create function private.report_send_time(p_now timestamptz) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select delivery.quiet_release(null, p_now);
$$;

-- What the report's messages make of it. Not a report that is a draft or approved: only its sent_at follows then.
create function private.settle_client_report(p_report_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports;
  v_open boolean;
  v_sent boolean;
  v_sent_at timestamptz;
  v_channel text;
  v_note text;
begin
  select * into r from public.client_reports x where x.id = p_report_id for update;
  select min(d.sent_at), string_agg(distinct d.channel, ', ') into v_sent_at, v_channel
  from public.client_report_deliveries d where d.report_id = r.id and d.state = 'sent';
  select coalesce(bool_or(d.state in ('waiting', 'sending')), false), coalesce(bool_or(d.state = 'sent'), false),
         case when bool_or(d.state = 'failed' and d.detail = 'no_answer') then 'no_answer' when bool_or(d.state = 'failed') then 'failed' when bool_or(d.state = 'provider_off') then 'sending_off'
              when bool_or(d.detail = 'too_late') then 'too_late' else 'no_contact' end
  into v_open, v_sent, v_note
  from public.client_report_deliveries d where d.report_id = r.id and d.revision = r.revision;
  update public.client_reports x
  set sent_at = v_sent_at, channel = v_channel, updated_at = now(),
      status = case when r.status not in ('sending', 'sent', 'not_sent') or v_open then r.status
                    when v_sent then 'sent' else 'not_sent' end,
      status_note = case when r.status not in ('sending', 'sent', 'not_sent') then r.status_note
                         when v_open or v_sent then null else v_note end
  where x.id = r.id
    and (x.sent_at, x.channel, x.status, x.status_note) is distinct from
        (v_sent_at, v_channel,
         case when r.status not in ('sending', 'sent', 'not_sent') or v_open then r.status when v_sent then 'sent' else 'not_sent' end,
         case when r.status not in ('sending', 'sent', 'not_sent') then r.status_note when v_open or v_sent then null else v_note end);
end $$;

-- One message per contact and channel that does not have it yet; those that were given up get another try. Not to an
-- address that this revision went to already, or is on its way to, whichever contact it was then.
-- Answers how many wait.
create function private.queue_client_report(p_report_id uuid, p_at timestamptz) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  insert into public.client_report_deliveries as d (report_id, brand_id, contact_id, channel, revision, state, next_at, address_key)
  select r.id, r.brand_id, x.contact_id, x.channel, r.revision, 'waiting', p_at, x.address_key
  from public.client_reports r cross join lateral private.report_recipients(r.brand_id, r.kind) x
  where r.id = p_report_id
    and not exists (select 1 from public.client_report_deliveries o
                    where o.report_id = r.id and o.revision = r.revision and o.channel = x.channel and o.address_key = x.address_key
                      and o.state in ('waiting', 'sending', 'sent'))
  on conflict (report_id, revision, contact_id, channel) do update
  set state = 'waiting', attempts = 0, next_at = excluded.next_at, address_key = excluded.address_key, detail = null, provider = null, message_key = null, sent_at = null, updated_at = now()
  where d.state in ('failed', 'skipped', 'provider_off');
  get diagnostics n = row_count;
  return n;
end $$;

-- Messages held by a run that did not answer in time: nobody knows whether they went out.
create function private.give_up_lost_reports(p_now timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_report uuid;
begin
  for v_report in
    with lost as (
      update public.client_report_deliveries d set state = 'failed', detail = 'no_answer', next_at = null, updated_at = now()
      where d.state = 'sending' and d.next_at <= p_now returning d.report_id)
    select distinct lost.report_id from lost order by lost.report_id
  loop
    perform private.settle_client_report(v_report);
  end loop;
end $$;

-- =====================================================================================================
-- B. The two jobs (pg_cron, owner only)
-- =====================================================================================================
-- Answers how many messages can go out now.
create function private.client_reports_tick(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date := work.local_date(p_now);
  v_due timestamptz := (v_day + delivery.setting_time('client_daily_report_time', null, '07:30')) at time zone work.time_zone();
  r public.client_reports;
  v jsonb;
begin
  perform private.lock_client_reports();
  -- Two hours, so an outage at that minute does not lose the day; not longer, so that a contact ticked in the
  -- afternoon gets the first report the next morning.
  if p_now >= v_due and p_now < v_due + interval '2 hours' then
    insert into public.client_reports (brand_id, kind, service_code, period_start, period_end, due_at, status)
    select b.id, 'daily', 'ads', v_day - 1, v_day - 1, v_due, 'waiting'
    from public.brands b
    where private.brand_gets_reports(b.id, 'daily')
      and exists (select 1 from private.report_recipients(b.id, 'daily'))
      and exists (select 1 from private.report_ad_accounts(b.id) a where a.was_read)
    order by b.id
    on conflict (brand_id, kind, service_code, period_start) do nothing;
  end if;

  for r in select * from public.client_reports x where x.kind = 'daily' and x.status = 'waiting' order by x.due_at, x.id for update loop
    if not exists (select 1 from private.report_recipients(r.brand_id, 'daily')) then
      update public.client_reports x set status = 'not_sent', status_note = 'no_contact', updated_at = now() where x.id = r.id;
    elsif p_now >= private.daily_report_closes(r.due_at) then
      update public.client_reports x set status = 'not_sent', status_note = coalesce(r.status_note, 'too_late'), updated_at = now() where x.id = r.id;
    else
      -- One brand's fault never holds up the others.
      begin
        v := private.daily_report(r.brand_id, r.period_start);
      exception when others then
        raise warning 'client_reports_tick: a daily report could not be made (%)', sqlstate;
        v := '{"note": "build_failed"}';
      end;
      if v ->> 'note' is not null then
        update public.client_reports x set status_note = v ->> 'note', updated_at = now()
        where x.id = r.id and x.status_note is distinct from v ->> 'note';
      else
        update public.client_reports x
        set status = 'sending', status_note = null, data = v -> 'data', data_at = p_now, updated_at = now() where x.id = r.id;
        perform private.queue_client_report(r.id, p_now);
      end if;
    end if;
  end loop;

  perform private.give_up_lost_reports(p_now);
  for r in
    select * from public.client_reports x where x.kind = 'daily' and x.status = 'sending' and p_now >= private.daily_report_closes(x.due_at)
    order by x.id for update
  loop
    update public.client_report_deliveries d set state = 'skipped', detail = 'too_late', next_at = null, updated_at = now()
    where d.report_id = r.id and d.state = 'waiting';
    perform private.settle_client_report(r.id);
  end loop;

  return (select count(*)::int from public.client_report_deliveries d
          where d.state = 'waiting' and d.next_at <= p_now);
end $$;
comment on function private.client_reports_tick(timestamptz) is
  'P3-T09: opens the day''s client reports, fixes the numbers of those whose main source is up to date, and gives up what is too late. Safe to repeat. Returns the messages that can go out now. Owner only (pg_cron).';

create function private.monthly_reports_tick(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day date := work.local_date(p_now);
  v_this date := date_trunc('month', v_day)::date;
  v_month date := (v_this - interval '1 month')::date;
  r public.client_reports;
  v jsonb;
  n int := 0;
begin
  if extract(day from v_day) <= 5 then
    -- "Sent by the 5th" (docs/02 F15): due at the end of that working day's hours.
    insert into public.client_reports (brand_id, kind, service_code, period_start, period_end, due_at, status)
    select b.id, 'monthly', 'all', v_month, v_this - 1,
           (v_this + 4 + delivery.setting_time('working_hours', 'end', '18:30')) at time zone work.time_zone(), 'draft'
    from public.brands b
    where b.kind = 'client' and b.status in ('active', 'paused', 'notice')
      and coalesce(b.client_since, work.local_date(b.created_at)) < v_this
    order by b.id
    on conflict (brand_id, kind, service_code, period_start) do nothing;
    get diagnostics n = row_count;
  end if;
  if extract(day from v_day) <= 10 then
    for r in
      select * from public.client_reports x
      where x.kind = 'monthly' and x.status = 'draft' and x.revision = 1 and x.period_start = v_month order by x.id for update
    loop
      begin
        v := private.monthly_report(r.brand_id, r.period_start);
      exception when others then
        raise warning 'monthly_reports_tick: a monthly report could not be made (%)', sqlstate;
        continue;
      end;
      if v is distinct from r.data then
        update public.client_reports x set data = v, data_at = p_now, updated_at = now() where x.id = r.id;
      end if;
    end loop;
  end if;
  return n;
end $$;
comment on function private.monthly_reports_tick(timestamptz) is
  'P3-T09: opens a draft of last month''s report for each client brand on the 1st to the 5th, and reads the numbers of drafts again until the 10th. Safe to repeat. Returns the reports opened. Owner only (pg_cron).';

-- =====================================================================================================
-- C. What people do (docs/04 §3)
-- =====================================================================================================
-- Writes the summary (spec: am, tl): who writes insight on the brand, and the Founder and the Business Head (user
-- decision 2026-12-25). Approves, sends and corrects: not the Team Lead; docs/09 §4 gives /reports to the Account
-- Manager and the Digital Marketing Head.
create function public.can_write_client_report(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_brand_id is not null and (public.is_top() or public.can_edit_insight(p_brand_id)), false);
$$;
comment on function public.can_write_client_report(uuid) is
  'P3-T09: writes the summary of the brand''s monthly report: its Account Manager, the Digital Marketing Head or a Team Lead who reads the brand, the Business Head and the Founder.';
create function public.can_send_client_report(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_brand_id is not null
                  and (public.is_top() or public.manages_brand(p_brand_id)
                       or (public.my_role() = 'digital_marketing_head' and public.can_see_brand(p_brand_id))), false);
$$;
comment on function public.can_send_client_report(uuid) is
  'P3-T09: approves, sends and corrects the brand''s reports: its Account Manager, the Digital Marketing Head who reads the brand, the Business Head and the Founder.';

-- Locks the report for a change by the caller, or refuses. A report they may not read is refused in the same words.
create function private.client_report_for(p_report_id uuid, p_send boolean) returns public.client_reports
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports;
begin
  select * into r from public.client_reports x where x.id = p_report_id for update;
  if r.id is null or not (case when p_send then public.can_send_client_report(r.brand_id) else public.can_write_client_report(r.brand_id) end) then
    raise exception using errcode = '42501', message = 'You cannot change this report';
  end if;
  return r;
end $$;

-- The text is compared with the one the person's page last had, so an old page never writes over newer text. Answers
-- {"saved": true}, or {"saved": false, "summary": the text there is now}.
create function public.save_client_report_summary(p_report_id uuid, p_summary text, p_was text) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports := private.client_report_for(p_report_id, false);
begin
  if r.kind = 'daily' then
    raise exception using errcode = '22023', message = 'A daily report has no summary';
  elsif r.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This report is not a draft any more';
  elsif char_length(p_summary) > 10000 then
    raise exception using errcode = '22023', message = 'Keep the summary to 10,000 characters';
  end if;
  if coalesce(r.summary, '') = coalesce(p_summary, '') then
    return jsonb_build_object('saved', true);
  elsif coalesce(r.summary, '') <> coalesce(p_was, '') then
    return jsonb_build_object('saved', false, 'summary', coalesce(r.summary, ''));
  end if;
  update public.client_reports x set summary = nullif(p_summary, '') where x.id = r.id;
  return jsonb_build_object('saved', true);
end $$;
comment on function public.save_client_report_summary(uuid, text, text) is
  'P3-T09: saves the summary of a draft (can_write_client_report). Refused, with the text there is now, when it is no longer p_was.';

create function public.refresh_client_report(p_report_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports := private.client_report_for(p_report_id, false);
begin
  if r.kind <> 'monthly' or r.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This report is not a draft any more';
  end if;
  update public.client_reports x set data = private.monthly_report(r.brand_id, r.period_start), data_at = now() where x.id = r.id;
end $$;
comment on function public.refresh_client_report(uuid) is 'P3-T09: puts the numbers of a monthly draft together again (can_write_client_report).';

-- Approves what the person was shown: these numbers (data_at) and this text.
create function public.approve_client_report(p_report_id uuid, p_seen timestamptz, p_summary text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports := private.client_report_for(p_report_id, true);
begin
  if r.kind <> 'monthly' or r.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This report is not a draft any more';
  elsif r.data is null then
    raise exception using errcode = '22023', message = 'The numbers are not there yet';
  elsif r.data_at is distinct from p_seen or coalesce(r.summary, '') <> coalesce(p_summary, '') then
    raise exception using errcode = '22023', message = 'The report was changed after this page was opened';
  elsif private.visible_text(r.summary) is null then
    raise exception using errcode = '22023', message = 'Write the summary first';
  end if;
  update public.client_reports x
  set status = 'approved', status_note = null, approved_by = public.current_person_id(), approved_at = now() where x.id = r.id;
end $$;
comment on function public.approve_client_report(uuid, timestamptz, text) is
  'P3-T09: approves a monthly draft (can_send_client_report) with the numbers and the text the person was shown, and fixes both.';

-- Sends an approved report, or tries again for the contacts who do not have it. Answers how many messages wait.
create function public.send_client_report(p_report_id uuid) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports;
  n int;
begin
  perform private.lock_client_reports();
  r := private.client_report_for(p_report_id, true);
  if r.kind = 'monthly' and r.status = 'draft' then
    raise exception using errcode = '22023', message = 'Approve the report first';
  elsif r.status in ('waiting', 'sending') then
    raise exception using errcode = '22023', message = 'This report is already on its way';
  elsif r.data is null then
    raise exception using errcode = '22023', message = 'The numbers are not there yet';
  elsif r.kind = 'daily' and now() >= private.daily_report_closes(r.due_at) then
    raise exception using errcode = '22023', message = 'A daily report is sent only on its own day';
  end if;
  n := private.queue_client_report(r.id, case when r.kind = 'daily' then now() else private.report_send_time(now()) end);
  if n = 0 then
    raise exception using errcode = '22023', message = case when r.status = 'sent' then 'Everyone who gets this report has it' else 'There is nobody to send this to' end;
  end if;
  update public.client_reports x set status = 'sending', status_note = null where x.id = r.id;
  return n;
end $$;
comment on function public.send_client_report(uuid) is
  'P3-T09: sends an approved report, or one that was not sent to everyone, to the contacts who do not have it yet (can_send_client_report). In the quiet hours a monthly report waits for the morning.';

create function public.reopen_client_report(p_report_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.client_reports;
begin
  perform private.lock_client_reports();
  r := private.client_report_for(p_report_id, true);
  if r.kind <> 'monthly' then
    raise exception using errcode = '22023', message = 'A daily report is not corrected; the next one follows tomorrow';
  elsif r.status not in ('approved', 'sent', 'not_sent') then
    raise exception using errcode = '22023', message = case when r.status = 'draft' then 'This report is a draft already' else 'This report is on its way. Wait until it was sent' end;
  end if;
  update public.client_reports x
  set status = 'draft', status_note = null, approved_by = null, approved_at = null,
      -- Also when nobody knows whether it arrived: the client may have it.
      revision = r.revision + case when r.status <> 'approved'
        and (r.sent_at is not null or exists (select 1 from public.client_report_deliveries d
                                              where d.report_id = r.id and d.revision = r.revision and d.detail = 'no_answer')) then 1 else 0 end
  where x.id = r.id;
end $$;
comment on function public.reopen_client_report(uuid) is
  'P3-T09: makes a monthly report a draft again, to correct it (can_send_client_report). One that reached a client, or may have, goes out next time as a corrected report.';

-- Who it goes to, or would, for the people who can open the brand: names and channels, never an address.
create function public.client_report_recipients(p_brand_id uuid, p_kind public.report_kind)
  returns table (contact_id uuid, name text, channel text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select x.contact_id, c.name, x.channel
  from private.report_recipients(p_brand_id, p_kind) x join public.brand_contacts c on c.id = x.contact_id
  where public.can_see_brand(p_brand_id)
  order by c.name, x.contact_id, x.channel;
$$;
comment on function public.client_report_recipients(uuid, public.report_kind) is
  'P3-T09: the contacts a report of this kind goes to now, with the channel; no address. For whoever can open the brand.';

-- =====================================================================================================
-- D. Sending (edge function daily-client-report, service_role only)
-- =====================================================================================================
create function private.claim_client_reports(p_channels text[], p_limit int, p_now timestamptz)
  returns table (delivery_id uuid, attempt int, channel text, address text, contact_name text, kind text, revision int, data jsonb, summary text)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_due uuid[];
  v_report uuid;
begin
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'client_report_claim: a limit of 1 to 100 is needed';
  end if;
  perform private.lock_client_reports();
  perform private.give_up_lost_reports(p_now);
  select coalesce(array_agg(x.id), '{}') into v_due
  from (select d.id from public.client_report_deliveries d join public.client_reports r on r.id = d.report_id
        where d.state = 'waiting' and d.next_at <= p_now and r.status = 'sending' and d.revision = r.revision
          and (r.kind <> 'daily' or p_now < private.daily_report_closes(r.due_at))
        order by d.next_at, d.id limit p_limit) x;
  -- Archived, taken off the list, moved to another brand, a STOP, no address any more, or a brand that left since the
  -- report was queued.
  update public.client_report_deliveries d set state = 'skipped', detail = 'no_longer_receives', next_at = null, updated_at = now()
  from public.client_reports r
  where d.id = any (v_due) and r.id = d.report_id and private.report_address(d.contact_id, d.brand_id, r.kind, d.channel) is null;
  -- The address was corrected meanwhile: to one that has it already, it does not go again.
  update public.client_report_deliveries d set address_key = private.address_key(private.report_address(d.contact_id, d.brand_id, r.kind, d.channel)), updated_at = now()
  from public.client_reports r
  where d.id = any (v_due) and d.state = 'waiting' and r.id = d.report_id
    and d.address_key is distinct from private.address_key(private.report_address(d.contact_id, d.brand_id, r.kind, d.channel));
  update public.client_report_deliveries d set state = 'skipped', detail = 'same_address', next_at = null, updated_at = now()
  where d.id = any (v_due) and d.state = 'waiting'
    and exists (select 1 from public.client_report_deliveries o
                where o.report_id = d.report_id and o.revision = d.revision and o.channel = d.channel and o.address_key = d.address_key
                  and (o.state in ('sending', 'sent') or (o.state = 'waiting' and o.id < d.id)));
  update public.client_report_deliveries d set state = 'provider_off', detail = 'not_live', next_at = null, updated_at = now()
  where d.id = any (v_due) and d.state = 'waiting' and d.channel <> all (coalesce(p_channels, '{}'));
  update public.client_report_deliveries d set state = 'sending', attempts = d.attempts + 1, next_at = p_now + delivery.lease(), updated_at = now()
  where d.id = any (v_due) and d.state = 'waiting';
  for v_report in select distinct d.report_id from public.client_report_deliveries d where d.id = any (v_due) order by d.report_id loop
    perform private.settle_client_report(v_report);
  end loop;
  return query
    select d.id, d.attempts, d.channel, private.report_address(d.contact_id, d.brand_id, r.kind, d.channel), c.name, r.kind::text, r.revision, r.data,
           case when r.kind <> 'daily' then r.summary end
    from public.client_report_deliveries d join public.client_reports r on r.id = d.report_id join public.brand_contacts c on c.id = d.contact_id
    where d.id = any (v_due) and d.state = 'sending'
    order by d.id;
end $$;

create function public.client_report_claim(p_channels text[], p_limit int default 20)
  returns table (delivery_id uuid, attempt int, channel text, address text, contact_name text, kind text, revision int, data jsonb, summary text)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from private.claim_client_reports(p_channels, p_limit, now());
$$;
comment on function public.client_report_claim(text[], int) is
  'P3-T09: hands out messages of client reports for sending, each once, on the channels with a live provider; the due ones on the others become provider_off. service_role only.';

-- p_results: [{delivery_id, attempt, ok, retry, detail, provider, message_id}]. Each applies only to the claim it
-- answers. "ok" counts only from a live provider (a mock is provider_off, as in delivery.report).
create function private.record_client_reports(p_results jsonb, p_now timestamptz) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  x record;
  v_live boolean;
  v_report uuid;
  n int := 0;
begin
  if p_results is null or jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 100 then
    raise exception using errcode = '22023', message = 'client_report_result: an array of at most 100 results is needed';
  end if;
  perform private.lock_client_reports();
  for x in
    select r.* from jsonb_to_recordset(p_results) as r (delivery_id uuid, attempt int, ok boolean, retry boolean, detail text, provider text, message_id text)
    order by r.delivery_id
  loop
    v_report := null;
    select case when d.channel = 'email' then x.provider in ('gmail', 'resend') else x.provider = 'whatsapp_cloud' end into v_live
    from public.client_report_deliveries d where d.id = x.delivery_id;
    update public.client_report_deliveries d
    set state = case when x.ok and v_live then 'sent' when x.ok then 'provider_off'
                     when x.retry and d.attempts < delivery.max_attempts() then 'waiting' else 'failed' end::public.delivery_state,
        next_at = case when not x.ok and x.retry and d.attempts < delivery.max_attempts() then p_now + delivery.backoff(d.attempts) end,
        detail = case when x.ok and v_live then null when x.ok then 'not_live'
                      when x.detail ~ '^[a-z][a-z0-9_.]{1,59}$' then x.detail else 'unspecified_error' end,
        provider = case when x.ok and v_live then x.provider end,
        sent_at = case when x.ok and v_live then p_now end,
        message_key = case when x.ok and v_live and x.message_id <> '' then encode(sha256(convert_to(x.message_id, 'UTF8')), 'hex') end,
        updated_at = now()
    where d.id = x.delivery_id and d.state = 'sending' and d.attempts = x.attempt
    returning d.report_id into v_report;
    if v_report is not null then
      n := n + 1;
      perform private.settle_client_report(v_report);
    end if;
  end loop;
  return n;
end $$;

create function public.client_report_result(p_results jsonb) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select private.record_client_reports(p_results, now());
$$;
comment on function public.client_report_result(jsonb) is
  'P3-T09: what became of messages handed out by client_report_claim. A retry waits as other sends do (1, 4, 16 minutes, 4 tries). service_role only.';

-- =====================================================================================================
-- E. What WhatsApp tells us (edge function whatsapp-webhook, service_role only)
-- =====================================================================================================
-- p_updates: [{id, status, at (unix seconds), code}]. Ids that are not ours do nothing. Repeats and late arrivals do no
-- harm: a time is written once, and a message that arrived does not become failed.
create function public.whatsapp_delivery_updates(p_updates jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  x record;
  v_report uuid;
  n int := 0;
begin
  if p_updates is null or jsonb_typeof(p_updates) <> 'array' or jsonb_array_length(p_updates) > 1000 then
    raise exception using errcode = '22023', message = 'whatsapp_delivery_updates: an array of at most 1000 is needed';
  end if;
  perform private.lock_client_reports();
  for x in
    select encode(sha256(convert_to(u ->> 'id', 'UTF8')), 'hex') as key, u ->> 'status' as status,
           least(to_timestamp((u ->> 'at')::double precision), now()) as at, u ->> 'code' as code
    from jsonb_array_elements(p_updates) u
    where u ->> 'id' is not null and u ->> 'status' in ('delivered', 'read', 'failed') and u ->> 'at' ~ '^[0-9]{1,11}$'
  loop
    v_report := null;
    update public.client_report_deliveries d
    set delivered_at = case when x.status <> 'failed' then coalesce(d.delivered_at, x.at) else d.delivered_at end,
        read_at = case when x.status = 'read' then coalesce(d.read_at, x.at) else d.read_at end,
        state = case when x.status = 'failed' then 'failed'::public.delivery_state else d.state end,
        detail = case when x.status = 'failed' then case when x.code ~ '^[0-9]{1,6}$' then 'graph.' || x.code else 'undeliverable' end else d.detail end,
        updated_at = now()
    where d.message_key = x.key and d.channel = 'whatsapp' and d.state = 'sent'
      and case x.status when 'delivered' then d.delivered_at is null when 'read' then d.read_at is null else d.delivered_at is null end
    returning d.report_id into v_report;
    if v_report is not null then
      n := n + 1;
      perform private.settle_client_report(v_report);
    end if;
  end loop;
  return n;
end $$;
comment on function public.whatsapp_delivery_updates(jsonb) is
  'P3-T09: WhatsApp''s delivered, read and failed for messages of client reports. Unknown ids do nothing. service_role only.';

-- p_stops, p_starts: [{number (digits), at (unix seconds)}]. Both belong to the number. A number no contact has, or ever
-- had, is not ours and is ignored. Repeats and late arrivals do no harm: the later of the two words counts.
--   STOP   WhatsApp is off for every contact with that number, on every brand, also for one that is typed in later.
--   START  takes it back. Contacts that the STOP had switched off are on again, with this as their consent; one that a
--          person switched off, or that never agreed, is not.
create function private.whatsapp_word(p_words jsonb, p_word text) returns table (number text, at timestamptz)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if p_words is null or jsonb_typeof(p_words) <> 'array' or jsonb_array_length(p_words) > 1000 then
    raise exception using errcode = '22023', message = 'whatsapp: an array of at most 1000 is needed';
  end if;
  perform private.lock_client_reports();
  return query
    with w as (
      select u ->> 'number' as n, max(least(to_timestamp((u ->> 'at')::double precision), now())) as t
      from jsonb_array_elements(p_words) u
      where u ->> 'number' ~ '^[1-9][0-9]{7,14}$' and u ->> 'at' ~ '^[0-9]{1,11}$' group by 1
    ), ours as (
      select w.n, w.t from w
      where exists (select 1 from public.brand_contacts c where private.whatsapp_number(c.phone) = w.n)
         or exists (select 1 from public.whatsapp_stops s where s.number_key = private.address_key(w.n))
    ), kept as (
      insert into public.whatsapp_stops as s (number_key, stopped_at, started_at)
      select private.address_key(o.n), case when p_word = 'stop' then o.t end, case when p_word = 'start' then o.t end from ours o
      on conflict (number_key) do update
      set stopped_at = greatest(s.stopped_at, excluded.stopped_at), started_at = greatest(s.started_at, excluded.started_at), updated_at = now()
      returning s.number_key
    )
    select o.n, o.t from ours o join kept k on k.number_key = private.address_key(o.n);
end $$;

create function public.whatsapp_stop(p_stops jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int := (select count(*) from private.whatsapp_word(p_stops, 'stop'));
begin
  update public.brand_contacts c set whatsapp_opt_in = false, updated_at = now()
  where c.whatsapp_opt_in and private.whatsapp_number(c.phone) in (select u ->> 'number' from jsonb_array_elements(p_stops) u)
    and private.whatsapp_stopped_at(c.phone) is not null and not private.whatsapp_consent_counts(c.phone, c.whatsapp_opt_in_at);
  return n;
end $$;
comment on function public.whatsapp_stop(jsonb) is
  'P3-T09: a STOP belongs to the number: nothing goes there on WhatsApp, on any brand, until a START or a newer consent. Returns the numbers that were ours. service_role only.';

create function public.whatsapp_start(p_starts jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
begin
  with w as materialized (select * from private.whatsapp_word(p_starts, 'start'))
  select count(*) into n from w;
  -- The STOP left the date of the old consent; a person who unticks the box empties it.
  update public.brand_contacts c set whatsapp_opt_in = true, whatsapp_opt_in_at = s.started_at, updated_at = now()
  from public.whatsapp_stops s
  where private.whatsapp_number(c.phone) in (select u ->> 'number' from jsonb_array_elements(p_starts) u)
    and s.number_key = private.address_key(private.whatsapp_number(c.phone)) and s.started_at > s.stopped_at
    and not coalesce(c.whatsapp_opt_in, false) and c.whatsapp_opt_in_at < s.started_at and c.archived_at is null;
  return n;
end $$;
comment on function public.whatsapp_start(jsonb) is
  'P3-T09: a START takes the number''s STOP back, and switches the contacts on again that the STOP had switched off. Returns the numbers that were ours. service_role only.';

-- ---- who may call what --------------------------------------------------------------------------------
revoke all on function private.lock_client_reports(), private.daily_report_closes(timestamptz), private.report_send_time(timestamptz),
  private.settle_client_report(uuid), private.queue_client_report(uuid, timestamptz), private.give_up_lost_reports(timestamptz),
  private.client_reports_tick(timestamptz), private.monthly_reports_tick(timestamptz), private.client_report_for(uuid, boolean),
  private.claim_client_reports(text[], int, timestamptz), private.record_client_reports(jsonb, timestamptz),
  private.whatsapp_word(jsonb, text)
  from public, anon, authenticated, service_role;
revoke all on function public.can_write_client_report(uuid), public.can_send_client_report(uuid),
  public.save_client_report_summary(uuid, text, text), public.refresh_client_report(uuid),
  public.approve_client_report(uuid, timestamptz, text), public.send_client_report(uuid), public.reopen_client_report(uuid),
  public.client_report_recipients(uuid, public.report_kind)
  from public, anon, service_role;
grant execute on function public.can_write_client_report(uuid), public.can_send_client_report(uuid),
  public.save_client_report_summary(uuid, text, text), public.refresh_client_report(uuid),
  public.approve_client_report(uuid, timestamptz, text), public.send_client_report(uuid), public.reopen_client_report(uuid),
  public.client_report_recipients(uuid, public.report_kind)
  to authenticated;
revoke all on function public.client_report_claim(text[], int), public.client_report_result(jsonb),
  public.whatsapp_delivery_updates(jsonb), public.whatsapp_stop(jsonb), public.whatsapp_start(jsonb)
  from public, anon, authenticated;
grant execute on function public.client_report_claim(text[], int), public.client_report_result(jsonb),
  public.whatsapp_delivery_updates(jsonb), public.whatsapp_stop(jsonb), public.whatsapp_start(jsonb)
  to service_role;
