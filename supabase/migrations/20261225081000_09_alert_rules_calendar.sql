-- P2-T08 (2 of 3): the meeting_conflict alert (docs/02 F16, spec A("meeting_conflict")), in P1-T13's engine.
--
-- A person is a required participant in two scheduled meetings that overlap, or in one that overlaps a
-- busy time from their Google Calendar. "The person and both organisers" may not all see both meetings,
-- so each gets their own alert on a record they can see:
--   meeting_conflict:<clash>                the person
--   meeting_conflict:<clash>:org:<who>      each organiser, on their own meeting
--   meeting_conflict:<clash>:sales          Head of Sales, for a client call still clashing after
--                                           1 working day (the spec's escalation; it gives no time)
-- <clash> is a hash: everyone on a meeting may read its alerts, and the key must not give them the id of the
-- other meeting, nor say that the clash is a private Google Calendar time (security L-1). For such a time the
-- hash takes in the id of the person's first calendar_busy row, which only that person can read.
-- The text names the person and the times only, never the other meeting.
-- The Head of Sales is a hit of the rule and not a ladder step: a ladder step cannot be limited to client
-- calls, and an escalated alert is shown to the people the step names.
create or replace function alerts.registry_calendar()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('meeting_conflict', '15m', '{}'::text[], '[]'::jsonb,
          'Cleared: a meeting moved or was cancelled, or the person declined.');
$$;
comment on function alerts.registry_calendar() is 'The calendar rule (P2-T08): meeting_conflict.';

create or replace function alerts.rule_meeting_conflict(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with att as (
    select mp.person_id, m.id, m.kind, m.starts_at, m.ends_at, m.organizer_id, m.brand_id, m.created_at
    from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id
    where mp.person_id is not null and mp.required and mp.removed_at is null and mp.response is distinct from 'declined'
      and m.status = 'scheduled' and m.ends_at > p_now and auth_hooks.person_has_access(mp.person_id)
  ), clash as (
    -- a: the meeting the person's alert sits on (a client call first, then the one booked later).
    select a.person_id, a.id as a_id, a.kind as a_kind, a.organizer_id as a_org, a.brand_id as a_brand,
           b.id as b_id, b.organizer_id as b_org, b.brand_id as b_brand,
           greatest(a.starts_at, b.starts_at) as from_at, least(a.ends_at, b.ends_at) as to_at,
           'meeting_conflict:' || md5(a.person_id || ':' || least(a.id, b.id) || ':' || greatest(a.id, b.id)) as k
    from att a join att b on b.person_id = a.person_id and b.id <> a.id
                         and b.starts_at < a.ends_at and b.ends_at > a.starts_at
    where (a.kind = 'client_call', a.created_at, a.id) > (b.kind = 'client_call', b.created_at, b.id)
    union all
    select a.person_id, a.id, a.kind, a.organizer_id, a.brand_id, null, null, null,
           min(greatest(a.starts_at, c.starts_at)), max(least(a.ends_at, c.ends_at)),
           'meeting_conflict:' || md5(a.person_id || ':' || a.id || ':'
             || (select f.id from public.calendar_busy f where f.person_id = a.person_id order by f.created_at, f.id limit 1))
    from att a join public.calendar_busy c on c.person_id = a.person_id and c.cleared_at is null
                                          and c.starts_at < a.ends_at and c.ends_at > a.starts_at
    where c.ends_at > p_now
    group by a.person_id, a.id, a.kind, a.organizer_id, a.brand_id
  ), told as (
    select c.k, c.person_id as owner_id, c.a_id as meeting_id, c.a_brand as brand_id, c.person_id, c.from_at, c.to_at from clash c
    union all
    select c.k || ':org:' || c.a_org, c.a_org, c.a_id, c.a_brand, c.person_id, c.from_at, c.to_at from clash c
    where c.a_org is distinct from c.person_id
    union all
    select c.k || ':org:' || c.b_org, c.b_org, c.b_id, c.b_brand, c.person_id, c.from_at, c.to_at from clash c
    where c.b_org is distinct from c.person_id and c.b_org is distinct from c.a_org
    union all
    select c.k || ':sales', s.id, c.a_id, c.a_brand, c.person_id, c.from_at, c.to_at
    from clash c cross join lateral (select setup.holder('sales_head') as id) s
    where c.a_kind = 'client_call' and s.id is distinct from c.person_id and s.id is distinct from c.a_org
      and s.id is distinct from c.b_org
      and exists (select 1 from public.alerts x
                  where x.dedupe_key = c.k and x.state in ('open', 'acknowledged', 'snoozed')
                    and work.add_working_hours(x.first_seen_at, work.day_hours(), c.person_id) <= p_now)
  )
  select t.k, 'meeting'::text, t.meeting_id, t.owner_id, alerts.rule_severity('meeting_conflict'),
         case when t.owner_id = t.person_id then 'You are double-booked'
              else 'Double-booked: ' || alerts.name_of(t.person_id) end,
         alerts.name_of(t.person_id) || ' is busy with something else from ' || alerts.at_text(t.from_at)
           || ' to ' || alerts.at_text(t.to_at) || '. Move the meeting, or the person declines one.',
         '/calendar/' || t.meeting_id, null::text, t.brand_id, null::uuid
  from told t
  where t.owner_id is not null;
$$;

revoke all on function alerts.registry_calendar(), alerts.rule_meeting_conflict(timestamptz)
  from public, anon, authenticated, service_role;
