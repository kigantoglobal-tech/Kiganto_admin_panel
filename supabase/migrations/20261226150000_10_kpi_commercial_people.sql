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
--   * Something entered late counts for the day it happened, as it was entered (kpi.commercial_settled).
--   * An owner, Account Manager or brand is the one of that moment, never today's.
-- So no KPI here is a snapshot: a past period can be worked out again at any time.
--
-- "offset 0" in a lateral keeps Postgres from working the row out again for every use of it.
--
-- Left out everywhere: deals marked as duplicates (except in SOP-03) and, TODO(Q-14), internal brands.
-- A breakdown holds fixed keys and numbers only. "not_counted" says why records are missing input.

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create function kpi.registry_commercial_people()
  returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('SAL-01', false, '{opportunity}'::text[], 'Deals that became qualified in the week and still were at its end.'),
    ('SAL-02', false, '{opportunity}', 'New leads contacted within the working hours of the setting, out of leads whose time was up.'),
    ('SAL-03', false, '{opportunity}', 'Deals with a C2 held by the end of the next month, out of deals whose first C1 was held in the month.'),
    ('SAL-04', false, '{opportunity}', 'Deals with a proposal sent by the end of the next month, out of deals whose first C2 was held in the month.'),
    ('SAL-05', false, '{opportunity}', 'Deals that reached payment by the end of the next month, out of deals whose first proposal was sent in the month.'),
    ('SAL-06', false, '{contract}', 'Value of client contracts signed in the month, in paise: monthly fee x months + one-time fee, before GST.'),
    ('SAL-07', false, '{opportunity}', 'Open deals with an owner, a next action, an expected value and a follow-up date, out of open deals at the end of the week.'),
    ('SAL-08', false, '{opportunity}', 'Deals that changed stage in the week, out of deals that were open in it, by their owner.'),
    ('SOP-01', false, '{opportunity}', 'Leads with an owner within the working hours of the setting, out of leads whose time was up. Breakdown: in time, late, and given to someone else before the first contact (not counted: the reason is not recorded).'),
    ('SOP-02', false, '{opportunity}', 'Open deals with an email or phone, a source, an owner, a stage and a next action, out of open deals at the end of the week.'),
    ('SOP-03', false, '{opportunity}', 'Leads marked as a duplicate by the end of the next month, out of leads added in the month.'),
    ('SOP-04', false, '{opportunity}', 'Follow-ups with an owner and a date, out of follow-ups of open deals that came due in the week, and open deals past the first stage without a date.'),
    ('SOP-05', false, '{department_summary,department}', 'Weekly summaries of Sales Operations in time, out of weeks.'),
    ('AM-01',  false, '{call}', 'Calls whose form was complete on the day of the call, out of calls Account Managers held.'),
    ('AM-02',  false, '{call}', 'C1 calls with a complete form at the end of the week, out of C1 calls Account Managers held.'),
    ('AM-03',  false, '{opportunity}', 'Deals with a C2 planned or held by the end of the next month, out of deals whose first C1 was held in the month.'),
    ('AM-04',  false, '{opportunity}', 'Deals whose proposal brief was sent within 2 working days of the first C2, out of briefs due.'),
    ('AM-05',  false, '{proposal}', 'Sent proposals with a logged follow-up and a next date still to come, out of sent proposals whose first follow-up was due.'),
    ('AM-06',  false, '{onboarding_item}', 'Onboarding items done, or not applicable with a reason, out of items open in the quarter, at its end.'),
    ('AM-07',  false, '{client_issue}', 'First answers in time, out of answers due; a reopened issue counts again.'),
    ('AM-08',  false, '{brand}', 'Client brands with an account review held by the date it was due, out of reviews due.'),
    ('AM-09',  false, '{invoice,contract}', 'Monthly invoices sent by the 5th, out of contracts to invoice.'),
    ('AM-10',  false, '{opportunity,sow}', 'Deals with a SOW signed within 3 days of payment, out of those due.'),
    ('HR-01',  false, '{person}', 'People with a manager (the Founder needs none), a department, a designation and a joining date, out of people who work here at the end of the month.'),
    ('HR-02',  false, '{person}', 'Joiner checklist items done by their due day, out of items due.'),
    ('HR-03',  false, '{leave_request}', 'Leave requests decided within settings.leave_request_sla_working_hours, out of requests due.'),
    ('HR-04',  false, '{performance_review}', 'Performance reviews submitted by their due day, out of reviews due.'),
    ('HR-05',  false, '{hr_request}', 'HR requests resolved by their due time, out of requests due.'),
    ('HR-06',  false, '{person}', 'Policies acknowledged by the end of the next month, out of policies assigned in the month.'),
    ('TAL-01', false, '{requisition}', 'Requisitions with a role, skills, an urgency, a requester and an approval, out of open ones at the end of the week.'),
    ('TAL-02', false, '{requisition}', 'Median days from approval to the first shortlist, of requisitions shortlisted in the quarter. Breakdown: shortlisted, and approved but still waiting.'),
    ('TAL-03', false, '{candidate}', 'Candidates accepted for an interview by the end of the next month, out of candidates submitted in the month.'),
    ('TAL-04', false, '{meeting}', 'Not measured yet: nothing holds the agreed date of an interview.'),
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

