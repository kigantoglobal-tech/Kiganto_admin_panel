-- P5-T01, the fixes of the database review (orchestration/reports/P5-T01-security-db.md, 27 December 2026). The other half of
-- M-1, whoever is added as HR after they have left, is in 20261227001100_35c_founder_decisions.
--
--   A  M-1   The day that access is counted in is India's, whatever the setting timezone says.
--   B  M-2   What people write never uses up the pushes and emails of system alerts; escalations of one rule go out as one,
--              none is dropped (R2-1).
--   C  L-1   The audit log: what an entry held is read through functions only.
--   D  L-2   people_private.documents_complete is masked in the audit log.
--   E  L-3, L-5, L-7   Row estimates, 20 open HR requests a person, 50 guests a meeting, a joiner sheet without an approver.
--
-- Shared functions are changed where they stand; a line that is not found stops the migration.

create function pg_temp.patch_p5t01(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := replace(pg_get_functiondef(p_fn), chr(13), '');
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if strpos(v, replace(p_lines[i], chr(13), '')) = 0 then
      raise exception 'P5-T01: % does not contain: %', p_fn, p_lines[i];
    end if;
    v := replace(v, replace(p_lines[i], chr(13), ''), replace(p_lines[i + 1], chr(13), ''));
  end loop;
  execute v;
end $fn$;

-- =====================================================================================================
-- A. The day of access
-- =====================================================================================================
-- An exit, a cover, a place in a brand's team end by themselves when their day has passed: no row is written, so no trigger
-- looks. Read in the zone of the setting, whoever may change it (the Business Head) could bring yesterday back. The later
-- of two days would close the way west and leave the one east, where access ends early. So there is one day, from the clock
-- alone. The company works in India (G-09), so nothing changes while the setting is what it is.
create or replace function private.today() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;
comment on function private.today() is
  'The day that access is counted in (exits, covers, places in a team): India''s, whatever settings.timezone says, so nobody moves it (P5-T01, M-1). Due times and reports use work.local_date.';
grant execute on function private.today() to authenticated;

select pg_temp.patch_p5t01('auth_hooks.person_has_access(uuid)', 'work.local_date(pg_catalog.now())', 'private.today()');
-- Who covers, who comes back, when a place ends: written with the day they are read with.
select pg_temp.patch_p5t01(f.fn::regprocedure, 'work.local_date(now())', 'private.today()')
from unnest(array[
  'access.delegates_of(uuid,text)', 'access.end_grants_of_portal_admin()', 'access.end_remit_with_role()',
  'public.end_delegation(uuid)', 'private.guard_delegation_write()', 'private.ask_for_leave_decision(uuid)',
  'private.guard_return()', 'private.tell_the_other_one()', 'public.set_person_exit(uuid,date,boolean,boolean,jsonb)',
  'public.assign_policy(text,uuid,uuid)', 'private.hand_over_membership(uuid,uuid,uuid)', 'private.last_day_stays_past()',
  'private.handover_kinds()', 'setup.apply_request(uuid)']) f(fn);
select pg_temp.patch_p5t01('private.onboarding_team(uuid,uuid)', 'private.sales_today()', 'private.today()');

-- =====================================================================================================
-- B. Push and email
-- =====================================================================================================
-- The ceiling per recipient was one for everything, so what two people wrote could use up the pushes of a High alert.
create function delivery.system_sent_to(p_channel text, p_recipient uuid, p_self uuid, p_now timestamptz, p_high_only boolean)
  returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.notifications m
  where m.recipient_id = p_recipient and m.id <> p_self and m.actor_id is null and m.priority <> 'critical'
    and (not p_high_only or m.priority = 'high')
    and m.created_at > p_now - interval '8 days' and m.created_at <= p_now
    and case p_channel
          when 'push' then m.push_state = 'sending' or m.push_sent_at > p_now - interval '1 hour'
          when 'email' then m.email_state = 'sending' or m.email_sent_at > p_now - interval '1 hour'
          else m.whatsapp_state = 'sending' or m.whatsapp_sent_at > p_now - interval '1 hour' end;
$$;
comment on function delivery.system_sent_to(text, uuid, uuid, timestamptz, boolean) is
  'P5-T01 (M-2): how many system items, not critical, went to this person on this channel in the last hour; or only those of priority high.';

-- Escalations of one rule on a bad day go out as one message an hour: the newest, which says how many more there are. Not by
-- group_key, which would make one line of them in the inbox, where each opens its own alert. Nothing is dropped (R2-1): a
-- message waits its turn until one that counts it was sent. An alert of severity critical is told by itself, at once.
create function delivery.escalation_turn(p_n public.notifications, p_channel text, p_now timestamptz,
                                         out o_cleared boolean, out o_told boolean, out o_wait timestamptz, out o_behind int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with mine as (
    select a.id, a.rule_code, a.severity, a.state from public.alerts a
    where a.id = p_n.alert_id and a.severity <> 'critical' and p_n.kind = 'alert_escalated' and p_n.actor_id is null
  ), others as materialized (
    select m.id, m.created_at, greatest(m.created_at, m.snoozed_until) as ready_at, c.sent_at,
           coalesce(c.state = 'sending', false) as sending,
           (m.created_at, m.id) > (p_n.created_at, p_n.id) as newer,
           -- It can still go out: neither sent nor given up, not seen, its alert not over.
           c.sent_at is null and (c.state is null or c.state = 'waiting') and m.read_at is null and m.done_at is null
             and a.state not in ('resolved', 'auto_resolved') and (m.snoozed_until is null or m.snoozed_until <= p_now) as waiting
    from mine
    join public.alerts a on a.rule_code = mine.rule_code and a.severity = mine.severity
    join public.notifications m on m.alert_id = a.id
    cross join lateral (select case p_channel when 'push' then m.push_state when 'email' then m.email_state else m.whatsapp_state end as state,
                               case p_channel when 'push' then m.push_sent_at when 'email' then m.email_sent_at else m.whatsapp_sent_at end as sent_at) c
    where m.recipient_id = p_n.recipient_id and m.kind = 'alert_escalated' and m.actor_id is null and m.id <> p_n.id
      and m.created_at > p_now - interval '8 days' and m.created_at <= p_now
  )
  select mine.state in ('resolved', 'auto_resolved'),
         -- A newer one was sent while this one was ready, so it counted this one.
         exists (select 1 from others o where o.newer and o.sent_at >= greatest(p_n.created_at, p_n.snoozed_until)),
         case when exists (select 1 from others o where o.sending) then p_now + interval '1 minute'
              when (select max(o.sent_at) from others o) > p_now - interval '1 hour' then (select max(o.sent_at) from others o) + interval '1 hour'
              when exists (select 1 from others o where o.newer and o.waiting) then p_now + interval '1 minute' end,
         (select count(*)::int from others o
          where o.waiting and not o.newer
            and not exists (select 1 from others s where s.sent_at >= o.ready_at and (s.created_at, s.id) > (o.created_at, o.id)))
  from mine;
$$;
comment on function delivery.escalation_turn(public.notifications, text, timestamptz) is
  'P5-T01 (L-4, R2-1): for an escalation of an alert that is not critical, on one channel: its alert is over; a newer one of the same rule and severity that was sent has counted it; until when it waits (one an hour); how many older ones it counts when it goes. No row for anything else.';

create function delivery.escalation_title(p_n public.notifications, p_channel text, p_now timestamptz) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select left(p_n.title, 140) || '. ' || t.o_behind || case when t.o_behind = 1 then ' more alert of ' else ' more alerts of ' end || coalesce(r.name, a.rule_code)
    from delivery.escalation_turn(p_n, p_channel, p_now) t
    join public.alerts a on a.id = p_n.alert_id
    left join public.alert_rules r on r.code = a.rule_code
    where t.o_behind > 0), p_n.title);
