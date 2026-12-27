-- P1-T14 round 2 (QA D3, security M-2): P1-T13's two alert rules that read task_events.to_value now read
-- only status events (kind = 'status'). Only the trigger private.work_tasks_log writes status events;
-- a hand-written note or comment link (task_events_insert, 06_triggers_work) can no longer move the
-- "blocked since" or "cancelled at" time and so hide or delay an alert.
--
-- This file is P1-T14's, not P1-T13's: it redefines only these two functions, from their text in
-- 20261223140100_09_alert_rules_work.sql at p1-t13 fbf177a (no later migration redefines them), with
-- one added condition, e.kind = 'status'. Same name, signature, language, volatility, security and
-- search_path; CREATE OR REPLACE keeps the owner and the grants (owner only: 09 revokes every function
-- in schema alerts from public, anon, authenticated and service_role).
--   alerts.rule_task_blocked       blocked since: the latest status event to blocked (+ kind = 'status')
--   alerts.rule_capacity_overload  a cancelled task's finish time: the latest status event to
--                                  cancelled (+ kind = 'status')
-- alerts.rule_task_review_waiting reads tasks.submitted_at and reviewed_at only (no task_events), so it
-- is unchanged.

create or replace function alerts.rule_task_blocked(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('task_blocked:' || t.id)::text, 'task'::text, t.id, t.assignee_id, alerts.rule_severity('task_blocked'),
         'Task blocked: ' || t.key,
         'Assigned to ' || alerts.name_of(t.assignee_id) || ', blocked since ' || alerts.at_text(b.since) || '.',
         '/tasks/' || t.key, null::text, t.brand_id, t.department_id
  from public.tasks t
  cross join lateral (
    select coalesce((select max(e.at) from public.task_events e where e.task_id = t.id and e.kind = 'status' and e.to_value = 'blocked'),
                    t.updated_at) as since) b
  where t.status = 'blocked'
    and b.since <= p_now - make_interval(days => alerts.num('task_blocked', 'days', 3)::int);
$$;

create or replace function alerts.rule_capacity_overload(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as (
    select x.assignee_id, alerts.effort_points(x.effort) as pts, x.created_at,
           case x.status
             when 'approved' then coalesce(x.approved_at, x.updated_at)
             when 'closed' then coalesce(x.closed_at, x.approved_at, x.updated_at)
             when 'cancelled' then coalesce((select max(e.at) from public.task_events e
                                             where e.task_id = x.id and e.kind = 'status' and e.to_value = 'cancelled'), x.updated_at)
           end as finished_at
    from public.tasks x
    where x.status <> 'draft'
  ), load as (
    select p.id, p.department_id, p.capacity_points_per_week as cap,
           (select coalesce(sum(t.pts), 0) from t where t.assignee_id = p.id and t.created_at <= tm.t0
              and (t.finished_at is null or t.finished_at > tm.t0)) as now_pts,
           (select coalesce(sum(t.pts), 0) from t where t.assignee_id = p.id and t.created_at <= tm.t0 - interval '7 days'
              and (t.finished_at is null or t.finished_at > tm.t0 - interval '7 days')) as w1_pts,
           (select coalesce(sum(t.pts), 0) from t where t.assignee_id = p.id and t.created_at <= tm.t0 - interval '14 days'
              and (t.finished_at is null or t.finished_at > tm.t0 - interval '14 days')) as w2_pts
    from public.people p cross join (select p_now as t0) tm
    where coalesce(p.capacity_points_per_week, 0) > 0 and auth_hooks.person_has_access(p.id)
  )
  select ('capacity_overload:' || l.id)::text, 'person'::text, l.id, alerts.lead_of(l.department_id, l.id),
         alerts.rule_severity('capacity_overload'),
         'Person overloaded: ' || alerts.name_of(l.id),
         'Open work has been above ' || alerts.num('capacity_overload', 'pct', 120)::int
           || '% of the weekly capacity for 2 weeks.',
         '/people/' || l.id, null::text, null::uuid, l.department_id
  from load l
  where least(l.now_pts, l.w1_pts, l.w2_pts) * 100 > alerts.num('capacity_overload', 'pct', 120) * l.cap;
$$;

revoke all on function alerts.rule_task_blocked(timestamptz), alerts.rule_capacity_overload(timestamptz)
  from public, anon, authenticated, service_role;
