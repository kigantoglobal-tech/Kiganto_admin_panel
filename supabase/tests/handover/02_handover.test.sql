-- P4-T09: Handover (docs/02 F24; 20261226090500_32_handover). Fictional rows in a rolled-back transaction: one
-- person who holds one open record of every kind. The list and who sees it, the same rights as a single change
-- (tried for every kind and role), who may receive, the check, all or nothing per kind, one message per receiver.
-- Two people at the same moment need two connections: checked by hand, orchestration/reports/P4-T09-build.md.
begin;
select plan(81);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (social media, reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- T409 people: 1 leaves (Team Lead of Tech, reports to the DMH), 2 and 7 Team Leads in Tech, 3 reports to 1,
-- 4 and 5 Account Managers, 6 has left.
create function pg_temp.h(n int) returns uuid language sql immutable as $$
  select ('40900000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.d(c text) returns uuid language sql stable as $$ select id from public.departments where code = c; $$;
create function pg_temp.un(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c; $$;
-- One statement as that person, kept: the first column, 'ok', or the SQLSTATE and message.
create function pg_temp.act(who uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then
      execute q into res;
    else
      execute q;
    end if;
    res := coalesce(res, 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id, exit_on)
select pg_temp.h(n), 't409-' || n || '@kigantoglobal.test', name, role::public.app_role, pg_temp.un(unit), pg_temp.d(dept), manager, status::public.employment_status, pg_temp.h(n), null
from (values
  (1, 'T409 Leaver', 'team_lead', 'tech', 'tech', pg_temp.p(3), 'active'),
  (2, 'T409 Taker', 'team_lead', 'tech', 'tech', pg_temp.p(2), 'active'),
  (3, 'T409 Report', 'employee', 'tech', 'tech', pg_temp.h(1), 'active'),
  (4, 'T409 Old manager', 'account_manager', 'shared', 'account_management', pg_temp.p(5), 'active'),
  (5, 'T409 New manager', 'account_manager', 'shared', 'account_management', pg_temp.p(5), 'active'),
  (6, 'T409 Gone', 'team_lead', 'tech', 'tech', pg_temp.p(2), 'exited'),
  (7, 'T409 Second', 'team_lead', 'tech', 'tech', pg_temp.p(2), 'active'),
  (8, 'T409 Second report', 'employee', 'tech', 'tech', pg_temp.p(3), 'active')) v(n, name, role, unit, dept, manager, status);
insert into public.brands (id, slug, name, account_manager_id) values (pg_temp.h(100), 't409-brand', 'T409 Brand', pg_temp.h(4));
-- One open record of every kind, and closed ones that must not show.
update public.departments set lead_person_id = pg_temp.h(1) where code = 'tech';
update public.business_units set head_person_id = pg_temp.h(1) where code = 'tech';
insert into public.leave_requests (id, person_id, from_date, to_date, kind) values (pg_temp.h(131), pg_temp.h(3), '2055-01-04', '2055-01-05', 'casual');
insert into public.task_templates (id, name, department_id, items, recurrence, active) values
  (pg_temp.h(132), 'T409 monthly check', pg_temp.d('tech'), '[{"title":"T409","effort":"s","offset_days":1}]', 'FREQ=MONTHLY;BYMONTHDAY=25', true);
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date, to_date) values
  (pg_temp.h(150), pg_temp.h(100), pg_temp.h(1), 'team_lead', pg_temp.d('tech'), current_date - 30, null),
  (pg_temp.h(151), pg_temp.h(100), pg_temp.h(1), 'observer', pg_temp.d('ai'), current_date - 60, current_date - 31);
insert into public.projects (id, code, unit_id, department_id, brand_id, name, kind, owner_id, status, approver_id) values
  (pg_temp.h(160), 'T409-1', pg_temp.un('tech'), pg_temp.d('tech'), pg_temp.h(100), 'T409 Website', 'website', pg_temp.h(1), 'build', null),
  (pg_temp.h(161), 'T409-2', pg_temp.un('tech'), pg_temp.d('tech'), pg_temp.h(100), 'T409 Finished', 'website', pg_temp.h(1), 'done', null),
  (pg_temp.h(170), 'T409-3', pg_temp.un('tech'), pg_temp.d('tech'), pg_temp.h(100), 'T409 Proposal', 'app', pg_temp.h(3), 'awaiting_approval', pg_temp.h(1));
insert into public.project_members (id, project_id, person_id, role) values (pg_temp.h(180), pg_temp.h(170), pg_temp.h(1), 'helper');
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage) values
  (pg_temp.h(190), 'T409-D1', 'T409 Company', 'website', pg_temp.h(1), null, 'lead'),
  (pg_temp.h(191), 'T409-D2', 'T409 Lost company', 'website', pg_temp.h(1), pg_temp.h(4), 'lost'),
  (pg_temp.h(200), 'T409-D3', 'T409 Second company', 'website', pg_temp.p(6), pg_temp.h(4), 'c1');
insert into public.calls (id, opportunity_id, kind, scheduled_at, owner_id, status) values
  (pg_temp.h(210), pg_temp.h(190), 'sales_call', now() + interval '3 days', pg_temp.h(1), 'scheduled');
insert into public.client_issues (id, brand_id, raised_on, summary, owner_id, status) values
  (pg_temp.h(220), pg_temp.h(100), now() - interval '1 hour', 'T409 client asks', pg_temp.h(1), 'open');
insert into public.onboarding_items (id, brand_id, item_code, label, owner_id) values (pg_temp.h(230), pg_temp.h(100), 't409', 'T409 collect logins', pg_temp.h(1));
insert into public.sows (id, brand_id, version, status) values (pg_temp.h(240), pg_temp.h(100), 1, 'draft');
insert into public.sow_items (id, sow_id, service_id, deliverable, owner_person_id, owner_department_id)
select pg_temp.h(241), pg_temp.h(240), s.id, 'T409 deliverable', pg_temp.h(1), pg_temp.d('tech') from public.services s order by s.code limit 1;
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) values (pg_temp.h(250), pg_temp.h(100), 'video', 'T409 film', pg_temp.h(1), current_date + 9);
insert into public.influencer_campaigns (id, brand_id, name, owner_id, status) values (pg_temp.h(260), pg_temp.h(100), 'T409 campaign', pg_temp.h(1), 'live');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, designer_id) values
  (pg_temp.h(270), pg_temp.h(100), 'post', 'T409 post', now() + interval '5 days', pg_temp.h(1), null),
  (pg_temp.h(280), pg_temp.h(100), 'reel', 'T409 reel', now() + interval '5 days', pg_temp.h(3), pg_temp.h(1));
