-- P3-T05: the content calendar (20261226180000_33_content): the QC gate by every route, who passes QC, what clears it,
-- the statuses of docs/02 F11, live posts, the client's answer, the checklists, and the social accounts. Row reach per
-- role is rls/16_agency; the alert rules are alerts/11_social_rules.
begin;
select plan(170);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am (b1 to b6), 09 tl (social
-- media), 10 emp (social media; on b1), 11 hr, 12 talent, 13 fin, 14 admin. Fixtures: 95 a second Social Team Lead,
-- 96 a designer in Social media on b1, 97 the Studio Team Lead (reads a post through its Studio item only).
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(95), 'social.lead2@kigantoglobal.test', 'Kavya Fixture', 'Kavya F.', 'team_lead', 'social_media', pg_temp.p(3)),
             (pg_temp.p(96), 'social.design@kigantoglobal.test', 'Dev Fixture', 'Dev F.', 'employee', 'social_media', pg_temp.p(9)),
             (pg_temp.p(97), 'studio.lead2@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', 'studio', pg_temp.p(2)))
     as v(id, mail, name, short, role, dept, boss)
join public.departments d on d.code = v.dept;
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select pg_temp.b(1), pg_temp.p(96), 'executor', d.id, '2026-01-01' from public.departments d where d.code = 'social_media';

-- One statement as that person, kept: 'done <rows>', or the SQLSTATE and message.
create function pg_temp.act(p int, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'done ' || n;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same, always undone: the row count or the SQLSTATE; and for the 14 seeded people in the order of their numbers.
create function pg_temp.try(p int, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.all14(q text) returns text language sql as $$
  select string_agg(pg_temp.try(n, q), ' ' order by n) from generate_series(1, 14) n;
$$;
-- One statement as a job (service_role).
create function pg_temp.job(q text) returns text language plpgsql as $$
declare
  res text := 'done';
begin
  execute 'set local role service_role';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  return res;
end $$;

create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('33000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.upd(p int, n int, sets text) returns text language sql as $$
  select pg_temp.act(p, format('update public.content_items set %s where id = %L', sets, pg_temp.c(n)));
$$;
create function pg_temp.st(n int) returns text language sql volatile as $$
  select status::text || case when qc_passed_at is not null then ' qc' else '' end || case when client_approved_at is not null then ' client' else '' end
         || case when published_at is not null then ' live' else '' end
  from public.content_items where id = pg_temp.c(n);
$$;
create function pg_temp.version(n int) returns int language sql volatile as $$
  select content_version from public.content_items where id = pg_temp.c(n);
$$;
-- Every point of the checklist in use answered yes, for the post as it is now; then the changes of the test.
create function pg_temp.answers(n int, change jsonb default '{}') returns jsonb language sql volatile as $$
  select jsonb_build_object('template_id', t.id, 'version', pg_temp.version(n), 'questions', (select jsonb_object_agg(i ->> 'code', i ->> 'question') from jsonb_array_elements(t.items) i),
                            'answers', (select jsonb_object_agg(i ->> 'code', 'yes') from jsonb_array_elements(t.items) i) || change)
  from public.qc_templates t where t.applies_to = 'content_item' and t.active;
$$;
create function pg_temp.pass(p int, n int, change jsonb default '{}', more text default '') returns text language sql as $$
  select pg_temp.upd(p, n, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(p), pg_temp.answers(n, change)) || more);
$$;
create function pg_temp.review(p int, n int, d text, note text default null, version int default null) returns text language sql as $$
  select pg_temp.act(p, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, note, content_version) values (''content_item'', %L, %L, %L, %L, %s)',
    pg_temp.c(n), pg_temp.p(p), d, note, coalesce(version, pg_temp.version(n))));
$$;
-- A post put where the test needs it, by the table's owner: with a QC by 95 when it is past internal review.
create function pg_temp.put(n int, s text, owner int default 10, brand int default 1) returns void language sql as $$
  insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, worker_ids)
  values (pg_temp.c(n), pg_temp.b(brand), case when brand = 1 then pg_temp.c(902) end, 'reel', 'Fictional post ' || n, 'Fictional words', '2027-03-10 18:00+05:30', s::public.content_status, pg_temp.p(owner),
          case when s in ('client_review', 'approved', 'scheduled') then pg_temp.p(95) end,
          case when s in ('client_review', 'approved', 'scheduled') then now() end, array[pg_temp.p(owner)]);
$$;
insert into public.social_accounts (id, brand_id, platform, handle) values
  (pg_temp.c(901), pg_temp.b(1), 'instagram', 't05_demo_foods'), (pg_temp.c(902), pg_temp.b(1), 'facebook', 't05_demo_foods');

-- ---- the checklist that is there from the start (TODO(Q-21)) -------------------------------------------------
select is((select string_agg(jsonb_array_length(items) || ' ' || active::text, ',') from public.qc_templates where applies_to = 'content_item'), '10 true',
  'Q-21: one general 10-point checklist is in use');

-- ---- filing a post ------------------------------------------------------------------------------------------
select is(pg_temp.act(10, format($$insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id) values (%L, %L, 'post', 'New one', now(), %L)$$, pg_temp.c(1), pg_temp.b(1), pg_temp.p(10))),
  'done 1', 'an employee files a post for themselves');
select is((select count(*)::int from public.content_items where id = pg_temp.c(1)), 0, 'the database gives the id, not the caller');
select matches(pg_temp.act(10, format($$insert into public.content_items (brand_id, format, title, planned_publish_at, owner_id, status) values (%L, 'post', 'x', now(), %L, 'approved')$$, pg_temp.b(1), pg_temp.p(10))),
  '^22023: content_items: a new post starts', 'a post does not start approved');
