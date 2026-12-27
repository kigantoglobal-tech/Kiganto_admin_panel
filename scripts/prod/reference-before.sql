-- P5-T06: runs before supabase/seed/reference.sql at every production deploy, in the same transaction
-- (.github/workflows/deploy-prod.yml passes the three files to one psql --single-transaction call).
--
-- 1. Stops unless this really is production: the row of kiganto_environment.mark. The setting app.environment does
--    not count here, because a session can set it for itself.
-- 2. Sets aside what people changed in Admin, Role profiles. reference.sql writes the repository's home page,
--    KPIs, get-started steps and joiner checklist over them at every run (on conflict do update), so without
--    this each deploy would undo the changes of the Founder, the Business Head and HR (docs/02 F27: "with no
--    code change"). reference-after.sql puts them back. The first deploy has nothing to keep.
do $$
begin
  if coalesce((select m.name from kiganto_environment.mark m), '') <> 'production' then
    raise exception 'Kiganto OS: this is not the production database (kiganto_environment.mark). Nothing was written.';
  end if;
end $$;

create temporary table kiganto_kept_role_profiles on commit drop as
  select p.role, p.home_page, p.default_kpi_codes, p.get_started_steps, p.joiner_items
  from public.role_profiles p;
