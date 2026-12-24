-- P1-T07: hardening after the Phase 1 reviews (BUILD_PLAN P1-T07). Overrides merged functions; never
-- edits a merged migration. Each part names the finding it closes.
--   1. notifications: no table-level INSERT for authenticated (P1-T12 re-check). Rows come only from the
--      definer writers (notify(), the alert engine, the digest job); the insert policy is already
--      `with check (false)`, so this is defence in depth: a later permissive policy cannot open it.
--   2. imports (P1-T18 security L-3, I-6): list cells in one pass with at most 100 items; import_rows
--      without its ineffective 60 s statement_timeout, refusing a body over 4 MiB, and recording a run
--      cancelled by the timeout as failed so it cannot be repeated back to back.
--   3. column guards (P1-T04b QA O-12, decided the way the spec tags say, docs/04 §4): ad_campaigns.priority
--      is the Team Lead's; seo_keywords.current_position may be typed by hand as well as synced.
-- Pinned in supabase/tests/rls/01_grants.test.sql, supabase/tests/imports/imports.test.sql (A2, L3*),
-- supabase/tests/rls/27_column_guards.test.sql and 16_agency.test.sql.

-- =====================================================================================================
-- 1. notifications: INSERT only through the definer writers
-- =====================================================================================================
revoke insert on public.notifications from authenticated;

-- =====================================================================================================
-- 2. imports
-- =====================================================================================================
create or replace function private.import_cell(p_text text, p_type regtype, p_typmod int, p_money boolean)
  returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  t record;
  v jsonb;
  v_labels text[];
  v_scale int;
  c_max_items constant int := 100;
  v_item text;
  v_items text[];
  v_vals jsonb[] := '{}';
