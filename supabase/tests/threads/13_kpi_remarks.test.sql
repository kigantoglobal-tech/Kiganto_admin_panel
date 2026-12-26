-- P4-T04: remarks on a KPI (docs/03 §2, docs/04 §3 note 9). HR reads no KPI made of money, and no remark on one either:
-- not the remark, its messages, people, files, count, rights or notification. Everything else stays as it was. The link
-- of a KPI remark names whose scorecard it is. Fixtures are fictional and rolled back.
begin;
select plan(20);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('41300000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- One value, or the row count when q returns nothing of its own; the SQLSTATE when it is refused.
create function pg_temp.as_(n int, q text, p_count boolean default false) returns text language plpgsql as $$
declare
  res text;
  c bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if p_count then
      execute q;
      get diagnostics c = row_count;
      res := c::text;
    else
      execute q into res;
    end if;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- By the Business Head on the Founder's scorecard: T1 on the pipeline (money), T2 on project health. HR is number 11.
create function pg_temp.raise(p_t int, p_code text) returns text language sql as $$
  select pg_temp.as_(2, format($q$insert into public.threads (id, record_type, record_id, page_key, type, anchor) values (%L, 'kpi', %L, 'performance', 'question', 'kpi:%s')$q$, pg_temp.t(p_t), pg_temp.p(1), p_code), true)
      || pg_temp.as_(2, format($q$insert into public.thread_messages (thread_id, author_id, body) values (%L, public.current_person_id(), 'Why is it so low?')$q$, pg_temp.t(p_t)), true) $$;
select is(pg_temp.raise(1, 'FND-04') || ' ' || pg_temp.raise(2, 'FND-01'), '11 11', 'two remarks on the Founder''s scorecard, one on money');

create function pg_temp.reads(p_table text, p_column text) returns text language sql as $$
  select string_agg(pg_temp.as_(n, format('select count(*) filter (where %1$I = %2$L) || ''/'' || count(*) filter (where %1$I = %3$L) from public.%4$I', p_column, pg_temp.t(1), pg_temp.t(2), p_table)), ' ' order by n) from generate_series(1, 14) n $$;
select is(array[pg_temp.reads('threads', 'id'), pg_temp.reads('thread_messages', 'thread_id')], array_fill('1/1 1/1 0/0 0/0 0/0 0/0 0/0 0/0 0/0 0/0 0/1 0/0 0/0 0/0'::text, array[2]),
  'all 14 roles, the remark and its messages: the Founder and the Business Head read both; HR only the one that is not on money');
select is(pg_temp.as_(11, format('select count(*) from public.thread_participants where thread_id = %L', pg_temp.t(1))), '0', 'HR sees not who is in it');
select is(array[pg_temp.as_(11, format('select * from public.thread_rights(%L)', pg_temp.t(1)), true), pg_temp.as_(11, format('select * from public.thread_rights(%L)', pg_temp.t(2)), true)], '{0,1}'::text[], 'nor what may be done with it');
select is(pg_temp.as_(11, format('select public.can_see_thread(%L) || '' '' || public.can_see_record(''thread'', %1$L) || '' '' || public.can_use_realtime_topic(''thread:%1$s'')', pg_temp.t(1))), 'false false false', 'nor its files, an alert about it, or who is typing');

create function pg_temp.badge(p_n int, p_anchor text) returns text language sql as $$
  select pg_temp.as_(p_n, format('select open_count from public.thread_badges_for(%L)', jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('record_type', 'kpi', 'record_id', pg_temp.p(1), 'anchor', p_anchor))))) $$;
select is(array[pg_temp.badge(11, 'kpi:FND-04'), pg_temp.badge(11, 'kpi:FND-01'), pg_temp.badge(11, null)], '{0,1,1}'::text[], 'the count on a tile, and of the whole scorecard, leaves it out for HR');
select is(array[pg_temp.badge(2, 'kpi:FND-04'), pg_temp.badge(2, 'kpi:FND-01'), pg_temp.badge(2, null)], '{1,1,2}'::text[], 'and not for the Business Head');

