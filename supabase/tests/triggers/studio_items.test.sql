-- P3-T08: Studio production (20261225180000_29_studio): the draft categories, the brief gate, the stage
-- moves, delivery and handover check, who fills what, the internal review and the client's answer, and a
-- handoff that carries an item. Row reach per role is 17_studio; the alert rule is alerts/09_studio_rule.
begin;
select plan(68);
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
-- A new item as person p, owned by o, on b1.
create function pg_temp.add(p int, n int, o int, more_cols text default '', more_vals text default '') returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format(
    'insert into public.studio_items (id, brand_id, type, title, owner_id, due_on%s) values (%L, ''b0000000-0000-4000-8000-000000000001'', ''shoot'', ''Fictional shoot'', %L, ''2027-03-01''%s)',
    more_cols, pg_temp.it(n), pg_temp.p(o), more_vals));
$$;
create function pg_temp.review(p int, n int, d text, note text default null) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format(
    'insert into public.reviews (record_type, record_id, reviewer_id, decision, note, round) values (''studio_item'', %L, %L, %L, %L, 7)',
    pg_temp.it(n), pg_temp.p(p), d, note));
$$;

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
select is(pg_temp.review(91, 1, 'approved'), 'done 1', 'approved');
select is(pg_temp.st(1), 'internal_review', 'an approval moves nothing by itself');
select is(pg_temp.upd(92, 1, $$stage = 'client_review'$$), 'done 1', 'to the client');
select matches(pg_temp.review(91, 1, 'approved'), '^42501: reviews: the client''s answer is recorded by the Account Manager', 'the Team Lead does not answer for the client');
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
select matches(pg_temp.upd(92, 1, $$stage = 'delivered'$$), '^22023: studio_items: add the link to the final files', 'no delivery without files');
select matches(pg_temp.upd(92, 1, $$stage = 'delivered', asset_url = 'https://drive.example/final', delivered_on = '2999-01-01'$$),
  '^22023: studio_items: the delivery day is today or earlier', 'nor in the future');
select matches(pg_temp.upd(91, 1, 'handover_ok = true'), '^22023: studio_items: the handover is checked once', 'the handover check waits for delivery');
select matches(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), '^22023: handoffs: hand over a studio item once it is delivered', 'no handover before delivery');
select is(pg_temp.upd(92, 1, $$stage = 'delivered', asset_url = 'https://drive.example/final'$$), 'done 1', 'delivered');
select is((select delivered_on = work.local_date(now()) from public.studio_items where id = pg_temp.it(1)), true, 'on today''s IST date');
select matches(pg_temp.upd(92, 1, 'handover_ok = true'), '^42501: studio_items: only the Team Lead changes', 'the owner does not check their own handover');
select matches(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), '^22023: handoffs: hand over a studio item once it is delivered', 'nor hand over unchecked files');
select is(pg_temp.upd(91, 1, 'handover_ok = true'), 'done 1', 'the Team Lead checks the files');
select matches(pg_temp.hand(91, 1, 2, 'studio', 'performance_ads'), '^42501: handoffs: a studio item leaves Studio', 'not on another brand');
select matches(pg_temp.hand(9, 1, 1, 'social_media', 'performance_ads'), '^42501: handoffs: a studio item leaves Studio', 'not from another department');
select is(pg_temp.hand(91, 1, 1, 'studio', 'performance_ads'), 'done 1', 'handed to Performance ads');
select matches(pg_temp.act(pg_temp.p(91), format('update public.handoffs set studio_item_id = null where studio_item_id = %L', pg_temp.it(1))),
  '^42501: handoffs: the studio item on a handoff does not change', 'the item stays on its handoff');
select matches(pg_temp.upd(92, 1, $$stage = 'changes'$$), '^42501: studio_items: only the Team Lead cancels an item or opens it again', 'an employee does not re-open a delivered item');
select is(pg_temp.upd(91, 1, $$stage = 'changes'$$), 'done 1', 'the Team Lead does');
select is((select delivered_on is null and handover_ok is null from public.studio_items where id = pg_temp.it(1)), true, 'and the delivery and its check start over');

select * from finish();
rollback;
