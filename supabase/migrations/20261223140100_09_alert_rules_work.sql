-- P1-T13 (2 of 2): the work alert rules (docs/03 §5, docs/02 F8, F9, F10, F17, F18, spec A(...)).
-- The engine is 20261223140000_08_alerts_engine. Each rule is alerts.rule_<code>(p_now) returning
-- setof alerts.hit: one row per record where the condition is true at p_now.
--
--   task_overdue            tasks          owner the assignee           15m
--   task_blocked            tasks          the assignee (+ Team Lead)   15m
--   task_review_waiting     tasks          the reviewer                 15m
--   daily_update_missing    person-day     the person                   15m (from the cut-off)
--   weekly_summary_missing  department     the Team Lead                15m (from Monday 11:00)
--   blocker_unowned         blockers       the Team Lead                hourly
--   handoff_not_accepted    handoffs       the receiving Team Lead      hourly
--   remark_overdue          threads        the remark's owner           15m
--   decision_overdue        decisions      the decider                  daily
--   access_request_pending  access request the deciding Team Lead       hourly
--   capacity_overload       person         the Team Lead                daily
--
-- What alert text may say (P1-T04 security round 2 I-1). An alert is read by its owner, the people up
-- the owner's line, the Founder and the Business Head whatever its record (can_see_alert_for), and by
-- the readers of the record's content. The first group may not be able to read the record: the Founder
-- and the Business Head see alerts on person records (HR content only) through the owner path, and an
-- owner's manager may not read every task the owner reviews. So title and detail never copy free text
-- from the record or anything about it: no task titles, blocker impacts or next actions, remark bodies or
-- labels, decision titles, request reasons, daily update content. They hold only:
--   * the rule's own words and its thresholds;
--   * record keys that name nothing (KG-1001);
--   * people's names (the directory, which everyone signed in reads) and department names;
--   * dates and times (IST).
-- The UI shows the record's own label next to the alert by reading the record under RLS (the alert
-- links to it), so a reader who cannot open the record sees only this generic text.
-- supabase/tests/alerts/90_no_hidden_text.test.sql plants marked text in every source and checks no
-- alert carries it.
--
-- Escalation ladders (docs/03 §5: level 1 the owner's manager or Team Lead, 2 the unit head or
-- Operations Head, 3 the Business Head and the Founder). Every step counts from when the alert was first
-- seen. Where the spec gives no time, the default here is stated in the registry and can be changed by
-- the Founder or the Business Head in alert_rules.escalation.

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create or replace function alerts.registry_work()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: level 1 the Team Lead (the department's lead; the owner's manager when the owner leads it or
    -- there is no lead).
    ('task_overdue', '15m', '{}'::text[],
     '[{"level": 1, "to": ["team_lead"], "after_hours": {"param": "tl_after_days", "times": 24}},
       {"level": 3, "to": ["business_head", "founder"], "after_hours": {"param": "top_after_days", "times": 24}}]'::jsonb,
     'Cleared: the task was approved, closed or cancelled, or its due date moved.'),
    -- Spec: "Business Head", no time given: after another `days` days.
    ('task_blocked', '15m', '{team_lead}',
     '[{"level": 3, "to": ["business_head"], "after_hours": {"param": "days", "times": 24}}]',
     'Cleared: the task is no longer blocked.'),
    ('task_review_waiting', '15m', '{}',
     '[{"level": 1, "to": ["team_lead"], "after_working_days": 2}]',
     'Cleared: a review decision was recorded.'),
    ('daily_update_missing', '15m', '{}',
     '[{"level": 1, "to": ["manager"], "next_working_day_at": "09:30"}]',
     'Cleared: the daily update was submitted.'),
    -- Spec: "Operations Head or Digital Marketing Head, then Business Head", no times given: the unit
    -- head after 1 working day, the Business Head after 2.
    ('weekly_summary_missing', '15m', '{}',
     '[{"level": 2, "to": ["unit_head"], "after_working_days": 1},
       {"level": 3, "to": ["business_head"], "after_working_days": 2}]',
     'Cleared: the weekly summary was submitted.'),
    -- Spec: "Operations Head", no time given: after 1 working day.
    ('blocker_unowned', 'hourly', '{}',
     '[{"level": 2, "to": ["operations_head"], "after_working_days": 1}]',
     'Cleared: the blocker has an owner, a next action and a review date, or it is closed.'),
    ('handoff_not_accepted', 'hourly', '{}',
     '[{"level": 2, "to": ["operations_head"], "after_working_days": 1}]',
     'Cleared: the handoff was accepted, declined or done.'),
    ('remark_overdue', '15m', '{}',
     '[{"level": 1, "to": ["manager"], "after_hours": {"param": "manager_after_hours", "times": 1}}]',
     'Cleared: the owner replied or marked it done, or the remark was resolved.'),
    -- Spec: "Founder (if the decider is the Business Head)", no time given: after 24 hours.
    ('decision_overdue', 'daily', '{}',
     '[{"level": 3, "to": ["founder"], "after_hours": 24, "owner_role": "business_head"}]',
     'Cleared: the decision was made, deferred to a new date, or cancelled.'),
    ('access_request_pending', 'hourly', '{}',
     '[{"level": 3, "to": ["business_head"], "after_hours": {"param": "hours", "times": 1}}]',
     'Cleared: the request was decided.'),
    -- Spec: "Operations Head; feeds hiring requests", no time given: after a week.
    ('capacity_overload', 'daily', '{}',
     '[{"level": 2, "to": ["operations_head"], "after_hours": 168}]',
     'Cleared: open work is back under the limit.');
