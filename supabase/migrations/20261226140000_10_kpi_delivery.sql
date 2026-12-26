-- P4-T03: the KPIs of the delivery side (docs/06; formulas in kpi_definitions): Team Leads (TL-01 to TL-07),
-- employees (EMP-01 to EMP-06) and the scorecards of Social media, Performance ads, SEO, Influencer, Studio, AI and
-- Tech. The engine, its rules and the three states of a row: 20261226010000_10_kpi_engine. Nothing of it changes.
--
-- Who gets a row
--   TL-01 to TL-07        every department, and each Team Lead over the departments they led at the end of the period.
--   a department's KPIs   the department, and the Team Lead who led it at the end of the period.
--   EMP-01 to EMP-06      each employee, over their own work.
--
-- Unlike numbers are never added up or divided (G-11): platforms, currencies, kinds of conversion, attribution windows
-- (Meta and Google count conversions by different ones), metrics. ADS-03 to ADS-05, SOC-04, SEO-02, INF-05 and AI-03
-- give one number only when there is one kind. When there are several, the row has no number of its own: numerator
-- and value null, denominator 0, breakdown {"by": "status", "key": "split_only"} and each kind apart.
--
-- A period that has ended keeps what it had (docs/02 F19):
--   due in the period      kpi.due_records: the due date that was in force, and the row as it stood then.
--   dated in the period    kpi.delivery_dated: the row as it stood at a fixed moment after the period. A period closes 7
--   days after its last day (30 for the content of creators), and a record belongs to one period only (kpi.delivery_day):
--   a day put right before that moves it, a day put right later does not.
--   found or filled in after the work (a wrong post, a result in the change log, a handover check, rework, a creator's
--   answer, approved leave): it counts when it is recorded before the period closes.
--   synced numbers (ads, social, SEO) are not in the audit log and have no history: a period is worked out again with
--   what is stored, every night until the end of the period after it (kpi.compute_all), then never. Ads take longer:
--   Google books a conversion on the day of the click, up to 31 days back (docs/07 section 6), so ADS-02 to ADS-05 are
--   worked out until then by a job of their own (section M).
--
-- While a row can still change its breakdown says so and until when (kpi.delivery_open).
-- Missing input is named in the breakdown where the row alone does not tell: {"by": "left_out", "key": the reason}.
-- Days in an ad account's or a platform's own time zone are taken as they are stored (P3-T02 to P3-T06).
-- TODO(Q-14): work on internal brands counts; client reports and client issues are those of client brands only.

-- =====================================================================================================
-- Until when a row can change
-- =====================================================================================================
-- The days after a period in which something can still count for it: 7 for what is found after the work, 30 for the results
-- and rights of creators' posts, 31 for conversions (docs/07 section 6). null: until the end of the next period, for a
-- date that is typed late or a number that is synced late. 0: only what the database times itself.
create function kpi.delivery_open_days(p_code text) returns int
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_code in ('TL-04', 'TL-07', 'EMP-04', 'EMP-05', 'SOC-06', 'ADS-06', 'ADS-07', 'INF-01', 'INF-02', 'INF-04',
                              'STU-03', 'STU-05', 'STU-06', 'AI-03', 'AI-05', 'TEC-03', 'TEC-04', 'TEC-05') then 7
              when p_code in ('INF-05', 'INF-06') then 30
              when p_code in ('ADS-02', 'ADS-03', 'ADS-04', 'ADS-05') then 31
              when p_code in ('SOC-01', 'SOC-04', 'SOC-05', 'ADS-01', 'SEO-01', 'SEO-02', 'SEO-03', 'SEO-06', 'INF-03', 'AI-04', 'TEC-02') then null
              else 0 end;
