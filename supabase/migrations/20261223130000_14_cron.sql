-- P1-T12: notification delivery (dispatch and digest) and the pg_cron schedules.
--
-- docs/03 §6 (channels, quiet hours, delays, delivery guarantees), docs/02 Scheduled jobs, docs/07 §3
-- (pg_cron calls pg_net, which calls an edge function with a shared secret), QUESTIONS Q-03 and Q-40.
--
--   A. Extensions: pg_cron and pg_net (first migration that uses them: LOG.md P0 decision).
--   B. Spec columns (spec/spec.py, G-03): delivery state per channel on notifications, expired_at on
--      push_subscriptions, enum delivery_state, provider value web_push, the one-digest-a-day index.
--   C. Schema delivery: notification kinds (generated, spec/notification_kinds.sql), settings readers,
--      quiet hours, the per-channel plan, claim and report for dispatch, the digest.
--   D. RPCs for the edge functions: public.dispatch_claim, dispatch_report, digest_claim (service_role).
--   E. private.call_edge_function: pg_net to an edge function, URL and secret read from Vault.
--   F. pg_cron jobs.
--
-- Decisions live in SQL, not in TypeScript (CLAUDE.md: business logic in the database; G-09: working-hour
-- maths only through the work.* helpers). The edge functions only claim what is due, send it through a
-- channel adapter, and report each result. Idempotency: a channel whose *_sent_at is stamped is never
-- claimed again; a claim moves the channel to 'sending' with a lease and an attempt number, and a report
-- is applied only to the claim it answers (same attempt, still sending), so a late or repeated report
-- changes nothing.
--
-- Vault secrets read by E (the human creates them per environment; values never in this file):
--   kiganto_functions_url  e.g. https://<project-ref>.supabase.co/functions/v1 (no trailing slash)
--   kiganto_cron_secret    the same value as the edge function secret CRON_SECRET (32+ characters)
-- When either is missing the cron jobs that call edge functions do nothing (a notice, no error), so a
-- local stack or CI without them never calls out.

-- =====================================================================================================
-- A. Extensions
-- =====================================================================================================
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
-- pg_net keeps each request, headers included (the cron secret, E), in net.http_request_queue until its
-- worker sends it (under a second), and the answers in net._http_response. Supabase grants both to
-- PUBLIC as supabase_admin; a migration runs as postgres, which is not a superuser and not the grantor,
-- so it cannot revoke them (security L-1, P1-T12 round 2 report). Schema net is not exposed through the
-- API (api.schemas: public, graphql_public), so no API request reaches them.

-- =====================================================================================================
-- B. Spec columns (spec/spec.py: notifications, push_subscriptions, enums delivery_state and provider)
-- =====================================================================================================
create type public.delivery_state as enum ('waiting', 'sending', 'sent', 'skipped', 'failed', 'provider_off');
comment on type public.delivery_state is
  'One channel of one notification (dispatch, P1-T12). Empty until dispatch decides; waiting = a retry is due at *_next_at; provider_off = it was due while that channel had no live provider, so it was never sent and never will be.';
-- web_push names sync_runs rows for failed pushes. Not used in this file (a new enum value cannot be used
-- in the transaction that adds it); delivery.report is plpgsql, so it is resolved when it runs.
alter type public.provider add value if not exists 'web_push';

alter table public.notifications
  add column push_state public.delivery_state,
  add column push_attempts int not null default 0,
  add column push_next_at timestamptz,
  add column push_detail text,
  add column email_state public.delivery_state,
  add column email_attempts int not null default 0,
  add column email_next_at timestamptz,
  add column email_detail text,
  add column whatsapp_state public.delivery_state,
  add column whatsapp_attempts int not null default 0,
  add column whatsapp_next_at timestamptz,
  add column whatsapp_detail text,
  add column held_back_digest_id uuid references public.notifications (id);
comment on column public.notifications.push_state is 'Web push delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides) [filled by: sys]';
comment on column public.notifications.push_attempts is 'Web push tries so far (at most 4: one try and 3 retries) [filled by: sys]';
comment on column public.notifications.push_next_at is 'Web push: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending) [filled by: sys]';
comment on column public.notifications.push_detail is 'Web push: why it was skipped or failed, or the provider that sent it; a short code, never personal data [filled by: sys]';
comment on column public.notifications.email_state is 'Email delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides) [filled by: sys]';
comment on column public.notifications.email_attempts is 'Email tries so far (at most 4: one try and 3 retries) [filled by: sys]';
comment on column public.notifications.email_next_at is 'Email: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending) [filled by: sys]';
comment on column public.notifications.email_detail is 'Email: why it was skipped or failed, or the provider that sent it; a short code, never personal data [filled by: sys]';
comment on column public.notifications.whatsapp_state is 'WhatsApp delivery: waiting, sending, sent, skipped, failed or provider_off (empty until dispatch decides) [filled by: sys]';
comment on column public.notifications.whatsapp_attempts is 'WhatsApp tries so far (at most 4: one try and 3 retries) [filled by: sys]';
comment on column public.notifications.whatsapp_next_at is 'WhatsApp: earliest next look (held for quiet hours or a delay, retry backoff, or the lease of the run that is sending) [filled by: sys]';
comment on column public.notifications.whatsapp_detail is 'WhatsApp: why it was skipped or failed, or the provider that sent it; a short code, never personal data [filled by: sys]';
comment on column public.notifications.held_back_digest_id is 'A send cap held it back: the digest that listed it; listed again until a digest with it is sent [filled by: sys]';
-- The held-back marker (QA D5, round 3): which digest listed the item. Indexed like every foreign key.
create index notifications_held_back_digest_idx on public.notifications (held_back_digest_id)
  where held_back_digest_id is not null;
-- What delivery.held_back reads: unread items a send cap skipped, per recipient, at any age.
create index notifications_held_back_idx on public.notifications (recipient_id, created_at desc)
  where read_at is null and done_at is null
    and (push_detail in ('rate_limited', 'actor_limited') or email_detail in ('rate_limited', 'actor_limited')
         or whatsapp_detail in ('rate_limited', 'actor_limited'));

alter table public.push_subscriptions add column expired_at timestamptz;
comment on column public.push_subscriptions.expired_at is 'The push service answered 404 or 410: never used again [filled by: sys]';

-- One digest a day per person (group_key = digest:<IST date>); digest_claim inserts with on conflict.
create unique index notifications_digest_once_idx on public.notifications (recipient_id, group_key)
  where kind = 'digest';
-- What dispatch scans: rows with a channel still open. Rows leave the index once every channel is
-- sent, skipped or failed.
create index notifications_dispatch_idx on public.notifications (created_at)
  where (push_sent_at is null and (push_state is null or push_state in ('waiting', 'sending')))
     or (email_sent_at is null and (email_state is null or email_state in ('waiting', 'sending')))
     or (whatsapp_sent_at is null and (whatsapp_state is null or whatsapp_state in ('waiting', 'sending')));
-- The per-actor send cap (C4) counts an actor's recent notifications.
create index notifications_actor_created_idx on public.notifications (actor_id, created_at desc)
  where actor_id is not null;

-- The recipient changes only the read state of their notifications; the delivery columns are written by
-- dispatch alone. Same statements as P1-T09 round 2 (07_threads section G), repeated so this branch is
-- safe on its own; idempotent once both are merged.
revoke update on public.notifications from authenticated;
grant update (read_at, seen_at, done_at, snoozed_until) on public.notifications to authenticated;

-- Recipients change only read_at, seen_at, done_at and snoozed_until (P1-T09 column grants); the new
-- delivery columns are written by the delivery functions below, as the owner.

-- =====================================================================================================
-- C. Schema delivery
-- =====================================================================================================
create schema if not exists delivery;
comment on schema delivery is
  'Notification delivery (P1-T12): what is due on which channel, claims and results for the dispatch and digest edge functions. Owner only; the edge functions reach it through the public.dispatch_* and digest_claim RPCs (service_role).';
