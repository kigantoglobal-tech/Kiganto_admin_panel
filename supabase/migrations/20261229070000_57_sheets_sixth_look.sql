-- P5 sheets, sixth look (orchestration/reports/P5-SHEETS-review-6.md). No file before this one is changed; what changes in their
-- functions is done here, after a look that the ones there are the ones this was written for. The function sync-sheets that is
-- installed now goes on working with it, and the new one with the database before it.
--
--   X-1  a tab from which nothing is taken, look after look, says so on the page after 5 minutes
--   X-4  what a run was writing counts for a day
--   X-7  taking a file off empties what was on its way

do $$
declare
  f record;
begin
  for f in select * from (values
    ('public.sheet_tab_begin(uuid, text[], int)', '4f94f5d43cfd7cfb0dfb90529e5844c0'),
    ('public.sheet_rows_here(uuid, jsonb, text[], jsonb)', 'afc5d1c67666e22093bd18b535ba24ec'),
    ('public.sheet_disconnect(uuid)', '5d47ac5debf9c3adb17798dd6a1b58c1')) v(name, hash) loop
    if to_regprocedure(f.name) is null or (select md5(replace(p.prosrc, chr(13), '')) from pg_catalog.pg_proc p where p.oid = to_regprocedure(f.name)) is distinct from f.hash then
      raise exception '20261229070000: % is not the function of 20261229060000_56_sheets_fifth_look or a file before it', f.name;
    end if;
  end loop;
end $$;

-- since: from when on no look has got as far as the rows of the tab; looked_at: the last look.
alter table private.sheet_writings add column since timestamptz, add column looked_at timestamptz;


-- Before the rows of a tab: is its first row still one we can read? Returns the rows known and the hash they had, for the
-- run to send only what is new; rows to try again come without a hash. {ok: false} stops the tab.
create or replace function public.sheet_tab_begin(p_tab uuid, p_header text[], p_rows int default 0) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  b public.sheet_tabs;
  n jsonb;
  v_problem text;
