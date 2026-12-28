-- P5 live (Q-49): an alert when somebody writes down a client's problem, not only when it is answered too late.
--
-- client_issue_sla speaks when the time to answer is over: two working hours later at best. This rule speaks at once, to the
-- one who answers, the Founder and the Business Head. When the time to answer is over, client_issue_sla takes its place, so
-- an issue has one open alert, but for the first hour of one that was written down late.
-- Loaded lists: an issue whose time to answer is over and that the client raised more than 3 days ago is history; it gets
-- the alert of a late answer only.

create or replace function alerts.registry_client_issues()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    -- No ladder: the two at the top are told at once, and a late answer has its own alert with its own ladder.
    ('client_issue_raised', '15m', '{business_head,founder}'::text[], '[]'::jsonb,
     'Cleared: the client was answered, the issue was cancelled, or the answer is late now, which has its own alert.'),
    -- Spec: no times given. The promise to the client is already broken, so sooner than the other rules:
    -- the Account Manager after half a working day, the delivery head after one.
    ('client_issue_sla', '15m', '{}'::text[],
     '[{"level": 1, "to": ["account_manager"], "after_working_days": 0.5},
       {"level": 2, "to": ["delivery_head"], "after_working_days": 1}]'::jsonb,
     'Cleared: the client was answered, or the issue was cancelled or given more time.');
$$;

-- As serious as the issue, at least as the rule. The text names neither the client nor what they said: it goes into emails
-- and pushes. The link opens the issue.
create function alerts.rule_client_issue_raised(p_now timestamptz default now()) returns setof alerts.hit
  language sql volatile security definer set search_path = public, pg_temp as $$
  select k.key, 'client_issue'::text, i.id, o.owner,
         alerts.max_severity(alerts.rule_severity('client_issue_raised'), coalesce(i.severity, 'medium')),
         case when i.reopened_at is null then 'New client issue' else 'Client issue opened again' end::text,
         upper(left(coalesce(i.severity, 'medium')::text, 1)) || substr(coalesce(i.severity, 'medium')::text, 2)
           || case when i.reopened_at is null then '. Raised ' else '. Reopened ' end
           || alerts.at_text(coalesce(i.reopened_at, i.raised_on)) || ', answer due ' || alerts.at_text(i.due_at)
           || '. Waiting on ' || alerts.name_of(o.owner) || '.',
         '/brands/' || i.brand_id, ('issue=' || i.id)::text, i.brand_id, i.department_id
  from public.client_issues i
  join public.brands b on b.id = i.brand_id
  cross join lateral (select 'client_issue_raised:' || i.id as key) k
  cross join lateral (
    select case when auth_hooks.person_has_access(i.owner_id)
                     and threads.person_sees(i.owner_id, 'brand', i.brand_id, null) then i.owner_id
                else alerts.brand_lead(b.id) end as owner) o
  where i.status = 'open' and i.responded_at is null
    and (i.due_at > p_now
         -- Written down late: an hour of its own, so that whoever was told finds it open.
         or (greatest(i.created_at, i.reopened_at) > p_now - interval '1 hour'
             and coalesce(i.reopened_at, i.raised_on) > p_now - interval '3 days')
         or (alerts.is_open(k.key) and not alerts.is_open('client_issue_sla:' || i.id)));
$$;
comment on function alerts.rule_client_issue_raised(timestamptz) is
  'P5 live (docs/02 F14, docs/03a): client_issue_raised: an open issue nobody answered yet, from the moment it is written down until its answer is late.';

-- Who knows already: whoever wrote it down (or opened it again), and the owner who got issue_assigned for it.
create function alerts.knows_already(p_alert public.alerts) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_alert.rule_code = 'client_issue_raised' then array(
    select case when i.reopened_at is null then i.created_by else i.updated_by end
    from public.client_issues i where i.id = p_alert.record_id
    union
    select n.recipient_id from public.notifications n
    where n.recipient_id = p_alert.owner_id and n.kind = 'issue_assigned' and n.link_query = 'issue=' || p_alert.record_id
      and n.created_at > p_alert.first_seen_at - interval '1 day') else '{}'::uuid[] end;
$$;
comment on function alerts.knows_already(public.alerts) is
  'P5 live: people the first message of this alert would tell what they did or were told just now; they see the alert, without a message. Only for client_issue_raised.';

create function alerts.without_those_who_know(p_alert public.alerts, p_people uuid[]) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select array(select x from unnest(p_people) x where x is not null and x <> all (array_remove(alerts.knows_already(p_alert), null)));
$$;
comment on function alerts.without_those_who_know(public.alerts, uuid[]) is
  'P5 live: the people of the first message of an alert, without those of alerts.knows_already.';

-- A clearing that only makes way for the alert of the late answer is no news.
create function alerts.makes_way(p_alert public.alerts) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_alert.rule_code = 'client_issue_raised'
         and exists (select 1 from public.client_issues i
                     where i.id = p_alert.record_id and i.status = 'open' and i.responded_at is null);
$$;
comment on function alerts.makes_way(public.alerts) is
  'P5 live: this alert of a new client issue closes because the answer is late now; nobody is told that it cleared.';

revoke all on function alerts.registry_client_issues(), alerts.rule_client_issue_raised(timestamptz),
  alerts.knows_already(public.alerts), alerts.without_those_who_know(public.alerts, uuid[]), alerts.makes_way(public.alerts)
  from public, anon, authenticated, service_role;

create function pg_temp.patch_live_issue(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_from, ''))) / length(p_from) <> 1 then
    raise exception '20261229011000: % has no single place with: %', p_fn, left(p_from, 80);
  end if;
  execute replace(v_def, p_from, p_to);
end $$;
select pg_temp.patch_live_issue('alerts.run(text, timestamptz, text)',
  $f$'owner', array[a.owner_id] || alerts.targets_on_brand(r.first_also, a.owner_id, a.department_id, a.brand_id)
                             || access.alert_also_for(a.record_type, a.record_id), a.title);$f$,
  $t$'owner', alerts.without_those_who_know(a, array[a.owner_id]
                             || alerts.targets_on_brand(r.first_also, a.owner_id, a.department_id, a.brand_id)
                             || access.alert_also_for(a.record_type, a.record_id)), a.title);$t$);
select pg_temp.patch_live_issue('alerts.tell_cleared(public.alerts, text)',
  $f$when p_alert.severity in ('high', 'critical') then$f$,
  $t$when p_alert.severity in ('high', 'critical') and not alerts.makes_way(p_alert) then$t$);
select pg_temp.patch_live_issue('alerts.param_spec()',
  $f$    ('client_issue_sla', '{}'::jsonb),$f$,
  $t$    ('client_issue_raised', '{}'::jsonb),
    ('client_issue_sla', '{}'::jsonb),$t$);