$$;
create function kpi.delivery_open_text(p_code text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case d when 7 then ' What is recorded or put right within 7 days after the period still counts.'
                when 30 then ' What is recorded within 30 days after the period still counts.'
                when 31 then ' Conversions still arrive for 31 days after the period.'
                when 0 then '' else ' What is entered or synced late counts until the end of the next period.' end
  from (select kpi.delivery_open_days(p_code) as d) x;
$$;
-- A row that can still change says so, with the last day of that as yyyymmdd (a breakdown holds numbers only):
-- {"by": "status", "key": "still_open", "num": 1} (as P4-T02) and {"by": "open_until", "key": "yyyymmdd", "num": 20261207}.
-- The run of the night after that day takes both away. A row with no numbers says "incomplete" already.
create function kpi.delivery_open(p_row kpi.result, p_code text, p_to date) returns kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_cadence public.period_type;
  v_end date;
  v_last date;
begin
  select d.cadence into v_cadence from public.kpi_definitions d where d.code = p_code;
  v_end := (kpi.period_of(v_cadence, p_to)).period_end;
  v_last := coalesce(v_end + kpi.delivery_open_days(p_code), (kpi.period_of(v_cadence, v_end + 1)).period_end);
  if work.local_date(now()) <= v_last and num_nonnulls(p_row.numerator, p_row.denominator) > 0 then
    p_row.breakdown := coalesce(p_row.breakdown, '[]') || jsonb_build_array(jsonb_build_object('by', 'status', 'key', 'still_open', 'num', 1),
                         jsonb_build_object('by', 'open_until', 'key', 'yyyymmdd', 'num', to_char(v_last, 'YYYYMMDD')::int));
  end if;
  return p_row;
end $$;

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create function kpi.registry_delivery()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  select v.code, v.snapshot, v.records, v.measures || kpi.delivery_open_text(v.code) from (values
    ('TL-01',  false, '{milestone}'::text[], 'Milestones of the department''s projects accepted by their due date, out of those due.'),
    ('TL-02',  false, '{task}', 'Tasks approved or closed by their due time, out of those due, each with its effort points (1, 2, 3, 5, 8).'),
    ('TL-03',  false, '{task,milestone,content_item,studio_item,campaign_creator,ad_creative}', 'First reviews that approved, out of first reviews.'),
    ('TL-04',  false, '{daily_update,person}', 'Daily updates sent by the cut-off, out of those due. A missed one shows the person.'),
    ('TL-05',  false, '{blocker}', 'Open blockers with an owner, the impact, a next action and a review day, out of open blockers at the end of the day.'),
    ('TL-06',  false, '{task,content_item,studio_item}', 'Submissions reviewed within the review time (settings), out of those whose time ended in the period.'),
    ('TL-07',  false, '{thread,client_issue}', 'Feedback remarks and client issues that came in. Breakdown: open and closed at the end of the period. Not scored.'),
    ('EMP-01', false, '{task}', 'Own tasks approved or closed by their due time, out of those due, each with its effort points (1, 2, 3, 5, 8).'),
    ('EMP-02', false, '{task}', 'Own tasks handed in by their due time, out of those due.'),
    ('EMP-03', false, '{task,milestone,content_item,studio_item}', 'First reviews of own work that approved, out of first reviews. Breakdown: the reviewers'' scores, points and how many.'),
    ('EMP-04', false, '{daily_update,person}', 'Own daily updates sent by the cut-off, out of those due.'),
    ('EMP-05', false, '{handoff,task}', 'Accepted handoffs with complete notes and closed tasks with a link, out of all of them. Breakdown: handoffs and tasks.'),
    ('EMP-06', false, '{thread}', 'Remarks answered or done by their reply-by time, out of those due.'),
    ('SOC-01', false, '{content_item}', 'Approved posts published on their planned day, out of approved posts planned.'),
    ('SOC-02', false, '{content_item}', 'Posts approved a day before their planned time, out of posts whose deadline came. Not posts that were planned on the day itself.'),
    ('SOC-03', false, '{content_item}', 'First reviews of posts that approved, out of first reviews.'),
    ('SOC-04', false, '{social_account}', 'Reach, engagement rate, saves, shares and clicks of each platform against its own average of the 90 days before. Never one number for several.'),
    ('SOC-05', false, '{client_report}', 'Social client reports sent by their due time, out of those due.'),
    ('SOC-06', false, '{content_item}', 'Posts published without a mistake, out of posts published. Breakdown: posts whose tick nobody ever changed; they count as right.'),
    ('ADS-01', false, '{ad_campaign}', 'Campaigns that ran by their planned day, out of campaigns planned.'),
    ('ADS-02', false, '{ad_account}', 'Spend of the month to the last whole day against the budget for those days, in paise. Breakdown: by platform; accounts too slow, on pace and too fast (from the 5th on).'),
    ('ADS-03', false, '{ad_account}', 'Spend per lead, in paise: qualified leads where the client''s CRM gives them, else platform leads. Each platform and kind of lead apart.'),
    ('ADS-04', false, '{ad_account}', 'Spend per purchase, or per result of the account''s objective, in paise. Each platform and kind of result apart.'),
    ('ADS-05', false, '{ad_account}', 'Attributed revenue against spend of sales accounts, in paise. Each platform apart.'),
    ('ADS-06', false, '{ad_campaign}', 'Running priority campaigns whose last tracking check of the week was all right, out of those checked.'),
    ('ADS-07', false, '{ad_account}', 'Changes written down with reason and result, for each account that ran ads in the week.'),
    ('SEO-01', false, '{seo_issue}', 'Priority issues agreed for the month that were fixed, out of those agreed.'),
    ('SEO-02', false, '{seo_site}', 'Organic clicks, and organic sessions, against the same days last year, else the three months before. Never one number for both.'),
    ('SEO-03', false, '{seo_site}', 'Organic key events (each site''s own, as set up in Google Analytics).'),
    ('SEO-04', false, '{seo_site}', 'Tracked keywords at or above their target position, out of tracked keywords. One that Google no longer shows is not.'),
    ('SEO-05', false, '{task}', 'Tasks of the SEO department closed by their due time, out of those due.'),
    ('SEO-06', false, '{client_report}', 'SEO client reports sent by their due time with a summary, out of those due.'),
    ('INF-01', false, '{campaign_creator}', 'Creators the client accepted, out of creators sent to the client.'),
    ('INF-02', false, '{creator}', 'Creators who answered, out of creators contacted.'),
    ('INF-03', false, '{campaign_creator}', 'Creator content received by its due day, out of content due.'),
    ('INF-04', false, '{campaign_creator}', 'Live posts with the ad disclosure and approved, out of live posts reviewed.'),
    ('INF-05', false, '{campaign_creator}', 'Reach, engagements, clicks and leads of the posts that went live, by platform and campaign objective. Never one number.'),
    ('INF-06', false, '{campaign_creator}', 'Content received with a usage-rights end day and the signed agreement, out of content received.'),
    ('STU-01', false, '{studio_item}', 'Shoots that were past the shoot stage at the end of the shoot day, out of shoots planned.'),
    ('STU-02', false, '{studio_item}', 'Shoots whose brief was ready before the shoot day, out of shoots planned.'),
    ('STU-03', false, '{studio_item}', 'Median days from the shoot to the delivery, of items delivered (denominator: how many).'),
    ('STU-04', false, '{studio_item}', 'First internal reviews of Studio items that approved, out of first reviews.'),
    ('STU-05', false, '{studio_item}', 'Items delivered that needed rework for a mistake of ours, out of items delivered.'),
    ('STU-06', false, '{studio_item}', 'Items delivered with their files and a checked handover, out of items delivered.'),
    ('AI-01',  false, '{milestone}', 'AI milestones accepted by the end of the period, out of those due in it.'),
    ('AI-02',  false, '{task}', 'AI tasks approved at their first review, out of tasks first reviewed.'),
    ('AI-03',  false, '{evaluation}', 'The latest evaluation of each metric against its target. Never one number for several metrics or projects.'),
    ('AI-04',  false, '{defect}', 'Open critical and high defects at the end of the period. Breakdown: by age and by severity.'),
    ('AI-05',  false, '{release}', 'AI releases with no rollback and no incident, out of releases.'),
    ('AI-06',  false, '{project}', 'AI projects whose documentation was complete at their milestone, out of projects with a milestone due.'),
    ('TEC-01', false, '{milestone,task}', 'Tech milestones and tasks accepted by the end of the period, out of those due in it. Breakdown: each apart.'),
    ('TEC-02', false, '{defect}', 'Critical and high defects fixed by their due day, out of those due.'),
    ('TEC-03', false, '{release}', 'Tech releases with no rollback and no critical incident, out of releases.'),
    ('TEC-04', false, '{incident}', 'Tech incidents that started. Breakdown: by severity, still down, and the median minutes to restore of each severity.'),
    ('TEC-05', false, '{release}', 'Tech releases rolled back or that caused an incident, out of releases.'),
    ('TEC-06', false, '{project}', 'Tech projects in UAT, live or finished in the period whose documentation was complete, out of those projects.')) v(code, snapshot, records, measures);
$$;

-- =====================================================================================================
-- A. Subjects
-- =====================================================================================================
create function kpi.delivery_dept(p_code text) returns uuid[]
  language sql stable set search_path = public, pg_temp as $$
  select array(select d.id from public.departments d where d.code = p_code);
$$;
-- The Team Lead scorecard: every Team Lead over what they led, and every department.
create function kpi.delivery_lead_rows(p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.each_lead(p_from, p_to) || kpi.departments(null, p_to);
$$;
-- The scorecard of one department: the department, and whoever led it as a Team Lead at the end of the period.
create function kpi.delivery_dept_rows(p_code text, p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.department(p_code) || (
    select coalesce(array_agg(row('person', p, false, null, array[d.id], null)::kpi.subject), '{}')
    from public.departments d cross join kpi.people_of('team_lead', p_from, p_to) p
    where d.code = p_code and kpi.was('departments', d.id, 'lead_person_id', (select kpi.day_end(p_to)), d.lead_person_id::text) = p::text);
$$;

-- =====================================================================================================
-- B. How things stood
-- =====================================================================================================
-- WHICH WEEK, MONTH OR CYCLE A RECORD BELONGS TO, by a date that people can put right. Worked out from its history alone,
-- whichever period asks, so that a record is in one period only. A period closes p_close days after its last day. The date
-- moves with each correction, except:
--   * once its period has closed with it, it stays there;
--   * a correction into a period that has closed already is not followed: the date before it stays.
-- null: it has no date, or its date was entered after its period had closed (that period is final).
create function kpi.delivery_day(p_table text, p_id uuid, p_column text, p_kind public.period_type, p_close int, p_now jsonb) returns text
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  a record;
  v text;
  v_first boolean := true;
  v_close timestamptz;
  v_created timestamptz := (p_now ->> 'created_at')::timestamptz;
begin
  for a in select l.at, l.before ->> p_column as old, l.after ->> p_column as new from public.audit_log l
           where l.table_name = p_table and l.record_id = p_id and l.action = 'update' and l.before ->> p_column is distinct from l.after ->> p_column
           order by l.at, l.id
  loop
    if v_first then
      v := a.old;
      v_first := false;
    end if;
    if v is not null then
      v_close := kpi.day_end((kpi.period_of(p_kind, kpi.due_day(v))).period_end + p_close);
      if v_created < v_close and a.at >= v_close then
        return v;
      end if;
    end if;
    if a.new is null or a.at < kpi.day_end((kpi.period_of(p_kind, kpi.due_day(a.new))).period_end + p_close) then
      v := a.new;
    end if;
  end loop;
  if v_first then
    v := p_now ->> p_column;
  end if;
  if v is null or v_created >= kpi.day_end((kpi.period_of(p_kind, kpi.due_day(v))).period_end + p_close) then
    return null;
  end if;
  return v;
end $$;

-- The records that belong to the days counted, each as it stood p_days days after the last of them (today, until then), with
-- the date it belongs to in p_column.
--   p_kind    the period of the KPI; null: a date the database sets and nobody changes
--   p_close   days until a period closes for a correction of the date: 7, or p_days when that is more
--   p_only    a condition on the row t, as in kpi.due_records
create function kpi.delivery_dated(p_table text, p_column text, p_kind public.period_type, p_from date, p_to date, p_days int default 0,
                                   p_only text default 'true', p_close int default null)
  returns table (id uuid, was jsonb, now jsonb)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_kind is null then
    return query execute format($q$
      select t.id, kpi.row_at(%1$L, t.id, $3, to_jsonb(t)), to_jsonb(t) from public.%1$I t
      where (%3$s) and t.%2$I >= $1 and t.%2$I < $2 $q$, p_table, p_column, p_only)
      using kpi.day_start(p_from), kpi.day_end(p_to), kpi.day_end(p_to + p_days);
    return;
  end if;
  -- The log is read from a year before: no date is entered longer ahead of its day than that.
  return query execute format($q$
    with cand as (
      select t.id, to_jsonb(t) as now from public.%1$I t
      where (%3$s)
        and ((t.%2$I >= $3 and t.%2$I < $4)
             or t.id in (select a.record_id from public.audit_log a
                         where a.table_name = %1$L and a.action = 'update' and a.at >= $3 - interval '366 days'
                           and a.before ->> %2$L is distinct from a.after ->> %2$L
                           and kpi.due_day(a.before ->> %2$L) between $1 and $2))
    ), d as (
      select c.id, c.now, kpi.delivery_day(%1$L, c.id, %2$L, $6, $7, c.now) as day from cand c
    )
    select d.id, kpi.row_at(%1$L, d.id, $5, d.now) || jsonb_build_object(%2$L, d.day), d.now
    from d where kpi.due_day(d.day) between $1 and $2 $q$, p_table, p_column, p_only)
    using p_from, p_to, kpi.day_start(p_from), kpi.day_end(p_to), kpi.day_end(p_to + p_days), p_kind, coalesce(p_close, greatest(p_days, 7));
end $$;

-- A setting as it was at p_at, so that a new value does not judge old work. p_now: its value today.
create function kpi.delivery_config(p_table text, p_key_column text, p_key text, p_column text, p_at timestamptz, p_now jsonb) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select a.before from public.audit_log a
                   where a.table_name = p_table and a.action = 'update' and a.at >= p_at and a.before ->> p_key_column = p_key
                   order by a.at, a.id limit 1) -> p_column, p_now);
$$;

-- The first time a column was in one of the states: when the row was added in it, else the change that brought it there.
create function kpi.delivery_first_in(p_table text, p_id uuid, p_column text, p_states text[], p_now jsonb) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select case
    when coalesce((select a.before from public.audit_log a where a.table_name = p_table and a.record_id = p_id and a.action = 'update'
                   order by a.at, a.id limit 1), p_now) ->> p_column = any (p_states) then (p_now ->> 'created_at')::timestamptz
    else (select min(a.at) from public.audit_log a
          where a.table_name = p_table and a.record_id = p_id and a.action = 'update' and a.after ->> p_column = any (p_states)) end;
$$;

-- For a KPI of one department, a condition for p_only: the tasks that are in it, and those that left it since p_from. Which
-- department a task was in at the moment that counts is judged later; this only keeps everybody else's out of the work.
create function kpi.delivery_tasks_of(p_dept text, p_from date) returns text
  language sql stable set search_path = public, pg_temp as $$
  select format('t.department_id = any (%L::uuid[]) or t.id = any (%L::uuid[])', kpi.delivery_dept(p_dept)::text,
    array(select a.record_id from public.audit_log a
          where a.table_name = 'tasks' and a.action = 'update' and a.at >= (select kpi.day_start(p_from))
            and a.before ->> 'department_id' = any ((select kpi.delivery_dept(p_dept)::text[])::text[])
            and a.after ->> 'department_id' is distinct from a.before ->> 'department_id')::text);
$$;

-- Approved or closed before p_by, as the row stood then or as it is today; null (missing) when it is done and has no
-- time. Undone later: it was still done in time.
create function kpi.delivery_task_done(p_was jsonb, p_now jsonb, p_by timestamptz) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select case
    when bool_or(x.done and x.at < p_by) then true
    when bool_or(x.today and x.done and x.at is null) then null
    else false end
  from (select v.r ->> 'status' in ('approved', 'closed') as done, v.today,
               least((v.r ->> 'approved_at')::timestamptz, (v.r ->> 'closed_at')::timestamptz) as at
        from (values (p_was, false), (p_now, true)) v(r, today)) x;
$$;

-- Whose work a reviewed record was, and of which department, at a moment.
create function kpi.delivery_home(p_type text, p_id uuid, p_at timestamptz, out person_id uuid, out department_id uuid)
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  case p_type
    when 'task' then
      select kpi.row_at('tasks', t.id, p_at, to_jsonb(t)) into v from public.tasks t where t.id = p_id;
      person_id := (v ->> 'assignee_id')::uuid;
      department_id := (v ->> 'department_id')::uuid;
    when 'milestone' then
      select kpi.row_at('projects', p.id, p_at, to_jsonb(p)) into v
      from public.milestones m join public.projects p on p.id = m.project_id where m.id = p_id;
      person_id := (v ->> 'owner_id')::uuid;
      department_id := (v ->> 'department_id')::uuid;
    when 'content_item' then
      select kpi.was('content_items', c.id, 'owner_id', p_at, c.owner_id::text)::uuid into person_id from public.content_items c where c.id = p_id;
    when 'studio_item' then
      select kpi.was('studio_items', s.id, 'owner_id', p_at, s.owner_id::text)::uuid into person_id from public.studio_items s where s.id = p_id;
    when 'campaign_creator' then
      department_id := (kpi.delivery_dept('influencer'))[1];
    when 'ad_creative' then
      department_id := (kpi.delivery_dept('performance_ads'))[1];
    else null;
  end case;
  if p_type in ('content_item', 'studio_item') then
    select kpi.was('people', p.id, 'department_id', p_at, p.department_id::text)::uuid into department_id from public.people p where p.id = person_id;
  end if;
end $$;

create function kpi.delivery_project_dept(p_project uuid, p_at timestamptz) returns uuid
  language sql stable set search_path = public, pg_temp as $$
  select kpi.was('projects', p.id, 'department_id', p_at, p.department_id::text)::uuid from public.projects p where p.id = p_project;
$$;

-- Did we work for the brand at the end of the days counted?
create function kpi.delivery_brand_live(p_brand uuid, p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(kpi.was('brands', b.id, 'status', (select kpi.day_end(p_to)), b.status::text) in ('onboarding', 'active', 'notice'), false)
  from public.brands b where b.id = p_brand;
$$;

-- =====================================================================================================
-- C. Numbers of several kinds
-- =====================================================================================================
-- One kind of number: of what metric ("by") and of what key, with its two parts. left_out: a record that could not be
-- counted and why; it has no parts.
create type kpi.delivery_group as ("by" text, key text, num numeric, den numeric, left_out text, source_ids uuid[]);

-- Groups to results, the same for every subject. Groups with the same "by" and key are added up, others never.
--   p_names   {value, numerator, denominator}: how the breakdown names the three numbers of each key; null: one entry
--             of by, key, num, den
--   p_inr     which of the three are paise
--   p_split   never one number, even when there is one kind
--   p_extra   more breakdown entries
create function kpi.delivery_split(p_groups kpi.delivery_group[], p_tracked boolean, p_subjects kpi.subject[],
                                   p_names text[] default null, p_inr boolean[] default '{false,false,false}',
                                   p_split boolean default false, p_extra jsonb default null)
  returns setof kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  r kpi.result;
  g record;
  v_kinds int;
  v_left int;
  v_value numeric;
  v_break jsonb := '[]';
begin
  select count(distinct (x."by", x.key)) filter (where x.left_out is null), count(*) filter (where x.left_out is not null)
    into v_kinds, v_left from unnest(p_groups) x;
  r.data_complete := v_left = 0 and (coalesce(p_tracked, false) or v_kinds > 0);
  r.source_record_ids := array(select distinct i from unnest(p_groups) x, unnest(x.source_ids) i where x.left_out is null and i is not null order by i);
  if v_kinds = 0 and r.data_complete then
    r.numerator := 0;
    r.denominator := 0;
  elsif v_kinds > 1 or (p_split and v_kinds > 0) then
    r.denominator := 0;
    v_break := '[{"by": "status", "key": "split_only", "num": 1}]';
  end if;
  for g in select x."by", x.key, sum(x.num) as num, sum(x.den) as den from unnest(p_groups) x where x.left_out is null
           group by x."by", x.key order by x."by", x.key
  loop
    v_value := trim_scale(round(g.num / nullif(g.den, 0), case when p_inr[1] then 0 else 4 end));
    if v_kinds = 1 and not p_split then
      r.numerator := g.num;
      r.denominator := g.den;
      r.actual_value := v_value;
    end if;
    if p_names is null then
      v_break := v_break || jsonb_strip_nulls(jsonb_build_object('by', g."by", 'key', g.key, 'num', trim_scale(round(g.num, 4)), 'den', trim_scale(round(g.den, 4))));
    else
      if v_value is not null then
        v_break := v_break || jsonb_strip_nulls(jsonb_build_object('by', p_names[1], 'key', g.key, 'num', v_value, 'unit', case when p_inr[1] then 'inr' end));
      end if;
      v_break := v_break || jsonb_strip_nulls(jsonb_build_object('by', p_names[2], 'key', g.key, 'num', trim_scale(g.num), 'unit', case when p_inr[2] then 'inr' end))
                         || jsonb_strip_nulls(jsonb_build_object('by', p_names[3], 'key', g.key, 'num', trim_scale(g.den), 'unit', case when p_inr[3] then 'inr' end));
    end if;
  end loop;
  v_break := v_break || coalesce(p_extra, '[]') || coalesce((
    select jsonb_agg(jsonb_build_object('by', 'left_out', 'key', y.left_out, 'num', y.n) order by y.left_out)
    from (select x.left_out, count(*) as n from unnest(p_groups) x where x.left_out is not null group by x.left_out) y), '[]');
  r.breakdown := nullif(v_break, '[]');
  return query select s.subject_type, s.subject_id, r.numerator, r.denominator, r.actual_value, r.source_record_ids, r.data_complete, r.breakdown
               from unnest(p_subjects) s;
end $$;

-- =====================================================================================================
-- D. Facts shared by several KPIs
-- =====================================================================================================
-- Tasks due.
--   p_what     done (approved or closed), closed, handed_in
--   p_weight   count effort points, else tasks
--   p_by_end   done by the end of the days counted, else by the due time ("exactly on time" is on time)
--   p_dept     only what the KPIs of this department need
create function kpi.delivery_task_facts(p_from date, p_to date, p_what text, p_weight boolean, p_by_end boolean default false, p_dept text default null) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int * w.w, w.w, k.kept is null, null, array[(d.was ->> 'department_id')::uuid], array[(d.was ->> 'assignee_id')::uuid], array[d.id],
                       case when p_by_end and k.kept is not null then jsonb_build_object('accepted:tasks', k.kept::int, 'due:tasks', 1) end)::kpi.fact)
  from kpi.due_records('tasks', 'due_at', p_from, p_to, case when p_dept is null then 'true' else kpi.delivery_tasks_of(p_dept, p_from) end) d
  cross join lateral (select case when p_weight then nullif(alerts.effort_points((d.was ->> 'effort')::public.effort), 0) else 1 end as w) w
  cross join lateral (select case when p_by_end then (select kpi.day_end(p_to)) else d.over_at + interval '1 microsecond' end as moment,
                             case when p_by_end then kpi.row_at('tasks', d.id, (select kpi.day_end(p_to)), d.now) else d.was end as was) b
  cross join lateral (select case when w.w is null then null
      when p_what = 'closed' then kpi.kept(b.was, d.now, '{closed}', 'closed_at', b.moment)
      -- Handed in by then, whatever became of it. A task finished without being handed in counts by its end.
      when p_what = 'handed_in' then coalesce(least((d.was ->> 'submitted_at')::timestamptz, (d.now ->> 'submitted_at')::timestamptz) < b.moment, false)
                                     or kpi.delivery_task_done(d.was, d.now, b.moment)
      else kpi.delivery_task_done(b.was, d.now, b.moment) end as kept) k
  where d.was ->> 'status' <> 'cancelled';
$$;
create function kpi.delivery_tasks_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.tasks t where t.created_at < (select kpi.day_end(p_to)));
$$;