select matches(pg_temp.act(9, format($$insert into public.content_items (brand_id, format, title, planned_publish_at, owner_id, status, qc_passed_by) values (%L, 'post', 'x', now(), %L, 'scheduled', %L)$$, pg_temp.b(1), pg_temp.p(9), pg_temp.p(9))),
  '^22023: content_items: a new post starts', 'nor scheduled, with its own QC');
select matches(pg_temp.act(9, format($$insert into public.content_items (brand_id, format, title, planned_publish_at, owner_id) values (%L, 'post', 'x', now(), %L)$$, pg_temp.b(1), pg_temp.p(11))),
  '^22023: content_items: the owner', 'the owner is a delivery person');

-- ---- THE GATE, by every route -------------------------------------------------------------------------------
select pg_temp.put(2, 'internal_review');
select is(pg_temp.all14(format('update public.content_items set status = ''scheduled'' where id = %L', pg_temp.c(2))),
  '22023 22023 22023 0 0 0 0 42501 22023 22023 0 0 0 0', 'no QC: none of the 14 roles schedules it (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('update public.content_items set status = ''published'', published_at = now() where id = %L', pg_temp.c(2))),
  '22023 22023 22023 0 0 0 0 42501 22023 22023 0 0 0 0', 'nor marks it published (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('update public.content_items set status = ''scheduled'', qc_passed_at = now() where id = %L', pg_temp.c(2))),
  '42501 42501 42501 0 0 0 0 42501 42501 42501 0 0 0 0', 'nor with a QC time they typed (P2-T11: the Founder and the Business Head too)');
select matches(pg_temp.job(format('update public.content_items set status = ''scheduled'' where id = %L', pg_temp.c(2))),
  '^22023: content_items: nothing is scheduled or published before QC', 'nor a job with the service role');
select matches(pg_temp.job(format('update public.content_items set status = ''published'', published_at = now(), qc_passed_at = now() where id = %L', pg_temp.c(2))),
  '^22023: content_items: nothing is scheduled', 'a time without a person is no QC');
select matches(pg_temp.job(format('insert into public.content_items (brand_id, format, title, planned_publish_at, owner_id, status) values (%L, ''post'', ''x'', now(), %L, ''published'')', pg_temp.b(1), pg_temp.p(10))),
  '^22023: content_items: nothing is scheduled', 'nor a new row that is published already');
select matches(pg_temp.job(format('insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id) values (%L, %L, ''post'', ''x'', now(), %L) on conflict (id) do update set status = ''scheduled''', pg_temp.c(2), pg_temp.b(1), pg_temp.p(10))),
  '^22023: content_items: nothing is scheduled', 'nor an upsert');
select throws_like(format('update public.content_items set status = ''scheduled'' where id = %L', pg_temp.c(2)), 'content_items: nothing is scheduled%', 'nor the owner of the table');
select pg_temp.put(3, 'scheduled');
select matches(pg_temp.job(format('update public.content_items set qc_passed_at = null, qc_passed_by = null where id = %L', pg_temp.c(3))),
  '^22023: content_items: nothing is scheduled', 'QC is not taken away under a scheduled post');
select matches(pg_temp.job(format('update public.content_items set caption = ''New words'', status = ''published'', published_at = now() where id = %L', pg_temp.c(3))),
  '^22023: content_items: nothing is scheduled', 'new words and published in one step: the QC was for the old words');
select is(pg_temp.st(3), 'scheduled qc', 'and nothing of all that stayed');

-- ---- who passes QC ------------------------------------------------------------------------------------------
select is(pg_temp.all14(format('update public.content_items set qc_passed_by = public.current_person_id(), qc_checklist = %L where id = %L', pg_temp.answers(2), pg_temp.c(2))),
  '1 1 42501 0 0 0 0 42501 1 42501 0 0 0 0', 'QC: of the 14 roles only the Team Lead (P2-T11: the Founder and the Business Head too)');
select is((select array_agg(n order by n) from (select generate_series(1, 14) as n union all values (95), (96), (97)) x
           where pg_temp.try(n, format('update public.content_items set qc_passed_by = public.current_person_id(), qc_checklist = %L where id = %L', pg_temp.answers(2), pg_temp.c(2))) = '1'),
  '{1,2,9,95}'::int[], 'of everyone with a login: the two Social Team Leads (P2-T11: the Founder and the Business Head too)');