$$;
comment on function delivery.escalation_title(public.notifications, text, timestamptz) is
  'P5-T01 (R2-1): the title a message goes out with: its own, and for an escalation that stands for others ". 3 more alerts of Task blocked".';

-- For the digest: escalations that wait for their turn, and those that only a number in another message told of.
create function delivery.held_escalations(p_person uuid, p_now timestamptz) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select m.id
  from public.notifications m
  join public.alerts a on a.id = m.alert_id and a.state not in ('resolved', 'auto_resolved')
  where m.recipient_id = p_person and m.kind = 'alert_escalated' and m.actor_id is null
    and m.created_at > p_now - interval '31 days' and m.created_at <= p_now
    and m.read_at is null and m.done_at is null and m.push_sent_at is null and m.email_sent_at is null
    and ('told_together' in (coalesce(m.push_detail, ''), coalesce(m.email_detail, ''))
         or (m.push_state is null or m.push_state = 'waiting')
            and exists (select 1 from delivery.escalation_turn(m, 'push', p_now) t where t.o_told or t.o_wait is not null)
         or (m.email_state is null or m.email_state = 'waiting')
            and exists (select 1 from delivery.escalation_turn(m, 'email', p_now) t where t.o_told or t.o_wait is not null));
$$;
comment on function delivery.held_escalations(uuid, timestamptz) is
  'P5-T01 (R2-1): unread escalations of open alerts that went out on no channel by themselves: they wait for their turn, or another message counted them. delivery.held_back lists them.';
