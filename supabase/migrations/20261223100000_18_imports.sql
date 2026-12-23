-- P1-T18: CSV imports (BUILD_PLAN P1-T18; docs/07 §3 "Import", §7 rate limits; docs/04 §3).
--
-- How an import runs
--   The `import` edge function (supabase/functions/import) parses the CSV and calls two functions in this
--   file with the uploader's own JWT:
--     public.import_start(sheet, file_name)          records the upload after the per-person rate limit.
--                                                    The only way to create an imports row: signed-in
--                                                    callers may not insert one directly (imports_insert
--                                                    is with check (false)); import_start is SECURITY
--                                                    DEFINER, applies the sheet rule
--                                                    private.import_may_load(sheet) itself and writes the
--                                                    caller as created_by;
--     public.import_rows(import_id, headers, rows, apply)
--                                                    converts and checks every row and inserts it with the
--                                                    uploader's rights, each row in its own savepoint, so
--                                                    RLS, P1-T03/P1-T04 guards (guard_people: roles beyond
--                                                    employee, sales_exec and talent, managers outside H-1),
--                                                    constraints and triggers all judge every row. Unless
--                                                    this is an apply and every row passed, everything is
--                                                    rolled back at the end: one bad row writes nothing,
--                                                    and an apply is one transaction (the RPC's own).
--   import_rows is SECURITY INVOKER: no definer code and no service role ever writes a target row.
--
-- Run budget (round 2, security L-1): however import_rows is reached (the endpoint or PostgREST directly)
--   - a check runs once per import: it needs a validating import that was never checked, and it records
--     ready or failed itself, so imports (12 per person per 10 minutes, import_start) bound the checks;
--   - an apply runs once per passing check: it needs a ready import and records applied or failed;
--   - one run at a time per person (a transaction advisory lock, tried, never waited for: "busy");
--   - each run has its own 60 s statement timeout. A run stopped by it is rolled back whole, records
--     nothing and may be retried, one at a time.
--
-- Bookkeeping (P1-T04 security R2-L3; round 2, security L-2)
--   imports.status, rows_total, rows_ok, rows_error, errors, applied_at and file_sha256 are written by
--   import_rows itself, in the same transaction as the rows, through private.import_record (SECURITY
--   DEFINER, bookkeeping columns only, the caller's own import, one allowed step: validating -> ready or
--   failed after a check, ready -> applied or failed after an apply). The edge function's service role
--   records only what import_rows never saw (a damaged file, a lost answer). The trigger
--   imports_bookkeeping refuses every other change to a signed-in caller: an update may only cancel an
--   import that is not applied (validating, ready or failed -> cancelled).
--   An apply must send the file that was checked: the check stores a SHA-256 of the parsed header and
--   numbered rows (private.import_file_hash); an apply with another file gets reason file_changed and
--   changes nothing. Every row is still checked again on apply.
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
--
-- Sheet rule (docs/04 §3; round 2: Finance and HR also load people_costs, the spec's imp @finance/hr
--   sheet): the Portal Admin any sheet; Finance invoices, payments and people_costs; HR people,
--   people_private and people_costs. It lives in private.import_may_load, used by import_start and by
--   imports_update (both replaced here from P1-T04's 03_rls_platform).
--
-- people_costs for HR (user decision, 2026-12-23: "HR may upload people_costs.csv and may read
--   people_costs, for now. Finance keeps both rights."): HR reads the rows and monthly_cost (through
--   people_costs_public) and writes them as Finance does (insert, update). Replaces P1-T04's three
--   people_costs policies (03_rls_org) and private.people_costs_hidden (04_views). monthly_cost stays a
--   hidden column (no column grant) and stays marked [restricted personal data], so the audit log masks it.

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
    return new;  -- the service role (the import function), postgres and the two definer functions
  end if;
  -- (Inserts: signed-in callers have none; imports_insert is with check (false).)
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
  'P1-T18 (P1-T04 security R2-L3): signed-in callers never write imports bookkeeping (status, rows_*, errors, applied_at, file_sha256); they may only cancel an import that is not applied.';
revoke all on function private.imports_bookkeeping() from public, anon, authenticated;
create trigger imports_bookkeeping before update on public.imports
  for each row execute function private.imports_bookkeeping();

-- ---- the checked file (spec imports.file_sha256) --------------------------------------------------------
alter table public.imports add column file_sha256 text;
comment on column public.imports.file_sha256 is 'SHA-256 of the checked file (apply must send the same file) [filled by: sys]';

create or replace function private.import_file_hash(p_headers text[], p_rows jsonb) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(p_headers), p_rows)::text, 'UTF8')), 'hex');
$$;
comment on function private.import_file_hash(text[], jsonb) is
  'P1-T18: SHA-256 of a parsed file (header and numbered rows, as import_rows receives them).';
