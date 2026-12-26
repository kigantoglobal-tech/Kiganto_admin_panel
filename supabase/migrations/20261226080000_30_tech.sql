-- P4-T08 (1 of 2): AI and Tech delivery (docs/02 F26; docs/04 §3 "Tasks and projects"; the spec's rls note
-- "same as the project"). No policy is changed and nothing is widened: who reads and who writes a row is
-- still 03_rls_tech, 03_rls_work and 02d. The triggers here decide who fills which column (the spec's
-- "filled by") and which step comes next.
--
--   Section A  Columns (spec first, G-03): the approval of a project's proposal; checks on the tech tables.
--   Section B  Helpers: tech units, the lead side, text without secrets, fix times.
--   Section C  Projects of AI Studio and Tech: code, steps, internal approval, docs_complete.
--   Section D  Milestones of those projects: steps and acceptance.
--   Section E  Defects, releases, incidents, evaluations.
--   Section F  What the pages ask: rights, people, fix times.
--
-- The lead side of a project (private.leads_tech_project): the Business Head, and the Operations Head, the
-- Digital Marketing Head or a Team Lead over its department or unit. The project's owner, its members and
-- the brand's Account Manager also write (can_work_on_project), but not the columns the spec gives the Team
-- Lead. TODO(P2-T11): the Founder is added there, in this one function.
--
-- Triggers are security invoker and bind signed-in callers only (current_user = authenticated), as P1-T04b's
-- guards: seeds, jobs and the definer function decide_project_proposal run as the owner. When the caller may
-- not write the row at all, the trigger steps aside and the policy gives its usual 42501. Messages are fixed
-- text; web/src/app/(app)/tech/_lib/errors.ts turns them into plain words.

-- =====================================================================================================
-- A. Columns and checks
-- =====================================================================================================
alter table public.projects
  add column approval_owner_ids uuid[],
  add column approval_asker_ids uuid[],
  add column approved_by uuid references public.people(id),
  add column approved_at timestamptz,
  add column proposal_version int default 1 not null,
  add column needs_approval boolean;
create index on public.projects (approved_by);
alter table public.milestones add column accept_barred_ids uuid[];
comment on column public.milestones.accept_barred_ids is 'Who handed it in, or owned the project then or since; they do not accept it (AI and Tech) [filled by: sys]';
comment on column public.projects.waiting_since is 'Entered awaiting_approval; empty once approved or returned [filled by: sys]';
comment on column public.projects.approval_owner_ids is 'Everyone who has owned it since its approval was first asked for; they do not approve it (AI and Tech) [filled by: sys]';
comment on column public.projects.approval_asker_ids is 'Who asked for the running approval, or changed the owner or the approver while it waits; they do not approve it (AI and Tech) [filled by: sys]';
comment on column public.projects.proposal_version is 'Goes up when the name, kind, brand, value or scope changes: an approval is for the version the approver saw [filled by: sys]';
comment on column public.projects.needs_approval is 'True from proposal drafting until its first approval, then false; empty when it never had a proposal (AI and Tech) [filled by: sys]';
comment on column public.projects.approved_by is 'Who approved the proposal (AI and Tech) [filled by: sys]';
comment on column public.projects.approved_at is 'Approved; empties when the proposal changes or goes back to drafting (AI and Tech) [filled by: sys]';
grant select (approval_owner_ids, approval_asker_ids, approved_by, approved_at, proposal_version, needs_approval)
  on public.projects to authenticated;

-- P1-T14's view with the new columns at the end.
create or replace view public.projects_public with (security_invoker = true) as
select p.id, p.code, p.brand_id, p.unit_id, p.department_id, p.name, p.kind, p.owner_id, p.status, p.health,
       p.health_reason, p.start_on, p.target_end_on, p.next_milestone_id, h.value, p.approver_id,
       p.waiting_since, p.docs_complete, p.description, p.created_at, p.created_by, p.updated_at, p.updated_by,
       p.approval_owner_ids, p.approval_asker_ids, p.approved_by, p.approved_at, p.proposal_version, p.needs_approval
from public.projects p
left join lateral private.projects_hidden(p.id) h on true;

comment on column public.defects.due_on is 'reported_on + SLA by severity (settings.defect_sla_hours, working hours) [filled by: sys]';
comment on column public.releases.caused_incident is 'Caused a production incident: true while an incident names this release [filled by: sys]';

alter table public.defects
  add constraint defects_status_known check (status in ('open', 'fixed', 'closed')),
  add constraint defects_resolved_after_reported check (resolved_on is null or resolved_on >= reported_on);
alter table public.incidents
  add constraint incidents_restored_after_started check (restored_at is null or restored_at >= started_at);
alter table public.evaluations
  add constraint evaluations_numbers check (
    value not in ('NaN', 'Infinity', '-Infinity')
    and (target is null or target not in ('NaN', 'Infinity', '-Infinity')));

-- =====================================================================================================
-- B. Helpers
-- =====================================================================================================
create or replace function private.is_tech_unit(p_unit_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.business_units u where u.id = p_unit_id and u.code in ('ai_studio', 'tech'));
$$;
comment on function private.is_tech_unit(uuid) is 'P4-T08: Kiganto AI Studio or Kiganto Tech, whose projects run the steps of docs/02 F26.';

create or replace function private.leads_tech_project(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'business_head'
        or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
            and (p.department_id = any (private.work_department_ids())
                 or (p.department_id is null and p.unit_id = any (private.work_unit_ids()))))
    from public.projects p, private.me() me
    where p.id = p_project_id), false);
$$;
comment on function private.leads_tech_project(uuid) is
  'P4-T08: the lead side of a project (can_edit_project without the Account Manager): fills the columns the spec gives the Team Lead.';

