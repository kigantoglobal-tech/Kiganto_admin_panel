-- P2-T06 (2 of 2): the billing alert rules (docs/02 F20, docs/03 §5, spec A(...)), in P1-T13's engine
-- (20261223140000_08_alerts_engine): each rule is alerts.rule_<code>(p_now) returning setof alerts.hit,
-- listed by alerts.registry_billing().
--
--   invoice_not_sent  contract  owner the brand's Account Manager  daily (from the 5th, 10:00 IST)
--   invoice_unpaid    invoice   owner the brand's Account Manager  daily (10:00 IST, the day after due_on)
--   renewal_due       contract  owner the brand's Account Manager  daily (09:00 IST, 30 days before)
--
-- Internal brands are excluded (brands.kind). The record is the contract or the invoice, never the brand:
-- every member of a brand reads the brand's alerts, and billing is only for the fee readers (docs/04 §3).
-- What alert text may say (09_alert_rules_work header): the rule's own words and dates. No client name,
-- invoice number or amount; the alert carries brand_id and the page shows the rest under RLS.
-- When the brand's Account Manager has no access (left, or none named), the Head of Sales owns the alert.

-- =====================================================================================================
-- What is still to be invoiced for a month: one definition for the rule and for /billing
-- =====================================================================================================
-- Has the month's tax invoice of this contract been sent? An invoice filed without its contract counts
-- only when the brand has one contract billed that month; otherwise it could hide another's.
create or replace function private.monthly_invoice_sent(p_contract uuid, p_brand uuid, p_month date) returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.invoices i
    where i.brand_id = p_brand and i.kind = 'tax_invoice' and i.status in ('sent', 'partially_paid', 'paid')
      and i.period_month >= p_month and i.period_month < (p_month + interval '1 month')::date
      and (i.contract_id = p_contract
           or (i.contract_id is null
               and (select count(*) from public.contracts c
                    where c.brand_id = p_brand and c.status not in ('draft', 'cancelled') and c.pricing_model <> 'project'
                      and c.start_on < (p_month + interval '1 month')::date
                      and (c.end_on is null or c.end_on >= p_month)) = 1)));
$$;
revoke all on function private.monthly_invoice_sent(uuid, uuid, date) from public, anon;
grant execute on function private.monthly_invoice_sent(uuid, uuid, date) to authenticated;

-- The active client contracts whose monthly invoice for p_month is not sent, with the unsent invoice when
-- one is filed, and the day it is due to be sent by (alert_rules invoice_not_sent, "day", default 5).
-- Counted: client brands active or on notice; active contracts billed monthly (every pricing model but
-- 'project', which has a one-time fee), started before the month ended and not ended before it. One that
-- starts after the due day has no due_by for its first month: Finance is shown it, but no alert is raised.
-- For a past month, also every contract whose alert is still open (its contract may have ended, or its
-- brand paused, since), so the alert's link shows what the alert is about.
-- Security invoker: RLS decides, so the caller sees only the contracts and invoices docs/04 §3 gives them.
create or replace function public.invoices_to_send(p_month date default null)
  returns table (contract_id uuid, brand_id uuid, month date, due_by date, invoice_id uuid)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with m as (
    select date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date as month
  ), d as (
    select m.month,
           least(m.month + coalesce((select (r.params ->> 'day')::int from public.alert_rules r
                                     where r.code = 'invoice_not_sent'), 5) - 1,
                 (m.month + interval '1 month')::date - 1) as due_by
    from m
  )
  select c.id, c.brand_id, d.month, case when c.start_on <= d.due_by then d.due_by end,
         (select i.id from public.invoices i
          where i.contract_id = c.id and i.kind = 'tax_invoice' and i.status in ('draft', 'not_sent')
            and i.period_month >= d.month and i.period_month < (d.month + interval '1 month')::date
          order by i.created_at desc limit 1)
  from d cross join public.contracts c join public.brands b on b.id = c.brand_id
  where b.kind = 'client'
    and ((b.status in ('active', 'notice') and c.status = 'active' and c.pricing_model <> 'project'
          and c.start_on < (d.month + interval '1 month')::date and (c.end_on is null or c.end_on >= d.month))
         or (d.month < date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date
             and c.status not in ('draft', 'cancelled')
             and exists (select 1 from public.alerts a
                         where a.rule_code = 'invoice_not_sent' and a.record_id = c.id
                           and a.state in ('open', 'acknowledged', 'snoozed')
                           and a.dedupe_key = 'invoice_not_sent:' || c.id || ':' || to_char(d.month, 'YYYY-MM'))))
    and not private.monthly_invoice_sent(c.id, c.brand_id, d.month);
$$;
comment on function public.invoices_to_send(date) is
  'docs/02 F20: active client contracts whose tax invoice for the month (default: this month, IST) is not sent. As the caller (RLS). Used by /billing and by alerts.rule_invoice_not_sent.';
revoke all on function public.invoices_to_send(date) from public, anon;
grant execute on function public.invoices_to_send(date) to authenticated;

