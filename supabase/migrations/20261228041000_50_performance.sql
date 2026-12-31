-- P5-L5 (2 of 2): the Performance page and the one score per person (user decisions, 28 Dec 2026; docs/02 F19, docs/04 §3).
--
--   A. kpi.people_work: what each person had due and got done in the last 30 finished days, and in the 30 before them.
--      Worked out every night with the KPIs; a table without rights for anybody, outside the Data API and the audit log.
--   B. public.performance_people(): the people whose scorecard the caller may open: tasks open and overdue, today's update, the
--      review; and the sums of A only where the caller may read that person's score too.
--   C. public.performance_scores(): the score. For the Founder, the Business Head and HR; for everybody else null.
--
-- WHERE THE SCORE IS
--   Nowhere but in the answer of performance_scores(). It is in no column, so no policy, export, alert, digest, audit entry, KPI,
--   target or remark can give it away, and nobody can type one. It is not a KPI: it has no code, no target and no tile.
--   Whoever may not read it gets the same null whatever the scores are. The sums it is made of, with the shares below, ARE the
--   score, so performance_people() gives them to the same people and nobody else (independent review B1): for everybody else
--   they are null, and nothing in the answer changes with them, its order neither.
-- WHO READS ONE (private.reads_score_of)
--   the Founder         everybody's but a Founder's (the Founder has none) and a Portal Admin's (no work that is measured)
--   the Business Head   the same without a Business Head's
--   HR                  the same without a Business Head's and an HR person's
--   Never one's own. The role is people.role: a stand-in, a cover, an access grant or a Team Lead of the person gives nothing.
-- HOW IT IS WORKED OUT (kpi.person_score)
--   30% task closure, 30% on time, 20% daily updates, 20% quality; each a rate of sums over sums in the same 30 days:
--     closure   effort points of own tasks approved or closed by their due time / of those due (as EMP-01)
--     on time   own tasks handed in by their due time / those due (as EMP-02)
--     updates   daily updates sent by the cut-off / days that owed one (as EMP-04)
--     quality   first reviews of own work that approved / first reviews (as EMP-03)
--   Whoever owes no daily updates (the Business Head) is scored on the other three, in the same proportion: 30, 30 and 20 of 80.
--   No score, never 0, from less than 5 tasks due, 5 updates due or 3 first reviews. So a role without tasks has none.

-- =====================================================================================================
-- A. The parts
-- =====================================================================================================
-- Like kpi.runs not a business table and not in the spec: nobody reads it through the API.
create table kpi.people_work (
  person_id uuid not null references public.people (id) on delete cascade,
  part text not null check (part in ('now', 'before')),
  from_day date not null,
  to_day date not null,
  tasks_due int not null,
  closure_num numeric not null,
  closure_den numeric not null,
  on_time_num numeric not null,
  updates_num numeric not null,
  updates_den numeric not null,
  quality_num numeric not null,
  quality_den numeric not null,
  -- Tasks, updates or reviews of which it is not known whether they were in time: left out of both sums (G-10).
  unknown int not null,
  computed_at timestamptz not null default now(),
  primary key (person_id, part)
);
comment on table kpi.people_work is
  'P5-L5: tasks, daily updates and first reviews of each person in the last 30 finished days (now) and the 30 before (before), for performance_people() and performance_scores(). Holds no score. Owner only.';
alter table kpi.people_work enable row level security;
create policy people_work_select on kpi.people_work for select to authenticated using (false);
create policy people_work_insert on kpi.people_work for insert to authenticated with check (false);
create policy people_work_update on kpi.people_work for update to authenticated using (false) with check (false);
revoke all on kpi.people_work from public, anon, authenticated, service_role;

-- The facts of the KPIs EMP-01 to EMP-04, for people of every role. p_day: the last day counted (default yesterday).
create function kpi.compute_people(p_day date default null) returns int
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  v_day date := least(coalesce(p_day, work.local_date(now()) - 1), work.local_date(now()) - 1);
  v_part text;
  v_from date;
  v_to date;
  n int;
  v_rows int := 0;
