-- P4-T02: the 35 KPIs of Sales (SAL), Sales Operations (SOP), Account Managers (AM), HR and Talent (TAL); docs/06,
-- formulas in kpi_definitions. The engine and its rules: 20261226010000_10_kpi_engine.
--
-- Who gets a row
--   SAL-01 to 07, SOP, HR, TAL   the company, and everyone who holds the role. No unit or department row: SAL-06 is
--                                money, and whoever oversees the unit would read it.
--   SAL-08, AM                   the company, and each person of the role over their own deals, calls or brands.
--
-- What makes a finished period stay as it was
--   * Things due (an answer, a brief, a review, a follow-up) are judged at the moment they were due.
--   * States (a complete record, an open proposal) are read as they stood at the end of the period.
--   * A cohort ("of the deals with a C1 in March, how many had a C2") follows its records to the end of the next month
--     (kpi.commercial_follow), which is also how long compute_all works a month out again. Then it is final.
--   * A record with a date people can put right belongs to one week or month only (kpi.commercial_decided).
--   * A time entered late counts; one that was on record when the period ended cannot be typed again (kpi.commercial_value).
--   * An owner, Account Manager or brand is the one of that moment, never today's.
-- So no KPI here is a snapshot: a past period can be worked out again at any time.
--
-- "offset 0" in a lateral keeps Postgres from working the row out again for every use of it.
--
-- Left out everywhere: deals marked as duplicates (except in SOP-03) and, TODO(Q-14), internal brands.
-- A breakdown holds fixed keys and numbers only. "not_counted" says why records are missing input; "status:still_open" that
-- the row can still grow, because its cohort is still followed (kpi.commercial_tidy).

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create function kpi.registry_commercial_people()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('SAL-01', false, '{opportunity}'::text[], 'Deals that became qualified in the week and still were at its end.'),
    ('SAL-02', false, '{opportunity}', 'New leads contacted, or disqualified, within the working hours of the setting, out of leads whose time was up.'),
    ('SAL-03', false, '{opportunity}', 'Deals with a C2 held by the end of the next month, out of deals whose first C1 was held in the month.'),
    ('SAL-04', false, '{opportunity}', 'Deals with a proposal sent by the end of the next month, out of deals whose first C2 was held in the month.'),
    ('SAL-05', false, '{opportunity}', 'Deals that reached payment by the end of the next month, out of deals whose first proposal was sent in the month.'),
    ('SAL-06', false, '{contract}', 'Value of client contracts signed in the month, in paise: monthly fee x months + one-time fee, before GST.'),
    ('SAL-07', false, '{opportunity}', 'Open deals with an owner, a next action, an expected value and a follow-up date, out of open deals at the end of the week.'),
    ('SAL-08', false, '{opportunity}', 'Deals that changed stage in the week, out of deals that were open in it, by their owner.'),
    ('SOP-01', false, '{opportunity}', 'Leads with an owner, or disqualified, within the working hours of the setting, out of leads whose time was up. Breakdown: in time, late, and given to someone else before the first contact (not counted: the reason is not recorded).'),
    ('SOP-02', false, '{opportunity}', 'Open deals with an email or phone, a source, an owner, a stage and a next action, out of open deals at the end of the week.'),
    ('SOP-03', false, '{opportunity}', 'Leads marked as a duplicate by the end of the next month, out of leads added in the month.'),
    ('SOP-04', false, '{opportunity}', 'Follow-ups with an owner and a date, out of follow-ups of open deals that came due in the week, and open deals past the first stage without a date.'),
    ('SOP-05', false, '{department_summary,department}', 'Weekly summaries of Sales Operations in time, out of weeks.'),
    ('AM-01',  false, '{call}', 'Calls whose form was complete on the day of the call, out of calls Account Managers held.'),
    ('AM-02',  false, '{call}', 'C1 calls with a complete form at the end of the week, out of C1 calls Account Managers held.'),
    ('AM-03',  false, '{opportunity}', 'Deals with a C2 planned or held by the end of the next month, out of deals whose first C1 was held in the month.'),
    ('AM-04',  false, '{opportunity}', 'Deals whose proposal brief was sent within 2 working days of the first C2, out of briefs due.'),
    ('AM-05',  false, '{proposal}', 'Sent proposals with a logged follow-up and a next date still to come, out of sent proposals whose first follow-up was due.'),
    ('AM-06',  false, '{onboarding_item}', 'Onboarding items done, or not applicable with a reason, out of items open in the quarter, at its end. Not of deals lost or in nurture.'),
    ('AM-07',  false, '{client_issue}', 'First answers in time, out of answers due; a reopened issue counts again.'),
    ('AM-08',  false, '{brand}', 'Client brands with an account review held by the date it was due, out of reviews due.'),
    ('AM-09',  false, '{invoice,contract}', 'Monthly invoices sent by the 5th, out of contracts to invoice.'),
    ('AM-10',  false, '{opportunity,sow}', 'Deals with a SOW signed within 3 days of payment, out of those due.'),
    ('HR-01',  false, '{person}', 'People with a manager (the Founder needs none), a department, a designation and a joining date, out of people who work here at the end of the month.'),
    ('HR-02',  false, '{person}', 'Joiner checklist items done by their due day, out of items due.'),
    ('HR-03',  false, '{leave_request}', 'Leave requests decided within the working hours of the setting (18), out of requests due.'),
    ('HR-04',  false, '{performance_review}', 'Performance reviews submitted by their due day, out of reviews due.'),
    ('HR-05',  false, '{hr_request}', 'HR requests resolved by their due time, out of requests due.'),
    ('HR-06',  false, '{person}', 'Policies acknowledged by the end of the next month, out of policies assigned in the month.'),
    ('TAL-01', false, '{requisition}', 'Requisitions with a role, skills, an urgency, a requester and an approval, out of open ones at the end of the week.'),
    ('TAL-02', false, '{requisition}', 'Median days from approval to the first shortlist, of requisitions shortlisted in the quarter. Breakdown: shortlisted, and approved but still waiting.'),
    ('TAL-03', false, '{candidate}', 'Candidates accepted for an interview by the end of the next month, out of candidates submitted in the month.'),
    ('TAL-04', false, '{candidate,meeting}', 'Interviews booked to begin by the agreed day, out of interviews asked for by a day of the week.'),
    ('TAL-05', false, '{candidate}', 'Offers accepted by the end of the next month, out of offers issued in the month.'),
    ('TAL-06', false, '{candidate}', 'Candidates who joined, out of accepted offers whose joining day came in the month.');
$$;

-- =====================================================================================================
-- Shared
-- =====================================================================================================
create function kpi.commercial_rows(p_role public.app_role, p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.holders(p_role, p_from, p_to);
$$;
create function kpi.commercial_own_rows(p_role public.app_role, p_from date, p_to date) returns kpi.subject[]
  language sql stable set search_path = public, pg_temp as $$
  select kpi.company() || kpi.each_person(p_role, p_from, p_to);
$$;

-- The last day a cohort of a month is followed: the end of the next month.
create function kpi.commercial_follow(p_from date) returns date
  language sql immutable set search_path = public, pg_temp as $$
  select (date_trunc('month', p_from::timestamp) + interval '2 months')::date - 1;
$$;

-- Every one of these columns has something in it.
create function kpi.commercial_filled(p_row jsonb, p_columns text[]) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select not exists (select 1 from unnest(p_columns) c where coalesce(p_row ->> c, '') !~ '[^[:space:]]');
$$;

-- A setting as it was at p_at, so that a new response time or new office hours do not judge old leads.
create function kpi.commercial_setting(p_key text, p_at timestamptz) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select a.before from public.audit_log a
                   where a.table_name = 'settings' and a.action = 'update' and a.at >= p_at and a.before ->> 'key' = p_key
                   order by a.at, a.id limit 1) -> 'value',
                  (select s.value from public.settings s where s.key = p_key));
