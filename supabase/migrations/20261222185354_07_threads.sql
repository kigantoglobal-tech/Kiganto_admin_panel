-- P1-T09 (1 of 2): remark threads in the database (docs/03 §1 to §3 and §6, docs/04 §4).
-- Realtime (publication and realtime.messages policies) is the second file, 20261222185355_11_realtime.
--
--   Section A  Schema threads: the internal machinery (notify, auto_resolve, triggers and their building
--              blocks). Not in api.schemas, so not reachable through the Data API; nobody but the owner
--              has USAGE on it.
--   Section B  Constants: record types a remark may live on, pages, raiser roles, notification kinds.
--   Section C  Visibility for the signed-in person (public, security definer, stable): can_see_page,
--              can_see_thread_record (the dispatcher, on the record's CONTENT), can_see_thread,
--              can_see_message, can_react_to, can_start_remark; can_see_record (P1-T04's alias of
--              private.can_read_record_content) gains 'thread', 'kpi' and 'page', each with content meaning.
--   Section D  Visibility for someone else: threads.person_sees (notify, mentions, default owners).
--   Section E  Record facts: label, brand, department, default owner, link path; page owners; reply-by.
--   Section F  threads.notify(): drop the actor, drop who cannot see, group, insert.
--   Section G  Status rules, participants and fan-out (triggers).
--   Section H  Policies: the four thread tables (replacing P1-T04's deny-all placeholders) and the
--              attachments insert path; column grants.
--   Section I  RPCs for the UI: thread_rights, thread_badges_for, thread_defaults, thread_mention_check,
--              start_thread, mark_threads_read.
--   Section J  threads.auto_resolve() (hourly; the cron entry is P1-T12's).
--   Section K  Storage: the private attachments bucket and its storage.objects policies.
--   Section L  Indexes (badge RPC: 50 keys in under 50 ms).
--   Section M  Grants.
--
-- Changed outside this task's own objects (create or replace / alter policy, nothing dropped):
--   public.can_see_record(text, uuid)       P1-T04's alias + 'thread', 'kpi', 'page'; the rest delegates.
--   12 policies on threads, thread_messages, thread_participants, message_reactions (P1-T04 placeholders)
--   attachments_insert                       P1-T04: was with check (false)
--   audit_log_select                         P1-T04's rule, plus: rows of the remark tables only for a
--                                            reader of the remark (round 2, security H-1)
--   UPDATE privilege of authenticated on the four thread tables: table level -> column level; on
--   notifications: read_at, seen_at, done_at, snoozed_until only (round 2, security I-3).
--
-- Rules followed (P1-T03, P1-T04): definer functions pin search_path = public, pg_temp and qualify every
-- name; EXECUTE is revoked from PUBLIC and anon on every function and granted only where needed; no
-- definer function sets created_by, updated_by, created_at or updated_at (P1-T05b's _stamp_actor will);
-- no policy reads created_by or updated_by (R4: the raiser is the 'raiser' participant row, written only
-- by a trigger); select policies decide from the row's own columns and its parents (R5).
--
-- Two kinds of trigger function, as in P1-T03's guards:
--   * guards (schema private, SECURITY INVOKER): they check what the caller may do. They act only when
--     current_user = 'authenticated' (a statement from the API); statements run inside definer functions
--     (this file's workers, jobs) are trusted and check their own rules. Being invoker, they call only
--     public helpers and read tables under the caller's RLS.
--   * workers (schema threads, SECURITY DEFINER): derived columns, participants, system lines and
--     notifications; they do the same whoever wrote the row.

-- =====================================================================================================
-- A. Schema threads
-- =====================================================================================================
create schema if not exists threads;
comment on schema threads is
  'Remark threads machinery (P1-T09): notify(), auto_resolve(), triggers and their building blocks. Not exposed through the Data API.';
revoke all on schema threads from public;

-- =====================================================================================================
-- B. Constants
-- =====================================================================================================

-- Record types a remark may live on (spec threads.record_type). 'thread' is not one: a remark about a
-- remark would let can_see_record('thread') recurse.
create or replace function threads.record_types() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{brand,task,opportunity,invoice,ad_account,content_item,studio_item,project,meeting,person,kpi,alert,page}'::text[];
$$;

-- Roles that may start a remark with an owner, a reply-by and a priority (spec threads.assignee_id,
-- due_at, priority: filled by founder, bh, dmh, ops, sales_head, tl, am, hr). Everyone else starts notes
-- only (docs/03 §2 "Who reads and writes", N22).
create or replace function threads.raiser_roles() returns public.app_role[]
  language sql stable set search_path = public, pg_temp as $$
  select '{founder,business_head,digital_marketing_head,operations_head,sales_head,team_lead,account_manager,hr}'::public.app_role[];
$$;

-- Pages that can hold a page remark: the keys of settings.page_owners (docs/03 §2 Page remarks). Readers
-- mirror web/src/lib/nav.ts (P1-T08a, from docs/04 §3 and docs/09 §4): the Founder and the Business Head
-- read every page; roles lists the other roles that open the page; departments lets Team Leads and
-- Employees whose home department is listed open it. Two pages are narrower than the sidebar, because a
-- remark on them can be about people: people and performance are read by HR (and top) only.
-- Round 2 (QA I-3): no page is wider than the module docs/04 §3 gives a role, and docs/04 wins over nav.ts.
-- tasks follows "Tasks and projects" (no HR, Talent or Finance); updates follows "Daily updates" (Talent
-- and Finance write their own; HR sees only "submitted or missing", not what an update says, so no HR).
-- nav.ts still shows /tasks to HR, Talent and Finance: TODO(P1-T10) align the sidebar.
-- lead_department names the department whose lead owns the page ('department_lead' in page_owners).
create or replace function threads.pages()
  returns table (page_key text, label text, link_path text, roles public.app_role[], departments text[],
                 lead_department text)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('ads', 'Ads', '/agency/ads',
     '{digital_marketing_head,operations_head,sales_head,account_manager}'::public.app_role[], '{performance_ads}'::text[], 'performance_ads'),
    ('content', 'Content calendar', '/agency/content',
     '{digital_marketing_head,operations_head,sales_head,account_manager}', '{social_media,studio}', 'social_media'),
    ('seo', 'SEO', '/agency/seo',
     '{digital_marketing_head,operations_head,sales_head}', '{seo}', 'seo'),
    ('creators', 'Creators', '/agency/influencers',
     '{digital_marketing_head,operations_head,sales_head}', '{influencer}', 'influencer'),
    ('studio', 'Studio', '/studio', '{operations_head,sales_head}', '{studio}', 'studio'),
    ('ai', 'AI Studio', '/tech', '{operations_head}', '{ai}', 'ai'),
    ('tech', 'Tech', '/tech', '{operations_head}', '{tech}', 'tech'),
    ('sales', 'Sales pipeline', '/sales', '{sales_head,sales_exec,sales_ops,account_manager,finance}', '{}', null),
    ('people', 'People', '/people', '{hr}', '{}', null),
    ('performance', 'Performance', '/kpis', '{hr}', '{}', null),
    ('hiring', 'Hiring', '/hiring', '{team_lead,hr,talent}', '{}', null),
    ('tasks', 'Tasks', '/tasks',
     '{digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}', '{}', null),
    ('updates', 'Updates', '/updates',
     '{digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,talent,finance}', '{}', null),
    ('calendar', 'Calendar', '/calendar',
     '{digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}', '{}', null),
    ('brands', 'Brands', '/brands',
     '{digital_marketing_head,operations_head,sales_head,sales_ops,account_manager,team_lead,employee,finance}', '{}', null),
    ('reviews', 'Reviews', '/', '{}', '{}', null);
$$;

-- A remark type in a sentence ("assigned you an instruction on ...").
create or replace function threads.type_phrase(p_type public.thread_type) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_type
    when 'instruction' then 'an instruction' when 'question' then 'a question' when 'feedback' then 'feedback'
    when 'decision' then 'a decision' when 'escalation' then 'an escalation' else 'a note'
  end;
$$;

-- Notification kinds: kind, default priority (null = the caller passes it, alert_raised is by severity)
-- and whether a person may mute it. A copy of spec/notification_kinds.json (28 kinds), pinned by
-- supabase/tests/threads/01_shape.test.sql (coordinator decision 9: copy and pin now).
-- TODO(P1-T12): spec.py generates it.
create or replace function threads.notification_kinds()
  returns table (kind text, priority public.notif_priority, can_mute boolean)
  language sql stable set search_path = public, pg_temp as $$
  values
    ('remark_assigned', 'high'::public.notif_priority, false), ('remark_escalation', 'critical', false),
    ('remark_reply', 'normal', true), ('remark_mention', 'high', false), ('remark_done_check', 'high', false),
    ('remark_resolved', 'low', true), ('remark_reopened', 'high', false), ('remark_overdue', 'high', false),
    ('alert_raised', null, false), ('alert_escalated', 'high', false), ('task_assigned', 'normal', true),
    ('task_due_soon', 'normal', true), ('task_submitted', 'normal', true), ('task_returned', 'high', false),
    ('task_approved', 'low', true), ('access_requested', 'normal', true), ('access_decided', 'normal', true),
    ('meeting_invite', 'normal', true), ('meeting_conflict', 'high', false), ('call_claim_needed', 'high', false),
    ('daily_update_reminder', 'low', true), ('decision_needed', 'high', false), ('welcome', 'normal', false),
    ('new_joiner', 'normal', true), ('role_changed', 'high', false), ('setup_request', 'high', false),
    ('sheet_ready', 'normal', true), ('digest', 'low', true);
$$;

-- =====================================================================================================
-- C. Visibility for the signed-in person
-- =====================================================================================================

-- What a KPI remark's record_id is: a person, a department or a unit scorecard (spec threads.record_id).
create or replace function threads.kpi_scope_type(p_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.people p where p.id = p_id) then 'person'
    when exists (select 1 from public.departments d where d.id = p_id) then 'department'
    when exists (select 1 from public.business_units u where u.id = p_id) then 'unit'
  end;
$$;

-- Page remarks: who can open the page (threads.pages()). Unknown page keys: nobody.
create or replace function public.can_see_page(p_page_key text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or me.role = any (pg.roles)
        or (me.role in ('team_lead', 'employee')
            and exists (select 1 from public.departments d
                        where d.id = me.department_id and d.code = any (pg.departments)))
    from private.me() me, threads.pages() pg
    where pg.page_key = p_page_key), false);
$$;
comment on function public.can_see_page(text) is
  'Page remarks: the Founder and the Business Head every page; others the pages threads.pages() opens to them.';

-- The CONTENT of the record a remark lives on. A remark on a record is read only by those who may read
-- the record's content, not merely see that its row exists (coordinator, P1-T04 round 2: HR sees that a
-- daily update was submitted and late, not what it says, and must not read a remark about it either).
-- That check is P1-T04's private.can_read_record_content(record_type, record_id) (02b_rls_helpers_more):
-- security definer, deciding from public.current_person_id() and the record's own row, false for unknown
-- types and for 'alert'. The dispatcher below calls it directly for the ten record types a remark may live
-- on; this file holds no copy of its map, so there is one content check (coordinator decision, P1-T09
-- draft question 1; applied at P1-T09 apply). It decides for current_person_id() inside a definer
-- function, which is what threads.person_sees needs: it asks for another person by switching the JWT
-- claims while current_user stays the owner, so an RLS-based (security invoker) check would answer for
-- the owner instead. For 'person' it is people_private's content readers, HR only (P1-T04 coordinator
-- decision on H-2; docs/03 §1 lists person among the restricted records), not the directory reach.
-- 'thread', 'kpi', 'page' and 'alert' have their own rules in can_see_thread_record. Pinned per seeded
-- user by supabase/tests/threads/02_visibility.test.sql.

-- The dispatcher: can the signed-in person read the remarks on this record or page? Definer, so a
-- policy, an RPC and threads.person_sees get the same answer; it reads no table under RLS, so nothing
-- recurses through it.
--   ten record types  private.can_read_record_content (P1-T04's content check, above)
--   kpi    the scorecard's values (can_see_kpi_scope of the person, department or unit; docs/03 §2
--          "Visibility follows the scorecard"): whoever may read the KPI numbers, which are its content.
--   alert  the alert's owner rule (can_see_alert_for: the owner, their line, top, the Portal Admin for
--          integration rules), who read the whole alert. Never through the alert's own record (LOG P1-T04
--          decision 9), so alerts and remarks cannot recurse.
--   page   whoever opens the page (threads.pages()); a page remark has no record_id.
-- Anything else is refused. Participation never widens it (coordinator): docs/03 §1 also lets the
-- participants of a remark on an unrestricted record read it; here they do not. Owners, mentioned people
-- and watchers must be able to read the record when they join, so this matters only once someone loses
-- access, and then they lose the remark too (report, open question 2).
create or replace function public.can_see_thread_record(p_record_type text, p_record_id uuid, p_page_key text)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case
    when public.current_person_id() is null then false
    when p_record_type = 'page' then p_record_id is null and public.can_see_page(p_page_key)
    when p_record_id is null then false
    when p_record_type = 'kpi' then
      public.can_see_kpi_scope(threads.kpi_scope_type(p_record_id), p_record_id)
    when p_record_type = 'alert' then
      (select public.can_see_alert_for(a.owner_id, a.rule_code) from public.alerts a where a.id = p_record_id)
    when p_record_type = any (threads.record_types()) then
      private.can_read_record_content(p_record_type, p_record_id)
    else false
  end, false);
