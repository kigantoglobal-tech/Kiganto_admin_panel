-- P2-T08 (1 of 3): meetings and the calendar (docs/02 F16, docs/08 Google Calendar and Meet, Q-20).
--
--   A. Spec columns and table (spec/spec.py, G-03): meetings.conflict_reason, gcal_synced_at, gcal_error;
--      meeting_participants.removed_at and gcal_response; calendar_busy (times only, never a title or a guest).
--   B. A person taken off a meeting no longer reads it (removed_at in the two visibility helpers).
--   C. Triggers: the rules of a meeting, its people, and what they are told (meeting_invite).
--   D. public.meeting_conflicts: who is busy, and when. A meeting's id and title only to someone who may
--      see that meeting; to anyone else it is a busy time and nothing more.
--   E. public.save_meeting: the check before saving. With a clash and no reason nothing is saved and the
--      clashes come back; with a reason, and once every clash was shown, it is saved. Runs as the caller,
--      so RLS decides (G-04). An organiser can always cancel, also after losing access to the brand.
--   F. public.meeting_respond: a participant accepts or declines for themselves.
--   G. The sync's three RPCs (service_role only), and public.calendar_status for the page.
--
-- Google is optional: gcal_synced_at stays empty while a change has not reached Google Calendar, and
-- meet_url is written only from Google's own answer, so no Meet link is ever made up.
-- TODO(Q-20): default A, domain-wide delegation: the sync acts as the organiser. Under option B only
-- the edge function's token source changes; nothing here does.

-- =====================================================================================================
-- A. Columns and table (as spec/schema.sql)
-- =====================================================================================================
alter table public.meetings
  add column conflict_reason text,
  add column gcal_synced_at timestamptz,
  add column gcal_error text;
comment on column public.meetings.conflict_reason is 'Why it was saved although a required person was busy [filled by: am, tl, emp]';
comment on column public.meetings.gcal_synced_at is 'When the calendar event last matched this meeting; empty while a change waits [filled by: integ.calendar]';
comment on column public.meetings.gcal_error is 'Why Google Calendar refused it (a short code) [filled by: integ.calendar]';

alter table public.meeting_participants
  add column removed_at timestamptz,
  add column gcal_response public.rsvp;
comment on column public.meeting_participants.removed_at is 'When they were taken off the meeting (kept, never deleted) [filled by: sys]';
comment on column public.meeting_participants.gcal_response is 'The last answer seen in Google Calendar; the newer of the two answers wins [filled by: integ.calendar]';
grant select (removed_at, gcal_response) on public.meeting_participants to authenticated;

create table public.calendar_busy (
  id uuid default gen_random_uuid() primary key,
  person_id uuid not null,
  gcal_event_id text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  cleared_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (person_id, gcal_event_id)
);
alter table public.calendar_busy enable row level security;
comment on table public.calendar_busy is 'Busy times read from people''s Google Calendars, for conflicts: the time only, never the title or the guests.';
comment on column public.calendar_busy.id is 'Primary key [filled by: sys]';
comment on column public.calendar_busy.person_id is 'Whose calendar [filled by: integ.calendar]';
comment on column public.calendar_busy.gcal_event_id is 'Calendar event id [filled by: integ.calendar]';
comment on column public.calendar_busy.starts_at is 'Busy from [filled by: integ.calendar]';
comment on column public.calendar_busy.ends_at is 'Busy until [filled by: integ.calendar]';
comment on column public.calendar_busy.cleared_at is 'When it left their calendar (kept, never deleted) [filled by: integ.calendar]';
comment on column public.calendar_busy.created_at is 'Created [filled by: sys]';
comment on column public.calendar_busy.created_by is 'Creator [filled by: sys]';
comment on column public.calendar_busy.updated_at is 'Last change [filled by: sys]';
comment on column public.calendar_busy.updated_by is 'Last changed by [filled by: sys]';
alter table public.calendar_busy add foreign key (person_id) references public.people(id);
alter table public.calendar_busy add foreign key (created_by) references public.people(id);
alter table public.calendar_busy add foreign key (updated_by) references public.people(id);
create index on public.calendar_busy (person_id);

-- Only the person reads their own rows; only the sync (service_role RPC) writes them.
create policy calendar_busy_select on public.calendar_busy for select to authenticated
  using (person_id = (select public.current_person_id()));
create policy calendar_busy_insert on public.calendar_busy for insert to authenticated with check (false);
create policy calendar_busy_update on public.calendar_busy for update to authenticated using (false) with check (false);
revoke insert, update on public.calendar_busy from authenticated, anon;

-- Not audited: a sync copy of private calendar times, re-read every 15 minutes. Recording it would put
-- people's private appointments in a seven-year log the Founder and the Portal Admin read.
create or replace function audit.excluded_tables() returns name[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{audit_log,ad_metrics_daily,ad_spend_intraday,social_metrics_daily,seo_metrics_daily,kpi_measurements,work_sheet_rows,sync_runs,notifications,alert_events,calendar_busy}'::name[];
$$;
select audit.attach_all();

-- =====================================================================================================
-- B. Visibility: only the people still on the meeting (02b's helpers, removed_at added)
-- =====================================================================================================
create or replace function public.can_see_meeting_row(p_id uuid, p_kind public.meeting_kind, p_organizer_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or p_organizer_id = me.id
        or (me.role = 'sales_head' and p_kind = 'client_call')
        or (p_organizer_id is not null and public.in_line_of(p_organizer_id))
        or exists (select 1 from public.meeting_participants mp
                   where mp.meeting_id = p_id and mp.person_id is not null and mp.removed_at is null
                     and public.in_line_of(mp.person_id))
    from private.me() me), false);
$$;

create or replace function public.can_see_meeting_guests(p_meeting_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or m.organizer_id = me.id
        or (me.role = 'sales_head' and m.kind = 'client_call')
        or exists (select 1 from public.meeting_participants mp
                   where mp.meeting_id = m.id and mp.person_id = me.id and mp.removed_at is null)
    from public.meetings m, private.me() me
    where m.id = p_meeting_id), false);
