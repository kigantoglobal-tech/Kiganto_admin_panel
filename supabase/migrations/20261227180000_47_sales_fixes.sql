-- P5 sales, fix round (P5-round2-sales-review F-1 to F-8).
--
--   F-1  a no-show call that gets another person: that person is on its meeting too
--   F-2  who may not change the call cancels or moves only the meeting: the call stays planned, is no longer tied to it, and
--        whoever has to act is told
--   F-3  a no-show call whose meeting is moved to a time still to come is planned again
--   F-4  who reviews many tasks at once is worked out once for tasks of the same kind, not for each of them
--   F-5  a performance percentage has at most two decimals, in the file as on the form
--   F-6  a call that moves while the organiser of its meeting has left gets a new meeting; and Google Calendar, which cannot
--        be changed for somebody who left, is named on the meeting instead of being left out without a word
--   F-7  the draft of a SOW line is saved only while its SOW is being written, under the lock an approval takes
--   F-8  a call that has a meeting keeps its deal, its brand and its type
create function pg_temp.patch_p5_sales_fixes(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 sales fixes: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- F-1. Another person on a no-show call
-- =====================================================================================================
select pg_temp.patch_p5_sales_fixes('private.call_moves_meeting()',
  '  if not found or new.status = ''no_show'' then
    return null;  -- nobody came: the meeting stays as it was, and moves when the call is planned anew
  end if;',
  '  if not found then
    return null;
  end if;',
  '  if new.scheduled_at <> m.starts_at then',
  '  -- Nobody came: the meeting stays where it was, and moves when the call is planned anew. Its people follow the call.
  if new.status = ''no_show'' then
    null;
  elsif new.scheduled_at <> m.starts_at then');

-- =====================================================================================================
-- F-2 and F-3. The meeting moves or is cancelled
-- =====================================================================================================
-- May the caller change this call? As calls_update.
create function private.edits_call(p_call_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (c.opportunity_id is null or public.can_edit_opportunity(c.opportunity_id))
                      and (c.brand_id is null or public.can_edit_brand(c.brand_id))
                   from public.calls c where c.id = p_call_id), false);
$$;
comment on function private.edits_call(uuid) is 'P5 sales: may the caller change this call (as the policy calls_update).';
-- Asked for somebody else through threads.person_sees, the only function that switches claims, as task_approval is. No
-- remark can be started on it (threads.record_types).
select pg_temp.patch_p5_sales_fixes('public.can_see_thread_record(text, uuid, text)',
  '    when p_record_type = ''task_approval'' then',
  E'    when p_record_type = ''call_change'' then private.edits_call(p_record_id)\n    when p_record_type = ''task_approval'' then');
create function private.could_change_call(p_person uuid, p_call uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.can_be_told(p_person) and threads.person_sees(p_person, 'call_change', p_call, null);
$$;
comment on function private.could_change_call(uuid, uuid) is
  'P5 sales: may this person, signed in, change this call? False without a login or access.';

-- Who has to book it again: whoever has the call, else the deal's owner, and the Account Manager; only people who can change
-- the call, never whoever took the meeting away. Nobody of them: the Head of Sales, or the
-- Business Head when a message would not reach them.
create function private.tell_call_without_meeting(p_call uuid, p_was public.meetings, p_now public.meetings, p_by uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.calls;
  o public.opportunities;
  b public.brands;
  v_first uuid;
  v_manager uuid;
  v_people uuid[];
begin
  select * into strict c from public.calls x where x.id = p_call;
  select * into o from public.opportunities x where x.id = c.opportunity_id;
  select * into b from public.brands x where x.id = c.brand_id;
  select x.id into v_first from unnest(array[c.owner_id, o.owner_id]) with ordinality x(id, n)
  where x.id is distinct from p_by and private.could_change_call(x.id, c.id) order by x.n limit 1;
  v_manager := coalesce(o.account_manager_id, b.account_manager_id);
  v_people := array_remove(array[v_first, case when v_manager is distinct from p_by and private.could_change_call(v_manager, c.id) then v_manager end], null);
  if cardinality(v_people) = 0 then
    v_first := alerts.sales_owner('{}');
    v_people := array[case when private.can_be_told(v_first) then v_first else setup.holder('business_head') end];
  end if;
  perform threads.notify('meeting_invite', 'assigned', v_people, p_by,
    'A call needs a new meeting: ' || p_was.title,
    'The meeting on ' || work.page_time(p_was.starts_at) || case when p_now.status = 'cancelled' then ' was cancelled' else ' was moved' end
      || ' by somebody who cannot change the call. The call is still planned for ' || work.page_time(c.scheduled_at)
      || '. Open it and save it to book a new meeting, or move it.',
    case when o.id is not null then '/sales/' || o.code else '/brands/' || b.slug end, null,
    case when o.id is not null then 'opportunity' else 'brand' end, coalesce(o.id, b.id));
end $$;
comment on function private.tell_call_without_meeting(uuid, public.meetings, public.meetings, uuid) is
  'P5 sales: tells whoever has the call, else the deal''s owner, and the Account Manager that its meeting is off and a new one is needed; the Head of Sales when none of them can.';

create or replace function private.meeting_moves_call() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.calls;
  v_by uuid := coalesce(public.current_person_id(), new.organizer_id);
begin
  select * into c from public.calls x where x.meeting_id = new.id and x.status in ('scheduled', 'rescheduled', 'no_show') for update;
  if not found or not (new.status = 'cancelled' and c.status <> 'no_show'
                       or new.status = 'scheduled' and c.scheduled_at <> new.starts_at and (c.status <> 'no_show' or new.ends_at > now())) then
    return null;  -- the call says the same already: it moved its meeting itself, or it is over
  end if;
  -- In the panel by whoever is signed in; from Google Calendar, where nobody is, by the organiser.
  if not (case when public.current_person_id() is null then private.could_change_call(new.organizer_id, c.id) else private.edits_call(c.id) end) then
    update public.calls x set meeting_id = null where x.id = c.id;
    if c.status <> 'no_show' then
      begin
        perform private.tell_call_without_meeting(c.id, old, new, v_by);
      exception when others then
        raise warning 'meeting_moves_call: nobody was told that a call lost its meeting (%)', sqlstate;
      end;
    end if;
    return null;
  end if;
  if new.status = 'cancelled' then
    update public.calls x set status = 'cancelled' where x.id = c.id;
  else
    -- Nobody came, and there is a new time: it is planned again.
    update public.calls x set scheduled_at = new.starts_at, status = case when c.status = 'no_show' then 'rescheduled' else c.status end
    where x.id = c.id;
  end if;
  return null;
end $$;
comment on function private.meeting_moves_call() is
  'P5 sales (docs/02 F16): the meeting of a call was moved or cancelled, in the panel or in Google Calendar: so is the call, when whoever did it (from Google: the organiser) may change the call. Else the call stays as it was, without a meeting, and whoever has to act is told.';

-- =====================================================================================================
-- F-6. The organiser has left
-- =====================================================================================================
-- The meeting of a call whose organiser can no longer sign in: its other people, and whether Google Calendar has it. Null in
-- every other case, and for whoever may not change the call.
create function private.leaver_meeting(p_call_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'in_google', m.gcal_event_id is not null,
    'guests', exists (select 1 from public.meeting_participants g where g.meeting_id = m.id and g.external_email is not null and g.removed_at is null),
    'people', coalesce((select jsonb_agg(jsonb_build_object('person_id', mp.person_id, 'required', mp.required))
                        from public.meeting_participants mp
                        where mp.meeting_id = m.id and mp.person_id is not null and mp.removed_at is null
                          and mp.person_id <> m.organizer_id and mp.response is distinct from 'declined'), '[]'))
  from public.calls c join public.meetings m on m.id = c.meeting_id and m.status = 'scheduled'
  where c.id = p_call_id and private.edits_call(c.id) and not auth_hooks.person_has_access(m.organizer_id);
$$;
comment on function private.leaver_meeting(uuid) is
  'P5 sales: the scheduled meeting of a call whose organiser has left, for whoever may change the call; else null.';
create function private.drop_leaver_meeting(p_call_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if private.leaver_meeting(p_call_id) is null then
    raise exception using errcode = '42501', message = 'You cannot plan this call.';
  end if;
  select c.meeting_id into v_id from public.calls c where c.id = p_call_id;
  -- Off the call first: the call goes on.
  update public.calls c set meeting_id = null where c.id = p_call_id;
  update public.meetings m set status = 'cancelled' where m.id = v_id;
end $$;
comment on function private.drop_leaver_meeting(uuid) is
  'P5 sales: calls off the meeting of a call whose organiser has left, so that public.save_call books a new one in its place.';

select pg_temp.patch_p5_sales_fixes('public.save_call(uuid, jsonb, timestamptz, text, jsonb)',
  '  v_brand uuid;
begin', '  v_brand uuid;
  v_left jsonb;  -- the meeting of somebody who left, when the call moves away from it
begin',
  '    if m.id is null then
      select o.company_name', '    if m.id is not null and (n.scheduled_at is distinct from m.starts_at or n.owner_id is distinct from c.owner_id) then
      v_left := private.leaver_meeting(c.id);
    end if;
    if m.id is null or v_left is not null then
      select o.company_name',
  '      v_booked := public.save_meeting(null,', '      begin
      if v_left is not null then
        perform private.drop_leaver_meeting(c.id);
      end if;
      v_booked := public.save_meeting(null,',
  '        case when n.owner_id is null then ''[]'' else jsonb_build_array(jsonb_build_object(''person_id'', n.owner_id, ''required'', true)) end,',
  '        case when n.owner_id is null then ''[]'' else jsonb_build_array(jsonb_build_object(''person_id'', n.owner_id, ''required'', true)) end
          || coalesce((select jsonb_agg(e) from jsonb_array_elements(v_left -> ''people'') e
                       where (e ->> ''person_id'')::uuid is distinct from c.owner_id), ''[]''),',
  '      if not (v_booked ->> ''saved'')::boolean then
        return v_booked;
      end if;', '      if not (v_booked ->> ''saved'')::boolean then
        raise exception using errcode = ''P5CLA'', message = ''a clash: nothing is saved'';
      end if;
      exception when sqlstate ''P5CLA'' then
        return v_booked;  -- the old meeting is there again
      end;',
  '''updated_at'', n.updated_at);', '''updated_at'', n.updated_at)
    || case when v_left is null then ''{}'' else jsonb_build_object(''organiser_left'', v_left - ''people'') end;');

-- Whoever changed it, and from whichever page: an event in the calendar of somebody who left cannot be changed any more. The
-- sync used to leave such a meeting out without a word; now the meeting says so, and is asked again once it changes.
select pg_temp.patch_p5_sales_fixes('public.calendar_work(boolean)',
  '  -- A run asked for by a saved meeting only sends;',
  '  update public.meetings m set gcal_error = ''organiser_left''
  where m.gcal_synced_at is null and m.gcal_error is null and m.gcal_event_id is not null and m.ends_at > now()
    and m.status in (''scheduled'', ''cancelled'') and not auth_hooks.person_has_access(m.organizer_id);
  -- A run asked for by a saved meeting only sends;');

-- =====================================================================================================
-- F-4. Who reviews many tasks
-- =====================================================================================================
-- p_tasks are tasks of one department, assignee, giver, brand, project, milestone, unit and stored reviewer: whether somebody
-- could approve them is the same for all of them but for the ones they worked on, which is asked for each.
create function private.reviews_go_to(p_tasks uuid[], p_reviewer uuid, p_department uuid, p_assignee uuid, p_assigned_by uuid, p_not uuid)
  returns table (task_id uuid, person_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_lead uuid;
  v_owner uuid;
  v_left uuid[] := p_tasks;
  v_ids uuid[];
  v_asked uuid[] := '{}';
  x uuid;
begin
  if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer) then
    return query select t, p_reviewer from unnest(p_tasks) t;
    return;
  end if;
  select d.lead_person_id into v_lead from public.departments d where d.id = p_department;
  if v_lead is distinct from p_assignee and v_lead is distinct from p_not and private.can_be_told(v_lead) then
    return query select t, v_lead from unnest(p_tasks) t;
    return;
  end if;
  v_owner := alerts.lead_of(p_department, p_assignee);
  foreach x in array array[p_assigned_by, v_owner]
                     || alerts.targets('{team_lead}', coalesce(v_owner, p_assignee), p_department)
                     || alerts.targets('{unit_head}', coalesce(v_owner, p_assignee), p_department)
                     || setup.holder('business_head') loop
    exit when cardinality(v_left) = 0;
    continue when x is null or x = any (v_asked) or x is not distinct from p_assignee or x is not distinct from p_not;
    v_asked := v_asked || x;
    v_ids := array(select t from unnest(v_left) t where not private.worked_on_task(t, x));
    if cardinality(v_ids) > 0 and private.could_approve_task(x, v_ids[1]) then
      return query select t, x from unnest(v_ids) t;
      v_left := array(select t from unnest(v_left) t except select t from unnest(v_ids) t);
    end if;
  end loop;
end $$;
comment on function private.reviews_go_to(uuid[], uuid, uuid, uuid, uuid, uuid) is
  'P5 notify (docs/03 §6 task_submitted): who is told that these tasks of one kind wait for review: the reviewer, the department''s lead, whoever gave them, then upwards; somebody with a login, and past the lead somebody who could approve them. No row: nobody.';
-- One task: the same rule.
create or replace function private.review_goes_to(p_task uuid, p_reviewer uuid, p_department uuid, p_assignee uuid, p_assigned_by uuid, p_not uuid)
  returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select r.person_id from private.reviews_go_to(array[p_task], p_reviewer, p_department, p_assignee, p_assigned_by, p_not) r;
$$;

select pg_temp.patch_p5_sales_fixes('private.work_tasks_tell()',
  $o$    select x.kind, x.person, array_agg(n.id order by n.due_at, n.id) as ids
    from new_rows n join old_rows o on o.id = n.id
    cross join lateral ($o$,
  $n$    with ask as materialized (
      -- 1: handed in. 2 and 3: it waits already and may go to somebody else, now and before the change.
      select w.which, n.id, case w.which when 3 then o.reviewer_id else n.reviewer_id end as reviewer_id,
             case w.which when 3 then o.department_id else n.department_id end as department_id,
             n.assignee_id, n.assigned_by, n.brand_id, n.project_id, n.milestone_id, n.unit_id,
             n.reviewer_id as reviewer_now, n.department_id as department_now
      from new_rows n join old_rows o on o.id = n.id
      join (values (1), (2), (3)) w(which) on (w.which = 1) = (o.status not in ('submitted', 'under_review'))
      where n.status in ('submitted', 'under_review')
        and (w.which = 1 or (n.reviewer_id, n.department_id) is distinct from (o.reviewer_id, o.department_id))
    ), goes as materialized (
      select g.which, r.task_id, r.person_id
      from (select a.which, a.reviewer_id, a.department_id, a.assignee_id, a.assigned_by, array_agg(a.id order by a.id) as ids
            from ask a
            group by a.which, a.reviewer_id, a.department_id, a.assignee_id, a.assigned_by, a.brand_id, a.project_id, a.milestone_id,
                     a.unit_id, a.reviewer_now, a.department_now) g
      cross join lateral private.reviews_go_to(g.ids, g.reviewer_id, g.department_id, g.assignee_id, g.assigned_by,
                                               case g.which when 1 then me end) r
    ), review as materialized (
      select w.task_id, w.person_id from goes w left join goes b on b.which = 3 and w.which = 2 and b.task_id = w.task_id
      where w.which <> 3 and w.person_id is distinct from b.person_id
    )
    select x.kind, x.person, array_agg(n.id order by n.due_at, n.id) as ids
    from new_rows n join old_rows o on o.id = n.id
    left join review v on v.task_id = n.id
    cross join lateral ($n$,
  $o$      select 'task_submitted', private.review_goes_to(n.id, n.reviewer_id, n.department_id, n.assignee_id, n.assigned_by, me)
      where n.status in ('submitted', 'under_review') and o.status not in ('submitted', 'under_review')
      union all
      -- It waits already and goes to somebody else: another reviewer or none, or another department.
      select 'task_submitted', w.now_with
      from (select private.review_goes_to(n.id, n.reviewer_id, n.department_id, n.assignee_id, n.assigned_by, null) as now_with,
                   private.review_goes_to(n.id, o.reviewer_id, o.department_id, n.assignee_id, n.assigned_by, null) as before
            where n.status in ('submitted', 'under_review') and o.status in ('submitted', 'under_review')
              and (n.reviewer_id, n.department_id) is distinct from (o.reviewer_id, o.department_id)) w
      where w.now_with is distinct from w.before
$o$,
  $n$      select 'task_submitted', v.person_id where v.person_id is not null
$n$);

-- =====================================================================================================
-- F-5. Two decimals
-- =====================================================================================================
select pg_temp.patch_p5_sales_fixes('private.performance_terms_problem(jsonb)',
  'then (p_terms ->> ''rate'')::numeric > 0 and (p_terms ->> ''rate'')::numeric <= 100 end, false)',
  'then (p_terms ->> ''rate'')::numeric > 0 and (p_terms ->> ''rate'')::numeric <= 100
                                                 and (p_terms ->> ''rate'')::numeric = round((p_terms ->> ''rate'')::numeric, 2) end, false)',
  'must have a rate above 0 and up to 100, as a number:', 'must have a rate above 0 and up to 100, as a number with at most two decimals:');
select pg_temp.patch_p5_sales_fixes('private.check_performance_terms()',
  'a percentage above 0 and up to 100,', 'a percentage above 0 and up to 100 with at most two decimals,');

-- =====================================================================================================
-- F-7. The draft of a SOW line
-- =====================================================================================================
-- Null: the SOW is not being written any more, or the line is not the one that was opened. The SOW's row is locked first, as
-- approve_sow locks it: an approval that came first is seen, and one that comes later sees this line.
create function public.draft_sow_line(p_line_id uuid, p_line jsonb, p_version timestamptz) returns timestamptz
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  l public.sow_items;
begin
  perform 1 from public.sows s
  where s.id = (select i.sow_id from public.sow_items i where i.id = p_line_id) and s.status = 'draft' and s.approved_at is null
  for update;
  if not found then
    return null;
  end if;
  select * into l from public.sow_items i where i.id = p_line_id and i.updated_at = p_version and i.archived_at is null;
  if not found then
    return null;
  end if;
  l := jsonb_populate_record(l, p_line);
  update public.sow_items i
  set service_id = l.service_id, deliverable = l.deliverable, quantity_per_month = l.quantity_per_month, unit = l.unit,
      owner_department_id = l.owner_department_id, timeline = l.timeline, exclusions = l.exclusions,
      acceptance_criteria = l.acceptance_criteria, goal_metric = l.goal_metric
  where i.id = p_line_id and i.updated_at = p_version
  returning i.updated_at into l.updated_at;
  return case when found then l.updated_at end;
end $$;
comment on function public.draft_sow_line(uuid, jsonb, timestamptz) is
  'P5 sales (docs/09 §6): the 5-second draft of a SOW line, as the caller, only while its SOW is a draft without an approval. Returns the new version, or null when nothing was saved.';

-- =====================================================================================================
-- F-8. A call with a meeting stays where it is
-- =====================================================================================================
select pg_temp.patch_p5_sales_fixes('private.guard_calls()',
  '    -- D. An account review clears',
  '    if tg_op = ''UPDATE'' and old.meeting_id is not null
       and (new.kind, new.opportunity_id, new.brand_id) is distinct from (old.kind, old.opportunity_id, old.brand_id) then
      raise exception using errcode = ''P0001'', detail = ''call_has_meeting'',
        message = ''This call has a meeting in the calendar, so its type, its deal and its brand stay. Cancel it and plan a new one.'';
    end if;
    -- D. An account review clears');

revoke all on function private.edits_call(uuid), private.could_change_call(uuid, uuid),
  private.tell_call_without_meeting(uuid, public.meetings, public.meetings, uuid), private.leaver_meeting(uuid),
  private.drop_leaver_meeting(uuid), private.reviews_go_to(uuid[], uuid, uuid, uuid, uuid, uuid),
  private.review_goes_to(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.leaver_meeting(uuid), private.drop_leaver_meeting(uuid) to authenticated;
revoke all on function public.draft_sow_line(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.draft_sow_line(uuid, jsonb, timestamptz) to authenticated;
