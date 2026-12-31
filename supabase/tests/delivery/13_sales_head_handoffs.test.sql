-- The Head of Sales answers the handoffs to Sales and Sales Operations (20261231011000_08_sales_head_handoffs; Q-50, docs/02 F9):
-- as a Team Lead those to a department they lead. Every role is tried on a handoff to every department, without the new rule
-- and with it. Fictional rows, rolled back.
begin;
select plan(34);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('saleshandoffs:' || p)::uuid $$;
create function pg_temp.d(p text) returns uuid language sql stable as $$ select id from public.departments where code = p $$;
create temp table who_ as select n, w from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(w, n);
-- What a statement answers to this person, and nothing of it stays: "yes" (rows were hit), else "no".
create function pg_temp.may(p uuid, q text) returns text language plpgsql as $$
declare
  c bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    raise exception using errcode = 'XX999', message = case when c > 0 then 'yes' else 'no' end;
  exception when sqlstate 'XX999' then res := sqlerrm; when others then res := 'no';
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- What a query answers, or the words of the refusal; what it did stays.
create function pg_temp.says(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- To every department, asked by the Team Lead of Social media (to that one by the Business Head); and those that are not so simple.
create temp table h_ (k text, f text, t text, by_ int, s text, id uuid);
insert into h_ (k, f, t, by_, s)
select d.code, case d.code when 'social_media' then 'seo' else 'social_media' end, d.code, case d.code when 'social_media' then 2 else 9 end, 'requested' from public.departments d
union all values ('accepted', 'social_media', 'sales', 9, 'accepted'), ('ops accepted', 'social_media', 'sales_ops', 9, 'accepted'), ('done', 'social_media', 'sales', 9, 'done'), ('declined', 'social_media', 'sales', 9, 'declined'),
  ('own', 'sales', 'sales_ops', 5, 'requested'), ('within', 'sales', 'sales_ops', 2, 'requested'), ('out', 'sales', 'seo', 2, 'requested'), ('out accepted', 'sales_ops', 'seo', 2, 'accepted');
update h_ set id = pg_temp.i(k);
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, decline_reason, accepted_by, accepted_at, created_at)
select h.id, pg_temp.d(h.f), pg_temp.d(h.t), pg_temp.p(h.by_), private.today() + 5, h.s::public.handoff_status, case h.s when 'declined' then 'Busy' end,
       case when h.s in ('accepted', 'done') then pg_temp.p(2) end, case when h.s in ('accepted', 'done') then now() end, now() - interval '9 days' from h_ h;

create temp table tries (act text, q text);
insert into tries values
  ('read', 'select 1 from public.handoffs where id = %1$L'), ('record', 'select 1 where public.can_see_thread_record(''handoff'', %1$L, null)'),
  ('accept', 'update public.handoffs set status = ''accepted'' where id = %1$L'), ('decline', 'update public.handoffs set status = ''declined'', decline_reason = ''Busy'' where id = %1$L'),
  ('accept for sales', format('select * from public.accept_handoff(%%1$L, %L, now() + interval ''2 days'')', pg_temp.p(6))),
  ('accept for agency', format('select * from public.accept_handoff(%%1$L, %L, now() + interval ''2 days'')', pg_temp.p(10))),
  ('done', 'update public.handoffs set status = ''done'', notes_complete = true where id = %1$L'), ('notes', 'update public.handoffs set notes_complete = true where id = %1$L'),
  ('day', 'update public.handoffs set due_on = due_on + 1 where id = %1$L'), ('turn', format('update public.handoffs set to_department_id = %L where id = %%1$L', pg_temp.d('finance'))),
  ('take', 'update public.handoffs set requested_by = public.current_person_id() where id = %1$L'), ('brand', 'update public.handoffs set brand_id = ''b0000000-0000-4000-8000-000000000001'' where id = %1$L');
create function pg_temp.waits(p uuid, h uuid) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select case when exists (select 1 from private.home_waiting() w where w.key = 'handoff' and w.record_id = h) then 'yes' else 'no' end into res;
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.world() returns table (act text, who text, whose text, may text) language sql as $$
  select t.act, u.w, h.k, pg_temp.may(pg_temp.p(u.n::int), format(t.q, h.id)) from tries t cross join pg_temp.who_ u cross join pg_temp.h_ h
  union all select 'home', u.w, h.k, pg_temp.waits(pg_temp.p(u.n::int), h.id) from pg_temp.who_ u cross join pg_temp.h_ h
  union all select 'ask', u.w, d.code, pg_temp.may(p.id, format('insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on) values (%L, %L, public.current_person_id(), private.today() + 5)', p.department_id, d.id))
    from pg_temp.who_ u join public.people p on p.id = pg_temp.p(u.n::int) cross join public.departments d $$;
