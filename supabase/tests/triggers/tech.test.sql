-- P4-T08: AI and Tech delivery (20261226080000_30_tech): the project steps and the internal approval,
-- docs_complete, milestones, defects and their fix time in working hours, releases, incidents, evaluations,
-- who fills what, and no secrets in the text. Row reach per role is rls/18_tech; the alert rule is
-- alerts/09_tech_rule.
begin;
select plan(118);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh (reaches Tech by a unit grant), 05 hos, 06 exec,
-- 07 ops, 08 am (b1 to b6), 09 tl (social media), 10 emp (social media), 11 hr, 12 talent, 13 fin, 14 admin.
-- The seed has nobody in Tech, so three fictional fixtures: 91 the Tech Team Lead, 92 a developer who is a
-- member of the project, 93 a developer who is not.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(91), 'tech.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', pg_temp.p(2)),
             (pg_temp.p(92), 'tech.dev@kigantoglobal.test', 'Priya Fixture', 'Priya F.', 'employee', pg_temp.p(91)),
             (pg_temp.p(93), 'tech.dev2@kigantoglobal.test', 'Ravi Fixture', 'Ravi F.', 'employee', pg_temp.p(91)))
     as v(id, mail, name, short, role, boss)
join public.departments d on d.code = 'tech';
update public.departments set lead_person_id = pg_temp.p(91) where code = 'tech';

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
-- One value read as that person.
create function pg_temp.val(p int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.upd(p int, t text, n int, sets text) returns text language sql as $$
  select pg_temp.act(p, format('update public.%I set %s where id = %L', t, sets, pg_temp.i(n)));
$$;
create function pg_temp.decide(p int, n int, ok boolean, note text default null) returns text language sql as $$
  select pg_temp.act(p, format('select public.decide_project_proposal(%L, %L, %L, %L)', pg_temp.i(n), ok, note,
    (select to_jsonb(x) from (select name, kind, brand_id, description, proposal_version from public.projects where id = pg_temp.i(n)) x)));
$$;

-- 1: a Tech website for b1, owned by the developer 92. 2: an internal AI tool with no department. 3: a social
-- media retainer (not AI or Tech). Written as the table owner, so nothing is checked here.
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status) values
  (pg_temp.i(1), 'T30-1', 'b0000000-0000-4000-8000-000000000001', pg_temp.unit('tech'), pg_temp.dept('tech'), 'Store', 'website', pg_temp.p(92), 'proposal_drafting'),
  (pg_temp.i(2), 'T30-2', null, pg_temp.unit('ai_studio'), null, 'Bot', 'chatbot', pg_temp.p(2), 'planning'),
  (pg_temp.i(3), 'T30-3', 'b0000000-0000-4000-8000-000000000001', pg_temp.unit('agency'), pg_temp.dept('social_media'), 'Retainer', 'retainer_delivery', pg_temp.p(9), 'planning');

-- ---------------------------------------------------------------- rights, for all 14 roles
create function pg_temp.rights(p int, n int) returns text language sql as $$
  select coalesce(pg_temp.val(p, format(
    'select concat(can_edit::int, can_work::int, can_lead::int, can_accept::int, can_decide::int) from public.tech_project_rights(%L)', pg_temp.i(n))), '-');
$$;
select is((select string_agg(lpad(n::text, 2, '0') || ' ' || pg_temp.rights(n, 1), ' | ' order by n) from generate_series(1, 14) n),
  '01 00000 | 02 11110 | 03 - | 04 11110 | 05 - | 06 - | 07 - | 08 11010 | 09 00000 | 10 00000 | 11 - | 12 - | 13 - | 14 -',
  'rights on a Tech project of b1 (edit, work, lead, accept, decide): the Founder reads; BH and OH all; the AM without the lead part; the social media team on b1 reads; nobody else has a row');
select is(array[pg_temp.rights(91, 1), pg_temp.rights(92, 1), pg_temp.rights(93, 1)], '{11110,01000,-}'::text[],
  'the Tech Team Lead leads it; its owner works on it; another developer does not see it');
select is((select string_agg(lpad(n::text, 2, '0'), ' ' order by n) from generate_series(1, 14) n
           where pg_temp.val(n, format('select count(*)::text from public.tech_project_people(%L)', pg_temp.i(1))) not in ('0')),
  '02 04 08', 'the people list: for the people who work on the project only');
