-- P5 sheets, fifth look (orchestration/reports/P5-SHEETS-review-5.md). No file before this one is changed; what changes in their
-- functions is done here, after a look that the ones there are the ones this was written for. The function sync-sheets that is
-- installed now goes on working with it; the new one needs it (docs/08, "Known limit").
--
--   W-1  a run says what it is about to write by the number of a line, so that a run that breaks off is put right by the next one
--   W-3  "this one": tab and hidden id together say whose line it was, so the correction in a copy or a moved line counts
--   W-4  a line with the hidden id of a tab that was taken off is asked about, whoever had that tab
--   W-5  an answer "this one" stays noted while the record is free again
--   W-6  what the person of the tab may not open is not named in their sheet
--   W-7, W-8  the words in the row say what is so

do $$
declare
  f record;
begin
  for f in select * from (values
    ('private.sheet_question(jsonb, boolean)', '1beb2fdc239ed8dc18d0e372a745691f'),
    ('public.sheet_rows_take(uuid, text[], jsonb, boolean, uuid)', '35a888d774c5a083a9afd64c37d88242'),
    ('public.sheet_outbox(uuid, text[], int, uuid)', '1011109b8967155da31220c4e268c8b7'),
    ('public.sheet_written(uuid, text[])', '5db31530609f2d684746ef61fdede21f'),
    ('public.sheet_tab_begin(uuid, text[], int)', '94a022d85a4715bfae5e86fe35297d61'),
    ('public.sheet_rows_here(uuid, jsonb, text[], jsonb)', '530a9370cfc247c8c4dbe8cd9b7c5dfb'),
    ('public.sheet_questions()', '79796118363344138d8b8ee8893e5bb3')) v(name, hash) loop
    if to_regprocedure(f.name) is null or (select md5(replace(p.prosrc, chr(13), '')) from pg_catalog.pg_proc p where p.oid = to_regprocedure(f.name)) is distinct from f.hash then
      raise exception '20261229060000: % is not the function of 20261229050000_55_sheets_fourth_look or a file before it', f.name;
    end if;
  end loop;
end $$;

-- A run is about to write cells by the number of their line, or has seen where they went (docs/08, "Known limit"). p_cells:
-- which row, which heading, what; null: all of them arrived, or were put right. When a run breaks off in between, the next one
-- finds them here (sheet_tab_begin) and looks first whether one of them stands in somebody else's line. False: not our turn.
create table private.sheet_writings (tab_id uuid primary key references public.sheet_tabs (id), cells jsonb, written_at timestamptz not null default now());
comment on table private.sheet_writings is 'P5 sheets: cells a run was writing into a connected tab by the number of the line, until it has seen that they arrived. Only for the run.';
alter table private.sheet_writings enable row level security;
revoke all on private.sheet_writings from public, anon, authenticated, service_role;
-- (The hidden number of a line, in whatever tab it stood.)
create index sheet_rows_key_idx on public.sheet_rows (row_key);


create function private.sheet_ref_hidden(p_header text) returns text
  language sql immutable set search_path = public, pg_temp as $$ select p_header || ': the panel has another one, which the person this sheet acts for may not open. It is not written here'; $$;

-- May whoever asks open what this value of a record points to (a client, a contract, a person)? It runs with their rights.
create function private.sheet_ref_seen(p_ref regclass, p_ref_col text, p_value text) returns boolean
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v boolean;
begin
  execute format('select exists (select 1 from %s x where x.%I = $1::%s)', p_ref, p_ref_col,
    (select a.atttypid::regtype from pg_catalog.pg_attribute a where a.attrelid = p_ref and a.attname = p_ref_col)) into v using p_value;
  return v;
exception when insufficient_privilege then
  return false;
end $$;

-- The question in the row. p_sight: the person of the tab sees at least one of the records. No values: who looks after the connection reads it too. The page shows them to those who may answer.
create or replace function private.sheet_question(p_choices jsonb, p_sight boolean) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when not p_sight then 'the panel may have this one already, but the person this sheet acts for may not see it now. The Founder or the Business Head can say in the panel, under Admin, Google Sheets, that it is another one. If it is this one, take the line out here'
              else case when n.cancelled > 0 then 'it was said to be a record that is cancelled in the panel by now. Take this line out. Or is it another one?'
              when n.said > 0 then 'it was said to be a record that ' || coalesce('row ' || n.taken, 'another row') || ' has by now. Keep one of the two lines. Or is it another one?'
              when n.near > 0 and n.gone = 0 then 'another connected sheet has one that says nearly the same. Is it this one?'
              when n.gone = 0 then 'the panel has one already that looks the same. Is it this one?'
              when n.gone = 1 and n.c = 1 then coalesce('row ' || n.rows || ' is no longer in the sheet', 'a row of another sheet is gone') || '. Is this the same one, corrected?'
              else coalesce(case when n.r = 1 then 'row ' else 'rows ' end || n.rows || case when n.r = 1 then ' is' else ' are' end || ' no longer in the sheet', 'rows of another sheet are gone') || '. Is this one of them, corrected?' end
         || ' Say so in the panel, under Admin, Google Sheets' end || '. Until then it is not saved'
  from (select count(*) as c, count(*) filter (where (e ->> 'gone')::boolean) as gone, count(*) filter (where (e ->> 'said')::boolean and not (e ->> 'gone')::boolean) as said, count(*) filter (where (e ->> 'cancelled')::boolean) as cancelled,
               string_agg(e ->> 'row', ', ') filter (where (e ->> 'said')::boolean and not (e ->> 'gone')::boolean) as taken, count(*) filter (where (e ->> 'near')::boolean) as near,
               count(e ->> 'row') as r, string_agg(e ->> 'row', ', ' order by (e ->> 'row')::int) as rows from jsonb_array_elements(p_choices) e) n;
$$;

