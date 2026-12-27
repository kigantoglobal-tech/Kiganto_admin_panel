-- P5 loose ends A (2): settings.remark_auto_resolve_working_days now does what its name says. Before, a remark marked as
-- done closed after a fixed 3 working days, whatever the setting held (docs/03 §1).
--
-- A whole number of working days, 1 to 30, the limits P4-T11's settings page shows for it; anything that is not a number
-- counts as the default, 3. The new number counts for remarks that are waiting already, from the next hourly run.
create function threads.auto_resolve_days() returns int
  language sql stable security definer set search_path = public, pg_temp as $$
  select least(greatest(coalesce((select case when jsonb_typeof(s.value) = 'number' then floor((s.value #>> '{}')::numeric) end
                                  from public.settings s where s.key = 'remark_auto_resolve_working_days'), 3), 1), 30)::int;
$$;
comment on function threads.auto_resolve_days() is
  'Working days without an answer after which a remark marked as done closes by itself: settings.remark_auto_resolve_working_days, 1 to 30, 3 when it is not a number.';
revoke all on function threads.auto_resolve_days() from public, anon, authenticated;

-- Both functions belong to the remarks (P1-T09), so only their line about the 3 days is changed where it stands.
do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('threads.auto_resolve()', '3 * work.day_hours()', 'threads.auto_resolve_days() * work.day_hours()'),
    ('threads.after_thread_update()',
     '''Resolved automatically: no reply from the person who raised it for 3 working days after it was marked done.''',
     'format(''Resolved automatically: no reply from the person who raised it for %s after it was marked done.'','
       || E'\n               case threads.auto_resolve_days() when 1 then ''1 working day'' else threads.auto_resolve_days() || '' working days'' end)')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends A: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;
comment on function threads.auto_resolve() is
  'Hourly: done_check with no reply from the raiser for threads.auto_resolve_days() working days -> resolved, with a system line (docs/03 §1, N7).';