$$;
-- A number of hours in it above 0, else the default (as private.lead_sla_hours and private.hr_request_due_at).
create function kpi.commercial_hours(p_key text, p_at timestamptz, p_default numeric) returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(x.v) = 'number' and (x.v #>> '{}')::numeric > 0 then (x.v #>> '{}')::numeric else p_default end
  from (select kpi.commercial_setting(p_key, p_at) as v) x;
$$;
-- p_from plus so many working hours (company calendar), in the office hours of that time. When these are today's, it is
-- work.add_working_hours; else its loop with the hours of then. Holidays are the ones known now.
create function kpi.commercial_due(p_from timestamptz, p_hours numeric) returns timestamptz
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_was jsonb := kpi.commercial_setting('working_hours', p_from);
  v_start time;
  v_end time;
  v_local timestamp := p_from at time zone work.time_zone();
  v_day date := v_local::date;
  v_open time := v_local::time;
  v_left interval := make_interval(secs => (p_hours * 3600)::double precision);
begin
  begin
    v_start := (v_was ->> 'start')::time;
    v_end := (v_was ->> 'end')::time;
  exception when others then
    v_start := null;
  end;
  if v_start is null or v_end is null or v_end <= v_start
     or (v_start, v_end) = (select w.starts, w.ends from work.day_window() w) then
    return work.add_working_hours(p_from, p_hours);
  end if;
  for i in 0 .. 3660 loop
    if work.is_working_day(v_day) and greatest(v_open, v_start) < v_end then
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

-- The same as kpi.row_at for a whole table: the rows changed at or after p_at, each as it stood at p_at. A row that is not
-- here has not changed since. One read of the log instead of one per record: a year of deals and calls needs that.
create function kpi.commercial_history(p_table text, p_at timestamptz) returns table (id uuid, before jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select distinct on (a.record_id) a.record_id, a.before from public.audit_log a
  where a.table_name = p_table and a.action = 'update' and a.at >= p_at and a.record_id is not null
  order by a.record_id, a.at, a.id;
$$;

-- One column of a record as it stood at p_at; still empty then: the first thing entered after it. So a time recorded late
-- counts, and one that was there already cannot be typed again later.
create function kpi.commercial_value(p_table text, p_id uuid, p_column text, p_at timestamptz, p_now jsonb) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(kpi.row_at(p_table, p_id, p_at, p_now) ->> p_column,
                  (select a.after ->> p_column from public.audit_log a
                   where a.table_name = p_table and a.record_id = p_id and a.action = 'update' and a.at >= p_at and a.after ->> p_column is not null
                   order by a.at, a.id limit 1),
                  p_now ->> p_column);
$$;

-- WHICH WEEK OR MONTH A RECORD BELONGS TO, by a date a person can put right (a signing date, the time of a call).
-- A period closes at the end of the next one: until then compute_all works it out again, after that never. A record
-- belongs to the first period in which its date lay when that period closed. So it is in one period only, whichever period
-- is asked for, a date put right in time moves it, and one put right too late does not.
-- Too late for both: a date moved back into a period that had closed without the record. It then stays where it was first
-- entered. A record entered after its period had closed belongs to none.
create function kpi.commercial_close(p_kind public.period_type, p_day date) returns timestamptz
  language sql stable set search_path = public, pg_temp as $$
  select kpi.day_end(n.period_end) from kpi.period_of(p_kind, p_day) p cross join lateral kpi.period_of(p_kind, p.period_end + 1) n;
$$;
-- The record as it stood when its period closed (or as it is, before that), its date in p_column; null when it has none.
create function kpi.commercial_decided(p_table text, p_id uuid, p_column text, p_kind public.period_type, p_now jsonb) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_dates date[];    -- the first day of every period its date ever lay in
  v_first text;      -- the date first entered
  v_start date;
  v_close timestamptz;
  v_was jsonb;
  v_day date;
begin
  select array_agg(distinct (kpi.period_of(p_kind, kpi.due_day(x.v))).period_start), (array_agg(x.v order by a.at, a.id, x.n))[1]
    into v_dates, v_first
  from public.audit_log a cross join lateral (values (1, a.before ->> p_column), (2, a.after ->> p_column)) x(n, v)
  where a.table_name = p_table and a.record_id = p_id and a.action = 'update'
    and a.before ->> p_column is distinct from a.after ->> p_column and x.v is not null;
  if v_first is null then
    v_first := p_now ->> p_column;
    if v_first is null then
      return null;
    end if;
    v_dates := array[(kpi.period_of(p_kind, kpi.due_day(v_first))).period_start];
  end if;
  foreach v_start in array v_dates loop
    v_close := kpi.commercial_close(p_kind, v_start);
    continue when (p_now ->> 'created_at')::timestamptz >= v_close;
    v_was := kpi.row_at(p_table, p_id, v_close, p_now);
    v_day := kpi.due_day(v_was ->> p_column);
    if (kpi.period_of(p_kind, v_day)).period_start = v_start then
      return v_was;
    elsif v_day < v_start and (kpi.period_of(p_kind, kpi.due_day(v_first))).period_start = v_start then
      return v_was || jsonb_build_object(p_column, v_first);
    end if;
  end loop;
  return null;
end $$;
-- The records of a table that belong to the days given.
create function kpi.commercial_decided_in(p_table text, p_column text, p_kind public.period_type, p_from date, p_to date)
  returns table (id uuid, rec jsonb)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  return query execute format($q$
    select t.id, d.rec from public.%1$I t
    cross join lateral (select kpi.commercial_decided(%1$L, t.id, %2$L, $5, to_jsonb(t)) as rec offset 0) d
    where ((t.%2$I >= $3 and t.%2$I < $4)
           or t.id in (select a.record_id from public.audit_log a
                       where a.table_name = %1$L and a.action = 'update' and a.at >= $3
                         and a.before ->> %2$L is distinct from a.after ->> %2$L
                         and kpi.due_day(a.before ->> %2$L) between $1 and $2))
      and kpi.due_day(d.rec ->> %2$L) between $1 and $2 $q$, p_table, p_column)
    using p_from, p_to, kpi.day_start(p_from), kpi.day_end(p_to), p_kind;
end $$;

-- What the page gets. Drops the reasons that count nothing, and says that a row is still open: records that count for it
-- can still come in until the end of p_open_until. The run of the night after that day takes the mark away.
create function kpi.commercial_tidy(p_row kpi.result, p_open_until date default null) returns kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  p_row.breakdown := (select jsonb_agg(e.x order by e.n) from jsonb_array_elements(p_row.breakdown) with ordinality e(x, n)
                      where not (e.x ->> 'by' = 'not_counted' and e.x -> 'num' = '0'));
  if work.local_date(now()) <= p_open_until and num_nonnulls(p_row.numerator, p_row.denominator) > 0 then
    p_row.breakdown := coalesce(p_row.breakdown, '[]') || '[{"by": "status", "key": "still_open", "num": 1}]';
  end if;
  return p_row;
end $$;

-- The deals of a moment, each as it stood then: no duplicates, no internal brands. TODO(Q-14).
create function kpi.commercial_is_client(p_deal jsonb) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select p_deal ->> 'duplicate_of' is null
     and not exists (select 1 from public.brands b where b.id = (p_deal ->> 'brand_id')::uuid and b.kind = 'internal');
$$;
create function kpi.commercial_deals(p_at timestamptz) returns table (id uuid, created_at timestamptz, was jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select o.id, o.created_at, w.was
  from public.opportunities o left join kpi.commercial_history('opportunities', p_at) h on h.id = o.id
  cross join lateral (select coalesce(h.before, to_jsonb(o)) as was offset 0) w
  where o.created_at < p_at and w.was ->> 'duplicate_of' is null
    and not exists (select 1 from public.brands b where b.id = (w.was ->> 'brand_id')::uuid and b.kind = 'internal');
$$;
create function kpi.commercial_deal(p_deal uuid, p_at timestamptz) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select kpi.row_at('opportunities', o.id, p_at, to_jsonb(o)) from public.opportunities o where o.id = p_deal;
$$;
-- Open, as FND-04: before the win (won_at, set at payment), not lost, not in nurture.
create function kpi.commercial_is_open(p_deal jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_deal ->> 'stage' in ('lead', 'contacted', 'c1', 'c2', 'growth_plan', 'proposal', 'negotiation', 'pro_forma', 'payment')
                  and p_deal ->> 'won_at' is null, false);
$$;
create function kpi.commercial_deals_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.opportunities o where o.created_at < (select kpi.day_end(p_to)));
$$;

-- The Account Manager of a deal at a moment; if it had none yet, the first one it got before p_until.
create function kpi.commercial_manager(p_deal uuid, p_at timestamptz, p_until timestamptz) returns uuid
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(kpi.commercial_deal(p_deal, p_at) ->> 'account_manager_id',
                  (select a.after ->> 'account_manager_id' from public.audit_log a
                   where a.table_name = 'opportunities' and a.record_id = p_deal and a.action = 'update' and a.at >= p_at and a.at < p_until
                     and a.after ->> 'account_manager_id' is not null
                   order by a.at, a.id limit 1))::uuid;
$$;

-- Calls held in the days given, each in the one week or month it belongs to (kpi.commercial_decided) and as it stood when
-- that closed: its kind, deal and owner are the ones of then. at: when it was held; for a completed call that does not say
-- so (not timed: missing input), when it was planned.
create function kpi.commercial_calls(p_kinds public.call_kind[], p_kind public.period_type, p_from date, p_to date)
  returns table (id uuid, opportunity_id uuid, brand_id uuid, kind text, at timestamptz, timed boolean, call jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select x.id, (x.rec ->> 'opportunity_id')::uuid, (x.rec ->> 'brand_id')::uuid, x.rec ->> 'kind', x.at::timestamptz, x.timed, x.rec
  from (select d.id, d.rec, d.rec ->> 'held_at' as at, true as timed from kpi.commercial_decided_in('calls', 'held_at', p_kind, p_from, p_to) d
        union all
        select d.id, d.rec, d.rec ->> 'scheduled_at', false from kpi.commercial_decided_in('calls', 'scheduled_at', p_kind, p_from, p_to) d
        where d.rec ->> 'held_at' is null) x
  where x.rec ->> 'status' = 'completed' and x.rec ->> 'kind' = any (p_kinds::text[]);
$$;
-- The deals whose first call of a kind was held in the days counted: no earlier one that belonged to an earlier period.
create function kpi.commercial_cohort(p_call public.call_kind, p_kind public.period_type, p_from date, p_to date)
  returns table (opportunity_id uuid, at timestamptz, timed boolean)
  language sql stable set search_path = public, pg_temp as $$
  with mine as materialized (
    select distinct on (c.opportunity_id) c.opportunity_id, c.at, c.timed from kpi.commercial_calls(array[p_call], p_kind, p_from, p_to) c
    where c.opportunity_id is not null order by c.opportunity_id, c.timed desc, c.at
  ), earlier as materialized (
    select d.rec ->> 'opportunity_id' as opportunity_id
    from public.calls x
    cross join lateral (select kpi.commercial_decided('calls', x.id, 'held_at', p_kind, to_jsonb(x)) as rec offset 0) d
    where (x.opportunity_id in (select m.opportunity_id from mine m)
           or x.id in (select a.record_id from public.audit_log a   -- moved to another deal since, by a repair
                       where a.table_name = 'calls' and a.action = 'update' and a.before ->> 'opportunity_id' is distinct from a.after ->> 'opportunity_id'))
      and d.rec ->> 'kind' = p_call::text and d.rec ->> 'status' = 'completed'
      and (d.rec ->> 'held_at')::timestamptz < (select kpi.day_start(p_from))
  )
  select m.opportunity_id, m.at, m.timed from mine m
  where not exists (select 1 from earlier e where e.opportunity_id = m.opportunity_id::text);
$$;
-- How far each deal had come with a call of a kind at a moment: held, untimed (completed, nothing says when), planned.
create function kpi.commercial_call_states(p_call public.call_kind, p_at timestamptz) returns table (opportunity_id uuid, state text)
  language sql stable set search_path = public, pg_temp as $$
  select (w.was ->> 'opportunity_id')::uuid,
         case when bool_or(w.was ->> 'status' = 'completed' and (w.was ->> 'held_at')::timestamptz < p_at) then 'held'
              when bool_or(w.was ->> 'status' = 'completed' and w.was ->> 'held_at' is null) then 'untimed'
              when bool_or(w.was ->> 'status' = 'scheduled') then 'planned' end
  from public.calls x left join kpi.commercial_history('calls', p_at) h on h.id = x.id
  cross join lateral (select coalesce(h.before, to_jsonb(x)) as was offset 0) w
  where (x.kind = p_call or h.id is not null) and x.created_at < p_at and w.was ->> 'kind' = p_call::text
  group by 1;
$$;
create function kpi.commercial_calls_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.calls c where c.created_at < (select kpi.day_end(p_to)));
$$;

-- When each deal's first proposal was sent, over all versions. Sending a revised version again stamps a new time, so
-- the first one is in the audit log. untimed: one was sent and nothing says when.
create function kpi.commercial_first_sent()
  returns table (opportunity_id uuid, sent_at timestamptz, untimed boolean, created_at timestamptz)
  language sql stable set search_path = public, pg_temp as $$
  select p.opportunity_id, min(least(p.sent_at, f.sent_at)),
         bool_or(p.sent_at is null and p.status in ('sent', 'accepted', 'rejected', 'expired')), min(p.created_at)
  from public.proposals p
  cross join lateral (select min((a.before ->> 'sent_at')::timestamptz) as sent_at from public.audit_log a
                      where a.table_name = 'proposals' and a.record_id = p.id and a.action = 'update') f
  group by p.opportunity_id;
$$;

-- Leads whose time for a first step was up in the days counted: created_at plus the working hours of the setting then.
-- was: the lead when its time was up. A lead marked as a duplicate by then is left out. closed: disqualified by then, so
-- it was dealt with in time (the coordinator's decision, 2026-12-26, until the user says otherwise).
create function kpi.commercial_leads_due(p_key text, p_default numeric, p_from date, p_to date)
  returns table (id uuid, due timestamptz, was jsonb, now jsonb, closed boolean)
  language sql stable set search_path = public, pg_temp as $$
  select o.id, x.due, w.was, to_jsonb(o), coalesce(w.was ->> 'qualification' = 'disqualified', false)
  from public.opportunities o
  cross join lateral (select kpi.commercial_due(o.created_at, kpi.commercial_hours(p_key, o.created_at, p_default)) as due offset 0) x
  cross join lateral (select kpi.row_at('opportunities', o.id, x.due + interval '1 microsecond', to_jsonb(o)) as was offset 0) w
  where o.created_at >= (select kpi.day_start(p_from - 30)) and o.created_at < (select kpi.day_end(p_to))
    and x.due >= (select kpi.day_start(p_from)) and x.due < (select kpi.day_end(p_to))
    and kpi.commercial_is_client(w.was);
$$;

-- Had this person left by the end of a day?
create function kpi.commercial_left(p_person uuid, p_day date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select case when p.exit_on is not null then p.exit_on < p_day
              else kpi.was('people', p.id, 'employment_status', kpi.day_end(p_day), p.employment_status::text) = 'exited' end
  from public.people p where p.id = p_person;
$$;

-- =====================================================================================================
-- Sales
-- =====================================================================================================
-- SAL-01. Qualified at the end of the week and not when it began. A qualification taken back within the week does not
-- count; one taken back later did count.
create function kpi.sal_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(1, null, false, null, null, null, array[d.id], null)::kpi.fact)
     from kpi.commercial_deals((select kpi.day_end(p_to))) d
     left join kpi.commercial_history('opportunities', (select kpi.day_start(p_from))) h on h.id = d.id
     where d.was ->> 'qualification' = 'qualified'
       and (d.created_at >= (select kpi.day_start(p_from)) or coalesce(h.before, d.was) ->> 'qualification' is distinct from 'qualified')),
    'sum', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

-- SAL-02. The time of first contact is the one on record at the end of the week, or the first one entered after it: one that
-- was there already cannot be typed again. A deal past the first stage was contacted; if nothing says when, that is
-- missing input.
create function kpi.sal_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row((l.closed or k.kept)::int, 1, m.missing, null, null, null, array[l.id],
                          case when m.missing then '{"not_counted:no_contact_time": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_leads_due('lead_first_response_sla_working_hours', 4, p_from, p_to) l
     cross join lateral (select kpi.commercial_value('opportunities', l.id, 'first_contacted_at', (select kpi.day_end(p_to)), l.now)::timestamptz as at offset 0) c
     cross join lateral (select coalesce(c.at <= l.due, false) as kept) k
     cross join lateral (select not l.closed and c.at is null and l.was ->> 'stage' not in ('lead', 'lost', 'nurture') as missing) m),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to), '{not_counted:no_contact_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

create function kpi.sal_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce(s.state = 'held', false)::int, 1, m.missing, null, null, null, array[c.opportunity_id],
                          case when m.missing then '{"not_counted:no_call_time": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_cohort('c1', 'month', p_from, p_to) c
     left join kpi.commercial_call_states('c2', kpi.day_end(kpi.commercial_follow(p_from))) s on s.opportunity_id = c.opportunity_id
     cross join lateral (select not c.timed or coalesce(s.state = 'untimed', false) as missing) m
     where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to), '{not_counted:no_call_time}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- SAL-04. Deals, not versions: a proposal sent three times is one deal that got a proposal.
