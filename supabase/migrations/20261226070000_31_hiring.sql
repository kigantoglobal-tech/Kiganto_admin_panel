-- P4-T07: Hiring (docs/02 F21, docs/04 §3 and §6; BUILD_PLAN P4-T07).
-- No policy of requisitions or candidates changes: the Founder, the Business Head, HR, Talent and the
-- department's Team Lead read them (docs/04 §3), and nobody else learns that a candidate exists.
--
--   A. columns and tables      as spec/schema.sql. The four new tables are written by functions only.
--   B. visibility              can_see_candidate, can_see_interview; hidden columns; the audit masks
--   C. free text               no card, account, PAN or Aadhaar number (P4-T06) and no salary
--   D. requisitions            a draft waits for the Founder or the Business Head, their own included (user
--                              decision, 2026-12-26); requisition_events keeps who raised, changed and approved it
--   E. candidates              details by Talent and the Business Head; stages by move_candidate only
--   F. interviews              a meeting named for the role, never for the candidate
--   G. feedback                one's own, once; an interviewer reads the others' after sending it
--   H. capacity_gaps           what pre-fills a requisition (capacity_overload)
--   I. the bell                the role, never the candidate's name
--   J. retention               TODO(Q-30): 12 months after closing, the personal details are cleared
--
-- Guards are security invoker and act on statements run as authenticated (the Data API); seeds, jobs and
-- definer functions pass. Messages are fixed and never repeat a value.

-- =====================================================================================================
-- A. Columns and tables (as spec/schema.sql)
-- =====================================================================================================
alter table public.requisitions
  add column decision_note text,
  add column closed_at timestamptz;
alter table public.candidates
  add column consent_on date,
  add column cleared_at timestamptz;
comment on column public.requisitions.status is 'Lifecycle; draft waits for approval [filled by: talent, bh]';
comment on column public.requisitions.decision_note is 'Why it was declined, put on hold or cancelled [filled by: founder, bh, talent]';
comment on column public.requisitions.closed_at is 'When it was filled or cancelled; candidates not hired are cleared 12 months later (Q-30) [filled by: sys]';
comment on column public.candidates.consent_on is 'When the candidate agreed that we keep their details (Q-30) [filled by: talent, tl]';
comment on column public.candidates.cleared_at is 'When the personal details were cleared (Q-30) [filled by: sys]';

create table public.requisition_events (
  id uuid default gen_random_uuid() primary key,
  requisition_id uuid not null,
  kind text not null,
  at timestamptz default now() not null,
  person_id uuid,
  to_status public.requisition_status,
  details text,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.requisition_events enable row level security;
comment on table public.requisition_events is 'What happened to a requisition: who raised it, changed it, approved it and moved it.';
comment on column public.requisition_events.id is 'Primary key [filled by: sys]';
comment on column public.requisition_events.requisition_id is 'Requisition [filled by: sys]';
comment on column public.requisition_events.kind is 'raised, changed (role, department or reason), adjusted (skills or urgency), moved [filled by: sys]';
comment on column public.requisition_events.at is 'When [filled by: sys]';
comment on column public.requisition_events.person_id is 'Who; empty for the system [filled by: sys]';
comment on column public.requisition_events.to_status is 'The status it moved to [filled by: sys]';
comment on column public.requisition_events.details is 'What it said before and after, or the reason given [filled by: sys]';
comment on column public.requisition_events.created_at is 'Created [filled by: sys]';
comment on column public.requisition_events.created_by is 'Creator [filled by: sys]';
comment on column public.requisition_events.updated_at is 'Last change [filled by: sys]';
comment on column public.requisition_events.updated_by is 'Last changed by [filled by: sys]';

create table public.candidate_stages (
  id uuid default gen_random_uuid() primary key,
  candidate_id uuid not null,
  from_stage public.candidate_stage,
  to_stage public.candidate_stage not null,
  moved_at timestamptz default now() not null,
  moved_by uuid,
  note text,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.candidate_stages enable row level security;
comment on table public.candidate_stages is 'Every stage a candidate moved to, forward and back.';
comment on column public.candidate_stages.id is 'Primary key [filled by: sys]';
comment on column public.candidate_stages.candidate_id is 'Candidate [filled by: sys]';
comment on column public.candidate_stages.from_stage is 'Before; empty when they were added [filled by: sys]';
comment on column public.candidate_stages.to_stage is 'After [filled by: sys]';
comment on column public.candidate_stages.moved_at is 'When [filled by: sys]';
comment on column public.candidate_stages.moved_by is 'Who [filled by: sys]';
comment on column public.candidate_stages.note is 'Why (needed to reject, for a withdrawal and to move back) [filled by: talent, tl, hr] [restricted personal data]';
comment on column public.candidate_stages.created_at is 'Created [filled by: sys]';
comment on column public.candidate_stages.created_by is 'Creator [filled by: sys]';
comment on column public.candidate_stages.updated_at is 'Last change [filled by: sys]';
comment on column public.candidate_stages.updated_by is 'Last changed by [filled by: sys]';

create table public.interviews (
  id uuid default gen_random_uuid() primary key,
  candidate_id uuid not null,
  wanted_by date,
  meeting_id uuid,
  cancelled_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.interviews enable row level security;
comment on table public.interviews is 'An interview asked for, then booked as a meeting that never names the candidate.';
comment on column public.interviews.id is 'Primary key [filled by: sys]';
comment on column public.interviews.candidate_id is 'Candidate [filled by: sys]';
comment on column public.interviews.wanted_by is 'The agreed date to hold it by [filled by: talent, tl]';
comment on column public.interviews.meeting_id is 'The meeting; empty while it waits to be booked [filled by: sys]';
comment on column public.interviews.cancelled_at is 'No longer needed before it was booked [filled by: sys]';
comment on column public.interviews.created_at is 'Created [filled by: sys]';
comment on column public.interviews.created_by is 'Creator [filled by: sys]';
comment on column public.interviews.updated_at is 'Last change [filled by: sys]';
comment on column public.interviews.updated_by is 'Last changed by [filled by: sys]';
create unique index on public.interviews (meeting_id) where meeting_id is not null;

create table public.interview_feedback (
  id uuid default gen_random_uuid() primary key,
  interview_id uuid not null,
  person_id uuid not null,
  recommendation text,
  notes text,
  sent_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (interview_id, person_id)
);
alter table public.interview_feedback enable row level security;
comment on table public.interview_feedback is 'The interviewers of an interview and what each of them said.';
comment on column public.interview_feedback.id is 'Primary key [filled by: sys]';
comment on column public.interview_feedback.interview_id is 'Interview [filled by: sys]';
comment on column public.interview_feedback.person_id is 'Interviewer [filled by: sys]';
comment on column public.interview_feedback.recommendation is 'strong_yes, yes, no, strong_no; empty until sent [filled by: founder, bh, hr, talent, tl] [restricted personal data]';
comment on column public.interview_feedback.notes is 'What they saw [filled by: founder, bh, hr, talent, tl] [restricted personal data]';
comment on column public.interview_feedback.sent_at is 'When it was sent; it does not change afterwards [filled by: sys]';
comment on column public.interview_feedback.removed_at is 'When they were taken off as an interviewer (kept, never deleted) [filled by: sys]';
comment on column public.interview_feedback.created_at is 'Created [filled by: sys]';
comment on column public.interview_feedback.created_by is 'Creator [filled by: sys]';
comment on column public.interview_feedback.updated_at is 'Last change [filled by: sys]';
comment on column public.interview_feedback.updated_by is 'Last changed by [filled by: sys]';

alter table public.requisition_events add foreign key (requisition_id) references public.requisitions(id);
alter table public.requisition_events add foreign key (person_id) references public.people(id);
alter table public.requisition_events add foreign key (created_by) references public.people(id);
alter table public.requisition_events add foreign key (updated_by) references public.people(id);
alter table public.candidate_stages add foreign key (candidate_id) references public.candidates(id);
alter table public.candidate_stages add foreign key (moved_by) references public.people(id);
alter table public.candidate_stages add foreign key (created_by) references public.people(id);
alter table public.candidate_stages add foreign key (updated_by) references public.people(id);
alter table public.interviews add foreign key (candidate_id) references public.candidates(id);
alter table public.interviews add foreign key (meeting_id) references public.meetings(id);
alter table public.interviews add foreign key (created_by) references public.people(id);
alter table public.interviews add foreign key (updated_by) references public.people(id);
alter table public.interview_feedback add foreign key (interview_id) references public.interviews(id);
alter table public.interview_feedback add foreign key (person_id) references public.people(id);
alter table public.interview_feedback add foreign key (created_by) references public.people(id);
alter table public.interview_feedback add foreign key (updated_by) references public.people(id);
create index on public.requisition_events (requisition_id);
create index on public.requisition_events (person_id);
create index on public.candidate_stages (candidate_id);
create index on public.candidate_stages (moved_by);
create index on public.interviews (candidate_id);
create index on public.interviews (meeting_id);
create index on public.interview_feedback (interview_id);
create index on public.interview_feedback (person_id);

-- =====================================================================================================
-- B. Visibility
-- =====================================================================================================
create or replace function public.can_see_candidate(p_candidate_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_candidates_of(c.requisition_id) from public.candidates c where c.id = p_candidate_id), false);
$$;
comment on function public.can_see_candidate(uuid) is 'P4-T07: a candidate by id, as their requisition.';

create or replace function public.can_see_interview(p_interview_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_candidate(i.candidate_id) from public.interviews i where i.id = p_interview_id), false);
$$;
comment on function public.can_see_interview(uuid) is 'P4-T07: an interview by id, as its candidate.';

create policy requisition_events_select on public.requisition_events for select to authenticated
  using ((select public.can_see_candidates_of(requisition_id)));
create policy requisition_events_insert on public.requisition_events for insert to authenticated with check (false);
create policy requisition_events_update on public.requisition_events for update to authenticated using (false) with check (false);
create policy candidate_stages_select on public.candidate_stages for select to authenticated
  using ((select public.can_see_candidate(candidate_id)));
create policy candidate_stages_insert on public.candidate_stages for insert to authenticated with check (false);
create policy candidate_stages_update on public.candidate_stages for update to authenticated using (false) with check (false);
create policy interviews_select on public.interviews for select to authenticated
  using ((select public.can_see_candidate(candidate_id)));
create policy interviews_insert on public.interviews for insert to authenticated with check (false);
create policy interviews_update on public.interviews for update to authenticated using (false) with check (false);
create policy interview_feedback_select on public.interview_feedback for select to authenticated
  using ((select public.can_see_interview(interview_id)));
create policy interview_feedback_insert on public.interview_feedback for insert to authenticated with check (false);
create policy interview_feedback_update on public.interview_feedback for update to authenticated using (false) with check (false);

revoke insert, update on public.requisition_events, public.candidate_stages, public.interviews, public.interview_feedback
  from authenticated, anon;
-- The texts are read through candidate_history and hiring_interviews, which decide who reads which.
revoke select on public.candidate_stages, public.interview_feedback from authenticated;
grant select (id, candidate_id, from_stage, to_stage, moved_at, moved_by, created_at, created_by, updated_at, updated_by)
  on public.candidate_stages to authenticated;
grant select (id, interview_id, person_id, sent_at, removed_at, created_at, created_by, updated_at, updated_by)
  on public.interview_feedback to authenticated;
grant select (consent_on, cleared_at) on public.candidates to authenticated;

create or replace view public.candidates_public with (security_invoker = true) as
select c.id, c.requisition_id, c.name, h.email, c.source, c.stage, c.stage_at, c.owner_id, c.offer_issued_on,
       c.offer_accepted, c.joining_on, c.joined, c.created_at, c.created_by, c.updated_at, c.updated_by,
       c.consent_on, c.cleared_at
from public.candidates c
left join lateral private.candidates_hidden(c.id) h on true;

-- The audit log is kept for seven years, a candidate's details for one (Q-30): name and source are masked there too.
create or replace function audit.secret_columns() returns table (table_name name, column_name name)
  language sql immutable set search_path = public, pg_temp as $$
  values ('push_subscriptions'::name, 'p256dh'::name),
         ('push_subscriptions', 'auth'),
         ('integration_connections', 'secret_ref'),
         ('joiner_setups', 'draft'),
         ('people', 'auth_user_id'),
         ('people_private', 'documents_due_on'),
         ('candidates', 'name'),
         ('candidates', 'source');
$$;
select audit.attach_all();

-- Does that person read the requisitions of this department, and so its candidates? can_see_requisition answers only
-- for the caller, and only threads.person_sees may answer as somebody else, so this is worked out from their own row:
-- docs/04 §3 without a Team Lead's grants and stand-in turns. Never more than can_see_requisition (tested).
create or replace function private.reads_hiring(p_person uuid, p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(p.id)
       and (p.role in ('founder', 'business_head', 'hr', 'talent')
            or (p.role = 'team_lead'
                and (p.department_id = p_department_id
                     or exists (select 1 from public.departments d where d.id = p_department_id and d.lead_person_id = p.id))))
    from public.people p where p.id = p_person), false);