-- Writing, and who may be asked in.
select is(left(pg_temp.as_(11, format($q$insert into public.threads (record_type, record_id, page_key, type, anchor) values ('kpi', %L, 'performance', 'note', 'kpi:FND-04')$q$, pg_temp.p(1)), true), 5), '42501', 'HR starts no remark on a money KPI');
select is(pg_temp.as_(11, format($q$insert into public.threads (record_type, record_id, page_key, type, anchor) values ('kpi', %L, 'performance', 'note', 'kpi:FND-05')$q$, pg_temp.p(1)), true), '1', 'on another one as before');
select is(left(pg_temp.as_(11, format($q$insert into public.thread_messages (thread_id, author_id, body) values (%L, public.current_person_id(), 'Hello')$q$, pg_temp.t(1)), true), 5), '42501', 'nor answers in it');
select alike(pg_temp.as_(2, format($q$insert into public.thread_messages (thread_id, author_id, body, mentions) values (%L, public.current_person_id(), 'See this', array[%L]::uuid[])$q$, pg_temp.t(1), pg_temp.p(11)), true), '42501 %can''t see this record%', 'mentioning HR there is refused');
select is(pg_temp.as_(2, format('select string_agg(can_see::text, '','') from public.thread_mention_check(''kpi'', %L, ''kpi:FND-04'', array[%L, %1$L]::uuid[])', pg_temp.p(1), pg_temp.p(11))), 'true,false', 'the composer says so when it asks with the KPI');
select alike(pg_temp.as_(2, format($q$insert into public.threads (record_type, record_id, page_key, type, anchor, assignee_id) values ('kpi', %L, 'performance', 'question', 'kpi:FND-04', %L)$q$, pg_temp.p(1), pg_temp.p(11)), true), '42501 %can''t see this record%', 'and a remark there cannot be given to HR');

-- HR in it all the same (added before this rule): nothing more is sent to them, in the panel or in the digest.
insert into public.thread_participants (thread_id, person_id, role) values (pg_temp.t(1), pg_temp.p(11), 'watcher'), (pg_temp.t(2), pg_temp.p(11), 'watcher');
select is(pg_temp.as_(2, format($q$insert into public.thread_messages (thread_id, author_id, body) values (%L, public.current_person_id(), 'One more'), (%L, public.current_person_id(), 'One more')$q$, pg_temp.t(1), pg_temp.t(2)), true), '2', 'a reply on each');
select is((select string_agg(distinct (thread_id = pg_temp.t(2))::text, ',') from public.notifications where recipient_id = pg_temp.p(11) and thread_id in (pg_temp.t(1), pg_temp.t(2))), 'true', 'tells HR about the second only');
update public.threads set assignee_id = pg_temp.p(11) where id in (pg_temp.t(1), pg_temp.t(2));
select is((select string_agg(i ->> 'link', ' ') from jsonb_array_elements(delivery.digest_items(pg_temp.p(11), now())) s, jsonb_array_elements(s -> 'items') i where i ->> 'link' like '/kpis/%'),
  '/kpis/FND-01/person/' || pg_temp.p(1) || '?thread=' || pg_temp.t(2), 'nor lists it in the digest, even when it is theirs');

-- ---- the link names the scorecard ------------------------------------------------------------------------------
select is((select string_agg(distinct link_path || '?' || link_query, ' ') from public.notifications where thread_id = pg_temp.t(1) and recipient_id = pg_temp.p(1) and kind = 'remark_assigned'),
  (select link_path || '?' || link_query from public.notifications where thread_id = pg_temp.t(1) and recipient_id = pg_temp.p(1) and kind = 'remark_assigned' limit 1), 'one notification to the owner');
select alike((select link_path || '?' || link_query from public.notifications where thread_id = pg_temp.t(1) and recipient_id = pg_temp.p(1) order by created_at limit 1), '/kpis/FND-04/person/' || pg_temp.p(1) || '?thread=' || pg_temp.t(1) || '%', 'the notification opens that KPI of that person, with the remark');
select is((select array[(threads.record_facts('kpi', d.id, 'performance', 'kpi:OPS-04')).o_link_path = '/kpis/OPS-04/department/' || d.id, (threads.record_facts('kpi', d.unit_id, 'performance', 'kpi:OPS-04')).o_link_path = '/kpis/OPS-04/unit/' || d.unit_id]
           from public.departments d where d.code = 'studio'), '{t,t}'::boolean[], 'of a department and of a unit too');

-- ---- nobody forgets the KPI ------------------------------------------------------------------------------------
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
                   where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'threads'::regnamespace, 'delivery'::regnamespace, 'access'::regnamespace, 'alerts'::regnamespace)
                     and p.prosrc ~ '(can_see_thread_record|person_sees|record_readers|thread_mention_check)\([^;]*(\mt|\mth|\mnew)\.record_id, *(\mt|\mth|\mnew)\.page_key'
                     and p.prosrc !~ 'threads\.spot\(th\.record_type, th\.page_key, th\.anchor\) as page_key into t' $$,
  'every function that asks who sees a stored remark gives its KPI (threads.spot): a new one that gives the page alone fails here');

select * from finish();
rollback;