$$;

create or replace view public.meeting_participants_public with (security_invoker = true) as
select mp.id, mp.meeting_id, mp.person_id, h.external_email, mp.response, mp.required,
       mp.created_at, mp.created_by, mp.updated_at, mp.updated_by, mp.removed_at
from public.meeting_participants mp
left join lateral private.meeting_participants_hidden(mp.id) h on true;

-- The organiser may always cancel their own meeting, also when they can no longer see its brand (03_rls_work
-- refused that). Everything else still needs a link they may make; the trigger below keeps the links of a
-- cancelled meeting as they are, so cancelling cannot point a meeting at another brand.
drop policy meetings_update on public.meetings;
create policy meetings_update on public.meetings for update to authenticated
  using ((select public.can_edit_meeting(id)))
  with check (organizer_id = (select public.current_person_id())
              and (status = 'cancelled' or (select public.can_link_meeting(brand_id, opportunity_id, project_id))));

-- =====================================================================================================
-- C. Triggers
-- =====================================================================================================
-- C1. The rules of a meeting. Fires after guard_columns (name order), which keeps organizer_id,
-- gcal_event_id and meet_url; the two sync columns of this task are refused here.
create or replace function private.meetings_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if btrim(new.title) = '' then
    raise exception using errcode = '23514', message = 'meetings: a title is required';
  end if;
  if new.ends_at <= new.starts_at then
    raise exception using errcode = '23514', message = 'meetings: the end is after the start';
  end if;
  if new.ends_at - new.starts_at > interval '7 days' then
    raise exception using errcode = '23514', message = 'meetings: a meeting lasts at most 7 days';
  end if;
  if new.status is null or new.status not in ('scheduled', 'done', 'cancelled') then
    raise exception using errcode = '23514', message = 'meetings: the status is scheduled, done or cancelled';
  end if;
  new.conflict_reason := nullif(btrim(new.conflict_reason), '');

  if current_user = 'authenticated' then
    if length(new.title) > 200 then
      raise exception using errcode = '23514', message = 'meetings: a title has at most 200 characters';
    end if;
    if new.status = 'cancelled' and tg_op = 'UPDATE'
       and (new.brand_id, new.opportunity_id, new.project_id) is distinct from (old.brand_id, old.opportunity_id, old.project_id) then
      raise exception using errcode = '42501', message = 'meetings: a cancelled meeting keeps its brand, opportunity and project';
    end if;
    if tg_op = 'INSERT' and (new.gcal_synced_at is not null or new.gcal_error is not null)
       or tg_op = 'UPDATE' and (new.gcal_synced_at, new.gcal_error) is distinct from (old.gcal_synced_at, old.gcal_error) then
      raise exception using errcode = '42501',
        message = 'meetings: gcal_synced_at and gcal_error are written by the Google Calendar sync';
    end if;
    if tg_op = 'UPDATE' and old.status = 'cancelled'
       and (new.status, new.starts_at, new.ends_at) is distinct from (old.status, old.starts_at, old.ends_at) then
      raise exception using errcode = '42501', message = 'meetings: a cancelled meeting is final; book a new one';
    end if;
    if new.status = 'done' and new.starts_at > now()
       and (tg_op = 'INSERT' or old.status is distinct from 'done') then
      raise exception using errcode = '23514', message = 'meetings: a meeting is done only after it has started';
    end if;
  end if;

  -- What Google shows has changed: the event no longer matches until the next sync. The sync itself
  -- writes gcal_synced_at in the same statement and is left alone.
  if tg_op = 'UPDATE' and new.gcal_synced_at is not distinct from old.gcal_synced_at
     and (new.title, new.starts_at, new.ends_at, new.location, new.agenda, new.status = 'cancelled')
         is distinct from (old.title, old.starts_at, old.ends_at, old.location, old.agenda, old.status = 'cancelled') then
    new.gcal_synced_at := null;
    new.gcal_error := null;
  end if;
  return new;
end $$;
create trigger meetings_20_rules before insert or update on public.meetings
  for each row execute function private.meetings_rules();

