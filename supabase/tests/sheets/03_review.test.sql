-- P5 sheets: what the independent review of 28 December 2026 tried (orchestration/reports/P5-SHEETS-review.md). Each of these
-- went wrong before. The function sync-sheets is played by calling what it calls, as the service role; rolled back.
begin;
select plan(106);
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

create function pg_temp.words(p_name text) returns text language sql as $$ select string_agg(r.row_key || ' ' || r.status || case when r.held then ' held' else '' end, ', ' order by r.row_key) from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = p_name; $$;

-- ---------------------------------------------------------------- S-1: rows that lose their id, or cells that move without it
select pg_temp.live('issues', 'client_issues', 1, '{brand_slug,raised_on,channel,summary,severity,mine}');
select matches(pg_temp.row('issues', 'a1', 2, 'test-threads', '2026-12-20', 'email', 'Logo wrong', 'low'), '^saved', 'an issue');
select is(pg_temp.rec('issues', 'a1') is not null, true, 'an issue is saved');
select is(pg_temp.row('issues', 'a1', 2, null, null, null, null, null), 'gone | ', 'its cells are cut');
select matches(pg_temp.row('issues', 'a2', 10, 'test-threads', '2026-12-20', 'email', 'Logo wrong', 'low'), '^saved', 'and pasted lower down, with a new id');
select is((select count(*)::int from public.client_issues where summary = 'Logo wrong'), 1, 'still one issue');
select is(pg_temp.rec('issues', 'a2'), pg_temp.rec('issues', 'a1'), 'the same one');
select is(pg_temp.row('issues', 'a3', 11, 'test-threads', '2026-12-20', 'email', 'Logo wrong', 'low'), 'refused | Not saved: the same as row 10 in every cell. Change what is different, or take one of the two rows away', 'a copy that says the same makes no second record');
select matches(pg_temp.row('issues', 'a3', 11, 'test-threads', '2026-12-20', 'email', 'Colour wrong', 'low'), '^saved', 'once it says something else it does');
select is(pg_temp.run(format($$select public.sheet_rows_match(%L, '{brand_slug,raised_on,channel,summary,severity,mine}', '[{"n": 30, "v": ["test-threads", "2026-12-20", "email", "Colour wrong", "low", "a note of my own"]}, {"n": 31, "v": ["test-threads", "2026-12-20", "email", "Never seen", "low"]}]', '{a2}')$$, (select id from pg_temp.tabs where name = 'issues'))),
          '{"30": "a3"}'::jsonb, 'a row without an id is known by its cells, whatever stands in a column of one''s own; a new one is not');