revoke all on schema delivery from public;

-- ---- C1. Notification kinds: copied verbatim from spec/notification_kinds.sql (generated) -------------
-- BEGIN spec/notification_kinds.sql
-- Generated by spec/spec.py from NOTIFS. Do not edit by hand. A migration copies this file verbatim;
-- supabase/tests/schema/01_notification_kinds.test.sql pins the database to the same list.
-- Needs schemas threads (P1-T09) and delivery (P1-T12).

-- Kind, default priority (null = the caller passes it: alert_raised goes by severity) and whether a
-- person may mute it. 28 kinds.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', 'normal'::public.notif_priority, true),
    ('access_requested', 'normal'::public.notif_priority, true),
    ('alert_escalated', 'high'::public.notif_priority, false),
    ('alert_raised', null::public.notif_priority, false),
    ('call_claim_needed', 'high'::public.notif_priority, false),
    ('daily_update_reminder', 'low'::public.notif_priority, true),
    ('decision_needed', 'high'::public.notif_priority, false),
    ('digest', 'low'::public.notif_priority, true),
    ('meeting_conflict', 'high'::public.notif_priority, false),
    ('meeting_invite', 'normal'::public.notif_priority, true),
    ('new_joiner', 'normal'::public.notif_priority, true),
    ('remark_assigned', 'high'::public.notif_priority, false),
    ('remark_done_check', 'high'::public.notif_priority, false),
    ('remark_escalation', 'critical'::public.notif_priority, false),
    ('remark_mention', 'high'::public.notif_priority, false),
    ('remark_overdue', 'high'::public.notif_priority, false),
    ('remark_reopened', 'high'::public.notif_priority, false),
    ('remark_reply', 'normal'::public.notif_priority, true),
    ('remark_resolved', 'low'::public.notif_priority, true),
    ('role_changed', 'high'::public.notif_priority, false),
    ('setup_request', 'high'::public.notif_priority, false),
    ('sheet_ready', 'normal'::public.notif_priority, true),
    ('task_approved', 'low'::public.notif_priority, true),
    ('task_assigned', 'normal'::public.notif_priority, true),
    ('task_due_soon', 'normal'::public.notif_priority, true),
    ('task_returned', 'high'::public.notif_priority, false),
    ('task_submitted', 'normal'::public.notif_priority, true),
    ('welcome', 'normal'::public.notif_priority, false);
$$;

