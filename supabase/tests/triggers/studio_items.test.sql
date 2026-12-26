-- P3-T08: Studio production (20261225180000_29_studio): the draft categories, the brief gate, the stage
-- moves, delivery and handover check, who fills what, the internal review and the client's answer, and a
-- handoff that carries an item. Row reach per role is 17_studio; the alert rule is alerts/09_studio_rule.
begin;
select plan(163);
-- The 14 seeded people get a login (auth_user_id = id), so notify() can tell them and act can act.
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh (reaches Studio by a unit grant), 05 hos, 06 exec,
-- 07 ops, 08 am (b1 to b6), 09 tl (social media), 10 emp (social media; on b1), 11 hr, 12 talent, 13 fin,
-- 14 admin. The seed has nobody in Studio, so two fictional fixtures: 91 the Studio Team Lead, 92 a Studio
-- employee under them.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(91), 'studio.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', pg_temp.p(2)),
             (pg_temp.p(92), 'studio.emp@kigantoglobal.test', 'Priya Fixture', 'Priya F.', 'employee', pg_temp.p(91)))
     as v(id, mail, name, short, role, boss)
join public.departments d on d.code = 'studio';
update public.departments set lead_person_id = pg_temp.p(91) where code = 'studio';

-- One statement as that person, kept: 'done <rows>', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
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
create function pg_temp.it(n int) returns uuid language sql immutable as $$
  select ('29000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- An employee writes on the brands they are assigned to (can_edit_brand_work); Studio alone is not enough.
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.p(92), 'executor', pg_temp.dept('studio'), '2026-01-01');
-- An update of item n as person p.
create function pg_temp.upd(p int, n int, sets text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('update public.studio_items set %s where id = %L', sets, pg_temp.it(n)));
$$;
create function pg_temp.st(n int) returns text language sql stable as $$
  select stage::text from public.studio_items where id = pg_temp.it(n);
$$;
-- A new item as person p, owned by o, on b1. The database gives the id (H-1), so the test, as the table
-- owner, then gives it the readable one.
create function pg_temp.add(p int, n int, o int, more_cols text default '', more_vals text default '') returns text language plpgsql as $$
declare
  res text;
begin
  res := pg_temp.act(pg_temp.p(p), format(
    'insert into public.studio_items (id, brand_id, type, title, owner_id, due_on%s) values (%L, ''b0000000-0000-4000-8000-000000000001'', ''shoot'', ''Fictional shoot'', %L, ''2027-03-01''%s)',
    more_cols, pg_temp.it(n), pg_temp.p(o), more_vals));
  if exists (select 1 from public.studio_items where id = pg_temp.it(n)) then
    return res || ' with the id it was sent';
  end if;
  update public.studio_items set id = pg_temp.it(n) where title = 'Fictional shoot' and id::text !~ '^29000000';
  return res;
end $$;
-- Item n as table owner: at that stage, owned by o, with files and a complete brief, on b1.
create function pg_temp.put(n int, o int, st text, approved_by int default null) returns void language sql as $$
  insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage, brief_ready, category_id, shot_list_url, asset_url, worker_ids, approved_by_id)
  values (pg_temp.it(n), 'b0000000-0000-4000-8000-000000000001', 'design', 'Put ' || n, pg_temp.p(o), '2027-03-01', st::public.studio_stage, true,
          (select id from public.studio_categories where code = 'ad_creative'), 'https://drive.example/list', 'https://drive.example/a',
          array[pg_temp.p(o)], pg_temp.p(approved_by));
$$;
create function pg_temp.review(p int, n int, d text, note text default null) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format(
    'insert into public.reviews (record_type, record_id, reviewer_id, decision, note, round, files_url) values (''studio_item'', %L, %L, %L, %L, 7, %L)',
    pg_temp.it(n), pg_temp.p(p), d, note, (select asset_url from public.studio_items where id = pg_temp.it(n))));
$$;

-- Who can review item n, as person p sees it.
create function pg_temp.reviewers(p int, n int) returns table (id uuid, name text) language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  return query select * from public.studio_item_reviewers(pg_temp.it(n));
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Whose approval of item n the database really takes, tried by everyone with a login and undone.
create function pg_temp.approvers(n int) returns text[] language plpgsql as $$
declare
  r record;
  res text;
  names text[] := '{}';
