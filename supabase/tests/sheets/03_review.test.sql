-- P5 sheets: what the independent review of 28 December 2026 tried (orchestration/reports/P5-SHEETS-review.md). Each of these
-- went wrong before. The function sync-sheets is played by calling what it calls, as the service role; rolled back.
begin;
select plan(181);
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

create function pg_temp.words(p_name text) returns text language sql as $$ select string_agg(r.row_key || ' ' || r.status || case when r.held then ' held' else '' end, ', ' order by r.row_key) from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = p_name; $$;

-- An answer as the page gives it: the question that stands there now, and one of its choices ('same': the first one) or none.
create function pg_temp.asked(p_tab text, p_key text) returns table (id uuid, question text, says text, choices jsonb) language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(1), 'role', 'authenticated')::text, true);
  return query select q.id, q.question, q.says, q.choices from public.sheet_questions() q join public.sheet_rows r on r.id = q.id join pg_temp.tabs t on t.id = r.tab_id where t.name = p_tab and r.row_key = p_key;
end $$;
create function pg_temp.answer(p_tab text, p_key text, p_say text) returns text language sql as $$
  select pg_temp.act(1, format('select public.sheet_row_answer(%L, %L, %L)', q.id, q.question, case p_say when 'same' then q.choices #>> '{0,record}' end)) from pg_temp.asked(p_tab, p_key) q; $$;

-- ---------------------------------------------------------------- S-1: rows that lose their id, or cells that move without it
select pg_temp.live('issues', 'client_issues', 1, '{brand_slug,raised_on,channel,summary,severity,mine}');
select matches(pg_temp.row('issues', 'a1', 2, 'test-threads', '2026-12-20', 'email', 'Logo wrong', 'low'), '^saved', 'an issue');
select is(pg_temp.rec('issues', 'a1') is not null, true, 'an issue is saved');
select is(pg_temp.row('issues', 'a1', 2, null, null, null, null, null), 'gone | ', 'its cells are cut');
select matches(pg_temp.row('issues', 'a2', 10, 'test-threads', '2026-12-20', 'email', 'Logo wrong', 'low'), '^saved', 'and pasted lower down, with a new id');
select is((select count(*)::int from public.client_issues where summary = 'Logo wrong'), 1, 'still one issue');
select is(array[pg_temp.rec('issues', 'a2')::text, pg_temp.rec('issues', 'a1')::text], array[(select id::text from public.client_issues where summary = 'Logo wrong'), null], 'the same one: it went over to the new row');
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
select matches(pg_temp.row('tasks', 'c', 4, 'Task three, changed', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^saved', 'a row that has no part in it goes on (N-5)');
select is((select string_agg(k.title, ', ' order by r.row_key) from public.tasks k join public.sheet_rows r on r.record_id = k.id join pg_temp.tabs t on t.id = r.tab_id where t.name = 'tasks'), 'Task one, Task two, Task three, changed', 'every task keeps its text');
update public.tasks set title = 'Task one, by the panel' where id = pg_temp.rec('tasks', 'a');
select is(pg_temp.outbox('tasks'), 'nothing', 'and nothing is written into such a row either');
select matches(pg_temp.row('tasks', 'a', 2, 'Task one', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'), '^saved', 'undone: good again');
select matches(pg_temp.row('tasks', 'b', 3, 'Task two', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'), '^saved', 'both');

insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total) select id, 'tax_invoice', 'REV-1', 'sent', current_date - 5, current_date + 5, 100000, 18000, 118000 from public.brands where slug = 'test-threads';
select pg_temp.live('money', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
create function pg_temp.paid() returns text language sql as $$ select count(*) || ' ' || coalesce(sum(p.amount), 0) from public.payments p join public.invoices i on i.id = p.invoice_id where i.number = 'REV-1' and p.cancelled_at is null; $$;
select matches(pg_temp.row('money', 'p1', 2, 'test-threads', 'REV-1', '500', '2026-12-20'), '^saved', 'a payment without a reference');
select matches(pg_temp.row('money', 'p2', 3, 'test-threads', 'REV-1', '500', '2026-12-20'), '^refused .*the same as row 2 in every cell', 'its id lost, or a copy: not counted twice');
select is(pg_temp.paid(), '1 50000', 'one payment');
insert into public.payments (invoice_id, amount, received_on) select id, 20000, '2026-12-21' from public.invoices where number = 'REV-1';
select matches(pg_temp.row('money', 'p3', 4, 'test-threads', 'REV-1', '200', '2026-12-21'), 'the panel has one already that looks the same. Is it this one\?', 'one that looks like a payment of the panel is not guessed');
select is(left(pg_temp.act(13, (select format('select public.sheet_row_answer(%L, %L)', q.id, q.question) from pg_temp.asked('money', 'p3') q)), 5), '42501', 'nor answered by somebody else');
select is(pg_temp.answer('money', 'p3', 'same'), 'ok', 'the person of the tab says that it is the same');
select matches(pg_temp.row('money', 'p3', 4, 'test-threads', 'REV-1', '200', '2026-12-21'), '^saved', 'then the row stands for it');
select is(pg_temp.paid(), '2 70000', 'and nothing is added');
insert into public.payments (invoice_id, amount, received_on) select id, 1000, '2026-12-22' from public.invoices where number = 'REV-1';
select matches(pg_temp.row('money', 'p4', 5, 'test-threads', 'REV-1', '10', '2026-12-22'), '^refused', 'asked again for another');
select is(pg_temp.answer('money', 'p4', 'other'), 'ok', 'this one is a second one');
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
update public.sheet_files set shared = '{"people": [{"email": "asha.test@kigantoglobal.test", "role": "owner"}]}' where title = 'Team priced projects';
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

-- ================================================================ the second look (P5-SHEETS-review-2.md)
create function pg_temp.sum2() returns text language sql as $$ select count(*) || ' ' || coalesce(sum(p.amount), 0)::bigint / 100 from public.payments p join public.invoices i on i.id = p.invoice_id where i.number = 'REV-2' and p.cancelled_at is null; $$;
insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total) select id, 'tax_invoice', 'REV-2', 'sent', current_date - 5, current_date + 5, 10000000, 0, 10000000 from public.brands where slug = 'test-threads';

-- N-1: a payment that lost its id and was changed
select pg_temp.live('money2', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
select matches(pg_temp.row('money2', 'n1', 2, 'test-threads', 'REV-2', '500', '2026-12-20'), '^saved', 'a payment');
do $$ begin perform pg_temp.row('money2', 'n1', 2, null, null, null, null); end $$;
select matches(pg_temp.row('money2', 'n2', 2, 'test-threads', 'REV-2', '600', '2026-12-20'), '^refused .*row 2 is no longer in the sheet. Is this the same one, corrected\?.*Until then it is not saved', 'its id is lost and the amount is another one: somebody is asked');
select is(pg_temp.sum2(), '1 500', 'and it is not counted twice');
select matches(pg_temp.row('money2', 'n2', 2, 'test-threads', 'REV-2', '610', '2026-12-21'), 'nothing new', 'typing on does not answer it: the row still asks');
select is(pg_temp.answer('money2', 'n2', 'same'), 'ok', 'yes, the same one');
select matches(pg_temp.row('money2', 'n2', 2, 'test-threads', 'REV-2', '610', '2026-12-21'), '^saved', 'then it is saved');
select is(pg_temp.sum2(), '1 610', 'as the change of the one payment');
do $$ begin perform pg_temp.row('money2', 'n2', 2, null, null, null, null); end $$;
select matches(pg_temp.row('money2', 'n3', 9, 'test-threads', 'REV-2', '300', '2026-12-28', 'upi', 'R-77'), '^refused .*row 2 is no longer', 'a payment that has nothing in common but the invoice: asked too');
select is(pg_temp.answer('money2', 'n3', 'other'), 'ok', 'no, another one');
select matches(pg_temp.row('money2', 'n3', 9, 'test-threads', 'REV-2', '300', '2026-12-28', 'upi', 'R-77'), '^saved', 'then it is a new one');
select is(pg_temp.sum2(), '2 910', 'both count');
select matches(pg_temp.row('money2', 'n4', 10, 'test-threads', 'REV-1', '35', '2026-12-28', 'upi', 'R-78'), '^saved', 'a payment of another invoice is not held up');
select pg_temp.live('money3', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
select matches(pg_temp.row('money3', 'm1', 2, 'test-threads', 'REV-2', '611', '2026-12-21'), '^refused .*a row of another sheet is gone', 'cut in one file and pasted, corrected, into another one: asked');
-- An emptied line in which another payment is typed: the hidden id may still stand there.
select matches(pg_temp.row('money2', 'n3', 9, null, null, null, null, null, null), '^gone', 'emptied');
select matches(pg_temp.row('money2', 'n3', 9, 'test-threads', 'REV-2', '42', '2026-12-27', 'upi', 'R-80'), '^refused .*rows 2, 9 are no longer', 'something else typed into it does not become the old payment by itself');
select is((select count(*)::int from public.payments p where p.reference = 'R-77' and p.amount = 30000), 1, 'which stays as it was');

-- N-2 and N-5: held until its own cells are back; only the rows that take part
select pg_temp.live('jobs', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin
  perform pg_temp.row('jobs', 'j' || n, n + 1, 'Job ' || n, 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-0' || n) from generate_series(1, 5) n;
end $$;
select is((select count(*)::int from public.tasks where title ~ '^Job \d$'), 5, 'five tasks');
select matches(pg_temp.row('jobs', 'j1', 2, 'Job 2', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-02'), '^refused .*those of row 3', 'one row pasted over another');
select matches(pg_temp.row('jobs', 'j1', 2, 'Job 2, mine now', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-02'), '^refused .*what is typed here is not taken', 'typing on in it does not let it go');
select matches(pg_temp.row('jobs', 'j4', 5, 'Job 4, changed by a colleague', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-04'), '^saved', 'the other rows of the tab go on');
select is((select string_agg(k.title, ', ' order by r.row_key) from public.tasks k join public.sheet_rows r on r.record_id = k.id join pg_temp.tabs t on t.id = r.tab_id where t.name = 'jobs' and r.row_key in ('j1', 'j2')), 'Job 1, Job 2', 'both tasks are what they were');
select matches(pg_temp.row('jobs', 'j1', 2, 'Job 1', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-01'), '^saved', 'undone: good again');
-- Two rows changed places and were edited before anybody looked, among others; found over the whole reading, before the first part of it is taken.
select pg_temp.run(format('select public.sheet_rows_here(%L, %L, %L, %L)', (select id from pg_temp.tabs where name = 'jobs'), '{"j1": 2, "j2": 3, "j3": 4, "j4": 5, "j5": 6}', '{title,brand_slug,department_code,assignee_work_email,due_at}',
  '[{"id": "j1", "n": 2, "v": ["Job 5", "test-threads", "social_media", "isha.test@kigantoglobal.test", "2027-03-05"]}, {"id": "j3", "n": 4, "v": ["Job 3 b", "test-threads", "social_media", "jai.test@kigantoglobal.test", "2027-03-03"]},
    {"id": "j5", "n": 6, "v": ["Job 1", "test-threads", "social_media", "jai.test@kigantoglobal.test", "2027-03-01"]}]'));
select is((select string_agg(r.row_key, ', ' order by r.row_key) from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = 'jobs' and r.held), 'j1, j5', 'both are held, the edited one too; a row that was only edited is not');
-- The same in a tab of 200 rows, where the client, the team and the day stand in many of them: 60 rows were sorted without the id, and
-- every one of them edited; ten others were only edited.
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at) select 'be000000-0000-4000-8000-0000000000c1', t.file_id, 77, 'tasks big', 'tasks', pg_temp.p(1), 'founder', 'live', now() from public.sheet_tabs t join pg_temp.tabs x on x.id = t.id where x.name = 'jobs';
create table pg_temp.big as select n, jsonb_build_object('title', 'Big ' || n, 'brand_slug', 'test-threads', 'department_code', 'social_media', 'due_at', '2027-05-0' || 1 + n % 3 || ' 17:00', 'priority', 'normal') as seen from generate_series(1, 200) n;
insert into public.sheet_rows (tab_id, row_key, row_no, record_id, status, seen, cells) select 'be000000-0000-4000-8000-0000000000c1', 'b' || n, n + 1, gen_random_uuid(), 'saved', seen, seen from pg_temp.big;
select public.sheet_rows_here('be000000-0000-4000-8000-0000000000c1', (select jsonb_object_agg('b' || n, n + 1) from pg_temp.big), '{title,brand_slug,department_code,due_at,priority}',
  (select jsonb_agg(jsonb_build_object('id', 'b' || a.n, 'n', a.n + 1, 'v', jsonb_build_array(b.seen ->> 'title', b.seen ->> 'brand_slug', b.seen ->> 'department_code', b.seen ->> 'due_at', 'high')))
   from pg_temp.big a join pg_temp.big b on b.n = case when a.n <= 60 then 61 - a.n else a.n end where a.n <= 70));
select is((select count(*) filter (where r.held and r.row_no <= 61) || ' ' || count(*) filter (where r.held and r.row_no > 61) from public.sheet_rows r where r.tab_id = 'be000000-0000-4000-8000-0000000000c1'), '60 0', 'in a big tab too: the moved ones are held, and only those');
-- A line that is new in this reading, and was pasted over another one before anybody looked.
select pg_temp.live('jobs3', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('jobs3', 'z1', 2, 'Keep me', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-04-02'); end $$;
select pg_temp.run(format('select public.sheet_rows_here(%L, %L, %L, %L)', (select id from pg_temp.tabs where name = 'jobs3'), '{"z1": 2, "z2": 3}', '{title,brand_slug,department_code,assignee_work_email,due_at}',
  '[{"id": "z1", "n": 2, "v": ["Quite new", "demo-foods", "social_media", "isha.test@kigantoglobal.test", "2027-05-05"]}, {"id": "z2", "n": 3, "v": ["Quite new", "demo-foods", "social_media", "isha.test@kigantoglobal.test", "2027-05-05"]}]'));
select matches((select r.held || ' ' || r.message from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = 'jobs3' and r.row_key = 'z1'), '^true the cells of this row are those of row 3', 'the old task is not written over');
-- A task that lost its id and got another title is asked about; one that is really new is not.
select pg_temp.live('jobs2', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('jobs2', 'k1', 2, 'Write the plan', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-04-01'); perform pg_temp.row('jobs2', 'k1', 2, null, null, null, null, null); end $$;
select matches(pg_temp.row('jobs2', 'k2', 3, 'Write the plan for May', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-04-01'), '^refused .*row 2 is no longer in the sheet', 'a task with one cell changed');
select matches(pg_temp.row('jobs2', 'k3', 4, 'Call the printer', 'demo-foods', 'social_media', 'jai.test@kigantoglobal.test', '2027-05-01'), '^saved', 'another one is simply new');

-- N-3: what a project is worth never gets into the file of the team
insert into public.sheet_files (id, file_id, title, status, connected_by, shared) values ('fe000000-0000-4000-8000-0000000000b1', 'file-daily-00000000000', 'Daily', 'connected', pg_temp.p(1), '{"people": [{"email": "asha.test@kigantoglobal.test", "role": "owner"}]}');
insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at, header) values
  ('be000000-0000-4000-8000-0000000000b1', 'fe000000-0000-4000-8000-0000000000b1', 1, 'projects', 'projects', pg_temp.p(1), 'founder', 'live', now(), '{brand_slug,name}'),
  ('be000000-0000-4000-8000-0000000000b2', 'fe000000-0000-4000-8000-0000000000b1', 2, 'tasks', 'tasks', pg_temp.p(1), 'founder', 'found', null, '{title}');
insert into pg_temp.tabs values ('daily projects', 'be000000-0000-4000-8000-0000000000b1', '{brand_slug,unit_code,name,kind,owner_work_email,value_inr}');
select is(pg_temp.row('daily projects', 'v1', 2, 'test-threads', 'agency', 'Winter launch', 'campaign', 'jai.test@kigantoglobal.test'), 'stopped', 'with that heading nothing is taken');
select is(pg_temp.outbox('daily projects'), 'nothing', 'and nothing is written');
select is(pg_temp.run($q$select public.sheet_tab_begin('be000000-0000-4000-8000-0000000000b1', '{brand_slug,unit_code,name,kind,owner_work_email,value_inr}', 1)$q$) ->> 'ok', 'false', 'the tab stops');
select matches((select stopped_for from public.sheet_tabs where id = 'be000000-0000-4000-8000-0000000000b1'), '"value_inr" does not belong in this file, because the work of the team stands in it too', 'and says why');
update public.sheet_tabs set status = 'off' where id = 'be000000-0000-4000-8000-0000000000b2';
select is(private.sheet_apart_wrong('be000000-0000-4000-8000-0000000000b1', '{name,value_inr}'), null, 'in a file of its own that only the Founder opens it may stand');
update public.sheet_files set shared = '{"people": [{"email": "jai.test@kigantoglobal.test", "role": "reader"}]}' where id = 'fe000000-0000-4000-8000-0000000000b1';
select matches(private.sheet_apart_wrong('be000000-0000-4000-8000-0000000000b1', '{name,value_inr}'), 'somebody can open it who may not read that', 'not where somebody else reads it');
update public.sheet_files set shared = null where id = 'fe000000-0000-4000-8000-0000000000b1';
select matches(private.sheet_apart_wrong('be000000-0000-4000-8000-0000000000b1', '{name,value_inr}'), 'Google does not say', 'nor where nobody can know');

-- N-4: lists of clients
create function pg_temp.clients(p_role text, p_n int, p_kind text, p_shared text) returns text language plpgsql as $$
begin
  update public.sheet_files set shared = p_shared::jsonb, share_warning = null where id = 'fe000000-0000-4000-8000-0000000000b1';
  update public.sheet_tabs set kind = p_kind, status = 'live', person_id = pg_temp.p(p_n), person_role = p_role::public.app_role where id = 'be000000-0000-4000-8000-0000000000b1';
  return pg_temp.run($q$select public.sheet_lists('be000000-0000-4000-8000-0000000000b1')$q$) #>> '{lists,brand_slug}';
end $$;
select is(pg_temp.clients('founder', 1, 'tasks', '{"people": []}'), '[]', 'a file of the team that acts for the Founder lists no clients');
select is(pg_temp.clients('operations_head', 4, 'tasks', '{"people": []}'), '[]', 'nor for another head');
select is((select jsonb_agg(x order by x) from jsonb_array_elements_text(pg_temp.clients('team_lead', 9, 'tasks', '{"people": []}')::jsonb) x),
          (select jsonb_agg(b.slug::text order by b.slug::text) from public.brands b where b.status <> 'churned' and threads.person_sees(pg_temp.p(9), 'brand', b.id, null)), 'for a Team Lead it lists those the Team Lead sees');
select is(pg_temp.clients('founder', 1, 'contracts', '{"people": []}') <> '[]', true, 'the file of the money has the list');
select is(pg_temp.clients('founder', 1, 'contracts', null), '[]', 'but not when nobody knows who opens it');

-- N-6 to N-8
update public.sheet_files set shared = '{"people": [{"email": "jai.test@kigantoglobal.test", "role": "reader"}]}' where id = 'fe000000-0000-4000-8000-0000000000b1';
update public.sheet_tabs set kind = 'brands', title = 'brands' where id = 'be000000-0000-4000-8000-0000000000b1';
select matches(private.sheet_share_warning('fe000000-0000-4000-8000-0000000000b1'), '^jai.test@kigantoglobal.test \(brands\) can open it', 'the setup file: whoever may not see every client is named');
select is(array[private.sheet_cell('0.75', 'time'::regtype, 'due_time'), private.sheet_cell('46376.625', 'time'::regtype, 'due_time'), private.sheet_cell('"3:00 pm"', 'time'::regtype, 'due_time')], '{18:00,15:00,3:00 pm}', 'a time that Google keeps as a number');
select is((private.import_cell('3:00 pm', 'time'::regtype, -1, false) #>> '{}')::time, time '15:00', 'and one that is typed as people say it');
insert into public.seo_sites (brand_id, domain) select b.id, 'both.example' from public.brands b where b.slug in ('test-threads', 'demo-foods');
select pg_temp.live('words', 'seo_keywords', 1, '{site_id,keyword}');
select matches(pg_temp.row('words', 'w1', 2, 'both.example', 'shoes'), '^refused .*more than one client has this website; write client / website', 'two clients with one website: asked for the client');
select matches(pg_temp.row('words', 'w1', 2, 'Demo-Foods / https://www.both.example/shop', 'shoes'), '^saved', 'with the client it is clear');
select is((select b.slug::text from public.seo_keywords k join public.seo_sites s on s.id = k.site_id join public.brands b on b.id = s.brand_id where k.keyword = 'shoes'), 'demo-foods', 'and right');

-- ================================================================ the third look (P5-SHEETS-review-3.md)
-- T-1, T-6, T-9: one question with all that may be meant; an answer counts for the question that was read
insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total) select id, 'tax_invoice', 'REV-3', 'sent', current_date - 5, current_date + 5, 10000000, 0, 10000000 from public.brands where slug = 'test-threads';
create function pg_temp.sum3() returns text language sql as $$ select string_agg((p.amount / 100)::text || coalesce('/' || p.reference, ''), ' + ' order by p.amount) from public.payments p join public.invoices i on i.id = p.invoice_id where i.number = 'REV-3' and p.cancelled_at is null; $$;
select pg_temp.live('m4', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin
  perform pg_temp.row('m4', 'a', 2, 'test-threads', 'REV-3', '500', '2026-12-01'), pg_temp.row('m4', 'b', 3, 'test-threads', 'REV-3', '700', '2026-12-02');
  perform pg_temp.row('m4', 'a', 2, null, null, null, null), pg_temp.row('m4', 'b', 3, null, null, null, null);
end $$;
select matches(pg_temp.row('m4', 'c', 4, 'test-threads', 'REV-3', '900', '2026-12-20'), '^refused .*rows 2, 3 are no longer in the sheet. Is this one of them, corrected\?', 'two are gone, one is new: one question');
select is((select r.message !~ '\d{3}' from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.name = 'm4' and r.row_key = 'c'), true, 'without an amount in it, for whoever only looks after the connection');
update public.payments set amount = 71000 where amount = 70000 and invoice_id = (select id from public.invoices where number = 'REV-3');
select is((select q.says || ' | ' || string_agg(e ->> 'text', ' | ' order by e ->> 'row') from pg_temp.asked('m4', 'c') q, jsonb_array_elements(q.choices) e group by q.says), '900 rupees, 2026-12-20 | 500 rupees, 2026-12-01 | 710 rupees, 2026-12-02', 'the page shows what the row says now and what the panel has now');
create table pg_temp.page as select * from pg_temp.asked('m4', 'c');
select is(pg_temp.row('m4', 'c', 4, 'test-threads', 'REV-3', '950', '2026-12-20') ~ 'nothing new|refused', true, 'the row is changed while the page is open');
select is(pg_temp.act(1, (select format('select public.sheet_row_answer(%L, %L, %L)', id, question, choices #>> '{0,record}') from pg_temp.page)), '55000 The question has changed since. Look at it again.', 'an answer to the old question is not taken');
select is(left(pg_temp.act(1, (select format('select public.sheet_row_answer(%L, %L, %L)', id, question, gen_random_uuid()) from pg_temp.asked('m4', 'c'))), 5), '55000', 'nor a record that was not among the choices');
select is((select count(*)::int from (select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(14), 'role', 'authenticated')::text, true)) x, public.sheet_questions()), 0, 'whoever only looks after the connection sees no question');
select is(pg_temp.answer('m4', 'c', 'other'), 'ok', 'none of them');
select matches(pg_temp.row('m4', 'c', 4, 'test-threads', 'REV-3', '950', '2026-12-20'), '^saved', 'said once for both: saved');
select is(pg_temp.sum3(), '500 + 710 + 950', 'and nothing was changed into it');
select matches(pg_temp.row('m4', 'd', 5, 'test-threads', 'REV-3', '705', '2026-12-02', 'upi'), '^refused', 'one more');
select is(pg_temp.act(1, (select format('select public.sheet_row_answer(%L, %L, %L)', q.id, q.question, e ->> 'record') from pg_temp.asked('m4', 'd') q, jsonb_array_elements(q.choices) e where e ->> 'text' ~ '^710')), 'ok', 'the second of the choices');
select matches(pg_temp.row('m4', 'd', 5, 'test-threads', 'REV-3', '705', '2026-12-02', 'upi'), '^saved .*Kept what the panel has for amount_inr', 'that one is changed; the panel''s own amount stays, and the row says so');
select is(pg_temp.sum3(), '500 + 710 + 950', 'still three payments');

-- T-7: a row that waits for an answer is not sent again before it comes, or one of those it was asked about is back
select matches(pg_temp.row('m4', 'e', 6, 'test-threads', 'REV-3', '333', '2026-12-05'), '^refused', 'asked');
create function pg_temp.hash_of(p_key text) returns text language sql as $$ select pg_temp.run(format('select public.sheet_tab_begin(%L, %L, 3)', t.id, t.header)) -> 'rows' ->> p_key from pg_temp.tabs t where t.name = 'm4'; $$;
select is(pg_temp.hash_of('e') <> '', true, 'it waits quietly');
select is(pg_temp.answer('m4', 'e', 'other'), 'ok', 'answered');
select is(pg_temp.hash_of('e'), '', 'now it is looked at again');
do $$ begin perform pg_temp.row('m4', 'e', 6, 'test-threads', 'REV-3', '333', '2026-12-05'); end $$;

-- T-2: the panel's value is written, and somebody puts the old one back at once
update public.payments set amount = 60000 where amount = 95000 and invoice_id = (select id from public.invoices where number = 'REV-3');
select matches(pg_temp.outbox('m4'), 'c: amount_inr=600', 'the panel''s change goes into the sheet');
update public.sheet_tabs set content_hash = 'h' where id = (select id from pg_temp.tabs where name = 'm4');
select is(pg_temp.written('m4', 'c'), 1, 'written');
select is((select b.content_hash is null and r.seen_hash is null from public.sheet_rows r join public.sheet_tabs b on b.id = r.tab_id join pg_temp.tabs t on t.id = b.id where t.name = 'm4' and r.row_key = 'c'), true, 'so the row is read once more, whatever stands there');
select matches(pg_temp.row('m4', 'c', 4, 'test-threads', 'REV-3', '950', '2026-12-20'), '^saved', 'the old value again: a change like any other');
select is(pg_temp.sum3(), '333 + 500 + 710 + 950', 'sheet and panel say the same');

-- T-4: a copy of a connected file; and the same reference with another amount
do $$ begin
  perform pg_temp.row('m4', 'f', 7, 'test-threads', 'REV-3', '10', '2026-12-06', 'upi', 'U-7');
  perform pg_temp.answer('m4', 'f', 'other');
  perform pg_temp.row('m4', 'f', 7, 'test-threads', 'REV-3', '10', '2026-12-06', 'upi', 'U-7');
end $$;
select pg_temp.live('m5', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
select matches(pg_temp.row('m5', 'g', 2, 'test-threads', 'REV-3', '12', '2026-12-06', 'upi', 'u 7'), '^refused .*Is (it )?this', 'the same reference and another amount: asked');
update public.sheet_tabs set status = 'checking' where id = (select id from pg_temp.tabs where name = 'm5');
create function pg_temp.copy_of() returns text language sql as $$ select pg_temp.run(format('select public.sheet_is_copy(%L, %L)', (select id from pg_temp.tabs where name = 'm5'), '{e,f,unknown}'))::text; $$;
select is(pg_temp.copy_of(), '"true"', 'a tab with the ids of a connected one is a copy');
select matches((select status || ' ' || stopped_for from public.sheet_tabs where id = (select id from pg_temp.tabs where name = 'm5')), '^stopped This is a copy: 2 rows stand in "Team m4", tab payments, too, which is connected', 'it is not started, and says why');
update public.sheet_tabs set status = 'off' where id = (select id from pg_temp.tabs where name = 'm4');
update public.sheet_tabs set status = 'live', stopped_for = null where id = (select id from pg_temp.tabs where name = 'm5');
select is(pg_temp.copy_of(), '"false"', 'once the first one is taken off it goes on');
select matches(pg_temp.row('m5', 'c', 4, 'test-threads', 'REV-3', '955', '2026-12-20'), '^saved', 'with the rows and their records');
select is(pg_temp.sum3(), '10/U-7 + 333 + 500 + 710 + 955', 'a corrected amount in it is a change, and no second payment');

-- T-5: an answer never goes over to another line
insert into public.sheet_rows (tab_id, row_key, row_no, status, seen, seen_hash, gone_at, not_same) select t.id, 'said', 40, 'gone', '{"title": "Twice the same", "brand_slug": "test-threads"}', 'x', now(), array[gen_random_uuid()] from pg_temp.tabs t where t.name = 'jobs2';
select is(pg_temp.run(format($$select public.sheet_rows_match(%L, '{title,brand_slug}', '[{"n": 50, "v": ["Twice the same", "test-threads"]}]', '{}')$$, (select id from pg_temp.tabs where name = 'jobs2'))), '{}'::jsonb, 'a line without an id does not get the id, and the answer, of a line that never had a record');
select is((select gone from public.sheet_counts() where tab_id = (select id from pg_temp.tabs where name = 'jobs2')) > 0, true, 'and the page counts the rows that left');

select * from finish();
rollback;