-- Default channels per kind (in-app is always on): push, email (now, if_unread, digest, none or
-- by_severity) and WhatsApp (critical items only, for people who opted in).
create or replace function delivery.kind_channels()
  returns table (kind text, push boolean, email text, whatsapp boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('access_decided', true, 'if_unread', false),
    ('access_requested', true, 'if_unread', false),
    ('alert_escalated', true, 'now', true),
    ('alert_raised', true, 'by_severity', true),
    ('call_claim_needed', true, 'now', false),
    ('daily_update_reminder', true, 'none', false),
    ('decision_needed', true, 'now', false),
    ('digest', false, 'now', false),
    ('meeting_conflict', true, 'now', false),
    ('meeting_invite', true, 'none', false),
    ('new_joiner', true, 'if_unread', false),
    ('remark_assigned', true, 'if_unread', false),
    ('remark_done_check', true, 'if_unread', false),
    ('remark_escalation', true, 'now', true),
    ('remark_mention', true, 'if_unread', false),
    ('remark_overdue', true, 'now', false),
    ('remark_reopened', true, 'if_unread', false),
    ('remark_reply', true, 'digest', false),
    ('remark_resolved', false, 'none', false),
    ('role_changed', true, 'now', false),
    ('setup_request', true, 'if_unread', false),
    ('sheet_ready', true, 'none', false),
    ('task_approved', false, 'none', false),
    ('task_assigned', true, 'if_unread', false),
    ('task_due_soon', true, 'none', false),
    ('task_returned', true, 'if_unread', false),
    ('task_submitted', true, 'if_unread', false),
    ('welcome', false, 'now', false);
$$;
-- END spec/notification_kinds.sql

-- ---- C2. Constants ------------------------------------------------------------------------------------
-- One try and 3 retries (docs/03 §6 Delivery guarantees), then failed with a sync_runs row.
create or replace function delivery.max_attempts() returns int
  language sql immutable set search_path = public, pg_temp as $$ select 4 $$;
-- Wait after the n-th failed try: 1, 4, then 16 minutes.
create or replace function delivery.backoff(p_attempts int) returns interval
  language sql immutable set search_path = public, pg_temp as $$
  select interval '1 minute' * power(4, greatest(p_attempts, 1) - 1)::int;
$$;
-- How long a claim is held for the run that made it. A run stops claiming after 45 s, so a lease that
-- runs out means the run died; the channel is claimed again (attempts already counted).
create or replace function delivery.lease() returns interval
  language sql immutable set search_path = public, pg_temp as $$ select interval '5 minutes' $$;
-- A channel more than this past its due time is not sent any more (dispatch was down, or the row is
-- older than dispatch): skipped as expired, so an outage never ends in a flood.
create or replace function delivery.horizon() returns interval
  language sql immutable set search_path = public, pg_temp as $$ select interval '24 hours' $$;
-- The digest goes out from the person's digest time until this much later (one a day).
create or replace function delivery.digest_window() returns interval
  language sql immutable set search_path = public, pg_temp as $$ select interval '3 hours' $$;

-- Send caps (security M-1, round 3 M-2 and L-6). Over a cap the channel is skipped (rate_limited,
-- actor_limited) and the notification is listed in the person's next digest (held_back). Per channel:
--   recipient_cap        what one actor can make one recipient receive in a rolling hour (push 30,
--                        email 20, WhatsApp 5). Counted per (recipient, actor), so one person cannot use up
--                        what everyone else may send to that recipient (M-2).
--   critical_allowance   the same for that actor's critical items, instead of recipient_cap: 5 an hour per
--                        (recipient, actor).
--   recipient_ceiling    everything one recipient receives in a rolling hour, from all actors and the
--                        system together (push 60, email 40, WhatsApp 10): a safety ceiling.
--   actor_cap            what one actor causes across all recipients in a rolling hour (push 120, email 60,
--   actor_daily_cap      WhatsApp 10) and in a rolling 24 hours (push 600, email 300, WhatsApp 30; L-6).
-- Items with no actor (system kinds, the alert engine) are not counted per actor and use only the ceiling.
-- System critical items (no actor, critical) are never rate-limited: no cap, ceiling or hourly group limit.
create or replace function delivery.recipient_cap(p_channel text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case p_channel when 'push' then 30 when 'email' then 20 else 5 end $$;
create or replace function delivery.critical_allowance() returns int
  language sql immutable set search_path = public, pg_temp as $$ select 5 $$;
create or replace function delivery.recipient_ceiling(p_channel text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case p_channel when 'push' then 60 when 'email' then 40 else 10 end $$;
create or replace function delivery.actor_cap(p_channel text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case p_channel when 'push' then 120 when 'email' then 60 else 10 end $$;
create or replace function delivery.actor_daily_cap(p_channel text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case p_channel when 'push' then 600 when 'email' then 300 else 30 end $$;
-- A critical item due on a channel whose provider is off waits this long for it (a secret set late, a
-- cold start) before it is recorded as provider_off (security L-7).
create or replace function delivery.provider_grace() returns interval
  language sql immutable set search_path = public, pg_temp as $$ select interval '30 minutes' $$;
-- What a channel sent in the hour before p_now (or is sending now), other than p_self, to one recipient:
-- optionally one group, optionally critical only, optionally caused by one actor (p_actor).
create or replace function delivery.recent_to(p_channel text, p_recipient uuid, p_self uuid, p_now timestamptz,
                                              p_group text default null, p_critical_only boolean default false,
                                              p_actor uuid default null)
  returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.notifications m
  where m.recipient_id = p_recipient and m.id <> p_self
    and m.created_at > p_now - interval '8 days' and m.created_at <= p_now
    and (p_group is null or m.group_key = p_group)
    and (not p_critical_only or m.priority = 'critical')
    and (p_actor is null or m.actor_id = p_actor)
    and case p_channel
          when 'push' then m.push_state = 'sending' or m.push_sent_at > p_now - interval '1 hour'
          when 'email' then m.email_state = 'sending' or m.email_sent_at > p_now - interval '1 hour'
          else m.whatsapp_state = 'sending' or m.whatsapp_sent_at > p_now - interval '1 hour' end $$;
-- What one actor caused on a channel in the p_window before p_now (or is sending now), other than p_self.
create or replace function delivery.recent_by(p_channel text, p_actor uuid, p_self uuid, p_now timestamptz,
                                              p_window interval default interval '1 hour')
  returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.notifications m
  where m.actor_id = p_actor and m.id <> p_self
    and m.created_at > p_now - p_window - interval '8 days' and m.created_at <= p_now
    and case p_channel
          when 'push' then m.push_state = 'sending' or m.push_sent_at > p_now - p_window
          when 'email' then m.email_state = 'sending' or m.email_sent_at > p_now - p_window
          else m.whatsapp_state = 'sending' or m.whatsapp_sent_at > p_now - p_window end $$;

-- Who may receive anything outside the app: the access rule (not exited, exit_on not passed) and no
-- Supabase Auth ban in force (security L-3: a ban outside the exit flow, 13c).
create or replace function delivery.can_receive(p_person uuid, p_now timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select auth_hooks.person_has_access(p_person)
     and not exists (select 1 from public.people p join auth.users u on u.id = p.auth_user_id
                     where p.id = p_person and u.banned_until > p_now) $$;

-- ---- C3. Settings: the person's own (person_settings), else the company's (settings), else Q-40 ------
create or replace function delivery.setting_time(p_key text, p_sub text, p_default time) returns time
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  select s.value into v from public.settings s where s.key = p_key;
  begin
    return coalesce((case when p_sub is null then v #>> '{}' else v ->> p_sub end)::time, p_default);
  exception when others then
    return p_default;
  end;
end $$;

-- Quiet hours in IST. TODO(Q-40): 21:00 to 08:00 until answered (the column and settings defaults).
create or replace function delivery.quiet_window(p_person uuid, out q_start time, out q_end time)
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(ps.quiet_start, delivery.setting_time('quiet_hours', 'start', '21:00')),
         coalesce(ps.quiet_end, delivery.setting_time('quiet_hours', 'end', '08:00'))
  from (select 1) one
  left join public.person_settings ps on ps.person_id = p_person;
$$;

create or replace function delivery.in_quiet(p_person uuid, p_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
           when w.q_start = w.q_end then false
           when w.q_start > w.q_end then t >= w.q_start or t < w.q_end   -- over midnight (21:00-08:00)
           else t >= w.q_start and t < w.q_end
         end
  from delivery.quiet_window(p_person) w,
       lateral (select (p_at at time zone work.time_zone())::time as t) l;
$$;

-- p_at, or the end of the quiet hours p_at falls in.
create or replace function delivery.quiet_release(p_person uuid, p_at timestamptz) returns timestamptz
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tz text := work.time_zone();
  v_local timestamp := p_at at time zone v_tz;
  w record;
  v_day date;
begin
  if not delivery.in_quiet(p_person, p_at) then
    return p_at;
  end if;
  select * into w from delivery.quiet_window(p_person);
  v_day := v_local::date;
  if w.q_start > w.q_end and v_local::time >= w.q_start then
    v_day := v_day + 1;   -- evening part: quiet ends tomorrow morning
  end if;
  return (v_day + w.q_end) at time zone v_tz;
end $$;

-- Minutes an email waits for the person to read the notification (Q-40: 30).
create or replace function delivery.email_delay_min(p_person uuid) returns int
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v int;
begin
  select ps.email_unread_delay_min into v from public.person_settings ps where ps.person_id = p_person;
  if v is null then
    begin
      select (s.value #>> '{}')::int into v from public.settings s where s.key = 'notification_email_delay_min';
    exception when others then
      v := null;
    end;
  end if;
  return least(greatest(coalesce(v, 30), 0), 1440);
end $$;

create or replace function delivery.digest_time(p_person uuid) returns time
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select ps.digest_time from public.person_settings ps where ps.person_id = p_person),
                  delivery.setting_time('digest_time', null, '09:00'));
$$;

-- ---- C4. The plan: what one channel of one notification should do now --------------------------------
-- o_action: 'send' now, 'hold' until o_due, or 'skip' for good (o_detail says why). Rules, docs/03 §6:
--   push      the kind has push; the person's preference (notification_preferences.push) unless
--             critical; an active push subscription. Quiet hours hold it, except critical (N11).
--   email     the kind's mode (spec): now, if_unread, digest (the 09:00 digest only), none, or
--             by_severity (critical now, low digest, otherwise if_unread). Critical is always now. A
--             preference of false turns it off (not for critical); true turns a none or digest kind
--             into if_unread. if_unread waits the person's delay: working time (work.add_working_hours)
--             for normal items, clock time for high (docs/03 table) (N12). Quiet hours hold it, except
--             critical. The digest kind is the digest function's, never dispatch's.
--   whatsapp  kinds with WhatsApp, critical items only, people who opted in (preference true) with a
--             work phone. Mock adapter until P3 (Q-27).
--   all       read or done before it went out: skipped (in-app did its job); a newer notification in
--             the same group (docs/03 §6: repeats collapse) replaces it; snoozed: held; more than
--             horizon() past due: expired; recipient without access (exited, or banned in Auth): skipped.
--   caps      checked last, only for what would go out now (security M-1, M-2, L-6; numbers in C2): one
--             message per group (an escalation thread, a run of replies) per channel per hour (grouped);
--             the recipient's hourly ceiling over everything (rate_limited); for items with an actor,
--             per (recipient, actor) per hour recipient_cap(), critical items critical_allowance()
--             instead (rate_limited), and per actor actor_cap() an hour and actor_daily_cap() a day
--             (actor_limited). System critical items (no actor) skip every cap. Capped items are listed
--             in the next digest (held_back).
create or replace function delivery.plan(p_n public.notifications, p_channel text, p_now timestamptz,
  out o_action text, out o_detail text, out o_due timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_k record;
  v_pref record;
  v_person record;
  v_critical boolean := p_n.priority = 'critical';
  v_mode text;
  v_base timestamptz := p_n.created_at;
begin
  o_action := 'skip';
  select * into v_k from delivery.kind_channels() k where k.kind = p_n.kind;
  if not found then
    o_detail := 'unknown_kind';
    return;
  end if;
  if not delivery.can_receive(p_n.recipient_id, p_now) then
    o_detail := 'no_access';
    return;
  end if;
  select p.work_email, p.work_phone into v_person from public.people p where p.id = p_n.recipient_id;
  select np.push, np.email, np.whatsapp into v_pref
  from public.notification_preferences np where np.person_id = p_n.recipient_id and np.kind = p_n.kind;

  if p_channel = 'push' then
    if not v_k.push then
      o_detail := 'off';
      return;
    end if;
    if not v_critical and v_pref.push is false then
      o_detail := 'muted';
      return;
    end if;
    if not exists (select 1 from public.push_subscriptions s
                   where s.person_id = p_n.recipient_id and s.expired_at is null) then
      o_detail := 'no_device';
      return;
    end if;
  elsif p_channel = 'email' then
    v_mode := case when v_k.email = 'by_severity'
                   then case p_n.priority when 'critical' then 'now' when 'low' then 'digest' else 'if_unread' end
                   else v_k.email end;
    if v_critical then
      v_mode := 'now';
    elsif v_pref.email is false then
      o_detail := 'muted';
      return;
    elsif v_pref.email is true and v_mode in ('none', 'digest') then
      v_mode := 'if_unread';
    end if;
    if v_mode = 'none' then
      o_detail := 'off';
      return;
    elsif v_mode = 'digest' then
      o_detail := 'digest_only';
      return;
    end if;
    if v_person.work_email is null then
      o_detail := 'no_address';
      return;
    end if;
    if v_mode = 'if_unread' then
      v_base := case when p_n.priority = 'normal'
                     then work.add_working_hours(p_n.created_at, delivery.email_delay_min(p_n.recipient_id) / 60.0,
                                                 p_n.recipient_id)
                     else p_n.created_at + delivery.email_delay_min(p_n.recipient_id) * interval '1 minute' end;
    end if;
  elsif p_channel = 'whatsapp' then
    if not v_k.whatsapp or not v_critical then
      o_detail := 'off';
      return;
    end if;
    if v_pref.whatsapp is not true then
      o_detail := 'not_opted_in';
      return;
    end if;
    if v_person.work_phone is null or btrim(v_person.work_phone) = '' then
      o_detail := 'no_address';
      return;
    end if;
  else
    o_detail := 'unknown_channel';
    return;
  end if;

  if p_n.read_at is not null or p_n.done_at is not null then
    o_detail := 'read';
    return;
  end if;
  if p_n.group_key is not null and exists (
       select 1 from public.notifications m
       where m.recipient_id = p_n.recipient_id and m.group_key = p_n.group_key and m.id <> p_n.id
         and (m.created_at, m.id) > (p_n.created_at, p_n.id)) then
    o_detail := 'grouped';
    return;
  end if;

  o_due := case when v_critical then v_base else delivery.quiet_release(p_n.recipient_id, v_base) end;
  if p_now > o_due + delivery.horizon() then
    o_detail := 'expired';
    return;
  end if;
  o_action := 'hold';
  if p_now < o_due then
    o_detail := 'not_yet';
    return;
  end if;
  if not v_critical and delivery.in_quiet(p_n.recipient_id, p_now) then
    o_detail := 'quiet_hours';
    o_due := delivery.quiet_release(p_n.recipient_id, p_now);
    return;
  end if;
  if p_n.snoozed_until is not null and p_n.snoozed_until > p_now then
    o_detail := 'snoozed';
    o_due := p_n.snoozed_until;
    return;
  end if;

  -- Caps (security M-1; per (recipient, actor) since round 3, M-2): skips, so a capped item never goes out
  -- later in a burst. System critical items (no actor) are never rate-limited.
  o_action := 'send';
  o_detail := null;
  if v_critical and p_n.actor_id is null then
    return;
  end if;
  o_action := 'skip';
  if p_n.group_key is not null
     and delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now, p_n.group_key) > 0 then
    o_detail := 'grouped';
    return;
  end if;
  if delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now) >= delivery.recipient_ceiling(p_channel) then
    o_detail := 'rate_limited';
    return;
  end if;
  if p_n.actor_id is not null then
    if v_critical then
      if delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now, null, true, p_n.actor_id)
           >= delivery.critical_allowance() then
        o_detail := 'rate_limited';
        return;
      end if;
    elsif delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now, null, false, p_n.actor_id)
            >= delivery.recipient_cap(p_channel) then
      o_detail := 'rate_limited';
      return;
    end if;
    if delivery.recent_by(p_channel, p_n.actor_id, p_n.id, p_now) >= delivery.actor_cap(p_channel)
       or delivery.recent_by(p_channel, p_n.actor_id, p_n.id, p_now, interval '24 hours')
            >= delivery.actor_daily_cap(p_channel) then
      o_detail := 'actor_limited';
      return;
    end if;
  end if;
  o_action := 'send';
  o_detail := null;
end $$;

-- ---- C5. A sync_runs row for a send that gave up (docs/03 §6: shown on the Admin page) -----------------
-- p_provider: the email provider the function reported (gmail or resend); anything else counts as
-- resend. TODO(Q-03): the default follows the answer (gmail if option B is chosen).
create or replace function delivery.log_failure(p_channel text, p_job text, p_notification uuid, p_detail text,
                                                p_now timestamptz, p_provider text default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
  values ((case p_channel when 'push' then 'web_push' when 'whatsapp' then 'whatsapp'
                          else case when p_provider in ('gmail', 'resend') then p_provider else 'resend' end
           end)::public.provider,
          p_job, p_now, p_now, 'failed', 1, 0,
          left(format('%s notification %s: %s', p_channel, p_notification, coalesce(p_detail, 'failed')), 500));
end $$;

-- A run found sends due on a channel whose provider is off (security L-7): one sync_runs row per channel
-- and job per hour, status failed, shown on the Admin page. p_off: recorded as provider_off in this run
-- (added to rows_in); p_waiting: critical items waiting out provider_grace(). The first row of the hour
-- also raises a WARNING in the database log. No notification ids, titles or addresses in the note.
create or replace function delivery.note_provider_off(p_channel text, p_job text, p_off int, p_waiting int,
                                                      p_now timestamptz)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_provider public.provider := (case p_channel when 'push' then 'web_push' when 'whatsapp' then 'whatsapp'
                                                else 'resend' end)::public.provider;   -- TODO(Q-03): email
  v_id uuid;
begin
  if coalesce(p_off, 0) + coalesce(p_waiting, 0) <= 0 then
    return;
  end if;
  select s.id into v_id from public.sync_runs s
  where s.provider = v_provider and s.job = p_job and s.status = 'failed' and s.error like 'provider_off:%'
    and s.started_at > p_now - interval '1 hour' and s.started_at <= p_now
  order by s.started_at desc
  limit 1
  for update;
  if v_id is not null then
    update public.sync_runs set finished_at = p_now, rows_in = coalesce(rows_in, 0) + coalesce(p_off, 0)
    where id = v_id;
    return;
  end if;
  insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
  values (v_provider, p_job, p_now, p_now, 'failed', coalesce(p_off, 0), 0,
          format('provider_off: %s sends fell due but the %s function has no live provider for %s (it needs '
                 'LIVE_CALLS=1, an https APP_URL and the channel''s secrets). Critical items wait %s minutes, '
                 'then they and all others are recorded as provider_off and never sent. rows_in counts them.',
                 p_channel, p_job, p_channel, extract(epoch from delivery.provider_grace())::int / 60));
  raise warning 'delivery: % sends are due but the % function has no live % provider (sync_runs row written)',
    p_channel, p_job, p_channel;
end $$;

-- ---- C6. Claim: what dispatch sends now -----------------------------------------------------------------
-- Looks at notifications from the last 7 days with a channel still open and due, decides each channel
-- (C4): skips are written at once, holds get *_next_at = when to look again, sends are claimed
-- ('sending', attempt + 1, lease) and returned. Rows another run has locked are skipped (skip locked), so
-- two runs never claim the same row. A claim whose lease ran out on the last attempt becomes failed.
-- p_live: the channels the calling function has a live provider for (QA D1). A send that is due on any
-- other channel is never claimed: it becomes provider_off for good (never stamped, and never sent later
-- when a provider is switched on, so nobody gets a burst of old messages). Critical items first wait
-- provider_grace() (30 minutes from when they fell due) for a provider set late, looked at again every
-- minute, then become provider_off too (security L-7). A run that meets either writes one sync_runs row
-- per channel per hour (delivery.note_provider_off). Tests call this with the default, every channel,
-- and report mock results themselves; the edge function passes its real list through
-- public.dispatch_claim.
create or replace function delivery.claim(p_now timestamptz, p_limit int,
                                          p_live text[] default array['push', 'email', 'whatsapp'])
  returns table (notification_id uuid, channel text, attempt int, recipient_id uuid, kind text,
                 priority public.notif_priority, title text, link text, email text, display_name text,
                 phone text, subscriptions jsonb)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  n public.notifications;
  c text;
  v_state public.delivery_state;
  v_sent timestamptz;
  v_next timestamptz;
  v_attempts int;
  p record;
  v_rows int := 0;
  v_live boolean;
  v_off jsonb := '{}'::jsonb;    -- channel -> sends recorded provider_off in this run
  v_wait jsonb := '{}'::jsonb;   -- channel -> critical sends waiting for a provider
begin
  for n in
    select x.* from public.notifications x
    where x.created_at > p_now - interval '7 days' and x.created_at <= p_now
      and ((x.push_sent_at is null and (x.push_state is null or x.push_state in ('waiting', 'sending'))
            and (x.push_next_at is null or x.push_next_at <= p_now))
        or (x.kind <> 'digest' and x.email_sent_at is null
            and (x.email_state is null or x.email_state in ('waiting', 'sending'))
            and (x.email_next_at is null or x.email_next_at <= p_now))
        or (x.whatsapp_sent_at is null and (x.whatsapp_state is null or x.whatsapp_state in ('waiting', 'sending'))
            and (x.whatsapp_next_at is null or x.whatsapp_next_at <= p_now)))
    order by x.created_at, x.id
    limit greatest(coalesce(p_limit, 100), 1)
    for update of x skip locked
  loop
    foreach c in array array['push', 'email', 'whatsapp'] loop
      continue when c = 'email' and n.kind = 'digest';
      v_state := case c when 'push' then n.push_state when 'email' then n.email_state else n.whatsapp_state end;
      v_sent := case c when 'push' then n.push_sent_at when 'email' then n.email_sent_at else n.whatsapp_sent_at end;
      v_next := case c when 'push' then n.push_next_at when 'email' then n.email_next_at else n.whatsapp_next_at end;
      v_attempts := case c when 'push' then n.push_attempts when 'email' then n.email_attempts else n.whatsapp_attempts end;
      continue when v_sent is not null or v_state in ('sent', 'skipped', 'failed', 'provider_off')
                    or (v_next is not null and v_next > p_now);

      if v_state = 'sending' and v_attempts >= delivery.max_attempts() then
        -- The last try's run never reported: give up rather than risk a second send.
        select 'fail'::text as o_action, 'no_result'::text as o_detail, null::timestamptz as o_due into p;
      else
        select * into p from delivery.plan(n, c, p_now);
      end if;

      v_live := coalesce(c = any (p_live), false);
      if p.o_action = 'send' and not v_live and n.priority = 'critical'
         and p_now < coalesce(p.o_due, n.created_at) + delivery.provider_grace() then
        -- Wait for a provider set late: look again in a minute (state unchanged).
        if c = 'push' then
          update public.notifications set push_detail = 'provider_wait', push_next_at = p_now + interval '1 minute'
          where id = n.id;
        elsif c = 'email' then
          update public.notifications set email_detail = 'provider_wait', email_next_at = p_now + interval '1 minute'
          where id = n.id;
        else
          update public.notifications set whatsapp_detail = 'provider_wait', whatsapp_next_at = p_now + interval '1 minute'
          where id = n.id;
        end if;
        v_wait := jsonb_set(v_wait, array[c], to_jsonb(coalesce((v_wait ->> c)::int, 0) + 1));
      elsif p.o_action = 'send' and not v_live then
        v_off := jsonb_set(v_off, array[c], to_jsonb(coalesce((v_off ->> c)::int, 0) + 1));
        if c = 'push' then
          update public.notifications set push_state = 'provider_off', push_detail = 'provider_off',
                 push_next_at = null where id = n.id;
        elsif c = 'email' then
          update public.notifications set email_state = 'provider_off', email_detail = 'provider_off',
                 email_next_at = null where id = n.id;
        else
          update public.notifications set whatsapp_state = 'provider_off', whatsapp_detail = 'provider_off',
                 whatsapp_next_at = null where id = n.id;
        end if;
      elsif p.o_action = 'send' then
        v_attempts := v_attempts + 1;
        if c = 'push' then
          update public.notifications set push_state = 'sending', push_attempts = v_attempts,
                 push_next_at = p_now + delivery.lease() where id = n.id;
        elsif c = 'email' then
          update public.notifications set email_state = 'sending', email_attempts = v_attempts,
                 email_next_at = p_now + delivery.lease() where id = n.id;
        else
          update public.notifications set whatsapp_state = 'sending', whatsapp_attempts = v_attempts,
                 whatsapp_next_at = p_now + delivery.lease() where id = n.id;
        end if;
        notification_id := n.id;
        channel := c;
        attempt := v_attempts;
        recipient_id := n.recipient_id;
        kind := n.kind;
        priority := n.priority;
        title := n.title;
        link := n.link_path || coalesce('?' || nullif(n.link_query, ''), '');
        select pp.work_email::text, coalesce(pp.display_name, pp.full_name),
               case when c = 'whatsapp' then pp.work_phone end
          into email, display_name, phone
        from public.people pp where pp.id = n.recipient_id;
        if c <> 'email' then email := null; end if;
        subscriptions := case when c = 'push' then (
            select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)
                                      order by s.created_at), '[]'::jsonb)
            from public.push_subscriptions s where s.person_id = n.recipient_id and s.expired_at is null) end;
        v_rows := v_rows + 1;
        return next;
      elsif p.o_action = 'hold' then
        -- Look again when it is due; a retry that is held keeps its state (waiting).
        if c = 'push' then
          update public.notifications set push_next_at = p.o_due where id = n.id;
        elsif c = 'email' then
          update public.notifications set email_next_at = p.o_due where id = n.id;
        else
          update public.notifications set whatsapp_next_at = p.o_due where id = n.id;
        end if;
      else
        -- skip (or fail when the last lease ran out)
        if c = 'push' then
          update public.notifications set push_state = case when p.o_action = 'fail' then 'failed' else 'skipped' end::public.delivery_state,
                 push_detail = p.o_detail, push_next_at = null where id = n.id;
        elsif c = 'email' then
          update public.notifications set email_state = case when p.o_action = 'fail' then 'failed' else 'skipped' end::public.delivery_state,
                 email_detail = p.o_detail, email_next_at = null where id = n.id;
        else
          update public.notifications set whatsapp_state = case when p.o_action = 'fail' then 'failed' else 'skipped' end::public.delivery_state,
                 whatsapp_detail = p.o_detail, whatsapp_next_at = null where id = n.id;
        end if;
        if p.o_action = 'fail' then
          perform delivery.log_failure(c, 'dispatch', n.id, p.o_detail, p_now);
        end if;
      end if;
    end loop;
  end loop;
  foreach c in array array['push', 'email', 'whatsapp'] loop
    perform delivery.note_provider_off(c, 'dispatch', (v_off ->> c)::int, (v_wait ->> c)::int, p_now);
  end loop;
end $$;

-- ---- C7. Report: the result of each claimed send ----------------------------------------------------
-- p_results: [{notification_id, channel, attempt, ok, detail?, retry?, gone?: [endpoint, ...], provider?}].
-- Applied only while that channel is still 'sending' with the same attempt (the claim it answers).
--   ok              -> sent, *_sent_at stamped (detail 'mock' when a mock adapter "sent" it)
--   not ok, retry   -> waiting until now + backoff(attempt), while attempts < max_attempts()
--   otherwise       -> failed, and a sync_runs row with the error
-- gone: push endpoints the push service answered 404 or 410 for; they get expired_at (never deleted:
-- G-17; the housekeeping job decides about old rows). Returns the number of results applied.
-- provider: who sent it (web_push, gmail, resend). On success it becomes the detail, so a screen that says
-- "emailed" can say by whom. p_strict (public.dispatch_report, the edge functions' only way in): a success
-- counts only with a live provider for its channel (push: web_push; email: gmail or resend; WhatsApp:
-- none until P3, TODO(Q-27)); any other success, and a result with detail provider_off, becomes
-- provider_off: never stamped, no sync_runs row (QA D1: the "sent" stamp cannot be faked by a mock).
create or replace function delivery.report(p_results jsonb, p_now timestamptz, p_job text default 'dispatch',
                                           p_strict boolean default false)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  v_id uuid;
  v_channel text;
  v_attempt int;
  v_ok boolean;
  v_retry boolean;
  v_detail text;
  v_provider text;
  v_state public.delivery_state;
  v_recipient uuid;
  v_hit int;
  v_n int := 0;
begin
  if p_results is null or jsonb_typeof(p_results) <> 'array' then
    return 0;
  end if;
  for r in select * from jsonb_array_elements(p_results) loop
    begin
      v_id := (r ->> 'notification_id')::uuid;
      v_channel := r ->> 'channel';
      v_attempt := (r ->> 'attempt')::int;
      v_ok := coalesce((r ->> 'ok')::boolean, false);
      v_retry := coalesce((r ->> 'retry')::boolean, false);
    exception when others then
      continue;   -- a malformed entry changes nothing
    end;
    -- Every test below is null-safe (QA D4): a missing or malformed value never counts as a match.
    continue when v_id is null or v_attempt is null or v_channel is null
                  or v_channel not in ('push', 'email', 'whatsapp');
    v_detail := left(nullif(regexp_replace(coalesce(r ->> 'detail', ''), '[^a-z0-9_:.-]', '', 'g'), ''), 60);
    v_provider := r ->> 'provider';
    v_provider := case when coalesce(v_provider ~ '^[a-z_]{1,20}$', false) then v_provider end;
    if v_ok and p_strict and not (case v_channel
                                    when 'push' then coalesce(v_provider = 'web_push', false)
                                    when 'email' then coalesce(v_provider in ('gmail', 'resend'), false)
                                    else false end) then
      v_ok := false;
      v_retry := false;
      v_detail := 'provider_off';
    end if;
    if v_ok then
      v_detail := coalesce(v_detail, v_provider);
    end if;
    v_state := case when v_ok then 'sent'
                    when v_detail = 'provider_off' then 'provider_off'
                    when v_retry and v_attempt < delivery.max_attempts() then 'waiting'
                    else 'failed' end;
    if v_channel = 'push' then
      update public.notifications set push_state = v_state, push_detail = v_detail,
             push_sent_at = case when v_ok then p_now end,
             push_next_at = case when v_state = 'waiting' then p_now + delivery.backoff(v_attempt) end
      where id = v_id and push_state = 'sending' and push_attempts = v_attempt and push_sent_at is null
      returning recipient_id into v_recipient;
    elsif v_channel = 'email' then
      update public.notifications set email_state = v_state, email_detail = v_detail,
             email_sent_at = case when v_ok then p_now end,
             email_next_at = case when v_state = 'waiting' then p_now + delivery.backoff(v_attempt) end
      where id = v_id and email_state = 'sending' and email_attempts = v_attempt and email_sent_at is null
      returning recipient_id into v_recipient;
    elsif v_channel = 'whatsapp' then
      update public.notifications set whatsapp_state = v_state, whatsapp_detail = v_detail,
             whatsapp_sent_at = case when v_ok then p_now end,
             whatsapp_next_at = case when v_state = 'waiting' then p_now + delivery.backoff(v_attempt) end
      where id = v_id and whatsapp_state = 'sending' and whatsapp_attempts = v_attempt and whatsapp_sent_at is null
      returning recipient_id into v_recipient;
    else
      continue;
    end if;
    get diagnostics v_hit = row_count;
    continue when v_hit = 0;
    v_n := v_n + 1;
    if v_state = 'failed' then
      perform delivery.log_failure(v_channel, p_job, v_id, v_detail, p_now, v_provider);
    end if;
    if v_channel = 'push' and jsonb_typeof(r -> 'gone') = 'array' then
      update public.push_subscriptions s set expired_at = p_now
      where s.person_id = v_recipient and s.expired_at is null
        and s.endpoint in (select jsonb_array_elements_text(r -> 'gone'));
    end if;
  end loop;
  return v_n;
end $$;

-- ---- C8. The digest (docs/03 §6: "Digest at 09:00") ---------------------------------------------------
-- What is waiting for a person: remarks assigned to them that wait for them (open or reopened), their
-- remarks marked done that wait for their check, their overdue tasks, alerts they own that are open or
-- acknowledged, and work waiting for their review. Only items assigned to or owned by the person, the
-- same labels their notifications carry; alerts show the rule's name and the record (alerts.title),
-- never alerts.detail, which may hold figures (docs/08 Email: no fees or figures in email). At most 10
-- items per section; each section has its full count.
-- Held back (QA D5): notifications a send cap skipped (rate_limited, actor_limited) that are still unread
-- and that no sent digest has listed yet, whatever their age (a Friday afternoon burst reaches Monday's
-- digest, or the one after a holiday or leave). digest_claim marks the items it lists with the digest
-- (held_back_digest_id); an item counts as listed once that digest's email is sent, so a digest that
-- failed or was never sent lists them again next time. Newest first; the 10 listed are the 10 marked.
create or replace function delivery.held_back(p_person uuid, p_now timestamptz)
  returns table (id uuid, created_at timestamptz, label text, link text, rn bigint, total bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, m.created_at, m.title, m.link_path || coalesce('?' || nullif(m.link_query, ''), ''),
         row_number() over (order by m.created_at desc, m.id), count(*) over ()
  from public.notifications m
  where m.recipient_id = p_person and m.kind <> 'digest' and m.created_at <= p_now
    -- (in a where clause a null test excludes the row; written as in the partial index below)
    and m.read_at is null and m.done_at is null
    and (m.push_detail in ('rate_limited', 'actor_limited') or m.email_detail in ('rate_limited', 'actor_limited')
         or m.whatsapp_detail in ('rate_limited', 'actor_limited'))
    and not exists (select 1 from public.notifications d
                    where d.id = m.held_back_digest_id and d.email_sent_at <= p_now)
    and (m.thread_id is null or exists (
          select 1 from public.threads t
          where t.id = m.thread_id and threads.person_sees(p_person, t.record_type, t.record_id, t.page_key)))
$$;

create or replace function delivery.digest_items(p_person uuid, p_now timestamptz) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_sections jsonb := '[]'::jsonb;
  v_items jsonb;
  v_count int;
begin
  -- remarks waiting for me
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'link', x.link, 'overdue', x.overdue)
                            order by x.overdue desc, x.due_at nulls last, x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select t.id, t.due_at, t.record_label as label,
               coalesce((threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_link_path, '/inbox')
                 || '?thread=' || t.id as link,
               coalesce(t.due_at < p_now, false) as overdue,
               row_number() over (order by (t.due_at < p_now) desc nulls last, t.due_at nulls last, t.id) as rn
        from public.threads t
        where t.assignee_id = p_person and t.type <> 'note' and t.status in ('open', 'reopened')
          and threads.person_sees(p_person, t.record_type, t.record_id, t.page_key)) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'remarks_waiting', 'count', v_count, 'items', v_items);
  end if;

  -- my remarks marked done, waiting for my check
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'link', x.link, 'overdue', false)
                            order by x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select t.id, t.record_label as label,
               coalesce((threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_link_path, '/inbox')
                 || '?thread=' || t.id as link,
               row_number() over (order by t.id) as rn
        from public.threads t
        join public.thread_participants tp on tp.thread_id = t.id and tp.person_id = p_person and tp.role = 'raiser'
        where t.status = 'done_check'
          and threads.person_sees(p_person, t.record_type, t.record_id, t.page_key)) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'remarks_to_check', 'count', v_count, 'items', v_items);
  end if;

  -- my overdue tasks
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'link', x.link, 'overdue', true)
                            order by x.due_at, x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select k.id, k.due_at, k.key || ' · ' || k.title as label, '/tasks/' || k.key as link,
               row_number() over (order by k.due_at, k.id) as rn
        from public.tasks k
        where k.assignee_id = p_person and k.due_at < p_now
          and k.status not in ('draft', 'approved', 'closed', 'cancelled')) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'tasks_overdue', 'count', v_count, 'items', v_items);
  end if;

  -- alerts I own
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'link', x.link, 'overdue', false)
                            order by x.first_seen_at, x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select a.id, a.first_seen_at, coalesce(r.name, a.rule_code) || ' · ' || a.title as label,
               a.link_path || coalesce('?' || nullif(a.link_query, ''), '?alert=' || a.id) as link,
               row_number() over (order by a.first_seen_at, a.id) as rn
        from public.alerts a
        left join public.alert_rules r on r.code = a.rule_code
        where a.owner_id = p_person and a.state in ('open', 'acknowledged')) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'alerts', 'count', v_count, 'items', v_items);
  end if;

  -- work waiting for my review
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'link', x.link, 'overdue', false)
                            order by x.submitted_at nulls last, x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select k.id, k.submitted_at, k.key || ' · ' || k.title as label, '/tasks/' || k.key as link,
               row_number() over (order by k.submitted_at nulls last, k.id) as rn
        from public.tasks k
        where k.reviewer_id = p_person and k.status in ('submitted', 'under_review')) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'reviews_waiting', 'count', v_count, 'items', v_items);
  end if;

  -- notifications a send cap held back, not yet in a sent digest (delivery.held_back: security M-1, QA D5)
  select coalesce(max(h.total), 0)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', h.label, 'link', h.link, 'overdue', false)
                            order by h.rn) filter (where h.rn <= 10), '[]')
    into v_count, v_items
  from delivery.held_back(p_person, p_now) h;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'held_back', 'count', v_count, 'items', v_items);
  end if;

  return v_sections;