create function kpi.sal_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce(s.sent_at < (select kpi.day_end(kpi.commercial_follow(p_from))), false)::int, 1, w.why is not null, null, null, null,
                          array[c.opportunity_id], jsonb_strip_nulls(jsonb_build_object(coalesce(w.why, 'x'), case when w.why is not null then 1 end)))::kpi.fact)
     from kpi.commercial_cohort('c2', 'month', p_from, p_to) c
     left join kpi.commercial_first_sent() s on s.opportunity_id = c.opportunity_id
     cross join lateral (select case when not c.timed then 'not_counted:no_call_time' when s.sent_at is null and s.untimed then 'not_counted:no_sent_time' end as why) w
     where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to), '{not_counted:no_call_time,not_counted:no_sent_time}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

create function kpi.sal_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row((kpi.commercial_deal(s.opportunity_id, (select kpi.day_end(kpi.commercial_follow(p_from)))) ->> 'won_at' is not null)::int, 1,
                          s.sent_at is null, null, null, null, array[s.opportunity_id],
                          case when s.sent_at is null then '{"not_counted:no_sent_time": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_first_sent() s
     where (s.sent_at is not null or s.untimed)
       and coalesce(s.sent_at, s.created_at) >= (select kpi.day_start(p_from)) and coalesce(s.sent_at, s.created_at) < (select kpi.day_end(p_to))
       and kpi.commercial_is_client(kpi.commercial_deal(s.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', exists (select 1 from public.proposals x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('sales_head', p_from, p_to), '{not_counted:no_sent_time}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- SAL-06. In paise, before GST. Each contract in the one month it belongs to (kpi.commercial_decided), at the fee and term it
-- had when that month closed, at the end of the next: a mistake put right by then is right here, a renewal later changes
-- nothing, and a contract cancelled by then is not booked. The months: term_months, else the whole months from start_on
-- to end_on (either way of writing the end, docs/02 F4). No fee, a retainer without a monthly fee, or a monthly fee
-- without a length: missing. TODO(Q-14): client brands only.
create function kpi.sal_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(v.value, null, v.value is null, null, null, null, array[k.id],
                          case when v.value is null then '{"not_counted:no_contract_value": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_decided_in('contracts', 'signed_on', 'month', p_from, p_to) k
     cross join lateral jsonb_populate_record(null::public.contracts, k.rec) c
     join public.brands b on b.id = c.brand_id
     cross join lateral (select coalesce(c.term_months, (
         select (extract(year from e.a) * 12 + extract(month from e.a))::int
         from (values (1, age(c.end_on + 1, c.start_on)), (2, age(c.end_on, c.start_on))) e(n, a)
         where extract(day from e.a) = 0 and e.a > interval '0' order by e.n limit 1)) as months) t
     cross join lateral (select case
         when c.monthly_fee is null and (c.one_time_fee is null or c.pricing_model in ('retainer', 'hybrid')) then null
         when c.monthly_fee > 0 and t.months is null then null
         else coalesce(c.monthly_fee::numeric * t.months, 0) + coalesce(c.one_time_fee, 0) end as value) v
     where b.kind = 'client' and c.status <> 'cancelled'),
    'sum', exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('sales_head', p_from, p_to), '{not_counted:no_contract_value}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- SAL-07 and SOP-02: open deals at the end of the week with these columns filled; SOP-02 also with a way to reach them.
create function kpi.commercial_complete_facts(p_to date, p_columns text[], p_contact boolean) returns kpi.fact[]
  language sql stable set search_path = public, pg_temp as $$
  select array_agg(row((kpi.commercial_filled(d.was, p_columns)
                        and (not p_contact or kpi.commercial_filled(d.was, '{contact_email}') or kpi.commercial_filled(d.was, '{contact_phone}')))::int,
                       1, false, null, null, null, array[d.id], null)::kpi.fact)
  from kpi.commercial_deals((select kpi.day_end(p_to))) d where kpi.commercial_is_open(d.was);
$$;
create function kpi.sal_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.commercial_complete_facts(p_to, '{owner_id,next_action,expected_monthly_value,follow_up_on}', false),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

-- SAL-08. Open in the week: at its beginning, at its end, or added in it. Any change of stage counts, once per deal, also
-- to lost and backwards. The owner is the one at the end of the week.
create function kpi.sal_08(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(exists (select 1 from public.opportunity_stage_history h
                                  where h.opportunity_id = d.id and h.from_stage is not null and h.from_stage <> h.to_stage
                                    and h.changed_at >= (select kpi.day_start(p_from)) and h.changed_at < (select kpi.day_end(p_to)))::int,
                          1, false, null, null, array_remove(array[(d.was ->> 'owner_id')::uuid], null), array[d.id], null)::kpi.fact)
     from kpi.commercial_deals((select kpi.day_end(p_to))) d
     left join kpi.commercial_history('opportunities', (select kpi.day_start(p_from))) h on h.id = d.id
     where kpi.commercial_is_open(d.was) or d.created_at >= (select kpi.day_start(p_from)) or kpi.commercial_is_open(h.before)),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_own_rows('sales_exec', p_from, p_to)) r;
$$;

-- SOP-01. A lead that was given to someone else before the first contact, by the end of the next week, may have had the
-- wrong owner first. Nothing records why an owner changes, so it cannot be judged: missing input, shown in the breakdown.
-- One disqualified in time needed no owner.
create function kpi.sop_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(case when x.how = 'in_time' then 1 else 0 end, 1, x.how in ('reassigned', 'not_known'), null, null, null, array[l.id],
                          jsonb_build_object('assigned:' || x.how, 1))::kpi.fact)
     from kpi.commercial_leads_due('lead_routing_sla_working_hours', 2, p_from, p_to) l
     cross join lateral (select case
         when l.closed then 'in_time'
         when l.was ->> 'owner_id' is null then 'late'
         when l.was ->> 'owner_assigned_at' is null then 'not_known'
         when (l.was ->> 'owner_assigned_at')::timestamptz > l.due then 'late'
         when exists (select 1 from public.audit_log a
                      where a.table_name = 'opportunities' and a.record_id = l.id and a.action = 'update'
                        and a.before ->> 'owner_id' is not null and a.before ->> 'owner_id' is distinct from a.after ->> 'owner_id'
                        and a.at < least((select kpi.day_start(p_from + 14)),
                                         (kpi.commercial_deal(l.id, (select kpi.day_start(p_from + 14))) ->> 'first_contacted_at')::timestamptz)) then 'reassigned'
         else 'in_time' end as how offset 0) x),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to),
    '{assigned:in_time,assigned:late,assigned:reassigned,assigned:not_known}') r
  cross join lateral kpi.commercial_tidy(r, p_from + 13) t;
