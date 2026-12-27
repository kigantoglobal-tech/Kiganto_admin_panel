-- P5 loose ends C (4): payments.csv names its invoice by the invoice number, with the client beside it. It asked for the
-- panel's own invoice id, which nobody has. invoices.csv names its contract by number since loose ends A.
--
--   brand_slug fills no column of a payment. It is compared with the client of the invoice, so that a mistyped number
--   that happens to be another client's books nothing. It is required beside invoice_number.
--   The same payment (invoice, amount, date and reference, not cancelled) is refused, within a file and against what is
--   there; the form asks for a tick in that case, a file has nobody to ask. A second one needs its own reference.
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
        if v_row_errs = ''[]'' and cardinality(v_cols) = 0 then')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends C: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;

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
                    and p.reference is not distinct from p_rec ->> 'reference' and p.cancelled_at is null) then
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
