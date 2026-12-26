-- P1-T17 (2 of 2): access requests, grants and delegations (docs/02 F17; docs/04 §1, §4, §7; docs/03 §5, §6).
-- Sorts after P1-T13 (08, 09, 10 alerts) and P1-T09 (07c). Nothing earlier is edited or dropped; what this
-- file changes in other tasks' objects is listed at the end of this header.
--
--   Section A  Columns from the spec: access_requests.grant_until, access_grants.request_id,
--              notifications.on_behalf_of (spec/spec.py; access_status 'withdrawn' is 15_access_status).
--   Section B  Schema access: internal building blocks, owner only (approver routing, record labels, the
--              delegation cover of a notification kind, notification grouping).
--   Section C  Who decides a request: public.can_decide_access_request gains the routed approver's
--              delegate (covers approvals). Requests stay readable by the requester, their deciders and the
--              Portal Admin (access_requests_select, P1-T04, unchanged).
--   Section D  The request lifecycle on access_requests: guards (invoker) and workers (definer). A request
--              is for a brand or a project, at most 10 open per person, one open per record; approve makes
--              a time-limited access_grants row (30 days by default, at most 90); decline takes an optional
--              note; nobody decides their own; the requester may withdraw it while it waits. Every change is
--              audited by P1-T05's row trigger; the approver and the requester are told (kinds
--              access_requested and access_decided).
--   Section E  RPCs for the UI: access_target, request_access, decide_access_request,
--              withdraw_access_request, revoke_access_grant, access_requests_overview, end_delegation.
--   Section F  Delegations: HR may write them again (BUILD_PLAN P1-T17, docs/02 F17, spec filled-by), never
--              naming HR as the delegate; the Portal Admin never. A guard checks dates, covers and people.
--   Section G  notify() routes to delegates (docs/02 F17 "approvals, remark assignments and alert ownership
--              route to the delegate"): a delegator's notification of a covered kind is copied to each
--              active delegate. The copy carries on_behalf_of. A delegate who cannot see the record gets a
--              generic line with no record, link or text from it: delegation never widens reach.
--   Section H  Alerts: a delegate (covers alerts) may act on an alert owned by the delegator when they can
--              see its record; they cannot hand it over or snooze it once escalated. access_request_pending
--              is owned by the routed approver.
--
-- Grants feed reach unchanged: can_see_brand(_row), private.in_project_team and the reach sets of P1-T04p
-- already read access_grants with expires_at > now() at read time, so an approved request makes the record
-- visible and an expired or revoked grant hides it again at once. Grants are brand or project only here
-- (spec: access_requests are for a brand or project); nothing reads a grant for people_private,
-- people_costs or the HR tables (supabase/tests/access/01_requests.test.sql shows it).
--
-- Changed outside this task's own objects (create or replace / alter, nothing dropped):
--   public.can_decide_access_request(uuid) (P1-T04): one branch added (the routed approver's delegate).
--   threads.notify(...) (P1-T09, P1-T13 round 3): P1-T13 round 3's text (an alert notification checks
--     'alert_row') plus Section G (delegation copies). can_see_thread_record is P1-T13 round 3's, unchanged.
--   alerts.rule_access_request_pending(timestamptz) (P1-T13): the owner is access.approver_of(); the rest
--     is P1-T13's text (TODO(P1-T17) there).
--   policies delegations_insert, delegations_update (P1-T03 round 3): HR may write again, never naming
--     themself as delegate (Section F).
--   policy alerts_update (P1-T04): a delegate branch (Section H).

-- =====================================================================================================
-- A. Columns (spec/spec.py)
-- =====================================================================================================
alter table public.access_requests add column if not exists grant_until timestamptz;
comment on column public.access_requests.grant_until is
  'When the access ends if approved: 30 days by default, at most 90 (F17) [filled by: tl]';
-- Deciders set it with the decision (column grants of P1-T04 03_rls_collab list every updatable column).
grant update (grant_until) on public.access_requests to authenticated;

alter table public.access_grants add column if not exists request_id uuid references public.access_requests(id);
comment on column public.access_grants.request_id is
  'The approved access request it came from, if any (F17) [filled by: sys]';
create index if not exists access_grants_request_id_idx on public.access_grants (request_id);

alter table public.notifications add column if not exists on_behalf_of uuid references public.people(id);
comment on column public.notifications.on_behalf_of is
  'The person away, when a delegate gets it in their place (F17) [filled by: sys]';
create index if not exists notifications_on_behalf_of_idx on public.notifications (on_behalf_of);

-- =====================================================================================================
-- B. Schema access (internal, owner only)
-- =====================================================================================================
create schema if not exists access;
comment on schema access is 'Access requests, grants and delegations (P1-T17). Not exposed through the Data API.';
revoke all on schema access from public;

-- The posts whose holders' own requests go up their line, never to a Team Lead (P1-T04 round 2, M-1).
create or replace function access.managing_roles() returns public.app_role[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{founder,business_head,digital_marketing_head,operations_head,sales_head,team_lead}'::public.app_role[];
$$;

-- The one Business Head with access, or null when there is none or more than one.
create or replace function access.business_head() returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) = 1 then min(p.id::text)::uuid end
  from public.people p
  where p.role = 'business_head' and auth_hooks.person_has_access(p.id);
$$;

-- Who a person's access request is routed to (docs/02 F17 "the department Team Lead (or their
-- delegate)"; docs/04 §7; Q-19 cover, TODO(Q-19) safe default "their manager, then the Business Head"):
--   1. a requester without a managing post: the Team Lead who leads their department (a team_lead, not
--      them, with access);
--   2. otherwise, or when that Team Lead has no access: the requester's manager, if they have access,
--      else that manager's manager;
--   3. otherwise the Business Head (never the requester).
-- The same rule owns the access_request_pending alert (Section H). can_decide_access_request (Section C)
-- also lets the requester's line and the Founder and Business Head decide, as P1-T04 did.
create or replace function access.approver_of(p_person uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  with r as (select p.id, p.role, p.department_id, p.manager_id from public.people p where p.id = p_person),
  lead as (
    select l.id from r
    join public.departments d on d.id = r.department_id
    join public.people l on l.id = d.lead_person_id
    where not (r.role = any (access.managing_roles()))
      and l.role = 'team_lead' and l.id <> r.id and auth_hooks.person_has_access(l.id)
  ),
  mgr as (
    select coalesce(
             case when auth_hooks.person_has_access(m.id) then m.id end,
             case when auth_hooks.person_has_access(mm.id) and mm.id <> r.id then mm.id end) as id
    from r
    left join public.people m on m.id = r.manager_id and m.id <> r.id
    left join public.people mm on mm.id = m.manager_id
  )
  select coalesce(
    (select lead.id from lead),
    (select mgr.id from mgr),
    (select bh from access.business_head() bh, r where bh is distinct from r.id));
$$;

-- The record a request or grant names: its label and the page that opens it (routes of FILE_STRUCTURE.md).
-- The name (scope_label) goes only to people who may decide or who can see the record. A requester who
-- cannot see it gets its reference instead (scope_ref: the slug or code they opened), as the remarks UI
-- already promises (P1-T10 N3 and QA Q5: a refused person is never sent the brand's name). docs/02 F17
-- shows the name on the panel ("You don't have access to Urban Threads"); TODO(F17-name): the default
-- here is the stricter P1-T10 rule until the owner decides.
create or replace function access.scope_label(p_scope_type public.scope_type, p_scope_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_scope_type
    when 'brand' then (select b.name from public.brands b where b.id = p_scope_id)
    when 'project' then (select p.name from public.projects p where p.id = p_scope_id)
    when 'department' then (select d.name from public.departments d where d.id = p_scope_id)
    when 'unit' then (select u.name from public.business_units u where u.id = p_scope_id)
  end;
$$;

create or replace function access.scope_ref(p_scope_type public.scope_type, p_scope_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_scope_type
    when 'brand' then (select b.slug from public.brands b where b.id = p_scope_id)
    when 'project' then (select p.code from public.projects p where p.id = p_scope_id)
  end;
$$;

-- What the signed-in person may call it: the name when they can see the record, else the reference.
create or replace function access.label_for_me(p_scope_type public.scope_type, p_scope_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_scope_type = 'brand' and public.can_see_brand(p_scope_id) then access.scope_label(p_scope_type, p_scope_id)
    when p_scope_type = 'project' and public.can_see_project(p_scope_id) then access.scope_label(p_scope_type, p_scope_id)
    when p_scope_type in ('brand', 'project') then 'the ' || p_scope_type::text || ' ' || access.scope_ref(p_scope_type, p_scope_id)
    else access.scope_label(p_scope_type, p_scope_id)
  end;
$$;

create or replace function access.scope_path(p_scope_type public.scope_type, p_scope_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_scope_type
    when 'brand' then (select '/brands/' || b.slug from public.brands b where b.id = p_scope_id)
    when 'project' then (select '/projects/' || p.code from public.projects p where p.id = p_scope_id)
  end;
$$;

-- A brand slug or project code (or an id) as typed in a URL, to the record's id; null when none.
create or replace function access.resolve_ref(p_scope_type public.scope_type, p_ref text) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case p_scope_type
    when 'brand' then (select b.id from public.brands b where b.slug = p_ref or b.id::text = lower(p_ref) limit 1)
    when 'project' then (select p.id from public.projects p where p.code = p_ref or p.id::text = lower(p_ref) limit 1)
  end;
$$;

create or replace function access.name_of(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select coalesce(p.display_name, p.full_name) from public.people p where p.id = p_person), 'Someone');
$$;

-- What part of a delegation a notification kind falls under (spec delegations.covers: approvals, remarks,
-- alerts). Kinds about the person themself (their own request decided, welcome, digest, their sheet,
-- meetings, their own tasks) are not passed on.
create or replace function access.cover_of(p_kind text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_kind in ('alert_raised', 'alert_escalated', 'alert_auto_resolved') then 'alerts'
    when p_kind like 'remark\_%' then 'remarks'
    when p_kind in ('access_requested', 'task_submitted', 'decision_needed', 'setup_request') then 'approvals'
  end;
$$;

-- The group key of a notification (docs/03 §4 Grouping, N5): the newest group of the same base for this
-- recipient if its last row is under 10 minutes old, else a new group. P1-T09's rule, unchanged.
create or replace function access.group_key(p_recipient uuid, p_base text) returns text
  language sql volatile security definer set search_path = public, pg_temp as $$
  select case when p_base is null then null else coalesce(
    (select n.group_key from public.notifications n
     where n.recipient_id = p_recipient and n.group_key is not null
       and left(n.group_key, length(p_base) + 1) = p_base || ':'
       and n.created_at > now() - interval '10 minutes'
     order by n.created_at desc limit 1),
    p_base || ':' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD"T"HH24MISSUS')) end;
$$;

-- The active delegates of a person for a cover, today in IST (G-09), who still have access.
create or replace function access.delegates_of(p_person uuid, p_cover text) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct d.to_person_id order by d.to_person_id), '{}'::uuid[])
  from public.delegations d
  where p_cover is not null and d.from_person_id = p_person and d.to_person_id <> p_person
    and work.local_date(now()) between d.starts_on and d.ends_on
    and p_cover = any (coalesce(d.covers, '{}'::text[]))
    and auth_hooks.person_has_access(d.to_person_id);
$$;

-- =====================================================================================================
-- C. Who decides a request
-- =====================================================================================================
-- P1-T04's rule (Founder, Business Head, the requester's line, the Team Lead of a requester without a
-- managing post), plus the routed approver's delegate whose delegation covers approvals (docs/02 F17).
-- The update policy still adds can_decide_request_of (never one's own, never a delegator's), so the
-- delegate never decides the request of whoever delegated to them.
create or replace function public.can_decide_access_request(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or public.can_manage_person(p_person_id)
        or (me.role = 'team_lead'
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.id <> me.id
                          and p.role not in ('founder', 'business_head', 'digital_marketing_head',
                                             'operations_head', 'sales_head', 'team_lead')
                          and p.department_id = any (private.department_ids(true))))
        or (p_person_id is not null and p_person_id <> me.id
            and public.delegated_to_me(access.approver_of(p_person_id), 'approvals'))
    from private.me() me), false);
$$;
comment on function public.can_decide_access_request(uuid) is
  'Founder, BH, the requester''s line, the Team Lead of the requester''s department (requesters without a managing post), and the routed approver''s delegate (covers approvals; P1-T17).';

-- public.can_see_thread_record is not redefined here: P1-T13 round 3 (20261223140200_10_alerts_round2)
-- already answers 'access_request' with the record content check (the requester, their deciders, the
-- Portal Admin), which is what notify() needs to tell the approver and the requester, and 'alert_row' for
-- alert notifications.

-- =====================================================================================================
-- D. The request lifecycle
-- =====================================================================================================
-- Guards run for API callers only (current_user authenticated, as P1-T09 and P1-T13 do); the engine, the
-- definer RPCs below and migrations are not bound by them.

-- Before insert: a brand or a project that exists; a reason; filed pending with no decision; at most 10
-- open requests per person and one open request per record (the partial unique index of the core schema
-- is the backstop); no request for a record the person already holds a live grant for.
create or replace function private.guard_access_request_insert() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_open int;
begin
  -- API callers only. The role setting rather than current_user, so the guard also runs inside
  -- request_access_to (security definer, round 2 L-3), where current_user is the owner.
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  -- Not the caller's own request (someone else's id, or a caller with no person, such as one whose
  -- exit_on has passed): say nothing here and let access_requests_insert refuse it (42501), so the
  -- guard's answers never tell such a caller what exists or what is waiting.
  if new.person_id is distinct from public.current_person_id() or public.current_person_id() is null then
    return new;
  end if;
  -- Round 3 (QA D-1): the Portal Admin sees no business records (docs/04 §1), so never asks for them.
  if public.my_role() = 'portal_admin' then
    raise exception using errcode = '42501', message = 'The Portal Admin role does not get access to brands or projects';
  end if;
  if new.scope_type not in ('brand', 'project') then
    raise exception using errcode = '22023', message = 'Ask for access to a brand or a project';
  end if;
  if public.access_scope_exists(new.scope_type, new.scope_id) is not true then
    raise exception using errcode = '22023', message = 'That brand or project does not exist';
  end if;
  new.reason := nullif(btrim(coalesce(new.reason, '')), '');
  if new.reason is null then
    raise exception using errcode = '22023', message = 'Say why you need access';
  end if;
  if length(new.reason) > 500 then
    raise exception using errcode = '22023', message = 'Keep the reason under 500 characters';
  end if;
  new.decider_id := null;
  new.decided_at := null;
  new.decision_note := null;
  new.grant_until := null;
  select count(*)::int into v_open from public.access_requests x
  where x.person_id = new.person_id and x.status = 'pending';
  if v_open >= 10 then
    raise exception using errcode = '22023',
      message = 'You have 10 requests waiting. Wait for a decision, or withdraw one, before asking again';
  end if;
  if exists (select 1 from public.access_requests x
             where x.person_id = new.person_id and x.status = 'pending'
               and x.scope_type = new.scope_type and x.scope_id = new.scope_id) then
    raise exception using errcode = '22023', message = 'You already asked for access to this; it is waiting for a decision';
  end if;
  if exists (select 1 from public.access_grants g
             where g.person_id = new.person_id and g.scope_type = new.scope_type and g.scope_id = new.scope_id
               and (g.expires_at is null or g.expires_at > now())) then
    raise exception using errcode = '22023', message = 'You already have access to this';
  end if;
  return new;
end $$;

-- Before update: the record asked for never changes; a decided request never changes (revoking goes
-- through revoke_access_grant, withdrawing through withdraw_access_request); a pending request moves
-- only to approved or declined (the policy decides who: never the requester, never a delegator's
-- delegate). The decision stamps who and when; an approval gets its end date (default 30 days, at most
-- 90, at least an hour from now).
create or replace function private.guard_access_request_update() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.scope_type is distinct from old.scope_type or new.scope_id is distinct from old.scope_id then
    raise exception using errcode = '42501', message = 'The brand or project of a request never changes; ask again instead';
  end if;
  if old.status <> 'pending' then
    raise exception using errcode = '22023', message = 'This request was already decided';
  end if;
  if new.status = 'pending' then
    new.decider_id := old.decider_id;
    new.decided_at := old.decided_at;
    new.decision_note := old.decision_note;
    new.grant_until := old.grant_until;
    -- Round 2 (security L-2): the reason is the requester's own words. Nobody else edits it while it
    -- waits (the grant copies it on approval).
    if new.reason is distinct from old.reason and old.person_id is distinct from v_me then
      raise exception using errcode = '42501', message = 'Only the person who asked can change the reason';
    end if;
    new.reason := nullif(btrim(coalesce(new.reason, '')), '');
    if new.reason is null or length(new.reason) > 500 then
      raise exception using errcode = '22023', message = 'Say why you need access, in under 500 characters';
    end if;
    return new;
  end if;
  if new.status not in ('approved', 'declined') then
    raise exception using errcode = '42501',
      message = 'A waiting request is approved or declined here; withdrawing and revoking have their own actions';
  end if;
  if old.person_id = v_me then
    raise exception using errcode = '42501', message = 'Nobody decides their own access request';
  end if;
  new.reason := old.reason;
  new.decider_id := v_me;
  new.decided_at := now();
  new.decision_note := nullif(btrim(coalesce(new.decision_note, '')), '');
  if length(new.decision_note) > 500 then
    raise exception using errcode = '22023', message = 'Keep the note under 500 characters';
  end if;
  if new.status = 'approved' then
    new.grant_until := coalesce(new.grant_until, now() + interval '30 days');
    if new.grant_until < now() + interval '1 hour' then
      raise exception using errcode = '22023', message = 'Pick an end at least an hour from now';
    end if;
    if new.grant_until > now() + interval '90 days' then
      raise exception using errcode = '22023', message = 'Access can be given for up to 90 days';
    end if;
  else
    new.grant_until := null;
  end if;
  return new;
end $$;

-- After insert: tell the routed approver (and, through notify(), their delegate). Only for API callers.
-- The title says only "a brand" or "a project" (round 2, security L-4): the approver and their delegate
-- may not be able to read it; /access-requests names it to those who can.
create or replace function access.after_request_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_label text := 'a ' || new.scope_type::text;
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return null;
  end if;
  perform threads.notify(
    'access_requested', 'access', array[access.approver_of(new.person_id)], new.person_id,
    access.name_of(new.person_id) || ' asked for access to ' || v_label,
    new.reason, '/access-requests', 'request=' || new.id, 'access_request', new.id);
  return null;
end $$;

-- After update: an approval writes the grant (the only way a signed-in person's action makes one,
-- P1-T03 "writes through approved access requests only") and tells the requester; a decline tells them
-- too. Only for API callers: tests and jobs that set a status as the owner make no grant.
create or replace function access.after_request_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_label text := coalesce(access.scope_label(new.scope_type, new.scope_id), 'a ' || new.scope_type::text);
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return null;
  end if;
  if old.status = 'pending' and new.status = 'approved' then
    insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at, granted_by, request_id)
    values (new.person_id, new.scope_type, new.scope_id, new.reason, new.grant_until, new.decider_id, new.id);
    perform threads.notify(
      'access_decided', 'access', array[new.person_id], new.decider_id,
      'You have access to ' || v_label || ' until ' || to_char(new.grant_until at time zone work.time_zone(), 'DD Mon YYYY'),
      new.decision_note, coalesce(access.scope_path(new.scope_type, new.scope_id), '/access-requests'), null,
      'access_request', new.id);
  elsif old.status = 'pending' and new.status = 'declined' then
    perform threads.notify(
      'access_decided', 'access', array[new.person_id], new.decider_id,
      'Your request for the ' || new.scope_type::text || ' ' || coalesce(access.scope_ref(new.scope_type, new.scope_id), '') || ' was declined',
      new.decision_note, '/access-requests', 'request=' || new.id, 'access_request', new.id);
  end if;
  return null;