create function pg_temp.names(p int, n int) returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(right(id::text, 2), ' ' order by id) into r from public.content_item_reviewers(pg_temp.c(n));
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
select is(pg_temp.names(10, 2), '01 02 09 95', 'and the page names the same two (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.names(11, 2), null, 'HR does not read the post and is told no names');
select matches(pg_temp.upd(9, 2, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), pg_temp.answers(2))), '^42501: content_items: QC is passed in your own name', 'not in somebody else''s name');
-- The maker.
select is(pg_temp.upd(9, 2, 'caption = ''Words of the lead'''), 'done 1', 'the Team Lead rewrites the caption');
select matches(pg_temp.pass(9, 2), '^42501: content_items: someone who did not work on the post', 'and so does not pass its QC');
select is(pg_temp.names(10, 2), '01 02 95', 'the page names only the other one (P2-T11: the Founder and the Business Head too)');
select pg_temp.put(4, 'internal_review', 9);
select matches(pg_temp.pass(9, 4), '^42501: content_items: someone who did not work', 'nor the owner');
select is(pg_temp.upd(9, 4, format('owner_id = %L', pg_temp.p(10))), 'done 1', 'who hands it on');
select matches(pg_temp.pass(9, 4), '^42501: content_items: someone who did not work', 'and still worked on it');
-- The answers.
select matches(pg_temp.upd(95, 2, format('qc_passed_by = %L', pg_temp.p(95))), '^22023: content_items: the post is not the one you checked', 'no answers, no QC');
select matches(pg_temp.pass(95, 2, '{"spelling": "no"}'), '^22023: content_items: QC passes when every point', 'a no stops it');
select matches(pg_temp.pass(95, 2, '{"spelling": "na"}'), '^22023: content_items: QC passes when every point', 'a point that must be yes cannot be left out');
select matches(pg_temp.upd(95, 2, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), pg_temp.answers(2) #- '{answers,rights}')), '^22023: content_items: QC passes when every point', 'nor can one stay without an answer');
select matches(pg_temp.upd(95, 2, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), jsonb_set(pg_temp.answers(2), '{version}', '1'))), '^22023: content_items: the post is not the one you checked', 'answers for an older version of the post are refused');
select matches(pg_temp.pass(95, 2, '{}', ', caption = ''and new words'''), '^22023: content_items: save the post first', 'a check and a change are two steps');
select matches(pg_temp.pass(95, 2, '{}', ', status = ''approved'''), '^22023: content_items: save the post first', 'as are a check and a move');
select is(pg_temp.pass(95, 2, '{"subtitles": "na", "bogus": "yes"}'), 'done 1', 'every point yes, one does not apply: passed');
select is((select (qc_passed_at = now())::text || ' ' || right(qc_passed_by::text, 2) || ' ' || jsonb_array_length(qc_checklist -> 'items') || ' ' || (qc_checklist #>> '{items,0,question}' like 'Spelling%')::text
                  || ' ' || (qc_checklist::text like '%bogus%')::text from public.content_items where id = pg_temp.c(2)), 'true 95 10 true false', 'the questions of today are kept with the answers');
select is(array(select round || ' ' || kind || ' ' || decision || ' ' || right(reviewer_id::text, 2) || ' v' || content_version from public.reviews where record_id = pg_temp.c(2)), '{"1 internal approved 95 v2"}'::text[], 'a passed QC is the internal review (SOC-03)');
select matches(pg_temp.upd(9, 2, format('qc_passed_by = %L', pg_temp.p(9))), '^22023: content_items: QC has passed already', 'QC passes once');
select matches(pg_temp.upd(95, 2, 'qc_passed_by = null'), '^42501: content_items: the checklist is stored when QC passes', 'and is not simply taken away');
select matches(pg_temp.upd(9, 2, 'qc_checklist = ''{}'''), '^42501: content_items: the checklist is stored', 'nor are its answers rewritten');
select pg_temp.put(5, 'in_production');
select matches(pg_temp.pass(95, 5), '^22023: content_items: QC is done while the post is at internal review', 'QC is done at internal review');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, status, owner_id) values (pg_temp.c(6), pg_temp.b(1), 'story', 'Empty', now(), 'internal_review', pg_temp.p(10));
select matches(pg_temp.pass(95, 6), '^22023: content_items: there is no caption and no creative', 'an empty post has nothing to check');
select pg_temp.put(7, 'internal_review');
create temp table was as select pg_temp.answers(7) as sent;
update public.qc_templates set active = false where applies_to = 'content_item';
select matches(pg_temp.upd(95, 7, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), (select sent from was))), '^22023: content_items: this checklist is not in use', 'answers to a checklist that is no longer in use are refused');
update public.qc_templates set active = true where applies_to = 'content_item';
update public.qc_templates set items = jsonb_set(items, '{0,question}', '"The client agreed in writing to the faces shown"') where applies_to = 'content_item';
select matches(pg_temp.upd(95, 7, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), (select sent from was))), '^22023: content_items: this checklist is not in use', 'M-3: a yes to a question that says something else now is refused');
update public.qc_templates set items = jsonb_set(items, '{0,question}', (select sent #> '{questions,spelling}' from was)) || '[{"code": "new", "question": "A new point", "required": false}]' where applies_to = 'content_item';
select matches(pg_temp.upd(95, 7, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), jsonb_set((select sent from was), '{answers,new}', '"yes"'))), '^22023: content_items: this checklist is not in use', 'M-3: nor an answer to a point the person was not shown');
update public.qc_templates set items = items - 10 where applies_to = 'content_item';
select is(pg_temp.upd(95, 7, format('qc_passed_by = %L, qc_checklist = %L', pg_temp.p(95), (select sent from was))), 'done 1', 'control: the same answers to the same questions pass');

-- ---- people and things behind the Studio item ----------------------------------------------------------------
-- 9 owns the film since production began; 95 only put in its files; 97 is Studio's.
insert into public.studio_items (id, brand_id, type, title, stage, owner_id, due_on, brief_ready, asset_url, worker_ids) values
  (pg_temp.c(810), pg_temp.b(1), 'video', 'Fictional film of the lead', 'edit', pg_temp.p(9), '2027-03-01', true, 'https://drive.example/film-9', null),
  (pg_temp.c(811), pg_temp.b(1), 'video', 'Fictional film of the other lead', 'delivered', pg_temp.p(97), '2027-03-01', true, 'https://drive.example/film-95', array[pg_temp.p(95)]),
  (pg_temp.c(812), pg_temp.b(1), 'video', 'Fictional film without files', 'edit', pg_temp.p(97), '2027-03-01', true, null, null),
  (pg_temp.c(813), pg_temp.b(1), 'video', 'Fictional film, cancelled', 'cancelled', pg_temp.p(97), '2027-03-01', true, 'https://drive.example/film-off', null);