-- A number above 0 in settings as it was at p_at, so a new response time does not judge old leads; else null.
create function kpi.commercial_setting(p_key text, p_at timestamptz) returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(x.v) = 'number' and (x.v #>> '{}')::numeric > 0 then (x.v #>> '{}')::numeric end
  from (select coalesce((select a.before from public.audit_log a
                         where a.table_name = 'settings' and a.action = 'update' and a.at >= p_at and a.before ->> 'key' = p_key
                         order by a.at, a.id limit 1) -> 'value',
                        (select s.value from public.settings s where s.key = p_key)) as v) x;
$$;

-- The same as kpi.row_at for a whole table: the rows changed at or after p_at, each as it stood at p_at. A row that is not
-- here has not changed since. One read of the log instead of one per record: a year of deals and calls needs that.
create function kpi.commercial_history(p_table text, p_at timestamptz) returns table (id uuid, before jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select distinct on (a.record_id) a.record_id, a.before from public.audit_log a
  where a.table_name = p_table and a.action = 'update' and a.at >= p_at and a.record_id is not null
  order by a.record_id, a.at, a.id;
$$;

-- A record as it counts for a period that ended at p_end: as it stood then; one entered later (p_column was still empty),
-- as it stood at the end of the day it was entered. If the column was empty there too, as it is today.
create function kpi.commercial_settled(p_table text, p_id uuid, p_column text, p_end timestamptz, p_now jsonb) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select case when x.r ->> p_column is null then p_now else x.r end
  from (select kpi.row_at(p_table, p_id, greatest(p_end, kpi.day_end(work.local_date(coalesce(
           (select min(a.at) from public.audit_log a
            where a.table_name = p_table and a.record_id = p_id and a.action = 'update'
              and a.before ->> p_column is null and a.after ->> p_column is not null),
           (p_now ->> 'created_at')::timestamptz)))), p_now) as r) x;
$$;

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

-- The Account Manager of a deal at a moment; if it had none yet, the first one it got.
create function kpi.commercial_manager(p_deal uuid, p_at timestamptz) returns uuid
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(kpi.commercial_deal(p_deal, p_at) ->> 'account_manager_id',
                  (select a.after ->> 'account_manager_id' from public.audit_log a
                   where a.table_name = 'opportunities' and a.record_id = p_deal and a.action = 'update' and a.at >= p_at
                     and a.after ->> 'account_manager_id' is not null
                   order by a.at, a.id limit 1))::uuid;
$$;

-- Calls held in the days given (p_from null: since the beginning), of these deals only when they are given. at: when it
-- was held; for a completed call that does not say so (held_at empty: missing input), when it was planned.
create function kpi.commercial_held(p_kinds public.call_kind[], p_from date, p_to date, p_deals uuid[] default null)
  returns table (id uuid, opportunity_id uuid, brand_id uuid, owner_id uuid, held_at timestamptz, at timestamptz, call jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select c.id, (r.call ->> 'opportunity_id')::uuid, (r.call ->> 'brand_id')::uuid, (r.call ->> 'owner_id')::uuid, t.held_at, t.at, r.call
  from public.calls c left join kpi.commercial_history('calls', kpi.day_end(p_to)) h on h.id = c.id
  cross join lateral (select to_jsonb(c) as now offset 0) n
  -- kpi.commercial_settled, asked only for a call that was entered or changed later.
  cross join lateral (select case when h.id is null and c.created_at < (select kpi.day_end(p_to)) then n.now
                                  when c.created_at < (select kpi.day_end(p_to)) and h.before ->> 'held_at' is not null then h.before
                                  else kpi.commercial_settled('calls', c.id, 'held_at', (select kpi.day_end(p_to)), n.now) end as was offset 0) w
  cross join lateral (select case when w.was ->> 'status' = 'completed' then w.was else n.now end as call offset 0) r
  cross join lateral (select (r.call ->> 'held_at')::timestamptz as held_at,
                             coalesce(r.call ->> 'held_at', r.call ->> 'scheduled_at')::timestamptz as at) t
  where c.kind = any (p_kinds) and (p_deals is null or c.opportunity_id = any (p_deals))
    -- A call nobody touched since is as it is now: leave the older ones unread.
    and (p_from is null or h.id is not null or c.created_at >= (select kpi.day_end(p_to))
         or coalesce(c.held_at, c.scheduled_at) >= (select kpi.day_start(p_from)))
    and r.call ->> 'status' = 'completed' and t.at < (select kpi.day_end(p_to)) and (p_from is null or t.at >= (select kpi.day_start(p_from)));
$$;
-- The first call of a kind of each of these deals, held by the end of a day; one with a time before one without.
create function kpi.commercial_first_held(p_kind public.call_kind, p_to date, p_deals uuid[])
  returns table (opportunity_id uuid, at timestamptz, timed boolean)
  language sql stable set search_path = public, pg_temp as $$
  select distinct on (h.opportunity_id) h.opportunity_id, h.at, h.held_at is not null
  from kpi.commercial_held(array[p_kind], null, p_to, p_deals) h
  order by h.opportunity_id, h.held_at is null, h.at;
$$;
-- The deals whose first call of a kind was in the days counted.
create function kpi.commercial_cohort(p_kind public.call_kind, p_from date, p_to date)
  returns table (opportunity_id uuid, at timestamptz, timed boolean)
  language sql stable set search_path = public, pg_temp as $$
  select f.opportunity_id, f.at, f.timed
  from kpi.commercial_first_held(p_kind, p_to, array(select distinct h.opportunity_id from kpi.commercial_held(array[p_kind], p_from, p_to) h
                                                     where h.opportunity_id is not null)) f
  where f.at >= (select kpi.day_start(p_from));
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
-- was: the lead when its time was up. A lead marked as a duplicate by then is left out.
create function kpi.commercial_leads_due(p_key text, p_default numeric, p_from date, p_to date)
  returns table (id uuid, due timestamptz, was jsonb, now jsonb)
  language sql stable set search_path = public, pg_temp as $$
  select o.id, x.due, w.was, to_jsonb(o)
  from public.opportunities o
  cross join lateral (select work.add_working_hours(o.created_at, coalesce(kpi.commercial_setting(p_key, o.created_at), p_default)) as due) x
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

-- SAL-02. A deal past the first stage was contacted; if nothing says when, that is missing input.
create function kpi.sal_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1,
                          not k.kept and l.now ->> 'first_contacted_at' is null and l.was ->> 'stage' not in ('lead', 'lost', 'nurture'),
                          null, null, null, array[l.id], null)::kpi.fact)
     from kpi.commercial_leads_due('lead_first_response_sla_working_hours', 4, p_from, p_to) l
     cross join lateral (select coalesce((l.was ->> 'first_contacted_at')::timestamptz <= l.due, false)
                             or coalesce((l.now ->> 'first_contacted_at')::timestamptz <= l.due, false) as kept) k),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