-- G-06, G-07: does this text hold a password, a key, a token, a code or a login? A list of shapes, on purpose not
-- a parser: it catches what people paste, not someone who hides it. The word alone is fine ("Password field is not
-- masked"), and so are "OTP: 6-digit code is not sent" and "API key is SHA-256 hashed now".
create or replace function private.looks_like_secret(p_text text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce((
    -- Keys and tokens with a known start; capitals count.
    select bool_or(p_text ~ r) from unnest(array[
      '-----BEGIN [A-Z ]*PRIVATE KEY',
      '(^|[^A-Za-z0-9])(sk|rk|pk)[-_][A-Za-z0-9_-]{16,}',
      '(^|[^A-Za-z0-9])(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|EAA[A-Za-z0-9]{12,}|SG[.][A-Za-z0-9_-]{10,})',
      '(gh[pousr]_|github_pat_|glpat-|xox[abprs]-|sb_secret_|whsec_)[A-Za-z0-9_/+=-]{8,}',
      'eyJ[A-Za-z0-9_-]{10,}[.][A-Za-z0-9_-]{10,}'
    ]) r), false)
  or coalesce((
    -- A word and its value; capitals do not count. (?![0-9]+-[a-z]) leaves out "6-digit".
    select bool_or(p_text ~* r) from unnest(array[
      -- an address with a login, or a key among its parameters
      '://[^/[:space:]:@]+:[^/[:space:]@]+@',
      '[?&](key|api_?key|token|access_token|secret|password|signature)=[^&[:space:]]{8,}',
      'bearer[[:space:]]+(?=[^[:space:]]*[0-9])[a-z0-9._~+/=-]{8,}',
      -- password (admin): Admin@123, pw=..., PASSWORD => ..., login: admin / Admin@123
      '(^|[^a-z])(password|passcode|passwd|pass|pwd|pw|login)[[:space:]]*([(][^)]{0,40}[)])?[[:space:]]*(:|=>|=)[[:space:]]*([^[:space:]/]+[[:space:]]*/[[:space:]]*)?(?![0-9]+-[a-z])(?=[^[:space:]]*[0-9@#$%^&*!])(?=[^[:space:]]*[a-z@#$%^&*!])[^[:space:]]{6,}',
      '(^|[^a-z])(secret|api[ _-]?key|token)[[:space:]]*([(][^)]{0,40}[)])?[[:space:]]*(:|=>|=)[[:space:]]*(?![0-9]+-[a-z])(?=[^[:space:]]*([@#$%^&*!]|[0-9][^[:space:]]*[0-9][^[:space:]]*[0-9]))[^[:space:]]{6,}',
      -- password - Kiganto@123, password is Kiganto@123: weaker words, so the value has a sign in it
      '(^|[^a-z])(password|passcode|passwd|pass|pwd|pw|secret|api[ _-]?key|token)[[:space:]]+(-|is)[[:space:]]+(?=[^[:space:]]*[@#$%^&*!])[^[:space:]]{6,}',
      '(^|[^a-z])(otp|passcode|pin)([[:space:]]+(is|code))?[^0-9a-z]{1,3}[0-9]{4,8}($|[^0-9a-z-])',
      'aa?dh?aa?r[^0-9]{0,20}[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}($|[^0-9])'
    ]) r), false);
$$;
comment on function private.looks_like_secret(text) is
  'P4-T08 (G-06, G-07): the text holds a private key, an access key or token, an address with a login or key in it, a password, code or Aadhaar number with its value. A list of shapes, not a proof.';

-- Free text of the tech pages: trimmed, required or not, of a given length, with no secret, card, account or
-- PAN number in it.
create or replace function private.tech_text(p_column text, p_text text, p_max int, p_required boolean default false)
  returns text
  language plpgsql immutable security definer set search_path = public, pg_temp as $$
declare
  v text := private.clean_reason(p_text);
begin
  if v is null and p_required then
    raise exception using errcode = '22023', message = format('%s: write something here', p_column);
  end if;
  if char_length(v) > p_max then
    raise exception using errcode = '22023', message = format('%s: at most %s characters', p_column, p_max);
  end if;
  if private.looks_like_secret(v) or private.has_account_number(v) then
    raise exception using errcode = '22023',
      message = format('%s: looks like a password, key, login or account number; leave it out (G-06, G-07)', p_column);
  end if;
  return v;
end $$;

-- TODO(P4-T08, no answer in QUESTIONS.md; Q-13 is about client issues): how long a defect may take, in working
-- hours of 9 a day: critical 1 day, high 2, medium 5, low 10. settings.defect_sla_hours holds them; the same
-- numbers here only stand in for a missing or malformed setting, so a defect never goes without a due day.
create or replace function private.defect_sla_hours(p_severity public.severity) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select case when jsonb_typeof(s.value -> p_severity::text) = 'number'
                 then (select h.n from (select (s.value ->> p_severity::text)::numeric as n) h where h.n between 0.5 and 5000) end
     from public.settings s where s.key = 'defect_sla_hours'),
    case p_severity when 'critical' then 9 when 'high' then 18 when 'medium' then 45 else 90 end);
$$;

-- The day a defect is due (G-09: work.* helpers, company calendar). The clock starts when it was written down
-- if that was the day it was reported, else at the opening of the day it was reported.
create or replace function private.defect_due_on(p_reported_on date, p_created_at timestamptz, p_severity public.severity)
  returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.local_date(work.add_working_hours(
    case when work.local_date(p_created_at) = p_reported_on then p_created_at
         else p_reported_on::timestamp at time zone work.time_zone() end,
    private.defect_sla_hours(p_severity)));
$$;
comment on function private.defect_due_on(date, timestamptz, public.severity) is
  'P4-T08 (docs/02 F26, KPI TEC-02): the day by which a defect is to be fixed: reported_on plus the severity''s working hours.';

-- Who may approve a proposal or accept a milestone of their own (user decision): the Business Head.
-- TODO(P2-T11): and the Founder, here only.
create or replace function private.approves_own(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.people p where p.id = p_person_id and p.role = 'business_head');
$$;

-- A list of people with these added: no one twice, no empty entries, null while there is nobody.
create or replace function private.with_people(p_ids uuid[], variadic p_more uuid[]) returns uuid[]
  language sql immutable set search_path = public, pg_temp as $$
  select array_agg(distinct x order by x) from unnest(p_ids || p_more) x where x is not null;
$$;

