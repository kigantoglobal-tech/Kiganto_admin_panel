-- P5 Projects, fix round 2 (F-7; 20261227190000_30c_tech_detour): a detour by another department is no way round the approval,
-- the steps or the documentation of an AI and Tech project, nor round who accepts a milestone. Through the tables, as the API.
-- Seeded people: BH 02, AM 08 (brands b1 to b6). Fixture 91: the Tech Team Lead.
begin;
select plan(38);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('5b280000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
select pg_temp.p(91), pg_temp.p(91), 'detour.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', d.unit_id, d.id, 'active' from public.departments d where d.code = 'tech';
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    res := 'done ' || c;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Saves project m as person n: in this department (null: where it is), with these columns.
create function pg_temp.save(n int, m int, dept text, sets text default null) returns text language sql as $$
  select pg_temp.act(n, format('update public.projects set %s where id = %L', concat_ws(', ', sets,
    (select format('unit_id = %L, department_id = %L', d.unit_id, d.id) from public.departments d where d.code = dept)), pg_temp.i(m)));
$$;
create function pg_temp.st(m int) returns text language sql stable as $$
  select concat_ws(' ', d.code, p.status, coalesce(p.needs_approval::text, '-'), case when p.approved_at is null then 'not approved' else 'approved' end)
  from public.projects p join public.departments d on d.id = p.department_id where p.id = pg_temp.i(m);
$$;
-- Written as the table owner, so nothing is checked.
create function pg_temp.make(m int, dept text, s text, needs boolean, approved boolean default false) returns void language sql as $$
  insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status, approver_id, needs_approval, approved_at, approved_by, waiting_since)
  select pg_temp.i(m), 'DET-' || m, 'b0000000-0000-4000-8000-000000000001', d.unit_id, d.id, 'Detour ' || m, 'website', pg_temp.p(91), s::public.project_status,
         pg_temp.p(2), needs, case when approved then now() end, case when approved then pg_temp.p(2) end, case when s = 'awaiting_approval' then now() end
  from public.departments d where d.code = dept;
$$;
do $$ begin
  perform pg_temp.make(1, 'tech', 'awaiting_approval', true);
  perform pg_temp.make(2, 'tech', 'awaiting_approval', false, true);
  perform pg_temp.make(3, 'tech', 'planning', null);
  perform pg_temp.make(4, 'social_media', 'planning', null);
  perform pg_temp.make(5, 'tech', 'awaiting_approval', false, true);
  perform pg_temp.make(6, 'tech', 'build', null);
end $$;

-- ---- the case of the review: waiting for approval, out as active, and back
select matches(pg_temp.save(8, 1, null, 'status = ''active'''), '^22023: projects.status: this is not a next step', 'straight on it is refused');
select matches(pg_temp.save(8, 1, 'social_media', 'status = ''active'''), '^22023: projects.status: this is not a next step', 'the same with the move to Social media');
select matches(pg_temp.save(8, 1, 'social_media'), '^22023: projects: only AI and Tech', 'nor does it wait there');
select isnt(pg_temp.save(8, 1, 'tech') || ' ' || pg_temp.st(1), 'done 1 tech active true not approved', 'the detour ends as the review found it: no longer');
select is(pg_temp.st(1), 'tech awaiting_approval true not approved', 'it stands where it stood');

-- ---- in more steps: cancelled, out, at work there, and back
select is(pg_temp.save(8, 1, 'social_media', 'status = ''cancelled'''), 'done 1', 'cancelled with the move: a next step');
select is(pg_temp.save(8, 1, null, 'status = ''planning''') || ' ' || pg_temp.save(8, 1, null, 'status = ''active'''), 'done 1 done 1', 'Social media has no approval');
select is((select count(*)::int from unnest('{active,live,build,uat,done}'::text[]) s
           where pg_temp.save(8, 1, 'tech', format('status = %L', s)) like '22023: projects.status: a project comes to AI and Tech%'), 5, 'it does not come back at work, at whatever step');
select matches(pg_temp.save(8, 1, 'tech'), '^22023: projects.status: a project comes to AI and Tech', '... nor as it stands');
select matches(pg_temp.save(8, 1, 'tech', 'status = ''planning'''), '^22023: projects.status: its proposal was never approved', 'nor at planning: it was never approved');
select matches(pg_temp.save(2, 1, 'tech', 'status = ''active'''), '^22023: projects.status: a project comes to AI and Tech', 'nor by the Business Head');
select is(pg_temp.save(8, 1, 'tech', 'status = ''on_hold'''), 'done 1', 'on hold it does');
select matches(pg_temp.save(8, 1, null, 'status = ''active'''), '^22023: projects.status: its proposal was never approved', '... and is not taken up without its approval');
select is(pg_temp.save(8, 1, null, 'status = ''proposal_drafting'''), 'done 1', '... but goes back to drafting');
select is(pg_temp.st(1), 'tech proposal_drafting true not approved', '... where it still needs it');

