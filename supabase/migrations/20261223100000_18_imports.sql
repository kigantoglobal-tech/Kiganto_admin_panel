-- P1-T18: CSV imports (BUILD_PLAN P1-T18; docs/07 §3 "Import", §7 rate limits; docs/04 §3).
--
-- How an import runs
--   The `import` edge function (supabase/functions/import) parses the CSV and calls two functions in this
--   file with the uploader's own JWT, so both run as `authenticated` with the uploader's rights:
--     public.import_start(sheet, file_name)          records the upload (RLS imports_insert decides who
--                                                    may load which sheet) after the per-person rate
--                                                    limit;
--     public.import_rows(import_id, headers, rows, apply)
--                                                    converts and checks every row and inserts it with the
--                                                    uploader's rights, each row in its own savepoint, so
--                                                    RLS, P1-T03/P1-T04 guards (guard_people: roles beyond
--                                                    employee, sales_exec and talent, managers outside H-1),
--                                                    constraints and triggers all judge every row. Unless
--                                                    this is an apply and every row passed, everything is
--                                                    rolled back at the end: one bad row writes nothing,
--                                                    and an apply is one transaction (the RPC's own).
--   Both are SECURITY INVOKER: no definer code and no service role ever writes a target row.
--
-- Bookkeeping (P1-T04 security R2-L3)
--   imports.status, rows_total, rows_ok, rows_error, errors and applied_at are written only by the edge
--   function with the service role, from what import_rows returned to it. The trigger
--   imports_bookkeeping refuses them to every signed-in caller: on insert they must be the defaults, and
--   an update by a signed-in caller may only cancel an import that is not applied (validating, ready or
--   failed -> cancelled). import_rows never reads them as proof of anything: it re-checks every row on
--   apply, and only requires the import to be open (validating), which the function sets when it claims
--   a ready import for apply.
--   The trigger is not named guard_*: 02_policy_shape pins the P1-T03/P1-T04 guard list; this one is
--   pinned in supabase/tests/imports/.
--
-- Conversions (templates/import/README.md)
--   Header names follow spec/spec.py csv_header(): a column by its name; money as <column>_inr in
--   rupees, stored as paise with numeric arithmetic (no float); a reference as <base>_<natural key>
--   (manager_work_email -> manager_id via people.work_email). References resolve only to rows the
--   uploader can see (plain SELECT under RLS); a hidden row and a missing row give the same message.
--   Columns the spec fills by the system or an integration only ("[filled by: sys]" in the column
--   comment) and id, created_*, updated_* are refused, even through a direct RPC call.
--
-- Limits: 2000 rows per file, 500 stored problems, 12 uploads per person per rolling 10 minutes.

-- ---- the template sheets (templates/import/README.md load order; 41 sheets) -------------------------
create or replace function public.import_sheets() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select array['business_units', 'departments', 'allowed_email_domains', 'holidays', 'sectors',
               'studio_categories', 'people', 'people_private', 'people_costs', 'delegations', 'services',
               'brands', 'brand_contacts', 'brand_members', 'brand_links', 'contracts', 'contract_services',
               'sows', 'sow_items', 'opportunities', 'calls', 'growth_plans', 'proposals', 'invoices',
               'payments', 'projects', 'milestones', 'tasks', 'task_templates', 'ad_accounts',
               'social_accounts', 'seo_sites', 'seo_keywords', 'creators', 'studio_items', 'competitors',
               'kpi_targets', 'requisitions', 'qc_templates', 'client_issues', 'content_items']::text[];
$$;
comment on function public.import_sheets() is
  'P1-T18: the CSV import templates (templates/import), in load order.';
revoke all on function public.import_sheets() from public, anon;
grant execute on function public.import_sheets() to authenticated, service_role;

-- ---- bookkeeping guard --------------------------------------------------------------------------------
create or replace function private.imports_bookkeeping() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;  -- the service role (the import function), postgres and definer code
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'validating'::public.import_status
       or new.rows_total is not null or new.rows_ok is not null or new.rows_error is not null
       or new.errors is not null or new.applied_at is not null then
      raise exception using errcode = '42501',
        message = 'imports: status, rows_total, rows_ok, rows_error, errors and applied_at are written by the import function only (P1-T18)';
    end if;
    return new;
  end if;
  -- _stamp_actor (P1-T05b) has already set created_* and updated_*; every other column but status
  -- stays as it is, and status may only move to cancelled before the import is applied.
  if (to_jsonb(new) - '{status,updated_at,updated_by}'::text[])
     is distinct from (to_jsonb(old) - '{status,updated_at,updated_by}'::text[]) then
    raise exception using errcode = '42501',
      message = 'imports: only the import function changes an import; its uploader may only cancel it (P1-T18)';
  end if;
  if new.status is distinct from old.status
     and not (new.status = 'cancelled' and old.status in ('validating', 'ready', 'failed')) then
    raise exception using errcode = '42501',
      message = format('imports.status %s to %s: the uploader only cancels an import that is not applied; every other status is the import function''s (P1-T18)',
                       old.status, new.status);
  end if;
  return new;
end $$;
comment on function private.imports_bookkeeping() is
  'P1-T18 (P1-T04 security R2-L3): signed-in callers never write imports bookkeeping (status, rows_*, errors, applied_at); they may only cancel an import that is not applied.';
revoke all on function private.imports_bookkeeping() from public, anon, authenticated;
create trigger imports_bookkeeping before insert or update on public.imports
  for each row execute function private.imports_bookkeeping();

-- ---- natural keys (spec/spec.py T(..., nk=...)) -----------------------------------------------------------
-- The template column for a reference is <base>_<nk of the target>; targets without one are referred
-- to by id (contract_id, invoice_id, sow_id, seo_site_id, social_account_id).
create or replace function private.import_nk(p_table regclass) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case c.relname
           when 'brands' then 'slug'
           when 'business_units' then 'code'
           when 'departments' then 'code'
           when 'opportunities' then 'code'
           when 'people' then 'work_email'
           when 'projects' then 'code'
           when 'sectors' then 'code'
           when 'services' then 'code'
           when 'studio_categories' then 'code'
         end
  from pg_catalog.pg_class c
  where c.oid = p_table and c.relnamespace = 'public'::regnamespace;
$$;
comment on function private.import_nk(regclass) is 'P1-T18: natural key of a table, as spec/spec.py nk (null: by id).';
revoke all on function private.import_nk(regclass) from public, anon;
grant execute on function private.import_nk(regclass) to authenticated, service_role;

-- ---- header -> column ---------------------------------------------------------------------------------
-- One row per header (in file order). kind: value, money or ref. problem is set when the header cannot
-- be imported; then the other fields may be null.
create or replace function private.import_columns(p_table regclass, p_headers text[])
  returns table (ord int, header text, col text, kind text, typ regtype, typmod int,
                 ref_table regclass, ref_key text, ref_col text, by_id boolean, problem text)
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  c_roles constant text[] := '{founder,bh,dmh,ops,sales_head,sales,sales_ops,am,tl,emp,hr,talent,finance,admin}';
  c_system constant text[] := '{id,created_at,created_by,updated_at,updated_by}';
  v_seen text[] := '{}';
  v_cols text[] := '{}';
  v_h text;
  v_i int := 0;
  a record;
  f record;
  v_fillers text[];
begin
  foreach v_h in array coalesce(p_headers, '{}') loop
    v_i := v_i + 1;
    ord := v_i; header := v_h; col := null; kind := null; typ := null; typmod := null;
    ref_table := null; ref_key := null; ref_col := null; by_id := false; problem := null;
    if v_h is null or v_h = '' then
      problem := format('column %s of the header has no name', v_i);
    elsif v_h = any (v_seen) then
      problem := 'appears twice in the header';
    elsif v_h = any (c_system) then
      problem := 'is set by the system';
    else
      -- 1. a column by its own name; 2. money as <column>_inr; 3. a reference as <base>_<nk>
      select x.attname::text as attname, x.attnum, x.atttypid::regtype as atttyp, x.atttypmod into a
      from pg_catalog.pg_attribute x
      where x.attrelid = p_table and x.attnum > 0 and not x.attisdropped and x.attname = v_h;
      if found then
        col := a.attname; typ := a.atttyp; typmod := a.atttypmod; kind := 'value';
        select fa.attname::text as fcol, c.confrelid::regclass as target into f
        from pg_catalog.pg_constraint c
        join pg_catalog.pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = c.confkey[1]
        where c.conrelid = p_table and c.contype = 'f' and cardinality(c.conkey) = 1 and c.conkey[1] = a.attnum
        limit 1;
        if found then
          kind := 'ref'; ref_table := f.target; ref_col := f.fcol;
          if a.atttyp = 'uuid'::regtype and private.import_nk(f.target) is not null then
            ref_key := private.import_nk(f.target); by_id := true;  -- a person by work email, or by id
          else
            ref_key := f.fcol;
          end if;
        end if;
      elsif v_h ~ '_inr$' then
        select x.attname::text as attname, x.attnum, x.atttypid::regtype as atttyp, x.atttypmod into a
        from pg_catalog.pg_attribute x
        where x.attrelid = p_table and x.attnum > 0 and not x.attisdropped
          and x.attname = left(v_h, -4) and x.atttypid = 'bigint'::regtype;
        if found then
          col := a.attname; typ := a.atttyp; typmod := a.atttypmod; kind := 'money';
        end if;
      end if;
      if col is null then
        select x.attname::text as attname, x.attnum, x.atttypid::regtype as atttyp, x.atttypmod,
               fa.attname::text as fcol, c.confrelid::regclass as target into a
        from pg_catalog.pg_constraint c
        join pg_catalog.pg_attribute x on x.attrelid = c.conrelid and x.attnum = c.conkey[1]
        join pg_catalog.pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = c.confkey[1]
        where c.conrelid = p_table and c.contype = 'f' and cardinality(c.conkey) = 1
          and x.attname ~ '_id$' and private.import_nk(c.confrelid::regclass) is not null
          and v_h = left(x.attname, -3) || '_' || private.import_nk(c.confrelid::regclass)
        limit 1;
        if found then
          col := a.attname; typ := a.atttyp; typmod := a.atttypmod; kind := 'ref';
          ref_table := a.target; ref_col := a.fcol; ref_key := private.import_nk(a.target);
        end if;
      end if;
      if col is null then
        problem := 'is not a column of this sheet';
      else
        select regexp_split_to_array((regexp_match(pg_catalog.col_description(p_table, a.attnum),
                                                   '\[filled by: ([^\]]*)\]\s*$'))[1], ',\s*')
          into v_fillers;
        if v_fillers is null or not (v_fillers && c_roles) then
          problem := 'is set by the system';
        elsif not pg_catalog.has_column_privilege(p_table, col, 'INSERT') then
          problem := 'you may not fill this column';
        elsif col = any (v_cols) then
          problem := 'fills the same column as another header';
        end if;
        v_cols := v_cols || col;
      end if;
    end if;
    v_seen := v_seen || coalesce(v_h, '');
    return next;
  end loop;
end $$;
comment on function private.import_columns(regclass, text[]) is
  'P1-T18: maps CSV headers to columns (spec csv_header rules), refusing system-filled columns.';
revoke all on function private.import_columns(regclass, text[]) from public, anon;
grant execute on function private.import_columns(regclass, text[]) to authenticated, service_role;

-- ---- one cell -> a JSON value of the column's type ---------------------------------------------------------
-- Raises 22023 with a plain message when the text does not fit. Money: rupees with at most two decimals,
-- times 100 in numeric (exact), as bigint paise. Times are IST (templates/import/README.md).
create or replace function private.import_cell(p_text text, p_type regtype, p_typmod int, p_money boolean)
  returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  t record;
  v jsonb;
  v_labels text[];
  v_scale int;
  v_item text;
  v_out jsonb := '[]';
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
    foreach v_item in array string_to_array(p_text, ';') loop
      v_item := btrim(v_item);
      continue when v_item = '';
      begin
        v_out := v_out || jsonb_build_array(private.import_cell(v_item, t.typelem::regtype, -1, false));
      exception when sqlstate '22023' then
        raise exception using errcode = '22023', message = format('list item "%s" %s', left(v_item, 60), sqlerrm);
      end;
    end loop;
    return v_out;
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
  'P1-T18: converts one CSV cell to a JSON value of the column type (rupees to paise exactly); 22023 with a plain message otherwise.';
revoke all on function private.import_cell(text, regtype, int, boolean) from public, anon;
grant execute on function private.import_cell(text, regtype, int, boolean) to authenticated, service_role;

-- ---- one reference -> the referenced key, among the rows the caller can see ----------------------------------
-- A plain SELECT as the caller, so RLS filters it. Hidden, missing, unreadable or malformed: the same
-- message, so the importer is no oracle for rows the uploader cannot see.
create or replace function private.import_ref(p_target regclass, p_key text, p_ref_col text, p_by_id boolean,
                                              p_value text)
  returns jsonb
  -- extensions is on the path so that = on a citext key (people.work_email) is citext's own, any case.
  language plpgsql stable set search_path = public, extensions, pg_temp as $$
declare
  v_key text := p_key;
  v_type text;
  v_found jsonb[];
begin
  if p_by_id and p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_key := p_ref_col;
  end if;
  select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_type
  from pg_catalog.pg_attribute a
  where a.attrelid = p_target and a.attname = v_key and a.attnum > 0 and not a.attisdropped;
  begin
    execute format('select array(select to_jsonb(t.%I) from %s t where t.%I = $1::%s limit 2)',
                   p_ref_col, p_target, v_key, v_type)
      into v_found using p_value;
  exception when others then
    v_found := '{}';
  end;
  if coalesce(cardinality(v_found), 0) = 0 then
    raise exception using errcode = '22023',
      message = format('no %s row with this %s that you can see', p_target, v_key);
  elsif cardinality(v_found) > 1 then
    raise exception using errcode = '22023',
      message = format('more than one %s row has this %s', p_target, v_key);
  end if;
  return v_found[1];
end $$;
comment on function private.import_ref(regclass, text, text, boolean, text) is
  'P1-T18: resolves a reference by natural key or id among the rows the caller can see (no oracle for hidden rows).';
revoke all on function private.import_ref(regclass, text, text, boolean, text) from public, anon;
grant execute on function private.import_ref(regclass, text, text, boolean, text) to authenticated, service_role;

-- ---- upload: rate limit, then the imports row (RLS decides the sheet) -------------------------------------
create or replace function public.import_start(p_sheet text, p_file_name text) returns jsonb
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c_limit constant int := 12;
  c_window constant interval := interval '10 minutes';
  v_me uuid := public.current_person_id();
  v_n int;
  v_oldest timestamptz;
  v_id uuid;
begin
  if v_me is null then
    raise exception using errcode = '42501', message = 'import: sign in first';
  end if;
  if p_sheet is null or not (p_sheet = any (public.import_sheets())) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_sheet');
  end if;
  if p_file_name is null or btrim(p_file_name) = '' or length(p_file_name) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'bad_file_name');
  end if;
  -- One upload at a time per person, so two requests cannot both pass the count.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kiganto.import_start:' || v_me::text, 0));
  -- created_at is stamped with now() for signed-in callers (P1-T05b), so it cannot be backdated.
  select count(*)::int, min(i.created_at) into v_n, v_oldest
  from public.imports i
  where i.created_by = v_me and i.created_at > pg_catalog.clock_timestamp() - c_window;
  if v_n >= c_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'limit', c_limit,
      'window_seconds', extract(epoch from c_window)::int,
      'retry_after_seconds',
        greatest(1, ceil(extract(epoch from (v_oldest + c_window - pg_catalog.clock_timestamp())))::int));
  end if;
  begin
    insert into public.imports (sheet, file_name) values (p_sheet, btrim(p_file_name)) returning id into v_id;
  exception when insufficient_privilege then
    return jsonb_build_object('ok', false, 'reason', 'sheet_not_allowed');
  end;
  return jsonb_build_object('ok', true, 'import_id', v_id);
