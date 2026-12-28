-- P5 round 4 (20261228010000_49_branches; user decision, 28 Dec 2026): the four branches with their names, the one order of
-- every list of departments, and what waits in Kiganto AI and in Kiganto Tech.
begin;
select plan(19);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One value, or the refusal, as that person (seed: 01 Founder, 02 Business Head, 03 Digital Marketing Head, 04 Operations Head).
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- ---- names ---------------------------------------------------------------------------------------------
select is((select string_agg(code || ': ' || name, ', ' order by sort) from public.business_units),
  'agency: Kiganto Agency, studio: Kiganto Studio, ai_studio: Kiganto AI, tech: Kiganto Tech, shared: Shared functions, management: Management',
  'the units: the branches in their order, the codes as they were');
select is((select string_agg(code || ': ' || name, ', ' order by private.menu_order(code)) from public.departments where private.menu_order(code) < 100),
  'social_media: Social media, performance_ads: Performance ads, seo: SEO, influencer: Influencers, studio: Studio, ai: Kiganto AI, tech: Tech',
  'the departments that deliver, in the order of the menu');
select is((select string_agg(name, ', ' order by name) from public.services where code in ('seo_ai_search', 'influencer_pr')),
  'Influencer marketing and PR, SEO and AI search', 'services keep their names');
select is((select count(*)::int from public.sheet_templates where name ~ 'AI Studio|SEO and AI search|Influencer and PR'), 0, 'no sheet has an old name');
select is((select string_agg(page_key || ' ' || label || ' ' || link_path, ', ') from threads.pages() where page_key in ('studio', 'ai', 'tech')),
  'studio Kiganto Studio /studio, ai Kiganto AI /ai, tech Kiganto Tech /tech', 'remarks on the pages of the branches say their names and lead to them');
select is((select string_agg(page_key || roles::text || departments::text || coalesce(lead_department, ''), ' ') from threads.pages() where page_key in ('ai', 'tech')),
  'ai{operations_head}{ai}ai tech{operations_head}{tech}tech', 'who opens the two pages is as before');
select is((select string_agg(f ->> 'name', ' ' order by n) from jsonb_array_elements(private.setting_rule('page_owners') -> 'fields') with ordinality x(f, n) where n <= 7),
  'content ads seo creators studio ai tech', 'the setting lists the pages in that order');

-- ---- the order of the lists ----------------------------------------------------------------------------
select is(private.menu_order('hr') || ' ' || private.menu_order(null) || ' ' || has_function_privilege('anon', 'private.menu_order(text)', 'execute'), '100 100 false', 'the others come after; not for visitors');
select is(pg_temp.val(2, $$select string_agg(department_code, ' ' order by n) from (select department_code, row_number() over () n from public.new_project_departments()) x$$),
  'social_media performance_ads seo influencer studio ai tech', 'the form of a new project');
select is(pg_temp.val(4, $$select string_agg(d ->> 'code', ' ' order by n) from jsonb_array_elements(public.home_section('{dept-overdue}') -> 'departments') with ordinality x(d, n)$$),
  'social_media performance_ads seo influencer studio ai tech', 'the departments on the home of the Operations Head');
select is(pg_temp.val(1, $$select string_agg(u ->> 'name', ', ' order by n) from jsonb_array_elements(public.home_section('{unit-overdue}') -> 'units') with ordinality x(u, n)$$),
  'Kiganto Agency, Kiganto Studio, Kiganto AI, Kiganto Tech', 'the four cards on the home of the Founder');
select is(pg_temp.val(1, $$select string_agg(name, ', ' order by n) from (select name, row_number() over () n from public.lead_posts()) x where n <= 11$$),
  'Kiganto Agency, Social media, Performance ads, SEO, Influencers, Kiganto Studio, Studio, Kiganto AI, Kiganto AI, Kiganto Tech, Tech', 'who leads what');
select is(pg_temp.val(1, $$select string_agg(name, ', ' order by n) from (select name, row_number() over () n from public.kpi_scorecards() where scope_type = 'department') x where n <= 8$$),
  'Social media, Performance ads, SEO, Influencers, Studio, Kiganto AI, Tech, Account management', 'the scorecards of the departments, the others after by name');
select is(pg_temp.val(1, $$select string_agg(name, ', ' order by n) from (select name, row_number() over () n from public.kpi_scorecards() where scope_type = 'unit') x$$),
  'Kiganto Agency, Kiganto Studio, Kiganto AI, Kiganto Tech, Shared functions, Management', 'and of the units');
update public.departments set lead_person_id = pg_temp.p(9) where code in ('seo', 'performance_ads', 'studio', 'ai') and lead_person_id is null;
select is(pg_temp.val(2, $$select string_agg(department_name, ', ' order by n) from (select department_name, row_number() over () n from public.weekly_summary_board(1)) x$$),
  (select string_agg(d.name, ', ' order by private.menu_order(d.code), d.name) from public.departments d join public.people l on l.id = d.lead_person_id and l.role = 'team_lead'),
  'the weekly summaries');

-- ---- the menu ------------------------------------------------------------------------------------------
update public.alerts set state = 'resolved', resolved_at = now() where state in ('open', 'acknowledged', 'snoozed');
update public.threads set status = 'resolved' where status <> 'resolved';
set local session_replication_role = replica;
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, status)
select ('94000000-0000-4000-8000-00000000000' || v.n)::uuid, 'T94-' || v.n, d.unit_id, d.id, 'T94', 'website', pg_temp.p(4), 'planning'
from (values (1, 'ai'), (2, 'tech')) v(n, code) join public.departments d on d.code = v.code;
insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, status, created_by)
select ('94a00000-0000-4000-8000-00000000000' || v.n)::uuid, v.typ, v.rec::uuid, v.page, 'T94', 'question', pg_temp.p(4), 'open', pg_temp.p(2)
from (values (1, 'project', '94000000-0000-4000-8000-000000000001', 'tech'),  -- written before the two were apart
             (2, 'project', '94000000-0000-4000-8000-000000000002', 'tech'),
             (3, 'page', null, 'ai'),
             (4, 'project', '94000000-0000-4000-8000-000000000001', 'projects')) v(n, typ, rec, page);
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, severity, title, detail, link_path, state)
select ('94b00000-0000-4000-8000-00000000000' || n)::uuid, 'proposal_approval_waiting', 't94:' || n, 'project',
       ('94000000-0000-4000-8000-00000000000' || n)::uuid, pg_temp.p(4), pg_temp.p(4), 'medium', 'T94', 'Detail', '/tech/projects/T94-' || n, 'open'
from generate_series(1, 2) n;
set local session_replication_role = origin;
create function pg_temp.menu(n int) returns text language sql as $$
  select pg_temp.val(n, 'select coalesce(string_agg(place || '' '' || open_count, '', '' order by place), ''nothing'') from public.menu_counts()');
$$;
select is(pg_temp.menu(4), 'ai 3, projects 1, tech 2', 'what waits on a project of Kiganto AI counts there, though its page is under /tech; what was written under Projects stays there');
update public.projects p set unit_id = d.unit_id, department_id = d.id from public.departments d where p.code = 'T94-1' and d.code = 'tech';
select is(pg_temp.menu(4), 'ai 1, projects 1, tech 4', 'and moves with the project');
select is(pg_temp.menu(2), 'nothing', 'nothing of it waits for the one who asked');
select ok(not (select prosecdef from pg_proc where oid = 'public.menu_counts()'::regprocedure), 'menu_counts still runs as the caller');
select * from finish();
rollback;
