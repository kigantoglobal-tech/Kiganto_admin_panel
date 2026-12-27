-- P5 round 3: the home tile "Open alerts by department" of the Operations Head (orchestration/reports/P5-ophead-build.md, Speed).
--
-- The policy of alerts can look a task or a remark up by its id, or work out all readable ones first; Postgres takes the way
-- it thinks is cheaper. Under row level security it does not use what it knows of the values of alerts.state, so it expected
-- 14 times the open alerts there are and worked out every readable task and remark (30,000 and 7,000) for some 190 alerts.
-- The tile now names the open alerts of these departments by id first, and the policy is asked about those only, one by one.
-- What the policy says does not change, nor does the policy.
create function private.home_department_alerts() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 100 as $$
  select a.id from public.alerts a
  where a.state in ('open', 'acknowledged', 'snoozed') and a.department_id = any (array(select private.reach_work_departments()))
    and (select public.my_role()) in ('digital_marketing_head', 'operations_head');  -- who has this tile (private.home_tiles)
$$;
comment on function private.home_department_alerts() is
  'P5 round 3: the ids of the open alerts of the departments the caller oversees, also of those the caller may not read: ids only, for a statement that then asks the policy of alerts about each (home tile dept-alerts). Nothing for a role without that tile.';
revoke all on function private.home_department_alerts() from public, anon, service_role;
grant execute on function private.home_department_alerts() to authenticated;

do $do$
declare
  v text := replace(pg_get_functiondef('private.home_facts(text)'::regprocedure), chr(13), '');
  v_old text := 'where a.department_id = any (v_departments) and a.state in (''open'', ''acknowledged'', ''snoozed'');';
begin
  if length(v) - length(replace(v, v_old, '')) <> length(v_old) then
    raise exception 'P5 round 3: private.home_facts does not contain once: %', v_old;
  end if;
  execute replace(v, v_old, 'where a.id = any (array(select private.home_department_alerts()))
        and a.department_id = any (v_departments) and a.state in (''open'', ''acknowledged'', ''snoozed'');');
end $do$;
