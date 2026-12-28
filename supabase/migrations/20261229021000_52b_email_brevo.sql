-- P5-BREVO (2 of 2): email through Brevo (docs/08 Email).
--
--   A  Brevo is a live provider; a failure without a known one is logged under it (it was resend, TODO(Q-03)).
--   B  The daily limit of the provider's plan. The functions say what it is (EMAIL_DAILY_LIMIT; Brevo's free plan has 300
--      in 24 hours, and drops what is far above it without a word). The database counts what went out in the last 24 hours
--      and holds what is over it: notifications and digests stop at 80%, client reports at 90%, critical items at 100%.
--      A held email is looked at again every 15 minutes and costs no try. A notification still waiting after 48 hours is
--      not sent any more, but listed in the next digest, like what a send cap held back.
--   C  An email that came back (edge function email-webhook): not delivered after all.
--   D  Somebody is told: integration_stale to the Portal Admin when email is refused, held, or does not reach a colleague;
--      client_report_not_sent to the Account Manager when a contact's address does not take the report.
--
-- Shared functions are changed in place. Raises when a line is not found.
create function pg_temp.swap_brevo(p_def text, p_old text, p_new text, p_times int default 1) returns text language plpgsql as $$
begin
  if length(p_def) - length(replace(p_def, p_old, '')) <> p_times * length(p_old) then
    raise exception 'P5-BREVO: "%" was not found % time(s)', p_old, p_times;
  end if;
  return replace(p_def, p_old, p_new);
end $$;
create function pg_temp.def_brevo(p_fn regprocedure) returns text language sql as $$ select replace(pg_get_functiondef(p_fn), chr(13), '') $$;

-- =====================================================================================================
-- A. Brevo sends for real
-- =====================================================================================================
create function delivery.email_providers() returns text[]
  language sql immutable set search_path = public, pg_temp as $$ select array['brevo', 'gmail', 'resend'] $$;
comment on function delivery.email_providers() is 'P5-BREVO: the email services whose "sent" counts (supabase/functions/_shared/email.ts); a mock is none of them.';

do $$
declare
  v text := pg_temp.def_brevo('delivery.log_failure(text,text,uuid,text,timestamptz,text)'::regprocedure);
begin
  execute pg_temp.swap_brevo(v, 'case when p_provider in (''gmail'', ''resend'') then p_provider else ''resend'' end',
                                'case when p_provider = any (delivery.email_providers()) then p_provider else ''brevo'' end');
  v := pg_temp.def_brevo('delivery.note_provider_off(text,text,integer,integer,timestamptz)'::regprocedure);
  execute pg_temp.swap_brevo(v, 'else ''resend'' end)::public.provider;   -- TODO(Q-03): email', 'else ''brevo'' end)::public.provider;');
end $$;

-- =====================================================================================================
-- B. The daily limit
-- =====================================================================================================
-- When a held email is looked at again.
create function delivery.limit_wait() returns interval
  language sql immutable set search_path = public, pg_temp as $$ select interval '15 minutes' $$;

-- Of p_limit emails in 24 hours, how many may be gone when one of this rank still goes out.
create function delivery.email_share(p_limit int, p_rank text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select greatest(floor(p_limit * case p_rank when 'critical' then 1.0 when 'report' then 0.9 else 0.8 end)::int, 1);
$$;
comment on function delivery.email_share(int, text) is
  'P5-BREVO: the part of the plan''s daily limit an email may use: critical items all of it, client reports 90%, everything else 80%.';

-- Rolling, because Brevo does not say at what hour its day begins: never more than the limit in any 24 hours.
create index notifications_email_sent_idx on public.notifications (email_sent_at) where email_sent_at is not null;
create function delivery.email_used(p_now timestamptz) returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select ((select count(*) from public.notifications m where m.email_sent_at > p_now - interval '24 hours' and m.email_sent_at <= p_now)
        + (select count(*) from public.notifications m
           where m.email_state = 'sending' and m.email_sent_at is null and m.created_at > p_now - interval '7 days' and m.created_at <= p_now)
        + (select count(*) from public.client_report_deliveries d
           where d.channel = 'email' and (d.state = 'sending' or d.sent_at > p_now - interval '24 hours' and d.sent_at <= p_now))
        -- One that came back used the plan's room all the same, and lost its email_sent_at: its line of record_email_failures.
        + (select count(*) from public.sync_runs s
           where s.started_at > p_now - interval '24 hours' and s.started_at <= p_now and s.finished_at > s.started_at and s.status = 'failed'
             and s.error ~ '^email notification [0-9a-f-]{36}: (bounced|bad_address|blocked|not_taken)$'))::int;
$$;
comment on function delivery.email_used(timestamptz) is
  'P5-BREVO: emails that went out in the last 24 hours, or are going out now: notifications, digests and client reports, those that came back too.';

-- One claim at a time counts and takes from the limit.
create function delivery.lock_email_room() returns void
  language sql volatile set search_path = public, pg_temp as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('delivery.email_room', 0));
