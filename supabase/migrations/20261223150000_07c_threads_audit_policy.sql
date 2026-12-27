-- P1-T09 round 2b: audit_log_select = P1-T04p's predicate AND P1-T09's remark-table clause.
--
-- Why this migration exists. 07_threads (20261222185354) changed audit_log_select so that the audit rows
-- of the five remark tables are read only by someone who can read that remark (security H-1: otherwise
-- the Founder reads HR-only person remarks through the audit trail). P1-T04p's 02c_rls_perf
-- (20261223022442) sorts after 07 and rewrites audit_log_select with its per-statement form of
-- can_see_audit_row, which dropped the remark clause and brought H-1 back. This file sorts after 02c and
-- puts both parts together. 07's own alter policy stays as it is: it is right at its point in the chain.
--
-- Also: P1-T04b's 05c (20261223120000) sorts before this file, so this policy wins over 05c's too.
--
-- RULE FOR LATER MIGRATIONS: any migration that touches audit_log_select must keep BOTH parts:
--   1. who reads the audit log at all (P1-T04 / P1-T04p: the Founder every row, the Portal Admin the
--      configuration tables of can_see_audit_row), and
--   2. the remark-table clause below (P1-T09: rows of threads, thread_messages, thread_participants,
--      message_reactions and attachments only for a reader of the remark, can_see_thread_audit_row).
-- supabase/tests/threads/10_security_r2.test.sql pins the full text and fails if either part is lost.

alter policy audit_log_select on public.audit_log
  using (
    ((select public.my_role()) = 'founder'
     or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))))
    and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants',
                                                'message_reactions', 'attachments'])
         or (select public.can_see_thread_audit_row(table_name, record_id, before, after))));
