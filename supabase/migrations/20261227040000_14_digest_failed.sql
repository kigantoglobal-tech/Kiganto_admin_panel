-- P5 (R3-2 of orchestration/reports/P5-T01-security-db.md): a message that failed for good on every channel was in the inbox
-- only. It is in the person's next digest now, under "held back", once.
--
-- No table, column or index changes. delivery.held_back lists it, so the rest is as for what a send cap held back: 10 a
-- digest, the newest first; counted as listed when that digest was sent, so one that failed lists them again.
create function delivery.failed_messages(p_person uuid, p_now timestamptz) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id
  from public.notifications m
  cross join threads.notification_kinds() k
  left join public.notification_preferences np on np.person_id = m.recipient_id and np.kind = m.kind
  where m.recipient_id = p_person and k.kind = m.kind and m.kind <> 'digest'
    -- The bound: a digest never brings back what is older, neither on the day this goes live nor after months of failures.
    and m.created_at > p_now - interval '31 days' and m.created_at <= p_now
    and m.read_at is null and m.done_at is null and (m.snoozed_until is null or m.snoozed_until <= p_now)
    and m.push_sent_at is null and m.email_sent_at is null and m.whatsapp_sent_at is null
    -- It failed on a channel that the person has not turned off since (critical items go out whatever they turned off).
    and (m.push_state = 'failed' and (m.priority = 'critical' or np.push is not false)
         or m.email_state = 'failed' and (m.priority = 'critical' or np.email is not false)
         or m.whatsapp_state = 'failed')
    -- No other channel can still send it. delivery.claim does not look at anything older than 7 days.
    and (m.created_at <= p_now - interval '7 days'
         or m.push_state in ('failed', 'skipped', 'provider_off')
            and m.email_state in ('failed', 'skipped', 'provider_off')
            and m.whatsapp_state in ('failed', 'skipped', 'provider_off'))
    -- A remark they muted since, as threads.notify has it; an escalation whose alert is over, as delivery.plan has it.
    and not (k.can_mute and m.reason in ('reply', 'watching') and exists (
          select 1 from public.thread_participants tp
          where tp.thread_id = m.thread_id and tp.person_id = m.recipient_id and tp.muted))
    and not (m.kind = 'alert_escalated' and exists (
          select 1 from public.alerts a where a.id = m.alert_id and a.state in ('resolved', 'auto_resolved')))
    and not exists (select 1 from public.notifications d where d.id = m.held_back_digest_id and d.email_sent_at <= p_now)
  -- held_back asks for each one whether the person still sees its remark (0.6 ms), and one call of digest_claim makes 50
  -- digests in 8 seconds. After an outage the next 50 follow as these are listed.
  order by m.created_at desc, m.id
  limit 50;
$$;
comment on function delivery.failed_messages(uuid, timestamptz) is
  'P5 (R3-2): the newest 50 unread messages of the last 31 days that failed for good and went out on no channel, nor can go out any more, and that no sent digest has listed; without what the person has muted since. delivery.held_back lists them.';
revoke all on function delivery.failed_messages(uuid, timestamptz) from public, anon, authenticated, service_role;

-- As 20261227002000 left it, with the failed ones. New besides: who sees a remark is asked for what is held back only. It was
-- asked for every unread message of the person as soon as one was held back (1.2 s for 2,000 of them, now under 0.05 s).
create or replace function delivery.held_back(p_person uuid, p_now timestamptz)
  returns table (id uuid, created_at timestamptz, label text, link text, rn bigint, total bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  with held as materialized (
    select m.id, m.created_at, m.title, m.link_path, m.link_query, m.thread_id
    from public.notifications m
    where m.recipient_id = p_person and m.kind <> 'digest' and m.created_at <= p_now
      and m.read_at is null and m.done_at is null
      and m.id in (
        select x.id from public.notifications x
        where x.recipient_id = p_person and x.read_at is null and x.done_at is null
          and (x.push_detail in ('rate_limited', 'actor_limited') or x.email_detail in ('rate_limited', 'actor_limited')
               or x.whatsapp_detail in ('rate_limited', 'actor_limited'))
        union
        select h from delivery.held_escalations(p_person, p_now) h
        union
        select f from delivery.failed_messages(p_person, p_now) f)
      and not exists (select 1 from public.notifications d
                      where d.id = m.held_back_digest_id and d.email_sent_at <= p_now)
  )
  select m.id, m.created_at, m.title, m.link_path || coalesce('?' || nullif(m.link_query, ''), ''),
         row_number() over (order by m.created_at desc, m.id), count(*) over ()
  from held m
  where m.thread_id is null or exists (
          select 1 from public.threads t
          where t.id = m.thread_id and threads.person_sees(p_person, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor)))
$$;