select is(pg_temp.val(91, format('select string_agg(right(person_id::text, 2), '' '' order by person_id) filter (where can_fix) || '' | '' || string_agg(right(person_id::text, 2), '' '' order by person_id) filter (where can_approve) from public.tech_project_people(%L)', pg_temp.i(1))),
  '02 04 08 09 10 91 92 | 02 04 09', 'who can open it, and who may approve if the Team Lead asks: the Business Head, heads and Team Leads who can open it, not its owner nor the one asking');
select is((select count(*)::int from public.people p, generate_series(1, 3) n where private.is_project_worker(p.id)
           and ((p.id = any (threads.record_readers('project', pg_temp.i(n), null))) is distinct from private.can_fix_defect(p.id, pg_temp.i(n)))), 0,
  'the fixer check answers by the project''s readers, for everyone and every project');
select is(pg_temp.val(91, format('select string_agg(right(person_id::text, 2), '' '' order by person_id) from public.tech_project_people(%L) where can_approve', pg_temp.i(1))),
  (select string_agg(right(p.id::text, 2), ' ' order by p.id) from public.people p where private.can_approve_project(p.id, pg_temp.i(1)) and p.id <> pg_temp.p(91)), 'the list of approvers and the check on the project agree');
select is(pg_temp.val(92, 'select string_agg(severity || '' '' || hours, '', '') from public.defect_fix_hours()'), 'critical 9, high 18, medium 45, low 90', 'fix times by severity');

-- ---------------------------------------------------------------- filing a project
select is(pg_temp.act(91, format($q$ insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, status, approved_at, docs_complete)
  values (%L, 'MINE', %L, %L, '  New app ', 'app', %L, 'proposal_drafting', now(), true) $q$, pg_temp.i(9), pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.p(91))), 'done 1', 'the Team Lead files a project');
select is((select concat_ws(' ', code ~ '^PRJ-[0-9]{4}$', id = pg_temp.i(9), approved_at is null, docs_complete, name) from public.projects where name = 'New app'),
  't f t f New app', '... with a code and an id from the database, not approved, docs not confirmed');
select is(pg_temp.act(91, format($q$ insert into public.projects (code, unit_id, department_id, name, kind, owner_id, status) values ('', %L, %L, 'X', 'app', %L, 'live') $q$,
  pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.p(91))), '22023: projects: a project starts at proposal drafting or at planning', 'a project starts at its first steps');
select is(pg_temp.act(91, format($q$ insert into public.projects (code, unit_id, department_id, name, kind, owner_id) values ('', %L, %L, 'X', 'app', %L) $q$,
  pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.p(11))), '22023: projects.owner_id: the owner is someone who works here and delivers projects', 'HR owns no project');
select matches(pg_temp.act(92, format($q$ insert into public.projects (code, unit_id, department_id, name, kind, owner_id) values ('', %L, %L, 'X', 'app', %L) $q$,
  pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.p(92))), '^42501: new row violates', 'an employee files none (policy, unchanged)');
insert into public.projects (code, unit_id, name, kind, owner_id) values ('', pg_temp.unit('tech'), 'By a job', 'app', pg_temp.p(91));
select matches((select code from public.projects where name = 'By a job'), '^PRJ-[0-9]{4}$', 'a job that gives no code gets one');