$$;
comment on function private.reads_hiring(uuid, uuid) is
  'P4-T07: does that person read this department''s requisitions and candidates by their role (docs/04 §3)? Owner only.';

-- =====================================================================================================
-- C. Free text
-- =====================================================================================================
-- Trimmed, empty as null, not too long, no card, account, PAN or Aadhaar number (private.refuse_id_number) and
-- no pay. Read sentence by sentence, a sentence names a pay when it has
--   1. CTC, LPA, a salary or a stipend with its number: "CTC 6", "6 LPA", "salary of 40";
--   2. a word for pay and an amount of money: "in hand 45k", "package 12 lakh", "CTC around Rs. 6 lakh";
--   3. an amount of money for a month or a year: "8 lakhs per annum", "Rs 40,000 per month".
-- 2 and 3 pass when the sentence is about advertising, sales or an audience ("ran ads of 5 lakh a month"). "Take-home
-- test 8/10" and "no salary talk in round 2" hold no amount and pass.
create or replace function private.hiring_text(p_text text, p_what text, p_max int) returns text
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
declare
  v text := nullif(btrim(p_text), '');
  c_unit constant text := '[0-9][0-9.,]*\s*(k|l|lakhs?|lacs?|thousand|crores?|cr)\M';
  c_money constant text := '((₹|\m(rs|inr|rupees))\s*[0-9]|\m' || c_unit || '|\m[0-9]{1,3}(,[0-9]{2,3})+|\m[0-9]{5,}\M)';
  s text;
begin
  if length(v) > p_max then
    raise exception using errcode = '22023', message = p_what || ': too long';
  end if;
  perform private.refuse_id_number(v, p_what);
  for s in
    select x from regexp_split_to_table(
      replace(regexp_replace(lower(v), '\mrs\.\s*', 'rs ', 'g'), 'l.p.a', 'lpa'), '[.;!?]+(\s+|$)|\n+') x
  loop
    if s ~ '\m(ctc|lpa|salar(y|ies)|stipend)\M[\s:=,-]*((expectations?|expected|of|is|was|at|around|about|approx)\M[\s:=,-]*)*[0-9]'
       or s ~ '[0-9][0-9.,]*\s*(ctc|lpa)\M'
       or (s !~ '\m(ads?|advertising|budgets?|spends?|campaigns?|revenue|sales|turnover|billings?|clients?|followers|views|reach|leads|traffic|visits|users|orders|subscribers|impressions)\M'
           and ((s ~ c_money and s ~ '\m(ctc|salar(y|ies)|stipend|package|compensation|remuneration|in[- ]?hand|take[- ]?home)\M')
                or s ~ ('((₹|\m(rs|inr|rupees))\s*[0-9][0-9.,]*(\s*(k|l|lakhs?|lacs?|thousand))?|\m' || c_unit
                        || ')\s*(per|a|/|p\.?)\s*(month|mo|m|annum|year|yr|a)\M'))) then
      raise exception using errcode = '22023', message = p_what || ': salary does not go in the panel; leave it out';
    end if;
  end loop;
  return v;
end $$;
comment on function private.hiring_text(text, text, int) is
  'P4-T07 (G-07, docs/04 §5): a hiring text, trimmed. Refused when too long, with an identity or account number, or with a salary. The message never repeats the text.';

-- =====================================================================================================
-- I. The bell (first, because D to G use it). Kinds decision_needed and access_decided, as P4-T06.
-- =====================================================================================================
create or replace function private.tell_hiring(p_people uuid[], p_kind text, p_title text, p_body text, p_link text,
                                               p_record_type text, p_record_id uuid, p_department_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  x uuid;
begin
  for x in select distinct u from unnest(p_people) u where u is not null and u is distinct from me loop
    if private.reads_hiring(x, p_department_id) then
      insert into public.notifications (recipient_id, kind, reason, title, body, link_path, record_type, record_id,
                                        actor_id, priority)
      values (x, p_kind, 'access', left(p_title, 200), left(p_body, 280), p_link, p_record_type, p_record_id, me, 'normal');
    end if;
  end loop;
end $$;
comment on function private.tell_hiring(uuid[], text, text, text, text, text, uuid, uuid) is
  'P4-T07: a bell message about hiring, to those of the people who read this department''s hiring. Callers write the role, never a candidate''s name (docs/03).';

-- Talent and the Business Head run hiring: they move an approved requisition and every candidate, and change the
-- details. One place, so that a wider right (P2-T11) is one line.
create or replace function private.runs_hiring(p_role public.app_role) returns boolean
  language sql immutable security invoker set search_path = public, pg_temp as $$
  select coalesce(p_role in ('talent', 'business_head'), false);
$$;

create or replace function private.people_with_role(p_role public.app_role, p_not uuid default null) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p.id), '{}') from public.people p
  where p.role = p_role and p.id is distinct from p_not and auth_hooks.person_has_access(p.id);
$$;