-- Milestones due, in the department their project had then. A project with no department is on no Team Lead's
-- scorecard. p_by_end: accepted by the end of the days counted, else by the due day.
create function kpi.delivery_milestone_facts(p_from date, p_to date, p_by_end boolean) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(k.kept::int, 1, k.kept is null, null, array[(p.was ->> 'department_id')::uuid], null, array[d.id],
                       case when p_by_end and k.kept is not null then jsonb_build_object('accepted:milestones', k.kept::int, 'due:milestones', 1) end)::kpi.fact)
  from kpi.due_records('milestones', 'due_on', p_from, p_to) d
  join public.projects pr on pr.id = (d.was ->> 'project_id')::uuid
  cross join lateral (select kpi.row_at('projects', pr.id, d.over_at, to_jsonb(pr)) as was) p
  cross join lateral (select case when p_by_end
      then kpi.kept(kpi.row_at('milestones', d.id, (select kpi.day_end(p_to)), d.now), d.now, '{accepted}', 'accepted_at', (select kpi.day_end(p_to)))
      else kpi.kept(d.was, d.now, '{accepted}', 'accepted_at', d.over_at) end as kept) k
  where d.was ->> 'status' <> 'cancelled' and p.was ->> 'status' <> 'cancelled' and p.was ->> 'department_id' is not null;
$$;

-- Our own reviews decided in the period (a client's answer is not one), as they stood when it ended, with whose work it
-- was on the day of the review. The rate is of the first round; the scores (p_scores) of every round.
create function kpi.delivery_review_facts(p_from date, p_to date, p_type text default null, p_scores boolean default false) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row(case when f.first then (r.was ->> 'decision' = 'approved')::int end, case when f.first then 1 end, false, null,
                       array_remove(array[h.department_id], null), array_remove(array[h.person_id], null), array[(r.was ->> 'record_id')::uuid],
                       case when p_scores and r.was ->> 'score' is not null
                            then jsonb_build_object('score_points:total', (r.was ->> 'score')::int, 'score_reviews:total', 1) end)::kpi.fact)
  from kpi.delivery_dated('reviews', 'decided_at', 'month', p_from, p_to) r
  cross join lateral (select (r.was ->> 'round')::int = 1 as first) f
  cross join lateral kpi.delivery_home(r.was ->> 'record_type', (r.was ->> 'record_id')::uuid, (r.was ->> 'decided_at')::timestamptz) h
  where r.was ->> 'kind' = 'internal' and (p_type is null or r.was ->> 'record_type' = p_type) and (f.first or p_scores);
$$;
create function kpi.delivery_reviews_tracked(p_to date, p_type text default null) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.reviews v where v.created_at < (select kpi.day_end(p_to)) and (p_type is null or v.record_type = p_type));
$$;
-- The first reviews of one kind of record, all for one department.
create function kpi.delivery_first_pass(p_type text, p_dept text, p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(f.num, f.den, f.missing, null, (select kpi.delivery_dept(p_dept)), null, f.source_ids, null)::kpi.fact)
     from unnest(kpi.delivery_review_facts(p_from, p_to, p_type)) f),
    'pct', kpi.delivery_reviews_tracked(p_to, p_type), kpi.delivery_dept_rows(p_dept, p_from, p_to)) r;
$$;

-- Daily updates due, as the alert daily_update_missing sees it, judged at each day's cut-off: who worked here and was
-- asked for updates, on one of their working days, no holiday and no approved leave. Leave that is approved within 7 days
-- after the period still counts. Before the first update of all nothing was asked for: no facts, not a miss for everyone.
create function kpi.delivery_update_facts(p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  with day as (
    select g::date as day, work.daily_update_due(g::date) as due from generate_series(p_from, p_to, interval '1 day') g
    where not exists (select 1 from public.holidays h where h.day = g::date)
  ), away as (
    select kpi.row_at('leave_requests', l.id, (select kpi.day_end(p_to + 7)), to_jsonb(l)) as was
    from public.leave_requests l where l.created_at < (select kpi.day_end(p_to + 7))
  ), owed as (
    select x.id, d.day, kpi.row_at('people', x.id, d.due, to_jsonb(x)) as was, x.exit_on
    from day d join public.people x on work.local_date(x.created_at) <= d.day
  )
  select array_agg(row((u.submitted_at is not null and not u.is_late)::int, 1, u.submitted_at is not null and u.is_late is null, null,
                       array_remove(array[(o.was ->> 'department_id')::uuid], null), array[o.id],
                       array[case when u.submitted_at is not null then u.id else o.id end], null)::kpi.fact)
  from owed o left join public.daily_updates u on u.person_id = o.id and u.work_date = o.day
  where exists (select 1 from public.daily_updates f where f.created_at < (select kpi.day_end(p_to)))
    and coalesce((o.was ->> 'daily_update_required')::boolean, false)
    and o.was ->> 'employment_status' in ('active', 'onboarding', 'notice')
    and coalesce((o.was ->> 'joined_on')::date <= o.day, true) and coalesce(o.exit_on >= o.day, true)
    and coalesce(nullif(o.was -> 'working_days', 'null'), to_jsonb(work.default_working_days())) @> to_jsonb(extract(isodow from o.day)::int)
    and not exists (select 1 from away a where (a.was ->> 'person_id')::uuid = o.id and a.was ->> 'status' = 'approved'
                    and o.day between (a.was ->> 'from_date')::date and (a.was ->> 'to_date')::date);
$$;
create function kpi.delivery_updates_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.daily_updates u where u.created_at < (select kpi.day_end(p_to)));
$$;

-- Client reports of a department due: of its own service (p_short, or a service of the department), or for all
-- services when the brand had a contract line of the department in the days reported on, by the contracts as they stood when
-- the report was due. p_summary: the write-up must
-- have been there when it was due. TODO(Q-14): client brands only.
create function kpi.delivery_report_facts(p_dept text, p_short text, p_summary boolean, p_from date, p_to date) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  with s as (
    select v.id, v.code from public.services v where v.department_id = any (kpi.delivery_dept(p_dept))
  )
  select array_agg(row((x.sent is not null and (not p_summary or btrim(coalesce(x.sent ->> 'summary', '')) <> ''))::int, 1, false,
                       null, (select kpi.delivery_dept(p_dept)), null, array[d.id], null)::kpi.fact)
  from kpi.due_records('client_reports', 'due_at', p_from, p_to) d
  cross join lateral jsonb_populate_record(null::public.client_reports, d.was) c join public.brands b on b.id = c.brand_id
  cross join lateral (select case when (d.was ->> 'sent_at')::timestamptz <= d.over_at then d.was
                                  when (d.now ->> 'sent_at')::timestamptz <= d.over_at then d.now end as sent) x
  where b.kind = 'client'
    and (c.service_code = p_short or c.service_code in (select s.code from s)
         or (coalesce(c.service_code, 'all') = 'all'
             and exists (select 1 from public.contracts k0 join public.contract_services cs0 on cs0.contract_id = k0.id
                         cross join lateral jsonb_populate_record(null::public.contracts, kpi.row_at('contracts', k0.id, d.over_at, to_jsonb(k0))) k
                         cross join lateral jsonb_populate_record(null::public.contract_services, kpi.row_at('contract_services', cs0.id, d.over_at, to_jsonb(cs0))) cs
                         where k0.created_at < d.over_at and cs0.created_at < d.over_at
                           and k.brand_id = c.brand_id and k.status <> 'draft' and cs.service_id in (select s.id from s)
                           and k.start_on <= c.period_end and coalesce(cs.start_on <= c.period_end, true)
                           and coalesce(k.end_on >= c.period_start, true) and coalesce(cs.end_on >= c.period_start, true))));
$$;
create function kpi.delivery_reports_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.client_reports x where x.created_at < (select kpi.day_end(p_to)));
$$;

-- =====================================================================================================
-- E. Team Leads
-- =====================================================================================================
create function kpi.tl_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_milestone_facts(p_from, p_to, false), 'pct', kpi.milestones_tracked(p_to),
                             kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-01', p_to) o;
$$;

create function kpi.tl_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_task_facts(p_from, p_to, 'done', true), 'pct', kpi.delivery_tasks_tracked(p_to),
                             kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-02', p_to) o;
$$;

create function kpi.tl_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_review_facts(p_from, p_to), 'pct', kpi.delivery_reviews_tracked(p_to),
                             kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-03', p_to) o;
$$;

create function kpi.tl_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_update_facts(p_from, p_to), 'pct', kpi.delivery_updates_tracked(p_to),
                             kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-04', p_to) o;
$$;