-- ---------------------------------------------------------------- the internal approval
select is(pg_temp.upd(91, 'projects', 1, $$status = 'proposal_sent'$$), '22023: projects.status: this is not a next step of the project (docs/02 F26)', 'a proposal is not sent from drafting');
select matches(pg_temp.upd(91, 'projects', 1, $$status = 'awaiting_approval'$$), '^22023: projects.approver_id: choose the Business Head', 'no approver, no approval');
select matches(pg_temp.upd(91, 'projects', 1, format('status = ''awaiting_approval'', approver_id = %L', pg_temp.p(3))), '^22023: projects.approver_id', 'an approver who cannot open the project is refused');
select matches(pg_temp.upd(91, 'projects', 1, format('status = ''awaiting_approval'', approver_id = %L', pg_temp.p(1))), '^22023: projects.approver_id', 'the Founder reads projects only (docs/04 §3; P2-T11 changes it)');
select matches(pg_temp.upd(91, 'projects', 1, format('status = ''awaiting_approval'', approver_id = %L', pg_temp.p(92))), '^22023: projects.approver_id', 'nor its owner');
select is(pg_temp.upd(92, 'projects', 1, $$name = 'Mine'$$), 'done 0', 'an owner who is an employee does not change the project (policy, unchanged)');
select is(pg_temp.upd(91, 'projects', 1, format('status = ''awaiting_approval'', approver_id = %L, waiting_since = ''2020-01-01'', approved_at = now(), approved_by = %L', pg_temp.p(4), pg_temp.p(91))), 'done 1', 'sent to the Operations Head');
select is((select concat_ws(' ', status, waiting_since = now(), approval_asker_ids = array[pg_temp.p(91)], approved_at is null, approved_by is null) from public.projects where id = pg_temp.i(1)),
  'awaiting_approval t t t t', '... waiting from now, whatever was typed; who asked is kept; not approved');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || kind || ' ' || title || ' ' || link_path, ', ') from public.notifications where record_id = pg_temp.i(1)),
  '04 decision_needed Proposal to approve: T30-1 /tech/projects/T30-1', 'the approver hears at once, with no project name');
select is(pg_temp.upd(91, 'projects', 1, $$status = 'proposal_sent'$$), '22023: projects.status: the proposal needs its internal approval before it is sent', 'not sent before the approval');
select is(pg_temp.upd(91, 'projects', 1, 'approved_at = now()'), 'done 1', 'a typed approval is ignored');
select is((select approved_at from public.projects where id = pg_temp.i(1)), null, '... and nothing is approved');
select is((select string_agg(lpad(n::text, 2, '0') || ' ' || left(pg_temp.decide(n, 1, false, null), 5), ' ' order by n) from generate_series(1, 14) n),
  '01 42501 02 22023 03 42501 04 22023 05 42501 06 42501 07 42501 08 42501 09 42501 10 42501 11 42501 12 42501 13 42501 14 42501',
  'who may decide, for the 14 roles: the Business Head and the approver (asked for a reason), nobody else');
select matches(pg_temp.decide(91, 1, true), '^42501', 'whoever asked does not approve');
select matches(pg_temp.decide(92, 1, true), '^42501', 'nor the owner');
-- Cover: the Operations Head hands approvals to the Team Lead who asked, then to someone else.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(4), pg_temp.p(91), pg_temp.today(), pg_temp.today(), '{approvals}');
select matches(pg_temp.decide(91, 1, true), '^42501', 'not even while covering the approver');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (pg_temp.p(4), pg_temp.p(9), pg_temp.today(), pg_temp.today(), '{approvals}');
select is(pg_temp.rights(9, 1), '00001', 'whoever else covers the approver decides');
select is(pg_temp.decide(4, 1, false, ' password: Hunter2!!x '), '22023: proposal.note: looks like a password, key, login or account number; leave it out (G-06, G-07)', 'no password in the reason');
select is(pg_temp.decide(4, 1, false, 'Add the hosting cost'), 'done 1', 'returned with what to change');
select is((select concat_ws(' ', status, waiting_since is null, approval_asker_ids is null) from public.projects where id = pg_temp.i(1)), 'proposal_drafting t t', '... back to drafting, not waiting');
select is((select string_agg(t.type || ' ' || right(t.assignee_id::text, 2) || ' ' || right(m.author_id::text, 2) || ' ' || m.body, ', ') from public.threads t join public.thread_messages m on m.thread_id = t.id where t.record_type = 'project' and t.record_id = pg_temp.i(1) and m.kind = 'message'),
  'feedback 92 04 Add the hosting cost', '... and the reason is a remark to its owner');