insert into public.ad_accounts (id, brand_id, platform, external_id, name, owner_id) values (pg_temp.h(290), pg_temp.h(100), 'meta', '409409', 'T409 ads', pg_temp.h(1));
insert into public.social_accounts (id, brand_id, platform, handle, owner_id) values (pg_temp.h(300), pg_temp.h(100), 'instagram', 't409.brand', pg_temp.h(1));
insert into public.seo_sites (id, brand_id, domain, owner_id) values (pg_temp.h(310), pg_temp.h(100), 't409.example', pg_temp.h(1));
insert into public.seo_issues (id, site_id, title, owner_id) values (pg_temp.h(320), pg_temp.h(310), 'T409 broken links', pg_temp.h(1));
insert into public.defects (id, project_id, title, severity, reported_on, owner_id) values (pg_temp.h(330), pg_temp.h(160), 'T409 defect', 'low', current_date, pg_temp.h(1));
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, due_at, status) values
  (pg_temp.h(340), 'T409-T1', 'T409 task', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), null, now() + interval '2 days', 'in_progress'),
  (pg_temp.h(341), 'T409-T2', 'T409 done task', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), null, now(), 'approved'),
  (pg_temp.h(350), 'T409-T3', 'T409 to review', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(3), pg_temp.h(1), now() + interval '2 days', 'submitted');
insert into public.task_templates (id, name, department_id, items, gives_to, person_id) values (pg_temp.h(356), 'T409 weekly check', null, '[]', 'person', pg_temp.h(1));
insert into public.blockers (id, task_id, raised_by, owner_id, impact) values (pg_temp.h(360), pg_temp.h(340), pg_temp.h(3), pg_temp.h(1), 'T409 no access to the server');
insert into public.blockers (id, task_id, raised_by, owner_id, needed_from_id, impact) values (pg_temp.h(361), pg_temp.h(340), pg_temp.h(3), pg_temp.h(3), pg_temp.h(1), 'T409 waits for the leaver');
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at, status, blocked_reason, blocked_needed_from) values
  (pg_temp.h(355), 'T409-T6', 'T409 blocked', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(3), now() + interval '2 days', 'blocked', 'T409 waits for a login', pg_temp.h(1));
insert into public.decisions (id, title, owner_id, decider_id, required_by) values (pg_temp.h(370), 'T409 decision', pg_temp.p(5), pg_temp.h(1), current_date + 5),
  (pg_temp.h(371), 'T409 raised', pg_temp.h(1), pg_temp.p(2), current_date + 5);
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on) values (pg_temp.h(380), pg_temp.h(3), 'T409 H1', pg_temp.h(1), current_date + 20);
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id) values (pg_temp.h(390), pg_temp.h(3), 'T409 show the office', 'manager', pg_temp.h(1));
insert into public.requisitions (id, department_id, role_title, requested_by) values (pg_temp.h(400), pg_temp.d('tech'), 'T409 developer', pg_temp.h(1));
insert into public.candidates (id, requisition_id, name, owner_id) values (pg_temp.h(401), pg_temp.h(400), 'T409 candidate', pg_temp.h(1));
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id) values (pg_temp.h(405), pg_temp.h(3), 'project_member', pg_temp.h(160), pg_temp.h(1));
insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, status) values
  (pg_temp.h(410), 'task', pg_temp.h(350), 'tasks', 'T409-T3', 'question', pg_temp.h(1), 'open');
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, severity, title, detail, link_path) values
  (pg_temp.h(420), 'task_overdue', 't409:1', 'task', pg_temp.h(340), pg_temp.h(1), pg_temp.h(1), 'medium', 'T409 alert', 'T409', '/tasks/T409-T1');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  (pg_temp.h(430), pg_temp.h(1), pg_temp.h(2), current_date, current_date + 5, '{remarks}'),
  (pg_temp.h(440), pg_temp.h(7), pg_temp.h(1), current_date, current_date + 5, '{remarks}');
create function pg_temp.mv(k text, id uuid, taker uuid) returns jsonb language sql immutable as $$
  select jsonb_build_object('kind', k, 'id', id, 'to', taker);
