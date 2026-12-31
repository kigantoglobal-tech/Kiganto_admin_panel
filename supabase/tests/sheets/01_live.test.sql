-- P5 sheets (20261229000000_52_sheets): Google Sheets connected live. The function sync-sheets is played here by calling, as
-- the service role, what it calls. Nothing is sent anywhere; the key is made up and rolled back.
--   A  who may connect, choose, start, stop and read; what nobody signed in reads
--   B  a client issue, from an empty row to a resolved one: state words, half typed rows, dates as numbers, the audit log
--   C  both sides: only what changed is written, the panel's newer value stays, changes go back, no loops
--   D  rows that leave the sheet, wait for something, are copied, hold a secret
--   E  tasks, with the person's rights; a daily update never comes from a sheet, not by a hand-made call either
--   F  a sheet somebody rearranged, a person who left or changed role, a file shared too widely
--   G  the run: leases, waiting times, notices, sync_runs, the two alerts
--   H  the other kinds: every heading of every kind is known; a record that is there already is found, not doubled
begin;
select plan(133);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid; $$;
-- One statement as person n, kept: 'ok', its value, or its message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One call of the run, as the service role.
create function pg_temp.run(q text) returns jsonb language plpgsql as $$
declare res text;
begin
  execute 'set local role service_role';
  execute q into res;
  execute 'reset role';
  return case when res ~ '^[\[{]' then res::jsonb else to_jsonb(res) end;
end $$;
create table pg_temp.tabs (name text primary key, id uuid, header text[]);
grant select on pg_temp.tabs to service_role;
-- A connected file with one tab, taken over by person n and past its first take-over.
create function pg_temp.live(p_name text, p_kind text, n int, p_header text[], p_first boolean default false) returns uuid language plpgsql as $$
declare v_file uuid; v_tab uuid;
begin
  insert into public.sheet_files (file_id, title, status, connected_by, last_ok_at) values ('file-' || p_name || '-0000000000000000', 'Team ' || p_name, 'connected', pg_temp.p(1), now()) returning id into v_file;
  insert into public.sheet_tabs (file_id, gid, title, kind, person_id, person_role, status, started_at, header, notes)
  values (v_file, 0, p_kind, p_kind, pg_temp.p(n), (select role from public.people where id = pg_temp.p(n)), case when p_first then 'first' else 'live' end::public.sheet_tab_status, now(), p_header,
          private.sheet_header_notes(p_kind, p_header)) returning id into v_tab;
  insert into pg_temp.tabs values (p_name, v_tab, p_header);
  return v_tab;