begin
  foreach v_part in array '{now,before}'::text[] loop
    v_to := case v_part when 'now' then v_day else v_day - 30 end;
    v_from := v_to - 29;
    insert into kpi.people_work as w (person_id, part, from_day, to_day, tasks_due, closure_num, closure_den, on_time_num, updates_num, updates_den,
                                      quality_num, quality_den, unknown, computed_at)
    select p.id, v_part, v_from, v_to, coalesce(f.tasks_due, 0), coalesce(f.closure_num, 0), coalesce(f.closure_den, 0), coalesce(f.on_time_num, 0),
           coalesce(f.updates_num, 0), coalesce(f.updates_den, 0), coalesce(f.quality_num, 0), coalesce(f.quality_den, 0), coalesce(f.unknown, 0), now()
    from public.people p
    left join (
      select x.person_id,
             sum(x.den) filter (where x.kind = 'on_time' and not x.missing) as tasks_due,
             sum(x.num) filter (where x.kind = 'closure' and not x.missing) as closure_num, sum(x.den) filter (where x.kind = 'closure' and not x.missing) as closure_den,
             sum(x.num) filter (where x.kind = 'on_time' and not x.missing) as on_time_num,
             sum(x.num) filter (where x.kind = 'updates' and not x.missing) as updates_num, sum(x.den) filter (where x.kind = 'updates' and not x.missing) as updates_den,
             sum(x.num) filter (where x.kind = 'quality' and not x.missing) as quality_num, sum(x.den) filter (where x.kind = 'quality' and not x.missing) as quality_den,
             count(*) filter (where x.missing) as unknown
      from (select 'closure' as kind, i as person_id, a.num, a.den, coalesce(a.missing, false) as missing
            from unnest(kpi.delivery_task_facts(v_from, v_to, 'done', true, p_worked => true)) a, unnest(a.person_ids) i
            union all
            select 'on_time', i, a.num, a.den, coalesce(a.missing, false)
            from unnest(kpi.delivery_task_facts(v_from, v_to, 'handed_in', false, p_worked => true)) a, unnest(a.person_ids) i
            union all
            select 'updates', i, a.num, a.den, coalesce(a.missing, false) from unnest(kpi.delivery_update_facts(v_from, v_to)) a, unnest(a.person_ids) i
            union all
            select 'quality', i, a.num, a.den, coalesce(a.missing, false) from unnest(kpi.delivery_review_facts(v_from, v_to)) a, unnest(a.person_ids) i) x
      group by x.person_id) f on f.person_id = p.id
    where p.employment_status <> 'exited'
    on conflict (person_id, part) do update
      set from_day = excluded.from_day, to_day = excluded.to_day, tasks_due = excluded.tasks_due, closure_num = excluded.closure_num, closure_den = excluded.closure_den,
          on_time_num = excluded.on_time_num, updates_num = excluded.updates_num, updates_den = excluded.updates_den, quality_num = excluded.quality_num,
          quality_den = excluded.quality_den, unknown = excluded.unknown, computed_at = excluded.computed_at;
    get diagnostics n = row_count;
    v_rows := v_rows + n;
  end loop;
  return v_rows;
end $$;
comment on function kpi.compute_people(date) is
  'P5-L5: fills kpi.people_work for the 30 days that end on the day (default yesterday) and the 30 before. Part of kpi.compute_all. Safe to repeat. Owner only.';

-- In the nightly run, last. When it fails the KPIs stand and the parts of the night before stay, with their own day.
do $$
declare
  v text := pg_get_functiondef('kpi.compute_all(date)'::regprocedure);
  v_at constant text := '  update kpi.runs set finished_at = clock_timestamp()';
