-- P4-T03 (review L-11): a due date moved back to a day that had passed already. The task was due on 30 December; on the
-- 26th its date is set to 9 December. It left the week of the 30th, and the week of the 9th had been worked out for good, so
-- a missed task counted nowhere. A date that has passed when it is set was never in force: the one before it counts.
--
-- Two lines of the KPI engine (20261226010000) are changed where they stand, and nothing else of it. Both are needed: with
-- the first alone the record would be found in neither week.
--   kpi.due_that_counts   the date before a change counts when it had passed, and now also when the new one had
--   kpi.due_records       looks for moved dates from 92 days before the period, not from its first day: such a change is
--                         made before the period begins
do $$
declare
  c record;
  v_def text;
begin
  for c in
    select * from (values
      ('kpi.due_that_counts(text, uuid, text, jsonb)'::regprocedure,
       'and a.at >= kpi.due_over(a.before ->> p_column)',
       'and (a.at >= kpi.due_over(a.before ->> p_column) or a.at >= kpi.due_over(a.after ->> p_column))'),
      ('kpi.due_records(text, text, date, date, text)'::regprocedure,
       'and a.at >= $3',
       'and a.at >= $3 - interval ''92 days''')) v(fn, old_line, new_line)
  loop
    v_def := pg_get_functiondef(c.fn);
    if length(v_def) - length(replace(v_def, c.old_line, '')) <> length(c.old_line) or position(c.new_line in v_def) > 0 then
      raise exception 'P4-T03: the line to change in % was not found once', c.fn;
    end if;
    execute replace(v_def, c.old_line, c.new_line);
  end loop;
end $$;
comment on function kpi.due_that_counts(text, uuid, text, jsonb) is
  'P4-T01: the due value that counts for a record: the first one still in force when it passed. P4-T03: a value that had passed already when it was set was never in force, so the one before it counts.';