begin
  select x.typname::text as typname, x.typtype, x.typcategory, x.typelem into t
  from pg_catalog.pg_type x where x.oid = p_type;
  if p_money then
    if p_text !~ '^[0-9]{1,13}(\.[0-9]{1,2})?$' then
      raise exception using errcode = '22023',
        message = 'must be rupees, e.g. 35000 or 35000.50 (digits, at most two decimals, no commas, signs or symbols)';
    end if;
    return to_jsonb((p_text::numeric * 100)::bigint);
  end if;
  if t.typcategory = 'A' then
    -- P1-T07 (P1-T18 security L-3): one pass, at most c_max_items items, one exception block for the whole
    -- cell (not one per item), and the items collected in an array (appending to jsonb copied it each time).
    v_items := array(select btrim(x) from unnest(string_to_array(p_text, ';')) x where btrim(x) <> '');
    if cardinality(v_items) > c_max_items then
      raise exception using errcode = '22023',
        message = format('has %s list items; at most %s are allowed', cardinality(v_items), c_max_items);
    end if;
    begin
      foreach v_item in array v_items loop
        v_vals := v_vals || private.import_cell(v_item, t.typelem::regtype, -1, false);
      end loop;
    exception when sqlstate '22023' then
      raise exception using errcode = '22023', message = format('list item "%s" %s', left(v_item, 60), sqlerrm);
    end;
    return to_jsonb(v_vals);
  end if;
  if t.typtype = 'e' then
    select array_agg(e.enumlabel::text order by e.enumsortorder) into v_labels
    from pg_catalog.pg_enum e where e.enumtypid = p_type;
    if not (p_text = any (v_labels)) then
      raise exception using errcode = '22023', message = 'must be one of: ' || array_to_string(v_labels, ', ');
    end if;
    return to_jsonb(p_text);
  end if;
  case t.typname
    when 'text', 'varchar', 'citext', 'bpchar' then
      return to_jsonb(p_text);
    when 'bool' then
      if lower(p_text) not in ('true', 'false') then
        raise exception using errcode = '22023', message = 'must be true or false';
      end if;
      return to_jsonb(lower(p_text) = 'true');
    when 'date' then
      if p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception using errcode = '22023', message = 'must be a date as YYYY-MM-DD';
      end if;
      begin
        return to_jsonb(p_text::date);
      exception when others then
        raise exception using errcode = '22023', message = 'is not a real date (YYYY-MM-DD)';
      end;
    when 'timestamptz' then
      if p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}(:[0-9]{2})?$' then
        raise exception using errcode = '22023', message = 'must be a date and time in IST as YYYY-MM-DD HH:MM';
      end if;
      begin
        return to_jsonb(p_text::timestamp at time zone 'Asia/Kolkata');
      exception when others then
        raise exception using errcode = '22023', message = 'is not a real date and time (YYYY-MM-DD HH:MM, IST)';
      end;
    when 'int2', 'int4', 'int8' then
      if p_text !~ '^-?[0-9]{1,19}$' then
        raise exception using errcode = '22023', message = 'must be a whole number';
      end if;
      begin
        execute format('select to_jsonb($1::%s)', p_type) into v using p_text;
        return v;
      exception when others then
        raise exception using errcode = '22023', message = 'is too large';
      end;
    when 'numeric' then
      if p_text !~ '^-?[0-9]{1,30}(\.[0-9]{1,30})?$' then
        raise exception using errcode = '22023', message = 'must be a number, e.g. 12 or 12.5 (no commas)';
      end if;
      if p_typmod >= 4 then
        v_scale := (p_typmod - 4) & 65535;
        if length(split_part(p_text, '.', 2)) > v_scale then
          raise exception using errcode = '22023', message = format('takes at most %s decimal places', v_scale);
        end if;
      end if;
      begin
        execute format('select to_jsonb($1::%s)', pg_catalog.format_type(p_type, p_typmod)) into v using p_text;
        return v;
      exception when others then
        raise exception using errcode = '22023', message = 'is too large';
      end;
    when 'uuid' then
      if p_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception using errcode = '22023', message = 'must be an id (uuid)';
      end if;
      return to_jsonb(p_text::uuid);
    when 'jsonb', 'json' then
      begin
        return p_text::jsonb;
      exception when others then
        raise exception using errcode = '22023', message = 'must be valid JSON';
      end;
    else
      begin
        execute format('select to_jsonb($1::%s)', pg_catalog.format_type(p_type, p_typmod)) into v using p_text;
        return v;
      exception when others then
        raise exception using errcode = '22023', message = format('is not a valid %s', pg_catalog.format_type(p_type, p_typmod));
      end;
  end case;
end $$;
comment on function private.import_cell(text, regtype, int, boolean) is
  'P1-T18, P1-T07: converts one CSV cell to a JSON value of the column type (rupees to paise exactly; lists in one pass, at most 100 items); 22023 with a plain message otherwise.';
revoke all on function private.import_cell(text, regtype, int, boolean) from public, anon;
grant execute on function private.import_cell(text, regtype, int, boolean) to authenticated, service_role;