-- TL-05. Open at the end of the last day counted and placed in a department as in OPS-03, with the four fields as they
-- stood then.
create function kpi.tl_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with b as (
    select x.id, x.resolved_at, x.raised_by, kpi.row_at('blockers', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.blockers x where x.created_at < (select kpi.day_end(p_to))
  )
  select o.* from kpi.rollup(
    (select array_agg(row((b.was ->> 'owner_id' is not null and btrim(coalesce(b.was ->> 'impact', '')) <> ''
                           and btrim(coalesce(b.was ->> 'next_action', '')) <> '' and b.was ->> 'review_on' is not null)::int, 1,
                          b.was ->> 'status' = 'resolved' and b.was ->> 'resolved_at' is null, null,
                          array_remove(array[coalesce(
                            kpi.was('tasks', t.id, 'department_id', (select kpi.day_end(p_to)), t.department_id::text),
                            kpi.was('projects', pr.id, 'department_id', (select kpi.day_end(p_to)), pr.department_id::text),
                            case when pr.id is null then kpi.was('people', p.id, 'department_id', (select kpi.day_end(p_to)), p.department_id::text) end)::uuid], null),
                          null, array[b.id], null)::kpi.fact)
     from b left join public.tasks t on t.id = (b.was ->> 'task_id')::uuid
     left join public.projects pr on pr.id = (b.was ->> 'project_id')::uuid
     left join public.people p on p.id = b.raised_by
     where b.was ->> 'status' <> 'cancelled'
       and (b.was ->> 'status' = 'open' or b.was ->> 'resolved_at' is null or (b.was ->> 'resolved_at')::timestamptz >= (select kpi.day_end(p_to)))
       and coalesce(b.resolved_at >= (select kpi.day_end(p_to)), true)),
    'pct', exists (select 1 from public.blockers x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-05', p_to) o;
$$;

-- When a submission has to be reviewed: settings.review_sla_working_days (1) of office hours later, both as they were when
-- it was handed in, on the given weekdays. With today's office hours it is work.add_working_hours_on, else its loop.
create function kpi.delivery_review_due(p_from timestamptz, p_days int[]) returns timestamptz
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_sla jsonb := kpi.delivery_config('settings', 'key', 'review_sla_working_days', 'value', p_from, (select x.value from public.settings x where x.key = 'review_sla_working_days'));
  v_hours jsonb := kpi.delivery_config('settings', 'key', 'working_hours', 'value', p_from, (select x.value from public.settings x where x.key = 'working_hours'));
  v_allowed numeric := case when v_sla #>> '{}' ~ '^[0-9]{1,2}([.][0-9]+)?$' then (v_sla #>> '{}')::numeric else 1 end;
  v_start time;
  v_end time;
  v_day date := work.local_date(p_from);
  v_open time := (p_from at time zone work.time_zone())::time;
  v_left interval;
begin
  if p_from is null then
    return null;
  end if;
  begin
    v_start := (v_hours ->> 'start')::time;
    v_end := (v_hours ->> 'end')::time;
  exception when others then
    v_start := null;
  end;
  if v_start is null or v_end is null or v_end <= v_start or (v_start, v_end) = (select w.starts, w.ends from work.day_window() w) then
    return work.add_working_hours_on(p_from, v_allowed * work.day_hours(), p_days);
  end if;
  v_left := (v_end - v_start) * v_allowed::double precision;
  for i in 0 .. 3660 loop
    if extract(isodow from v_day)::int = any (p_days) and not exists (select 1 from public.holidays h where h.day = v_day) and greatest(v_open, v_start) < v_end then
      v_open := greatest(v_open, v_start);
      if v_left <= v_end - v_open then
        return (v_day + v_open + v_left) at time zone work.time_zone();
      end if;
      v_left := v_left - (v_end - v_open);
    end if;
    v_day := v_day + 1;
    v_open := time '00:00';
  end loop;
  return null;
end $$;
-- How many days before the period a submission that is due in it can be from: by the longest review time since then.
create function kpi.delivery_review_look_back(p_from date) returns int
  language sql stable set search_path = public, pg_temp as $$
  select 10 + 2 * ceil(max(case when x.v ~ '^[0-9]{1,2}([.][0-9]+)?$' then x.v::numeric else 1 end))::int
  from (select s.value #>> '{}' as v from public.settings s where s.key = 'review_sla_working_days'
        union all select (a.before -> 'value') #>> '{}' from public.audit_log a
        where a.table_name = 'settings' and a.action = 'update' and a.at >= (select kpi.day_start(p_from - 60)) and a.before ->> 'key' = 'review_sla_working_days'
        union all select '1') x;
$$;

-- What was handed in for review in the period, or shortly enough before it to be due in it, and when it was first decided (null: it still
-- waits). Tasks keep the time (reviews.submitted_at; tasks.submitted_at of the running submission). Posts and Studio items
-- keep none (P3-T05, P3-T08): there it is the move to internal review, from the audit log.
create function kpi.delivery_submissions(p_from date, p_to date)
  returns table (record_type text, record_id uuid, submitted_at timestamptz, decided_at timestamptz, reviewer_id uuid)
  language sql stable set search_path = public, pg_temp as $$
  with entered as materialized (
    select case a.table_name when 'content_items' then 'content_item' else 'studio_item' end as record_type, a.record_id, a.at
    from public.audit_log a
    where a.table_name in ('content_items', 'studio_items') and a.action = 'update'
      and a.at >= (select kpi.day_start(p_from - kpi.delivery_review_look_back(p_from))) and a.at < (select kpi.day_end(p_to))
      and 'internal_review' = coalesce(a.after ->> 'stage', a.after ->> 'status')
      and 'internal_review' is distinct from coalesce(a.before ->> 'stage', a.before ->> 'status')
  ), decided as (
    select v.record_type, v.record_id, v.reviewer_id, v.decided_at,
           coalesce(v.submitted_at, case when v.record_type <> 'task' then
             (select max(a.at) from public.audit_log a
              where a.table_name = v.record_type || 's' and a.record_id = v.record_id and a.action = 'update' and a.at <= v.decided_at
                and 'internal_review' = coalesce(a.after ->> 'stage', a.after ->> 'status')
                and 'internal_review' is distinct from coalesce(a.before ->> 'stage', a.before ->> 'status')) end) as submitted_at
    from public.reviews v
    where v.kind = 'internal' and v.record_type in ('task', 'content_item', 'studio_item') and v.decided_at >= (select kpi.day_start(p_from - kpi.delivery_review_look_back(p_from)))
  )
  select d.record_type, d.record_id, d.submitted_at, min(d.decided_at), (array_agg(d.reviewer_id order by d.decided_at))[1]
  from decided d where d.submitted_at < (select kpi.day_end(p_to)) group by 1, 2, 3
  union all
  select d.record_type, d.record_id, null, d.decided_at, d.reviewer_id from decided d where d.submitted_at is null
  union all
  select 'task', t.id, t.submitted_at, null, t.reviewer_id from public.tasks t
  where t.submitted_at >= (select kpi.day_start(p_from - kpi.delivery_review_look_back(p_from))) and t.submitted_at < (select kpi.day_end(p_to))
    and not exists (select 1 from public.reviews v where v.record_type = 'task' and v.record_id = t.id and v.decided_at >= t.submitted_at)
  union all
  select e.record_type, e.record_id, e.at, null, null from entered e
  where not exists (select 1 from public.reviews v where v.record_type = e.record_type and v.record_id = e.record_id and v.kind = 'internal' and v.decided_at >= e.at);
$$;

-- TL-06. A submission is due when the review time has passed (kpi.delivery_review_due), on the working days the reviewer had
-- then; exactly on time is on time. A review with no known submission cannot be judged: missing input on the day it was
-- decided. Something taken back or cancelled before its time ended was not due.
create function kpi.tl_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with w as materialized (
    select work.default_working_days() as days
  ), s as materialized (
    select x.*, kpi.delivery_review_due(x.submitted_at, case when c.days && '{1,2,3,4,5,6,7}'::int[] then c.days else w.days end) as due
    from w cross join kpi.delivery_submissions(p_from, p_to) x left join public.people p on p.id = x.reviewer_id
    cross join lateral (select translate(kpi.was('people', p.id, 'working_days', x.submitted_at, to_jsonb(p.working_days)::text), '[] ', '{}')::int[] as days) c
  ), due as materialized (
    select s.* from s
    where coalesce(s.due, s.decided_at) >= (select kpi.day_start(p_from)) and coalesce(s.due, s.decided_at) < (select kpi.day_end(p_to))
  )
  select o.* from kpi.rollup(
    (select array_agg(row(case when s.due is not null then coalesce(s.decided_at <= s.due, false)::int end, 1, s.due is null, null,
                          array_remove(array[h.department_id], null), null, array[s.record_id], null)::kpi.fact)
     from due s cross join lateral kpi.delivery_home(s.record_type, s.record_id, coalesce(s.due, s.decided_at)) h
     where (s.decided_at is not null
            or case s.record_type
                 when 'task' then (select kpi.was('tasks', t.id, 'status', s.due, t.status::text) in ('submitted', 'under_review') from public.tasks t where t.id = s.record_id)
                 when 'content_item' then (select kpi.was('content_items', c.id, 'status', s.due, c.status::text) = 'internal_review' from public.content_items c where c.id = s.record_id)
                 else (select kpi.was('studio_items', i.id, 'stage', s.due, i.stage::text) = 'internal_review' from public.studio_items i where i.id = s.record_id) end)),
    'pct', kpi.delivery_reviews_tracked(p_to) or exists (select 1 from public.tasks t where t.submitted_at < (select kpi.day_end(p_to))),
    kpi.delivery_lead_rows(p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TL-06', p_to) o;
$$;

-- TL-07. What came in during the period, by how it stood when the period ended; cancelled by then: not counted.
-- TODO(Q-14): issues of client brands only.
create function kpi.tl_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, array_remove(array[(t.was ->> 'department_id')::uuid], null), null, array[t.id],
                          jsonb_build_object('feedback:' || case when t.was ->> 'status' = 'resolved' then 'closed' else 'open' end, 1))::kpi.fact)
     from kpi.delivery_dated('threads', 'created_at', null, p_from, p_to) t where t.was ->> 'type' = 'feedback' and t.was ->> 'status' <> 'cancelled')
    || (select array_agg(row(1, null, false, null, array_remove(array[(i.was ->> 'department_id')::uuid], null), null, array[i.id],
                          jsonb_build_object('client_issues:' || case when i.was ->> 'status' = 'resolved' then 'closed' else 'open' end, 1))::kpi.fact)
        from kpi.delivery_dated('client_issues', 'raised_on', 'month', p_from, p_to) i join public.brands b on b.id = (i.was ->> 'brand_id')::uuid
        where b.kind = 'client' and i.was ->> 'status' <> 'cancelled'),
    'sum', exists (select 1 from public.threads x where x.created_at < (select kpi.day_end(p_to)))
           or exists (select 1 from public.client_issues x where x.created_at < (select kpi.day_end(p_to))),
    kpi.delivery_lead_rows(p_from, p_to), '{feedback:open,feedback:closed,client_issues:open,client_issues:closed}') r cross join lateral kpi.delivery_open(r, 'TL-07', p_to) o;
$$;

-- =====================================================================================================
-- F. Employees
-- =====================================================================================================
create function kpi.emp_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_task_facts(p_from, p_to, 'done', true), 'pct', kpi.delivery_tasks_tracked(p_to),
                             kpi.each_person('employee', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'EMP-01', p_to) o;
$$;

create function kpi.emp_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_task_facts(p_from, p_to, 'handed_in', false), 'pct', kpi.delivery_tasks_tracked(p_to),
                             kpi.each_person('employee', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'EMP-02', p_to) o;
$$;

-- EMP-03. The scores are not mixed into the rate: points and how many reviews in the breakdown (average: the one over the other).
create function kpi.emp_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_review_facts(p_from, p_to, null, true), 'pct', kpi.delivery_reviews_tracked(p_to),
                             kpi.each_person('employee', p_from, p_to), '{score_points:total,score_reviews:total}') r cross join lateral kpi.delivery_open(r, 'EMP-03', p_to) o;
$$;

create function kpi.emp_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_update_facts(p_from, p_to), 'pct', kpi.delivery_updates_tracked(p_to),
                             kpi.each_person('employee', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'EMP-04', p_to) o;
$$;

-- EMP-05. A handoff counts for who asked for it, once it is accepted and its day has come; the receiving side confirms its
-- notes (P1-T04b), at the latest 7 days after the period. A closed task needs its link; no column holds a task's next
-- action.
create function kpi.emp_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(n.ok::int, 1, n.ok is null, null, null, array_remove(array[(d.was ->> 'requested_by')::uuid], null), array[d.id],
                          jsonb_build_object('handoffs:' || case when n.ok then 'complete' else 'not_complete' end, 1))::kpi.fact)
     from kpi.due_records('handoffs', 'due_on', p_from, p_to) d
     cross join lateral (select (kpi.row_at('handoffs', d.id, (select kpi.day_end(p_to + 7)), d.now) ->> 'notes_complete')::boolean as ok) n
     where d.was ->> 'status' in ('accepted', 'done'))
    || (select array_agg(row(n.ok::int, 1, false, null, null, array[(t.was ->> 'assignee_id')::uuid], array[t.id],
                             jsonb_build_object('tasks:' || case when n.ok then 'complete' else 'not_complete' end, 1))::kpi.fact)
        from kpi.delivery_dated('tasks', 'closed_at', null, p_from, p_to) t
        cross join lateral (select btrim(coalesce(t.was ->> 'deliverable_url', '')) <> '' as ok) n
        where t.was ->> 'status' = 'closed'),
    'pct', kpi.delivery_tasks_tracked(p_to) or kpi.handoffs_tracked(p_to), kpi.each_person('employee', p_from, p_to),
    '{handoffs:complete,handoffs:not_complete,tasks:complete,tasks:not_complete}') r cross join lateral kpi.delivery_open(r, 'EMP-05', p_to) o;
$$;

-- EMP-06. For the person it was assigned to when it was due. Answered: they wrote in it by then (the message that opens a
-- remark is no answer), or it was answered, marked done or resolved.
create function kpi.emp_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((kpi.was('threads', d.id, 'status', d.over_at + interval '1 microsecond', d.now ->> 'status') in ('answered', 'done_check', 'resolved')
                           or exists (select 1 from public.thread_messages m
                                      where m.thread_id = d.id and m.kind = 'message' and m.author_id = (d.was ->> 'assignee_id')::uuid and m.created_at <= d.over_at
                                        and m.id <> (select f.id from public.thread_messages f where f.thread_id = d.id order by f.created_at, f.id limit 1)))::int,
                          1, false, null, null, array[(d.was ->> 'assignee_id')::uuid], array[d.id], null)::kpi.fact)
     from kpi.due_records('threads', 'due_at', p_from, p_to, 't.type <> ''note''') d
     where d.was ->> 'assignee_id' is not null and d.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.threads x where x.created_at < (select kpi.day_end(p_to))), kpi.each_person('employee', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'EMP-06', p_to) o;
$$;

-- =====================================================================================================
-- G. Social media
-- =====================================================================================================
create function kpi.delivery_posts_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.content_items c where c.created_at < (select kpi.day_end(p_to)));
$$;