select pg_temp.live('tasks', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
select matches(pg_temp.row('tasks', 'a', 2, 'Task one', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'), '^saved', 'task one');
select matches(pg_temp.row('tasks', 'b', 3, 'Task two', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'), '^saved', 'task two');
select matches(pg_temp.row('tasks', 'c', 4, 'Task three', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^saved', 'task three');
select matches(pg_temp.row('tasks', 'a', 2, 'Task two', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'), '^refused \| Not saved: the cells of this row are those of row 3, but its hidden number did not move with them. Nothing was changed', 'sorted without the hidden column: row a does not become task two');
select matches(pg_temp.row('tasks', 'b', 3, 'Task one', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'), '^refused .*Nothing was changed', 'nor row b task one');
select matches(pg_temp.row('tasks', 'c', 4, 'Task three, changed', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^refused .*other rows were moved without their hidden number', 'while that is so, no changed row is taken');
select is((select string_agg(k.title, ', ' order by r.row_key) from public.tasks k join public.sheet_rows r on r.record_id = k.id join pg_temp.tabs t on t.id = r.tab_id where t.name = 'tasks'), 'Task one, Task two, Task three', 'every task keeps its text');
update public.tasks set title = 'Task one, by the panel' where id = pg_temp.rec('tasks', 'a');
select is(pg_temp.outbox('tasks'), 'nothing', 'and nothing is written into such a row either');
select matches(pg_temp.row('tasks', 'a', 2, 'Task one', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'), '^saved', 'undone: good again');
select matches(pg_temp.row('tasks', 'b', 3, 'Task two', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'), '^saved', 'both');
select matches(pg_temp.row('tasks', 'c', 4, 'Task three, changed', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^saved', 'and the change that waited is taken');

insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total) select id, 'tax_invoice', 'REV-1', 'sent', current_date - 5, current_date + 5, 100000, 18000, 118000 from public.brands where slug = 'test-threads';
select pg_temp.live('money', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
create function pg_temp.paid() returns text language sql as $$ select count(*) || ' ' || coalesce(sum(p.amount), 0) from public.payments p join public.invoices i on i.id = p.invoice_id where i.number = 'REV-1' and p.cancelled_at is null; $$;
select matches(pg_temp.row('money', 'p1', 2, 'test-threads', 'REV-1', '500', '2026-12-20'), '^saved', 'a payment without a reference');
select matches(pg_temp.row('money', 'p2', 3, 'test-threads', 'REV-1', '500', '2026-12-20'), '^refused .*the same as row 2 in every cell', 'its id lost, or a copy: not counted twice');
select is(pg_temp.paid(), '1 50000', 'one payment');
insert into public.payments (invoice_id, amount, received_on) select id, 20000, '2026-12-21' from public.invoices where number = 'REV-1';
select matches(pg_temp.row('money', 'p3', 4, 'test-threads', 'REV-1', '200', '2026-12-21'), 'a payment of the same amount on the same day is in the panel already. Is it this one\?', 'one that looks like a payment of the panel is not guessed');
select is(left(pg_temp.act(13, format('select public.sheet_row_answer(%L, ''other'')', (select r.id from public.sheet_rows r where r.row_key = 'p3'))), 5), '42501', 'nor answered by somebody else');
select is(pg_temp.act(1, format('select public.sheet_row_answer(%L, ''same'')', (select r.id from public.sheet_rows r where r.row_key = 'p3'))), 'ok', 'the person of the tab says that it is the same');
select matches(pg_temp.row('money', 'p3', 4, 'test-threads', 'REV-1', '200', '2026-12-21'), '^saved', 'then the row stands for it');
select is(pg_temp.paid(), '2 70000', 'and nothing is added');
insert into public.payments (invoice_id, amount, received_on) select id, 1000, '2026-12-22' from public.invoices where number = 'REV-1';
select matches(pg_temp.row('money', 'p4', 5, 'test-threads', 'REV-1', '10', '2026-12-22'), '^refused', 'asked again for another');
select is(pg_temp.act(1, format('select public.sheet_row_answer(%L, ''other'')', (select r.id from public.sheet_rows r where r.row_key = 'p4'))), 'ok', 'this one is a second one');
select matches(pg_temp.row('money', 'p4', 5, 'test-threads', 'REV-1', '10', '2026-12-22'), '^saved', 'and is saved');
select is(pg_temp.paid(), '4 72000', 'as a payment of its own');

-- ---------------------------------------------------------------- S-2: one run at a time
select is((select count(*)::int from pg_locks where locktype = 'advisory' and classid = (hashtext('sheet_rows_take')::bigint & 4294967295)::oid and granted) > 0, true, 'a tab is locked while its rows are taken');
update public.sheet_files set run_id = 'e1000000-0000-4000-8000-000000000001', busy_until = now() + interval '1 minute' where title = 'Team issues';
create function pg_temp.take_as(p_run text) returns text language sql as $$
  select pg_temp.run(format($q$select public.sheet_rows_take(%L, '{brand_slug,raised_on,channel,summary}', '[{"id": "late", "n": 40, "hash": "h", "v": ["test-threads", "2026-12-20", "call", "From the late run"]}]', false, %L)$q$, (select id from pg_temp.tabs where name = 'issues'), p_run)) ->> 'stopped'; $$;
select is(pg_temp.take_as('e1000000-0000-4000-8000-000000000002'), 'true', 'a run whose turn went to another writes nothing');
update public.sheet_files set busy_until = now() - interval '1 second' where title = 'Team issues';
select is(pg_temp.take_as('e1000000-0000-4000-8000-000000000001'), 'true', 'nor one whose turn is over');
select is((select count(*)::int from public.client_issues where summary = 'From the late run'), 0, 'nothing of it is there');
update public.sheet_files set busy_until = now() + interval '1 minute' where title = 'Team issues';
select pg_temp.run(format('select public.sheet_file_done(%L, null, false, %L)', f.id, 'e1000000-0000-4000-8000-000000000002')) from public.sheet_files f where title = 'Team issues';
select is((select busy_until is not null from public.sheet_files where title = 'Team issues'), true, 'nor does it end the turn of the other');
select is(pg_temp.take_as('e1000000-0000-4000-8000-000000000001'), null, 'the one whose turn it is goes on');

-- ---------------------------------------------------------------- S-3: leading roles only when named and confirmed
insert into public.sheet_files (id, file_id, title, status, connected_by) values ('fe000000-0000-4000-8000-000000000001', 'file-people-check-00000', 'People', 'connected', pg_temp.p(1));
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, status) values ('be000000-0000-4000-8000-000000000001', 'fe000000-0000-4000-8000-000000000001', 0, 'people', 'people', pg_temp.p(1), 'checking');
insert into pg_temp.tabs values ('staff', 'be000000-0000-4000-8000-000000000001', '{work_email,full_name,role,unit_code,department_code,manager_work_email,employment_status}');
select pg_temp.run($$select public.sheet_tab_checked('be000000-0000-4000-8000-000000000001', '{"rows": 40, "checked": 20, "ok": 20, "problems": []}', '{work_email,full_name,role,unit_code}',
  '[{"n": 2, "v": ["plain@kigantoglobal.test", "Plain Person", "employee", "agency"]}, {"n": 35, "v": ["Shown.Hr@kigantoglobal.test", "Shown Hr", "HR", "shared"]}]')$$);
select is((select preview -> 'leaders' from public.sheet_tabs where id = 'be000000-0000-4000-8000-000000000001'), '[{"row": 35, "role": "hr", "name": "Shown Hr", "email": "shown.hr@kigantoglobal.test"}]'::jsonb, 'whoever would get a leading role is named, also below the first 20 rows');
select matches(pg_temp.act(1, $$select public.sheet_tab_start('be000000-0000-4000-8000-000000000001')$$), 'would get a leading role, or lead or manage others. Look at the list and confirm it first', 'it cannot be started past the list');
select is(pg_temp.act(1, format('select public.sheet_tab_start(%L, %L)', 'be000000-0000-4000-8000-000000000001', (select preview ->> 'leaders_key' from public.sheet_tabs where id = 'be000000-0000-4000-8000-000000000001'))), 'ok', 'confirmed');
select matches(pg_temp.row('staff', 's1', 35, 'shown.hr@kigantoglobal.test', 'Shown Hr', 'HR', 'shared', 'hr', 'bharat.test@kigantoglobal.test', 'active'), '^saved', 'the one who was named comes in');
select matches(pg_temp.row('staff', 's2', 36, 'evil.pa@kigantoglobal.test', 'Evil', 'portal_admin', 'shared', 'hr', 'bharat.test@kigantoglobal.test', 'active'), '^refused .*not among those named and confirmed', 'one who was added after the check does not');
select matches(pg_temp.row('staff', 's3', 37, 'shown.hr2@kigantoglobal.test', 'Shown', 'finance', 'shared', 'finance', 'bharat.test@kigantoglobal.test', 'active'), '^refused', 'nor somebody with another address');
select is((select count(*)::int from public.people where work_email in ('evil.pa@kigantoglobal.test', 'shown.hr2@kigantoglobal.test')), 0, 'nobody of them is there');

-- ---------------------------------------------------------------- S-4: no rights by typing
update public.sheet_tabs set status = 'live' where id = 'be000000-0000-4000-8000-000000000001';
do $$ begin perform pg_temp.written('staff', 's1'); end $$;
select matches(pg_temp.row('staff', 's1', 35, 'attacker@kigantoglobal.test', 'Shown Hr', 'HR', 'shared', 'hr', 'bharat.test@kigantoglobal.test', 'active'), '^refused .*the address somebody signs in with is changed in the panel only', 'nobody''s sign-in address changes through a sheet');
select is((select count(*)::int from public.people where work_email = 'attacker@kigantoglobal.test'), 0, 'it did not');
select is((select string_agg(k.kind, ',') from public.sheet_kinds() k where k.kind in ('delegations', 'allowed_email_domains', 'daily_updates')), null, 'delegations, sign-in domains and daily updates are no kinds');
select matches(private.sheet_not_live('Company', 'delegations'), 'set in the panel', 'and such a tab says so');
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at) values ('be000000-0000-4000-8000-000000000002', 'fe000000-0000-4000-8000-000000000001', 3, 'delegations', 'delegations', pg_temp.p(1), 'founder', 'live', now());
select is(pg_temp.run($$select public.sheet_rows_take('be000000-0000-4000-8000-000000000002', '{from_person_work_email,to_person_work_email,starts_on,ends_on,covers}', '[{"id": "d", "n": 2, "hash": "h", "v": ["asha.test@kigantoglobal.test", "jai.test@kigantoglobal.test", "2027-01-01", "2027-02-01", "approvals"]}]')$$) ->> 'stopped', 'true', 'not by a hand-made tab either');
select is('delegations' = any (public.import_sheets()) and 'allowed_email_domains' = any (public.import_sheets()), true, 'their files can still be loaded');

-- ---------------------------------------------------------------- S-6, S-8, S-9, S-11: what never may stand in a sheet
create function pg_temp.said(p_text text) returns text language sql as $$ select coalesce(private.sheet_forbidden('summary', p_text), 'taken'); $$;
select matches(pg_temp.row('issues', 's' || o, 50 + o::int, 'test-threads', '2026-12-20', 'call', x), '^refused .*never write one in a sheet', 'refused: secret ' || o)
from unnest(array['Login password: hunter2secret', 'PAN is ABCPE1234F', 'pan abcpe1234f', 'Card 4111111111111111', '#4111111111111111', 'Aadhaar 234123412346', 'HDFC0001234 a/c 50100123456789']) with ordinality u(x, o);
select matches(pg_temp.row('issues', 's9', 59, 'test-threads', null, 'call', 'Password: hunter3'), '^refused .*password', 'also in a row that is not complete');
select is((select count(*)::int from public.sheet_rows r where r.row_key ~ '^s[0-9]$' and (coalesce(r.seen::text, '') || coalesce(r.cells::text, '') || coalesce(r.message, '') || coalesce(r.panel::text, '')) ~* 'hunter|1234f|4111|50100123|234123412346'), 0, 'and nothing of it is kept');
select is((select count(*)::int from public.sheet_rows r where r.row_key ~ '^s[0-9]$' and r.seen ? 'summary'), 0, 'not even that cell');
select is(array[pg_temp.said('Call +91 90000 00001 or 919000000001'), pg_temp.said('Order 1234567890123456 is late'), pg_temp.said('27ABCPE1234F1Z5 is the GST number'), pg_temp.said('See facebook.com/4111111111111111'), pg_temp.said('Budget 125000 for 12 posts')], array['taken', 'taken', 'taken', 'taken', 'taken'], 'phones, order numbers, GST numbers, links and amounts are none of it');
select is((select string_agg(h, ', ') from unnest(array['A/C No', 'Card No.', 'Login', 'Credentials', 'UPI id', 'Bank details', 'IFSC']) h where not private.sheet_forbidden_heading(private.sheet_heading(h))), null, 'headings for secrets are known');
select is((select string_agg(h, ', ') from public.sheet_kinds() k, unnest(k.columns || k.extras || k.shown) h where private.sheet_forbidden_heading(h)), null, 'and none of ours is one');
select matches(pg_temp.row('issues', 'l1', 60, 'test-threads', '2026-12-20', 'call', 'Loading...'), '^waiting .*the sheet is still working it out', 'a formula that is still working is no text');

-- ---------------------------------------------------------------- S-10, S-12, L-1
select matches(private.sheet_shared_wrong('{"people": [], "domain": "writer"}', k), 'The whole company can write', k || ' not from a sheet the whole company writes in') from unnest('{people,payments,invoices,contracts}'::text[]) k;
select is(private.sheet_shared_wrong('{"people": [], "domain": "writer"}', 'tasks'), null, 'tasks may');
select is(private.sheet_share_note(null), 'Google does not say who can edit this sheet. Look under Share in the sheet yourself before you take it over.', 'the page says when nobody can know');
select is(private.sheet_share_note('{"people": [{"email": "asha.test@kigantoglobal.test", "role": "owner"}, {"email": "x@y.example", "role": "reader"}], "domain": "writer"}'), 'Can edit: the whole company, asha.test@kigantoglobal.test.', 'and else who can edit');
select pg_temp.run(format('select public.sheet_file_done(%L, ''rate_limited'', false)', f.id)) from public.sheet_files f, generate_series(1, 4) where title = 'Team tasks';
select is((select status || ' ' || fails from public.sheet_files where title = 'Team tasks'), 'connected 0', 'a sheet is not called broken because Google asked us to slow down');
update public.sheet_tabs set status = 'first', started_at = now(), preview = '{"rows": 238}' where id = 'be000000-0000-4000-8000-000000000001';
select is(private.live_file_loading(now()), true, 'while a big sheet is taken over the live alerts wait');
update public.sheet_tabs set preview = '{"rows": 12}' where id = 'be000000-0000-4000-8000-000000000001';
select is(private.live_file_loading(now()), false, 'a small one holds nobody up');
update public.sheet_tabs set status = 'live' where id = 'be000000-0000-4000-8000-000000000001';
select is(private.live_file_loading(now()), false, 'and then go on');

-- ---------------------------------------------------------------- the files are split by who may read their kinds
insert into public.sheet_files (id, file_id, title, status, connected_by) values ('fe000000-0000-4000-8000-000000000009', 'file-mixed-00000000000', 'Mixed', 'connected', pg_temp.p(1));
create function pg_temp.look(p_shared jsonb, p_tabs text) returns text language sql as $$
  select pg_temp.run(format('select public.sheet_looked(%L, ''Mixed'', %L, %L)', 'fe000000-0000-4000-8000-000000000009', p_shared, p_tabs));
  select coalesce((select share_warning from public.sheet_files where id = 'fe000000-0000-4000-8000-000000000009'), 'nothing'); $$;
select matches(pg_temp.look('{"people": [{"email": "asha.test@kigantoglobal.test", "role": "owner"}]}', '[{"gid": 1, "title": "tasks", "header": ["title", "brand_slug"]}, {"gid": 2, "title": "invoices", "header": ["brand_slug", "kind", "number"]}]'),
               '^invoices and the daily work of the team stand in one file.*Kiganto-money\.$', 'money beside the daily work is pointed out, also when only the Founder can open it');
select matches(pg_temp.look('{"people": [{"email": "jai.test@kigantoglobal.test", "role": "reader"}, {"email": "x@elsewhere.example", "role": "writer"}]}', '[{"gid": 2, "title": "invoices", "header": ["brand_slug", "kind", "number"]}]'),
               '^jai\.test@kigantoglobal\.test \(invoices\), x@elsewhere\.example \(invoices\) can open it, but may not read all of that in the panel', 'and whoever may not read it in the panel, a mere reader too');
select matches(pg_temp.look('{"people": [], "domain": "reader"}', '[{"gid": 2, "title": "invoices", "header": ["brand_slug", "kind", "number"]}]'), '^The whole company can open it', 'or the whole company');
insert into public.sheet_files (id, file_id, title, status, connected_by) values ('fe000000-0000-4000-8000-00000000000a', 'file-team-000000000000', 'Team', 'connected', pg_temp.p(1));
create function pg_temp.team(p_header text) returns text language sql as $$
  select pg_temp.run(format('select public.sheet_looked(%L, ''Team'', %L, %L)', 'fe000000-0000-4000-8000-00000000000a', '{"people": [], "domain": "writer"}', format('[{"gid": 1, "title": "tasks", "header": ["title"]}, {"gid": 2, "title": "projects", "header": [%s]}]', p_header)));
  select coalesce((select share_warning from public.sheet_files where id = 'fe000000-0000-4000-8000-00000000000a'), 'nothing'); $$;
select is(pg_temp.team('"brand_slug", "name"'), 'nothing', 'the file of the team may be open to the team');
select matches(pg_temp.team('"brand_slug", "name", "value_inr"'), '^projects and the daily work.*Kiganto-money', 'but not once somebody adds what a project is worth');
select is((select count(*)::int from jsonb_array_elements(private.sheet_layout('projects')) c where c ->> 'header' = 'value_inr'), 0, 'and a tab that the panel makes does not have it');
select pg_temp.live('team projects', 'projects', 1, '{brand_slug,unit_code,name,kind,owner_work_email,description}');
select pg_temp.live('priced projects', 'projects', 1, '{brand_slug,name,value_inr,description}');
select matches(pg_temp.row('team projects', 'p', 2, 'test-threads', 'agency', 'Winter launch', 'campaign', 'jai.test@kigantoglobal.test', 'As the team wrote it'), '^saved', 'a project of the team');
select matches(pg_temp.row('priced projects', 'q', 2, 'test-threads', 'winter launch ', '90000', null), '^saved', 'the same one among the money');
select is((select count(*) || ' ' || max(value) || ' ' || max(description) from public.projects where lower(btrim(name)) = 'winter launch'), '1 9000000 As the team wrote it', 'is one project, with its price, and nothing of the team is lost');

-- ---------------------------------------------------------------- who leads and who manages: the first take-over, then only the panel
insert into public.departments (id, unit_id, code, name, lead_person_id) select 'de000000-0000-4000-8000-000000000001', d.unit_id, 'boss_one', 'Boss one', null from public.departments d where d.code = 'social_media';
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, status) values
  ('be000000-0000-4000-8000-000000000011', 'fe000000-0000-4000-8000-000000000001', 11, 'departments', 'departments', pg_temp.p(1), 'checking');
insert into pg_temp.tabs values ('teams', 'be000000-0000-4000-8000-000000000011', '{unit_code,code,name,lead_person_work_email}');
select pg_temp.run($$select public.sheet_tab_checked('be000000-0000-4000-8000-000000000011', '{"rows": 2, "checked": 2, "ok": 2, "problems": []}', '{unit_code,code,name,lead_person_work_email}',
  '[{"n": 2, "v": ["agency", "boss_one", "Boss one", "Isha.test@kigantoglobal.test"]}, {"n": 3, "v": ["agency", "boss_two", "Boss two", null]}, {"n": 4, "v": ["agency", "boss_three", "Boss three", "isha.test@kigantoglobal.test"]}, {"n": 5, "v": ["agency", "boss_four", "Boss four", "future.lead@kigantoglobal.test"]}]')$$);
select is((select string_agg((l ->> 'row') || ' ' || (l ->> 'email') || ' ' || (l ->> 'role') || ' ' || (l ->> 'of'), ', ') from public.sheet_tabs b, jsonb_array_elements(b.preview -> 'leaders') l where b.id = 'be000000-0000-4000-8000-000000000011'),
  '2 isha.test@kigantoglobal.test lead boss_one, 4 isha.test@kigantoglobal.test lead boss_three, 5 future.lead@kigantoglobal.test lead boss_four', 'whoever would lead a team is listed');
select matches(pg_temp.act(1, $$select public.sheet_tab_start('be000000-0000-4000-8000-000000000011')$$), 'lead or manage others', 'and has to be confirmed');
select is(pg_temp.act(1, format('select public.sheet_tab_start(%L, %L)', 'be000000-0000-4000-8000-000000000011', (select preview ->> 'leaders_key' from public.sheet_tabs where id = 'be000000-0000-4000-8000-000000000011'))), 'ok', 'confirmed');
create function pg_temp.lead(p_code text) returns text language sql as $$ select coalesce((select split_part(p.work_email::text, '@', 1) from public.departments d left join public.people p on p.id = d.lead_person_id where d.code = p_code), 'none'); $$;
select matches(pg_temp.row('teams', 'd1', 2, 'agency', 'boss_one', 'Boss one', 'isha.test@kigantoglobal.test'), '^saved', 'the take-over fills in the lead');
select is(pg_temp.lead('boss_one'), 'isha.test', 'it did');
select matches(pg_temp.row('teams', 'd2', 3, 'agency', 'boss_two', 'Boss two', 'jai.test@kigantoglobal.test'), '^refused .*lead_person_work_email: who leads a team or a branch is set in the panel, unless', 'one that was not listed is refused, also in the take-over');
select matches(pg_temp.row('teams', 'd2', 3, 'agency', 'boss_two', 'Boss two', null), '^saved', 'without a lead the team is saved');
select matches(pg_temp.row('teams', 'd4', 5, 'agency', 'boss_four', 'Boss four', 'future.lead@kigantoglobal.test'), '^waiting .*no person has this work email.*The rest of the row is saved', 'a lead who is not here yet: the team is saved, for its lead belongs to it');
update public.sheet_tabs set status = 'live' where id = 'be000000-0000-4000-8000-000000000011';
select is(pg_temp.lead('boss_four'), 'none', 'without a lead so far');
insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, employment_status, manager_id)
select 'future.lead@kigantoglobal.test', 'Future Lead', 'Future', 'team_lead', d.unit_id, d.id, 'active', pg_temp.p(2) from public.departments d where d.code = 'boss_four';
select matches(pg_temp.row('teams', 'd4', 5, 'agency', 'boss_four', 'Boss four', 'future.lead@kigantoglobal.test'), '^saved', 'when they are, the confirmed lead is filled in, though the tab is live by now');
select is(pg_temp.lead('boss_four'), 'future.lead', 'they lead it');
do $$ begin perform pg_temp.written('teams', 'd1'), pg_temp.written('teams', 'd2'); end $$;
select matches(pg_temp.row('teams', 'd1', 2, 'agency', 'boss_one', 'Boss one', 'jai.test@kigantoglobal.test'), '^refused .*lead_person_work_email: who leads a team or a branch is changed in the panel only; put back isha.test@kigantoglobal.test', 'afterwards the lead does not change through the sheet');
do $$ begin perform pg_temp.row('teams', 'd1', 2, 'agency', 'boss_one', 'Boss one', null); end $$;
select is((select r.status::text || ' ' || r.held from public.sheet_rows r where r.row_key = 'd1') || ' ' || pg_temp.lead('boss_one'), 'refused false isha.test', 'nor is it taken away');
select matches(pg_temp.row('teams', 'd2', 3, 'agency', 'boss_two', 'Boss two', 'jai.test@kigantoglobal.test'), '^refused .*empty this cell', 'nor filled in where there is none');
select matches(pg_temp.row('teams', 'd3', 4, 'agency', 'boss_three', 'Boss three', 'isha.test@kigantoglobal.test'), '^refused .*is set in the panel only. Empty this cell', 'nor for a new team, though it was listed once');
select is(pg_temp.lead('boss_one') || ' ' || pg_temp.lead('boss_two') || ' ' || pg_temp.lead('boss_three'), 'isha.test none none', 'the panel has what was confirmed, and no more');
select matches(pg_temp.row('teams', 'd1', 2, 'agency', 'boss_one', 'Boss one, renamed', 'isha.test@kigantoglobal.test'), '^saved', 'the other cells go on as before');
select matches(pg_temp.row('staff', 's8', 48, 'new.report@kigantoglobal.test', 'New Report', 'employee', 'agency', 'social_media', 'isha.test@kigantoglobal.test', 'active'), '^saved', 'somebody new comes in with their manager');
do $$ begin perform pg_temp.written('staff', 's8'); end $$;
select matches(pg_temp.row('staff', 's8', 48, 'new.report@kigantoglobal.test', 'New Report', 'employee', 'agency', 'social_media', 'jai.test@kigantoglobal.test', 'active'), '^refused .*manager_work_email: who somebody reports to is changed in the panel only; put back isha.test@kigantoglobal.test', 'and later the sheet does not change who that is');
select is((select m.work_email::text from public.people p join public.people m on m.id = p.manager_id where p.work_email = 'new.report@kigantoglobal.test'), 'isha.test@kigantoglobal.test', 'it stayed');
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at, leaders) values
  ('be000000-0000-4000-8000-000000000012', 'fe000000-0000-4000-8000-000000000001', 12, 'departments 2', 'departments', pg_temp.p(14), 'portal_admin', 'first', now(), '[{"row": 2, "email": "jai.test@kigantoglobal.test", "role": "lead", "of": "boss_two"}]');
insert into pg_temp.tabs values ('teams 2', 'be000000-0000-4000-8000-000000000012', '{unit_code,code,name,lead_person_work_email}');
select matches(pg_temp.row('teams 2', 'x', 2, 'agency', 'boss_two', 'Boss two', 'jai.test@kigantoglobal.test'), '^refused .*in the panel only; empty this cell', 'a take-over of the Portal Admin fills in no lead');

select * from finish();
rollback;