select matches(pg_temp.decide(4, 1, true), '^22023: proposal: it is not waiting', 'nothing to decide while it is drafted');
select is(pg_temp.upd(91, 'projects', 1, $$status = 'awaiting_approval'$$), 'done 1', 'sent again');
select is(pg_temp.decide(4, 1, true), 'done 1', 'approved');
select is((select concat_ws(' ', status, right(approved_by::text, 2), approved_at = now(), waiting_since is null) from public.projects where id = pg_temp.i(1)), 'awaiting_approval 04 t t', '... by whom and when is kept; it no longer waits');
select is(pg_temp.upd(91, 'projects', 1, $$status = 'proposal_sent', description = 'More'$$), '22023: projects.status: the proposal needs its internal approval before it is sent', 'not sent with a change nobody approved');
select is(pg_temp.upd(91, 'projects', 1, $$description = 'More'$$), 'done 1', 'a change after the approval');
select is((select concat_ws(' ', approved_at is null, waiting_since = now()) from public.projects where id = pg_temp.i(1)), 't t', '... asks for it again');
select is(pg_temp.decide(2, 1, true), 'done 1', 'the Business Head may approve too');
select is(pg_temp.upd(91, 'projects', 1, $$status = 'proposal_sent'$$), 'done 1', 'approved, so it is sent');
select is(pg_temp.upd(91, 'projects', 1, $$status = 'planning'$$), 'done 1', 'planning');
select is((select right(approved_by::text, 2) from public.projects where id = pg_temp.i(1)), '02', 'who approved stays on record');
select matches(pg_temp.upd(91, 'projects', 1, $$status = 'live'$$), '^22023: projects.status: this is not a next step', 'planning does not jump to live');
select is(array[pg_temp.upd(91, 'projects', 1, $$status = 'build'$$), pg_temp.upd(91, 'projects', 1, $$status = 'uat'$$), pg_temp.upd(91, 'projects', 1, $$status = 'live'$$)], '{done 1,done 1,done 1}'::text[], 'build, UAT, live');
select matches(pg_temp.upd(9, 'projects', 3, $$status = 'proposal_drafting'$$), '^22023: projects: only AI and Tech projects', 'other projects have no proposal steps');
select is(pg_temp.upd(9, 'projects', 3, $$status = 'active'$$), 'done 1', '... and their other steps are not bound here');
select matches(pg_temp.upd(91, 'projects', 1, $$code = 'NEW'$$), '^42501: projects: the id and the code', 'the code never changes');
select is(pg_temp.upd(91, 'projects', 1, $$health = 'red'$$), '22023: projects.health_reason: write something here', 'red needs a reason');
select is(pg_temp.upd(91, 'projects', 1, $$health = 'red', health_reason = 'Late API'$$), 'done 1', '... and takes one');

-- ---------------------------------------------------------------- docs_complete
select matches(pg_temp.upd(8, 'projects', 1, 'docs_complete = true'), '^42501: projects.docs_complete', 'the Account Manager does not confirm the documentation');
select is(pg_temp.upd(91, 'projects', 1, 'docs_complete = true'), 'done 1', 'the Team Lead does');
select is(pg_temp.val(8, format('select docs_complete from public.projects where id = %L', pg_temp.i(1))), 'true', '... and everyone who opens the project reads it');

-- ---------------------------------------------------------------- milestones
select is(pg_temp.act(91, format($q$ insert into public.milestones (project_id, name, due_on, accepted_by, accepted_at) values (%L, 'Beta', '2027-01-15', %L, now()) $q$, pg_temp.i(1), pg_temp.p(91))), 'done 1', 'the Team Lead plans a milestone');
update public.milestones set id = pg_temp.i(11) where project_id = pg_temp.i(1);
select is((select concat_ws(' ', status, accepted_by is null, accepted_at is null) from public.milestones where id = pg_temp.i(11)), 'planned t t', '... planned, accepted by nobody');
select matches(pg_temp.upd(92, 'milestones', 11, $$due_on = '2027-02-15'$$), '^42501: milestones: the Team Lead sets', 'the developer does not move its due day');
select is(pg_temp.upd(92, 'milestones', 11, $$status = 'submitted'$$), 'done 1', 'the developer submits it');
select matches(pg_temp.upd(92, 'milestones', 11, $$status = 'accepted'$$), '^42501: milestones.status', 'the project''s owner does not accept it');
select is(pg_temp.upd(8, 'milestones', 11, $$status = 'changes_requested'$$), 'done 1', 'the Account Manager asks for changes');
select matches(pg_temp.upd(92, 'milestones', 11, $$status = 'cancelled'$$), '^42501: milestones.status: only the Team Lead cancels', 'only the Team Lead cancels');
select is(array[pg_temp.upd(92, 'milestones', 11, $$status = 'submitted'$$), pg_temp.upd(91, 'milestones', 11, $$status = 'accepted'$$)], '{done 1,done 1}'::text[], 'submitted again and accepted');
select is((select right(accepted_by::text, 2) || ' ' || (accepted_at = now()) from public.milestones where id = pg_temp.i(11)), '91 true', '... by whom and when');
select matches(pg_temp.upd(91, 'milestones', 11, $$status = 'planned'$$), '^22023: milestones.status', 'an accepted one is not planned again');
update public.projects set owner_id = pg_temp.p(91) where id = pg_temp.i(1);
select is(pg_temp.rights(91, 1), '11100', 'a Team Lead who owns the project does not accept its milestones');
update public.projects set owner_id = pg_temp.p(92) where id = pg_temp.i(1);

