-- P5 go-live load: what the import check says about the sheets people really send. A whole fictional company was loaded in
-- the order of docs/12 part 10 (supabase/tests/imports/golive): most messages were clear, some spoke of tables and rules,
-- and some mistakes were taken without a word. Only the import framework changes; rights and rows stay as they are.
--
--   taken before, refused now      "N/A" and #REF! as a text; a phone number the spreadsheet cut to 9.19E+11; letters
--                                  that became question marks; "mohan at firm" as an email address; a person with an
--                                  address nobody may sign in with; the same row twice in a sheet without a key of its own
--                                  (contacts, links, deals, tasks and so on), which a second upload doubled
--   refused before, taken now      a choice or a code in capitals or with spaces: "Team Lead", "Social Media"
--   said in words now              an unknown unit, department, service or sector names the codes there are; an unknown
--                                  person who stands in the same file is named with the row; the rules of the database
--                                  (invoices_total_adds_up) and the guards (without "people.manager_id:" and "docs/04 §7")
--   said beside the check          this same file was loaded before, on which day; two brands with one name
create function pg_temp.patch_golive_import(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 go-live: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================================================
-- A. One cell
-- =====================================================================================================
-- What no column takes, whatever its type; raises, as private.import_cell does. The value is not repeated: people_private
-- goes through here too, and the Portal Admin reads the messages.
create function private.import_cell_check(p_col text, p_type regtype, p_text text) returns void
  language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_message text;
  v_json jsonb;
begin
  if upper(p_text) in ('N/A', 'NA', '-', '--') or p_text ~ '^#[A-Z0-9/]{2,12}[!?]?$' then
    v_message := 'leave the cell empty when there is nothing to fill in';
  elsif p_type in ('text'::regtype, 'extensions.citext'::regtype) then
    if p_text ~ '^[0-9]([.,][0-9]+)?[eE]\+?[0-9]{1,3}$' then
      v_message := 'the spreadsheet cut this number short, and its last digits are gone; format the column as text, type the number again and save';
    elsif p_text ~ '\?{2,}' and p_text !~ '[[:alnum:]]' then
      v_message := 'the letters are gone, only question marks are left; type it again and save the file as CSV UTF-8';
    elsif p_col ~ 'email$' and p_text !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s.,;<>]{2,}$' then
      v_message := 'must be one email address, e.g. name@example.com';
    end if;
  elsif p_type = 'jsonb'::regtype and p_col in ('performance_terms', 'rate_card') then
    begin
      v_json := p_text::jsonb;
    exception when others then
      v_json := null;
    end;
    if v_json is null or jsonb_typeof(v_json) <> 'object' then
      v_message := case p_col
        when 'performance_terms' then 'must be written like {"rate": 10, "basis": "ad_spend_pct"}; if you are not sure, leave it empty and add it later'
        else 'must be written like {"reel": 1500000}, in paise; if you are not sure, leave it empty and add the rates on the creator''s page' end;
    end if;
  end if;
  if v_message is not null then
    raise exception using errcode = '22023', message = v_message;
  end if;
end $$;
comment on function private.import_cell_check(text, regtype, text) is
  'P5 go-live: raises for a cell that no column takes: N/A, a spreadsheet error, a number cut short (9.19E+11), lost letters, an email address that is none.';
revoke all on function private.import_cell_check(text, regtype, text) from public, anon;
grant execute on function private.import_cell_check(text, regtype, text) to authenticated, service_role;