revoke all on function delivery.system_sent_to(text, uuid, uuid, timestamptz, boolean),
  delivery.escalation_turn(public.notifications, text, timestamptz), delivery.escalation_title(public.notifications, text, timestamptz),
  delivery.held_escalations(uuid, timestamptz) from public, anon, authenticated, service_role;

select pg_temp.patch_p5t01('delivery.held_back(uuid,timestamptz)',
'    and (m.push_detail in (''rate_limited'', ''actor_limited'') or m.email_detail in (''rate_limited'', ''actor_limited'')
         or m.whatsapp_detail in (''rate_limited'', ''actor_limited''))',
'    and m.id in (
      select x.id from public.notifications x
      where x.recipient_id = p_person and x.read_at is null and x.done_at is null
        and (x.push_detail in (''rate_limited'', ''actor_limited'') or x.email_detail in (''rate_limited'', ''actor_limited'')
             or x.whatsapp_detail in (''rate_limited'', ''actor_limited''))
      union
      select h from delivery.held_escalations(p_person, p_now) h)');
-- R3-1: the oldest came first, also when they had only just been looked at and still wait. A few hundred that wait filled
-- every run, and nothing went out to anybody. So whoever was looked at goes to the back, and critical items come first.
select pg_temp.patch_p5t01('delivery.claim(timestamptz,integer,text[])', 'title := n.title;',
  'title := delivery.escalation_title(n, c, p_now);',
  'order by x.created_at, x.id',
  'order by (x.priority = ''critical'') desc, greatest(x.created_at, x.push_next_at, x.email_next_at, x.whatsapp_next_at), x.id');