-- C2. A participant row: the response starts as "needs action" (the organiser's own as accepted) and
-- is each person's own (meeting_respond, or their answer in Google); removed_at is the database's time.
create or replace function private.meeting_participants_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if (new.person_id is null) = (new.external_email is null) then
    raise exception using errcode = '23514', message = 'meeting_participants: a person or a guest email, not both';
  end if;
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' or (old.removed_at is not null and new.removed_at is null)
     or new.person_id is distinct from old.person_id then
    new.response := case when new.person_id = public.current_person_id() then 'accepted' else 'needs_action' end;
    new.gcal_response := null;
  elsif new.gcal_response is distinct from old.gcal_response then
    raise exception using errcode = '42501', message = 'meeting_participants: gcal_response is written by the Google Calendar sync';
  end if;
  if new.external_email is not null and (tg_op = 'INSERT' or new.external_email is distinct from old.external_email) then
    new.external_email := lower(btrim(new.external_email::text));
    if new.external_email::text !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or length(new.external_email::text) > 254 then
      raise exception using errcode = '23514', message = 'meeting_participants: a guest email is not valid';
    end if;
    if exists (select 1 from public.people p where lower(p.work_email::text) = new.external_email::text) then
      raise exception using errcode = '23514', message = 'meeting_participants: add colleagues as people, not as guests';
    end if;
  end if;
  if new.removed_at is not null and (tg_op = 'INSERT' or old.removed_at is distinct from new.removed_at) then
    new.removed_at := now();
  end if;
  return new;
end $$;
create trigger meeting_participants_20_rules before insert or update on public.meeting_participants
  for each row execute function private.meeting_participants_rules();

-- C3. Is Google Calendar connected? Set by the sync's own successful run, never by hand-waving.
create or replace function private.calendar_connected() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.integration_connections c
                 where c.provider = 'google_calendar' and c.status = 'connected');
$$;

-- When the sync was last asked to run now (epoch seconds). A sequence, because it needs no row, no lock and
-- no rollback: a burst of saves asks once (security L-6).
create sequence private.calendar_asked_at minvalue 0 start 0;
revoke all on sequence private.calendar_asked_at from public, anon, authenticated, service_role;
create or replace function private.ask_calendar_sync() returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_now bigint := floor(extract(epoch from clock_timestamp()));
begin
  if (select last_value from private.calendar_asked_at) > v_now - 5 then
    return;  -- asked a moment ago; a change that run no longer sees goes with the next one, within 15 minutes
  end if;
  perform setval('private.calendar_asked_at', v_now);
  perform private.call_edge_function('sync-calendar');
exception when others then
  raise warning 'the calendar sync could not be asked to run now (%); the next scheduled run picks it up', sqlstate;
end $$;

-- C4. After a meeting changes: ask the sync to run now when Google is connected (the Meet link then
-- takes seconds, not 15 minutes), and tell the people on it when it moved or was cancelled.
create or replace function private.meetings_after() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_people uuid[];
begin
  if new.gcal_synced_at is null and (tg_op = 'INSERT' or old.gcal_synced_at is not null)
     and private.calendar_connected() then
    perform private.ask_calendar_sync();
  end if;
  if tg_op = 'UPDATE' and old.status = 'scheduled' and old.ends_at > now()
     and (new.status = 'cancelled' or (new.starts_at, new.ends_at) is distinct from (old.starts_at, old.ends_at)) then
    select array_agg(mp.person_id) into v_people from public.meeting_participants mp
    where mp.meeting_id = new.id and mp.person_id is not null and mp.removed_at is null
      and mp.response is distinct from 'declined';
    perform threads.notify('meeting_invite', 'assigned', v_people, public.current_person_id(),
      case when new.status = 'cancelled' then 'Cancelled: ' else 'Moved: ' end || new.title,
      case when new.status = 'cancelled' then 'It was on ' || alerts.at_text(old.starts_at) || '.'
           else 'Now ' || alerts.at_text(new.starts_at) || ' to ' || alerts.at_text(new.ends_at) || '.' end,
      '/calendar/' || new.id, null, 'meeting', new.id);
    -- Someone who declined may be free at the new time: told too, with their answer left as it is.
    if new.status = 'scheduled' then
      select array_agg(mp.person_id) into v_people from public.meeting_participants mp
      where mp.meeting_id = new.id and mp.person_id is not null and mp.removed_at is null and mp.response = 'declined';
      perform threads.notify('meeting_invite', 'assigned', v_people, public.current_person_id(), 'Moved: ' || new.title,
        'Now ' || alerts.at_text(new.starts_at) || ' to ' || alerts.at_text(new.ends_at)
          || '. You declined the earlier time; answer again if you can come now.',
        '/calendar/' || new.id, null, 'meeting', new.id);
    end if;
  end if;
  return null;
end $$;
create trigger meetings_30_after after insert or update on public.meetings
  for each row execute function private.meetings_after();

-- C5. After the people change: the calendar event is out of date, and a person who was added is told.
create or replace function private.meeting_participants_after() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m public.meetings;
begin
  if tg_op = 'UPDATE' and (new.person_id, new.external_email, new.required, new.removed_at)
                          is not distinct from (old.person_id, old.external_email, old.required, old.removed_at) then
    return null;  -- only the response changed
  end if;
  -- A meeting written earlier in this transaction is already waiting for the sync.
  update public.meetings x set gcal_synced_at = null, gcal_error = null, updated_at = now()
  where x.id = new.meeting_id and x.status = 'scheduled'
    and not (x.gcal_synced_at is null and x.gcal_error is null and x.updated_at = now());
  if new.person_id is not null and new.removed_at is null
     and (tg_op = 'INSERT' or old.removed_at is not null or new.person_id is distinct from old.person_id) then
    select * into m from public.meetings x where x.id = new.meeting_id;
    if m.status = 'scheduled' and m.ends_at > now() then
      perform threads.notify('meeting_invite', 'assigned', array[new.person_id], public.current_person_id(),
        'Meeting: ' || m.title, alerts.at_text(m.starts_at) || ' to ' || alerts.at_text(m.ends_at) || '.',
        '/calendar/' || m.id, null, 'meeting', m.id);
    end if;
  end if;
  return null;
