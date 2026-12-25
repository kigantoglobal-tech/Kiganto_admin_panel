-- P2-T06 (1 of 2): billing rules on invoices and payments (docs/02 F20, docs/04 §3; BUILD_PLAN P2-T06,
-- P1-T04b QA O-9). The alert rules are the second file, 20261225061000_09_alert_rules_billing.
-- Nobody gains access here. invoices_insert is narrowed to the roles that write billing in full.
--
--   A. contracts.renewal_on (spec @sys: "end_on, or start_on + term_months") is worked out on every write.
--   B. invoices, for signed-in callers (guard_invoices, after guard_columns):
--        * internal brands are never invoiced (docs/02 F20, Q-14);
--        * source and sent_by are the system's, for Finance too; sent_by is whoever marks it sent;
--        * marking it sent fills sent_on (today) and due_on (the contract's payment terms) when empty;
--        * paid needs paid_on (also a check constraint, which binds the later finance sync too);
--        * adding, voiding and bringing back an invoice, the payment statuses and credit notes are for the
--          roles that write billing in full (private.writes_billing); the Account Manager marks it sent
--          (docs/04 §3 note 6).
--      Amounts: never negative, and a recorded total is amount + GST (check constraints).
--   C. payments: no future date (every writer); for signed-in callers (guard_payments) a positive amount, on
--      an invoice that can be paid, and no card, account or PAN number in the free text (G-07). A payment is
--      cancelled with a reason, never deleted (G-02), and is then closed.
--   D. The payments that are not cancelled, with the TDS withheld on them, decide the invoice's payment
--      status (payments_settle), CSV imports included.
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
alter table public.invoices
  add constraint invoices_paid_has_date check (status <> 'paid' or paid_on is not null),
  -- least() leaves nulls out: an amount that is not recorded stays missing (G-10).
  add constraint invoices_amounts_not_negative check (least(amount, gst, total) >= 0),
  add constraint invoices_total_adds_up check (total = amount + gst);

-- Who writes billing in full (docs/04 §3): one test for the policy and the guard below. P2-T11 adds the
-- Business Head and the Founder here; payments also have their writer in private.column_guard_rules().
create or replace function private.writes_billing() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('finance'), false);
$$;
comment on function private.writes_billing() is
  'Whether the caller''s role writes invoices and their amounts in full (docs/04 §3 note 6). The Account Manager only marks them sent.';
revoke all on function private.writes_billing() from public, anon;
grant execute on function private.writes_billing() to authenticated;

-- An invoice cannot be added without its amount, and amounts are not the Account Manager's.
alter policy invoices_insert on public.invoices
  with check ((select private.writes_billing()) and (select public.can_edit_invoice_for(brand_id, contract_id)));

-- When an invoice is due if nobody says: the contract's payment terms (7 days when not recorded).
create or replace function private.invoice_due_on(p_contract uuid, p_from date) returns date
  language sql stable security invoker set search_path = public, pg_temp as $$
  select p_from + coalesce((select c.payment_terms_days from public.contracts c where c.id = p_contract), 7);
$$;
revoke all on function private.invoice_due_on(uuid, date) from public, anon;
grant execute on function private.invoice_due_on(uuid, date) to authenticated;

create or replace function private.guard_invoices() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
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

  if tg_op = 'UPDATE' and not private.writes_billing() then
    if (new.status in ('partially_paid', 'paid') or old.status in ('partially_paid', 'paid'))
       and new.status is distinct from old.status then
      raise exception using errcode = '42501',
        message = 'invoices.status: payments are recorded by Finance, so the Account Manager does not set or undo a payment status';
    end if;
    if (new.status = 'void') <> (old.status = 'void') then
      raise exception using errcode = '42501', message = 'invoices.status: Finance voids an invoice or brings it back';
    end if;
    -- Undoing "sent" closes the unpaid alert; sent again, it would start from level 0.
    if old.status = 'sent' and new.status in ('draft', 'not_sent') and old.due_on < v_today then
      raise exception using errcode = '42501', message = 'invoices.status: Finance takes back "sent" once the due date has passed';
    end if;
    if new.kind is distinct from old.kind and 'credit_note' in (new.kind, old.kind) then
      raise exception using errcode = '42501', message = 'invoices.kind: Finance writes credit notes';
    end if;
    if old.status not in ('draft', 'not_sent')
       and (new.kind, new.period_month, new.brand_id, new.contract_id)
           is distinct from (old.kind, old.period_month, old.brand_id, old.contract_id) then
      raise exception using errcode = '42501', message = 'invoices.*: Finance corrects an invoice that was sent';
    end if;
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
    if new.status in ('sent', 'partially_paid') and new.due_on is null then
      new.due_on := private.invoice_due_on(new.contract_id, coalesce(new.issued_on, new.sent_on, v_today));
    end if;
  end if;

  if new.status = 'paid' then
    if new.paid_on is null then
      raise exception using errcode = '22023', message = 'invoices.paid_on: a paid invoice needs the date it was paid';
    end if;
    if new.paid_on > v_today then
      raise exception using errcode = '22023', message = 'invoices.paid_on: the paid date is not in the future';
    end if;
  else
    new.paid_on := null;  -- the paid date goes with paid
  end if;
  return new;
