-- Review of 28 December 2026, B-2: an event about an email to a colleague counts only when it is about the address we would
-- write to now, as it is for a client's report. An address that was corrected since is old news.
do $$
declare
  v_def text := pg_get_functiondef('private.record_email_failures(jsonb, timestamptz)'::regprocedure);
  v_old constant text := 'where n.id = x.id and (n.email_state = ''sent'' or n.email_state = ''waiting'' and n.email_attempts > 0) for update;';
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception '20261229023000: the line of a notification was not found once in private.record_email_failures';
  end if;
  execute replace(v_def, v_old, 'where n.id = x.id and (n.email_state = ''sent'' or n.email_state = ''waiting'' and n.email_attempts > 0)
        and exists (select 1 from public.people p where p.id = n.recipient_id and lower(p.work_email::text) = lower(btrim(x.email))) for update;');
end $$;