-- ---------------------------------------------------------------- defects: the due day (G-09)
select is(array[private.defect_due_on('2027-03-01', '2027-03-05 12:00+05:30', 'critical'), private.defect_due_on('2027-03-01', '2027-03-05 12:00+05:30', 'high'),
                private.defect_due_on('2027-03-01', '2027-03-05 12:00+05:30', 'medium'), private.defect_due_on('2027-03-01', '2027-03-05 12:00+05:30', 'low')],
  '{2027-03-01,2027-03-02,2027-03-05,2027-03-11}'::date[], 'from the opening of Monday 1 March: 9, 18, 45 and 90 working hours, Sunday skipped');
select is(private.defect_due_on('2027-03-01', '2027-03-01 10:00+05:30', 'critical'), '2027-03-02'::date, 'written down at 10:00 that day: 9 hours end the next morning');
select is(private.defect_due_on('2027-03-06', '2027-03-06 18:00+05:30', 'critical'), '2027-03-08'::date, 'Saturday evening: Monday');
insert into public.holidays (day, name) values ('2027-03-02', 'Fictional holiday');
select is(private.defect_due_on('2027-03-01', '2027-03-05 12:00+05:30', 'high'), '2027-03-03'::date, 'a holiday is skipped');
update public.settings set value = '{"critical": 18, "high": "soon", "medium": -1}' where key = 'defect_sla_hours';
select is(array[private.defect_sla_hours('critical'), private.defect_sla_hours('high'), private.defect_sla_hours('medium'), private.defect_sla_hours('low')], '{18,18,45,90}'::numeric[], 'the setting counts; a malformed or missing one falls back');
update public.settings set value = '{"critical": 9, "high": 18, "medium": 45, "low": 90}' where key = 'defect_sla_hours';

-- ---------------------------------------------------------------- defects: the flow
create function pg_temp.file(p int, n int, cols text default '', vals text default '') returns text language plpgsql as $$
declare
  res text;
begin
  res := pg_temp.act(p, format('insert into public.defects (id, project_id, title, severity, reported_on%s) values (%L, %L, ''Fixture defect'', ''high'', ''2026-12-01''%s)',
                               cols, pg_temp.i(n), pg_temp.i(1), vals));
  if exists (select 1 from public.defects where id = pg_temp.i(n)) then
    return res || ' with the id it was sent';
  end if;
  update public.defects set id = pg_temp.i(n) where title = 'Fixture defect' and id::text !~ '^30000000';
  return res;
end $$;
create function pg_temp.d(n int) returns text language sql stable as $$
  select concat_ws(' ', status, severity, due_on, coalesce(resolved_on::text, '-'), coalesce(right(owner_id::text, 2), '-')) from public.defects where id = pg_temp.i(n);