end $$;
comment on function private.guard_invoices() is
  'P2-T06 (docs/02 F20, P1-T04b QA O-9), signed-in callers: no internal brand; source and sent_by system-set; sent fills sent_on and due_on; paid needs paid_on; payment statuses, void, credit notes and taking back "sent" after the due date only for private.writes_billing().';
revoke all on function private.guard_invoices() from public, anon, authenticated;
create trigger guard_invoices before insert or update on public.invoices
  for each row execute function private.guard_invoices();

-- =====================================================================================================
-- C. payments
-- =====================================================================================================
alter table public.payments
  add column tds bigint,
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.people(id),
  add column cancel_reason text;
alter table public.payments
  add constraint payments_tds_not_negative check (tds >= 0),
  add constraint payments_cancelled_has_reason check ((cancelled_at is null) = (cancel_reason is null));
create index on public.payments (cancelled_by);
comment on column public.payments.tds is 'Tax the client withheld (TDS), in paise; counts towards settling the invoice, never as money received [filled by: finance, integ.crm]';
comment on column public.payments.cancelled_at is 'When it was cancelled; a cancelled payment counts nowhere [filled by: sys]';
comment on column public.payments.cancelled_by is 'Who cancelled it [filled by: sys]';
comment on column public.payments.cancel_reason is 'Why; writing it cancels the payment (payments are never deleted) [filled by: finance]';
-- TODO(Q-08): the TDS amount is a default (no rate, section, PAN or TAN: G-07), until the user says how
-- Finance records it.

-- G-07: does this free text hold a card, bank account or PAN number? Card and account numbers have 13 to 19
-- digits, whatever is between them; a shorter one is caught by the word before it. A 12-digit number is a
-- UPI or IMPS reference, and digits joined to letters (UTIB0000012345678) are a NEFT or RTGS one. The web
-- form has the same rule (billing/_lib/schema.ts).
create or replace function private.has_account_number(p_text text) returns boolean
  language sql immutable security invoker set search_path = public, pg_temp as $$
  select coalesce(
    regexp_replace(p_text, '[^0-9A-Za-z]', '', 'g') ~ '^[0-9]{13,19}$'
    or p_text ~ '(^|[^0-9A-Za-z])[0-9]{13,19}($|[^0-9A-Za-z])'
    or p_text ~ '(^|[^0-9])[0-9]{4}[^0-9A-Za-z]+[0-9]{4}[^0-9A-Za-z]+[0-9]{4}[^0-9A-Za-z]+[0-9]{1,7}($|[^0-9])'
    or p_text ~ '(^|[^0-9])[0-9]{4}[^0-9A-Za-z]+[0-9]{6}[^0-9A-Za-z]+[0-9]{5}($|[^0-9])'
    or p_text ~* '(card|account|acct|a/c)[^0-9]{0,12}[0-9]([^0-9A-Za-z]*[0-9]){8}'
    or p_text ~* '(^|[^a-z]|pan)[a-z]{5}[^0-9a-z]{0,3}[0-9]{4}[^0-9a-z]{0,3}[a-z]($|[^a-z])', false);
$$;
revoke all on function private.has_account_number(text) from public, anon;
grant execute on function private.has_account_number(text) to authenticated;

create or replace function private.guard_payments() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  -- Every writer: money that has not arrived is not a payment, and would mark the invoice paid.
  if new.received_on > (now() at time zone 'Asia/Kolkata')::date
     and (tg_op = 'INSERT' or new.received_on is distinct from old.received_on) then
    raise exception using errcode = '22023', message = 'payments.received_on: the date is not in the future';
  end if;
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.cancelled_at is not null then
    raise exception using errcode = '22023', message = 'payments.cancelled_at: a cancelled payment is closed; record a new one';
  end if;
  if new.cancelled_at is not null or new.cancelled_by is not null then
    raise exception using errcode = '42501', message = 'payments.cancelled_at, cancelled_by: set by the system (spec @sys)';
  end if;
  if new.cancel_reason is not null then
    new.cancel_reason := btrim(new.cancel_reason);
    if tg_op = 'INSERT' or new.cancel_reason = '' then
      raise exception using errcode = '22023', message = 'payments.cancel_reason: a recorded payment is cancelled with a reason';
    end if;
    new.cancelled_at := now();
    new.cancelled_by := public.current_person_id();
  end if;
  if new.amount <= 0 then
    raise exception using errcode = '22023', message = 'payments.amount: a payment is more than zero';
  end if;
  if private.has_account_number(new.reference) then
    raise exception using errcode = '22023',
      message = 'payments.reference: this looks like a card, account or PAN number; enter the UTR or receipt number';
  end if;
  if private.has_account_number(new.cancel_reason) then
    raise exception using errcode = '22023',
      message = 'payments.cancel_reason: this looks like a card, account or PAN number; leave it out';
  end if;
  if (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id)
     and exists (select 1 from public.invoices i
                 where i.id = new.invoice_id and (i.status = 'void' or i.kind = 'credit_note')) then
    raise exception using errcode = '22023', message = 'payments.invoice_id: a void invoice or a credit note takes no payment';
  end if;
  return new;