create function kpi.sal_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with c as materialized (select c.* from kpi.commercial_cohort('c1', p_from, p_to) c where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to)))))
  select r.* from kpi.rollup(
    (select array_agg(row((n.opportunity_id is not null)::int, 1, not c.timed or coalesce(not n.timed, false), null, null, null,
                          array[c.opportunity_id], null)::kpi.fact)
     from c left join kpi.commercial_first_held('c2', kpi.commercial_follow(p_from), array(select x.opportunity_id from c x)) n on n.opportunity_id = c.opportunity_id),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

-- SAL-04. Deals, not versions: a proposal sent three times is one deal that got a proposal.
create function kpi.sal_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, not c.timed or (s.sent_at is null and coalesce(s.untimed, false)), null, null, null,
                          array[c.opportunity_id], null)::kpi.fact)
     from kpi.commercial_cohort('c2', p_from, p_to) c
     left join kpi.commercial_first_sent() s on s.opportunity_id = c.opportunity_id
     cross join lateral (select coalesce(s.sent_at < (select kpi.day_end(kpi.commercial_follow(p_from))), false) as kept) k
     where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

create function kpi.sal_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((kpi.commercial_deal(s.opportunity_id, (select kpi.day_end(kpi.commercial_follow(p_from)))) ->> 'won_at' is not null)::int, 1,
                          s.sent_at is null, null, null, null, array[s.opportunity_id], null)::kpi.fact)
     from kpi.commercial_first_sent() s
     where (s.sent_at is not null or s.untimed)
       and coalesce(s.sent_at, s.created_at) >= (select kpi.day_start(p_from)) and coalesce(s.sent_at, s.created_at) < (select kpi.day_end(p_to))
       and kpi.commercial_is_client(kpi.commercial_deal(s.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', exists (select 1 from public.proposals x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('sales_head', p_from, p_to)) r;
$$;

-- SAL-06. In paise, before GST. The months: term_months, else the whole months from start_on to end_on (either way of
-- writing the end, docs/02 F4). No fee, a retainer without a monthly fee, or a monthly fee without a length: missing.
-- TODO(Q-14): client brands only.
create function kpi.sal_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(v.value, null, v.value is null, null, null, null, array[k.id], null)::kpi.fact)
     from public.contracts k
     cross join lateral jsonb_populate_record(null::public.contracts,
       kpi.commercial_settled('contracts', k.id, 'signed_on', (select kpi.day_end(p_to)), to_jsonb(k))) c
     join public.brands b on b.id = c.brand_id
     cross join lateral (select coalesce(c.term_months, (
         select (extract(year from e.a) * 12 + extract(month from e.a))::int
         from (values (1, age(c.end_on + 1, c.start_on)), (2, age(c.end_on, c.start_on))) e(n, a)
         where extract(day from e.a) = 0 and e.a > interval '0' order by e.n limit 1)) as months) t
     cross join lateral (select case
         when c.monthly_fee is null and (c.one_time_fee is null or c.pricing_model in ('retainer', 'hybrid')) then null
         when c.monthly_fee > 0 and t.months is null then null
         else coalesce(c.monthly_fee::numeric * t.months, 0) + coalesce(c.one_time_fee, 0) end as value) v
     where b.kind = 'client' and c.signed_on between p_from and p_to and c.status <> 'cancelled'),
    'sum', exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('sales_head', p_from, p_to)) r;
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