-- May this person be named to approve the project's proposal? The Business Head, or a head or Team Lead who
-- can open the project; never anyone who owns it, or has owned it since the approval was first asked for (the
-- Business Head excepted). Whoever asks is refused in tech_projects_track. The Founder reads projects
-- only (docs/04 §3) until P2-T11. "Can open" is membership in threads.record_readers (P1-T09's rule: nobody
-- chooses whose access is evaluated), so it also means they have signed in at least once.
create or replace function private.can_approve_project(p_person_id uuid, p_project_id uuid) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(p.id)
       and (private.approves_own(p.id)
            or (p.role in ('operations_head', 'digital_marketing_head', 'team_lead')
                and p.id <> all (select unnest(coalesce(pr.approval_owner_ids, '{}') || pr.owner_id)
                                 from public.projects pr where pr.id = p_project_id)
                and p.id = any (threads.record_readers('project', p_project_id, null))))
    from public.people p where p.id = p_person_id), false);
$$;

-- May this person own a project or a defect? Someone who works here, in a role that writes projects.
create or replace function private.is_project_worker(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.people p
                 where p.id = p_person_id and auth_hooks.person_has_access(p.id)
                   and p.role in ('business_head', 'digital_marketing_head', 'operations_head', 'account_manager',
                                  'team_lead', 'employee'));
$$;

create or replace function private.can_fix_defect(p_person_id uuid, p_project_id uuid) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  select private.is_project_worker(p_person_id)
     and coalesce(p_person_id = any (threads.record_readers('project', p_project_id, null)), false);
$$;

-- =====================================================================================================
-- C. Projects
-- =====================================================================================================
-- projects.code (spec @sys, PRJ-0001): filled for every caller that gives none; signed-in callers never
-- choose it (projects.csv has no code either).
create sequence private.project_code_seq;
revoke all on sequence private.project_code_seq from public, anon, authenticated;
create or replace function private.next_project_code() returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n text;
  v_code text;
begin
  loop
    v_n := nextval('private.project_code_seq')::text;
    v_code := 'PRJ-' || lpad(v_n, greatest(4, length(v_n)), '0');
    exit when not exists (select 1 from public.projects p where p.code = v_code);
  end loop;
  return v_code;
end $$;

