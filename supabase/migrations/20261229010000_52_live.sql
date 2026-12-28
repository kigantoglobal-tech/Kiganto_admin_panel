-- P5 live (Q-49, 28 Dec 2026): what somebody writes raises its alert within seconds, and open pages show it.
--
-- One job, private.live_tick(), every 5 seconds, on staging and production. Between two runs nothing happens but this:
-- a statement trigger on the tables below notes the name of the table that changed (private.live_marks), once in a
-- transaction. It holds no id, no person and no text.
--
--   1. The marks become marked rules (alerts.rule_tables: which rule reads which table, one list, held to the text of the
--      rules by supabase/tests/alerts/15_live.test.sql) and marked pages (private.live_pages).
--   2. The marked rules run, each through alerts.run, so everything of the engine stays as it is: one open episode for each
--      dedupe_key, closing, the ladder, one rule that fails stops no other. A rule is run whole: it is a few milliseconds,
--      and an alert that closes does so because its record is NOT in the answer any more, which a part of a rule cannot say.
--   3. The marked pages get a hint on Realtime, live:<page>: "read again", nothing else.
--   4. A new urgent message does not wait for the minute: dispatch is called at once. Quiet hours, caps and muting are
--      dispatch's own and hold as before.
--
-- The three cron runs of alerts.run stay: they raise what comes from time passing.
--
-- No storm. Marks are a set, so 2,000 writes are one mark. A rule runs every 5 seconds at most; one that
-- took more than half a second rests 20 times as long as it took, so no rule keeps the server busy, however much is
-- written. While a file is being loaded the rules wait until it is quiet (private.live_file_loading), because half a load
-- is full of problems that the next file solves. A page gets one hint in 15 seconds (the overview one in 5), and half as
-- many once it had 1,500 in a day.
--
-- A write is never refused or kept waiting: the note is one insert into a table without an index to fight over, and
-- whatever goes wrong with it is a warning. If the job stands still, the cron runs still find everything.