revoke all on function private.import_file_hash(text[], jsonb) from public, anon;
grant execute on function private.import_file_hash(text[], jsonb) to authenticated, service_role;

-- ---- who may load which sheet (docs/04 §3) -----------------------------------------------------------------
create or replace function private.import_may_load(p_sheet text) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select case public.my_role()::text
           when 'portal_admin' then true
           when 'finance' then p_sheet in ('invoices', 'payments', 'people_costs')
           when 'hr' then p_sheet in ('people', 'people_private', 'people_costs')
           else false
         end;
$$;
comment on function private.import_may_load(text) is
  'P1-T18: the import sheet rule (docs/04 §3): Portal Admin any sheet; Finance invoices, payments, people_costs; HR people, people_private, people_costs.';
revoke all on function private.import_may_load(text) from public, anon;
grant execute on function private.import_may_load(text) to authenticated, service_role;

-- P1-T04's imports_insert and imports_update (03_rls_platform), replaced: no direct insert at all
-- (import_start creates imports), and the update rule uses the sheet rule above.
drop policy imports_insert on public.imports;
create policy imports_insert on public.imports for insert to authenticated
  with check (false);
drop policy imports_update on public.imports;
create policy imports_update on public.imports for update to authenticated
  using (created_by = (select public.current_person_id()))
  with check (created_by = (select public.current_person_id()) and private.import_may_load(sheet));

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
                                                   '\[filled by: ([^\]]*)\]'))[1], ',\s*')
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

-- ---- upload: the sheet rule, the rate limit, then the imports row ------------------------------------------
-- SECURITY DEFINER: the only creator of imports rows (signed-in callers cannot insert one). It writes
-- the caller as created_by, and nothing but sheet and file_name; status starts at validating.
create or replace function public.import_start(p_sheet text, p_file_name text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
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
  if not private.import_may_load(p_sheet) then
    return jsonb_build_object('ok', false, 'reason', 'sheet_not_allowed');
  end if;
  -- One upload at a time per person, so two requests cannot both pass the count.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kiganto.import_start:' || v_me::text, 0));
  -- created_at is stamped with now() (P1-T05b's _stamp_actor sees the authenticated request role here
  -- too) and no signed-in caller can change it, so it cannot be backdated.
  select count(*)::int, min(i.created_at) into v_n, v_oldest
  from public.imports i
  where i.created_by = v_me and i.created_at > pg_catalog.clock_timestamp() - c_window;
  if v_n >= c_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'limit', c_limit,
      'window_seconds', extract(epoch from c_window)::int,
      'retry_after_seconds',
        greatest(1, ceil(extract(epoch from (v_oldest + c_window - pg_catalog.clock_timestamp())))::int));
  end if;
  insert into public.imports (sheet, file_name, created_by) values (p_sheet, btrim(p_file_name), v_me)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'import_id', v_id);
end $$;
comment on function public.import_start(text, text) is
  'P1-T18: records a CSV upload in the caller''s name (security definer; the only way to create an import) after the sheet rule and the per-person rate limit (12 per 10 minutes).';
revoke all on function public.import_start(text, text) from public, anon;
grant execute on function public.import_start(text, text) to authenticated;

