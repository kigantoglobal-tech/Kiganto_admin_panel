-- P1-T04b: audit_log row awareness (P1-T09 security I-2, R2-L1 and R2-I2).
--
-- Why a separate migration. Three tasks change the audit_log_select policy:
--   * P1-T04p's 02c (20261223022442): the Founder every row, the Portal Admin its configuration tables,
--     with my_role() and can_see_audit_row() cached by (select ...);
--   * P1-T09's 07 (20261222185354) and 07c (20261223150000): rows of the remark tables only for a reader of
--     the remark (public.can_see_thread_audit_row);
--   * this task (P1-T04b): rows of reviews and attachments only for a reader of the reviewed or attached
--     record's content.
-- An ALTER POLICY replaces the whole expression, so the last one wins. This file sorts after all of them and
-- composes the three parts. A later task that changes the policy must restate all three.
-- Later policies (on audit_log or elsewhere) that need "may the caller read this audit row's content" must go
-- through public.can_read_audit_content(audit row id); can_see_thread_audit_row is not callable by signed-in
-- users (R2-L1, below), so a policy that calls it directly fails for them.
--
-- R2-L1 (an existence oracle). public.can_see_thread_audit_row(table, record, before, after) takes
-- caller-chosen images and, when the live row is missing, falls back to them, so a signed-in user calling it
-- directly learns whether a message or attachment id exists. The fix is for both checks together:
--   * the audit content check takes the AUDIT ROW ID only, public.can_read_audit_content(p_audit_id bigint),
--     and reads that row itself: it answers only about real audit rows, with their real images;
--   * it also applies the policy's role part, so a direct call answers exactly what a select on audit_log
--     would show the caller, and nothing more;
--   * public.can_see_thread_audit_row is no longer executable by authenticated: it is called only from
--     can_read_audit_content (security definer), with the values of a real audit row. Its body and signature
--     are P1-T09's, unchanged.
-- So nobody can pass a made-up image to either check.
--
-- The remark check is called directly (no to_regprocedure, no dynamic EXECUTE): this branch carries P1-T09's
-- 07, so the function exists when this file runs.
--
-- Style (P1-T04 02b): definer, stable, search_path = public, pg_temp; execute revoked from public and anon.

-- =====================================================================================================
-- 1. public.can_read_audit_content(p_audit_id): may I read this audit row's content?
-- =====================================================================================================
--   not an audit row                    false;
--   the role part of audit_log_select   the Founder; the Portal Admin on can_see_audit_row(table_name);
--                                       anyone else false;
--   remark tables                       threads, thread_messages, thread_participants, message_reactions and
--                                       attachments: P1-T09's can_see_thread_audit_row (an attachment on any
--                                       other record type passes it and is decided below);
--   reviews, attachments                every non-null image must name a record whose content I read
--                                       (private.can_read_record_content on record_type and record_id;
--                                       an image of a remark attachment: a remark I read, can_see_thread,
--                                       round 3 security I-1); no image: false;
--   any other table                     true.
-- The policy calls it only for the rows of those six tables, so the rows of every other table never pay
-- for it (R2-L2: the Founder's audit reads stay as cheap as 02c's for them).
create or replace function public.can_read_audit_content(p_audit_id bigint) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  a record;
  my public.app_role := public.my_role();
  img jsonb;
begin
  -- Round 3 (security I-2): the role part first, so a caller who reads no audit row never reads one here.
  if my is null or my not in ('founder', 'portal_admin') then
    return false;
  end if;
  select l.table_name, l.record_id, l.before, l.after into a from public.audit_log l where l.id = p_audit_id;
  if not found then
    return false;
  end if;
  if my = 'portal_admin' and not public.can_see_audit_row(a.table_name) then
    return false;
  end if;
  if a.table_name in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments')
     and not coalesce(public.can_see_thread_audit_row(a.table_name, a.record_id, a.before, a.after), false) then
    return false;
  end if;
  if a.table_name in ('reviews', 'attachments') then
    if a.before is null and a.after is null then
      return false;
    end if;
    foreach img in array array[a.before, a.after] loop
      continue when img is null;
      -- Round 3 (security I-1): an image of a remark attachment is checked on its own remark too (P1-T09's
      -- check reads the live row, else one image only), so a row whose images name two records needs both.
      if a.table_name = 'attachments' and img ->> 'record_type' = 'thread' then
        if (img ->> 'record_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or not coalesce(public.can_see_thread((img ->> 'record_id')::uuid), false) then
          return false;
        end if;
        continue;
      end if;
      if (img ->> 'record_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or not coalesce(private.can_read_record_content(img ->> 'record_type', (img ->> 'record_id')::uuid), false) then
        return false;
      end if;
    end loop;
  end if;
  return true;
end $$;
comment on function public.can_read_audit_content(bigint) is
  'audit_log (P1-T04b; P1-T09 security I-2, R2-L1): may the caller read this audit row''s content? Reads the audit row itself (no caller-supplied images): the policy''s role part, P1-T09''s remark check for the remark tables, and for reviews and attachments a reader of the named record''s content; other tables true.';
revoke all on function public.can_read_audit_content(bigint) from public, anon;
grant execute on function public.can_read_audit_content(bigint) to authenticated, service_role;

-- R2-L1: the remark check with caller-chosen images is no longer callable by signed-in users (it is called
-- from can_read_audit_content above, as its owner). service_role keeps it, as P1-T09 grants its helpers.
revoke execute on function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb) from authenticated;

-- =====================================================================================================
-- 2. The policy: 02c's role part, and for the six tables the content check (which holds 07c's remark part)
-- =====================================================================================================
alter policy audit_log_select on public.audit_log
  using (((select public.my_role()) = 'founder'
          or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))))
         and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants',
                                                     'message_reactions', 'attachments', 'reviews'])
              or (select public.can_read_audit_content(id))));