$$;
comment on function public.can_see_thread_record(text, uuid, text) is
  'Remarks: may the signed-in person read the remarks on this record or page (the record''s content; never widened by participation)?';

-- A remark by id, as its record (above): for the child tables, realtime topics, storage and
-- can_see_record('thread'). Decides from the remark row and its record, never from the asker's own row.
create or replace function public.can_see_thread(p_thread_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_thread_record(t.record_type, t.record_id, t.page_key)
    from public.threads t where t.id = p_thread_id), false);
$$;
comment on function public.can_see_thread(uuid) is 'A remark by id: as the content of its record or page.';

create or replace function public.can_see_message(p_message_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_thread(m.thread_id) from public.thread_messages m where m.id = p_message_id), false);
$$;
comment on function public.can_see_message(uuid) is 'A message: as its remark.';

-- Reactions go on people's messages that are still there (not on system lines or removed messages).
create or replace function public.can_react_to(p_message_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_thread(m.thread_id) from public.thread_messages m
    where m.id = p_message_id and m.kind = 'message' and m.removed_at is null), false);
$$;
comment on function public.can_react_to(uuid) is 'Reactions: a visible message from a person, not removed.';

-- Starting a remark: a note for everyone signed in; any other type for the raiser roles only.
create or replace function public.can_start_remark(p_type public.thread_type) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.current_person_id() is not null
                  and (p_type = 'note' or public.my_role() = any (threads.raiser_roles())), false);
$$;
comment on function public.can_start_remark(public.thread_type) is
  'Notes: everyone signed in. Other types (owner and reply-by): Founder, BH, DMH, OH, Head of Sales, TL, AM, HR.';

-- can_see_record (P1-T04 round 2): the public alias of private.can_read_record_content, security definer,
-- used by the reviews, attachments and alerts policies and by the app. P1-T04 left three record types to
-- this task ("'thread', 'page' and 'kpi' come with P1-T09", 02b_rls_helpers_more). This replaces the
-- alias with the same alias plus those three branches, each with content meaning; every other type,
-- 'alert' included, is P1-T04's content check unchanged, and this file copies none of its map. Same
-- signature, language, shape (definer, stable, search_path = public, pg_temp; 03_policy_shape_t04) and
-- grants (create or replace keeps them).
--   thread  can_see_thread: the content of the remark's record or page (its messages are the remark's
--           content). Used by attachments of remarks and by alerts about a remark (remark_overdue, P1-T13).
--   kpi     the scorecard's values (can_see_thread_record('kpi')).
--   page    refused: a page has no id. Page remarks are decided by can_see_page(page_key) inside
--           can_see_thread_record.
-- No branch reads a table whose select policy calls can_see_record (alerts, reviews, attachments):
-- can_see_thread reads public.threads, whose policies call can_see_thread_record, so nothing recurses.
-- A later migration that re-creates can_see_record must keep these three branches (02_visibility pins
-- them; 01_shape pins that the alias still delegates to the content check).
create or replace function public.can_see_record(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case p_record_type
    when 'thread' then public.can_see_thread(p_record_id)
    when 'kpi' then public.can_see_thread_record('kpi', p_record_id, null)
    when 'page' then false
    else private.can_read_record_content(p_record_type, p_record_id)
  end, false);
$$;
comment on function public.can_see_record(text, uuid) is
  'May I read this record''s content? Alias of private.can_read_record_content (definer, P1-T04), plus thread (as the remark''s record), kpi (the scorecard) and page (refused) from P1-T09. Used by the reviews, attachments and alerts policies.';

-- audit_log rows of the remark tables (P1-T09 round 2, security H-1). The audit trail keeps a remark's
-- text, its edits and its removed text (docs/03 §1 "the audit log keeps the text"), its record label and
-- the names of its files. P1-T04's rule (can_see_audit_row: the Founder every row) would hand the Founder
-- remarks whose record content they may not read: HR's remarks on a person record (HR only). So a row of
-- threads, thread_messages, thread_participants, message_reactions, or of attachments with record_type
-- 'thread', is readable only by a reader of that remark (can_see_thread), on top of can_see_audit_row
-- (the audit_log_select policy, Section H, asks both). The row's remark comes from the live row
-- (record_id), else from the audit row's own images; when neither names a remark, the answer is no (fail
-- closed). Rows of every other table, attachments of other record types included (P1-T04b, security
-- I-2), are not decided here: true.
create or replace function public.can_see_thread_audit_row(p_table_name text, p_record_id uuid, p_before jsonb,
                                                           p_after jsonb)
  returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_img jsonb := coalesce(p_after, p_before);
  v_key text;
  v_thread uuid;
  v_type text;
begin
  if p_table_name is null
     or p_table_name not in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments') then
    return true;
  end if;
  v_key := case p_table_name when 'threads' then 'id' when 'thread_messages' then 'thread_id'
                             when 'thread_participants' then 'thread_id' when 'message_reactions' then 'message_id'
                             else 'record_id' end;
  v_key := v_img ->> v_key;
  if v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_key := null;
  end if;
  case p_table_name
    when 'threads' then
      v_thread := coalesce(p_record_id, v_key::uuid);
    when 'thread_messages' then
      select m.thread_id into v_thread from public.thread_messages m where m.id = p_record_id;
      v_thread := coalesce(v_thread, v_key::uuid);
    when 'thread_participants' then
      v_thread := v_key::uuid;
    when 'message_reactions' then
      select m.thread_id into v_thread from public.thread_messages m where m.id = v_key::uuid;
    else  -- attachments
      select a.record_type, a.record_id into v_type, v_thread from public.attachments a where a.id = p_record_id;
      if not found then
        v_type := v_img ->> 'record_type';
        v_thread := v_key::uuid;
      end if;
      if v_type is distinct from 'thread' then
        return v_type is not null;  -- another record type: P1-T04's rule; no type at all: no
      end if;
  end case;
  return v_thread is not null and public.can_see_thread(v_thread);
end $$;
comment on function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb) is
  'audit_log: a row of a remark table (threads, thread_messages, thread_participants, message_reactions, attachments of a remark) only for a reader of that remark; other tables: true (P1-T09 round 2, H-1).';

-- =====================================================================================================
-- D. Visibility for someone else
-- =====================================================================================================
-- notify() must drop recipients who may not read the record's content (docs/03 §6 step 2), a mention of
-- someone who cannot read it is refused (§1, N13), and a default owner must be able to read what they
-- are given. Every helper above decides for current_person_id(), which comes from the JWT claims
-- (auth.uid()), so this function asks the same question as the other person: it puts that person's
-- auth user id in request.jwt.claims for one read and puts the caller's claims back. It writes nothing
-- while the claims are switched, so audit rows and created_by defaults never see the other person.
-- current_user stays the owner throughout, which is why the content check must decide from
-- current_person_id() in definer helpers and never from RLS (private.can_read_record_content).
--   * Same trust model as the API: whoever can run set_config can already set any claims; this adds no
--     new way in. Only the owner can execute it (Section M); the callers are definer functions here.
--   * A person never linked (auth_user_id null: has not signed in yet), exited, or past exit_on cannot be
--     evaluated or has no access: false. They are not told and cannot be mentioned or assigned.
--   * Switching rules (coordinator, after the P1-T09 draft):
--       - set_config(..., true) only: transaction-local, never session-wide;
--       - the claims put on are built new and hold only the person's sub and role 'authenticated'. They
--         never copy the caller's claims: P1-T06r's current_person_id() accepts a session_id claim only
--         for a live auth.sessions row of that same user, so a copied session_id would make every
--         recipient read nothing and notifications would drop silently (08_claims #13 to #15);
--       - the caller's claims are put back before returning, on every path: after the read, and in an
--         exception handler that restores them and re-raises (the block's subtransaction rollback has
--         already undone both settings; the handler sets them again explicitly). After the restore the
--         function checks that both settings hold the caller's values and raises if not;
--       - it is called only with people this file computed, never with a person an API caller named:
--         notify() recipients (raiser, owner, watchers, the owner's manager, and mentions the guard
--         has already proved readers), default_owner, the escalation manager, and record_readers, which
--         walks everyone with access. 01_shape pins these call sites.
--   * Record types: those of can_see_thread_record, plus 'thread' (can_see_thread). Anything else is
--     false, so notify() drops every recipient. A later task that notifies about another record type adds
--     it to the content check with an equality test (02_visibility shows how).
create or replace function threads.person_sees(p_person uuid, p_record_type text, p_record_id uuid,
                                              p_page_key text)
  returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_auth uuid;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_ok boolean;
begin
  if p_person is null or p_record_type is null then
    return false;
  end if;
  select p.auth_user_id into v_auth from public.people p where p.id = p_person;
  if v_auth is null then
    return false;
  end if;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_auth, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_auth::text, true);
    v_ok := public.current_person_id() = p_person
            and case when p_record_type = 'thread' then public.can_see_thread(p_record_id)
                     else public.can_see_thread_record(p_record_type, p_record_id, p_page_key) end;
  exception when others then
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    raise;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  if current_setting('request.jwt.claims', true) is distinct from coalesce(v_claims, '')
     or current_setting('request.jwt.claim.sub', true) is distinct from coalesce(v_sub, '') then
    raise exception using errcode = 'XX000', message = 'threads.person_sees: the caller''s claims were not restored';
  end if;
  return coalesce(v_ok, false);