-- =====================================================================================================
-- D. Requisitions
-- =====================================================================================================
create or replace function private.guard_requisitions() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' or new.approved_by is not null or new.approved_at is not null
       or new.first_shortlist_on is not null or new.decision_note is not null or new.closed_at is not null then
      raise exception using errcode = '42501', message = 'requisitions: a requisition starts as a draft and waits for approval';
    end if;
  else
    if (new.status, new.requested_by, new.approved_by, new.approved_at, new.first_shortlist_on, new.decision_note, new.closed_at)
       is distinct from
       (old.status, old.requested_by, old.approved_by, old.approved_at, old.first_shortlist_on, old.decision_note, old.closed_at) then
      raise exception using errcode = '42501',
        message = 'requisitions: approval and status change through decide_requisition and move_requisition only';
    end if;
    if (new.department_id, new.role_title, new.skills, new.urgency, new.reason)
       is not distinct from (old.department_id, old.role_title, old.skills, old.urgency, old.reason) then
      return new;
    end if;
    if old.status in ('filled', 'cancelled') then
      raise exception using errcode = '42501', message = 'requisitions: a closed requisition is not changed';
    end if;
    if old.status is distinct from 'draft'
       and (new.department_id, new.role_title, new.reason) is distinct from (old.department_id, old.role_title, old.reason) then
      raise exception using errcode = '42501',
        message = 'requisitions: the department, role and reason stay as approved; raise a new one to change them';
    end if;
  end if;
  new.role_title := private.hiring_text(new.role_title, 'Role', 120);
  if new.role_title is null then
    raise exception using errcode = '22023', message = 'requisitions: a role is required';
  end if;
  new.skills := private.hiring_text(new.skills, 'Skills', 500);
  new.reason := private.hiring_text(new.reason, 'Reason', 1000);
  return new;
end $$;
comment on function private.guard_requisitions() is
  'P4-T07: a requisition is filed as a draft; approval and status go through the functions; after approval the department, role and reason stay as approved.';
create trigger guard_requisitions before insert or update on public.requisitions
  for each row execute function private.guard_requisitions();

-- What happened, and by whom. Whoever approves reads here who raised it and who last changed the role, the
-- department or the reason, also when that was themselves.
create or replace function private.log_requisition() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_dept text;
begin
  if tg_op = 'INSERT' then
    insert into public.requisition_events (requisition_id, kind, at, person_id, to_status)
    values (new.id, 'raised', clock_timestamp(), coalesce(me, new.requested_by), new.status);
    return null;
  end if;
  if (new.role_title, new.department_id, new.reason) is distinct from (old.role_title, old.department_id, old.reason) then
    if new.department_id is distinct from old.department_id then
      select 'Department: ' || a.name || ' to ' || b.name into v_dept
      from public.departments a, public.departments b where a.id = old.department_id and b.id = new.department_id;
    end if;
    insert into public.requisition_events (requisition_id, kind, at, person_id, details)
    values (new.id, 'changed', clock_timestamp(), me, concat_ws(E'\n',
      case when new.role_title is distinct from old.role_title then 'Role: ' || old.role_title || ' to ' || new.role_title end,
      v_dept,
      case when new.reason is distinct from old.reason then 'The reason was: ' || coalesce(old.reason, 'not recorded') end));
  end if;
  if (new.skills, new.urgency) is distinct from (old.skills, old.urgency) then
    insert into public.requisition_events (requisition_id, kind, at, person_id, details)
    values (new.id, 'adjusted', clock_timestamp(), me, concat_ws(E'\n',
      case when new.urgency is distinct from old.urgency then 'Urgency: ' || old.urgency || ' to ' || new.urgency end,
      case when new.skills is distinct from old.skills then 'The skills were: ' || coalesce(old.skills, 'not recorded') end));
  end if;
  if new.status is distinct from old.status then
    insert into public.requisition_events (requisition_id, kind, at, person_id, to_status, details)
    values (new.id, 'moved', clock_timestamp(), me, new.status, new.decision_note);
  end if;
  return null;
end $$;
comment on function private.log_requisition() is
  'P4-T07: requisition_events, by whatever path the requisition was written.';
create trigger requisitions_60_log after insert or update on public.requisitions
  for each row execute function private.log_requisition();

-- Whoever approves is asked: the Business Head, or the Founder when the Business Head asks or is not there.
create or replace function private.after_requisition() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_who uuid[];
begin
  if public.current_person_id() is null or new.status is distinct from 'draft' then
    return null;
  end if;
  v_who := private.people_with_role('business_head', new.requested_by);
  if cardinality(v_who) = 0 then
    v_who := private.people_with_role('founder', new.requested_by);
  end if;
  perform private.tell_hiring(v_who, 'decision_needed', alerts.name_of(new.requested_by) || ' asks to hire: ' || new.role_title,
    'Approve or decline it.', '/hiring/' || new.id, 'requisition', new.id, new.department_id);
  return null;
end $$;
create trigger requisitions_70_tell after insert on public.requisitions
  for each row execute function private.after_requisition();