$$;
-- hand_over as that person, in short: "task 1; brand 0 (<why> / <why>)".
create function pg_temp.go(who uuid, from_p uuid, moves jsonb, only_check boolean) returns text language sql volatile as $$
  select pg_temp.act(who, format($q$ select string_agg((x.v ->> 'kind') || ' ' || (x.v ->> 'moved')
      || coalesce(' (' || (select string_agg(p ->> 'why', ' / ') from jsonb_array_elements(x.v -> 'problems') p) || ')', ''), '; ' order by x.o)
    from jsonb_array_elements(public.hand_over(%L, %L, %L) -> 'kinds') with ordinality x(v, o) $q$, from_p, moves, only_check));
$$;
-- Rows a statement touches as that person, or the SQLSTATE; always undone.
create function pg_temp.touch(who uuid, q text) returns text language plpgsql as $$
declare
  n int;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT001', message = n::text;
  exception when sqlstate 'XT001' then res := sqlerrm; when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- ================================================================ the list
select is((select string_agg(k.kind, ',' order by k.pos) from private.handover_kinds() k
           left join private.handover_counts_of(pg_temp.h(1)) c on c.kind = k.kind where c.total is distinct from 1 and k.kind not in ('interview', 'interviewer')),
  'brand,deal_am', 'list: one open record of every kind is counted once; the two kinds of an Account Manager are with someone else, and closed records do not count');
select is((select string_agg(c.kind || ' ' || c.total, ', ' order by c.kind) from private.handover_counts_of(pg_temp.h(4)) c),
  'brand 1, deal_am 1', 'list: the Account Manager''s brand and deal, not the lost one');
select is(private.handover_text(pg_temp.h(1)),
  '1 department to lead, 1 unit to head, 1 person reporting to them, 1 recurring work that names them, 1 brand team membership and more', 'list: in words, five kinds at most');
select is(private.handover_text(pg_temp.h(6)), '', 'list: nothing with someone who holds nothing');
select is(pg_temp.act(pg_temp.p(2), format('select count(*) || '' '' || count(label) || '' '' || count(distinct kind) from public.handover_records(%L)', pg_temp.h(1))),
  '40 40 40', 'records: the Business Head reads all 40, each with a name');
select is((select string_agg(u.n || ':' || pg_temp.act(pg_temp.p(u.n), format('select count(*) filter (where kind not like ''interview%%'') || ''/'' || coalesce(sum(total)::text, ''none'') from public.handover_sections(%L)', pg_temp.h(1))), ' ' order by u.n) from generate_series(1, 14) u(n)),
  '1:42/40 2:42/40 3:42/40 4:42/none 5:0/none 6:0/none 7:0/none 8:0/none 9:0/none 10:0/none 11:42/40 12:0/none 13:0/none 14:0/none',
  'who: the line above, HR and the top with counts; the head of the unit he works in without; nobody else, the Portal Admin included');
select is(pg_temp.act(pg_temp.h(1), format('select count(*) from public.handover_sections(%L)', pg_temp.h(1))) || pg_temp.act(pg_temp.h(1), format('select count(*) from public.handover_records(%L)', pg_temp.h(1))),
  '00', 'who: nobody hands over their own work');
select is(pg_temp.act(pg_temp.p(11), format('select string_agg(kind, '','' order by kind) from public.handover_records(%L)', pg_temp.h(1))),
  'candidate,cover_given,cover_taken,department,joiner_item,leave,performance_review,report,requisition,setup_request,unit',
  'records: HR is not shown the tasks, brands, projects and deals it cannot open (their number is in the sections)');
select is(pg_temp.act(pg_temp.p(9), format('select count(*) from public.handover_records(%L)', pg_temp.h(1))), '0', 'records: someone else''s Team Lead reads nothing');
-- The people the page lists.
update public.people set exit_on = work.local_date(now()) + 9 where id = pg_temp.h(1);
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at, status) values
  (pg_temp.h(345), 'T409-T9', 'T409 left behind', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(6), now(), 'assigned');
select is((select string_agg(u.n || ':' || pg_temp.act(pg_temp.p(u.n), $q$ select coalesce(string_agg(right(person_id::text, 1) || case when cannot_sign_in then ' gone ' else ' ' end || open_items || coalesce(' until ' || (last_day - work.local_date(now())), ''), ', ' order by person_id), '-') from public.handover_people() where person_id::text ~ '^409' and open_items > 0 $q$), '; ' order by u.n) from generate_series(1, 14) u(n)),
  '1:1 33 until 9, 3 5, 4 2, 6 gone 1; 2:1 33 until 9, 3 5, 4 2, 6 gone 1; 3:1 33, 3 5; 4:-; 5:4 2; 6:-; 7:-; 8:-; 9:-; 10:-; 11:1 33 until 9, 3 5, 4 2, 6 gone 1; 12:-; 13:-; 14:-',
  'people: the line above, HR and the top; who has left comes too while something is open; the last day is for HR and the top');
update public.people set exit_on = null where id = pg_temp.h(1);