-- The steps of docs/02 F26. on_hold comes back to any step but those of the approval; a proposal is sent only
-- from awaiting_approval, once approved.
create or replace function private.tech_project_next(p_status public.project_status) returns public.project_status[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_status
    when 'proposal_drafting' then '{awaiting_approval,on_hold,cancelled}'
    when 'awaiting_approval' then '{proposal_sent,proposal_drafting,cancelled}'
    when 'proposal_sent' then '{planning,proposal_drafting,on_hold,cancelled}'
    when 'planning' then '{build,on_hold,cancelled}'
    when 'build' then '{uat,planning,on_hold,cancelled}'
    when 'uat' then '{live,build,on_hold,cancelled}'
    when 'live' then '{active,build,done,on_hold}'
    when 'active' then '{live,build,done,on_hold,cancelled}'
    when 'on_hold' then '{proposal_drafting,planning,build,uat,live,active,cancelled}'
    when 'done' then '{live,build}'
    when 'cancelled' then '{proposal_drafting,planning}'
  end::public.project_status[];
$$;
comment on function private.tech_project_next(public.project_status) is 'P4-T08 (docs/02 F26): the steps an AI and Tech project may move to from this one.';

create or replace function private.tech_projects_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_steps constant public.project_status[] := '{proposal_drafting,awaiting_approval,proposal_sent}';
begin
  if current_user <> 'authenticated' then
    if tg_op = 'INSERT' and nullif(btrim(new.code), '') is null then
      new.code := private.next_project_code();
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.can_write_project(null, new.unit_id, new.department_id, new.brand_id) then
      return new;  -- projects_insert refuses it
    end if;
    new.id := gen_random_uuid();
    new.code := private.next_project_code();
    new.waiting_since := null;
    new.approval_owner_ids := null;
    new.approval_asker_ids := null;
    new.approved_by := null;
    new.approved_at := null;
    new.proposal_version := 1;
    new.needs_approval := null;
    new.docs_complete := false;
  else
    if (new.id, new.code) is distinct from (old.id, old.code) then
      raise exception using errcode = '42501', message = 'projects: the id and the code of a project never change';
    end if;
    new.waiting_since := old.waiting_since;
    new.approval_owner_ids := old.approval_owner_ids;
    new.approval_asker_ids := old.approval_asker_ids;
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
    new.proposal_version := old.proposal_version;
    new.needs_approval := old.needs_approval;
  end if;

  if not private.is_tech_unit(new.unit_id) then
    -- The proposal steps are AI and Tech's (docs/02 F26): the approval alert and /tech know no others.
    if new.status = any (v_steps) then
      raise exception using errcode = '22023', message = 'projects: only AI and Tech projects have the proposal steps';
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' and new.status not in ('proposal_drafting', 'planning') then
    raise exception using errcode = '22023', message = 'projects: a project starts at proposal drafting or at planning';
  end if;
  if tg_op = 'INSERT' or new.name is distinct from old.name then
    new.name := private.tech_text('projects.name', new.name, 200, true);
  end if;
  if tg_op = 'INSERT' or new.description is distinct from old.description then
    new.description := private.tech_text('projects.description', new.description, 4000);
  end if;
  if tg_op = 'INSERT' or (new.health, new.health_reason) is distinct from (old.health, old.health_reason) then
    new.health_reason := case when new.health in ('amber', 'red')
                              then private.tech_text('projects.health_reason', new.health_reason, 500, true) end;
  end if;
  if new.target_end_on < new.start_on then
    raise exception using errcode = '22023', message = 'projects.target_end_on: the target end is on or after the start';
  end if;
  if (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) and not private.is_project_worker(new.owner_id) then
    raise exception using errcode = '22023', message = 'projects.owner_id: the owner is someone who works here and delivers projects';
  end if;
  if tg_op = 'INSERT' then
    return new;
  end if;

  -- docs_complete is what the Team Lead confirms (spec @tl): architecture, runbook, configuration and handover
  -- notes. The panel does not hold those documents, so it is not computed.
  if new.docs_complete is distinct from old.docs_complete and not private.leads_tech_project(old.id) then
    raise exception using errcode = '42501', message = 'projects.docs_complete: the Team Lead confirms the documentation';
  end if;

  -- The internal approval (docs/02 F26). waiting_since, approved_by and approved_at are the database's; approving
  -- and returning is public.decide_project_proposal. Who may not approve: tech_projects_track.
  if new.status is distinct from old.status then
    if new.status <> all (private.tech_project_next(old.status)) then
      raise exception using errcode = '22023', message = 'projects.status: this is not a next step of the project (docs/02 F26)';
    end if;
    if new.status = 'proposal_sent' and old.approved_at is null then
      raise exception using errcode = '22023', message = 'projects.status: the proposal needs its internal approval before it is sent';
    end if;
    -- A hold or a cancellation is no way round the approval: a proposal that never had one goes back to drafting.
    if old.needs_approval and new.status in ('planning', 'build', 'uat', 'live', 'active', 'done') then
      raise exception using errcode = '22023', message = 'projects.status: its proposal was never approved, so it goes back to proposal drafting';
    end if;
    if new.status = 'awaiting_approval' then
      new.waiting_since := now();
      new.approved_by := null;
      new.approved_at := null;
    elsif new.status = 'proposal_drafting' or (old.status = 'awaiting_approval' and new.status <> 'proposal_sent') then
      new.waiting_since := null;
      new.approval_asker_ids := null;
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;
  -- The approval is for the proposal the approver saw: a change before it is sent, or with the sending, asks
  -- for it again, and the 3 days start again.
  if old.approved_at is not null and old.status = 'awaiting_approval' and new.status in ('awaiting_approval', 'proposal_sent')
     and (new.name, new.kind, new.brand_id, new.value, new.description)
         is distinct from (old.name, old.kind, old.brand_id, old.value, old.description) then
    if new.status = 'proposal_sent' then
      raise exception using errcode = '22023', message = 'projects.status: the proposal needs its internal approval before it is sent';
    end if;
    new.approved_by := null;
    new.approved_at := null;
    new.waiting_since := now();
  end if;
  return new;
end $$;
comment on function private.tech_projects_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on projects: code for all; for signed-in callers and AI and Tech units the steps, the internal approval, docs_complete by the lead side, a reason for amber and red (docs/02 F26).';
create trigger tech_projects_flow before insert or update on public.projects
  for each row execute function private.tech_projects_flow();

-- After tech_projects_flow (trigger name order), for EVERY caller, so a handover by a definer function counts too:
--   * proposal_version goes up with every change of what is approved, the value included;
--   * needs_approval is true from proposal drafting until the first approval;
--   * who may not approve. approval_owner_ids: the owner when the approval was first asked for and every owner
--     since; it is never emptied, so taking the proposal back and asking again changes nothing.
--     approval_asker_ids: who asked, and who changed the owner or the approver or an approved proposal while it
--     waits; a new request starts it again.
--   * a change of the owner or the approver while it waits starts the wait again;
--   * for signed-in callers, the approver named is someone who may decide.
create or replace function private.tech_projects_track() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_people_changed boolean;
begin
  if new.status in ('proposal_drafting', 'awaiting_approval') then
    new.needs_approval := coalesce(new.needs_approval, true);
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'awaiting_approval' then
      new.approval_owner_ids := private.with_people(new.approval_owner_ids, new.owner_id);
    end if;
    return new;
  end if;

  if (new.name, new.kind, new.brand_id, new.value, new.description)
     is distinct from (old.name, old.kind, old.brand_id, old.value, old.description) then
    new.proposal_version := old.proposal_version + 1;
  end if;
  v_people_changed := (new.owner_id, new.approver_id) is distinct from (old.owner_id, old.approver_id);
  if new.status = 'awaiting_approval' or old.approval_owner_ids is not null then
    new.approval_owner_ids := private.with_people(old.approval_owner_ids, old.owner_id, new.owner_id);
  end if;
  if new.status <> 'awaiting_approval' then
    return new;
  end if;
  if old.status <> 'awaiting_approval' then
    new.approval_asker_ids := private.with_people(null, v_me);
  elsif v_people_changed or (old.approved_at is not null and new.approved_at is null) then
    new.approval_asker_ids := private.with_people(old.approval_asker_ids, v_me);
    if new.approved_at is null then
      new.waiting_since := now();
    end if;
  else
    return new;
  end if;
  -- (A signed-in caller, a definer function called by one included; seeds and jobs name whom they like.)
  if coalesce(current_setting('role', true), '') = 'authenticated' and new.approved_at is null
     and (new.approver_id is null or not private.can_approve_project(new.approver_id, new.id)
          or (new.approver_id = any (coalesce(new.approval_owner_ids, '{}') || coalesce(new.approval_asker_ids, '{}'))
              and not private.approves_own(new.approver_id))) then
    raise exception using errcode = '22023',
      message = 'projects.approver_id: choose the Business Head, a head or a Team Lead who can open the project, has not owned it since the approval was asked for, and did not ask for it or change the owner or approver';
  end if;
  return new;
end $$;
comment on function private.tech_projects_track() is
  'P4-T08 round 2 BEFORE INSERT OR UPDATE on projects, for every caller: the proposal''s version, whether it still needs its first approval, who may not approve it (owners since it was asked for, askers and changers), and the wait starting again.';
create trigger tech_projects_track before insert or update on public.projects
  for each row execute function private.tech_projects_track();

-- Who may decide on this project's proposal now: its approver, whoever covers the approver's approvals (docs/02
-- F17), or the Business Head. Nobody who has owned it since the approval was asked for, nor asked, nor changed
-- the owner or the approver while it waits, the Business Head excepted.
create or replace function private.can_decide_proposal(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p.status = 'awaiting_approval' and p.approved_at is null
       and public.can_see_project(p.id)
       and (private.approves_own(me.id)
            or ((p.approver_id = me.id or public.delegated_to_me(p.approver_id, 'approvals'))
                and me.role in ('operations_head', 'digital_marketing_head', 'team_lead', 'employee')
                and me.id <> all (coalesce(p.approval_owner_ids, '{}') || coalesce(p.approval_asker_ids, '{}') || p.owner_id)))
    from public.projects p, private.me() me
    where p.id = p_project_id), false);
$$;