-- SOC-01. Approved by the end of the planned day; published on that day, no earlier and no later (India time).
create function kpi.soc_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, (select kpi.delivery_dept('social_media')), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('content_items', 'planned_publish_at', p_from, p_to) d
     cross join lateral (select work.local_date(d.over_at) as day) p
     cross join lateral (select kpi.row_at('content_items', d.id, kpi.day_end(p.day), d.now) as was) e
     cross join lateral (select case
       when work.local_date((e.was ->> 'published_at')::timestamptz) = p.day or work.local_date((d.now ->> 'published_at')::timestamptz) = p.day then true
       when 'published' in (e.was ->> 'status', d.now ->> 'status') and coalesce(e.was ->> 'published_at', d.now ->> 'published_at') is null then null
       else false end as kept) k
     where e.was ->> 'status' in ('approved', 'scheduled', 'published')),
    'pct', kpi.delivery_posts_tracked(p_to), kpi.delivery_dept_rows('social_media', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SOC-01', p_to) o;
$$;

-- SOC-02. The deadline is one day before the planned time that was in force when the deadline came; planned later after
-- that, the deadline was still missed. The status of that moment is from the audit log: a post keeps no approval time. A
-- post filed or planned after its deadline was not approved by it. Decided for now (P4-T03 review): one that was only
-- planned for a day on that day itself (a quick post) is left out, neither right nor wrong.
create function kpi.soc_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with cand as (
    select c.id, c.created_at, c.planned_publish_at, to_jsonb(c) as now from public.content_items c
    where (c.planned_publish_at >= (select kpi.day_start(p_from + 1)) and c.planned_publish_at < (select kpi.day_end(p_to + 1)))
       or c.id in (select a.record_id from public.audit_log a
                   where a.table_name = 'content_items' and a.action = 'update' and a.at >= (select kpi.day_start(p_from))
                     and a.before ->> 'planned_publish_at' is distinct from a.after ->> 'planned_publish_at'
                     and kpi.due_day(a.before ->> 'planned_publish_at') between p_from + 1 and p_to + 1)
  ), due as (
    select c.*, coalesce((select (a.before ->> 'planned_publish_at')::timestamptz from public.audit_log a
                          where a.table_name = 'content_items' and a.record_id = c.id and a.action = 'update'
                            and a.before ->> 'planned_publish_at' is distinct from a.after ->> 'planned_publish_at'
                            and a.at >= (a.before ->> 'planned_publish_at')::timestamptz - interval '1 day'
                            and c.created_at < (a.before ->> 'planned_publish_at')::timestamptz - interval '1 day'
                          order by a.at, a.id limit 1), c.planned_publish_at) - interval '1 day' as deadline
    from cand c
  )
  select o.* from kpi.rollup(
    (select array_agg(row((s.status in ('approved', 'scheduled', 'published') and d.created_at <= d.deadline)::int, 1, false, null,
                          (select kpi.delivery_dept('social_media')), null, array[d.id], null)::kpi.fact)
     from due d
     cross join lateral (select kpi.was('content_items', d.id, 'status', d.deadline + interval '1 microsecond', d.now ->> 'status') as status) s
     cross join lateral (select work.local_date(d.deadline + interval '1 day') as day) p
     where d.deadline >= (select kpi.day_start(p_from)) and d.deadline < (select kpi.day_end(p_to)) and s.status <> 'cancelled'
       and work.local_date(coalesce((select max(a.at) from public.audit_log a
                                     where a.table_name = 'content_items' and a.record_id = d.id and a.action = 'update'
                                       and kpi.due_day(a.after ->> 'planned_publish_at') = p.day
                                       and kpi.due_day(a.before ->> 'planned_publish_at') <> p.day), d.created_at)) < p.day),
    'pct', kpi.delivery_posts_tracked(p_to), kpi.delivery_dept_rows('social_media', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SOC-02', p_to) o;
$$;

create function kpi.soc_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_first_pass('content_item', 'social_media', p_from, p_to) r cross join lateral kpi.delivery_open(r, 'SOC-03', p_to) o;
$$;

-- SOC-04. For each account and metric: what the days of the period brought, against its own daily average of the 90 days
-- before, for as many days. Engagement rate: the engagements against those the baseline rate would have given for this
-- reach. The baseline needs 28 days with a figure. A figure the platform never gives (saves on LinkedIn) is left out
-- without a word. While only the last days are not in yet (the platforms count in Pacific time), the number covers the
-- days that are, and the row is incomplete; a day missing in between leaves that metric out.
-- X and WhatsApp have no connection (docs/08): counted only when they have numbers.
create function kpi.soc_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with acc as (
    select a.id, a.platform::text as platform from public.social_accounts a
    where a.created_at < (select kpi.day_end(p_to)) and kpi.delivery_brand_live(a.brand_id, p_to)
      and (a.platform in ('instagram', 'facebook', 'youtube', 'linkedin')
           or exists (select 1 from public.social_metrics_daily m where m.social_account_id = a.id and m.date between p_from and p_to))
  ), val as (
    select a.id, a.platform, x.metric, m.date, m.date >= p_from as now, x.val, x.base
    from acc a join public.social_metrics_daily m on m.social_account_id = a.id and m.date between p_from - 90 and p_to
    cross join lateral (values ('reach', m.reach, null::bigint), ('saves', m.saves, null), ('shares', m.shares, null), ('clicks', m.link_clicks, null),
                               ('engagement_rate', m.engagements, m.reach)) x(metric, val, base)
    where x.val is not null and (x.metric <> 'engagement_rate' or x.base is not null)
  ), agg as (
    select v.id, v.platform, v.metric, sum(v.val) filter (where v.now) as now_val, sum(v.base) filter (where v.now) as now_base,
           count(*) filter (where v.now) as now_days, max(v.date) filter (where v.now) as last_day,
           sum(v.val) filter (where not v.now) as old_val, sum(v.base) filter (where not v.now) as old_base, count(*) filter (where not v.now) as old_days
    from val v group by 1, 2, 3
  ), judged as (
    select g.*, case when g.now_days = 0 or g.now_days < g.last_day - p_from + 1 then 'days_missing' when g.old_days < 28 then 'no_baseline' end as reason
    from agg g
  )
  select o.* from kpi.delivery_split(
    (select array_agg(row(j.metric, j.platform, j.now_val,
              case when j.metric = 'engagement_rate' then j.now_base * j.old_val / nullif(j.old_base, 0) else j.old_val * j.now_days / j.old_days end, null, array[j.id])::kpi.delivery_group)
     from judged j where j.reason is null)
    || (select array_agg(row(null, null, null, null, j.reason, null)::kpi.delivery_group) from judged j where j.reason is not null)
    || (select array_agg(row(null, null, null, null, 'last_days', null)::kpi.delivery_group) from judged j where j.reason is null and j.last_day < p_to)
    || (select array_agg(row(null, null, null, null, 'no_numbers', null)::kpi.delivery_group) from acc a where not exists (select 1 from agg g where g.id = a.id)),
    exists (select 1 from public.social_accounts a where a.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('social_media', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SOC-04', p_to) o;
$$;

create function kpi.soc_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_report_facts('social_media', 'social', false, p_from, p_to), 'pct', kpi.delivery_reports_tracked(p_to),
                             kpi.delivery_dept_rows('social_media', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SOC-05', p_to) o;
$$;

-- SOC-06. A mistake found within 7 days after the month still counts for it. A post marked published with no time,
-- planned in the month, is missing input. The tick starts as "right" and nothing records that somebody looked and agreed, so
-- the breakdown says on how many posts it was never changed: nobody is known to have checked those.
create function kpi.soc_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((c.was ->> 'publish_correct')::boolean::int, 1, c.was ->> 'publish_correct' is null, null,
                          (select kpi.delivery_dept('social_media')), null, array[c.id],
                          case when c.was ->> 'publish_correct' is not null then jsonb_build_object('checked:' || case
                            when c.was ->> 'publish_correct' = 'false' or exists (
                              select 1 from public.audit_log a where a.table_name = 'content_items' and a.record_id = c.id and a.action = 'update'
                                and a.at < (select kpi.day_end(p_to + 7)) and a.before ->> 'publish_correct' is distinct from a.after ->> 'publish_correct') then 'by_somebody'
                            else 'by_nobody' end, 1) end)::kpi.fact)
     from kpi.delivery_dated('content_items', 'published_at', 'month', p_from, p_to, 7) c where c.was ->> 'status' = 'published')
    || (select array_agg(row(null, 1, true, null, (select kpi.delivery_dept('social_media')), null, array[c.id], null)::kpi.fact)
        from kpi.delivery_dated('content_items', 'planned_publish_at', 'month', p_from, p_to, 7) c
        where c.was ->> 'status' = 'published' and c.was ->> 'published_at' is null),
    'pct', kpi.delivery_posts_tracked(p_to), kpi.delivery_dept_rows('social_media', p_from, p_to), '{checked:by_somebody,checked:by_nobody}') r cross join lateral kpi.delivery_open(r, 'SOC-06', p_to) o;
$$;

-- =====================================================================================================
-- H. Performance ads
-- =====================================================================================================
-- Each ad account of a brand we worked for (not one that was archived by then, unless it ran ads in the days), with the sums of its days. Only the account's
-- own totals (campaign_id empty): the campaigns are the same money again. A day without a row is a day without ads, once
-- the account was read past it (P3-T02). A sum is null when a day has no such number: an account that counts no
-- leads, purchases or revenue has none, not 0 (docs/07 section 6).
--   left_out    not_inr      another currency: its money is not stored (P3-T02) and never mixed
--               not_synced   never read, or not since the last day
--               no_total     a day has campaigns and no account total
--               no_money     a day has no spend
--   is_read     read after the last day had ended where the account is: its counts can be used, whatever the currency
--   budget      the account's own monthly budget; else, for the month of p_to, what the brand's approved budget plan gives
--               its platform, when it is the brand's only account there (as the ads pages, P3-T04); the brand and the
--               other accounts as they stood at the end of p_to
--   lead_kind   qualified_leads, platform_leads, or part_qualified: the CRM judged some leads and not others
-- An account's currency never changes at the platform and is only known after the first read: today's counts.
-- history_read_at (P3-T02), time_zone and archived_at (P3-T04) are not there before those are merged.
create function kpi.delivery_ad_accounts(p_from date, p_to date)
  returns table (id uuid, platform text, objective text, budget bigint, left_out text, is_read boolean, impressions numeric, spend numeric,
                 results numeric, leads numeric, lead_kind text, purchases numeric, revenue numeric)
  language sql stable set search_path = public, pg_temp as $$
  with m as (
    select d.ad_account_id, bool_or(d.spend is null) as no_money, sum(d.impressions) as impressions,
           case when bool_and(d.spend is not null) then sum(d.spend) end as spend,
           case when bool_and(d.results is not null) then sum(d.results) end as results,
           case when count(d.qualified_leads) > 0 then sum(d.qualified_leads) when bool_and(d.leads is not null) then sum(d.leads) end as leads,
           case when count(d.qualified_leads) = 0 then 'platform_leads'
                when bool_or(d.qualified_leads is null and coalesce(d.leads, 1) > 0) then 'part_qualified' else 'qualified_leads' end as lead_kind,
           case when bool_and(d.purchases is not null) then sum(d.purchases) end as purchases,
           case when bool_and(d.revenue is not null) then sum(d.revenue) end as revenue
    from public.ad_metrics_daily d where d.date between p_from and p_to and d.campaign_id is null group by d.ad_account_id
  ), c as (
    select distinct d.ad_account_id from public.ad_metrics_daily d
    where d.date between p_from and p_to and d.campaign_id is not null
      and not exists (select 1 from public.ad_metrics_daily t where t.ad_account_id = d.ad_account_id and t.date = d.date and t.campaign_id is null)
  )
  select a.id, a.platform::text, w.was ->> 'objective', coalesce((w.was ->> 'monthly_budget')::bigint, b.amount),
         case when coalesce(a.currency, 'INR') <> 'INR' then 'not_inr' when not s.is_read then 'not_synced'
              when c.ad_account_id is not null then 'no_total' when m.no_money then 'no_money' end,
         s.is_read, coalesce(m.impressions, 0), case when m.ad_account_id is null then 0 else m.spend end,
         case when m.ad_account_id is null then 0 else m.results end, case when m.ad_account_id is null then 0 else m.leads end,
         coalesce(m.lead_kind, 'platform_leads'), case when m.ad_account_id is null then 0 else m.purchases end,
         case when m.ad_account_id is null then 0 else m.revenue end
  from public.ad_accounts a
  left join m on m.ad_account_id = a.id left join c on c.ad_account_id = a.id
  cross join lateral (select kpi.row_at('ad_accounts', a.id, (select kpi.day_end(p_to)), to_jsonb(a)) as was) w
  cross join lateral (select coalesce((a.last_synced_at at time zone coalesce(to_jsonb(a) ->> 'time_zone', (select work.time_zone())))::date > p_to, false)
                             -- Until the first nightly read is finished, the days before it are not all here.
                             and not (to_jsonb(a) ? 'history_read_at' and to_jsonb(a) ->> 'history_read_at' is null) as is_read) s
  left join lateral (
    select sum((e ->> 'amount_paise')::bigint)::bigint as amount
    from public.budget_plans p
    cross join lateral (select kpi.row_at('budget_plans', p.id, (select kpi.day_end(p_to)), to_jsonb(p)) as was) x
    cross join lateral jsonb_array_elements(x.was -> 'splits') e
    where p.brand_id = (w.was ->> 'brand_id')::uuid and p.month = date_trunc('month', p_to::timestamp)::date and p.created_at < (select kpi.day_end(p_to))
      and x.was ->> 'status' = 'approved' and lower(e ->> 'channel') in (a.platform::text, a.platform::text || ' ads')
      and w.was ->> 'archived_at' is null
      and not exists (select 1 from public.ad_accounts o cross join lateral (select kpi.row_at('ad_accounts', o.id, (select kpi.day_end(p_to)), to_jsonb(o)) as was) y
                      where o.platform = a.platform and o.id <> a.id and o.created_at < (select kpi.day_end(p_to))
                        and y.was ->> 'brand_id' = w.was ->> 'brand_id' and y.was ->> 'archived_at' is null)
  ) b on w.was ->> 'monthly_budget' is null
  where a.created_at < (select kpi.day_end(p_to))
    and (m.ad_account_id is not null or c.ad_account_id is not null
         or (w.was ->> 'archived_at' is null and kpi.delivery_brand_live((w.was ->> 'brand_id')::uuid, p_to)));
$$;
create function kpi.delivery_ads_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.ad_accounts a where a.created_at < (select kpi.day_end(p_to)));
$$;
create function kpi.delivery_campaigns_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.ad_campaigns a where a.created_at < (select kpi.day_end(p_to)));
$$;

-- ADS-01. launched_on is the first day with delivery, from the sync. Empty: not launched, unless the campaign did run (then
-- the sync could not know the day, P3-T02) or its account was not read since: missing input. One that was deleted or
-- archived before its day was not due.
create function kpi.ads_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, (select kpi.delivery_dept('performance_ads')), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('ad_campaigns', 'planned_launch_on', p_from, p_to) d
     join public.ad_accounts a on a.id = (d.now ->> 'ad_account_id')::uuid
     cross join lateral (select case
       when least((d.was ->> 'launched_on')::date, (d.now ->> 'launched_on')::date) < work.local_date(d.over_at) then true
       when d.now ->> 'launched_on' is null and (coalesce(a.last_synced_at < d.over_at, true)
            or exists (select 1 from public.ad_metrics_daily m where m.campaign_id = d.id and m.impressions > 0)) then null
       else false end as kept) k
     where upper(coalesce(d.was ->> 'status', '')) not in ('DELETED', 'ARCHIVED', 'REMOVED')),
    'pct', kpi.delivery_campaigns_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'ADS-01', p_to) o;
$$;

-- ADS-02. The month of the last day counted, in whole days from its 1st to that day (never today), as the ads pages count it
-- (P3-T04); the budget as it stood then. Spend is the same thing on both platforms (rupees paid), so the total is one
-- number; each platform is in the breakdown too. Accounts too slow or too fast: by the limits the alert
-- budget_pacing_off had then (80 and 110%), and like that alert not before the 5th. The reason for being outside them is
-- written in the change log (ADS-07); no column holds it.
create function kpi.ads_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with d as (
    select date_trunc('month', p_to::timestamp)::date as month1, extract(day from p_to)::numeric as days,
           extract(day from date_trunc('month', p_to::timestamp) + interval '1 month' - interval '1 day')::numeric as month_days,
           case when jsonb_typeof(c.v -> 'low_pct') = 'number' then (c.v ->> 'low_pct')::numeric else 80 end as low,
           case when jsonb_typeof(c.v -> 'high_pct') = 'number' then (c.v ->> 'high_pct')::numeric else 110 end as high
    from (select kpi.delivery_config('alert_rules', 'code', 'budget_pacing_off', 'params', (select kpi.day_end(p_to)),
                                     (select x.params from public.alert_rules x where x.code = 'budget_pacing_off')) as v) c
  ), a as (
    select x.id, x.platform, x.spend, r.reason, round(x.budget * d.days / d.month_days) as expected,
           case when d.days >= 5 and r.reason is null then
             case when trunc(x.spend * 100 * d.month_days / (x.budget * d.days), 4) < d.low then 'too_slow'
                  when trunc(x.spend * 100 * d.month_days / (x.budget * d.days), 4) > d.high then 'too_fast' else 'on_pace' end end as pace
    from d cross join lateral kpi.delivery_ad_accounts(d.month1, p_to) x
    cross join lateral (select coalesce(x.left_out, case when coalesce(x.budget, 0) <= 0 then 'no_budget' end) as reason) r
  )
  select o.* from kpi.rollup(
    (select array_agg(row(a.spend, a.expected, a.reason is not null, null, (select kpi.delivery_dept('performance_ads')), null, array[a.id],
                          case when a.reason is not null then jsonb_build_object('left_out:' || a.reason, 1)
                               else jsonb_build_object('spend:' || a.platform || ':inr', a.spend, 'expected:' || a.platform || ':inr', a.expected)
                                    || case when a.pace is not null then jsonb_build_object('accounts:' || a.pace, 1) else '{}' end end)::kpi.fact) from a),
    'ratio', kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to),
    '{spend:meta:inr,expected:meta:inr,spend:google:inr,expected:google:inr,accounts:too_slow,accounts:on_pace,accounts:too_fast,left_out:not_inr,left_out:not_synced,left_out:no_total,left_out:no_money,left_out:no_budget}') r cross join lateral kpi.delivery_open(r, 'ADS-02', p_to) o;