create temp table now_ as select * from pg_temp.world();
-- END OF THE WORLD (the report compares this table with the one of the database before the migration)

-- The same company without the new rule: nobody heads Sales.
create temp table def_ as select pg_get_functiondef('private.heads_sales(boolean)'::regprocedure) as def;
create or replace function private.heads_sales(p_answers boolean) returns boolean language sql stable as $$ select false $$;
create temp table before_ as select * from pg_temp.world();
do $$ begin execute (select def from def_); end $$;

select is((select count(*)::int from now_), 14 * (13 * 22 + 14), 'every role was tried on every handoff');
select is((select coalesce(string_agg(who || ' ' || act || ' ' || whose, ', '), 'nobody') from before_ b join now_ n using (act, who, whose) where b.may = 'yes' and n.may = 'no'), 'nobody', 'nobody lost anything');
select is((select string_agg(distinct who, ' ') from before_ b join now_ n using (act, who, whose) where b.may <> n.may), 'hos', 'and only the Head of Sales gained');
create function pg_temp.can(p_who text, p_act text) returns text language sql as $$
  -- Setting the status it has already is no answer.
  select coalesce(string_agg(n.whose, ', ' order by n.whose), 'nothing') from now_ n left join h_ h on h.k = n.whose
  where n.act = $2 and n.who = $1 and n.may = 'yes' and h.s is distinct from (case n.act when 'accept' then 'accepted' when 'decline' then 'declined' when 'done' then 'done' end) $$;
select is(array(select pg_temp.can('hos', a) from unnest('{accept,decline,"accept for sales"}'::text[]) a), '{"sales, sales_ops, within","sales, sales_ops, within","accepted, ops accepted, sales, sales_ops, within"}'::text[],
  'they accept and decline what is asked of Sales and Sales Operations, and make the task later; not what they asked for themselves, nor a closed one, nor one to another department');
select is(pg_temp.can('hos', 'done'), 'accepted, ops accepted', 'and mark it done with its notes');
select is(pg_temp.can('hos', 'accept for agency'), 'nothing', 'the task is for one of their people');
select is(array(select pg_temp.can('hos', a) from unnest('{day,turn,take,brand,ask}'::text[]) a), '{own,nothing,own,nothing,nothing}'::text[], 'no other day, department, person or client on it (the day of what they asked for is theirs, as before), and they ask for none');
select is(pg_temp.can('hos', 'home'), 'sales, sales_ops, within', 'the same stand under Waiting for my decision');
select is((select string_agg(u.w, ',' order by u.n) from who_ u where pg_temp.can(u.w, 'home') is distinct from pg_temp.can(u.w, 'accept')), null, 'for every role the home lists exactly what they can accept');
select is(pg_temp.can('hos', 'read'), 'accepted, declined, done, ops accepted, out, own, sales, sales_ops, within', 'they read what is asked of the two; of what the two asked for, as before, only what their own department did');
select is((select string_agg(u.w, ',' order by u.n) from who_ u where pg_temp.can(u.w, 'read') is distinct from pg_temp.can(u.w, 'record')), null, 'the list and the check of one say the same for every role (remarks and alerts go by it)');
select is((select string_agg(who, ',' order by who) from now_ where act = 'accept' and whose = 'sales' and may = 'yes') || ' / ' || (select string_agg(who, ',' order by who) from now_ where act = 'accept' and whose = 'own' and may = 'yes'),
  'bh,founder,hos / bh,founder', 'the Business Head and the Founder answer them too, and what the Head of Sales asked for');

-- As a Team Lead, word for word: the same questions about a Team Lead and their own department.
insert into h_ values ('tl asks', 'social_media', 'seo', 9, 'requested', pg_temp.i('tl asks')), ('tl accepted', 'seo', 'social_media', 2, 'accepted', pg_temp.i('tl accepted'));
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status) select h.id, pg_temp.d(h.f), pg_temp.d(h.t), pg_temp.p(h.by_), private.today() + 5, h.s::public.handoff_status from h_ h where h.k in ('tl asks', 'tl accepted');
create function pg_temp.acts(n int, k text) returns text language sql as $$
  select string_agg(t.act, ',' order by t.act) from tries t where t.act not like 'accept for%' and pg_temp.may(pg_temp.p(n), format(t.q, pg_temp.i(k))) = 'yes' $$;