end $$;
comment on function public.import_start(text, text) is
  'P1-T18: records a CSV upload as the caller (imports_insert decides the sheet) after the per-person rate limit (12 per 10 minutes).';
revoke all on function public.import_start(text, text) from public, anon;
grant execute on function public.import_start(text, text) to authenticated;

-- ---- check, and on apply write, every row as the caller ------------------------------------------------------
-- p_headers: the header row. p_rows: [{"row": <spreadsheet row number>, "values": ["...", ...]}, ...].
-- Returns {ok, applied, rows_total, rows_ok, rows_error, errors: [{row, column, message}]}, or
-- {ok: false, reason} when the import cannot be run (import_not_found, sheet_not_allowed,
-- import_not_open, unknown_sheet, bad_rows, too_many_rows). Never writes imports bookkeeping.
create or replace function public.import_rows(p_import_id uuid, p_headers text[], p_rows jsonb,
                                               p_apply boolean default false)
  returns jsonb
  language plpgsql security invoker set search_path = public, pg_temp set statement_timeout = '60s' as $$
declare
  c_max_rows constant int := 2000;
  c_max_errors constant int := 500;
  v_me uuid := public.current_person_id();
  v_sheet text;
  v_status public.import_status;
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
  -- The caller's own open import. The no-op update re-applies imports_update's sheet rule with the
  -- caller's role now (not when it was uploaded) and locks the row for this transaction.
  begin
    update public.imports set sheet = sheet
    where id = p_import_id and created_by = v_me
    returning sheet, status into v_sheet, v_status;
  exception when insufficient_privilege then
    return jsonb_build_object('ok', false, 'reason', 'sheet_not_allowed');
  end;
  if v_sheet is null then
    return jsonb_build_object('ok', false, 'reason', 'import_not_found');
  end if;
  if v_status is distinct from 'validating' then
    return jsonb_build_object('ok', false, 'reason', 'import_not_open', 'status', v_status);
  end if;
  if not (v_sheet = any (public.import_sheets())) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_sheet');
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or p_headers is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_rows');
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total > c_max_rows then
    return jsonb_build_object('ok', false, 'reason', 'too_many_rows', 'limit', c_max_rows);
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
    return jsonb_build_object('ok', false, 'applied', false, 'rows_total', v_total, 'rows_ok', 0,
                              'rows_error', 0, 'errors', v_errors);
  end if;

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

  return jsonb_build_object('ok', v_bad = 0, 'applied', v_applied, 'rows_total', v_total, 'rows_ok', v_ok,
                            'rows_error', v_bad, 'errors', v_errors);
end $$;
comment on function public.import_rows(uuid, text[], jsonb, boolean) is
  'P1-T18: checks every CSV row by inserting it as the caller (RLS, guards, constraints) and undoes it all unless p_apply and every row passed; never writes imports bookkeeping.';
revoke all on function public.import_rows(uuid, text[], jsonb, boolean) from public, anon;
grant execute on function public.import_rows(uuid, text[], jsonb, boolean) to authenticated;
