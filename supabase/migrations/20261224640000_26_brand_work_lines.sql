-- P1-T26: the Account Manager sees the work on their brands (user decision 2026-12-24, "brand lines only";
-- docs/04 §3 Daily updates note 5).
--
-- For each brand they manage (brands.account_manager_id = them, role account_manager: manages_brand), the
-- Account Manager sees:
--   1. who is assigned to the brand: brand_members, current and past. Already readable: brand_members_select
--      (can_see_brand through visible_brands). Nothing to add.
--   2. per person and day, the daily update LINES for that brand: daily_update_items with brand_id = the
--      brand, with the linked task and the hours, the person's name and work_date. NEW, below.
--   3. every task's status and history on the brand. Already readable: tasks_select (can_see_task_row:
--      delivery_brand, which is manages_brand for the AM) and task_events_select (visible_tasks). Nothing
--      to add.
--
-- What does NOT change (the decision: never the rest of the daily update):
--   * daily_updates, daily_updates_public, daily_update_status and daily_update_items keep their policies,
--     column grants and accessors. The AM still reads no row of any of them for other people (pgTAP
--     rls/44_brand_work_lines pins it per column);
--   * remarks on a daily update stay with its content readers (can_read_record_content 'daily_update');
--   * nobody else gains anything: employees, other AMs, Team Leads, Sales, HR and the rest get 42501 from
--     the function. The Head of Sales does not get it either (default NO, P1-T26: the decision names the
--     Account Manager as the bridge to the brand; the Head of Sales follows the commercial side of brands,
--     docs/04 §1, and reads the daily updates of their own line already).
--
-- public.brand_work_lines(p_brand_id, p_from, p_to)
--   Who      the brand's Account Manager (manages_brand), the Founder and the Business Head (is_top, who
--            read every daily update already). Anyone else: 42501. Bad arguments: 22023.
--   Range    p_from .. p_to, both included, at most 31 days; days after today (IST) are left out.
--   People   everyone with a brand_members row on the brand that overlaps the range (any role_on_brand,
--            current or past), plus anyone who logged a line to the brand in the range.
--   Rows     one per person per day, and one more per extra line that day. Columns: the person, the day,
--            whether they were on the brand that day, a status, and the line (id, task, hours) or nulls.
--   Status   submitted     the day's update is submitted (lines show only from submitted updates; a draft
--                          is not shown);
--            missing       a member owed an update that day and it was not submitted (G-10: the page shows
--                          "Update not submitted", never zero hours);
--            due           today, before the cut-off (work.daily_update_due), not submitted yet;
--            not_due       no update was owed: before joining or after exit_on, a day off, a holiday, approved
--                          leave, or daily_update_required is off. One word for all of these, so the reason
--                          (leave is not the AM's to read, docs/04 §3 Leave) is not shown. Approved leave
--                          decides every day (work.daily_update_owed reads leave_requests by date); the
--                          person's current employment_status 'on_leave' is a fact about now, so it counts
--                          for today only and never turns an earlier missed day into not_due (G-10; P1-T26
--                          round 2, QA Q-3, security L-3);
--            not_on_brand  not a member that day and no line for the brand that day (whether they submitted
--                          an update is not shown either).
--            There is no late or submitted time: submitted_at and is_late are not the AM's (decision).
--   Task     key and title only when the caller may read the task (can_see_task); a line on a task the
--            caller cannot read has task_hidden = true and no task id, key or title.
--   Never    completed, in_progress, pending, blocker, no_blocker, next_step, dept_fields, submitted_at,
--            is_late, the update's id, lines for other brands, lines with no brand. The function reads the
--            daily_updates table only for person_id, work_date and whether submitted_at is set.
-- Definer (it reads daily_updates and daily_update_items past their policies, for exactly the columns
-- above), stable, search_path = public, pg_temp (helpers/00_search_path), not executable by anon.

create or replace function public.brand_work_lines(p_brand_id uuid, p_from date, p_to date)
  returns table (person_id uuid, person_name text, on_brand boolean, day date, status text,
                 line_id uuid, task_id uuid, task_key text, task_title text, task_hidden boolean, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_today date := work.local_date(now());
  v_to date;
begin
  if p_brand_id is null or p_from is null or p_to is null or p_from > p_to then
    raise exception using errcode = '22023',
      message = 'brand_work_lines: a brand, and a from day on or before the to day';
  end if;
  if p_to - p_from > 30 then
    raise exception using errcode = '22023', message = 'brand_work_lines: at most 31 days at a time';
  end if;
  if not coalesce(public.is_top() or public.manages_brand(p_brand_id), false) then
    raise exception using errcode = '42501',
      message = 'Only the brand''s Account Manager, the Founder and the Business Head see the work on a brand';
  end if;
  v_to := least(p_to, v_today);
  if p_from > v_to then
    return;
  end if;
  return query
  with days as (
    select g::date as d from generate_series(p_from, v_to, interval '1 day') g
  ), lines as materialized (
    -- The brand's lines of submitted updates in the range: person, day, line, task, hours. Nothing else.
    select du.person_id as pid, du.work_date as d, i.id as lid, i.task_id as tid, i.hours as h,
           i.created_at as made
    from public.daily_update_items i
    join public.daily_updates du on du.id = i.daily_update_id
    where i.brand_id = p_brand_id
      and du.work_date between p_from and v_to
      and du.submitted_at is not null
  ), spans as materialized (
    select m.person_id as pid, m.from_date as f, m.to_date as t
    from public.brand_members m
    where m.brand_id = p_brand_id and m.from_date <= v_to and (m.to_date is null or m.to_date >= p_from)
  ), who as materialized (
    select p.id as pid, coalesce(p.display_name, p.full_name) as name, p.joined_on,
           work.local_date(p.created_at) as created_on, p.exit_on, p.employment_status as es,
           p.daily_update_required as required
    from public.people p
    where p.id in (select s.pid from spans s union select l.pid from lines l)
  ), cell as (
    select w.*, dd.d,
           exists (select 1 from spans s
                   where s.pid = w.pid and dd.d >= s.f and (s.t is null or dd.d <= s.t)) as member,
           exists (select 1 from public.daily_updates du
                   where du.person_id = w.pid and du.work_date = dd.d and du.submitted_at is not null) as sent
    from who w cross join days dd
  )
  select c.pid, c.name, c.member, c.d,
         case
           when l.lid is not null then 'submitted'
           when not c.member then 'not_on_brand'
           when c.sent then 'submitted'
           when not c.required
                or (c.joined_on is not null and c.d < c.joined_on) or c.d < c.created_on
                or (c.exit_on is not null and c.d > c.exit_on)
                or (c.es = 'on_leave' and c.d = v_today)
                or not coalesce(work.daily_update_owed(c.d, c.pid), false) then 'not_due'
           when c.d = v_today and now() < work.daily_update_due(c.d) then 'due'
           else 'missing'
         end,
         l.lid,
         case when v.seen then t.id end,
         case when v.seen then t.key end,
         case when v.seen then t.title end,
         coalesce(l.tid is not null and not v.seen, false),
         l.h
  from cell c
  left join lines l on l.pid = c.pid and l.d = c.d
  left join public.tasks t on t.id = l.tid
  left join lateral (select t.id is not null and public.can_see_task(t.id) as seen) v on true
  order by c.name, c.pid, c.d, l.made, l.lid;
end $$;
comment on function public.brand_work_lines(uuid, date, date) is
  'P1-T26 (user decision 2026-12-24, brand lines only): per person and day, the daily update lines (task, hours) logged to the brand, and submitted, missing, due, not_due or not_on_brand; never the update''s text, times or other brands. The brand''s Account Manager, the Founder and the Business Head; anyone else 42501.';

revoke all on function public.brand_work_lines(uuid, date, date) from public, anon;
grant execute on function public.brand_work_lines(uuid, date, date) to authenticated, service_role;