begin
  for r in select p.id, coalesce(p.display_name, p.full_name) as name from public.people p where p.auth_user_id is not null order by 2, 1 loop
    begin
      res := pg_temp.act(r.id, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, files_url) select ''studio_item'', id, %L, ''approved'', asset_url from public.studio_items where id = %L', r.id, pg_temp.it(n)));
      raise exception 'undo';
    exception when raise_exception then
      if res = 'done 1' then
        names := names || r.name;
      end if;
    end;
  end loop;
  return names;
end $$;

-- ---- the categories (Q-17 draft) ----------------------------------------------------------------------
select is((select count(*)::int from public.studio_categories where active), 28, 'the draft list has 28 categories, all on');
select is(pg_temp.act(pg_temp.p(91), $q$update public.studio_categories set active = false, name = 'Old films' where code = 'ad_film'$q$),
  'done 1', 'the Studio Team Lead renames a category and switches it off');
select is(pg_temp.act(pg_temp.p(92), $q$update public.studio_categories set active = false where code = 'reel'$q$),
  'done 0', 'a Studio employee does not');
select is(pg_temp.act(pg_temp.p(2), $q$update public.studio_categories set active = false where code = 'reel'$q$),
  'done 0', 'nor the Business Head (docs/04 §3 R; P2-T11 is a separate task)');

-- ---- filing ---------------------------------------------------------------------------------------------
select is(pg_temp.add(91, 1, 92), 'done 1', 'the Studio Team Lead files an item for their employee');
select is((select stage::text || ' ' || brief_ready || ' ' || updated_by_name from public.studio_items where id = pg_temp.it(1)),
  'brief false Omkar F.', 'it starts at brief, not ready, and says who updated it last');
select is(pg_temp.add(92, 2, 92), 'done 1', 'an employee files an item for themselves');
select matches(pg_temp.add(92, 3, 91), '^42501: studio_items: an employee files items for themselves', 'but not for someone else');
select matches(pg_temp.add(91, 3, 11), '^22023: studio_items: the owner is a delivery person', 'HR does not own a studio item');
select matches(pg_temp.add(91, 3, 92, ', stage', $q$, 'edit'$q$), '^22023: studio_items: a new item starts at the brief stage', 'nobody files an item past the brief');
select matches(pg_temp.add(91, 3, 92, ', category_id', format(', %L', (select id from public.studio_categories where code = 'ad_film'))),
  '^22023: studio_items: choose a category from the current list', 'nor with a category that is switched off');
select matches(pg_temp.add(8, 3, 92), '^42501: new row violates row-level security', 'the Account Manager files none (docs/04 §3 S)');
select matches(pg_temp.add(2, 3, 92), '^42501: new row violates row-level security', 'nor the Business Head');

-- ---- the brief gate -------------------------------------------------------------------------------------
select is(private.studio_brief_missing('shoot', null, null, null, ' '), '{category,shot_list,shoot_date,location}'::text[], 'a shoot needs four things');
select is(private.studio_brief_missing('design', null, null, null, null), '{category,shot_list}'::text[], 'a design needs no shoot date or location');
select matches(pg_temp.upd(92, 1, 'brief_ready = true'), '^22023: studio_items: the brief is not complete', 'an incomplete brief is not confirmed');
select matches(pg_temp.upd(92, 1, $$shot_list_url = 'http://drive.example/x'$$), '^23514', 'links are https');
select matches(pg_temp.upd(92, 1, $$shot_list_url = 'https://user:word@drive.example/x'$$), '^23514', 'and carry no user name or password (G-07)');
select is(pg_temp.upd(92, 1, $$shot_list_url = 'https://drive.example/list'$$), 'done 1', 'the employee adds the shot list');
select is(pg_temp.upd(92, 1, $$stage = 'scheduled'$$), 'done 1', 'scheduling needs no finished brief');
select matches(pg_temp.upd(92, 1, $$stage = 'shoot_generate'$$), '^22023: studio_items: the brief must be ready before production starts', 'production does');
select is(pg_temp.upd(91, 1, format($$category_id = %L, shoot_date = '2027-02-20', location = 'Fictional studio 2'$$,
  (select id from public.studio_categories where code = 'product_photography'))), 'done 1', 'the Team Lead sets the category, date and place');
