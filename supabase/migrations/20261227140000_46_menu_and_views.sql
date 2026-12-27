-- P5 (audit S-11, S-16): saved views can be taken away, and the numbers beside the menu entries.
--
--   A. saved_views.removed_at: a view that was taken away is kept (G-02: no delete policy), shows to nobody but its owner,
--      and its name is free again. Who shares a view stays as it was: a Team Lead, the Business Head, the Founder
--      (guard_columns), with the owner's own department (can_see_saved_view).
--   B. public.menu_counts(): the open remarks and alerts that wait for the caller, by the page they are on, in one read for
--      the whole menu (docs/03 section 4). It runs as the caller, so the policies of threads and alerts decide: a remark or an
--      alert the caller may not open is not counted.

-- ---- A. saved views ------------------------------------------------------------------------------------
alter table public.saved_views add column removed_at timestamptz;
comment on column public.saved_views.removed_at is 'When its owner took the view away (kept, never deleted); it shows to nobody after that [filled by: emp]';
alter table public.saved_views drop constraint saved_views_person_id_page_key_name_key;
create unique index on public.saved_views (person_id, page_key, name) where removed_at is null;

-- The owner is asked first, so the function runs only for the shared views of other people.
alter policy saved_views_select on public.saved_views
  using (person_id = (select public.current_person_id())
         or (shared and removed_at is null and (select public.can_see_saved_view(person_id, shared))));

-- ---- B. the menu -----------------------------------------------------------------------------------------
-- "For me" is what the Inbox says: "Waiting for me" of the remarks (I have to answer, or I raised it and the owner says it is
-- done), and the open ones of the Alerts tab (public.my_alerts). place is a page key (remarks) or a path (alerts); the web
-- puts each under the menu entry it belongs to.
create function public.menu_counts() returns table (place text, open_count int)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with me as materialized (select public.current_person_id() as id),
  waiting as (
    select t.page_key as place from public.threads t
    where t.assignee_id = (select id from me) and t.status in ('open', 'reopened')
    union all
    select t.page_key from public.threads t
    where t.status = 'done_check'
      and t.id in (select tp.thread_id from public.thread_participants tp
                   where tp.person_id = (select id from me) and tp.role = 'raiser')
    union all
    select a.link_path from public.my_alerts() m join public.alerts a on a.id = m.id
    where m.state = 'open'
  )
  select w.place, count(*)::int from waiting w group by w.place order by w.place;
$$;
comment on function public.menu_counts() is
  'P5: open remarks and alerts that wait for the caller, by page key or path, for the numbers beside the menu entries (invoker: the policies decide).';
revoke all on function public.menu_counts() from public, anon;
grant execute on function public.menu_counts() to authenticated, service_role;
