-- P1-T07 round 3 (QA Q-1): public.delegated_to_me is a protection as well as a source of reach.
--
-- Round 2 (20261224203000_07_write_grants) made delegated_to_me false for the Portal Admin. That closed the
-- reach it gives, but several callers use it as a block ("not delegated_to_me(x)": nobody approves the
-- request of whoever delegated to them, a delegate counts as the assignee side), and for those the change
-- lifted the block: the Portal Admin could approve the leave of an Employee who delegated approvals to them.
--
-- So delegated_to_me goes back to p1-foundation's raw predicate (02_rls_helpers, body unchanged), and the
-- Portal Admin exclusion moves to the callers where a delegation widens what the caller may do:
--   widening    public.can_decide_access_request    the routed approver's delegate decides       excluded here
--               alerts_update (policy)               a delegate acts on the delegator's alert     excluded here
--               access.delegates_of                  who gets a cover's routed copies              excluded (r2)
--   protective  public.can_decide_request_of        never a delegator's request                   raw (as before r2)
--               public.can_write_task                not the assignee's delegate (approve, due)    raw
--               public.can_write_task_columns        the delegate is on the assignee side          raw
--               private.guard_tasks                  the delegate is on the assignee side          raw
--               public.can_write_handoff             not the requester's delegate                  raw
--               public.handoff_side                  the requester's delegate is blocked           raw
--               public.can_review                    not a subject's delegate                      raw
--   display     public.access_requests_overview     routed_to_me / on_behalf_of labels; can_decide comes from
--                                                    can_decide_access_request, so it follows the exclusion
-- delegated_to_me below is p1-foundation's body exactly; the other two are p1-foundation's latest
-- definitions with only the lines marked "P1-T07 r3" added.
-- Pinned in supabase/tests/rls/43_role_portal_admin.test.sql §7b.

create or replace function public.delegated_to_me(p_person_id uuid, p_what text default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (
      select 1 from public.delegations d
      where d.from_person_id = p_person_id and d.to_person_id = me.id
        and private.today() between d.starts_on and d.ends_on
        and (p_what is null or p_what = any (coalesce(d.covers, '{}'::text[]))))
    from private.me() me), false);
$$;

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
            and me.role <> 'portal_admin'  -- P1-T07 r3: a cover never lets the Portal Admin decide
            and public.delegated_to_me(access.approver_of(p_person_id), 'approvals'))
    from private.me() me), false);
$$;

alter policy alerts_update on public.alerts
  using ((select public.can_see_alert_for(owner_id, rule_code))
         or ((select public.delegated_to_me(owner_id, 'alerts'))
             and (select public.my_role()) is distinct from 'portal_admin'  -- P1-T07 r3
             and (select public.can_see_record(record_type, record_id))))
  with check ((select public.can_see_alert_for(owner_id, rule_code))
              or ((select public.delegated_to_me(owner_id, 'alerts'))
                  and (select public.my_role()) is distinct from 'portal_admin'  -- P1-T07 r3
                  and (select public.can_see_record(record_type, record_id))));
