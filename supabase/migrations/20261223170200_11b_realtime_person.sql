-- P1-T11: a private Realtime channel per person, person:<uuid> (docs/03 §4 bell and toasts, docs/07 §4
-- Realtime; BUILD_PLAN P1-T11, from P1-T10's report: "no private Realtime topic for a person").
--
-- What it is for. The bell, the toasts, the Remarks count and the badges of remarks a person is in
-- refresh when this channel says something changed for them, instead of only on their own actions, on
-- tab focus and every 60 seconds.
--
-- 1. Who may listen. Supabase authorises a private channel through RLS on realtime.messages, with
--    realtime.topic() the channel name. person_topic_select lets a signed-in person receive Broadcast on
--    exactly person:<their own people.id> (lower-case uuid). Nobody else, and nobody signed out or exited
--    (current_person_id() is null for them). There is no insert policy for these topics: no browser can
--    send on any person channel, its own included. thread:<id> (11_realtime) is unchanged:
--    can_use_realtime_topic still refuses every person: topic, so thread_topics_insert cannot be used to
--    send on one either. No update or delete policy (G-02).
--
-- 2. What is sent. Hints only: {"what": "notifications"} or {"what": "remarks"} (realtime.send adds an
--    id). No title, body, record, person or count ever goes on the channel. The browser treats a
--    message as "read again" and reads through the REST API, where RLS decides (P1-T10 rule: payloads
--    are never content).
--
-- 3. When. Statement-level triggers with transition tables, so a fan-out of many rows sends one hint
--    per person, not one per row:
--      notifications insert                            -> each recipient ("notifications")
--      notifications update of the read state          -> each recipient ("notifications"); updates of
--        (read_at, seen_at, done_at, snoozed_until)       the delivery columns by dispatch send nothing
--      thread_messages insert                          -> each participant of those remarks ("remarks")
--      threads update                                  -> each participant of those remarks ("remarks")
--    A hint is sent with realtime.send, which never raises (it turns its own errors into a warning), so
--    a Realtime problem can never fail the write that caused it. realtime.send sets realtime.topic for
--    the rest of the transaction; private.person_hint puts the caller's value back after each send.

-- ---- 1. who may listen ----------------------------------------------------------------------------------
create or replace function public.can_join_person_topic(p_topic text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me uuid;
begin
  if p_topic is null
     or p_topic !~ '^person:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_me := public.current_person_id();
  return v_me is not null and substr(p_topic, 8)::uuid = v_me;
end $$;
comment on function public.can_join_person_topic(text) is
  'Realtime private channels: person:<people.id> (lower case), only for that signed-in person. Receive only.';
revoke all on function public.can_join_person_topic(text) from public, anon;
grant execute on function public.can_join_person_topic(text) to authenticated;

create policy person_topic_select on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast'
         and (select public.can_join_person_topic((select realtime.topic()))));

-- ---- 2. the hint ------------------------------------------------------------------------------------------
create or replace function private.person_hint(p_people uuid[], p_what text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_topic text := current_setting('realtime.topic', true);
  r uuid;
begin
  if p_what is null or p_what not in ('notifications', 'remarks') then
    raise exception 'person_hint: unknown hint %', p_what;
  end if;
  -- A database without the Realtime service's functions (a bare Postgres for tests) sends nothing.
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null then
    return;
  end if;
  for r in select distinct x from unnest(coalesce(p_people, '{}'::uuid[])) x where x is not null order by 1 loop
    perform realtime.send(jsonb_build_object('what', p_what), 'changed', 'person:' || r::text, true);
  end loop;
  -- realtime.send runs SET LOCAL realtime.topic: give the transaction its own value back.
  perform set_config('realtime.topic', coalesce(v_topic, ''), true);
end $$;
comment on function private.person_hint(uuid[], text) is
  'Sends a content-free "read again" hint on person:<id> for each person (P1-T11). Owner only.';
revoke all on function private.person_hint(uuid[], text) from public, anon, authenticated;

-- ---- 3. triggers ------------------------------------------------------------------------------------------
create or replace function private.hint_notifications_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(array(select distinct n.recipient_id from new_rows n), 'notifications');
  return null;
end $$;

create or replace function private.hint_notifications_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(
    array(select distinct n.recipient_id
          from new_rows n join old_rows o on o.id = n.id
          where n.read_at is distinct from o.read_at or n.seen_at is distinct from o.seen_at
             or n.done_at is distinct from o.done_at or n.snoozed_until is distinct from o.snoozed_until),
    'notifications');
  return null;
end $$;

create or replace function private.hint_thread_messages_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(
    array(select distinct tp.person_id from public.thread_participants tp
          where tp.thread_id in (select distinct m.thread_id from new_rows m)),
    'remarks');
  return null;
end $$;

create or replace function private.hint_threads_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.person_hint(
    array(select distinct tp.person_id from public.thread_participants tp
          where tp.thread_id in (select distinct t.id from new_rows t)),
    'remarks');
  return null;
end $$;

revoke all on function private.hint_notifications_insert() from public, anon, authenticated;
revoke all on function private.hint_notifications_update() from public, anon, authenticated;
revoke all on function private.hint_thread_messages_insert() from public, anon, authenticated;
revoke all on function private.hint_threads_update() from public, anon, authenticated;

create trigger notifications_realtime_hint_insert
  after insert on public.notifications
  referencing new table as new_rows
  for each statement execute function private.hint_notifications_insert();
create trigger notifications_realtime_hint_update
  after update on public.notifications
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.hint_notifications_update();
create trigger thread_messages_realtime_hint
  after insert on public.thread_messages
  referencing new table as new_rows
  for each statement execute function private.hint_thread_messages_insert();
create trigger threads_realtime_hint
  after update on public.threads
  referencing new table as new_rows
  for each statement execute function private.hint_threads_update();