-- ---- check, and on apply write, every row as the caller ------------------------------------------------------
-- p_headers: the header row. p_rows: [{"row": <spreadsheet row number>, "values": ["...", ...]}, ...].
-- p_apply false (a check) needs a validating import never checked; true (an apply) needs a ready one and
-- the same file (same header and numbered rows) as its check.
-- Returns {ok, applied, status, rows_total, rows_ok, rows_error, errors: [{row, column, message}]}, an
-- outcome it has recorded (private.import_record), or {ok: false, reason} when the import cannot be run,
-- recording nothing (busy, import_not_found, sheet_not_allowed, import_not_open, unknown_sheet, bad_rows,
-- too_many_rows, file_too_large, file_changed).
-- P1-T07 (P1-T18 security L-3, I-6): no statement_timeout of its own (the caller's, 8 s through the Data API,
-- is what applies: the timer starts with the statement); a body over 4 MiB is refused before any work; a run
-- cancelled by the timeout (or by pg_cancel_backend) is recorded failed, so the same upload cannot be run
-- again at once: it is import_not_open, and a new attempt needs a new upload (rate limited).
create or replace function public.import_rows(p_import_id uuid, p_headers text[], p_rows jsonb,
                                               p_apply boolean default false)
  returns jsonb
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c_max_rows constant int := 2000;
  c_max_errors constant int := 500;
  c_max_bytes constant int := 4 * 1024 * 1024;
  v_me uuid := public.current_person_id();
  v_sheet text;
  v_status public.import_status;
  v_checked int;
  v_file_sha text;
  v_sha text;
  v_from public.import_status;
  v_result public.import_status;
  v_table regclass;
  m record;
  a_header text[] := '{}';
  a_col text[] := '{}';
  a_kind text[] := '{}';
  a_typ regtype[] := '{}';
  a_typmod int[] := '{}';
  a_rtab regclass[] := '{}';
  a_rkey text[] := '{}';
  a_rcol text[] := '{}';
  a_byid boolean[] := '{}';
  v_n int;
  v_total int;
  v_ok int := 0;
  v_bad int := 0;
  v_errors jsonb := '[]';
  -- References already resolved in this call, per column and value: a file names the same manager, unit or
  -- brand again and again. Only found ids are kept, so a later row may still refer to an earlier row.
  v_refs jsonb := '{}';
  v_nrefs int := 0;
  v_refkey text;
  v_ref jsonb;
  v_kept int := 0;
  v_more int := 0;
  v_header_bad boolean := false;
  v_applied boolean := false;
  v_item jsonb;
  v_idx bigint;
  v_rowno int;
  v_vals jsonb;
  v_text text;
  v_rec jsonb;
  v_cols text[];
  v_row_errs jsonb;
  v_err jsonb;
  v_state text;
  v_msg text;
  v_colname text;
  v_cons text;
  v_cons_cols text[];
  v_column text;
  v_message text;
  i int;