select is(pg_temp.upd(92, 1, $$brief_ready = true, brief_ready_at = '2020-01-01'$$), 'done 1', 'now the brief is confirmed');
select is((select brief_ready_at = now() from public.studio_items where id = pg_temp.it(1)), true, 'when is the database''s, not the caller''s');
select matches(pg_temp.upd(91, 1, 'location = null'), '^22023: studio_items: the brief is not complete', 'a confirmed brief stays complete');
select is(pg_temp.upd(92, 1, $$stage = 'shoot_generate'$$), 'done 1', 'production starts');
select matches(pg_temp.upd(92, 1, 'brief_ready = false'), '^22023: studio_items: production has started', 'and the brief stays confirmed');

-- ---- who fills what ---------------------------------------------------------------------------------------
select matches(pg_temp.upd(92, 1, $$due_on = '2027-04-01'$$), '^42501: studio_items: only the Team Lead changes', 'the owner does not move their own due date');
select matches(pg_temp.upd(92, 1, format('owner_id = %L', pg_temp.p(91))), '^42501: studio_items: only the Team Lead changes', 'nor hand the item on');
select matches(pg_temp.upd(92, 1, $$rework = true, rework_reason = 'x'$$), '^42501: studio_items: only the Team Lead changes', 'nor mark rework');
select is(pg_temp.upd(91, 1, $$due_on = '2027-03-05'$$), 'done 1', 'the Team Lead moves the due date');
select matches(pg_temp.upd(91, 1, 'rework = true'), '^22023: studio_items: say why it needed rework', 'rework needs a reason');
select matches(pg_temp.upd(92, 1, $$stage = 'cancelled'$$), '^42501: studio_items: only the Team Lead cancels', 'an employee does not cancel');
select is(pg_temp.upd(8, 1, $$stage = 'edit'$$), 'done 0', 'the Account Manager does not move the stage');
select matches(pg_temp.upd(92, 1, $$stage = 'client_review'$$), '^22023: studio_items: this is not the next stage', 'stages are not skipped');

-- ---- reviews ------------------------------------------------------------------------------------------------
select matches(pg_temp.review(91, 1, 'approved'), '^22023: reviews: a studio item is reviewed while it is at internal review', 'no review during the shoot');
select is(pg_temp.upd(92, 1, $$stage = 'internal_review'$$), 'done 1', 'to internal review');
select matches(pg_temp.review(92, 1, 'approved'), '^42501', 'the owner does not review their own item');
select matches(pg_temp.review(8, 1, 'approved'), '^22023: reviews: the client''s answer is recorded while', 'the Account Manager waits for client review');
select matches(pg_temp.review(91, 1, 'changes_requested', ' '), '^22023: reviews: say what to change', 'changes need a note');
select is(pg_temp.review(91, 1, 'changes_requested', 'Crop tighter'), 'done 1', 'the Team Lead asks for changes');
select is(pg_temp.st(1), 'changes', 'which sends the item to Changes');
select is(pg_temp.upd(92, 1, $$stage = 'internal_review'$$), 'done 1', 'back to internal review');
select matches(pg_temp.review(91, 1, 'approved'), '^22023: reviews: there are no final files to approve yet', 'an approval is of files');
select is(pg_temp.upd(92, 1, $$asset_url = 'https://drive.example/v1'$$), 'done 1', 'the owner adds them');
select is(pg_temp.review(91, 1, 'approved'), 'done 1', 'approved');
select is(pg_temp.st(1), 'internal_review', 'an approval moves nothing by itself');
select is(pg_temp.upd(92, 1, $$stage = 'client_review'$$), 'done 1', 'to the client');
select matches(pg_temp.review(91, 1, 'approved'), '^42501: reviews: the client''s answer is recorded by the brand''s Account Manager', 'the Team Lead does not answer for the client');
select is(pg_temp.review(8, 1, 'changes_requested', 'Client wants a wider shot'), 'done 1', 'the Account Manager records the client''s answer');
select is((select stage::text || ' ' || updated_by_name from public.studio_items where id = pg_temp.it(1)), 'changes Harish T.',
  'the item goes to Changes, and the board names who did it');
select is(array(select round || ' ' || decision from public.reviews where record_id = pg_temp.it(1) order by round),
  '{"1 changes_requested","2 approved","3 changes_requested"}'::text[], 'the database numbers the rounds (STU-04), whatever was sent');
select matches(pg_temp.act(pg_temp.p(91), format($$update public.reviews set decision = 'approved' where record_id = %L$$, pg_temp.it(1))),
  '^42501: reviews: a recorded studio review is not edited', 'a recorded review is history');

