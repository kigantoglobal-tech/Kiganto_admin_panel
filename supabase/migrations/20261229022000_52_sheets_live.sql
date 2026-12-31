-- P5 sheets and P5 live together (Q-49). Sorts after 52_live and 52_client_issue_raised, which it changes in place.
create function pg_temp.patch_sheets_live(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 sheets live: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- 1. A sheet that stops, or cannot be read, raises its alert within seconds. The page Google Sheets has no hint of its own
--    (private.live_pages), as no page of Admin has: it reads itself again while a sheet is being looked at.
select pg_temp.patch_sheets_live('alerts.rule_tables()', $q$    ('{joiner_setup_stale}', '{joiner_setups}'))$q$, $q$    ('{joiner_setup_stale}', '{joiner_setups}'),
    ('{work_sheet_sync_failed}', '{sheet_files,sheet_tabs,integration_connections}'),
    ('{work_sheet_rows_invalid}', '{sheet_tabs,sheet_rows,integration_connections}'))$q$);
create trigger zz_live_mark after insert or update or delete on public.sheet_files for each statement execute function private.live_mark();
create trigger zz_live_mark after insert or update or delete on public.sheet_tabs for each statement execute function private.live_mark();
create trigger zz_live_mark after insert or update or delete on public.sheet_rows for each statement execute function private.live_mark();

-- 2. Whoever writes an issue down needs no message about it. But a row of a sheet is written in the name of the person the
--    sheet acts for, mostly the Founder or the Business Head, and somebody else typed it: they are told.
select pg_temp.patch_sheets_live('alerts.knows_already(public.alerts)', 'from public.client_issues i where i.id = p_alert.record_id',
  'from public.client_issues i where i.id = p_alert.record_id and not exists (select 1 from public.sheet_rows r where r.record_id = i.id)');

-- 3. The first take-over of more than 50 rows is a load like that of a file: the alerts wait until it is through.
select pg_temp.patch_sheets_live('private.live_file_loading(timestamptz)', $q$i.applied_at > p_now - interval '30 seconds')$q$,
  $q$i.applied_at > p_now - interval '30 seconds')
      or exists (select 1 from public.sheet_tabs b join public.sheet_files f on f.id = b.file_id
                 where b.status = 'first' and f.status = 'connected' and (b.preview ->> 'rows')::int > 50 and b.started_at > p_now - interval '15 minutes')$q$);
