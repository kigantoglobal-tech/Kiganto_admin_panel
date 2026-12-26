-- P4-T05 (2 of 2): performance reviews with a KPI snapshot (docs/02 F19 step 5, docs/04 §3 note 20 and §6).
-- Who reads a review is unchanged (can_see_performance_review_row): the person once it is shared, the reviewer, the
-- line, HR, the Founder and the Business Head. A draft or a cancelled one is never the person's to see.
--
--   A. private.runs_reviews()          who starts, hands over and cancels reviews: HR. THE ONE PLACE for P2-T11.
--   B. The three functions of P1-T04   changed in place on the lines named here, none re-created:
--        can_be_performance_reviewer   the Business Head and the Founder review whoever reports to them directly (Q-43)
--        can_write_performance_review  and write a review that names them
--        guard_performance_reviews     a draft may be cancelled (performance_reviews_flow says by whom)
--   C. performance_reviews_flow        a shared review never changes, only the person acknowledges it; the KPI numbers
--                                      are frozen when it is shared; a correction is a new version (G-02).
--                                      Period, due day and content are checked here, so a direct write holds to them too.
--   D. kpi.review_snapshot             what is frozen: values, targets, weights, completeness, period by period, and until
--                                      when a number could still change.
--   E. What the pages call             start_performance_reviews, save_, share_, acknowledge_ and correct_performance_review,
--                                      performance_review_kpis, performance_review_facts, performance_reviewers,
--                                      can_start_performance_reviews.
--   F. The audit log                   says that a text changed, never what it says (audit.secret_columns).
--   G. Other tasks                     HR-04 counts first versions that are not cancelled; P4-T02's rows say until when
--                                      they can change (kpi.commercial_tidy); a review can be handed over to a head.
--
-- This file sorts after 20261226070000_31_hiring, which writes the list of masked columns anew, and after
-- 20261226150000_10_kpi_commercial_people, whose two functions it changes.
--
-- docs/03 names no notification and no alert for a performance review, so none is sent.
-- TODO(user question, 2026-12-26): should the person get a bell message when a review is shared with them, and the
-- reviewer one when a review is due? Until then both see it on their Reviews tab.
-- TODO(user question, 2026-12-26): a period is a quarter, and the reviewer's score is 1 to 5 in halves; the docs say
-- neither. Both are set only here (review_period, performance_reviews_flow) and in the page's form.

create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $fn$
declare
  v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'P4-T05: % does not contain once: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $fn$;

-- =====================================================================================================
-- A. Who runs the reviews
-- =====================================================================================================
-- HR; once P2-T11 is there (private.holds, 20261227000000) also the Founder and the Business Head. Never for a review
-- of themselves: whoever calls this checks the person. The policies ask can_write_performance_review, which P2-T11
-- changes by itself.
create function private.runs_reviews() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() = 'hr'
                  or (public.is_top() and to_regprocedure('private.holds(public.app_role[])') is not null), false);
$$;
comment on function private.runs_reviews() is
  'P4-T05: the caller starts performance reviews, names the reviewer and cancels a draft: HR, and with P2-T11 (private.holds) the Founder and the Business Head. Not for a review of themselves (checked where it is used).';

-- =====================================================================================================
-- B. The functions of P1-T04 (P2-T11 changes other lines of the same three)
-- =====================================================================================================
-- TODO(Q-43), its default: the heads report to the Business Head, who only read reviews, so nobody could review them.
-- TODO(user question, 2026-12-27): somebody who has no one above them who reviews (only the Operations Head, say) is
-- reviewed by the Business Head above them.
select pg_temp.patch('private.can_be_performance_reviewer(uuid, uuid)',
  '''team_lead'', ''hr'')',
  '''team_lead'', ''hr'',
                      -- P4-T05 (Q-43): the Founder and the Business Head, for whoever reports to them directly; the
                      -- Business Head also for somebody without any other reviewer above them.
                      (select r.role from public.people p
                       where p.id = p_person_id and r.role = any (''{founder,business_head}''::public.app_role[])
                         and (p.manager_id = r.id
                              or (r.role = ''business_head'' and not exists (
                                    select 1 from public.people x
                                    where x.role = any (''{digital_marketing_head,sales_head,team_lead,hr}''::public.app_role[])
                                      and auth_hooks.person_has_access(x.id) and private.is_above(x.id, p_person_id))))))');
select pg_temp.patch('public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status)',
  'and me.role in (''digital_marketing_head''', 'and me.role in (''founder'', ''business_head'', ''digital_marketing_head''');
select pg_temp.patch('private.guard_performance_reviews()',
  'if new.status is distinct from old.status then',
  'if new.status is distinct from old.status and not (old.status = ''draft'' and new.status = ''cancelled'') then');