end $$;

comment on function threads.person_sees(uuid, text, uuid, text) is
  'Can that person see the record or page (as can_see_thread_record would answer for them)? Owner only.';

-- Everyone who can read the record or page, among the people with access (a linked login, not exited).
-- The people evaluated are computed here, the same list whoever asks and whatever they ask about, so no
-- API caller chooses whose claims are put on (coordinator rule). The N13 checks (thread_mention_check,
-- thread_people_check and, through them, the mention and owner guards) answer by membership in this list.
-- Cost: one person_sees per person with access; measured in the P1-T09 report.
create or replace function threads.record_readers(p_record_type text, p_record_id uuid, p_page_key text)
  returns uuid[]
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_readers uuid[] := '{}';
  r uuid;
begin
  for r in
    select p.id from public.people p
    where p.auth_user_id is not null and auth_hooks.person_has_access(p.id)
    order by p.id
  loop
    if threads.person_sees(r, p_record_type, p_record_id, p_page_key) then
      v_readers := v_readers || r;
    end if;
  end loop;
  return v_readers;
end $$;
comment on function threads.record_readers(text, uuid, text) is
  'Everyone with access who can read the record or page, each evaluated as themself. Owner only.';

-- =====================================================================================================
-- E. Record facts, page owners, reply-by
-- =====================================================================================================
create or replace function threads.person_name(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p.display_name, p.full_name) from public.people p where p.id = p_person;
$$;

-- The page owner from settings.page_owners (docs/03 §2): 'department_lead' is the lead of the page's
-- department, else the head of its unit; a role name (sales_head, hr, talent, ops, bh, founder) is the
-- one person with access who holds that role. No one, or more than one, gives null: the writer picks.
create or replace function threads.page_owner(p_page_key text) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_rule text;
  v_dept text;
  v_role public.app_role;
  v_owner uuid;
  v_n int;
begin
  select s.value ->> p_page_key into v_rule from public.settings s where s.key = 'page_owners';
  if v_rule is null then
    return null;
  end if;
  if v_rule = 'department_lead' then
    select pg.lead_department into v_dept from threads.pages() pg where pg.page_key = p_page_key;
    select coalesce(d.lead_person_id, u.head_person_id) into v_owner
    from public.departments d left join public.business_units u on u.id = d.unit_id
    where d.code = v_dept;
  else
    v_role := case v_rule
      when 'sales_head' then 'sales_head' when 'hr' then 'hr' when 'talent' then 'talent'
      when 'ops' then 'operations_head' when 'bh' then 'business_head' when 'founder' then 'founder'
    end::public.app_role;
    if v_role is null then
      return null;
    end if;
    select count(*)::int, min(p.id::text)::uuid into v_n, v_owner
    from public.people p where p.role = v_role and auth_hooks.person_has_access(p.id);
    if v_n <> 1 then
      return null;
    end if;
  end if;
  if v_owner is null or not auth_hooks.person_has_access(v_owner) then
    return null;
  end if;
  return v_owner;
end $$;

-- What the system fills on a remark (spec: record_label, brand_id, department_id are filled by sys), the
-- record's owner (docs/03 §3: the default owner), and the page a notification opens (link_path; the
-- routes are web/src/app/(app) in FILE_STRUCTURE.md). o_found is false for an unknown record.
create or replace function threads.record_facts(p_record_type text, p_record_id uuid, p_page_key text,
  p_anchor text, out o_found boolean, out o_label text, out o_brand_id uuid, out o_department_id uuid,
  out o_owner_id uuid, out o_link_path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_kpi text := substring(p_anchor from '^kpi:(.+)$');
  v_scope text;
begin
  o_found := false;
  if p_record_type = 'page' then
    if p_record_id is null then
      select true, pg.label, d.id, threads.page_owner(pg.page_key), pg.link_path
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from threads.pages() pg left join public.departments d on d.code = pg.lead_department
      where pg.page_key = p_page_key;
    end if;
  elsif p_record_type = 'brand' then
    select true, b.name, b.id, b.account_manager_id, '/brands/' || b.slug
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.brands b where b.id = p_record_id;
  elsif p_record_type = 'task' then
    select true, t.key || ' · ' || t.title, t.brand_id, t.department_id, t.assignee_id, '/tasks/' || t.key
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.tasks t where t.id = p_record_id;
  elsif p_record_type = 'opportunity' then
    select true, o.company_name, o.brand_id, o.owner_id, '/sales/' || o.code
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.opportunities o where o.id = p_record_id;
  elsif p_record_type = 'invoice' then
    select true, coalesce(i.number, 'Invoice') || ' · ' || b.name, i.brand_id, '/billing'
      into o_found, o_label, o_brand_id, o_link_path
    from public.invoices i join public.brands b on b.id = i.brand_id where i.id = p_record_id;
  elsif p_record_type = 'ad_account' then
    select true, a.name, a.brand_id, d.id, a.owner_id, '/agency/ads'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.ad_accounts a left join public.departments d on d.code = 'performance_ads' where a.id = p_record_id;
  elsif p_record_type = 'content_item' then
    select true, c.title, c.brand_id, d.id, c.owner_id, '/agency/content'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.content_items c left join public.departments d on d.code = 'social_media' where c.id = p_record_id;
  elsif p_record_type = 'studio_item' then
    select true, s.title, s.brand_id, d.id, s.owner_id, '/studio'
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.studio_items s left join public.departments d on d.code = 'studio' where s.id = p_record_id;
  elsif p_record_type = 'project' then
    select true, p.name, p.brand_id, p.department_id, p.owner_id, '/projects/' || p.code
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.projects p where p.id = p_record_id;
  elsif p_record_type = 'meeting' then
    select true, m.title, m.brand_id, m.organizer_id, '/calendar'
      into o_found, o_label, o_brand_id, o_owner_id, o_link_path
    from public.meetings m where m.id = p_record_id;
  elsif p_record_type = 'person' then
    -- No default owner for a remark about a person: the writer picks.
    select true, coalesce(p.display_name, p.full_name), p.department_id, '/people/' || p.id
      into o_found, o_label, o_department_id, o_link_path
    from public.people p where p.id = p_record_id;
  elsif p_record_type = 'kpi' then
    v_scope := threads.kpi_scope_type(p_record_id);
    -- The KPI page is /kpis/<code> (FILE_STRUCTURE); the scorecard is the remark's record_id, which the
    -- RemarkWindow reads from the remark itself (?thread=).
    if v_scope = 'person' then
      select true, coalesce(k.name, 'KPI') || ' · ' || coalesce(p.display_name, p.full_name), p.department_id, p.id,
             '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from public.people p left join public.kpi_definitions k on k.code = v_kpi where p.id = p_record_id;
    elsif v_scope = 'department' then
      select true, coalesce(k.name, 'KPI') || ' · ' || d.name, d.id, d.lead_person_id, '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_department_id, o_owner_id, o_link_path
      from public.departments d left join public.kpi_definitions k on k.code = v_kpi where d.id = p_record_id;
    elsif v_scope = 'unit' then
      select true, coalesce(k.name, 'KPI') || ' · ' || u.name, u.head_person_id, '/kpis/' || coalesce(k.code, '')
        into o_found, o_label, o_owner_id, o_link_path
      from public.business_units u left join public.kpi_definitions k on k.code = v_kpi where u.id = p_record_id;
    end if;
  elsif p_record_type = 'alert' then
    select true, a.title, a.brand_id, a.department_id, a.owner_id, a.link_path
      into o_found, o_label, o_brand_id, o_department_id, o_owner_id, o_link_path
    from public.alerts a where a.id = p_record_id;
  end if;
  o_found := coalesce(o_found, false);
end $$;

-- The default owner (docs/03 §3 step 2), kept only if they have access and can see the record.
create or replace function threads.default_owner(p_record_type text, p_record_id uuid, p_page_key text,
                                                 p_anchor text)
  returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := (threads.record_facts(p_record_type, p_record_id, p_page_key, p_anchor)).o_owner_id;
begin
  if v_owner is not null and auth_hooks.person_has_access(v_owner)
     and threads.person_sees(v_owner, p_record_type, p_record_id, p_page_key) then
    return v_owner;
  end if;
  return null;
end $$;

-- The default reply-by (docs/03 §1 Thread types), skipping holidays and the owner's non-working days
-- (G-09: only through the work.* helpers). Notes have none.
create or replace function threads.default_due(p_type public.thread_type, p_owner uuid) returns timestamptz
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_type in ('instruction', 'question') then
      work.working_day_end(work.add_working_days(work.local_date(now()), 1, p_owner))
    when p_type in ('feedback', 'decision') then
      work.working_day_end(work.add_working_days(work.local_date(now()), 2, p_owner))
    when p_type = 'escalation' then work.add_working_hours(now(), 4, p_owner)
  end;
$$;

-- =====================================================================================================
-- F. notify()
-- =====================================================================================================
-- docs/03 §6 Fan-out. One row per recipient in notifications, which the bell, toasts and badges receive
-- through Realtime (11_realtime). Called by this file's triggers and by later tasks (alert engine
-- P1-T13, task and access triggers, delegation routing P1-T17); executable by the owner only.
--   1. drops the actor and repeats;
--   2. drops recipients who may not read the content of what the notification is about
--      (threads.person_sees, the same dispatcher as the thread policies): the remark's record or page
--      when p_thread_id is given; the alert (owner rule) when p_alert_id is given; otherwise
--      p_record_type / p_record_id / p_page_key (docs/03 §6 "cannot see the record"). The title and the
--      preview carry the record's label and the message, so this is what keeps them from leaking;
--   3. drops replies to a remark the recipient muted (kinds that can be muted, reasons reply and watching);
--   4. groups (p_group_base): the newest group of the same base for this recipient, if its last row is
--      under 10 minutes old, else a new group (docs/03 §4 Grouping, N5);
--   5. inserts. The priority is p_priority, else the kind's default.
-- Returns the number of rows inserted.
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
  v_n int := 0;
  r uuid;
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
    v_type := 'alert';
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
  end loop;
  return v_n;
end $$;
comment on function threads.notify(text, text, uuid[], uuid, text, text, text, text, text, uuid, text, uuid, uuid, public.notif_priority, text) is
  'docs/03 §6 fan-out: drop the actor, drop who cannot see, group, insert one notification per recipient. Owner only.';

-- =====================================================================================================
-- G. Status rules, participants and fan-out
-- =====================================================================================================