-- ---- delivery and handover ------------------------------------------------------------------------------------
create function pg_temp.hand(p int, n int, b int, f text, t text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format(
    'insert into public.handoffs (from_department_id, to_department_id, brand_id, due_on, requested_by, status, studio_item_id) values (%L, %L, %L, ''2027-03-10'', %L, ''requested'', %L)',
    pg_temp.dept(f), pg_temp.dept(t), ('b0000000-0000-4000-8000-00000000000' || b)::uuid, pg_temp.p(p), pg_temp.it(n)));
$$;
-- The Studio Team Lead reads the brand itself (not only its studio items) as a member.
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.p(91), 'team_lead', pg_temp.dept('studio'), '2026-01-01');
select is(pg_temp.upd(92, 1, $$stage = 'internal_review'$$), 'done 1', 'fixed and back again');
select matches(pg_temp.upd(92, 1, $$stage = 'delivered', asset_url = null$$), '^22023: studio_items: add the link to the final files', 'no delivery without files');
select matches(pg_temp.upd(92, 1, $$stage = 'delivered'$$), '^22023: studio_items: these files need an internal approval',
  'M-1: the approval from before the client''s changes does not count');
select is(pg_temp.upd(92, 1, $$asset_url = 'https://drive.example/final'$$), 'done 1', 'the owner still changes the files at internal review');
select is(pg_temp.review(91, 1, 'approved'), 'done 1', 'approved again');
select matches(pg_temp.upd(92, 1, $$stage = 'delivered', asset_url = 'https://evil.example/b'$$), '^22023: studio_items: these files need an internal approval',
  'H-2: files swapped after the approval need a new one');
select matches(pg_temp.upd(91, 1, $$stage = 'delivered', delivered_on = '2999-01-01'$$),
  '^22023: studio_items: the delivery day is today or earlier', 'nor in the future');
select matches(pg_temp.upd(91, 1, 'handover_ok = true'), '^22023: studio_items: the handover is checked once', 'the handover check waits for delivery');
select matches(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), '^22023: handoffs: hand over a studio item once it is delivered', 'no handover before delivery');
select is(pg_temp.upd(92, 1, $$stage = 'delivered', delivered_on = '2020-01-01'$$), 'done 1', 'delivered');
select is((select delivered_on = work.local_date(now()) from public.studio_items where id = pg_temp.it(1)), true, 'L-1: on today''s IST date, whatever day the employee sent');
select matches(pg_temp.upd(92, 1, 'handover_ok = true'), '^42501: studio_items: only the Team Lead changes', 'the owner does not check their own handover');
select matches(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), '^22023: handoffs: hand over a studio item once it is delivered', 'nor hand over unchecked files');
select is(pg_temp.upd(91, 1, 'handover_ok = true, handover_files_url = asset_url'), 'done 1', 'the Team Lead checks the files');
select matches(pg_temp.hand(91, 1, 2, 'studio', 'performance_ads'), '^42501: handoffs: a studio item leaves Studio', 'not on another brand');
select matches(pg_temp.hand(9, 1, 1, 'social_media', 'performance_ads'), '^42501: handoffs: a studio item leaves Studio', 'not from another department');
select is(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), 'done 1', 'handed to Performance ads');
select matches(pg_temp.act(pg_temp.p(91), format('update public.handoffs set studio_item_id = null where studio_item_id = %L', pg_temp.it(1))),
  '^42501: handoffs: the studio item on a handoff does not change', 'the item stays on its handoff');
select matches(pg_temp.upd(92, 1, $$stage = 'changes'$$), '^42501: studio_items: only the Team Lead cancels an item or opens it again', 'an employee does not re-open a delivered item');
select is(pg_temp.upd(91, 1, $$stage = 'changes'$$), 'done 1', 'the Team Lead does');
select is((select delivered_on is null and handover_ok is null from public.studio_items where id = pg_temp.it(1)), true, 'and the delivery and its check start over');

-- ---- round 2: the security review ---------------------------------------------------------------------------
-- H-1 and M-2: an item keeps its id and its brand.
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select ('b0000000-0000-4000-8000-00000000000' || b)::uuid, pg_temp.p(x), 'executor', pg_temp.dept('studio'), '2026-01-01'
from (values (3, 91), (3, 92)) v(b, x);
select pg_temp.put(10, 92, 'edit');
select matches(pg_temp.upd(92, 10, 'id = gen_random_uuid()'), '^42501: studio_items: the id of an item does not change', 'H-1: an item keeps its id');
select is(pg_temp.add(92, 11, 92), 'done 1', 'H-1: a new item does not take the id it was sent');
select matches(pg_temp.upd(92, 10, $$brand_id = 'b0000000-0000-4000-8000-000000000003'$$), '^42501: studio_items: an item stays on its brand',
  'M-2: a writer on both brands does not move it');