comment on function private.can_be_performance_reviewer(uuid, uuid) is
  'P1-T04m R2-M2: a performance reviewer is above the person, in a reviewer role (DMH, Head of Sales, TL, HR; docs/04 §3); HR only for its own reports. P4-T05 (Q-43): the Founder and the Business Head for whoever reports to them directly, and the Business Head for whoever has no other reviewer above them.';

-- Acting as the reviewer of a review: the person named on it; with P2-T11 also the Founder and the Business Head.
create function private.acts_as_reviewer(p_person_id uuid, p_reviewer_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id is distinct from me.id
       and ((p_reviewer_id = me.id
             and me.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'team_lead', 'hr'))
            or (public.is_top() and private.runs_reviews()))
    from private.me() me), false);
$$;
comment on function private.acts_as_reviewer(uuid, uuid) is
  'P4-T05: the caller writes, shares and corrects this review: its reviewer, never the person reviewed (and with P2-T11 the Founder and the Business Head).';

-- A shared review is corrected by its reviewer. When the reviewer can no longer review the person (they left, moved, or
-- the person has another manager), whoever is above the person now and may review them can do it too.
create function private.may_correct_review(p_person_id uuid, p_reviewer_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.acts_as_reviewer(p_person_id, p_reviewer_id)
      or (private.can_be_performance_reviewer(public.current_person_id(), p_person_id)
          and not private.can_be_performance_reviewer(p_reviewer_id, p_person_id));
$$;

-- =====================================================================================================
-- C. What may change, and when
-- =====================================================================================================
-- "2027-Q1" or "2027-H1"; anything else has no days.
create function private.review_period(p_cycle text, out period_start date, out period_end date)
  language sql immutable set search_path = public, pg_temp as $$
  select x.s, (x.s + case x.kind when 'Q' then interval '3 months' else interval '6 months' end)::date - 1
  from (select substr(c.ok, 6, 1) as kind,
               make_date(left(c.ok, 4)::int, (right(c.ok, 1)::int - 1) * case substr(c.ok, 6, 1) when 'Q' then 3 else 6 end + 1, 1) as s
        from (select case when p_cycle ~ '^20[0-9]{2}-(Q[1-4]|H[12])$' then p_cycle end as ok) c) x;
$$;

-- What a form was filled from, as one short text: a save on an older copy is refused.
create function private.review_text_version(p_score numeric, p_strengths text, p_improvements text, p_goals jsonb, p_reason text)
  returns text language sql immutable set search_path = public, pg_temp as $$
  select md5(jsonb_build_array(trim_scale(p_score), p_strengths, p_improvements, p_goals, p_reason)::text);
$$;

-- Goals: at most 10 of {"goal": text, "due_on": "YYYY-MM-DD" or null}. While a draft is written either may be empty.
create function private.review_goals_ok(p_goals jsonb) returns boolean
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  g jsonb;
begin
  if p_goals is null then
    return true;
  end if;
  if jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 10 then
    return false;
  end if;
  for g in select e.value from jsonb_array_elements(p_goals) e loop
    if jsonb_typeof(g) <> 'object' then
      return false;
    end if;
    if g - '{goal,due_on}'::text[] <> '{}'::jsonb or jsonb_typeof(g -> 'goal') is distinct from 'string'
       or length(g ->> 'goal') > 500 or coalesce(jsonb_typeof(g -> 'due_on'), 'null') not in ('string', 'null')
       or coalesce(g ->> 'due_on', '2000-01-01') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
      return false;
    end if;
    perform (g ->> 'due_on')::date;
  end loop;
  return true;
exception when datetime_field_overflow or invalid_datetime_format then
  return false;
end $$;

-- What a review still needs before it can be shared; null when it is whole.
create function private.review_lacks(p_version int, p_score numeric, p_strengths text, p_improvements text, p_goals jsonb, p_reason text)
  returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_score is null or (nullif(btrim(p_strengths), '') is null and nullif(btrim(p_improvements), '') is null)
      then 'write a score and what went well or what to improve first'
    when exists (select 1 from jsonb_array_elements(coalesce(p_goals, '[]')) g
                 where btrim(g.value ->> 'goal') = '' or g.value ->> 'due_on' is null)
      then 'every goal needs a text and a date'
    when p_version > 1 and nullif(btrim(p_reason), '') is null then 'say why the review is corrected' end;
$$;

-- For signed-in callers, after guard_performance_reviews (triggers run in the order of their names): that one says who
-- submits and who acknowledges, this one says what is left alone.
create function private.performance_reviews_flow() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  d record;
  g record;
  v_lacks text;
begin
  if me is null then
    return new;  -- a migration, a seed or a job
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' then
      raise exception using errcode = '42501', message = 'performance_reviews: a review starts as a draft';
    end if;
    if new.replaces_id is null then
      new.version := 1;
      new.correction_reason := null;
    end if;
    if exists (select 1 from public.people p where p.id = new.person_id and p.employment_status = 'exited') then
      raise exception using errcode = '22023', message = 'performance_reviews: this person has left';
    end if;
    -- Written one way only, so the unique index sees a second review of the same period.
    if (select x.period_start from private.review_period(new.cycle) x) is null then
      raise exception using errcode = '22023', message = 'performance_reviews.cycle: a quarter such as 2027-Q1, or a half year such as 2027-H1';
    end if;
  else
    -- The period decides whose and which KPI numbers a draft shows, so nobody moves a review to another one: HR cancels it
    -- and starts the right one.
    if (new.person_id, new.cycle, new.version, new.replaces_id) is distinct from (old.person_id, old.cycle, old.version, old.replaces_id) then
      raise exception using errcode = '42501', message = 'performance_reviews: whose review it is, its period and its version do not change';
    end if;
    if old.status is distinct from 'draft' then
      -- Shared, acknowledged or cancelled: nothing changes any more, except that the person acknowledges a shared one.
      if (to_jsonb(new) - '{status,person_comment,acknowledged_at,updated_at,updated_by}'::text[])
           is distinct from (to_jsonb(old) - '{status,person_comment,acknowledged_at,updated_at,updated_by}'::text[])
         or not (old.status = 'submitted' and new.status = 'acknowledged' and old.person_id = me) then
        raise exception using errcode = '42501',
          message = 'performance_reviews: a review that was shared or cancelled stays as it is; correct it with a new version (docs/02 F19)';
      end if;
      if exists (select 1 from public.performance_reviews r where r.person_id = old.person_id and r.cycle = old.cycle
                 and r.version > old.version and r.status in ('submitted', 'acknowledged')) then
        raise exception using errcode = '22023', message = 'performance_reviews: a newer version replaced this one';
      end if;
      new.acknowledged_at := now();
      new.person_comment := nullif(btrim(new.person_comment), '');
      if length(new.person_comment) > 5000 then
        raise exception using errcode = '22023', message = 'performance_reviews: a text is too long';
      end if;
      perform private.refuse_id_number(new.person_comment, 'Comment');
      return new;
    end if;
    if new.status = 'cancelled' then
      if not (private.runs_reviews() or (old.version > 1 and private.acts_as_reviewer(old.person_id, old.reviewer_id))) then
        raise exception using errcode = '42501',
          message = 'performance_reviews: HR cancels a review; the reviewer only a correction that is not shared yet';
      end if;
      return new;
    end if;
  end if;

  -- A draft: written, or shared now.
  if tg_op = 'UPDATE' and new.due_on is distinct from old.due_on and not private.runs_reviews() then
    raise exception using errcode = '42501', message = 'performance_reviews: HR sets the day a review is due';
  end if;
  if new.person_comment is not null or new.acknowledged_at is not null then
    raise exception using errcode = '42501', message = 'performance_reviews: only the person comments, when they acknowledge a shared review';
  end if;
  new.strengths := nullif(btrim(new.strengths), '');
  new.improvements := nullif(btrim(new.improvements), '');
  new.correction_reason := nullif(btrim(new.correction_reason), '');
  if new.goals = '[]'::jsonb then
    new.goals := null;
  end if;
  if new.score not between 1 and 5 or new.score * 2 <> trunc(new.score * 2) then
    raise exception using errcode = '22023', message = 'performance_reviews: the score is 1 to 5, in halves';
  end if;
  if length(new.strengths) > 5000 or length(new.improvements) > 5000 or length(new.correction_reason) > 500 then
    raise exception using errcode = '22023', message = 'performance_reviews: a text is too long';
  end if;
  if not private.review_goals_ok(new.goals) then
    raise exception using errcode = '22023', message = 'performance_reviews: at most 10 goals, each a text of at most 500 characters with a date';
  end if;
  perform private.refuse_id_number(new.strengths, 'What went well');
  perform private.refuse_id_number(new.improvements, 'What to improve');
  perform private.refuse_id_number(new.correction_reason, 'Reason');
  for g in select e.value ->> 'goal' as goal from jsonb_array_elements(coalesce(new.goals, '[]')) e loop
    perform private.refuse_id_number(g.goal, 'Goals');
  end loop;

  if new.status = 'submitted' then
    if not auth_hooks.person_has_access(new.person_id) then
      raise exception using errcode = '22023', message = 'performance_reviews: this person has left';
    end if;
    -- Whoever shares it in the reviewer's place (P2-T11) is its reviewer from now on: the page names who shared it.
    if new.reviewer_id is distinct from me and private.acts_as_reviewer(new.person_id, new.reviewer_id) then
      new.reviewer_id := me;
    end if;
    v_lacks := private.review_lacks(new.version, new.score, new.strengths, new.improvements, new.goals, new.correction_reason);
    if v_lacks is not null then
      raise exception using errcode = '22023', message = 'performance_reviews: ' || v_lacks;
    end if;
    select * into d from private.review_period(new.cycle);
    if d.period_start is null or d.period_start > work.local_date(now()) then
      raise exception using errcode = '22023', message = 'performance_reviews: this period has not started';
    end if;
    new.kpi_snapshot := kpi.review_snapshot(new.person_id, d.period_start, d.period_end);
  end if;
  return new;
end $$;
comment on function private.performance_reviews_flow() is
  'P4-T05: a shared or cancelled review never changes, except that the person acknowledges the newest one, once, with a comment; the KPI snapshot is taken when it is shared; the period never changes; HR sets the due day and cancels a draft; texts, score and goals are checked, and whole when it is shared.';
create trigger performance_reviews_flow before insert or update on public.performance_reviews
  for each row execute function private.performance_reviews_flow();

-- One review of a person and period, and one row for each version of it.
create unique index on public.performance_reviews (person_id, cycle, version) where status <> 'cancelled';

-- HR files a first version only; a correction is made by correct_performance_review.
alter policy performance_reviews_insert on public.performance_reviews
  with check (status = 'draft' and completed_at is null and kpi_snapshot is null
              and replaces_id is null and person_comment is null and acknowledged_at is null
              and (select public.can_write_performance_review(null, person_id, reviewer_id, status)));

-- The snapshot holds KPIs made of money, which HR does not read (docs/04 §3 note 9). A column added later is not
-- readable until a migration grants it.
revoke select on public.performance_reviews from authenticated, anon;
grant select (id, person_id, cycle, version, replaces_id, correction_reason, reviewer_id, due_on, score, strengths, improvements,
              goals, status, completed_at, person_comment, acknowledged_at, created_at, created_by, updated_at, updated_by)
  on public.performance_reviews to authenticated;
-- No job and no edge function writes a review, and an overwritten one could not be found again: the audit log masks it.
revoke insert, update, delete, truncate on public.performance_reviews from service_role;

-- =====================================================================================================
-- D. The KPI numbers of a review
-- =====================================================================================================
-- The KPIs of the person's scorecard today, and every other one that was measured for them in the period (an earlier
-- role: listed = false). For each:
--   the newest number whose period ended in the review's, a finished one before a running one, with its target: the same
--   figures as kpi_scorecard shows for that period;
--   weight and "counts" as they stood on the last day of the period, or today;
--   breakdown: fixed keys and numbers (kpi.breakdown_ok), needed for a KPI that is several numbers;
--   open_until: the last day the number of a finished period could still change, or null. The row says it itself
--   (breakdown open_until), else the nightly run works the period before the running one out again, so it is the end of
--   the period after it. A KPI that reads how things are now (kpi.registry, snapshot) keeps its past numbers;
--   periods: every finished number of the period, oldest first. Never added up or averaged (G-11).
-- What is missing stays missing (G-10): measured = false, or value null.
create function kpi.review_snapshot(p_person_id uuid, p_from date, p_to date) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  with today as materialized (select work.local_date(now()) as day),
  codes as (
    select x.code, bool_or(x.listed) as listed from (
      select l.code, true as listed from kpi.scorecard_list('person', p_person_id) l
      union all
      select m.kpi_code, false from public.kpi_measurements m
      where m.subject_type = 'person' and m.subject_id = p_person_id and m.period_end between p_from and p_to) x
    group by x.code
  )
  select jsonb_build_object('taken_at', now(), 'from', p_from, 'to', p_to, 'kpis', coalesce(jsonb_agg(jsonb_build_object(
    'code', d.code, 'name', d.name, 'unit', d.unit, 'direction', d.direction, 'cadence', d.cadence,
    'role', d.role, 'department_code', d.department_code, 'listed', c.listed, 'active', s.active, 'weight', s.weight,
    'target', case when m.id is null or m.running then t.target_value else m.target_value end, 'baseline', t.baseline_value,
    'measured', m.id is not null, 'start', m.period_start, 'end', m.period_end, 'running', coalesce(m.running, false),
    'num', m.numerator, 'den', m.denominator, 'value', m.actual_value, 'complete', coalesce(m.data_complete, false),
    'breakdown', m.breakdown, 'open_until', case when o.day >= today.day then o.day end, 'periods', coalesce(h.periods, '[]'))
    order by not c.listed, d.department_code nulls first, d.code), '[]'))
  from codes c
  join public.kpi_definitions d on d.code = c.code
  cross join today
  left join lateral (
    select x.*, x.period_end >= today.day as running from public.kpi_measurements x
    where x.kpi_code = d.code and x.subject_type = 'person' and x.subject_id = p_person_id and x.period_end between p_from and p_to
    order by x.period_end >= today.day, x.period_end desc limit 1) m on true
  left join lateral kpi.target_row(d.code, d.cadence, 'person', p_person_id, coalesce(m.period_end, p_to)) t on true
  left join lateral kpi.definition_at(d.code, least(p_to, today.day)) s on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('end', x.period_end, 'num', x.numerator, 'den', x.denominator, 'value', x.actual_value,
                                        'target', x.target_value, 'complete', coalesce(x.data_complete, false)) order by x.period_end) as periods
    from public.kpi_measurements x
    where x.kpi_code = d.code and x.subject_type = 'person' and x.subject_id = p_person_id
      and x.period_end between p_from and p_to and x.period_end < today.day) h on true
  left join lateral (
    select coalesce((select to_date(e.value ->> 'num', 'YYYYMMDD') from jsonb_array_elements(m.breakdown) e where e.value ->> 'by' = 'open_until'),
                    (select n.period_end from kpi.period_of(d.cadence, m.period_end + 1) n)) as day
    where not m.running and not exists (select 1 from kpi.registry() x where x.code = d.code and x.snapshot)) o on true;
