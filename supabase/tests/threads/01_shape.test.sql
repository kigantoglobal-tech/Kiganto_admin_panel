-- P1-T09: shape of the remark threads work (07_threads, 11_realtime). Behaviour is in 02 to 07.
begin;
select plan(27);

create temp table t09_tables (t text) on commit drop;
insert into t09_tables values ('threads'), ('thread_messages'), ('thread_participants'), ('message_reactions');

-- ---- policies on the four thread tables -------------------------------------------------------------
-- (pg_policies gives names and expressions in collation "C"; both sides are compared in the default one.)
select results_eq(
  $$ select p.tablename::text collate "default", string_agg(p.cmd::text, ',' order by p.cmd::text) collate "default"
     from pg_policies p where p.schemaname = 'public' and p.tablename in (select t from t09_tables)
     group by p.tablename order by 1 $$,
  $$ values ('message_reactions', 'INSERT,SELECT,UPDATE'), ('thread_messages', 'INSERT,SELECT,UPDATE'),
            ('thread_participants', 'INSERT,SELECT,UPDATE'), ('threads', 'INSERT,SELECT,UPDATE') $$,
  'thread tables: one select, one insert and one update policy each; no delete policy (G-02)');
select is_empty(
  $$ select p.tablename || ' ' || p.cmd from pg_policies p
     where p.schemaname = 'public' and p.tablename in (select t from t09_tables)
       and (p.qual = 'false' or p.with_check = 'false') $$,
  'thread tables: the P1-T04 deny-all placeholders are replaced');
select results_eq(
  $$ select p.tablename::text collate "default", p.cmd::text collate "default",
            array_to_string(array(select distinct m[1] from regexp_matches(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''),
                                                                           '(can_[a-z_]+)', 'g') m order by 1), ',') collate "default"
     from pg_policies p where p.schemaname = 'public' and p.tablename in (select t from t09_tables)
     order by 1, 2 $$,
  $$ values ('message_reactions', 'INSERT', 'can_react_to'), ('message_reactions', 'SELECT', ''),
            ('message_reactions', 'UPDATE', 'can_react_to'),
            ('thread_messages', 'INSERT', 'can_see_thread'), ('thread_messages', 'SELECT', ''),
            ('thread_messages', 'UPDATE', 'can_see_thread'),
            ('thread_participants', 'INSERT', 'can_see_thread'), ('thread_participants', 'SELECT', ''),
            ('thread_participants', 'UPDATE', 'can_see_thread'),
            ('threads', 'INSERT', 'can_see_thread_record,can_start_remark'), ('threads', 'SELECT', 'can_see_thread_record'),
            ('threads', 'UPDATE', 'can_see_thread_record') $$,
  'thread policies: every one decides through the content-level dispatcher (can_see_thread_record or its lookup forms); the child tables read through the select policy of threads (P5 speed)');
select is_empty(
  $$ select p.tablename || ' ' || p.cmd from pg_policies p
     where p.schemaname = 'public' and p.tablename in (select t from t09_tables)
       and (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ '(created_by|updated_by)' $$,
  'thread policies: none reads created_by or updated_by (R4)');
select is_empty(
  $$ select p.schemaname || '.' || p.tablename || ' ' || p.policyname from pg_policies p
     where p.cmd in ('DELETE', 'ALL')
       and (p.schemaname = 'public'
            or (p.schemaname = 'storage' and p.policyname like 'attachments\_bucket\_%')
            or (p.schemaname = 'realtime' and p.policyname like 'thread\_topics\_%')) $$,
  'no delete (or ALL) policy in public, and none among the storage and realtime policies of P1-T09 (G-02)');

-- ---- functions --------------------------------------------------------------------------------------
create temp table t09_public (fn text, vol "char") on commit drop;
insert into t09_public values
  ('can_see_page', 's'), ('can_see_thread_record', 's'), ('can_see_thread', 's'), ('can_see_message', 's'),
  ('can_react_to', 's'), ('can_start_remark', 's'), ('thread_rights', 's'), ('thread_badges_for', 's'),
  ('thread_defaults', 'v'), ('thread_mention_check', 'v'), ('thread_people_check', 'v'), ('start_thread', 'v'),
  ('mark_threads_read', 'v'), ('can_upload_thread_file', 's'), ('can_read_thread_file', 's'),
  ('can_attach_to_thread', 's'), ('can_use_realtime_topic', 's'), ('is_my_upload', 's'),
  ('can_see_thread_audit_row', 's');
select is(
  (select count(*)::int from pg_proc p join t09_public f on f.fn = p.proname where p.pronamespace = 'public'::regnamespace),
  19, 'the 19 P1-T09 functions exist in public, one signature each (round 2: can_see_thread_audit_row, security H-1)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join t09_public f on f.fn = p.proname
     where p.pronamespace = 'public'::regnamespace
       and (p.prosecdef is distinct from (f.fn <> 'start_thread') or p.provolatile <> f.vol
            or p.proconfig is distinct from array['search_path=public, pg_temp']) $$,
  'public functions: security definer (start_thread: invoker, so both inserts go through RLS), volatility as listed, search_path = public, pg_temp');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p join t09_public f on f.fn = p.proname
     where p.pronamespace = 'public'::regnamespace
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE') = (f.fn = 'can_see_thread_audit_row')) $$,
  'public functions: EXECUTE revoked from PUBLIC and anon, granted to authenticated (can_see_thread_audit_row: not to authenticated since P1-T04b, security R2-L1; it is called from public.can_read_audit_content)');