create function pg_temp.film(n int, film int, words text default 'Fictional words') returns void language sql as $$
  insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, studio_item_id)
  values (pg_temp.c(n), pg_temp.b(1), pg_temp.c(902), 'reel', 'Fictional reel', words, now(), 'internal_review', pg_temp.p(10), pg_temp.c(film));
$$;
select pg_temp.film(40, 810);
select matches(pg_temp.pass(9, 40), '^42501: content_items: someone who did not work on the post', 'M-2: the owner of the Studio item does not pass the post''s QC');
select matches(pg_temp.review(9, 40, 'changes_requested', 'x'), '^42501: reviews: someone who did not work on the post', 'M-2: nor reviews it');
select is(pg_temp.names(10, 40), '01 02 95', 'M-2: and is not named (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.pass(95, 40), 'done 1', 'the other lead does');
select pg_temp.film(41, 811);
select matches(pg_temp.pass(95, 41), '^42501: content_items: someone who did not work on the post', 'M-2: nor does whoever put in its files');
select is(pg_temp.names(10, 41), '01 02 09', 'M-2: the names agree (P2-T11: the Founder and the Business Head too)');
select pg_temp.film(42, 812, null);
select matches(pg_temp.pass(95, 42), '^22023: content_items: there is no caption and no creative', 'L-1: a Studio item without files is nothing to check');
select pg_temp.film(43, 813, null);
select matches(pg_temp.pass(95, 43), '^22023: content_items: there is no caption and no creative', 'L-1: nor a cancelled one');
select pg_temp.put(44, 'internal_review');
select is(pg_temp.upd(9, 44, 'format = ''post'''), 'done 1', 'the Team Lead changes the format');
select matches(pg_temp.pass(9, 44), '^42501: content_items: someone who did not work on the post', 'M-2: a change of what goes out counts, whatever it was');

-- ---- what clears QC -----------------------------------------------------------------------------------------
insert into public.studio_items (id, brand_id, type, title, stage, owner_id, due_on, brief_ready, asset_url) values
  (pg_temp.c(801), pg_temp.b(1), 'video', 'Fictional film', 'delivered', pg_temp.p(97), '2027-03-01', true, 'https://drive.example/film-1');
create function pg_temp.after(n int, sets text) returns text language plpgsql as $$
declare
  r text := 'done 1';
begin
  insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, client_approved_at, studio_item_id)
  values (pg_temp.c(n), pg_temp.b(1), pg_temp.c(902), 'reel', 'x', 'Fictional words', '2027-03-10 18:00+05:30', 'scheduled', pg_temp.p(10), pg_temp.p(95), now(), now(),
          case when sets = 'files' then pg_temp.c(801) end);
  if sets = 'files' then
    update public.studio_items set asset_url = asset_url || 'x' where id = pg_temp.c(801);
  else
    r := pg_temp.upd(10, n, sets);
  end if;
  return r || ' ' || pg_temp.st(n);
end $$;
select is(pg_temp.after(20, 'caption = ''Other words'''), 'done 1 internal_review', 'a new caption clears QC and the client''s approval, and the scheduled post goes back');
select is(pg_temp.after(21, 'format = ''post'''), 'done 1 internal_review', 'so does another format');
select is(pg_temp.after(22, 'asset_url = ''https://drive.example/new'''), 'done 1 internal_review', 'another creative');
select is(pg_temp.after(23, format('social_account_id = %L', pg_temp.c(901))), 'done 1 internal_review', 'another account');
select is(pg_temp.after(24, format('studio_item_id = %L', pg_temp.c(801))), 'done 1 internal_review', 'another Studio item');
select is(pg_temp.after(25, 'files'), 'done 1 internal_review', 'and new files on the Studio item it uses');
select is(pg_temp.after(26, 'planned_publish_at = ''2027-03-12 18:00+05:30'', title = ''Better name'''), 'done 1 scheduled qc client', 'another time or working title does not');
select matches(pg_temp.after(27, 'caption = ''Other words'', status = ''published'''), '^22023: content_items: nothing is scheduled or published before QC has passed scheduled qc client$', 'new words cannot ride along with a move forward');
select is(pg_temp.upd(10, 26, 'content_version = 1, worker_ids = null, external_post_id = ''x'', views = 5'), 'done 1', 'typed system columns');
select is((select content_version || ' ' || (worker_ids @> array[pg_temp.p(10)])::text || coalesce(external_post_id, ' -') || coalesce(views::text, ' -') from public.content_items where id = pg_temp.c(26)), '1 true - -', 'are ignored');
select is(pg_temp.upd(9, 26, format('owner_id = %L', pg_temp.p(95))) || ' ' || pg_temp.st(26), 'done 1 internal_review', 'the person who passed QC becomes the owner: somebody else checks it again');
select matches(pg_temp.upd(10, 26, format('brand_id = %L', pg_temp.b(2))), '^42501: content_items: a post stays on its brand', 'a post stays on its brand');
select matches(pg_temp.upd(10, 26, 'id = gen_random_uuid()'), '^42501: content_items: a post stays', 'and keeps its id');
select pg_temp.put(28, 'approved');
select is(pg_temp.job(format('update public.content_items set caption = ''By a job'' where id = %L', pg_temp.c(28))) || ' ' || pg_temp.st(28), 'done internal_review', 'a job''s change counts too');

-- ---- the statuses -------------------------------------------------------------------------------------------
create function pg_temp.moves(p int) returns text[] language plpgsql as $$
declare
  s text;
  t text;
  r text[] := '{}';
  l text;