-- =====================================================================================================
-- Registry
-- =====================================================================================================
create or replace function alerts.registry_billing()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: escalation "Head of Sales, Business Head", no time given: after 1 and 2 working days.
    ('invoice_not_sent', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1}, {"level": 2, "to": ["business_head"], "after_working_days": 2}]'::jsonb,
     'Cleared: the invoice was sent, or the contract is no longer billed.'),
    -- Spec: "Business Head after 7 days; Founder after 30".
    ('invoice_unpaid', 'daily', '{}'::text[],
     '[{"level": 2, "to": ["business_head"], "after_hours": 168}, {"level": 3, "to": ["founder"], "after_hours": 720}]'::jsonb,
     'Cleared: the invoice was paid or voided, or its due date moved.'),
    -- Spec: escalation "Head of Sales", no time given: after 1 working day.
    ('renewal_due', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["sales_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: an account review was held, or the contract was renewed or ended.');
$$;
comment on function alerts.registry_billing() is
  'The 3 billing rules (P2-T06): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- Who a billing alert is for: the brand's Account Manager while they have access, else the Head of Sales.
create or replace function alerts.billing_owner(p_account_manager uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_account_manager is not null and auth_hooks.person_has_access(p_account_manager)
              then p_account_manager else setup.holder('sales_head') end;
$$;

-- invoice_not_sent: one episode per contract and month. This month's come from invoices_to_send, from
-- 10:00 IST on the due day. An alert raised in an earlier month stays while that month's invoice is still
-- not sent (the month ending does not send it), even when the contract has ended since.
create or replace function alerts.rule_invoice_not_sent(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with due as (
    select s.contract_id, s.month
    from public.invoices_to_send(work.local_date(p_now)) s
    where p_now >= (s.due_by + time '10:00') at time zone work.time_zone()
    union
    select c.id, k.month
    from public.alerts a
    cross join lateral (select to_date(split_part(a.dedupe_key, ':', 3), 'YYYY-MM') as month) k
    join public.contracts c on c.id = a.record_id
    where a.rule_code = 'invoice_not_sent' and a.state in ('open', 'acknowledged', 'snoozed')
      and k.month < date_trunc('month', work.local_date(p_now))::date
      and c.status not in ('draft', 'cancelled')
      and not private.monthly_invoice_sent(c.id, c.brand_id, k.month)
  )
  select ('invoice_not_sent:' || d.contract_id || ':' || to_char(d.month, 'YYYY-MM'))::text, 'contract'::text, d.contract_id,
         alerts.billing_owner(b.account_manager_id), alerts.rule_severity('invoice_not_sent'),
         'Invoice not sent: ' || to_char(d.month, 'FMMonth YYYY'),
         'The monthly invoice of an active contract is not marked sent. Send it, then mark it sent in Billing.',
         '/billing'::text, ('month=' || to_char(d.month, 'YYYY-MM'))::text, b.id, null::uuid
  from due d join public.contracts c on c.id = d.contract_id join public.brands b on b.id = c.brand_id
  where b.kind = 'client';
$$;

-- invoice_unpaid: a sent invoice from 10:00 IST on the day after its due date, until it is paid or void.
-- Credit notes are not owed to us.
create or replace function alerts.rule_invoice_unpaid(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('invoice_unpaid:' || i.id)::text, 'invoice'::text, i.id,
         alerts.billing_owner(b.account_manager_id), alerts.rule_severity('invoice_unpaid'),
         'Invoice unpaid'::text,
         case when i.status = 'partially_paid' then 'Part of it is still unpaid. It was due ' else 'It was due ' end
           || alerts.day_text(i.due_on) || '. Follow up with the client.',
         ('/billing/' || i.id)::text, null::text, b.id, null::uuid
  from public.invoices i join public.brands b on b.id = i.brand_id
  where b.kind = 'client' and i.kind <> 'credit_note' and i.status in ('sent', 'partially_paid')
    and p_now >= (i.due_on + 1 + time '10:00') at time zone work.time_zone();
$$;

-- renewal_due: an active client contract from 09:00 IST `days` (30) days before renewal_on, while no
-- account review was held in the last 60 days. One episode per renewal date, so a renewed contract (a new
-- end date or term) clears it. A renewal date that has passed on a still active contract stays due.
create or replace function alerts.rule_renewal_due(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('renewal_due:' || c.id || ':' || c.renewal_on)::text, 'contract'::text, c.id,
         alerts.billing_owner(b.account_manager_id), alerts.rule_severity('renewal_due'),
         'Renewal due'::text,
         'A contract renews on ' || to_char(c.renewal_on, 'FMDD Mon YYYY')
           || ' and no account review was held in the last 60 days. Book the review.',
         '/billing'::text, 'tab=renewals'::text, b.id, null::uuid
  from public.contracts c join public.brands b on b.id = c.brand_id
  where b.kind = 'client' and b.status <> 'churned' and c.status = 'active'
    and p_now >= (c.renewal_on - alerts.num('renewal_due', 'days', 30)::int + time '09:00') at time zone work.time_zone()
    and not exists (select 1 from public.calls k
                    where k.brand_id = b.id and k.kind = 'account_review'
                      and k.status not in ('cancelled', 'no_show')
                      and k.held_at <= p_now and k.held_at > p_now - interval '60 days');
$$;

revoke all on function alerts.registry_billing(), alerts.billing_owner(uuid),
  alerts.rule_invoice_not_sent(timestamptz), alerts.rule_invoice_unpaid(timestamptz),
  alerts.rule_renewal_due(timestamptz)
  from public, anon, authenticated, service_role;