-- ================================================================ the same rules as a single change
create temp table sample (kind text primary key, id uuid, taker uuid) on commit drop;
insert into sample values
  ('department', pg_temp.d('tech'), pg_temp.h(2)), ('unit', pg_temp.un('tech'), pg_temp.p(4)), ('brand_member', pg_temp.h(150), pg_temp.h(2)),
  ('project', pg_temp.h(160), pg_temp.h(2)), ('project_approval', pg_temp.h(170), pg_temp.h(2)), ('project_member', pg_temp.h(180), pg_temp.h(2)),
  ('deal', pg_temp.h(190), pg_temp.p(6)), ('call', pg_temp.h(210), pg_temp.p(6)), ('issue', pg_temp.h(220), pg_temp.p(5)), ('onboarding', pg_temp.h(230), pg_temp.h(2)),
  ('sow_item', pg_temp.h(241), pg_temp.h(2)), ('studio', pg_temp.h(250), pg_temp.h(2)), ('campaign', pg_temp.h(260), pg_temp.h(2)), ('content', pg_temp.h(270), pg_temp.h(2)),
  ('content_design', pg_temp.h(280), pg_temp.h(2)), ('ad_account', pg_temp.h(290), pg_temp.h(2)), ('social_account', pg_temp.h(300), pg_temp.h(2)),
  ('seo_site', pg_temp.h(310), pg_temp.h(2)), ('seo_issue', pg_temp.h(320), pg_temp.h(2)), ('defect', pg_temp.h(330), pg_temp.h(2)), ('task', pg_temp.h(340), pg_temp.h(2)),
  ('task_review', pg_temp.h(350), pg_temp.p(2)), ('blocker', pg_temp.h(360), pg_temp.h(2)), ('unblock_task', pg_temp.h(355), pg_temp.h(2)), ('unblock_blocker', pg_temp.h(361), pg_temp.h(2)), ('decision', pg_temp.h(370), pg_temp.p(1)),
  ('performance_review', pg_temp.h(380), pg_temp.p(3)), ('joiner_item', pg_temp.h(390), pg_temp.h(2)), ('candidate', pg_temp.h(401), pg_temp.p(12)),
  ('remark', pg_temp.h(410), pg_temp.h(2)), ('alert', pg_temp.h(420), pg_temp.h(2));
create temp table tried on commit drop as
select u.n, s.kind, k.pos,
       pg_temp.touch(pg_temp.p(u.n), format('update public.%I set %I = %L where id = %L', k.tbl, k.col, s.taker, s.id)) as single,
       pg_temp.go(pg_temp.p(u.n), pg_temp.h(1), jsonb_build_array(pg_temp.mv(s.kind, s.id, s.taker)), true) as bulk
from sample s join private.handover_kinds() k on k.kind = s.kind cross join generate_series(1, 14) u(n);
select is((select string_agg(t.n || ' ' || t.kind || ': ' || t.single || ' but ' || t.bulk, '; ') from tried t
           where t.n in (1, 2, 3, 4, 11) and (t.single = '1') <> (t.bulk = t.kind || ' 1')),
  null, 'rights: for every kind, whoever has the page moves in bulk exactly what they may change one by one');
select is((select string_agg(distinct t.bulk, '; ') from tried t where t.n not in (1, 2, 3, 4, 11)),
  '42501: You cannot hand over this person''s work', 'rights: the other nine roles move nothing here, whatever they may do elsewhere');
select is((select string_agg(t.n || ':' || t.kinds, ' ' order by t.n) from (select n, string_agg(kind, ',' order by pos) as kinds from tried where bulk = kind || ' 1' group by n) t),
  '1:department,unit,brand_member,project,project_approval,project_member,deal,call,issue,onboarding,sow_item,studio,campaign,content,content_design,ad_account,social_account,seo_site,seo_issue,defect,task,task_review,blocker,unblock_task,unblock_blocker,decision,performance_review,joiner_item,candidate,remark,alert '
  '2:department,unit,brand_member,project,project_approval,project_member,deal,call,issue,onboarding,sow_item,studio,campaign,content,content_design,ad_account,social_account,seo_site,seo_issue,defect,task,task_review,blocker,unblock_task,unblock_blocker,decision,performance_review,joiner_item,candidate,remark,alert '
  '3:campaign,ad_account,social_account,seo_site,seo_issue,remark '
  '4:project,project_approval,project_member,defect,task,task_review,blocker,unblock_task,unblock_blocker '
  '11:performance_review,joiner_item'
  || case when to_regclass('public.interviews') is null then ',candidate' else '' end,   -- Talent's and the Business Head's since P4-T07
  'rights: who moves what, so that a change of a policy shows here (docs/04 §3: the Founder and the Business Head move every kind (note 15); HR does not run delivery pages)');
select is((select count(*)::int from tried t where t.bulk ~* 'row-level|policy|docs/|violates|public\.'), 0, 'rights: no answer names a table, a policy or a document');
select is((select string_agg(distinct regexp_replace(t.bulk, '^\w+ ', ''), '; ') from tried t where t.n = 11 and t.kind in ('task', 'brand_member', 'deal', 'project')),
  '0 (You cannot open this record)', 'rights: HR is told no more about a record it cannot open');