$$;

create function kpi.sop_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.commercial_complete_facts(p_to, '{source,owner_id,stage,next_action}', true),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to)) r;
$$;

create function kpi.sop_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row((kpi.commercial_deal(o.id, (select kpi.day_end(kpi.commercial_follow(p_from)))) ->> 'duplicate_of' is not null)::int, 1,
                          false, null, null, null, array[o.id], null)::kpi.fact)
     from public.opportunities o
     where o.created_at >= (select kpi.day_start(p_from)) and o.created_at < (select kpi.day_end(p_to))),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to)) r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- SOP-04. A follow-up date comes due when its day begins with it (or it is set on the day itself): it counts then, also
-- when the next date is set on the same day, which is what a good follow-up does. An open deal past the first stage with
-- no date at the end of the week is a follow-up nobody planned.
create function kpi.sop_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with planned as (
    select o.id, o.follow_up_on as day from public.opportunities o where o.follow_up_on between p_from and p_to
    union
    select a.record_id, (a.before ->> 'follow_up_on')::date from public.audit_log a
    where a.table_name = 'opportunities' and a.action = 'update' and a.at >= (select kpi.day_start(p_from))
      and a.before ->> 'follow_up_on' is distinct from a.after ->> 'follow_up_on'
      and (a.before ->> 'follow_up_on')::date between p_from and p_to
  ), due as (
    select o.id, case when o.created_at < kpi.day_start(p.day) and m.was ->> 'follow_up_on' = p.day::text then m.was
                      when o.created_at < kpi.day_end(p.day) and e.was ->> 'follow_up_on' = p.day::text then e.was end as was
    from planned p join public.opportunities o on o.id = p.id
    cross join lateral (select kpi.row_at('opportunities', o.id, kpi.day_start(p.day), to_jsonb(o)) as was offset 0) m
    cross join lateral (select kpi.row_at('opportunities', o.id, kpi.day_end(p.day), to_jsonb(o)) as was offset 0) e
  )
  select r.* from kpi.rollup(
    (select array_agg(row((d.was ->> 'owner_id' is not null)::int, 1, false, null, null, null, array[d.id], null)::kpi.fact)
     from due d where kpi.commercial_is_open(d.was) and kpi.commercial_is_client(d.was))
    || (select array_agg(row(0, 1, false, null, null, null, array[d.id], null)::kpi.fact)
        from kpi.commercial_deals((select kpi.day_end(p_to))) d
        where kpi.commercial_is_open(d.was) and d.was ->> 'stage' <> 'lead' and d.was ->> 'follow_up_on' is null),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to)) r;
$$;

-- SOP-05. As FND-07 (kpi.summaries_due), for the department Sales Operations. Only a Team Lead writes a weekly summary
-- (docs/04): a week in which the department had none, and none was sent, is missing input and not a miss.
create function kpi.sop_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(s.on_time::int, 1, s.on_time is null or s.missing, null, null, null, array[coalesce(s.source_id, d.id)],
                          case when s.on_time is null then '{"not_counted:no_team_lead": 1}'::jsonb
                               when s.missing then '{"not_counted:no_late_mark": 1}'::jsonb end)::kpi.fact)
     from generate_series(p_from, p_to, interval '1 day') w(day) join public.departments d on d.code = 'sales_ops'
     left join lateral (select x.on_time, x.missing, x.source_id from kpi.summaries_due(w.day::date, p_to) x
                        where x.department_id = d.id order by x.source_id limit 1) s on true
     where extract(isodow from w.day) = 1 and work.weekly_summary_due(w.day::date) < (select kpi.day_end(p_to))),
    'pct', kpi.summaries_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to), '{not_counted:no_team_lead,not_counted:no_late_mark}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- The calls Account Managers held in the week: who held it at the end of the week (a call entered later: as entered); one