begin
  select * into b from public.sheet_tabs x where x.id = p_tab and x.status in ('checking', 'first', 'live');
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  n := private.sheet_header_notes(b.kind, p_header);
  v_problem := n ->> 'problem';
  -- A column that was read before and is gone is not a column of empty cells.
  if v_problem is null and b.status <> 'checking' then
    select 'The heading "' || string_agg(h.h, '", "') || '" is gone from the first row, or was renamed. Put it back as it was.' into v_problem
    from jsonb_array_elements_text(b.notes -> 'used') h(h) where not coalesce(n -> 'used', '[]') ? h.h having count(*) > 0;
  end if;
  v_problem := coalesce(v_problem, private.sheet_apart_wrong(p_tab, p_header));
  if v_problem is null and p_rows > 5000 then
    v_problem := 'The tab has more than 5,000 rows. Move what is finished to another file and take it out here; its records stay in the panel.';
  end if;
  if v_problem is not null then
    update public.sheet_tabs x set status = 'stopped', stopped_for = v_problem, header = p_header, updated_at = now() where x.id = p_tab;
    return jsonb_build_object('ok', false);
  end if;
  update public.sheet_tabs x set header = p_header, notes = n where x.id = p_tab and (x.header, x.notes) is distinct from (p_header, n);
  -- Look after look, and none of them gets as far as the rows (sheet_rows_here): after 5 minutes the page says so. It goes away
  -- by itself. (A pause of 10 minutes between two looks begins anew: then nobody looked.)
  if b.status in ('first', 'live') then
    insert into private.sheet_writings as w (tab_id, since, looked_at) values (p_tab, clock_timestamp(), clock_timestamp())
    on conflict (tab_id) do update set since = case when w.looked_at > clock_timestamp() - interval '10 minutes' then coalesce(w.since, clock_timestamp()) else clock_timestamp() end, looked_at = clock_timestamp();
    update public.sheet_tabs x
    set stopped_for = 'Nothing new was taken from this tab since ' || private.sheet_time(w.since) || '. The panel is still trying. Check that panel_state and panel_id, the last two headings, are in the first row, that no cells are locked, and that nobody sorts or pastes in this tab for two minutes. If this message stays, tell the Portal Admin.',
        updated_at = now()
    from private.sheet_writings w
    where x.id = p_tab and w.tab_id = p_tab and w.since < clock_timestamp() - interval '5 minutes' and x.stopped_for is null;
  end if;
  -- A row that waits for an answer comes again when somebody answered, or when one of those it was asked about is back.
  return (select jsonb_build_object('ok', true, 'rows', coalesce(jsonb_object_agg(r.row_key, case
              when r.status in ('saved', 'incomplete') then r.seen_hash
              when r.choices is not null and r.answer is null and not exists (
                select 1 from jsonb_array_elements(r.choices) e join public.sheet_rows o on o.record_id = (e ->> 'record')::uuid and o.id <> r.id and o.gone_at is null and not o.held
                join public.sheet_tabs c on c.id = o.tab_id and not private.sheet_tab_over(c.status, c.stopped_for) where (e ->> 'gone')::boolean)
                and not exists (
                select 1 from jsonb_array_elements(r.choices) e where (e ->> 'said')::boolean and not (e ->> 'gone')::boolean and not coalesce((e ->> 'cancelled')::boolean, false) and not exists (select 1 from public.sheet_rows o where o.record_id = (e ->> 'record')::uuid and o.id <> r.id and o.gone_at is null)) then r.seen_hash
              else '' end), '{}'), 'states', coalesce(jsonb_object_agg(r.row_key, r.status), '{}'),
            -- linked: open rows that have a record. writing: what a run that broke off was writing.
            'linked', coalesce(jsonb_agg(r.row_key) filter (where r.record_id is not null and r.status <> 'saved'), '[]'),
            -- (After a day nobody can tell any more what somebody typed since: then only every state is said again.)
            'writing', (select case when w.written_at < now() - interval '1 day' and w.cells is not null then '{}'::jsonb else w.cells end from private.sheet_writings w where w.tab_id = p_tab))
          from public.sheet_rows r where r.tab_id = p_tab);
end $$;

