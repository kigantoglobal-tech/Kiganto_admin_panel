-- P5-T01, the smaller findings of the database review (20261227002000_40_security_fixes). M-1 is in 05_founder_decisions,
-- M-2 in delivery/05_round3. People by seed: 01 founder, 02 bh, 09 tl, 10 emp, 11 hr, 14 admin. Fictional rows, rolled back.
begin;
select plan(27);

create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql immutable as $$ select ('76000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- as_p: q as person n, kept: the first value it reads, "done <rows>", or the refusal.
create function pg_temp.as_p(n int, q text) returns text language plpgsql as $$
declare res text; c bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~ '^(select|with)' then execute q into res; else execute q; get diagnostics c = row_count; res := 'done ' || c; end if;
  exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
update public.people set auth_user_id = id where id in (select pg_temp.p(n) from generate_series(1, 14) n);

-- ==== L-1: what an entry held is read through functions only =====================================================
update public.settings set value = '"19:15"' where key = 'daily_update_cutoff';
update public.settings set value = '"18:30"' where key = 'daily_update_cutoff';
select is((select string_agg(a.attname, ',' order by a.attname) from pg_attribute a where a.attrelid = 'public.audit_log'::regclass and a.attnum > 0 and not a.attisdropped
             and has_column_privilege('authenticated', a.attrelid, a.attnum, 'select')), 'action,actor_id,actor_role,at,id,ip,record_id,source,table_name', 'a signed-in person may read the heads of the entries');
select is((select string_agg(distinct pg_temp.as_p(n, q), ' ') from unnest(array[1, 2, 14]) n, unnest(array['select before from public.audit_log limit 1', 'select after from public.audit_log limit 1', 'select count(*) from public.audit_log where after ->> ''key'' = ''timezone''', 'select to_jsonb(l) from public.audit_log l limit 1']) q),
  '42501: permission denied for table audit_log', 'not what they held, in a filter either: the Founder, the Business Head, the Portal Admin');
select is(pg_temp.as_p(n, 'select (count(*) > 0)::text from public.audit_log'), 'true', 'the entries are there for ' || n) from unnest(array[1, 2, 14]) n;
select is(pg_temp.as_p(n, 'select string_agg((after ->> ''value'') || '' '' || (before ->> ''value''), '', '' order by id desc) from public.config_changes(''settings'') where key = ''daily_update_cutoff'''), x, 'the changes of a setting, for ' || n)
from (values (1, '18:30 19:15, 19:15 18:30'), (2, '18:30 19:15, 19:15 18:30'), (14, '18:30 19:15, 19:15 18:30'), (11, null), (10, null)) v(n, x);
select is(pg_temp.as_p(n, 'select count(*) from public.audit_config_entries(''settings'', ''daily_update_cutoff'')'), x, 'its entries by the key, the seed''s and the two changes, for ' || n)
from (values (1, '3'), (2, '3'), (14, '3'), (11, '0'), (10, '0')) v(n, x);
select is(pg_temp.as_p(1, 'select count(*) from public.audit_config_entries(''people'', ''x'')') || pg_temp.as_p(1, 'select count(*) from public.config_changes(''people'')'), '00', 'neither function reads another table');

-- ==== L-2: documents_complete ====================================================================================
insert into public.people_private (person_id, documents_complete) values (pg_temp.p(9), false) on conflict (person_id) do update set documents_complete = false;
update public.people_private set documents_complete = true where person_id = pg_temp.p(9);
select is(pg_temp.as_p(n, format('select (i.before ->> ''documents_complete'') || '' '' || (i.after ->> ''documents_complete'') from public.audit_images(array[%s]) i', (select max(id) from public.audit_log where table_name = 'people_private' and record_id = pg_temp.p(9)))),
  '[masked] [masked, changed]', 'the mark on the documents is masked in the log: ' || n) from unnest(array[1, 2]) n;

-- ==== L-3: no estimate of the requests that only the Founder reads ===============================================
select is((select a.attstattarget::int from pg_attribute a where a.attrelid = 'public.hr_requests'::regclass and a.attname = 'founder_only'), 0, 'the planner keeps no statistics of founder_only');

-- ==== L-5: 20 requests, 50 people and 50 guests ==================================================================
select is(pg_temp.as_p(9, format('insert into public.hr_requests (person_id, summary, founder_only) select %L, ''T216 '' || g, g %% 2 = 0 from generate_series(1, 21) g', pg_temp.p(9))), '22023: hr_requests: 20 requests of one person can wait at a time', '21 requests in one statement: none');
select is(pg_temp.as_p(9, format('insert into public.hr_requests (id, person_id, summary, founder_only) select (''76000000-0000-4000-8000-'' || lpad(g::text, 12, ''0''))::uuid, %L, ''T216 '' || g, g %% 2 = 0 from generate_series(1, 20) g', pg_temp.p(9))), 'done 20', '20 can wait, the two kinds together');
select is(pg_temp.as_p(9, format('update public.hr_requests set status = ''cancelled'' where id = %L', pg_temp.f(1))) || ' ' || pg_temp.as_p(9, format('insert into public.hr_requests (person_id, summary) values (%L, ''T216 more'')', pg_temp.p(9))) || ' ' || pg_temp.as_p(9, format('update public.hr_requests set status = ''open'' where id = %L', pg_temp.f(1))),
  'done 1 done 1 22023: hr_requests: 20 requests of one person can wait at a time', 'one withdrawn makes room for one, and does not come back as the 21st');
select is(pg_temp.as_p(10, format('insert into public.hr_requests (person_id, summary) values (%L, ''T216 other'')', pg_temp.p(10))), 'done 1', 'nobody else is stopped by it');

insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, status) values (pg_temp.f(100), 'internal', 'T216 Meeting', now() + interval '3 days', now() + interval '3 days 1 hour', pg_temp.p(9), 'scheduled');
select is(pg_temp.as_p(9, format('insert into public.meeting_participants (meeting_id, external_email) select %L, ''t216.'' || g || ''@example.test'' from generate_series(1, 51) g', pg_temp.f(100))), '22023: meeting_participants: at most 50 people and 50 guests', '51 guests written straight into the table: none');
select is(pg_temp.as_p(9, format('insert into public.meeting_participants (meeting_id, external_email) select %L, ''t216.'' || g || ''@example.test'' from generate_series(1, 50) g', pg_temp.f(100))), 'done 50', '50 may come');
select is(pg_temp.as_p(9, format('insert into public.meeting_participants (meeting_id, person_id) values (%L, %L)', pg_temp.f(100), pg_temp.p(10))), 'done 1', 'and people beside them');

-- ==== L-7: a sheet without an approver ===========================================================================
insert into public.joiner_setups (id, work_email, full_name, role, created_by, status) values (pg_temp.f(110), 't216.sheet@kigantoglobal.test', 'T216 Sheet', 'employee', pg_temp.p(11), 'draft');
select is(pg_temp.as_p(10, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(110))), '42501: You cannot decide this joiner sheet', 'nobody else is told what state it is in');

select * from finish();
rollback;