-- ================================================================ who may receive
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(6))), true), 'task 0 (T409 Gone no longer works here)', 'receive: not someone who has left');
update public.people set exit_on = work.local_date(now()) - 1 where id = pg_temp.h(7);
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(7))), true), 'task 0 (T409 Second no longer works here)', 'receive: nor someone whose last day has passed');
update public.people set exit_on = null where id = pg_temp.h(7);
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(1))), true), 'task 0 (It is already with T409 Leaver)', 'receive: not the person themself');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), null)), true), 'task 0 (Choose who takes it)', 'receive: somebody');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.p(1))), true), 'task 1', 'receive: a task may go to the Founder too (note 15)');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(3), jsonb_build_array(pg_temp.mv('task', pg_temp.h(350), pg_temp.h(1))), true) ~ 'reviews this task. Nobody reviews their own work', true, 'receive: the reviewer of a task does not take it over');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task_review', pg_temp.h(350), pg_temp.h(3))), true) ~ 'This goes to: Founder, Business Head', true, 'receive: nor does an employee review');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task_review', pg_temp.h(350), pg_temp.p(9))), true) ~ 'Isha T. cannot review it', true, 'receive: nor a Team Lead who is not above the person who does the task');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('project_approval', pg_temp.h(170), pg_temp.p(3))), true) ~ '^project_approval 0 \(Choose the Business Head, the Founder, a head or a Team Lead who can open the project', true, 'receive: a proposal''s approver is someone the project itself would accept');
update public.projects set owner_id = pg_temp.h(2) where id = pg_temp.h(170);
update public.projects set owner_id = pg_temp.h(3) where id = pg_temp.h(170);
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('project_approval', pg_temp.h(170), pg_temp.h(2))), true) ~ '^project_approval 0', true, 'receive: whoever owned the project does not become its approver');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('issue', pg_temp.h(220), pg_temp.p(10))), true), 'issue 0 (Pick someone who works on this brand, or add them to the brand first)', 'receive: a client issue goes to someone on the brand');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('department', pg_temp.d('tech'), pg_temp.p(9))), true) ~ 'works in another department', true, 'receive: a department goes to one of its own');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('department', pg_temp.d('tech'), pg_temp.h(3))), true) ~ 'Make them the Team Lead first', true, 'receive: and never to an employee');
select is(pg_temp.go(pg_temp.p(5), pg_temp.h(4), jsonb_build_array(pg_temp.mv('brand', pg_temp.h(100), pg_temp.p(9))), true), 'brand 0 (Isha T. is Team Lead. This goes to: Account Manager)', 'receive: a brand goes to an Account Manager');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('report', pg_temp.h(3), pg_temp.h(3))), true), 'report 0 (T409 Report is Employee. This goes to: Founder, Business Head, Digital Marketing Head, Operations Head, Head of Sales, Team Lead, HR)', 'receive: nobody reports to themselves');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('setup_request', pg_temp.h(405), pg_temp.h(2)), pg_temp.mv('leave', pg_temp.h(131), pg_temp.h(2))), true),
  'leave 0 (A leave request goes to the new manager with the person who asked. HR can decide it too.); setup_request 0 (A joiner approval stays with the person it was sent to: HR cancels it and asks again.)', 'receive: what follows something else is not moved by itself');

-- ================================================================ input
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), '[]', false), '22023: Choose what to hand over, and to whom', 'input: something to move');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), '[{"kind": "people; drop table x", "id": "40900000-0000-4000-8000-000000000340"}]', false), '22023: Open the page again', 'input: a kind from the list only');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(2)), pg_temp.mv('task', pg_temp.h(340), pg_temp.h(7))), false), '22023: Open the page again', 'input: one receiver for each record');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), (select jsonb_agg(pg_temp.mv('task', gen_random_uuid(), pg_temp.h(2))) from generate_series(1, 101)), false), '22023: Hand over at most 100 things at a time', 'input: at most 100 in one call');
select is(pg_temp.go(pg_temp.p(2), pg_temp.p(2), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(2))), false), '42501: You cannot hand over this person''s work', 'input: not one''s own work');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(350), pg_temp.h(2))), true), 'task 0 (It is not with them any more: someone moved it since you opened the page)', 'input: a record of someone else is not moved under this person''s name');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(341), pg_temp.h(2))), true), 'task 0 (It was closed since you opened the page)', 'input: nor one that is closed');

-- ================================================================ the check, and all or nothing
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, due_at, status) values
  (pg_temp.h(342), 'T409-T4', 'T409 reviewed by the taker', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), pg_temp.h(2), now() + interval '2 days', 'in_progress'),
  (pg_temp.h(343), 'T409-T5', 'T409 another', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), null, now() + interval '2 days', 'assigned');
create function pg_temp.world() returns text language sql stable as $$
  select md5(concat_ws('|', (select string_agg(t::text, '|' order by t.id) from public.tasks t), (select string_agg(b::text, '|' order by b.id) from public.brand_members b),
    (select count(*) from public.notifications), (select count(*) from public.handovers), (select count(*) from public.audit_log), (select count(*) from public.task_events),
    (select string_agg(p::text, '|' order by p.id) from public.people p)));
$$;
create temp table before_check on commit drop as select pg_temp.world() as w;
create temp table plan_all on commit drop as select jsonb_build_array(
  pg_temp.mv('task', pg_temp.h(340), pg_temp.h(2)), pg_temp.mv('task', pg_temp.h(342), pg_temp.h(2)), pg_temp.mv('task', pg_temp.h(343), pg_temp.h(7)),
  pg_temp.mv('brand_member', pg_temp.h(150), pg_temp.h(2)), pg_temp.mv('report', pg_temp.h(3), pg_temp.h(2)), pg_temp.mv('issue', pg_temp.h(220), pg_temp.h(2)),
  pg_temp.mv('cover_given', pg_temp.h(430), null)) as m;
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), (select m from plan_all), true),
  'report 1; brand_member 1; issue 1; task 0 (T409 Taker reviews this task. Nobody reviews their own work: give the review to someone else first); cover_given 1',
  'check: each kind with its own answer; the issue counts on the membership that moves before it');
select is(pg_temp.world(), (select w from before_check), 'check: nothing was written, not even a message or a line in the audit log');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), (select m from plan_all), false),
  'report 1; brand_member 1; issue 1; task 0 (T409 Taker reviews this task. Nobody reviews their own work: give the review to someone else first); cover_given 1',
  'move: the same answer as the check');