-- Before rows are handed over, once for a whole reading: where each row stands, those that are no longer in the sheet, and
-- those whose cells are another row's. The hidden id stays where it is when cells alone are sorted, pasted or moved up, and
-- nobody could say then which record a row means. Such a row is held: nothing is written from it or into it, until its own
-- cells are back or its id is taken away. The other rows of the tab go on.
--   p_rows     {id: row number}, every row; p_changed [{id, n, v: [cell, ...]}], those that say something else than before
create or replace function public.sheet_rows_here(p_tab uuid, p_rows jsonb, p_header text[] default null, p_changed jsonb default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp
  set enable_nestloop = off  -- it compares whole tabs, and the planner expects a handful of rows (5,000 rows sorted: 13 seconds with them, 0.6 without)
  as $$
declare
  v_kind text := (select b.kind from public.sheet_tabs b where b.id = p_tab);
begin
  -- This look has got as far as the rows.
  update private.sheet_writings w set since = null where w.tab_id = p_tab and w.since is not null;
  update public.sheet_tabs b set stopped_for = null, updated_at = now() where b.id = p_tab and b.status in ('first', 'live') and b.stopped_for is not null;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sheet_rows_take'), pg_catalog.hashtext(p_tab::text));
  -- A copy of a tab that was taken off: its rows go on here with their records, and those that had left it as well.
  update public.sheet_rows r set tab_id = p_tab, seen_hash = null
  where r.record_id is not null
    and r.tab_id in (select b.id from public.sheet_tabs b where b.id <> p_tab and b.kind = v_kind and private.sheet_tab_over(b.status, b.stopped_for)
                       and b.person_id = (select n.person_id from public.sheet_tabs n where n.id = p_tab)  -- never those of somebody else
                       and exists (select 1 from public.sheet_rows k where k.tab_id = b.id and k.record_id is not null and p_rows ? k.row_key))
    and not exists (select 1 from public.sheet_rows o where o.tab_id = p_tab and o.row_key = r.row_key);
  update public.sheet_rows r set row_no = (p_rows ->> r.row_key)::int
  where r.tab_id = p_tab and p_rows ? r.row_key and r.row_no is distinct from (p_rows ->> r.row_key)::int;
  -- (One that was held stays marked: when its cells come back without an id, the panel asks sooner. private.sheet_before)
  -- (And what the panel still owes it stays noted: it is written when the row is back.)
  update public.sheet_rows r set status = 'gone', gone_at = now(), message = null, updated_at = now()
  where r.tab_id = p_tab and r.status <> 'gone' and not p_rows ? r.row_key;
  if p_header is null or coalesce(jsonb_array_length(p_changed), 0) = 0 then
    return;
  end if;
  with c as materialized (select k.ord, k.header, k.typ, k.col from private.sheet_columns(v_kind, p_header) k where k.part in ('plain', 'later', 'check') and k.problem is null),
  said as materialized (
    select e ->> 'id' as k, coalesce((select jsonb_object_agg(c.header, x.v) from c cross join lateral (select private.sheet_cell(e -> 'v' -> (c.ord - 1), c.typ, c.col) as v) x
                                      where x.v is not null and private.sheet_forbidden(c.col, x.v) is null), '{}') as text
    from jsonb_array_elements(p_changed) e),
  t as materialized (
    select r.row_key as k, r.row_no as no, r.record_id as rec, r.gone_at, r.held, r.held_text, r.seen, s.text, (s.text is not null and s.text is distinct from r.seen) as moved
    from public.sheet_rows r left join said s on s.k = r.row_key where r.tab_id = p_tab and r.seen is not null),
  -- What stands, or stood, in a line: what the panel has seen of it as its own; and in a held one what was typed into it since,
  -- which belongs to no record. left_: it is not there any more.
  src as materialized (
    select t.k, t.no, t.rec, t.gone_at, false as typed, t.seen as text, (t.moved or coalesce(t.gone_at > now() - interval '1 day', false)) as left_ from t
    union all
    select t.k, t.no, t.rec, t.gone_at, true, t.held_text, (coalesce(t.gone_at > now() - interval '1 day', false) or t.text is not null and t.text is distinct from t.held_text) from t where t.held_text is distinct from t.seen and t.held_text is not null),
  x as materialized (select * from t where t.rec is not null and t.gone_at is null and t.moved and t.text <> '{}'),
  -- 1. The very cells of another row; 2. its own cells stand in another row that has a record.
  exact as (
    select x.k, min(coalesce(case when o.gone_at is null then o.no end, 0)) as no, true as sure from x join src o on o.text = x.text and o.k <> x.k and o.rec is distinct from x.rec group by x.k
    union all
    select x.k, min(o.no), true from x join x o on o.text = x.seen and o.k <> x.k group by x.k
    union all
    -- Or what stands in a line that is new in this very reading, or is held itself: copied from there, and pasted over this one.
    select x.k, min((p_rows ->> s.k)::int), true from x join said s on s.text = x.text and s.k <> x.k where not exists (select 1 from t where t.k = s.k and not t.held) group by x.k),
  -- 3. Moved and changed since: what it says tells more of a row that lost its cells than of its own. A cell tells more the
  --    fewer rows say the same in it. As much is enough while cells of this very reading stand in the wrong row.
  cell as materialized (select c.k, c.typed, c.left_, c.gone_at, e.key as h, e.value as v from src c cross join lateral jsonb_each_text(c.text) e),
  -- (Counted over the rows that are in the sheet: an old copy that left it long ago makes an amount no less telling.)
  often as materialized (select cell.h, cell.v, greatest(1, count(distinct cell.k) filter (where cell.gone_at is null)) as n from cell group by 1, 2),
  left_ as materialized (select cell.k, cell.typed, cell.h, cell.v, often.n from cell join often on often.h = cell.h and often.v = cell.v where often.n <= 50 and cell.left_),
  now_ as materialized (select x.k, e.key as h, e.value as v from x cross join lateral jsonb_each_text(x.text) e where x.k not in (select exact.k from exact)),
  own as (select n.k, sum(1.0 / o.n) as w from now_ n join x on x.k = n.k and x.seen ->> n.h = n.v join often o on o.h = n.h and o.v = n.v group by 1),
  other as (select n.k, l.k as o, l.typed, sum(1.0 / l.n) as w from now_ n join left_ l on l.h = n.h and l.v = n.v and l.k <> n.k group by 1, 2, 3),
  near as (
    select distinct on (o.k) o.k, coalesce(case when t.gone_at is null then t.no end, 0) as no, false as sure
    from other o join src t on t.k = o.o and t.typed = o.typed left join own on own.k = o.k
    where (o.w > coalesce(own.w, 0) * 1.01 or exists (select 1 from exact) and o.w >= coalesce(own.w, 0) * 0.99) 
      -- Half of all its cells, also of those that many rows share.
      and (select count(*) filter (where t.text ->> e.key = e.value) * 2 >= count(*) from x cross join lateral jsonb_each_text(x.text) e where x.k = o.k)
    order by o.k, o.w desc),
  -- 4. One in which nearly everything that tells something has changed at once. While rows contradict each other it may be any
  --    of them, moved and changed, and its own record would stay and count as well: held. With money it is asked about in any
  --    case: the line is a new one then, and private.sheet_before finds the payment that stood in it.
  lost as (
    select x.k, -1 as no, false as sure from x left join own on own.k = x.k
    where x.k not in (select exact.k from exact) and x.k not in (select near.k from near)
      and coalesce(own.w, 0) < 0.34 * (select sum(1.0 / coalesce(o.n, 1)) from now_ n left join often o on o.h = n.h and o.v = n.v where n.k = x.k)),
  mess as (select exists (select 1 from exact) or exists (select 1 from near) or exists (select 1 from public.sheet_rows h where h.tab_id = p_tab and h.held and h.gone_at is null) as is),
  apart as (update public.sheet_rows r set status = 'gone', gone_at = now(), message = null, row_key = gen_random_uuid()::text, updated_at = now()
            from lost, mess where not mess.is and private.sheet_money_group(v_kind) is not null and r.tab_id = p_tab and r.row_key = lost.k and not r.held),
  held as (select distinct on (z.k) z.* from (select * from exact union all select * from near union all select lost.* from lost, mess where mess.is) z order by z.k, z.sure desc, z.no)
  update public.sheet_rows r set held = true, status = 'refused', since = coalesce(r.since, now()), updated_at = now(),
    message = 'the cells of this row ' || case when held.sure then 'are' else 'look like' end || ' those of ' || case held.no when 0 then 'a row that is gone' when -1 then 'another row' else 'row ' || held.no end
      || ', but its hidden number did not move with them. Nothing was changed, and what is typed here is not taken. Undo the move. '
      || 'Or show the last column (panel_id) and empty its cell in every row that says this: the panel finds the right records, and asks where it is not sure'
  from held where r.tab_id = p_tab and r.row_key = held.k;
end $$;

create or replace function public.sheet_disconnect(p_file uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not private.connects_sheets() then
    raise exception using errcode = '42501', message = 'Google Sheets are connected by the Founder, the Business Head and the Portal Admin';
  end if;
  update public.sheet_files f set status = 'off', prepare = null, channel_id = null, channel_until = null, busy_until = null, error = null, fails = 0, updated_at = now(), updated_by = public.current_person_id()
  where f.id = p_file;
  update public.sheet_tabs x set status = 'off', stopped_for = null, updated_at = now(), updated_by = public.current_person_id() where x.file_id = p_file and x.status <> 'off';
  -- What was on its way holds ids and amounts of the sheet. (A tab that is only stopped keeps it: when it is started again, a
  -- value of the panel that landed in the wrong line would else be taken for something a person typed.)
  update private.sheet_writings w set cells = null, since = null from public.sheet_tabs x where x.id = w.tab_id and x.file_id = p_file;
end $$;