select is(pg_temp.upd(92, 10, format($$approved_by_id = %L, client_approved_at = now(), worker_ids = null$$, pg_temp.p(91))), 'done 1', 'approvals and workers sent by hand');
select is((select approved_by_id is null and client_approved_at is null and worker_ids = array[pg_temp.p(92)] from public.studio_items where id = pg_temp.it(10)),
  true, 'M-1: are not taken: the database keeps them');

-- H-2: from client review on, an employee does not change the files; the lead's change voids what was approved.
select pg_temp.put(12, 92, 'client_review', 91);
select matches(pg_temp.upd(92, 12, $$asset_url = 'https://evil.example/b'$$), '^42501: studio_items: the files are fixed from client review on', 'H-2: not at client review');
select is(pg_temp.review(8, 12, 'approved'), 'done 1', 'the client approves');
select is((select client_approved_at is not null from public.studio_items where id = pg_temp.it(12)), true, 'which is noted on the item');
select is(pg_temp.upd(91, 12, $$asset_url = 'https://drive.example/c'$$), 'done 1', 'the lead changes the files');
select is((select client_approved_at is null and approved_by_id is null from public.studio_items where id = pg_temp.it(12)), true, 'H-2: and both approvals go');
select matches(pg_temp.upd(91, 12, $$stage = 'delivered'$$), '^22023: studio_items: these files need an internal approval', 'so it goes back through Changes');
select pg_temp.put(13, 92, 'client_review', 91);
select is(pg_temp.upd(92, 13, $$stage = 'delivered'$$), 'done 1', 'client approval stays optional before delivery');
select matches(pg_temp.upd(92, 13, $$asset_url = 'https://evil.example/b'$$), '^42501: studio_items: the files are fixed from client review on', 'H-2: not once delivered');
select is(pg_temp.upd(91, 13, 'handover_ok = true, handover_files_url = asset_url'), 'done 1', 'the lead checks the files');
select is(pg_temp.upd(91, 13, $$asset_url = 'https://drive.example/c'$$), 'done 1', 'the lead puts new files on the delivered item');
select is((select handover_ok is null and approved_by_id is null from public.studio_items where id = pg_temp.it(13)), true, 'H-2: which clears the check and the approval');
select is(pg_temp.upd(9, 13, 'handover_ok = true, handover_files_url = asset_url'), 'done 1', 'checked again, by the other Team Lead (S-1)');
select is(pg_temp.hand(91, 13, 1, 'studio', 'performance_ads'), 'done 1', 'handed over');
select matches(pg_temp.upd(91, 13, $$asset_url = 'https://drive.example/d'$$), '^42501: studio_items: these files are handed over', 'H-2: handed-over files stay');
select matches(pg_temp.act(pg_temp.p(2), format($$update public.handoffs set brand_id = 'b0000000-0000-4000-8000-000000000002' where studio_item_id = %L$$, pg_temp.it(13))),
  '^42501: handoffs: a handoff with a studio item keeps its brand', 'M-2: nor does its handoff move to another brand');
select matches(pg_temp.act(pg_temp.p(2), format($$update public.handoffs set from_department_id = %L where studio_item_id = %L$$, pg_temp.dept('social_media'), pg_temp.it(13))),
  '^42501: handoffs: a handoff with a studio item keeps its brand', 'M-2: or to another from-department');
update public.handoffs set status = 'declined', decline_reason = 'Wrong size' where studio_item_id = pg_temp.it(13);
select is(pg_temp.upd(91, 13, $$asset_url = 'https://drive.example/d'$$), 'done 1', 'until the handoff is declined');