select is(
  array[has_schema_privilege('anon', 'threads', 'USAGE'), has_schema_privilege('authenticated', 'threads', 'USAGE'),
        has_schema_privilege('service_role', 'threads', 'USAGE')],
  array[false, false, false], 'schema threads: no usage for anon, authenticated or service_role (not exposed)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'threads'::regnamespace
     and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('public', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('service_role', p.oid, 'EXECUTE')),
  25, 'schema threads: 25 functions, search_path set, executable only by the owner (notify, auto_resolve, workers; the draft''s content seam is gone)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'threads'::regnamespace),
  25, 'schema threads: no other function (threads.spot is P4-T04''s, auto_resolve_days and fill_reaction P5''s)');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('guard_thread_write', 'guard_message_write', 'guard_attachment_insert')
     and not p.prosecdef and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  3, 'the 3 guards: security invoker, search_path set, not executable by anon or authenticated');
select is(
  (select array[p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ','),
                (p.prosrc ~ 'else private\.can_read_record_content\(p_record_type, p_record_id\)')::text,
                (p.prosrc ~ 'from public\.')::text]
   from pg_proc p where p.oid = 'public.can_see_record(text, uuid)'::regprocedure),
  array['true', 's', 'search_path=public, pg_temp', 'true', 'false'],
  'can_see_record: P1-T04''s definer alias (stable, search_path set); every type but thread, kpi and page goes to private.can_read_record_content, and it reads no table itself (no copy of the map)');

-- ---- triggers ---------------------------------------------------------------------------------------
select results_eq(
  $$ select (c.relname || '.' || tg.tgname || ' -> ' || pr.pronamespace::regnamespace || '.' || pr.proname) collate "default"
     from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc pr on pr.oid = tg.tgfoid
     where not tg.tgisinternal and c.relnamespace = 'public'::regnamespace
       and c.relname in ('threads', 'thread_messages', 'attachments') and tg.tgname ~ '_[0-9]{2}_'
     order by 1 $$,
  $$ values ('attachments.attachments_20_guard -> private.guard_attachment_insert'),
            ('thread_messages.thread_messages_20_guard -> private.guard_message_write'),
            ('thread_messages.thread_messages_21_attachment -> private.guard_message_attachments_checked'),
            ('thread_messages.thread_messages_22_edit -> private.guard_message_edit'),
            ('thread_messages.thread_messages_30_after_insert -> threads.after_message_insert'),
            ('thread_messages.thread_messages_31_after_update -> threads.after_message_update'),
            ('threads.threads_10_fill_insert -> threads.fill_thread_insert'),
            ('threads.threads_11_fill_update -> threads.fill_thread_update'),
            ('threads.threads_20_guard -> private.guard_thread_write'),
            ('threads.threads_30_after_insert -> threads.after_thread_insert'),
            ('threads.threads_31_after_update -> threads.after_thread_update') $$,
  'triggers: workers fill (10, 11) before the guard checks (20) and the attachment check (21, P1-T07), and the rules for a correction (22, P5); after-triggers (30, 31) add participants and notify');