select is((select string_agg(right(t.assignee_id::text, 1), '' order by t.key) from public.tasks t where t.id in (pg_temp.h(340), pg_temp.h(342), pg_temp.h(343))), '111', 'move: one task that cannot go keeps all of them where they are');
select is((select right(manager_id::text, 1) from public.people where id = pg_temp.h(3)) || (select right(owner_id::text, 1) from public.client_issues where id = pg_temp.h(220)), '22', 'move: the other kinds went');
select is((select string_agg(right(person_id::text, 1) || ' ' || role_on_brand || ' ' || (from_date - work.local_date(now())) || ' ' || coalesce((to_date - work.local_date(now()))::text, 'on'), ', ' order by from_date, person_id)
           from public.brand_members where brand_id = pg_temp.h(100) and role_on_brand = 'team_lead'),
  '1 team_lead ' || (current_date - 30 - work.local_date(now())) || ' 0, 2 team_lead 0 on', 'move: the old membership ends today and stays as history; the new one starts today');
select is((select count(*)::int from public.delegations where id = pg_temp.h(430) and ends_on < work.local_date(now())), 1, 'move: the cover has ended');

-- ================================================================ one message, and the record of it
select is((select string_agg(right(n.recipient_id::text, 1) || ' ' || n.kind || ': ' || n.title || ' / ' || n.body || ' ' || n.link_path, '; ' order by n.recipient_id)
           from public.notifications n where n.recipient_id::text ~ '^409' and n.actor_id = pg_temp.p(2)),
  '2 issue_assigned: Bharat T. handed you work from T409 Leaver / 1 person to manage, 1 brand team membership, 1 client issue. /people',
  'message: one for the receiver, although the issue and the waiting leave each send their own when moved alone');
select is(coalesce(current_setting('kiganto.handover', true), ''), '', 'message: the hold ends with the hand-over');
select is(pg_temp.act(pg_temp.p(2), format('update public.client_issues set owner_id = %L where id = %L', pg_temp.p(5), pg_temp.h(220))), 'ok', 'message: a single change afterwards');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p(5) and kind = 'issue_assigned' and link_query like '%' || pg_temp.h(220) || '%'), 1, 'message: is told as always');
select is((select string_agg(h.kind || ' ' || coalesce(right(h.to_person_id::text, 1), '-') || ' ' || cardinality(h.record_ids) || ' ' || right(h.created_by::text, 2), ', ' order by h.kind) from public.handovers h where h.person_id = pg_temp.h(1)),
  'brand_member 2 1 02, cover_given - 1 02, issue 2 1 02, report 2 1 02', 'record: one line per kind and receiver, with who did it');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(342), pg_temp.h(7))), true),
  'task 0 (T409 Taker reviews this task and cannot review T409 Second''s work. Choose another reviewer on the task first)', 'receive: the reviewer a task has must be able to review the new person');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(340), pg_temp.h(2)), pg_temp.mv('task', pg_temp.h(342), pg_temp.h(7)), pg_temp.mv('task', pg_temp.h(343), pg_temp.h(7)), pg_temp.mv('department', pg_temp.d('tech'), pg_temp.h(2))), false),
  'department 1; task 3', 'move: to two people at once; the new lead of the department may review, because the lead moves first');
select is((select string_agg(right(e.to_value, 1) || right(e.actor_id::text, 2), ' ' order by e.to_value) from public.task_events e where e.kind = 'assignee' and e.task_id in (pg_temp.h(340), pg_temp.h(342), pg_temp.h(343))),
  '202 702 702', 'move: every task has it in its own history, with who did it');
select is((select string_agg(right(n.recipient_id::text, 1) || ' ' || n.body, '; ' order by n.recipient_id) from public.notifications n where n.recipient_id::text ~ '^409' and n.title like '%handed you work%'),
  '2 1 department to lead, 1 person to manage, 1 brand team membership, 1 client issue, 1 task.; 7 2 tasks.', 'message: one each, and the first one has grown');
select is(pg_temp.go(pg_temp.p(1), pg_temp.h(1), jsonb_build_array(pg_temp.mv('remark', pg_temp.h(410), pg_temp.p(2))), false), 'remark 1', 'move: a remark');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p(2) and kind = 'remark_assigned' and created_at = now()), 1, 'message: a remark''s own message is held back too');

-- ================================================================ the record: who reads and writes it
select is((select string_agg(u.n || ':' || pg_temp.act(pg_temp.p(u.n), format('select count(*) from public.handovers where person_id = %L', pg_temp.h(1))), ' ' order by u.n) from generate_series(1, 14) u(n)),
  '1:8 2:8 3:8 4:0 5:0 6:0 7:0 8:0 9:0 10:0 11:8 12:0 13:0 14:0', 'record: read by the line above, HR and the top');
select is((select string_agg(distinct pg_temp.touch(pg_temp.p(u.n), format('insert into public.handovers (person_id, kind, record_ids) values (%L, ''task'', ''{}'')', pg_temp.h(1)))
             || ' ' || pg_temp.touch(pg_temp.p(u.n), 'update public.handovers set kind = ''x'''), ',') from generate_series(1, 14) u(n)), '42501 42501', 'record: nobody writes it by hand');