end $$;
create trigger meeting_participants_30_after after insert or update on public.meeting_participants
  for each row execute function private.meeting_participants_after();

revoke all on function private.meetings_rules(), private.meeting_participants_rules(), private.calendar_connected(),
  private.ask_calendar_sync(), private.meetings_after(), private.meeting_participants_after()
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- D. Who is busy
-- =====================================================================================================
-- Every signed-in person may ask (anyone may book a meeting), so the answer is kept small:
--   * a meeting the caller may see (can_see_meeting): its id, title and own times;
--   * any other meeting, and every time read from Google Calendar: busy, with no id and no title. These
--     times are cut to the window asked about and joined where they touch, so single appointments cannot be
--     counted. Nothing before now, and nothing for a window that starts more than 90 days ahead;
--   * a window longer than 24 hours (a shoot of some days) gets one busy row per person for all of it;
--   * at most 50 people and 7 days;
--   * the meeting being edited is left out only for its organiser, so leaving one out cannot be used to
--     find out who is in it.
-- Required participants only, as the meeting_conflict rule (spec); someone who declined is free.
create or replace function public.meeting_conflicts(p_starts_at timestamptz, p_ends_at timestamptz,
                                                    p_person_ids uuid[], p_meeting_id uuid default null)
  returns table (person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid, title text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_skip uuid;
  v_from timestamptz := greatest(p_starts_at, now());
begin
  if public.current_person_id() is null then
    raise exception using errcode = '42501', message = 'meeting_conflicts: sign in first';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at
     or p_ends_at - p_starts_at > interval '7 days' or coalesce(cardinality(p_person_ids), 0) > 50 then
    raise exception using errcode = '22023', message = 'meeting_conflicts: a start, a later end within 7 days, and at most 50 people';
  end if;
  if p_ends_at <= now() then
    return;
  end if;
  v_skip := case when public.can_edit_meeting(p_meeting_id) then p_meeting_id end;
  return query
  with hit as materialized (
    select mp.person_id, m.starts_at, m.ends_at, m.id, m.title, s.seen
    from public.meeting_participants mp
    join public.meetings m on m.id = mp.meeting_id
    cross join lateral (select public.can_see_meeting(m.id) as seen) s
    where mp.person_id = any (p_person_ids) and mp.required and mp.removed_at is null
      and mp.response is distinct from 'declined'
      and m.status = 'scheduled' and m.starts_at < p_ends_at and m.ends_at > v_from
      and m.id is distinct from v_skip
    union all
    select b.person_id, b.starts_at, b.ends_at, null::uuid, null::text, false
    from public.calendar_busy b
    where b.person_id = any (p_person_ids) and b.cleared_at is null
      and b.starts_at < p_ends_at and b.ends_at > v_from
  ), hidden as (
    select h.person_id, range_agg(tstzrange(greatest(h.starts_at, v_from), least(h.ends_at, p_ends_at))) as times
    from hit h
    where not h.seen and p_starts_at <= now() + interval '90 days'
    group by h.person_id
  )
  select h.person_id, h.starts_at, h.ends_at, h.id, h.title from hit h where h.seen
  union all
  select x.person_id, lower(t), upper(t), null::uuid, null::text
  from hidden x cross join lateral unnest(x.times) t
  where p_ends_at - v_from <= interval '24 hours'
  union all
  select x.person_id, v_from, p_ends_at, null::uuid, null::text
  from hidden x
  where p_ends_at - v_from > interval '24 hours'
  order by 1, 2, 3, 4;
end $$;
comment on function public.meeting_conflicts(timestamptz, timestamptz, uuid[], uuid) is
  'P2-T08 (docs/02 F16): when these people are busy in a window. A meeting''s id and title only to someone who may see it; otherwise a busy time inside the window, and nothing more.';

-- =====================================================================================================
-- E. Save a meeting
-- =====================================================================================================
-- p_details   {kind, title, starts_at, ends_at, brand_id, opportunity_id, project_id, location, agenda}
-- p_people    [{"person_id": uuid, "required": bool}], p_guests: email addresses outside the company
-- p_seen      the clashes the person was shown, as they came back from the refused save. A reason counts only
--             for those: a clash that is new since then is not saved over, and the present list comes back.
-- Returns {"saved": false, "conflicts": [...]} (nothing written) or {"saved": true, "id": uuid}.
-- SECURITY INVOKER: every row is written as the caller, through meetings_insert and _update,
-- meeting_participants_insert and _update and the column guards.
create or replace function public.save_meeting(p_meeting_id uuid, p_details jsonb, p_people jsonb default '[]',
                                               p_guests text[] default '{}', p_conflict_reason text default null,
                                               p_seen jsonb default '[]')
  returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  d public.meetings := jsonb_populate_record(null::public.meetings, p_details);
  v_id uuid := p_meeting_id;
  v_reason text := nullif(btrim(p_conflict_reason), '');
  v_people jsonb;
  v_guests text[];
  v_conflicts jsonb;
begin
  if me is null then
    raise exception using errcode = '42501', message = 'save_meeting: sign in first';
  end if;
  if v_id is not null and not public.can_edit_meeting(v_id) then
    raise exception using errcode = '42501', message = 'save_meeting: only the organiser changes a meeting';
  end if;
  if v_id is not null and not exists (select 1 from public.meetings m where m.id = v_id and m.status = 'scheduled') then
    raise exception using errcode = '22023', message = 'save_meeting: only a scheduled meeting can be changed';
  end if;

  -- The organiser is always a required participant.
  select jsonb_object_agg(x.person_id, x.required) into v_people
  from (select y.person_id, bool_or(y.required) as required
        from (select e.person_id, coalesce(e.required, true) as required
              from jsonb_to_recordset(coalesce(p_people, '[]')) e(person_id uuid, required boolean)
              where e.person_id is not null
              union all select me, true) y
        group by y.person_id) x;
  v_guests := array(select distinct lower(btrim(g)) from unnest(coalesce(p_guests, '{}')) g where btrim(g) <> '');
  if (select count(*) from jsonb_object_keys(v_people)) > 50 or cardinality(v_guests) > 50 then
    raise exception using errcode = '22023', message = 'save_meeting: at most 50 people and 50 guests';
  end if;
  if exists (select 1 from unnest(v_guests) g where g !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or length(g) > 254) then
    raise exception using errcode = '22023', message = 'save_meeting: a guest email is not valid';
  end if;
  if exists (select 1 from public.people p where lower(p.work_email::text) = any (v_guests)) then
    raise exception using errcode = '22023', message = 'save_meeting: add colleagues as people, not as guests';
  end if;

  v_conflicts := coalesce((
    select jsonb_agg(to_jsonb(c)) from public.meeting_conflicts(
      d.starts_at, d.ends_at, array(select k::uuid from jsonb_each(v_people) e(k, v) where v = 'true'::jsonb), v_id) c), '[]');
  -- Shown: the same person (and meeting, when it may be named), busy at least as long. The start of a
  -- meeting that is already running moves with the clock, so equal times are not asked for.
  if v_conflicts <> '[]' and (v_reason is null or exists (
       select 1 from jsonb_to_recordset(v_conflicts) c(person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid)
       where not exists (
         select 1 from jsonb_to_recordset(coalesce(p_seen, '[]')) x(person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid)
         where x.person_id = c.person_id and x.meeting_id is not distinct from c.meeting_id
           and x.busy_from <= c.busy_from and x.busy_to >= c.busy_to))) then
    return jsonb_build_object('saved', false, 'conflicts', v_conflicts);
  end if;
  v_reason := case when v_conflicts <> '[]' then left(v_reason, 500) end;

  if v_id is null then
    insert into public.meetings (kind, title, starts_at, ends_at, organizer_id, brand_id, opportunity_id,
                                 project_id, location, agenda, status, conflict_reason)
    values (d.kind, btrim(d.title), d.starts_at, d.ends_at, me, d.brand_id, d.opportunity_id,
            d.project_id, nullif(btrim(d.location), ''), nullif(btrim(d.agenda), ''), 'scheduled', v_reason)
    returning id into v_id;
  else
    update public.meetings
    set kind = d.kind, title = btrim(d.title), starts_at = d.starts_at, ends_at = d.ends_at, brand_id = d.brand_id,
        opportunity_id = d.opportunity_id, project_id = d.project_id, location = nullif(btrim(d.location), ''),
        agenda = nullif(btrim(d.agenda), ''), conflict_reason = v_reason
    where id = v_id;
  end if;

  -- People and guests: taken off (kept with a time), put back or changed, added.
  update public.meeting_participants mp set removed_at = now()
  from public.meeting_participants_public c
  where c.id = mp.id and c.meeting_id = v_id and c.removed_at is null
    and ((c.person_id is not null and not v_people ? c.person_id::text)
         or (c.external_email is not null and lower(c.external_email::text) <> all (v_guests)));
  update public.meeting_participants mp
  set removed_at = null, required = coalesce((v_people ->> c.person_id::text)::boolean, c.required)
  from public.meeting_participants_public c
  where c.id = mp.id and c.meeting_id = v_id
    and (v_people ? c.person_id::text or lower(c.external_email::text) = any (v_guests))
    and (c.removed_at is not null
         or c.required is distinct from coalesce((v_people ->> c.person_id::text)::boolean, c.required));
  insert into public.meeting_participants (meeting_id, person_id, required)
  select v_id, e.k::uuid, e.v::text::boolean from jsonb_each(v_people) e(k, v)
  where not exists (select 1 from public.meeting_participants_public c where c.meeting_id = v_id and c.person_id = e.k::uuid);
  insert into public.meeting_participants (meeting_id, external_email, required)
  select v_id, g, false from unnest(v_guests) g
  where not exists (select 1 from public.meeting_participants_public c
                    where c.meeting_id = v_id and lower(c.external_email::text) = g);
  return jsonb_build_object('saved', true, 'id', v_id);
end $$;
comment on function public.save_meeting(uuid, jsonb, jsonb, text[], text, jsonb) is
  'P2-T08 (docs/02 F16): book or change a meeting as the caller. A clash without a reason, or one the person was not shown, saves nothing and returns the clashes.';

-- =====================================================================================================
-- F. A participant answers for themselves
-- =====================================================================================================
create or replace function public.meeting_respond(p_meeting_id uuid, p_response public.rsvp) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
begin
  if p_response is null or p_response = 'needs_action' then
    raise exception using errcode = '22023', message = 'meeting_respond: accept, decline or say maybe';
  end if;
  update public.meeting_participants mp set response = p_response, updated_at = now(), updated_by = me
  from public.meetings m
  where m.id = mp.meeting_id and m.id = p_meeting_id and m.status = 'scheduled'
    and me is not null and mp.person_id = me and mp.removed_at is null;
  if not found then
    raise exception using errcode = '42501', message = 'meeting_respond: you are not on this meeting, or it is no longer scheduled';
  end if;
end $$;
comment on function public.meeting_respond(uuid, public.rsvp) is
  'P2-T08: the signed-in participant''s own answer. Declining frees them for the conflict rule.';

-- =====================================================================================================
-- G. The sync (supabase/functions/sync-calendar) and the page's status line
-- =====================================================================================================
-- The one google_calendar connection row: made on the first good run. last_ok_at moves at most hourly
-- (the table is audited; sync_runs has every run).
create or replace function private.set_calendar_connection(p_ok boolean, p_error text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.integration_connections;
begin
  select * into c from public.integration_connections x where x.provider = 'google_calendar'
  order by x.created_at, x.id limit 1 for update;
  if not found then
    if p_ok then
      insert into public.integration_connections (provider, status, scopes, last_ok_at)
      values ('google_calendar', 'connected', '{calendar.events}', now());
    end if;
  elsif p_ok then
    update public.integration_connections set status = 'connected', last_error = null, last_ok_at = now(), updated_at = now()
    where id = c.id and (c.status is distinct from 'connected' or c.last_error is not null
                         or coalesce(c.last_ok_at, '-infinity') < now() - interval '1 hour');
  else
    update public.integration_connections set status = 'disconnected', last_error = p_error, updated_at = now()
    where id = c.id and (c.status, c.last_error) is distinct from ('disconnected'::public.connection_status, p_error);
  end if;
end $$;

-- Whose calendar may be opened: someone with access who has signed in, at a company address (security L-2:
-- a mistyped or reused work email is never read).
create or replace function private.calendar_person(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select auth_hooks.person_has_access(p_person_id) and exists (
    select 1 from public.people p join public.allowed_email_domains d
      on lower(d.domain::text) = split_part(lower(p.work_email::text), '@', 2)
    where p.id = p_person_id and p.auth_user_id is not null);
$$;

-- What a run has to do. p_live false (no credentials, or LIVE_CALLS not set): nothing is handed out and
-- the connection is marked off, so the page says so.
--   push    meetings whose event is out of date: made, changed, or cancelled after it was made. The
--           agenda is left out when anyone outside the company is invited (it is written for the team).
--   pull    events that match, to read answers and changes made in Google (the next 30 days).
--   people  whose busy times to read.
create or replace function public.calendar_work(p_live boolean) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_full boolean;
begin
  if not coalesce(p_live, false) then
    perform private.set_calendar_connection(false, 'not_configured');
    return jsonb_build_object('push', '[]'::jsonb, 'pull', '[]'::jsonb, 'people', '[]'::jsonb);
  end if;
  -- A run asked for by a saved meeting only sends; the calendars are read again after 10 minutes.
  v_full := not exists (select 1 from public.sync_runs s
                        where s.provider = 'google_calendar' and s.job = 'sync-calendar' and s.status <> 'failed'
                          and s.started_at > now() - interval '10 minutes');
  return jsonb_build_object(
    'push', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object(
        'meeting_id', m.id, 'version', m.updated_at, 'organizer_email', o.work_email, 'event_id', m.gcal_event_id,
        'title', m.title, 'location', m.location, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
        'cancelled', m.status = 'cancelled', 'has_link', m.meet_url is not null,
        'agenda', case when not exists (select 1 from public.meeting_participants g where g.meeting_id = m.id
                                        and g.external_email is not null and g.removed_at is null) then m.agenda end,
        'attendees', coalesce((
          select jsonb_agg(jsonb_build_object('email', coalesce(p.work_email, mp.external_email), 'guest', mp.person_id is null,
                                              'required', coalesce(mp.required, true), 'response', mp.response,
                                              'known', mp.gcal_response, 'answered_at', mp.updated_at)
                           order by mp.created_at, mp.id)
          from public.meeting_participants mp left join public.people p on p.id = mp.person_id
          where mp.meeting_id = m.id and mp.removed_at is null
            and (mp.person_id is null or auth_hooks.person_has_access(mp.person_id))), '[]')) as j
      from public.meetings m join public.people o on o.id = m.organizer_id
      where m.gcal_synced_at is null and m.gcal_error is null and m.ends_at > now()
        and (m.status = 'scheduled' or (m.status = 'cancelled' and m.gcal_event_id is not null))
        and private.calendar_person(o.id)
      order by m.starts_at limit 50) x), '[]'),
    'pull', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object('meeting_id', m.id, 'version', m.updated_at, 'organizer_email', o.work_email,
                                'event_id', m.gcal_event_id, 'has_link', m.meet_url is not null) as j
      from public.meetings m join public.people o on o.id = m.organizer_id
      where v_full and m.gcal_synced_at is not null and m.gcal_error is null and m.gcal_event_id is not null
        and m.status = 'scheduled'
        and m.ends_at > now() and m.starts_at < now() + interval '30 days' and private.calendar_person(o.id)
      order by m.starts_at limit 200) x), '[]'),
    -- Random order, so a run that reaches its time budget does not always leave out the same people.
    'people', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object('person_id', p.id, 'email', p.work_email) as j
      from public.people p where v_full and private.calendar_person(p.id) order by random() limit 500) x), '[]'));