-- =====================================================================================================
-- Sales Operations
-- =====================================================================================================
-- SOP-01. A lead that was given to someone else before the first contact, by the end of the next week, may have had the
-- wrong owner first. Nothing records why an owner changes, so it cannot be judged: missing input, shown in the breakdown.
create function kpi.sop_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(case when x.how = 'in_time' then 1 else 0 end, 1, x.how in ('reassigned', 'not_known'), null, null, null, array[l.id],
                          jsonb_build_object('assigned:' || x.how, 1))::kpi.fact)
     from kpi.commercial_leads_due('lead_routing_sla_working_hours', 2, p_from, p_to) l
     cross join lateral (select case
         when l.was ->> 'owner_id' is null then 'late'
         when l.was ->> 'owner_assigned_at' is null then 'not_known'
         when (l.was ->> 'owner_assigned_at')::timestamptz > l.due then 'late'
         when exists (select 1 from public.audit_log a
                      where a.table_name = 'opportunities' and a.record_id = l.id and a.action = 'update'
                        and a.before ->> 'owner_id' is not null and a.before ->> 'owner_id' is distinct from a.after ->> 'owner_id'
                        and a.at < least((select kpi.day_start(p_from + 14)),
                                         (kpi.commercial_deal(l.id, (select kpi.day_start(p_from + 14))) ->> 'first_contacted_at')::timestamptz)) then 'reassigned'
         else 'in_time' end as how) x),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to),
    '{assigned:in_time,assigned:late,assigned:reassigned,assigned:not_known}') r;
$$;

create function kpi.sop_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(kpi.commercial_complete_facts(p_to, '{source,owner_id,stage,next_action}', true),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to)) r;
$$;

create function kpi.sop_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((kpi.commercial_deal(o.id, (select kpi.day_end(kpi.commercial_follow(p_from)))) ->> 'duplicate_of' is not null)::int, 1,
                          false, null, null, null, array[o.id], null)::kpi.fact)
     from public.opportunities o
     where o.created_at >= (select kpi.day_start(p_from)) and o.created_at < (select kpi.day_end(p_to))),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to)) r;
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
  select r.* from kpi.rollup(
    (select array_agg(row(s.on_time::int, 1, s.on_time is null or s.missing, null, null, null, array[coalesce(s.source_id, d.id)],
                          case when s.on_time is null then '{"not_counted:no_team_lead": 1}'::jsonb end)::kpi.fact)
     from generate_series(p_from, p_to, interval '1 day') w(day) join public.departments d on d.code = 'sales_ops'
     left join lateral (select x.on_time, x.missing, x.source_id from kpi.summaries_due(w.day::date, p_to) x
                        where x.department_id = d.id order by x.source_id limit 1) s on true
     where extract(isodow from w.day) = 1 and work.weekly_summary_due(w.day::date) < (select kpi.day_end(p_to))),
    'pct', kpi.summaries_tracked(p_to), kpi.commercial_rows('sales_ops', p_from, p_to), '{not_counted:no_team_lead}') r;
$$;

