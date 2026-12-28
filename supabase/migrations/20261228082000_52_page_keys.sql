-- P5-GLUE (3 of 3): the pages Reviews and decisions, Departments and Projects have their own page remarks (docs/03 section 2).
--
--   decisions   /decisions, for whoever opens it (docs/04 section 3 "Decisions": the Founder, the Business Head, and the five
--               roles that raise decisions).
--   depts       /departments, for whoever opens it (docs/04 section 2): the Founder, the Business Head, the Digital Marketing
--               Head, the Operations Head and the Team Leads.
--   projects    /projects, for whoever opens it (docs/04 section 3 "Tasks and projects"): the readers of the page tasks.
--   reviews     stays what it was: read and written by the Founder and the Business Head only, and it leads to their
--               home. /decisions used it until now, and so do the branch cards and the decisions without a brand. A new key, not
--               a wider old one, so that no remark written before is read by anybody more. It is now called Overview.
--
-- There is no page key for the home of everybody. The home is a different page for each role, with that person's own
-- work; a page has ONE conversation, so what somebody writes on theirs would be read by the whole company.
create function pg_temp.patch_glue_page(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5-GLUE: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;
do $$
begin
  perform pg_temp.patch_glue_page('threads.pages()',
    '(''reviews'', ''Reviews'', ''/'', ''{}'', ''{}'', null);',
    '(''reviews'', ''Overview'', ''/'', ''{}'', ''{}'', null),
    (''decisions'', ''Reviews and decisions'', ''/decisions'',
     ''{digital_marketing_head,operations_head,sales_head,account_manager,team_lead}'', ''{}'', null),
    (''depts'', ''Departments'', ''/departments'', ''{digital_marketing_head,operations_head,team_lead}'', ''{}'', null),
    (''projects'', ''Projects'', ''/projects'',
     ''{digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee}'', ''{}'', null);');
  perform pg_temp.patch_glue_page('private.setting_rule(text)', 'performance,hiring,reviews}', 'performance,hiring,reviews,decisions,depts,projects}');
end $$;

-- Who gets a remark there, as spec/spec.py says it; a database that has the setting already keeps every choice made.
update public.settings set value = '{"decisions": "founder", "depts": "bh", "projects": "ops"}'::jsonb || value where key = 'page_owners';