$$;

-- ADS-03. Accounts whose objective is leads. One that ran ads and has no objective cannot be placed.
create function kpi.ads_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_split(
    (select array_agg(row('cost', a.platform || '_' || a.lead_kind, a.spend, a.leads,
              coalesce(a.left_out, case when a.objective is null then 'no_objective' when a.lead_kind = 'part_qualified' then 'part_qualified'
                                        when a.leads is null then 'no_results' end), array[a.id])::kpi.delivery_group)
     from kpi.delivery_ad_accounts(p_from, p_to) a
     where (a.objective = 'leads' or a.objective is null) and (a.left_out is not null or a.spend > 0 or a.leads > 0)),
    kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to), '{cost_per_lead,spend,leads}', '{true,true,false}') r cross join lateral kpi.delivery_open(r, 'ADS-03', p_to) o;
$$;

-- ADS-04. Sales: purchases. App installs, traffic, engagement: the results the platform counts for that account
-- (P3-T02, P3-T03). Leads are ADS-03, and awareness has no result.
create function kpi.ads_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_split(
    (select array_agg(row('cost', a.platform || '_' || case a.objective when 'sales' then 'purchases' else a.objective end, a.spend, n.n,
              coalesce(a.left_out, case when a.objective is null then 'no_objective' when n.n is null then 'no_results' end), array[a.id])::kpi.delivery_group)
     from kpi.delivery_ad_accounts(p_from, p_to) a
     cross join lateral (select case a.objective when 'sales' then a.purchases else a.results end as n) n
     where (a.objective in ('sales', 'app_installs', 'traffic', 'engagement') or a.objective is null) and (a.left_out is not null or a.spend > 0 or n.n > 0)),
    kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to), '{cost_per_result,spend,results}', '{true,true,false}') r cross join lateral kpi.delivery_open(r, 'ADS-04', p_to) o;
$$;

-- ADS-05. Reliable revenue: every day has one, and purchases came with money. Purchases without any revenue mean that the
-- value is not passed on: left out, not a ROAS of 0.
create function kpi.ads_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_split(
    (select array_agg(row('roas', a.platform, a.revenue, a.spend,
              coalesce(a.left_out, case when a.objective is null then 'no_objective'
                                        when a.revenue is null or (a.revenue = 0 and coalesce(a.purchases, 1) > 0) then 'no_revenue' end), array[a.id])::kpi.delivery_group)
     from kpi.delivery_ad_accounts(p_from, p_to) a
     where (a.objective = 'sales' or a.objective is null) and (a.left_out is not null or a.spend > 0 or a.revenue > 0)),
    kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to), '{roas,revenue,spend}', '{false,true,true}') r cross join lateral kpi.delivery_open(r, 'ADS-05', p_to) o;
$$;

-- ADS-06. Priority campaigns that were running (as the ads pages say it, P3-T04) at the end of the days counted, by the last check of their account in the
-- week (docs/02 F12: a weekly check). No check yet, or one that is not filled in: missing input.
create function kpi.ads_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with chk as (
    select distinct on (t.was ->> 'ad_account_id') (t.was ->> 'ad_account_id')::uuid as account,
           (t.was ->> 'pixel_ok')::boolean and (t.was ->> 'capi_ok')::boolean and (t.was ->> 'events_ok')::boolean as ok
    from kpi.delivery_dated('tracking_checks', 'checked_on', 'week', p_from, p_to) t
    order by t.was ->> 'ad_account_id', t.was ->> 'checked_on' desc, (t.was ->> 'created_at')::timestamptz desc, t.id
  ), c as (
    select x.id, x.ad_account_id, kpi.row_at('ad_campaigns', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was
    from public.ad_campaigns x join public.ad_accounts a on a.id = x.ad_account_id
    where x.created_at < (select kpi.day_end(p_to)) and kpi.delivery_brand_live(a.brand_id, p_to)
  )
  select o.* from kpi.rollup(
    (select array_agg(row(k.ok::int, 1, k.ok is null, null, (select kpi.delivery_dept('performance_ads')), null, array[c.id], null)::kpi.fact)
     from c left join chk k on k.account = c.ad_account_id
     where (c.was ->> 'priority')::boolean and upper(c.was ->> 'status') in ('ACTIVE', 'WITH_ISSUES', 'ENABLED')),
    'pct', kpi.delivery_campaigns_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'ADS-06', p_to) o;
$$;

-- ADS-07. The result is written 3 to 7 days after the change (docs/02 F12), so an entry is judged 7 days after the week.
create function kpi.ads_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with e as (
    select (l.was ->> 'ad_account_id')::uuid as account, count(*) as n from kpi.delivery_dated('ad_change_log', 'at', 'week', p_from, p_to, 7) l
    where btrim(coalesce(l.was ->> 'reason', '')) <> '' and btrim(coalesce(l.was ->> 'result', '')) <> '' group by 1
  )
  select o.* from kpi.rollup(
    (select array_agg(row(coalesce(e.n, 0), 1, not a.is_read, null, (select kpi.delivery_dept('performance_ads')), null, array[a.id], null)::kpi.fact)
     from kpi.delivery_ad_accounts(p_from, p_to) a left join e on e.account = a.id
     where not a.is_read or a.impressions > 0 or a.spend > 0),
    'ratio', kpi.delivery_ads_tracked(p_to), kpi.delivery_dept_rows('performance_ads', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'ADS-07', p_to) o;
$$;

-- =====================================================================================================
-- I. SEO
-- =====================================================================================================
-- SEO-01. Agreed: the month and the priority as they stood at the end of the days counted. An agreement ends with its month:
-- moving an open issue on afterwards, or agreeing one for a month that is over, changes nothing. Fixed by then; "will not be
-- fixed" was agreed and not fixed.
create function kpi.seo_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, (select kpi.delivery_dept('seo')), null, array[i.id], null)::kpi.fact)
     from kpi.delivery_dated('seo_issues', 'agreed_for_month', 'month', p_from, p_to, 0, 'true', 0) i
     cross join lateral (select kpi.kept(i.was, i.now, '{fixed}', 'fixed_on', (select kpi.day_end(p_to))) as kept) k
     where (i.was ->> 'priority')::boolean),
    'pct', exists (select 1 from public.seo_issues x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('seo', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SEO-01', p_to) o;
$$;

create function kpi.delivery_sites(p_to date) returns setof public.seo_sites
  language sql stable set search_path = public, pg_temp as $$
  select s.* from public.seo_sites s where s.created_at < (select kpi.day_end(p_to)) and kpi.delivery_brand_live(s.brand_id, p_to);
$$;
-- One metric (clicks, organic_sessions, organic_conversions) of one site over some days.
--   total      of the days that are stored
--   last_day   the last of them
--   is_whole   every day up to last_day is known. A day with nothing in it has no row (P3-T06), so a hole is known to be
--              empty only when the source was read past it: gsc_synced_at and ga4_synced_at, which come with P3-T06.
--              Before that a hole is a missing day (G-10).
--   is_done    nothing after last_day is still to come (Search Console is 2 to 3 days late)
create function kpi.delivery_site_sum(p_site public.seo_sites, p_metric text, p_from date, p_to date,
                                      out total numeric, out last_day date, out is_whole boolean, out is_done boolean)
  language sql stable set search_path = public, pg_temp as $$
  with v as (
    select m.date, case p_metric when 'clicks' then m.clicks when 'organic_sessions' then m.organic_sessions else m.organic_conversions end as val
    from public.seo_metrics_daily m where m.site_id = p_site.id and m.date <= p_to
  ), x as (
    select sum(v.val) filter (where v.date >= p_from) as total, count(v.val) filter (where v.date >= p_from) as n,
           max(v.date) filter (where v.date >= p_from) as last_day, min(v.date) as first_day
    from v where v.val is not null
  ), s as (
    select (to_jsonb(p_site) ->> case p_metric when 'clicks' then 'gsc_synced_at' else 'ga4_synced_at' end)::timestamptz as read_at
  )
  select x.total, x.last_day, x.n = x.last_day - p_from + 1 or (s.read_at is not null and x.first_day <= p_from),
         x.last_day = p_to or coalesce(s.read_at >= kpi.day_end(p_to + 3), false)
  from x cross join s;
$$;

-- SEO-02. Clicks and sessions are two things, and so are the two baselines: each is apart. The baseline: the same days last
-- year when they are all known, else the three months before, for as many days. While the last days are not in yet, the
-- days that are count against the same days, and the row is incomplete. A site with no numbers of a source is missing
-- input for it.
create function kpi.seo_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with v as (
    select s.id, x.metric, n.total, n.is_whole, n.is_done, n.last_day - p_from + 1 as days,
           case when ly.is_whole and ly.is_done then ly.total end as ly_total, y.ly_to - y.ly_from + 1 as ly_days,
           case when tr.is_whole and tr.is_done then tr.total end as tr_total, p_from - y.tr_from as tr_days
    from kpi.delivery_sites(p_to) s
    cross join (values ('clicks'), ('organic_sessions')) x(metric)
    cross join lateral kpi.delivery_site_sum(s, x.metric, p_from, p_to) n
    cross join lateral (select (p_from - interval '1 year')::date as ly_from, (n.last_day - interval '1 year')::date as ly_to, (p_from - interval '3 months')::date as tr_from) y
    cross join lateral kpi.delivery_site_sum(s, x.metric, y.ly_from, y.ly_to) ly
    cross join lateral kpi.delivery_site_sum(s, x.metric, y.tr_from, p_from - 1) tr
  ), j as (
    select v.*, case when v.total is null then 'no_numbers' when not v.is_whole then 'days_missing' when v.ly_total is null and v.tr_total is null then 'no_baseline' end as reason from v
  )
  select o.* from kpi.delivery_split(
    (select array_agg(row(case j.metric when 'clicks' then 'clicks' else 'sessions' end, case when j.ly_total is not null then 'against_last_year' else 'against_3_months' end,
              j.total, case when j.ly_total is not null then j.ly_total * j.days / j.ly_days else j.tr_total * j.days / j.tr_days end, null, array[j.id])::kpi.delivery_group)
     from j where j.reason is null)
    || (select array_agg(row(null, null, null, null, j.reason, null)::kpi.delivery_group) from j where j.reason is not null)
    || (select array_agg(row(null, null, null, null, 'last_days', null)::kpi.delivery_group) from j where j.reason is null and not j.is_done),
    exists (select 1 from public.seo_sites s where s.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('seo', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SEO-02', p_to) o;
$$;

-- SEO-03. While the last days are not in yet: the total so far, and incomplete. With no site of a brand we worked for there is
-- nothing to add up: no value, not 0.
create function kpi.seo_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with j as (
    select s.id, n.total, case when n.total is null then 'no_numbers' when not n.is_whole then 'days_missing' when not n.is_done then 'last_days' end as reason
    from kpi.delivery_sites(p_to) s cross join lateral kpi.delivery_site_sum(s, 'organic_conversions', p_from, p_to) n
  )
  select o.* from (
    select r from kpi.delivery_split(null, true, kpi.delivery_dept_rows('seo', p_from, p_to)) r
    where not exists (select 1 from j) and exists (select 1 from public.seo_sites s where s.created_at < (select kpi.day_end(p_to)))
    union all
    select r from kpi.rollup(
    (select array_agg(row(j.total, null, false, null, (select kpi.delivery_dept('seo')), null, array[j.id], null)::kpi.fact) from j where j.reason is null or j.reason = 'last_days')
    || (select array_agg(row(null, null, true, null, (select kpi.delivery_dept('seo')), null, null, jsonb_build_object('left_out:' || j.reason, 1))::kpi.fact) from j where j.reason is not null),
    'sum', exists (select 1 from public.seo_sites s where s.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('seo', p_from, p_to),
    '{left_out:no_numbers,left_out:days_missing,left_out:last_days}') r
    where exists (select 1 from j) or not exists (select 1 from public.seo_sites s where s.created_at < (select kpi.day_end(p_to)))) q(r)
  cross join lateral kpi.delivery_open(q.r, 'SEO-03', p_to) o;
$$;

-- SEO-04. The list, the targets and the positions as they stood at the end of the days counted (the audit log keeps each
-- change). An empty position with the day it was last found is a keyword that Google no longer shows (P3-T06): not at its
-- target. One that was never found is not at its target either, once Search Console was read after it was added
-- (gsc_synced_at); before that, or with a position older than 30 days on a site that is not read, nothing is known: missing
-- input. A keyword taken off the list (seo_keywords.active) is not tracked. The records are the sites: a keyword has no page
-- of its own.
create function kpi.seo_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(x.ok::int, 1, x.ok is null, null, (select kpi.delivery_dept('seo')), null, array[s.id], null)::kpi.fact)
     from kpi.delivery_sites(p_to) s join public.seo_keywords k on k.site_id = s.id and k.created_at < (select kpi.day_end(p_to))
     cross join lateral (select kpi.row_at('seo_keywords', k.id, (select kpi.day_end(p_to)), to_jsonb(k)) as was) w
     cross join lateral (select case
       when w.was ->> 'current_position' is not null and (w.was ->> 'last_checked_on')::date >= p_to - 30
         then (w.was ->> 'current_position')::numeric <= (w.was ->> 'target_position')::int
       when w.was ->> 'current_position' is null and w.was ->> 'last_checked_on' is not null then false
       when (to_jsonb(s) ->> 'gsc_synced_at')::timestamptz >= greatest(kpi.day_end(p_to - 3), k.created_at + interval '1 day') then false end as ok) x
     where coalesce((w.was ->> 'active')::boolean, true)),
    'pct', exists (select 1 from public.seo_keywords x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('seo', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SEO-04', p_to) o;
$$;

-- SEO-05. No column says which tasks are content, so it is every task of the department.
create function kpi.seo_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_task_facts(p_from, p_to, 'closed', false, false, 'seo'), 'pct', kpi.delivery_tasks_tracked(p_to),
                             kpi.delivery_dept_rows('seo', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SEO-05', p_to) o;
$$;
create function kpi.seo_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_report_facts('seo', 'seo', true, p_from, p_to), 'pct', kpi.delivery_reports_tracked(p_to),
                             kpi.delivery_dept_rows('seo', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'SEO-06', p_to) o;
$$;

-- =====================================================================================================
-- J. Influencer
-- =====================================================================================================
create function kpi.delivery_creators_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.campaign_creators c where c.created_at < (select kpi.day_end(p_to)));
$$;
-- The creators whose status first came to one of the states in the period, from the audit log.
create function kpi.delivery_creators_in(p_states text[], p_from date, p_to date) returns table (id uuid, now jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select c.id, to_jsonb(c) from public.campaign_creators c
  cross join lateral (select kpi.delivery_first_in('campaign_creators', c.id, 'status', p_states, to_jsonb(c)) as at) f
  where c.created_at < (select kpi.day_end(p_to)) and f.at >= (select kpi.day_start(p_from)) and f.at < (select kpi.day_end(p_to));
$$;

-- INF-01. Sent to the client in the period; accepted within 7 days after it. Rejected on our own shortlist: never sent.
-- One that was accepted and dropped later was accepted.
create function kpi.inf_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.delivery_first_in('campaign_creators', c.id, 'status', '{accepted,contracted,content_due,content_received,approved,live,paid}', c.now)
                                   < (select kpi.day_end(p_to + 7)), false)::int, 1, false, null, (select kpi.delivery_dept('influencer')), null, array[c.id], null)::kpi.fact)
     from kpi.delivery_creators_in('{submitted,accepted,contracted,content_due,content_received,approved,live,paid}', p_from, p_to) c),
    'pct', kpi.delivery_creators_tracked(p_to), kpi.delivery_dept_rows('influencer', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'INF-01', p_to) o;
$$;

-- INF-02. A creator contacted twice in the week is one creator. An answer within 7 days after the week counts.
create function kpi.inf_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(x.answered::int, 1, false, null, (select kpi.delivery_dept('influencer')), null, array[x.creator_id], null)::kpi.fact)
     from (select (o.was ->> 'creator_id')::uuid as creator_id, bool_or(coalesce((o.was ->> 'responded')::boolean, false)) as answered
           from kpi.delivery_dated('creator_outreach', 'at', 'week', p_from, p_to, 7) o group by 1) x),
    'pct', exists (select 1 from public.creator_outreach x where x.at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('influencer', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'INF-02', p_to) o;
$$;

-- INF-03. Content of creators who had agreed, of campaigns that were not cancelled, when the day came.
create function kpi.inf_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, (select kpi.delivery_dept('influencer')), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('campaign_creators', 'due_on', p_from, p_to) d
     join public.influencer_campaigns g on g.id = (d.was ->> 'campaign_id')::uuid
     cross join lateral (select case
       when least((d.was ->> 'received_on')::date, (d.now ->> 'received_on')::date) < work.local_date(d.over_at) then true
       when d.now ->> 'received_on' is null and d.now ->> 'status' in ('content_received', 'approved', 'live', 'paid') then null
       else false end as kept) k
     where d.was ->> 'status' in ('accepted', 'contracted', 'content_due', 'content_received', 'approved', 'live', 'paid')
       and kpi.was('influencer_campaigns', g.id, 'status', d.over_at, g.status) is distinct from 'cancelled'),
    'pct', kpi.delivery_creators_tracked(p_to), kpi.delivery_dept_rows('influencer', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'INF-03', p_to) o;
$$;

-- INF-04. Posts that went live in the period, as checked within 7 days after it. Not checked: missing input, unless one of
-- the two is already "no".
create function kpi.inf_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.ok::int, 1, k.ok is null, null, (select kpi.delivery_dept('influencer')), null, array[c.id], null)::kpi.fact)
     from kpi.delivery_creators_in('{live,paid}', p_from, p_to) c
     cross join lateral (select kpi.row_at('campaign_creators', c.id, (select kpi.day_end(p_to + 7)), c.now) as was) w
     cross join lateral (select (w.was ->> 'disclosure_ok')::boolean and (w.was ->> 'approved')::boolean as ok) k),
    'pct', kpi.delivery_creators_tracked(p_to), kpi.delivery_dept_rows('influencer', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'INF-04', p_to) o;