-- =====================================================================================================
-- Account Managers
-- =====================================================================================================
-- The Account Manager who held a call: its owner; if it has none, the Account Manager of its deal or brand then. Null when
-- that person was not an Account Manager at the time (a sales executive's call is not measured here).
create function kpi.commercial_caller(p_owner uuid, p_deal uuid, p_brand uuid, p_at timestamptz) returns uuid
  language sql stable set search_path = public, pg_temp as $$
  select p.id from public.people p
  where p.id = coalesce(p_owner, kpi.commercial_manager(p_deal, p_at),
                        (select kpi.was('brands', b.id, 'account_manager_id', p_at, b.account_manager_id::text)::uuid from public.brands b where b.id = p_brand))
    and kpi.was('people', p.id, 'role', p_at, p.role::text) = 'account_manager';
$$;

-- AM-01. notes_submitted_at is stamped the first time the form is complete and does not change.
create function kpi.am_01(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce((h.call ->> 'notes_submitted_at')::timestamptz < kpi.day_end(work.local_date(h.held_at)), false)::int, 1,
                          h.held_at is null, null, null, array[m.id], array[h.id], null)::kpi.fact)
     from kpi.commercial_held(enum_range(null::public.call_kind), p_from, p_to) h
     cross join lateral (select kpi.commercial_caller(h.owner_id, h.opportunity_id, h.brand_id, h.at) as id offset 0) m
     where m.id is not null),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

create function kpi.am_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((h.call ->> 'notes_complete')::boolean::int, 1, h.held_at is null or h.call ->> 'notes_complete' is null, null, null,
                          array[m.id], array[h.id], null)::kpi.fact)
     from kpi.commercial_held('{c1}', p_from, p_to) h
     cross join lateral (select kpi.commercial_caller(h.owner_id, h.opportunity_id, h.brand_id, h.at) as id offset 0) m
     where m.id is not null),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

-- AM-03. Whose deal it was when the C1 was held (kpi.commercial_manager), whoever held the call.
create function kpi.am_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(exists (select 1 from public.calls x
                                  where x.opportunity_id = c.opportunity_id and x.kind = 'c2' and x.created_at < f.over_at
                                    and kpi.was('calls', x.id, 'status', f.over_at, x.status::text) in ('scheduled', 'completed'))::int,
                          1, not c.timed, null, null, array_remove(array[kpi.commercial_manager(c.opportunity_id, c.at)], null),
                          array[c.opportunity_id], null)::kpi.fact)
     from kpi.commercial_cohort('c1', p_from, p_to) c
     cross join (select kpi.day_end(kpi.commercial_follow(p_from)) as over_at) f
     where kpi.commercial_is_client(kpi.commercial_deal(c.opportunity_id, (select kpi.day_end(p_to))))),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

-- AM-04. Due at the end of the second working day (company calendar) after the day of the deal's first C2, unless the
-- deal was lost or parked by then. Nothing in the panel writes proposals.brief_sent_at yet: until the first one is
-- recorded, a brief that is not there is missing input and not a miss.
create function kpi.am_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, not c.timed or not (k.kept or u.used), null, null,
                          array_remove(array[kpi.commercial_manager(c.opportunity_id, c.at)], null), array[c.opportunity_id],
                          case when not (k.kept or u.used) then '{"not_counted:no_brief_recorded": 1}'::jsonb end)::kpi.fact)
     from kpi.commercial_cohort('c2', p_from - 30, p_to) c
     cross join (select exists (select 1 from public.proposals x where x.brief_sent_at < kpi.day_end(p_to))
                     or exists (select 1 from public.audit_log a where a.table_name = 'proposals' and a.action = 'update'
                                  and (a.before ->> 'brief_sent_at')::timestamptz < kpi.day_end(p_to)) as used) u
     cross join lateral (select work.add_working_days(work.local_date(c.at), 2) as day) d
     cross join lateral (select kpi.day_end(d.day) as over_at) o
     cross join lateral (select kpi.commercial_deal(c.opportunity_id, o.over_at) as was offset 0) x
     cross join lateral (select exists (
         select 1 from public.proposals p
         where p.opportunity_id = c.opportunity_id
           and (p.brief_sent_at < o.over_at
                or kpi.was('proposals', p.id, 'brief_sent_at', o.over_at, p.brief_sent_at::text)::timestamptz < o.over_at)) as kept) k
     where d.day between p_from and p_to
       and x.was ->> 'stage' not in ('lost', 'nurture') and kpi.commercial_is_client(x.was)),
    'pct', kpi.commercial_calls_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_brief_recorded}') r;
$$;

