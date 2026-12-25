-- P2-T06 (1 of 2): billing rules on invoices and payments (docs/02 F20, docs/04 §3; BUILD_PLAN P2-T06,
-- P1-T04b QA O-9). The alert rules are the second file, 20261225061000_09_alert_rules_billing.
-- Policies and column grants are unchanged: nobody gains access here.
--
--   A. contracts.renewal_on (spec @sys: "end_on, or start_on + term_months") is worked out on every write.
--   B. invoices, for signed-in callers (guard_invoices, after guard_columns):
--        * internal brands are never invoiced (docs/02 F20, Q-14);
--        * source and sent_by are the system's, for Finance too; sent_by is whoever marks it sent;
--        * marking it sent fills sent_on (today) and due_on (the contract's payment terms) when empty;
--        * paid needs paid_on (also a check constraint, which binds the later finance sync too);
--        * partially_paid and paid follow the payments, which are Finance's: the Account Manager does not
--          set or undo them (P1-T04b D-4 gave the AM status for "sent").
--   C. payments, for signed-in callers (guard_payments): a positive amount, on an invoice that can be paid,
--      and a reference that is not a card or account number (G-07).
--   D. The payments decide the invoice's payment status (payments_settle), CSV imports included.
--
-- TODO(Q-08): default B, invoices and payments are typed or imported (source 'panel'). When Finance
-- Invoice has an API, the sync-finance edge function writes the same two tables with the service role,
-- source 'finance_invoice' and external_id. B and C do not bind it; the constraint and D do.

-- =====================================================================================================
-- A. contracts.renewal_on
-- =====================================================================================================
create or replace function private.derive_renewal_on() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  new.renewal_on := coalesce(new.end_on, (new.start_on + make_interval(months => new.term_months))::date);
  return new;
end $$;
comment on function private.derive_renewal_on() is
  'contracts.renewal_on (spec @sys): end_on, else start_on + term_months; null for a rolling contract.';
revoke all on function private.derive_renewal_on() from public, anon, authenticated;
-- Named to fire after the guard_* triggers (BEFORE triggers fire in name order).
create trigger renewal_on_derive before insert or update on public.contracts
  for each row execute function private.derive_renewal_on();
update public.contracts c
set renewal_on = coalesce(c.end_on, (c.start_on + make_interval(months => c.term_months))::date)
where c.renewal_on is distinct from coalesce(c.end_on, (c.start_on + make_interval(months => c.term_months))::date);

-- =====================================================================================================
-- B. invoices
-- =====================================================================================================
alter table public.invoices add constraint invoices_paid_has_date check (status <> 'paid' or paid_on is not null);

create or replace function private.guard_invoices() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_terms int;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if (tg_op = 'INSERT' or new.brand_id is distinct from old.brand_id)
     and exists (select 1 from public.brands b where b.id = new.brand_id and b.kind = 'internal') then
    raise exception using errcode = '42501', message = 'invoices.brand_id: an internal brand is not invoiced (docs/02 F20)';
  end if;

  if (tg_op = 'INSERT' and (new.source is distinct from 'panel' or new.sent_by is not null))
     or (tg_op = 'UPDATE' and (new.source is distinct from old.source or new.sent_by is distinct from old.sent_by)) then
    raise exception using errcode = '42501', message = 'invoices.source, sent_by: set by the system (spec @sys)';
  end if;

  if public.my_role() = 'account_manager'
     and ((new.status in ('partially_paid', 'paid') and (tg_op = 'INSERT' or new.status is distinct from old.status))
          or (tg_op = 'UPDATE' and old.status in ('partially_paid', 'paid') and new.status is distinct from old.status)) then
    raise exception using errcode = '42501',
      message = 'invoices.status: payments are recorded by Finance, so the Account Manager does not set or undo a payment status';
  end if;

  -- One tax invoice per contract and month (the unique index compares whole dates).
  new.period_month := date_trunc('month', new.period_month)::date;

  if new.status in ('draft', 'not_sent') then
    if new.sent_on is not null and (tg_op = 'INSERT' or new.sent_on is distinct from old.sent_on) then
      raise exception using errcode = '22023', message = 'invoices.sent_on: a sent date goes with marking the invoice sent';
    end if;
    new.sent_on := null;
    new.sent_by := null;
  else
    if new.status = 'sent' then
      new.sent_on := coalesce(new.sent_on, v_today);
    end if;
    if new.sent_on > v_today then
      raise exception using errcode = '22023', message = 'invoices.sent_on: the sent date is not in the future';
    end if;
    if new.sent_on is not null and (tg_op = 'INSERT' or old.sent_on is null) then
      new.sent_by := public.current_person_id();
    end if;
    -- Without a due date nobody would ever hear that it is unpaid.
    if new.status = 'sent' and new.due_on is null then
      select c.payment_terms_days into v_terms from public.contracts c where c.id = new.contract_id;
      new.due_on := coalesce(new.issued_on, new.sent_on) + coalesce(v_terms, 7);
    end if;
  end if;

  if new.status = 'paid' then
    if new.paid_on is null then
      raise exception using errcode = '22023', message = 'invoices.paid_on: a paid invoice needs the date it was paid';
    end if;
    if new.paid_on > v_today then
      raise exception using errcode = '22023', message = 'invoices.paid_on: the paid date is not in the future';
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'paid' and new.paid_on is not distinct from old.paid_on then
    new.paid_on := null;  -- no longer paid
  end if;
  return new;
end $$;
comment on function private.guard_invoices() is
  'P2-T06 (docs/02 F20, P1-T04b QA O-9), signed-in callers: no internal brand; source and sent_by system-set; sent fills sent_on and due_on; paid needs paid_on; payment statuses are Finance''s.';
revoke all on function private.guard_invoices() from public, anon, authenticated;
create trigger guard_invoices before insert or update on public.invoices
  for each row execute function private.guard_invoices();

-- =====================================================================================================
-- C. payments
-- =====================================================================================================
create or replace function private.guard_payments() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.amount <= 0 then
    raise exception using errcode = '22023', message = 'payments.amount: a payment is more than zero';
  end if;
  -- G-07. Digits only, 13 to 19 of them, is a card or account number; a UPI or IMPS reference has 12
  -- and a NEFT or RTGS reference starts with the bank's letters.
  if regexp_replace(coalesce(new.reference, ''), '[[:space:]-]', '', 'g') ~ '^[0-9]{13,19}$' then
    raise exception using errcode = '22023',
      message = 'payments.reference: this looks like a card or account number; enter the UTR or receipt number';
  end if;
  if (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id)
     and exists (select 1 from public.invoices i
                 where i.id = new.invoice_id and (i.status = 'void' or i.kind = 'credit_note')) then
    raise exception using errcode = '22023', message = 'payments.invoice_id: a void invoice or a credit note takes no payment';
  end if;
  return new;
end $$;
comment on function private.guard_payments() is
  'P2-T06, signed-in callers: a positive amount, on an invoice that is not void or a credit note, and no card or account number as the reference (G-07).';
revoke all on function private.guard_payments() from public, anon, authenticated;
create trigger guard_payments before insert or update on public.payments
  for each row execute function private.guard_payments();

-- =====================================================================================================
-- D. The invoice's payment status follows its payments
-- =====================================================================================================
-- Paid once the payments reach the invoice total (paid_on = the last payment's date), partially_paid
-- before that. The total is invoices.total, else amount + gst; when neither GST nor a total is recorded
-- the full amount due is unknown, so it stays partially_paid until Finance adds them or marks it paid
-- (G-10). An invoice left with no payment goes back to sent or not_sent. Definer: it writes status and
-- paid_on for whoever may write the payment.
create or replace function private.settle_invoice(p_invoice uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  i public.invoices;
  v_due bigint;
  v_received numeric;
  v_last date;
  v_status public.invoice_status;
begin
  select * into i from public.invoices x where x.id = p_invoice for update;
  if not found or i.status = 'void' or i.kind = 'credit_note' then
    return;
  end if;
  select sum(p.amount), max(p.received_on) into v_received, v_last from public.payments p where p.invoice_id = i.id;
  v_due := coalesce(i.total, i.amount + i.gst);
  v_status := case
    when v_received is null then (case when i.sent_on is null then 'not_sent' else 'sent' end)::public.invoice_status
    when v_received >= v_due then 'paid'
    else 'partially_paid' end;
  update public.invoices x
  set status = v_status, paid_on = case when v_status = 'paid' then v_last end
  where x.id = i.id
    and (x.status, x.paid_on) is distinct from (v_status, case when v_status = 'paid' then v_last end);
end $$;
comment on function private.settle_invoice(uuid) is
  'Sets an invoice''s status and paid_on from the sum of its payments (P2-T06).';

create or replace function private.payments_settle() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.invoice_id, new.amount, new.received_on) is not distinct from (old.invoice_id, old.amount, old.received_on) then
      return null;
    end if;
    if new.invoice_id is distinct from old.invoice_id then
      perform private.settle_invoice(old.invoice_id);
    end if;
  end if;
  perform private.settle_invoice(new.invoice_id);
  return null;
end $$;

-- Correcting the amounts of an invoice that has payments settles it again (a raised total is not paid).
-- An invoice with none keeps the status it was given.
create or replace function private.invoices_resettle() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.payments p where p.invoice_id = new.id) then
    perform private.settle_invoice(new.id);
  end if;
  return null;
end $$;
revoke all on function private.settle_invoice(uuid), private.payments_settle(), private.invoices_resettle()
  from public, anon, authenticated, service_role;
create trigger invoices_resettle after update of amount, gst, total on public.invoices
  for each row when ((new.amount, new.gst, new.total) is distinct from (old.amount, old.gst, old.total))
  execute function private.invoices_resettle();
create trigger payments_settle after insert or update on public.payments
  for each row execute function private.payments_settle();