-- Participant roles only move forward (raiser > assignee > mentioned, watcher): a mentioned person who
-- replies becomes a watcher (docs/03 §1: mentioned people get later replies only once they reply), and a
-- mentioned person or watcher made owner becomes the assignee. Nothing is written when nothing changes.
create or replace function threads.add_participant(p_thread_id uuid, p_person uuid,
                                                   p_role public.participant_role)
  returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.thread_participants as tp (thread_id, person_id, role)
  values (p_thread_id, p_person, p_role)
  on conflict (thread_id, person_id) do update
    set role = excluded.role
    where (excluded.role = 'assignee' and tp.role in ('mentioned', 'watcher'))
       or (excluded.role = 'watcher' and tp.role = 'mentioned');
$$;

-- ---- threads: before insert (worker) -----------------------------------------------------------------
-- Checks the record, fills what the system owns, and the defaults of docs/03 §3: owner = the record's
-- owner (if they can see it), reply-by from the type, escalation urgent and escalated at once. A note
-- never has an owner, a reply-by or a priority other than normal.
create or replace function threads.fill_thread_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  f record;
  v_code text;
begin
  if new.record_type is null or not (new.record_type = any (threads.record_types())) then
    raise exception using errcode = '22023',
      message = format('A remark cannot be started on a %s (docs/03 §1)', coalesce(new.record_type, 'record of no type'));
  end if;
  if new.page_key is null or new.page_key !~ '^[a-z0-9][a-z0-9_.:-]{0,119}$' then
    raise exception using errcode = '22023',
      message = 'A remark needs the page it opens on, for example sales or brand:demo-foods (docs/03 §1)';
  end if;
  if new.anchor is not null and new.anchor !~ '^[a-z_]{1,30}:[A-Za-z0-9_.:-]{1,120}$' then
    raise exception using errcode = '22023',
      message = 'An anchor looks like kpi:<code>, row:<id> or sow_item:<id> (docs/03 §1)';
  end if;
  if new.record_type = 'page' and new.record_id is not null then
    raise exception using errcode = '22023', message = 'A page remark has no record id (docs/03 §1)';
  end if;
  if new.record_type = 'kpi' then
    v_code := substring(new.anchor from '^kpi:(.+)$');
    if v_code is null or not exists (select 1 from public.kpi_definitions k where k.code = v_code) then
      raise exception using errcode = '22023', message = 'A KPI remark needs the anchor kpi:<code> of a known KPI (docs/03 §2)';
    end if;
  end if;
  select * into f from threads.record_facts(new.record_type, new.record_id, new.page_key, new.anchor);
  -- One message for "no such record" and "a record you cannot see", so ids cannot be probed.
  if not f.o_found
     or (public.current_person_id() is not null
         and not public.can_see_thread_record(new.record_type, new.record_id, new.page_key)) then
    raise exception using errcode = '42501', message = 'You cannot start a remark on this record (docs/03 §1)';
  end if;
  new.record_label := left(coalesce(f.o_label, new.record_type), 200);
  new.brand_id := f.o_brand_id;
  new.department_id := f.o_department_id;
  new.status := 'open';
  new.resolved_by := null;
  new.resolved_at := null;
  new.last_message_at := null;
  new.message_count := 0;
  new.escalated_at := null;
  if new.type = 'note' then
    new.assignee_id := null;
    new.due_at := null;
    new.priority := 'normal';
  else
    if new.assignee_id is null then
      new.assignee_id := threads.default_owner(new.record_type, new.record_id, new.page_key, new.anchor);
    end if;
    if new.due_at is null then
      new.due_at := threads.default_due(new.type, new.assignee_id);
    end if;
    new.priority := coalesce(new.priority, 'normal');
    if new.type = 'escalation' then
      new.priority := 'urgent';
      new.escalated_at := now();
    end if;
  end if;
  return new;
end $$;

-- ---- threads: before update (worker) -----------------------------------------------------------------
-- The record, page, anchor, label and type never change. Resolving stamps who and when; leaving resolved
-- clears them. A status or owner change moves the remark up the lists (last_message_at).
create or replace function threads.fill_thread_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.record_type, new.record_id, new.page_key, new.anchor, new.record_label, new.brand_id,
      new.department_id, new.type)
     is distinct from (old.record_type, old.record_id, old.page_key, old.anchor, old.record_label, old.brand_id,
                       old.department_id, old.type) then
    raise exception using errcode = '42501',
      message = 'The record, page, anchor, label and type of a remark never change (docs/03 §1)';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'resolved' then
      new.resolved_at := now();
      new.resolved_by := public.current_person_id();
    elsif old.status = 'resolved' then
      new.resolved_at := null;
      new.resolved_by := null;
    end if;
    new.last_message_at := now();
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    new.last_message_at := now();
  end if;
  return new;
end $$;

-- ---- threads: guard (invoker) ------------------------------------------------------------------------
-- Who may do what (docs/03 §1 Status flow and Who can resolve; §2 Who reads and writes):
--   start a typed remark   raiser roles (can_start_remark); its owner must be able to see the record
--   done_check             the owner (assignee), from open, answered or reopened
--   resolved               the raiser or a manager of the record's owner, from open, answered, done_check or
--                          reopened (round 2, security L-2: a remark anyone in it reopened can be closed
--                          again by those who may resolve it, not only after the owner acts)
--   reopened               anyone in the remark, from resolved (docs/03 §1 "anyone in the thread reopens");
--                          the raiser, from done_check ("not done")
--   cancelled              the raiser, from open
--   owner, reply-by, priority  the raiser (raiser roles), a manager of the current owner, top
-- open <-> answered happen only through replies (the message worker). thread_rights() holds the rules
-- and is what the UI reads to show the buttons.
create or replace function private.guard_thread_write() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  r record;
  v_ok boolean;
  v_name text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.can_see_thread_record(new.record_type, new.record_id, new.page_key) then
      return new;  -- refused by the insert policy
    end if;
    if not public.can_start_remark(new.type) then
      raise exception using errcode = '42501',
        message = 'Only the Founder, the Business Head, a unit head, the Head of Sales, a Team Lead, an Account Manager or HR can start a remark with an owner and a reply-by. Start a note instead (docs/03 §2)';
    end if;
    if new.type <> 'note' and new.assignee_id is null then
      raise exception using errcode = '22023', message = 'Pick who this remark is for (docs/03 §3)';
    end if;
    if new.assignee_id is not null then
      -- Fail closed: no answer counts as "cannot see".
      select coalesce(bool_or(c.can_see), false), max(c.display_name) into v_ok, v_name
      from public.thread_mention_check(new.record_type, new.record_id, new.page_key, array[new.assignee_id]) c;
      if not v_ok then
        raise exception using errcode = '42501',
          message = format('%s can''t see this record (docs/03 §1)', coalesce(v_name, 'That person'));
      end if;
    end if;
    if new.due_at is not null and new.due_at < now() then
      raise exception using errcode = '22023', message = 'The reply-by time is in the past (docs/03 §3)';
    end if;
    return new;
  end if;

  select * into r from public.thread_rights(old.id);
  if not found then
    return new;  -- the update policy refuses rows the caller cannot see
  end if;
  if new.status is distinct from old.status then
    if not ((new.status = 'done_check' and old.status in ('open', 'answered', 'reopened') and r.can_mark_done)
         or (new.status = 'resolved' and old.status in ('open', 'answered', 'done_check', 'reopened') and r.can_resolve)
         or (new.status = 'reopened' and old.status in ('resolved', 'done_check') and r.can_reopen)
         or (new.status = 'cancelled' and old.status = 'open' and r.can_cancel)) then
      raise exception using errcode = '42501',
        message = format('You cannot move this remark from %s to %s (docs/03 §1)', old.status, new.status);
    end if;
  end if;
  if (new.assignee_id, new.due_at, new.priority) is distinct from (old.assignee_id, old.due_at, old.priority) then
    if old.type = 'note' then
      raise exception using errcode = '22023', message = 'A note has no owner, reply-by or priority (docs/03 §1)';
    end if;
    if not r.can_reassign then
      raise exception using errcode = '42501',
        message = 'Only the person who raised it, a manager of its owner, the Founder or the Business Head can change the owner, reply-by or priority (docs/03 §1)';
    end if;
    if new.assignee_id is null then
      raise exception using errcode = '22023', message = 'Pick who this remark is for (docs/03 §3)';
    end if;
    if new.assignee_id is distinct from old.assignee_id then
      select coalesce(bool_or(c.can_see), false), max(c.display_name) into v_ok, v_name
      from public.thread_people_check(old.id, array[new.assignee_id]) c;
      if not v_ok then
        raise exception using errcode = '42501',
          message = format('%s can''t see this record (docs/03 §1)', coalesce(v_name, 'That person'));
      end if;
    end if;
    if new.due_at is distinct from old.due_at and (new.due_at is null or new.due_at < now()) then
      raise exception using errcode = '22023', message = 'The reply-by time must be in the future (docs/03 §3)';
    end if;
    if old.type = 'escalation' and new.priority is distinct from 'urgent' then
      raise exception using errcode = '22023', message = 'An escalation is always urgent (docs/03 §3)';
    end if;
  end if;
  return new;
end $$;

-- ---- threads: after insert (worker) ------------------------------------------------------------------
-- The raiser (the signed-in person; none for rows written by jobs or by hand) and the owner join. An
-- escalation pulls in the owner's manager at once (docs/03 §1: managers come in only through escalation),
-- if the manager can see the record. Nobody is told yet: the first message does that.
create or replace function threads.after_thread_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_manager uuid;
begin
  if v_me is not null then
    perform threads.add_participant(new.id, v_me, 'raiser');
  end if;
  if new.assignee_id is not null then
    perform threads.add_participant(new.id, new.assignee_id, 'assignee');
    if new.type = 'escalation' then
      select p.manager_id into v_manager from public.people p where p.id = new.assignee_id;
      if v_manager is not null and v_manager is distinct from v_me and auth_hooks.person_has_access(v_manager)
         and threads.person_sees(v_manager, new.record_type, new.record_id, new.page_key) then
        perform threads.add_participant(new.id, v_manager, 'watcher');
      end if;
    end if;
  end if;
  return null;
end $$;

-- ---- threads: after update (worker) ------------------------------------------------------------------
-- A new owner joins as assignee (the old one stays as a watcher) and is told. done_check, resolved,
-- reopened and cancelled each leave a system line and tell (docs/03 §1 Participants):
--   done_check -> the raiser; resolved and reopened -> the owner, and the raiser if someone else did it;
--   cancelled -> the owner. Notes tell nobody (they notify only on @mention).
-- A resolve with nobody signed in is the hourly auto-resolve (Section J): its line says so (N7).
create or replace function threads.after_thread_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := public.current_person_id();
  v_raiser uuid;
  v_author uuid;
  v_actor_name text;
  v_link text;
  v_query text := 'thread=' || new.id;
  v_auto boolean;
  v_text text;
  v_kind text;