-- M-1: an approval by someone who did not do the work.
select pg_temp.put(14, 92, 'internal_review');
select matches(pg_temp.upd(92, 14, $$stage = 'client_review'$$), '^22023: studio_items: these files need an internal approval', 'M-1: not to the client unreviewed');
select matches(pg_temp.upd(91, 14, $$stage = 'delivered'$$), '^22023: studio_items: these files need an internal approval', 'M-1: nor delivered, by the lead either');
select pg_temp.put(15, 91, 'internal_review');
select matches(pg_temp.review(91, 15, 'approved'), '^42501', 'M-1: a Team Lead does not review their own item');
select is(array(select r.name from pg_temp.reviewers(91, 15) r), '{"Bharat T.","Isha T."}'::text[], 'the page names who can: the other Team Lead on the brand, and the Business Head above');
select is(array(select r.name from pg_temp.reviewers(91, 15) r), pg_temp.approvers(15), 'exactly the people whose approval is taken, on the lead''s item');
select is(array(select r.name from pg_temp.reviewers(92, 14) r), pg_temp.approvers(14), 'and on the employee''s item');
select is(array(select r.name from pg_temp.reviewers(11, 15) r), '{}'::text[], 'nobody is named to a person who does not read the item');
select is(pg_temp.upd(91, 15, format('owner_id = %L', pg_temp.p(92))), 'done 1', 'the lead gives the item to someone else');
select matches(pg_temp.review(91, 15, 'approved'), '^42501: reviews: someone who did not work on the item reviews it', 'M-1: and still does not review it');
select is(pg_temp.review(2, 15, 'approved'), 'done 1', 'the Business Head does');
select is(pg_temp.upd(91, 15, $$stage = 'delivered'$$), 'done 1', 'delivered');
select matches(pg_temp.upd(91, 15, 'handover_ok = true'), '^42501: studio_items: someone who did not work on the item checks', 'M-1: nor check their own handover');
select pg_temp.put(16, 92, 'internal_review', 9);
select is(pg_temp.upd(91, 16, format('owner_id = %L', pg_temp.p(9))), 'done 1', 'the item goes to the person who approved it');
select matches(pg_temp.upd(91, 16, $$stage = 'delivered'$$), '^22023: studio_items: these files need an internal approval', 'M-1: whose approval no longer counts');
select pg_temp.put(17, 92, 'internal_review', 2);
update public.studio_items set worker_ids = array[pg_temp.p(92), pg_temp.p(2)] where id = pg_temp.it(17);
select is(pg_temp.upd(92, 17, $$stage = 'delivered'$$), 'done 1', 'the Business Head''s approval counts on work of their own (user decision)');

-- M-3: one session cannot show the wait (the build report has the two-session runs), so this pins the lock.
select is((select prosrc ~ 'for update' from pg_proc where oid = 'private.lock_studio_item(uuid)'::regprocedure), true, 'M-3: the item is locked before its stage is read');
select is((select count(*)::int from pg_proc where oid in ('private.guard_studio_reviews()'::regprocedure, 'private.guard_handoff_studio_item()'::regprocedure)
           and prosrc ~ 's := private.lock_studio_item'), 2, 'M-3: by a review and by a handoff');

-- L-2: who records the client's answer. 95: an Account Manager who is only a member of b1.
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
select pg_temp.p(95), pg_temp.p(95), 'studio.am@kigantoglobal.test', 'Meera Fixture', 'Meera F.', 'account_manager', d.unit_id, d.id, 'active'
from public.departments d where d.code = 'account_management';
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.p(95), 'observer', '2026-01-01');
select pg_temp.put(18, 92, 'client_review', 91);
select matches(pg_temp.review(95, 18, 'approved'), '^42501: reviews: the client''s answer is recorded by the brand''s Account Manager', 'L-2: not an Account Manager of another brand');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(8), pg_temp.p(95), work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}');
select is(pg_temp.review(95, 18, 'approved'), 'done 1', 'unless they cover that person''s approvals (F17)');
select pg_temp.put(20, 92, 'client_review', 2);
update public.studio_items set worker_ids = array[pg_temp.p(9), pg_temp.p(92)] where id = pg_temp.it(20);
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(8), pg_temp.p(9), work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}');
select matches(pg_temp.review(9, 20, 'approved'), '^42501: reviews: the client''s answer is recorded by the brand''s Account Manager', 'L-2: nor a cover who worked on the item');
select is(pg_temp.review(9, 18, 'approved'), 'done 1', 'who may on an item they did not work on');
select pg_temp.put(19, 92, 'client_review', 91);
select is(pg_temp.review(2, 19, 'approved'), 'done 1', 'and the Business Head may');
select matches(pg_temp.review(1, 19, 'approved'), '^42501', 'the Founder not before P2-T11 opens reviews to them (can_review)');

-- L-3 and L-4: the kind is stored by the database; a score is 1 to 5.
select is(array(select kind || ' ' || decision from public.reviews where record_id = pg_temp.it(1) order by round),
  '{"internal changes_requested","internal approved","client changes_requested","internal approved"}'::text[], 'L-3: each review keeps what it was');