end $$;

revoke all on function private.guard_access_request_insert() from public, anon, authenticated;
revoke all on function private.guard_access_request_update() from public, anon, authenticated;
create trigger access_requests_20_guard_insert before insert on public.access_requests
  for each row execute function private.guard_access_request_insert();
create trigger access_requests_20_guard_update before update on public.access_requests
  for each row execute function private.guard_access_request_update();
create trigger access_requests_30_after_insert after insert on public.access_requests
  for each row execute function access.after_request_insert();
create trigger access_requests_30_after_update after update on public.access_requests
  for each row execute function access.after_request_update();

-- Round 3 (QA D-1) backstop on the grant path (docs/04 §1: the Portal Admin sees no business records):
-- * no API caller's action writes a live grant held by the Portal Admin: an approval of a request the
--   Portal Admin filed before this rule fails here, inside access.after_request_update, and so does the
--   decision. Owner writes (migrations, test fixtures such as P1-T04p's 90_perf, which pins that a
--   project grant to the Portal Admin opens no task) are left to the owner;
-- * a person who becomes the Portal Admin keeps no live grant, whoever changes the role.
-- The reach helpers (P1-T03, 02/02b/02c/13) read access_grants unchanged.
create or replace function access.guard_grant_holder() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('role', true), '') = 'authenticated'
     and (new.expires_at is null or new.expires_at > now())
     and exists (select 1 from public.people p where p.id = new.person_id and p.role = 'portal_admin') then
    raise exception using errcode = '42501', message = 'The Portal Admin role does not get access to brands or projects';
  end if;
  return new;