-- ================================================================ round 2
-- One hand-over in parts: one message, brought up to date until it is read.
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at, status)
select pg_temp.h(500 + n), 'T409-P' || n, 'T409 part ' || n, pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), now() + interval '2 days', 'assigned' from generate_series(1, 6) n;
create function pg_temp.told_ten() returns text language sql volatile as $$
  select string_agg(n.body, ' | ' order by n.body) from public.notifications n where n.recipient_id = pg_temp.p(10) and n.title like '%handed you work%';
$$;
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(501), pg_temp.p(10)), pg_temp.mv('task', pg_temp.h(502), pg_temp.p(10))), false)
          || ' ' || pg_temp.told_ten(), 'task 2 2 tasks.', 'parts: the first one tells the receiver');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(503), pg_temp.p(10))), false)
          || ' ' || pg_temp.told_ten(), 'task 1 3 tasks.', 'parts: the next one brings the same message up to date');
update public.notifications set read_at = now() where recipient_id = pg_temp.p(10);
update public.handovers set created_at = created_at - interval '1 minute' where to_person_id = pg_temp.p(10);
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(504), pg_temp.p(10))), false)
          || ' ' || pg_temp.told_ten(), 'task 1 1 task. | 3 tasks.', 'parts: a message that was read is not changed any more');
-- A later part is checked as if the earlier ones had gone.
update public.departments set lead_person_id = pg_temp.h(1) where code = 'tech';
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, reviewer_id, due_at, status) values
  (pg_temp.h(510), 'T409-Q1', 'T409 reviewed by the next lead', pg_temp.d('tech'), pg_temp.p(2), pg_temp.h(1), pg_temp.h(2), now() + interval '2 days', 'in_progress');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(510), pg_temp.h(7))), true) ~ '^task 0 .*cannot review', true, 'before: alone the task cannot go');
select is(pg_temp.act(pg_temp.p(2), format('select public.hand_over(%L, %L, true, %L) -> ''kinds'' -> 0 ->> ''moved''', pg_temp.h(1),
    jsonb_build_array(pg_temp.mv('task', pg_temp.h(510), pg_temp.h(7))), jsonb_build_array(pg_temp.mv('department', pg_temp.d('tech'), pg_temp.h(2)))))
  || (select right(lead_person_id::text, 1) from public.departments where code = 'tech'), '11', 'before: with the lead that an earlier part gives it can, and nothing is written');
select is(pg_temp.act(pg_temp.p(2), format('select public.hand_over(%L, %L, false, %L)', pg_temp.h(1),
    jsonb_build_array(pg_temp.mv('task', pg_temp.h(510), pg_temp.h(7))), jsonb_build_array(pg_temp.mv('department', pg_temp.d('tech'), pg_temp.h(2))))),
  '22023: Open the page again', 'before: is for a check only');

-- M-1: the days of a brand membership.
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date, to_date) values
  (pg_temp.h(152), pg_temp.h(100), pg_temp.h(7), 'observer', pg_temp.d('ai'), work.local_date(now()) - 5, work.local_date(now()) + 10),
  (pg_temp.h(153), pg_temp.h(100), pg_temp.h(7), 'reviewer', pg_temp.d('seo'), work.local_date(now()) + 5, null);
select is(pg_temp.act(pg_temp.p(2), format('select string_agg(detail, ''; '' order by detail) from public.handover_records(%L) where kind = ''brand_member''', pg_temp.h(7))),
  'observer, until ' || to_char(work.local_date(now()) + 10, 'DD Mon YYYY') || '; reviewer, from ' || to_char(work.local_date(now()) + 5, 'DD Mon'), 'membership: the list says until when, and from when');
select is(pg_temp.go(pg_temp.p(2), pg_temp.h(7), jsonb_build_array(pg_temp.mv('brand_member', pg_temp.h(152), pg_temp.p(10)), pg_temp.mv('brand_member', pg_temp.h(153), pg_temp.p(10))), false), 'brand_member 2', 'membership: both move');
select is((select string_agg(right(person_id::text, 2) || ' ' || role_on_brand || ' ' || (from_date - work.local_date(now())) || '..' || coalesce((to_date - work.local_date(now()))::text, ''), ', ' order by role_on_brand, from_date)
           from public.brand_members where brand_id = pg_temp.h(100) and role_on_brand in ('observer', 'reviewer') and person_id in (pg_temp.h(7), pg_temp.p(10))),
  '10 reviewer 5.., 07 observer -5..0, 10 observer 0..10', 'membership: the receiver''s ends on the same last day; one that had not started passes over whole');
select is(pg_temp.act(pg_temp.p(2), format('select count(*) from public.handover_records(%L) where kind = ''brand_member''', pg_temp.h(7))), '0', 'membership: nothing is left on the list');

-- M-4: a brand in onboarding takes its open items along.
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage, brand_id) values
  (pg_temp.h(201), 'T409-D4', 'T409 Onboarding', 'website', pg_temp.p(6), pg_temp.h(4), 'onboarding', pg_temp.h(100));
insert into public.onboarding_items (id, brand_id, opportunity_id, item_code, label, owner_id) values
  (pg_temp.h(231), pg_temp.h(100), pg_temp.h(201), 't409a', 'T409 item a', pg_temp.h(4)), (pg_temp.h(232), pg_temp.h(100), pg_temp.h(201), 't409b', 'T409 item b', pg_temp.h(4)),
  (pg_temp.h(233), pg_temp.h(100), null, 't409c', 'T409 item of another deal', pg_temp.h(4));
