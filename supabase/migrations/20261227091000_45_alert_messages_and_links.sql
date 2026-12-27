-- P5 notify (audit A-7, A-8, A-9, S-7): messages that did not reach anybody, or led to a list.
-- Changes lines of a shared function where they stand: old, new, old, new, ... and stops when one is not there once.
create function pg_temp.patch_notify(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 notify: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- A-8. The three kinds nothing sent: the first message of these alerts goes out as the kind docs/03a has for it. So a
-- remark that is late is emailed at once, not after half an hour unread. An alert somebody set to critical stays
-- alert_raised, which alone goes by WhatsApp too.
-- =====================================================================================================
create function alerts.own_kind(p_kind text, p_alert public.alerts) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_kind <> 'alert_raised' or p_alert.severity = 'critical' then p_kind
              else case p_alert.rule_code when 'remark_overdue' then 'remark_overdue'
                                          when 'meeting_conflict' then 'meeting_conflict'
                                          when 'call_unclaimed' then 'call_claim_needed'
                                          else p_kind end end;
$$;
comment on function alerts.own_kind(text, public.alerts) is
  'P5 notify (docs/03a): the notification kind of an alert''s first message: remark_overdue, meeting_conflict and call_claim_needed for the rules that have one, else alert_raised.';
revoke all on function alerts.own_kind(text, public.alerts) from public, anon, authenticated, service_role;
select pg_temp.patch_notify('alerts.tell(public.alerts, text, text, uuid[], text)',
  E'    threads.notify(\n      p_kind, p_reason, p_people, null, p_title, p_alert.detail, p_alert.link_path, p_alert.link_query,\n      p_alert.record_type, p_alert.record_id, null, null, p_alert.id,\n      case when p_kind = ''alert_raised'' then alerts.priority_of(p_alert.severity) end,',
  E'    threads.notify(\n      alerts.own_kind(p_kind, p_alert), p_reason, p_people, null, p_title, p_alert.detail, p_alert.link_path, p_alert.link_query,\n      p_alert.record_type, p_alert.record_id, null, null, p_alert.id,\n      case when alerts.own_kind(p_kind, p_alert) = ''alert_raised'' then alerts.priority_of(p_alert.severity) end,');

-- Who covers for somebody's alerts gets these as before; and the alert's window counts them among who was told.
select pg_temp.patch_notify('access.cover_of(text)',
  $o$('alert_raised', 'alert_escalated', 'alert_auto_resolved')$o$,
  $n$('alert_raised', 'alert_escalated', 'alert_auto_resolved', 'remark_overdue', 'meeting_conflict', 'call_claim_needed')$n$);
select pg_temp.patch_notify('private.alert_facts(uuid)',
  $o$n.kind in ('alert_raised', 'alert_escalated')$o$, $n$n.kind <> 'alert_auto_resolved'$n$);

-- =====================================================================================================
-- A-9. A handoff to a department without a lead (or whose lead has left): the unit's head, else the Operations Head, else
-- the Business Head. They can accept it, or name a lead.
-- =====================================================================================================
create function alerts.handoff_owner(p_department uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select d.lead_person_id from public.departments d where d.id = p_department and auth_hooks.person_has_access(d.lead_person_id)),
    (select u.head_person_id from public.departments d join public.business_units u on u.id = d.unit_id
     where d.id = p_department and auth_hooks.person_has_access(u.head_person_id)),
    setup.holder('operations_head'), setup.holder('business_head'));
$$;
comment on function alerts.handoff_owner(uuid) is
  'P5 notify (docs/03a handoff_not_accepted): who answers for a handoff to this department: its lead, else the head of its unit, else the Operations Head, else the Business Head.';
revoke all on function alerts.handoff_owner(uuid) from public, anon, authenticated, service_role;

select pg_temp.patch_notify('alerts.rule_handoff_not_accepted(timestamptz)',
  'h.id, td.lead_person_id,', 'h.id, o.owner,',
  $o$|| '; not yet accepted by ' || alerts.name_of(td.lead_person_id),$o$,
  $n$|| case when o.owner = td.lead_person_id then '; not yet accepted by ' || alerts.name_of(o.owner)
                   else '; not yet accepted. ' || td.name || ' has no lead who could accept it' end,$n$,
  '  where h.status = ''requested'' and td.lead_person_id is not null',
  E'  cross join lateral (select alerts.handoff_owner(td.id) as owner) o\n  where h.status = ''requested'' and o.owner is not null',
  E'* work.day_hours(),\n                                   td.lead_person_id)', E'* work.day_hours(),\n                                   o.owner)');