-- ---- column grants ----------------------------------------------------------------------------------
select results_eq(
  $$ select (table_name::text || '.' || column_name::text) collate "default" from information_schema.column_privileges
     where grantee = 'authenticated' and privilege_type = 'UPDATE' and table_schema = 'public'
       and table_name in ('threads', 'thread_messages', 'thread_participants', 'message_reactions')
     order by 1 $$,
  $$ values ('message_reactions.emoji'), ('thread_messages.body'), ('thread_messages.mentions'), ('thread_messages.removed_at'),
            ('thread_participants.last_read_at'), ('thread_participants.muted'), ('threads.assignee_id'),
            ('threads.due_at'), ('threads.priority'), ('threads.status') $$,
  'authenticated updates only these columns of the thread tables');
select is(
  array[has_table_privilege('authenticated', 'public.threads', 'UPDATE'),
        has_table_privilege('authenticated', 'public.thread_messages', 'UPDATE'),
        has_table_privilege('authenticated', 'public.thread_participants', 'UPDATE'),
        has_table_privilege('authenticated', 'public.message_reactions', 'UPDATE')],
  array[false, false, false, false], 'authenticated has no table-level UPDATE on the thread tables');

-- ---- notification kinds (a copy of spec/notification_kinds.json; update both together) -------------
select results_eq(
  $$ select k.kind, k.priority::text, k.can_mute from threads.notification_kinds() k order by k.kind $$,
  $$ values
     ('access_decided', 'normal', true), ('access_requested', 'normal', true), ('alert_auto_resolved', 'normal', true), ('alert_escalated', 'high', false), ('alert_raised', null, false),
     ('call_claim_needed', 'high', false), ('chat_mention', 'high', false), ('chat_message', 'normal', true), ('daily_update_reminder', 'low', true), ('deal_amount', 'normal', false), ('decision_needed', 'high', false), ('digest', 'low', true), ('issue_assigned', 'high', false),
     ('meeting_conflict', 'high', false), ('meeting_invite', 'normal', true), ('new_joiner', 'normal', true), ('remark_assigned', 'high', false),
     ('remark_done_check', 'high', false), ('remark_escalation', 'critical', false), ('remark_mention', 'high', false), ('remark_overdue', 'high', false),
     ('remark_reopened', 'high', false), ('remark_reply', 'normal', true), ('remark_resolved', 'low', true), ('role_changed', 'high', false),
     ('setup_request', 'high', false), ('task_approved', 'low', true), ('task_assigned', 'normal', true),
     ('task_due_soon', 'normal', true), ('task_returned', 'high', false), ('task_submitted', 'normal', true), ('welcome', 'normal', false) $$,
  'notification kinds: the 32 of spec/notification_kinds.json (priority null = by severity; P1-T13 round 2 adds alert_auto_resolved; P1-T25 removes sheet_ready; P2-T02 adds deal_amount; P2-T07 adds issue_assigned; P5-CHAT adds two)');

-- ---- storage, realtime, indexes ---------------------------------------------------------------------
select results_eq(
  $$ select b.id, b.public, b.file_size_limit::bigint from storage.buckets b where b.id = 'attachments' $$,
  $$ values ('attachments'::text, false, 26214400::bigint) $$,
  'storage: the attachments bucket is private, 25 MB (docs/07 §7)');
select is_empty(
  $$ select m from storage.buckets b, unnest(b.allowed_mime_types) m
     where b.id = 'attachments' and m ~* '(html|svg|javascript|x-sh|zip|octet-stream)' $$,
  'storage: no HTML, SVG, script, archive or untyped files in the allowlist');
select results_eq(
  $$ select p.policyname::text collate "default", p.cmd::text collate "default" from pg_policies p
     where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'attachments\_bucket\_%' order by 1 $$,
  $$ values ('attachments_bucket_chat_insert', 'INSERT'), ('attachments_bucket_chat_select', 'SELECT'),  -- P5-CHAT
            ('attachments_bucket_insert', 'INSERT'), ('attachments_bucket_select', 'SELECT') $$,
  'storage.objects: upload and read policies for the attachments bucket; no update or delete');
select results_eq(
  $$ select t.tablename::text collate "default" from pg_publication_tables t
     where t.pubname = 'supabase_realtime' and t.schemaname = 'public' order by 1 $$,
  $$ values ('message_reactions'), ('notifications'), ('thread_messages'), ('threads') $$,
  'realtime publication: notifications and three thread tables (not thread_participants)');