$$;

-- INF-05. Never one number: each result by the creator's platform and the campaign's objective, of the posts that went live
-- in the period, as recorded within 30 days after it. The result the objective asks for must be there (leads for sales
-- and leads, else reach); the others are shown when they are.
create function kpi.inf_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with post as (
    select c.id, w.was, kpi.was('creators', k.id, 'platform', (select kpi.day_end(p_to + 30)), k.platform::text) || '_' || o.objective as key,
           case when o.objective = 'none' then 'no_objective'
                when w.was ->> case when o.objective in ('sales', 'leads') then 'leads' else 'reach' end is null then 'no_results' end as reason
    from kpi.delivery_creators_in('{live,paid}', p_from, p_to) c
    cross join lateral (select kpi.row_at('campaign_creators', c.id, (select kpi.day_end(p_to + 30)), c.now) as was) w
    join public.influencer_campaigns g on g.id = (w.was ->> 'campaign_id')::uuid
    join public.creators k on k.id = (w.was ->> 'creator_id')::uuid
    cross join lateral (select btrim(lower(coalesce(kpi.was('influencer_campaigns', g.id, 'objective', (select kpi.day_end(p_to)), g.objective), ''))) as t) t
    cross join lateral (select case when t.t = '' then 'none' when t.t in ('reach', 'sales', 'leads', 'event') then t.t else 'other' end as objective) o
  )
  select o.* from kpi.delivery_split(
    (select array_agg(row(m.metric, p.key, m.val, null, null, array[p.id])::kpi.delivery_group)
     from post p cross join lateral (values ('posts', 1::numeric), ('reach', (p.was ->> 'reach')::numeric), ('engagements', (p.was ->> 'engagements')::numeric),
                                            ('clicks', (p.was ->> 'clicks')::numeric), ('leads', (p.was ->> 'leads')::numeric)) m(metric, val)
     where p.reason is null and m.val is not null)
    || (select array_agg(row(null, null, null, null, p.reason, null)::kpi.delivery_group) from post p where p.reason is not null),
    kpi.delivery_creators_tracked(p_to), kpi.delivery_dept_rows('influencer', p_from, p_to), null, '{false,false,false}', true) r cross join lateral kpi.delivery_open(r, 'INF-05', p_to) o;
$$;

-- INF-06. All content received is taken to need rights: no column says which does not.
create function kpi.inf_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((c.was ->> 'usage_rights_until' is not null and btrim(coalesce(c.was ->> 'rights_doc_url', '')) <> '')::int, 1, false, null,
                          (select kpi.delivery_dept('influencer')), null, array[c.id], null)::kpi.fact)
     from kpi.delivery_dated('campaign_creators', 'received_on', 'cycle', p_from, p_to, 30) c where c.was ->> 'status' not in ('cancelled', 'rejected')),
    'pct', kpi.delivery_creators_tracked(p_to), kpi.delivery_dept_rows('influencer', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'INF-06', p_to) o;
$$;

-- =====================================================================================================
-- K. Studio
-- =====================================================================================================
create function kpi.delivery_studio_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.studio_items s where s.created_at < (select kpi.day_end(p_to)));
$$;

-- STU-01. The stage at the end of the shoot day, from the audit log: an item keeps no time of its stages. Added after the day
-- and already past the shoot: nobody can tell, so missing input.
create function kpi.stu_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(p.past::int, 1, p.past and (d.now ->> 'created_at')::timestamptz >= d.over_at, null, (select kpi.delivery_dept('studio')), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('studio_items', 'shoot_date', p_from, p_to) d
     cross join lateral (select d.was ->> 'stage' in ('edit', 'internal_review', 'client_review', 'changes', 'delivered') as past) p
     where d.was ->> 'type' = 'shoot' and d.was ->> 'stage' <> 'cancelled'),
    'pct', kpi.delivery_studio_tracked(p_to), kpi.delivery_dept_rows('studio', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'STU-01', p_to) o;
$$;

create function kpi.stu_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, (select kpi.delivery_dept('studio')), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('studio_items', 'shoot_date', p_from, p_to) d
     cross join lateral (select case
       when least((d.was ->> 'brief_ready_at')::timestamptz, (d.now ->> 'brief_ready_at')::timestamptz) < kpi.day_start(work.local_date(d.over_at) - 1) then true
       when (d.now ->> 'brief_ready')::boolean and d.now ->> 'brief_ready_at' is null then null
       else false end as kept) k
     where d.was ->> 'type' = 'shoot' and d.was ->> 'stage' <> 'cancelled'),
    'pct', kpi.delivery_studio_tracked(p_to), kpi.delivery_dept_rows('studio', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'STU-02', p_to) o;
$$;

-- Items delivered in the period, as they stood 7 days after it.
create function kpi.delivery_delivered(p_kind public.period_type, p_from date, p_to date) returns table (id uuid, was jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select s.id, s.was from kpi.delivery_dated('studio_items', 'delivered_on', p_kind, p_from, p_to, 7) s where s.was ->> 'stage' = 'delivered';
$$;

-- STU-03. Items with a shoot day, delivered on it or after. A shoot with no shoot day, or delivered before its shoot, is
-- missing input; other work without a shoot is not counted.
create function kpi.stu_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with i as (
    select s.id, (s.was ->> 'delivered_on')::date - (s.was ->> 'shoot_date')::date as days from kpi.delivery_delivered('cycle', p_from, p_to) s
    where s.was ->> 'shoot_date' is not null or s.was ->> 'type' = 'shoot'
  ), a as (
    select percentile_cont(0.5) within group (order by i.days) filter (where i.days >= 0) as median, count(*) filter (where i.days >= 0) as n,
           count(*) filter (where i.days is null or i.days < 0) as missing, coalesce(array_agg(i.id order by i.id) filter (where i.days >= 0), '{}') as ids from i
  )
  select o.* from (select row(s.subject_type, s.subject_id, case when a.n = 0 and x.complete then 0 end::numeric, case when a.n > 0 or x.complete then a.n end::numeric,
         round(a.median::numeric, 1), a.ids, x.complete, null::jsonb)::kpi.result as r
  from a cross join lateral (select a.missing = 0 and (a.n > 0 or kpi.delivery_studio_tracked(p_to)) as complete) x
  cross join unnest(kpi.delivery_dept_rows('studio', p_from, p_to)) s) q
  cross join lateral kpi.delivery_open(q.r, 'STU-03', p_to) o;
$$;

create function kpi.stu_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_first_pass('studio_item', 'studio', p_from, p_to) r cross join lateral kpi.delivery_open(r, 'STU-04', p_to) o;
$$;

create function kpi.stu_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((s.was ->> 'rework')::boolean::int, 1, s.was ->> 'rework' is null, null, (select kpi.delivery_dept('studio')), null, array[s.id], null)::kpi.fact)
     from kpi.delivery_delivered('month', p_from, p_to) s),
    'pct', kpi.delivery_studio_tracked(p_to), kpi.delivery_dept_rows('studio', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'STU-05', p_to) o;
$$;

-- STU-06. No files: not complete. Files, and nobody checked the handover yet: missing input.
create function kpi.stu_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.ok::int, 1, k.ok is null, null, (select kpi.delivery_dept('studio')), null, array[s.id], null)::kpi.fact)
     from kpi.delivery_delivered('cycle', p_from, p_to) s
     cross join lateral (select btrim(coalesce(s.was ->> 'asset_url', '')) <> '' and (s.was ->> 'handover_ok')::boolean as ok) k),
    'pct', kpi.delivery_studio_tracked(p_to), kpi.delivery_dept_rows('studio', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'STU-06', p_to) o;
$$;

-- =====================================================================================================
-- L. AI and Tech
-- =====================================================================================================
-- The formulas of AI-01 and TEC-01 ask "accepted", not "on time" (that is TL-01): by the end of the days counted.
create function kpi.ai_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_milestone_facts(p_from, p_to, true), 'pct', kpi.milestones_tracked(p_to),
                             kpi.delivery_dept_rows('ai', p_from, p_to), '{accepted:milestones,due:milestones}') r cross join lateral kpi.delivery_open(r, 'AI-01', p_to) o;
$$;

-- AI-02. A task counts when its first review was decided; one that still waits is not judged yet.
create function kpi.ai_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(coalesce((t.was ->> 'first_pass')::boolean, false)::int, 1,
                          t.was ->> 'first_pass' is null and t.was ->> 'status' in ('approved', 'closed'), null,
                          array[h.department_id], null, array[t.id], null)::kpi.fact)
     from kpi.delivery_dated('tasks', 'reviewed_at', null, p_from, p_to, 0, kpi.delivery_tasks_of('ai', p_from)) t
     cross join lateral kpi.delivery_home('task', t.id, (t.was ->> 'reviewed_at')::timestamptz) h),
    'pct', kpi.delivery_tasks_tracked(p_to), kpi.delivery_dept_rows('ai', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'AI-02', p_to) o;
$$;

