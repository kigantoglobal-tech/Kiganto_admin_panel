-- P5 sales (audit-flows M-2 and M-7; docs/02 F3, F7, F16): a call that is planned is in the calendar.
--
--   A. calls.meeting_id is the database's (docs/05 "System"), and one meeting belongs to one call. It was open to whoever
--      edits a call; now that a call moves its meeting, they could have moved anybody's.
--   B. public.save_call: a planned call and its meeting in one step. The meeting is an ordinary one: made by
--      public.save_meeting as the caller, with the same clash check, and the calendar sync makes the Meet link.
--   C. A call that moves, is cancelled, held or taken by someone else changes its meeting, whichever page did it; a meeting
--      that moves or is cancelled, in the panel or in Google Calendar, changes its call.
--   D. An account review is a call on the brand (F7). One in the future is planned, not held.
-- Nobody may write a call or a meeting they could not write before.

-- =====================================================================================================
-- A. Whose the link is (spec/schema.sql: the unique index)
-- =====================================================================================================
create unique index on public.calls (meeting_id) where meeting_id is not null;

create function pg_temp.patch_p5_sales(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 sales: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

do $$
begin
  perform pg_temp.patch_p5_sales('private.guard_calls()', '    -- A held call is evidence for its own deal and its own stage only.',
    '    if new.meeting_id is distinct from (case when tg_op = ''UPDATE'' then old.meeting_id end) then
      raise exception using errcode = ''42501'', message = ''The meeting of a call is filled in by the system. Plan the call instead.'';
    end if;
    -- D. An account review clears the renewal alert and moves the next one, so its day is a day that was.
    if new.kind = ''account_review'' and (new.held_at > now() or (new.status = ''completed'' and new.held_at is null)) then
      raise exception using errcode = ''P0001'',
        message = case when new.held_at is null then ''Add when the review was held.''
                       else ''This review is still to come, so it is planned, not held.'' end;
    end if;
    -- A held call is evidence for its own deal and its own stage only.');
end $$;

-- =====================================================================================================
-- B. Planning a call
-- =====================================================================================================
-- May the caller change the call this meeting belongs to? As calls_update.
create function private.edits_call_of(p_meeting_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (c.opportunity_id is null or public.can_edit_opportunity(c.opportunity_id))
                      and (c.brand_id is null or public.can_edit_brand(c.brand_id))
                   from public.calls c where c.meeting_id = p_meeting_id), false);
$$;
comment on function private.edits_call_of(uuid) is 'P5 sales: may the caller change the call this meeting belongs to (as the policy calls_update).';

-- The call's own meeting is no clash for whoever moves the call; they need not be its organiser.
do $$
begin
  perform pg_temp.patch_p5_sales('public.meeting_conflicts(timestamptz,timestamptz,uuid[],uuid)',
    'v_skip := case when public.can_edit_meeting(p_meeting_id) then p_meeting_id end;',
    'v_skip := case when public.can_edit_meeting(p_meeting_id) or private.edits_call_of(p_meeting_id) then p_meeting_id end;');
end $$;

-- The meeting a call still has ahead of it or runs now, and who must be there; for whoever may change the call.
create function private.call_meeting(p_call_id uuid)
  returns table (id uuid, starts_at timestamptz, ends_at timestamptz, organizer_id uuid, required uuid[])
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, m.starts_at, m.ends_at, m.organizer_id,
         array(select mp.person_id from public.meeting_participants mp
               where mp.meeting_id = m.id and mp.person_id is not null and mp.required and mp.removed_at is null
                 and mp.response is distinct from 'declined')
  from public.calls c join public.meetings m on m.id = c.meeting_id and m.status = 'scheduled'
  where c.id = p_call_id and private.edits_call_of(m.id);
$$;
comment on function private.call_meeting(uuid) is 'P5 sales: the scheduled meeting of a call and its required people, for whoever may change the call.';

-- Ties a meeting the caller has just booked to its call. Never one that belongs to another call.
create function private.link_call_meeting(p_call_id uuid, p_meeting_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.calls c set meeting_id = m.id
  from public.meetings m
  where c.id = p_call_id and m.id = p_meeting_id and m.status = 'scheduled' and m.kind = 'client_call'
    and m.organizer_id = public.current_person_id()
    and m.opportunity_id is not distinct from c.opportunity_id
    and not exists (select 1 from public.calls x where x.meeting_id = m.id);
  if not found or not private.edits_call_of(p_meeting_id) then
    raise exception using errcode = '42501', message = 'You cannot plan this call.';
  end if;
end $$;
comment on function private.link_call_meeting(uuid, uuid) is
  'P5 sales: ties a meeting the caller booked to a call they may change; used by public.save_call.';

-- p_call_id  the call; for a new one the id the form made (lib/once.ts), so a second press cannot save it twice
-- p_call     the values by column name; `minutes` is how long the meeting of a newly planned call lasts (60)
-- p_version  updated_at of the call that was opened; null: a new call
-- p_conflict_reason, p_seen: as save_meeting
-- Returns {"saved": true, "id", "updated_at"}; {"saved": false, "conflicts": [...]}, nothing written; or
-- {"saved": false}: the call is not the one that was opened, or not the caller's to change.
-- SECURITY INVOKER: the call goes through calls_insert and calls_update, the meeting through save_meeting (G-04).
create function public.save_call(p_call_id uuid, p_call jsonb, p_version timestamptz default null,
                                 p_conflict_reason text default null, p_seen jsonb default '[]') returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  c public.calls;
  n public.calls;
  m record;
  v_reason text := left(nullif(btrim(p_conflict_reason), ''), 500);
  v_to timestamptz;
  v_conflicts jsonb;
  v_booked jsonb;
  v_name text;
  v_brand uuid;
begin
  if me is null then
    raise exception using errcode = '42501', message = 'save_call: sign in first';
  end if;
  if p_version is not null then
    -- Locked, so that two people who plan the same call do not make two meetings.
    select * into c from public.calls x where x.id = p_call_id and x.updated_at = p_version for update;
    if not found then
      return jsonb_build_object('saved', false);
    end if;
    n := jsonb_populate_record(c, p_call - array['id', 'kind', 'opportunity_id', 'brand_id', 'meeting_id']);
  else
    if exists (select 1 from public.calls x where x.id = p_call_id) then
      raise exception using errcode = '23505', message = 'duplicate key value violates unique constraint "calls_pkey"';
    end if;
    n := jsonb_populate_record(null::public.calls, p_call - 'meeting_id');
    n.id := coalesce(p_call_id, gen_random_uuid());
    n.status := coalesce(n.status, 'scheduled');
  end if;
  select * into m from private.call_meeting(c.id);  -- a new call has none

  v_to := n.scheduled_at + case when m.id is not null then m.ends_at - m.starts_at
                                else make_interval(mins => least(greatest(coalesce((p_call ->> 'minutes')::int, 60), 5), 480)) end;
  if n.status in ('scheduled', 'rescheduled') and v_to > now() then
    if m.id is null then
      select o.company_name, case when public.can_see_brand(o.brand_id) then o.brand_id end into v_name, v_brand
      from public.opportunities o where o.id = n.opportunity_id;
      if n.opportunity_id is null then
        select b.name, b.id into v_name, v_brand from public.brands b where b.id = n.brand_id;
      end if;
      v_booked := public.save_meeting(null,
        jsonb_build_object('kind', 'client_call', 'starts_at', n.scheduled_at, 'ends_at', v_to,
          'opportunity_id', n.opportunity_id, 'brand_id', v_brand,
          'title', left(case n.kind when 'sales_call' then 'Sales call' when 'c1' then 'C1 call' when 'c2' then 'C2 call'
                                    when 'growth_plan' then 'Growth plan call' when 'negotiation' then 'Negotiation call'
                                    else 'Account review' end || coalesce(': ' || v_name, ''), 200)),
        case when n.owner_id is null then '[]' else jsonb_build_array(jsonb_build_object('person_id', n.owner_id, 'required', true)) end,
        '{}', v_reason, p_seen);
      if not (v_booked ->> 'saved')::boolean then
        return v_booked;
      end if;
    elsif n.scheduled_at is distinct from m.starts_at or n.owner_id is distinct from c.owner_id then
      -- Another time: everybody who must be there. Another person only: that person.
      v_conflicts := coalesce((select jsonb_agg(to_jsonb(x)) from public.meeting_conflicts(n.scheduled_at, v_to,
        case when n.scheduled_at is distinct from m.starts_at
             then array_remove(case when n.owner_id is distinct from c.owner_id and c.owner_id is distinct from m.organizer_id
                                    then array_remove(m.required, c.owner_id) else m.required end, n.owner_id) else '{}' end
          || array_remove(array[n.owner_id], null), m.id) x), '[]');
      -- Shown, as save_meeting asks it.
      if v_conflicts <> '[]' and (v_reason is null or exists (
           select 1 from jsonb_to_recordset(v_conflicts) k(person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid)
           where not exists (
             select 1 from jsonb_to_recordset(coalesce(p_seen, '[]')) s(person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid)
             where s.person_id = k.person_id and s.meeting_id is not distinct from k.meeting_id
               and s.busy_from <= k.busy_from and s.busy_to >= k.busy_to))) then
        return jsonb_build_object('saved', false, 'conflicts', v_conflicts);
      end if;
      -- For private.call_moves_meeting, which moves the meeting in this same statement.
      perform set_config('kiganto.call_conflict_reason', case when v_conflicts <> '[]' then v_reason else '' end, true);
    end if;
  end if;

  if p_version is null then
    insert into public.calls (id, opportunity_id, brand_id, kind, status, scheduled_at, held_at, owner_id, notes, decisions,
                              next_action, next_follow_up_at)
    values (n.id, n.opportunity_id, n.brand_id, n.kind, n.status, n.scheduled_at, n.held_at, n.owner_id, n.notes, n.decisions,
            n.next_action, n.next_follow_up_at)
    returning * into n;
  else
    update public.calls x
    set status = n.status, scheduled_at = n.scheduled_at, held_at = n.held_at, owner_id = n.owner_id, notes = n.notes,
        decisions = n.decisions, next_action = n.next_action, next_follow_up_at = n.next_follow_up_at
    where x.id = c.id
    returning * into n;
  end if;
  perform set_config('kiganto.call_conflict_reason', '', true);
  if v_booked is not null then
    perform private.link_call_meeting(n.id, (v_booked ->> 'id')::uuid);
  end if;
  return jsonb_build_object('saved', true, 'id', n.id, 'updated_at', n.updated_at);
end $$;
comment on function public.save_call(uuid, jsonb, timestamptz, text, jsonb) is
  'P5 sales (docs/02 F3, F7, F16): saves a call as the caller. One that is still to come gets its meeting in the same step, or moves it; a clash without a reason saves nothing and comes back, as in save_meeting.';

-- =====================================================================================================
-- C. The two stay together
-- =====================================================================================================
-- A trigger and not part of save_call: a call is also taken with one press, and handed over when somebody leaves.
create function private.call_moves_meeting() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m public.meetings;
  v_reason text := nullif(current_setting('kiganto.call_conflict_reason', true), '');
begin
  select * into m from public.meetings x where x.id = new.meeting_id and x.status = 'scheduled' for update;
  if not found or new.status = 'no_show' then
    return null;  -- nobody came: the meeting stays as it was, and moves when the call is planned anew
  end if;
  if new.status in ('cancelled', 'completed') then
    -- Held before its time: the time that was kept for it is free again.
    update public.meetings set status = case when new.status = 'completed' and m.starts_at <= now() then 'done' else 'cancelled' end
    where id = m.id;
    return null;
  end if;
  -- Off before the move and on after it, so that nobody is told of a move that is not theirs.
  if new.owner_id is distinct from old.owner_id then
    update public.meeting_participants mp set removed_at = now()
    where mp.meeting_id = m.id and mp.person_id = old.owner_id and mp.person_id <> m.organizer_id and mp.removed_at is null;
  end if;
  if new.scheduled_at <> m.starts_at then
    update public.meetings set starts_at = new.scheduled_at, ends_at = new.scheduled_at + (m.ends_at - m.starts_at), conflict_reason = v_reason
    where id = m.id;
  elsif v_reason is not null then
    update public.meetings set conflict_reason = v_reason where id = m.id;
  end if;
  if new.owner_id is distinct from old.owner_id and new.owner_id is not null then
    insert into public.meeting_participants as mp (meeting_id, person_id, required, response)
    values (m.id, new.owner_id, true, case when new.owner_id = public.current_person_id() then 'accepted' else 'needs_action' end::public.rsvp)
    on conflict (meeting_id, person_id, external_email) do update
      set required = true, removed_at = null,
          response = case when mp.removed_at is not null then excluded.response else mp.response end;
  end if;
  return null;
end $$;
comment on function private.call_moves_meeting() is
  'P5 sales (docs/02 F16): a call that moves, is cancelled, held or taken by someone else changes its meeting.';
create trigger call_moves_meeting after update on public.calls
  for each row when (new.meeting_id is not null
                     and (new.scheduled_at, new.status, new.owner_id) is distinct from (old.scheduled_at, old.status, old.owner_id))
  execute function private.call_moves_meeting();

create function private.meeting_moves_call() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'cancelled' then
    update public.calls c set status = 'cancelled' where c.meeting_id = new.id and c.status in ('scheduled', 'rescheduled');
  elsif new.status = 'scheduled' then
    update public.calls c set scheduled_at = new.starts_at
    where c.meeting_id = new.id and c.status in ('scheduled', 'rescheduled') and c.scheduled_at <> new.starts_at;
  end if;
  return null;
end $$;
comment on function private.meeting_moves_call() is
  'P5 sales (docs/02 F16): the meeting of a planned call was moved or cancelled, in the panel or in Google Calendar: so is the call.';
create trigger meetings_40_call after update on public.meetings
  for each row when ((new.starts_at, new.status) is distinct from (old.starts_at, old.status))
  execute function private.meeting_moves_call();

-- The meeting of a call stays a client call on the same deal or brand, else it would leave the views it was made for.
create function private.guard_call_meetings() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.calls c where c.meeting_id = new.id
               and (new.kind <> 'client_call' or new.opportunity_id is distinct from c.opportunity_id
                    or (c.opportunity_id is null and new.brand_id is distinct from c.brand_id))) then
    raise exception using errcode = '42501', message = 'meetings: the meeting of a planned call keeps its kind and its deal or brand';
  end if;
  return new;
end $$;
comment on function private.guard_call_meetings() is 'P5 sales: the meeting of a call keeps its kind and its deal or brand.';
create trigger guard_call_meetings before update on public.meetings
  for each row when ((new.kind, new.opportunity_id, new.brand_id) is distinct from (old.kind, old.opportunity_id, old.brand_id))
  execute function private.guard_call_meetings();

revoke all on function private.edits_call_of(uuid), private.call_meeting(uuid), private.link_call_meeting(uuid, uuid),
  private.call_moves_meeting(), private.meeting_moves_call(), private.guard_call_meetings()
  from public, anon, authenticated, service_role;
grant execute on function private.edits_call_of(uuid), private.call_meeting(uuid), private.link_call_meeting(uuid, uuid) to authenticated;
revoke all on function public.save_call(uuid, jsonb, timestamptz, text, jsonb) from public, anon;
grant execute on function public.save_call(uuid, jsonb, timestamptz, text, jsonb) to authenticated;