$$;
comment on function alerts.registry_work() is
  'The 11 work rules (P1-T13): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- =====================================================================================================
-- Helpers for the work rules
-- =====================================================================================================
-- Effort points (spec enum effort: "Weights 1, 2, 3, 5, 8").
create or replace function alerts.effort_points(p_effort public.effort) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case p_effort when 'xs' then 1 when 's' then 2 when 'm' then 3 when 'l' then 5 when 'xl' then 8 else 0 end;
$$;

-- The Team Lead of a department (departments.lead_person_id), unless it is p_not (then their manager).
create or replace function alerts.lead_of(p_department uuid, p_not uuid default null) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when d.lead_person_id is not null and d.lead_person_id is distinct from p_not then d.lead_person_id
              else (select p.manager_id from public.people p where p.id = p_not) end
  from public.departments d where d.id = p_department;
$$;

-- =====================================================================================================
-- The rules
-- =====================================================================================================

-- task_overdue: due_at passed and status not in approved, closed, cancelled (spec). Medium, high once
-- tl_after_days late. Clears when the task is approved, closed or cancelled, or its due date moves.
create or replace function alerts.rule_task_overdue(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('task_overdue:' || t.id)::text, 'task'::text, t.id, t.assignee_id,
         case when p_now - t.due_at >= make_interval(days => alerts.num('task_overdue', 'tl_after_days', 3)::int)
              then alerts.max_severity(alerts.rule_severity('task_overdue'), 'high')
              else alerts.rule_severity('task_overdue') end,
         'Task overdue: ' || t.key,
         'Assigned to ' || alerts.name_of(t.assignee_id) || ', due ' || alerts.at_text(t.due_at) || '.',
         '/tasks/' || t.key, null::text, t.brand_id, t.department_id
  from public.tasks t
  where t.due_at < p_now and t.status not in ('approved', 'closed', 'cancelled');
$$;

-- task_blocked: status blocked for more than `days` days (spec: tasks.status, task_events.at). Blocked
-- since the latest task event that moved it to blocked; without one, the task's last change.
create or replace function alerts.rule_task_blocked(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('task_blocked:' || t.id)::text, 'task'::text, t.id, t.assignee_id, alerts.rule_severity('task_blocked'),
         'Task blocked: ' || t.key,
         'Assigned to ' || alerts.name_of(t.assignee_id) || ', blocked since ' || alerts.at_text(b.since) || '.',
         '/tasks/' || t.key, null::text, t.brand_id, t.department_id
  from public.tasks t
  cross join lateral (
    select coalesce((select max(e.at) from public.task_events e where e.task_id = t.id and e.to_value = 'blocked'),
                    t.updated_at) as since) b
  where t.status = 'blocked'
    and b.since <= p_now - make_interval(days => alerts.num('task_blocked', 'days', 3)::int);
$$;

-- task_review_waiting: submitted and not reviewed within `working_days` working days of the reviewer
-- (spec: tasks.submitted_at, reviewed_at, reviewer_id). A task back from changes and submitted again
-- counts from the new submission. Without a reviewer, the department's Team Lead.
create or replace function alerts.rule_task_review_waiting(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('task_review_waiting:' || t.id)::text, 'task'::text, t.id, o.owner,
         alerts.rule_severity('task_review_waiting'),
         'Review waiting: ' || t.key,
         'Review by ' || alerts.name_of(o.owner) || ', submitted ' || alerts.at_text(t.submitted_at) || '.',
         '/tasks/' || t.key, null::text, t.brand_id, t.department_id
  from public.tasks t
  cross join lateral (select coalesce(t.reviewer_id, alerts.lead_of(t.department_id, t.assignee_id)) as owner) o
  where t.status in ('submitted', 'under_review') and t.submitted_at is not null
    and (t.reviewed_at is null or t.reviewed_at < t.submitted_at)
    and o.owner is not null
    and work.add_working_hours(t.submitted_at,
                               alerts.num('task_review_waiting', 'working_days', 1) * work.day_hours(), o.owner) <= p_now;
$$;

-- daily_update_missing: no submitted daily update by the cut-off (params.cutoff, IST) on a working day of
-- someone who must submit (spec: people.daily_update_required, working_days, holidays; docs/02 F10):
-- daily_update_required, active, onboarding or on notice, with access, joined by that day, not on
-- approved leave, and in the system by that day (people.created_at: nobody owes updates for the days
-- before their record existed, so going live raises nothing for the past). One alert per person and
-- day. The last 7 days are checked; an alert already open for an
-- older day stays until that update is submitted (or a person resolves it), so it never clears by
-- itself without the update. It does clear when the person no longer owes updates (left, lost access,
-- no longer required) or the day became approved leave. Record: the person (records about a person are HR's content, so the
-- Founder, the Business Head and the line read it through the owner path: the text says only that the
-- update is missing, never what it holds). The 18:00 reminder (params.remind) is a notification, not an
-- alert: TODO(P1-T15) sends daily_update_reminder.
create or replace function alerts.rule_daily_update_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select work.local_date(p_now) as today,
           (p_now at time zone work.time_zone())::time as now_local,
           alerts.txt('daily_update_missing', 'cutoff', '19:00') as cutoff
  ), win as (
    select p.id as person, g.day
    from c cross join lateral (select c.today - i as day from generate_series(0, 7) i) g
    join public.people p on p.daily_update_required
                        and p.employment_status in ('active', 'onboarding', 'notice')
                        and (p.joined_on is null or p.joined_on <= g.day)
                        and work.local_date(p.created_at) <= g.day
    where (g.day < c.today or c.now_local >= c.cutoff::time)
      and work.is_working_day(g.day, p.id)
  ), kept as (
    select a.record_id as person, split_part(a.dedupe_key, ':', 3)::date as day
    from public.alerts a
    where a.rule_code = 'daily_update_missing' and a.state in ('open', 'acknowledged', 'snoozed')
      and a.record_id is not null and split_part(a.dedupe_key, ':', 3) ~ '^\d{4}-\d{2}-\d{2}$'
  ), cand as (
    select person, day from win union select person, day from kept
  )
  select ('daily_update_missing:' || x.person || ':' || x.day)::text, 'person'::text, x.person, x.person,
         alerts.rule_severity('daily_update_missing'),
         'Daily update missing: ' || alerts.day_text(x.day),
         alerts.name_of(x.person) || ' has not submitted the daily update for ' || alerts.day_text(x.day)
           || ' (cut-off ' || (select cutoff from c) || ').',
         '/updates'::text, null::text, null::uuid, p.department_id
  from cand x join public.people p on p.id = x.person
  where p.daily_update_required and p.employment_status in ('active', 'onboarding', 'notice')
    and auth_hooks.person_has_access(p.id)
    and not exists (select 1 from public.leave_requests l
                    where l.person_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date)
    and not exists (select 1 from public.daily_updates du
                    where du.person_id = x.person and du.work_date = x.day and du.submitted_at is not null);
$$;

-- weekly_summary_missing: the Team Lead has not submitted the department's weekly summary by the due time
-- (params.due, "Mon 11:00" IST) of the week (department_summaries.week_start = that week's Monday, the
-- week the summary is due in; spec "week_start: Monday"). Departments led by a Team Lead with access
-- (docs/02 F10: "each Team Lead submits one"). An alert already open for an earlier week stays until that
-- summary is submitted.
create or replace function alerts.rule_weekly_summary_missing(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select (p_now at time zone work.time_zone()) as now_local,
           date_trunc('week', p_now at time zone work.time_zone())::date as monday,
           alerts.txt('weekly_summary_missing', 'due', 'Mon 11:00') as due
  ), dd as (
    select c.monday,
           (c.monday + (array_position(array['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], split_part(c.due, ' ', 1)) - 1)
            + split_part(c.due, ' ', 2)::time) as due_local,
           c.now_local, c.due
    from c
  ), win as (
    select d.id as department, dd.monday as week
    from dd cross join public.departments d
    join public.people l on l.id = d.lead_person_id and l.role = 'team_lead'
    where coalesce(d.active, true) and dd.now_local >= dd.due_local and auth_hooks.person_has_access(l.id)
  ), kept as (
    select a.record_id as department, split_part(a.dedupe_key, ':', 3)::date as week
    from public.alerts a
    where a.rule_code = 'weekly_summary_missing' and a.state in ('open', 'acknowledged', 'snoozed')
      and a.record_id is not null and split_part(a.dedupe_key, ':', 3) ~ '^\d{4}-\d{2}-\d{2}$'
  ), cand as (
    select department, week from win union select department, week from kept
  )
  select ('weekly_summary_missing:' || x.department || ':' || x.week)::text, 'department'::text, x.department,
         d.lead_person_id, alerts.rule_severity('weekly_summary_missing'),
         'Weekly summary missing: week of ' || to_char(x.week, 'DD Mon'),
         d.name || ': the weekly summary from ' || alerts.name_of(d.lead_person_id) || ' for the week of '
           || to_char(x.week, 'DD Mon') || ' was due ' || (select due from c) || '.',
         '/updates/weekly'::text, null::text, null::uuid, d.id
  from cand x join public.departments d on d.id = x.department
  where d.lead_person_id is not null
    and not exists (select 1 from public.department_summaries s
                    where s.department_id = x.department and s.week_start = x.week and s.submitted_at is not null);
$$;

-- blocker_unowned: an open blocker still missing an owner, a next action or a review date `hours` hours
-- after it was raised (spec: blockers.owner_id, next_action, review_on, status). Owner: the Team Lead of
-- the task's department, else of the project's, else the raiser's manager.
create or replace function alerts.rule_blocker_unowned(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('blocker_unowned:' || b.id)::text, 'blocker'::text, b.id,
         coalesce(alerts.lead_of(x.department_id, b.raised_by), (select p.manager_id from public.people p where p.id = b.raised_by)),
         alerts.rule_severity('blocker_unowned'),
         'Blocker incomplete' || coalesce(' on ' || t.key, ''),
         'Missing: ' || array_to_string(array_remove(array[
                case when b.owner_id is null then 'owner' end,
                case when nullif(btrim(coalesce(b.next_action, '')), '') is null then 'next action' end,
                case when b.review_on is null then 'review date' end], null), ', ')
           || '. Raised by ' || alerts.name_of(b.raised_by) || ' on ' || alerts.at_text(b.created_at) || '.',
         coalesce('/tasks/' || t.key, '/tasks'), null::text, coalesce(b.brand_id, t.brand_id, pr.brand_id), x.department_id
  from public.blockers b
  left join public.tasks t on t.id = b.task_id
  left join public.projects pr on pr.id = b.project_id
  cross join lateral (select coalesce(t.department_id, pr.department_id) as department_id) x
  where b.status = 'open'
    and (b.owner_id is null or nullif(btrim(coalesce(b.next_action, '')), '') is null or b.review_on is null)
    and b.created_at <= p_now - make_interval(hours => alerts.num('blocker_unowned', 'hours', 24)::int);
$$;

-- handoff_not_accepted: requested and not accepted within `working_days` working days of the receiving
-- Team Lead, or past due_on (spec: handoffs.status, due_on, created_at). Owner: the receiving
-- department's Team Lead.
create or replace function alerts.rule_handoff_not_accepted(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('handoff_not_accepted:' || h.id)::text, 'handoff'::text, h.id, td.lead_person_id,
         alerts.rule_severity('handoff_not_accepted'),
         'Handoff not accepted: ' || fd.name || ' to ' || td.name,
         fd.name || ' asked ' || td.name || ' on ' || alerts.at_text(h.created_at) || ', due '
           || alerts.day_text(h.due_on) || '; not yet accepted by ' || alerts.name_of(td.lead_person_id),
         '/tasks'::text, null::text, h.brand_id, h.to_department_id
  from public.handoffs h
  join public.departments td on td.id = h.to_department_id
  join public.departments fd on fd.id = h.from_department_id
  where h.status = 'requested' and td.lead_person_id is not null
    and (h.due_on < work.local_date(p_now)
         or work.add_working_hours(h.created_at,
                                   alerts.num('handoff_not_accepted', 'working_days', 1) * work.day_hours(),
                                   td.lead_person_id) <= p_now);
$$;

-- remark_overdue: a remark with an owner past due_at while open or reopened (spec; docs/03 §1 Overdue;
-- notes never go overdue). Medium; high for an escalation. Record: the remark ('thread'), so the alert is
-- read by the remark's readers and through the owner path. The text never repeats the remark's label or
-- message: a remark on a person record is HR's content. The link is the generic /inbox?thread=<id>, not
-- the record's page, so no record slug (a brand slug is the brand's name) reaches the alert (QA note 4).
create or replace function alerts.rule_remark_overdue(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('remark_overdue:' || t.id)::text, 'thread'::text, t.id, t.assignee_id,
         case when t.type = 'escalation' then alerts.max_severity(alerts.rule_severity('remark_overdue'), 'high')
              else alerts.rule_severity('remark_overdue') end,
         'Remark not answered',
         initcap(left(threads.type_phrase(t.type), 1)) || substr(threads.type_phrase(t.type), 2) || ' for '
           || alerts.name_of(t.assignee_id) || ' was due ' || alerts.at_text(t.due_at) || '.',
         '/inbox'::text, 'thread=' || t.id, t.brand_id, t.department_id
  from public.threads t
  where t.type <> 'note' and t.assignee_id is not null and t.due_at < p_now and t.status in ('open', 'reopened');
$$;

-- decision_overdue: an open decision past required_by (a date, IST) (spec: decisions.required_by,
-- status, decider_id).
create or replace function alerts.rule_decision_overdue(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('decision_overdue:' || d.id)::text, 'decision'::text, d.id, d.decider_id, alerts.rule_severity('decision_overdue'),
         'Decision overdue',
         'A decision for ' || alerts.name_of(d.decider_id) || ' was needed by ' || alerts.day_text(d.required_by) || '.',
         '/decisions'::text, null::text, d.brand_id, null::uuid
  from public.decisions d
  where d.status = 'open' and d.required_by < work.local_date(p_now);
$$;

-- access_request_pending: pending more than `hours` hours (spec: access_requests.status, created_at).
-- Owner: who decides it (can_decide_access_request): the Team Lead of the requester's department for a
-- requester without a managing post, else the requester's manager. Delegation routing is P1-T17's
-- (TODO(P1-T17)). The text names the requester and the kind of thing asked for, never the reason or which
-- brand or project.
create or replace function alerts.rule_access_request_pending(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('access_request_pending:' || r.id)::text, 'access_request'::text, r.id, o.owner,
         alerts.rule_severity('access_request_pending'),
         'Access request waiting',
         alerts.name_of(r.person_id) || ' asked for access to a ' || r.scope_type::text || ' on '
           || alerts.at_text(r.created_at) || '.',
         '/inbox'::text, null::text, null::uuid, p.department_id
  from public.access_requests r
  join public.people p on p.id = r.person_id
  cross join lateral (
    select case when p.role not in ('founder', 'business_head', 'digital_marketing_head', 'operations_head',
                                     'sales_head', 'team_lead')
                     and exists (select 1 from public.departments d join public.people l on l.id = d.lead_person_id
                                 where d.id = p.department_id and l.role = 'team_lead' and l.id <> p.id)
                then (select d.lead_person_id from public.departments d where d.id = p.department_id)
                else p.manager_id end as owner) o
  where r.status = 'pending'
    and r.created_at <= p_now - make_interval(hours => alerts.num('access_request_pending', 'hours', 24)::int);
$$;

-- capacity_overload: open effort points above `pct`% of the person's weekly capacity for 2 weeks (spec:
-- tasks.effort, status, people.capacity_points_per_week). Checked now, 7 days ago and 14 days ago: a task
-- counts at a time if it existed then and was not yet approved, closed or cancelled (when it was
-- cancelled: its latest cancelled event, else its last change), and is not a draft now. The past points
-- use today's assignee (there is no assignment history). Record: the person; the text states the limit,
-- not the person's numbers. Owner: their Team Lead, else their manager.
create or replace function alerts.rule_capacity_overload(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as (
    select x.assignee_id, alerts.effort_points(x.effort) as pts, x.created_at,
           case x.status
             when 'approved' then coalesce(x.approved_at, x.updated_at)
             when 'closed' then coalesce(x.closed_at, x.approved_at, x.updated_at)
             when 'cancelled' then coalesce((select max(e.at) from public.task_events e
                                             where e.task_id = x.id and e.to_value = 'cancelled'), x.updated_at)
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

-- Owner only, like the engine.
revoke all on all functions in schema alerts from public, anon, authenticated, service_role;
