-- P3-T09 (3 of 4): the alert rule client_report_not_sent (docs/02 F15, spec A("client_report_not_sent")), in P1-T13's
-- engine, listed by alerts.registry_reports(). alerts.run, alerts.targets and alerts.targets_known are not touched.
--
--   client_report_not_sent  client_report  owner the brand's Account Manager  15m
--
-- What alert text may say (09_alert_rules_work header): the rule's own words, dates and times. Not the client, a
-- contact or a number of the report.

create function alerts.registry_reports()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- Spec: the Digital Marketing Head, no time given. The daily report is only good on its own day, so soon.
    ('client_report_not_sent', '15m', '{}'::text[],
     '[{"level": 1, "to": ["digital_marketing_head"], "after_hours": 2}]'::jsonb,
     'Cleared: the report was sent, or its day is over.');
$$;
comment on function alerts.registry_reports() is
  'The client report rule (P3-T09): code, run bucket, first responders besides the owner, default escalation ladder, clear note.';

-- Daily: not with the client 15 minutes after its time, until the next one is due. This is also how the Account
-- Manager hears that a report waits for late numbers. Monthly: past its due time, until it was sent. Not when the
-- brand gets no reports any more, or nobody there is marked for the daily one: then it was switched off.
create function alerts.rule_client_report_not_sent(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  select ('client_report_not_sent:' || r.id)::text, 'client_report'::text, r.id, o.owner,
         alerts.rule_severity('client_report_not_sent'),
         case r.kind when 'daily' then 'Daily report not sent: ' || alerts.day_text(r.period_start)
                     else 'Monthly report not sent: ' || to_char(r.period_start, 'FMMonth YYYY') end,
         'Due ' || alerts.at_text(r.due_at) || '. ' || case
           when r.kind = 'monthly' and r.status = 'draft' then 'It is still a draft.'
           when r.kind = 'monthly' and r.status = 'approved' then 'It is approved but not sent.'
           when r.status_note in ('meta_late', 'google_late') and r.status = 'not_sent' then
             'It was not sent, because the numbers from ' || case r.status_note when 'meta_late' then 'Meta' else 'Google Ads' end || ' did not come in time.'
           when r.status_note = 'meta_late' then 'It waits for the numbers from Meta.'
           when r.status_note = 'google_late' then 'It waits for the numbers from Google Ads.'
           when r.status_note in ('meta_lost', 'google_lost') then
             'We lost access to an ad account on ' || case r.status_note when 'meta_lost' then 'Meta' else 'Google Ads' end || '. Ask for access again, or archive the account.'
           when r.status_note = 'zone_unknown' then 'The time zone of an ad account is not known yet, so nobody can say when its day is over.'
           when r.status_note = 'build_failed' then 'Its numbers could not be put together. Tell IT.'
           when r.status_note = 'too_late' then 'It was not sent in time, and its day is over.'
           when r.status_note = 'sending_off' then 'Sending is switched off.'
           when r.status_note = 'no_contact' then 'No contact has an address it can go to.'
           when r.status_note = 'no_answer' then 'It is not known whether it arrived: the service did not answer. Open the report and decide.'
           when r.status_note = 'failed' then 'It could not be delivered to anyone.'
           else 'It has not gone out yet.' end,
         '/reports/' || r.id, null::text, r.brand_id, null::uuid
  from public.client_reports r
  join public.brands b on b.id = r.brand_id
  cross join lateral (
    select case when auth_hooks.person_has_access(b.account_manager_id)
                     and threads.person_sees(b.account_manager_id, 'brand', b.id, null) then b.account_manager_id
                else alerts.brand_lead(b.id) end as owner) o
  where r.sent_at is null and private.brand_gets_reports(r.brand_id, r.kind)
    and case r.kind
          when 'daily' then p_now >= r.due_at + interval '15 minutes' and p_now < r.due_at + interval '24 hours'
                            and exists (select 1 from public.brand_contacts c
                                        where c.brand_id = r.brand_id and c.receives_daily_report and c.archived_at is null)
          when 'monthly' then p_now > r.due_at
          else false end;
$$;

revoke all on function alerts.registry_reports(), alerts.rule_client_report_not_sent(timestamptz)
  from public, anon, authenticated, service_role;
