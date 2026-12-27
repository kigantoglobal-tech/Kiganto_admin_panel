-- P1-T09 (2 of 2): Realtime (docs/07 §4 Realtime, docs/03 §2 and §6).
--
-- 1. Postgres Changes. The bell, toasts, badges and the open RemarkWindow listen to these tables. Realtime
--    sends a change only to subscribers whose select policy lets them read the row, so the publication
--    widens nothing:
--      notifications       recipient only (P1-T04 notifications_select)
--      threads             can_see_thread_row (07_threads)
--      thread_messages     can_see_thread
--      message_reactions   can_see_message
--    thread_participants is left out: read times and mutes change on every open and are no one else's
--    business in real time (the badge RPC reads them). alerts are P1-T13's to add.
--
-- 2. Broadcast and Presence on private channels (typing, "who is viewing" in the RemarkWindow). Supabase
--    authorises a private channel through RLS on realtime.messages, with realtime.topic() the channel
--    name. The only topics opened here are thread:<remark id>, for people who can read that remark.
--    Any other topic, and any public channel use of these names, is refused: no policy lets it through.
--    No update or delete policy (G-02): nobody changes or removes realtime messages.

alter publication supabase_realtime
  add table public.notifications, public.threads, public.thread_messages, public.message_reactions;

-- thread:<uuid> where the signed-in person can read the remark. Everything else is false.
create or replace function public.can_use_realtime_topic(p_topic text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_topic is null
     or p_topic !~ '^thread:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.can_see_thread(substr(p_topic, 8)::uuid);
end $$;
comment on function public.can_use_realtime_topic(text) is
  'Realtime private channels: only thread:<remark id>, for people who can read that remark.';
revoke all on function public.can_use_realtime_topic(text) from public, anon;
grant execute on function public.can_use_realtime_topic(text) to authenticated;

create policy thread_topics_select on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence')
         and (select public.can_use_realtime_topic((select realtime.topic()))));
create policy thread_topics_insert on realtime.messages for insert to authenticated
  with check (realtime.messages.extension in ('broadcast', 'presence')
              and (select public.can_use_realtime_topic((select realtime.topic()))));