begin
  if v_me is null then
    raise exception using errcode = '42501', message = 'import: sign in first';
  end if;
  -- One run at a time per person, never waited for.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('kiganto.import_rows:' || v_me::text, 0)) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  -- The caller's own import. The no-op update re-applies imports_update's sheet rule with the caller's
  -- role now (not when it was uploaded) and locks the row for this transaction, so a second run of the
  -- same import waits and then finds it no longer open.
  begin
    update public.imports set sheet = sheet
    where id = p_import_id and created_by = v_me
    returning sheet, status, rows_total, file_sha256 into v_sheet, v_status, v_checked, v_file_sha;
  exception when insufficient_privilege then
    return jsonb_build_object('ok', false, 'reason', 'sheet_not_allowed');
  end;
  if v_sheet is null then
    return jsonb_build_object('ok', false, 'reason', 'import_not_found');
  end if;
  v_from := case when p_apply then 'ready'::public.import_status else 'validating'::public.import_status end;
  if v_status is distinct from v_from or (not p_apply and v_checked is not null) then
    return jsonb_build_object('ok', false, 'reason', 'import_not_open', 'status', v_status);
  end if;
  if not (v_sheet = any (public.import_sheets())) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_sheet');
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or p_headers is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_rows');
  end if;
  if pg_catalog.octet_length(p_rows::text) + pg_catalog.octet_length(p_headers::text) > c_max_bytes then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large', 'limit_bytes', c_max_bytes);
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total > c_max_rows then
    return jsonb_build_object('ok', false, 'reason', 'too_many_rows', 'limit', c_max_rows);
  end if;
  v_sha := private.import_file_hash(p_headers, p_rows);
  if p_apply and v_file_sha is distinct from v_sha then
    return jsonb_build_object('ok', false, 'reason', 'file_changed');
  end if;
  v_table := to_regclass('public.' || quote_ident(v_sheet));

  for m in select * from private.import_columns(v_table, p_headers) order by ord loop
    if m.problem is not null then
      v_header_bad := true;
      v_errors := v_errors || jsonb_build_object('row', 1, 'column', nullif(m.header, ''), 'message', m.problem);
    end if;
    a_header := a_header || m.header; a_col := a_col || m.col; a_kind := a_kind || m.kind;
    a_typ := a_typ || m.typ; a_typmod := a_typmod || m.typmod; a_rtab := a_rtab || m.ref_table;
    a_rkey := a_rkey || m.ref_key; a_rcol := a_rcol || m.ref_col; a_byid := a_byid || m.by_id;
  end loop;
  v_n := coalesce(array_length(a_header, 1), 0);
  if v_header_bad or v_n = 0 or v_total = 0 then
    if v_n = 0 then
      v_errors := v_errors || jsonb_build_object('row', 1, 'column', null, 'message', 'the file has no header row');
    elsif v_total = 0 then
      v_errors := v_errors || jsonb_build_object('row', null, 'column', null, 'message', 'the file has no rows');
    end if;
    perform private.import_record(p_import_id, v_from, 'failed', v_total, 0, 0, v_errors, v_sha);
    return jsonb_build_object('ok', false, 'applied', false, 'status', 'failed', 'rows_total', v_total,
                              'rows_ok', 0, 'rows_error', 0, 'errors', v_errors);
  end if;

  begin  -- P1-T07: a cancelled run (statement timeout) is recorded failed, below
  begin  -- everything in this block is undone unless this is an apply and every row passed
    for v_item, v_idx in select e.value, e.ordinality from jsonb_array_elements(p_rows) with ordinality e loop
      v_rowno := case when jsonb_typeof(v_item -> 'row') = 'number' and (v_item ->> 'row') ~ '^[0-9]{1,9}$'
                      then (v_item ->> 'row')::int else v_idx::int + 1 end;
      v_vals := v_item -> 'values';
      v_rec := '{}'; v_cols := '{}'; v_row_errs := '[]';
      if jsonb_typeof(v_vals) is distinct from 'array' then
        v_row_errs := jsonb_build_array(jsonb_build_object('row', v_rowno, 'column', null,
                                        'message', 'the row is not a list of values'));
      elsif jsonb_array_length(v_vals) > v_n then
        v_row_errs := jsonb_build_array(jsonb_build_object('row', v_rowno, 'column', null,
                                        'message', format('the row has %s values; the header has %s columns',
                                                          jsonb_array_length(v_vals), v_n)));
      else
        for i in 1 .. v_n loop
          v_text := btrim(case jsonb_typeof(v_vals -> (i - 1)) when 'string' then v_vals ->> (i - 1)
                                                               when 'null' then null
                                                               else (v_vals -> (i - 1))::text end);
          continue when v_text is null or v_text = '';
          begin
            if a_kind[i] = 'ref' then
              v_refkey := i::text || ':' || v_text;
              v_ref := v_refs -> v_refkey;
              if v_ref is null then
                v_ref := private.import_ref(a_rtab[i], a_rkey[i], a_rcol[i], a_byid[i], v_text);
                if v_nrefs < 1000 then
                  v_refs := v_refs || jsonb_build_object(v_refkey, v_ref);
                  v_nrefs := v_nrefs + 1;
                end if;
              end if;
              v_rec := v_rec || jsonb_build_object(a_col[i], v_ref);
            else
              v_rec := v_rec || jsonb_build_object(a_col[i],
                         private.import_cell(v_text, a_typ[i], a_typmod[i], a_kind[i] = 'money'));
            end if;
            v_cols := v_cols || a_col[i];
          exception when others then
            v_row_errs := v_row_errs || jsonb_build_object('row', v_rowno, 'column', a_header[i], 'message', sqlerrm);
          end;
        end loop;
        if v_row_errs = '[]' and cardinality(v_cols) = 0 then
          v_row_errs := jsonb_build_array(jsonb_build_object('row', v_rowno, 'column', null, 'message', 'the row is empty'));
        end if;
      end if;

      if v_row_errs = '[]' then
        begin
          execute format('insert into %s (%s) select %s from jsonb_populate_record(null::%s, $1)',
                         v_table,
                         (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c),
                         (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c),
                         v_table)
            using v_rec;
          v_ok := v_ok + 1;
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text,
                                  v_colname = column_name, v_cons = constraint_name;
          v_cons_cols := null;
          if v_cons is not null and v_cons <> '' then
            select array_agg(a.attname::text order by k.n) into v_cons_cols
            from pg_catalog.pg_constraint c
            cross join lateral unnest(c.conkey) with ordinality k(attnum, n)
            join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
            where c.conrelid = v_table and c.conname = v_cons;
            if v_cons_cols is null then  -- a unique index that is not a constraint
              select array_agg(a.attname::text order by k.n) into v_cons_cols
              from pg_catalog.pg_index x
              join pg_catalog.pg_class ic on ic.oid = x.indexrelid
              cross join lateral unnest(x.indkey::int2[]) with ordinality k(attnum, n)
              join pg_catalog.pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.attnum
              where x.indrelid = v_table and ic.relname = v_cons;
            end if;
          end if;
          if (v_colname is null or v_colname = '') and v_msg ~ ('^' || v_sheet || '\.[a-z_]+') then
            v_colname := substring(v_msg from '^' || v_sheet || '\.([a-z_]+)');  -- guard messages: "people.role ..."
          end if;
          if (v_colname is null or v_colname = '') and cardinality(v_cons_cols) >= 1 then
            v_colname := v_cons_cols[1];
          end if;
          -- the template header of a column: the mapped header, or what the template would call it
          v_column := null;
          if v_colname is not null and v_colname <> '' then
            v_column := coalesce(
              (select a_header[j] from generate_subscripts(a_col, 1) j where a_col[j] = v_colname limit 1),
              (select left(x.attname, -3) || '_' || private.import_nk(c.confrelid::regclass)
               from pg_catalog.pg_constraint c
               join pg_catalog.pg_attribute x on x.attrelid = c.conrelid and x.attnum = c.conkey[1]
               where c.conrelid = v_table and c.contype = 'f' and cardinality(c.conkey) = 1
                 and x.attname = v_colname and v_colname ~ '_id$'
                 and private.import_nk(c.confrelid::regclass) is not null
               limit 1),
              v_colname);
          end if;
          v_message := case
            when v_state = '23502' then 'is required'
            when v_state = '23505' then format('already exists: another row has the same %s',
              (select string_agg(coalesce((select a_header[j] from generate_subscripts(a_col, 1) j
                                           where a_col[j] = u.cc limit 1), u.cc), ', ' order by u.o)
               from unnest(coalesce(v_cons_cols, array[v_colname])) with ordinality u(cc, o)))
            when v_state = '23503' then 'refers to a row that does not exist'
            when v_state in ('23514', '23P01') then format('breaks the rule %s', v_cons)
            when v_state = '42501' and v_msg ~ '^new row violates row-level security' then
              'you may not add this row: it is outside what your role may write'
            when v_state = '42501' and v_msg ~ '^permission denied' then
              'you may not add rows to this sheet'
            else v_msg
          end;
          if v_state = '42501' and v_msg !~ ('^' || v_sheet || '\.') then
            v_column := null;  -- a whole-row refusal (row-level security), not one column's
          end if;
          v_row_errs := jsonb_build_array(jsonb_build_object('row', v_rowno, 'column', v_column, 'message', v_message));
        end;
      end if;

      if v_row_errs <> '[]' then
        v_bad := v_bad + 1;
        for v_err in select value from jsonb_array_elements(v_row_errs) loop
          if v_kept < c_max_errors then
            v_errors := v_errors || v_err; v_kept := v_kept + 1;
          else
            v_more := v_more + 1;
          end if;
        end loop;
      end if;
    end loop;
    if v_more > 0 then
      v_errors := v_errors || jsonb_build_object('row', null, 'column', null,
                                                 'message', format('%s more problems are not listed', v_more));
    end if;
    v_applied := p_apply and v_bad = 0;
    if not v_applied then
      raise exception using errcode = 'KG000', message = 'import: rolled back';
    end if;
  exception when sqlstate 'KG000' then
    null;  -- every row written above is undone
  end;
  exception when query_canceled then
    -- Every row written above is undone. Record the run failed in this transaction (the function then
    -- returns normally and the outcome commits), so a run stopped by the timeout cannot be repeated.
    v_errors := jsonb_build_array(jsonb_build_object('row', null, 'column', null,
      'message', 'the check took longer than the time allowed and was stopped; split the file into smaller files and upload them again'));
    perform private.import_record(p_import_id, v_from, 'failed', v_total, 0, 0, v_errors, v_sha);
    return jsonb_build_object('ok', false, 'applied', false, 'status', 'failed', 'reason', 'timed_out',
                              'rows_total', v_total, 'rows_ok', 0, 'rows_error', 0, 'errors', v_errors);
  end;

  v_result := case when v_applied then 'applied'
                   when v_bad = 0 and not p_apply then 'ready'
                   else 'failed' end::public.import_status;
  perform private.import_record(p_import_id, v_from, v_result, v_total, v_ok, v_bad, v_errors, v_sha);
  return jsonb_build_object('ok', v_bad = 0, 'applied', v_applied, 'status', v_result, 'rows_total', v_total,
                            'rows_ok', v_ok, 'rows_error', v_bad, 'errors', v_errors);