-- without an owner is the Account Manager's of its deal or brand on that day. Not a call by someone who was not an
-- Account Manager then, nor, TODO(Q-14), one about our own brands.
create function kpi.commercial_manager_calls(p_kinds public.call_kind[], p_from date, p_to date)
  returns table (id uuid, manager_id uuid, at timestamptz, timed boolean, call jsonb, was jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select c.id, p.id, c.at, c.timed, c.call, w.was
  from kpi.commercial_calls(p_kinds, 'week', p_from, p_to) c join public.calls x on x.id = c.id
  cross join lateral (select case when x.created_at < (select kpi.day_end(p_to)) then kpi.row_at('calls', c.id, (select kpi.day_end(p_to)), to_jsonb(x)) end as was offset 0) w
  cross join lateral (select kpi.day_end(work.local_date(c.at)) as over_at offset 0) d
  cross join lateral (select kpi.commercial_deal(c.opportunity_id, d.over_at) as deal offset 0) o
  join public.people p on p.id = coalesce(
    case when w.was is null then c.call ->> 'owner_id' else w.was ->> 'owner_id' end, kpi.commercial_manager(c.opportunity_id, c.at, d.over_at)::text,
    (select kpi.was('brands', b.id, 'account_manager_id', c.at, b.account_manager_id::text) from public.brands b where b.id = c.brand_id))::uuid
  where kpi.was('people', p.id, 'role', c.at, p.role::text) = 'account_manager'
    and not exists (select 1 from public.brands b where b.id in (c.brand_id, (o.deal ->> 'brand_id')::uuid) and b.kind = 'internal');
$$;

-- AM-01. notes_submitted_at is stamped the first time the form is complete and does not change.
create function kpi.am_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce((h.call ->> 'notes_submitted_at')::timestamptz < kpi.day_end(work.local_date(h.at)), false)::int, 1,
                          not h.timed, null, null, array[h.manager_id], array[h.id],
                          case when not h.timed then '{"not_counted:no_call_time": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_manager_calls(enum_range(null::public.call_kind), p_from, p_to) h),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_call_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-02. Complete at the end of the week: a call entered only after it was not.
create function kpi.am_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce((h.was ->> 'notes_complete')::boolean, false)::int, 1, w.why is not null, null, null, array[h.manager_id], array[h.id],
                          case when w.why is not null then jsonb_build_object(w.why, 1) end)::kpi.fact)
     from kpi.commercial_manager_calls('{c1}', p_from, p_to) h
     cross join lateral (select case when not h.timed then 'not_counted:no_call_time'
                                     when h.was is not null and h.was ->> 'notes_complete' is null then 'not_counted:form_not_checked' end as why) w),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_call_time,not_counted:form_not_checked}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-03. Whose deal it was when the C1 was held; if nobody's, whoever got it before the month was closed.
create function kpi.am_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row((s.state is not null)::int, 1, not c.timed, null, null,
                          array_remove(array[kpi.commercial_manager(c.opportunity_id, c.at, f.over_at)], null), array[c.opportunity_id],
                          case when not c.timed then '{"not_counted:no_call_time": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_cohort('c1', 'month', p_from, p_to) c
     cross join (select kpi.day_end(kpi.commercial_follow(p_from)) as over_at) f
     left join kpi.commercial_call_states('c2', kpi.day_end(kpi.commercial_follow(p_from))) s on s.opportunity_id = c.opportunity_id
     where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_call_time}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- AM-04. Due at the end of the second working day (company calendar) after the day of the deal's first C2, unless the
-- deal was lost or parked by then. The Account Manager is the one of the C2, or who got the deal before the brief was due.
-- When a brief was sent: what was on record at the end of the week, or the first thing entered after it. Until the first
-- brief is recorded at all, one that is not there is missing input and not a miss.
create function kpi.am_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, w.why is not null, null, null,
                          array_remove(array[kpi.commercial_manager(c.opportunity_id, c.at, o.over_at)], null), array[c.opportunity_id],
                          case when w.why is not null then jsonb_build_object(w.why, 1) end)::kpi.fact)
     from kpi.commercial_cohort('c2', 'week', p_from - 30, p_to) c
     cross join (select exists (select 1 from public.proposals x where x.brief_sent_at < kpi.day_end(p_to))
                     or exists (select 1 from public.audit_log a where a.table_name = 'proposals' and a.action = 'update'
                                  and (a.before ->> 'brief_sent_at')::timestamptz < kpi.day_end(p_to)) as used) u
     cross join lateral (select work.add_working_days(work.local_date(c.at), 2) as day offset 0) d
     cross join lateral (select kpi.day_end(d.day) as over_at) o
     cross join lateral (select kpi.commercial_deal(c.opportunity_id, o.over_at) as was offset 0) x
     cross join lateral (select exists (
         select 1 from public.proposals p
         where p.opportunity_id = c.opportunity_id
           and kpi.commercial_value('proposals', p.id, 'brief_sent_at', (select kpi.day_end(p_to)), to_jsonb(p))::timestamptz < o.over_at) as kept offset 0) k
     cross join lateral (select case when not c.timed then 'not_counted:no_call_time' when not (k.kept or u.used) then 'not_counted:no_brief_recorded' end as why) w
     where d.day between p_from and p_to and x.was ->> 'stage' not in ('lost', 'nurture') and kpi.commercial_is_client(x.was)),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_call_time,not_counted:no_brief_recorded}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-05. Open: the latest version the client got, of an open deal, not answered. A newer draft does not hide it: the
-- client still has that one (the alert proposal_followup_due stops at a newer draft). The first follow-up is due 3 days
-- after sending; until then there is no outcome to log, and the proposal is left out.
create function kpi.am_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with latest as (
    select distinct on (p.opportunity_id) p.id, p.opportunity_id, w.was
    from public.proposals p left join kpi.commercial_history('proposals', (select kpi.day_end(p_to))) h on h.id = p.id
    cross join lateral (select coalesce(h.before, to_jsonb(p)) as was offset 0) w
    where p.created_at < (select kpi.day_end(p_to))
      and (w.was ->> 'sent_at' is not null or w.was ->> 'status' in ('sent', 'accepted', 'rejected', 'expired'))
    order by p.opportunity_id, p.version desc
  )
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce((l.was ->> 'follow_up_due_on')::date > p_to and l.was ->> 'last_follow_up_at' is not null, false)::int, 1,
                          l.was ->> 'sent_at' is null, null, null, array_remove(array[(d.was ->> 'account_manager_id')::uuid], null), array[l.id],
                          case when l.was ->> 'sent_at' is null then '{"not_counted:no_sent_time": 1}'::jsonb end)::kpi.fact)
     from latest l join kpi.commercial_deals((select kpi.day_end(p_to))) d on d.id = l.opportunity_id
     where l.was ->> 'status' = 'sent' and kpi.commercial_is_open(d.was)
       and (l.was ->> 'last_follow_up_at' is not null or coalesce(work.local_date((l.was ->> 'sent_at')::timestamptz) + 3 <= p_to, true))),
    'pct', exists (select 1 from public.proposals x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_sent_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-06. Items open at the beginning of the quarter or added in it, as they stood at its end. Not those of a deal that was
-- lost or in nurture then (its checklist is kept as it is, and nobody can close it), nor of a brand that was lost.
-- TODO(Q-14): client brands only.
create function kpi.am_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((e.was ->> 'status' = 'done' or (e.was ->> 'status' = 'not_applicable' and kpi.commercial_filled(e.was, '{na_reason}')))::int, 1,
                          false, null, null, array_remove(array[(w.was ->> 'account_manager_id')::uuid], null), array[i.id], null)::kpi.fact)
     from public.onboarding_items i join public.brands b on b.id = i.brand_id
     cross join lateral (select kpi.row_at('onboarding_items', i.id, (select kpi.day_end(p_to)), to_jsonb(i)) as was offset 0) e
     cross join lateral (select kpi.row_at('brands', b.id, (select kpi.day_end(p_to)), to_jsonb(b)) as was offset 0) w
     where b.kind = 'client' and w.was ->> 'status' <> 'churned' and i.created_at < (select kpi.day_end(p_to))
       and coalesce(kpi.commercial_deal(i.opportunity_id, (select kpi.day_end(p_to))) ->> 'stage', 'none') not in ('lost', 'nurture')
       and (i.created_at >= (select kpi.day_start(p_from))
            or kpi.was('onboarding_items', i.id, 'status', (select kpi.day_start(p_from)), i.status::text) = 'pending')),
    'pct', exists (select 1 from public.onboarding_items x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

-- AM-07. Every round of an issue: the running one, and the ones a reopening closed (client_issues.earlier_rounds, written
-- by the trigger only). The due time of a round is the first that was still in force when it passed. An issue cancelled
-- by then is left out; one cancelled later was due. TODO(Q-14): client brands only.
create function kpi.am_07(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with round as (
    select i.id, i.brand_id, i.reopened_at as opened, i.due_at, i.responded_at,
           i.responded_at is null and i.status in ('responded', 'resolved') as untimed, i.raised_on, to_jsonb(i) as now
    from public.client_issues i
    union all
    select i.id, i.brand_id, case when e.n > 1 then (e.x ->> 'opened_at')::timestamptz end, (e.x ->> 'due_at')::timestamptz,
           (e.x ->> 'responded_at')::timestamptz, false, i.raised_on, to_jsonb(i)
    from public.client_issues i cross join lateral jsonb_array_elements(coalesce(i.earlier_rounds, '[]')) with ordinality e(x, n)
  ), due as (
    select r.id, r.brand_id, r.responded_at, r.untimed, r.raised_on, r.now,
           coalesce((select (a.before ->> 'due_at')::timestamptz from public.audit_log a
                     where a.table_name = 'client_issues' and a.record_id = r.id and a.action = 'update'
                       and (a.before ->> 'reopened_at')::timestamptz is not distinct from r.opened
                       and (a.after ->> 'reopened_at')::timestamptz is not distinct from r.opened
                       and a.before ->> 'due_at' is distinct from a.after ->> 'due_at' and a.at >= (a.before ->> 'due_at')::timestamptz
                     order by a.at, a.id limit 1), r.due_at) as due_at
    from round r
  )
  select t.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, y.why is not null, null, null,
                          array_remove(array[kpi.was('brands', b.id, 'account_manager_id', t.at, b.account_manager_id::text)::uuid], null),
                          array[d.id], case when y.why is not null then jsonb_build_object(y.why, 1) end)::kpi.fact)
     from due d join public.brands b on b.id = d.brand_id
     cross join lateral (select coalesce(d.due_at, d.raised_on) as at) t
     cross join lateral (select kpi.row_at('client_issues', d.id, t.at + interval '1 microsecond', d.now) as was offset 0) w
     cross join lateral (select coalesce(d.responded_at <= d.due_at, false) or coalesce((w.was ->> 'responded_at')::timestamptz <= d.due_at, false) as kept) k
     cross join lateral (select case when d.due_at is null then 'not_counted:no_due_time' when not k.kept and d.untimed then 'not_counted:no_answer_time' end as why) y
     where b.kind = 'client' and t.at >= (select kpi.day_start(p_from)) and t.at < (select kpi.day_end(p_to))
       and w.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.client_issues x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_due_time,not_counted:no_answer_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-08. A review was due on every date of next_review_on that came while it stood, and on one that moved on because the