begin
  if new.assignee_id is not distinct from old.assignee_id and new.status is not distinct from old.status then
    return null;
  end if;
  select tp.person_id into v_raiser from public.thread_participants tp
  where tp.thread_id = new.id and tp.role = 'raiser';
  v_author := coalesce(v_actor, v_raiser, new.assignee_id);
  v_actor_name := coalesce(threads.person_name(v_actor), 'Kiganto OS');
  v_link := (threads.record_facts(new.record_type, new.record_id, new.page_key, new.anchor)).o_link_path;

  if new.assignee_id is distinct from old.assignee_id then
    if old.assignee_id is not null then
      update public.thread_participants set role = 'watcher'
      where thread_id = new.id and person_id = old.assignee_id and role = 'assignee';
    end if;
    if new.assignee_id is not null then
      perform threads.add_participant(new.id, new.assignee_id, 'assignee');
      if v_author is not null then
        insert into public.thread_messages (thread_id, author_id, body, kind, system_event)
        values (new.id, v_author,
                format('%s made %s the owner.', v_actor_name, coalesce(threads.person_name(new.assignee_id), 'someone')),
                'system', 'assigned');
      end if;
      if new.type <> 'note' then
        v_kind := case when new.type = 'escalation' then 'remark_escalation' else 'remark_assigned' end;
        perform threads.notify(v_kind, case when new.type = 'escalation' then 'escalated' else 'assigned' end,
          array[new.assignee_id], v_actor,
          format('%s assigned you %s on %s', v_actor_name, threads.type_phrase(new.type), new.record_label), null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
      end if;
    end if;
  end if;

  if new.status is distinct from old.status and new.status in ('done_check', 'resolved', 'reopened', 'cancelled') then
    v_auto := v_actor is null and old.status = 'done_check' and new.status = 'resolved';
    v_text := case
      when new.status = 'done_check' then
        format('%s marked this done. %s, please check it.', v_actor_name, coalesce(threads.person_name(v_raiser), 'Raiser'))
      when v_auto then
        'Resolved automatically: no reply from the person who raised it for 3 working days after it was marked done.'
      when new.status = 'resolved' then format('%s resolved this.', v_actor_name)
      when new.status = 'reopened' then format('%s reopened this.', v_actor_name)
      else format('%s cancelled this.', v_actor_name)
    end;
    if v_author is not null then
      insert into public.thread_messages (thread_id, author_id, body, kind, system_event)
      values (new.id, v_author, v_text, 'system', new.status::text);
    end if;
    if new.type <> 'note' then
      if new.status = 'done_check' then
        perform threads.notify('remark_done_check', 'reply', array[v_raiser], v_actor,
          format('%s marked your remark on %s done; please check', v_actor_name, new.record_label), null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
      elsif new.status = 'resolved' then
        perform threads.notify('remark_resolved', 'assigned', array[new.assignee_id], v_actor,
          case when v_auto then format('The remark on %s was resolved automatically', new.record_label)
               else format('%s resolved the remark on %s', v_actor_name, new.record_label) end, null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
        perform threads.notify('remark_resolved', 'reply', array[v_raiser], v_actor,
          case when v_auto then format('Your remark on %s was resolved automatically', new.record_label)
               else format('%s resolved your remark on %s', v_actor_name, new.record_label) end, null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
      elsif new.status = 'reopened' then
        perform threads.notify('remark_reopened', 'assigned', array[new.assignee_id], v_actor,
          format('%s reopened the remark on %s', v_actor_name, new.record_label), null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
        perform threads.notify('remark_reopened', 'reply', array[v_raiser], v_actor,
          format('%s reopened your remark on %s', v_actor_name, new.record_label), null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
      else
        perform threads.notify('remark_resolved', 'assigned', array[new.assignee_id], v_actor,
          format('%s cancelled the remark on %s', v_actor_name, new.record_label), null,
          v_link, v_query, new.record_type, new.record_id, new.page_key, new.id);
      end if;
    end if;
  end if;
  return null;
end $$;

-- ---- thread_messages: guard (invoker) ----------------------------------------------------------------
-- A person writes plain messages only (system lines come from status changes), on a remark that is still
-- open, done-check or reopened. Mentions: everyone mentioned must be able to see the record, or the
-- message is refused with "X can't see this record" (docs/03 §1, N13). Attachments: up to 3, each
-- {name, url} with an https link or {name, path} of a file already attached to this remark (docs/03 §2).
-- Edits keep the first original_body and are refused once the remark is resolved or cancelled (round 2,
-- security I-5); removal leaves an empty body ("message removed" in the UI) and the audit log keeps the
-- text (docs/03 §1 "Nothing is deleted").
create or replace function private.guard_message_write() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  t record;
  v_bad text;
  a jsonb;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.author_id := coalesce(new.author_id, public.current_person_id());
    new.kind := coalesce(new.kind, 'message');
    if new.kind <> 'message' or new.system_event is not null or new.edited_at is not null
       or new.original_body is not null or new.removed_at is not null then
      raise exception using errcode = '42501',
        message = 'Only plain messages can be written; status lines come from status changes (docs/03 §1)';
    end if;
    select th.record_type, th.record_id, th.page_key, th.status into t
    from public.threads th where th.id = new.thread_id;
    if not found then
      return new;  -- refused by the insert policy
    end if;
    if t.status not in ('open', 'answered', 'done_check', 'reopened') then
      raise exception using errcode = '42501',
        message = 'This remark is resolved or cancelled. Reopen it, or start a new remark (docs/03 §1)';
    end if;
    new.body := btrim(coalesce(new.body, ''));
    if new.body = '' or length(new.body) > 4000 then
      raise exception using errcode = '22023', message = 'A message has 1 to 4,000 characters (docs/03 §2)';
    end if;
    new.mentions := array(select distinct m from unnest(coalesce(new.mentions, '{}'::uuid[])) m
                          where m is not null and m is distinct from new.author_id);
    if cardinality(new.mentions) = 0 then
      new.mentions := null;
    elsif cardinality(new.mentions) > 20 then
      raise exception using errcode = '22023', message = 'A message can mention up to 20 people';
    else
      -- Fail closed: someone the check does not answer for counts as "cannot see".
      select string_agg(coalesce(c.display_name, 'Someone'), ', ' order by c.display_name) into v_bad
      from unnest(new.mentions) m
      left join public.thread_people_check(new.thread_id, new.mentions) c on c.person_id = m
      where not coalesce(c.can_see, false);
      if v_bad is not null then
        raise exception using errcode = '42501', message = format('%s can''t see this record (docs/03 §1)', v_bad);
      end if;
    end if;
    if new.attachments is not null then
      if jsonb_typeof(new.attachments) <> 'array' or jsonb_array_length(new.attachments) > 3 then
        raise exception using errcode = '22023', message = 'A message has up to 3 attachments (docs/03 §2)';
      end if;
      for a in select e from jsonb_array_elements(new.attachments) e loop
        if jsonb_typeof(a) <> 'object'
           or coalesce(length(a ->> 'name'), 0) not between 1 and 200
           or exists (select 1 from jsonb_object_keys(a) k where k not in ('name', 'url', 'path'))
           or (a ? 'url') = (a ? 'path') then
          raise exception using errcode = '22023', message = 'Each attachment is {name, url} or {name, path} (docs/03 §2)';
        end if;
        if a ? 'url' and (coalesce(a ->> 'url', '') !~ '^https://[^[:space:]]+$' or length(a ->> 'url') > 2000) then
          raise exception using errcode = '22023', message = 'An attached link starts with https:// (docs/03 §2)';
        end if;
        -- A link into Supabase Storage (a signed, public or render URL) is a bearer link that outlives
        -- sign-out (P1-T06r security I-2): files are kept by path and signed when shown, briefly.
        if a ? 'url' and (a ->> 'url') ~* '/storage/v1/(object|render)/' then
          raise exception using errcode = '22023', message = 'Attach the file instead of a link to it (docs/03 §2)';
        end if;
        if a ? 'path' and not exists (select 1 from public.attachments x
                                      where x.record_type = 'thread' and x.record_id = new.thread_id
                                        and x.storage_path = a ->> 'path') then
          raise exception using errcode = '22023', message = 'Upload the file to this remark first (docs/03 §2)';
        end if;
      end loop;
    end if;
    return new;
  end if;

  -- UPDATE: the update policy lets only the author touch their own plain message.
  if old.removed_at is not null then
    raise exception using errcode = '42501', message = 'A removed message cannot be changed (docs/03 §1)';
  end if;
  if new.removed_at is not null then
    new.removed_at := now();
    new.body := '';
    new.original_body := null;
    new.attachments := null;
    new.edited_at := old.edited_at;
  elsif new.body is distinct from old.body then
    -- Once a remark is closed its messages stand as they were (P1-T09 round 2, security I-5): the author
    -- edits while it is open, answered, done-check or reopened. Removing stays possible (the audit log
    -- keeps the text).
    if exists (select 1 from public.threads th
               where th.id = old.thread_id and th.status in ('resolved', 'cancelled')) then
      raise exception using errcode = '42501',
        message = 'This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)';
    end if;
    new.body := btrim(coalesce(new.body, ''));
    if new.body = '' or length(new.body) > 4000 then
      raise exception using errcode = '22023', message = 'A message has 1 to 4,000 characters (docs/03 §2)';
    end if;
    new.original_body := coalesce(old.original_body, old.body);
    new.edited_at := now();
  end if;
  return new;
end $$;

-- ---- thread_messages: after insert (worker) ----------------------------------------------------------
-- Every plain message: the remark's counters, and the replying rules of docs/03 §1 Status flow (the
-- owner's reply moves open or reopened to answered, which stops the overdue clock; the raiser's reply
-- moves answered back to open; notes have no status rules).
-- Messages written by the signed-in person (not imports, fixtures or jobs) also:
--   * add the author as a watcher (a mentioned person who replies becomes one) and the mentioned people;
--   * tell people (docs/03 §1 Participants, §6). First message of a remark: the owner (remark_assigned,
--     or remark_escalation for an escalation, with the manager pulled in) - exactly one notification for
--     the owner and none for the actor (N4). Later messages: the raiser and the owner (reply), watchers
--     (watching), grouped per remark within 10 minutes (N5); notes tell nobody. Mentions: remark_mention,
--     except people already told about this message. System lines tell nobody here (the status worker
--     does).
create or replace function threads.after_message_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.threads;
  v_me uuid := public.current_person_id();
  v_first boolean;
  v_raiser uuid;
  v_status public.thread_status;
  v_mentions uuid[];
  v_told uuid[] := '{}';
  v_manager uuid;
  v_name text;
  v_link text;
  v_query text;
  v_preview text;
  v_group text;
begin
  if new.kind = 'system' then
    return null;
  end if;
  select * into t from public.threads th where th.id = new.thread_id for update;
  select tp.person_id into v_raiser from public.thread_participants tp
  where tp.thread_id = t.id and tp.role = 'raiser';
  -- The opening message is the remark's first message written by its raiser (or by anyone, for a remark
  -- with no raiser: a job's). A remark inserted without one (threads_insert allows it; start_thread writes
  -- both rows) is not opened by a reader or by its owner: a reader's first message is a reply, so no
  -- "assigned you" notice goes out in the reader's name, and the owner's first message is an owner reply
  -- (answered, the raiser is told). P1-T09 round 2, security L-1.
  v_first := coalesce(t.message_count, 0) = 0 and (v_raiser is null or new.author_id = v_raiser);
  v_status := t.status;
  if t.type <> 'note' then
    -- The opening message is the remark itself, never a reply: a remark its raiser owns (possible where only
    -- the raiser reads the record, as HR on a person) stays open after it (P1-T09 apply, 03_policies T4).
    if new.author_id = t.assignee_id and not v_first and t.status in ('open', 'reopened') then
      v_status := 'answered';
    elsif new.author_id = v_raiser and new.author_id is distinct from t.assignee_id and t.status = 'answered' then
      v_status := 'open';
    end if;
  end if;
  update public.threads
  set last_message_at = new.created_at, message_count = coalesce(message_count, 0) + 1, status = v_status
  where id = t.id;

  if v_me is null or v_me <> new.author_id then
    return null;
  end if;

  v_mentions := coalesce(new.mentions, '{}'::uuid[]);
  perform threads.add_participant(t.id, new.author_id, 'watcher');
  perform threads.add_participant(t.id, m, 'mentioned') from unnest(v_mentions) m;

  v_name := coalesce(threads.person_name(new.author_id), 'Someone');
  v_link := (threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_link_path;
  v_query := 'thread=' || t.id || '&msg=' || new.id;
  v_preview := left(new.body, 140);

  if v_first then
    if t.type <> 'note' and t.assignee_id is not null and t.assignee_id <> new.author_id then
      if t.type = 'escalation' then
        perform threads.notify('remark_escalation', 'escalated', array[t.assignee_id], new.author_id,
          format('%s raised an escalation to you on %s', v_name, t.record_label), v_preview,
          v_link, v_query, t.record_type, t.record_id, t.page_key, t.id);
        select p.manager_id into v_manager from public.people p where p.id = t.assignee_id;
        if v_manager is not null and exists (select 1 from public.thread_participants tp
                                             where tp.thread_id = t.id and tp.person_id = v_manager) then
          perform threads.notify('remark_escalation', 'escalated', array[v_manager], new.author_id,
            format('%s raised an escalation to %s on %s', v_name,
                   coalesce(threads.person_name(t.assignee_id), 'your report'), t.record_label), v_preview,
            v_link, v_query, t.record_type, t.record_id, t.page_key, t.id);
          v_told := v_told || v_manager;
        end if;
      else
        perform threads.notify('remark_assigned', 'assigned', array[t.assignee_id], new.author_id,
          format('%s assigned you %s on %s', v_name, threads.type_phrase(t.type), t.record_label), v_preview,
          v_link, v_query, t.record_type, t.record_id, t.page_key, t.id);
      end if;
      v_told := v_told || t.assignee_id;
    end if;
  elsif t.type <> 'note' then
    v_group := 'thread:' || t.id || ':reply';
    perform threads.notify('remark_reply', 'reply',
      array(select tp.person_id from public.thread_participants tp
            where tp.thread_id = t.id and tp.role in ('raiser', 'assignee')
              and tp.person_id <> new.author_id and not (tp.person_id = any (v_mentions))),
      new.author_id, format('%s replied on %s', v_name, t.record_label), v_preview,
      v_link, v_query, t.record_type, t.record_id, t.page_key, t.id, p_group_base => v_group);
    perform threads.notify('remark_reply', 'watching',
      array(select tp.person_id from public.thread_participants tp
            where tp.thread_id = t.id and tp.role = 'watcher'
              and tp.person_id <> new.author_id and not (tp.person_id = any (v_mentions))),
      new.author_id, format('%s replied on %s', v_name, t.record_label), v_preview,
      v_link, v_query, t.record_type, t.record_id, t.page_key, t.id, p_group_base => v_group);
  end if;

  perform threads.notify('remark_mention', 'mentioned',
    array(select m from unnest(v_mentions) m where not (m = any (v_told))),
    new.author_id, format('%s mentioned you on %s', v_name, t.record_label), v_preview,
    v_link, v_query, t.record_type, t.record_id, t.page_key, t.id);
  return null;
end $$;

-- ---- thread_messages: after update (worker) ----------------------------------------------------------
-- A removed message also leaves the previews of its notifications (the audit log keeps the text).
create or replace function threads.after_message_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.removed_at is not null and old.removed_at is null then
    update public.notifications set body = null
    where thread_id = new.thread_id and link_query = 'thread=' || new.thread_id || '&msg=' || new.id;
  end if;
  return null;
end $$;

-- ---- attachments: guard (invoker) --------------------------------------------------------------------
-- The attachments insert path (docs/07 §3 File upload): the browser uploads to the private bucket
-- 'attachments' (Section K checks the path and the remark), then inserts the attachments row. For a
-- signed-in insert, mime and size come from the stored object (spec: filled by sys), read under the
-- caller's storage RLS, so only their own upload is found. Nothing is refused here: the insert policy
-- refuses a missing, foreign or oversized object with 42501, like every other refusal on the table.
create or replace function private.guard_attachment_insert() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_meta jsonb;
begin
  if current_user <> 'authenticated' or new.record_type is distinct from 'thread' then
    return new;
  end if;
  select o.metadata into v_meta
  from storage.objects o
  where o.bucket_id = 'attachments' and o.name = new.storage_path and public.is_my_upload(o.owner_id);
  new.mime := left(v_meta ->> 'mimetype', 200);
  new.size_bytes := case when (v_meta ->> 'size') ~ '^[0-9]{1,15}$' then (v_meta ->> 'size')::bigint end;
  new.name := left(btrim(coalesce(new.name, '')), 200);
  return new;
end $$;

-- ---- the triggers ------------------------------------------------------------------------------------
-- BEFORE triggers fire in name order: the workers (10, 11) fill, then the guard (20) checks.
create trigger threads_10_fill_insert before insert on public.threads
  for each row execute function threads.fill_thread_insert();
create trigger threads_11_fill_update before update on public.threads
  for each row execute function threads.fill_thread_update();
create trigger threads_20_guard before insert or update on public.threads
  for each row execute function private.guard_thread_write();
create trigger threads_30_after_insert after insert on public.threads
  for each row execute function threads.after_thread_insert();
create trigger threads_31_after_update after update on public.threads
  for each row execute function threads.after_thread_update();
create trigger thread_messages_20_guard before insert or update on public.thread_messages
  for each row execute function private.guard_message_write();
create trigger thread_messages_30_after_insert after insert on public.thread_messages
  for each row execute function threads.after_message_insert();
create trigger thread_messages_31_after_update after update of removed_at on public.thread_messages
  for each row execute function threads.after_message_update();
create trigger attachments_20_guard before insert on public.attachments
  for each row execute function private.guard_attachment_insert();

-- =====================================================================================================
-- H. Policies (P1-T04's names kept: one select, one insert and one update policy per table, no delete)
-- =====================================================================================================
-- threads: read by whoever may read the content of the record or page (can_see_thread_record, from the
-- row's own columns: R5); start on such a record or page, typed remarks for the raiser roles only;
-- change (status, owner, reply-by, priority) on a readable remark, with the actor rules in
-- private.guard_thread_write.
alter policy threads_select on public.threads
  using ((select public.can_see_thread_record(record_type, record_id, page_key)));
alter policy threads_insert on public.threads
  with check ((select public.can_see_thread_record(record_type, record_id, page_key))
              and (select public.can_start_remark(type)));
alter policy threads_update on public.threads
  using ((select public.can_see_thread_record(record_type, record_id, page_key)))
  with check ((select public.can_see_thread_record(record_type, record_id, page_key)));

-- thread_messages: as the remark. Everyone who can read a remark can reply (docs/03 §2, N22), in their
-- own name, plain messages only; the author edits or removes their own.
alter policy thread_messages_select on public.thread_messages
  using ((select public.can_see_thread(thread_id)));
alter policy thread_messages_insert on public.thread_messages
  with check (author_id = (select public.current_person_id()) and kind = 'message' and system_event is null
              and (select public.can_see_thread(thread_id)));
alter policy thread_messages_update on public.thread_messages
  using (author_id = (select public.current_person_id()) and kind = 'message'
         and (select public.can_see_thread(thread_id)))
  with check (author_id = (select public.current_person_id()) and kind = 'message'
              and (select public.can_see_thread(thread_id)));

-- thread_participants: as the remark. A person adds only themself, as a watcher (Watch); the other roles
-- are written by the workers. Each person changes only their own read time and mute, on a remark they
-- can still read.
alter policy thread_participants_select on public.thread_participants
  using ((select public.can_see_thread(thread_id)));
alter policy thread_participants_insert on public.thread_participants
  with check (person_id = (select public.current_person_id()) and role = 'watcher'
              and (select public.can_see_thread(thread_id)));
alter policy thread_participants_update on public.thread_participants
  using (person_id = (select public.current_person_id()) and (select public.can_see_thread(thread_id)))
  with check (person_id = (select public.current_person_id()) and (select public.can_see_thread(thread_id)));

-- message_reactions: as the message; one's own reactions, of the three in the spec (ack, thumbs_up,
-- eyes), on a person's message that is still there. Nothing is deleted (G-02), so a reaction can be
-- changed but not taken back (see the report).
alter policy message_reactions_select on public.message_reactions
  using ((select public.can_see_message(message_id)));
alter policy message_reactions_insert on public.message_reactions
  with check (person_id = (select public.current_person_id()) and emoji in ('ack', 'thumbs_up', 'eyes')
              and (select public.can_react_to(message_id)));
alter policy message_reactions_update on public.message_reactions
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()) and emoji in ('ack', 'thumbs_up', 'eyes')
              and (select public.can_react_to(message_id)));

-- Column grants (P1-T04b's column guards may take these over): authenticated changes only
--   threads               status, assignee_id, due_at, priority (who may do what: guard_thread_write)
--   thread_messages       body, removed_at (edit and remove; guard_message_write fills the rest)
--   thread_participants   last_read_at, muted
--   message_reactions     emoji
revoke update on public.threads, public.thread_messages, public.thread_participants, public.message_reactions
  from authenticated;
grant update (status, assignee_id, due_at, priority) on public.threads to authenticated;
grant update (body, removed_at) on public.thread_messages to authenticated;
grant update (last_read_at, muted) on public.thread_participants to authenticated;
grant update (emoji) on public.message_reactions to authenticated;

-- notifications (P1-T09 round 2, security I-3): the recipient changes only their own inbox state. The
-- rest (kind, title, body, link, thread, group) is written by threads.notify() and the workers, which run
-- as the owner; a recipient who could rewrite link_query or body could step out of a removed message's
-- preview blanking. notifications_update (P1-T04) still limits rows to the recipient.
revoke update on public.notifications from authenticated;
grant update (read_at, seen_at, done_at, snoozed_until) on public.notifications to authenticated;

-- audit_log (P1-T09 round 2, security H-1): P1-T04's rule, and for the rows of the remark tables also a
-- reader of that remark (can_see_thread_audit_row, Section C). The table names are spelled out here so the
-- rows of every other table never call the remark check, and audit reads stay as fast as before.
alter policy audit_log_select on public.audit_log
  using ((select public.can_see_audit_row(table_name))
         and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants',
                                                     'message_reactions', 'attachments'])
              or (select public.can_see_thread_audit_row(table_name, record_id, before, after))));

-- =====================================================================================================
-- I. RPCs for the UI
-- =====================================================================================================

-- What the signed-in person may do on a remark (the buttons in the RemarkWindow; also the rules
-- guard_thread_write enforces). No row when they cannot read it.
--   resolver  the raiser, or a manager of the record's owner (docs/03 §1 Who can resolve); for a record
--             with no owner (a person, an invoice) the remark's owner stands in.
create or replace function public.thread_rights(p_thread_id uuid)
  returns table (is_raiser boolean, is_assignee boolean, is_participant boolean, can_reply boolean,
                 can_mark_done boolean, can_resolve boolean, can_reopen boolean, can_cancel boolean,
                 can_reassign boolean, can_watch boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  t public.threads;
  v_in boolean;
  v_raiser boolean;
  v_assignee boolean;
  v_owner uuid;
  v_open boolean;
  v_resolver boolean;
begin
  if v_me is null then
    return;
  end if;
  select * into t from public.threads th where th.id = p_thread_id;
  if not found or not public.can_see_thread_record(t.record_type, t.record_id, t.page_key) then
    return;
  end if;
  v_in := exists (select 1 from public.thread_participants tp where tp.thread_id = t.id and tp.person_id = v_me);
  v_raiser := exists (select 1 from public.thread_participants tp
                      where tp.thread_id = t.id and tp.person_id = v_me and tp.role = 'raiser');
  v_assignee := t.assignee_id is not distinct from v_me;
  v_owner := coalesce((threads.record_facts(t.record_type, t.record_id, t.page_key, t.anchor)).o_owner_id,
                      t.assignee_id);
  v_open := t.status in ('open', 'answered', 'done_check', 'reopened');
  v_resolver := v_raiser or (v_owner is not null and v_owner <> v_me and public.in_line_of(v_owner));
  return query select
    v_raiser,
    v_assignee,
    v_in,
    v_open,
    t.type <> 'note' and v_assignee and t.status in ('open', 'answered', 'reopened'),
    coalesce(v_resolver, false) and t.status in ('open', 'answered', 'done_check', 'reopened'),
    (t.status = 'resolved' and v_in) or (t.status = 'done_check' and v_raiser),
    v_raiser and t.status = 'open',
    v_open and t.type <> 'note'
      and (public.is_top()
           or (v_raiser and public.my_role() = any (threads.raiser_roles()))
           or (t.assignee_id is not null and t.assignee_id <> v_me and public.in_line_of(t.assignee_id))),
    not v_in;
end $$;
comment on function public.thread_rights(uuid) is
  'What the signed-in person may do on a remark (status moves, owner changes, watch). No row when they cannot read it.';

-- Badge counts for many records in one call (docs/03 §2, docs/07 §10: one RPC per page).
-- p_keys: a JSON array of {record_type, record_id, anchor, page_key}; at most 500.
--   anchor null   every remark on the record (any anchor); anchor set: only that anchor (a KPI tile).
--   page          record_type 'page', record_id null, page_key the page.
-- One row per distinct key, also when it has no remarks:
--   open_count     open, answered, done-check or reopened remarks the person can read
--   unread_for_me  remarks they are in with a message from someone else after their last read
--   overdue        a typed remark past its reply-by while open or reopened (docs/03 §1)
--   escalation     an escalation that is not closed (the badge's "!" is overdue or escalation)
-- The same reading rule as threads_select, checked once per key (can_see_thread_record) rather than per
-- remark: 50 keys in under 50 ms on the seed (Section L indexes; measured in 07_badges.test.sql).
create or replace function public.thread_badges_for(p_keys jsonb)
  returns table (record_type text, record_id uuid, anchor text, page_key text, open_count int,
                 unread_for_me int, overdue boolean, escalation boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_me uuid := public.current_person_id();
begin
  if v_me is null or p_keys is null or jsonb_typeof(p_keys) <> 'array' then
    return;
  end if;
  if jsonb_array_length(p_keys) > 500 then
    raise exception using errcode = '22023', message = 'thread_badges_for: at most 500 keys per call';
  end if;
  return query
  with k as materialized (
    select distinct x.record_type as k_type, x.record_id as k_id, x.anchor as k_anchor, x.page_key as k_page
    from jsonb_to_recordset(p_keys) as x(record_type text, record_id uuid, anchor text, page_key text)
    where x.record_type is not null
  ),
  -- Visibility is checked once per key, and only for keys that have a remark: a key without one
  -- returns zeros whoever asks, so most keys of a page cost one index probe.
  kv as materialized (
    select k.*,
           exists (select 1 from public.threads th
                   where th.record_type = k.k_type and th.status <> 'cancelled'
                     and ((k.k_type <> 'page' and th.record_id = k.k_id)
                          or (k.k_type = 'page' and th.record_id is null and th.page_key = k.k_page))
                     and (k.k_anchor is null or th.anchor = k.k_anchor))
           and public.can_see_thread_record(k.k_type, k.k_id, k.k_page) as visible
    from k
  ),
  t as (
    select kv.k_type, kv.k_id, kv.k_anchor, kv.k_page, th.id as t_id, th.status as t_status,
           th.type as t_kind, th.due_at as t_due, tp.last_read_at as t_read, tp.person_id is not null as t_mine
    from kv
    join public.threads th
      on th.record_type = kv.k_type
     and ((kv.k_type <> 'page' and th.record_id = kv.k_id)
          or (kv.k_type = 'page' and th.record_id is null and th.page_key = kv.k_page))
     and (kv.k_anchor is null or th.anchor = kv.k_anchor)
    left join public.thread_participants tp on tp.thread_id = th.id and tp.person_id = v_me
    where kv.visible and th.status <> 'cancelled'
  )
  select kv.k_type, kv.k_id, kv.k_anchor, kv.k_page,
         (count(t.t_id) filter (where t.t_status in ('open', 'answered', 'done_check', 'reopened')))::int,
         (count(t.t_id) filter (where t.t_mine and exists (
            select 1 from public.thread_messages m
            where m.thread_id = t.t_id and m.author_id <> v_me
              and m.created_at > coalesce(t.t_read, '-infinity'::timestamptz))))::int,
         coalesce(bool_or(t.t_kind <> 'note' and t.t_status in ('open', 'reopened') and t.t_due < now()), false),
         coalesce(bool_or(t.t_kind = 'escalation' and t.t_status in ('open', 'answered', 'done_check', 'reopened')), false)
  from kv
  left join t on t.k_type = kv.k_type and t.k_id is not distinct from kv.k_id
             and t.k_anchor is not distinct from kv.k_anchor and t.k_page is not distinct from kv.k_page
  group by kv.k_type, kv.k_id, kv.k_anchor, kv.k_page;
end $$;
comment on function public.thread_badges_for(jsonb) is
  'Badge counts (open, unread for me, overdue, escalation) for up to 500 record keys in one call (docs/03 §2).';

-- New remark composer defaults (docs/03 §3): owner, reply-by and priority for a type, and whether the
-- signed-in person may start that type. No row when they cannot see the record or page.
create or replace function public.thread_defaults(p_record_type text, p_record_id uuid, p_page_key text,
                                                  p_anchor text, p_type public.thread_type)
  returns table (assignee_id uuid, assignee_name text, due_at timestamptz, priority public.priority,
                 can_start boolean)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
begin
  if p_type is null or not public.can_see_thread_record(p_record_type, p_record_id, p_page_key) then
    return;
  end if;
  if p_type <> 'note' then
    v_owner := threads.default_owner(p_record_type, p_record_id, p_page_key, p_anchor);
  end if;
  return query select
    v_owner,
    threads.person_name(v_owner),
    case when p_type <> 'note' then threads.default_due(p_type, v_owner) end,
    (case when p_type = 'escalation' then 'urgent' else 'normal' end)::public.priority,
    public.can_start_remark(p_type);
end $$;
comment on function public.thread_defaults(text, uuid, text, text, public.thread_type) is
  'New remark defaults: owner (record or page owner, if they can see it), reply-by, priority, may I start it.';

-- Who among these people can see the record or page (the composer's @mention and owner pickers, N13).
-- Answers only for a record the signed-in person can see; at most 50 people. Unknown ids, people without
-- access and people never signed in come back as can_see false. The answer is membership in
-- threads.record_readers: nobody named here is evaluated as themself.
create or replace function public.thread_mention_check(p_record_type text, p_record_id uuid, p_page_key text,
                                                       p_people uuid[])
  returns table (person_id uuid, display_name text, can_see boolean)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_readers uuid[];
begin
  if p_people is null or not public.can_see_thread_record(p_record_type, p_record_id, p_page_key) then
    return;
  end if;
  if cardinality(p_people) > 50 then
    raise exception using errcode = '22023', message = 'thread_mention_check: at most 50 people per call';
  end if;
  v_readers := threads.record_readers(p_record_type, p_record_id, p_page_key);
  return query
  select x.id, threads.person_name(p.id), coalesce(p.id = any (v_readers), false)
  from (select distinct u as id from unnest(p_people) u where u is not null) x
  left join public.people p on p.id = x.id;
end $$;
comment on function public.thread_mention_check(text, uuid, text, uuid[]) is
  'Composer: which of these people can see the record or page (only for a record the caller can see).';

-- The same for an existing remark (replies, owner changes): answers only for a remark the signed-in
-- person can read, about the remark's record or page, by membership in threads.record_readers.
create or replace function public.thread_people_check(p_thread_id uuid, p_people uuid[])
  returns table (person_id uuid, display_name text, can_see boolean)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  t record;
  v_readers uuid[];
begin
  if p_people is null or not public.can_see_thread(p_thread_id) then
    return;
  end if;
  if cardinality(p_people) > 50 then
    raise exception using errcode = '22023', message = 'thread_people_check: at most 50 people per call';
  end if;
  select th.record_type, th.record_id, th.page_key into t from public.threads th where th.id = p_thread_id;
  v_readers := threads.record_readers(t.record_type, t.record_id, t.page_key);
  return query
  select x.id, threads.person_name(p.id), coalesce(p.id = any (v_readers), false)
  from (select distinct u as id from unnest(p_people) u where u is not null) x
  left join public.people p on p.id = x.id;
end $$;
comment on function public.thread_people_check(uuid, uuid[]) is
  'Replies: which of these people can see the remark''s record or page (only for a remark the caller can read).';

-- Start a remark with its first message in one call. SECURITY INVOKER: both rows go through the
-- caller's RLS and the guards, exactly as two separate inserts would.
create or replace function public.start_thread(p_record_type text, p_record_id uuid, p_page_key text,
  p_anchor text, p_type public.thread_type, p_body text, p_assignee_id uuid default null,
  p_due_at timestamptz default null, p_priority public.priority default null, p_mentions uuid[] default null,
  p_attachments jsonb default null)
  returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  insert into public.threads (record_type, record_id, page_key, anchor, record_label, type, assignee_id, due_at,
                              priority)
  values (p_record_type, p_record_id, p_page_key, p_anchor, null, coalesce(p_type, 'note'), p_assignee_id,
          p_due_at, p_priority)
  returning id into v_id;
  insert into public.thread_messages (thread_id, author_id, body, mentions, attachments)
  values (v_id, public.current_person_id(), p_body, p_mentions, p_attachments);
  return v_id;
end $$;
comment on function public.start_thread(text, uuid, text, text, public.thread_type, text, uuid, timestamptz, public.priority, uuid[], jsonb) is
  'New remark and its first message in one transaction, as the caller (RLS and guards apply).';

-- Opening a chat marks it read (docs/03 §2 Unread): the person's own participant rows and their own
-- notifications for those remarks. Writes only the caller's rows.
create or replace function public.mark_threads_read(p_thread_ids uuid[]) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_person_id();
  v_n int;
begin
  if v_me is null or p_thread_ids is null then
    return 0;
  end if;
  if cardinality(p_thread_ids) > 200 then
    raise exception using errcode = '22023', message = 'mark_threads_read: at most 200 remarks per call';
  end if;
  update public.thread_participants tp set last_read_at = now()
  where tp.person_id = v_me and tp.thread_id = any (p_thread_ids);
  get diagnostics v_n = row_count;
  update public.notifications n set read_at = now(), seen_at = coalesce(n.seen_at, now())
  where n.recipient_id = v_me and n.thread_id = any (p_thread_ids) and n.read_at is null;
  return v_n;
end $$;
comment on function public.mark_threads_read(uuid[]) is
  'Marks the caller''s participant rows and notifications of these remarks read.';

-- =====================================================================================================
-- J. Auto-resolve (docs/03 §1; docs/02 Scheduled jobs: hourly; the pg_cron entry is P1-T12's)
-- =====================================================================================================
-- A remark in done_check whose last done_check line is 3 working days old (company calendar), with no
-- message from the raiser since, is resolved. The status worker writes the system line ("Resolved
-- automatically ...", authored by the raiser because no one is signed in) and tells the owner and the
-- raiser. A reaction is not a response (docs/03 §2: it does not count as a reply). Runs as the owner
-- (pg_cron); returns how many it resolved.
create or replace function threads.auto_resolve() returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select t.id
    from public.threads t
    join lateral (select max(m.created_at) as at from public.thread_messages m
                  where m.thread_id = t.id and m.kind = 'system' and m.system_event = 'done_check') dc on true
    left join public.thread_participants rp on rp.thread_id = t.id and rp.role = 'raiser'
    where t.status = 'done_check'
      and dc.at is not null
      and work.add_working_hours(dc.at, 3 * work.day_hours()) <= now()
      and not exists (select 1 from public.thread_messages m
                      where m.thread_id = t.id and m.kind = 'message' and m.author_id = rp.person_id
                        and m.created_at > dc.at)
    order by t.id
  loop
    update public.threads set status = 'resolved' where id = r.id and status = 'done_check';
    if found then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
comment on function threads.auto_resolve() is
  'Hourly: done_check with no reply from the raiser for 3 working days -> resolved, with a system line (docs/03 §1, N7).';

-- =====================================================================================================
-- K. Storage: the attachments bucket (docs/07 §7: private, 25 MB, MIME allowlist, signed URLs)
-- =====================================================================================================
-- The allowlist is the narrowest useful one (documents, images, text, Office): no HTML, SVG, scripts or
-- archives. TODO(P1-T09 report, open question): confirm the list.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 26214400,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain', 'text/csv',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

-- Is this stored object the signed-in person's own upload? storage.objects.owner_id is the auth user id
-- Storage took from the token. It is compared with the person current_person_id() returns, never with
-- auth.uid() directly, so a token whose session has ended (P1-T06r), or of an exited person, owns nothing
-- (P1-T06r QA: no policy or policy helper reads auth.uid() or auth.jwt() directly).
create or replace function public.is_my_upload(p_owner_id text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_owner_id is not null and exists (
    select 1 from public.people p
    where p.id = public.current_person_id() and p.auth_user_id::text = p_owner_id), false);
$$;
comment on function public.is_my_upload(text) is
  'Storage: is this object (owner_id) the signed-in person''s own upload? Through current_person_id(), never auth.uid().';

-- An upload goes to thread/<thread id>/<uuid>/<file name>, on a remark the caller can read that is still
-- open, done-check or reopened.
create or replace function public.can_upload_thread_file(p_name text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if p_name is null or p_name !~ ('^thread/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
                                  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]{1,200}$') then
    return false;
  end if;
  v_id := split_part(p_name, '/', 2)::uuid;
  return exists (select 1 from public.threads t
                 where t.id = v_id and t.status in ('open', 'answered', 'done_check', 'reopened'))
     and public.can_see_thread(v_id);
end $$;
comment on function public.can_upload_thread_file(text) is
  'Storage: may the caller upload this object name (thread/<thread>/<uuid>/<file>) to the attachments bucket?';

-- An attached file of a remark is read by the remark's readers.
create or replace function public.can_read_thread_file(p_name text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(exists (select 1 from public.attachments a
                          where a.record_type = 'thread' and a.storage_path = p_name
                            and public.can_see_thread(a.record_id)), false);
$$;
comment on function public.can_read_thread_file(text) is 'Storage: an attached file is read as its remark.';

-- The attachments row: the caller's own upload, under this remark's folder, not attached yet.
create or replace function public.can_attach_to_thread(p_thread_id uuid, p_path text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    p_thread_id is not null
    and split_part(p_path, '/', 2) = p_thread_id::text
    and public.can_upload_thread_file(p_path)
    and exists (select 1 from storage.objects o
                where o.bucket_id = 'attachments' and o.name = p_path and public.is_my_upload(o.owner_id))
    and not exists (select 1 from public.attachments a where a.storage_path = p_path), false);
$$;
comment on function public.can_attach_to_thread(uuid, text) is
  'attachments insert: the caller''s own uploaded object, in this remark''s folder, not attached yet.';

-- attachments insert path: files of a remark only (record_type 'thread'), uploaded by the caller to
-- thread/<thread id>/<uuid>/<file name> in the attachments bucket, not yet attached, at most 25 MB
-- (docs/07 §7). Other record types (SOWs, proposals, growth plans) stay closed until the task that owns
-- each record type adds its own rule (see the report). attachments_select and _update are P1-T04's.
alter policy attachments_insert on public.attachments
  with check (record_type = 'thread' and size_bytes is not null and size_bytes between 1 and 26214400
              and (select public.can_attach_to_thread(record_id, storage_path)));

-- storage.objects (Supabase Storage RLS). No update or delete policy: files are never replaced or deleted
-- by a person (upload with upsert off). Every check goes through current_person_id() (P1-T06r QA):
--   insert  into the folder of a remark the caller reads that is still open;
--   select  an attached file: the remark's readers; a file not attached yet: only its uploader, and only
--           while they could still attach it (they read the remark, it is still open).
-- Reading is also what Storage checks before it signs a URL, so after sign-out no new link is made. A
-- signed URL already made is a bearer link until it expires: the app signs briefly and stores paths only
-- (report, section 0.2).
create policy attachments_bucket_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (select public.can_upload_thread_file(name)));
create policy attachments_bucket_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and ((select public.can_read_thread_file(name))
              or ((select public.is_my_upload(owner_id)) and (select public.can_upload_thread_file(name)))));

-- =====================================================================================================
-- L. Indexes
-- =====================================================================================================
-- thread_badges_for joins keys to threads by record (or page) and anchor, finds the person's participant
-- row by the primary key (thread_id, person_id), and checks unread messages by (thread_id, created_at).
-- The same indexes serve the chat (messages of a remark in time order), auto_resolve and the bell.
create index threads_record_anchor_idx on public.threads (record_type, record_id, anchor);
create index threads_page_idx on public.threads (page_key) where record_type = 'page';
create index thread_messages_thread_created_idx on public.thread_messages (thread_id, created_at);
create index notifications_recipient_created_idx on public.notifications (recipient_id, created_at desc);
create index attachments_record_idx on public.attachments (record_type, record_id);
create index attachments_storage_path_idx on public.attachments (storage_path);

-- =====================================================================================================
-- M. Grants
-- =====================================================================================================
-- The machinery runs only as the owner (triggers, notify, auto_resolve, person_sees): nobody else.
revoke all on function
  threads.record_types(), threads.raiser_roles(), threads.pages(),
  threads.notification_kinds(), threads.type_phrase(public.thread_type), threads.kpi_scope_type(uuid),
  threads.person_sees(uuid, text, uuid, text), threads.record_readers(text, uuid, text), threads.person_name(uuid), threads.page_owner(text),
  threads.record_facts(text, uuid, text, text), threads.default_owner(text, uuid, text, text),
  threads.default_due(public.thread_type, uuid),
  threads.notify(text, text, uuid[], uuid, text, text, text, text, text, uuid, text, uuid, uuid, public.notif_priority, text),
  threads.add_participant(uuid, uuid, public.participant_role),
  threads.fill_thread_insert(), threads.fill_thread_update(), threads.after_thread_insert(),
  threads.after_thread_update(), threads.after_message_insert(), threads.after_message_update(),
  threads.auto_resolve()
  from public, anon, authenticated, service_role;

-- Guards: trigger functions only (fired, never called).
revoke all on function private.guard_thread_write(), private.guard_message_write(),
  private.guard_attachment_insert()
  from public, anon, authenticated;

-- Helpers and RPCs: signed-in users (policies, storage policies, the UI), never anon.
revoke all on function
  public.can_see_page(text), public.can_see_thread_record(text, uuid, text),
  public.can_see_thread(uuid), public.can_see_message(uuid),
  public.can_react_to(uuid), public.can_start_remark(public.thread_type), public.thread_rights(uuid),
  public.thread_badges_for(jsonb), public.thread_defaults(text, uuid, text, text, public.thread_type),
  public.thread_mention_check(text, uuid, text, uuid[]), public.thread_people_check(uuid, uuid[]),
  public.start_thread(text, uuid, text, text, public.thread_type, text, uuid, timestamptz, public.priority, uuid[], jsonb),
  public.mark_threads_read(uuid[]), public.can_upload_thread_file(text), public.can_read_thread_file(text),
  public.can_attach_to_thread(uuid, text), public.is_my_upload(text),
  public.can_see_thread_audit_row(text, uuid, jsonb, jsonb)
  from public, anon;
grant execute on function
  public.can_see_page(text), public.can_see_thread_record(text, uuid, text),
  public.can_see_thread(uuid), public.can_see_message(uuid),
  public.can_react_to(uuid), public.can_start_remark(public.thread_type), public.thread_rights(uuid),
  public.thread_badges_for(jsonb), public.thread_defaults(text, uuid, text, text, public.thread_type),
  public.thread_mention_check(text, uuid, text, uuid[]), public.thread_people_check(uuid, uuid[]),
  public.start_thread(text, uuid, text, text, public.thread_type, text, uuid, timestamptz, public.priority, uuid[], jsonb),
  public.mark_threads_read(uuid[]), public.can_upload_thread_file(text), public.can_read_thread_file(text),
  public.can_attach_to_thread(uuid, text), public.is_my_upload(text),
  public.can_see_thread_audit_row(text, uuid, jsonb, jsonb)
  to authenticated;
-- The visibility helpers are also what service_role code may ask (as P1-T04 grants its helpers).
grant execute on function
  public.can_see_page(text), public.can_see_thread_record(text, uuid, text),
  public.can_see_thread(uuid), public.can_see_message(uuid)
  to service_role;
