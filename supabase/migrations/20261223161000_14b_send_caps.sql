-- P1-T12 round 2 (security M-1): limits on what one message can make the system send.
--
--   A. At most 20 mentions per message, for every writer. P1-T09's guard (07_threads,
--      private.guard_message_write) already refuses more than 20 for a signed-in person on insert; this
--      trigger holds the same limit for every role (imports, jobs, the service role) and on update, so no
--      path can fan a message out to more people. Sorts after 20261223150000_07c (P1-T09 round 2), so it
--      sits on top of whichever 07_threads is merged.
--   B. Escalations are grouped per thread: a remark_escalation notification without a group gets
--      escalation:<thread id>. delivery.plan (14_cron C4) then sends one per thread per channel per hour
--      and lets only the newest of a run go out; the others stay in-app (and fold into the digest when a
--      cap held them back).
-- The per-recipient and per-actor send caps live in delivery.plan (14_cron C2/C4).

-- =====================================================================================================
-- A. Mention cap
-- =====================================================================================================
create or replace function private.cap_message_mentions() returns trigger
  language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if (select count(distinct m) from unnest(coalesce(new.mentions, '{}'::uuid[])) m where m is not null) > 20 then
    raise exception using errcode = '22023', message = 'A message can mention up to 20 people';
  end if;
  return new;
end $$;
comment on function private.cap_message_mentions() is
  'P1-T12 round 2 (security M-1): at most 20 distinct mentions per thread message, for every role, on insert and update.';
revoke all on function private.cap_message_mentions() from public, anon, authenticated, service_role;

-- Before-triggers fire in name order, so this runs after P1-T09's thread_messages_20_guard (which removes
-- duplicates and the author for signed-in writers). Not numbered: P1-T09's numbered triggers are pinned
-- in threads/01_shape; this one is pinned in delivery/04_caps_and_providers.
create trigger thread_messages_mention_cap before insert or update of mentions on public.thread_messages
  for each row execute function private.cap_message_mentions();

-- =====================================================================================================
-- B. Escalations grouped per thread
-- =====================================================================================================
create or replace function private.group_escalations() returns trigger
  language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if new.kind = 'remark_escalation' and new.group_key is null and new.thread_id is not null then
    new.group_key := 'escalation:' || new.thread_id::text;
  end if;
  return new;
end $$;
comment on function private.group_escalations() is
  'P1-T12 round 2 (security M-1): remark_escalation notifications are grouped per thread (group_key escalation:<thread>), so dispatch sends one per thread per channel per hour.';
revoke all on function private.group_escalations() from public, anon, authenticated, service_role;

create trigger notifications_10_group_escalations before insert on public.notifications
  for each row execute function private.group_escalations();