begin
  if (length(v) - length(replace(v, v_at, ''))) <> length(v_at) then
    raise exception 'P5-L5: kpi.compute_all has no single line "%"', v_at;
  end if;
  execute replace(v, v_at, '  begin
    perform kpi.compute_people(v_day);
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    v_failures := v_failures || jsonb_build_object(''code'', ''people'', ''period_start'', v_day, ''sqlstate'', v_state, ''message'', left(v_message, 500));
    raise warning ''kpi.compute_all: the performance of people failed (%)'', v_state;
  end;
' || v_at);
end $$;

-- The rule of the head of this file. p_id and p_role: whose score.
create function private.reads_score_of(p_id uuid, p_role public.app_role) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select p_id <> me.id and p_role not in ('founder', 'portal_admin') and case me.role
                     when 'founder' then true
                     when 'business_head' then p_role <> 'business_head'
                     when 'hr' then p_role not in ('business_head', 'hr')
                     else false end
                   from private.me() me), false);
$$;
comment on function private.reads_score_of(uuid, public.app_role) is
  'P5-L5 (user decision, 28 Dec 2026; docs/04 §3): may I read the score of this person? The Founder, the Business Head and HR only, by their own role; never one''s own; HR''s for the Founder and the Business Head, the Business Head''s for the Founder.';
revoke all on function private.reads_score_of(uuid, public.app_role) from public, anon, authenticated;

