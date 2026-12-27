-- P1-T04 (9 of 10): policies for the Collaboration module (spec module "Collaboration", 12 tables):
--   threads, thread_messages, thread_participants, message_reactions, notifications,
--   notification_preferences, person_settings, push_subscriptions, alert_rules, alerts, alert_events,
--   access_requests
--
--   Threads         P1-T09 owns threads, realtime and storage. Until then the four thread tables are
--                   deny-all for authenticated: SELECT using (false), INSERT and UPDATE with check
--                   (false). This is a minimal safe placeholder, pinned by 03_policy_shape_t04, which
--                   P1-T09 replaces.
--   Notifications   Recipient only. Written by notify() (definer, P1-T09 and later), so authenticated
--                   inserts none. The recipient marks done and snoozes (done_at, snoozed_until; P1-T04b).
--   Own settings    notification_preferences, person_settings, push_subscriptions: owner only.
--   Alert rules     Everyone reads. The Founder and the Business Head write every rule. The Portal Admin
--                   writes the non-business (integration) rules, enabled and the thresholds (params) only
--                   (round 2, QA D-6: can_edit_alert_rule and the trigger guard_alert_rules). The rules
--                   are seeded from spec/alert_rules.json, so nobody inserts.
--   Alerts          Raised only by the SQL engine (G-16), so authenticated inserts none. Readers: the
--                   owner and their line, the Founder, the Business Head, the Portal Admin for
--                   integration rules, and anyone who may read the record's content (can_see_record,
--                   that is private.can_read_record_content, round 2 H-2; it refuses record_type
--                   'alert', so an alert about an alert is read through its owner only). The owner, their line, top and
--                   the Portal Admin (integration rules) acknowledge, snooze and note (P1-T04b limits
--                   the columns). alert_events: as the alert (a subquery on alerts, run as the caller),
--                   written only by the engine.
--   Access requests Spec: the requester, their Team Lead and delegates, the Founder, the Business Head
--                   and the Portal Admin. The requester files in their own name, pending; the deciders
--                   (can_decide_access_request) decide. Nobody decides their own request: a decider's
--                   own row stays pending, and the requester (person_id) is never changed by a direct
--                   write (column grants; LOG P1-T04 decision 10).

-- ---- threads (deny-all placeholder until P1-T09) -----------------------------------------------------
create policy threads_select on public.threads for select to authenticated
  using (false);
create policy threads_insert on public.threads for insert to authenticated
  with check (false);
create policy threads_update on public.threads for update to authenticated
  using (false) with check (false);

create policy thread_messages_select on public.thread_messages for select to authenticated
  using (false);
create policy thread_messages_insert on public.thread_messages for insert to authenticated
  with check (false);
create policy thread_messages_update on public.thread_messages for update to authenticated
  using (false) with check (false);

create policy thread_participants_select on public.thread_participants for select to authenticated
  using (false);
create policy thread_participants_insert on public.thread_participants for insert to authenticated
  with check (false);
create policy thread_participants_update on public.thread_participants for update to authenticated
  using (false) with check (false);

create policy message_reactions_select on public.message_reactions for select to authenticated
  using (false);
create policy message_reactions_insert on public.message_reactions for insert to authenticated
  with check (false);
create policy message_reactions_update on public.message_reactions for update to authenticated
  using (false) with check (false);

-- ---- notifications -----------------------------------------------------------------------------------
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = (select public.current_person_id()));
create policy notifications_insert on public.notifications for insert to authenticated
  with check (false);
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select public.current_person_id()))
  with check (recipient_id = (select public.current_person_id()));

-- ---- a person's own settings -------------------------------------------------------------------------
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (person_id = (select public.current_person_id()));
create policy notification_preferences_insert on public.notification_preferences for insert to authenticated
  with check (person_id = (select public.current_person_id()));
create policy notification_preferences_update on public.notification_preferences for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

create policy person_settings_select on public.person_settings for select to authenticated
  using (person_id = (select public.current_person_id()));
create policy person_settings_insert on public.person_settings for insert to authenticated
  with check (person_id = (select public.current_person_id()));
create policy person_settings_update on public.person_settings for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (person_id = (select public.current_person_id()));
create policy push_subscriptions_insert on public.push_subscriptions for insert to authenticated
  with check (person_id = (select public.current_person_id()));
create policy push_subscriptions_update on public.push_subscriptions for update to authenticated
  using (person_id = (select public.current_person_id()))
  with check (person_id = (select public.current_person_id()));

-- ---- alert rules -------------------------------------------------------------------------------------
create policy alert_rules_select on public.alert_rules for select to authenticated
  using ((select public.current_person_id()) is not null);