begin
  for s in select unnest(enum_range(null::public.content_status))::text loop
    delete from public.content_items where id = pg_temp.c(30);
    insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, published_at)
    values (pg_temp.c(30), pg_temp.b(1), pg_temp.c(902), 'reel', 'x', 'x', now(), s::public.content_status, pg_temp.p(10), pg_temp.p(95), now(), case when s = 'published' then now() end);
    l := s || ':';
    for t in select unnest(enum_range(null::public.content_status))::text loop
      if t <> s and pg_temp.try(p, format('update public.content_items set status = %L where id = %L', t, pg_temp.c(30))) = '1' then
        l := l || ' ' || t;
      end if;
    end loop;
    r := r || l;
  end loop;
  return r;
end $$;
select is(pg_temp.moves(9), array['idea: brief cancelled', 'brief: idea in_production cancelled', 'in_production: brief internal_review cancelled',
    'internal_review: in_production client_review approved cancelled', 'changes_requested: in_production internal_review cancelled', 'client_review: internal_review approved cancelled',
    'approved: internal_review client_review scheduled cancelled', 'scheduled: internal_review approved published cancelled', 'published: internal_review', 'cancelled: idea'],
  'the Team Lead, with a passed QC: exactly the moves of docs/02 F11');
select is(pg_temp.moves(10), array['idea: brief', 'brief: idea in_production', 'in_production: brief internal_review',
    'internal_review: in_production client_review', 'changes_requested: in_production internal_review', 'client_review: internal_review',
    'approved: internal_review client_review scheduled', 'scheduled: internal_review approved published', 'published:', 'cancelled:'],
  'an employee: not cancelling, not opening again, and not past the client');
select pg_temp.put(31, 'internal_review');
select matches(pg_temp.upd(9, 31, 'status = ''client_review'''), '^22023: content_items: QC comes before the client', 'without QC it does not go to the client');
select matches(pg_temp.upd(9, 31, 'status = ''approved'''), '^22023: content_items: QC comes before', 'nor to approved');
select matches(pg_temp.upd(9, 31, 'status = ''changes_requested'''), '^22023: content_items: this is not the next status', 'changes are asked for with a review');
select matches(pg_temp.upd(10, 5, 'status = ''client_review'', caption = ''x'''), '^22023: content_items: this is not the next status', 'a change of words is no way around the order');
select pg_temp.put(32, 'internal_review', 10, 6);
select is(pg_temp.pass(95, 32), 'done 1', 'QC on a post of an internal brand');
select is(pg_temp.upd(10, 32, 'status = ''approved'''), 'done 1', 'which has no client to ask');

-- ---- reviews: changes, and the client's answer --------------------------------------------------------------
select matches(pg_temp.review(95, 31, 'approved'), '^22023: reviews: a post is approved with the QC checklist', 'approving is the checklist');
select matches(pg_temp.review(95, 31, 'changes_requested'), '^22023: reviews: say what to change', 'changes need a note');
select matches(pg_temp.review(8, 31, 'approved'), '^22023: reviews: the client''s answer to a post is recorded while it is at client review', 'the Account Manager answers at client review');
select matches(pg_temp.review(10, 31, 'changes_requested', 'x'), '^42501', 'the owner does not review');
select is(pg_temp.upd(9, 31, 'caption = ''Mine'''), 'done 1', 'the Team Lead changes the words');
select matches(pg_temp.review(9, 31, 'changes_requested', 'x'), '^42501: reviews: someone who did not work on the post reviews it', 'and does not review them');
select is(pg_temp.review(95, 31, 'changes_requested', 'Logo is cut off') || ' ' || pg_temp.st(31), 'done 1 changes_requested', 'changes send it back');
select is(pg_temp.upd(10, 31, 'status = ''internal_review'''), 'done 1', 'it comes again');
select is(pg_temp.pass(95, 31), 'done 1', 'passes');
select is(pg_temp.upd(10, 31, 'status = ''client_review'''), 'done 1', 'and goes to the client');
select matches(pg_temp.upd(8, 31, 'client_approved_at = now(), status = ''approved'''), '^42501: content_items: the Account Manager records', 'the Account Manager does not write the post itself');
select matches(pg_temp.upd(9, 31, 'client_approved_at = now()'), '^42501', 'nor does anyone type the client''s approval');
select matches(pg_temp.review(95, 31, 'approved'), '^42501: reviews: the client''s answer is recorded by the brand', 'the Team Lead does not answer for the client');
select matches(pg_temp.review(8, 31, 'approved', null, 1), '^22023: reviews: the post is not the one you saw', 'an answer to an older version is refused');
select is(pg_temp.review(8, 31, 'changes_requested', 'Client wants the price out') || ' ' || pg_temp.st(31), 'done 1 changes_requested', 'the client wants changes: QC is over too');
select is(pg_temp.upd(10, 31, 'status = ''internal_review'''), 'done 1', 'the next round');
select is(pg_temp.pass(95, 31), 'done 1', 'QC');
select is(pg_temp.upd(10, 31, 'status = ''client_review'''), 'done 1', 'the client');
select is(pg_temp.review(8, 31, 'approved') || ' ' || pg_temp.st(31), 'done 1 approved qc client', 'says yes');
select is(array(select round || ' ' || kind || ' ' || decision from public.reviews where record_id = pg_temp.c(31) order by round),
  '{"1 internal changes_requested","2 internal approved","3 client changes_requested","4 internal approved","5 client approved"}'::text[], 'every round is kept');