create or replace function public.decide_requisition(p_id uuid, p_seen timestamptz, p_approve boolean, p_note text default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.requisitions;
  v_note text := private.hiring_text(p_note, 'Reason', 500);
  v_raised boolean;
begin
  if me is null or public.my_role() not in ('founder', 'business_head') then
    raise exception using errcode = '42501', message = 'decide_requisition: only the Founder or the Business Head decides';
  end if;
  select * into r from public.requisitions x where x.id = p_id for no key update;
  if not found then
    raise exception using errcode = '22023', message = 'decide_requisition: no such requisition';
  end if;
  if r.status is distinct from 'draft' then
    raise exception using errcode = '55000', message = 'decide_requisition: already decided';
  end if;
  if r.updated_at is distinct from p_seen then
    raise exception using errcode = '55000', message = 'decide_requisition: changed since you opened it';
  end if;
  if p_approve is null or (not p_approve and v_note is null) then
    raise exception using errcode = '22023', message = 'decide_requisition: say why it is declined';
  end if;
  update public.requisitions
  set status = case when p_approve then 'approved' else 'cancelled' end::public.requisition_status,
      approved_by = case when p_approve then me end, approved_at = case when p_approve then now() end,
      decision_note = v_note, closed_at = case when not p_approve then now() end
  where id = r.id;
  perform setup.close_notifications('requisition', r.id);
  perform private.tell_hiring(array[r.requested_by], 'access_decided',
    case when p_approve then 'Approved to hire: ' else 'Declined to hire: ' end || r.role_title, null,
    '/hiring/' || r.id, 'requisition', r.id, r.department_id);
  if p_approve then
    perform private.tell_hiring(private.people_with_role('talent', r.requested_by), 'access_decided',
      'New approved requisition: ' || r.role_title, 'Open it and start looking for candidates.',
      '/hiring/' || r.id, 'requisition', r.id, r.department_id);
    -- User decision, 2026-12-26: the Business Head and the Founder approve their own too. The Founder hears of the
    -- Business Head's own: raised by them, or with a role, department or reason they changed.
    v_raised := me is not distinct from r.requested_by;
    if public.my_role() = 'business_head' and (v_raised or exists (
         select 1 from public.requisition_events e where e.requisition_id = r.id and e.kind = 'changed' and e.person_id = me)) then
      perform private.tell_hiring(private.people_with_role('founder'), 'access_decided',
        alerts.name_of(me) || ' approved their own: ' || r.role_title,
        case when v_raised then 'They raised it.'
             else 'Raised by ' || alerts.name_of(r.requested_by) || '; they changed what is asked for.' end,
        '/hiring/' || r.id, 'requisition', r.id, r.department_id);
    end if;
  end if;
end $$;
comment on function public.decide_requisition(uuid, timestamptz, boolean, text) is
  'P4-T07 (docs/02 F21): the Founder or the Business Head approves or declines a draft, their own too, and only as they last saw it (p_seen = updated_at). The Founder is told when the Business Head approves their own. A declined one is cancelled with the reason.';

-- What is asked for or still ahead for a candidate is called off. The people on a meeting are told by meetings_after.
create or replace function private.cancel_interviews(p_candidate_id uuid, p_booked boolean) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.interviews set cancelled_at = now()
  where candidate_id = p_candidate_id and meeting_id is null and cancelled_at is null;
  update public.meetings m set status = 'cancelled' from public.interviews i
  where p_booked and i.candidate_id = p_candidate_id and m.id = i.meeting_id and m.status = 'scheduled' and m.starts_at > now();
$$;

create or replace function public.move_requisition(p_id uuid, p_seen public.requisition_status, p_to public.requisition_status,
                                                   p_note text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.requisitions;
  v_note text := private.hiring_text(p_note, 'Reason', 500);
begin
  select * into r from public.requisitions x where x.id = p_id for no key update;
  if not found or not public.can_see_requisition(r.department_id) then
    raise exception using errcode = '22023', message = 'move_requisition: no such requisition';
  end if;
  if r.status = 'draft' then
    if p_to is distinct from 'cancelled' or me is distinct from r.requested_by then
      raise exception using errcode = '42501',
        message = 'move_requisition: a draft is approved or declined by the Founder or the Business Head, or withdrawn by whoever raised it';
    end if;
  elsif not private.runs_hiring(public.my_role()) then
    raise exception using errcode = '42501', message = 'move_requisition: Talent or the Business Head moves an approved requisition';
  end if;
  if r.status is distinct from p_seen then
    raise exception using errcode = '55000', message = 'move_requisition: changed since you opened it';
  end if;
  if not coalesce(p_to = any (case r.status
       when 'draft' then '{cancelled}'
       when 'approved' then '{open,on_hold,cancelled}'
       when 'open' then '{on_hold,filled,cancelled}'
       when 'on_hold' then '{open,cancelled}'
       when 'filled' then '{open}'
       else '{}' end::public.requisition_status[]), false) then
    raise exception using errcode = '22023', message = 'move_requisition: not a next step';
  end if;
  if v_note is null and r.status <> 'draft' and p_to in ('on_hold', 'cancelled') then
    raise exception using errcode = '22023', message = 'move_requisition: say why';
  end if;
  if p_to = 'filled' and (
       not exists (select 1 from public.candidates c where c.requisition_id = r.id and c.stage in ('accepted', 'joined'))
       or exists (select 1 from public.candidates c where c.requisition_id = r.id and c.stage = 'offer')) then
    raise exception using errcode = '55000',
      message = 'move_requisition: filled once someone accepted, and every offer has its answer';
  end if;
  update public.requisitions
  set status = p_to, decision_note = case when p_to in ('on_hold', 'cancelled') then v_note end,
      closed_at = case when p_to in ('filled', 'cancelled') then now() end
  where id = r.id;
  if p_to in ('filled', 'cancelled') then
    perform setup.close_notifications('requisition', r.id);
    -- Nobody comes to an interview for a role that is taken or gone; meetings_after tells the people on it.
    perform private.cancel_interviews(c.id, true) from public.candidates c where c.requisition_id = r.id;
    perform private.tell_hiring(array[r.requested_by], 'access_decided',
      case when p_to = 'filled' then 'Filled: ' else 'Cancelled: hiring ' end || r.role_title, null,
      '/hiring/' || r.id, 'requisition', r.id, r.department_id);
  end if;
end $$;
comment on function public.move_requisition(uuid, public.requisition_status, public.requisition_status, text) is
  'P4-T07: an approved requisition is opened, put on hold, filled or cancelled by Talent or the Business Head; a draft is withdrawn by whoever raised it. p_seen is the status the person was looking at.';

-- =====================================================================================================
-- E. Candidates
-- =====================================================================================================
create or replace function private.guard_candidates() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_status public.requisition_status;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.stage, 'sourced') <> 'sourced' or new.offer_issued_on is not null or new.offer_accepted is not null
       or new.joining_on is not null or new.joined is not null or new.cleared_at is not null then
      raise exception using errcode = '42501', message = 'candidates: a candidate starts as sourced';
    end if;
    -- Locked, so nobody is added to a requisition that is being closed.
    select r.status into v_status from public.requisitions r where r.id = new.requisition_id for share;
    if v_status is null then
      raise exception using errcode = '42501', message = 'candidates: you cannot add to this requisition';
    elsif v_status not in ('approved', 'open') then
      raise exception using errcode = '55000', message = 'candidates: the requisition is not open';
    end if;
    new.stage := 'sourced';
    new.owner_id := coalesce(new.owner_id, case when public.my_role() = 'talent' then public.current_person_id() end);
  else
    if (new.requisition_id, new.stage, new.offer_issued_on, new.offer_accepted, new.joining_on, new.joined, new.cleared_at)
       is distinct from
       (old.requisition_id, old.stage, old.offer_issued_on, old.offer_accepted, old.joining_on, old.joined, old.cleared_at) then
      raise exception using errcode = '42501', message = 'candidates: the stage, offer and joining change through move_candidate only';
    end if;
    if (new.name, new.email, new.source, new.owner_id, new.consent_on)
       is not distinct from (old.name, old.email, old.source, old.owner_id, old.consent_on) then
      return new;
    end if;
    if not private.runs_hiring(public.my_role()) then
      raise exception using errcode = '42501', message = 'candidates: Talent or the Business Head changes the details';
    end if;
    if old.cleared_at is not null then
      raise exception using errcode = '55000', message = 'candidates: these details were cleared';
    end if;
    if old.consent_on is not null and new.consent_on is null then
      raise exception using errcode = '22023', message = 'candidates: the day they agreed is corrected, not emptied';
    end if;
  end if;
  new.name := private.hiring_text(new.name, 'Name', 120);
  if new.name is null then
    raise exception using errcode = '22023', message = 'candidates: a name is required';
  end if;
  new.source := private.hiring_text(new.source, 'Source', 200);
  new.email := nullif(lower(btrim(new.email::text)), '');
  if new.email::text !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' or length(new.email::text) > 254 then
    raise exception using errcode = '22023', message = 'candidates: the email is not valid';
  end if;
  if new.consent_on > work.local_date(now()) then
    raise exception using errcode = '22023', message = 'candidates: the day they agreed is not in the future';
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from public.people p where p.id = new.owner_id and private.runs_hiring(p.role)
                       and p.employment_status <> 'exited') then
    raise exception using errcode = '22023', message = 'candidates: the recruiter is someone in Talent or the Business Head';
  end if;
  -- Only for those who read the emails: to anyone else the refusal would say whose address it is.
  if new.email is not null and (tg_op = 'INSERT' or new.email is distinct from old.email) and public.can_see_candidate_contacts() then
    -- One at a time per requisition, so two people adding the same one cannot miss each other.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('candidates:' || new.requisition_id));
    if exists (select 1 from public.candidates_public c
               where c.requisition_id = new.requisition_id and c.id <> new.id and c.email = new.email) then
      raise exception using errcode = '23505', message = 'candidates: this email is already on this requisition';
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_candidates() is
  'P4-T07: a candidate starts as sourced on an approved or open requisition; Talent and the Business Head change the details; stage, offer and joining go through move_candidate.';
create trigger guard_candidates before insert or update on public.candidates
  for each row execute function private.guard_candidates();

-- Every stage, by whatever path it was written. move_candidate says why in kiganto.stage_note.
create or replace function private.after_candidate_stage() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return null;
  end if;
  insert into public.candidate_stages (candidate_id, from_stage, to_stage, moved_at, moved_by, note)
  values (new.id, case when tg_op = 'UPDATE' then old.stage end, coalesce(new.stage, 'sourced'), clock_timestamp(),
          public.current_person_id(), nullif(current_setting('kiganto.stage_note', true), ''));
  if new.stage in ('shortlisted', 'submitted', 'interview', 'offer', 'accepted', 'joined') then
    update public.requisitions set first_shortlist_on = work.local_date(now())
    where id = new.requisition_id and first_shortlist_on is null;
  end if;
  return null;
end $$;
create trigger candidates_70_stage after insert or update of stage on public.candidates
  for each row execute function private.after_candidate_stage();

-- Where a candidate may go from here, for this caller. One step forward or back; out at any point before
-- joining; back in to where they were. Talent and the Business Head move everyone; the hiring Team Lead up to the
-- interviews; HR records the answer to the offer and the joining. Only HR or the Business Head says someone joined.
-- A step forward, or back in, needs a requisition that is approved or open; the answer to an offer one that is not
-- cancelled; the joining of someone who accepted is recorded whatever became of the requisition.
create or replace function private.next_stages(p_from public.candidate_stage, p_left public.candidate_stage, p_role public.app_role,
                                               p_leads boolean, p_status public.requisition_status) returns public.candidate_stage[]
  language sql immutable security invoker set search_path = public, pg_temp as $$
  select coalesce(array_agg(x.s order by x.n), '{}')
  from unnest(case p_from
                when 'sourced' then '{screened,rejected,withdrawn}'
                when 'screened' then '{shortlisted,sourced,rejected,withdrawn}'
                when 'shortlisted' then '{submitted,screened,rejected,withdrawn}'
                when 'submitted' then '{interview,shortlisted,rejected,withdrawn}'
                when 'interview' then '{offer,submitted,rejected,withdrawn}'
                when 'offer' then '{accepted,interview,rejected,withdrawn}'
                when 'accepted' then '{joined,offer,rejected,withdrawn}'
                when 'joined' then '{accepted}'
                else array[coalesce(p_left, 'sourced')]::text end::public.candidate_stage[]) with ordinality x(s, n)
  where case
    when private.runs_hiring(p_role) and p_role <> 'talent' then true
    when p_role = 'talent' then x.s <> 'joined' and p_from <> 'joined'
    when p_role = 'hr' then (p_from, x.s) in (('offer', 'accepted'), ('offer', 'withdrawn'), ('accepted', 'joined'),
                                              ('accepted', 'offer'), ('accepted', 'withdrawn'), ('joined', 'accepted'))
    else p_leads and p_from not in ('offer', 'accepted', 'joined') and x.s not in ('offer', 'accepted', 'joined') end
  and case
    when x.s in ('rejected', 'withdrawn', 'joined') or x.s < p_from and p_from not in ('rejected', 'withdrawn') then true
    when x.s = 'accepted' then p_status <> 'cancelled'
    else p_status in ('approved', 'open') end;