$$;

-- What the reader of a review sees of it: frozen for a shared one, as they stand now for a draft. HR sees no KPI made
-- of money, only its name. Whoever else reads the review sees every number in it, also when they are not above the
-- person any more: the numbers are part of the review.
create function public.performance_review_kpis(p_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r public.performance_reviews;
  p record;
  v jsonb;
begin
  select * into r from public.performance_reviews x where x.id = p_id;
  if not found or not public.can_see_performance_review_row(r.person_id, r.reviewer_id, r.status) then
    return null;
  end if;
  if r.status = 'draft' then
    select * into p from private.review_period(r.cycle);
    if p.period_start is not null then
      v := kpi.review_snapshot(r.person_id, p.period_start, p.period_end);
    end if;
  else
    v := r.kpi_snapshot;
  end if;
  if jsonb_typeof(v -> 'kpis') is distinct from 'array' then
    return jsonb_build_object('live', r.status = 'draft', 'kpis', null);
  end if;
  return (v - 'kpis') || jsonb_build_object('live', r.status = 'draft', 'kpis', (
    select coalesce(jsonb_agg(case when public.my_role() = 'hr' and not public.can_see_kpi(k.value ->> 'code', 'person', r.person_id)
                                   then jsonb_build_object('code', k.value -> 'code', 'name', k.value -> 'name', 'hidden', true)
                                   else k.value || '{"hidden": false}' end order by k.ordinality), '[]')
    from jsonb_array_elements(v -> 'kpis') with ordinality k));
end $$;
comment on function public.performance_review_kpis(uuid) is
  'P4-T05: the KPI numbers of a performance review for whoever reads it (docs/04 §6): frozen when it was shared, live for a draft; HR gets only the name of a KPI made of money. Null when they do not read the review.';

-- =====================================================================================================
-- E. What the pages call
-- =====================================================================================================
-- The nearest one above the person who may review them.
create function private.default_reviewer(p_person_id uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  with recursive chain (id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person_id
    union all
    select p.manager_id, c.depth + 1 from chain c join public.people p on p.id = c.id where c.depth < 6
  )
  select c.id from chain c where private.can_be_performance_reviewer(c.id, p_person_id) order by c.depth limit 1;
$$;

-- HR starts the reviews of a quarter: one person's, or everybody's (nobody starts their own). The reviewer is the
-- nearest manager who may review; HR changes that on the review. {started, skipped: [{id, why}]}.
create function public.start_performance_reviews(p_cycle text, p_due_on date, p_person_id uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_today date := work.local_date(now());
  d record;
  p record;
  v_reviewer uuid;
  v_why text;
  n int;
  v_started int := 0;
  v_skipped jsonb := '[]';
begin
  if me is null or not private.runs_reviews() then
    raise exception using errcode = '42501', message = 'performance_reviews: HR starts the reviews';
  end if;
  select * into d from private.review_period(p_cycle);
  if p_cycle !~ '-Q' or d.period_start is null or d.period_start > v_today then
    raise exception using errcode = '22023', message = 'performance_reviews.cycle: a quarter that has started, such as 2027-Q1';
  end if;
  if p_due_on is null or p_due_on < v_today or p_due_on > greatest(d.period_end, v_today) + 366 then
    raise exception using errcode = '22023', message = 'performance_reviews.due_on: a day from today on, within a year';
  end if;
  for p in
    select x.id, x.joined_on from public.people x
    where x.employment_status <> 'exited' and (p_person_id is null or x.id = p_person_id)
    order by x.full_name, x.id
  loop
    v_reviewer := private.default_reviewer(p.id);
    v_why := case when p.id = me then 'own'
                  when p.joined_on > d.period_end then 'joined_later'
                  when exists (select 1 from public.performance_reviews r where r.person_id = p.id and r.cycle = p_cycle
                               and r.status <> 'cancelled') then 'exists'
                  when v_reviewer is null then 'no_reviewer' end;
    if v_why is null then
      insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (p.id, p_cycle, v_reviewer, p_due_on)
      on conflict do nothing;
      get diagnostics n = row_count;
      v_started := v_started + n;
    else
      v_skipped := v_skipped || jsonb_build_object('id', p.id, 'why', v_why);
    end if;
  end loop;
  return jsonb_build_object('started', v_started, 'skipped', v_skipped);
end $$;
comment on function public.start_performance_reviews(text, date, uuid) is
  'P4-T05: HR starts the review of a quarter for one person or for everybody, with the nearest manager who may review as the reviewer; says who was skipped and why (own, joined_later, exists, no_reviewer).';

-- The people who may be named the reviewer of somebody, for HR's form.
create function public.performance_reviewers(p_person_id uuid) returns table (id uuid, name text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select r.id, coalesce(r.display_name, r.full_name) from public.people r
  where private.runs_reviews() and p_person_id is distinct from public.current_person_id()
    and private.can_be_performance_reviewer(r.id, p_person_id)
  order by 2, 1;
$$;
comment on function public.performance_reviewers(uuid) is
  'P4-T05: who may be named the reviewer of this person (can_be_performance_reviewer), for whoever runs the reviews; empty for anyone else.';

-- Does the page offer to start reviews?
create function public.can_start_performance_reviews() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$ select private.runs_reviews() $$;
comment on function public.can_start_performance_reviews() is
  'P4-T05: the caller starts performance reviews (private.runs_reviews): HR, and with P2-T11 the Founder and the Business Head.';

-- What the caller may do with each review, and how it stands. Only the reviews they read.
create function public.performance_review_facts(p_ids uuid[])
  returns table (id uuid, can_edit boolean, can_share boolean, can_acknowledge boolean, can_correct boolean,
                 can_manage boolean, can_cancel boolean, person_left boolean, reviewer_ok boolean, text_version text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with r as (
    select x.*, public.can_write_performance_review(x.id, x.person_id, x.reviewer_id, x.status) as writes,
           not auth_hooks.person_has_access(x.person_id) as gone,
           exists (select 1 from public.performance_reviews n where n.person_id = x.person_id and n.cycle = x.cycle
                   and n.version > x.version and n.status in ('submitted', 'acknowledged')) as replaced,
           exists (select 1 from public.performance_reviews n where n.person_id = x.person_id and n.cycle = x.cycle
                   and n.version > x.version and n.status = 'draft') as correcting
    from public.performance_reviews x
    where x.id = any (p_ids[1:1000]) and public.can_see_performance_review_row(x.person_id, x.reviewer_id, x.status)
  )
  select r.id,
         r.status = 'draft' and r.writes,
         r.status = 'draft' and r.writes and not r.gone and private.acts_as_reviewer(r.person_id, r.reviewer_id),
         r.status = 'submitted' and r.person_id = public.current_person_id() and not r.replaced,
         r.status in ('submitted', 'acknowledged') and not r.gone and not r.replaced and not r.correcting
           and private.may_correct_review(r.person_id, r.reviewer_id),
         r.status = 'draft' and r.writes and private.runs_reviews(),
         r.status = 'draft' and r.writes and (private.runs_reviews() or (r.version > 1 and private.acts_as_reviewer(r.person_id, r.reviewer_id))),
         r.gone,
         private.can_be_performance_reviewer(r.reviewer_id, r.person_id),
         case when r.status = 'draft' then private.review_text_version(r.score, r.strengths, r.improvements, r.goals, r.correction_reason) end
  from r;
$$;
comment on function public.performance_review_facts(uuid[]) is
  'P4-T05: for the reviews the caller reads: may they write, share, acknowledge, correct, manage (reviewer, due day) or cancel it; has the person left; can its reviewer still review them; and the version of a draft''s text for save_performance_review.';

-- Saves the text of a draft as the caller, all of it, while it still is what the form was filled from (p_seen: the
-- text_version of performance_review_facts, or what the last save returned). Returns the version stored now. Saving
-- what is there already writes nothing.
create function public.save_performance_review(p_id uuid, p_seen text, p_score numeric, p_strengths text, p_improvements text,
                                               p_goals jsonb, p_reason text) returns text
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  r record;
  v text;
begin
  select x.person_id, x.reviewer_id, x.status, x.version, x.score, x.strengths, x.improvements, x.goals, x.correction_reason into r
  from public.performance_reviews x where x.id = p_id;
  if not found or not public.can_write_performance_review(p_id, r.person_id, r.reviewer_id, r.status) then
    raise exception using errcode = '42501', message = 'performance_reviews: you do not write this review';
  end if;
  if r.status <> 'draft' then
    raise exception using errcode = '22023', message = 'performance_reviews: this review is not a draft any more';
  end if;
  v := private.review_text_version(p_score, nullif(btrim(p_strengths), ''), nullif(btrim(p_improvements), ''),
                                   nullif(p_goals, '[]'::jsonb), case when r.version > 1 then nullif(btrim(p_reason), '') end);
  if v = private.review_text_version(r.score, r.strengths, r.improvements, r.goals, r.correction_reason) then
    return v;
  end if;
  update public.performance_reviews x
     set score = p_score, strengths = p_strengths, improvements = p_improvements, goals = p_goals,
         correction_reason = case when x.version > 1 then p_reason end
   where x.id = p_id and x.status = 'draft'
     and private.review_text_version(x.score, x.strengths, x.improvements, x.goals, x.correction_reason) = p_seen
  returning private.review_text_version(x.score, x.strengths, x.improvements, x.goals, x.correction_reason) into v;
  if not found then
    raise exception using errcode = '22023', message = 'performance_reviews: the text was changed after this page was opened';
  end if;
  return v;
end $$;
comment on function public.save_performance_review(uuid, text, numeric, text, text, jsonb, text) is
  'P4-T05: saves the text of a draft review as the caller, refused when it is not the text the form was filled from; returns the version of what is stored now.';

-- Shares a draft with the person: only the text the reviewer was looking at. performance_reviews_flow checks that it is
-- whole and freezes the KPI numbers.
create function public.share_performance_review(p_id uuid, p_seen text) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  update public.performance_reviews x set status = 'submitted'
   where x.id = p_id and x.status = 'draft'
     and private.review_text_version(x.score, x.strengths, x.improvements, x.goals, x.correction_reason) = p_seen;
  if not found then
    raise exception using errcode = '22023', message = 'performance_reviews: the text was changed after this page was opened';
  end if;
end $$;
comment on function public.share_performance_review(uuid, text) is
  'P4-T05: the reviewer shares a draft with the person; the KPI numbers are frozen then, and nothing in it changes afterwards.';

create function public.acknowledge_performance_review(p_id uuid, p_comment text default null) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  update public.performance_reviews x set status = 'acknowledged', person_comment = p_comment
   where x.id = p_id and x.status = 'submitted' and x.person_id = public.current_person_id();
  if not found then
    raise exception using errcode = '22023', message = 'performance_reviews: there is nothing to acknowledge here';
  end if;
end $$;
comment on function public.acknowledge_performance_review(uuid, text) is
  'P4-T05: the person acknowledges a review shared with them, once, with a comment if they want; the time is the database''s.';

-- A correction: a new draft with the same text. The shared version stays what the person sees until the new one is
-- shared, and stays readable after that.
create function public.correct_performance_review(p_id uuid, p_reason text) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  r public.performance_reviews;
  v uuid;
begin
  select * into r from public.performance_reviews x where x.id = p_id for update;
  if not found or me is null or not public.can_see_performance_review_row(r.person_id, r.reviewer_id, r.status)
     or not private.may_correct_review(r.person_id, r.reviewer_id) then
    raise exception using errcode = '42501', message = 'performance_reviews: only the reviewer corrects a shared review';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception using errcode = '22023', message = 'performance_reviews: say why the review is corrected';
  end if;
  if r.status not in ('submitted', 'acknowledged')
     or exists (select 1 from public.performance_reviews n where n.person_id = r.person_id and n.cycle = r.cycle
                and n.version > r.version and n.status <> 'cancelled') then
    raise exception using errcode = '22023', message = 'performance_reviews: only the newest shared version is corrected, once at a time';
  end if;
  insert into public.performance_reviews (person_id, cycle, version, replaces_id, correction_reason, reviewer_id, due_on,
                                          score, strengths, improvements, goals)
  values (r.person_id, r.cycle, r.version + 1, r.id, p_reason,
          case when private.can_be_performance_reviewer(r.reviewer_id, r.person_id) then r.reviewer_id else me end, r.due_on,
          r.score, r.strengths, r.improvements, r.goals)
  returning id into v;
  return v;
end $$;
comment on function public.correct_performance_review(uuid, text) is
  'P4-T05 (G-02): the reviewer, or who took over from them, opens a new version of a shared review with the reason; the shared one does not change.';

-- A review that a KPI counted (HR-04) is listed with its name.
select pg_temp.patch('kpi.record_card(text, uuid)', '    when ''person'' then',
  '    when ''performance_review'' then
      select ''Review of '' || coalesce(p.display_name, p.full_name) || '' · '' || x.cycle, ''/people/'' || x.person_id || ''?tab=reviews&review='' || x.id
        into label, path from public.performance_reviews x join public.people p on p.id = x.person_id where x.id = p_id;
    when ''person'' then');

-- =====================================================================================================
-- F. The audit log: that a text changed, never the text (the versions keep it)
-- =====================================================================================================
-- Whoever reads the log may be the person reviewed, or may not open the review at all. The list is changed in place.
select pg_temp.patch('audit.secret_columns()', '(''joiner_setups'', ''draft''),',
  '(''joiner_setups'', ''draft''),
         (''performance_reviews'', ''correction_reason''),
         (''performance_reviews'', ''goals''),
         (''performance_reviews'', ''improvements''),
         (''performance_reviews'', ''kpi_snapshot''),
         (''performance_reviews'', ''person_comment''),
         (''performance_reviews'', ''score''),
         (''performance_reviews'', ''strengths''),');
select audit.attach('public.performance_reviews');

-- =====================================================================================================
-- G. Other tasks
-- =====================================================================================================
-- HR-04 (P4-T02): the first version of a review HR wants. A correction is no second review that was due, and a cancelled
-- one is none.
select pg_temp.patch('kpi.hr_04(date, date)', 'kpi.due_records(''performance_reviews'', ''due_on'', p_from, p_to)',
  'kpi.due_records(''performance_reviews'', ''due_on'', p_from, p_to, ''t.version = 1 and t.status <> ''''cancelled'''''')');
-- The last day a row of P4-T02 can change, in the words of P4-T03 (P4-T03 build report, "The one line for P4-T02").
select pg_temp.patch('kpi.commercial_tidy(kpi.result, date)',
  'coalesce(p_row.breakdown, ''[]'') || ''[{"by": "status", "key": "still_open", "num": 1}]'';',
  'coalesce(p_row.breakdown, ''[]'')
      || jsonb_build_array(''{"by": "status", "key": "still_open", "num": 1}''::jsonb,
                           jsonb_build_object(''by'', ''open_until'', ''key'', ''yyyymmdd'', ''num'', to_char(p_open_until, ''YYYYMMDD'')::int));');
-- Handover (P4-T09): the two may be the reviewer now, so a review to write can go to them. Who may review this very
-- person is asked for each one (handover_refusal).
select pg_temp.patch('private.handover_kinds()', '''{digital_marketing_head,sales_head,team_lead,hr}'', ''HR chooses who writes a performance review.''',
  '''{founder,business_head,digital_marketing_head,sales_head,team_lead,hr}'', ''HR chooses who writes a performance review.''');

-- =====================================================================================================
-- Grants
-- =====================================================================================================
revoke all on function private.runs_reviews(), private.acts_as_reviewer(uuid, uuid), private.may_correct_review(uuid, uuid),
  private.review_period(text), private.review_text_version(numeric, text, text, jsonb, text), private.review_goals_ok(jsonb),
  private.review_lacks(int, numeric, text, text, jsonb, text), private.performance_reviews_flow(), private.default_reviewer(uuid) from public, anon, authenticated;
-- The invoker functions above call it as the signed-in person; it reads nothing.
grant execute on function private.review_text_version(numeric, text, text, jsonb, text) to authenticated;
revoke all on function kpi.review_snapshot(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function public.performance_review_kpis(uuid), public.start_performance_reviews(text, date, uuid),
  public.performance_reviewers(uuid), public.performance_review_facts(uuid[]), public.can_start_performance_reviews(),
  public.save_performance_review(uuid, text, numeric, text, text, jsonb, text), public.share_performance_review(uuid, text),
  public.acknowledge_performance_review(uuid, text), public.correct_performance_review(uuid, text) from public, anon;
grant execute on function public.performance_review_kpis(uuid), public.start_performance_reviews(text, date, uuid),
  public.performance_reviewers(uuid), public.performance_review_facts(uuid[]), public.can_start_performance_reviews(),
  public.save_performance_review(uuid, text, numeric, text, text, jsonb, text), public.share_performance_review(uuid, text),
  public.acknowledge_performance_review(uuid, text), public.correct_performance_review(uuid, text) to authenticated;