select matches(pg_temp.act(95, format('update public.reviews set note = ''x'' where record_id = %L', pg_temp.c(31))), '^(42501|done 0)', 'and not edited');
select is(pg_temp.upd(10, 31, 'status = ''scheduled'''), 'done 1', 'scheduled');
select is(pg_temp.upd(10, 31, 'status = ''published'', published_url = ''https://www.instagram.com/p/ABC_def-1/''') || ' ' || pg_temp.st(31), 'done 1 published qc client live', 'and published with its link');
select is((select published_at = now() from public.content_items where id = pg_temp.c(31)), true, 'at this time');
select matches(pg_temp.review(95, 31, 'changes_requested', 'x'), '^22023: reviews: this post is live already', 'a live post is not reviewed');
-- Who answers for the client.
select pg_temp.put(33, 'client_review');
select is(pg_temp.all14(format('insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', %L, public.current_person_id(), ''approved'', 1)', pg_temp.c(33))),
  '1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501', 'the client''s answer: the Account Manager and the Business Head (the Founder with P2-T11) (P2-T11: the Founder and the Business Head too)');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(8), pg_temp.p(95), work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}');
select is(pg_temp.try(95, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', %L, public.current_person_id(), ''approved'', 1)', pg_temp.c(33))), '1', 'and whoever covers the Account Manager''s approvals');
select pg_temp.film(45, 811);
update public.content_items set status = 'client_review', qc_passed_by = pg_temp.p(9), qc_passed_at = now() where id = pg_temp.c(45);
select is(pg_temp.try(95, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', %L, public.current_person_id(), ''approved'', 1)', pg_temp.c(45))), '42501', 'L-10: but not when they worked on it');
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, worker_ids)
values (pg_temp.c(46), pg_temp.b(1), pg_temp.c(902), 'reel', 'x', 'x', now(), 'client_review', pg_temp.p(10), pg_temp.p(9), now(), array[pg_temp.p(95)]);
select is(pg_temp.try(95, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', %L, public.current_person_id(), ''approved'', 1)', pg_temp.c(46))), '42501', 'L-10: nor when they wrote its words');

-- ---- live posts ---------------------------------------------------------------------------------------------
select matches(pg_temp.upd(10, 31, 'caption = ''Changed after'''), '^42501: content_items: the post is live', 'what went out stays as recorded');
select matches(pg_temp.upd(9, 31, 'planned_publish_at = now()'), '^42501: content_items: the post is live', 'and so does its planned time (SOC-01)');
select matches(pg_temp.upd(10, 31, 'published_at = now() - interval ''2 days'''), '^42501: content_items: only the Team Lead', 'an employee does not change when it went live');
select matches(pg_temp.upd(9, 31, 'published_at = now() + interval ''2 days'''), '^22023: content_items: a post went live now or earlier', 'nobody says it went live in the future');
select matches(pg_temp.upd(9, 31, 'status = ''cancelled'''), '^22023: content_items: this is not the next status', 'a published post is not cancelled');
select pg_temp.put(34, 'scheduled');
select matches(pg_temp.upd(10, 34, 'status = ''published'', published_url = ''https://instagram.com/reel/ABC_def-1/?igsh=1'''), '^22023: content_items: this link is on another post', 'one link is one post');
select matches(pg_temp.upd(10, 34, 'status = ''published'', published_url = ''http://instagram.com/p/x'''), '^23514', 'https links only');
select matches(pg_temp.upd(10, 34, 'published_url = ''https://www.instagram.com/p/OTHER11/'''), '^22023: content_items: mark the post as published', 'with QC, a live post is a published one');
update public.content_items set reach = 100, views = 200, engagements = 9, external_post_id = 'ig-1' where id = pg_temp.c(31);
select is(pg_temp.upd(10, 31, 'published_url = ''https://www.instagram.com/p/XYZ/'''), 'done 1', 'another link');
select is((select concat_ws(',', 'none', reach, views, engagements, external_post_id) from public.content_items where id = pg_temp.c(31)), 'none', 'takes the first post''s figures away');
-- M-1: nothing new goes out behind the old QC.
select matches(pg_temp.upd(9, 31, 'status = ''internal_review'', published_at = null, caption = ''UNCHECKED''') || pg_temp.st(31), '^42501: content_items: the post is live.*published qc client live$', 'M-1: what went out does not change in the step that takes it back');
select matches(pg_temp.upd(3, 31, 'status = ''scheduled'', published_at = null, asset_url = ''https://drive.example/unchecked'''), '^42501: content_items: the post is live', 'M-1: nor does the Digital Marketing Head');
select matches(pg_temp.upd(9, 31, 'status = ''scheduled'', published_at = null'), '^22023: content_items: this is not the next status', 'M-1: and it does not go back to scheduled');
select matches(pg_temp.job(format('update public.content_items set caption = ''UNCHECKED'' where id = %L', pg_temp.c(31))), '^42501: content_items: the post is live', 'M-1: a job neither changes a live post');
select matches(pg_temp.job(format('update public.content_items set status = ''scheduled'', published_at = null, caption = ''UNCHECKED'' where id = %L', pg_temp.c(31))), '^42501: content_items: the post is live', 'M-1: nor takes it back with new words');
select matches(pg_temp.job(format('update public.content_items set status = ''scheduled'', published_at = null where id = %L', pg_temp.c(31))), '^22023: content_items: nothing is scheduled', 'M-1: taken back, its QC is over, so it is not scheduled');
select is(pg_temp.upd(9, 31, 'status = ''internal_review''') || ' ' || pg_temp.st(31), 'done 1 internal_review', 'the Team Lead takes back a mistake: no time, and QC and the client''s approval start again');
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id, qc_passed_by, qc_passed_at, published_at)
values (pg_temp.c(47), pg_temp.b(1), pg_temp.c(902), 'reel', 'x', 'x', now(), 'published', pg_temp.p(10), pg_temp.p(95), now(), now());
select is(pg_temp.job(format('update public.content_items set published_at = null where id = %L', pg_temp.c(47))) || ' ' || pg_temp.st(47), 'done internal_review', 'M-1: a job that takes the time away sends it back too');
-- L-10: new files of the Studio item do not reach back to a post that is out.
select pg_temp.film(48, 811);
update public.content_items set status = 'published', qc_passed_by = pg_temp.p(9), qc_passed_at = now(), published_at = now() where id = pg_temp.c(48);
update public.studio_items set asset_url = 'https://drive.example/film-newer' where id = pg_temp.c(811);
select is(pg_temp.st(48) || ' v' || pg_temp.version(48), 'published qc live v1', 'L-10: a live post keeps its QC when the Studio item gets new files');
select is(pg_temp.version(41), 2, 'control: one that is not out is a new version');