-- review was held before it. Held for it: after the date was set. The date is the last review's, else "client since", plus
-- review_cadence_months (20261226151000). A client without either has no date: missing input. The reviews are read as they
-- stood at the end of the next month. TODO(Q-14): client brands only.
create function kpi.am_08(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with held as materialized (
    select (w.was ->> 'brand_id')::uuid as brand_id, (w.was ->> 'held_at')::timestamptz as held_at,
           coalesce(w.was ->> 'held_at', w.was ->> 'scheduled_at')::timestamptz as at
    from public.calls c left join kpi.commercial_history('calls', kpi.day_end(kpi.commercial_follow(p_from))) h on h.id = c.id
    cross join lateral (select coalesce(h.before, to_jsonb(c)) as was offset 0) w
    where (c.kind = 'account_review' or h.id is not null) and w.was ->> 'kind' = 'account_review'
      and c.created_at < (select kpi.day_end(kpi.commercial_follow(p_from))) and w.was ->> 'status' = 'completed' and w.was ->> 'brand_id' is not null
  ), planned as (
    select b.id, b.next_review_on as day from public.brands b where b.next_review_on between p_from and p_to
    union
    select a.record_id, (a.before ->> 'next_review_on')::date
    from public.brands b join public.audit_log a on a.table_name = 'brands' and a.record_id = b.id and a.action = 'update'
    where (a.before ->> 'next_review_on')::date between p_from and p_to
  ), due as (
    select b.id, w.was, coalesce(w.was ->> 'next_review_on' = p.day::text, false) as stood,
           exists (select 1 from held h where h.brand_id = b.id and h.held_at >= s.at and h.held_at < kpi.day_end(p.day)) as reviewed,
           exists (select 1 from held h where h.brand_id = b.id and h.held_at is null and h.at >= s.at and h.at < kpi.day_end(p.day)) as untimed
    from planned p join public.brands b on b.id = p.id and b.kind = 'client'
    cross join lateral (select kpi.row_at('brands', b.id, kpi.day_end(p.day), to_jsonb(b)) as was offset 0) w
    cross join lateral (select coalesce((select max(a.at) from public.audit_log a
                                         where a.table_name = 'brands' and a.record_id = b.id and a.action = 'update' and a.at < kpi.day_end(p.day)
                                           and a.after ->> 'next_review_on' = p.day::text and a.before ->> 'next_review_on' is distinct from p.day::text),
                                        b.created_at) as at) s
  )
  select t.* from kpi.rollup(
    (select array_agg(row(d.reviewed::int, 1, m.missing, null, null, array_remove(array[(d.was ->> 'account_manager_id')::uuid], null), array[d.id],
                          case when m.missing then '{"not_counted:no_call_time": 1}'::jsonb end)::kpi.fact)
     from due d cross join lateral (select not d.reviewed and d.untimed as missing) m
     where (d.stood or d.reviewed) and d.was ->> 'status' in ('active', 'notice'))
    || (select array_agg(row(null, null, true, null, null, array_remove(array[(w.was ->> 'account_manager_id')::uuid], null), array[b.id],
                             '{"not_counted:no_review_date": 1}')::kpi.fact)
        from public.brands b cross join lateral (select kpi.row_at('brands', b.id, (select kpi.day_end(p_to)), to_jsonb(b)) as was offset 0) w
        where b.kind = 'client' and b.created_at < (select kpi.day_end(p_to)) and w.was ->> 'status' in ('active', 'notice')
          and w.was ->> 'next_review_on' is null),
    'pct', kpi.brands_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_review_date,not_counted:no_call_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-09. To invoice: the contracts public.invoices_to_send counts (active, billed monthly, begun by the 5th, of an active
-- client), as they stood at the end of the 5th. An invoice filed without its contract counts only when the brand has one
-- contract billed that month. Nothing is due before the 5th is over. TODO(Q-14): client brands only.
create function kpi.am_09(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with bill as (
    select k.id, b.id as brand_id, w.was ->> 'account_manager_id' as manager,
           c.was ->> 'status' = 'active' and (c.was ->> 'start_on')::date <= p_from + 4 and w.was ->> 'status' in ('active', 'notice') as owed,
           count(*) over (partition by b.id) as contracts
    from public.contracts k
    cross join lateral (select kpi.row_at('contracts', k.id, (select kpi.day_end(p_from + 4)), to_jsonb(k)) as was offset 0) c
    join public.brands b on b.id = (c.was ->> 'brand_id')::uuid
    cross join lateral (select kpi.row_at('brands', b.id, (select kpi.day_end(p_from + 4)), to_jsonb(b)) as was offset 0) w
    where p_from + 4 <= p_to and b.kind = 'client' and k.created_at < (select kpi.day_end(p_from + 4))
      and c.was ->> 'status' not in ('draft', 'cancelled') and c.was ->> 'pricing_model' <> 'project'
      and (c.was ->> 'start_on')::date < (p_from + interval '1 month')::date and coalesce((c.was ->> 'end_on')::date >= p_from, true)
  ), sent as materialized (
    -- An invoice that was sent on the 5th, as it stood then; one sent later in the days counted, as it stood at their end;
    -- any other, as it is.
    select i.id, (x.inv ->> 'brand_id')::uuid as brand_id, (x.inv ->> 'contract_id')::uuid as contract_id, s.sent and s.sent_on <= p_from + 4 as kept,
           s.sent and s.sent_on is null as undated
    from public.invoices i
    left join kpi.commercial_history('invoices', (select kpi.day_end(p_from + 4))) h on h.id = i.id
    left join kpi.commercial_history('invoices', (select kpi.day_end(p_to))) g on g.id = i.id
    cross join lateral (select coalesce(h.before, to_jsonb(i)) as was offset 0) w
    cross join lateral (select coalesce(g.before, to_jsonb(i)) as was offset 0) e
    cross join lateral (select case when i.created_at < (select kpi.day_end(p_from + 4)) and w.was ->> 'status' in ('sent', 'partially_paid', 'paid')
                                      and (w.was ->> 'sent_on')::date <= p_from + 4 then w.was
                                    when i.created_at < (select kpi.day_end(p_to)) and e.was ->> 'status' in ('sent', 'partially_paid', 'paid') then e.was
                                    else to_jsonb(i) end as inv offset 0) x
    cross join lateral (select x.inv ->> 'status' in ('sent', 'partially_paid', 'paid') as sent, (x.inv ->> 'sent_on')::date as sent_on) s
    where x.inv ->> 'kind' = 'tax_invoice' and (x.inv ->> 'period_month')::date >= p_from
      and (x.inv ->> 'period_month')::date < (p_from + interval '1 month')::date
  )
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce(s.kept, false)::int, 1, m.missing, null, null, array_remove(array[b.manager::uuid], null), array[coalesce(s.id, b.id)],
                          case when m.missing then '{"not_counted:no_sent_day": 1}'::jsonb end)::kpi.fact)
     from bill b left join lateral (
       select x.* from sent x
       where x.brand_id = b.brand_id and (x.contract_id = b.id or (x.contract_id is null and b.contracts = 1))
       order by coalesce(x.kept, false) desc, x.undated desc, x.id limit 1) s on true
     cross join lateral (select not coalesce(s.kept, false) and coalesce(s.undated, false) as missing) m
     where b.owed),
    'pct', exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_sent_day}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- AM-10. Due on the third day after the day the deal reached payment. A deal moved back, lost or parked by then is left