select is(pg_temp.act(pg_temp.p(91), format($$insert into public.reviews (record_type, record_id, reviewer_id, decision, kind, files_url) values ('studio_item', %L, %L, 'approved', 'client', 'https://drive.example/a')$$, pg_temp.it(14), pg_temp.p(91))),
  'done 1', 'a review sent as the client''s');
select is(array(select kind from public.reviews where record_id = pg_temp.it(14)), '{internal}'::text[], 'L-3: is stored as what it is');
insert into public.content_items (id, brand_id, title, format, owner_id, planned_publish_at, status)
values (pg_temp.it(50), 'b0000000-0000-4000-8000-000000000001', 'Fictional post', 'reel', pg_temp.p(10), '2027-03-01', 'internal_review');
select is(pg_temp.act(pg_temp.p(9), format($$insert into public.reviews (record_type, record_id, reviewer_id, decision, note, kind) values ('content_item', %L, %L, 'changes_requested', 'Fictional', 'client')$$, pg_temp.it(50), pg_temp.p(9))),
  'done 1', 'a content review sent as the client''s');
select matches(pg_temp.act(pg_temp.p(9), format($$update public.reviews set kind = 'client' where record_id = %L$$, pg_temp.it(50))), '^42501', 'and not changed to it afterwards');
select is(array(select kind from public.reviews where record_id = pg_temp.it(50)), '{internal}'::text[], 'L-3: stays internal: a post has a client''s answer at client review only (P3-T05)');
select matches(pg_temp.act(pg_temp.p(91), format($$insert into public.reviews (record_type, record_id, reviewer_id, decision, score, files_url) values ('studio_item', %L, %L, 'approved', 999, 'https://drive.example/a')$$, pg_temp.it(14), pg_temp.p(91))),
  '^23514', 'L-4: no score of 999');

-- ---- round 3: the combined review ---------------------------------------------------------------------------
-- S-1: whoever puts in final files worked on the item. 91 is not the owner here.
select pg_temp.put(30, 92, 'internal_review');
select is(pg_temp.upd(91, 30, $$asset_url = 'https://drive.example/mine'$$), 'done 1', 'the lead puts in files on someone else''s item');
select matches(pg_temp.review(91, 30, 'approved'), '^42501: reviews: someone who did not work on the item reviews it', 'S-1: and does not approve them');
select is(array(select r.name from pg_temp.reviewers(92, 30) r), pg_temp.approvers(30), 'S-1: the page does not name them either');
select is(pg_temp.review(9, 30, 'approved'), 'done 1', 'another Team Lead does');
select is(pg_temp.upd(92, 30, $$stage = 'delivered'$$), 'done 1', 'delivered');
select matches(pg_temp.upd(91, 30, 'handover_ok = true, handover_files_url = asset_url'), '^42501: studio_items: someone who did not work on the item checks', 'S-1: nor do they tick the handover check');
-- The second route: files put in while filing the item, before production, then the item is given away.
select is(pg_temp.add(91, 31, 91, ', asset_url', $q$, 'https://drive.example/early'$q$), 'done 1', 'a lead files their own item with the files in it');
select is(pg_temp.upd(91, 31, format('owner_id = %L', pg_temp.p(92))), 'done 1', 'and gives it away before production');
select is((select worker_ids from public.studio_items where id = pg_temp.it(31)), array[pg_temp.p(91)], 'S-1: they stay on the list, and the new owner is not on it yet');
select is(pg_temp.upd(92, 31, $$asset_url = null$$), 'done 1', 'taking files out');
select is((select worker_ids from public.studio_items where id = pg_temp.it(31)), array[pg_temp.p(91)], 'is not putting them in');
-- The Business Head stays exempt. They cannot write yet (P2-T11), so the owner notes them on the list.
select pg_temp.put(32, 92, 'internal_review');
update public.studio_items set worker_ids = array[pg_temp.p(2)] where id = pg_temp.it(32);
select is(pg_temp.review(2, 32, 'approved'), 'done 1', 'S-1: the Business Head approves files of their own');