-- =====================================================================================================
-- A. Which rule reads which table
-- =====================================================================================================
create function alerts.rule_tables() returns table (code text, tbl text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with list (codes, tables) as (values
    ('{task_overdue,task_review_waiting,task_blocked,capacity_overload}'::text[], '{tasks}'::text[]),
    ('{daily_update_missing}', '{daily_updates,leave_requests,people}'),
    ('{weekly_summary_missing}', '{department_summaries}'),
    ('{blocker_unowned}', '{blockers}'),
    ('{handoff_not_accepted}', '{handoffs}'),
    ('{remark_overdue}', '{threads}'),
    ('{decision_overdue}', '{decisions}'),
    ('{call_unclaimed}', '{calls,opportunities}'),
    ('{call_notes_missing}', '{calls,opportunities,brands}'),
    ('{deal_stuck}', '{opportunities}'),
    ('{growth_plan_missing}', '{opportunities,growth_plans}'),
    ('{proposal_followup_due}', '{opportunities,proposals}'),
    ('{proposal_approval_waiting}', '{projects}'),
    ('{sow_approval_waiting}', '{sows,opportunities,brands}'),
    ('{sow_not_signed}', '{sows,opportunities,proposals}'),
    ('{onboarding_incomplete}', '{opportunities,onboarding_items,platform_access,proposals,sows,sow_items,contracts,contract_services,brands,brand_contacts,brand_links,brand_members}'),
    ('{invoice_not_sent}', '{invoices,contracts,brands}'),
    ('{invoice_unpaid}', '{invoices,brands}'),
    ('{renewal_due}', '{contracts,calls,brands}'),
    ('{client_issue_raised,client_issue_sla}', '{client_issues,brands}'),
    ('{brand_health_red}', '{brands}'),
    ('{ad_spend_cap,roas_below_floor,budget_pacing_off,ad_account_disconnected,creative_fatigue,tracking_check_due}',
     '{ad_accounts,ad_campaigns,ad_metrics_daily,ad_spend_intraday,budget_plans,tracking_checks,brands}'),
    ('{creative_fatigue}', '{ad_creatives}'),
    ('{ad_account_disconnected}', '{integration_connections}'),
    ('{integration_stale}', '{integration_connections,sync_runs,ad_accounts}'),
    ('{posts_behind_plan}', '{content_items,social_accounts,brands}'),
    ('{qc_skipped}', '{content_items}'),
    ('{client_report_not_sent}', '{client_reports,client_report_deliveries,brand_contacts,brands}'),
    ('{studio_item_late}', '{studio_items}'),
    ('{deliverables_behind}', '{monthly_deliverables,contracts,sows,sow_items,brands}'),
    ('{meeting_conflict}', '{meetings,meeting_participants,calendar_busy}'),
    ('{access_request_pending}', '{access_requests}'),
    ('{joining_documents_due}', '{people,people_private}'),
    ('{joiner_not_signed_in}', '{people}'),
    ('{setup_incomplete}', '{people,person_setup_steps}'),
    ('{setup_request_pending}', '{setup_requests}'),
    ('{joiner_setup_stale}', '{joiner_setups}'))
  select distinct c, t from list l cross join unnest(l.codes) c cross join unnest(l.tables) t
  union
  -- Another threshold, another severity, switched off or on: every rule, it is rare.
  select r.code, 'alert_rules' from alerts.rules() r;
$$;
comment on function alerts.rule_tables() is
  'P5 live: which alert rule reads which table. A change of the table starts the rule within seconds (private.live_tick). A new rule needs its lines here: supabase/tests/alerts/15_live.test.sql reads the rules and says what is missing.';

-- What rules read besides, and why a change of it waits for the regular run.
create function alerts.rule_tables_by_time() returns table (tbl text, why text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('people', 'names, roles and logins of owners; the rules about people have it in alerts.rule_tables'),
    ('departments', 'names and leads'),
    ('audit_log', 'who led a department before (work.lead_on); written with the department itself'),
    ('services', 'names'),
    ('holidays', 'the calendar'),
    ('projects', 'the department and brand of a blocker; the rule about projects has it in alerts.rule_tables'),
    ('tasks', 'the key and brand of a blocker; the rules about tasks have it in alerts.rule_tables'),
    ('task_events', 'written with the task itself'),
    ('opportunity_stage_history', 'written with the deal itself'),
    ('sow_contract_prices', 'written with the SOW itself'),
    ('client_report_deliveries', 'whether emails go out: no email for a while is a matter of time; the rule about reports has it in alerts.rule_tables'),
    ('notifications', 'whether emails go out, likewise'),
    ('brand_stops', 'written with the brand itself'),
    ('contract_stops', 'written with the contract itself'),
    ('alerts', 'the engine''s own record; a rule that asks how long an alert has been open waits for time'),
    ('alert_rules', 'starts every rule already');
$$;
comment on function alerts.rule_tables_by_time() is
  'P5 live: the tables alert rules read whose changes start nothing, each with the reason.';

-- =====================================================================================================
-- B. Which page shows which tables
-- =====================================================================================================
-- roles: who has the page in the menu (web/src/lib/nav.ts; web/src/components/live/pages.test.ts compares the two); a
-- Team Lead and an employee where the page is one of their department. gap_s: the least time between two hints.
-- Not here, on purpose, because the time of the change alone would say something: requests to HR (the Business Head could
-- learn that the Founder got one), performance reviews and total scores, private details and costs of people. What waits
-- for the Founder alone reaches the Founder as a message, and that refreshes their page too.
create function private.live_pages() returns table (page text, gap_s int, roles public.app_role[], tables text[])
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('overview', 5, '{founder,business_head,digital_marketing_head,operations_head,sales_head}'::public.app_role[],
     '{tasks,blockers,handoffs,decisions,alerts,client_issues,brands,opportunities,calls,proposals,sows,onboarding_items,contracts,invoices,payments,projects,milestones,incidents,monthly_deliverables,content_items,studio_items,ad_accounts,daily_updates,department_summaries,leave_requests,access_requests,client_reports,kpi_measurements}'::text[]),
    ('home', 15, '{sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}',
     '{tasks,blockers,handoffs,decisions,alerts,client_issues,opportunities,calls,onboarding_items,invoices,projects,milestones,content_items,studio_items,daily_updates,department_summaries,leave_requests,access_requests}'),
    ('tasks', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}',
     '{tasks,reviews}'),
    ('projects', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}',
     '{projects,milestones,defects,releases,incidents,evaluations}'),
    ('handoffs', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}',
     '{handoffs}'),
    ('blockers', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}',
     '{blockers}'),
    ('brands', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_ops,account_manager,team_lead,employee,finance}',
     '{brands,client_issues,brand_members,brand_contacts,brand_links,contracts,contract_services,sows,sow_items,monthly_deliverables,onboarding_items,platform_access}'),
    ('sales', 15, '{founder,business_head,sales_head,sales_exec,sales_ops,account_manager,finance}',
     '{opportunities,calls,growth_plans,proposals,proposal_follow_ups,sows,sow_items,onboarding_items}'),
    ('billing', 15, '{founder,business_head,sales_head,account_manager,finance}', '{invoices,payments,contracts}'),
    ('reports', 15, '{founder,business_head,digital_marketing_head,account_manager}', '{client_reports,client_report_deliveries}'),
    ('content', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,employee}',
     '{content_items,social_accounts,social_metrics_daily}'),
    ('ads', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,employee}',
     '{ad_accounts,ad_campaigns,ad_creatives,ad_metrics_daily,ad_spend_intraday,budget_plans,tracking_checks}'),
    ('seo', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,team_lead,employee}',
     '{seo_sites,seo_keywords,seo_issues,seo_metrics_daily}'),
    ('influencers', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,employee}',
     '{creators,creator_outreach,influencer_campaigns,campaign_creators}'),
    ('studio', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,employee}',
     '{studio_items}'),
    ('decisions', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead}',
     '{decisions}'),
    ('updates', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance}',
     '{daily_updates,daily_update_items,department_summaries,leave_requests}'),
    ('kpis', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}',
     '{kpi_measurements,kpi_targets}'),
    ('calendar', 15, '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}',
     '{meetings,meeting_participants}');