select is(array[pg_temp.acts(5, 'sales'), pg_temp.acts(5, 'accepted')], array[pg_temp.acts(9, 'social_media'), pg_temp.acts(9, 'tl accepted')], 'exactly what a Team Lead does with a handoff to their department');

-- ---- with the task ----
select is(pg_temp.says(pg_temp.p(5), format('select created::text from public.accept_handoff(%L, %L, now() + interval ''2 days'')', pg_temp.i('sales'), pg_temp.p(10))), 'accept_handoff: choose somebody of Sales or Sales Operations', 'the words when it is somebody else''s person');
select is(pg_temp.says(pg_temp.p(5), format('select created::text from public.accept_handoff(%L, %L, now() + interval ''2 days'', ''Call them'', ''Ask for the brief'')', pg_temp.i('sales'), pg_temp.p(6))), 'true', 'accepted with the task');
select is((select concat_ws(' ', h.status, right(h.accepted_by::text, 2), right(t.assignee_id::text, 2), right(t.assigned_by::text, 2), d.code, t.title) from public.handoffs h join public.tasks t on t.id = h.task_id join public.departments d on d.id = t.department_id where h.id = pg_temp.i('sales')),
  'accepted 05 06 05 sales Call them', 'one task, in the department that was asked, for their person');
select is(pg_temp.says(pg_temp.p(5), format('select created::text from public.accept_handoff(%L, %L, now() + interval ''2 days'')', pg_temp.i('sales'), pg_temp.p(7))), 'false', 'a second try makes no second one');
select is(pg_temp.says(pg_temp.p(5), format('select created::text from public.accept_handoff(%L, %L, now() + interval ''2 days'')', pg_temp.i('sales_ops'), pg_temp.p(7))), 'true', 'the same for Sales Operations');
select is(pg_temp.says(pg_temp.p(5), format('update public.handoffs set status = ''done'', notes_complete = true where id = %L returning status::text', pg_temp.i('sales'))), 'done', 'closed with its notes');
select matches(pg_temp.says(pg_temp.p(5), format('update public.handoffs set status = ''declined'' where id = %L', pg_temp.i('within'))), 'handoffs_decline_reason_given', 'a decline says why');

-- ---- stand-ins (F17), as for a Team Lead ----
insert into public.departments (id, unit_id, code, name, lead_person_id) select pg_temp.i('dep'), unit_id, 'sh_dep', 'SH department', pg_temp.p(9) from public.departments where code = 'finance';
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status) values
  (pg_temp.i('to tl'), pg_temp.d('seo'), pg_temp.i('dep'), pg_temp.p(2), private.today() + 5, 'requested'), (pg_temp.i('to hos'), pg_temp.d('seo'), pg_temp.d('sales'), pg_temp.p(2), private.today() + 5, 'requested');
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on)
select pg_temp.i('tl2'), pg_temp.i('tl2'), 'sh.tl2@kigantoglobal.test', 'SH tl2', 'team_lead', d.unit_id, d.id, pg_temp.p(2), 'active', '2024-01-01' from public.departments d where d.code = 'tech';
create temp table cov_ as select * from (values ('dmh', pg_temp.p(3)), ('oh', pg_temp.p(4)), ('am', pg_temp.p(8)), ('tl2', pg_temp.i('tl2')), ('emp', pg_temp.p(10)), ('hr', pg_temp.p(11)), ('fin', pg_temp.p(13)), ('admin', pg_temp.p(14))) v(w, id);
create function pg_temp.covers(p_from uuid, p_h text, p_what text) returns text language plpgsql as $$
declare c record; res text := '';
begin
  for c in select * from cov_ order by w loop
    insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i('cover'), p_from, c.id, private.today(), private.today(), array[p_what]);
    res := res || c.w || ':' || case when pg_temp.may(c.id, format('select 1 from public.handoffs where id = %L', pg_temp.i(p_h))) = 'yes' then 'r' else '' end
      || case when pg_temp.may(c.id, format('update public.handoffs set status = ''accepted'' where id = %L', pg_temp.i(p_h))) = 'yes' then 'a' else '' end
      || case when pg_temp.waits(c.id, pg_temp.i(p_h)) = 'yes' then 'h' else '' end || ' ';
    delete from public.delegations where id = pg_temp.i('cover');
  end loop;
  return btrim(res);
