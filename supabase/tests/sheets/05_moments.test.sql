-- P5 sheets, fifth look (orchestration/reports/P5-SHEETS-review-5.md), the part of the database: W-1 what a run is writing is
-- noted until it is seen where it went, W-3 to W-7. That lines move while a run writes is played in
-- functions/sync-sheets/handler.test.ts and sheets/fuzz (--busy).
-- The function sync-sheets is played by calling what it calls, as the service role; rolled back.
begin;
select plan(55);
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

create function pg_temp.sheet_id(p_tab text) returns uuid language sql as $$ select id from pg_temp.tabs where name = p_tab; $$;
-- What person n is shown: "row: what it says | the choices | not shown".
create function pg_temp.shown(n int) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(to_jsonb(q)::text, ' ## ' order by q.row_no) into v from public.sheet_questions() q;
  execute 'reset role';
  return coalesce(v, 'nothing');
end $$;
-- Person n answers the question of a row: the choice whose text has these words, or none of them.
create function pg_temp.say(n int, p_tab text, p_key text, p_words text) returns text language plpgsql as $$
declare q record; v uuid := (select r.id from public.sheet_rows r where r.tab_id = pg_temp.sheet_id(p_tab) and r.row_key = p_key); o text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select * into q from public.sheet_questions() x where x.id = v;
  begin
    perform public.sheet_row_answer(v, q.question, (select (e ->> 'record')::uuid from jsonb_array_elements(q.choices) e where p_words is not null and e ->> 'text' ~ p_words limit 1));
    o := case when q.id is null then 'no question' else 'ok' end;
  exception when others then o := sqlstate || ' ' || sqlerrm; end;
  execute 'reset role';
  return o;
end $$;
insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total)
select b.id, 'tax_invoice', 'V4-' || n, 'sent', current_date - 5, current_date + 5, 10000000, 0, 10000000 from public.brands b, generate_series(1, 5) n where b.slug = 'test-threads';
create function pg_temp.paid(p_no text) returns text language sql as $$ select coalesce(string_agg((p.amount / 100)::text, ' + ' order by p.amount), 'none') from public.payments p join public.invoices i on i.id = p.invoice_id where i.number = p_no and p.cancelled_at is null; $$;

create function pg_temp.off(p_tab text) returns void language sql as $$ update public.sheet_tabs set status = 'off' where id = pg_temp.sheet_id(p_tab); $$;
create function pg_temp.call(p_tab text, q text) returns jsonb language sql as $$ select pg_temp.run(replace(replace(q, ':tab', quote_literal(t.id::text) || '::uuid'), ':head', quote_literal(t.header::text) || '::text[]')) from pg_temp.tabs t where t.name = p_tab; $$;