$$;
comment on function private.live_pages() is
  'P5 live: the pages that show changes by themselves: the tables on each, who may be told that something on it changed, and the least seconds between two hints. A hint says "read again" and nothing else.';

-- =====================================================================================================
-- C. What the job remembers
-- =====================================================================================================
-- Private tables, like private.task_reminders: not business records, not in the spec, nobody signed in reads them.
-- Unlogged: after a crash the marks are gone and the regular runs find what they were for.
create unlogged table private.live_marks (
  id bigint generated always as identity primary key,
  tbl text not null,
  at timestamptz not null default clock_timestamp());
comment on table private.live_marks is
  'P5 live: a table was written to; the name only. Added by private.live_mark, taken away by the next private.live_tick.';
create table private.live_rules (
  code text primary key,
  marked_at timestamptz,
  ran_at timestamptz,
  took_ms int);
comment on table private.live_rules is
  'P5 live: the alert rules that wait to run since a table they read changed (marked_at), and when they ran last and for how long.';
create table private.live_sent (
  page text primary key,
  marked_at timestamptz,
  sent_at timestamptz,
  day date,
  sent_today int not null default 0);
comment on table private.live_sent is
  'P5 live: the pages that wait for a hint (marked_at), the last hint, and how many went out on that day (docs/07 section 10: what Realtime costs).';
create table private.live_state (
  only_one boolean primary key default true check (only_one),
  ticked_at timestamptz,
  dispatch_at timestamptz);
insert into private.live_state default values;
comment on table private.live_state is
  'P5 live: one row: the last run that had something to do, and when dispatch was called last without waiting for its minute.';
