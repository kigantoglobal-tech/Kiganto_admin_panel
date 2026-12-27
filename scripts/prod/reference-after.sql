-- P5-T06: the second half of reference-before.sql: production's own role profiles go back, and the log names
-- the roles whose profile differs from the repository's, so a person can look (Admin, Role profiles).
do $$
declare
  v_roles text;
begin
  with put_back as (
    update public.role_profiles p
       set home_page = k.home_page, default_kpi_codes = k.default_kpi_codes,
           get_started_steps = k.get_started_steps, joiner_items = k.joiner_items
      from pg_temp.kiganto_kept_role_profiles k
     where k.role = p.role
       and (p.home_page, p.default_kpi_codes, p.get_started_steps, p.joiner_items)
           is distinct from (k.home_page, k.default_kpi_codes, k.get_started_steps, k.joiner_items)
    returning p.role::text as role)
  select string_agg(role, ', ' order by role) into v_roles from put_back;
  if v_roles is not null then
    raise notice 'Kiganto OS: kept production''s own role profile for: %. The repository''s differ; compare in Admin, Role profiles.', v_roles;
  end if;
end $$;
