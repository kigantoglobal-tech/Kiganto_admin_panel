-- P5-FIX, second look (orchestration/reports/P5-DESIGN-review-2.md, minor 3 and 5) and two pages that asked row by row.
--
--   A  end_ad_request         a request for a new ad that nobody needs any more is closed with the reason, by either side
--   B  home, weekly summaries who led the department when the summary was due, as the alert and the page ask
--   C  handoffs_to_move       /studio: which open requests the caller may move on, in one call
--      meetings_busy          /calendar: the busy times of a week, in one call
create function pg_temp.patch_second_look(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5-FIX second look: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================================================
-- A. No longer needed
-- =====================================================================================================
-- Since such a request is done only together with its new ad, one whose ad was stopped had no end: it stayed open, became
-- overdue, and the ad could not be asked for again. It ends as declined, whose reason says that nobody needs it; the ad is
-- free for a new request (the unique index counts open ones). Requested or accepted; accepted_by and accepted_at stay.
-- Whoever is on a side of it (handoff_side: who asked, their cover, the leads of both departments, the two at the top).
-- Its task, when there is one, is left alone: whoever has it closes or keeps it.
create function public.end_ad_request(p_handoff_id uuid, p_reason text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  h public.handoffs;
  v_reason text := nullif(btrim(p_reason, E' \t\r\n'), '');
begin
  if public.current_person_id() is not null then
    select * into h from public.handoffs x where x.id = p_handoff_id for update;
  end if;
  -- One answer for a request that does not exist and one the caller has no part in.
  if h.id is null or public.handoff_side(h.from_department_id, h.to_department_id, h.requested_by) = 'none' then
    raise exception using errcode = '42501', message = 'end_ad_request: no request you can close';
  end if;
  if h.ad_creative_id is null then
    raise exception using errcode = '22023', message = 'end_ad_request: this handoff does not ask for a new ad';
  end if;
  if h.status not in ('requested', 'accepted') then
    raise exception using errcode = '22023', message = 'end_ad_request: this request is closed';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception using errcode = '22023', detail = 'reason', message = 'end_ad_request: a reason of 1 to 500 characters';
  end if;
  update public.handoffs x set status = 'declined', decline_reason = 'No longer needed: ' || v_reason where x.id = h.id;
end $$;
comment on function public.end_ad_request(uuid, text) is
  'P5-FIX (docs/02 F9): closes an open request to replace an ad because nobody needs it any more, with the reason; the ad can be asked for again. Either side of the handoff (handoff_side). Checks the caller.';

-- BH-03, DMH-03 and OPS-02 ask whether a handoff was accepted by its day. One that nobody needed any more says nothing about that.
select pg_temp.patch_second_look('kpi.handoff_facts(date,date,text)', '  where p_within is null
     or h.departments <@ (select kpi.departments_in(u.id, p_to) from public.business_units u where u.code = p_within);',
  '  where not (d.was ->> ''ad_creative_id'' is not null and d.was ->> ''status'' = ''declined'' and coalesce(d.was ->> ''decline_reason'', '''') like ''No longer needed: %'')
    and (p_within is null
         or h.departments <@ (select kpi.departments_in(u.id, p_to) from public.business_units u where u.code = p_within));');

-- =====================================================================================================
-- B. Weekly summaries on the home
-- =====================================================================================================
select pg_temp.patch_second_look('private.home_facts(text)', 'work.in_panel_on(d.lead_person_id, v_monday - 7,', 'work.in_panel_on(work.lead_on(d.id, x.due), v_monday - 7,');

-- =====================================================================================================
-- C. One call for a page
-- =====================================================================================================
-- Both run as the caller and ask the function for one record, so they can say nothing else than that one does.
create function public.handoffs_to_move(p_ids uuid[]) returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp as $$
  select h.id from private.at_most(p_ids, 200) x join public.handoffs h on h.id = x
  where h.status in ('requested', 'accepted')
    and public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by,
          case h.status when 'requested' then 'accepted' else 'done' end::public.handoff_status, h.accepted_by, h.accepted_at);
$$;
comment on function public.handoffs_to_move(uuid[]) is
  'P5-FIX: of these handoffs (at most 200) the ones the caller may accept, or close when they are accepted: public.can_write_handoff for each.';

create function public.meetings_busy(p_asks jsonb)
  returns table (person_id uuid, busy_from timestamptz, busy_to timestamptz, meeting_id uuid, title text)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if jsonb_typeof(p_asks) is distinct from 'array' or jsonb_array_length(p_asks) > 40 then
    raise exception using errcode = '22023', message = 'meetings_busy: a list of at most 40 questions';
  end if;
  return query
  select c.* from jsonb_to_recordset(p_asks) a("from" timestamptz, "to" timestamptz, people uuid[])
  cross join lateral public.meeting_conflicts(a."from", a."to", a.people) c;
end $$;
comment on function public.meetings_busy(jsonb) is
  'P5-FIX: public.meeting_conflicts for each of [{"from", "to", "people"}], at most 40, one after the other.';

revoke all on function public.end_ad_request(uuid, text), public.handoffs_to_move(uuid[]), public.meetings_busy(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.end_ad_request(uuid, text), public.handoffs_to_move(uuid[]), public.meetings_busy(jsonb) to authenticated;