-- p_seen: what the approver's page showed, as {name, kind, brand_id, description, proposal_version}. Compared under
-- the row lock, so a change that was under way is finished and seen, and one that comes later clears the approval.
-- The version moves with the value too, which the approver may not be allowed to read (docs/04 §6): the refusal says
-- only that the proposal changed. A return needs no p_seen: it approves nothing.
create or replace function public.decide_project_proposal(p_project_id uuid, p_approve boolean, p_note text default null,
                                                          p_seen jsonb default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.projects;
  v_me uuid := public.current_person_id();
  v_note text;
begin
  if v_me is null or p_approve is null or not public.can_see_project(p_project_id) then
    raise exception using errcode = '42501', message = 'proposal: no project you can decide on';
  end if;
  select * into p from public.projects x where x.id = p_project_id for update;
  if p.status <> 'awaiting_approval' or p.approved_at is not null then
    raise exception using errcode = '22023', message = 'proposal: it is not waiting for approval any more';
  end if;
  if not private.can_decide_proposal(p_project_id) then
    raise exception using errcode = '42501', message = 'proposal: its approver or the Business Head decides, never its owner or whoever asked';
  end if;
  if p_approve then
    if p_seen is distinct from jsonb_build_object('name', p.name, 'kind', p.kind, 'brand_id', p.brand_id,
                                                  'description', p.description, 'proposal_version', p.proposal_version) then
      raise exception using errcode = '22023', message = 'proposal: it changed after this page was opened; read it again, then decide';
    end if;
    update public.projects
    set approved_by = v_me, approved_at = now(), waiting_since = null, needs_approval = false
    where id = p_project_id;
  else
    -- What to change goes to the owner as a remark on the project.
    v_note := private.tech_text('proposal.note', p_note, 2000, true);
    perform public.start_thread('project', p_project_id, 'tech', null,
      (case when p.owner_id = v_me then 'note' else 'feedback' end)::public.thread_type, v_note);
    update public.projects
    set status = 'proposal_drafting', waiting_since = null, approval_asker_ids = null
    where id = p_project_id;
  end if;
end $$;
comment on function public.decide_project_proposal(uuid, boolean, text, jsonb) is
  'P4-T08 (docs/02 F26): approves the proposal of an AI and Tech project as the page showed it (p_seen), or returns it to drafting with what to change (a remark to its owner). Its approver, whoever covers them, or the Business Head; never an owner since it was asked for, nor whoever asked.';
revoke all on function public.decide_project_proposal(uuid, boolean, text, jsonb) from public, anon;
grant execute on function public.decide_project_proposal(uuid, boolean, text, jsonb) to authenticated;

-- The approver hears at once (docs/03 kind decision_needed), and again when the proposal changes while it waits;
-- threads.notify copies it to whoever covers them (docs/02 F17) and drops whoever made the change.
-- proposal_approval_waiting follows after 3 days. The text never says what changed: it may be the value, which they
-- may not read.
create or replace function private.tech_projects_tell() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_asked boolean := old.status <> 'awaiting_approval' or old.approved_at is not null
                     or (new.owner_id, new.approver_id) is distinct from (old.owner_id, old.approver_id);
begin
  if new.status = 'awaiting_approval' and new.approved_at is null and new.waiting_since is not null
     and (v_asked or new.proposal_version <> old.proposal_version) then
    perform threads.notify('decision_needed', 'review', array[new.approver_id], public.current_person_id(),
      case when v_asked then 'Proposal to approve: ' else 'Proposal changed: ' end || new.code,
      case when v_asked then 'A project waits for your approval before its proposal is sent.'
           else 'It changed while it waits for your approval. Read it again before you decide.' end,
      '/tech/projects/' || new.code, null, 'project', new.id);
  end if;
  return null;
end $$;
create trigger tech_projects_tell after update on public.projects
  for each row execute function private.tech_projects_tell();

-- =====================================================================================================
-- D. Milestones of AI and Tech projects
-- =====================================================================================================
create or replace function private.tech_milestone_next(p_status public.milestone_status) returns public.milestone_status[]
  language sql immutable set search_path = public, pg_temp as $$
  select case p_status
    when 'planned' then '{in_progress,submitted,missed,cancelled}'
    when 'in_progress' then '{submitted,planned,missed,cancelled}'
    when 'submitted' then '{accepted,changes_requested,in_progress,cancelled}'
    when 'changes_requested' then '{in_progress,submitted,missed,cancelled}'
    when 'accepted' then '{changes_requested}'
    when 'missed' then '{in_progress,submitted,cancelled}'
    when 'cancelled' then '{planned}'
  end::public.milestone_status[];
$$;

-- Who accepts a milestone (spec accepted_by @tl/am: reviewer or client proxy): the lead side or the brand's
-- Account Manager, and never the project's owner, the Business Head excepted. Nor, for one milestone, anyone in its
-- accept_barred_ids: whoever handed it in, and every owner of the project from then on.
create or replace function private.accepts_milestones(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select private.approves_own(me.id)
        or (me.id is distinct from p.owner_id
            and (private.leads_tech_project(p.id) or (p.brand_id is not null and public.manages_brand(p.brand_id))))
    from public.projects p, private.me() me where p.id = p_project_id), false);
$$;