-- ---------------------------------------------------------------- W-1: what a run is writing
select pg_temp.live('w1', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin perform pg_temp.row('w1', 'a', 2, 'test-threads', 'V4-1', '100', '2026-12-01', 'upi', 'R1'); end $$;
select is(pg_temp.call('w1', 'select public.sheet_tab_begin(:tab, :head, 1)') -> 'writing', 'null', 'nothing is on its way');
update public.sheet_tabs set content_hash = 'h' where id = pg_temp.sheet_id('w1');
select is(pg_temp.call('w1', $q$select public.sheet_writing(:tab, '{"cells": [["a", 1, "amount_inr", 3000]]}')$q$), '"true"', 'a run says what it is about to write');
select is((select content_hash from public.sheet_tabs where id = pg_temp.sheet_id('w1')), null, 'so the tab is read again, whatever comes');
select is(pg_temp.call('w1', 'select public.sheet_tab_begin(:tab, :head, 1)') #>> '{writing,cells,0,3}', '3000', 'and the next run is told when that one broke off');
do $$ begin perform pg_temp.call('w1', $q$select public.sheet_writing(:tab, null)$q$); end $$;
select is(pg_temp.call('w1', 'select public.sheet_tab_begin(:tab, :head, 1)') -> 'writing', 'null', 'seen where it went: done');
do $$ begin perform pg_temp.call('w1', $q$select public.sheet_writing(:tab, '{}')$q$); perform pg_temp.written('w1', 'a'); end $$;
select is(pg_temp.call('w1', 'select public.sheet_tab_begin(:tab, :head, 1)') -> 'writing', 'null', 'or written, in one call as before: the function that is installed now does it so');
select is(pg_temp.call('w1', $q$select public.sheet_writing(:tab, '{}', gen_random_uuid())$q$), '"false"', 'a run that lost its turn is told so');
select matches(pg_temp.act(1, format('select public.sheet_writing(%L, null)', pg_temp.sheet_id('w1'))) || pg_temp.act(1, 'select count(*) from private.sheet_writings'), '^42501.*42501', 'nobody signed in calls that or reads it, not even the Founder');
select is((select count(*)::int from public.audit_log l where l::text ~ '[^-0-9a-f]3000[^-0-9a-f]'), 0, 'and it is not copied into the history (3000 as a value, not as part of an id)');
do $$ begin
  perform pg_temp.row('w1', 'a', 2, 'test-threads', 'V4-1', null, '2026-12-01', 'upi', 'R1');
end $$;
select is(pg_temp.call('w1', 'select public.sheet_tab_begin(:tab, :head, 1)') -> 'linked', '["a"]', 'open rows that have a record are named: when nothing needed is left in them they count as gone');
-- What the panel owes a line is written also when the line was gone in between.
update public.payments set amount = 77700 where reference = 'R1';
do $$ begin
  perform pg_temp.row('w1', 'a', 2, 'test-threads', 'V4-1', '100', '2026-12-01', 'upi', 'R1'); perform pg_temp.outbox('w1');
  perform pg_temp.call('w1', $q$select public.sheet_rows_here(:tab, '{}')$q$);
end $$;
select matches(pg_temp.row('w1', 'a', 5, 'test-threads', 'V4-1', '100', '2026-12-01', 'upi', 'R1'), 'amount_inr=777', 'cut out and pasted back before the panel''s 777 was in the sheet: it is written now');

-- A change of the panel that a run finds while it takes another cell, and that did not reach the sheet: nobody can have typed over it knowingly.
do $$ begin perform pg_temp.written('w1', 'a'); perform pg_temp.row('w1', 'a', 5, 'test-threads', 'V4-1', '777', '2026-12-01', 'upi', 'R1'); end $$;
update public.payments set amount = 88800 where reference = 'R1';
select matches(pg_temp.row('w1', 'a', 5, 'test-threads', 'V4-1', '777', '2026-12-05', 'upi', 'R1'), '^saved .*amount_inr=888', 'somebody types another date, and the panel has another amount: both');
select matches(pg_temp.row('w1', 'a', 5, 'test-threads', 'V4-1', '999', '2026-12-05', 'upi', 'R1'), 'amount_inr=888', 'the 888 did not reach the sheet, and somebody types there: the panel''s stays');
select is((select amount / 100 || ' ' || received_on from public.payments where reference = 'R1'), '888 2026-12-05', 'in the record too');

-- ---------------------------------------------------------------- W-3: "this one, corrected" in a copy or a moved line
select pg_temp.live('old', 'payments', 13, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin perform pg_temp.row('old', 'k1', 2, 'test-threads', 'V4-2', '900', '2026-12-02', 'upi'); perform pg_temp.row('old', 'k2', 3, 'test-threads', 'V4-2', '950', '2026-12-03', 'upi'); perform pg_temp.off('old'); end $$;
select pg_temp.live('copy', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}', true);
select matches(pg_temp.row('copy', 'k1', 2, 'test-threads', 'V4-2', '905', '2026-12-02', 'upi'), '^refused .*Is this', 'the copy of a tab of somebody else, taken off since, with a correction: asked');
select is(pg_temp.say(1, 'copy', 'k1', '^900'), 'ok', 'this one');
select matches(pg_temp.row('copy', 'k1', 2, 'test-threads', 'V4-2', '905', '2026-12-02', 'upi'), '^saved \| Saved <time>$', 'the correction is taken');
select is(pg_temp.paid('V4-2'), '905 + 950', 'as the change it is');
select pg_temp.live('move1', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
select pg_temp.live('move2', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin perform pg_temp.row('move1', 'm1', 2, 'test-threads', 'V4-3', '500', '2026-12-01', 'upi'); perform pg_temp.call('move1', $q$select public.sheet_rows_here(:tab, '{}')$q$);
  perform pg_temp.row('move2', 'm1', 2, 'test-threads', 'V4-3', '510', '2026-12-01', 'upi'); end $$;
select is(pg_temp.say(1, 'move2', 'm1', '^500'), 'ok', 'a whole line moved with its id into another connected sheet, and corrected');
select matches(pg_temp.row('move2', 'm1', 2, 'test-threads', 'V4-3', '510', '2026-12-01', 'upi'), '^saved', 'saved');
select is(pg_temp.paid('V4-3'), '510', 'with the correction');
-- Invoices know each other by their number: there is no question, and the correction counts all the same.
select pg_temp.live('inv1', 'invoices', 13, '{brand_slug,kind,number,issued_on,due_on,amount_inr,gst_inr,total_inr}');
do $$ begin perform pg_temp.row('inv1', 'i1', 2, 'test-threads', 'tax_invoice', 'W5-1', '2026-12-01', '2026-12-31', '2000', '0', '2000'); perform pg_temp.row('inv1', 'i2', 3, 'test-threads', 'tax_invoice', 'W5-2', '2026-12-01', '2026-12-31', '3000', '0', '3000'); end $$;
select pg_temp.live('inv2', 'invoices', 1, '{brand_slug,kind,number,issued_on,due_on,amount_inr,gst_inr,total_inr}');
select matches(pg_temp.row('inv2', 'i2', 2, 'test-threads', 'tax_invoice', 'W5-2', '2026-12-01', '2026-12-31', '3300', '0', '3300'), '^waiting .*stands in another connected sheet too', 'the very line in two sheets that both run, with another amount: it waits, nothing is thrown away');
do $$ begin perform pg_temp.off('inv1'); end $$;
select matches(pg_temp.row('inv2', 'i2', 2, 'test-threads', 'tax_invoice', 'W5-2', '2026-12-01', '2026-12-31', '3300', '0', '3300') || pg_temp.row('inv2', 'i1', 3, 'test-threads', 'tax_invoice', 'W5-1', '2026-12-01', '2026-12-31', '2500', '0', '2500'), '^saved.*saved', 'the first one is taken off: both are saved');
select is((select string_agg((total / 100)::text, ' ' order by number) from public.invoices where number in ('W5-1', 'W5-2')), '2500 3300', 'with what was corrected in the copy');
select pg_temp.live('inv3', 'invoices', 1, '{brand_slug,kind,number,issued_on,due_on,amount_inr,gst_inr,total_inr}');
select matches(pg_temp.row('inv3', 'x9', 2, 'test-threads', 'tax_invoice', 'W5-1', '2026-12-01', '2026-12-31', '2600', '0', '2600'), 'Kept what the panel has for amount_inr, total_inr\. It had this one before this line; to change it, type it here again', 'typed anew under a number that is there: the panel keeps its own, and says why (W-8)');
select is((select total / 100 from public.invoices where number = 'W5-1'), 2500::bigint, 'and it does');

-- ---------------------------------------------------------------- W-4: tasks in a copy for somebody else
select pg_temp.live('t1', 'tasks', 9, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('t1', 'b', 2, 'Rev beta', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'); perform pg_temp.off('t1'); end $$;
select pg_temp.live('t2', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}', true);
select matches(pg_temp.row('t2', 'b', 2, 'Quite another title', 'test-threads', 'social_media', 'isha.test@kigantoglobal.test', '2027-02-09'), '^refused .*a row of another sheet is gone. Is this the same one, corrected', 'its hidden number is that of a row of a tab that was taken off: asked, whatever was changed');
select is(pg_temp.say(1, 't2', 'b', '^Rev beta'), 'ok', 'this one');
do $$ begin perform pg_temp.row('t2', 'b', 2, 'Quite another title', 'test-threads', 'social_media', 'isha.test@kigantoglobal.test', '2027-02-09'); end $$;
select is((select string_agg(title, ', ') from public.tasks where title in ('Rev beta', 'Quite another title')), 'Quite another title', 'one task, changed');

-- ---------------------------------------------------------------- W-5: the answer stands while the record is free
select pg_temp.live('u', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin
  perform pg_temp.row('u', 'a', 2, 'test-threads', 'V4-4', '500', '2026-12-01'); perform pg_temp.row('u', 'a', 2, null, null, null, null);
  perform pg_temp.row('u', 'b', 3, 'test-threads', 'V4-4', '600', '2026-12-02'); perform pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03');
  perform pg_temp.say(1, 'u', 'b', '^500'); perform pg_temp.say(1, 'u', 'c', '^500');
  perform pg_temp.row('u', 'b', 3, 'test-threads', 'V4-4', '600', '2026-12-02'); perform pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03');
  perform pg_temp.row('u', 'b', 3, null, null, null, null);
end $$;
select matches(pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03'), '^refused .*row 3 is no longer in the sheet', 'two lines were said to be one payment, and the one that had it is deleted: asked');
do $$ begin perform pg_temp.row('u', 'b', 3, 'test-threads', 'V4-4', '600', '2026-12-02'); end $$;
select matches(pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03'), '^refused .*row 3 has by now', 'it comes back by undo: the answer still stands');
select is(pg_temp.paid('V4-4'), '600', 'and no second payment is made');

-- ---------------------------------------------------------------- W-7: cancelled since
update public.payments set cancelled_at = now(), cancel_reason = 'typed by mistake' where invoice_id = (select id from public.invoices where number = 'V4-4');
select matches(pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03'), '^refused .*a record that is cancelled in the panel by now', 'the payment was cancelled: the row says that, not that another row has it');
select matches(pg_temp.shown(1), '"cancelled": true', 'and the page is told');
select is(pg_temp.call('u', 'select public.sheet_tab_begin(:tab, :head, 1)') #>> '{rows,c}' <> '', true, 'it is not sent again at every look');
select is(pg_temp.say(1, 'u', 'c', null), 'ok', 'another one');
select matches(pg_temp.row('u', 'c', 4, 'test-threads', 'V4-4', '610', '2026-12-03'), '^saved', 'saved');

-- ---------------------------------------------------------------- W-6: a client that the person of the tab may not open
select pg_temp.live('lead', 'tasks', 9, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('lead', 'n', 2, 'Names one', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'); end $$;
select is(pg_temp.act(9, 'select count(*) from public.brands where slug = ''sample-skincare'''), '0', 'the Team Lead may not open this client');
update public.tasks set brand_id = (select id from public.brands where slug = 'sample-skincare'), due_at = '2027-02-05 17:00+05:30' where title = 'Names one';
select is(pg_temp.act(9, 'select count(*) from public.tasks where title = ''Names one'''), '1', 'the task is moved to it, and the Team Lead still sees the task');
create table pg_temp.o as select pg_temp.call('lead', 'select public.sheet_outbox(:tab, :head)') as o;
select is((select o #>> '{0,set,due_at,v}' || ' ' || coalesce(o #>> '{0,set,brand_slug,v}', 'no client') from pg_temp.o), '2027-02-05 17:00 no client', 'the new date is written into the sheet, the client is not');
select matches((select o #>> '{0,text}' from pg_temp.o), '^Changed in the panel .*brand_slug: the panel has another one, which the person this sheet acts for may not open', 'and the row says so, without the name');
do $$ begin perform pg_temp.written('lead', 'n'); end $$;
select is(pg_temp.row('lead', 'n', 2, 'Names one, short', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-05 17:00') !~ 'sample', true, 'nor when the row is changed');
select is((select b.slug::text from public.tasks t join public.brands b on b.id = t.brand_id where t.title = 'Names one, short'), 'sample-skincare', 'the task keeps the client that it has in the panel');

-- ---------------------------------------------------------------- Sixth look (P5-SHEETS-review-6)
-- X-1: look after look, and none gets as far as the rows.
select pg_temp.live('stuck', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
create function pg_temp.told(p_tab text) returns text language sql as $$ select b.status || ' ' || coalesce(b.stopped_for, '-') from public.sheet_tabs b where b.id = pg_temp.sheet_id(p_tab); $$;
do $$ begin perform pg_temp.row('stuck', 'a', 2, 'test-threads', 'V4-5', '100', '2026-12-01'); perform pg_temp.call('stuck', $q$select public.sheet_writing(:tab, '{"cells": [["a", 1, "amount_inr", 3000]]}')$q$);
  perform pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)'); end $$;
select is(pg_temp.told('stuck'), 'live -', 'one look that did not get through: nothing is said');
update private.sheet_writings set since = clock_timestamp() - interval '4 minutes', looked_at = clock_timestamp() - interval '1 minute' where tab_id = pg_temp.sheet_id('stuck');
do $$ begin perform pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)'); end $$;
select is(pg_temp.told('stuck'), 'live -', 'nor after four minutes');
update private.sheet_writings set since = clock_timestamp() - interval '6 minutes', looked_at = clock_timestamp() - interval '1 minute' where tab_id = pg_temp.sheet_id('stuck');
do $$ begin perform pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)'); end $$;
select matches(pg_temp.told('stuck'), '^live Nothing new was taken from this tab since .*panel_state and panel_id.*tell the Portal Admin', 'after more than five the page says so, and what to do; the tab goes on trying');
select is(pg_temp.act(1, format('select count(*) from public.sheet_tabs where id = %L and stopped_for ~ ''^Nothing new''', pg_temp.sheet_id('stuck'))), '1', 'the page reads it from the field it shows already');
do $$ begin perform pg_temp.row('stuck', 'a', 2, 'test-threads', 'V4-5', '110', '2026-12-01'); end $$;
select is(pg_temp.told('stuck'), 'live -', 'a look that gets through takes it away');
update private.sheet_writings set since = clock_timestamp() - interval '6 hours', looked_at = clock_timestamp() - interval '6 hours' where tab_id = pg_temp.sheet_id('stuck');
do $$ begin perform pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)'); end $$;
select is(pg_temp.told('stuck'), 'live -', 'a pause in which nobody looked does not count');
-- X-4: after a day nobody can tell any more what a person typed since.
update private.sheet_writings set written_at = now() - interval '23 hours' where tab_id = pg_temp.sheet_id('stuck');
select is(pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)') #>> '{writing,cells,0,3}', '3000', 'what was on its way counts for a day');
update private.sheet_writings set written_at = now() - interval '25 hours' where tab_id = pg_temp.sheet_id('stuck');
select is(pg_temp.call('stuck', 'select public.sheet_tab_begin(:tab, :head, 1)') -> 'writing', '{}', 'then it is thrown away, and only every state is said again');
-- X-7
update private.sheet_writings set written_at = now() where tab_id = pg_temp.sheet_id('stuck');
select is(pg_temp.act(1, format('select ''done'' || public.sheet_tab_stop(%L)', pg_temp.sheet_id('stuck'))), 'done', 'the tab is stopped');
select is((select cells is not null from private.sheet_writings where tab_id = pg_temp.sheet_id('stuck')), true, 'the note stays: started again, the tab needs it');
select is(pg_temp.act(1, format('select ''done'' || public.sheet_disconnect(%L)', (select file_id from public.sheet_tabs where id = pg_temp.sheet_id('stuck')))), 'done', 'the file is taken off');
select is((select cells is null and since is null from private.sheet_writings where tab_id = pg_temp.sheet_id('stuck')), true, 'and nothing of its ids and amounts is left in the note');

select * from finish();
rollback;