end $$;

-- The digest's one line in the bell, e.g. "Your morning digest: 2 remarks waiting, 1 overdue task".
create or replace function delivery.digest_title(p_sections jsonb) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select 'Your morning digest: ' || string_agg(
           (s ->> 'count') || ' ' || case s ->> 'key'
             when 'remarks_waiting' then case when (s ->> 'count')::int = 1 then 'remark waiting' else 'remarks waiting' end
             when 'remarks_to_check' then case when (s ->> 'count')::int = 1 then 'remark to check' else 'remarks to check' end
             when 'tasks_overdue' then case when (s ->> 'count')::int = 1 then 'overdue task' else 'overdue tasks' end
             when 'alerts' then case when (s ->> 'count')::int = 1 then 'alert' else 'alerts' end
             when 'held_back' then case when (s ->> 'count')::int = 1 then 'notification held back' else 'notifications held back' end
             else case when (s ->> 'count')::int = 1 then 'review waiting' else 'reviews waiting' end
           end, ', ' order by o)
  from jsonb_array_elements(p_sections) with ordinality as e(s, o);
$$;

-- The person turned the digest off (notification_preferences, kind digest, email false; the kind can be
-- muted: spec, docs/03 §6 Muting). QA D2.
create or replace function delivery.digest_muted(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.notification_preferences np
                 where np.person_id = p_person and np.kind = 'digest' and np.email is false) $$;

