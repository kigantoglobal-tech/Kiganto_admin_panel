-- P5-GLUE (1 of 3): the nightly KPI run does the same work once instead of several times.
--
-- kpi.row_at (what a record was at a moment) was written once in these functions and worked out up to nine times for each
-- record: Postgres pulled the step into the query around it and repeated it wherever its result was read. Now each step is
-- kept apart. No number changes; no right changes.
create function pg_temp.patch_glue_kpi(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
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
  perform pg_temp.patch_glue_kpi('kpi.ops_04(date,date)', 'with t as (', 'with t as materialized (');
  perform pg_temp.patch_glue_kpi('kpi.delivery_update_facts(date,date)', '), away as (', '), away as materialized (');
  perform pg_temp.patch_glue_kpi('kpi.delivery_update_facts(date,date)', '), owed as (', '), owed as materialized (');
  perform pg_temp.patch_glue_kpi('kpi.people_days(date,date)',
    'to_jsonb(l)) as was) x', 'to_jsonb(l)) as was offset 0) x');
  perform pg_temp.patch_glue_kpi('kpi.people_days(date,date)',
    'to_jsonb(x)) as was) w', 'to_jsonb(x)) as was offset 0) w');
end $$;