end $$;
comment on function private.guard_payments() is
  'P2-T06: no future date; signed-in callers: a positive amount, on an invoice that is not void or a credit note, no card, account or PAN number (G-07), and cancelled only with a reason, once.';
revoke all on function private.guard_payments() from public, anon, authenticated;
create trigger guard_payments before insert or update on public.payments
  for each row execute function private.guard_payments();

-- =====================================================================================================
-- D. The invoice's payment status follows its payments
-- =====================================================================================================
-- Paid once the payments received plus the TDS withheld reach the invoice total (paid_on = the last payment's
-- date), partially_paid before that; cancelled payments count nowhere. The total is invoices.total, else
-- amount + gst; when neither GST nor a total is recorded the full amount due is unknown, so it stays
-- partially_paid until Finance adds them (G-10). An invoice left with no payment goes back to sent or
-- not_sent. Definer: it writes status, paid_on and an empty due_on for whoever may write the payment.
create or replace function private.settle_invoice(p_invoice uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  i public.invoices;
  v_due bigint;
  v_settled numeric;
  v_last date;
  v_status public.invoice_status;
begin
  select * into i from public.invoices x where x.id = p_invoice
  for no key update;  -- not "for update": a payment being added holds the foreign key's lock on this row
  if not found or i.status = 'void' or i.kind = 'credit_note' then
    return;
  end if;
  select sum(p.amount + coalesce(p.tds, 0)), max(p.received_on) into v_settled, v_last
  from public.payments p where p.invoice_id = i.id and p.cancelled_at is null;
  v_due := coalesce(i.total, i.amount + i.gst);
  v_status := case
    when v_settled is null then (case when i.sent_on is null then 'not_sent' else 'sent' end)::public.invoice_status
    when v_settled >= v_due then 'paid'
    else 'partially_paid' end;
  -- guard_invoices does not run its rules for the owner, so the due date is filled here too.
  i.paid_on := case when v_status = 'paid' then v_last end;
  if v_status in ('sent', 'partially_paid') then
    i.due_on := coalesce(i.due_on, private.invoice_due_on(i.contract_id,
                                     coalesce(i.issued_on, i.sent_on, (now() at time zone 'Asia/Kolkata')::date)));
  end if;
  update public.invoices x
  set status = v_status, paid_on = i.paid_on, due_on = i.due_on
  where x.id = i.id and (x.status, x.paid_on, x.due_on) is distinct from (v_status, i.paid_on, i.due_on);
end $$;
comment on function private.settle_invoice(uuid) is
  'Sets an invoice''s status and paid_on from its payments that are not cancelled, TDS withheld included (P2-T06).';

create or replace function private.payments_settle() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.invoice_id, new.amount, new.tds, new.received_on, new.cancelled_at)
       is not distinct from (old.invoice_id, old.amount, old.tds, old.received_on, old.cancelled_at) then
      return null;
    end if;
    if new.invoice_id is distinct from old.invoice_id then
      perform private.settle_invoice(old.invoice_id);
    end if;
  end if;
  perform private.settle_invoice(new.invoice_id);
  -- settle_invoice now holds the invoice's row, so this also sees a void that another session saved after
  -- guard_payments looked. Every writer; correcting or cancelling a payment already there stays possible.
  if (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id) and new.cancelled_at is null
     and exists (select 1 from public.invoices i where i.id = new.invoice_id and i.status = 'void') then
    raise exception using errcode = '22023', message = 'payments.invoice_id: a void invoice or a credit note takes no payment';
  end if;
  return null;
end $$;

-- An invoice that has payments is settled again when its amounts or its status change: a raised total is not
-- paid, and a typed status, or bringing back a void one, does not override the payments. An invoice with none
-- keeps the status it was given.
create or replace function private.invoices_resettle() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.payments p where p.invoice_id = new.id and p.cancelled_at is null) then
    perform private.settle_invoice(new.id);
  end if;
  return null;
end $$;
revoke all on function private.settle_invoice(uuid), private.payments_settle(), private.invoices_resettle()
  from public, anon, authenticated, service_role;
create trigger invoices_resettle after update on public.invoices
  for each row when ((new.amount, new.gst, new.total, new.status, new.paid_on, new.kind)
                     is distinct from (old.amount, old.gst, old.total, old.status, old.paid_on, old.kind))
  execute function private.invoices_resettle();
create trigger payments_settle after insert or update on public.payments
  for each row execute function private.payments_settle();