$$;

-- One sync_runs row per job and hour while emails wait for room; the alert reads finished_at. p_limit null: the provider
-- itself said that its limit is used up.
create function delivery.note_email_limit(p_job text, p_held int, p_limit int, p_now timestamptz) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if coalesce(p_held, 0) <= 0 then
    return;
  end if;
  update public.sync_runs s set finished_at = p_now, rows_in = greatest(s.rows_in, p_held)
  where s.id = (select x.id from public.sync_runs x
                where x.job = p_job and x.status = 'failed' and x.error like 'daily\_limit:%'
                  and x.started_at > p_now - interval '1 hour' and x.started_at <= p_now
                order by x.started_at desc limit 1);
  if found then
    return;
  end if;
  insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
  values ('brevo', p_job, p_now, p_now, 'failed', p_held, 0,
          'daily_limit: ' || coalesce('the plan allows ' || p_limit || ' emails in 24 hours (EMAIL_DAILY_LIMIT)', 'the email service says that no email is left')
          || '. Emails wait until there is room, critical ones go first. rows_in: at least so many waited.');
end $$;

revoke all on function delivery.email_providers(), delivery.limit_wait(), delivery.email_share(int, text), delivery.email_used(timestamptz),
  delivery.lock_email_room(), delivery.note_email_limit(text, int, int, timestamptz) from public, anon, authenticated, service_role;

-- The three claims get the limit as their last argument. Without it nothing is held.
do $$
declare
  v text;
