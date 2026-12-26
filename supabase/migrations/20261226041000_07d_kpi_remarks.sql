-- P4-T04 (2 of 2): remarks on a KPI (docs/03 §2 "Remarks on a KPI", docs/04 §3 note 9).
--
--   A. HR reads no KPI made of money, and now no remark on one either (P4-T01 re-check, S-1). Until here a remark
--      knew whose scorecard it was on, not which KPI. The KPI is in threads.anchor ('kpi:FND-04'), so every place that
--      asks who may see a KPI remark now hands the anchor over where a page remark hands its page:
--      threads.spot(type, page_key, anchor). can_see_thread_record then asks can_see_kpi. Asked without a KPI (the
--      scorecard as a whole, can_see_record('kpi', id)) the answer stays the scorecard's.
--   B. The link of a KPI remark names the scorecard: /kpis/<code>/person/<id>, department or unit. ?thread= is added
--      behind it as before, and the older /kpis/<code>?thread= still opens.
--
-- The functions belong to earlier tasks. Only the lines that change are replaced, in their present text; a line that
-- is not found, or not found as often as expected, stops the migration.

create function threads.spot(p_record_type text, p_page_key text, p_anchor text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_record_type = 'kpi' then p_anchor else p_page_key end;
$$;
comment on function threads.spot(text, text, text) is
  'P4-T04: what tells two remarks on one record apart for the reading rule: the KPI (anchor kpi:<code>) on a scorecard, else the page. Give it as p_page_key to can_see_thread_record, person_sees and record_readers. Owner only.';
revoke all on function threads.spot(text, text, text) from public, anon, authenticated, service_role;

do $$
declare
  r record;
  v_text text;
  v_found int;
begin
  for r in
    select * from (values
      -- (function, times, old text, new text)
      ('public.can_see_thread_record(text, uuid, text)', 1,
       'public.can_see_kpi_scope(threads.kpi_scope_type(p_record_id), p_record_id)',
       'case when p_page_key like ''kpi:%''
                then public.can_see_kpi(substr(p_page_key, 5), threads.kpi_scope_type(p_record_id), p_record_id)
                else public.can_see_kpi_scope(threads.kpi_scope_type(p_record_id), p_record_id) end'),
      ('public.can_see_thread(uuid)', 1,
       't.record_type, t.record_id, t.page_key', 't.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor)'),
      ('public.thread_rights(uuid)', 1,
       'can_see_thread_record(t.record_type, t.record_id, t.page_key)',
       'can_see_thread_record(t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor))'),
      ('public.thread_people_check(uuid, uuid[])', 1,
       'select th.record_type, th.record_id, th.page_key into t',
       'select th.record_type, th.record_id, threads.spot(th.record_type, th.page_key, th.anchor) as page_key into t'),
      ('public.thread_defaults(text, uuid, text, text, public.thread_type)', 1,
       'can_see_thread_record(p_record_type, p_record_id, p_page_key)',
       'can_see_thread_record(p_record_type, p_record_id, threads.spot(p_record_type, p_page_key, p_anchor))'),
      ('threads.default_owner(text, uuid, text, text)', 1,
       'person_sees(v_owner, p_record_type, p_record_id, p_page_key)',
       'person_sees(v_owner, p_record_type, p_record_id, threads.spot(p_record_type, p_page_key, p_anchor))'),
      ('threads.fill_thread_insert()', 1,
       'can_see_thread_record(new.record_type, new.record_id, new.page_key)',
       'can_see_thread_record(new.record_type, new.record_id, threads.spot(new.record_type, new.page_key, new.anchor))'),
      ('threads.after_thread_insert()', 1,
       'person_sees(v_manager, new.record_type, new.record_id, new.page_key)',
       'person_sees(v_manager, new.record_type, new.record_id, threads.spot(new.record_type, new.page_key, new.anchor))'),
      -- guard_thread_write and the policies run as the caller, who has no way into schema threads: written out.
      ('private.guard_thread_write()', 1,
       'can_see_thread_record(new.record_type, new.record_id, new.page_key)',
       'can_see_thread_record(new.record_type, new.record_id, case when new.record_type = ''kpi'' then new.anchor else new.page_key end)'),
      ('private.guard_thread_write()', 1,
       'thread_mention_check(new.record_type, new.record_id, new.page_key,',
       'thread_mention_check(new.record_type, new.record_id, case when new.record_type = ''kpi'' then new.anchor else new.page_key end,'),
      ('threads.notify(text, text, uuid[], uuid, text, text, text, text, text, uuid, text, uuid, uuid, public.notif_priority, text)', 1,
       'select t.record_type, t.record_id, t.page_key into v_type, v_id, v_page',
       'select t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor) into v_type, v_id, v_page'),
      ('delivery.held_back(uuid, timestamptz)', 1,
       'person_sees(p_person, t.record_type, t.record_id, t.page_key)',
       'person_sees(p_person, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor))'),
      ('delivery.digest_items(uuid, timestamptz)', 2,
       'person_sees(p_person, t.record_type, t.record_id, t.page_key)',
       'person_sees(p_person, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor))'),
      ('private.promote_close(uuid, text, uuid)', 1,
       'record_readers(t.record_type, t.record_id, t.page_key)',
       'record_readers(t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor))'),
      -- A badge for one KPI, and the count of a whole scorecard without the KPIs the reader may not see.
      ('public.thread_badges_for(jsonb)', 1,
       'can_see_thread_record(kr.k_type, kr.k_id, kr.k_page)',
       'can_see_thread_record(kr.k_type, kr.k_id, threads.spot(kr.k_type, kr.k_page, kr.k_anchor))'),
      ('public.thread_badges_for(jsonb)', 1,
       'where kv.visible and th.status <> ''cancelled''',
       'where kv.visible and th.status <> ''cancelled''
      and (kv.k_type <> ''kpi'' or kv.k_anchor is not null or public.can_see_thread_record(''kpi'', th.record_id, th.anchor))'),
      -- B. Whose scorecard it is.
      ('threads.record_facts(text, uuid, text, text)', 1,
       'd.lead_person_id, ''/kpis/'' || coalesce(k.code, '''')', 'd.lead_person_id, ''/kpis/'' || coalesce(k.code || ''/department/'' || d.id, '''')'),
      ('threads.record_facts(text, uuid, text, text)', 1,
       'u.head_person_id, ''/kpis/'' || coalesce(k.code, '''')', 'u.head_person_id, ''/kpis/'' || coalesce(k.code || ''/unit/'' || u.id, '''')'),
      ('threads.record_facts(text, uuid, text, text)', 1,
       '''/kpis/'' || coalesce(k.code, '''')', '''/kpis/'' || coalesce(k.code || ''/person/'' || p.id, '''')')
    ) v(fn, times, old, new)
  loop
    v_text := pg_get_functiondef(r.fn::regprocedure);
    v_found := (length(v_text) - length(replace(v_text, r.old, ''))) / length(r.old);
    if v_found <> r.times then
      raise exception 'P4-T04: % has % of the line "%", % expected', r.fn, v_found, r.old, r.times;
    end if;
    execute replace(v_text, r.old, r.new);
  end loop;
end $$;

-- The same policies, with the KPI.
alter policy threads_select on public.threads
  using ((select public.can_see_thread_record(record_type, record_id, case when record_type = 'kpi' then anchor else page_key end)));
alter policy threads_insert on public.threads
  with check ((select public.can_see_thread_record(record_type, record_id, case when record_type = 'kpi' then anchor else page_key end))
              and (select public.can_start_remark(type)));
alter policy threads_update on public.threads
  using ((select public.can_see_thread_record(record_type, record_id, case when record_type = 'kpi' then anchor else page_key end)))
  with check ((select public.can_see_thread_record(record_type, record_id, case when record_type = 'kpi' then anchor else page_key end)));

comment on function public.can_see_thread_record(text, uuid, text) is
  'Remarks: may the signed-in person read the remarks on this record or page (the record''s content; never widened by participation)? On a scorecard p_page_key is the KPI (threads.spot), and HR reads none on a KPI made of money. For ''alert_row'' (not a remark type): may they see the alert row (alerts_select), for alert notifications.';
comment on function public.thread_mention_check(text, uuid, text, uuid[]) is
  'Composer: which of these people can see the record or page (only for a record the caller can see). For a KPI give kpi:<code> as p_page_key.';
