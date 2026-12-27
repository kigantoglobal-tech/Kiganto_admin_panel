-- P5 go-live load: the first days after a company was loaded. The rehearsal (supabase/tests/imports/golive) switched the
-- background jobs on a week after the load, as docs/12 says, and looked at every alert of the first nights:
--
--   210 "Daily update missing"      35 people, for the six working days before anybody could open the panel, and every later
--                                   day for whoever had not signed in. Now a daily update, and a Team Lead's weekly
--                                   summary, are owed from the day that person first signed in: alert, boards, home and KPI.
--                                   Whoever is new and does not sign in has the alert joiner_not_signed_in, as before.
--   20 "Monthly report not sent"    a report for the month before the load, or for the few days after it. Now a client whose
--                                   contracts were loaded gets one from the month in which they were there by the 15th.
--   an invoice nobody followed up   an unpaid invoice from before the panel came in as "not sent", so it was listed to send
--                                   again and invoice_unpaid never spoke of it. Now an invoice from a file that has the day
--                                   it was issued was sent on that day.
--   "It was due Sat 17 May"         of a year ago: the alert names the year when it is another one.
create function pg_temp.patch_golive_days(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 go-live: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- Could this person open the panel on that day? From the day of the first sign-in; an account from before that was kept
-- counts from the start; nobody without an account (private.send_update_reminders leaves them out too).
create function work.in_panel_on(p_person uuid, p_day date) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select coalesce(work.local_date(p.first_sign_in_at) <= p_day, p.auth_user_id is not null)
                   from public.people p where p.id = p_person), false);
$$;
comment on function work.in_panel_on(uuid, date) is
  'P5 go-live: true from the day a person first signed in. Nothing they would write in the panel is owed before.';
revoke all on function work.in_panel_on(uuid, date) from public, anon;
grant execute on function work.in_panel_on(uuid, date) to authenticated, service_role;

-- Who led this department then, from the audit log, as KPI FND-07 asks it (kpi.row_at): a new Team Lead does not make the
-- weeks their predecessor missed look as if nobody had owed them.
create function work.lead_on(p_department uuid, p_at timestamptz) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select (kpi.row_at('departments', d.id, p_at, to_jsonb(d)) ->> 'lead_person_id')::uuid from public.departments d where d.id = p_department;
$$;
comment on function work.lead_on(uuid, timestamptz) is 'P5 go-live: who led a department at that moment, by the audit log; null when nobody did.';
revoke all on function work.lead_on(uuid, timestamptz) from public, anon;
grant execute on function work.lead_on(uuid, timestamptz) to authenticated, service_role;

do $$
begin
  -- ---- daily updates ----
  perform pg_temp.patch_golive_days('alerts.rule_daily_update_missing(timestamptz)'::regprocedure, '    and auth_hooks.person_has_access(p.id)
    and not exists (select 1 from public.leave_requests l', '    and auth_hooks.person_has_access(p.id)
    and work.in_panel_on(p.id, x.day)
    and not exists (select 1 from public.leave_requests l');
  perform pg_temp.patch_golive_days('public.daily_update_board(date,date,uuid)'::regprocedure, 'or c.day < c.created_on
', 'or c.day < c.created_on
                or not work.in_panel_on(c.id, c.day)
');
  perform pg_temp.patch_golive_days('kpi.delivery_update_facts(date,date)'::regprocedure, '    and coalesce((o.was ->> ''daily_update_required'')::boolean, false)',
    '    and coalesce((o.was ->> ''daily_update_required'')::boolean, false)
    and (u.submitted_at is not null or work.in_panel_on(o.id, o.day))');
  -- ---- weekly summaries: the one due on a Monday is about the seven days before it ----
  perform pg_temp.patch_golive_days('alerts.rule_weekly_summary_missing(timestamptz)'::regprocedure, '  where d.lead_person_id is not null
', '  where d.lead_person_id is not null
    and work.in_panel_on(d.lead_person_id, x.week - 7)
');
  perform pg_temp.patch_golive_days('public.weekly_summary_board(int)'::regprocedure, '           when now() < work.weekly_summary_due(w.week) then ''due''',
    '           when not work.in_panel_on(work.lead_on(d.id, work.weekly_summary_due(w.week)), w.week - 7) then ''not_due''
           when now() < work.weekly_summary_due(w.week) then ''due''');
  perform pg_temp.patch_golive_days('kpi.summaries_due(date,date)'::regprocedure, '    and ((l.id is not null and coalesce(',
    '    and ((l.id is not null and (s.submitted_at is not null or work.in_panel_on(l.id, w.week - 7)) and coalesce(');
  perform pg_temp.patch_golive_days('private.home_facts(text)'::regprocedure, 'and (s.submitted_at is not null or d.created_at < x.due);',
    'and (s.submitted_at is not null or (d.created_at < x.due and work.in_panel_on(d.lead_person_id, v_monday - 7)));');
  -- ---- monthly reports ----
  perform pg_temp.patch_golive_days('private.monthly_reports_tick(timestamptz)'::regprocedure, '      and coalesce(b.client_since, work.local_date(b.created_at)) < v_this
', '      and coalesce(b.client_since, work.local_date(b.created_at)) < v_this
      -- A client from before the panel: from the month in which its first contract was there by the 15th. A contract that
      -- was typed in the panel has no such day: then the client was here already.
      and coalesce((select min(coalesce(c.imported_on, v_month)) from public.contracts c where c.brand_id = b.id), v_month) <= v_month + 14
');
  -- ---- invoices ----
  perform pg_temp.patch_golive_days('private.guard_invoices()'::regprocedure, '  if (tg_op = ''INSERT'' and (new.source is distinct from',
    '  -- A sheet of invoices holds what the clients have: one with the day it was issued was sent on that day.
  if tg_op = ''INSERT'' and private.importing_sheet() is not distinct from ''invoices'' and new.kind <> ''credit_note''
     and new.issued_on <= v_today then
    new.status := ''sent'';
    new.sent_on := new.issued_on;
  end if;

  if (tg_op = ''INSERT'' and (new.source is distinct from');
  perform pg_temp.patch_golive_days('alerts.rule_invoice_unpaid(timestamptz)'::regprocedure, '           || alerts.day_text(i.due_on) || ',
    '           || alerts.day_text(i.due_on)
           || case when extract(year from i.due_on) <> extract(year from work.local_date(p_now)) then to_char(i.due_on, '' YYYY'') else '''' end || ');
end $$;