-- =====================================================================================================
-- B. The people of the Performance page
-- =====================================================================================================
-- Everybody whose scorecard the caller may open (can_see_kpi_scope: the Founder, the Business Head, HR, and whoever is above the
-- person), without themself, a Founder and a Portal Admin. By name: the order says nothing about how somebody does.
--   part of kpi.people_work   tasks_due to unknown: only where the caller reads the score (reads_score_of), else null; null too
--                             when no night has counted this person yet
--   overdue_now, open_now     counted now, numbers only, no titles; null where the caller does not read the person's work
--                             (can_see_person_work): HR reads nobody's tasks (docs/04 §3)
--   update_today              sent, missing (owed today and not sent) or not_due
--   review_state              the newest review that is not cancelled: draft (planned or being written), submitted, acknowledged; null: none
create function public.performance_people()
  returns table (person_id uuid, name text, role public.app_role, department_id uuid, department text, manager text, owes_updates boolean,
                 from_day date, to_day date, tasks_due int, closure_num numeric, closure_den numeric, on_time_num numeric,
                 updates_num numeric, updates_den numeric, quality_num numeric, quality_den numeric, unknown int,
                 overdue_now int, open_now int, update_today text,
                 review_id uuid, review_state public.perf_review_status, review_due_on date, review_is_mine boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as materialized (select m.id, m.role from private.me() m),
  today as materialized (select work.local_date(now()) as day),
  scope as materialized (
    select p.*, private.reads_score_of(p.id, p.role) as sums, public.can_see_person_work(p.id) as works from public.people p, me
    where p.id <> me.id and p.employment_status <> 'exited' and p.role not in ('founder', 'portal_admin')
      and (me.role in ('founder', 'business_head', 'hr') or p.id in (select private.reach_line_people()))
  ),
  work_ as materialized (
    select t.assignee_id, count(*)::int as open, (count(*) filter (where t.due_at < now()))::int as overdue
    from public.tasks t where t.assignee_id in (select s.id from scope s where s.works) and t.status not in ('draft', 'approved', 'closed', 'cancelled')
    group by t.assignee_id
  ),
  due as materialized (select d.person_id from today, kpi.people_days(today.day, today.day) d where d.owes_update)
  select s.id, coalesce(s.display_name, s.full_name), s.role, s.department_id, d.name, coalesce(b.display_name, b.full_name), coalesce(s.daily_update_required, false),
         w.from_day, w.to_day, w.tasks_due, w.closure_num, w.closure_den, w.on_time_num, w.updates_num, w.updates_den, w.quality_num, w.quality_den, w.unknown,
         case when s.works then coalesce(t.overdue, 0) end, case when s.works then coalesce(t.open, 0) end,
         case when u.id is not null then 'sent' when s.id in (select x.person_id from due x) then 'missing' else 'not_due' end,
         r.id, r.status, r.due_on, coalesce(r.reviewer_id = me.id, false)
  from scope s cross join me cross join today
  left join public.departments d on d.id = s.department_id
  left join public.people b on b.id = s.manager_id
  left join kpi.people_work w on w.person_id = s.id and w.part = 'now' and s.sums
  left join work_ t on t.assignee_id = s.id
  left join public.daily_updates u on u.person_id = s.id and u.work_date = today.day and u.submitted_at is not null
  left join lateral (
    select v.id, v.status, v.due_on, v.reviewer_id from public.performance_reviews v
    where v.person_id = s.id and v.status <> 'cancelled' and public.can_see_performance_review_row(v.person_id, v.reviewer_id, v.status)
    order by v.due_on desc, v.version desc limit 1) r on true
  order by 2, 1;
$$;
comment on function public.performance_people() is
  'P5-L5 (docs/02 F19): the Performance page for the caller: each person whose scorecard they may open, with today''s update and the state of the review; tasks open and overdue now where they read that person''s work; the sums of the last 30 finished days only where they may read the score (private.reads_score_of), because the score is made of them.';

-- =====================================================================================================
-- C. The score
-- =====================================================================================================
-- One place for the shares, the least numbers and what counts as low; the page shows them from here.
create function kpi.score_rule() returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select '{"closure": 30, "on_time": 30, "updates": 20, "quality": 20, "min_tasks": 5, "min_updates": 5, "min_reviews": 3, "low": 75}'::jsonb;
$$;

-- 0 to 100, a whole number; null with too little to go by, and then "lacks" says what: tasks, updates, reviews.
create function kpi.person_score(p kpi.people_work, p_owes_updates boolean, out score int, out lacks text[])
  language sql immutable set search_path = public, pg_temp as $$
  with r as (select x.* from jsonb_to_record(kpi.score_rule()) x(closure numeric, on_time numeric, updates numeric, quality numeric, min_tasks int, min_updates int, min_reviews int)),
  l as (select array_remove(array[
          case when coalesce(p.tasks_due, 0) < r.min_tasks or coalesce(p.closure_den, 0) <= 0 then 'tasks' end,
          case when p_owes_updates and coalesce(p.updates_den, 0) < r.min_updates then 'updates' end,
          case when coalesce(p.quality_den, 0) < r.min_reviews then 'reviews' end], null) as lacks from r)
  select case when l.lacks = '{}' then
           round(100 * (r.closure * p.closure_num / nullif(p.closure_den, 0) + r.on_time * p.on_time_num / nullif(p.tasks_due, 0) + r.quality * p.quality_num / nullif(p.quality_den, 0)
                        + case when p_owes_updates then r.updates * p.updates_num / nullif(p.updates_den, 0) else 0 end)
                 / (r.closure + r.on_time + r.quality + case when p_owes_updates then r.updates else 0 end))::int end, l.lacks
  from r, l;
$$;

-- {"rule": the shares and least numbers, "people": [{"id", "score", "before", "lacks"}]}. before: the score of the 30 days
-- before, for the trend; null when there was too little then. Somebody whose score the caller may not read is not in the list at
-- all. Null for everybody but the three.
create function public.performance_scores() returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.my_role() in ('founder', 'business_head', 'hr') then
    jsonb_build_object('rule', kpi.score_rule(), 'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'score', a.score, 'before', b.score, 'lacks', to_jsonb(a.lacks)) order by p.id)
      from public.people p
      left join kpi.people_work w on w.person_id = p.id and w.part = 'now'
      left join kpi.people_work v on v.person_id = p.id and v.part = 'before'
      cross join lateral kpi.person_score(w, coalesce(p.daily_update_required, false)) a
      cross join lateral kpi.person_score(v, coalesce(p.daily_update_required, false)) b
      where p.employment_status <> 'exited' and private.reads_score_of(p.id, p.role)), '[]')) end;
$$;
comment on function public.performance_scores() is
  'P5-L5 (user decision, 28 Dec 2026): the one score per person, worked out on the spot and stored nowhere, for the Founder, the Business Head and HR (private.reads_score_of); null for everybody else.';

revoke all on function public.performance_people(), public.performance_scores() from public, anon;
grant execute on function public.performance_people(), public.performance_scores() to authenticated;
revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