-- Marks the held-back items a digest lists (the same 10 as digest_items shows) with that digest (QA D5).
create or replace function delivery.mark_held_back(p_person uuid, p_digest uuid, p_now timestamptz) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.notifications m set held_back_digest_id = p_digest
  from delivery.held_back(p_person, p_now) h
  where m.id = h.id and h.rn <= 10 and m.held_back_digest_id is distinct from p_digest $$;

-- Claim the digests due now: retries of today's digests first, then new ones. A new digest is due for a
-- person who can receive (delivery.can_receive), has not muted it, has a work email, on their working
-- day (work.is_working_day), from their digest time until digest_window() later, once per IST day, when
-- there is something to list (docs/03 §6: it is skipped when there is nothing). The digest notification
-- is written at once (in-app record, one per day by notifications_digest_once_idx) with its email
-- claimed, and the held-back items it lists are marked with it (QA D5); the edge function sends it and
-- reports through dispatch_report. Items are computed now, also for a retry.
-- p_email_live false (the function has no live email provider, security L-7): nothing is claimed. Due
-- retries become provider_off; due new digests are written in-app with email provider_off (so a person
-- is counted once a day, and their held-back items wait for the next sent digest); a sync_runs row
-- says so (delivery.note_provider_off).
create or replace function delivery.digest_claim(p_now timestamptz, p_limit int, p_email_live boolean default true)
  returns table (notification_id uuid, attempt int, recipient_id uuid, email text, display_name text,
                 digest_date date, title text, sections jsonb)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_tz text := work.time_zone();
  v_day date := (p_now at time zone v_tz)::date;
  v_time time := (p_now at time zone v_tz)::time;
  v_limit int := greatest(coalesce(p_limit, 50), 1);
  v_live boolean := coalesce(p_email_live, false);
  v_off int := 0;
  v_sections jsonb;
  v_id uuid;
  n record;
  p record;