end $$;
comment on function public.import_rows(uuid, text[], jsonb, boolean) is
  'P1-T18, P1-T07: checks every CSV row by inserting it as the caller (RLS, guards, constraints) and undoes it all unless p_apply and every row passed; records the outcome in the same transaction, a cancelled run included (failed); refuses a body over 4 MiB.';
revoke all on function public.import_rows(uuid, text[], jsonb, boolean) from public, anon;
grant execute on function public.import_rows(uuid, text[], jsonb, boolean) to authenticated;

-- =====================================================================================================
-- 3. column guards
-- =====================================================================================================
create or replace function private.column_guard_rules()
  returns table (table_name text, kind text, role text, columns text[], rule text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- brands (docs/04 §3 Brands: AM S W, Finance R; spec filled-by)
    ('brands', 'only', 'account_manager',
     array['slug', 'name', 'legal_name', 'status', 'health', 'health_reason', 'sector_id', 'industry', 'city',
           'website', 'gstin', 'client_since', 'drive_folder_url', 'review_cadence_months', 'notes'],
     'the Account Manager edits the brand''s own fields; kind and account_manager_id are the Head of Sales''s or the Business Head''s, the rest the system''s'),
    ('brands', 'only', 'finance', array['legal_name', 'gstin'],
     'Finance edits only the invoicing fields legal_name and gstin'),
    -- round 3 (QA O-1): the freshness of the health call is stamped (guard_stamp_health); the next review
    -- is computed from the last review meeting (spec @sys).
    ('brands', 'system', null, array['health_updated_at', 'next_review_on'],
     'health_updated_at is stamped when the health call changes and next_review_on is computed from the review meetings'),
    -- contracts (docs/04 §3 Contracts: Finance RW on its own columns; approval through approve_contract)
    ('contracts', 'only', 'finance', array['number', 'gst_rate', 'payment_terms_days'],
     'Finance edits only the contract number, GST rate and payment terms'),
    -- round 3 (QA O-3; decision 5, the spec tags decide): gst_rate and payment_terms_days are @finance.
    ('contracts', 'roles', 'finance', array['gst_rate', 'payment_terms_days'],
     'the GST rate and payment terms are Finance''s'),
    ('contracts', 'system', null, array['approved_by'],
     'the commercial approval is recorded by approve_contract() (Founder or Business Head)'),
    -- proposals (P1-T03 H1; approval through approve_proposal; status rules in guard_proposals)
    ('proposals', 'system', null, array['approved_at', 'approver_id'],
     'the pricing approval is recorded by approve_proposal() (Founder, Business Head or Head of Sales)'),
    ('proposals', 'frozen', null, array['prepared_by'],
     'the preparer is fixed when the proposal is filed (P1-T03 H1)'),
    -- departments (spec: daily_update_fields filled by the Team Lead)
    ('departments', 'only', 'team_lead', array['daily_update_fields'],
     'a Team Lead edits only their department''s daily update fields'),
    -- imports (P1-T04 security R2-L3: the worker's columns)
    ('imports', 'system', null, array['rows_total', 'rows_ok', 'rows_error', 'errors', 'applied_at'],
     'the import worker writes the counts, errors and applied time'),
    ('imports', 'frozen', null, array['sheet', 'file_name'],
     'an upload keeps its sheet and file; cancel it and upload again'),
    -- setup requests (P1-T04 security L-7; round 3 O-1: joiner_setup_id @sys)
    ('setup_requests', 'frozen', null, array['person_id', 'kind', 'scope_id', 'approver_id'],
     'a setup request keeps its person, kind, scope and approver; cancel it and ask again'),
    ('setup_requests', 'system', null, array['joiner_setup_id'],
     'the joiner setup a request came from is recorded by the setup panel''s Create (spec @sys)'),
    -- candidates (P1-T04 security L-6: the hiring Team Lead cannot overwrite the email it cannot read;
    -- round 3 O-1: stage_at stamped by guard_stamp_stage)
    ('candidates', 'only', 'team_lead', array['stage'],
     'a hiring Team Lead moves only the candidate''s stage; the details are Talent''s and HR''s'),
    ('candidates', 'system', null, array['stage_at'], 'stage_at is stamped when the stage moves'),
    -- saved_views (spec: shared @tl)
    ('saved_views', 'roles', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    ('saved_views', 'unset', 'team_lead', array['shared'], 'only a Team Lead shares a view with the department'),
    -- meetings (spec: organizer_id @sys; the kind is set by the organiser, the only one meetings_update
    -- lets write once the organiser cannot be re-pointed; round 3: the calendar's columns)
    ('meetings', 'frozen', null, array['organizer_id'],
     'the organiser is fixed when the meeting is booked (only the organiser changes its kind and details)'),
    ('meetings', 'system', null, array['gcal_event_id', 'meet_url'],
     'the calendar event and its Meet link are written by the Google Calendar sync'),
    ('meeting_participants', 'frozen', null, array['response'], 'the response is synced from Google Calendar'),
    -- decisions (spec: owner_id and decided_at @sys; status and decision @founder/bh; decider_id and
    -- decided_at in guard_decisions, status on insert in decisions_insert)
    ('decisions', 'frozen', null, array['owner_id'], 'the person who raised the decision is fixed'),
    ('decisions', 'roles', 'founder,business_head', array['status', 'decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'unset', 'founder,business_head', array['decision'],
     'only the Founder or the Business Head decides'),
    ('decisions', 'system', null, array['decided_at'], 'decided_at is stamped when the decision is made'),
    -- budget_plans (spec: approved_by @dmh/am)
    ('budget_plans', 'roles', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    ('budget_plans', 'unset', 'digital_marketing_head,account_manager', array['approved_by'],
     'a budget plan is approved by the DMH or the Account Manager'),
    -- content_items (spec filled-by; round 3: qc_passed_at stamped, I-3 insert rules in guard_content_items)
    ('content_items', 'roles', 'team_lead', array['owner_id', 'designer_id', 'qc_passed_by', 'publish_correct'],
     'the Team Lead assigns the owner and designer, passes QC and marks a wrong post'),
    ('content_items', 'unset', 'team_lead', array['designer_id', 'qc_passed_by'],
     'the Team Lead names the designer and passes QC'),
    ('content_items', 'roles', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'unset', 'account_manager', array['client_approved_at'], 'the Account Manager records the client''s approval'),
    ('content_items', 'system', null, array['reach', 'engagements', 'qc_passed_at'],
     'reach and engagements are synced from Meta; qc_passed_at is stamped when QC is passed'),
    -- campaign_creators (spec filled-by)
    ('campaign_creators', 'roles', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    ('campaign_creators', 'unset', 'team_lead', array['fee', 'disclosure_ok', 'approved'],
     'the Team Lead agrees the fee and approves the content'),
    -- round 3 (D-4): the AM's billing columns (spec: invoices brand_id, contract_id, kind, period_month,
    -- status, sent_on @am; every payment column @finance or the CRM sync)
    ('invoices', 'only', 'account_manager', array['brand_id', 'contract_id', 'kind', 'period_month', 'status', 'sent_on'],
     'the Account Manager edits only the invoice''s brand, contract, kind, month, status and sent date; the amounts are Finance''s'),
    ('invoices', 'system', null, array['external_id'], 'the Finance Invoice id is written by the CRM sync'),
    ('payments', 'writers', 'finance', array['*'],
     'payments are recorded by Finance (or the CRM sync), never by the Account Manager'),
    -- round 3 (D-4): the SOW AM's monthly_deliverables columns (spec: the row @sys; delivered_qty
    -- @sys/tl and note @tl)
    ('monthly_deliverables', 'system', null, array['brand_id', 'sow_item_id', 'month', 'planned_qty'],
     'the monthly job files the line, its month and its planned quantity'),
    ('monthly_deliverables', 'roles', 'team_lead', array['delivered_qty', 'note'],
     'the Team Lead corrects the delivered quantity and explains a shortfall'),
    -- round 3 (D-4): role_profiles.home_page is the Portal Admin's (spec @admin); the role is the key.
    ('role_profiles', 'only', 'portal_admin', array['home_page'], 'the Portal Admin edits only the home page layout'),
    ('role_profiles', 'roles', 'portal_admin', array['home_page'], 'the home page layout is the Portal Admin''s'),
    ('role_profiles', 'frozen', null, array['role'], 'one row per role'),
    -- round 3 (D-4): synced rows keep their synced columns; people change only the local fields
    ('ad_accounts', 'system', null, array['last_synced_at', 'last_error'], 'written by the platform sync'),
    ('ad_accounts', 'frozen', null, array['name', 'currency', 'connection_status'],
     'synced from the platform (connecting an account is approved by its own RPC)'),
    ('ad_campaigns', 'only', '*', array['planned_launch_on', 'priority'],
     'a synced campaign: people set only the planned launch date and the priority'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): priority is @tl.
    ('ad_campaigns', 'roles', 'team_lead', array['priority'],
     'only the Team Lead marks a priority campaign (for the tracking checks)'),
    ('ad_creatives', 'only', '*', array['studio_item_id'],
     'a synced creative: people only link the studio item it was made from'),
    ('social_accounts', 'system', null, array['last_synced_at'], 'written by the platform sync'),
    ('social_accounts', 'frozen', null, array['external_id', 'connection_status'], 'synced from the platform'),
    -- P1-T07 (P1-T04b QA O-12; the spec tags decide): current_position is @integ.gsc/emp, so a person
    -- who edits the keyword may type a position by hand (a site without Search Console); the freshness
    -- date stays the sync's.
    ('seo_keywords', 'system', null, array['last_checked_on'], 'written by the Search Console sync'),
    ('competitor_snapshots', 'frozen', null, array['captured_on', 'active_ads_meta', 'active_ads_google'],
     'a snapshot keeps its date and the ad library counts; take a new snapshot')
$$;
comment on function private.column_guard_rules() is
  'P1-T04b, P1-T07: the column limits by table and role (only / frozen / system / roles / unset / writers), read by private.guard_columns.';
revoke all on function private.column_guard_rules() from public, anon, authenticated;
-- The guard runs as the caller (invoker), so the caller reads the table: the rules are not secret, and
-- schema private is not exposed by the API.
grant execute on function private.column_guard_rules() to authenticated;