end $$;

-- Answers seen in Google. gcal_response remembers the last one, so it is known which side changed since:
--   only Google changed   its answer is taken;
--   only the panel        the panel's stays, and goes with the next push;
--   both                  the later one. Google gives one time for the whole event, so that is a best guess.
-- "Needs action" from Google never takes an answer away. `was` (a push only) is the panel's answer the push
-- was made from: if the person answered here meanwhile, that stays. _shared/gcal.ts has the same rule.
create or replace function private.calendar_answers(p_meeting_id uuid, p_responses jsonb, p_updated timestamptz) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.meeting_participants mp
  set response = case when a.response <> 'needs_action' and mp.response::text = coalesce(a.was, mp.response::text)
                           and (coalesce(mp.response, 'needs_action') = coalesce(mp.gcal_response, 'needs_action')
                                or p_updated > mp.updated_at)
                      then a.response::public.rsvp else mp.response end,
      gcal_response = a.response::public.rsvp, updated_at = now(), updated_by = null
  from jsonb_to_recordset(coalesce(p_responses, '[]')) a(email text, response text, was text)
  where mp.meeting_id = p_meeting_id and mp.removed_at is null
    and a.response in ('needs_action', 'accepted', 'declined', 'tentative')
    and mp.gcal_response::text is distinct from a.response
    and lower(a.email) = coalesce((select lower(p.work_email::text) from public.people p where p.id = mp.person_id),
                                  lower(mp.external_email::text));