create policy alert_rules_insert on public.alert_rules for insert to authenticated
  with check (false);
-- docs/04 §3 "Settings, alert thresholds": Admin "RW (no business thresholds)". Rows: the Founder and the
-- Business Head every rule, the Portal Admin the integration rules (can_edit_alert_rule).
create policy alert_rules_update on public.alert_rules for update to authenticated
  using ((select public.can_edit_alert_rule(code)))
  with check ((select public.can_edit_alert_rule(code)));

-- Columns (round 2, QA D-6): below the Founder and the Business Head (in practice the Portal Admin, the
-- only other writer), an update changes only enabled and params (the thresholds, e.g. {"days": 3}).
-- Severity, escalation (who is told, and when), manual_resolve, the name, the schedule and the code are
-- business settings, the Founder's and the Business Head's. Every other column is compared, so a column
-- added later is guarded too. For authenticated callers only (definer code and the service role are not
-- bound), as P1-T03's guards.
create or replace function private.guard_alert_rules() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or public.is_top() then
    return new;
  end if;
  if (to_jsonb(new) - '{enabled,params}'::text[]) is distinct from (to_jsonb(old) - '{enabled,params}'::text[]) then
    raise exception using errcode = '42501',
      message = 'alert_rules: the Portal Admin changes only enabled and the thresholds (params) of the integration rules; the rest needs the Founder or the Business Head (docs/04 §3)';
  end if;
  return new;
end $$;
comment on function private.guard_alert_rules() is
  'alert_rules columns (P1-T04 round 2, QA D-6): below the top, only enabled and params change.';
revoke all on function private.guard_alert_rules() from public, anon, authenticated;
create trigger guard_alert_rules before update on public.alert_rules
  for each row execute function private.guard_alert_rules();

-- ---- alerts and their history ------------------------------------------------------------------------
create policy alerts_select on public.alerts for select to authenticated
  using ((select public.can_see_alert_for(owner_id, rule_code))
         or (select public.can_see_record(record_type, record_id)));
create policy alerts_insert on public.alerts for insert to authenticated
  with check (false);
create policy alerts_update on public.alerts for update to authenticated
  using ((select public.can_see_alert_for(owner_id, rule_code)))
  with check ((select public.can_see_alert_for(owner_id, rule_code)));

-- alert_events: as the alert. The subquery reads alerts as the caller, so alerts_select decides. It does
-- not go through can_see_record, which refuses 'alert' (LOG P1-T04 decision 9). It decides from the row's own alert_id and its parent, never by looking the event up by
-- id.
create policy alert_events_select on public.alert_events for select to authenticated
  using (exists (select 1 from public.alerts a where a.id = alert_events.alert_id));
create policy alert_events_insert on public.alert_events for insert to authenticated
  with check (false);
create policy alert_events_update on public.alert_events for update to authenticated
  using (false) with check (false);

-- ---- access requests ---------------------------------------------------------------------------------
-- The requester never changes (LOG P1-T04 decision 10): otherwise a decider could move a request of
-- their own to someone else and approve it in one statement. Table-level UPDATE is replaced by column
-- grants without person_id (and without id, created_at and created_by, as on people in P1-T03).
revoke update on public.access_requests from authenticated;
grant update (scope_type, scope_id, reason, status, decider_id, decided_at, decision_note, updated_at, updated_by)
  on public.access_requests to authenticated;

create policy access_requests_select on public.access_requests for select to authenticated
  using (person_id = (select public.current_person_id())
         or (select public.can_decide_access_request(person_id))
         or (select public.my_role()) = 'portal_admin');
-- No self-approval (LOG P1-T04 decision 10): a request is filed pending (access_status; the column
-- default), and on a row of their own a decider (the Founder or the Business Head, whom
-- can_decide_access_request also lets through for themselves) keeps it pending. The grant itself is
-- written only by the approval RPC (access_grants: no direct writes, P1-T03).
create policy access_requests_insert on public.access_requests for insert to authenticated
  with check (person_id = (select public.current_person_id()) and status = 'pending');
-- A delegate never decides the request of whoever delegated to them (can_decide_request_of; round 2,
-- security M-1), so the row is not theirs to update while the delegation runs.
create policy access_requests_update on public.access_requests for update to authenticated
  using ((select public.can_decide_access_request(person_id))
         and (person_id = (select public.current_person_id()) or (select public.can_decide_request_of(person_id))))
  with check ((select public.can_decide_access_request(person_id))
              and (person_id <> (select public.current_person_id()) or status = 'pending')
              and (person_id = (select public.current_person_id()) or (select public.can_decide_request_of(person_id))));