$$;
select is(pg_temp.file(92, 21, ', due_on', ', ''2030-01-01'''), 'done 1', 'a developer files a defect; the id is the database''s');
select is(pg_temp.d(21), 'open high ' || private.defect_due_on('2026-12-01', now(), 'high') || ' - -', '... open, due by its severity, not by what was typed');
select is(array[pg_temp.upd(92, 'defects', 21, $$due_on = '2030-01-01'$$), pg_temp.upd(91, 'defects', 21, $$due_on = '2030-01-01'$$)], '{done 1,done 1}'::text[], 'a due day typed later, by a developer or the Team Lead');
select is(pg_temp.d(21), 'open high ' || private.defect_due_on('2026-12-01', now(), 'high') || ' - -', '... moves nothing');
select matches(pg_temp.file(92, 22, ', owner_id', format(', %L', pg_temp.p(91))), '^42501: defects.owner_id', 'a developer gives it to nobody else');
select is(pg_temp.file(92, 22, ', owner_id', format(', %L', pg_temp.p(92))), 'done 1', '... but takes it');
select matches(pg_temp.file(92, 23, ', status', ', ''fixed'''), '^22023: defects.status: a new defect starts open', 'a new one is not fixed');
select matches(pg_temp.act(92, format($q$ insert into public.defects (project_id, title, severity, reported_on) values (%L, 'X', 'low', %L) $q$, pg_temp.i(1), pg_temp.today() + 1)), '^22023: defects.reported_on', 'not reported tomorrow');
select matches(pg_temp.upd(92, 'defects', 21, $$severity = 'low'$$), '^42501: defects: the Team Lead changes', 'a developer does not lower the severity');
select matches(pg_temp.upd(8, 'defects', 21, $$reported_on = '2026-12-20'$$), '^42501: defects: the Team Lead changes', 'nor the Account Manager the day');
select is(pg_temp.upd(91, 'defects', 21, format('severity = ''critical'', owner_id = %L', pg_temp.p(92))), 'done 1', 'the Team Lead does both');
select is(pg_temp.d(21), 'open critical ' || private.defect_due_on('2026-12-01', now(), 'critical') || ' - 92', '... and the due day follows');
select matches(pg_temp.upd(91, 'defects', 21, format('owner_id = %L', pg_temp.p(93))), '^22023: defects.owner_id: choose someone who can open', 'someone who cannot open the project fixes nothing');
insert into public.project_members (project_id, person_id) values (pg_temp.i(1), pg_temp.p(93));
select is(pg_temp.upd(91, 'defects', 21, format('owner_id = %L', pg_temp.p(93))), 'done 1', '... until added to it');
select is(pg_temp.upd(92, 'defects', 21, $$status = 'fixed', resolved_on = '2026-12-01'$$), 'done 1', 'a developer fixes it');
select is((select resolved_on from public.defects where id = pg_temp.i(21)), pg_temp.today(), '... dated today, whatever they typed');
select matches(pg_temp.upd(92, 'defects', 21, $$resolved_on = '2026-12-01'$$), '^42501: defects.resolved_on', '... and later neither');
select is(pg_temp.upd(91, 'defects', 21, $$resolved_on = '2026-12-02'$$), 'done 1', 'the Team Lead corrects the day');
select matches(pg_temp.upd(91, 'defects', 21, $$resolved_on = '2026-11-02'$$), '^22023: defects.resolved_on', '... not to before it was reported');
select matches(pg_temp.upd(91, 'defects', 21, $$severity = 'low'$$), '^22023: defects: the severity', 'the severity is settled once it is fixed');
select matches(pg_temp.upd(92, 'defects', 21, $$status = 'closed'$$), '^42501: defects.status', 'a developer does not close it');
select is(pg_temp.upd(91, 'defects', 21, $$status = 'closed'$$), 'done 1', 'the Team Lead closes it');
select matches(pg_temp.upd(92, 'defects', 21, $$status = 'open'$$), '^42501: defects.status', '... and alone opens it again');
select is(pg_temp.upd(91, 'defects', 22, $$status = 'closed', resolved_on = '2026-12-02'$$), 'done 1', 'closed without a fix');
select is((select resolved_on from public.defects where id = pg_temp.i(22)), null, '... has no day it was fixed');
select matches(pg_temp.upd(91, 'defects', 21, format('project_id = %L', pg_temp.i(2))), '^42501: defects: a defect stays', 'a defect stays on its project');
select throws_ok(format('update public.defects set status = ''fixing'' where id = %L', pg_temp.i(21)), '23514', null, 'open, fixed, closed and nothing else, for every writer');