begin
  -- 1. today's digests: retries and runs that never reported (yesterday's are not sent late)
  for n in
    select x.id, x.recipient_id, x.email_state, x.email_attempts, x.group_key
    from public.notifications x
    where x.kind = 'digest' and x.group_key = 'digest:' || v_day and x.created_at <= p_now
      and x.email_sent_at is null and x.email_state in ('waiting', 'sending')
      and x.email_next_at <= p_now
    order by x.created_at, x.id
    limit v_limit
    for update of x skip locked
  loop
    if n.email_attempts >= delivery.max_attempts() then
      update public.notifications set email_state = 'failed', email_detail = 'no_result', email_next_at = null
      where id = n.id;
      perform delivery.log_failure('email', 'digest', n.id, 'no_result', p_now);
      continue;
    end if;
    v_sections := delivery.digest_items(n.recipient_id, p_now);
    if not delivery.can_receive(n.recipient_id, p_now) or jsonb_array_length(v_sections) = 0
       or delivery.digest_muted(n.recipient_id) then
      update public.notifications set email_state = 'skipped',
             email_detail = case when not delivery.can_receive(n.recipient_id, p_now) then 'no_access'
                                 when delivery.digest_muted(n.recipient_id) then 'muted' else 'nothing' end,
             email_next_at = null
      where id = n.id;
      continue;
    end if;
    if not v_live then
      update public.notifications set email_state = 'provider_off', email_detail = 'provider_off', email_next_at = null
      where id = n.id;
      v_off := v_off + 1;
      continue;
    end if;
    update public.notifications set email_state = 'sending', email_attempts = n.email_attempts + 1,
           email_next_at = p_now + delivery.lease()
    where id = n.id;
    perform delivery.mark_held_back(n.recipient_id, n.id, p_now);
    notification_id := n.id;
    attempt := n.email_attempts + 1;
    recipient_id := n.recipient_id;
    select pp.work_email::text, coalesce(pp.display_name, pp.full_name) into email, display_name
    from public.people pp where pp.id = n.recipient_id;
    digest_date := substr(n.group_key, 8)::date;
    title := left(delivery.digest_title(v_sections), 200);
    sections := v_sections;
    v_limit := v_limit - 1;
    return next;
  end loop;

  -- 2. new digests
  for p in
    select pp.id, pp.work_email::text as work_email, coalesce(pp.display_name, pp.full_name) as name
    from public.people pp
    where v_limit > 0 and pp.work_email is not null and pp.auth_user_id is not null
      and delivery.can_receive(pp.id, p_now)
      and not delivery.digest_muted(pp.id)
      and work.is_working_day(v_day, pp.id)
      and v_time >= delivery.digest_time(pp.id)
      and (v_day + v_time) < (v_day + delivery.digest_time(pp.id)) + delivery.digest_window()
      and not exists (select 1 from public.notifications d
                      where d.recipient_id = pp.id and d.kind = 'digest' and d.group_key = 'digest:' || v_day)
    order by pp.id
  loop
    exit when v_limit <= 0;
    v_sections := delivery.digest_items(p.id, p_now);
    continue when jsonb_array_length(v_sections) = 0;
    insert into public.notifications as d (recipient_id, kind, reason, title, link_path, priority, group_key,
                                           email_state, email_attempts, email_next_at, email_detail, created_at)
    values (p.id, 'digest', 'digest', left(delivery.digest_title(v_sections), 200), '/inbox', 'low',
            'digest:' || v_day,
            case when v_live then 'sending' else 'provider_off' end::public.delivery_state,
            case when v_live then 1 else 0 end,
            case when v_live then p_now + delivery.lease() end,
            case when v_live then null else 'provider_off' end,
            p_now)
    on conflict (recipient_id, group_key) where kind = 'digest' do nothing
    returning d.id into v_id;
    continue when v_id is null;   -- another run wrote it first
    if not v_live then
      v_off := v_off + 1;
      continue;
    end if;
    perform delivery.mark_held_back(p.id, v_id, p_now);
    notification_id := v_id;
    attempt := 1;
    recipient_id := p.id;
    email := p.work_email;
    display_name := p.name;
    digest_date := v_day;
    title := left(delivery.digest_title(v_sections), 200);
    sections := v_sections;
    v_limit := v_limit - 1;
    return next;
  end loop;
  perform delivery.note_provider_off('email', 'digest', v_off, 0, p_now);