-- AM-05. Open: the latest version of an open deal, sent and not answered (as the alert proposal_followup_due). The first
-- follow-up is due 3 days after sending; until then there is no outcome to log, and the proposal is left out.
create function kpi.am_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with latest as (
    select distinct on (p.opportunity_id) p.id, p.opportunity_id, to_jsonb(p) as now
    from public.proposals p where p.created_at < (select kpi.day_end(p_to))
    order by p.opportunity_id, p.version desc
  )
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce((w.was ->> 'follow_up_due_on')::date > p_to and w.was ->> 'last_follow_up_at' is not null, false)::int, 1,
                          w.was ->> 'sent_at' is null, null, null, array_remove(array[(d.was ->> 'account_manager_id')::uuid], null), array[l.id], null)::kpi.fact)
     from latest l left join kpi.commercial_history('proposals', (select kpi.day_end(p_to))) h on h.id = l.id
     cross join lateral (select coalesce(h.before, l.now) as was offset 0) w
     join kpi.commercial_deals((select kpi.day_end(p_to))) d on d.id = l.opportunity_id
     where w.was ->> 'status' = 'sent' and kpi.commercial_is_open(d.was)
       and (w.was ->> 'last_follow_up_at' is not null or coalesce(work.local_date((w.was ->> 'sent_at')::timestamptz) + 3 <= p_to, true))),
    'pct', exists (select 1 from public.proposals x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

-- AM-06. Items open at the beginning of the quarter or added in it, as they stood at its end. Not those of a brand that
-- was lost by then. TODO(Q-14): client brands only.
create function kpi.am_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row((e.was ->> 'status' = 'done' or (e.was ->> 'status' = 'not_applicable' and kpi.commercial_filled(e.was, '{na_reason}')))::int, 1,
                          false, null, null, array_remove(array[(w.was ->> 'account_manager_id')::uuid], null), array[i.id], null)::kpi.fact)
     from public.onboarding_items i join public.brands b on b.id = i.brand_id
     cross join lateral (select kpi.row_at('onboarding_items', i.id, (select kpi.day_end(p_to)), to_jsonb(i)) as was offset 0) e
     cross join lateral (select kpi.row_at('brands', b.id, (select kpi.day_end(p_to)), to_jsonb(b)) as was offset 0) w
     where b.kind = 'client' and w.was ->> 'status' <> 'churned' and i.created_at < (select kpi.day_end(p_to))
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
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, d.due_at is null or (not k.kept and d.untimed), null, null,
                          array_remove(array[kpi.was('brands', b.id, 'account_manager_id', t.at, b.account_manager_id::text)::uuid], null),
                          array[d.id], null)::kpi.fact)
     from due d join public.brands b on b.id = d.brand_id
     cross join lateral (select coalesce(d.due_at, d.raised_on) as at) t
     cross join lateral (select kpi.row_at('client_issues', d.id, t.at + interval '1 microsecond', d.now) as was offset 0) w
     cross join lateral (select coalesce(d.responded_at <= d.due_at, false) or coalesce((w.was ->> 'responded_at')::timestamptz <= d.due_at, false) as kept) k
     where b.kind = 'client' and t.at >= (select kpi.day_start(p_from)) and t.at < (select kpi.day_end(p_to))
       and w.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.client_issues x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
$$;

