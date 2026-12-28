-- P5 round 4 (user decision, 28 Dec 2026): the branches of the company, with these names and in this order: Kiganto Agency
-- (Social media, Performance ads, SEO, Influencers), Kiganto Studio, Kiganto AI, Kiganto Tech.
--
--   A. The names in a database that exists already. A new one gets them from seed/reference.sql, which runs after this file.
--      Only a name that still is the old one changes; codes and services stay, and so do the texts of the past (alerts,
--      notifications, the labels of remarks).
--   B. The order of the menu for every list of departments the database gives (private.menu_order).
--   C. Kiganto AI and Kiganto Tech have an entry each: the page remarks of 'ai' are on /ai, and public.menu_counts() says of
--      which of the two a project is, because their records share the paths under /tech.
-- Nobody's rights change: threads.pages() keeps its roles and departments, and no policy is touched.

-- ---- A. names ------------------------------------------------------------------------------------------
comment on column public.business_units.name is 'Kiganto Agency, Kiganto Studio, Kiganto AI, Kiganto Tech, Shared functions, Management [filled by: admin]';
comment on function private.is_tech_unit(uuid) is 'P4-T08: Kiganto AI or Kiganto Tech, whose projects run the steps of docs/02 F26.';

update public.business_units set name = 'Kiganto AI' where code = 'ai_studio' and name = 'Kiganto AI Studio';
update public.sheet_templates s
set name = case s.role when 'employee' then 'Employee · ' else 'Team Lead · ' end || n.new_name
from public.departments d
join (values ('seo', 'SEO and AI search', 'SEO'), ('influencer', 'Influencer and PR', 'Influencers'), ('ai', 'AI Studio', 'Kiganto AI'))
  as n (code, old_name, new_name) on n.code = d.code
where d.id = s.department_id and s.role in ('employee', 'team_lead')
  and s.name = case s.role when 'employee' then 'Employee · ' else 'Team Lead · ' end || n.old_name;
update public.departments d set name = n.new_name
from (values ('seo', 'SEO and AI search', 'SEO'), ('influencer', 'Influencer and PR', 'Influencers'), ('ai', 'AI Studio', 'Kiganto AI'))
  as n (code, old_name, new_name)
where d.code = n.code and d.name = n.old_name;

-- ---- B. the order --------------------------------------------------------------------------------------
create function private.menu_order(p_department_code text) returns int
  language sql immutable parallel safe set search_path = public, pg_temp as $$
  select coalesce(array_position(array['social_media', 'performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech'], p_department_code), 100);
$$;
comment on function private.menu_order(text) is
  'P5 round 4: the place of a department in the menu (web/src/lib/units.ts has the same list); the others come after, by name.';
revoke all on function private.menu_order(text) from public, anon;
grant execute on function private.menu_order(text) to authenticated, service_role;

create function pg_temp.patch_branches(p_fn regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    v_old := replace(p_pairs[i], chr(13), '');
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 branches: "%" was not found once in %', v_old, p_fn;
    end if;
    v_def := replace(v_def, v_old, replace(p_pairs[i + 1], chr(13), ''));
  end loop;
  execute v_def;
end $$;

do $$
begin
  perform pg_temp.patch_branches('public.weekly_summary_board(int)',
    'select d.id, d.name, d.lead_person_id, coalesce(l.display_name, l.full_name) as lead_name,',
    'select d.id, d.code, d.name, d.lead_person_id, coalesce(l.display_name, l.full_name) as lead_name,',
    'order by d.name, d.id, w.week desc', 'order by private.menu_order(d.code), d.name, d.id, w.week desc');
  perform pg_temp.patch_branches('public.capacity_gaps()',
    'order by d.name;', 'order by private.menu_order(d.code), d.name;');
  perform pg_temp.patch_branches('public.home_section(text[], text, text, int)',
    '''name'', d.name) order by u.sort, d.name)', '''name'', d.name) order by u.sort, private.menu_order(d.code), d.name)');
  perform pg_temp.patch_branches('public.new_project_departments()',
    'order by u.sort, d.name;', 'order by u.sort, private.menu_order(d.code), d.name;');
  perform pg_temp.patch_branches('public.lead_posts()',
    'select ''unit''::text as scope, u.id, u.name, u.name as unit_name, u.sort,',
    'select ''unit''::text as scope, 0 as place, u.id, u.name, u.name as unit_name, u.sort,',
    'select ''department'', d.id, d.name, u.name, u.sort,',
    'select ''department'', private.menu_order(d.code), d.id, d.name, u.name, u.sort,',
    'order by x.sort, x.unit_name, x.scope desc, x.name;', 'order by x.sort, x.unit_name, x.scope desc, x.place, x.name;');
  perform pg_temp.patch_branches('public.kpi_scorecards()',
    'with s (ord, scope_type,', 'with s (ord, place, scope_type,',
    'then 0 else 1 end, ''person'',', 'then 0 else 1 end, 0, ''person'',',
    'select 2, ''department'',', 'select 2, 10 * coalesce(u.sort, 100) + private.menu_order(d.code), ''department'',',
    'select 3, ''unit'',', 'select 3, u.sort, ''unit'',',
    'select 4, ''company'',', 'select 4, 0, ''company'',',
    'order by s.ord, s.name, s.scope_id;', 'order by s.ord, s.place, s.name, s.scope_id;');
  perform pg_temp.patch_branches('private.setting_rule(text)', '{ads,content,seo,creators,studio,ai,tech,', '{content,ads,seo,creators,studio,ai,tech,');

-- ---- C. two entries for AI and Tech --------------------------------------------------------------------
  perform pg_temp.patch_branches('threads.pages()',
    '(''studio'', ''Studio'', ''/studio'',', '(''studio'', ''Kiganto Studio'', ''/studio'',',
    '(''ai'', ''AI Studio'', ''/tech'',', '(''ai'', ''Kiganto AI'', ''/ai'',',
    '(''tech'', ''Tech'', ''/tech'',', '(''tech'', ''Kiganto Tech'', ''/tech'',');
  -- Only for a remark raised under these two pages, or an alert that opens under /tech, is the project looked up.
  perform pg_temp.patch_branches('public.menu_counts()',
    'select t.page_key as place from public.threads t',
    'select t.page_key as place, case when t.record_type = ''project'' and t.page_key in (''ai'', ''tech'') then t.record_id end as project
    from public.threads t',
    'select t.page_key from public.threads t',
    'select t.page_key, case when t.record_type = ''project'' and t.page_key in (''ai'', ''tech'') then t.record_id end from public.threads t',
    'select a.link_path from public.my_alerts() m',
    'select a.link_path, case when a.record_type = ''project'' and a.link_path like ''/tech/%'' then a.record_id end from public.my_alerts() m',
    'select w.place, count(*)::int from waiting w group by w.place order by w.place;',
    'select b.place, count(*)::int
  from (select case when w.project is null then w.place else coalesce(
          (select case u.code when ''ai_studio'' then ''ai'' when ''tech'' then ''tech'' end
           from public.projects p join public.business_units u on u.id = p.unit_id where p.id = w.project), w.place) end as place
        from waiting w) b
  group by b.place order by b.place;');
end $$;