-- out. Any version signed by then counts; a signed SOW keeps its signing date when a new version replaces it.
create function kpi.am_10(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with won as (
    select x.id, x.won_at, kpi.day_end(work.local_date(x.won_at) + 3) as over_at, work.local_date(x.won_at) + 3 as day
    from (select o.id, o.won_at from public.opportunities o
          union
          select a.record_id, (a.before ->> 'won_at')::timestamptz from public.audit_log a
          where a.table_name = 'opportunities' and a.action = 'update' and a.at >= (select kpi.day_start(p_from)) and a.before ->> 'won_at' is not null) x
    where x.won_at >= (select kpi.day_start(p_from - 3)) and x.won_at < (select kpi.day_end(p_to - 3))
  )
  select t.* from kpi.rollup(
    (select array_agg(row((s.id is not null)::int, 1, m.missing, null, null,
                          array_remove(array[kpi.commercial_manager(w.id, w.won_at, w.over_at)], null), array[w.id, s.id],
                          case when m.missing then '{"not_counted:no_signing_day": 1}'::jsonb end)::kpi.fact)
     from won w
     cross join lateral (select kpi.commercial_deal(w.id, w.over_at) as was offset 0) d
     left join lateral (
       select x.id from public.sows x
       where x.opportunity_id = w.id
         and kpi.commercial_value('sows', x.id, 'signed_on', (select kpi.day_end(p_to)), to_jsonb(x))::date <= w.day
       order by x.version limit 1) s on true
     cross join lateral (select s.id is null and exists (select 1 from public.sows u where u.opportunity_id = w.id and u.status = 'signed' and u.signed_on is null) as missing) m
     where (d.was ->> 'won_at')::timestamptz = w.won_at and d.was ->> 'stage' not in ('lost', 'nurture') and kpi.commercial_is_client(d.was)),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_signing_day}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- =====================================================================================================
-- HR
-- =====================================================================================================
-- HR-01. Everyone who works here at the end of the month: joined (or no joining date: one of the required fields) and not
-- left, whatever their status. The Founder reports to nobody.
create function kpi.hr_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((kpi.commercial_filled(w.was, '{department_id,designation,joined_on}')
                           and (w.was ->> 'role' = 'founder' or w.was ->> 'manager_id' is not null))::int, 1, false, null, null, null, array[p.id], null)::kpi.fact)
     from public.people p cross join lateral (select kpi.row_at('people', p.id, (select kpi.day_end(p_to)), to_jsonb(p)) as was offset 0) w
     where p.created_at < (select kpi.day_end(p_to)) and coalesce((w.was ->> 'joined_on')::date <= p_to, true) and not kpi.commercial_left(p.id, p_to)),
    'pct', exists (select 1 from public.people x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
$$;

-- HR-02. The records are the item and its person (an item has no page of its own). Not the items of someone who had left.
create function kpi.hr_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.commercial_value('employee_onboarding_items', d.id, 'done_at', (select kpi.day_end(p_to)), d.now)::timestamptz < d.over_at, false)::int, 1,
                          false, null, null, null, array[d.id, (d.was ->> 'person_id')::uuid], null)::kpi.fact)
     from kpi.due_records('employee_onboarding_items', 'due_on', p_from, p_to) d
     where not kpi.commercial_left((d.was ->> 'person_id')::uuid, work.local_date(d.over_at) - 1)),
    'pct', exists (select 1 from public.employee_onboarding_items x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
$$;

-- HR-03. settings.leave_request_sla_working_hours after the request, 18 (two working days) when it is not a number:
-- TODO(Q-09), the default the user was told. A request cancelled before it was due is left out.
create function kpi.hr_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, null, null, array[l.id],
                          case when k.kept is null then '{"not_counted:no_decision_time": 1}'::jsonb end)::kpi.fact)
     from public.leave_requests l
     cross join lateral (select kpi.commercial_due(l.created_at, kpi.commercial_hours('leave_request_sla_working_hours', l.created_at, 18)) as due offset 0) x
     cross join lateral (select to_jsonb(l) as now, kpi.row_at('leave_requests', l.id, x.due + interval '1 microsecond', to_jsonb(l)) as was offset 0) j
     cross join lateral (select kpi.kept(j.was, j.now, '{approved,declined}', 'decided_at', x.due + interval '1 microsecond') as kept) k
     where l.created_at >= (select kpi.day_start(p_from - 60)) and l.created_at < (select kpi.day_end(p_to))
       and x.due >= (select kpi.day_start(p_from)) and x.due < (select kpi.day_end(p_to)) and j.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.leave_requests x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to), '{not_counted:no_decision_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- HR-04. Not the review of someone who had left before it was due.
create function kpi.hr_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, null, null, array[d.id],
                          case when k.kept is null then '{"not_counted:no_completion_time": 1}'::jsonb end)::kpi.fact)
     from kpi.due_records('performance_reviews', 'due_on', p_from, p_to) d
     cross join lateral (select kpi.kept(d.was, d.now, '{submitted,acknowledged}', 'completed_at', d.over_at) as kept) k
     where not kpi.commercial_left((d.was ->> 'person_id')::uuid, work.local_date(d.over_at) - 1)),
    'pct', exists (select 1 from public.performance_reviews x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to), '{not_counted:no_completion_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- HR-05. A request of the month with no due time is missing input (the panel fills due_at, P4-T06).
create function kpi.hr_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with request as (
    select d.id, d.was, d.now, d.over_at from kpi.due_records('hr_requests', 'due_at', p_from, p_to) d
    union all
    select q.id, to_jsonb(q), to_jsonb(q), null from public.hr_requests q
    where kpi.due_that_counts('hr_requests', q.id, 'due_at', to_jsonb(q)) is null
      and q.created_at >= (select kpi.day_start(p_from)) and q.created_at < (select kpi.day_end(p_to))
  )
  select t.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, w.why is not null, null, null, null, array[q.id],
                          case when w.why is not null then jsonb_build_object(w.why, 1) end)::kpi.fact)
     from request q
     cross join lateral (select kpi.kept(q.was, q.now, '{resolved}', 'resolved_at', q.over_at + interval '1 microsecond') as kept) k
     cross join lateral (select case when q.over_at is null then 'not_counted:no_due_time' when k.kept is null then 'not_counted:no_resolve_time' end as why) w
     where q.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.hr_requests x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to), '{not_counted:no_due_time,not_counted:no_resolve_time}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- HR-06. Each policy in the one month it was assigned (kpi.commercial_decided). The records are the acknowledgement and its
-- person. Not those of someone who had left by the end of the month.
create function kpi.hr_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce((a.rec ->> 'acknowledged_at')::timestamptz < (select kpi.day_end(kpi.commercial_follow(p_from))), false)::int, 1,
                          false, null, null, null, array[a.id, (a.rec ->> 'person_id')::uuid], null)::kpi.fact)
     from kpi.commercial_decided_in('policy_acknowledgements', 'assigned_on', 'month', p_from, p_to) a
     where not kpi.commercial_left((a.rec ->> 'person_id')::uuid, p_to)),
    'pct', exists (select 1 from public.policy_acknowledgements x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- =====================================================================================================
-- Talent
-- =====================================================================================================
create function kpi.commercial_requisitions_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.requisitions x where x.created_at < (select kpi.day_end(p_to)));
$$;
create function kpi.commercial_candidates_tracked(p_to date) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.candidates x where x.created_at < (select kpi.day_end(p_to)));
$$;

-- TAL-01. Open: waiting for approval, approved or open; not on hold, filled or cancelled. The table has no owner, so
-- the owner is who asked for it (requested_by).
create function kpi.tal_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(kpi.commercial_filled(w.was, '{role_title,skills,urgency,requested_by,approved_by}')::int, 1, false, null, null, null, array[q.id], null)::kpi.fact)
     from public.requisitions q cross join lateral (select kpi.row_at('requisitions', q.id, (select kpi.day_end(p_to)), to_jsonb(q)) as was offset 0) w
     where q.created_at < (select kpi.day_end(p_to)) and w.was ->> 'status' in ('draft', 'approved', 'open')),
    'pct', kpi.commercial_requisitions_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to)) r;
