-- P5-FIX: a list says what the single questions say, for each of the 14 roles (20261228095000_53_lists_of_rights).
-- Fictional rows, written with triggers off and rolled back.
begin;
select plan(11);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('53000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute q into res;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- What each role gets, one line a role.
create function pg_temp.roles(q text) returns text language sql as $$
  select string_agg(n || ': ' || coalesce(pg_temp.val(n, q), '-'), E'\n' order by n) from generate_series(1, 14) n $$;

set local session_replication_role = replica;
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, approver_id, status)
select pg_temp.x(n), 'L53-' || n, b, pg_temp.unit(u), pg_temp.dept(d), 'L53 ' || n, 'app', pg_temp.p(o), pg_temp.p(2), s::public.project_status
from (select n, (select id from public.brands order by id limit 1 offset n % 4) as b0, * from (values
  (1, 'tech', 'tech', 9, 'build', true), (2, 'ai_studio', null, 2, 'planning', false), (3, 'agency', 'social_media', 9, 'awaiting_approval', true),
  (4, 'agency', 'social_media', 10, 'build', false), (5, 'tech', null, 4, 'awaiting_approval', true)) v(n, u, d, o, s, branded)) y(n0, b0, n, u, d, o, s, branded),
  lateral (select case when branded then b0 end as b) z;
-- Three deals in onboarding, of different brands: 11 with some items settled, 12 with none, 13 without a checklist.
insert into public.opportunities select (jsonb_populate_record(null::public.opportunities, to_jsonb(o) || jsonb_build_object('id', pg_temp.x(n), 'code', 'L53-O' || n, 'stage', 'onboarding',
         'brand_id', (select id from public.brands order by id limit 1 offset n - 11)))).*
from (select * from public.opportunities order by code limit 1) o, generate_series(11, 13) n;
insert into public.onboarding_items (id, brand_id, item_code, label, opportunity_id, status, na_reason)
select pg_temp.x(n * 100 + c.place), (select id from public.brands order by id limit 1 offset n - 11), c.code, c.name, pg_temp.x(n),
       case when n = 11 and c.place % 2 = 0 then 'not_applicable' else 'pending' end::public.checklist_status, case when n = 11 and c.place % 2 = 0 then 'Not needed' end
from generate_series(11, 12) n, private.onboarding_catalogue() c;
set local session_replication_role = origin;

create temp table ids as select array_agg(pg_temp.x(n)) as projects from generate_series(1, 6) n;   -- 6 does not exist
create temp table brand_ids as select array_agg(id) as brands from public.brands;
grant select on ids, brand_ids to authenticated;

-- ---- brands
create temp table one_by_one as select d, pg_temp.roles(format(
  $$ select string_agg(b::text, ',' order by b) from pg_temp.brand_ids, unnest(brands) b where public.can_edit_brand_work(b, %L) $$, d)) as said
from unnest('{social_media,studio}'::text[]) d;
select is(pg_temp.roles($$ select string_agg(b::text, ',' order by b) from pg_temp.brand_ids, public.can_edit_brands_work(brands, 'social_media') b $$),
  (select said from one_by_one where d = 'social_media'), 'the brands whose posts a role writes: the same as one by one');
select is(pg_temp.roles($$ select string_agg(b::text, ',' order by b) from pg_temp.brand_ids, public.can_edit_brands_work(brands, 'studio') b $$),
  (select said from one_by_one where d = 'studio'), '... and of another department');
select cmp_ok((select count(distinct split_part(l, ': ', 2)) from one_by_one, regexp_split_to_table(said, E'\n') l), '>=', 3::bigint, 'the roles do not all get the same');

-- ---- projects
create temp table rights as select pg_temp.roles(
  $$ select string_agg(concat_ws(' ', right(x::text, 1), can_edit, can_work, can_lead, can_accept, can_decide), ',' order by x)
     from pg_temp.ids, unnest(projects) x, public.tech_project_rights(x) $$) as said;
select is(pg_temp.roles($$ select string_agg(concat_ws(' ', right(project_id::text, 1), can_edit, can_work, can_lead, can_accept, can_decide), ',' order by project_id)
     from pg_temp.ids, public.tech_projects_rights(projects) $$), (select said from rights), 'the rights on projects: the same as one by one, and no row for one the role cannot open');
select cmp_ok((select count(distinct split_part(l, ': ', 2)) from rights, regexp_split_to_table(said, E'\n') l), '>=', 4::bigint, 'the roles do not all get the same');

-- ---- onboarding
create temp table progress as select pg_temp.roles(
  $$ select string_agg(concat_ws(' ', o, d, t), ',' order by o) from (select n as o, count(*) filter (where c.status <> 'pending') as d, count(*) as t
     from generate_series(11, 13) n, public.onboarding_checklist(('53000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid) c group by n) y $$) as said;
select is(pg_temp.roles($$ select string_agg(concat_ws(' ', right(opportunity_id::text, 2), done, total), ',' order by opportunity_id)
     from public.onboarding_progress(array(select ('53000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(11, 13) n)) $$), (select said from progress),
  'how far each onboarding is: the same as its checklist, one by one');
select matches((select said from progress), E'^1: 11 [1-9][0-9]* [0-9]+,12 [0-9]+ [0-9]+\n', 'the Founder sees two of the three: the third has no checklist');

-- ---- the list itself
select is(pg_temp.val(1, $$ select count(*) from public.can_edit_brands_work((select brands || brands || null::uuid from pg_temp.brand_ids), 'seo') $$),
  (select cardinality(brands)::text from brand_ids), 'an id that is given twice counts once, and an empty one not at all');
select is(pg_temp.val(1, $$ select count(*) from public.tech_projects_rights('{}') $$) || pg_temp.val(1, $$ select count(*) from public.onboarding_progress(null) $$), '00', 'nothing asked, nothing said');
select is((select string_agg(pg_temp.val(1, format('select count(*) from public.%s', f)), ' | ') from unnest(array[
    'can_edit_brands_work(array(select gen_random_uuid() from generate_series(1, 201)), ''seo'')', 'tech_projects_rights(array(select gen_random_uuid() from generate_series(1, 201)))',
    'onboarding_progress(array(select gen_random_uuid() from generate_series(1, 201)))']) f),
  '22023 At most 200 records in one call. | 22023 At most 200 records in one call. | 22023 At most 200 records in one call.', 'more than 200 is an error, not a shorter answer');
select is((select string_agg(proname, ' ' order by proname) from pg_proc where proname in ('can_edit_brands_work', 'tech_projects_rights', 'onboarding_progress', 'at_most')
    and not prosecdef and not has_function_privilege('anon', oid, 'execute')), 'at_most can_edit_brands_work onboarding_progress tech_projects_rights', 'they run as the caller, and visitors call none');
select * from finish();
rollback;
