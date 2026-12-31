-- P5-FIX: the alert "Weekly summary missing" asks who led the department when the summary was due, as the page does
-- (weekly_summary_board, 20261227031000). It asked who leads it today, so a Team Lead who was appointed after the due time got
-- an alert for a summary nobody owed. Where somebody did lead then, the alert stays, with today's lead, who can still write it,
-- and names the person it was due from.
do $$
declare
  v_fn constant regprocedure := 'alerts.rule_weekly_summary_missing(timestamptz)';
  v text := pg_get_functiondef(v_fn);
  v_in constant text := 'work.in_panel_on(d.lead_person_id, x.week - 7,';
  v_name constant text := 'alerts.name_of(d.lead_person_id)';
begin
  if length(v) - length(replace(v, v_in, '')) <> length(v_in) or length(v) - length(replace(v, v_name, '')) <> length(v_name) then
    raise exception 'P5-FIX: % has not each of the two places once', v_fn;
  end if;
  v := replace(v, v_in, 'work.in_panel_on(work.lead_on(d.id, work.weekly_summary_due(x.week)), x.week - 7,');
  execute replace(v, v_name, 'alerts.name_of(work.lead_on(d.id, work.weekly_summary_due(x.week)))');
end $$;
