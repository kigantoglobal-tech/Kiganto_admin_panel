-- P5 sheets: Google Sheets connected live (Q-49; docs/02 F28, docs/08 "Google Sheets"). The team writes in its sheets at any time
-- of the day; the panel takes each change within seconds, with the checks of the CSV imports, and writes its own changes back.
--
--   A. sheet_files, sheet_tabs, sheet_rows (spec); who reads them; the audit log says from which sheet a change came
--   B. the kinds: 39 of the imports, and blockers; a task by its key, a website by its domain
--   C. cells: from what Google gives to the text the import checks, and back
--   D. sheet_rows_take: rows of a sheet into records, as the person the tab acts for; sheet_outbox: the panel's changes back
--   E. what the function sync-sheets asks: who is due, what was known, what was found; Google's notice (sheets-webhook)
--   F. what the page Google Sheets does
--   G. two alert rules
--
-- Who writes. The function runs as the service role, but a record is only ever written as the person a tab acts for: the
-- role and the claims of a signed-in request of theirs, so row security, column rights, guards, history and messages are
-- the panel's. Nothing here widens what a person may write. A daily update never comes from a sheet (user decision, 28 Dec
-- 2026): whoever can edit the sheet could write it in the name of somebody else.
-- A record is never deleted, and a row that leaves the sheet changes nothing in the panel (G-02).
create function pg_temp.patch_sheets(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 sheets: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================================================
-- A. Tables (as spec/schema.sql)
-- =====================================================================================================
create type public.sheet_file_status as enum ('looking', 'connected', 'failed', 'off');
create type public.sheet_tab_status as enum ('found', 'checking', 'ready', 'first', 'live', 'stopped', 'off');
create type public.sheet_row_status as enum ('saved', 'incomplete', 'waiting', 'refused', 'gone');
create table public.sheet_files (
  id uuid default gen_random_uuid() primary key,
  file_id text not null unique,
  title text,
  status public.sheet_file_status default 'looking' not null,
  connected_by uuid not null,
  error text,
  fails int default 0 not null,
  last_ok_at timestamptz,
  last_change_at timestamptz,
  next_look_at timestamptz default now() not null,
  touched_at timestamptz,
  busy_until timestamptz,
  run_id uuid,
  share_note text,
  share_warning text,
  prepare text[],
  shared jsonb,
  channel_id uuid,
  channel_until timestamptz,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id()
);
alter table public.sheet_files enable row level security;
comment on table public.sheet_files is 'Google Sheets files that are connected live (Q-49, F28). One row per file, whatever number of tabs it has. The panel stays the source of truth.';
comment on column public.sheet_files.id is 'Primary key [filled by: sys]';
comment on column public.sheet_files.file_id is 'Google''s id of the file, from its link [filled by: sys]';
comment on column public.sheet_files.title is 'Its name in Google Drive [filled by: sys]';
comment on column public.sheet_files.status is 'Lifecycle [filled by: sys]';
comment on column public.sheet_files.connected_by is 'Who pasted the link [filled by: sys]';
comment on column public.sheet_files.error is 'Why it cannot be read, a short code (never a provider''s text) [filled by: sys]';
comment on column public.sheet_files.fails is 'Failed reads in a row [filled by: sys]';
comment on column public.sheet_files.last_ok_at is 'Last good look [filled by: sys]';
comment on column public.sheet_files.last_change_at is 'Last look that found something new; it is looked at more often for a while after [filled by: sys]';
comment on column public.sheet_files.next_look_at is 'When it is read again at the latest [filled by: sys]';
comment on column public.sheet_files.touched_at is 'When Google last said that it changed [filled by: sys]';
comment on column public.sheet_files.busy_until is 'A run is reading it, until then at the latest [filled by: sys]';
comment on column public.sheet_files.run_id is 'That run; one that lost its turn writes nothing [filled by: sys]';
comment on column public.sheet_files.share_note is 'Who can write in it, in words, as Google says it [filled by: sys]';
comment on column public.sheet_files.share_warning is 'Whoever can open it reads more there than in the panel: which tabs, and who [filled by: sys]';
comment on column public.sheet_files.prepare is 'Kinds whose tabs are still to be made in it [filled by: sys]';
comment on column public.sheet_files.shared is 'Who can open it in Google: {people: [{email, role}], domain: role, anyone: role}; empty when Google does not say. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_files.channel_id is 'Google''s notice channel for it [filled by: sys]';
comment on column public.sheet_files.channel_until is 'When that channel ends; a new one is made before [filled by: sys]';
comment on column public.sheet_files.created_at is 'Created [filled by: sys]';
comment on column public.sheet_files.created_by is 'Creator [filled by: sys]';
comment on column public.sheet_files.updated_at is 'Last change [filled by: sys]';
comment on column public.sheet_files.updated_by is 'Last changed by [filled by: sys]';
create table public.sheet_tabs (
  id uuid default gen_random_uuid() primary key,
  file_id uuid not null,
  gid bigint not null,
  title text not null,
  kind text,
  department_id uuid,
  person_id uuid,
  person_role public.app_role,
  status public.sheet_tab_status default 'found' not null,
  stopped_for text,
  header text[],
  notes jsonb,
  preview jsonb,
  rows_total int default 0 not null,
  content_hash text,
  started_at timestamptz,
  leaders jsonb,
  tried_at timestamptz,
  saved_at timestamptz,
  laid_out boolean default false not null,
  lists_hash text,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (file_id, gid)
);
alter table public.sheet_tabs enable row level security;
comment on table public.sheet_tabs is 'One tab of a connected Google Sheets file: one kind of record, with the columns of its import template (Q-49). It acts for one person and may write no more than that person.';
comment on column public.sheet_tabs.id is 'Primary key [filled by: sys]';
comment on column public.sheet_tabs.file_id is 'File [filled by: sys]';
comment on column public.sheet_tabs.gid is 'Google''s number of the tab; it stays when the tab is renamed or moved [filled by: sys]';
comment on column public.sheet_tabs.title is 'Its name [filled by: sys]';
comment on column public.sheet_tabs.kind is 'What its rows are: a kind of private.sheet_kinds() [filled by: founder, bh, admin]';
comment on column public.sheet_tabs.department_id is 'Team; used when a new row leaves department_code empty [filled by: founder, bh, admin]';
comment on column public.sheet_tabs.person_id is 'Whose rights it has [filled by: founder, bh, admin]';
comment on column public.sheet_tabs.person_role is 'Their role when they pressed Take over; another role stops the tab [filled by: sys]';
comment on column public.sheet_tabs.status is 'Lifecycle [filled by: sys]';
comment on column public.sheet_tabs.stopped_for is 'Why it stopped, in plain words [filled by: sys]';
comment on column public.sheet_tabs.header is 'Its first row as last read [filled by: sys]';
comment on column public.sheet_tabs.notes is 'What was recognised in the header: {used, unused, missing, problem} [filled by: sys]';
comment on column public.sheet_tabs.preview is 'The first rows as checked before the take-over: {rows, ok, problems} [filled by: sys]';
comment on column public.sheet_tabs.rows_total is 'Rows with something in them at the last read [filled by: sys]';
comment on column public.sheet_tabs.content_hash is 'SHA-256 of the last content read; the same content is not looked at again. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_tabs.started_at is 'When Take over was pressed [filled by: sys]';
comment on column public.sheet_tabs.leaders is 'The people with a leading role that were named and confirmed with it: [{row, email, name, role}] [filled by: sys]';
comment on column public.sheet_tabs.tried_at is 'When the waiting and refused rows were last tried [filled by: sys]';
comment on column public.sheet_tabs.saved_at is 'Last time a row of it was saved [filled by: sys]';
comment on column public.sheet_tabs.laid_out is 'The state and id columns are in the sheet [filled by: sys]';
comment on column public.sheet_tabs.lists_hash is 'Hash of the lists last written on its columns; they are written again when a brand, a person or a code was added [filled by: sys]';
comment on column public.sheet_tabs.created_at is 'Created [filled by: sys]';
comment on column public.sheet_tabs.created_by is 'Creator [filled by: sys]';
comment on column public.sheet_tabs.updated_at is 'Last change [filled by: sys]';
comment on column public.sheet_tabs.updated_by is 'Last changed by [filled by: sys]';
create table public.sheet_rows (
  id uuid default gen_random_uuid() primary key,
  tab_id uuid not null,
  row_key text not null,
  row_no int,
  record_id uuid,
  status public.sheet_row_status default 'incomplete' not null,
  message text,
  since timestamptz,
  saved_at timestamptz,
  cells jsonb,
  seen jsonb,
  seen_hash text,
  panel jsonb,
  panel_at timestamptz,
  owed jsonb,
  gone_at timestamptz,
  held boolean default false not null,
  same_as uuid,
  answer text,
  not_same uuid[],
  from_start boolean default false not null,
  created_at timestamptz default now() not null,
  created_by uuid default current_person_id(),
  updated_at timestamptz default now() not null,
  updated_by uuid default current_person_id(),
  unique nulls not distinct (tab_id, row_key)
);
alter table public.sheet_rows enable row level security;
comment on table public.sheet_rows is 'Each row of a connected tab and the record it stands for (Q-49). A hidden id column in the sheet keeps a row and its record together when rows are sorted or moved.';
comment on column public.sheet_rows.id is 'Primary key [filled by: sys]';
comment on column public.sheet_rows.tab_id is 'Tab [filled by: sys]';
comment on column public.sheet_rows.row_key is 'The id in the hidden column. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.row_no is 'Row number at the last read [filled by: sys]';
comment on column public.sheet_rows.record_id is 'The record [filled by: sys]';
comment on column public.sheet_rows.status is 'Lifecycle [filled by: sys]';
comment on column public.sheet_rows.message is 'What is wrong, or what was kept, in plain words; the same as in the sheet [filled by: sys]';
comment on column public.sheet_rows.since is 'When it was first refused or began to wait [filled by: sys]';
comment on column public.sheet_rows.saved_at is 'Last saved [filled by: sys]';
comment on column public.sheet_rows.cells is 'The cells as sheet and panel last agreed, by heading. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.seen is 'The cells as last read. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.seen_hash is 'Hash of the row as last read. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.panel is 'The record''s values as they last agreed, by column. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.panel_at is 'Up to when the panel''s own changes were compared [filled by: sys]';
comment on column public.sheet_rows.owed is 'Cells still to be written into the sheet: {heading: {v: text, panel: changed there}}. Nobody signed in reads it [filled by: sys]';
comment on column public.sheet_rows.gone_at is 'When the row was no longer in the sheet; the record stays (G-02) [filled by: sys]';
comment on column public.sheet_rows.held is 'Its cells belong to another row (moved without the hidden id): nothing is written either way until that is put right [filled by: sys]';
comment on column public.sheet_rows.same_as is 'A record that looks the same, or whose row is gone from the sheet: somebody says whether it is the one [filled by: sys]';
comment on column public.sheet_rows.answer is 'What they said: same or other [filled by: sys]';
comment on column public.sheet_rows.not_same is 'Records of which somebody said that this row is not one [filled by: sys]';
comment on column public.sheet_rows.from_start is 'It was in the sheet when it was taken over, was not changed since and is not saved yet: saved quietly when what it waits for arrives [filled by: sys]';
comment on column public.sheet_rows.created_at is 'Created [filled by: sys]';
comment on column public.sheet_rows.created_by is 'Creator [filled by: sys]';
comment on column public.sheet_rows.updated_at is 'Last change [filled by: sys]';
comment on column public.sheet_rows.updated_by is 'Last changed by [filled by: sys]';
alter table public.sheet_files add foreign key (connected_by) references public.people(id);
alter table public.sheet_files add foreign key (created_by) references public.people(id);
alter table public.sheet_files add foreign key (updated_by) references public.people(id);
create index on public.sheet_files (connected_by);
alter table public.sheet_tabs add foreign key (file_id) references public.sheet_files(id);
alter table public.sheet_tabs add foreign key (department_id) references public.departments(id);
alter table public.sheet_tabs add foreign key (person_id) references public.people(id);
alter table public.sheet_tabs add foreign key (created_by) references public.people(id);
alter table public.sheet_tabs add foreign key (updated_by) references public.people(id);
create index on public.sheet_tabs (file_id);
create index on public.sheet_tabs (department_id);
create index on public.sheet_tabs (person_id);
alter table public.sheet_rows add foreign key (tab_id) references public.sheet_tabs(id);
alter table public.sheet_rows add foreign key (created_by) references public.people(id);
alter table public.sheet_rows add foreign key (updated_by) references public.people(id);
create index on public.sheet_rows (tab_id);

-- Read by the Founder, the Business Head and the Portal Admin, who connect sheets, and by the person a tab acts for. What
-- a cell holds, the ids and the hashes are read by nobody who is signed in: column grants, as for sync_runs.
create function private.my_sheet_tabs() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.id from public.sheet_tabs b where b.person_id = public.current_person_id();
$$;
create function private.my_sheet_files() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.file_id from public.sheet_tabs b where b.person_id = public.current_person_id();
$$;
revoke all on function private.my_sheet_tabs(), private.my_sheet_files() from public, anon;
grant execute on function private.my_sheet_tabs(), private.my_sheet_files() to authenticated, service_role;

create policy sheet_files_select on public.sheet_files for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin') or id in (select private.my_sheet_files()));
create policy sheet_files_insert on public.sheet_files for insert to authenticated with check (false);
create policy sheet_files_update on public.sheet_files for update to authenticated using (false) with check (false);
create policy sheet_tabs_select on public.sheet_tabs for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin') or id in (select private.my_sheet_tabs()));
create policy sheet_tabs_insert on public.sheet_tabs for insert to authenticated with check (false);
create policy sheet_tabs_update on public.sheet_tabs for update to authenticated using (false) with check (false);
create policy sheet_rows_select on public.sheet_rows for select to authenticated
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin') or tab_id in (select private.my_sheet_tabs()));
create policy sheet_rows_insert on public.sheet_rows for insert to authenticated with check (false);
create policy sheet_rows_update on public.sheet_rows for update to authenticated using (false) with check (false);

do $$
declare t text;
begin
  foreach t in array '{sheet_files,sheet_tabs,sheet_rows}'::text[] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
    execute (select format('grant select (%s) on public.%I to authenticated', string_agg(quote_ident(a.attname), ', ' order by a.attnum), t)
             from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
               and a.attname not in ('shared', 'content_hash', 'row_key', 'cells', 'seen', 'seen_hash', 'panel', 'owed', 'channel_id'));
  end loop;
end $$;
create index sheet_files_due_idx on public.sheet_files (next_look_at) where status <> 'off';
create index sheet_rows_record_idx on public.sheet_rows (record_id) where record_id is not null;
create index sheet_rows_same_idx on public.sheet_rows (same_as) where same_as is not null;
create index sheet_rows_open_idx on public.sheet_rows (tab_id, status) where status <> 'saved';
create unique index sheet_files_channel_idx on public.sheet_files (channel_id) where channel_id is not null;

-- The audit log: who connected what and when it stopped, not every look (sheet_rows is left out as work_sheet_rows is), and
-- where a record was changed when it was not in the panel.
alter table public.audit_log add column source text;
comment on column public.audit_log.source is 'Where it was changed when not in the panel: the Google Sheet and its tab (Q-49) [filled by: sys]';
grant select (source) on public.audit_log to authenticated;  -- the policy decides which rows, as for the other columns
select pg_temp.patch_sheets('audit.excluded_tables()', 'calendar_busy}', 'calendar_busy,sheet_rows}');
select pg_temp.patch_sheets('audit.ignored_columns()', $q$('client_reports', 'updated_at')$q$,
  $q$('sheet_files', 'title'), ('sheet_files', 'error'), ('sheet_files', 'fails'), ('sheet_files', 'last_ok_at'), ('sheet_files', 'last_change_at'),
         ('sheet_files', 'next_look_at'), ('sheet_files', 'touched_at'), ('sheet_files', 'busy_until'), ('sheet_files', 'run_id'), ('sheet_files', 'share_note'), ('sheet_files', 'share_warning'), ('sheet_files', 'prepare'),
         ('sheet_files', 'shared'), ('sheet_files', 'channel_id'), ('sheet_files', 'channel_until'), ('sheet_files', 'updated_at'),
         ('sheet_tabs', 'title'), ('sheet_tabs', 'header'), ('sheet_tabs', 'notes'), ('sheet_tabs', 'preview'), ('sheet_tabs', 'rows_total'),
         ('sheet_tabs', 'content_hash'), ('sheet_tabs', 'tried_at'), ('sheet_tabs', 'saved_at'), ('sheet_tabs', 'laid_out'), ('sheet_tabs', 'lists_hash'), ('sheet_tabs', 'updated_at'),
         ('client_reports', 'updated_at')$q$);
-- Hidden in the tables, so hidden in the trail too: who a file is shared with, its notice channel, the hash.
select pg_temp.patch_sheets('audit.secret_columns()', $q$('candidates', 'source')$q$, $q$('candidates', 'source'),
         ('sheet_files', 'shared'), ('sheet_files', 'channel_id'), ('sheet_tabs', 'content_hash')$q$);
select pg_temp.patch_sheets('audit.log_row_change()', 'before, after, ip)', 'before, after, ip, source)');
select pg_temp.patch_sheets('audit.log_row_change()', 'v_after, audit.request_ip());',
  $q$v_after, audit.request_ip(), nullif(pg_catalog.current_setting('kiganto.source', true), ''));$q$);
select audit.attach_all();

