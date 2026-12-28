-- P5 live (Q-49): "Latest changes" on the overview of the Founder and the Business Head: who, what, where, when.
--
-- From the audit log, which those two read (docs/04 section 4, audit_log_select). The entries they may not read are left out
-- by the same function that guards them (can_read_audit_content), and what is asked for alone (a request to HR for the
-- Founder, a performance review, private details, costs, scores, remarks) is not in the list of tables at all, so the
-- list cannot hint at it either. No value of a record comes out but its new status; names come from private.home_record_card,
-- which asks can_see_record.
--
-- One line for one deed: what somebody did to one record without a pause of 10 minutes is one line, and many records in one statement
-- are one line with their number. A change nobody would call one (a counter, a time stamp) is none.

create function private.change_records() returns table (tbl text, record_type text, status_column text)
  language sql immutable set search_path = public, pg_temp as $$
  values
    ('client_issues', 'client_issue', 'status'), ('tasks', 'task', 'status'), ('blockers', 'blocker', 'status'),
    ('handoffs', 'handoff', 'status'), ('decisions', 'decision', 'status'), ('daily_updates', 'daily_update', null),
    ('department_summaries', 'department_summary', null), ('brands', 'brand', 'health'),
    ('opportunities', 'opportunity', 'stage'), ('calls', 'call', 'status'), ('proposals', 'proposal', 'status'),
    ('sows', 'sow', 'status'), ('contracts', 'contract', 'status'), ('invoices', 'invoice', 'status'),
    ('projects', 'project', 'status'), ('milestones', 'milestone', 'status'), ('incidents', 'incident', null),
    ('content_items', 'content_item', 'status'), ('studio_items', 'studio_item', 'stage'),
    ('ad_accounts', 'ad_account', 'connection_status'), ('client_reports', 'client_report', 'status');
$$;
comment on function private.change_records() is
  'P5 live: the tables "Latest changes" speaks of, what the record is called elsewhere (kpi.record_card), and the column that says how far it is.';

create function public.latest_changes(p_limit int default 12)
  returns table (id bigint, at timestamptz, actor text, what text, how text, now_is text, records int, label text, place text, path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_top() then
    return;
  end if;
  return query
  with recent as materialized (
    select l.id, l.at, l.actor_id, l.action, l.table_name, l.record_id, l.before, l.after
    from public.audit_log l
    where l.at > now() - interval '7 days' and l.action in ('insert', 'update')
      and l.table_name in (select c.tbl from private.change_records() c)
    order by l.at desc, l.id desc limit 400
  ), said as (
    select e.*, c.record_type,
           case when e.table_name in ('daily_updates', 'department_summaries') then
                  case when e.after ->> 'submitted_at' is not null and e.before ->> 'submitted_at' is null then 'sent'
                       when e.after ->> 'submitted_at' is not null then 'changed' end
                when e.action = 'insert' then 'added'
                when c.status_column is not null and e.after -> c.status_column is distinct from e.before -> c.status_column then 'moved'
                else 'changed' end as how,
           case when c.status_column is not null
                     and (e.action = 'insert' or e.after -> c.status_column is distinct from e.before -> c.status_column)
                then e.after ->> c.status_column end as now_is,
           (e.after ->> 'brand_id')::uuid as brand_id
    from recent e join private.change_records() c on c.tbl = e.table_name
    where e.action = 'insert'
       or exists (select 1 from jsonb_each(e.after) n
                  where n.value is distinct from e.before -> n.key
                    and n.key not in ('updated_at', 'updated_by', 'health_since', 'stage_entered_at', 'content_version',
                                      'last_synced_at', 'last_error', 'delivered_qty', 'sort'))
  ), runs as (
    -- One record, one person, no more than 10 minutes between two steps: one deed.
    select s.*, count(*) filter (where s.apart) over (partition by s.actor_id, s.table_name, s.record_id order by s.at, s.id) as run
    from (select x.*, coalesce(x.at - lag(x.at) over (partition by x.actor_id, x.table_name, x.record_id order by x.at, x.id) > interval '10 minutes', false) as apart
          from said x where x.how is not null) s
  ), deeds as (
    -- The newest step speaks, but what was added, sent or moved stays the news of it.
    select distinct on (r.actor_id, r.table_name, r.record_id, r.run) r.*
    from runs r
    order by r.actor_id, r.table_name, r.record_id, r.run, r.how in ('added', 'sent') desc, r.how = 'moved' desc, r.at desc, r.id desc
  ), lines as (
    -- Many in one statement: one line.
    select max(d.id) as id, d.at, d.actor_id, d.table_name, d.how, case when min(d.now_is) = max(d.now_is) then min(d.now_is) end as now_is,
           count(*)::int as records, (array_agg(d.record_id order by d.id desc))[1] as record_id, d.record_type,
           case when count(distinct d.brand_id) = 1 and count(*) = count(d.brand_id) then (array_agg(d.brand_id))[1] end as brand_id
    from deeds d
    group by d.at, d.actor_id, d.table_name, d.how, d.record_type
    order by d.at desc, max(d.id) desc
    limit least(greatest(coalesce(p_limit, 12), 1), 50)
  )
  select n.id, n.at, coalesce(p.display_name, p.full_name), n.table_name, n.how, n.now_is, n.records,
         case when n.records = 1 then k.label end, b.name, case when n.records = 1 then k.path end
  from lines n
  left join public.people p on p.id = n.actor_id
  left join public.brands b on b.id = n.brand_id and n.table_name <> 'brands'
  left join lateral private.home_record_card(n.record_type, n.record_id) k on n.records = 1
  where public.can_read_audit_content(n.id)
  order by n.at desc, n.id desc;
end $$;
comment on function public.latest_changes(int) is
  'P5 live (docs/04 section 2): the newest changes across the company for the Founder and the Business Head: who, what, how, the record''s name, its brand and a link. Nobody else gets a line.';
revoke all on function private.change_records(), public.latest_changes(int) from public, anon, authenticated, service_role;
grant execute on function public.latest_changes(int) to authenticated;
