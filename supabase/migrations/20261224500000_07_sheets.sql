-- P1-T22: each person's Google Sheet for daily work (docs/02 F28, docs/08 "Google Sheets", docs/09 §8
-- step ⑤). The database stays the source of truth: the sheet is read into it, checked, then used.
--
-- Contents
--   A. New columns (spec first, G-03): work_sheets.make_requested_at, sync_failures, row_id_col;
--      work_sheet_columns.sheet_col. Their select grant and work_sheets_public.
--   B. Schema sheets (owner only): helpers, the template for a role, the cell checks, the column set a
--      choice gives, sheets.start (the sheet record and its columns), sheets.request_make.
--   C. Triggers:
--        sheets_joiner_step           (BEFORE, every writer) step ⑤'s link and columns are checked;
--        sheets_joiner_created        (AFTER, Create) the sheet record is made from step ⑤;
--        work_sheets_10_guard         (BEFORE, API callers) the @sys columns are the database's;
--        work_sheet_columns_10_guard  (BEFORE, API callers) HR's "Add a column" and "turn off".
--   D. The panel's RPCs (signed in): make_work_sheet (the joiner's "Create my Google Sheet", or HR for
--      them), start_work_sheet (HR adds a sheet later from the progress view).
--   E. The edge functions' RPCs (service_role only): sheets_credentials (the service account key from
--      Vault), sheets_make_queue, sheets_make_done, sheets_sync_queue, sheets_ingest, sheets_sync_failed,
--      sheets_archived. sheets_ingest checks every cell, upserts work_sheet_rows and fills the daily
--      updates. It stamps submitted_at with its own time, never a time read from a sheet cell (P1-T15
--      security L-2), and computes is_late from that time itself (the trigger's D3 does not run for the
--      owner).
--   F. private.call_edge_function: the two sheet functions join the allowlist (P1-T07's signature,
--      unchanged); pg_cron kiganto-sync-sheets every 15 minutes (settings.sheet_sync_minutes).
--   G. Alert rules work_sheet_not_made, work_sheet_sync_failed, work_sheet_rows_invalid (P1-T13 engine).
--
-- Round 2 (P1-T22-security.md, P1-T22-qa.md): one Google file per sheet record (unique index, refused in
-- check_choice, sheets.start, sheets_make_done, sheets_make_started; H-1); the make queue claims its jobs
-- (make_claimed_at) and a created file is kept at once (sheets_make_started; M-2); rows that leave the
-- sheet are marked removed and their days filled again (M-1, QA-4); who may open a sheet follows people
-- (trigger sheets_people_access, access_changed_at, sheets_access_done; M-3) on allowed domains only
-- (L-1); a red cell keeps what was typed (QA-2); step ⑤ is made to fit a new role or department (QA-3);
-- HR's column keys are the database's (L-5).
--
-- Never: no function here deletes a row of any table, and the edge functions never send a delete to
-- Google (a row, a column or a file). A turned-off column is archived; its old values stay on the rows.
-- Nothing here reads or writes a password or token; the service account key stays in Vault
-- (kiganto_google_sheets_sa) and is handed only to service_role.

-- =====================================================================================================
-- A. New columns
-- =====================================================================================================
alter table public.work_sheets add column if not exists make_requested_at timestamptz;
alter table public.work_sheets add column if not exists sync_failures int not null default 0;
alter table public.work_sheets add column if not exists row_id_col int;
alter table public.work_sheet_columns add column if not exists sheet_col int;
comment on column public.work_sheets.make_requested_at is 'When making or linking the sheet was asked for (HR''s Create, the joiner''s click, HR from the progress view); sheets-make picks it up [filled by: sys]';
comment on column public.work_sheets.sync_failures is 'Failed reads in a row; work_sheet_sync_failed fires at 3 (alert rule param runs) [filled by: sys]';
comment on column public.work_sheets.row_id_col is 'Column number (A = 1) of the hidden row id column in the Google Sheet [filled by: sys]';
comment on column public.work_sheet_columns.sheet_col is 'Column number (A = 1) in the Google Sheet; empty until the next run writes the column [filled by: sys]';
-- Round 2 (security M-2, M-3): the make lease and the access to move.
alter table public.work_sheets add column if not exists make_claimed_at timestamptz;
alter table public.work_sheets add column if not exists access_changed_at timestamptz;
comment on column public.work_sheets.make_claimed_at is 'When a sheets-make run took the make (a 10-minute lease, so two runs never make the same sheet twice) [filled by: sys]';
comment on column public.work_sheets.access_changed_at is 'When who may open the sheet changed (manager, HR, work email, exit); the next sync-sheets run moves the Google permissions [filled by: sys]';
-- Round 2 (QA-4, security M-1; QA-2): rows that leave the sheet are marked, and a red cell keeps what was typed.
comment on column public.work_sheet_rows.status is 'ok, invalid, or removed (not in the sheet at the last read; kept, never deleted, and no longer counted) [filled by: sys]';
comment on column public.work_sheet_rows.errors is '[{column key, message, raw: the text as typed, 60 characters at most}] shown as red cells to the person and HR [filled by: sys]';
-- Round 2 (security H-1): one Google file belongs to one person's sheet, archived sheets included, so a
-- colleague's sheet is never shared with someone else or read into their record.
create unique index if not exists work_sheets_google_file_id_key on public.work_sheets (google_file_id)
  where google_file_id is not null;
alter table public.work_sheets add constraint work_sheets_sync_failures_check check (sync_failures >= 0);
alter table public.work_sheets add constraint work_sheets_row_id_col_check check (row_id_col is null or row_id_col between 1 and 18278);
alter table public.work_sheet_columns add constraint work_sheet_columns_sheet_col_check check (sheet_col is null or sheet_col between 1 and 18278);

grant select (make_requested_at, sync_failures, row_id_col, make_claimed_at, access_changed_at) on public.work_sheets to authenticated;

create or replace view public.work_sheets_public with (security_invoker = true) as
select ws.id, ws.person_id, ws.template_id, ws.setup_by, ws.status, h.google_file_id, h.url, ws.linked_existing,
       ws.made_by, ws.made_at, ws.header_locked, ws.last_synced_at, ws.last_sync_error, ws.rows_synced,
       ws.rows_invalid, ws.created_at, ws.created_by, ws.updated_at, ws.updated_by,
       ws.make_requested_at, ws.sync_failures, ws.row_id_col
from public.work_sheets ws
left join lateral private.work_sheets_hidden(ws.id) h on true;
comment on view public.work_sheets_public is
  'work_sheets with the sheet link for the person, their line, HR, Founder, BH (not the Portal Admin).';
revoke all on public.work_sheets_public from public, anon, authenticated;
grant select on public.work_sheets_public to authenticated;

-- =====================================================================================================
-- B. Schema sheets
-- =====================================================================================================
create schema if not exists sheets;
comment on schema sheets is 'P1-T22: the per-person Google Sheet (F28). Owner only; not exposed through the Data API.';
revoke all on schema sheets from public;