select pg_temp.patch_p5t01('delivery.plan(public.notifications,text,timestamptz)',
'  v_base timestamptz := p_n.created_at;', '  v_base timestamptz := p_n.created_at;
  v_turn record;',
'  o_action := ''skip'';
  if p_n.group_key is not null
     and delivery.recent_to(', '  o_action := ''skip'';
  if p_n.kind = ''alert_escalated'' then
    select * into v_turn from delivery.escalation_turn(p_n, p_channel, p_now);
    if v_turn.o_cleared or v_turn.o_told then
      o_detail := case when v_turn.o_cleared then ''cleared'' else ''told_together'' end;
      return;
    elsif v_turn.o_wait is not null then
      o_action := ''hold'';
      o_detail := ''grouped'';
      -- Looked at again soon: an alert that becomes critical while it waits goes out then (R3-3).
      o_due := least(v_turn.o_wait, p_now + interval ''5 minutes'');
      return;
    end if;
  end if;
  if p_n.group_key is not null
     and delivery.recent_to(',
'  if delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now) >= delivery.recipient_ceiling(p_channel) then',
'  -- P5-T01 (M-2): the ceiling holds back what people write. A system item counts system items only, and one of
  -- priority high only those of priority high. A person''s critical items have their own allowance (below).
  if (case when p_n.actor_id is null
            then delivery.system_sent_to(p_channel, p_n.recipient_id, p_n.id, p_now, p_n.priority = ''high'')
          when v_critical then 0
          else delivery.recent_to(p_channel, p_n.recipient_id, p_n.id, p_now) end)
     >= delivery.recipient_ceiling(p_channel) then');

-- =====================================================================================================
-- C. The audit log
-- =====================================================================================================
-- before and after are read through functions, which hide in old entries what is hidden today (audit_images) and ask
-- can_read_audit_content; not from the table.
revoke select on public.audit_log from authenticated;
grant select (id, at, actor_id, actor_role, action, table_name, record_id, ip) on public.audit_log to authenticated;

create or replace function public.config_changes(p_table text)
  returns table (key text, id bigint, at timestamptz, changed_by text, before jsonb, after jsonb)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.key, c.id, c.at, coalesce(p.display_name, p.full_name), m.o_before, m.o_after
  from (select l.after ->> k.name as key, l.id, l.at, l.actor_id, l.before, l.after,
               row_number() over (partition by l.after ->> k.name order by l.at desc, l.id desc) as n
        from public.audit_log l
        cross join (select case p_table when 'settings' then 'key' when 'alert_rules' then 'code' end as name) k
        where (select public.can_see_audit_row(p_table))
          and l.table_name = p_table and p_table in ('settings', 'alert_rules') and l.action = 'update'
          and (p_table <> 'settings' or l.before -> 'value' is distinct from l.after -> 'value')) c
  cross join lateral private.mask_as_today(p_table, c.before, c.after) m
  left join public.people p on p.id = c.actor_id
  where c.n <= 5 and public.can_read_audit_content(c.id)
  order by c.key, c.at desc, c.id desc;
$$;
comment on function public.config_changes(text) is
  'P4-T11: the newest five changes of each setting (its value) or alert rule, for whoever reads them in the audit log (can_see_audit_row, can_read_audit_content).';

-- The page finds the entries of one setting or alert rule by its key, which stands in what the entry held.
create function public.audit_config_entries(p_table text, p_key text) returns setof bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.id
  from public.audit_log l
  cross join (select case p_table when 'settings' then 'key' when 'alert_rules' then 'code' end as name) k
  where (select public.can_see_audit_row(p_table)) and p_table in ('settings', 'alert_rules')
    and l.table_name = p_table and p_key in (l.after ->> k.name, l.before ->> k.name)
  order by l.at desc, l.id desc
  limit 500;
$$;
comment on function public.audit_config_entries(text, text) is
  'P5-T01 (L-1): the newest 500 audit entries of one setting or alert rule, by its key, for whoever reads that table in the audit log.';
revoke all on function public.audit_config_entries(text, text) from public, anon;
grant execute on function public.audit_config_entries(text, text) to authenticated;

-- =====================================================================================================
-- D. people_private: documents_complete is masked like the rest
-- =====================================================================================================
select pg_temp.patch_p5t01('audit.secret_columns()', '(''people_private'', ''documents_due_on'')',
  '(''people_private'', ''documents_complete''),
         (''people_private'', ''documents_due_on'')');
select audit.attach('public.people_private'::regclass);

-- =====================================================================================================
-- E. The small ones
-- =====================================================================================================
-- L-3: a planner without statistics on the mark knows nothing of how many requests are the Founder's alone. The estimate of
-- all rows stays, as for every table.
alter table public.hr_requests alter column founder_only set statistics 0;

-- L-5: 20 requests of one person wait at a time, however they are written, reopened ones included.
create function private.limit_hr_requests(p_person uuid, p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_requests:' || p_person::text, 0));
  if (select count(*) from public.hr_requests r
      where r.person_id = p_person and r.id is distinct from p_id and r.status in ('open', 'in_progress')) >= 20 then
    raise exception using errcode = '22023', message = 'hr_requests: 20 requests of one person can wait at a time';
  end if;
end $$;
-- A meeting has at most 50 people and 50 guests, also when they are written one by one (save_meeting says it first).
create function private.limit_meeting(p_meeting uuid, p_guests boolean, p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meeting_participants:' || p_meeting::text, 0));
  if (select count(*) from public.meeting_participants m
      where m.meeting_id = p_meeting and m.id is distinct from p_id and m.removed_at is null
        and (m.external_email is not null) = p_guests) >= 50 then
    raise exception using errcode = '22023', message = 'meeting_participants: at most 50 people and 50 guests';
  end if;
end $$;
revoke all on function private.limit_hr_requests(uuid, uuid), private.limit_meeting(uuid, boolean, uuid) from public, anon, service_role;
grant execute on function private.limit_hr_requests(uuid, uuid), private.limit_meeting(uuid, boolean, uuid) to authenticated;

select pg_temp.patch_p5t01('private.guard_hr_requests()', '  if tg_op = ''INSERT'' then
    if not private.in_panel', '  if new.person_id = public.current_person_id() and new.status in (''open'', ''in_progress'')
     and (tg_op = ''INSERT'' or old.status not in (''open'', ''in_progress'')) then
    perform private.limit_hr_requests(new.person_id, new.id);
  end if;
  if tg_op = ''INSERT'' then
    if not private.in_panel');
select pg_temp.patch_p5t01('private.meeting_participants_rules()', '  if new.removed_at is not null and (tg_op',
'  if new.removed_at is null
     and (tg_op = ''INSERT'' or old.removed_at is not null or new.meeting_id is distinct from old.meeting_id
          or (new.external_email is null) <> (old.external_email is null)) then
    perform private.limit_meeting(new.meeting_id, new.external_email is not null, new.id);
  end if;
  if new.removed_at is not null and (tg_op');

-- L-7: without an approver the check was null, not a refusal.
select pg_temp.patch_p5t01('public.decide_joiner_setup(uuid,boolean,text)',
  'or me = js.approver_id or public.delegated_to_me(js.approver_id, ''approvals'')',
  'or coalesce(me = js.approver_id, false) or public.delegated_to_me(js.approver_id, ''approvals'')');

drop function pg_temp.patch_p5t01(regprocedure, text[]);