-- Takes rows of a tab as they stand in the sheet and brings the records up to them, each row by itself.
--   p_run      the run that holds the file: one that lost its turn writes nothing
--   p_header   the first row; p_rows [{id, n, hash, v: [cell, ...], tell: say its state again}] with the cells as Google gives them
--   p_dry      check only: everything is undone and nothing is kept
-- Only what changed in the sheet since the two last agreed is written. A cell that was changed in the panel as well keeps
-- the panel's value, and the row says so. Every write is made as the person the tab acts for (role and JWT claims of a
-- signed-in request), so row security, the guards and the messages are those of the panel; this function has no rights of
-- its own over a record. One call at a time for a tab. It stops after 2.5 seconds (the caller sends the rest again): a call may take 8.
create or replace function public.sheet_rows_take(p_tab uuid, p_header text[], p_rows jsonb, p_dry boolean default false, p_run uuid default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_variable
declare
  v_lead text[] := private.leading_roles();  -- read here: below the role is that of the person
  c_end timestamptz;
  t jsonb;
  v_kind text;
  v_table regclass;
  v_id_col text;
  v_role_was text := coalesce(nullif(current_setting('role', true), ''), 'none');
  v_claims_was text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub_was text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_me text;
  v_first boolean;
  v_quiet boolean;
  v_late text;  -- the team is saved, and its lead is not here yet
  v_boss int; v_boss_ok boolean;  -- the column that says who leads or manages, and whether this row may fill it
  a_text jsonb[] := '{}'; a_raw jsonb[] := '{}'; a_secret text[] := '{}'; a_key text[] := '{}';
  v_how text; v_ask uuid; v_answer text; v_not uuid[]; v_choices jsonb; v_cand jsonb; v_see uuid[]; v_said uuid; v_unseen boolean; v_ref boolean;
  v_from public.sheet_rows;  -- what sheet and panel last agreed on: of this row, or of the one whose record it takes over
  g public.sheet_rows; v_group text;
  v_heads jsonb := '{}';     -- column -> heading, for messages
  m record;
  a_head text[] := '{}'; a_col text[] := '{}'; a_kind text[] := '{}'; a_typ regtype[] := '{}'; a_typmod int[] := '{}';
  a_rtab regclass[] := '{}'; a_rkey text[] := '{}'; a_rcol text[] := '{}'; a_byid boolean[] := '{}'; a_part text[] := '{}';
  a_req boolean[] := '{}'; a_ord int[] := '{}'; a_show boolean[] := '{}';
  v_n int := 0;
  v_item jsonb;
  r public.sheet_rows;
  v_key text; v_text jsonb; v_raw jsonb; v_was jsonb;
  v_changed boolean[]; v_val jsonb[]; v_kept text[];
  v_rec jsonb; v_later jsonb; v_cols text[]; v_id uuid; v_cur jsonb; v_new boolean;
  v_blank text[]; v_bad text[]; v_wait text[];
  v_status public.sheet_row_status; v_message text; v_set jsonb; v_panel jsonb; v_owed jsonb;
  v_state text; v_msg text; v_colname text; v_cons text; v_count int; v_word text;
  v_done int := 0; v_saved int := 0; v_out jsonb := '[]';
  i int;
begin
  -- Two runs that overlap wait for each other here: the second one then finds the rows of the first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sheet_rows_take'), pg_catalog.hashtext(p_tab::text));
  c_end := clock_timestamp() + interval '2500 milliseconds';
  t := private.sheet_tab_for(p_tab, p_dry);
  if t is null or (p_run is not null and not public.sheet_hold(p_run)) or private.sheet_apart_wrong(p_tab, p_header) is not null then
    return jsonb_build_object('stopped', true, 'done', 0, 'rows', '[]'::jsonb);
  end if;
  v_kind := t ->> 'kind'; v_me := t ->> 'auth'; v_first := t ->> 'status' = 'first';
  perform private.sheet_rows_counted();
  v_table := to_regclass('public.' || quote_ident(v_kind));
  v_id_col := case v_kind when 'people_private' then 'person_id' else 'id' end;

  -- The headings, with the column rights of the person.
  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_me, true);
  perform set_config('role', 'authenticated', true);
  for m in select * from private.sheet_columns(v_kind, p_header) c where c.part <> 'unused' and c.problem is null order by c.ord loop
    v_n := v_n + 1;
    a_head := a_head || m.header; a_col := a_col || m.col; a_kind := a_kind || m.kind; a_typ := a_typ || m.typ;
    a_typmod := a_typmod || m.typmod; a_rtab := a_rtab || m.ref_table; a_rkey := a_rkey || m.ref_key; a_rcol := a_rcol || m.ref_col;
    a_byid := a_byid || m.by_id; a_part := a_part || m.part; a_req := a_req || m.required; a_ord := a_ord || m.ord;
    if m.part <> 'check' then
      v_heads := v_heads || jsonb_build_object(m.col, m.header);
    end if;
  end loop;
  perform set_config('role', v_role_was, true);
  for i in 1 .. v_n loop
    a_show := a_show || coalesce(private.sheet_may_show(v_kind, a_col[i], (t ->> 'role')::public.app_role), false);
  end loop;

  perform set_config('kiganto.source', t ->> 'source', true);
  -- The first take-over is quiet, as a load is; contracts, scopes and invoices of a sheet follow the rules of a load always.
  perform set_config('kiganto.import_cells', '', true);

  -- What every row says, without what never may stand in a sheet: that is refused, and kept nowhere (G-07).
  for v_item in select e.value from jsonb_array_elements(p_rows) e loop
    v_text := '{}'; v_raw := '{}'; v_word := null;
    for i in 1 .. v_n loop
      v_msg := private.sheet_cell(v_item -> 'v' -> (a_ord[i] - 1), a_typ[i], a_col[i]);
      continue when v_msg is null;
      if private.sheet_forbidden(a_col[i], v_msg) is not null then
        v_word := concat_ws('; ', v_word, a_head[i] || ': ' || private.sheet_forbidden(a_col[i], v_msg));
      elsif a_part[i] = 'shown' then
        v_raw := v_raw || jsonb_build_object(a_head[i], v_msg);
      else
        v_text := v_text || jsonb_build_object(a_head[i], v_msg);
      end if;
    end loop;
    a_text := a_text || v_text; a_raw := a_raw || v_raw; a_secret := a_secret || coalesce(v_word, ''); a_key := a_key || (v_item ->> 'id');
  end loop;
  for v_item in select e.value from jsonb_array_elements(p_rows) e loop
    exit when v_done > 0 and clock_timestamp() > c_end;
    v_done := v_done + 1;
    v_key := v_item ->> 'id';
    v_text := a_text[v_done]; v_raw := a_raw[v_done];
    r := null;
    if not p_dry then
      select x.* into r from public.sheet_rows x where x.tab_id = p_tab and x.row_key = v_key;
      -- An emptied row in which something else was typed since, or whose record stands in another row by now, is a new row.
      -- The old one stays, as gone, so that its record is still found (private.sheet_before).
      if r.gone_at is not null and v_text <> '{}' and (v_text is distinct from r.seen
           or exists (select 1 from public.sheet_rows x where x.tab_id = p_tab and x.record_id = r.record_id and x.gone_at is null)) then
        update public.sheet_rows x set row_key = gen_random_uuid()::text where x.id = r.id;
        r := null;
      end if;
    end if;
    -- A row that waited during the take-over still belongs to it, as long as nobody changed it.
    v_quiet := v_first or (r.from_start and (r.record_id is null or r.status = 'waiting') and r.seen_hash = v_item ->> 'hash');
    v_quiet := coalesce(v_quiet, false);
    -- Who leads a team or a branch, and who somebody reports to: filled by the take-over of the Founder or the Business Head,
    -- as it was shown and confirmed; afterwards only in the panel.
    v_boss := array_position(a_head, private.sheet_boss(v_kind));
    v_boss_ok := v_boss is not null and v_quiet and t ->> 'role' in ('founder', 'business_head')
      and exists (select 1 from jsonb_array_elements(case jsonb_typeof(t -> 'leaders') when 'array' then t -> 'leaders' else '[]' end) l
                  where l ->> 'role' = case v_kind when 'people' then 'manager' else 'lead' end
                    and l ->> 'email' = lower(btrim(v_text ->> a_head[v_boss])) and l ->> 'of' = lower(btrim(v_text ->> case v_kind when 'people' then 'work_email' else 'code' end)));
    perform set_config('kiganto.quiet', case when v_quiet then 'on' else '' end, true);
    perform set_config('kiganto.import_sheet',
      case when v_quiet or v_kind in ('contracts', 'contract_services', 'sows', 'sow_items', 'invoices') then v_kind else '' end, true);
    -- Every cell was emptied: the row is gone, the record stays (G-02).
    if v_text = '{}' and a_secret[v_done] = '' then
      if r.id is not null and r.status <> 'gone' then
        update public.sheet_rows x set status = 'gone', gone_at = now(), message = null, seen_hash = v_item ->> 'hash', row_no = (v_item ->> 'n')::int, updated_at = now()
        where x.id = r.id;
        v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', 'gone', 'text', '', 'set', '{}'::jsonb);
      end if;
      continue;
    end if;
    -- Held (sheet_rows_here): until its own cells are back, or its id is taken away. Not because somebody types on in it.
    if r.held and v_text is distinct from r.seen then
      update public.sheet_rows x set row_no = (v_item ->> 'n')::int, seen_hash = v_item ->> 'hash', held_text = v_text, updated_at = now() where x.id = r.id;
      v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', 'refused', 'text', private.sheet_state_text('refused', r.message, now()), 'set', '{}'::jsonb);
      continue;
    end if;

    v_status := 'saved'; v_message := null; v_set := '{}'; v_owed := '{}'; v_kept := '{}'; v_id := r.record_id; v_new := false;
    v_blank := '{}'; v_bad := '{}'; v_wait := '{}'; v_rec := '{}'; v_later := '{}'; v_cur := null;
    v_was := coalesce(r.cells, '{}');
    v_late := null; v_ask := null; v_answer := case when r.seen = v_text then r.answer end;
    -- What somebody said holds for the row as it was then: other cells may stand in this line by now.
    v_not := case when r.seen = v_text then coalesce(r.not_same, '{}') else '{}' end;
    -- Said to be this record, by the last answer or an earlier one: that stands until somebody says otherwise.
    v_said := case when r.answer = 'same' then r.same_as else (select (e ->> 'record')::uuid from jsonb_array_elements(r.choices) e where (e ->> 'said')::boolean limit 1) end;
    v_from := r;
    v_choices := null;
    v_changed := '{}'; v_val := array_fill(null::jsonb, array[greatest(v_n, 1)]);
    for i in 1 .. v_n loop
      v_changed := v_changed || (a_part[i] <> 'shown' and (v_id is null or (v_text ->> a_head[i]) is distinct from (v_was ->> a_head[i])));
      if v_changed[i] and a_req[i] and v_text ->> a_head[i] is null then
        v_blank := v_blank || a_head[i];
      end if;
    end loop;

    if a_secret[v_done] <> '' then
      v_status := 'refused';
      v_message := a_secret[v_done];
    elsif cardinality(v_blank) > 0 then
      v_status := case when v_id is null then 'incomplete' else 'refused' end;
      v_message := array_to_string(v_blank, ', ') || case when cardinality(v_blank) = 1 then ' is empty' else ' are empty' end;
    else
    begin
      perform set_config('role', 'authenticated', true);
      -- 1. The cells that changed, checked and turned into values with the import's own functions.
      for i in 1 .. v_n loop
        continue when not v_changed[i] or v_text ->> a_head[i] is null;
        begin
          perform private.import_cell_check(coalesce(a_col[i], a_head[i]), a_typ[i], v_text ->> a_head[i]);
          if v_text ->> a_head[i] ~* '^loading *(\.\.\.|…)$' then
            raise exception using errcode = '22023', message = 'no value yet: the sheet is still working it out';
          end if;
          v_val[i] := case when a_kind[i] = 'scope' then private.import_scope(v_text ->> a_head[i], v_text ->> 'scope_type')
                           when a_rtab[i] is not null then private.import_ref(a_rtab[i], a_rkey[i], a_rcol[i], a_byid[i], v_text ->> a_head[i])
                           else private.import_cell(v_text ->> a_head[i], a_typ[i], a_typmod[i], a_kind[i] = 'money') end;
        exception when others then
          v_word := replace(replace(replace(sqlerrm, ', type the number again and save', ' and type the number again'), ' and save the file as CSV UTF-8', ''),
                            'is not a valid time without time zone', 'is not a time; write it like 15:00');
          if i = v_boss and v_boss_ok and v_kind <> 'people' and v_word ~ '^no person' then
            -- The lead belongs to the team and the team has a lead: the team comes first, or both would wait for ever.
            v_late := a_head[i] || ': ' || v_word || '. The rest of the row is saved';
            v_changed[i] := false;
          elsif v_word ~ '^no value yet' or (a_rtab[i] is not null or a_kind[i] = 'scope') and v_word ~ '^(no |nothing has|is not one of the codes)' then
            v_wait := v_wait || (a_head[i] || ': ' || v_word);
          else
            v_bad := v_bad || (a_head[i] || ': ' || v_word);
          end if;
        end;
      end loop;
      if cardinality(v_bad) > 0 or cardinality(v_wait) > 0 then
        raise exception using errcode = 'KS001';
      end if;
      for i in 1 .. v_n loop
        continue when a_part[i] = 'shown' or not v_changed[i];
        if a_part[i] = 'check' then
          v_rec := v_rec || jsonb_build_object(a_head[i], v_val[i]);
        elsif a_part[i] = 'plain' then
          v_rec := v_rec || jsonb_build_object(a_col[i], v_val[i]);
        end if;
      end loop;
      -- The team of the sheet, where the row names none.
      if v_id is null and t ->> 'department' is not null and 'department_id' = any (a_col) and v_rec ->> 'department_id' is null then
        v_rec := v_rec || jsonb_build_object('department_id', private.import_ref('public.departments'::regclass, 'code', 'id', false, t ->> 'department'));
      end if;

      -- 2. New, or a record that is there already.
      if v_id is null then
        perform set_config('role', v_role_was, true);
        v_how := null;
        select f.id, f.how into v_id, v_how
        from private.sheet_find(p_tab, v_table, v_id_col, (select coalesce(jsonb_object_agg(e.k, e.j), '{}') from jsonb_each(v_rec) e(k, j)
                                                           where e.k = any (a_col) and jsonb_typeof(e.j) <> 'null')) f;
        g := null;
        if v_id is not null and not p_dry then
          select x.* into g from public.sheet_rows x where x.tab_id = p_tab and x.record_id = v_id and x.row_key <> v_key order by x.gone_at is null desc limit 1;
        end if;
        if g.id is not null and g.gone_at is null and not g.held then
          v_bad := array[case when v_how = 'key' then 'the same record is in row ' || coalesce(g.row_no::text, '?') || ' already; keep one of the two'
                              else 'the same as row ' || coalesce(g.row_no::text, '?') || ' in every cell. Change what is different, or take one of the two rows away' end];
          raise exception using errcode = 'KS001';
        end if;
        -- Never guessed: what says the same in the panel (money), a payment with the same reference whatever its amount, and
        -- the rows that are gone, or lost their cells to another one, and may be this one, corrected. With money every one that
        -- is about the same invoice, client or contract; else those that say nearly the same. One question, with all of them.
        -- (One that says the same in every cell, and that the person of the tab may not see now, is asked about like the others:
        -- the Founder or the Business Head say whether it is another one. Otherwise the row could never be saved.)
        v_unseen := false;
        if not p_dry and v_id is not null and v_how <> 'key' then
          perform set_config('role', 'authenticated', true);
          v_unseen := cardinality(private.sheet_visible(v_kind, array[v_id])) = 0;
          perform set_config('role', v_role_was, true);
        end if;
        if not p_dry and (v_unseen or g.id is null and (v_id is null or v_how = 'same' and v_kind in ('payments', 'invoices'))) then
          v_group := private.sheet_money_group(v_kind);
          select coalesce(jsonb_agg(z.c order by z.o), '[]') into v_cand from (select distinct on (u.c ->> 'record') u.* from (
            select jsonb_build_object('record', x.record_id, 'gone', true, 'row', case when x.tab_id = p_tab then x.row_no end) as c, x.o
            from (select f.*, row_number() over () as o from private.sheet_before(p_tab, v_kind, v_table, v_id_col, v_text, v_group, v_rec ->> v_group, v_not,
                    array(select (e ->> 'record')::uuid from jsonb_array_elements(r.choices) e)) f where v_id is null) x
            union all
            -- The hidden number of a line that is gone from its sheet, or whose tab was taken off, whoever had it: a copy, or moved.
            select jsonb_build_object('record', x.record_id, 'gone', true, 'row', null), 0
            from public.sheet_rows x join public.sheet_tabs c on c.id = x.tab_id
            where v_id is null and x.row_key = v_key and x.tab_id <> p_tab and x.record_id is not null and not x.record_id = any (v_not) and c.kind = v_kind
              and (x.gone_at is not null or private.sheet_tab_over(c.status, c.stopped_for))
              and coalesce(jsonb_typeof(coalesce(private.sheet_current(v_table, v_id_col, x.record_id), '{"cancelled_at": 0}') -> 'cancelled_at'), 'null') = 'null'
              and not exists (select 1 from public.sheet_rows o join public.sheet_tabs d on d.id = o.tab_id
                              where o.record_id = x.record_id and o.id <> x.id and o.gone_at is null and not o.held and not private.sheet_tab_over(d.status, d.stopped_for))
            union all
            select jsonb_build_object('record', y.id, 'gone', false), 0
            from (select v_id as id where v_id is not null
                  union select p.id from public.payments p
                  where v_kind = 'payments' and p.invoice_id = (v_rec ->> 'invoice_id')::uuid and p.cancelled_at is null
                    and private.payment_reference_key(p.reference) = private.payment_reference_key(v_rec ->> 'reference')) y
            where not y.id = any (v_not)) u order by u.c ->> 'record', (u.c ->> 'gone')::boolean desc) z;
          -- With money: one that says nearly the same in another connected sheet, which may be a copy of this one without its ids.
          if v_id is null and v_group is not null and v_rec ->> v_group is not null then
            v_cand := v_cand || private.sheet_near(p_tab, v_kind, v_table, v_id_col, v_text - array(select a_head[n] from generate_subscripts(a_head, 1) n where a_col[n] in (v_group, 'brand_id') or a_part[n] = 'check'), v_group, v_rec ->> v_group,
                                                   v_not || array(select (e ->> 'record')::uuid from jsonb_array_elements(v_cand) e));
          end if;
          v_id := null;
          -- Said to be a record that another line has got meanwhile: never saved as a new one against that.
          -- (Free again: the mark stays, or the next undo would turn the answer round. Cancelled: then that is what the row says.)
          if v_said is not null and not v_said = any (v_not) then
            v_cur := private.sheet_current(v_table, v_id_col, v_said);
            if v_cand @> jsonb_build_array(jsonb_build_object('record', v_said)) then
              v_cand := (select jsonb_agg(case when e.c ->> 'record' = v_said::text then e.c || '{"said": true}' else e.c end order by e.c ->> 'record' <> v_said::text, e.o) from jsonb_array_elements(v_cand) with ordinality e(c, o));
            elsif v_cur is not null then
              v_answer := null;
              v_cand := jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('record', v_said, 'gone', false, 'said', true, 'cancelled', case when v_cur ->> 'cancelled_at' is not null then true end)) || jsonb_build_object(
                          'row', (select x.row_no from public.sheet_rows x where x.tab_id = p_tab and x.record_id = v_said and x.gone_at is null and x.row_key <> v_key limit 1))) || v_cand;
            end if;
            v_cur := null;
          end if;
          -- Which of them the person of the tab may see in the panel now, by their own rights.
          perform set_config('role', 'authenticated', true);
          v_see := private.sheet_visible(v_kind, array(select (e ->> 'record')::uuid from jsonb_array_elements(v_cand) e));
          perform set_config('role', v_role_was, true);
          if v_cand <> '[]' then
            if v_answer = 'same' and r.same_as = any (v_see) and v_cand @> jsonb_build_array(jsonb_build_object('record', r.same_as)) then
              v_id := r.same_as; v_ask := r.same_as; v_choices := r.choices;
              select x.* into g from public.sheet_rows x join public.sheet_tabs c on c.id = x.tab_id where x.record_id = v_id and (x.tab_id, x.row_key) <> (p_tab, v_key)
              order by x.gone_at is null and not x.held and not private.sheet_tab_over(c.status, c.stopped_for) desc, x.tab_id = p_tab desc, x.gone_at desc nulls first limit 1;
              if g.id is not null and g.gone_at is null and not g.held and not (select private.sheet_tab_over(c.status, c.stopped_for) from public.sheet_tabs c where c.id = g.tab_id) then
                if g.tab_id = p_tab then
                  v_bad := array['the same record is in row ' || coalesce(g.row_no::text, '?') || ' already; keep one of the two'];
                  raise exception using errcode = 'KS001';
                end if;
                g := null;  -- another sheet has it too, and goes on with it
              end if;
            else
              -- The likeliest 25; if it is none of them, the next ones are asked about then.
              v_choices := (select jsonb_agg(e.c order by e.o) from jsonb_array_elements(v_cand) with ordinality e(c, o) where e.o <= 25);
              -- (Said to be one that the person may not see: nothing is saved for it, and the row says so.)
              v_bad := array[private.sheet_question(v_choices, cardinality(v_see) > 0 and not (v_answer is not distinct from 'same' and not r.same_as = any (v_see)))];
              v_answer := null; v_ask := (v_choices #>> '{0,record}')::uuid;
              raise exception using errcode = 'KS001';
            end if;
          end if;
        end if;
        -- This very line, with its hidden number, stood in another sheet: what differs from what was agreed on there is a change of
        -- this line. While it stands there too, nobody can tell which of the two counts: it waits until one is taken out.
        if v_id is not null and g.id is null and v_how is distinct from 'same' and not p_dry then
          select x.* into g from public.sheet_rows x where x.record_id = v_id and x.row_key = v_key and x.tab_id <> p_tab and x.cells is not null
          order by x.gone_at is null desc, x.gone_at desc limit 1;
          if g.id is not null and g.gone_at is null and not (select private.sheet_tab_over(c.status, c.stopped_for) from public.sheet_tabs c where c.id = g.tab_id) then
            if exists (select 1 from generate_series(1, v_n) n where a_part[n] in ('plain', 'later') and (v_text ->> a_head[n]) is distinct from (g.cells ->> a_head[n])) then
              v_wait := array['this very line stands in another connected sheet too, and says something else there. Take it out of one of the two'];
              raise exception using errcode = 'KS001';
            end if;
            g := null;
          end if;
        end if;
        -- The record goes over to this row, with what sheet and panel last agreed on: what differs is a change like any other.
        if v_id is not null and g.id is not null then
          v_from := g;
          update public.sheet_rows x set record_id = null, held = false, held_text = null, cells = null, panel = null, owed = null where x.id = g.id;
          for i in 1 .. v_n loop
            v_changed[i] := a_part[i] <> 'shown' and (v_text ->> a_head[i]) is distinct from (g.cells ->> a_head[i]);
          end loop;
        end if;
        perform set_config('role', 'authenticated', true);
        if v_id is not null then
          execute format('select count(*) from %s x where x.%I = $1', v_table, v_id_col) into v_count using v_id;
          if v_count = 0 then
            v_bad := array['there already, but the person this sheet acts for may not see it'];
            raise exception using errcode = 'KS001';
          end if;
        else
          v_new := true;
          -- Whoever can edit the sheet would hand out the rights of the person it acts for. So a leading role comes in only
          -- with the take-over, and only for the people who were named on the page and confirmed.
          if v_kind = 'people' and not p_dry and v_rec ->> 'role' = any (v_lead)
             and not (v_quiet and exists (select 1 from jsonb_array_elements(case jsonb_typeof(t -> 'leaders') when 'array' then t -> 'leaders' else '[]' end) l
                                          where l ->> 'email' = lower(v_rec ->> 'work_email') and l ->> 'role' = v_rec ->> 'role')) then
            v_bad := array['role: ' || case when v_quiet then 'this person was not among those named and confirmed at the take-over. Add them in the panel, under People'
                                            else 'this role is given in the panel only, under People or Access mapping' end];
            raise exception using errcode = 'KS001';
          end if;
          if v_kind in ('departments', 'business_units') and not p_dry and v_rec ->> a_col[v_boss] is not null and not v_boss_ok then
            v_bad := array[a_head[v_boss] || ': who leads a team or a branch is set in the panel' || case when v_quiet then ', unless the Founder or the Business Head confirmed it at the take-over' else ' only' end || '. Empty this cell, then the row is saved'];
            raise exception using errcode = 'KS001';
          end if;
          select private.import_say(e ->> 'message') into v_word from jsonb_array_elements(private.import_row_problems(v_kind, (v_item ->> 'n')::int, a_head, v_rec)) e limit 1;
          if v_word is not null then
            v_bad := array[v_word];
            raise exception using errcode = 'KS001';
          end if;
          v_cols := array(select e.k from jsonb_each(v_rec) e(k, j) where e.k = any (a_col) and jsonb_typeof(e.j) <> 'null');
          if v_kind in ('tasks', 'requisitions', 'blockers') then
            v_word := case v_kind when 'tasks' then 'assigned_by' when 'requisitions' then 'requested_by' else 'raised_by' end;
            v_rec := v_rec || jsonb_build_object(v_word, public.current_person_id());
            v_cols := v_cols || v_word;
          end if;
          if v_rec ->> 'department_id' is not null and not 'department_id' = any (v_cols) then
            v_cols := v_cols || 'department_id'::text;
          end if;
          execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) returning %3$I',
                         v_table, (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c), v_id_col)
            into v_id using v_rec;
        end if;
      end if;

      -- (Role: still that of the person.) May they see a record that this row had already?
      v_count := 1;
      if not v_new and r.record_id is not null then
        execute format('select count(*) from %s x where x.%I = $1', v_table, v_id_col) into v_count using v_id;
      end if;

      -- 3. What the record says now, against what the two last agreed on: only that decides who changed a cell.
      perform set_config('role', v_role_was, true);
      v_cur := private.sheet_current(v_table, v_id_col, v_id);
      if v_cur is null then
        v_bad := array['the record is not in the panel any more'];
        raise exception using errcode = 'KS001';
      end if;
      -- Moved to another team, or their role is another one: nothing is taken for it, and what it says now is not written into the sheet.
      if v_count = 0 then
        v_bad := array['the person this sheet acts for may not see this record in the panel any more. Nothing is taken from this row, and nothing written into it'];
        raise exception using errcode = 'KS001';
      end if;
      v_rec := '{}';
      for i in 1 .. v_n loop
        continue when a_part[i] not in ('plain', 'later') or not v_changed[i] or (v_new and a_part[i] = 'plain')
                      or (v_new and v_val[i] is null);
        continue when private.sheet_show(v_val[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
                      is not distinct from private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
        -- (Owed: the panel's value is on its way and the sheet did not show it yet.)
        if not v_new and (coalesce((v_from.owed -> a_head[i] ->> 'panel')::boolean, false)
                          or private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
                             is distinct from private.sheet_show(v_from.panel -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])) then
          v_kept := v_kept || a_head[i];
        elsif v_kind = 'people' and a_col[i] in ('role', 'work_email') then
          v_bad := array[case a_col[i] when 'role' then 'role: a role is changed in the panel only, under Access mapping; put back ' || (v_cur ->> 'role')
                                       else 'work_email: the address somebody signs in with is changed in the panel only, under People; put back ' || (v_cur ->> 'work_email') end];
          raise exception using errcode = 'KS001';
        elsif i = v_boss and not p_dry and not (v_boss_ok and jsonb_typeof(coalesce(v_cur -> a_col[i], 'null')) = 'null') then
          v_word := private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
          v_bad := array[a_head[i] || ': ' || case v_kind when 'people' then 'who somebody reports to' else 'who leads a team or a branch' end || ' is changed in the panel only; '
                         || coalesce('put back ' || v_word, 'empty this cell')];
          raise exception using errcode = 'KS001';
        elsif a_part[i] = 'plain' then
          v_rec := v_rec || jsonb_build_object(a_col[i], v_val[i]);
        else
          v_later := v_later || jsonb_build_object(a_col[i], v_val[i]);
        end if;
      end loop;
      perform set_config('role', 'authenticated', true);
      -- Dates and fees first, then the state: some states close a record.
      -- Only a new row follows the rules of a load; a change follows those of the panel.
      if v_kind in ('contracts', 'contract_services', 'sows', 'sow_items', 'invoices') then
        perform set_config('kiganto.import_sheet', '', true);
      end if;
      foreach v_panel in array array[v_rec, v_later] loop
        continue when v_panel = '{}';
        execute format('update %1$s t set %2$s from jsonb_populate_record(null::%1$s, $1) n where t.%3$I = $2', v_table,
                       (select string_agg(format('%1$I = n.%1$I', k), ', ') from jsonb_object_keys(v_panel) k), v_id_col)
          using v_panel, v_id;
        get diagnostics v_count = row_count;
        if v_count = 0 then
          v_bad := array['the person this sheet acts for may not change this in the panel'];
          raise exception using errcode = 'KS001';
        end if;
      end loop;
      perform set_config('role', v_role_was, true);
      if p_dry then
        raise exception using errcode = 'KS002';
      end if;
    exception
      when sqlstate 'KS002' then
        null;  -- checked, and undone
      when sqlstate 'KS001' then
        v_id := r.record_id;
        v_status := case when cardinality(v_bad) > 0 then 'refused' else 'waiting' end;
        v_message := array_to_string((case when cardinality(v_bad) > 0 then v_bad else v_wait end)[1:3], '; ');
      when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_colname = column_name, v_cons = constraint_name;
        v_id := r.record_id;
        v_status := case when v_state = '23502' and v_id is null then 'incomplete' else 'refused' end;  -- still being typed
        v_message := private.sheet_says(v_kind, v_state, v_msg, v_colname, v_cons, v_heads);
    end;
    end if;
    -- (A handler has undone the role and the claims of its block with everything else.)

    if p_dry then
      v_out := v_out || jsonb_build_object('n', v_item -> 'n', 'status', v_status, 'text', v_message);
      continue;
    end if;

    -- 4. What both sides hold now, and what the sheet still has to be told.
    if v_id is not null and v_status in ('saved', 'incomplete') then
      v_cur := private.sheet_current(v_table, v_id_col, v_id);
      v_panel := '{}';
      for i in 1 .. v_n loop
        continue when a_part[i] = 'check';
        v_panel := v_panel || jsonb_build_object(a_col[i], v_cur -> a_col[i]);
        continue when not a_show[i];
        v_word := private.sheet_show(v_cur -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]);
        if (coalesce(v_from.owed, '{}') ? a_head[i] and not v_changed[i])
           or v_word is distinct from (case when a_part[i] = 'shown' then v_raw ->> a_head[i]
             when v_changed[i] then private.sheet_show(v_val[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])
             -- Not changed in the sheet: it still says what both agreed on, unless the panel moved on.
             when v_word is not distinct from private.sheet_show(v_from.panel -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i]) then v_word
             else v_text ->> a_head[i] end) then
          -- A client, or whatever else, that the person of the tab may not open: its name does not go into their sheet.
          if a_rtab[i] is not null and v_word is not null then
            perform set_config('role', 'authenticated', true);
            v_ref := private.sheet_ref_seen(a_rtab[i], a_rcol[i], v_cur ->> a_col[i]);
            perform set_config('role', v_role_was, true);
            if not v_ref then
              v_message := concat_ws('. ', v_message, private.sheet_ref_hidden(a_head[i]));
              continue;
            end if;
          end if;
          v_owed := v_owed || jsonb_build_object(a_head[i], jsonb_build_object('v', v_word, 'panel',
            -- panel: somebody changed it there. Until the sheet has shown that, what is typed in the cell does not count.
            a_head[i] = any (v_kept) or (not v_changed[i] and (coalesce((v_from.owed -> a_head[i] ->> 'panel')::boolean, false)
              or v_from.cells is not null and v_word is distinct from private.sheet_show(v_from.panel -> a_col[i], a_kind[i], a_typ[i], a_rtab[i], a_rkey[i], a_rcol[i])))));
          v_set := v_set || jsonb_build_object(a_head[i], jsonb_build_object('v', v_word, 't', private.sheet_type(a_kind[i], a_typ[i])));
        end if;
      end loop;
      if cardinality(v_kept) > 0 then
        v_message := concat_ws('. ', v_message, 'Kept what the panel has for ' || array_to_string(v_kept, ', ') || case when v_from.cells is null then '. It had this one before this line; to change it, type it here again' else ', which was changed there too' end);
      end if;
    end if;
    if r.id is not null and r.status = v_status and v_status = 'saved' and v_late is null and v_set = '{}' and not (true = any (v_changed)) then
      -- Nothing new (our own writing, read back). Said again where its words may be gone or another row's.
      if (v_item ->> 'tell')::boolean then
        v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', r.status, 'text', private.sheet_state_text(r.status, r.message, coalesce(r.saved_at, now())), 'set', '{}'::jsonb);
      end if;
      update public.sheet_rows x set seen_hash = v_item ->> 'hash', seen = v_text, row_no = (v_item ->> 'n')::int, held = false, held_text = null where x.id = r.id;
      continue;
    end if;
    if v_late is not null and v_status = 'saved' then
      v_status := 'waiting'; v_message := v_late;
    else
      v_late := null;
    end if;
    insert into public.sheet_rows as x (tab_id, row_key, row_no, record_id, status, message, since, saved_at, cells, seen, seen_hash, panel, panel_at, owed, from_start, same_as, answer, not_same, choices)
    values (p_tab, v_key, (v_item ->> 'n')::int, v_id, v_status, v_message, case when v_status <> 'saved' then now() end,
            case when v_status = 'saved' then now() end, case when v_late is not null then v_text - a_head[v_boss] when v_id is not null and v_status in ('saved', 'incomplete') then v_text end, v_text,
            v_item ->> 'hash', v_panel, now(), nullif(v_owed, '{}'), v_quiet and (v_id is null or v_late is not null), case when v_status <> 'saved' then v_ask end, case when v_status <> 'saved' and v_ask is not null then v_answer end, nullif(v_not, '{}'), case when v_status <> 'saved' then v_choices end)
    on conflict (tab_id, row_key) do update set
      row_no = excluded.row_no, record_id = excluded.record_id, status = excluded.status, message = excluded.message, gone_at = null, from_start = excluded.from_start, held = false, held_text = null, same_as = excluded.same_as, answer = excluded.answer, not_same = excluded.not_same, choices = excluded.choices,
      since = case when excluded.status = 'saved' then null when x.status = excluded.status then coalesce(x.since, now()) else now() end,
      saved_at = coalesce(excluded.saved_at, x.saved_at), seen = excluded.seen, seen_hash = excluded.seen_hash,
      cells = coalesce(excluded.cells, x.cells), panel = case when excluded.cells is not null then excluded.panel else x.panel end,
      panel_at = case when excluded.cells is not null then now() else x.panel_at end,
      owed = case when excluded.cells is not null then excluded.owed else x.owed end, updated_at = now();
    if v_status = 'saved' or (v_late is not null and r.record_id is null) then
      v_saved := v_saved + 1;
    end if;
    -- A row that says the same as before keeps its words.
    if r.id is null or v_set <> '{}' or v_status = 'saved' or (v_item ->> 'tell')::boolean or (r.status, r.message) is distinct from (v_status, v_message) then
      v_out := v_out || jsonb_build_object('id', v_key, 'n', v_item -> 'n', 'status', v_status,
                                           'text', private.sheet_state_text(v_status, v_message, now()), 'set', v_set);
    end if;
  end loop;

  perform set_config('kiganto.source', '', true);
  perform set_config('kiganto.quiet', '', true);
  perform set_config('kiganto.import_sheet', '', true);
  perform set_config('request.jwt.claims', v_claims_was, true);
  perform set_config('request.jwt.claim.sub', v_sub_was, true);
  if v_saved > 0 then
    update public.sheet_tabs b set saved_at = clock_timestamp() where b.id = p_tab;
  end if;
  return jsonb_build_object('done', v_done, 'saved', v_saved, 'rows', v_out);