end $$;

revoke all on all functions in schema delivery from public, anon, authenticated, service_role;

-- =====================================================================================================
-- D. RPCs for the edge functions (service_role only; they always use now())
-- =====================================================================================================
-- p_channels: the channels the function has a live provider for (no default: a caller that does not say
-- gets an error, not a silent provider_off). Unknown names are dropped.
create or replace function public.dispatch_claim(p_channels text[], p_limit int default 100)
  returns table (notification_id uuid, channel text, attempt int, recipient_id uuid, kind text,
                 priority public.notif_priority, title text, link text, email text, display_name text,
                 phone text, subscriptions jsonb)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from delivery.claim(now(), least(greatest(coalesce(p_limit, 100), 1), 500),
                               array(select distinct c from unnest(coalesce(p_channels, '{}'::text[])) c
                                     where c in ('push', 'email', 'whatsapp')));
$$;
comment on function public.dispatch_claim(text[], int) is
  'P1-T12 dispatch: claims the push, email and WhatsApp sends due now on the channels named in p_channels (quiet hours, delays, preferences and caps decided in delivery.plan); due sends on other channels become provider_off. service_role only.';

create or replace function public.dispatch_report(p_results jsonb, p_job text default 'dispatch')
  returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  select delivery.report(p_results, now(), case when p_job = 'digest' then 'digest' else 'dispatch' end, true);