end $$;
-- One row of a tab, as the sheet has it now: "status | state text", then what is to be written.
create function pg_temp.row(p_name text, p_key text, p_no int, variadic p_cells text[]) returns text language plpgsql as $$
declare t record; r jsonb;
begin
  select * into t from pg_temp.tabs where name = p_name;
  -- As the run does it: first where every row stands and what has changed, then the rows.
  perform pg_temp.run(format('select public.sheet_rows_here(%L, %L, %L, %L)', t.id,
    (select coalesce(jsonb_object_agg(x.row_key, x.row_no), '{}') from public.sheet_rows x where x.tab_id = t.id and x.gone_at is null) || jsonb_build_object(p_key, p_no), t.header,
    jsonb_build_array(jsonb_build_object('id', p_key, 'n', p_no, 'v', (select jsonb_agg(case when c is null then 'null'::jsonb when c ~ '^#' then to_jsonb(substr(c, 2)::numeric) else to_jsonb(c) end order by o) from unnest(p_cells) with ordinality x(c, o))))));
  r := pg_temp.run(format('select public.sheet_rows_take(%L, %L, %L)', t.id, t.header,
         jsonb_build_array(jsonb_build_object('id', p_key, 'n', p_no, 'hash', md5(p_cells::text),
           'v', (select jsonb_agg(case when c is null then 'null'::jsonb when c ~ '^#' then to_jsonb(substr(c, 2)::numeric) else to_jsonb(c) end order by o) from unnest(p_cells) with ordinality x(c, o))))));
  if r ->> 'stopped' = 'true' then return 'stopped'; end if;
  if r -> 'rows' = '[]' then return 'nothing new'; end if;
  return (r #>> '{rows,0,status}') || ' | ' || regexp_replace(r #>> '{rows,0,text}', '(Saved|panel) \d\d \w{3}, \d+:\d\d [ap]m', '\1 <time>')
         || coalesce((select ' | ' || string_agg(k || '=' || coalesce(v ->> 'v', ''), ', ' order by k) from jsonb_each(r #> '{rows,0,set}') e(k, v)), '');
end $$;
create function pg_temp.outbox(p_name text) returns text language sql as $$
  select coalesce((select string_agg((o ->> 'id') || ': ' || (select string_agg(k || '=' || coalesce(v ->> 'v', ''), ', ' order by k) from jsonb_each(o -> 'set') e(k, v)), '; ')
                   from jsonb_array_elements(pg_temp.run(format('select public.sheet_outbox(%L, %L)', t.id, t.header))) o), 'nothing')
  from pg_temp.tabs t where t.name = p_name;
$$;
create function pg_temp.written(p_name text, p_key text) returns int language sql as $$
  select (pg_temp.run(format('select public.sheet_written(%L, %L)', t.id, array[p_key])) #>> '{}')::int from pg_temp.tabs t where t.name = p_name;
$$;
create function pg_temp.rec(p_name text, p_key text) returns uuid language sql as $$
  select r.record_id from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = p_name and r.row_key = p_key;
$$;

-- ---------------------------------------------------------------- A. who
select is(pg_temp.act(1, $$select public.sheet_connect('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd/edit#gid=0')$$),
          '55000 The Google key is not stored yet. Set up Google Sheets under Integrations first.', 'no key: nothing is connected, and the page says what to do');
select is(pg_temp.act(1, 'select public.sheets_address()'), 'ok', 'no key: no address');
select vault.create_secret('{"type": "service_account", "client_email": "panel@fixture-project.iam.gserviceaccount.com", "private_key": "not a real key"}', 'integ_google_sheets');
select vault.create_secret(repeat('fixture-cron-secret-', 3), 'kiganto_cron_secret');
insert into public.integration_connections (provider, secret_ref) values ('google_sheets', 'integ_google_sheets');
select is(pg_temp.act(14, 'select public.sheets_address()'), 'panel@fixture-project.iam.gserviceaccount.com', 'the address to share a sheet with comes from the key');
select is(pg_temp.act(9, 'select public.sheets_address()'), 'ok', 'a Team Lead is told no address');
select is(left(pg_temp.act(9, $$select public.sheet_connect('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd/edit')$$), 5), '42501', 'a Team Lead connects no sheet');
select is(left(pg_temp.act(2, $$select public.sheet_connect('https://example.com/spreadsheets')$$), 48), '22023 This is not the link of a Google Sheet. Op', 'another link is refused in words');
select matches(pg_temp.act(14, $$select public.sheet_connect('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd/edit#gid=0')$$), '^[0-9a-f-]{36}$', 'the Portal Admin pastes a link');
select is((select file_id || ' ' || status from public.sheet_files where file_id like '1AbC%'), '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd looking', 'only Google''s id of it is kept');

select pg_temp.run(format($$select public.sheet_looked(%L, 'Client work', '{"people": [{"email": "asha.test@kigantoglobal.test", "role": "owner"}, {"email": "panel@fixture-project.iam.gserviceaccount.com", "role": "writer"}]}',
  '[{"gid": 0, "title": "client_issues", "header": ["Brand slug", "raised_on", "channel", "summary", "severity", "status", "Remarks of Asha"]},
    {"gid": 7, "title": "Sheet2", "header": ["slug", "name", "legal_name"]}, {"gid": 9, "title": "Tasks.csv", "header": ["title", "password"]}]')$$, f.id))
from public.sheet_files f where file_id like '1AbC%';
create function pg_temp.tab(p_gid int) returns public.sheet_tabs language sql as $$
  select b from public.sheet_tabs b join public.sheet_files f on f.id = b.file_id where f.file_id like '1AbC%' and b.gid = p_gid;
$$;
select is((select string_agg(gid || ' ' || coalesce(kind, 'not known') || ' ' || status, ', ' order by gid) from public.sheet_tabs), '0 client_issues found, 7 not known found, 9 tasks found', 'a tab named like a file is known');
select is((pg_temp.tab(0)).notes, '{"used": ["brand_slug", "raised_on", "channel", "summary", "severity", "status"], "unused": ["remarks_of_asha"], "missing": ["owner_work_email", "department_code"], "may_add": ["responded_at", "resolved_at"], "problem": null}'::jsonb,
          'the page can say which columns were recognised, in any order and writing, and which are left alone');
select matches((pg_temp.tab(9)).notes ->> 'problem', 'column "password"', 'a sheet with a column for passwords is not read');
select is(left(pg_temp.act(2, format('select public.sheet_tab_set(%L, ''tasks'', %L)', (pg_temp.tab(9)).id, pg_temp.p(2))), 38), '55000 The sheet has a column "password', 'nor started');
select is(pg_temp.act(14, format('select public.sheet_tab_set(%L, ''client_issues'', %L)', (pg_temp.tab(0)).id, pg_temp.p(2))), 'ok', 'the Portal Admin chooses the Business Head for the client issues');
select is(left(pg_temp.act(14, format('select public.sheet_tab_start(%L)', (pg_temp.tab(0)).id)), 53), '42501 Only the person this tab acts for can start it:', 'but cannot start it: nobody lends themselves another person''s rights');
select is(left(pg_temp.act(2, format('select public.sheet_tab_start(%L)', (pg_temp.tab(0)).id)), 5), '55000', 'the first rows are checked before anything is taken over');
select is(pg_temp.run(format($$select public.sheet_rows_take(%L, %L, %L, true)$$, (pg_temp.tab(0)).id, (pg_temp.tab(0)).header,
            '[{"id": "a", "n": 2, "v": ["test-threads", "2026-12-20 10:00", "email", "Wrong logo", "high"]}, {"id": "b", "n": 3, "v": ["no-such-brand", 46376.5, "email", "x"]}]')) -> 'rows',
          '[{"n": 2, "text": null, "status": "saved"}, {"n": 3, "text": "brand_slug: no brand has this slug, or you may not see it; check it against the sheet of brands", "status": "waiting"}]'::jsonb, 'the check says what would happen');
select is((select count(*)::int from public.client_issues where summary = 'Wrong logo') + (select count(*)::int from public.sheet_rows), 0, 'and keeps nothing');
select pg_temp.run(format($$select public.sheet_tab_checked(%L, '{"rows": 2, "ok": 1}')$$, (pg_temp.tab(0)).id));
select is(pg_temp.act(2, format('select public.sheet_tab_start(%L)', (pg_temp.tab(0)).id)), 'ok', 'the Business Head takes it over');
select is((pg_temp.tab(0)).status || ' ' || (pg_temp.tab(0)).person_role, 'first business_head', 'the first take-over runs');
select is((select string_agg(n || ' ' || pg_temp.act(n, 'select (select count(*) from public.sheet_files) || ''/'' || (select count(*) from public.sheet_tabs)'), ', ' order by n) from generate_series(1, 14) n),
          '1 1/3, 2 1/3, 3 0/0, 4 0/0, 5 0/0, 6 0/0, 7 0/0, 8 0/0, 9 0/0, 10 0/0, 11 0/0, 12 0/0, 13 0/0, 14 1/3', 'read by who connects sheets');
select is((select string_agg(distinct left(pg_temp.act(1, 'select ' || c || ' from public.' || t || ' limit 1'), 5), ',')
           from (values ('sheet_rows', 'cells'), ('sheet_rows', 'seen'), ('sheet_rows', 'panel'), ('sheet_rows', 'owed'), ('sheet_rows', 'row_key'), ('sheet_files', 'shared'), ('sheet_files', 'channel_id')) x(t, c)),
          '42501', 'nobody signed in reads the cells, the ids or who a file is shared with');
select is((select string_agg(f, ', ') from unnest('{sheets_key(),sheet_rows_take(uuid\,text[]\,jsonb\,boolean\,uuid),sheet_rows_match(uuid\,text[]\,jsonb\,text[]),sheet_rows_here(uuid\,jsonb\,text[]\,jsonb),sheet_hold(uuid),sheet_is_copy(uuid\,text[]),sheet_outbox(uuid\,text[]\,int\,uuid),sheet_written(uuid\,text[]),sheet_touched(uuid\,text),sheet_claim(int\,uuid),sheet_looked(uuid\,text\,jsonb\,jsonb\,boolean),sheet_tab_begin(uuid\,text[]\,int),sheet_tab_checked(uuid\,jsonb\,text[]\,jsonb),sheet_tab_done(uuid\,text\,boolean),sheet_watched(uuid\,uuid\,timestamptz),sheet_file_done(uuid\,text\,boolean\,uuid),sheet_run_note(jsonb\,text),sheet_lists(uuid),sheet_listed(uuid\,text)}'::text[]) f
           where has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute')), null, 'what the run asks is closed to everybody who is signed in');
select is(left(pg_temp.act(1, $$insert into public.sheet_files (file_id, connected_by) values ('x', public.current_person_id())$$), 5), '42501', 'not even the Founder writes these tables by hand');

-- ---------------------------------------------------------------- B. a client issue
select pg_temp.live('issues', 'client_issues', 2, '{brand_slug,raised_on,channel,summary,severity,owner_work_email,department_code,status,responded_at,resolved_at,Our notes}');
select is(pg_temp.row('issues', 'k1', 2, 'test-threads', null, null, null), 'incomplete | Not complete yet: raised_on, summary are empty', 'a row that is still being typed is no error');
select is((select count(*)::int from public.client_issues where created_by = pg_temp.p(2)), 0, 'and nothing is saved yet');
select is(pg_temp.row('issues', 'k1', 2, 'Test Threads', '#46376.5', 'Email', 'The logo on the box is wrong'), 'saved | Saved <time> | severity=medium, status=open',
          'complete: saved; a date Google keeps as a number is a date, capitals are taken, and what the panel filled in goes back');
select is((select b.slug || ' ' || to_char(i.raised_on at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') || ' ' || i.channel || ' ' || i.severity || ' ' || i.status || ' ' || (i.due_at is not null) || ' ' || right(i.created_by::text, 2)
           from public.client_issues i join public.brands b on b.id = i.brand_id where i.id = pg_temp.rec('issues', 'k1')), 'test-threads 2026-12-20 12:00 email medium open true 02',
          'the record is the panel''s own: its due time is worked out, and it was logged by the person of the sheet');
select is((select a.action || ' ' || right(a.actor_id::text, 2) || ' ' || a.source from public.audit_log a where a.table_name = 'client_issues' and a.record_id = pg_temp.rec('issues', 'k1')),
          'insert 02 Google Sheet "Team issues", tab client_issues', 'the audit log names the sheet as the source');
select is(pg_temp.written('issues', 'k1'), 1, 'the run says that it wrote what it owed');
select is(pg_temp.row('issues', 'k1', 2, 'Test Threads', '#46376.5', 'Email', 'The logo on the box is wrong', 'medium', null, null, 'open'), 'nothing new', 'reading back our own writing changes nothing: no loop');
select is(pg_temp.outbox('issues'), 'nothing', 'and there is nothing to write');
select is(pg_temp.row('issues', 'k1', 2, 'Test Threads', '#46376.5', 'Email', 'The logo on the box is wrong', 'critical', 'harish.test@kigantoglobal.test', null, 'open'), 'saved | Saved <time>', 'severity and owner are changed in the sheet');
select is((select i.severity || ' ' || right(i.owner_id::text, 2) from public.client_issues i where i.id = pg_temp.rec('issues', 'k1')), 'critical 08', 'and in the panel');
select is((select count(*)::int from public.notifications n where n.kind = 'issue_assigned' and n.recipient_id = pg_temp.p(8) and n.link_query = 'issue=' || pg_temp.rec('issues', 'k1')), 1, 'the owner is told at once, as when it is done in the panel');
select is(pg_temp.row('issues', 'k1', 2, 'Test Threads', '#46376.5', 'Email', 'The logo on the box is wrong', 'urgent!', 'harish.test@kigantoglobal.test', null, 'open'),
          'refused | Not saved: severity: must be one of: critical, high, medium, low', 'a wrong word is refused in words');
select is((select severity::text from public.client_issues i where i.id = pg_temp.rec('issues', 'k1')), 'critical', 'and the record keeps what it had');
select is(pg_temp.row('issues', 'k1', 2, 'Test Threads', '#46376.5', 'Email', 'The logo on the box is wrong', 'critical', 'harish.test@kigantoglobal.test', null, 'resolved', '#46376.75', '#46377.25'), 'saved | Saved <time>', 'resolved in the sheet, with its times');
select is((select status || ' ' || to_char(responded_at at time zone 'Asia/Kolkata', 'DD HH24:MI') || ' ' || to_char(resolved_at at time zone 'Asia/Kolkata', 'DD HH24:MI') from public.client_issues i where i.id = pg_temp.rec('issues', 'k1')),
          'resolved 20 18:00 21 06:00', 'the panel''s own step was made');

-- The alert, at once (P5 live): somebody types an issue into the sheet of the Business Head, and the Business Head is told.
select is(pg_temp.row('issues', 'k9', 20, 'test-threads', to_char(now() at time zone 'Asia/Kolkata' - interval '10 minutes', 'YYYY-MM-DD HH24:MI'), 'call', 'The reel shows the wrong price', 'high', 'harish.test@kigantoglobal.test', null, 'open'), 'saved | Saved <time>', 'an issue of just now');
select is((select string_agg(distinct m.tbl, ',' order by m.tbl) from private.live_marks m where m.tbl in ('client_issues', 'sheet_rows')), 'client_issues,sheet_rows', 'its table is marked, so the alert rules run within seconds');
do $$ begin perform private.live_tick(now() + interval '6 seconds'); end $$;
select is((select a.state || ' ' || right(a.owner_id::text, 2) || ' ' || a.severity from public.alerts a where a.dedupe_key = 'client_issue_raised:' || pg_temp.rec('issues', 'k9')), 'open 08 high', 'the alert is there');
select is((select string_agg(right(n.recipient_id::text, 2), ',' order by n.recipient_id) from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = 'client_issue_raised:' || pg_temp.rec('issues', 'k9')), '01,02', 'the Founder and the Business Head are told, though the sheet writes in the name of the Business Head');

-- ---------------------------------------------------------------- C. both sides
select is(pg_temp.row('issues', 'k2', 3, 'demo-foods', '2026-12-21 09:30', 'call', 'Late post', 'low'), 'saved | Saved <time> | status=open', 'a second issue');
select is(pg_temp.written('issues', 'k2'), 1, 'written');
update public.sheet_rows set panel_at = now() - interval '1 hour' where row_key = 'k2';
select is(pg_temp.act(8, format('update public.client_issues set summary = ''Late post on Friday'', severity = ''high'' where id = %L returning severity', pg_temp.rec('issues', 'k2'))), 'high', 'the Account Manager changes it in the panel');
select is(pg_temp.outbox('issues'), 'k2: severity=high, summary=Late post on Friday', 'the change goes to the sheet');
select is(pg_temp.row('issues', 'k2', 3, 'demo-foods', '2026-12-21 09:30', 'meeting', 'Late post again', 'low', null, null, 'open'),
          'saved | Saved <time>. Kept what the panel has for summary, which was changed there too | severity=high, summary=Late post on Friday',
          'changed on both sides before it got there: the channel is taken, the same cell keeps the panel''s value, and the row says so');
select is((select channel || ' ' || summary || ' ' || severity from public.client_issues i where i.id = pg_temp.rec('issues', 'k2')), 'meeting Late post on Friday high', 'an old value of the sheet overwrote nothing');
select is(pg_temp.written('issues', 'k2'), 1, 'written');
select is(pg_temp.row('issues', 'k2', 3, 'demo-foods', '2026-12-21 09:30', 'meeting', 'Late post on Friday', 'high', null, null, 'open'), 'nothing new', 'both say the same now');
select is(pg_temp.row('issues', 'k2', 3, 'demo-foods', '2026-12-21 09:30', 'meeting', 'Late post on Friday evening', 'high', null, null, 'open'), 'saved | Saved <time>', 'a change after that is the sheet''s, and is taken');

-- ---------------------------------------------------------------- D. rows that go, wait, are copied
select pg_temp.run(format($$select public.sheet_rows_here(%L, '{"k1": 2}')$$, id)) from pg_temp.tabs where name = 'issues';
select pg_temp.run(format($$select public.sheet_tab_done(%L, 'h1', true)$$, id)) from pg_temp.tabs where name = 'issues';
select is((select status || ' ' || (gone_at is not null) from public.sheet_rows where row_key = 'k2'), 'gone true', 'a row deleted in the sheet is marked');
select is((select status::text from public.client_issues i where i.id = pg_temp.rec('issues', 'k2')), 'open', 'its record stays as it is (G-02)');
select is(pg_temp.row('issues', 'k2', 5, 'demo-foods', '2026-12-21 09:30', 'meeting', 'Late post on Friday evening', 'high', null, null, 'open'), 'saved | Saved <time>', 'the deletion undone: the same record again');
select is(pg_temp.row('issues', 'k2', 5, null, null, null, null), 'gone | ', 'every cell emptied is a row gone, not a record emptied');
select is(pg_temp.row('issues', 'k3', 6, 'new-client', '2026-12-21', 'call', 'First question'), 'waiting | Waiting: brand_slug: no brand has this slug, or you may not see it; check it against the sheet of brands. It is tried again by itself.', 'a row that comes before its brand waits');
select is(pg_temp.act(2, format($$insert into public.brands (slug, name, kind, status, account_manager_id) values ('new-client', 'New client', 'client', 'onboarding', %L) returning slug$$, pg_temp.p(8))), 'new-client', 'the brand arrives');
select is(pg_temp.row('issues', 'k3', 6, 'new-client', '2026-12-21', 'call', 'First question'), 'saved | Saved <time> | severity=medium, status=open', 'and the row is saved without anybody touching it');
select is(pg_temp.row('issues', 'k4', 7, 'demo-foods', '2026-12-21', 'call', 'His card is 4111 1111 1111 1111'), 'refused | Not saved: summary: looks like a card number; never write one in a sheet', 'card numbers are refused');
select is(pg_temp.row('issues', 'k5', 8, 'demo-foods', '2026-12-21', 'call', 'Password: hunter2'), 'refused | Not saved: summary: looks like a password or a code; never write one in a sheet', 'and passwords');
select is(pg_temp.row('issues', 'k6', 9, 'demo-foods', '2099-01-01', 'call', 'From the future'), 'refused | Not saved: The client cannot have raised it in the future', 'the panel''s guards speak through the sheet');

-- ---------------------------------------------------------------- E. tasks; no daily updates
select pg_temp.live('tasks', 'tasks', 9, '{key,title,brand_slug,department_code,assignee_work_email,due_at,priority,effort,status,deliverable_url,blocked_reason,blocked_needed_from}');
select matches(pg_temp.row('tasks', 't1', 2, null, 'Edit the reel', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '#46395'), '^saved \| Saved <time> \| effort=s, key=KG-[0-9]+, priority=normal, status=assigned$', 'a task of the Team Lead''s sheet gets its key');
select is((select right(assigned_by::text, 2) || right(assignee_id::text, 2) || to_char(due_at at time zone 'Asia/Kolkata', ' DD Mon HH24:MI') from public.tasks where id = pg_temp.rec('tasks', 't1')), '0910 08 Jan 23:59', 'a day without a time is due by its end');
select is((select count(*)::int from public.notifications n where n.kind = 'task_assigned' and n.recipient_id = pg_temp.p(10)), 1, 'the assignee is told');
select is(pg_temp.row('tasks', 't2', 3, null, 'Pay the invoice', null, 'finance', 'meera.test@kigantoglobal.test', '#46395'), 'refused | Not saved: the person this sheet acts for may not write this in the panel', 'a Team Lead''s sheet writes no more than the Team Lead');
select is(pg_temp.written('tasks', 't1'), 1, 'written');
select matches(pg_temp.row('tasks', 't1', 2, 'KG-1', 'Edit the reel', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '#46395', 'normal', 's', 'blocked', null, 'No footage', 'isha.test@kigantoglobal.test'), '^saved \| Saved <time> \| key=KG-[0-9]+$', 'blocked with its reason; a key typed over comes back');
select is((select status || ' ' || blocked_reason from public.tasks where id = pg_temp.rec('tasks', 't1')), 'blocked No footage', 'the step was made');
select is(pg_temp.row('tasks', 't1', 2, 'KG-1', 'Edit the reel', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '#46395', 'normal', 's', 'approved', null, 'No footage', 'isha.test@kigantoglobal.test'),
          'refused | Not saved: a task is approved or sent back for changes only after it is submitted', 'no step is skipped');

create temp table updates_before as select count(*) as n from public.daily_updates;
select is(pg_temp.act(2, format('select public.sheet_tab_set(%L, ''daily_updates'', %L)', (pg_temp.tab(7)).id, pg_temp.p(2))),
          '22023 Daily updates are written in the panel: everybody writes their own, under Daily update. This tab is not read.', 'a tab cannot be chosen for daily updates');
insert into public.sheet_files (id, file_id, title, status, connected_by) values ('fd000000-0000-4000-8000-000000000001', 'file-updates-0000000000', 'Updates', 'connected', pg_temp.p(1));
select pg_temp.run($$select public.sheet_looked('fd000000-0000-4000-8000-000000000001', 'Updates', null, '[{"gid": 1, "title": "Guide", "header": []}, {"gid": 2, "title": "Headings", "header": ["Sheet"]}, {"gid": 12, "title": "Daily Updates", "header": ["person_work_email", "work_date", "completed"]}]')$$);
select is((select b.status || ' ' || coalesce(b.kind, 'no kind') || ' ' || (b.notes ->> 'problem') from public.sheet_tabs b where b.file_id = 'fd000000-0000-4000-8000-000000000001'),
          'found no kind Daily updates are written in the panel: everybody writes their own, under Daily update. This tab is not read.', 'a tab named like it says so in plain words');
-- Made by hand, past every check of the page: still nothing is written.
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at)
values ('bd000000-0000-4000-8000-000000000001', 'fd000000-0000-4000-8000-000000000001', 0, 'daily_updates', 'daily_updates', pg_temp.p(9), 'team_lead', 'live', now());
select is(pg_temp.run($$select public.sheet_rows_take('bd000000-0000-4000-8000-000000000001', '{person_work_email,work_date,completed,no_blocker,next_step}',
  '[{"id": "u1", "n": 2, "hash": "h", "v": ["jai.test@kigantoglobal.test", "2026-06-01", "Two reels", "yes", "More"]}]')$$) ->> 'stopped', 'true', 'a tab made by hand is not taken');
select is(pg_temp.run($$select public.sheet_outbox('bd000000-0000-4000-8000-000000000001', '{person_work_email,work_date,completed}')$$), '[]'::jsonb, 'and nothing of an update goes into it');
select is((select count(*) from public.daily_updates) - (select n from updates_before), 0::bigint, 'no update came in');

-- ---------------------------------------------------------------- F. what stops a tab
create function pg_temp.begun(p_name text, p_header text[]) returns text language sql as $$
  select (pg_temp.run(format('select public.sheet_tab_begin(%L, %L)', t.id, p_header)) ->> 'ok') || coalesce(' | ' || b.stopped_for, '')
  from pg_temp.tabs t join lateral (select x.* from public.sheet_tabs x where x.id = t.id) b on true where t.name = p_name;
$$;
select is(pg_temp.begun('tasks', '{status,title,key,brand_slug,department_code,assignee_work_email,due_at,priority,effort,deliverable_url,blocked_reason,blocked_needed_from,New one}'), 'true', 'columns in another order and one more: read by their names');
select is(pg_temp.begun('tasks', '{title,key,brand_slug,department_code,assignee_work_email,due_at,priority,effort,State,deliverable_url,blocked_reason,blocked_needed_from}'), 'false', 'a heading that is gone stops the tab: its cells are not taken for empty ones');
select is((select b.status || ' ' || b.stopped_for from public.sheet_tabs b join pg_temp.tabs t on t.id = b.id where t.name = 'tasks'),
          'stopped The heading "status" is gone from the first row, or was renamed. Put it back as it was.', 'and says which');
select is(pg_temp.row('tasks', 't9', 9, null, 'x'), 'stopped', 'nothing more is taken from it');
select is((select string_agg(detail, '') from alerts.rule_work_sheet_sync_failed(now())), 'One tab (tasks) is not read any more. The page Google Sheets says why, and what to do.', 'and the Portal Admin gets an alert');
select is(pg_temp.act(9, format('select public.sheet_tab_stop(%L)', 'bd000000-0000-4000-8000-000000000001'::uuid)), 'ok', 'whoever a tab acts for can stop it');
select is(pg_temp.act(9, 'select (select count(*) from public.sheet_files) || ''/'' || (select count(*) from public.sheet_rows)'), '2/2', 'and reads their own sheets and rows only');
select pg_temp.live('role', 'client_issues', 8, '{brand_slug,raised_on,channel,summary}');
update public.sheet_files set next_look_at = now() - interval '1 minute' where file_id like 'file-role%';
update public.people set role = 'employee' where id = pg_temp.p(8);
select is(pg_temp.run('select public.sheet_claim(1)') #> '{0,tabs}', '[]'::jsonb, 'their role changed: the tab is not handed out');
select is((select b.status || ' ' || left(b.stopped_for, 45) from public.sheet_tabs b join pg_temp.tabs t on t.id = b.id where t.name = 'role'), 'stopped The person this tab acts for has another role', 'it stopped, and says why');
update public.people set role = 'account_manager' where id = pg_temp.p(8);
select is(private.sheet_shared_wrong('{"people": [{"email": "kavya.test@kigantoglobal.test", "role": "owner"}, {"email": "panel@fixture-project.iam.gserviceaccount.com", "role": "writer"}]}', 'people_private'), null, 'private details shared with HR and the panel only: fine');
select matches(private.sheet_shared_wrong('{"people": [{"email": "kavya.test@kigantoglobal.test", "role": "owner"}, {"email": "isha.test@kigantoglobal.test", "role": "reader"}]}', 'people_private'), 'shared with isha.test@kigantoglobal.test. It may be shared with HR only', 'with a Team Lead too: refused, and named');
select matches(private.sheet_shared_wrong('{"people": [], "domain": "reader"}', 'people_costs'), 'open to the whole company', 'or with the whole company');
select matches(private.sheet_shared_wrong(null, 'people_costs'), 'Google does not say who can open the sheet', 'or when nobody can know');
select matches(private.sheet_shared_wrong('{"people": [], "anyone": "writer"}', 'tasks'), 'Everybody who has the link can write', 'no kind is taken from a sheet that the whole world can write in');
select is(private.sheet_shared_wrong('{"people": [], "anyone": "reader"}', 'tasks'), null, 'one the world can read is the owner''s own business');

-- ---------------------------------------------------------------- G. the run
update public.sheet_files set busy_until = null, next_look_at = now() - interval '1 minute';
select is(jsonb_array_length(pg_temp.run('select public.sheet_claim(50)')), (select count(*)::int from public.sheet_files where status <> 'off'), 'every file that is due is handed out');
select is(pg_temp.run('select public.sheet_claim(50)'), '[]'::jsonb, 'once: another run finds nothing');
create function pg_temp.f(p_name text) returns uuid language sql as $$ select b.file_id from public.sheet_tabs b join pg_temp.tabs t on t.id = b.id where t.name = p_name; $$;
select is(pg_temp.run(format('select public.sheet_file_done(%L, null, true)', pg_temp.f('issues'))) , '"false"'::jsonb, 'a file is let go');
select is((select extract(epoch from next_look_at - now())::int < 20 from public.sheet_files where id = pg_temp.f('issues')), true, 'a sheet that is being written in is read again within seconds');
select pg_temp.run(format('select public.sheet_watched(%L, ''c0000000-0000-4000-8000-000000000001'', now() + interval ''1 day'')', pg_temp.f('issues')));
select is(pg_temp.run($$select public.sheet_touched('c0000000-0000-4000-8000-000000000001', 'guess')$$), '"false"'::jsonb, 'a notice without the right token does nothing');
select is(pg_temp.run(format('select public.sheet_touched(%L, %L)', 'c0000000-0000-4000-8000-000000000001', private.sheet_channel_token('c0000000-0000-4000-8000-000000000001'))), '"true"'::jsonb, 'Google''s own is taken');
select is((select touched_at is not null and next_look_at <= now() from public.sheet_files where id = pg_temp.f('issues')), true, 'and makes the sheet due now');
select pg_temp.run(format('select public.sheet_file_done(%L, ''http_403'', false)', pg_temp.f('issues'))) from generate_series(1, 3);
select is((select status || ' ' || fails || ' ' || error from public.sheet_files where id = pg_temp.f('issues')), 'failed 3 http_403', 'three failed looks in a row');
select is((select count(*)::int from alerts.rule_work_sheet_sync_failed(now()) where dedupe_key like '%file%'), 1, 'raise the alert');
select pg_temp.run(format('select public.sheet_file_done(%L, ''Forbidden: asha.test@x'', false)', pg_temp.f('issues')));
select is((select error from public.sheet_files where id = pg_temp.f('issues')), 'unspecified_error', 'a provider''s own text is never kept');
select pg_temp.run($$select public.sheet_run_note('{"rows_in": 3, "rows_upserted": 2, "rows_failed": 1, "targets_total": 1, "targets_failed": 0}', null)$$);
select pg_temp.run($$select public.sheet_run_note('{"rows_in": 0}', null)$$) from generate_series(1, 5);
select is((select count(*) || ' ' || min(status::text) || ' ' || sum(rows_upserted) from public.sync_runs where job = 'sheets.live'), '1 ok 2', 'sync_runs says what was read, and not every empty minute');
select is((select status::text from public.integration_connections where provider = 'google_sheets'), 'connected', 'and the connection is healthy');
select is((select count(*)::int from alerts.rule_work_sheet_rows_invalid(now()) where owner_id = pg_temp.p(2)), 0, 'rows refused a moment ago raise nothing');
update public.sheet_rows set since = now() - interval '20 minutes' where status = 'refused';
select is((select detail from alerts.rule_work_sheet_rows_invalid(now()) where owner_id = pg_temp.p(2)), '3 rows of the sheet of client issues wait or are refused. The last column of the sheet says why.', 'after a quarter of an hour the person of the sheet is told');

-- ---------------------------------------------------------------- the lists, and what people know instead of an id
create function pg_temp.lists(p_name text) returns jsonb language sql as $$ select pg_temp.run(format('select public.sheet_lists(%L)', t.id)) from pg_temp.tabs t where t.name = p_name; $$;
select pg_temp.live('lists', 'client_issues', 8, '{brand_slug,raised_on,channel,summary}');
select is(pg_temp.lists('lists') #> '{lists,severity}', '["critical", "high", "medium", "low"]'::jsonb, 'fixed choices are a list');
select is((pg_temp.lists('lists') #> '{lists,owner_work_email}') ? 'jai.test@kigantoglobal.test', true, 'people by their address');
insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, employment_status, manager_id)
select 'other.am@kigantoglobal.test', 'Other Am', 'Other Am', 'account_manager', p.unit_id, p.department_id, 'active', p.manager_id from public.people p where p.id = pg_temp.p(8);
insert into public.brands (slug, name, kind, status, account_manager_id) select 'not-harish', 'Not of Harish', 'client', 'active', p.id from public.people p where p.work_email = 'other.am@kigantoglobal.test';
select is((pg_temp.lists('lists') #> '{lists,brand_slug}') ? 'not-harish', pg_temp.act(8, 'select exists (select 1 from public.brands where slug = ''not-harish'')') = 'true', 'a brand is listed only when the person of the sheet sees it');
select is((select pg_temp.lists('lists') -> 'same'), 'false'::jsonb, 'they are not in the sheet yet');
select pg_temp.run(format('select public.sheet_listed(%L, %L)', t.id, pg_temp.lists('lists') ->> 'hash')) from pg_temp.tabs t where t.name = 'lists';
select is((select pg_temp.lists('lists') -> 'same'), 'true'::jsonb, 'nor written twice');
select pg_temp.live('targets', 'kpi_targets', 1, '{kpi_code,scope_type,scope_id,period_type,target_value,effective_from}');
select is(pg_temp.row('targets', 'g1', 2, 'TL-02', 'person', 'isha.test@kigantoglobal.test', 'week', '91', date_trunc('week', now())::date::text), 'saved | Saved <time>', 'a target names a person by their address');
select is(pg_temp.row('targets', 'g2', 3, 'TL-02', 'unit', 'Agency', 'week', '91', date_trunc('week', now())::date::text), 'saved | Saved <time>', 'and a unit by its code');
select is((select count(*)::int from public.kpi_targets k where k.scope_id = pg_temp.p(9) and k.target_value = 91), 1, 'the id is behind it');
select is(pg_temp.row('targets', 'g3', 4, 'TL-02', 'company', 'agency', 'week', '91', '2027-01-04'), 'refused | Not saved: scope_id: leave the cell empty: a target for a role or the company names nobody', 'the company needs none');
select is(pg_temp.row('targets', 'g4', 5, 'TL-02', 'department', 'nowhere', 'week', '91', '2027-01-04') ~ '^waiting', true, 'an unknown code waits');
insert into public.social_accounts (brand_id, platform, handle) select id, 'instagram', '@not.harish' from public.brands where slug = 'not-harish';
select is((select private.import_ref('public.social_accounts'::regclass, 'id', 'id', false, x) = to_jsonb(s.id) from public.social_accounts s where s.handle = '@not.harish'), true, 'a page as ' || x)
from unnest('{not.harish,@Not.Harish,instagram:not.harish,not-harish:instagram}'::text[]) x;
select is((select private.import_scope(pg_temp.p(9)::text, 'person')), to_jsonb(pg_temp.p(9)), 'an id still works');

-- ---------------------------------------------------------------- H. every kind
select is((select string_agg(k.kind || '.' || c.header || ': ' || coalesce(c.problem, c.part), ', ') from public.sheet_kinds() k
           cross join lateral private.sheet_columns(k.kind, k.columns || k.extras || k.shown) c where c.problem is not null or c.part = 'unused'), null, 'every heading of every kind fills a column');
select is((select array_agg(k.kind order by k.kind) from public.sheet_kinds() k), (select array_agg(x order by x) from (select unnest(public.import_sheets()) x except select unnest('{delegations,allowed_email_domains}'::text[]) union select 'blockers') z),
          'the kinds of the imports but two that give rights, and blockers');
select is((select count(*)::int from public.sheet_kinds() k where jsonb_array_length(private.sheet_layout(k.kind)) is distinct from cardinality(k.columns || k.extras || k.shown) - cardinality(k.apart)), 0, 'and each can be laid out');
select pg_temp.live('brands', 'brands', 1, '{slug,name,kind,status,notes}', true);
update public.brands set notes = null where slug = 'test-threads';
select is(pg_temp.row('brands', 'b1', 2, 'test-threads', (select name from public.brands where slug = 'test-threads'), 'client', 'active', 'Met in Pune'), 'saved | Saved <time>', 'a brand that is there already is found by its slug');
select is((select count(*) || ' ' || max(notes) from public.brands where slug = 'test-threads'), '1 Met in Pune', 'not doubled, and what the panel did not know is filled in');
select is(pg_temp.row('brands', 'b2', 3, 'test-threads', 'Again', 'client', 'active'), 'refused | Not saved: the same record is in row 2 already; keep one of the two', 'the same brand twice in one sheet');
select pg_temp.live('blockers', 'blockers', 9, '{task_key,brand_slug,impact,needed_from_work_email,required_by,severity,status}');
select matches(pg_temp.row('blockers', 'x1', 2, (select key from public.tasks where id = pg_temp.rec('tasks', 't1')), 'test-threads', 'The reel waits', 'harish.test@kigantoglobal.test', '2027-01-05', 'high'), '^saved', 'a blocker, by the key of its task');
select is((select right(raised_by::text, 2) || ' ' || severity || ' ' || status from public.blockers where id = pg_temp.rec('blockers', 'x1')), '09 high open', 'raised by the person of the sheet');
select pg_temp.live('people', 'people', 11, '{work_email,full_name,display_name,role,unit_code,department_code,manager_work_email,designation,employment_status,joined_on}', true);
select matches(pg_temp.row('people', 'p1', 2, 'new.joiner@kigantoglobal.test', 'New Joiner', 'New', 'Employee', 'agency', 'social_media', 'isha.test@kigantoglobal.test', 'Editor', 'active', '2026-12-01'), '^saved', 'a person, through HR''s sheet');
update public.sheet_tabs set status = 'live' where id = (select id from pg_temp.tabs where name = 'people');
select is(pg_temp.written('people', 'p1') >= 0, true, 'written');
select matches(pg_temp.row('people', 'p1', 2, 'new.joiner@kigantoglobal.test', 'New Joiner', 'New', 'Team Lead', 'agency', 'social_media', 'isha.test@kigantoglobal.test', 'Editor', 'active', '2026-12-01'), '^refused \| Not saved: role: a role is changed in the panel only', 'nobody gives a role to somebody by typing it into a sheet');
select is((select role::text from public.people where work_email = 'new.joiner@kigantoglobal.test'), 'employee', 'and the role stays');
select matches(pg_temp.row('people', 'p2', 3, 'new.boss@kigantoglobal.test', 'New Boss', 'Boss', 'Finance', 'shared', 'finance', 'bharat.test@kigantoglobal.test', 'Boss', 'active', '2026-12-01'), '^refused \| Not saved: role: this role is given in the panel only', 'nor comes a new person with a powerful one, once the sheet is live');
select pg_temp.live('costs', 'people_costs', 9, '{person_work_email,monthly_cost_inr,effective_from}');
select matches(pg_temp.row('costs', 'c1', 2, 'jai.test@kigantoglobal.test', '50000', '2026-12-01'), '^(refused|waiting)', 'staff costs never through the sheet of a Team Lead');
select is((select count(*)::int from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = 'costs' and r.record_id is not null), 0, 'nothing of it is kept');

select * from finish();
rollback;