select is(pg_temp.go(pg_temp.p(5), pg_temp.h(4), jsonb_build_array(pg_temp.mv('brand', pg_temp.h(100), pg_temp.h(5)), pg_temp.mv('onboarding', pg_temp.h(231), pg_temp.h(5)),
    pg_temp.mv('onboarding', pg_temp.h(232), pg_temp.p(5)), pg_temp.mv('onboarding', pg_temp.h(233), pg_temp.h(5))), false), 'brand 1; onboarding 3', 'onboarding: what the brand took along counts as moved');
select is((select string_agg(right(id::text, 3) || ' ' || right(owner_id::text, 2), ', ' order by id) from public.onboarding_items where id in (pg_temp.h(231), pg_temp.h(232), pg_temp.h(233))),
  '231 05, 232 05, 233 05', 'onboarding: and goes on to somebody else when that was chosen');
select is((select right(owner_id::text, 5) from public.onboarding_items where id = pg_temp.h(232)) || (select right(owner_id::text, 5) from public.onboarding_items where id = pg_temp.h(231))
          || left((select owner_id::text from public.onboarding_items where id = pg_temp.h(232)), 3), '0000500005a00', 'onboarding: item b is with the Head of Sales');
select is(pg_temp.go(pg_temp.p(5), pg_temp.h(4), jsonb_build_array(pg_temp.mv('onboarding', pg_temp.h(231), pg_temp.h(5))), true), 'onboarding 0 (It is not with them any more: someone moved it since you opened the page)',
  'onboarding: outside the same hand-over it is somebody else''s move');

-- L-3 and L-4: the receiver is locked, and the record of a hand-over is written by a hand-over only.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
values (pg_temp.h(20), 't409-20@kigantoglobal.test', 'T409 Fresh', 'employee', pg_temp.un('tech'), pg_temp.d('tech'), pg_temp.p(2), 'active');
select is((select xmax::text from public.people where id = pg_temp.h(20)), '0', 'receiver: nobody holds the row');
select is(private.lock_handover(pg_temp.h(1), jsonb_build_array(pg_temp.mv('task', pg_temp.h(505), pg_temp.h(20)), pg_temp.mv('task', pg_temp.h(341), pg_temp.h(20)))),
  jsonb_build_object('task', jsonb_build_array(pg_temp.h(505))), 'lock: what is with the person and open, not the closed one');
select is((select xmax::text from public.people where id = pg_temp.h(20)), pg_current_xact_id()::text, 'receiver: held until the hand-over is done, so nobody leaves in the middle of it');
select is(pg_temp.act(pg_temp.p(10), format('select private.finish_handover(%L, %L)::text', pg_temp.h(1), jsonb_build_array(jsonb_build_object('kind', 'task', 'id', pg_temp.h(505), 'person', pg_temp.p(9))))),
  '42501: finish_handover: only a hand-over is finished here', 'record: not without a hand-over');

-- L-5: a report moves by the rules of People and roles.
update public.people set manager_id = pg_temp.h(1) where id = pg_temp.h(8);
select is(pg_temp.go(pg_temp.p(3), pg_temp.h(1), jsonb_build_array(pg_temp.mv('report', pg_temp.h(8), pg_temp.h(2))), true),
  'report 0 (Only the Founder, the Business Head or HR changes people)', 'report: not by the manager above');
select is(pg_temp.go(pg_temp.p(11), pg_temp.h(1), jsonb_build_array(pg_temp.mv('report', pg_temp.h(8), pg_temp.p(11))), true),
  'report 0 (HR chooses a Team Lead or someone above as the manager, never themselves or someone below them)', 'report: HR does not take someone on');
select is(pg_temp.go(pg_temp.p(11), pg_temp.h(1), jsonb_build_array(pg_temp.mv('report', pg_temp.h(8), pg_temp.h(2))), true), 'report 1', 'report: to a Team Lead HR does');

-- P5 assign (28 Dec 2026): the Operations Head heads no unit here and hands over a place on a brand, by role, within one unit.
update public.business_units set head_person_id = null where head_person_id = pg_temp.p(4);
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values (pg_temp.h(900), pg_temp.h(100), 'retainer', 'draft', current_date - 30);
insert into public.contract_services (contract_id, service_id, start_on) select pg_temp.h(900), s.id, current_date - 30 from public.services s where s.code = 'web_development';
insert into public.tasks (id, key, title, department_id, brand_id, assigned_by, assignee_id, due_at)
values (pg_temp.h(901), 'T409-T901', 'T409 of Tech', pg_temp.d('tech'), pg_temp.h(100), pg_temp.p(2), pg_temp.h(8), now() + interval '3 days');
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date) values
  (pg_temp.h(902), pg_temp.h(100), pg_temp.h(8), 'executor', pg_temp.d('tech'), work.local_date(now()) - 5);
select is(pg_temp.go(pg_temp.p(4), pg_temp.h(8), jsonb_build_array(pg_temp.mv('brand_member', pg_temp.h(902), pg_temp.p(10))), true),
  'brand_member 0 (You cannot move this one to them. The brand''s Account Manager, the Head of Sales, the Business Head, or a Team Lead or head for their own people changes a brand''s team.)',
  'membership: the Operations Head gives a place of Tech to nobody of another unit');
select is(pg_temp.go(pg_temp.p(4), pg_temp.h(8), jsonb_build_array(pg_temp.mv('brand_member', pg_temp.h(902), pg_temp.h(3))), false), 'brand_member 1',
  'membership: and to somebody of the same unit they do');

select * from finish();
rollback;