-- =====================================================================================================
-- B. The kinds, in one place (spec/spec.py sheet_kinds; sync-sheets/kinds.test.ts compares them)
-- =====================================================================================================
create function public.sheet_kinds()
  returns table (kind text, place int, columns text[], extras text[], shown text[], private_to text[], book text, readers text[], apart text[])
  language sql immutable set search_path = public, pg_temp as $$
  select x.a, x.b, x.c::text[], x.d::text[], x.e::text[], x.f::text[], x.g, x.h::text[], x.i::text[] from (values
-- BEGIN spec/sheet_kinds.sql (generated by spec/spec.py)
    ('business_units', 1, '{code,name,tagline,head_person_work_email}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('departments', 2, '{unit_code,code,name,lead_person_work_email}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('holidays', 3, '{day,name}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('sectors', 4, '{code,name}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('studio_categories', 5, '{code,name}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('people', 6, '{work_email,full_name,display_name,role,unit_code,department_code,manager_work_email,designation,employee_code,probation_ends_on,employment_status,employment_type,joined_on,exit_on,work_phone,location,daily_update_required,capacity_points_per_week,working_days}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('people_private', 7, '{person_work_email,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete}', '{}', '{}', '{hr}', 'private', '{}', '{}'),
    ('people_costs', 8, '{person_work_email,monthly_cost_inr,effective_from}', '{}', '{}', '{founder,business_head,hr,finance}', 'private', '{}', '{}'),
    ('services', 9, '{unit_code,department_code,code,name,description,deliverable_unit,min_monthly_fee_inr}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('brands', 10, '{slug,name,legal_name,kind,status,health,health_reason,sector_code,industry,city,website,gstin,account_manager_work_email,client_since,drive_folder_url,review_cadence_months,notes}', '{}', '{}', '{}', 'setup', '{founder,business_head,sales_head,sales_ops,finance}', '{}'),
    ('brand_contacts', 11, '{brand_slug,name,designation,email,phone,is_primary,is_decision_maker,is_billing,is_approver,receives_daily_report,whatsapp_opt_in}', '{}', '{}', '{}', 'setup', '{founder,business_head,sales_head}', '{}'),
    ('brand_members', 12, '{brand_slug,person_work_email,role_on_brand,department_code,from_date,to_date}', '{}', '{}', '{}', 'setup', '{founder,business_head,sales_head,sales_ops,finance}', '{}'),
    ('brand_links', 13, '{brand_slug,kind,label,url}', '{}', '{}', '{}', 'setup', '{founder,business_head,sales_head,sales_ops,finance}', '{}'),
    ('contracts', 14, '{brand_slug,number,pricing_model,status,start_on,end_on,term_months,monthly_fee_inr,one_time_fee_inr,performance_terms,gst_rate,payment_terms_days,signed_on,signed_deed_url}', '{}', '{}', '{}', 'money', '{founder,business_head,sales_head,finance}', '{}'),
    ('contract_services', 15, '{contract_number,service_code,monthly_fee_inr,one_time_fee_inr,start_on,end_on}', '{}', '{}', '{}', 'money', '{founder,business_head,sales_head,finance}', '{}'),
    ('sows', 16, '{contract_number,start_on,end_on,signed_on,signed_file_url,client_signatory,reporting_cadence}', '{}', '{}', '{}', 'money', '{}', '{}'),
    ('sow_items', 17, '{sow_contract_number,service_code,deliverable,quantity_per_month,unit,owner_department_code,owner_person_work_email,timeline,exclusions,acceptance_criteria,goal_metric}', '{}', '{}', '{}', 'money', '{}', '{}'),
    ('opportunities', 18, '{company_name,contact_name,contact_email,contact_phone,source,source_detail,sector_code,city,services_interested,owner_work_email,account_manager_work_email,qualification,expected_monthly_value_inr,expected_term_months}', '{stage,next_action,next_action_due_on,follow_up_on,lost_reason}', '{code}', '{}', 'sales', '{founder,business_head,sales_head,sales_ops}', '{}'),
    ('calls', 19, '{opportunity_code,brand_slug,kind,scheduled_at}', '{status,held_at,decisions,next_action,next_follow_up_at}', '{}', '{}', 'sales', '{founder,business_head,sales_head,sales_ops}', '{}'),
    ('growth_plans', 20, '{opportunity_code,prepared_by,presented_by,presented_on,summary,proposed_actions,file_url}', '{}', '{}', '{}', 'sales', '{founder,business_head,sales_head,sales_ops}', '{}'),
    ('proposals', 21, '{opportunity_code,prepared_by,value_inr,monthly_value_inr,term_months,file_url,valid_until,decision_due_on}', '{status,sent_at}', '{}', '{}', 'money', '{founder,business_head,sales_head,finance}', '{}'),
    ('invoices', 22, '{brand_slug,contract_number,kind,number,period_month,issued_on,due_on,amount_inr,gst_inr,total_inr}', '{}', '{}', '{}', 'money', '{founder,business_head,sales_head,finance}', '{}'),
    ('payments', 23, '{brand_slug,invoice_number,amount_inr,received_on,method,reference,tds_inr}', '{}', '{}', '{}', 'money', '{founder,business_head,sales_head,finance}', '{}'),
    ('projects', 24, '{brand_slug,unit_code,department_code,name,kind,owner_work_email,start_on,target_end_on,value_inr,description}', '{status,health,health_reason}', '{code}', '{}', 'daily', '{}', '{value_inr}'),
    ('milestones', 25, '{project_code,name,due_on,acceptance_criteria}', '{status}', '{}', '{}', 'daily', '{}', '{}'),
    ('tasks', 26, '{title,description,acceptance_criteria,brand_slug,project_code,department_code,assignee_work_email,reviewer_work_email,priority,effort,due_at,meet_url}', '{status,deliverable_url,blocked_reason,blocked_needed_from,cancelled_reason}', '{key}', '{}', 'daily', '{}', '{}'),
    ('task_templates', 27, '{name,department_code,service_code,items,recurrence,gives_to,person_work_email,for_role,brand_slug,instructions,due_time,starts_on}', '{}', '{}', '{}', 'setup', '{founder,business_head}', '{}'),
    ('ad_accounts', 28, '{brand_slug,platform,external_id,objective,daily_cap_inr,monthly_budget_inr,roas_floor,cpl_target_inr,cpa_target_inr,owner_work_email}', '{}', '{}', '{}', 'setup', '{founder,business_head,digital_marketing_head}', '{}'),
    ('social_accounts', 29, '{brand_slug,platform,handle,posts_per_month_target,owner_work_email}', '{}', '{}', '{}', 'daily', '{}', '{}'),
    ('seo_sites', 30, '{brand_slug,domain,gsc_property,ga4_property_id,owner_work_email}', '{}', '{}', '{}', 'daily', '{}', '{}'),
    ('seo_keywords', 31, '{site_id,keyword,target_position,url,priority}', '{current_position}', '{}', '{}', 'daily', '{}', '{}'),
    ('creators', 32, '{name,handle,platform,profile_url,sector_code,categories,city,followers,avg_views,engagement_rate,rate_card,contact_email,contact_phone,manager_name}', '{}', '{}', '{}', 'setup', '{founder,business_head,sales_head,digital_marketing_head}', '{}'),
    ('studio_items', 33, '{brand_slug,category_code,type,title,owner_work_email,shoot_date,due_on}', '{stage,delivered_on,asset_url}', '{}', '{}', 'daily', '{}', '{}'),
    ('competitors', 34, '{brand_slug,name,website,meta_page_id,google_advertiser_id,notes}', '{}', '{}', '{}', 'daily', '{}', '{}'),
    ('kpi_targets', 35, '{kpi_code,scope_type,scope_id,period_type,target_value,baseline_value,effective_from}', '{}', '{}', '{}', 'setup', '{founder,business_head,hr}', '{}'),
    ('requisitions', 36, '{department_code,role_title,skills,urgency,reason}', '{status}', '{}', '{}', 'setup', '{founder,business_head,hr,talent}', '{}'),
    ('qc_templates', 37, '{name,applies_to,items}', '{}', '{}', '{}', 'setup', '{}', '{}'),
    ('client_issues', 38, '{brand_slug,raised_on,channel,summary,severity,owner_work_email,department_code}', '{status,responded_at,resolved_at}', '{}', '{}', 'daily', '{}', '{}'),
    ('content_items', 39, '{brand_slug,social_account_id,format,title,caption,planned_publish_at,owner_work_email,designer_work_email}', '{status,asset_url,published_at,published_url}', '{}', '{}', 'daily', '{}', '{}'),
    ('blockers', 40, '{task_key,project_code,brand_slug,impact,needed_from_work_email,required_by,severity,owner_work_email,next_action,review_on,status}', '{}', '{}', '{}', 'daily', '{}', '{}')
-- END spec/sheet_kinds.sql
  ) x(a, b, c, d, e, f, g, h, i) order by x.b;
$$;
comment on function public.sheet_kinds() is
  'P5 sheets: every kind a tab of a Google Sheet can hold: the columns of its import template, the optional ones, the ones the panel fills, the roles a private kind is kept to; the workbook it stands in, the roles that read all of it (empty: whoever works on it), and the columns kept out of the file of the team.';
revoke all on function public.sheet_kinds() from public, anon;
grant execute on function public.sheet_kinds() to authenticated, service_role;

-- A task by its key; a website by its domain and a social account by "platform:handle" or its handle, where a file needed an
-- id that nobody can type. For files as for sheets.
select pg_temp.patch_sheets('private.import_nk(regclass)', $q$when 'studio_categories' then 'code'$q$, $q$when 'studio_categories' then 'code'
           when 'tasks' then 'key'$q$);
select pg_temp.patch_sheets('private.import_ref(regclass,text,text,boolean,text)', $q$  if p_target = 'public.sows'::regclass and v_key$q$,
$q$  if v_key = 'id' and p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if p_target = 'public.seo_sites'::regclass then
      -- By its domain; "client / domain" where two clients have the same.
      select array(select to_jsonb(s.id) from public.seo_sites s left join public.brands b on b.id = s.brand_id
                   cross join lateral (select regexp_match(btrim(p_value), '^([A-Za-z0-9_-]+)\s*[/:]\s*([^/\s].*)$') as m) z
                   where lower(regexp_replace(s.domain, '^www\.', '')) = regexp_replace(lower(coalesce(z.m[2], btrim(p_value))), '^(https?://)?(www\.)?([^/]+).*$', '\3')
                     and (z.m is null or b.slug = lower(z.m[1])) limit 2) into v_found;
      if cardinality(v_found) = 0 then
        raise exception using errcode = '22023', message = 'no website has this domain, or you may not see it; write it as in the sheet of websites';
      elsif cardinality(v_found) > 1 then
        raise exception using errcode = '22023', message = 'more than one client has this website; write client / website, e.g. urban-threads / urbanthreads.example';
      end if;
      return v_found[1];
    elsif p_target = 'public.social_accounts'::regclass then
      -- The page by its name, by network and name, or by client and network when the client has one page there.
      select array(select to_jsonb(s.id) from public.social_accounts s left join public.brands b on b.id = s.brand_id
                   where regexp_replace(lower(replace(p_value, '@', '')), '\s*:\s*', ':') in (lower(replace(s.handle, '@', '')), s.platform || ':' || lower(replace(s.handle, '@', '')), b.slug || ':' || s.platform)
                   limit 2) into v_found;
      if cardinality(v_found) = 0 then
        raise exception using errcode = '22023', message = 'no social account has this handle, or you may not see it; write platform:handle, e.g. instagram:urbanthreads';
      elsif cardinality(v_found) > 1 then
        raise exception using errcode = '22023', message = 'more than one social account has this handle; write platform:handle, e.g. instagram:urbanthreads';
      end if;
      return v_found[1];
    end if;
  end if;
  if p_target = 'public.sows'::regclass and v_key$q$);
select pg_temp.patch_sheets('private.import_ref_missing(regclass,text)', $q$    when 'public.projects'::regclass then$q$,
  $q$    when 'public.tasks'::regclass then 'no task has this key, or you may not see it'
    when 'public.seo_sites'::regclass then 'no website has this domain, or you may not see it; write it as in the sheet of websites'
    when 'public.projects'::regclass then$q$);
-- Whom a KPI target is for: the work email of the person, or the code of the department or the unit; the id still works.
create function private.import_scope(p_value text, p_type text) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return to_jsonb(p_value::uuid);
  end if;
  case lower(btrim(coalesce(p_type, '')))
    when 'person' then return private.import_ref('public.people'::regclass, 'work_email', 'id', false, p_value);
    when 'department' then return private.import_ref('public.departments'::regclass, 'code', 'id', false, p_value);
    when 'unit' then return private.import_ref('public.business_units'::regclass, 'code', 'id', false, p_value);
    when 'role', 'company' then raise exception using errcode = '22023', message = 'leave the cell empty: a target for a role or the company names nobody';
    else raise exception using errcode = '22023', message = 'say in scope_type first whom it is for: person, department, unit, role or company';
  end case;
end $$;
revoke all on function private.import_scope(text, text) from public, anon;
grant execute on function private.import_scope(text, text) to authenticated, service_role;
select pg_temp.patch_sheets('private.import_columns(regclass,text[])', '        v_cols := v_cols || col;',
$q$        if p_table = 'public.kpi_targets'::regclass and col = 'scope_id' then
          kind := 'scope';
        end if;
        v_cols := v_cols || col;$q$);
select pg_temp.patch_sheets('public.import_rows(uuid,text[],jsonb,boolean)', $q$private.import_cell(v_text, a_typ[i], a_typmod[i], a_kind[i] = 'money')$q$,
$q$case when a_kind[i] = 'scope' then private.import_scope(v_text, v_vals ->> (array_position(a_col, 'scope_type') - 1))
                         else private.import_cell(v_text, a_typ[i], a_typmod[i], a_kind[i] = 'money') end$q$);
-- A load is quiet for client issues too, as it was for tasks (private.quiet_change): their owners are not told one by one.
select pg_temp.patch_sheets('private.work_client_issue_assigned()', 'if v_actor is null or',
                            'if v_actor is null or private.importing_sheet() is not null or');

-- And no message of any other kind goes out while a sheet is taken over for the first time (kiganto.quiet, set by
-- sheet_rows_take). Two do: a request that waits for somebody's decision, and the alerts, which say what is true now.
select pg_temp.patch_sheets('threads.notify(text,text,uuid[],uuid,text,text,text,text,text,uuid,text,uuid,uuid,notif_priority,text)', $q$  if p_title is null or btrim(p_title) = '' then$q$,
$q$  if coalesce(pg_catalog.current_setting('kiganto.quiet', true), '') = 'on' and p_alert_id is null and p_kind <> 'decision_needed' then
    return 0;
  end if;
  if p_title is null or btrim(p_title) = '' then$q$);

-- =====================================================================================================
-- C. Cells
-- =====================================================================================================
create function private.sheet_heading(p_text text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select btrim(lower(regexp_replace(btrim(coalesce(p_text, '')), '[\s_-]+', '_', 'g')), '_');
$$;

-- What a cell says, as text the import's checks read (private.import_cell). A date or a time that Google keeps as a number
-- of days since 30 December 1899 is written as our dates are, whatever way the sheet shows it; a phone number stays whole.
create function private.sheet_cell(p_value jsonb, p_type regtype, p_col text) returns text
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v text;
  n numeric;
begin
  case jsonb_typeof(p_value)
    when 'string' then
      v := nullif(btrim(translate(normalize(p_value #>> '{}', NFC), E'\u00A0\u2007\u202F\u200B\u2060\uFEFF', '   '), E' \t\r\n'), '');
      if p_type = 'timestamptz'::regtype and v ~ '^\d{4}-\d\d-\d\d$' and p_col in ('due_at', 'raised_on') then
        v := v || case p_col when 'due_at' then ' 23:59' else ' 00:00' end;  -- a day: by its end, or from its start
      elsif p_type = 'boolean'::regtype and lower(v) in ('yes', 'no') then
        v := case lower(v) when 'yes' then 'true' else 'false' end;
      end if;
    when 'boolean' then v := p_value #>> '{}';
    when 'number' then
      n := (p_value #>> '{}')::numeric;
      if p_type = 'date'::regtype and n between 1 and 2958465 then
        v := (date '1899-12-30' + floor(n)::int)::text;
      elsif p_type = 'timestamptz'::regtype and n between 1 and 2958465 then
        v := to_char(date_trunc('second', timestamp '1899-12-30' + make_interval(secs => (n * 86400 + 0.5)::double precision)), 'YYYY-MM-DD HH24:MI:SS');
        v := regexp_replace(v, ':00$', '');
        if n = floor(n) and p_col = 'due_at' then
          v := left(v, 10) || ' 23:59';
        end if;
      elsif p_type = 'time'::regtype and n >= 0 and (n < 1 or n <> floor(n)) then
        v := to_char(time '00:00' + make_interval(secs => round((n - floor(n)) * 86400)::double precision), 'HH24:MI');  -- 18:00 is 0.75
      else
        v := trim_scale(round(n, 10))::text;
      end if;
    else v := null;
  end case;
  return v;
end $$;

-- Never kept anywhere in the panel (G-07): the import takes no column for them, and a sheet that has one is not read at all.
create function private.sheet_forbidden_heading(p_heading text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select btrim(regexp_replace(lower(p_heading), '[^a-z0-9]+', '_', 'g'), '_') ~
    ('^(.*_)?(password|passcode|passwd|pwd|otp|cvv|cvc|credentials?|login(_(id|name|details|data))?|card_(number|no|details)|(credit|debit|atm)_card|a_c(_(number|no))?|ac_no|account_(number|no)'
     || '|bank(_(account|details|name))?|ifsc(_code)?|swift(_code)?|iban|aadhaar|aadhar|adhaar|pan|pan_(number|no|card)|(upi|atm)(_(pin|id))?|api_key|access_token|secret)(_.*)?$');
$$;
-- The check digits of a card number (Luhn) and of an Aadhaar number (Verhoeff).
create function private.luhn_ok(p text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select sum(case when i % 2 = 0 then case when d > 4 then d * 2 - 9 else d * 2 end else d end) % 10 = 0
  from (select o as i, x::int as d from unnest(string_to_array(reverse(p), null)) with ordinality u(x, o)) z;
$$;
create function private.verhoeff_ok(p text) returns boolean
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  d constant int[] := array[[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
                            [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
  q constant int[] := array[[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
                            [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
  c int := 0;
  r text := reverse(p);
begin
  for i in 1 .. length(r) loop
    c := d[c + 1][q[((i - 1) % 8) + 1][substr(r, i, 1)::int + 1] + 1];
  end loop;
  return c = 0;
end $$;
-- What a cell holds that is never written in a sheet, in words, or null. Phone numbers, links and numbers of accounts with a
-- platform are none of it, whatever their digits add up to.
create function private.sheet_forbidden(p_col text, p_text text) returns text
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  m text[];
  v text;
begin
  if p_text is null or p_col in ('gstin', 'number', 'reference', 'external_id', 'employee_code', 'meta_page_id', 'google_advertiser_id', 'ga4_property_id', 'gsc_property') then
    return null;
  end if;
  if p_text ~* '\m(password|passcode|passwd|pwd|otp|cvv|cvc)\M\s*(is|[:=-])\s*\S' then
    return 'looks like a password or a code; never write one in a sheet';
  elsif p_text ~* '\m[a-z]{3}[abcfghjlpt][a-z][0-9]{4}[a-z]\M' then
    return 'looks like a PAN; never write one in a sheet';
  elsif p_text ~ '\m[A-Z]{4}0[A-Z0-9]{6}\M' and p_text ~ '(^|[^0-9])[0-9]{9,18}($|[^0-9])' then
    return 'looks like a bank account; never write one in a sheet';
  end if;
  if p_col ~ '(phone|url|website|handle)' or p_text ~* '^https?://' then
    return null;
  end if;
  for m in select regexp_matches(p_text, '(?:^|[^0-9/])([0-9](?:[ -]?[0-9]){11,18})(?![0-9])', 'g') loop
    v := regexp_replace(m[1], '[ -]', '', 'g');
    if length(v) between 13 and 19 and v ~ '^[3-6]' and private.luhn_ok(v) then
      return 'looks like a card number; never write one in a sheet';
    elsif length(v) = 12 and v ~ '^[2-9]' and (v !~ '^91[6-9]' or p_text ~* 'aad?h') and private.verhoeff_ok(v) then
      return 'looks like an Aadhaar number; never write one in a sheet';
    end if;
  end loop;
  return null;
end $$;

-- A value of a record as the sheet shows it: what private.import_cell reads back to the same value.
create function private.sheet_show(p_value jsonb, p_kind text, p_type regtype, p_ref regclass, p_ref_key text, p_ref_col text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v text := p_value #>> '{}';
  o text;
begin
  if v is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if p_kind = 'ref' and p_ref = 'public.sows'::regclass then
    select c.number into o from public.sows s join public.contracts c on c.id = s.contract_id where s.id = v::uuid;
    return o;
  elsif p_kind = 'ref' and p_ref = 'public.seo_sites'::regclass then
    select case when exists (select 1 from public.seo_sites x where lower(x.domain) = lower(s.domain) and x.id <> s.id) then b.slug || ' / ' else '' end || s.domain into o
    from public.seo_sites s left join public.brands b on b.id = s.brand_id where s.id = v::uuid;
    return o;
  elsif p_kind = 'ref' and p_ref = 'public.social_accounts'::regclass then
    select s.platform || ':' || replace(s.handle, '@', '') into o from public.social_accounts s where s.id = v::uuid;
    return o;
  elsif p_kind = 'scope' then
    select coalesce((select p.work_email::text from public.people p where p.id = v::uuid), (select d.code from public.departments d where d.id = v::uuid),
                    (select u.code from public.business_units u where u.id = v::uuid)) into o;
    return coalesce(o, v);
  elsif p_kind = 'ref' then
    execute format('select t.%I::text from %s t where t.%I::text = $1', p_ref_key, p_ref, p_ref_col) into o using v;
    return coalesce(o, v);
  elsif p_kind = 'money' then
    return trim_scale(v::numeric / 100)::text;
  elsif p_type = 'timestamptz'::regtype then
    return to_char(v::timestamptz at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI');
  elsif jsonb_typeof(p_value) = 'array' and p_type <> 'jsonb'::regtype then
    return nullif(array_to_string(array(select jsonb_array_elements_text(p_value)), ';'), '');
  elsif jsonb_typeof(p_value) = 'number' then
    return trim_scale(v::numeric)::text;
  end if;
  return nullif(btrim(v), '');
end $$;

-- The headings of a tab: which column of the record each one fills. Asked as the person the tab acts for (column rights).
-- part: plain (the import's columns), later (written after the record is there), shown (filled by the panel), check
-- (compared, never written), unused.
create function private.sheet_columns(p_kind text, p_header text[])
  returns table (ord int, header text, col text, kind text, typ regtype, typmod int, ref_table regclass, ref_key text, ref_col text,
                 by_id boolean, part text, required boolean, problem text)
  language plpgsql stable set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  k record;
  v_table regclass;
  v_known text[];
begin
  select * into k from public.sheet_kinds() x where x.kind = p_kind;
  v_table := to_regclass('public.' || quote_ident(p_kind));
  v_known := k.columns || k.extras || k.shown;
  return query
  with h as (
    select x.o::int as o, private.sheet_heading(x.h) as h,
           row_number() over (partition by private.sheet_heading(x.h) order by x.o) as copy
    from unnest(p_header) with ordinality x(h, o)
  ), used as (
    select array_agg(h.h order by h.o) as hs, array_agg(h.o order by h.o) as os from h where h.h = any (v_known) and h.copy = 1
  ), c as (
    select u.os[i.ord] as at, i.* from used u, private.import_columns(v_table, u.hs) i
  )
  select h.o, h.h, c.col, c.kind, c.typ, c.typmod, c.ref_table, c.ref_key, c.ref_col, coalesce(c.by_id, false),
         case when h.h = any (k.shown) and h.copy = 1 then 'shown' when c.at is null then 'unused' when c.kind = 'check' then 'check'
              when h.h = any (k.extras) then 'later' else 'plain' end,
         coalesce(h.h = any (k.columns) and h.copy = 1 and (c.kind = 'check' or (a.attnotnull and not a.atthasdef)), false),
         case when h.copy > 1 and h.h = any (v_known) then 'stands twice in the first row; take one of the two away'
              when h.h = any (k.shown) then null
              when h.h = any (k.extras) and c.problem = 'you may not fill this column'
                   and pg_catalog.has_column_privilege(v_table, c.col, 'UPDATE') then null
              else c.problem end
  from h left join c on c.at = h.o
  left join pg_catalog.pg_attribute a on a.attrelid = v_table and a.attname = c.col and not a.attisdropped
  order by h.o;
end $$;

-- What is said about a first row, for the page. problem stops the tab: a secret is asked for, a heading stands twice, or
-- one that every row needs is gone.
create function private.sheet_header_notes(p_kind text, p_header text[]) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  with c as (select * from private.sheet_columns(p_kind, p_header)),
  k as (select x.* from public.sheet_kinds() x where x.kind = p_kind),
  need as (
    select u.h from k, unnest(k.columns) with ordinality u(h, o)
    where u.h in (select i.header from private.sheet_columns(p_kind, k.columns) i where i.required)
      and u.h not in (select c.header from c)
  )
  select jsonb_build_object(
    'used', coalesce((select jsonb_agg(c.header order by c.ord) from c where c.part <> 'unused'), '[]'),
    'unused', coalesce((select jsonb_agg(c.header order by c.ord) from c where c.part = 'unused' and c.header not in ('', 'panel_state', 'panel_id') and c.problem is null), '[]'),
    'missing', coalesce((select jsonb_agg(u.h order by u.o) from k, unnest(k.columns) with ordinality u(h, o) where u.h not in (select c.header from c)), '[]'),
    'may_add', coalesce((select jsonb_agg(u.h order by u.o) from k, unnest(k.extras || k.shown) with ordinality u(h, o) where u.h not in (select c.header from c)), '[]'),
    'problem', coalesce(
      (select 'The sheet has a column "' || c.header || '". Passwords, codes, bank, card, PAN and Aadhaar numbers are never kept here or in a connected sheet. Take the column out of the sheet.'
       from c where private.sheet_forbidden_heading(c.header) limit 1),
      (select 'The heading "' || c.header || '" ' || c.problem || '.' from c where c.problem is not null limit 1),
      (select 'The first row has no heading "' || string_agg(need.h, '", "') || '". Write it as in the template.' from need having count(*) > 0)));
$$;

revoke all on function private.sheet_heading(text), private.sheet_cell(jsonb, regtype, text), private.sheet_forbidden_heading(text),
  private.luhn_ok(text), private.verhoeff_ok(text), private.sheet_forbidden(text, text), private.sheet_show(jsonb, text, regtype, regclass, text, text), private.sheet_columns(text, text[]),
  private.sheet_header_notes(text, text[]) from public, anon, authenticated;
grant execute on function private.sheet_heading(text), private.sheet_cell(jsonb, regtype, text), private.sheet_forbidden_heading(text),
  private.luhn_ok(text), private.verhoeff_ok(text), private.sheet_forbidden(text, text), private.sheet_columns(text, text[]), private.sheet_header_notes(text, text[]) to authenticated, service_role;
grant execute on function private.sheet_show(jsonb, text, regtype, regclass, text, text) to service_role;

-- =====================================================================================================
-- D. A row and its record
-- =====================================================================================================
-- The record behind a row, whole. Only for the run (service role); what goes back into the sheet is chosen below.
create function private.sheet_current(p_table regclass, p_id_col text, p_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  execute format('select to_jsonb(t) from %s t where t.%I = $1', p_table, p_id_col) into v using p_id;
  return v;
end $$;

-- The record a new row speaks of, and how it was found:
--   key    the same slug, address, number, code, or whatever is unique in that table; a payment by its invoice, amount, day
--          and reference
--   gone   the same in every filled cell as a record whose row in this tab is gone: the row came back without its id
--   same   the same in every filled cell as a record that no row of this tab stands for (it was loaded as a file, or typed)
--   live   the same in every filled cell as another row of this tab
-- The caller still has to see it (sheet_rows_take asks as the person).
create function private.sheet_find(p_tab uuid, p_table regclass, p_id_col text, p_rec jsonb) returns table (id uuid, how text)
  language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  x record;
  v uuid;
  v_where text;
  v_filled text[] := array(select k from jsonb_each(p_rec) e(k, j) where jsonb_typeof(j) <> 'null');
  v_has text[] := array(select a.attname::text from pg_catalog.pg_attribute a where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped);
begin
  if p_table = 'public.contracts'::regclass and p_rec ->> 'number' is not null then
    return query select c.id, 'key'::text from public.contracts c where private.contract_number_key(c.number) = private.contract_number_key(p_rec ->> 'number') limit 1;
    return;
  elsif p_table = 'public.payments'::regclass and p_rec ->> 'reference' is not null then
    return query select p.id, 'key'::text from public.payments p
      where p.invoice_id = (p_rec ->> 'invoice_id')::uuid and p.amount = (p_rec ->> 'amount')::bigint and p.received_on = (p_rec ->> 'received_on')::date
        and private.payment_reference_key(p.reference) = private.payment_reference_key(p_rec ->> 'reference') and p.cancelled_at is null limit 1;
    if found then
      return;
    end if;
  elsif p_table = 'public.projects'::regclass and p_rec ->> 'name' is not null then
    -- It has no number of its own that anybody types. The tab of the money names the same projects as the tab of the team.
    return query select p.id, 'key'::text from public.projects p
      where p.brand_id is not distinct from (p_rec ->> 'brand_id')::uuid and lower(btrim(p.name)) = lower(btrim(p_rec ->> 'name'))
        and p.status::text <> 'cancelled'
        and not exists (select 1 from public.sheet_rows r where r.tab_id = p_tab and r.record_id = p.id and r.gone_at is null)
      order by p.created_at desc limit 1;
    if found then
      return;
    end if;
  end if;
  for x in
    select array_agg(a.attname::text) as cols
    from pg_catalog.pg_index i cross join lateral unnest(i.indkey::int2[]) k(n)
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n
    where i.indrelid = p_table and i.indisunique and i.indpred is null and i.indexprs is null
    group by i.indexrelid
  loop
    continue when not x.cols <@ v_filled;
    select string_agg(format('t.%1$I = n.%1$I', c), ' and ') into v_where from unnest(x.cols) c;
    execute format('select t.%I from %s t, jsonb_populate_record(null::%s, $1) n where %s limit 1', p_id_col, p_table, p_table, v_where)
      into v using p_rec;
    if v is not null then
      return query select v, 'key'::text;
      return;
    end if;
  end loop;
  if cardinality(v_filled) < 2 then
    return;
  end if;
  select string_agg(format('t.%1$I is not distinct from n.%1$I', c), ' and ') into v_where from unnest(v_filled) c;
  v_where := v_where || case when 'archived_at' = any (v_has) then ' and t.archived_at is null' else '' end
                     || case when 'cancelled_at' = any (v_has) then ' and t.cancelled_at is null' else '' end
                     || case when 'stage' = any (v_has) then ' and t.stage::text <> ''lost''' else '' end
                     || case when 'status' = any (v_has) then ' and t.status::text not in (''cancelled'', ''void'')' else '' end;
  return query execute format(
    'select z.id, z.how from (
       select t.%1$I as id, case when exists (select 1 from public.sheet_rows r where r.tab_id = $2 and r.record_id = t.%1$I and r.gone_at is null) then ''live''
                                 when exists (select 1 from public.sheet_rows r where r.tab_id = $2 and r.record_id = t.%1$I) then ''gone'' else ''same'' end as how
       from %2$s t, jsonb_populate_record(null::%2$s, $1) n where %3$s) z
     order by array_position(array[''gone'', ''same'', ''live''], z.how), z.id limit 1', p_id_col, p_table, v_where) using p_rec, p_tab;
end $$;

-- Roles that are given in the panel, or with a take-over that named the person and was confirmed.
create function private.leading_roles() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{founder,business_head,digital_marketing_head,operations_head,sales_head,hr,finance,portal_admin}'::text[];
$$;

-- The heading of a kind that says who leads or manages.
create function private.sheet_boss(p_kind text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_kind when 'people' then 'manager_work_email' when 'departments' then 'lead_person_work_email' when 'business_units' then 'head_person_work_email' end;
$$;

-- An error of the database in the words of the import (public.import_rows has the same cases): the heading, then what is wrong.
create function private.sheet_says(p_kind text, p_state text, p_message text, p_column text, p_constraint text, p_cols jsonb) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_cols text[];
  v_col text := nullif(p_column, '');
  v_head text;
  v_said text;
  v_table regclass := to_regclass('public.' || quote_ident(p_kind));
begin
  if nullif(p_constraint, '') is not null then
    select array_agg(a.attname::text order by k.n) into v_cols
    from (select c.conkey::int2[] as ks from pg_catalog.pg_constraint c where c.conrelid = v_table and c.conname = p_constraint
          union all
          select i.indkey::int2[] from pg_catalog.pg_index i join pg_catalog.pg_class ic on ic.oid = i.indexrelid
          where i.indrelid = v_table and ic.relname = p_constraint limit 1) s
    cross join lateral unnest(s.ks) with ordinality k(attnum, n)
    join pg_catalog.pg_attribute a on a.attrelid = v_table and a.attnum = k.attnum;
  end if;
  if v_col is null and p_message ~ ('^' || p_kind || '\.[a-z_]+') then
    v_col := substring(p_message from '^' || p_kind || '\.([a-z_]+)');
  end if;
  v_col := coalesce(v_col, v_cols[1]);
  -- A column that the sheet does not have: as the template calls it.
  v_head := coalesce(p_cols ->> v_col, (
    select left(a.attname, -3) || '_' || private.import_nk(c.confrelid::regclass)
    from pg_catalog.pg_constraint c join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = v_table and c.contype = 'f' and cardinality(c.conkey) = 1 and a.attname = v_col and v_col ~ '_id$'
      and private.import_nk(c.confrelid::regclass) is not null limit 1), v_col);
  v_said := case
    when p_state = '23502' then 'is required'
    when p_state = '23505' then 'is there already: another record has the same '
      || coalesce((select string_agg(coalesce(p_cols ->> c, c), ', ') from unnest(v_cols) c), 'key')
    when p_state = '23503' then 'refers to something that does not exist'
    when p_state in ('23514', '23P01') and p_constraint <> '' then private.import_rule(p_constraint)
    when p_state = '42501' and p_message ~ '^new row violates row-level security' then
      'the person this sheet acts for may not write this in the panel'
    when p_state = '42501' and p_message ~ '^permission denied' then 'the person this sheet acts for may not write this in the panel'
    when p_state in ('22023', '42501', 'P0001', '23514', '22008', '55000') then private.import_say(p_message)
    -- Anything else is a fault of ours: its text is not shown, the code is for whoever looks into it.
    else 'could not be saved (code ' || p_state || '); tell the Portal Admin' end;
  if p_state = '42501' or v_head is null or p_state not in ('23502', '23505', '23503', '23514', '23P01') then
    return v_said;
  end if;
  return v_head || ': ' || v_said;
end $$;

-- "Saved 3:42 pm", in India; with the day when it was not today.
create function private.sheet_time(p_at timestamptz) returns text
  language sql stable set search_path = public, pg_temp as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'DD Mon, ') || ltrim(to_char(p_at at time zone 'Asia/Kolkata', 'HH12:MI am'), '0');
$$;

-- What the state column says.
create function private.sheet_state_text(p_status public.sheet_row_status, p_message text, p_at timestamptz) returns text
  language sql stable set search_path = public, pg_temp as $$
  select left(case p_status
    when 'saved' then 'Saved ' || private.sheet_time(p_at) || coalesce('. ' || p_message, '')
    when 'incomplete' then 'Not complete yet: ' || coalesce(p_message, '')
    when 'waiting' then 'Waiting: ' || coalesce(p_message, '') || '. It is tried again by itself.'
    when 'refused' then 'Not saved: ' || coalesce(p_message, '')
    else 'No longer in the sheet' end, 500);
$$;

-- May what the panel has in this column be written into the sheet of that role? Hidden columns (fees, costs, contact
-- details) only for the roles that read them in the panel.
create function private.sheet_may_show(p_kind text, p_col text, p_role public.app_role) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select pg_catalog.has_column_privilege('authenticated', to_regclass('public.' || quote_ident(p_kind)), p_col, 'SELECT')
      or (p_kind = 'people_private' and p_role = 'hr')
      or (p_kind <> 'people_private' and p_role in ('founder', 'business_head'))
      or (p_kind = 'people_costs' and p_role in ('finance', 'hr'))
      or (p_kind in ('contracts', 'contract_services') and p_role in ('finance', 'sales_head'));
$$;

-- Does this run still hold its file? Then for two minutes more. One that was too slow lost its turn, and writes nothing.
create function public.sheet_hold(p_run uuid) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.sheet_files f set busy_until = clock_timestamp() + interval '2 minutes' where f.run_id = p_run and f.busy_until > clock_timestamp() and f.status <> 'off';
  return found;
end $$;
revoke all on function public.sheet_hold(uuid) from public, anon, authenticated;
grant execute on function public.sheet_hold(uuid) to service_role;

-- What a run needs to know of a tab, or null when it may not run.
create function private.sheet_tab_for(p_tab uuid, p_dry boolean) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('kind', b.kind, 'status', b.status, 'auth', p.auth_user_id, 'person', p.id, 'role', p.role,
           'leaders', b.leaders, 'department', (select d.code from public.departments d where d.id = b.department_id),
           'source', left('Google Sheet "' || coalesce(f.title, 'without a name') || '", tab ' || b.title, 300))
  from public.sheet_tabs b join public.sheet_files f on f.id = b.file_id join public.people p on p.id = b.person_id
  -- Only a kind of the list, whatever stands on the tab: a daily update never comes from a sheet.
  where b.id = p_tab and b.kind in (select k.kind from public.sheet_kinds() k) and p.auth_user_id is not null and auth_hooks.person_has_access(p.id)
    and case when p_dry then b.status = 'checking' else b.status in ('first', 'live') and p.role = b.person_role and f.status <> 'off' end;
$$;

-- A column that is kept out of the file of the team (what a project is worth): only in a file that holds no work of the team
-- and that nobody can open who may not read it in the panel. Why not, in words, or null.
create function private.sheet_apart_wrong(p_tab uuid, p_header text[]) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (with h as (select x.h, b.file_id, f.shared, (select c.readers from public.sheet_kinds() c where c.kind = 'contracts') as readers
             from public.sheet_tabs b join public.sheet_files f on f.id = b.file_id join public.sheet_kinds() k on k.kind = b.kind
             cross join lateral (select private.sheet_heading(u) as h from unnest(p_header) u) x where b.id = p_tab and x.h = any (k.apart) limit 1)
  select 'The heading "' || h.h || '" does not belong in this file, because '
         || case when exists (select 1 from public.sheet_tabs o join public.sheet_kinds() k on k.kind = o.kind
                              where o.file_id = h.file_id and o.id <> p_tab and o.status <> 'off' and coalesce(o.stopped_for, '') !~ '^This tab is not in the file'
                                and k.book = 'daily' and not exists (select 1 from unnest(o.header) u where private.sheet_heading(u) = any (k.apart)))
                      then 'the work of the team stands in it too'
                 when h.shared is null then 'Google does not say who can open it'
                 when h.shared ? 'anyone' or h.shared ? 'domain' then 'it is open to more than a few people'
                 when exists (select 1 from jsonb_array_elements(h.shared -> 'people') e
                              where e ->> 'email' is distinct from (public.sheets_key()::jsonb ->> 'client_email')
                                and not exists (select 1 from public.people p where p.work_email = (e ->> 'email')::extensions.citext and p.role::text = any (h.readers) and auth_hooks.person_has_access(p.id)))
                      then 'somebody can open it who may not read that in the panel' end
         || '. Take the column out; it stands in Kiganto-money.'
  from h);
end $$;

-- With money, rows belong together that are about the same invoice, client, deal, contract or scope.
create function private.sheet_money_group(p_kind text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_kind when 'payments' then 'invoice_id' when 'invoices' then 'brand_id' when 'contracts' then 'brand_id' when 'proposals' then 'opportunity_id'
                     when 'contract_services' then 'contract_id' when 'sows' then 'contract_id' when 'sow_items' then 'sow_id' end;
$$;

-- The row that is gone, or whose cells went elsewhere, and that a new row may be: the closest one. A cell tells more the fewer
-- rows say the same in it: an amount more than a client. Money is asked about for 60 days whatever it says, as long as it is
-- about the same thing; everything else for a day, and only when one cell
-- is another one, or two fifths of what the row tells are the same, or half of the cells while
-- rows of this tab are held, or were today: then ids were taken off lines that belonged to another record.
-- What was asked once stays asked until somebody answers, whatever is typed meanwhile (p_asked).
create function private.sheet_before(p_tab uuid, p_kind text, p_table regclass, p_id_col text, p_text jsonb, p_group text, p_value text, p_not uuid[], p_asked uuid) returns setof public.sheet_rows
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[]; v_too uuid[]; v_by uuid[];
  v_mess boolean;
begin
  select array_agg(x.id) into v_ids from public.sheet_rows x join public.sheet_tabs b on b.id = x.tab_id
  where (x.tab_id = p_tab or p_group is not null and b.kind = p_kind) and x.record_id is not null and (x.gone_at > now() - case when p_group is null then interval '1 day' else interval '60 days' end or x.held and x.gone_at is null)
    and not x.record_id = any (p_not)
    and not exists (select 1 from public.sheet_rows o where o.record_id = x.record_id and o.id <> x.id and o.gone_at is null and not o.held);
  if v_ids is null then
    return;
  end if;
  v_mess := exists (select 1 from public.sheet_rows x where x.tab_id = p_tab and x.held and coalesce(x.gone_at, now()) > now() - interval '1 day');
  if p_group is not null then
    execute format('select array_agg(x.id) from public.sheet_rows x join %1$s t on t.%2$I = x.record_id where x.id = any ($1) and (t.%3$I::text = $2 or t.%2$I = $3) %4$s', p_table, p_id_col, p_group,
                   case when exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = p_table and a.attname = 'cancelled_at' and not a.attisdropped) then 'and t.cancelled_at is null' else '' end)
      into v_ids using v_ids, p_value, p_asked;
  end if;
  -- A row that was asked about, and was cut out in its turn before anybody answered, stands for the record it was asked about.
  select array_agg(x.id), array_agg(m.id) into v_too, v_by
  from (select r.id, r.same_as from public.sheet_rows r where r.same_as = any (array(select z.record_id from public.sheet_rows z where z.id = any (v_ids)))
          and r.record_id is null and r.gone_at > now() - interval '1 day') m join public.sheet_rows x on x.record_id = m.same_as where x.id = any (v_ids);
  return query
  with e as materialized (select z.key as h, z.value as v from jsonb_each_text(p_text) z),
  -- (The rows of the tab are read once, not once for each cell.)
  c as materialized (select e.h, e.v, 1.0 / greatest(1, count(r.id) filter (where r.seen ->> e.h = e.v)) as w from e left join public.sheet_rows r on r.tab_id = p_tab group by e.h, e.v),
  y as materialized (select u.id, x.seen from unnest(v_ids || v_too, v_ids || v_by) u(id, by) join public.sheet_rows x on x.id = u.by),
  s as (select u.id, coalesce(sum(c.w) filter (where u.seen ->> c.h = c.v), 0) / sum(c.w) as part,
               count(*) filter (where u.seen ->> c.h = c.v) >= greatest(2, case when v_mess then (count(*) + 1) / 2 else count(*) - 1 end) as one from (select y.*, row_number() over () as no from y) u cross join c group by u.id, u.no)
  select x.* from s join public.sheet_rows x on x.id = s.id
  where p_group is not null or s.one or s.part >= 0.4 or x.record_id = p_asked order by x.record_id is not distinct from p_asked desc, s.part desc, x.gone_at desc nulls first, x.row_no limit 1;
end $$;

create function private.sheet_question(p_kind text, p_no int, p_seen jsonb) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select 'row ' || coalesce(p_no::text, '?') || ' with ' || k.word || coalesce(' ' || nullif(concat_ws(', ',
           p_seen ->> 'number', p_seen ->> 'title', p_seen ->> 'name', p_seen ->> 'service_code', p_seen ->> 'deliverable', left(p_seen ->> 'summary', 60),
           coalesce(p_seen ->> 'amount_inr', p_seen ->> 'value_inr', p_seen ->> 'monthly_fee_inr') || ' rupees', coalesce(p_seen ->> 'received_on', p_seen ->> 'issued_on', p_seen ->> 'due_at', p_seen ->> 'start_on')), ''), '')
         || ' is no longer in the sheet. Is this the same one, corrected? Say so in the panel, under Admin, Google Sheets. Until then it is not saved'
  from (select case p_kind when 'payments' then 'the payment of' when 'invoices' then 'the invoice' when 'proposals' then 'the offer' when 'contracts' then 'the contract'
                           when 'contract_services' then 'the service' when 'sows' then 'the scope of work' when 'sow_items' then 'the line' when 'tasks' then 'the task' when 'client_issues' then 'the issue'
                           else 'the record' end as word) k;
$$;

-- Takes rows of a tab as they stand in the sheet and brings the records up to them, each row by itself.
--   p_run      the run that holds the file: one that lost its turn writes nothing
--   p_header   the first row; p_rows [{id, n, hash, v: [cell, ...], tell: say its state again}] with the cells as Google gives them
--   p_dry      check only: everything is undone and nothing is kept
-- Only what changed in the sheet since the two last agreed is written. A cell that was changed in the panel as well keeps
-- the panel's value, and the row says so. Every write is made as the person the tab acts for (role and JWT claims of a
-- signed-in request), so row security, the guards and the messages are those of the panel; this function has no rights of
-- its own over a record. One call at a time for a tab. It stops after 4 seconds (the caller sends the rest again): a call may take 8.
create function public.sheet_rows_take(p_tab uuid, p_header text[], p_rows jsonb, p_dry boolean default false, p_run uuid default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_variable
declare
  v_lead text[] := private.leading_roles();  -- read here: below the role is that of the person
  c_end timestamptz;
  t jsonb;
  v_kind text;
  v_table regclass;
  v_id_col text;
  v_role_was text := coalesce(nullif(current_setting('role', true), ''), 'none');
  v_claims_was text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub_was text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_me text;
  v_first boolean;
  v_quiet boolean;
  v_late text;  -- the team is saved, and its lead is not here yet
  v_boss int; v_boss_ok boolean;  -- the column that says who leads or manages, and whether this row may fill it
  a_text jsonb[] := '{}'; a_raw jsonb[] := '{}'; a_secret text[] := '{}'; a_key text[] := '{}';
  v_how text; v_ask uuid; v_answer text; v_not uuid[];
  v_from public.sheet_rows;  -- what sheet and panel last agreed on: of this row, or of the one whose record it takes over
  g public.sheet_rows; v_group text;
  v_heads jsonb := '{}';     -- column -> heading, for messages
  m record;
  a_head text[] := '{}'; a_col text[] := '{}'; a_kind text[] := '{}'; a_typ regtype[] := '{}'; a_typmod int[] := '{}';
  a_rtab regclass[] := '{}'; a_rkey text[] := '{}'; a_rcol text[] := '{}'; a_byid boolean[] := '{}'; a_part text[] := '{}';
  a_req boolean[] := '{}'; a_ord int[] := '{}'; a_show boolean[] := '{}';
  v_n int := 0;
  v_item jsonb;
  r public.sheet_rows;
  v_key text; v_text jsonb; v_raw jsonb; v_was jsonb;
  v_changed boolean[]; v_val jsonb[]; v_kept text[];
  v_rec jsonb; v_later jsonb; v_cols text[]; v_id uuid; v_cur jsonb; v_new boolean;
  v_blank text[]; v_bad text[]; v_wait text[];
  v_status public.sheet_row_status; v_message text; v_set jsonb; v_panel jsonb; v_owed jsonb;
  v_state text; v_msg text; v_colname text; v_cons text; v_count int; v_word text;
  v_done int := 0; v_saved int := 0; v_out jsonb := '[]';
  i int;
begin
  -- Two runs that overlap wait for each other here: the second one then finds the rows of the first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sheet_rows_take'), pg_catalog.hashtext(p_tab::text));
  c_end := clock_timestamp() + interval '4 seconds';
  t := private.sheet_tab_for(p_tab, p_dry);
  if t is null or (p_run is not null and not public.sheet_hold(p_run)) or private.sheet_apart_wrong(p_tab, p_header) is not null then
    return jsonb_build_object('stopped', true, 'done', 0, 'rows', '[]'::jsonb);
  end if;
  v_kind := t ->> 'kind'; v_me := t ->> 'auth'; v_first := t ->> 'status' = 'first';
  v_table := to_regclass('public.' || quote_ident(v_kind));
  v_id_col := case v_kind when 'people_private' then 'person_id' else 'id' end;

  -- The headings, with the column rights of the person.
  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_me, true);
  perform set_config('role', 'authenticated', true);
  for m in select * from private.sheet_columns(v_kind, p_header) c where c.part <> 'unused' and c.problem is null order by c.ord loop
    v_n := v_n + 1;
    a_head := a_head || m.header; a_col := a_col || m.col; a_kind := a_kind || m.kind; a_typ := a_typ || m.typ;
    a_typmod := a_typmod || m.typmod; a_rtab := a_rtab || m.ref_table; a_rkey := a_rkey || m.ref_key; a_rcol := a_rcol || m.ref_col;
    a_byid := a_byid || m.by_id; a_part := a_part || m.part; a_req := a_req || m.required; a_ord := a_ord || m.ord;
    if m.part <> 'check' then
      v_heads := v_heads || jsonb_build_object(m.col, m.header);
    end if;
  end loop;
  perform set_config('role', v_role_was, true);
  for i in 1 .. v_n loop
    a_show := a_show || coalesce(private.sheet_may_show(v_kind, a_col[i], (t ->> 'role')::public.app_role), false);
  end loop;

  perform set_config('kiganto.source', t ->> 'source', true);
  -- The first take-over is quiet, as a load is; contracts, scopes and invoices of a sheet follow the rules of a load always.
  perform set_config('kiganto.import_cells', '', true);

  -- What every row says, without what never may stand in a sheet: that is refused, and kept nowhere (G-07).
  for v_item in select e.value from jsonb_array_elements(p_rows) e loop
    v_text := '{}'; v_raw := '{}'; v_word := null;
    for i in 1 .. v_n loop
      v_msg := private.sheet_cell(v_item -> 'v' -> (a_ord[i] - 1), a_typ[i], a_col[i]);
      continue when v_msg is null;
      if private.sheet_forbidden(a_col[i], v_msg) is not null then
        v_word := concat_ws('; ', v_word, a_head[i] || ': ' || private.sheet_forbidden(a_col[i], v_msg));
      elsif a_part[i] = 'shown' then
        v_raw := v_raw || jsonb_build_object(a_head[i], v_msg);
      else
        v_text := v_text || jsonb_build_object(a_head[i], v_msg);
      end if;
    end loop;
    a_text := a_text || v_text; a_raw := a_raw || v_raw; a_secret := a_secret || coalesce(v_word, ''); a_key := a_key || (v_item ->> 'id');
  end loop;
  for v_item in select e.value from jsonb_array_elements(p_rows) e loop
    exit when v_done > 0 and clock_timestamp() > c_end;
    v_done := v_done + 1;
    v_key := v_item ->> 'id';
    v_text := a_text[v_done]; v_raw := a_raw[v_done];
    r := null;
    if not p_dry then
      select x.* into r from public.sheet_rows x where x.tab_id = p_tab and x.row_key = v_key;
      -- An emptied row in which something else was typed since, or whose record stands in another row by now, is a new row.
      -- The old one stays, as gone, so that its record is still found (private.sheet_before).
      if r.gone_at is not null and v_text <> '{}' and (v_text is distinct from r.seen
           or exists (select 1 from public.sheet_rows x where x.tab_id = p_tab and x.record_id = r.record_id and x.gone_at is null)) then
        update public.sheet_rows x set row_key = gen_random_uuid()::text where x.id = r.id;
        r := null;
      end if;
    end if;
    -- A row that waited during the take-over still belongs to it, as long as nobody changed it.
    v_quiet := v_first or (r.from_start and (r.record_id is null or r.status = 'waiting') and r.seen_hash = v_item ->> 'hash');
    v_quiet := coalesce(v_quiet, false);
    -- Who leads a team or a branch, and who somebody reports to: filled by the take-over of the Founder or the Business Head,
    -- as it was shown and confirmed; afterwards only in the panel.
    v_boss := array_position(a_head, private.sheet_boss(v_kind));
    v_boss_ok := v_boss is not null and v_quiet and t ->> 'role' in ('founder', 'business_head')
      and exists (select 1 from jsonb_array_elements(case jsonb_typeof(t -> 'leaders') when 'array' then t -> 'leaders' else '[]' end) l
                  where l ->> 'role' = case v_kind when 'people' then 'manager' else 'lead' end
                    and l ->> 'email' = lower(btrim(v_text ->> a_head[v_boss])) and l ->> 'of' = lower(btrim(v_text ->> case v_kind when 'people' then 'work_email' else 'code' end)));
    perform set_config('kiganto.quiet', case when v_quiet then 'on' else '' end, true);
    perform set_config('kiganto.import_sheet',
      case when v_quiet or v_kind in ('contracts', 'contract_services', 'sows', 'sow_items', 'invoices') then v_kind else '' end, true);
    -- Every cell was emptied: the row is gone, the record stays (G-02).
    if v_text = '{}' and a_secret[v_done] = '' then
      if r.id is not null and r.status <> 'gone' then
        update public.sheet_rows x set status = 'gone', gone_at = now(), message = null, seen_hash = v_item ->> 'hash', row_no = (v_item ->> 'n')::int, updated_at = now()
        where x.id = r.id;
        v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', 'gone', 'text', '', 'set', '{}'::jsonb);
      end if;
      continue;
    end if;
    -- Held (sheet_rows_here): until its own cells are back, or its id is taken away. Not because somebody types on in it.
    if r.held and v_text is distinct from r.seen then
      update public.sheet_rows x set row_no = (v_item ->> 'n')::int, seen_hash = v_item ->> 'hash', updated_at = now() where x.id = r.id;
      v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', 'refused', 'text', private.sheet_state_text('refused', r.message, now()), 'set', '{}'::jsonb);
      continue;
    end if;

    v_status := 'saved'; v_message := null; v_set := '{}'; v_owed := '{}'; v_kept := '{}'; v_id := r.record_id; v_new := false;
    v_blank := '{}'; v_bad := '{}'; v_wait := '{}'; v_rec := '{}'; v_later := '{}'; v_cur := null;
    v_was := coalesce(r.cells, '{}');
    v_late := null; v_ask := null; v_answer := case when r.seen = v_text then r.answer end;
    -- What somebody said holds for the row as it was then: other cells may stand in this line by now.
    v_not := case when r.seen = v_text then coalesce(r.not_same, '{}') || case when v_answer = 'other' then array[r.same_as] else '{}' end else '{}' end; v_from := r;
    v_changed := '{}'; v_val := array_fill(null::jsonb, array[greatest(v_n, 1)]);
    for i in 1 .. v_n loop
      v_changed := v_changed || (a_part[i] <> 'shown' and (v_id is null or (v_text ->> a_head[i]) is distinct from (v_was ->> a_head[i])));
      if v_changed[i] and a_req[i] and v_text ->> a_head[i] is null then
        v_blank := v_blank || a_head[i];
      end if;
    end loop;

    if a_secret[v_done] <> '' then
      v_status := 'refused';
      v_message := a_secret[v_done];
    elsif cardinality(v_blank) > 0 then
      v_status := case when v_id is null then 'incomplete' else 'refused' end;
      v_message := array_to_string(v_blank, ', ') || case when cardinality(v_blank) = 1 then ' is empty' else ' are empty' end;
    else
    begin
      perform set_config('role', 'authenticated', true);
      -- 1. The cells that changed, checked and turned into values with the import's own functions.
      for i in 1 .. v_n loop
        continue when not v_changed[i] or v_text ->> a_head[i] is null;
        begin
          perform private.import_cell_check(coalesce(a_col[i], a_head[i]), a_typ[i], v_text ->> a_head[i]);
          if v_text ->> a_head[i] ~* '^loading *(\.\.\.|…)$' then
            raise exception using errcode = '22023', message = 'no value yet: the sheet is still working it out';
          end if;
          v_val[i] := case when a_kind[i] = 'scope' then private.import_scope(v_text ->> a_head[i], v_text ->> 'scope_type')
                           when a_rtab[i] is not null then private.import_ref(a_rtab[i], a_rkey[i], a_rcol[i], a_byid[i], v_text ->> a_head[i])
                           else private.import_cell(v_text ->> a_head[i], a_typ[i], a_typmod[i], a_kind[i] = 'money') end;
        exception when others then
          v_word := replace(replace(replace(sqlerrm, ', type the number again and save', ' and type the number again'), ' and save the file as CSV UTF-8', ''),
                            'is not a valid time without time zone', 'is not a time; write it like 15:00');
          if i = v_boss and v_boss_ok and v_kind <> 'people' and v_word ~ '^no person' then
            -- The lead belongs to the team and the team has a lead: the team comes first, or both would wait for ever.
            v_late := a_head[i] || ': ' || v_word || '. The rest of the row is saved';
            v_changed[i] := false;
          elsif v_word ~ '^no value yet' or (a_rtab[i] is not null or a_kind[i] = 'scope') and v_word ~ '^(no |nothing has|is not one of the codes)' then
            v_wait := v_wait || (a_head[i] || ': ' || v_word);
          else
            v_bad := v_bad || (a_head[i] || ': ' || v_word);
          end if;
        end;
      end loop;
      if cardinality(v_bad) > 0 or cardinality(v_wait) > 0 then
        raise exception using errcode = 'KS001';
      end if;
      for i in 1 .. v_n loop
        continue when a_part[i] = 'shown' or not v_changed[i];
        if a_part[i] = 'check' then
          v_rec := v_rec || jsonb_build_object(a_head[i], v_val[i]);
        elsif a_part[i] = 'plain' then
          v_rec := v_rec || jsonb_build_object(a_col[i], v_val[i]);
        end if;
      end loop;
      -- The team of the sheet, where the row names none.
      if v_id is null and t ->> 'department' is not null and 'department_id' = any (a_col) and v_rec ->> 'department_id' is null then
        v_rec := v_rec || jsonb_build_object('department_id', private.import_ref('public.departments'::regclass, 'code', 'id', false, t ->> 'department'));
      end if;

      -- 2. New, or a record that is there already.
      if v_id is null then
        perform set_config('role', v_role_was, true);
        v_how := null;
        select f.id, f.how into v_id, v_how
        from private.sheet_find(p_tab, v_table, v_id_col, (select coalesce(jsonb_object_agg(e.k, e.j), '{}') from jsonb_each(v_rec) e(k, j)
                                                           where e.k = any (a_col) and jsonb_typeof(e.j) <> 'null')) f;
        g := null;
        if v_id is not null and not p_dry then
          select x.* into g from public.sheet_rows x where x.tab_id = p_tab and x.record_id = v_id and x.row_key <> v_key order by x.gone_at is null desc limit 1;
        end if;
        if g.id is not null and g.gone_at is null and not g.held then
          v_bad := array[case when v_how = 'key' then 'the same record is in row ' || coalesce(g.row_no::text, '?') || ' already; keep one of the two'
                              else 'the same as row ' || coalesce(g.row_no::text, '?') || ' in every cell. Change what is different, or take one of the two rows away' end];
          raise exception using errcode = 'KS001';
        elsif g.id is null and v_how = 'same' and v_kind in ('payments', 'invoices') and not p_dry then
          -- Never guessed with money.
          if v_id = any (v_not) then
            v_id := null;
          elsif v_answer = 'same' and r.same_as = v_id then
            v_ask := v_id;
          else
            v_ask := v_id; v_answer := null;
            v_bad := array[case v_kind when 'payments' then 'a payment of the same amount on the same day is in the panel already. Is it this one? Say so in the panel, under Admin, Google Sheets. If it is a second one, write its own reference'
                                       else 'an invoice that says the same is in the panel already. Is it this one? Say so in the panel, under Admin, Google Sheets. If it is another one, write its own number' end];
            raise exception using errcode = 'KS001';
          end if;
        end if;
        -- Nothing says the same. But a row that is gone, or lost its cells to another one, may be this one, corrected: with money
        -- somebody says so whenever it is about the same invoice, client or contract; else when it says nearly the same.
        if v_id is null and not p_dry then
          v_group := private.sheet_money_group(v_kind);
          select x.* into g from private.sheet_before(p_tab, v_kind, v_table, v_id_col, v_text, v_group, v_rec ->> v_group, v_not, r.same_as) x;
          if g.id is not null then
            v_ask := g.record_id;
            if v_answer = 'same' and r.same_as = g.record_id then
              v_id := g.record_id;
            else
              v_answer := null;
              v_bad := array[private.sheet_question(v_kind, g.row_no, g.seen)];
              raise exception using errcode = 'KS001';
            end if;
          end if;
        end if;
        -- The record goes over to this row, with what sheet and panel last agreed on: what differs is a change like any other.
        if v_id is not null and g.id is not null then
          v_from := g;
          update public.sheet_rows x set record_id = null, held = false, cells = null, panel = null, owed = null where x.id = g.id;
          for i in 1 .. v_n loop
            v_changed[i] := a_part[i] <> 'shown' and (v_text ->> a_head[i]) is distinct from (g.cells ->> a_head[i]);
          end loop;
        end if;
        perform set_config('role', 'authenticated', true);
        if v_id is not null then
          execute format('select count(*) from %s x where x.%I = $1', v_table, v_id_col) into v_count using v_id;
          if v_count = 0 then
            v_bad := array['there already, but the person this sheet acts for may not see it'];
            raise exception using errcode = 'KS001';
          end if;
        else
          v_new := true;
          -- Whoever can edit the sheet would hand out the rights of the person it acts for. So a leading role comes in only
          -- with the take-over, and only for the people who were named on the page and confirmed.
          if v_kind = 'people' and not p_dry and v_rec ->> 'role' = any (v_lead)
             and not (v_quiet and exists (select 1 from jsonb_array_elements(case jsonb_typeof(t -> 'leaders') when 'array' then t -> 'leaders' else '[]' end) l
                                          where l ->> 'email' = lower(v_rec ->> 'work_email') and l ->> 'role' = v_rec ->> 'role')) then
            v_bad := array['role: ' || case when v_quiet then 'this person was not among those named and confirmed at the take-over. Add them in the panel, under People'
                                            else 'this role is given in the panel only, under People or Access mapping' end];
            raise exception using errcode = 'KS001';
          end if;
          if v_kind in ('departments', 'business_units') and not p_dry and v_rec ->> a_col[v_boss] is not null and not v_boss_ok then
            v_bad := array[a_head[v_boss] || ': who leads a team or a branch is set in the panel' || case when v_quiet then ', unless the Founder or the Business Head confirmed it at the take-over' else ' only' end || '. Empty this cell, then the row is saved'];
            raise exception using errcode = 'KS001';
          end if;
          select private.import_say(e ->> 'message') into v_word from jsonb_array_elements(private.import_row_problems(v_kind, (v_item ->> 'n')::int, a_head, v_rec)) e limit 1;
          if v_word is not null then
            v_bad := array[v_word];
            raise exception using errcode = 'KS001';
          end if;
          v_cols := array(select e.k from jsonb_each(v_rec) e(k, j) where e.k = any (a_col) and jsonb_typeof(e.j) <> 'null');
          if v_kind in ('tasks', 'requisitions', 'blockers') then
            v_word := case v_kind when 'tasks' then 'assigned_by' when 'requisitions' then 'requested_by' else 'raised_by' end;
            v_rec := v_rec || jsonb_build_object(v_word, public.current_person_id());
            v_cols := v_cols || v_word;
          end if;
          if v_rec ->> 'department_id' is not null and not 'department_id' = any (v_cols) then
            v_cols := v_cols || 'department_id'::text;
          end if;
          execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) returning %3$I',
                         v_table, (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c), v_id_col)
            into v_id using v_rec;
        end if;
      end if;

      -- 3. What the record says now, against what the two last agreed on: only that decides who changed a cell.
      perform set_config('role', v_role_was, true);
      v_cur := private.sheet_current(v_table, v_id_col, v_id);
      if v_cur is null then
        v_bad := array['the record is not in the panel any more'];
        raise exception using errcode = 'KS001';
      end if;
      v_rec := '{}';
      for i in 1 .. v_n loop
        continue when a_part[i] not in ('plain', 'later') or not v_changed[i] or (v_new and a_part[i] = 'plain')
                      or (v_new and v_val[i] is null);
        continue when private.sheet_show(v_val[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
                      is not distinct from private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
        -- (Owed: the panel's value is on its way and the sheet did not show it yet.)
        if not v_new and (coalesce((v_from.owed -> a_head[i] ->> 'panel')::boolean, false)
                          or private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
                             is distinct from private.sheet_show(v_from.panel -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])) then
          v_kept := v_kept || a_head[i];
        elsif v_kind = 'people' and a_col[i] in ('role', 'work_email') then
          v_bad := array[case a_col[i] when 'role' then 'role: a role is changed in the panel only, under Access mapping; put back ' || (v_cur ->> 'role')
                                       else 'work_email: the address somebody signs in with is changed in the panel only, under People; put back ' || (v_cur ->> 'work_email') end];
          raise exception using errcode = 'KS001';
        elsif i = v_boss and not p_dry and not (v_boss_ok and jsonb_typeof(coalesce(v_cur -> a_col[i], 'null')) = 'null') then
          v_word := private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
          v_bad := array[a_head[i] || ': ' || case v_kind when 'people' then 'who somebody reports to' else 'who leads a team or a branch' end || ' is changed in the panel only; '
                         || coalesce('put back ' || v_word, 'empty this cell')];
          raise exception using errcode = 'KS001';
        elsif a_part[i] = 'plain' then
          v_rec := v_rec || jsonb_build_object(a_col[i], v_val[i]);
        else
          v_later := v_later || jsonb_build_object(a_col[i], v_val[i]);
        end if;
      end loop;
      perform set_config('role', 'authenticated', true);
      -- Dates and fees first, then the state: some states close a record.
      -- Only a new row follows the rules of a load; a change follows those of the panel.
      if v_kind in ('contracts', 'contract_services', 'sows', 'sow_items', 'invoices') then
        perform set_config('kiganto.import_sheet', '', true);
      end if;
      foreach v_panel in array array[v_rec, v_later] loop
        continue when v_panel = '{}';
        execute format('update %1$s t set %2$s from jsonb_populate_record(null::%1$s, $1) n where t.%3$I = $2', v_table,
                       (select string_agg(format('%1$I = n.%1$I', k), ', ') from jsonb_object_keys(v_panel) k), v_id_col)
          using v_panel, v_id;
        get diagnostics v_count = row_count;
        if v_count = 0 then
          v_bad := array['the person this sheet acts for may not change this in the panel'];
          raise exception using errcode = 'KS001';
        end if;
      end loop;
      perform set_config('role', v_role_was, true);
      if p_dry then
        raise exception using errcode = 'KS002';
      end if;
    exception
      when sqlstate 'KS002' then
        null;  -- checked, and undone
      when sqlstate 'KS001' then
        v_id := r.record_id;
        v_status := case when cardinality(v_bad) > 0 then 'refused' else 'waiting' end;
        v_message := array_to_string((case when cardinality(v_bad) > 0 then v_bad else v_wait end)[1:3], '; ');
      when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_colname = column_name, v_cons = constraint_name;
        v_id := r.record_id;
        v_status := case when v_state = '23502' and v_id is null then 'incomplete' else 'refused' end;  -- still being typed
        v_message := private.sheet_says(v_kind, v_state, v_msg, v_colname, v_cons, v_heads);
    end;
    end if;
    -- (A handler has undone the role and the claims of its block with everything else.)

    if p_dry then
      v_out := v_out || jsonb_build_object('n', v_item -> 'n', 'status', v_status, 'text', v_message);
      continue;
    end if;

    -- 4. What both sides hold now, and what the sheet still has to be told.
    if v_id is not null and v_status in ('saved', 'incomplete') then
      v_cur := private.sheet_current(v_table, v_id_col, v_id);
      v_panel := '{}';
      for i in 1 .. v_n loop
        continue when a_part[i] = 'check';
        v_panel := v_panel || jsonb_build_object(a_col[i], v_cur -> a_col[i]);
        continue when not a_show[i];
        v_word := private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
        if (coalesce(v_from.owed, '{}') ? a_head[i] and not v_changed[i])
           or v_word is distinct from (case when a_part[i] = 'shown' then v_raw ->> a_head[i]
             when v_changed[i] then private.sheet_show(v_val[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
             -- Not changed in the sheet: it still says what both agreed on, unless the panel moved on.
             when v_word is not distinct from private.sheet_show(v_from.panel -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]) then v_word
             else v_text ->> a_head[i] end) then
          v_owed := v_owed || jsonb_build_object(a_head[i], jsonb_build_object('v', v_word, 'panel',
            a_head[i] = any (v_kept) or (not v_changed[i] and coalesce((v_from.owed -> a_head[i] ->> 'panel')::boolean, false))));
          v_set := v_set || jsonb_build_object(a_head[i], jsonb_build_object('v', v_word, 't', private.sheet_type(a_kind[i], a_typ[i])));
        end if;
      end loop;
      if cardinality(v_kept) > 0 then
        v_message := concat_ws('. ', v_message, 'Kept what the panel has for ' || array_to_string(v_kept, ', ') || ', which was changed there too');
      end if;
    end if;
    if r.id is not null and r.status = v_status and v_status = 'saved' and v_late is null and v_set = '{}' and not (true = any (v_changed)) then
      -- Nothing new (our own writing, read back). Said again where its words may be gone or another row's.
      if (v_item ->> 'tell')::boolean then
        v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', r.status, 'text', private.sheet_state_text(r.status, r.message, coalesce(r.saved_at, now())), 'set', '{}'::jsonb);
      end if;
      update public.sheet_rows x set seen_hash = v_item ->> 'hash', seen = v_text, row_no = (v_item ->> 'n')::int, held = false where x.id = r.id;
      continue;
    end if;
    if v_late is not null and v_status = 'saved' then
      v_status := 'waiting'; v_message := v_late;
    else
      v_late := null;
    end if;
    insert into public.sheet_rows as x (tab_id, row_key, row_no, record_id, status, message, since, saved_at, cells, seen, seen_hash, panel, panel_at, owed, from_start, same_as, answer, not_same)
    values (p_tab, v_key, (v_item ->> 'n')::int, v_id, v_status, v_message, case when v_status <> 'saved' then now() end,
            case when v_status = 'saved' then now() end, case when v_late is not null then v_text - a_head[v_boss] when v_id is not null and v_status in ('saved', 'incomplete') then v_text end, v_text,
            v_item ->> 'hash', v_panel, now(), nullif(v_owed, '{}'), v_quiet and (v_id is null or v_late is not null), case when v_status <> 'saved' then v_ask end, case when v_status <> 'saved' then v_answer end, nullif(v_not, '{}'))
    on conflict (tab_id, row_key) do update set
      row_no = excluded.row_no, record_id = excluded.record_id, status = excluded.status, message = excluded.message, gone_at = null, from_start = excluded.from_start, held = false, same_as = excluded.same_as, answer = excluded.answer, not_same = excluded.not_same,
      since = case when excluded.status = 'saved' then null when x.status = excluded.status then coalesce(x.since, now()) else now() end,
      saved_at = coalesce(excluded.saved_at, x.saved_at), seen = excluded.seen, seen_hash = excluded.seen_hash,
      cells = coalesce(excluded.cells, x.cells), panel = case when excluded.cells is not null then excluded.panel else x.panel end,
      panel_at = case when excluded.cells is not null then now() else x.panel_at end,
      owed = case when excluded.cells is not null then excluded.owed else x.owed end, updated_at = now();
    if v_status = 'saved' or (v_late is not null and r.record_id is null) then
      v_saved := v_saved + 1;
    end if;
    -- A row that says the same as before keeps its words.
    if r.id is null or v_set <> '{}' or v_status = 'saved' or (v_item ->> 'tell')::boolean or (r.status, r.message) is distinct from (v_status, v_message) then
      v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', v_status,
                                           'text', private.sheet_state_text(v_status, v_message, now()), 'set', v_set);
    end if;
  end loop;

  perform set_config('kiganto.source', '', true);
  perform set_config('kiganto.quiet', '', true);
  perform set_config('kiganto.import_sheet', '', true);
  perform set_config('request.jwt.claims', v_claims_was, true);
  perform set_config('request.jwt.claim.sub', v_sub_was, true);
  if v_saved > 0 then
    update public.sheet_tabs b set saved_at = clock_timestamp() where b.id = p_tab;
  end if;
  return jsonb_build_object('done', v_done, 'saved', v_saved, 'rows', v_out);
end $$;

create function private.sheet_type(p_kind text, p_type regtype) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_kind = 'ref' then 'text' when p_kind = 'money' or p_type in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype, 'numeric'::regtype) then 'number'
              when p_type = 'date'::regtype then 'date' when p_type = 'timestamptz'::regtype then 'time'
              when p_type = 'boolean'::regtype then 'yes' else 'text' end;
$$;

-- What was changed in the panel since the two last agreed, for the rows of a tab: the cells to write, or those a run
-- could not write before. Only records the person of the tab still sees.
create function public.sheet_outbox(p_tab uuid, p_header text[], p_limit int default 500, p_run uuid default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_variable
declare
  t jsonb := private.sheet_tab_for(p_tab, false);
  v_kind text := t ->> 'kind';
  v_table regclass;
  v_id_col text;
  v_role_was text := coalesce(nullif(current_setting('role', true), ''), 'none');
  v_claims_was text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub_was text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_cols jsonb;
  v_ids uuid[];
  v_out jsonb := '[]';
  r record;
  c record;
  v_set jsonb; v_owed jsonb; v_panel jsonb; v_word text;
begin
  if t is null or (p_run is not null and not public.sheet_hold(p_run)) or private.sheet_apart_wrong(p_tab, p_header) is not null then
    return '[]';
  end if;
  v_table := to_regclass('public.' || quote_ident(v_kind));
  v_id_col := case v_kind when 'people_private' then 'person_id' else 'id' end;
  execute format('select array_agg(x.record_id) from (select s.record_id from public.sheet_rows s join %s x on x.%I = s.record_id
                  where s.tab_id = $1 and s.gone_at is null and not s.held and s.cells is not null and (s.owed is not null or %s) order by s.owed is null, s.panel_at limit $2) x',
                 v_table, v_id_col, case when v_kind = 'people_private' then 'true' else 'x.updated_at > s.panel_at - interval ''1 minute''' end)
    into v_ids using p_tab, p_limit;
  if v_ids is null then
    return '[]';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', t ->> 'auth', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', t ->> 'auth', true);
  perform set_config('role', 'authenticated', true);
  execute format('select array_agg(x.%1$I) from %2$s x where x.%1$I = any ($1)', v_id_col, v_table) into v_ids using v_ids;
  select jsonb_agg(to_jsonb(k)) into v_cols from private.sheet_columns(v_kind, p_header) k where k.part in ('plain', 'later', 'shown') and k.problem is null;
  perform set_config('role', v_role_was, true);
  perform set_config('request.jwt.claims', v_claims_was, true);
  perform set_config('request.jwt.claim.sub', v_sub_was, true);
  for r in execute format('select s.*, to_jsonb(x) as cur from public.sheet_rows s join %s x on x.%I = s.record_id
                           where s.tab_id = $1 and s.gone_at is null and s.record_id = any ($2) order by s.row_no', v_table, v_id_col)
           using p_tab, coalesce(v_ids, '{}') loop
    v_set := '{}'; v_owed := '{}'; v_panel := r.panel;
    for c in select k.header, k.col, k.kind, k.typ::regtype as typ, k.ref_table::regclass as ref_table, k.ref_key, k.ref_col, k.part
             from jsonb_to_recordset(v_cols) k(header text, col text, kind text, typ text, ref_table text, ref_key text, ref_col text, part text) loop
      v_word := private.sheet_show(r.cur -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col);
      continue when not (coalesce(r.owed, '{}') ? c.header)
                    and v_word is not distinct from private.sheet_show(r.panel -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col);
      -- Somebody is changing this cell in the sheet, and it was not taken yet: that is settled first.
      continue when c.part <> 'shown' and (r.seen ->> c.header) is distinct from (r.cells ->> c.header);
      v_panel := v_panel || jsonb_build_object(c.col, r.cur -> c.col);
      continue when not private.sheet_may_show(v_kind, c.col, (t ->> 'role')::public.app_role);
      v_owed := v_owed || jsonb_build_object(c.header, jsonb_build_object('v', v_word, 'panel',
        coalesce((r.owed -> c.header ->> 'panel')::boolean, false)
        or v_word is distinct from private.sheet_show(r.panel -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col)));
      v_set := v_set || jsonb_build_object(c.header, jsonb_build_object('v', v_word, 't', private.sheet_type(c.kind, c.typ)));
    end loop;
    update public.sheet_rows x set panel = v_panel, panel_at = now(), owed = nullif(v_owed, '{}') where x.id = r.id;
    if v_set <> '{}' then
      v_out := v_out || jsonb_build_object('id', r.row_key, 'n', r.row_no, 'status', r.status, 'set', v_set,
        'text', case when r.status = 'saved' then 'Changed in the panel ' || private.sheet_time(now()) else private.sheet_state_text(r.status, r.message, now()) end);
    end if;
  end loop;
  return v_out;
end $$;

-- The run wrote these rows: the cells it owed are in the sheet now, so reading them back changes nothing (no loops).
create function public.sheet_written(p_tab uuid, p_keys text[]) returns int
  language sql volatile security definer set search_path = public, pg_temp as $$
  with w as (
    update public.sheet_rows x
    set cells = jsonb_strip_nulls(coalesce(x.cells, '{}') || w.texts), seen = jsonb_strip_nulls(coalesce(x.seen, '{}') || w.texts), owed = null
    from (select y.id, (select jsonb_object_agg(o.k, o.v -> 'v') from jsonb_each(y.owed) o(k, v)) as texts from public.sheet_rows y where y.tab_id = p_tab and y.owed is not null) w
    where w.id = x.id and x.tab_id = p_tab and x.row_key = any (p_keys) and x.owed is not null
    returning 1)
  select count(*)::int from w;
$$;

-- Rows without an id, against the rows of the tab that are not in the sheet now: the one that said the same gives its id back.
-- Compared by the cells the panel reads, so a note in a column of one's own changes nothing. {row number: id}
create function public.sheet_rows_match(p_tab uuid, p_header text[], p_rows jsonb, p_present text[]) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set enable_nestloop = off as $$
declare
  v_kind text := (select b.kind from public.sheet_tabs b where b.id = p_tab);
begin
  return (
    with c as materialized (select k.ord, k.header, k.typ, k.col from private.sheet_columns(v_kind, p_header) k where k.part in ('plain', 'later', 'check') and k.problem is null),
    said as materialized (
      select (e ->> 'n')::int as n, coalesce((select jsonb_object_agg(c.header, x.v) from c cross join lateral (select private.sheet_cell(e -> 'v' -> (c.ord - 1), c.typ, c.col) as v) x
                                              where x.v is not null and private.sheet_forbidden(c.col, x.v) is null), '{}') as text
      from jsonb_array_elements(p_rows) e),
    a as (select s.n, s.text, row_number() over (partition by s.text order by s.n) as place from said s where (select count(*) from jsonb_object_keys(s.text)) >= 2),
    b as (select r.row_key, r.seen, row_number() over (partition by r.seen order by r.record_id is null, r.gone_at nulls first, r.row_no) as place
          from public.sheet_rows r where r.tab_id = p_tab and r.row_key <> all (p_present))
    select coalesce(jsonb_object_agg(a.n, b.row_key), '{}') from a join b on b.seen = a.text and b.place = a.place);
end $$;

revoke all on function private.sheet_current(regclass, text, uuid), private.sheet_find(uuid, regclass, text, jsonb), private.leading_roles(), private.sheet_boss(text), private.sheet_apart_wrong(uuid, text[]), private.sheet_money_group(text),
  private.sheet_before(uuid, text, regclass, text, jsonb, text, text, uuid[], uuid), private.sheet_question(text, int, jsonb),
  private.sheet_says(text, text, text, text, text, jsonb), private.sheet_time(timestamptz),
  private.sheet_state_text(public.sheet_row_status, text, timestamptz),
  private.sheet_may_show(text, text, public.app_role), private.sheet_tab_for(uuid, boolean), private.sheet_type(text, regtype) from public, anon, authenticated;
grant execute on function private.sheet_current(regclass, text, uuid), private.sheet_find(uuid, regclass, text, jsonb), private.leading_roles(), private.sheet_boss(text), private.sheet_apart_wrong(uuid, text[]), private.sheet_money_group(text),
  private.sheet_before(uuid, text, regclass, text, jsonb, text, text, uuid[], uuid), private.sheet_question(text, int, jsonb),
  private.sheet_says(text, text, text, text, text, jsonb), private.sheet_time(timestamptz),
  private.sheet_state_text(public.sheet_row_status, text, timestamptz),
  private.sheet_may_show(text, text, public.app_role), private.sheet_tab_for(uuid, boolean), private.sheet_type(text, regtype) to service_role;
revoke all on function public.sheet_rows_take(uuid, text[], jsonb, boolean, uuid), public.sheet_outbox(uuid, text[], int, uuid), public.sheet_written(uuid, text[]),
  public.sheet_rows_match(uuid, text[], jsonb, text[])
  from public, anon, authenticated;
grant execute on function public.sheet_rows_take(uuid, text[], jsonb, boolean, uuid), public.sheet_outbox(uuid, text[], int, uuid), public.sheet_written(uuid, text[]),
  public.sheet_rows_match(uuid, text[], jsonb, text[])
  to service_role;

-- =====================================================================================================
-- E. The run (supabase/functions/sync-sheets), and Google's notice (sheets-webhook)
-- =====================================================================================================
-- The service account's key, whole, for a run; and its address, which is not secret: sheets are shared with it.
create function private.sheets_connection() returns public.integration_connections
  language sql stable security definer set search_path = public, pg_temp as $$
  select c from public.integration_connections c
  where c.provider = 'google_sheets' and private.token_stored('google_sheets', c.secret_ref) limit 1;
$$;
create function public.sheets_key() returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = (select (private.sheets_connection()).secret_ref);
$$;
create function public.sheets_address() returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v text;
begin
  if public.my_role() not in ('founder', 'business_head', 'portal_admin') then
    return null;
  end if;
  begin
    v := public.sheets_key()::jsonb ->> 'client_email';
  exception when others then
    return null;  -- no key, or not the file Google gave
  end;
  return case when v ~ '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.gserviceaccount\.com$' then v end;
end $$;

-- What Google sends back to prove that a notice is about a channel we opened: worked out from the cron secret in Vault and
-- the channel, so it is stored nowhere.
create function private.sheet_channel_token(p_channel uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select encode(extensions.hmac(convert_to('sheets-webhook.' || p_channel, 'UTF8'), convert_to(ds.decrypted_secret, 'UTF8'), 'sha256'), 'hex')
  from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret' and length(ds.decrypted_secret) >= 32;
$$;

create function private.sync_registry_sheets()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('sheets.live', 'sync-sheets', 'google_sheets', 'hourly', '* * * * *', 'vault');
$$;

-- Asks for one file to be read now. Nothing is sent where the scheduled call would send nothing.
create function private.call_sheets(p_file uuid) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_t bigint := floor(extract(epoch from clock_timestamp()))::bigint;
begin
  if (private.sheets_connection()).id is null then
    return null;
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    return null;
  end if;
  return net.http_post(
    url := rtrim(v_url, '/') || '/sync-sheets',
    body := jsonb_build_object('job', 'sheets.live', 'file', p_file),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-signature', private.cron_signature(v_secret, v_t, 'sync-sheets')),
    timeout_milliseconds := 60000);
end $$;

-- "Look at this sheet." Carries no data and says nothing back but whether the notice was ours. At most one call in 2 seconds
-- for a file; while it is being read the run looks once more before it lets go (sheet_file_done).
create function public.sheet_touched(p_channel uuid, p_token text) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare f public.sheet_files;
begin
  select * into f from public.sheet_files x where x.channel_id = p_channel and x.status <> 'off';
  if not found or p_token is null or private.sheet_channel_token(p_channel) is distinct from p_token then
    return false;
  end if;
  if f.touched_at > clock_timestamp() - interval '2 seconds' then
    return true;
  end if;
  update public.sheet_files set touched_at = clock_timestamp(), next_look_at = least(next_look_at, now()) where id = f.id;
  if coalesce(f.busy_until, '-infinity') < now() then
    perform private.call_sheets(f.id);
  end if;
  return true;
end $$;

-- What the columns of a new tab are made of.
create function private.sheet_layout(p_kind text) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_agg(jsonb_build_object('header', c.header, 'type', private.sheet_type(c.kind, c.typ), 'required', c.required, 'part', c.part,
           'choices', case
             when t.typtype = 'e' then (select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_catalog.pg_enum e where e.enumtypid = c.typ)
             when c.ref_key = 'code' and c.ref_table in ('public.departments'::regclass, 'public.business_units'::regclass)
               then (select jsonb_agg(x.code order by x.code) from (select d.code from public.departments d where c.ref_table = 'public.departments'::regclass
                                                                     union all select u.code from public.business_units u where c.ref_table = 'public.business_units'::regclass) x)
             when c.typ = 'boolean'::regtype then '["true", "false"]'::jsonb end) order by c.ord)
  from public.sheet_kinds() k cross join lateral private.sheet_columns(k.kind, array(select h from unnest(k.columns) with ordinality u(h, o) where not h = any (k.apart) order by o) || k.extras || k.shown) c
  left join pg_catalog.pg_type t on t.oid = c.typ
  where k.kind = p_kind;
$$;

-- The lists of a connected tab, by heading: fixed choices, and the panel's own people, brands and codes as they are today,
-- at most 200 of them. People and codes are read by everybody who is signed in (people_select). Clients are not, and whoever
-- can open the file reads the list: in a file of the team it names those of the person the tab acts for, and none when that
-- person sees the whole company; elsewhere only while nobody can open the file who may not read what is in it. An empty list
-- takes the old one away.
create function public.sheet_lists(p_tab uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b public.sheet_tabs;
  c record;
  v text[];
  v_seen jsonb := '{}';
  v_lists jsonb := '{}';
  v_clients boolean;
begin
  select * into b from public.sheet_tabs x where x.id = p_tab and x.status in ('first', 'live');
  if not found then
    return null;
  end if;
  select case when k.book = 'daily' then b.person_role in ('team_lead', 'account_manager', 'employee', 'sales_exec') else f.shared is not null and f.share_warning is null end into v_clients
  from public.sheet_kinds() k, public.sheet_files f where k.kind = b.kind and f.id = b.file_id;
  for c in select k.header, k.typ, k.ref_table, t.typtype from public.sheet_kinds() s cross join lateral private.sheet_columns(s.kind, s.columns || s.extras) k
           left join pg_catalog.pg_type t on t.oid = k.typ where s.kind = b.kind order by k.ord loop
    v := null;
    if c.ref_table is null then
      v := case when c.typtype = 'e' then array(select e.enumlabel::text from pg_catalog.pg_enum e where e.enumtypid = c.typ order by e.enumsortorder)
                when c.typ = 'boolean'::regtype then '{true,false}'
                when b.kind = 'kpi_targets' and c.header = 'scope_type' then '{person,department,unit,role,company}'
                when b.kind = 'qc_templates' and c.header = 'applies_to' then '{content_item,ad_creative,studio_item}' end;
    elsif v_seen ? c.ref_table::text then
      v := array(select jsonb_array_elements_text(v_seen -> c.ref_table::text));
    else
      v := case c.ref_table
        when 'public.people'::regclass then array(select p.work_email::text from public.people p where p.employment_status <> 'exited' order by 1 limit 201)
        when 'public.departments'::regclass then array(select d.code from public.departments d where coalesce(d.active, true) order by 1 limit 201)
        when 'public.business_units'::regclass then array(select u.code from public.business_units u where coalesce(u.active, true) order by 1 limit 201)
        when 'public.services'::regclass then array(select s.code from public.services s where coalesce(s.active, true) order by 1 limit 201)
        when 'public.sectors'::regclass then array(select s.code from public.sectors s order by 1 limit 201)
        when 'public.studio_categories'::regclass then array(select s.code from public.studio_categories s where s.active order by 1 limit 201)
        when 'public.brands'::regclass then case when v_clients then (
          select case when count(*) <= 200 then array_agg(x.slug order by x.slug) filter (where threads.person_sees(b.person_id, 'brand', x.id, null)) end
          from public.brands x where x.status <> 'churned') end end;
      v_seen := v_seen || jsonb_build_object(c.ref_table::text, to_jsonb(coalesce(v, '{}')));
    end if;
    if cardinality(v) between 1 and 200 or c.ref_table = 'public.brands'::regclass then
      v := case when cardinality(v) <= 200 then v else '{}' end;
      v_lists := v_lists || jsonb_build_object(c.header, to_jsonb(coalesce(v, '{}')));
    end if;
  end loop;
  return jsonb_build_object('lists', v_lists, 'hash', md5(v_lists::text), 'same', md5(v_lists::text) is not distinct from b.lists_hash);
end $$;
create function public.sheet_listed(p_tab uuid, p_hash text) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.sheet_tabs b set lists_hash = p_hash where b.id = p_tab;
$$;
revoke all on function public.sheet_lists(uuid), public.sheet_listed(uuid, text) from public, anon, authenticated;
grant execute on function public.sheet_lists(uuid), public.sheet_listed(uuid, text) to service_role;

-- Which kind a tab holds: named like the file, or else the one whose columns its first row has.
create function private.sheet_guess(p_file text, p_tab text, p_header text[]) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(
    (select k.kind from public.sheet_kinds() k where k.kind = private.sheet_heading(regexp_replace(p_tab, '\.csv$', '', 'i'))),
    (select k.kind from public.sheet_kinds() k where k.kind = private.sheet_heading(regexp_replace(p_file, '\.csv$', '', 'i')) and p_tab ~* '^(sheet|tabellenblatt|page)? ?1?$'),
    (select k.kind from public.sheet_kinds() k where cardinality(p_header) > 0
        and k.columns <@ array(select private.sheet_heading(h) from unnest(p_header) h) order by cardinality(k.columns) desc limit 1));
$$;

-- Tabs that people will try and that are no kinds: said in words. What is set in the panel only, because whoever can edit a
-- sheet would write it in the name, or with the rights, of somebody else.
create function private.sheet_not_live(p_file text, p_tab text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case case when p_tab ~* '^(sheet|tabellenblatt|page)? ?1?$' then private.sheet_heading(regexp_replace(p_file, '\.csv$', '', 'i'))
                   else private.sheet_heading(regexp_replace(p_tab, '\.csv$', '', 'i')) end
    when 'daily_updates' then 'Daily updates are written in the panel: everybody writes their own, under Daily update. This tab is not read.'
    when 'daily_update' then 'Daily updates are written in the panel: everybody writes their own, under Daily update. This tab is not read.'
    when 'delegations' then 'Who stands in for whom is set in the panel, under Settings, Delegation. This tab is not read.'
    when 'allowed_email_domains' then 'Which email endings may sign in is set in the panel, or loaded as a file under Admin, Imports. This tab is not read.' end;
$$;

-- Anybody with the link may write in it, or a private kind is shared with somebody it is not for: why, in words, or null.
-- Google's answer is kept as it came (sheet_files.shared); when it does not say who can open a file, a private kind is
-- not connected, because nobody could know.
create function private.sheet_shared_wrong(p_shared jsonb, p_kind text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  with k as (select x.private_to from public.sheet_kinds() x where x.kind = p_kind)
  select case
    when p_shared ->> 'anyone' in ('writer', 'fileOrganizer', 'organizer', 'owner') then
      'Everybody who has the link can write in this sheet, and what they write is written into the panel. In Google Sheets choose Share, General access, Restricted.'
    when p_shared ->> 'domain' in ('writer', 'fileOrganizer', 'organizer', 'owner')
         and p_kind in ('people', 'contracts', 'contract_services', 'sows', 'sow_items', 'proposals', 'invoices', 'payments') then
      'The whole company can write in this sheet. For people, contracts and money, name the few who may: in Google Sheets choose Share, General access, Restricted, and add them one by one.'
    when cardinality(k.private_to) = 0 then null
    when p_shared is null then
      'This kind holds private data, and Google does not say who can open the sheet. Make the address of the panel an editor of it (Share), then look again.'
    when p_shared ? 'anyone' or p_shared ? 'domain' then
      'This kind holds private data, and the sheet is open to ' || case when p_shared ? 'anyone' then 'everybody with the link' else 'the whole company' end
      || '. In Google Sheets choose Share, General access, Restricted, then look again.'
    when exists (select 1 from jsonb_array_elements(p_shared -> 'people') e
                 where e ->> 'email' is distinct from (public.sheets_key()::jsonb ->> 'client_email')
                   and not exists (select 1 from public.people p where p.work_email = (e ->> 'email')::extensions.citext and p.role::text = any (k.private_to)
                                     and auth_hooks.person_has_access(p.id))) then
      'This kind holds private data, and the sheet is shared with ' ||
      (select string_agg(e ->> 'email', ', ') from jsonb_array_elements(p_shared -> 'people') e
       where e ->> 'email' is distinct from (public.sheets_key()::jsonb ->> 'client_email')
         and not exists (select 1 from public.people p where p.work_email = (e ->> 'email')::extensions.citext and p.role::text = any (k.private_to) and auth_hooks.person_has_access(p.id)))
      || '. It may be shared with ' || case p_kind when 'people_private' then 'HR' else 'the Founder, the Business Head, HR and Finance' end || ' only. Take the others out, then look again.'
  end from (select coalesce((select k.private_to from k), '{}') as private_to) k;
$$;

-- Who can write in it, for the page: nobody should press Take over without knowing.
create function private.sheet_share_note(p_shared jsonb) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_shared is null then 'Google does not say who can edit this sheet. Look under Share in the sheet yourself before you take it over.'
    else 'Can edit: ' || coalesce((select string_agg(z.x, ', ' order by z.o) from (
        select 0 as o, 'everybody with the link' as x where p_shared ->> 'anyone' not in ('reader', 'commenter')
        union all select 1, 'the whole company' where p_shared ->> 'domain' not in ('reader', 'commenter')
        union all (select 2, w.mail from (select e ->> 'email' as mail from jsonb_array_elements(p_shared -> 'people') e where e ->> 'role' not in ('reader', 'commenter')
          and e ->> 'email' is distinct from (public.sheets_key()::jsonb ->> 'client_email') order by 1 limit 12) w)) z), 'nobody but the panel') || '.' end;
$$;

-- Whoever can open a Google file reads every tab in it: what somebody would read there and not in the panel (docs/04 sections
-- 3 and 6). A warning; the kinds that are private are refused above.
create function private.sheet_share_warning(p_file uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  with f as (select x.shared from public.sheet_files x where x.id = p_file),
  t as (
    select b.title, k.kind, k.book, case when m.apart then (select c.readers from public.sheet_kinds() c where c.kind = 'contracts') else k.readers end as readers,
           case when m.apart or k.book not in ('daily', 'private') then 'Kiganto-' || case when m.apart then 'money' else k.book end end as home
    from public.sheet_tabs b join public.sheet_kinds() k on k.kind = b.kind
    cross join lateral (select exists (select 1 from unnest(b.header) h where private.sheet_heading(h) = any (k.apart)) as apart) m
    where b.file_id = p_file and b.status <> 'off' and coalesce(b.stopped_for, '') !~ '^This tab is not in the file' and cardinality(k.private_to) = 0),
  r as (select * from t where cardinality(t.readers) > 0),
  w as (
    select e ->> 'email' as mail, string_agg(r.title, ', ' order by r.title) as tabs
    from f cross join lateral jsonb_array_elements(f.shared -> 'people') e cross join r
    where e ->> 'email' is distinct from (public.sheets_key()::jsonb ->> 'client_email')
      and not exists (select 1 from public.people p left join public.departments d on d.id = p.department_id
                      where p.work_email = (e ->> 'email')::extensions.citext and auth_hooks.person_has_access(p.id)
                        and (p.role::text = any (r.readers) or r.kind = 'creators' and d.code = 'influencer'))
    group by 1)
  select nullif(concat_ws(' ',
    (select string_agg(r.title, ', ' order by r.title) || ' and the daily work of the team stand in one file. Whoever opens it for the work reads the rest as well. Put it in a file of its own: '
              || string_agg(distinct r.home, ', ') || '.'
     from r where exists (select 1 from t where t.book = 'daily' and cardinality(t.readers) = 0) having count(*) > 0),
    (select case when f.shared ? 'anyone' then 'Everybody with the link' else 'The whole company' end || ' can open it, and not everybody may read ' || (select string_agg(r.title, ', ' order by r.title) from r)
              || ' in the panel. In Google Sheets choose Share, General access, Restricted.'
     from f where (f.shared ? 'anyone' or f.shared ? 'domain') and exists (select 1 from r)),
    (select string_agg(w.mail || ' (' || w.tabs || ')', ', ' order by w.mail) || ' can open it, but may not read all of that in the panel. Take them out under Share, or move those tabs to another file.'
     from (select * from w order by w.mail limit 12) w having count(*) > 0)), '');
$$;

-- Hands out the files that are due, each to one run at a time (a lease of 2 minutes). A tab whose person left, or has
-- another role than when they pressed Take over, stops here, before anything is read.
create function public.sheet_claim(p_limit int default 10, p_file uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
  v_url text;
begin
  v_ids := array(select f.id from public.sheet_files f
                 where f.status <> 'off' and coalesce(f.busy_until, '-infinity') < now()
                   and case when p_file is not null then f.id = p_file else f.next_look_at <= now() end
                 order by f.touched_at nulls last, f.next_look_at limit p_limit for update skip locked);
  update public.sheet_tabs b
  set status = 'stopped', updated_at = now(), stopped_for = case
        when not auth_hooks.person_has_access(p.id) then 'The person this tab acts for has no access to the panel any more. Choose somebody else.'
        else 'The person this tab acts for has another role now. Look at it and press Take over again, or choose somebody else.' end
  from public.people p
  where b.file_id = any (v_ids) and p.id = b.person_id and b.status in ('first', 'live')
    and (p.role is distinct from b.person_role or not auth_hooks.person_has_access(p.id));
  update public.sheet_files f set busy_until = clock_timestamp() + interval '2 minutes', run_id = gen_random_uuid(), touched_at = null where f.id = any (v_ids);
  select rtrim(ds.decrypted_secret, '/') into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url' and ds.decrypted_secret ~ '^https://';
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'file', f.id, 'run', f.run_id, 'file_id', f.file_id, 'status', f.status, 'title', f.title,
      -- A new look at the whole file: first, asked for, after a fault, and every hour.
      'look', f.status <> 'connected' or f.prepare is not null or f.last_ok_at is null or exists (select 1 from public.sheet_tabs b where b.file_id = f.id and b.status = 'checking')
              or date_trunc('hour', f.last_ok_at) < date_trunc('hour', now()),
      'prepare', (select jsonb_agg(jsonb_build_object('kind', x, 'layout', private.sheet_layout(x))) from unnest(f.prepare) x),
      'watch', case when v_url is not null and coalesce(f.channel_until, '-infinity') < now() + interval '3 hours' and private.sheet_channel_token(f.id) is not null
                    then (select jsonb_build_object('id', c.id, 'token', private.sheet_channel_token(c.id), 'address', v_url || '/sheets-webhook') from (select gen_random_uuid() as id) c) end,
      'tabs', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'gid', b.gid, 'title', b.title, 'kind', b.kind, 'status', b.status, 'laid_out', b.laid_out,
                 -- Rows that wait or were refused are tried again when something was saved since, and every 10 minutes.
                 'hash', case when b.status = 'live' and not (coalesce(b.tried_at, '-infinity') < now() - interval '10 minutes'
                                    or exists (select 1 from public.sheet_tabs o where o.saved_at > b.tried_at))
                              or not exists (select 1 from public.sheet_rows r where r.tab_id = b.id and r.status in ('waiting', 'refused')) then b.content_hash end)
                 order by k.place)
               from public.sheet_tabs b join public.sheet_kinds() k on k.kind = b.kind
               where b.file_id = f.id and b.status in ('checking', 'first', 'live')), '[]'))
      order by (select min(k.place) from public.sheet_tabs b join public.sheet_kinds() k on k.kind = b.kind where b.file_id = f.id))
    from public.sheet_files f where f.id = any (v_ids)), '[]');
end $$;

-- What Google says of the file: its name, who can open it, and its tabs with their first rows.
create function public.sheet_looked(p_file uuid, p_title text, p_shared jsonb, p_tabs jsonb, p_prepared boolean default false) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.sheet_files f
  set title = left(p_title, 200), shared = p_shared, share_note = private.sheet_share_note(p_shared), status = 'connected', prepare = case when p_prepared then null else f.prepare end, updated_at = now()
  where f.id = p_file and f.status <> 'off';
  if not found then
    return;
  end if;
  insert into public.sheet_tabs as b (file_id, gid, title, header, kind)
  select p_file, (e ->> 'gid')::bigint, left(e ->> 'title', 200), h.header, private.sheet_guess(p_title, e ->> 'title', h.header)
  from jsonb_array_elements(p_tabs) e
  cross join lateral (select coalesce(array(select jsonb_array_elements_text(e -> 'header')), '{}') as header) h
  where private.sheet_heading(e ->> 'title') not in ('guide', 'headings')  -- the two tabs of our workbook that explain the others
  on conflict (file_id, gid) do update set title = excluded.title, header = excluded.header,
    kind = coalesce(b.kind, excluded.kind), updated_at = now();
  update public.sheet_tabs b set notes = private.sheet_header_notes(b.kind, b.header)
  where b.file_id = p_file and b.kind is not null and b.status in ('found', 'checking', 'ready');
  update public.sheet_tabs b set notes = jsonb_build_object('used', '[]'::jsonb, 'unused', '[]'::jsonb, 'missing', '[]'::jsonb, 'may_add', '[]'::jsonb, 'problem', private.sheet_not_live(p_title, b.title))
  where b.file_id = p_file and b.kind is null and private.sheet_not_live(p_title, b.title) is not null;
  update public.sheet_tabs b set status = 'stopped', stopped_for = 'This tab is not in the file any more. Its records stay in the panel.', updated_at = now()
  where b.file_id = p_file and b.status not in ('off', 'stopped') and b.gid not in (select (e ->> 'gid')::bigint from jsonb_array_elements(p_tabs) e);
  update public.sheet_files f set share_warning = private.sheet_share_warning(p_file) where f.id = p_file and f.share_warning is distinct from private.sheet_share_warning(p_file);
  -- Shared more widely than the kind allows, since then too.
  update public.sheet_tabs b set status = 'stopped', stopped_for = private.sheet_shared_wrong(p_shared, b.kind), updated_at = now()
  where b.file_id = p_file and b.status in ('checking', 'ready', 'first', 'live') and private.sheet_shared_wrong(p_shared, b.kind) is not null;
  update public.sheet_tabs b set status = 'stopped', stopped_for = private.sheet_apart_wrong(b.id, b.header), updated_at = now()
  where b.file_id = p_file and b.status in ('checking', 'ready', 'first', 'live') and private.sheet_apart_wrong(b.id, b.header) is not null;
end $$;

-- Before the rows of a tab: is its first row still one we can read? Returns the rows known and the hash they had, for the
-- run to send only what is new; rows to try again come without a hash. {ok: false} stops the tab.
create function public.sheet_tab_begin(p_tab uuid, p_header text[], p_rows int default 0) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  b public.sheet_tabs;
  n jsonb;
  v_problem text;
begin
  select * into b from public.sheet_tabs x where x.id = p_tab and x.status in ('checking', 'first', 'live');
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  n := private.sheet_header_notes(b.kind, p_header);
  v_problem := n ->> 'problem';
  -- A column that was read before and is gone is not a column of empty cells.
  if v_problem is null and b.status <> 'checking' then
    select 'The heading "' || string_agg(h.h, '", "') || '" is gone from the first row, or was renamed. Put it back as it was.' into v_problem
    from jsonb_array_elements_text(b.notes -> 'used') h(h) where not coalesce(n -> 'used', '[]') ? h.h having count(*) > 0;
  end if;
  v_problem := coalesce(v_problem, private.sheet_apart_wrong(p_tab, p_header));
  if v_problem is null and p_rows > 5000 then
    v_problem := 'The tab has more than 5,000 rows. Move what is finished to another file and take it out here; its records stay in the panel.';
  end if;
  if v_problem is not null then
    update public.sheet_tabs x set status = 'stopped', stopped_for = v_problem, header = p_header, updated_at = now() where x.id = p_tab;
    return jsonb_build_object('ok', false);
  end if;
  update public.sheet_tabs x set header = p_header, notes = n where x.id = p_tab and (x.header, x.notes) is distinct from (p_header, n);
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_object_agg(r.row_key, case when r.status in ('saved', 'incomplete') then r.seen_hash else '' end) from public.sheet_rows r where r.tab_id = p_tab), '{}'));
end $$;

-- After a check: what the first rows said.
-- For people, teams and branches every row is looked at, not only the first: whoever would come in with a leading role, lead a
-- team or a branch, or manage somebody is named, and only those can be confirmed.
create function public.sheet_tab_checked(p_tab uuid, p_preview jsonb, p_header text[] default null, p_rows jsonb default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_leaders jsonb := '[]';
  v_kind text := (select b.kind from public.sheet_tabs b where b.id = p_tab);
begin
  if v_kind = 'people' then
    select coalesce(jsonb_agg(jsonb_build_object('row', z.n, 'email', z.mail, 'name', z.name, 'role', z.role) order by z.n), '[]') into v_leaders
    from (select (e ->> 'n')::int as n, max(lower(x.v)) filter (where c.header = 'work_email') as mail, max(x.v) filter (where c.header = 'full_name') as name,
                 max(lower(regexp_replace(x.v, '[\s_-]+', '_', 'g'))) filter (where c.header = 'role') as role
          from jsonb_array_elements(p_rows) e cross join private.sheet_columns('people', p_header) c
          cross join lateral (select private.sheet_cell(e -> 'v' -> (c.ord - 1), c.typ, c.col) as v) x
          where c.header in ('work_email', 'full_name', 'role') and c.problem is null group by 1) z
    where z.role = any (private.leading_roles()) and not exists (select 1 from public.people p where p.work_email = z.mail::extensions.citext);
  end if;
  -- (What the panel has already stays as it is, so it is not listed.)
  if private.sheet_boss(v_kind) is not null then
    select v_leaders || coalesce(jsonb_agg(jsonb_build_object('row', z.n, 'email', z.boss, 'name', null, 'role', case v_kind when 'people' then 'manager' else 'lead' end, 'of', z.own) order by z.n), '[]') into v_leaders
    from (select (e ->> 'n')::int as n, max(lower(btrim(x.v))) filter (where c.header = private.sheet_boss(v_kind)) as boss,
                 max(lower(btrim(x.v))) filter (where c.header <> private.sheet_boss(v_kind)) as own
          from jsonb_array_elements(p_rows) e cross join private.sheet_columns(v_kind, p_header) c
          cross join lateral (select private.sheet_cell(e -> 'v' -> (c.ord - 1), c.typ, c.col) as v) x
          where c.header in (private.sheet_boss(v_kind), case v_kind when 'people' then 'work_email' else 'code' end) and c.problem is null group by 1) z
    where z.boss is not null and z.own is not null
      and not exists (select 1 from public.people p where v_kind = 'people' and p.work_email = z.own::extensions.citext and p.manager_id is not null)
      and not exists (select 1 from public.departments d where v_kind = 'departments' and lower(d.code) = z.own and d.lead_person_id is not null)
      and not exists (select 1 from public.business_units u where v_kind = 'business_units' and lower(u.code) = z.own and u.head_person_id is not null);
  end if;
  update public.sheet_tabs b
  set status = 'ready', preview = p_preview || jsonb_build_object('leaders', v_leaders, 'leaders_key', md5(v_leaders::text)), updated_at = now()
  where b.id = p_tab and b.status = 'checking';
end $$;

-- Before rows are handed over, once for a whole reading: where each row stands, those that are no longer in the sheet, and
-- those whose cells are another row's. The hidden id stays where it is when cells alone are sorted, pasted or moved up, and
-- nobody could say then which record a row means. Such a row is held: nothing is written from it or into it, until its own
-- cells are back or its id is taken away. The other rows of the tab go on.
--   p_rows     {id: row number}, every row; p_changed [{id, n, v: [cell, ...]}], those that say something else than before
create function public.sheet_rows_here(p_tab uuid, p_rows jsonb, p_header text[] default null, p_changed jsonb default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp
  set enable_nestloop = off  -- it compares whole tabs, and the planner expects a handful of rows (5,000 rows sorted: 13 seconds with them, 0.6 without)
  as $$
declare
  v_kind text := (select b.kind from public.sheet_tabs b where b.id = p_tab);
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sheet_rows_take'), pg_catalog.hashtext(p_tab::text));
  update public.sheet_rows r set row_no = (p_rows ->> r.row_key)::int
  where r.tab_id = p_tab and p_rows ? r.row_key and r.row_no is distinct from (p_rows ->> r.row_key)::int;
  -- (One that was held stays marked: when its cells come back without an id, the panel asks sooner. private.sheet_before)
  update public.sheet_rows r set status = 'gone', gone_at = now(), message = null, owed = null, updated_at = now()
  where r.tab_id = p_tab and r.status <> 'gone' and not p_rows ? r.row_key;
  if p_header is null or coalesce(jsonb_array_length(p_changed), 0) = 0 then
    return;
  end if;
  with c as materialized (select k.ord, k.header, k.typ, k.col from private.sheet_columns(v_kind, p_header) k where k.part in ('plain', 'later', 'check') and k.problem is null),
  said as materialized (
    select e ->> 'id' as k, coalesce((select jsonb_object_agg(c.header, x.v) from c cross join lateral (select private.sheet_cell(e -> 'v' -> (c.ord - 1), c.typ, c.col) as v) x
                                      where x.v is not null and private.sheet_forbidden(c.col, x.v) is null), '{}') as text
    from jsonb_array_elements(p_changed) e),
  t as materialized (
    select r.row_key as k, r.row_no as no, r.record_id as rec, r.gone_at, r.seen, s.text, (s.text is not null and s.text is distinct from r.seen) as moved
    from public.sheet_rows r left join said s on s.k = r.row_key where r.tab_id = p_tab and r.seen is not null),
  x as materialized (select * from t where t.rec is not null and t.gone_at is null and t.moved and t.text <> '{}'),
  -- 1. The very cells of another row; 2. its own cells stand in another row that has a record.
  exact as (
    select x.k, min(coalesce(case when o.gone_at is null then o.no end, 0)) as no, true as sure from x join t o on o.seen = x.text and o.k <> x.k and o.rec is distinct from x.rec group by x.k
    union all
    select x.k, min(o.no), true from x join x o on o.text = x.seen and o.k <> x.k group by x.k),
  -- 3. Moved and changed since: what it says tells more of a row that lost its cells than of its own. A cell tells more the
  --    fewer rows say the same in it. As much is enough while cells of this very reading stand in the wrong row.
  cell as materialized (select t.k, e.key as h, e.value as v from t cross join lateral jsonb_each_text(t.seen) e),
  often as materialized (select cell.h, cell.v, count(*) as n from cell group by 1, 2),
  left_ as materialized (select cell.* , often.n from cell join often on often.h = cell.h and often.v = cell.v join t on t.k = cell.k
                         where often.n <= 50 and (t.moved or t.gone_at > now() - interval '1 day')),
  now_ as materialized (select x.k, e.key as h, e.value as v from x cross join lateral jsonb_each_text(x.text) e where x.k not in (select exact.k from exact)),
  own as (select n.k, sum(1.0 / o.n) as w from now_ n join x on x.k = n.k and x.seen ->> n.h = n.v join often o on o.h = n.h and o.v = n.v group by 1),
  other as (select n.k, l.k as o, sum(1.0 / l.n) as w from now_ n join left_ l on l.h = n.h and l.v = n.v and l.k <> n.k group by 1, 2),
  near as (
    select distinct on (o.k) o.k, coalesce(case when t.gone_at is null then t.no end, 0) as no, false as sure
    from other o join t on t.k = o.o left join own on own.k = o.k
    where (o.w > coalesce(own.w, 0) * 1.01 or exists (select 1 from exact) and o.w >= coalesce(own.w, 0) * 0.99) 
      -- Half of all its cells, also of those that many rows share.
      and (select count(*) filter (where t.seen ->> e.key = e.value) * 2 >= count(*) from x cross join lateral jsonb_each_text(x.text) e where x.k = o.k)
    order by o.k, o.w desc),
  -- 4. One in which nearly everything that tells something has changed at once. While rows contradict each other it may be any
  --    of them, moved and changed, and its own record would stay and count as well: held. With money it is asked about in any
  --    case: the line is a new one then, and private.sheet_before finds the payment that stood in it.
  lost as (
    select x.k, -1 as no, false as sure from x left join own on own.k = x.k
    where x.k not in (select exact.k from exact) and x.k not in (select near.k from near)
      and coalesce(own.w, 0) < 0.34 * (select sum(1.0 / coalesce(o.n, 1)) from now_ n left join often o on o.h = n.h and o.v = n.v where n.k = x.k)),
  mess as (select exists (select 1 from exact) or exists (select 1 from near) or exists (select 1 from public.sheet_rows h where h.tab_id = p_tab and h.held and h.gone_at is null) as is),
  apart as (update public.sheet_rows r set status = 'gone', gone_at = now(), message = null, owed = null, row_key = gen_random_uuid()::text, updated_at = now()
            from lost, mess where not mess.is and private.sheet_money_group(v_kind) is not null and r.tab_id = p_tab and r.row_key = lost.k and not r.held),
  held as (select distinct on (z.k) z.* from (select * from exact union all select * from near union all select lost.* from lost, mess where mess.is) z order by z.k, z.sure desc, z.no)
  update public.sheet_rows r set held = true, status = 'refused', since = coalesce(r.since, now()), updated_at = now(),
    message = 'the cells of this row ' || case when held.sure then 'are' else 'look like' end || ' those of ' || case held.no when 0 then 'a row that is gone' when -1 then 'another row' else 'row ' || held.no end
      || ', but its hidden number did not move with them. Nothing was changed, and what is typed here is not taken. Undo the move. '
      || 'Or show the last column (panel_id) and empty its cell in every row that says this: the panel finds the right records, and asks where it is not sure'
  from held where r.tab_id = p_tab and r.row_key = held.k;
end $$;

-- After every row of a tab was handed over.
create function public.sheet_tab_done(p_tab uuid, p_hash text, p_laid_out boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.sheet_tabs b
  set status = case when b.status = 'first' then 'live' else b.status end, content_hash = p_hash, tried_at = now(), laid_out = b.laid_out or p_laid_out,
      rows_total = (select count(*) from public.sheet_rows r where r.tab_id = p_tab and r.status <> 'gone'), updated_at = now()
  where b.id = p_tab and b.status in ('first', 'live');
end $$;

create function public.sheet_watched(p_file uuid, p_channel uuid, p_until timestamptz) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.sheet_files f set channel_id = p_channel, channel_until = p_until where f.id = p_file;
$$;

-- Lets go of a file. p_error: a short code when it could not be read. p_changed: something new was found, so it is looked at
-- again in a few seconds, for ten minutes. True: Google said meanwhile that it changed, look again now.
-- Google takes 60 readings a minute from one service account: with many files each waits its turn.
create function public.sheet_file_done(p_file uuid, p_error text, p_changed boolean, p_run uuid default null) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  f public.sheet_files;
  v_wait numeric;
  v_code text := case when p_error is null then null
                      when p_error ~ '^(http_[1-5][0-9]{2}|google\.[0-9]{1,6})$' or p_error in ('timeout', 'network', 'rate_limited', 'too_large', 'bad_json', 'token_missing', 'token_refused', 'not_a_sheet', 'write_refused', 'internal_error') then p_error
                      else 'unspecified_error' end;
begin
  select * into f from public.sheet_files x where x.id = p_file for update;
  if not found or f.status = 'off' or (p_run is not null and f.run_id is distinct from p_run) then
    return false;
  end if;
  v_wait := greatest((select count(*) from public.sheet_files x where x.status = 'connected') * 1.4,
                     case when p_error in ('write_refused', 'internal_error') then 50  -- one tab; the others go on
                          when p_error is not null then least(60 * 2 ^ least(f.fails, 4), 900)
                          when p_changed or f.last_change_at > now() - interval '10 minutes' then 12 else 50 end);
  update public.sheet_files x
  -- "Slow down" is no fault of the sheet.
  set busy_until = null, error = v_code, fails = case when v_code is null then 0 when v_code = 'rate_limited' then x.fails else x.fails + 1 end,
      status = case when v_code is null or v_code = 'rate_limited' then x.status when x.last_ok_at is null or x.fails + 1 >= 3 then 'failed' else x.status end,
      last_ok_at = case when v_code is null then now() else x.last_ok_at end,
      last_change_at = case when p_changed then now() else x.last_change_at end,
      next_look_at = now() + make_interval(secs => v_wait), updated_at = now()
  where x.id = p_file;
  return f.touched_at is not null and v_code is null;
end $$;

-- What a run did, in sync_runs: when rows were read, when something failed, and at least once an hour, so that the page and
-- integration_stale know that it is alive. One row a minute for ever would say nothing.
create function public.sheet_run_note(p_counts jsonb, p_error text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.integration_connections := private.sheets_connection();
  v_id uuid;
  v_error text;
  v_bad boolean := p_error is not null;
begin
  if c.id is null then
    return;
  end if;
  if not v_bad and coalesce((p_counts ->> 'rows_in')::int, 0) = 0 and coalesce((p_counts ->> 'targets_failed')::int, 0) = 0
     and exists (select 1 from public.sync_runs r where r.connection_id = c.id and r.job = 'sheets.live' and r.status <> 'failed' and r.finished_at > now() - interval '50 minutes') then
    return;
  end if;
  -- The same fault every minute is one line in ten minutes.
  if v_bad and exists (select 1 from public.sync_runs r where r.connection_id = c.id and r.job = 'sheets.live' and r.status = 'failed' and r.finished_at > now() - interval '10 minutes') then
    return;
  end if;
  insert into public.sync_runs (provider, job, connection_id, secret_ref, started_at, finished_at, status, rows_in, rows_upserted, rows_failed, targets_total, targets_failed, up_to_date, complete_at)
  values ('google_sheets', 'sheets.live', c.id, c.secret_ref, now(), clock_timestamp(),
          case when v_bad then 'failed' when coalesce((p_counts ->> 'targets_failed')::int, 0) > 0 then 'partial' else 'ok' end::public.run_status,
          (p_counts ->> 'rows_in')::int, (p_counts ->> 'rows_upserted')::int, (p_counts ->> 'rows_failed')::int, (p_counts ->> 'targets_total')::int,
          (p_counts ->> 'targets_failed')::int, case when not v_bad then true end, case when not v_bad then now() end)
  returning id into v_id;
  v_error := private.sync_error_code(v_id, p_error);
  update public.sync_runs r set error = v_error where r.id = v_id and v_error is not null;
  update public.integration_connections x
  set status = case when p_error in ('http_401', 'http_400') then 'token_expired' when v_bad then x.status else 'connected' end::public.connection_status,
      last_error = v_error, last_ok_at = case when v_bad then x.last_ok_at else now() end, updated_at = now()
  where x.id = c.id and (v_error is distinct from x.last_error or (not v_bad and (x.status <> 'connected' or coalesce(x.last_ok_at, '-infinity') < now() - interval '50 minutes')));
end $$;

revoke all on function private.sheets_connection(), private.sheet_channel_token(uuid), private.sync_registry_sheets(), private.call_sheets(uuid),
  private.sheet_layout(text), private.sheet_guess(text, text, text[]), private.sheet_not_live(text, text), private.sheet_shared_wrong(jsonb, text), private.sheet_share_note(jsonb), private.sheet_share_warning(uuid) from public, anon, authenticated, service_role;
revoke all on function public.sheets_key(), public.sheet_touched(uuid, text), public.sheet_claim(int, uuid), public.sheet_looked(uuid, text, jsonb, jsonb, boolean),
  public.sheet_tab_begin(uuid, text[], int), public.sheet_tab_checked(uuid, jsonb, text[], jsonb), public.sheet_rows_here(uuid, jsonb, text[], jsonb), public.sheet_tab_done(uuid, text, boolean),
  public.sheet_watched(uuid, uuid, timestamptz), public.sheet_file_done(uuid, text, boolean, uuid), public.sheet_run_note(jsonb, text) from public, anon, authenticated;
grant execute on function public.sheets_key(), public.sheet_touched(uuid, text), public.sheet_claim(int, uuid), public.sheet_looked(uuid, text, jsonb, jsonb, boolean),
  public.sheet_tab_begin(uuid, text[], int), public.sheet_tab_checked(uuid, jsonb, text[], jsonb), public.sheet_rows_here(uuid, jsonb, text[], jsonb), public.sheet_tab_done(uuid, text, boolean),
  public.sheet_watched(uuid, uuid, timestamptz), public.sheet_file_done(uuid, text, boolean, uuid), public.sheet_run_note(jsonb, text) to service_role;
revoke all on function public.sheets_address() from public, anon;
grant execute on function public.sheets_address() to authenticated;

-- =====================================================================================================
-- F. What the page does
-- =====================================================================================================
create function private.connects_sheets() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('founder', 'business_head', 'portal_admin'), false);
$$;

-- Pastes the link of a sheet. The same file again: it is looked at again.
create function public.sheet_connect(p_link text) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_file text := coalesce(substring(p_link from '/spreadsheets/(?:u/[0-9]+/)?d/([A-Za-z0-9_-]{20,100})'), substring(btrim(p_link) from '^([A-Za-z0-9_-]{30,100})$'));
  v_id uuid;
begin
  if not private.connects_sheets() then
    raise exception using errcode = '42501', message = 'Google Sheets are connected by the Founder, the Business Head and the Portal Admin';
  end if;
  if v_file is null then
    raise exception using errcode = '22023', message = 'This is not the link of a Google Sheet. Open the sheet and copy the whole address from the browser: it starts with https://docs.google.com/spreadsheets/d/';
  end if;
  if (private.sheets_connection()).id is null then
    raise exception using errcode = '55000', message = 'The Google key is not stored yet. Set up Google Sheets under Integrations first.';
  end if;
  insert into public.sheet_files as f (file_id, connected_by) values (v_file, public.current_person_id())
  on conflict (file_id) do update set status = case when f.status = 'off' then 'looking' else f.status end, fails = 0, error = null, next_look_at = now(), last_ok_at = case when f.status = 'off' then null else f.last_ok_at end, updated_at = now()
  returning f.id into v_id;
  perform private.call_sheets(v_id);
  return v_id;
end $$;

-- Makes tabs with headings, lists and the state column in a sheet that is connected: "make all sheets for me" in a new,
-- empty sheet of one's own. (A service account has no space of its own in Google Drive, so it cannot make the file.)
create function public.sheet_prepare(p_file uuid, p_kinds text[]) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not private.connects_sheets() then
    raise exception using errcode = '42501', message = 'Google Sheets are connected by the Founder, the Business Head and the Portal Admin';
  end if;
  if coalesce(cardinality(p_kinds), 0) = 0 or not p_kinds <@ array(select k.kind from public.sheet_kinds() k where cardinality(k.private_to) = 0) then
    raise exception using errcode = '22023', message = 'Choose what to make. Private details and staff costs get a sheet of their own.';
  end if;
  -- Whoever can open the file reads every tab, so the panel never makes a file that mixes them.
  if (select count(distinct k.book) from public.sheet_kinds() k
      where k.kind = any (p_kinds) or k.kind in (select b.kind from public.sheet_tabs b where b.file_id = p_file and b.status <> 'off')) > 1 then
    raise exception using errcode = '22023', message = 'Not everybody may read all of these in the panel, and whoever can open a sheet reads every tab in it. Connect one file for the work of the team, one for deals, one for contracts and money, and one for what is set up once.';
  end if;
  update public.sheet_files f set prepare = p_kinds, next_look_at = now(), updated_at = now() where f.id = p_file and f.status = 'connected';
  if not found then
    raise exception using errcode = '55000', message = 'The sheet is not connected. Look at it again first.';
  end if;
  perform private.call_sheets(p_file);
end $$;

-- What a tab holds, for which team, and whose rights it has. Its first rows are checked then; nothing is taken over.
create function public.sheet_tab_set(p_tab uuid, p_kind text, p_person uuid, p_department uuid default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  b public.sheet_tabs;
  k record;
  v_role public.app_role;
  v_wrong text;
begin
  if not private.connects_sheets() then
    raise exception using errcode = '42501', message = 'Google Sheets are connected by the Founder, the Business Head and the Portal Admin';
  end if;
  select * into b from public.sheet_tabs x where x.id = p_tab for update;
  if not found or not exists (select 1 from public.sheet_files f where f.id = b.file_id and f.status = 'connected') then
    raise exception using errcode = '55000', message = 'The sheet is not connected. Look at it again first.';
  end if;
  select * into k from public.sheet_kinds() x where x.kind = p_kind;
  if not found then
    raise exception using errcode = '22023', message = coalesce(private.sheet_not_live(null, p_kind), 'Choose what the rows of this tab are.');
  end if;
  if b.kind is distinct from p_kind and exists (select 1 from public.sheet_rows r where r.tab_id = p_tab) then
    raise exception using errcode = '55000', message = 'Rows of this tab were saved already, so what it holds does not change. Use another tab.';
  end if;
  select p.role into v_role from public.people p where p.id = p_person and p.auth_user_id is not null and auth_hooks.person_has_access(p.id);
  if v_role is null then
    raise exception using errcode = '22023', message = 'Choose somebody who works here and has signed in to the panel.';
  end if;
  if cardinality(k.private_to) > 0 and not v_role::text = any (k.private_to) then
    raise exception using errcode = '22023', message = 'This kind holds private data. It can act only for ' || case p_kind when 'people_private' then 'HR.' else 'the Founder, the Business Head, HR or Finance.' end;
  end if;
  v_wrong := private.sheet_shared_wrong((select f.shared from public.sheet_files f where f.id = b.file_id), p_kind);
  if v_wrong is not null then
    raise exception using errcode = '55000', message = v_wrong;
  end if;
  v_wrong := private.sheet_header_notes(p_kind, b.header) ->> 'problem';
  if v_wrong is null and b.kind is not distinct from p_kind then
    v_wrong := private.sheet_apart_wrong(p_tab, b.header);
  end if;
  if v_wrong is not null then
    raise exception using errcode = '55000', message = v_wrong;
  end if;
  update public.sheet_tabs x
  set kind = p_kind, person_id = p_person, department_id = p_department, person_role = null, status = 'checking', stopped_for = null, preview = null,
      content_hash = null, notes = private.sheet_header_notes(p_kind, x.header), updated_at = now(), updated_by = public.current_person_id()
  where x.id = p_tab;
  update public.sheet_files f set next_look_at = now(), share_warning = private.sheet_share_warning(f.id) where f.id = b.file_id;
  perform private.call_sheets(b.file_id);
end $$;

-- Take over: only by the person whose rights the tab has, so that nobody lends themselves the rights of somebody else.
create function public.sheet_tab_start(p_tab uuid, p_leaders text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  b public.sheet_tabs;
  v_wrong text;
begin
  select * into b from public.sheet_tabs x where x.id = p_tab for update;
  if not found or b.person_id is distinct from public.current_person_id() then
    raise exception using errcode = '42501', message = 'Only the person this tab acts for can start it: whoever can write in the sheet then writes with their rights.';
  end if;
  if b.status <> 'ready' then
    raise exception using errcode = '55000', message = 'The first rows have to be checked before the take-over. Look at the tab again.';
  end if;
  v_wrong := private.sheet_shared_wrong((select f.shared from public.sheet_files f where f.id = b.file_id and f.status = 'connected'), b.kind);
  if v_wrong is not null then
    raise exception using errcode = '55000', message = v_wrong;
  end if;
  if jsonb_array_length(coalesce(b.preview -> 'leaders', '[]')) > 0 and p_leaders is distinct from b.preview ->> 'leaders_key' then
    raise exception using errcode = '55000', message = 'Some people in this sheet would get a leading role, or lead or manage others. Look at the list and confirm it first.';
  end if;
  update public.sheet_tabs x
  -- Taken over before: it goes on where it was, and its messages are sent.
  set status = case when x.started_at is null then 'first' else 'live' end::public.sheet_tab_status,
      leaders = b.preview -> 'leaders', person_role = public.my_role(), started_at = coalesce(x.started_at, now()), stopped_for = null, content_hash = null, updated_at = now(), updated_by = public.current_person_id()
  where x.id = p_tab;
  update public.sheet_files f set next_look_at = now(), last_change_at = now() where f.id = b.file_id;
  perform private.call_sheets(b.file_id);
end $$;

-- A payment or an invoice that looks like one in the panel: the same one, or another. Said by the person the tab acts for, the
-- Founder or the Business Head.
create function public.sheet_row_answer(p_row uuid, p_answer text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_file uuid;
begin
  if p_answer is null or p_answer not in ('same', 'other') then
    raise exception using errcode = '22023', message = 'Say whether it is the same one or another one.';
  end if;
  update public.sheet_rows r set answer = p_answer, updated_at = now(), updated_by = public.current_person_id()
  from public.sheet_tabs b
  where r.id = p_row and b.id = r.tab_id and r.same_as is not null and (b.person_id = public.current_person_id() or public.is_top())
  returning b.file_id into v_file;
  if v_file is null then
    raise exception using errcode = '42501', message = 'There is nothing to answer in this row any more, or it is not yours to answer.';
  end if;
  update public.sheet_tabs b set content_hash = null where b.id = (select r.tab_id from public.sheet_rows r where r.id = p_row);
  update public.sheet_files f set next_look_at = now() where f.id = v_file;
  perform private.call_sheets(v_file);
end $$;

-- Stops a tab, or a whole file. What was saved stays; the sheet in Google is not touched.
create function public.sheet_tab_stop(p_tab uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.sheet_tabs x
  set status = 'off', stopped_for = null, updated_at = now(), updated_by = public.current_person_id()
  where x.id = p_tab and x.status <> 'off' and (private.connects_sheets() or x.person_id = public.current_person_id());
  if not found then
    raise exception using errcode = '42501', message = 'This tab is stopped already, or it is not yours to stop.';
  end if;
end $$;
create function public.sheet_disconnect(p_file uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not private.connects_sheets() then
    raise exception using errcode = '42501', message = 'Google Sheets are connected by the Founder, the Business Head and the Portal Admin';
  end if;
  update public.sheet_files f set status = 'off', prepare = null, channel_id = null, channel_until = null, busy_until = null, error = null, fails = 0, updated_at = now(), updated_by = public.current_person_id()
  where f.id = p_file;
  update public.sheet_tabs x set status = 'off', stopped_for = null, updated_at = now(), updated_by = public.current_person_id() where x.file_id = p_file and x.status <> 'off';
end $$;
create function public.sheet_look_now(p_file uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not private.connects_sheets() and p_file not in (select private.my_sheet_files()) then
    raise exception using errcode = '42501', message = 'This sheet is not yours to look at.';
  end if;
  update public.sheet_files f set next_look_at = now(), fails = 0, last_ok_at = null, updated_at = now() where f.id = p_file and f.status <> 'off';
  perform private.call_sheets(p_file);
end $$;

revoke all on function private.connects_sheets() from public, anon, authenticated, service_role;
revoke all on function public.sheet_connect(text), public.sheet_prepare(uuid, text[]), public.sheet_tab_set(uuid, text, uuid, uuid), public.sheet_tab_start(uuid, text), public.sheet_row_answer(uuid, text),
  public.sheet_tab_stop(uuid), public.sheet_disconnect(uuid), public.sheet_look_now(uuid) from public, anon;
grant execute on function public.sheet_connect(text), public.sheet_prepare(uuid, text[]), public.sheet_tab_set(uuid, text, uuid, uuid), public.sheet_tab_start(uuid, text), public.sheet_row_answer(uuid, text),
  public.sheet_tab_stop(uuid), public.sheet_disconnect(uuid), public.sheet_look_now(uuid) to authenticated;

-- =====================================================================================================
-- G. The two alert rules that were waiting in the spec since F28
-- =====================================================================================================
create function alerts.registry_sheets()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('work_sheet_sync_failed', '15m', '{}'::text[], '[{"level": 1, "to": ["business_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the sheet is read again, or it was taken off.'),
    ('work_sheet_rows_invalid', '15m', '{}'::text[], '[{"level": 1, "to": ["manager"], "after_working_days": {"param": "working_days"}}]'::jsonb,
     'Cleared: every row of the sheet is saved.');
$$;
comment on function alerts.registry_sheets() is 'P5 sheets: work_sheet_sync_failed and work_sheet_rows_invalid, for the connected Google Sheets (Q-49).';

create function alerts.rule_work_sheet_sync_failed(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with o as (select coalesce(setup.holder('portal_admin'), setup.holder('founder')) as id),
  c as (select x.id from public.integration_connections x where x.provider = 'google_sheets' limit 1),
  runs as (select coalesce((select (r.params ->> 'runs')::int from public.alert_rules r where r.code = 'work_sheet_sync_failed'), 3) as n)
  select 'work_sheet_sync_failed:file:' || f.id, 'integration_connection'::text, (select c.id from c), o.id, alerts.rule_severity('work_sheet_sync_failed'),
         'Google Sheet cannot be read'::text,
         'A connected sheet could not be read ' || f.fails || ' times in a row. What is changed in it does not reach the panel. The page Google Sheets says which one, and why.',
         '/admin/google-sheets'::text, 'file=' || f.id, null::uuid, null::uuid
  from public.sheet_files f, o, runs where f.status in ('connected', 'failed') and f.fails >= runs.n and o.id is not null and exists (select 1 from c)
    and exists (select 1 from public.sheet_tabs b where b.file_id = f.id and b.status in ('first', 'live'))
  union all
  select 'work_sheet_sync_failed:tab:' || b.id, 'integration_connection', (select c.id from c), o.id, alerts.rule_severity('work_sheet_sync_failed'),
         'Google Sheet stopped', 'One tab (' || replace(b.kind, '_', ' ') || ') is not read any more. The page Google Sheets says why, and what to do.',
         '/admin/google-sheets', 'file=' || b.file_id, null, null
  from public.sheet_tabs b, o where b.status = 'stopped' and b.started_at is not null and o.id is not null and exists (select 1 from c);
$$;
create function alerts.rule_work_sheet_rows_invalid(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select 'work_sheet_rows_invalid:' || b.id, 'integration_connection'::text, (select x.id from public.integration_connections x where x.provider = 'google_sheets' limit 1),
         b.person_id, alerts.rule_severity('work_sheet_rows_invalid'), 'Rows of a Google Sheet are not saved'::text,
         n.c || case when n.c = 1 then ' row' else ' rows' end || ' of the sheet of ' || replace(b.kind, '_', ' ')
           || case when n.c = 1 then ' waits or is refused.' else ' wait or are refused.' end || ' The last column of the sheet says why.',
         '/admin/google-sheets'::text, 'file=' || b.file_id, null::uuid, null::uuid
  from public.sheet_tabs b
  cross join lateral (select count(*) as c from public.sheet_rows r where r.tab_id = b.id and r.status in ('waiting', 'refused') and r.since < p_now - interval '15 minutes') n
  where b.status = 'live' and n.c > 0 and exists (select 1 from public.integration_connections x where x.provider = 'google_sheets');
$$;
revoke all on function alerts.registry_sheets(), alerts.rule_work_sheet_sync_failed(timestamptz), alerts.rule_work_sheet_rows_invalid(timestamptz)
  from public, anon, authenticated, service_role;
update public.alert_rules set name = v.name from (values ('work_sheet_sync_failed', 'Google Sheet cannot be read')) v(code, name)
where alert_rules.code = v.code and alert_rules.name is distinct from v.name;

select private.schedule_sync_jobs(true);