$$;

-- TAL-02. A median, so there is no numerator: the denominator is how many requisitions it is the median of. Each
-- requisition in the one month of its first shortlist. A first shortlist with no approval before it is missing input. The
-- breakdown shows those approved and still waiting.
create function kpi.tal_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with q as (
    select x.id, (x.rec ->> 'first_shortlist_on')::date - work.local_date((x.rec ->> 'approved_at')::timestamptz) as days
    from kpi.commercial_decided_in('requisitions', 'first_shortlist_on', 'month', p_from, p_to) x
  ), t as (
    select count(*) filter (where q.days >= 0) as n, count(*) filter (where q.days is null or q.days < 0) as missing,
           round((percentile_cont(0.5) within group (order by q.days) filter (where q.days >= 0))::numeric, 1) as median,
           coalesce(array_agg(q.id order by q.id) filter (where q.days >= 0), '{}') as ids
    from q
  ), waiting as (
    select count(*) as n
    from public.requisitions x cross join lateral (select kpi.row_at('requisitions', x.id, (select kpi.day_end(p_to)), to_jsonb(x)) as was offset 0) w
    where x.created_at < (select kpi.day_end(p_to)) and w.was ->> 'status' in ('approved', 'open') and w.was ->> 'first_shortlist_on' is null
  )
  select s.subject_type, s.subject_id, case when t.n = 0 and c.complete then 0 end::numeric, case when t.n > 0 or c.complete then t.n end::numeric,
         t.median, t.ids, c.complete,
         case when c.tracked then jsonb_build_array(jsonb_build_object('by', 'requisitions', 'key', 'shortlisted', 'num', t.n, 'den', t.n + w.n),
                                                    jsonb_build_object('by', 'requisitions', 'key', 'waiting', 'num', w.n, 'den', t.n + w.n)) end
           || case when t.missing > 0 then jsonb_build_array(jsonb_build_object('by', 'not_counted', 'key', 'no_approval_day', 'num', t.missing)) else '[]' end
  from t cross join waiting w
  cross join lateral (select kpi.commercial_requisitions_tracked(p_to) or t.n + t.missing > 0 as tracked) k
  cross join lateral (select k.tracked, k.tracked and t.missing = 0 as complete) c
  cross join unnest(kpi.commercial_rows('talent', p_from, p_to)) s;
$$;

-- TAL-03. When a candidate first got to a stage, from the audit log: submitted (or straight past it), and accepted for
-- an interview (interview or later). The stage they were in before the first change on record: since stage_at, else since
-- they were added.
create function kpi.tal_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with step as (
    select c.id, a.at, a.after ->> 'stage' as stage
    from public.candidates c join public.audit_log a on a.table_name = 'candidates' and a.record_id = c.id and a.action = 'update'
    where a.before ->> 'stage' is distinct from a.after ->> 'stage'
    union all
    select c.id, coalesce(case when f.stage is null then c.stage_at else f.stage_at end, c.created_at), coalesce(f.stage, c.stage::text)
    from public.candidates c
    left join lateral (select a.before ->> 'stage' as stage, (a.before ->> 'stage_at')::timestamptz as stage_at from public.audit_log a
                       where a.table_name = 'candidates' and a.record_id = c.id and a.action = 'update' and a.before ->> 'stage' is distinct from a.after ->> 'stage'
                       order by a.at, a.id limit 1) f on true
  ), reached as (
    select s.id, min(s.at) as submitted_at, min(s.at) filter (where s.stage <> 'submitted') as accepted_at
    from step s where s.stage in ('submitted', 'interview', 'offer', 'accepted', 'joined') group by s.id
  )
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce(x.accepted_at < (select kpi.day_end(kpi.commercial_follow(p_from))), false)::int, 1, false, null, null, null, array[x.id], null)::kpi.fact)
     from reached x where x.submitted_at >= (select kpi.day_start(p_from)) and x.submitted_at < (select kpi.day_end(p_to))),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to)) r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- TAL-04. Interviews asked for by an agreed day (interviews.wanted_by) that came in the week. In time: booked, by the end of
-- that day not cancelled, and planned to begin by then. One that was called off waits again for the same day (P4-T07), so
-- a candidate and a day count once. Left out: a request dropped by then, a candidate who was out by then, and an interview
-- booked without anyone asking for a day. A request without a day is missing input. The records: candidate and meeting.
create function kpi.tal_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with asked as (
    select (d.was ->> 'candidate_id')::uuid as candidate_id, d.over_at, d.was from kpi.due_records('interviews', 'wanted_by', p_from, p_to) d
    where d.was ->> 'cancelled_at' is null
  ), day as (
    select a.candidate_id, a.over_at, array_agg(m.id) filter (where m.kept) as kept
    from asked a
    left join lateral (
      select m.id, w.was ->> 'status' <> 'cancelled' and (w.was ->> 'starts_at')::timestamptz < a.over_at as kept
      from public.meetings m cross join lateral (select kpi.row_at('meetings', m.id, a.over_at, to_jsonb(m)) as was offset 0) w
      where m.id = (a.was ->> 'meeting_id')::uuid) m on true
    group by a.candidate_id, a.over_at
  ), judged as (
    select d.* from day d join public.candidates c on c.id = d.candidate_id
    where kpi.was('candidates', c.id, 'stage', d.over_at, c.stage::text) not in ('rejected', 'withdrawn')
  )
  select t.* from kpi.rollup(
    (select array_agg(row((j.kept is not null)::int, 1, false, null, null, null, array[j.candidate_id] || coalesce(j.kept, '{}'), null)::kpi.fact) from judged j)
    || (select array_agg(row(null, 1, true, null, null, null, array[i.candidate_id], '{"not_counted:no_agreed_date": 1}')::kpi.fact)
        from public.interviews i cross join lateral (select kpi.row_at('interviews', i.id, (select kpi.day_end(p_to)), to_jsonb(i)) as was offset 0) w
        where i.created_at >= (select kpi.day_start(p_from)) and i.created_at < (select kpi.day_end(p_to))
          and w.was ->> 'wanted_by' is null and w.was ->> 'cancelled_at' is null
          and kpi.row_at('interviews', i.id, i.created_at, to_jsonb(i)) ->> 'meeting_id' is null),
    'pct', exists (select 1 from public.interviews x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('talent', p_from, p_to), '{not_counted:no_agreed_date}') r
  cross join lateral kpi.commercial_tidy(r) t;
$$;

-- TAL-05. Each offer in the one month it was issued (kpi.commercial_decided), and its answer when that month closed.
create function kpi.tal_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row((c.rec ->> 'offer_accepted' is not distinct from 'true')::int, 1, false, null, null, null, array[c.id], null)::kpi.fact)
     from kpi.commercial_decided_in('candidates', 'offer_issued_on', 'month', p_from, p_to) c)
    || (select array_agg(row(null, 1, true, null, null, null, array[c.id], '{"not_counted:no_offer_day": 1}')::kpi.fact)
        from public.candidates c
        cross join lateral (select kpi.row_at('candidates', c.id, (select kpi.day_end(kpi.commercial_follow(p_from))), to_jsonb(c)) as was offset 0) e
        where e.was ->> 'offer_issued_on' is null and e.was ->> 'stage' in ('offer', 'accepted', 'joined')
          and work.local_date(coalesce(e.was ->> 'stage_at', e.was ->> 'created_at')::timestamptz) between p_from and p_to),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to), '{not_counted:no_offer_day}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

-- TAL-06. An accepted offer counts in the month its joining day came. Someone who joined by the end of the next month
-- joined. An accepted offer with no joining day is missing input.
create function kpi.tal_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select t.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.row_at('candidates', d.id, (select kpi.day_end(kpi.commercial_follow(p_from))), d.now) ->> 'joined' = 'true', false)::int, 1,
                          false, null, null, null, array[d.id], null)::kpi.fact)
     from kpi.due_records('candidates', 'joining_on', p_from, p_to) d
     where coalesce(d.was ->> 'offer_accepted', d.now ->> 'offer_accepted') = 'true')
    || (select array_agg(row(null, 1, true, null, null, null, array[c.id], '{"not_counted:no_joining_day": 1}')::kpi.fact)
        from public.candidates c
        cross join lateral (select kpi.row_at('candidates', c.id, (select kpi.day_end(kpi.commercial_follow(p_from))), to_jsonb(c)) as was offset 0) e
        where e.was ->> 'offer_accepted' = 'true' and e.was ->> 'joining_on' is null
          and c.id not in (select d.id from kpi.due_records('candidates', 'joining_on', p_from, p_to) d)
          and work.local_date(coalesce(e.was ->> 'stage_at', e.was ->> 'created_at')::timestamptz) between p_from and p_to),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to), '{not_counted:no_joining_day}') r
  cross join lateral kpi.commercial_tidy(r, kpi.commercial_follow(p_from)) t;
$$;

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