create or replace function private.tech_milestones_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated'
     or not exists (select 1 from public.projects p
                    where p.id = (case when tg_op = 'UPDATE' then old.project_id else new.project_id end)
                      and private.is_tech_unit(p.unit_id)) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.can_edit_project(new.project_id) then
      return new;  -- milestones_insert refuses it
    end if;
    new.id := gen_random_uuid();
    new.accepted_by := null;
    new.accepted_at := null;
    new.accept_barred_ids := null;
    if new.status <> 'planned' then
      raise exception using errcode = '22023', message = 'milestones.status: a new milestone starts as planned';
    end if;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'milestones: a milestone stays on its project';
    end if;
    if (new.name, new.due_on, new.acceptance_criteria) is distinct from (old.name, old.due_on, old.acceptance_criteria)
       and not public.can_edit_project(old.project_id) then
      raise exception using errcode = '42501', message = 'milestones: the Team Lead sets the name, the due day and how it is accepted';
    end if;
    new.accepted_by := old.accepted_by;
    new.accepted_at := old.accepted_at;
    new.accept_barred_ids := old.accept_barred_ids;
    if new.status is distinct from old.status then
      if new.status <> all (private.tech_milestone_next(old.status)) then
        raise exception using errcode = '22023', message = 'milestones.status: this is not a next step of the milestone';
      end if;
      if new.status in ('accepted', 'changes_requested')
         and (not private.accepts_milestones(old.project_id)
              or (public.current_person_id() = any (coalesce(old.accept_barred_ids, '{}'))
                  and not private.approves_own(public.current_person_id()))) then
        raise exception using errcode = '42501',
          message = 'milestones.status: the Team Lead or the Account Manager accepts it or asks for changes, never whoever handed it in or owned the project since';
      end if;
      if new.status = 'submitted' then
        new.accept_barred_ids := private.with_people(old.accept_barred_ids, public.current_person_id(),
          (select p.owner_id from public.projects p where p.id = old.project_id));
      end if;
      if (new.status in ('cancelled', 'missed') or old.status = 'cancelled') and not private.leads_tech_project(old.project_id) then
        raise exception using errcode = '42501', message = 'milestones.status: only the Team Lead cancels a milestone or marks it missed';
      end if;
      new.accepted_by := case when new.status = 'accepted' then public.current_person_id() end;
      new.accepted_at := case when new.status = 'accepted' then now() end;
    end if;
  end if;
  if tg_op = 'INSERT' or (new.name, new.acceptance_criteria) is distinct from (old.name, old.acceptance_criteria) then
    new.name := private.tech_text('milestones.name', new.name, 200, true);
    new.acceptance_criteria := private.tech_text('milestones.acceptance_criteria', new.acceptance_criteria, 2000);
  end if;
  return new;
end $$;
comment on function private.tech_milestones_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on milestones of AI and Tech projects, for signed-in callers: the steps, who accepts, accepted_by and accepted_at.';
create trigger tech_milestones_flow before insert or update on public.milestones
  for each row execute function private.tech_milestones_flow();

-- A change of the project's owner reaches every milestone that was handed in: the owner before and the owner after
-- do not accept it, nor, while it waits, does whoever made the change. For every caller, as tech_projects_track.
create or replace function private.tech_projects_owner_moved() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.milestones m
  set accept_barred_ids = private.with_people(m.accept_barred_ids, old.owner_id, new.owner_id,
                                              case when m.status = 'submitted' then public.current_person_id() end)
  where m.project_id = new.id and (m.accept_barred_ids is not null or m.status = 'submitted');
  return null;
end $$;
create trigger tech_projects_owner_moved after update on public.projects
  for each row when (new.owner_id is distinct from old.owner_id)
  execute function private.tech_projects_owner_moved();

-- What a member does on the project is read by everyone who opens it, so it holds no secret either.
create or replace function private.tech_member_role() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated' then
    new.role := private.tech_text('project_members.role', new.role, 100);
  end if;
  return new;
end $$;
create trigger tech_member_role before insert or update of role on public.project_members
  for each row execute function private.tech_member_role();

-- =====================================================================================================
-- E. Defects, releases, incidents, evaluations
-- =====================================================================================================
-- For all four: the id is the database's and the project never changes (a record moved to another project would
-- show its remarks and history to other people; one filed on the wrong project is closed or corrected there).

-- defects: open -> fixed (anyone who works on the project; resolved_on is today, or an earlier day the lead side
-- gives) -> closed (the lead side checked it). Fixed goes back to open when the fix did not hold. The lead side
-- may close an open one: a duplicate, or not a defect; it then has no resolved_on. due_on is worked out when the
-- defect is filed and when its severity or its day changes, which it does only while it is open.
create or replace function private.tech_defects_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_lead boolean;
  v_today date := work.local_date(now());
begin
  if current_user <> 'authenticated' then
    if tg_op = 'INSERT' and new.due_on is null then
      new.due_on := private.defect_due_on(new.reported_on, coalesce(new.created_at, now()), new.severity);
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' and not public.can_work_on_project(new.project_id) then
    return new;  -- defects_insert refuses it
  end if;
  v_lead := private.leads_tech_project(new.project_id);
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    if coalesce(new.status, 'open') <> 'open' or new.resolved_on is not null then
      raise exception using errcode = '22023', message = 'defects.status: a new defect starts open';
    end if;
    new.status := 'open';
    if not v_lead and new.owner_id is not null and new.owner_id is distinct from public.current_person_id() then
      raise exception using errcode = '42501', message = 'defects.owner_id: the Team Lead gives a defect to someone else';
    end if;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'defects: a defect stays on its project';
    end if;
    if not v_lead and (new.severity, new.owner_id, new.reported_on) is distinct from (old.severity, old.owner_id, old.reported_on) then
      raise exception using errcode = '42501', message = 'defects: the Team Lead changes the severity, the fixer and the day it was reported';
    end if;
    new.status := coalesce(new.status, old.status);
    if new.status is distinct from old.status then
      if (old.status, new.status) not in (('open', 'fixed'), ('fixed', 'closed'), ('fixed', 'open'),
                                          ('open', 'closed'), ('closed', 'open')) then
        raise exception using errcode = '22023', message = 'defects.status: this is not a next step of the defect';
      end if;
      if (new.status = 'closed' or old.status = 'closed') and not v_lead then
        raise exception using errcode = '42501', message = 'defects.status: the Team Lead closes a defect and opens a closed one again';
      end if;
    end if;
    if old.status <> 'open' and (new.severity, new.reported_on) is distinct from (old.severity, old.reported_on) then
      raise exception using errcode = '22023', message = 'defects: the severity and the day it was reported change only while it is open';
    end if;
    if new.status = 'open' then
      new.resolved_on := null;
    elsif old.status = 'open' then
      new.resolved_on := case when new.status = 'closed' then null
                              when v_lead then coalesce(new.resolved_on, v_today) else v_today end;
    elsif new.resolved_on is distinct from old.resolved_on and (not v_lead or old.resolved_on is null or new.resolved_on is null) then
      raise exception using errcode = '42501', message = 'defects.resolved_on: the Team Lead corrects the day it was fixed';
    end if;
  end if;
  if (tg_op = 'INSERT' or new.reported_on is distinct from old.reported_on) and new.reported_on > v_today then
    raise exception using errcode = '22023', message = 'defects.reported_on: the day is today or earlier';
  end if;
  if new.resolved_on is not null and (new.resolved_on > v_today or new.resolved_on < new.reported_on) then
    raise exception using errcode = '22023', message = 'defects.resolved_on: a day from the one it was reported to today';
  end if;
  if tg_op = 'INSERT' or new.title is distinct from old.title then
    new.title := private.tech_text('defects.title', new.title, 300, true);
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not private.can_fix_defect(new.owner_id, new.project_id) then
    raise exception using errcode = '22023', message = 'defects.owner_id: choose someone who can open the project; add them to it first';
  end if;
  if tg_op = 'INSERT' or (new.severity, new.reported_on) is distinct from (old.severity, old.reported_on) then
    new.due_on := private.defect_due_on(new.reported_on, new.created_at, new.severity);
  else
    new.due_on := old.due_on;
  end if;
  return new;