do $$
begin
  perform pg_temp.patch_golive_import('private.import_cell(text,regtype,int,boolean)', '    if not (p_text = any (v_labels)) then',
    '    -- "Team Lead" is team_lead.
    if not (p_text = any (v_labels)) then
      v_item := lower(regexp_replace(p_text, ''[\s_-]+'', ''_'', ''g''));
      if v_item = any (v_labels) then
        return to_jsonb(v_item);
      end if;');
  perform pg_temp.patch_golive_import('private.import_cell(text,regtype,int,boolean)', 'message = ''must be a date as YYYY-MM-DD'';',
    'message = ''must be a date as YYYY-MM-DD, the year first, e.g. 2026-12-31'';');
  perform pg_temp.patch_golive_import('private.import_cell(text,regtype,int,boolean)', '''is not a real date (YYYY-MM-DD)''',
    '''is not a real date: that month has no such day (YYYY-MM-DD)''');
  perform pg_temp.patch_golive_import('private.import_cell(text,regtype,int,boolean)', '''must be a number, e.g. 12 or 12.5 (no commas)''',
    '''must be a number, e.g. 12 or 12.5 (no commas, no percent sign, no words)''');
  perform pg_temp.patch_golive_import('private.import_cell(text,regtype,int,boolean)', '''must be a whole number''',
    '''must be a whole number, e.g. 15 (digits only)''');
end $$;

-- =====================================================================================================
-- B. A reference to another sheet
-- =====================================================================================================
-- Why nothing was found. The same words for "is not there" and "you may not see it" (P1-T18: no oracle for hidden rows).
-- Units, departments, sectors, services and categories are few and everyone reads them, so their codes are named.
create function private.import_ref_missing(p_target regclass, p_key text) returns text
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_codes text;
  v_what text;
begin
  if p_key = 'code' and p_target in ('public.business_units'::regclass, 'public.departments'::regclass, 'public.sectors'::regclass,
                                     'public.services'::regclass, 'public.studio_categories'::regclass) then
    execute format('select string_agg(x.code, '', '' order by x.code) from (select t.code from %s t order by t.code limit 60) x', p_target) into v_codes;
    return 'is not one of the codes there are: ' || coalesce(v_codes, 'none yet');
  end if;
  v_what := case p_target
    when 'public.people'::regclass then 'no person has this work email, or you may not see them; check the spelling'
    when 'public.brands'::regclass then 'no brand has this slug, or you may not see it; check it against the sheet of brands'
    when 'public.contracts'::regclass then 'no contract has this number, or you may not see it; write it as in the sheet of contracts, and load that one first'
    when 'public.invoices'::regclass then 'no invoice has this number, or you may not see it; write it as in the sheet of invoices, and load that one first'
    when 'public.projects'::regclass then 'no project has this code, or you may not see it'
    when 'public.opportunities'::regclass then 'no deal has this code, or you may not see it' end;
  return coalesce(v_what, 'nothing has this value, or you may not see it');
end $$;
comment on function private.import_ref_missing(regclass, text) is
  'P5 go-live: what an import says about a reference that was not found; it names the codes there are for units, departments, sectors, services and studio categories.';
revoke all on function private.import_ref_missing(regclass, text) from public, anon;
grant execute on function private.import_ref_missing(regclass, text) to authenticated, service_role;

-- People are the one sheet that names itself: a manager below their people, or in a row with a problem, is "not there" yet,
-- and one such row gives a message for every person under them.
create function private.import_same_file(p_headers text[], p_rows jsonb, p_row int, p_key text, p_value text, p_message text) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(
    (select case when (r.v ->> 'row')::int < p_row then format('this person stands in row %s of this file, and that row has a problem: correct it first', r.v ->> 'row')
                 else format('this person stands further down, in row %s of this file: move that row above this one', r.v ->> 'row') end
     from jsonb_array_elements(p_rows) with ordinality r(v, o)
     where jsonb_typeof(r.v -> 'values') = 'array' and (r.v ->> 'row') ~ '^[0-9]{1,9}$' and (r.v ->> 'row')::int <> p_row
       and lower(btrim(r.v -> 'values' ->> (array_position(p_headers, p_key) - 1))) = lower(p_value)
     order by r.o limit 1), p_message);
$$;
comment on function private.import_same_file(text[], jsonb, int, text, text, text) is
  'P5 go-live: the message for a reference that was not found, when the row it means stands in the same file.';
revoke all on function private.import_same_file(text[], jsonb, int, text, text, text) from public, anon;
grant execute on function private.import_same_file(text[], jsonb, int, text, text, text) to authenticated, service_role;

do $$
begin
  perform pg_temp.patch_golive_import('private.import_ref(regclass,text,text,boolean,text)', 'format(''no %s row with this %s that you can see'', p_target, v_key)',
    'private.import_ref_missing(p_target, v_key)');
  -- "Social Media" is social_media, "Urban Threads" is urban-threads. Only what the exact value did not find.
  perform pg_temp.patch_golive_import('private.import_ref(regclass,text,text,boolean,text)', '  if coalesce(cardinality(v_found), 0) = 0 then
    raise',
    '  if coalesce(cardinality(v_found), 0) = 0 and v_key in (''code'', ''slug'') then
    execute format(''select array(select to_jsonb(t.%I) from %s t where t.%I = $1 limit 2)'', p_ref_col, p_target, v_key)
      into v_found using lower(regexp_replace(p_value, ''[\s_-]+'', case v_key when ''slug'' then ''-'' else ''_'' end, ''g''));
  end if;
  if coalesce(cardinality(v_found), 0) = 0 then
    raise');
end $$;

-- =====================================================================================================
-- C. What the database refuses, in words
-- =====================================================================================================
create function private.import_rule(p_constraint text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce((select r.words from (values
    ('ad_accounts_currency_code', 'the currency is three capital letters, e.g. INR'),
    ('ad_accounts_external_id_digits', 'the account''s number has digits only, without dashes, and does not start with 0'),
    ('ad_accounts_limits', 'caps, budgets and targets are more than zero'),
    ('brand_links_https_only', 'the link must start with https://'),
    ('brand_members_ends_after_start', 'the last day is before the first day'),
    ('brands_health_reason_given', 'amber and red need a reason in the column health_reason'),
    ('competitors_google_advertiser_id_form', 'the Google advertiser id starts with AR and has digits after it'),
    ('competitors_meta_page_id_form', 'the Meta page id has 5 to 20 digits'),
    ('competitors_name_given', 'needs a name of at most 200 characters'),
    ('contract_services_amounts_check', 'a fee cannot be below zero'),
    ('contracts_amounts_check', 'a fee cannot be below zero, and a term has at least one month'),
    ('creators_engagement_rate_percent', 'the engagement rate is from 0 to 100'),
    ('creators_named', 'needs a name and a handle'),
    ('creators_numbers', 'followers and views cannot be below zero'),
    ('creators_profile_url_https', 'the link must start with https://'),
    ('creators_rate_card_paise', 'each rate is a whole number of paise, e.g. {"reel": 1500000} for 15,000 rupees'),
    ('invoices_amounts_not_negative', 'an amount cannot be below zero'),
    ('invoices_total_adds_up', 'the total must be the amount plus the GST'),
    ('payments_tds_not_negative', 'the TDS cannot be below zero'),
    ('proposals_amounts_check', 'a value cannot be below zero, and a term has at least one month'),
    ('seo_keywords_keyword_plain', 'the keyword must be in small letters with single spaces, at most 120 characters'),
    ('seo_keywords_target_position_1_to_100', 'the target position is from 1 to 100'),
    ('seo_keywords_url_web', 'the link must start with http:// or https://'),
    ('seo_sites_domain_not_shared', 'this domain is shared by many websites; give the website''s own'),
    ('seo_sites_domain_plain', 'give the domain only, in small letters: example.com, without https:// and www.'),
    ('seo_sites_ga4_property_number', 'the GA4 property is a number of 4 to 15 digits'),
    ('seo_sites_gsc_property_own', 'the Search Console property belongs to another domain'),
    ('seo_sites_gsc_property_shape', 'the Search Console property looks like sc-domain:example.com or https://example.com/'),
    ('services_min_monthly_fee_check', 'the smallest fee cannot be below zero')) r(name, words) where r.name = p_constraint),
    format('is not allowed here; tell IT the row and this name: %s', p_constraint));
$$;
comment on function private.import_rule(text) is
  'P5 go-live: a check constraint of a table with an import sheet, in words. golive.test.sql finds one without words.';
revoke all on function private.import_rule(text) from public, anon;
grant execute on function private.import_rule(text) to authenticated, service_role;

-- The guards name their column and their rule for developers: "people.manager_id: ... (docs/04 §7)". The column stands beside
-- the message already.
create function private.import_say(p_message text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_message ~ 'hold a managing post'
    then 'the manager must work here and be the Founder, the Business Head, a head (Digital Marketing, Operations, Sales) or a Team Lead, and not somebody who reports to this person'
    else replace(regexp_replace(regexp_replace(p_message, '^[a-z_]+\.[a-z_*]+(, ?[a-z_]+)*( [a-z_]+)?: ', ''),
                                ' ?\((docs/|spec|BUILD_PLAN|P[0-9]-)[^)]*\)', '', 'g'),
                 'date is not in the future', 'date must not be in the future') end;
$$;
comment on function private.import_say(text) is
  'P5 go-live: the message of a guard without the column and the references that are meant for developers.';
revoke all on function private.import_say(text) from public, anon;
grant execute on function private.import_say(text) to authenticated, service_role;

-- =====================================================================================================
-- D. One row as a whole, before it is written
-- =====================================================================================================
-- Sheets whose rows have no key of their own: a second upload would double them. As its owner, because some columns are not
-- readable (a contact's phone number), and without them two contacts would look like one. So only for whoever reads and
-- writes all of it: the Founder and the Business Head, who alone load these sheets, and Finance for invoices.
create function private.import_row_there(p_sheet text, p_rec jsonb) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_there boolean;
begin
  if p_rec = '{}' or not coalesce(case
       when p_sheet = 'invoices' then private.writes_billing() and p_rec ->> 'number' is null
       else public.is_top() and p_sheet in ('brand_contacts', 'brand_links', 'opportunities', 'calls', 'growth_plans', 'proposals', 'projects',
              'milestones', 'tasks', 'task_templates', 'studio_items', 'competitors', 'requisitions', 'qc_templates', 'client_issues',
              'content_items', 'delegations') end, false) then
    return false;
  end if;
  execute format('select exists (select 1 from public.%1$I t, jsonb_populate_record(null::public.%1$I, $1) n where %2$s)', p_sheet,
                 (select string_agg(format('t.%1$I is not distinct from n.%1$I', k.key), ' and ') from jsonb_object_keys(p_rec) k(key)))
    into v_there using p_rec;
  return v_there;
end $$;
comment on function private.import_row_there(text, jsonb) is
  'P5 go-live: is there a row that has every filled cell of this one? Only for sheets without a key of their own, asked by whoever loads them.';
revoke all on function private.import_row_there(text, jsonb) from public, anon;
grant execute on function private.import_row_there(text, jsonb) to authenticated, service_role;

-- Only the Portal Admin reads the list of domains, so this answers as its owner: null when the address may sign in, else what
-- to say.
create function private.sign_in_address_problem(p_email text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_email is null or exists (select 1 from public.allowed_email_domains d
                                              where lower(d.domain) = lower(split_part(p_email, '@', 2))) then null
    else 'nobody can sign in with this address; it must end in '
         || coalesce((select string_agg('@' || d.domain, ' or ' order by d.domain) from public.allowed_email_domains d), 'a domain that IT allows first') end;
$$;
comment on function private.sign_in_address_problem(text) is
  'P5 go-live: what is wrong with a work email whose domain is not among allowed_email_domains; null when it is.';
revoke all on function private.sign_in_address_problem(text) from public, anon;
grant execute on function private.sign_in_address_problem(text) to authenticated, service_role;

do $$
begin
  perform pg_temp.patch_golive_import('private.import_row_problems(text,int,text[],jsonb)', '  end if;
  return case when v_message is null',
    '  elsif p_sheet = ''people'' then
    v_column := ''work_email'';
    v_message := private.sign_in_address_problem(p_rec ->> ''work_email'');
  elsif p_sheet = ''invoices'' and p_rec ->> ''contract_id'' is not null
        and exists (select 1 from public.contracts c where c.id = (p_rec ->> ''contract_id'')::uuid and c.brand_id <> (p_rec ->> ''brand_id'')::uuid) then
    v_column := ''contract_number'';
    v_message := ''this contract belongs to another client; check the number and the client'';
  -- With a department the unique index says it.
  elsif p_sheet = ''brand_members'' and p_rec ->> ''department_id'' is null and exists (
          select 1 from public.brand_members m
          where m.brand_id = (p_rec ->> ''brand_id'')::uuid and m.person_id = (p_rec ->> ''person_id'')::uuid
            and m.department_id is null and m.to_date is null) then
    v_message := ''this person is on the brand already, without a department'';
  elsif private.import_row_there(p_sheet, p_rec) then
    v_message := ''is there already, in the panel or twice in this file: another row has the same in every filled cell'';
  end if;
  return case when v_message is null');
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', '          begin
            if a_kind[i] = ''check'' then',
    '          begin
            perform private.import_cell_check(coalesce(a_col[i], a_header[i]), a_typ[i], v_text);
            if a_kind[i] = ''check'' then');
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', '''column'', a_header[i], ''message'', sqlerrm);',
    '''column'', a_header[i], ''message'',
              case when a_kind[i] = ''ref'' and a_rtab[i] = v_table then private.import_same_file(p_headers, p_rows, v_rowno, a_rkey[i], v_text, sqlerrm) else sqlerrm end);');
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', 'format(''breaks the rule %s'', v_cons)', 'private.import_rule(v_cons)');
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', '            else v_msg
', '            else private.import_say(v_msg)
');
end $$;

-- =====================================================================================================
-- E. Beside the check: nothing is refused for it
-- =====================================================================================================
-- Read as the uploader: their own imports, or everyone's for the Founder, the Business Head and the Portal Admin.
create function private.import_seen_before(p_import_id uuid, p_sheet text, p_sha text) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('row', null, 'column', null, 'message',
           format('This same file was loaded on %s already.', to_char(work.local_date(x.applied_at), 'YYYY-MM-DD')))), '[]')
  from (select max(i.applied_at) as applied_at from public.imports i
        where i.sheet = p_sheet and i.file_sha256 = p_sha and i.status = 'applied' and i.id <> p_import_id) x
  where x.applied_at is not null;
$$;
comment on function private.import_seen_before(uuid, text, text) is
  'P5 go-live: says that the same file was loaded before, and when. Not a refusal: a scope that was taken back may be loaded again.';
revoke all on function private.import_seen_before(uuid, text, text) from public, anon;
grant execute on function private.import_seen_before(uuid, text, text) to authenticated, service_role;

create function private.brand_notes(p_sheet text) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('row', null, 'column', null, 'message',
           format('Two brands have the same name: %s and %s. If they are one client, take one of them out of the file.', least(b.slug, o.slug), greatest(b.slug, o.slug)))), '[]')
  from public.brands b join public.brands o on o.id <> b.id and private.brand_name_key(o.name) = private.brand_name_key(b.name)
  where p_sheet = 'brands' and b.created_at = now();
$$;
comment on function private.brand_notes(text) is 'P5 go-live: what public.import_rows asks about a sheet of brands whose rows all passed: two with one name.';
revoke all on function private.brand_notes(text) from public, anon;
grant execute on function private.brand_notes(text) to authenticated, service_role;

do $$
begin
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', '|| private.payment_notes(v_sheet);',
    '|| private.payment_notes(v_sheet) || private.brand_notes(v_sheet);');
  perform pg_temp.patch_golive_import('public.import_rows(uuid,text[],jsonb,boolean)', '    v_applied := p_apply and v_bad = 0;',
    '    v_errors := private.import_seen_before(p_import_id, v_sheet, v_sha) || v_errors;
    v_applied := p_apply and v_bad = 0;');
end $$;