-- =====================================================================================================
-- A-7. Replies nobody read, in the morning digest (docs/03a: remark_reply, email "digest").
-- =====================================================================================================
-- One line for each remark. Once: as with what was held back, a reply counts as listed when the digest that listed it was
-- sent. Not here: a remark that stands in the digest already because it waits for this person, what delivery.held_back
-- lists, and what they muted.
create function delivery.unread_replies(p_person uuid, p_now timestamptz)
  returns table (ids uuid[], label text, link text, rn bigint, total bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  with unread as materialized (
    select m.id, m.thread_id, m.title, m.created_at, m.link_path || coalesce('?' || nullif(m.link_query, ''), '') as link
    from public.notifications m
    where m.recipient_id = p_person and m.kind = 'remark_reply' and m.thread_id is not null
      and m.created_at > p_now - interval '31 days' and m.created_at <= p_now
      and m.read_at is null and m.done_at is null and (m.snoozed_until is null or m.snoozed_until <= p_now)
      and m.email_state = 'skipped' and m.email_detail = 'digest_only'
      and not exists (select 1 from public.notifications d where d.id = m.held_back_digest_id and d.email_sent_at <= p_now)
      and not exists (select 1 from public.thread_participants tp
                      where tp.thread_id = m.thread_id and tp.person_id = p_person and tp.muted)
  ), by_thread as (
    select u.thread_id, array_agg(u.id) as ids, max(u.created_at) as newest,
           (array_agg(u.title order by u.created_at desc, u.id))[1] as title,
           (array_agg(u.link order by u.created_at desc, u.id))[1] as link
    from unread u
    where u.id not in (select h.id from delivery.held_back(p_person, p_now) h)
    group by 1
  )
  select b.ids, b.title || case when cardinality(b.ids) > 1 then ' (' || cardinality(b.ids) || ' replies)' else '' end, b.link,
         row_number() over (order by b.newest desc, b.thread_id), count(*) over ()
  from by_thread b join public.threads t on t.id = b.thread_id
  where not (t.assignee_id = p_person and t.type <> 'note' and t.status in ('open', 'reopened'))
    and not (t.status = 'done_check' and exists (
          select 1 from public.thread_participants tp
          where tp.thread_id = t.id and tp.person_id = p_person and tp.role = 'raiser'))
    and threads.person_sees(p_person, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor));
$$;
comment on function delivery.unread_replies(uuid, timestamptz) is
  'P5 notify (docs/03a remark_reply): the remarks with replies this person has not read, that no sent digest has listed; the newest first, with the notifications behind each.';
revoke all on function delivery.unread_replies(uuid, timestamptz) from public, anon, authenticated, service_role;

select pg_temp.patch_notify('delivery.digest_items(uuid, timestamptz)',
  '  -- notifications a send cap held back,',
  $n$  -- replies I have not read (delivery.unread_replies)
  select coalesce(max(u.total), 0)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', u.label, 'link', u.link, 'overdue', false)
                            order by u.rn) filter (where u.rn <= 10), '[]')
    into v_count, v_items
  from delivery.unread_replies(p_person, p_now) u;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'replies', 'count', v_count, 'items', v_items);
  end if;

  -- notifications a send cap held back,$n$);
select pg_temp.patch_notify('delivery.digest_title(jsonb)',
  $o$             when 'held_back' then$o$,
  $n$             when 'replies' then case when (s ->> 'count')::int = 1 then 'remark with a new reply' else 'remarks with new replies' end
             when 'held_back' then$n$);
create or replace function delivery.mark_held_back(p_person uuid, p_digest uuid, p_now timestamptz) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.notifications m set held_back_digest_id = p_digest
  from (select h.id from delivery.held_back(p_person, p_now) h where h.rn <= 10
        union
        select unnest(u.ids) from delivery.unread_replies(p_person, p_now) u where u.rn <= 10) x
  where m.id = x.id and m.held_back_digest_id is distinct from p_digest $$;
comment on function delivery.mark_held_back(uuid, uuid, timestamptz) is
  'Marks what a digest lists as held back, and the replies it lists, with that digest (the same 10 as delivery.digest_items shows).';

-- =====================================================================================================
-- S-7. Links in emails, pushes and lists of records open the record, not the list it is in.
-- =====================================================================================================
select pg_temp.patch_notify('threads.record_facts(text, uuid, text, text)',
  'i.brand_id, ''/billing''', 'i.brand_id, ''/billing/'' || i.id',
  'a.owner_id, ''/agency/ads''', 'a.owner_id, ''/agency/ads/'' || a.id',
  'c.owner_id, ''/agency/content''', 'c.owner_id, ''/agency/content/'' || c.id',
  's.owner_id, ''/studio''', 's.owner_id, ''/studio/'' || s.id',
  'm.organizer_id, ''/calendar''', 'm.organizer_id, ''/calendar/'' || m.id');
select pg_temp.patch_notify('kpi.record_card(text, uuid)',
  'x.title, ''/decisions''', 'x.title, ''/decisions/'' || x.id',
  $o$''), '/handoffs'$o$, $n$''), '/handoffs/' || x.id$n$,
  $o$''), '/blockers'$o$, $n$''), '/blockers/' || x.id$n$,
  'x.title, ''/calendar''', 'x.title, ''/calendar/'' || x.id');
select pg_temp.patch_notify('alerts.rule_decision_overdue(timestamptz)', '''/decisions''::text', '''/decisions/'' || d.id');