alter table private.live_marks enable row level security;
alter table private.live_rules enable row level security;
alter table private.live_sent enable row level security;
alter table private.live_state enable row level security;
revoke all on private.live_marks, private.live_rules, private.live_sent, private.live_state from public, anon, authenticated, service_role;

-- =====================================================================================================
-- D. The mark
-- =====================================================================================================
create function private.live_mark() returns trigger
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_done text := coalesce(current_setting('kiganto.live_marked', true), '');
begin
  -- Once for each table and transaction. "off" while the job itself writes, or it would start itself again.
  if v_done = 'off' or position(',' || tg_table_name || ',' in v_done) > 0 then
    return null;
  end if;
  insert into private.live_marks (tbl) values (tg_table_name);
  perform set_config('kiganto.live_marked', v_done || ',' || tg_table_name || ',', true);
  return null;
exception when others then
  raise warning 'live_mark: a change of % was not noted (%)', tg_table_name, sqlstate;
  return null;
end $$;
comment on function private.live_mark() is
  'P5 live: notes that this table changed, once in a transaction. Never stops the write.';
revoke all on function private.live_mark() from public, anon, authenticated, service_role;

do $$
declare
  t text;
begin
  for t in
    select x.tbl from alerts.rule_tables() x
    union
    select unnest(p.tables) from private.live_pages() p
    order by 1
  loop
    execute format('create trigger zz_live_mark after insert or update or delete on public.%I
                    for each statement execute function private.live_mark()', t);
  end loop;
end $$;

-- =====================================================================================================
-- E. The job
-- =====================================================================================================
create function private.live_file_loading(p_now timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.imports i
                 where i.status = 'applied' and i.rows_ok > 50 and i.applied_at > p_now - interval '30 seconds');
$$;
comment on function private.live_file_loading(timestamptz) is
  'P5 live: a file of more than 50 rows was loaded in the last 30 seconds, so more may follow. A few rows, as a sheet sends them, never count.';

create function private.live_hint(p_page text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_topic text := current_setting('realtime.topic', true);
begin
  -- A database without the Realtime service's functions (a bare Postgres for tests) sends nothing.
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null then
    return;
  end if;
  perform realtime.send('{}'::jsonb, 'changed', 'live:' || p_page, true);
  -- realtime.send runs SET LOCAL realtime.topic: give the transaction its own value back.
  perform set_config('realtime.topic', coalesce(v_topic, ''), true);
end $$;
comment on function private.live_hint(text) is
  'P5 live: "read again" on live:<page>, with an empty payload. Owner only.';

create function private.live_tick(p_now timestamptz default clock_timestamp()) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_tables text[];
  v_since timestamptz;
  v_start timestamptz;
  v_one_start timestamptz;
  v_one jsonb;
  v_ran text[] := '{}';
  v_pages text[] := '{}';
  v_alerts int := 0;
  v_dispatch boolean := false;
  v_day date := (p_now at time zone 'Asia/Kolkata')::date;
  r record;
begin
  -- One at a time; a second one has nothing to add.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('private.live_tick')) then
    return '{"busy": true}'::jsonb;
  end if;
  perform pg_catalog.set_config('kiganto.live_marked', 'off', true);

  -- 1. What changed.
  with gone as (delete from private.live_marks m returning m.tbl, m.at)
  select array_agg(distinct g.tbl), min(g.at) into v_tables, v_since from gone g;
  if v_tables is not null then
    insert into private.live_rules as x (code, marked_at)
    select distinct t.code, v_since from alerts.rule_tables() t
    where t.tbl = any (v_tables) and exists (select 1 from alerts.rules() a where a.code = t.code)
    on conflict (code) do update set marked_at = coalesce(x.marked_at, excluded.marked_at);
    insert into private.live_sent as x (page, marked_at)
    select p.page, v_since from private.live_pages() p where p.tables && v_tables
    on conflict (page) do update set marked_at = coalesce(x.marked_at, excluded.marked_at);
  end if;

  -- 2. The rules. Not beside a regular run (it finds the same), not while a file is loading, but never later than 10
  -- minutes; at most 3 seconds in one go, the rest at the next; one that takes over a second last, and by itself.
  if exists (select 1 from private.live_rules x where x.marked_at is not null)
     and pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('alerts.run')) then
    v_start := clock_timestamp();
    for r in
      select x.code, x.marked_at, coalesce(x.took_ms, 0) as took_ms from private.live_rules x
      where x.marked_at is not null
        and (x.ran_at is null or x.ran_at <= p_now - make_interval(secs => case when x.took_ms > 500 then x.took_ms / 50.0 else 4 end))
        and (x.marked_at < p_now - interval '10 minutes' or not private.live_file_loading(p_now))
      order by coalesce(x.took_ms, 0) > 1000, x.marked_at, coalesce(x.took_ms, 0), x.code
    loop
      exit when clock_timestamp() > v_start + interval '3 seconds';
      -- What the quick ones raised is seen when this run ends: a slow one goes alone, but does not wait for ever.
      exit when r.took_ms > 1000 and v_ran <> '{}' and r.marked_at > p_now - interval '2 minutes';
      v_one_start := clock_timestamp();
      begin
        v_one := alerts.run('all', p_now, r.code);
        v_alerts := v_alerts + (v_one ->> 'raised')::int + (v_one ->> 'changed')::int + (v_one ->> 'cleared')::int
                    + (v_one ->> 'reopened')::int + (v_one ->> 'escalated')::int;
      exception when others then
        raise warning 'live_tick: the rule % could not run (%); the regular run tries again', r.code, sqlstate;
      end;
      update private.live_rules x
      set marked_at = null, ran_at = p_now,
          took_ms = ceil(extract(epoch from clock_timestamp() - v_one_start) * 1000)::int
      where x.code = r.code;
      v_ran := v_ran || r.code;
    end loop;
  end if;
  if v_alerts > 0 then
    insert into private.live_sent as x (page, marked_at)
    select p.page, p_now from private.live_pages() p where 'alerts' = any (p.tables)
    on conflict (page) do update set marked_at = coalesce(x.marked_at, excluded.marked_at);
  end if;

  -- 3. The pages.
  for r in
    select s.page from private.live_sent s join private.live_pages() p on p.page = s.page
    where s.marked_at is not null
      and (s.sent_at is null
           or s.sent_at <= p_now + interval '1 second'
                           - make_interval(secs => p.gap_s * case when s.day = v_day and s.sent_today >= 1500 then 2 else 1 end))
    order by s.page
  loop
    begin
      perform private.live_hint(r.page);
    exception when others then
      raise warning 'live_tick: no hint for % (%)', r.page, sqlstate;
    end;
    update private.live_sent s
    set marked_at = null, sent_at = p_now, day = v_day,
        sent_today = case when s.day = v_day then s.sent_today else 0 end + 1
    where s.page = r.page;
    v_pages := v_pages || r.page;
  end loop;

  -- 4. Urgent messages nobody has looked at yet: dispatch now, at most every 10 seconds. It claims each message once, so a
  -- run beside the one of the minute sends nothing twice.
  if exists (select 1 from public.notifications n
             where n.created_at > p_now - interval '2 minutes' and n.push_state is null and n.push_sent_at is null
               and (n.priority in ('high', 'critical') or n.kind = 'alert_raised'))
     and exists (select 1 from private.live_state s where s.dispatch_at is null or s.dispatch_at <= p_now - interval '9 seconds') then
    begin
      v_dispatch := private.call_edge_function('dispatch') is not null;
    exception when others then
      raise warning 'live_tick: dispatch was not called (%); it runs every minute', sqlstate;
    end;
    update private.live_state s set dispatch_at = p_now;
  end if;

  if v_tables is not null or v_ran <> '{}' or v_pages <> '{}' then
    update private.live_state s set ticked_at = p_now;
  end if;
  -- What comes later in this transaction (only a test has something) is noted again.
  perform pg_catalog.set_config('kiganto.live_marked', '', true);
  return jsonb_build_object('tables', coalesce(to_jsonb(v_tables), '[]'), 'rules', to_jsonb(v_ran), 'alerts', v_alerts,
                            'pages', to_jsonb(v_pages), 'dispatch', v_dispatch);
