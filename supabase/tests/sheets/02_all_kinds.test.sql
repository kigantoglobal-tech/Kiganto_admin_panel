-- P5 sheets (20261229000000_52_sheets): one row of every kind, from a connected sheet into the panel, in the order of the
-- files (docs/12 part 10) and the wrong way round. Every row is written by private.sheet_* and the panel's own rules; no kind
-- has code of its own. Fictional rows in a rolled-back transaction.
begin;
select plan(56);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid; $$;
create function pg_temp.day(n int) returns text language sql stable as $$ select (work.local_date(now()) + n)::text; $$;
create table pg_temp.tabs (kind text primary key, id uuid);
grant select on pg_temp.tabs to service_role;
-- One row "heading=value|heading=value" into the tab of its kind (made when it is first used, acting for person n): what the
-- state column says without its time, then the headings that the panel fills in, with what it wrote for a shown one.
create function pg_temp.put(n int, p_kind text, p_row text, p_key text default 'r1') returns text language plpgsql as $$
declare
  v_file uuid; v_tab uuid; v_head text[]; v_cells jsonb; r jsonb;
begin
  select array_agg(split_part(x, '=', 1) order by o), jsonb_agg(nullif(substr(x, strpos(x, '=') + 1), '') order by o) into v_head, v_cells
  from unnest(string_to_array(p_row, '|')) with ordinality u(x, o);
  select id into v_tab from pg_temp.tabs where kind = p_kind;
  if v_tab is null then
    insert into public.sheet_files (file_id, title, status, connected_by, last_ok_at) values ('all-' || p_kind || '-000000000000', 'All', 'connected', pg_temp.p(1), now()) returning id into v_file;
    insert into public.sheet_tabs (file_id, gid, title, kind, person_id, person_role, status, started_at)
    values (v_file, 0, p_kind, p_kind, pg_temp.p(n), (select role from public.people where id = pg_temp.p(n)), 'first', now()) returning id into v_tab;
    insert into pg_temp.tabs values (p_kind, v_tab);
  end if;
  execute 'set local role service_role';
  r := public.sheet_rows_take(v_tab, v_head, jsonb_build_array(jsonb_build_object('id', p_key, 'n', 2, 'hash', md5(p_row), 'v', v_cells)));
  execute 'reset role';
  return regexp_replace(coalesce(r #>> '{rows,0,text}', 'nothing'), '^Saved \d\d \w{3}, \d+:\d\d [ap]m', 'Saved');
end $$;
create function pg_temp.rec(p_kind text, p_key text default 'r1') returns uuid language sql as $$
  select r.record_id from public.sheet_rows r join pg_temp.tabs t on t.id = r.tab_id where t.kind = p_kind and r.row_key = p_key;
$$;
create function pg_temp.told() returns int language sql as $$ select count(*)::int from public.notifications; $$;
create table pg_temp.before as select pg_temp.told() as n;

-- ---------------------------------------------------------------- the wrong way round: they wait, and name what is missing
select matches(pg_temp.put(1, 'brand_contacts', 'brand_slug=all-kinds|name=Rhea Test|email=rhea@client.example|is_primary=true'), '^Waiting: brand_slug: no brand has this slug', 'a contact before its brand');
select matches(pg_temp.put(1, 'contracts', 'brand_slug=all-kinds|number=ALL-1|pricing_model=retainer|status=active|start_on=' || pg_temp.day(-60) || '|monthly_fee_inr=50000'), '^Waiting: brand_slug', 'a contract before its brand');
select matches(pg_temp.put(1, 'payments', 'brand_slug=all-kinds|invoice_number=ALL-INV-1|amount_inr=1000|received_on=' || pg_temp.day(-1)), '^Waiting: brand_slug.*invoice_number', 'a payment before its client and its invoice');

select is(pg_temp.put(1, 'creators', 'name=All Creator|handle=allcreator|platform=instagram', 'r0'), 'Not complete yet: sector_code: is required', 'what the panel needs and the sheet does not have is named as the template names it');

-- ---------------------------------------------------------------- the lists
select is(pg_temp.put(1, 'business_units', 'code=all_unit|name=All unit'), 'Saved', 'business_units');
select is(pg_temp.put(1, 'departments', 'unit_code=all_unit|code=all_team|name=All team'), 'Saved', 'departments');
select is(pg_temp.put(14, 'allowed_email_domains', 'domain=all-kinds.test'), 'Saved', 'allowed_email_domains');
select is(pg_temp.put(1, 'holidays', 'day=2031-03-04|name=All day'), 'Saved', 'holidays');
select is(pg_temp.put(1, 'sectors', 'code=all_sector|name=All sector'), 'Saved', 'sectors');
select is(pg_temp.put(1, 'studio_categories', 'code=all_category|name=All category'), 'Saved', 'studio_categories');
select is(pg_temp.put(1, 'people', 'work_email=all.person@kigantoglobal.test|full_name=All Person|role=employee|unit_code=agency|department_code=social_media|manager_work_email=isha.test@kigantoglobal.test|employment_status=active|joined_on=' || pg_temp.day(-30)), 'Saved', 'people');
select is(pg_temp.put(11, 'people_private', 'person_work_email=all.person@kigantoglobal.test|personal_email=all@home.example'), 'Saved', 'people_private, through HR');
select is(pg_temp.put(1, 'people_costs', 'person_work_email=jai.test@kigantoglobal.test|monthly_cost_inr=40000.50|effective_from=2031-01-01'), 'Saved', 'people_costs');
select is((select monthly_cost from public.people_costs where id = pg_temp.rec('people_costs')), 4000050::bigint, 'rupees are stored as paise');
select is(pg_temp.put(1, 'delegations', 'from_person_work_email=isha.test@kigantoglobal.test|to_person_work_email=chitra.test@kigantoglobal.test|starts_on=' || pg_temp.day(300) || '|ends_on=' || pg_temp.day(301) || '|covers=approvals'), 'Saved', 'delegations');
select is(pg_temp.put(1, 'services', 'unit_code=agency|department_code=social_media|code=all_service|name=All service|min_monthly_fee_inr=1000'), 'Saved', 'services');

-- ---------------------------------------------------------------- a client
select is(pg_temp.put(1, 'brands', 'slug=all-kinds|name=All Kinds|kind=client|status=active|account_manager_work_email=harish.test@kigantoglobal.test'), 'Saved', 'brands');
select is(pg_temp.put(1, 'brand_contacts', 'brand_slug=all-kinds|name=Rhea Test|email=rhea@client.example|is_primary=true'), 'Saved', 'brand_contacts: the one that waited');
select is(pg_temp.put(1, 'brand_members', 'brand_slug=all-kinds|person_work_email=isha.test@kigantoglobal.test|role_on_brand=team_lead|department_code=social_media'), 'Saved', 'brand_members');
select is(pg_temp.put(1, 'brand_links', 'brand_slug=all-kinds|kind=website|label=Shop|url=https://all-kinds.example'), 'Saved', 'brand_links');
select is(pg_temp.put(1, 'contracts', 'brand_slug=all-kinds|number=ALL-1|pricing_model=retainer|status=active|start_on=' || pg_temp.day(-60) || '|monthly_fee_inr=50000'), 'Saved', 'contracts: with the status it has, as in a file');
select is(pg_temp.put(1, 'contract_services', 'contract_number=ALL-1|service_code=all_service|monthly_fee_inr=50000'), 'Saved', 'contract_services');
select is(pg_temp.put(1, 'sows', 'contract_number=ALL-1|start_on=' || pg_temp.day(-60) || '|signed_on=' || pg_temp.day(-60)), 'Saved', 'sows');
select is(pg_temp.put(1, 'sow_items', 'sow_contract_number=ALL-1|service_code=all_service|deliverable=Posts|quantity_per_month=8|unit=posts|owner_department_code=social_media'), 'Saved', 'sow_items');
select is(pg_temp.put(1, 'opportunities', 'code=|company_name=All Prospect|contact_name=Omi|source=referral|owner_work_email=farhan.test@kigantoglobal.test'), 'Saved', 'opportunities');
select is(pg_temp.put(1, 'calls', 'opportunity_code=' || (select code from public.opportunities where id = pg_temp.rec('opportunities')) || '|kind=sales_call|scheduled_at=' || pg_temp.day(2) || ' 11:00'), 'Saved', 'calls: by the code the deal was given');
select is(pg_temp.put(1, 'growth_plans', 'opportunity_code=' || (select code from public.opportunities where id = pg_temp.rec('opportunities')) || '|summary=Grow'), 'Saved', 'growth_plans');
select is(pg_temp.put(1, 'proposals', 'opportunity_code=' || (select code from public.opportunities where id = pg_temp.rec('opportunities')) || '|value_inr=100000'), 'Saved', 'proposals');
select is(pg_temp.put(1, 'invoices', 'brand_slug=all-kinds|contract_number=ALL-1|kind=tax_invoice|number=ALL-INV-1|issued_on=' || pg_temp.day(-20) || '|due_on=' || pg_temp.day(-10) || '|amount_inr=10000|gst_inr=1800|total_inr=11800'), 'Saved', 'invoices');
select is(pg_temp.put(1, 'payments', 'brand_slug=all-kinds|invoice_number=ALL-INV-1|amount_inr=1000|received_on=' || pg_temp.day(-1) || '|method=bank_transfer|reference=ALLREF1'), 'Saved', 'payments: the one that waited');

-- ---------------------------------------------------------------- work
select is(pg_temp.put(1, 'projects', 'code=|brand_slug=all-kinds|unit_code=agency|department_code=social_media|name=All project|kind=campaign|owner_work_email=isha.test@kigantoglobal.test'), 'Saved', 'projects');
select is(pg_temp.put(1, 'milestones', 'project_code=' || (select code from public.projects where id = pg_temp.rec('projects')) || '|name=First|due_on=' || pg_temp.day(20)), 'Saved', 'milestones');
select is(pg_temp.put(1, 'tasks', 'key=|title=All task|brand_slug=all-kinds|department_code=social_media|assignee_work_email=jai.test@kigantoglobal.test|due_at=' || pg_temp.day(5) || ' 17:00'), 'Saved', 'tasks');
select is(pg_temp.put(1, 'task_templates', 'name=All template|department_code=social_media|items=["One", "Two"]'), 'Saved', 'task_templates');
select is(pg_temp.put(1, 'ad_accounts', 'brand_slug=all-kinds|platform=meta|external_id=900000000000001|owner_work_email=jai.test@kigantoglobal.test'), 'Saved', 'ad_accounts');
select is(pg_temp.put(1, 'social_accounts', 'brand_slug=all-kinds|platform=instagram|handle=allkinds|posts_per_month_target=8|owner_work_email=jai.test@kigantoglobal.test'), 'Saved', 'social_accounts');
select is(pg_temp.put(1, 'seo_sites', 'brand_slug=all-kinds|domain=all-kinds.example'), 'Saved', 'seo_sites');
select is(pg_temp.put(1, 'seo_keywords', 'site_id=all-kinds.example|keyword=all kinds of tea|target_position=3'), 'Saved', 'seo_keywords: the website by its domain');
select is(pg_temp.put(1, 'creators', 'name=All Creator|handle=allcreator|platform=instagram|followers=12000|sector_code=all_sector'), 'Saved', 'creators');
select is(pg_temp.put(1, 'studio_items', 'brand_slug=all-kinds|category_code=all_category|type=video|title=All reel|owner_work_email=jai.test@kigantoglobal.test|due_on=' || pg_temp.day(9)), 'Saved', 'studio_items');
select is(pg_temp.put(1, 'competitors', 'brand_slug=all-kinds|name=Other Kinds'), 'Saved', 'competitors');
select is(pg_temp.put(1, 'kpi_targets', 'kpi_code=TL-02|scope_type=company|period_type=week|target_value=90|effective_from=' || date_trunc('week', work.local_date(now()) + 400)::date), 'Saved', 'kpi_targets');
select is(pg_temp.put(1, 'requisitions', 'department_code=social_media|role_title=Editor|reason=More reels'), 'Saved', 'requisitions');
select is(pg_temp.put(1, 'qc_templates', 'name=All checks|applies_to=ad_creative|items=[{"code": "sound", "question": "Is the sound clear?", "required": true}]'), 'Saved', 'qc_templates');
select is(pg_temp.put(1, 'client_issues', 'brand_slug=all-kinds|raised_on=' || pg_temp.day(-2) || ' 10:00|channel=email|summary=All wrong|severity=high'), 'Saved', 'client_issues');
select is(pg_temp.put(1, 'content_items', 'brand_slug=all-kinds|social_account_id=instagram:allkinds|format=reel|title=All post|planned_publish_at=' || pg_temp.day(6) || ' 10:00|owner_work_email=jai.test@kigantoglobal.test|designer_work_email=jai.test@kigantoglobal.test'), 'Saved', 'content_items: the account by its handle');
select is(pg_temp.put(1, 'daily_updates', 'person_work_email=jai.test@kigantoglobal.test|work_date=' || pg_temp.day(-300) || '|completed=All done|no_blocker=true|next_step=More'), 'Saved', 'daily_updates');
select is(pg_temp.put(1, 'blockers', 'task_key=' || (select key from public.tasks where id = pg_temp.rec('tasks')) || '|impact=All stops|severity=high'), 'Saved', 'blockers');

-- ---------------------------------------------------------------- all of them, once, quietly
select is((select string_agg(k.kind, ', ') from public.sheet_kinds() k where not exists (select 1 from pg_temp.tabs t join public.sheet_rows r on r.tab_id = t.id where t.kind = k.kind and r.status = 'saved')), null, 'every kind has a row that was saved');
select is(pg_temp.told() - (select n from pg_temp.before), 1, 'the first take-over tells nobody anything, but who has to decide about a hire');
-- What waited during the take-over still belongs to it when the tab is live already: quiet, and a leading role comes in.
create function pg_temp.late(p_key text, p_mail text, p_boss text) returns text language sql as $$
  select pg_temp.put(1, 'people', 'work_email=' || p_mail || '|full_name=Late Lead|role=team_lead|unit_code=agency|department_code=social_media|manager_work_email=' || p_boss || '|employment_status=active', p_key); $$;
create function pg_temp.head(p_key text, p_mail text, p_note text) returns text language sql as $$
  select pg_temp.put(1, 'people', 'work_email=' || p_mail || '|full_name=Late Finance|role=finance|unit_code=shared|department_code=finance|manager_work_email=late.lead@kigantoglobal.test|employment_status=active|location=' || p_note, p_key); $$;
select matches(pg_temp.head('p7', 'late.finance@kigantoglobal.test', 'Pune'), '^Waiting: manager_work_email', 'a person before their manager waits');
select matches(pg_temp.head('p8', 'late.changed@kigantoglobal.test', 'Pune'), '^Waiting: manager_work_email', 'and another');
select is(pg_temp.late('p9', 'late.lead@kigantoglobal.test', 'chitra.test@kigantoglobal.test'), 'Saved', 'the manager comes');
update public.sheet_tabs set status = 'live' where kind = 'people';
select is(pg_temp.head('p7', 'late.finance@kigantoglobal.test', 'Pune'), 'Saved', 'the row that waited is saved as part of the take-over, though the tab is live');
select matches(pg_temp.head('p8', 'late.changed@kigantoglobal.test', 'Delhi'), '^Not saved: role: this role is given in the panel only', 'the one that somebody changed meanwhile is not');
select is(pg_temp.put(1, 'brands', 'slug=all-kinds|name=All Kinds|kind=client|status=active|account_manager_work_email=harish.test@kigantoglobal.test', 'r2'), 'Not saved: the same record is in row 2 already; keep one of the two', 'and nothing twice');

select * from finish();
rollback;