-- M-4: an account before it is scheduled.
select pg_temp.put(49, 'approved');
update public.content_items set social_account_id = null, qc_passed_by = pg_temp.p(95), qc_passed_at = now() - interval '1 second' where id = pg_temp.c(49);
select matches(pg_temp.upd(10, 49, 'status = ''scheduled'''), '^22023: content_items: choose the account first', 'M-4: a reel without an account is not scheduled');
select pg_temp.put(50, 'in_production');
update public.content_items set social_account_id = null where id = pg_temp.c(50);
select matches(pg_temp.upd(10, 50, 'published_url = ''https://www.instagram.com/p/NOACC/'''), '^22023: content_items: choose the account first', 'M-4: nor recorded as live');
select pg_temp.put(51, 'approved');
update public.content_items set social_account_id = null, format = 'blog', qc_passed_by = pg_temp.p(95), qc_passed_at = now() - interval '1 second' where id = pg_temp.c(51);
select is(pg_temp.upd(10, 51, 'status = ''scheduled'''), 'done 1', 'a blog post has no account');
select is((select published_url from public.content_items where id = pg_temp.c(31)), null, 'and no link');
-- Out without QC.
select pg_temp.put(35, 'in_production');
select is(pg_temp.upd(10, 35, 'published_url = ''https://www.instagram.com/p/EARLY/''') || ' ' || pg_temp.st(35), 'done 1 in_production live', 'a post that went out without QC: the link is recorded, the status does not move');
select matches(pg_temp.upd(10, 35, 'status = ''internal_review'''), '^22023: content_items: the post is live without QC', 'nor afterwards');
select matches(pg_temp.upd(10, 35, 'published_url = null, published_at = null'), '^42501: content_items: only the Team Lead takes back', 'the owner cannot take the link back');
select matches(pg_temp.pass(95, 35), '^22023: content_items: say why QC comes after', 'QC afterwards needs a reason');
select is(pg_temp.pass(95, 35, '{}', ', qc_late_reason = ''Fictional: posted by phone at a fair''') || ' ' || pg_temp.st(35), 'done 1 published qc live', 'with it, the post is published');
select is((select count(*)::int from public.reviews where record_id = pg_temp.c(35)), 0, 'a QC afterwards is no first-round approval');
select matches(pg_temp.upd(95, 2, 'qc_late_reason = ''x'''), '^42501', 'a reason is not written on its own');
-- A row from before the gate.
alter table public.content_items disable trigger guard_content_items;
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id) values (pg_temp.c(36), pg_temp.b(1), pg_temp.c(902), 'post', 'Old', 'Old', now(), 'scheduled', pg_temp.p(10));
alter table public.content_items enable trigger guard_content_items;
select is(pg_temp.upd(10, 36, 'title = ''Old, renamed'''), 'done 1', 'a row from before the gate can still be edited');
select matches(pg_temp.upd(10, 36, 'status = ''published'''), '^22023: content_items: nothing is scheduled', 'but goes no further');
select is(pg_temp.pass(95, 36, '{}', ', qc_late_reason = ''Fictional: from before the gate''') || ' ' || pg_temp.st(36), 'done 1 scheduled qc', 'until QC is recorded');

-- ---- the link of a post -------------------------------------------------------------------------------------
select is(array(select private.social_post_key(u) from unnest(array[
    'https://www.instagram.com/p/C_a-1/?igsh=x', 'https://instagram.com/demo/reel/C_a-1', 'https://www.youtube.com/watch?app=x&v=abcdefghijk', 'https://youtu.be/abcdefghijk?si=1',
    'https://m.youtube.com/shorts/abcdefghijk', 'https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A123/', 'https://www.linkedin.com/feed/update/urn:li:ugcPost:55',
    'https://www.facebook.com/demo/posts/pfbid0Abc?x=1', 'https://www.facebook.com/demo/posts/some-words/1234567/', 'https://www.facebook.com/permalink.php?story_fbid=1234567&id=9',
    'https://facebook.com/reel/7654321', 'https://evil.test/instagram.com/p/AAA/', 'https://WWW.Example.test/Blog/One/?utm=1']) with ordinality x(u, n) order by n),
  array['ig:C_a-1', 'ig:C_a-1', 'yt:abcdefghijk', 'yt:abcdefghijk', 'yt:abcdefghijk', 'li:share:123', 'li:ugcPost:55', 'fb:pfbid0Abc', 'fb:1234567', 'fb:1234567', 'fb:7654321',
        'url:evil.test/instagram.com/p/aaa', 'url:example.test/blog/one'],
  'a post is compared by the platform''s id in its link, else by host and path');

-- ---- checklists ---------------------------------------------------------------------------------------------
create function pg_temp.items(q text) returns text language sql as $$
  select pg_temp.act(9, format('insert into public.qc_templates (name, applies_to, items, active) values (''Reels'', ''content_item'', %L, false)', q));