end $$;
comment on function private.live_tick(timestamptz) is
  'P5 live (Q-49): every 5 seconds: runs the alert rules whose tables changed, tells the pages that show those tables to read again, and calls dispatch for a new urgent message.';

revoke all on function alerts.rule_tables(), alerts.rule_tables_by_time(), private.live_pages(),
  private.live_file_loading(timestamptz), private.live_hint(text), private.live_tick(timestamptz)
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- F. Who may listen
-- =====================================================================================================
-- live:<page>, to receive only, for the roles that have the page. What a listener learns is that somebody changed something
-- on a page of that kind: not what, not who, not whether they could read it. No policy lets a browser send on it.
create function public.can_join_live_topic(p_topic text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(left(p_topic, 5) = 'live:'
                  and exists (select 1 from private.live_pages() p
                              where p.page = substr(p_topic, 6) and (select public.my_role()) = any (p.roles)), false);
$$;
comment on function public.can_join_live_topic(text) is
  'Realtime private channels: live:<page>, for the roles that have the page. Receive only.';
revoke all on function public.can_join_live_topic(text) from public, anon, service_role;
grant execute on function public.can_join_live_topic(text) to authenticated;

create policy live_topic_select on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast'
         and (select public.can_join_live_topic((select realtime.topic()))));