-- AM-08. A review was due on every date of next_review_on that came while it stood, and on one that moved on because the
-- review was held before it. Held for it: after the date was set. Nothing fills next_review_on yet (docs/02 F7: from the
-- last review and review_cadence_months): an active client brand without it is missing input.
-- TODO(Q-14): client brands only.
create function kpi.am_08(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with held as materialized (select h.brand_id, h.held_at, h.at from kpi.commercial_held('{account_review}', null, p_to) h where h.brand_id is not null),
  planned as (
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
  select r.* from kpi.rollup(
    (select array_agg(row(d.reviewed::int, 1, not d.reviewed and d.untimed, null, null,
                          array_remove(array[(d.was ->> 'account_manager_id')::uuid], null), array[d.id], null)::kpi.fact)
     from due d where (d.stood or d.reviewed) and d.was ->> 'status' in ('active', 'notice'))
    || (select array_agg(row(null, null, true, null, null, array_remove(array[(w.was ->> 'account_manager_id')::uuid], null), array[b.id],
                             '{"not_counted:no_review_date": 1}')::kpi.fact)
        from public.brands b cross join lateral (select kpi.row_at('brands', b.id, (select kpi.day_end(p_to)), to_jsonb(b)) as was offset 0) w
        where b.kind = 'client' and b.created_at < (select kpi.day_end(p_to)) and w.was ->> 'status' in ('active', 'notice')
          and w.was ->> 'next_review_on' is null),
    'pct', kpi.brands_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to), '{not_counted:no_review_date}') r;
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
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(s.kept, false)::int, 1, not coalesce(s.kept, false) and coalesce(s.undated, false), null, null,
                          array_remove(array[b.manager::uuid], null), array[coalesce(s.id, b.id)], null)::kpi.fact)
     from bill b left join lateral (
       select x.* from sent x
       where x.brand_id = b.brand_id and (x.contract_id = b.id or (x.contract_id is null and b.contracts = 1))
       order by coalesce(x.kept, false) desc, x.undated desc, x.id limit 1) s on true
     where b.owed),
    'pct', exists (select 1 from public.contracts x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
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
  select r.* from kpi.rollup(
    (select array_agg(row((s.id is not null)::int, 1,
                          s.id is null and exists (select 1 from public.sows u where u.opportunity_id = w.id and u.status = 'signed' and u.signed_on is null),
                          null, null, array_remove(array[kpi.commercial_manager(w.id, w.won_at)], null), array[w.id, s.id], null)::kpi.fact)
     from won w
     cross join lateral (select kpi.commercial_deal(w.id, w.over_at) as was offset 0) d
     left join lateral (
       select x.id from public.sows x
       where x.opportunity_id = w.id
         and (x.signed_on <= w.day or kpi.was('sows', x.id, 'signed_on', w.over_at, x.signed_on::text)::date <= w.day)
       order by x.version limit 1) s on true
     where (d.was ->> 'won_at')::timestamptz = w.won_at and d.was ->> 'stage' not in ('lost', 'nurture') and kpi.commercial_is_client(d.was)),
    'pct', kpi.commercial_deals_tracked(p_to), kpi.commercial_own_rows('account_manager', p_from, p_to)) r;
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
    (select array_agg(row((coalesce((d.was ->> 'done_at')::timestamptz < d.over_at, false) or coalesce((d.now ->> 'done_at')::timestamptz < d.over_at, false))::int, 1,
                          false, null, null, null, array[d.id, (d.was ->> 'person_id')::uuid], null)::kpi.fact)
     from kpi.due_records('employee_onboarding_items', 'due_on', p_from, p_to) d
     where not kpi.commercial_left((d.was ->> 'person_id')::uuid, work.local_date(d.over_at) - 1)),
    'pct', exists (select 1 from public.employee_onboarding_items x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
$$;

-- HR-03. No document says how long a decision on leave may take, and nothing holds it (TODO(Q-09)). Once
-- settings.leave_request_sla_working_hours is a number, this KPI measures by it; until then every request of the month
-- is missing input. A request cancelled before it was due is left out.
create function kpi.hr_03(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, s.hours is null or k.kept is null, null, null, null, array[l.id],
                          case when s.hours is null then '{"not_counted:no_response_time": 1}'::jsonb end)::kpi.fact)
     from public.leave_requests l
     cross join lateral (select kpi.commercial_setting('leave_request_sla_working_hours', l.created_at) as hours) s
     cross join lateral (select coalesce(work.add_working_hours(l.created_at, s.hours), l.created_at) as due) x
     cross join lateral (select to_jsonb(l) as now, kpi.row_at('leave_requests', l.id, x.due + interval '1 microsecond', to_jsonb(l)) as was) j
     cross join lateral (select kpi.kept(j.was, j.now, '{approved,declined}', 'decided_at', x.due + interval '1 microsecond') as kept) k
     where l.created_at >= (select kpi.day_start(p_from - 60)) and l.created_at < (select kpi.day_end(p_to))
       and x.due >= (select kpi.day_start(p_from)) and x.due < (select kpi.day_end(p_to)) and j.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.leave_requests x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to), '{not_counted:no_response_time}') r;
$$;

create function kpi.hr_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, k.kept is null, null, null, null, array[d.id], null)::kpi.fact)
     from kpi.due_records('performance_reviews', 'due_on', p_from, p_to) d
     cross join lateral (select kpi.kept(d.was, d.now, '{submitted,acknowledged}', 'completed_at', d.over_at) as kept) k),
    'pct', exists (select 1 from public.performance_reviews x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
$$;

-- HR-05. A request of the month with no due time is missing input (P4-T06 fills due_at).
create function kpi.hr_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with request as (
    select d.id, d.was, d.now, d.over_at from kpi.due_records('hr_requests', 'due_at', p_from, p_to) d
    union all
    select q.id, to_jsonb(q), to_jsonb(q), null from public.hr_requests q
    where kpi.due_that_counts('hr_requests', q.id, 'due_at', to_jsonb(q)) is null
      and q.created_at >= (select kpi.day_start(p_from)) and q.created_at < (select kpi.day_end(p_to))
  )
  select r.* from kpi.rollup(
    (select array_agg(row(k.kept::int, 1, q.over_at is null or k.kept is null, null, null, null, array[q.id], null)::kpi.fact)
     from request q
     cross join lateral (select kpi.kept(q.was, q.now, '{resolved}', 'resolved_at', q.over_at + interval '1 microsecond') as kept) k
     where q.was ->> 'status' <> 'cancelled'),
    'pct', exists (select 1 from public.hr_requests x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
$$;

-- HR-06. The records are the acknowledgement and its person. Not those of someone who had left by the end of the month.
create function kpi.hr_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.was('policy_acknowledgements', a.id, 'acknowledged_at', f.over_at, a.acknowledged_at::text)::timestamptz < f.over_at, false)::int, 1,
                          false, null, null, null, array[a.id, a.person_id], null)::kpi.fact)
     from public.policy_acknowledgements a
     cross join (select kpi.day_end(kpi.commercial_follow(p_from)) as over_at) f
     where (kpi.commercial_settled('policy_acknowledgements', a.id, 'assigned_on', (select kpi.day_end(p_to)), to_jsonb(a)) ->> 'assigned_on')::date between p_from and p_to
       and not kpi.commercial_left(a.person_id, p_to)),
    'pct', exists (select 1 from public.policy_acknowledgements x where x.created_at < (select kpi.day_end(p_to))),
    kpi.commercial_rows('hr', p_from, p_to)) r;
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