end $$;
comment on function private.tech_defects_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on defects: due_on from the severity''s working hours; for signed-in callers open, fixed, closed, the Team Lead''s columns and the day it was fixed.';
create trigger tech_defects_flow before insert or update on public.defects
  for each row execute function private.tech_defects_flow();

create or replace function private.tech_releases_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.can_work_on_project(new.project_id) then
      return new;  -- releases_insert refuses it
    end if;
    new.id := gen_random_uuid();
    new.caused_incident := false;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'releases: a release stays on its project';
    end if;
    new.caused_incident := old.caused_incident;
  end if;
  new.rolled_back := coalesce(new.rolled_back, false);
  if new.rolled_back is distinct from (case when tg_op = 'UPDATE' then coalesce(old.rolled_back, false) else false end)
     and not private.leads_tech_project(new.project_id) then
    raise exception using errcode = '42501', message = 'releases.rolled_back: the Team Lead marks a release rolled back';
  end if;
  if (tg_op = 'INSERT' or new.released_at is distinct from old.released_at) and new.released_at > now() then
    raise exception using errcode = '22023', message = 'releases.released_at: a release is written down once it is out';
  end if;
  if tg_op = 'INSERT' or new.version is distinct from old.version then
    new.version := private.tech_text('releases.version', new.version, 60, true);
  end if;
  if tg_op = 'INSERT' or new.notes is distinct from old.notes then
    new.notes := private.tech_text('releases.notes', new.notes, 4000);
  end if;
  return new;
end $$;
comment on function private.tech_releases_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on releases, for signed-in callers: rolled_back by the Team Lead, caused_incident only from incidents.';
create trigger tech_releases_flow before insert or update on public.releases
  for each row execute function private.tech_releases_flow();

create or replace function private.tech_incidents_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_lead boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' and not public.can_work_on_project(new.project_id) then
    return new;  -- incidents_insert refuses it
  end if;
  v_lead := private.leads_tech_project(new.project_id);
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    if not v_lead and (new.cause is not null or new.release_id is not null) then
      raise exception using errcode = '42501', message = 'incidents: the Team Lead writes the cause and names the release';
    end if;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'incidents: an incident stays on its project';
    end if;
    if not v_lead and (new.severity, new.cause, new.release_id) is distinct from (old.severity, old.cause, old.release_id) then
      raise exception using errcode = '42501', message = 'incidents: the Team Lead changes the severity, the cause and the release';
    end if;
    if not v_lead and old.restored_at is not null
       and (new.started_at, new.restored_at) is distinct from (old.started_at, old.restored_at) then
      raise exception using errcode = '42501', message = 'incidents: once restored, the Team Lead corrects the times';
    end if;
  end if;
  if ((tg_op = 'INSERT' or new.started_at is distinct from old.started_at) and new.started_at > now())
     or ((tg_op = 'INSERT' or new.restored_at is distinct from old.restored_at) and new.restored_at > now()) then
    raise exception using errcode = '22023', message = 'incidents: the times are not in the future';
  end if;
  if tg_op = 'INSERT' or new.cause is distinct from old.cause then
    new.cause := private.tech_text('incidents.cause', new.cause, 2000);
  end if;
  return new;
end $$;
comment on function private.tech_incidents_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on incidents, for signed-in callers: the Team Lead''s columns and the times.';
create trigger tech_incidents_flow before insert or update on public.incidents
  for each row execute function private.tech_incidents_flow();

-- releases.caused_incident is a fact of the incidents (KPIs AI-05, TEC-03, TEC-05): true while one names the
-- release. Definer: whoever links an incident may write the incident, and the release is on the same project.
create or replace function private.tech_incidents_release() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r uuid;
begin
  foreach r in array array_remove(array[new.release_id, case when tg_op = 'UPDATE' then old.release_id end], null) loop
    -- Locked first, so two incidents saved at once take turns and each sees the other.
    perform 1 from public.releases x where x.id = r for update;
    update public.releases x set caused_incident = i.named
    from (select exists (select 1 from public.incidents y where y.release_id = r) as named) i
    where x.id = r and x.caused_incident is distinct from i.named;
  end loop;
  return null;
end $$;
create trigger tech_incidents_release after insert or update of release_id on public.incidents
  for each row execute function private.tech_incidents_release();

-- evaluations: a run is evidence, so only the lead side corrects one. The target is the lead side's; a run filed
-- without one takes the target of the metric's latest run on the project.
create or replace function private.tech_evaluations_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_lead boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' and not public.can_work_on_project(new.project_id) then
    return new;  -- evaluations_insert refuses it
  end if;
  v_lead := private.leads_tech_project(new.project_id);
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    if not v_lead and new.target is not null then
      raise exception using errcode = '42501', message = 'evaluations.target: the Team Lead sets the target';
    end if;
  else
    if (new.id, new.project_id) is distinct from (old.id, old.project_id) then
      raise exception using errcode = '42501', message = 'evaluations: a run stays on its project';
    end if;
    if not v_lead then
      raise exception using errcode = '42501', message = 'evaluations: the Team Lead corrects a recorded run';
    end if;
  end if;
  new.metric := private.tech_text('evaluations.metric', new.metric, 80, true);
  if tg_op = 'INSERT' and new.target is null then
    select e.target into new.target from public.evaluations e
    where e.project_id = new.project_id and lower(e.metric) = lower(new.metric) and e.target is not null
    order by e.run_at desc, e.created_at desc limit 1;
  end if;
  if (tg_op = 'INSERT' or new.run_at is distinct from old.run_at) and new.run_at > now() then
    raise exception using errcode = '22023', message = 'evaluations.run_at: the time is not in the future';
  end if;
  return new;