select results_eq(
  $$ select p.policyname::text collate "default", p.cmd::text collate "default" from pg_policies p
     where p.schemaname = 'realtime' and p.tablename = 'messages' and p.policyname like 'thread\_topics\_%' order by 1 $$,
  $$ values ('thread_topics_insert', 'INSERT'), ('thread_topics_select', 'SELECT') $$,
  'realtime.messages: private broadcast and presence on thread topics; no update or delete');
select results_eq(
  $$ select i.indexname::text collate "default" from pg_indexes i
     where i.schemaname = 'public'
       and i.indexname in ('threads_record_anchor_idx', 'threads_page_idx', 'thread_messages_thread_created_idx',
                           'notifications_recipient_created_idx', 'attachments_record_idx', 'attachments_storage_path_idx')
     order by 1 $$,
  $$ values ('attachments_record_idx'), ('attachments_storage_path_idx'), ('notifications_recipient_created_idx'),
            ('thread_messages_thread_created_idx'), ('threads_page_idx'), ('threads_record_anchor_idx') $$,
  'indexes for badges, chats, the bell and attachments');

-- Claim switching (coordinator rule): threads.person_sees puts someone else's claims on only for people
-- this migration computed. These are its only call sites, and the two N13 checks reach it only through
-- threads.record_readers (everyone with access), never with the people they were asked about.
-- P5 notify fixes: private.could_approve_task asks it about people the task trigger worked out (private.review_goes_to:
-- lead, giver, managers); nobody signed in may call either. P5 sales fixes: private.could_change_call, about the organiser of
-- a call's meeting and the people who have the call or its deal; the same.
-- P5 threads fixes (F-1): threads.after_message_update asks it about the recipients of the notices of a corrected message
-- (computed once by notify), so new words do not follow who lost the record; only where private.readers_of has no answer.
-- P5 sheets (N-4): public.sheet_lists asks it which clients the person sees whom a tab of a Google Sheet acts for, and only
-- about that person, so that the list in the sheet names no others; the sheet run calls it, nobody signed in may.
select results_eq(
  $$ select n.nspname::text collate "default" || '.' || p.proname::text collate "default"
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private', 'threads', 'auth_hooks', 'work') and p.prokind = 'f'
       and p.prosrc ~ 'person_sees\(' and p.proname <> 'person_sees'
     order by 1 $$,
  $$ values ('private.could_approve_task'), ('private.could_change_call'), ('public.sheet_lists'), ('threads.after_message_update'), ('threads.after_thread_insert'), ('threads.default_owner'), ('threads.notify'), ('threads.record_readers') $$,
  'threads.person_sees is called only by notify (computed recipients), default_owner, the escalation manager, record_readers, who may approve a task, who may change a call, who still reads a corrected message and which clients a connected sheet may list');
select is(
  (select count(*)::int from pg_proc p
   where p.oid in ('public.thread_mention_check(text, uuid, text, uuid[])'::regprocedure,
                   'public.thread_people_check(uuid, uuid[])'::regprocedure)
     and p.prosrc ~ 'threads\.record_readers\(' and p.prosrc !~ 'person_sees'
     and p.prosrc !~ 'set_config'),
  2, 'thread_mention_check and thread_people_check answer by membership in record_readers and switch no claims');

-- No policy reads the token directly (P1-T06r QA): every check goes through current_person_id() (and the
-- helpers built on it), which also ends a signed-out session. auth.uid(), auth.jwt() and
-- request.jwt.* appear in no policy in public, storage or realtime.
select is_empty(
  $$ select p.schemaname || '.' || p.tablename || '.' || p.policyname from pg_policies p
     where p.schemaname in ('public', 'storage', 'realtime')
       and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* '\m(uid|jwt)\(\)|request\.jwt' $$,
  'no policy in public, storage or realtime reads auth.uid(), auth.jwt() or request.jwt.* directly');
-- The same for the functions the P1-T09 storage policies and the attachments path call.
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in ('public.can_upload_thread_file(text)'::regprocedure, 'public.can_read_thread_file(text)'::regprocedure,
                     'public.can_attach_to_thread(uuid, text)'::regprocedure, 'public.is_my_upload(text)'::regprocedure,
                     'public.can_use_realtime_topic(text)'::regprocedure, 'private.guard_attachment_insert()'::regprocedure)
       and p.prosrc ~* '\m(uid|jwt)\(\)|request\.jwt' $$,
  'the storage, attachment and realtime helpers of P1-T09 read no token directly either');

select * from finish();
rollback;
