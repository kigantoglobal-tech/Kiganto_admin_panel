-- P5 answers, fix round (L-4 of orchestration/reports/P5-round2-access-review.md): the morning digest names only what its
-- reader can open when it is made.
--
--   remarks_waiting, remarks_to_check, replies   asked before already (threads.person_sees)
--   tasks_overdue, reviews_waiting               only tasks assigned to the reader or that wait for their review, which they
--                                                always read (can_see_task_row): nothing to ask
--   alerts                                       the alert is theirs until the rule runs again, its record may not be any more:
--                                                then the line is the name of the rule and opens the alert, and names nothing
--   held_back                                    a message about a record that they cannot open any more is left out; one about
--                                                an alert stands with the name of the rule, as above
-- Who works here and what the departments are, everyone may read: a line about a person or a department stays as it is.

-- The records of a list that this person can open, all asked at once: threads.person_sees puts the claims on and off for each.
create function delivery.open_records(p_person uuid, p_types text[], p_ids uuid[])
  returns table (record_type text, record_id uuid)
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_auth uuid;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  return query
    select distinct u.t, u.i from unnest(p_types, p_ids) u(t, i) where u.t in ('person', 'department');
  select p.auth_user_id into v_auth from public.people p where p.id = p_person;
  if v_auth is null or not exists (select 1 from unnest(p_types) t where t not in ('person', 'department')) then
    return;
  end if;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_auth, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_auth::text, true);
    -- Materialized: else the rule is asked for every row of the list and not once for each record.
    return query
      with x as materialized (select distinct u.t, u.i from unnest(p_types, p_ids) u(t, i) where u.t not in ('person', 'department'))
      select x.t, x.i from x where public.current_person_id() = p_person and
        -- can_see_record answers who reads the content of a record: its remarks and files, a candidate's email. These four are
        -- opened by more people than that, by their own rules.
        case x.t
          when 'thread' then public.can_see_thread(x.i)
          when 'candidate' then exists (select 1 from public.candidates c where c.id = x.i and public.can_see_candidates_of(c.requisition_id))
          when 'joiner_setup' then exists (select 1 from public.joiner_setups j where j.id = x.i and public.can_see_joiner_setup_row(j.status, j.manager_id))
                                   or public.joiner_sheet_review(x.i) is not null  -- who covers for the approver
          when 'setup_request' then public.can_see_record(x.t, x.i) or public.setup_request_card(x.i) is not null
          else public.can_see_record(x.t, x.i) end;
  exception when others then
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    raise;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
end $$;
comment on function delivery.open_records(uuid, text[], uuid[]) is
  'Which of these records that person can open now (public.can_see_record as them; remarks, candidates, joiner sheets and setup requests by their own rules); a person or a department always. For the digest. Owner only.';
revoke all on function delivery.open_records(uuid, text[], uuid[]) from public, anon, authenticated, service_role;

-- As 20261227040000 left it, with the question about the record.
create or replace function delivery.held_back(p_person uuid, p_now timestamptz)
  returns table (id uuid, created_at timestamptz, label text, link text, rn bigint, total bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  with held as materialized (
    select m.id, m.created_at, m.title, m.link_path, m.link_query, m.thread_id, m.alert_id, m.record_type, m.record_id
    from public.notifications m
    where m.recipient_id = p_person and m.kind <> 'digest' and m.created_at <= p_now
      and m.read_at is null and m.done_at is null
      and m.id in (
        select x.id from public.notifications x
        where x.recipient_id = p_person and x.read_at is null and x.done_at is null
          and (x.push_detail in ('rate_limited', 'actor_limited') or x.email_detail in ('rate_limited', 'actor_limited')
               or x.whatsapp_detail in ('rate_limited', 'actor_limited'))
        union
        select h from delivery.held_escalations(p_person, p_now) h
        union
        select f from delivery.failed_messages(p_person, p_now) f)
      and not exists (select 1 from public.notifications d
                      where d.id = m.held_back_digest_id and d.email_sent_at <= p_now)
  ), opens as materialized (
    select o.record_type, o.record_id
    -- The newest 200 records: each question takes a millisecond or two. What is about an older one waits, as if it were closed.
    from (select array_agg(n.record_type) as types, array_agg(n.record_id) as ids
          from (select h.record_type, h.record_id from held h where h.thread_id is null and h.record_type is not null
                group by 1, 2 order by max(h.created_at) desc limit 200) n) a
    cross join lateral delivery.open_records(p_person, a.types, a.ids) o
    where a.types is not null
  ), shown as (
    select h.*, h.thread_id is null and h.record_type is not null
                and not exists (select 1 from opens o where o.record_type = h.record_type and o.record_id = h.record_id) as closed
    from held h
  )
  select m.id, m.created_at,
         case when m.closed then (select coalesce(r.name, a.rule_code) from public.alerts a left join public.alert_rules r on r.code = a.rule_code where a.id = m.alert_id)
              else m.title end,
         case when m.closed then '/inbox?alert=' || m.alert_id else m.link_path || coalesce('?' || nullif(m.link_query, ''), '') end,
         row_number() over (order by m.created_at desc, m.id), count(*) over ()
  from shown m
  where case when m.thread_id is not null then exists (
               select 1 from public.threads t
               where t.id = m.thread_id and threads.person_sees(p_person, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor)))
             else not m.closed or m.alert_id is not null end
$$;

do $$
declare
  v_def text := replace(pg_get_functiondef('delivery.digest_items(uuid,timestamptz)'::regprocedure), chr(13), '');
  v_from int := strpos(v_def, '  -- alerts I own');
  v_to int := strpos(v_def, '  -- work waiting for my review');
begin
  if v_from = 0 or v_to < v_from or strpos(substr(v_def, v_from, v_to - v_from), 'jsonb_build_object(''key'', ''alerts''') = 0 then
    raise exception 'digest: the alerts were not found in delivery.digest_items';
  end if;
  execute left(v_def, v_from - 1) || $n$  -- alerts I own; one about a record I cannot open any more is named by its rule only
  with mine as materialized (
    select a.id, a.first_seen_at, a.record_type, a.record_id, coalesce(r.name, a.rule_code) as rule, a.title,
           a.link_path || coalesce('?' || nullif(a.link_query, ''), '?alert=' || a.id) as link,
           row_number() over (order by a.first_seen_at, a.id) as rn
    from public.alerts a
    left join public.alert_rules r on r.code = a.rule_code
    where a.owner_id = p_person and a.state in ('open', 'acknowledged')
  ), opens as materialized (
    select o.record_type, o.record_id
    from (select array_agg(m.record_type) as types, array_agg(m.record_id) as ids from mine m where m.rn <= 10 and m.record_id is not null) l
    cross join lateral delivery.open_records(p_person, l.types, l.ids) o
    where l.types is not null
  )
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('label', case when x.open then x.rule || ' · ' || x.title else x.rule end,
                                               'link', case when x.open then x.link else '/inbox?alert=' || x.id end, 'overdue', false)
                            order by x.first_seen_at, x.id) filter (where x.rn <= 10), '[]')
    into v_count, v_items
  from (select m.*, m.record_id is null
               or exists (select 1 from opens o where o.record_type = m.record_type and o.record_id = m.record_id) as open
        from mine m) x;
  if v_count > 0 then
    v_sections := v_sections || jsonb_build_object('key', 'alerts', 'count', v_count, 'items', v_items);
  end if;

$n$ || substr(v_def, v_to);
end $$;
