-- P5 sheets, fourth look (orchestration/reports/P5-SHEETS-review-4.md): what stands in a connected sheet, in the questions about its
-- rows and in the text that goes back into it is only what the person of the tab may read in the panel at that moment. And
-- V-2 to V-4: an answer is never turned round, a copy does not double, a held line lends its words to no other record.
-- The function sync-sheets is played by calling what it calls, as the service role; rolled back.
begin;
select plan(48);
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

-- ---------------------------------------------------------------- V-1a: the person of the tab gets another role
select pg_temp.live('fin', 'payments', 13, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin
  perform pg_temp.row('fin', 'a', 2, 'test-threads', 'V4-1', '54321', '2026-12-01', 'upi', 'UTR-SECRET');
  perform pg_temp.row('fin', 'a', 2, null, null, null, null, null, null);
  perform pg_temp.row('fin', 'b', 3, 'test-threads', 'V4-1', '54322', '2026-12-01', 'upi', 'UTR-SECRET');
end $$;
select matches(pg_temp.shown(13), '54322 rupees.*54321 rupees', 'Finance is asked about its own sheet');
create table pg_temp.page as select r.id, md5(r.choices::text || r.seen::text) as question, r.same_as as record from public.sheet_rows r where r.tab_id = pg_temp.sheet_id('fin') and r.row_key = 'b';
update public.departments set lead_person_id = pg_temp.p(2) where code = 'finance';  -- somebody else leads Finance from now on
select is(pg_temp.act(1, format('update public.people set role = ''employee'' where id = %L returning role', pg_temp.p(13))), 'employee', 'the Founder makes that person an employee');
select is((select role::text from public.people where id = pg_temp.p(13)), 'employee', 'a real change of role; the tab still has the old one, for nothing has run yet');
select is(pg_temp.act(13, 'select count(*) from public.payments'), '0', 'in the panel they read no payment now');
select is(pg_temp.shown(13), 'nothing', 'and no question either');
select is(left(pg_temp.act(13, (select format('select public.sheet_row_answer(%L, %L, %L)', id, question, record) from pg_temp.page)), 5), '42501', 'nor may they answer the one that is still on their screen');
select is(pg_temp.act(13, 'select count(*) from public.sheet_rows'), '0', 'the rows of the sheet, with what the panel says about them, are closed to them too');
select is(pg_temp.shown(1), 'nothing', 'the tab has to be taken over again first: until then it asks nobody');
select pg_temp.run(format('select public.sheet_claim(1, %L)', (select file_id from public.sheet_tabs where id = pg_temp.sheet_id('fin'))));
select matches((select status || ' ' || stopped_for from public.sheet_tabs where id = pg_temp.sheet_id('fin')), '^stopped .*another role', 'the next look stops it');
select is(pg_temp.shown(13) || ' ' || pg_temp.shown(1), 'nothing nothing', 'still nothing');

-- ---------------------------------------------------------------- V-1b: a record goes out of sight of a Team Lead
select pg_temp.live('lead', 'tasks', 9, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('lead', 't', 2, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'); end $$;
select is(pg_temp.rec('lead', 't') is not null, true, 'a task of the Team Lead''s sheet');
create table pg_temp.task as select pg_temp.rec('lead', 't') as id;
grant select on pg_temp.task to authenticated, service_role;
do $$ begin perform pg_temp.written('lead', 't'); perform pg_temp.row('lead', 't', 2, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-01'); end $$;
update public.tasks set title = 'Edit the reel for spring - SECRET plan', department_id = (select id from public.departments where code = 'management'), brand_id = null, assignee_id = pg_temp.p(2), reviewer_id = null, assigned_by = pg_temp.p(1), created_by = pg_temp.p(1)
where id = (select id from pg_temp.task);
select is(pg_temp.act(9, 'select count(*) from public.tasks where id = (select id from pg_temp.task)'), '0', 'it is moved to the management: the Team Lead does not see it any more');
select is(pg_temp.outbox('lead'), 'nothing', 'nothing of it is written into the sheet');
select matches(pg_temp.row('lead', 't', 2, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-02'), '^refused .*may not see this record[^=]*$', 'nor when somebody changes the row: it says why nothing is taken, and names nothing');
select is((select due_at::date::text from public.tasks where id = (select id from pg_temp.task)), '2027-02-01', 'and the task keeps its date');
do $$ begin perform pg_temp.row('lead', 't', 2, null, null, null, null, null); end $$;
select matches(pg_temp.row('lead', 'u', 3, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^refused .*the person this sheet acts for may not see', 'cut, pasted and corrected: it may be that record, and the row does not say which');
select is(pg_temp.shown(9) !~ 'SECRET|bharat', true, 'the Team Lead is not shown it');
select matches(pg_temp.shown(1), 'SECRET', 'the Founder is, and can say what it is');
select is(pg_temp.say(9, 'lead', 'u', null) ~ '^(42501|no question)', true, 'the Team Lead cannot answer about what they do not see');
select is(pg_temp.say(1, 'lead', 'u', 'SECRET'), 'ok', 'the Founder says: this one');
select is(pg_temp.row('lead', 'u', 3, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), 'nothing new', 'nothing is taken for a record the person may not see; the row goes on saying so');
select is((select r.record_id is null and r.message ~ 'may not see it now.*take the line out here' from public.sheet_rows r where r.tab_id = pg_temp.sheet_id('lead') and r.row_key = 'u'), true, 'and what to do');
select is(pg_temp.say(1, 'lead', 'u', null), 'ok', 'the Founder can still say: another one');
select matches(pg_temp.row('lead', 'u', 3, 'Edit the reel for spring', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-03'), '^saved', 'so the row is not stuck');
select is((select title from public.tasks where id = (select id from pg_temp.task)), 'Edit the reel for spring - SECRET plan', 'and the other task is what it was');

-- The same in every cell as a record out of sight: asked as well, not refused for good.
do $$ begin perform pg_temp.row('lead', 'w', 5, 'Cut the teaser', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-08'); perform pg_temp.row('lead', 'w', 5, null, null, null, null, null); end $$;
create function pg_temp.gone_from_sight(p_title text) returns void language sql as $$
  update public.tasks set department_id = (select id from public.departments where code = 'management'), brand_id = null, assignee_id = pg_temp.p(2), reviewer_id = null, assigned_by = pg_temp.p(1), created_by = pg_temp.p(1) where title = p_title; $$;
select pg_temp.gone_from_sight('Cut the teaser');
select matches(pg_temp.row('lead', 'x', 6, 'Cut the teaser', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-08'), '^refused .*may not see it now', 'pasted back as it was, after the task went out of sight');
select is(pg_temp.say(1, 'lead', 'x', null), 'ok', 'the Founder says it is another one');
select matches(pg_temp.row('lead', 'x', 6, 'Cut the teaser', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-02-08'), '^saved', 'and it is saved');

-- ---------------------------------------------------------------- V-1c: an id of somebody else's old sheet
select pg_temp.live('boss', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin
  perform pg_temp.row('boss', 'p1', 2, 'Plan the summer campaign', null, 'management', 'bharat.test@kigantoglobal.test', '2027-03-01');
  perform pg_temp.row('boss', 'p2', 3, 'Second thing', null, 'management', 'bharat.test@kigantoglobal.test', '2027-03-02');
end $$;
update public.sheet_tabs set status = 'off' where id = pg_temp.sheet_id('boss');
select pg_temp.live('lead2', 'tasks', 9, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin perform pg_temp.row('lead2', 'p2', 2, 'Something of my own', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-03-05'); end $$;
select is((select count(*)::int from public.sheet_rows r where r.tab_id = pg_temp.sheet_id('boss')), 2, 'the rows of the Founder''s old tab stay where they are');
select is((select string_agg(k.title, ', ' order by k.title) from public.tasks k join public.sheet_rows r on r.record_id = k.id where r.row_key in ('p1', 'p2') and r.tab_id = pg_temp.sheet_id('boss')), 'Plan the summer campaign, Second thing', 'and their tasks what they were');
do $$ begin perform pg_temp.row('lead2', 'n', 3, 'Plan the summer campaign, new', null, 'social_media', 'jai.test@kigantoglobal.test', '2027-03-01'); end $$;
select is(pg_temp.shown(9) !~ 'bharat|management', true, 'and none of them is shown as a choice');

-- (Hidden ids are never the same in two sheets by chance, so these have names of their own from here on.)
-- ---------------------------------------------------------------- V-2: the same answer twice
select pg_temp.live('two', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin
  perform pg_temp.row('two', 'two-a', 2, 'test-threads', 'V4-2', '500', '2026-12-01'); perform pg_temp.row('two', 'two-a', 2, null, null, null, null);
  perform pg_temp.row('two', 'two-b', 3, 'test-threads', 'V4-2', '600', '2026-12-02'); perform pg_temp.row('two', 'two-c', 4, 'test-threads', 'V4-2', '610', '2026-12-03');
end $$;
select is(pg_temp.say(1, 'two', 'two-b', '^500') || ' ' || pg_temp.say(1, 'two', 'two-c', '^500'), 'ok ok', 'two lines, and both are said to be the missing payment');
select matches(pg_temp.row('two', 'two-b', 3, 'test-threads', 'V4-2', '600', '2026-12-02'), '^saved', 'the first one takes it');
select matches(pg_temp.row('two', 'two-c', 4, 'test-threads', 'V4-2', '610', '2026-12-03'), '^refused .*row 3', 'the second one is told that row 3 has it, and is asked again');
select is(pg_temp.paid('V4-2'), '600', 'never saved as a new one against the answer');
select matches(pg_temp.row('two', 'two-c', 4, 'test-threads', 'V4-2', '620', '2026-12-03'), '^(refused|nothing new)', 'not when it is changed either');
select is(pg_temp.paid('V4-2'), '600', 'still one payment');
select is(pg_temp.say(1, 'two', 'two-c', null), 'ok', 'it is another one after all');
select matches(pg_temp.row('two', 'two-c', 4, 'test-threads', 'V4-2', '620', '2026-12-03'), '^saved', 'then it is saved');
select is(pg_temp.paid('V4-2'), '600 + 620', 'as a second payment');

-- ---------------------------------------------------------------- V-3: a copy without its last two columns
select pg_temp.live('orig', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}');
do $$ begin perform pg_temp.row('orig', 'orig-a', 2, 'test-threads', 'V4-3', '500', '2026-12-01', 'upi'); perform pg_temp.row('orig', 'orig-b', 3, 'test-threads', 'V4-3', '800', '2026-12-09', 'upi'); end $$;
select pg_temp.live('copy', 'payments', 1, '{brand_slug,invoice_number,amount_inr,received_on,method,reference}', true);
select matches(pg_temp.row('copy', 'x', 2, 'test-threads', 'V4-3', '550', '2026-12-01', 'upi'), '^refused .*another connected sheet', 'an amount corrected in the copy, no reference, no id: asked');
select is(pg_temp.paid('V4-3'), '500 + 800', 'and not counted twice');
select matches(pg_temp.row('copy', 'z', 4, 'test-threads', 'V4-3', '75', '2026-12-21', 'upi'), '^saved', 'nor does the same method of payment make it one of the others');
select matches(pg_temp.row('copy', 'y', 3, 'test-threads', 'V4-3', '70', '2026-12-20', 'cash'), '^saved', 'a payment that has only the invoice in common is simply new');
select matches(pg_temp.row('orig', 'orig-c', 4, 'test-threads', 'V4-3', '500', '2026-12-02', 'upi'), '^saved', 'nor is an instalment in the same sheet asked about');

-- ---------------------------------------------------------------- V-4: words typed into a held line
select pg_temp.live('held', 'tasks', 1, '{title,brand_slug,department_code,assignee_work_email,due_at}');
do $$ begin
  perform pg_temp.row('held', 'k1', 2, 'Alpha', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-06-01');
  perform pg_temp.row('held', 'k2', 3, 'Beta', 'demo-foods', 'social_media', 'isha.test@kigantoglobal.test', '2027-06-02');
  perform pg_temp.row('held', 'k3', 4, 'Gamma', 'test-threads', 'social_media', 'jai.test@kigantoglobal.test', '2027-06-03');
  perform pg_temp.row('held', 'k1', 2, 'Beta', 'demo-foods', 'social_media', 'isha.test@kigantoglobal.test', '2027-06-02');
  perform pg_temp.row('held', 'k1', 2, 'Quite another thing', 'demo-foods', 'social_media', 'isha.test@kigantoglobal.test', '2027-06-20');
end $$;
select is((select held from public.sheet_rows where tab_id = pg_temp.sheet_id('held') and row_key = 'k1'), true, 'a line that is held, and somebody types on in it');
select matches(pg_temp.row('held', 'k3', 4, 'Quite another thing', 'demo-foods', 'social_media', 'isha.test@kigantoglobal.test', '2027-06-20'), '^refused .*those of row 2', 'its words are sorted beside the id of another task: held as well');
select is((select string_agg(k.title, ', ' order by r.row_key) from public.tasks k join public.sheet_rows r on r.record_id = k.id where r.tab_id = pg_temp.sheet_id('held')), 'Alpha, Beta, Gamma', 'no task gets the text of another');

select * from finish();
rollback;