-- S-3: an approval and a handover check name the files the person saw.
select pg_temp.put(33, 92, 'internal_review');
select matches(pg_temp.act(pg_temp.p(91), format($$insert into public.reviews (record_type, record_id, reviewer_id, decision, files_url) values ('studio_item', %L, %L, 'approved', 'https://drive.example/older')$$, pg_temp.it(33), pg_temp.p(91))),
  '^22023: reviews: the final files are not the ones you saw', 'S-3: no approval of files that were replaced');
select matches(pg_temp.act(pg_temp.p(91), format($$insert into public.reviews (record_type, record_id, reviewer_id, decision) values ('studio_item', %L, %L, 'approved')$$, pg_temp.it(33), pg_temp.p(91))),
  '^22023: reviews: the final files are not the ones you saw', 'S-3: nor one that does not say which files');
select is(pg_temp.review(91, 33, 'approved'), 'done 1', 'of the files as they are, yes');
select is((select files_url from public.reviews where record_id = pg_temp.it(33)), 'https://drive.example/a', 'and the review keeps which');
select is(pg_temp.upd(92, 33, $$stage = 'delivered'$$), 'done 1', 'delivered');
select matches(pg_temp.upd(91, 33, $$handover_ok = true, handover_files_url = 'https://drive.example/older'$$), '^22023: studio_items: the final files are not the ones you saw', 'S-3: no check of files that were replaced');
select matches(pg_temp.upd(91, 33, 'handover_ok = true'), '^22023: studio_items: the final files are not the ones you saw', 'S-3: nor one that does not say which files');
select is(pg_temp.upd(91, 33, 'handover_ok = true, handover_files_url = asset_url'), 'done 1', 'checked');
select matches(pg_temp.upd(91, 33, $$handover_ok = true, handover_files_url = 'https://drive.example/older'$$), '^22023: studio_items: the final files are not the ones you saw', 'S-3: a second check from an old page neither');
select is(pg_temp.upd(91, 33, $$due_on = '2027-03-09'$$), 'done 1', 'other changes leave the check alone');
select is((select handover_ok and handover_files_url = asset_url from public.studio_items where id = pg_temp.it(33)), true, 'it stands');
select is(pg_temp.upd(91, 33, 'handover_ok = false'), 'done 1', 'the lead takes it back');
select is((select handover_files_url from public.studio_items where id = pg_temp.it(33)), null, 'and the link goes with it');
select is(pg_temp.review(91, 14, 'changes_requested', 'x'), 'done 1', 'a request for changes');
select is((select files_url from public.reviews where record_id = pg_temp.it(14) order by round desc limit 1), null, 'names no files');

-- S-4: an approver who becomes the owner after delivery.
select pg_temp.put(34, 92, 'client_review', 9);
select is(pg_temp.upd(92, 34, $$stage = 'delivered'$$), 'done 1', 'delivered on 09''s approval');
select is(pg_temp.upd(91, 34, format('owner_id = %L', pg_temp.p(9))), 'done 1', '09 becomes the owner afterwards');
select is((select approved_by_id from public.studio_items where id = pg_temp.it(34)), pg_temp.p(9), 'S-4: the approval stays');
select matches(pg_temp.upd(9, 34, 'handover_ok = true, handover_files_url = asset_url'), '^42501: studio_items: someone who did not work on the item checks', 'but the handover check is for someone else now');

-- Q-4: one open handoff to a team.
select is(pg_temp.upd(91, 34, 'handover_ok = true, handover_files_url = asset_url'), 'done 1', 'checked by 91');
select is(pg_temp.hand(91, 34, 1, 'studio', 'performance_ads'), 'done 1', 'handed to Performance ads');
select matches(pg_temp.hand(91, 34, 1, 'studio', 'performance_ads'), '^22023: handoffs: this studio item is already handed to that team', 'Q-4: not twice');
select is(pg_temp.hand(91, 34, 1, 'studio', 'social_media'), 'done 1', 'another team may get it too');
select matches(pg_temp.act(pg_temp.p(2), format($$update public.handoffs set to_department_id = %L where studio_item_id = %L and to_department_id = %L$$, pg_temp.dept('performance_ads'), pg_temp.it(34), pg_temp.dept('social_media'))),
  '^22023: handoffs: this studio item is already handed to that team', 'Q-4: nor by changing the team');
update public.handoffs set status = 'declined', decline_reason = 'Wrong size' where studio_item_id = pg_temp.it(34) and to_department_id = pg_temp.dept('performance_ads');
select is(pg_temp.hand(91, 34, 1, 'studio', 'performance_ads'), 'done 1', 'Q-4: again once it was declined');

select * from finish();
rollback;