end $$;

-- What was changed in the panel since the two last agreed, for the rows of a tab: the cells to write, or those a run
-- could not write before. Only records the person of the tab still sees.
create or replace function public.sheet_outbox(p_tab uuid, p_header text[], p_limit int default 500, p_run uuid default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
#variable_conflict use_variable
declare
  t jsonb := private.sheet_tab_for(p_tab, false);
  v_kind text := t ->> 'kind';
  v_table regclass;
  v_id_col text;
  v_role_was text := coalesce(nullif(current_setting('role', true), ''), 'none');
  v_claims_was text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub_was text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_cols jsonb;
  v_ids uuid[];
  v_out jsonb := '[]';
  r record;
  c record;
  v_set jsonb; v_owed jsonb; v_panel jsonb; v_word text; v_refs jsonb; v_hidden text;
begin
  if t is null or (p_run is not null and not public.sheet_hold(p_run)) or private.sheet_apart_wrong(p_tab, p_header) is not null then
    return '[]';
  end if;
  v_table := to_regclass('public.' || quote_ident(v_kind));
  v_id_col := case v_kind when 'people_private' then 'person_id' else 'id' end;
  execute format('select array_agg(x.record_id) from (select s.record_id from public.sheet_rows s join %s x on x.%I = s.record_id
                  where s.tab_id = $1 and s.gone_at is null and not s.held and s.cells is not null and (s.owed is not null or %s) order by s.owed is null, s.panel_at limit $2) x',
                 v_table, v_id_col, case when v_kind = 'people_private' then 'true' else 'x.updated_at > s.panel_at - interval ''1 minute''' end)
    into v_ids using p_tab, p_limit;
  if v_ids is null then
    return '[]';
  end if;
  -- What these records point to; which of it the person may open is asked below, with their rights.
  execute format('select jsonb_agg(distinct jsonb_build_object(''t'', c.ref_table::text, ''c'', c.ref_col, ''v'', to_jsonb(x) ->> c.col)) from %s x cross join private.sheet_columns($1, $2) c
                  where x.%I = any ($3) and c.ref_table is not null and c.col is not null and c.problem is null and to_jsonb(x) ->> c.col is not null', v_table, v_id_col) into v_refs using v_kind, p_header, v_ids;
  perform set_config('request.jwt.claims', json_build_object('sub', t ->> 'auth', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', t ->> 'auth', true);
  perform set_config('role', 'authenticated', true);
  select coalesce(jsonb_agg(e), '[]') into v_refs from jsonb_array_elements(v_refs) e where not private.sheet_ref_seen((e ->> 't')::regclass, e ->> 'c', e ->> 'v');
  execute format('select array_agg(x.%1$I) from %2$s x where x.%1$I = any ($1)', v_id_col, v_table) into v_ids using v_ids;
  select jsonb_agg(to_jsonb(k)) into v_cols from private.sheet_columns(v_kind, p_header) k where k.part in ('plain', 'later', 'shown') and k.problem is null;
  perform set_config('role', v_role_was, true);
  perform set_config('request.jwt.claims', v_claims_was, true);
  perform set_config('request.jwt.claim.sub', v_sub_was, true);
  for r in execute format('select s.*, to_jsonb(x) as cur from public.sheet_rows s join %s x on x.%I = s.record_id
                           where s.tab_id = $1 and s.gone_at is null and s.record_id = any ($2) order by s.row_no', v_table, v_id_col)
           using p_tab, coalesce(v_ids, '{}') loop
    v_set := '{}'; v_owed := '{}'; v_panel := r.panel; v_hidden := null;
    for c in select k.header, k.col, k.kind, k.typ::regtype as typ, k.ref_table::regclass as ref_table, k.ref_key, k.ref_col, k.part
             from jsonb_to_recordset(v_cols) k(header text, col text, kind text, typ text, ref_table text, ref_key text, ref_col text, part text) loop
      v_word := private.sheet_show(r.cur -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col);
      continue when not (coalesce(r.owed, '{}') ? c.header)
                    and v_word is not distinct from private.sheet_show(r.panel -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col);
      -- Somebody is changing this cell in the sheet, and it was not taken yet: that is settled first.
      continue when c.part <> 'shown' and (r.seen ->> c.header) is distinct from (r.cells ->> c.header);
      v_panel := v_panel || jsonb_build_object(c.col, r.cur -> c.col);
      continue when not private.sheet_may_show(v_kind, c.col, (t ->> 'role')::public.app_role);
      if c.ref_table is not null and v_refs @> jsonb_build_array(jsonb_build_object('t', c.ref_table::text, 'c', c.ref_col, 'v', r.cur ->> c.col)) then
        v_hidden := concat_ws('. ', v_hidden, private.sheet_ref_hidden(c.header));
        continue;
      end if;
      v_owed := v_owed || jsonb_build_object(c.header, jsonb_build_object('v', v_word, 'panel',
        coalesce((r.owed -> c.header ->> 'panel')::boolean, false)
        or v_word is distinct from private.sheet_show(r.panel -> c.col, c.kind, c.typ, c.ref_table, c.ref_key, c.ref_col)));
      v_set := v_set || jsonb_build_object(c.header, jsonb_build_object('v', v_word, 't', private.sheet_type(c.kind, c.typ)));
    end loop;
    update public.sheet_rows x set panel = v_panel, panel_at = now(), owed = nullif(v_owed, '{}') where x.id = r.id;
    if v_set <> '{}' or v_hidden is not null then
      v_out := v_out || jsonb_build_object('id', r.row_key, 'n', r.row_no, 'status', r.status, 'set', v_set,
        'text', case when r.status = 'saved' then left(concat_ws('. ', 'Changed in the panel ' || private.sheet_time(now()), v_hidden), 500) else private.sheet_state_text(r.status, r.message, now()) end);
    end if;
  end loop;
  return v_out;
end $$;

create function public.sheet_writing(p_tab uuid, p_cells jsonb, p_run uuid default null) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if p_run is not null and not public.sheet_hold(p_run) then
    return false;
  end if;
  insert into private.sheet_writings as w (tab_id, cells) values (p_tab, p_cells) on conflict (tab_id) do update set cells = excluded.cells, written_at = now();
  if p_cells is not null then
    update public.sheet_tabs b set content_hash = null where b.id = p_tab and b.content_hash is not null;
  end if;
  return true;
end $$;

-- What stood in these rows when the database last saw them, as cells to write: {id: {heading: {v, t}}}.
create function public.sheet_was(p_tab uuid, p_header text[], p_keys text[]) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(r.row_key, (
    select jsonb_object_agg(k.header, jsonb_build_object('t', private.sheet_type(k.kind, k.typ),
             'v', case when k.part = 'shown' then private.sheet_show(r.panel -> k.col, k.kind, k.typ, k.ref_table, k.ref_key, k.ref_col) else case when r.held then r.held_text else r.seen end ->> k.header end))
    from private.sheet_columns(b.kind, p_header) k where k.part <> 'unused' and k.problem is null)), '{}')
  from public.sheet_rows r join public.sheet_tabs b on b.id = r.tab_id where r.tab_id = p_tab and r.row_key = any (p_keys) and r.gone_at is null and (not r.held or r.held_text is not null);
$$;

-- The run wrote these rows: the cells it owed are in the sheet now, so reading them back changes nothing (no loops).
create or replace function public.sheet_written(p_tab uuid, p_keys text[]) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_count int;
begin
  -- seen_hash goes, and the hash of the tab: it is read once more. Somebody may have put the old value back at once, and
  -- what we wrote may have met a row that was just moved.
  with w as (
    update public.sheet_rows x
    set cells = jsonb_strip_nulls(coalesce(x.cells, '{}') || w.texts), seen = jsonb_strip_nulls(coalesce(x.seen, '{}') || w.texts), owed = null, seen_hash = null
    from (select y.id, (select jsonb_object_agg(o.k, o.v -> 'v') from jsonb_each(y.owed) o(k, v)) as texts from public.sheet_rows y where y.tab_id = p_tab and y.owed is not null) w
    where w.id = x.id and x.tab_id = p_tab and x.row_key = any (p_keys) and x.owed is not null
    returning 1)
  select count(*)::int into v_count from w;
  update public.sheet_tabs b set content_hash = null where b.id = p_tab and b.content_hash is not null;
  update private.sheet_writings w set cells = null where w.tab_id = p_tab and w.cells is not null;
  return v_count;
end $$;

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
            'writing', (select w.cells from private.sheet_writings w where w.tab_id = p_tab))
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

-- For the page: what the row says now, and what the panel has, of those records that the person who asks may see at this
-- moment (row security answers: this runs with their rights). hidden: how many they may not see.
create or replace function public.sheet_questions() returns table (id uuid, tab_id uuid, row_no int, says text, question text, choices jsonb, hidden int)
  language sql stable set search_path = public, pg_temp as $$
  with q as materialized (select x.*, private.sheet_visible(x.kind, array(select (e ->> 'record')::uuid from jsonb_array_elements(x.choices) e)) as see from private.sheet_open_questions(null) x),
  -- (Once for each question, not once for each of its records.)
  t as materialized (select q.id, private.sheet_texts(q.id, q.see) as says from q)
  select q.id, q.tab_id, q.row_no, private.sheet_label(q.seen), private.sheet_question_key(q.choices, q.seen, q.see),
         coalesce((select jsonb_agg(jsonb_build_object('record', e.c -> 'record', 'row', e.c -> 'row', 'gone', e.c -> 'gone',
                     'near', coalesce(e.c -> 'near', 'false'), 'said', coalesce(e.c -> 'said', 'false'), 'cancelled', coalesce(e.c -> 'cancelled', 'false'), 'text', private.sheet_label(t.says -> (e.c ->> 'record'))) order by e.o)
                   from jsonb_array_elements(q.choices) with ordinality e(c, o) where (e.c ->> 'record')::uuid = any (q.see)), '[]'),
         jsonb_array_length(q.choices) - cardinality(q.see)
  from q join t on t.id = q.id order by q.tab_id, q.row_no;
$$;

revoke all on function private.sheet_ref_hidden(text), public.sheet_writing(uuid, jsonb, uuid), public.sheet_was(uuid, text[], text[])
  from public, anon, authenticated;
grant execute on function private.sheet_ref_hidden(text), public.sheet_writing(uuid, jsonb, uuid), public.sheet_was(uuid, text[], text[]) to service_role;
revoke all on function private.sheet_ref_seen(regclass, text, text) from public, anon;
grant execute on function private.sheet_ref_seen(regclass, text, text) to authenticated, service_role;