-- The template for a role and department: the department's own, else the role's general one.
create or replace function sheets.template_for(p_role public.app_role, p_department uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id from public.sheet_templates t
  where t.active and t.role = p_role and (t.department_id = p_department or t.department_id is null)
  order by (t.department_id is null), t.created_at, t.id
  limit 1;
$$;

-- A Google Sheets link's file id, or null when it is not one (docs/09 §8: "a link must be a Google Sheets
-- link").
create or replace function sheets.file_id_of(p_link text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select (regexp_match(btrim(coalesce(p_link, '')),
                       '^https://docs\.google\.com/spreadsheets/d/([A-Za-z0-9_-]{20,120})(/[^[:space:]]*)?([?#][^[:space:]]*)?$'))[1];
$$;

-- Round 2 (security H-1): a Google file already on a sheet record (any person's, archived ones included),
-- other than p_except.
create or replace function sheets.file_in_use(p_file text, p_except uuid default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_file is not null
     and exists (select 1 from public.work_sheets w where w.google_file_id = p_file and w.id is distinct from p_except);
$$;

-- Round 2 (QA-3): step ⑤'s choice made fit a template after the role or department changed. The column
-- keys the template does not have, or has as required, leave the "off" list (so its required columns are
-- back on); a column of HR's own whose name the template already uses becomes "<name> (own)" (dropped if
-- that is taken too). Anything else is kept as it is for check_choice to judge.
create or replace function sheets.clean_choice(p_template uuid, p_columns jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_off jsonb;
  v_custom jsonb := '[]';
  v_labels text[];
  v_label text;
  c jsonb;
begin
  if p_columns is null or jsonb_typeof(p_columns) <> 'object' or p_template is null then
    return p_columns;
  end if;
  if jsonb_typeof(p_columns -> 'off') = 'array' then
    select coalesce(jsonb_agg(e), '[]') into v_off
    from jsonb_array_elements(p_columns -> 'off') e
    where jsonb_typeof(e) = 'string'
      and exists (select 1 from public.sheet_template_columns tc
                  where tc.template_id = p_template and tc.col_key = e #>> '{}' and not tc.required);
  end if;
  select coalesce(array_agg(lower(btrim(tc.label))), '{}') into v_labels
  from public.sheet_template_columns tc
  where tc.template_id = p_template
    and not (tc.col_key = any (array(select jsonb_array_elements_text(coalesce(v_off, '[]')))));
  if jsonb_typeof(p_columns -> 'custom') = 'array' then
    for c in select e from jsonb_array_elements(p_columns -> 'custom') e loop
      if jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'label') = 'string' then
        v_label := btrim(c ->> 'label');
        if lower(v_label) = any (v_labels) then
          v_label := left(v_label, 54) || ' (own)';
          if lower(v_label) = any (v_labels) then
            continue;
          end if;
          c := c || jsonb_build_object('label', v_label);
        end if;
        v_labels := v_labels || lower(v_label);
      end if;
      v_custom := v_custom || jsonb_build_array(c);
    end loop;
  end if;
  return p_columns - 'off' - 'custom'
         || case when p_columns ? 'off' then jsonb_build_object('off', coalesce(v_off, '[]')) else '{}' end
         || case when p_columns ? 'custom' then jsonb_build_object('custom', v_custom) else '{}' end;
end $$;

-- Who reads a person's sheet in Google: their manager and HR, with access, on an allowed company domain
-- (round 2, security L-1: setup.domain_allowed, P1-T21's work email check). Lower case, sorted.
create or replace function sheets.readers_of(p_person uuid) returns text[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array(
    select distinct lower(x.work_email::text) from public.people x
    join public.people p on p.id = p_person
    where x.work_email is not null and x.id <> p.id and auth_hooks.person_has_access(x.id)
      and (x.id = p.manager_id or x.role = 'hr') and setup.domain_allowed(x.work_email::text)
    order by 1);
$$;

-- The person's own address when they may write to their sheet (access, allowed domain), else null.
create or replace function sheets.writer_of(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select lower(p.work_email::text) from public.people p
  where p.id = p_person and p.work_email is not null and p.employment_status <> 'exited'
    and auth_hooks.person_has_access(p.id) and setup.domain_allowed(p.work_email::text);
$$;

-- The brands and projects a person works on: the Brand or project list (spec sheet_template_columns.options).
create or replace function sheets.choices(p_person uuid)
  returns table (kind text, id uuid, name text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select x.kind, x.id, x.name from (
    select distinct 'brand'::text as kind, b.id, b.name
    from public.brands b
    where b.account_manager_id = p_person
       or exists (select 1 from public.brand_members m
                  where m.brand_id = b.id and m.person_id = p_person
                    and (m.to_date is null or m.to_date >= work.local_date(now())))
    union
    select distinct 'project', pr.id, pr.name
    from public.projects pr
    where pr.owner_id = p_person
       or exists (select 1 from public.project_members m where m.project_id = pr.id and m.person_id = p_person)
  ) x
  where btrim(coalesce(x.name, '')) <> ''
  order by x.kind, lower(x.name), x.id
  limit 500;
$$;

-- A number as typed in a sheet: digits with an optional decimal part, thousands separators in Indian
-- (1,25,000) or Western (125,000) grouping. Anything else (4,2k, 12 apples, -5, 1e5) is not a number.
create or replace function sheets.to_number(p_raw text) returns numeric
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when s ~ '^[0-9]{1,15}(\.[0-9]{1,6})?$' then s::numeric
    when s ~ '^[0-9]{1,3}(,[0-9]{3})+(\.[0-9]{1,6})?$' or s ~ '^[0-9]{1,2}(,[0-9]{2})*,[0-9]{3}(\.[0-9]{1,6})?$'
      then replace(s, ',', '')::numeric
  end
  from (select replace(replace(btrim(coalesce(p_raw, '')), ' ', ''), chr(160), '') as s) z;
$$;

-- A date as typed in a sheet: YYYY-MM-DD, or DD/MM/YYYY and DD-MM-YYYY (India). Null when it is not one.
create or replace function sheets.to_date(p_raw text) returns date
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  s text := btrim(coalesce(p_raw, ''));
  m text[];
begin
  if s ~ '^\d{4}-\d{2}-\d{2}$' then
    m := array[substr(s, 9, 2), substr(s, 6, 2), substr(s, 1, 4)];
  elsif s ~ '^\d{1,2}[/-]\d{1,2}[/-]\d{4}$' then
    m := regexp_split_to_array(s, '[/-]');
  else
    return null;
  end if;
  return make_date(m[3]::int, m[2]::int, m[1]::int);
exception when others then
  return null;
end $$;

-- One cell checked against its column (docs/02 F28 "checks every cell against its column type and
-- required"). Returns the value to keep (money in paise, numbers as numbers, dates as YYYY-MM-DD, yes/no
-- as booleans, list values as the list's own spelling) or the message shown red to the person and HR.
-- The messages are fixed text: never the cell's value.
create or replace function sheets.check_cell(p_type public.sheet_column_type, p_required boolean, p_options text[],
                                             p_maps_to text, p_raw text, p_today date,
                                             p_choices text[] default null)
  returns table (value jsonb, error text)
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  s text := btrim(coalesce(p_raw, ''));
  n numeric;
  d date;
  v_list text[] := case when p_maps_to = 'daily_update_items.brand_id' then p_choices else p_options end;
  v_hit text;
begin
  if s = '' then
    return query select null::jsonb, case when p_required then 'Required: fill in this cell' end;
    return;
  end if;
  case p_type
    when 'text' then
      if length(s) > 2000 then
        return query select null::jsonb, 'Too long: 2,000 characters at most';
      else
        return query select to_jsonb(s), null::text;
      end if;
    when 'number' then
      n := sheets.to_number(s);
      if n is null then
        return query select null::jsonb, 'Not a number: write digits only, for example 12 or 7.5';
      elsif n <> round(n, 2) then
        return query select null::jsonb, 'Use at most 2 decimals';
      elsif n > 1000000000 then
        return query select null::jsonb, 'Too large';
      elsif p_maps_to = 'daily_update_items.hours' and n > 24 then
        return query select null::jsonb, 'Hours must be 24 or less';
      else
        return query select to_jsonb(n), null::text;
      end if;
    when 'money' then
      n := sheets.to_number(regexp_replace(s, '^(₹|rs\.?|inr)\s*', '', 'i'));
      if n is null then
        return query select null::jsonb, 'Not an amount in rupees: write digits, for example 4200 or 4,200';
      elsif n <> round(n, 2) then
        return query select null::jsonb, 'Use at most 2 decimals (paise)';
      elsif n > 10000000000 then
        return query select null::jsonb, 'Too large';
      else
        -- G-08: rupees in the sheet, bigint paise here; numeric maths, never a float.
        return query select to_jsonb((n * 100)::bigint), null::text;
      end if;
    when 'date' then
      d := sheets.to_date(s);
      if d is null then
        return query select null::jsonb, 'Not a date: write it as YYYY-MM-DD';
      elsif d > p_today then
        return query select null::jsonb, 'The date is after today';
      elsif d < date '2020-01-01' then
        return query select null::jsonb, 'The date is too far back';
      else
        return query select to_jsonb(d::text), null::text;
      end if;
    when 'yes_no' then
      if lower(s) in ('yes', 'y', 'true', '1') then
        return query select 'true'::jsonb, null::text;
      elsif lower(s) in ('no', 'n', 'false', '0') then
        return query select 'false'::jsonb, null::text;
      else
        return query select null::jsonb, 'Write yes or no';
      end if;
    when 'list' then
      if coalesce(cardinality(v_list), 0) = 0 then
        if p_maps_to = 'daily_update_items.brand_id' then
          return query select null::jsonb, 'You have no brands or projects yet: ask your manager';
        elsif length(s) > 200 then
          return query select null::jsonb, 'Too long: 200 characters at most';
        else
          return query select to_jsonb(s), null::text;
        end if;
        return;
      end if;
      select o into v_hit from unnest(v_list) o where lower(btrim(o)) = lower(s) limit 1;
      if v_hit is null then
        return query select null::jsonb, 'Pick one of the list';
      else
        return query select to_jsonb(v_hit), null::text;
      end if;
  end case;
end $$;

-- Step ⑤'s choice, checked (docs/09 §8 step ⑤ checks: a link is a Google Sheets link; required columns
-- cannot be turned off; column names are unique). p_columns: {"off": [template col_key, ...],
-- "custom": [{"label", "col_type", "required", "options"}]}. Raises 22023 with a plain sentence.
create or replace function sheets.check_choice(p_template uuid, p_link text, p_columns jsonb) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_off text[];
  c jsonb;
  v_labels text[] := '{}';
  v_label text;
  v_type text;
  v_bad text;
begin
  if p_link is not null and btrim(p_link) <> '' and sheets.file_id_of(p_link) is null then
    raise exception using errcode = '22023', message = 'The link must be a Google Sheets link (https://docs.google.com/spreadsheets/d/...)';
  end if;
  -- Round 2 (security H-1): never a file another person's sheet already uses.
  if sheets.file_in_use(sheets.file_id_of(p_link)) then
    raise exception using errcode = '22023', message = 'This Google Sheet is already someone''s sheet in Kiganto OS: link another one';
  end if;
  if p_columns is null then
    return;
  end if;
  if jsonb_typeof(p_columns) <> 'object' or pg_column_size(p_columns) > 16384
     or exists (select 1 from jsonb_object_keys(p_columns) k where k not in ('off', 'custom'))
     or (p_columns ? 'off' and jsonb_typeof(p_columns -> 'off') <> 'array')
     or (p_columns ? 'custom' and jsonb_typeof(p_columns -> 'custom') <> 'array') then
    raise exception using errcode = '22023', message = 'The sheet columns are not in the expected form';
  end if;
  select coalesce(array_agg(x), '{}') into v_off from jsonb_array_elements_text(coalesce(p_columns -> 'off', '[]')) x;
  select k into v_bad from unnest(v_off) k
  where not exists (select 1 from public.sheet_template_columns tc where tc.template_id = p_template and tc.col_key = k)
     or exists (select 1 from public.sheet_template_columns tc where tc.template_id = p_template and tc.col_key = k and tc.required)
  limit 1;
  if v_bad is not null then
    raise exception using errcode = '22023', message = 'Required columns cannot be turned off';
  end if;
  select coalesce(array_agg(lower(btrim(tc.label))), '{}') into v_labels
  from public.sheet_template_columns tc where tc.template_id = p_template and not (tc.col_key = any (v_off));
  if jsonb_array_length(coalesce(p_columns -> 'custom', '[]')) > 20 then
    raise exception using errcode = '22023', message = 'Add at most 20 columns of your own';
  end if;
  for c in select e from jsonb_array_elements(coalesce(p_columns -> 'custom', '[]')) e loop
    if jsonb_typeof(c) <> 'object'
       or exists (select 1 from jsonb_object_keys(c) k where k not in ('label', 'col_type', 'required', 'options')) then
      raise exception using errcode = '22023', message = 'A column of your own is not in the expected form';
    end if;
    v_label := btrim(coalesce(c ->> 'label', ''));
    v_type := c ->> 'col_type';
    if length(v_label) not between 1 and 60 or lower(v_label) = '_row_id' then
      raise exception using errcode = '22023', message = 'Give each column a name of 1 to 60 characters';
    end if;
    if lower(v_label) = any (v_labels) then
      raise exception using errcode = '22023', message = 'Column names must be unique';
    end if;
    v_labels := v_labels || lower(v_label);
    if v_type is null or not (v_type = any (enum_range(null::public.sheet_column_type)::text[])) then
      raise exception using errcode = '22023', message = 'Pick a type for each column of your own';
    end if;
    if c ? 'required' and jsonb_typeof(c -> 'required') <> 'boolean' then
      raise exception using errcode = '22023', message = 'A column of your own is not in the expected form';
    end if;
    if v_type = 'list' and (jsonb_typeof(c -> 'options') is distinct from 'array'
                            or jsonb_array_length(c -> 'options') not between 1 and 50
                            or exists (select 1 from jsonb_array_elements(c -> 'options') o
                                       where jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 60)) then
      raise exception using errcode = '22023', message = 'A list column needs 1 to 50 choices of up to 60 characters';
    end if;
  end loop;
end $$;

-- The columns a template and a choice give, in order: the template's columns that stay on, then HR's own.
create or replace function sheets.columns_from(p_template uuid, p_columns jsonb)
  returns table (col_key text, label text, col_type public.sheet_column_type, required boolean, options text[],
                 maps_to text, source text, col_order int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with off as (
    select x from jsonb_array_elements_text(case when jsonb_typeof(p_columns -> 'off') = 'array' then p_columns -> 'off' else '[]' end) x
  ), tpl as (
    select tc.col_key, tc.label, tc.col_type, tc.required, tc.options, tc.maps_to, 'template'::text as source,
           row_number() over (order by tc.col_order, tc.col_key)::int as n
    from public.sheet_template_columns tc
    where tc.template_id = p_template and (tc.required or tc.col_key not in (select x from off))
  ), own as (
    select 'c_' || e.n::text as col_key, left(btrim(e.c ->> 'label'), 60) as label,
           (e.c ->> 'col_type')::public.sheet_column_type as col_type,
           coalesce((e.c ->> 'required')::boolean, false) as required,
           case when e.c ->> 'col_type' = 'list'
                then array(select btrim(o) from jsonb_array_elements_text(e.c -> 'options') o) end as options,
           null::text as maps_to, 'custom'::text as source, e.n::int as n
    from jsonb_array_elements(case when jsonb_typeof(p_columns -> 'custom') = 'array' then p_columns -> 'custom' else '[]' end)
         with ordinality e(c, n)
  )
  select col_key, label, col_type, required, options, maps_to, source, n from tpl
  union all
  select col_key, label, col_type, required, options, maps_to, source, (select count(*) from tpl)::int + n from own
  order by 8;
$$;

-- Asks sheets-make to make (or link) the sheet: the request is recorded on the sheet, then the function
-- is called through pg_net (nothing is sent without the Vault secrets; the 15-minute run picks it up
-- either way).
create or replace function sheets.request_make(p_work_sheet uuid, p_actor uuid) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_at timestamptz;
begin
  update public.work_sheets
     set make_requested_at = coalesce(make_requested_at, now()), made_by = coalesce(made_by, p_actor)
   where id = p_work_sheet and status = 'pending'
  returning make_requested_at into v_at;
  if v_at is not null then
    perform private.call_edge_function('sheets-make');
  end if;
  return v_at;
end $$;

-- The sheet record and its columns for a person (docs/02 F28 "Making it"). setup_by none makes nothing.
-- HR, now: the make is asked for at once. The joiner: a "Create my Google Sheet" get-started step.
-- A link: the record keeps the file id; sheets-make adds the missing columns at the right end.
create or replace function sheets.start(p_person uuid, p_setup_by public.sheet_setup_by, p_template uuid,
                                        p_link text, p_columns jsonb, p_actor uuid)
  returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.people;
  v_template uuid;
  v_file text := sheets.file_id_of(p_link);
  v_ws uuid;
  v_columns jsonb;
begin
  select * into p from public.people x where x.id = p_person;
  if p.id is null or p.employment_status = 'exited' or coalesce(p_setup_by, 'none') = 'none' then
    return null;
  end if;
  v_template := coalesce(p_template, sheets.template_for(p.role, p.department_id));
  if v_template is null then
    return null;  -- no template for this role: the panel says so and offers no sheet
  end if;
  -- Round 2 (QA-3): keys left from another role or department never stop Create (or the approval).
  v_columns := sheets.clean_choice(v_template, p_columns);
  -- Round 2 (security H-1): a linked file that another person's sheet uses is refused here (check_choice).
  perform sheets.check_choice(v_template, p_link, v_columns);
  insert into public.work_sheets (person_id, template_id, setup_by, status, linked_existing, google_file_id, url)
  values (p.id, v_template, p_setup_by, 'pending', v_file is not null, v_file,
          case when v_file is not null then 'https://docs.google.com/spreadsheets/d/' || v_file || '/edit' end)
  on conflict (person_id) where status <> 'archived' do nothing
  returning id into v_ws;
  if v_ws is null then
    return null;  -- the person already has a sheet
  end if;
  insert into public.work_sheet_columns (work_sheet_id, col_key, label, col_type, required, options, maps_to, source,
                                         col_order, added_by)
  select v_ws, c.col_key, c.label, c.col_type, c.required, c.options, c.maps_to, c.source, c.col_order,
         case when c.source = 'custom' then p_actor end
  from sheets.columns_from(v_template, v_columns) c;
  if p_setup_by = 'hr' then
    perform sheets.request_make(v_ws, p_actor);
  else
    insert into public.person_setup_steps (person_id, step_code, label, link_path, required, due_on)
    values (p.id, 'google_sheet', 'Create my Google Sheet', '/', false,
            work.add_working_days(greatest(coalesce(p.joined_on, work.local_date(now())), work.local_date(now())), 1, p.id))
    on conflict (person_id, step_code) do nothing;
  end if;
  return v_ws;
end $$;

-- =====================================================================================================
-- C. Triggers
-- =====================================================================================================
-- Step ⑤ on the joiner sheet, for every writer: the link and the columns are checked when they change.
create or replace function sheets.before_joiner_setup_sheet() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_template uuid;
begin
  if tg_op = 'INSERT' or (new.sheet_link, new.sheet_columns, new.sheet_template_id, new.role, new.department_id)
                         is distinct from (old.sheet_link, old.sheet_columns, old.sheet_template_id, old.role,
                                           old.department_id) then
    new.sheet_link := nullif(btrim(coalesce(new.sheet_link, '')), '');
    if new.sheet_template_id is not null
       and not exists (select 1 from public.sheet_templates t where t.id = new.sheet_template_id and t.active) then
      raise exception using errcode = '22023', message = 'Pick a sheet template that is in use';
    end if;
    v_template := coalesce(new.sheet_template_id, sheets.template_for(new.role, new.department_id));
    -- Round 2 (QA-3): the role, department or template changed under a saved step ⑤: the choice is made
    -- to fit the new template (keys it lacks dropped, its required columns back on, a clashing name of
    -- HR's own renamed), so Create and the approval never fail on keys of the old template.
    if tg_op = 'UPDATE' and new.sheet_columns is not distinct from old.sheet_columns
       and (new.role, new.department_id, new.sheet_template_id)
           is distinct from (old.role, old.department_id, old.sheet_template_id) then
      new.sheet_columns := sheets.clean_choice(v_template, new.sheet_columns);
    end if;
    -- An unchanged link is not refused again (a sheet can only collide with itself after Create).
    perform sheets.check_choice(v_template,
                                case when tg_op = 'INSERT' or new.sheet_link is distinct from old.sheet_link
                                     then new.sheet_link end,
                                new.sheet_columns);
  end if;
  return new;
end $$;
create trigger sheets_joiner_step before insert or update on public.joiner_setups
  for each row execute function sheets.before_joiner_setup_sheet();

-- Create (the joiner sheet gets its person): the Google Sheet record from step ⑤ (docs/09 §8 "What
-- Create does" 4). Keyed on person_id, so it holds whatever path P1-T21's Create takes.
create or replace function sheets.after_joiner_created() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- made_by: the HR person who filled the sheet (created_by), also when the Business Head or Founder
  -- approves it (P1-T21 round 2, approval first) and so sets person_id.
  perform sheets.start(new.person_id, coalesce(new.sheet_setup_by, 'hr'), new.sheet_template_id, new.sheet_link,
                       new.sheet_columns, coalesce(new.created_by, public.current_person_id(), new.updated_by));
  return null;
end $$;
create trigger sheets_joiner_created after update of person_id on public.joiner_setups
  for each row when (old.person_id is null and new.person_id is not null)
  execute function sheets.after_joiner_created();

-- work_sheets for API callers (HR, by RLS): every @sys column is the database's. HR may change who makes
-- the sheet (none clears work_sheet_not_made), the template and the linked flag of a sheet not made yet.
create or replace function private.guard_work_sheets() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.google_file_id := null; new.url := null; new.made_by := null; new.made_at := null;
    new.header_locked := true; new.last_synced_at := null; new.last_sync_error := null; new.rows_synced := 0;
    new.rows_invalid := 0; new.make_requested_at := null; new.sync_failures := 0; new.row_id_col := null;
    new.linked_existing := false; new.make_claimed_at := null; new.access_changed_at := null;
    return new;
  end if;
  new.person_id := old.person_id; new.status := old.status; new.google_file_id := old.google_file_id;
  new.url := old.url; new.made_by := old.made_by; new.made_at := old.made_at; new.header_locked := old.header_locked;
  new.last_synced_at := old.last_synced_at; new.last_sync_error := old.last_sync_error;
  new.rows_synced := old.rows_synced; new.rows_invalid := old.rows_invalid;
  new.make_requested_at := old.make_requested_at; new.sync_failures := old.sync_failures;
  new.row_id_col := old.row_id_col; new.linked_existing := old.linked_existing;
  new.make_claimed_at := old.make_claimed_at; new.access_changed_at := old.access_changed_at;
  if old.status <> 'pending' then
    new.template_id := old.template_id;
  end if;
  return new;
end $$;
create trigger work_sheets_10_guard before insert or update on public.work_sheets
  for each row execute function private.guard_work_sheets();

-- work_sheet_columns for API callers (HR): "Add a column" adds a custom column at the end (the next run
-- writes it to the sheet); "turn off" archives it, never a required template column. The key, type,
-- target (maps_to), order and place in the sheet are the database's.
create or replace function private.guard_work_sheet_columns() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  new.label := btrim(coalesce(new.label, ''));
  if length(new.label) not between 1 and 60 or lower(new.label) = '_row_id' then
    raise exception using errcode = '22023', message = 'Give the column a name of 1 to 60 characters';
  end if;
  if tg_op = 'UPDATE' then
    new.work_sheet_id := old.work_sheet_id; new.col_key := old.col_key; new.col_type := old.col_type;
    new.maps_to := old.maps_to; new.source := old.source; new.col_order := old.col_order;
    new.sheet_col := old.sheet_col; new.added_by := old.added_by;
    if old.source = 'template' then
      new.required := old.required;
    end if;
    if new.archived_at is not null and old.archived_at is null and old.required and old.source = 'template' then
      raise exception using errcode = '22023', message = 'Required columns stay on';
    end if;
    if new.archived_at is distinct from old.archived_at then
      new.archived_at := case when new.archived_at is null then null else now() end;
    end if;
  else
    select count(*)::int, coalesce(max(c.col_order), 0) + 1 into v_n, new.col_order
    from public.work_sheet_columns c where c.work_sheet_id = new.work_sheet_id;
    if v_n >= 60 then
      raise exception using errcode = '22023', message = 'A sheet has at most 60 columns';
    end if;
    new.source := 'custom'; new.added_by := public.current_person_id(); new.maps_to := null;
    new.sheet_col := null; new.archived_at := null;
    -- Round 2 (security L-5): the key is always the database's, c_<order>, so a column of HR's own never
    -- takes a key the daily update reads by name (hours, work, brand, blockers, ...).
    new.col_key := 'c_' || new.col_order::text;
    if exists (select 1 from public.work_sheet_columns c where c.work_sheet_id = new.work_sheet_id and c.col_key = new.col_key) then
      new.col_key := new.col_key || '_' || v_n::text;
    end if;
  end if;
  if new.col_type = 'list' then
    new.options := array(select left(btrim(o), 60) from unnest(coalesce(new.options, '{}')) o where btrim(o) <> '' limit 50);
    if cardinality(new.options) = 0 and new.maps_to is distinct from 'daily_update_items.brand_id' then
      raise exception using errcode = '22023', message = 'A list column needs at least one choice';
    end if;
  else
    new.options := null;
  end if;
  if new.archived_at is null and exists (
       select 1 from public.work_sheet_columns c
       where c.work_sheet_id = new.work_sheet_id and c.id is distinct from new.id and c.archived_at is null
         and lower(c.label) = lower(new.label)) then
    raise exception using errcode = '22023', message = 'Column names must be unique';
  end if;
  return new;
end $$;
create trigger work_sheet_columns_10_guard before insert or update on public.work_sheet_columns
  for each row execute function private.guard_work_sheet_columns();

revoke all on function sheets.before_joiner_setup_sheet(), sheets.after_joiner_created(),
  private.guard_work_sheets(), private.guard_work_sheet_columns()
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- D. The panel's RPCs
-- =====================================================================================================
-- "Create my Google Sheet" (the joiner, one click), or HR making it for them while it waits (docs/09 §8
-- progress view). Returns the time the make was asked for.
create or replace function public.make_work_sheet(p_person_id uuid default null) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_person uuid := coalesce(p_person_id, me);
  ws public.work_sheets;
begin
  if me is null then
    raise exception using errcode = '42501', message = 'Sign in to make your Google Sheet';
  end if;
  select * into ws from public.work_sheets x where x.person_id = v_person and x.status <> 'archived';
  if ws.id is null or not ((v_person = me and ws.setup_by = 'joiner') or public.my_role() = 'hr') then
    raise exception using errcode = '42501', message = 'There is no Google Sheet waiting to be made here';
  end if;
  if ws.status <> 'pending' then
    raise exception using errcode = '22023', message = 'This Google Sheet is already made';
  end if;
  return sheets.request_make(ws.id, me);
end $$;
comment on function public.make_work_sheet(uuid) is
  'P1-T22 (F28): the joiner''s "Create my Google Sheet", or HR for them: asks sheets-make to make the pending sheet.';

-- HR adds a sheet later from the person's progress view (docs/02 F28 trigger).
create or replace function public.start_work_sheet(p_person_id uuid, p_setup_by public.sheet_setup_by,
                                                   p_template_id uuid default null, p_link text default null,
                                                   p_columns jsonb default null)
  returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_ws uuid;
begin
  if me is null or public.my_role() is distinct from 'hr' then
    raise exception using errcode = '42501', message = 'Only HR adds a Google Sheet for someone';
  end if;
  if p_setup_by is null or p_setup_by = 'none' then
    raise exception using errcode = '22023', message = 'Pick who makes the sheet: HR now or the person';
  end if;
  if exists (select 1 from public.work_sheets x where x.person_id = p_person_id and x.status <> 'archived') then
    raise exception using errcode = '22023', message = 'This person already has a Google Sheet';
  end if;
  if not exists (select 1 from public.people x where x.id = p_person_id and x.employment_status <> 'exited') then
    raise exception using errcode = '42501', message = 'This person cannot get a Google Sheet';
  end if;
  v_ws := sheets.start(p_person_id, p_setup_by, p_template_id, p_link, p_columns, me);
  if v_ws is null then
    raise exception using errcode = '22023', message = 'There is no sheet template for this person''s role';
  end if;
  return v_ws;
end $$;
comment on function public.start_work_sheet(uuid, public.sheet_setup_by, uuid, text, jsonb) is
  'P1-T22 (F28): HR adds a Google Sheet for a person later, from the progress view.';

revoke all on function public.make_work_sheet(uuid),
  public.start_work_sheet(uuid, public.sheet_setup_by, uuid, text, jsonb) from public, anon;
grant execute on function public.make_work_sheet(uuid),
  public.start_work_sheet(uuid, public.sheet_setup_by, uuid, text, jsonb) to authenticated;

-- =====================================================================================================
-- E. The edge functions' RPCs (service_role only)
-- =====================================================================================================
-- The service account key, from Vault (docs/08: "Its key is in Vault and is never in web/"). The Vault
-- secret kiganto_google_sheets_sa holds the JSON key Google gives; only client_email and private_key
-- leave the database, and only to service_role. Null when it is not set (the functions then call nothing).
create or replace function public.sheets_credentials() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v text;
  j jsonb;
begin
  select ds.decrypted_secret into v from vault.decrypted_secrets ds where ds.name = 'kiganto_google_sheets_sa';
  if v is null then
    return null;
  end if;
  begin
    j := v::jsonb;
  exception when others then
    return null;
  end;
  if jsonb_typeof(j -> 'client_email') <> 'string' or jsonb_typeof(j -> 'private_key') <> 'string' then
    return null;
  end if;
  return jsonb_build_object('client_email', j ->> 'client_email', 'private_key', j ->> 'private_key');
end $$;
comment on function public.sheets_credentials() is
  'P1-T22: the Google service account (client_email, private_key) from the Vault secret kiganto_google_sheets_sa, for sheets-make and sync-sheets. service_role only; null when not set.';

-- A sheet's columns as the functions need them.
create or replace function sheets.columns_json(p_work_sheet uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'col_key', c.col_key, 'label', c.label, 'col_type', c.col_type, 'required', c.required,
           'options', to_jsonb(c.options), 'maps_to', c.maps_to, 'sheet_col', c.sheet_col,
           'archived', c.archived_at is not null) order by c.col_order, c.col_key), '[]'::jsonb)
  from public.work_sheet_columns c where c.work_sheet_id = p_work_sheet;
$$;

-- The folder setting (Q-42): a Drive folder id once the Portal Admin sets it; the default text is a name,
-- not an id, so nothing is made until it is set. TODO(Q-42): shared drive and folder.
create or replace function sheets.folder_id() returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when jsonb_typeof(s.value) = 'string' and (s.value #>> '{}') ~ '^[A-Za-z0-9_-]{10,120}$'
              then s.value #>> '{}' end
  from public.settings s where s.key = 'people_sheets_folder';
$$;

-- Sheets asked for and not made yet, with what sheets-make needs: the name, who it is shared with (the
-- person writes; their manager and HR read; only addresses on an allowed company domain, round 2 security
-- L-1), the columns and the person's brands and projects.
-- Round 2 (security M-2): each sheet handed out is claimed (make_claimed_at, a 10-minute lease; the rows
-- are taken with skip locked), so two runs at once (HR's Create and the 15-minute run) never make the
-- same sheet twice; a file the make already created (sheets_make_started) comes back as file_id, so a
-- retry carries on with that file instead of creating another.
create or replace function public.sheets_make_queue(p_limit int default 20) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
begin
  with c as (
    select ws.id from public.work_sheets ws
    join public.people p on p.id = ws.person_id
    where ws.status = 'pending' and ws.make_requested_at is not null and ws.setup_by <> 'none'
      and p.employment_status <> 'exited'
      and (ws.make_claimed_at is null or ws.make_claimed_at < now() - interval '10 minutes')
    order by ws.make_requested_at, ws.id
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update of ws skip locked
  ), u as (
    update public.work_sheets w set make_claimed_at = now() from c where w.id = c.id returning w.id
  )
  select coalesce(array_agg(u.id), '{}') into v_ids from u;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'work_sheet_id', ws.id,
             'requested_at', ws.make_requested_at,
             'title', left(coalesce(nullif(btrim(p.display_name), ''), p.full_name), 80) || ' · Daily work',
             'linked_file_id', case when ws.linked_existing then ws.google_file_id end,
             'file_id', case when not ws.linked_existing then ws.google_file_id end,
             'folder_id', sheets.folder_id(),
             'writer', sheets.writer_of(p.id),
             'readers', to_jsonb(sheets.readers_of(p.id)),
             'columns', sheets.columns_json(ws.id),
             'choices', to_jsonb(array(select c.name from sheets.choices(p.id) c)))
             order by ws.make_requested_at, ws.id), '[]'::jsonb)
    from public.work_sheets ws
    join public.people p on p.id = ws.person_id
    where ws.id = any (v_ids));
end $$;

-- Round 2 (security M-2): sheets-make keeps a new file's id as soon as Drive gives it, before the rest of
-- the make. A later step that fails leaves the id here, and the next run carries on with the same file.
-- 'kept', or 'skipped' (not a pending sheet the system makes), or 'refused' (another file is kept already,
-- or the file is another sheet's: security H-1).
create or replace function public.sheets_make_started(p_work_sheet_id uuid, p_file_id text) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  ws public.work_sheets;
begin
  if coalesce(p_file_id, '') !~ '^[A-Za-z0-9_-]{20,120}$' then
    raise exception using errcode = '22023', message = 'sheets_make_started: a file id is needed';
  end if;
  select * into ws from public.work_sheets x where x.id = p_work_sheet_id for update;
  if ws.id is null or ws.status <> 'pending' or ws.linked_existing then
    return 'skipped';
  end if;
  if ws.google_file_id is not distinct from p_file_id then
    return 'kept';
  end if;
  if ws.google_file_id is not null or sheets.file_in_use(p_file_id, ws.id) then
    return 'refused';
  end if;
  update public.work_sheets set google_file_id = p_file_id where id = ws.id;
  return 'kept';
end $$;

-- sheets-make's answer. A failure keeps the request (the next run tries again, on the file it kept) and
-- counts towards work_sheet_sync_failed. Success: created (or linked), the place of each column, the
-- get-started step ticked, and sheet_ready to the person. The claim is let go either way.
create or replace function public.sheets_make_done(p_work_sheet_id uuid, p_file_id text, p_url text, p_row_id_col int,
                                                   p_columns jsonb, p_error text default null)
  returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  ws public.work_sheets;
begin
  select * into ws from public.work_sheets x where x.id = p_work_sheet_id for update;
  if ws.id is null or ws.status <> 'pending' then
    return 'skipped';
  end if;
  if p_error is not null then
    update public.work_sheets
       set sync_failures = sync_failures + 1, last_sync_error = left('make: ' || p_error, 200), make_claimed_at = null
     where id = ws.id;
    insert into public.sync_runs (provider, job, finished_at, status, rows_in, rows_upserted, error)
    values ('google_sheets', 'sheets-make', now(), 'failed', 0, 0, left(p_error, 200));
    return 'failed';
  end if;
  if coalesce(p_file_id, '') !~ '^[A-Za-z0-9_-]{20,120}$' or p_row_id_col is null
     or coalesce(p_url, '') !~ '^https://docs\.google\.com/spreadsheets/d/' then
    raise exception using errcode = '22023', message = 'sheets_make_done: a file id, link and row id column are needed';
  end if;
  -- Round 2 (security H-1): the file is this sheet's own (the linked or kept one) and no other sheet's.
  if (ws.google_file_id is not null and ws.google_file_id <> p_file_id) or sheets.file_in_use(p_file_id, ws.id) then
    update public.work_sheets
       set sync_failures = sync_failures + 1, last_sync_error = 'make: file_in_use', make_claimed_at = null
     where id = ws.id;
    insert into public.sync_runs (provider, job, finished_at, status, rows_in, rows_upserted, error)
    values ('google_sheets', 'sheets-make', now(), 'failed', 0, 0, 'file_in_use');
    return 'refused';
  end if;
  update public.work_sheets
     set status = case when linked_existing then 'linked' else 'created' end::public.work_sheet_status,
         google_file_id = p_file_id, url = p_url, made_at = now(), row_id_col = p_row_id_col,
         header_locked = true, sync_failures = 0, last_sync_error = null, make_claimed_at = null,
         -- The make shared it with the list read at the claim; a change after that waits for sync-sheets.
         access_changed_at = case when access_changed_at <= make_claimed_at then null else access_changed_at end
   where id = ws.id;
  update public.work_sheet_columns c
     set sheet_col = (e ->> 'sheet_col')::int
    from jsonb_array_elements(coalesce(p_columns, '[]')) e
   where c.work_sheet_id = ws.id and c.id = (e ->> 'id')::uuid and (e ->> 'sheet_col') ~ '^[0-9]{1,5}$';
  update public.person_setup_steps set done_at = now()
   where person_id = ws.person_id and step_code = 'google_sheet' and done_at is null;
  insert into public.sync_runs (provider, job, finished_at, status, rows_in, rows_upserted)
  values ('google_sheets', 'sheets-make', now(), 'ok', 0, 1);
  -- The established writer (P1-T20's setup.tell): in-app, reason owner, also before the first sign-in.
  perform setup.tell(ws.person_id, 'sheet_ready', 'Your Google Sheet is ready',
                     'Fill in one row a day; it counts as your daily update.', '/', null);
  return 'made';
end $$;

-- Sheets to read: made or linked (or failing). Round 2 (security M-3): a sheet whose access changed
-- (access_changed_at, from sheets_people_access) comes with "access": the writer and readers it should
-- have; sync-sheets moves the Google permissions to that set and calls sheets_access_done. Someone who
-- left comes with archive = true and the access of a reader. Access that ended by date (an exit_on that
-- passed since the last read, of the person, their manager or an HR person) changes no row, so it is
-- marked here.
create or replace function public.sheets_sync_queue(p_limit int default 200) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.work_sheets ws set access_changed_at = now()
   where ws.status in ('created', 'linked', 'sync_error') and ws.access_changed_at is null
     and ws.last_synced_at is not null
     and exists (select 1 from public.people p
                 join public.people x on x.id = p.id or x.id = p.manager_id or x.role = 'hr'
                 where p.id = ws.person_id and x.exit_on is not null
                   and ((x.exit_on + 1)::timestamp at time zone work.time_zone()) > ws.last_synced_at
                   and ((x.exit_on + 1)::timestamp at time zone work.time_zone()) <= now());
  return (
    select coalesce(jsonb_agg(j), '[]'::jsonb) from (
      select jsonb_build_object(
        'work_sheet_id', ws.id,
        'file_id', ws.google_file_id,
        'row_id_col', ws.row_id_col,
        'archive', p.employment_status = 'exited',
        'access', case when ws.access_changed_at is not null or p.employment_status = 'exited' then
          jsonb_build_object(
            'changed_at', ws.access_changed_at,
            'writer', w.writer,
            -- Without the right to write (left, or access ended), the person keeps reading their sheet.
            'readers', to_jsonb(array(
               select distinct r from unnest(sheets.readers_of(p.id)
                 || case when w.writer is null and p.work_email is not null and setup.domain_allowed(p.work_email::text)
                         then array[lower(p.work_email::text)] else '{}'::text[] end) r
               order by 1))) end,
        'columns', sheets.columns_json(ws.id),
        'choices', to_jsonb(array(select c.name from sheets.choices(p.id) c))) as j
      from public.work_sheets ws
      join public.people p on p.id = ws.person_id
      cross join lateral (select sheets.writer_of(p.id) as writer) w
      where ws.status in ('created', 'linked', 'sync_error') and ws.google_file_id is not null and ws.row_id_col is not null
      order by ws.last_synced_at nulls first, ws.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))) q);
end $$;

-- Round 2 (security M-3): sync-sheets moved the sheet's permissions to the set it was given. Cleared only
-- when no newer change came in meanwhile.
create or replace function public.sheets_access_done(p_work_sheet_id uuid, p_changed_at timestamptz) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.work_sheets set access_changed_at = null
   where id = p_work_sheet_id and access_changed_at is not null and access_changed_at <= p_changed_at
  returning true;
$$;

-- Round 2 (security M-3): who may open a sheet follows the people table (docs/04 §7: "When a manager
-- changes, sheets-make moves the reader permission at the next run"). The person's own sheet when their
-- manager, address or employment changes; the sheets they read when they are HR (every sheet) or a
-- manager (their reports') and their address or employment changes.
create or replace function sheets.after_people_access() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.manager_id, new.work_email, new.employment_status, new.exit_on)
     is distinct from (old.manager_id, old.work_email, old.employment_status, old.exit_on) then
    update public.work_sheets set access_changed_at = now()
     where person_id = new.id and status <> 'archived' and access_changed_at is distinct from now();
  end if;
  if (new.work_email, new.employment_status, new.exit_on, new.role)
     is distinct from (old.work_email, old.employment_status, old.exit_on, old.role) then
    if old.role = 'hr' or new.role = 'hr' then
      update public.work_sheets set access_changed_at = now()
       where person_id <> new.id and status <> 'archived' and access_changed_at is distinct from now();
    else
      update public.work_sheets ws set access_changed_at = now()
        from public.people x
       where x.id = ws.person_id and x.manager_id = new.id and ws.status <> 'archived'
         and ws.access_changed_at is distinct from now();
    end if;
  end if;
  return null;
end $$;
create trigger sheets_people_access after update of manager_id, work_email, employment_status, exit_on, role
  on public.people for each row execute function sheets.after_people_access();
revoke all on function sheets.after_people_access() from public, anon, authenticated, service_role;

-- One day's daily update from the sheet's good rows (Q-42: a good row for a working day counts as that
-- day's update). Not for a day after today or a day the person does not owe an update. An update the
-- person wrote in the panel is left as it is. The sheet's own updates are the ones its rows filled
-- (p_owned: those pointed to before this read, so a row moved to another day leaves its old day to the
-- sheet whichever day is filled first) and an empty draft.
create or replace function sheets.fill_day(p_work_sheet uuid, p_person uuid, p_day date, p_now timestamptz,
                                           p_owned uuid[] default '{}') returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  du public.daily_updates;
  v_completed text;
  v_blocker text;
  v_dept jsonb;
  v_id uuid;
  r record;
begin
  if p_day is null or p_day > work.local_date(p_now) or not work.daily_update_owed(p_day, p_person) then
    return null;
  end if;
  select * into du from public.daily_updates x where x.person_id = p_person and x.work_date = p_day for update;
  if du.id is not null
     and not (du.id = any (coalesce(p_owned, '{}'))
              or exists (select 1 from public.work_sheet_rows w where w.daily_update_id = du.id)
              or (du.submitted_at is null and du.completed is null and du.in_progress is null and du.pending is null
                  and du.blocker is null and du.next_step is null
                  and coalesce(du.dept_fields, '{}'::jsonb) = '{}'::jsonb)) then
    return null;
  end if;
  if not exists (select 1 from public.work_sheet_rows w
                 where w.work_sheet_id = p_work_sheet and w.row_date = p_day and w.status = 'ok') then
    if du.id is null then
      return null;
    end if;
    -- Round 2 (QA-4, security M-1): no good row of the sheet is left on this day (removed from the sheet,
    -- moved to another day, or now red). The update the sheet wrote goes back to not submitted, so
    -- missing shows as missing (G-10) and nothing stale keeps counting. Kept, never deleted.
    update public.daily_updates
       set completed = null, blocker = null, no_blocker = false, dept_fields = null, submitted_at = null, is_late = false
     where id = du.id
       and (completed, blocker, no_blocker, dept_fields, submitted_at, is_late)
           is distinct from (null::text, null::text, false, null::jsonb, null::timestamptz, false);
    update public.daily_update_items set hours = null
     where daily_update_id = du.id and task_id is null and hours is not null;
    return du.id;
  end if;
  select left(string_agg(case when nullif(w.cells ->> 'brand', '') is not null
                              then (w.cells ->> 'brand') || ': ' else '' end || (w.cells ->> 'work'),
                         E'\n' order by w.sheet_row, w.row_key), 4000),
         left(string_agg(nullif(btrim(w.cells ->> 'blockers'), ''), E'\n' order by w.sheet_row, w.row_key), 2000)
    into v_completed, v_blocker
  from public.work_sheet_rows w
  where w.work_sheet_id = p_work_sheet and w.row_date = p_day and w.status = 'ok';
  -- Department fields: the sum over the day's rows of each numeric column that feeds them (money in
  -- paise); other types take the last row's value.
  select coalesce(jsonb_object_agg(k.col_key, k.v), '{}'::jsonb) into v_dept
  from (
    select c.col_key,
           case when c.col_type in ('number', 'money')
                then to_jsonb(sum((w.cells ->> c.col_key)::numeric) filter (where jsonb_typeof(w.cells -> c.col_key) = 'number'))
                else (array_agg(w.cells -> c.col_key order by w.sheet_row desc) filter (where w.cells ? c.col_key))[1] end as v
    from public.work_sheet_columns c
    join public.work_sheet_rows w on w.work_sheet_id = c.work_sheet_id and w.row_date = p_day and w.status = 'ok'
    where c.work_sheet_id = p_work_sheet and c.maps_to = 'daily_updates.dept_fields'
    group by c.col_key, c.col_type) k
  where k.v is not null and k.v <> 'null'::jsonb;

  if du.id is null then
    -- L-2: submitted_at is this run's time (now()), never a time from a cell; is_late follows from it.
    insert into public.daily_updates (person_id, work_date, completed, blocker, no_blocker, dept_fields,
                                      submitted_at, is_late)
    values (p_person, p_day, v_completed, v_blocker, v_blocker is null, v_dept, p_now,
            work.daily_update_is_late(p_person, p_day, p_now))
    returning id into v_id;
  else
    update public.daily_updates
       set completed = v_completed, blocker = v_blocker, no_blocker = v_blocker is null, dept_fields = v_dept,
           submitted_at = coalesce(du.submitted_at, p_now),
           is_late = case when du.submitted_at is not null then du.is_late
                          else work.daily_update_is_late(p_person, p_day, p_now) end
     where id = du.id
    returning id into v_id;
  end if;

  -- Brand effort (daily_update_items): hours per brand of the day's rows. Never deleted: a brand no longer
  -- in the day's rows keeps its item with no hours.
  for r in
    select w.brand_id, sum((w.cells ->> 'hours')::numeric) filter (where jsonb_typeof(w.cells -> 'hours') = 'number') as hours
    from public.work_sheet_rows w
    where w.work_sheet_id = p_work_sheet and w.row_date = p_day and w.status = 'ok' and w.brand_id is not null
    group by w.brand_id
  loop
    update public.daily_update_items set hours = least(r.hours, 99.99)
     where daily_update_id = v_id and brand_id = r.brand_id and task_id is null
       and hours is distinct from least(r.hours, 99.99);
    if not found and not exists (select 1 from public.daily_update_items i
                                 where i.daily_update_id = v_id and i.brand_id = r.brand_id and i.task_id is null) then
      insert into public.daily_update_items (daily_update_id, brand_id, hours) values (v_id, r.brand_id, least(r.hours, 99.99));
    end if;
  end loop;
  update public.daily_update_items i set hours = null
   where i.daily_update_id = v_id and i.task_id is null and i.hours is not null
     and not exists (select 1 from public.work_sheet_rows w
                     where w.work_sheet_id = p_work_sheet and w.row_date = p_day and w.status = 'ok' and w.brand_id = i.brand_id);
  update public.work_sheet_rows w set daily_update_id = v_id
   where w.work_sheet_id = p_work_sheet and w.row_date = p_day and w.status = 'ok' and w.daily_update_id is distinct from v_id;
  return v_id;
end $$;

-- One read of a sheet (sync-sheets, docs/08 "Read"). The function has already written back the row ids,
-- put back a changed header and added new columns; it sends:
--   p_rows     [{"row": <sheet row number>, "id": "<row id>", "cells": {"<col_key>": "<text as read>"}}]: every
--              row of the sheet that is not empty (a full read)
--   p_columns  [{"id": <column id>, "sheet_col": <n>}] for the columns it wrote this run (they get
--              sheet_col, and the person gets sheet_ready when the sheet was already made)
--   p_header_fixed  how many header cells it put back (logged in sync_runs)
-- Every cell is checked; rows are upserted by (sheet, row id); good rows fill their day's update. A red
-- cell keeps what was typed (errors[].raw, 60 characters; QA-2). Round 2 (QA-4, security M-1): a row
-- that is not in the read any more (deleted, cleared, or moved under a new id) is marked removed, never
-- deleted, and its day is filled again without it.
create or replace function public.sheets_ingest(p_work_sheet_id uuid, p_rows jsonb, p_columns jsonb default '[]',
                                                p_header_fixed int default 0)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := now();
  ws public.work_sheets;
  p public.people;
  v_today date;
  v_choices text[];
  v_added text[];
  r jsonb;
  c record;
  chk record;
  v_cells jsonb;
  v_errors jsonb;
  v_raw text;
  v_brand uuid;
  v_date date;
  v_key text;
  v_keys text[] := '{}';
  v_n int := 0;
  v_bad int := 0;
  v_changed int := 0;
  v_removed int := 0;
  v_days date[] := '{}';
  v_owned uuid[];
  d date;
  v_filled int := 0;
begin
  select * into ws from public.work_sheets x where x.id = p_work_sheet_id for update;
  if ws.id is null or ws.status not in ('created', 'linked', 'sync_error') then
    raise exception using errcode = '22023', message = 'sheets_ingest: this sheet is not read';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception using errcode = '22023', message = 'sheets_ingest: rows must be an array of at most 5000';
  end if;
  select * into p from public.people x where x.id = ws.person_id;
  v_today := work.local_date(v_now);
  v_choices := array(select ch.name from sheets.choices(p.id) ch);

  -- Columns written this run.
  with w as (
    update public.work_sheet_columns col
       set sheet_col = (e ->> 'sheet_col')::int
      from jsonb_array_elements(case when jsonb_typeof(p_columns) = 'array' then p_columns else '[]' end) e
     where col.work_sheet_id = ws.id and col.id = (e ->> 'id')::uuid and (e ->> 'sheet_col') ~ '^[0-9]{1,5}$'
       and col.sheet_col is null
    returning col.label)
  select array_agg(label) into v_added from w;

  for r in select e from jsonb_array_elements(p_rows) e loop
    v_key := r ->> 'id';
    if v_key is null or v_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode = '22023', message = 'sheets_ingest: every row needs its row id';
    end if;
    v_keys := v_keys || v_key;
    v_cells := '{}'; v_errors := '[]'; v_brand := null; v_date := null;
    for c in select col.* from public.work_sheet_columns col
             where col.work_sheet_id = ws.id and col.archived_at is null and col.sheet_col is not null
             order by col.col_order loop
      select * into chk from sheets.check_cell(c.col_type, c.required, c.options, c.maps_to,
                                               r -> 'cells' ->> c.col_key, v_today, v_choices);
      if chk.error is not null then
        -- QA-2: what was typed, so the person and HR see the bad value beside the reason.
        v_raw := left(btrim(coalesce(r -> 'cells' ->> c.col_key, '')), 60);
        v_errors := v_errors || (jsonb_build_object('col_key', c.col_key, 'message', chk.error)
                                 || case when v_raw <> '' then jsonb_build_object('raw', v_raw) else '{}'::jsonb end);
      elsif chk.value is not null then
        v_cells := v_cells || jsonb_build_object(c.col_key, chk.value);
        if c.maps_to = 'daily_updates.work_date' then
          v_date := (chk.value #>> '{}')::date;
        elsif c.maps_to = 'daily_update_items.brand_id' then
          select ch.id into v_brand from sheets.choices(p.id) ch
          where ch.kind = 'brand' and lower(ch.name) = lower(chk.value #>> '{}') limit 1;
        end if;
      end if;
    end loop;
    v_n := v_n + 1;
    if jsonb_array_length(v_errors) > 0 then
      v_bad := v_bad + 1;
    end if;
    with u as (
      insert into public.work_sheet_rows as w (work_sheet_id, person_id, row_key, sheet_row, row_date, brand_id, cells,
                                               status, errors, read_at)
      values (ws.id, ws.person_id, v_key,
              case when (r ->> 'row') ~ '^[0-9]{1,7}$' then (r ->> 'row')::int end,
              v_date, v_brand, v_cells,
              case when jsonb_array_length(v_errors) > 0 then 'invalid' else 'ok' end,
              case when jsonb_array_length(v_errors) > 0 then v_errors end, v_now)
      on conflict (work_sheet_id, row_key) do update
        set sheet_row = excluded.sheet_row, row_date = excluded.row_date, brand_id = excluded.brand_id,
            cells = excluded.cells, status = excluded.status, errors = excluded.errors, read_at = excluded.read_at
        where (w.sheet_row, w.row_date, w.brand_id, w.cells, w.status, w.errors)
              is distinct from (excluded.sheet_row, excluded.row_date, excluded.brand_id, excluded.cells,
                                excluded.status, excluded.errors)
      returning (select o.row_date from public.work_sheet_rows o where o.id = w.id) as old_date, w.row_date)
    select v_changed + count(*)::int,
           v_days || coalesce(array_agg(u.old_date) filter (where u.old_date is not null), '{}')
                  || coalesce(array_agg(u.row_date) filter (where u.row_date is not null), '{}')
      into v_changed, v_days
    from u;
  end loop;

  -- Rows no longer in the sheet: removed (kept, never deleted; a row that comes back is ok again).
  with gone as (
    update public.work_sheet_rows w set status = 'removed'
     where w.work_sheet_id = ws.id and w.status <> 'removed' and not (w.row_key = any (v_keys))
    returning w.row_date)
  select count(*)::int, v_days || coalesce(array_agg(gone.row_date) filter (where gone.row_date is not null), '{}')
    into v_removed, v_days
  from gone;

  -- The days whose rows changed get their update filled again. The updates the sheet filled before this
  -- read stay the sheet's, whichever day is filled first.
  v_owned := array(select distinct w.daily_update_id from public.work_sheet_rows w
                   where w.work_sheet_id = ws.id and w.daily_update_id is not null);
  foreach d in array array(select distinct x from unnest(v_days) x order by 1) loop
    if sheets.fill_day(ws.id, ws.person_id, d, v_now, v_owned) is not null then
      v_filled := v_filled + 1;
    end if;
  end loop;
  -- A good row that moved to a day the sheet did not fill (the person's own update there, or a day not
  -- owed) no longer points to its old day's update.
  update public.work_sheet_rows w set daily_update_id = null
    from public.daily_updates du
   where w.work_sheet_id = ws.id and w.status = 'ok' and du.id = w.daily_update_id
     and du.work_date is distinct from w.row_date;

  update public.work_sheets
     set status = case when linked_existing then 'linked' else 'created' end::public.work_sheet_status,
         last_synced_at = v_now, last_sync_error = null, sync_failures = 0,
         rows_synced = (select count(*) from public.work_sheet_rows w where w.work_sheet_id = ws.id and w.status <> 'removed'),
         rows_invalid = v_bad
   where id = ws.id;
  insert into public.sync_runs (provider, job, started_at, finished_at, status, rows_in, rows_upserted, error)
  values ('google_sheets', 'sync-sheets', v_now, clock_timestamp(), 'ok', v_n, v_changed + v_removed,
          case when coalesce(p_header_fixed, 0) > 0 then 'header put back: ' || p_header_fixed::text || ' cells' end);
  if coalesce(cardinality(v_added), 0) > 0 then
    perform setup.tell(ws.person_id, 'sheet_ready', 'HR added a column to your Google Sheet',
                       left('New: ' || array_to_string(v_added, ', ') || '.', 280), '/', null);
  end if;
  return jsonb_build_object('rows', v_n, 'invalid', v_bad, 'changed', v_changed, 'removed', v_removed,
                            'days_filled', v_filled, 'columns_added', coalesce(cardinality(v_added), 0));
end $$;

-- A read that failed (moved out of the drive, unshared, header unreadable). Only a short code is kept.
create or replace function public.sheets_sync_failed(p_work_sheet_id uuid, p_error text) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  update public.work_sheets
     set status = case when status in ('created', 'linked', 'sync_error') then 'sync_error' else status end,
         sync_failures = sync_failures + 1,
         last_sync_error = left(regexp_replace(coalesce(p_error, 'unknown'), '[^A-Za-z0-9 _:.,()-]', '', 'g'), 200)
   where id = p_work_sheet_id and status <> 'archived'
  returning sync_failures into v_n;
  insert into public.sync_runs (provider, job, finished_at, status, rows_in, rows_upserted, error)
  values ('google_sheets', 'sync-sheets', now(), 'failed', 0, 0, left(coalesce(p_error, 'unknown'), 200));
  return coalesce(v_n, 0);
end $$;

-- The person left (F24): the function moved their access to read only; the sheet is kept in the shared
-- drive.
create or replace function public.sheets_archived(p_work_sheet_id uuid) returns boolean
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.work_sheets ws set status = 'archived', access_changed_at = null
  where ws.id = p_work_sheet_id and ws.status <> 'archived'
    and exists (select 1 from public.people p where p.id = ws.person_id and p.employment_status = 'exited')
  returning true;
$$;

revoke all on function public.sheets_credentials(), public.sheets_make_queue(int),
  public.sheets_make_started(uuid, text),
  public.sheets_make_done(uuid, text, text, int, jsonb, text), public.sheets_sync_queue(int),
  public.sheets_ingest(uuid, jsonb, jsonb, int), public.sheets_sync_failed(uuid, text),
  public.sheets_access_done(uuid, timestamptz), public.sheets_archived(uuid)
  from public, anon, authenticated;
grant execute on function public.sheets_credentials(), public.sheets_make_queue(int),
  public.sheets_make_started(uuid, text),
  public.sheets_make_done(uuid, text, text, int, jsonb, text), public.sheets_sync_queue(int),
  public.sheets_ingest(uuid, jsonb, jsonb, int), public.sheets_sync_failed(uuid, text),
  public.sheets_access_done(uuid, timestamptz), public.sheets_archived(uuid)
  to service_role;

revoke all on function sheets.template_for(public.app_role, uuid), sheets.file_id_of(text), sheets.choices(uuid),
  sheets.to_number(text), sheets.to_date(text),
  sheets.check_cell(public.sheet_column_type, boolean, text[], text, text, date, text[]),
  sheets.check_choice(uuid, text, jsonb), sheets.columns_from(uuid, jsonb), sheets.request_make(uuid, uuid),
  sheets.start(uuid, public.sheet_setup_by, uuid, text, jsonb, uuid), sheets.columns_json(uuid), sheets.folder_id(),
  sheets.fill_day(uuid, uuid, date, timestamptz, uuid[]), sheets.file_in_use(text, uuid),
  sheets.clean_choice(uuid, jsonb), sheets.readers_of(uuid), sheets.writer_of(uuid)
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- F. Edge function calls and the cron job
-- =====================================================================================================
-- P1-T07's function with the two sheet functions added to the allowlist; nothing else changes.
create or replace function private.call_edge_function(p_name text) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_t bigint;
begin
  if p_name is null or p_name not in ('dispatch', 'digest', 'sheets-make', 'sync-sheets') then
    raise exception 'call_edge_function: % is not a scheduled edge function', coalesce(p_name, 'null')
      using errcode = '22023';
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  -- https only (security L-5).
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'call_edge_function(%): Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent', p_name;
    return null;
  end if;
  v_t := floor(extract(epoch from clock_timestamp()))::bigint;
  return net.http_post(
    url := rtrim(v_url, '/') || '/' || p_name,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-signature', private.cron_signature(v_secret, v_t, p_name)),
    timeout_milliseconds := 60000);
end $$;
comment on function private.call_edge_function(text) is
  'P1-T12, P1-T07, P1-T22: pg_net POST to a scheduled edge function (dispatch, digest, sheets-make, sync-sheets), signed with x-cron-signature (t, HMAC-SHA256 of t and the function name with kiganto_cron_secret; the secret is never sent). URL and secret from Vault (kiganto_functions_url, kiganto_cron_secret). Owner only (pg_cron).';
revoke all on function private.call_edge_function(text) from public, anon, authenticated, service_role;

-- The body is P1-T20's (20261224300000_06_triggers_people.sql K), with kiganto-sync-sheets added before
-- the count. Same rules: scheduled only when app.environment is staging or production.
create or replace function private.schedule_kiganto_jobs()
  returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') then
    raise exception 'kiganto cron jobs run only on staging or production (app.environment is %)', v_env
      using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-dispatch', '* * * * *', $j$select private.call_edge_function('dispatch')$j$);
  -- Every 15 minutes: the digest goes out at each person's digest time (default 09:00 IST, Q-40).
  perform cron.schedule('kiganto-digest', '*/15 * * * *', $j$select private.call_edge_function('digest')$j$);
  -- Hourly (docs/02): done-check remarks with no answer for 3 working days resolve (P1-T09).
  perform cron.schedule('kiganto-threads-auto-resolve', '7 * * * *', $j$select threads.auto_resolve()$j$);
  -- Hourly at :02 IST: ends the sessions of people who exited or whose exit_on passed at IST midnight
  -- (P1-T06 decision 5; P1-T06 security: the sweep frequency is this cron's).
  perform cron.schedule('kiganto-revoke-exited-sessions', '32 * * * *',
                        $j$select count(*) from public.revoke_exited_sessions()$j$);
  -- The alert engine (P1-T13, docs/03 §5): alerts.run(schedule) as the owner; nothing leaves the
  -- database, so no Vault secret is needed. pg_cron is UTC: 02:30, 03:30, 04:30 UTC = 08:00 to 10:00 IST.
  perform cron.schedule('kiganto-alerts-15m', '*/15 * * * *', $j$select alerts.run('15m')$j$);
  perform cron.schedule('kiganto-alerts-hourly', '5 * * * *', $j$select alerts.run('hourly')$j$);
  perform cron.schedule('kiganto-alerts-daily', '30 2,3,4 * * *', $j$select alerts.run('daily')$j$);
  -- The daily update reminder (P1-T15, docs/02 F10): every 15 minutes, 10:00 to 13:45 UTC (15:30 to
  -- 19:15 IST); the function sends once per person per day between settings.daily_update_reminder
  -- (18:00 IST) and the cut-off (19:00 IST).
  perform cron.schedule('kiganto-daily-update-reminder', '*/15 10-13 * * *',
                        $j$select private.send_update_reminders()$j$);
  -- The welcome (P1-T20, docs/02 F27): 09:00 IST daily, to joiners whose joining date is at most 1
  -- working day away. In-app; the email goes through dispatch.
  perform cron.schedule('kiganto-setup-welcome', '30 3 * * *', $j$select setup.send_due_welcomes()$j$);
  -- The people sheets (P1-T22, docs/02 F28): every 15 minutes (settings.sheet_sync_minutes), at :03,
  -- :18, :33 and :48 so a run's red cells are in place before the alert engine's 15-minute run. The
  -- function also makes sheets asked for and not made yet.
  perform cron.schedule('kiganto-sync-sheets', '3,18,33,48 * * * *', $j$select private.call_edge_function('sync-sheets')$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not installed here: kiganto cron jobs not scheduled';
  elsif v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    raise notice 'app.environment is %: kiganto cron jobs not scheduled (staging and production only)', v_env;
  end if;
end $$;

-- =====================================================================================================
-- G. Alert rules (P1-T13 engine; spec A(...) rows)
-- =====================================================================================================
-- What alert text may say: the rule's own words, names, dates and counts; never a cell's value or the
-- sheet link (the Portal Admin owns work_sheet_sync_failed and does not read the link, docs/04).
create or replace function alerts.registry_sheets()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: escalation "HR", no time given: after 1 more working day.
    ('work_sheet_not_made', 'daily', '{}'::text[],
     '[{"level": 1, "to": ["hr"], "after_working_days": 1}]'::jsonb,
     'Cleared: the sheet was made, or HR set it to none.'),
    -- Spec: owner the Portal Admin, escalation "HR", no time given: after 1 working day.
    ('work_sheet_sync_failed', '15m', '{}'::text[],
     '[{"level": 1, "to": ["hr"], "after_working_days": 1}]'::jsonb,
     'Cleared: the next read worked.'),
    -- Spec: "Their manager after 1 working day" (the rule's working_days).
    ('work_sheet_rows_invalid', '15m', '{}'::text[],
     '[{"level": 1, "to": ["manager"], "after_working_days": {"param": "working_days", "times": 1}}]'::jsonb,
     'Cleared: every row passed the checks at the last read.');
$$;
comment on function alerts.registry_sheets() is
  'The 3 people-sheet rules (P1-T22): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- work_sheet_not_made: the joiner was to make their sheet and has not, `working_days` (1) working days
-- of theirs after first sign-in. Owner: the person. Clears when it is made (or asked for) or HR sets none.
create or replace function alerts.rule_work_sheet_not_made(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('work_sheet_not_made:' || ws.id)::text, 'work_sheet'::text, ws.id, p.id,
         alerts.rule_severity('work_sheet_not_made'),
         'Google Sheet not made yet: ' || alerts.name_of(p.id),
         'Signed in ' || alerts.at_text(p.first_sign_in_at) || '. Open Home and click Create my Google Sheet.',
         '/'::text, null::text, null::uuid, p.department_id
  from public.work_sheets ws
  join public.people p on p.id = ws.person_id
  where ws.status = 'pending' and ws.setup_by = 'joiner' and ws.make_requested_at is null
    and p.first_sign_in_at is not null and p.employment_status <> 'exited'
    and auth_hooks.person_has_access(p.id)
    and work.add_working_hours(p.first_sign_in_at,
                               alerts.num('work_sheet_not_made', 'working_days', 1) * work.day_hours(), p.id) <= p_now;
$$;

-- work_sheet_sync_failed: `runs` (3) failed reads (or makes) in a row. Owner: the Portal Admin (HR when
-- there is none with access). Clears at the next good read.
create or replace function alerts.rule_work_sheet_sync_failed(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('work_sheet_sync_failed:' || ws.id)::text, 'work_sheet'::text, ws.id, o.owner,
         alerts.rule_severity('work_sheet_sync_failed'),
         'Google Sheet cannot be read: ' || alerts.name_of(p.id),
         ws.sync_failures::text || ' tries in a row failed'
           || coalesce('. Last: ' || left(ws.last_sync_error, 120), '') || '.',
         '/people'::text, ('sheet=' || ws.id)::text, null::uuid, p.department_id
  from public.work_sheets ws
  join public.people p on p.id = ws.person_id
  cross join lateral (select coalesce(setup.holder('portal_admin'), setup.holder('hr')) as owner) o
  where ws.status <> 'archived' and p.employment_status <> 'exited' and o.owner is not null
    and ws.sync_failures >= alerts.num('work_sheet_sync_failed', 'runs', 3);
$$;

-- work_sheet_rows_invalid: rows failed the checks at the last read. Owner: the person; their manager
-- after `working_days` (1). Clears when every row passes.
create or replace function alerts.rule_work_sheet_rows_invalid(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('work_sheet_rows_invalid:' || ws.id)::text, 'work_sheet'::text, ws.id, p.id,
         alerts.rule_severity('work_sheet_rows_invalid'),
         'Red cells in your Google Sheet: ' || alerts.name_of(p.id),
         ws.rows_invalid::text || case when ws.rows_invalid = 1 then ' row' else ' rows' end
           || ' could not be read at ' || alerts.at_text(ws.last_synced_at) || '. Fix the red cells in the sheet.',
         '/'::text, null::text, null::uuid, p.department_id
  from public.work_sheets ws
  join public.people p on p.id = ws.person_id
  where ws.status in ('created', 'linked') and ws.rows_invalid > 0 and ws.last_synced_at is not null
    and p.employment_status <> 'exited' and auth_hooks.person_has_access(p.id);
$$;

revoke all on function alerts.registry_sheets(), alerts.rule_work_sheet_not_made(timestamptz),
  alerts.rule_work_sheet_sync_failed(timestamptz), alerts.rule_work_sheet_rows_invalid(timestamptz)
  from public, anon, authenticated, service_role;
