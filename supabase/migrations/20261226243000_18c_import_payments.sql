-- P5 loose ends C (4): payments.csv names its invoice by the invoice number, with the client beside it. It asked for the
-- panel's own invoice id, which nobody has. invoices.csv names its contract by number since loose ends A.
--
--   brand_slug fills no column of a payment. It is compared with the client of the invoice, so that a mistyped number
--   that happens to be another client's books nothing. It is required beside invoice_number.
--   The same payment (invoice, amount, date and reference, not cancelled) is refused, within a file and against what is
--   there, whatever the capitals, spaces and dashes of the reference; a second one has its own. When one of the two has no
--   reference nobody can tell, so the check asks: private.payment_notes, which also names what looks wrong and may be right.
--   Amounts above zero, no TDS below zero, no day ahead, no void invoice or credit note, no card or account number:
--   guard_payments and the cells, as before. A reference has at most 60 characters, as in the form.
do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('private.import_nk(regclass)', 'when ''contracts'' then ''number''',
     E'when ''contracts'' then ''number''\n           when ''invoices'' then ''number'''),
    ('private.import_columns(regclass,text[])', '      if col is null then
        problem := ''is not a column of this sheet'';',
     '      if p_table = ''public.payments''::regclass and v_h = ''brand_slug'' then
        kind := ''check''; ref_table := ''public.brands''::regclass; ref_key := ''slug''; ref_col := ''id'';
      elsif p_table = ''public.payments''::regclass and v_h = ''invoice_number'' and not ''brand_slug'' = any (p_headers) then
        problem := ''needs the column brand_slug beside it: the client the invoice belongs to'';
      elsif col is null then
        problem := ''is not a column of this sheet'';'),
    -- A cell that is only compared: kept with the row under its header, never among the columns to fill.
    ('public.import_rows(uuid,text[],jsonb,boolean)', '            if a_kind[i] = ''ref'' then',
     '            if a_kind[i] = ''check'' then
              v_rec := v_rec || jsonb_build_object(a_header[i], private.import_ref(a_rtab[i], a_rkey[i], a_rcol[i], false, v_text));
              continue;
            end if;
            if a_kind[i] = ''ref'' then'),
    ('public.import_rows(uuid,text[],jsonb,boolean)', '        if v_row_errs = ''[]'' and cardinality(v_cols) = 0 then',
     '        if v_row_errs = ''[]'' and cardinality(v_cols) > 0 then
          v_row_errs := private.import_row_problems(v_sheet, v_rowno, a_header, v_rec);
        end if;
        if v_row_errs = ''[]'' and cardinality(v_cols) = 0 then'),
    ('public.import_rows(uuid,text[],jsonb,boolean)', 'v_errors || private.sheet_notes(v_sheet)',
     'v_errors || private.sheet_notes(v_sheet) || private.payment_notes(v_sheet)')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends C: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;

-- "UTR 12-34" and "utr1234": one reference. Null for none.
create function private.payment_reference_key(p_reference text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select nullif(replace(private.contract_number_key(p_reference), '-', ''), '');
$$;
revoke all on function private.payment_reference_key(text) from public, anon;
grant execute on function private.payment_reference_key(text) to authenticated, service_role;

-- Questions about payments that passed the check, beside private.sheet_notes: nothing is refused. Read as the uploader. No
-- amounts, because the Portal Admin reads the imports too.
create function private.payment_notes(p_sheet text) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with loaded as (
    select p.*, i.number, coalesce(i.total, i.amount + i.gst) as due from public.payments p join public.invoices i on i.id = p.invoice_id
    where p_sheet = 'payments' and p.created_at = now() and p.cancelled_at is null
  ), asked as (
    select distinct l.number, 1 as n, format('Invoice %s: a payment of the same amount on %s is there twice, and one of them has no reference. If it is the same payment, leave it out of the file.', l.number, to_char(l.received_on, 'YYYY-MM-DD')) as message
    from loaded l join public.payments q on q.invoice_id = l.invoice_id and q.id <> l.id and q.amount = l.amount
      and q.received_on = l.received_on and q.cancelled_at is null
    where private.payment_reference_key(l.reference) is null or private.payment_reference_key(q.reference) is null
    union
    select l.number, 2, format('Invoice %s: with this file more was received than is due. Compare the amounts.', l.number)
    from loaded l join public.payments q on q.invoice_id = l.invoice_id and q.cancelled_at is null
    group by l.number, l.id, l.due having sum(q.amount + coalesce(q.tds, 0)) > l.due
    union
    select l.number, 3, format('Invoice %s: the TDS is more than 20 percent of the payment of %s. Check it.', l.number, to_char(l.received_on, 'YYYY-MM-DD'))
    from loaded l where l.tds * 5 > l.amount + l.tds
    union
    select l.number, 4, format('Invoice %s: a payment is dated %s, before 2010. Check the year.', l.number, to_char(l.received_on, 'YYYY-MM-DD'))
    from loaded l where l.received_on < '2010-01-01'
  )
  select coalesce(jsonb_agg(jsonb_build_object('row', null, 'column', null, 'message', a.message) order by a.number, a.n, a.message), '[]') from asked a;
$$;
comment on function private.payment_notes(text) is
  'P5 loose ends C: what public.import_rows asks about a payments sheet whose rows all passed: a payment that may be there already, more than is due, a high TDS, a year before 2010. No amounts.';
revoke all on function private.payment_notes(text) from public, anon;
grant execute on function private.payment_notes(text) to authenticated, service_role;

-- What is wrong with a row as a whole, before it is written: read as the uploader. [] when nothing is.
create function private.import_row_problems(p_sheet text, p_row int, p_headers text[], p_rec jsonb) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_column text;
  v_message text;
begin
  if p_sheet = 'payments' then
    if 'brand_slug' = any (p_headers) and p_rec ->> 'brand_slug' is null then
      v_column := 'brand_slug';
      v_message := 'is required: the client the invoice belongs to';
    elsif 'brand_slug' = any (p_headers) and p_rec ->> 'invoice_id' is null then
      v_column := 'invoice_number';
      v_message := 'is required: the number of the invoice that was paid';
    elsif 'brand_slug' = any (p_headers)
          and not exists (select 1 from public.invoices i
                          where i.id = (p_rec ->> 'invoice_id')::uuid and i.brand_id = (p_rec ->> 'brand_slug')::uuid) then
      v_column := 'invoice_number';
      v_message := 'this invoice belongs to another client; check the number and the client';
    elsif length(btrim(p_rec ->> 'reference')) > 60 then
      v_column := 'reference';
      v_message := 'at most 60 characters';
    elsif exists (select 1 from public.payments p
                  where p.invoice_id = (p_rec ->> 'invoice_id')::uuid and p.amount = (p_rec ->> 'amount')::bigint
                    and p.received_on = (p_rec ->> 'received_on')::date
                    and private.payment_reference_key(p.reference) = private.payment_reference_key(p_rec ->> 'reference')
                    and p.cancelled_at is null) then
      v_message := 'this payment is recorded already: same invoice, amount, date and reference. If it is a second one, give it its own reference';
    end if;
  end if;
  return case when v_message is null then '[]'
              else jsonb_build_array(jsonb_build_object('row', p_row, 'column', v_column, 'message', v_message)) end;
end $$;
comment on function private.import_row_problems(text, int, text[], jsonb) is
  'P5 loose ends C: what is wrong with one row of a sheet as a whole, asked by public.import_rows before it writes the row: a payment on another client''s invoice, or one that is recorded already.';
revoke all on function private.import_row_problems(text, int, text[], jsonb) from public, anon;
grant execute on function private.import_row_problems(text, int, text[], jsonb) to authenticated, service_role;