-- =====================================================================================================
-- G. The engine: an alert that is still true is stamped every 10 minutes, not every 5 seconds
-- =====================================================================================================
create function pg_temp.patch_live(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_from, ''))) / length(p_from) <> 1 then
    raise exception '20261229010000: % has no single place with: %', p_fn, left(p_from, 80);
  end if;
  execute replace(v_def, p_from, p_to);
end $$;
select pg_temp.patch_live('alerts.run(text, timestamptz, text)',
  'update public.alerts set last_seen_at = p_now where id = a.id;',
  'update public.alerts set last_seen_at = p_now where id = a.id and last_seen_at < p_now - interval ''10 minutes'';');

-- =====================================================================================================
-- H. The jobs
-- =====================================================================================================
-- pg_cron writes a row for each run and never removes one: 17,000 a day from now on.
create function private.remove_old_job_runs(p_now timestamptz default now()) returns integer
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_n int;
begin
  delete from cron.job_run_details d
  where d.end_time < p_now - case when d.status = 'succeeded' then interval '2 days' else interval '14 days' end;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function private.remove_old_job_runs(timestamptz) is
  'P5 live: removes the history of background jobs: 2 days of runs that went well, 14 days of others. Not a business record. Owner only (pg_cron).';

create function private.schedule_live_jobs(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(private.environment(), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'the live job is not scheduled: app.environment is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'the live job runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- Each command sets its limit first, as every job here (20261228081000).
  perform cron.schedule('kiganto-live', '5 seconds', $j$set client_min_messages = error; set statement_timeout = '15min'; select private.live_tick()$j$);
  -- 22:50 UTC = 04:20 IST.
  perform cron.schedule('kiganto-job-history', '50 22 * * *', $j$set client_min_messages = error; set statement_timeout = '15min'; select private.remove_old_job_runs()$j$);
end $$;
comment on function private.schedule_live_jobs(boolean) is
  'P5 live: schedules the live job, every 5 seconds, and the nightly clearing of the job history (idempotent; staging and production only). postgres only.';
revoke all on function private.remove_old_job_runs(timestamptz), private.schedule_live_jobs(boolean) from public, anon, authenticated, service_role;
select private.schedule_live_jobs(true);