end $$;
create trigger access_grants_20_no_portal_admin before insert or update on public.access_grants
  for each row execute function access.guard_grant_holder();

create or replace function access.end_grants_of_portal_admin() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.access_grants set expires_at = now()
   where person_id = new.id and (expires_at is null or expires_at > now());
  -- Round 3 re-check N-1: a running or future delegation from or to the new Portal Admin ends too
  -- (yesterday), so no cover keeps reach or approvals copies across the move.
  update public.delegations
     set ends_on = least(ends_on, work.local_date(now()) - 1),
         starts_on = least(starts_on, work.local_date(now()) - 1)
   where (from_person_id = new.id or to_person_id = new.id) and ends_on >= work.local_date(now());
  return null;
end $$;
create trigger people_60_portal_admin_grants_end after update of role on public.people
  for each row when (new.role = 'portal_admin' and old.role is distinct from new.role)
  execute function access.end_grants_of_portal_admin();

-- =====================================================================================================
-- E. RPCs for the UI
-- =====================================================================================================

-- Does this brand or project exist? (for the insert guard, which runs as the caller and cannot read it).
create or replace function public.access_scope_exists(p_scope_type public.scope_type, p_scope_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.current_person_id() is not null and case p_scope_type
    when 'brand' then exists (select 1 from public.brands b where b.id = p_scope_id)
    when 'project' then exists (select 1 from public.projects p where p.id = p_scope_id)
    else false end;
$$;
comment on function public.access_scope_exists(public.scope_type, uuid) is
  'True when the brand or project exists (signed-in callers only). For the access request insert guard.';

-- The no-access panel (docs/02 F17): the brand (by slug or id) or project (by code or id) a page names,
-- whether I can already see it, my waiting request for it, my live grant, and who my request goes to.
-- Round 2 (security L-3): for a record I cannot see, and for one that does not exist, the row is the
-- same shape: no id, label = the reference I opened, has_access false. My own waiting request and grant
-- only exist for a real record I asked for, which I already know about. The name comes back only once I
-- can see the record (TODO(F17-name): the panel never names it before).
create or replace function public.access_target(p_scope_type public.scope_type, p_ref text)
  returns table (scope_type public.scope_type, scope_id uuid, label text, has_access boolean,
                 pending_request_id uuid, pending_since timestamptz, grant_ends_at timestamptz,
                 approver_name text, open_requests int)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_ref text := btrim(coalesce(p_ref, ''));
  v_id uuid;
  v_label text;
  v_sees boolean := false;
begin
  if v_me is null or v_ref = '' or p_scope_type not in ('brand', 'project') then
    return;
  end if;
  v_id := access.resolve_ref(p_scope_type, v_ref);
  if v_id is not null then
    v_sees := case p_scope_type when 'brand' then public.can_see_brand(v_id) else public.can_see_project(v_id) end;
    v_label := access.scope_label(p_scope_type, v_id);
  end if;
  return query
  select p_scope_type,
         case when v_sees then v_id end,
         case when v_sees then v_label else v_ref end,
         v_sees,
         x.id, x.created_at,
         (select max(coalesce(g.expires_at, 'infinity'::timestamptz)) from public.access_grants g
          where v_id is not null and g.person_id = v_me and g.scope_type = p_scope_type and g.scope_id = v_id
            and (g.expires_at is null or g.expires_at > now())),
         access.name_of(access.approver_of(v_me)),
         (select count(*)::int from public.access_requests o where o.person_id = v_me and o.status = 'pending')
  from (select 1) one
  left join public.access_requests x
    on v_id is not null and x.person_id = v_me and x.scope_type = p_scope_type and x.scope_id = v_id
       and x.status = 'pending';
end $$;
comment on function public.access_target(public.scope_type, text) is
  'No-access panel (F17): the named brand or project, whether I see it, my waiting request, my live grant, my approver.';

-- File a request as the caller (the insert policy, column defaults and the guard decide). Refuses a record
-- the caller can already see. Returns the request id.
create or replace function public.request_access(p_scope_type public.scope_type, p_scope_id uuid, p_reason text)
  returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if public.current_person_id() is null then
    raise exception using errcode = '42501', message = 'Sign in to ask for access';
  end if;
  if public.my_role() = 'portal_admin' then  -- round 3, QA D-1
    raise exception using errcode = '42501', message = 'The Portal Admin role does not get access to brands or projects';
  end if;
  if (p_scope_type = 'brand' and public.can_see_brand(p_scope_id))
     or (p_scope_type = 'project' and public.can_see_project(p_scope_id)) then
    raise exception using errcode = '22023', message = 'You can already see this';
  end if;
  insert into public.access_requests (person_id, scope_type, scope_id, reason)
  values (public.current_person_id(), p_scope_type, p_scope_id, p_reason)
  returning id into v_id;
  return v_id;
end $$;
comment on function public.request_access(public.scope_type, uuid, text) is
  'F17: ask for access to a brand or project (as the caller; 10 waiting at most, one per record).';

-- File a request from the no-access panel by the reference in the URL (round 2, security L-3). It answers
-- the same whether or not the brand or project exists: the reason and the 10-request limit are checked
-- first, and for a missing record nothing is stored and nothing is said. For a real one the request is
-- filed as the caller (person_id is the caller; the insert guard runs, as the role setting is still
-- authenticated; the after-insert trigger tells the approver).
create or replace function public.request_access_to(p_scope_type public.scope_type, p_ref text, p_reason text)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
begin
  if v_me is null or coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'Sign in to ask for access';
  end if;
  if public.my_role() = 'portal_admin' then  -- round 3, QA D-1
    raise exception using errcode = '42501', message = 'The Portal Admin role does not get access to brands or projects';
  end if;
  if p_scope_type not in ('brand', 'project') then
    raise exception using errcode = '22023', message = 'Ask for access to a brand or a project';
  end if;
  if v_reason is null then
    raise exception using errcode = '22023', message = 'Say why you need access';
  end if;
  if length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'Keep the reason under 500 characters';
  end if;
  if (select count(*) from public.access_requests x where x.person_id = v_me and x.status = 'pending') >= 10 then
    raise exception using errcode = '22023',
      message = 'You have 10 requests waiting. Wait for a decision, or withdraw one, before asking again';
  end if;
  v_id := access.resolve_ref(p_scope_type, btrim(coalesce(p_ref, '')));
  if v_id is null then
    return;
  end if;
  if (p_scope_type = 'brand' and public.can_see_brand(v_id))
     or (p_scope_type = 'project' and public.can_see_project(v_id)) then
    raise exception using errcode = '22023', message = 'You can already see this';
  end if;
  insert into public.access_requests (person_id, scope_type, scope_id, reason)
  values (v_me, p_scope_type, v_id, v_reason);
end $$;
comment on function public.request_access_to(public.scope_type, text, text) is
  'F17 no-access panel: ask for access by slug or code; the same answer whether or not it exists (L-3).';

-- Approve (with an end, default 30 days) or decline (with an optional note), as the caller: the update
-- policy (deciders, never one's own, never a delegator's), the column grants and the guard decide.
create or replace function public.decide_access_request(p_request_id uuid, p_approve boolean,
                                                       p_note text default null, p_until timestamptz default null)
  returns setof public.access_requests
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_status public.access_status;
  n int;
begin
  select x.status into v_status from public.access_requests x where x.id = p_request_id;
  if not found then
    raise exception using errcode = '42501', message = 'You cannot decide this request';
  end if;
  if v_status <> 'pending' then
    raise exception using errcode = '22023', message = 'This request was already decided';
  end if;
  update public.access_requests
     set status = case when p_approve then 'approved' else 'declined' end::public.access_status,
         decision_note = p_note,
         grant_until = case when p_approve then p_until end
   where id = p_request_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception using errcode = '42501', message = 'You cannot decide this request';
  end if;
  return query select * from public.access_requests where id = p_request_id;
end $$;
comment on function public.decide_access_request(uuid, boolean, text, timestamptz) is
  'F17: approve (grant until p_until, default 30 days, at most 90) or decline (optional note), as the caller.';

-- The requester takes back a waiting request (no one else may).
create or replace function public.withdraw_access_request(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  r public.access_requests;
begin
  select * into r from public.access_requests x where x.id = p_request_id for update;
  if v_me is null or not found or r.person_id <> v_me then
    raise exception using errcode = '42501', message = 'Only the person who asked can withdraw a request';
  end if;
  if r.status <> 'pending' then
    raise exception using errcode = '22023', message = 'Only a waiting request can be withdrawn';
  end if;
  update public.access_requests set status = 'withdrawn', decider_id = v_me, decided_at = now()
  where id = p_request_id;
end $$;
comment on function public.withdraw_access_request(uuid) is 'F17: the requester withdraws a waiting request.';

-- End a live grant now. Who: the holder (gives it up); the Founder and the Business Head; for brand and
-- project grants also the person who granted it and anyone who may decide the holder's requests
-- (can_decide_access_request and can_decide_request_of, as for approving). Unit and department grants
-- (the Operations Head's remit) only the Founder or the Business Head. The request it came from becomes
-- revoked; the holder is told when someone else revoked it. Audited by the row trigger.
create or replace function public.revoke_access_grant(p_grant_id uuid, p_note text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  g public.access_grants;
  v_label text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into g from public.access_grants x where x.id = p_grant_id for update;
  if v_me is null or not found
     or not (g.person_id = v_me
             or public.is_top()
             or (g.scope_type in ('brand', 'project')
                 and (g.granted_by = v_me
                      or (public.can_decide_access_request(g.person_id) and public.can_decide_request_of(g.person_id))))) then
    raise exception using errcode = '42501', message = 'You cannot revoke this access';
  end if;
  if g.expires_at is not null and g.expires_at <= now() then
    raise exception using errcode = '22023', message = 'This access has already ended';
  end if;
  if length(v_note) > 500 then
    raise exception using errcode = '22023', message = 'Keep the note under 500 characters';
  end if;
  update public.access_grants set expires_at = now() where id = p_grant_id;
  if g.request_id is not null then
    update public.access_requests set status = 'revoked' where id = g.request_id and status = 'approved';
  end if;
  if g.person_id <> v_me then
    -- Round 3 (QA L-c): never named; the holder may no longer see it (TODO(F17-name): the name is not
    -- sent to someone without access). threads.person_sees is reserved to its pinned callers
    -- (threads/01_shape), so the notice does not ask; the generic line is right in every case.
    v_label := case when g.scope_type in ('brand', 'project') then null
                    else access.scope_label(g.scope_type, g.scope_id) end;
    perform threads.notify(
      'access_decided', 'access', array[g.person_id], v_me,
      case when v_label is null then 'Your access to a ' || g.scope_type::text || ' ended'
           else 'Your access to ' || v_label || ' was revoked' end,
      v_note, '/access-requests',
      case when g.request_id is not null then 'request=' || g.request_id end,
      case when g.request_id is not null then 'access_request' end, g.request_id);
  end if;
end $$;
comment on function public.revoke_access_grant(uuid, text) is
  'F17: end a live grant now (holder, top, granter or a decider of the holder''s requests; unit and department grants top only).';

-- The approver queue and my own requests (/access-requests): every request I may read (the requester,
-- deciders, the Portal Admin: the select policy's rule), with the record's label, people's names, the
-- grant it made, and what I may do. routed_to_me: the request goes to me, or to someone whose approvals I
-- cover today (on_behalf_of names them).
create or replace function public.access_requests_overview()
  returns table (id uuid, person_id uuid, person_name text, scope_type public.scope_type, scope_id uuid,
                 scope_label text, scope_path text, reason text, status public.access_status, shown_status text,
                 created_at timestamptz, decider_name text, decided_at timestamptz, decision_note text,
                 grant_until timestamptz, grant_id uuid, grant_ends_at timestamptz, approver_name text,
                 mine boolean, routed_to_me boolean, on_behalf_of_name text, can_decide boolean, can_revoke boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select public.current_person_id() as id),
  reqs as (
    select x.*, access.approver_of(x.person_id) as approver,
           coalesce(case x.scope_type when 'brand' then public.can_see_brand(x.scope_id)
                                      when 'project' then public.can_see_project(x.scope_id) end, false) as sees
    from public.access_requests x, me
    where me.id is not null
      and (x.person_id = me.id or public.can_decide_access_request(x.person_id) or public.my_role() = 'portal_admin')
  )
  select r.id, r.person_id, access.name_of(r.person_id), r.scope_type, r.scope_id,
         -- Round 2 (security L-4): the name only to a reader who can see the record; my own request by the
         -- reference I opened; anyone else (an approver who cannot read it, the Portal Admin) "a brand".
         coalesce(case when r.sees then access.scope_label(r.scope_type, r.scope_id)
                       when r.person_id = me.id then access.label_for_me(r.scope_type, r.scope_id) end,
                  'a ' || r.scope_type::text),
         case when r.sees or r.person_id = me.id then access.scope_path(r.scope_type, r.scope_id) end,
         r.reason, r.status,
         case when r.status = 'approved' and g.id is not null and g.expires_at is not null and g.expires_at <= now()
              then 'expired' else r.status::text end,
         r.created_at, case when r.decider_id is not null then access.name_of(r.decider_id) end, r.decided_at,
         r.decision_note, r.grant_until, g.id, g.expires_at, access.name_of(r.approver),
         r.person_id = me.id,
         coalesce(r.person_id <> me.id and (r.approver = me.id or public.delegated_to_me(r.approver, 'approvals')), false),
         case when r.person_id <> me.id and r.approver is distinct from me.id and public.delegated_to_me(r.approver, 'approvals')
              then access.name_of(r.approver) end,
         r.status = 'pending' and r.person_id <> me.id
           and public.can_decide_access_request(r.person_id) and public.can_decide_request_of(r.person_id),
         g.id is not null and (g.expires_at is null or g.expires_at > now())
           and (g.person_id = me.id or public.is_top() or g.granted_by = me.id
                or (public.can_decide_access_request(g.person_id) and public.can_decide_request_of(g.person_id)))
  from reqs r cross join me
  left join lateral (select ag.* from public.access_grants ag where ag.request_id = r.id
                     order by ag.created_at desc limit 1) g on true
  order by (r.status = 'pending') desc, r.created_at desc
  limit 200;
$$;
comment on function public.access_requests_overview() is
  'F17 approver queue and my requests: the requests I may read, with labels, names, the grant and what I may do.';

-- End a delegation today (as the caller: the delegations policies decide). It stops counting at once:
-- the last day becomes yesterday.
create or replace function public.end_delegation(p_delegation_id uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  n int;
  v_today date := work.local_date(now());
begin
  update public.delegations
     set ends_on = least(ends_on, v_today - 1), starts_on = least(starts_on, v_today - 1)
   where id = p_delegation_id and ends_on >= v_today;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception using errcode = '42501', message = 'You cannot end this delegation, or it has already ended';
  end if;
end $$;
comment on function public.end_delegation(uuid) is 'F17: end a running or future delegation now (as the caller).';

revoke all on function public.access_scope_exists(public.scope_type, uuid) from public, anon;
revoke all on function public.access_target(public.scope_type, text) from public, anon;
revoke all on function public.request_access(public.scope_type, uuid, text) from public, anon;
revoke all on function public.request_access_to(public.scope_type, text, text) from public, anon;
revoke all on function public.decide_access_request(uuid, boolean, text, timestamptz) from public, anon;
revoke all on function public.withdraw_access_request(uuid) from public, anon;
revoke all on function public.revoke_access_grant(uuid, text) from public, anon;
revoke all on function public.access_requests_overview() from public, anon;
revoke all on function public.end_delegation(uuid) from public, anon;
grant execute on function public.access_scope_exists(public.scope_type, uuid) to authenticated;
grant execute on function public.access_target(public.scope_type, text) to authenticated;
grant execute on function public.request_access(public.scope_type, uuid, text) to authenticated;
grant execute on function public.request_access_to(public.scope_type, text, text) to authenticated;
grant execute on function public.decide_access_request(uuid, boolean, text, timestamptz) to authenticated;
grant execute on function public.withdraw_access_request(uuid) to authenticated;
grant execute on function public.revoke_access_grant(uuid, text) to authenticated;
grant execute on function public.access_requests_overview() to authenticated;
grant execute on function public.end_delegation(uuid) to authenticated;

-- =====================================================================================================
-- F. Delegations
-- =====================================================================================================
-- Write (P1-T03 round 3 text, plus HR): the Founder and the Business Head; the delegating person for
-- themself (never naming themself as delegate); HR for anyone, never naming HR's own person as the
-- delegate (BUILD_PLAN P1-T17; docs/02 F17 "a person or HR sets delegations"; spec filled-by tl/hr). The
-- Portal Admin never. What a writer other than the delegator or the top may write is narrowed by the
-- guard below (round 2, security H-1 and M-2): remarks-only cover, and ending any cover early.
-- Read (round 2, security L-1, BUILD_PLAN D-5): the two people, the Founder, the Business Head and HR
-- (who administers cover). Not the manager line: HR writes manager_id (M-R2-1), so in_line_of would let
-- HR choose readers, and delegations now carry routing and reach.
alter policy delegations_select on public.delegations
  using (
    from_person_id = (select public.current_person_id())
    or to_person_id = (select public.current_person_id())
    or (select public.my_role()) in ('hr', 'founder', 'business_head'));
alter policy delegations_insert on public.delegations
  with check (
    (select public.is_top())
    or ((select public.my_role()) <> 'portal_admin'
        and from_person_id = (select public.current_person_id())
        and to_person_id <> (select public.current_person_id()))
    or ((select public.my_role()) = 'hr'
        and to_person_id <> (select public.current_person_id())));
alter policy delegations_update on public.delegations
  using (
    (select public.is_top())
    or ((select public.my_role()) <> 'portal_admin'
        and from_person_id = (select public.current_person_id()))
    or (select public.my_role()) = 'hr')
  with check (
    (select public.is_top())
    or ((select public.my_role()) <> 'portal_admin'
        and from_person_id = (select public.current_person_id())
        and to_person_id <> (select public.current_person_id()))
    or ((select public.my_role()) = 'hr'
        and to_person_id <> (select public.current_person_id())));

-- The values (API callers): two different people, the delegate still has access, a last day on or after
-- the first, at most 90 days, covers a non-empty set of approvals, remarks and alerts, and a new one that
-- has not already ended. Who the delegating person is never changes (except by the Founder or Business
-- Head). A delegation is ended by moving its last day to yesterday (end_delegation).
-- Round 2 (security H-1, M-1, M-2):
--   * Only the delegator, the Founder or the Business Head may write a delegation that covers approvals
--     or alerts: insert it, change it in any way, or add those covers. Anyone else the policies let write
--     (today HR) writes remarks-only cover. The writer is judged by who they are, never by in_line_of or
--     manager_id, which HR writes (M-R2-1).
--   * Anyone who may write a delegation may end it early: the last day only moves earlier and nothing
--     else changes (end_delegation also moves the first day of a cover that has not started to the same
--     past day). Ending only removes power.
--   * The Portal Admin is never on either side of a delegation (docs/04 §1: no business data).
-- Security definer (it reads auth_hooks.person_has_access and people.role), so it asks the role setting,
-- as P1-T13's alerts.after_person_write does, rather than current_user.
create or replace function private.guard_delegation_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid;
  v_today date := work.local_date(now());
  v_owner boolean;
  v_end_only boolean := false;
  v_power text[] := array['approvals', 'alerts'];
begin
  if coalesce(pg_catalog.current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  v_me := public.current_person_id();
  -- A caller with no person (unlinked, exit_on passed): the policies refuse it; say nothing here.
  if v_me is null then
    return new;
  end if;
  -- A row the policies' with-check refuses (someone else's cover, naming oneself, the Portal Admin as a
  -- writer): say nothing here and let RLS refuse it (42501), as BEFORE triggers run before the check.
  if not (public.is_top()
          or (public.my_role() <> 'portal_admin' and new.from_person_id = v_me and new.to_person_id <> v_me)
          or (public.my_role() = 'hr' and new.to_person_id <> v_me)) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.from_person_id is distinct from old.from_person_id and not public.is_top() then
    raise exception using errcode = '42501', message = 'The person away never changes; set up a new delegation instead';
  end if;
  v_owner := public.is_top()
             or (new.from_person_id = v_me and (tg_op = 'INSERT' or old.from_person_id = v_me));
  if tg_op = 'UPDATE' then
    v_end_only := (to_jsonb(new) - array['starts_on', 'ends_on', 'updated_at', 'updated_by'])
                    = (to_jsonb(old) - array['starts_on', 'ends_on', 'updated_at', 'updated_by'])
                  and new.ends_on <= old.ends_on
                  and ((new.starts_on = old.starts_on and new.ends_on >= old.starts_on)
                       or (new.ends_on < v_today and new.starts_on = least(old.starts_on, new.ends_on)));
  end if;
  if not v_end_only
     and exists (select 1 from public.people pp
                 where pp.id in (new.from_person_id, new.to_person_id) and pp.role = 'portal_admin') then
    raise exception using errcode = '42501', message = 'The Portal Admin never gives or takes on cover';
  end if;
  if not v_owner and not v_end_only
     and (coalesce(new.covers, '{approvals,remarks,alerts}'::text[]) && v_power
          or (tg_op = 'UPDATE' and coalesce(old.covers, '{approvals,remarks,alerts}'::text[]) && v_power)) then
    raise exception using errcode = '42501',
      message = 'Only the person away, the Founder or the Business Head can hand over approvals or alerts. You can set up cover for remarks, or end a cover early';
  end if;
  if v_end_only then
    return new;
  end if;
  if new.from_person_id is null or new.to_person_id is null or new.from_person_id = new.to_person_id then
    raise exception using errcode = '42501', message = 'A delegation goes from one person to another';
  end if;
  if (tg_op = 'INSERT' or new.to_person_id is distinct from old.to_person_id)
     and not auth_hooks.person_has_access(new.to_person_id) then
    raise exception using errcode = '22023', message = 'Pick a delegate who still works here';
  end if;
  if new.starts_on is null or new.ends_on is null or new.ends_on < new.starts_on then
    raise exception using errcode = '22023', message = 'The last day comes on or after the first day';
  end if;
  if new.ends_on - new.starts_on + 1 > 90 then  -- both ends count: 90 calendar days at most
    raise exception using errcode = '22023', message = 'A delegation covers at most 90 days';
  end if;
  if tg_op = 'INSERT' and new.ends_on < v_today then
    raise exception using errcode = '22023', message = 'The last day has already passed';
  end if;
  new.covers := coalesce(new.covers, '{approvals,remarks,alerts}'::text[]);
  if cardinality(new.covers) = 0
     or exists (select 1 from unnest(new.covers) c where c is null or c not in ('approvals', 'remarks', 'alerts')) then
    raise exception using errcode = '22023', message = 'A delegation covers approvals, remarks, alerts, or some of them';
  end if;
  new.covers := array(select distinct c from unnest(new.covers) c order by c);
  return new;
end $$;
revoke all on function private.guard_delegation_write() from public, anon, authenticated;
create trigger delegations_20_guard before insert or update on public.delegations
  for each row execute function private.guard_delegation_write();

-- =====================================================================================================
-- G. notify() with delegation routing
-- =====================================================================================================
-- P1-T13 round 3's text (20261223140200_10_alerts_round2: P1-T09's, with an alert notification checked
-- against the alert row, 'alert_row') with one addition, step 6: for each recipient who got the
-- notification, each active delegate (access.delegates_of, the kind's cover by access.cover_of) gets a
-- copy with on_behalf_of = that recipient, unless the delegate is the actor or a recipient already (one
-- copy per delegate per call, on behalf of the first recipient they cover). A
-- delegate who can see what it is about (threads.person_sees on the same check the recipients passed:
-- the record, or for an alert the alert row, alerts_select's branches) gets the same title, text and
-- link; anyone else
-- gets a generic line naming only the person they cover, with no record, thread, alert, text or link to
-- it (delegation never widens reach).
create or replace function threads.notify(
  p_kind text, p_reason text, p_recipients uuid[], p_actor uuid, p_title text, p_body text,
  p_link_path text, p_link_query text, p_record_type text, p_record_id uuid,
  p_page_key text default null, p_thread_id uuid default null, p_alert_id uuid default null,
  p_priority public.notif_priority default null, p_group_base text default null)
  returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_kind record;
  v_type text := p_record_type;
  v_id uuid := p_record_id;
  v_page text := p_page_key;
  v_priority public.notif_priority;
  v_group text;
  v_cover text := access.cover_of(p_kind);
  v_told uuid[] := '{}';
  v_copied uuid[] := '{}';
  v_n int := 0;
  r uuid;
  d uuid;
begin
  select * into v_kind from threads.notification_kinds() k where k.kind = p_kind;
  if not found then
    raise exception 'notify: unknown notification kind %', p_kind;
  end if;
  if p_reason is null or p_reason not in ('assigned', 'mentioned', 'reply', 'owner', 'watching', 'escalated',
                                          'review', 'access', 'digest') then
    raise exception 'notify: unknown reason %', p_reason;
  end if;
  v_priority := coalesce(p_priority, v_kind.priority);
  if v_priority is null then
    raise exception 'notify: % needs a priority (by severity)', p_kind;
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'notify: a title is required';
  end if;
  if p_thread_id is not null then
    select t.record_type, t.record_id, t.page_key into v_type, v_id, v_page
    from public.threads t where t.id = p_thread_id;
  elsif p_alert_id is not null then
    -- P1-T13 round 3b: an alert notification goes to whoever can see the alert row (alerts_select), not to
    -- whoever can read its remarks; remark notifications (p_thread_id) keep the remark check.
    v_type := 'alert_row';
    v_id := p_alert_id;
    v_page := null;
  end if;

  for r in
    select distinct x from unnest(coalesce(p_recipients, '{}'::uuid[])) x
    where x is not null and x is distinct from p_actor
  loop
    continue when not threads.person_sees(r, v_type, v_id, v_page);
    continue when p_thread_id is not null and v_kind.can_mute and p_reason in ('reply', 'watching')
                  and exists (select 1 from public.thread_participants tp
                              where tp.thread_id = p_thread_id and tp.person_id = r and tp.muted);
    v_group := null;
    if p_group_base is not null then
      select n.group_key into v_group
      from public.notifications n
      where n.recipient_id = r and n.group_key is not null
        and left(n.group_key, length(p_group_base) + 1) = p_group_base || ':'
        and n.created_at > now() - interval '10 minutes'
      order by n.created_at desc
      limit 1;
      v_group := coalesce(v_group,
                          p_group_base || ':' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD"T"HH24MISSUS'));
    end if;
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                      record_type, record_id, thread_id, alert_id, actor_id, priority, group_key)
    values (r, p_kind, p_reason, left(btrim(p_title), 200), left(p_body, 280), coalesce(p_link_path, '/'),
            p_link_query, p_record_type, p_record_id, p_thread_id, p_alert_id, p_actor, v_priority, v_group);
    v_n := v_n + 1;
    v_told := v_told || r;
  end loop;

  -- 6. Delegates (P1-T17).
  if v_cover is not null then
    foreach r in array v_told loop
      foreach d in array access.delegates_of(r, v_cover) loop
        continue when d is not distinct from p_actor
                      or d = any (coalesce(p_recipients, '{}'::uuid[]))
                      or d = any (v_told);
        continue when d = any (v_copied);
        v_copied := v_copied || d;
        if threads.person_sees(d, v_type, v_id, v_page) then
          insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                            record_type, record_id, thread_id, alert_id, actor_id, priority,
                                            group_key, on_behalf_of)
          values (d, p_kind, p_reason, left(btrim(p_title), 200), left(p_body, 280), coalesce(p_link_path, '/'),
                  p_link_query, p_record_type, p_record_id, p_thread_id, p_alert_id, p_actor, v_priority,
                  access.group_key(d, p_group_base), r);
        else
          insert into public.notifications (recipient_id, kind, reason, title, body, link_path, link_query,
                                            record_type, record_id, thread_id, alert_id, actor_id, priority,
                                            group_key, on_behalf_of)
          values (d, p_kind, p_reason,
                  left('Something new for ' || access.name_of(r) || ', whom you cover', 200),
                  left('You are covering for ' || access.name_of(r)
                       || ', but you cannot open this record. Ask them or their manager if it needs you.', 280),
                  '/settings/delegation', null, null, null, null, null, null, v_priority,
                  access.group_key(d, 'delegated:' || r::text || ':' || p_kind), r);
        end if;
        v_n := v_n + 1;
      end loop;
    end loop;
  end if;
  return v_n;
end $$;
comment on function threads.notify(text, text, uuid[], uuid, text, text, text, text, text, uuid, text, uuid, uuid, public.notif_priority, text) is
  'docs/03 §6 fan-out: drop the actor, drop who cannot see, group, insert one notification per recipient; copies to active delegates (P1-T17), generic when the delegate cannot see the record. Owner only.';

-- =====================================================================================================
-- H. Alerts
-- =====================================================================================================
-- A delegate whose delegation covers alerts acts on an alert the delegator owns, but only when they can
-- already see its record (alerts_select's can_see_record branch): delegation never widens reach. WITH
-- CHECK asks the same of the new row, so a delegate cannot hand the alert to anyone else.
alter policy alerts_update on public.alerts
  using ((select public.can_see_alert_for(owner_id, rule_code))
         or ((select public.delegated_to_me(owner_id, 'alerts'))
             and (select public.can_see_record(record_type, record_id))))
  with check ((select public.can_see_alert_for(owner_id, rule_code))
              or ((select public.delegated_to_me(owner_id, 'alerts'))
                  and (select public.can_see_record(record_type, record_id))));

-- What a delegate may not do that the owner's line may (fires after alerts_20_guard): hand the alert over,
-- or snooze it once it has escalated (docs/03 §5: the owner does not, so neither does their cover).
create or replace function private.guard_alert_delegate() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or public.can_see_alert_for(old.owner_id, old.rule_code) then
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception using errcode = '42501', message = 'You cover this alert for its owner; only they or their manager hand it over';
  end if;
  if new.state = 'snoozed' and coalesce(old.escalation_level, 0) >= 1
     and (new.state is distinct from old.state or new.snoozed_until is distinct from old.snoozed_until) then
    raise exception using errcode = '42501',
      message = 'This alert was escalated, so the person it was escalated to (or above) decides on a snooze';
  end if;
  return new;
end $$;
revoke all on function private.guard_alert_delegate() from public, anon, authenticated;
create trigger alerts_21_guard_delegate before update on public.alerts
  for each row execute function private.guard_alert_delegate();

-- access_request_pending (P1-T13 09_alert_rules_work): the owner is the routed approver
-- (access.approver_of), whose delegate is told through notify(); the link opens the request on the
-- approver queue (/access-requests?request=<id>) instead of /inbox. P1-T13's text otherwise.
create or replace function alerts.rule_access_request_pending(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('access_request_pending:' || r.id)::text, 'access_request'::text, r.id, access.approver_of(r.person_id),
         alerts.rule_severity('access_request_pending'),
         'Access request waiting',
         alerts.name_of(r.person_id) || ' asked for access to a ' || r.scope_type::text || ' on '
           || alerts.at_text(r.created_at) || '.',
         '/access-requests'::text, ('request=' || r.id)::text, null::uuid, p.department_id
  from public.access_requests r
  join public.people p on p.id = r.person_id
  where r.status = 'pending'
    and r.created_at <= p_now - make_interval(hours => alerts.num('access_request_pending', 'hours', 24)::int);
$$;
revoke all on function alerts.rule_access_request_pending(timestamptz) from public, anon, authenticated, service_role;

-- Owner only: everything in schema access.
revoke all on all functions in schema access from public, anon, authenticated, service_role;