-- AI-03. The last run in the period of each metric on each project, as corrected within 7 days after it: how many reached their
-- target, and the result against the target. The second only for a metric that one project measured: nothing says whether a
-- value is a fraction or a percentage, and a good project would hide a bad one. A higher number is taken to be better.
-- metric is free text and a breakdown holds fixed words only: a metric that is not in the list is counted, not compared.
create function kpi.ai_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with e as (
    select distinct on (x.was ->> 'project_id', lower(btrim(x.was ->> 'metric'))) x.id, x.was ->> 'project_id' as project,
           (x.was ->> 'value')::numeric as val, (x.was ->> 'target')::numeric as target,
           case when k.key in ('accuracy', 'groundedness', 'task_success', 'precision', 'recall', 'f1', 'relevance', 'faithfulness') then k.key end as metric
    from kpi.delivery_dated('evaluations', 'run_at', 'month', p_from, p_to, 7) x
    cross join lateral (select regexp_replace(lower(btrim(x.was ->> 'metric')), '[^a-z0-9]+', '_', 'g') as key) k
    where kpi.delivery_project_dept((x.was ->> 'project_id')::uuid, (x.was ->> 'run_at')::timestamptz) = any ((select kpi.delivery_dept('ai'))::uuid[])
    order by x.was ->> 'project_id', lower(btrim(x.was ->> 'metric')), (x.was ->> 'run_at')::timestamptz desc, (x.was ->> 'created_at')::timestamptz desc, x.id
  ), m as (
    select e.metric, count(distinct e.project) as projects, count(*) filter (where e.val >= e.target) as met, count(*) as n
    from e where e.target is not null and e.metric is not null group by 1
  )
  select o.* from kpi.delivery_split(
    (select array_agg(case when e.target is null then row(null, null, null, null, 'no_target', null)::kpi.delivery_group
                           when e.metric is null then row('counted_only', 'other_metrics', 1, null, null, array[e.id])::kpi.delivery_group
                           when m.projects > 1 then row('counted_only', e.metric, 1, null, null, array[e.id])::kpi.delivery_group
                           else row('value_against_target', e.metric, e.val, e.target, null, array[e.id])::kpi.delivery_group end)
     from e left join m on m.metric = e.metric),
    exists (select 1 from public.evaluations x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('ai', p_from, p_to), null, '{false,false,false}',
    exists (select 1 from e left join m on m.metric = e.metric where e.target is not null and (e.metric is null or m.projects > 1)),
    (select jsonb_agg(jsonb_build_object('by', 'reached_target', 'key', m.metric, 'num', m.met, 'den', m.n) order by m.metric) from m)) r cross join lateral kpi.delivery_open(r, 'AI-03', p_to) o;
$$;

-- AI-04. Open at the end of the last day counted, as it stood then; reported or fixed by then counts, also when it was
-- written down later. Age from the day it was reported.
create function kpi.ai_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with d as (
    select x.id, x.resolved_on, kpi.row_at('defects', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was from public.defects x
  )
  select o.* from kpi.rollup(
    (select array_agg(row(1, null, u.unknown, null, array_remove(array[kpi.delivery_project_dept((d.was ->> 'project_id')::uuid, (select kpi.day_end(p_to)))], null), null, array[d.id],
              case when not u.unknown then jsonb_build_object('age:' || case when a.age <= 2 then 'days_0_2' when a.age <= 7 then 'days_3_7' else 'days_8_more' end, 1,
                                                              'severity:' || (d.was ->> 'severity'), 1) end)::kpi.fact)
     from d cross join lateral (select p_to - (d.was ->> 'reported_on')::date as age) a
     cross join lateral (select d.was ->> 'status' <> 'open' and d.was ->> 'resolved_on' is null as unknown) u
     where a.age >= 0 and d.was ->> 'severity' in ('critical', 'high') and coalesce(d.resolved_on > p_to, true)
       and (d.was ->> 'status' = 'open' or d.was ->> 'resolved_on' is null or (d.was ->> 'resolved_on')::date > p_to)),
    'sum', exists (select 1 from public.defects x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('ai', p_from, p_to),
    '{age:days_0_2,age:days_3_7,age:days_8_more,severity:critical,severity:high}') r cross join lateral kpi.delivery_open(r, 'AI-04', p_to) o;
$$;

-- Releases of the period with what was known of them 7 days after it. critical: an incident that names it was critical; null
-- when it caused one and no incident says how bad.
create function kpi.delivery_releases(p_from date, p_to date) returns table (id uuid, department_id uuid, rolled_back boolean, incident boolean, critical boolean)
  language sql stable set search_path = public, pg_temp as $$
  with i as (
    select kpi.row_at('incidents', x.id, (select kpi.day_end(p_to + 7)), to_jsonb(x)) as was from public.incidents x where x.created_at < (select kpi.day_end(p_to + 7))
  )
  select r.id, kpi.delivery_project_dept((r.was ->> 'project_id')::uuid, (r.was ->> 'released_at')::timestamptz), (r.was ->> 'rolled_back')::boolean,
         (r.was ->> 'caused_incident')::boolean or n.n > 0, case when n.n > 0 then n.critical when (r.was ->> 'caused_incident')::boolean then null else false end
  from kpi.delivery_dated('releases', 'released_at', 'month', p_from, p_to, 7) r
  cross join lateral (select count(*) as n, coalesce(bool_or(i.was ->> 'severity' = 'critical'), false) as critical from i where i.was ->> 'release_id' = r.id::text) n;
$$;
-- p_which: clean (no rollback, no incident), no_critical (no rollback, no critical incident), failed.
create function kpi.delivery_release_kpi(p_dept text, p_which text, p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.ok::int, 1, k.ok is null, null, array_remove(array[x.department_id], null), null, array[x.id], null)::kpi.fact)
     from kpi.delivery_releases(p_from, p_to) x
     cross join lateral (select case p_which when 'clean' then not x.rolled_back and not x.incident when 'no_critical' then not x.rolled_back and not x.critical
                                             else x.rolled_back or x.incident end as ok) k),
    'pct', exists (select 1 from public.releases y where y.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows(p_dept, p_from, p_to)) r;
$$;
create function kpi.ai_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_release_kpi('ai', 'clean', p_from, p_to) r cross join lateral kpi.delivery_open(r, 'AI-05', p_to) o;
$$;

-- AI-06. docs_complete as it stood when the project's last milestone of the period was due.
create function kpi.ai_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((p.was ->> 'docs_complete')::boolean::int, 1, p.was ->> 'docs_complete' is null, null,
                          array_remove(array[(p.was ->> 'department_id')::uuid], null), null, array[m.project_id], null)::kpi.fact)
     from (select (d.was ->> 'project_id')::uuid as project_id, max(d.over_at) as at from kpi.due_records('milestones', 'due_on', p_from, p_to) d
           where d.was ->> 'status' <> 'cancelled' group by 1) m
     join public.projects pr on pr.id = m.project_id
     cross join lateral (select kpi.row_at('projects', pr.id, m.at, to_jsonb(pr)) as was) p
     where p.was ->> 'status' <> 'cancelled'),
    'pct', kpi.milestones_tracked(p_to), kpi.delivery_dept_rows('ai', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'AI-06', p_to) o;
$$;

-- TEC-01. Planned work items: milestones and tasks, each one item.
create function kpi.tec_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(kpi.delivery_milestone_facts(p_from, p_to, true) || kpi.delivery_task_facts(p_from, p_to, 'done', false, true, 'tech'),
    'pct', kpi.milestones_tracked(p_to) or kpi.delivery_tasks_tracked(p_to), kpi.delivery_dept_rows('tech', p_from, p_to),
    '{accepted:milestones,accepted:tasks,due:milestones,due:tasks}') r cross join lateral kpi.delivery_open(r, 'TEC-01', p_to) o;
$$;

-- TEC-02. Priority: critical and high, as it stood when it was due.
create function kpi.tec_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, array_remove(array[kpi.delivery_project_dept((d.was ->> 'project_id')::uuid, d.over_at)], null), null, array[d.id], null)::kpi.fact)
     from kpi.due_records('defects', 'due_on', p_from, p_to) d
     cross join lateral (select kpi.kept(d.was, d.now, '{fixed,closed}', 'resolved_on', d.over_at) as kept) k
     where d.was ->> 'severity' in ('critical', 'high')),
    'pct', exists (select 1 from public.defects x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('tech', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TEC-02', p_to) o;
$$;

create function kpi.tec_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_release_kpi('tech', 'no_critical', p_from, p_to) r cross join lateral kpi.delivery_open(r, 'TEC-03', p_to) o;
$$;

-- TEC-04. Clock minutes, not working hours: a site is down at night too. A median for each severity, never one of all.
create function kpi.tec_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with i as (
    select x.id, x.was ->> 'severity' as severity, extract(epoch from (x.was ->> 'restored_at')::timestamptz - (x.was ->> 'started_at')::timestamptz) / 60 as minutes,
           kpi.delivery_project_dept((x.was ->> 'project_id')::uuid, (x.was ->> 'started_at')::timestamptz) as department_id
    from kpi.delivery_dated('incidents', 'started_at', 'month', p_from, p_to, 7) x
  )
  select o.* from (select row(r.subject_type, r.subject_id, r.numerator, r.denominator, r.actual_value, r.source_record_ids, r.data_complete,
         r.breakdown || coalesce((select jsonb_agg(jsonb_build_object('by', 'median_minutes_to_restore', 'key', y.severity, 'num', y.median) order by y.severity)
                                  from (select i.severity, trim_scale(round(percentile_cont(0.5) within group (order by i.minutes)::numeric, 1)) as median
                                        from i where i.minutes is not null and i.department_id = any (kpi.delivery_dept('tech')) group by i.severity) y), '[]'))::kpi.result as r
  from kpi.rollup(
    (select array_agg(row(1, null, false, null, array_remove(array[i.department_id], null), null, array[i.id],
                          jsonb_build_object('severity:' || i.severity, 1) || case when i.minutes is null then '{"still_down:incidents": 1}'::jsonb else '{}' end)::kpi.fact) from i),
    'sum', exists (select 1 from public.incidents x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('tech', p_from, p_to),
    '{severity:critical,severity:high,severity:medium,severity:low,still_down:incidents}') r) q
  cross join lateral kpi.delivery_open(q.r, 'TEC-04', p_to) o;
$$;

create function kpi.tec_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.delivery_release_kpi('tech', 'failed', p_from, p_to) r cross join lateral kpi.delivery_open(r, 'TEC-05', p_to) o;
$$;

-- TEC-06. Documentation is asked of a project from UAT on: in UAT, live or active at the end of the days counted, or finished
-- in them. docs_complete of that moment.
create function kpi.tec_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select o.* from kpi.rollup(
    (select array_agg(row((p.was ->> 'docs_complete')::boolean::int, 1, p.was ->> 'docs_complete' is null, null,
                          array_remove(array[(p.was ->> 'department_id')::uuid], null), null, array[pr.id], null)::kpi.fact)
     from public.projects pr
     cross join lateral (select kpi.row_at('projects', pr.id, (select kpi.day_end(p_to)), to_jsonb(pr)) as was) p
     where pr.created_at < (select kpi.day_end(p_to))
       and (p.was ->> 'status' in ('uat', 'live', 'active')
            or (p.was ->> 'status' = 'done' and kpi.delivery_first_in('projects', pr.id, 'status', '{done}', to_jsonb(pr)) >= (select kpi.day_start(p_from))))),
    'pct', exists (select 1 from public.projects x where x.created_at < (select kpi.day_end(p_to))), kpi.delivery_dept_rows('tech', p_from, p_to)) r cross join lateral kpi.delivery_open(r, 'TEC-06', p_to) o;
$$;

-- =====================================================================================================
-- M. Ads numbers that still change
-- =====================================================================================================
-- docs/07 section 6: what Google counts for a day can change for 31 days, what Meta counts for 7. kpi.compute_all works out the
-- current period and the one before it, which for a week is 7 days. This works out, with the same functions, the older
-- periods of ADS-02 to ADS-05 that have rows, until the night after the last nightly read that can change them. A KPI
-- that fails marks its rows and leaves the others, as in compute_all; kpi.runs has a line for it.
create function kpi.delivery_late_ads(p_day date default null) returns jsonb
  language plpgsql volatile set search_path = public, pg_temp as $$
declare
  v_day date := coalesce(p_day, work.local_date(now()) - 1);
  v_run bigint;
  r record;
  v_state text;
  v_message text;
  v_failures jsonb := '[]'::jsonb;
  v_periods int := 0;
  v_rows int := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kpi.compute'));
  insert into kpi.runs (day) values (v_day) returning id into v_run;
  for r in
    select distinct m.kpi_code, m.period_start, m.period_end
    from public.kpi_measurements m join public.kpi_definitions d on d.code = m.kpi_code
    cross join lateral kpi.period_of(d.cadence, v_day) this
    cross join lateral kpi.period_of(d.cadence, this.period_start - 1) before
    where m.kpi_code in ('ADS-02', 'ADS-03', 'ADS-04', 'ADS-05') and m.period_end < before.period_start and m.period_end >= v_day - 32
    order by 1, 2
  loop
    v_periods := v_periods + 1;
    begin
      v_rows := v_rows + kpi.compute(r.kpi_code, r.period_start);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
      perform kpi.mark_failed(r.kpi_code, r.period_start, r.period_end);
      v_failures := v_failures || jsonb_build_object('code', r.kpi_code, 'period_start', r.period_start, 'sqlstate', v_state, 'message', left(v_message, 500));
      raise warning 'kpi.delivery_late_ads: % failed for the period from % (%)', r.kpi_code, r.period_start, v_state;
    end;
  end loop;
  update kpi.runs set finished_at = clock_timestamp(), kpis = 4, rows_written = v_rows, failures = v_failures where id = v_run;
  return jsonb_build_object('day', v_day, 'periods', v_periods, 'rows', v_rows, 'failures', v_failures);
end $$;
comment on function kpi.delivery_late_ads(date) is
  'P4-T03 (docs/07 section 6): the periods of ADS-02 to ADS-05 that kpi.compute_all no longer works out and that ended at most 32 days before the day: conversions still arrive for 31. Safe to repeat. Owner only.';

-- 19:45 UTC = 01:15 IST, after kiganto-kpi-compute. Its own function, as private.schedule_kpi_job (P4-T01).
create function private.schedule_kpi_late_ads_job(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'late ads KPI job not scheduled: app.environment is % (only staging or production run it)', v_env;
      return 0;
    end if;
    raise exception 'the late ads KPI job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-kpi-late-ads', '45 19 * * *', $j$select kpi.delivery_late_ads()$j$);
  return 1;
end $$;
comment on function private.schedule_kpi_late_ads_job(boolean) is
  'P4-T03: schedules kiganto-kpi-late-ads, kpi.delivery_late_ads() at 01:15 IST (idempotent; staging and production only). postgres only.';
revoke all on function private.schedule_kpi_late_ads_job(boolean) from public, anon, authenticated, service_role;
select private.schedule_kpi_late_ads_job(true);

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