-- ---- an approval does not outlive the way
select matches(pg_temp.save(8, 2, 'social_media', 'status = ''planning'''), '^22023: projects.status: this is not a next step', 'approved, not sent: not planned elsewhere to skip the sending');
select is(pg_temp.save(8, 2, 'social_media', 'status = ''cancelled'''), 'done 1', 'cancelled and out');
select is(pg_temp.st(2), 'social_media cancelled false not approved', '... which ends the approval, as in Tech');
update public.projects set approved_at = now(), approved_by = pg_temp.p(2), status = 'planning' where id = pg_temp.i(2);
select is(pg_temp.save(8, 2, 'tech', 'status = ''proposal_drafting'', name = ''Another proposal'''), 'done 1', 'one with an old approval comes in with a new proposal');
select is(pg_temp.st(2), 'tech proposal_drafting false not approved', '... which has none');

-- ---- the order of the steps
select matches(pg_temp.save(8, 3, 'social_media', 'status = ''done'''), '^22023: projects.status: this is not a next step', 'planning is not done by leaving');
select is(pg_temp.save(8, 3, 'social_media') || ' ' || pg_temp.save(8, 3, null, 'status = ''active'''), 'done 1 done 1', 'out as it stands, and to work there');
select matches(pg_temp.save(8, 3, 'ai', 'status = ''live'''), '^22023: projects.status: a project comes to AI and Tech', 'AI Studio does not take it in as live');
select is(pg_temp.save(8, 3, 'tech', 'status = ''planning''') || ' ' || pg_temp.save(8, 3, null, 'status = ''build'''), 'done 1 done 1', 'at planning it comes back, and goes on from there');
select matches(pg_temp.save(8, 3, 'ai', 'status = ''live'''), '^22023: projects.status: this is not a next step', 'between Tech and AI Studio the steps hold too');
select is(pg_temp.save(8, 3, 'ai'), 'done 1', '... and the move itself is fine');
select is(pg_temp.act(8, format('insert into public.projects (code, brand_id, unit_id, department_id, name, kind, owner_id, status) select '''', %L, d.unit_id, d.id, ''Detour new'', ''website'', %L, ''active'' from public.departments d where d.code = ''social_media''',
  'b0000000-0000-4000-8000-000000000001', pg_temp.p(91))), 'done 1', 'one is filed in Social media as active');
select matches(pg_temp.act(8, 'update public.projects p set unit_id = d.unit_id, department_id = d.id from public.departments d where d.code = ''tech'' and p.name = ''Detour new'''),
  '^22023: projects.status: a project comes to AI and Tech', '... and not moved in like that');

-- ---- the documentation
select is(pg_temp.save(8, 4, null, 'docs_complete = true') || ' ' || pg_temp.save(8, 4, 'tech', 'docs_complete = true'), 'done 1 done 1', 'documentation ticked elsewhere, and moved in');
select is((select docs_complete from public.projects where id = pg_temp.i(4)), false, '... it is not confirmed in Tech: its Team Lead does that');

-- ---- brand and kind: an approval is for what the approver saw
select is(pg_temp.save(8, 5, null, 'brand_id = ''b0000000-0000-4000-8000-000000000002''') || ' ' || pg_temp.save(8, 5, null, 'brand_id = ''b0000000-0000-4000-8000-000000000001'''), 'done 1 done 1', 'approved, to another brand and back');
select is(pg_temp.st(5), 'tech awaiting_approval false not approved', '... the approval is gone');
update public.projects set approved_at = now(), approved_by = pg_temp.p(2) where id = pg_temp.i(5);
select is(pg_temp.save(8, 5, null, 'kind = ''app''') || ' ' || pg_temp.save(8, 5, null, 'kind = ''website'''), 'done 1 done 1', 'approved again, the kind there and back');
select matches(pg_temp.save(8, 5, null, 'status = ''proposal_sent'''), '^22023: projects.status: the proposal needs its internal approval', '... and it is not sent');

-- ---- milestones: whoever handed one in does not accept it after any detour
insert into public.milestones (id, project_id, name, due_on) values (pg_temp.i(61), pg_temp.i(6), 'Beta', '2027-01-15');
select is(pg_temp.act(8, format('update public.milestones set status = ''submitted'' where id = %L', pg_temp.i(61))) || ' ' || pg_temp.save(8, 6, 'social_media') || ' ' || pg_temp.save(8, 6, null, 'brand_id = ''b0000000-0000-4000-8000-000000000002'''),
  'done 1 done 1 done 1', 'the Account Manager hands it in, then moves the project and its brand');
select matches(pg_temp.act(8, format('update public.milestones set status = ''accepted'' where id = %L', pg_temp.i(61))), '^42501: milestones.status', '... and does not accept it there');

-- ---- who is not bound
update public.projects p set unit_id = d.unit_id, department_id = d.id, status = 'live' from public.departments d where d.code = 'tech' and p.id = pg_temp.i(6);
select is(pg_temp.st(6), 'tech live - not approved', 'an import or a job writes what it has');
select is(pg_temp.save(91, 6, null, 'status = ''active'''), 'done 1', '... and the project goes on from there');
select * from finish();
rollback;