-- ---- the outcome of a run, recorded in the run's own transaction (round 2, security L-2) ---------------
-- SECURITY DEFINER so that import_rows (invoker) can write the bookkeeping the trigger refuses to signed-in
-- callers. Narrow: the caller's own import, bookkeeping columns only, one step from the status the run
-- found: validating (never checked) -> ready | failed, or ready -> applied | failed. Not in an exposed
-- schema, so PostgREST cannot call it; only import_rows does (pinned in supabase/tests/imports).
create or replace function private.import_record(p_import_id uuid, p_from public.import_status,
                                                 p_status public.import_status, p_total int, p_ok int,
                                                 p_bad int, p_errors jsonb, p_sha text)
  returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not ((p_from = 'validating' and p_status in ('ready', 'failed'))
          or (p_from = 'ready' and p_status in ('applied', 'failed'))) then
    raise exception using errcode = '42501', message = format('import_record: %s to %s is not a run''s outcome', p_from, p_status);
  end if;
  update public.imports
  set status = p_status, rows_total = p_total, rows_ok = p_ok, rows_error = p_bad, errors = p_errors,
      file_sha256 = case when p_from = 'validating' then p_sha else file_sha256 end,
      applied_at = case when p_status = 'applied' then pg_catalog.now() end
  where id = p_import_id and created_by = public.current_person_id() and status = p_from
    and (p_from <> 'validating' or rows_total is null);
  if not found then
    raise exception using errcode = '42501', message = 'import_record: not the caller''s import in that state';
  end if;
end $$;
comment on function private.import_record(uuid, public.import_status, public.import_status, int, int, int, jsonb, text) is
  'P1-T18: records a run''s outcome (bookkeeping only) for import_rows, in the run''s transaction.';
revoke all on function private.import_record(uuid, public.import_status, public.import_status, int, int, int, jsonb, text) from public, anon;
grant execute on function private.import_record(uuid, public.import_status, public.import_status, int, int, int, jsonb, text) to authenticated;

-- ---- check, and on apply write, every row as the caller ------------------------------------------------------
-- p_headers: the header row. p_rows: [{"row": <spreadsheet row number>, "values": ["...", ...]}, ...].
-- p_apply false (a check) needs a validating import never checked; true (an apply) needs a ready one and
-- the same file (same header and numbered rows) as its check.
-- Returns {ok, applied, status, rows_total, rows_ok, rows_error, errors: [{row, column, message}]}, an
-- outcome it has recorded (private.import_record), or {ok: false, reason} when the import cannot be run,
-- recording nothing (busy, import_not_found, sheet_not_allowed, import_not_open, unknown_sheet, bad_rows,
-- too_many_rows, file_changed).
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

  v_result := case when v_applied then 'applied'
                   when v_bad = 0 and not p_apply then 'ready'
                   else 'failed' end::public.import_status;
  perform private.import_record(p_import_id, v_from, v_result, v_total, v_ok, v_bad, v_errors, v_sha);
  return jsonb_build_object('ok', v_bad = 0, 'applied', v_applied, 'status', v_result, 'rows_total', v_total,
                            'rows_ok', v_ok, 'rows_error', v_bad, 'errors', v_errors);
end $$;
comment on function public.import_rows(uuid, text[], jsonb, boolean) is
  'P1-T18: checks every CSV row by inserting it as the caller (RLS, guards, constraints) and undoes it all unless p_apply and every row passed; records the outcome in the same transaction.';
revoke all on function public.import_rows(uuid, text[], jsonb, boolean) from public, anon;
grant execute on function public.import_rows(uuid, text[], jsonb, boolean) to authenticated;

-- ---- people_costs for HR (user decision, 2026-12-23; spec people_costs rls and @finance/hr) -----------------
drop policy people_costs_select on public.people_costs;
create policy people_costs_select on public.people_costs for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'finance', 'hr'));
drop policy people_costs_insert on public.people_costs;
create policy people_costs_insert on public.people_costs for insert to authenticated
  with check ((select public.my_role()) in ('finance', 'hr'));
drop policy people_costs_update on public.people_costs;
create policy people_costs_update on public.people_costs for update to authenticated
  using ((select public.my_role()) in ('finance', 'hr'))
  with check ((select public.my_role()) in ('finance', 'hr'));

create or replace function private.people_costs_hidden(p_id uuid)
  returns table (monthly_cost bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select pc.monthly_cost
  from public.people_costs pc
  where pc.id = p_id
    and public.my_role() in ('founder', 'business_head', 'finance', 'hr');  -- row (people_costs_select) and column
$$;
comment on view public.people_costs_public is
  'people_costs with monthly_cost for the Founder, Business Head, Finance and HR (user decision 2026-12-23). docs/04 §6.';

comment on column public.people_costs.person_id is 'Person [filled by: finance, hr]';
comment on column public.people_costs.monthly_cost is 'Fully loaded monthly cost in paise [filled by: finance, hr] [restricted personal data]';
comment on column public.people_costs.effective_from is 'Start of this cost [filled by: finance, hr]';