$$;

create or replace function private.stage_left(p_candidate_id uuid) returns public.candidate_stage
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.from_stage from public.candidate_stages s join public.candidates c on c.id = s.candidate_id
  where s.candidate_id = p_candidate_id and s.to_stage = c.stage order by s.moved_at desc limit 1;
$$;

create or replace function public.candidate_moves(p_id uuid) returns public.candidate_stage[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.next_stages(coalesce(c.stage, 'sourced'), private.stage_left(c.id), public.my_role(),
                             public.can_lead_department(r.department_id), r.status)
  from public.candidates c join public.requisitions r on r.id = c.requisition_id
  where c.id = p_id and c.cleared_at is null and public.can_see_requisition(r.department_id);
$$;
comment on function public.candidate_moves(uuid) is
  'P4-T07: the stages the caller may move this candidate to now; move_candidate uses the same list.';

create or replace function public.move_candidate(p_id uuid, p_seen public.candidate_stage, p_to public.candidate_stage,
                                                 p_note text default null, p_on date default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c_steps constant public.candidate_stage[] := '{sourced,screened,shortlisted,submitted,interview,offer,accepted,joined}';
  v_today date := work.local_date(now());
  v_note text := private.hiring_text(p_note, 'Reason', 500);
  c public.candidates;
  r public.requisitions;
  v_from public.candidate_stage;
  v_back boolean;
begin
  -- The requisition first, then the candidate, in every function here: two moves cannot wait for each other.
  select x.* into r from public.requisitions x
  where x.id = (select y.requisition_id from public.candidates y where y.id = p_id) for no key update;
  if not found or not public.can_see_requisition(r.department_id) then
    raise exception using errcode = '22023', message = 'move_candidate: no such candidate';
  end if;
  select * into c from public.candidates x where x.id = p_id for update;
  v_from := coalesce(c.stage, 'sourced');
  if c.cleared_at is not null then
    raise exception using errcode = '55000', message = 'move_candidate: these details were cleared';
  end if;
  if v_from is distinct from p_seen then
    raise exception using errcode = '55000', message = 'move_candidate: moved since you opened it';
  end if;
  if not coalesce(p_to = any (private.next_stages(v_from, private.stage_left(c.id), public.my_role(),
                                                  public.can_lead_department(r.department_id), r.status)), false) then
    if p_to = any (private.next_stages(v_from, private.stage_left(c.id), public.my_role(),
                                       public.can_lead_department(r.department_id), 'open')) then
      raise exception using errcode = '55000', message = 'move_candidate: the requisition is not open';
    end if;
    raise exception using errcode = '42501', message = 'move_candidate: not a next step for you';
  end if;
  -- Back: to an earlier step. Coming back in after an exit is not one.
  v_back := coalesce(array_position(c_steps, p_to) < array_position(c_steps, v_from), false);
  if c.consent_on is null and p_to in ('submitted', 'interview', 'offer', 'accepted', 'joined') then
    -- TODO(Q-30): the hiring manager is not asked to judge someone who has not agreed that we keep their details.
    raise exception using errcode = '22023', message = 'move_candidate: record first when they agreed that we keep their details';
  end if;
  if v_note is null and (v_back or p_to in ('rejected', 'withdrawn')) then
    raise exception using errcode = '22023', message = 'move_candidate: say why';
  end if;

  if p_to = 'offer' and v_back then
    c.offer_accepted := null;
    c.joining_on := null;
  elsif p_to = 'offer' then
    c.offer_issued_on := coalesce(p_on, c.offer_issued_on, v_today);
    c.offer_accepted := null;
    if c.offer_issued_on > v_today then
      raise exception using errcode = '22023', message = 'move_candidate: the offer day is not in the future';
    end if;
  elsif p_to = 'accepted' then
    c.joining_on := coalesce(p_on, c.joining_on);
    c.offer_accepted := true;
    c.joined := null;
    if c.joining_on is null or c.joining_on < c.offer_issued_on then
      raise exception using errcode = '22023', message = 'move_candidate: give the joining day, on or after the offer';
    end if;
  elsif p_to = 'joined' then
    c.joining_on := coalesce(p_on, c.joining_on);
    c.joined := true;
    if c.joining_on is null or c.joining_on > v_today then
      raise exception using errcode = '22023', message = 'move_candidate: the joining day is today or earlier';
    end if;
  elsif v_from = 'offer' and p_to = 'interview' then
    c.offer_issued_on := null;
  elsif v_from = 'offer' and p_to = 'withdrawn' then
    c.offer_accepted := false;
  elsif v_from = 'accepted' then
    c.joined := false;   -- accepted, then did not come (TAL-06)
  end if;

  perform set_config('kiganto.stage_note', coalesce(v_note, ''), true);
  update public.candidates
  set stage = p_to, stage_at = now(), offer_issued_on = c.offer_issued_on, offer_accepted = c.offer_accepted,
      joining_on = c.joining_on, joined = c.joined
  where id = c.id;
  perform set_config('kiganto.stage_note', '', true);

  if p_to in ('rejected', 'withdrawn') or v_from = 'interview' then
    perform private.cancel_interviews(c.id, p_to <> 'offer');
  end if;
  perform setup.close_notifications('candidate', c.id);
  if p_to = 'submitted' and not v_back then
    perform private.tell_hiring(array[r.requested_by, (select d.lead_person_id from public.departments d where d.id = r.department_id)],
      'decision_needed', 'A candidate is ready for you: ' || r.role_title, 'Accept them for an interview, or say why not.',
      '/hiring/candidates/' || c.id, 'candidate', c.id, r.department_id);
  elsif p_to = 'interview' and not v_back then
    if p_on < v_today then
      raise exception using errcode = '22023', message = 'move_candidate: the interview day is not in the past';
    end if;
    insert into public.interviews (candidate_id, wanted_by) values (c.id, p_on);
    perform private.tell_hiring(array[c.owner_id], 'decision_needed', 'An interview to book: ' || r.role_title,
      case when p_on is not null then 'Hold it by ' || alerts.day_text(p_on) || '.' end,
      '/hiring/candidates/' || c.id, 'candidate', c.id, r.department_id);
  elsif p_to = 'accepted' and not v_back then
    perform private.tell_hiring(private.people_with_role('hr'), 'decision_needed', 'An offer was accepted: ' || r.role_title,
      'Joins on ' || alerts.day_text(c.joining_on) || '. Start the joiner sheet.',
      '/hiring/candidates/' || c.id, 'candidate', c.id, r.department_id);
  elsif p_to in ('rejected', 'withdrawn') then
    perform private.tell_hiring(array[c.owner_id], 'access_decided', 'A candidate is out: ' || r.role_title, null,
      '/hiring/candidates/' || c.id, 'candidate', c.id, r.department_id);
  end if;
end $$;
comment on function public.move_candidate(uuid, public.candidate_stage, public.candidate_stage, text, date) is
  'P4-T07 (docs/02 F21): moves a candidate one step forward or back, out, or back in, as candidate_moves allows, and only from the stage the person saw. p_on: the day to hold the interview by, of the offer, or of joining.';

create or replace function public.candidate_history(p_candidate_id uuid)
  returns table (moved_at timestamptz, from_stage public.candidate_stage, to_stage public.candidate_stage,
                 moved_by_name text, note text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.moved_at, s.from_stage, s.to_stage, alerts.name_of(s.moved_by), s.note
  from public.candidate_stages s
  where s.candidate_id = p_candidate_id and public.can_see_candidate(p_candidate_id)
  order by s.moved_at desc;
$$;
comment on function public.candidate_history(uuid) is 'P4-T07: every stage of a candidate, newest first, with who and why, for those who read the candidate.';

-- Only the fields that differ from what the form was filled with, and only while each still holds that value.
create or replace function public.save_candidate(p_id uuid, p_was jsonb, p_new jsonb) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_now jsonb;
  v_next jsonb;
  k text;
begin
  perform 1 from public.candidates c where c.id = p_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'candidates: Talent or the Business Head changes the details';
  end if;
  select jsonb_build_object('name', c.name, 'email', c.email, 'source', c.source, 'owner_id', c.owner_id, 'consent_on', c.consent_on)
  into v_now from public.candidates_public c where c.id = p_id;
  v_next := v_now;
  foreach k in array '{name,email,source,owner_id,consent_on}'::text[] loop
    if p_new ? k and nullif(p_new ->> k, '') is distinct from nullif(p_was ->> k, '') then
      if v_now ->> k is distinct from nullif(p_was ->> k, '') then
        raise exception using errcode = '55000', message = 'save_candidate: changed since you opened it';
      end if;
      v_next := v_next || jsonb_build_object(k, nullif(p_new ->> k, ''));
    end if;
  end loop;
  if v_next = v_now then
    return;
  end if;
  update public.candidates
  set name = v_next ->> 'name', email = (v_next ->> 'email')::extensions.citext, source = v_next ->> 'source',
      owner_id = (v_next ->> 'owner_id')::uuid, consent_on = (v_next ->> 'consent_on')::date
  where id = p_id;
end $$;
comment on function public.save_candidate(uuid, jsonb, jsonb) is
  'P4-T07: saves the changed details of a candidate as the caller (RLS and guard_candidates decide). 55000 when a changed field no longer holds what the form was filled with.';

-- =====================================================================================================
-- F. Interviews
-- =====================================================================================================
create or replace function private.edits_candidate(p_candidate_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.can_edit_candidates_of(c.requisition_id) from public.candidates c where c.id = p_candidate_id), false);
$$;

create or replace function public.ask_interview(p_candidate_id uuid, p_wanted_by date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c record;
begin
  if not private.edits_candidate(p_candidate_id) then
    raise exception using errcode = '42501', message = 'ask_interview: Talent, the Business Head or the hiring Team Lead asks';
  end if;
  select x.id, x.stage, x.owner_id, r.role_title, r.department_id into c
  from public.candidates x join public.requisitions r on r.id = x.requisition_id where x.id = p_candidate_id for update of x;
  if c.stage is distinct from 'interview' then
    raise exception using errcode = '55000', message = 'ask_interview: the candidate is not at the interview stage';
  end if;
  if p_wanted_by is null or p_wanted_by < work.local_date(now()) then
    raise exception using errcode = '22023', message = 'ask_interview: give a day that is not in the past';
  end if;
  if exists (select 1 from public.interviews i where i.candidate_id = c.id and i.meeting_id is null and i.cancelled_at is null) then
    raise exception using errcode = '55000', message = 'ask_interview: one is already waiting to be booked';
  end if;
  insert into public.interviews (candidate_id, wanted_by) values (c.id, p_wanted_by);
  perform private.tell_hiring(array[c.owner_id], 'decision_needed', 'An interview to book: ' || c.role_title,
    'Hold it by ' || alerts.day_text(p_wanted_by) || '.', '/hiring/candidates/' || c.id, 'candidate', c.id, c.department_id);
end $$;
comment on function public.ask_interview(uuid, date) is 'P4-T07: asks for another interview, held by an agreed day (TAL-04).';

create or replace function public.drop_interview_request(p_interview_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.interviews i set cancelled_at = now()
  where i.id = p_interview_id and i.meeting_id is null and i.cancelled_at is null and private.edits_candidate(i.candidate_id);
  if not found then
    raise exception using errcode = '55000', message = 'drop_interview_request: it was booked or dropped, or is not yours to drop';
  end if;
end $$;
comment on function public.drop_interview_request(uuid) is 'P4-T07: an interview that waits to be booked is no longer needed.';

-- What a form was filled from: the time, the place and the interviewers; 'waiting' before it is booked.
create or replace function private.interview_version(p_interview_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when i.meeting_id is null then 'waiting'
              else md5(jsonb_build_array(m.starts_at, m.ends_at, m.location, m.status, array(
                select f.person_id from public.interview_feedback f
                join public.meeting_participants mp on mp.meeting_id = m.id and mp.person_id = f.person_id and mp.removed_at is null
                where f.interview_id = i.id and f.removed_at is null order by 1))::text) end
  from public.interviews i left join public.meetings m on m.id = i.meeting_id where i.id = p_interview_id;
$$;

-- The place, and why it is booked over a clash, are read by the managers of everyone on the meeting: no salary, no
-- identity number, and none of the words of the candidate's name. Whoever writes them sees the candidate already.
create or replace function private.interview_words(p_candidate_id uuid, p_text text, p_what text, p_max int) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v text := private.hiring_text(p_text, p_what, p_max);
begin
  if exists (select 1 from public.candidates c, regexp_split_to_table(lower(c.name), '[^[:alnum:]]+') n
             where c.id = p_candidate_id and length(n) > 2
               and n in (select w from regexp_split_to_table(lower(v), '[^[:alnum:]]+') w)) then
    raise exception using errcode = '22023', message = p_what || ': do not name the candidate here; people who may not see them read it';
  end if;
  return v;
end $$;

-- The two halves of book_interview that need more than the caller's rights. Each checks the caller itself.
-- away: interviewers on approved leave, said as "busy" like any other clash and never as leave (docs/04 §6).
create or replace function private.check_interview(p_candidate_id uuid, p_interview_id uuid, p_version text, p_people uuid[],
                                                   p_from timestamptz, p_to timestamptz)
  returns table (meeting_id uuid, title text, away jsonb)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.requisitions;
  v_stage public.candidate_stage;
  i public.interviews;
begin
  if not private.edits_candidate(p_candidate_id) then
    raise exception using errcode = '42501', message = 'book_interview: Talent, the Business Head or the hiring Team Lead books';
  end if;
  select x.* into r from public.requisitions x
  where x.id = (select y.requisition_id from public.candidates y where y.id = p_candidate_id) for no key update;
  select x.stage into v_stage from public.candidates x where x.id = p_candidate_id for update;
  if v_stage is distinct from 'interview' or r.status not in ('approved', 'open') then
    raise exception using errcode = '55000', message = 'book_interview: the candidate is not at the interview stage of an open requisition';
  end if;
  if p_interview_id is not null then
    select * into i from public.interviews x
    where x.id = p_interview_id and x.candidate_id = p_candidate_id and x.cancelled_at is null for update;
    if not found then
      raise exception using errcode = '55000', message = 'book_interview: this request is gone';
    end if;
    if private.interview_version(i.id) is distinct from p_version then
      raise exception using errcode = '55000', message = 'book_interview: changed since you opened it';
    end if;
  end if;
  if coalesce(cardinality(p_people), 0) not between 1 and 10 then
    raise exception using errcode = '22023', message = 'book_interview: 1 to 10 interviewers';
  end if;
  -- docs/04 names who sees a candidate, and an interviewer does. TODO(user question, 2026-12-26): may an
  -- employee interview, and then see the name?
  if exists (select 1 from unnest(p_people) p where p is null or not private.reads_hiring(p, r.department_id)) then
    raise exception using errcode = '22023', message = 'book_interview: an interviewer is someone who may see this candidate';
  end if;
  return query select i.meeting_id, 'Interview: ' || r.role_title, coalesce((
    select jsonb_agg(jsonb_build_object('person_id', x.person_id, 'busy_from', x.a, 'busy_to', x.b, 'meeting_id', null, 'title', null)
                     order by x.a, x.person_id)
    from (select l.person_id, greatest(p_from, l.from_date::timestamp at time zone work.time_zone()) as a,
                 least(p_to, (l.to_date + 1)::timestamp at time zone work.time_zone()) as b
          from public.leave_requests l where l.person_id = any (p_people) and l.status = 'approved') x
    where x.a < x.b), '[]');
end $$;

create or replace function private.link_interview(p_candidate_id uuid, p_interview_id uuid, p_meeting_id uuid, p_people uuid[])
  returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := p_interview_id;
begin
  if not private.edits_candidate(p_candidate_id)
     or not exists (select 1 from public.meetings m where m.id = p_meeting_id and m.kind = 'interview' and m.status = 'scheduled'
                      and m.organizer_id = public.current_person_id()
                      and not exists (select 1 from public.meeting_participants mp
                                      where mp.meeting_id = m.id and mp.external_email is not null)) then
    raise exception using errcode = '42501', message = 'book_interview: not your meeting';
  end if;
  if v_id is null then
    insert into public.interviews (candidate_id, meeting_id) values (p_candidate_id, p_meeting_id) returning id into v_id;
  else
    update public.interviews set meeting_id = p_meeting_id
    where id = v_id and candidate_id = p_candidate_id and coalesce(meeting_id, p_meeting_id) = p_meeting_id;
    if not found then
      raise exception using errcode = '42501', message = 'book_interview: not your meeting';
    end if;
  end if;
  -- Checked again on the stored meeting, so that a new one cannot name the candidate either.
  perform private.interview_words(p_candidate_id, m.location, 'Place', 300),
          private.interview_words(p_candidate_id, m.conflict_reason, 'Reason', 500)
  from public.meetings m where m.id = p_meeting_id;
  -- Named and not named: whoever books stays on the meeting, so the list itself says who interviews.
  insert into public.interview_feedback (interview_id, person_id)
  select distinct v_id, p from unnest(p_people) p
  on conflict (interview_id, person_id) do update set removed_at = null;
  update public.interview_feedback f set removed_at = now()
  where f.interview_id = v_id and f.person_id <> all (p_people) and f.sent_at is null and f.removed_at is null;
  return v_id;
end $$;

-- p_details {starts_at, ends_at, location}; p_people the interviewers (whoever books is on the meeting too, and
-- interviews only when named). p_version is what the form of an existing interview was filled from (hiring_interviews).
-- As save_meeting: a clash without a reason saves nothing and comes back.
create or replace function public.book_interview(p_candidate_id uuid, p_interview_id uuid, p_version text, p_details jsonb,
                                                 p_people uuid[], p_conflict_reason text default null, p_seen jsonb default '[]')
  returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v record;
  v_result jsonb;
  v_from timestamptz := (p_details ->> 'starts_at')::timestamptz;
  v_to timestamptz := (p_details ->> 'ends_at')::timestamptz;
begin
  select * into v from private.check_interview(p_candidate_id, p_interview_id, p_version, p_people, v_from, v_to);
  if v.away <> '[]' and (nullif(btrim(p_conflict_reason), '') is null or not coalesce(p_seen, '[]') @> v.away) then
    return jsonb_build_object('saved', false, 'conflicts', v.away || coalesce((
      select jsonb_agg(to_jsonb(c)) from public.meeting_conflicts(
        v_from, v_to, p_people || public.current_person_id(), v.meeting_id) c), '[]'));
  end if;
  v_result := public.save_meeting(v.meeting_id,
    jsonb_build_object('kind', 'interview', 'title', v.title, 'starts_at', p_details -> 'starts_at', 'ends_at', p_details -> 'ends_at',
                       'location', private.hiring_text(p_details ->> 'location', 'Place', 300)),
    (select jsonb_agg(jsonb_build_object('person_id', p, 'required', true)) from unnest(p_people) p),
    '{}', private.hiring_text(p_conflict_reason, 'Reason', 500), p_seen);
  if (v_result ->> 'saved')::boolean then
    v_result := v_result || jsonb_build_object('interview_id',
      private.link_interview(p_candidate_id, p_interview_id, (v_result ->> 'id')::uuid, p_people));
  end if;
  return v_result;
end $$;
comment on function public.book_interview(uuid, uuid, text, jsonb, uuid[], text, jsonb) is
  'P4-T07 (docs/02 F16, F21): books or changes an interview as a meeting of the caller, named for the role and never for the candidate. Interviewers are people who may see the candidate (docs/04 §3).';

-- Whoever may book for this candidate calls an interview off, also when the person who booked it has moved or left.
-- It then waits to be booked again, by anyone who may, for the same agreed day.
create or replace function public.cancel_interview(p_interview_id uuid, p_version text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  i public.interviews;
begin
  select * into i from public.interviews x where x.id = p_interview_id for update;
  if not found or not private.edits_candidate(i.candidate_id) then
    raise exception using errcode = '42501', message = 'cancel_interview: Talent, the Business Head or the hiring Team Lead cancels';
  end if;
  if private.interview_version(i.id) is distinct from p_version then
    raise exception using errcode = '55000', message = 'cancel_interview: changed since you opened it';
  end if;
  -- meetings_after tells the people on it, whoever booked it included.
  update public.meetings m set status = 'cancelled' where m.id = i.meeting_id and m.status = 'scheduled' and m.starts_at > now();
  if not found then
    raise exception using errcode = '55000', message = 'cancel_interview: it has started or is not booked';
  end if;
  if exists (select 1 from public.candidates c where c.id = i.candidate_id and c.stage = 'interview')
     and not exists (select 1 from public.interviews x where x.candidate_id = i.candidate_id and x.meeting_id is null and x.cancelled_at is null) then
    insert into public.interviews (candidate_id, wanted_by) values (i.candidate_id, i.wanted_by);
  end if;
end $$;
comment on function public.cancel_interview(uuid, text) is
  'P4-T07: Talent, the Business Head or the hiring Team Lead calls off a booked interview, whoever booked it. It waits to be booked again.';

-- The meeting of an interview keeps its name and carries no text about the candidate: the managers of everyone on
-- it read the meeting, and they may not see the candidate. Their email is not added as a guest: the hiring Team Lead,
-- who is on the meeting, may not read it (docs/04 §6).
create or replace function private.guard_interview_meetings() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_candidate uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  select i.candidate_id into v_candidate from public.interviews i where i.meeting_id = new.id;
  if not found then
    return new;
  end if;
  if (new.title, new.kind, new.agenda, new.outcome, new.brand_id, new.opportunity_id, new.project_id)
         is distinct from (old.title, old.kind, old.agenda, old.outcome, old.brand_id, old.opportunity_id, old.project_id) then
    raise exception using errcode = '42501',
      message = 'meetings: an interview keeps its name and has no agenda or outcome; feedback goes on the candidate';
  end if;
  -- Changed in the calendar: the same rules as when it was booked here.
  if new.location is distinct from old.location then
    new.location := private.interview_words(v_candidate, new.location, 'Place', 300);
  end if;
  if new.conflict_reason is distinct from old.conflict_reason then
    new.conflict_reason := private.interview_words(v_candidate, new.conflict_reason, 'Reason', 500);
  end if;
  return new;
end $$;
create trigger guard_interview_meetings before update on public.meetings
  for each row execute function private.guard_interview_meetings();

create or replace function private.guard_interview_guests() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and new.external_email is not null and new.removed_at is null
     and exists (select 1 from public.interviews i where i.meeting_id = new.meeting_id) then
    raise exception using errcode = '42501', message = 'meeting_participants: an interview has no guests; tell the candidate yourself';
  end if;
  return new;
end $$;
create trigger guard_interview_guests before insert or update on public.meeting_participants
  for each row execute function private.guard_interview_guests();

create or replace function public.hiring_interviewers(p_candidate_id uuid) returns table (id uuid, name text, role public.app_role)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_department uuid;
begin
  if not private.edits_candidate(p_candidate_id) then
    return;
  end if;
  select r.department_id into v_department from public.candidates c join public.requisitions r on r.id = c.requisition_id
  where c.id = p_candidate_id;
  return query
  select p.id, coalesce(p.display_name, p.full_name), p.role
  from (select * from public.people x where x.role in ('founder', 'business_head', 'hr', 'talent', 'team_lead')
        order by x.full_name offset 0) p
  where private.reads_hiring(p.id, v_department);
end $$;
comment on function public.hiring_interviewers(uuid) is
  'P4-T07: who may interview this candidate: the people docs/04 §3 lets see them. For those who book.';

-- =====================================================================================================
-- G. Feedback
-- =====================================================================================================
-- Is that person an interviewer whose feedback is still owed? Not once taken off the meeting, nor when it is cancelled.
create or replace function private.owes_feedback(p_interview_id uuid, p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.interview_feedback f
    join public.interviews i on i.id = f.interview_id
    join public.meetings m on m.id = i.meeting_id and m.status <> 'cancelled'
    join public.meeting_participants mp on mp.meeting_id = m.id and mp.person_id = f.person_id and mp.removed_at is null
    where f.interview_id = p_interview_id and f.person_id = p_person_id and f.sent_at is null and f.removed_at is null);
$$;

create or replace function public.send_interview_feedback(p_interview_id uuid, p_recommendation text, p_notes text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_notes text := private.hiring_text(p_notes, 'Feedback', 2000);
  i record;
begin
  -- One at a time per interview: of two who send at the same moment, the second sees the first and says that all is in.
  perform 1 from public.interviews x where x.id = p_interview_id for update;
  select x.candidate_id, m.starts_at, m.organizer_id, c.cleared_at, c.owner_id, r.role_title, r.department_id into i
  from public.interviews x join public.meetings m on m.id = x.meeting_id join public.candidates c on c.id = x.candidate_id
  join public.requisitions r on r.id = c.requisition_id
  where x.id = p_interview_id and public.can_see_requisition(r.department_id);
  if not found or not private.owes_feedback(p_interview_id, me) then
    raise exception using errcode = '42501', message = 'send_interview_feedback: you are not an interviewer here, or already sent it';
  end if;
  if i.starts_at > now() or i.cleared_at is not null then
    raise exception using errcode = '55000', message = 'send_interview_feedback: feedback is given once the interview has started';
  end if;
  if p_recommendation is null or p_recommendation not in ('strong_yes', 'yes', 'no', 'strong_no') or v_notes is null then
    raise exception using errcode = '22023', message = 'send_interview_feedback: choose a recommendation and say what you saw';
  end if;
  update public.interview_feedback set recommendation = p_recommendation, notes = v_notes, sent_at = now()
  where interview_id = p_interview_id and person_id = me and sent_at is null;
  if not found then
    raise exception using errcode = '55000', message = 'send_interview_feedback: already sent';
  end if;
  if not exists (select 1 from public.interview_feedback f
                 where f.interview_id = p_interview_id and private.owes_feedback(p_interview_id, f.person_id)) then
    perform private.tell_hiring(array[i.organizer_id, i.owner_id], 'access_decided', 'All interview feedback is in: ' || i.role_title,
      null, '/hiring/candidates/' || i.candidate_id, 'candidate', i.candidate_id, i.department_id);
  end if;
end $$;
comment on function public.send_interview_feedback(uuid, text, text) is
  'P4-T07: an interviewer''s own feedback, once the interview has started. It does not change afterwards.';

-- The interviews of one candidate, or of the last 90 days and ahead. Who reads whose feedback: everyone who reads the
-- candidate, except an interviewer who has not sent their own yet, so that nobody writes what they just read.
-- TODO(user question, 2026-12-26): docs/04 did not say.
create or replace function public.hiring_interviews(p_candidate_id uuid default null)
  returns table (interview_id uuid, candidate_id uuid, candidate_name text, requisition_id uuid, role_title text, wanted_by date,
                 asked_at timestamptz, meeting_id uuid, starts_at timestamptz, ends_at timestamptz, location text, status text,
                 organizer_id uuid, organizer_name text, can_open boolean, version text, panel jsonb)
  language sql stable security definer set search_path = public, pg_temp as $$
  with seen as materialized (
    select r.id, r.role_title from public.requisitions r where public.can_see_requisition(r.department_id)
  )
  select i.id, c.id, c.name, r.id, r.role_title, i.wanted_by, i.created_at, m.id, m.starts_at, m.ends_at, m.location,
         case when i.cancelled_at is not null or m.status = 'cancelled' then 'cancelled'
              when m.id is null then 'waiting' else m.status end,
         m.organizer_id, alerts.name_of(m.organizer_id), coalesce(public.can_see_meeting(m.id), false),
         private.interview_version(i.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('person_id', f.person_id, 'name', alerts.name_of(f.person_id), 'sent_at', f.sent_at,
                    'recommendation', case when o.open then f.recommendation end,
                    'notes', case when o.open and p_candidate_id is not null then f.notes end)
                    order by alerts.name_of(f.person_id), f.person_id)
           from public.interview_feedback f
           cross join lateral (select f.sent_at is not null
                                 and (f.person_id = me.id or not private.owes_feedback(i.id, me.id)) as open) o
           where f.interview_id = i.id and f.removed_at is null
             and (f.sent_at is not null or exists (select 1 from public.meeting_participants mp
                                                   where mp.meeting_id = m.id and mp.person_id = f.person_id and mp.removed_at is null))), '[]')
  from private.me() me
  join public.interviews i on p_candidate_id is null or i.candidate_id = p_candidate_id
  join public.candidates c on c.id = i.candidate_id
  join seen r on r.id = c.requisition_id
  left join public.meetings m on m.id = i.meeting_id
  where p_candidate_id is not null or coalesce(m.starts_at, i.created_at) > now() - interval '90 days'
  order by m.starts_at desc nulls first, i.created_at desc
  limit 500;
$$;
comment on function public.hiring_interviews(uuid) is
  'P4-T07: interviews for those who read the candidate, with who sent feedback. An interviewer sees the others'' only after sending their own.';

-- =====================================================================================================
-- H. What pre-fills a requisition (docs/02 F21 step 1, docs/03 capacity_overload)
-- =====================================================================================================
-- Per department, how many people are overloaded, never who: Talent and HR read the requisition it becomes. As the
-- caller: only alerts they already see, only departments they may hire for.
create or replace function public.capacity_gaps()
  returns table (department_id uuid, department_name text, people int, since timestamptz, detail text, role_title text, waiting int)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select d.id, d.name, count(*)::int, min(a.first_seen_at), min(a.detail), mode() within group (order by p.designation),
         (select count(*)::int from public.requisitions r where r.department_id = d.id and r.status in ('draft', 'approved', 'open'))
  from public.alerts a
  join public.departments d on d.id = a.department_id
  left join public.people p on p.id = a.record_id
  where a.rule_code = 'capacity_overload' and a.state in ('open', 'acknowledged', 'snoozed')
    and public.can_edit_requisition(d.id)
  group by d.id, d.name
  order by d.name;
$$;
comment on function public.capacity_gaps() is
  'P4-T07: departments with an open capacity_overload alert the caller sees and may hire for: how many people, since when, their usual role, and how many requisitions are already running. Never who.';

-- =====================================================================================================
-- J. Retention (TODO(Q-30): 12 months after closing, the default)
-- =====================================================================================================
-- Closing is the day the candidate was rejected or withdrew, or the day the requisition closed. Whoever accepted or
-- joined is kept, and so is an offer without its answer while the requisition is not cancelled: their joining can still
-- be recorded, and nobody may lose a colleague's details because a button was not pressed. The rows stay for the KPIs;
-- who it was does not. Also the owner's procedure for a deletion request (docs/07 §8, docs/runbook.md in P5-T03). A
-- cleared candidate is never moved again.
create or replace function private.clear_candidate(p_id uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.candidate_stages set note = null where candidate_id = p_id and note is not null;
  update public.interview_feedback f set notes = null from public.interviews i
  where i.candidate_id = p_id and f.interview_id = i.id and f.notes is not null;
  update public.meetings m set location = null, conflict_reason = null from public.interviews i
  where i.candidate_id = p_id and m.id = i.meeting_id and (m.location is not null or m.conflict_reason is not null);
  update public.candidates set name = 'Details cleared', email = null, source = null, cleared_at = now()
  where id = p_id and cleared_at is null;
$$;
comment on function private.clear_candidate(uuid) is
  'P4-T07 (Q-30, docs/07 §8): clears one candidate''s name, email, source, reasons, interview notes and places for good; the stages and dates stay. Owner only.';

create or replace function private.clear_old_candidates(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  n int := 0;
begin
  for v_id in
    select c.id from public.candidates c join public.requisitions r on r.id = c.requisition_id
    where c.cleared_at is null
      and case when c.stage in ('rejected', 'withdrawn') then c.stage_at
               when c.stage in ('accepted', 'joined') or (c.stage = 'offer' and r.status <> 'cancelled') then null
               else r.closed_at end <= p_now - interval '12 months'
    for update of c
  loop
    perform private.clear_candidate(v_id);
    n := n + 1;
  end loop;
  return n;
end $$;
comment on function private.clear_old_candidates(timestamptz) is
  'P4-T07: TODO(Q-30) clears candidates who were not hired 12 months after closing. Nightly on staging and production.';

create or replace function private.schedule_hiring_jobs(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'hiring jobs not scheduled: app.environment is % (only staging or production run them)', v_env;
      return;
    end if;
    raise exception 'hiring jobs run only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- 21:15 UTC = 02:45 IST.
  perform cron.schedule('kiganto-hiring-retention', '15 21 * * *', $j$select private.clear_old_candidates()$j$);
end $$;
comment on function private.schedule_hiring_jobs(boolean) is
  'P4-T07: schedules the nightly candidate retention (idempotent; staging and production only). postgres only.';

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.reads_hiring(uuid, uuid), private.hiring_text(text, text, int),
  private.tell_hiring(uuid[], text, text, text, text, text, uuid, uuid), private.people_with_role(public.app_role, uuid),
  private.runs_hiring(public.app_role), private.log_requisition(), private.interview_words(uuid, text, text, int),
  private.guard_requisitions(), private.after_requisition(), private.cancel_interviews(uuid, boolean),
  private.guard_candidates(), private.after_candidate_stage(),
  private.next_stages(public.candidate_stage, public.candidate_stage, public.app_role, boolean, public.requisition_status),
  private.stage_left(uuid), private.edits_candidate(uuid), private.interview_version(uuid),
  private.check_interview(uuid, uuid, text, uuid[], timestamptz, timestamptz),
  private.link_interview(uuid, uuid, uuid, uuid[]), private.guard_interview_meetings(), private.guard_interview_guests(), private.owes_feedback(uuid, uuid),
  private.clear_candidate(uuid), private.clear_old_candidates(timestamptz), private.schedule_hiring_jobs(boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.can_see_candidate(uuid), public.can_see_interview(uuid),
  public.decide_requisition(uuid, timestamptz, boolean, text),
  public.move_requisition(uuid, public.requisition_status, public.requisition_status, text), public.candidate_moves(uuid),
  public.move_candidate(uuid, public.candidate_stage, public.candidate_stage, text, date), public.candidate_history(uuid),
  public.save_candidate(uuid, jsonb, jsonb), public.ask_interview(uuid, date), public.drop_interview_request(uuid), public.cancel_interview(uuid, text),
  public.book_interview(uuid, uuid, text, jsonb, uuid[], text, jsonb), public.hiring_interviewers(uuid),
  public.send_interview_feedback(uuid, text, text), public.hiring_interviews(uuid), public.capacity_gaps()
  from public, anon;
-- The invoker guards and book_interview call these four as the signed-in person.
grant execute on function private.hiring_text(text, text, int), private.runs_hiring(public.app_role),
  private.check_interview(uuid, uuid, text, uuid[], timestamptz, timestamptz),
  private.link_interview(uuid, uuid, uuid, uuid[]) to authenticated;
grant execute on function public.can_see_candidate(uuid), public.can_see_interview(uuid),
  public.decide_requisition(uuid, timestamptz, boolean, text),
  public.move_requisition(uuid, public.requisition_status, public.requisition_status, text), public.candidate_moves(uuid),
  public.move_candidate(uuid, public.candidate_stage, public.candidate_stage, text, date), public.candidate_history(uuid),
  public.save_candidate(uuid, jsonb, jsonb), public.ask_interview(uuid, date), public.drop_interview_request(uuid), public.cancel_interview(uuid, text),
  public.book_interview(uuid, uuid, text, jsonb, uuid[], text, jsonb), public.hiring_interviewers(uuid),
  public.send_interview_feedback(uuid, text, text), public.hiring_interviews(uuid), public.capacity_gaps()
  to authenticated;

select private.schedule_hiring_jobs(true);
