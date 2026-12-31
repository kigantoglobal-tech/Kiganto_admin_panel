-- P5 B10: Create and the approval of a joiner sheet name the version of the sheet that was read (docs/09 §8).
--
-- Both functions took only the sheet. Somebody could press Create on a draft that a colleague had changed in the
-- meantime, or approve in an old window a sheet that was declined, changed and sent again: what was made was never read
-- by whoever made it. Now the caller gives joiner_setups.updated_at as they saw it (p_seen; for the approval window
-- joiner_sheet_review gives it as "version", read together with the sheet). It is compared under the lock of the row,
-- after the questions who the caller is and whether the sheet waits, so nobody learns more than before; another version,
-- or none, is refused with 55000 and nothing is changed.
--
-- Everything else in the functions is what it was: their newest text is taken from the database and only the parameter
-- and the check are put in. The functions without the version are dropped: no overload stays that can be called.

create function pg_temp.patch_joiner_versions(p_fn regprocedure, variadic p_lines text[]) returns void
  language plpgsql as $fn$
declare
  v text := pg_get_functiondef(p_fn);
  i int;
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if (length(v) - length(replace(v, p_lines[i], ''))) <> length(p_lines[i]) then
      raise exception 'joiner versions: % does not have exactly once: %', p_fn, p_lines[i];
    end if;
    v := replace(v, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v;
end $fn$;

select pg_temp.patch_joiner_versions('public.create_joiner(uuid, jsonb)',
  '(p_setup_id uuid, p_private jsonb', '(p_setup_id uuid, p_seen timestamp with time zone, p_private jsonb',
  '  v_checks := setup.joiner_checks(js);',
  '  if js.updated_at is distinct from p_seen then
    raise exception using errcode = ''55000'',
      message = ''This joiner sheet was changed after you opened it, so nothing was created. Open it again and read it first'';
  end if;
  v_checks := setup.joiner_checks(js);');

select pg_temp.patch_joiner_versions('public.decide_joiner_setup(uuid, boolean, text)',
  '(p_setup_id uuid, p_approve boolean', '(p_setup_id uuid, p_seen timestamp with time zone, p_approve boolean',
  '  if p_approve is null then',
  '  if js.updated_at is distinct from p_seen then
    raise exception using errcode = ''55000'',
      message = ''This joiner sheet was changed after you opened it, so nothing was decided. Open it again and read it first'';
  end if;
  if p_approve is null then');

select pg_temp.patch_joiner_versions('public.joiner_sheet_review(uuid)',
  '''id'', js.id, ''status'', js.status,', '''id'', js.id, ''version'', js.updated_at, ''status'', js.status,');

drop function public.create_joiner(uuid, jsonb);
drop function public.decide_joiner_setup(uuid, boolean, text);
drop function pg_temp.patch_joiner_versions(regprocedure, text[]);

comment on function public.create_joiner(uuid, timestamptz, jsonb) is
  'P1-T21 (docs/09 §8 What Create does; r2 approval first): HR, the Founder and the Business Head. Employee, sales executive, talent: the person, people_private from the private step, setup requests, tool and policy items, the intro meeting, in one transaction (returns the person). Any other role: the sheet goes to the Business Head or the Founder (returns null); the Founder and the Business Head create every role at once (P2-T11). p_seen: joiner_setups.updated_at as the caller read it; another version is refused (P5 B10).';
comment on function public.decide_joiner_setup(uuid, timestamptz, boolean, text) is
  'P1-T21 r2 (security H-1): the Business Head or the Founder (or their approvals delegate; never the Portal Admin or the HR person who sent it) approves a submitted joiner sheet, which creates the person and approves the posts they decide, or declines it with a note (back to HR as a draft). p_seen: the version in joiner_sheet_review; another version is refused (P5 B10).';

revoke all on function public.create_joiner(uuid, timestamptz, jsonb),
  public.decide_joiner_setup(uuid, timestamptz, boolean, text) from public, anon;
grant execute on function public.create_joiner(uuid, timestamptz, jsonb),
  public.decide_joiner_setup(uuid, timestamptz, boolean, text) to authenticated;