end $$;
comment on function private.tech_evaluations_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on evaluations, for signed-in callers: the Team Lead sets targets and corrects runs; a new run takes its metric''s latest target.';
create trigger tech_evaluations_flow before insert or update on public.evaluations
  for each row execute function private.tech_evaluations_flow();

-- =====================================================================================================
-- F. What the pages ask
-- =====================================================================================================
-- What the signed-in person may do on a project they can open (no row otherwise). For showing buttons only.
create or replace function public.tech_project_rights(p_project_id uuid)
  returns table (can_edit boolean, can_work boolean, can_lead boolean, can_accept boolean, can_decide boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.can_edit_project(p_project_id), public.can_work_on_project(p_project_id),
         private.leads_tech_project(p_project_id),
         public.can_work_on_project(p_project_id) and private.accepts_milestones(p_project_id),
         private.can_decide_proposal(p_project_id)
  where public.can_see_project(p_project_id);
$$;
comment on function public.tech_project_rights(uuid) is
  'P4-T08: what the caller may do on this project (change it, file on it, the Team Lead''s part, accept milestones, decide on the proposal); no row when they cannot open it.';

-- The people a writer of the project may name: everyone who delivers projects, and whether they can open this one
-- (to fix a defect) or may approve its proposal. No row for anyone else.
create or replace function public.tech_project_people(p_project_id uuid)
  returns table (person_id uuid, person_name text, can_fix boolean, can_approve boolean)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_readers uuid[];
  v_barred uuid[];
begin
  if not public.can_work_on_project(p_project_id) then
    return;
  end if;
  -- The same answers as private.can_fix_defect and private.can_approve_project, with the readers asked once; and
  -- without the caller, who would be the one asking, or anyone who asked or changed the owner or approver.
  v_readers := threads.record_readers('project', p_project_id, null);
  select coalesce(pr.approval_owner_ids, '{}') || coalesce(pr.approval_asker_ids, '{}') || pr.owner_id
         || public.current_person_id()
    into v_barred from public.projects pr where pr.id = p_project_id;
  return query
  select p.id, coalesce(p.display_name, p.full_name), p.id = any (v_readers),
         private.approves_own(p.id)
           or (p.role in ('operations_head', 'digital_marketing_head', 'team_lead') and p.id <> all (v_barred)
               and p.id = any (v_readers))
  from public.people p where private.is_project_worker(p.id)
  order by 2, 1;
end $$;
comment on function public.tech_project_people(uuid) is
  'P4-T08: people who deliver projects, with whether they can open this one and may approve its proposal if the caller asks; rows only for people who work on it.';

-- The newest run of each metric, however long ago (as the caller: RLS decides).
create or replace function public.tech_latest_evaluations(p_project_id uuid) returns setof public.evaluations
  language sql stable security invoker set search_path = public, pg_temp as $$
  select distinct on (lower(e.metric)) e.*
  from public.evaluations e where e.project_id = p_project_id
  order by lower(e.metric), e.run_at desc, e.created_at desc;
$$;
comment on function public.tech_latest_evaluations(uuid) is 'P4-T08: the newest evaluation run of each metric on a project.';
revoke all on function public.tech_latest_evaluations(uuid) from public, anon;
grant execute on function public.tech_latest_evaluations(uuid) to authenticated;

create or replace function public.defect_fix_hours()
  returns table (severity public.severity, hours numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.v, private.defect_sla_hours(s.v)
  from unnest(enum_range(null::public.severity)) with ordinality s(v, n)
  where public.current_person_id() is not null
  order by s.n;
$$;
comment on function public.defect_fix_hours() is 'P4-T08: working hours to fix a defect, by severity, as private.defect_due_on uses them.';

revoke all on function public.tech_project_rights(uuid), public.tech_project_people(uuid), public.defect_fix_hours()
  from public, anon;
grant execute on function public.tech_project_rights(uuid), public.tech_project_people(uuid), public.defect_fix_hours()
  to authenticated;

revoke all on function private.is_tech_unit(uuid), private.leads_tech_project(uuid), private.looks_like_secret(text),
  private.tech_text(text, text, int, boolean), private.defect_sla_hours(public.severity),
  private.defect_due_on(date, timestamptz, public.severity), private.can_approve_project(uuid, uuid),
  private.is_project_worker(uuid), private.can_fix_defect(uuid, uuid), private.next_project_code(),
  private.tech_project_next(public.project_status), private.can_decide_proposal(uuid),
  private.tech_milestone_next(public.milestone_status), private.accepts_milestones(uuid),
  private.approves_own(uuid), private.with_people(uuid[], uuid[]), private.tech_projects_track(),
  private.tech_projects_owner_moved(), private.tech_member_role(),
  private.tech_projects_flow(), private.tech_projects_tell(), private.tech_milestones_flow(),
  private.tech_defects_flow(), private.tech_releases_flow(), private.tech_incidents_flow(),
  private.tech_incidents_release(), private.tech_evaluations_flow()
  from public, anon, authenticated;
-- The triggers run as the caller, so the caller executes what they call. Schema private is not in the API.
grant execute on function private.next_project_code() to service_role;
grant execute on function private.approves_own(uuid), private.with_people(uuid[], uuid[]),
  private.is_tech_unit(uuid), private.leads_tech_project(uuid),
  private.tech_text(text, text, int, boolean), private.defect_due_on(date, timestamptz, public.severity),
  private.can_approve_project(uuid, uuid), private.is_project_worker(uuid), private.can_fix_defect(uuid, uuid),
  private.next_project_code(), private.tech_project_next(public.project_status),
  private.tech_milestone_next(public.milestone_status), private.accepts_milestones(uuid)
  to authenticated;