-- TAL-02. A median, so there is no numerator: the denominator is how many requisitions it is the median of. A first
-- shortlist with no approval before it is missing input. The breakdown shows those approved and still waiting.
create function kpi.tal_02(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  with q as (
    select x.id, (w.was ->> 'first_shortlist_on')::date - work.local_date((w.was ->> 'approved_at')::timestamptz) as days
    from public.requisitions x
    cross join lateral (select kpi.commercial_settled('requisitions', x.id, 'first_shortlist_on', (select kpi.day_end(p_to)), to_jsonb(x)) as was offset 0) w
    where (w.was ->> 'first_shortlist_on')::date between p_from and p_to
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
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(x.accepted_at < (select kpi.day_end(kpi.commercial_follow(p_from))), false)::int, 1, false, null, null, null, array[x.id], null)::kpi.fact)
     from reached x where x.submitted_at >= (select kpi.day_start(p_from)) and x.submitted_at < (select kpi.day_end(p_to))),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to)) r;
$$;

-- TAL-04. "The agreed date" of an interview is not in the panel (P4-T07 adds interviews.wanted_by), so no interview can
-- be judged: every row is incomplete and has no number. The breakdown says how many interviews were planned for the week.
create function kpi.tal_04(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select s.subject_type, s.subject_id, null::numeric, null::numeric, null::numeric, '{}'::uuid[], false,
         jsonb_build_array(jsonb_build_object('by', 'not_counted', 'key', 'no_agreed_date', 'num',
           (select count(*) from public.meetings m where m.kind = 'interview' and m.status is distinct from 'cancelled'
              and m.starts_at >= kpi.day_start(p_from) and m.starts_at < kpi.day_end(p_to))))
  from unnest(kpi.commercial_rows('talent', p_from, p_to)) s;
$$;

create function kpi.tal_05(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.was('candidates', c.id, 'offer_accepted', (select kpi.day_end(kpi.commercial_follow(p_from))), c.offer_accepted::text) = 'true', false)::int, 1,
                          w.was ->> 'offer_issued_on' is null, null, null, null, array[c.id], null)::kpi.fact)
     from public.candidates c
     cross join lateral (select kpi.commercial_settled('candidates', c.id, 'offer_issued_on', (select kpi.day_end(p_to)), to_jsonb(c)) as was offset 0) w
     cross join lateral (select kpi.row_at('candidates', c.id, (select kpi.day_end(kpi.commercial_follow(p_from))), to_jsonb(c)) as was offset 0) e
     where case when w.was ->> 'offer_issued_on' is not null then (w.was ->> 'offer_issued_on')::date between p_from and p_to
                else e.was ->> 'stage' in ('offer', 'accepted', 'joined')
                     and work.local_date(coalesce(e.was ->> 'stage_at', e.was ->> 'created_at')::timestamptz) between p_from and p_to end),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to)) r;
$$;

-- TAL-06. An accepted offer counts in the month its joining day came. Someone who joined a few days later joined. An
-- accepted offer with no joining day is missing input.
create function kpi.tal_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(
    (select array_agg(row(coalesce(kpi.row_at('candidates', d.id, (select kpi.day_end(kpi.commercial_follow(p_from))), d.now) ->> 'joined' = 'true', false)::int, 1,
                          false, null, null, null, array[d.id], null)::kpi.fact)
     from kpi.due_records('candidates', 'joining_on', p_from, p_to) d
     where coalesce(d.was ->> 'offer_accepted', d.now ->> 'offer_accepted') = 'true')
    || (select array_agg(row(null, 1, true, null, null, null, array[c.id], null)::kpi.fact)
        from public.candidates c
        cross join lateral (select kpi.row_at('candidates', c.id, (select kpi.day_end(kpi.commercial_follow(p_from))), to_jsonb(c)) as was offset 0) e
        where e.was ->> 'offer_accepted' = 'true' and e.was ->> 'joining_on' is null
          and c.id not in (select d.id from kpi.due_records('candidates', 'joining_on', p_from, p_to) d)
          and work.local_date(coalesce(e.was ->> 'stage_at', e.was ->> 'created_at')::timestamptz) between p_from and p_to),
    'pct', kpi.commercial_candidates_tracked(p_to), kpi.commercial_rows('talent', p_from, p_to)) r;
$$;

revoke all on all functions in schema kpi from public, anon, authenticated, service_role;