$$;
select is(pg_temp.items('[{"code": "a", "question": "Is it right?", "required": true}]'), 'done 1', 'a Team Lead writes a checklist');
select matches(pg_temp.items('[]'), '^22023: qc_templates', 'not an empty one');
select matches(pg_temp.items('{"a": 1}'), '^22023: qc_templates', 'nor something else');
select matches(pg_temp.items('["logo"]'), '^22023: qc_templates', 'nor points without a question');
select matches(pg_temp.items('[{"code": "a", "question": "x", "required": false}]'), '^22023: qc_templates', 'nor one that asks nothing for certain');
select matches(pg_temp.items('[{"code": "a", "question": "x", "required": true}, {"code": "a", "question": "y", "required": true}]'), '^22023: qc_templates', 'nor the same point twice');
select matches(pg_temp.act(9, 'insert into public.qc_templates (name, applies_to, items) values (''x'', ''content_item'', ''[{"code": "a", "question": "x", "required": true}]'')'), '^23505', 'a second one in use is refused');
select is(pg_temp.act(9, format('select 1 where public.use_qc_template(%L)', (select id from public.qc_templates where name = 'Reels'))), 'done 1', 'another one is taken into use');
select is((select string_agg(name, ',') from public.qc_templates where applies_to = 'content_item' and active), 'Reels', 'and the first goes out in the same step');
select is(pg_temp.all14(format('select 1 where public.use_qc_template(%L)', (select id from public.qc_templates where name = 'General post checklist'))), '1 1 0 0 0 0 0 0 1 0 0 0 0 0', 'Team Leads only (P2-T11: the Founder and the Business Head too)');
select matches(pg_temp.act(9, 'update public.qc_templates set applies_to = ''studio_item'' where name = ''Reels'''), '^42501: qc_templates: what a checklist is for', 'what it is for stays');
select matches(pg_temp.act(9, 'update public.qc_templates set active = false where name = ''Reels'''), '^42501: qc_templates: without a checklist in use', 'L-9: the one in use is not simply taken out');

-- ---- social accounts ----------------------------------------------------------------------------------------
create function pg_temp.account(p int, h text) returns text language sql as $$
  select pg_temp.act(p, format('insert into public.social_accounts (brand_id, platform, handle) values (%L, ''instagram'', %L)', pg_temp.b(1), h));
$$;
select is(pg_temp.account(9, '@T05_Second'), 'done 1', 'the Team Lead adds an account');
select matches(pg_temp.account(9, 't05_second'), '^23505', 'the same handle written another way is the same account');
select matches(pg_temp.account(9, 'https://www.instagram.com/t05_second/?hl=en'), '^23505', 'also as an address');
select is(pg_temp.account(9, 'https://www.instagram.com/t05_third/'), 'done 1', 'an address');
select is((select handle from public.social_accounts where handle like '%third%'), 't05_third', 'is stored as its handle');
select is(array(select private.social_handle_key(h) from unnest(array['https://www.facebook.com/profile.php?id=61550000000001&sk=about', 'facebook.com/people/Demo-Foods/61550000000001/', 'https://facebook.com/pages/Demo/61550000000001',
    'https://www.facebook.com/p/Demo-Foods-61550000000001/', 'fb.com/DemoFoods', 'https://m.facebook.com/demofoods?ref=x', 'https://www.linkedin.com/company/demo-foods/about', '@DemoFoods']) with ordinality x(h, n) order by n),
  array['61550000000001', '61550000000001', '61550000000001', '61550000000001', 'demofoods', 'demofoods', 'demo-foods', 'demofoods'], 'L-2: the handle or the number in an address');
select is(array(select left(pg_temp.act(9, format('insert into public.social_accounts (brand_id, platform, handle) values (%L, %L, %L)', pg_temp.b(1), p, h)), 5) from (values
    ('facebook', 'https://www.facebook.com/profile.php'), ('facebook', 'https://www.facebook.com/groups/123'), ('instagram', 'https://www.instagram.com/p/ABC/'), ('instagram', 'https://linktr.ee/demo'),
    ('instagram', 'https://www.facebook.com/demofoods'), ('linkedin', 'https://www.linkedin.com/in/someone'), ('youtube', 'https://www.youtube.com/watch?v=abcdefghijk')) x(p, h)),
  array_fill('22023'::text, array[7]), 'L-2: an address that is not a profile of that platform is refused');
select matches(pg_temp.account(9, 'two words'), '^22023: social_accounts: enter the handle', 'not a name');
select matches(pg_temp.account(10, 't05_fourth'), '^42501: social_accounts: the Team Lead', 'an employee does not add one');
select matches(pg_temp.act(10, format('update public.social_accounts set posts_per_month_target = 1 where id = %L', pg_temp.c(901))), '^42501: social_accounts: the Team Lead', 'nor lowers the plan they are measured by');
select matches(pg_temp.act(9, format('update public.social_accounts set posts_per_month_target = -1 where id = %L', pg_temp.c(901))), '^22023: social_accounts: planned posts', 'a plan is not negative');
select is(pg_temp.act(9, format('update public.social_accounts set handle = ''t05_demo'', last_error = ''x'' where id = %L', pg_temp.c(901))), 'done 1', 'a wrong handle is corrected');
select is((select last_error from public.social_accounts where id = pg_temp.c(901)), null, 'the sync''s columns are not typed');
update public.social_accounts set external_id = 'ig-900' where id = pg_temp.c(901);
select matches(pg_temp.act(9, format('update public.social_accounts set handle = ''someone_else'' where id = %L', pg_temp.c(901))), '^42501: social_accounts: an account keeps', 'once it is read it stays that account');
select is(pg_temp.act(9, format('update public.social_accounts set posts_per_month_target = 12, owner_id = %L where id = %L', pg_temp.p(10), pg_temp.c(901))), 'done 1', 'its plan and owner still change');

select * from finish();
rollback;