-- ---------------------------------------------------------------- releases and incidents
select is(pg_temp.act(92, format($q$ insert into public.releases (project_id, version, released_at, caused_incident) values (%L, '1.0.0', now() - interval '2 days', true) $q$, pg_temp.i(1))), 'done 1', 'a developer files a release');
update public.releases set id = pg_temp.i(31) where project_id = pg_temp.i(1);
select is((select caused_incident from public.releases where id = pg_temp.i(31)), false, '... which caused no incident until one names it');
select matches(pg_temp.upd(92, 'releases', 31, 'rolled_back = true'), '^42501: releases.rolled_back', 'the Team Lead marks it rolled back');
select matches(pg_temp.act(92, format($q$ insert into public.releases (project_id, version, released_at) values (%L, '1.1.0', now() + interval '1 hour') $q$, pg_temp.i(1))), '^22023: releases.released_at', 'not before it is out');
select matches(pg_temp.act(92, format($q$ insert into public.incidents (project_id, severity, started_at, cause) values (%L, 'high', now(), 'Me') $q$, pg_temp.i(1))), '^42501: incidents: the Team Lead writes the cause', 'a developer does not name the cause');
select is(pg_temp.act(92, format($q$ insert into public.incidents (project_id, severity, started_at) values (%L, 'high', now() - interval '3 hours') $q$, pg_temp.i(1))), 'done 1', 'a developer files an incident');
update public.incidents set id = pg_temp.i(41) where project_id = pg_temp.i(1);
select is(pg_temp.upd(92, 'incidents', 41, $$restored_at = now() - interval '1 hour'$$), 'done 1', '... and when it was restored');
select matches(pg_temp.upd(92, 'incidents', 41, $$restored_at = now() - interval '2 hours'$$), '^42501: incidents: once restored', '... once');
select throws_ok(format('update public.incidents set restored_at = started_at - interval ''1 minute'' where id = %L', pg_temp.i(41)), '23514', null, 'never restored before it started');
select is(pg_temp.upd(91, 'incidents', 41, format('release_id = %L, cause = ''Bad config''', pg_temp.i(31))), 'done 1', 'the Team Lead names the release');
select is((select caused_incident from public.releases where id = pg_temp.i(31)), true, '... which then caused an incident');
select is(pg_temp.upd(91, 'incidents', 41, 'release_id = null'), 'done 1', 'unlinked');
select is((select caused_incident from public.releases where id = pg_temp.i(31)), false, '... and no longer did');

-- ---------------------------------------------------------------- evaluations
select matches(pg_temp.act(92, format($q$ insert into public.evaluations (project_id, metric, value, target) values (%L, 'accuracy', 0.8, 0.5) $q$, pg_temp.i(1))), '^42501: evaluations.target', 'a developer sets no target');
select is(pg_temp.act(91, format($q$ insert into public.evaluations (project_id, metric, value, target, run_at) values (%L, 'Accuracy', 0.8, 0.9, now() - interval '1 day') $q$, pg_temp.i(1))), 'done 1', 'the Team Lead does');
select is(pg_temp.act(92, format($q$ insert into public.evaluations (project_id, metric, value) values (%L, 'accuracy', 0.85) $q$, pg_temp.i(1))), 'done 1', 'a developer files a run');
select is((select target from public.evaluations where value = 0.85), 0.9, '... against the metric''s target');
select matches(pg_temp.act(92, 'update public.evaluations set value = 0.99 where value = 0.85'), '^42501: evaluations: the Team Lead corrects', 'a recorded run is not rewritten');

-- ---------------------------------------------------------------- no secrets in the text (G-06, G-07)
select is(array(select private.looks_like_secret(x) from unnest(array[
    'Password: ' || 'Abc12345', 'api key = ' || 'q1w2e3r4t5', 'OTP is 482913', 'https://bob:' || 'pw1@example.com', '-----BEGIN ' || 'PRIVATE KEY-----',
    'sk_' || 'live_0000000000000000', 'eyJhbGciOiJIUzI1' || '.eyJzdWIiOiIxMjM0'
  ]) with ordinality t(x, n) order by n), '{t,t,t,t,t,t,t}'::boolean[], 'a password with its value, a key, a code, a login in an address, a private key, a token');
select is(array(select private.looks_like_secret(x) from unnest(array[
    'Password field is not masked', 'API key is expired', 'Token refresh fails after 30 minutes', 'Login page: 404 on Safari', 'https://example.com/a:b@c'
  ]) with ordinality t(x, n) order by n), '{f,f,f,f,f}'::boolean[], 'ordinary words about them are fine');

select * from finish();
rollback;
