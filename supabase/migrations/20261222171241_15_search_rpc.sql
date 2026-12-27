-- P1-T08: the search behind the command palette (docs/09 §3: "⌘K / Ctrl+K palette ... Results respect
-- RLS (server search RPC)").
--
-- public.search_records(p_query, p_limit) finds, by a case-insensitive "contains" match:
--   kind 'brand'        brands.name or brands.slug         ref = slug, detail = city,        status = brand_status
--   kind 'task'         tasks.key or tasks.title           ref = key,  detail = key,         status = task_status
--   kind 'person'       people.full_name or display_name   ref = id,   detail = designation, status = app_role
--   kind 'opportunity'  opportunities.code or company_name ref = code, detail = code,        status = opp_stage
--
-- SECURITY INVOKER: it runs as the caller, so each table's RLS policies and column grants decide what a
-- person finds (P1-T03: brands, people, opportunities; P1-T04: tasks). The function adds no access of
-- its own and has no role logic (G-04). It reads only columns that every reader of a row may see (no
-- hidden or pii column), all inside P1-T03's column grants on people and opportunities.
--
-- Limits:
--   * the query is trimmed and must be 2 to 100 characters; anything else (null included) finds nothing;
--   * '%', '_' and '\' in the query match themselves: they are escaped, never LIKE wildcards;
--   * at most p_limit rows per kind; p_limit is clamped to 1..10 and defaults to 5 (null means 5), so
--     one call returns at most 40 rows.
-- Order: brands, tasks, people, opportunities; within a kind, an exact match first, then a prefix, then
-- a word prefix, then anywhere; ties by label.
--
-- EXECUTE for authenticated only (not anon, not service_role, not PUBLIC).

create or replace function public.search_records(p_query text, p_limit integer default 5)
  returns table (kind text, id uuid, ref text, label text, detail text, status text)
  language sql
  stable
  security invoker
  set search_path = public, pg_temp
as $$
  with params as (
    select lower(btrim(p_query)) as needle
    where char_length(btrim(coalesce(p_query, ''))) between 2 and 100
  ),
  patterns as (
    select needle,
           escaped || '%' as prefix,
           '% ' || escaped || '%' as word,
           '%' || escaped || '%' as anywhere
    from (select needle, replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') as escaped
          from params) e
  ),
  hits as (
    (select 1 as kind_order, 'brand'::text as kind, b.id, b.slug as ref, b.name as label,
            b.city as detail, b.status::text as status,
            case when lower(b.name) = p.needle or lower(b.slug) = p.needle then 0
                 when lower(b.name) like p.prefix escape '\' or lower(b.slug) like p.prefix escape '\' then 1
                 when lower(b.name) like p.word escape '\' then 2
                 else 3 end as rank
     from public.brands b cross join patterns p
     where lower(b.name) like p.anywhere escape '\' or lower(b.slug) like p.anywhere escape '\'
     order by rank, label, b.id
     limit least(greatest(coalesce(p_limit, 5), 1), 10))
    union all
    (select 2, 'task', t.id, t.key, t.title, t.key, t.status::text,
            case when lower(t.key) = p.needle or lower(t.title) = p.needle then 0
                 when lower(t.key) like p.prefix escape '\' or lower(t.title) like p.prefix escape '\' then 1
                 when lower(t.title) like p.word escape '\' then 2
                 else 3 end as rank
     from public.tasks t cross join patterns p
     where lower(t.key) like p.anywhere escape '\' or lower(t.title) like p.anywhere escape '\'
     order by rank, t.title, t.id
     limit least(greatest(coalesce(p_limit, 5), 1), 10))
    union all
    (select 3, 'person', pe.id, pe.id::text, pe.full_name, pe.designation, pe.role::text,
            case when lower(pe.full_name) = p.needle or lower(coalesce(pe.display_name, '')) = p.needle then 0
                 when lower(pe.full_name) like p.prefix escape '\'
                      or lower(coalesce(pe.display_name, '')) like p.prefix escape '\' then 1
                 when lower(pe.full_name) like p.word escape '\'
                      or lower(coalesce(pe.display_name, '')) like p.word escape '\' then 2
                 else 3 end as rank
     from public.people pe cross join patterns p
     where lower(pe.full_name) like p.anywhere escape '\'
        or lower(coalesce(pe.display_name, '')) like p.anywhere escape '\'
     order by rank, pe.full_name, pe.id
     limit least(greatest(coalesce(p_limit, 5), 1), 10))
    union all
    (select 4, 'opportunity', o.id, o.code, o.company_name, o.code, o.stage::text,
            case when lower(o.code) = p.needle or lower(o.company_name) = p.needle then 0
                 when lower(o.code) like p.prefix escape '\' or lower(o.company_name) like p.prefix escape '\' then 1
                 when lower(o.company_name) like p.word escape '\' then 2
                 else 3 end as rank
     from public.opportunities o cross join patterns p
     where lower(o.code) like p.anywhere escape '\' or lower(o.company_name) like p.anywhere escape '\'
     order by rank, o.company_name, o.id
     limit least(greatest(coalesce(p_limit, 5), 1), 10))
  )
  select h.kind, h.id, h.ref, h.label, h.detail, h.status
  from hits h
  order by h.kind_order, h.rank, h.label, h.id;
$$;

comment on function public.search_records(text, integer) is
  'Command palette search (P1-T08, docs/09 §3): brands, tasks, people and opportunities containing the query. '
  'SECURITY INVOKER, so RLS and column grants decide what each person finds. Query 2 to 100 characters, '
  'LIKE wildcards escaped, 1 to 10 rows per kind (default 5).';

revoke all on function public.search_records(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.search_records(text, integer) to authenticated;