$$;
comment on function public.dispatch_report(jsonb, text) is
  'P1-T12 dispatch and digest: applies send results to the claims they answer (stamps *_sent_at only for a live provider, schedules a retry, or fails with a sync_runs row). service_role only.';

-- p_email_live: whether the function has a live email provider. False: nothing is claimed; the digests
-- due now are recorded provider_off with a sync_runs row (security L-7).
create or replace function public.digest_claim(p_limit int default 50, p_email_live boolean default true)
  returns table (notification_id uuid, attempt int, recipient_id uuid, email text, display_name text,
                 digest_date date, title text, sections jsonb)
  language sql volatile security definer set search_path = public, pg_temp as $$
  select * from delivery.digest_claim(now(), least(greatest(coalesce(p_limit, 50), 1), 200),
                                      coalesce(p_email_live, false));
$$;
comment on function public.digest_claim(int, boolean) is
  'P1-T12 digest: writes and claims the morning digests due now (one a day per person, skipped when there is nothing). With p_email_live false nothing is claimed and the due digests are recorded provider_off. service_role only.';

revoke all on function public.dispatch_claim(text[], int), public.dispatch_report(jsonb, text), public.digest_claim(int, boolean)
  from public, anon, authenticated;
grant execute on function public.dispatch_claim(text[], int), public.dispatch_report(jsonb, text), public.digest_claim(int, boolean)
  to service_role;

-- =====================================================================================================
-- E. Calling an edge function from SQL (pg_cron -> pg_net -> edge function, docs/07 §3)
-- =====================================================================================================
-- POSTs {} to <kiganto_functions_url>/<name> with the header x-cron-secret: <kiganto_cron_secret>, both
-- read from Vault at call time. pg_net sends it after the calling transaction commits and does not wait
-- for the answer; the edge function stamps what it handles and writes sync_runs for failures. Only the
-- functions listed here can be called. Returns the pg_net request id, or null when a secret is missing.
create or replace function private.call_edge_function(p_name text) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
begin
  if p_name is null or p_name not in ('dispatch', 'digest') then
    raise exception 'call_edge_function: % is not a scheduled edge function', coalesce(p_name, 'null')
      using errcode = '22023';
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  -- https only: the request carries the cron secret (security L-5).
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'call_edge_function(%): Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent', p_name;
    return null;
  end if;
  return net.http_post(
    url := rtrim(v_url, '/') || '/' || p_name,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 60000);
end $$;
comment on function private.call_edge_function(text) is
  'P1-T12: pg_net POST to a scheduled edge function (dispatch, digest) with the cron secret, URL and secret from Vault (kiganto_functions_url, kiganto_cron_secret). Owner only (pg_cron).';
revoke all on function private.call_edge_function(text) from public, anon, authenticated, service_role;

-- =====================================================================================================
-- F. pg_cron jobs (UTC; IST = UTC + 5:30), on staging and production only.
-- =====================================================================================================
-- The jobs change data on their own (the hourly auto-resolve, the exit sweep), so they never run on a
-- local stack or in CI, where several test runs share one seeded database. This migration creates the
-- schedule function and schedules the jobs only when the database setting app.environment is staging
-- or production (P1-T23 sets it: alter database postgres set app.environment = 'staging'). Anywhere
-- else it schedules nothing and says so in a NOTICE. The jobs can be scheduled later, on a database
-- whose app.environment is staging or production, with:
--     select private.schedule_kiganto_jobs();
-- It is idempotent (cron.schedule with a name replaces the job of that name) and returns the number of
-- kiganto-* jobs. Only postgres can run it (security L-2): the app.environment check is a guard against
-- scheduling on the wrong stack, not a security boundary (a caller can set the setting first). Jobs whose functions are not built yet (alerts.run, kpi.compute_all, syncs,
-- housekeeping) are added here by the tasks that build them.
create or replace function private.schedule_kiganto_jobs()
  returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') then
    raise exception 'kiganto cron jobs run only on staging or production (app.environment is %)', v_env
      using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-dispatch', '* * * * *', $j$select private.call_edge_function('dispatch')$j$);
  -- Every 15 minutes: the digest goes out at each person's digest time (default 09:00 IST, Q-40).
  perform cron.schedule('kiganto-digest', '*/15 * * * *', $j$select private.call_edge_function('digest')$j$);
  -- Hourly (docs/02): done-check remarks with no answer for 3 working days resolve (P1-T09).
  perform cron.schedule('kiganto-threads-auto-resolve', '7 * * * *', $j$select threads.auto_resolve()$j$);
  -- Hourly at :02 IST: ends the sessions of people who exited or whose exit_on passed at IST midnight
  -- (P1-T06 decision 5; P1-T06 security: the sweep frequency is this cron's).
  perform cron.schedule('kiganto-revoke-exited-sessions', '32 * * * *',
                        $j$select count(*) from public.revoke_exited_sessions()$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    -- A stack that ran the first version of this migration had the jobs: take them away again.
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'kiganto-%';
    raise notice 'kiganto cron jobs not scheduled: app.environment is % (only staging or production run them). On staging: select private.schedule_kiganto_jobs();', v_env;
  end if;
end $$;
