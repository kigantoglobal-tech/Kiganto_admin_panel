-- P5-GLUE: the day a tired ad has to be replaced by, for the form "Ask Studio to replace" (docs/02 F12, user decision of
-- 28 Dec 2026: within 5 working days, in the setting creative_replacement_working_days).
--
-- Counted as the KPI STU-08 counts it: the working days after the given day, without weekly days off and holidays, so
-- 1 is the next working day. The form fills the day in; the person may choose another.
create function private.ad_replacement_day(p_from date) returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.add_working_days(p_from, coalesce(
    (select case when jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric between 1 and 60 then (s.value #>> '{}')::numeric::int end
     from public.settings s where s.key = 'creative_replacement_working_days'), 5));
$$;
comment on function private.ad_replacement_day(date) is
  'P5-GLUE: the last day to replace an ad that is tired since the given day: settings.creative_replacement_working_days (5 when unset) working days after it. Owner only.';

create function public.ad_replacement_due() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when (select public.my_role()) in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
              then private.ad_replacement_day(work.local_date(now())) end;
$$;
comment on function public.ad_replacement_due() is
  'P5-GLUE: the day a tired ad that is reported today (India time) has to be replaced by. For the roles that file handoffs (can_write_handoff); null for everybody else.';
revoke all on function private.ad_replacement_day(date), public.ad_replacement_due() from public, anon, authenticated, service_role;
grant execute on function public.ad_replacement_due() to authenticated;

update public.settings set description = 'Working days to replace a tired ad (KPI STU-08; user decision, 28 Dec 2026)'
where key = 'creative_replacement_working_days' and description = 'Working days to replace a tired ad (KPI STU-08; placeholder until it is agreed)';