end $$;
select is(pg_temp.covers(pg_temp.p(5), 'to hos', 'approvals'), pg_temp.covers(pg_temp.p(9), 'to tl', 'approvals'), 'whoever covers for the Head of Sales has what a cover of a Team Lead has, whatever their role');
select is(pg_temp.covers(pg_temp.p(5), 'to hos', 'approvals'), 'admin: am:r dmh:rah emp:r fin:r hr:r oh:rah tl2:rah', 'which is: a Team Lead or a head of a unit reads and answers it and has it on the home (r, a, h); others only read it');
select is(pg_temp.covers(pg_temp.p(5), 'to hos', 'remarks'), 'admin: am: dmh:r emp: fin: hr: oh:r tl2:', 'a cover of remarks gives nothing (the Operations Head reads every handoff, the Digital Marketing Head those of SEO)');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.i('cover'), pg_temp.p(5), pg_temp.i('tl2'), private.today(), private.today(), '{approvals}');
select is(pg_temp.may(pg_temp.i('tl2'), format('update public.handoffs set status = ''accepted'' where id = %L', pg_temp.i('own'))) || pg_temp.waits(pg_temp.i('tl2'), pg_temp.i('own')), 'nono', 'and never what the one they cover for asked');
select is(pg_temp.says(pg_temp.i('tl2'), format('select created::text from public.accept_handoff(%L, %L, now() + interval ''2 days'')', pg_temp.i('to hos'), pg_temp.p(10))), 'accept_handoff: choose somebody of Sales or Sales Operations', 'for the people of the Head of Sales, too');
delete from public.delegations where id = pg_temp.i('cover');

-- ---- the alert about one that nobody answers ----
create function pg_temp.owners() returns text language sql as $$ select string_agg(d.code || '=' || coalesce((select p.role::text from public.people p where p.id = alerts.handoff_owner(d.id)), '-'), ' ' order by d.code) from public.departments d where d.code in ('sales', 'sales_ops', 'seo', 'finance', 'studio') $$;
select is(pg_temp.owners(), 'finance=finance sales=sales_head sales_ops=sales_head seo=digital_marketing_head studio=operations_head', 'to the lead of the department, for Sales Operations without one to the Head of Sales; the others as before');
select is((select string_agg(split_part(r.detail, '; ', 2), ' | ' order by r.detail) from (select x.detail from alerts.rule_handoff_not_accepted(now()) x where x.record_id in (pg_temp.i('within'), pg_temp.i('own'))) r),
  (select repeat('not yet accepted by ' || alerts.name_of(pg_temp.p(5)) || ' | ', 1) || 'not yet accepted by ' || alerts.name_of(pg_temp.p(5))), 'and says who, not that nobody could');
select is((select count(*)::int from alerts.rule_handoff_not_accepted(now()) x where x.record_id = pg_temp.i('within')), 1, 'once for each handoff');
update public.people set employment_status = 'exited', exit_on = private.today() - 1 where id = pg_temp.p(5);
select is(pg_temp.owners(), 'finance=finance sales=operations_head sales_ops=operations_head seo=digital_marketing_head studio=operations_head', 'without a Head of Sales as before: the head of the unit, else the Operations Head');
update public.people set employment_status = 'exited', exit_on = private.today() - 1 where id = pg_temp.p(4);
select is(pg_temp.owners(), 'finance=finance sales=business_head sales_ops=business_head seo=digital_marketing_head studio=business_head', 'and then the Business Head');
select is(pg_temp.waits(pg_temp.p(2), pg_temp.i('within')) || pg_temp.may(pg_temp.p(2), format('update public.handoffs set status = ''accepted'' where id = %L', pg_temp.i('within'))), 'yesyes', 'who has them on the home and answers them all the time');
select is(pg_temp.may(pg_temp.p(5), format('select 1 from public.handoffs where id = %L', pg_temp.i('within'))), 'no', 'a Head of Sales who left reads none');

select is(pg_temp.says(pg_temp.p(6), 'select string_agg(d.code, '','' order by d.code) from public.departments d where d.id in (select public.sales_handoff_departments())'), 'sales,sales_ops', 'the page asks which departments, by the one list');
select is_empty($$ select r, f from unnest('{anon,authenticated,service_role}'::text[]) r, unnest('{private.heads_sales(boolean),private.answers_sales_handoff(uuid)}'::text[]) f where has_function_privilege(r, f, 'execute')
  union all select 'anon', f from unnest('{private.reach_sales_handoffs(),public.sales_handoff_departments()}'::text[]) f where has_function_privilege('anon', f, 'execute') $$, 'nobody asks the rules directly');
select * from finish();
rollback;