$$;

-- One result of a run, applied only to the version of the meeting it was made from: a change made in the
-- panel meanwhile wins and is sent by the next run. Links are kept only when they are Google Meet's.
--   {op: push, meeting_id, version, ok, retry, event_id, meet_url, updated, responses: [{email, response, was}], detail}
--   {op: pull, meeting_id, version, ok, updated, cancelled, starts_at, ends_at, meet_url, responses, detail}
--   {op: busy, person_id, from, to, complete, blocks: [{event_id, starts_at, ends_at}]}
create or replace function private.calendar_apply(r jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  m public.meetings;
  n int := 0;
  v_link text;
  v_ok boolean := coalesce((r ->> 'ok')::boolean, true);
  v_cancelled boolean;
  v_from timestamptz;
  v_to timestamptz;
begin
  if r ->> 'op' in ('push', 'pull') then
    select * into m from public.meetings x where x.id = (r ->> 'meeting_id')::uuid for update;
    if not found then
      return 0;
    end if;
    v_link := case when r ->> 'meet_url' ~ '^https://meet\.google\.com/[a-z0-9-]{3,40}$' then r ->> 'meet_url' end;
    if not v_ok then
      -- Refused for good (a bad event, or one that is gone): the meeting says so and is not tried again
      -- until it changes.
      if not coalesce((r ->> 'retry')::boolean, false) and m.updated_at = (r ->> 'version')::timestamptz then
        update public.meetings set gcal_error = case when r ->> 'detail' ~ '^[a-z0-9_]{1,60}$' then r ->> 'detail' else 'error' end
        where id = m.id;
      end if;
      return 0;
    end if;
  end if;

  if r ->> 'op' = 'push' then
    update public.meetings
    set gcal_event_id = coalesce(r ->> 'event_id', gcal_event_id), meet_url = coalesce(v_link, meet_url),
        gcal_synced_at = case when m.updated_at = (r ->> 'version')::timestamptz then clock_timestamp() end
    where id = m.id;
    perform private.calendar_answers(m.id, r -> 'responses', (r ->> 'updated')::timestamptz);
    return 1;

  elsif r ->> 'op' = 'pull' and m.updated_at = (r ->> 'version')::timestamptz and m.gcal_synced_at is not null then
    v_cancelled := coalesce((r ->> 'cancelled')::boolean, false);
    v_from := coalesce((r ->> 'starts_at')::timestamptz, m.starts_at);
    v_to := coalesce((r ->> 'ends_at')::timestamptz, m.ends_at);
    if v_to <= v_from or v_to - v_from > interval '7 days' then
      v_from := m.starts_at;
      v_to := m.ends_at;
    end if;
    if v_cancelled or (v_from, v_to) is distinct from (m.starts_at, m.ends_at)
       or (v_link is not null and v_link is distinct from m.meet_url) then
      update public.meetings
      set status = case when v_cancelled then 'cancelled' else status end, starts_at = v_from, ends_at = v_to,
          meet_url = coalesce(v_link, meet_url), gcal_synced_at = clock_timestamp(), updated_at = now(), updated_by = null
      where id = m.id;
      n := 1;
    end if;
    perform private.calendar_answers(m.id, r -> 'responses', (r ->> 'updated')::timestamptz);
    return n;

  elsif r ->> 'op' = 'busy' then
    -- The panel's own events are meetings already, so they are not busy times as well.
    insert into public.calendar_busy as b (person_id, gcal_event_id, starts_at, ends_at)
    select distinct on (e.event_id) (r ->> 'person_id')::uuid, e.event_id, e.starts_at, e.ends_at
    from jsonb_to_recordset(coalesce(r -> 'blocks', '[]')) e(event_id text, starts_at timestamptz, ends_at timestamptz)
    where e.ends_at > e.starts_at and e.event_id is not null
      and exists (select 1 from public.people p where p.id = (r ->> 'person_id')::uuid)
      and not exists (select 1 from public.meetings x where x.gcal_event_id = e.event_id)
    on conflict (person_id, gcal_event_id) do update
      set starts_at = excluded.starts_at, ends_at = excluded.ends_at, cleared_at = null, updated_at = now()
      where (b.starts_at, b.ends_at, b.cleared_at) is distinct from (excluded.starts_at, excluded.ends_at, null::timestamptz);
    -- Gone from the calendar: cleared, only when the whole window was read.
    if coalesce((r ->> 'complete')::boolean, false) then
      update public.calendar_busy b set cleared_at = now(), updated_at = now()
      where b.person_id = (r ->> 'person_id')::uuid and b.cleared_at is null
        and b.starts_at < (r ->> 'to')::timestamptz and b.ends_at > (r ->> 'from')::timestamptz
        and (not exists (select 1 from jsonb_array_elements(coalesce(r -> 'blocks', '[]')) e where e ->> 'event_id' = b.gcal_event_id)
             or exists (select 1 from public.meetings x where x.gcal_event_id = b.gcal_event_id));
    end if;
    return 1;
  end if;
  return 0;
end $$;

-- Applies results as they come, while the run goes on: each push at once, then each person's busy times. An
-- item that fails is skipped and counted, and never undoes the others. A push that Google took but this
-- could not store is marked on its meeting, so it is not sent (and its guests not emailed) again and again;
-- not when the meeting was edited since that push was made: the edit still has to go.
-- Returns {"done": n, "failed": n, "error": "report_<sqlstate>" or null}.
create or replace function public.calendar_report(p_results jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  v_done int := 0;
  v_failed int := 0;
  v_error text;
begin
  for r in select x from jsonb_array_elements(coalesce(p_results, '[]')) x loop
    begin
      v_done := v_done + private.calendar_apply(r);
    exception when others then
      v_failed := v_failed + 1;
      v_error := coalesce(v_error, 'report_' || lower(sqlstate));
      if r ->> 'op' = 'push' then
        update public.meetings set gcal_error = 'report_failed'
        where id::text = r ->> 'meeting_id' and gcal_synced_at is null and gcal_error is null
          and case when pg_input_is_valid(r ->> 'version', 'timestamptz') then updated_at = (r ->> 'version')::timestamptz else true end;
      end if;
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_failed, 'error', v_error);
end $$;

-- The end of a run: one sync_runs row, and whether Google Calendar is connected. p_full: the calendars were
-- read too (or the connection is down), so the next full run waits its 10 minutes.
create or replace function public.calendar_finish(p_status public.run_status, p_error text, p_full boolean,
                                                  p_items int default 0, p_done int default 0) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_error text := case when p_error ~ '^[a-z0-9_]{1,60}$' then p_error when p_error is not null then 'error' end;
begin
  insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
  values ('google_calendar', case when p_full or p_status = 'failed' then 'sync-calendar' else 'sync-calendar-push' end,
          now(), now(), p_status, p_items, p_done, v_error);
  perform private.set_calendar_connection(p_status <> 'failed', v_error);
end $$;

create or replace function public.calendar_status() returns table (connected boolean, last_ok_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.calendar_connected(),
         (select max(c.last_ok_at) from public.integration_connections c where c.provider = 'google_calendar')
  where public.current_person_id() is not null;
$$;
comment on function public.calendar_work(boolean) is 'P2-T08 sync-calendar: what to send to and read from Google Calendar. service_role only.';
comment on function public.calendar_report(jsonb) is 'P2-T08 sync-calendar: applies results, each on its own. service_role only.';
comment on function public.calendar_finish(public.run_status, text, boolean, int, int) is 'P2-T08 sync-calendar: records the run and the connection. service_role only.';
comment on function public.calendar_status() is 'P2-T08: is Google Calendar connected (and nothing else about the connection), for the Calendar page.';

revoke all on function private.set_calendar_connection(boolean, text), private.calendar_person(uuid),
  private.calendar_answers(uuid, jsonb, timestamptz), private.calendar_apply(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.calendar_work(boolean), public.calendar_report(jsonb),
  public.calendar_finish(public.run_status, text, boolean, int, int)
  from public, anon, authenticated;
grant execute on function public.calendar_work(boolean), public.calendar_report(jsonb),
  public.calendar_finish(public.run_status, text, boolean, int, int) to service_role;
revoke all on function public.meeting_conflicts(timestamptz, timestamptz, uuid[], uuid),
  public.save_meeting(uuid, jsonb, jsonb, text[], text, jsonb), public.meeting_respond(uuid, public.rsvp), public.calendar_status()
  from public, anon;
grant execute on function public.meeting_conflicts(timestamptz, timestamptz, uuid[], uuid),
  public.save_meeting(uuid, jsonb, jsonb, text[], text, jsonb), public.meeting_respond(uuid, public.rsvp), public.calendar_status()
  to authenticated;