begin
  -- ---- notifications ----
  v := pg_temp.def_brevo('delivery.claim(timestamptz,integer,text[])'::regprocedure);
  v := pg_temp.swap_brevo(v, E'''whatsapp''::text])\n RETURNS TABLE(', E'''whatsapp''::text], p_email_daily integer DEFAULT NULL::integer)\n RETURNS TABLE(');
  v := pg_temp.swap_brevo(v, E'waiting for a provider\nbegin\n', E'waiting for a provider\n  v_used int;    -- emails of the last 24 hours, when there is a limit\n  v_held int := 0;\nbegin
  if p_email_daily is not null and ''email'' = any (p_live) then
    perform delivery.lock_email_room();
    v_used := delivery.email_used(p_now);
  end if;\n');
  v := pg_temp.swap_brevo(v, E'      elsif p.o_action = ''send'' then\n        v_attempts := v_attempts + 1;\n',
    E'      elsif p.o_action = ''send'' and c = ''email'' and v_used >= delivery.email_share(p_email_daily, n.priority::text) then
        update public.notifications set email_detail = ''daily_limit'', email_next_at = p_now + delivery.limit_wait() where id = n.id;
        v_held := v_held + 1;
      elsif p.o_action = ''send'' then
        v_attempts := v_attempts + 1;
        v_used := v_used + case when c = ''email'' then 1 else 0 end;\n');
  -- It waited for room until it was too old: into the next digest (delivery.held_back lists rate_limited).
  v := pg_temp.swap_brevo(v, E'        -- skip (or fail when the last lease ran out)\n', E'        -- skip (or fail when the last lease ran out)
        if c = ''email'' and p.o_detail = ''expired'' and n.email_detail = ''daily_limit'' then
          p.o_detail := ''rate_limited'';
        end if;\n');
  v := pg_temp.swap_brevo(v, E'(v_wait ->> c)::int, p_now);\n  end loop;\n', E'(v_wait ->> c)::int, p_now);\n  end loop;\n  perform delivery.note_email_limit(''dispatch'', v_held, p_email_daily, p_now);\n');
  execute v;

  -- The room of a busy hour comes back 24 hours later, just when delivery.horizon() would drop what waited for it.
  v := pg_temp.def_brevo('delivery.plan(public.notifications,text,timestamptz)'::regprocedure);
  execute pg_temp.swap_brevo(v, 'if p_now > o_due + delivery.horizon() then',
    'if p_now > o_due + delivery.horizon() + (case when p_channel = ''email'' and p_n.email_detail = ''daily_limit'' then interval ''24 hours'' else interval ''0'' end) then');

  -- ---- digests ----
  v := pg_temp.def_brevo('delivery.digest_claim(timestamptz,integer,boolean)'::regprocedure);
  v := pg_temp.swap_brevo(v, E'p_email_live boolean DEFAULT true)\n RETURNS TABLE(', E'p_email_live boolean DEFAULT true, p_email_daily integer DEFAULT NULL::integer)\n RETURNS TABLE(');
  v := pg_temp.swap_brevo(v, E'  p record;\nbegin\n', E'  p record;\n  v_used int;
  v_held int := 0;\nbegin
  if p_email_daily is not null and v_live then
    perform delivery.lock_email_room();
    v_used := delivery.email_used(p_now);
  end if;\n');
  v := pg_temp.swap_brevo(v, E'      v_off := v_off + 1;\n      continue;\n    end if;\n    update public.notifications set email_state = ''sending''', E'      v_off := v_off + 1;\n      continue;\n    end if;
    if v_used >= delivery.email_share(p_email_daily, ''digest'') then
      update public.notifications set email_detail = ''daily_limit'', email_next_at = p_now + delivery.limit_wait() where id = n.id;
      v_held := v_held + 1;
      continue;
    end if;\n    update public.notifications set email_state = ''sending''');
  -- A new one is not begun: the next run, 15 minutes later, asks again until delivery.digest_window() is over.
  v := pg_temp.swap_brevo(v, E'    continue when jsonb_array_length(v_sections) = 0;\n', E'    continue when jsonb_array_length(v_sections) = 0;
    if v_used >= delivery.email_share(p_email_daily, ''digest'') then
      v_held := v_held + 1;
      exit;
    end if;\n');
  v := pg_temp.swap_brevo(v, E'    v_limit := v_limit - 1;\n', E'    v_limit := v_limit - 1;\n    v_used := v_used + 1;\n', 2);
  v := pg_temp.swap_brevo(v, E'  perform delivery.note_provider_off(''email'', ''digest'', v_off, 0, p_now);\n',
    E'  perform delivery.note_provider_off(''email'', ''digest'', v_off, 0, p_now);\n  perform delivery.note_email_limit(''digest'', v_held, p_email_daily, p_now);\n');
  execute v;

  -- ---- client reports ----
  v := pg_temp.def_brevo('private.claim_client_reports(text[],integer,timestamptz)'::regprocedure);
  v := pg_temp.swap_brevo(v, E'p_now timestamp with time zone)\n RETURNS TABLE(', E'p_now timestamp with time zone, p_email_daily integer DEFAULT NULL::integer)\n RETURNS TABLE(');
  v := pg_temp.swap_brevo(v, E'  v_report uuid;\nbegin\n', E'  v_report uuid;\n  v_later uuid[];\nbegin\n');
  v := pg_temp.swap_brevo(v, E'  update public.client_report_deliveries d set state = ''sending''', E'  if p_email_daily is not null and ''email'' = any (coalesce(p_channels, ''{}'')) then
    perform delivery.lock_email_room();
    select coalesce(array_agg(x.id), ''{}'') into v_later
    from (select d.id from public.client_report_deliveries d
          where d.id = any (v_due) and d.state = ''waiting'' and d.channel = ''email'' order by d.next_at, d.id
          offset greatest(delivery.email_share(p_email_daily, ''report'') - delivery.email_used(p_now), 0)) x;
    update public.client_report_deliveries d set detail = ''daily_limit'', next_at = p_now + delivery.limit_wait(), updated_at = now()
    where d.id = any (v_later);
    v_due := array(select u from unnest(v_due) u where u <> all (v_later));
    perform delivery.note_email_limit(''daily-client-report'', cardinality(v_later), p_email_daily, p_now);
  end if;
  update public.client_report_deliveries d set state = ''sending''');
  execute v;
end $$;

-- The older ones go: two that differ only in an argument with a default cannot be told apart in a call.
drop function public.dispatch_claim(text[], int);
drop function delivery.claim(timestamptz, int, text[]);
drop function public.digest_claim(int, boolean);
drop function delivery.digest_claim(timestamptz, int, boolean);
drop function public.client_report_claim(text[], int);
drop function private.claim_client_reports(text[], int, timestamptz);

create function public.dispatch_claim(p_channels text[], p_limit int default 100, p_email_daily int default null)
  returns table (notification_id uuid, channel text, attempt int, recipient_id uuid, kind text,
                 priority public.notif_priority, title text, link text, email text, display_name text,
                 phone text, subscriptions jsonb)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from delivery.claim(now(), least(greatest(coalesce(p_limit, 100), 1), 500),
                               array(select distinct c from unnest(coalesce(p_channels, '{}'::text[])) c
                                     where c in ('push', 'email', 'whatsapp')), p_email_daily);
$$;
comment on function public.dispatch_claim(text[], int, int) is
  'P1-T12 dispatch: claims the push, email and WhatsApp sends due now on the channels named in p_channels (quiet hours, delays, preferences and caps decided in delivery.plan); due sends on other channels become provider_off. p_email_daily: emails the provider''s plan allows in 24 hours; what is over it waits, critical items last. service_role only.';

create function public.digest_claim(p_limit int default 50, p_email_live boolean default true, p_email_daily int default null)
  returns table (notification_id uuid, attempt int, recipient_id uuid, email text, display_name text,
                 digest_date date, title text, sections jsonb)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from delivery.digest_claim(now(), least(greatest(coalesce(p_limit, 50), 1), 200), coalesce(p_email_live, false), p_email_daily);
$$;
comment on function public.digest_claim(int, boolean, int) is
  'P1-T12 digest: writes and claims the morning digests due now (one a day per person, skipped when there is nothing). With p_email_live false nothing is claimed and the due digests are recorded provider_off. p_email_daily: as in dispatch_claim. service_role only.';

create function public.client_report_claim(p_channels text[], p_limit int default 20, p_email_daily int default null)
  returns table (delivery_id uuid, attempt int, channel text, address text, contact_name text, kind text, revision int, data jsonb, summary text)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from private.claim_client_reports(p_channels, p_limit, now(), p_email_daily);
$$;
comment on function public.client_report_claim(text[], int, int) is
  'P3-T09: hands out messages of client reports for sending, each once, on the channels with a live provider; the due ones on the others become provider_off. p_email_daily: as in dispatch_claim. service_role only.';

revoke all on function delivery.claim(timestamptz, int, text[], int), delivery.digest_claim(timestamptz, int, boolean, int),
  private.claim_client_reports(text[], int, timestamptz, int) from public, anon, authenticated, service_role;
revoke all on function public.dispatch_claim(text[], int, int), public.digest_claim(int, boolean, int), public.client_report_claim(text[], int, int)
  from public, anon, authenticated;
grant execute on function public.dispatch_claim(text[], int, int), public.digest_claim(int, boolean, int), public.client_report_claim(text[], int, int)
  to service_role;

-- The answers. daily_limit from the provider itself (no credits left): the email was not taken, so it waits an hour and the
-- try does not count. It ends as any email that waits for room does: after 48 hours, or with the day of the report.
do $$
declare
  v text;
begin
  v := pg_temp.def_brevo('delivery.report(jsonb,timestamptz,text,boolean)'::regprocedure);
  v := pg_temp.swap_brevo(v, E'  v_n int := 0;\nbegin\n', E'  v_n int := 0;\n  v_full int := 0;\nbegin\n');
  v := pg_temp.swap_brevo(v, 'coalesce(v_provider in (''gmail'', ''resend''), false)', 'coalesce(v_provider = any (delivery.email_providers()), false)');
  v := pg_temp.swap_brevo(v, 'when v_retry and v_attempt < delivery.max_attempts() then ''waiting''',
    'when v_retry and (v_attempt < delivery.max_attempts() or v_channel = ''email'' and v_detail = ''daily_limit'') then ''waiting''');
  v := pg_temp.swap_brevo(v, 'email_next_at = case when v_state = ''waiting'' then p_now + delivery.backoff(v_attempt) end',
    E'email_attempts = email_attempts - case when v_state = ''waiting'' and v_detail = ''daily_limit'' then 1 else 0 end,
             email_next_at = case when v_state = ''waiting'' then p_now + case when v_detail = ''daily_limit'' then interval ''1 hour'' else delivery.backoff(v_attempt) end end');
  v := pg_temp.swap_brevo(v, E'    if v_state = ''failed'' then\n', E'    if v_channel = ''email'' and v_state = ''waiting'' and v_detail = ''daily_limit'' then
      v_full := v_full + 1;
    end if;\n    if v_state = ''failed'' then\n');
  v := pg_temp.swap_brevo(v, E'  return v_n;\n', E'  perform delivery.note_email_limit(case when p_job = ''digest'' then ''digest'' else ''dispatch'' end, v_full, null, p_now);\n  return v_n;\n');
  execute v;

  v := pg_temp.def_brevo('private.record_client_reports(jsonb,timestamptz)'::regprocedure);
  v := pg_temp.swap_brevo(v, E'  n int := 0;\nbegin\n', E'  n int := 0;\n  v_full int := 0;\n  v_email boolean;\n  v_state public.delivery_state;\nbegin\n');
  v := pg_temp.swap_brevo(v, 'x.provider in (''gmail'', ''resend'')', 'x.provider = any (delivery.email_providers())');
  v := pg_temp.swap_brevo(v, 'when x.retry and d.attempts < delivery.max_attempts() then ''waiting''',
    'when x.retry and (d.attempts < delivery.max_attempts() or d.channel = ''email'' and x.detail = ''daily_limit'') then ''waiting''');
  v := pg_temp.swap_brevo(v, 'next_at = case when not x.ok and x.retry and d.attempts < delivery.max_attempts() then p_now + delivery.backoff(d.attempts) end,',
    E'next_at = case when not x.ok and x.retry and d.channel = ''email'' and x.detail = ''daily_limit'' then p_now + interval ''1 hour''
                       when not x.ok and x.retry and d.attempts < delivery.max_attempts() then p_now + delivery.backoff(d.attempts) end,
        attempts = d.attempts - case when not x.ok and x.retry and d.channel = ''email'' and x.detail = ''daily_limit'' then 1 else 0 end,');
  v := pg_temp.swap_brevo(v, E'    returning d.report_id into v_report;\n', E'    returning d.report_id, d.channel = ''email'', d.state into v_report, v_email, v_state;\n');
  -- A refusal that a person has to end is on the Sync runs page too, like that of a notification.
  v := pg_temp.swap_brevo(v, E'      n := n + 1;\n', E'      n := n + 1;
      if v_email and v_state = ''waiting'' and x.detail = ''daily_limit'' then
        v_full := v_full + 1;
      elsif v_email and v_state = ''failed'' and delivery.email_refused(x.detail) then
        perform delivery.log_failure(''email'', ''daily-client-report'', x.delivery_id, x.detail, p_now, x.provider);
      end if;\n');
  v := pg_temp.swap_brevo(v, E'  return n;\n', E'  perform delivery.note_email_limit(''daily-client-report'', v_full, null, p_now);\n  return n;\n');
  execute v;
end $$;

-- The codes with which an email service refuses us, and not one email (brevo.ts, gmail.ts, http.ts).
create function delivery.email_refused(p_detail text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_detail in ('key_refused', 'ip_refused', 'sender_refused', 'account_refused', 'http_401', 'http_403')
                  or p_detail ~ '^token_(invalid|unauthorized)[a-z_]*$', false);
$$;
revoke all on function delivery.email_refused(text) from public, anon, authenticated, service_role;

-- =====================================================================================================
-- C. An email that came back (edge function email-webhook, service_role only)
-- =====================================================================================================
-- p_updates: [{kind, id, outcome, email}]. Ids that are not ours do nothing; repeats and late arrivals do no harm.
-- Answers how many are about an email whose run has not reported yet: those come again.
create function private.record_email_failures(p_updates jsonb, p_now timestamptz) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  x record;
  v_report uuid;
  v_kind text;
  v_sent timestamptz;
  v_open int := 0;
begin
  if p_updates is null or jsonb_typeof(p_updates) <> 'array' or jsonb_array_length(p_updates) > 1000 then
    raise exception using errcode = '22023', message = 'email_not_delivered: an array of at most 1000 is needed';
  end if;
  perform private.lock_client_reports();
  for x in
    select u ->> 'kind' as kind, (u ->> 'id')::uuid as id, u ->> 'outcome' as outcome, u ->> 'email' as email
    from jsonb_array_elements(p_updates) u
    where u ->> 'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and u ->> 'kind' in ('notification', 'digest', 'client-report')
      and u ->> 'outcome' in ('bounced', 'bad_address', 'blocked', 'not_taken')
    order by 2
  loop
    if x.kind = 'client-report' then
      -- Sent again to a corrected address since: the row is about that one now, and this is old news.
      update public.client_report_deliveries d set state = 'failed', detail = x.outcome, next_at = null, updated_at = now()
      where d.id = x.id and d.channel = 'email'
        and (d.state = 'sent' or d.state = 'failed' and d.detail = 'no_answer' or d.state = 'waiting' and d.attempts > 0)
        and d.address_key in (private.address_key(x.email), private.address_key(lower(x.email)))
      returning d.report_id into v_report;
      if found then
        perform private.settle_client_report(v_report);
      elsif exists (select 1 from public.client_report_deliveries d where d.id = x.id and d.state = 'sending') then
        v_open := v_open + 1;
      end if;
    else
      -- The stamp goes: it did not arrive, so a digest lists it again (delivery.failed_messages), and what a digest listed too.
      select n.kind, n.email_sent_at into v_kind, v_sent from public.notifications n
      where n.id = x.id and (n.email_state = 'sent' or n.email_state = 'waiting' and n.email_attempts > 0) for update;
      if found then
        update public.notifications n set email_state = 'failed', email_detail = x.outcome, email_sent_at = null, email_next_at = null where n.id = x.id;
        -- As delivery.log_failure writes it, but from when it went out to when it came back: delivery.email_used still counts it.
        insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
        values ('brevo', case when v_kind = 'digest' then 'digest' else 'dispatch' end, least(coalesce(v_sent, p_now), p_now - interval '1 second'), p_now,
                'failed', 1, 0, format('email notification %s: %s', x.id, x.outcome));
      elsif exists (select 1 from public.notifications n where n.id = x.id and n.email_state = 'sending') then
        v_open := v_open + 1;
      end if;
    end if;
  end loop;
  return v_open;
end $$;
create function public.email_not_delivered(p_updates jsonb) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select private.record_email_failures(p_updates, now());
$$;
comment on function public.email_not_delivered(jsonb) is
  'P5-BREVO: emails the service had taken and that did not arrive (bounced, bad_address, blocked, not_taken). They count as failed. Unknown ids do nothing. Answers how many are not recorded as sent yet, to be told again. service_role only.';
revoke all on function private.record_email_failures(jsonb, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.email_not_delivered(jsonb) from public, anon, authenticated;
grant execute on function public.email_not_delivered(jsonb) to service_role;

-- =====================================================================================================
-- D. Somebody is told
-- =====================================================================================================
-- Part of integration_stale, to the Portal Admin (the Founder when nobody holds that role). Text: codes in plain words, a
-- colleague's name, never a brand or a client (docs/04).
--   integration_stale:email           the service refused us in the last 24 hours, and no email went out since
--   integration_stale:email_limit     emails wait for the plan's daily limit
--   integration_stale:email:<person>  the newest email that is old enough to know did not reach this colleague
create function alerts.email_trouble(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with who as (
    select coalesce(setup.holder('portal_admin'), setup.holder('founder')) as id
  ), refused as (
    select s.started_at as at, substring(s.error from '[a-z0-9_]+$') as code,
           case s.provider::text when 'gmail' then 'Google' when 'resend' then 'Resend' else 'Brevo' end as service
    from public.sync_runs s
    where s.provider::text = any (delivery.email_providers()) and s.status = 'failed' and s.error like 'email notification %'
      and s.started_at > p_now - interval '24 hours' and s.started_at <= p_now
      and delivery.email_refused(substring(s.error from '[a-z0-9_]+$'))
    order by s.started_at desc limit 1
  ), held as (
    select max(s.rows_in) as n from public.sync_runs s
    where s.status = 'failed' and s.error like 'daily\_limit:%' and s.started_at > p_now - interval '4 hours' and s.started_at <= p_now
      and s.finished_at > p_now - interval '90 minutes'
  ), dead as (
    -- One bad address of a colleague is one alert, not one for each email. An email of the last hour can still come back.
    select distinct on (n.recipient_id) n.recipient_id, n.email_state, n.email_detail
    from public.notifications n
    where n.created_at > p_now - interval '7 days' and n.created_at <= p_now
      and (n.email_state = 'failed' and n.email_detail in ('bounced', 'bad_address', 'blocked')
           or n.email_state = 'sent' and n.email_sent_at <= p_now - interval '1 hour')
    order by n.recipient_id, n.created_at desc, n.id
  ), hits as (
    select 'integration_stale:email' as k, 'Email is not going out' as title,
           r.service || case r.code
             when 'key_refused' then ' does not accept our API key.'
             when 'ip_refused' then ' blocks the address our server calls from. Switch off the blocking of unknown IP addresses there.'
             when 'sender_refused' then ' does not accept the sender address. Check the sender and the domain there.'
             when 'account_refused' then ' does not let our account send. Look at the messages in the account.'
             else ' does not accept our sign-in.' end
           || ' No email went out since ' || alerts.at_text(r.at) || '.' as detail, '/admin/sync-runs' as link
    from refused r
    where not exists (select 1 from public.notifications n where n.email_sent_at > r.at and n.email_sent_at <= p_now)
      and not exists (select 1 from public.client_report_deliveries d where d.channel = 'email' and d.sent_at > r.at and d.sent_at <= p_now)
    union all
    select 'integration_stale:email_limit', 'The daily email limit is used up',
           'At least ' || h.n || case when h.n = 1 then ' email waits' else ' emails wait' end
           || '. Critical ones go first, the others as soon as there is room. If this happens often, a bigger plan is needed.', '/admin/sync-runs'
    from held h where h.n > 0
    union all
    select 'integration_stale:email:' || p.id, 'Emails do not reach ' || coalesce(p.display_name, p.full_name),
           case d.email_detail when 'blocked' then 'The email service does not send to this address any more, because an earlier email came back.'
                else 'The last email came back.' end || ' Check the work address and the mailbox.', '/people/' || p.id
    from dead d join public.people p on p.id = d.recipient_id
    where d.email_state = 'failed' and p.employment_status::text <> 'exited'
  )
  select h.k, 'integration_connection'::text, null::uuid, who.id, alerts.rule_severity('integration_stale'), h.title, h.detail, h.link,
         null::text, null::uuid, null::uuid
  from hits h cross join who where who.id is not null;
$$;
comment on function alerts.email_trouble(timestamptz) is
  'P5-BREVO: the part of integration_stale about email: refused by its service, held by the daily limit, or not reaching a colleague.';
revoke all on function alerts.email_trouble(timestamptz) from public, anon, authenticated, service_role;

do $$
declare
  v text := pg_temp.def_brevo('alerts.rule_integration_stale(timestamptz)'::regprocedure);
begin
  execute pg_temp.swap_brevo(v, E'  from told t\n  where t.owner_id is not null;', E'  from told t\n  where t.owner_id is not null\n  union all\n  select * from alerts.email_trouble(p_now);');
  v := pg_temp.def_brevo('alerts.registry_platform()'::regprocedure);
  execute pg_temp.swap_brevo(v, 'Cleared: the data is up to date, or the connection was changed or taken off.',
                                'Cleared: the data is up to date and email arrives, or the connection was changed or taken off.');
  -- The Account Manager, when one contact's address does not take a report that others have. Nobody has it: as before.
  v := pg_temp.def_brevo('alerts.rule_client_report_not_sent(timestamptz)'::regprocedure);
  execute pg_temp.swap_brevo(v, E'          else false end;\n', E'          else false end
  union all
  select ''client_report_not_sent:'' || r.id || '':address'', ''client_report'', r.id, o.owner, alerts.rule_severity(''client_report_not_sent''),
         ''A contact did not get the '' || case r.kind when ''daily'' then ''daily report: '' || alerts.day_text(r.period_start)
                                                   else ''monthly report: '' || to_char(r.period_start, ''FMMonth YYYY'') end,
         ''The address of a contact does not take email. Open the report to see whose, and correct the address on the brand.'',
         ''/reports/'' || r.id, null, r.brand_id, null
  from public.client_reports r
  join public.brands b on b.id = r.brand_id
  cross join lateral (
    select case when auth_hooks.person_has_access(b.account_manager_id)
                     and threads.person_sees(b.account_manager_id, ''brand'', b.id, null) then b.account_manager_id
                else alerts.brand_lead(b.id) end as owner) o
  where r.sent_at > p_now - interval ''24 hours'' and r.sent_at <= p_now and private.brand_gets_reports(r.brand_id, r.kind)
    and exists (select 1 from public.client_report_deliveries d join public.brand_contacts c on c.id = d.contact_id
                where d.report_id = r.id and d.revision = r.revision and d.channel = ''email'' and d.state = ''failed''
                  and d.detail in (''bounced'', ''bad_address'', ''blocked'') and c.archived_at is null);\n');
end $$;
